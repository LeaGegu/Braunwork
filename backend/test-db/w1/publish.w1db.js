// W1 Session 5: one end-to-end publish through the real HTTP routes (D-2).
// Written 2026-12-11 from the design in backend/test-db/w1/README.md
// ("Session 5"). NOT YET RUN against a database.
//
// Runs only as the one `stack` step of the protected session
// (tools/offline-db-session/run.mjs --online --w1-publish, plan
// W1_PUBLISH_PLAN in w1tests.mjs): the session hands the local keys over IPC
// (w1stack.mjs), scans and redacts this file's output, checks that PostgREST
// and GoTrue are quiet afterwards and records this run's Auth rows as
// evidence (the verified rebuild removes them). This file never deletes
// anything.
//
// Path under test: a real local GoTrue session -> requireAuth ->
// loadWebsiteAccess -> the /api/admin/website router (switch on) ->
// websiteContentStore -> PostgREST -> the W1 functions; then the public
// GET /api/website/content and the frontend's own loader
// (src/data/siteContent.js), which the Contact section and the Footer use.
// The routers are mounted as backend/server.js mounts them.
//
// Tests, in order (the session matches the titles, w1stack.mjs
// PUBLISH_TESTS). A test whose prerequisite did not pass is skipped; the
// session reports a skip as "skipped", never as passed. No change is ever
// retried. Preview tokens and access tokens stay in memory: they are never
// printed, and assertions compare single fields, never a whole response that
// contains one.
//   PUB-0  preflight: port owner, PostgREST schema cache, same database
//   P0     admin A and staff S (local GoTrue), the real routers; S gets
//          website access through the real staff route
//   P1     public content = the published seed (snapshot kept)
//   P2     S saves a changed field; the public content is unchanged
//   P3     S cannot open a preview (admin only); nothing changes
//   P4     A confirms the unconfirmed fields
//   P5     A opens a preview
//   P6     A publishes with that preview
//   P7     the public content and the frontend loader show the change
//   P8     the same preview again: 410 (BW410); nothing changes
//   P9     A restores the seed version, previews and publishes it: the public
//          content equals the P1 snapshot again
//   P10    the routers with the switch off: public data null, admin 503
//   P11    evidence (statuses, request IDs, counts, events) and final checks
//
// Every HTTP request goes through the guarded fetch in stackHelpers.js
// (profile 'publish'); anything else is refused and fails this file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import { createStaffRouter } from '../../routes/staff.js';
import { createWebsiteAdminRouter } from '../../routes/websiteAdmin.js';
import { createWebsitePublicRouter } from '../../routes/websitePublic.js';
import { createWebsiteContentStore } from '../../services/websiteContentStore.js';
import { builtInSiteContent, footerLocationLine, loadSiteContent, normalizeSiteContent } from '../../../src/data/siteContent.js';
import { admin, consistencyScan, countRows, documentState, eventsForRequest, requireW1, RUN_TAG, staffRow } from './helpers.js';
import {
  DB_PORT, EXPRESS_PORT_MAX, EXPRESS_PORT_MIN, INVITE_REDIRECT, KONG_PORT, KONG_URL, W1_READ_RPC_KEYS, W1_RPC_KEYS,
  createNetworkGuard, createRequestIdLedger, errorCode, listenOnTestPort, receiveSessionMessage, reportCreatedUser,
  reportNetwork, requireDockerOwners, routeAuthenticatedClient, routeClient, sessionChannel, startSocketAudit, testClient,
  watchSessionParent,
} from './stackHelpers.js';

const TEST_TIMEOUT = 120000;
const PREVIEW_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const UUID_IN_PATH = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
// GET /api/admin/website/documents/:docKey (websiteCreatorLabels.js).
const DETAIL_KEYS = Object.freeze(['doc_key', 'draft_content', 'draft_differs', 'draft_revision', 'draft_version_id',
  'published_content', 'published_generation', 'published_version_id', 'unconfirmed_fields']);
