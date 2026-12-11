// W1 local database tests as a protected session (run.mjs --online --w1-tests).
// Added 2026-12-09 (Step A of the W1 test preparation). NOT YET RUN.
//
// What it does: run.mjs runs the full MG-2 sequence (mg2.mjs) and calls
// runW1Tests() through mg2's afterRollbackDryRun hook, i.e. after the W1
// migration has been applied (and its V1-V5 / D2 checks and the rollback dry
// run have passed) and BEFORE step 4. Step 4 then applies the reviewed W1
// rollback and requires E3 = E0 (schema restored); since 2026-12-10 (D-5,
// C3, approved) the session then ends with the verified rebuild
// (rebuild.mjs, run by run.mjs through mg2's afterRollback hook), which
// replaces D4 = D0 (not claimed). Nothing in this file runs `db reset`.
//
// Safety rules enforced in this file:
//   - Only the steps in W1_TEST_PLAN (Session 3, --w1-tests),
//     W1_FIXTURE_PLAN (Session 4, --w1-fixtures; G3 round 2) or
//     W1_PUBLISH_PLAN (Session 5, --w1-publish; 2026-12-11) run, in that
//     order, each named explicitly (no globbing). pending.w1db.js (TODO list) and the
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
//   - Output goes to <outDir>/w1tests/ (git-ignored). Database passwords
//     are the CLI defaults inside helpers.js and are never printed.
//   - The last step (kind `stack`, added 2026-12-09 for G2 of the W1
//     full-stack plan, revised after the G3 review, not yet run) runs
//     through w1stack.mjs: it reads the local CLI keys in memory, hands them
//     to the test over IPC only, scans and redacts all of its output and
//     checks that PostgREST/GoTrue are quiet. Since 2026-12-10 (C3) it no
//     longer removes this run's Auth rows: they are recorded as evidence and
//     removed by the verified rebuild. See w1stack.mjs.
//   - Every step process is registered (active-step.json in the output
//     folder: PID, session PID, file, start and spawn time) while it runs.
//     If Supabase must stop, the session terminates its step processes first
//     (terminateActiveSteps); when the watchdog trips, it terminates the
//     registered process through a handle after checking its identity
//     (killRecordedStep). Only that one process is ever terminated, always
//     through a process handle (no taskkill /T; design of 2026-12-11); its
//     own child processes end with its job and a read-only check reports
//     any survivor (SAFETY). A termination counts only once the exit is
//     confirmed; otherwise the session reports a safety failure. The
//     watchdog ends with the session process (it is in the session's job),
//     so it cannot act after a session crash (P1, D-1).
//   - The installed versions of the packages the stack test runs are pinned
//     (PINNED_PACKAGES) and checked with the file pins.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATION, ROLLBACK, StepError } from './mg2.mjs';
import { createStackOps, descendantProblem, redactSecrets, runStackStep } from './w1stack.mjs';

const MIN = 60 * 1000;
const W1 = 'backend/test-db/w1';

// The explicit allowlist, in run order. kind: gate (must pass, else nothing
// else runs), script (a W1 check script), test (one node:test file), stack
// (the one full-stack node:test file, always last; see w1stack.mjs).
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
  { id: 'stack', kind: 'stack', file: `${W1}/stack.w1db.js`, timeoutMs: 10 * MIN },
].map((s) => Object.freeze(s)));

// Session 4 (D-3, G3 round 2, 2026-12-10; run.mjs --online --w1-fixtures;
// NOT YET RUN): the harness gate, then the fault fixtures and W-T1-j
// (faultFixtures.w1db.js), then the checker tests W-C-c..e, CK-6 and CK-4
// (checkerFixtures.w1db.js, added 2026-12-11). Destructive (scratch schemas,
// fixture copies, one committed control save); like Session 3 it ends with
// the W1 rollback and the verified rebuild.
export const W1_FIXTURE_PLAN = Object.freeze([
  W1_TEST_PLAN[0],
  { id: 'faultFixtures', kind: 'test', file: `${W1}/faultFixtures.w1db.js`, timeoutMs: 10 * MIN },
  { id: 'checkerFixtures', kind: 'test', file: `${W1}/checkerFixtures.w1db.js`, timeoutMs: 10 * MIN },
].map((s) => Object.freeze(s)));
// Session 5 (D-2 end-to-end publish; run.mjs --online --w1-publish; written
// 2026-12-11, NOT YET RUN): the harness gate, then one stack step running
// publish.w1db.js through w1stack.mjs (the same key handover, guard, socket
// audit, redaction, quiet check and Auth evidence as the Session 3 stack
// step; guard profile 'publish'). Like Sessions 3 and 4 it ends with the W1
// rollback and the verified rebuild.
export const W1_PUBLISH_PLAN = Object.freeze([
  W1_TEST_PLAN[0],
  { id: 'publish', kind: 'stack', file: `${W1}/publish.w1db.js`, timeoutMs: 10 * MIN },
].map((s) => Object.freeze(s)));
export const W1_PLANS = Object.freeze({ tests: W1_TEST_PLAN, fixtures: W1_FIXTURE_PLAN, publish: W1_PUBLISH_PLAN });

