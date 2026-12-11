// Database-free tests of the Session 4 checker helpers
// (backend/test-db/w1/checkerFixtureSource.js) and of the test file's safety
// shape, against the pinned W1 migration file. Written 2026-12-11. No
// database, no child process, no socket: these only read files.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FIXTURE_SCHEMA, SAVE_DRAFT, SIX_CHANGE_FUNCTIONS, exceptionHandlerProblems, extractFunctionBody, stripSqlNoise,
} from '../../backend/test-db/w1/fixtureSource.js';
import {
  CHECKER_FIXTURES, CHECKER_MESSAGE, CHECKER_SCHEMA, CK4_ARGS, CK4_GUARDED, CK4_GUARD_MESSAGE, CK4_UNGUARDED, CUTS,
  OWNED_FUNCTION_COUNTS, OWNER_OF, OWNER_ROLES, P3_P4, W1_TRIGGERS, checkerFixtureBody, checkerFixtureCreateSql,
  fixtureCallSql, fixtureSignature, functionArgs,
} from '../../backend/test-db/w1/checkerFixtureSource.js';
import { MIGRATION } from './mg2.mjs';
import { PINNED_FILES, W1_FIXTURE_PLAN, pinProblems, planProblems } from './w1tests.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sqlBytes = fs.readFileSync(path.join(REPO, 'backend', 'sql', 'w1_website_cms.sql'));
const sql = sqlBytes.toString('utf8');
const TEST_FILE = fs.readFileSync(path.join(REPO, 'backend', 'test-db', 'w1', 'checkerFixtures.w1db.js'), 'utf8');
const shortName = (sig) => sig.slice(sig.indexOf('.') + 1, sig.indexOf('('));
const bodyOf = (createSql) => createSql.slice(createSql.indexOf('$fixture$') + 9, createSql.lastIndexOf('$fixture$'));

test('checker fixtures: the migration file read here is the pinned, reviewed one (LF line endings)', () => {
  assert.equal(crypto.createHash('sha256').update(sqlBytes).digest('hex'), MIGRATION.sha256);
  assert.ok(!sql.includes('\r'), 'the cuts match whole LF lines');
});

test('checker messages: the per-function BWAUD (line 1735) exists once; the U0-U2 message three times', () => {
  assert.equal(sql.split('\n')[1734], `    RAISE EXCEPTION '${CHECKER_MESSAGE}' USING ERRCODE = 'BWAUD';`);
  assert.equal(sql.split(`'${CHECKER_MESSAGE}'`).length - 1, 1);
  assert.equal(sql.split("'Website operation incomplete.' USING ERRCODE = 'BWAUD'").length - 1, 3);
  assert.equal(sql.split(`'${CK4_GUARD_MESSAGE}' USING ERRCODE = '42501'`).length - 1, 1, 'G2 id check message');
});

test('owners: OWNER_OF and the owned-function counts match the migration', () => {
  const owners = [...sql.matchAll(/^ALTER FUNCTION (.+?\))\s+OWNER TO (braunwork_website_\w+);$/gm)].map((m) => [m[1], m[2]]);
  assert.equal(owners.length, 11);
  assert.deepEqual(Object.keys(OWNER_OF).sort(), [...SIX_CHANGE_FUNCTIONS].sort());
  for (const sig of SIX_CHANGE_FUNCTIONS) assert.deepEqual(owners.filter(([s]) => s === sig).map(([, r]) => r), [OWNER_OF[sig]], sig);
  assert.deepEqual(Object.keys(OWNED_FUNCTION_COUNTS).sort(), [...OWNER_ROLES].sort());
  for (const role of OWNER_ROLES) assert.equal(owners.filter(([, r]) => r === role).length, OWNED_FUNCTION_COUNTS[role], role);
  for (const role of OWNER_ROLES) assert.equal(sql.split(`OWNER TO ${role};`).length - 1, OWNED_FUNCTION_COUNTS[role], `no other ownership change to ${role}`);
});

