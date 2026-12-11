// W1 local full-stack (STACK) test helpers. Written 2026-12-09 (G2 of the
// W1 full-stack plan, revision 2); revised 2026-12-09 after the G3 review
// (G2 remediation). NOT YET RUN against a database.
//
// Used only by stack.w1db.js, which runs only as the `stack` step of the
// protected session (tools/offline-db-session/run.mjs --online --w1-tests),
// and (since 2026-12-11) by publish.w1db.js, the one step of Session 5
// (run.mjs --online --w1-publish). The guard has two rule sets: `stack`
// (the default, unchanged) and `publish` (Session 5 only: the real website
// routes, the two W1 read functions they call and the six change functions;
// no invite, no user deletion, no mail catcher). Each test file names its
// profile; nothing else differs.
//
// Network rules (all fail closed):
//   - Layer 1, guarded fetch: every HTTP request of the test (supabase-js
//     REST and Auth clients, the Express route test, the Mailpit check) goes
//     through createNetworkGuard(). It allows only http://127.0.0.1 on the
//     local Kong port (54321), the local Mailpit port (54324) and the test's
//     own Express port, and only the exact method, path, query keys, JSON
//     body keys, header names and fetch options listed in its allow-list.
//     Kong requests must carry one of the two session keys as `apikey`;
//     Mailpit and Express requests must never carry a session key. Redirects
//     are always refused. W1 change calls must carry the next request ID
//     issued by the ledger. After the first refusal the guard stays closed:
//     every later request is refused too (so a library retry can never turn
//     a refusal into a success).
//   - Layer 2: globalThis.fetch is replaced by a stub that always refuses, so
//     no code path can bypass the guard.
//   - Layer 3, socket audit (startSocketAudit): every outgoing TCP connection
//     attempt made in this process through net.Socket.prototype.connect
//     (fetch/undici, http, tls and the pg database client) is recorded with
//     its destination before any packet is sent; anything but 127.0.0.1 on
//     an allowed port is refused (the socket is destroyed, never connected).
//     Connected sockets are checked again by their actual peer address, once
//     per socket, through two entry points: the patched connect (also
//     sockets created with new net.Socket(), as the pg client does) and
//     node:diagnostics_channel 'net.client.socket' (net.connect). Refused
//     and recorded: DNS lookups of anything but the literal 127.0.0.1;
//     every DNS query and reverse lookup (dns.resolve*, reverse,
//     lookupService, in callback and promise form, module functions and
//     both Resolver classes); every UDP socket (dgram.createSocket); every
//     worker thread (worker_threads.Worker, since a worker would not share
//     these replacements). Named ESM imports of those modules see the
//     replacements (syncBuiltinESMExports).
//     NOT covered (this is not complete network isolation): child processes
//     started by this process (only the fixed P-A port-owner commands of
//     localTarget.js are used); native code or internal bindings that bypass
//     these JavaScript entry points; references to the original functions
//     taken before the audit started (for example a CommonJS
//     `const { Worker } = require(...)` or a saved dns.resolve4); sockets are
//     not linked to individual requests. The Windows firewall rules are
//     inbound only and do not limit outgoing connections, so this audit is
//     the only outgoing check.
// Any refusal or unexpected socket fails the test file and is reported to
// the session on one STACK-NETWORK line, which the session turns into a
// blocker.
//
// Keys: the session sends the local anon and service-role keys over the Node
// IPC channel after this process says it is ready (never through the
// environment, the command line, files or logs). They are local CLI default
// keys (HS256 JWTs, iss "supabase-demo"), never the shared database's. The
// message must have exactly the expected fields; anything else, a duplicate,
// a closed channel or no message within 20 s fails closed, and the channel is
// closed on every path. The process exits by itself if the session process
// disappears (watchSessionParent).
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import dgram from 'node:dgram';
import diagnosticsChannel from 'node:diagnostics_channel';
import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import workerThreads from 'node:worker_threads';
import { readPortOwners } from '../localTarget.js';

export const KONG_URL = 'http://127.0.0.1:54321';
export const MAILPIT_URL = 'http://127.0.0.1:54324';
export const KONG_PORT = 54321;
export const DB_PORT = 54322;
export const MAILPIT_PORT = 54324;
export const SEED_ADMIN_ID = '11111111-1111-4111-8111-111111111111';
export const SEED_STAFF_ID = '22222222-2222-4222-8222-222222222222';
export const INVITE_REDIRECT = 'http://127.0.0.1:3000/admin/invite';
// The six profile fields the staff route selects (backend/routes/staff.js,
// profileFields), in the cleaned form postgrest-js sends.
export const PROFILE_SELECT = 'id,full_name,role,can_manage_inquiries,is_active,created_at';
export const PROFILE_KEYS = Object.freeze(PROFILE_SELECT.split(','));
const AUTH_PROFILE_SELECT = 'id,full_name,role,can_manage_inquiries,is_active'; // requireAuth.js
const SEED_READ_SELECT = 'id,full_name,role';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sortedKeys = (o) => Object.keys(o).sort();
const sameKeys = (o, keys) => o !== null && typeof o === 'object' && !Array.isArray(o)
  && JSON.stringify(sortedKeys(o)) === JSON.stringify([...keys].sort());

