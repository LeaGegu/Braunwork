// W1 local database tests as a protected session (run.mjs --online --w1-tests).
// Added 2026-12-09 (Step A of the W1 test preparation). NOT YET RUN.
//
// What it does: run.mjs runs the full MG-2 sequence (mg2.mjs) and calls
// runW1Tests() through mg2's afterRollbackDryRun hook, i.e. after the W1
// migration has been applied (and its V1-V5 / D2 checks and the rollback dry
// run have passed) and BEFORE step 4. Step 4 then applies the reviewed W1
// rollback and requires E3 = E0 and D4 = D0: that is the normal cleanup.
// `db reset` is never run here (a separately approved fallback only).
//
// Safety rules enforced in this file:
//   - Only the steps in W1_TEST_PLAN run, in that order, each named
//     explicitly (no globbing). pending.w1db.js (TODO list) and the
//     Migration A *.localdb.js tests can never be part of the plan.
//   - Every plan file and every repository file they import is pinned by
//     SHA-256 (PINNED_FILES); checked before Docker starts and again right
//     before the first step. Any difference: BLOCKED, nothing runs.
//   - Each step runs as its own child process with a cleaned environment
//     (no TEST_DB_*, DATABASE_URL, PG*, SUPABASE_*, NODE_OPTIONS or .env
//     values), so helpers.js falls back to its local-only defaults and still
//     refuses any target but 127.0.0.1:54322 (plus P-A / P-B).
//   - Steps run asynchronously, so run.mjs's in-process guard keeps checking.
//     If Supabase stops (guard, watchdog or stop request), the running step is
//     killed and a StepError ends the session: evidence only, no rollback, no
//     reset (mg2.mjs's existing failure path).
//   - A failing test is a finding, not a safety stop: the remaining steps
//     run (except the gate rule below) and the rollback cleanup still runs.
//     The harness is a gate: if it fails, no other step runs.
//   - Output goes to <outDir>/w1tests/ (git-ignored). No keys exist in this
//     path; database passwords are the CLI defaults inside helpers.js and are
//     never printed.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATION, ROLLBACK, StepError } from './mg2.mjs';

const MIN = 60 * 1000;
const W1 = 'backend/test-db/w1';

// The explicit allowlist, in run order. kind: gate (must pass, else nothing
// else runs), script (a W1 check script), test (one node:test file).
// passLine: the line a script prints on success. needs: skip this step if
// that step failed.
export const W1_TEST_PLAN = Object.freeze([
  { id: 'harness', kind: 'gate', file: `${W1}/scripts/harness.mjs`, outputs: ['harness.json'], passLine: /^HARNESS: PASS\s*$/m, timeoutMs: 5 * MIN },
  { id: 'inventory', kind: 'script', file: `${W1}/scripts/inventory.mjs`, outputs: ['inventory.json'], passLine: /^INVENTORY: PASS\b/m, timeoutMs: 5 * MIN },
  { id: 'probes', kind: 'script', file: `${W1}/scripts/probes.mjs`, inputs: ['inventory.json'], outputs: ['probes.json'], passLine: /^PROBES: PASS\s*$/m, needs: 'inventory', timeoutMs: 15 * MIN },
  { id: 'catalog', kind: 'test', file: `${W1}/catalog.w1db.js`, timeoutMs: 10 * MIN },
  { id: 'content', kind: 'test', file: `${W1}/content.w1db.js`, timeoutMs: 10 * MIN },
  { id: 'transactions', kind: 'test', file: `${W1}/transactions.w1db.js`, timeoutMs: 10 * MIN },
  { id: 'operations', kind: 'test', file: `${W1}/operations.w1db.js`, timeoutMs: 15 * MIN },
  { id: 'staffAndGuards', kind: 'test', file: `${W1}/staffAndGuards.w1db.js`, timeoutMs: 10 * MIN },
  { id: 'concurrency', kind: 'test', file: `${W1}/concurrency.w1db.js`, timeoutMs: 15 * MIN },
  { id: 'paging', kind: 'test', file: `${W1}/paging.w1db.js`, timeoutMs: 15 * MIN },
].map((s) => Object.freeze(s)));

