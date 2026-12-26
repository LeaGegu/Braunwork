// Background worker for email sent through Resend (EMAIL_PROVIDER=resend):
// customer confirmation emails (Migration A queue, Resend claim of
// Migration 2) and the company's "new inquiry" notice.
//
// Safety rules:
// - One leased job at a time (120 s lease); a send is limited to 30 s and
//   only started when the lease has enough time left.
// - Every email has its own Idempotency-Key (confirmation/<submission>,
//   notice/<inquiry>) and a payload built only from stored values, so a
//   repeat within 24 hours returns the first result instead of sending
//   again. The database never hands out a job that has been unsure for 23
//   hours (it becomes "unconfirmed"), so a repeat never happens after the
//   key has expired.
// - Unknown results are "uncertain", never "failed" (classifyResendFailure).
// - The reply code is registered BEFORE the email that carries it is sent.
// - If recording an outcome returns false (lease lost), nothing is retried.
// - Names, addresses and email text are never logged; codes only.
// - wake() (after a new inquiry was saved) only moves the next run forward:
//   never two runs at once, never a second timer chain, the same claims and
//   keys as a regular run. Without it a confirmation waited for the next
//   regular run (up to a minute).
import { classifyResendFailure, SEND_TIMEOUT_MS } from './resendClient.js';
import {
  buildConfirmationEmail,
  buildNoticeEmail,
  idempotencyKeys,
} from './resendMessages.js';
import { replyCodeFor, replyCodeHash } from './replyCodes.js';

export const LEASE_SECONDS = 120;
export const SAFETY_MARGIN_MS = 15_000;
export const SUBMISSION_RETENTION_DAYS = 90;
export const WAKE_DELAY_MS = 250;
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_JOBS_PER_RUN = 10;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN =
  /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;
const ERROR_CODE_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

function safeCode(error, fallback) {
  return typeof error?.code === 'string' && ERROR_CODE_PATTERN.test(error.code)
    ? error.code
    : fallback;
}

