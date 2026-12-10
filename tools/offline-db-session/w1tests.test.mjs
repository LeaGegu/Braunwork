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
import { spawn } from 'node:child_process';
import { commitTrip, tripCommitted } from './tripGate.mjs';
import {
  PINNED_FILES, PINNED_PACKAGES, SQL_PINS, W1_TEST_PLAN, cleanChildEnv, evaluateStep, killRecordedStep, packageProblems,
  parseTapSummary, pinProblems, planProblems, prepareW1Tests, readStepRecord, runStepProcess, runW1Tests, sessionArgProblems,
  stepArgs, stepSafetyChecks, terminateActiveSteps, writeStepRecord,
} from './w1tests.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const UUID = '12345678-1234-4123-8123-123456789abc';

test('arguments: the allowed combinations pass', () => {
  for (const args of [
    ['--online'], ['--offline'], ['--online', '--w1-tests'], ['--online', '--w1-fixtures'], ['--online', '--r0'],
    ['--online', '--w1-fixtures', 'C:/out/x'], ['--online', '--r0', 'C:/out/x'], ['--resolve-session'], ['--resolve-session', 'C:/out/x'],
    ['--online', '--w1-tests', 'C:/out/x'], ['--check-protection'], ['--check-protection', 'C:/out/x'],
    ['--watchdog', '--online', `--run-id=${UUID}`, 'C:/out/x'], ['--watchdog', '--offline', `--run-id=${UUID}`, 'C:/out/x'],
    ['--online', '--rebuild'], ['--online', '--rebuild', 'C:/out/x'],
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
    // --mg2 is retired (G3 round 2): refused in every combination.
    [['--online', '--mg2'], /--mg2 is retired/],
    [['--offline', '--mg2'], /--mg2 is retired/],
    [['--online', '--mg2', '--w1-tests'], /--mg2 is retired/],
    [['--online', '--w1-tests', '--w1-fixtures'], /separate sessions/],
    [['--online', '--w1-fixtures', '--r0'], /separate sessions/],
    [['--online', '--rebuild', '--r0'], /separate sessions/],
    [['--offline', '--w1-fixtures'], /online only/],
    [['--offline', '--r0'], /online only/],
    [['--resolve-session', '--online'], /route of its own/],
    [['--resolve-session', '--rebuild'], /route of its own/],
    [['--resolve-session', '--resolve-session'], /more than once/],
    [['--check-protection', '--resolve-session'], /read-only and takes no other flags/],
    [['--watchdog', '--online', '--resolve-session', `--run-id=${UUID}`, 'C:/out/x'], /internal/],
    [['--watchdog', '--online', '--w1-fixtures', `--run-id=${UUID}`, 'C:/out/x'], /internal/],
    [['--watchdog', '--online', '--r0', `--run-id=${UUID}`, 'C:/out/x'], /internal/],
    [['--watchdog', '--online', '--mg2', `--run-id=${UUID}`, 'C:/out/x'], /internal/],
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
    // The rebuild route (D-5/C1, 2026-12-10): its own session, online only.
    [['--offline', '--rebuild'], /--rebuild runs online only/],
    [['--online', '--rebuild', '--w1-tests'], /separate sessions/],
    [['--online', '--rebuild', '--mg2'], /--mg2 is retired/],
    [['--online', '--rebuild', '--rebuild'], /more than once/],
    [['--check-protection', '--rebuild'], /read-only and takes no other flags/],
    [['--watchdog', '--online', '--rebuild', `--run-id=${UUID}`, 'C:/out/x'], /internal/],
  ];
  for (const [args, re] of refused) {
    const p = sessionArgProblems(args);
    assert.ok(p.some((x) => re.test(x)), `${args.join(' ')} -> ${JSON.stringify(p)}`);
  }
});

test('plan: the allowlist is valid, explicit, harness first, and never includes pending or Migration A tests', () => {
  assert.deepEqual(planProblems(), []);
  assert.deepEqual(W1_TEST_PLAN.map((s) => s.id),
    ['harness', 'inventory', 'probes', 'catalog', 'content', 'transactions', 'operations', 'staffAndGuards', 'concurrency', 'paging', 'stack']);
  assert.equal(W1_TEST_PLAN.at(-1).kind, 'stack', 'the stack step is last');
  assert.equal(W1_TEST_PLAN.filter((s) => s.kind === 'stack').length, 1);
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
    [[...base, { id: 'stack2', kind: 'stack', file: base.at(-1).file, timeoutMs: 1000 }], /last and only stack step/],
    [[base[0], base.at(-1), ...base.slice(1, -1)], /last and only stack step/],
    [[...base.slice(0, -1), { ...base.at(-1), file: 'backend/test-db/w1/scripts/harness.mjs' }], /one backend\/test-db\/w1\/<name>\.w1db\.js file/],
    [[...base, { id: 'odd', kind: 'shell', file: base[3].file, timeoutMs: 1000 }], /unknown kind/],
  ];
  for (const [plan, re] of cases) {
    const p = planProblems(plan, pins);
    assert.ok(p.some((x) => re.test(x)), JSON.stringify(p));
  }
});

