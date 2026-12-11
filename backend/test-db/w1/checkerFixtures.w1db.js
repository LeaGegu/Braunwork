// W1 local database tests of the checkpoint checker (trigger
// website_operation_complete): W-C-e (CK-2 merged), W-C-c, W-C-d (CK-3
// merged), CK-6 and CK-4. Written 2026-12-11 without any database (full
// execution authorization of 2026-12-11). Runs only in the Session 4 plan
// (run.mjs --online --w1-fixtures, W1_FIXTURE_PLAN in
// tools/offline-db-session/w1tests.mjs), after faultFixtures.w1db.js; never in
// the --w1-tests plan.
//
// Destructive: creates the scratch schema w1_checker_fixture with copies of
// the six change functions, each with one cut (owned by the real function's
// owner role, moved there with the migration's temporary-access technique;
// membership checked before and after), and two CK-4 helpers; drops the
// schema again. Every fixture call runs inside an explicit transaction that
// ends in ROLLBACK or in a failed COMMIT, so no W1 row is written. The
// session then applies the reviewed W1 rollback and the verified rebuild
// (D-5). If the cleanup fails, the W1 rollback cannot drop the owner roles:
// the session ends VOID with the REBUILD-REQUIRED marker (fail closed).
//
// Pass conditions. Each BWAUD must carry the checker's own message
// 'Website operation incomplete or inconsistent.' (migration line 1735): it
// shows that the registration (U0), the event attribution (U1) and the actor
// (U2) passed, so the per-function completeness check fired.
//   W-C-e  website_save_draft without P1: BWAUD from the function call, at
//          the end of the registry INSERT (initially immediate; the error
//          context names that INSERT).
//   W-C-c  without the document UPDATE (P1, P2, P3, the version insert only,
//          P5): BWAUD from the function call.
//   W-C-d  like W-C-c without P5, in BEGIN ... COMMIT: the call returns, the
//          COMMIT fails with BWAUD (C-B6).
//   CK-6   each of the six functions with P3 and P4 cut out (a registration
//          only, framed by P1 and P5): BWAUD for every one.
//   CK-4   a valid save, then an extra version insert in the same
//          transaction. The guards refuse every extra W1 write after a valid
//          call before the checker can see it (recorded as evidence: 42501
//          from G2). The checker is therefore reached only with G2 disabled
//          inside the doomed transaction (DDL, rolled back with it; all 22 W1
//          triggers are then checked to be ENABLE ALWAYS again). Pass: BWAUD
//          at the end of that statement. This reading of CK-4 is recorded in
//          PROJECT_DECISIONS.md for G3.
//   Every case: afterwards no registry row for its request ID, the W1 row
//   counts and the document's draft revision unchanged.
//   All results are valid only if the catalog equivalence check passed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  admin, api, changedContent, countRows, createStaff, documentState, expectCode, inRolledBackTransaction, newRequestId,
  removeStaff, requireW1, w1,
} from './helpers.js';
import { SIX_CHANGE_FUNCTIONS, extractFunctionBody } from './fixtureSource.js';
import {
  CHECKER_FIXTURES, CHECKER_MESSAGE, CHECKER_SCHEMA, CK4_ARGS, CK4_GUARDED, CK4_GUARD_MESSAGE, CK4_UNGUARDED,
  OWNED_FUNCTION_COUNTS, OWNER_OF, OWNER_ROLES, W1_TRIGGERS, checkerFixtureBody, checkerFixtureCreateSql,
  fixtureCallSql, fixtureSignature, functionArgs,
} from './checkerFixtureSource.js';

const MIGRATION_SQL = fs.readFileSync(new URL('../../sql/w1_website_cms.sql', import.meta.url), 'utf8');
const [SAVE, RESTORE, DISCARD, PREVIEW, PUBLISH, ACCESS] = SIX_CHANGE_FUNCTIONS;

let db; let c;
let actor; let target;
const membershipBefore = new Map();
let schemaCreated = false;
let equivalent = false;
const createdStaff = [];

const membership = async (role) => (await db.query(`
  SELECT COALESCE(string_agg(format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option), ',' ORDER BY m.grantor), '') AS m
    FROM pg_catalog.pg_auth_members AS m
   WHERE m.roleid = $1::regrole AND m.member = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user)`, [role])).rows[0].m;

const schemaExists = async () => (await db.query('SELECT to_regnamespace($1) IS NOT NULL AS x', [CHECKER_SCHEMA])).rows[0].x;