// Exact argument names of the six W1 change functions, as
// backend/services/websiteContentStore.js sends them.
export const W1_RPC_KEYS = Object.freeze({
  website_save_draft: ['p_actor_id', 'p_confirm_fields', 'p_content', 'p_doc_key', 'p_expected_revision', 'p_request_id'],
  website_restore_version: ['p_actor_id', 'p_doc_key', 'p_expected_revision', 'p_request_id', 'p_source_version_id'],
  website_discard_draft: ['p_actor_id', 'p_doc_key', 'p_expected_revision', 'p_request_id'],
  website_open_preview: ['p_actor_id', 'p_doc_key', 'p_expected_revision', 'p_request_id'],
  website_publish: ['p_actor_id', 'p_doc_key', 'p_preview_token', 'p_request_id'],
  admin_set_staff_website_access: ['p_actor_id', 'p_enabled', 'p_request_id', 'p_target_staff_id'],
});
// admin_update_staff_profile, exactly as backend/routes/staff.js calls it.
const STAFF_UPDATE_KEYS = ['p_can_manage_inquiries', 'p_full_name', 'p_is_active', 'p_role', 'p_user_id'];
// Publish profile only (Session 5): the two W1 read functions the website
// routes call (websiteContentStore.js getDocument / getPublished); the stack
// profile still refuses them.
export const W1_READ_RPC_KEYS = Object.freeze({
  website_admin_get_document: ['p_actor_id', 'p_doc_key'],
  website_get_published: [],
});
// loadWebsiteAccess's own-flag read (backend/routes/websiteAdmin.js).
export const WEBSITE_ACCESS_SELECT = 'can_manage_website';
// The Contact document's fields (backend/services/websiteCms.js).
export const CONTACT_FIELDS = Object.freeze(['email', 'instagram_handle', 'location', 'phone_e164']);
export const GUARD_PROFILES = Object.freeze(['stack', 'publish']);
const PREVIEW_TOKEN = /^[A-Za-z0-9_-]{43}$/;

// ---- Keys ----

function decodeSegment(segment) {
  return JSON.parse(Buffer.from(segment.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
}

// True only for a local CLI key: an HS256 JWT with iss "supabase-demo", the
// expected role and an expiry in the future. Never returns or logs the key.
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

// ---- The session message ----

const MESSAGE_KEYS = Object.freeze(['anonKey', 'authIps', 'postgrestIps', 'serviceKey', 'type']);
export const MAX_SESSION_MESSAGE_BYTES = 16 * 1024;
const invalidMessage = (reason) => new Error(`STACK: the session message is not valid (${reason}).`);

function containerIp(ip) {
  const m = typeof ip === 'string' ? /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip) : null;
  return Boolean(m) && m.slice(1).every((o) => Number(o) <= 255) && m[1] !== '127' && m[1] !== '0';
}
const ipList = (list) => Array.isArray(list) && list.length >= 1 && list.length <= 8
  && list.every(containerIp) && new Set(list).size === list.length;

// Exact shape: the five fields, both keys local CLI keys of the right role
// and different, 1-8 distinct container IPv4 addresses per service, no
// address shared. Error messages never contain any part of the message.
export function validateSessionMessage(message) {
  if (message === null || typeof message !== 'object' || Array.isArray(message)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(message))) {
    throw invalidMessage('not a plain object');
  }
  let size;
  try { size = Buffer.byteLength(JSON.stringify(message), 'utf8'); } catch { throw invalidMessage('not serialisable'); }
  if (size > MAX_SESSION_MESSAGE_BYTES) throw invalidMessage('too large');
  if (!sameKeys(message, MESSAGE_KEYS)) throw invalidMessage('unexpected or missing fields');
  if (message.type !== 'stack-session') throw invalidMessage('wrong type');
  if (!isLocalKey(message.serviceKey, 'service_role')) throw invalidMessage('the service-role key is not a local CLI key');
  if (!isLocalKey(message.anonKey, 'anon')) throw invalidMessage('the anon key is not a local CLI key');
  if (message.serviceKey === message.anonKey) throw invalidMessage('the two keys are identical');
  if (!ipList(message.postgrestIps) || !ipList(message.authIps)) throw invalidMessage('container addresses');
  if (message.postgrestIps.some((ip) => message.authIps.includes(ip))) throw invalidMessage('a container address is shared');
  return Object.freeze({
    serviceKey: message.serviceKey,
    anonKey: message.anonKey,
    postgrestIps: Object.freeze([...message.postgrestIps]),
    authIps: Object.freeze([...message.authIps]),
  });
}

// Waits for the one session message on the IPC channel. "ready" is sent only
// after the listener is in place, so the message cannot arrive early. The
// channel is closed on every path (message, invalid message, early close,
// timeout, send failure); any message after the first counts as late and is
// never used. proc and timeoutMs are injectable for the unit tests.
export function receiveSessionMessage({ timeoutMs = 20000, proc = process } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof proc.send !== 'function' || proc.connected !== true) {
      reject(new Error('STACK: no session channel (this file runs only inside the protected session).'));
      return;
    }
    let settled = false;
    let timer = null;
    const close = () => { try { if (proc.connected) proc.disconnect(); } catch { /* already closed */ } };
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      proc.off('disconnect', onDisconnect);
      close();
      if (error) reject(error); else resolve(value);
    };
    function onMessage(message) {
      if (settled) { sessionChannel.late += 1; return; }
      let value;
      try { value = validateSessionMessage(message); } catch (e) { finish(e); return; }
      finish(null, value);
    }
    function onDisconnect() { finish(new Error('STACK: the session channel closed before the message arrived.')); }
    // Stays attached: a second message (it cannot normally arrive, the
    // channel is closed) is counted, not used.
    proc.on('message', onMessage);
    proc.once('disconnect', onDisconnect);
    timer = setTimeout(() => finish(new Error('STACK: no session message received in time.')), timeoutMs);
    try {
      proc.send({ type: 'ready' }, (e) => { if (e) finish(new Error('STACK: the ready message could not be sent.')); });
    } catch {
      finish(new Error('STACK: the ready message could not be sent.'));
    }
  });
}
// Late messages seen after the first one (the test file asserts zero).
export const sessionChannel = { late: 0 };