// SHA-256 of every plan file and every repository file they import (text
// with LF line endings, see textSha256). Reviewed 2026-12-09. Any change to
// these files needs a new review and an updated pin here. Step D (2026-12-09,
// reviewed; Session 2 passed): new pins for catalog, transactions,
// staffAndGuards and concurrency. STACK (2026-12-09, G2): new pins for
// stack.w1db.js, stackHelpers.js and the four backend files the stack test
// runs (store, staff route, auth middleware). G2 remediation (2026-12-09,
// awaiting a new G3 review): new pins for stack.w1db.js and stackHelpers.js
// only; the four backend files are unchanged (same pins); every other pin
// unchanged.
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
  'backend/test-db/w1/stack.w1db.js': '6779d63df7eec13e50a9c4935cc9151cbda6bc4780811197e4026d0a31b05a67',
  // Imported by the files above.
  'backend/test-db/w1/helpers.js': '40a1ed65dc334c186630319fbbef2b680246888103de7a2fba5e250e6fb73022',
  'backend/test-db/w1/scripts/inventorySpec.mjs': '96366ec1d0836d564b1ffd7818b9f7b8cba9f8ef01f9eda7728d9cb2ea5a6f7c',
  'backend/test-db/localTarget.js': '4b76bdfcf62ec21588a392dca64d0344123b64a8440733918ef4edad77acc3d2',
  'backend/services/websiteCms.js': '2e8a8a64e1448557c7dc1551662dc1c4c1c3293ca2c2335320e5d309faa88158',
  'src/data/siteContent.js': '0efaeca0300a5c91e2af231f8f5d0be40ef32aae2be51727667a8b6efd6e5e3a',
  // Imported by stack.w1db.js (directly or through the files below).
  // stackHelpers.js re-pinned 2026-12-11 (Session 5: guard profile
  // 'publish'; the stack profile's rules are unchanged).
  'backend/test-db/w1/stackHelpers.js': '487ed3c8d2195cf513eadd24afac51c6ca152e19b917f72c16d2ad710b7fb22d',
  'backend/services/websiteContentStore.js': 'e8d9f6b2764d42438527f2fcb3e05e73571eb303f3f2015fd0aaca467ea7b073',
  'backend/routes/staff.js': 'c142013b1ec2bf69b0247a4182914c169b9757e82d8975f00e769c0c17d4c089',
  'backend/middleware/requireAuth.js': 'b6725caecc467ecc5b2b10efa1b2949fe372e2e48e2a281090e8863cf0e8dac7',
  'backend/middleware/requireAdmin.js': 'f104e2d90438382528fbcbb64ffd7163b297d18a3d4b7e052f28d7ea09823697',
  // Session 4 (W1_FIXTURE_PLAN; G3 round 2, 2026-12-10, awaiting review).
  'backend/test-db/w1/faultFixtures.w1db.js': '1a2b1a35b808bc38bd1abeaa9ab412a3ab26758021a0f931f4a36ad0505c041b',
  'backend/test-db/w1/fixtureSource.js': '9dfcefc4b0eaf6a0ac08df1eeee2f94090e45e958d89854a0946d88c5c986621',
  // Session 4 checker tests (W-C-c..e, CK-6, CK-4; 2026-12-11).
  'backend/test-db/w1/checkerFixtures.w1db.js': '4efed9c15f970d751b92fbeb60088c22cd7111ee343cd2cb3426f2e03389993a',
  'backend/test-db/w1/checkerFixtureSource.js': '599aa79275b1ee6ee41da9c894bc10123f14a43d5941532848e9f6709b4669e5',
  // Session 5 (W1_PUBLISH_PLAN, D-2 end-to-end publish; 2026-12-11): the
  // test file and the website routes it runs (the store, staff route,
  // middleware, websiteCms.js and src/data/siteContent.js are pinned above).
  'backend/test-db/w1/publish.w1db.js': 'b72c0ffef699df5378e07a91411620f28ba73ebe1fa72f5df1e45f36ccad7e98',
  'backend/routes/websiteAdmin.js': 'a2f033c60604cce650271b0b0647570d9ac1abf7dcfc816171d852c8c1d63fba',
  'backend/routes/websitePublic.js': '551259e658be898f0ed5e963fe4bbcf1e678c9c798868250f401d45b5183a53d',
  'backend/services/websiteCreatorLabels.js': 'c4f82b25382ef194db3815e8c350575fd3f166c7f7a617b9cc4af18c1a4e3919',
});

// The W1 SQL itself is pinned in mg2.mjs (reused, not copied) and checked by
// prepareMg2(), which run.mjs calls for --w1-tests as well.
export const SQL_PINS = Object.freeze({ migration: MIGRATION, rollback: ROLLBACK });

// Exact installed versions (backend/node_modules) of the packages whose
// request and connection behaviour the stack test and its guard rely on
// (request shapes observed with these versions, see w1stack.test.mjs). A
// version check, not a content hash: node_modules is not in the repository,
// and hashing every installed file is not practical. No nested copy of a
// Supabase package is allowed (it would bypass the checked version).
export const PINNED_PACKAGES = Object.freeze({
  '@supabase/supabase-js': '2.119.0',
  '@supabase/postgrest-js': '2.119.0',
  '@supabase/auth-js': '2.119.0',
  express: '5.3.0',
  pg: '8.23.1',
  // Session 5: the public website router's rate limiter (websitePublic.js).
  'express-rate-limit': '8.7.4',
});

export function packageProblems(repo, pins = PINNED_PACKAGES) {
  const problems = [];
  for (const [name, version] of Object.entries(pins)) {
    let actual = null;
    try { actual = JSON.parse(fs.readFileSync(path.join(repo, 'backend', 'node_modules', ...name.split('/'), 'package.json'), 'utf8')).version; } catch { /* missing */ }
    if (actual !== version) problems.push(`package ${name}: installed ${actual ?? 'nothing'}, reviewed ${version}`);
  }
  if (fs.existsSync(path.join(repo, 'backend', 'node_modules', '@supabase', 'supabase-js', 'node_modules', '@supabase'))) {
    problems.push('package @supabase/supabase-js has its own nested @supabase packages');
  }
  return problems;
}

