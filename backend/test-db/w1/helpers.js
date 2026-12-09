// W1 LOCAL-ONLY database test helpers. NOT YET RUN (written 2026-12-02;
// the local database is on hold). Nothing here has been executed.
//
// Requirements before running (see backend/test-db/w1/README.md):
//   - local Supabase stack only, 127.0.0.1:54322 (anything else is refused);
//   - Migration A applied, then backend/sql/w1_website_cms.sql applied;
//   - run with `npm run test:db:w1` (one file at a time).
//
// W1 writes are append-only by design (versions, events, registry), so these
// tests leave W1 rows behind. After a run the design's mandatory local rebuild
// applies: db reset -> reapply Migration A -> apply W1 -> MG-3 post-checks.
//
// Connections:
//   - admin(): postgres, for setup, catalog checks and read-back.
//   - api():   logs in as `authenticator` and switches to `service_role`,
//              the same path PostgREST uses. W1's registration check
//              (REG-6) refuses any other path, so W1 calls must use this.
// Every connection gets application_name `w1-test-<run>-<role>` (WM-1) and
// idle_in_transaction_session_timeout = 60s (WM-3).
//
// Target protection (all fail closed; see ../localTarget.js): explicit
// connection fields only; before the first connection the 127.0.0.1:54322
// listener must belong to Docker only (P-A); every postgres session must find
// the local seed login and the local-only migration markers (P-B); the
// authenticator session must reach the same server and database.
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import {
  LOCAL_HOST, LOCAL_PORT, requireDockerPortOwner, requireLocalMarkers,
} from '../localTarget.js';

// Turns a connection URL into explicit fields, refusing anything that could
// point elsewhere: query strings (pg lets ?host= / ?port= override the URL
// host), fragments, other protocols, and any host or port but the local one.
// The client then receives only these fields, never a connection string.
function localConnection(envName, fallback) {
  const url = process.env[envName] ?? fallback;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${envName} is not a valid connection URL.`);
  }
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(`${envName} must use the postgresql: protocol.`);
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new Error(`${envName} must not contain query parameters or a fragment.`);
  }
  if (parsed.hostname !== LOCAL_HOST || parsed.port !== String(LOCAL_PORT)) {
    throw new Error('W1 database tests only run against the local Supabase database (127.0.0.1:54322).');
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!database || database.includes('/')) {
    throw new Error(`${envName} must name one database.`);
  }
  return Object.freeze({
    host: LOCAL_HOST,
    port: LOCAL_PORT,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database,
  });
}

// Default local credentials of the Supabase CLI stack. [VERIFY] the
// authenticator password on first run; override with TEST_DB_AUTHENTICATOR_URL.
const adminConnection = localConnection('TEST_DB_URL', 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
const apiConnection = localConnection('TEST_DB_AUTHENTICATOR_URL', 'postgresql://authenticator:postgres@127.0.0.1:54322/postgres');

export const RUN_TAG = `w1-test-${process.env.W1_TEST_RUN ?? randomUUID().slice(0, 8)}`;

async function open(connection, role) {
  requireDockerPortOwner(); // P-A, before connecting (checked once per process)
  const client = new pg.Client({ ...connection, application_name: `${RUN_TAG}-${role}` });
  await client.connect();
  await client.query("SET idle_in_transaction_session_timeout = '60s'");
  return client;
}

// Identifies the server and database a session is connected to.
async function serverIdentity(client) {
  const { rows } = await client.query(`
    SELECT pg_postmaster_start_time()::text AS started, current_database() AS database,
           inet_server_port() AS port`);
  return JSON.stringify(rows[0]);
}

// Set once the admin session has proved it reached the local seeded database.
let verifiedIdentity = null;

export async function admin() {
  const client = await open(adminConnection, 'admin');
  try {
    await requireLocalMarkers(client); // P-B
    verifiedIdentity = await serverIdentity(client);
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
  return client;
}

// The authenticator -> service_role session cannot read auth.users, so it
// must reach the same server and database the admin session verified.
export async function api() {
  if (!verifiedIdentity) {
    await (await admin()).end();
  }
  const client = await open(apiConnection, 'api');
  try {
    if ((await serverIdentity(client)) !== verifiedIdentity) {
      throw new Error('The API session reached a different server than the verified local database. Stopping.');
    }
    await client.query('SET ROLE service_role');
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
  return client;
}

// Runs fn(client) inside BEGIN ... ROLLBACK, whatever happens.
export async function inRolledBackTransaction(client, fn) {
  await client.query('BEGIN');
  try {
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
  }
}

// Expects the promise to fail with exactly this SQLSTATE.
export async function expectCode(promise, code, message) {
  try {
    await promise;
  } catch (error) {
    if (error.code !== code) {
      throw new Error(`${message ?? 'call'}: expected SQLSTATE ${code}, got ${error.code} (${error.message})`, { cause: error });
    }
    return error;
  }
  throw new Error(`${message ?? 'call'}: expected SQLSTATE ${code}, but it succeeded`);
}

// Stops the run when W1 isn't applied, instead of producing misleading failures.
export async function requireW1(adminClient) {
  const { rows } = await adminClient.query(`
    SELECT pg_catalog.to_regclass('braunwork_private.website_requests') IS NOT NULL AS w1,
           pg_catalog.to_regprocedure('public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text)') IS NOT NULL AS migration_a`);
  if (!rows[0].migration_a || !rows[0].w1) {
    throw new Error('W1 database tests need Migration A and W1 applied to the local database. Stopping.');
  }
}

// ---- Fake staff (local only, .test addresses, never real people) ----

export async function createStaff(adminClient, { role = 'staff', active = true, name } = {}) {
  const id = randomUUID();
  const email = `${RUN_TAG}-${id.slice(0, 8)}@example.test`;
  await adminClient.query(`
    INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token)
    VALUES ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, '', now(),
      '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '')`, [id, email]);
  await adminClient.query(
    `INSERT INTO public.staff_profiles (id, full_name, role, can_manage_inquiries, is_active)
     VALUES ($1, $2, $3, false, $4)`,
    [id, name ?? `W1 Test ${role}`, role, active]);
  return id;
}

