// W1 local database tests: read-only catalog checks. Run in Session 1
// (2026-12-09). Covers FP-1, FP-2, FP-3, FP-5, RA-4, RA-5, RA-8, CI-1, FK-1,
// RP-1, W-C-a, W-R-e, W-R-h, W-T1-d, W-RA-b and CT-1; Step D (written
// 2026-12-09, NOT YET RUN) adds W-RA-c / RA-1, RA-6 and RA-9. Nothing here
// writes data: W-RA-c's direct-change attempts are refused by G5a and rolled
// back.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { builtInSiteContent } from '../../../src/data/siteContent.js';
import { admin, api, expectCode, inRolledBackTransaction, requireW1 } from './helpers.js';

let db;
before(async () => { db = await admin(); await requireW1(db); });
after(async () => { await db?.end(); });

const OWNER_ROLES = ['braunwork_website_editor', 'braunwork_website_publisher', 'braunwork_website_access_admin'];
const W1_TABLES = ['website_requests', 'website_documents', 'website_document_versions',
  'website_preview_grants', 'website_security_events'];

// Expected function attributes (from section 12 of the migration).
const FUNCTIONS = [
  ['braunwork_private.website_lock_actor(uuid)', 'postgres', true, 'v'],
  ['braunwork_private.website_read_actor(uuid)', 'postgres', true, 's'],
  ['braunwork_private.website_current_request()', 'postgres', true, 'v'],
  ['braunwork_private.website_require_registration(text, text, text, uuid, uuid, uuid)', 'postgres', false, 'v'],
  ['braunwork_private.website_content_sha256(jsonb, text[])', 'postgres', false, 's'],
  ['braunwork_private.website_validate_content(text, jsonb)', 'postgres', false, 's'],
  ['braunwork_private.website_requests_guard()', 'postgres', false, 'v'],
  ['braunwork_private.website_truncate_guard()', 'postgres', false, 'v'],
  ['braunwork_private.website_documents_guard()', 'postgres', false, 'v'],
  ['braunwork_private.website_versions_guard()', 'postgres', false, 'v'],
  ['braunwork_private.website_grants_guard()', 'postgres', false, 'v'],
  ['braunwork_private.website_events_guard()', 'postgres', false, 'v'],
  ['braunwork_private.staff_website_guard()', 'postgres', true, 'v'],
  ['braunwork_private.staff_website_identity_guard()', 'postgres', false, 'v'],
  ['braunwork_private.staff_website_delete_guard()', 'postgres', true, 'v'],
  ['braunwork_private.website_documents_record()', 'postgres', true, 'v'],
  ['braunwork_private.website_versions_record()', 'postgres', true, 'v'],
  ['braunwork_private.website_grants_record()', 'postgres', true, 'v'],
  ['braunwork_private.staff_website_record()', 'postgres', true, 'v'],
  ['braunwork_private.staff_website_delete_record()', 'postgres', true, 'v'],
  ['braunwork_private.website_operation_checker()', 'postgres', true, 'v'],
  ['public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'braunwork_website_editor', true, 'v'],
  ['public.website_restore_version(uuid, text, uuid, integer, uuid)', 'braunwork_website_editor', true, 'v'],
  ['public.website_discard_draft(uuid, text, integer, uuid)', 'braunwork_website_editor', true, 'v'],
  ['public.website_get_published()', 'braunwork_website_editor', true, 's'],
  ['public.website_admin_list_documents(uuid)', 'braunwork_website_editor', true, 's'],
  ['public.website_admin_get_document(uuid, text)', 'braunwork_website_editor', true, 's'],
  ['public.website_list_versions(uuid, text, integer, uuid)', 'braunwork_website_editor', true, 's'],
  ['public.website_get_version(uuid, uuid)', 'braunwork_website_editor', true, 's'],
  ['public.website_open_preview(uuid, text, integer, uuid)', 'braunwork_website_publisher', true, 'v'],
  ['public.website_publish(uuid, text, text, uuid)', 'braunwork_website_publisher', true, 'v'],
  ['public.admin_set_staff_website_access(uuid, uuid, boolean, uuid)', 'braunwork_website_access_admin', true, 'v'],
];
const TRIGGER_FUNCTIONS = FUNCTIONS.map(([sig]) => sig).filter((sig) => sig.endsWith('()') && !sig.startsWith('public.') &&
  sig !== 'braunwork_private.website_current_request()');

test('FP-1: every W1 function has the designed owner, security mode, volatility and empty search_path', async () => {
  for (const [sig, owner, definer, vol] of FUNCTIONS) {
    const { rows } = await db.query(`
      SELECT pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.provolatile, p.proconfig
        FROM pg_proc p WHERE p.oid = $1::regprocedure`, [sig]);
    assert.equal(rows.length, 1, `${sig} exists`);
    assert.deepEqual(rows[0], { owner, prosecdef: definer, provolatile: vol, proconfig: ['search_path=""'] }, sig);
  }
});

test('FP-1 / W-R-e: no PUBLIC EXECUTE anywhere; API and read functions only for service_role', async () => {
  for (const [sig] of FUNCTIONS) {
    const { rows } = await db.query(
      `SELECT has_function_privilege('public', $1::regprocedure, 'EXECUTE') AS pub`, [sig]);
    assert.equal(rows[0].pub, false, `${sig}: PUBLIC EXECUTE`);
  }
  for (const [sig] of FUNCTIONS.filter(([s]) => s.startsWith('public.'))) {
    const { rows } = await db.query(`
      SELECT has_function_privilege('anon', $1::regprocedure, 'EXECUTE') AS anon,
             has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') AS auth,
             has_function_privilege('service_role', $1::regprocedure, 'EXECUTE') AS service`, [sig]);
    assert.deepEqual(rows[0], { anon: false, auth: false, service: true }, sig);
  }
});

test('W-RA-b: trigger functions have no EXECUTE grant for any role', async () => {
  for (const sig of TRIGGER_FUNCTIONS) {
    const { rows } = await db.query(`
      SELECT count(*)::int AS n FROM pg_proc p, LATERAL aclexplode(p.proacl) a
       WHERE p.oid = $1::regprocedure AND a.grantee <> p.proowner AND a.privilege_type = 'EXECUTE'`, [sig]);
    assert.equal(rows[0].n, 0, sig);
  }
});

test('FP-2 / RA-8: owner roles have the designed attributes and nobody can act as them', async () => {
  const { rows } = await db.query(`
    SELECT rolname, rolsuper, rolcanlogin, rolinherit, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication
      FROM pg_roles WHERE rolname = ANY($1) ORDER BY rolname`, [OWNER_ROLES]);
  assert.equal(rows.length, 3);
  for (const r of rows) {
    assert.deepEqual(
      [r.rolsuper, r.rolcanlogin, r.rolinherit, r.rolbypassrls, r.rolcreatedb, r.rolcreaterole, r.rolreplication],
      [false, false, false, false, false, false, false], r.rolname);
  }
  // Only the creator's automatic ADMIN-only membership may exist (PG 16+):
  // no INHERIT, no SET, and owner roles are members of nothing.
  const members = await db.query(`
    SELECT r.rolname AS role, m.rolname AS member, am.admin_option, am.inherit_option, am.set_option
      FROM pg_auth_members am JOIN pg_roles r ON r.oid = am.roleid JOIN pg_roles m ON m.oid = am.member
     WHERE r.rolname = ANY($1) OR m.rolname = ANY($1)`, [OWNER_ROLES]);
  for (const m of members.rows) {
    assert.ok(!OWNER_ROLES.includes(m.member), `${m.member} is a member of ${m.role}`);
    assert.equal(m.inherit_option, false, `${m.member} inherits ${m.role}`);
    assert.equal(m.set_option, false, `${m.member} can SET ROLE ${m.role}`);
  }
});

test('RA-4 / RA-5: private tables are owned by postgres, RLS forced, nothing granted to API roles', async () => {
  for (const table of W1_TABLES) {
    const { rows } = await db.query(`
      SELECT pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity, c.relforcerowsecurity,
             has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE') AS anon,
             has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE') AS auth,
             has_table_privilege('service_role', c.oid, 'SELECT,INSERT,UPDATE,DELETE') AS service
        FROM pg_class c WHERE c.oid = ('braunwork_private.' || $1)::regclass`, [table]);
    assert.deepEqual(rows[0], {
      owner: 'postgres', relrowsecurity: true, relforcerowsecurity: true, anon: false, auth: false, service: false,
    }, table);
  }
});

test('RA-2 / RA-3: staff_profiles column privileges of the owner roles', async () => {
  const { rows } = await db.query(`
    SELECT grantee, privilege_type, array_agg(column_name::text ORDER BY column_name) AS cols
      FROM information_schema.column_privileges
     WHERE table_schema = 'public' AND table_name = 'staff_profiles' AND grantee = ANY($1)
     GROUP BY grantee, privilege_type ORDER BY grantee, privilege_type`, [OWNER_ROLES]);
  assert.deepEqual(rows, [
    { grantee: 'braunwork_website_access_admin', privilege_type: 'SELECT',
      cols: ['can_manage_website', 'id', 'is_active', 'role', 'website_access_changed_by',
        'website_access_changed_txid', 'website_access_request_id'] },
    { grantee: 'braunwork_website_access_admin', privilege_type: 'UPDATE',
      cols: ['can_manage_website', 'website_access_changed_by', 'website_access_request_id'] },
  ]);
});

// The 5 W1 tables plus staff_profiles (the only existing table W1 changes).
const W1_RELATIONS = [...W1_TABLES.map((t) => `braunwork_private.${t}`), 'public.staff_profiles'];

// CI-1 scope (corrected 2026-12-09, before the first run): Migration A, a W1
// prerequisite, also lives in braunwork_private and adds two unrelated
// DEFERRABLE INITIALLY DEFERRED foreign keys (public_inquiry_submissions_inquiry_fk,
// inquiry_confirmation_emails_inquiry_fk), so a schema-wide count would fail.
// W1 only ever switches its checker by name (SET CONSTRAINTS
// braunwork_private.website_operation_complete ...; never ALL), so the check
// is scoped to the W1 relations (A) and guarded by name (B) and by checker
// function (C), the same name-based rule as the migration's own post-check.
test('CI-1 / W-C-a: the only deferrable objects on W1 relations are the 4 website_operation_complete triggers, all ENABLE ALWAYS', async () => {
  // A: deferrable constraints on, or pointing at, a W1 relation. Trigger rows
  // are joined only for constraint triggers (foreign keys have RI triggers too).
  const { rows } = await db.query(`
    SELECT n.nspname, c.conname, c.contype, c.condeferrable, c.condeferred, t.tgenabled,
           t.tgfoid::regprocedure::text AS fn
      FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
      LEFT JOIN pg_trigger t ON t.tgconstraint = c.oid AND c.contype = 't'
     WHERE c.condeferrable
       AND (c.conrelid = ANY($1::regclass[]) OR c.confrelid = ANY($1::regclass[]))`, [W1_RELATIONS]);
  assert.equal(rows.length, 4, JSON.stringify(rows));
  for (const r of rows) {
    assert.deepEqual(
      [r.nspname, r.conname, r.contype, r.condeferred, r.tgenabled, r.fn],
      ['braunwork_private', 'website_operation_complete', 't', false, 'A', 'braunwork_private.website_operation_checker()']);
  }
  // B: nothing else, in any schema, carries the name the W1 functions use in
  // SET CONSTRAINTS; all 4 are on W1 tables.
  const named = await db.query(`
    SELECT n.nspname, c.conrelid::regclass::text AS rel, c.contype
      FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
     WHERE c.conname = 'website_operation_complete' ORDER BY 2`);
  assert.equal(named.rows.length, 4, JSON.stringify(named.rows));
  assert.deepEqual(named.rows.map((r) => r.rel).sort(), [
    'braunwork_private.website_document_versions', 'braunwork_private.website_documents',
    'braunwork_private.website_preview_grants', 'braunwork_private.website_requests']);
  for (const r of named.rows) assert.deepEqual([r.nspname, r.contype], ['braunwork_private', 't'], r.rel);
  // C: the checker function is attached to exactly those 4 triggers.
  const attached = await db.query(`
    SELECT t.tgrelid::regclass::text AS rel, t.tgname
      FROM pg_trigger t WHERE t.tgfoid = 'braunwork_private.website_operation_checker()'::regprocedure`);
  assert.equal(attached.rows.length, 4, JSON.stringify(attached.rows));
  assert.ok(attached.rows.every((r) => r.tgname === 'website_operation_complete'), JSON.stringify(attached.rows));
});

test('RP-1: all 22 W1 triggers are ENABLE ALWAYS; foreign-key triggers stay origin-only', async () => {
  const { rows } = await db.query(`
    SELECT t.tgname, t.tgenabled, t.tgisinternal FROM pg_trigger t
     WHERE t.tgrelid IN (SELECT ('braunwork_private.' || x)::regclass FROM unnest($1::text[]) x
                         UNION SELECT 'public.staff_profiles'::regclass)`, [W1_TABLES]);
  const w1 = rows.filter((r) => !r.tgisinternal && r.tgname !== 'sync_inquiry_assignee_directory');
  assert.equal(w1.length, 22);
  assert.ok(w1.every((r) => r.tgenabled === 'A'));
  assert.ok(rows.filter((r) => r.tgisinternal).every((r) => r.tgenabled === 'O'));
});

test('FK-1: the 13 W1 foreign keys have the designed columns, match type and target unique key', async () => {
  const expected = {
    website_documents_draft_version_fkey: ['s', 'website_versions_doc_key_id_key'],
    website_documents_published_version_fkey: ['s', 'website_versions_doc_key_id_key'],
    website_documents_published_grant_fkey: ['s', 'website_grants_doc_key_id_key'],
    website_documents_draft_request_fkey: ['f', 'website_requests_request_txid_key'],
    website_documents_published_request_fkey: ['f', 'website_requests_request_txid_key'],
    website_versions_restored_from_fkey: ['s', 'website_versions_doc_key_id_key'],
    website_versions_request_fkey: ['f', 'website_requests_request_txid_key'],
    website_grants_version_fkey: ['s', 'website_versions_doc_key_id_key'],
    website_grants_revoked_by_grant_fkey: ['s', 'website_grants_doc_key_id_key'],
    website_grants_created_request_fkey: ['f', 'website_requests_request_txid_key'],
    website_grants_used_request_fkey: ['f', 'website_requests_request_txid_key'],
    website_grants_revoked_request_fkey: ['f', 'website_requests_request_txid_key'],
    website_events_request_fkey: ['s', 'website_requests_request_txid_key'],
  };
  // FK-1 scope (corrected 2026-12-09, before the first run): Migration A adds
  // three foreign keys of its own tables in braunwork_private, so the check
  // covers the foreign keys OF the 5 W1 tables (exactly these 13), and
  // separately requires that no other table has a foreign key INTO them.
  const w1Tables = W1_TABLES.map((t) => `braunwork_private.${t}`);
  const { rows } = await db.query(`
    SELECT c.conname, c.confmatchtype, c.condeferrable, c.confupdtype, c.confdeltype,
           (SELECT conname FROM pg_constraint u WHERE u.conindid = c.conindid AND u.contype IN ('u', 'p')) AS target
      FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
     WHERE c.contype = 'f' AND c.conrelid = ANY($1::regclass[])`, [w1Tables]);
  assert.equal(rows.length, 13, JSON.stringify(rows.map((r) => r.conname)));
  for (const r of rows) {
    assert.ok(expected[r.conname], `unexpected FK ${r.conname}`);
    assert.deepEqual([r.confmatchtype, r.target, r.condeferrable, r.confupdtype, r.confdeltype],
      [...expected[r.conname], false, 'a', 'a'], r.conname);
  }
  const inbound = await db.query(`
    SELECT c.conrelid::regclass::text AS from_table, c.conname
      FROM pg_constraint c
     WHERE c.contype = 'f' AND c.confrelid = ANY($1::regclass[]) AND NOT (c.conrelid = ANY($1::regclass[]))`, [w1Tables]);
  assert.deepEqual(inbound.rows, [], 'no foreign key from another table may point into a W1 table');
});

test('W-R-h: doc_key checks and exactly the two documents', async () => {
  const { rows } = await db.query(
    'SELECT array_agg(doc_key ORDER BY doc_key) AS keys FROM braunwork_private.website_documents');
  assert.deepEqual(rows[0].keys, ['contact', 'footer']);
  const defs = await db.query(`
    SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
     WHERE conname IN ('website_versions_doc_key_check', 'website_grants_doc_key_check',
                       'website_documents_doc_key_check', 'website_documents_pkey') ORDER BY conname`);
  assert.equal(defs.rows.length, 4);
  for (const d of defs.rows.filter((x) => x.conname.endsWith('_check'))) {
    assert.match(d.def, /'contact'.*'footer'/, d.conname);
  }
});

test('W-T1-d: the registry has no defaults, identity or generated columns, and only its 3 triggers', async () => {
  const defaults = await db.query(
    `SELECT count(*)::int AS n FROM pg_attrdef WHERE adrelid = 'braunwork_private.website_requests'::regclass`);
  assert.equal(defaults.rows[0].n, 0);
  const cols = await db.query(`
    SELECT count(*)::int AS n FROM pg_attribute
     WHERE attrelid = 'braunwork_private.website_requests'::regclass AND attnum > 0
       AND (attidentity <> '' OR attgenerated <> '')`);
  assert.equal(cols.rows[0].n, 0);
  const trigs = await db.query(`
    SELECT array_agg(tgname::text ORDER BY tgname) AS names FROM pg_trigger
     WHERE tgrelid = 'braunwork_private.website_requests'::regclass AND NOT tgisinternal`);
  assert.deepEqual(trigs.rows[0].names, ['g0_website_requests_guard', 'gt_website_truncate_guard', 'website_operation_complete']);
});

test('CT-1: the seed versions hold the site’s built-in content, with every field unconfirmed', async () => {
  const { rows } = await db.query(`
    SELECT doc_key, content, unconfirmed_fields FROM braunwork_private.website_document_versions
     WHERE source = 'seed' ORDER BY doc_key`);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].content, { ...builtInSiteContent.contact });
  assert.deepEqual(rows[0].unconfirmed_fields, ['email', 'instagram_handle', 'location', 'phone_e164']);
  assert.deepEqual(rows[1].content, {
    company_name: builtInSiteContent.footer.company_name,
    service_labels: [...builtInSiteContent.footer.service_labels],
  });
  assert.deepEqual(rows[1].unconfirmed_fields, ['company_name', 'service_labels']);
});

