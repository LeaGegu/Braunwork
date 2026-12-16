-- A1 rollback: takes the activity history (backend/sql/a1_activity_log.sql)
-- out again. Written 2026-12-16. PROPOSED / NOT APPROVED. Never run by the
-- application. Running it on the shared database needs the owner's own
-- approval, separately from A1.
--
-- It REFUSES to run once ANY activity record exists. The history is kept
-- for good and this script never deletes it. Once records exist, the way
-- back is a forward fix with a new, separately reviewed migration.
--
-- What it removes: the six activity triggers on staff_profiles,
-- project_editors, projects, project_published, customers and
-- customer_contacts; the table public.activity_log (empty) with its two
-- guard triggers; the read function public.activity_list and the nine
-- functions in braunwork_private. Nothing else: everything it removes was
-- added by A1. W1's website events and the inquiry history are only read
-- by A1 and stay untouched. It has to run BEFORE a W1, P1, P2 or C1
-- rollback.

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE
  v_rows bigint;
BEGIN
  IF to_regclass('public.activity_log') IS NULL
     OR to_regprocedure('public.activity_list(text, integer, integer)') IS NULL THEN
    RAISE EXCEPTION 'A1 rollback refused: A1 is not (completely) applied here.';
  END IF;
  -- Nobody may record an action between this check and the drop.
  LOCK TABLE public.activity_log, public.staff_profiles, public.project_editors, public.projects,
             public.project_published, public.customers, public.customer_contacts IN SHARE ROW EXCLUSIVE MODE;
  SELECT pg_catalog.count(*) INTO v_rows FROM public.activity_log;
  IF v_rows > 0 THEN
    RAISE EXCEPTION 'A1 rollback refused: % activity record(s) are stored. This script never deletes them.', v_rows;
  END IF;
END
$pre$;

DROP FUNCTION public.activity_list(text, integer, integer);
DROP TRIGGER activity_customer_contacts_record ON public.customer_contacts;
DROP TRIGGER activity_customers_record ON public.customers;
DROP TRIGGER activity_project_published_record ON public.project_published;
DROP TRIGGER activity_projects_record ON public.projects;
DROP TRIGGER activity_project_editors_record ON public.project_editors;
DROP TRIGGER activity_staff_record ON public.staff_profiles;
DROP TABLE public.activity_log;
DROP FUNCTION braunwork_private.activity_customer_contacts_record();
DROP FUNCTION braunwork_private.activity_customers_record();
DROP FUNCTION braunwork_private.activity_project_published_record();
DROP FUNCTION braunwork_private.activity_projects_record();
DROP FUNCTION braunwork_private.activity_project_editors_record();
DROP FUNCTION braunwork_private.activity_staff_record();
DROP FUNCTION braunwork_private.activity_add(text, text, text, text, jsonb);
DROP FUNCTION braunwork_private.activity_actor();
DROP FUNCTION braunwork_private.activity_log_guard();

DO $post$
BEGIN
  IF to_regclass('public.activity_log') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
                 WHERE n.nspname IN ('braunwork_private', 'public') AND p.proname LIKE 'activity\_%')
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_trigger AS t WHERE NOT t.tgisinternal AND t.tgname LIKE 'activity\_%') THEN
    RAISE EXCEPTION 'A1 rollback post-check failed: something of A1 is still there.';
  END IF;
END
$post$;

NOTIFY pgrst, 'reload schema';

COMMIT;   -- ROLLBACK; for a dry run