export function createResendOutboundWorker({
  settings,
  store,
  resend,
  purgeSubmissions = null,
  logger = console,
  now = () => Date.now(),
  maxJobsPerRun = DEFAULT_MAX_JOBS_PER_RUN,
  timing = {},
} = {}) {
  if (
    settings?.provider !== 'resend' ||
    settings.ready !== true ||
    !store ||
    typeof store.claimConfirmations !== 'function' ||
    typeof store.completeConfirmation !== 'function' ||
    typeof store.claimNotices !== 'function' ||
    typeof store.completeNotice !== 'function' ||
    typeof store.registerReplyCode !== 'function' ||
    !resend ||
    typeof resend.sendEmail !== 'function'
  ) {
    throw new TypeError('Resend outbound worker dependencies are required.');
  }
  if (!Number.isSafeInteger(maxJobsPerRun) || maxJobsPerRun < 1 || maxJobsPerRun > 100) {
    throw new TypeError('maxJobsPerRun must be between 1 and 100.');
  }
  const leaseSeconds = timing.leaseSeconds ?? LEASE_SECONDS;
  const sendTimeoutMs = timing.sendTimeoutMs ?? SEND_TIMEOUT_MS;
  const safetyMarginMs = timing.safetyMarginMs ?? SAFETY_MARGIN_MS;
  if (
    ![leaseSeconds, sendTimeoutMs, safetyMarginMs].every((v) => Number.isSafeInteger(v) && v > 0) ||
    leaseSeconds < 30 || leaseSeconds > 900 ||
    sendTimeoutMs + safetyMarginMs > leaseSeconds * 1000
  ) {
    throw new TypeError('Worker timing must fit inside the lease.');
  }

  let running = false;
  let lastPurgeAt = null;
  let timer = null;
  let stopped = true;
  let intervalMs = 60_000;
  let wakeRequested = false;

  function logProblem(stage, code) {
    logger.error('Resend email worker problem.', { stage, code });
  }

  async function record(complete, job, outcome, extra = {}) {
    try {
      const recorded = await complete({ ...job, outcome, ...extra });
      if (!recorded) {
        logProblem('complete', 'LEASE_LOST');
      }
      return recorded;
    } catch (error) {
      logProblem('complete', safeCode(error, 'COMPLETE_FAILED'));
      return false;
    }
  }

  // Sends one prepared email and records the outcome with complete().
  async function sendAndRecord({ complete, key, payload, deadline }) {
    if (now() + sendTimeoutMs + safetyMarginMs > deadline) {
      await complete('retry_later', { errorCode: 'LEASE_TOO_SHORT' });
      return 'retry_later';
    }
    let providerMessageId;
    try {
      providerMessageId = await resend.sendEmail(payload, {
        idempotencyKey: key,
        timeoutMs: sendTimeoutMs,
      });
    } catch (error) {
      const { outcome, errorCode } = classifyResendFailure(error);
      await complete(outcome, { errorCode });
      return outcome;
    }
    await complete('sent', { providerMessageId });
    return 'sent';
  }

  async function processConfirmation(job, deadline) {
    if (
      !UUID_PATTERN.test(String(job?.submissionId)) ||
      !UUID_PATTERN.test(String(job?.leaseToken)) ||
      (job.action !== 'send' && job.action !== 'reconcile')
    ) {
      // Without a valid lease token nothing can be recorded; the lease runs
      // out and the database treats the job as unsure.
      logProblem('claim', 'INVALID_JOB');
      return 'invalid';
    }
    const ids = { submissionId: job.submissionId, leaseToken: job.leaseToken };
    const complete = (outcome, extra) =>
      record(store.completeConfirmation, ids, outcome, extra);

    if (
      !UUID_PATTERN.test(String(job.inquiryId)) ||
      typeof job.recipientName !== 'string' ||
      job.recipientName.trim() === '' ||
      typeof job.recipientEmail !== 'string' ||
      !EMAIL_PATTERN.test(job.recipientEmail)
    ) {
      // A "send" job with bad data was never sent: refusing it is safe. An
      // unsure job stays unsure (retry_later keeps it so).
      await complete(job.action === 'send' ? 'failed' : 'retry_later', { errorCode: 'INVALID_JOB' });
      return 'invalid';
    }

    let payload;
    try {
      const code = replyCodeFor(settings.replyCodeSecret, job.inquiryId);
      await store.registerReplyCode(job.inquiryId, replyCodeHash(code));
      payload = buildConfirmationEmail({
        settings,
        recipientName: job.recipientName,
        recipientEmail: job.recipientEmail,
        replyCode: code,
      });
    } catch (error) {
      await complete('retry_later', { errorCode: safeCode(error, 'REPLY_CODE_FAILED') });
      return 'retry_later';
    }
    return sendAndRecord({
      complete,
      key: idempotencyKeys.confirmation(job.submissionId),
      payload,
      deadline,
    });
  }

  async function processNotice(job, deadline) {
    if (
      !UUID_PATTERN.test(String(job?.inquiryId)) ||
      !UUID_PATTERN.test(String(job?.leaseToken)) ||
      (job.action !== 'send' && job.action !== 'resend')
    ) {
      logProblem('notice-claim', 'INVALID_JOB');
      return 'invalid';
    }
    const ids = { inquiryId: job.inquiryId, leaseToken: job.leaseToken };
    const complete = (outcome, extra) => record(store.completeNotice, ids, outcome, extra);
    return sendAndRecord({
      complete,
      key: idempotencyKeys.notice(job.inquiryId),
      payload: buildNoticeEmail({ settings, notice: job }),
      deadline,
    });
  }

  async function drain(claim, processJob, stage, results) {
    while (results.length < maxJobsPerRun) {
      // The lease starts no earlier than this moment, so this deadline is
      // never later than the database's lease expiry.
      const claimStartedAt = now();
      let jobs;
      try {
        jobs = await claim();
      } catch (error) {
        logProblem(stage, safeCode(error, 'CLAIM_FAILED'));
        return;
      }
      if (!Array.isArray(jobs) || jobs.length === 0) {
        return;
      }
      const deadline = claimStartedAt + leaseSeconds * 1000;
      for (const job of jobs) {
        results.push(await processJob(job, deadline));
      }
    }
  }

  async function purgeIfDue() {
    if (!purgeSubmissions || (lastPurgeAt !== null && now() - lastPurgeAt < PURGE_INTERVAL_MS)) {
      return;
    }
    try {
      await purgeSubmissions(SUBMISSION_RETENTION_DAYS);
      lastPurgeAt = now();
    } catch (error) {
      logProblem('purge', safeCode(error, 'PURGE_FAILED'));
    }
  }

  async function runOnce() {
    if (running) {
      return { status: 'busy', confirmations: [], notices: [] };
    }
    running = true;
    try {
      await purgeIfDue();
      const confirmations = [];
      await drain(
        () => store.claimConfirmations({
          limit: 1,
          leaseSeconds,
          messageIdDomain: settings.messageIdDomain,
        }),
        processConfirmation,
        'claim',
        confirmations,
      );
      const notices = [];
      if (settings.noticeAddress) {
        await drain(
          () => store.claimNotices({ limit: 1, leaseSeconds }),
          processNotice,
          'notice-claim',
          notices,
        );
      }
      return { status: 'ok', confirmations, notices };
    } finally {
      running = false;
    }
  }

  async function tick() {
    timer = null;
    wakeRequested = false;
    try {
      const result = await runOnce();
      if (result?.status === 'busy') {
        // Another run (not from this timer) was going on: look again soon.
        wakeRequested = true;
      }
    } catch (error) {
      logProblem('run', safeCode(error, 'RUN_FAILED'));
    }
    if (!stopped && timer === null) {
      timer = setTimeout(tick, wakeRequested ? WAKE_DELAY_MS : intervalMs);
    }
  }

  function start({ intervalMs: requestedIntervalMs = 60_000 } = {}) {
    if (!Number.isSafeInteger(requestedIntervalMs) || requestedIntervalMs < 5_000) {
      throw new TypeError('The worker interval must be at least 5 seconds.');
    }
    if (!stopped) {
      return;
    }
    stopped = false;
    intervalMs = requestedIntervalMs;
    timer = setTimeout(tick, 0);
  }

  // Runs soon instead of at the next regular run. During a run it only asks
  // for one more run right after it. Returns false while stopped.
  function wake() {
    if (stopped) {
      return false;
    }
    if (running || timer === null) {
      wakeRequested = true;
      return true;
    }
    clearTimeout(timer);
    timer = setTimeout(tick, WAKE_DELAY_MS);
    return true;
  }

  function stop() {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  return Object.freeze({ runOnce, start, stop, wake });
}