test('FP-3: trigger functions cannot be called directly', async () => {
  for (const sig of TRIGGER_FUNCTIONS) {
    const name = sig.replace('()', '');
    // 0A000: trigger functions can only be called as triggers.
    await expectCode(db.query(`SELECT ${name}()`), '0A000', sig);
  }
});

// ---- Step D: privilege matrix, policies, schema USAGE (2026-12-09) ----
// Expected values come from the reviewed migration (section 1 for schema
// USAGE, section 9 for policies and grants), which the consolidated design
// names as the exact SQL of R7 Parts 3-5; the baseline grants come from
// supabase/migrations/20261126000000_baseline_schema.sql.

const [EDITOR, PUBLISHER, ACCESS_ADMIN] = OWNER_ROLES;
// W-RA-c: the three owner roles, service_role, anon, authenticated and PUBLIC.
const PRIVILEGE_SCOPE = [...OWNER_ROLES, 'service_role', 'anon', 'authenticated', 'PUBLIC'];
const W1_COLUMNS = {
  website_requests: ['request_id', 'txid', 'function_name', 'actor_id', 'doc_key', 'target_staff_id',
    'access_new_value', 'new_version_id', 'restore_source_id', 'new_grant_id', 'preview_token_sha256',
    'registered_at', 'db_current_user', 'db_session_user', 'db_role_setting'],
  website_documents: ['doc_key', 'draft_version_id', 'draft_revision', 'draft_updated_by', 'draft_request_id',
    'draft_updated_at', 'draft_changed_txid', 'published_version_id', 'published_generation', 'published_grant_id',
    'published_by', 'published_request_id', 'published_at', 'published_changed_txid'],
  website_document_versions: ['id', 'doc_key', 'content', 'unconfirmed_fields', 'confirmed_fields', 'changed_fields',
    'content_sha256', 'source', 'restored_from', 'created_by', 'request_id', 'created_at', 'created_txid'],
  website_preview_grants: ['id', 'doc_key', 'token_sha256', 'version_id', 'content_sha256', 'draft_revision',
    'created_by', 'created_request_id', 'created_at', 'created_txid', 'expires_at', 'used_by', 'used_request_id',
    'used_at', 'used_txid', 'revoked_by', 'revoked_request_id', 'revoked_at', 'revoked_txid', 'revoked_reason',
    'revoked_by_grant_id'],
  website_security_events: ['id', 'occurred_at', 'txid', 'action', 'subject_table', 'subject_id', 'subject_seq',
    'doc_key', 'version_id', 'actor_id', 'actor_staff_role', 'request_id', 'details', 'db_current_user',
    'db_session_user', 'db_role_setting'],
};
const NEW_STAFF_COLUMNS = ['can_manage_website', 'website_access_changed_txid', 'website_access_changed_by',
  'website_access_request_id'];
