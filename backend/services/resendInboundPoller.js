// The regular check for received email (EMAIL_PROVIDER=resend): every few
// minutes it lists the newest emails Resend received and records each one
// it has not finished yet. It is the only way in while the backend has no
// public address for the webhook, and the safety net once it has one
// (Resend gives up on a webhook after about a day). Recording is once-only
// in the database, so overlapping with the webhook is harmless.
//
// It also deletes held emails that an administrator rejected more than 30
// days ago (once a day).
import { addressList, findReplyCode } from './replyCodes.js';

export const LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;
export const REJECTED_RETENTION_DAYS = 30;
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MAX_PER_RUN = 20;
const MAX_REMEMBERED = 5000;
// A list failure that goes on is logged again this often (the first one
// is logged at once; a different code is logged at once too).
export const REPEAT_LOG_MS = 60 * 60 * 1000;
const ERROR_CODE_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
const PROVIDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;

function safeCode(error, fallback) {
  return typeof error?.code === 'string' && ERROR_CODE_PATTERN.test(error.code)
    ? error.code
    : fallback;
}

export function createResendInboundPoller({
  settings,
  resend,
  inbound,
  store,
  logger = console,
  now = () => Date.now(),
} = {}) {
  if (
    settings?.provider !== 'resend' ||
    !resend ||
    typeof resend.listReceivedEmails !== 'function' ||
    !inbound ||
    typeof inbound.processReceivedEmail !== 'function' ||
    !store ||
    typeof store.purgeRejectedInbound !== 'function'
  ) {
    throw new TypeError('Resend inbound poller dependencies are required.');
  }

  // IDs finished in this run of the backend (a restart looks again at the
  // last few days; recording is once-only, so that is safe).
  const finished = new Set();
  let running = false;
  let lastPurgeAt = null;
  let lastListProblem = null;
  let lastListProblemLoggedAt = null;
  let timer = null;
  let stopped = true;

  function remember(id) {
    finished.add(id);
    if (finished.size > MAX_REMEMBERED) {
      finished.delete(finished.values().next().value);
    }
  }

  function logProblem(stage, code) {
    logger.error('Received email check problem.', { stage, code });
  }

  function isCandidate(item) {
    if (!PROVIDER_ID_PATTERN.test(String(item?.id)) || finished.has(item.id)) {
      return false;
    }
    const created = Date.parse(item.created_at);
    if (Number.isFinite(created) && created < now() - LOOKBACK_MS) {
      return false;
    }
    const recipients = [...addressList(item.to), ...addressList(item.cc), ...addressList(item.received_for)];
    if (recipients.length > 0 && !findReplyCode(recipients, settings.replyDomain).ours) {
      remember(item.id);
      return false;
    }
    return true;
  }

  async function purgeIfDue() {
    if (lastPurgeAt !== null && now() - lastPurgeAt < PURGE_INTERVAL_MS) {
      return;
    }
    try {
      await store.purgeRejectedInbound(REJECTED_RETENTION_DAYS);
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
      let items;
      try {
        ({ items } = await resend.listReceivedEmails({ limit: 100 }));
        if (lastListProblem !== null) {
          // Say so, or a long outage looks the same as a quiet mailbox.
          if (typeof logger.info === 'function') {
            logger.info('Received email check is working again.', { after: lastListProblem });
          }
          lastListProblem = null;
          lastListProblemLoggedAt = null;
        }
      } catch (error) {
        const code = safeCode(error, 'LIST_FAILED');
        // A sending-only key answers 401 every time: say it at once, then
        // only once an hour while it goes on, not every run.
        if (code !== lastListProblem || now() - lastListProblemLoggedAt >= REPEAT_LOG_MS) {
          logProblem('list', code);
          lastListProblem = code;
          lastListProblemLoggedAt = now();
        }
        return { status: 'unavailable', processed: 0 };
      }
      const results = [];
      for (const item of items.filter(isCandidate).slice(0, MAX_PER_RUN)) {
        try {
          const result = await inbound.processReceivedEmail(item.id);
          if (!(result.attachments?.pending > 0)) {
            remember(item.id);
          }
          results.push(result.result);
        } catch (error) {
          logProblem('process', safeCode(error, 'PROCESS_FAILED'));
          results.push('error');
        }
      }
      return { status: 'ok', processed: results.length, results };
    } finally {
      running = false;
    }
  }

  function start({ intervalMs = 5 * 60_000 } = {}) {
    if (!Number.isSafeInteger(intervalMs) || intervalMs < 30_000) {
      throw new TypeError('The check interval must be at least 30 seconds.');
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
