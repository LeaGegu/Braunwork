-- =====================================================================
-- PROPOSED / NOT APPROVED / NOT APPLIED / NOT TESTED
-- Do not run this file against any database until it has been reviewed
-- and explicitly approved. The shared/live database must only ever be
-- changed manually by the project owner, after approval, and only after
-- Migration A (backend/sql/public_inquiry_idempotency.sql) is applied there.
--
-- W1: Website CMS Foundation (Contact and Footer), Option A.
-- Source of truth: the consolidated W1 design baseline (Revision 7 Parts
-- 3-5, Revision 8 section 6, Revision 8.1 section 3, Revision 7 section
-- 8.2), accepted 2026-11-30. Section numbers in comments refer to it.
--
-- Run as postgres, in ONE psql session, with -v ON_ERROR_STOP=1, never
-- through `supabase db push`. Dry run: replace the final COMMIT with
-- ROLLBACK.
--
-- Prerequisite: the postgres role must have BYPASSRLS. The five W1 tables
-- use FORCE ROW LEVEL SECURITY and the postgres-owned SECURITY DEFINER
-- functions have no policies; this script only verifies the attribute
-- (preflight and post-check) and never grants or changes it.
--
-- Limitation (Option A, verbatim from the design):
-- PostgreSQL trusts the actor ID supplied by the backend. It verifies that
-- the ID belongs to an active staff member with the required permission,
-- but it cannot prove which human started the request. Anyone able to call
-- these functions as service_role (the backend, anyone holding the
-- service-role key, or anyone with a direct authenticator or postgres
-- database login) can act as any active admin, and the audit record will
-- name that admin. Audit records show the actor the backend asserted and
-- the database path used; they do not prove human identity.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- =====================================================================
-- 0. PREFLIGHT (read-only; R7 8.2 step 1). Any problem aborts first.
-- =====================================================================
DO $preflight$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_staff    oid;
  v_cols     text[];
  v_trigs    text[];
  v_item     text;
BEGIN
  IF pg_catalog.current_setting('server_version_num')::integer < 160000 THEN
    RAISE EXCEPTION 'PostgreSQL 16 or newer is required.';
  END IF;

  -- Trigger functions must be owned by postgres (G4 checks current_user).
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'must run as postgres'::text;
  END IF;
  IF NOT (SELECT r.rolcreaterole FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    v_problems := v_problems || 'current role lacks CREATEROLE'::text;
  END IF;
  -- Required: W1 tables use FORCE RLS and postgres-owned DEFINER functions
  -- have no policies. Verified only; never granted here.
  IF (SELECT r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'postgres') IS NOT TRUE THEN
    v_problems := v_problems || 'role postgres lacks BYPASSRLS (required: W1 tables use FORCE RLS and the postgres-owned DEFINER functions have no policies)'::text;
  END IF;
  -- The creator's automatic membership in new roles must not include
  -- INHERIT or SET (design: no role can act as an owner role afterwards).
  IF pg_catalog.current_setting('createrole_self_grant') <> '' THEN
    v_problems := v_problems || 'createrole_self_grant is not empty'::text;
  END IF;

  IF pg_catalog.to_regnamespace('braunwork_private') IS NULL THEN
    v_problems := v_problems || 'schema braunwork_private is missing'::text;
  END IF;
  FOREACH v_item IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'authenticator'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles AS r WHERE r.rolname = v_item) THEN
      v_problems := v_problems || ('role missing: ' || v_item);
    END IF;
  END LOOP;

  -- No W1 object may exist yet.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles AS r WHERE r.rolname LIKE 'braunwork\_website\_%') THEN
    v_problems := v_problems || 'a braunwork_website_* role already exists'::text;
  END IF;
  FOREACH v_item IN ARRAY ARRAY['website_requests', 'website_document_versions',
      'website_preview_grants', 'website_documents', 'website_security_events'] LOOP
    IF pg_catalog.to_regclass('braunwork_private.' || v_item) IS NOT NULL THEN
      v_problems := v_problems || ('table already exists: ' || v_item);
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE (n.nspname = 'braunwork_private' AND p.proname IN (
             'website_lock_actor', 'website_read_actor', 'website_current_request',
             'website_require_registration', 'website_content_sha256', 'website_validate_content',
             'website_requests_guard', 'website_truncate_guard', 'website_documents_guard',
             'website_versions_guard', 'website_grants_guard', 'website_events_guard',
             'staff_website_guard', 'staff_website_identity_guard', 'staff_website_delete_guard',
             'website_documents_record', 'website_versions_record', 'website_grants_record',
             'staff_website_record', 'staff_website_delete_record', 'website_operation_checker'))
       OR (n.nspname = 'public' AND p.proname IN (
             'website_save_draft', 'website_restore_version', 'website_discard_draft',
             'website_open_preview', 'website_publish', 'admin_set_staff_website_access',
             'website_get_published', 'website_admin_list_documents', 'website_admin_get_document',
             'website_list_versions', 'website_get_version'))) THEN
    v_problems := v_problems || 'a W1 function already exists'::text;
  END IF;

  -- staff_profiles must match facts F1 and F8.
  v_staff := pg_catalog.to_regclass('public.staff_profiles');
  IF v_staff IS NULL THEN
    v_problems := v_problems || 'public.staff_profiles is missing'::text;
  ELSE
    IF (SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = v_staff)
       <> (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'postgres') THEN
      v_problems := v_problems || 'staff_profiles is not owned by postgres'::text;
    END IF;
    IF NOT (SELECT c.relrowsecurity AND NOT c.relforcerowsecurity
            FROM pg_catalog.pg_class AS c WHERE c.oid = v_staff) THEN
      v_problems := v_problems || 'staff_profiles RLS is not ENABLE-without-FORCE'::text;
    END IF;
    SELECT pg_catalog.array_agg(a.attname::text ORDER BY a.attname) INTO v_cols
    FROM pg_catalog.pg_attribute AS a
    WHERE a.attrelid = v_staff AND a.attnum > 0 AND NOT a.attisdropped;
    IF v_cols IS DISTINCT FROM ARRAY['can_manage_inquiries', 'created_at', 'full_name',
                                     'id', 'is_active', 'role']::text[] THEN
      v_problems := v_problems || ('staff_profiles columns differ from F1: ' || pg_catalog.array_to_string(v_cols, ','));
    END IF;
    SELECT pg_catalog.array_agg(t.tgname::text ORDER BY t.tgname) INTO v_trigs
    FROM pg_catalog.pg_trigger AS t
    WHERE t.tgrelid = v_staff AND NOT t.tgisinternal;
    IF v_trigs IS DISTINCT FROM ARRAY['sync_inquiry_assignee_directory']::text[] THEN
      v_problems := v_problems || ('staff_profiles triggers differ from F8: ' || COALESCE(pg_catalog.array_to_string(v_trigs, ','), 'none'));
    END IF;
  END IF;

  -- Migration A must be applied first (decision D8.3-1): its seven objects.
  IF pg_catalog.to_regclass('braunwork_private.public_inquiry_submissions') IS NULL
     OR pg_catalog.to_regclass('braunwork_private.inquiry_confirmation_emails') IS NULL
     OR pg_catalog.to_regprocedure('public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text)') IS NULL
     OR pg_catalog.to_regprocedure('public.claim_inquiry_confirmations(integer, integer, text)') IS NULL
     OR pg_catalog.to_regprocedure('public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text)') IS NULL
     OR pg_catalog.to_regprocedure('public.purge_public_inquiry_submissions(integer)') IS NULL
     OR pg_catalog.to_regprocedure('public.get_inquiry_confirmation_status(uuid)') IS NULL THEN
    v_problems := v_problems || 'Migration A objects are not all present'::text;
  END IF;

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W1 preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

-- =====================================================================
-- 1. Roles and schema use (R7 3.1)
-- =====================================================================
CREATE ROLE braunwork_website_editor       NOLOGIN NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE braunwork_website_publisher    NOLOGIN NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE braunwork_website_access_admin NOLOGIN NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;

GRANT USAGE ON SCHEMA braunwork_private
  TO braunwork_website_editor, braunwork_website_publisher, braunwork_website_access_admin;
GRANT USAGE ON SCHEMA public
  TO braunwork_website_editor, braunwork_website_publisher, braunwork_website_access_admin;

-- =====================================================================
-- 2. Tables (R7 3.2)
-- =====================================================================
CREATE TABLE braunwork_private.website_requests (
  request_id           uuid        NOT NULL,
  txid                 xid8        NOT NULL,
  function_name        text        NOT NULL,
  actor_id             uuid        NOT NULL,
  doc_key              text,
  target_staff_id      uuid,
  access_new_value     boolean,
  new_version_id       uuid,
  restore_source_id    uuid,
  new_grant_id         uuid,
  preview_token_sha256 bytea,
  registered_at        timestamptz NOT NULL,
  db_current_user      name        NOT NULL,
  db_session_user      name        NOT NULL,
  db_role_setting      text        NOT NULL,
  CONSTRAINT website_requests_pkey PRIMARY KEY (request_id),
  CONSTRAINT website_requests_txid_key UNIQUE (txid),
  CONSTRAINT website_requests_request_txid_key UNIQUE (request_id, txid),
  CONSTRAINT website_requests_function_check CHECK (function_name IN (
    'website_save_draft', 'website_discard_draft', 'website_restore_version',
    'website_open_preview', 'website_publish', 'admin_set_staff_website_access')),
  CONSTRAINT website_requests_doc_key_check CHECK (doc_key IS NULL OR doc_key IN ('contact', 'footer')),
  CONSTRAINT website_requests_token_len_check CHECK (preview_token_sha256 IS NULL OR octet_length(preview_token_sha256) = 32),
  CONSTRAINT website_requests_intent_shape CHECK (
       (function_name = 'website_save_draft'
        AND doc_key IS NOT NULL AND new_version_id IS NOT NULL
        AND target_staff_id IS NULL AND access_new_value IS NULL AND restore_source_id IS NULL
        AND new_grant_id IS NULL AND preview_token_sha256 IS NULL)
    OR (function_name = 'website_restore_version'
        AND doc_key IS NOT NULL AND new_version_id IS NOT NULL AND restore_source_id IS NOT NULL
        AND target_staff_id IS NULL AND access_new_value IS NULL
        AND new_grant_id IS NULL AND preview_token_sha256 IS NULL)
    OR (function_name = 'website_discard_draft'
        AND doc_key IS NOT NULL
        AND new_version_id IS NULL AND restore_source_id IS NULL AND target_staff_id IS NULL
        AND access_new_value IS NULL AND new_grant_id IS NULL AND preview_token_sha256 IS NULL)
    OR (function_name = 'website_open_preview'
        AND doc_key IS NOT NULL AND new_grant_id IS NOT NULL AND preview_token_sha256 IS NOT NULL
        AND new_version_id IS NULL AND restore_source_id IS NULL
        AND target_staff_id IS NULL AND access_new_value IS NULL)
    OR (function_name = 'website_publish'
        AND doc_key IS NOT NULL AND preview_token_sha256 IS NOT NULL
        AND new_grant_id IS NULL AND new_version_id IS NULL AND restore_source_id IS NULL
        AND target_staff_id IS NULL AND access_new_value IS NULL)
    OR (function_name = 'admin_set_staff_website_access'
        AND doc_key IS NULL AND target_staff_id IS NOT NULL AND access_new_value IS NOT NULL
        AND new_version_id IS NULL AND restore_source_id IS NULL
        AND new_grant_id IS NULL AND preview_token_sha256 IS NULL))
);

CREATE TABLE braunwork_private.website_document_versions (
  id                 uuid        NOT NULL,
  doc_key            text        NOT NULL,
  content            jsonb       NOT NULL,
  unconfirmed_fields text[]      NOT NULL,
  confirmed_fields   text[]      NOT NULL,
  changed_fields     text[]      NOT NULL,
  content_sha256     bytea       NOT NULL,
  source             text        NOT NULL,
  restored_from      uuid,
  created_by         uuid,
  request_id         uuid,
  created_at         timestamptz NOT NULL,
  created_txid       xid8,
  CONSTRAINT website_versions_pkey PRIMARY KEY (id),
  CONSTRAINT website_versions_doc_key_id_key UNIQUE (doc_key, id),
  CONSTRAINT website_versions_doc_key_check CHECK (doc_key IN ('contact', 'footer')),
  CONSTRAINT website_versions_source_check CHECK (source IN ('seed', 'draft', 'restore')),
  CONSTRAINT website_versions_seed_check CHECK (                                       -- CK-V1
        (source = 'seed') = (request_id IS NULL)
    AND (source = 'seed') = (created_by IS NULL)
    AND (source = 'seed') = (created_txid IS NULL)),
  CONSTRAINT website_versions_restore_check CHECK ((source = 'restore') = (restored_from IS NOT NULL)),  -- CK-V2
  CONSTRAINT website_versions_self_check CHECK (restored_from IS DISTINCT FROM id),     -- CK-V3
  CONSTRAINT website_versions_fields_check CHECK (                                      -- CK-V4
        unconfirmed_fields <@ (CASE doc_key WHEN 'contact'
                                 THEN ARRAY['email', 'instagram_handle', 'location', 'phone_e164']
                                 ELSE ARRAY['company_name', 'service_labels'] END)
    AND confirmed_fields   <@ (CASE doc_key WHEN 'contact'
                                 THEN ARRAY['email', 'instagram_handle', 'location', 'phone_e164']
                                 ELSE ARRAY['company_name', 'service_labels'] END)
    AND changed_fields     <@ (CASE doc_key WHEN 'contact'
                                 THEN ARRAY['email', 'instagram_handle', 'location', 'phone_e164']
                                 ELSE ARRAY['company_name', 'service_labels'] END)),
  CONSTRAINT website_versions_disjoint_check CHECK (NOT (unconfirmed_fields && confirmed_fields)),  -- CK-V5
  CONSTRAINT website_versions_hash_len_check CHECK (octet_length(content_sha256) = 32)  -- CK-V6
);

CREATE TABLE braunwork_private.website_preview_grants (
  id                  uuid        NOT NULL,
  doc_key             text        NOT NULL,
  token_sha256        bytea       NOT NULL,
  version_id          uuid        NOT NULL,
  content_sha256      bytea       NOT NULL,
  draft_revision      integer     NOT NULL,
  created_by          uuid        NOT NULL,
  created_request_id  uuid        NOT NULL,
  created_at          timestamptz NOT NULL,
  created_txid        xid8        NOT NULL,
  expires_at          timestamptz NOT NULL,
  used_by             uuid,
  used_request_id     uuid,
  used_at             timestamptz,
  used_txid           xid8,
  revoked_by          uuid,
  revoked_request_id  uuid,
  revoked_at          timestamptz,
  revoked_txid        xid8,
  revoked_reason      text,
  revoked_by_grant_id uuid,
  CONSTRAINT website_grants_pkey PRIMARY KEY (id),
  CONSTRAINT website_grants_doc_key_id_key UNIQUE (doc_key, id),
  CONSTRAINT website_grants_token_key UNIQUE (token_sha256),
  CONSTRAINT website_grants_doc_key_check CHECK (doc_key IN ('contact', 'footer')),
  CONSTRAINT website_grants_hash_len_check CHECK (octet_length(token_sha256) = 32 AND octet_length(content_sha256) = 32),
  CONSTRAINT website_grants_revision_check CHECK (draft_revision >= 0),
  CONSTRAINT website_grants_expiry_check CHECK (expires_at - created_at = interval '30 minutes'),
  CONSTRAINT website_grants_use_group_check CHECK (
        (used_by IS NULL) = (used_request_id IS NULL)
    AND (used_by IS NULL) = (used_at IS NULL)
    AND (used_by IS NULL) = (used_txid IS NULL)),
  CONSTRAINT website_grants_revoke_group_check CHECK (
        (revoked_by IS NULL) = (revoked_request_id IS NULL)
    AND (revoked_by IS NULL) = (revoked_at IS NULL)
    AND (revoked_by IS NULL) = (revoked_txid IS NULL)
    AND (revoked_by IS NULL) = (revoked_reason IS NULL)
    AND (revoked_by IS NULL) = (revoked_by_grant_id IS NULL)),
  CONSTRAINT website_grants_final_check CHECK (used_by IS NULL OR revoked_by IS NULL),
  CONSTRAINT website_grants_used_by_check CHECK (used_by IS NULL OR used_by = created_by),
  CONSTRAINT website_grants_reason_check CHECK (
    revoked_reason IS NULL OR revoked_reason IN ('superseded_by_preview', 'superseded_by_publish')),
  CONSTRAINT website_grants_not_self_check CHECK (revoked_by_grant_id IS DISTINCT FROM id)
);

CREATE TABLE braunwork_private.website_documents (
  doc_key                text        NOT NULL,
  draft_version_id       uuid        NOT NULL,
  draft_revision         integer     NOT NULL,
  draft_updated_by       uuid,
  draft_request_id       uuid,
  draft_updated_at       timestamptz,
  draft_changed_txid     xid8,
  published_version_id   uuid        NOT NULL,
  published_generation   integer     NOT NULL,
  published_grant_id     uuid,
  published_by           uuid,
  published_request_id   uuid,
  published_at           timestamptz,
  published_changed_txid xid8,
  CONSTRAINT website_documents_pkey PRIMARY KEY (doc_key),
  CONSTRAINT website_documents_doc_key_check CHECK (doc_key IN ('contact', 'footer')),
  CONSTRAINT website_documents_counters_check CHECK (draft_revision >= 0 AND published_generation >= 0),
  CONSTRAINT website_documents_seed_draft_check CHECK ((draft_revision = 0) = (draft_request_id IS NULL)),       -- CK-D1
  CONSTRAINT website_documents_draft_group_check CHECK (                                                      -- CK-D2
        (draft_request_id IS NULL) = (draft_updated_by IS NULL)
    AND (draft_request_id IS NULL) = (draft_updated_at IS NULL)
    AND (draft_request_id IS NULL) = (draft_changed_txid IS NULL)),
  CONSTRAINT website_documents_seed_pub_check CHECK ((published_generation = 0) = (published_grant_id IS NULL)),  -- CK-D3
  CONSTRAINT website_documents_pub_group_check CHECK (                                                        -- CK-D4
        (published_grant_id IS NULL) = (published_by IS NULL)
    AND (published_grant_id IS NULL) = (published_request_id IS NULL)
    AND (published_grant_id IS NULL) = (published_at IS NULL)
    AND (published_grant_id IS NULL) = (published_changed_txid IS NULL))
);

