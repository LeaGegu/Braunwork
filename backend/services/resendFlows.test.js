import assert from 'node:assert/strict';
import test from 'node:test';
import { readEmailSettings } from './emailSettings.js';
import { replyCodeFor, replyCodeHash } from './replyCodes.js';
import { ResendRequestError } from './resendClient.js';
import { createResendOutboundWorker } from './resendOutboundWorker.js';
import { createResendReplyService } from './resendReplyService.js';
import { createResendInboundService, storageKeyFor } from './resendInboundService.js';
import { createResendInboundPoller } from './resendInboundPoller.js';

const SECRET = 's'.repeat(40);
const INQUIRY = '00000000-0000-4000-8000-000000000101';
const SUB = '00000000-0000-4000-8000-000000000201';
const LEASE = '00000000-0000-4000-8000-0000000002aa';
const USER = '00000000-0000-4000-8000-000000000301';
const REQ = '00000000-0000-4000-8000-000000000401';
const MSG = '00000000-0000-4000-8000-000000000501';
const quiet = { error() {} };

const settings = (extra = {}) => readEmailSettings({
  EMAIL_PROVIDER: 'resend',
  RESEND_API_KEY: 're_testkey_0123456789',
  EMAIL_FROM_ADDRESS: 'inquiries@mail.example.test',
  EMAIL_REPLY_DOMAIN: 'reply.example.test',
  EMAIL_REPLY_CODE_SECRET: SECRET,
  ...extra,
});

function fakeStore(overrides = {}) {
  const calls = [];
  const log = (name, value) => async (args) => {
    calls.push({ name, args });
    return typeof value === 'function' ? value(args) : value;
  };
  let confirmationJobs = overrides.confirmationJobs ?? [];
  let noticeJobs = overrides.noticeJobs ?? [];
  const store = {
    registerReplyCode: overrides.registerReplyCode ?? (async (...args) => { calls.push({ name: 'registerReplyCode', args }); }),
    claimConfirmations: async (args) => { calls.push({ name: 'claimConfirmations', args }); const j = confirmationJobs; confirmationJobs = []; return j; },
    completeConfirmation: log('completeConfirmation', overrides.completeResult ?? true),
    claimNotices: async (args) => { calls.push({ name: 'claimNotices', args }); const j = noticeJobs; noticeJobs = []; return j; },
    completeNotice: log('completeNotice', true),
    completeReply: overrides.completeReply ?? log('completeReply', MSG),
    setReplyOutcome: log('setReplyOutcome', 'x'),
    recordInboundEmail: overrides.recordInboundEmail ?? log('recordInboundEmail', {
      inboundId: '00000000-0000-4000-8000-000000000601', status: 'attached', inquiryId: INQUIRY, messageId: MSG, isNew: true,
    }),
    addInboundAttachment: log('addInboundAttachment', '00000000-0000-4000-8000-000000000701'),
    purgeRejectedInbound: log('purgeRejectedInbound', 0),
    recordDeliveryEvent: log('recordDeliveryEvent', true),
  };
  return { store, calls };
}

function fakeResend(send) {
  const sends = [];
  return {
    sends,
    sendEmail: async (payload, options) => {
      sends.push({ payload, options });
      return send(payload, options);
    },
  };
}

const job = (extra = {}) => ({
  submissionId: SUB, leaseToken: LEASE, action: 'send', recipientName: 'Ana', recipientEmail: 'ana@example.test', inquiryId: INQUIRY, ...extra,
});

test('worker: registers the reply code, sends with the confirmation key, records sent', async () => {
  const { store, calls } = fakeStore({ confirmationJobs: [job()] });
  const resend = fakeResend(async () => 'em_1');
  const worker = createResendOutboundWorker({ settings: settings(), store, resend, logger: quiet });
  const result = await worker.runOnce();
  assert.deepEqual(result.confirmations, ['sent']);
  const code = replyCodeFor(SECRET, INQUIRY);
  const register = calls.find((c) => c.name === 'registerReplyCode');
  assert.deepEqual(register.args, [INQUIRY, replyCodeHash(code)]);
  assert.ok(calls.indexOf(register) < calls.findIndex((c) => c.name === 'completeConfirmation'));
  assert.equal(resend.sends[0].options.idempotencyKey, `confirmation/${SUB}`);
  assert.equal(resend.sends[0].payload.reply_to, `reply+${code}@reply.example.test`);
  const done = calls.find((c) => c.name === 'completeConfirmation').args;
  assert.equal(done.outcome, 'sent');
  assert.equal(done.providerMessageId, 'em_1');
  // No notice address: notices are not claimed.
  assert.ok(!calls.some((c) => c.name === 'claimNotices'));
});

