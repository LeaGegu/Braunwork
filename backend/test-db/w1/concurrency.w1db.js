// W1 local database tests: concurrent access changes. Run in Session 1
// (2026-12-09): EV-3 (concurrent changes keep staff event numbering
// contiguous, no 23505) and S5 (two admins grant the same staff member at the
// same time).
// Step D (written 2026-12-09, NOT YET RUN) adds the lock-order tests that need
// no fixture or witness harness: W-L-b, W-L-d with LK-2 (both runs), LK-5
// (both orders) and S1 (both orders). They hold one transaction open, start
// the other session, confirm through pg_blocking_pids (admin session) that it
// waits, then commit or roll back the first. The other lock-order, deadlock
// and stress tests (LK-*, S2-S4, S6-S8, the rest of W-L-*) stay in
// pending.w1db.js. These tests COMMIT (append-only events and versions).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  admin, api, changedContent, consistencyScan, countRows, createStaff, documentState, eventsForRequest,
  expectCode, newRequestId, removeStaff, requireW1, staffRow, w1,
} from './helpers.js';

let db;
const createdStaff = [];

before(async () => { db = await admin(); await requireW1(db); });
after(async () => {
  if (db) {
    const problems = await consistencyScan(db);
    await removeStaff(db, createdStaff);
    await db.end();
    assert.deepEqual(problems, [], 'CS-1 after the concurrency tests');
  }
});

async function sessions(n) {
  return Promise.all(Array.from({ length: n }, () => api()));
}

test('EV-3: 10 concurrent access changes on one staff member keep numbering contiguous (no 23505)', async () => {
  const adminId = await createStaff(db, { role: 'admin' });
  const target = await createStaff(db);
  createdStaff.push(adminId, target);
  const clients = await sessions(10);
  try {
    const results = await Promise.allSettled(clients.map((client, i) => w1.setAccess(client, adminId, target, i % 2 === 0)));
    const codes = results.filter((r) => r.status === 'rejected').map((r) => r.reason.code);
    assert.ok(codes.every((code) => code === '22023'), `unexpected codes: ${codes.join(',')}`);
    const succeeded = results.filter((r) => r.status === 'fulfilled').length;
    const { rows } = await db.query(`
      SELECT array_agg(subject_seq ORDER BY subject_seq) AS seqs FROM braunwork_private.website_security_events
       WHERE subject_table = 'staff' AND subject_id = $1`, [target]);
    assert.deepEqual(rows[0].seqs ?? [], Array.from({ length: succeeded }, (_, i) => i + 1));
  } finally {
    await Promise.all(clients.map((client) => client.end()));
  }
});

