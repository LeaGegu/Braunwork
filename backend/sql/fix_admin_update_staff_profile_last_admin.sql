-- Fix: the last-administrator protection in public.admin_update_staff_profile
--
-- Status (2026-12-11): PROPOSED. NOT APPROVED and NOT APPLIED on the shared
-- database. Never apply it there without the owner's explicit approval.
--
-- What is wrong (pre-existing, not caused by W1). The function declares a
-- PL/pgSQL variable named current_role. CURRENT_ROLE is a reserved SQL
-- keyword: SELECT ... INTO fills the variable, but inside SQL expressions the
-- name means the keyword, i.e. the role running the function. The function is
-- SECURITY DEFINER and owned by postgres, so that role is 'postgres' and
-- "IF current_role = 'admin'" is never true. Result: the function lets the
-- last active administrator be demoted or deactivated; BW001 is never raised.
-- Found by the W1 test AR-6 (local Session 3, 2026-12-11) and reproduced in a
-- throwaway PostgreSQL 17.11 container without network: the variable held
-- 'admin' while the expression current_role returned 'postgres'; the
-- original function demoted the only active admin; the copy with only the two
-- variables renamed refused with BW001 and changed nothing.
-- Still in place without this fix: the backend refuses self-demotion and
-- self-deactivation (backend/routes/staff.js). Not protected: two
-- administrators demoting each other, or any direct service-role call.
--
-- What this script changes. It re-creates the function with exactly the same
-- text except that the two local variables are renamed (8 places on 7 lines):
--   current_role      -> v_current_role
--   current_is_active -> v_current_is_active
-- Same name, arguments, defaults, result columns, LANGUAGE plpgsql, SECURITY
-- DEFINER and search_path. CREATE OR REPLACE keeps the owner (postgres) and
-- the grants (EXECUTE for service_role only); no GRANT or REVOKE is issued
-- here, and the post-checks prove nothing else changed. No table, row,
-- policy, role, grant or other function is created, changed or removed.
-- Lines inside the function body keep their original CR LF line endings, so
-- the stored text differs from the faulty version only in the renames.
--
-- Safety:
--   * One transaction. Any failed check raises an error, psql stops
--     (ON_ERROR_STOP) and nothing is changed.
--   * Preflight (read-only): must run as postgres; exactly one function with
--     this name; its body must be exactly the known faulty version (SHA-256
--     below, CR characters ignored); owner, SECURITY DEFINER, search_path,
--     grants, arguments and result as in the baseline. If the fix is already
--     applied, the script stops and changes nothing (safe to run twice).
--   * Post-checks: still exactly one function, same object; the new body is
--     the old body with only the two renames (and has the expected SHA-256);
--     owner, grants and every other property unchanged.
--   * Data: the preflight only counts the active administrators in
--     public.staff_profiles (a number, no names) for the record.
--
-- How to run (local test database: by the protected session tool; shared
-- database: only after approval):
--   psql "<connection>" -X -v ON_ERROR_STOP=1 -f backend/sql/fix_admin_update_staff_profile_last_admin.sql
-- Expected output: "NOTICE:  BWFIX preflight passed ...", "NOTICE:  BWFIX
-- post-checks passed ..." and the last command tag COMMIT.
--
-- Undo (not recommended; it brings the fault back): re-create the function
-- from supabase/migrations/20261126000000_baseline_schema.sql, lines 206-280.

BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';
SET LOCAL check_function_bodies = on;
SET LOCAL search_path = pg_catalog, public;

-- 1. The state before the change (read-only; dropped at the end of the
--    transaction).
CREATE TEMPORARY TABLE bwfix_before ON COMMIT DROP AS
SELECT p.oid AS fn_oid,
       p.proowner::pg_catalog.regrole::text AS fn_owner,
       p.prosecdef AS fn_secdef,
       p.proconfig AS fn_config,
       p.proacl::text AS fn_acl,
       p.prolang AS fn_lang,
       p.provolatile AS fn_volatile,
       p.proparallel AS fn_parallel,
       p.proisstrict AS fn_strict,
       p.proleakproof AS fn_leakproof,
       p.procost AS fn_cost,
       p.prorows AS fn_rows,
       p.proretset AS fn_retset,
       p.prorettype AS fn_rettype,
       pg_catalog.pg_get_function_arguments(p.oid) AS fn_args,
       pg_catalog.pg_get_function_result(p.oid) AS fn_result,
       pg_catalog.obj_description(p.oid, 'pg_proc') AS fn_comment,
       p.prosrc AS fn_src
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname = 'admin_update_staff_profile';

