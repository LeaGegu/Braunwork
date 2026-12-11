// Database-free unit tests for Session 5, the D-2 end-to-end publish
// (run.mjs --online --w1-publish, plan W1_PUBLISH_PLAN, test file
// backend/test-db/w1/publish.w1db.js, guard profile 'publish'). Written
// 2026-12-11.
// Run: node --test tools/offline-db-session/publish.test.mjs
// Nothing here starts Docker or Supabase, runs the Supabase CLI, connects to
// a database or runs SQL. The real website routers, the pinned supabase-js
// clients and the frontend loader run against a fake Kong behind the guard;
// the only server is this test's own Express app on 127.0.0.1. The "keys"
// and "tokens" are fake JWT-shaped strings.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { classifyLeftoverProcesses } from './sessionGuards.mjs';
import { PUBLISH_TESTS, STACK_TESTS, STEP_TESTS, runStackStep, stackTestResults } from './w1stack.mjs';
import {
  PINNED_FILES, PINNED_PACKAGES, W1_FIXTURE_PLAN, W1_PLANS, W1_PUBLISH_PLAN, W1_TEST_PLAN, cleanChildEnv, evaluateStep, pinProblems,
  planProblems, runW1Tests, sessionArgProblems,
} from './w1tests.mjs';
import * as sh from '../../backend/test-db/w1/stackHelpers.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const backendRequire = createRequire(path.join(REPO, 'backend', 'package.json'));
const importRepo = (rel) => import(pathToFileURL(path.join(REPO, rel)).href);
const TAG = 'abcdef12';
const PREFIX = `w1-test-${TAG}-stack-`;
const K = 'http://127.0.0.1:54321';
const UUID = '12345678-1234-4123-8123-123456789abc';
const SEED = '11111111-1111-4111-8111-111111111111';
const A_ID = '44444444-4444-4444-8444-444444444401';
const S_ID = '44444444-4444-4444-8444-444444444402';
const SEED_VERSION = '55555555-5555-4555-8555-555555555501';

// Fake JWT-shaped strings (not real keys; never valid anywhere).
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fakeJwt = (payload) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.${createHash('sha256').update(JSON.stringify(payload)).digest('base64url')}`;
const SERVICE = fakeJwt({ iss: 'supabase-demo', role: 'service_role', exp: 1983812996 });
const ANON = fakeJwt({ iss: 'supabase-demo', role: 'anon', exp: 1983812996 });
const KEYS = [SERVICE, ANON];
const A_TOKEN = fakeJwt({ sub: A_ID, role: 'authenticated', exp: 1983812996 });
const S_TOKEN = fakeJwt({ sub: S_ID, role: 'authenticated', exp: 1983812996 });
const TOKEN_43 = 'p'.repeat(43);
const json = (o) => JSON.stringify(o);
const plain = (o) => JSON.parse(JSON.stringify(o));
const publishGuard = (ledger = sh.createRequestIdLedger(), protectedUserIds = [SEED]) =>
  sh.createNetworkGuard({ ledger, runPrefix: PREFIX, protectedUserIds, apiKeys: KEYS, profile: 'publish' });

// ---- Plan, arguments and run.mjs wiring ----

test('plan: Session 5 is the harness gate plus one stack step running publish.w1db.js; valid, pinned, frozen, one of the reviewed plans', () => {
  assert.deepEqual(W1_PUBLISH_PLAN.map((s) => [s.id, s.kind, s.file]), [
    ['harness', 'gate', 'backend/test-db/w1/scripts/harness.mjs'],
    ['publish', 'stack', 'backend/test-db/w1/publish.w1db.js'],
  ]);
  assert.equal(W1_PUBLISH_PLAN[0], W1_TEST_PLAN[0], 'the same harness gate as Session 3');
  assert.deepEqual(planProblems(W1_PUBLISH_PLAN), []);
  assert.deepEqual(pinProblems(REPO), []);
  assert.ok(Object.isFrozen(W1_PUBLISH_PLAN) && W1_PUBLISH_PLAN.every((s) => Object.isFrozen(s)));
  assert.ok(Object.isFrozen(W1_PLANS));
  assert.deepEqual(Object.keys(W1_PLANS).sort(), ['fixtures', 'publish', 'tests']);
  assert.deepEqual([W1_PLANS.tests, W1_PLANS.fixtures, W1_PLANS.publish], [W1_TEST_PLAN, W1_FIXTURE_PLAN, W1_PUBLISH_PLAN]);
  for (const f of ['backend/test-db/w1/publish.w1db.js', 'backend/routes/websiteAdmin.js', 'backend/routes/websitePublic.js',
    'backend/services/websiteCreatorLabels.js', 'backend/test-db/w1/stackHelpers.js']) {
    assert.ok(PINNED_FILES[f], `${f} is pinned`);
  }
  assert.equal(PINNED_PACKAGES['express-rate-limit'], '8.7.4', 'the public router\'s rate limiter is a checked version');
});

test('arguments: --online --w1-publish is a session of its own, online only; every other combination with it is refused', () => {
  for (const args of [['--online', '--w1-publish'], ['--online', '--w1-publish', 'C:/out/x']]) {
    assert.deepEqual(sessionArgProblems(args), [], args.join(' '));
  }
  const refused = [
    [['--offline', '--w1-publish'], /--w1-publish runs online only/],
    [['--online', '--w1-publish', '--w1-tests'], /separate sessions/],
    [['--online', '--w1-publish', '--w1-fixtures'], /separate sessions/],
    [['--online', '--w1-publish', '--rebuild'], /separate sessions/],
    [['--online', '--w1-publish', '--r0'], /separate sessions/],
    [['--online', '--w1-publish', '--w1-publish'], /more than once/],
    [['--online', '--w1-publish', '--mg2'], /--mg2 is retired/],
    [['--w1-publish'], /exactly one protection mode/],
    [['--check-protection', '--w1-publish'], /read-only and takes no other flags/],
    [['--resolve-session', '--w1-publish'], /route of its own/],
    [['--watchdog', '--online', '--w1-publish', `--run-id=${UUID}`, 'C:/out/x'], /internal/],
    [['--online', '--w1-Publish'], /unknown argument --w1-Publish/],
  ];
  for (const [args, re] of refused) {
    const p = sessionArgProblems(args);
    assert.ok(p.some((x) => re.test(x)), `${args.join(' ')} -> ${JSON.stringify(p)}`);
  }
});

test('run.mjs: --w1-publish selects W1_PUBLISH_PLAN, the SQL baseline gate (a reviewed R0 is required), its own folder and marker reason', () => {
  const run = fs.readFileSync(path.join(HERE, 'run.mjs'), 'utf8');
  assert.match(run, /const W1_PUBLISH = ARGS\.includes\('--w1-publish'\);/);
  assert.match(run, /const W1_SESSION = W1_TESTS \|\| W1_FIXTURES \|\| W1_PUBLISH;/);
  assert.match(run, /const W1_PLAN = W1_FIXTURES \? W1_FIXTURE_PLAN : W1_PUBLISH \? W1_PUBLISH_PLAN : W1_TEST_PLAN;/);
  assert.match(run, /baselineGate\(W1_SESSION \? 'sql' : /, 'every W1 session, Session 5 included, needs the reviewed R0 record');
  assert.match(run, /prepareW1Tests\(REPO, W1_PLAN\)/);
  assert.match(run, /plan: W1_PLAN,/);
  assert.match(run, /W1_PUBLISH \? '-w1publish'/);
  assert.match(run, /W1_PUBLISH \? '--w1-publish' : '--w1-tests'\} session is about to run SQL/);
});

test('runW1Tests: only the reviewed plan objects run; a copy of the publish plan is refused before anything is written', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'w1pub-'));
  try {
    const report = {};
    await assert.rejects(runW1Tests({ repo: REPO, out, log: () => {}, report, isRunning: () => true, alive: () => {},
      readOnly: async () => [], runTag: TAG, plan: [...W1_PUBLISH_PLAN] }), /only the reviewed plans \(W1_PLANS\) can run/);
    assert.equal('w1Tests' in report, false);
    assert.deepEqual(fs.readdirSync(out), [], 'nothing was written');
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('C2: a relative run.mjs start with only --w1-publish blocks as ambiguous; the publish test file is recognised as a W1 test file', () => {
  const r = classifyLeftoverProcesses([
    { pid: 11, ppid: 1, name: 'node.exe', commandLine: 'node run.mjs --w1-publish' },
    { pid: 12, ppid: 1, name: 'node.exe', commandLine: '"C:\\Program Files\\nodejs\\node.exe" C:\\x\\backend\\test-db\\w1\\publish.w1db.js' },
    { pid: 13, ppid: 1, name: 'node.exe', commandLine: 'node run.mjs --w1-publishing' },
  ]);
  assert.deepEqual(r.ambiguous.map((a) => a.pid), [11]);
  assert.deepEqual(r.owned.map((o) => [o.pid, o.kind]), [[12, 'W1 database test file (*.w1db.js)']]);
  assert.equal(r.ok, false);
});

// ---- The expected tests of the publish step ----

const PUB_TITLES = Object.freeze(['PUB-0: preflight', 'P0: users and routes', 'P1: public seed', 'P2: staff save', 'P3: staff preview refused',
  'P4: admin confirm', 'P5: admin preview', 'P6: admin publish', 'P7: public change', 'P8: 410', 'P9: restore and publish', 'P10: switch off',
  'P11: evidence']);
function tap(titles, { fail = [], skip = [] } = {}) {
  const lines = titles.map((t, i) => (skip.includes(i) ? `ok ${i + 1} - ${t} # SKIP needs P0, which did not pass`
    : `${fail.includes(i) ? 'not ok' : 'ok'} ${i + 1} - ${t}`));
  const failed = fail.length;
  const skipped = skip.length;
  return `${lines.join('\n')}\n# tests ${titles.length}\n# suites 0\n# pass ${titles.length - failed - skipped}\n# fail ${failed}\n`
    + `# cancelled 0\n# skipped ${skipped}\n# todo 0\n`;
}