// Ends this process if the session process disappears (the IPC channel is
// closed early on purpose, so it cannot signal this). Checked every second;
// the timer does not keep the process alive. A reused PID can hide the
// session's end; the watchdog's own termination covers that case.
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } };
function exitOrphan() {
  process.stderr.write('STACK-ORPHAN the session process ended; this test process exits now\n');
  process.exit(70);
}
export function watchSessionParent({ ppid = process.ppid, intervalMs = 1000, isAlive = pidAlive, onGone = exitOrphan } = {}) {
  if (!Number.isInteger(ppid) || ppid <= 0) throw new Error('STACK: no session process to watch.');
  const timer = setInterval(() => {
    if (!isAlive(ppid)) { clearInterval(timer); onGone(); }
  }, intervalMs);
  timer.unref?.();
  return { stop() { clearInterval(timer); } };
}

// ---- Port owners (same rule as P-A, localTarget.js) ----

export function requireDockerOwners(ports = [KONG_PORT, MAILPIT_PORT]) {
  const results = {};
  for (const port of ports) {
    const r = readPortOwners(port);
    results[port] = { ok: r.ok, reason: r.reason, owners: r.owners.map((o) => o.name) };
    if (!r.ok) throw new Error(`STACK: port ${port} owner check failed: ${r.reason}`);
  }
  return results;
}

// ---- Request IDs ----

// Every W1 change call must carry the next ID issued here, in order, once.
export function createRequestIdLedger() {
  const pending = [];
  const used = [];
  return {
    issue() { const id = randomUUID(); pending.push(id); return id; },
    consume(id) {
      if (typeof id !== 'string' || pending.length === 0 || pending[0] !== id) return false;
      used.push(pending.shift());
      return true;
    },
    get pendingCount() { return pending.length; },
    get used() { return [...used]; },
  };
}

// ---- Layer 1: the guarded fetch ----

function queryObject(url) {
  const out = {};
  for (const [k, v] of url.searchParams) {
    if (Object.hasOwn(out, k)) return null; // repeated keys are never expected
    out[k] = v;
  }
  return out;
}

// Header names supabase-js 2.119.0 sends to Kong (observed with the real
// clients, see w1stack.test.mjs). x-retry-count: postgrest-js GET retries.
const KONG_HEADERS = new Set(['accept', 'accept-profile', 'apikey', 'authorization', 'content-profile', 'content-type',
  'prefer', 'x-client-info', 'x-retry-count', 'x-supabase-api-version']);
// The only fetch options the clients and the test pass.
const INIT_KEYS = new Set(['body', 'headers', 'method', 'signal']);