export async function staffRow(adminClient, id) {
  const { rows } = await adminClient.query(
    `SELECT id, role, is_active, can_manage_website, website_access_changed_by,
            website_access_request_id, website_access_changed_txid
       FROM public.staff_profiles WHERE id = $1`, [id]);
  return rows[0];
}

// Deleting the auth user cascades to staff_profiles (G5-D/R5 record a
// 'deleted' event for flagged staff, as designed).
export async function removeStaff(adminClient, ids) {
  if (ids.length > 0) {
    await adminClient.query('DELETE FROM auth.users WHERE id = ANY($1::uuid[])', [ids]);
  }
}

// ---- W1 calls (through the api() connection) ----

export const newRequestId = () => randomUUID();

export async function call(apiClient, sql, params) {
  const { rows } = await apiClient.query(sql, params);
  return rows[0]?.result;
}

export const w1 = {
  saveDraft: (c, actor, docKey, revision, content, confirm = [], requestId = newRequestId()) => call(c,
    'SELECT public.website_save_draft($1, $2, $3, $4::jsonb, $5::text[], $6) AS result',
    [actor, docKey, revision, JSON.stringify(content), confirm, requestId]),
  restore: (c, actor, docKey, sourceId, revision, requestId = newRequestId()) => call(c,
    'SELECT public.website_restore_version($1, $2, $3, $4, $5) AS result',
    [actor, docKey, sourceId, revision, requestId]),
  discard: (c, actor, docKey, revision, requestId = newRequestId()) => call(c,
    'SELECT public.website_discard_draft($1, $2, $3, $4) AS result', [actor, docKey, revision, requestId]),
  openPreview: (c, actor, docKey, revision, requestId = newRequestId()) => call(c,
    'SELECT public.website_open_preview($1, $2, $3, $4) AS result', [actor, docKey, revision, requestId]),
  publish: (c, actor, docKey, token, requestId = newRequestId()) => call(c,
    'SELECT public.website_publish($1, $2, $3, $4) AS result', [actor, docKey, token, requestId]),
  setAccess: (c, actor, target, enabled, requestId = newRequestId()) => call(c,
    'SELECT public.admin_set_staff_website_access($1, $2, $3, $4) AS result', [actor, target, enabled, requestId]),
  published: (c) => call(c, 'SELECT public.website_get_published() AS result', []),
  listDocuments: (c, actor) => call(c, 'SELECT public.website_admin_list_documents($1) AS result', [actor]),
  getDocument: (c, actor, docKey) => call(c, 'SELECT public.website_admin_get_document($1, $2) AS result', [actor, docKey]),
  listVersions: (c, actor, docKey, limit = null, before = null) => call(c,
    'SELECT public.website_list_versions($1, $2, $3, $4) AS result', [actor, docKey, limit, before]),
  getVersion: (c, actor, versionId) => call(c, 'SELECT public.website_get_version($1, $2) AS result', [actor, versionId]),
};

export async function documentState(adminClient, docKey) {
  const { rows } = await adminClient.query(
    'SELECT * FROM braunwork_private.website_documents WHERE doc_key = $1', [docKey]);
  return rows[0];
}

export async function countRows(adminClient) {
  const { rows } = await adminClient.query(`
    SELECT (SELECT count(*) FROM braunwork_private.website_requests)::int          AS requests,
           (SELECT count(*) FROM braunwork_private.website_document_versions)::int AS versions,
           (SELECT count(*) FROM braunwork_private.website_preview_grants)::int    AS grants,
           (SELECT count(*) FROM braunwork_private.website_security_events)::int   AS events`);
  return rows[0];
}