test('S5: two admins granting the same staff member at once: one succeeds, the other gets 22023', async () => {
  const a1 = await createStaff(db, { role: 'admin' });
  const a2 = await createStaff(db, { role: 'admin' });
  const target = await createStaff(db);
  createdStaff.push(a1, a2, target);
  const [c1, c2] = await sessions(2);
  try {
    const results = await Promise.allSettled([w1.setAccess(c1, a1, target, true), w1.setAccess(c2, a2, target, true)]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.deepEqual(results.filter((r) => r.status === 'rejected').map((r) => r.reason.code), ['22023']);
  } finally {
    await Promise.all([c1.end(), c2.end()]);
  }
});

// ---- Step D: lock order (W-L-b, W-L-d / LK-2, LK-5, S1) ----

// The API path has lock_timeout and statement_timeout 8 s (recorded by WM-2
// in Session 1), so a waiting statement fails after 8 s. The wait must be
// seen, and the holder ended, well inside that: WAIT_MS is the limit for
// seeing the wait (it normally takes a few hundred ms).
const WAIT_MS = 5000;
const TEST_TIMEOUT = 120000;

const pidOf = async (client) => (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;

// Tracks a statement that is expected to wait, without awaiting it yet.
function track(promise) {
  const t = { settled: false };
  t.promise = promise.finally(() => { t.settled = true; });
  t.promise.catch(() => {}); // checked by the test; never left unhandled
  return t;
}

// Waits until the admin session sees waiterPid blocked by blockerPid.
// Finishing without waiting is a failure: the holder's open transaction
// holds the row, so the second session must wait (this is what makes the
// order of the two changes certain).
async function waitForBlock(waiterPid, blockerPid, tracked, what) {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    if (tracked.settled) throw new Error(`${what}: finished without waiting for the other session`);
    const { rows } = await db.query('SELECT $2::int = ANY (pg_blocking_pids($1::int)) AS blocked', [waiterPid, blockerPid]);
    if (rows[0].blocked) return true;
    await sleep(100);
  }
  throw new Error(`${what}: not blocked by the other session within ${WAIT_MS} ms`);
}

// Evidence that the waiting session waits for a staff_profiles row (H1's
// FOR SHARE, the access function's FOR UPDATE, or the UPDATE itself), not
// for anything else: PostgreSQL holds a tuple lock on the row while waiting.
async function waitsOnStaffRow(pid) {
  const { rows } = await db.query(`
    SELECT EXISTS (SELECT 1 FROM pg_locks WHERE pid = $1 AND locktype = 'tuple'
                    AND relation = 'public.staff_profiles'::regclass) AS on_staff_row`, [pid]);
  return rows[0].on_staff_row;
}

// Cleanup that never leaves a write running after a failure: end the
// holder's transaction first, let the waiter finish (bounded), then close.
async function finish(holder, tracked, clients) {
  await holder.query('ROLLBACK').catch(() => {});
  if (tracked) await Promise.race([tracked.promise.catch(() => {}), sleep(WAIT_MS)]);
  await Promise.allSettled(clients.map((client) => client.end()));
}

async function flagged(adminId, setup) {
  const id = await createStaff(db);
  createdStaff.push(id);
  await w1.setAccess(setup, adminId, id, true);
  return id;
}

async function staffEvents(id) {
  const { rows } = await db.query(`
    SELECT subject_seq, action, details->>'reason' AS reason FROM braunwork_private.website_security_events
     WHERE subject_table = 'staff' AND subject_id = $1 ORDER BY subject_seq`, [id]);
  return rows;
}

async function registered(requestId) {
  const { rows } = await db.query(
    'SELECT count(*)::int AS n FROM braunwork_private.website_requests WHERE request_id = $1', [requestId]);
  return rows[0].n;
}

const deactivate = (client, id) => client.query('UPDATE public.staff_profiles SET is_active = false WHERE id = $1', [id]);

test('W-L-b: a deactivation waits for the flagged staff member\'s open save, then resets access', { timeout: TEST_TIMEOUT }, async () => {
  const adminId = await createStaff(db, { role: 'admin' });
  createdStaff.push(adminId);
  const [setup, a, b] = await sessions(3);
  let tb;
  try {
    const s = await flagged(adminId, setup);
    const doc = await documentState(db, 'contact');
    const content = await changedContent(db, 'contact', `wlb-${randomUUID().slice(0, 8)}`);
    const requestId = newRequestId();
    const [pidA, pidB] = [await pidOf(a), await pidOf(b)];

    await a.query('BEGIN');
    const saved = await w1.saveDraft(a, s, 'contact', doc.draft_revision, content, [], requestId);
    assert.equal(saved.draft_revision, doc.draft_revision + 1, 'A saved (not committed)');

    tb = track(deactivate(b, s));
    await waitForBlock(pidB, pidA, tb, 'W-L-b deactivation');
    assert.ok(await waitsOnStaffRow(pidB), 'B waits for the staff row');
    assert.equal(tb.settled, false, 'B still waiting before A commits');

    await a.query('COMMIT');
    const updated = await tb.promise;
    assert.equal(updated.rowCount, 1, 'B completed after A committed');

    const row = await staffRow(db, s);
    assert.deepEqual([row.is_active, row.can_manage_website], [false, false]);
    assert.deepEqual(await staffEvents(s), [
      { subject_seq: 1, action: 'access_granted', reason: null },
      { subject_seq: 2, action: 'access_auto_reset', reason: 'deactivated' },
    ]);
    const docAfter = await documentState(db, 'contact');
    assert.deepEqual([docAfter.draft_revision, docAfter.draft_request_id], [doc.draft_revision + 1, requestId], 'A\'s save committed');
  } finally {
    await finish(a, tb, [setup, a, b]);
  }
});

test('W-L-d / LK-2: a save waits in H1 for an open deactivation; commit gives 42501 and nothing from the save remains, rollback lets it succeed', { timeout: TEST_TIMEOUT }, async () => {
  const adminId = await createStaff(db, { role: 'admin' });
  createdStaff.push(adminId);
  for (const run of ['commit', 'rollback']) {
    const [setup, a, b] = await sessions(3);
    let ta;
    try {
      const s = await flagged(adminId, setup);
      const doc = await documentState(db, 'contact');
      const content = await changedContent(db, 'contact', `wld-${run}-${randomUUID().slice(0, 8)}`);
      const requestId = newRequestId();
      const [pidA, pidB] = [await pidOf(a), await pidOf(b)];
      const countsBefore = await countRows(db);

      await b.query('BEGIN');
      await deactivate(b, s);

      ta = track(w1.saveDraft(a, s, 'contact', doc.draft_revision, content, [], requestId));
      await waitForBlock(pidA, pidB, ta, `${run}: save`);
      assert.ok(await waitsOnStaffRow(pidA), `${run}: A waits for the actor's staff row (H1)`);
      assert.equal(ta.settled, false, `${run}: A still waiting before B ends`);

      if (run === 'commit') {
        await b.query('COMMIT');
        await expectCode(ta.promise, '42501', 'W-L-d / LK-2 commit run');
        // L-B4: nothing from A remains; the only new row is B's reset event.
        assert.equal(await registered(requestId), 0, 'no registry row for A');
        assert.deepEqual(await eventsForRequest(db, requestId), [], 'no event for A');
        const docAfter = await documentState(db, 'contact');
        assert.deepEqual([docAfter.draft_revision, docAfter.draft_version_id], [doc.draft_revision, doc.draft_version_id], 'draft unchanged');
        assert.deepEqual(await countRows(db), { ...countsBefore, events: countsBefore.events + 1 }, 'only B\'s reset event was added');
        const row = await staffRow(db, s);
        assert.deepEqual([row.is_active, row.can_manage_website], [false, false]);
      } else {
        await b.query('ROLLBACK');
        const saved = await ta.promise;
        assert.equal(saved.draft_revision, doc.draft_revision + 1, 'LK-2 rollback run: A succeeds');
        const row = await staffRow(db, s);
        assert.deepEqual([row.is_active, row.can_manage_website], [true, true], 'deactivation rolled back');
      }
    } finally {
      await finish(b, ta, [setup, a, b]);
    }
  }
});

test('LK-5: revocation and the editor\'s save at the same time, in both orders: the revocation waits, or the save gets 42501', { timeout: TEST_TIMEOUT }, async () => {
  const adminId = await createStaff(db, { role: 'admin' });
  createdStaff.push(adminId);

  // Order 1: the save holds the editor's row; the revocation waits, then succeeds.
  {
    const [setup, a, r] = await sessions(3);
    let tr;
    try {
      const e = await flagged(adminId, setup);
      const doc = await documentState(db, 'contact');
      const content = await changedContent(db, 'contact', `lk5a-${randomUUID().slice(0, 8)}`);
      const [pidA, pidR] = [await pidOf(a), await pidOf(r)];
      await a.query('BEGIN');
      await w1.saveDraft(a, e, 'contact', doc.draft_revision, content, []);
      tr = track(w1.setAccess(r, adminId, e, false));
      await waitForBlock(pidR, pidA, tr, 'LK-5 order 1: revocation');
      assert.ok(await waitsOnStaffRow(pidR), 'the revocation waits for the editor\'s staff row');
      assert.equal(tr.settled, false);
      await a.query('COMMIT');
      const revoked = await tr.promise;
      assert.equal(revoked.can_manage_website, false, 'revocation completes after the save commits');
      assert.equal((await documentState(db, 'contact')).draft_revision, doc.draft_revision + 1, 'the save committed');
      assert.equal((await staffRow(db, e)).can_manage_website, false);
    } finally {
      await finish(a, tr, [setup, a, r]);
    }
  }

  // Order 2: the revocation holds the editor's row; the save waits, then gets 42501.
  {
    const [setup, a, r] = await sessions(3);
    let ta;
    try {
      const e = await flagged(adminId, setup);
      const doc = await documentState(db, 'contact');
      const content = await changedContent(db, 'contact', `lk5b-${randomUUID().slice(0, 8)}`);
      const requestId = newRequestId();
      const [pidA, pidR] = [await pidOf(a), await pidOf(r)];
      await r.query('BEGIN');
      await w1.setAccess(r, adminId, e, false);
      ta = track(w1.saveDraft(a, e, 'contact', doc.draft_revision, content, [], requestId));
      await waitForBlock(pidA, pidR, ta, 'LK-5 order 2: save');
      assert.ok(await waitsOnStaffRow(pidA), 'the save waits for the editor\'s staff row (H1)');
      assert.equal(ta.settled, false);
      await r.query('COMMIT');
      await expectCode(ta.promise, '42501', 'LK-5 order 2');
      assert.equal(await registered(requestId), 0, 'nothing from the save remains');
      assert.deepEqual(await eventsForRequest(db, requestId), []);
      assert.equal((await documentState(db, 'contact')).draft_revision, doc.draft_revision, 'draft unchanged');
    } finally {
      await finish(r, ta, [setup, a, r]);
    }
  }
});

test('S1: a grant and a direct service_role deactivation, in both orders', { timeout: TEST_TIMEOUT }, async () => {
  const adminId = await createStaff(db, { role: 'admin' });
  createdStaff.push(adminId);

  // Grant first: events 1 (grant), 2 (reset, deactivated).
  {
    const [g, d] = await sessions(2);
    let td;
    try {
      const t = await createStaff(db);
      createdStaff.push(t);
      const [pidG, pidD] = [await pidOf(g), await pidOf(d)];
      await g.query('BEGIN');
      await w1.setAccess(g, adminId, t, true);
      td = track(deactivate(d, t));
      await waitForBlock(pidD, pidG, td, 'S1 grant first: deactivation');
      await g.query('COMMIT');
      assert.equal((await td.promise).rowCount, 1);
      assert.deepEqual(await staffEvents(t), [
        { subject_seq: 1, action: 'access_granted', reason: null },
        { subject_seq: 2, action: 'access_auto_reset', reason: 'deactivated' },
      ]);
      const row = await staffRow(db, t);
      assert.deepEqual([row.is_active, row.can_manage_website], [false, false]);
    } finally {
      await finish(g, td, [g, d]);
    }
  }

  // Deactivation first: the grant gets 22023 and no event is written.
  {
    const [g, d] = await sessions(2);
    let tg;
    try {
      const t = await createStaff(db);
      createdStaff.push(t);
      const requestId = newRequestId();
      const [pidG, pidD] = [await pidOf(g), await pidOf(d)];
      await d.query('BEGIN');
      await deactivate(d, t);
      tg = track(w1.setAccess(g, adminId, t, true, requestId));
      await waitForBlock(pidG, pidD, tg, 'S1 deactivation first: grant');
      await d.query('COMMIT');
      await expectCode(tg.promise, '22023', 'S1 deactivation first');
      assert.deepEqual(await staffEvents(t), [], 'no event');
      assert.equal(await registered(requestId), 0, 'no registry row');
      const row = await staffRow(db, t);
      assert.deepEqual([row.is_active, row.can_manage_website], [false, false]);
    } finally {
      await finish(d, tg, [g, d]);
    }
  }
});
