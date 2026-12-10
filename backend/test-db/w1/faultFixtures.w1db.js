// W1 local database tests for D-3 (approved 2026-12-10): W-T1-j and the two
// W-T1-i fault fixtures W-T1-i-1 and W-T1-i-2, plus the known-good control
// W-T1-i-0 (an added control outside the 187-ID register). Written
// 2026-12-10 without any database. NOT YET RUN. Runs only in the Session 4
// plan (run.mjs --online --w1-fixtures, W1_FIXTURE_PLAN in
// tools/offline-db-session/w1tests.mjs), never in the --w1-tests plan.
//
// Destructive: creates a scratch schema with three fixture copies of
// website_save_draft (owned by braunwork_website_editor, as the real one)
// and a throwaway table, commits one successful control save, and drops the
// schema again. The session then applies the reviewed W1 rollback and the
// verified rebuild (D-5). If the cleanup fails, the W1 rollback cannot drop
// the editor role (it would still own the fixtures): the session ends VOID
// with the REBUILD-REQUIRED marker (fail closed).
//
// Pass conditions:
//   W-T1-j    each of the six change functions' prosrc equals its body in
//             the pinned migration file, and contains no EXCEPTION keyword
//             other than RAISE EXCEPTION (comments, literals and dollar
//             quotes ignored).
//   equivalence (before any call) each fixture's prosrc equals the real
//             body with exactly the one line inserted after "-- P0" (none
//             for W-T1-i-0); language, SECURITY DEFINER, volatility,
//             strict, leakproof, parallel, proconfig, argument names, types
//             and modes, result type, owner and EXECUTE grants equal the
//             real function's (no PUBLIC grant).
//   W-T1-i-0  succeeds through the authenticator -> service_role path with
//             the result keys of the real function and one registry row
//             (function_name website_save_draft). Otherwise every W-T1-i
//             result of the run is invalid.
//   W-T1-i-1 / W-T1-i-2  SQLSTATE exactly BWTXN; afterwards no registry row
//             with that request ID, W1 row counts and the document's draft
//             revision unchanged, the throwaway table empty.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  admin, api, changedContent, countRows, createStaff, documentState, expectCode, newRequestId, removeStaff, requireW1,
} from './helpers.js';
import {
  FIXTURES, FIXTURE_SCHEMA, SAVE_DRAFT, SIX_CHANGE_FUNCTIONS, exceptionHandlerProblems, extractFunctionBody, fixtureBody, fixtureCreateSql,
} from './fixtureSource.js';

const MIGRATION_SQL = fs.readFileSync(new URL('../../sql/w1_website_cms.sql', import.meta.url), 'utf8');
const EDITOR = 'braunwork_website_editor';

let db; let c;
let actor;
let membershipBefore;
let fixturesCreated = false;
const createdStaff = [];

const membership = async () => (await db.query(`
  SELECT COALESCE(string_agg(format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option), ',' ORDER BY m.grantor), '') AS m
    FROM pg_catalog.pg_auth_members AS m
   WHERE m.roleid = $1::regrole AND m.member = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user)`, [EDITOR])).rows[0].m;

const fixtureSignature = (name) => `${FIXTURE_SCHEMA}.${name}(uuid, text, integer, jsonb, text[], uuid)`;

before(async () => {
  db = await admin();
  await requireW1(db);
  const pre = (await db.query(`SELECT to_regnamespace($1) IS NULL AS absent,
    has_database_privilege(current_user, current_database(), 'CREATE') AS can_create`, [FIXTURE_SCHEMA])).rows[0];
  assert.equal(pre.absent, true, `schema ${FIXTURE_SCHEMA} must not exist before the fixtures`);
  assert.equal(pre.can_create, true, 'postgres must be allowed to create a schema in this database');
  membershipBefore = await membership();
  actor = await createStaff(db, { role: 'admin', name: 'W1 Fixture Admin' });
  createdStaff.push(actor);
  c = await api();
});