const REQUEST_INSERT = ['request_id', 'function_name', 'actor_id', 'doc_key', 'target_staff_id', 'access_new_value',
  'new_version_id', 'restore_source_id', 'new_grant_id', 'preview_token_sha256'];
// Guard-set columns (migration section 9: txid, *_at, *_txid, db_*, and
// content_sha256 on versions). The events table is written only by the
// recorders, so all its columns count.
const GUARD_SET = {
  website_requests: ['txid', 'registered_at', 'db_current_user', 'db_session_user', 'db_role_setting'],
  website_documents: ['draft_updated_at', 'draft_changed_txid', 'published_at', 'published_changed_txid'],
  website_document_versions: ['content_sha256', 'created_at', 'created_txid'],
  website_preview_grants: ['created_at', 'created_txid', 'expires_at', 'used_at', 'used_txid', 'revoked_at', 'revoked_txid'],
  website_security_events: W1_COLUMNS.website_security_events,
  staff_profiles: ['website_access_changed_txid'],
};
// [table, grantee, privilege, columns]; nothing is grantable.
const EXPECTED_COLUMN_PRIVILEGES = [
  ...OWNER_ROLES.map((role) => ['website_requests', role, 'INSERT', REQUEST_INSERT]),
  ['website_documents', EDITOR, 'SELECT', W1_COLUMNS.website_documents],
  ['website_documents', PUBLISHER, 'SELECT', W1_COLUMNS.website_documents],
  ['website_documents', EDITOR, 'UPDATE', ['draft_version_id', 'draft_revision', 'draft_updated_by', 'draft_request_id']],
  ['website_documents', PUBLISHER, 'UPDATE', ['published_version_id', 'published_generation', 'published_grant_id',
    'published_by', 'published_request_id']],
  ['website_document_versions', EDITOR, 'SELECT', W1_COLUMNS.website_document_versions],
  ['website_document_versions', PUBLISHER, 'SELECT', W1_COLUMNS.website_document_versions],
  ['website_document_versions', EDITOR, 'INSERT', ['id', 'doc_key', 'content', 'unconfirmed_fields', 'confirmed_fields',
    'changed_fields', 'source', 'restored_from', 'created_by', 'request_id']],
  ['website_preview_grants', PUBLISHER, 'SELECT', W1_COLUMNS.website_preview_grants],
  ['website_preview_grants', PUBLISHER, 'INSERT', ['id', 'doc_key', 'token_sha256', 'version_id', 'content_sha256',
    'draft_revision', 'created_by', 'created_request_id']],
  ['website_preview_grants', PUBLISHER, 'UPDATE', ['used_by', 'used_request_id', 'revoked_by', 'revoked_request_id',
    'revoked_reason', 'revoked_by_grant_id']],
  ['staff_profiles', ACCESS_ADMIN, 'SELECT', NEW_STAFF_COLUMNS],
  ['staff_profiles', ACCESS_ADMIN, 'UPDATE', ['can_manage_website', 'website_access_changed_by', 'website_access_request_id']],
  // Pre-existing table-level grants on staff_profiles (baseline, not W1) also
  // cover the four new columns: authenticated's SELECT (RLS limits it to the
  // user's own row) and service_role's SELECT, INSERT and UPDATE. The latter
  // includes the guard-set website_access_changed_txid: see
  // GUARD_SET_WRITE_EXCEPTIONS below (Option A, approved 2026-12-09).
  ['staff_profiles', 'authenticated', 'SELECT', NEW_STAFF_COLUMNS],
  ['staff_profiles', 'service_role', 'SELECT', NEW_STAFF_COLUMNS],
  ['staff_profiles', 'service_role', 'INSERT', NEW_STAFF_COLUMNS],
  ['staff_profiles', 'service_role', 'UPDATE', NEW_STAFF_COLUMNS],
];
// [table, grantee, privilege] at table level (role_table_grants).
const EXPECTED_TABLE_GRANTS = [
  ['website_documents', EDITOR, 'SELECT'], ['website_documents', PUBLISHER, 'SELECT'],
  ['website_document_versions', EDITOR, 'SELECT'], ['website_document_versions', PUBLISHER, 'SELECT'],
  ['website_preview_grants', PUBLISHER, 'SELECT'],
  ['staff_profiles', 'authenticated', 'SELECT'],
  ['staff_profiles', 'service_role', 'INSERT'], ['staff_profiles', 'service_role', 'SELECT'],
  ['staff_profiles', 'service_role', 'UPDATE'],
];
// The only write privileges on guard-set columns that may exist (Option A,
// approved 2026-12-09, see PROJECT_DECISIONS.md): service_role's
// pre-existing whole-table INSERT and UPDATE on public.staff_profiles (from
// the baseline; the backend's staff writes use it) also cover the guard-set
// website_access_changed_txid. A column-level REVOKE cannot remove part of a
// table-level grant, and W1 does not change these grants. The privilege
// exists and is reported as such; the protection is G5a, which refuses any
// direct change of the guard-managed values. W-RA-c checks both: the
// privilege is exactly this list, and G5a refuses the change (42501).
const GUARD_SET_WRITE_EXCEPTIONS = [
  'service_role INSERT staff_profiles.website_access_changed_txid',
  'service_role UPDATE staff_profiles.website_access_changed_txid',
];
// Seed staff member from supabase/seed.sql (fake, local only).
const SEED_STAFF_ID = '22222222-2222-4222-8222-222222222222';
const matrixKey = (table, grantee, privilege, grantable, columns) =>
  `${table} | ${grantee} | ${privilege} | grantable ${grantable}${columns ? ` | ${[...columns].sort().join(',')}` : ''}`;