// runPrefix: the e-mail prefix of this run's STACK users
// (`w1-test-<run>-stack-`); protectedUserIds: auth user IDs that existed
// before the test (never deleted, upserted or read through the admin API);
// apiKeys: the two session keys (the only allowed `apikey` values);
// profile: 'stack' (default: the rule list of stack.w1db.js) or 'publish'
// (Session 5, publish.w1db.js).
export function createNetworkGuard({ ledger, runPrefix, protectedUserIds, apiKeys, profile = 'stack' }) {
  if (!GUARD_PROFILES.includes(profile)) throw new Error('STACK: unknown guard profile');
  if (!/^w1-test-[0-9a-z-]+-stack-$/.test(runPrefix)) throw new Error('STACK: invalid run prefix');
  if (!Array.isArray(apiKeys) || apiKeys.length !== 2 || !apiKeys.every((k) => typeof k === 'string' && k.length >= 32)
    || apiKeys[0] === apiKeys[1]) {
    throw new Error('STACK: the guard needs the two session keys');
  }
  const keys = [...apiKeys];
  const realFetch = globalThis.fetch;
  const protectedIds = new Set(protectedUserIds);
  const runEmail = (e) => typeof e === 'string' && e.startsWith(runPrefix) && /^[a-z0-9-]+@example\.test$/.test(e);
  const refusals = [];
  const requests = [];
  let expressOrigin = null;
  let closed = false;

  const noQuery = (q) => (Object.keys(q).length === 0 ? null : 'unexpected query');
  const stackRules = [
    // STACK-0: the OpenAPI document (schema-cache check).
    { origin: KONG_URL, method: 'GET', path: /^\/rest\/v1\/$/, check: ({ q, body }) => noQuery(q) ?? (body === null ? null : 'unexpected body') },
    // STACK-0 same-database read, and requireAuth's own-profile read.
    { origin: KONG_URL, method: 'GET', path: /^\/rest\/v1\/staff_profiles$/, check: ({ q, body }) => {
      if (body !== null) return 'unexpected body';
      if (!/^eq\.[0-9a-f-]{36}$/.test(q.id ?? '') || !UUID.test(q.id.slice(3))) return 'bad id filter';
      if (sameKeys(q, ['select', 'id']) && q.select === SEED_READ_SELECT) return null;
      if (sameKeys(q, ['select', 'id', 'is_active']) && q.select === AUTH_PROFILE_SELECT && q.is_active === 'eq.true') return null;
      return 'unexpected query';
    } },
    // The six W1 change functions, admin_update_staff_profile (AR-6) and the
    // unknown-function calibration call.
    { origin: KONG_URL, method: 'POST', path: /^\/rest\/v1\/rpc\/[a-z_]+$/, check: ({ url, q, body }) => {
      if (noQuery(q)) return 'unexpected query';
      const fn = url.pathname.slice('/rest/v1/rpc/'.length);
      if (Object.hasOwn(W1_RPC_KEYS, fn)) {
        if (!sameKeys(body, W1_RPC_KEYS[fn])) return `unexpected arguments for ${fn}`;
        if (!ledger.consume(body.p_request_id)) return `request ID for ${fn} is not the next issued one`;
        return null;
      }
      if (fn === 'admin_update_staff_profile') {
        if (!sameKeys(body, STAFF_UPDATE_KEYS)) return 'unexpected arguments for admin_update_staff_profile';
        if (body.p_user_id !== SEED_ADMIN_ID || body.p_full_name !== null || body.p_can_manage_inquiries !== null) return 'only the AR-6 last-admin attempts are allowed';
        if (!(body.p_role === 'staff' || body.p_is_active === false)) return 'only the AR-6 last-admin attempts are allowed';
        return null;
      }
      if (fn === 'does_not_exist') return sameKeys(body, []) ? null : 'unexpected arguments';
      return `function ${fn} is not on the allow-list`;
    } },
    // RE-8: the staff route's upsert; STACK-A1: the direct conflict-path check.
    { origin: KONG_URL, method: 'POST', path: /^\/rest\/v1\/staff_profiles$/, check: ({ q, body }) => {
      if (!sameKeys(q, ['on_conflict', 'select']) || q.on_conflict !== 'id' || q.select !== PROFILE_SELECT) return 'unexpected query';
      if (!sameKeys(body, ['can_manage_inquiries', 'full_name', 'id', 'is_active', 'role'])) return 'unexpected profile keys';
      if (!UUID.test(body.id) || protectedIds.has(body.id)) return 'profile id not created by this test';
      if (body.role !== 'staff' || body.is_active !== true) return 'only a normal staff profile is allowed';
      return null;
    } },
    // RE-8 setup: one test admin through the Auth admin API.
    { origin: KONG_URL, method: 'POST', path: /^\/auth\/v1\/admin\/users$/, check: ({ q, body }) => noQuery(q)
      ?? (sameKeys(body, ['email', 'email_confirm', 'password']) && runEmail(body.email) && body.email_confirm === true ? null : 'unexpected user') },
    // RE-8 setup: password sign-in of that admin.
    { origin: KONG_URL, method: 'POST', path: /^\/auth\/v1\/token$/, check: ({ q, body }) => {
      if (!sameKeys(q, ['grant_type']) || q.grant_type !== 'password') return 'unexpected query';
      if (!sameKeys(body, ['email', 'gotrue_meta_security', 'password']) || !runEmail(body.email)) return 'unexpected sign-in';
      return Object.keys(body.gotrue_meta_security ?? {}).every((k) => k === 'captcha_token') ? null : 'unexpected sign-in';
    } },
    // RE-8 route: requireAuth's token check.
    { origin: KONG_URL, method: 'GET', path: /^\/auth\/v1\/user$/, check: ({ q, body }) => noQuery(q) ?? (body === null ? null : 'unexpected body') },
    // RE-8 route: the invitation.
    { origin: KONG_URL, method: 'POST', path: /^\/auth\/v1\/invite$/, check: ({ q, body }) => {
      if (!sameKeys(q, ['redirect_to']) || q.redirect_to !== INVITE_REDIRECT) return 'unexpected query';
      if (!sameKeys(body, ['data', 'email']) || !runEmail(body.email) || !sameKeys(body.data, ['full_name'])) return 'unexpected invitation';
      return null;
    } },
    // RE-8 route: its own failure cleanup (removeInvitedUser: auth-js reads
    // the user, then deletes it), never for a user that existed before.
    { origin: KONG_URL, method: 'GET', path: /^\/auth\/v1\/admin\/users\/[0-9a-f-]{36}$/, check: ({ url, q, body }) => {
      const id = url.pathname.split('/').pop();
      return noQuery(q) ?? (body === null && UUID.test(id) && !protectedIds.has(id) ? null : 'user not created by this test');
    } },
    { origin: KONG_URL, method: 'DELETE', path: /^\/auth\/v1\/admin\/users\/[0-9a-f-]{36}$/, check: ({ url, q, body }) => {
      const id = url.pathname.split('/').pop();
      return noQuery(q) ?? (sameKeys(body, ['should_soft_delete']) && UUID.test(id) && !protectedIds.has(id) ? null : 'user not created by this test');
    } },
    // STACK-A1: metadata-only search of the local mail catcher (never a body).
    { origin: MAILPIT_URL, method: 'GET', path: /^\/api\/v1\/search$/, check: ({ q, body }) => {
      if (body !== null || !sameKeys(q, ['query'])) return 'unexpected query';
      return q.query.startsWith('to:') && runEmail(q.query.slice(3)) ? null : 'unexpected search';
    } },
    // RE-8: the application route itself.
    { origin: () => expressOrigin, method: 'POST', path: /^\/api\/admin\/staff$/, check: ({ q, body }) => noQuery(q)
      ?? (sameKeys(body, ['can_manage_inquiries', 'email', 'full_name', 'role']) && runEmail(body.email) && body.role === 'staff' ? null : 'unexpected staff request') },
  ];

  // Session 5 (publish.w1db.js): the real website routes, end to end. The
  // Kong requests are the ones those routes (requireAuth, loadWebsiteAccess,
  // the content store) and the test's own setup make; the Express requests
  // are the test's calls of the real routes. Rule `headers`: 'user' = a
  // bearer token, plus Content-Type application/json exactly when there is
  // a body; 'public' = only Accept: application/json (what the frontend
  // loader sends). No invite, no user read or deletion, no mail catcher.
  const revision = (v) => Number.isInteger(v) && v >= 0;
  const createdId = (id) => typeof id === 'string' && UUID.test(id) && !protectedIds.has(id);
  const contactContent = (c) => sameKeys(c, CONTACT_FIELDS) && Object.values(c).every((v) => typeof v === 'string');
  const publishRules = [
    // PUB-0: the OpenAPI document (schema-cache check).
    { origin: KONG_URL, method: 'GET', path: /^\/rest\/v1\/$/, check: ({ q, body }) => noQuery(q) ?? (body === null ? null : 'unexpected body') },
    // requireAuth's own-profile read and loadWebsiteAccess's own-flag read
    // (both with the signed-in user's token).
    { origin: KONG_URL, method: 'GET', path: /^\/rest\/v1\/staff_profiles$/, check: ({ q, body }) => {
      if (body !== null) return 'unexpected body';
      if (!/^eq\.[0-9a-f-]{36}$/.test(q.id ?? '') || !UUID.test(q.id.slice(3))) return 'bad id filter';
      if (sameKeys(q, ['select', 'id', 'is_active']) && q.select === AUTH_PROFILE_SELECT && q.is_active === 'eq.true') return null;
      if (sameKeys(q, ['select', 'id']) && q.select === WEBSITE_ACCESS_SELECT) return null;
      return 'unexpected query';
    } },
    // The six W1 change functions (each with the next issued request ID) and
    // the two read functions the routes call.
    { origin: KONG_URL, method: 'POST', path: /^\/rest\/v1\/rpc\/[a-z_]+$/, check: ({ url, q, body }) => {
      if (noQuery(q)) return 'unexpected query';
      const fn = url.pathname.slice('/rest/v1/rpc/'.length);
      if (Object.hasOwn(W1_RPC_KEYS, fn)) {
        if (!sameKeys(body, W1_RPC_KEYS[fn])) return `unexpected arguments for ${fn}`;
        if (!ledger.consume(body.p_request_id)) return `request ID for ${fn} is not the next issued one`;
        return null;
      }
      if (Object.hasOwn(W1_READ_RPC_KEYS, fn)) return sameKeys(body, W1_READ_RPC_KEYS[fn]) ? null : `unexpected arguments for ${fn}`;
      return `function ${fn} is not on the allow-list`;
    } },
    // P0: the two test users through the Auth admin API, and their sign-in.
    { origin: KONG_URL, method: 'POST', path: /^\/auth\/v1\/admin\/users$/, check: ({ q, body }) => noQuery(q)
      ?? (sameKeys(body, ['email', 'email_confirm', 'password']) && runEmail(body.email) && body.email_confirm === true ? null : 'unexpected user') },
    { origin: KONG_URL, method: 'POST', path: /^\/auth\/v1\/token$/, check: ({ q, body }) => {
      if (!sameKeys(q, ['grant_type']) || q.grant_type !== 'password') return 'unexpected query';
      if (!sameKeys(body, ['email', 'gotrue_meta_security', 'password']) || !runEmail(body.email)) return 'unexpected sign-in';
      return Object.keys(body.gotrue_meta_security ?? {}).every((k) => k === 'captcha_token') ? null : 'unexpected sign-in';
    } },
    // requireAuth's token check.
    { origin: KONG_URL, method: 'GET', path: /^\/auth\/v1\/user$/, check: ({ q, body }) => noQuery(q) ?? (body === null ? null : 'unexpected body') },
    // The public content route: the enabled app (P1, P2, P7, P9) and the
    // second app with the switch off, mounted under /disabled (P10).
    { origin: () => expressOrigin, method: 'GET', path: /^(\/disabled)?\/api\/website\/content$/, headers: 'public',
      check: ({ q, body }) => noQuery(q) ?? (body === null ? null : 'unexpected body') },
    // P0: website access for the test's own staff user, through the staff route.
    { origin: () => expressOrigin, method: 'PUT', path: /^\/api\/admin\/staff\/[0-9a-f-]{36}\/website-access$/, headers: 'user',
      check: ({ url, q, body }) => noQuery(q)
        ?? (createdId(url.pathname.split('/')[4]) && sameKeys(body, ['enabled']) && body.enabled === true ? null : 'unexpected website access change') },
    // The website admin routes, Contact only (/disabled: P10).
    { origin: () => expressOrigin, method: 'GET', path: /^(\/disabled)?\/api\/admin\/website\/documents\/contact$/, headers: 'user',
      check: ({ q, body }) => noQuery(q) ?? (body === null ? null : 'unexpected body') },
    { origin: () => expressOrigin, method: 'PUT', path: /^\/api\/admin\/website\/documents\/contact\/draft$/, headers: 'user',
      check: ({ q, body }) => noQuery(q)
        ?? (sameKeys(body, ['confirm_fields', 'content', 'expected_revision']) && revision(body.expected_revision) && contactContent(body.content)
          && Array.isArray(body.confirm_fields) && body.confirm_fields.every((f) => CONTACT_FIELDS.includes(f)) ? null : 'unexpected draft') },
    { origin: () => expressOrigin, method: 'POST', path: /^\/api\/admin\/website\/documents\/contact\/preview$/, headers: 'user',
      check: ({ q, body }) => noQuery(q) ?? (sameKeys(body, ['expected_revision']) && revision(body.expected_revision) ? null : 'unexpected preview request') },
    { origin: () => expressOrigin, method: 'POST', path: /^\/api\/admin\/website\/documents\/contact\/publish$/, headers: 'user',
      check: ({ q, body }) => noQuery(q)
        ?? (sameKeys(body, ['preview_token']) && typeof body.preview_token === 'string' && PREVIEW_TOKEN.test(body.preview_token) ? null : 'unexpected publish request') },
    { origin: () => expressOrigin, method: 'POST', path: /^\/api\/admin\/website\/documents\/contact\/restore$/, headers: 'user',
      check: ({ q, body }) => noQuery(q)
        ?? (sameKeys(body, ['expected_revision', 'version_id']) && revision(body.expected_revision) && typeof body.version_id === 'string'
          && UUID.test(body.version_id) ? null : 'unexpected restore request') },
  ];
  const rules = profile === 'publish' ? publishRules : stackRules;

  // Header rules per destination. Kong: known names only, apikey = one of
  // the session keys, a bearer token, schema "public". Mailpit and Express:
  // never a session key in any header; Mailpit gets no headers at all.
  // Express rules of the publish profile name their own policy (see above);
  // without one, the stack profile's rule applies (bearer + JSON).
  function headerProblem(origin, headers, policy, body) {
    const names = [...headers.keys()];
    if (origin === KONG_URL) {
      if (!names.every((n) => KONG_HEADERS.has(n))) return 'unexpected header';
      if (!keys.includes(headers.get('apikey'))) return 'apikey is not one of the session keys';
      if (!/^Bearer [A-Za-z0-9._-]+$/.test(headers.get('authorization') ?? '')) return 'no bearer token';
      for (const n of ['accept-profile', 'content-profile']) {
        if (headers.has(n) && headers.get(n) !== 'public') return `unexpected ${n}`;
      }
      return null;
    }
    if (names.some((n) => keys.some((k) => headers.get(n).includes(k)))) return 'a session key in a header';
    if (origin === MAILPIT_URL) return names.length === 0 ? null : 'unexpected header';
    const bearer = /^Bearer [A-Za-z0-9._-]+$/.test(headers.get('authorization') ?? '');
    if (policy === 'public') return names.length === 1 && headers.get('accept') === 'application/json' ? null : 'unexpected header';
    if (policy === 'user') {
      const json = body === null ? !headers.has('content-type') : headers.get('content-type') === 'application/json';
      return bearer && json && names.every((n) => n === 'authorization' || n === 'content-type') ? null : 'unexpected header';
    }
    const ok = names.every((n) => n === 'authorization' || n === 'content-type')
      && headers.get('content-type') === 'application/json' && bearer;
    return ok ? null : 'unexpected header';
  }

  function refuse(reason, where) {
    closed = true;
    refusals.push({ reason, ...where });
    const error = new Error(`STACK guard refused a request: ${reason}`);
    error.code = 'GUARD_REFUSED';
    throw error;
  }

  async function guardedFetch(input, init = {}) {
    if (closed) refuse('an earlier request was refused (the guard stays closed)', {});
    if (typeof input !== 'string' && !(input instanceof URL)) refuse('only URL strings are used', {});
    if (init === null || typeof init !== 'object' || !Object.keys(init).every((k) => INIT_KEYS.has(k))) {
      refuse('unexpected fetch options', {});
    }
    let url;
    try { url = new URL(String(input)); } catch { refuse('invalid URL', {}); }
    const method = String(init.method ?? 'GET').toUpperCase();
    const where = { method, origin: url.origin, path: url.pathname };
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password || url.hash) {
      refuse('destination is not the fixed local origin', where);
    }
    let headers;
    try { headers = new Headers(init.headers ?? {}); } catch { refuse('unreadable headers', where); }
    let body = null;
    if (init.body !== undefined && init.body !== null) {
      if (typeof init.body !== 'string') refuse('body is not a JSON string', where);
      try { body = JSON.parse(init.body); } catch { refuse('body is not JSON', where); }
    }
    const q = queryObject(url);
    if (q === null) refuse('repeated query keys', where);
    const rule = rules.find((r) => (typeof r.origin === 'function' ? r.origin() : r.origin) === url.origin
      && r.method === method && r.path.test(url.pathname));
    if (!rule) refuse('no allow-list entry', where);
    const problem = rule.check({ url, q, body })
      ?? headerProblem(rule.origin === KONG_URL || rule.origin === MAILPIT_URL ? rule.origin : 'express', headers, rule.headers, body);
    if (problem) refuse(problem, where);
    requests.push(where);
    const signals = [AbortSignal.timeout(15000)];
    if (init.signal) signals.push(init.signal);
    const response = await realFetch(url.href, {
      method, headers, body: init.body ?? undefined, redirect: 'error', signal: AbortSignal.any(signals),
    });
    if (response.status >= 300 && response.status < 400) refuse('redirect answer', where);
    return response;
  }

  return {
    fetch: guardedFetch,
    allowExpress(port) {
      if (!Number.isInteger(port) || port <= 0 || port > 65535 || expressOrigin) throw new Error('STACK: invalid Express port');
      expressOrigin = `http://127.0.0.1:${port}`;
    },
    // Layer 2: no other fetch exists in this process.
    stubGlobalFetch() {
      globalThis.fetch = async () => {
        closed = true;
        refusals.push({ reason: 'global fetch used (not the guard)' });
        const error = new Error('STACK guard refused a request: global fetch is disabled');
        error.code = 'GUARD_REFUSED';
        throw error;
      };
    },
    get closed() { return closed; },
    get refusals() { return [...refusals]; },
    get requests() { return [...requests]; },
  };
}

