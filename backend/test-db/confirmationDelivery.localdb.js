// LOCAL-ONLY database tests: confirmation-email queue rules
// (leases, retries, uncertain delivery, resend limit, expiry, retention).
// Run with `npm run test:db` (one file at a time, local database only).
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  connect, tracker, payload, submitTracked, claimOnly, complete, job, delaySeconds,
  makeDue, backdate, assertQueueClean, cleanup,
} from './helpers.js';

let admin; let svc;
const t = tracker();

before(async () => { admin = await connect(); svc = await connect({ asServiceRole: true }); });
after(async () => { await cleanup(admin, t); await svc.end(); await admin.end(); });
beforeEach(() => assertQueueClean(admin));
afterEach(() => cleanup(admin, t));

async function newJob() {
  const sid = randomUUID(); const m = randomUUID();
  const r = await submitTracked(svc, t, sid, payload(m), m);
  assert.equal(r.submission_result, 'created');
  return { sid, inquiryId: r.submitted_inquiry_id, marker: m };
}
const claimFor = async (sid, domain) => (await claimOnly(svc, t, domain ? { domain } : {}))
  .find((j) => j.job_submission_id === sid);

test('retry backoff and attempt counters', async () => {
  const { sid } = await newJob();

  let c = await claimFor(sid);
  assert.equal(c.job_action, 'send');
  assert.equal(await complete(svc, sid, c.job_lease_token, 'retry_later', {}, 'GMAIL_429'), true);
  let j = await job(admin, sid);
  assert.equal(j.status, 'pending'); assert.equal(j.send_attempts, 0); assert.equal(j.retry_count, 1);
  assert.equal(await delaySeconds(admin, sid), 120);                       // 2^1 minutes

  assert.equal((await claimOnly(svc, t)).length, 0);                        // not due yet
  await makeDue(admin, sid);
  c = await claimFor(sid);
  await complete(svc, sid, c.job_lease_token, 'retry_later');
  j = await job(admin, sid);
  assert.equal(j.retry_count, 2); assert.equal(await delaySeconds(admin, sid), 240);

  await makeDue(admin, sid);
  c = await claimFor(sid);
  await complete(svc, sid, c.job_lease_token, 'failed', {}, 'GMAIL_400');
  j = await job(admin, sid);
  assert.equal(j.status, 'failed'); assert.equal(j.send_attempts, 1); assert.equal(j.retry_count, 0);
  assert.equal(await delaySeconds(admin, sid), 120);                       // 2^sends minutes

  // Delay is capped at 1 hour.
  await admin.query(
    'UPDATE braunwork_private.inquiry_confirmation_emails SET retry_count = 10 WHERE submission_id = $1', [sid]);
  await makeDue(admin, sid);
  c = await claimFor(sid);
  await complete(svc, sid, c.job_lease_token, 'retry_later');
  assert.equal(await delaySeconds(admin, sid), 3600);
});

test('five definite failures -> rejected, recipient cleared', async () => {
  const { sid } = await newJob();
  for (let i = 1; i <= 5; i += 1) {
    await makeDue(admin, sid);
    const c = await claimFor(sid);
    assert.equal(c.job_action, 'send');
    assert.equal(await complete(svc, sid, c.job_lease_token, 'failed', {}, 'GMAIL_400'), true);
    const j = await job(admin, sid);
    assert.equal(j.send_attempts, i);
    assert.equal(j.status, i < 5 ? 'failed' : 'rejected');
  }
  const j = await job(admin, sid);
  assert.equal(j.recipient_name, null); assert.equal(j.recipient_email, null);
  await makeDue(admin, sid);
  assert.equal(await claimFor(sid), undefined);                            // never claimed again
});