test('test results: the publish step expects exactly PUB-0 and P0-P11 once each (P1 never matches P10/P11); skips and stack titles are never passes', () => {
  assert.deepEqual(PUBLISH_TESTS.map((t) => t.prefix), ['PUB-0:', 'P0:', 'P1:', 'P2:', 'P3:', 'P4:', 'P5:', 'P6:', 'P7:', 'P8:', 'P9:', 'P10:', 'P11:']);
  assert.ok(PUBLISH_TESTS.every((t) => t.ids.length === 0 && t.ancillary !== true), 'no register IDs, nothing ancillary');
  assert.ok(Object.isFrozen(PUBLISH_TESTS) && PUBLISH_TESTS.every((t) => Object.isFrozen(t)));
  assert.ok(Object.isFrozen(STEP_TESTS));
  assert.deepEqual(Object.keys(STEP_TESTS).sort(), ['publish', 'stack']);
  assert.equal(STEP_TESTS.stack, STACK_TESTS);
  assert.equal(STEP_TESTS.publish, PUBLISH_TESTS);

  const ok = stackTestResults(tap(PUB_TITLES), PUBLISH_TESTS);
  assert.deepEqual(ok.results.map((r) => r.result), Array(13).fill('passed'));
  assert.deepEqual(ok.results.map((r) => r.test), PUBLISH_TESTS.map((t) => t.prefix.slice(0, -1)));
  assert.deepEqual(ok.unexpected, []);
  const skipped = stackTestResults(tap(PUB_TITLES, { skip: [7] }), PUBLISH_TESTS);
  assert.equal(skipped.results[7].result, 'skipped');
  const failed = stackTestResults(tap(PUB_TITLES, { fail: [12] }), PUBLISH_TESTS);
  assert.equal(failed.results[12].result, 'failed');
  const missing = stackTestResults(tap(PUB_TITLES.filter((t) => !t.startsWith('P1:'))), PUBLISH_TESTS);
  assert.deepEqual(missing.results.filter((r) => r.result !== 'passed').map((r) => [r.test, r.result]), [['P1', 'not run']]);
  const twice = stackTestResults(tap([...PUB_TITLES, 'P5: again']), PUBLISH_TESTS);
  assert.equal(twice.results[6].result, 'duplicate');
  const wrong = stackTestResults(tap(['STACK-0: x', 'AR-6: y']), PUBLISH_TESTS);
  assert.ok(wrong.results.every((r) => r.result === 'not run'));
  assert.deepEqual(wrong.unexpected, ['STACK-0: x', 'AR-6: y']);
});

// runStackStep with fake operations (as the stack step tests in
// w1stack.test.mjs; only the step and its expected tests differ).
const IPS = Object.freeze({ postgrestIps: ['172.18.0.5'], authIps: ['172.18.0.6'] });
const row = (over = {}) => ({ pid: 1, usename: 'authenticator', application_name: 'postgrest', backend_type: 'client backend',
  state: 'idle', addr: '172.18.0.5', in_xact: false, locks: 0, ...over });
const authRow = (over = {}) => row({ pid: 2, usename: 'supabase_auth_admin', application_name: '', addr: '172.18.0.6', ...over });
const NET = 'STACK-NETWORK refused=0 unexpected=0 requests=40 sockets=9 connects=9 dns=0 udp=0 late=0 pendingRequestIds=0\n';
const PUB_STDOUT = `STACK-CREATED-USER ${A_ID}\nSTACK-CREATED-USER ${S_ID}\n${NET}${tap(PUB_TITLES)}`;
const PUB_AUTH_ROWS = Object.freeze({
  users: [{ id: SEED, email: 'local-admin@example.test' }, { id: A_ID, email: `${PREFIX}pub-a-1a2b3c4d@example.test` },
    { id: S_ID, email: `${PREFIX}pub-s-1a2b3c4d@example.test` }],
  audits: [{ id: 'a0', payload: '{}' }, { id: 'a1', payload: json({ actor_id: A_ID, action: 'login' }) },
    { id: 'a2', payload: json({ actor_id: S_ID, action: 'login' }) }],
});

