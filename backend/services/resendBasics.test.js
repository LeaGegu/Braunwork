import assert from 'node:assert/strict';
import test from 'node:test';
import { describeEmailSettings, formatFromHeader, readEmailSettings } from './emailSettings.js';
import { addressList, findReplyCode, replyAddress, replyCodeFor, replyCodeHash } from './replyCodes.js';
import {
  ResendRequestError,
  classifyResendFailure,
  createResendClient,
} from './resendClient.js';
import {
  CONFIRMATION_SUBJECT,
  buildConfirmationEmail,
  buildNoticeEmail,
  buildReferences,
  buildReplyEmail,
  confirmationText,
  idempotencyKeys,
  noticeText,
  replySubject,
} from './resendMessages.js';
import { EMAIL_LOGO_URL, escapeHtml, textToParagraphs } from './emailLayout.js';

const SECRET = 'x'.repeat(40);
const KEY = 're_testkey_0123456789';
const INQUIRY = '00000000-0000-4000-8000-000000000123';

const resendEnv = (extra = {}) => ({
  EMAIL_PROVIDER: 'resend',
  RESEND_API_KEY: KEY,
  EMAIL_FROM_ADDRESS: 'Inquiries@Mail.Example.test',
  EMAIL_REPLY_DOMAIN: 'reply.example.test',
  EMAIL_REPLY_CODE_SECRET: SECRET,
  ...extra,
});

test('settings: unset or "gmail" keeps Gmail; anything unknown switches email off', () => {
  for (const value of [undefined, '', ' gmail ', 'GMAIL']) {
    assert.equal(readEmailSettings({ EMAIL_PROVIDER: value }).provider, 'gmail');
  }
  for (const value of ['resnd', 'smtp', 'yes']) {
    const settings = readEmailSettings({ EMAIL_PROVIDER: value });
    assert.equal(settings.provider, 'none');
    assert.equal(settings.ready, false);
    assert.deepEqual(settings.problems, ['EMAIL_PROVIDER_INVALID']);
  }
});

test('settings: resend with everything set is ready; secrets stay out of JSON', () => {
  const settings = readEmailSettings(resendEnv({ EMAIL_NOTICE_ADDRESS: 'Office@Example.test' }));
  assert.equal(settings.provider, 'resend');
  assert.equal(settings.ready, true);
  assert.equal(settings.fromAddress, 'inquiries@mail.example.test');
  assert.equal(settings.noticeAddress, 'office@example.test');
  assert.equal(settings.messageIdDomain, 'mail.example.test');
  assert.equal(formatFromHeader(settings), 'Braunwork Builders Corporation <inquiries@mail.example.test>');
  const json = JSON.stringify(settings);
  assert.ok(!json.includes(KEY));
  assert.ok(!json.includes(SECRET));
  assert.deepEqual(describeEmailSettings(settings), {
    provider: 'resend', ready: true, problems: [], noticeOn: true, webhookOn: false,
  });
});

test('settings: resend lists each missing or bad value as a code, never the value', () => {
  const settings = readEmailSettings({
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 'not-a-key',
    EMAIL_FROM_NAME: 'Bad <name>',
    EMAIL_NOTICE_ADDRESS: 'nope',
    RESEND_WEBHOOK_SECRET: 'plain',
  });
  assert.equal(settings.ready, false);
  assert.deepEqual(settings.problems, [
    'RESEND_API_KEY_MISSING',
    'EMAIL_FROM_ADDRESS_INVALID',
    'EMAIL_FROM_NAME_INVALID',
    'EMAIL_REPLY_DOMAIN_INVALID',
    'EMAIL_REPLY_CODE_SECRET_MISSING',
    'EMAIL_NOTICE_ADDRESS_INVALID',
    'RESEND_WEBHOOK_SECRET_INVALID',
  ]);
  assert.ok(!JSON.stringify(describeEmailSettings(settings)).includes('not-a-key'));
});

test('reply codes: stable per inquiry, different per inquiry and secret, hash only', () => {
  const code = replyCodeFor(SECRET, INQUIRY);
  assert.match(code, /^[0-9a-f]{32}$/);
  assert.equal(replyCodeFor(SECRET, INQUIRY.toUpperCase()), code);
  assert.notEqual(replyCodeFor(SECRET, '00000000-0000-4000-8000-000000000124'), code);
  assert.notEqual(replyCodeFor('y'.repeat(40), INQUIRY), code);
  assert.match(replyCodeHash(code), /^[0-9a-f]{64}$/);
  assert.notEqual(replyCodeHash(code), code);
  assert.equal(replyAddress(code, 'reply.example.test'), `reply+${code}@reply.example.test`);
  assert.throws(() => replyCodeFor('short', INQUIRY));
  assert.throws(() => replyCodeFor(SECRET, 'not-a-uuid'));
});