test('outcome must match the claimed action', async () => {
  const { sid } = await newJob();
  const c = await claimFor(sid);
  await assert.rejects(complete(svc, sid, c.job_lease_token, 'not_found'), (e) => e.code === '22023');
  assert.equal(await complete(svc, sid, c.job_lease_token, 'uncertain'), true);
  await makeDue(admin, sid);
  const r = await claimFor(sid);
  assert.equal(r.job_action, 'reconcile');
  await assert.rejects(complete(svc, sid, r.job_lease_token, 'failed'), (e) => e.code === '22023');
  await assert.rejects(complete(svc, sid, r.job_lease_token, 'uncertain'), (e) => e.code === '22023');
});

test('full uncertain sequence: lease expiry, real checks, 1-hour rule, NO resend -> unconfirmed', async () => {
  const { sid } = await newJob();

  const c1 = await claimFor(sid);
  assert.equal(c1.job_action, 'send');
  const rfc = c1.job_rfc_message_id;
  assert.equal(rfc, `<${sid}@braunwork.test>`);
  assert.equal(await complete(svc, sid, c1.job_lease_token, 'uncertain', {}, 'GMAIL_TIMEOUT'), true);
  let j = await job(admin, sid);
  assert.equal(j.status, 'uncertain'); assert.equal(j.send_attempts, 1);
  assert.equal(j.sent_checks, 0); assert.ok(j.uncertain_since); assert.equal(j.lease_token, null);
  assert.equal('resent_after_check' in j, false);

  // Expired lease during a check: reclaimed as reconcile; the old token is stale.
  await makeDue(admin, sid);
  const c2 = await claimFor(sid);
  assert.equal(c2.job_action, 'reconcile');
  await backdate(admin, sid, 'lease_expires_at', '1 second');
  const c3 = await claimFor(sid, 'other.example');
  assert.equal(c3.job_action, 'reconcile');
  assert.equal(c3.job_rfc_message_id, rfc);                          // never changes
  assert.equal(await complete(svc, sid, c2.job_lease_token, 'not_found'), false);

  // A check that could not run (search failure) does not count.
  assert.equal(await complete(svc, sid, c3.job_lease_token, 'retry_later', {}, 'MESSAGE_SEARCH_FAILED'), true);
  j = await job(admin, sid);
  assert.equal(j.sent_checks, 0); assert.equal(j.status, 'uncertain');

  // Three real checks within the first hour: still uncertain, never a send.
  for (let i = 1; i <= 3; i += 1) {
    await makeDue(admin, sid);
    const c = await claimFor(sid);
    assert.equal(c.job_action, 'reconcile');
    assert.equal(await complete(svc, sid, c.job_lease_token, 'not_found'), true);
    j = await job(admin, sid);
    assert.equal(j.sent_checks, i); assert.equal(j.status, 'uncertain');
    assert.equal(j.recipient_email, 'db-test@example.test');
  }

  // After 1 hour, the next real check ends the job as unconfirmed (no resend).
  await backdate(admin, sid, 'uncertain_since', '61 minutes');
  await makeDue(admin, sid);
  const c4 = await claimFor(sid);
  assert.equal(c4.job_action, 'reconcile');
  assert.equal(await complete(svc, sid, c4.job_lease_token, 'not_found'), true);
  j = await job(admin, sid);
  assert.equal(j.status, 'unconfirmed'); assert.equal(j.last_error_code, 'NOT_FOUND_IN_SENT');
  assert.equal(j.sent_checks, 4); assert.equal(j.send_attempts, 1);
  assert.equal(j.recipient_name, null); assert.equal(j.recipient_email, null);
  assert.equal(j.lease_token, null); assert.equal(j.rfc_message_id, rfc);

  // Never claimed again, however long we wait.
  await makeDue(admin, sid);
  await backdate(admin, sid, 'uncertain_since', '3 hours');
  assert.equal(await claimFor(sid), undefined);
  assert.equal((await job(admin, sid)).status, 'unconfirmed');
});

