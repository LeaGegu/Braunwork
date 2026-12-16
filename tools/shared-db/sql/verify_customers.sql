-- Shared database stage: functional checks of Customers (Migration 1) that
-- change nothing (written 2026-12-16). Everything runs inside ONE
-- transaction that always ends in ROLLBACK; this file contains no COMMIT.
-- Uncommitted rows are never visible to other sessions. Output: "key|json"
-- lines with counts and yes/no answers only: never a name or an ID (the
-- IDs it uses stay in psql variables and are not printed). An error in one
-- check is reported (standard error) and the next check still runs
-- (ON_ERROR_ROLLBACK).
--
-- Each kind of person is tried the way the API presents them: the caller's
-- ID in request.jwt.claims and the API role (authenticated / anon /
-- service_role). Some statements are EXPECTED to be refused; the runner
-- compares the exact errors (judgeCustomersVerify in apply.mjs). The two
-- inquiries, the customer and the project it works on are made here and
-- rolled back with everything else; no existing row is read in detail or
-- changed.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

-- An active administrator; an active staff member who is not one, has
-- "manage inquiries" and no project access (there may be none); an active
-- staff member with neither (there may be none); an ID that belongs to nobody.
SELECT (SELECT s.id FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS vc_admin,
       (SELECT s.id FROM public.staff_profiles AS s WHERE s.role <> 'admin' AND s.is_active AND s.can_manage_inquiries
           AND NOT EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = s.id) ORDER BY s.created_at, s.id LIMIT 1) AS vc_inq_staff,
       (SELECT s.id FROM public.staff_profiles AS s WHERE s.role <> 'admin' AND s.is_active AND NOT s.can_manage_inquiries ORDER BY s.created_at, s.id LIMIT 1) AS vc_plain_staff,
       gen_random_uuid() AS vc_stranger \gset
SELECT 'vc_people', jsonb_build_object('admin', :{?vc_admin}, 'inquiry_staff', :{?vc_inq_staff}, 'plain_staff', :{?vc_plain_staff});

-- Two inquiries, made the way the public form makes them (service_role).
SET LOCAL ROLE service_role;
SELECT r.submitted_inquiry_id AS vc_inq1 FROM public.submit_public_inquiry_idempotent(gen_random_uuid(), 'Shared Verify Customer', 'shared-verify-customer@example.test',
  '0917 000 0000', 'General Inquiry', 'Shared verification C (rolled back)', 'Shared verification message (rolled back).') AS r \gset
SELECT r.submitted_inquiry_id AS vc_inq2 FROM public.submit_public_inquiry_idempotent(gen_random_uuid(), 'Shared Verify Customer 2', 'shared-verify-customer-2@example.test',
  NULL, 'General Inquiry', 'Shared verification C2 (rolled back)', 'Shared verification message (rolled back).') AS r \gset
RESET ROLE;
SELECT 'vc_inquiries', jsonb_build_object('made', :{?vc_inq1} AND :{?vc_inq2});

-- 1. The administrator: a customer with two contacts, linked to the first
--    inquiry in one go; a duplicate contact; a project from the inquiry;
--    archive and unarchive; nobody writes the history or deletes a customer.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vc_admin', 'role', 'authenticated')::text, true) AS claims \gset vc_quiet_
SET LOCAL ROLE authenticated;
SELECT public.customers_create('Shared verification customer (rolled back)', '', '', E'Rolled back.\nSecond line.',
  '[{"kind": "email", "value": "shared-verify-customer@example.test", "label": ""}, {"kind": "phone", "value": "0917 000 0000", "label": ""}]'::jsonb, :'vc_inq1') AS vc_customer \gset
