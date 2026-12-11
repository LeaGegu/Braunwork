// Database-free unit tests for the STACK step: w1stack.mjs (session side) and
// backend/test-db/w1/stackHelpers.js (test side). Written 2026-12-09 (G2);
// revised 2026-12-09 (G2 remediation after the G3 review); revised
// 2026-12-10 (C3: the Auth cleanup tests became read-only evidence tests).
// Run: node --test tools/offline-db-session/w1stack.test.mjs
// Nothing here starts Docker or Supabase, runs the Supabase CLI, connects to
// a database or runs SQL: CLI, Docker, database, PostgREST, GoTrue and
// Mailpit are fakes, and the only servers are throwaway ones on 127.0.0.1
// (random ports). The "keys" are fake JWT-shaped strings.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import dgram from 'node:dgram';
import dns from 'node:dns';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { StepError } from './mg2.mjs';
import {
  CONTAINERS, PARTIAL_KEY_CHARS, SERVICE_ROLES, STACK_TESTS, authRows,
  classifyAuthRows, containerIps, createStackOps, ipArraySql, isLocalKey,
  parseIpList, parseStackOutput, parseStatusKeys, parseTapTests, quietCheck, readLocalKeys, redactSecrets, runStackStep,
  safeMessage, stackTestResults, summarizeBackends,
} from './w1stack.mjs';
import { PINNED_FILES, W1_TEST_PLAN, cleanChildEnv, evaluateStep, runStepProcess } from './w1tests.mjs';
import * as sh from '../../backend/test-db/w1/stackHelpers.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const backendRequire = createRequire(path.join(REPO, 'backend', 'package.json'));
const TAG = 'abcdef12';
const SEED = '11111111-1111-4111-8111-111111111111';
const NEW1 = '12345678-1234-4123-8123-123456789abc';
const NEW2 = '87654321-4321-4321-8321-cba987654321';

// Fake JWT-shaped strings (not real keys; never valid anywhere). The
// signature is a hash of the payload, so every fake key is different.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fakeJwt = (payload, header = { alg: 'HS256', typ: 'JWT' }) =>
  `${b64(header)}.${b64(payload)}.${createHash('sha256').update(JSON.stringify(payload)).digest('base64url')}`;
const SERVICE = fakeJwt({ iss: 'supabase-demo', role: 'service_role', exp: 1983812996 });
const ANON = fakeJwt({ iss: 'supabase-demo', role: 'anon', exp: 1983812996 });
const statusJson = (over = {}) => JSON.stringify({ API_URL: 'http://127.0.0.1:54321', ANON_KEY: ANON, SERVICE_ROLE_KEY: SERVICE,
  DB_URL: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', ...over });

// ---- Keys ----

test('keys: only local CLI JWTs with the right role are accepted (same rule on both sides)', () => {
  const cases = [
    [SERVICE, 'service_role', true], [ANON, 'anon', true], [SERVICE, 'anon', false], [ANON, 'service_role', false],
    [fakeJwt({ iss: 'supabase', role: 'service_role', exp: 1983812996 }), 'service_role', false],
    [fakeJwt({ iss: 'supabase-demo', role: 'service_role', exp: 1983812996 }, { alg: 'none', typ: 'JWT' }), 'service_role', false],
    [fakeJwt({ iss: 'supabase-demo', role: 'service_role', exp: 1000 }), 'service_role', false],
    [fakeJwt({ iss: 'supabase-demo', role: 'service_role' }), 'service_role', false],
    ['sb_secret_abcdefghijklmnop', 'service_role', false], [SERVICE.split('.').slice(0, 2).join('.'), 'service_role', false],
    [null, 'anon', false], [`${SERVICE}=`, 'service_role', false],
  ];
  for (const [token, role, expected] of cases) {
    assert.equal(isLocalKey(token, role), expected, `w1stack ${role} ${String(token).slice(0, 12)}`);
    assert.equal(sh.isLocalKey(token, role), expected, `stackHelpers ${role} ${String(token).slice(0, 12)}`);
  }
});

test('keys: the status JSON is parsed; extra text around it is ignored; anything else fails closed without echoing output', () => {
  assert.deepEqual(parseStatusKeys(`Stopped services: [x]\n${statusJson()}\n`), { serviceKey: SERVICE, anonKey: ANON });
  const refused = [
    ['no json here', /no JSON object/],
    ['{ not json', /no JSON object|not valid JSON/],
    ['{"a": }', /not valid JSON/],
    [statusJson({ API_URL: 'http://localhost:54321' }), /API URL/],
    [statusJson({ API_URL: 'https://abc.supabase.co' }), /API URL/],
    [statusJson({ SERVICE_ROLE_KEY: undefined }), /SERVICE_ROLE_KEY/],
    [statusJson({ SERVICE_ROLE_KEY: 'sb_secret_abcdefghijklmnop' }), /SERVICE_ROLE_KEY/],
    [statusJson({ SERVICE_ROLE_KEY: ANON }), /SERVICE_ROLE_KEY/],
    [statusJson({ ANON_KEY: 'sb_publishable_abcdefghijk' }), /ANON_KEY/],
    [statusJson({ ANON_KEY: SERVICE }), /ANON_KEY/],
  ];
  for (const [text, re] of refused) {
    assert.throws(() => parseStatusKeys(text), (e) => e instanceof StepError && re.test(e.message)
      && !e.message.includes(SERVICE) && !e.message.includes(ANON) && !e.message.includes('postgres:postgres'), text.slice(0, 40));
  }
});

test('keys: readLocalKeys runs exactly `status -o json` with the pinned CLI, quietly; a failure reports the exit code only', () => {
  const calls = [];
  const spawn = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { status: 0, stdout: statusJson(), stderr: '' }; };
  assert.deepEqual(readLocalKeys({ supabase: 'C:/cli/supabase.exe', repo: REPO, spawn }), { serviceKey: SERVICE, anonKey: ANON });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'C:/cli/supabase.exe');
  assert.deepEqual(calls[0].args, ['status', '-o', 'json']);
  assert.deepEqual(calls[0].opts.stdio, ['ignore', 'pipe', 'pipe']);
  assert.equal(calls[0].opts.windowsHide, true);
  assert.equal(calls[0].opts.env, undefined, 'no keys or extra variables are passed in the environment');
  const failing = () => ({ status: 1, stdout: statusJson(), stderr: `oops ${SERVICE}` });
  assert.throws(() => readLocalKeys({ supabase: 'x', repo: REPO, spawn: failing }),
    (e) => e instanceof StepError && /exit 1/.test(e.message) && !e.message.includes(SERVICE));
  assert.throws(() => readLocalKeys({ supabase: '', repo: REPO, spawn }), StepError);
});

// ---- Addresses and backends ----

test('addresses: plain IPv4 only (1-8, distinct); loopback, IPv6, junk and SQL are refused; the SQL array is built from checked values', () => {
  assert.deepEqual(parseIpList('172.18.0.5 \n'), ['172.18.0.5']);
  assert.deepEqual(parseIpList('172.18.0.5 10.0.0.2 '), ['172.18.0.5', '10.0.0.2']);
  const nine = Array.from({ length: 9 }, (_, i) => `172.18.0.${i + 2}`).join(' ');
  for (const bad of ['', '   ', '127.0.0.1', '0.0.0.0', '::1', 'fe80::1', '256.1.1.1', "1.2.3.4'); DROP TABLE x; --", '1.2.3.4 1.2.3.4', 'abc', nine]) {
    assert.throws(() => parseIpList(bad), StepError, bad);
  }
  assert.equal(ipArraySql(['172.18.0.5', '172.18.0.6']), "ARRAY['172.18.0.5', '172.18.0.6']::text[]");
  assert.throws(() => ipArraySql(["1.2.3.4'"]), StepError);
});

test('addresses: containerIps inspects exactly the two local containers; a shared address is refused', () => {
  const calls = [];
  const spawn = (cmd, args) => {
    calls.push(args);
    return { status: 0, stdout: args.at(-1) === CONTAINERS.postgrest ? '172.18.0.5 ' : '172.18.0.6 ' };
  };
  assert.deepEqual(containerIps({ docker: 'docker.exe', spawn }), { postgrestIps: ['172.18.0.5'], authIps: ['172.18.0.6'] });
  assert.deepEqual(calls.map((a) => a.at(-1)), ['supabase_rest_Braunwork', 'supabase_auth_Braunwork']);
  assert.ok(calls.every((a) => a[0] === 'inspect' && a[1] === '--format'));
  assert.throws(() => containerIps({ docker: 'docker.exe', spawn: () => ({ status: 0, stdout: '172.18.0.5' }) }), /share an address/);
  assert.throws(() => containerIps({ docker: 'docker.exe', spawn: () => ({ status: 1, stdout: '' }) }), /docker inspect/);
});

const IPS = Object.freeze({ postgrestIps: ['172.18.0.5'], authIps: ['172.18.0.6'] });
const row = (over = {}) => ({ pid: 1, usename: 'authenticator', application_name: 'postgrest', backend_type: 'client backend',
  state: 'idle', addr: '172.18.0.5', in_xact: false, locks: 0, ...over });
const authRow = (over = {}) => row({ pid: 2, usename: 'supabase_auth_admin', application_name: '', addr: '172.18.0.6', ...over });
const S0 = Object.freeze({ postgrest: 1, auth: 1 });

test('backends: only plain idle connections are quiet; sources, identification and unidentified connections are recorded', () => {
  assert.deepEqual(SERVICE_ROLES, { postgrest: 'authenticator', auth: 'supabase_auth_admin' });
  const s = summarizeBackends({ rows: [row(), authRow()], prepared: 0 }, IPS);
  assert.deepEqual([s.postgrest, s.auth, s.authenticator, s.authAdmin, s.busy.length, s.prepared, s.unidentified.length], [1, 1, 1, 1, 0, 0, 0]);
  assert.deepEqual(s.observed.map((o) => o.source).sort(), ['auth', 'postgrest']);
  for (const busy of [{ state: 'active' }, { state: 'idle in transaction' }, { state: 'idle in transaction (aborted)' }, { in_xact: true }, { locks: 1 }]) {
    assert.equal(summarizeBackends({ rows: [row(busy)], prepared: 0 }, IPS).busy.length, 1, JSON.stringify(busy));
    assert.equal(summarizeBackends({ rows: [authRow(busy)], prepared: 0 }, IPS).busy.length, 1, `auth ${JSON.stringify(busy)}`);
  }
  // A service role from another address, or another role from a service
  // address, cannot be told apart: unidentified. Busy is still counted.
  const odd = summarizeBackends({ rows: [
    row({ addr: '10.0.0.9' }), authRow({ addr: '', state: 'active' }), row({ pid: 5, usename: 'postgres' }), authRow({ pid: 6, usename: 'authenticator' }),
  ], prepared: 0 }, IPS);
  assert.deepEqual(odd.unidentified.map((u) => `${u.source}:${u.usename}`).sort(),
    ['auth:authenticator', 'other:authenticator', 'other:supabase_auth_admin', 'postgrest:postgres']);
  assert.equal(odd.busy.length, 1, 'a busy service connection from an unknown address is still busy');
  assert.deepEqual([odd.authenticator, odd.authAdmin], [0, 0], 'none of these identifies a service');
});

test('backends: quietCheck waits for quiet (busy, prepared and both counts vs S0) and records identification', async () => {
  const states = [
    { rows: [row({ state: 'active' }), authRow()], prepared: 0 },
    { rows: [row(), row({ pid: 3 }), authRow()], prepared: 0 }, // more PostgREST connections than S0
    { rows: [row(), authRow(), authRow({ pid: 4 })], prepared: 0 }, // more GoTrue connections than S0
    { rows: [row(), authRow()], prepared: 0 },
  ];
  let polls = 0;
  const ops = { backends: async () => { polls += 1; return states.shift() ?? { rows: [row(), authRow()], prepared: 0 }; } };
  const q = await quietCheck({ ops, ips: IPS, s0: S0, timeoutMs: 10000, pollMs: 0, sleep: async () => {}, alive: () => {} });
  assert.equal(polls, 4);
  assert.deepEqual([q.busy.length, q.postgrest, q.auth, q.seen.postgrest, q.seen.auth], [0, 1, 1, true, true]);
  const stuck = { backends: async () => ({ rows: [row({ in_xact: true })], prepared: 1 }) };
  const s = await quietCheck({ ops: stuck, ips: IPS, s0: S0, timeoutMs: 0, pollMs: 0, sleep: async () => {}, alive: () => {} });
  assert.deepEqual([s.busy.length, s.prepared, s.seen.postgrest, s.seen.auth], [1, 1, true, false]);
  const nobody = await quietCheck({ ops: { backends: async () => ({ rows: [], prepared: 0 }) }, ips: IPS, s0: S0, timeoutMs: 0,
    pollMs: 0, sleep: async () => {}, alive: () => {} });
  assert.deepEqual([nobody.busy.length, nobody.seen.postgrest, nobody.seen.auth], [0, false, false], 'no connection is not identification');
  await assert.rejects(quietCheck({ ops: stuck, ips: IPS, s0: S0, timeoutMs: 0, sleep: async () => {},
    alive: () => { throw new StepError('Supabase is no longer running'); } }), StepError);
});

// ---- Output ----