// ---- Layer 3: socket audit ----

// Destination of a net.Socket#connect call: (options[, cb]), the internal
// normalized form ([options, cb]), (port[, host][, cb]) or (path[, cb]).
// A missing host means "localhost", which needs a DNS lookup: refused.
export function connectDestination(args) {
  const a = Array.isArray(args[0]) ? args[0] : args;
  const first = a[0];
  if (first !== null && typeof first === 'object') {
    if (typeof first.path === 'string') return { address: `pipe:${first.path}`, port: null };
    return { address: typeof first.host === 'string' ? first.host : 'localhost', port: Number(first.port) };
  }
  if (typeof first === 'number' || (typeof first === 'string' && /^\d+$/.test(first))) {
    return { address: typeof a[1] === 'string' ? a[1] : 'localhost', port: Number(first) };
  }
  if (typeof first === 'string') return { address: `pipe:${first}`, port: null };
  return { address: 'unknown', port: null };
}

const auditError = (what) => Object.assign(new Error(`STACK socket audit refused ${what}`), { code: 'GUARD_REFUSED' });

// DNS functions that query a resolver directly (c-ares, its own UDP/TCP, not
// through dgram or net) or do a reverse lookup: all refused (C3, 2026-12-09).
// lookup is handled separately (the literal 127.0.0.1 is allowed).
const DNS_QUERY = /^(resolve[A-Za-z0-9]*|reverse|lookupService)$/;

