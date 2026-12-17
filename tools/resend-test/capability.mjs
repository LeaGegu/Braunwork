// Step 2 of docs/email-communication-plan.md: a one-off capability test of
// Resend with test data only. It answers the questions the design depends
// on before any of it is built:
//
//   T1  a repeated send with the same Idempotency-Key sends one email only;
//       an email to the Resend receiving address is kept and listable with
//       no webhook; our own Message-ID survives sending.
//   T2  a reply from a Gmail test inbox to a reply+<128-bit code> address
//       arrives, with In-Reply-To / References pointing at our email and its
//       attachments downloadable; where the first email landed (Inbox/Spam).
//       Then a follow-up with In-Reply-To / References: does Gmail show it
//       in the same conversation (T2-thread)?
//   T4  the same as T2, without an attachment, with an Outlook address
//       (optional).
//
// Safety rules (checked by capability.test.mjs):
//   - the API key is sent to https://api.resend.com only, never anywhere
//     else (attachment download links are fetched without it);
//   - emails go only to the receiving domain and the addresses the owner
//     typed in, and at most MAX_SENDS of them;
//   - the result holds IDs, status codes, sizes and true/false answers:
//     no key, no address, no subject, no email text.

import crypto from 'node:crypto';

export const API = 'https://api.resend.com';
export const SENDER = 'Braunwork Builders Corporation <inquiries@mail.braunwork.com>';
export const SENDER_DOMAIN = 'mail.braunwork.com';
export const MAX_SENDS = 8;

const EMAIL_RE = /^[^\s@<>"]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

export function cleanKey(raw) {
  // eslint-disable-next-line no-control-regex
  return String(raw ?? '').replace(/\u001b\[20[01]~/g, '').replace(/[\u0000-\u001f\u007f\s]/g, '');
}

export function validKey(key) {
  return /^re_[A-Za-z0-9_]{10,}$/.test(key);
}

// Accepts "abc123.resend.app" or "anything@abc123.resend.app".
export function receivingDomain(raw) {
  const text = String(raw ?? '').trim().toLowerCase();
  const domain = text.includes('@') ? text.slice(text.lastIndexOf('@') + 1) : text;
  return /^[a-z0-9-]+\.resend\.app$/.test(domain) ? domain : null;
}

export function validAddress(raw) {
  const text = String(raw ?? '').trim();
  return EMAIL_RE.test(text) ? text : null;
}

export function header(headers, name) {
  if (!headers || typeof headers !== 'object') return null;
  const want = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === want) return Array.isArray(v) ? v.join(' ') : String(v);
  }
  return null;
}

export function addressList(value) {
  const list = Array.isArray(value) ? value : value == null ? [] : [value];
  return list.map((a) => {
    const s = String(a).trim();
    const m = s.match(/<([^>]+)>/);
    return (m ? m[1] : s).toLowerCase();
  });
}

