// LOCAL-ONLY database tests: concurrent submissions and concurrent claimers.
// Run with `npm run test:db` (one file at a time, local database only).
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  connect, tracker, payload, submit, submitTracked, claimOnly, complete, job,
  backdate, waitForLock, assertQueueClean, cleanup,
} from './helpers.js';

let admin;
const t = tracker();

before(async () => { admin = await connect(); });
after(async () => { await cleanup(admin, t); await admin.end(); });
beforeEach(() => assertQueueClean(admin));
afterEach(() => cleanup(admin, t));

async function pair() {
  const a = await connect({ asServiceRole: true });
  const b = await connect({ asServiceRole: true });
  const { rows } = await b.query('SELECT pg_backend_pid() AS pid');
  return { a, b, bPid: rows[0].pid, close: () => Promise.all([a.end(), b.end()]) };
}

const countInquiries = async (marker) => Number((await admin.query(
  'SELECT count(*) FROM public.inquiries WHERE strpos(message, $1) > 0', [marker])).rows[0].count);

function track(sid, marker) { t.sids.push(sid); t.markers.push(marker); }

test('identical submissions: second waits, first commits -> duplicate, one inquiry, one job', async () => {
  const sid = randomUUID(); const m = randomUUID(); track(sid, m);
  const s = await pair();
  try {
    await s.a.query('BEGIN');
    const first = await submit(s.a, sid, payload(m));
    assert.equal(first.submission_result, 'created');
    const second = submit(s.b, sid, payload(m));
    await waitForLock(admin, s.bPid);
    await s.a.query('COMMIT');
    const r = await second;
    assert.equal(r.submission_result, 'duplicate');
    assert.equal(r.submitted_inquiry_id, first.submitted_inquiry_id);
    assert.equal(await countInquiries(m), 1);
    assert.equal(Number((await admin.query(
      'SELECT count(*) FROM braunwork_private.inquiry_confirmation_emails WHERE submission_id=$1',
      [sid])).rows[0].count), 1);
  } finally { await s.close(); }
});

test('identical submissions: first rolls back -> second creates', async () => {
  const sid = randomUUID(); const m = randomUUID(); track(sid, m);
  const s = await pair();
  try {
    await s.a.query('BEGIN');
    await submit(s.a, sid, payload(m));
    const second = submit(s.b, sid, payload(m));
    await waitForLock(admin, s.bPid);
    await s.a.query('ROLLBACK');
    assert.equal((await second).submission_result, 'created');
    assert.equal(await countInquiries(m), 1);
  } finally { await s.close(); }
});

test('same ID, different content: second waits, first commits -> BW409, one inquiry', async () => {
  const sid = randomUUID(); const m = randomUUID(); track(sid, m);
  const s = await pair();
  try {
    await s.a.query('BEGIN');
    await submit(s.a, sid, payload(m, 'Original.'));
    const second = submit(s.b, sid, payload(m, 'Changed.'));
    await waitForLock(admin, s.bPid);
    await s.a.query('COMMIT');
    await assert.rejects(second, (e) => e.code === 'BW409');
    assert.equal(await countInquiries(m), 1);
  } finally { await s.close(); }
});

test('same ID, different content: first rolls back -> second creates its own content', async () => {
  const sid = randomUUID(); const m = randomUUID(); track(sid, m);
  const s = await pair();
  try {
    await s.a.query('BEGIN');
    await submit(s.a, sid, payload(m, 'Original.'));
    const second = submit(s.b, sid, payload(m, 'Changed.'));
    await waitForLock(admin, s.bPid);
    await s.a.query('ROLLBACK');
    assert.equal((await second).submission_result, 'created');
    assert.equal(Number((await admin.query(
      'SELECT count(*) FROM public.inquiries WHERE strpos(message, $1) > 0 AND message LIKE $2',
      [m, '%Changed.'])).rows[0].count), 1);
  } finally { await s.close(); }
});

