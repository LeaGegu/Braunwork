-- =====================================================================
-- PROPOSED / NOT APPROVED / NOT APPLIED / NOT TESTED / REFERENCE ONLY
-- Do not run this file against any database until it has been reviewed
-- and explicitly approved. The shared/live database must only ever be
-- changed manually by the project owner, after approval.
--
-- W1 rollback (design baseline, Revision 7 section 8.4). Removes every W1
-- object and returns staff_profiles to facts F1/F8. It DESTROYS all W1
-- data (versions, events, registry, preview grants, staff website flags).
--
-- Before running:
--   1. Backend first: turn off or remove the website routes (the public
--      site falls back to its built-in content).
--   2. Export all W1 data (versions, events, registry, grants, staff
--      website flags). Dropping it loses that data.
--   3. Keep the pre-W1 structure and role exports for the final comparison.
--
-- Run as postgres, in ONE psql session, with -v ON_ERROR_STOP=1, without
-- CASCADE. Dry run: replace the final COMMIT with ROLLBACK.
--
-- Two ordering changes from the R7 8.4 text (reported for review):
--   * documents are dropped before preview grants (documents reference
--     grants through FK-3, so grants cannot be dropped first);
--   * helpers H1-H6 are dropped before the tables (H3 and H4 return the
--     website_requests row type, so that table cannot be dropped first).
-- The owner-role functions are dropped while temporarily acting as their
-- owner role, because postgres is not their owner and is not a superuser.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- =====================================================================
-- 0. PREFLIGHT (read-only)
-- =====================================================================
DO $preflight$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_item     text;
BEGIN
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'must run as postgres'::text;
  END IF;
  FOREACH v_item IN ARRAY ARRAY['braunwork_website_editor', 'braunwork_website_publisher',
                                'braunwork_website_access_admin'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles AS r WHERE r.rolname = v_item) THEN
      v_problems := v_problems || ('role missing: ' || v_item);
    END IF;
  END LOOP;
  FOREACH v_item IN ARRAY ARRAY['website_requests', 'website_document_versions',
      'website_preview_grants', 'website_documents', 'website_security_events'] LOOP
    IF pg_catalog.to_regclass('braunwork_private.' || v_item) IS NULL THEN
      v_problems := v_problems || ('table missing: ' || v_item);
    END IF;
  END LOOP;
  -- Owner roles must own nothing except the 11 W1 API/read functions.
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class AS c
    WHERE c.relowner IN (SELECT r.oid FROM pg_catalog.pg_roles AS r
                         WHERE r.rolname LIKE 'braunwork\_website\_%')) THEN
    v_problems := v_problems || 'an owner role owns a relation'::text;
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc AS p
      WHERE p.proowner IN (SELECT r.oid FROM pg_catalog.pg_roles AS r
                           WHERE r.rolname LIKE 'braunwork\_website\_%')) <> 11 THEN
    v_problems := v_problems || 'owner roles do not own exactly the 11 W1 functions'::text;
  END IF;
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W1 rollback preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

-- =====================================================================
-- 1. Drop the 5 staff_profiles triggers
-- =====================================================================
DROP TRIGGER g5a_staff_website_guard          ON public.staff_profiles;
DROP TRIGGER g5b_staff_website_identity_guard ON public.staff_profiles;
DROP TRIGGER g5d_staff_website_delete_guard   ON public.staff_profiles;
DROP TRIGGER r4_staff_website_record          ON public.staff_profiles;
DROP TRIGGER r5_staff_website_delete_record   ON public.staff_profiles;

-- =====================================================================
-- 2. Drop the 2 staff_profiles policies
-- =====================================================================
DROP POLICY staff_website_access_select ON public.staff_profiles;
DROP POLICY staff_website_access_update ON public.staff_profiles;

-- =====================================================================
-- 3. Revoke the access-admin column privileges on staff_profiles
-- =====================================================================
REVOKE SELECT (id, role, is_active, can_manage_website, website_access_changed_by,
               website_access_request_id, website_access_changed_txid)
  ON public.staff_profiles FROM braunwork_website_access_admin;
REVOKE UPDATE (can_manage_website, website_access_changed_by, website_access_request_id)
  ON public.staff_profiles FROM braunwork_website_access_admin;

