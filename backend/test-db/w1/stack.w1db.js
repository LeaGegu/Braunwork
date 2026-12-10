// W1 local full-stack (STACK) tests. Written 2026-12-09 (G2 of the W1
// full-stack plan, revision 2); revised 2026-12-09 after the G3 review (G2
// remediation). NOT YET RUN against a database.
//
// Runs only as the last step (`stack`) of the protected session
// (tools/offline-db-session/run.mjs --online --w1-tests): the session sends
// the local keys over the IPC channel, runs this file with
// --test-isolation=none, scans its output for secrets, checks that PostgREST
// and GoTrue hold no transaction afterwards, and removes this run's Auth rows
// itself (users and audit entries, run-scoped and idempotent), then requires
// every Auth table to equal its state before this step. This file never
// deletes Auth rows itself: the session is the only owner of that cleanup
// (deleting a test user there also removes its staff profile, by cascade).
//
// Requirement mapping (backend/test-db/w1/pending.w1db.js):
//   STACK-0  preflight only (port owners, keys, schema cache, same database)
//   AR-6     last-admin rule through PostgREST -> BW001, nothing changes   (E1)
//   STACK-1  W-T1-a, W-C-b (E1) and TX-4 (E2): the six W1 change calls
//            through PostgREST with the production wrapper
//   STACK-2  calibration of error codes and HTTP statuses (no register ID)
//   RE-8     the real POST /api/admin/staff route with local GoTrue        (E1)
//   STACK-A1 ancillary, not an acceptance item: the invite e-mail in the
//            local mail catcher and the staff-profile upsert conflict path
//
// Every HTTP request goes through the guarded fetch in stackHelpers.js;
// anything else is refused and fails this file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import express from 'express';
import { createStaffRouter } from '../../routes/staff.js';
import { createWebsiteContentStore } from '../../services/websiteContentStore.js';
import {
  admin, changedContent, consistencyScan, countRows, createStaff, documentState, eventsForRequest,
  requireW1, RUN_TAG, staffRow,
} from './helpers.js';
import {
  DB_PORT, EXPRESS_PORT_MAX, EXPRESS_PORT_MIN, INVITE_REDIRECT, KONG_PORT, KONG_URL, MAILPIT_PORT, MAILPIT_URL, PROFILE_KEYS,
  SEED_ADMIN_ID, W1_RPC_KEYS, createNetworkGuard, createRequestIdLedger, errorCode, listenOnTestPort, receiveSessionMessage,
  reportCreatedUser, reportNetwork, requireDockerOwners, routeAuthenticatedClient, routeClient, sessionChannel,
  startSocketAudit, testClient, watchSessionParent,
} from './stackHelpers.js';

const TEST_TIMEOUT = 120000;

// STACK-2 only (calibration, no acceptance ID): predicted HTTP statuses for
// the pinned PostgREST (v16.5) with a service-role JWT, from PostgREST's
// documented SQLSTATE mapping: 42501 -> 403 for an authenticated role;
// codes outside the listed classes (22023, BW*) -> 400; unknown function
// PGRST202 -> 404. [VERIFY on first run] A mismatch fails STACK-2 so it is
// reviewed, never accepted silently. Acceptance tests (AR-6) check the body
// code only: the backend maps errors by that code (backend/services/
// websiteCms.js, backend/routes/staff.js), not by the HTTP status.
const PREDICTED_STATUS = Object.freeze({ PGRST202: 404, 22023: 400, BW409: 400, BW410: 400, 42501: 403 });

// REG-6: the owner role each W1 change function runs as.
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
let store;
let server = null;
let expressPort = null;
const shared = { actor: null, usedToken: null, invite: null };

const actions = (events) => events.map((e) => e.action).sort();
const lastRequestId = () => ledger.used.at(-1);
// The session uses these IDs (and this run's test address) to prove which
// Auth rows belong to this run; it removes them after this file ends.
const trackUser = (id) => reportCreatedUser(id);
function assertNetworkClean(label) {
  assert.deepEqual(guard.refusals, [], `${label}: no request was refused`);
  assert.deepEqual(audit.unexpected, [], `${label}: no socket to an unexpected destination`);
}

