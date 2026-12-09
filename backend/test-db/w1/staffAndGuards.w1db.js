// W1 local database tests: automatic access reset, staff deletion, and the
// guards that refuse direct writes. Run in Session 1 (2026-12-09).
// Covers AR-1..AR-5, AR-9, AD-5, FE-1, FE-9, EV-8, W-R-i, FK-5, plus the
// database side of RE-2, RE-4 and RE-7 (direct website-column writes), and
// the G5B-1 regression test (project test, not one of the 187 design IDs).
// Step D (written 2026-12-09, NOT YET RUN) adds AR-7 (the existing sync
// trigger). Resets and deletions COMMIT (append-only events); guard tests
// roll back.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  admin, api, consistencyScan, createStaff, expectCode, inRolledBackTransaction, removeStaff,
  requireW1, staffRow, w1,
} from './helpers.js';

let db; let c; let adminId;
const createdStaff = [];

before(async () => {
  db = await admin();
  await requireW1(db);
  adminId = await createStaff(db, { role: 'admin' });
  createdStaff.push(adminId);
  c = await api();
});

after(async () => {
  await c?.end();
  if (db) {
    const problems = await consistencyScan(db);
    await removeStaff(db, createdStaff);
    await db.end();
    assert.deepEqual(problems, [], 'CS-1 after the staff and guard tests');
  }
});

async function flaggedStaff() {
  const id = await createStaff(db);
  createdStaff.push(id);
  await w1.setAccess(c, adminId, id, true);
  return id;
}

const updateStaff = (id, args) => c.query(
  'SELECT * FROM public.admin_update_staff_profile($1, NULL, $2, $3, NULL)', [id, args.role ?? null, args.active ?? null]);

async function resetEvents(id) {
  const { rows } = await db.query(`
    SELECT subject_seq, details->>'reason' AS reason FROM braunwork_private.website_security_events
     WHERE subject_table = 'staff' AND subject_id = $1 AND action = 'access_auto_reset' ORDER BY subject_seq`, [id]);
  return rows;
}

test('AR-1 / AR-2 / AR-3: role change, deactivation, or both reset access with one numbered event', async () => {
  const cases = [
    [{ role: 'admin' }, 'role_changed'],
    [{ active: false }, 'deactivated'],
    [{ role: 'admin', active: false }, 'role_changed_and_deactivated'],
  ];
  for (const [change, reason] of cases) {
    const id = await flaggedStaff();
    await updateStaff(id, change);
    const row = await staffRow(db, id);
    assert.deepEqual([row.can_manage_website, row.website_access_changed_by, row.website_access_request_id],
      [false, null, null], reason);
    assert.deepEqual(await resetEvents(id), [{ subject_seq: 2, reason }], reason);
  }
});

test('AR-4 / AR-5: no event when the flag was already false; reactivation leaves it false', async () => {
  const id = await createStaff(db);
  createdStaff.push(id);
  await updateStaff(id, { active: false });
  await updateStaff(id, { active: true });
  assert.equal((await staffRow(db, id)).can_manage_website, false);
  const { rows } = await db.query(
    "SELECT count(*)::int AS n FROM braunwork_private.website_security_events WHERE subject_table = 'staff' AND subject_id = $1", [id]);
  assert.equal(rows[0].n, 0);
});

test('AD-5: a postgres DELETE of flagged staff records a deleted event with db_session_user = postgres', async () => {
  const id = await flaggedStaff();
  await db.query('DELETE FROM public.staff_profiles WHERE id = $1', [id]);
  const { rows } = await db.query(`
    SELECT subject_seq, details->>'reason' AS reason, db_session_user FROM braunwork_private.website_security_events
     WHERE subject_table = 'staff' AND subject_id = $1 AND action = 'access_auto_reset'`, [id]);
  assert.deepEqual(rows, [{ subject_seq: 2, reason: 'deleted', db_session_user: 'postgres' }]);
});

test('AR-9: G5a (row guard) runs before G5b (identity guard): BEFORE triggers fire in name order', async () => {
  const { rows } = await db.query(`
    SELECT array_agg(tgname::text ORDER BY tgname) AS names FROM pg_trigger
     WHERE tgrelid = 'public.staff_profiles'::regclass AND NOT tgisinternal AND tgname LIKE 'g5%'`);
  assert.deepEqual(rows[0].names, ['g5a_staff_website_guard', 'g5b_staff_website_identity_guard', 'g5d_staff_website_delete_guard']);
});

