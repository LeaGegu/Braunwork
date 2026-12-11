-- Shared database stage, last phase: functional checks that change nothing
-- (written 2026-12-11). Everything runs inside ONE transaction that always
-- ends in ROLLBACK; this file contains no COMMIT. Uncommitted rows are never
-- visible to other sessions, so no e-mail is queued for real and nothing is
-- published. Output: "key|json" lines (results only; no names or e-mail
-- addresses of real people). An error in one check is reported (standard
-- error) and the next check still runs (ON_ERROR_ROLLBACK).
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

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

-- 2. Last-administrator rule (the fix). Exercised only when exactly one
--    active administrator exists: demoting that person must fail with BW001
--    (the call raises before it changes anything; the transaction is rolled
--    back in any case). With two or more active administrators the call
--    would legitimately succeed, so it is not made.
DO $verify_bw001$
DECLARE
  v_n integer;
  v_id uuid;
  v_state text;
  v_msg text;
BEGIN
  SELECT count(*) INTO v_n FROM public.staff_profiles WHERE role = 'admin' AND is_active;
  IF v_n <> 1 THEN
    RAISE NOTICE 'VERIFY BW001 not exercised: % active administrators', v_n;
    RETURN;
  END IF;
  SELECT id INTO v_id FROM public.staff_profiles WHERE role = 'admin' AND is_active;
  BEGIN
    PERFORM * FROM public.admin_update_staff_profile(v_id, NULL, 'staff', NULL, NULL);
    RAISE NOTICE 'VERIFY BW001 FAILED: the last active administrator could be demoted (rolled back)';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    RAISE NOTICE 'VERIFY BW001 result: % %', v_state, v_msg;
  END;
END
$verify_bw001$;

-- 3. W1 read paths (service_role, as the backend calls them).
SELECT s.id AS verify_admin FROM public.staff_profiles AS s
 WHERE s.role = 'admin' AND s.is_active ORDER BY s.created_at LIMIT 1 \gset
SET LOCAL ROLE service_role;
SELECT 'verify_w1_published', public.website_get_published();
SELECT 'verify_w1_documents', jsonb_build_object('type', jsonb_typeof(x.v),
  'size', CASE jsonb_typeof(x.v) WHEN 'array' THEN jsonb_array_length(x.v)
                                 WHEN 'object' THEN (SELECT count(*) FROM jsonb_object_keys(x.v)) END)
  FROM (SELECT public.website_admin_list_documents(:'verify_admin'::uuid) AS v) AS x;
RESET ROLE;

-- 4. anon cannot call the W1 or Migration A functions directly.
SET LOCAL ROLE anon;
SELECT 'verify_anon_published', public.website_get_published();
RESET ROLE;

ROLLBACK;
