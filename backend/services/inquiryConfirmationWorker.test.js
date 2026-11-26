import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONFIRMATION_SUBJECT,
  classifySendError,
  createInquiryConfirmationWorker,
  normalizeMessageIdDomain,
  SEND_TIMEOUT_MS,
  LEASE_SECONDS,
} from './inquiryConfirmationWorker.js';

const SENDER = 'braunwork-testing@example.test';
const RECIPIENT_NAME = 'Private Customer Name';
const RECIPIENT_EMAIL = 'private.customer@example.com';
const SID = '00000000-0000-4000-8000-000000000001';
const TOKEN = '00000000-0000-4000-8000-0000000000aa';

function job(overrides = {}) {
  return {
    submissionId: SID,
    leaseToken: TOKEN,
    action: 'send',
    rfcMessageId: `<${SID}@braunwork.test>`,
    recipientName: RECIPIENT_NAME,
    recipientEmail: RECIPIENT_EMAIL,
    ...overrides,
  };
}

function makeWorker({
  jobs = [],
  completeResult = true,
  completeError = null,
  mailbox = async () => SENDER,
  send = async () => ({ gmailMessageId: 'gmailMsg1', gmailThreadId: 'gmailThr1' }),
  find = async () => [],
  now,
  timing,
  maxJobsPerRun,
} = {}) {
  const queue = [...jobs];
  const calls = { claim: [], complete: [], purge: [], send: [], find: [], mailbox: 0 };
  const logs = [];
  const worker = createInquiryConfirmationWorker({
    queueStore: {
      async claim(args) {
        calls.claim.push(args);
        return queue.length ? [queue.shift()] : [];
      },
      async complete(args) {
        calls.complete.push(args);
        if (completeError) throw completeError;
        return typeof completeResult === 'function' ? completeResult(args) : completeResult;
      },
      async purge(days) {
        calls.purge.push(days);
        return 0;
      },
    },
    messageImporter: {
      async getConnectedMailbox() {
        calls.mailbox += 1;
        return mailbox();
      },
      async sendMessage(args) {
        calls.send.push(args);
        return send(args);
      },
      async findSentMessagesByReference(reference) {
        calls.find.push(reference);
        return find(reference);
      },
    },
    messageIdDomain: 'Braunwork.Test',
    logger: {
      error: (...a) => logs.push(a),
      warn: (...a) => logs.push(a),
      log: (...a) => logs.push(a),
    },
    ...(now ? { now } : {}),
    ...(timing ? { timing } : {}),
    ...(maxJobsPerRun ? { maxJobsPerRun } : {}),
  });
  return { worker, calls, logs };
}

const fastTiming = { leaseSeconds: 30, sendTimeoutMs: 50, checkTimeoutMs: 50, safetyMarginMs: 50 };

function assertNoPrivateData(logs) {
  const text = JSON.stringify(logs);
  assert.doesNotMatch(text, /Private Customer Name|private\.customer@example\.com|Hello |Thank you/);
}

test('normalizes the Message-ID domain with the same rule as the database', () => {
  assert.equal(normalizeMessageIdDomain(' Braunwork.Example '), 'braunwork.example');
  for (const bad of [undefined, null, '', 'localhost', '-a.com', 'a-.com', 'a..b', '.a.com',
    'a.com.', 'a_b.com', `${'a'.repeat(64)}.com`, `${'a.'.repeat(130)}com`]) {
    assert.equal(normalizeMessageIdDomain(bad), null, String(bad));
  }
  assert.throws(() => makeWorkerWithDomain('localhost'), /Message-ID domain/);
});

function makeWorkerWithDomain(messageIdDomain) {
  return createInquiryConfirmationWorker({
    queueStore: { claim() {}, complete() {}, purge() {} },
    messageImporter: { getConnectedMailbox() {}, sendMessage() {}, findSentMessagesByReference() {} },
    messageIdDomain,
  });
}