CREATE TABLE braunwork_private.website_security_events (
  id               bigint      GENERATED ALWAYS AS IDENTITY,
  occurred_at      timestamptz NOT NULL,
  txid             xid8        NOT NULL,
  action           text        NOT NULL,
  subject_table    text        NOT NULL,
  subject_id       text        NOT NULL,
  subject_seq      integer,
  doc_key          text,
  version_id       uuid,
  actor_id         uuid,
  actor_staff_role text,
  request_id       uuid,
  details          jsonb       NOT NULL,
  db_current_user  name        NOT NULL,
  db_session_user  name        NOT NULL,
  db_role_setting  text        NOT NULL,
  CONSTRAINT website_events_pkey PRIMARY KEY (id),
  CONSTRAINT website_events_action_check CHECK (action IN (
    'seed', 'version_created', 'draft_saved', 'draft_discarded', 'version_restored',
    'preview_opened', 'preview_used', 'preview_revoked', 'published',
    'access_granted', 'access_revoked', 'access_auto_reset')),
  CONSTRAINT website_events_subject_check CHECK (subject_table IN ('document', 'version', 'grant', 'staff')),
  CONSTRAINT website_events_doc_key_check CHECK (doc_key IS NULL OR doc_key IN ('contact', 'footer')),
  CONSTRAINT website_events_request_check CHECK ((action IN ('seed', 'access_auto_reset')) = (request_id IS NULL)),  -- CK-E1
  CONSTRAINT website_events_actor_check CHECK (                                                                  -- CK-E2
        (request_id IS NULL) = (actor_id IS NULL)
    AND (actor_id IS NULL) = (actor_staff_role IS NULL)),
  CONSTRAINT website_events_seq_check CHECK (
        (subject_table = 'staff') = (subject_seq IS NOT NULL)
    AND (subject_seq IS NULL OR subject_seq >= 1)),
  CONSTRAINT website_events_staff_actions_check CHECK (
    (subject_table = 'staff') = (action IN ('access_granted', 'access_revoked', 'access_auto_reset'))),
  CONSTRAINT website_events_parity_check CHECK (
    subject_seq IS NULL OR ((subject_seq % 2 = 1) = (action = 'access_granted'))),
  CONSTRAINT website_events_details_check CHECK (jsonb_typeof(details) = 'object')
);

-- =====================================================================
-- 3. Foreign keys FK-1 to FK-13 and indexes (R7 3.3; new index R8 6)
-- =====================================================================
ALTER TABLE braunwork_private.website_documents
  ADD CONSTRAINT website_documents_draft_version_fkey            -- FK-1
    FOREIGN KEY (doc_key, draft_version_id)
    REFERENCES braunwork_private.website_document_versions (doc_key, id) MATCH SIMPLE,
  ADD CONSTRAINT website_documents_published_version_fkey        -- FK-2
    FOREIGN KEY (doc_key, published_version_id)
    REFERENCES braunwork_private.website_document_versions (doc_key, id) MATCH SIMPLE,
  ADD CONSTRAINT website_documents_published_grant_fkey          -- FK-3
    FOREIGN KEY (doc_key, published_grant_id)
    REFERENCES braunwork_private.website_preview_grants (doc_key, id) MATCH SIMPLE,
  ADD CONSTRAINT website_documents_draft_request_fkey            -- FK-7
    FOREIGN KEY (draft_request_id, draft_changed_txid)
    REFERENCES braunwork_private.website_requests (request_id, txid) MATCH FULL,
  ADD CONSTRAINT website_documents_published_request_fkey        -- FK-8
    FOREIGN KEY (published_request_id, published_changed_txid)
    REFERENCES braunwork_private.website_requests (request_id, txid) MATCH FULL;

ALTER TABLE braunwork_private.website_document_versions
  ADD CONSTRAINT website_versions_restored_from_fkey             -- FK-4
    FOREIGN KEY (doc_key, restored_from)
    REFERENCES braunwork_private.website_document_versions (doc_key, id) MATCH SIMPLE,
  ADD CONSTRAINT website_versions_request_fkey                   -- FK-9
    FOREIGN KEY (request_id, created_txid)
    REFERENCES braunwork_private.website_requests (request_id, txid) MATCH FULL;

ALTER TABLE braunwork_private.website_preview_grants
  ADD CONSTRAINT website_grants_version_fkey                     -- FK-5
    FOREIGN KEY (doc_key, version_id)
    REFERENCES braunwork_private.website_document_versions (doc_key, id) MATCH SIMPLE,
  ADD CONSTRAINT website_grants_revoked_by_grant_fkey            -- FK-6
    FOREIGN KEY (doc_key, revoked_by_grant_id)
    REFERENCES braunwork_private.website_preview_grants (doc_key, id) MATCH SIMPLE,
  ADD CONSTRAINT website_grants_created_request_fkey             -- FK-10
    FOREIGN KEY (created_request_id, created_txid)
    REFERENCES braunwork_private.website_requests (request_id, txid) MATCH FULL,
  ADD CONSTRAINT website_grants_used_request_fkey                -- FK-11
    FOREIGN KEY (used_request_id, used_txid)
    REFERENCES braunwork_private.website_requests (request_id, txid) MATCH FULL,
  ADD CONSTRAINT website_grants_revoked_request_fkey             -- FK-12
    FOREIGN KEY (revoked_request_id, revoked_txid)
    REFERENCES braunwork_private.website_requests (request_id, txid) MATCH FULL;

ALTER TABLE braunwork_private.website_security_events
  ADD CONSTRAINT website_events_request_fkey                     -- FK-13
    FOREIGN KEY (request_id, txid)
    REFERENCES braunwork_private.website_requests (request_id, txid) MATCH SIMPLE;

CREATE UNIQUE INDEX website_events_txid_subject_key
  ON braunwork_private.website_security_events (txid, subject_table, subject_id);
CREATE UNIQUE INDEX website_events_staff_seq_key
  ON braunwork_private.website_security_events (subject_id, subject_seq) WHERE subject_table = 'staff';
CREATE INDEX website_events_subject_idx ON braunwork_private.website_security_events (subject_table, subject_id);
CREATE INDEX website_events_request_idx ON braunwork_private.website_security_events (request_id);
CREATE INDEX website_versions_created_txid_idx ON braunwork_private.website_document_versions (created_txid);
CREATE INDEX website_documents_draft_txid_idx ON braunwork_private.website_documents (draft_changed_txid);
CREATE INDEX website_documents_published_txid_idx ON braunwork_private.website_documents (published_changed_txid);
CREATE INDEX website_grants_created_txid_idx ON braunwork_private.website_preview_grants (created_txid);
CREATE INDEX website_grants_used_txid_idx ON braunwork_private.website_preview_grants (used_txid);
CREATE INDEX website_grants_revoked_txid_idx ON braunwork_private.website_preview_grants (revoked_txid);
CREATE INDEX website_grants_open_idx ON braunwork_private.website_preview_grants (doc_key, created_by)
  WHERE used_by IS NULL AND revoked_by IS NULL;
CREATE INDEX website_versions_doc_created_idx                    -- R8 6 (R-4 paging)
  ON braunwork_private.website_document_versions (doc_key, created_at DESC, id DESC);

-- =====================================================================
-- 4. staff_profiles changes (R7 3.4). Brief ACCESS EXCLUSIVE lock.
-- =====================================================================
ALTER TABLE public.staff_profiles
  ADD COLUMN can_manage_website          boolean NOT NULL DEFAULT false,
  ADD COLUMN website_access_changed_txid xid8,
  ADD COLUMN website_access_changed_by   uuid,
  ADD COLUMN website_access_request_id   uuid;

ALTER TABLE public.staff_profiles
  ADD CONSTRAINT staff_website_flag_scope   CHECK (NOT can_manage_website OR (is_active AND role = 'staff')),
  ADD CONSTRAINT staff_website_meta_pair    CHECK ((website_access_changed_by IS NULL) = (website_access_request_id IS NULL)),
  ADD CONSTRAINT staff_website_meta_txid    CHECK (website_access_request_id IS NULL OR website_access_changed_txid IS NOT NULL),
  ADD CONSTRAINT staff_website_flag_granter CHECK (NOT can_manage_website OR website_access_changed_by IS NOT NULL);

CREATE INDEX staff_profiles_website_changed_txid_idx ON public.staff_profiles (website_access_changed_txid);

-- =====================================================================
-- 5. Helper functions H1-H6 (R7 3.5). Owned by postgres.
-- =====================================================================
CREATE FUNCTION braunwork_private.website_lock_actor(p_actor_id uuid)
RETURNS TABLE (role text, is_active boolean, can_manage_website boolean)
LANGUAGE sql VOLATILE STRICT SECURITY DEFINER SET search_path = ''
AS $$
  SELECT s.role, s.is_active, s.can_manage_website
  FROM public.staff_profiles AS s
  WHERE s.id = p_actor_id
  FOR SHARE
$$;

CREATE FUNCTION braunwork_private.website_read_actor(p_actor_id uuid)
RETURNS TABLE (role text, is_active boolean, can_manage_website boolean)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = ''
AS $$
  SELECT s.role, s.is_active, s.can_manage_website
  FROM public.staff_profiles AS s
  WHERE s.id = p_actor_id
$$;

CREATE FUNCTION braunwork_private.website_current_request()
RETURNS SETOF braunwork_private.website_requests
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT r.*
  FROM braunwork_private.website_requests AS r
  WHERE r.txid = pg_current_xact_id_if_assigned()
$$;

CREATE FUNCTION braunwork_private.website_require_registration(
  p_table text, p_change text, p_doc_key text, p_target uuid, p_actor uuid, p_request uuid)
RETURNS braunwork_private.website_requests
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  q braunwork_private.website_requests;
BEGIN
  IF current_setting('session_replication_role') <> 'origin' THEN                        -- REG-7
    RAISE EXCEPTION 'Replica mode refused.' USING ERRCODE = 'BWREP';
  END IF;
  SELECT * INTO q FROM braunwork_private.website_current_request();                         -- REG-1
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Website operation is not registered.' USING ERRCODE = '42501';
  END IF;
  IF NOT ((p_table, p_change, q.function_name) IN (                                       -- REG-3
          ('documents', 'draft',          'website_save_draft'),
          ('documents', 'draft',          'website_discard_draft'),
          ('documents', 'draft',          'website_restore_version'),
          ('documents', 'publish',        'website_publish'),
          ('versions',  'insert',         'website_save_draft'),
          ('versions',  'insert',         'website_restore_version'),
          ('grants',    'insert',         'website_open_preview'),
          ('grants',    'revoke_preview', 'website_open_preview'),
          ('grants',    'use',            'website_publish'),
          ('grants',    'revoke_publish', 'website_publish'),
          ('staff',     'access',         'admin_set_staff_website_access')))
     OR p_request IS DISTINCT FROM q.request_id                                             -- REG-2
     OR p_actor   IS DISTINCT FROM q.actor_id                                               -- REG-4
     OR (p_table <> 'staff' AND p_doc_key IS DISTINCT FROM q.doc_key)                       -- REG-5
     OR (p_table =  'staff' AND p_target  IS DISTINCT FROM q.target_staff_id)               -- REG-5
     OR current_user::text <> (CASE                                                         -- REG-6
          WHEN q.function_name IN ('website_save_draft', 'website_discard_draft', 'website_restore_version')
            THEN 'braunwork_website_editor'
          WHEN q.function_name IN ('website_open_preview', 'website_publish')
            THEN 'braunwork_website_publisher'
          ELSE 'braunwork_website_access_admin' END)
     OR current_user <> q.db_current_user
     OR session_user <> 'authenticator'
     OR session_user <> q.db_session_user
     OR current_setting('role') <> 'service_role'
     OR current_setting('role') <> q.db_role_setting THEN
    RAISE EXCEPTION 'Registration does not match this change.' USING ERRCODE = '42501';
  END IF;
  RETURN q;
END
$$;

CREATE FUNCTION braunwork_private.website_content_sha256(p_content jsonb, p_unconfirmed text[])
RETURNS bytea
LANGUAGE sql STABLE STRICT SECURITY INVOKER SET search_path = ''
AS $$
  SELECT sha256(convert_to(jsonb_build_array(p_content, to_jsonb(p_unconfirmed))::text, 'UTF8'))
$$;

CREATE FUNCTION braunwork_private.website_validate_content(p_doc_key text, p_content jsonb)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_keys  text[];
  v_key   text;
  v_value text;
  v_label jsonb;
  v_count integer;
BEGIN
  IF p_doc_key IS NULL OR p_content IS NULL OR jsonb_typeof(p_content) <> 'object'
     OR octet_length(p_content::text) > 8192 THEN
    RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(k ORDER BY k) INTO v_keys FROM jsonb_object_keys(p_content) AS k;

  IF p_doc_key = 'contact' THEN
    IF v_keys IS DISTINCT FROM ARRAY['email', 'instagram_handle', 'location', 'phone_e164']::text[] THEN
      RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
    END IF;
    FOREACH v_key IN ARRAY v_keys LOOP
      IF jsonb_typeof(p_content -> v_key) <> 'string' THEN
        RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
      END IF;
      v_value := p_content ->> v_key;
      IF v_value <> btrim(v_value) OR v_value ~ '[[:cntrl:]<>]' THEN
        RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
      END IF;
    END LOOP;
    IF char_length(p_content ->> 'email') > 254
       OR (p_content ->> 'email') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       OR (p_content ->> 'phone_e164') !~ '^\+[1-9][0-9]{7,14}$'
       OR (p_content ->> 'instagram_handle') !~ '^[A-Za-z0-9._]{1,30}$'
       OR char_length(p_content ->> 'location') NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
    END IF;

  ELSIF p_doc_key = 'footer' THEN
    IF v_keys IS DISTINCT FROM ARRAY['company_name', 'service_labels']::text[]
       OR jsonb_typeof(p_content -> 'company_name') <> 'string'
       OR jsonb_typeof(p_content -> 'service_labels') <> 'array' THEN
      RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
    END IF;
    v_value := p_content ->> 'company_name';
    IF v_value <> btrim(v_value) OR v_value ~ '[[:cntrl:]<>]'
       OR char_length(v_value) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
    END IF;
    v_count := jsonb_array_length(p_content -> 'service_labels');
    IF v_count NOT BETWEEN 1 AND 8 THEN
      RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
    END IF;
    FOR v_label IN SELECT e FROM jsonb_array_elements(p_content -> 'service_labels') AS e LOOP
      IF jsonb_typeof(v_label) <> 'string' THEN
        RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
      END IF;
      v_value := v_label #>> '{}';
      IF v_value <> btrim(v_value) OR v_value ~ '[[:cntrl:]<>]'
         OR char_length(v_value) NOT BETWEEN 1 AND 60 THEN
        RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
      END IF;
    END LOOP;

  ELSE
    RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
  END IF;
END
$$;

REVOKE ALL ON FUNCTION
  braunwork_private.website_lock_actor(uuid),
  braunwork_private.website_read_actor(uuid),
  braunwork_private.website_current_request(),
  braunwork_private.website_require_registration(text, text, text, uuid, uuid, uuid),
  braunwork_private.website_content_sha256(jsonb, text[]),
  braunwork_private.website_validate_content(text, jsonb)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION braunwork_private.website_lock_actor(uuid)
  TO braunwork_website_editor, braunwork_website_publisher, braunwork_website_access_admin;
GRANT EXECUTE ON FUNCTION braunwork_private.website_read_actor(uuid)
  TO braunwork_website_editor, braunwork_website_publisher;
GRANT EXECUTE ON FUNCTION braunwork_private.website_current_request()
  TO braunwork_website_editor, braunwork_website_publisher, braunwork_website_access_admin;
GRANT EXECUTE ON FUNCTION braunwork_private.website_require_registration(text, text, text, uuid, uuid, uuid)
  TO braunwork_website_editor, braunwork_website_publisher, braunwork_website_access_admin;
GRANT EXECUTE ON FUNCTION braunwork_private.website_content_sha256(jsonb, text[])
  TO braunwork_website_editor, braunwork_website_publisher;
GRANT EXECUTE ON FUNCTION braunwork_private.website_validate_content(text, jsonb)
  TO braunwork_website_editor;

-- =====================================================================
-- 6. Seed (R7 3.6). Runs after the helpers and before any trigger exists.
--    Every value is UNCONFIRMED and copied from the current site source.
-- =====================================================================
DO $seed$
DECLARE
  v_contact uuid := gen_random_uuid();
  v_footer  uuid := gen_random_uuid();
  c_contact jsonb := jsonb_build_object(
    'email', 'braunwork.hcorp@gmail.com',
    'phone_e164', '+639054528100',
    'instagram_handle', 'braunwork.h',
    'location', 'Dasmariñas City, Cavite, Philippines');
  c_footer jsonb := jsonb_build_object(
    'company_name', 'Braunwork Builders Corporation',
    'service_labels', jsonb_build_array(
      'Modular Kitchen', 'Closet', 'Vanity', 'Entertainment Cabinet',
      'Countertops', 'Official / Store Installations'));
  u_contact text[] := ARRAY['email', 'instagram_handle', 'location', 'phone_e164'];
  u_footer  text[] := ARRAY['company_name', 'service_labels'];
BEGIN
  PERFORM braunwork_private.website_validate_content('contact', c_contact);
  PERFORM braunwork_private.website_validate_content('footer', c_footer);

  INSERT INTO braunwork_private.website_document_versions
    (id, doc_key, content, unconfirmed_fields, confirmed_fields, changed_fields,
     content_sha256, source, restored_from, created_by, request_id, created_at, created_txid)
  VALUES
    (v_contact, 'contact', c_contact, u_contact, '{}', '{}',
     braunwork_private.website_content_sha256(c_contact, u_contact), 'seed', NULL, NULL, NULL, clock_timestamp(), NULL),
    (v_footer, 'footer', c_footer, u_footer, '{}', '{}',
     braunwork_private.website_content_sha256(c_footer, u_footer), 'seed', NULL, NULL, NULL, clock_timestamp(), NULL);

  INSERT INTO braunwork_private.website_documents
    (doc_key, draft_version_id, draft_revision, published_version_id, published_generation)
  VALUES
    ('contact', v_contact, 0, v_contact, 0),
    ('footer',  v_footer,  0, v_footer,  0);

  INSERT INTO braunwork_private.website_security_events
    (occurred_at, txid, action, subject_table, subject_id, doc_key, version_id, details,
     db_current_user, db_session_user, db_role_setting)
  VALUES
    (clock_timestamp(), pg_current_xact_id(), 'seed', 'version', v_contact::text, 'contact', v_contact, '{}'::jsonb,
     current_user, session_user, current_setting('role')),
    (clock_timestamp(), pg_current_xact_id(), 'seed', 'version', v_footer::text, 'footer', v_footer, '{}'::jsonb,
     current_user, session_user, current_setting('role')),
    (clock_timestamp(), pg_current_xact_id(), 'seed', 'document', 'contact', 'contact', v_contact, '{}'::jsonb,
     current_user, session_user, current_setting('role')),
    (clock_timestamp(), pg_current_xact_id(), 'seed', 'document', 'footer', 'footer', v_footer, '{}'::jsonb,
     current_user, session_user, current_setting('role'));
