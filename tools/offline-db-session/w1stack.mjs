// The `stack` step of the protected W1 test session (run.mjs --online
// --w1-tests). Written 2026-12-09 (G2 of the W1 full-stack plan, revision 2);
// revised 2026-12-09 after the G3 review (G2 remediation); revised
// 2026-12-10 (C3, D-1/D-5 approved: the session's own Auth cleanup and the
// exact Auth restoration check were removed; the verified rebuild at the
// end of the session replaces them). NOT YET RUN against the local stack.
//
// runW1Tests() (w1tests.mjs) calls runStackStep() for the one plan step of
// kind `stack`: backend/test-db/w1/stack.w1db.js (Session 3, step `stack`) or,
// since 2026-12-11, backend/test-db/w1/publish.w1db.js (Session 5, step
// `publish`; NOT YET RUN). Each step id has its own expected test list
// (STEP_TESTS); everything else is the same. Around that child process
// this module:
//   1. prepares, without starting the child on any failure (a blocker):
//      the PostgREST and GoTrue container addresses (docker inspect), their
//      database connections before the step (S0; every connection from those
//      addresses must use its service's role), the IDs of every existing
//      Auth user and audit entry, and, last, the local anon and service-role
//      keys (`supabase status -o json`, pinned CLI). The keys are checked to be the local CLI keys
//      (HS256 JWTs, iss "supabase-demo", the right role) and are kept in
//      memory only: never in the environment, the command line, files or
//      logs;
//   2. runs the child; the keys go over the Node IPC channel after the child
//      says it is ready; all child output is scanned for the keys, for any
//      16-character piece of a key's payload or signature, and for anything
//      key-like, and redacted before the log is written;
//   3. checks that PostgREST and GoTrue hold no transaction, lock or prepared
//      transaction (90 s; otherwise a StepError: evidence only, no rollback,
//      the existing fail-closed path; REBUILD-REQUIRED, VOID) and records
//      whether their connection counts went back to S0 within that time
//      (evidence only since 2026-12-11; until then a count above S0 was a
//      finding: see "Quiet check: connection counts" in
//      backend/test-db/w1/README.md). The check covers every
//      connection from the two container addresses AND every connection that
//      uses either service's role from anywhere. Both services must have been
//      positively identified (a connection with the service's role from its
//      container address, seen before, during or after the child); otherwise
//      a blocker. A service role connecting from another address, or another
//      role from a service address, is a blocker (cannot be told apart);
//   4. reads (read-only) the Auth users and audit entries that are new since
//      step 1 and records them as evidence (counts only). Nothing is
//      deleted; the verified rebuild at the end of the session removes them
//      and checks auth.users against a fresh seed. A new row that cannot be
//      proven to belong to this run (a user without this run's test address;
//      an audit entry whose JSON payload names neither this run's exact test
//      address nor one of its proven users) is unexplained Auth activity and
//      a blocker, as before; so is a reported user ID that is not a proven
//      user of this run.
// Blockers (the session ends VOID, the reviewed rollback still runs): a
// failed preparation, a leaked key, an IPC problem, a missing STACK-NETWORK
// line, any refused request or unexpected socket/DNS/UDP use, requests
// without audited connections, a service not identified or not
// distinguishable, unexplained Auth rows, an Auth evidence read that fails.
import { spawnSync } from 'node:child_process';
import { StepError } from './mg2.mjs';

// The SAFETY text for a failed descendant check (checkDescendants in
// w1tests.mjs; used there and in runStackStep below).
// null (no check needed or passed) or the problem text; anything that is not
// exactly ok: true counts as a problem (fail closed).
export function descendantProblem(d) {
  if (d === null || d === undefined || d.ok === true) return null;
  const list = Array.isArray(d.survivors) ? d.survivors : [];
  const names = list.map((s) => `${String(s?.name).slice(0, 64)} ${s?.pid}`).join(', ');
  if (d.error || list.length === 0) {
    return `the check for processes started under it could not be completed (${String(d.error ?? 'no result').slice(0, 200)})`
      + (list.length ? `; possibly still running: ${names}` : '');
  }
  return `${list.length} process(es) started under it were still running after it ended (${names}); they were not terminated`;
}

