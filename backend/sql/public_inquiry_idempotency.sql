-- =====================================================================
-- PROPOSED / NOT APPROVED / NOT APPLIED
-- Do not run this file against any database until it has been reviewed
-- and explicitly approved. The shared/live database must only ever be
-- changed manually by the project owner, after approval.
--
-- Migration A: idempotent public inquiries + durable confirmation-email queue.
-- Assembled from the reviewed Parts 1-5 with revisions B1-B8 and the
-- follow-up corrections (hostname regex verification, single permissive
-- INSERT policy check).
--
-- This file contains ONE runnable script (Migration A, sections 0-9).
-- Migration B, Migration C, the emergency rollback and the monitoring
-- queries are at the end, inside a block comment: they are separate
-- scripts for later, and must never be run together with Migration A.
-- =====================================================================

-- Migration A: idempotent public inquiries + durable confirmation-email queue.
-- Target: Supabase PostgreSQL 16+ (live: 17.11). Run as postgres.
-- Dry run: replace the final COMMIT with ROLLBACK.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- =====================================================================
-- 0. PREFLIGHT (read-only). Any problem aborts before a change is made.
-- =====================================================================
DO $preflight$
DECLARE
  v_owner_oid    oid;
  v_owner_bypass boolean;
  v_me_oid       oid;
  v_me_super     boolean;
  v_private      oid;
  v_old          regprocedure;
  v_rls          boolean;
  v_force        boolean;
  v_table_owner  oid;
  v_problems     text[] := ARRAY[]::text[];
  v_item         text;
  v_need         record;
BEGIN
  IF pg_catalog.current_setting('server_version_num')::integer < 160000 THEN
    RAISE EXCEPTION 'PostgreSQL 16 or newer is required.';
  END IF;

  SELECT r.oid, r.rolbypassrls INTO v_owner_oid, v_owner_bypass
  FROM pg_catalog.pg_roles AS r
  WHERE r.rolname = 'braunwork_function_owner'
    AND NOT r.rolsuper AND NOT r.rolcanlogin;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'braunwork_function_owner is missing, is a superuser, or can log in.';
  END IF;

  SELECT r.oid, r.rolsuper INTO v_me_oid, v_me_super
  FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user;

  v_private := pg_catalog.to_regnamespace('braunwork_private');
  IF v_private IS NULL THEN
    RAISE EXCEPTION 'Schema braunwork_private is missing.';
  END IF;
  IF pg_catalog.to_regclass('public.inquiries') IS NULL THEN
    RAISE EXCEPTION 'Table public.inquiries is missing.';
  END IF;
  v_old := pg_catalog.to_regprocedure(
    'public.submit_public_inquiry(text, text, text, text, text, text)');
  IF v_old IS NULL THEN
    RAISE EXCEPTION 'public.submit_public_inquiry(6 x text) is missing.';
  END IF;

  -- Built-ins the new functions use: must exist and be executable by the owner.
  FOREACH v_item IN ARRAY ARRAY[
    'pg_catalog.sha256(bytea)',
    'pg_catalog.gen_random_uuid()',
    'pg_catalog.encode(bytea, text)',
    'pg_catalog.convert_to(text, name)',
    'pg_catalog.to_jsonb(anyelement)',
    'pg_catalog.btrim(text)',
    'pg_catalog.lower(text)',
    'pg_catalog.now()',
    'pg_catalog.power(double precision, double precision)',
    'pg_catalog.make_interval(integer, integer, integer, integer, integer, integer, double precision)'
  ] LOOP
    IF pg_catalog.to_regprocedure(v_item) IS NULL THEN
      v_problems := pg_catalog.array_append(v_problems, 'missing built-in ' || v_item);
    ELSIF NOT pg_catalog.has_function_privilege(
            v_owner_oid, v_item::pg_catalog.regprocedure, 'EXECUTE') THEN
      v_problems := pg_catalog.array_append(v_problems, 'owner cannot execute ' || v_item);
    END IF;
  END LOOP;

  -- Existing function must match the reviewed export exactly
  -- (body fingerprint ignores CR characters, so CRLF/LF copies compare equal).
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc AS p
    WHERE p.oid = v_old
      AND p.prosecdef
      AND p.proowner = v_owner_oid
      AND p.prorettype = 'pg_catalog.void'::pg_catalog.regtype
      AND p.proargnames = ARRAY['p_name','p_email','p_phone','p_category','p_subject','p_message']::text[]
      AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']::text[]
      AND pg_catalog.md5(pg_catalog.replace(p.prosrc, pg_catalog.chr(13), ''))
          = '93059a8524d8761efb07d3a6ceef22e9'
  ) THEN
    v_problems := pg_catalog.array_append(v_problems,
      'existing submit_public_inquiry differs from the reviewed export (owner, security, arguments, search_path or body)');
  END IF;
  IF pg_catalog.has_function_privilege('anon', v_old, 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', v_old, 'EXECUTE') THEN
    v_problems := pg_catalog.array_append(v_problems,
      'existing submit_public_inquiry is executable by anon/authenticated');
  END IF;
  IF NOT pg_catalog.has_function_privilege('service_role', v_old, 'EXECUTE') THEN
    v_problems := pg_catalog.array_append(v_problems,
      'service_role cannot execute existing submit_public_inquiry');
  END IF;

  -- Objects created here must not exist yet.
  IF pg_catalog.to_regclass('braunwork_private.public_inquiry_submissions') IS NOT NULL
     OR pg_catalog.to_regclass('braunwork_private.inquiry_confirmation_emails') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text)') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.claim_inquiry_confirmations(integer, integer, text)') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text)') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.purge_public_inquiry_submissions(integer)') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.get_inquiry_confirmation_status(uuid)') IS NOT NULL THEN
    v_problems := pg_catalog.array_append(v_problems, 'objects created by this migration already exist');
  END IF;

  -- inquiries: column shapes and current owner privileges (reviewed state).
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a
                 WHERE a.attrelid = 'public.inquiries'::pg_catalog.regclass
                   AND a.attname = 'id' AND NOT a.attisdropped
                   AND a.atttypid = 'pg_catalog.uuid'::pg_catalog.regtype
                   AND a.attidentity = '' AND a.attgenerated = '') THEN
    v_problems := pg_catalog.array_append(v_problems, 'inquiries.id is not a plain uuid column');
  END IF;
  IF pg_catalog.has_column_privilege(v_owner_oid, 'public.inquiries'::pg_catalog.regclass, 'id', 'INSERT') THEN
    v_problems := pg_catalog.array_append(v_problems,
      'owner already has INSERT(id) on inquiries; live state differs from the reviewed export');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a
                 WHERE a.attrelid = 'public.inquiries'::pg_catalog.regclass
                   AND a.attname = 'created_at' AND NOT a.attisdropped) THEN
    v_problems := pg_catalog.array_append(v_problems, 'inquiries.created_at missing');
  END IF;
  FOREACH v_item IN ARRAY ARRAY['name','email','phone','category','subject','message'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a
                   WHERE a.attrelid = 'public.inquiries'::pg_catalog.regclass
                     AND a.attname = v_item AND NOT a.attisdropped
                     AND a.atttypid = 'pg_catalog.text'::pg_catalog.regtype) THEN
      v_problems := pg_catalog.array_append(v_problems, 'inquiries.' || v_item || ' missing or not text');
    ELSIF NOT pg_catalog.has_column_privilege(v_owner_oid, 'public.inquiries'::pg_catalog.regclass, v_item, 'INSERT') THEN
      v_problems := pg_catalog.array_append(v_problems, 'owner cannot insert inquiries.' || v_item);
    END IF;
  END LOOP;

  -- RLS on inquiries: exactly the reviewed state.
  SELECT c.relrowsecurity, c.relforcerowsecurity, c.relowner
  INTO v_rls, v_force, v_table_owner
  FROM pg_catalog.pg_class AS c WHERE c.oid = 'public.inquiries'::pg_catalog.regclass;
  IF NOT v_rls OR v_force THEN
    v_problems := pg_catalog.array_append(v_problems,
      'RLS on inquiries is not in the reviewed state (enabled, not forced)');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy AS p
    WHERE p.polrelid = 'public.inquiries'::pg_catalog.regclass
      AND p.polname = 'Function owner can submit public inquiries'
      AND p.polcmd = 'a'
      AND p.polpermissive
      AND p.polroles = ARRAY[v_owner_oid]::oid[]
      AND p.polqual IS NULL
      AND pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) = 'true'
  ) THEN
    v_problems := pg_catalog.array_append(v_problems,
      'the owner INSERT policy on inquiries differs from the reviewed definition');
  END IF;
  -- The reviewed policy must be the ONLY permissive INSERT/ALL policy that
  -- applies to the owner (directly, through PUBLIC, or through a role the
  -- owner is a member of).
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy AS p
    CROSS JOIN LATERAL pg_catalog.unnest(p.polroles) AS pr(role_oid)
    WHERE p.polrelid = 'public.inquiries'::pg_catalog.regclass
      AND p.polcmd IN ('a', '*')
      AND p.polpermissive
      AND p.polname <> 'Function owner can submit public inquiries'
      AND (pr.role_oid = 0 OR pg_catalog.pg_has_role(v_owner_oid, pr.role_oid, 'MEMBER'))
  ) THEN
    v_problems := pg_catalog.array_append(v_problems,
      'an additional permissive INSERT/ALL policy on inquiries applies to the owner or PUBLIC');
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy AS p
    CROSS JOIN LATERAL pg_catalog.unnest(p.polroles) AS pr(role_oid)
    WHERE p.polrelid = 'public.inquiries'::pg_catalog.regclass
      AND p.polcmd IN ('a', '*')
      AND NOT p.polpermissive
      AND (pr.role_oid = 0 OR pg_catalog.pg_has_role(v_owner_oid, pr.role_oid, 'MEMBER'))
  ) THEN
    v_problems := pg_catalog.array_append(v_problems,
      'a restrictive INSERT policy on inquiries applies to the owner');
  END IF;

  -- Migration role: must own inquiries (GRANT + FK + self-test cleanup),
  -- create in braunwork_private, grant the needed schema privileges,
  -- grant membership in the owner role (ADMIN option), and SET ROLE service_role.
  IF NOT (v_me_super OR pg_catalog.pg_has_role(v_me_oid, v_table_owner, 'USAGE')) THEN
    v_problems := pg_catalog.array_append(v_problems, 'migration role does not own public.inquiries');
  END IF;
  IF NOT pg_catalog.has_schema_privilege(v_me_oid, v_private, 'CREATE') THEN
    v_problems := pg_catalog.array_append(v_problems, 'migration role lacks CREATE on braunwork_private');
  END IF;
  -- (a) Explicit: the migration role must be able to create the four functions in public.
  IF NOT pg_catalog.has_schema_privilege(v_me_oid, 'public'::pg_catalog.regnamespace, 'CREATE') THEN
    v_problems := pg_catalog.array_append(v_problems, 'migration role lacks CREATE on public');
  END IF;
  FOR v_need IN
    SELECT * FROM (VALUES ('braunwork_private', 'USAGE'), ('public', 'CREATE'))
      AS t(schema_name, privilege_type)
  LOOP
    IF NOT (
      v_me_super
      OR EXISTS (SELECT 1 FROM pg_catalog.pg_namespace AS n
                 WHERE n.nspname = v_need.schema_name
                   AND pg_catalog.pg_has_role(v_me_oid, n.nspowner, 'USAGE'))
      OR EXISTS (SELECT 1 FROM pg_catalog.pg_namespace AS n
                 CROSS JOIN LATERAL pg_catalog.aclexplode(
                   COALESCE(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) AS a
                 WHERE n.nspname = v_need.schema_name
                   AND a.privilege_type = v_need.privilege_type
                   AND a.is_grantable AND a.grantee <> 0
                   AND pg_catalog.pg_has_role(v_me_oid, a.grantee, 'USAGE'))
    ) THEN
      v_problems := pg_catalog.array_append(v_problems,
        'migration role cannot grant ' || v_need.privilege_type || ' on schema ' || v_need.schema_name);
    END IF;
  END LOOP;
  IF NOT (v_me_super
          OR pg_catalog.pg_has_role(v_me_oid, v_owner_oid, 'SET')
          OR EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
                     WHERE m.roleid = v_owner_oid AND m.member = v_me_oid AND m.admin_option)) THEN
    v_problems := pg_catalog.array_append(v_problems,
      'migration role can neither SET ROLE to nor grant membership in braunwork_function_owner');
  END IF;
  -- Section 7 grants a temporary membership as the migration role and later
  -- revokes it GRANTED BY the migration role. A pre-existing row with that same
  -- grantor would be modified and then removed, so it must not exist.
  IF current_user <> session_user THEN
    v_problems := pg_catalog.array_append(v_problems,
      'run as the session user, not under SET ROLE');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = v_owner_oid AND m.member = v_me_oid AND m.grantor = v_me_oid) THEN
    v_problems := pg_catalog.array_append(v_problems,
      'a membership in braunwork_function_owner granted by the migration role already exists; inspect it first');
  END IF;
  -- (b) Superusers: a superuser's membership grant is recorded under the bootstrap
  -- superuser, so section 7's GRANTED BY revoke would not remove it. Refuse up front.
  IF v_me_super THEN
    v_problems := pg_catalog.array_append(v_problems,
      'run as the non-superuser postgres role; a superuser grant cannot be cleanly revoked by section 7');
  END IF;
  -- R2 (startup). Nobody may inherit the function owner's access to the private
  -- tables: no other role may be a member, and the migration role's own
  -- membership must be ADMIN only (no INHERIT, no SET), as verified on live.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = v_owner_oid AND m.member <> v_me_oid) THEN
    v_problems := pg_catalog.array_append(v_problems,
      'another role is a member of braunwork_function_owner; it would inherit access to the private tables');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = v_owner_oid AND m.member = v_me_oid
               AND (NOT m.admin_option OR m.inherit_option OR m.set_option)) THEN
    v_problems := pg_catalog.array_append(v_problems,
      'the migration role''s membership in braunwork_function_owner has INHERIT or SET; expected ADMIN only');
  END IF;
  IF NOT pg_catalog.pg_has_role(v_me_oid, 'service_role', 'SET') THEN
    v_problems := pg_catalog.array_append(v_problems,
      'migration role cannot SET ROLE service_role (needed for the self-test)');
  END IF;

  -- Owner must not yet touch braunwork_private (reviewed state; rollback relies on it).
  IF pg_catalog.has_schema_privilege(v_owner_oid, v_private, 'USAGE') THEN
    v_problems := pg_catalog.array_append(v_problems,
      'owner already has USAGE on braunwork_private; live state differs from the reviewed export');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p
             WHERE p.pronamespace = v_private
               AND pg_catalog.has_function_privilege(v_owner_oid, p.oid, 'EXECUTE')) THEN
    v_problems := pg_catalog.array_append(v_problems,
      'owner can execute functions in braunwork_private; granting USAGE would expose them');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c
             WHERE c.relnamespace = v_private
               AND c.relkind IN ('r','p','v','m','f')
               AND pg_catalog.has_table_privilege(v_owner_oid, c.oid,
                     'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')) THEN
    v_problems := pg_catalog.array_append(v_problems, 'owner already has privileges on tables in braunwork_private');
  END IF;
  -- (c) Sequences in braunwork_private must not already be usable by the owner.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c
             WHERE c.relnamespace = v_private
               AND c.relkind = 'S'
               AND CASE WHEN c.relkind = 'S'
                        THEN pg_catalog.has_sequence_privilege(v_owner_oid, c.oid, 'USAGE, SELECT, UPDATE')
                        ELSE false
                   END) THEN
    v_problems := pg_catalog.array_append(v_problems,
      'owner already has privileges on sequences in braunwork_private');
  END IF;

  -- Private schema must be unreachable through the Data API.
  FOREACH v_item IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
    IF pg_catalog.has_schema_privilege(v_item, v_private, 'USAGE') THEN
      v_problems := pg_catalog.array_append(v_problems, v_item || ' has USAGE on braunwork_private');
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_namespace AS n
             CROSS JOIN LATERAL pg_catalog.aclexplode(n.nspacl) AS a
             WHERE n.oid = v_private AND a.grantee = 0) THEN
    v_problems := pg_catalog.array_append(v_problems, 'PUBLIC has privileges on braunwork_private');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles AS r
             CROSS JOIN LATERAL pg_catalog.unnest(r.rolconfig) AS cfg(setting)
             WHERE cfg.setting ~* '^pgrst\.(db_schemas|db_extra_search_path)=.*braunwork_private') THEN
    v_problems := pg_catalog.array_append(v_problems, 'braunwork_private is listed in a PostgREST schema setting');
  END IF;

  IF pg_catalog.current_setting('default_transaction_isolation') <> 'read committed' THEN
    RAISE NOTICE 'Non-default isolation: duplicates are still prevented; concurrent retries may get a retryable error.';
  END IF;

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'Migration prerequisites not met; no changes were made: %',
      pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