// SHA-256 of every plan file and every repository file they import (text
// with LF line endings, see textSha256). Reviewed 2026-12-09. Any change to
// these files needs a new review and an updated pin here. Step D (2026-12-09,
// awaiting review): new pins for catalog, transactions, staffAndGuards and
// concurrency (9 tests added); every other pin unchanged.
export const PINNED_FILES = Object.freeze({
  'backend/test-db/w1/scripts/harness.mjs': '2bf25a23d7bebc56a5cb58be91b4e2b39f7d68a297f0d6058fefff9555f43663',
  'backend/test-db/w1/scripts/inventory.mjs': '942d1d8bfa91f43bc23917d4b086bc474727106fea24378de5aa345b082c3645',
  'backend/test-db/w1/scripts/probes.mjs': 'ddc6e94cb7c94515b9aedff1a575329f22bfaf7ccf4404f8ee13adfd42c6a16e',
  'backend/test-db/w1/catalog.w1db.js': '260066489d95e18ae3c3fca442682d81d4ed1b4fd977fae37f516ea95873cab8',
  'backend/test-db/w1/content.w1db.js': '491dedf6caed10d5202cc8cdf55a07ed22d804101ff1ed00be251291fcb96c08',
  'backend/test-db/w1/transactions.w1db.js': '06f70d80f53f16cc8aaaa176a7a070c26944ddd9b0408d715bbd33e6f0ebb41c',
  'backend/test-db/w1/operations.w1db.js': '771cf26270c955f22d23d25a7e0e475541148dd30ae09cd80d360eb74449b4be',
  'backend/test-db/w1/staffAndGuards.w1db.js': '39d72e68f4b99f31163f97c9d67286dbdd8bed7d397f484b7dc38b41d874cdc1',
  'backend/test-db/w1/concurrency.w1db.js': '1d28761761087c296e3f5aa00af2f2b6eb4a1ff7e034fe8b0ecb2c80c5c18a1f',
  'backend/test-db/w1/paging.w1db.js': '398bb6e4120047fedd4cf96e0639d157b41ccd9cea8fdea4f7684f8a9046f825',
  // Imported by the files above.
  'backend/test-db/w1/helpers.js': '40a1ed65dc334c186630319fbbef2b680246888103de7a2fba5e250e6fb73022',
  'backend/test-db/w1/scripts/inventorySpec.mjs': '96366ec1d0836d564b1ffd7818b9f7b8cba9f8ef01f9eda7728d9cb2ea5a6f7c',
  'backend/test-db/localTarget.js': '4b76bdfcf62ec21588a392dca64d0344123b64a8440733918ef4edad77acc3d2',
  'backend/services/websiteCms.js': '2e8a8a64e1448557c7dc1551662dc1c4c1c3293ca2c2335320e5d309faa88158',
  'src/data/siteContent.js': '0efaeca0300a5c91e2af231f8f5d0be40ef32aae2be51727667a8b6efd6e5e3a',
});

// The W1 SQL itself is pinned in mg2.mjs (reused, not copied) and checked by
// prepareMg2(), which run.mjs calls for --w1-tests as well.
export const SQL_PINS = Object.freeze({ migration: MIGRATION, rollback: ROLLBACK });