END
$seed$;

-- =====================================================================
-- 7. Trigger functions (R7 Part 4 and 5.1). Owned by postgres.
-- =====================================================================

-- 7.1 G0: registry guard (R7 4.1)
CREATE FUNCTION braunwork_private.website_requests_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Registry rows are immutable.' USING ERRCODE = '42501';
  END IF;
  IF current_setting('session_replication_role') <> 'origin' THEN
    RAISE EXCEPTION 'Replica mode refused.' USING ERRCODE = 'BWREP';
  END IF;
  IF pg_current_xact_id_if_assigned() IS NOT NULL THEN                          -- Rule T1
    RAISE EXCEPTION 'Website operation must be the first write in its transaction.' USING ERRCODE = 'BWTXN';
  END IF;
  IF session_user <> 'authenticator'
     OR current_setting('role') <> 'service_role'
     OR NOT (
          (current_user = 'braunwork_website_editor'
             AND NEW.function_name IN ('website_save_draft', 'website_discard_draft', 'website_restore_version'))
       OR (current_user = 'braunwork_website_publisher'
             AND NEW.function_name IN ('website_open_preview', 'website_publish'))
       OR (current_user = 'braunwork_website_access_admin'
             AND NEW.function_name = 'admin_set_staff_website_access')) THEN
    RAISE EXCEPTION 'Registration not allowed.' USING ERRCODE = '42501';
  END IF;
  NEW.txid            := pg_current_xact_id();
  NEW.registered_at   := clock_timestamp();
  NEW.db_current_user := current_user;
  NEW.db_session_user := session_user;
  NEW.db_role_setting := current_setting('role');
  RETURN NEW;
END
$$;

-- 7.2 G-T: TRUNCATE guard (R7 4.2)
CREATE FUNCTION braunwork_private.website_truncate_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'TRUNCATE is not allowed on website tables.' USING ERRCODE = '42501';
END
$$;

-- 7.3 G1: documents guard (R7 4.3)
CREATE FUNCTION braunwork_private.website_documents_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_t     xid8;
  q       braunwork_private.website_requests;
  v_draft boolean;
  v_pub   boolean;
  v       braunwork_private.website_document_versions;
  g       braunwork_private.website_preview_grants;
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Documents cannot be inserted or deleted.' USING ERRCODE = '42501';
  END IF;
  v_t := pg_current_xact_id();
  v_draft := (NEW.draft_version_id, NEW.draft_revision, NEW.draft_updated_by, NEW.draft_request_id,
              NEW.draft_updated_at, NEW.draft_changed_txid)
             IS DISTINCT FROM
             (OLD.draft_version_id, OLD.draft_revision, OLD.draft_updated_by, OLD.draft_request_id,
              OLD.draft_updated_at, OLD.draft_changed_txid);
  v_pub := (NEW.published_version_id, NEW.published_generation, NEW.published_grant_id, NEW.published_by,
            NEW.published_request_id, NEW.published_at, NEW.published_changed_txid)
           IS DISTINCT FROM
           (OLD.published_version_id, OLD.published_generation, OLD.published_grant_id, OLD.published_by,
            OLD.published_request_id, OLD.published_at, OLD.published_changed_txid);
  IF NEW.doc_key IS DISTINCT FROM OLD.doc_key OR v_draft = v_pub THEN
    RAISE EXCEPTION 'Exactly one column group must change.' USING ERRCODE = '42501';
  END IF;

  IF v_draft THEN
    q := braunwork_private.website_require_registration(
           'documents', 'draft', NEW.doc_key, NULL, NEW.draft_updated_by, NEW.draft_request_id);
    IF OLD.draft_changed_txid IS NOT DISTINCT FROM v_t
       OR NEW.draft_revision IS DISTINCT FROM OLD.draft_revision + 1 THEN
      RAISE EXCEPTION 'Invalid draft change.' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v FROM braunwork_private.website_document_versions AS x
     WHERE x.id = NEW.draft_version_id AND x.doc_key = NEW.doc_key;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Draft version reference invalid.' USING ERRCODE = 'BWREF';
    END IF;
    IF q.function_name = 'website_discard_draft' THEN
      IF NEW.draft_version_id IS DISTINCT FROM OLD.published_version_id
         OR OLD.draft_version_id = OLD.published_version_id THEN
        RAISE EXCEPTION 'Discard reference invalid.' USING ERRCODE = 'BWREF';
      END IF;
    ELSE
      IF v.id IS DISTINCT FROM q.new_version_id
         OR v.created_txid IS DISTINCT FROM v_t
         OR v.source IS DISTINCT FROM (CASE q.function_name WHEN 'website_save_draft' THEN 'draft' ELSE 'restore' END) THEN
        RAISE EXCEPTION 'Draft version reference invalid.' USING ERRCODE = 'BWREF';
      END IF;
    END IF;
    NEW.draft_changed_txid := v_t;
    NEW.draft_updated_at   := clock_timestamp();

  ELSE
    q := braunwork_private.website_require_registration(
           'documents', 'publish', NEW.doc_key, NULL, NEW.published_by, NEW.published_request_id);
    IF OLD.published_changed_txid IS NOT DISTINCT FROM v_t
       OR NEW.published_generation IS DISTINCT FROM OLD.published_generation + 1 THEN
      RAISE EXCEPTION 'Invalid publish change.' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO g FROM braunwork_private.website_preview_grants AS x
     WHERE x.id = NEW.published_grant_id AND x.doc_key = NEW.doc_key;
    IF NOT FOUND
       OR g.used_txid IS DISTINCT FROM v_t
       OR g.used_request_id IS DISTINCT FROM q.request_id
       OR g.used_by IS DISTINCT FROM q.actor_id
       OR g.token_sha256 IS DISTINCT FROM q.preview_token_sha256
       OR g.version_id IS DISTINCT FROM NEW.published_version_id
       OR g.version_id IS DISTINCT FROM NEW.draft_version_id
       OR g.draft_revision IS DISTINCT FROM NEW.draft_revision THEN
      RAISE EXCEPTION 'Published grant reference invalid.' USING ERRCODE = 'BWREF';
    END IF;
    SELECT * INTO v FROM braunwork_private.website_document_versions AS x
     WHERE x.id = NEW.published_version_id AND x.doc_key = NEW.doc_key;
    IF NOT FOUND OR v.content_sha256 IS DISTINCT FROM g.content_sha256 THEN
      RAISE EXCEPTION 'Published version reference invalid.' USING ERRCODE = 'BWREF';
    END IF;
    NEW.published_changed_txid := v_t;
    NEW.published_at           := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;

-- 7.4 G2: versions guard (R7 4.4)
CREATE FUNCTION braunwork_private.website_versions_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_t xid8;
  q   braunwork_private.website_requests;
  r   braunwork_private.website_document_versions;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Versions are immutable.' USING ERRCODE = '42501';
  END IF;
  q := braunwork_private.website_require_registration(
         'versions', 'insert', NEW.doc_key, NULL, NEW.created_by, NEW.request_id);
  v_t := pg_current_xact_id();
  IF NEW.id IS DISTINCT FROM q.new_version_id THEN
    RAISE EXCEPTION 'Version does not match the registration.' USING ERRCODE = '42501';
  END IF;
  IF NEW.unconfirmed_fields IS DISTINCT FROM ARRAY(SELECT DISTINCT f FROM unnest(NEW.unconfirmed_fields) AS f ORDER BY f)
     OR NEW.confirmed_fields IS DISTINCT FROM ARRAY(SELECT DISTINCT f FROM unnest(NEW.confirmed_fields) AS f ORDER BY f)
     OR NEW.changed_fields IS DISTINCT FROM ARRAY(SELECT DISTINCT f FROM unnest(NEW.changed_fields) AS f ORDER BY f) THEN
    RAISE EXCEPTION 'Field lists must be sorted and unique.' USING ERRCODE = '22023';
  END IF;
  PERFORM braunwork_private.website_validate_content(NEW.doc_key, NEW.content);

  IF q.function_name = 'website_save_draft' THEN
    IF NEW.source IS DISTINCT FROM 'draft' OR NEW.restored_from IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid version source.' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NEW.source IS DISTINCT FROM 'restore' OR NEW.restored_from IS DISTINCT FROM q.restore_source_id THEN
      RAISE EXCEPTION 'Invalid version source.' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO r FROM braunwork_private.website_document_versions AS x
     WHERE x.id = NEW.restored_from AND x.doc_key = NEW.doc_key AND x.created_txid IS DISTINCT FROM v_t;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Restore source reference invalid.' USING ERRCODE = 'BWREF';
    END IF;
    IF NEW.content IS DISTINCT FROM r.content
       OR NEW.unconfirmed_fields IS DISTINCT FROM r.unconfirmed_fields
       OR NEW.confirmed_fields <> '{}'::text[]
       OR NEW.changed_fields <> '{}'::text[] THEN
      RAISE EXCEPTION 'Restore must copy the source exactly.' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.created_txid   := v_t;
  NEW.created_at     := clock_timestamp();
  NEW.content_sha256 := braunwork_private.website_content_sha256(NEW.content, NEW.unconfirmed_fields);
  RETURN NEW;
END
$$;

-- 7.5 G3: preview-grants guard (R7 4.5)
CREATE FUNCTION braunwork_private.website_grants_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_t    xid8;
  q      braunwork_private.website_requests;
  d      braunwork_private.website_documents;
  v      braunwork_private.website_document_versions;
  s      braunwork_private.website_preview_grants;
  v_use  boolean;
  v_rev  boolean;
  v_kind text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Preview grants cannot be deleted.' USING ERRCODE = '42501';
  END IF;
  v_t := pg_current_xact_id();

  IF TG_OP = 'INSERT' THEN
    q := braunwork_private.website_require_registration(
           'grants', 'insert', NEW.doc_key, NULL, NEW.created_by, NEW.created_request_id);
    IF NEW.id IS DISTINCT FROM q.new_grant_id
       OR NEW.token_sha256 IS DISTINCT FROM q.preview_token_sha256
       OR NEW.used_by IS NOT NULL OR NEW.used_request_id IS NOT NULL OR NEW.used_at IS NOT NULL OR NEW.used_txid IS NOT NULL
       OR NEW.revoked_by IS NOT NULL OR NEW.revoked_request_id IS NOT NULL OR NEW.revoked_at IS NOT NULL
       OR NEW.revoked_txid IS NOT NULL OR NEW.revoked_reason IS NOT NULL OR NEW.revoked_by_grant_id IS NOT NULL THEN
      RAISE EXCEPTION 'Grant does not match the registration.' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = NEW.doc_key;
    IF NOT FOUND
       OR d.draft_version_id = d.published_version_id
       OR NEW.version_id IS DISTINCT FROM d.draft_version_id
       OR NEW.draft_revision IS DISTINCT FROM d.draft_revision THEN
      RAISE EXCEPTION 'Grant draft reference invalid.' USING ERRCODE = 'BWREF';
    END IF;
    SELECT * INTO v FROM braunwork_private.website_document_versions AS x
     WHERE x.id = NEW.version_id AND x.doc_key = NEW.doc_key;
    IF NOT FOUND OR NEW.content_sha256 IS DISTINCT FROM v.content_sha256 THEN
      RAISE EXCEPTION 'Grant version reference invalid.' USING ERRCODE = 'BWREF';
    END IF;
    NEW.created_txid := v_t;
    NEW.created_at   := clock_timestamp();
    NEW.expires_at   := NEW.created_at + interval '30 minutes';
    RETURN NEW;
  END IF;

  -- UPDATE
  IF (NEW.id, NEW.doc_key, NEW.token_sha256, NEW.version_id, NEW.content_sha256, NEW.draft_revision,
      NEW.created_by, NEW.created_request_id, NEW.created_at, NEW.created_txid, NEW.expires_at)
     IS DISTINCT FROM
     (OLD.id, OLD.doc_key, OLD.token_sha256, OLD.version_id, OLD.content_sha256, OLD.draft_revision,
      OLD.created_by, OLD.created_request_id, OLD.created_at, OLD.created_txid, OLD.expires_at) THEN
    RAISE EXCEPTION 'Grant binding columns are immutable.' USING ERRCODE = '42501';
  END IF;
  IF OLD.used_by IS NOT NULL OR OLD.revoked_by IS NOT NULL THEN
    RAISE EXCEPTION 'Preview grant is already final.' USING ERRCODE = 'BW410';
  END IF;
  v_use := NEW.used_by IS NOT NULL;
  v_rev := NEW.revoked_by IS NOT NULL;
  IF v_use = v_rev THEN
    RAISE EXCEPTION 'Exactly one transition is required.' USING ERRCODE = '42501';
  END IF;

  IF v_use THEN
    q := braunwork_private.website_require_registration(
           'grants', 'use', NEW.doc_key, NULL, NEW.used_by, NEW.used_request_id);
    IF OLD.token_sha256 IS DISTINCT FROM q.preview_token_sha256
       OR OLD.created_by IS DISTINCT FROM q.actor_id THEN
      RAISE EXCEPTION 'Grant does not match the registration.' USING ERRCODE = '42501';
    END IF;
    IF OLD.expires_at <= clock_timestamp() THEN
      RAISE EXCEPTION 'Preview grant expired.' USING ERRCODE = 'BW410';
    END IF;
    IF EXISTS (SELECT 1 FROM braunwork_private.website_preview_grants AS x
                WHERE x.doc_key = NEW.doc_key AND x.used_txid = v_t) THEN
      RAISE EXCEPTION 'Only one grant may be used per operation.' USING ERRCODE = '42501';
    END IF;
    NEW.used_txid := v_t;
    NEW.used_at   := clock_timestamp();
  ELSE
    v_kind := CASE NEW.revoked_reason
                WHEN 'superseded_by_preview' THEN 'revoke_preview'
                WHEN 'superseded_by_publish' THEN 'revoke_publish' END;
    IF v_kind IS NULL THEN
      RAISE EXCEPTION 'Invalid revocation reason.' USING ERRCODE = '42501';
    END IF;
    q := braunwork_private.website_require_registration(
           'grants', v_kind, NEW.doc_key, NULL, NEW.revoked_by, NEW.revoked_request_id);
    IF OLD.created_txid = v_t THEN
      RAISE EXCEPTION 'A grant cannot be created and revoked in one operation.' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO s FROM braunwork_private.website_preview_grants AS x
     WHERE x.id = NEW.revoked_by_grant_id AND x.doc_key = NEW.doc_key AND x.id <> NEW.id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Superseding grant reference invalid.' USING ERRCODE = 'BWREF';
    END IF;
    IF v_kind = 'revoke_preview' THEN
      IF s.id IS DISTINCT FROM q.new_grant_id
         OR s.created_txid IS DISTINCT FROM v_t
         OR OLD.created_by IS DISTINCT FROM q.actor_id THEN
        RAISE EXCEPTION 'Superseding grant reference invalid.' USING ERRCODE = 'BWREF';
      END IF;
    ELSE
      IF s.used_txid IS DISTINCT FROM v_t
         OR s.token_sha256 IS DISTINCT FROM q.preview_token_sha256 THEN
        RAISE EXCEPTION 'Superseding grant reference invalid.' USING ERRCODE = 'BWREF';
      END IF;
    END IF;
    NEW.revoked_txid := v_t;
    NEW.revoked_at   := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;