-- =====================================================================
-- 1. Permanent: let the owner insert a function-generated inquiry id.
-- =====================================================================
GRANT INSERT (id) ON TABLE public.inquiries TO braunwork_function_owner;

-- =====================================================================
-- 2. Tables (owned by the migration role, i.e. postgres)
-- =====================================================================
CREATE TABLE braunwork_private.public_inquiry_submissions (
  submission_id uuid PRIMARY KEY,
  payload_hash  text NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  inquiry_id    uuid UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT public_inquiry_submissions_inquiry_fk
    FOREIGN KEY (inquiry_id) REFERENCES public.inquiries (id)
    ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX public_inquiry_submissions_created_idx
  ON braunwork_private.public_inquiry_submissions (created_at);

CREATE TABLE braunwork_private.inquiry_confirmation_emails (
  submission_id      uuid PRIMARY KEY
    REFERENCES braunwork_private.public_inquiry_submissions (submission_id),
  inquiry_id         uuid,
  recipient_name     text,
  recipient_email    text,
  status             text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','sending','uncertain','failed',
                      'sent','cancelled','expired','rejected','unconfirmed')),
  claim_action       text CHECK (claim_action IN ('send','reconcile')),
  lease_token        uuid,
  lease_expires_at   timestamptz,
  send_attempts      integer NOT NULL DEFAULT 0 CHECK (send_attempts >= 0),
  sent_checks        integer NOT NULL DEFAULT 0 CHECK (sent_checks >= 0),
  retry_count        integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  uncertain_since    timestamptz,
  next_attempt_at    timestamptz NOT NULL DEFAULT pg_catalog.now(),
  rfc_message_id     text UNIQUE CHECK (
    pg_catalog.char_length(rfc_message_id) <= 300
    AND rfc_message_id ~ '^<[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+>$'),
  gmail_message_id   text UNIQUE CHECK (gmail_message_id ~ '^[A-Za-z0-9_-]{1,255}$'),
  gmail_thread_id    text CHECK (gmail_thread_id ~ '^[A-Za-z0-9_-]{1,255}$'),
  sent_at            timestamptz,
  last_error_code    text CHECK (last_error_code ~ '^[A-Za-z0-9_-]{1,40}$'),
  created_at         timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at         timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT inquiry_confirmation_emails_inquiry_fk
    FOREIGN KEY (inquiry_id) REFERENCES public.inquiries (id)
    ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT inquiry_confirmation_recipient_state CHECK (
    (status IN ('sent','cancelled','expired','rejected','unconfirmed')
       AND recipient_name IS NULL AND recipient_email IS NULL)
    OR
    (status NOT IN ('sent','cancelled','expired','rejected','unconfirmed')
       AND recipient_name IS NOT NULL AND recipient_name <> ''
       AND recipient_email IS NOT NULL AND recipient_email <> '')),
  CONSTRAINT inquiry_confirmation_lease_state CHECK (
    (status = 'sending'
       AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL AND claim_action IS NOT NULL)
    OR
    (status <> 'sending'
       AND lease_token IS NULL AND lease_expires_at IS NULL AND claim_action IS NULL)),
  CONSTRAINT inquiry_confirmation_sent_state CHECK (
    (status = 'sent'
       AND gmail_message_id IS NOT NULL AND gmail_thread_id IS NOT NULL AND sent_at IS NOT NULL)
    OR
    (status <> 'sent'
       AND gmail_message_id IS NULL AND gmail_thread_id IS NULL AND sent_at IS NULL)),
  CONSTRAINT inquiry_confirmation_uncertain_state CHECK (
    status NOT IN ('uncertain','unconfirmed') OR uncertain_since IS NOT NULL),
  CONSTRAINT inquiry_confirmation_message_id_state CHECK (
    status NOT IN ('sending','uncertain','sent','unconfirmed') OR rfc_message_id IS NOT NULL)
);

CREATE INDEX inquiry_confirmation_emails_due_idx
  ON braunwork_private.inquiry_confirmation_emails (next_attempt_at)
  WHERE status IN ('pending','failed','uncertain','sending');
CREATE INDEX inquiry_confirmation_emails_inquiry_idx
  ON braunwork_private.inquiry_confirmation_emails (inquiry_id);
CREATE INDEX inquiry_confirmation_emails_created_idx
  ON braunwork_private.inquiry_confirmation_emails (created_at);

COMMENT ON TABLE braunwork_private.public_inquiry_submissions IS
  'Idempotency record for public inquiry submissions: one row per website submission ID. '
  'payload_hash is an unsalted SHA-256 of the trimmed inquiry fields; no contact data is stored here in clear. '
  'Rows are deleted by purge_public_inquiry_submissions(90) once older than 90 days and their confirmation job has been purged. '
  'Intended application access: braunwork_function_owner through SECURITY DEFINER functions. '
  'Database administrators and privileged database roles may also have access.';

COMMENT ON TABLE braunwork_private.inquiry_confirmation_emails IS
  'Durable queue for customer inquiry confirmation emails. '
  'CONTAINS CUSTOMER CONTACT DATA (recipient_name, recipient_email) while a job is unfinished; '
  'both are cleared when the job ends (sent, cancelled, expired, rejected or unconfirmed). '
  'An uncertain send is never resent; unconfirmed means the Sent-folder reference search could not verify it '
  '(after at least 3 checks spanning at least 1 hour) and it is left for staff review. '
  'Unsent jobs expire after 30 days; finished jobs are deleted after 90 days by purge_public_inquiry_submissions(90). '
  'Never log or expose the recipient fields. '
  'Intended application access: braunwork_function_owner through SECURITY DEFINER functions. '
  'Database administrators and privileged database roles may also have access.';

-- =====================================================================
-- 3. Table privileges and RLS: application access for the function owner only
-- =====================================================================
REVOKE ALL PRIVILEGES ON TABLE
  braunwork_private.public_inquiry_submissions,
  braunwork_private.inquiry_confirmation_emails
FROM PUBLIC, anon, authenticated, service_role, authenticator;

GRANT USAGE ON SCHEMA braunwork_private TO braunwork_function_owner;
GRANT SELECT, INSERT, DELETE
  ON TABLE braunwork_private.public_inquiry_submissions TO braunwork_function_owner;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE braunwork_private.inquiry_confirmation_emails TO braunwork_function_owner;

ALTER TABLE braunwork_private.public_inquiry_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.inquiry_confirmation_emails ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owner reads reservations" ON braunwork_private.public_inquiry_submissions
  FOR SELECT TO braunwork_function_owner USING (true);
CREATE POLICY "Owner creates reservations" ON braunwork_private.public_inquiry_submissions
  FOR INSERT TO braunwork_function_owner WITH CHECK (true);