test('W-C-c, W-C-d, W-C-e: website_save_draft with exactly the designed cut', () => {
  const save = extractFunctionBody(sql, SAVE_DRAFT);
  const a = checkerFixtureBody(save, CHECKER_FIXTURES['W-C-c']);
  assert.equal(a, save.replace(`\n${CUTS.SAVE_DOCUMENT_UPDATE}`, '\n'));
  assert.ok(!a.includes('UPDATE braunwork_private.website_documents'), 'fixture A: no document update');
  assert.ok(a.includes(CUTS.P1) && a.includes(CUTS.P5), 'fixture A keeps P1 and P5');
  assert.ok(a.includes('INSERT INTO braunwork_private.website_document_versions'), 'fixture A keeps the version insert');
  assert.ok(a.includes('website_lock_actor'), 'fixture A keeps P3 (reads and locks only)');
  const b = checkerFixtureBody(save, CHECKER_FIXTURES['W-C-d']);
  assert.equal(b, a.replace(`\n${CUTS.P5}`, '\n'));
  assert.ok(b.includes(CUTS.P1) && !b.includes('IMMEDIATE'), 'fixture B: P1 kept, no P5');
  const cc = checkerFixtureBody(save, CHECKER_FIXTURES['W-C-e']);
  assert.equal(cc, save.replace(`\n${CUTS.P1}`, '\n'));
  assert.ok(!cc.includes('DEFERRED') && cc.includes(CUTS.P5) && cc.includes('UPDATE braunwork_private.website_documents'), 'fixture C: only P1 removed');
  for (const body of [a, b, cc]) assert.deepEqual(exceptionHandlerProblems(body), []);
  // P2 (the registration) comes before the first other W1 write in fixture C.
  assert.ok(cc.indexOf('INSERT INTO braunwork_private.website_requests') < cc.indexOf('INSERT INTO braunwork_private.website_document_versions'));
});

test('CK-6: each of the six functions keeps P0, P1, P2 and P5 only; the registration is its only write', () => {
  for (const sig of SIX_CHANGE_FUNCTIONS) {
    const fx = CHECKER_FIXTURES[`CK-6 ${shortName(sig)}`];
    assert.ok(fx, sig);
    assert.equal(fx.base, sig);
    assert.deepEqual(fx.cuts, [P3_P4]);
    const real = extractFunctionBody(sql, sig);
    const body = checkerFixtureBody(real, fx);
    const p3 = real.indexOf('\n  -- P3\n');
    const p5 = real.indexOf('\n  -- P5\n');
    assert.equal(body, real.slice(0, p3 + 1) + real.slice(p5 + 1), sig);
    assert.ok(!body.includes('-- P3') && !body.includes('-- P4'), sig);
    assert.ok(body.includes('\n  -- P0\n') && body.includes(CUTS.P1) && body.includes('\n  -- P2\n') && body.includes(CUTS.P5), sig);
    const writes = stripSqlNoise(body).match(/\b(INSERT|UPDATE|DELETE)\b/gi) ?? [];
    assert.deepEqual(writes.map((w) => w.toUpperCase()), ['INSERT'], `${sig}: only one write`);
    assert.match(body, /INSERT INTO braunwork_private\.website_requests/, sig);
    assert.deepEqual(exceptionHandlerProblems(body), [], sig);
  }
  assert.equal(Object.keys(CHECKER_FIXTURES).length, 9);
});

test('cuts fail closed: unknown cut, repeated or missing lines, P markers out of order', () => {
  const save = extractFunctionBody(sql, SAVE_DRAFT);
  assert.throws(() => checkerFixtureBody(save, { cuts: ['NOPE'] }));
  assert.throws(() => checkerFixtureBody(`\n${CUTS.P1}\n${CUTS.P1}`, { cuts: ['P1'] }));
  assert.throws(() => checkerFixtureBody('no such line', { cuts: ['P5'] }));
  assert.throws(() => checkerFixtureBody('\n  -- P5\n\n  -- P4\n\n  -- P3\n', { cuts: [P3_P4] }));
  assert.throws(() => checkerFixtureBody('\n  -- P3\n\n  -- P5\n', { cuts: [P3_P4] }), 'P4 missing');
  assert.throws(() => checkerFixtureBody(`${save}$fixture$`, { cuts: [] }));
  // A line cut only matches a whole line (indentation included).
  assert.throws(() => checkerFixtureBody(`\n ${CUTS.P1}`, { cuts: ['P1'] }));
});