-- =====================================================================
-- 4. Drop the 11 API and read functions, acting as their owner role
--    (temporary SET-only membership, removed again below).
-- =====================================================================
DO $temp_access$
DECLARE
  v_role text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['braunwork_website_editor', 'braunwork_website_publisher',
                                'braunwork_website_access_admin'] LOOP
    IF pg_catalog.pg_has_role(current_user, v_role, 'SET') THEN
      PERFORM pg_catalog.set_config('braunwork.w1rb_revoke_member_' || v_role, 'off', true);
    ELSE
      EXECUTE pg_catalog.format('GRANT %I TO %I WITH INHERIT FALSE, SET TRUE', v_role, current_user);
      PERFORM pg_catalog.set_config('braunwork.w1rb_revoke_member_' || v_role, 'on', true);
    END IF;
  END LOOP;
END
$temp_access$;

SET LOCAL ROLE braunwork_website_editor;
DROP FUNCTION public.website_save_draft(uuid, text, integer, jsonb, text[], uuid);
DROP FUNCTION public.website_restore_version(uuid, text, uuid, integer, uuid);
DROP FUNCTION public.website_discard_draft(uuid, text, integer, uuid);
DROP FUNCTION public.website_get_published();
DROP FUNCTION public.website_admin_list_documents(uuid);
DROP FUNCTION public.website_admin_get_document(uuid, text);
DROP FUNCTION public.website_list_versions(uuid, text, integer, uuid);
DROP FUNCTION public.website_get_version(uuid, uuid);
RESET ROLE;

SET LOCAL ROLE braunwork_website_publisher;
DROP FUNCTION public.website_open_preview(uuid, text, integer, uuid);
DROP FUNCTION public.website_publish(uuid, text, text, uuid);
RESET ROLE;

SET LOCAL ROLE braunwork_website_access_admin;
DROP FUNCTION public.admin_set_staff_website_access(uuid, uuid, boolean, uuid);
RESET ROLE;

DO $temp_access_end$
DECLARE
  v_role text;
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Role was not reset to postgres.';
  END IF;
  FOREACH v_role IN ARRAY ARRAY['braunwork_website_editor', 'braunwork_website_publisher',
                                'braunwork_website_access_admin'] LOOP
    IF pg_catalog.current_setting('braunwork.w1rb_revoke_member_' || v_role) = 'on' THEN
      EXECUTE pg_catalog.format('REVOKE %I FROM %I GRANTED BY %I', v_role, current_user, current_user);
    END IF;
  END LOOP;
END
$temp_access_end$;

-- =====================================================================
-- 5. Drop the 17 private-table triggers, then the 15 trigger functions
-- =====================================================================
DROP TRIGGER g0_website_requests_guard   ON braunwork_private.website_requests;
DROP TRIGGER gt_website_truncate_guard   ON braunwork_private.website_requests;
DROP TRIGGER website_operation_complete  ON braunwork_private.website_requests;
DROP TRIGGER g1_website_documents_guard  ON braunwork_private.website_documents;
DROP TRIGGER gt_website_truncate_guard   ON braunwork_private.website_documents;
DROP TRIGGER r1_website_documents_record ON braunwork_private.website_documents;
DROP TRIGGER website_operation_complete  ON braunwork_private.website_documents;
DROP TRIGGER g2_website_versions_guard   ON braunwork_private.website_document_versions;
DROP TRIGGER gt_website_truncate_guard   ON braunwork_private.website_document_versions;
DROP TRIGGER r2_website_versions_record  ON braunwork_private.website_document_versions;
DROP TRIGGER website_operation_complete  ON braunwork_private.website_document_versions;
DROP TRIGGER g3_website_grants_guard     ON braunwork_private.website_preview_grants;
DROP TRIGGER gt_website_truncate_guard   ON braunwork_private.website_preview_grants;
DROP TRIGGER r3_website_grants_record    ON braunwork_private.website_preview_grants;
DROP TRIGGER website_operation_complete  ON braunwork_private.website_preview_grants;
DROP TRIGGER g4_website_events_guard     ON braunwork_private.website_security_events;
DROP TRIGGER gt_website_truncate_guard   ON braunwork_private.website_security_events;

DROP FUNCTION braunwork_private.website_requests_guard();
DROP FUNCTION braunwork_private.website_truncate_guard();
DROP FUNCTION braunwork_private.website_documents_guard();
DROP FUNCTION braunwork_private.website_versions_guard();
DROP FUNCTION braunwork_private.website_grants_guard();
DROP FUNCTION braunwork_private.website_events_guard();
DROP FUNCTION braunwork_private.staff_website_guard();
DROP FUNCTION braunwork_private.staff_website_identity_guard();
DROP FUNCTION braunwork_private.staff_website_delete_guard();
DROP FUNCTION braunwork_private.website_documents_record();
DROP FUNCTION braunwork_private.website_versions_record();
DROP FUNCTION braunwork_private.website_grants_record();
DROP FUNCTION braunwork_private.staff_website_record();
DROP FUNCTION braunwork_private.staff_website_delete_record();
DROP FUNCTION braunwork_private.website_operation_checker();