-- 7.6 G4: events guard (R7 4.6)
CREATE FUNCTION braunwork_private.website_events_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_t      xid8;
  q        braunwork_private.website_requests;
  v_found  boolean;
  d        braunwork_private.website_documents;
  v        braunwork_private.website_document_versions;
  g        braunwork_private.website_preview_grants;
  s        public.staff_profiles;
  p        braunwork_private.website_security_events;
  v_prev   integer;
  v_reason text;
  v_role   text;
  v_bad    boolean;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Events are append-only.' USING ERRCODE = '42501';
  END IF;
  IF current_user <> 'postgres' OR pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'Events are written only by recorders.' USING ERRCODE = '42501';
  END IF;
  v_t := pg_current_xact_id();
  NEW.txid        := v_t;
  NEW.occurred_at := clock_timestamp();
  SELECT * INTO q FROM braunwork_private.website_requests AS r WHERE r.txid = v_t;
  v_found := FOUND;

  -- per-staff sequence (all staff events)
  IF NEW.subject_table = 'staff' THEN
    SELECT max(e.subject_seq) INTO v_prev
      FROM braunwork_private.website_security_events AS e
     WHERE e.subject_table = 'staff' AND e.subject_id = NEW.subject_id;
    IF NEW.subject_seq IS DISTINCT FROM coalesce(v_prev, 0) + 1 THEN
      RAISE EXCEPTION 'Staff event sequence invalid.' USING ERRCODE = '42501';
    END IF;
    IF v_prev IS NOT NULL THEN
      SELECT * INTO p FROM braunwork_private.website_security_events AS e
       WHERE e.subject_table = 'staff' AND e.subject_id = NEW.subject_id AND e.subject_seq = v_prev;
    END IF;
  END IF;

  -- automatic reset (no registration allowed in this transaction)
  IF NEW.action = 'access_auto_reset' THEN
    IF v_found
       OR NEW.subject_table <> 'staff'
       OR NEW.actor_id IS NOT NULL OR NEW.request_id IS NOT NULL OR NEW.actor_staff_role IS NOT NULL
       OR NEW.doc_key IS NOT NULL OR NEW.version_id IS NOT NULL
       OR v_prev IS NULL
       OR p.action IS DISTINCT FROM 'access_granted'
       OR p.request_id IS DISTINCT FROM (NEW.details ->> 'last_grant_request_id')::uuid
       OR (NEW.details ->> 'old_role') IS DISTINCT FROM 'staff'
       OR (NEW.details ->> 'old_active')::boolean IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Reset event invalid.' USING ERRCODE = '42501';
    END IF;
    v_reason := NEW.details ->> 'reason';
    SELECT * INTO s FROM public.staff_profiles AS x WHERE x.id = NEW.subject_id::uuid;
    IF v_reason = 'deleted' THEN
      v_bad := FOUND
            OR (NEW.details ->> 'new_role') IS NOT NULL
            OR (NEW.details ->> 'new_active') IS NOT NULL;
    ELSE
      v_bad := NOT FOUND
            OR s.can_manage_website
            OR s.website_access_changed_by IS NOT NULL
            OR s.website_access_request_id IS NOT NULL
            OR s.website_access_changed_txid IS DISTINCT FROM v_t
            OR (NEW.details ->> 'new_role') IS DISTINCT FROM s.role
            OR (NEW.details ->> 'new_active')::boolean IS DISTINCT FROM s.is_active
            OR v_reason IS DISTINCT FROM (CASE
                 WHEN s.role <> 'staff' AND NOT s.is_active THEN 'role_changed_and_deactivated'
                 WHEN s.role <> 'staff' THEN 'role_changed'
                 WHEN NOT s.is_active THEN 'deactivated' END);
    END IF;
    IF v_bad IS NOT FALSE THEN
      RAISE EXCEPTION 'Reset event does not match the staff row.' USING ERRCODE = '42501';
    END IF;
    NEW.db_current_user := current_user;
    NEW.db_session_user := session_user;
    NEW.db_role_setting := current_setting('role');
    RETURN NEW;
  END IF;

  -- registered events
  IF NOT v_found THEN
    RAISE EXCEPTION 'Event outside a registered operation.' USING ERRCODE = '42501';
  END IF;
  IF current_setting('session_replication_role') <> 'origin' THEN
    RAISE EXCEPTION 'Replica mode refused.' USING ERRCODE = 'BWREP';
  END IF;
  SELECT x.role INTO v_role FROM public.staff_profiles AS x WHERE x.id = q.actor_id;
  IF session_user <> q.db_session_user
     OR current_setting('role') <> q.db_role_setting
     OR NEW.request_id IS DISTINCT FROM q.request_id
     OR NEW.actor_id IS DISTINCT FROM q.actor_id
     OR NEW.actor_staff_role IS DISTINCT FROM v_role
     OR NOT ((q.function_name, NEW.action) IN (
          ('website_save_draft', 'version_created'), ('website_save_draft', 'draft_saved'),
          ('website_restore_version', 'version_created'), ('website_restore_version', 'version_restored'),
          ('website_discard_draft', 'draft_discarded'),
          ('website_open_preview', 'preview_opened'), ('website_open_preview', 'preview_revoked'),
          ('website_publish', 'published'), ('website_publish', 'preview_used'), ('website_publish', 'preview_revoked'),
          ('admin_set_staff_website_access', 'access_granted'), ('admin_set_staff_website_access', 'access_revoked'))) THEN
    RAISE EXCEPTION 'Event does not match the registration.' USING ERRCODE = '42501';
  END IF;
  NEW.db_current_user := q.db_current_user;
  NEW.db_session_user := q.db_session_user;
  NEW.db_role_setting := q.db_role_setting;

  CASE NEW.action
    WHEN 'version_created' THEN
      SELECT * INTO v FROM braunwork_private.website_document_versions AS x WHERE x.id = NEW.subject_id::uuid;
      v_bad := NOT FOUND
            OR NEW.subject_table <> 'version'
            OR v.created_txid IS DISTINCT FROM v_t
            OR NEW.doc_key IS DISTINCT FROM v.doc_key
            OR NEW.doc_key IS DISTINCT FROM q.doc_key
            OR NEW.version_id IS DISTINCT FROM v.id
            OR NEW.details IS DISTINCT FROM jsonb_build_object(
                 'source', v.source,
                 'changed_fields', to_jsonb(v.changed_fields),
                 'confirmed_fields', to_jsonb(v.confirmed_fields),
                 'content_sha256', encode(v.content_sha256, 'hex'),
                 'restored_from', v.restored_from);
    WHEN 'draft_saved', 'version_restored', 'draft_discarded' THEN
      SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = NEW.subject_id;
      v_bad := NOT FOUND
            OR NEW.subject_table <> 'document'
            OR NEW.subject_id IS DISTINCT FROM q.doc_key
            OR NEW.doc_key IS DISTINCT FROM q.doc_key
            OR d.draft_changed_txid IS DISTINCT FROM v_t
            OR NEW.version_id IS DISTINCT FROM d.draft_version_id
            OR NEW.details IS DISTINCT FROM jsonb_build_object('draft_revision', d.draft_revision);
    WHEN 'published' THEN
      SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = NEW.subject_id;
      SELECT * INTO v FROM braunwork_private.website_document_versions AS x WHERE x.id = d.published_version_id;
      v_bad := d.doc_key IS NULL
            OR v.id IS NULL
            OR NEW.subject_table <> 'document'
            OR NEW.subject_id IS DISTINCT FROM q.doc_key
            OR NEW.doc_key IS DISTINCT FROM q.doc_key
            OR d.published_changed_txid IS DISTINCT FROM v_t
            OR NEW.version_id IS DISTINCT FROM d.published_version_id
            OR NEW.details IS DISTINCT FROM jsonb_build_object(
                 'grant_id', d.published_grant_id,
                 'published_generation', d.published_generation,
                 'draft_revision', d.draft_revision,
                 'content_sha256', encode(v.content_sha256, 'hex'));
    WHEN 'preview_opened', 'preview_used', 'preview_revoked' THEN
      SELECT * INTO g FROM braunwork_private.website_preview_grants AS x WHERE x.id = NEW.subject_id::uuid;
      v_bad := NOT FOUND
            OR NEW.subject_table <> 'grant'
            OR NEW.doc_key IS DISTINCT FROM g.doc_key
            OR g.doc_key IS DISTINCT FROM q.doc_key
            OR NEW.version_id IS DISTINCT FROM g.version_id
            OR (NEW.action = 'preview_opened'  AND g.created_txid IS DISTINCT FROM v_t)
            OR (NEW.action = 'preview_used'    AND g.used_txid    IS DISTINCT FROM v_t)
            OR (NEW.action = 'preview_revoked' AND g.revoked_txid IS DISTINCT FROM v_t)
            OR NEW.details IS DISTINCT FROM (CASE NEW.action
                 WHEN 'preview_revoked' THEN jsonb_build_object(
                   'reason', g.revoked_reason, 'revoked_by_grant_id', g.revoked_by_grant_id)
                 ELSE jsonb_build_object(
                   'content_sha256', encode(g.content_sha256, 'hex'), 'draft_revision', g.draft_revision) END);
    WHEN 'access_granted', 'access_revoked' THEN
      SELECT * INTO s FROM public.staff_profiles AS x WHERE x.id = NEW.subject_id::uuid;
      v_bad := NOT FOUND
            OR NEW.subject_table <> 'staff'
            OR NEW.subject_id::uuid IS DISTINCT FROM q.target_staff_id
            OR NEW.doc_key IS NOT NULL
            OR NEW.version_id IS NOT NULL
            OR s.website_access_changed_txid IS DISTINCT FROM v_t
            OR s.can_manage_website IS DISTINCT FROM (NEW.action = 'access_granted')
            OR s.can_manage_website IS DISTINCT FROM q.access_new_value
            OR s.website_access_changed_by IS DISTINCT FROM q.actor_id
            OR s.website_access_request_id IS DISTINCT FROM q.request_id
            OR NEW.details IS DISTINCT FROM jsonb_build_object(
                 'old_value', NOT q.access_new_value, 'new_value', q.access_new_value)
            OR (NEW.action = 'access_revoked' AND p.action IS DISTINCT FROM 'access_granted');
    ELSE
      v_bad := true;
  END CASE;

  IF v_bad IS NOT FALSE THEN
    RAISE EXCEPTION 'Event does not match its subject.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;

-- 7.7 G5a: staff row guard, SECURITY DEFINER (R7 4.7)
-- Review rule: any column added to staff_profiles later must be added to
-- the comparison below.
CREATE FUNCTION braunwork_private.staff_website_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  q       braunwork_private.website_requests;
  v_q     boolean;
  v_t     xid8;
  v_reset boolean;
BEGIN
  SELECT * INTO q FROM braunwork_private.website_requests AS r
   WHERE r.txid = pg_current_xact_id_if_assigned();
  v_q := FOUND;

  IF TG_OP = 'INSERT' THEN
    IF v_q THEN
      RAISE EXCEPTION 'Staff changes are not allowed inside a website operation.' USING ERRCODE = '42501';
    END IF;
    IF NEW.can_manage_website
       OR NEW.website_access_changed_by IS NOT NULL
       OR NEW.website_access_request_id IS NOT NULL
       OR NEW.website_access_changed_txid IS NOT NULL THEN
      RAISE EXCEPTION 'New staff cannot start with website access.' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  v_t := pg_current_xact_id();
  v_reset := OLD.can_manage_website
             AND (NEW.role IS DISTINCT FROM OLD.role OR (OLD.is_active AND NOT NEW.is_active));

  IF v_q THEN                                                    -- Rule T2
    IF v_reset
       OR q.function_name <> 'admin_set_staff_website_access'
       OR NEW.id IS DISTINCT FROM q.target_staff_id
       OR NEW.can_manage_website IS NOT DISTINCT FROM OLD.can_manage_website
       OR NEW.can_manage_website IS DISTINCT FROM q.access_new_value
       OR NEW.website_access_changed_by IS DISTINCT FROM q.actor_id
       OR NEW.website_access_request_id IS DISTINCT FROM q.request_id
       OR OLD.website_access_changed_txid IS NOT DISTINCT FROM v_t
       OR (NEW.id, NEW.full_name, NEW.role, NEW.can_manage_inquiries, NEW.is_active, NEW.created_at)
          IS DISTINCT FROM
          (OLD.id, OLD.full_name, OLD.role, OLD.can_manage_inquiries, OLD.is_active, OLD.created_at) THEN
      RAISE EXCEPTION 'Staff changes are not allowed inside a website operation.' USING ERRCODE = '42501';
    END IF;
    IF current_setting('session_replication_role') <> 'origin' THEN
      RAISE EXCEPTION 'Replica mode refused.' USING ERRCODE = 'BWREP';
    END IF;
    NEW.website_access_changed_txid := v_t;
    RETURN NEW;
  END IF;

  IF v_reset THEN                                                -- automatic reset (any caller, any mode)
    NEW.can_manage_website          := false;
    NEW.website_access_changed_by   := NULL;
    NEW.website_access_request_id   := NULL;
    NEW.website_access_changed_txid := v_t;
    RETURN NEW;
  END IF;

  IF NEW.can_manage_website IS DISTINCT FROM OLD.can_manage_website
     OR (NEW.website_access_changed_by, NEW.website_access_request_id, NEW.website_access_changed_txid)
        IS DISTINCT FROM
        (OLD.website_access_changed_by, OLD.website_access_request_id, OLD.website_access_changed_txid) THEN
    RAISE EXCEPTION 'Website access can only be changed through the access function.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;

-- 7.8 G5b: staff identity guard, SECURITY INVOKER (R7 4.8)
CREATE FUNCTION braunwork_private.staff_website_identity_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  q braunwork_private.website_requests;
BEGIN
  IF NEW.can_manage_website IS DISTINCT FROM OLD.can_manage_website
     AND NOT (OLD.can_manage_website
              AND (NEW.role IS DISTINCT FROM OLD.role OR (OLD.is_active AND NOT NEW.is_active))) THEN
    q := braunwork_private.website_require_registration(
           'staff', 'access', NULL, NEW.id, NEW.website_access_changed_by, NEW.website_access_request_id);
  END IF;
  RETURN NEW;
END
$$;

-- 7.9 G5-D: staff delete guard, SECURITY DEFINER (R7 4.9)
CREATE FUNCTION braunwork_private.staff_website_delete_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM braunwork_private.website_requests AS r
              WHERE r.txid = pg_current_xact_id_if_assigned()) THEN
    RAISE EXCEPTION 'Staff deletion is not allowed inside a website operation.' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END
$$;

-- 7.10 Recorders R1-R3, SECURITY DEFINER (R7 4.10)
CREATE FUNCTION braunwork_private.website_documents_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  q        braunwork_private.website_requests;
  v        braunwork_private.website_document_versions;
  v_action text;
  v_role   text;
BEGIN
  SELECT * INTO STRICT q FROM braunwork_private.website_requests AS r WHERE r.txid = pg_current_xact_id();
  SELECT x.role INTO v_role FROM public.staff_profiles AS x WHERE x.id = q.actor_id;
  IF NEW.published_changed_txid IS DISTINCT FROM OLD.published_changed_txid THEN
    SELECT * INTO STRICT v FROM braunwork_private.website_document_versions AS x WHERE x.id = NEW.published_version_id;
    INSERT INTO braunwork_private.website_security_events
      (action, subject_table, subject_id, subject_seq, doc_key, version_id, actor_id, actor_staff_role, request_id, details)
    VALUES
      ('published', 'document', NEW.doc_key, NULL, NEW.doc_key, NEW.published_version_id,
       NEW.published_by, v_role, NEW.published_request_id,
       jsonb_build_object('grant_id', NEW.published_grant_id,
                          'published_generation', NEW.published_generation,
                          'draft_revision', NEW.draft_revision,
                          'content_sha256', encode(v.content_sha256, 'hex')));
  ELSE
    v_action := CASE q.function_name
                  WHEN 'website_save_draft'      THEN 'draft_saved'
                  WHEN 'website_restore_version' THEN 'version_restored'
                  WHEN 'website_discard_draft'   THEN 'draft_discarded' END;
    INSERT INTO braunwork_private.website_security_events
      (action, subject_table, subject_id, subject_seq, doc_key, version_id, actor_id, actor_staff_role, request_id, details)
    VALUES
      (v_action, 'document', NEW.doc_key, NULL, NEW.doc_key, NEW.draft_version_id,
       NEW.draft_updated_by, v_role, NEW.draft_request_id,
       jsonb_build_object('draft_revision', NEW.draft_revision));
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION braunwork_private.website_versions_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  INSERT INTO braunwork_private.website_security_events
    (action, subject_table, subject_id, subject_seq, doc_key, version_id, actor_id, actor_staff_role, request_id, details)
  VALUES
    ('version_created', 'version', NEW.id::text, NULL, NEW.doc_key, NEW.id, NEW.created_by,
     (SELECT x.role FROM public.staff_profiles AS x WHERE x.id = NEW.created_by), NEW.request_id,
     jsonb_build_object('source', NEW.source,
                        'changed_fields', to_jsonb(NEW.changed_fields),
                        'confirmed_fields', to_jsonb(NEW.confirmed_fields),
                        'content_sha256', encode(NEW.content_sha256, 'hex'),
                        'restored_from', NEW.restored_from));
  RETURN NULL;
END
$$;

CREATE FUNCTION braunwork_private.website_grants_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_action  text;
  v_actor   uuid;
  v_request uuid;
  v_details jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_action := 'preview_opened';   v_actor := NEW.created_by; v_request := NEW.created_request_id;
    v_details := jsonb_build_object('content_sha256', encode(NEW.content_sha256, 'hex'), 'draft_revision', NEW.draft_revision);
  ELSIF NEW.used_by IS NOT NULL THEN
    v_action := 'preview_used';     v_actor := NEW.used_by;    v_request := NEW.used_request_id;
    v_details := jsonb_build_object('content_sha256', encode(NEW.content_sha256, 'hex'), 'draft_revision', NEW.draft_revision);
  ELSE
    v_action := 'preview_revoked';  v_actor := NEW.revoked_by; v_request := NEW.revoked_request_id;
    v_details := jsonb_build_object('reason', NEW.revoked_reason, 'revoked_by_grant_id', NEW.revoked_by_grant_id);
  END IF;
  INSERT INTO braunwork_private.website_security_events
    (action, subject_table, subject_id, subject_seq, doc_key, version_id, actor_id, actor_staff_role, request_id, details)
  VALUES
    (v_action, 'grant', NEW.id::text, NULL, NEW.doc_key, NEW.version_id, v_actor,
     (SELECT x.role FROM public.staff_profiles AS x WHERE x.id = v_actor), v_request, v_details);
  RETURN NULL;
END
$$;

-- 7.11 Recorders R4-R5, SECURITY DEFINER (R7 4.11)
CREATE FUNCTION braunwork_private.staff_website_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_seq    integer;
  v_reason text;
BEGIN
  SELECT coalesce(max(e.subject_seq), 0) + 1 INTO v_seq
    FROM braunwork_private.website_security_events AS e
   WHERE e.subject_table = 'staff' AND e.subject_id = NEW.id::text;
  IF NEW.website_access_request_id IS NULL THEN
    v_reason := CASE
                  WHEN NEW.role <> 'staff' AND NOT NEW.is_active THEN 'role_changed_and_deactivated'
                  WHEN NEW.role <> 'staff' THEN 'role_changed'
                  WHEN NOT NEW.is_active THEN 'deactivated' END;
    INSERT INTO braunwork_private.website_security_events
      (action, subject_table, subject_id, subject_seq, details)
    VALUES
      ('access_auto_reset', 'staff', NEW.id::text, v_seq,
       jsonb_build_object('reason', v_reason,
                          'old_role', OLD.role, 'new_role', NEW.role,
                          'old_active', OLD.is_active, 'new_active', NEW.is_active,
                          'last_grant_request_id', OLD.website_access_request_id));
  ELSE
    INSERT INTO braunwork_private.website_security_events
      (action, subject_table, subject_id, subject_seq, actor_id, actor_staff_role, request_id, details)
    VALUES
      (CASE WHEN NEW.can_manage_website THEN 'access_granted' ELSE 'access_revoked' END,
       'staff', NEW.id::text, v_seq, NEW.website_access_changed_by,
       (SELECT x.role FROM public.staff_profiles AS x WHERE x.id = NEW.website_access_changed_by),
       NEW.website_access_request_id,
       jsonb_build_object('old_value', OLD.can_manage_website, 'new_value', NEW.can_manage_website));
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION braunwork_private.staff_website_delete_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_seq integer;
BEGIN
  SELECT coalesce(max(e.subject_seq), 0) + 1 INTO v_seq
    FROM braunwork_private.website_security_events AS e
   WHERE e.subject_table = 'staff' AND e.subject_id = OLD.id::text;
  INSERT INTO braunwork_private.website_security_events
    (action, subject_table, subject_id, subject_seq, details)
  VALUES
    ('access_auto_reset', 'staff', OLD.id::text, v_seq,
     jsonb_build_object('reason', 'deleted',
                        'old_role', OLD.role, 'new_role', NULL,
                        'old_active', OLD.is_active, 'new_active', NULL,
                        'last_grant_request_id', OLD.website_access_request_id));
  RETURN NULL;
END
$$;