before(async () => {
  watchSessionParent(); // exits if the session process disappears
  // The audit starts first, so the database connection is audited too.
  audit = startSocketAudit(() => new Set([KONG_PORT, DB_PORT, MAILPIT_PORT, ...(expressPort ? [expressPort] : [])]));
  session = await receiveSessionMessage();
  db = await admin(); // P-A (54322 owned by Docker) and P-B (local seeded database)
  await requireW1(db);
  const { rows } = await db.query('SELECT id::text AS id FROM auth.users');
  ledger = createRequestIdLedger();
  guard = createNetworkGuard({ ledger, runPrefix: `${RUN_TAG}-stack-`, protectedUserIds: rows.map((r) => r.id),
    apiKeys: [session.serviceKey, session.anonKey] });
  guard.stubGlobalFetch();
  service = testClient(session.serviceKey, guard);
  store = createWebsiteContentStore(service, { createRequestId: () => ledger.issue() });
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

test('STACK-0: Docker owns the local ports, PostgREST lists W1 and reads the same database, its connections are identified', { timeout: TEST_TIMEOUT }, async (t) => {
  const owners = requireDockerOwners();
  t.diagnostic(`port owners: ${JSON.stringify(owners)}`);

  // Schema cache: W1 was applied after PostgREST started.
  const res = await guard.fetch(`${KONG_URL}/rest/v1/`, {
    method: 'GET', headers: { apikey: session.serviceKey, Authorization: `Bearer ${session.serviceKey}` },
  });
  assert.equal(res.status, 200, 'PostgREST OpenAPI document');
  const paths = Object.keys((await res.json()).paths ?? {});
  for (const p of [...Object.keys(W1_RPC_KEYS).map((f) => `/rpc/${f}`), '/rpc/admin_update_staff_profile', '/staff_profiles']) {
    assert.ok(paths.includes(p), `PostgREST schema cache lists ${p} (a stale cache needs a separately approved reload)`);
  }

  // Same database as the verified admin connection.
  const { data, error } = await service.from('staff_profiles').select('id, full_name, role').eq('id', SEED_ADMIN_ID);
  assert.equal(errorCode(error), null);
  const { rows } = await db.query('SELECT id::text AS id, full_name, role FROM public.staff_profiles WHERE id = $1', [SEED_ADMIN_ID]);
  assert.deepEqual(data, rows);

  // PostgREST and GoTrue connections, identified by container address only.
  const seen = async (ips) => (await db.query(`
    SELECT DISTINCT usename::text AS usename, coalesce(application_name, '') AS application_name, backend_type
      FROM pg_stat_activity WHERE host(client_addr) = ANY($1::text[]) ORDER BY 1, 2, 3`, [ips])).rows;
  const postgrest = await seen(session.postgrestIps);
  t.diagnostic(`PostgREST backends (observed): ${JSON.stringify(postgrest)}`);
  t.diagnostic(`GoTrue backends (observed): ${JSON.stringify(await seen(session.authIps))}`);
  assert.ok(postgrest.some((b) => b.usename === 'authenticator'), 'a PostgREST connection (authenticator) is visible from its container address');
  assertNetworkClean('STACK-0');
});

// Register rule (pending.w1db.js): "BW001 unchanged". Checked: the body code
// of each attempt, no row returned, the seed admin row and every W1 count
// unchanged. The HTTP status is not part of the rule and is only recorded.
test('AR-6: the last-admin rule still answers BW001 through PostgREST; nothing changes', { timeout: TEST_TIMEOUT }, async (t) => {
  const { rows: admins } = await db.query("SELECT id::text AS id FROM public.staff_profiles WHERE role = 'admin' AND is_active");
  assert.deepEqual(admins.map((r) => r.id), [SEED_ADMIN_ID], 'precondition: the seed admin is the only active admin');
  const seedBefore = await staffRow(db, SEED_ADMIN_ID);
  const countsBefore = await countRows(db);
  for (const [label, role, active] of [['demote', 'staff', null], ['deactivate', null, false], ['demote and deactivate', 'staff', false]]) {
    // The same call backend/routes/staff.js makes.
    const { data, error, status } = await service.rpc('admin_update_staff_profile', {
      p_user_id: SEED_ADMIN_ID, p_full_name: null, p_role: role, p_is_active: active, p_can_manage_inquiries: null,
    });
    t.diagnostic(`${label}: code ${errorCode(error)}, HTTP ${status} (recorded only)`);
    assert.equal(errorCode(error), 'BW001', `${label}: BW001`);
    assert.equal(data, null, `${label}: no row returned`);
  }
  assert.deepEqual(await staffRow(db, SEED_ADMIN_ID), seedBefore, 'the seed admin is unchanged');
  assert.deepEqual(await countRows(db), countsBefore, 'no W1 rows');
  assertNetworkClean('AR-6');
});

test('W-T1-a / W-C-b / TX-4 (STACK-1): the six W1 change calls succeed through PostgREST with the production wrapper', { timeout: TEST_TIMEOUT }, async () => {
  const A = await createStaff(db, { role: 'admin', name: 'W1 Stack Admin' });
  trackUser(A);
  const E = await createStaff(db, { name: 'W1 Stack Editor' });
  trackUser(E);
  shared.actor = A;
  const ok = (label, r) => {
    assert.equal(r.error, null, `${label}: ${errorCode(r.error)}`);
    return r.data;
  };
  const calls = [];

  // 1. Access grant.
  ok('access', await store.setStaffWebsiteAccess({ actorId: A, targetStaffId: E, enabled: true }));
  const r1 = lastRequestId();
  calls.push(['admin_set_staff_website_access', r1]);
  const flagged = await staffRow(db, E);
  assert.deepEqual([flagged.can_manage_website, flagged.website_access_changed_by, flagged.website_access_request_id], [true, A, r1]);
  assert.deepEqual(actions(await eventsForRequest(db, r1)), ['access_granted']);

  // 2. Save.
  const doc = await documentState(db, 'contact');
  const content = await changedContent(db, 'contact', `st-${randomUUID().slice(0, 6)}`);
  const saved = ok('save', await store.saveDraft({
    actorId: A, docKey: 'contact', expectedRevision: doc.draft_revision, content, confirmFields: [],
  }));
  const r2 = lastRequestId();
  calls.push(['website_save_draft', r2]);
  assert.equal(saved.draft_revision, doc.draft_revision + 1);
  const afterSave = await documentState(db, 'contact');
  assert.deepEqual([afterSave.draft_version_id, afterSave.draft_updated_by, afterSave.draft_request_id], [saved.version_id, A, r2]);
  assert.deepEqual(actions(await eventsForRequest(db, r2)), ['draft_saved', 'version_created']);

  // 3. Discard (the draft differs from the published version after the save).
  ok('discard', await store.discardDraft({ actorId: A, docKey: 'contact', expectedRevision: afterSave.draft_revision }));
  const r3 = lastRequestId();
  calls.push(['website_discard_draft', r3]);
  const afterDiscard = await documentState(db, 'contact');
  assert.equal(afterDiscard.draft_version_id, afterDiscard.published_version_id);
  assert.deepEqual(actions(await eventsForRequest(db, r3)), ['draft_discarded']);

  // 4. Restore the version from step 2.
  const restored = ok('restore', await store.restoreVersion({
    actorId: A, docKey: 'contact', sourceVersionId: saved.version_id, expectedRevision: afterDiscard.draft_revision,
  }));
  const r4 = lastRequestId();
  calls.push(['website_restore_version', r4]);
  const { rows: copy } = await db.query(`
    SELECT n.source, n.restored_from, n.content = s.content AS same_content
      FROM braunwork_private.website_document_versions n
      JOIN braunwork_private.website_document_versions s ON s.id = n.restored_from
     WHERE n.id = $1`, [restored.version_id]);
  assert.deepEqual(copy[0], { source: 'restore', restored_from: saved.version_id, same_content: true });
  assert.deepEqual(actions(await eventsForRequest(db, r4)), ['version_created', 'version_restored']);

  // 5. Preview (A has no earlier grant; any revocation must match its events).
  const afterRestore = await documentState(db, 'contact');
  const preview = ok('preview', await store.openPreview({ actorId: A, docKey: 'contact', expectedRevision: afterRestore.draft_revision }));
  const r5 = lastRequestId();
  calls.push(['website_open_preview', r5]);
  assert.match(preview.preview_token, /^[A-Za-z0-9_-]{43}$/);
  const revokedBy = async (requestId) => (await db.query(
    'SELECT count(*)::int AS n FROM braunwork_private.website_preview_grants WHERE revoked_request_id = $1', [requestId])).rows[0].n;
  const previewEvents = actions(await eventsForRequest(db, r5));
  assert.equal(previewEvents.filter((a) => a === 'preview_opened').length, 1);
  assert.equal(previewEvents.filter((a) => a === 'preview_revoked').length, await revokedBy(r5));
  assert.equal(previewEvents.length, 1 + await revokedBy(r5));

  // 6. Publish with that token (the others are revoked: 2 + N events).
  const published = ok('publish', await store.publish({ actorId: A, docKey: 'contact', previewToken: preview.preview_token }));
  const r6 = lastRequestId();
  calls.push(['website_publish', r6]);
  shared.usedToken = preview.preview_token;
  const afterPublish = await documentState(db, 'contact');
  assert.equal(afterPublish.published_version_id, afterRestore.draft_version_id);
  assert.equal(afterPublish.published_generation, published.published_generation);
  const publishEvents = actions(await eventsForRequest(db, r6));
  assert.equal(publishEvents.filter((a) => a === 'preview_used').length, 1);
  assert.equal(publishEvents.filter((a) => a === 'published').length, 1);
  assert.equal(publishEvents.length, 2 + await revokedBy(r6));

  // W-T1-a: each change was registered through the PostgREST path.
  for (const [fn, requestId] of calls) {
    const { rows } = await db.query(`
      SELECT function_name, db_session_user::text AS db_session_user, db_current_user::text AS db_current_user, db_role_setting
        FROM braunwork_private.website_requests WHERE request_id = $1`, [requestId]);
    assert.deepEqual(rows, [{
      function_name: fn, db_session_user: 'authenticator', db_current_user: OWNER_ROLE[fn], db_role_setting: 'service_role',
    }], fn);
  }
  assert.deepEqual(calls.map(([fn]) => fn).sort(), Object.keys(W1_RPC_KEYS).sort(), 'each of the six functions ran once');
  assert.equal(ledger.pendingCount, 0, 'every issued request ID was sent');
  // W-C-b: the end-of-call checker did not fire, and the data is consistent.
  assert.deepEqual(await consistencyScan(db), [], 'CS-1 after the six calls');
  assertNetworkClean('STACK-1');
});

test('STACK-2: error codes and HTTP statuses through PostgREST (calibration); failed calls leave nothing behind', { timeout: TEST_TIMEOUT }, async (t) => {
  // Without STACK-1's results this test does not run: reported as SKIP (the
  // session reads it as "skipped", never as passed, and fails the step).
  if (!(shared.actor && shared.usedToken)) { t.skip('needs STACK-1, which did not pass'); return; }
  const P = await createStaff(db, { name: 'W1 Stack Plain' });
  trackUser(P);
  const doc = await documentState(db, 'contact');
  assert.equal(doc.draft_version_id, doc.published_version_id, 'after STACK-1 the draft is the published version');
  const content = await changedContent(db, 'contact', 'cal');
  const save = (actor, revision) => service.rpc('website_save_draft', {
    p_actor_id: actor, p_doc_key: 'contact', p_expected_revision: revision, p_content: content, p_confirm_fields: [], p_request_id: ledger.issue(),
  });
  const countsBefore = await countRows(db);
  const cases = [
    ['PGRST202', () => service.rpc('does_not_exist', {})],
    ['22023', () => service.rpc('website_discard_draft', { // DC-1: nothing to discard
      p_actor_id: shared.actor, p_doc_key: 'contact', p_expected_revision: doc.draft_revision, p_request_id: ledger.issue() })],
    ['BW409', () => save(shared.actor, doc.draft_revision - 1)], // SV-8: stale revision
    ['BW410', () => service.rpc('website_publish', { // token already used
      p_actor_id: shared.actor, p_doc_key: 'contact', p_preview_token: shared.usedToken, p_request_id: ledger.issue() })],
    ['42501', () => save(P, doc.draft_revision)], // SV-9: unflagged staff
  ];
  const observed = {};
  for (const [code, call] of cases) {
    const { data, error, status } = await call();
    observed[code] = { code: errorCode(error), status, data };
  }
  t.diagnostic(`observed: ${JSON.stringify(Object.fromEntries(Object.entries(observed).map(([k, v]) => [k, { code: v.code, status: v.status }])))}`);
  for (const [code] of cases) {
    assert.equal(observed[code].code, code, `${code}: body code`);
    assert.equal(observed[code].data, null, `${code}: no result`);
    assert.equal(observed[code].status, PREDICTED_STATUS[code], `${code}: HTTP status [VERIFY]`);
  }
  assert.deepEqual(await countRows(db), countsBefore, 'failed calls leave no registry rows, versions, grants or events');
  assert.equal(ledger.pendingCount, 0, 'every issued request ID was sent');
  assertNetworkClean('STACK-2');
});

// Register rule (pending.w1db.js): "Normal staff POST (invite path) — Works".
test('RE-8: the real staff invitation route (Express + local GoTrue + PostgREST) works with W1 applied', { timeout: TEST_TIMEOUT }, async () => {
  const anon = testClient(session.anonKey, guard);
  const adminEmail = `${RUN_TAG}-stack-admin-${randomUUID().slice(0, 8)}@example.test`;
  const inviteEmail = `${RUN_TAG}-stack-invite-${randomUUID().slice(0, 8)}@example.test`;
  const password = randomBytes(24).toString('base64url'); // memory only

  // Setup: one local admin through GoTrue, signed in with a password.
  const createdAdmin = await service.auth.admin.createUser({ email: adminEmail, password, email_confirm: true });
  assert.equal(errorCode(createdAdmin.error), null, 'create the route admin');
  const B = createdAdmin.data.user.id;
  trackUser(B);
  await db.query(`INSERT INTO public.staff_profiles (id, full_name, role, can_manage_inquiries, is_active)
                  VALUES ($1, 'W1 Stack Route Admin', 'admin', false, true)`, [B]);
  const signIn = await anon.auth.signInWithPassword({ email: adminEmail, password });
  assert.equal(errorCode(signIn.error), null, 'sign in the route admin');
  const accessToken = signIn.data.session.access_token;

  // The application route with the production wiring of backend/server.js
  // (app.locals and createStaffRouter), loopback only.
  const routeService = routeClient(session.serviceKey, guard);
  const app = express();
  app.locals.supabase = routeClient(session.anonKey, guard);
  app.locals.createSupabaseClient = () => routeClient(session.anonKey, guard);
  app.locals.createAuthenticatedSupabaseClient = (token) => routeAuthenticatedClient(session.anonKey, token, guard);
  const routeErrors = [];
  const logger = { error: (message, detail) => routeErrors.push({ message, code: detail?.code ?? null }), warn: () => {}, info: () => {}, log: () => {} };
  app.use('/api/admin/staff', createStaffRouter({
    supabaseAdmin: routeService, inviteRedirectTo: INVITE_REDIRECT, logger,
    websiteCmsEnabled: true, websiteStore: createWebsiteContentStore(routeService),
  }));
  // Never port 0: the system could pick a port in the guarded 54321-54327
  // range, which the session's watchdog treats as a foreign listener.
  server = await listenOnTestPort(app);
  assert.equal(server.address().address, '127.0.0.1');
  expressPort = server.address().port;
  assert.ok(expressPort >= EXPRESS_PORT_MIN && expressPort <= EXPRESS_PORT_MAX, 'the test port is outside the guarded range');
  guard.allowExpress(expressPort);

  const countsBefore = await countRows(db);
  const res = await guard.fetch(`http://127.0.0.1:${expressPort}/api/admin/staff`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: inviteEmail, full_name: 'W1 Invite Test', role: 'staff', can_manage_inquiries: false }),
  });
  const body = await res.json();
  if (body?.data?.id) trackUser(body.data.id);
  assert.deepEqual(routeErrors, [], 'the route logged no failure');
  assert.equal(res.status, 201, 'route status');
  assert.deepEqual([body.success, body.message], [true, 'Staff invitation sent.']);
  assert.deepEqual(Object.keys(body.data).sort(), [...PROFILE_KEYS].sort());
  assert.deepEqual([body.data.full_name, body.data.role, body.data.can_manage_inquiries, body.data.is_active],
    ['W1 Invite Test', 'staff', false, true]);
  const invited = body.data.id;

  // Database: an invited Auth user and a normal profile; no W1 rows.
  const { rows: users } = await db.query(
    'SELECT id::text AS id, invited_at IS NOT NULL AS invited FROM auth.users WHERE email = $1', [inviteEmail]);
  assert.deepEqual(users, [{ id: invited, invited: true }]);
  const profile = await staffRow(db, invited);
  assert.deepEqual(profile, {
    id: invited, role: 'staff', is_active: true, can_manage_website: false,
    website_access_changed_by: null, website_access_request_id: null, website_access_changed_txid: null,
  });
  assert.deepEqual(await countRows(db), countsBefore, 'the invitation writes no W1 rows');
  assertNetworkClean('RE-8');
  shared.invite = { id: invited, email: inviteEmail, createdAt: body.data.created_at, profile, countsBefore };
});

