// W1 local database tests: concurrent access changes. NOT YET RUN.
// Covers EV-3 (concurrent changes keep staff event numbering contiguous, no
// 23505) and S5 (two admins grant the same staff member at the same time).
// The full lock-order, deadlock and stress tests (LK-*, S1-S8, W-L-*) are
// listed in pending.w1db.js; they need the witness harness and fixtures.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { admin, api, consistencyScan, createStaff, removeStaff, requireW1, w1 } from './helpers.js';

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