function stepFixture(over = {}) {
  const calls = [];
  const report = { blockers: [] };
  const ops = {
    containerIps: async () => { calls.push('ips'); return IPS; },
    backends: async () => { calls.push('backends'); return { rows: [row(), authRow()], prepared: 0 }; },
    authIds: async () => { calls.push('ids'); return { users: [SEED], audits: ['a0'] }; },
    authRows: async () => { calls.push('authRows'); return PUB_AUTH_ROWS; },
    readKeys: async () => { calls.push('keys'); return { serviceKey: SERVICE, anonKey: ANON }; },
  };
  const runStep = async (step) => {
    calls.push(`child:${step.id}`);
    return { exit: 0, ms: 5, messageSent: true, leakFound: false, overflow: false, exitConfirmed: true, ipcProblem: null, stdout: PUB_STDOUT,
      ...over.run };
  };
  const ctx = {
    ops, runStep, evaluate: evaluateStep, repo: REPO, dir: os.tmpdir(), env: {}, isRunning: () => true, alive: () => {}, runTag: TAG, report,
    sleep: async () => {}, quietMs: 0, pollMs: 0, log: () => {}, registryFile: 'C:/x/active-step.json',
  };
  return { ctx, calls, report };
}

test('stack step "publish": a clean run of the 13 tests passes; the Auth rows of both users are evidence only', async () => {
  const f = stepFixture();
  const r = await runStackStep(W1_PUBLISH_PLAN.at(-1), f.ctx);
  assert.equal(r.ev.ok, true, r.ev.reason);
  assert.deepEqual(f.report.blockers, []);
  assert.deepEqual(r.detail.tests.results.map((t) => t.result), Array(13).fill('passed'));
  assert.ok(f.calls.includes('child:publish'));
  assert.equal(r.detail.authEvidence.newUsersOfThisRun, 2);
  assert.equal(r.detail.authEvidence.cleanup, 'none (removed by the verified rebuild)');
  // The stack test list is not accepted for the publish step, and the
  // reverse: each step is held to its own list.
  const g = stepFixture({ run: { stdout: `${NET}${tap(['STACK-0: x', 'AR-6: x', 'W-T1-a / W-C-b / TX-4 (STACK-1): x', 'STACK-2: x', 'RE-8: x',
    'STACK-A1 (ancillary, not an acceptance item): x'])}` } });
  const wrong = await runStackStep(W1_PUBLISH_PLAN.at(-1), g.ctx);
  assert.equal(wrong.ev.ok, false);
  assert.match(wrong.ev.reason, /the publish test file did not report exactly the 13 expected tests once each/);
});

test('stack step: a stack step id without an expected test list is a blocker; nothing is read and the child is never started', async () => {
  for (const step of [{ ...W1_PUBLISH_PLAN.at(-1), id: 'publish2' }, { ...W1_PUBLISH_PLAN.at(-1), id: 'toString' }, { kind: 'stack' }]) {
    const f = stepFixture();
    const r = await runStackStep(step, f.ctx);
    assert.equal(r.ev.ok, false);
    assert.match(r.ev.reason, /^preparation failed, the step was not started: .*no expected test list for the stack step/);
    assert.deepEqual(f.calls, [], 'no operation ran: no addresses, connections, Auth IDs or keys were read');
    assert.equal(f.report.blockers.length, 1);
  }
});

// ---- The guard's publish profile ----

// Header sets of the real clients (observed with supabase-js 2.119.0; see the
// real-route replay below and w1stack.test.mjs).
const rest = (key = SERVICE, extra = {}) => ({ apikey: key, authorization: `Bearer ${key}`, 'x-client-info': 'supabase-js-node/2.119.0', ...extra });
const restPost = (key = SERVICE) => rest(key, { 'content-profile': 'public', 'content-type': 'application/json' });
const asUser = (token, extra = {}) => rest(ANON, { authorization: `Bearer ${token}`, 'accept-profile': 'public', ...extra });
const authH = (key = SERVICE, extra = {}) => rest(key, { 'x-supabase-api-version': '2024-01-01', ...extra });
const userH = (token = A_TOKEN) => ({ authorization: `Bearer ${token}` });
const userJsonH = (token = A_TOKEN) => ({ authorization: `Bearer ${token}`, 'content-type': 'application/json' });
const PUBLIC_H = { accept: 'application/json' };
const CONTACT = Object.freeze({ email: 'hello@example.test', instagram_handle: 'braunwork', location: 'W1 publish test 1a2b3c, Cavite, Philippines',
  phone_e164: '+639054528100' });
const changeArgs = {
  website_save_draft: (id) => ({ p_actor_id: A_ID, p_doc_key: 'contact', p_expected_revision: 1, p_content: CONTACT, p_confirm_fields: [], p_request_id: id }),
  website_open_preview: (id) => ({ p_actor_id: A_ID, p_doc_key: 'contact', p_expected_revision: 2, p_request_id: id }),
  website_publish: (id) => ({ p_actor_id: A_ID, p_doc_key: 'contact', p_preview_token: TOKEN_43, p_request_id: id }),
  website_restore_version: (id) => ({ p_actor_id: A_ID, p_doc_key: 'contact', p_source_version_id: SEED_VERSION, p_expected_revision: 3, p_request_id: id }),
  website_discard_draft: (id) => ({ p_actor_id: A_ID, p_doc_key: 'contact', p_expected_revision: 3, p_request_id: id }),
  admin_set_staff_website_access: (id) => ({ p_actor_id: A_ID, p_target_staff_id: S_ID, p_enabled: true, p_request_id: id }),
};

async function withRecordingFetch(fn) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response('{}', { status: 200 }); };
  try { return await fn(calls); } finally { globalThis.fetch = original; }
}