// Ancillary evidence only: NOT an acceptance item and not counted for any
// register ID. A failure here is reported as this test's own result; RE-8's
// result above stands on its own.
test('STACK-A1 (ancillary, not an acceptance item): invite e-mail in the local mail catcher; staff-profile upsert conflict path', { timeout: TEST_TIMEOUT }, async (t) => {
  if (!shared.invite) { t.skip('needs the invitation from RE-8, which did not pass'); return; }
  const { id: invited, email: inviteEmail, createdAt, profile, countsBefore } = shared.invite;

  // The invite e-mail exists only in the local mail catcher (metadata only).
  // Polls briefly (at most 10 searches) in case delivery is not instant.
  let messages = [];
  for (let attempt = 0; attempt < 10 && messages.length === 0; attempt += 1) {
    if (attempt > 0) await delay(500);
    const mail = await guard.fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${inviteEmail}`)}`, { method: 'GET' });
    assert.equal(mail.status, 200, 'Mailpit search [VERIFY API path]');
    const found = await mail.json();
    messages = (found.messages ?? []).filter((m) => (m.To ?? []).some((to) => to.Address === inviteEmail));
  }
  assert.equal(messages.length, 1, 'exactly one invite e-mail, in the local mail catcher');

  // The same upsert again: the conflict path from the G5b finding, through a
  // fresh request.
  const again = await service.from('staff_profiles')
    .upsert({ id: invited, full_name: 'W1 Invite Renamed', role: 'staff', can_manage_inquiries: false, is_active: true }, { onConflict: 'id' })
    .select('id, full_name, role, can_manage_inquiries, is_active, created_at')
    .single();
  assert.equal(errorCode(again.error), null, 'conflict path');
  assert.deepEqual([again.data.id, again.data.full_name, again.data.created_at], [invited, 'W1 Invite Renamed', createdAt]);
  assert.deepEqual(await staffRow(db, invited), profile, 'only the name changed');
  assert.deepEqual(await countRows(db), countsBefore, 'still no W1 rows');
  assertNetworkClean('STACK-A1');
});