// Pins are taken over the text with CRLF normalised to LF: with
// core.autocrlf=true, Git rewrites these files' line endings on checkout,
// which must not count as a change (JavaScript treats CRLF and LF alike,
// including inside template literals). Any other byte difference still does.
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
export const textSha256 = (buf) => sha256(Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n'), 'utf8'));

// ---- Arguments (all run.mjs modes) ----

// --mg2 is retired (G3 round 2, 2026-12-10): --w1-tests runs the whole MG-2
// sequence; it stays a known flag only to give a clear refusal.
// --w1-fixtures (Session 4), --r0 (the first verification rebuild) and
// --resolve-session (the interrupted-session route) added the same day.
const KNOWN_FLAGS = new Set(['--online', '--offline', '--mg2', '--w1-tests', '--w1-fixtures', '--w1-publish', '--rebuild', '--r0',
  '--resolve-session', '--watchdog', '--check-protection']);
// --w1-publish (Session 5) added 2026-12-11.
const SESSIONS = ['--w1-tests', '--w1-fixtures', '--w1-publish', '--rebuild', '--r0'];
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
      || ['--mg2', ...SESSIONS, '--resolve-session', '--check-protection'].some(has)) {
      problems.push('--watchdog is internal: only --online|--offline, --run-id=<uuid> and the output folder are allowed');
    }
    return problems;
  }
  if (has('--run-id')) problems.push('--run-id is only used by the internal watchdog');
  if (has('--check-protection')) {
    if (names.length !== 1) problems.push('--check-protection is read-only and takes no other flags');
    return problems;
  }
  if (has('--resolve-session')) {
    if (names.length !== 1) problems.push('--resolve-session is a route of its own (read-only checks, no protection mode) and takes no other flags');
    return problems;
  }
  if (has('--mg2')) problems.push('--mg2 is retired (2026-12-10): use --online --w1-tests (separately approved), which runs the whole MG-2 sequence');
  if (!exactlyOneMode) problems.push('choose exactly one protection mode: --online or --offline');
  const sessions = SESSIONS.filter(has);
  if (sessions.length > 1) problems.push(`${sessions.join(', ')} are separate sessions; give only one`);
  for (const f of sessions) {
    if (has('--offline')) problems.push(`${f} runs online only (verified two-layer protection)`);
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
  if (plan.filter((s) => s.kind === 'stack').length > 1 || plan.slice(0, -1).some((s) => s.kind === 'stack')) {
    problems.push('the stack step must be the last and only stack step');
  }
  for (const s of plan) {
    const f = s.file;
    if (typeof f !== 'string' || !SAFE_PATH.test(f) || f.includes('..') || path.isAbsolute(f) || !f.startsWith(`${W1}/`)) {
      problems.push(`${s.id}: file must be a fixed path inside ${W1}/`);
    }
    if (/pending\.w1db\.js$|\.localdb\.js$/.test(f)) problems.push(`${s.id}: ${f} is never allowed`);
    const isTest = s.kind === 'test' || s.kind === 'stack';
    if (isTest && !TEST_FILE.test(f)) problems.push(`${s.id}: a test step must be one ${W1}/<name>.w1db.js file`);
    if (!['gate', 'script', 'test', 'stack'].includes(s.kind)) problems.push(`${s.id}: unknown kind ${s.kind}`);
    if (!isTest && !(s.passLine instanceof RegExp)) problems.push(`${s.id}: a script needs its pass line`);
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
// plan: W1_TEST_PLAN (Session 3), W1_FIXTURE_PLAN (Session 4) or
// W1_PUBLISH_PLAN (Session 5).
export function prepareW1Tests(repo, plan = W1_TEST_PLAN) {
  const problems = [...planProblems(plan), ...pinProblems(repo), ...packageProblems(repo)];
  if (problems.length) throw new StepError(`W1 test plan: ${problems.join('; ')}`);
  return { steps: plan.map((s) => s.id), pinnedFiles: Object.keys(PINNED_FILES).length,
    pinnedPackages: Object.keys(PINNED_PACKAGES).length };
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
  // In-process (no test sub-process), so the file can use the IPC channel.
  if (step.kind === 'stack') return ['--test', '--test-isolation=none', '--test-concurrency=1', '--test-reporter=tap', file];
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
  if (step.kind === 'test' || step.kind === 'stack') {
    const s = parseTapSummary(run.stdout);
    const ok = run.exit === 0 && s.tests > 0 && s.pass === s.tests && s.fail === 0
      && s.cancelled === 0 && s.skipped === 0 && s.todo === 0;
    const other = [['skipped', s.skipped], ['cancelled', s.cancelled], ['todo', s.todo]].filter(([, n]) => n !== 0).map(([k, n]) => `, ${n} ${k}`).join('');
    return { ok, reason: ok ? 'all tests passed' : `exit ${run.exit}; ${s.pass}/${s.tests} passed, ${s.fail} failed${other}`, summary: s };
  }
  const ok = run.exit === 0 && step.passLine.test(run.stdout);
  return { ok, reason: ok ? 'pass line printed, exit 0' : `exit ${run.exit}; pass line ${step.passLine.test(run.stdout) ? 'printed' : 'missing'}` };
}

// ---- Termination (approved design of 2026-12-11; replaces taskkill /T) ----
//
// Only the step process this session started is ever terminated, and only
// through the process handle Node holds for it (stable: Windows does not
// reuse a PID while a handle to the process is open). Nothing is selected by
// parent PID and no process tree is walked (no taskkill /T anywhere).
// The step's own child processes are ended by Windows: libuv (1.52.1) puts
// every non-detached child of a Node process into that process's job object
// (KILL_ON_JOB_CLOSE, handle held only by that process), so when the step
// process ends its job closes and its non-detached children end, and so on
// down the tree. NOT covered (stated, not hidden): detached children,
// children of non-Node programs (the job allows silent breakaway), a child
// whose job assignment failed (libuv assigns after CreateProcess and ignores
// ACCESS_DENIED), and processes started through services. After every
// abnormal end a read-only check looks for such survivors (checkDescendants);
// any survivor, error or time-out is a SAFETY result (VOID, REBUILD-REQUIRED)
// and nothing is terminated.

// Forced: TerminateProcess on the handle Node holds (libuv uv__kill maps
// SIGTERM/SIGKILL to it). Once the exit was seen Node has dropped the handle
// and kill() does nothing, so it can never reach another process.
function forceKill(child) {
  try { child?.kill(); } catch { /* already gone */ }
}

// Graceful request: taskkill /PID <pid> without /T and without /F. Sent only
// while the exit has not been seen (Node still holds the handle) and run
// synchronously: this process cannot handle the exit, and so cannot close
// the handle, until taskkill has returned, so the PID stays pinned for the
// whole call. A hidden console Node process has no window to close, so in
// practice this phase is a wait in which a finishing step can still exit by
// itself (libuv gives a child with windowsHide and no inherited stdio its own
// windowless console, CREATE_NO_WINDOW; the request cannot reach another
// process's console window).
export const GRACE_REQUEST_MS = 5000;
function gracefulRequest(child, info, timeoutMs) {
  if (info.exited || !Number.isInteger(child?.pid)) return;
  const tk = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
  spawnSync(tk, ['/PID', String(child.pid)], { stdio: 'ignore', timeout: Math.max(1, Math.min(GRACE_REQUEST_MS, timeoutMs)), windowsHide: true });
}

// The handling above depends on libuv internals of these exact versions
// (job object per Node process, kill() as TerminateProcess on the held
// handle, exit callback before the handle is closed), read in the source on
// 2026-12-11. W1 sessions refuse any other runtime (run.mjs).
export const REVIEWED_RUNTIME = Object.freeze({ node: 'v26.13.0', uv: '1.52.1' });
export function runtimeProblem(versions = { node: process.version, uv: process.versions.uv }) {
  if (versions?.node === REVIEWED_RUNTIME.node && versions?.uv === REVIEWED_RUNTIME.uv) return null;
  return `W1 sessions run only on Node ${REVIEWED_RUNTIME.node} with libuv ${REVIEWED_RUNTIME.uv} (the versions whose process `
    + `handling was checked); this is Node ${versions?.node} with libuv ${versions?.uv}`;
}

// ---- Descendant check (session side, read-only; nothing is terminated) ----

// Processes linked to the ended step process: direct children (parent PID =
// the step's, started between fromMs and toMs, i.e. during the step's life),
// then, level by level, processes whose parent is an already linked process
// and that started at or after that parent (an earlier start means the
// parent PID belongs to an older process that used the same number; the way
// Microsoft documents to detect a reused parent PID). Pure function.
// Limitation: a process whose whole parent chain has already ended cannot be
// linked (Windows keeps no record of an ended parent).
export function findSurvivors(rows, { pid, fromMs, toMs }) {
  const valid = rows.filter((r) => r && Number.isInteger(r.pid) && r.pid > 0 && r.pid !== pid
    && Number.isInteger(r.ppid) && Number.isFinite(r.creationMs));
  const found = new Map();
  for (const r of valid) {
    if (r.ppid === pid && r.creationMs >= fromMs && r.creationMs <= toMs) found.set(r.pid, r);
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const r of valid) {
      const parent = found.get(r.ppid);
      if (!found.has(r.pid) && parent && r.creationMs >= parent.creationMs) { found.set(r.pid, r); grew = true; }
    }
  }
  return [...found.values()].sort((a, b) => a.creationMs - b.creationMs || a.pid - b.pid);
}

// One read-only process list (Win32_Process: PID, parent PID, start time,
// name, thread count; no command lines), only processes started at or after
// fromMs (every descendant of the step started after it). Rejects on any
// problem (fail closed). The PowerShell process has its own 15 s limit (a
// kill after its exit, e.g. when this event loop was blocked by a
// synchronous stop, does nothing).
const SNAPSHOT_SCRIPT = `
$ErrorActionPreference = 'Stop'
$from = [int64]$env:BW_FROM_MS
$rows = @(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,Name,ThreadCount -OperationTimeoutSec 10 | ForEach-Object {
  if ($_.CreationDate) {
    $c = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()
    if ($c -ge $from) {
      $t = -1; if ($null -ne $_.ThreadCount) { $t = [int]$_.ThreadCount }
      [ordered]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; creationMs = $c; name = [string]$_.Name; threads = $t }
    }
  }
})
ConvertTo-Json -InputObject $rows -Compress
`;
export const SNAPSHOT_TIMEOUT_MS = 15000;
const validRow = (r) => r !== null && typeof r === 'object' && Number.isInteger(r.pid) && r.pid > 0
  && Number.isInteger(r.ppid) && r.ppid >= 0 && Number.isSafeInteger(r.creationMs) && typeof r.name === 'string'
  && Number.isInteger(r.threads) && r.threads >= -1;
export function listProcessRows({ fromMs, spawnFn = spawn, powershell = 'powershell.exe', timeoutMs = SNAPSHOT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    if (!Number.isSafeInteger(fromMs)) { reject(new Error('invalid start of the window')); return; }
    const env = {};
    for (const [k, v] of Object.entries(process.env)) if (ENV_ALLOW.includes(k.toUpperCase()) && typeof v === 'string') env[k] = v;
    env.BW_FROM_MS = String(fromMs);
    let out = '';
    let ps;
    try {
      ps = spawnFn(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SNAPSHOT_SCRIPT, 'utf16le').toString('base64')],
        { env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: timeoutMs, killSignal: 'SIGKILL' });
    } catch { reject(new Error('the process list could not be started')); return; }
    ps.stdout.on('data', (d) => { out += d.toString('utf8'); });
    ps.on('error', () => reject(new Error('the process list could not be started')));
    ps.on('close', (code) => {
      try {
        if (code !== 0) throw new Error(`exit ${code}`);
        const rows = JSON.parse(out.trim());
        if (!Array.isArray(rows) || !rows.every(validRow)) throw new Error('unexpected rows');
        resolve(rows);
      } catch (e) { reject(new Error(`the process list gave no readable result (${e.message})`)); }
    });
  });
}

