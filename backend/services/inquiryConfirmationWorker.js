// Background worker that sends customer inquiry confirmation emails from the
// durable queue (Migration A), one leased job at a time.
//
// Safety rules (see backend/sql/public_inquiry_idempotency.sql):
// - Gmail connectivity is checked before any job is claimed.
// - Each job is leased for 120 seconds; a Gmail send is limited to 30 seconds and
//   is only started when the lease has enough time left, so nothing is sent
//   after a lease expires.
// - A send whose result is unknown is NEVER resent: the job becomes
//   "uncertain" and is only checked in the Sent folder. If no verified copy is
//   found after 3 real checks spanning at least 1 hour, the database ends the
//   job as "unconfirmed" for staff review.
// - Retrying a send is allowed only when Gmail shows nothing was sent
//   (401/403/429, OAuth invalid_grant, pre-send errors) or the send was
//   definitely rejected (other 4xx).
// - Gmail may replace our Message-ID, so the Sent-folder check searches for the
//   stable reference line at the end of the body ("Reference: BWC…") and only
//   accepts a message with that reference, the exact recipient and subject.
// - A Sent-folder search that fails is "retry_later", never "not_found".
// - If recording an outcome returns false (lease lost), nothing is retried.
// - Recipient names, email addresses and message bodies are never logged.
import { buildRawMessage } from './gmailReplyService.js';
import {
  CONFIRMATION_REFERENCE_PREFIX,
  deliveryReference,
  selectSentMatch,
  withReferenceFooter,
} from './gmailDeliveryReference.js';

export const LEASE_SECONDS = 120;
export const SEND_TIMEOUT_MS = 30_000;
export const CHECK_TIMEOUT_MS = 30_000;
export const SAFETY_MARGIN_MS = 15_000;
export const RETENTION_DAYS = 90;
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_JOBS_PER_RUN = 10;

export const CONFIRMATION_SUBJECT =
  'We received your inquiry | Braunwork Builders Corporation';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN =
  /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;
const GMAIL_ID_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;
const ERROR_CODE_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
// Same hostname rule as claim_inquiry_confirmations (multi-label, lowercase).
const HOSTNAME_PATTERN =
  /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
const RFC_MESSAGE_ID_PATTERN =
  /^<[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+>$/;

// Gmail importer errors raised before any send request is made.
const PRE_SEND_ERROR_CODES = new Set([
  'NOT_CONNECTED',
  'CONNECTION_UNAVAILABLE',
  'TOKEN_UNAVAILABLE',
  'GMAIL_CLIENT_UNAVAILABLE',
]);

class WorkerTimeoutError extends Error {
  constructor() {
    super('The Gmail request timed out.');
    this.code = 'TIMEOUT';
  }
}

// Returns the normalized domain, or null when it is missing or invalid.
export function normalizeMessageIdDomain(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const domain = value.trim().toLowerCase();
  return domain.length >= 3 && domain.length <= 253 && HOSTNAME_PATTERN.test(domain)
    ? domain
    : null;
}

function safeCode(error, fallback) {
  return typeof error?.code === 'string' && ERROR_CODE_PATTERN.test(error.code)
    ? error.code
    : fallback;
}

function withTimeout(promise, timeoutMs) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new WorkerTimeoutError()), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}

// The final line is the delivery reference used for Sent-folder checks.
export function confirmationBody(name, submissionId) {
  return withReferenceFooter([
    `Hello ${name},`,
    '',
    'Thank you for contacting Braunwork Builders Corporation. We have successfully received your inquiry.',
    'Our team will review your message and follow up.',
    '',
    'Thank you,',
    'Braunwork Builders Corporation',
  ].join('\n'), deliveryReference(CONFIRMATION_REFERENCE_PREFIX, submissionId));
}