// REG-6: the owner role each W1 change function runs as (as in stack.w1db.js).
const OWNER_ROLE = Object.freeze({
  website_save_draft: 'braunwork_website_editor',
  website_discard_draft: 'braunwork_website_editor',
  website_restore_version: 'braunwork_website_editor',
  website_open_preview: 'braunwork_website_publisher',
  website_publish: 'braunwork_website_publisher',
  admin_set_staff_website_access: 'braunwork_website_access_admin',
});

let db;
let session;
let ledger;
let guard;
let audit;
let service;
let server = null;
let expressPort = null;
let origin = null;
const passed = new Set();
const routeErrors = [];
// Values handed from one test to the next (tokens included: never printed).
const shared = {};
// P11's evidence: statuses, change calls (request IDs), row counts, events.
const evidence = { statuses: [], calls: [], counts: {} };

const actions = (events) => events.map((e) => e.action).sort();
const plain = (value) => JSON.parse(JSON.stringify(value));
function assertNetworkClean(label) {
  assert.deepEqual(guard.refusals, [], `${label}: no request was refused`);
  assert.deepEqual(audit.unexpected, [], `${label}: no socket to an unexpected destination`);
}
function prerequisites(t, ...names) {
  const missing = names.filter((n) => !passed.has(n));
  if (missing.length) t.skip(`needs ${missing.join(', ')}, which did not pass`);
  return missing.length === 0;
}

// One request to the test's Express app (the real routers). Records method,
// path (IDs masked), status and the request IDs the route's store used.
async function callRoute(step, method, routePath, { token = null, body, accept = false } = {}) {
  const headers = {};
  if (token !== null) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (accept) headers.Accept = 'application/json';
  const init = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  const issued = ledger.used.length;
  const res = await guard.fetch(`${origin}${routePath}`, init);
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  const requestIds = ledger.used.slice(issued);
  evidence.statuses.push({ step, method, path: routePath.replace(UUID_IN_PATH, ':id'), status: res.status, requestIds });
  return { status: res.status, cacheControl: res.headers.get('cache-control'), body: json, requestIds };
}
const publicContent = (step, prefix = '') => callRoute(step, 'GET', `${prefix}/api/website/content`, { accept: true });
// The frontend loader, fetching from the test's app (prefix '/disabled': P10).
const loadThroughGuard = (prefix = '') => loadSiteContent({ fetchImpl: (p, init) => guard.fetch(`${origin}${prefix}${p}`, init) });

// The published content read from the tables directly (as postgres).
async function publishedFromTables() {
  const { rows } = await db.query(`
    SELECT d.doc_key, v.content
      FROM braunwork_private.website_documents AS d
      JOIN braunwork_private.website_document_versions AS v ON v.doc_key = d.doc_key AND v.id = d.published_version_id
     ORDER BY d.doc_key`);
  return Object.fromEntries(rows.map((r) => [r.doc_key, r.content]));
}
async function registryRows(requestId) {
  const { rows } = await db.query(`
    SELECT function_name, actor_id::text AS actor_id, db_session_user::text AS db_session_user,
           db_current_user::text AS db_current_user, db_role_setting
      FROM braunwork_private.website_requests WHERE request_id = $1`, [requestId]);
  return rows;
}
const revokedBy = async (requestId) => (await db.query(
  'SELECT count(*)::int AS n FROM braunwork_private.website_preview_grants WHERE revoked_request_id = $1', [requestId])).rows[0].n;

// A change call through a route: exactly one request ID, registered once
// through the PostgREST path (authenticator -> service_role) as the
// function's owner role (W-T1-a's check, here end to end).
async function registeredCall(step, fn, actorId, requestIds) {
  assert.equal(requestIds.length, 1, `${step}: exactly one ${fn} call`);
  const [requestId] = requestIds;
  evidence.calls.push({ step, fn, requestId, registered: true });
  assert.deepEqual(await registryRows(requestId), [{
    function_name: fn, actor_id: actorId, db_session_user: 'authenticator', db_current_user: OWNER_ROLE[fn], db_role_setting: 'service_role',
  }], `${step}: one registry row for ${fn}, through PostgREST as ${OWNER_ROLE[fn]}`);
  return requestId;
}