const REFERENCE = `BWC${SID.replaceAll('-', '')}`;
// A Sent-folder copy as described by findSentMessagesByReference.
function sentCopy(overrides = {}) {
  return {
    gmailMessageId: 'gmailFound1',
    gmailThreadId: 'gmailThread1',
    recipients: [RECIPIENT_EMAIL],
    subject: CONFIRMATION_SUBJECT,
    containsReference: true,
    internalDate: '1700000000000',
    ...overrides,
  };
}

function decodedBody(raw) {
  const mime = Buffer.from(raw, 'base64url').toString('utf8');
  const encoded = mime.split('\r\n\r\n').slice(1).join('').replace(/\r\n/g, '');
  return Buffer.from(encoded, 'base64').toString('utf8');
}

test('uses a 120-second lease and a 30-second send timeout by default', async () => {
  assert.equal(LEASE_SECONDS, 120);
  assert.equal(SEND_TIMEOUT_MS, 30_000);
  const { worker, calls } = makeWorker({ jobs: [job()] });
  await worker.runOnce();
  assert.deepEqual(calls.claim[0], { limit: 1, leaseSeconds: 120, messageIdDomain: 'braunwork.test' });
  assert.equal(calls.send[0].timeoutMs, 30_000);
});

test('does not claim any job when Gmail is not connected', async () => {
  const { worker, calls, logs } = makeWorker({
    jobs: [job()],
    mailbox: async () => { throw Object.assign(new Error('x'), { code: 'NOT_CONNECTED' }); },
  });
  const result = await worker.runOnce();
  assert.equal(result.status, 'unavailable');
  assert.equal(calls.claim.length, 0);
  assert.equal(calls.send.length, 0);
  assert.deepEqual(calls.purge, [90]);        // retention still runs
  assert.deepEqual(logs[0][1], { stage: 'mailbox', code: 'NOT_CONNECTED' });
});

test('sends a claimed job and records it as sent with the Gmail IDs', async () => {
  const { worker, calls, logs } = makeWorker({ jobs: [job()] });
  const result = await worker.runOnce();
  assert.deepEqual(result.results, ['sent']);
  assert.equal(calls.send.length, 1);
  const mime = Buffer.from(calls.send[0].raw, 'base64url').toString('utf8');
  assert.match(mime, new RegExp(`Message-ID: <${SID}@braunwork.test>`));
  assert.match(mime, /To: private\.customer@example\.com/);
  assert.match(mime, new RegExp(`From: ${SENDER}`));
  const body = decodedBody(calls.send[0].raw);
  assert.ok(body.startsWith(`Hello ${RECIPIENT_NAME},`));
  assert.ok(body.endsWith(`\r\n\r\nReference: ${REFERENCE}`), 'reference is the final line');
  assert.deepEqual(calls.complete, [{
    submissionId: SID, leaseToken: TOKEN, outcome: 'sent',
    gmailMessageId: 'gmailMsg1', gmailThreadId: 'gmailThr1',
  }]);
  assertNoPrivateData(logs);
});

test('classifies send errors: only proof of no send becomes retry_later or failed', () => {
  const sendFailed = (status, extra = {}) =>
    Object.assign(new Error('x'), { code: 'MESSAGE_SEND_FAILED', status, ...extra });
  const cases = [
    [sendFailed(401), 'retry_later', 'GMAIL_401'],
    [sendFailed(403), 'retry_later', 'GMAIL_403'],
    [sendFailed(429), 'retry_later', 'GMAIL_429'],
    [sendFailed(400, { authFailed: true }), 'retry_later', 'GMAIL_AUTH'],
    [sendFailed(400), 'failed', 'GMAIL_400'],
    [sendFailed(404), 'failed', 'GMAIL_404'],
    [sendFailed(408), 'uncertain', 'GMAIL_408'],
    [sendFailed(500), 'uncertain', 'GMAIL_500'],
    [sendFailed(503), 'uncertain', 'GMAIL_503'],
    [sendFailed(undefined), 'uncertain', 'GMAIL_SEND_UNKNOWN'],
    [{ code: 'MESSAGE_SEND_UNCONFIRMED' }, 'uncertain', 'GMAIL_UNCONFIRMED'],
    [{ code: 'NOT_CONNECTED' }, 'retry_later', 'NOT_CONNECTED'],
    [{ code: 'TOKEN_UNAVAILABLE' }, 'retry_later', 'TOKEN_UNAVAILABLE'],
    [{ code: 'INVALID_MESSAGE' }, 'failed', 'INVALID_MESSAGE'],
    [new TypeError('unexpected'), 'uncertain', 'GMAIL_SEND_UNKNOWN'],
    [{ code: 'ECONNRESET' }, 'uncertain', 'GMAIL_SEND_UNKNOWN'],
  ];
  for (const [error, outcome, errorCode] of cases) {
    assert.deepEqual(classifySendError(error), { outcome, errorCode }, errorCode);
  }
});