export async function eventsForRequest(adminClient, requestId) {
  const { rows } = await adminClient.query(
    `SELECT action, subject_table, subject_id, subject_seq, actor_id, request_id, details
       FROM braunwork_private.website_security_events WHERE request_id = $1 ORDER BY id`, [requestId]);
  return rows;
}

// A valid content change for a document, based on its current draft.
export async function changedContent(adminClient, docKey, marker) {
  const { rows } = await adminClient.query(`
    SELECT v.content FROM braunwork_private.website_documents AS d
      JOIN braunwork_private.website_document_versions AS v ON v.id = d.draft_version_id
     WHERE d.doc_key = $1`, [docKey]);
  const content = rows[0].content;
  if (docKey === 'contact') {
    return { ...content, location: `Test ${marker}, Cavite, Philippines`.slice(0, 120) };
  }
  return { ...content, company_name: `Test ${marker}`.slice(0, 120) };
}

// ---- CS-1: read-only consistency scan (run after every group) ----
// Checks the FK-1..FK-13 relations, the seed rule CK-D3, registry/row txid
// agreement, version hashes, preview expiry and per-staff event numbering.
// Returns a list of problems; an empty list passes.
export async function consistencyScan(adminClient) {
  const checks = {
    'documents point to versions of the same document (FK-1, FK-2)': `
      SELECT d.doc_key FROM braunwork_private.website_documents d
       WHERE NOT EXISTS (SELECT 1 FROM braunwork_private.website_document_versions v WHERE v.doc_key = d.doc_key AND v.id = d.draft_version_id)
          OR NOT EXISTS (SELECT 1 FROM braunwork_private.website_document_versions v WHERE v.doc_key = d.doc_key AND v.id = d.published_version_id)`,
    'published grant belongs to the document, or generation 0 has none (FK-3, CK-D3)': `
      SELECT d.doc_key FROM braunwork_private.website_documents d
       WHERE (d.published_generation = 0) <> (d.published_grant_id IS NULL)
          OR (d.published_grant_id IS NOT NULL AND NOT EXISTS (
               SELECT 1 FROM braunwork_private.website_preview_grants g WHERE g.doc_key = d.doc_key AND g.id = d.published_grant_id AND g.used_by IS NOT NULL))`,
    'versions: hash matches content (H5)': `
      SELECT v.id FROM braunwork_private.website_document_versions v
       WHERE v.content_sha256 <> braunwork_private.website_content_sha256(v.content, v.unconfirmed_fields)`,
    'versions written by a request carry that request txid (FK-9)': `
      SELECT v.id FROM braunwork_private.website_document_versions v
       WHERE v.request_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM braunwork_private.website_requests r WHERE r.request_id = v.request_id AND r.txid = v.created_txid)`,
    'grants: 30-minute expiry, request txids match (GL-1, FK-10..12)': `
      SELECT g.id FROM braunwork_private.website_preview_grants g
       WHERE g.expires_at - g.created_at <> interval '30 minutes'
          OR NOT EXISTS (SELECT 1 FROM braunwork_private.website_requests r WHERE r.request_id = g.created_request_id AND r.txid = g.created_txid)
          OR (g.used_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM braunwork_private.website_requests r WHERE r.request_id = g.used_request_id AND r.txid = g.used_txid))
          OR (g.revoked_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM braunwork_private.website_requests r WHERE r.request_id = g.revoked_request_id AND r.txid = g.revoked_txid))`,
    'events: request events match their request txid (FK-13)': `
      SELECT e.id FROM braunwork_private.website_security_events e
       WHERE e.request_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM braunwork_private.website_requests r WHERE r.request_id = e.request_id AND r.txid = e.txid)`,
    'staff event numbering is contiguous from 1, with grant parity': `
      SELECT subject_id FROM (
        SELECT subject_id, subject_seq, action,
               row_number() OVER (PARTITION BY subject_id ORDER BY subject_seq) AS n
          FROM braunwork_private.website_security_events WHERE subject_table = 'staff') s
       WHERE subject_seq <> n OR ((subject_seq % 2 = 1) <> (action = 'access_granted'))`,
    'every registry row has a matching change in its transaction': `
      SELECT r.request_id FROM braunwork_private.website_requests r
       WHERE NOT EXISTS (SELECT 1 FROM braunwork_private.website_security_events e WHERE e.txid = r.txid)`,
  };
  const problems = [];
  for (const [name, sql] of Object.entries(checks)) {
    const { rows } = await adminClient.query(sql);
    if (rows.length > 0) problems.push(`${name}: ${rows.length} row(s)`);
  }
  return problems;
}