after(async () => {
  await c?.end();
  if (!db) return;
  const problems = [];
  try {
    if (fixturesCreated || (await db.query('SELECT to_regnamespace($1) IS NOT NULL AS x', [FIXTURE_SCHEMA])).rows[0].x) {
      // The schema owner (postgres) may drop the schema with everything in
      // it, including the functions owned by the editor role.
      await db.query(`DROP SCHEMA ${FIXTURE_SCHEMA} CASCADE`);
    }
    const left = (await db.query(`SELECT
      to_regnamespace($1) IS NOT NULL AS schema_left,
      (SELECT count(*)::int FROM pg_catalog.pg_proc WHERE proowner = $2::regrole) AS editor_functions`, [FIXTURE_SCHEMA, EDITOR])).rows[0];
    if (left.schema_left) problems.push('fixture schema still exists');
    if (left.editor_functions !== 8) problems.push(`the editor role owns ${left.editor_functions} functions, not the 8 of the migration`);
    const m = await membership();
    if (m !== membershipBefore) problems.push(`postgres membership in ${EDITOR} changed: before [${membershipBefore}], after [${m}]`);
  } catch (e) {
    problems.push(`cleanup failed: ${e.message}`);
  }
  try { await removeStaff(db, createdStaff); } catch (e) { problems.push(`staff cleanup failed: ${e.message}`); }
  await db.end();
  assert.deepEqual(problems, [], 'fixture cleanup (schema dropped, nothing left owned by the editor role, membership unchanged)');
});

test('W-T1-j: the six change functions equal the pinned migration and have no EXCEPTION handler', async () => {
  for (const sig of SIX_CHANGE_FUNCTIONS) {
    const { rows } = await db.query('SELECT prosrc FROM pg_catalog.pg_proc WHERE oid = $1::regprocedure', [sig]);
    assert.equal(rows.length, 1, `${sig} exists`);
    assert.equal(rows[0].prosrc, extractFunctionBody(MIGRATION_SQL, sig), `${sig}: body equals the pinned migration file`);
    assert.deepEqual(exceptionHandlerProblems(rows[0].prosrc), [], `${sig}: no EXCEPTION handler`);
  }
});

test('W-T1-i setup: scratch schema, throwaway table and fixtures created; ownership moved with temporary access only', async () => {
  const realBody = (await db.query('SELECT prosrc FROM pg_catalog.pg_proc WHERE oid = $1::regprocedure', [SAVE_DRAFT])).rows[0].prosrc;
  // 1. The throwaway table, in its own committed transaction (R8.3 §1.3).
  await db.query('BEGIN');
  await db.query(`CREATE SCHEMA ${FIXTURE_SCHEMA}`);
  fixturesCreated = true;
  await db.query(`REVOKE ALL ON SCHEMA ${FIXTURE_SCHEMA} FROM PUBLIC`);
  await db.query(`CREATE TABLE ${FIXTURE_SCHEMA}.throwaway (note text NOT NULL)`);
  await db.query(`REVOKE ALL ON ${FIXTURE_SCHEMA}.throwaway FROM PUBLIC`);
  await db.query(`GRANT USAGE ON SCHEMA ${FIXTURE_SCHEMA} TO ${EDITOR}, service_role`);
  await db.query(`GRANT INSERT, SELECT ON ${FIXTURE_SCHEMA}.throwaway TO ${EDITOR}`);
  await db.query('COMMIT');
  // 2. The fixtures, created as postgres and moved to the editor role with the
  // migration's temporary-access technique (membership with SET and CREATE
  // on the schema, removed again in the same transaction; membership checked
  // before and after).
  await db.query('BEGIN');
  try {
    await db.query(`DO $temp$
      DECLARE v_me oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
                    WHERE m.roleid = '${EDITOR}'::pg_catalog.regrole AND m.member = v_me AND m.grantor = v_me) THEN
          RAISE EXCEPTION 'A membership granted by % already exists; not modifying it.', current_user;
        END IF;
        IF pg_catalog.pg_has_role(current_user, '${EDITOR}', 'SET') THEN
          PERFORM pg_catalog.set_config('braunwork.fx_revoke_member', 'off', true);
        ELSE
          EXECUTE pg_catalog.format('GRANT %I TO %I WITH INHERIT FALSE, SET TRUE', '${EDITOR}', current_user);
          PERFORM pg_catalog.set_config('braunwork.fx_revoke_member', 'on', true);
        END IF;
        EXECUTE pg_catalog.format('GRANT CREATE ON SCHEMA ${FIXTURE_SCHEMA} TO %I', '${EDITOR}');
      END $temp$`);
    for (const fx of Object.values(FIXTURES)) {
      await db.query(fixtureCreateSql(realBody, fx));
      await db.query(`REVOKE ALL ON FUNCTION ${fixtureSignature(fx.name)} FROM PUBLIC`);
      await db.query(`GRANT EXECUTE ON FUNCTION ${fixtureSignature(fx.name)} TO service_role`);
      await db.query(`ALTER FUNCTION ${fixtureSignature(fx.name)} OWNER TO ${EDITOR}`);
    }
    await db.query(`DO $temp_end$
      BEGIN
        EXECUTE pg_catalog.format('REVOKE CREATE ON SCHEMA ${FIXTURE_SCHEMA} FROM %I', '${EDITOR}');
        IF pg_catalog.current_setting('braunwork.fx_revoke_member') = 'on' THEN
          EXECUTE pg_catalog.format('REVOKE %I FROM %I GRANTED BY %I', '${EDITOR}', current_user, current_user);
        END IF;
      END $temp_end$`);
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  }
  assert.equal(await membership(), membershipBefore, 'postgres membership in the editor role unchanged after the fixtures');
});