test('W-RA-c / RA-1: the exact privilege matrix of the 5 W1 tables and the 4 new staff_profiles columns', async () => {
  const cols = await db.query(`
    SELECT table_name::text AS t, grantee::text AS g, privilege_type::text AS p, is_grantable::text AS gr,
           array_agg(column_name::text) AS cols
      FROM information_schema.column_privileges
     WHERE grantee::text = ANY($3)
       AND ((table_schema = 'braunwork_private' AND table_name::text = ANY($1))
         OR (table_schema = 'public' AND table_name = 'staff_profiles' AND column_name::text = ANY($2)))
     GROUP BY 1, 2, 3, 4`, [W1_TABLES, NEW_STAFF_COLUMNS, PRIVILEGE_SCOPE]);
  assert.deepEqual(cols.rows.map((r) => matrixKey(r.t, r.g, r.p, r.gr, r.cols)).sort(),
    EXPECTED_COLUMN_PRIVILEGES.map(([t, g, p, c]) => matrixKey(t, g, p, 'NO', c)).sort(), 'column privileges');

  const tables = await db.query(`
    SELECT table_name::text AS t, grantee::text AS g, privilege_type::text AS p, is_grantable::text AS gr
      FROM information_schema.role_table_grants
     WHERE grantee::text = ANY($2)
       AND ((table_schema = 'braunwork_private' AND table_name::text = ANY($1))
         OR (table_schema = 'public' AND table_name = 'staff_profiles'))`, [W1_TABLES, PRIVILEGE_SCOPE]);
  assert.deepEqual(tables.rows.map((r) => matrixKey(r.t, r.g, r.p, r.gr)).sort(),
    EXPECTED_TABLE_GRANTS.map(([t, g, p]) => matrixKey(t, g, p, 'NO')).sort(), 'table privileges');

  // Raw ACLs (independent of information_schema visibility): on the W1 tables
  // and on the new staff_profiles columns nobody else holds any privilege.
  const raw = await db.query(`
    SELECT c.relname::text AS rel, NULL::text AS col,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END AS who
      FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
     WHERE c.oid = ANY($1::regclass[])
    UNION ALL
    SELECT c.relname::text, att.attname::text,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END
      FROM pg_attribute att JOIN pg_class c ON c.oid = att.attrelid
      CROSS JOIN LATERAL aclexplode(att.attacl) a
     WHERE att.attnum > 0 AND NOT att.attisdropped
       AND (att.attrelid = ANY($1::regclass[])
         OR (att.attrelid = 'public.staff_profiles'::regclass AND att.attname::text = ANY($2)))`,
  [W1_TABLES.map((t) => `braunwork_private.${t}`), NEW_STAFF_COLUMNS]);
  const unexpected = raw.rows.filter((r) => (r.rel === 'staff_profiles'
    ? r.who !== ACCESS_ADMIN
    : !['postgres', ...OWNER_ROLES].includes(r.who)));
  assert.deepEqual(unexpected, [], 'raw ACL entries outside the designed roles');

  // Columns set by guards are granted to nobody: no INSERT or UPDATE for
  // anyone in scope, except exactly the documented baseline exception (which
  // must be present, not hidden). SELECT is part of the designed list (RA-3,
  // and the table-level SELECT of the editor and publisher), so it is not a
  // grant in this sense.
  const guardedWrites = cols.rows
    .filter((r) => r.p === 'INSERT' || r.p === 'UPDATE')
    .flatMap((r) => r.cols.filter((c) => GUARD_SET[r.t].includes(c)).map((c) => `${r.g} ${r.p} ${r.t}.${c}`))
    .sort();
  assert.deepEqual(guardedWrites, [...GUARD_SET_WRITE_EXCEPTIONS].sort(),
    'write privileges on guard-set columns: exactly the documented exception');

  // Privilege is not ability: through the service_role path that holds the
  // exception, G5a must refuse every direct change of a guard-managed value
  // (42501). Each attempt is refused and rolled back; nothing is written.
  const seed = await db.query(`
    SELECT role, is_active, can_manage_website, website_access_changed_by, website_access_request_id,
           website_access_changed_txid::text AS changed_txid
      FROM public.staff_profiles WHERE id = $1`, [SEED_STAFF_ID]);
  assert.equal(seed.rows.length, 1, 'the seed staff member exists (supabase/seed.sql)');
  const client = await api();
  try {
    const attempts = [
      ["UPDATE public.staff_profiles SET website_access_changed_txid = '1'::xid8 WHERE id = $1", [SEED_STAFF_ID], 'update txid'],
      ['UPDATE public.staff_profiles SET can_manage_website = true WHERE id = $1', [SEED_STAFF_ID], 'update flag'],
      ['UPDATE public.staff_profiles SET website_access_changed_by = id WHERE id = $1', [SEED_STAFF_ID], 'update changed_by'],
      ['UPDATE public.staff_profiles SET website_access_request_id = gen_random_uuid() WHERE id = $1', [SEED_STAFF_ID], 'update request_id'],
      [`INSERT INTO public.staff_profiles (id, full_name, role, can_manage_inquiries, is_active, website_access_changed_txid)
        VALUES (gen_random_uuid(), 'W-RA-c check', 'staff', false, true, '1'::xid8)`, [], 'insert with txid'],
    ];
    for (const [sql, params, name] of attempts) {
      await inRolledBackTransaction(client, () => expectCode(client.query(sql, params), '42501', `G5a refuses: ${name}`));
    }
  } finally {
    await client.end();
  }
  const seedAfter = await db.query(`
    SELECT role, is_active, can_manage_website, website_access_changed_by, website_access_request_id,
           website_access_changed_txid::text AS changed_txid
      FROM public.staff_profiles WHERE id = $1`, [SEED_STAFF_ID]);
  assert.deepEqual(seedAfter.rows, seed.rows, 'seed staff member unchanged');
});