-- 2. Preflight.
DO $bwfix_preflight$
DECLARE
  v_rows integer;
  v_hash text;
  v_admins bigint;
  b record;
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'BWFIX preflight: run this script as postgres (now: %); nothing was changed', current_user;
  END IF;

  SELECT count(*) INTO v_rows FROM bwfix_before;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'BWFIX preflight: expected exactly one public.admin_update_staff_profile, found %; nothing was changed', v_rows;
  END IF;

  SELECT * INTO b FROM bwfix_before;

  IF b.fn_oid <> 'public.admin_update_staff_profile(uuid, text, text, boolean, boolean)'::pg_catalog.regprocedure THEN
    RAISE EXCEPTION 'BWFIX preflight: the function does not have the expected arguments; nothing was changed';
  END IF;

  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(b.fn_src, E'\r', ''), 'UTF8')), 'hex');
  IF v_hash = '4234e7ede23c2999ca6bc638e83f57b634e23df320adcd8fa5254a17a3d41ccb' THEN
    RAISE EXCEPTION 'BWFIX preflight: the fix is already applied; nothing was changed';
  END IF;
  IF v_hash <> 'fdfc9310dd717fe96395fd68362b85d1094b6f6476e35d5bef668dbeb51c0988' THEN
    RAISE EXCEPTION 'BWFIX preflight: the function body is not the known faulty version (SHA-256 %); nothing was changed', v_hash;
  END IF;

  IF b.fn_owner <> 'postgres'
    OR b.fn_secdef IS NOT TRUE
    OR b.fn_config IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[]
    OR b.fn_acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}'
    OR b.fn_lang <> (SELECT l.oid FROM pg_catalog.pg_language AS l WHERE l.lanname = 'plpgsql')
    OR b.fn_retset IS NOT TRUE
    OR b.fn_args IS DISTINCT FROM 'p_user_id uuid, p_full_name text DEFAULT NULL::text, p_role text DEFAULT NULL::text, p_is_active boolean DEFAULT NULL::boolean, p_can_manage_inquiries boolean DEFAULT NULL::boolean'
    OR b.fn_result IS DISTINCT FROM 'TABLE(id uuid, full_name text, role text, can_manage_inquiries boolean, is_active boolean, created_at timestamp with time zone)' THEN
    RAISE EXCEPTION 'BWFIX preflight: owner, SECURITY DEFINER, search_path, grants, language, arguments or result differ from the baseline; nothing was changed';
  END IF;

  SELECT count(*) INTO v_admins
    FROM public.staff_profiles AS profile
   WHERE profile.role = 'admin'
     AND profile.is_active IS TRUE;

  RAISE NOTICE 'BWFIX preflight passed: the known faulty version was found; active administrators right now: %', v_admins;
END
$bwfix_preflight$;