before(async () => {
  watchSessionParent(); // exits if the session process disappears
  // The audit starts first, so the database connection is audited too.
  audit = startSocketAudit(() => new Set([KONG_PORT, DB_PORT, ...(expressPort ? [expressPort] : [])]));
  session = await receiveSessionMessage();
  db = await admin(); // P-A (54322 owned by Docker) and P-B (local seeded database)
  await requireW1(db);
  const { rows } = await db.query('SELECT id::text AS id FROM auth.users');
  ledger = createRequestIdLedger();
  guard = createNetworkGuard({ ledger, runPrefix: `${RUN_TAG}-stack-`, protectedUserIds: rows.map((r) => r.id),
    apiKeys: [session.serviceKey, session.anonKey], profile: 'publish' });
  guard.stubGlobalFetch();
  service = testClient(session.serviceKey, guard);
});

after(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => { server.close(() => resolve()); });
  }
  if (db) await db.end().catch(() => {});
  if (guard && audit && ledger) reportNetwork(guard, audit, ledger);
  audit?.stop();
  assert.deepEqual(guard?.refusals ?? [], [], 'no request was refused');
  assert.deepEqual(audit?.unexpected ?? [], [], 'no socket to an unexpected destination');
  assert.equal(sessionChannel.late, 0, 'no message after the session message');
});

test('PUB-0: Docker owns the API port, PostgREST lists the W1 functions the routes call and reads the same database', { timeout: TEST_TIMEOUT }, async (t) => {
  t.diagnostic(`port owners: ${JSON.stringify(requireDockerOwners([KONG_PORT]))}`);

  // Schema cache: W1 was applied after PostgREST started.
  const res = await guard.fetch(`${KONG_URL}/rest/v1/`, {
    method: 'GET', headers: { apikey: session.serviceKey, Authorization: `Bearer ${session.serviceKey}` },
  });
  assert.equal(res.status, 200, 'PostgREST OpenAPI document');
  const paths = Object.keys((await res.json()).paths ?? {});
  for (const p of [...Object.keys(W1_RPC_KEYS), ...Object.keys(W1_READ_RPC_KEYS)].map((f) => `/rpc/${f}`).concat('/staff_profiles')) {
    assert.ok(paths.includes(p), `PostgREST schema cache lists ${p} (a stale cache needs a separately approved reload)`);
  }

  // Same database: the public read function through PostgREST returns what
  // the verified admin connection reads from the tables.
  const { data, error } = await service.rpc('website_get_published', {});
  assert.equal(errorCode(error), null, 'website_get_published through PostgREST');
  assert.deepEqual(data, await publishedFromTables(), 'PostgREST reads the database this test verified (P-A, P-B)');

  // PostgREST is identified by its container address.
  const { rows } = await db.query(`
    SELECT DISTINCT usename::text AS usename FROM pg_stat_activity WHERE host(client_addr) = ANY($1::text[])`, [session.postgrestIps]);
  assert.ok(rows.some((r) => r.usename === 'authenticator'), 'a PostgREST connection (authenticator) is visible from its container address');
  assertNetworkClean('PUB-0');
  passed.add('PUB-0');
});