// After an abnormal end of a step: are processes started under it still
// running? First list at once; only if it links any running process
// (threads > 0; a process without threads has ended and is only waiting for
// its last handle to close), a second list about gapMs later, and only the
// processes still present with the same start time count. Never terminates
// anything. ok: true only if no survivor was found and both lists (or the
// one needed) were read. Limitation: not complete (see findSurvivors); the
// C2 leftover check of the next session and D-1 are the backstops.
export const DESCENDANT_GAP_MS = 5000;
const brief = (r) => ({ pid: r.pid, ppid: r.ppid, name: r.name.slice(0, 64), creationMs: r.creationMs });
export async function checkDescendants({ pid, fromMs, toMs, list = listProcessRows, gapMs = DESCENDANT_GAP_MS,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const window = { pid, fromMs, toMs };
  let first;
  try { first = await list({ fromMs }); } catch (e) {
    return { ok: false, window, snapshots: 0, survivors: [], error: String(e?.message ?? e).slice(0, 200) };
  }
  const linked = findSurvivors(first, { pid, fromMs, toMs }).filter((r) => r.threads !== 0);
  if (linked.length === 0) return { ok: true, window, snapshots: 1, survivors: [] };
  await sleep(gapMs);
  let second;
  try { second = await list({ fromMs }); } catch (e) {
    return { ok: false, window, snapshots: 1, survivors: linked.map(brief), error: String(e?.message ?? e).slice(0, 200) };
  }
  const still = linked.filter((r) => second.some((s) => s.pid === r.pid && s.creationMs === r.creationMs && s.threads !== 0));
  return { ok: still.length === 0, window, snapshots: 2, survivors: still.map(brief) };
}


// ---- Step process registry (session side and watchdog side) ----

// Step processes of this session that have not exited yet (Node holds their
// process handles, so their PIDs cannot be reused while they are listed).
const ACTIVE = new Map();

// Resolves true once the step process has exited ('exit' seen), false after
// ms without it.
function waitForExit(info, ms) {
  if (info.exited) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (v) => { clearTimeout(t); info.onExit.delete(onExit); resolve(v); };
    const onExit = () => done(true);
    const t = setTimeout(() => done(info.exited), ms);
    info.onExit.add(onExit);
  });
}

// Approved by the owner (D-4, 2026-12-10): 5 s graceful, 10 s forced.
export const TERMINATE_GRACE_MS = 5000;
export const TERMINATE_FORCE_MS = 10000;

// Session side, called BEFORE every Supabase stop (approved G3 sequencing,
// 2026-12-09; termination design of 2026-12-11): for each running step
// process, a graceful request (taskkill /PID without /T and /F, at most 5 s,
// inside the grace time), up to graceMs in all for its exit; then a forced
// termination on Node's handle (child.kill()), up to forceMs for its exit.
// The exit is verified by the 'exit' event of the process this session
// started (never assumed). The step's own child processes are not
// terminated here: Windows ends the non-detached ones with the step's job;
// runStepProcess then checks for survivors (read-only). Returns one result
// per process; exited: false means the exit could not be verified (the
// caller reports a SAFETY blocker). kill(child, force) is injectable for
// unit tests.
export async function terminateActiveSteps({ graceMs = TERMINATE_GRACE_MS, forceMs = TERMINATE_FORCE_MS, kill = null } = {}) {
  const out = [];
  for (const [child, info] of [...ACTIVE]) {
    if (info.exited) continue;
    info.terminatedBySession = true;
    const r = { step: info.stepId, pid: child.pid, exited: false, how: null };
    const t0 = Date.now();
    if (kill) { if (!info.exited) kill(child, false); } else gracefulRequest(child, info, graceMs);
    // At least 250 ms, so an exit that happened during the request is seen
    // before the forced step.
    if (await waitForExit(info, Math.max(250, graceMs - (Date.now() - t0)))) r.how = 'graceful';
    else {
      if (!info.exited) { if (kill) kill(child, true); else forceKill(child); }
      if (await waitForExit(info, forceMs)) r.how = 'forced';
    }
    r.exited = info.exited;
    out.push(r);
  }
  return out;
}

// active-step.json (B1 protocol, see tripGate.mjs). Exactly one of:
//   starting: { phase, sessionPid, stepId, file, startedAt } - written
//             BEFORE the trip check and the spawn (the PID is not known yet);
//   running:  { phase, pid, sessionPid, stepId, file, startedAt, spawnedAt }
//             (spawnedAt: right after the spawn returned, so the process was
//             created between startedAt and spawnedAt; added 2026-12-11).
// The "cleanup" record (the stack step's Auth cleanup) was removed on
// 2026-12-10 (C3): such a record now reads as invalid (fail closed).
const RECORD_KEYS = {
  starting: ['file', 'phase', 'sessionPid', 'startedAt', 'stepId'],
  running: ['file', 'phase', 'pid', 'sessionPid', 'spawnedAt', 'startedAt', 'stepId'],
};
const validRecord = (r) => r !== null && typeof r === 'object' && !Array.isArray(r)
  && Object.hasOwn(RECORD_KEYS, r.phase) && JSON.stringify(Object.keys(r).sort()) === JSON.stringify(RECORD_KEYS[r.phase])
  && Number.isInteger(r.sessionPid) && r.sessionPid > 0
  && Number.isInteger(r.startedAt) && r.startedAt > 0 && typeof r.stepId === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(r.stepId)
  && (r.phase !== 'running' || (Number.isInteger(r.pid) && r.pid > 0 && r.pid !== r.sessionPid
    && Number.isInteger(r.spawnedAt) && r.spawnedAt >= r.startedAt && r.spawnedAt - r.startedAt <= 10 * MIN))
  && typeof r.file === 'string' && r.file.length < 1024 && path.isAbsolute(r.file)
  && /\.(m?js)$/.test(r.file) && !/["\r\n\0]/.test(r.file);

export function writeStepRecord(file, record) {
  if (!validRecord(record)) throw new StepError('W1 tests: invalid step process record');
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(record));
  fs.renameSync(tmp, file);
}