test('worker: a repeat ("reconcile") sends the identical payload with the same key', async () => {
  const payloads = [];
  for (const action of ['send', 'reconcile']) {
    const { store } = fakeStore({ confirmationJobs: [job({ action })] });
    const resend = fakeResend(async () => 'em_1');
    await createResendOutboundWorker({ settings: settings(), store, resend, logger: quiet }).runOnce();
    payloads.push(resend.sends[0]);
  }
  assert.deepEqual(payloads[0], payloads[1]);
});

test('worker: failures map to safe outcomes; a timeout is uncertain', async () => {
  const cases = [
    [new ResendRequestError({ status: 409 }), 'uncertain'],
    [new ResendRequestError({ status: 0, timedOut: true }), 'uncertain'],
    [new ResendRequestError({ status: 500 }), 'uncertain'],
    [new ResendRequestError({ status: 429 }), 'retry_later'],
    [new ResendRequestError({ status: 422 }), 'failed'],
  ];
  for (const [error, outcome] of cases) {
    const { store, calls } = fakeStore({ confirmationJobs: [job()] });
    const resend = fakeResend(async () => { throw error; });
    await createResendOutboundWorker({ settings: settings(), store, resend, logger: quiet }).runOnce();
    const done = calls.find((c) => c.name === 'completeConfirmation').args;
    assert.equal(done.outcome, outcome);
    assert.equal(done.providerMessageId, undefined);
  }
});

test('worker: reply code registration failing means nothing is sent (retry_later)', async () => {
  const { store, calls } = fakeStore({
    confirmationJobs: [job()],
    registerReplyCode: async () => { throw Object.assign(new Error('x'), { code: 'REPLY_CODE_FAILED' }); },
  });
  const resend = fakeResend(async () => 'em_1');
  await createResendOutboundWorker({ settings: settings(), store, resend, logger: quiet }).runOnce();
  assert.equal(resend.sends.length, 0);
  assert.equal(calls.find((c) => c.name === 'completeConfirmation').args.outcome, 'retry_later');
});

test('worker: no send is started without enough lease time left', async () => {
  let clock = 0;
  const { store, calls } = fakeStore({ confirmationJobs: [job()] });
  store.registerReplyCode = async () => { clock += 100_000; };
  const resend = fakeResend(async () => 'em_1');
  await createResendOutboundWorker({ settings: settings(), store, resend, logger: quiet, now: () => clock }).runOnce();
  assert.equal(resend.sends.length, 0);
  assert.equal(calls.find((c) => c.name === 'completeConfirmation').args.errorCode, 'LEASE_TOO_SHORT');
});

test('worker: notices go to the notice address with the notice key, no customer address', async () => {
  const { store, calls } = fakeStore({
    noticeJobs: [{ inquiryId: INQUIRY, leaseToken: LEASE, action: 'send', name: 'Ana', category: 'Residential', subject: 'House', createdAt: '2026-12-17T02:00:00Z' }],
  });
  const resend = fakeResend(async () => 'em_n');
  const result = await createResendOutboundWorker({
    settings: settings({ EMAIL_NOTICE_ADDRESS: 'office@example.test' }), store, resend, logger: quiet,
  }).runOnce();
  assert.deepEqual(result.notices, ['sent']);
  assert.equal(resend.sends[0].options.idempotencyKey, `notice/${INQUIRY}`);
  assert.deepEqual(resend.sends[0].payload.to, ['office@example.test']);
  assert.equal(resend.sends[0].payload.reply_to, undefined);
  assert.equal(calls.find((c) => c.name === 'completeNotice').args.providerMessageId, 'em_n');
});

test('worker: refuses to start unless the provider is a ready resend', () => {
  const { store } = fakeStore();
  const resend = fakeResend(async () => 'x');
  assert.throws(() => createResendOutboundWorker({ settings: readEmailSettings({}), store, resend }));
  assert.throws(() => createResendOutboundWorker({ settings: readEmailSettings({ EMAIL_PROVIDER: 'resend' }), store, resend }));
});