CREATE POLICY "Owner purges reservations" ON braunwork_private.public_inquiry_submissions
  FOR DELETE TO braunwork_function_owner USING (true);

CREATE POLICY "Owner reads confirmation jobs" ON braunwork_private.inquiry_confirmation_emails
  FOR SELECT TO braunwork_function_owner USING (true);
CREATE POLICY "Owner queues confirmation jobs" ON braunwork_private.inquiry_confirmation_emails
  FOR INSERT TO braunwork_function_owner WITH CHECK (status = 'pending');
CREATE POLICY "Owner updates confirmation jobs" ON braunwork_private.inquiry_confirmation_emails
  FOR UPDATE TO braunwork_function_owner USING (true) WITH CHECK (true);
CREATE POLICY "Owner purges finished confirmation jobs" ON braunwork_private.inquiry_confirmation_emails
  FOR DELETE TO braunwork_function_owner
  USING (status IN ('sent','cancelled','expired','rejected','unconfirmed'));

-- =====================================================================
-- 4. Submission function (same trimming/validation as submit_public_inquiry)
-- =====================================================================
CREATE FUNCTION public.submit_public_inquiry_idempotent(
  p_submission_id uuid,
  p_name     text,
  p_email    text,
  p_phone    text,
  p_category text,
  p_subject  text,
  p_message  text
)
RETURNS TABLE (submitted_inquiry_id uuid, submission_result text)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
SET lock_timeout = '5s'
AS $function$
DECLARE
  v_name     text := pg_catalog.btrim(p_name);
  v_email    text := pg_catalog.btrim(p_email);
  v_phone    text := NULLIF(pg_catalog.btrim(p_phone), '');
  v_category text := pg_catalog.btrim(p_category);
  v_subject  text := pg_catalog.btrim(p_subject);
  v_message  text := pg_catalog.btrim(p_message);
  v_inquiry_id    uuid := pg_catalog.gen_random_uuid();
  v_payload_hash  text;
  v_inserted      integer;
  v_existing_hash text;
  v_existing_id   uuid;
BEGIN
  IF p_submission_id IS NULL THEN
    RAISE EXCEPTION 'A submission identifier is required.' USING ERRCODE = '22023';
  END IF;
  -- Same checks, order and error code as the live submit_public_inquiry.
  IF p_name IS NULL OR v_name = '' THEN
    RAISE EXCEPTION 'Name is required' USING ERRCODE = '22023';
  END IF;
  IF p_email IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Email is required' USING ERRCODE = '22023';
  END IF;
  IF p_category IS NULL OR v_category = '' THEN
    RAISE EXCEPTION 'Category is required' USING ERRCODE = '22023';
  END IF;
  IF p_subject IS NULL OR v_subject = '' THEN
    RAISE EXCEPTION 'Subject is required' USING ERRCODE = '22023';
  END IF;
  IF p_message IS NULL OR v_message = '' THEN
    RAISE EXCEPTION 'Message is required' USING ERRCODE = '22023';
  END IF;

  v_payload_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.to_jsonb(ARRAY['v1', v_name, v_email, v_phone,
                                v_category, v_subject, v_message]::text[])::text,
      'UTF8')),
    'hex');

  INSERT INTO braunwork_private.public_inquiry_submissions
    (submission_id, payload_hash, inquiry_id)
  VALUES (p_submission_id, v_payload_hash, v_inquiry_id)
  ON CONFLICT (submission_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted = 1 THEN
    INSERT INTO public.inquiries (id, name, email, phone, category, subject, message)
    VALUES (v_inquiry_id, v_name, v_email, v_phone, v_category, v_subject, v_message);

    INSERT INTO braunwork_private.inquiry_confirmation_emails
      (submission_id, inquiry_id, recipient_name, recipient_email, status)
    VALUES (p_submission_id, v_inquiry_id, v_name, v_email, 'pending');

    submitted_inquiry_id := v_inquiry_id;
    submission_result := 'created';
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT s.payload_hash, s.inquiry_id
  INTO v_existing_hash, v_existing_id
  FROM braunwork_private.public_inquiry_submissions AS s
  WHERE s.submission_id = p_submission_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission state is temporarily unavailable.' USING ERRCODE = '40001';
  END IF;
  IF v_existing_hash IS DISTINCT FROM v_payload_hash THEN
    RAISE EXCEPTION 'This submission identifier was already used for different content.'
      USING ERRCODE = 'BW409';
  END IF;

  submitted_inquiry_id := v_existing_id;
  submission_result := CASE WHEN v_existing_id IS NULL THEN 'inquiry_deleted' ELSE 'duplicate' END;
  RETURN NEXT;
END;
$function$;

COMMENT ON FUNCTION public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text) IS
  'Idempotent public inquiry submission; called only by the backend (service_role). '
  'Returns one row: (inquiry id, created | duplicate | inquiry_deleted). '
  'Errors: 22023 invalid input, BW409 submission ID reused with different content, 40001 retryable. '
  'Same trimming and validation as submit_public_inquiry.';