// Read errors that can be momentary on Windows (another process, e.g. a
// virus scanner or the rename by the other side, holds the file).
const TRANSIENT_READ = new Set(['EBUSY', 'EPERM', 'EACCES', 'EAGAIN']);
export const RECORD_READ_ATTEMPTS = 10;
export const RECORD_READ_DELAY_MS = 100;
const waitSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// null: no record (confirmed by a second read); a valid record; or
// { invalid: true, reason } (fail closed). Momentary read errors and torn
// reads (text that is not JSON) are retried, at most `attempts` reads with
// `delayMs` between them (about 1 s in all by default); still failing after
// that is invalid, never "no record". Text that parses but is not an exact
// record is invalid at once (no retry). Unknown read errors are invalid at
// once. readFile and wait are injectable for unit tests.
export function readStepRecord(file, { attempts = RECORD_READ_ATTEMPTS, delayMs = RECORD_READ_DELAY_MS,
  readFile = fs.readFileSync, wait = waitSync } = {}) {
  let missing = 0;
  let last = 'unreadable';
  for (let i = 1; ; i += 1) {
    let text = null;
    try { text = readFile(file, 'utf8'); } catch (e) {
      if (e?.code === 'ENOENT') {
        missing += 1;
        if (missing >= 2) return null;
        last = 'missing';
      } else if (TRANSIENT_READ.has(e?.code)) last = `read error ${e.code}`;
      else return { invalid: true, reason: `read error ${typeof e?.code === 'string' ? e.code : 'unknown'}` };
    }
    if (text !== null) {
      missing = 0;
      let r;
      let parsed = false;
      try { r = JSON.parse(text); parsed = true; } catch { last = 'not JSON (possibly a torn read)'; }
      if (parsed) return validRecord(r) ? r : { invalid: true, reason: 'not an exact step process record' };
    }
    if (i >= attempts) return { invalid: true, reason: `${last} after ${attempts} attempts` };
    wait(delayMs);
  }
}
// Removes the record only if it is still one this caller wrote (match).
export function removeStepRecord(file, match, opts = {}) {
  const r = readStepRecord(file, opts);
  if (r && !r.invalid && match(r)) { try { fs.unlinkSync(file); } catch { /* already gone */ } }
}

// Watchdog side (it did not start the step, so it has no handle from the
// spawn): one PowerShell process FIRST OPENS A HANDLE to the recorded PID
// (Windows does not reuse a PID while a handle is open), then checks the
// process behind that handle, then terminates through the same handle
// (design of 2026-12-11; no taskkill, no tree):
//   - no process with that PID, or it exited before it could be opened:
//     the step process has exited (confirmed, nothing terminated);
//   - start time (read through the handle) later than spawnedAt + 1 s: the
//     PID was reused after the step process ended (confirmed, nothing
//     terminated); earlier than startedAt - 1 s: not this record's process
//     (NOT confirmed, nothing terminated);
//   - the opened process has already exited: confirmed, nothing terminated;
//   - otherwise its Win32_Process row must have the same start time (1 ms),
//     be node.exe, have the recorded session as parent and a command line
//     naming the step file; any mismatch: NOT confirmed, nothing terminated;
//   - match: a close request to its main window (CloseMainWindow; a hidden
//     console process has none, so this is in practice a wait; UNCONFIRMED
//     for other processes) and up to BW_STEP_GRACE_MS for the exit; then
//     Kill() (TerminateProcess on the same handle) and up to BW_STEP_FORCE_MS.
//     The exit is verified on the held handle (WaitForExit).
// startMs/exitMs (through the handle) are returned as evidence only. The
// step's child processes are not handled here (they end with the step's
// job; there is no watchdog-side descendant check). The watchdog awaits this
// BEFORE it stops Supabase (approved G3 sequencing, 2026-12-09).
// Limitation (static finding, 2026-12-11): the watchdog is a non-detached
// child of the session, so it is in the session's job and ends with the
// session; it cannot act after the session process dies (consistent with
// P1 and D-1). It runs this while the session is alive (a trip).
const KILL_SCRIPT = `
$ErrorActionPreference = 'Stop'
$o = [ordered]@{ found = $false; identity = $false; terminated = $false; confirmed = $false; how = ''; reason = ''; startMs = $null; exitMs = $null }
function Get-Inner($e) { while ($e.InnerException) { $e = $e.InnerException }; $e }
$h = $null
try {
  $procId = [int]$env:BW_STEP_PID; $parent = [int]$env:BW_STEP_PARENT; $file = $env:BW_STEP_FILE
  $started = [int64]$env:BW_STEP_STARTED; $spawned = [int64]$env:BW_STEP_SPAWNED
  $graceMs = [int]$env:BW_STEP_GRACE_MS; $forceMs = [int]$env:BW_STEP_FORCE_MS
  $gone = $null
  try { $h = [System.Diagnostics.Process]::GetProcessById($procId) } catch {
    if ((Get-Inner $_.Exception) -is [System.ArgumentException]) { $gone = 'no process with the recorded PID (the step process has exited); nothing was terminated' } else { throw }
  }
  if ($h) {
    try { $null = $h.Handle } catch {
      if ((Get-Inner $_.Exception) -is [System.InvalidOperationException]) { $gone = 'the process exited before it could be opened; nothing was terminated'; $h = $null } else { throw }
    }
  }
  if ($gone) { $o.confirmed = $true; $o.reason = $gone }
  else {
    $o.found = $true
    $startMs = ([DateTimeOffset]$h.StartTime).ToUnixTimeMilliseconds(); $o.startMs = $startMs
    if ($startMs -gt ($spawned + 1000)) { $o.confirmed = $true; $o.reason = 'the PID now belongs to a process started after the step process (the step process has exited); nothing was terminated' }
    elseif ($startMs -lt ($started - 1000)) { $o.reason = 'identity not confirmed: the process started before the step was registered; nothing was terminated' }
    elseif ($h.HasExited) {
      $o.confirmed = $true; $o.reason = 'the process has already exited; nothing was terminated'
      try { $o.exitMs = ([DateTimeOffset]$h.ExitTime).ToUnixTimeMilliseconds() } catch { }
    }
    else {
      $p = Get-CimInstance Win32_Process -Filter "ProcessId = $procId"
      if (-not $p) {
        if ($h.HasExited) { $o.confirmed = $true; $o.reason = 'the process exited during the check; nothing was terminated' }
        else { $o.reason = 'identity not confirmed: no process row; nothing was terminated' }
      }
      elseif ([Math]::Abs(([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds() - $startMs) -gt 1) { $o.reason = 'identity not confirmed: the process row does not describe the opened process; nothing was terminated' }
      elseif ($p.Name -ne 'node.exe') { $o.reason = 'identity not confirmed: not node.exe; nothing was terminated' }
      elseif ([int]$p.ParentProcessId -ne $parent) { $o.reason = 'identity not confirmed: another parent process; nothing was terminated' }
      elseif (-not ([string]$p.CommandLine).Contains($file)) { $o.reason = 'identity not confirmed: the command line does not name the step file; nothing was terminated' }
      else {
        $o.identity = $true
        try { if ($h.CloseMainWindow()) { $o.terminated = $true } } catch { }
        if ($h.WaitForExit($graceMs)) { $o.confirmed = $true; $o.how = 'graceful' }
        else {
          try { $h.Kill(); $o.terminated = $true } catch { }
          if ($h.WaitForExit($forceMs)) { $o.confirmed = $true; $o.how = 'forced' }
          else { $o.reason = 'the step process was still running after the forced termination' }
        }
        if ($o.confirmed) { try { $o.exitMs = ([DateTimeOffset]$h.ExitTime).ToUnixTimeMilliseconds() } catch { } }
      }
    }
  }
} catch { $o.reason = 'check failed: ' + (Get-Inner $_.Exception).GetType().Name }
$o | ConvertTo-Json -Compress
`;