const triggerProblems = async () => {
  const problems = [];
  for (const [rel, name] of W1_TRIGGERS) {
    const { rows } = await db.query('SELECT tgenabled FROM pg_catalog.pg_trigger WHERE tgrelid = $1::regclass AND tgname = $2', [rel, name]);
    if (rows.length !== 1 || rows[0].tgenabled !== 'A') problems.push(`${rel} ${name}: ${rows[0]?.tgenabled ?? 'missing'}`);
  }
  return problems;
};

before(async () => {
  db = await admin();
  await requireW1(db);
  const pre = (await db.query(`SELECT to_regnamespace($1) IS NULL AS absent,
    has_database_privilege(current_user, current_database(), 'CREATE') AS can_create`, [CHECKER_SCHEMA])).rows[0];
  assert.equal(pre.absent, true, `schema ${CHECKER_SCHEMA} must not exist before the fixtures`);
  assert.equal(pre.can_create, true, 'postgres must be allowed to create a schema in this database');
  assert.deepEqual(await triggerProblems(), [], 'every W1 trigger is ENABLE ALWAYS before the tests');
  for (const role of OWNER_ROLES) membershipBefore.set(role, await membership(role));
  actor = await createStaff(db, { role: 'admin', name: 'W1 Checker Admin' });
  createdStaff.push(actor);
  target = await createStaff(db, { role: 'staff', name: 'W1 Checker Staff' });
  createdStaff.push(target);
  c = await api();
});

after(async () => {
  await c?.end();
  if (!db) return;
  const problems = [];
  try {
    if (schemaCreated) {
      // The schema owner (postgres) may drop the schema with everything in
      // it, including the functions owned by the owner roles.
      await db.query(`DROP SCHEMA ${CHECKER_SCHEMA} CASCADE`);
    }
    if (await schemaExists()) problems.push(`schema ${CHECKER_SCHEMA} still exists${schemaCreated ? '' : ' (not created by this run; not dropped)'}`);
    for (const [role, n] of Object.entries(OWNED_FUNCTION_COUNTS)) {
      const owned = (await db.query('SELECT count(*)::int AS n FROM pg_catalog.pg_proc WHERE proowner = $1::regrole', [role])).rows[0].n;
      if (owned !== n) problems.push(`${role} owns ${owned} functions, not the ${n} of the migration`);
      if (membershipBefore.has(role)) {
        const m = await membership(role);
        if (m !== membershipBefore.get(role)) problems.push(`postgres membership in ${role} changed: before [${membershipBefore.get(role)}], after [${m}]`);
      }
    }
    problems.push(...await triggerProblems());
  } catch (e) {
    problems.push(`cleanup failed: ${e.message}`);
  }
  try { await removeStaff(db, createdStaff); } catch (e) { problems.push(`staff cleanup failed: ${e.message}`); }
  await db.end();
  assert.deepEqual(problems, [], 'cleanup (schema dropped, owner roles own only their migration functions, membership unchanged, all W1 triggers ENABLE ALWAYS)');
});

// The migration's temporary-access technique, per owner role: membership with
// SET and CREATE on the scratch schema, removed again in the same
// transaction (membership compared before and after).
const grantTemporaryAccess = (role) => `DO $temp$
  DECLARE v_me oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
                WHERE m.roleid = '${role}'::pg_catalog.regrole AND m.member = v_me AND m.grantor = v_me) THEN
      RAISE EXCEPTION 'A membership granted by % already exists; not modifying it.', current_user;
    END IF;
    IF pg_catalog.pg_has_role(current_user, '${role}', 'SET') THEN
      PERFORM pg_catalog.set_config('braunwork.ckfx_revoke_${role}', 'off', true);
    ELSE
      EXECUTE pg_catalog.format('GRANT %I TO %I WITH INHERIT FALSE, SET TRUE', '${role}', current_user);
      PERFORM pg_catalog.set_config('braunwork.ckfx_revoke_${role}', 'on', true);
    END IF;
    EXECUTE pg_catalog.format('GRANT CREATE ON SCHEMA ${CHECKER_SCHEMA} TO %I', '${role}');
  END $temp$`;
const endTemporaryAccess = (role) => `DO $temp_end$
  BEGIN
    EXECUTE pg_catalog.format('REVOKE CREATE ON SCHEMA ${CHECKER_SCHEMA} FROM %I', '${role}');
    IF pg_catalog.current_setting('braunwork.ckfx_revoke_${role}') = 'on' THEN
      EXECUTE pg_catalog.format('REVOKE %I FROM %I GRANTED BY %I', '${role}', current_user, current_user);
    END IF;
  END $temp_end$`;