test('CREATE statements: the real header in the scratch schema; the call SQL casts every parameter', () => {
  const names = new Set();
  for (const [id, fx] of Object.entries(CHECKER_FIXTURES)) {
    const name = fx.base.slice(0, fx.base.indexOf('('));
    const start = sql.indexOf(`CREATE FUNCTION ${name}(`);
    const header = sql.slice(start, sql.indexOf('AS $$', start));
    const create = checkerFixtureCreateSql(fx, extractFunctionBody(sql, fx.base), functionArgs(sql, fx.base));
    assert.equal(create.slice(0, create.indexOf('AS $fixture$')), header.replace(`CREATE FUNCTION ${name}(`, `CREATE FUNCTION ${CHECKER_SCHEMA}.${fx.name}(`), id);
    assert.equal(bodyOf(create), checkerFixtureBody(extractFunctionBody(sql, fx.base), fx), id);
    assert.equal(fixtureSignature(fx), `${CHECKER_SCHEMA}.${fx.name}${fx.base.slice(fx.base.indexOf('('))}`);
    const types = fx.base.slice(fx.base.indexOf('(') + 1, -1).split(', ');
    assert.equal(fixtureCallSql(fx), `SELECT ${CHECKER_SCHEMA}.${fx.name}(${types.map((t, i) => `$${i + 1}::${t}`).join(', ')}) AS result`);
    assert.ok(fx.name.length <= 63 && /^[a-z0-9_]+$/.test(fx.name), id);
    names.add(fx.name);
  }
  names.add(CK4_GUARDED.name);
  names.add(CK4_UNGUARDED.name);
  assert.equal(names.size, 11, 'every fixture name is unique');
  assert.notEqual(CHECKER_SCHEMA, FIXTURE_SCHEMA);
  assert.notEqual(CHECKER_SCHEMA, 'public');
  assert.ok(!CHECKER_SCHEMA.startsWith('braunwork'));
  assert.throws(() => functionArgs(sql, 'public.no_such_function(uuid)'));
  assert.throws(() => functionArgs(`${sql}\nCREATE FUNCTION public.website_publish(x int)`, 'public.website_publish(uuid, text, text, uuid)'));
});

test('CK-4 helpers: guarded = only the columns granted to the editor; unguarded = disables only G2, then inserts every column', () => {
  const grant = /GRANT INSERT \(([^)]*)\)\s+ON braunwork_private\.website_document_versions TO braunwork_website_editor;/.exec(sql);
  assert.ok(grant, 'the editor INSERT grant on versions');
  const granted = grant[1].split(',').map((s) => s.trim());
  const columnsOf = (helperSql) => /website_document_versions\n\s+\(([^)]*)\)/.exec(helperSql)[1].split(',').map((s) => s.trim());
  assert.deepEqual(columnsOf(CK4_GUARDED.sql), granted);
  const table = /CREATE TABLE braunwork_private\.website_document_versions \(\n([\s\S]*?)\n {2}CONSTRAINT/.exec(sql)[1];
  const allColumns = table.split('\n').map((l) => l.trim().split(/\s+/)[0]);
  assert.equal(allColumns.length, 13);
  assert.deepEqual([...columnsOf(CK4_UNGUARDED.sql)].sort(), [...allColumns].sort(), 'the unguarded insert sets every column, including those G2 would set');
  assert.equal(CK4_GUARDED.owner, 'braunwork_website_editor');
  assert.equal(CK4_UNGUARDED.owner, 'postgres');
  for (const h of [CK4_GUARDED, CK4_UNGUARDED]) {
    assert.ok(h.sql.startsWith(`CREATE FUNCTION ${CHECKER_SCHEMA}.${h.name}(`), h.name);
    assert.ok(h.sql.includes("RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''"), h.name);
    const code = stripSqlNoise(bodyOf(h.sql));
    assert.deepEqual(exceptionHandlerProblems(bodyOf(h.sql)), [], `${h.name}: no handler could swallow the result`);
    assert.ok(!/\b(COMMIT|ROLLBACK|SAVEPOINT|ENABLE|DROP|GRANT|REVOKE|SET|CREATE|EXECUTE|PERFORM)\b/i.test(code), `${h.name}: no transaction control or other DDL`);
    assert.equal((code.match(/\bINSERT\b/gi) ?? []).length, 1, `${h.name}: one insert`);
  }
  const unguarded = stripSqlNoise(bodyOf(CK4_UNGUARDED.sql));
  assert.equal((unguarded.match(/\bALTER\b/gi) ?? []).length, 1);
  assert.ok(bodyOf(CK4_UNGUARDED.sql).includes('\n  ALTER TABLE braunwork_private.website_document_versions DISABLE TRIGGER g2_website_versions_guard;\n'));
  assert.ok(unguarded.indexOf('ALTER') < unguarded.indexOf('INSERT'));
  assert.ok(!/\b(ALTER|DISABLE)\b/i.test(stripSqlNoise(bodyOf(CK4_GUARDED.sql))));
  assert.equal(CK4_ARGS, '(uuid, text, jsonb, uuid)');
});