export function killRecordedStep(record, { spawnFn = spawn, timeoutMs = 30000, powershell = 'powershell.exe',
  graceMs = TERMINATE_GRACE_MS, forceMs = TERMINATE_FORCE_MS } = {}) {
  return new Promise((resolve) => {
    if (!validRecord(record) || record.phase !== 'running') {
      resolve({ found: false, identity: false, terminated: false, confirmed: false, reason: 'the step process record is not valid; nothing was terminated' });
      return;
    }
    const env = {};
    for (const [k, v] of Object.entries(process.env)) if (ENV_ALLOW.includes(k.toUpperCase()) && typeof v === 'string') env[k] = v;
    Object.assign(env, { BW_STEP_PID: String(record.pid), BW_STEP_PARENT: String(record.sessionPid),
      BW_STEP_FILE: record.file, BW_STEP_STARTED: String(record.startedAt), BW_STEP_SPAWNED: String(record.spawnedAt),
      BW_STEP_GRACE_MS: String(Math.trunc(graceMs)), BW_STEP_FORCE_MS: String(Math.trunc(forceMs)) });
    let out = '';
    let done = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve({ pid: record.pid, step: record.stepId, ...r }); } };
    let ps;
    try {
      // Encoded, so no quoting of the script text can go wrong; the values
      // travel in environment variables, never inside the script.
      ps = spawnFn(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(KILL_SCRIPT, 'utf16le').toString('base64')],
        { env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      resolve({ pid: record.pid, step: record.stepId, found: false, identity: false, terminated: false, confirmed: false, reason: 'the check could not be started' });
      return;
    }
    const timer = setTimeout(() => {
      // The reason is recorded first: killing the check may emit 'close'.
      finish({ found: false, identity: false, terminated: false, confirmed: false, reason: `the check did not finish within ${timeoutMs / 1000} s` });
      try { ps.kill(); } catch { /* gone */ }
    }, timeoutMs);
    ps.stdout.on('data', (d) => { out += d.toString('utf8'); });
    ps.on('error', () => finish({ found: false, identity: false, terminated: false, confirmed: false, reason: 'the check could not be started' }));
    ps.on('close', () => {
      try {
        const r = JSON.parse(out.trim().split(/\r?\n/).pop());
        const bool = (v) => v === true;
        const ms = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
        // startMs/exitMs: read through the helper's handle; evidence only.
        finish({ found: bool(r.found), identity: bool(r.identity), terminated: bool(r.terminated), confirmed: bool(r.confirmed),
          how: r.how === 'graceful' || r.how === 'forced' ? r.how : null,
          reason: typeof r.reason === 'string' ? r.reason.slice(0, 200) : '', startMs: ms(r.startMs), exitMs: ms(r.exitMs) });
      } catch {
        finish({ found: false, identity: false, terminated: false, confirmed: false, reason: 'the check gave no readable result' });
      }
    });
  });
}

const TAIL_BYTES = 256 * 1024;
const SCAN_LIMIT_BYTES = 32 * 1024 * 1024;
const EXIT_WAIT_MS = 30000;
// After the step process has exited, how long its output pipes may stay open
// (normally they close at once). Longer means a process it started (a
// descendant) still holds them: pipesHeld, a SAFETY stop for the caller.
// Approved by the owner (D-4, 2026-12-10), with 5 s / 10 s below.
export const PIPE_WAIT_MS = 30000;

// The only message a stack child may send: exactly { type: 'ready' }, once.
const isReady = (m) => m !== null && typeof m === 'object' && !Array.isArray(m)
  && Object.keys(m).length === 1 && m.type === 'ready';