test('setup: scratch schema with the checker fixtures; ownership moved with temporary access only', async () => {
  const real = new Map();
  for (const sig of SIX_CHANGE_FUNCTIONS) {
    const { rows } = await db.query('SELECT prosrc FROM pg_catalog.pg_proc WHERE oid = $1::regprocedure', [sig]);
    assert.equal(rows.length, 1, `${sig} exists`);
    assert.equal(rows[0].prosrc, extractFunctionBody(MIGRATION_SQL, sig), `${sig}: installed body equals the pinned migration`);
    real.set(sig, rows[0].prosrc);
  }
  await db.query('BEGIN');
  try {
    await db.query(`CREATE SCHEMA ${CHECKER_SCHEMA}`);
    await db.query(`REVOKE ALL ON SCHEMA ${CHECKER_SCHEMA} FROM PUBLIC`);
    await db.query(`GRANT USAGE ON SCHEMA ${CHECKER_SCHEMA} TO service_role`);
    for (const role of OWNER_ROLES) await db.query(grantTemporaryAccess(role));
    const created = [];
    for (const fx of Object.values(CHECKER_FIXTURES)) {
      await db.query(checkerFixtureCreateSql(fx, real.get(fx.base), functionArgs(MIGRATION_SQL, fx.base)));
      created.push([fixtureSignature(fx), OWNER_OF[fx.base]]);
    }
    await db.query(CK4_GUARDED.sql);
    created.push([`${CHECKER_SCHEMA}.${CK4_GUARDED.name}${CK4_ARGS}`, CK4_GUARDED.owner]);
    await db.query(CK4_UNGUARDED.sql);
    created.push([`${CHECKER_SCHEMA}.${CK4_UNGUARDED.name}${CK4_ARGS}`, null]); // stays with postgres
    for (const [sig, owner] of created) {
      await db.query(`REVOKE ALL ON FUNCTION ${sig} FROM PUBLIC`);
      await db.query(`GRANT EXECUTE ON FUNCTION ${sig} TO service_role`);
      if (owner) await db.query(`ALTER FUNCTION ${sig} OWNER TO ${owner}`);
    }
    for (const role of OWNER_ROLES) await db.query(endTemporaryAccess(role));
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  }
  schemaCreated = true;
  for (const role of OWNER_ROLES) {
    assert.equal(await membership(role), membershipBefore.get(role), `postgres membership in ${role} unchanged after the fixtures`);
  }
});

const ATTRS = `SELECT p.prosrc, l.lanname, p.prosecdef, p.provolatile, p.proisstrict, p.proleakproof, p.proparallel,
    p.proconfig, p.proargnames, p.proargmodes, p.proargtypes::text AS argtypes, p.prorettype::regtype::text AS rettype,
    pg_catalog.pg_get_userbyid(p.proowner) AS owner,
    (SELECT array_agg(e.x ORDER BY e.x) FROM (
       SELECT format('%s:%s', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END, a.privilege_type) AS x
         FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS a) AS e) AS acl
  FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_language AS l ON l.oid = p.prolang WHERE p.oid = $1::regprocedure`;

test('equivalence: each fixture equals its real function except for its cut (catalog checked); the CK-4 helpers as declared', async () => {
  for (const [id, fx] of Object.entries(CHECKER_FIXTURES)) {
    const real = (await db.query(ATTRS, [fx.base])).rows[0];
    assert.equal(real.owner, OWNER_OF[fx.base], `${id}: the real function's owner`);
    assert.ok(!real.acl.some((x) => x.startsWith('PUBLIC:')), `${id}: the real function grants nothing to PUBLIC`);
    const f = (await db.query(ATTRS, [fixtureSignature(fx)])).rows[0];
    assert.ok(f, `${id}: fixture exists`);
    assert.equal(f.prosrc, checkerFixtureBody(real.prosrc, fx), `${id}: body = real body with exactly its cut`);
    for (const k of ['lanname', 'prosecdef', 'provolatile', 'proisstrict', 'proleakproof', 'proparallel', 'proconfig',
      'proargnames', 'proargmodes', 'argtypes', 'rettype', 'owner']) {
      assert.deepEqual(f[k], real[k], `${id}: ${k} equals the real function`);
    }
    assert.deepEqual(f.acl, real.acl, `${id}: the same EXECUTE grants as the real function (owner and service_role)`);
  }
  for (const h of [CK4_GUARDED, CK4_UNGUARDED]) {
    const f = (await db.query(ATTRS, [`${CHECKER_SCHEMA}.${h.name}${CK4_ARGS}`])).rows[0];
    assert.ok(f, `${h.name} exists`);
    assert.equal(f.owner, h.owner, `${h.name}: owner`);
    assert.equal(f.prosecdef, true, `${h.name}: SECURITY DEFINER`);
    assert.deepEqual(f.proconfig, ['search_path=""'], `${h.name}: search_path = ''`);
    assert.deepEqual(f.acl, [`${h.owner}:EXECUTE`, 'service_role:EXECUTE'].sort(), `${h.name}: EXECUTE for its owner and service_role only`);
  }
  equivalent = true;
});