test('output: the keys and anything key-like are redacted; clean output is unchanged', () => {
  const other = fakeJwt({ sub: NEW1, role: 'authenticated' });
  const r = redactSecrets(`a ${SERVICE} b ${ANON} c ${other} d sb_secret_xyz123 e sb_publishable_abc`, [SERVICE, ANON]);
  assert.equal(r.found, true);
  assert.equal(r.text, 'a [REDACTED] b [REDACTED] c [REDACTED] d [REDACTED] e [REDACTED]');
  const line = 'STACK-NETWORK refused=0 unexpected=0 requests=3 sockets=3 connects=3 dns=0 udp=0 late=0 pendingRequestIds=0';
  const clean = redactSecrets(`# tests 6\n${line}\nok 1 - STACK-0: Docker owns the local ports\n`, [SERVICE, ANON]);
  assert.equal(clean.found, false);
  assert.equal(clean.text, `# tests 6\n${line}\nok 1 - STACK-0: Docker owns the local ports\n`);
});

test('output: any 16-character piece of a key\'s payload or signature is redacted; the shared JWT header and shorter pieces are not', () => {
  assert.equal(PARTIAL_KEY_CHARS, 16);
  const [header, payload, signature] = SERVICE.split('.');
  const sigPiece = signature.slice(5, 25);
  const r = redactSecrets(`token=${sigPiece} and more`, [SERVICE, ANON]);
  assert.equal(r.found, true);
  assert.equal(r.text, 'token=[REDACTED] and more');
  const pay = redactSecrets(`x-${payload.slice(3, 3 + PARTIAL_KEY_CHARS)}-y`, [SERVICE]);
  assert.deepEqual([pay.found, pay.text], [true, 'x-[REDACTED]-y'], 'the run around the piece is kept, only the piece is masked');
  const anonPiece = redactSecrets(`(${ANON.split('.')[2].slice(-PARTIAL_KEY_CHARS)})`, [SERVICE, ANON]);
  assert.deepEqual([anonPiece.found, anonPiece.text], [true, '([REDACTED])']);
  assert.equal(redactSecrets(`h=${header}`, [SERVICE, ANON]).found, false, 'the header is the same for every local key and not secret');
  assert.equal(redactSecrets(`p=${signature.slice(0, PARTIAL_KEY_CHARS - 1)}!`, [SERVICE]).found, false, 'a 15-character piece alone is not flagged');
});

const NET_FIELDS = Object.freeze({ refused: 0, unexpected: 0, requests: 20, sockets: 9, connects: 9, dns: 0, udp: 0, late: 0, pendingRequestIds: 0 });
const netLine = (o = {}) => `STACK-NETWORK ${Object.entries({ ...NET_FIELDS, ...o }).map(([k, v]) => `${k}=${v}`).join(' ')}\n`;

test('output: the last network line (all nine fields) and every created user are read; other lines are ignored', () => {
  const text = [
    netLine({ refused: 9 }).trim(),
    `STACK-CREATED-USER ${NEW1}`, `STACK-CREATED-USER ${NEW1}`, '# STACK-CREATED-USER 00000000-0000-4000-8000-000000000000',
    `STACK-CREATED-USER ${NEW2}\r`, 'STACK-CREATED-USER not-a-uuid',
    'STACK-NETWORK refused=0 unexpected=0 requests=12 sockets=7 pendingRequestIds=0', // old format: ignored
    netLine({ requests: 12, sockets: 7, connects: 8, dns: 1, udp: 2, late: 3, pendingRequestIds: 4 }).trim(), 'ok 5 - RE-8',
  ].join('\n');
  assert.deepEqual(parseStackOutput(text), {
    network: { refused: 0, unexpected: 0, requests: 12, sockets: 7, connects: 8, dns: 1, udp: 2, late: 3, pendingRequestIds: 4 },
    createdUsers: [NEW1, NEW2] });
  assert.deepEqual(parseStackOutput('# tests 6\nSTACK-NETWORK refused=0 unexpected=0 requests=1 sockets=1 pendingRequestIds=0\n'),
    { network: null, createdUsers: [] }, 'a line without the audit fields is no network report');
});

const TITLES = Object.freeze([
  'STACK-0: Docker owns the local ports', 'AR-6: the last-admin rule still answers BW001 through PostgREST; nothing changes',
  'W-T1-a / W-C-b / TX-4 (STACK-1): the six W1 change calls succeed', 'STACK-2: error codes and HTTP statuses',
  'RE-8: the real staff invitation route', 'STACK-A1 (ancillary, not an acceptance item): invite e-mail',
]);
function tap({ fail = [], titles = TITLES } = {}) {
  const lines = titles.map((t, i) => `${fail.includes(i) ? 'not ok' : 'ok'} ${i + 1} - ${t}`);
  const failed = titles.filter((_, i) => fail.includes(i)).length;
  return `${lines.join('\n')}\n# tests ${titles.length}\n# suites 0\n# pass ${titles.length - failed}\n# fail ${failed}\n# cancelled 0\n# skipped 0\n# todo 0\n`;
}

test('test results: each of the six tests is mapped to its register IDs; STACK-A1 is ancillary; missing, duplicate and unknown tests are reported', () => {
  assert.deepEqual(STACK_TESTS.map((t) => t.ids), [[], ['AR-6'], ['W-T1-a', 'W-C-b', 'TX-4'], [], ['RE-8'], []]);
  assert.deepEqual(STACK_TESTS.map((t) => t.ancillary === true), [false, false, false, false, false, true]);
  assert.deepEqual(parseTapTests('ok 1 - a\n  ok 1 - sub\nnot ok 2 - b\nok 3 - c # SKIP x\nok 4 - d # TODO\n'),
    [{ title: 'a', ok: true, skipped: false }, { title: 'b', ok: false, skipped: false }, { title: 'c', ok: false, skipped: true },
      { title: 'd', ok: false, skipped: false }]);
  // STACK-A1 failing: RE-8 still reads as passed.
  const r = stackTestResults(tap({ fail: [5] }));
  assert.deepEqual(r.results.map((t) => t.result), ['passed', 'passed', 'passed', 'passed', 'passed', 'failed']);
  assert.deepEqual(r.results[4], { test: 'RE-8', ids: ['RE-8'], ancillary: false, result: 'passed' });
  assert.deepEqual(r.results[5].ancillary, true);
  assert.deepEqual(r.unexpected, []);
  const odd = stackTestResults(tap({ titles: [...TITLES.slice(0, 4), TITLES[3], 'something else'] }));
  assert.deepEqual(odd.results.map((t) => t.result), ['passed', 'passed', 'passed', 'duplicate', 'not run', 'not run']);
  assert.deepEqual(odd.unexpected, ['something else']);
});

// ---- Auth rows: ownership (read-only evidence since C3, 2026-12-10) ----

const runEmail = (s) => `w1-test-${TAG}-${s}@example.test`;

test('auth ownership: users need this run\'s exact address; audit entries need a JSON value that IS such an address or a proven user\'s ID', () => {
  const users = [
    { id: SEED, email: 'local-admin@example.test' },
    { id: NEW1, email: runEmail('stack-admin-1a2b3c4d') },
    { id: NEW2, email: runEmail('1a2b3c4d') },
    { id: '22222222-2222-4222-8222-222222222299', email: 'w1-test-00000000-1a2b3c4d@example.test' },
    { id: '33333333-3333-4333-8333-333333333333', email: 'someone@example.test' },
    { id: '66666666-6666-4666-8666-666666666666', email: `${runEmail('x')}.evil.invalid` },
  ];
  const audits = [
    { id: 'a0', payload: '{"old":true}' },
    { id: 'a1', payload: JSON.stringify({ traits: { user_email: runEmail('stack-invite-1') } }) },
    { id: 'a2', payload: JSON.stringify({ actor_id: NEW1, action: 'login' }) },
    { id: 'a3', payload: '{"actor_id":"44444444-4444-4444-8444-444444444444","action":"login"}' },
    { id: 'a4', payload: '{"traits":{"user_id":"55555555-5555-4555-8555-555555555555"}}' },
    { id: 'a5', payload: JSON.stringify({ note: `mail to ${runEmail('stack-x')} failed` }) }, // contains, does not equal
    { id: 'a6', payload: `not json ${runEmail('stack-x')}` }, // unreadable: never owned
    { id: 'a7', payload: JSON.stringify({ traits: { user_email: 'w1-test-00000000-stack-x@example.test' } }) }, // another run
    { id: 'a8', payload: JSON.stringify({ [runEmail('as-key')]: 'value' }) }, // a key, not a value
  ];
  const c = classifyAuthRows({ runTag: TAG, u0: [SEED], a0: ['a0'], users, audits,
    createdUsers: ['55555555-5555-4555-8555-555555555555', SEED] });
  assert.deepEqual(c.ownedUsers, [NEW1, NEW2]);
  assert.deepEqual(c.unownedUsers, ['22222222-2222-4222-8222-222222222299', '33333333-3333-4333-8333-333333333333', '66666666-6666-4666-8666-666666666666']);
  // C1 (2026-12-09): a4 names a user the test only REPORTED (no such user
  // with this run's address exists): never owned; the ID is a blocker.
  assert.deepEqual(c.ownedAudit, ['a1', 'a2']);
  assert.deepEqual(c.unownedAudit, ['a3', 'a4', 'a5', 'a6', 'a7', 'a8']);
  assert.equal(c.reportedPreexisting.length, 1, 'a reported ID that existed before is flagged');
  assert.deepEqual(c.reportedUnowned, ['55555555-5555-4555-8555-555555555555'], 'a reported ID that is not a proven user is flagged');
  assert.throws(() => classifyAuthRows({ runTag: 'w1-test-%', u0: [], a0: [], users: [], audits: [] }), StepError);
});

test('C3: the Auth cleanup and the exact restoration check are gone; the Auth evidence read is two plain SELECTs and the module has no write SQL', async () => {
  const mod = await import('./w1stack.mjs');
  for (const name of ['cleanupStackAuth', 'authSnapshot', 'authTableList', 'compareAuthSnapshots', 'REQUIRED_AUTH_TABLES']) {
    assert.equal(name in mod, false, `${name} was removed`);
  }
  const sql = [];
  const rows = await authRows(async (fn) => fn(async (q) => { sql.push(q); return []; }));
  assert.deepEqual(rows, { users: [], audits: [] });
  assert.equal(sql.length, 2);
  assert.ok(sql.every((s) => /^SELECT id::text AS id, (email|payload::text AS payload) FROM auth\.(users|audit_log_entries) ORDER BY 1$/.test(s)), sql.join('\n'));
  const src = fs.readFileSync(path.join(REPO, 'tools/offline-db-session/w1stack.mjs'), 'utf8');
  assert.ok(!/\b(DELETE FROM|INSERT INTO|UPDATE auth|TRUNCATE)\b|'(BEGIN|COMMIT)'/.test(src), 'no write statement and no transaction control left');
  assert.equal(safeMessage(Object.assign(new Error(`relation x ${SERVICE}`), { code: '42501' })), 'error code 42501',
    'a foreign message (which could hold anything) is reduced to its code');
});

test('ops: the real operations need the CLI path, Docker path and read-only function; there is no write operation', () => {
  assert.throws(() => createStackOps({ supabase: 'x', docker: 'y', repo: REPO }), /did not provide/);
  const ops = createStackOps({ supabase: 'x', docker: 'y', repo: REPO, readOnly: async () => {} });
  assert.deepEqual(Object.keys(ops).sort(), ['authIds', 'authRows', 'backends', 'containerIps', 'readKeys']);
});

// ---- runStackStep with fake operations ----

const STACK_STEP = W1_TEST_PLAN.at(-1);
const OK_STDOUT = `STACK-CREATED-USER ${NEW1}\n${netLine()}${tap()}`;
const OK_AUTH_ROWS = Object.freeze({
  users: [{ id: SEED, email: 'local-admin@example.test' }, { id: NEW1, email: `w1-test-${TAG}-stack-admin-1@example.test` }],
  audits: [{ id: 'a0', payload: '{}' }, { id: 'a1', payload: JSON.stringify({ actor_id: NEW1, action: 'login' }) }],
});

function stackFixture(over = {}) {
  const calls = [];
  const logs = [];
  const report = { blockers: [] };
  let backendCalls = 0;
  const ops = {
    containerIps: async () => { calls.push('ips'); return IPS; },
    backends: async () => { calls.push('backends'); backendCalls += 1; return over.backends?.(backendCalls) ?? { rows: [row(), authRow()], prepared: 0 }; },
    authIds: async () => { calls.push('ids'); return { users: [SEED], audits: ['a0'] }; },
    authRows: async () => {
      calls.push('authRows');
      if (over.authRowsFail) throw over.authRowsFail();
      return over.authRows ?? OK_AUTH_ROWS;
    },
    readKeys: async () => { calls.push('keys'); if (over.keysFail) throw over.keysFail; return { serviceKey: SERVICE, anonKey: ANON }; },
  };
  let seenOpts = null;
  const runStep = async (step, opts) => {
    seenOpts = { message: { ...opts.message }, messageRef: opts.message, secretsRef: opts.secrets, secrets: [...opts.secrets],
      registryFile: opts.registryFile };
    calls.push('child');
    return { exit: 0, ms: 5, messageSent: true, leakFound: false, overflow: false, exitConfirmed: true, ipcProblem: null, stdout: OK_STDOUT,
      ...over.run };
  };
  const ctx = {
    ops: over.noOps ? null : ops, opsError: over.opsError, runStep, evaluate: evaluateStep, repo: REPO, dir: os.tmpdir(), env: {},
    isRunning: over.isRunning ?? (() => true), alive: () => {}, runTag: TAG, report, sleep: async () => {}, quietMs: over.quietMs ?? 0, pollMs: 0,
    log: (step, ok, detail) => logs.push({ step, ok, detail }), registryFile: 'C:/x/active-step.json',
  };
  return { ctx, calls, logs, report, opts: () => seenOpts };
}