test('3 real checks are required even after 1 hour; then unconfirmed, never pending', async () => {
  const { sid } = await newJob();
  const c = await claimFor(sid);
  await complete(svc, sid, c.job_lease_token, 'uncertain');
  await backdate(admin, sid, 'uncertain_since', '2 hours');
  for (let i = 1; i <= 3; i += 1) {
    await makeDue(admin, sid);
    const r = await claimFor(sid);
    assert.equal(r.job_action, 'reconcile');
    assert.equal(await complete(svc, sid, r.job_lease_token, 'not_found'), true);
    assert.equal((await job(admin, sid)).status, i < 3 ? 'uncertain' : 'unconfirmed');
  }
});

test('a verified Sent copy (including duplicates) ends an uncertain job as sent', async () => {
  const one = await newJob();
  const c = await claimFor(one.sid);
  await complete(svc, one.sid, c.job_lease_token, 'uncertain');
  await makeDue(admin, one.sid);
  const r = await claimFor(one.sid);
  assert.equal(await complete(svc, one.sid, r.job_lease_token, 'sent',
    { messageId: 'gmailEarliest', threadId: 'gmailThr' }, 'DUPLICATE_SENT'), true);
  const j = await job(admin, one.sid);
  assert.equal(j.status, 'sent'); assert.equal(j.last_error_code, 'DUPLICATE_SENT');
  assert.equal(j.gmail_message_id, 'gmailEarliest'); assert.equal(j.send_attempts, 1);
  assert.equal(j.recipient_email, null);
});

test('retry is allowed only when nothing was sent: retry_later on a send goes back to pending', async () => {
  const { sid } = await newJob();
  const c = await claimFor(sid);
  assert.equal(await complete(svc, sid, c.job_lease_token, 'retry_later', {}, 'GMAIL_429'), true);
  let j = await job(admin, sid);
  assert.equal(j.status, 'pending'); assert.equal(j.send_attempts, 0);
  await makeDue(admin, sid);
  const again = await claimFor(sid);
  assert.equal(again.job_action, 'send');                       // nothing was sent, so sending is safe
  assert.equal(await complete(svc, sid, again.job_lease_token, 'uncertain'), true);
  // Once uncertain, every later claim is a check only; failed searches never count.
  for (let i = 0; i < 3; i += 1) {
    await makeDue(admin, sid);
    const r = await claimFor(sid);
    assert.equal(r.job_action, 'reconcile');
    await complete(svc, sid, r.job_lease_token, 'retry_later', {}, 'MESSAGE_SEARCH_FAILED');
  }
  j = await job(admin, sid);
  assert.equal(j.status, 'uncertain'); assert.equal(j.sent_checks, 0); assert.equal(j.send_attempts, 1);
});

test('crash mid-send: expired send lease becomes a check, not a second send', async () => {
  const { sid } = await newJob();
  const c = await claimFor(sid);
  assert.equal(c.job_action, 'send');
  await backdate(admin, sid, 'lease_expires_at', '1 second');
  const r = await claimFor(sid);
  assert.equal(r.job_action, 'reconcile');
  assert.equal(await complete(svc, sid, c.job_lease_token, 'sent',
    { messageId: 'lateMsg', threadId: 'lateThr' }), false);                 // old lease is stale
  const j = await job(admin, sid);
  assert.ok(j.uncertain_since); assert.equal(j.send_attempts, 0); assert.equal(j.status, 'sending');
});

test('30-day expiry clears the recipient (NOT_SENT vs UNCONFIRMED)', async () => {
  // The uncertain job is claimed before the pending job exists, so that claim
  // cannot also lease the pending job.
  const uncertain = await newJob();
  const u = await claimFor(uncertain.sid);
  await complete(svc, uncertain.sid, u.job_lease_token, 'uncertain');
  const pending = await newJob();
  await backdate(admin, pending.sid, 'created_at', '31 days');
  await backdate(admin, uncertain.sid, 'created_at', '31 days');
  await makeDue(admin, uncertain.sid);
  assert.equal((await claimOnly(svc, t)).length, 0);
  const p = await job(admin, pending.sid); const x = await job(admin, uncertain.sid);
  assert.equal(p.status, 'expired'); assert.equal(p.last_error_code, 'NOT_SENT'); assert.equal(p.recipient_email, null);
  assert.equal(x.status, 'expired'); assert.equal(x.last_error_code, 'UNCONFIRMED'); assert.equal(x.recipient_email, null);
});

