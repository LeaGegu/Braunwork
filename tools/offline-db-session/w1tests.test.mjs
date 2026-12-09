// Database-free unit tests for w1tests.mjs (and the mg2.mjs exports it uses).
// Run: node --test tools/offline-db-session/w1tests.test.mjs
// Nothing here starts Docker or Supabase, connects to a database or runs SQL:
// the step runner and the read-only query function are replaced by fakes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MIGRATION, ROLLBACK, StepError } from './mg2.mjs';
import {
  PINNED_FILES, SQL_PINS, W1_TEST_PLAN, cleanChildEnv, evaluateStep, parseTapSummary, pinProblems,
  planProblems, prepareW1Tests, runStepProcess, runW1Tests, sessionArgProblems, stepArgs,
} from './w1tests.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const UUID = '12345678-1234-4123-8123-123456789abc';

test('arguments: the allowed combinations pass', () => {
  for (const args of [
    ['--online'], ['--offline'], ['--online', '--mg2'], ['--offline', '--mg2'], ['--online', '--w1-tests'],
    ['--online', '--w1-tests', 'C:/out/x'], ['--check-protection'], ['--check-protection', 'C:/out/x'],
    ['--watchdog', '--online', `--run-id=${UUID}`, 'C:/out/x'], ['--watchdog', '--offline', `--run-id=${UUID}`, 'C:/out/x'],
  ]) {
    assert.deepEqual(sessionArgProblems(args), [], args.join(' '));
  }
});

test('arguments: unknown, repeated, unsafe and ambiguous combinations are refused', () => {
  const refused = [
    [[], /exactly one protection mode/],
    [['--online', '--offline'], /exactly one protection mode/],
    [['--online', '--w1-test'], /unknown argument --w1-test/],
    [['--online', '--W1-tests'], /unknown argument/],
    [['--online', '--mg2', '--w1-tests'], /separate sessions/],
    [['--offline', '--w1-tests'], /online only/],
    [['--online', '--online'], /more than once/],
    [['--online', '--w1-tests', '--w1-tests'], /more than once/],
    [['--online', 'a', 'b'], /at most one output folder/],
    [['--online', `--run-id=${UUID}`], /only used by the internal watchdog/],
    [['--online', '--run-id=x'], /unknown argument/],
    [['--check-protection', '--online'], /read-only and takes no other flags/],
    [['--check-protection', '--w1-tests'], /read-only and takes no other flags/],
    [['--watchdog', '--online', 'C:/out/x'], /internal/],
    [['--watchdog', '--online', '--w1-tests', `--run-id=${UUID}`, 'C:/out/x'], /internal/],
    [['--watchdog', '--online', '--offline', `--run-id=${UUID}`, 'C:/out/x'], /internal/],
    [['--online', '--test-db'], /unknown argument --test-db/],
    [['--online', '--db-reset'], /unknown argument --db-reset/],
  ];
  for (const [args, re] of refused) {
    const p = sessionArgProblems(args);
    assert.ok(p.some((x) => re.test(x)), `${args.join(' ')} -> ${JSON.stringify(p)}`);
  }
});

test('plan: the allowlist is valid, explicit, harness first, and never includes pending or Migration A tests', () => {
  assert.deepEqual(planProblems(), []);
  assert.deepEqual(W1_TEST_PLAN.map((s) => s.id),
    ['harness', 'inventory', 'probes', 'catalog', 'content', 'transactions', 'operations', 'staffAndGuards', 'concurrency', 'paging']);
  for (const s of W1_TEST_PLAN) {
    assert.ok(!/[*?[\]{}]/.test(s.file), `${s.id}: no glob characters`);
    assert.ok(!/pending|localdb/.test(s.file), `${s.id}: ${s.file}`);
    assert.ok(Object.isFrozen(s), `${s.id} is frozen`);
  }
  assert.ok(Object.isFrozen(W1_TEST_PLAN) && Object.isFrozen(PINNED_FILES));
});

test('plan: forbidden or malformed plans are refused', () => {
  const base = W1_TEST_PLAN;
  const pins = { ...PINNED_FILES };
  const cases = [
    [[...base, { id: 'pending', kind: 'test', file: 'backend/test-db/w1/pending.w1db.js', timeoutMs: 1000 }], /never allowed/],
    [[...base, { id: 'migA', kind: 'test', file: 'backend/test-db/confirmationDelivery.localdb.js', timeoutMs: 1000 }], /never allowed|inside backend\/test-db\/w1/],
    [[...base, { id: 'glob', kind: 'test', file: 'backend/test-db/w1/*.w1db.js', timeoutMs: 1000 }], /fixed path/],
    [[...base, { id: 'up', kind: 'test', file: 'backend/test-db/w1/../x.w1db.js', timeoutMs: 1000 }], /fixed path/],
    [[...base, { id: 'unpinned', kind: 'test', file: 'backend/test-db/w1/extra.w1db.js', timeoutMs: 1000 }], /not pinned/],
    [[...base, { ...base[3], id: 'catalog' }], /not unique/],
    [base.slice(1), /first and only gate/],
    [[...base, { id: 'slow', kind: 'test', file: base[3].file, timeoutMs: 31 * 60 * 1000 }], /timeout out of range/],
  ];
  for (const [plan, re] of cases) {
    const p = planProblems(plan, pins);
    assert.ok(p.some((x) => re.test(x)), JSON.stringify(p));
  }
});