// Pins are taken over the text with CRLF normalised to LF: with
// core.autocrlf=true, Git rewrites these files' line endings on checkout,
// which must not count as a change (JavaScript treats CRLF and LF alike,
// including inside template literals). Any other byte difference still does.
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
export const textSha256 = (buf) => sha256(Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n'), 'utf8'));

// ---- Arguments (all run.mjs modes) ----

const KNOWN_FLAGS = new Set(['--online', '--offline', '--mg2', '--w1-tests', '--watchdog', '--check-protection']);
const RUN_ID = /^--run-id=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Returns a list of problems; empty means the combination is allowed.
// Fails closed: unknown flags, repeated flags, more than one output folder,
// and every unsafe or ambiguous combination are refused.
export function sessionArgProblems(args) {
  const problems = [];
  const flags = args.filter((a) => a.startsWith('--'));
  const positional = args.filter((a) => !a.startsWith('--'));
  for (const f of flags) {
    if (!KNOWN_FLAGS.has(f) && !RUN_ID.test(f)) problems.push(`unknown argument ${f}`);
  }
  const names = flags.map((f) => f.split('=')[0]);
  for (const n of new Set(names)) if (names.filter((x) => x === n).length > 1) problems.push(`${n} given more than once`);
  if (positional.length > 1) problems.push('give at most one output folder');
  const has = (f) => names.includes(f);
  const exactlyOneMode = has('--online') !== has('--offline');

  if (has('--watchdog')) {
    // Internal: run.mjs --watchdog --online|--offline --run-id=<uuid> <outDir>.
    if (!has('--run-id') || positional.length !== 1 || !exactlyOneMode
      || ['--mg2', '--w1-tests', '--check-protection'].some(has)) {
      problems.push('--watchdog is internal: only --online|--offline, --run-id=<uuid> and the output folder are allowed');
    }
    return problems;
  }
  if (has('--run-id')) problems.push('--run-id is only used by the internal watchdog');
  if (has('--check-protection')) {
    if (names.length !== 1) problems.push('--check-protection is read-only and takes no other flags');
    return problems;
  }
  if (!exactlyOneMode) problems.push('choose exactly one protection mode: --online or --offline');
  if (has('--mg2') && has('--w1-tests')) problems.push('--mg2 and --w1-tests are separate sessions; give only one');
  if (has('--w1-tests') && has('--offline')) {
    problems.push('--w1-tests runs online only (verified two-layer protection); the offline window is not long enough for it');
  }
  return problems;
}

// ---- Plan and pins ----

const SAFE_PATH = /^[A-Za-z0-9_./-]+$/;
const TEST_FILE = /^backend\/test-db\/w1\/[A-Za-z]+\.w1db\.js$/;

// Structural rules of the allowlist; returns problems (empty = valid).
export function planProblems(plan = W1_TEST_PLAN, pins = PINNED_FILES) {
  const problems = [];
  const ids = plan.map((s) => s.id);
  if (new Set(ids).size !== ids.length) problems.push('step ids are not unique');
  if (plan[0]?.kind !== 'gate' || plan.filter((s) => s.kind === 'gate').length !== 1) {
    problems.push('the harness gate must be the first and only gate');
  }
  for (const s of plan) {
    const f = s.file;
    if (typeof f !== 'string' || !SAFE_PATH.test(f) || f.includes('..') || path.isAbsolute(f) || !f.startsWith(`${W1}/`)) {
      problems.push(`${s.id}: file must be a fixed path inside ${W1}/`);
    }
    if (/pending\.w1db\.js$|\.localdb\.js$/.test(f)) problems.push(`${s.id}: ${f} is never allowed`);
    if (s.kind === 'test' && !TEST_FILE.test(f)) problems.push(`${s.id}: a test step must be one ${W1}/<name>.w1db.js file`);
    if (!['gate', 'script', 'test'].includes(s.kind)) problems.push(`${s.id}: unknown kind ${s.kind}`);
    if (s.kind !== 'test' && !(s.passLine instanceof RegExp)) problems.push(`${s.id}: a script needs its pass line`);
    if (!Number.isInteger(s.timeoutMs) || s.timeoutMs <= 0 || s.timeoutMs > 30 * MIN) problems.push(`${s.id}: timeout out of range`);
    if (s.needs && ids.indexOf(s.needs) < 0) problems.push(`${s.id}: needs unknown step ${s.needs}`);
    if (s.needs && ids.indexOf(s.needs) > ids.indexOf(s.id)) problems.push(`${s.id}: needs a later step`);
    if (!pins[f]) problems.push(`${s.id}: ${f} is not pinned`);
  }
  for (const [f, h] of Object.entries(pins)) {
    if (!SAFE_PATH.test(f) || f.includes('..') || path.isAbsolute(f)) problems.push(`pinned path not allowed: ${f}`);
    if (!/^[0-9a-f]{64}$/.test(h)) problems.push(`pin for ${f} is not a SHA-256`);
  }
  return problems;
}

// Every pinned file must exist and match its SHA-256; returns problems.
export function pinProblems(repo, pins = PINNED_FILES) {
  const problems = [];
  for (const [rel, expected] of Object.entries(pins)) {
    let bytes;
    try { bytes = fs.readFileSync(path.join(repo, rel)); } catch { problems.push(`${rel}: missing`); continue; }
    const actual = textSha256(bytes);
    if (actual !== expected) problems.push(`${rel}: SHA-256 ${actual.slice(0, 16)}… is not the reviewed ${String(expected).slice(0, 16)}…`);
  }
  return problems;
}

// Called by run.mjs before Docker starts. Throws (StepError) on any problem.
export function prepareW1Tests(repo) {
  const problems = [...planProblems(), ...pinProblems(repo)];
  if (problems.length) throw new StepError(`W1 test plan: ${problems.join('; ')}`);
  return { steps: W1_TEST_PLAN.map((s) => s.id), pinnedFiles: Object.keys(PINNED_FILES).length };
}

// ---- Child processes ----

const ENV_ALLOW = ['PATH', 'PATHEXT', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP'];
export const RUN_TAG = /^[0-9a-f]{8}$/;

// Only the variables a Node process needs on Windows, plus the run tag the
// helpers put into application_name and fake e-mail addresses.
export function cleanChildEnv(parentEnv, runTag) {
  if (!RUN_TAG.test(runTag)) throw new StepError('W1 tests: invalid run tag');
  const env = {};
  for (const [k, v] of Object.entries(parentEnv)) {
    if (ENV_ALLOW.includes(k.toUpperCase()) && typeof v === 'string') env[k] = v;
  }
  env.W1_TEST_RUN = runTag;
  return env;
}

// node arguments for one step (absolute paths; nothing is globbed).
export function stepArgs(step, repo, dir) {
  const file = path.join(repo, step.file);
  if (step.kind === 'test') return ['--test', '--test-concurrency=1', '--test-reporter=tap', file];
  return [file, ...(step.inputs ?? []).map((f) => path.join(dir, f)), ...(step.outputs ?? []).map((f) => path.join(dir, f))];
}

// Counts from the TAP reporter's closing lines ("# tests 12" ...).
export function parseTapSummary(text) {
  const out = {};
  for (const k of ['tests', 'suites', 'pass', 'fail', 'cancelled', 'skipped', 'todo']) {
    const m = text.match(new RegExp(`^# ${k} (\\d+)\\s*$`, 'm'));
    out[k] = m ? Number(m[1]) : null;
  }
  return out;
}

// Decides one step's outcome. A test file passes only if it ran at least one
// test and every test passed (no fail, cancelled, skipped or todo).
export function evaluateStep(step, run) {
  if (run.timedOut) return { ok: false, reason: `timed out after ${Math.round(step.timeoutMs / 1000)} s` };
  if (run.error) return { ok: false, reason: `could not run: ${run.error}` };
  if (step.kind === 'test') {
    const s = parseTapSummary(run.stdout);
    const ok = run.exit === 0 && s.tests > 0 && s.pass === s.tests && s.fail === 0
      && s.cancelled === 0 && s.skipped === 0 && s.todo === 0;
    return { ok, reason: ok ? 'all tests passed' : `exit ${run.exit}; ${s.pass}/${s.tests} passed, ${s.fail} failed`, summary: s };
  }
  const ok = run.exit === 0 && step.passLine.test(run.stdout);
  return { ok, reason: ok ? 'pass line printed, exit 0' : `exit ${run.exit}; pass line ${step.passLine.test(run.stdout) ? 'printed' : 'missing'}` };
}

function killTree(child) {
  if (!child?.pid) return;
  const tk = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
  const r = spawnSync(tk, ['/PID', String(child.pid), '/T', '/F'], { encoding: 'utf8', timeout: 30000, windowsHide: true });
  if (r.status !== 0) { try { child.kill(); } catch { /* already gone */ } }
}

const TAIL_BYTES = 256 * 1024;

// Runs one step as a child process. Output goes to <dir>/<id>.log; the last
// 256 KB of standard output are kept for evaluateStep. Killed (with its own
// child processes) on timeout or as soon as isRunning() turns false.
export function runStepProcess(step, { repo, dir, env, isRunning }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const logFile = path.join(dir, `${step.id}.log`);
    const fd = fs.openSync(logFile, 'w');
    let tail = '';
    let timedOut = false;
    let stoppedBySafety = false;
    let error = null;
    let child;
    try {
      child = spawn(process.execPath, stepArgs(step, repo, dir),
        { cwd: path.join(repo, 'backend'), env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      fs.closeSync(fd);
      resolve({ exit: null, error: e.message, stdout: '', ms: 0, timedOut, stoppedBySafety });
      return;
    }
    child.stdout.on('data', (d) => { fs.writeSync(fd, d); tail = (tail + d.toString('utf8')).slice(-TAIL_BYTES); });
    child.stderr.on('data', (d) => { fs.writeSync(fd, d); });
    const poll = setInterval(() => {
      if (!stoppedBySafety && !isRunning()) { stoppedBySafety = true; killTree(child); }
    }, 1000);
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, step.timeoutMs);
    child.on('error', (e) => { error = e.message; });
    child.on('close', (code) => {
      clearInterval(poll);
      clearTimeout(timer);
      fs.closeSync(fd);
      resolve({ exit: code, error, stdout: tail, ms: Date.now() - started, timedOut, stoppedBySafety });
    });
  });
}

// ---- The hook body ----

const SETTLE_MS = 90 * 1000;
const SETTLE_POLL_MS = 5000;

// Runs the plan while W1 is applied. ctx: { repo, out, log, report, isRunning,
// alive, readOnly, runTag } (alive/readOnly come from mg2.mjs). Optional for
// database-free unit tests: runStep, env, sleep, settleMs.
export async function runW1Tests(ctx) {
  const { repo, out, log, report, isRunning, alive, readOnly, runTag } = ctx;
  const runStep = ctx.runStep ?? runStepProcess;
  const sleep = ctx.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const result = { runTag, plan: W1_TEST_PLAN.map((s) => s.id), steps: [], failed: [], skipped: [], completed: false };
  report.w1Tests = result;
  const dir = path.join(out, 'w1tests');
  fs.mkdirSync(dir, { recursive: true });

  // The files must still be the reviewed ones at the moment they run.
  const changed = [...planProblems(), ...pinProblems(repo)];
  log('W1 tests: plan and SHA-256 pins re-checked', changed.length === 0, changed.length ? changed : `${Object.keys(PINNED_FILES).length} files match`);
  if (changed.length) throw new StepError(`W1 test files changed since the session started: ${changed.join('; ')}`);
  const env = cleanChildEnv(ctx.env ?? process.env, runTag);

  const failed = new Set();
  let gateFailed = false;
  for (const step of W1_TEST_PLAN) {
    if (gateFailed || (step.needs && failed.has(step.needs))) {
      const why = gateFailed ? 'harness gate failed' : `${step.needs} failed`;
      result.skipped.push(step.id);
      log(`W1 tests: ${step.id} skipped`, false, why);
      continue;
    }
    alive();
    const run = await runStep(step, { repo, dir, env, isRunning });
    if (run.stoppedBySafety || !isRunning()) {
      throw new StepError(`Supabase stopped while W1 test step ${step.id} was running`);
    }
    const ev = evaluateStep(step, run);
    result.steps.push({ id: step.id, file: step.file, ok: ev.ok, reason: ev.reason, exit: run.exit, ms: run.ms, summary: ev.summary });
    log(`W1 tests: ${step.id}`, ev.ok, { file: step.file, reason: ev.reason, ...(ev.summary ? { summary: ev.summary } : {}), log: `w1tests/${step.id}.log` });
    if (!ev.ok) {
      failed.add(step.id);
      result.failed.push(step.id);
      if (step.kind === 'gate') gateFailed = true;
    }
  }

  // Before the rollback: test sessions closed and no open transactions (the
  // helpers' 60 s idle-in-transaction backstop ends abandoned ones).
  const end = Date.now() + (ctx.settleMs ?? SETTLE_MS);
  let state;
  for (;;) {
    alive();
    state = await readOnly(async (q) => (await q(`SELECT
        count(*) FILTER (WHERE application_name LIKE 'w1-test-%')::int AS test_sessions,
        count(*) FILTER (WHERE state LIKE 'idle in transaction%')::int AS open_transactions
      FROM pg_stat_activity WHERE pid <> pg_backend_pid()`))[0]);
    if (state.test_sessions === 0 && state.open_transactions === 0) break;
    if (Date.now() > end) break;
    await sleep(SETTLE_POLL_MS);
  }
  const settled = state.test_sessions === 0 && state.open_transactions === 0;
  log('W1 tests: sessions closed before the rollback', settled, state);
  if (!settled) throw new StepError(`test sessions or open transactions remain after the W1 tests (${JSON.stringify(state)})`);

  // Fake logins live in auth, which the data fingerprint does not cover.
  const fake = await readOnly(async (q) => (await q(
    "SELECT count(*)::int AS n FROM auth.users WHERE email LIKE 'w1-test-%@example.test'"))[0].n);
  result.leftoverFakeLogins = fake;
  log('W1 tests: no fake test logins left in auth.users', fake === 0, `${fake} left`);
  if (fake !== 0) {
    report.blockers.push(`${fake} fake W1 test login(s) left in auth.users (local only); the W1 rollback still runs, but the local database is not at its baseline until they are removed (db reset needs separate approval)`);
  }
  result.completed = true;
  return result;
}