// pg_policies shows expressions as PostgreSQL deparses them (as in the
// baseline dump, without its quoting). [VERIFY on first run] the exact
// deparsed text; a mismatch is reported, not relaxed.
const EXPECTED_POLICIES = [
  ['braunwork_private', 'website_requests', 'website_requests_editor_insert', 'INSERT', [EDITOR], null,
    "(function_name = ANY (ARRAY['website_save_draft'::text, 'website_discard_draft'::text, 'website_restore_version'::text]))"],
  ['braunwork_private', 'website_requests', 'website_requests_publisher_insert', 'INSERT', [PUBLISHER], null,
    "(function_name = ANY (ARRAY['website_open_preview'::text, 'website_publish'::text]))"],
  ['braunwork_private', 'website_requests', 'website_requests_access_insert', 'INSERT', [ACCESS_ADMIN], null,
    "(function_name = 'admin_set_staff_website_access'::text)"],
  ['braunwork_private', 'website_documents', 'website_documents_select', 'SELECT', [EDITOR, PUBLISHER], 'true', null],
  ['braunwork_private', 'website_documents', 'website_documents_update', 'UPDATE', [EDITOR, PUBLISHER], 'true', 'true'],
  ['braunwork_private', 'website_document_versions', 'website_versions_select', 'SELECT', [EDITOR, PUBLISHER], 'true', null],
  ['braunwork_private', 'website_document_versions', 'website_versions_insert', 'INSERT', [EDITOR], null, 'true'],
  ['braunwork_private', 'website_preview_grants', 'website_grants_select', 'SELECT', [PUBLISHER], 'true', null],
  ['braunwork_private', 'website_preview_grants', 'website_grants_insert', 'INSERT', [PUBLISHER], null, 'true'],
  ['braunwork_private', 'website_preview_grants', 'website_grants_update', 'UPDATE', [PUBLISHER], 'true', 'true'],
  ['public', 'staff_profiles', 'staff_website_access_select', 'SELECT', [ACCESS_ADMIN], 'true', null],
  ['public', 'staff_profiles', 'staff_website_access_update', 'UPDATE', [ACCESS_ADMIN], "(role = 'staff'::text)",
    "((role = 'staff'::text) AND ((NOT can_manage_website) OR is_active))"],
];