test('P0: admin A and staff S sign in through local GoTrue; the real routers are mounted; S gets website access through the real staff route', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!prerequisites(t, 'PUB-0')) return;
  const tag = randomUUID().slice(0, 8);
  const users = {};
  for (const [key, role, name] of [['a', 'admin', 'W1 Publish Admin'], ['s', 'staff', 'W1 Publish Staff']]) {
    const email = `${RUN_TAG}-stack-pub-${key}-${tag}@example.test`;
    const password = randomBytes(24).toString('base64url'); // memory only
    const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(errorCode(created.error), null, `create user ${key.toUpperCase()}`);
    const id = created.data.user.id;
    reportCreatedUser(id);
    await db.query(`INSERT INTO public.staff_profiles (id, full_name, role, can_manage_inquiries, is_active)
                    VALUES ($1, $2, $3, false, true)`, [id, name, role]);
    const signIn = await testClient(session.anonKey, guard).auth.signInWithPassword({ email, password });
    assert.equal(errorCode(signIn.error), null, `sign in ${key.toUpperCase()}`);
    users[key] = { id, token: signIn.data.session.access_token };
  }
  shared.A = users.a;
  shared.S = users.s;

  // The application, wired as backend/server.js wires it with
  // WEBSITE_CMS_ENABLED=true (app.locals, the staff, public and admin
  // routers), plus the same two website routers with the switch off under
  // /disabled (P10). The store gets its request IDs from the ledger, so the
  // guard can require each change call to carry the next issued one.
  const routeService = routeClient(session.serviceKey, guard);
  const store = createWebsiteContentStore(routeService, { createRequestId: () => ledger.issue() });
  const logger = { error: (message, detail) => routeErrors.push({ message, code: detail?.code ?? null }), warn: () => {}, info: () => {}, log: () => {} };
  const app = express();
  app.locals.supabase = routeClient(session.anonKey, guard);
  app.locals.createSupabaseClient = () => routeClient(session.anonKey, guard);
  app.locals.createAuthenticatedSupabaseClient = (token) => routeAuthenticatedClient(session.anonKey, token, guard);
  app.use('/api/admin/staff', createStaffRouter({
    supabaseAdmin: routeService, inviteRedirectTo: INVITE_REDIRECT, logger, websiteCmsEnabled: true, websiteStore: store,
  }));
  app.use('/api/website', createWebsitePublicRouter({ enabled: true, store, logger }));
  app.use('/api/admin/website', createWebsiteAdminRouter({ enabled: true, store, logger }));
  app.use('/disabled/api/website', createWebsitePublicRouter({ enabled: false, logger }));
  app.use('/disabled/api/admin/website', createWebsiteAdminRouter({ enabled: false, logger }));
  // Never port 0: the system could pick a port in the guarded 54321-54327
  // range, which the session's watchdog treats as a foreign listener.
  server = await listenOnTestPort(app);
  assert.equal(server.address().address, '127.0.0.1');
  expressPort = server.address().port;
  assert.ok(expressPort >= EXPRESS_PORT_MIN && expressPort <= EXPRESS_PORT_MAX, 'the test port is outside the guarded range');
  guard.allowExpress(expressPort);
  origin = `http://127.0.0.1:${expressPort}`;

  // Website access for S, granted by A through the real staff route.
  const r = await callRoute('P0', 'PUT', `/api/admin/staff/${shared.S.id}/website-access`, { token: shared.A.token, body: { enabled: true } });
  assert.equal(r.status, 200, 'website access route status');
  assert.deepEqual(r.body, { success: true, data: { staff_id: shared.S.id, can_manage_website: true } });
  const grantId = await registeredCall('P0', 'admin_set_staff_website_access', shared.A.id, r.requestIds);
  const flagged = await staffRow(db, shared.S.id);
  assert.deepEqual([flagged.can_manage_website, flagged.website_access_changed_by, flagged.website_access_request_id],
    [true, shared.A.id, grantId]);
  assert.deepEqual(actions(await eventsForRequest(db, grantId)), ['access_granted']);
  assert.deepEqual(routeErrors, [], 'the routes logged no failure');
  assertNetworkClean('P0');
  passed.add('P0');
});