test('stack step: a clean run passes; keys go only into the IPC message and the scan list, which is emptied afterwards; Auth rows are evidence only', async () => {
  const f = stackFixture();
  const r = await runStackStep(STACK_STEP, f.ctx);
  assert.equal(r.ev.ok, true, r.ev.reason);
  assert.deepEqual(f.report.blockers, []);
  const o = f.opts();
  assert.deepEqual(o.message, { type: 'stack-session', serviceKey: SERVICE, anonKey: ANON, postgrestIps: ['172.18.0.5'], authIps: ['172.18.0.6'] });
  assert.doesNotThrow(() => sh.validateSessionMessage(o.message), 'the session message passes the child\'s exact check');
  assert.deepEqual(o.secrets, [SERVICE, ANON]);
  assert.equal(o.registryFile, 'C:/x/active-step.json', 'the child is registered for the watchdog');
  assert.equal(o.secretsRef.length, 0, 'the scan list is emptied after the run');
  assert.ok(!('serviceKey' in o.messageRef) && !('anonKey' in o.messageRef), 'the keys are removed from the message after the run');
  const order = f.calls.filter((c) => typeof c === 'string');
  assert.ok(order.indexOf('keys') > order.indexOf('ids') && order.indexOf('keys') < order.indexOf('child'), 'keys are read last, just before the child');
  assert.ok(order.indexOf('authRows') > order.indexOf('child'), 'the Auth evidence is read after the child');
  assert.deepEqual(r.detail.authEvidence, { newUsersOfThisRun: 1, newAuditEntriesOfThisRun: 1, unownedUsers: 0, unownedAudit: 0,
    reportedPreexisting: 0, reportedUnowned: 0, cleanup: 'none (removed by the verified rebuild)' });
  assert.equal('authRestored' in r.detail, false, 'no restoration is claimed');
  assert.deepEqual(r.detail.after.identified, { postgrest: true, gotrue: true });
  assert.deepEqual(r.detail.tests.results.map((t) => t.result), Array(6).fill('passed'));
  assert.ok(!JSON.stringify(f.logs).includes(SERVICE) && !JSON.stringify(r).includes(SERVICE) && !JSON.stringify(r).includes(ANON),
    'no key in the log or the result');
  assert.ok(!JSON.stringify(f.logs).includes('local-admin@example.test'), 'no Auth row content is logged (counts only)');
});

test('stack step: any preparation failure is a blocker; the child is not started and no key is read after it', async () => {
  for (const [over, re] of [
    [{ noOps: true, opsError: new StepError('STACK: the session did not provide the pinned CLI path') }, /did not provide/],
    [{ noOps: true }, /no stack operations/],
    [{ keysFail: new StepError('STACK: ANON_KEY is missing or is not a local CLI key') }, /ANON_KEY/],
    [{ keysFail: Object.assign(new Error(`boom ${SERVICE}`), { code: 'ENOENT' }) }, /error code ENOENT/],
    [{ backends: () => ({ rows: [row({ usename: 'postgres' })], prepared: 0 }) }, /cannot be told apart/],
  ]) {
    const f = stackFixture(over);
    const r = await runStackStep(STACK_STEP, f.ctx);
    assert.equal(r.ev.ok, false);
    assert.match(r.ev.reason, /^preparation failed, the step was not started: /);
    assert.match(r.ev.reason, re);
    assert.ok(!r.ev.reason.includes(SERVICE), 'foreign error text is not shown');
    assert.ok(!f.calls.includes('child'));
    assert.equal(f.report.blockers.length, 1);
    assert.match(f.report.blockers[0], /^STACK: preparation failed, the step was not started: /);
    if (!over.keysFail) assert.ok(!f.calls.includes('keys'), 'no key is read after a failure');
  }
});

test('stack step: leaks, IPC problems, overflow, network findings, identification, unexplained Auth rows or a failed evidence read are blockers', async () => {
  const cases = [
    [{ run: { leakFound: true } }, /a key, a piece of a key or a key-like value appeared/],
    [{ run: { ipcProblem: 'the test process sent an unexpected message' } }, /session channel: the test process sent an unexpected message/],
    [{ run: { overflow: true } }, /exceeded 32 MB/],
    [{ run: { stdout: tap() } }, /STACK-NETWORK line\) is missing/],
    [{ run: { stdout: `${netLine({ refused: 1 })}${tap()}` } }, /1 refused request/],
    [{ run: { stdout: `${netLine({ unexpected: 2 })}${tap()}` } }, /2 unexpected connection/],
    [{ run: { stdout: `${netLine({ connects: 0 })}${tap()}` } }, /socket audit saw 0 connection attempt/],
    [{ run: { stdout: `${netLine({ sockets: 0 })}${tap()}` } }, /0 connected socket/],
    [{ run: { stdout: `${netLine({ late: 1 })}${tap()}` } }, /1 message\(s\) after the session message/],
    [{ backends: () => ({ rows: [authRow()], prepared: 0 }) }, /PostgREST was not positively identified/],
    [{ backends: () => ({ rows: [row()], prepared: 0 }) }, /GoTrue was not positively identified/],
    [{ backends: (n) => ({ rows: n === 1 ? [row(), authRow()] : [row(), authRow(), authRow({ pid: 7, usename: 'postgres' })], prepared: 0 }) },
      /cannot be told apart by address and role: postgres@172\.18\.0\.6/],
    [{ authRows: { users: OK_AUTH_ROWS.users, audits: [...OK_AUTH_ROWS.audits, { id: 'x', payload: '{}' }] } },
      /0 new Auth user\(s\) and 1 new audit entr\(ies\) cannot be proven to belong to this run \(unexplained Auth activity\)/],
    [{ authRows: { users: [...OK_AUTH_ROWS.users, { id: NEW2, email: 'someone@example.test' }], audits: OK_AUTH_ROWS.audits } },
      /1 new Auth user\(s\) .* cannot be proven to belong to this run/],
    [{ run: { stdout: `STACK-CREATED-USER ${SEED}\n${netLine()}${tap()}` } }, /existed before the step/],
    [{ authRowsFail: () => Object.assign(new Error('permission denied'), { code: '42501' }) }, /Auth rows could not be read for the evidence \(error code 42501\)/],
  ];
  for (const [over, re] of cases) {
    const f = stackFixture(over);
    const r = await runStackStep(STACK_STEP, f.ctx);
    assert.equal(r.ev.ok, false, re.source);
    assert.ok(f.report.blockers.some((b) => re.test(b)), `${re.source}: ${JSON.stringify(f.report.blockers)}`);
  }
});

test('stack step: the Auth evidence is still read after a failed or crashed test file, and when a service was not identified', async () => {
  const f = stackFixture({ run: { exit: 1, stdout: `STACK-CREATED-USER ${NEW1}\n${netLine()}${tap({ fail: [1, 2] })}` } });
  const r = await runStackStep(STACK_STEP, f.ctx);
  assert.equal(r.ev.ok, false);
  assert.deepEqual(f.report.blockers, []);
  assert.ok(f.calls.includes('authRows'));
  assert.deepEqual(r.detail.tests.results.map((t) => t.result), ['passed', 'failed', 'failed', 'passed', 'passed', 'passed']);
  const crashed = stackFixture({ run: { exit: 1, stdout: `STACK-CREATED-USER ${NEW1}\n` } });
  await runStackStep(STACK_STEP, crashed.ctx);
  assert.ok(crashed.calls.includes('authRows'), 'evidence even without the network line');
  assert.ok(crashed.report.blockers.some((b) => /STACK-NETWORK/.test(b)));
  const unseen = stackFixture({ backends: () => ({ rows: [], prepared: 0 }) });
  await runStackStep(STACK_STEP, unseen.ctx);
  assert.ok(unseen.calls.includes('authRows'), 'the busy check covered both roles from any address');
  assert.equal(unseen.report.blockers.filter((b) => /not positively identified/.test(b)).length, 2, 'never read as "no activity"');
});

test('stack step: an ancillary failure leaves RE-8 passed; undelivered keys, unsent request IDs and wrong test lists are findings', async () => {
  const anc = stackFixture({ run: { exit: 1, stdout: `${netLine()}${tap({ fail: [5] })}` } });
  const a = await runStackStep(STACK_STEP, anc.ctx);
  assert.equal(a.ev.ok, false, 'a failed test is never hidden');
  assert.deepEqual(a.detail.tests.results.find((t) => t.test === 'RE-8').result, 'passed');
  assert.deepEqual(a.detail.tests.results.at(-1), { test: 'STACK-A1 (ancillary, not an acceptance item)', ids: [], ancillary: true, result: 'failed' });
  assert.deepEqual(anc.report.blockers, []);
  const cases = [
    [{ run: { messageSent: false } }, /keys were not delivered/],
    [{ run: { stdout: `${netLine({ pendingRequestIds: 1 })}${tap()}` } }, /never sent/],
    [{ run: { stdout: `${netLine()}${tap({ titles: TITLES.slice(0, 5) })}` } }, /did not report exactly the 6 expected tests once each \(STACK-A1 \(ancillary, not an acceptance item\): not run\)/],
    [{ run: { stdout: `${netLine()}${tap({ titles: [...TITLES, 'extra test'] })}` } }, /1 unexpected/],
  ];
  for (const [over, re] of cases) {
    const f = stackFixture(over);
    const r = await runStackStep(STACK_STEP, f.ctx);
    assert.equal(r.ev.ok, false, re.source);
    assert.match(r.ev.reason, re);
    assert.deepEqual(f.report.blockers, [], re.source);
  }
});

test('stack step: connection counts still above S0 after the wait are evidence only (since 2026-12-11), never a finding; a busy extra connection is still a safety stop', async () => {
  const extraPostgrest = (n) => ({ rows: n === 1 ? [row(), authRow()] : [row(), row({ pid: 3 }), authRow()], prepared: 0 });
  const extraGotrue = (n) => ({ rows: n === 1 ? [row(), authRow()] : [row(), authRow(), authRow({ pid: 4 })], prepared: 0 });
  for (const [backends, above] of [[extraPostgrest, { postgrest: 1, gotrue: 0 }], [extraGotrue, { postgrest: 0, gotrue: 1 }]]) {
    const f = stackFixture({ backends });
    const r = await runStackStep(STACK_STEP, f.ctx);
    assert.equal(r.ev.ok, true, r.ev.reason);
    assert.doesNotMatch(r.ev.reason, /more than the/);
    assert.deepEqual(f.report.blockers, []);
    assert.deepEqual(r.detail.after.aboveS0, above);
    assert.equal(f.logs.find((l) => l.step === 'W1 tests: stack quiet check').ok, true, 'the quiet check passes on idle extra connections');
    const evidence = f.logs.find((l) => /connection counts still above S0/.test(l.step));
    assert.ok(evidence, 'the extra connections are recorded');
    assert.equal(evidence.ok, true);
    assert.deepEqual(evidence.detail.before, { postgrest: 1, gotrue: 1 });
    assert.deepEqual(evidence.detail.after, { postgrest: 1 + above.postgrest, gotrue: 1 + above.gotrue });
  }
  const clean = stackFixture();
  const c = await runStackStep(STACK_STEP, clean.ctx);
  assert.deepEqual(c.detail.after.aboveS0, { postgrest: 0, gotrue: 0 });
  assert.ok(!clean.logs.some((l) => /connection counts still above S0/.test(l.step)), 'nothing extra is logged when the counts are back at S0');
  const busyExtra = stackFixture({ backends: (n) => ({ rows: n === 1 ? [row(), authRow()]
    : [row(), row({ pid: 3, state: 'idle in transaction', in_xact: true }), authRow()], prepared: 0 }) });
  await assert.rejects(runStackStep(STACK_STEP, busyExtra.ctx), (e) => e instanceof StepError && /still hold a transaction or lock/.test(e.message));
  const lockedExtra = stackFixture({ backends: (n) => ({ rows: n === 1 ? [row(), authRow()] : [row(), authRow(), authRow({ pid: 4, locks: 1 })], prepared: 0 }) });
  await assert.rejects(runStackStep(STACK_STEP, lockedExtra.ctx), (e) => e instanceof StepError && /still hold a transaction or lock/.test(e.message));
  const wrongRoleExtra = stackFixture({ backends: (n) => ({ rows: n === 1 ? [row(), authRow()] : [row(), row({ pid: 3, usename: 'postgres' }), authRow()], prepared: 0 }) });
  const w = await runStackStep(STACK_STEP, wrongRoleExtra.ctx);
  assert.equal(w.ev.ok, false);
  assert.ok(wrongRoleExtra.report.blockers.some((b) => /cannot be told apart/.test(b)), 'an extra connection with another role is still a blocker');
});

test('stack step: a test skipped because its prerequisite failed (exit 0) is "skipped", never "passed", and the step fails', async () => {
  // node:test exits 0 when the only non-passing tests are skipped.
  const lines = TITLES.map((t, i) => (i === 1 ? `not ok ${i + 1} - ${t}` : i === 3 ? `ok ${i + 1} - ${t} # SKIP needs STACK-1, which did not pass`
    : `ok ${i + 1} - ${t}`));
  const skipTap = `${lines.join('\n')}\n# tests 6\n# suites 0\n# pass 4\n# fail 1\n# cancelled 0\n# skipped 1\n# todo 0\n`;
  const onlySkip = `${TITLES.map((t, i) => (i === 5 ? `ok ${i + 1} - ${t} # SKIP needs RE-8` : `ok ${i + 1} - ${t}`)).join('\n')}\n`
    + '# tests 6\n# suites 0\n# pass 5\n# fail 0\n# cancelled 0\n# skipped 1\n# todo 0\n';
  for (const [stdout, exit, expected] of [[skipTap, 1, ['passed', 'failed', 'passed', 'skipped', 'passed', 'passed']],
    [onlySkip, 0, ['passed', 'passed', 'passed', 'passed', 'passed', 'skipped']]]) {
    const f = stackFixture({ run: { exit, stdout: `STACK-CREATED-USER ${NEW1}\n${netLine()}${stdout}` } });
    const r = await runStackStep(STACK_STEP, f.ctx);
    assert.equal(r.ev.ok, false, 'a skip is never a pass');
    assert.match(r.ev.reason, /1 skipped/);
    assert.deepEqual(r.detail.tests.results.map((t) => t.result), expected);
  }
});