// Maps a failed Gmail send to a queue outcome. Only errors that prove nothing
// was sent become retry_later or failed; anything else is uncertain.
export function classifySendError(error) {
  if (error instanceof WorkerTimeoutError) {
    return { outcome: 'uncertain', errorCode: 'GMAIL_TIMEOUT' };
  }
  if (error?.code === 'MESSAGE_SEND_FAILED') {
    if (error.authFailed === true) {
      return { outcome: 'retry_later', errorCode: 'GMAIL_AUTH' };
    }
    const status = Number(error.status);
    if (status === 401 || status === 403 || status === 429) {
      return { outcome: 'retry_later', errorCode: `GMAIL_${status}` };
    }
    if (Number.isInteger(status) && status >= 400 && status < 500 && status !== 408) {
      return { outcome: 'failed', errorCode: `GMAIL_${status}` };
    }
    return {
      outcome: 'uncertain',
      errorCode: Number.isInteger(status) && status >= 100 && status <= 599
        ? `GMAIL_${status}`
        : 'GMAIL_SEND_UNKNOWN',
    };
  }
  if (error?.code === 'MESSAGE_SEND_UNCONFIRMED') {
    return { outcome: 'uncertain', errorCode: 'GMAIL_UNCONFIRMED' };
  }
  if (error?.code === 'INVALID_MESSAGE') {
    return { outcome: 'failed', errorCode: 'INVALID_MESSAGE' };
  }
  if (PRE_SEND_ERROR_CODES.has(error?.code)) {
    return { outcome: 'retry_later', errorCode: error.code };
  }
  return { outcome: 'uncertain', errorCode: 'GMAIL_SEND_UNKNOWN' };
}

function isValidGmailResult(message) {
  return Boolean(message) &&
    typeof message.gmailMessageId === 'string' &&
    GMAIL_ID_PATTERN.test(message.gmailMessageId) &&
    typeof message.gmailThreadId === 'string' &&
    GMAIL_ID_PATTERN.test(message.gmailThreadId);
}