// --- replies -----------------------------------------------------------------

function staffClient(reservation) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ name, args });
      return typeof reservation === 'function' ? reservation(args) : reservation;
    },
  };
}

const inquiry = { id: INQUIRY, email: 'Ana@Example.test', subject: 'Kitchen' };
const reserved = (extra = {}) => ({
  data: [{ request_status: 'sending', is_new: true, sent_provider_message_id: null, sent_outbound_message_id: null, ...extra }],
  error: null,
});

test('reply: reserves with the own token, sends with the reply key, completes as the session user', async () => {
  const { store, calls } = fakeStore();
  const resend = fakeResend(async () => 'em_r');
  const service = createResendReplyService({ settings: settings(), store, resend, logger: quiet });
  const client = staffClient(reserved());
  const result = await service.sendReply({ authenticatedSupabase: client, inquiry, userId: USER, requestId: REQ, body: ' Hello ' });
  assert.deepEqual(result, { messageId: MSG, replayed: false });
  assert.equal(client.calls[0].name, 'reserve_email_reply');
  assert.equal(client.calls[0].args.p_recipient_email, 'ana@example.test');
  assert.equal(client.calls[0].args.p_body, 'Hello');
  assert.equal(client.calls[0].args.p_in_reply_to, null);
  assert.equal(resend.sends[0].options.idempotencyKey, `reply/${REQ}`);
  assert.equal(resend.sends[0].payload.subject, 'Re: Kitchen');
  const complete = calls.find((c) => c.name === 'completeReply').args;
  assert.equal(complete.actorId, USER);
  assert.equal(complete.providerMessageId, 'em_r');
});

test('reply: threads on the stored Message-ID of the customer email answered', async () => {
  const { store } = fakeStore();
  const resend = fakeResend(async () => 'em_r');
  const service = createResendReplyService({ settings: settings(), store, resend, logger: quiet });
  const client = staffClient(reserved());
  await service.sendReply({
    authenticatedSupabase: client, inquiry, userId: USER, requestId: REQ, body: 'Hi',
    replyToMessage: {
      id: MSG, message_type: 'inbound', sender_id: null, sender_email: 'other@example.test', subject: 'Re: Kitchen',
      rfc_message_id: '<c@mail.test>', references_header: '<a@mail.test>',
    },
  });
  assert.equal(client.calls[0].args.p_in_reply_to, '<c@mail.test>');
  assert.equal(client.calls[0].args.p_references_header, '<a@mail.test> <c@mail.test>');
  assert.equal(client.calls[0].args.p_recipient_email, 'other@example.test');
  assert.deepEqual(resend.sends[0].payload.headers, { 'In-Reply-To': '<c@mail.test>', References: '<a@mail.test> <c@mail.test>' });
});

test('reply: already sent replays; unsure or in progress never sends', async () => {
  const { store } = fakeStore();
  const resend = fakeResend(async () => 'em_r');
  const service = createResendReplyService({ settings: settings(), store, resend, logger: quiet });
  const replay = await service.sendReply({
    authenticatedSupabase: staffClient(reserved({ request_status: 'sent', is_new: false, sent_outbound_message_id: MSG })),
    inquiry, userId: USER, requestId: REQ, body: 'Hi',
  });
  assert.deepEqual(replay, { messageId: MSG, replayed: true });
  for (const row of [{ request_status: 'sending', is_new: false }, { request_status: 'unconfirmed', is_new: false }]) {
    await assert.rejects(
      () => service.sendReply({ authenticatedSupabase: staffClient(reserved(row)), inquiry, userId: USER, requestId: REQ, body: 'Hi' }),
      (e) => e.code === 'SEND_OUTCOME_UNKNOWN',
    );
  }
  assert.equal(resend.sends.length, 0);
});

