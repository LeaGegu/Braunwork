-- Rollback of P6 (backend/sql/p6_project_order.sql): takes the order of
-- the projects on the public website out again. Written 2026-12-27.
-- PROPOSED / NOT APPROVED: never run on the shared database without the
-- owner's approval. One transaction; a dry run changes the last line to
-- ROLLBACK.
--
-- It puts back exactly the state before P6:
--   * public.project_website_order removed, with its one row, its trigger,
--     its three policies and its rights;
--   * braunwork_private.project_order_stamp() removed.
-- It refuses while an order is stored (the list of the one row is not
-- empty): that order would be lost. Save an empty order first ("Website
-- order" in Project Management: remove every project from the ones shown
-- first, then Save order); the website then shows the newest first again,
-- which is also what it shows once the table is gone.
--
-- Nothing else is touched: no project, draft, published copy, photo or
-- film. It has no place among the other rollbacks, except that a rollback
-- of P2 (the project website side) needs this one first.

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE
  v_proc  oid := to_regprocedure('braunwork_private.project_order_stamp()');
  v_table oid := to_regclass('public.project_website_order');
BEGIN
  IF v_proc IS NULL OR v_table IS NULL THEN
    RAISE EXCEPTION 'P6 rollback refused: P6 is not applied here (no order table or no function).';
  END IF;
  IF NOT (SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'P6 rollback refused: the role running this script cannot see every stored row.';
  END IF;
  IF (SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc)
     IS DISTINCT FROM '746e059766c48f78d6c9e10be4f982f5' THEN
    RAISE EXCEPTION 'P6 rollback refused: braunwork_private.project_order_stamp() does not have its P6 text.';
  END IF;
  -- The function serves the order table and nothing else.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger AS t WHERE t.tgfoid = v_proc AND t.tgrelid <> v_table) THEN
    RAISE EXCEPTION 'P6 rollback refused: braunwork_private.project_order_stamp() is used by another table.';
  END IF;
  -- No one may save an order between this check and the end.
  LOCK TABLE public.project_website_order IN SHARE ROW EXCLUSIVE MODE;
  IF (SELECT pg_catalog.count(*) FROM public.project_website_order) <> 1
     OR EXISTS (SELECT 1 FROM public.project_website_order AS o WHERE o.slugs IS DISTINCT FROM '{}'::text[]) THEN
    RAISE EXCEPTION 'P6 rollback refused: an order of the projects is stored (save an empty order first).';
  END IF;
  -- Fingerprints of everything else, compared at the end.
  PERFORM pg_catalog.set_config('braunwork.p6r_before', pg_catalog.concat_ws('/',
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s|%s', p.oid, p.proname, p.proowner, p.proacl, p.proconfig, p.prosecdef, pg_catalog.md5(p.prosrc)), E'\n' ORDER BY p.oid))
         FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND p.oid <> v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s', t.oid, t.tgrelid, t.tgname, t.tgfoid, t.tgtype, t.tgenabled), E'\n' ORDER BY t.oid))
         FROM pg_catalog.pg_trigger AS t
        WHERE NOT t.tgisinternal
          AND t.tgrelid IN ('public.projects'::regclass, 'public.project_photos'::regclass, 'public.project_website'::regclass, 'public.project_published'::regclass)),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s|%s', pol.oid, pol.polrelid, pol.polname, pol.polcmd, pol.polroles,
                pg_catalog.pg_get_expr(pol.polqual, pol.polrelid), pg_catalog.pg_get_expr(pol.polwithcheck, pol.polrelid)), E'\n' ORDER BY pol.oid))
         FROM pg_catalog.pg_policy AS pol WHERE pol.polrelid <> v_table),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s', c.oid, c.relname, c.relowner, c.relacl, c.relrowsecurity, c.relforcerowsecurity), E'\n' ORDER BY c.oid))
         FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND c.oid <> v_table),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s', a.attrelid, a.attname, a.attacl), E'\n' ORDER BY a.attrelid, a.attnum))
         FROM pg_catalog.pg_attribute AS a JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.attnum > 0 AND NOT a.attisdropped
          AND c.oid <> v_table)), true);
END
$pre$;

-- The order, with its one row, its trigger, its policies and its rights;
-- then the function that only its trigger used.
DROP TABLE public.project_website_order;
DROP FUNCTION braunwork_private.project_order_stamp();

DO $post$
DECLARE
  v_after text;
BEGIN
  IF to_regclass('public.project_website_order') IS NOT NULL
     OR to_regprocedure('braunwork_private.project_order_stamp()') IS NOT NULL THEN
    RAISE EXCEPTION 'P6 rollback post-check failed: the order table or its function is still there.';
  END IF;
  v_after := pg_catalog.concat_ws('/',
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s|%s', p.oid, p.proname, p.proowner, p.proacl, p.proconfig, p.prosecdef, pg_catalog.md5(p.prosrc)), E'\n' ORDER BY p.oid))
         FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'braunwork_private')),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s', t.oid, t.tgrelid, t.tgname, t.tgfoid, t.tgtype, t.tgenabled), E'\n' ORDER BY t.oid))
         FROM pg_catalog.pg_trigger AS t
        WHERE NOT t.tgisinternal
          AND t.tgrelid IN ('public.projects'::regclass, 'public.project_photos'::regclass, 'public.project_website'::regclass, 'public.project_published'::regclass)),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s|%s', pol.oid, pol.polrelid, pol.polname, pol.polcmd, pol.polroles,
                pg_catalog.pg_get_expr(pol.polqual, pol.polrelid), pg_catalog.pg_get_expr(pol.polwithcheck, pol.polrelid)), E'\n' ORDER BY pol.oid))
         FROM pg_catalog.pg_policy AS pol),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s', c.oid, c.relname, c.relowner, c.relacl, c.relrowsecurity, c.relforcerowsecurity), E'\n' ORDER BY c.oid))
         FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('r', 'p', 'v', 'm', 'f')),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s', a.attrelid, a.attname, a.attacl), E'\n' ORDER BY a.attrelid, a.attnum))
         FROM pg_catalog.pg_attribute AS a JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.attnum > 0 AND NOT a.attisdropped));
  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.p6r_before') THEN
    RAISE EXCEPTION 'P6 rollback post-check failed: something other than the order table and its function changed.';
  END IF;
END
$post$;

-- Tell the API layer (PostgREST) that the table is gone when this commits.
NOTIFY pgrst, 'reload schema';

COMMIT;   -- ROLLBACK; for a dry run