// allowedPorts: () => Set of ports allowed on 127.0.0.1. Returns the
// records and stop() (restores everything it replaced).
export function startSocketAudit(allowedPorts) {
  const attempts = []; // every TCP connection attempt, before any packet
  const connected = []; // every connected client socket, by its real peer
  const lookups = []; // refused DNS lookups and queries (host names)
  const udp = []; // refused UDP sockets
  const workers = []; // refused worker threads
  const unexpected = [];
  const allowed = (address, port) => address === '127.0.0.1' && allowedPorts().has(port);
  const restore = [];
  const replace = (obj, key, value) => {
    restore.push({ obj, key, own: Object.hasOwn(obj, key), value: obj[key] });
    obj[key] = value;
  };

  // Peer check of every connected client socket, recorded once per socket.
  // Two independent entry points: the patched connect below (covers sockets
  // created with new net.Socket() and connected directly, as the pg client
  // does) and node:diagnostics_channel 'net.client.socket' (net.connect).
  const watched = new WeakSet();
  const watchPeer = (socket) => {
    if (!socket || watched.has(socket)) return;
    watched.add(socket);
    socket.once('connect', () => {
      const entry = { address: socket.remoteAddress ?? 'unknown', port: socket.remotePort ?? null };
      connected.push(entry);
      if (!allowed(entry.address, entry.port)) unexpected.push({ kind: 'peer', ...entry });
    });
  };

  const originalConnect = net.Socket.prototype.connect;
  replace(net.Socket.prototype, 'connect', function auditedConnect(...args) {
    const dest = connectDestination(args);
    attempts.push(dest);
    if (!allowed(dest.address, dest.port)) {
      unexpected.push({ kind: 'connect', ...dest });
      const socket = this;
      process.nextTick(() => socket.destroy(auditError('a connection')));
      return this;
    }
    watchPeer(this);
    return originalConnect.apply(this, args);
  });

  const onSocket = ({ socket }) => watchPeer(socket);
  diagnosticsChannel.subscribe('net.client.socket', onSocket);

  const refuseDns = (name) => {
    lookups.push(String(name));
    unexpected.push({ kind: 'dns', address: String(name), port: null });
  };
  const originalLookup = dns.lookup;
  replace(dns, 'lookup', function auditedLookup(hostname, ...rest) {
    if (hostname === '127.0.0.1') return originalLookup.call(this, hostname, ...rest);
    refuseDns(hostname);
    const cb = rest.find((x) => typeof x === 'function');
    if (cb) process.nextTick(() => cb(auditError('a DNS lookup')));
    return {};
  });
  const originalPromiseLookup = dns.promises.lookup;
  replace(dns.promises, 'lookup', async function auditedPromiseLookup(hostname, ...rest) {
    if (hostname === '127.0.0.1') return originalPromiseLookup.call(this, hostname, ...rest);
    refuseDns(hostname);
    throw auditError('a DNS lookup');
  });
  // dns.resolve*, reverse, lookupService (callback and promise forms, module
  // functions and both Resolver classes, including methods inherited from
  // their base class): always refused.
  const callbackQuery = function auditedQuery(name, ...rest) {
    refuseDns(name);
    const cb = rest.find((x) => typeof x === 'function');
    if (cb) process.nextTick(() => cb(auditError('a DNS query')));
    return {};
  };
  const promiseQuery = async function auditedPromiseQuery(name) {
    refuseDns(name);
    throw auditError('a DNS query');
  };
  const methodNames = (proto) => {
    const out = new Set();
    for (let p = proto; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
      for (const k of Object.getOwnPropertyNames(p)) if (DNS_QUERY.test(k)) out.add(k);
    }
    return [...out];
  };
  for (const k of Object.keys(dns)) if (DNS_QUERY.test(k) && typeof dns[k] === 'function') replace(dns, k, callbackQuery);
  for (const k of Object.keys(dns.promises)) if (DNS_QUERY.test(k) && typeof dns.promises[k] === 'function') replace(dns.promises, k, promiseQuery);
  for (const k of methodNames(dns.Resolver.prototype)) replace(dns.Resolver.prototype, k, callbackQuery);
  for (const k of methodNames(dns.promises.Resolver.prototype)) replace(dns.promises.Resolver.prototype, k, promiseQuery);

  replace(dgram, 'createSocket', function auditedCreateSocket() {
    udp.push('udp');
    unexpected.push({ kind: 'udp', address: 'unknown', port: null });
    throw auditError('a UDP socket');
  });
  // Worker threads do not share these replacements: refused.
  replace(workerThreads, 'Worker', function RefusedWorker() {
    workers.push('worker');
    unexpected.push({ kind: 'worker', address: 'unknown', port: null });
    throw auditError('a worker thread');
  });
  // Named ESM imports of node:dns, node:dns/promises, node:dgram and
  // node:worker_threads see the replacements too.
  syncBuiltinESMExports();

  return {
    get attempts() { return [...attempts]; },
    get seen() { return [...connected]; },
    get lookups() { return [...lookups]; },
    get udp() { return [...udp]; },
    get workers() { return [...workers]; },
    get unexpected() { return [...unexpected]; },
    stop() {
      for (const r of restore.reverse()) {
        if (r.own) r.obj[r.key] = r.value;
        else delete r.obj[r.key];
      }
      restore.length = 0;
      syncBuiltinESMExports();
      diagnosticsChannel.unsubscribe('net.client.socket', onSocket);
    },
  };
}