test('reply: unknown result is recorded uncertain; a refusal is recorded failed', async () => {
  for (const [error, outcome, code] of [
    [new ResendRequestError({ status: 0, timedOut: true }), 'uncertain', 'SEND_OUTCOME_UNKNOWN'],
    [new ResendRequestError({ status: 409 }), 'uncertain', 'SEND_OUTCOME_UNKNOWN'],
    [new ResendRequestError({ status: 422 }), 'failed', 'EMAIL_SEND_FAILED'],
    [new ResendRequestError({ status: 403 }), 'failed', 'EMAIL_SEND_FAILED'],
  ]) {
    const { store, calls } = fakeStore();
    const resend = fakeResend(async () => { throw error; });
    const service = createResendReplyService({ settings: settings(), store, resend, logger: quiet });
    await assert.rejects(
      () => service.sendReply({ authenticatedSupabase: staffClient(reserved()), inquiry, userId: USER, requestId: REQ, body: 'Hi' }),
      (e) => e.code === code,
    );
    assert.equal(calls.find((c) => c.name === 'setReplyOutcome').args.outcome, outcome);
  }
});

test('reply: a send that cannot be recorded is uncertain, never "failed"', async () => {
  const { store, calls } = fakeStore({ completeReply: async () => { throw new Error('db'); } });
  const resend = fakeResend(async () => 'em_r');
  const service = createResendReplyService({ settings: settings(), store, resend, logger: quiet });
  await assert.rejects(
    () => service.sendReply({ authenticatedSupabase: staffClient(reserved()), inquiry, userId: USER, requestId: REQ, body: 'Hi' }),
    (e) => e.code === 'SEND_OUTCOME_UNKNOWN',
  );
  assert.equal(calls.find((c) => c.name === 'setReplyOutcome').args.outcome, 'uncertain');
});

test('reply: database refusals map to clear codes', async () => {
  const { store } = fakeStore();
  const service = createResendReplyService({ settings: settings(), store, resend: fakeResend(async () => 'x'), logger: quiet });
  for (const [dbCode, code] of [['42501', 'FORBIDDEN'], ['P0002', 'NOT_FOUND'], ['22023', 'INVALID_REPLY'], ['23505', 'REQUEST_CONFLICT'], ['XX000', 'DATABASE_UNAVAILABLE']]) {
    await assert.rejects(
      () => service.sendReply({ authenticatedSupabase: staffClient({ data: null, error: { code: dbCode } }), inquiry, userId: USER, requestId: REQ, body: 'Hi' }),
      (e) => e.code === code,
    );
  }
});

// --- receiving ---------------------------------------------------------------

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
  Buffer.from('IHDR'), Buffer.alloc(25), Buffer.from('IEND'), Buffer.alloc(4),
]);

function fakeInboundResend(detail, files = {}) {
  return {
    getReceivedEmail: async () => detail,
    getReceivedAttachment: async (emailId, id) => ({ download_url: `https://files.example.test/${id}` }),
    downloadAttachment: async (url) => {
      const id = url.split('/').pop();
      if (!(id in files)) throw new ResendRequestError({ status: 500, code: 'DOWNLOAD_FAILED' });
      return files[id];
    },
  };
}

function fakeStorage() {
  const objects = new Map();
  return {
    objects,
    from: () => ({
      upload: async (path, bytes) => {
        if (objects.has(path)) return { error: { statusCode: '409' } };
        objects.set(path, bytes);
        return { error: null };
      },
      download: async (path) => ({ data: objects.has(path) ? new Blob([objects.get(path)]) : null, error: null }),
    }),
  };
}

const code = replyCodeFor(SECRET, INQUIRY);
const detail = (extra = {}) => ({
  id: 'em_in',
  from: 'Ana <Ana@Example.test>',
  to: [`reply+${code}@reply.example.test`],
  subject: 'Re: Kitchen\r\nx',
  text: 'Thanks',
  html: '<p>Thanks</p>',
  created_at: '2026-12-17T03:00:00Z',
  headers: { 'Message-ID': '<m1@mail.test>', References: '<a@x> <b@x>' },
  authentication: { spf: { result: 'pass' }, dkim: 'PASS', dmarc: { status: 'pass' } },
  attachments: [{ id: 'att1', filename: 'plan.png', content_type: 'image/png', size: PNG.length }],
  ...extra,
});