-- =====================================================================
-- 5. Confirmation queue functions
-- =====================================================================
CREATE FUNCTION public.claim_inquiry_confirmations(
  p_limit integer,
  p_lease_seconds integer,
  p_message_id_domain text
)
RETURNS TABLE (
  job_submission_id   uuid,
  job_lease_token     uuid,
  job_action          text,
  job_rfc_message_id  text,
  job_recipient_name  text,
  job_recipient_email text
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20
     OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 900
     OR p_message_id_domain IS NULL
     OR pg_catalog.char_length(p_message_id_domain) NOT BETWEEN 3 AND 253
     OR pg_catalog.lower(p_message_id_domain)
        !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' THEN
    RAISE EXCEPTION 'Invalid confirmation claim request.' USING ERRCODE = '22023';
  END IF;

  -- Inquiry deleted: cancel and clear the recipient (skips rows another session holds).
  UPDATE braunwork_private.inquiry_confirmation_emails AS j
  SET status = 'cancelled',
      recipient_name = NULL, recipient_email = NULL,
      claim_action = NULL, lease_token = NULL, lease_expires_at = NULL,
      last_error_code = 'INQUIRY_DELETED',
      updated_at = pg_catalog.now()
  WHERE j.submission_id IN (
    SELECT x.submission_id
    FROM braunwork_private.inquiry_confirmation_emails AS x
    WHERE x.inquiry_id IS NULL
      AND (x.status IN ('pending','failed','uncertain')
           OR (x.status = 'sending' AND x.lease_expires_at < pg_catalog.now()))
    FOR UPDATE SKIP LOCKED);

  -- Unsent after 30 days: expire and clear the recipient (skips rows another session holds).
  -- UNCONFIRMED whenever an earlier send may have been delivered.
  UPDATE braunwork_private.inquiry_confirmation_emails AS j
  SET status = 'expired',
      recipient_name = NULL, recipient_email = NULL,
      claim_action = NULL, lease_token = NULL, lease_expires_at = NULL,
      last_error_code = CASE WHEN j.status IN ('uncertain','sending') OR j.uncertain_since IS NOT NULL
                             THEN 'UNCONFIRMED' ELSE 'NOT_SENT' END,
      updated_at = pg_catalog.now()
  WHERE j.submission_id IN (
    SELECT x.submission_id
    FROM braunwork_private.inquiry_confirmation_emails AS x
    WHERE x.created_at < pg_catalog.now() - interval '30 days'
      AND (x.status IN ('pending','failed','uncertain')
           OR (x.status = 'sending' AND x.lease_expires_at < pg_catalog.now()))
    FOR UPDATE SKIP LOCKED);

  RETURN QUERY
  WITH candidates AS (
    -- Excludes jobs whose inquiry is already deleted, or that are already past the
    -- 30-day expiry, at the moment candidates are selected (for example rows the
    -- clean-up steps above skipped). It does not cover an inquiry deletion that
    -- starts after a job has been claimed; such a job is still processed once.
    SELECT j.submission_id
    FROM braunwork_private.inquiry_confirmation_emails AS j
    WHERE ((j.status IN ('pending','failed','uncertain')
            AND j.next_attempt_at <= pg_catalog.now())
           OR (j.status = 'sending' AND j.lease_expires_at < pg_catalog.now()))
      AND j.inquiry_id IS NOT NULL
      AND j.created_at >= pg_catalog.now() - interval '30 days'
    ORDER BY j.next_attempt_at
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  ),
  claimed AS (
    UPDATE braunwork_private.inquiry_confirmation_emails AS j
    SET claim_action = CASE WHEN j.status IN ('pending','failed')
                            THEN 'send' ELSE 'reconcile' END,
        -- An expired 'sending' lease may have sent: treat as uncertain.
        uncertain_since = CASE WHEN j.status = 'sending'
                               THEN COALESCE(j.uncertain_since, j.lease_expires_at)
                               ELSE j.uncertain_since END,
        status = 'sending',
        lease_token = pg_catalog.gen_random_uuid(),
        lease_expires_at = pg_catalog.now() + pg_catalog.make_interval(secs => p_lease_seconds),
        rfc_message_id = COALESCE(
          j.rfc_message_id,
          '<' || j.submission_id::text || '@' || pg_catalog.lower(p_message_id_domain) || '>'),
        updated_at = pg_catalog.now()
    FROM candidates AS c
    WHERE j.submission_id = c.submission_id
    RETURNING j.submission_id, j.lease_token, j.claim_action,
              j.rfc_message_id, j.recipient_name, j.recipient_email
  )
  SELECT c.submission_id, c.lease_token, c.claim_action,
         c.rfc_message_id, c.recipient_name, c.recipient_email
  FROM claimed AS c;
END;
$function$;

COMMENT ON FUNCTION public.claim_inquiry_confirmations(integer, integer, text) IS
  'Claims due confirmation-email jobs for the background worker; called only by the backend (service_role). '
  'First cancels unfinished jobs whose inquiry was deleted and expires unfinished jobs older than 30 days; '
  'rows locked by another session are skipped and handled on a later call. '
  'Then leases up to p_limit (1-20) due jobs with FOR UPDATE SKIP LOCKED for p_lease_seconds (30-900). '
  'Returns per job: submission id, new lease token, action (send, or reconcile = check the Sent folder only), '
  'RFC Message-ID and recipient name and email. p_message_id_domain must be a multi-label hostname; '
  'a job''s existing Message-ID is never changed. Returned recipient fields are customer contact data and must not be logged. '
  'Raises 22023 for invalid input.';

CREATE FUNCTION public.complete_inquiry_confirmation(
  p_submission_id    uuid,
  p_lease_token      uuid,
  p_outcome          text,
  p_gmail_message_id text DEFAULT NULL,
  p_gmail_thread_id  text DEFAULT NULL,
  p_error_code       text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_job     braunwork_private.inquiry_confirmation_emails%ROWTYPE;
  v_sends   integer;
  v_checks  integer;
  v_retries integer;
  v_unconfirmed boolean := false;
  v_status  text;
  v_delay   interval;
BEGIN
  -- Outcomes: sent | failed | uncertain (after a send)
  --           not_found (Sent folder checked, message absent; after a reconcile)
  --           retry_later (nothing sent / could not check)
  IF p_submission_id IS NULL OR p_lease_token IS NULL
     OR p_outcome IS NULL
     OR p_outcome NOT IN ('sent','failed','uncertain','retry_later','not_found')
     OR (p_outcome = 'sent' AND (
           p_gmail_message_id IS NULL OR p_gmail_message_id !~ '^[A-Za-z0-9_-]{1,255}$'
        OR p_gmail_thread_id  IS NULL OR p_gmail_thread_id  !~ '^[A-Za-z0-9_-]{1,255}$'))
     OR (p_outcome <> 'sent' AND (p_gmail_message_id IS NOT NULL OR p_gmail_thread_id IS NOT NULL))
     OR (p_error_code IS NOT NULL AND p_error_code !~ '^[A-Za-z0-9_-]{1,40}$') THEN
    RAISE EXCEPTION 'Invalid confirmation outcome.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job
  FROM braunwork_private.inquiry_confirmation_emails AS j
  WHERE j.submission_id = p_submission_id
    AND j.status = 'sending'
    AND j.lease_token = p_lease_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;   -- lease lost or already completed; caller logs a code only
  END IF;
  IF p_outcome IN ('failed','uncertain') AND v_job.claim_action <> 'send' THEN
    RAISE EXCEPTION 'Only a send attempt can fail or be uncertain.' USING ERRCODE = '22023';
  END IF;
  IF p_outcome = 'not_found' AND v_job.claim_action <> 'reconcile' THEN
    RAISE EXCEPTION 'Only a Sent-folder check can report not_found.' USING ERRCODE = '22023';
  END IF;

  v_sends := v_job.send_attempts
    + CASE WHEN v_job.claim_action = 'send' AND p_outcome IN ('sent','failed','uncertain')
           THEN 1 ELSE 0 END;
  v_checks := CASE WHEN p_outcome = 'not_found' THEN v_job.sent_checks + 1
                   WHEN p_outcome = 'uncertain' THEN 0
                   ELSE v_job.sent_checks END;
  v_retries := CASE WHEN p_outcome IN ('retry_later','not_found')
                    THEN v_job.retry_count + 1 ELSE 0 END;

  -- Never resend automatically. After at least 3 real Sent-folder checks spanning
  -- at least 1 hour without a verified match, the job ends as unconfirmed.
  v_unconfirmed := p_outcome = 'not_found'
                   AND v_checks >= 3
                   AND v_job.uncertain_since IS NOT NULL
                   AND v_job.uncertain_since <= pg_catalog.now() - interval '1 hour';

  v_status := CASE
    WHEN p_outcome = 'sent'                    THEN 'sent'
    WHEN p_outcome = 'uncertain'               THEN 'uncertain'
    WHEN p_outcome = 'failed' AND v_sends >= 5 THEN 'rejected'
    WHEN p_outcome = 'failed'                  THEN 'failed'
    WHEN v_unconfirmed                         THEN 'unconfirmed'
    WHEN v_job.claim_action = 'send'           THEN 'pending'    -- retry_later on a send
    ELSE 'uncertain'                                             -- retry_later / not_found on a check
  END;

  v_delay := LEAST(
    interval '1 hour',
    interval '1 minute' * pg_catalog.power(
      2::double precision,
      LEAST(CASE WHEN p_outcome = 'failed' THEN v_sends
                 ELSE v_retries END, 6)::double precision));

  UPDATE braunwork_private.inquiry_confirmation_emails AS j
  SET status = v_status,
      recipient_name  = CASE WHEN v_status IN ('sent','rejected','unconfirmed')
                             THEN NULL ELSE j.recipient_name END,
      recipient_email = CASE WHEN v_status IN ('sent','rejected','unconfirmed')
                             THEN NULL ELSE j.recipient_email END,
      send_attempts = v_sends,
      sent_checks = v_checks,
      retry_count = v_retries,
      uncertain_since = CASE WHEN p_outcome = 'uncertain'
                             THEN COALESCE(j.uncertain_since, pg_catalog.now())
                             ELSE j.uncertain_since END,
      next_attempt_at = pg_catalog.now() + v_delay,
      gmail_message_id = p_gmail_message_id,
      gmail_thread_id  = p_gmail_thread_id,
      sent_at = CASE WHEN v_status = 'sent' THEN pg_catalog.now() END,
      last_error_code = CASE WHEN v_unconfirmed THEN 'NOT_FOUND_IN_SENT' ELSE p_error_code END,
      claim_action = NULL, lease_token = NULL, lease_expires_at = NULL,
      updated_at = pg_catalog.now()
  WHERE j.submission_id = p_submission_id;

  RETURN true;
END;
$function$;

COMMENT ON FUNCTION public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text) IS
  'Records the outcome of a claimed confirmation-email job; called only by the backend (service_role). '
  'Requires the job''s current lease token; returns false and changes nothing if the lease was lost '
  'or the job is no longer being processed, and true when the outcome was recorded. '
  'Outcomes: sent (requires Gmail message and thread IDs), failed or uncertain (after a send only), '
  'not_found (after a Sent-folder check only), retry_later (nothing was sent, or the check could not run). '
  'An uncertain send is only checked in the Sent folder and is never resent; after at least 3 not_found checks '
  'and at least 1 hour since the send became uncertain, the job ends as unconfirmed (NOT_FOUND_IN_SENT) for staff review. '
  'Retries are only scheduled when nothing was sent (retry_later) or the send definitely failed; '
  'five failed sends end the job as rejected. '
  'Retry delays double from 1 minute up to 1 hour. Ending as sent, rejected or unconfirmed clears the recipient fields. '
  'Raises 22023 for invalid input.';

CREATE FUNCTION public.purge_public_inquiry_submissions(p_retention_days integer)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_cutoff  timestamptz;
  v_deleted integer;
BEGIN
  IF p_retention_days IS NULL OR p_retention_days NOT BETWEEN 30 AND 3650 THEN
    RAISE EXCEPTION 'Retention must be between 30 and 3650 days.' USING ERRCODE = '22023';
  END IF;
  v_cutoff := pg_catalog.now() - pg_catalog.make_interval(days => p_retention_days);

  DELETE FROM braunwork_private.inquiry_confirmation_emails AS j
  WHERE j.created_at < v_cutoff
    AND j.status IN ('sent','cancelled','expired','rejected','unconfirmed');

  DELETE FROM braunwork_private.public_inquiry_submissions AS s
  WHERE s.created_at < v_cutoff
    AND NOT EXISTS (SELECT 1 FROM braunwork_private.inquiry_confirmation_emails AS j
                    WHERE j.submission_id = s.submission_id);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$function$;

COMMENT ON FUNCTION public.purge_public_inquiry_submissions(integer) IS
  'Retention purge; called only by the backend (service_role), intended daily with p_retention_days = 90. '
  'Deletes finished confirmation-email jobs (sent, cancelled, expired, rejected, unconfirmed) older than p_retention_days, '
  'then submission reservations older than p_retention_days that no longer have a job. '
  'Unfinished jobs and their reservations are never deleted. Returns the number of reservations deleted. '
  'p_retention_days must be between 30 and 3650; raises 22023 otherwise. Inquiries themselves are not affected.';

CREATE FUNCTION public.get_inquiry_confirmation_status(p_inquiry_id uuid)
RETURNS TABLE (
  confirmation_submission_id uuid,
  confirmation_status        text,
  confirmation_error_code    text,
  confirmation_send_attempts integer,
  confirmation_sent_checks   integer,
  confirmation_sent_at       timestamptz,
  confirmation_updated_at    timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF p_inquiry_id IS NULL THEN
    RAISE EXCEPTION 'An inquiry identifier is required.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT j.submission_id, j.status, j.last_error_code, j.send_attempts,
         j.sent_checks, j.sent_at, j.updated_at
  FROM braunwork_private.inquiry_confirmation_emails AS j
  WHERE j.inquiry_id = p_inquiry_id;
END;
$function$;

COMMENT ON FUNCTION public.get_inquiry_confirmation_status(uuid) IS
  'Confirmation-email status for one inquiry, for staff review; called only by the backend (service_role) '
  'after it has verified the staff member can view the inquiry. Never returns recipient data. '
  'Raises 22023 for a NULL inquiry ID.';

-- =====================================================================
-- 6. Function privileges: set while postgres still owns the functions
--    (after the ownership transfer, postgres could no longer revoke).
-- =====================================================================
REVOKE ALL ON FUNCTION
  public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text),
  public.claim_inquiry_confirmations(integer, integer, text),
  public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text),
  public.purge_public_inquiry_submissions(integer),
  public.get_inquiry_confirmation_status(uuid)
FROM PUBLIC, anon, authenticated, service_role, authenticator;

GRANT EXECUTE ON FUNCTION
  public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text),
  public.claim_inquiry_confirmations(integer, integer, text),
  public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text),
  public.purge_public_inquiry_submissions(integer),
  public.get_inquiry_confirmation_status(uuid)
TO service_role;

-- =====================================================================
-- 7. Ownership transfer with TEMPORARY access (removed below, same transaction)
-- =====================================================================
DO $temp_access$
DECLARE
  v_owner  oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me     oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_before text;
BEGIN
  -- Snapshot every existing membership row (grantor + all options).
  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
  INTO v_before
  FROM pg_catalog.pg_auth_members AS m
  WHERE m.roleid = v_owner AND m.member = v_me;
  PERFORM pg_catalog.set_config('braunwork.owner_membership_before', v_before, true);

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = v_owner AND m.member = v_me AND m.grantor = v_me) THEN
    RAISE EXCEPTION 'A membership granted by % already exists; not modifying it.', current_user;
  END IF;

  IF pg_catalog.pg_has_role(current_user, 'braunwork_function_owner', 'SET') THEN
    PERFORM pg_catalog.set_config('braunwork.revoke_temp_membership', 'off', true);
  ELSE
    -- Creates a NEW row with grantor = current_user; the supabase_admin row is untouched.
    EXECUTE pg_catalog.format(
      'GRANT braunwork_function_owner TO %I WITH INHERIT FALSE, SET TRUE', current_user);
    PERFORM pg_catalog.set_config('braunwork.revoke_temp_membership', 'on', true);
  END IF;

  IF pg_catalog.has_schema_privilege('braunwork_function_owner', 'public', 'CREATE') THEN
    PERFORM pg_catalog.set_config('braunwork.revoke_owner_create', 'off', true);
  ELSE
    EXECUTE 'GRANT CREATE ON SCHEMA public TO braunwork_function_owner';
    PERFORM pg_catalog.set_config('braunwork.revoke_owner_create', 'on', true);
  END IF;
END
$temp_access$;

ALTER FUNCTION public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text)
  OWNER TO braunwork_function_owner;
ALTER FUNCTION public.claim_inquiry_confirmations(integer, integer, text)
  OWNER TO braunwork_function_owner;
ALTER FUNCTION public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text)
  OWNER TO braunwork_function_owner;
ALTER FUNCTION public.purge_public_inquiry_submissions(integer)
  OWNER TO braunwork_function_owner;
ALTER FUNCTION public.get_inquiry_confirmation_status(uuid)
  OWNER TO braunwork_function_owner;

DO $temp_access_end$
DECLARE
  v_owner oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me    oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_after text;
BEGIN
  IF pg_catalog.current_setting('braunwork.revoke_owner_create') = 'on' THEN
    EXECUTE 'REVOKE CREATE ON SCHEMA public FROM braunwork_function_owner';
  END IF;
  IF pg_catalog.current_setting('braunwork.revoke_temp_membership') = 'on' THEN
    EXECUTE pg_catalog.format(
      'REVOKE braunwork_function_owner FROM %I GRANTED BY %I', current_user, current_user);
  END IF;

  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
  INTO v_after
  FROM pg_catalog.pg_auth_members AS m
  WHERE m.roleid = v_owner AND m.member = v_me;

  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.owner_membership_before') THEN
    RAISE EXCEPTION 'Membership of % in braunwork_function_owner changed (before [%], after [%]); aborting.',
      current_user, pg_catalog.current_setting('braunwork.owner_membership_before'), v_after;
  END IF;
END
$temp_access_end$;