export const QUIET_MS = 90 * 1000;
export const QUIET_POLL_MS = 3000;
export const API_URL = 'http://127.0.0.1:54321';
export const CONTAINERS = Object.freeze({ postgrest: 'supabase_rest_Braunwork', auth: 'supabase_auth_Braunwork' });
// The database roles of the two services in the local stack (PostgREST's
// authenticator; GoTrue's supabase_auth_admin) [VERIFY on the first run].
export const SERVICE_ROLES = Object.freeze({ postgrest: 'authenticator', auth: 'supabase_auth_admin' });
// The test file's tests, in order (the ancillary test is not an acceptance
// item; see stack.w1db.js).
export const STACK_TESTS = Object.freeze([
  { prefix: 'STACK-0:', ids: [] },
  { prefix: 'AR-6:', ids: ['AR-6'] },
  { prefix: 'W-T1-a / W-C-b / TX-4 (STACK-1):', ids: ['W-T1-a', 'W-C-b', 'TX-4'] },
  { prefix: 'STACK-2:', ids: [] },
  { prefix: 'RE-8:', ids: ['RE-8'] },
  { prefix: 'STACK-A1 (ancillary, not an acceptance item):', ids: [], ancillary: true },
].map((t) => Object.freeze(t)));
// Session 5 (publish.w1db.js, run.mjs --online --w1-publish; written
// 2026-12-11, NOT YET RUN): the D-2 end-to-end publish test. P0-P10 together
// are that test (PUB-0 is its preflight, P11 its evidence); it has no ID in
// the 187-ID register, so no register IDs are mapped.
export const PUBLISH_TESTS = Object.freeze(['PUB-0', 'P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10', 'P11']
  .map((id) => Object.freeze({ prefix: `${id}:`, ids: [] })));
// The expected tests of each stack step, by plan step id (w1tests.mjs). A
// stack step without an entry here is never started (a blocker).
export const STEP_TESTS = Object.freeze({ stack: STACK_TESTS, publish: PUBLISH_TESTS });
const RUN_TAG = /^[0-9a-f]{8}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Only messages this module wrote itself are shown; anything else is reduced
// to its error code (no foreign text can carry a secret into the report).
export function safeMessage(e) {
  if (typeof e?.message === 'string' && e.message.startsWith('STACK:')) return e.message;
  return typeof e?.code === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(e.code) ? `error code ${e.code}` : 'unexpected error';
}
const fail = (message) => new StepError(`STACK: ${message}`);

// ---- Keys ----