// ---- The test's own Express server ----

// A random port in 20000-49151: below the Windows dynamic port range
// (49152-65535, where port 0 would pick from) and so never in the guarded
// range 54321-54327, where any listener not owned by Docker trips the
// session's watchdog. Only EADDRINUSE / EACCES are retried (at most
// `attempts` ports); anything else fails.
export const EXPRESS_PORT_MIN = 20000;
export const EXPRESS_PORT_MAX = 49151;
export const GUARDED_PORT_MIN = 54321;
export const GUARDED_PORT_MAX = 54327;
export async function listenOnTestPort(app, { attempts = 20, random = Math.random } = {}) {
  let last = null;
  for (let i = 0; i < attempts; i += 1) {
    const port = EXPRESS_PORT_MIN + Math.floor(random() * (EXPRESS_PORT_MAX - EXPRESS_PORT_MIN + 1));
    if (port < EXPRESS_PORT_MIN || port > EXPRESS_PORT_MAX || (port >= GUARDED_PORT_MIN && port <= GUARDED_PORT_MAX)) {
      throw new Error('STACK: the test port is outside its allowed range');
    }
    try {
      return await new Promise((resolve, reject) => {
        const s = app.listen(port, '127.0.0.1', () => { s.off('error', reject); resolve(s); });
        s.once('error', reject);
      });
    } catch (e) {
      last = e;
      if (e?.code !== 'EADDRINUSE' && e?.code !== 'EACCES') throw e;
    }
  }
  throw Object.assign(new Error(`STACK: no free test port after ${attempts} attempts`), { code: last?.code ?? 'NO_PORT' });
}