test('deleted inquiry: job cancelled, recipient cleared, retry reports inquiry_deleted', async () => {
  const { sid, inquiryId, marker } = await newJob();
  await admin.query('DELETE FROM public.inquiries WHERE id = $1', [inquiryId]);
  assert.equal((await claimOnly(svc, t)).length, 0);
  const j = await job(admin, sid);
  assert.equal(j.status, 'cancelled'); assert.equal(j.last_error_code, 'INQUIRY_DELETED');
  assert.equal(j.recipient_name, null); assert.equal(j.recipient_email, null); assert.equal(j.inquiry_id, null);
  const retry = await submitTracked(svc, t, sid, payload(marker), marker);
  assert.equal(retry.submission_result, 'inquiry_deleted');
  assert.equal(retry.submitted_inquiry_id, null);
});

test('90-day retention purges old finished jobs and reservations only', async () => {
  const old = await newJob();
  const c = await claimFor(old.sid);
  await complete(svc, old.sid, c.job_lease_token, 'sent', { messageId: 'gmailMsg2', threadId: 'gmailThr2' });
  await backdate(admin, old.sid, 'created_at', '91 days');
  await admin.query(`UPDATE braunwork_private.public_inquiry_submissions
                     SET created_at = now() - interval '91 days' WHERE submission_id = $1`, [old.sid]);

  // An old but unfinished job (and its reservation) must survive.
  const stuck = await newJob();
  const s = await claimFor(stuck.sid);
  await complete(svc, stuck.sid, s.job_lease_token, 'uncertain');
  await admin.query(`UPDATE braunwork_private.inquiry_confirmation_emails
                     SET created_at = now() - interval '91 days' WHERE submission_id = $1`, [stuck.sid]);
  await admin.query(`UPDATE braunwork_private.public_inquiry_submissions
                     SET created_at = now() - interval '91 days' WHERE submission_id = $1`, [stuck.sid]);

  const recent = await newJob();
  const { rows } = await svc.query('SELECT public.purge_public_inquiry_submissions(90) AS n');
  assert.equal(rows[0].n, 1);
  assert.equal(await job(admin, old.sid), undefined);
  assert.equal((await admin.query('SELECT 1 FROM braunwork_private.public_inquiry_submissions WHERE submission_id = $1',
    [old.sid])).rowCount, 0);
  assert.ok(await job(admin, stuck.sid));
  assert.ok(await job(admin, recent.sid));
  // The inquiry itself is never purged.
  assert.equal((await admin.query('SELECT 1 FROM public.inquiries WHERE id = $1', [old.inquiryId])).rowCount, 1);
  await assert.rejects(svc.query('SELECT public.purge_public_inquiry_submissions(29)'), (e) => e.code === '22023');
});

test('Message-ID domain validation', async () => {
  for (const bad of ['localhost', '-a.com', 'a-.com', 'a..b', '.a.com', 'a.com.', 'a_b.com', `${'a'.repeat(64)}.com`]) {
    await assert.rejects(claimOnly(svc, t, { domain: bad }), (e) => e.code === '22023', bad);
  }
  const { sid } = await newJob();
  const c = await claimFor(sid, 'Braunwork.Example');
  assert.equal(c.job_rfc_message_id, `<${sid}@braunwork.example>`);
});