-- 3. The fix: the same function, only the two local variables renamed.
CREATE OR REPLACE FUNCTION public.admin_update_staff_profile(
  p_user_id uuid,
  p_full_name text DEFAULT NULL,
  p_role text DEFAULT NULL,
  p_is_active boolean DEFAULT NULL,
  p_can_manage_inquiries boolean DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  full_name text,
  role text,
  can_manage_inquiries boolean,
  is_active boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_current_role text;
  v_current_is_active boolean;
  next_role text;
  next_is_active boolean;
  active_admin_count bigint;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A staff user ID is required';
  END IF;

  IF p_role IS NOT NULL AND p_role NOT IN ('admin', 'staff') THEN
    RAISE EXCEPTION 'The staff role is invalid';
  END IF;

  IF p_full_name IS NULL
    AND p_role IS NULL
    AND p_is_active IS NULL
    AND p_can_manage_inquiries IS NULL THEN
    RAISE EXCEPTION 'At least one staff profile field is required';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(710249834, 1);

  SELECT profile.role, profile.is_active
  INTO v_current_role, v_current_is_active
  FROM public.staff_profiles AS profile
  WHERE profile.id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  next_role := COALESCE(p_role, v_current_role);
  next_is_active := COALESCE(p_is_active, v_current_is_active);

  IF v_current_role = 'admin'
    AND v_current_is_active IS TRUE
    AND (next_role <> 'admin' OR next_is_active IS NOT TRUE) THEN
    SELECT count(*)
    INTO active_admin_count
    FROM public.staff_profiles AS profile
    WHERE profile.role = 'admin'
      AND profile.is_active IS TRUE;

    IF active_admin_count <= 1 THEN
      RAISE EXCEPTION 'At least one active administrator must remain'
        USING ERRCODE = 'BW001';
    END IF;
  END IF;

  RETURN QUERY
  UPDATE public.staff_profiles AS profile
  SET full_name = COALESCE(p_full_name, profile.full_name),
      role = COALESCE(p_role, profile.role),
      is_active = COALESCE(p_is_active, profile.is_active),
      can_manage_inquiries = COALESCE(
        p_can_manage_inquiries,
        profile.can_manage_inquiries
      )
  WHERE profile.id = p_user_id
  RETURNING
    profile.id,
    profile.full_name,
    profile.role,
    profile.can_manage_inquiries,
    profile.is_active,
    profile.created_at;
END
$function$;

-- 4. Post-checks.
DO $bwfix_postcheck$
DECLARE
  v_rows integer;
  v_hash text;
  b record;
  a record;
BEGIN
  SELECT count(*) INTO v_rows
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'admin_update_staff_profile';
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'BWFIX post-check: expected exactly one public.admin_update_staff_profile, found %', v_rows;
  END IF;

  SELECT * INTO b FROM bwfix_before;

  SELECT p.oid AS fn_oid,
         p.proowner::pg_catalog.regrole::text AS fn_owner,
         p.prosecdef AS fn_secdef,
         p.proconfig AS fn_config,
         p.proacl::text AS fn_acl,
         p.prolang AS fn_lang,
         p.provolatile AS fn_volatile,
         p.proparallel AS fn_parallel,
         p.proisstrict AS fn_strict,
         p.proleakproof AS fn_leakproof,
         p.procost AS fn_cost,
         p.prorows AS fn_rows,
         p.proretset AS fn_retset,
         p.prorettype AS fn_rettype,
         pg_catalog.pg_get_function_arguments(p.oid) AS fn_args,
         pg_catalog.pg_get_function_result(p.oid) AS fn_result,
         pg_catalog.obj_description(p.oid, 'pg_proc') AS fn_comment,
         p.prosrc AS fn_src
    INTO a
    FROM pg_catalog.pg_proc AS p
   WHERE p.oid = b.fn_oid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BWFIX post-check: the function is no longer the same object';
  END IF;

  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(a.fn_src, E'\r', ''), 'UTF8')), 'hex');
  IF v_hash <> '4234e7ede23c2999ca6bc638e83f57b634e23df320adcd8fa5254a17a3d41ccb' THEN
    RAISE EXCEPTION 'BWFIX post-check: the new body is not the expected fixed version (SHA-256 %)', v_hash;
  END IF;
  IF pg_catalog.replace(a.fn_src, E'\r', '')
     <> pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(b.fn_src, E'\r', ''),
          'current_role', 'v_current_role'), 'current_is_active', 'v_current_is_active') THEN
    RAISE EXCEPTION 'BWFIX post-check: the new body is not the old body with only the two renames';
  END IF;

  IF (a.fn_owner, a.fn_secdef, a.fn_config, a.fn_acl, a.fn_lang, a.fn_volatile, a.fn_parallel, a.fn_strict,
      a.fn_leakproof, a.fn_cost, a.fn_rows, a.fn_retset, a.fn_rettype, a.fn_args, a.fn_result, a.fn_comment)
     IS DISTINCT FROM
     (b.fn_owner, b.fn_secdef, b.fn_config, b.fn_acl, b.fn_lang, b.fn_volatile, b.fn_parallel, b.fn_strict,
      b.fn_leakproof, b.fn_cost, b.fn_rows, b.fn_retset, b.fn_rettype, b.fn_args, b.fn_result, b.fn_comment) THEN
    RAISE EXCEPTION 'BWFIX post-check: a property other than the body changed (owner, grants, settings, arguments or result)';
  END IF;

  RAISE NOTICE 'BWFIX post-checks passed: only the two variable names changed; owner, grants and settings unchanged';
END
$bwfix_postcheck$;

COMMIT;
