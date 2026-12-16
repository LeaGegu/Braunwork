-- C1 rollback: takes Customers (backend/sql/c1_customers.sql) out again.
-- Written 2026-12-16. PROPOSED / NOT APPROVED. Never run by the
-- application. Running it on the shared database needs the owner's own
-- approval, separately from C1.
--
-- It REFUSES to run while ANY customer information exists: a customer
-- (archived ones too), a contact, an inquiry linked to a customer, a
-- project link or a history row. That is company work, and this script
-- never deletes it. Once real customers exist, the way back is not this
-- script but a forward fix: switch the backend setting CUSTOMERS_ENABLED
-- off (the admin pages and routes then stop using these tables at once,
-- nothing is lost), then correct the problem with a new, separately
-- reviewed migration.
--
-- What it removes: the four tables (empty), their policies and triggers;
-- the column public.inquiries.customer_id (empty for every inquiry), its
-- index, its grant and its two triggers; the seven trigger functions and
-- the two public functions. Nothing else: everything it removes was added
-- by C1. Inquiries, projects, the website and every stored row are not
-- touched. It has to run BEFORE a P2 or P1 rollback (C1 refers to them).

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE
  v_customers bigint;
  v_contacts  bigint;
  v_links     bigint;
  v_history   bigint;
  v_inquiries bigint;
BEGIN
  IF to_regclass('public.customers') IS NULL OR to_regclass('public.customer_contacts') IS NULL
     OR to_regclass('public.project_customer_links') IS NULL OR to_regclass('public.customer_activity') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
                     WHERE attrelid = 'public.inquiries'::regclass AND attname = 'customer_id' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'C1 rollback refused: Customers is not (completely) applied here.';
  END IF;
  -- Nobody may add a customer or a link between this check and the drop.
  LOCK TABLE public.customers, public.customer_contacts, public.project_customer_links,
             public.customer_activity, public.inquiries IN ACCESS EXCLUSIVE MODE;
  SELECT pg_catalog.count(*) INTO v_customers FROM public.customers;
  SELECT pg_catalog.count(*) INTO v_contacts FROM public.customer_contacts;
  SELECT pg_catalog.count(*) INTO v_links FROM public.project_customer_links;
  SELECT pg_catalog.count(*) INTO v_history FROM public.customer_activity;
  SELECT pg_catalog.count(*) INTO v_inquiries FROM public.inquiries WHERE customer_id IS NOT NULL;
  IF v_customers > 0 OR v_contacts > 0 OR v_links > 0 OR v_history > 0 OR v_inquiries > 0 THEN
    RAISE EXCEPTION 'C1 rollback refused: % customer(s), % contact(s), % project link(s), % history row(s) and % linked inquiry(ies) are stored. This script never deletes them.',
      v_customers, v_contacts, v_links, v_history, v_inquiries;
  END IF;
END
$pre$;

DROP FUNCTION public.customers_create_project_from_inquiry(uuid, text, text, text, text, boolean);
DROP FUNCTION public.customers_create(text, text, text, text, jsonb, uuid);
DROP TRIGGER inquiries_customer_link_log ON public.inquiries;
DROP TRIGGER inquiries_customer_link_guard ON public.inquiries;
DROP TABLE public.customer_activity;
DROP TABLE public.project_customer_links;
ALTER TABLE public.inquiries DROP COLUMN customer_id;
DROP TABLE public.customer_contacts;
DROP TABLE public.customers;
DROP FUNCTION braunwork_private.customers_log_project_link();
DROP FUNCTION braunwork_private.customers_log_inquiry_link();
DROP FUNCTION braunwork_private.customers_project_link_guard();
DROP FUNCTION braunwork_private.customers_inquiry_link_guard();
DROP FUNCTION braunwork_private.customers_contact_limit();
DROP FUNCTION braunwork_private.customers_contact_stamp();
DROP FUNCTION braunwork_private.customers_stamp();

DO $post$
BEGIN
  IF to_regclass('public.customers') IS NOT NULL OR to_regclass('public.customer_contacts') IS NOT NULL
     OR to_regclass('public.project_customer_links') IS NOT NULL OR to_regclass('public.customer_activity') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
                 WHERE attrelid = 'public.inquiries'::regclass AND attname = 'customer_id' AND NOT attisdropped)
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
                 WHERE n.nspname IN ('braunwork_private', 'public') AND p.proname LIKE 'customers\_%')
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_trigger AS t
                 WHERE t.tgrelid = 'public.inquiries'::regclass AND t.tgname LIKE 'inquiries\_customer\_%') THEN
    RAISE EXCEPTION 'C1 rollback post-check failed: something of Customers is still there.';
  END IF;
END
$post$;

NOTIFY pgrst, 'reload schema';

COMMIT;   -- ROLLBACK; for a dry run