test('a send that exceeds the timeout is recorded as uncertain, never resent', async () => {
  const { worker, calls } = makeWorker({
    jobs: [job()],
    timing: fastTiming,
    send: () => new Promise(() => {}),
  });
  const result = await worker.runOnce();
  assert.deepEqual(result.results, ['uncertain']);
  assert.equal(calls.send.length, 1);
  assert.equal(calls.complete[0].outcome, 'uncertain');
  assert.equal(calls.complete[0].errorCode, 'GMAIL_TIMEOUT');
});

test('never starts a send when the lease does not have enough time left', async () => {
  let t = 1_000_000;
  const { worker, calls } = makeWorker({
    jobs: [job()],
    // The clock jumps 100 seconds between the claim and the send check.
    now: () => { const value = t; t += 100_000; return value; },
  });
  const result = await worker.runOnce();
  assert.deepEqual(result.results, ['retry_later']);
  assert.equal(calls.send.length, 0);
  assert.equal(calls.complete[0].outcome, 'retry_later');
  assert.equal(calls.complete[0].errorCode, 'LEASE_TOO_SHORT');
});

test('a lost lease after a successful send is logged and never retried', async () => {
  const { worker, calls, logs } = makeWorker({ jobs: [job()], completeResult: false });
  const result = await worker.runOnce();
  assert.equal(calls.send.length, 1);
  assert.equal(calls.complete.length, 1);
  assert.deepEqual(result.results, ['sent']);
  assert.deepEqual(logs[0][1], { stage: 'complete', code: 'LEASE_LOST' });
  assertNoPrivateData(logs);
});

test('a database error while recording is logged by code only and not retried', async () => {
  const { worker, calls, logs } = makeWorker({
    jobs: [job()],
    completeError: Object.assign(new Error(`detail ${RECIPIENT_EMAIL}`), { code: 'PGRST301' }),
  });
  await worker.runOnce();
  assert.equal(calls.send.length, 1);
  assert.deepEqual(logs[0][1], { stage: 'complete', code: 'PGRST301' });
  assertNoPrivateData(logs);
});

test('reconcile: found by reference even though Gmail replaced the Message-ID -> sent', async () => {
  // The copy's Message-ID is Gmail's own; only the reference in the body matters.
  const found = makeWorker({ jobs: [job({ action: 'reconcile' })], find: async () => [sentCopy()] });
  await found.worker.runOnce();
  assert.equal(found.calls.send.length, 0);
  assert.deepEqual(found.calls.find, [REFERENCE]);
  assert.deepEqual(found.calls.complete, [{
    submissionId: SID, leaseToken: TOKEN, outcome: 'sent',
    gmailMessageId: 'gmailFound1', gmailThreadId: 'gmailThread1',
  }]);
});

test('reconcile: no verified copy (none, or not indexed yet) -> not_found, never a send', async () => {
  const absent = makeWorker({ jobs: [job({ action: 'reconcile' })], find: async () => [] });
  await absent.worker.runOnce();
  assert.equal(absent.calls.send.length, 0);
  assert.deepEqual(absent.calls.complete.map((c) => c.outcome), ['not_found']);
});