test('stack step: open transactions or locks after the wait, Supabase stopping or an unconfirmed exit are safety stops (no cleanup or restoration claimed)', async () => {
  const busy = stackFixture({ backends: (n) => (n === 1 ? { rows: [row(), authRow()], prepared: 0 }
    : { rows: [row(), authRow({ state: 'idle in transaction', in_xact: true })], prepared: 0 }) });
  await assert.rejects(runStackStep(STACK_STEP, busy.ctx), (e) => e instanceof StepError && /still hold a transaction or lock/.test(e.message)
    && /no cleanup or restoration is claimed; REBUILD-REQUIRED/.test(e.message));
  assert.ok(!busy.calls.includes('authRows'), 'nothing more is read while PostgREST/GoTrue hold locks');
  const prepared = stackFixture({ backends: (n) => ({ rows: [row(), authRow()], prepared: n === 1 ? 0 : 1 }) });
  await assert.rejects(runStackStep(STACK_STEP, prepared.ctx), /1 prepared transaction/);
  const stopped = stackFixture({ run: { exit: null, stoppedBySafety: true, stdout: '' } });
  await assert.rejects(runStackStep(STACK_STEP, stopped.ctx), /Supabase stopped while W1 test step stack was running; no cleanup or restoration is claimed/);
  const unconfirmed = stackFixture({ run: { exit: null, timedOut: true, exitConfirmed: false, stdout: '' } });
  await assert.rejects(runStackStep(STACK_STEP, unconfirmed.ctx), (e) => e instanceof StepError
    && /exit of the stack test process was not confirmed/.test(e.message) && /no cleanup or restoration is claimed/.test(e.message));
  assert.ok(!unconfirmed.calls.includes('authRows'));
  await assert.rejects(runStackStep(STACK_STEP, { ...stackFixture().ctx, runTag: 'x' }), StepError);
});

test('stack step (C3): Supabase stopping during the evidence read is a safety stop (rethrown), never a blocker-and-continue', async () => {
  let running = true;
  const f = stackFixture({ isRunning: () => running,
    authRowsFail: () => { running = false; return new StepError('Supabase is no longer running (isolation guard or stop)'); } });
  await assert.rejects(runStackStep(STACK_STEP, f.ctx), (e) => e instanceof StepError && /no longer running/.test(e.message));
  assert.deepEqual(f.report.blockers, []);
});

test('stack step (C1): reported user IDs that are not proven users of this run are a blocker', async () => {
  const f = stackFixture({ run: { stdout: `STACK-CREATED-USER ${NEW1}\nSTACK-CREATED-USER ${NEW2}\n${netLine()}${tap()}` } });
  const r = await runStackStep(STACK_STEP, f.ctx);
  assert.equal(r.ev.ok, false);
  assert.ok(f.report.blockers.some((b) => /reported 1 user ID\(s\) that are not proven users of this run/.test(b)), JSON.stringify(f.report.blockers));
});

test('stack step: a step that was never started (trip committed) or whose output pipes stayed open after its exit is a safety stop; nothing more is read', async () => {
  const notStarted = stackFixture({ run: { exit: null, notStarted: 'Supabase is stopping or the watchdog tripped', stoppedBySafety: true, stdout: '' } });
  await assert.rejects(runStackStep(STACK_STEP, notStarted.ctx), /was not started: Supabase is stopping/);
  assert.ok(!notStarted.calls.includes('authRows'));
  const held = stackFixture({ run: { exit: 0, pipesHeld: true } });
  await assert.rejects(runStackStep(STACK_STEP, held.ctx), (e) => e instanceof StepError && /^SAFETY: /.test(e.message)
    && /kept its output open/.test(e.message) && /no cleanup or restoration is claimed/.test(e.message));
  assert.ok(!held.calls.includes('authRows'));
});

test('stack step (2026-12-11): survivors or a failed check after an abnormal end of the test process are a safety stop; a passed check is not', async () => {
  for (const [descendants, re] of [
    [{ ok: false, snapshots: 2, survivors: [{ pid: 77, ppid: 1, name: 'node.exe', creationMs: 1 }] }, /1 process\(es\) started under it were still running after it ended \(node\.exe 77\); they were not terminated/],
    [{ ok: false, snapshots: 0, survivors: [], error: 'the process list gave no readable result (exit 1)' }, /could not be completed \(the process list gave no readable result/],
  ]) {
    const f = stackFixture({ run: { exit: null, timedOut: true, exitConfirmed: true, stdout: '', descendants } });
    await assert.rejects(runStackStep(STACK_STEP, f.ctx), (e) => e instanceof StepError && /^SAFETY: W1 test step stack: the stack test process ended abnormally and /.test(e.message)
      && re.test(e.message) && /REBUILD-REQUIRED/.test(e.message));
    assert.ok(!f.calls.includes('authRows'), 'nothing more is read');
  }
  // A time-out whose check found nothing stays an ordinary failed step (not a safety stop).
  const quiet = stackFixture({ run: { exit: null, timedOut: true, exitConfirmed: true, stdout: '', descendants: { ok: true, snapshots: 1, survivors: [] } } });
  const r = await runStackStep(STACK_STEP, quiet.ctx);
  assert.equal(r.ev.ok, false);
});

// ---- stackHelpers: the session message and the session channel ----

const MESSAGE = Object.freeze({ type: 'stack-session', serviceKey: SERVICE, anonKey: ANON, postgrestIps: ['172.18.0.5'], authIps: ['172.18.0.6'] });

test('session message: only the exact shape with two different local keys and distinct container addresses is accepted', () => {
  const ok = sh.validateSessionMessage({ ...MESSAGE });
  assert.deepEqual({ ...ok, postgrestIps: [...ok.postgrestIps], authIps: [...ok.authIps] },
    { serviceKey: SERVICE, anonKey: ANON, postgrestIps: ['172.18.0.5'], authIps: ['172.18.0.6'] });
  assert.ok(Object.isFrozen(ok) && Object.isFrozen(ok.postgrestIps));
  class Odd { constructor() { Object.assign(this, MESSAGE); } }
  const cases = [
    [null, /not a plain object/], [[MESSAGE], /not a plain object/], ['text', /not a plain object/], [new Odd(), /not a plain object/],
    [{ ...MESSAGE, big: 1n }, /not serialisable/],
    [{ ...MESSAGE, pad: 'x'.repeat(sh.MAX_SESSION_MESSAGE_BYTES) }, /too large/],
    [{ ...MESSAGE, extra: 1 }, /unexpected or missing fields/],
    [{ type: MESSAGE.type, serviceKey: SERVICE, anonKey: ANON, postgrestIps: ['172.18.0.5'] }, /unexpected or missing fields/],
    [{ ...MESSAGE, type: 'ready' }, /wrong type/],
    [{ ...MESSAGE, serviceKey: ANON }, /service-role key is not a local CLI key/],
    [{ ...MESSAGE, serviceKey: `${SERVICE.slice(0, 40)}` }, /service-role key/],
    [{ ...MESSAGE, anonKey: SERVICE }, /anon key is not a local CLI key/],
    [{ ...MESSAGE, anonKey: fakeJwt({ iss: 'supabase', role: 'anon', exp: 1983812996 }) }, /anon key/],
    [{ ...MESSAGE, postgrestIps: [] }, /container addresses/],
    [{ ...MESSAGE, postgrestIps: ['127.0.0.1'] }, /container addresses/],
    [{ ...MESSAGE, authIps: ['172.18.0.6', '172.18.0.6'] }, /container addresses/],
    [{ ...MESSAGE, authIps: Array.from({ length: 9 }, (_, i) => `172.18.1.${i + 1}`) }, /container addresses/],
    [{ ...MESSAGE, authIps: ['172.18.0.5'] }, /shared/],
  ];
  for (const [m, re] of cases) {
    assert.throws(() => sh.validateSessionMessage(m), (e) => re.test(e.message) && !e.message.includes(SERVICE.split('.')[2])
      && !e.message.includes(ANON.split('.')[2]), String(re));
  }
});

// A fake IPC side of a child process (EventEmitter with send/disconnect).
function fakeProc({ connected = true, sendError = null, sendThrows = false } = {}) {
  const p = new EventEmitter();
  p.connected = connected;
  p.sent = [];
  p.disconnects = 0;
  p.send = (m, cb) => {
    if (sendThrows) throw new Error('channel closed');
    p.sent.push(m);
    setImmediate(() => cb?.(sendError));
    return true;
  };
  p.disconnect = () => { p.disconnects += 1; p.connected = false; setImmediate(() => p.emit('disconnect')); };
  return p;
}

test('session channel: ready is sent once, the valid message resolves, the channel is closed and a later message is counted, never used', async () => {
  const before = sh.sessionChannel.late;
  const p = fakeProc();
  const pending = sh.receiveSessionMessage({ proc: p, timeoutMs: 5000 });
  assert.deepEqual(p.sent, [{ type: 'ready' }]);
  p.emit('message', { ...MESSAGE });
  const s = await pending;
  assert.equal(s.serviceKey, SERVICE);
  assert.equal(p.disconnects, 1);
  assert.equal(p.listenerCount('disconnect'), 0, 'no disconnect handler left behind');
  p.emit('message', { ...MESSAGE, serviceKey: ANON }); // a duplicate / late message
  assert.equal(sh.sessionChannel.late, before + 1);
  sh.sessionChannel.late = before;
});

test('session channel: malformed, unexpected, oversized, missing, delayed or undeliverable messages fail closed and close the channel', async () => {
  const cases = [
    ['invalid', (p) => p.emit('message', { ...MESSAGE, extra: 'x' }), /unexpected or missing fields/],
    ['unexpected', (p) => p.emit('message', { type: 'hello' }), /unexpected or missing fields/],
    ['oversized', (p) => p.emit('message', { ...MESSAGE, serviceKey: 'x'.repeat(20000) }), /too large/],
    ['closed early', (p) => { p.connected = false; p.emit('disconnect'); }, /closed before the message arrived/],
    ['delayed', () => {}, /no session message received in time/],
  ];
  for (const [label, act, re] of cases) {
    const p = fakeProc();
    const pending = sh.receiveSessionMessage({ proc: p, timeoutMs: 30 });
    act(p);
    await assert.rejects(pending, (e) => re.test(e.message) && !e.message.includes(SERVICE), label);
    assert.ok(p.disconnects >= 1 || p.connected === false, `${label}: the channel is closed`);
  }
  const failing = fakeProc({ sendError: new Error('EPIPE') });
  await assert.rejects(sh.receiveSessionMessage({ proc: failing, timeoutMs: 5000 }), /ready message could not be sent/);
  assert.equal(failing.disconnects, 1);
  const throwing = fakeProc({ sendThrows: true });
  await assert.rejects(sh.receiveSessionMessage({ proc: throwing, timeoutMs: 5000 }), /ready message could not be sent/);
  assert.equal(throwing.disconnects, 1);
  await assert.rejects(sh.receiveSessionMessage({ proc: fakeProc({ connected: false }), timeoutMs: 5000 }), /no session channel/);
  await assert.rejects(sh.receiveSessionMessage({ proc: new EventEmitter(), timeoutMs: 5000 }), /no session channel/);
});

test('orphan watch: the test process ends itself once the session process is gone; stop() ends the watch', async () => {
  let alive = 2;
  let gone = 0;
  sh.watchSessionParent({ ppid: 4242, intervalMs: 5, isAlive: (pid) => { assert.equal(pid, 4242); alive -= 1; return alive > 0; }, onGone: () => { gone += 1; } });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(gone, 1, 'called once, then the watch ends');
  let checks = 0;
  const w = sh.watchSessionParent({ ppid: 4242, intervalMs: 5, isAlive: () => { checks += 1; return true; }, onGone: () => assert.fail('not gone') });
  await new Promise((r) => setTimeout(r, 30));
  w.stop();
  const seen = checks;
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(seen > 0 && checks === seen);
  assert.throws(() => sh.watchSessionParent({ ppid: 0 }), /no session process/);
});

// ---- stackHelpers: request IDs, the guarded fetch, the global stub, the socket audit ----

test('ledger: request IDs must be sent in the order issued, each once', () => {
  const l = sh.createRequestIdLedger();
  const a = l.issue();
  const b = l.issue();
  assert.equal(l.consume(b), false);
  assert.equal(l.consume('x'), false);
  assert.equal(l.consume(a), true);
  assert.equal(l.consume(a), false);
  assert.equal(l.consume(b), true);
  assert.equal(l.pendingCount, 0);
  assert.deepEqual(l.used, [a, b]);
});

async function withRecordingFetch(fn, respond = () => new Response('{}', { status: 200 })) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return respond(url, init); };
  try { return await fn(calls, original); } finally { globalThis.fetch = original; }
}
const PREFIX = `w1-test-${TAG}-stack-`;
const runMail = `${PREFIX}invite-1a2b3c4d@example.test`;
const K = 'http://127.0.0.1:54321';
const json = (o) => JSON.stringify(o);
const saveArgs = (id) => ({ p_actor_id: NEW1, p_doc_key: 'contact', p_expected_revision: 1, p_content: {}, p_confirm_fields: [], p_request_id: id });
const KEYS = [SERVICE, ANON];
const newGuard = (ledger = sh.createRequestIdLedger(), protectedUserIds = [SEED]) =>
  sh.createNetworkGuard({ ledger, runPrefix: PREFIX, protectedUserIds, apiKeys: KEYS });