// Runs one step as a child process. Output goes to <dir>/<id>.log; the last
// 256 KB of standard output are kept for evaluateStep. Terminated on timeout
// or as soon as isRunning() turns false (TerminateProcess on Node's handle
// for this process only; its non-detached child processes end with its job);
// after such a kill the exit must be seen within exitWaitMs, otherwise the
// result says exitConfirmed: false (the caller treats that as a safety
// failure).
// descendants (2026-12-11): after an abnormal end (time-out, safety stop,
// termination by the session, failed registration, or isRunning() false at
// the exit, which also covers a termination by the watchdog) a read-only
// check (checkDescendants, injectable) looks for processes started under the
// step that are still running; the result waits for it (it runs alongside a
// Supabase stop, never before it). null after a normal end or when the exit
// was not seen. ok !== true is a SAFETY result for the caller (VOID,
// REBUILD-REQUIRED); nothing is terminated.
// registryFile: the record for the watchdog (B1 protocol, tripGate.mjs): the
// "starting" intent is written FIRST, THEN isRunning() is checked (in a
// session it also checks the watchdog's trip marker); if it is false the
// process is never started, the intent is withdrawn and the result says
// notStarted (the caller treats that as a safety stop). Intent, check, spawn
// and the "running" record (with the PID) happen in one synchronous run.
// pipesHeld: the process exited but its output pipes stayed open for
// pipeWaitMs (a descendant may still run; it is never terminated by PID,
// see the C2 note in backend/test-db/w1/README.md); the caller treats that
// as a safety stop. Covers inherited output only (the node:test runner's
// test-file process has its own pipes to the runner). The response is
// tested with a fake process (spawnFn, unit tests only).
// Stack step only (w1stack.mjs):
//   - message: sent once over an IPC channel, only after the child sends
//     exactly { type: 'ready' }; the reference is dropped right after
//     sending. Any other message, a second "ready" or a failed send is an
//     ipcProblem: the channel is closed at once (and no key is sent if not
//     sent yet). After sending, the channel is closed from this side too if
//     the child has not closed it within 2 s;
//   - secrets: all output is held in memory (at most 32 MB; more is
//     discarded and reported as overflow), the secrets, pieces of them and
//     anything key-like are redacted (leakFound) and only then is the log
//     written; stdout is the full redacted standard output.
export function runStepProcess(step, { repo, dir, env, isRunning, message = null, secrets = null, redact = redactSecrets,
  registryFile = null, exitWaitMs = EXIT_WAIT_MS, pipeWaitMs = PIPE_WAIT_MS, spawnFn = spawn, descendantCheck = checkDescendants }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const logFile = path.join(dir, `${step.id}.log`);
    const fd = fs.openSync(logFile, 'w');
    const scan = Array.isArray(secrets);
    if (scan && typeof redact !== 'function') {
      fs.closeSync(fd);
      resolve({ exit: null, error: 'no redaction function for a scanned step', stdout: '', ms: 0, timedOut: false, stoppedBySafety: false });
      return;
    }
    // B1: intent FIRST, THEN the trip check (see tripGate.mjs).
    const recFile = path.join(repo, step.file);
    const ours = (r) => r.sessionPid === process.pid && r.stepId === step.id && r.startedAt === started;
    if (registryFile) {
      try {
        writeStepRecord(registryFile, { phase: 'starting', sessionPid: process.pid, stepId: step.id, file: recFile, startedAt: started });
      } catch {
        fs.closeSync(fd);
        resolve({ exit: null, error: 'the step could not be registered for the watchdog; it was not started', stdout: '', ms: 0,
          timedOut: false, stoppedBySafety: false });
        return;
      }
    }
    if (!isRunning()) {
      if (registryFile) removeStepRecord(registryFile, ours);
      fs.closeSync(fd);
      resolve({ exit: null, error: null, notStarted: 'Supabase is stopping or the watchdog tripped', stdout: '', ms: 0,
        timedOut: false, stoppedBySafety: true, exitConfirmed: true, terminatedBySession: false });
      return;
    }
    const pieces = [];
    let held = 0;
    let overflow = false;
    let tail = '';
    let timedOut = false;
    let stoppedBySafety = false;
    let error = null;
    let pendingMessage = message;
    let messageSent = false;
    let ipcProblem = null;
    let exited = false;
    let exitCode = null;
    let settled = false;
    let exitTimer = null;
    let closeTimer = null;
    let pipeTimer = null;
    let child;
    try {
      child = spawnFn(process.execPath, stepArgs(step, repo, dir), {
        cwd: path.join(repo, 'backend'), env, windowsHide: true,
        stdio: message ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      if (registryFile) removeStepRecord(registryFile, ours);
      fs.closeSync(fd);
      resolve({ exit: null, error: e.message, stdout: '', ms: 0, timedOut, stoppedBySafety });
      return;
    }
    // The process was created between `started` and now.
    const spawnedAt = Date.now();
    const info = { stepId: step.id, terminatedBySession: false, exited: false, onExit: new Set() };
    ACTIVE.set(child, info);
    let registrationFailed = false;
    let descendants = null;
    if (registryFile) {
      try {
        if (!Number.isInteger(child.pid)) throw new Error('no PID');
        writeStepRecord(registryFile, { phase: 'running', pid: child.pid, sessionPid: process.pid, stepId: step.id,
          file: recFile, startedAt: started, spawnedAt });
      } catch {
        error = 'the step process could not be registered for the watchdog; it was terminated';
        pendingMessage = null;
        registrationFailed = true;
        forceKill(child);
      }
    }
    const hold = (stream, d) => {
      if (settled) return;
      if (held + d.length > SCAN_LIMIT_BYTES) { overflow = true; return; }
      held += d.length;
      pieces.push({ stream, d });
    };
    if (scan) {
      child.stdout.on('data', (d) => hold('out', d));
      child.stderr.on('data', (d) => hold('err', d));
    } else {
      child.stdout.on('data', (d) => { if (settled) return; fs.writeSync(fd, d); tail = (tail + d.toString('utf8')).slice(-TAIL_BYTES); });
      child.stderr.on('data', (d) => { if (!settled) fs.writeSync(fd, d); });
    }
    // The result is final once the exit is seen and both output streams have
    // ended. ChildProcess 'close' alone is not enough: with Node 26 on
    // Windows it never fires after this side closed the IPC channel
    // (observed 2026-12-09), which would leave the step waiting until its
    // timeout.
    let outClosed = false;
    let errClosed = false;
    child.stdout.on('close', () => { outClosed = true; maybeFinish(); });
    child.stderr.on('close', () => { errClosed = true; maybeFinish(); });
    function maybeFinish() { if (exited && outClosed && errClosed) finish(exitCode, true); }
    const closeChannel = () => { try { if (child.connected) child.disconnect(); } catch { /* already closed */ } };
    const ipcFail = (why) => {
      if (!ipcProblem) ipcProblem = why;
      pendingMessage = null;
      closeChannel();
    };
    if (message) {
      child.on('message', (m) => {
        if (!isReady(m)) { ipcFail('the test process sent an unexpected message'); return; }
        if (!pendingMessage) { ipcFail(messageSent ? 'the test process asked for the keys a second time' : 'the keys can no longer be sent'); return; }
        const msg = pendingMessage;
        pendingMessage = null;
        try {
          child.send(msg, (e) => {
            if (e) { ipcFail('the session message could not be sent'); return; }
            messageSent = true;
            closeTimer = setTimeout(closeChannel, 2000);
          });
        } catch { ipcFail('the session message could not be sent'); }
      });
    }
    const finish = (code, exitConfirmed) => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      clearTimeout(timer);
      clearTimeout(exitTimer);
      clearTimeout(closeTimer);
      clearTimeout(pipeTimer);
      pendingMessage = null;
      closeChannel();
      // Exited, but an output pipe is still open: a descendant holds it.
      const pipesHeld = exited && !(outClosed && errClosed);
      // Late output (e.g. a leftover grandchild holding the pipes) is dropped.
      try { child.stdout.destroy(); child.stderr.destroy(); } catch { /* already closed */ }
      const base = { exit: code, error, ms: Date.now() - started, timedOut, stoppedBySafety, exitConfirmed,
        terminatedBySession: info.terminatedBySession, pipesHeld };
      // The result waits for the descendant check (if one was started at the exit).
      const deliver = (rest) => {
        Promise.resolve(descendants).then((d) => d,
          (e) => ({ ok: false, snapshots: 0, survivors: [], error: `the check failed (${String(e?.message ?? e).slice(0, 160)})` }))
          .then((d) => resolve({ ...base, ...rest, descendants: d ?? null }));
      };
      if (!scan) {
        fs.closeSync(fd);
        deliver({ stdout: tail });
        return;
      }
      const all = redact(Buffer.concat(pieces.map((p) => p.d)).toString('utf8'), secrets);
      const out = redact(Buffer.concat(pieces.filter((p) => p.stream === 'out').map((p) => p.d)).toString('utf8'), secrets);
      pieces.length = 0;
      fs.writeSync(fd, all.text);
      if (overflow) fs.writeSync(fd, '\n[output over 32 MB was discarded unscanned]\n');
      fs.closeSync(fd);
      deliver({ stdout: out.text, messageSent, ipcProblem, leakFound: all.found || out.found, overflow });
    };
    // After a kill, wait for the exit; without it the result is "not confirmed".
    const armExitWait = () => {
      if (exitTimer) return;
      exitTimer = setTimeout(() => finish(exitCode, exited), exitWaitMs);
    };
    // Only Node's handle is used (forceKill); once the exit was seen nothing
    // is terminated any more (the PID may already belong to another process).
    const poll = setInterval(() => {
      // A termination the session already runs (terminateActiveSteps,
      // graceful then forced) is not cut short here.
      if (!stoppedBySafety && !isRunning()) { stoppedBySafety = true; if (!exited && !info.terminatedBySession) forceKill(child); armExitWait(); }
    }, 1000);
    const timer = setTimeout(() => { timedOut = true; if (!exited) forceKill(child); armExitWait(); }, step.timeoutMs);
    child.on('error', (e) => { error = e.message; });
    child.on('exit', (code) => {
      // Taken before Node closes the process handle (libuv closes it only
      // after these listeners), so earlier than any reuse of the PID.
      const exitSeenAt = Date.now();
      exited = true;
      exitCode = code;
      info.exited = true;
      for (const f of [...info.onExit]) f();
      ACTIVE.delete(child);
      if (registryFile) removeStepRecord(registryFile, ours);
      // Abnormal end: look (read-only) for processes started under the step
      // that are still running. Started now, so it runs alongside a stop.
      if (timedOut || stoppedBySafety || info.terminatedBySession || registrationFailed || !isRunning()) {
        try {
          descendants = descendantCheck({ pid: child.pid, fromMs: started - 1000, toMs: exitSeenAt });
        } catch (e) {
          descendants = Promise.reject(e);
        }
        // Handled in finish (deliver); avoid an unhandled rejection meanwhile.
        Promise.resolve(descendants).catch(() => {});
      }
      // The pipes normally close right after the exit; if not within
      // pipeWaitMs, the result is final with pipesHeld (never a kill by PID).
      if (!(outClosed && errClosed)) pipeTimer = setTimeout(() => finish(exitCode, true), pipeWaitMs);
      maybeFinish();
    });
    // ChildProcess 'close' means: the process has exited AND every output
    // stream has closed. Node emits it from inside the last stream's own
    // 'close' event, through a listener it attached at spawn time, so it runs
    // BEFORE the stream listeners above have set outClosed/errClosed. Without
    // the two assignments a normal end was reported as pipesHeld whenever the
    // exit was seen before the last stream closed: a false SAFETY stop
    // (Session 3 of 2026-12-11, step "probes", about 3 s into a step that
    // starts no process; reproduced with the real runner, 1 run in 30). The
    // rule itself is unchanged: output still open pipeWaitMs after the exit
    // is pipesHeld (pipeTimer above), and so is output still open when the
    // exit wait after a kill runs out.
    child.on('close', (code) => { outClosed = true; errClosed = true; finish(code, true); });
  });
}

