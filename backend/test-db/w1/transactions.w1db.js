// W1 local database tests: Rule T1 (the W1 call must be the transaction's
// first write) and savepoints. Run in Session 1 (2026-12-09).
// Covers TX-1, TX-2, TX-3, TX-5 (temporary table, admin_update_staff_profile),
// TX-6, TX-7, TX-10, SP-2, CK-9 and W-T1-b; Step D (written 2026-12-09, NOT
// YET RUN) adds W-T1-c cases 1 and 3 (cases 2, 4 and 5 are TX-5, TX-6 and
// TX-10). All calls use the authenticator -> service_role path. Most tests
// roll back; TX-3 commits one access change.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  admin, api, consistencyScan, countRows, createStaff, expectCode, newRequestId, removeStaff,
  requireW1, staffRow, w1,
} from './helpers.js';

let db; let client; let adminId; let staffId;
const createdStaff = [];
const committedRequests = [];

before(async () => {
  db = await admin();
  await requireW1(db);
  adminId = await createStaff(db, { role: 'admin' });
  staffId = await createStaff(db);
  createdStaff.push(adminId, staffId);
  client = await api();
});

after(async () => {
  await client?.end();
  if (db) {
    const problems = await consistencyScan(db);
    await removeStaff(db, createdStaff);
    await db.end();
    assert.deepEqual(problems, [], 'CS-1 after the transaction tests');
  }
});

async function attempt(steps) {
  await client.query('BEGIN');
  try {
    return await steps();
  } finally {
    await client.query('ROLLBACK');
  }
}

test('TX-1: an earlier staff write in the same transaction is refused at registration (BWTXN)', async () => {
  const before = await countRows(db);
  const staffBefore = await staffRow(db, staffId);
  await attempt(async () => {
    await client.query("UPDATE public.staff_profiles SET full_name = 'x' WHERE id = $1", [staffId]);
    await expectCode(w1.setAccess(client, adminId, staffId, true), 'BWTXN', 'TX-1');
  });
  assert.deepEqual(await staffRow(db, staffId), staffBefore, 'staff unchanged');
  assert.deepEqual(await countRows(db), before, 'no registry row, version, grant or event');
});

test('TX-2: a row lock (FOR SHARE) assigns a transaction ID, so the call is refused', async () => {
  await attempt(async () => {
    await client.query('SELECT id FROM public.staff_profiles WHERE id = $1 FOR SHARE', [staffId]);
    await expectCode(w1.setAccess(client, adminId, staffId, true), 'BWTXN', 'TX-2');
  });
});

test('TX-5: a temporary table or admin_update_staff_profile first also gives BWTXN', async () => {
  await attempt(async () => {
    await client.query('CREATE TEMP TABLE w1_tx5 (a int)');
    await expectCode(w1.setAccess(client, adminId, staffId, true), 'BWTXN', 'TX-5 temp table');
  });
  await attempt(async () => {
    await client.query("SELECT * FROM public.admin_update_staff_profile($1, 'Renamed')", [staffId]);
    await expectCode(w1.setAccess(client, adminId, staffId, true), 'BWTXN', 'TX-5 admin_update_staff_profile');
  });
});

test('TX-6: a staff write rolled back to a savepoint still blocks the call (fails closed)', async () => {
  const staffBefore = await staffRow(db, staffId);
  await attempt(async () => {
    await client.query('SAVEPOINT s');
    await client.query("UPDATE public.staff_profiles SET full_name = 'x' WHERE id = $1", [staffId]);
    await client.query('ROLLBACK TO SAVEPOINT s');
    await expectCode(w1.setAccess(client, adminId, staffId, true), 'BWTXN', 'TX-6');
  });
  assert.deepEqual(await staffRow(db, staffId), staffBefore);
});

test('TX-7: an UPDATE that changes no rows assigns no ID, so the call succeeds', async () => {
  await attempt(async () => {
    await client.query("UPDATE public.staff_profiles SET full_name = 'x' WHERE false");
    const result = await w1.setAccess(client, adminId, staffId, true);
    assert.equal(result.can_manage_website, true);
  });
  assert.equal((await staffRow(db, staffId)).can_manage_website, false, 'rolled back');
});

test('TX-10: a second data-changing call in the same transaction gets BWTXN', async () => {
  await attempt(async () => {
    await w1.setAccess(client, adminId, staffId, true);
    await expectCode(w1.setAccess(client, adminId, staffId, false), 'BWTXN', 'TX-10');
  });
});

// W-T1-c (Step D): the two cases not already covered by TX-5, TX-6 and TX-10.
test('W-T1-c (cases 1 and 3): pg_current_xact_id() or SELECT … FOR UPDATE before the call gives BWTXN, nothing left behind', async () => {
  const before = await countRows(db);
  const staffBefore = await staffRow(db, staffId);
  await attempt(async () => {
    await client.query('SELECT pg_current_xact_id()');
    await expectCode(w1.setAccess(client, adminId, staffId, true), 'BWTXN', 'W-T1-c case 1');
  });
  await attempt(async () => {
    await client.query('SELECT id FROM public.staff_profiles WHERE id = $1 FOR UPDATE', [staffId]);
    await expectCode(w1.setAccess(client, adminId, staffId, true), 'BWTXN', 'W-T1-c case 3');
  });
  assert.deepEqual(await staffRow(db, staffId), staffBefore, 'staff unchanged');
  assert.deepEqual(await countRows(db), before, 'no registry row, version, grant or event');
});

test('SP-2: a whole call inside a rolled-back savepoint leaves nothing', async () => {
  const before = await countRows(db);
  await attempt(async () => {
    await client.query('SAVEPOINT s');
    await w1.setAccess(client, adminId, staffId, true);
    await client.query('ROLLBACK TO SAVEPOINT s');
  });
  assert.deepEqual(await countRows(db), before);
  assert.equal((await staffRow(db, staffId)).can_manage_website, false);
});

test('CK-9: after a call rolled back to a savepoint, another call gets BWTXN and nothing remains', async () => {
  const before = await countRows(db);
  await attempt(async () => {
    await client.query('SAVEPOINT s');
    await w1.setAccess(client, adminId, staffId, true);
    await client.query('ROLLBACK TO SAVEPOINT s');
    await expectCode(w1.setAccess(client, adminId, staffId, true), 'BWTXN', 'CK-9');
  });
  assert.deepEqual(await countRows(db), before);
});

test('TX-3: BEGIN; one call; COMMIT succeeds (G0 runs before the ID exists)', async () => {
  const grant = newRequestId();
  const revoke = newRequestId();
  await client.query('BEGIN');
  await w1.setAccess(client, adminId, staffId, true, grant);
  await client.query('COMMIT');
  await client.query('BEGIN');
  await w1.setAccess(client, adminId, staffId, false, revoke);
  await client.query('COMMIT');
  committedRequests.push(grant, revoke);
  assert.equal((await staffRow(db, staffId)).can_manage_website, false);
});

test('W-T1-b: each committed registry txid matches the row xmin and the rows it wrote', async () => {
  const { rows } = await db.query(`
    SELECT (r.txid::text::numeric % 4294967296) = r.xmin::text::numeric AS xmin_ok,
           EXISTS (SELECT 1 FROM braunwork_private.website_security_events e
                    WHERE e.request_id = r.request_id AND e.txid = r.txid) AS event_ok
      FROM braunwork_private.website_requests r WHERE r.request_id = ANY($1::uuid[])`, [committedRequests]);
  assert.equal(rows.length, committedRequests.length);
  assert.ok(rows.every((r) => r.xmin_ok && r.event_ok), JSON.stringify(rows));
});