test('publish guard: exactly the planned requests are let through (Kong and the test app), each with a timeout signal and no redirects', async () => {
  await withRecordingFetch(async (calls) => {
    const ledger = sh.createRequestIdLedger();
    const g = publishGuard(ledger);
    const sel = 'id,full_name,role,can_manage_inquiries,is_active';
    const allowed = [
      [`${K}/rest/v1/`, { method: 'GET', headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` } }],
      [`${K}/rest/v1/staff_profiles?select=${sel}&id=eq.${A_ID}&is_active=eq.true`, { method: 'GET', headers: asUser(A_TOKEN) }],
      [`${K}/rest/v1/staff_profiles?select=can_manage_website&id=eq.${S_ID}`, { method: 'GET', headers: asUser(S_TOKEN) }],
      ...Object.entries(changeArgs).map(([fn, args]) => [`${K}/rest/v1/rpc/${fn}`, { method: 'POST', headers: restPost(), body: json(args(ledger.issue())) }]),
      [`${K}/rest/v1/rpc/website_admin_get_document`, { method: 'POST', headers: restPost(), body: json({ p_actor_id: S_ID, p_doc_key: 'contact' }) }],
      [`${K}/rest/v1/rpc/website_get_published`, { method: 'POST', headers: restPost(), body: '{}' }],
      [`${K}/auth/v1/admin/users`, { method: 'POST', headers: authH(SERVICE, { 'content-type': 'application/json;charset=UTF-8' }),
        body: json({ email: `${PREFIX}pub-a-1a2b3c4d@example.test`, password: 'pw', email_confirm: true }) }],
      [`${K}/auth/v1/token?grant_type=password`, { method: 'POST', headers: authH(ANON),
        body: json({ email: `${PREFIX}pub-s-1a2b3c4d@example.test`, password: 'pw', gotrue_meta_security: {} }) }],
      [`${K}/auth/v1/user`, { method: 'GET', headers: authH(ANON, { authorization: `Bearer ${S_TOKEN}` }) }],
    ];
    for (const [url, init] of allowed) assert.equal((await g.fetch(url, init)).status, 200, url);
    g.allowExpress(45678);
    const app = 'http://127.0.0.1:45678';
    const appAllowed = [
      [`${app}/api/website/content`, { method: 'GET', headers: PUBLIC_H }],
      [`${app}/disabled/api/website/content`, { headers: { Accept: 'application/json' }, signal: undefined }], // the frontend loader's call
      [`${app}/api/admin/staff/${S_ID}/website-access`, { method: 'PUT', headers: userJsonH(), body: json({ enabled: true }) }],
      [`${app}/api/admin/website/documents/contact`, { method: 'GET', headers: userH(S_TOKEN) }],
      [`${app}/disabled/api/admin/website/documents/contact`, { method: 'GET', headers: userH() }],
      [`${app}/api/admin/website/documents/contact/draft`, { method: 'PUT', headers: userJsonH(S_TOKEN),
        body: json({ expected_revision: 1, content: CONTACT, confirm_fields: [] }) }],
      [`${app}/api/admin/website/documents/contact/draft`, { method: 'PUT', headers: userJsonH(),
        body: json({ expected_revision: 2, content: CONTACT, confirm_fields: ['email', 'location'] }) }],
      [`${app}/api/admin/website/documents/contact/preview`, { method: 'POST', headers: userJsonH(S_TOKEN), body: json({ expected_revision: 2 }) }],
      [`${app}/api/admin/website/documents/contact/publish`, { method: 'POST', headers: userJsonH(), body: json({ preview_token: TOKEN_43 }) }],
      [`${app}/api/admin/website/documents/contact/restore`, { method: 'POST', headers: userJsonH(),
        body: json({ expected_revision: 3, version_id: SEED_VERSION }) }],
    ];
    for (const [url, init] of appAllowed) assert.equal((await g.fetch(url, init)).status, 200, url);
    const total = allowed.length + appAllowed.length;
    assert.equal(calls.length, total);
    assert.ok(calls.every((c) => c.init.redirect === 'error' && c.init.signal instanceof AbortSignal));
    assert.deepEqual(g.refusals, []);
    assert.equal(g.closed, false);
    assert.equal(ledger.pendingCount, 0, 'each change call used the next issued request ID');
    assert.equal(g.requests.length, total);
  });
});

test('publish guard: everything else is refused before any connection is made (each case on a fresh guard)', async () => {
  const issued = sh.createRequestIdLedger();
  const app = 'http://127.0.0.1:45678';
  const sel = 'id,full_name,role,can_manage_inquiries,is_active';
  const kong = [
    // Requests only the stack profile allows (Session 3).
    [`${K}/auth/v1/invite?redirect_to=${encodeURIComponent(sh.INVITE_REDIRECT)}`, { method: 'POST', headers: authH(), body: json({ email: `${PREFIX}x@example.test`, data: { full_name: 'X' } }) }],
    [`${K}/auth/v1/admin/users/${A_ID}`, { method: 'GET', headers: authH() }],
    [`${K}/auth/v1/admin/users/${A_ID}`, { method: 'DELETE', headers: authH(), body: json({ should_soft_delete: false }) }],
    [`${K}/rest/v1/rpc/admin_update_staff_profile`, { method: 'POST', headers: restPost(), body: json({ p_user_id: SEED, p_full_name: null, p_role: 'staff', p_is_active: null, p_can_manage_inquiries: null }) }],
    [`${K}/rest/v1/staff_profiles?on_conflict=id&select=${sh.PROFILE_SELECT}`, { method: 'POST', headers: restPost(), body: json({ id: A_ID, full_name: 'X', role: 'staff', can_manage_inquiries: false, is_active: true }) }],
    [`${K}/rest/v1/staff_profiles?select=id%2Cfull_name%2Crole&id=eq.${SEED}`, { headers: rest(SERVICE, { 'accept-profile': 'public' }) }],
    [`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:${PREFIX}x@example.test`)}`, { method: 'GET' }],
    // Other functions, arguments and request IDs.
    [`${K}/rest/v1/rpc/website_list_versions`, { method: 'POST', headers: restPost(), body: json({ p_actor_id: A_ID, p_doc_key: 'contact', p_limit: null, p_before: null }) }],
    [`${K}/rest/v1/rpc/website_admin_list_documents`, { method: 'POST', headers: restPost(), body: json({ p_actor_id: A_ID }) }],
    [`${K}/rest/v1/rpc/website_get_version`, { method: 'POST', headers: restPost(), body: json({ p_actor_id: A_ID, p_version_id: SEED_VERSION }) }],
    [`${K}/rest/v1/rpc/website_get_published`, { method: 'POST', headers: restPost(), body: json({ extra: 1 }) }],
    [`${K}/rest/v1/rpc/website_admin_get_document`, { method: 'POST', headers: restPost(), body: json({ p_actor_id: A_ID }) }],
    [`${K}/rest/v1/rpc/website_save_draft`, { method: 'POST', headers: restPost(), body: json(changeArgs.website_save_draft('00000000-0000-4000-8000-000000000000')) }],
    [`${K}/rest/v1/rpc/website_publish`, { method: 'POST', headers: restPost(), body: json({ ...changeArgs.website_publish(issued.issue()), extra: 1 }) }],
    [`${K}/rest/v1/rpc/website_get_published?select=*`, { method: 'POST', headers: restPost(), body: '{}' }],
    // Profile reads other than the two the middleware makes.
    [`${K}/rest/v1/staff_profiles?select=${sel}&id=eq.${A_ID}`, { headers: asUser(A_TOKEN) }],
    [`${K}/rest/v1/staff_profiles?select=can_manage_website,role&id=eq.${A_ID}`, { headers: asUser(A_TOKEN) }],
    [`${K}/rest/v1/staff_profiles?select=can_manage_website&id=eq.x`, { headers: asUser(A_TOKEN) }],
    [`${K}/rest/v1/staff_profiles?select=can_manage_website&id=eq.${A_ID}&id=eq.${S_ID}`, { headers: asUser(A_TOKEN) }],
    [`${K}/rest/v1/staff_profiles?select=can_manage_website&id=eq.${A_ID}`, { headers: asUser(A_TOKEN, { 'accept-profile': 'braunwork_private' }) }],
    // Auth: other users, other grants, listing.
    [`${K}/auth/v1/admin/users`, { method: 'POST', headers: authH(), body: json({ email: 'someone@example.test', password: 'pw', email_confirm: true }) }],
    [`${K}/auth/v1/admin/users`, { method: 'POST', headers: authH(), body: json({ email: `${PREFIX}x@example.test`, password: 'pw', email_confirm: false }) }],
    [`${K}/auth/v1/admin/users`, { method: 'GET', headers: authH() }],
    [`${K}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: authH(ANON), body: json({ refresh_token: 'x' }) }],
    // Kong headers.
    [`${K}/rest/v1/`, { method: 'GET', headers: rest(fakeJwt({ iss: 'supabase-demo', role: 'service_role', exp: 1983812997 })) }],
    [`${K}/rest/v1/`, { method: 'GET', headers: rest(SERVICE, { 'x-evil': '1' }) }],
    // The test app before it is allowed.
    [`${app}/api/website/content`, { method: 'GET', headers: PUBLIC_H }],
  ];
  const appCases = [
    // Paths and methods the test never uses.
    [`${app}/api/admin/website/documents/footer`, { method: 'GET', headers: userH() }],
    [`${app}/api/admin/website/documents`, { method: 'GET', headers: userH() }],
    [`${app}/api/admin/website/access`, { method: 'GET', headers: userH() }],
    [`${app}/api/admin/website/documents/contact/versions`, { method: 'GET', headers: userH() }],
    [`${app}/api/admin/website/versions/${SEED_VERSION}`, { method: 'GET', headers: userH() }],
    [`${app}/api/admin/website/documents/contact/discard`, { method: 'POST', headers: userJsonH(), body: json({ expected_revision: 1 }) }],
    [`${app}/api/admin/website/documents/footer/draft`, { method: 'PUT', headers: userJsonH(), body: json({ expected_revision: 1, content: CONTACT, confirm_fields: [] }) }],
    [`${app}/disabled/api/admin/website/documents/contact/draft`, { method: 'PUT', headers: userJsonH(), body: json({ expected_revision: 1, content: CONTACT, confirm_fields: [] }) }],
    [`${app}/api/admin/staff`, { method: 'POST', headers: userJsonH(), body: json({ email: `${PREFIX}x@example.test`, full_name: 'X', role: 'staff', can_manage_inquiries: false }) }],
    [`${app}/api/admin/staff/${S_ID}`, { method: 'PATCH', headers: userJsonH(), body: json({ role: 'admin' }) }],
    [`${app}/api/website/content`, { method: 'POST', headers: PUBLIC_H }],
    [`${app}/api/website/content?x=1`, { method: 'GET', headers: PUBLIC_H }],
    // Bodies.
    [`${app}/api/admin/staff/${SEED}/website-access`, { method: 'PUT', headers: userJsonH(), body: json({ enabled: true }) }], // existed before
    [`${app}/api/admin/staff/${S_ID}/website-access`, { method: 'PUT', headers: userJsonH(), body: json({ enabled: false }) }],
    [`${app}/api/admin/staff/${S_ID}/website-access`, { method: 'PUT', headers: userJsonH(), body: json({ enabled: 'true' }) }],
    [`${app}/api/admin/staff/${S_ID}/website-access`, { method: 'PUT', headers: userJsonH(), body: json({ enabled: true, role: 'admin' }) }],
    [`${app}/api/admin/website/documents/contact/draft`, { method: 'PUT', headers: userJsonH(), body: json({ expected_revision: 1.5, content: CONTACT, confirm_fields: [] }) }],
    [`${app}/api/admin/website/documents/contact/draft`, { method: 'PUT', headers: userJsonH(), body: json({ expected_revision: 1, content: { ...CONTACT, extra: 'x' }, confirm_fields: [] }) }],
    [`${app}/api/admin/website/documents/contact/draft`, { method: 'PUT', headers: userJsonH(), body: json({ expected_revision: 1, content: { ...CONTACT, location: 7 }, confirm_fields: [] }) }],
    [`${app}/api/admin/website/documents/contact/draft`, { method: 'PUT', headers: userJsonH(), body: json({ expected_revision: 1, content: CONTACT, confirm_fields: ['company_name'] }) }],
    [`${app}/api/admin/website/documents/contact/draft`, { method: 'PUT', headers: userJsonH(), body: json({ expected_revision: 1, content: CONTACT }) }],
    [`${app}/api/admin/website/documents/contact/preview`, { method: 'POST', headers: userJsonH(), body: json({ expected_revision: -1 }) }],
    [`${app}/api/admin/website/documents/contact/publish`, { method: 'POST', headers: userJsonH(), body: json({ preview_token: 'p'.repeat(42) }) }],
    [`${app}/api/admin/website/documents/contact/publish`, { method: 'POST', headers: userJsonH(), body: json({ preview_token: TOKEN_43, extra: 1 }) }],
    [`${app}/api/admin/website/documents/contact/restore`, { method: 'POST', headers: userJsonH(), body: json({ expected_revision: 3, version_id: 'seed' }) }],
    [`${app}/api/admin/website/documents/contact`, { method: 'GET', headers: userH(), body: '{}' }],
    // Headers.
    [`${app}/api/website/content`, { method: 'GET', headers: {} }],
    [`${app}/api/website/content`, { method: 'GET', headers: { ...PUBLIC_H, authorization: `Bearer ${A_TOKEN}` } }],
    [`${app}/api/website/content`, { method: 'GET', headers: { accept: '*/*' } }],
    [`${app}/api/admin/website/documents/contact`, { method: 'GET', headers: {} }],
    [`${app}/api/admin/website/documents/contact`, { method: 'GET', headers: userJsonH() }], // content type without a body
    [`${app}/api/admin/website/documents/contact`, { method: 'GET', headers: { ...userH(), accept: 'application/json' } }],
    [`${app}/api/admin/website/documents/contact`, { method: 'GET', headers: userH(SERVICE) }], // a session key towards the application
    [`${app}/api/admin/website/documents/contact/preview`, { method: 'POST', headers: userH(), body: json({ expected_revision: 2 }) }], // body without its type
    [`${app}/api/admin/website/documents/contact/preview`, { method: 'POST', headers: { ...userJsonH(), 'content-type': 'text/plain' }, body: json({ expected_revision: 2 }) }],
    [`${app}/api/admin/website/documents/contact/preview`, { method: 'POST', headers: { ...userJsonH(), apikey: ANON }, body: json({ expected_revision: 2 }) }],
  ];
  await withRecordingFetch(async (calls) => {
    for (const [url, init] of kong) {
      const g = publishGuard(issued);
      await assert.rejects(g.fetch(url, init), (e) => e.code === 'GUARD_REFUSED', `${url} ${JSON.stringify(init)}`);
      assert.equal(g.closed, true);
    }
    for (const [url, init] of appCases) {
      const g = publishGuard(issued);
      g.allowExpress(45678);
      await assert.rejects(g.fetch(url, init), (e) => e.code === 'GUARD_REFUSED', `${url} ${JSON.stringify(init)}`);
      assert.equal(g.refusals.length, 1);
    }
    assert.equal(calls.length, 0, 'nothing reached the network');
  });
  assert.throws(() => sh.createNetworkGuard({ ledger: issued, runPrefix: PREFIX, protectedUserIds: [], apiKeys: KEYS, profile: 'Publish' }),
    /unknown guard profile/);
  assert.throws(() => sh.createNetworkGuard({ ledger: issued, runPrefix: PREFIX, protectedUserIds: [], apiKeys: KEYS, profile: 'all' }),
    /unknown guard profile/);
  assert.deepEqual(sh.GUARD_PROFILES, ['stack', 'publish']);
});

test('publish guard: the stack profile (the default) still refuses the website routes and the read functions Session 5 needs', async () => {
  await withRecordingFetch(async (calls) => {
    for (const [url, init] of [
      [`${K}/rest/v1/rpc/website_get_published`, { method: 'POST', headers: restPost(), body: '{}' }],
      [`${K}/rest/v1/rpc/website_admin_get_document`, { method: 'POST', headers: restPost(), body: json({ p_actor_id: A_ID, p_doc_key: 'contact' }) }],
      [`${K}/rest/v1/staff_profiles?select=can_manage_website&id=eq.${A_ID}`, { headers: asUser(A_TOKEN) }],
      ['http://127.0.0.1:45678/api/website/content', { method: 'GET', headers: PUBLIC_H }],
      ['http://127.0.0.1:45678/api/admin/website/documents/contact', { method: 'GET', headers: userH() }],
    ]) {
      const g = sh.createNetworkGuard({ ledger: sh.createRequestIdLedger(), runPrefix: PREFIX, protectedUserIds: [SEED], apiKeys: KEYS });
      g.allowExpress(45678);
      await assert.rejects(g.fetch(url, init), (e) => e.code === 'GUARD_REFUSED', url);
    }
    assert.equal(calls.length, 0);
  });
});

// ---- The real routes, clients and loader through the publish guard ----

const OPENAPI_PATHS = ['/rpc/admin_set_staff_website_access', '/rpc/website_admin_get_document', '/rpc/website_discard_draft',
  '/rpc/website_get_published', '/rpc/website_open_preview', '/rpc/website_publish', '/rpc/website_restore_version', '/rpc/website_save_draft',
  '/staff_profiles'];

// Answers like the local stack would (shapes only; no W1 rules modelled
// beyond what the routes need to reach every call of publish.w1db.js).
function publishKong(builtIn) {
  const state = { published: plain(builtIn), draft: plain(builtIn.contact), revision: 0, version: SEED_VERSION, pubVersion: SEED_VERSION,
    generation: 0, n: 0, tokens: [], used: new Set() };
  const j = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const bearer = (init) => (new Headers(init.headers).get('authorization') ?? '').replace(/^Bearer /, '');
  const userOf = (init) => ({ [A_TOKEN]: A_ID, [S_TOKEN]: S_ID })[bearer(init)] ?? null;
  const nextVersion = () => `66666666-6666-4666-8666-${String(++state.n).padStart(12, '0')}`;
  const handler = (u, init) => {
    const p = u.pathname;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if (p === '/rest/v1/') return j(200, { paths: Object.fromEntries(OPENAPI_PATHS.map((x) => [x, {}])) });
    if (p === '/rest/v1/staff_profiles' && init.method === 'GET') {
      const id = u.searchParams.get('id').slice(3);
      if (u.searchParams.get('select') === 'can_manage_website') return j(200, [{ can_manage_website: true }]);
      return j(200, [{ id, full_name: 'X', role: id === A_ID ? 'admin' : 'staff', can_manage_inquiries: false, is_active: true }]);
    }
    if (p === '/auth/v1/admin/users') return j(200, { id: body.email.includes('-pub-a-') ? A_ID : S_ID, email: body.email, aud: 'authenticated' });
    if (p === '/auth/v1/token') {
      const admin = body.email.includes('-pub-a-');
      return j(200, { access_token: admin ? A_TOKEN : S_TOKEN, refresh_token: 'refresh', expires_in: 3600, token_type: 'bearer',
        user: { id: admin ? A_ID : S_ID, email: body.email, aud: 'authenticated' } });
    }
    if (p === '/auth/v1/user') {
      const id = userOf(init);
      return id ? j(200, { id, email: `${PREFIX}pub@example.test`, aud: 'authenticated' }) : j(401, { message: 'invalid token' });
    }
    switch (p.replace(/^\/rest\/v1\/rpc\//, '')) {
      case 'website_get_published': return j(200, state.published);
      case 'website_admin_get_document':
        return j(200, { doc_key: 'contact', draft_revision: state.revision, draft_version_id: state.version, draft_content: state.draft,
          unconfirmed_fields: [], published_version_id: state.pubVersion, published_content: state.published.contact,
          published_generation: state.generation, draft_differs: state.version !== state.pubVersion });
      case 'admin_set_staff_website_access': return j(200, { staff_id: body.p_target_staff_id, can_manage_website: body.p_enabled });
      case 'website_save_draft':
        state.revision += 1; state.version = nextVersion(); state.draft = body.p_content;
        return j(200, { doc_key: 'contact', draft_revision: state.revision, version_id: state.version,
          unconfirmed_fields: body.p_confirm_fields.length ? [] : ['location'] });
      case 'website_open_preview': {
        const token = `${'t'.repeat(41)}${String(state.tokens.length).padStart(2, '0')}`;
        state.tokens.push(token);
        return j(200, { doc_key: 'contact', preview_token: token, expires_at: new Date(Date.now() + 1800000).toISOString(),
          version_id: state.version, draft_revision: state.revision });
      }
      case 'website_publish':
        if (state.used.has(body.p_preview_token) || !state.tokens.includes(body.p_preview_token)) {
          return j(400, { code: 'BW410', message: 'Preview is no longer valid.', details: null, hint: null });
        }
        state.used.add(body.p_preview_token); state.generation += 1; state.pubVersion = state.version;
        state.published = { ...state.published, contact: state.draft };
        return j(200, { doc_key: 'contact', published_version_id: state.version, published_generation: state.generation });
      case 'website_restore_version':
        state.revision += 1; state.version = nextVersion(); state.draft = plain(builtIn.contact);
        return j(200, { doc_key: 'contact', draft_revision: state.revision, version_id: state.version });
      default: return j(599, { message: 'unexpected in the fake' });
    }
  };
  return { state, handler };
}

test('real routes: the requests of publish.w1db.js (real routers, clients, middleware, store and frontend loader) all pass the publish guard', async () => {
  const express = backendRequire('express');
  const { createStaffRouter } = await importRepo('backend/routes/staff.js');
  const { createWebsiteAdminRouter } = await importRepo('backend/routes/websiteAdmin.js');
  const { createWebsitePublicRouter } = await importRepo('backend/routes/websitePublic.js');
  const { createWebsiteContentStore } = await importRepo('backend/services/websiteContentStore.js');
  const { builtInSiteContent, loadSiteContent } = await importRepo('src/data/siteContent.js');
  const kong = publishKong(builtInSiteContent);
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    seen.push({ method: init.method, origin: u.origin, path: u.pathname, headers: [...new Headers(init.headers).keys()].sort(),
      initKeys: Object.keys(init).sort() });
    return u.port === '54321' ? kong.handler(u, init) : original(url, init);
  };
  const ledger = sh.createRequestIdLedger();
  const g = publishGuard(ledger);
  g.stubGlobalFetch();
  const routeErrors = [];
  let server;
  const statuses = [];
  try {
    const service = sh.testClient(SERVICE, g);
    // PUB-0
    assert.equal((await g.fetch(`${K}/rest/v1/`, { method: 'GET', headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` } })).status, 200);
    const pub0 = await service.rpc('website_get_published', {});
    assert.equal(sh.errorCode(pub0.error), null);
    // P0: users, routers, website access
    const tokens = {};
    for (const key of ['a', 's']) {
      const email = `${PREFIX}pub-${key}-1a2b3c4d@example.test`;
      const created = await service.auth.admin.createUser({ email, password: 'pw-123456', email_confirm: true });
      assert.equal(sh.errorCode(created.error), null);
      const signIn = await sh.testClient(ANON, g).auth.signInWithPassword({ email, password: 'pw-123456' });
      assert.equal(sh.errorCode(signIn.error), null);
      tokens[key] = signIn.data.session.access_token;
    }
    const routeService = sh.routeClient(SERVICE, g);
    const store = createWebsiteContentStore(routeService, { createRequestId: () => ledger.issue() });
    const logger = { error: (m) => routeErrors.push(m), warn: () => {}, info: () => {}, log: () => {} };
    const app = express();
    app.locals.supabase = sh.routeClient(ANON, g);
    app.locals.createSupabaseClient = () => sh.routeClient(ANON, g);
    app.locals.createAuthenticatedSupabaseClient = (token) => sh.routeAuthenticatedClient(ANON, token, g);
    app.use('/api/admin/staff', createStaffRouter({ supabaseAdmin: routeService, inviteRedirectTo: sh.INVITE_REDIRECT, logger,
      websiteCmsEnabled: true, websiteStore: store }));
    app.use('/api/website', createWebsitePublicRouter({ enabled: true, store, logger }));
    app.use('/api/admin/website', createWebsiteAdminRouter({ enabled: true, store, logger }));
    app.use('/disabled/api/website', createWebsitePublicRouter({ enabled: false, logger }));
    app.use('/disabled/api/admin/website', createWebsiteAdminRouter({ enabled: false, logger }));
    server = await sh.listenOnTestPort(app);
    g.allowExpress(server.address().port);
    const origin = `http://127.0.0.1:${server.address().port}`;
    // As callRoute in publish.w1db.js.
    const call = async (method, routePath, { token = null, body, accept = false } = {}) => {
      const headers = {};
      if (token !== null) headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (accept) headers.Accept = 'application/json';
      const init = { method, headers };
      if (body !== undefined) init.body = JSON.stringify(body);
      const res = await g.fetch(`${origin}${routePath}`, init);
      const parsed = await res.json();
      statuses.push(`${method} ${routePath.replace(/[0-9a-f-]{36}/, ':id')} ${res.status}`);
      return { status: res.status, body: parsed, cacheControl: res.headers.get('cache-control') };
    };
    const loader = (prefix = '') => loadSiteContent({ fetchImpl: (p, init) => g.fetch(`${origin}${prefix}${p}`, init) });

    assert.equal((await call('PUT', `/api/admin/staff/${S_ID}/website-access`, { token: tokens.a, body: { enabled: true } })).status, 200);
    const p1 = await call('GET', '/api/website/content', { accept: true });
    assert.deepEqual([p1.status, p1.cacheControl, p1.body.data], [200, 'public, max-age=60', plain(builtInSiteContent)]);
    const doc = await call('GET', '/api/admin/website/documents/contact', { token: tokens.s });
    assert.deepEqual([doc.status, doc.cacheControl], [200, 'no-store']);
    const changed = { ...doc.body.data.draft_content, location: 'W1 publish test 1a2b3c, Cavite, Philippines' };
    const saved = await call('PUT', '/api/admin/website/documents/contact/draft', { token: tokens.s,
      body: { expected_revision: doc.body.data.draft_revision, content: changed, confirm_fields: [] } });
    assert.equal(saved.status, 200);
    const p3 = await call('POST', '/api/admin/website/documents/contact/preview', { token: tokens.s, body: { expected_revision: saved.body.data.draft_revision } });
    assert.deepEqual([p3.status, p3.body], [403, { success: false, message: 'Admin access is required.' }]);
    const confirmed = await call('PUT', '/api/admin/website/documents/contact/draft', { token: tokens.a,
      body: { expected_revision: saved.body.data.draft_revision, content: changed, confirm_fields: saved.body.data.unconfirmed_fields } });
    assert.equal(confirmed.status, 200);
    const preview = await call('POST', '/api/admin/website/documents/contact/preview', { token: tokens.a,
      body: { expected_revision: confirmed.body.data.draft_revision } });
    assert.equal(preview.status, 200);
    const token1 = preview.body.data.preview_token;
    assert.equal((await call('POST', '/api/admin/website/documents/contact/publish', { token: tokens.a, body: { preview_token: token1 } })).status, 200);
    const p7 = await call('GET', '/api/website/content', { accept: true });
    assert.deepEqual(p7.body.data.contact, changed);
    const loaded = await loader();
    assert.notEqual(loaded, builtInSiteContent);
    assert.deepEqual(loaded.contact, changed);
    const again = await call('POST', '/api/admin/website/documents/contact/publish', { token: tokens.a, body: { preview_token: token1 } });
    assert.deepEqual([again.status, again.body], [410, { success: false, message: 'This preview is no longer valid. Open a new preview.' }]);
    const doc9 = await call('GET', '/api/admin/website/documents/contact', { token: tokens.a });
    const restored = await call('POST', '/api/admin/website/documents/contact/restore', { token: tokens.a,
      body: { expected_revision: doc9.body.data.draft_revision, version_id: SEED_VERSION } });
    assert.equal(restored.status, 200);
    const preview2 = await call('POST', '/api/admin/website/documents/contact/preview', { token: tokens.a,
      body: { expected_revision: restored.body.data.draft_revision } });
    assert.equal((await call('POST', '/api/admin/website/documents/contact/publish', { token: tokens.a,
      body: { preview_token: preview2.body.data.preview_token } })).status, 200);
    assert.deepEqual((await call('GET', '/api/website/content', { accept: true })).body.data, plain(builtInSiteContent));
    assert.deepEqual(await loader(), plain(builtInSiteContent));
    // P10: the switch off.
    const off = await call('GET', '/disabled/api/website/content', { accept: true });
    assert.deepEqual([off.status, off.cacheControl, off.body], [200, 'no-store', { success: true, data: null }]);
    assert.equal(await loader('/disabled'), builtInSiteContent);
    const offAdmin = await call('GET', '/disabled/api/admin/website/documents/contact', { token: tokens.a });
    assert.deepEqual([offAdmin.status, offAdmin.body.code], [503, 'WEBSITE_CMS_DISABLED']);
  } finally {
    if (server) { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); }
    globalThis.fetch = original;
  }
  assert.deepEqual(g.refusals, [], 'no request of the real routes, clients or loader was refused');
  assert.equal(g.closed, false);
  assert.equal(ledger.pendingCount, 0, 'every issued request ID was sent, in order');
  assert.deepEqual(routeErrors, [], 'the routes logged no failure (BW410 is an expected refusal)');
  assert.equal(statuses.length, 17);
  // What actually reached the "network" behind the guard.
  const kongSeen = seen.filter((s) => s.origin === K);
  const key = (s) => `${s.method} ${s.path}`;
  assert.deepEqual([...new Set(kongSeen.map(key))].sort(), [
    'GET /auth/v1/user', 'GET /rest/v1/', 'GET /rest/v1/staff_profiles', 'POST /auth/v1/admin/users', 'POST /auth/v1/token',
    'POST /rest/v1/rpc/admin_set_staff_website_access', 'POST /rest/v1/rpc/website_admin_get_document', 'POST /rest/v1/rpc/website_get_published',
    'POST /rest/v1/rpc/website_open_preview', 'POST /rest/v1/rpc/website_publish', 'POST /rest/v1/rpc/website_restore_version',
    'POST /rest/v1/rpc/website_save_draft',
  ]);
  assert.equal(kongSeen.filter((s) => key(s) === 'POST /rest/v1/rpc/website_publish').length, 3, 'P6, the refused P8 and P9');
  const appSeen = seen.filter((s) => s.origin !== K);
  assert.equal(appSeen.length, 17 + 3, 'the 17 route calls and the 3 loader calls');
  for (const s of seen) assert.deepEqual(s.initKeys, ['body', 'headers', 'method', 'redirect', 'signal'], key(s));
  assert.deepEqual([...new Set(appSeen.map((s) => s.headers.join()))].sort(), ['accept', 'authorization', 'authorization,content-type']);
});