SELECT 'vc_admin_create', jsonb_build_object(
  'customer', (SELECT count(*) FROM public.customers WHERE id = :'vc_customer' AND created_by = auth.uid() AND updated_by = auth.uid() AND NOT archived AND archived_at IS NULL),
  'contacts', (SELECT count(*) FROM public.customer_contacts WHERE customer_id = :'vc_customer'),
  'phone_matching_form', (SELECT bool_and(normalized = '639170000000') FROM public.customer_contacts WHERE customer_id = :'vc_customer' AND kind = 'phone'),
  'inquiry_linked', (SELECT count(*) FROM public.inquiries WHERE id = :'vc_inq1' AND customer_id = :'vc_customer'),
  'history', (SELECT count(*) FROM public.customer_activity WHERE customer_id = :'vc_customer' AND action = 'inquiry_linked' AND inquiry_id = :'vc_inq1' AND actor_user_id = auth.uid()));
INSERT INTO public.customer_contacts (customer_id, kind, value) VALUES (:'vc_customer', 'email', 'SHARED-VERIFY-CUSTOMER@example.test');   -- EXPECTED error 1: the same email within one customer
SELECT public.customers_create_project_from_inquiry(:'vc_inq1', 'Shared verification C (rolled back)', 'other', '', '', true) AS vc_project \gset
SELECT 'vc_admin_project', jsonb_build_object(
  'links', (SELECT count(*) FROM public.project_customer_links WHERE project_id = :'vc_project' AND customer_id = :'vc_customer' AND source_inquiry_id = :'vc_inq1' AND created_by = auth.uid()),
  'planning', (SELECT count(*) FROM public.projects WHERE id = :'vc_project' AND status = 'planning' AND created_by = auth.uid()),
  'history', (SELECT count(*) FROM public.customer_activity WHERE customer_id = :'vc_customer' AND action = 'project_linked' AND project_id = :'vc_project' AND actor_user_id = auth.uid()));
WITH a AS (UPDATE public.customers SET archived = true WHERE id = :'vc_customer' RETURNING archived_at IS NOT NULL AS stamped)
SELECT 'vc_admin_archive', jsonb_build_object('rows', count(*), 'stamped', bool_and(stamped)) FROM a;
UPDATE public.inquiries SET customer_id = :'vc_customer' WHERE id = :'vc_inq2';   -- EXPECTED error 2: an archived customer cannot be linked
WITH a AS (UPDATE public.customers SET archived = false WHERE id = :'vc_customer' RETURNING archived_at IS NULL AS cleared)
SELECT 'vc_admin_unarchive', jsonb_build_object('rows', count(*), 'cleared', bool_and(cleared)) FROM a;
INSERT INTO public.customer_activity (customer_id, action, inquiry_id, actor_name) VALUES (:'vc_customer', 'inquiry_linked', :'vc_inq2', 'Forged');   -- EXPECTED error 3: permission denied for table customer_activity
DELETE FROM public.customers WHERE id = :'vc_customer';   -- EXPECTED error 4: permission denied for table customers
RESET ROLE;

-- 2. A staff member with "manage inquiries" and no project access: sees the
--    customer, links the second inquiry; cannot change the project link.
\if :{?vc_inq_staff}
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vc_inq_staff', 'role', 'authenticated')::text, true) AS claims \gset vc_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vc_inquiry_staff_read', jsonb_build_object('customer', (SELECT count(*) FROM public.customers WHERE id = :'vc_customer'),
  'contacts', (SELECT count(*) FROM public.customer_contacts WHERE customer_id = :'vc_customer'),
  'project_links', (SELECT count(*) FROM public.project_customer_links WHERE project_id = :'vc_project'),
  'history', (SELECT count(*) FROM public.customer_activity WHERE customer_id = :'vc_customer'));
WITH l AS (UPDATE public.inquiries SET customer_id = :'vc_customer' WHERE id = :'vc_inq2' RETURNING id)
SELECT 'vc_inquiry_staff_link', jsonb_build_object('rows', count(*)) FROM l;
WITH x AS (UPDATE public.project_customer_links SET customer_id = NULL WHERE project_id = :'vc_project' RETURNING project_id)
SELECT 'vc_inquiry_staff_project_link', jsonb_build_object('rows', count(*)) FROM x;
RESET ROLE;
\endif