export function makeClient({ key, fetchImpl, timeoutMs = 30000 }) {
  async function call(method, path, { body, idempotencyKey } = {}) {
    if (!path.startsWith('/')) throw new Error('bad path');
    const headers = {
      Authorization: `Bearer ${key}`,
      'User-Agent': 'capability-test/1',
      Accept: 'application/json',
    };
    if (body) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    let res;
    try {
      res = await fetchImpl(`${API}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { status: 0, json: null };
    }
    let json;
    try { json = await res.json(); } catch { json = null; }
    return { status: res.status, json };
  }
  return {
    send: (body, idempotencyKey) => call('POST', '/emails', { body, idempotencyKey }),
    listReceived: (to) => call('GET', `/emails/receiving?limit=100&to=${encodeURIComponent(to)}`),
    getReceived: (id) => call('GET', `/emails/receiving/${encodeURIComponent(id)}`),
    getAttachment: (emailId, id) => call('GET', `/emails/receiving/${encodeURIComponent(emailId)}/attachments/${encodeURIComponent(id)}`),
  };
}

// A download link from Resend: https only, never the API host, never the key.
export async function download(url, fetchImpl, timeoutMs = 60000) {
  let u;
  try { u = new URL(url); } catch { return { ok: false, reason: 'bad_url' }; }
  if (u.protocol !== 'https:' || u.host === new URL(API).host) return { ok: false, reason: 'refused_url' };
  try {
    const res = await fetchImpl(u.toString(), { method: 'GET', signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    const buf = Buffer.from(await res.arrayBuffer());
    return { ok: true, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
  } catch {
    return { ok: false, reason: 'network' };
  }
}

// Diagnostics without personal data: header NAMES, and for an ID like
// <x@host> only the part after the @ (a mail server name, e.g. resend.com).
export function idHost(value) {
  const m = String(value ?? '').match(/@([^>\s]+)>?/);
  return m ? m[1].toLowerCase() : null;
}
export function idDiagnostics(detail, listItem) {
  const h = detail?.headers && typeof detail.headers === 'object' ? detail.headers : {};
  const inHeaders = header(h, 'message-id');
  const ids = String(header(h, 'references') ?? '').match(/<[^>]+>/g) ?? [];
  return {
    headerNames: Object.keys(h).map((k) => k.toLowerCase()).sort(),
    messageIdIn: inHeaders ? 'headers' : detail?.message_id ? 'message_id' : listItem?.message_id ? 'list' : 'none',
    messageIdHost: idHost(inHeaders ?? detail?.message_id ?? listItem?.message_id),
    inReplyToHost: idHost(header(h, 'in-reply-to')),
    referencesCount: ids.length,
    referencesHosts: [...new Set(ids.map(idHost))],
  };
}

const authResults = (detail) => {
  const a = detail?.authentication;
  if (!a || typeof a !== 'object') return null;
  const pick = (v) => (v && typeof v === 'object' ? (v.result ?? v.status ?? null) : v ?? null);
  return { spf: pick(a.spf), dkim: pick(a.dkim), dmarc: pick(a.dmarc) };
};

export async function runCapabilityTest({
  key, domain, gmail, outlook = null,
  fetchImpl, io,
  random = (n) => crypto.randomBytes(n),
  pollMs = 5000, waitMs = 180000, replyWaitMs = 600000, settleMs = 20000,
}) {
  const runId = random(4).toString('hex');
  const client = makeClient({ key, fetchImpl });
  const allowed = new Set([gmail.toLowerCase(), ...(outlook ? [outlook.toLowerCase()] : [])]);
  const result = { runId, startedAt: new Date().toISOString(), emailsSent: 0, checks: [] };
  const check = (id, name, pass, detail = {}) => {
    result.checks.push({ id, name, pass, ...detail });
    io.say(`  ${pass === true ? 'PASS' : pass === false ? 'FAIL' : 'NOT TESTED'}  ${name}`);
  };
  const msgId = (part) => `<bwtest-${runId}-${part}@${SENDER_DOMAIN}>`;

  async function send({ to, subject, text, replyTo, headers }, idemKey) {
    const recipient = to.toLowerCase();
    if (!(recipient.endsWith(`@${domain}`) || allowed.has(recipient))) throw new Error('recipient not allowed');
    if (result.emailsSent >= MAX_SENDS) throw new Error('send limit reached');
    const body = { from: SENDER, to: [to], subject, text, headers };
    if (replyTo) body.reply_to = replyTo;
    let r = await client.send(body, idemKey);
    // An unknown outcome is retried with the SAME key: Resend answers with
    // the first result (or 409 while it is still running), never a second email.
    if (r.status === 0 || r.status >= 500) {
      await io.sleep(pollMs);
      r = await client.send(body, idemKey);
    }
    if (r.status === 200 && r.json?.id) result.emailsSent += 1;
    return { status: r.status, id: r.json?.id ?? null, body };
  }

  async function waitFor(to, limitMs) {
    for (let waited = 0; waited <= limitMs; waited += pollMs) {
      const r = await client.listReceived(to);
      const items = Array.isArray(r.json?.data) ? r.json.data : [];
      const mine = items.filter((e) => addressList(e.to).includes(to.toLowerCase()));
      if (mine.length) return mine;
      if (waited < limitMs) await io.sleep(pollMs);
    }
    return [];
  }

  // ---- T1: idempotency, kept without a webhook, own Message-ID -------------
  io.say('\nT1  Sending one email twice with the same request ID to the Resend receiving address…');
  const t1To = `bwtest-${runId}-t1@${domain}`;
  const t1Key = `bwtest-${runId}-t1`;
  const t1Mail = {
    to: t1To,
    subject: `Capability test ${runId} T1`,
    text: `Capability test ${runId}, T1. Test data only.`,
    headers: { 'Message-ID': msgId('t1') },
  };
  const first = await send(t1Mail, t1Key);
  check('T1-send', 'first send accepted', first.status === 200 && Boolean(first.id), { status: first.status });
  if (first.status === 200) {
    const second = await client.send(first.body, t1Key);
    const same = (second.status === 200 && second.json?.id === first.id) || second.status === 409;
    check('T1-idempotent', 'repeat with the same key gives the same email (no second one)', same, { status: second.status });

    const got = await waitFor(t1To, waitMs);
    check('T1-kept', 'email kept and listable with no webhook', got.length > 0);
    if (got.length) {
      await io.sleep(settleMs);
      const again = await waitFor(t1To, 0);
      check('T1-once', 'exactly one copy arrived', again.length === 1, { copies: again.length });
      const d = await client.getReceived(got[0].id);
      const seen = header(d.json?.headers, 'message-id') ?? d.json?.message_id ?? got[0].message_id ?? null;
      check('T1-msgid', 'our own Message-ID survived sending', seen === msgId('t1'), { diagnostics: idDiagnostics(d.json, got[0]) });
      result.t1Authentication = authResults(d.json);
    }
  }

  // ---- T2/T3 (Gmail) and T4 (Outlook) --------------------------------------
  async function conversation(tag, label, to, { wantAttachment }) {
    const code = random(16).toString('hex');
    const replyTo = `reply+${code}@${domain}`;
    const subject = `Braunwork capability test ${runId} – please reply`;
    io.say(`\n${tag}  Sending a test email to your ${label} inbox…`);
    const s = await send({
      to,
      subject,
      text: [
        `This is a Braunwork capability test (${runId}). Test data only.`,
        '',
        wantAttachment
          ? 'Please reply to this email and attach one photo or PDF (ideally 5 to 15 MB).'
          : 'Please reply to this email with a short line of text.',
      ].join('\n'),
      replyTo,
      headers: { 'Message-ID': msgId(`${tag.toLowerCase()}a`) },
    }, `bwtest-${runId}-${tag}-a`);
    check(`${tag}-send`, `email to ${label} accepted`, s.status === 200 && Boolean(s.id), { status: s.status });
    if (s.status !== 200) return;

    io.say(`\n  Now, in the ${label} inbox:`);
    io.say(`    1. Look for "Braunwork capability test ${runId}" (check Spam too).`);
    io.say(`    2. Reply to it${wantAttachment ? ' and attach one photo or PDF (5 to 15 MB is ideal)' : ''}.`);
    io.say('    3. Send the reply, then come back to this window.');
    const inbox = (await io.ask(`  Did the test email arrive in the Inbox (not Spam)? Type y or n, then Enter: `)).trim().toLowerCase();
    check(`${tag}-inbox`, `${label}: first email in the Inbox, not Spam`, inbox.startsWith('y') ? true : inbox.startsWith('n') ? false : null);
    await io.ask('  Press Enter once you have sent the reply… ');

    io.say('  Waiting for the reply to arrive (up to 10 minutes)…');
    const got = await waitFor(replyTo, replyWaitMs);
    check(`${tag}-reply`, `${label}: reply arrived at the reply+code address`, got.length > 0);
    if (!got.length) return;
    const d = await client.getReceived(got[0].id);
    const inReplyTo = header(d.json?.headers, 'in-reply-to') ?? '';
    const refs = header(d.json?.headers, 'references') ?? '';
    const ours = msgId(`${tag.toLowerCase()}a`);
    check(`${tag}-inreplyto`, `${label}: In-Reply-To points at our email`, inReplyTo.includes(ours), { diagnostics: idDiagnostics(d.json, got[0]) });
    check(`${tag}-references`, `${label}: References include our email`, refs.includes(ours));
    const recipients = [...addressList(d.json?.to), ...addressList(d.json?.received_for)];
    check(`${tag}-code`, `${label}: the full reply+code address was kept`, recipients.includes(replyTo.toLowerCase()));
    result[`${tag}Authentication`] = authResults(d.json);

    if (wantAttachment) {
      const atts = Array.isArray(d.json?.attachments) ? d.json.attachments : [];
      check(`${tag}-attachment`, `${label}: reply has an attachment`, atts.length > 0, { count: atts.length });
      const files = [];
      for (const a of atts) {
        const link = await client.getAttachment(got[0].id, a.id);
        const dl = link.json?.download_url ? await download(link.json.download_url, fetchImpl) : { ok: false, reason: `http_${link.status}` };
        files.push({
          contentType: a.content_type ?? null,
          reportedSize: a.size ?? null,
          downloaded: dl.ok,
          size: dl.size ?? null,
          sizeMatches: dl.ok && a.size != null ? dl.size === a.size : null,
          reason: dl.ok ? undefined : dl.reason,
        });
      }
      if (atts.length) check(`${tag}-download`, `${label}: every attachment downloaded`, files.every((f) => f.downloaded), { files });
    }

    const replyMsgId = header(d.json?.headers, 'message-id') ?? d.json?.message_id ?? null;
    if (!replyMsgId) { check(`${tag}-thread`, `${label}: follow-up threads with the reply`, null); return; }
    io.say(`\n${tag}  Sending a follow-up that should join the same conversation…`);
    const f = await send({
      to,
      subject: `Re: ${subject}`,
      text: `Follow-up for capability test ${runId}. Test data only. No reply needed.`,
      replyTo,
      headers: { 'Message-ID': msgId(`${tag.toLowerCase()}b`), 'In-Reply-To': replyMsgId, References: `${ours} ${replyMsgId}` },
    }, `bwtest-${runId}-${tag}-b`);
    if (f.status !== 200) { check(`${tag}-thread`, `${label}: follow-up threads with the reply`, null, { status: f.status }); return; }
    const t = (await io.ask(`  In ${label}, is the follow-up shown inside the same conversation as your reply? Type y or n, then Enter: `)).trim().toLowerCase();
    check(`${tag}-thread`, `${label}: follow-up threads with the reply`, t.startsWith('y') ? true : t.startsWith('n') ? false : null);
  }

  await conversation('T2', 'Gmail', gmail, { wantAttachment: true });
  if (outlook) await conversation('T4', 'Outlook', outlook, { wantAttachment: false });
  else check('T4', 'Outlook (no address given)', null);

  result.finishedAt = new Date().toISOString();
  result.summary = {
    passed: result.checks.filter((c) => c.pass === true).length,
    failed: result.checks.filter((c) => c.pass === false).length,
    notTested: result.checks.filter((c) => c.pass === null).length,
  };
  return result;
}