// ---- The publish test file itself ----

const PUBLISH_FILE = 'backend/test-db/w1/publish.w1db.js';

test('inventory: publish.w1db.js has exactly the 13 tests in order; profile publish; no deletion, invite, mail catcher, port 0 or printed token', () => {
  const src = fs.readFileSync(path.join(REPO, PUBLISH_FILE), 'utf8');
  const titles = [...src.matchAll(/^test\('([^']+)'/gm)].map((m) => m[1]);
  assert.equal(titles.length, 13);
  titles.forEach((t, i) => assert.ok(t.startsWith(PUBLISH_TESTS[i].prefix), `${t} starts with ${PUBLISH_TESTS[i].prefix}`));
  assert.equal(stackTestResults(tap(titles), PUBLISH_TESTS).results.filter((r) => r.result !== 'passed').length, 0,
    'the real titles map onto the expected list');
  const block = (prefix) => {
    const start = src.indexOf(`test('${prefix}`);
    const next = src.indexOf("\ntest('", start + 1);
    return src.slice(start, next < 0 ? undefined : next);
  };
  assert.match(src, /profile: 'publish'/);
  assert.ok(!/removeStaff|DELETE\s+FROM|deleteUser\(|\.inviteUserByEmail\(|MAILPIT|\/api\/v1\/search|\.upsert\(/i.test(src),
    'no deletion, invitation, mail catcher or upsert');
  assert.ok(!/\.listen\(\s*0\b/.test(src) && /listenOnTestPort\(app\)/.test(src), 'the Express server never listens on port 0');
  assert.ok(!/console\.(log|error|warn|info)/.test(src), 'nothing is printed except through the test runner');
  // Tokens: the only diagnostics are the port owners (PUB-0) and the P11
  // evidence, which holds statuses, request IDs, counts and events, never
  // the shared values (tokens, snapshots).
  const diagnostics = [...src.matchAll(/t\.diagnostic\(([^\n]*)\);/g)].map((m) => m[1]);
  assert.equal(diagnostics.length, 2);
  assert.ok(diagnostics.every((d) => !/shared|token|password/i.test(d)), JSON.stringify(diagnostics));
  assert.match(src, /const password = randomBytes\(24\)\.toString\('base64url'\); \/\/ memory only/);
  // Every test after PUB-0 needs its prerequisite, except P11 (always runs).
  for (const t of PUBLISH_TESTS.slice(1, -1)) assert.match(block(t.prefix), /if \(!prerequisites\(t, '[A-Z0-9-]+'\)\) return;/, t.prefix);
  assert.ok(!/prerequisites\(/.test(block('P11:')), 'P11 always runs');
  assert.match(block('P10:'), /prerequisites\(t, 'P0'\)/, 'P10 needs only P0');
  // The switched-off routers get no store; the real routers are mounted as
  // backend/server.js mounts them.
  assert.match(src, /createWebsitePublicRouter\(\{ enabled: false, logger \}\)/);
  assert.match(src, /createWebsiteAdminRouter\(\{ enabled: false, logger \}\)/);
  assert.match(src, /app\.use\('\/api\/admin\/staff', createStaffRouter\(\{/);
  assert.match(src, /websiteCmsEnabled: true, websiteStore: store/);
});

function importGraph(entry) {
  const files = new Set();
  const bare = new Set();
  const visit = (rel) => {
    if (files.has(rel)) return;
    files.add(rel);
    const src = fs.readFileSync(path.join(REPO, rel), 'utf8');
    for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm)) {
      if (m[1].startsWith('.')) visit(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
      else bare.add(m[1]);
    }
  };
  visit(entry);
  return { files: [...files].sort(), bare: [...bare].sort() };
}

test('imports: publish.w1db.js and everything it imports from the repository are pinned; no server.js, no config/.env loaders', () => {
  const { files, bare } = importGraph(PUBLISH_FILE);
  for (const f of files) assert.ok(PINNED_FILES[f], `${f} is pinned`);
  for (const f of files) assert.ok(!/^backend\/(server\.js|config\/)/.test(f), `${f} must not be imported (it loads backend/.env)`);
  for (const f of ['backend/routes/websiteAdmin.js', 'backend/routes/websitePublic.js', 'backend/routes/staff.js',
    'backend/services/websiteContentStore.js', 'backend/services/websiteCreatorLabels.js', 'src/data/siteContent.js']) {
    assert.ok(files.includes(f), `${f} is in the graph`);
  }
  for (const b of bare) {
    assert.ok(/^node:/.test(b) || ['express', 'express-rate-limit', 'pg', '@supabase/supabase-js'].includes(b), `unexpected package ${b}`);
  }
  const src = files.map((f) => fs.readFileSync(path.join(REPO, f), 'utf8')).join('\n');
  assert.ok(!/dotenv|import\.meta\.env/.test(src), 'no dotenv and no Vite environment in the graph');
  const reads = [...new Set(src.match(/process\.env(\.[A-Za-z0-9_]+|\[[^\]]+\])/g))].sort();
  assert.deepEqual(reads, ['process.env.SUPABASE_AUTH_REDIRECT_URL', 'process.env.W1_TEST_RUN', 'process.env[envName]'],
    'the same three reads as the stack test (each harmless in the cleaned child environment)');
  assert.deepEqual(cleanChildEnv({ SUPABASE_AUTH_REDIRECT_URL: 'https://x', TEST_DB_URL: 'x', WEBSITE_CMS_ENABLED: 'true' }, TAG), { W1_TEST_RUN: TAG });
});