test('inbound: records with the code hash, cleans fields, stores allowed attachments', async () => {
  const { store, calls } = fakeStore();
  const storage = fakeStorage();
  const inbound = createResendInboundService({
    settings: settings(), store, resend: fakeInboundResend(detail(), { att1: PNG }), storageClient: storage, logger: quiet,
  });
  const result = await inbound.processReceivedEmail('em_in');
  assert.equal(result.result, 'attached');
  assert.deepEqual(result.attachments, { stored: 1, skipped: 0, pending: 0 });
  const recorded = calls.find((c) => c.name === 'recordInboundEmail').args;
  assert.equal(recorded.codeHash, replyCodeHash(code));
  assert.equal(recorded.senderEmail, 'ana@example.test');
  assert.equal(recorded.subject, 'Re: Kitchen x');
  assert.equal(recorded.rfcMessageId, '<m1@mail.test>');
  assert.equal(recorded.referencesHeader, '<a@x> <b@x>');
  assert.deepEqual([recorded.spf, recorded.dkim, recorded.dmarc], ['pass', 'pass', 'pass']);
  const added = calls.find((c) => c.name === 'addInboundAttachment').args;
  assert.equal(added.mimeType, 'image/png');
  assert.equal(added.storageKey, storageKeyFor('em_in', 'att1'));
  assert.ok(storage.objects.has(`${INQUIRY}/em_in/${added.storageKey}`));
  // Repeating it stores nothing twice (same bytes accepted).
  await inbound.processReceivedEmail('em_in');
  assert.equal(storage.objects.size, 1);
});

test('inbound: email not sent to the reply domain is ignored; an unknown code still records (held)', async () => {
  const { store, calls } = fakeStore({
    recordInboundEmail: async (args) => { calls.push({ name: 'recordInboundEmail', args }); return { inboundId: MSG, status: 'held', inquiryId: null, messageId: null, isNew: true }; },
  });
  const ignored = await createResendInboundService({
    settings: settings(), store, resend: fakeInboundResend(detail({ to: ['someone@else.test'] })), storageClient: fakeStorage(), logger: quiet,
  }).processReceivedEmail('em_in');
  assert.deepEqual(ignored, { result: 'ignored' });
  const held = await createResendInboundService({
    settings: settings(), store, resend: fakeInboundResend(detail({ to: ['reply+nothing@reply.example.test'] })), storageClient: fakeStorage(), logger: quiet,
  }).processReceivedEmail('em_in');
  assert.equal(held.result, 'held');
  assert.equal(calls.find((c) => c.name === 'recordInboundEmail').args.codeHash, null);
  assert.ok(!calls.some((c) => c.name === 'addInboundAttachment'));
});

test('inbound: disallowed or failed attachments are skipped or pending, never stored', async () => {
  const { store, calls } = fakeStore();
  const inbound = createResendInboundService({
    settings: settings(),
    store,
    resend: fakeInboundResend(detail({
      attachments: [
        { id: 'exe', filename: 'x.exe', size: 10 },
        { id: 'big', filename: 'b.pdf', size: 30 * 1024 * 1024 },
        { id: 'gone', filename: 'g.png', size: 10 },
      ],
    }), { exe: Buffer.from([0x4d, 0x5a, 0x00, 0x01]) }),
    storageClient: fakeStorage(),
    logger: quiet,
  });
  const result = await inbound.processReceivedEmail('em_in');
  assert.deepEqual(result.attachments, { stored: 0, skipped: 2, pending: 1 });
  assert.ok(!calls.some((c) => c.name === 'addInboundAttachment'));
});

test('poller: processes new reply-domain emails once, skips others and old ones', async () => {
  const { store } = fakeStore();
  const processed = [];
  const now = Date.parse('2026-12-17T05:00:00Z');
  const poller = createResendInboundPoller({
    settings: settings(),
    store,
    now: () => now,
    logger: quiet,
    resend: {
      listReceivedEmails: async () => ({
        items: [
          { id: 'a', to: [`reply+${code}@reply.example.test`], created_at: '2026-12-17T04:00:00Z' },
          { id: 'b', to: ['other@else.test'], created_at: '2026-12-17T04:00:00Z' },
          { id: 'c', to: [`reply+${code}@reply.example.test`], created_at: '2026-12-01T04:00:00Z' },
        ],
      }),
    },
    inbound: { processReceivedEmail: async (id) => { processed.push(id); return { result: 'attached', attachments: { pending: 0 } }; } },
  });
  await poller.runOnce();
  await poller.runOnce();
  assert.deepEqual(processed, ['a']);
});