test('RA-6: the 12 W1 policies match the designed text exactly; staff_profiles keeps its existing policy', async () => {
  const { rows } = await db.query(`
    SELECT schemaname::text AS schema, tablename::text AS tbl, policyname::text AS name, permissive,
           roles::text[] AS roles, cmd, qual, with_check
      FROM pg_policies
     WHERE (schemaname = 'braunwork_private' AND tablename::text = ANY($1))
        OR (schemaname = 'public' AND tablename = 'staff_profiles')`, [W1_TABLES]);
  const existing = 'Authenticated users can read their own active staff profile';
  const w1 = rows.filter((r) => r.name !== existing).sort((a, b) => (a.name < b.name ? -1 : 1));
  const expected = EXPECTED_POLICIES
    .map(([schema, tbl, name, cmd, roles, qual, check]) => ({
      schema, tbl, name, permissive: 'PERMISSIVE', roles: [...roles].sort(), cmd, qual, with_check: check }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  assert.deepEqual(w1.map((r) => ({ ...r, roles: [...r.roles].sort() })), expected);
  assert.equal(rows.filter((r) => r.name === existing).length, 1, 'the existing staff_profiles policy is still there');
});

test('RA-9: schema USAGE is exactly as listed (owner roles only; no API role in braunwork_private)', async () => {
  for (const schema of ['braunwork_private', 'public']) {
    for (const role of OWNER_ROLES) {
      const { rows } = await db.query(`
        SELECT has_schema_privilege($1::name, $2::text, 'USAGE') AS usage,
               has_schema_privilege($1::name, $2::text, 'CREATE') AS create`,
      [role, schema]);
      assert.deepEqual(rows[0], { usage: true, create: false }, `${role} on ${schema}`);
    }
    const acl = await db.query(`
      SELECT pg_get_userbyid(a.grantee)::text AS who, a.privilege_type, a.is_grantable
        FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a
       WHERE n.nspname = $1 AND pg_get_userbyid(a.grantee)::text = ANY($2)`, [schema, OWNER_ROLES]);
    assert.deepEqual(acl.rows.map((r) => `${r.who} ${r.privilege_type} ${r.is_grantable}`).sort(),
      OWNER_ROLES.map((r) => `${r} USAGE false`).sort(), `${schema}: owner-role ACL entries`);
  }
  for (const role of ['service_role', 'anon', 'authenticated', 'public']) {
    const { rows } = await db.query(`
      SELECT has_schema_privilege($1::name, 'braunwork_private', 'USAGE') AS usage,
             has_schema_privilege($1::name, 'braunwork_private', 'CREATE') AS create`, [role]);
    assert.deepEqual(rows[0], { usage: false, create: false }, `${role} on braunwork_private`);
  }
});

// FP-5 (Revision 7): service_role and authenticated get "permission denied"
// for H1-H6. The SQL grants them only to the owner roles; for H3 Revision 7
// states "service_role no longer has EXECUTE". (An older Revision 6 row, then
// numbered CK-7, allowed H3 for service_role; it was superseded.)
test('FP-5: service_role cannot call the private helpers H1-H6', async () => {
  const client = await api();
  try {
    for (const sql of [
      "SELECT braunwork_private.website_lock_actor('00000000-0000-4000-8000-000000000000')",
      "SELECT braunwork_private.website_read_actor('00000000-0000-4000-8000-000000000000')",
      'SELECT * FROM braunwork_private.website_current_request()',
      "SELECT braunwork_private.website_require_registration('documents','draft','contact',NULL,NULL,NULL)",
      "SELECT braunwork_private.website_content_sha256('{}'::jsonb, '{}'::text[])",
      "SELECT braunwork_private.website_validate_content('contact', '{}'::jsonb)",
    ]) {
      await expectCode(client.query(sql), '42501', sql);
    }
  } finally {
    await client.end();
  }
});