test('P1: the public content is the published seed, which equals the built-in content of the site (snapshot kept)', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!prerequisites(t, 'P0')) return;
  evidence.counts.before = await countRows(db);
  const r = await publicContent('P1');
  assert.equal(r.status, 200);
  assert.equal(r.cacheControl, 'public, max-age=60');
  assert.equal(r.body?.success, true);
  assert.deepEqual(r.body.data, await publishedFromTables(), 'the published content of the database');
  assert.deepEqual(r.body.data, plain(builtInSiteContent), 'the seed equals the built-in content the site falls back to');
  shared.snapshot = r.body.data;
  assertNetworkClean('P1');
  passed.add('P1');
});

test('P2: staff S reads the Contact document and saves a changed field through the real route; the public content is unchanged', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!prerequisites(t, 'P1')) return;
  const doc = await callRoute('P2', 'GET', '/api/admin/website/documents/contact', { token: shared.S.token });
  assert.equal(doc.status, 200, 'document read');
  assert.equal(doc.cacheControl, 'no-store');
  assert.equal(doc.body?.success, true);
  const d = doc.body.data;
  assert.deepEqual(Object.keys(d).sort(), [...DETAIL_KEYS]);
  assert.equal(doc.requestIds.length, 0, 'a read issues no request ID');
  assert.equal(d.draft_differs, false, 'before the change the draft is the published version');
  assert.deepEqual([d.draft_content, d.published_content], [shared.snapshot.contact, shared.snapshot.contact]);
  shared.seedVersionId = d.published_version_id;

  const content = { ...d.draft_content, location: `W1 publish test ${randomUUID().slice(0, 6)}, Cavite, Philippines` };
  const saved = await callRoute('P2', 'PUT', '/api/admin/website/documents/contact/draft', {
    token: shared.S.token, body: { expected_revision: d.draft_revision, content, confirm_fields: [] },
  });
  assert.equal(saved.status, 200, 'draft save');
  const requestId = await registeredCall('P2', 'website_save_draft', shared.S.id, saved.requestIds);
  const s = saved.body.data;
  assert.deepEqual([s.doc_key, s.draft_revision], ['contact', d.draft_revision + 1]);
  assert.deepEqual(s.unconfirmed_fields, [...new Set([...d.unconfirmed_fields, 'location'])].sort(), 'the changed field joins the unconfirmed fields');
  const state = await documentState(db, 'contact');
  assert.deepEqual([state.draft_version_id, state.draft_revision, state.draft_updated_by, state.draft_request_id],
    [s.version_id, d.draft_revision + 1, shared.S.id, requestId]);
  assert.deepEqual(actions(await eventsForRequest(db, requestId)), ['draft_saved', 'version_created']);

  const pub = await publicContent('P2');
  assert.equal(pub.status, 200);
  assert.deepEqual(pub.body?.data, shared.snapshot, 'a saved draft does not change the public content');
  shared.changed = content;
  shared.saved = s;
  assert.deepEqual(routeErrors, [], 'the routes logged no failure');
  assertNetworkClean('P2');
  passed.add('P2');
});

test('P3: staff S cannot open a preview (admin only); nothing changes', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!prerequisites(t, 'P2')) return;
  const countsBefore = await countRows(db);
  const stateBefore = await documentState(db, 'contact');
  const r = await callRoute('P3', 'POST', '/api/admin/website/documents/contact/preview', {
    token: shared.S.token, body: { expected_revision: shared.saved.draft_revision },
  });
  assert.equal(r.status, 403);
  assert.deepEqual(r.body, { success: false, message: 'Admin access is required.' });
  assert.equal(r.requestIds.length, 0, 'the route refused before any change call');
  assert.deepEqual(await countRows(db), countsBefore, 'no registry row, version, grant or event');
  assert.deepEqual(await documentState(db, 'contact'), stateBefore, 'the document is unchanged');
  assertNetworkClean('P3');
  passed.add('P3');
});