test('constraints reject leftover lease or sent fields', async () => {
  const { sid } = await newJob();
  await assert.rejects(admin.query(`UPDATE braunwork_private.inquiry_confirmation_emails
    SET lease_token = gen_random_uuid() WHERE submission_id = $1`, [sid]), (e) => e.code === '23514');
  await assert.rejects(admin.query(`UPDATE braunwork_private.inquiry_confirmation_emails
    SET gmail_message_id = 'x', status = 'failed' WHERE submission_id = $1`, [sid]), (e) => e.code === '23514');
  await assert.rejects(admin.query(`UPDATE braunwork_private.inquiry_confirmation_emails
    SET status = 'uncertain', rfc_message_id = $2 WHERE submission_id = $1`,
  [sid, `<${sid}@braunwork.test>`]), (e) => e.code === '23514');
});

test('unconfirmed jobs are not expired at 30 days and are purged after 90 days', async () => {
  const { sid, inquiryId } = await newJob();
  const c = await claimFor(sid);
  await complete(svc, sid, c.job_lease_token, 'uncertain');
  await backdate(admin, sid, 'uncertain_since', '2 hours');
  for (let i = 0; i < 3; i += 1) {
    await makeDue(admin, sid);
    const r = await claimFor(sid);
    await complete(svc, sid, r.job_lease_token, 'not_found');
  }
  assert.equal((await job(admin, sid)).status, 'unconfirmed');
  await backdate(admin, sid, 'created_at', '31 days');
  assert.equal((await claimOnly(svc, t)).length, 0);
  assert.equal((await job(admin, sid)).status, 'unconfirmed');               // not expired
  await backdate(admin, sid, 'created_at', '91 days');
  await admin.query(`UPDATE braunwork_private.public_inquiry_submissions
                     SET created_at = now() - interval '91 days' WHERE submission_id = $1`, [sid]);
  const { rows } = await svc.query('SELECT public.purge_public_inquiry_submissions(90) AS n');
  assert.equal(rows[0].n, 1);
  assert.equal(await job(admin, sid), undefined);
  assert.equal((await admin.query('SELECT 1 FROM public.inquiries WHERE id = $1', [inquiryId])).rowCount, 1);
});

test('constraints: an unconfirmed job must have no recipient and must keep uncertain_since', async () => {
  const { sid } = await newJob();
  const c = await claimFor(sid);
  await complete(svc, sid, c.job_lease_token, 'uncertain');
  await assert.rejects(admin.query(`UPDATE braunwork_private.inquiry_confirmation_emails
    SET status = 'unconfirmed' WHERE submission_id = $1`, [sid]), (e) => e.code === '23514');
  await assert.rejects(admin.query(`UPDATE braunwork_private.inquiry_confirmation_emails
    SET status = 'unconfirmed', recipient_name = NULL, recipient_email = NULL, uncertain_since = NULL
    WHERE submission_id = $1`, [sid]), (e) => e.code === '23514');
});

test('staff-review status function: service_role only, no recipient columns', async () => {
  const { sid, inquiryId } = await newJob();
  const { rows, fields } = await svc.query('SELECT * FROM public.get_inquiry_confirmation_status($1)', [inquiryId]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].confirmation_submission_id, sid);
  assert.equal(rows[0].confirmation_status, 'pending');
  assert.deepEqual(fields.map((field) => field.name).sort(), [
    'confirmation_error_code', 'confirmation_send_attempts', 'confirmation_sent_at',
    'confirmation_sent_checks', 'confirmation_status', 'confirmation_submission_id',
    'confirmation_updated_at',
  ]);
  assert.equal(JSON.stringify(rows).includes('db-test@example.test'), false);
  await assert.rejects(svc.query('SELECT * FROM public.get_inquiry_confirmation_status(NULL)'),
    (e) => e.code === '22023');
  assert.equal((await svc.query('SELECT * FROM public.get_inquiry_confirmation_status($1)',
    ['00000000-0000-4000-8000-00000000ffff'])).rows.length, 0);

  for (const role of ['anon', 'authenticated']) {
    const client = await connect();
    try {
      await client.query(`SET ROLE ${role}`);
      await assert.rejects(client.query('SELECT * FROM public.get_inquiry_confirmation_status($1)', [inquiryId]),
        (e) => e.code === '42501', role);
    } finally {
      await client.end();
    }
  }
});