test('reply codes: found only on the reply domain; two different codes count as none', () => {
  const code = replyCodeFor(SECRET, INQUIRY);
  const other = replyCodeFor(SECRET, '00000000-0000-4000-8000-000000000999');
  const recipients = addressList([`Braunwork <reply+${code}@Reply.Example.test>`, 'someone@else.test']);
  assert.deepEqual(findReplyCode(recipients, 'reply.example.test'), { ours: true, code });
  assert.deepEqual(findReplyCode(addressList(['a@else.test']), 'reply.example.test'), { ours: false, code: null });
  assert.deepEqual(
    findReplyCode(addressList(['reply+nothex@reply.example.test']), 'reply.example.test'),
    { ours: true, code: null },
  );
  assert.deepEqual(
    findReplyCode(addressList([`reply+${code}@reply.example.test`, `reply+${other}@reply.example.test`]), 'reply.example.test'),
    { ours: true, code: null },
  );
  // A look-alike domain is not ours.
  assert.equal(findReplyCode(addressList([`reply+${code}@reply.example.test.evil.test`]), 'reply.example.test').ours, false);
  assert.deepEqual(addressList([{ email: 'A@B.test' }, 'x@y.test, Z <z@w.test>']), ['a@b.test', 'x@y.test', 'z@w.test']);
});

test('classify: only proven no-sends become retry_later or failed; 409 is uncertain', () => {
  const c = (args) => classifyResendFailure(new ResendRequestError(args));
  assert.deepEqual(c({ status: 409, errorName: 'concurrent_idempotent_requests' }), { outcome: 'uncertain', errorCode: 'RESEND_409' });
  assert.deepEqual(c({ status: 409, errorName: 'invalid_idempotent_request' }), { outcome: 'uncertain', errorCode: 'RESEND_409' });
  for (const status of [401, 403, 429]) assert.equal(c({ status }).outcome, 'retry_later');
  for (const status of [400, 404, 422]) assert.equal(c({ status }).outcome, 'failed');
  for (const status of [408, 500, 502, 503]) assert.equal(c({ status }).outcome, 'uncertain');
  assert.deepEqual(c({ status: 0, timedOut: true }), { outcome: 'uncertain', errorCode: 'RESEND_TIMEOUT' });
  assert.deepEqual(c({ status: 0 }), { outcome: 'uncertain', errorCode: 'RESEND_NETWORK' });
  assert.deepEqual(c({ status: 200, code: 'RESEND_INVALID_RESPONSE' }), { outcome: 'uncertain', errorCode: 'RESEND_UNCONFIRMED' });
  assert.equal(classifyResendFailure(new Error('other')).outcome, 'uncertain');
});

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  fn.calls = calls;
  return fn;
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('client: send uses the API host, the key and the Idempotency-Key; returns the ID', async () => {
  const fetchImpl = fakeFetch(() => json(200, { id: 'abc-123' }));
  const client = createResendClient({ apiKey: KEY, fetchImpl });
  const id = await client.sendEmail({ to: ['a@b.test'] }, { idempotencyKey: 'confirmation/x' });
  assert.equal(id, 'abc-123');
  const [{ url, init }] = fetchImpl.calls;
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(init.headers['Idempotency-Key'], 'confirmation/x');
  await assert.rejects(() => client.sendEmail({}, {}), TypeError);
});

test('client: an error keeps the status and error name only, never the key or message text', async () => {
  const client = createResendClient({
    apiKey: KEY,
    fetchImpl: async () => json(409, { name: 'concurrent_idempotent_requests', message: 'private text' }),
  });
  await assert.rejects(
    () => client.sendEmail({}, { idempotencyKey: 'k' }),
    (error) => {
      assert.ok(error instanceof ResendRequestError);
      assert.equal(error.status, 409);
      assert.equal(error.errorName, 'concurrent_idempotent_requests');
      assert.ok(!JSON.stringify({ ...error, m: error.message }).includes('private'));
      assert.ok(!JSON.stringify({ ...error }).includes(KEY));
      return true;
    },
  );
  const failing = createResendClient({ apiKey: KEY, fetchImpl: async () => { throw new Error('down'); } });
  await assert.rejects(() => failing.sendEmail({}, { idempotencyKey: 'k' }), (e) => e.status === 0);
  const noId = createResendClient({ apiKey: KEY, fetchImpl: async () => json(200, { nope: 1 }) });
  await assert.rejects(() => noId.sendEmail({}, { idempotencyKey: 'k' }), (e) => e.code === 'RESEND_INVALID_RESPONSE');
});