test('reconcile: delayed indexing is found on a later check, still without sending', async () => {
  let checks = 0;
  const find = async () => (checks++ === 0 ? [] : [sentCopy()]);
  const first = makeWorker({ jobs: [job({ action: 'reconcile' })], find });
  await first.worker.runOnce();
  const second = makeWorker({ jobs: [job({ action: 'reconcile' })], find });
  await second.worker.runOnce();
  assert.deepEqual([...first.calls.complete, ...second.calls.complete].map((c) => c.outcome),
    ['not_found', 'sent']);
  assert.equal(first.calls.send.length + second.calls.send.length, 0);
});

test('reconcile: duplicate verified copies -> sent with DUPLICATE_SENT, using the earliest', async () => {
  const { worker, calls } = makeWorker({
    jobs: [job({ action: 'reconcile' })],
    find: async () => [
      sentCopy({ gmailMessageId: 'laterCopy', internalDate: '1700000009000' }),
      sentCopy({ gmailMessageId: 'earliestCopy', gmailThreadId: 'thrEarly', internalDate: '1700000001000' }),
    ],
  });
  const result = await worker.runOnce();
  assert.deepEqual(result.results, ['duplicate']);
  assert.deepEqual(calls.complete, [{
    submissionId: SID, leaseToken: TOKEN, outcome: 'sent',
    gmailMessageId: 'earliestCopy', gmailThreadId: 'thrEarly', errorCode: 'DUPLICATE_SENT',
  }]);
  assert.equal(calls.send.length, 0);
});

test('reconcile: copies with the reference but wrong recipient/subject/body are not accepted', async () => {
  const mismatches = [
    sentCopy({ recipients: ['someone.else@example.com'] }),
    sentCopy({ recipients: [RECIPIENT_EMAIL, 'extra@example.com'] }),
    sentCopy({ subject: 'Different subject' }),
    sentCopy({ containsReference: false }),
    sentCopy({ gmailMessageId: '../bad' }),
  ];
  for (const copy of mismatches) {
    const { worker, calls, logs } = makeWorker({ jobs: [job({ action: 'reconcile' })], find: async () => [copy] });
    await worker.runOnce();
    assert.deepEqual(calls.complete.map((c) => c.outcome), ['not_found']);
    assert.equal(calls.send.length, 0);
    assert.deepEqual(logs[0][1], { stage: 'reconcile', code: 'REFERENCE_MISMATCH' });
    assertNoPrivateData(logs);
  }
});

test('reconcile: a job without a recipient cannot be verified -> retry_later', async () => {
  const { worker, calls } = makeWorker({ jobs: [job({ action: 'reconcile', recipientEmail: null })] });
  await worker.runOnce();
  assert.equal(calls.find.length, 0);
  assert.deepEqual(calls.complete.map((c) => [c.outcome, c.errorCode]), [['retry_later', 'INVALID_JOB']]);
});

test('no uncertain job can trigger a send, whatever the Sent-folder check returns', async () => {
  const outcomes = [
    async () => [],
    async () => [sentCopy()],
    async () => [sentCopy(), sentCopy({ gmailMessageId: 'second' })],
    async () => [sentCopy({ recipients: ['x@example.com'] })],
    async () => { throw Object.assign(new Error('x'), { code: 'MESSAGE_SEARCH_FAILED' }); },
    () => new Promise(() => {}),
  ];
  for (const find of outcomes) {
    const { worker, calls } = makeWorker({ jobs: [job({ action: 'reconcile' })], find, timing: fastTiming });
    await worker.runOnce();
    assert.equal(calls.send.length, 0);
  }
});

