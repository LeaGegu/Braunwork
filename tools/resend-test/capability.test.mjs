import test from 'node:test';
import assert from 'node:assert/strict';
import {
  API, MAX_SENDS, addressList, cleanKey, download, header, receivingDomain,
  runCapabilityTest, validAddress, validKey,
} from './capability.mjs';

const KEY = 're_TESTKEY_abcdefghijklmnop';
const DOMAIN = 'abc123.resend.app';
const GMAIL = 'tester@gmail.com';
const OUTLOOK = 'tester@outlook.com';

// A small fake of the Resend API (only what the test uses).
function fakeResend({ dupStatus = 200, keepMessageId = true, attachmentBytes = 4096, firstSendFails = false } = {}) {
  const calls = [];
  const sent = [];
  const received = [];
  const idem = new Map();
  let failNext = firstSendFails;
  let n = 0;
  const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body, arrayBuffer: async () => new ArrayBuffer(0) });

  function receive(to, headers, extra = {}) {
    n += 1;
    const id = `rcv_${n}`;
    received.push({ id, to: [to], headers, message_id: headers['Message-ID'] ?? headers['message-id'], ...extra });
    return id;
  }

  async function fetchImpl(url, init = {}) {
    calls.push({ url, headers: init.headers ?? {} });
    const u = new URL(url);
    if (u.host === 'files.example') {
      return { status: 200, ok: true, arrayBuffer: async () => new Uint8Array(attachmentBytes).buffer };
    }
    assert.equal(u.origin, API);
    if (init.method === 'POST' && u.pathname === '/emails') {
      const body = JSON.parse(init.body);
      const k = init.headers['Idempotency-Key'];
      if (failNext) { failNext = false; throw new Error('timeout'); }
      if (k && idem.has(k)) return dupStatus === 409 ? json(409, { name: 'concurrent' }) : json(200, { id: idem.get(k) });
      const id = `em_${sent.length + 1}`;
      if (k) idem.set(k, id);
      sent.push(body);
      const to = body.to[0];
      if (to.endsWith(`@${DOMAIN}`)) {
        const h = keepMessageId ? body.headers : { ...body.headers, 'Message-ID': '<other@resend>' };
        receive(to, h, { authentication: { spf: { result: 'pass' }, dkim: { result: 'pass' }, dmarc: { result: 'pass' } } });
      }
      return json(200, { id });
    }
    if (init.method === 'GET' && u.pathname === '/emails/receiving') {
      const to = u.searchParams.get('to');
      return json(200, { data: received.filter((e) => e.to.includes(to)).map(({ id, to: t, message_id }) => ({ id, to: t, message_id })) });
    }
    const att = u.pathname.match(/^\/emails\/receiving\/([^/]+)\/attachments\/([^/]+)$/);
    if (att) return json(200, { download_url: 'https://files.example/a', expires_at: 'x' });
    const one = u.pathname.match(/^\/emails\/receiving\/([^/]+)$/);
    if (one) {
      const e = received.find((r) => r.id === one[1]);
      return e ? json(200, e) : json(404, {});
    }
    return json(404, {});
  }

  // The owner "replies" from their inbox to the last email sent there.
  function ownerReplies({ withAttachment }) {
    const last = sent.at(-1);
    const ours = last.headers['Message-ID'];
    receive(last.reply_to, {
      'message-id': `<reply-${n}@mail.gmail.com>`,
      'in-reply-to': ours,
      references: ours,
    }, withAttachment ? { attachments: [{ id: 'att1', content_type: 'image/jpeg', size: attachmentBytes }] } : {});
  }

  return { fetchImpl, calls, sent, received, ownerReplies };
}

function scriptedIo(api, answers) {
  const said = [];
  const queue = [...answers];
  return {
    said,
    io: {
      say: (t) => said.push(t),
      sleep: async () => {},
      ask: async (q) => {
        if (q.includes('Press Enter once you have sent the reply')) {
          api.ownerReplies({ withAttachment: !said.some((s) => s.includes('Outlook inbox')) });
        }
        return queue.shift() ?? '';
      },
    },
  };
}

const fast = { pollMs: 1, waitMs: 3, replyWaitMs: 3, settleMs: 0 };

test('input checks', () => {
  assert.equal(cleanKey(' re_abc\u001b[200~ \n'), 're_abc');
  assert.equal(validKey(KEY), true);
  assert.equal(validKey('sk_live_x'), false);
  assert.equal(receivingDomain('x@ABC123.resend.app'), DOMAIN);
  assert.equal(receivingDomain('abc123.resend.app'), DOMAIN);
  assert.equal(receivingDomain('abc.example.com'), null);
  assert.equal(validAddress(' a@b.co '), 'a@b.co');
  assert.equal(validAddress('nope'), null);
  assert.equal(header({ 'Message-Id': '<a>' }, 'message-id'), '<a>');
  assert.deepEqual(addressList(['Name <A@B.co>', 'c@d.co']), ['a@b.co', 'c@d.co']);
});