test('poller: an email with pending attachments is looked at again next time', async () => {
  const { store, calls } = fakeStore();
  const processed = [];
  const poller = createResendInboundPoller({
    settings: settings(),
    store,
    logger: quiet,
    resend: { listReceivedEmails: async () => ({ items: [{ id: 'a', to: [`reply+${code}@reply.example.test`] }] }) },
    inbound: { processReceivedEmail: async (id) => { processed.push(id); return { result: 'attached', attachments: { pending: 1 } }; } },
  });
  await poller.runOnce();
  await poller.runOnce();
  assert.deepEqual(processed, ['a', 'a']);
  assert.equal(calls.filter((c) => c.name === 'purgeRejectedInbound').length, 1);
  assert.equal(calls.find((c) => c.name === 'purgeRejectedInbound').args, 30);
});

test('poller: a list failure is logged once per kind, by code only', async () => {
  const { store } = fakeStore();
  const logs = [];
  const poller = createResendInboundPoller({
    settings: settings(),
    store,
    logger: { error: (...args) => logs.push(args) },
    resend: { listReceivedEmails: async () => { throw new ResendRequestError({ status: 401 }); } },
    inbound: { processReceivedEmail: async () => ({}) },
  });
  await poller.runOnce();
  await poller.runOnce();
  assert.equal(logs.length, 1);
  assert.deepEqual(logs[0][1], { stage: 'list', code: 'RESEND_401' });
});

test('poller: a failure that goes on is logged again hourly, and recovery is logged', async () => {
  const { store } = fakeStore();
  const errors = [];
  const infos = [];
  let clock = Date.parse('2026-12-17T10:00:00Z');
  let failing = true;
  const poller = createResendInboundPoller({
    settings: settings(),
    store,
    now: () => clock,
    logger: { error: (...args) => errors.push(args), info: (...args) => infos.push(args) },
    resend: {
      listReceivedEmails: async () => {
        if (failing) throw new ResendRequestError({ status: 0, timedOut: false });
        return { items: [] };
      },
    },
    inbound: { processReceivedEmail: async () => ({}) },
  });
  await poller.runOnce();
  clock += 30 * 60 * 1000;
  await poller.runOnce();
  assert.equal(errors.length, 1);
  clock += 31 * 60 * 1000;
  await poller.runOnce();
  assert.equal(errors.length, 2);
  assert.deepEqual(errors[1][1], errors[0][1]);
  assert.equal(infos.length, 0);
  failing = false;
  await poller.runOnce();
  await poller.runOnce();
  assert.equal(infos.length, 1);
  assert.equal(infos[0][0], 'Received email check is working again.');
  assert.deepEqual(infos[0][1], { after: errors[0][1].code });
  failing = true;
  await poller.runOnce();
  assert.equal(errors.length, 3);
});

test('worker: wake() runs at once instead of at the next regular run, and never twice at once', async () => {
  const { store, calls } = fakeStore({ confirmationJobs: [] });
  const resend = fakeResend(async () => 'em_w');
  const worker = createResendOutboundWorker({ settings: settings(), store, resend, logger: quiet });
  assert.equal(worker.wake(), false, 'a stopped worker does not wake');
  worker.start({ intervalMs: 3_600_000 });
  try {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const claimsAfterStart = calls.filter((c) => c.name === 'claimConfirmations').length;
    assert.equal(claimsAfterStart, 1, 'the first run happens at start');
    // A new inquiry was saved: without wake() it would wait an hour here.
    assert.equal(worker.wake(), true);
    assert.equal(worker.wake(), true, 'a second wake before the run changes nothing');
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(calls.filter((c) => c.name === 'claimConfirmations').length, 2);
  } finally {
    worker.stop();
  }
});

test('worker: a wake during a run asks for exactly one more run right after it', async () => {
  let release;
  let claims = 0;
  const { store } = fakeStore();
  store.claimConfirmations = async () => {
    claims += 1;
    if (claims === 1) {
      await new Promise((resolve) => { release = resolve; });
    }
    return [];
  };
  const worker = createResendOutboundWorker({ settings: settings(), store, resend: fakeResend(async () => 'x'), logger: quiet });
  worker.start({ intervalMs: 3_600_000 });
  try {
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(claims, 1);
    assert.equal(worker.wake(), true);
    assert.equal(worker.wake(), true);
    release();
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(claims, 2, 'one more run, not one per wake');
  } finally {
    worker.stop();
  }
});