-- 7.12 Checkpoint checker, SECURITY DEFINER (R7 5.1)
CREATE FUNCTION braunwork_private.website_operation_checker()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_t        xid8 := pg_current_xact_id();
  q          braunwork_private.website_requests;
  d          braunwork_private.website_documents;
  v          braunwork_private.website_document_versions;
  r          braunwork_private.website_document_versions;
  g          braunwork_private.website_preview_grants;
  s          public.staff_profiles;
  a_role     text;
  a_active   boolean;
  a_flag     boolean;
  c_ver      integer;
  c_ddraft   integer;
  c_dpub     integer;
  c_gnew     integer;
  c_gused    integer;
  c_grev     integer;
  c_staff    integer;
  c_ev       integer;
  c_ev_noreq integer;
  c_ev_other integer;
  v_prev_act text;
  ok         boolean;
BEGIN
  -- U0: exactly one registration exists for this transaction
  SELECT * INTO q FROM braunwork_private.website_requests AS x WHERE x.txid = v_t;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Website operation incomplete.' USING ERRCODE = 'BWAUD';
  END IF;

  -- U1: everything W1 changed in this transaction
  SELECT count(*) INTO c_ver    FROM braunwork_private.website_document_versions AS x WHERE x.created_txid = v_t;
  SELECT count(*) INTO c_ddraft FROM braunwork_private.website_documents AS x WHERE x.draft_changed_txid = v_t;
  SELECT count(*) INTO c_dpub   FROM braunwork_private.website_documents AS x WHERE x.published_changed_txid = v_t;
  SELECT count(*) INTO c_gnew   FROM braunwork_private.website_preview_grants AS x WHERE x.created_txid = v_t;
  SELECT count(*) INTO c_gused  FROM braunwork_private.website_preview_grants AS x WHERE x.used_txid = v_t;
  SELECT count(*) INTO c_grev   FROM braunwork_private.website_preview_grants AS x WHERE x.revoked_txid = v_t;
  SELECT count(*) INTO c_staff  FROM public.staff_profiles AS x WHERE x.website_access_changed_txid = v_t;
  SELECT count(*),
         count(*) FILTER (WHERE x.request_id IS NULL),
         count(*) FILTER (WHERE x.request_id IS DISTINCT FROM q.request_id)
    INTO c_ev, c_ev_noreq, c_ev_other
    FROM braunwork_private.website_security_events AS x WHERE x.txid = v_t;
  IF c_ev_noreq <> 0 OR c_ev_other <> 0 THEN
    RAISE EXCEPTION 'Website operation incomplete.' USING ERRCODE = 'BWAUD';
  END IF;

  -- U2: the actor (row share-locked by this transaction through H1)
  SELECT x.role, x.is_active, x.can_manage_website INTO a_role, a_active, a_flag
    FROM public.staff_profiles AS x WHERE x.id = q.actor_id;
  IF NOT FOUND OR NOT a_active
     OR (q.function_name IN ('website_restore_version', 'website_open_preview', 'website_publish',
                             'admin_set_staff_website_access') AND a_role <> 'admin')
     OR (q.function_name IN ('website_save_draft', 'website_discard_draft')
         AND NOT (a_role = 'admin' OR (a_role = 'staff' AND a_flag))) THEN
    RAISE EXCEPTION 'Website operation incomplete.' USING ERRCODE = 'BWAUD';
  END IF;

  CASE q.function_name

  -- SAVE and RESTORE
  WHEN 'website_save_draft', 'website_restore_version' THEN
    ok := c_ver = 1 AND c_ddraft = 1 AND c_dpub = 0 AND c_gnew = 0 AND c_gused = 0
          AND c_grev = 0 AND c_staff = 0 AND c_ev = 2;
    IF ok THEN
      SELECT * INTO v FROM braunwork_private.website_document_versions AS x WHERE x.created_txid = v_t;
      SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = q.doc_key;
      ok := v.id = q.new_version_id
        AND v.doc_key = q.doc_key
        AND v.created_by = q.actor_id
        AND v.request_id = q.request_id
        AND v.content_sha256 = braunwork_private.website_content_sha256(v.content, v.unconfirmed_fields)
        AND d.draft_changed_txid = v_t
        AND d.draft_version_id = v.id
        AND d.draft_updated_by = q.actor_id
        AND d.draft_request_id = q.request_id
        AND d.published_changed_txid IS DISTINCT FROM v_t;
    END IF;
    IF ok AND q.function_name = 'website_save_draft' THEN
      ok := v.source = 'draft' AND v.restored_from IS NULL;
    ELSIF ok THEN
      SELECT * INTO r FROM braunwork_private.website_document_versions AS x
       WHERE x.id = q.restore_source_id AND x.doc_key = q.doc_key;
      ok := FOUND
        AND v.source = 'restore'
        AND v.restored_from = r.id
        AND r.created_txid IS DISTINCT FROM v_t
        AND v.content = r.content
        AND v.unconfirmed_fields = r.unconfirmed_fields
        AND v.changed_fields = '{}'::text[]
        AND v.confirmed_fields = '{}'::text[];
    END IF;
    IF ok THEN
      ok := (SELECT count(*) FROM braunwork_private.website_security_events AS e
              WHERE e.txid = v_t AND e.action = 'version_created' AND e.subject_table = 'version'
                AND e.subject_id = v.id::text AND e.version_id = v.id AND e.doc_key = q.doc_key
                AND e.actor_id = q.actor_id AND e.request_id = q.request_id) = 1
        AND (SELECT count(*) FROM braunwork_private.website_security_events AS e
              WHERE e.txid = v_t
                AND e.action = (CASE q.function_name WHEN 'website_save_draft' THEN 'draft_saved' ELSE 'version_restored' END)
                AND e.subject_table = 'document' AND e.subject_id = q.doc_key AND e.version_id = v.id
                AND e.actor_id = q.actor_id AND e.request_id = q.request_id
                AND e.details = jsonb_build_object('draft_revision', d.draft_revision)) = 1;
    END IF;

  -- DISCARD
  WHEN 'website_discard_draft' THEN
    ok := c_ver = 0 AND c_ddraft = 1 AND c_dpub = 0 AND c_gnew = 0 AND c_gused = 0
          AND c_grev = 0 AND c_staff = 0 AND c_ev = 1;
    IF ok THEN
      SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = q.doc_key;
      ok := d.draft_changed_txid = v_t
        AND d.draft_version_id = d.published_version_id
        AND d.draft_updated_by = q.actor_id
        AND d.draft_request_id = q.request_id
        AND d.published_changed_txid IS DISTINCT FROM v_t
        AND (SELECT count(*) FROM braunwork_private.website_security_events AS e
              WHERE e.txid = v_t AND e.action = 'draft_discarded' AND e.subject_table = 'document'
                AND e.subject_id = q.doc_key AND e.version_id = d.draft_version_id
                AND e.actor_id = q.actor_id AND e.request_id = q.request_id
                AND e.details = jsonb_build_object('draft_revision', d.draft_revision)) = 1;
    END IF;

  -- PREVIEW (including superseded revocations)
  WHEN 'website_open_preview' THEN
    ok := c_ver = 0 AND c_ddraft = 0 AND c_dpub = 0 AND c_gnew = 1 AND c_gused = 0
          AND c_staff = 0 AND c_ev = 1 + c_grev;
    IF ok THEN
      SELECT * INTO g FROM braunwork_private.website_preview_grants AS x WHERE x.created_txid = v_t;
      SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = q.doc_key;
      SELECT * INTO v FROM braunwork_private.website_document_versions AS x
       WHERE x.id = g.version_id AND x.doc_key = q.doc_key;
      ok := FOUND
        -- PV-1, PV-2, PV-3: the new grant
        AND g.id = q.new_grant_id
        AND g.token_sha256 = q.preview_token_sha256
        AND g.doc_key = q.doc_key
        AND g.created_by = q.actor_id
        AND g.created_request_id = q.request_id
        AND g.used_by IS NULL AND g.revoked_by IS NULL
        AND g.version_id = d.draft_version_id
        AND g.draft_revision = d.draft_revision
        AND d.draft_version_id <> d.published_version_id
        AND g.content_sha256 = v.content_sha256
        AND v.content_sha256 = braunwork_private.website_content_sha256(v.content, v.unconfirmed_fields)
        -- PV-5, PV-6, PV-7, PV-8: every revoked grant
        AND NOT EXISTS (
              SELECT 1 FROM braunwork_private.website_preview_grants AS x
               WHERE x.revoked_txid = v_t
                 AND (x.doc_key = q.doc_key
                      AND x.created_by = q.actor_id
                      AND x.created_txid <> v_t
                      AND x.id <> g.id
                      AND x.used_by IS NULL
                      AND x.revoked_reason = 'superseded_by_preview'
                      AND x.revoked_by_grant_id = g.id
                      AND x.revoked_by = q.actor_id
                      AND x.revoked_request_id = q.request_id) IS NOT TRUE)
        -- PV-4: every revoked grant was open before this transaction
        AND NOT EXISTS (
              SELECT 1 FROM braunwork_private.website_preview_grants AS x
                JOIN braunwork_private.website_security_events AS e
                  ON e.subject_table = 'grant' AND e.subject_id = x.id::text
               WHERE x.revoked_txid = v_t AND e.txid <> v_t AND e.action <> 'preview_opened')
        -- PV-9: completeness, no other open grant by this admin on this document
        AND NOT EXISTS (
              SELECT 1 FROM braunwork_private.website_preview_grants AS x
               WHERE x.doc_key = q.doc_key AND x.created_by = q.actor_id
                 AND x.used_by IS NULL AND x.revoked_by IS NULL AND x.id <> g.id)
        -- PV-10: events
        AND (SELECT count(*) FROM braunwork_private.website_security_events AS e
              WHERE e.txid = v_t AND e.action = 'preview_opened' AND e.subject_table = 'grant'
                AND e.subject_id = g.id::text AND e.doc_key = q.doc_key AND e.version_id = g.version_id
                AND e.actor_id = q.actor_id AND e.request_id = q.request_id
                AND e.details = jsonb_build_object('content_sha256', encode(g.content_sha256, 'hex'),
                                                   'draft_revision', g.draft_revision)) = 1
        AND (SELECT count(*) FROM braunwork_private.website_security_events AS e
               JOIN braunwork_private.website_preview_grants AS x
                 ON e.subject_table = 'grant' AND e.subject_id = x.id::text
              WHERE e.txid = v_t AND e.action = 'preview_revoked' AND x.revoked_txid = v_t
                AND e.actor_id = q.actor_id AND e.request_id = q.request_id
                AND e.details = jsonb_build_object('reason', 'superseded_by_preview',
                                                   'revoked_by_grant_id', g.id)) = c_grev;
    END IF;

  -- PUBLISH (including publish revocations)
  WHEN 'website_publish' THEN
    ok := c_ver = 0 AND c_ddraft = 0 AND c_dpub = 1 AND c_gnew = 0 AND c_gused = 1
          AND c_staff = 0 AND c_ev = 2 + c_grev;
    IF ok THEN
      SELECT * INTO g FROM braunwork_private.website_preview_grants AS x WHERE x.used_txid = v_t;
      SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = q.doc_key;
      SELECT * INTO v FROM braunwork_private.website_document_versions AS x
       WHERE x.id = g.version_id AND x.doc_key = q.doc_key;
      ok := FOUND
        -- PB-1, PB-2: the used grant
        AND g.doc_key = q.doc_key
        AND g.token_sha256 = q.preview_token_sha256
        AND g.created_by = q.actor_id
        AND g.used_by = q.actor_id
        AND g.used_request_id = q.request_id
        AND g.created_txid <> v_t
        AND g.used_at <= g.expires_at
        AND NOT EXISTS (
              SELECT 1 FROM braunwork_private.website_security_events AS e
               WHERE e.subject_table = 'grant' AND e.subject_id = g.id::text
                 AND e.txid <> v_t AND e.action <> 'preview_opened')
        -- PB-3, PB-4, PB-5: the document and the content
        AND d.published_changed_txid = v_t
        AND d.published_grant_id = g.id
        AND d.published_version_id = g.version_id
        AND d.published_by = q.actor_id
        AND d.published_request_id = q.request_id
        AND d.draft_changed_txid IS DISTINCT FROM v_t
        AND d.draft_revision = g.draft_revision
        AND d.draft_version_id = g.version_id
        AND g.content_sha256 = v.content_sha256
        AND v.content_sha256 = braunwork_private.website_content_sha256(v.content, v.unconfirmed_fields)
        -- PB-7, PB-8, PB-9, PB-10: every revoked grant
        AND NOT EXISTS (
              SELECT 1 FROM braunwork_private.website_preview_grants AS x
               WHERE x.revoked_txid = v_t
                 AND (x.doc_key = q.doc_key
                      AND x.id <> g.id
                      AND x.created_txid <> v_t
                      AND x.used_by IS NULL
                      AND x.revoked_reason = 'superseded_by_publish'
                      AND x.revoked_by_grant_id = g.id
                      AND x.revoked_by = q.actor_id
                      AND x.revoked_request_id = q.request_id) IS NOT TRUE)
        -- PB-6: every revoked grant was open before this transaction
        AND NOT EXISTS (
              SELECT 1 FROM braunwork_private.website_preview_grants AS x
                JOIN braunwork_private.website_security_events AS e
                  ON e.subject_table = 'grant' AND e.subject_id = x.id::text
               WHERE x.revoked_txid = v_t AND e.txid <> v_t AND e.action <> 'preview_opened')
        -- PB-11: completeness, no open grant left on the document
        AND NOT EXISTS (
              SELECT 1 FROM braunwork_private.website_preview_grants AS x
               WHERE x.doc_key = q.doc_key AND x.used_by IS NULL AND x.revoked_by IS NULL)
        -- PB-12: events
        AND (SELECT count(*) FROM braunwork_private.website_security_events AS e
              WHERE e.txid = v_t AND e.action = 'published' AND e.subject_table = 'document'
                AND e.subject_id = q.doc_key AND e.version_id = g.version_id
                AND e.actor_id = q.actor_id AND e.request_id = q.request_id
                AND e.details = jsonb_build_object('grant_id', g.id,
                                                   'published_generation', d.published_generation,
                                                   'draft_revision', g.draft_revision,
                                                   'content_sha256', encode(g.content_sha256, 'hex'))) = 1
        AND (SELECT count(*) FROM braunwork_private.website_security_events AS e
              WHERE e.txid = v_t AND e.action = 'preview_used' AND e.subject_table = 'grant'
                AND e.subject_id = g.id::text AND e.version_id = g.version_id
                AND e.actor_id = q.actor_id AND e.request_id = q.request_id
                AND e.details = jsonb_build_object('content_sha256', encode(g.content_sha256, 'hex'),
                                                   'draft_revision', g.draft_revision)) = 1
        AND (SELECT count(*) FROM braunwork_private.website_security_events AS e
               JOIN braunwork_private.website_preview_grants AS x
                 ON e.subject_table = 'grant' AND e.subject_id = x.id::text
              WHERE e.txid = v_t AND e.action = 'preview_revoked' AND x.revoked_txid = v_t
                AND e.actor_id = q.actor_id AND e.request_id = q.request_id
                AND e.details = jsonb_build_object('reason', 'superseded_by_publish',
                                                   'revoked_by_grant_id', g.id)) = c_grev;
    END IF;

  -- ACCESS CHANGE
  WHEN 'admin_set_staff_website_access' THEN
    ok := c_ver = 0 AND c_ddraft = 0 AND c_dpub = 0 AND c_gnew = 0 AND c_gused = 0
          AND c_grev = 0 AND c_staff = 1 AND c_ev = 1;
    IF ok THEN
      SELECT * INTO s FROM public.staff_profiles AS x WHERE x.id = q.target_staff_id;
      ok := FOUND
        AND s.website_access_changed_txid = v_t
        AND s.can_manage_website = q.access_new_value
        AND s.website_access_changed_by = q.actor_id
        AND s.website_access_request_id = q.request_id
        AND s.role = 'staff'
        AND (NOT q.access_new_value OR s.is_active)
        AND s.id <> q.actor_id
        AND (SELECT count(*) FROM braunwork_private.website_security_events AS e
              WHERE e.txid = v_t AND e.subject_table = 'staff' AND e.subject_id = s.id::text
                AND e.action = (CASE WHEN q.access_new_value THEN 'access_granted' ELSE 'access_revoked' END)
                AND e.actor_id = q.actor_id AND e.request_id = q.request_id
                AND e.details = jsonb_build_object('old_value', NOT q.access_new_value,
                                                   'new_value', q.access_new_value)
                AND e.subject_seq = (SELECT max(m.subject_seq) FROM braunwork_private.website_security_events AS m
                                      WHERE m.subject_table = 'staff' AND m.subject_id = s.id::text)) = 1;
    END IF;
    IF ok THEN
      SELECT p.action INTO v_prev_act
        FROM braunwork_private.website_security_events AS p
       WHERE p.subject_table = 'staff' AND p.subject_id = s.id::text AND p.txid <> v_t
       ORDER BY p.subject_seq DESC
       LIMIT 1;
      ok := CASE WHEN q.access_new_value
                 THEN coalesce(v_prev_act, 'none') IN ('none', 'access_revoked', 'access_auto_reset')
                 ELSE v_prev_act = 'access_granted' END;
    END IF;

  ELSE
    ok := false;
  END CASE;

  IF ok IS NOT TRUE THEN
    RAISE EXCEPTION 'Website operation incomplete or inconsistent.' USING ERRCODE = 'BWAUD';
  END IF;
  RETURN NULL;
END
$$;

-- 7.13 No EXECUTE for anyone on trigger functions (R7 4.12)
REVOKE ALL ON FUNCTION
  braunwork_private.website_requests_guard(),
  braunwork_private.website_truncate_guard(),
  braunwork_private.website_documents_guard(),
  braunwork_private.website_versions_guard(),
  braunwork_private.website_grants_guard(),
  braunwork_private.website_events_guard(),
  braunwork_private.staff_website_guard(),
  braunwork_private.staff_website_identity_guard(),
  braunwork_private.staff_website_delete_guard(),
  braunwork_private.website_documents_record(),
  braunwork_private.website_versions_record(),
  braunwork_private.website_grants_record(),
  braunwork_private.staff_website_record(),
  braunwork_private.staff_website_delete_record(),
  braunwork_private.website_operation_checker()
FROM PUBLIC;

-- =====================================================================
-- 8. Triggers and ENABLE ALWAYS (R7 3.7)
-- =====================================================================
-- website_requests
CREATE TRIGGER g0_website_requests_guard BEFORE INSERT OR UPDATE OR DELETE ON braunwork_private.website_requests
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_requests_guard();
CREATE TRIGGER gt_website_truncate_guard BEFORE TRUNCATE ON braunwork_private.website_requests
  FOR EACH STATEMENT EXECUTE FUNCTION braunwork_private.website_truncate_guard();