test('client: downloads only https links off the API host, without the key, size-limited', async () => {
  const fetchImpl = fakeFetch(() => new Response(Buffer.from('hello')));
  const client = createResendClient({ apiKey: KEY, fetchImpl });
  assert.equal((await client.downloadAttachment('https://files.example.test/a', { maxBytes: 10 })).toString(), 'hello');
  assert.equal(fetchImpl.calls[0].init.headers, undefined);
  await assert.rejects(() => client.downloadAttachment('http://files.example.test/a', { maxBytes: 10 }), (e) => e.code === 'DOWNLOAD_URL_REFUSED');
  await assert.rejects(() => client.downloadAttachment('https://api.resend.com/x', { maxBytes: 10 }), (e) => e.code === 'DOWNLOAD_URL_REFUSED');
  await assert.rejects(() => client.downloadAttachment('https://files.example.test/a', { maxBytes: 3 }), (e) => e.code === 'DOWNLOAD_TOO_LARGE');
  assert.equal(fetchImpl.calls.length, 2);
});

test('messages: payloads are identical when built twice (no dates or random parts)', () => {
  const settings = readEmailSettings(resendEnv({ EMAIL_NOTICE_ADDRESS: 'office@example.test' }));
  const code = replyCodeFor(SECRET, INQUIRY);
  const a = buildConfirmationEmail({ settings, recipientName: 'Ana', recipientEmail: 'Ana@Example.test', replyCode: code });
  const b = buildConfirmationEmail({ settings, recipientName: 'Ana', recipientEmail: 'Ana@Example.test', replyCode: code });
  assert.deepEqual(a, b);
  assert.equal(a.subject, CONFIRMATION_SUBJECT);
  assert.deepEqual(a.to, ['ana@example.test']);
  assert.equal(a.reply_to, `reply+${code}@reply.example.test`);
  const notice = { name: 'Ana', category: 'Residential', subject: 'House\r\nBcc: x', createdAt: '2026-12-17T02:00:00Z' };
  const n = buildNoticeEmail({ settings, notice });
  assert.deepEqual(n, buildNoticeEmail({ settings, notice }));
  assert.deepEqual(n.to, ['office@example.test']);
  assert.ok(!/[\r\n]/.test(n.subject));
  assert.ok(n.text.includes('Philippine time'));
  assert.ok(!n.text.includes('@'));
  assert.equal(idempotencyKeys.reply('ABC'), 'reply/abc');
});

test('messages: reply subject, references and threading headers', () => {
  assert.equal(replySubject('Kitchen'), 'Re: Kitchen');
  assert.equal(replySubject('RE: Kitchen'), 'RE: Kitchen');
  assert.equal(replySubject(''), 'Re: Your inquiry');
  assert.equal(buildReferences('<a@x> <b@x>', '<c@x>'), '<a@x> <b@x> <c@x>');
  assert.equal(buildReferences('<a@x> <c@x>', '<c@x>'), '<a@x> <c@x>');
  assert.equal(buildReferences('<a@x>', null), null);
  const settings = readEmailSettings(resendEnv());
  const code = replyCodeFor(SECRET, INQUIRY);
  const reply = buildReplyEmail({
    settings, recipientEmail: 'c@d.test', subject: 'Re: x', body: 'Hi', inReplyTo: '<c@x>', referencesHeader: '<a@x> <c@x>', replyCode: code,
  });
  assert.deepEqual(reply.headers, { 'In-Reply-To': '<c@x>', References: '<a@x> <c@x>' });
  const plain = buildReplyEmail({ settings, recipientEmail: 'c@d.test', subject: 'Re: x', body: 'Hi', inReplyTo: null, referencesHeader: null, replyCode: code });
  assert.equal(plain.headers, undefined);
});