test('P4: admin A confirms the unconfirmed fields through the real route; none remain', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!prerequisites(t, 'P3')) return;
  const confirm = [...shared.saved.unconfirmed_fields];
  const r = await callRoute('P4', 'PUT', '/api/admin/website/documents/contact/draft', {
    token: shared.A.token, body: { expected_revision: shared.saved.draft_revision, content: shared.changed, confirm_fields: confirm },
  });
  assert.equal(r.status, 200, 'confirming save');
  const requestId = await registeredCall('P4', 'website_save_draft', shared.A.id, r.requestIds);
  const c = r.body.data;
  assert.deepEqual([c.doc_key, c.draft_revision, c.unconfirmed_fields], ['contact', shared.saved.draft_revision + 1, []]);
  const { rows } = await db.query(`
    SELECT content, unconfirmed_fields, confirmed_fields, changed_fields
      FROM braunwork_private.website_document_versions WHERE id = $1`, [c.version_id]);
  assert.deepEqual(rows, [{ content: shared.changed, unconfirmed_fields: [], confirmed_fields: [...confirm].sort(), changed_fields: [] }]);
  assert.deepEqual(actions(await eventsForRequest(db, requestId)), ['draft_saved', 'version_created']);
  shared.confirmed = c;
  assert.deepEqual(routeErrors, [], 'the routes logged no failure');
  assertNetworkClean('P4');
  passed.add('P4');
});

test('P5: admin A opens a preview of the draft through the real route (token kept in memory, never printed)', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!prerequisites(t, 'P4')) return;
  const r = await callRoute('P5', 'POST', '/api/admin/website/documents/contact/preview', {
    token: shared.A.token, body: { expected_revision: shared.confirmed.draft_revision },
  });
  assert.equal(r.status, 200, 'preview');
  const requestId = await registeredCall('P5', 'website_open_preview', shared.A.id, r.requestIds);
  const p = r.body?.data ?? {};
  assert.deepEqual(Object.keys(p).sort(), ['doc_key', 'draft_revision', 'expires_at', 'preview_token', 'version_id']);
  assert.ok(typeof p.preview_token === 'string' && PREVIEW_TOKEN.test(p.preview_token), 'a 43-character preview token');
  assert.deepEqual([p.doc_key, p.version_id, p.draft_revision], ['contact', shared.confirmed.version_id, shared.confirmed.draft_revision]);
  // GL-1: 30 minutes in the database; wide bounds here for clock differences
  // between the host and the database container.
  const expires = Date.parse(p.expires_at);
  assert.ok(Number.isFinite(expires) && expires > Date.now() + 20 * 60 * 1000 && expires < Date.now() + 40 * 60 * 1000,
    'the preview expires in about 30 minutes');
  const events = actions(await eventsForRequest(db, requestId));
  assert.equal(events.filter((a) => a === 'preview_opened').length, 1);
  assert.equal(events.length, 1 + await revokedBy(requestId), 'any other event is a revocation of an earlier grant of A');
  shared.token1 = p.preview_token;
  assert.deepEqual(routeErrors, [], 'the routes logged no failure');
  assertNetworkClean('P5');
  passed.add('P5');
});

test('P6: admin A publishes with that preview through the real route; the published version is the draft version', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!prerequisites(t, 'P5')) return;
  const before = await documentState(db, 'contact');
  const r = await callRoute('P6', 'POST', '/api/admin/website/documents/contact/publish', {
    token: shared.A.token, body: { preview_token: shared.token1 },
  });
  assert.equal(r.status, 200, 'publish');
  const requestId = await registeredCall('P6', 'website_publish', shared.A.id, r.requestIds);
  assert.deepEqual(r.body?.data, {
    doc_key: 'contact', published_version_id: shared.confirmed.version_id, published_generation: before.published_generation + 1,
  });
  const afterPublish = await documentState(db, 'contact');
  assert.deepEqual(
    [afterPublish.published_version_id, afterPublish.draft_version_id, afterPublish.published_by, afterPublish.published_request_id],
    [shared.confirmed.version_id, shared.confirmed.version_id, shared.A.id, requestId]);
  const events = actions(await eventsForRequest(db, requestId));
  assert.equal(events.filter((a) => a === 'preview_used').length, 1);
  assert.equal(events.filter((a) => a === 'published').length, 1);
  assert.equal(events.length, 2 + await revokedBy(requestId), 'any other event is a revocation of another open grant');
  assert.deepEqual(routeErrors, [], 'the routes logged no failure');
  assertNetworkClean('P6');
  passed.add('P6');
});