export function createInquiryConfirmationWorker({
  queueStore,
  messageImporter,
  messageIdDomain,
  logger = console,
  now = () => Date.now(),
  maxJobsPerRun = DEFAULT_MAX_JOBS_PER_RUN,
  timing = {},
} = {}) {
  if (
    !queueStore ||
    typeof queueStore.claim !== 'function' ||
    typeof queueStore.complete !== 'function' ||
    typeof queueStore.purge !== 'function' ||
    !messageImporter ||
    typeof messageImporter.getConnectedMailbox !== 'function' ||
    typeof messageImporter.sendMessage !== 'function' ||
    typeof messageImporter.findSentMessagesByReference !== 'function'
  ) {
    throw new TypeError('Inquiry confirmation worker dependencies are required.');
  }
  const domain = normalizeMessageIdDomain(messageIdDomain);
  if (!domain) {
    throw new TypeError('A valid confirmation Message-ID domain is required.');
  }
  if (!Number.isSafeInteger(maxJobsPerRun) || maxJobsPerRun < 1 || maxJobsPerRun > 100) {
    throw new TypeError('maxJobsPerRun must be between 1 and 100.');
  }

  const leaseSeconds = timing.leaseSeconds ?? LEASE_SECONDS;
  const sendTimeoutMs = timing.sendTimeoutMs ?? SEND_TIMEOUT_MS;
  const checkTimeoutMs = timing.checkTimeoutMs ?? CHECK_TIMEOUT_MS;
  const safetyMarginMs = timing.safetyMarginMs ?? SAFETY_MARGIN_MS;
  if (
    ![leaseSeconds, sendTimeoutMs, checkTimeoutMs, safetyMarginMs]
      .every((value) => Number.isSafeInteger(value) && value > 0) ||
    leaseSeconds < 30 || leaseSeconds > 900 ||
    Math.max(sendTimeoutMs, checkTimeoutMs) + safetyMarginMs > leaseSeconds * 1000
  ) {
    throw new TypeError('Worker timing must fit inside the lease.');
  }

  let running = false;
  let lastPurgeAt = null;
  let timer = null;
  let stopped = true;

  function logProblem(stage, code) {
    logger.error('Inquiry confirmation worker problem.', { stage, code });
  }

  async function record(job, outcome, extra = {}) {
    try {
      const recorded = await queueStore.complete({
        submissionId: job.submissionId,
        leaseToken: job.leaseToken,
        outcome,
        ...extra,
      });
      if (!recorded) {
        // Lease lost or job already completed. Never retry a send because of
        // this; the database will hand the job out again as a Sent-folder check.
        logProblem('complete', 'LEASE_LOST');
      }
      return recorded;
    } catch (error) {
      logProblem('complete', safeCode(error, 'COMPLETE_FAILED'));
      return false;
    }
  }

  function hasLeaseTimeFor(deadline, durationMs) {
    return now() + durationMs + safetyMarginMs <= deadline;
  }

  async function reconcile(job, deadline) {
    if (!hasLeaseTimeFor(deadline, checkTimeoutMs)) {
      await record(job, 'retry_later', { errorCode: 'LEASE_TOO_SHORT' });
      return 'retry_later';
    }
    if (typeof job.recipientEmail !== 'string' || !EMAIL_PATTERN.test(job.recipientEmail)) {
      // Cannot verify a match without the recipient; do not count a check.
      await record(job, 'retry_later', { errorCode: 'INVALID_JOB' });
      return 'retry_later';
    }
    let candidates;
    try {
      candidates = await withTimeout(
        messageImporter.findSentMessagesByReference(
          deliveryReference(CONFIRMATION_REFERENCE_PREFIX, job.submissionId),
        ),
        checkTimeoutMs,
      );
      if (!Array.isArray(candidates)) {
        throw Object.assign(new Error('Invalid search result.'), { code: 'INVALID_GMAIL_RESULT' });
      }
    } catch (error) {
      // The search could not run, did not finish, or returned nonsense:
      // not a real check, so it never counts as "not found".
      const errorCode = error instanceof WorkerTimeoutError
        ? 'GMAIL_SEARCH_TIMEOUT'
        : safeCode(error, 'GMAIL_SEARCH_FAILED');
      await record(job, 'retry_later', { errorCode });
      return 'retry_later';
    }

    const { result, match, rejected } = selectSentMatch(candidates, {
      recipientEmail: job.recipientEmail,
      subject: CONFIRMATION_SUBJECT,
    });
    if (rejected > 0) {
      // A message carried the reference but failed the recipient/subject/body checks.
      logProblem('reconcile', 'REFERENCE_MISMATCH');
    }
    if (result === 'not_found') {
      await record(job, 'not_found');
      return 'not_found';
    }
    await record(job, 'sent', {
      gmailMessageId: match.gmailMessageId,
      gmailThreadId: match.gmailThreadId,
      ...(result === 'duplicate' ? { errorCode: 'DUPLICATE_SENT' } : {}),
    });
    return result === 'duplicate' ? 'duplicate' : 'sent';
  }

  async function send(job, deadline, senderEmail) {
    let raw;
    try {
      if (
        typeof job.recipientName !== 'string' ||
        job.recipientName.trim() === '' ||
        typeof job.recipientEmail !== 'string' ||
        !EMAIL_PATTERN.test(job.recipientEmail)
      ) {
        throw new Error('Invalid recipient.');
      }
      raw = buildRawMessage({
        senderEmail,
        recipientEmail: job.recipientEmail.toLowerCase(),
        subject: CONFIRMATION_SUBJECT,
        body: confirmationBody(job.recipientName.trim(), job.submissionId),
        rfcMessageId: job.rfcMessageId,
        inReplyTo: null,
        references: null,
      });
    } catch {
      await record(job, 'failed', { errorCode: 'INVALID_MESSAGE' });
      return 'failed';
    }

    // Never start a send that could still be running when the lease expires.
    if (!hasLeaseTimeFor(deadline, sendTimeoutMs)) {
      await record(job, 'retry_later', { errorCode: 'LEASE_TOO_SHORT' });
      return 'retry_later';
    }

    let message;
    try {
      message = await withTimeout(
        messageImporter.sendMessage({ raw, timeoutMs: sendTimeoutMs }),
        sendTimeoutMs,
      );
    } catch (error) {
      const { outcome, errorCode } = classifySendError(error);
      await record(job, outcome, { errorCode });
      return outcome;
    }
    if (!isValidGmailResult(message)) {
      await record(job, 'uncertain', { errorCode: 'GMAIL_UNCONFIRMED' });
      return 'uncertain';
    }
    await record(job, 'sent', {
      gmailMessageId: message.gmailMessageId,
      gmailThreadId: message.gmailThreadId,
    });
    return 'sent';
  }

  function isValidJob(job) {
    return UUID_PATTERN.test(String(job?.submissionId)) &&
      UUID_PATTERN.test(String(job?.leaseToken)) &&
      (job.action === 'send' || job.action === 'reconcile') &&
      typeof job.rfcMessageId === 'string' &&
      job.rfcMessageId.length <= 300 &&
      RFC_MESSAGE_ID_PATTERN.test(job.rfcMessageId);
  }

  async function processJob(job, deadline, senderEmail) {
    if (!isValidJob(job)) {
      // Without a valid lease token nothing can be recorded; the lease expires
      // and the database hands the job out again as a Sent-folder check.
      logProblem('claim', 'INVALID_JOB');
      return 'invalid';
    }
    return job.action === 'reconcile'
      ? reconcile(job, deadline)
      : send(job, deadline, senderEmail);
  }

  async function purgeIfDue() {
    if (lastPurgeAt !== null && now() - lastPurgeAt < PURGE_INTERVAL_MS) {
      return;
    }
    try {
      await queueStore.purge(RETENTION_DAYS);
      lastPurgeAt = now();
    } catch (error) {
      logProblem('purge', safeCode(error, 'PURGE_FAILED'));
    }
  }

  async function runOnce() {
    if (running) {
      return { status: 'busy', processed: 0 };
    }
    running = true;
    try {
      await purgeIfDue();

      // Gmail must be reachable before any job is claimed.
      let senderEmail;
      try {
        senderEmail = await withTimeout(messageImporter.getConnectedMailbox(), checkTimeoutMs);
      } catch (error) {
        logProblem('mailbox', error instanceof WorkerTimeoutError
          ? 'MAILBOX_TIMEOUT'
          : safeCode(error, 'MAILBOX_UNAVAILABLE'));
        return { status: 'unavailable', processed: 0 };
      }
      if (typeof senderEmail !== 'string' || !EMAIL_PATTERN.test(senderEmail)) {
        logProblem('mailbox', 'INVALID_MAILBOX');
        return { status: 'unavailable', processed: 0 };
      }
      senderEmail = senderEmail.toLowerCase();

      const results = [];
      while (results.length < maxJobsPerRun) {
        // The lease starts no earlier than this moment, so this deadline is
        // never later than the database's lease expiry.
        const claimStartedAt = now();
        let jobs;
        try {
          jobs = await queueStore.claim({
            limit: 1,
            leaseSeconds,
            messageIdDomain: domain,
          });
        } catch (error) {
          logProblem('claim', safeCode(error, 'CLAIM_FAILED'));
          break;
        }
        if (jobs.length === 0) {
          break;
        }
        const deadline = claimStartedAt + leaseSeconds * 1000;
        for (const job of jobs) {
          results.push(await processJob(job, deadline, senderEmail));
        }
      }
      return { status: 'ok', processed: results.length, results };
    } finally {
      running = false;
    }
  }

  function start({ intervalMs = 60_000 } = {}) {
    if (!Number.isSafeInteger(intervalMs) || intervalMs < 5_000) {
      throw new TypeError('The worker interval must be at least 5 seconds.');
    }
    if (!stopped) {
      return;
    }
    stopped = false;
    const tick = async () => {
      try {
        await runOnce();
      } catch (error) {
        logProblem('run', safeCode(error, 'RUN_FAILED'));
      }
      if (!stopped) {
        timer = setTimeout(tick, intervalMs);
      }
    };
    timer = setTimeout(tick, 0);
  }

  function stop() {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  return Object.freeze({ runOnce, start, stop });
}
