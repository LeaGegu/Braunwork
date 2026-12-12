-- Shared database stage: functional checks that change nothing (written
-- 2026-12-11). Everything runs inside ONE transaction that always ends in
-- ROLLBACK; this file contains no COMMIT. Uncommitted rows are never
-- visible to other sessions, so no e-mail is queued for real and nothing is
-- published. Output: "key|json" lines (results only; no names or e-mail
-- addresses of real people). An error in one check is reported (standard
-- error) and the next check still runs (ON_ERROR_ROLLBACK).
--
-- The runner runs this file after every committed change and puts
-- "\set verify_level N" in front of it:
--   1  after Migration A: public inquiries (sections 1 and 4a);
--   2  after the fix: also staff updates and the last-administrator rule
--      (section 2);
--   3  after W1: also the W1 read paths (sections 3 and 4b).
--   4  after W2: the same statements as level 3 (the runner then expects
--      eight documents and the website's built-in page text).
-- Without the variable, everything runs.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
\if :{?verify_level}
\else
  \set verify_level 3
\endif
SELECT :verify_level >= 2 AS verify_staff_checks, :verify_level >= 3 AS verify_w1_checks \gset
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';
SELECT 'verify_level', jsonb_build_object('level', :verify_level);

-- 1. Public inquiry (Migration A), as the backend calls it (service_role):
--    the first call creates the inquiry and queues one confirmation job;
--    the same submission ID again returns the same inquiry as 'duplicate'.
SELECT pg_catalog.gen_random_uuid() AS verify_sid \gset
SET LOCAL ROLE service_role;
SELECT 'verify_submit_first', jsonb_build_object('result', r.submission_result, 'has_id', r.submitted_inquiry_id IS NOT NULL)
  FROM public.submit_public_inquiry_idempotent(:'verify_sid'::uuid, 'Shared Verify', 'shared-verify@example.test', NULL,
    'General Inquiry', 'Shared verification (rolled back)', 'Shared verification message (rolled back).') AS r;
SELECT 'verify_submit_again', jsonb_build_object('result', r.submission_result, 'has_id', r.submitted_inquiry_id IS NOT NULL)
  FROM public.submit_public_inquiry_idempotent(:'verify_sid'::uuid, 'Shared Verify', 'shared-verify@example.test', NULL,
    'General Inquiry', 'Shared verification (rolled back)', 'Shared verification message (rolled back).') AS r;
RESET ROLE;
SELECT 'verify_submit_rows', jsonb_build_object(
  'inquiries', (SELECT count(*) FROM public.inquiries WHERE email = 'shared-verify@example.test'),
  'jobs', (SELECT count(*) FROM braunwork_private.inquiry_confirmation_emails WHERE submission_id = :'verify_sid'::uuid),
  'job_status', (SELECT string_agg(status, ',') FROM braunwork_private.inquiry_confirmation_emails WHERE submission_id = :'verify_sid'::uuid),
  'reservations', (SELECT count(*) FROM braunwork_private.public_inquiry_submissions WHERE submission_id = :'verify_sid'::uuid));

-- 2. Staff updates and the last-administrator rule (the fix), as the backend
--    calls the function (service_role). Works with any number of active
--    administrators:
--      a. an update that keeps the role must still succeed (one row);
--      b. every active administrator except the last can be demoted (another
--         one remains each time);
--      c. demoting the last one must fail with BW001;
--      d. deactivating the last one must fail with BW001.
--    Reports counts and codes only, never a name or an ID. The savepoint is
--    rolled back straight afterwards, and the whole file ends in ROLLBACK.
\if :verify_staff_checks
SAVEPOINT verify_staff;
SET LOCAL ROLE service_role;
DO $verify_bw001$
DECLARE
  v_ids uuid[];
  v_n integer;
  v_rows integer;
  v_state text;
  v_msg text;
BEGIN
  SELECT array_agg(s.id ORDER BY s.created_at, s.id) INTO v_ids
    FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active;
  v_n := coalesce(array_length(v_ids, 1), 0);
  IF v_n = 0 THEN
    RAISE NOTICE 'VERIFY BW001 not exercised: no active administrator';
    RETURN;
  END IF;
  RAISE NOTICE 'VERIFY active administrators: %', v_n;
  SELECT count(*) INTO v_rows FROM public.admin_update_staff_profile(v_ids[1], NULL, 'admin', NULL, NULL);
  RAISE NOTICE 'VERIFY staff update allowed (role kept): % row(s)', v_rows;
  FOR i IN 1 .. v_n - 1 LOOP
    SELECT count(*) INTO v_rows FROM public.admin_update_staff_profile(v_ids[i], NULL, 'staff', NULL, NULL);
    IF v_rows <> 1 THEN
      RAISE EXCEPTION 'VERIFY demotion % of % returned % rows', i, v_n - 1, v_rows;
    END IF;
  END LOOP;
  RAISE NOTICE 'VERIFY demotions allowed while another administrator remained: %', v_n - 1;
  BEGIN
    PERFORM * FROM public.admin_update_staff_profile(v_ids[v_n], NULL, 'staff', NULL, NULL);
    RAISE NOTICE 'VERIFY BW001 FAILED (demote): the last active administrator could be demoted (rolled back)';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    RAISE NOTICE 'VERIFY BW001 result (demote): % %', v_state, v_msg;
  END;
  BEGIN
    PERFORM * FROM public.admin_update_staff_profile(v_ids[v_n], NULL, NULL, false, NULL);
    RAISE NOTICE 'VERIFY BW001 FAILED (deactivate): the last active administrator could be deactivated (rolled back)';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    RAISE NOTICE 'VERIFY BW001 result (deactivate): % %', v_state, v_msg;
  END;
END
$verify_bw001$;
RESET ROLE;
ROLLBACK TO SAVEPOINT verify_staff;
SELECT 'verify_staff_restored', jsonb_build_object(
  'active_admins', count(*) FILTER (WHERE role = 'admin' AND is_active),
  'active_staff', count(*) FILTER (WHERE role = 'staff' AND is_active),
  'inactive', count(*) FILTER (WHERE NOT is_active))
  FROM public.staff_profiles;
\endif

-- 3. W1 read paths (service_role, as the backend calls them).
\if :verify_w1_checks
SELECT s.id AS verify_admin FROM public.staff_profiles AS s
 WHERE s.role = 'admin' AND s.is_active ORDER BY s.created_at LIMIT 1 \gset
SET LOCAL ROLE service_role;
SELECT 'verify_w1_published', public.website_get_published();
SELECT 'verify_w1_documents', jsonb_build_object('type', jsonb_typeof(x.v),
  'size', CASE jsonb_typeof(x.v) WHEN 'array' THEN jsonb_array_length(x.v)
                                 WHEN 'object' THEN (SELECT count(*) FROM jsonb_object_keys(x.v)) END)
  FROM (SELECT public.website_admin_list_documents(:'verify_admin'::uuid) AS v) AS x;
RESET ROLE;
\endif

-- 4. anon cannot call the functions directly: each call must be refused
--    ("permission denied for function ..."), which the runner expects.
--    a. Migration A: the public submit function.
SET LOCAL ROLE anon;
SELECT 'verify_anon_submit', jsonb_build_object('result', r.submission_result)
  FROM public.submit_public_inquiry_idempotent(pg_catalog.gen_random_uuid(), 'Shared Verify', 'shared-verify@example.test', NULL,
    'General Inquiry', 'Shared verification (rolled back)', 'Shared verification message (rolled back).') AS r;
RESET ROLE;
--    b. W1: the published-content function.
\if :verify_w1_checks
SET LOCAL ROLE anon;
SELECT 'verify_anon_published', public.website_get_published();
RESET ROLE;
\endif

ROLLBACK;