-- =====================================================================
-- 8. SELF-TEST. Calls run AS service_role (the backend's real path);
--    checks run as postgres. All writes are rolled back; any failure aborts.
-- =====================================================================
DO $selftest$
DECLARE
  v_case      record;
  v_marker    text;
  v_old_stage text; v_old_kind text; v_old_state text; v_old_msg text;
  v_new_stage text; v_new_kind text; v_new_state text; v_new_msg text;
  v_plain_ok  boolean := false;
  o_name text; o_email text; o_phone text; o_category text; o_subject text; o_message text;
  n_name text; n_email text; n_phone text; n_category text; n_subject text; n_message text;
  v_sid uuid;
  v_id1 uuid; v_res1 text;
  v_id2 uuid; v_res2 text;
  v_id3 uuid; v_res3 text;
  v_count integer;
  v_ok boolean;
  c_sid uuid; c_token uuid; c_action text; c_rfc text; c_name text; c_email text;
  s_sid uuid; s_status text; s_count integer;
BEGIN
  -- 8a. Existing vs new function on identical inputs.
  FOR v_case IN
    SELECT * FROM (VALUES
      ('plain', 'accepted', 'Migration Self Test', 'self-test@example.test', '09170000000',
        'General Inquiry', 'Self test subject', '{M} Self test message.'),
      ('padded with spaces', 'accepted', '  Migration Self Test  ', '  self-test@example.test  ',
        '  09170000000  ', '  General Inquiry  ', '  Self test subject  ', '  {M} Self test message.  '),
      ('empty phone', 'accepted', 'Migration Self Test', 'self-test@example.test', '',
        'General Inquiry', 'Self test subject', '{M} Self test message.'),
      ('blank phone', 'accepted', 'Migration Self Test', 'self-test@example.test', '   ',
        'General Inquiry', 'Self test subject', '{M} Self test message.'),
      ('missing phone', 'accepted', 'Migration Self Test', 'self-test@example.test', NULL,
        'General Inquiry', 'Self test subject', '{M} Self test message.'),
      ('long values', 'accepted', pg_catalog.repeat('N', 2000),
        pg_catalog.repeat('a', 64) || '@example.test', pg_catalog.repeat('1', 40),
        pg_catalog.repeat('C', 80), pg_catalog.repeat('S', 200), '{M} ' || pg_catalog.repeat('m', 6000)),
      ('blank name', 'rejected', '   ', 'self-test@example.test', '09170000000',
        'General Inquiry', 'Self test subject', '{M} Self test message.'),
      ('missing name', 'rejected', NULL, 'self-test@example.test', '09170000000',
        'General Inquiry', 'Self test subject', '{M} Self test message.'),
      ('blank email', 'rejected', 'Migration Self Test', '   ', '09170000000',
        'General Inquiry', 'Self test subject', '{M} Self test message.'),
      ('blank category', 'rejected', 'Migration Self Test', 'self-test@example.test', '09170000000',
        '   ', 'Self test subject', '{M} Self test message.'),
      ('blank subject', 'rejected', 'Migration Self Test', 'self-test@example.test', '09170000000',
        'General Inquiry', '   ', '{M} Self test message.'),
      ('blank message', 'rejected', 'Migration Self Test', 'self-test@example.test', '09170000000',
        'General Inquiry', '{M} Self test subject', '   ')
    ) AS t(label, expected, p_name, p_email, p_phone, p_category, p_subject, p_message)
  LOOP
    v_marker := pg_catalog.gen_random_uuid()::text;

    v_old_kind := NULL; v_old_state := NULL; v_old_msg := NULL; v_old_stage := 'call';
    o_name := NULL; o_email := NULL; o_phone := NULL; o_category := NULL; o_subject := NULL; o_message := NULL;
    BEGIN
      SET LOCAL ROLE service_role;
      PERFORM public.submit_public_inquiry(
        p_name => v_case.p_name, p_email => v_case.p_email, p_phone => v_case.p_phone,
        p_category => v_case.p_category,
        p_subject => pg_catalog.replace(v_case.p_subject, '{M}', v_marker),
        p_message => pg_catalog.replace(v_case.p_message, '{M}', v_marker));
      RESET ROLE;
      v_old_stage := 'read-back';
      SELECT i.name, i.email, i.phone, i.category, i.subject, i.message
      INTO STRICT o_name, o_email, o_phone, o_category, o_subject, o_message
      FROM public.inquiries AS i
      WHERE pg_catalog.strpos(i.subject, v_marker) > 0 OR pg_catalog.strpos(i.message, v_marker) > 0;
      v_old_kind := 'accepted';
      RAISE EXCEPTION 'self-test rollback' USING ERRCODE = 'BWRBK';
    EXCEPTION
      WHEN SQLSTATE 'BWRBK' THEN NULL;
      WHEN OTHERS THEN
        v_old_state := SQLSTATE;
        v_old_msg := SQLERRM;
        v_old_kind := CASE WHEN v_old_stage = 'call'
                            AND (pg_catalog.left(SQLSTATE, 2) IN ('22','23') OR SQLSTATE = 'P0001')
                           THEN 'rejected' ELSE 'unexpected' END;
    END;
    RESET ROLE;

    v_new_kind := NULL; v_new_state := NULL; v_new_msg := NULL; v_new_stage := 'call';
    n_name := NULL; n_email := NULL; n_phone := NULL; n_category := NULL; n_subject := NULL; n_message := NULL;
    BEGIN
      SET LOCAL ROLE service_role;
      PERFORM 1 FROM public.submit_public_inquiry_idempotent(
        p_submission_id => pg_catalog.gen_random_uuid(),
        p_name => v_case.p_name, p_email => v_case.p_email, p_phone => v_case.p_phone,
        p_category => v_case.p_category,
        p_subject => pg_catalog.replace(v_case.p_subject, '{M}', v_marker),
        p_message => pg_catalog.replace(v_case.p_message, '{M}', v_marker));
      RESET ROLE;
      v_new_stage := 'read-back';
      SELECT i.name, i.email, i.phone, i.category, i.subject, i.message
      INTO STRICT n_name, n_email, n_phone, n_category, n_subject, n_message
      FROM public.inquiries AS i
      WHERE pg_catalog.strpos(i.subject, v_marker) > 0 OR pg_catalog.strpos(i.message, v_marker) > 0;
      v_new_kind := 'accepted';
      RAISE EXCEPTION 'self-test rollback' USING ERRCODE = 'BWRBK';
    EXCEPTION
      WHEN SQLSTATE 'BWRBK' THEN NULL;
      WHEN OTHERS THEN
        v_new_state := SQLSTATE;
        v_new_msg := SQLERRM;
        v_new_kind := CASE WHEN v_new_stage = 'call'
                            AND (pg_catalog.left(SQLSTATE, 2) IN ('22','23') OR SQLSTATE = 'P0001')
                           THEN 'rejected' ELSE 'unexpected' END;
    END;
    RESET ROLE;

    IF v_old_kind = 'unexpected' THEN
      RAISE EXCEPTION 'Self-test stopped (%): unexpected error % from the existing function during %.',
        v_case.label, v_old_state, v_old_stage;
    END IF;
    IF v_new_kind = 'unexpected' THEN
      RAISE EXCEPTION 'Self-test stopped (%): unexpected error % from the new function during %.',
        v_case.label, v_new_state, v_new_stage;
    END IF;
    IF v_new_kind <> v_case.expected THEN
      RAISE EXCEPTION 'Self-test failed (%): new function %, expected %.', v_case.label, v_new_kind, v_case.expected;
    END IF;
    IF v_old_kind <> v_new_kind
       OR v_old_state IS DISTINCT FROM v_new_state
       OR v_old_msg   IS DISTINCT FROM v_new_msg THEN
      RAISE EXCEPTION 'Self-test failed (%): existing % (% "%"), new % (% "%").',
        v_case.label, v_old_kind, v_old_state, v_old_msg, v_new_kind, v_new_state, v_new_msg;
    END IF;
    IF v_old_kind = 'accepted' AND
       (o_name, o_email, o_phone, o_category, o_subject, o_message) IS DISTINCT FROM
       (n_name, n_email, n_phone, n_category, n_subject, n_message) THEN
      RAISE EXCEPTION 'Self-test failed (%): stored values differ.', v_case.label;
    END IF;
    IF v_case.label = 'plain' THEN v_plain_ok := (v_old_kind = 'accepted'); END IF;
  END LOOP;
  IF NOT v_plain_ok THEN
    RAISE EXCEPTION 'Self-test failed: a normal submission was not accepted.';
  END IF;

  -- 8b. Idempotency, conflicts, deferred FKs, queue, deletion and purge guards.
  BEGIN
    v_sid := pg_catalog.gen_random_uuid();
    v_marker := pg_catalog.gen_random_uuid()::text;

    SET LOCAL ROLE service_role;
    SELECT r.submitted_inquiry_id, r.submission_result INTO STRICT v_id1, v_res1
    FROM public.submit_public_inquiry_idempotent(
      v_sid, 'Migration Self Test', 'self-test@example.test', '09170000000',
      'General Inquiry', 'Self test subject', v_marker || ' Self test message.') AS r;
    RESET ROLE;
    IF v_res1 IS DISTINCT FROM 'created' OR v_id1 IS NULL THEN
      RAISE EXCEPTION 'Self-test failed: first submission was not created.' USING ERRCODE = 'BWTST';
    END IF;

    -- Force the deferred foreign keys to be checked now (as at COMMIT).
    SET CONSTRAINTS braunwork_private.public_inquiry_submissions_inquiry_fk,
                    braunwork_private.inquiry_confirmation_emails_inquiry_fk IMMEDIATE;
    SET CONSTRAINTS braunwork_private.public_inquiry_submissions_inquiry_fk,
                    braunwork_private.inquiry_confirmation_emails_inquiry_fk DEFERRED;

    SET LOCAL ROLE service_role;
    SELECT r.submitted_inquiry_id, r.submission_result INTO STRICT v_id2, v_res2
    FROM public.submit_public_inquiry_idempotent(
      v_sid, '  Migration Self Test ', ' self-test@example.test  ', '09170000000   ',
      '  General Inquiry', 'Self test subject  ', '  ' || v_marker || ' Self test message. ') AS r;
    RESET ROLE;
    IF v_res2 IS DISTINCT FROM 'duplicate' OR v_id2 IS DISTINCT FROM v_id1 THEN
      RAISE EXCEPTION 'Self-test failed: retry was not recognised as a duplicate.' USING ERRCODE = 'BWTST';
    END IF;

    SELECT pg_catalog.count(*) INTO v_count FROM public.inquiries AS i
    WHERE pg_catalog.strpos(i.message, v_marker) > 0;
    IF v_count <> 1 THEN
      RAISE EXCEPTION 'Self-test failed: retry created a duplicate inquiry.' USING ERRCODE = 'BWTST';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM braunwork_private.public_inquiry_submissions AS s
                   WHERE s.submission_id = v_sid AND s.inquiry_id = v_id1)
       OR NOT EXISTS (SELECT 1 FROM braunwork_private.inquiry_confirmation_emails AS j
                      WHERE j.submission_id = v_sid AND j.inquiry_id = v_id1 AND j.status = 'pending'
                        AND j.recipient_name = 'Migration Self Test'
                        AND j.recipient_email = 'self-test@example.test') THEN
      RAISE EXCEPTION 'Self-test failed: reservation or confirmation job not recorded.' USING ERRCODE = 'BWTST';
    END IF;

    v_ok := false;
    BEGIN
      SET LOCAL ROLE service_role;
      PERFORM 1 FROM public.submit_public_inquiry_idempotent(
        v_sid, 'Migration Self Test', 'self-test@example.test', '09170000000',
        'General Inquiry', 'Self test subject', v_marker || ' A different message.');
    EXCEPTION WHEN SQLSTATE 'BW409' THEN v_ok := true;
    END;
    RESET ROLE;
    IF NOT v_ok THEN
      RAISE EXCEPTION 'Self-test failed: changed content was not rejected.' USING ERRCODE = 'BWTST';
    END IF;

    v_ok := false;
    BEGIN
      SET LOCAL ROLE service_role;
      PERFORM 1 FROM public.submit_public_inquiry_idempotent(
        NULL::uuid, 'Migration Self Test', 'self-test@example.test', NULL,
        'General Inquiry', 'Self test subject', 'Self test message.');
    EXCEPTION WHEN SQLSTATE '22023' THEN v_ok := true;
    END;
    RESET ROLE;
    IF NOT v_ok THEN
      RAISE EXCEPTION 'Self-test failed: missing submission ID was not rejected.' USING ERRCODE = 'BWTST';
    END IF;

    -- Staff-review status function: one row for the inquiry, no recipient data.
    SET LOCAL ROLE service_role;
    SELECT pg_catalog.count(*), pg_catalog.min(st.confirmation_submission_id::text)::uuid,
           pg_catalog.min(st.confirmation_status)
    INTO s_count, s_sid, s_status
    FROM public.get_inquiry_confirmation_status(v_id1) AS st;
    RESET ROLE;
    IF s_count <> 1 OR s_sid IS DISTINCT FROM v_sid OR s_status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'Self-test failed: confirmation status lookup returned unexpected data.' USING ERRCODE = 'BWTST';
    END IF;
    v_ok := false;
    BEGIN
      SET LOCAL ROLE service_role;
      PERFORM 1 FROM public.get_inquiry_confirmation_status(NULL::uuid);
    EXCEPTION WHEN SQLSTATE '22023' THEN v_ok := true;
    END;
    RESET ROLE;
    IF NOT v_ok THEN
      RAISE EXCEPTION 'Self-test failed: confirmation status lookup accepted a NULL inquiry ID.' USING ERRCODE = 'BWTST';
    END IF;

    SET LOCAL ROLE service_role;
    SELECT c.job_submission_id, c.job_lease_token, c.job_action,
           c.job_rfc_message_id, c.job_recipient_name, c.job_recipient_email
    INTO STRICT c_sid, c_token, c_action, c_rfc, c_name, c_email
    FROM public.claim_inquiry_confirmations(5, 60, 'braunwork.invalid') AS c;
    RESET ROLE;
    IF c_sid IS DISTINCT FROM v_sid OR c_action IS DISTINCT FROM 'send'
       OR c_rfc IS DISTINCT FROM ('<' || v_sid::text || '@braunwork.invalid>')
       OR c_name IS DISTINCT FROM 'Migration Self Test'
       OR c_email IS DISTINCT FROM 'self-test@example.test' THEN
      RAISE EXCEPTION 'Self-test failed: claim returned unexpected data.' USING ERRCODE = 'BWTST';
    END IF;

    SET LOCAL ROLE service_role;
    v_ok := public.complete_inquiry_confirmation(v_sid, c_token, 'retry_later', NULL, NULL, 'SELF_TEST');
    RESET ROLE;
    IF NOT v_ok OR NOT EXISTS (
         SELECT 1 FROM braunwork_private.inquiry_confirmation_emails AS j
         WHERE j.submission_id = v_sid AND j.status = 'pending'
           AND j.retry_count = 1 AND j.send_attempts = 0 AND j.lease_token IS NULL) THEN
      RAISE EXCEPTION 'Self-test failed: retry_later completion was wrong.' USING ERRCODE = 'BWTST';
    END IF;

    SET LOCAL ROLE service_role;
    v_ok := public.complete_inquiry_confirmation(v_sid, c_token, 'sent', 'selftest', 'selftest', NULL);
    RESET ROLE;
    IF v_ok THEN
      RAISE EXCEPTION 'Self-test failed: a stale lease token was accepted.' USING ERRCODE = 'BWTST';
    END IF;

    DELETE FROM public.inquiries AS i WHERE i.id = v_id1;

    -- ON DELETE SET NULL is a referential action and is never deferred (even for a
    -- DEFERRABLE INITIALLY DEFERRED key), so both links must already be NULL here.
    IF EXISTS (SELECT 1 FROM braunwork_private.public_inquiry_submissions AS s
               WHERE s.submission_id = v_sid AND s.inquiry_id IS NOT NULL)
       OR EXISTS (SELECT 1 FROM braunwork_private.inquiry_confirmation_emails AS j
                  WHERE j.submission_id = v_sid AND j.inquiry_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Self-test failed: deleting the inquiry did not clear its links.' USING ERRCODE = 'BWTST';
    END IF;

    SET LOCAL ROLE service_role;
    SELECT r.submitted_inquiry_id, r.submission_result INTO STRICT v_id3, v_res3
    FROM public.submit_public_inquiry_idempotent(
      v_sid, 'Migration Self Test', 'self-test@example.test', '09170000000',
      'General Inquiry', 'Self test subject', v_marker || ' Self test message.') AS r;
    RESET ROLE;
    SELECT pg_catalog.count(*) INTO v_count FROM public.inquiries AS i
    WHERE pg_catalog.strpos(i.message, v_marker) > 0;
    IF v_res3 IS DISTINCT FROM 'inquiry_deleted' OR v_id3 IS NOT NULL OR v_count <> 0 THEN
      RAISE EXCEPTION 'Self-test failed: retry after deletion was wrong.' USING ERRCODE = 'BWTST';
    END IF;

    UPDATE braunwork_private.inquiry_confirmation_emails AS j
    SET next_attempt_at = pg_catalog.now() WHERE j.submission_id = v_sid;
    SET LOCAL ROLE service_role;
    PERFORM 1 FROM public.claim_inquiry_confirmations(5, 60, 'braunwork.invalid');
    RESET ROLE;
    IF NOT EXISTS (SELECT 1 FROM braunwork_private.inquiry_confirmation_emails AS j
                   WHERE j.submission_id = v_sid AND j.status = 'cancelled'
                     AND j.last_error_code = 'INQUIRY_DELETED'
                     AND j.recipient_name IS NULL AND j.recipient_email IS NULL) THEN
      RAISE EXCEPTION 'Self-test failed: job for a deleted inquiry was not cancelled and cleared.' USING ERRCODE = 'BWTST';
    END IF;

    SET LOCAL ROLE service_role;
    v_count := public.purge_public_inquiry_submissions(30);
    RESET ROLE;
    IF v_count <> 0 OR NOT EXISTS (SELECT 1 FROM braunwork_private.public_inquiry_submissions AS s
                                   WHERE s.submission_id = v_sid) THEN
      RAISE EXCEPTION 'Self-test failed: purge removed recent records.' USING ERRCODE = 'BWTST';
    END IF;
    v_ok := false;
    BEGIN
      SET LOCAL ROLE service_role;
      PERFORM public.purge_public_inquiry_submissions(29);
    EXCEPTION WHEN SQLSTATE '22023' THEN v_ok := true;
    END;
    RESET ROLE;
    IF NOT v_ok THEN
      RAISE EXCEPTION 'Self-test failed: purge accepted a retention below 30 days.' USING ERRCODE = 'BWTST';
    END IF;

    RAISE EXCEPTION 'self-test rollback' USING ERRCODE = 'BWRBK';
  EXCEPTION
    WHEN SQLSTATE 'BWRBK' THEN NULL;
  END;
  RESET ROLE;
  SET CONSTRAINTS braunwork_private.public_inquiry_submissions_inquiry_fk,
                  braunwork_private.inquiry_confirmation_emails_inquiry_fk DEFERRED;
END
$selftest$;

-- =====================================================================
-- 9. POST-CHECKS (before COMMIT)
-- =====================================================================
DO $postcheck$
DECLARE
  v_fn   text;
  v_tbl  text;
  v_role text;
BEGIN
  IF current_user <> session_user THEN
    RAISE EXCEPTION 'Post-check failed: role was not reset after the self-test.';
  END IF;
  IF EXISTS (SELECT 1 FROM braunwork_private.public_inquiry_submissions)
     OR EXISTS (SELECT 1 FROM braunwork_private.inquiry_confirmation_emails) THEN
    RAISE EXCEPTION 'Post-check failed: self-test data was not rolled back.';
  END IF;

  FOREACH v_fn IN ARRAY ARRAY[
    'public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text)',
    'public.claim_inquiry_confirmations(integer, integer, text)',
    'public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text)',
    'public.purge_public_inquiry_submissions(integer)',
    'public.get_inquiry_confirmation_status(uuid)'
  ] LOOP
    IF pg_catalog.has_function_privilege('anon', v_fn, 'EXECUTE')
       OR pg_catalog.has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'Post-check failed: % is executable by anon/authenticated.', v_fn;
    END IF;
    IF NOT pg_catalog.has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'Post-check failed: service_role cannot execute %.', v_fn;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p
               CROSS JOIN LATERAL pg_catalog.aclexplode(p.proacl) AS a
               WHERE p.oid = v_fn::pg_catalog.regprocedure AND a.grantee = 0) THEN
      RAISE EXCEPTION 'Post-check failed: PUBLIC can execute %.', v_fn;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p
                   WHERE p.oid = v_fn::pg_catalog.regprocedure
                     AND p.prosecdef
                     AND p.proconfig @> ARRAY['search_path=""']
                     AND pg_catalog.pg_get_userbyid(p.proowner) = 'braunwork_function_owner') THEN
      RAISE EXCEPTION 'Post-check failed: % owner or security settings are wrong.', v_fn;
    END IF;
    -- authenticator: no EXECUTE of its own (has_function_privilege also counts PUBLIC
    -- and roles whose privileges it inherits). Switching to service_role via SET ROLE
    -- is the intended API path and is covered by the service_role check above.
    IF pg_catalog.has_function_privilege('authenticator', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'Post-check failed: authenticator can execute %.', v_fn;
    END IF;
    -- Exact ACL. COALESCE with acldefault('f', owner) makes a NULL ACL (the built-in
    -- default: owner + PUBLIC) visible, so it fails here instead of passing silently.
    -- Allowed grantees: the current owner (entry optional; its grant-option flag is
    -- ignored because owner rights are implicit) and service_role with EXECUTE only,
    -- without grant option. Section 7 has already rewritten owner entries to the new owner.
    IF EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc AS p
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS a
      WHERE p.oid = v_fn::pg_catalog.regprocedure
        AND NOT (a.grantee = p.proowner
                 OR (a.grantee = 'service_role'::pg_catalog.regrole
                     AND a.privilege_type = 'EXECUTE'
                     AND NOT a.is_grantable))
    ) THEN
      RAISE EXCEPTION 'Post-check failed: % has an unexpected grantee or grant option.', v_fn;
    END IF;
    IF (SELECT pg_catalog.count(*)
        FROM pg_catalog.pg_proc AS p
        CROSS JOIN LATERAL pg_catalog.aclexplode(
          COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS a
        WHERE p.oid = v_fn::pg_catalog.regprocedure
          AND a.grantee = 'service_role'::pg_catalog.regrole
          AND a.privilege_type = 'EXECUTE'
          AND NOT a.is_grantable) <> 1 THEN
      RAISE EXCEPTION 'Post-check failed: service_role does not hold exactly one EXECUTE grant (without grant option) on %.', v_fn;
    END IF;
  END LOOP;

  FOREACH v_tbl IN ARRAY ARRAY[
    'braunwork_private.public_inquiry_submissions',
    'braunwork_private.inquiry_confirmation_emails'
  ] LOOP
    IF NOT (SELECT c.relrowsecurity FROM pg_catalog.pg_class AS c
            WHERE c.oid = v_tbl::pg_catalog.regclass) THEN
      RAISE EXCEPTION 'Post-check failed: RLS disabled on %.', v_tbl;
    END IF;
    FOREACH v_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF pg_catalog.has_table_privilege(v_role, v_tbl,
           'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION 'Post-check failed: % has privileges on %.', v_role, v_tbl;
      END IF;
    END LOOP;
  END LOOP;

  FOREACH v_role IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
    IF pg_catalog.has_schema_privilege(v_role, 'braunwork_private', 'USAGE') THEN
      RAISE EXCEPTION 'Post-check failed: % has USAGE on braunwork_private.', v_role;
    END IF;
  END LOOP;

  -- R1. Exact table ACLs: only the table owner and the function owner may hold any
  --     privilege; the function owner holds no grant option and exactly the
  --     intended privileges on each table.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    CROSS JOIN LATERAL pg_catalog.aclexplode(
      COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS a
    WHERE c.oid IN ('braunwork_private.public_inquiry_submissions'::pg_catalog.regclass,
                    'braunwork_private.inquiry_confirmation_emails'::pg_catalog.regclass)
      AND a.grantee <> c.relowner
      AND (a.grantee <> 'braunwork_function_owner'::pg_catalog.regrole OR a.is_grantable)
  ) THEN
    RAISE EXCEPTION 'Post-check failed: an unexpected role (or grant option) has privileges on a private table.';
  END IF;
  IF (SELECT pg_catalog.array_agg(a.privilege_type ORDER BY a.privilege_type)
      FROM pg_catalog.pg_class AS c
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS a
      WHERE c.oid = 'braunwork_private.public_inquiry_submissions'::pg_catalog.regclass
        AND a.grantee = 'braunwork_function_owner'::pg_catalog.regrole)
     IS DISTINCT FROM ARRAY['DELETE','INSERT','SELECT']::text[]
  OR (SELECT pg_catalog.array_agg(a.privilege_type ORDER BY a.privilege_type)
      FROM pg_catalog.pg_class AS c
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS a
      WHERE c.oid = 'braunwork_private.inquiry_confirmation_emails'::pg_catalog.regclass
        AND a.grantee = 'braunwork_function_owner'::pg_catalog.regrole)
     IS DISTINCT FROM ARRAY['DELETE','INSERT','SELECT','UPDATE']::text[] THEN
    RAISE EXCEPTION 'Post-check failed: function owner privileges on private tables are not exactly as intended.';
  END IF;

  -- R2 (post-check; runs after section 7 has finished all ownership and
  --     temporary-membership changes). The only member of the function owner
  --     may be the migration role, with ADMIN only (no INHERIT, no SET).
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = 'braunwork_function_owner'::pg_catalog.regrole
               AND (m.member <> (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user)
                    OR NOT m.admin_option OR m.inherit_option OR m.set_option)) THEN
    RAISE EXCEPTION 'Post-check failed: another role is a member of braunwork_function_owner, or a membership passes on its privileges.';
  END IF;

  -- R3. Exactly the 7 intended policies, all permissive, all for the function owner only.
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_policy AS p
      WHERE p.polrelid IN ('braunwork_private.public_inquiry_submissions'::pg_catalog.regclass,
                           'braunwork_private.inquiry_confirmation_emails'::pg_catalog.regclass)) <> 7
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS p
                WHERE p.polrelid IN ('braunwork_private.public_inquiry_submissions'::pg_catalog.regclass,
                                     'braunwork_private.inquiry_confirmation_emails'::pg_catalog.regclass)
                  AND (NOT p.polpermissive
                       OR p.polroles <> ARRAY['braunwork_function_owner'::pg_catalog.regrole]::oid[])) THEN
    RAISE EXCEPTION 'Post-check failed: private-table policies are not exactly the 7 intended owner policies.';
  END IF;

  -- R3b. Exact policy definitions (table, name, command, permissive, roles, USING, WITH CHECK).
  IF EXISTS (
       (SELECT p.tablename::text, p.policyname::text, p.cmd, p.permissive,
               p.roles::text[], p.qual, p.with_check
          FROM pg_catalog.pg_policies AS p
         WHERE p.schemaname = 'braunwork_private'
           AND p.tablename IN ('public_inquiry_submissions', 'inquiry_confirmation_emails'))
       EXCEPT
       (SELECT * FROM (VALUES
          ('public_inquiry_submissions', 'Owner reads reservations', 'SELECT', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], 'true', NULL::text),
          ('public_inquiry_submissions', 'Owner creates reservations', 'INSERT', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], NULL::text, 'true'),
          ('public_inquiry_submissions', 'Owner purges reservations', 'DELETE', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], 'true', NULL::text),
          ('inquiry_confirmation_emails', 'Owner reads confirmation jobs', 'SELECT', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], 'true', NULL::text),
          ('inquiry_confirmation_emails', 'Owner queues confirmation jobs', 'INSERT', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], NULL::text, '(status = ''pending''::text)'),
          ('inquiry_confirmation_emails', 'Owner updates confirmation jobs', 'UPDATE', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], 'true', 'true'),
          ('inquiry_confirmation_emails', 'Owner purges finished confirmation jobs', 'DELETE', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[],
             '(status = ANY (ARRAY[''sent''::text, ''cancelled''::text, ''expired''::text, ''rejected''::text, ''unconfirmed''::text]))',
             NULL::text)
        ) AS e(tablename, policyname, cmd, permissive, roles, qual, with_check))
     )
     OR EXISTS (
       (SELECT * FROM (VALUES
          ('public_inquiry_submissions', 'Owner reads reservations', 'SELECT', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], 'true', NULL::text),
          ('public_inquiry_submissions', 'Owner creates reservations', 'INSERT', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], NULL::text, 'true'),
          ('public_inquiry_submissions', 'Owner purges reservations', 'DELETE', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], 'true', NULL::text),
          ('inquiry_confirmation_emails', 'Owner reads confirmation jobs', 'SELECT', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], 'true', NULL::text),
          ('inquiry_confirmation_emails', 'Owner queues confirmation jobs', 'INSERT', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], NULL::text, '(status = ''pending''::text)'),
          ('inquiry_confirmation_emails', 'Owner updates confirmation jobs', 'UPDATE', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[], 'true', 'true'),
          ('inquiry_confirmation_emails', 'Owner purges finished confirmation jobs', 'DELETE', 'PERMISSIVE',
             ARRAY['braunwork_function_owner']::text[],
             '(status = ANY (ARRAY[''sent''::text, ''cancelled''::text, ''expired''::text, ''rejected''::text, ''unconfirmed''::text]))',
             NULL::text)
        ) AS e(tablename, policyname, cmd, permissive, roles, qual, with_check))
       EXCEPT
       (SELECT p.tablename::text, p.policyname::text, p.cmd, p.permissive,
               p.roles::text[], p.qual, p.with_check
          FROM pg_catalog.pg_policies AS p
         WHERE p.schemaname = 'braunwork_private'
           AND p.tablename IN ('public_inquiry_submissions', 'inquiry_confirmation_emails'))
     ) THEN
    RAISE EXCEPTION 'Post-check failed: private-table policies differ from the exact intended definitions.';
  END IF;

  -- Permanent grant present; nothing broader.
  IF NOT pg_catalog.has_column_privilege('braunwork_function_owner', 'public.inquiries', 'id', 'INSERT') THEN
    RAISE EXCEPTION 'Post-check failed: INSERT(id) was not granted.';
  END IF;
  -- Exact effective privileges of the function owner on public.inquiries:
  -- column INSERT on exactly the 7 intended columns (no grant option), and nothing else.
  IF pg_catalog.has_table_privilege('braunwork_function_owner', 'public.inquiries',
       'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     OR pg_catalog.has_any_column_privilege('braunwork_function_owner', 'public.inquiries',
       'SELECT, UPDATE, REFERENCES') THEN
    RAISE EXCEPTION 'Post-check failed: function owner has broader inquiries privileges than expected.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute AS a
    WHERE a.attrelid = 'public.inquiries'::pg_catalog.regclass
      AND a.attnum > 0 AND NOT a.attisdropped
      AND (pg_catalog.has_column_privilege('braunwork_function_owner', a.attrelid, a.attnum, 'INSERT')
             IS DISTINCT FROM (a.attname IN ('id','name','email','phone','category','subject','message'))
           OR pg_catalog.has_column_privilege('braunwork_function_owner', a.attrelid, a.attnum,
                                              'INSERT WITH GRANT OPTION'))
  ) THEN
    RAISE EXCEPTION 'Post-check failed: function owner INSERT column privileges on inquiries are not exactly the 7 intended columns.';
  END IF;

  -- Temporary access removed.
  IF pg_catalog.current_setting('braunwork.revoke_owner_create') = 'on'
     AND pg_catalog.has_schema_privilege('braunwork_function_owner', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Post-check failed: temporary CREATE on public was not revoked.';
  END IF;
  IF pg_catalog.current_setting('braunwork.revoke_temp_membership') = 'on'
     AND pg_catalog.pg_has_role(current_user, 'braunwork_function_owner', 'SET') THEN
    RAISE EXCEPTION 'Post-check failed: temporary role membership was not revoked.';
  END IF;

  -- Existing path untouched.
  IF NOT pg_catalog.has_function_privilege('service_role',
       'public.submit_public_inquiry(text, text, text, text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Post-check failed: the existing function is no longer callable by service_role.';
  END IF;
END
$postcheck$;

NOTIFY pgrst, 'reload schema';

COMMIT;   -- ROLLBACK; for a dry run

/* =====================================================================
   REFERENCE ONLY - SEPARATE LATER SCRIPTS. NEVER RUN WITH MIGRATION A.
   PROPOSED / NOT APPROVED / NOT APPLIED.
   Each script below will be split into its own file after approval.
   They are inside this block comment so that running this file can
   never execute them by accident.
   =====================================================================

-- =====================================================================
-- MIGRATION B: stop the old function (>= 7 days after go-live)
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, pg_temp;

DO $preflight$
DECLARE
  v_first     timestamptz;
  v_owner_oid oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me_oid    oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
BEGIN
  IF current_user <> session_user THEN
    RAISE EXCEPTION 'Run as the session user, not under SET ROLE.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = v_owner_oid AND m.member = v_me_oid AND m.grantor = v_me_oid) THEN
    RAISE EXCEPTION 'A membership in braunwork_function_owner granted by the migration role already exists; inspect it first.';
  END IF;
  IF pg_catalog.to_regprocedure('public.submit_public_inquiry(text, text, text, text, text, text)') IS NULL THEN
    RAISE EXCEPTION 'The existing function is already removed.';
  END IF;
  IF (SELECT p.proowner FROM pg_catalog.pg_proc AS p
      WHERE p.oid = 'public.submit_public_inquiry(text, text, text, text, text, text)'::pg_catalog.regprocedure)
     IS DISTINCT FROM v_owner_oid THEN
    RAISE EXCEPTION 'The existing function is not owned by braunwork_function_owner; inspect it first.';
  END IF;
  IF pg_catalog.to_regprocedure('public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text)') IS NULL THEN
    RAISE EXCEPTION 'The new function is missing; keep the existing one.';
  END IF;
  SELECT pg_catalog.min(s.created_at) INTO v_first FROM braunwork_private.public_inquiry_submissions AS s;
  IF v_first IS NULL OR v_first > pg_catalog.now() - interval '7 days' THEN
    RAISE EXCEPTION 'The new path has not been in use for 7 days.';
  END IF;
  -- purge_public_inquiry_submissions refuses retention below 30 days, so every
  -- reservation created in the last 30 days is still present.
  IF EXISTS (SELECT 1 FROM public.inquiries AS i
             WHERE i.created_at >= GREATEST(v_first, pg_catalog.now() - interval '30 days')
               AND NOT EXISTS (SELECT 1 FROM braunwork_private.public_inquiry_submissions AS s
                               WHERE s.inquiry_id = i.id)) THEN
    RAISE EXCEPTION 'Inquiries were created without the new function since go-live; investigate first.';
  END IF;
END
$preflight$;

DO $temp$
DECLARE
  v_owner  oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me     oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_before text;
BEGIN
  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
  INTO v_before
  FROM pg_catalog.pg_auth_members AS m
  WHERE m.roleid = v_owner AND m.member = v_me;
  PERFORM pg_catalog.set_config('braunwork.owner_membership_before', v_before, true);

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = v_owner AND m.member = v_me AND m.grantor = v_me) THEN
    RAISE EXCEPTION 'A membership granted by % already exists; not modifying it.', current_user;
  END IF;

  IF pg_catalog.pg_has_role(current_user, 'braunwork_function_owner', 'SET') THEN
    PERFORM pg_catalog.set_config('braunwork.revoke_temp_membership', 'off', true);
  ELSE
    EXECUTE pg_catalog.format(
      'GRANT braunwork_function_owner TO %I WITH INHERIT FALSE, SET TRUE', current_user);
    PERFORM pg_catalog.set_config('braunwork.revoke_temp_membership', 'on', true);
  END IF;
END
$temp$;

SET LOCAL ROLE braunwork_function_owner;
REVOKE EXECUTE ON FUNCTION public.submit_public_inquiry(text, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, authenticator, service_role;
RESET ROLE;

DO $temp_end$
DECLARE
  v_owner oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me    oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_after text;
BEGIN
  IF pg_catalog.current_setting('braunwork.revoke_temp_membership') = 'on' THEN
    EXECUTE pg_catalog.format(
      'REVOKE braunwork_function_owner FROM %I GRANTED BY %I', current_user, current_user);
  END IF;

  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
  INTO v_after
  FROM pg_catalog.pg_auth_members AS m
  WHERE m.roleid = v_owner AND m.member = v_me;

  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.owner_membership_before') THEN
    RAISE EXCEPTION 'Membership of % in braunwork_function_owner changed (before [%], after [%]); aborting.',
      current_user, pg_catalog.current_setting('braunwork.owner_membership_before'), v_after;
  END IF;
END
$temp_end$;

DO $postcheck$
BEGIN
  IF pg_catalog.has_function_privilege('service_role',
       'public.submit_public_inquiry(text, text, text, text, text, text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon',
       'public.submit_public_inquiry(text, text, text, text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Post-check failed: the old function is still executable.';
  END IF;
  -- Exact ACL: only the owner may remain (a NULL ACL means owner + PUBLIC, so it fails).
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    CROSS JOIN LATERAL pg_catalog.aclexplode(
      COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS a
    WHERE p.oid = 'public.submit_public_inquiry(text, text, text, text, text, text)'::pg_catalog.regprocedure
      AND a.grantee <> p.proowner
  ) THEN
    RAISE EXCEPTION 'Post-check failed: the old function still has a non-owner grantee.';
  END IF;
  IF NOT pg_catalog.has_function_privilege('service_role',
       'public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Post-check failed: the new function is not executable by service_role.';
  END IF;
  IF pg_catalog.current_setting('braunwork.revoke_temp_membership') = 'on'
     AND pg_catalog.pg_has_role(current_user, 'braunwork_function_owner', 'SET') THEN
    RAISE EXCEPTION 'Post-check failed: temporary membership not revoked.';
  END IF;
END
$postcheck$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- =====================================================================
-- MIGRATION C: drop the old function (>= 7 days after B)
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, pg_temp;

DO $preflight$
DECLARE
  v_owner_oid oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me_oid    oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
BEGIN
  IF current_user <> session_user THEN
    RAISE EXCEPTION 'Run as the session user, not under SET ROLE.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = v_owner_oid AND m.member = v_me_oid AND m.grantor = v_me_oid) THEN
    RAISE EXCEPTION 'A membership in braunwork_function_owner granted by the migration role already exists; inspect it first.';
  END IF;
  IF pg_catalog.to_regprocedure('public.submit_public_inquiry(text, text, text, text, text, text)') IS NULL THEN
    RAISE EXCEPTION 'Already dropped.';
  END IF;
  IF (SELECT p.proowner FROM pg_catalog.pg_proc AS p
      WHERE p.oid = 'public.submit_public_inquiry(text, text, text, text, text, text)'::pg_catalog.regprocedure)
     IS DISTINCT FROM v_owner_oid THEN
    RAISE EXCEPTION 'The existing function is not owned by braunwork_function_owner; inspect it first.';
  END IF;
  IF pg_catalog.has_function_privilege('service_role',
       'public.submit_public_inquiry(text, text, text, text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Migration B has not been applied.';
  END IF;
END
$preflight$;

DO $temp$
DECLARE
  v_owner  oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me     oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_before text;
BEGIN
  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
  INTO v_before
  FROM pg_catalog.pg_auth_members AS m
  WHERE m.roleid = v_owner AND m.member = v_me;
  PERFORM pg_catalog.set_config('braunwork.owner_membership_before', v_before, true);

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = v_owner AND m.member = v_me AND m.grantor = v_me) THEN
    RAISE EXCEPTION 'A membership granted by % already exists; not modifying it.', current_user;
  END IF;

  IF pg_catalog.pg_has_role(current_user, 'braunwork_function_owner', 'SET') THEN
    PERFORM pg_catalog.set_config('braunwork.revoke_temp_membership', 'off', true);
  ELSE
    EXECUTE pg_catalog.format(
      'GRANT braunwork_function_owner TO %I WITH INHERIT FALSE, SET TRUE', current_user);
    PERFORM pg_catalog.set_config('braunwork.revoke_temp_membership', 'on', true);
  END IF;
END
$temp$;

SET LOCAL ROLE braunwork_function_owner;
DROP FUNCTION public.submit_public_inquiry(text, text, text, text, text, text);
RESET ROLE;

DO $temp_end$
DECLARE
  v_owner oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me    oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_after text;
BEGIN
  IF pg_catalog.current_setting('braunwork.revoke_temp_membership') = 'on' THEN
    EXECUTE pg_catalog.format(
      'REVOKE braunwork_function_owner FROM %I GRANTED BY %I', current_user, current_user);
  END IF;

  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
  INTO v_after
  FROM pg_catalog.pg_auth_members AS m
  WHERE m.roleid = v_owner AND m.member = v_me;

  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.owner_membership_before') THEN
    RAISE EXCEPTION 'Membership of % in braunwork_function_owner changed (before [%], after [%]); aborting.',
      current_user, pg_catalog.current_setting('braunwork.owner_membership_before'), v_after;
  END IF;
  IF pg_catalog.to_regprocedure('public.submit_public_inquiry(text, text, text, text, text, text)') IS NOT NULL THEN
    RAISE EXCEPTION 'Post-check failed: function still exists.';
  END IF;
END
$temp_end$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- =====================================================================
-- EMERGENCY ROLLBACK OF A (refuses while any submission reservation or confirmation
-- job is still stored; it cannot detect records already removed by the retention purge).
-- Roll the backend back first (redeploy the previous version).
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- Hold both tables until COMMIT so the emptiness check below stays true until the drop.
LOCK TABLE braunwork_private.public_inquiry_submissions,
           braunwork_private.inquiry_confirmation_emails IN ACCESS EXCLUSIVE MODE;

DO $preflight$
DECLARE
  v_owner_oid oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me_oid    oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
BEGIN
  IF current_user <> session_user THEN
    RAISE EXCEPTION 'Run as the session user, not under SET ROLE.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = v_owner_oid AND m.member = v_me_oid AND m.grantor = v_me_oid) THEN
    RAISE EXCEPTION 'A membership in braunwork_function_owner granted by the migration role already exists; inspect it first.';
  END IF;
  IF EXISTS (SELECT 1 FROM braunwork_private.public_inquiry_submissions)
     OR EXISTS (SELECT 1 FROM braunwork_private.inquiry_confirmation_emails) THEN
    RAISE EXCEPTION 'Real submissions exist; dropping would lose idempotency records and queued emails. Fix forward instead.';
  END IF;
  IF pg_catalog.to_regprocedure('public.submit_public_inquiry(text, text, text, text, text, text)') IS NULL THEN
    RAISE EXCEPTION 'The old function no longer exists (Migration C applied); rollback would leave no submit path.';
  END IF;
  IF NOT pg_catalog.has_function_privilege('service_role',
       'public.submit_public_inquiry(text, text, text, text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'The old function is not usable (Migration B applied); rollback would leave no submit path.';
  END IF;
END
$preflight$;

DO $temp$
DECLARE
  v_owner  oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me     oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_before text;
BEGIN
  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
  INTO v_before
  FROM pg_catalog.pg_auth_members AS m
  WHERE m.roleid = v_owner AND m.member = v_me;
  PERFORM pg_catalog.set_config('braunwork.owner_membership_before', v_before, true);

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = v_owner AND m.member = v_me AND m.grantor = v_me) THEN
    RAISE EXCEPTION 'A membership granted by % already exists; not modifying it.', current_user;
  END IF;

  IF pg_catalog.pg_has_role(current_user, 'braunwork_function_owner', 'SET') THEN
    PERFORM pg_catalog.set_config('braunwork.revoke_temp_membership', 'off', true);
  ELSE
    EXECUTE pg_catalog.format(
      'GRANT braunwork_function_owner TO %I WITH INHERIT FALSE, SET TRUE', current_user);
    PERFORM pg_catalog.set_config('braunwork.revoke_temp_membership', 'on', true);
  END IF;
END
$temp$;

SET LOCAL ROLE braunwork_function_owner;
DROP FUNCTION public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text);
DROP FUNCTION public.claim_inquiry_confirmations(integer, integer, text);
DROP FUNCTION public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text);
DROP FUNCTION public.purge_public_inquiry_submissions(integer);
DROP FUNCTION public.get_inquiry_confirmation_status(uuid);
RESET ROLE;

DROP TABLE braunwork_private.inquiry_confirmation_emails;
DROP TABLE braunwork_private.public_inquiry_submissions;
REVOKE USAGE ON SCHEMA braunwork_private FROM braunwork_function_owner;
REVOKE INSERT (id) ON TABLE public.inquiries FROM braunwork_function_owner;

DO $temp_end$
DECLARE
  v_owner oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me    oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_after text;
BEGIN
  IF pg_catalog.current_setting('braunwork.revoke_temp_membership') = 'on' THEN
    EXECUTE pg_catalog.format(
      'REVOKE braunwork_function_owner FROM %I GRANTED BY %I', current_user, current_user);
  END IF;

  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
  INTO v_after
  FROM pg_catalog.pg_auth_members AS m
  WHERE m.roleid = v_owner AND m.member = v_me;

  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.owner_membership_before') THEN
    RAISE EXCEPTION 'Membership of % in braunwork_function_owner changed (before [%], after [%]); aborting.',
      current_user, pg_catalog.current_setting('braunwork.owner_membership_before'), v_after;
  END IF;
  IF pg_catalog.has_column_privilege('braunwork_function_owner', 'public.inquiries', 'id', 'INSERT')
     OR pg_catalog.has_schema_privilege('braunwork_function_owner', 'braunwork_private', 'USAGE')
     OR pg_catalog.pg_has_role(current_user, 'braunwork_function_owner', 'SET') THEN
    RAISE EXCEPTION 'Post-check failed: state does not match the pre-migration export.';
  END IF;
END
$temp_end$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- =====================================================================
-- MONITORING (read-only; daily for the first 7 days after go-live)
-- =====================================================================
-- 1. Summary of every retained job by status (retention: 90 days).
SELECT status, last_error_code, pg_catalog.count(*) AS jobs,
       pg_catalog.min(created_at) AS oldest, pg_catalog.max(updated_at) AS latest
FROM braunwork_private.inquiry_confirmation_emails
GROUP BY status, last_error_code
ORDER BY status, last_error_code;

-- 2. Alert list: EVERY rejected, expired or unconfirmed job and every sent job
--    with DUPLICATE_SENT (any age), plus any unfinished job older than 1 hour.
--    No recipient columns are selected.
SELECT submission_id, inquiry_id, status, last_error_code,
       send_attempts, sent_checks, created_at, updated_at
FROM braunwork_private.inquiry_confirmation_emails
WHERE status IN ('rejected','expired','unconfirmed')
   OR (status = 'sent' AND last_error_code = 'DUPLICATE_SENT')
   OR (status IN ('pending','failed','uncertain','sending')
       AND created_at < pg_catalog.now() - interval '1 hour')
ORDER BY created_at;

   ===================================================================== */
