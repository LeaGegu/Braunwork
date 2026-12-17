-- Shared database stage: functional checks of the inquiry email change
-- (M2) that change nothing (written 2026-12-17). Everything runs inside ONE
-- transaction that always ends in ROLLBACK; this file contains no COMMIT.
-- Uncommitted rows are never visible to other sessions. Output: "key|json"
-- lines with counts and yes/no answers only: never a name, an address or
-- an ID (the IDs it uses stay in psql variables and are not printed). An
-- error in one check is reported (standard error) and the next check still
-- runs (ON_ERROR_ROLLBACK).
--
-- Each kind of caller is tried the way the API presents them: the caller's
-- ID in request.jwt.claims and the API role (authenticated / anon /
-- service_role). Some statements are EXPECTED to be refused; the runner
-- compares the exact errors (judgeM2Verify in apply.mjs). It works on a
-- public inquiry it submits itself (fake example.test address, rolled back
-- with everything else); it never touches an existing inquiry, message,
-- confirmation job or notice, and calls no claim function (those would
-- pick up real queued work).
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

-- An active administrator; an active staff member who is not one (there
-- may be none); a fresh reply code and one that belongs to nobody.
SELECT (SELECT s.id FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS vm_admin,
       (SELECT s.id FROM public.staff_profiles AS s WHERE s.role <> 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS vm_staff,
       encode(sha256(convert_to(pg_catalog.gen_random_uuid()::text, 'UTF8')), 'hex') AS vm_code,
       encode(sha256(convert_to(pg_catalog.gen_random_uuid()::text, 'UTF8')), 'hex') AS vm_unknown_code,
       pg_catalog.gen_random_uuid() AS vm_sid,
       pg_catalog.gen_random_uuid() AS vm_request \gset
SELECT 'vm_people', jsonb_build_object('admin', :{?vm_admin}, 'staff', :{?vm_staff});
-- Rows that already have a value in a new column (before this check; designed: none).
SELECT 'vm_existing', jsonb_build_object(
  'messages', (SELECT count(*) FROM public.inquiry_messages WHERE provider IS NOT NULL OR rfc_message_id IS NOT NULL),
  'attachments', (SELECT count(*) FROM public.inquiry_attachments WHERE provider_attachment_id IS NOT NULL),
  'jobs', (SELECT count(*) FROM braunwork_private.inquiry_confirmation_emails WHERE provider IS NOT NULL));

-- 1. A public inquiry, as the backend submits it (service key).
SET LOCAL ROLE service_role;
SELECT r.submitted_inquiry_id AS vm_inquiry
  FROM public.submit_public_inquiry_idempotent(:'vm_sid'::uuid, 'Shared Verify M2', 'shared-verify-m2@example.test', NULL,
    'General Inquiry', 'Shared verification M2 (rolled back)', 'Shared verification message (rolled back).') AS r \gset
RESET ROLE;

-- 2. Its reply code (service key only).
SELECT set_config('request.jwt.claims', '{"role": "service_role"}', true) AS claims \gset vm_quiet_
SET LOCAL ROLE service_role;
SELECT 'vm_register', jsonb_build_object('done', count(*) = 1) FROM (SELECT public.register_inquiry_reply_code(:'vm_inquiry', :'vm_code')) AS x;
RESET ROLE;
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vm_admin', 'role', 'authenticated')::text, true) AS claims \gset vm_quiet_
SET LOCAL ROLE authenticated;
SELECT public.register_inquiry_reply_code(:'vm_inquiry', :'vm_code');   -- EXPECTED error 1: permission denied for function register_inquiry_reply_code
RESET ROLE;

-- 3. Two received emails (service key): one from the inquiry's address to
--    its code (attached to it), one to a code nobody has (held).
SELECT set_config('request.jwt.claims', '{"role": "service_role"}', true) AS claims \gset vm_quiet_
SET LOCAL ROLE service_role;
SELECT r.inbound_status AS vm_status1, r.inbound_inquiry_id AS vm_inquiry1, r.inbound_message_id AS vm_message1, r.is_new AS vm_new1
  FROM public.record_inbound_email('vm-shared-verify-1', now(), 'Shared-Verify-M2@Example.test', :'vm_code', 'Re: Shared verification M2 (rolled back)',
    'Shared verification reply (rolled back).', NULL, '<shared-verify-m2-1@example.test>', NULL, 'pass', 'pass', 'pass', '[]'::jsonb) AS r \gset
SELECT r.inbound_status AS vm_status2, r.inbound_id AS vm_held, r.inbound_inquiry_id IS NULL AS vm_no_inquiry2
  FROM public.record_inbound_email('vm-shared-verify-2', now(), 'stranger-m2@example.test', :'vm_unknown_code', 'Hello (rolled back)',
    'Shared verification (rolled back).', NULL, NULL, NULL, 'pass', 'pass', 'pass', '[]'::jsonb) AS r \gset
RESET ROLE;
SELECT 'vm_received', jsonb_build_object(
  'attached', :'vm_status1' = 'attached', 'new', :'vm_new1'::boolean, 'its_inquiry', :'vm_inquiry1' = :'vm_inquiry',
  'held', :'vm_status2' = 'held', 'held_without_inquiry', :'vm_no_inquiry2'::boolean,
  'held_reason', (SELECT e.hold_reason FROM public.inbound_emails AS e WHERE e.id = :'vm_held'),
  'message_resend', (SELECT m.provider = 'resend' AND m.message_type = 'inbound' AND m.inquiry_id = :'vm_inquiry'
                       AND m.rfc_message_id = '<shared-verify-m2-1@example.test>' FROM public.inquiry_messages AS m WHERE m.id = :'vm_message1'));

-- 4. Who may see received emails: the administrator (both); a staff
--    member who is not one (none); anonymous visitors (refused).
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vm_admin', 'role', 'authenticated')::text, true) AS claims \gset vm_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vm_admin_reads', jsonb_build_object('rows', count(*)) FROM public.inbound_emails WHERE provider_email_id IN ('vm-shared-verify-1', 'vm-shared-verify-2');
RESET ROLE;
\if :{?vm_staff}
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vm_staff', 'role', 'authenticated')::text, true) AS claims \gset vm_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vm_staff_reads', jsonb_build_object('rows', count(*)) FROM public.inbound_emails WHERE provider_email_id IN ('vm-shared-verify-1', 'vm-shared-verify-2');
SELECT public.decide_held_inbound_email(:'vm_held', 'reject', NULL);   -- EXPECTED error (only with a staff member): Administrator access is required
RESET ROLE;
\endif
SELECT set_config('request.jwt.claims', '{"role": "anon"}', true) AS claims \gset vm_quiet_
SET LOCAL ROLE anon;
SELECT count(*) FROM public.inbound_emails;   -- EXPECTED error 2: permission denied for table inbound_emails
RESET ROLE;

-- 5. The administrator rejects the held email; deciding again is refused.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vm_admin', 'role', 'authenticated')::text, true) AS claims \gset vm_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vm_reject', jsonb_build_object('no_message', public.decide_held_inbound_email(:'vm_held', 'reject', NULL) IS NULL);
SELECT public.decide_held_inbound_email(:'vm_held', 'reject', NULL);   -- EXPECTED error 3: This email was already decided
RESET ROLE;

-- 6. A delivery event (service key): stored once; the administrator (an
--    inquiry manager) reads it.
SELECT set_config('request.jwt.claims', '{"role": "service_role"}', true) AS claims \gset vm_quiet_
SET LOCAL ROLE service_role;
SELECT 'vm_event', jsonb_build_object('first', public.record_email_delivery_event('vm-shared-verify-evt', 'vm-shared-verify-msg', 'delivered', now()));
SELECT 'vm_event_again', jsonb_build_object('second', public.record_email_delivery_event('vm-shared-verify-evt', 'vm-shared-verify-msg', 'delivered', now()));
RESET ROLE;
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vm_admin', 'role', 'authenticated')::text, true) AS claims \gset vm_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vm_admin_events', jsonb_build_object('rows', count(*)) FROM public.email_delivery_events WHERE event_id = 'vm-shared-verify-evt';

-- 7. A staff reply to the received email: reserved by the administrator
--    with their own sign-in (threaded on its Message-ID), confirmed by the
--    service key; anonymous visitors cannot reserve one.
SELECT 'vm_reserve', jsonb_build_object('status', r.request_status, 'new', r.is_new)
  FROM public.reserve_email_reply(:'vm_request', :'vm_inquiry', :'vm_message1', repeat('0', 64), 'inquiries@mail.example.test',
    'shared-verify-m2@example.test', 'Re: Shared verification M2 (rolled back)', 'Shared verification answer (rolled back).',
    '<shared-verify-m2-1@example.test>', NULL) AS r;
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"role": "service_role"}', true) AS claims \gset vm_quiet_
SET LOCAL ROLE service_role;
SELECT public.complete_email_reply(:'vm_admin', :'vm_request', 'vm-shared-verify-sent', now()) AS vm_sent_message \gset
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"role": "anon"}', true) AS claims \gset vm_quiet_
SET LOCAL ROLE anon;
SELECT count(*) FROM public.reserve_email_reply(pg_catalog.gen_random_uuid(), :'vm_inquiry', NULL, repeat('0', 64), 'inquiries@mail.example.test',
  'shared-verify-m2@example.test', 'Hello', 'Hello', NULL, NULL);   -- EXPECTED error 4: permission denied for function reserve_email_reply
RESET ROLE;
SELECT set_config('request.jwt.claims', '', true) AS claims \gset vm_quiet_

-- What was stored inside this transaction, seen as the tables' owner.
SELECT 'vm_stored', jsonb_build_object(
  'inbound_messages', count(*) FILTER (WHERE m.message_type = 'inbound' AND m.provider = 'resend'),
  'outbound_messages', count(*) FILTER (WHERE m.message_type = 'outbound' AND m.provider = 'resend' AND m.provider_message_id = 'vm-shared-verify-sent'
                                         AND m.id::text = :'vm_sent_message'),
  'attempt_sent', (SELECT a.status = 'sent' FROM public.email_reply_attempts AS a WHERE a.request_id = :'vm_request'),
  'rejected', (SELECT e.status = 'rejected' AND e.decided_by = :'vm_admin' FROM public.inbound_emails AS e WHERE e.id = :'vm_held'))
  FROM public.inquiry_messages AS m WHERE m.inquiry_id = :'vm_inquiry';

ROLLBACK;