// Safety results of one step process that end the session (StepError):
// never started because a trip was committed (B1), a descendant still
// holding the output pipes after the exit (C2), or the descendant check
// after an abnormal end not passing (survivors, error or time-out; design of
// 2026-12-11). w1stack.mjs has the same checks for the stack step (with its
// own wording).
export function stepSafetyChecks(step, run) {
  if (run.notStarted) {
    throw new StepError(`W1 test step ${step.id} was not started: ${run.notStarted}`);
  }
  if (run.pipesHeld) {
    throw new StepError(`SAFETY: W1 test step ${step.id}: a process started by the step process kept its output open after the step `
      + 'process exited; it may still be running and was not terminated (its PID is not known safely); '
      + 'no cleanup or baseline restoration is claimed');
  }
  const d = descendantProblem(run.descendants);
  if (d) {
    throw new StepError(`SAFETY: W1 test step ${step.id} ended abnormally and ${d}; `
      + 'no cleanup or baseline restoration is claimed (REBUILD-REQUIRED; manual intervention may be needed)');
  }
}

// ---- The hook body ----

const SETTLE_MS = 90 * 1000;
const SETTLE_POLL_MS = 5000;

// Runs the plan while W1 is applied. ctx: { repo, out, log, report, isRunning,
// alive, readOnly, runTag } (alive/readOnly come from mg2.mjs), plus for the
// stack step { supabase, docker } (pinned CLI path, Docker path; all its
// database reads go through readOnly). Optional for database-free unit
// tests: runStep, env, sleep, settleMs, stackOps, quietMs.
export async function runW1Tests(ctx) {
  const { repo, out, log, report, isRunning, alive, readOnly, runTag } = ctx;
  const plan = ctx.plan ?? W1_TEST_PLAN;
  if (!Object.values(W1_PLANS).includes(plan)) throw new StepError('W1 tests: only the reviewed plans (W1_PLANS) can run');
  const runStep = ctx.runStep ?? runStepProcess;
  const sleep = ctx.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const result = { runTag, plan: plan.map((s) => s.id), steps: [], failed: [], skipped: [], completed: false };
  report.w1Tests = result;
  const dir = path.join(out, 'w1tests');
  fs.mkdirSync(dir, { recursive: true });

  // The files must still be the reviewed ones at the moment they run.
  const changed = [...planProblems(plan), ...pinProblems(repo), ...packageProblems(repo)];
  log('W1 tests: plan, SHA-256 pins and package versions re-checked', changed.length === 0, changed.length ? changed
    : `${Object.keys(PINNED_FILES).length} files and ${Object.keys(PINNED_PACKAGES).length} package versions match`);
  if (changed.length) throw new StepError(`W1 test files changed since the session started: ${changed.join('; ')}`);
  const env = cleanChildEnv(ctx.env ?? process.env, runTag);
  // Read by the watchdog if this session process dies (see killRecordedStep).
  const registryFile = ctx.registryFile ?? path.join(out, 'active-step.json');

  const failed = new Set();
  let gateFailed = false;
  for (const step of plan) {
    if (gateFailed || (step.needs && failed.has(step.needs))) {
      const why = gateFailed ? 'harness gate failed' : `${step.needs} failed`;
      result.skipped.push(step.id);
      log(`W1 tests: ${step.id} skipped`, false, why);
      continue;
    }
    alive();
    let run;
    let ev;
    if (step.kind === 'stack') {
      let ops = ctx.stackOps ?? null;
      let opsError = null;
      if (!ops) {
        try {
          ops = createStackOps({ supabase: ctx.supabase, docker: ctx.docker, repo, readOnly });
        } catch (e) { opsError = e; } // runStackStep reports it as a preparation finding
      }
      const s = await runStackStep(step, {
        ops, opsError, runStep, evaluate: evaluateStep, repo, dir, env, isRunning, alive, runTag, log, report, sleep,
        quietMs: ctx.quietMs, pollMs: ctx.quietPollMs, registryFile,
      });
      run = s.run ?? { exit: null, ms: 0 };
      ev = s.ev;
      result.stack = s.detail;
    } else {
      run = await runStep(step, { repo, dir, env, isRunning, registryFile });
      stepSafetyChecks(step, run);
      if (run.exitConfirmed === false) {
        throw new StepError(`the exit of the W1 test step ${step.id} was not confirmed after it was terminated`);
      }
      if (run.stoppedBySafety || run.terminatedBySession || !isRunning()) {
        throw new StepError(`Supabase stopped while W1 test step ${step.id} was running`);
      }
      ev = evaluateStep(step, run);
    }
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
  // C3 (2026-12-10): evidence only. Nothing removes them here; the verified
  // rebuild at the end of the session does (and checks auth.users against a
  // fresh seed). Not a blocker and not a restoration claim.
  const fake = await readOnly(async (q) => (await q(
    "SELECT count(*)::int AS n FROM auth.users WHERE email LIKE 'w1-test-%@example.test'"))[0].n);
  result.leftoverFakeLogins = fake;
  log('W1 tests: fake test logins in auth.users (evidence only; removed by the verified rebuild)', true, `${fake} present`);
  result.completed = true;
  return result;
}