test('P7: the public content and the frontend loader show the published change; the Footer content is unchanged', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!prerequisites(t, 'P6')) return;
  const expected = { contact: shared.changed, footer: shared.snapshot.footer };
  const r = await publicContent('P7');
  assert.equal(r.status, 200);
  assert.equal(r.cacheControl, 'public, max-age=60');
  assert.equal(r.body?.success, true);
  assert.deepEqual(r.body.data, expected);
  // The frontend's own code on that response and through its loader (what
  // the Contact section and the Footer render from).
  assert.deepEqual(normalizeSiteContent(r.body.data), expected);
  const loaded = await loadThroughGuard();
  evidence.statuses.push({ step: 'P7', method: 'GET', path: '/api/website/content', status: 'frontend loader' });
  assert.notEqual(loaded, builtInSiteContent, 'the loader did not fall back to the built-in content');
  assert.deepEqual(loaded, expected);
  assert.ok(footerLocationLine(loaded.contact.location).startsWith('W1 publish test '), 'the Footer location line shows the change');
  assertNetworkClean('P7');
  passed.add('P7');
});

test('P8: publishing again with the same preview answers 410 (BW410); nothing changes', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!prerequisites(t, 'P7')) return;
  const countsBefore = await countRows(db);
  const stateBefore = await documentState(db, 'contact');
  const r = await callRoute('P8', 'POST', '/api/admin/website/documents/contact/publish', {
    token: shared.A.token, body: { preview_token: shared.token1 },
  });
  assert.equal(r.status, 410);
  assert.deepEqual(r.body, { success: false, message: 'This preview is no longer valid. Open a new preview.' });
  assert.equal(r.requestIds.length, 1, 'one change call, refused by the database');
  evidence.calls.push({ step: 'P8', fn: 'website_publish', requestId: r.requestIds[0], registered: false });
  assert.deepEqual(await registryRows(r.requestIds[0]), [], 'the refused call left no registry row');
  assert.deepEqual(await countRows(db), countsBefore, 'no registry row, version, grant or event');
  assert.deepEqual(await documentState(db, 'contact'), stateBefore, 'the document is unchanged');
  assert.deepEqual(routeErrors, [], 'BW410 is an expected refusal, not logged as a failure');
  assertNetworkClean('P8');
  passed.add('P8');
});