const requireEquivalence = (id) => assert.equal(equivalent, true, `${id}: the catalog equivalence check must pass first (otherwise this result is invalid)`);

const evidence = (t, id, err) => t.diagnostic(`evidence ${id}: SQLSTATE ${err.code}; ${err.message}; context: ${String(err.where ?? '').replace(/\s+/g, ' ').slice(0, 400)}`);

const assertChecker = (err, id) => assert.equal(err.message, CHECKER_MESSAGE,
  `${id}: BWAUD from the checker's per-function completeness check (line 1735), not from U0-U2`);

async function assertNothingRemains(id, countsBefore, requestId, revision) {
  assert.deepEqual(await countRows(db), countsBefore, `${id}: W1 row counts unchanged`);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM braunwork_private.website_requests WHERE request_id = $1', [requestId])).rows[0].n,
    0, `${id}: no registry row for its request ID`);
  assert.equal((await documentState(db, 'contact')).draft_revision, revision, `${id}: draft revision unchanged`);
}

const saveParams = async (doc, marker, requestId) => [actor, 'contact', doc.draft_revision,
  JSON.stringify(await changedContent(db, 'contact', marker)), [], requestId];

test('W-C-e (CK-2 merged): website_save_draft without P1 fails with BWAUD at the end of the registry INSERT', async (t) => {
  requireEquivalence('W-C-e');
  const fx = CHECKER_FIXTURES['W-C-e'];
  const doc = await documentState(db, 'contact');
  const countsBefore = await countRows(db);
  const requestId = newRequestId();
  const params = await saveParams(doc, 'wce', requestId);
  const err = await inRolledBackTransaction(c, () => expectCode(c.query(fixtureCallSql(fx), params), 'BWAUD', 'W-C-e'));
  assertChecker(err, 'W-C-e');
  evidence(t, 'W-C-e', err);
  assert.match(err.where ?? '', /INSERT INTO braunwork_private\.website_requests/, 'W-C-e: raised at the end of the registry INSERT (error context)');
  await assertNothingRemains('W-C-e', countsBefore, requestId, doc.draft_revision);
});

test('W-C-c: without the document UPDATE (P1, P2, P3, the version insert only, P5) the call fails with BWAUD; nothing remains', async (t) => {
  requireEquivalence('W-C-c');
  const fx = CHECKER_FIXTURES['W-C-c'];
  const doc = await documentState(db, 'contact');
  const countsBefore = await countRows(db);
  const requestId = newRequestId();
  const params = await saveParams(doc, 'wcc', requestId);
  const err = await inRolledBackTransaction(c, () => expectCode(c.query(fixtureCallSql(fx), params), 'BWAUD', 'W-C-c'));
  assertChecker(err, 'W-C-c');
  evidence(t, 'W-C-c', err);
  await assertNothingRemains('W-C-c', countsBefore, requestId, doc.draft_revision);
});

test('W-C-d (CK-3 merged): like W-C-c without P5, in BEGIN ... COMMIT: the call returns, the COMMIT fails with BWAUD; nothing remains', async (t) => {
  requireEquivalence('W-C-d');
  const fx = CHECKER_FIXTURES['W-C-d'];
  const doc = await documentState(db, 'contact');
  const countsBefore = await countRows(db);
  const requestId = newRequestId();
  const params = await saveParams(doc, 'wcd', requestId);
  let err;
  let ended = false;
  await c.query('BEGIN');
  try {
    const { rows } = await c.query(fixtureCallSql(fx), params);
    assert.equal(rows[0].result?.doc_key, 'contact', 'W-C-d: the call returned');
    err = await expectCode(c.query('COMMIT'), 'BWAUD', 'W-C-d COMMIT');
    ended = true; // the failed COMMIT ended (rolled back) the transaction
  } finally {
    if (!ended) await c.query('ROLLBACK').catch(() => {});
  }
  assertChecker(err, 'W-C-d');
  evidence(t, 'W-C-d', err);
  await assertNothingRemains('W-C-d', countsBefore, requestId, doc.draft_revision);
});