test('pins: every pinned file matches the working tree (the reviewed versions)', () => {
  assert.deepEqual(pinProblems(REPO), []);
  assert.deepEqual(prepareW1Tests(REPO), { steps: W1_TEST_PLAN.map((s) => s.id), pinnedFiles: Object.keys(PINNED_FILES).length });
});

test('pins: a changed or missing file is detected, and prepare throws a StepError', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w1pins-'));
  try {
    for (const rel of Object.keys(PINNED_FILES)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.copyFileSync(path.join(REPO, rel), path.join(dir, rel));
    }
    assert.deepEqual(pinProblems(dir), []);
    // A Git checkout with core.autocrlf=true (CRLF line endings) is not a change.
    const paging = path.join(dir, 'backend/test-db/w1/paging.w1db.js');
    fs.writeFileSync(paging, fs.readFileSync(paging, 'utf8').replace(/\n/g, '\r\n'));
    assert.deepEqual(pinProblems(dir), []);
    // A one-character content change is.
    fs.writeFileSync(paging, fs.readFileSync(paging, 'utf8').replace('limit 20', 'limit 21'));
    assert.ok(pinProblems(dir).some((x) => x.startsWith('backend/test-db/w1/paging.w1db.js: SHA-256')));
    fs.copyFileSync(path.join(REPO, 'backend/test-db/w1/paging.w1db.js'), paging);
    fs.appendFileSync(path.join(dir, 'backend/test-db/w1/catalog.w1db.js'), '\n// changed\n');
    fs.rmSync(path.join(dir, 'backend/test-db/w1/helpers.js'));
    const p = pinProblems(dir);
    assert.ok(p.some((x) => x.startsWith('backend/test-db/w1/catalog.w1db.js: SHA-256')));
    assert.ok(p.includes('backend/test-db/w1/helpers.js: missing'));
    assert.throws(() => prepareW1Tests(dir), StepError);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SQL pins are the mg2.mjs exports (reused, not copied) and cannot be changed', () => {
  assert.equal(SQL_PINS.migration, MIGRATION);
  assert.equal(SQL_PINS.rollback, ROLLBACK);
  assert.ok(Object.isFrozen(MIGRATION) && Object.isFrozen(ROLLBACK));
  assert.match(MIGRATION.sha256, /^114ea0a9/);
  assert.equal(MIGRATION.commitLine, 2815);
  assert.match(ROLLBACK.sha256, /^7166d932/);
  const src = fs.readFileSync(path.join(REPO, 'tools/offline-db-session/w1tests.mjs'), 'utf8');
  assert.ok(!src.includes(MIGRATION.sha256) && !src.includes(ROLLBACK.sha256), 'w1tests.mjs does not copy the SQL hashes');
});

test('child environment: only the allowlisted variables plus the run tag', () => {
  const env = cleanChildEnv({
    Path: 'C:\\x', SystemRoot: 'C:\\Windows', TEMP: 'C:\\t', TEST_DB_URL: 'postgresql://remote', TEST_DB_AUTHENTICATOR_URL: 'x',
    DATABASE_URL: 'x', PGHOST: 'remote', PGPASSWORD: 'x', SUPABASE_SERVICE_ROLE_KEY: 'secret', SUPABASE_URL: 'x',
    NODE_OPTIONS: '--require evil.js', WEBSITE_CMS_ENABLED: 'true', GOOGLE_CLIENT_SECRET: 'x',
  }, 'abcdef12');
  assert.deepEqual(env, { Path: 'C:\\x', SystemRoot: 'C:\\Windows', TEMP: 'C:\\t', W1_TEST_RUN: 'abcdef12' });
  assert.throws(() => cleanChildEnv({}, 'not-a-tag'), StepError);
});

test('step arguments: explicit absolute files, TAP reporter, no globs', () => {
  const dir = path.join(REPO, 'tools/offline-db-session/.out/x/w1tests');
  const test1 = stepArgs(W1_TEST_PLAN.find((s) => s.id === 'catalog'), REPO, dir);
  assert.deepEqual(test1, ['--test', '--test-concurrency=1', '--test-reporter=tap', path.join(REPO, 'backend/test-db/w1/catalog.w1db.js')]);
  const probes = stepArgs(W1_TEST_PLAN.find((s) => s.id === 'probes'), REPO, dir);
  assert.deepEqual(probes, [path.join(REPO, 'backend/test-db/w1/scripts/probes.mjs'), path.join(dir, 'inventory.json'), path.join(dir, 'probes.json')]);
});