// AR-7 (Step D): the existing trigger sync_inquiry_assignee_directory (from
// the baseline, owned by braunwork_assignee_sync) must behave as before W1.
// "Before" is the baseline definition: AFTER INSERT OR DELETE OR UPDATE OF id,
// full_name, is_active, FOR EACH ROW, origin-only (W1 sets only its own
// triggers to ENABLE ALWAYS, see RP-1), and the function body below. The
// body hash is taken from the baseline file with carriage returns removed
// (the file keeps the export's mixed line endings).
const SYNC_BODY_SHA256 = '7d3632819ef15ef55e17f6757d15616caeed1767a914880d10d176d7787b6d8f';

test('AR-7: the existing assignee-directory sync trigger is unchanged and still follows staff changes', async () => {
  const { rows: trig } = await db.query(`
    SELECT t.tgtype, t.tgenabled, t.tgqual IS NULL AS no_when,
           t.tgfoid = 'braunwork_private.sync_inquiry_assignee_directory()'::regprocedure AS same_function,
           (SELECT array_agg(a.attname::text ORDER BY a.attnum) FROM pg_attribute a
             WHERE a.attrelid = t.tgrelid AND a.attnum = ANY (t.tgattr::int2[])) AS update_of,
           pg_get_userbyid(p.proowner)::text AS owner, p.prosecdef, p.provolatile, p.proconfig,
           encode(sha256(convert_to(replace(p.prosrc, chr(13), ''), 'UTF8')), 'hex') AS body_sha256
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
     WHERE t.tgrelid = 'public.staff_profiles'::regclass AND t.tgname = 'sync_inquiry_assignee_directory'`);
  // tgtype 29 = ROW (1) + INSERT (4) + DELETE (8) + UPDATE (16), AFTER.
  assert.deepEqual(trig, [{
    tgtype: 29, tgenabled: 'O', no_when: true, same_function: true, update_of: ['id', 'full_name', 'is_active'],
    owner: 'braunwork_assignee_sync', prosecdef: true, provolatile: 'v', proconfig: ['search_path=pg_catalog'],
    body_sha256: SYNC_BODY_SHA256,
  }], 'trigger and function as in the baseline');

  const entry = async (id) => (await db.query(
    'SELECT full_name, xmin::text AS xmin FROM public.inquiry_assignee_directory WHERE id = $1', [id])).rows;
  const id = await createStaff(db, { name: 'W1 AR-7 Staff' });
  createdStaff.push(id);
  const added = await entry(id);
  assert.deepEqual(added.map((r) => r.full_name), ['W1 AR-7 Staff'], 'insert adds the active staff member');

  await c.query('SELECT * FROM public.admin_update_staff_profile($1, $2)', [id, 'W1 AR-7 Renamed']);
  const renamed = await entry(id);
  assert.deepEqual(renamed.map((r) => r.full_name), ['W1 AR-7 Renamed'], 'rename is copied');

  // A website access change sets none of id, full_name, is_active, so the
  // trigger must not fire: the directory row is not even rewritten.
  await w1.setAccess(c, adminId, id, true);
  assert.deepEqual(await entry(id), renamed, 'access grant leaves the directory row untouched');

  await updateStaff(id, { active: false });
  assert.deepEqual(await entry(id), [], 'deactivation removes the entry');
  assert.equal((await staffRow(db, id)).can_manage_website, false, 'and website access is still reset');

  await updateStaff(id, { active: true });
  assert.deepEqual((await entry(id)).map((r) => r.full_name), ['W1 AR-7 Renamed'], 'reactivation adds it back');

  await removeStaff(db, [id]);
  assert.deepEqual(await entry(id), [], 'deletion removes the entry');
});

test('RE-2 / RE-4 / RE-7 (database side): website columns cannot be written directly', async () => {
  const id = await createStaff(db);
  createdStaff.push(id);
  await inRolledBackTransaction(db, () => expectCode(
    db.query('UPDATE public.staff_profiles SET can_manage_website = true WHERE id = $1', [id]), '42501', 'flag'));
  await inRolledBackTransaction(db, () => expectCode(
    db.query('UPDATE public.staff_profiles SET website_access_changed_by = $2 WHERE id = $1', [id, adminId]), '42501', 'metadata'));
  await inRolledBackTransaction(db, async () => {
    const newId = randomUUID();
    await db.query(`INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
      VALUES ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, '', now(), '{}', '{}', now(), now(), '', '', '', '')`,
    [newId, `w1-re7-${newId.slice(0, 8)}@example.test`]);
    await expectCode(db.query(
      `INSERT INTO public.staff_profiles (id, full_name, role, can_manage_inquiries, is_active, can_manage_website)
       VALUES ($1, 'x', 'staff', false, true, true)`, [newId]), '42501', 'new staff with flag');
  });
});