-- 3. A staff member with neither: sees nothing of the customers, cannot
--    create one or link an inquiry.
\if :{?vc_plain_staff}
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vc_plain_staff', 'role', 'authenticated')::text, true) AS claims \gset vc_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vc_plain_staff_read', jsonb_build_object('customers', (SELECT count(*) FROM public.customers), 'contacts', (SELECT count(*) FROM public.customer_contacts),
  'project_links', (SELECT count(*) FROM public.project_customer_links), 'history', (SELECT count(*) FROM public.customer_activity));
INSERT INTO public.customers (name) VALUES ('Shared verification (rolled back)');   -- EXPECTED error 5: row-level security, customers
WITH l AS (UPDATE public.inquiries SET customer_id = NULL WHERE id = :'vc_inq1' RETURNING id)
SELECT 'vc_plain_staff_unlink', jsonb_build_object('rows', count(*)) FROM l;
RESET ROLE;
\endif

-- 4. A signed-in account that is not staff: sees nothing, cannot create.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vc_stranger', 'role', 'authenticated')::text, true) AS claims \gset vc_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vc_stranger_read', jsonb_build_object('customers', (SELECT count(*) FROM public.customers), 'contacts', (SELECT count(*) FROM public.customer_contacts),
  'project_links', (SELECT count(*) FROM public.project_customer_links), 'history', (SELECT count(*) FROM public.customer_activity));
INSERT INTO public.customers (name) VALUES ('Shared verification (rolled back)');   -- EXPECTED error 6: row-level security, customers
RESET ROLE;

-- 5. Without a sign-in (anon): the tables and the functions are closed.
SET LOCAL ROLE anon;
SELECT 'vc_anon_read', jsonb_build_object('rows', count(*)) FROM public.customers;   -- EXPECTED error 7: permission denied for table customers
SELECT 'vc_anon_create', jsonb_build_object('made', public.customers_create('x', '', '', '', '[]'::jsonb, NULL) IS NOT NULL);   -- EXPECTED error 8: permission denied for function customers_create
RESET ROLE;

-- 6. The service key (the public website, through the backend): nothing of
--    the customers; the published projects still carry only their seven
--    public fields.
SET LOCAL ROLE service_role;
SELECT 'vc_service_read', jsonb_build_object('rows', count(*)) FROM public.customers;   -- EXPECTED error 9: permission denied for table customers
SELECT 'vc_service_history', jsonb_build_object('rows', count(*)) FROM public.customer_activity;   -- EXPECTED error 10: permission denied for table customer_activity
SELECT 'vc_service_create', jsonb_build_object('made', public.customers_create('x', '', '', '', '[]'::jsonb, NULL) IS NOT NULL);   -- EXPECTED error 11: permission denied for function customers_create
SELECT 'vc_service_published', jsonb_build_object('only_public_fields', coalesce(bool_and(NOT EXISTS (SELECT 1 FROM jsonb_object_keys(p.content) AS k
  WHERE k NOT IN ('title', 'description', 'category', 'location', 'year', 'cover_photo_id', 'photo_ids'))), true))
  FROM public.project_published AS p;
RESET ROLE;

-- What exists inside this transaction, seen as the database owner (only
-- the rows made here are counted).
SELECT 'vc_rows_inside', jsonb_build_object('customer', (SELECT count(*) FROM public.customers WHERE id = :'vc_customer'),
  'contacts', (SELECT count(*) FROM public.customer_contacts WHERE customer_id = :'vc_customer'),
  'project_links', (SELECT count(*) FROM public.project_customer_links WHERE customer_id = :'vc_customer'),
  'history', (SELECT count(*) FROM public.customer_activity WHERE customer_id = :'vc_customer'),
  'linked_inquiries', (SELECT count(*) FROM public.inquiries WHERE customer_id = :'vc_customer'));

ROLLBACK;