test('concurrent claimers never take the same job (SKIP LOCKED); stale token rejected', async () => {
  const sid = randomUUID(); const m = randomUUID();
  const s = await pair();
  try {
    await submitTracked(s.a, t, sid, payload(m), m);
    await s.a.query('BEGIN');
    const mine = await claimOnly(s.a, t, { inTransaction: true });
    assert.equal(mine.length, 1);
    assert.equal(mine[0].job_submission_id, sid);
    // B runs while A still holds the row lock: SKIP LOCKED returns nothing, without waiting.
    await s.b.query("SET statement_timeout = '3s'");
    assert.equal((await claimOnly(s.b, t)).length, 0);
    await s.a.query('COMMIT');
    // Now leased (lease not expired): still nothing for B.
    assert.equal((await claimOnly(s.b, t)).length, 0);
    assert.equal(await complete(s.a, sid, mine[0].job_lease_token, 'retry_later'), true);
    // The same token again (job no longer leased) and a random token are both refused.
    assert.equal(await complete(s.b, sid, mine[0].job_lease_token, 'retry_later'), false);
    assert.equal(await complete(s.b, sid, randomUUID(), 'retry_later'), false);
    assert.equal((await job(admin, sid)).status, 'pending');
  } finally { await s.close(); }
});

test('claiming during cancellation clean-up: a locked deleted-inquiry job is skipped, then cancelled', async () => {
  const sid = randomUUID(); const m = randomUUID();
  const svc = await connect({ asServiceRole: true });
  const locker = await connect();
  try {
    const r = await submitTracked(svc, t, sid, payload(m), m);
    await admin.query('DELETE FROM public.inquiries WHERE id = $1', [r.submitted_inquiry_id]);
    assert.equal((await job(admin, sid)).inquiry_id, null);

    await locker.query('BEGIN');
    await locker.query(
      'SELECT 1 FROM braunwork_private.inquiry_confirmation_emails WHERE submission_id = $1 FOR UPDATE', [sid]);
    await svc.query("SET statement_timeout = '3s'");
    assert.equal((await claimOnly(svc, t)).length, 0);          // did not block, did not return it
    assert.equal((await job(admin, sid)).status, 'pending');    // skipped by the cancel step
    await locker.query('ROLLBACK');

    assert.equal((await claimOnly(svc, t)).length, 0);          // never returned for sending
    const j = await job(admin, sid);
    assert.equal(j.status, 'cancelled');
    assert.equal(j.last_error_code, 'INQUIRY_DELETED');
    assert.equal(j.recipient_name, null); assert.equal(j.recipient_email, null);
  } finally {
    await locker.query('ROLLBACK').catch(() => {});
    await Promise.all([svc.end(), locker.end()]);
  }
});

test('claiming during expiry clean-up: a locked 30-day-old job is skipped, then expired', async () => {
  const sid = randomUUID(); const m = randomUUID();
  const svc = await connect({ asServiceRole: true });
  const locker = await connect();
  try {
    await submitTracked(svc, t, sid, payload(m), m);
    await backdate(admin, sid, 'created_at', '31 days');

    await locker.query('BEGIN');
    await locker.query(
      'SELECT 1 FROM braunwork_private.inquiry_confirmation_emails WHERE submission_id = $1 FOR UPDATE', [sid]);
    await svc.query("SET statement_timeout = '3s'");
    assert.equal((await claimOnly(svc, t)).length, 0);
    assert.equal((await job(admin, sid)).status, 'pending');
    await locker.query('ROLLBACK');

    assert.equal((await claimOnly(svc, t)).length, 0);
    const j = await job(admin, sid);
    assert.equal(j.status, 'expired');
    assert.equal(j.last_error_code, 'NOT_SENT');
    assert.equal(j.recipient_name, null); assert.equal(j.recipient_email, null);
  } finally {
    await locker.query('ROLLBACK').catch(() => {});
    await Promise.all([svc.end(), locker.end()]);
  }
});