// The header sets the real clients send (observed; see the real-client test).
const rest = (key = SERVICE, extra = {}) => ({ apikey: key, authorization: `Bearer ${key}`, 'x-client-info': 'supabase-js-node/2.119.0', ...extra });
const restGet = (key) => rest(key, { 'accept-profile': 'public' });
const restPost = (key) => rest(key, { 'content-profile': 'public', 'content-type': 'application/json' });
const authH = (key = SERVICE, extra = {}) => rest(key, { 'x-supabase-api-version': '2024-01-01', ...extra });
const USER_TOKEN = fakeJwt({ sub: NEW1, role: 'authenticated', exp: 1983812996 });
const expressH = { authorization: `Bearer ${USER_TOKEN}`, 'content-type': 'application/json' };
const staffBody = json({ email: runMail, full_name: 'X', role: 'staff', can_manage_inquiries: false });

test('guard: exactly the planned requests are let through, with redirects refused and a timeout signal', async () => {
  await withRecordingFetch(async (calls) => {
    const ledger = sh.createRequestIdLedger();
    const g = newGuard(ledger);
    const allowed = [
      [`${K}/rest/v1/`, { method: 'GET', headers: rest() }],
      [`${K}/rest/v1/staff_profiles?select=id%2Cfull_name%2Crole&id=eq.${SEED}`, { method: 'GET', headers: restGet() }],
      [`${K}/rest/v1/staff_profiles?select=id,full_name,role,can_manage_inquiries,is_active&id=eq.${NEW1}&is_active=eq.true`,
        { method: 'GET', headers: rest(ANON, { authorization: `Bearer ${USER_TOKEN}`, 'accept-profile': 'public' }) }],
      [`${K}/rest/v1/rpc/website_save_draft`, { method: 'POST', headers: restPost(), body: json(saveArgs(ledger.issue())) }],
      [`${K}/rest/v1/rpc/admin_update_staff_profile`, { method: 'POST', headers: restPost(), body: json({ p_user_id: SEED, p_full_name: null, p_role: 'staff', p_is_active: null, p_can_manage_inquiries: null }) }],
      [`${K}/rest/v1/rpc/admin_update_staff_profile`, { method: 'POST', headers: restPost(), body: json({ p_user_id: SEED, p_full_name: null, p_role: null, p_is_active: false, p_can_manage_inquiries: null }) }],
      [`${K}/rest/v1/rpc/does_not_exist`, { method: 'POST', headers: restPost(), body: '{}' }],
      [`${K}/rest/v1/staff_profiles?on_conflict=id&select=${sh.PROFILE_SELECT}`, { method: 'POST',
        headers: { ...restPost(), accept: 'application/vnd.pgrst.object+json', prefer: 'resolution=merge-duplicates,return=representation' },
        body: json({ id: NEW1, full_name: 'X', role: 'staff', can_manage_inquiries: false, is_active: true }) }],
      [`${K}/auth/v1/admin/users`, { method: 'POST', headers: authH(SERVICE, { 'content-type': 'application/json;charset=UTF-8' }), body: json({ email: `${PREFIX}admin-1@example.test`, password: 'pw', email_confirm: true }) }],
      [`${K}/auth/v1/token?grant_type=password`, { method: 'POST', headers: authH(ANON), body: json({ email: `${PREFIX}admin-1@example.test`, password: 'pw', gotrue_meta_security: {} }) }],
      [`${K}/auth/v1/user`, { method: 'GET', headers: authH(ANON, { authorization: `Bearer ${USER_TOKEN}` }) }],
      [`${K}/auth/v1/invite?redirect_to=${encodeURIComponent(sh.INVITE_REDIRECT)}`, { method: 'POST', headers: authH(), body: json({ email: runMail, data: { full_name: 'X' } }) }],
      [`${K}/auth/v1/admin/users/${NEW1}`, { method: 'GET', headers: authH() }],
      [`${K}/auth/v1/admin/users/${NEW1}`, { method: 'DELETE', headers: authH(), body: json({ should_soft_delete: false }) }],
      [`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:${runMail}`)}`, { method: 'GET' }],
      [`${K}/rest/v1/`, { method: 'GET', headers: rest(SERVICE, { 'x-retry-count': '1' }), signal: new AbortController().signal }],
    ];
    for (const [url, init] of allowed) {
      const res = await g.fetch(url, init);
      assert.equal(res.status, 200, url);
    }
    g.allowExpress(45678);
    await g.fetch('http://127.0.0.1:45678/api/admin/staff', { method: 'POST', headers: expressH, body: staffBody });
    assert.equal(calls.length, allowed.length + 1);
    assert.ok(calls.every((c) => c.init.redirect === 'error' && c.init.signal instanceof AbortSignal));
    assert.ok(calls.every((c) => Object.keys(c.init).sort().join() === 'body,headers,method,redirect,signal'), 'only these options reach the real fetch');
    assert.deepEqual(g.refusals, []);
    assert.equal(g.closed, false);
    assert.equal(ledger.pendingCount, 0);
    assert.equal(g.requests.length, allowed.length + 1);
  });
});

test('guard: everything else is refused before any connection is made (each case on a fresh guard)', async () => {
  const issued = sh.createRequestIdLedger();
  const cases = [
    ['http://localhost:54321/rest/v1/', { headers: rest() }],
    ['https://127.0.0.1:54321/rest/v1/', { headers: rest() }],
    ['http://127.0.0.1:54323/rest/v1/', { headers: rest() }],
    ['http://127.0.0.1:54322/', {}],
    ['http://u:p@127.0.0.1:54321/rest/v1/', { headers: rest() }],
    [`${K}/rest/v1/#x`, { headers: rest() }],
    ['http://example.invalid/rest/v1/', { headers: rest() }],
    [`${K}/rest/v1/staff_profiles?id=eq.${SEED}`, { method: 'DELETE', headers: rest() }],
    [`${K}/rest/v1/inquiries?select=*`, { headers: restGet() }],
    [`${K}/rest/v1/?a=1`, { headers: rest() }],
    [`${K}/rest/v1/staff_profiles?select=*&id=eq.${SEED}`, { headers: restGet() }],
    [`${K}/rest/v1/staff_profiles?select=id,full_name,role&id=eq.${SEED}&id=eq.${NEW1}`, { headers: restGet() }],
    [`${K}/rest/v1/rpc/website_save_draft`, { method: 'POST', headers: restPost(), body: json({ ...saveArgs(issued.issue()), extra: 1 }) }],
    [`${K}/rest/v1/rpc/website_save_draft`, { method: 'POST', headers: restPost(), body: json(saveArgs('00000000-0000-4000-8000-000000000000')) }],
    [`${K}/rest/v1/rpc/admin_update_staff_profile`, { method: 'POST', headers: restPost(), body: json({ p_user_id: NEW1, p_full_name: null, p_role: 'staff', p_is_active: null, p_can_manage_inquiries: null }) }],
    [`${K}/rest/v1/rpc/admin_update_staff_profile`, { method: 'POST', headers: restPost(), body: json({ p_user_id: SEED, p_full_name: 'New', p_role: 'staff', p_is_active: null, p_can_manage_inquiries: null }) }],
    [`${K}/rest/v1/rpc/admin_update_staff_profile`, { method: 'POST', headers: restPost(), body: json({ p_user_id: SEED, p_full_name: null, p_role: 'admin', p_is_active: true, p_can_manage_inquiries: null }) }],
    [`${K}/rest/v1/rpc/website_get_published`, { method: 'POST', headers: restPost(), body: '{}' }],
    [`${K}/rest/v1/staff_profiles?on_conflict=id&select=${sh.PROFILE_SELECT}`, { method: 'POST', headers: restPost(), body: json({ id: SEED, full_name: 'X', role: 'staff', can_manage_inquiries: false, is_active: true }) }],
    [`${K}/rest/v1/staff_profiles?on_conflict=id&select=${sh.PROFILE_SELECT}`, { method: 'POST', headers: restPost(), body: json({ id: NEW1, full_name: 'X', role: 'admin', can_manage_inquiries: false, is_active: true }) }],
    [`${K}/auth/v1/admin/users`, { method: 'POST', headers: authH(), body: json({ email: 'other@example.test', password: 'pw', email_confirm: true }) }],
    [`${K}/auth/v1/admin/users/${SEED}`, { method: 'DELETE', headers: authH(), body: json({ should_soft_delete: false }) }],
    [`${K}/auth/v1/admin/users/${SEED}`, { method: 'GET', headers: authH() }],
    [`${K}/auth/v1/admin/users`, { method: 'GET', headers: authH() }],
    [`${K}/auth/v1/invite?redirect_to=${encodeURIComponent('https://evil.invalid/')}`, { method: 'POST', headers: authH(), body: json({ email: runMail, data: { full_name: 'X' } }) }],
    [`${K}/auth/v1/invite?redirect_to=${encodeURIComponent(sh.INVITE_REDIRECT)}`, { method: 'POST', headers: authH(), body: json({ email: 'w1-test-00000000-stack-x@example.test', data: { full_name: 'X' } }) }],
    [`${K}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: authH(ANON), body: json({ refresh_token: 'x' }) }],
    ['http://127.0.0.1:54324/api/v1/search?query=to:local-admin@example.test', {}],
    ['http://127.0.0.1:54324/api/v1/message/abc', {}],
    ['http://127.0.0.1:45678/api/admin/staff', { method: 'POST', headers: expressH, body: staffBody }], // Express not allowed yet
    [`${K}/rest/v1/rpc/does_not_exist`, { method: 'POST', headers: restPost(), body: new Uint8Array([123, 125]) }],
    [new Request(`${K}/rest/v1/`), {}],
    // Headers and options.
    [`${K}/rest/v1/`, { method: 'GET', headers: rest(SERVICE, { 'x-evil': '1' }) }],
    [`${K}/rest/v1/`, { method: 'GET', headers: rest(fakeJwt({ iss: 'supabase-demo', role: 'service_role', exp: 1983812997 })) }],
    [`${K}/rest/v1/`, { method: 'GET', headers: { apikey: SERVICE } }],
    [`${K}/rest/v1/`, { method: 'GET', headers: rest(SERVICE, { authorization: 'Basic abc' }) }],
    [`${K}/rest/v1/staff_profiles?select=id,full_name,role&id=eq.${SEED}`, { headers: rest(SERVICE, { 'accept-profile': 'auth' }) }],
    [`${K}/rest/v1/`, { method: 'GET', headers: rest(), redirect: 'follow' }],
    [`${K}/rest/v1/`, { method: 'GET', headers: rest(), credentials: 'include' }],
    [`${K}/rest/v1/`, null],
    [`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:${runMail}`)}`, { method: 'GET', headers: { accept: 'application/json' } }],
    [`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:${runMail}`)}`, { method: 'GET', headers: { 'x-note': SERVICE } }],
  ];
  const expressCases = [
    { authorization: `Bearer ${SERVICE}`, 'content-type': 'application/json' }, // a session key towards the application
    { ...expressH, apikey: 'x' },
    { authorization: `Bearer ${USER_TOKEN}` },
    { 'content-type': 'application/json' },
  ];
  await withRecordingFetch(async (calls) => {
    for (const [url, init] of cases) {
      const g = newGuard(issued);
      await assert.rejects(g.fetch(url, init ?? undefined), (e) => e.code === 'GUARD_REFUSED', `${String(url)} ${JSON.stringify(init)}`);
      assert.equal(g.refusals.length, 1);
      assert.equal(g.closed, true);
    }
    // null init: fetch(url, null) must be refused too (not treated as {}).
    const gNull = newGuard();
    await assert.rejects(gNull.fetch(`${K}/rest/v1/`, null), (e) => e.code === 'GUARD_REFUSED');
    for (const headers of expressCases) {
      const g = newGuard();
      g.allowExpress(45678);
      await assert.rejects(g.fetch('http://127.0.0.1:45678/api/admin/staff', { method: 'POST', headers, body: staffBody }),
        (e) => e.code === 'GUARD_REFUSED', JSON.stringify(Object.keys(headers)));
    }
    assert.equal(calls.length, 0, 'nothing reached the network');
  });
  for (const apiKeys of [undefined, [SERVICE], [SERVICE, SERVICE], [SERVICE, 'short'], [SERVICE, ANON, ANON]]) {
    assert.throws(() => sh.createNetworkGuard({ ledger: issued, runPrefix: PREFIX, protectedUserIds: [], apiKeys }), /two session keys/);
  }
  assert.throws(() => sh.createNetworkGuard({ ledger: issued, runPrefix: 'w1-test-%', protectedUserIds: [], apiKeys: KEYS }), /invalid run prefix/);
});

test('guard: after one refusal it stays closed, so neither a retry nor a later allowed request can succeed', async () => {
  await withRecordingFetch(async (calls) => {
    const g = newGuard();
    await assert.rejects(g.fetch(`${K}/rest/v1/inquiries?select=*`, { headers: restGet() }), (e) => e.code === 'GUARD_REFUSED');
    await assert.rejects(g.fetch(`${K}/rest/v1/`, { method: 'GET', headers: rest() }), (e) => e.code === 'GUARD_REFUSED' && /stays closed/.test(e.message));
    assert.deepEqual(g.refusals.map((r) => r.reason), ['no allow-list entry', 'an earlier request was refused (the guard stays closed)']);
    assert.equal(calls.length, 0);
  });
});

test('guard: a redirect answer is refused, and the real fetch never follows one (local throwaway server)', async () => {
  await withRecordingFetch(async () => {
    const g = newGuard();
    await assert.rejects(g.fetch(`${K}/rest/v1/`, { method: 'GET', headers: rest() }), (e) => e.code === 'GUARD_REFUSED' && /redirect/.test(e.message));
    assert.equal(g.closed, true);
  }, () => new Response(null, { status: 302, headers: { Location: 'http://example.invalid/' } }));

  let hits = 0;
  const server = http.createServer((req, res) => { hits += 1; res.writeHead(302, { Location: 'http://127.0.0.1:1/elsewhere' }); res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const g = newGuard();
    g.allowExpress(server.address().port);
    await assert.rejects(g.fetch(`http://127.0.0.1:${server.address().port}/api/admin/staff`, { method: 'POST', headers: expressH, body: staffBody }));
    assert.equal(hits, 1, 'exactly one request, no redirect followed');
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
});

test('guard: the global fetch stub refuses every call and closes the guard; the guard keeps using the fetch it captured', async () => {
  const original = globalThis.fetch;
  try {
    const g = newGuard();
    g.stubGlobalFetch();
    assert.notEqual(globalThis.fetch, original);
    await assert.rejects(globalThis.fetch('http://127.0.0.1:54321/rest/v1/'), (e) => e.code === 'GUARD_REFUSED');
    assert.deepEqual(g.refusals.map((r) => r.reason), ['global fetch used (not the guard)']);
    assert.equal(g.closed, true);
  } finally {
    globalThis.fetch = original;
  }
});

// ---- The real pinned clients through the guard (no network: a fake Kong behind the guard) ----

const ROUTE_ADMIN = '33333333-3333-4333-8333-333333333301';
const INVITED = '33333333-3333-4333-8333-333333333302';
const INVITED_2 = '33333333-3333-4333-8333-333333333303';
const OPENAPI_PATHS = ['/rpc/website_save_draft', '/rpc/admin_update_staff_profile', '/staff_profiles'];

// Answers like the local stack would (shapes only). state.failUpsert makes
// the profile upsert fail once (the route then removes the invited user).
function fakeKong(state) {
  const j = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  return (u, init) => {
    const p = u.pathname;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if (u.port === '54324') return j(200, { messages: [{ To: [{ Address: u.searchParams.get('query').slice(3) }] }], total: 1 });
    if (p === '/rest/v1/') return j(200, { paths: Object.fromEntries(OPENAPI_PATHS.map((x) => [x, {}])) });
    if (p === '/rest/v1/staff_profiles' && init.method === 'GET') {
      if (state.retry503 && state.retry503-- > 0) return j(503, { message: 'starting' });
      if (u.searchParams.has('is_active')) return j(200, [{ id: ROUTE_ADMIN, full_name: 'A', role: 'admin', can_manage_inquiries: false, is_active: true }]);
      return j(200, [{ id: SEED, full_name: 'Seed', role: 'admin' }]);
    }
    if (p === '/rest/v1/staff_profiles' && init.method === 'POST') {
      if (state.failUpsert) { state.failUpsert = false; return j(500, { code: 'XX000', message: 'x', details: null, hint: null }); }
      return j(201, { ...body, created_at: '2026-12-09T00:00:00+00:00' });
    }
    if (p === '/rest/v1/rpc/admin_update_staff_profile') return j(400, { code: 'BW001', message: 'last admin', details: null, hint: null });
    if (p === '/rest/v1/rpc/does_not_exist') return j(404, { code: 'PGRST202', message: 'not found', details: null, hint: null });
    if (p.startsWith('/rest/v1/rpc/')) return j(200, { ok: true });
    if (p === '/auth/v1/admin/users') return j(200, { id: ROUTE_ADMIN, email: body.email, aud: 'authenticated' });
    if (p === '/auth/v1/token') {
      return j(200, { access_token: USER_TOKEN, refresh_token: 'refresh', expires_in: 3600, token_type: 'bearer', user: { id: ROUTE_ADMIN, email: body.email, aud: 'authenticated' } });
    }
    if (p === '/auth/v1/user') return j(200, { id: ROUTE_ADMIN, email: `${PREFIX}admin@example.test`, aud: 'authenticated' });
    if (p === '/auth/v1/invite') { state.invites += 1; return j(200, { id: state.invites === 1 ? INVITED : INVITED_2, email: body.email, aud: 'authenticated' }); }
    if (p.startsWith('/auth/v1/admin/users/')) return j(200, { id: p.split('/').pop(), aud: 'authenticated' });
    return j(599, { message: 'unexpected in the fake' });
  };
}

// Records what reaches the "network" behind the guard: Kong and Mailpit go
// to the fake; the test's own Express server is passed through.
async function withFakeStack(fn, state = { invites: 0 }) {
  const original = globalThis.fetch;
  const seen = [];
  const kong = fakeKong(state);
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    seen.push({ method: init.method, origin: u.origin, path: u.pathname, query: [...u.searchParams.keys()].sort(),
      headers: [...new Headers(init.headers).keys()].sort(), bodyKeys: typeof init.body === 'string' ? Object.keys(JSON.parse(init.body)).sort() : null,
      redirect: init.redirect, signal: init.signal instanceof AbortSignal, initKeys: Object.keys(init).sort() });
    if (u.port !== '54321' && u.port !== '54324') return original(url, init);
    return kong(u, init);
  };
  try { return await fn(seen, state); } finally { globalThis.fetch = original; }
}

