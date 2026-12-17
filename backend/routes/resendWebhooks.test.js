import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import express from 'express';
import test from 'node:test';
import { createResendWebhookRouter, verifyWebhookSignature } from './resendWebhooks.js';
import { createReceivedEmailsRouter } from './receivedEmails.js';

const SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
const quiet = { error() {} };

function sign(secret, id, timestamp, body) {
  const key = Buffer.from(secret.slice(6), 'base64');
  return `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
}

test('signature: the published Svix example verifies', () => {
  // Example from Svix's documentation of the signing scheme.
  assert.equal(verifyWebhookSignature({
    secret: SECRET,
    id: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
    timestamp: '1614265330',
    signatureHeader: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
    rawBody: Buffer.from('{"test": 2432232314}'),
    nowSeconds: 1614265330,
  }), true);
});

test('signature: wrong secret, changed body, old timestamp or bad header are refused', () => {
  const body = '{"type":"x"}';
  const good = { secret: SECRET, id: 'msg_1', timestamp: '1000', rawBody: Buffer.from(body), nowSeconds: 1000 };
  const signature = sign(SECRET, 'msg_1', '1000', body);
  assert.equal(verifyWebhookSignature({ ...good, signatureHeader: signature }), true);
  assert.equal(verifyWebhookSignature({ ...good, signatureHeader: `v1,bad ${signature}` }), true);
  assert.equal(verifyWebhookSignature({ ...good, signatureHeader: sign('whsec_b3RoZXJzZWNyZXRvdGhlcnNlY3JldA==', 'msg_1', '1000', body) }), false);
  assert.equal(verifyWebhookSignature({ ...good, rawBody: Buffer.from('{"type":"y"}'), signatureHeader: signature }), false);
  assert.equal(verifyWebhookSignature({ ...good, nowSeconds: 1000 + 301, signatureHeader: signature }), false);
  assert.equal(verifyWebhookSignature({ ...good, signatureHeader: signature.replace('v1,', 'v2,') }), false);
  assert.equal(verifyWebhookSignature({ ...good, id: 'bad id', signatureHeader: signature }), false);
});

async function withApp(app, run) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

function webhookApp({ secret = SECRET, process = async () => ({ result: 'attached' }) } = {}) {
  const calls = [];
  const app = express();
  app.use('/api/webhooks/resend', createResendWebhookRouter({
    webhookSecret: secret,
    logger: quiet,
    now: () => 2_000_000_000_000,
    inbound: { processReceivedEmail: async (id) => { calls.push({ name: 'process', id }); return process(id); } },
    store: { recordDeliveryEvent: async (args) => { calls.push({ name: 'event', args }); return true; } },
  }));
  // A JSON parser after it must not matter.
  app.use(express.json());
  return { app, calls };
}

async function post(url, body, { id = 'msg_1', timestamp = '2000000000', secret = SECRET } = {}) {
  return fetch(`${url}/api/webhooks/resend`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'svix-id': id,
      'svix-timestamp': timestamp,
      'svix-signature': sign(secret, id, timestamp, body),
    },
    body,
  });
}

test('webhook: a signed email.received fetches and records the email', async () => {
  const { app, calls } = webhookApp();
  await withApp(app, async (url) => {
    const response = await post(url, JSON.stringify({ type: 'email.received', data: { email_id: 'em_1' } }));
    assert.equal(response.status, 200);
  });
  assert.deepEqual(calls, [{ name: 'process', id: 'em_1' }]);
});

test('webhook: delivery events are recorded once per event ID', async () => {
  const { app, calls } = webhookApp();
  await withApp(app, async (url) => {
    const body = JSON.stringify({ type: 'email.bounced', created_at: '2026-12-17T03:00:00Z', data: { email_id: 'em_2' } });
    assert.equal((await post(url, body, { id: 'msg_ev' })).status, 200);
    const ignored = await post(url, JSON.stringify({ type: 'contact.created', data: {} }));
    assert.equal(ignored.status, 200);
  });
  assert.deepEqual(calls, [{
    name: 'event',
    args: { eventId: 'msg_ev', providerMessageId: 'em_2', eventType: 'bounced', occurredAt: '2026-12-17T03:00:00.000Z' },
  }]);
});

test('webhook: unsigned, wrongly signed or stale requests are refused and do nothing', async () => {
  const { app, calls } = webhookApp();
  await withApp(app, async (url) => {
    const body = JSON.stringify({ type: 'email.received', data: { email_id: 'em_1' } });
    const unsigned = await fetch(`${url}/api/webhooks/resend`, { method: 'POST', body, headers: { 'content-type': 'application/json' } });
    assert.equal(unsigned.status, 401);
    assert.equal((await post(url, body, { secret: 'whsec_b3RoZXJzZWNyZXRvdGhlcnNlY3JldA==' })).status, 401);
    assert.equal((await post(url, body, { timestamp: '1000' })).status, 401);
  });
  assert.deepEqual(calls, []);
});

test('webhook: without a secret the route answers 404; a processing failure answers 503', async () => {
  const off = webhookApp({ secret: null });
  await withApp(off.app, async (url) => {
    assert.equal((await post(url, '{}')).status, 404);
  });
  const failing = webhookApp({ process: async () => { throw Object.assign(new Error('x'), { code: 'RESEND_500' }); } });
  await withApp(failing.app, async (url) => {
    const response = await post(url, JSON.stringify({ type: 'email.received', data: { email_id: 'em_1' } }));
    assert.equal(response.status, 503);
  });
});

// --- held received emails --------------------------------------------------------

const ADMIN = '00000000-0000-4000-8000-0000000000a1';
const INBOUND = '00000000-0000-4000-8000-000000000601';
const INQUIRY = '00000000-0000-4000-8000-000000000101';
const MESSAGE = '00000000-0000-4000-8000-000000000501';
const TOKEN = 'valid-token';

function receivedApp({ role = 'admin', enabled = true, rpc = async () => ({ data: MESSAGE, error: null }), rows = {} } = {}) {
  const calls = [];
  const app = express();
  app.locals.supabase = { auth: { getUser: async (t) => (t === TOKEN ? { data: { user: { id: ADMIN } }, error: null } : { data: { user: null }, error: { code: 'bad' } }) } };
  app.locals.createAuthenticatedSupabaseClient = (token) => {
    assert.equal(token, TOKEN);
    return {
      from(table) {
        const query = { table, filters: [] };
        const chain = {
          select: () => chain,
          eq: (column, value) => { query.filters.push([column, value]); return chain; },
          order: () => chain,
          limit: async () => { calls.push({ name: 'list', query }); return rows.list ?? { data: [], error: null }; },
          maybeSingle: async () => {
            if (table === 'staff_profiles') return { data: { id: ADMIN, role, is_active: true }, error: null };
            calls.push({ name: 'read', query });
            if (table === 'inbound_emails') return rows.inbound ?? { data: { id: INBOUND, provider_email_id: 'em_1', attachments: [{ id: 'att1', filename: 'a.png', size: 10 }], status: 'held' }, error: null };
            return rows.message ?? { data: { id: MESSAGE, inquiry_id: INQUIRY }, error: null };
          },
        };
        return chain;
      },
      rpc: async (name, args) => { calls.push({ name, args }); return rpc(args); },
    };
  };
  const stored = [];
  app.use('/api/admin/received-emails', createReceivedEmailsRouter({
    enabled,
    logger: quiet,
    inbound: { storeAttachmentsForDecision: async (args) => { stored.push(args); return { stored: 1, skipped: 0, pending: 0 }; } },
  }));
  return { app, calls, stored };
}

const auth = { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };

test('received emails: admins only; off unless Resend is the provider', async () => {
  const staff = receivedApp({ role: 'staff' });
  await withApp(staff.app, async (url) => {
    assert.equal((await fetch(`${url}/api/admin/received-emails`, { headers: auth })).status, 403);
  });
  const off = receivedApp({ enabled: false });
  await withApp(off.app, async (url) => {
    const response = await fetch(`${url}/api/admin/received-emails`, { headers: auth });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, 'EMAIL_RESEND_OFF');
  });
  assert.deepEqual(off.calls, []);
});

test('received emails: lists held emails with the own token, attachments summarised', async () => {
  const { app, calls } = receivedApp({
    rows: { list: { data: [{ id: INBOUND, sender_email: 'x@y.test', subject: 's', text_body: 't', hold_reason: 'unknown_code', attachments: [{ id: 'att1', filename: 'a.png', content_type: 'image/png', size: 10 }] }], error: null } },
  });
  await withApp(app, async (url) => {
    const response = await fetch(`${url}/api/admin/received-emails`, { headers: auth });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.emails.length, 1);
    assert.deepEqual(body.emails[0].attachments, [{ filename: 'a.png', content_type: 'image/png', size: 10 }]);
  });
  assert.deepEqual(calls[0].query.filters, [['status', 'held']]);
});

test('received emails: attach calls the decision function, then stores the attachments', async () => {
  const { app, calls, stored } = receivedApp();
  await withApp(app, async (url) => {
    const response = await fetch(`${url}/api/admin/received-emails/${INBOUND}/decision`, {
      method: 'POST', headers: auth, body: JSON.stringify({ decision: 'attach', inquiry_id: INQUIRY }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).attachments, { stored: 1, skipped: 0, pending: 0 });
  });
  assert.deepEqual(calls.find((c) => c.name === 'decide_held_inbound_email').args, {
    p_inbound_id: INBOUND, p_decision: 'attach', p_inquiry_id: INQUIRY,
  });
  assert.equal(stored[0].providerEmailId, 'em_1');
  assert.equal(stored[0].inquiryId, INQUIRY);
});

test('received emails: bad requests and database refusals', async () => {
  const conflict = receivedApp({ rpc: async () => ({ data: null, error: { code: '23505' } }) });
  await withApp(conflict.app, async (url) => {
    const send = (body, id = INBOUND) => fetch(`${url}/api/admin/received-emails/${id}/decision`, { method: 'POST', headers: auth, body: JSON.stringify(body) });
    assert.equal((await send({ decision: 'reject', inquiry_id: INQUIRY })).status, 400);
    assert.equal((await send({ decision: 'maybe' })).status, 400);
    assert.equal((await send({ decision: 'reject', extra: 1 })).status, 400);
    assert.equal((await send({ decision: 'reject' }, 'nope')).status, 400);
    assert.equal((await send({ decision: 'reject' })).status, 409);
  });
});