test('results: TAP summary parsing and pass rules', () => {
  const tap = (n, pass, fail, extra = '') => `TAP version 13\nok 1 - x\n1..${n}\n# tests ${n}\r\n# suites 0\n# pass ${pass}\n# fail ${fail}\n# cancelled 0\n# skipped 0\n# todo 0\n${extra}`;
  assert.deepEqual(parseTapSummary(tap(3, 3, 0)), { tests: 3, suites: 0, pass: 3, fail: 0, cancelled: 0, skipped: 0, todo: 0 });
  const catalog = W1_TEST_PLAN.find((s) => s.id === 'catalog');
  assert.equal(evaluateStep(catalog, { exit: 0, stdout: tap(3, 3, 0) }).ok, true);
  assert.equal(evaluateStep(catalog, { exit: 1, stdout: tap(3, 2, 1) }).ok, false);
  assert.equal(evaluateStep(catalog, { exit: 0, stdout: tap(0, 0, 0) }).ok, false, 'no tests is not a pass');
  assert.equal(evaluateStep(catalog, { exit: 0, stdout: tap(3, 3, 0).replace('# todo 0', '# todo 1') }).ok, false, 'a TODO is not a pass');
  assert.equal(evaluateStep(catalog, { exit: 0, stdout: 'no summary' }).ok, false);
  assert.equal(evaluateStep(catalog, { exit: 0, stdout: tap(3, 3, 0), timedOut: true }).ok, false);
  const harness = W1_TEST_PLAN[0];
  assert.equal(evaluateStep(harness, { exit: 0, stdout: 'PASS WM-0: x\nHARNESS: PASS\n' }).ok, true);
  assert.equal(evaluateStep(harness, { exit: 1, stdout: 'HARNESS: FAIL - do not start the W1 database tests.\n' }).ok, false);
  assert.equal(evaluateStep(harness, { exit: 0, stdout: 'HARNESS: PASS but not really\n' }).ok, false);
});

// ---- runStepProcess with real child processes on throwaway files (no database) ----

function tempRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w1proc-'));
  fs.mkdirSync(path.join(dir, 'backend'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}\n');
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  return dir;
}