test('W1_TRIGGERS: exactly the 22 ENABLE ALWAYS triggers of the migration', () => {
  const always = [...sql.matchAll(/^ALTER TABLE (\S+)\s+ENABLE ALWAYS TRIGGER (\w+);$/gm)].map((m) => [m[1], m[2]]);
  assert.equal(always.length, 22);
  assert.deepEqual(W1_TRIGGERS.map((t) => [...t]), always);
});

test('test file safety: every fixture call is in a rolled-back transaction; the only COMMITs are the setup and W-C-d', () => {
  assert.equal(TEST_FILE.split("c.query('COMMIT')").length - 1, 1, 'one COMMIT on the API session (W-C-d, expected to fail)');
  assert.equal(TEST_FILE.split("db.query('COMMIT')").length - 1, 1, 'one COMMIT on the admin session (setup)');
  assert.equal(TEST_FILE.split("c.query('BEGIN')").length - 1, 1, 'one explicit BEGIN (W-C-d); every other call uses inRolledBackTransaction');
  assert.equal(TEST_FILE.split('inRolledBackTransaction(c, ').length - 1, 5, 'W-C-e, W-C-c, CK-6 (loop) and the two CK-4 parts');
  assert.match(TEST_FILE, /assert\.deepEqual\(await triggerProblems\(\), \[\], 'CK-4: every W1 trigger is ENABLE ALWAYS again after the ROLLBACK'\);\n {2}if \(failure\) throw failure;/);
  assert.match(TEST_FILE, /if \(owned !== n\) problems\.push/);
  assert.match(TEST_FILE, /const requireEquivalence = /);
  for (const id of ['W-C-e', 'W-C-c', 'W-C-d', 'CK-4']) assert.ok(TEST_FILE.includes(`requireEquivalence('${id}')`), id);
  assert.ok(TEST_FILE.includes('requireEquivalence(id)'), 'CK-6');
  assert.ok(!/pending\.w1db|localdb/.test(TEST_FILE));
});

test('Session 4 plan (--w1-fixtures): harness gate, faultFixtures, checkerFixtures; every file pinned', () => {
  assert.deepEqual(W1_FIXTURE_PLAN.map((s) => s.id), ['harness', 'faultFixtures', 'checkerFixtures']);
  assert.equal(W1_FIXTURE_PLAN[2].file, 'backend/test-db/w1/checkerFixtures.w1db.js');
  assert.equal(W1_FIXTURE_PLAN[2].kind, 'test');
  assert.deepEqual(planProblems(W1_FIXTURE_PLAN), []);
  assert.deepEqual(pinProblems(REPO), []);
  for (const f of ['backend/test-db/w1/checkerFixtures.w1db.js', 'backend/test-db/w1/checkerFixtureSource.js']) {
    assert.match(PINNED_FILES[f], /^[0-9a-f]{64}$/, f);
  }
});