test('real clients: the pinned supabase-js/auth-js clients and the real staff route pass the guard with their actual request shapes', async () => {
  const express = backendRequire('express');
  const { createStaffRouter } = await import(pathToFileURL(path.join(REPO, 'backend/routes/staff.js')).href);
  const { createWebsiteContentStore } = await import(pathToFileURL(path.join(REPO, 'backend/services/websiteContentStore.js')).href);
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'backend/node_modules/@supabase/supabase-js/package.json'), 'utf8'));
  assert.equal(pkg.version, '2.119.0', 'the pinned supabase-js is the one exercised');
  await withFakeStack(async (seen, state) => {
    const ledger = sh.createRequestIdLedger();
    const g = newGuard(ledger);
    const original = globalThis.fetch;
    g.stubGlobalFetch();
    let server;
    try {
      const service = sh.testClient(SERVICE, g);
      const anon = sh.testClient(ANON, g);
      const store = createWebsiteContentStore(service, { createRequestId: () => ledger.issue() });
      // STACK-0
      const oa = await g.fetch(`${K}/rest/v1/`, { method: 'GET', headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` } });
      assert.equal(oa.status, 200);
      const read = await service.from('staff_profiles').select('id, full_name, role').eq('id', SEED);
      assert.deepEqual([read.error, read.data], [null, [{ id: SEED, full_name: 'Seed', role: 'admin' }]]);
      // AR-6 (three attempts)
      for (const [role, active] of [['staff', null], [null, false], ['staff', false]]) {
        const r = await service.rpc('admin_update_staff_profile', { p_user_id: SEED, p_full_name: null, p_role: role, p_is_active: active, p_can_manage_inquiries: null });
        assert.deepEqual([sh.errorCode(r.error), r.data], ['BW001', null]);
      }
      // STACK-1: the six change functions through the production wrapper.
      const results = [
        await store.setStaffWebsiteAccess({ actorId: NEW1, targetStaffId: NEW2, enabled: true }),
        await store.saveDraft({ actorId: NEW1, docKey: 'contact', expectedRevision: 1, content: { a: 1 }, confirmFields: [] }),
        await store.discardDraft({ actorId: NEW1, docKey: 'contact', expectedRevision: 2 }),
        await store.restoreVersion({ actorId: NEW1, docKey: 'contact', sourceVersionId: NEW2, expectedRevision: 3 }),
        await store.openPreview({ actorId: NEW1, docKey: 'contact', expectedRevision: 4 }),
        await store.publish({ actorId: NEW1, docKey: 'contact', previewToken: 't'.repeat(43) }),
      ];
      assert.ok(results.every((r) => r.error === null), JSON.stringify(results));
      // STACK-2: direct calls and the unknown function.
      const unknown = await service.rpc('does_not_exist', {});
      assert.deepEqual([sh.errorCode(unknown.error), unknown.status], ['PGRST202', 404]);
      await service.rpc('website_discard_draft', { p_actor_id: NEW1, p_doc_key: 'contact', p_expected_revision: 1, p_request_id: ledger.issue() });
      assert.equal(ledger.pendingCount, 0);
      // RE-8 setup and the real route.
      const adminEmail = `${PREFIX}admin-1a2b3c4d@example.test`;
      const created = await service.auth.admin.createUser({ email: adminEmail, password: 'pw-123456', email_confirm: true });
      assert.equal(sh.errorCode(created.error), null);
      const signIn = await anon.auth.signInWithPassword({ email: adminEmail, password: 'pw-123456' });
      assert.equal(sh.errorCode(signIn.error), null);
      const app = express();
      app.locals.supabase = sh.routeClient(ANON, g);
      app.locals.createSupabaseClient = () => sh.routeClient(ANON, g);
      app.locals.createAuthenticatedSupabaseClient = (token) => sh.routeAuthenticatedClient(ANON, token, g);
      const routeService = sh.routeClient(SERVICE, g);
      const routeErrors = [];
      app.use('/api/admin/staff', createStaffRouter({ supabaseAdmin: routeService, inviteRedirectTo: sh.INVITE_REDIRECT,
        logger: { error: (m) => routeErrors.push(m), warn: () => {}, info: () => {}, log: () => {} },
        websiteCmsEnabled: true, websiteStore: createWebsiteContentStore(routeService) }));
      server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
      const port = server.address().port;
      g.allowExpress(port);
      const post = (email) => g.fetch(`http://127.0.0.1:${port}/api/admin/staff`, { method: 'POST',
        headers: { Authorization: `Bearer ${signIn.data.session.access_token}`, 'Content-Type': 'application/json' },
        body: json({ email, full_name: 'W1 Invite Test', role: 'staff', can_manage_inquiries: false }) });
      const ok = await post(`${PREFIX}invite-1a2b3c4d@example.test`);
      const okBody = await ok.json();
      assert.equal(ok.status, 201, JSON.stringify(okBody));
      assert.deepEqual(Object.keys(okBody.data).sort(), [...sh.PROFILE_KEYS].sort());
      assert.deepEqual(routeErrors, []);
      // STACK-A1: the mail catcher search and the conflict-path upsert.
      const mail = await g.fetch(`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:${PREFIX}invite-1a2b3c4d@example.test`)}`, { method: 'GET' });
      assert.equal((await mail.json()).messages.length, 1);
      const again = await service.from('staff_profiles')
        .upsert({ id: INVITED, full_name: 'W1 Invite Renamed', role: 'staff', can_manage_inquiries: false, is_active: true }, { onConflict: 'id' })
        .select('id, full_name, role, can_manage_inquiries, is_active, created_at').single();
      assert.equal(sh.errorCode(again.error), null);
      // The route's own failure cleanup: auth-js reads, then deletes the invited user.
      state.failUpsert = true;
      const failed = await post(`${PREFIX}invite-2b3c4d5e@example.test`);
      assert.equal(failed.status, 503);
      assert.equal((await failed.json()).message, 'The invitation could not be completed. Please try again.', 'the rollback (GET + DELETE) passed the guard');
    } finally {
      if (server) { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); }
      globalThis.fetch = original;
    }
    assert.deepEqual(g.refusals, [], 'no request of the real clients was refused');
    assert.equal(g.closed, false);
    // What actually reached the network behind the guard.
    const kongSeen = seen.filter((s) => s.origin === K);
    const key = (s) => `${s.method} ${s.path.replace(/[0-9a-f-]{36}$/, ':id')}`;
    assert.deepEqual([...new Set(kongSeen.map(key))].sort(), [
      'DELETE /auth/v1/admin/users/:id', 'GET /auth/v1/admin/users/:id', 'GET /auth/v1/user', 'GET /rest/v1/', 'GET /rest/v1/staff_profiles',
      'POST /auth/v1/admin/users', 'POST /auth/v1/invite', 'POST /auth/v1/token',
      'POST /rest/v1/rpc/admin_set_staff_website_access', 'POST /rest/v1/rpc/admin_update_staff_profile', 'POST /rest/v1/rpc/does_not_exist',
      'POST /rest/v1/rpc/website_discard_draft', 'POST /rest/v1/rpc/website_open_preview', 'POST /rest/v1/rpc/website_publish',
      'POST /rest/v1/rpc/website_restore_version', 'POST /rest/v1/rpc/website_save_draft', 'POST /rest/v1/staff_profiles',
    ]);
    assert.equal(kongSeen.filter((s) => key(s) === 'POST /rest/v1/rpc/admin_update_staff_profile').length, 3);
    assert.equal(kongSeen.filter((s) => key(s) === 'POST /rest/v1/staff_profiles').length, 3, 'route upsert twice, conflict path once');
    for (const s of seen) {
      assert.equal(s.redirect, 'error', key(s));
      assert.equal(s.signal, true, key(s));
      assert.deepEqual(s.initKeys, ['body', 'headers', 'method', 'redirect', 'signal'], key(s));
    }
    const upsert = kongSeen.find((s) => key(s) === 'POST /rest/v1/staff_profiles');
    assert.deepEqual(upsert.query, ['on_conflict', 'select']);
    assert.deepEqual(upsert.bodyKeys, ['can_manage_inquiries', 'full_name', 'id', 'is_active', 'role']);
    assert.deepEqual(upsert.headers, ['accept', 'apikey', 'authorization', 'content-profile', 'content-type', 'prefer', 'x-client-info']);
    assert.deepEqual(kongSeen.find((s) => key(s) === 'POST /auth/v1/invite').query, ['redirect_to']);
    assert.deepEqual(kongSeen.find((s) => key(s) === 'DELETE /auth/v1/admin/users/:id').bodyKeys, ['should_soft_delete']);
    assert.ok(kongSeen.every((s) => s.headers.includes('apikey') && s.headers.includes('authorization')));
    const mailSeen = seen.filter((s) => s.origin === 'http://127.0.0.1:54324');
    assert.deepEqual(mailSeen.map((s) => [s.method, s.path, s.query, s.headers]), [['GET', '/api/v1/search', ['query'], []]]);
    const expressSeen = seen.filter((s) => s.origin !== K && s.origin !== 'http://127.0.0.1:54324');
    assert.equal(expressSeen.length, 2);
    assert.ok(expressSeen.every((s) => s.headers.join() === 'authorization,content-type'));
  });
});

test('real clients: requests outside the allow-list are refused before the network, whatever client builds them', async () => {
  const other = fakeJwt({ iss: 'supabase-demo', role: 'service_role', exp: 1983812998 });
  const attempts = [
    ['a key that is not a session key', (g) => sh.testClient(other, g).from('staff_profiles').select('id, full_name, role').eq('id', SEED), /apikey is not one of the session keys/],
    ['another table', (g) => sh.testClient(SERVICE, g).from('inquiries').select('*'), /no allow-list entry/],
    ['another column list', (g) => sh.testClient(SERVICE, g).from('staff_profiles').select('*').eq('id', SEED), /unexpected query/],
    ['deleting a user that existed before', (g) => sh.testClient(SERVICE, g).auth.admin.deleteUser(SEED), /user not created by this test/],
    ['listing users', (g) => sh.testClient(SERVICE, g).auth.admin.listUsers(), /no allow-list entry|unexpected query/],
    ['a request ID that was not issued', (g) => sh.testClient(SERVICE, g).rpc('website_save_draft', saveArgs('00000000-0000-4000-8000-000000000000')), /not the next issued one/],
    ['another schema', (g) => sh.testClient(SERVICE, g).schema('braunwork_private').from('staff_profiles').select('id, full_name, role').eq('id', SEED), /unexpected accept-profile/],
    ['a refresh-token sign-in', (g) => sh.testClient(ANON, g).auth.refreshSession({ refresh_token: 'x' }), /unexpected query/],
  ];
  await withFakeStack(async (seen) => {
    for (const [label, call, re] of attempts) {
      const g = newGuard();
      const r = await Promise.resolve(call(g)).catch((e) => ({ error: e })); // query builders are thenables
      assert.ok(r.error, `${label}: the client reports an error`);
      assert.equal(g.refusals.length >= 1, true, label);
      assert.match(g.refusals[0].reason, re, label);
    }
    assert.equal(seen.length, 0, 'nothing reached the network');
  });
});

test('real clients: postgrest-js GET retries go through the guard as new requests, and a refused GET stays refused through every retry', async () => {
  await withFakeStack(async (seen, state) => {
    const g = newGuard();
    const route = sh.routeClient(SERVICE, g);
    state.retry503 = 1;
    const r = await route.from('staff_profiles').select('id, full_name, role').eq('id', SEED);
    assert.deepEqual([r.error, r.data], [null, [{ id: SEED, full_name: 'Seed', role: 'admin' }]]);
    assert.equal(seen.length, 2, 'one 503, one retry');
    assert.ok(seen[1].headers.includes('x-retry-count'), 'the retry is marked and still checked');
    assert.deepEqual(g.refusals, []);

    seen.length = 0;
    const closed = newGuard();
    const routeClosed = sh.routeClient(SERVICE, closed);
    const bad = await routeClosed.from('inquiries').select('*');
    assert.ok(bad.error, 'the refused read fails');
    assert.equal(seen.length, 0, 'no retry reached the network');
    assert.ok(closed.refusals.length >= 1);
    assert.ok(closed.refusals.slice(1).every((x) => /stays closed/.test(x.reason)), JSON.stringify(closed.refusals));
    const after = await routeClosed.from('staff_profiles').select('id, full_name, role').eq('id', SEED);
    assert.ok(after.error, 'an allowed read after a refusal is refused too');
    assert.equal(seen.length, 0);
  });
});

// ---- Socket audit ----

const listen = () => new Promise((resolve) => {
  const connections = { n: 0 };
  const s = net.createServer((c) => { connections.n += 1; c.end(); });
  s.listen(0, '127.0.0.1', () => resolve({ server: s, port: s.address().port, connections }));
});
const connectOnce = (port, host) => new Promise((resolve) => {
  const c = net.connect(port, host, () => { c.end(); resolve({ ok: true }); });
  c.on('error', (e) => resolve({ ok: false, code: e.code }));
});

test('socket audit: an allowed loopback port connects; another port or address is refused before any packet', async () => {
  const [a, b] = await Promise.all([listen(), listen()]);
  const audit = sh.startSocketAudit(() => new Set([a.port]));
  try {
    assert.deepEqual(await connectOnce(a.port, '127.0.0.1'), { ok: true });
    assert.deepEqual(await connectOnce(b.port, '127.0.0.1'), { ok: false, code: 'GUARD_REFUSED' });
    assert.deepEqual(await connectOnce(a.port, '10.255.255.1'), { ok: false, code: 'GUARD_REFUSED' });
    assert.deepEqual(await connectOnce(a.port, 'localhost'), { ok: false, code: 'GUARD_REFUSED' }, 'a name needs DNS: refused');
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(b.connections.n, 0, 'the refused port never saw a connection');
    assert.deepEqual(audit.seen, [{ address: '127.0.0.1', port: a.port }]);
    assert.deepEqual(audit.attempts.map((x) => `${x.address}:${x.port}`),
      [`127.0.0.1:${a.port}`, `127.0.0.1:${b.port}`, `10.255.255.1:${a.port}`, `localhost:${a.port}`]);
    assert.deepEqual(audit.unexpected.map((u) => `${u.kind} ${u.address}:${u.port}`),
      [`connect 127.0.0.1:${b.port}`, `connect 10.255.255.1:${a.port}`, `connect localhost:${a.port}`]);
  } finally {
    audit.stop();
    await Promise.all([a, b].map((x) => new Promise((r) => x.server.close(r))));
  }
});

test('socket audit: DNS lookups and UDP sockets are refused and recorded; stop() restores everything', async () => {
  const before = { connect: net.Socket.prototype.connect, lookup: dns.lookup, plookup: dns.promises.lookup, udp: dgram.createSocket };
  const audit = sh.startSocketAudit(() => new Set());
  try {
    const cbErr = await new Promise((r) => dns.lookup('example.invalid', (e) => r(e)));
    assert.equal(cbErr.code, 'GUARD_REFUSED');
    await assert.rejects(dns.promises.lookup('example.invalid'), (e) => e.code === 'GUARD_REFUSED');
    const named = await import('node:dns');
    assert.notEqual(named.lookup, before.lookup, 'named ESM imports see the replacement too');
    const local = await new Promise((r) => dns.lookup('127.0.0.1', (e, addr) => r(e ?? addr)));
    assert.equal(local, '127.0.0.1', 'the literal loopback address needs no lookup and is allowed');
    assert.throws(() => dgram.createSocket('udp4'), (e) => e.code === 'GUARD_REFUSED');
    assert.deepEqual(audit.lookups, ['example.invalid', 'example.invalid']);
    assert.deepEqual(audit.udp, ['udp']);
    assert.deepEqual(audit.unexpected.map((u) => u.kind), ['dns', 'dns', 'udp']);
  } finally {
    audit.stop();
  }
  assert.equal(net.Socket.prototype.connect, before.connect);
  assert.equal(dns.lookup, before.lookup);
  assert.equal(dns.promises.lookup, before.plookup);
  assert.equal(dgram.createSocket, before.udp);
  const named = await import('node:dns');
  assert.equal(named.lookup, before.lookup);
});

test('test port: the Express server listens on a random loopback port in 20000-49151 (never the guarded 54321-54327); only "in use" is retried', async () => {
  assert.ok(sh.EXPRESS_PORT_MAX < sh.GUARDED_PORT_MIN && sh.EXPRESS_PORT_MAX < 49152, 'below the dynamic range and the guarded range');
  const tried = [];
  const fakeApp = (failFirst, code = 'EADDRINUSE') => ({
    listen(port, host, cb) {
      tried.push([port, host]);
      const s = new EventEmitter();
      s.off = s.removeListener;
      setImmediate(() => (tried.length <= failFirst ? s.emit('error', Object.assign(new Error('x'), { code })) : cb()));
      return s;
    },
  });
  const rnd = [0, 0.5, 0.999999];
  let i = 0;
  await sh.listenOnTestPort(fakeApp(2), { random: () => rnd[i++] });
  assert.deepEqual(tried, [[20000, '127.0.0.1'], [34576, '127.0.0.1'], [49151, '127.0.0.1']]);
  tried.length = 0;
  await assert.rejects(sh.listenOnTestPort(fakeApp(99), { attempts: 3, random: () => 0.1 }), /no free test port after 3 attempts/);
  assert.equal(tried.length, 3);
  tried.length = 0;
  await assert.rejects(sh.listenOnTestPort(fakeApp(1, 'EPERM'), { random: () => 0.1 }), (e) => e.code === 'EPERM');
  assert.equal(tried.length, 1, 'another error is not retried');
  // A real listen: loopback, inside the range.
  const real = await sh.listenOnTestPort({ listen: (p, h, cb) => http.createServer().listen(p, h, cb) });
  try {
    const { address, port } = real.address();
    assert.equal(address, '127.0.0.1');
    assert.ok(port >= sh.EXPRESS_PORT_MIN && port <= sh.EXPRESS_PORT_MAX);
  } finally { await new Promise((r) => real.close(r)); }
});

test('socket audit (C3): DNS queries and reverse lookups are refused in every form (module, promises, both Resolver classes, named imports); stop() restores them', async () => {
  const before = { r4: dns.resolve4, pr4: dns.promises.resolve4, rev: dns.reverse, ls: dns.lookupService,
    proto: Object.hasOwn(dns.Resolver.prototype, 'resolve4'), pproto: Object.hasOwn(dns.promises.Resolver.prototype, 'resolveTxt') };
  const audit = sh.startSocketAudit(() => new Set());
  try {
    const cb = (fn, ...args) => new Promise((r) => fn(...args, (e) => r(e)));
    for (const e of [await cb(dns.resolve4, 'example.invalid'), await cb(dns.resolve, 'example.invalid', 'A'), await cb(dns.resolveTxt, 'example.invalid'),
      await cb(dns.reverse, '8.8.8.8'), await cb(dns.lookupService, '8.8.8.8', 53)]) {
      assert.equal(e?.code, 'GUARD_REFUSED');
    }
    const r = new dns.Resolver();
    assert.equal((await cb(r.resolve6.bind(r), 'example.invalid'))?.code, 'GUARD_REFUSED', 'a Resolver instance');
    assert.equal((await cb(r.resolveAny.bind(r), 'example.invalid'))?.code, 'GUARD_REFUSED', 'a method inherited from the base class');
    await assert.rejects(dns.promises.resolveMx('example.invalid'), (e) => e.code === 'GUARD_REFUSED');
    await assert.rejects(dns.promises.reverse('8.8.8.8'), (e) => e.code === 'GUARD_REFUSED');
    await assert.rejects(new dns.promises.Resolver().resolveTxt('example.invalid'), (e) => e.code === 'GUARD_REFUSED');
    const named = await import('node:dns/promises');
    await assert.rejects(named.resolveSrv('example.invalid'), (e) => e.code === 'GUARD_REFUSED', 'named ESM imports of node:dns/promises');
    const namedCb = await import('node:dns');
    assert.equal((await cb(namedCb.resolveNs, 'example.invalid'))?.code, 'GUARD_REFUSED', 'named ESM imports of node:dns');
    assert.equal(audit.unexpected.length, 12, 'every one of the 12 calls above is recorded');
    assert.ok(audit.unexpected.every((u) => u.kind === 'dns'));
  } finally {
    audit.stop();
  }
  assert.equal(dns.resolve4, before.r4);
  assert.equal(dns.promises.resolve4, before.pr4);
  assert.equal(dns.reverse, before.rev);
  assert.equal(dns.lookupService, before.ls);
  assert.equal(Object.hasOwn(dns.Resolver.prototype, 'resolve4'), before.proto);
  assert.equal(Object.hasOwn(dns.promises.Resolver.prototype, 'resolveTxt'), before.pproto);
  assert.equal((await import('node:dns')).resolve4, before.r4);
});

test('socket audit (C3): worker threads are refused (they would not share the audit), also through named imports; stop() restores', async () => {
  const wt = await import('node:worker_threads');
  const original = wt.Worker;
  const audit = sh.startSocketAudit(() => new Set());
  try {
    const named = await import('node:worker_threads');
    assert.throws(() => new named.Worker('setTimeout(() => {}, 10)', { eval: true }), (e) => e.code === 'GUARD_REFUSED');
    assert.throws(() => new wt.default.Worker('1', { eval: true }), (e) => e.code === 'GUARD_REFUSED');
    assert.deepEqual(audit.workers, ['worker', 'worker']);
    assert.deepEqual(audit.unexpected.map((u) => u.kind), ['worker', 'worker']);
  } finally {
    audit.stop();
  }
  assert.equal((await import('node:worker_threads')).Worker, original);
});

test('socket audit (C3): a socket made with new net.Socket() and connected directly (as pg does) gets the peer check too; each socket is recorded once', async () => {
  const a = await listen();
  const audit = sh.startSocketAudit(() => new Set([a.port]));
  try {
    await new Promise((resolve, reject) => {
      const s = new net.Socket();
      s.once('error', reject);
      s.connect(a.port, '127.0.0.1', () => { s.end(); resolve(); });
    });
    assert.deepEqual(await connectOnce(a.port, '127.0.0.1'), { ok: true }, 'net.connect: both entry points fire, one record');
    assert.deepEqual(audit.seen, [{ address: '127.0.0.1', port: a.port }, { address: '127.0.0.1', port: a.port }]);
    assert.equal(audit.attempts.length, 2);
    assert.deepEqual(audit.unexpected, []);
  } finally {
    audit.stop();
    await new Promise((r) => a.server.close(r));
  }
});

test('socket audit: sockets of the real fetch (undici) are audited: through the guard they are seen; to another port they are refused', async () => {
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => { res.writeHead(201, { 'Content-Type': 'application/json' }); res.end('{}'); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const other = await listen();
  const audit = sh.startSocketAudit(() => new Set([port]));
  try {
    const g = newGuard();
    g.allowExpress(port);
    const res = await g.fetch(`http://127.0.0.1:${port}/api/admin/staff`, { method: 'POST', headers: expressH, body: staffBody });
    assert.equal(res.status, 201);
    await res.text();
    assert.ok(audit.attempts.some((s) => s.address === '127.0.0.1' && s.port === port), JSON.stringify(audit.attempts));
    assert.ok(audit.seen.some((s) => s.address === '127.0.0.1' && s.port === port), JSON.stringify(audit.seen));
    assert.deepEqual(audit.unexpected, []);
    await assert.rejects(fetch(`http://127.0.0.1:${other.port}/`));
    assert.equal(other.connections.n, 0, 'undici could not reach a port outside the list');
    assert.deepEqual(audit.unexpected.map((u) => `${u.kind}:${u.port}`), [`connect:${other.port}`]);
  } finally {
    audit.stop();
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    await new Promise((r) => other.server.close(r));
  }
});