// G5B-1 (regression, Session 1 of 2026-12-09, TX-1 finding): G5b is SECURITY
// INVOKER and must not need USAGE on braunwork_private for a staff update
// that leaves website access alone. A NEW service_role connection is used, so
// nothing earlier in this file can have prepared G5b in it first.
test('G5B-1: a name-only staff update works on a fresh service_role connection; a direct access change is still refused', async () => {
  const id = await createStaff(db);
  createdStaff.push(id);
  const fullName = async () => (await db.query('SELECT full_name FROM public.staff_profiles WHERE id = $1', [id])).rows[0].full_name;
  const staffBefore = await staffRow(db, id);
  const nameBefore = await fullName();
  const fresh = await api();
  try {
    const pid = async (client) => (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    assert.notEqual(await pid(fresh), await pid(c), 'a separate database session');
    await inRolledBackTransaction(fresh, async () => {
      const { rows } = await fresh.query(
        "UPDATE public.staff_profiles SET full_name = 'G5B-1 check' WHERE id = $1 RETURNING full_name", [id]);
      assert.deepEqual(rows, [{ full_name: 'G5B-1 check' }], 'name-only update');
    });
    await inRolledBackTransaction(fresh, () => expectCode(fresh.query(
      'UPDATE public.staff_profiles SET can_manage_website = true WHERE id = $1', [id]), '42501', 'direct access change'));
  } finally {
    await fresh.end();
  }
  assert.deepEqual(await staffRow(db, id), staffBefore, 'staff unchanged after rollback');
  assert.equal(await fullName(), nameBefore, 'name unchanged after rollback');
});

test('FE-1 / FE-9 / EV-8: events cannot be inserted, changed, deleted or truncated directly', async () => {
  await inRolledBackTransaction(db, () => expectCode(db.query(`
    INSERT INTO braunwork_private.website_security_events (action, subject_table, subject_id, details)
    VALUES ('seed', 'document', 'contact', '{}'::jsonb)`), '42501', 'FE-1 insert'));
  await inRolledBackTransaction(db, () => expectCode(db.query(
    "UPDATE braunwork_private.website_security_events SET details = '{}'::jsonb WHERE id = (SELECT min(id) FROM braunwork_private.website_security_events)"),
  '42501', 'FE-9 update'));
  await inRolledBackTransaction(db, () => expectCode(db.query(
    'DELETE FROM braunwork_private.website_security_events WHERE id = (SELECT min(id) FROM braunwork_private.website_security_events)'),
  '42501', 'FE-9 delete'));
  await inRolledBackTransaction(db, () => expectCode(db.query(
    'TRUNCATE braunwork_private.website_security_events'), '42501', 'FE-9 truncate'));
});

test('W-R-i / FK-5: documents, versions and the registry refuse direct writes', async () => {
  const refusals = [
    ["INSERT INTO braunwork_private.website_documents (doc_key, draft_version_id, draft_revision, published_version_id, published_generation) SELECT 'contact', draft_version_id, 0, published_version_id, 0 FROM braunwork_private.website_documents WHERE doc_key = 'footer'", 'W-R-i insert'],
    ["DELETE FROM braunwork_private.website_documents WHERE doc_key = 'footer'", 'W-R-i delete'],
    ["UPDATE braunwork_private.website_documents SET doc_key = 'contact' WHERE doc_key = 'footer'", 'W-R-i doc_key'],
    ["UPDATE braunwork_private.website_documents SET draft_revision = 0 WHERE doc_key = 'contact'", 'FK-5 revision 0'],
    ["UPDATE braunwork_private.website_document_versions SET source = 'draft' WHERE source = 'seed'", 'versions immutable'],
    ['DELETE FROM braunwork_private.website_document_versions WHERE source = \'seed\'', 'versions delete'],
    ["INSERT INTO braunwork_private.website_requests (request_id, function_name, actor_id, doc_key) VALUES (gen_random_uuid(), 'website_discard_draft', gen_random_uuid(), 'contact')", 'registry by postgres'],
    ['TRUNCATE braunwork_private.website_documents', 'truncate documents'],
  ];
  // Direct writes are refused with 42501 by the guards (G0-G4, G-T). A
  // different code here is a finding to report, not something to relax.
  for (const [sql, name] of refusals) {
    await inRolledBackTransaction(db, () => expectCode(db.query(sql), '42501', name));
  }
});
