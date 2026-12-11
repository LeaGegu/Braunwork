// Database-free tests of the D-3 helpers (backend/test-db/w1/fixtureSource.js)
// against the pinned W1 migration file (G3 round 2, 2026-12-10). No
// database, no child process, no socket: these only read files.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SIX_CHANGE_FUNCTIONS, FIXTURES, FIXTURE_SCHEMA, SAVE_DRAFT, SAVE_DRAFT_ARGS,
  extractFunctionBody, stripSqlNoise, exceptionHandlerProblems, fixtureBody, fixtureCreateSql,
} from '../../backend/test-db/w1/fixtureSource.js';
import { MIGRATION } from './mg2.mjs';
import { W1_FIXTURE_PLAN, PINNED_FILES, planProblems, pinProblems } from './w1tests.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SQL_FILE = path.join(REPO, 'backend', 'sql', 'w1_website_cms.sql');
const sqlBytes = fs.readFileSync(SQL_FILE);
const sql = sqlBytes.toString('utf8');

test('D-3: the migration file read here is the pinned, reviewed one', () => {
  assert.equal(crypto.createHash('sha256').update(sqlBytes).digest('hex'), MIGRATION.sha256);
});

test('W-T1-j (source side): the six change functions are created once and have no EXCEPTION handler', () => {
  assert.equal(SIX_CHANGE_FUNCTIONS.length, 6);
  for (const sig of SIX_CHANGE_FUNCTIONS) {
    const body = extractFunctionBody(sql, sig);
    assert.ok(body.length > 500, `${sig}: body extracted`);
    assert.match(body, /\bBEGIN\b/);
    assert.deepEqual(exceptionHandlerProblems(body), [], sig);
  }
});