// ---- The real child process: IPC delivery, in-process test runner, redaction ----

function tempRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w1stack-'));
  fs.mkdirSync(path.join(dir, 'backend'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}\n');
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  return dir;
}
const helpersUrl = pathToFileURL(path.join(REPO, 'backend/test-db/w1/stackHelpers.js')).href;
const childRun = (repo, file, message, extra = {}) => runStepProcess({ id: 'stack', kind: 'stack', file, timeoutMs: 60000 },
  { repo, dir: path.join(repo, 'out'), env: cleanChildEnv(process.env, TAG), isRunning: () => true, message, secrets: [SERVICE, ANON], ...extra });

test('child process: keys arrive over IPC only, the channel is closed, the in-process TAP run is parsed, and leaks (whole or partial) are redacted', async () => {
  const repo = tempRepo({ 'backend/test-db/w1/fakestack.w1db.js': `import test from 'node:test';
import assert from 'node:assert/strict';
import { receiveSessionMessage, reportCreatedUser } from '${helpersUrl}';
const session = await receiveSessionMessage({ timeoutMs: 15000 });
test('STACK-0: the keys arrived over IPC, not through the environment or arguments', () => {
  for (const v of [...Object.values(process.env), ...process.argv, ...process.execArgv]) {
    assert.ok(!String(v).includes(session.serviceKey) && !String(v).includes(session.anonKey));
  }
  assert.deepEqual(session.postgrestIps, ['172.18.0.5']);
  assert.equal(process.connected, false, 'the IPC channel is closed after the message');
});
test('AR-6: a careless log line', () => {
  console.log('oops ' + session.serviceKey);
  process.stderr.write('err ' + session.anonKey + '\\n');
  console.log('piece ' + session.serviceKey.split('.')[2].slice(4, 24));
});
reportCreatedUser('${NEW1}');
process.stdout.write(${JSON.stringify(netLine({ requests: 2, sockets: 2, connects: 2 }))});
` });
  try {
    const run = await childRun(repo, 'backend/test-db/w1/fakestack.w1db.js', { ...MESSAGE }, { registryFile: path.join(repo, 'out', 'active-step.json') });
    const ev = evaluateStep({ id: 'stack', kind: 'stack' }, run);
    assert.equal(ev.ok, true, `${ev.reason}\n${run.stdout}`);
    assert.equal(ev.summary.tests, 2);
    assert.deepEqual([run.messageSent, run.ipcProblem, run.leakFound, run.overflow, run.exitConfirmed], [true, null, true, false, true]);
    assert.equal(fs.existsSync(path.join(repo, 'out', 'active-step.json')), false, 'the watchdog record is removed after the exit');
    const log = fs.readFileSync(path.join(repo, 'out', 'stack.log'), 'utf8');
    for (const text of [log, run.stdout]) {
      assert.ok(!text.includes(SERVICE) && !text.includes(ANON), 'no key in the log or the result');
      assert.ok(!text.includes(SERVICE.split('.')[2].slice(4, 24)), 'no piece of a key either');
    }
    assert.match(log, /oops \[REDACTED\]/);
    assert.match(log, /err \[REDACTED\]/);
    assert.match(log, /piece \[REDACTED\]/);
    assert.deepEqual(parseStackOutput(run.stdout), {
      network: { ...NET_FIELDS, requests: 2, sockets: 2, connects: 2 }, createdUsers: [NEW1] });
    // The real reporter output (same flags as the session) maps to the register IDs.
    const mapped = stackTestResults(run.stdout);
    assert.deepEqual(mapped.results.map((t) => t.result), ['passed', 'passed', 'not run', 'not run', 'not run', 'not run']);
    assert.deepEqual(mapped.unexpected, []);
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

test('child process: an unexpected message or a second "ready" is an IPC problem; the channel is closed; an invalid session message stops the child', async () => {
  const waitForClose = "test('waits for the channel to close', async () => { if (process.connected) await new Promise((r) => process.once('disconnect', r)); });\n";
  const repo = tempRepo({
    'backend/test-db/w1/hello.w1db.js': `import test from 'node:test';\nprocess.send({ type: 'hello' });\n${waitForClose}`,
    'backend/test-db/w1/twice.w1db.js': `import test from 'node:test';\nprocess.send({ type: 'ready' });\nprocess.send({ type: 'ready' });\n${waitForClose}`,
    'backend/test-db/w1/strict.w1db.js': `import test from 'node:test';
import { receiveSessionMessage } from '${helpersUrl}';
await receiveSessionMessage({ timeoutMs: 15000 });
test('never reached', () => {});
`,
  });
  try {
    // The channel is closed from the session side here; the result must still
    // come at once (not at the step timeout, and no kill by PID after the exit).
    const hello = await childRun(repo, 'backend/test-db/w1/hello.w1db.js', { ...MESSAGE });
    assert.deepEqual([hello.messageSent, hello.ipcProblem, hello.exitConfirmed, hello.timedOut], [false, 'the test process sent an unexpected message', true, false]);
    assert.ok(hello.ms < 20000, `finished in ${hello.ms} ms`);
    const twice = await childRun(repo, 'backend/test-db/w1/twice.w1db.js', { ...MESSAGE });
    assert.match(twice.ipcProblem ?? '', /asked for the keys a second time|can no longer be sent/);
    assert.deepEqual([twice.exitConfirmed, twice.timedOut], [true, false]);
    assert.ok(twice.ms < 20000, `finished in ${twice.ms} ms`);
    const strict = await childRun(repo, 'backend/test-db/w1/strict.w1db.js', { ...MESSAGE, extra: 'x' });
    assert.equal(strict.messageSent, true);
    assert.equal(strict.timedOut, false);
    assert.equal(evaluateStep({ id: 'stack', kind: 'stack' }, strict).ok, false, 'the child does not continue without a valid message');
    const log = fs.readFileSync(path.join(repo, 'out', 'stack.log'), 'utf8');
    assert.match(log, /the session message is not valid \(unexpected or missing fields\)/);
    assert.ok(!log.includes(SERVICE) && !log.includes(ANON));
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

test('child process: a child that never asks for the keys gets none and still exits; a plain step has no IPC channel', async () => {
  const repo = tempRepo({
    'backend/test-db/w1/quiet.w1db.js': "import test from 'node:test';\ntest('no ipc use', () => {});\n",
    'backend/test-db/w1/plain.w1db.js': "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('no channel', () => assert.equal(typeof process.send, 'undefined'));\n",
  });
  try {
    const r = await childRun(repo, 'backend/test-db/w1/quiet.w1db.js', { ...MESSAGE });
    assert.equal(r.timedOut, false);
    assert.equal(r.messageSent, false);
    assert.equal(r.leakFound, false);
    const plain = { id: 'plain', kind: 'test', file: 'backend/test-db/w1/plain.w1db.js', timeoutMs: 30000 };
    const p = await runStepProcess(plain, { repo, dir: path.join(repo, 'out'), env: cleanChildEnv(process.env, TAG), isRunning: () => true });
    assert.equal(evaluateStep(plain, p).ok, true, p.stdout);
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

// ---- The stack test file itself (inventory) ----

test('inventory: the stack test file has exactly the six tests in order; AR-6 has no status assertion; RE-8 has no Mailpit or upsert; no Auth deletion', () => {
  const src = fs.readFileSync(path.join(REPO, 'backend/test-db/w1/stack.w1db.js'), 'utf8');
  const titles = [...src.matchAll(/^test\('([^']+)'/gm)].map((m) => m[1]);
  assert.equal(titles.length, 6);
  titles.forEach((t, i) => assert.ok(t.startsWith(STACK_TESTS[i].prefix), `${t} starts with ${STACK_TESTS[i].prefix}`));
  const block = (prefix) => {
    const start = src.indexOf(`test('${prefix}`);
    const next = src.indexOf("\ntest('", start + 1);
    return src.slice(start, next < 0 ? undefined : next);
  };
  const ar6 = block('AR-6:');
  assert.ok(!/PREDICTED_STATUS/.test(ar6), 'AR-6 does not use the predicted statuses');
  assert.ok(!/assert[.\w]*\([^;]*\bstatus\b/.test(ar6), 'AR-6 asserts no HTTP status');
  assert.match(ar6, /assert\.equal\(errorCode\(error\), 'BW001'/);
  const re8 = block('RE-8:');
  assert.ok(!/MAILPIT|mailpit|\/api\/v1\/search/.test(re8), 'RE-8 has no mail catcher check');
  assert.ok(!/\.upsert\(/.test(re8), 'RE-8 has no direct upsert');
  const a1 = block('STACK-A1');
  assert.match(a1, /MAILPIT_URL/);
  assert.match(a1, /\.upsert\(/);
  assert.ok(!/removeStaff|DELETE\s+FROM\s+auth|deleteUser\(/i.test(src), 'the test file never deletes Auth rows');
  assert.match(block('STACK-2:'), /PREDICTED_STATUS\[code\]/, 'the status calibration stays in STACK-2');
  assert.ok(!/\.listen\(\s*0\b/.test(src) && /listenOnTestPort\(app\)/.test(src), 'the Express server never listens on port 0');
  assert.match(block('STACK-2:'), /t\.skip\('needs STACK-1/, 'a missing prerequisite is a SKIP, read as "skipped"');
  assert.match(a1, /t\.skip\('needs the invitation from RE-8/);
});

// ---- Pins and imports of the stack test ----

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

test('imports: the stack test and everything it imports from the repository are pinned; no server.js, no config/.env loaders', () => {
  const { files, bare } = importGraph('backend/test-db/w1/stack.w1db.js');
  for (const f of files) assert.ok(PINNED_FILES[f], `${f} is pinned`);
  for (const f of files) assert.ok(!/^backend\/(server\.js|config\/)/.test(f), `${f} must not be imported (it loads backend/.env)`);
  assert.ok(files.includes('backend/routes/staff.js') && files.includes('backend/services/websiteContentStore.js'));
  for (const b of bare) assert.ok(/^node:/.test(b) || ['express', 'pg', '@supabase/supabase-js'].includes(b), `unexpected package ${b}`);
  const src = files.map((f) => fs.readFileSync(path.join(REPO, f), 'utf8')).join('\n');
  assert.ok(!/dotenv/.test(src), 'no dotenv anywhere in the graph');
  // The only environment reads in the graph, each harmless in the cleaned
  // child environment (cleanChildEnv keeps only W1_TEST_RUN of these):
  // helpers.js localConnection (TEST_DB_URL / TEST_DB_AUTHENTICATOR_URL, else
  // the local defaults), the run tag, and staff.js's default for
  // inviteRedirectTo (the test passes its own value).
  const reads = [...new Set(src.match(/process\.env(\.[A-Za-z0-9_]+|\[[^\]]+\])/g))].sort();
  assert.deepEqual(reads, ['process.env.SUPABASE_AUTH_REDIRECT_URL', 'process.env.W1_TEST_RUN', 'process.env[envName]']);
  const env = cleanChildEnv({ SUPABASE_AUTH_REDIRECT_URL: 'https://x', TEST_DB_URL: 'x', TEST_DB_AUTHENTICATOR_URL: 'x' }, TAG);
  assert.deepEqual(env, { W1_TEST_RUN: TAG });
});