function decodeSegment(segment) {
  return JSON.parse(Buffer.from(segment.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
}

// Same rule as backend/test-db/w1/stackHelpers.js (not imported: the session
// must not load supabase-js). Never returns or logs the key.
export function isLocalKey(token, role) {
  if (typeof token !== 'string' || token.length > 4096) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p))) return false;
  try {
    const header = decodeSegment(parts[0]);
    const payload = decodeSegment(parts[1]);
    return header.alg === 'HS256' && header.typ === 'JWT' && payload.iss === 'supabase-demo'
      && payload.role === role && Number.isInteger(payload.exp) && payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

// Reads the keys from `supabase status -o json` output. Field names of the
// pinned CLI 2.122.1 (ANON_KEY, SERVICE_ROLE_KEY, API_URL) [VERIFY on the
// first run]; anything missing or different fails closed. Error messages
// never contain any part of the output.
export function parseStatusKeys(text) {
  const start = typeof text === 'string' ? text.indexOf('{') : -1;
  const end = start < 0 ? -1 : text.lastIndexOf('}');
  if (start < 0 || end < start) throw fail('the local status output has no JSON object');
  let status;
  try { status = JSON.parse(text.slice(start, end + 1)); } catch { throw fail('the local status output is not valid JSON'); }
  if (status === null || typeof status !== 'object') throw fail('the local status output is not a JSON object');
  if (status.API_URL !== API_URL) throw fail(`the local API URL is not ${API_URL}`);
  if (!isLocalKey(status.SERVICE_ROLE_KEY, 'service_role')) {
    throw fail('SERVICE_ROLE_KEY is missing or is not a local CLI key (HS256 JWT, iss supabase-demo, role service_role)');
  }
  if (!isLocalKey(status.ANON_KEY, 'anon')) throw fail('ANON_KEY is missing or is not a local CLI key (HS256 JWT, iss supabase-demo, role anon)');
  if (status.SERVICE_ROLE_KEY === status.ANON_KEY) throw fail('the anon and service-role keys are identical');
  return { serviceKey: status.SERVICE_ROLE_KEY, anonKey: status.ANON_KEY };
}

// Runs the pinned CLI; its output stays in memory and is never logged.
export function readLocalKeys({ supabase, repo, spawn = spawnSync }) {
  if (typeof supabase !== 'string' || !supabase) throw fail('no pinned Supabase CLI path');
  const r = spawn(supabase, ['status', '-o', 'json'], {
    cwd: repo, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
  });
  if (r.error || r.status !== 0) throw fail(`supabase status failed (exit ${r.status ?? 'none'})`);
  return parseStatusKeys(r.stdout ?? '');
}

// ---- Container addresses ----

export function parseIpList(text) {
  const ips = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const valid = (ip) => {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    return m && m.slice(1).every((o) => Number(o) <= 255) && m[1] !== '127' && m[1] !== '0';
  };
  if (ips.length === 0 || ips.length > 8 || !ips.every(valid) || new Set(ips).size !== ips.length) {
    throw fail('a container address is missing or is not a plain IPv4 address');
  }
  return ips;
}

export function containerIps({ docker, spawn = spawnSync }) {
  if (typeof docker !== 'string' || !docker) throw fail('no Docker CLI path');
  const inspect = (name) => {
    const r = spawn(docker, ['inspect', '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}', name],
      { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 60000, windowsHide: true });
    if (r.error || r.status !== 0) throw fail(`docker inspect ${name} failed (exit ${r.status ?? 'none'})`);
    return parseIpList(r.stdout);
  };
  const postgrestIps = inspect(CONTAINERS.postgrest);
  const authIps = inspect(CONTAINERS.auth);
  if (postgrestIps.some((ip) => authIps.includes(ip))) throw fail('PostgREST and GoTrue share an address');
  return { postgrestIps, authIps };
}

// A SQL array literal of already validated addresses (readOnly takes SQL only).
export function ipArraySql(ips) {
  const all = parseIpList(ips.join(' '));
  return `ARRAY[${all.map((ip) => `'${ip}'`).join(', ')}]::text[]`;
}

// ---- Backends of PostgREST and GoTrue ----

// Every connection from either container address, plus every connection
// that uses either service's role from anywhere (so a wrong address cannot
// hide a busy service connection).
export async function readBackends(readOnly, ips) {
  const list = ipArraySql([...ips.postgrestIps, ...ips.authIps]);
  return readOnly(async (q) => ({
    rows: await q(`SELECT a.pid, a.usename::text AS usename, coalesce(a.application_name, '') AS application_name,
             a.backend_type, coalesce(a.state, '') AS state, coalesce(host(a.client_addr), '') AS addr,
             (a.xact_start IS NOT NULL) AS in_xact,
             (SELECT count(*)::int FROM pg_locks l WHERE l.pid = a.pid AND l.granted) AS locks
        FROM pg_stat_activity a
       WHERE (host(a.client_addr) = ANY(${list})
              OR a.usename IN ('${SERVICE_ROLES.postgrest}', '${SERVICE_ROLES.auth}'))
         AND a.pid <> pg_backend_pid()
       ORDER BY a.pid`),
    prepared: (await q('SELECT count(*)::int AS n FROM pg_prepared_xacts'))[0].n,
  }));
}

// Busy: anything but a plain idle connection (active, idle in transaction,
// an open transaction or any granted lock). Identified: a connection with
// the service's role from the service's address. Unidentified: a service
// address with another role, or a service role from another address.
export function summarizeBackends({ rows, prepared }, ips) {
  const source = (r) => (ips.postgrestIps.includes(r.addr) ? 'postgrest' : ips.authIps.includes(r.addr) ? 'auth' : 'other');
  const tagged = rows.map((r) => ({ ...r, source: source(r) }));
  const postgrest = tagged.filter((r) => r.source === 'postgrest');
  const auth = tagged.filter((r) => r.source === 'auth');
  const unidentified = tagged.filter((r) => (r.source === 'postgrest' && r.usename !== SERVICE_ROLES.postgrest)
    || (r.source === 'auth' && r.usename !== SERVICE_ROLES.auth)
    || (r.source === 'other' && (r.usename === SERVICE_ROLES.postgrest || r.usename === SERVICE_ROLES.auth)))
    .map((r) => ({ source: r.source, pid: r.pid, usename: r.usename, addr: r.addr }));
  const busy = tagged.filter((r) => r.state !== 'idle' || r.in_xact || r.locks > 0)
    .map((r) => ({ source: r.source, pid: r.pid, usename: r.usename, state: r.state, inTransaction: r.in_xact, locks: r.locks }));
  const observed = [...new Set(tagged.map((r) => JSON.stringify({ source: r.source, usename: r.usename,
    applicationName: r.application_name, backendType: r.backend_type })))].sort().map((s) => JSON.parse(s));
  return {
    postgrest: postgrest.length,
    auth: auth.length,
    authenticator: postgrest.filter((r) => r.usename === SERVICE_ROLES.postgrest).length,
    authAdmin: auth.filter((r) => r.usename === SERVICE_ROLES.auth).length,
    unidentified,
    busy,
    prepared,
    observed,
  };
}

const quietState = (s, s0) => s.busy.length === 0 && s.prepared === 0 && s.postgrest <= s0.postgrest && s.auth <= s0.auth;

// The pass condition since 2026-12-11: nothing busy and no prepared
// transaction. The counts only decide how long the poll below waits (up to
// the limit, unchanged); a count still above S0 is recorded as evidence, not
// a finding, because every counted connection must already be identified
// and idle, outside a transaction and without a lock.
const settledState = (s) => s.busy.length === 0 && s.prepared === 0;

// Polls until quiet (no busy connection, no prepared transaction, both
// connection counts at or below S0) or the time is up; returns the last
// state and whether each service was identified in any poll.
export async function quietCheck({ ops, ips, s0, timeoutMs = QUIET_MS, pollMs = QUIET_POLL_MS, sleep, alive }) {
  const end = Date.now() + timeoutMs;
  let state;
  const seen = { postgrest: false, auth: false, unidentified: [] };
  for (;;) {
    alive();
    state = summarizeBackends(await ops.backends(ips), ips);
    if (state.authenticator > 0) seen.postgrest = true;
    if (state.authAdmin > 0) seen.auth = true;
    seen.unidentified.push(...state.unidentified);
    if (quietState(state, s0)) break;
    if (Date.now() >= end) break;
    await sleep(pollMs);
  }
  return { ...state, seen };
}

// ---- Output ----

const REDACTED = '[REDACTED]';
const KEY_LIKE = [
  /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // any JWT (keys, access tokens)
  /sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, // the CLI's newer key format
];
// Partial keys: any piece of this length of a key's payload or signature
// (the JWT header is the same for every local key, so it is not a secret).
export const PARTIAL_KEY_CHARS = 16;

function secretPieces(secrets) {
  const pieces = new Set();
  for (const s of secrets) {
    if (typeof s !== 'string' || s.length < PARTIAL_KEY_CHARS) continue;
    const parts = s.split('.');
    for (const seg of parts.length === 3 ? parts.slice(1) : [s]) {
      for (let i = 0; i + PARTIAL_KEY_CHARS <= seg.length; i += 1) pieces.add(seg.slice(i, i + PARTIAL_KEY_CHARS));
    }
  }
  return pieces;
}

// Replaces the given secrets, any 16-character piece of them and anything
// key-like; found = something was replaced.
export function redactSecrets(text, secrets = []) {
  let out = String(text);
  let found = false;
  for (const s of secrets) {
    if (typeof s === 'string' && s.length > 0 && out.includes(s)) { found = true; out = out.split(s).join(REDACTED); }
  }
  for (const re of KEY_LIKE) out = out.replace(re, () => { found = true; return REDACTED; });
  const pieces = secretPieces(secrets);
  if (pieces.size > 0) {
    out = out.replace(new RegExp(`[A-Za-z0-9_-]{${PARTIAL_KEY_CHARS},}`, 'g'), (run) => {
      const mask = new Uint8Array(run.length);
      let hit = false;
      for (let i = 0; i + PARTIAL_KEY_CHARS <= run.length; i += 1) {
        if (pieces.has(run.slice(i, i + PARTIAL_KEY_CHARS))) { hit = true; mask.fill(1, i, i + PARTIAL_KEY_CHARS); }
      }
      if (!hit) return run;
      found = true;
      let res = '';
      for (let i = 0; i < run.length;) {
        if (mask[i]) { res += REDACTED; while (i < run.length && mask[i]) i += 1; } else { res += run[i]; i += 1; }
      }
      return res;
    });
  }
  return { text: out, found };
}

// The child's machine-readable lines (stackHelpers.js): the last
// STACK-NETWORK line and every STACK-CREATED-USER id.
export function parseStackOutput(text) {
  let network = null;
  const createdUsers = [];
  for (const line of String(text).split(/\r?\n/)) {
    const n = /^STACK-NETWORK refused=(\d+) unexpected=(\d+) requests=(\d+) sockets=(\d+) connects=(\d+) dns=(\d+) udp=(\d+) late=(\d+) pendingRequestIds=(\d+)\s*$/.exec(line);
    if (n) {
      const [refused, unexpected, requests, sockets, connects, dns, udp, late, pendingRequestIds] = n.slice(1).map(Number);
      network = { refused, unexpected, requests, sockets, connects, dns, udp, late, pendingRequestIds };
    }
    const u = /^STACK-CREATED-USER ([0-9a-f-]{36})\s*$/.exec(line);
    if (u && UUID.test(u[1]) && !createdUsers.includes(u[1])) createdUsers.push(u[1]);
  }
  return { network, createdUsers };
}

// Top-level TAP results ("ok 3 - title" / "not ok 4 - title"), in order. A
// SKIP or TODO directive is never ok; skipped marks a SKIP (a test that did
// not run because its prerequisite did not pass).
export function parseTapTests(text) {
  const tests = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^(ok|not ok) \d+ - (.+?)(\s+# (SKIP|TODO)\b.*)?\s*$/i.exec(line);
    if (m) tests.push({ title: m[2], ok: m[1] === 'ok' && !m[3], skipped: /^skip$/i.test(m[4] ?? '') });
  }
  return tests;
}

// Per-test results of a stack-step file (default: stack.w1db.js; tests:
// another STEP_TESTS list), mapped to the register IDs. A missing or
// unexpected test is reported, never guessed; a skipped test is "skipped",
// never "passed" (and evaluateStep fails the step for it).
export function stackTestResults(text, tests = STACK_TESTS) {
  const found = parseTapTests(text);
  const results = tests.map((t) => {
    const match = found.filter((f) => f.title.startsWith(t.prefix));
    const one = match[0];
    return { test: t.prefix.replace(/:$/, ''), ids: t.ids, ancillary: t.ancillary === true,
      result: match.length === 1 ? (one.skipped ? 'skipped' : one.ok ? 'passed' : 'failed') : match.length === 0 ? 'not run' : 'duplicate' };
  });
  const unexpected = found.filter((f) => !tests.some((t) => f.title.startsWith(t.prefix))).map((f) => f.title);
  return { results, unexpected };
}

// ---- Auth rows (read-only evidence; C3, 2026-12-10) ----

export async function authIds(readOnly) {
  return readOnly(async (q) => ({
    users: (await q('SELECT id::text AS id FROM auth.users ORDER BY 1')).map((r) => r.id),
    audits: (await q('SELECT id::text AS id FROM auth.audit_log_entries ORDER BY 1')).map((r) => r.id),
  }));
}

// Every Auth user (id, email) and audit entry (id, payload), read-only, for
// the ownership classification below. The values stay in memory; only
// counts are logged.
export async function authRows(readOnly) {
  return readOnly(async (q) => ({
    users: await q('SELECT id::text AS id, email FROM auth.users ORDER BY 1'),
    audits: await q('SELECT id::text AS id, payload::text AS payload FROM auth.audit_log_entries ORDER BY 1'),
  }));
}

const runEmail = (runTag) => new RegExp(`^w1-test-${runTag}-[a-z0-9-]+@example\\.test$`);

// Every string value inside a JSON payload (keys are not values).
function jsonStrings(payload) {
  let value;
  try { value = typeof payload === 'string' ? JSON.parse(payload) : payload; } catch { return null; }
  const out = [];
  const walk = (v) => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(value);
  return out;
}

// Decides which new Auth rows belong to this run. users/audits: rows that
// are not in the pre-step ID lists (u0/a0); createdUsers: IDs the child
// reported. A user is this run's only with this run's exact test address
// pattern. An audit entry is this run's only if a string value of its JSON
// payload IS one of this run's test addresses (full match, not a prefix) or
// the ID of one of the users proven above (C1, 2026-12-09: an ID the child
// only reported is never enough; such IDs are returned as reportedUnowned,
// a blocker for the caller). Everything else new is unowned.
export function classifyAuthRows({ runTag, u0, a0, users, audits, createdUsers = [] }) {
  if (!RUN_TAG.test(runTag)) throw fail('invalid run tag');
  const before = new Set(u0);
  const auditsBefore = new Set(a0);
  const emailRe = runEmail(runTag);
  const newUsers = users.filter((u) => !before.has(u.id));
  const ownedUsers = newUsers.filter((u) => UUID.test(u.id) && emailRe.test(u.email ?? '')).map((u) => u.id);
  const unownedUsers = newUsers.filter((u) => !ownedUsers.includes(u.id)).map((u) => u.id);
  const reportedPreexisting = createdUsers.filter((id) => before.has(id));
  const reportedUnowned = createdUsers.filter((id) => !before.has(id) && !ownedUsers.includes(id));
  const known = new Set(ownedUsers);
  const newAudits = audits.filter((a) => !auditsBefore.has(a.id));
  const ownedAudit = newAudits.filter((a) => {
    const strings = jsonStrings(a.payload);
    return strings !== null && strings.some((s) => emailRe.test(s) || known.has(s));
  }).map((a) => a.id);
  const unownedAudit = newAudits.filter((a) => !ownedAudit.includes(a.id)).map((a) => a.id);
  return { ownedUsers, unownedUsers, ownedAudit, unownedAudit, reportedPreexisting, reportedUnowned };
}

// ---- The operations runStackStep uses (replaced by fakes in unit tests) ----

// All database access here is read-only (C3, 2026-12-10: no write
// connection any more).
export function createStackOps({ supabase, docker, repo, readOnly, spawn = spawnSync }) {
  if (typeof supabase !== 'string' || typeof docker !== 'string' || typeof readOnly !== 'function') {
    throw fail('the session did not provide the pinned CLI path, the Docker path and the read-only connection');
  }
  return {
    readKeys: () => readLocalKeys({ supabase, repo, spawn }),
    containerIps: () => containerIps({ docker, spawn }),
    backends: (ips) => readBackends(readOnly, ips),
    authIds: () => authIds(readOnly),
    authRows: () => authRows(readOnly),
  };
}

// ---- The step ----

// ctx: { ops, opsError, runStep, evaluate, repo, dir, env, isRunning, alive,
// runTag, log, report, sleep, quietMs, pollMs, registryFile }. Returns
// { run, ev, detail }; adds blockers to report.blockers; throws StepError
// for a safety stop.
export async function runStackStep(step, ctx) {
  const { ops, runStep, evaluate, repo, dir, env, isRunning, alive, runTag, log, report } = ctx;
  const sleep = ctx.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const quietMs = ctx.quietMs ?? QUIET_MS;
  const pollMs = ctx.pollMs ?? QUIET_POLL_MS;
  if (!RUN_TAG.test(runTag)) throw fail('invalid run tag');
  const blockers = [];
  const block = (b) => { blockers.push(b); report.blockers.push(b); };
  const reasons = [];
  const detail = {};

  // 1. Preparation. Any failure: a blocker, the child is not started.
  let ips;
  let s0;
  let ids;
  let expectedTests;
  const held = {}; // the keys, only between readKeys() and the child start
  try {
    if (!Object.hasOwn(STEP_TESTS, step?.id)) throw fail(`no expected test list for the stack step ${String(step?.id).slice(0, 40)}`);
    expectedTests = STEP_TESTS[step.id];
    if (!ops) throw ctx.opsError ?? fail('no stack operations (pinned CLI, Docker and read-only connection are required)');
    ips = await ops.containerIps();
    s0 = summarizeBackends(await ops.backends(ips), ips);
    if (s0.unidentified.length) {
      throw fail(`${s0.unidentified.length} database connection(s) of PostgREST or GoTrue cannot be told apart by address and role`);
    }
    ids = await ops.authIds();
    held.keys = await ops.readKeys(); // last: the keys are held as briefly as possible
  } catch (e) {
    delete held.keys;
    const reason = `preparation failed, the step was not started: ${safeMessage(e)}`;
    log('W1 tests: stack preparation', false, reason);
    block(`STACK: ${reason}`);
    return { run: null, ev: { ok: false, reason }, detail };
  }
  detail.addresses = ips;
  detail.before = { postgrest: s0.postgrest, auth: s0.auth, observed: s0.observed, authUsers: ids.users.length, auditEntries: ids.audits.length };
  log('W1 tests: stack preparation', true, { addresses: ips, postgrestConnections: s0.postgrest, gotrueConnections: s0.auth,
    authUsers: ids.users.length, auditEntries: ids.audits.length });

  // 2. The child, with the keys over IPC; the service connections are sampled.
  alive();
  const message = { type: 'stack-session', serviceKey: held.keys.serviceKey, anonKey: held.keys.anonKey,
    postgrestIps: [...ips.postgrestIps], authIps: [...ips.authIps] };
  const secrets = [held.keys.serviceKey, held.keys.anonKey];
  delete held.keys;
  const seen = { postgrest: s0.authenticator > 0, auth: s0.authAdmin > 0, unidentified: [] };
  const samples = { count: 0, errors: 0, observed: new Set() };
  let running = true;
  const sampler = (async () => {
    while (running) {
      await sleep(pollMs);
      if (!running || !isRunning()) break;
      try {
        const s = summarizeBackends(await ops.backends(ips), ips);
        samples.count += 1;
        if (s.authenticator > 0) seen.postgrest = true;
        if (s.authAdmin > 0) seen.auth = true;
        seen.unidentified.push(...s.unidentified);
        for (const o of s.observed) samples.observed.add(JSON.stringify(o));
      } catch { samples.errors += 1; }
    }
  })();
  let run;
  try {
    run = await runStep(step, { repo, dir, env, isRunning, message, secrets, registryFile: ctx.registryFile });
  } finally {
    running = false;
    // Drop every reference this module holds (JavaScript strings cannot be
    // wiped; the garbage collector frees them later).
    delete message.serviceKey;
    delete message.anonKey;
    secrets.length = 0;
    await sampler;
  }
  detail.sampling = { samples: samples.count, errors: samples.errors, observed: [...samples.observed].sort().map((s) => JSON.parse(s)) };
  if (run.notStarted) {
    // B1: a trip was committed before the start; the child never ran.
    throw new StepError(`W1 test step ${step.id} was not started: ${run.notStarted}; no cleanup or restoration is claimed; REBUILD-REQUIRED (verified rebuild needed)`);
  }
  if (run.pipesHeld) {
    // C2: never treated as an ordinary timeout.
    throw new StepError(`SAFETY: W1 test step ${step.id}: a process started by the stack test process kept its output open after `
      + 'that process exited; it may still be running and was not terminated (its PID is not known safely); '
      + 'no cleanup or restoration is claimed; REBUILD-REQUIRED (verified rebuild needed)');
  }
  // Termination design (2026-12-11): after an abnormal end the step runner
  // checked, read-only, for processes started under the test process.
  const survivors = descendantProblem(run.descendants);
  if (survivors) {
    throw new StepError(`SAFETY: W1 test step ${step.id}: the stack test process ended abnormally and ${survivors}; `
      + 'no cleanup or restoration is claimed; REBUILD-REQUIRED (verified rebuild needed; manual intervention may be needed)');
  }
  if (run.exitConfirmed === false) {
    throw new StepError(`STACK: the exit of the ${step.id} test process was not confirmed after it was terminated; `
      + 'no cleanup or restoration is claimed; REBUILD-REQUIRED (verified rebuild needed)');
  }
  if (run.stoppedBySafety || run.terminatedBySession || !isRunning()) {
    throw new StepError(`Supabase stopped while W1 test step ${step.id} was running; no cleanup or restoration is claimed; REBUILD-REQUIRED (verified rebuild needed)`);
  }

  const ev = evaluate(step, run);
  if (run.messageSent !== true) reasons.push('the keys were not delivered to the test process');
  if (run.ipcProblem) block(`STACK: session channel: ${run.ipcProblem}`);
  if (run.leakFound) block('STACK: a key, a piece of a key or a key-like value appeared in the stack step output (redacted in the log)');
  if (run.overflow) block('STACK: the stack step output exceeded 32 MB and could not be fully scanned');
  const tests = stackTestResults(run.stdout ?? '', expectedTests);
  detail.tests = tests;
  log(step.id === 'stack' ? 'W1 tests: stack test results (STACK-A1 is ancillary, not an acceptance item)' : `W1 tests: ${step.id} test results`,
    tests.results.every((t) => t.result === 'passed') && tests.unexpected.length === 0, tests);
  // Exactly the expected tests (six for stack.w1db.js), each once (a missing
  // one is never read as passed; an unknown one is never ignored).
  const notReported = tests.results.filter((t) => t.result === 'not run' || t.result === 'duplicate');
  if (notReported.length || tests.unexpected.length) {
    reasons.push(`the ${step.id} test file did not report exactly the ${expectedTests.length} expected tests once each`
      + ` (${notReported.map((t) => `${t.test}: ${t.result}`).concat(tests.unexpected.length ? [`${tests.unexpected.length} unexpected`] : []).join(', ')})`);
  }
  const out = parseStackOutput(run.stdout ?? '');
  detail.network = out.network;
  detail.createdUsers = out.createdUsers.length;
  if (!out.network) {
    block('STACK: the network report (STACK-NETWORK line) is missing, so the guard result is unknown');
  } else {
    const n = out.network;
    if (n.refused > 0 || n.unexpected > 0) {
      block(`STACK: ${n.refused} refused request(s) and ${n.unexpected} unexpected connection(s), DNS lookup(s) or UDP socket(s) in the stack step`);
    }
    // A blind audit must not pass silently: requests without any audited
    // connection attempt or connected socket.
    if (n.requests > 0 && (n.connects === 0 || n.sockets === 0)) {
      block(`STACK: the socket audit saw ${n.connects} connection attempt(s) and ${n.sockets} connected socket(s) for ${n.requests} request(s), so it cannot prove the destinations`);
    }
    if (n.late > 0) block(`STACK: the test process received ${n.late} message(s) after the session message`);
    if (n.pendingRequestIds > 0) reasons.push(`${n.pendingRequestIds} issued request ID(s) were never sent`);
  }

  // 3. PostgREST and GoTrue must be quiet before anything else happens.
  const quiet = await quietCheck({ ops, ips, s0, timeoutMs: quietMs, pollMs, sleep, alive });
  if (quiet.seen.postgrest) seen.postgrest = true;
  if (quiet.seen.auth) seen.auth = true;
  seen.unidentified.push(...quiet.seen.unidentified);
  detail.after = { postgrest: quiet.postgrest, auth: quiet.auth, busy: quiet.busy, prepared: quiet.prepared, observed: quiet.observed,
    identified: { postgrest: seen.postgrest, gotrue: seen.auth } };
  log('W1 tests: stack quiet check', settledState(quiet) && seen.postgrest && seen.auth && seen.unidentified.length === 0, detail.after);
  if (quiet.busy.length > 0 || quiet.prepared > 0) {
    throw new StepError(`STACK: PostgREST or GoTrue still hold a transaction or lock after ${Math.round(quietMs / 1000)} s `
      + `(${quiet.busy.length} busy connection(s), ${quiet.prepared} prepared transaction(s)); no cleanup or restoration is claimed; REBUILD-REQUIRED (verified rebuild needed)`);
  }
  // Missing identification is never read as "no activity". The busy check
  // above still covered every connection of either role from any address;
  // the session ends VOID (a blocker after Supabase started).
  if (!seen.postgrest) block('STACK: PostgREST was not positively identified (no authenticator connection from its container address), so its quiet state is unproven');
  if (!seen.auth) block('STACK: GoTrue was not positively identified (no supabase_auth_admin connection from its container address), so its quiet state is unproven');
  if (seen.unidentified.length) {
    const u = [...new Set(seen.unidentified.map((x) => `${x.usename}@${x.addr || 'local'}`))].sort();
    block(`STACK: database connections that cannot be told apart by address and role: ${u.join(', ')}`);
  }
  // Connection counts against S0: evidence only since 2026-12-11 (Session 3
  // had one extra idle PostgREST pool connection after the 90 s wait; nothing
  // busy, no transaction, lock or prepared transaction). Every counted
  // connection has already passed the busy, prepared and identification
  // checks above; until 2026-12-11 a count above S0 was a finding.
  const aboveS0 = { postgrest: Math.max(0, quiet.postgrest - s0.postgrest), gotrue: Math.max(0, quiet.auth - s0.auth) };
  detail.after.aboveS0 = aboveS0;
  if (aboveS0.postgrest > 0 || aboveS0.gotrue > 0) {
    log('W1 tests: stack connection counts still above S0 after the wait (evidence only: idle, identified, no transaction, lock or prepared transaction)',
      true, { before: { postgrest: s0.postgrest, gotrue: s0.auth }, after: { postgrest: quiet.postgrest, gotrue: quiet.auth } });
  }

  // 4. Auth evidence (C3, 2026-12-10; read-only). Nothing is deleted: the
  // verified rebuild at the end of the session removes this run's rows and
  // checks auth.users against a fresh seed. New rows that cannot be proven
  // to belong to this run are unexplained Auth activity (a blocker).
  alive();
  try {
    const rows = await ops.authRows();
    const c = classifyAuthRows({ runTag, u0: ids.users, a0: ids.audits, users: rows.users, audits: rows.audits, createdUsers: out.createdUsers });
    const ev4 = { newUsersOfThisRun: c.ownedUsers.length, newAuditEntriesOfThisRun: c.ownedAudit.length,
      unownedUsers: c.unownedUsers.length, unownedAudit: c.unownedAudit.length,
      reportedPreexisting: c.reportedPreexisting.length, reportedUnowned: c.reportedUnowned.length,
      cleanup: 'none (removed by the verified rebuild)' };
    detail.authEvidence = ev4;
    log('W1 tests: stack Auth rows (evidence only; removed by the verified rebuild)',
      ev4.unownedUsers === 0 && ev4.unownedAudit === 0 && ev4.reportedPreexisting === 0 && ev4.reportedUnowned === 0, ev4);
    if (c.unownedUsers.length > 0 || c.unownedAudit.length > 0) {
      block(`STACK: ${c.unownedUsers.length} new Auth user(s) and ${c.unownedAudit.length} new audit entr(ies) cannot be proven to belong to this run (unexplained Auth activity)`);
    }
    if (c.reportedPreexisting.length > 0) block('STACK: the test reported a user ID that existed before the step');
    // C1 (2026-12-09): a reported ID that is not an independently proven user
    // of this run is never accepted.
    if (c.reportedUnowned.length > 0) {
      block(`STACK: the test reported ${c.reportedUnowned.length} user ID(s) that are not proven users of this run (no new user with this run's address)`);
    }
  } catch (e) {
    if (e instanceof StepError && !isRunning()) throw e;
    detail.authEvidence = { error: safeMessage(e) };
    block(`STACK: the Auth rows could not be read for the evidence (${safeMessage(e)})`);
  }

  const ok = ev.ok && reasons.length === 0 && blockers.length === 0;
  const reason = [ev.reason, ...reasons, ...blockers].join('; ');
  return { run, ev: { ok, reason, summary: ev.summary }, detail };
}