test('P9: admin A restores the seed version, previews and publishes it; the public content equals the P1 snapshot again', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!prerequisites(t, 'P8')) return;
  const doc = await callRoute('P9', 'GET', '/api/admin/website/documents/contact', { token: shared.A.token });
  assert.equal(doc.status, 200, 'document read');
  const d = doc.body.data;
  assert.equal(d.draft_differs, false, 'after P6 the draft is the published version');

  const restored = await callRoute('P9', 'POST', '/api/admin/website/documents/contact/restore', {
    token: shared.A.token, body: { expected_revision: d.draft_revision, version_id: shared.seedVersionId },
  });
  assert.equal(restored.status, 200, 'restore');
  const restoreId = await registeredCall('P9', 'website_restore_version', shared.A.id, restored.requestIds);
  const rv = restored.body.data;
  assert.deepEqual([rv.doc_key, rv.draft_revision], ['contact', d.draft_revision + 1]);
  assert.deepEqual(actions(await eventsForRequest(db, restoreId)), ['version_created', 'version_restored']);

  const preview = await callRoute('P9', 'POST', '/api/admin/website/documents/contact/preview', {
    token: shared.A.token, body: { expected_revision: rv.draft_revision },
  });
  assert.equal(preview.status, 200, 'preview');
  await registeredCall('P9', 'website_open_preview', shared.A.id, preview.requestIds);
  const token2 = preview.body?.data?.preview_token;
  assert.ok(typeof token2 === 'string' && PREVIEW_TOKEN.test(token2) && token2 !== shared.token1, 'a new preview token');
  assert.equal(preview.body.data.version_id, rv.version_id);

  const published = await callRoute('P9', 'POST', '/api/admin/website/documents/contact/publish', {
    token: shared.A.token, body: { preview_token: token2 },
  });
  assert.equal(published.status, 200, 'publish');
  await registeredCall('P9', 'website_publish', shared.A.id, published.requestIds);
  assert.equal(published.body?.data?.published_version_id, rv.version_id);

  const pub = await publicContent('P9');
  assert.equal(pub.status, 200);
  assert.deepEqual(pub.body?.data, shared.snapshot, 'the public content equals the P1 snapshot again');
  assert.deepEqual(await loadThroughGuard(), shared.snapshot, 'the frontend loader shows the seed content again');
  evidence.statuses.push({ step: 'P9', method: 'GET', path: '/api/website/content', status: 'frontend loader' });
  assert.deepEqual(routeErrors, [], 'the routes logged no failure');
  assertNetworkClean('P9');
  passed.add('P9');
});

test('P10: with the switch off, the public content is null (the site keeps its built-in content) and the admin route answers 503', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!prerequisites(t, 'P0')) return;
  const apiCallsBefore = guard.requests.filter((r) => r.origin === KONG_URL).length;
  const countsBefore = await countRows(db);
  const pub = await publicContent('P10', '/disabled');
  assert.equal(pub.status, 200);
  assert.equal(pub.cacheControl, 'no-store');
  assert.deepEqual(pub.body, { success: true, data: null });
  assert.equal(await loadThroughGuard('/disabled'), builtInSiteContent, 'the frontend loader keeps the built-in content');
  const adm = await callRoute('P10', 'GET', '/disabled/api/admin/website/documents/contact', { token: shared.A.token });
  assert.equal(adm.status, 503);
  assert.deepEqual(adm.body, { success: false, code: 'WEBSITE_CMS_DISABLED', message: 'Website management is not enabled.' });
  assert.equal(guard.requests.filter((r) => r.origin === KONG_URL).length, apiCallsBefore, 'the switched-off routes made no API call');
  assert.deepEqual(await countRows(db), countsBefore, 'nothing changed');
  assertNetworkClean('P10');
  passed.add('P10');
});

// Always runs (also after a failure: the evidence is still useful).
test('P11: evidence (statuses, request IDs, row counts, events); every change registered once; data consistent; network clean', { timeout: TEST_TIMEOUT }, async (t) => {
  evidence.counts.after = await countRows(db);
  const events = {};
  for (const c of evidence.calls) events[c.requestId] = actions(await eventsForRequest(db, c.requestId));
  t.diagnostic(`PUBLISH-EVIDENCE ${JSON.stringify({ passed: [...passed], ...evidence, events })}`);
  for (const c of evidence.calls) {
    const rows = await registryRows(c.requestId);
    assert.equal(rows.length, c.registered ? 1 : 0, `${c.step} ${c.fn}: ${c.registered ? 'one registry row' : 'no registry row'}`);
  }
  assert.equal(new Set(evidence.calls.map((c) => c.requestId)).size, evidence.calls.length, 'every change call had its own request ID');
  assert.equal(ledger.pendingCount, 0, 'every issued request ID was sent');
  assert.deepEqual(await consistencyScan(db), [], 'CS-1 after the publish flow');
  assert.deepEqual(routeErrors, [], 'the routes logged no failure');
  assertNetworkClean('P11');
});