test('W-T1-i equivalence: each fixture equals website_save_draft except for its one P0 line (catalog checked)', async () => {
  const attrs = `SELECT p.prosrc, l.lanname, p.prosecdef, p.provolatile, p.proisstrict, p.proleakproof, p.proparallel,
      p.proconfig, p.proargnames, p.proargmodes, p.proargtypes::text AS argtypes, p.prorettype::regtype::text AS rettype,
      pg_catalog.pg_get_userbyid(p.proowner) AS owner,
      (SELECT array_agg(e.x ORDER BY e.x) FROM (
         SELECT format('%s:%s', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END, a.privilege_type) AS x
           FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS a) AS e) AS acl
    FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_language AS l ON l.oid = p.prolang WHERE p.oid = $1::regprocedure`;
  const real = (await db.query(attrs, [SAVE_DRAFT])).rows[0];
  assert.equal(real.owner, EDITOR);
  assert.ok(!real.acl.some((x) => x.startsWith('PUBLIC:')), 'the real function grants nothing to PUBLIC');
  for (const [id, fx] of Object.entries(FIXTURES)) {
    const f = (await db.query(attrs, [fixtureSignature(fx.name)])).rows[0];
    assert.ok(f, `${id}: fixture exists`);
    assert.equal(f.prosrc, fixtureBody(real.prosrc, fx.step), `${id}: body = real body + exactly its one P0 line`);
    for (const k of ['lanname', 'prosecdef', 'provolatile', 'proisstrict', 'proleakproof', 'proparallel', 'proconfig',
      'proargnames', 'proargmodes', 'argtypes', 'rettype', 'owner']) {
      assert.deepEqual(f[k], real[k], `${id}: ${k} equals the real function`);
    }
    assert.deepEqual(f.acl, real.acl, `${id}: the same EXECUTE grants as the real function (owner and service_role)`);
  }
});

const callFixture = (name, docKey, revision, content, requestId) => c.query(
  `SELECT ${FIXTURE_SCHEMA}.${name}($1, $2, $3, $4::jsonb, $5::text[], $6) AS result`,
  [actor, docKey, revision, JSON.stringify(content), [], requestId]);

const results = {};

test('W-T1-i-0 (control): the unchanged copy succeeds through the authenticator -> service_role path', async () => {
  const doc = await documentState(db, 'contact');
  const content = await changedContent(db, 'contact', 'fx-i0');
  const requestId = newRequestId();
  const { rows } = await callFixture(FIXTURES['W-T1-i-0'].name, 'contact', doc.draft_revision, content, requestId);
  const r = rows[0].result;
  assert.deepEqual(Object.keys(r).sort(), ['doc_key', 'draft_revision', 'unconfirmed_fields', 'version_id']);
  assert.equal(r.draft_revision, doc.draft_revision + 1);
  const reg = (await db.query('SELECT function_name FROM braunwork_private.website_requests WHERE request_id = $1', [requestId])).rows;
  assert.deepEqual(reg, [{ function_name: 'website_save_draft' }]);
  results['W-T1-i-0'] = true;
});

for (const id of ['W-T1-i-1', 'W-T1-i-2']) {
  test(`${id}: the fixture with one extra first step in P0 ends with exactly BWTXN and leaves nothing behind`, async () => {
    assert.equal(results['W-T1-i-0'], true, 'the known-good control W-T1-i-0 must pass first (otherwise this result is invalid)');
    const doc = await documentState(db, 'contact');
    const before = await countRows(db);
    const content = await changedContent(db, 'contact', id.slice(-3));
    const requestId = newRequestId();
    await expectCode(callFixture(FIXTURES[id].name, 'contact', doc.draft_revision, content, requestId), 'BWTXN', id);
    assert.deepEqual(await countRows(db), before, `${id}: W1 row counts unchanged`);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM braunwork_private.website_requests WHERE request_id = $1', [requestId])).rows[0].n, 0);
    assert.equal((await documentState(db, 'contact')).draft_revision, doc.draft_revision, `${id}: draft revision unchanged`);
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${FIXTURE_SCHEMA}.throwaway`)).rows[0].n, 0, `${id}: throwaway table empty`);
  });
}