-- =====================================================================
-- 6. Drop helpers H1-H6 (before the tables: H3/H4 use the registry row type)
-- =====================================================================
DROP FUNCTION braunwork_private.website_lock_actor(uuid);
DROP FUNCTION braunwork_private.website_read_actor(uuid);
DROP FUNCTION braunwork_private.website_require_registration(text, text, text, uuid, uuid, uuid);
DROP FUNCTION braunwork_private.website_current_request();
DROP FUNCTION braunwork_private.website_content_sha256(jsonb, text[]);
DROP FUNCTION braunwork_private.website_validate_content(text, jsonb);

-- =====================================================================
-- 7. Drop the 5 private tables in dependency order (their policies,
--    indexes and foreign keys go with them)
-- =====================================================================
DROP TABLE braunwork_private.website_security_events;
DROP TABLE braunwork_private.website_documents;
DROP TABLE braunwork_private.website_preview_grants;
DROP TABLE braunwork_private.website_document_versions;
DROP TABLE braunwork_private.website_requests;

-- =====================================================================
-- 8. Drop the staff_profiles CHECKs, index and columns
-- =====================================================================
ALTER TABLE public.staff_profiles
  DROP CONSTRAINT staff_website_flag_scope,
  DROP CONSTRAINT staff_website_meta_pair,
  DROP CONSTRAINT staff_website_meta_txid,
  DROP CONSTRAINT staff_website_flag_granter;
DROP INDEX public.staff_profiles_website_changed_txid_idx;
ALTER TABLE public.staff_profiles
  DROP COLUMN can_manage_website,
  DROP COLUMN website_access_changed_txid,
  DROP COLUMN website_access_changed_by,
  DROP COLUMN website_access_request_id;

-- =====================================================================
-- 9. Revoke schema USAGE and drop the 3 roles (they must own nothing)
-- =====================================================================
REVOKE USAGE ON SCHEMA braunwork_private
  FROM braunwork_website_editor, braunwork_website_publisher, braunwork_website_access_admin;
REVOKE USAGE ON SCHEMA public
  FROM braunwork_website_editor, braunwork_website_publisher, braunwork_website_access_admin;
DROP ROLE braunwork_website_editor;
DROP ROLE braunwork_website_publisher;
DROP ROLE braunwork_website_access_admin;

-- =====================================================================
-- 10. POST-CHECKS (before COMMIT). Then compare the structure and role
--     exports with the pre-W1 exports (outside this script).
-- =====================================================================
DO $postcheck$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_cols     text[];
  v_trigs    text[];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles AS r WHERE r.rolname LIKE 'braunwork\_website\_%') THEN
    v_problems := v_problems || 'a W1 role still exists'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c
             JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
             WHERE n.nspname = 'braunwork_private' AND c.relname LIKE 'website\_%') THEN
    v_problems := v_problems || 'a W1 table or index still exists'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p
             JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
             WHERE (n.nspname = 'braunwork_private' AND (p.proname LIKE 'website\_%' OR p.proname LIKE 'staff\_website\_%'))
                OR (n.nspname = 'public' AND (p.proname LIKE 'website\_%' OR p.proname = 'admin_set_staff_website_access'))) THEN
    v_problems := v_problems || 'a W1 function still exists'::text;
  END IF;
  SELECT pg_catalog.array_agg(a.attname::text ORDER BY a.attname) INTO v_cols
  FROM pg_catalog.pg_attribute AS a
  WHERE a.attrelid = 'public.staff_profiles'::pg_catalog.regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_cols IS DISTINCT FROM ARRAY['can_manage_inquiries', 'created_at', 'full_name',
                                   'id', 'is_active', 'role']::text[] THEN
    v_problems := v_problems || 'staff_profiles columns differ from F1'::text;
  END IF;
  SELECT pg_catalog.array_agg(t.tgname::text ORDER BY t.tgname) INTO v_trigs
  FROM pg_catalog.pg_trigger AS t
  WHERE t.tgrelid = 'public.staff_profiles'::pg_catalog.regclass AND NOT t.tgisinternal;
  IF v_trigs IS DISTINCT FROM ARRAY['sync_inquiry_assignee_directory']::text[] THEN
    v_problems := v_problems || 'staff_profiles triggers differ from F8'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_policies AS p
             WHERE p.schemaname = 'public' AND p.tablename = 'staff_profiles'
               AND p.policyname LIKE 'staff\_website\_%') THEN
    v_problems := v_problems || 'a W1 staff_profiles policy still exists'::text;
  END IF;
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W1 rollback post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
