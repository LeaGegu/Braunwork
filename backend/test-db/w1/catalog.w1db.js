// W1 local database tests: read-only catalog checks. NOT YET RUN.
// Covers FP-1, FP-2, FP-3, FP-5, RA-4, RA-5, RA-8, CI-1, FK-1, RP-1, W-C-a,
// W-R-e, W-R-h, W-T1-d, W-RA-b and CT-1. Nothing here writes data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { builtInSiteContent } from '../../../src/data/siteContent.js';
import { admin, api, expectCode, requireW1 } from './helpers.js';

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