test('designed emails: the confirmation and replies carry the Braunwork look next to the unchanged text', () => {
  const settings = readEmailSettings(resendEnv());
  const code = replyCodeFor(SECRET, INQUIRY);
  const confirmation = buildConfirmationEmail({ settings, recipientName: 'Ana', recipientEmail: 'a@b.test', replyCode: code });
  assert.equal(confirmation.text, confirmationText('Ana'));
  assert.ok(confirmation.html.startsWith('<!DOCTYPE html>'));
  assert.ok(confirmation.html.includes(`src="${EMAIL_LOGO_URL}"`));
  assert.ok(confirmation.html.includes('alt="Braunwork"'));
  assert.ok(confirmation.html.includes('Hello Ana,'));
  assert.ok(confirmation.html.includes('We have successfully received your inquiry.'));
  assert.ok(confirmation.html.includes('Braunwork Builders Corporation'));
  assert.ok(!/<script|<link|https?:\/\/(?!raw\.githubusercontent\.com\/LeaGegu\/Braunwork\/)/i.test(confirmation.html));
  assert.ok(Buffer.byteLength(confirmation.html) < 20_000);

  const body = 'Hello Ana,\n\nThe quote is attached.\nSee you Monday.';
  const reply = buildReplyEmail({ settings, recipientEmail: 'a@b.test', subject: 'Re: Kitchen', body, inReplyTo: null, referencesHeader: null, replyCode: code });
  assert.equal(reply.text, body);
  assert.ok(reply.html.includes(`src="${EMAIL_LOGO_URL}"`));
  assert.ok(reply.html.includes('The quote is attached.<br>See you Monday.'));
  assert.ok(reply.html.includes('<title>Re: Kitchen</title>'));
  assert.deepEqual(reply, buildReplyEmail({ settings, recipientEmail: 'a@b.test', subject: 'Re: Kitchen', body, inReplyTo: null, referencesHeader: null, replyCode: code }));
});

test('designed emails: the company notice carries the Braunwork look next to the unchanged text', () => {
  const settings = readEmailSettings(resendEnv({ EMAIL_NOTICE_ADDRESS: 'office@example.test' }));
  const notice = { name: 'Ana Cruz', category: 'Residential', subject: 'Kitchen', createdAt: '2026-12-17T02:00:00Z' };
  const n = buildNoticeEmail({ settings, notice });
  assert.equal(n.text, noticeText(notice));
  assert.equal(n.text, [
    'A new inquiry arrived through the Braunwork website.',
    '',
    'From: Ana Cruz',
    'Category: Residential',
    'Subject: Kitchen',
    'Received: Dec 17, 2026, 10:00 AM (Philippine time)',
    '',
    'Open the Braunwork admin page, Inquiries, to read and answer it.',
  ].join('\n'));
  assert.ok(n.html.startsWith('<!DOCTYPE html>'));
  assert.ok(n.html.includes(`src="${EMAIL_LOGO_URL}"`));
  assert.ok(n.html.includes('A new inquiry arrived'));
  for (const value of ['Ana Cruz', 'Residential', 'Kitchen', 'Dec 17, 2026, 10:00 AM (Philippine time)', 'Open the Braunwork admin page, Inquiries, to read and answer it.']) {
    assert.ok(n.html.includes(value), value);
  }
  assert.ok(!/[^\s<>"']+@[^\s<>"']+\.[a-z]/i.test(n.html));
  assert.ok(!/<script|<link|https?:\/\/(?!raw\.githubusercontent\.com\/LeaGegu\/Braunwork\/)/i.test(n.html));
  assert.deepEqual(n, buildNoticeEmail({ settings, notice }));
});

test('designed emails: nothing a person typed becomes HTML', () => {
  const settings = readEmailSettings(resendEnv());
  const code = replyCodeFor(SECRET, INQUIRY);
  const evil = `<script>alert(1)</script><img src=x onerror="y"> & 'q' "d"`;
  const confirmation = buildConfirmationEmail({ settings, recipientName: evil, recipientEmail: 'a@b.test', replyCode: code });
  const reply = buildReplyEmail({ settings, recipientEmail: 'a@b.test', subject: `Re: ${evil}`, body: evil, inReplyTo: null, referencesHeader: null, replyCode: code });
  const notice = buildNoticeEmail({ settings: readEmailSettings(resendEnv({ EMAIL_NOTICE_ADDRESS: 'office@example.test' })), notice: { name: evil, category: evil, subject: evil, createdAt: '2026-12-17T02:00:00Z' } });
  for (const html of [confirmation.html, reply.html, notice.html]) {
    assert.ok(!html.includes('<script'));
    assert.ok(!html.includes('<img src=x'));
    assert.ok(!html.includes('onerror="'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(html.includes('&amp; &#39;q&#39; &quot;d&quot;'));
  }
  assert.equal(escapeHtml(null), '');
  assert.equal(textToParagraphs('   '), '');
  assert.equal((textToParagraphs('a\r\n\r\nb\nc').match(/<p /g) ?? []).length, 2);
});