test('reconcile: a failed, timed-out or invalid search is retry_later, never not_found', async () => {
  const scenarios = [
    [async () => { throw Object.assign(new Error('x'), { code: 'MESSAGE_SEARCH_FAILED' }); }, 'MESSAGE_SEARCH_FAILED'],
    [async () => { throw Object.assign(new Error('x'), { code: 'MESSAGE_FETCH_FAILED' }); }, 'MESSAGE_FETCH_FAILED'],
    [async () => { throw new Error('no code'); }, 'GMAIL_SEARCH_FAILED'],
    [() => new Promise(() => {}), 'GMAIL_SEARCH_TIMEOUT'],
    [async () => ({ gmailMessageId: 'not-an-array' }), 'INVALID_GMAIL_RESULT'],
    [async () => undefined, 'INVALID_GMAIL_RESULT'],
  ];
  for (const [find, errorCode] of scenarios) {
    const { worker, calls } = makeWorker({ jobs: [job({ action: 'reconcile' })], find, timing: fastTiming });
    await worker.runOnce();
    assert.equal(calls.send.length, 0, errorCode);
    assert.deepEqual(
      calls.complete.map((c) => [c.outcome, c.errorCode]),
      [['retry_later', errorCode]],
      errorCode,
    );
  }
});

test('an invalid recipient is a definite failure and nothing is sent', async () => {
  const { worker, calls, logs } = makeWorker({ jobs: [job({ recipientEmail: 'not-an-email' })] });
  await worker.runOnce();
  assert.equal(calls.send.length, 0);
  assert.deepEqual(calls.complete.map((c) => [c.outcome, c.errorCode]), [['failed', 'INVALID_MESSAGE']]);
  assertNoPrivateData(logs);
});

test('an invalid claimed job is skipped without sending or recording', async () => {
  for (const bad of [
    job({ leaseToken: 'nope' }),
    job({ action: 'resend' }),
    job({ rfcMessageId: '<x@localhost>' }),
  ]) {
    const { worker, calls, logs } = makeWorker({ jobs: [bad] });
    const result = await worker.runOnce();
    assert.deepEqual(result.results, ['invalid']);
    assert.equal(calls.send.length, 0);
    assert.equal(calls.complete.length, 0);
    assert.deepEqual(logs[0][1], { stage: 'claim', code: 'INVALID_JOB' });
  }
});

test('processes several jobs one claim at a time, up to the per-run limit', async () => {
  const jobs = [1, 2, 3].map((n) => job({
    submissionId: `00000000-0000-4000-8000-00000000000${n}`,
    rfcMessageId: `<00000000-0000-4000-8000-00000000000${n}@braunwork.test>`,
  }));
  const { worker, calls } = makeWorker({ jobs, maxJobsPerRun: 2 });
  const result = await worker.runOnce();
  assert.equal(result.processed, 2);
  assert.equal(calls.claim.length, 2);
  assert.ok(calls.claim.every((c) => c.limit === 1));
  assert.equal(calls.send.length, 2);
});

test('a second run while one is in progress does nothing', async () => {
  let release;
  const { worker, calls } = makeWorker({
    jobs: [job()],
    send: () => new Promise((resolve) => {
      release = () => resolve({ gmailMessageId: 'm1', gmailThreadId: 't1' });
    }),
  });
  const first = worker.runOnce();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(await worker.runOnce(), { status: 'busy', processed: 0 });
  release();
  await first;
  assert.equal(calls.send.length, 1);
});

test('runs the 90-day retention purge at most once a day', async () => {
  let t = 0;
  const { worker, calls } = makeWorker({ now: () => t });
  await worker.runOnce();
  t = 23 * 60 * 60 * 1000;
  await worker.runOnce();
  assert.deepEqual(calls.purge, [90]);
  t = 25 * 60 * 60 * 1000;
  await worker.runOnce();
  assert.deepEqual(calls.purge, [90, 90]);
});

test('worker timing must fit inside the lease', () => {
  assert.throws(() => createInquiryConfirmationWorker({
    queueStore: { claim() {}, complete() {}, purge() {} },
    messageImporter: { getConnectedMailbox() {}, sendMessage() {}, findSentMessagesByReference() {} },
    messageIdDomain: 'braunwork.test',
    timing: { leaseSeconds: 30, sendTimeoutMs: 30_000, safetyMarginMs: 15_000 },
  }), /fit inside the lease/);
});