// CK-6 parameters per function (P3 and P4 are cut out, so only P0's input
// checks apply; the actor is an active admin, so U2 passes for all six).
const ck6Params = async (sig, doc, requestId) => {
  if (sig === SAVE) return saveParams(doc, 'ck6', requestId);
  if (sig === RESTORE) return [actor, 'contact', doc.draft_version_id, doc.draft_revision, requestId];
  if (sig === DISCARD || sig === PREVIEW) return [actor, 'contact', doc.draft_revision, requestId];
  if (sig === PUBLISH) return [actor, 'contact', `ck6${'A'.repeat(40)}`, requestId];
  if (sig === ACCESS) return [actor, target, true, requestId];
  throw new Error(`no CK-6 parameters for ${sig}`);
};

for (const [id, fx] of Object.entries(CHECKER_FIXTURES).filter(([k]) => k.startsWith('CK-6 '))) {
  test(`${id}: a registration only (P0, P1, P2, P5) fails with BWAUD`, async (t) => {
    requireEquivalence(id);
    const doc = await documentState(db, 'contact');
    const countsBefore = await countRows(db);
    const requestId = newRequestId();
    const params = await ck6Params(fx.base, doc, requestId);
    const err = await inRolledBackTransaction(c, () => expectCode(c.query(fixtureCallSql(fx), params), 'BWAUD', id));
    assertChecker(err, id);
    evidence(t, id, err);
    await assertNothingRemains(id, countsBefore, requestId, doc.draft_revision);
  });
}

const helperCall = (h) => `SELECT ${CHECKER_SCHEMA}.${h.name}($1::uuid, $2::text, $3::jsonb, $4::uuid)`;

test('CK-4: after a valid save, an extra version write in the same transaction ends with BWAUD at the end of that statement', async (t) => {
  requireEquivalence('CK-4');
  const doc = await documentState(db, 'contact');
  const countsBefore = await countRows(db);
  const extra = JSON.stringify(await changedContent(db, 'contact', 'ck4-extra'));

  // Evidence (not the pass condition): with every guard active, G2 refuses
  // the extra write before the checker could see it.
  const guardedRequest = newRequestId();
  const guardErr = await inRolledBackTransaction(c, async () => {
    const r = await w1.saveDraft(c, actor, 'contact', doc.draft_revision, await changedContent(db, 'contact', 'ck4-a'), [], guardedRequest);
    assert.equal(r.draft_revision, doc.draft_revision + 1, 'CK-4: the valid save succeeded');
    return expectCode(c.query(helperCall(CK4_GUARDED), [actor, 'contact', extra, guardedRequest]), '42501', 'CK-4 (guards active)');
  });
  assert.equal(guardErr.message, CK4_GUARD_MESSAGE, 'CK-4 evidence: G2 refused the extra write');
  evidence(t, 'CK-4 (guards active)', guardErr);
  await assertNothingRemains('CK-4 (guards active)', countsBefore, guardedRequest, doc.draft_revision);

  // The checker itself: the same extra write with G2 disabled inside the
  // doomed transaction (ROLLBACK re-enables it; checked right after).
  const requestId = newRequestId();
  let err;
  let failure;
  try {
    err = await inRolledBackTransaction(c, async () => {
      const r = await w1.saveDraft(c, actor, 'contact', doc.draft_revision, await changedContent(db, 'contact', 'ck4-b'), [], requestId);
      assert.equal(r.draft_revision, doc.draft_revision + 1, 'CK-4: the valid save succeeded');
      return expectCode(c.query(helperCall(CK4_UNGUARDED), [actor, 'contact', extra, requestId]), 'BWAUD', 'CK-4');
    });
  } catch (e) {
    failure = e;
  }
  assert.deepEqual(await triggerProblems(), [], 'CK-4: every W1 trigger is ENABLE ALWAYS again after the ROLLBACK');
  if (failure) throw failure;
  assertChecker(err, 'CK-4');
  evidence(t, 'CK-4', err);
  await assertNothingRemains('CK-4', countsBefore, requestId, doc.draft_revision);
});