CREATE CONSTRAINT TRIGGER website_operation_complete AFTER INSERT ON braunwork_private.website_requests
  DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_operation_checker();

-- website_documents
CREATE TRIGGER g1_website_documents_guard BEFORE INSERT OR UPDATE OR DELETE ON braunwork_private.website_documents
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_documents_guard();
CREATE TRIGGER gt_website_truncate_guard BEFORE TRUNCATE ON braunwork_private.website_documents
  FOR EACH STATEMENT EXECUTE FUNCTION braunwork_private.website_truncate_guard();
CREATE TRIGGER r1_website_documents_record AFTER UPDATE ON braunwork_private.website_documents
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_documents_record();
CREATE CONSTRAINT TRIGGER website_operation_complete AFTER UPDATE ON braunwork_private.website_documents
  DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_operation_checker();

-- website_document_versions
CREATE TRIGGER g2_website_versions_guard BEFORE INSERT OR UPDATE OR DELETE ON braunwork_private.website_document_versions
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_versions_guard();
CREATE TRIGGER gt_website_truncate_guard BEFORE TRUNCATE ON braunwork_private.website_document_versions
  FOR EACH STATEMENT EXECUTE FUNCTION braunwork_private.website_truncate_guard();
CREATE TRIGGER r2_website_versions_record AFTER INSERT ON braunwork_private.website_document_versions
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_versions_record();
CREATE CONSTRAINT TRIGGER website_operation_complete AFTER INSERT ON braunwork_private.website_document_versions
  DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_operation_checker();

-- website_preview_grants
CREATE TRIGGER g3_website_grants_guard BEFORE INSERT OR UPDATE OR DELETE ON braunwork_private.website_preview_grants
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_grants_guard();
CREATE TRIGGER gt_website_truncate_guard BEFORE TRUNCATE ON braunwork_private.website_preview_grants
  FOR EACH STATEMENT EXECUTE FUNCTION braunwork_private.website_truncate_guard();
CREATE TRIGGER r3_website_grants_record AFTER INSERT OR UPDATE ON braunwork_private.website_preview_grants
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_grants_record();
CREATE CONSTRAINT TRIGGER website_operation_complete AFTER INSERT OR UPDATE ON braunwork_private.website_preview_grants
  DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_operation_checker();

-- website_security_events
CREATE TRIGGER g4_website_events_guard BEFORE INSERT OR UPDATE OR DELETE ON braunwork_private.website_security_events
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.website_events_guard();
CREATE TRIGGER gt_website_truncate_guard BEFORE TRUNCATE ON braunwork_private.website_security_events
  FOR EACH STATEMENT EXECUTE FUNCTION braunwork_private.website_truncate_guard();

-- public.staff_profiles
CREATE TRIGGER g5a_staff_website_guard BEFORE INSERT OR UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.staff_website_guard();
CREATE TRIGGER g5b_staff_website_identity_guard BEFORE UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.staff_website_identity_guard();
CREATE TRIGGER g5d_staff_website_delete_guard BEFORE DELETE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.staff_website_delete_guard();
CREATE TRIGGER r4_staff_website_record AFTER UPDATE ON public.staff_profiles
  FOR EACH ROW WHEN (OLD.can_manage_website IS DISTINCT FROM NEW.can_manage_website)
  EXECUTE FUNCTION braunwork_private.staff_website_record();
CREATE TRIGGER r5_staff_website_delete_record AFTER DELETE ON public.staff_profiles
  FOR EACH ROW WHEN (OLD.can_manage_website)
  EXECUTE FUNCTION braunwork_private.staff_website_delete_record();

-- ENABLE ALWAYS: every W1 trigger (22 lines)
ALTER TABLE braunwork_private.website_requests          ENABLE ALWAYS TRIGGER g0_website_requests_guard;
ALTER TABLE braunwork_private.website_requests          ENABLE ALWAYS TRIGGER gt_website_truncate_guard;
ALTER TABLE braunwork_private.website_requests          ENABLE ALWAYS TRIGGER website_operation_complete;
ALTER TABLE braunwork_private.website_documents         ENABLE ALWAYS TRIGGER g1_website_documents_guard;
ALTER TABLE braunwork_private.website_documents         ENABLE ALWAYS TRIGGER gt_website_truncate_guard;
ALTER TABLE braunwork_private.website_documents         ENABLE ALWAYS TRIGGER r1_website_documents_record;
ALTER TABLE braunwork_private.website_documents         ENABLE ALWAYS TRIGGER website_operation_complete;
ALTER TABLE braunwork_private.website_document_versions ENABLE ALWAYS TRIGGER g2_website_versions_guard;
ALTER TABLE braunwork_private.website_document_versions ENABLE ALWAYS TRIGGER gt_website_truncate_guard;
ALTER TABLE braunwork_private.website_document_versions ENABLE ALWAYS TRIGGER r2_website_versions_record;
ALTER TABLE braunwork_private.website_document_versions ENABLE ALWAYS TRIGGER website_operation_complete;
ALTER TABLE braunwork_private.website_preview_grants    ENABLE ALWAYS TRIGGER g3_website_grants_guard;
ALTER TABLE braunwork_private.website_preview_grants    ENABLE ALWAYS TRIGGER gt_website_truncate_guard;
ALTER TABLE braunwork_private.website_preview_grants    ENABLE ALWAYS TRIGGER r3_website_grants_record;
ALTER TABLE braunwork_private.website_preview_grants    ENABLE ALWAYS TRIGGER website_operation_complete;
ALTER TABLE braunwork_private.website_security_events   ENABLE ALWAYS TRIGGER g4_website_events_guard;
ALTER TABLE braunwork_private.website_security_events   ENABLE ALWAYS TRIGGER gt_website_truncate_guard;
ALTER TABLE public.staff_profiles                       ENABLE ALWAYS TRIGGER g5a_staff_website_guard;
ALTER TABLE public.staff_profiles                       ENABLE ALWAYS TRIGGER g5b_staff_website_identity_guard;
ALTER TABLE public.staff_profiles                       ENABLE ALWAYS TRIGGER g5d_staff_website_delete_guard;
ALTER TABLE public.staff_profiles                       ENABLE ALWAYS TRIGGER r4_staff_website_record;
ALTER TABLE public.staff_profiles                       ENABLE ALWAYS TRIGGER r5_staff_website_delete_record;

-- =====================================================================
-- 9. Row-level security, policies and table grants (R7 3.8)
--    Guard-set columns (txid, *_at, *_txid, db_*, content_sha256 on
--    versions) are granted to no one (RA-10).
-- =====================================================================
ALTER TABLE braunwork_private.website_requests          ENABLE ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.website_requests          FORCE  ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.website_documents         ENABLE ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.website_documents         FORCE  ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.website_document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.website_document_versions FORCE  ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.website_preview_grants    ENABLE ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.website_preview_grants    FORCE  ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.website_security_events   ENABLE ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.website_security_events   FORCE  ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  braunwork_private.website_requests, braunwork_private.website_documents,
  braunwork_private.website_document_versions, braunwork_private.website_preview_grants,
  braunwork_private.website_security_events
FROM PUBLIC, anon, authenticated, service_role;

CREATE POLICY website_requests_editor_insert ON braunwork_private.website_requests
  FOR INSERT TO braunwork_website_editor
  WITH CHECK (function_name IN ('website_save_draft', 'website_discard_draft', 'website_restore_version'));
CREATE POLICY website_requests_publisher_insert ON braunwork_private.website_requests
  FOR INSERT TO braunwork_website_publisher
  WITH CHECK (function_name IN ('website_open_preview', 'website_publish'));
CREATE POLICY website_requests_access_insert ON braunwork_private.website_requests
  FOR INSERT TO braunwork_website_access_admin
  WITH CHECK (function_name = 'admin_set_staff_website_access');
CREATE POLICY website_documents_select ON braunwork_private.website_documents
  FOR SELECT TO braunwork_website_editor, braunwork_website_publisher USING (true);
CREATE POLICY website_documents_update ON braunwork_private.website_documents
  FOR UPDATE TO braunwork_website_editor, braunwork_website_publisher USING (true) WITH CHECK (true);
CREATE POLICY website_versions_select ON braunwork_private.website_document_versions
  FOR SELECT TO braunwork_website_editor, braunwork_website_publisher USING (true);
CREATE POLICY website_versions_insert ON braunwork_private.website_document_versions
  FOR INSERT TO braunwork_website_editor WITH CHECK (true);
CREATE POLICY website_grants_select ON braunwork_private.website_preview_grants
  FOR SELECT TO braunwork_website_publisher USING (true);
CREATE POLICY website_grants_insert ON braunwork_private.website_preview_grants
  FOR INSERT TO braunwork_website_publisher WITH CHECK (true);
CREATE POLICY website_grants_update ON braunwork_private.website_preview_grants
  FOR UPDATE TO braunwork_website_publisher USING (true) WITH CHECK (true);
CREATE POLICY staff_website_access_select ON public.staff_profiles
  FOR SELECT TO braunwork_website_access_admin USING (true);
CREATE POLICY staff_website_access_update ON public.staff_profiles
  FOR UPDATE TO braunwork_website_access_admin
  USING (role = 'staff')
  WITH CHECK (role = 'staff' AND (NOT can_manage_website OR is_active));

GRANT INSERT (request_id, function_name, actor_id, doc_key, target_staff_id, access_new_value,
              new_version_id, restore_source_id, new_grant_id, preview_token_sha256)
  ON braunwork_private.website_requests
  TO braunwork_website_editor, braunwork_website_publisher, braunwork_website_access_admin;
GRANT SELECT ON braunwork_private.website_documents TO braunwork_website_editor, braunwork_website_publisher;
GRANT UPDATE (draft_version_id, draft_revision, draft_updated_by, draft_request_id)
  ON braunwork_private.website_documents TO braunwork_website_editor;
GRANT UPDATE (published_version_id, published_generation, published_grant_id, published_by, published_request_id)
  ON braunwork_private.website_documents TO braunwork_website_publisher;
GRANT SELECT ON braunwork_private.website_document_versions TO braunwork_website_editor, braunwork_website_publisher;
GRANT INSERT (id, doc_key, content, unconfirmed_fields, confirmed_fields, changed_fields,
              source, restored_from, created_by, request_id)
  ON braunwork_private.website_document_versions TO braunwork_website_editor;
GRANT SELECT ON braunwork_private.website_preview_grants TO braunwork_website_publisher;
GRANT INSERT (id, doc_key, token_sha256, version_id, content_sha256, draft_revision, created_by, created_request_id)
  ON braunwork_private.website_preview_grants TO braunwork_website_publisher;
GRANT UPDATE (used_by, used_request_id, revoked_by, revoked_request_id, revoked_reason, revoked_by_grant_id)
  ON braunwork_private.website_preview_grants TO braunwork_website_publisher;
GRANT SELECT (id, role, is_active, can_manage_website, website_access_changed_by,
              website_access_request_id, website_access_changed_txid)
  ON public.staff_profiles TO braunwork_website_access_admin;
GRANT UPDATE (can_manage_website, website_access_changed_by, website_access_request_id)
  ON public.staff_profiles TO braunwork_website_access_admin;

-- =====================================================================
-- 10. API functions (R7 5.2-5.7) and read functions (R8 6; R-1 from
--     R8.1 3). Created as postgres; ownership moves in section 11.
-- =====================================================================