// ---- Clients ----

const AUTH_OPTIONS = Object.freeze({ persistSession: false, autoRefreshToken: false, detectSessionInUrl: false });

// The test's own clients: no automatic retries (fail fast).
export function testClient(key, guard) {
  return createClient(KONG_URL, key, { auth: { ...AUTH_OPTIONS }, global: { fetch: guard.fetch }, db: { retry: false } });
}

// The route's clients: the production options of backend/config/supabase.js
// and backend/config/supabaseAdmin.js (not imported: they load backend/.env),
// plus the guarded fetch. postgrest-js retries their GET requests; a refused
// request stays refused (the guard is closed after the first refusal).
export function routeClient(key, guard) {
  return createClient(KONG_URL, key, { auth: { ...AUTH_OPTIONS }, global: { fetch: guard.fetch } });
}
export function routeAuthenticatedClient(anonKey, accessToken, guard) {
  return createClient(KONG_URL, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` }, fetch: guard.fetch },
    auth: { ...AUTH_OPTIONS },
  });
}

// Reduces a client error to what the tests compare (never headers or keys).
export const errorCode = (error) => (error && typeof error.code === 'string' ? error.code : null);

// Machine-readable lines for the session (no secrets).
export function reportCreatedUser(id) {
  if (UUID.test(id)) process.stdout.write(`STACK-CREATED-USER ${id}\n`);
}
export function reportNetwork(guard, audit, ledger) {
  process.stdout.write(`STACK-NETWORK refused=${guard.refusals.length} unexpected=${audit.unexpected.length} `
    + `requests=${guard.requests.length} sockets=${audit.seen.length} connects=${audit.attempts.length} `
    + `dns=${audit.lookups.length} udp=${audit.udp.length} late=${sessionChannel.late} pendingRequestIds=${ledger.pendingCount}\n`);
}