test('full run with Gmail only: every check passes, Outlook not tested', async () => {
  const api = fakeResend();
  const { io } = scriptedIo(api, ['y', '', 'y']);
  const r = await runCapabilityTest({ key: KEY, domain: DOMAIN, gmail: GMAIL, fetchImpl: api.fetchImpl, io, ...fast });
  const failed = r.checks.filter((c) => c.pass === false).map((c) => c.id);
  assert.deepEqual(failed, []);
  assert.deepEqual(r.checks.filter((c) => c.pass === null).map((c) => c.id), ['T4']);
  assert.ok(r.checks.find((c) => c.id === 'T2-download').files[0].sizeMatches);
  assert.equal(r.emailsSent, 3);
  assert.ok(r.emailsSent <= MAX_SENDS);
});

test('with Outlook too', async () => {
  const api = fakeResend();
  const { io } = scriptedIo(api, ['y', '', 'y', 'n', '', 'y']);
  const r = await runCapabilityTest({ key: KEY, domain: DOMAIN, gmail: GMAIL, outlook: OUTLOOK, fetchImpl: api.fetchImpl, io, ...fast });
  assert.equal(r.checks.find((c) => c.id === 'T4-inbox').pass, false);
  assert.equal(r.checks.find((c) => c.id === 'T4-thread').pass, true);
  assert.equal(r.emailsSent, 5);
});

test('a 409 on the repeated send also counts as one email', async () => {
  const api = fakeResend({ dupStatus: 409 });
  const { io } = scriptedIo(api, ['y', '', 'y']);
  const r = await runCapabilityTest({ key: KEY, domain: DOMAIN, gmail: GMAIL, fetchImpl: api.fetchImpl, io, ...fast });
  assert.equal(r.checks.find((c) => c.id === 'T1-idempotent').pass, true);
  assert.equal(api.received.filter((e) => e.to[0].includes('-t1@')).length, 1);
});

test('an unknown send result is retried with the same key, never a second email', async () => {
  const api = fakeResend({ firstSendFails: true });
  const { io } = scriptedIo(api, ['y', '', 'y']);
  const r = await runCapabilityTest({ key: KEY, domain: DOMAIN, gmail: GMAIL, fetchImpl: api.fetchImpl, io, ...fast });
  assert.equal(r.checks.find((c) => c.id === 'T1-once').pass, true);
  const keys = api.calls.filter((c) => c.headers['Idempotency-Key']).map((c) => c.headers['Idempotency-Key']);
  assert.equal(keys[0], keys[1]);
});

test('a replaced Message-ID is reported as a failure', async () => {
  const api = fakeResend({ keepMessageId: false });
  const { io } = scriptedIo(api, ['y', '', 'y']);
  const r = await runCapabilityTest({ key: KEY, domain: DOMAIN, gmail: GMAIL, fetchImpl: api.fetchImpl, io, ...fast });
  assert.equal(r.checks.find((c) => c.id === 'T1-msgid').pass, false);
});

test('the key goes to the Resend API only; the result holds no key, address or text', async () => {
  const api = fakeResend();
  const { io } = scriptedIo(api, ['y', '', 'y', 'y', '', 'y']);
  const r = await runCapabilityTest({ key: KEY, domain: DOMAIN, gmail: GMAIL, outlook: OUTLOOK, fetchImpl: api.fetchImpl, io, ...fast });
  for (const c of api.calls) {
    const withKey = Object.values(c.headers).some((v) => String(v).includes(KEY));
    assert.equal(withKey, new URL(c.url).origin === API, c.url);
  }
  const text = JSON.stringify(r);
  for (const secret of [KEY, GMAIL, OUTLOOK, DOMAIN, 'capability test', 'please reply']) {
    assert.ok(!text.toLowerCase().includes(secret.toLowerCase()), secret);
  }
  for (const s of api.sent) {
    const to = s.to[0];
    assert.ok(to.endsWith(`@${DOMAIN}`) || to === GMAIL || to === OUTLOOK);
  }
});

test('download refuses non-https links and the API host', async () => {
  const never = async () => { throw new Error('must not fetch'); };
  assert.deepEqual(await download('http://files.example/a', never), { ok: false, reason: 'refused_url' });
  assert.deepEqual(await download(`${API}/x`, never), { ok: false, reason: 'refused_url' });
  assert.deepEqual(await download('not a url', never), { ok: false, reason: 'bad_url' });
});

test('diagnostics keep header names and mail-server names only', async () => {
  const { idDiagnostics, idHost } = await import('./capability.mjs');
  assert.equal(idHost('<abc.def@eu.resend.com>'), 'eu.resend.com');
  assert.equal(idHost(''), null);
  const d = idDiagnostics({
    headers: { 'Message-ID': '<x@mail.gmail.com>', 'In-Reply-To': '<y@resend.dev>', References: '<a@one.example> <y@resend.dev>', From: 'Person <p@gmail.com>' },
  });
  assert.deepEqual(d, {
    headerNames: ['from', 'in-reply-to', 'message-id', 'references'],
    messageIdIn: 'headers',
    messageIdHost: 'mail.gmail.com',
    inReplyToHost: 'resend.dev',
    referencesCount: 2,
    referencesHosts: ['one.example', 'resend.dev'],
  });
  assert.ok(!JSON.stringify(d).includes('p@gmail.com'));
});