-- 10.1 website_save_draft (R7 5.2)
CREATE FUNCTION public.website_save_draft(
  p_actor_id uuid, p_doc_key text, p_expected_revision integer,
  p_content jsonb, p_confirm_fields text[], p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_new_id  uuid;
  v_fields  text[];
  v_confirm text[];
  v_changed text[];
  v_unconf  text[];
  a         record;
  d         braunwork_private.website_documents;
  cur       braunwork_private.website_document_versions;
BEGIN
  -- P0
  IF p_actor_id IS NULL OR p_request_id IS NULL OR p_doc_key IS NULL OR p_doc_key NOT IN ('contact', 'footer')
     OR p_expected_revision IS NULL OR p_confirm_fields IS NULL
     OR array_position(p_confirm_fields, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid request.' USING ERRCODE = '22023';
  END IF;
  PERFORM braunwork_private.website_validate_content(p_doc_key, p_content);
  v_fields := CASE p_doc_key
                WHEN 'contact' THEN ARRAY['email', 'instagram_handle', 'location', 'phone_e164']
                ELSE ARRAY['company_name', 'service_labels'] END;
  v_confirm := ARRAY(SELECT DISTINCT f FROM unnest(p_confirm_fields) AS f ORDER BY f);
  IF cardinality(v_confirm) <> cardinality(p_confirm_fields) OR NOT (v_confirm <@ v_fields) THEN
    RAISE EXCEPTION 'Invalid confirm list.' USING ERRCODE = '22023';
  END IF;
  v_new_id := gen_random_uuid();
  -- P1
  SET CONSTRAINTS braunwork_private.website_operation_complete DEFERRED;
  -- P2
  INSERT INTO braunwork_private.website_requests (request_id, function_name, actor_id, doc_key, new_version_id)
  VALUES (p_request_id, 'website_save_draft', p_actor_id, p_doc_key, v_new_id);
  -- P3
  SELECT * INTO a FROM braunwork_private.website_lock_actor(p_actor_id);
  IF NOT FOUND OR NOT a.is_active
     OR NOT (a.role = 'admin' OR (a.role = 'staff' AND a.can_manage_website)) THEN
    RAISE EXCEPTION 'Not allowed.' USING ERRCODE = '42501';
  END IF;
  IF a.role <> 'admin' AND cardinality(v_confirm) > 0 THEN
    RAISE EXCEPTION 'Only an admin can confirm fields.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = p_doc_key FOR UPDATE;
  IF d.draft_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'Changed meanwhile.' USING ERRCODE = 'BW409';
  END IF;
  SELECT * INTO cur FROM braunwork_private.website_document_versions AS x WHERE x.id = d.draft_version_id;
  v_changed := ARRAY(SELECT f FROM unnest(v_fields) AS f
                      WHERE (p_content -> f) IS DISTINCT FROM (cur.content -> f) ORDER BY f);
  IF NOT (v_confirm <@ (cur.unconfirmed_fields || v_changed)) THEN
    RAISE EXCEPTION 'Confirmed field is neither unconfirmed nor changed.' USING ERRCODE = '22023';
  END IF;
  v_unconf := ARRAY(SELECT DISTINCT f FROM unnest(cur.unconfirmed_fields || v_changed) AS f
                     WHERE NOT (f = ANY (v_confirm)) ORDER BY f);
  IF cardinality(v_changed) = 0 AND v_unconf = cur.unconfirmed_fields THEN
    RAISE EXCEPTION 'Nothing to save.' USING ERRCODE = '22023';
  END IF;
  -- P4
  INSERT INTO braunwork_private.website_document_versions
    (id, doc_key, content, unconfirmed_fields, confirmed_fields, changed_fields, source, restored_from, created_by, request_id)
  VALUES (v_new_id, p_doc_key, p_content, v_unconf, v_confirm, v_changed, 'draft', NULL, p_actor_id, p_request_id);
  UPDATE braunwork_private.website_documents
     SET draft_version_id = v_new_id, draft_revision = d.draft_revision + 1,
         draft_updated_by = p_actor_id, draft_request_id = p_request_id
   WHERE doc_key = p_doc_key;
  -- P5
  SET CONSTRAINTS braunwork_private.website_operation_complete IMMEDIATE;
  RETURN jsonb_build_object('doc_key', p_doc_key, 'draft_revision', d.draft_revision + 1,
                            'version_id', v_new_id, 'unconfirmed_fields', to_jsonb(v_unconf));
END
$$;

-- 10.2 website_restore_version (R7 5.3)
CREATE FUNCTION public.website_restore_version(
  p_actor_id uuid, p_doc_key text, p_source_version_id uuid, p_expected_revision integer, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_new_id uuid;
  a        record;
  d        braunwork_private.website_documents;
  src      braunwork_private.website_document_versions;
  cur      braunwork_private.website_document_versions;
BEGIN
  -- P0
  IF p_actor_id IS NULL OR p_request_id IS NULL OR p_doc_key IS NULL OR p_doc_key NOT IN ('contact', 'footer')
     OR p_source_version_id IS NULL OR p_expected_revision IS NULL THEN
    RAISE EXCEPTION 'Invalid request.' USING ERRCODE = '22023';
  END IF;
  v_new_id := gen_random_uuid();
  -- P1
  SET CONSTRAINTS braunwork_private.website_operation_complete DEFERRED;
  -- P2
  INSERT INTO braunwork_private.website_requests
    (request_id, function_name, actor_id, doc_key, new_version_id, restore_source_id)
  VALUES (p_request_id, 'website_restore_version', p_actor_id, p_doc_key, v_new_id, p_source_version_id);
  -- P3
  SELECT * INTO a FROM braunwork_private.website_lock_actor(p_actor_id);
  IF NOT FOUND OR NOT a.is_active OR a.role <> 'admin' THEN
    RAISE EXCEPTION 'Not allowed.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = p_doc_key FOR UPDATE;
  IF d.draft_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'Changed meanwhile.' USING ERRCODE = 'BW409';
  END IF;
  SELECT * INTO src FROM braunwork_private.website_document_versions AS x
   WHERE x.id = p_source_version_id AND x.doc_key = p_doc_key;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Version not found.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO cur FROM braunwork_private.website_document_versions AS x WHERE x.id = d.draft_version_id;
  IF src.content = cur.content AND src.unconfirmed_fields = cur.unconfirmed_fields THEN
    RAISE EXCEPTION 'Nothing to restore.' USING ERRCODE = '22023';
  END IF;
  -- P4
  INSERT INTO braunwork_private.website_document_versions
    (id, doc_key, content, unconfirmed_fields, confirmed_fields, changed_fields, source, restored_from, created_by, request_id)
  VALUES (v_new_id, p_doc_key, src.content, src.unconfirmed_fields, '{}', '{}', 'restore', src.id, p_actor_id, p_request_id);
  UPDATE braunwork_private.website_documents
     SET draft_version_id = v_new_id, draft_revision = d.draft_revision + 1,
         draft_updated_by = p_actor_id, draft_request_id = p_request_id
   WHERE doc_key = p_doc_key;
  -- P5
  SET CONSTRAINTS braunwork_private.website_operation_complete IMMEDIATE;
  RETURN jsonb_build_object('doc_key', p_doc_key, 'draft_revision', d.draft_revision + 1, 'version_id', v_new_id);
END
$$;

-- 10.3 website_discard_draft (R7 5.4)
CREATE FUNCTION public.website_discard_draft(
  p_actor_id uuid, p_doc_key text, p_expected_revision integer, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  a record;
  d braunwork_private.website_documents;
BEGIN
  -- P0
  IF p_actor_id IS NULL OR p_request_id IS NULL OR p_doc_key IS NULL OR p_doc_key NOT IN ('contact', 'footer')
     OR p_expected_revision IS NULL THEN
    RAISE EXCEPTION 'Invalid request.' USING ERRCODE = '22023';
  END IF;
  -- P1
  SET CONSTRAINTS braunwork_private.website_operation_complete DEFERRED;
  -- P2
  INSERT INTO braunwork_private.website_requests (request_id, function_name, actor_id, doc_key)
  VALUES (p_request_id, 'website_discard_draft', p_actor_id, p_doc_key);
  -- P3
  SELECT * INTO a FROM braunwork_private.website_lock_actor(p_actor_id);
  IF NOT FOUND OR NOT a.is_active
     OR NOT (a.role = 'admin' OR (a.role = 'staff' AND a.can_manage_website)) THEN
    RAISE EXCEPTION 'Not allowed.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = p_doc_key FOR UPDATE;
  IF d.draft_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'Changed meanwhile.' USING ERRCODE = 'BW409';
  END IF;
  IF d.draft_version_id = d.published_version_id THEN
    RAISE EXCEPTION 'Nothing to discard.' USING ERRCODE = '22023';
  END IF;
  -- P4
  UPDATE braunwork_private.website_documents
     SET draft_version_id = d.published_version_id, draft_revision = d.draft_revision + 1,
         draft_updated_by = p_actor_id, draft_request_id = p_request_id
   WHERE doc_key = p_doc_key;
  -- P5
  SET CONSTRAINTS braunwork_private.website_operation_complete IMMEDIATE;
  RETURN jsonb_build_object('doc_key', p_doc_key, 'draft_revision', d.draft_revision + 1,
                            'version_id', d.published_version_id);
END
$$;

-- 10.4 website_open_preview (R7 5.5)
CREATE FUNCTION public.website_open_preview(
  p_actor_id uuid, p_doc_key text, p_expected_revision integer, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_grant_id uuid;
  v_token    text;
  v_hash     bytea;
  a          record;
  d          braunwork_private.website_documents;
  v          braunwork_private.website_document_versions;
  v_expires  timestamptz;
BEGIN
  -- P0
  IF p_actor_id IS NULL OR p_request_id IS NULL OR p_doc_key IS NULL OR p_doc_key NOT IN ('contact', 'footer')
     OR p_expected_revision IS NULL THEN
    RAISE EXCEPTION 'Invalid request.' USING ERRCODE = '22023';
  END IF;
  v_grant_id := gen_random_uuid();
  v_token := translate(encode(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'base64'), '+/=', '-_');
  v_hash := sha256(convert_to(v_token, 'UTF8'));
  -- P1
  SET CONSTRAINTS braunwork_private.website_operation_complete DEFERRED;
  -- P2
  INSERT INTO braunwork_private.website_requests
    (request_id, function_name, actor_id, doc_key, new_grant_id, preview_token_sha256)
  VALUES (p_request_id, 'website_open_preview', p_actor_id, p_doc_key, v_grant_id, v_hash);
  -- P3
  SELECT * INTO a FROM braunwork_private.website_lock_actor(p_actor_id);
  IF NOT FOUND OR NOT a.is_active OR a.role <> 'admin' THEN
    RAISE EXCEPTION 'Not allowed.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = p_doc_key FOR UPDATE;
  IF d.draft_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'Changed meanwhile.' USING ERRCODE = 'BW409';
  END IF;
  IF d.draft_version_id = d.published_version_id THEN
    RAISE EXCEPTION 'Nothing to preview.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v FROM braunwork_private.website_document_versions AS x WHERE x.id = d.draft_version_id;
  PERFORM 1 FROM braunwork_private.website_preview_grants AS x
   WHERE x.doc_key = p_doc_key AND x.created_by = p_actor_id AND x.used_by IS NULL AND x.revoked_by IS NULL
   ORDER BY x.id FOR UPDATE;
  -- P4
  INSERT INTO braunwork_private.website_preview_grants
    (id, doc_key, token_sha256, version_id, content_sha256, draft_revision, created_by, created_request_id)
  VALUES (v_grant_id, p_doc_key, v_hash, d.draft_version_id, v.content_sha256, d.draft_revision, p_actor_id, p_request_id);
  UPDATE braunwork_private.website_preview_grants
     SET revoked_by = p_actor_id, revoked_request_id = p_request_id,
         revoked_reason = 'superseded_by_preview', revoked_by_grant_id = v_grant_id
   WHERE doc_key = p_doc_key AND created_by = p_actor_id
     AND used_by IS NULL AND revoked_by IS NULL AND id <> v_grant_id;
  -- P5
  SET CONSTRAINTS braunwork_private.website_operation_complete IMMEDIATE;
  SELECT x.expires_at INTO v_expires FROM braunwork_private.website_preview_grants AS x WHERE x.id = v_grant_id;
  RETURN jsonb_build_object('doc_key', p_doc_key, 'preview_token', v_token, 'expires_at', v_expires,
                            'version_id', d.draft_version_id, 'draft_revision', d.draft_revision);
END
$$;

-- 10.5 website_publish (R7 5.6)
CREATE FUNCTION public.website_publish(
  p_actor_id uuid, p_doc_key text, p_preview_token text, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_hash bytea;
  a      record;
  d      braunwork_private.website_documents;
  g      braunwork_private.website_preview_grants;
  v      braunwork_private.website_document_versions;
BEGIN
  -- P0
  IF p_actor_id IS NULL OR p_request_id IS NULL OR p_doc_key IS NULL OR p_doc_key NOT IN ('contact', 'footer')
     OR p_preview_token IS NULL OR p_preview_token !~ '^[A-Za-z0-9_-]{43}$' THEN
    RAISE EXCEPTION 'Invalid request.' USING ERRCODE = '22023';
  END IF;
  v_hash := sha256(convert_to(p_preview_token, 'UTF8'));
  -- P1
  SET CONSTRAINTS braunwork_private.website_operation_complete DEFERRED;
  -- P2
  INSERT INTO braunwork_private.website_requests (request_id, function_name, actor_id, doc_key, preview_token_sha256)
  VALUES (p_request_id, 'website_publish', p_actor_id, p_doc_key, v_hash);
  -- P3
  SELECT * INTO a FROM braunwork_private.website_lock_actor(p_actor_id);
  IF NOT FOUND OR NOT a.is_active OR a.role <> 'admin' THEN
    RAISE EXCEPTION 'Not allowed.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = p_doc_key FOR UPDATE;
  SELECT * INTO g FROM braunwork_private.website_preview_grants AS x
   WHERE x.token_sha256 = v_hash AND x.doc_key = p_doc_key FOR UPDATE;
  IF NOT FOUND OR g.used_by IS NOT NULL OR g.revoked_by IS NOT NULL
     OR g.expires_at <= clock_timestamp() OR g.created_by <> p_actor_id THEN
    RAISE EXCEPTION 'Preview invalid.' USING ERRCODE = 'BW410';
  END IF;
  SELECT * INTO v FROM braunwork_private.website_document_versions AS x
   WHERE x.id = g.version_id AND x.doc_key = p_doc_key;
  IF g.draft_revision <> d.draft_revision OR g.version_id <> d.draft_version_id
     OR v.content_sha256 IS DISTINCT FROM g.content_sha256 THEN
    RAISE EXCEPTION 'Changed meanwhile.' USING ERRCODE = 'BW409';
  END IF;
  PERFORM 1 FROM braunwork_private.website_preview_grants AS x
   WHERE x.doc_key = p_doc_key AND x.used_by IS NULL AND x.revoked_by IS NULL AND x.id <> g.id
   ORDER BY x.id FOR UPDATE;
  -- P4
  UPDATE braunwork_private.website_preview_grants
     SET used_by = p_actor_id, used_request_id = p_request_id
   WHERE id = g.id;
  UPDATE braunwork_private.website_preview_grants
     SET revoked_by = p_actor_id, revoked_request_id = p_request_id,
         revoked_reason = 'superseded_by_publish', revoked_by_grant_id = g.id
   WHERE doc_key = p_doc_key AND used_by IS NULL AND revoked_by IS NULL AND id <> g.id;
  UPDATE braunwork_private.website_documents
     SET published_version_id = g.version_id, published_generation = d.published_generation + 1,
         published_grant_id = g.id, published_by = p_actor_id, published_request_id = p_request_id
   WHERE doc_key = p_doc_key;
  -- P5
  SET CONSTRAINTS braunwork_private.website_operation_complete IMMEDIATE;
  RETURN jsonb_build_object('doc_key', p_doc_key, 'published_version_id', g.version_id,
                            'published_generation', d.published_generation + 1);
END
$$;

-- 10.6 admin_set_staff_website_access (R7 5.7)
-- The access-admin UPDATE policy USING (role = 'staff') makes an admin
-- target invisible to the FOR UPDATE lookup, so it gets 22023.
CREATE FUNCTION public.admin_set_staff_website_access(
  p_actor_id uuid, p_target_staff_id uuid, p_enabled boolean, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  a record;
  t record;
BEGIN
  -- P0
  IF p_actor_id IS NULL OR p_target_staff_id IS NULL OR p_enabled IS NULL OR p_request_id IS NULL
     OR p_actor_id = p_target_staff_id THEN
    RAISE EXCEPTION 'Invalid request.' USING ERRCODE = '22023';
  END IF;
  -- P1
  SET CONSTRAINTS braunwork_private.website_operation_complete DEFERRED;
  -- P2
  INSERT INTO braunwork_private.website_requests
    (request_id, function_name, actor_id, target_staff_id, access_new_value)
  VALUES (p_request_id, 'admin_set_staff_website_access', p_actor_id, p_target_staff_id, p_enabled);
  -- P3
  PERFORM pg_advisory_xact_lock(710249834, 1);
  SELECT * INTO a FROM braunwork_private.website_lock_actor(p_actor_id);
  IF NOT FOUND OR NOT a.is_active OR a.role <> 'admin' THEN
    RAISE EXCEPTION 'Not allowed.' USING ERRCODE = '42501';
  END IF;
  SELECT x.id, x.is_active, x.can_manage_website INTO t
    FROM public.staff_profiles AS x WHERE x.id = p_target_staff_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target must be an existing staff member.' USING ERRCODE = '22023';
  END IF;
  IF p_enabled AND NOT t.is_active THEN
    RAISE EXCEPTION 'Target must be active.' USING ERRCODE = '22023';
  END IF;
  IF t.can_manage_website = p_enabled THEN
    RAISE EXCEPTION 'Nothing to change.' USING ERRCODE = '22023';
  END IF;
  -- P4
  UPDATE public.staff_profiles
     SET can_manage_website = p_enabled,
         website_access_changed_by = p_actor_id,
         website_access_request_id = p_request_id
   WHERE id = p_target_staff_id;
  -- P5
  SET CONSTRAINTS braunwork_private.website_operation_complete IMMEDIATE;
  RETURN jsonb_build_object('staff_id', p_target_staff_id, 'can_manage_website', p_enabled);
END
$$;

-- 10.7 R-1 website_get_published (R8.1 3): exactly the keys contact and
-- footer; published content only, never unconfirmed_fields.
CREATE FUNCTION public.website_get_published()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'contact', (SELECT v.content
                  FROM braunwork_private.website_documents AS d
                  JOIN braunwork_private.website_document_versions AS v
                    ON v.doc_key = d.doc_key AND v.id = d.published_version_id
                 WHERE d.doc_key = 'contact'),
    'footer',  (SELECT v.content
                  FROM braunwork_private.website_documents AS d
                  JOIN braunwork_private.website_document_versions AS v
                    ON v.doc_key = d.doc_key AND v.id = d.published_version_id
                 WHERE d.doc_key = 'footer'))
$$;

-- 10.8 R-2 website_admin_list_documents (R8 6)
CREATE FUNCTION public.website_admin_list_documents(p_actor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  a        record;
  v_result jsonb;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Invalid request.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO a FROM braunwork_private.website_read_actor(p_actor_id);
  IF NOT FOUND OR NOT a.is_active
     OR NOT (a.role = 'admin' OR (a.role = 'staff' AND a.can_manage_website)) THEN
    RAISE EXCEPTION 'Not allowed.' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_agg(jsonb_build_object(
           'doc_key',                     d.doc_key,
           'draft_revision',              d.draft_revision,
           'draft_differs',               d.draft_version_id <> d.published_version_id,
           'draft_unconfirmed_count',     cardinality(dv.unconfirmed_fields),
           'published_unconfirmed_count', cardinality(pv.unconfirmed_fields),
           'published_generation',        d.published_generation,
           'draft_updated_at',            d.draft_updated_at,
           'published_at',                d.published_at)
         ORDER BY d.doc_key)
    INTO v_result
    FROM braunwork_private.website_documents AS d
    JOIN braunwork_private.website_document_versions AS dv
      ON dv.doc_key = d.doc_key AND dv.id = d.draft_version_id
    JOIN braunwork_private.website_document_versions AS pv
      ON pv.doc_key = d.doc_key AND pv.id = d.published_version_id;
  RETURN coalesce(v_result, '[]'::jsonb);
END
$$;

-- 10.9 R-3 website_admin_get_document (R8 6)
CREATE FUNCTION public.website_admin_get_document(p_actor_id uuid, p_doc_key text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  a        record;
  v_result jsonb;
BEGIN
  IF p_actor_id IS NULL OR p_doc_key IS NULL OR p_doc_key NOT IN ('contact', 'footer') THEN
    RAISE EXCEPTION 'Invalid request.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO a FROM braunwork_private.website_read_actor(p_actor_id);
  IF NOT FOUND OR NOT a.is_active
     OR NOT (a.role = 'admin' OR (a.role = 'staff' AND a.can_manage_website)) THEN
    RAISE EXCEPTION 'Not allowed.' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
           'doc_key',              d.doc_key,
           'draft_revision',       d.draft_revision,
           'draft_version_id',     d.draft_version_id,
           'draft_content',        dv.content,
           'unconfirmed_fields',   to_jsonb(dv.unconfirmed_fields),
           'published_version_id', d.published_version_id,
           'published_content',    pv.content,
           'published_generation', d.published_generation,
           'draft_differs',        d.draft_version_id <> d.published_version_id)
    INTO v_result
    FROM braunwork_private.website_documents AS d
    JOIN braunwork_private.website_document_versions AS dv
      ON dv.doc_key = d.doc_key AND dv.id = d.draft_version_id
    JOIN braunwork_private.website_document_versions AS pv
      ON pv.doc_key = d.doc_key AND pv.id = d.published_version_id
   WHERE d.doc_key = p_doc_key;
  IF v_result IS NULL THEN
    RAISE EXCEPTION 'Document not found.' USING ERRCODE = '22023';
  END IF;
  RETURN v_result;
END
$$;

-- 10.10 R-4 website_list_versions (R8 6): metadata only, keyset paging.
CREATE FUNCTION public.website_list_versions(
  p_actor_id uuid, p_doc_key text, p_limit integer, p_before uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  a        record;
  d        braunwork_private.website_documents;
  b        braunwork_private.website_document_versions;
  v_limit  integer;
  v_result jsonb;
BEGIN
  IF p_actor_id IS NULL OR p_doc_key IS NULL OR p_doc_key NOT IN ('contact', 'footer')
     OR (p_limit IS NOT NULL AND p_limit NOT BETWEEN 1 AND 50) THEN
    RAISE EXCEPTION 'Invalid request.' USING ERRCODE = '22023';
  END IF;
  v_limit := coalesce(p_limit, 20);
  SELECT * INTO a FROM braunwork_private.website_read_actor(p_actor_id);
  IF NOT FOUND OR NOT a.is_active
     OR NOT (a.role = 'admin' OR (a.role = 'staff' AND a.can_manage_website)) THEN
    RAISE EXCEPTION 'Not allowed.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO d FROM braunwork_private.website_documents AS x WHERE x.doc_key = p_doc_key;
  IF p_before IS NOT NULL THEN
    SELECT * INTO b FROM braunwork_private.website_document_versions AS x
     WHERE x.id = p_before AND x.doc_key = p_doc_key;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Version not found.' USING ERRCODE = '22023';
    END IF;
  END IF;
  SELECT coalesce(jsonb_agg(p.item ORDER BY p.created_at DESC, p.id DESC), '[]'::jsonb)
    INTO v_result
    FROM (SELECT x.id, x.created_at,
                 jsonb_build_object(
                   'version_id',         x.id,
                   'source',             x.source,
                   'restored_from',      x.restored_from,
                   'created_by',         x.created_by,
                   'created_at',         x.created_at,
                   'changed_fields',     to_jsonb(x.changed_fields),
                   'confirmed_fields',   to_jsonb(x.confirmed_fields),
                   'unconfirmed_fields', to_jsonb(x.unconfirmed_fields),
                   'is_draft',           x.id = d.draft_version_id,
                   'is_published',       x.id = d.published_version_id) AS item
            FROM braunwork_private.website_document_versions AS x
           WHERE x.doc_key = p_doc_key
             AND (p_before IS NULL OR (x.created_at, x.id) < (b.created_at, b.id))
           ORDER BY x.created_at DESC, x.id DESC
           LIMIT v_limit) AS p;
  RETURN v_result;
END
$$;

-- 10.11 R-5 website_get_version (R8 6)
CREATE FUNCTION public.website_get_version(p_actor_id uuid, p_version_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  a        record;
  v_result jsonb;
BEGIN
  IF p_actor_id IS NULL OR p_version_id IS NULL THEN
    RAISE EXCEPTION 'Invalid request.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO a FROM braunwork_private.website_read_actor(p_actor_id);
  IF NOT FOUND OR NOT a.is_active
     OR NOT (a.role = 'admin' OR (a.role = 'staff' AND a.can_manage_website)) THEN
    RAISE EXCEPTION 'Not allowed.' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
           'version_id',         x.id,
           'doc_key',            x.doc_key,
           'content',            x.content,
           'unconfirmed_fields', to_jsonb(x.unconfirmed_fields),
           'confirmed_fields',   to_jsonb(x.confirmed_fields),
           'changed_fields',     to_jsonb(x.changed_fields),
           'source',             x.source,
           'restored_from',      x.restored_from,
           'created_by',         x.created_by,
           'created_at',         x.created_at,
           'is_draft',           x.id = d.draft_version_id,
           'is_published',       x.id = d.published_version_id)
    INTO v_result
    FROM braunwork_private.website_document_versions AS x
    JOIN braunwork_private.website_documents AS d ON d.doc_key = x.doc_key
   WHERE x.id = p_version_id;
  IF v_result IS NULL THEN
    RAISE EXCEPTION 'Version not found.' USING ERRCODE = '22023';
  END IF;
  RETURN v_result;
END
$$;

-- 10.12 Function privileges (R7 5.8, R8 6). Set while postgres still owns
-- the functions.
REVOKE ALL ON FUNCTION
  public.website_save_draft(uuid, text, integer, jsonb, text[], uuid),
  public.website_restore_version(uuid, text, uuid, integer, uuid),
  public.website_discard_draft(uuid, text, integer, uuid),
  public.website_open_preview(uuid, text, integer, uuid),
  public.website_publish(uuid, text, text, uuid),
  public.admin_set_staff_website_access(uuid, uuid, boolean, uuid),
  public.website_get_published(),
  public.website_admin_list_documents(uuid),
  public.website_admin_get_document(uuid, text),
  public.website_list_versions(uuid, text, integer, uuid),
  public.website_get_version(uuid, uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.website_save_draft(uuid, text, integer, jsonb, text[], uuid),
  public.website_restore_version(uuid, text, uuid, integer, uuid),
  public.website_discard_draft(uuid, text, integer, uuid),
  public.website_open_preview(uuid, text, integer, uuid),
  public.website_publish(uuid, text, text, uuid),
  public.admin_set_staff_website_access(uuid, uuid, boolean, uuid),
  public.website_get_published(),
  public.website_admin_list_documents(uuid),
  public.website_admin_get_document(uuid, text),
  public.website_list_versions(uuid, text, integer, uuid),
  public.website_get_version(uuid, uuid)
TO service_role;

-- =====================================================================
-- 11. Ownership transfer with TEMPORARY access (Migration A technique;
--     R7 8.2 step 11). Removed again below, in the same transaction.
-- =====================================================================
DO $temp_access$
DECLARE
  v_me     oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_role   text;
  v_oid    oid;
  v_before text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['braunwork_website_editor', 'braunwork_website_publisher',
                                'braunwork_website_access_admin'] LOOP
    v_oid := v_role::pg_catalog.regrole;
    SELECT COALESCE(pg_catalog.string_agg(
             pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
             ',' ORDER BY m.grantor), '')
    INTO v_before
    FROM pg_catalog.pg_auth_members AS m
    WHERE m.roleid = v_oid AND m.member = v_me;
    PERFORM pg_catalog.set_config('braunwork.w1_before_' || v_role, v_before, true);

    IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
               WHERE m.roleid = v_oid AND m.member = v_me AND m.grantor = v_me) THEN
      RAISE EXCEPTION 'A membership in % granted by % already exists; not modifying it.', v_role, current_user;
    END IF;

    IF pg_catalog.pg_has_role(current_user, v_role, 'SET') THEN
      PERFORM pg_catalog.set_config('braunwork.w1_revoke_member_' || v_role, 'off', true);
    ELSE
      EXECUTE pg_catalog.format('GRANT %I TO %I WITH INHERIT FALSE, SET TRUE', v_role, current_user);
      PERFORM pg_catalog.set_config('braunwork.w1_revoke_member_' || v_role, 'on', true);
    END IF;

    IF pg_catalog.has_schema_privilege(v_role, 'public', 'CREATE') THEN
      PERFORM pg_catalog.set_config('braunwork.w1_revoke_create_' || v_role, 'off', true);
    ELSE
      EXECUTE pg_catalog.format('GRANT CREATE ON SCHEMA public TO %I', v_role);
      PERFORM pg_catalog.set_config('braunwork.w1_revoke_create_' || v_role, 'on', true);
    END IF;
  END LOOP;
END
$temp_access$;

ALTER FUNCTION public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)      OWNER TO braunwork_website_editor;
ALTER FUNCTION public.website_restore_version(uuid, text, uuid, integer, uuid)          OWNER TO braunwork_website_editor;
ALTER FUNCTION public.website_discard_draft(uuid, text, integer, uuid)                  OWNER TO braunwork_website_editor;
ALTER FUNCTION public.website_get_published()                                           OWNER TO braunwork_website_editor;
ALTER FUNCTION public.website_admin_list_documents(uuid)                                OWNER TO braunwork_website_editor;
ALTER FUNCTION public.website_admin_get_document(uuid, text)                            OWNER TO braunwork_website_editor;
ALTER FUNCTION public.website_list_versions(uuid, text, integer, uuid)                  OWNER TO braunwork_website_editor;
ALTER FUNCTION public.website_get_version(uuid, uuid)                                   OWNER TO braunwork_website_editor;
ALTER FUNCTION public.website_open_preview(uuid, text, integer, uuid)                   OWNER TO braunwork_website_publisher;
ALTER FUNCTION public.website_publish(uuid, text, text, uuid)                           OWNER TO braunwork_website_publisher;
ALTER FUNCTION public.admin_set_staff_website_access(uuid, uuid, boolean, uuid)         OWNER TO braunwork_website_access_admin;

DO $temp_access_end$
DECLARE
  v_me    oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_role  text;
  v_after text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['braunwork_website_editor', 'braunwork_website_publisher',
                                'braunwork_website_access_admin'] LOOP
    IF pg_catalog.current_setting('braunwork.w1_revoke_create_' || v_role) = 'on' THEN
      EXECUTE pg_catalog.format('REVOKE CREATE ON SCHEMA public FROM %I', v_role);
    END IF;
    IF pg_catalog.current_setting('braunwork.w1_revoke_member_' || v_role) = 'on' THEN
      EXECUTE pg_catalog.format('REVOKE %I FROM %I GRANTED BY %I', v_role, current_user, current_user);
    END IF;

    SELECT COALESCE(pg_catalog.string_agg(
             pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
             ',' ORDER BY m.grantor), '')
    INTO v_after
    FROM pg_catalog.pg_auth_members AS m
    WHERE m.roleid = v_role::pg_catalog.regrole AND m.member = v_me;

    IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.w1_before_' || v_role) THEN
      RAISE EXCEPTION 'Membership of % in % changed (before [%], after [%]); aborting.',
        current_user, v_role, pg_catalog.current_setting('braunwork.w1_before_' || v_role), v_after;
    END IF;
  END LOOP;
END
$temp_access_end$;

-- =====================================================================
-- 12. POST-CHECKS (before COMMIT). Any mismatch aborts the transaction.
-- =====================================================================
DO $postcheck$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_postgres oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'postgres');
  v_roles    oid[];
  v_n        integer;
  v_item     record;
BEGIN
  -- Roles: attributes, and nobody can act as an owner role.
  SELECT pg_catalog.array_agg(r.oid) INTO v_roles
  FROM pg_catalog.pg_roles AS r
  WHERE r.rolname IN ('braunwork_website_editor', 'braunwork_website_publisher', 'braunwork_website_access_admin')
    AND NOT r.rolsuper AND NOT r.rolcanlogin AND NOT r.rolinherit AND NOT r.rolbypassrls
    AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolreplication;
  IF pg_catalog.cardinality(v_roles) IS DISTINCT FROM 3 THEN
    v_problems := v_problems || 'owner roles missing or with wrong attributes'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = ANY (v_roles) AND (m.inherit_option OR m.set_option)) THEN
    v_problems := v_problems || 'some role can inherit or SET ROLE to an owner role'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.member = ANY (v_roles)) THEN
    v_problems := v_problems || 'an owner role is a member of another role'::text;
  END IF;
  -- postgres must still have BYPASSRLS (see the preflight).
  IF (SELECT r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'postgres') IS NOT TRUE THEN
    v_problems := v_problems || 'role postgres lacks BYPASSRLS'::text;
  END IF;

  -- Tables: owner postgres, RLS enabled and forced.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'braunwork_private'
    AND c.relname IN ('website_requests', 'website_document_versions', 'website_preview_grants',
                      'website_documents', 'website_security_events')
    AND c.relkind = 'r' AND c.relowner = v_postgres AND c.relrowsecurity AND c.relforcerowsecurity;
  IF v_n <> 5 THEN
    v_problems := v_problems || 'W1 tables: owner/RLS not as designed'::text;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) AS acl
    WHERE n.nspname = 'braunwork_private' AND c.relname LIKE 'website\_%' AND c.relkind = 'r'
      AND (acl.grantee = 0 OR acl.grantee IN (SELECT r.oid FROM pg_catalog.pg_roles AS r
                                              WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'authenticator')))) THEN
    v_problems := v_problems || 'a W1 table is granted to PUBLIC or an API role'::text;
  END IF;

  -- Seed: two documents, both at revision 0 / generation 0, draft = published.
  SELECT count(*) INTO v_n FROM braunwork_private.website_documents AS d
  WHERE d.doc_key IN ('contact', 'footer') AND d.draft_revision = 0 AND d.published_generation = 0
    AND d.draft_version_id = d.published_version_id;
  IF v_n <> 2 OR (SELECT count(*) FROM braunwork_private.website_documents) <> 2 THEN
    v_problems := v_problems || 'seed documents not as designed'::text;
  END IF;
  IF (SELECT count(*) FROM braunwork_private.website_document_versions WHERE source = 'seed') <> 2
     OR (SELECT count(*) FROM braunwork_private.website_document_versions) <> 2 THEN
    v_problems := v_problems || 'seed versions not as designed'::text;
  END IF;
  IF (SELECT count(*) FROM braunwork_private.website_security_events WHERE action = 'seed') <> 4
     OR (SELECT count(*) FROM braunwork_private.website_security_events) <> 4 THEN
    v_problems := v_problems || 'seed events not as designed'::text;
  END IF;
  IF (SELECT count(*) FROM braunwork_private.website_requests) <> 0
     OR (SELECT count(*) FROM braunwork_private.website_preview_grants) <> 0 THEN
    v_problems := v_problems || 'registry or grants not empty'::text;
  END IF;

  -- Functions: owner, SECURITY DEFINER flag, volatility, search_path.
  FOR v_item IN
    SELECT e.sig, e.owner, e.definer, e.vol,
           pg_catalog.to_regprocedure(e.sig) AS proc
    FROM (VALUES
      ('braunwork_private.website_lock_actor(uuid)', 'postgres', true, 'v'),
      ('braunwork_private.website_read_actor(uuid)', 'postgres', true, 's'),
      ('braunwork_private.website_current_request()', 'postgres', true, 'v'),
      ('braunwork_private.website_require_registration(text, text, text, uuid, uuid, uuid)', 'postgres', false, 'v'),
      ('braunwork_private.website_content_sha256(jsonb, text[])', 'postgres', false, 's'),
      ('braunwork_private.website_validate_content(text, jsonb)', 'postgres', false, 's'),
      ('braunwork_private.website_requests_guard()', 'postgres', false, 'v'),
      ('braunwork_private.website_truncate_guard()', 'postgres', false, 'v'),
      ('braunwork_private.website_documents_guard()', 'postgres', false, 'v'),
      ('braunwork_private.website_versions_guard()', 'postgres', false, 'v'),
      ('braunwork_private.website_grants_guard()', 'postgres', false, 'v'),
      ('braunwork_private.website_events_guard()', 'postgres', false, 'v'),
      ('braunwork_private.staff_website_guard()', 'postgres', true, 'v'),
      ('braunwork_private.staff_website_identity_guard()', 'postgres', false, 'v'),
      ('braunwork_private.staff_website_delete_guard()', 'postgres', true, 'v'),
      ('braunwork_private.website_documents_record()', 'postgres', true, 'v'),
      ('braunwork_private.website_versions_record()', 'postgres', true, 'v'),
      ('braunwork_private.website_grants_record()', 'postgres', true, 'v'),
      ('braunwork_private.staff_website_record()', 'postgres', true, 'v'),
      ('braunwork_private.staff_website_delete_record()', 'postgres', true, 'v'),
      ('braunwork_private.website_operation_checker()', 'postgres', true, 'v'),
      ('public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'braunwork_website_editor', true, 'v'),
      ('public.website_restore_version(uuid, text, uuid, integer, uuid)', 'braunwork_website_editor', true, 'v'),
      ('public.website_discard_draft(uuid, text, integer, uuid)', 'braunwork_website_editor', true, 'v'),
      ('public.website_get_published()', 'braunwork_website_editor', true, 's'),
      ('public.website_admin_list_documents(uuid)', 'braunwork_website_editor', true, 's'),
      ('public.website_admin_get_document(uuid, text)', 'braunwork_website_editor', true, 's'),
      ('public.website_list_versions(uuid, text, integer, uuid)', 'braunwork_website_editor', true, 's'),
      ('public.website_get_version(uuid, uuid)', 'braunwork_website_editor', true, 's'),
      ('public.website_open_preview(uuid, text, integer, uuid)', 'braunwork_website_publisher', true, 'v'),
      ('public.website_publish(uuid, text, text, uuid)', 'braunwork_website_publisher', true, 'v'),
      ('public.admin_set_staff_website_access(uuid, uuid, boolean, uuid)', 'braunwork_website_access_admin', true, 'v')
    ) AS e(sig, owner, definer, vol)
  LOOP
    IF v_item.proc IS NULL THEN
      v_problems := v_problems || ('function missing: ' || v_item.sig);
    ELSIF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc AS p
      WHERE p.oid = v_item.proc
        AND p.proowner = v_item.owner::pg_catalog.regrole
        AND p.prosecdef = v_item.definer
        AND p.provolatile = v_item.vol::"char"
        AND p.proconfig = ARRAY['search_path=""']::text[]) THEN
      v_problems := v_problems || ('function attributes differ: ' || v_item.sig);
    END IF;
  END LOOP;

  -- No PUBLIC EXECUTE on any W1 function; API functions for service_role only.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE ((n.nspname = 'braunwork_private' AND (p.proname LIKE 'website\_%' OR p.proname LIKE 'staff\_website\_%'))
        OR (n.nspname = 'public' AND (p.proname LIKE 'website\_%' OR p.proname = 'admin_set_staff_website_access')))
      AND pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')) THEN
    v_problems := v_problems || 'a W1 function is executable by PUBLIC'::text;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND (p.proname LIKE 'website\_%' OR p.proname = 'admin_set_staff_website_access')
      AND (pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
           OR pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
           OR NOT pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE'))) THEN
    v_problems := v_problems || 'W1 API function EXECUTE grants not as designed'::text;
  END IF;

  -- Triggers: the 22 W1 triggers, all ENABLE ALWAYS, and nothing else.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_trigger AS t
  WHERE NOT t.tgisinternal AND t.tgenabled = 'A'
    AND t.tgrelid IN ('braunwork_private.website_requests'::pg_catalog.regclass,
                      'braunwork_private.website_documents'::pg_catalog.regclass,
                      'braunwork_private.website_document_versions'::pg_catalog.regclass,
                      'braunwork_private.website_preview_grants'::pg_catalog.regclass,
                      'braunwork_private.website_security_events'::pg_catalog.regclass,
                      'public.staff_profiles'::pg_catalog.regclass)
    AND t.tgname IN ('g0_website_requests_guard', 'gt_website_truncate_guard', 'website_operation_complete',
                     'g1_website_documents_guard', 'r1_website_documents_record',
                     'g2_website_versions_guard', 'r2_website_versions_record',
                     'g3_website_grants_guard', 'r3_website_grants_record',
                     'g4_website_events_guard',
                     'g5a_staff_website_guard', 'g5b_staff_website_identity_guard',
                     'g5d_staff_website_delete_guard', 'r4_staff_website_record',
                     'r5_staff_website_delete_record');
  IF v_n <> 22 THEN
    v_problems := v_problems || ('expected 22 ENABLE ALWAYS W1 triggers, found ' || v_n);
  END IF;
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_trigger AS t
  WHERE NOT t.tgisinternal
    AND t.tgrelid IN ('braunwork_private.website_requests'::pg_catalog.regclass,
                      'braunwork_private.website_documents'::pg_catalog.regclass,
                      'braunwork_private.website_document_versions'::pg_catalog.regclass,
                      'braunwork_private.website_preview_grants'::pg_catalog.regclass,
                      'braunwork_private.website_security_events'::pg_catalog.regclass);
  IF v_n <> 17 THEN
    v_problems := v_problems || ('unexpected trigger count on W1 tables: ' || v_n);
  END IF;
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_trigger AS t
  WHERE NOT t.tgisinternal AND t.tgrelid = 'public.staff_profiles'::pg_catalog.regclass;
  IF v_n <> 6 THEN
    v_problems := v_problems || ('unexpected trigger count on staff_profiles: ' || v_n);
  END IF;

  -- Checkpoint: exactly 4 deferrable, initially immediate constraint triggers.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.connamespace
  WHERE n.nspname = 'braunwork_private' AND c.conname = 'website_operation_complete'
    AND c.contype = 't' AND c.condeferrable AND NOT c.condeferred;
  IF v_n <> 4 OR (SELECT count(*) FROM pg_catalog.pg_constraint AS c
                  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.connamespace
                  WHERE n.nspname = 'braunwork_private' AND c.conname = 'website_operation_complete') <> 4 THEN
    v_problems := v_problems || 'checkpoint constraint triggers not as designed'::text;
  END IF;

  -- Policies: exactly the 12 W1 policies.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies AS p
  WHERE (p.schemaname = 'braunwork_private' AND p.tablename LIKE 'website\_%')
     OR (p.schemaname = 'public' AND p.tablename = 'staff_profiles' AND p.policyname LIKE 'staff\_website\_%');
  IF v_n <> 12 THEN
    v_problems := v_problems || ('expected 12 W1 policies, found ' || v_n);
  END IF;

  -- staff_profiles: 4 new columns (existing rows flag false), 4 CHECKs.
  IF (SELECT count(*) FROM pg_catalog.pg_attribute AS a
      WHERE a.attrelid = 'public.staff_profiles'::pg_catalog.regclass AND NOT a.attisdropped
        AND a.attname IN ('can_manage_website', 'website_access_changed_txid',
                          'website_access_changed_by', 'website_access_request_id')) <> 4 THEN
    v_problems := v_problems || 'staff_profiles W1 columns missing'::text;
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_constraint AS c
      WHERE c.conrelid = 'public.staff_profiles'::pg_catalog.regclass AND c.contype = 'c'
        AND c.conname IN ('staff_website_flag_scope', 'staff_website_meta_pair',
                          'staff_website_meta_txid', 'staff_website_flag_granter')) <> 4 THEN
    v_problems := v_problems || 'staff_profiles W1 CHECK constraints missing'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM public.staff_profiles AS s WHERE s.can_manage_website) THEN
    v_problems := v_problems || 'a staff member already has website access'::text;
  END IF;

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W1 post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