test('child process: real node --test TAP output is parsed, the log is written, the env is the cleaned one', async () => {
  const repo = tempRepo({ 'backend/test-db/w1/fake.w1db.js': `import test from 'node:test';
import assert from 'node:assert/strict';
test('a', () => assert.equal(1, 1));
test('env is cleaned', () => { assert.equal(process.env.TEST_DB_URL, undefined); assert.equal(process.env.W1_TEST_RUN, 'abcdef12'); });
` });
  try {
    const step = { id: 'fake', kind: 'test', file: 'backend/test-db/w1/fake.w1db.js', timeoutMs: 60000 };
    const env = cleanChildEnv({ ...process.env, TEST_DB_URL: 'postgresql://remote/x' }, 'abcdef12');
    const run = await runStepProcess(step, { repo, dir: path.join(repo, 'out'), env, isRunning: () => true });
    const ev = evaluateStep(step, run);
    assert.equal(ev.ok, true, `${ev.reason}\n${run.stdout}`);
    assert.equal(ev.summary.tests, 2);
    assert.ok(fs.readFileSync(path.join(repo, 'out', 'fake.log'), 'utf8').includes('# pass 2'));
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

test('child process: a step that hangs is killed at its timeout; isRunning() false kills it too', async () => {
  const repo = tempRepo({ 'backend/test-db/w1/scripts/hang.mjs': 'setInterval(() => {}, 1000);\n' });
  try {
    const step = { id: 'hang', kind: 'script', file: 'backend/test-db/w1/scripts/hang.mjs', passLine: /^HANG: PASS$/m, timeoutMs: 1500 };
    const env = cleanChildEnv(process.env, 'abcdef12');
    const t = await runStepProcess(step, { repo, dir: path.join(repo, 'out'), env, isRunning: () => true });
    assert.equal(t.timedOut, true);
    assert.equal(evaluateStep(step, t).ok, false);
    const slow = { ...step, timeoutMs: 60000 };
    const started = Date.now();
    const s = await runStepProcess(slow, { repo, dir: path.join(repo, 'out'), env, isRunning: () => Date.now() - started < 1500 });
    assert.equal(s.stoppedBySafety, true);
    assert.ok(Date.now() - started < 30000);
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

// ---- runW1Tests with a fake step runner and fake read-only queries ----

function fakeContext(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w1run-'));
  const ran = [];
  const logs = [];
  const report = { blockers: [] };
  const pass = (step) => (step.kind === 'test'
    ? { exit: 0, stdout: '# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n' }
    : { exit: 0, stdout: `${{ harness: 'HARNESS: PASS', inventory: 'INVENTORY: PASS for the listed checks.', probes: 'PROBES: PASS' }[step.id]}\n` });
  const ctx = {
    repo: REPO, out: dir, report, runTag: 'abcdef12', env: { Path: 'x' }, settleMs: 0, sleep: async () => {},
    log: (step, ok, detail) => logs.push({ step, ok, detail }),
    isRunning: () => true,
    alive: () => {},
    readOnly: async (fn) => fn(async (sql) => (sql.includes('pg_stat_activity')
      ? [{ test_sessions: 0, open_transactions: 0 }] : [{ n: 0 }])),
    runStep: async (step) => { ran.push(step.id); return (overrides.outcome?.(step) ?? pass(step)); },
    ...overrides.ctx,
  };
  return { ctx, ran, logs, report, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('run: all steps run in plan order; the result is complete', async () => {
  const f = fakeContext();
  try {
    const r = await runW1Tests(f.ctx);
    assert.deepEqual(f.ran, W1_TEST_PLAN.map((s) => s.id));
    assert.equal(r.completed, true);
    assert.deepEqual(r.failed, []);
    assert.deepEqual(f.report.blockers, []);
  } finally { f.cleanup(); }
});

test('run: a failed harness gate stops every other step (cleanup checks still run)', async () => {
  const f = fakeContext({ outcome: (s) => (s.id === 'harness' ? { exit: 1, stdout: 'HARNESS: FAIL\n' } : undefined) });
  try {
    const r = await runW1Tests(f.ctx);
    assert.deepEqual(f.ran, ['harness']);
    assert.deepEqual(r.failed, ['harness']);
    assert.equal(r.skipped.length, W1_TEST_PLAN.length - 1);
    assert.equal(r.completed, true);
  } finally { f.cleanup(); }
});

test('run: a failed inventory skips the probes only; failing tests are findings, not stops', async () => {
  const f = fakeContext({ outcome: (s) => (s.id === 'inventory' ? { exit: 1, stdout: 'INVENTORY: FAIL\n' }
    : s.id === 'catalog' ? { exit: 1, stdout: '# tests 2\n# pass 1\n# fail 1\n# cancelled 0\n# skipped 0\n# todo 0\n' } : undefined) });
  try {
    const r = await runW1Tests(f.ctx);
    assert.ok(!f.ran.includes('probes'));
    assert.deepEqual(r.skipped, ['probes']);
    assert.deepEqual(r.failed, ['inventory', 'catalog']);
    assert.ok(f.ran.includes('paging'));
    assert.equal(r.completed, true);
  } finally { f.cleanup(); }
});

test('run: Supabase stopping during a step is a safety stop (StepError, nothing after it runs)', async () => {
  let running = true;
  const f = fakeContext({ ctx: { isRunning: () => running },
    outcome: (s) => { if (s.id === 'transactions') { running = false; return { exit: null, stdout: '', stoppedBySafety: true }; } return undefined; } });
  try {
    await assert.rejects(runW1Tests(f.ctx), StepError);
    assert.deepEqual(f.ran, ['harness', 'inventory', 'probes', 'catalog', 'content', 'transactions']);
    assert.equal(f.report.w1Tests.completed, false);
  } finally { f.cleanup(); }
});

test('run: the alive() check before each step stops the session', async () => {
  const f = fakeContext({ ctx: { alive: () => { throw new StepError('Supabase is no longer running'); } } });
  try {
    await assert.rejects(runW1Tests(f.ctx), StepError);
    assert.deepEqual(f.ran, []);
  } finally { f.cleanup(); }
});

test('run: remaining test sessions or open transactions before the rollback are a safety stop', async () => {
  const f = fakeContext({ ctx: { readOnly: async (fn) => fn(async () => [{ test_sessions: 1, open_transactions: 0 }]) } });
  try {
    await assert.rejects(runW1Tests(f.ctx), /sessions or open transactions remain/);
    assert.equal(f.report.w1Tests.completed, false);
  } finally { f.cleanup(); }
});

test('run: leftover fake logins are reported as a blocker, but the rollback cleanup may still run', async () => {
  const f = fakeContext({ ctx: { readOnly: async (fn) => fn(async (sql) => (sql.includes('pg_stat_activity')
    ? [{ test_sessions: 0, open_transactions: 0 }] : [{ n: 2 }])) } });
  try {
    const r = await runW1Tests(f.ctx);
    assert.equal(r.completed, true);
    assert.equal(r.leftoverFakeLogins, 2);
    assert.ok(f.report.blockers.some((b) => /2 fake W1 test login/.test(b)));
  } finally { f.cleanup(); }
});