test('W-T1-j: no function in the whole migration file has an EXCEPTION handler', () => {
  const names = [...sql.matchAll(/CREATE FUNCTION ([a-z_]+\.[a-z_]+)\(/g)].map((m) => m[1]);
  assert.equal(new Set(names).size, names.length, 'every function is created once');
  assert.ok(names.length >= 25, `${names.length} functions found`);
  for (const n of names) assert.deepEqual(exceptionHandlerProblems(extractFunctionBody(sql, `${n}(`)), [], n);
});

test('W-T1-j scanner: detects handlers and ignores comments, literals and dollar quotes', () => {
  const handler = 'BEGIN\n  PERFORM 1;\nEXCEPTION WHEN others THEN\n  NULL;\nEND;';
  assert.equal(exceptionHandlerProblems(handler).length, 1);
  assert.equal(exceptionHandlerProblems('BEGIN\n  exception when unique_violation then null;\nEND;').length, 1);
  assert.deepEqual(exceptionHandlerProblems("BEGIN\n  RAISE EXCEPTION 'x' USING ERRCODE = 'BW001';\nEND;"), []);
  assert.deepEqual(exceptionHandlerProblems('BEGIN\n  raise\n    exception \'x\';\nEND;'), []);
  assert.deepEqual(exceptionHandlerProblems('BEGIN\n  -- EXCEPTION WHEN others\n  /* EXCEPTION /* nested EXCEPTION */ */\n  PERFORM 1;\nEND;'), []);
  assert.deepEqual(exceptionHandlerProblems("BEGIN\n  PERFORM 'EXCEPTION WHEN it''s EXCEPTION';\nEND;"), []);
  assert.deepEqual(exceptionHandlerProblems("BEGIN\n  PERFORM E'a\\' EXCEPTION';\nEND;"), []);
  assert.deepEqual(exceptionHandlerProblems('BEGIN\n  PERFORM $q$ EXCEPTION WHEN $q$;\nEND;'), []);
  // A quoted identifier is not stripped: reported (conservative).
  assert.equal(exceptionHandlerProblems('BEGIN\n  PERFORM "exception";\nEND;').length, 1);
  // Unterminated noise fails closed (throws), never "no handler".
  assert.throws(() => exceptionHandlerProblems("BEGIN PERFORM 'x"));
  assert.throws(() => exceptionHandlerProblems('BEGIN /* x'));
  assert.throws(() => exceptionHandlerProblems('BEGIN $a$ x'));
});

test('stripSqlNoise keeps code and replaces noise with a space', () => {
  assert.equal(stripSqlNoise("a -- c\nb 'x' c $$y$$ d /* z */ e"), 'a  \nb   c   d   e');
});

test('extractFunctionBody refuses unknown or repeated functions', () => {
  assert.throws(() => extractFunctionBody(sql, 'public.no_such_function(uuid)'));
  const twice = 'CREATE FUNCTION a.b(x int)\nAS $$ BEGIN END; $$;\nCREATE FUNCTION a.b(y int)\nAS $$ BEGIN END; $$;';
  assert.throws(() => extractFunctionBody(twice, 'a.b(int)'));
  assert.equal(extractFunctionBody('CREATE FUNCTION a.b(x int)\nRETURNS int AS $f$ BEGIN RETURN 1; END; $f$;', 'a.b(int)'), ' BEGIN RETURN 1; END; ');
  assert.throws(() => extractFunctionBody('CREATE FUNCTION a.b(x int)\nAS $f$ BEGIN', 'a.b(int)'));
});

test('W-T1-i fixtures: exactly one line added after the only P0 marker; the control is unchanged', () => {
  const real = extractFunctionBody(sql, SAVE_DRAFT);
  assert.equal(real.split('\n  -- P0\n').length, 2, 'save_draft has exactly one P0 line');
  assert.equal(fixtureBody(real, FIXTURES['W-T1-i-0'].step), real);
  for (const id of ['W-T1-i-1', 'W-T1-i-2']) {
    const f = fixtureBody(real, FIXTURES[id].step);
    assert.equal(f.length, real.length + FIXTURES[id].step.length + 1, id);
    assert.equal(f.replace(`${FIXTURES[id].step}\n`, ''), real, id);
    assert.ok(f.includes(`\n  -- P0\n${FIXTURES[id].step}\n`), id);
    assert.deepEqual(exceptionHandlerProblems(f), [], id);
  }
  assert.match(FIXTURES['W-T1-i-1'].step, /pg_current_xact_id\(\)/);
  assert.match(FIXTURES['W-T1-i-2'].step, new RegExp(`INSERT INTO ${FIXTURE_SCHEMA}\\.throwaway`));
  assert.throws(() => fixtureBody('no marker', null));
  assert.throws(() => fixtureBody('\n  -- P0\n\n  -- P0\n', null));
  assert.throws(() => fixtureBody(real, 'two\nlines'));
  assert.throws(() => fixtureBody(real, 'x $fixture$ y'));
});

test('W-T1-i fixtures: the CREATE statement copies the real header into the scratch schema', () => {
  const real = extractFunctionBody(sql, SAVE_DRAFT);
  const header = sql.slice(sql.indexOf('CREATE FUNCTION public.website_save_draft('), sql.indexOf('AS $$', sql.indexOf('CREATE FUNCTION public.website_save_draft(')));
  assert.ok(header.includes(SAVE_DRAFT_ARGS), 'argument list identical to the migration');
  assert.ok(header.includes("RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''"));
  const names = new Set();
  for (const [id, fx] of Object.entries(FIXTURES)) {
    const create = fixtureCreateSql(real, fx);
    assert.ok(create.startsWith(`CREATE FUNCTION ${FIXTURE_SCHEMA}.${fx.name}(\n  ${SAVE_DRAFT_ARGS})\n`), id);
    assert.ok(create.includes("RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''\nAS $fixture$"), id);
    assert.ok(create.endsWith(`$fixture$${fixtureBody(real, fx.step)}$fixture$`), id);
    assert.ok(!/\bpublic\.website_save_draft_/.test(create), id);
    names.add(fx.name);
  }
  assert.equal(names.size, 3);
  assert.notEqual(FIXTURE_SCHEMA, 'public');
  assert.ok(!FIXTURE_SCHEMA.startsWith('braunwork'));
});

test('Session 4 plan (--w1-fixtures): harness gate, faultFixtures, then checkerFixtures (2026-12-11); every file pinned', () => {
  assert.deepEqual(W1_FIXTURE_PLAN.map((s) => s.id), ['harness', 'faultFixtures', 'checkerFixtures']);
  assert.deepEqual(planProblems(W1_FIXTURE_PLAN), []);
  assert.deepEqual(pinProblems(REPO), []);
  for (const f of ['backend/test-db/w1/faultFixtures.w1db.js', 'backend/test-db/w1/fixtureSource.js', 'backend/test-db/w1/helpers.js']) {
    assert.match(PINNED_FILES[f], /^[0-9a-f]{64}$/, f);
  }
});

test('Session 4 cleanup constant: the migration makes braunwork_website_editor the owner of exactly 8 functions, and nothing else', () => {
  const owners = [...sql.matchAll(/^ALTER FUNCTION (\S+)\(.*\)\s+OWNER TO braunwork_website_editor;$/gm)].map((m) => m[1]);
  assert.equal(owners.length, 8);
  assert.equal(new Set(owners).size, 8);
  assert.ok(owners.includes('public.website_save_draft'));
  assert.equal((sql.match(/OWNER TO braunwork_website_editor/g) ?? []).length, 8, 'no other ownership change to the editor role');
  const ff = fs.readFileSync(path.join(REPO, 'backend', 'test-db', 'w1', 'faultFixtures.w1db.js'), 'utf8');
  assert.match(ff, /if \(left\.editor_functions !== 8\)/);
});

test('Session 4 completion: runW1Tests and run.mjs have nothing specific to the Session 3 plan', () => {
  const w = fs.readFileSync(new URL('./w1tests.mjs', import.meta.url), 'utf8');
  const start = w.indexOf('export async function runW1Tests(ctx)');
  const body = w.slice(start, w.indexOf('result.completed = true;', start));
  assert.ok(body.length > 1000);
  assert.match(body, /const plan = ctx\.plan \?\? W1_TEST_PLAN;/);
  assert.match(body, /if \(!Object\.values\(W1_PLANS\)\.includes\(plan\)\)/);
  // Only generic kind checks (gate/stack); no step id, plan length or test count.
  assert.ok(!/W1_TEST_PLAN\.length|\.id === '|'catalog'|'inventory'|'probes'|expectedTests|EXPECTED_/.test(body), 'no Session 3 step ids or counts');
  assert.match(body, /for \(const step of plan\)/);
  const run = fs.readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
  assert.match(run, /const W1_PLAN = W1_FIXTURES \? W1_FIXTURE_PLAN : W1_PUBLISH \? W1_PUBLISH_PLAN : W1_TEST_PLAN;/);
  assert.match(run, /report\.w1Tests\?\.completed === true && report\.mg2\?\.localDatabaseClean === true\s+&& report\.rebuild\?\.verified === true/);
});