test('pins: every pinned file matches the working tree (the reviewed versions)', () => {
  assert.deepEqual(pinProblems(REPO), []);
  assert.deepEqual(prepareW1Tests(REPO), { steps: W1_TEST_PLAN.map((s) => s.id), pinnedFiles: Object.keys(PINNED_FILES).length,
    pinnedPackages: Object.keys(PINNED_PACKAGES).length });
});

test('packages: the installed versions are the reviewed ones; a different, missing or nested copy is refused', () => {
  assert.deepEqual(packageProblems(REPO), []);
  assert.deepEqual(Object.keys(PINNED_PACKAGES).sort(), ['@supabase/auth-js', '@supabase/postgrest-js', '@supabase/supabase-js', 'express', 'pg']);
  assert.ok(Object.isFrozen(PINNED_PACKAGES));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w1pkg-'));
  try {
    const put = (name, version) => {
      const d = path.join(dir, 'backend', 'node_modules', ...name.split('/'));
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name, version }));
    };
    for (const [name, version] of Object.entries(PINNED_PACKAGES)) put(name, version);
    assert.deepEqual(packageProblems(dir), []);
    put('@supabase/postgrest-js', '2.120.0');
    fs.rmSync(path.join(dir, 'backend', 'node_modules', 'pg'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'backend', 'node_modules', '@supabase', 'supabase-js', 'node_modules', '@supabase'), { recursive: true });
    assert.deepEqual(packageProblems(dir), [
      'package @supabase/postgrest-js: installed 2.120.0, reviewed 2.119.0',
      'package pg: installed nothing, reviewed 8.23.1',
      'package @supabase/supabase-js has its own nested @supabase packages',
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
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
  const stack = stepArgs(W1_TEST_PLAN.find((s) => s.id === 'stack'), REPO, dir);
  assert.deepEqual(stack, ['--test', '--test-isolation=none', '--test-concurrency=1', '--test-reporter=tap', path.join(REPO, 'backend/test-db/w1/stack.w1db.js')]);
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

const NET_OK = 'STACK-NETWORK refused=0 unexpected=0 requests=1 sockets=1 connects=1 dns=0 udp=0 late=0 pendingRequestIds=0\n';
// The six tests of stack.w1db.js, in order (titles start with the STACK_TESTS prefixes).
const STACK_TAP = ['STACK-0: x', 'AR-6: x', 'W-T1-a / W-C-b / TX-4 (STACK-1): x', 'STACK-2: x', 'RE-8: x',
  'STACK-A1 (ancillary, not an acceptance item): x'].map((t, i) => `ok ${i + 1} - ${t}\n`).join('')
  + '# tests 6\n# pass 6\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';

function fakeContext(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w1run-'));
  const ran = [];
  const logs = [];
  const report = { blockers: [] };
  const tapPass = '# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';
  const pass = (step) => {
    if (step.kind === 'test') return { exit: 0, stdout: tapPass };
    if (step.kind === 'stack') {
      return { exit: 0, messageSent: true, leakFound: false, overflow: false,
        stdout: `${NET_OK}${STACK_TAP}` };
    }
    return { exit: 0, stdout: `${{ harness: 'HARNESS: PASS', inventory: 'INVENTORY: PASS for the listed checks.', probes: 'PROBES: PASS' }[step.id]}\n` };
  };
  // Clean fake stack operations (no Docker, CLI or database; read-only).
  const stackOps = {
    containerIps: async () => ({ postgrestIps: ['172.18.0.5'], authIps: ['172.18.0.6'] }),
    backends: async () => ({ rows: [{ pid: 1, usename: 'authenticator', application_name: 'postgrest', backend_type: 'client backend',
      state: 'idle', addr: '172.18.0.5', in_xact: false, locks: 0 }, { pid: 2, usename: 'supabase_auth_admin', application_name: '',
      backend_type: 'client backend', state: 'idle', addr: '172.18.0.6', in_xact: false, locks: 0 }], prepared: 0 }),
    authIds: async () => ({ users: ['11111111-1111-4111-8111-111111111111'], audits: [] }),
    authRows: async () => ({ users: [{ id: '11111111-1111-4111-8111-111111111111', email: 'local-admin@example.test' }], audits: [] }),
    readKeys: async () => ({ serviceKey: 'fake-service', anonKey: 'fake-anon' }),
  };
  const ctx = {
    repo: REPO, out: dir, report, runTag: 'abcdef12', env: { Path: 'x' }, settleMs: 0, sleep: async () => {}, stackOps, quietMs: 0,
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

test('run (C3): leftover fake logins are evidence only (removed by the verified rebuild), not a blocker and not a restoration claim', async () => {
  const f = fakeContext({ ctx: { readOnly: async (fn) => fn(async (sql) => (sql.includes('pg_stat_activity')
    ? [{ test_sessions: 0, open_transactions: 0 }] : [{ n: 2 }])) } });
  try {
    const r = await runW1Tests(f.ctx);
    assert.equal(r.completed, true);
    assert.equal(r.leftoverFakeLogins, 2);
    assert.deepEqual(f.report.blockers, []);
    const l = f.logs.find((x) => /fake test logins in auth\.users \(evidence only; removed by the verified rebuild\)/.test(x.step));
    assert.ok(l, 'logged as evidence');
    assert.equal(l.detail, '2 present');
  } finally { f.cleanup(); }
});

test('run: the stack step goes through the stack runner (keys over IPC, scanned output) and its result is recorded', async () => {
  const seen = [];
  const f = fakeContext({ ctx: { runStep: async (step, opts) => {
    seen.push({ id: step.id, hasMessage: Boolean(opts.message), secrets: opts.secrets ? opts.secrets.length : null });
    return step.kind === 'stack'
      ? { exit: 0, messageSent: true, stdout: `${NET_OK}${STACK_TAP}` }
      : (step.kind === 'test' ? { exit: 0, stdout: '# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n' }
        : { exit: 0, stdout: `${{ harness: 'HARNESS: PASS', inventory: 'INVENTORY: PASS', probes: 'PROBES: PASS' }[step.id]}\n` });
  } } });
  try {
    const r = await runW1Tests(f.ctx);
    assert.deepEqual(r.failed, []);
    assert.deepEqual(seen.filter((x) => x.hasMessage).map((x) => x.id), ['stack'], 'only the stack step gets the IPC message');
    assert.equal(seen.find((x) => x.id === 'stack').secrets, 2, 'the two keys are scanned for');
    assert.equal(seen.find((x) => x.id === 'catalog').secrets, null);
    assert.equal(r.steps.at(-1).id, 'stack');
    assert.equal(r.steps.at(-1).ok, true);
    assert.deepEqual(r.stack.network, { refused: 0, unexpected: 0, requests: 1, sockets: 1, connects: 1, dns: 0, udp: 0, late: 0, pendingRequestIds: 0 });
    assert.deepEqual(f.report.blockers, []);
  } finally { f.cleanup(); }
});

test('run: without stack operations the stack step is not started and the session is BLOCKED; the other steps still count', async () => {
  const f = fakeContext({ ctx: { stackOps: undefined } });
  try {
    const r = await runW1Tests(f.ctx);
    assert.ok(!f.ran.includes('stack'), 'the stack child was not started');
    assert.deepEqual(r.failed, ['stack']);
    assert.match(r.steps.at(-1).reason, /preparation failed, the step was not started: STACK: the session did not provide/);
    assert.ok(f.report.blockers.some((b) => /preparation failed, the step was not started/.test(b)));
    assert.equal(r.completed, true, 'the cleanup checks still run');
  } finally { f.cleanup(); }
});

test('run: an unconfirmed exit of a terminated step process is a safety stop; the registry file is handed to every step', async () => {
  const seen = [];
  const f = fakeContext({ ctx: { runStep: async (step, opts) => {
    seen.push(opts.registryFile);
    return step.id === 'catalog' ? { exit: null, stdout: '', timedOut: true, exitConfirmed: false } : { exit: 0, stdout: `${{ harness: 'HARNESS: PASS', inventory: 'INVENTORY: PASS', probes: 'PROBES: PASS' }[step.id]}\n` };
  } } });
  try {
    await assert.rejects(runW1Tests(f.ctx), (e) => e instanceof StepError && /exit of the W1 test step catalog was not confirmed/.test(e.message));
    assert.ok(seen.every((x) => x === path.join(f.ctx.out, 'active-step.json')));
    assert.equal(f.report.w1Tests.completed, false);
  } finally { f.cleanup(); }
});

test('run: a stack blocker (missing network line) is added to the session blockers; the cleanup checks still run', async () => {
  const f = fakeContext({ outcome: (s) => (s.kind === 'stack'
    ? { exit: 0, messageSent: true, stdout: '# tests 5\n# pass 5\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n' } : undefined) });
  try {
    const r = await runW1Tests(f.ctx);
    assert.deepEqual(r.failed, ['stack']);
    assert.ok(f.report.blockers.some((b) => /STACK-NETWORK line\) is missing/.test(b)));
    assert.equal(r.completed, true);
  } finally { f.cleanup(); }
});

test('run (B1/C2): a step refused by the start gate, or whose output pipes stayed open after its exit, is a safety stop; nothing after it runs', async () => {
  for (const [res, re] of [
    [{ exit: null, stdout: '', notStarted: 'Supabase is stopping or the watchdog tripped', stoppedBySafety: true, exitConfirmed: true }, /catalog was not started: Supabase is stopping/],
    [{ exit: 0, stdout: '# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n', pipesHeld: true, exitConfirmed: true }, /^SAFETY: W1 test step catalog: .*kept its output open/],
  ]) {
    const f = fakeContext({ outcome: (s) => (s.id === 'catalog' ? res : undefined) });
    try {
      await assert.rejects(runW1Tests(f.ctx), (e) => e instanceof StepError && re.test(e.message));
      assert.equal(f.ran.at(-1), 'catalog', 'nothing after it ran');
      assert.equal(f.report.w1Tests.completed, false);
    } finally { f.cleanup(); }
  }
});

test('run (C3): the stack step no longer has an Auth cleanup: no "cleanup" record, no write operation; the Auth rows are recorded as evidence', async () => {
  let recordDuringEvidence;
  const f = fakeContext();
  const registry = path.join(f.ctx.out, 'active-step.json');
  f.ctx.stackOps = { ...f.ctx.stackOps, authRows: async () => {
    recordDuringEvidence = readStepRecord(registry, noWait);
    return { users: [{ id: '11111111-1111-4111-8111-111111111111', email: 'local-admin@example.test' }], audits: [] };
  } };
  try {
    const r = await runW1Tests(f.ctx);
    assert.deepEqual(r.failed, []);
    assert.equal(recordDuringEvidence, null, 'no record of any kind while the evidence is read');
    assert.equal(readStepRecord(registry, noWait), null);
    assert.equal(r.stack.authEvidence.cleanup, 'none (removed by the verified rebuild)');
    assert.deepEqual(f.report.blockers, []);
  } finally { f.cleanup(); }
});

// ---- Step process registry and termination (real throwaway processes, no database) ----

const RUNNING_REC = { phase: 'running', pid: 4242, sessionPid: 4141, stepId: 'stack', file: path.join(REPO, 'backend/test-db/w1/stack.w1db.js'), startedAt: 1700000000000 };
const noWait = { wait: () => {} };

test('step records: only exact, valid records (starting, running) are written and read; anything else (incl. the removed "cleanup") reads as invalid', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w1rec-'));
  try {
    const file = path.join(dir, 'active-step.json');
    assert.equal(readStepRecord(file, noWait), null, 'no record');
    const rec = RUNNING_REC;
    const { pid, ...starting } = { ...rec, phase: 'starting' };
    assert.equal(typeof pid, 'number');
    const cleanup = { phase: 'cleanup', sessionPid: 4141, stepId: 'stack', startedAt: 1700000000000 };
    for (const good of [rec, starting]) {
      writeStepRecord(file, good);
      assert.deepEqual(readStepRecord(file, noWait), good);
    }
    const without = (o, key) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
    for (const bad of [{ ...rec, extra: 1 }, { ...rec, pid: 'x' }, { ...rec, pid: rec.sessionPid }, { ...rec, file: 'relative.js' },
      { ...rec, file: `${rec.file}"` }, { ...rec, file: path.join(REPO, 'x.ps1') }, { ...rec, stepId: 'a b' },
      { ...rec, phase: 'other' }, without(rec, 'phase'), { ...starting, pid: 4242, phase: 'starting' },
      without(rec, 'pid'), cleanup, { ...cleanup, file: rec.file }, { ...cleanup, sessionPid: 0 }]) {
      assert.throws(() => writeStepRecord(file, bad), StepError, JSON.stringify(bad));
      fs.writeFileSync(file, JSON.stringify(bad));
      assert.equal(readStepRecord(file, noWait).invalid, true, JSON.stringify(bad));
    }
    fs.writeFileSync(file, '{ not json');
    assert.equal(readStepRecord(file, noWait).invalid, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('step records (C4): momentary read errors and torn reads are retried (bounded); persistent or unknown failures stay invalid, never "no record"', () => {
  const err = (code) => Object.assign(new Error(code), { code });
  const seq = (...outcomes) => {
    let i = 0;
    const calls = () => i;
    const readFile = () => { const o = outcomes[Math.min(i, outcomes.length - 1)]; i += 1; if (o instanceof Error) throw o; return o; };
    return { readFile, calls };
  };
  const waits = [];
  const wait = (ms) => waits.push(ms);
  // Transient sharing errors, then a torn (partial) read, then the record.
  let s = seq(err('EBUSY'), err('EPERM'), '{"phase":"runn', JSON.stringify(RUNNING_REC));
  assert.deepEqual(readStepRecord('x', { readFile: s.readFile, wait }), RUNNING_REC);
  assert.equal(s.calls(), 4);
  assert.deepEqual(waits, [100, 100, 100], 'a fixed delay between attempts');
  // Persistent sharing error: invalid after exactly `attempts` reads.
  s = seq(err('EBUSY'));
  const busy = readStepRecord('x', { readFile: s.readFile, wait: () => {}, attempts: 10 });
  assert.equal(busy.invalid, true);
  assert.match(busy.reason, /read error EBUSY after 10 attempts/);
  assert.equal(s.calls(), 10, 'bounded');
  // Persistent torn reads: invalid, bounded.
  s = seq('{"phase":');
  assert.match(readStepRecord('x', { readFile: s.readFile, wait: () => {}, attempts: 5 }).reason, /not JSON.*after 5 attempts/);
  // An unknown error: invalid at once (no retry).
  s = seq(err('EIO'));
  assert.deepEqual(readStepRecord('x', { readFile: s.readFile, wait: () => {} }), { invalid: true, reason: 'read error EIO' });
  assert.equal(s.calls(), 1);
  // A parsed but wrong record: invalid at once (no retry).
  s = seq(JSON.stringify({ ...RUNNING_REC, extra: 1 }));
  assert.equal(readStepRecord('x', { readFile: s.readFile, wait: () => {} }).invalid, true);
  assert.equal(s.calls(), 1);
  // "No record" needs two missing reads in a row; a record appearing in
  // between is returned; a persistent error after a miss stays invalid.
  s = seq(err('ENOENT'), err('ENOENT'));
  assert.equal(readStepRecord('x', { readFile: s.readFile, wait: () => {} }), null);
  s = seq(err('ENOENT'), JSON.stringify(RUNNING_REC));
  assert.deepEqual(readStepRecord('x', { readFile: s.readFile, wait: () => {} }), RUNNING_REC);
  s = seq(err('ENOENT'), err('EACCES'));
  assert.equal(readStepRecord('x', { readFile: s.readFile, wait: () => {}, attempts: 4 }).invalid, true);
});

test('child process: a running step is registered for the watchdog, terminated by the session before a stop, and its exit is confirmed', async () => {
  const repo = tempRepo({ 'backend/test-db/w1/scripts/hang.mjs': 'process.stdout.write("started\\n"); setInterval(() => {}, 1000);\n' });
  try {
    const step = { id: 'hang', kind: 'script', file: 'backend/test-db/w1/scripts/hang.mjs', passLine: /^HANG: PASS$/m, timeoutMs: 60000 };
    const registryFile = path.join(repo, 'out', 'active-step.json');
    const env = cleanChildEnv(process.env, 'abcdef12');
    const running = runStepProcess(step, { repo, dir: path.join(repo, 'out'), env, isRunning: () => true, registryFile });
    let rec = null;
    for (let i = 0; i < 100 && !rec; i += 1) { await new Promise((r) => setTimeout(r, 50)); rec = readStepRecord(registryFile); }
    assert.ok(rec && !rec.invalid, 'the record exists while the step runs');
    assert.equal(rec.sessionPid, process.pid);
    assert.equal(rec.file, path.join(repo, step.file));
    const ended = await terminateActiveSteps({ graceMs: 1000 });
    assert.equal(ended.length, 1);
    assert.equal(ended[0].step, 'hang');
    assert.equal(ended[0].exited, true, 'the exit is verified before the function returns (before any stop)');
    assert.ok(['graceful', 'forced'].includes(ended[0].how), JSON.stringify(ended));
    const r = await running;
    assert.equal(r.exitConfirmed, true);
    assert.equal(r.terminatedBySession, true);
    assert.equal(readStepRecord(registryFile), null, 'the record is removed once the exit is seen');
    assert.deepEqual(await terminateActiveSteps(), [], 'nothing left to terminate');
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

test('session termination: graceful first, forced only if still running, both bounded; an unverified exit is reported; the step poll does not cut it short', async () => {
  const repo = tempRepo({ 'backend/test-db/w1/scripts/hang.mjs': 'process.stdout.write("started\\n"); setInterval(() => {}, 1000);\n' });
  const step = { id: 'hang', kind: 'script', file: 'backend/test-db/w1/scripts/hang.mjs', passLine: /^HANG: PASS$/m, timeoutMs: 60000 };
  const env = cleanChildEnv(process.env, 'abcdef12');
  const startOne = async (isRunning = () => true) => {
    const running = runStepProcess(step, { repo, dir: path.join(repo, 'out'), env, isRunning, registryFile: path.join(repo, 'out', 'active-step.json') });
    for (let i = 0; i < 100 && !readStepRecord(path.join(repo, 'out', 'active-step.json')); i += 1) await new Promise((r) => setTimeout(r, 50));
    return { running };
  };
  try {
    // 1. Graceful works: no forced attempt.
    let calls = [];
    let { running } = await startOne();
    let ended = await terminateActiveSteps({ graceMs: 3000, forceMs: 3000, kill: (child, force) => { calls.push(force); if (!force) child.kill(); } });
    assert.deepEqual(calls, [false]);
    assert.deepEqual(ended.map((e) => [e.exited, e.how]), [[true, 'graceful']]);
    await running;
    // 2. Graceful ignored: forced after the grace time. The session has
    // already requested the stop (isRunning false), and the step's own poll
    // must not kill it in the meantime (otherwise it would end as "graceful").
    calls = [];
    let stopping = false;
    ({ running } = await startOne(() => !stopping));
    stopping = true;
    const t0 = Date.now();
    ended = await terminateActiveSteps({ graceMs: 2500, forceMs: 3000, kill: (child, force) => { calls.push(force); if (force) child.kill(); } });
    assert.deepEqual(calls, [false, true]);
    assert.deepEqual(ended.map((e) => [e.exited, e.how]), [[true, 'forced']]);
    assert.ok(Date.now() - t0 >= 2400, 'the grace time was waited for');
    const r2 = await running;
    assert.equal(r2.terminatedBySession, true);
    // 3. Nothing works: bounded, reported as not exited (the caller reports
    // a SAFETY blocker); then really terminated for cleanup.
    calls = [];
    ({ running } = await startOne());
    const t1 = Date.now();
    ended = await terminateActiveSteps({ graceMs: 200, forceMs: 200, kill: (child, force) => { calls.push(force); } });
    assert.ok(Date.now() - t1 < 5000, 'bounded');
    assert.deepEqual(calls, [false, true]);
    assert.deepEqual(ended.map((e) => [e.exited, e.how]), [[false, null]]);
    const cleanup = await terminateActiveSteps({ graceMs: 200 });
    assert.equal(cleanup[0].exited, true);
    await running;
  } finally {
    await terminateActiveSteps({ graceMs: 100 });
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('B1 start gate: the "starting" intent exists when the trip is checked; a committed trip means the process is never started and the intent is withdrawn', async () => {
  const repo = tempRepo({ 'backend/test-db/w1/scripts/ok.mjs': 'process.stdout.write("OK: PASS\\n");\n' });
  try {
    const out = path.join(repo, 'out');
    const registryFile = path.join(out, 'active-step.json');
    const marker = path.join(out, 'watchdog-trip-committed');
    const step = { id: 'ok', kind: 'script', file: 'backend/test-db/w1/scripts/ok.mjs', passLine: /^OK: PASS$/m, timeoutMs: 30000 };
    const env = cleanChildEnv(process.env, 'abcdef12');
    let atCheck = null;
    const isRunning = () => { atCheck ??= readStepRecord(registryFile, noWait); return !tripCommitted([marker]); };
    // Between two steps the watchdog commits its trip.
    assert.equal(commitTrip(marker, { test: true }), 'committed');
    assert.equal(commitTrip(marker, { test: true }), 'already', 'the commit is exclusive');
    const r = await runStepProcess(step, { repo, dir: out, env, isRunning, registryFile });
    assert.equal(r.notStarted, 'Supabase is stopping or the watchdog tripped');
    assert.deepEqual([atCheck?.phase, atCheck?.stepId, atCheck?.sessionPid], ['starting', 'ok', process.pid], 'intent first, then the check');
    assert.equal(readStepRecord(registryFile, noWait), null, 'the intent is withdrawn');
    assert.equal(fs.readFileSync(path.join(out, 'ok.log'), 'utf8'), '', 'the process never ran');
    assert.throws(() => stepSafetyChecks(step, r), (e) => e instanceof StepError && /ok was not started/.test(e.message));
    // Without the trip the same step runs normally and its record is removed.
    fs.unlinkSync(marker);
    const ok = await runStepProcess(step, { repo, dir: out, env, isRunning, registryFile });
    assert.equal(ok.notStarted, undefined);
    assert.equal(ok.pipesHeld, false);
    assert.equal(evaluateStep(step, ok).ok, true, ok.stdout);
    assert.equal(readStepRecord(registryFile, noWait), null);
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

test('C2 (real processes): a grandchild started by the step process gives no false "pipes held" and no timeout; the outcome is never silent', async () => {
  // Observed 2026-12-09 (Node 26, Windows, from this tool host): a grandchild
  // started with inherited stdio (detached or not) did not keep the step's
  // pipes open and was gone within 200 ms of the step process's exit (cause
  // UNVERIFIED; most likely the job object libuv uses on Windows). So the
  // result is final at once. The grandchild would end on its own after 6 s
  // (bounded lifetime); its working folder is the system temp folder. The
  // runner itself makes no termination call here (no timeout, isRunning true).
  const repo = tempRepo({ 'backend/test-db/w1/scripts/fork.mjs': `import { spawn } from 'node:child_process';
import os from 'node:os';
const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 6000)'], { cwd: os.tmpdir(), stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
process.stdout.write('GRANDCHILD ' + g.pid + '\\nFORK: PASS\\n');
g.unref();
` });
  try {
    const step = { id: 'fork', kind: 'script', file: 'backend/test-db/w1/scripts/fork.mjs', passLine: /^FORK: PASS$/m, timeoutMs: 60000 };
    const r = await runStepProcess(step, { repo, dir: path.join(repo, 'out'), env: cleanChildEnv(process.env, 'abcdef12'),
      isRunning: () => true, pipeWaitMs: 1500 });
    assert.deepEqual([r.exit, r.timedOut, r.exitConfirmed, r.terminatedBySession, r.stoppedBySafety], [0, false, true, false, false]);
    assert.equal(typeof r.pipesHeld, 'boolean');
    assert.ok(/^GRANDCHILD \d+$/m.test(r.stdout), r.stdout);
    // Whatever this platform does with the pipes, the outcome is never silent:
    if (r.pipesHeld) assert.throws(() => stepSafetyChecks(step, r), /^SAFETY: /);
    else assert.doesNotThrow(() => stepSafetyChecks(step, r));
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

test('C2 (fake process): output pipes still open after the exit give pipesHeld after the pipe wait (a SAFETY stop), not a plain timeout', async () => {
  const repo = tempRepo({});
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  let child;
  const spawnFn = () => {
    child = new EventEmitter();
    Object.assign(child, { pid: 2147480000, connected: false, stdout: new PassThrough(), stderr: new PassThrough(), kill: () => { throw new Error('no kill expected'); } });
    setTimeout(() => {
      child.stdout.write('FAKE: PASS\n');
      child.stderr.end();
      child.stderr.resume();
      child.emit('exit', 0); // stdout is never ended: a descendant "holds" it
    }, 20);
    return child;
  };
  try {
    const step = { id: 'fake', kind: 'script', file: 'backend/test-db/w1/scripts/fake.mjs', passLine: /^FAKE: PASS$/m, timeoutMs: 60000 };
    const t0 = Date.now();
    const r = await runStepProcess(step, { repo, dir: path.join(repo, 'out'), env: {}, isRunning: () => true, pipeWaitMs: 300, spawnFn });
    assert.deepEqual([r.exit, r.pipesHeld, r.timedOut, r.exitConfirmed], [0, true, false, true]);
    assert.ok(Date.now() - t0 < 5000, 'final after the pipe wait, not at the step timeout');
    assert.equal(evaluateStep(step, r).ok, true, 'the step itself passed ...');
    assert.throws(() => stepSafetyChecks(step, r), (e) => e instanceof StepError && /^SAFETY: W1 test step fake: .*kept its output open/.test(e.message),
      '... and is still a safety stop');
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

const windowsOnly = { skip: process.platform !== 'win32' && 'uses PowerShell and taskkill (Windows only)', timeout: 90000 };

test('watchdog termination: the recorded step process is terminated only after its identity is checked, and its exit is confirmed', windowsOnly, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w1kill-'));
  const marker = path.join(dir, 'stack.w1db.js');
  fs.writeFileSync(marker, '// marker\n');
  const start = () => {
    const startedAt = Date.now();
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', marker], { stdio: 'ignore', windowsHide: true });
    const exited = new Promise((r) => child.once('exit', () => r(true)));
    return { child, exited, rec: { phase: 'running', pid: child.pid, sessionPid: process.pid, stepId: 'stack', file: marker, startedAt } };
  };
  const a = start();
  const b = start();
  try {
    // Wrong parent: identity not confirmed, nothing terminated, still running.
    const mismatch = await killRecordedStep({ ...a.rec, sessionPid: a.rec.sessionPid + 1 });
    assert.deepEqual([mismatch.found, mismatch.identity, mismatch.terminated, mismatch.confirmed], [true, false, false, false], JSON.stringify(mismatch));
    assert.match(mismatch.reason, /another parent process; nothing was terminated/);
    assert.equal(a.child.exitCode, null);
    // Wrong file: same.
    const wrongFile = await killRecordedStep({ ...a.rec, file: path.join(dir, 'other.w1db.js') });
    assert.equal(wrongFile.identity, false);
    assert.equal(a.child.exitCode, null);
    // The real record: terminated and confirmed gone.
    const ok = await killRecordedStep(a.rec, { graceMs: 1000 });
    assert.deepEqual([ok.found, ok.identity, ok.terminated, ok.confirmed], [true, true, true, true], JSON.stringify(ok));
    assert.ok(['graceful', 'forced'].includes(ok.how), 'graceful first, then forced; the exit is verified on the held handle');
    assert.equal(await a.exited, true);
    // Already gone: confirmed without terminating anything.
    const again = await killRecordedStep(a.rec);
    assert.equal(again.confirmed, true);
    assert.equal(again.terminated, false);
    // A record with a start time far from the process's own: treated as a reused PID.
    const reused = await killRecordedStep({ ...b.rec, startedAt: b.rec.startedAt - 3600000 });
    assert.equal(reused.terminated, false);
    assert.equal(b.child.exitCode, null, 'a process started at another time is never terminated');
    // An invalid record: nothing is started or terminated.
    let spawned = 0;
    const invalid = await killRecordedStep({ pid: 'x' }, { spawnFn: () => { spawned += 1; } });
    assert.deepEqual([invalid.confirmed, spawned], [false, 0]);
  } finally {
    for (const p of [a, b]) { try { p.child.kill(); } catch { /* gone */ } }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('watchdog termination: a "starting" or "cleanup" record never starts a termination (no PID to check)', async () => {
  let spawned = 0;
  const spawnFn = () => { spawned += 1; throw new Error('must not run'); };
  const { pid, ...starting } = { ...RUNNING_REC, phase: 'starting' };
  assert.ok(pid > 0);
  for (const rec of [starting, { phase: 'cleanup', sessionPid: 4141, stepId: 'stack', startedAt: 1700000000000 }]) {
    const r = await killRecordedStep(rec, { spawnFn });
    assert.deepEqual([r.confirmed, r.terminated], [false, false]);
  }
  assert.equal(spawned, 0);
});

test('watchdog termination: a check that cannot start, hangs or prints nothing readable is "not confirmed"', async () => {
  const rec = RUNNING_REC;
  const fakeProc = (onStart) => (cmd, args, opts) => {
    const listeners = {};
    const p = { stdout: { on: (e, f) => { listeners[`out:${e}`] = f; } }, on: (e, f) => { listeners[e] = f; }, kill: () => { listeners.close?.(); } };
    setImmediate(() => onStart(listeners, { cmd, args, opts }));
    return p;
  };
  let seen;
  const garbage = await killRecordedStep(rec, { spawnFn: fakeProc((l, call) => { seen = call; l['out:data'](Buffer.from('not json')); l.close(); }) });
  assert.deepEqual([garbage.confirmed, garbage.reason], [false, 'the check gave no readable result']);
  assert.equal(seen.args[2], '-EncodedCommand', 'the script is encoded, never built from the values');
  assert.deepEqual([seen.opts.env.BW_STEP_PID, seen.opts.env.BW_STEP_PARENT, seen.opts.env.BW_STEP_FILE], ['4242', '4141', rec.file]);
  assert.deepEqual([seen.opts.env.BW_STEP_GRACE_MS, seen.opts.env.BW_STEP_FORCE_MS], ['5000', '10000'], 'bounded graceful and forced phases');
  const forced = await killRecordedStep(rec, { spawnFn: fakeProc((l) => { l['out:data'](Buffer.from('{"found":true,"identity":true,"terminated":true,"confirmed":true,"how":"forced","reason":""}')); l.close(); }) });
  assert.deepEqual([forced.confirmed, forced.how], [true, 'forced']);
  assert.ok(!Object.keys(seen.opts.env).some((k) => /SUPABASE|TEST_DB|DATABASE|^PG/i.test(k)), 'only the allow-listed environment');
  const hang = await killRecordedStep(rec, { timeoutMs: 50, spawnFn: fakeProc(() => {}) });
  assert.match(hang.reason, /did not finish/);
  assert.equal(hang.confirmed, false);
  const broken = await killRecordedStep(rec, { spawnFn: () => { throw new Error('no powershell'); } });
  assert.deepEqual([broken.confirmed, broken.reason], [false, 'the check could not be started']);
  const lies = await killRecordedStep(rec, { spawnFn: fakeProc((l) => { l['out:data'](Buffer.from('{"confirmed":"yes","found":1}')); l.close(); }) });
  assert.equal(lies.confirmed, false, 'only a literal true counts');
  const odd = await killRecordedStep(rec, { spawnFn: fakeProc((l) => { l['out:data'](Buffer.from('{"confirmed":true,"how":"magic"}')); l.close(); }) });
  assert.equal(odd.how, null, 'only the two known phases are reported');
});
