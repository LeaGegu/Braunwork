-- P6: the order of the projects on the public website
-- Written 2026-12-27. PROPOSED / NOT APPROVED: needs the owner's approval
-- before it runs on the shared database (tools/shared-db/apply.mjs, phases
-- P34 and P35). Never run by the application. One transaction; a dry run
-- changes the last line to ROLLBACK.
--
-- Why: the public website shows the published projects newest first (by
-- when each was published). An administrator should be able to say which
-- projects visitors see first. The order is one small list, kept in a table
-- of its own, so that no project, draft or published copy is touched.
--
-- It adds two things and changes nothing that exists:
--
--   1. A new table public.project_website_order with exactly ONE row:
--        id          always true (the key; a CHECK allows no other value,
--                    so there can never be a second row)
--        slugs       the public addresses (slugs) of the projects to show
--                    first, in that order. Empty: newest first, as today.
--        updated_by  filled in by the database: the person who saved it
--        updated_at  filled in by the database
--      The row is created here, with an empty list. Every published
--      project that the list does not name follows the named ones, newest
--      first; a name of a project that is no longer published is skipped by
--      the backend. The highlights of the first screen (Website Management,
--      Home) are a separate thing and are not touched.
--        * Row-level security enabled and forced; three policies:
--          active staff see the row (the rule of "Active staff can view
--          published projects"); the public website's own login
--          (service_role) reads it (the rule of "The public website reads
--          published projects"); administrators change it (the rule of
--          "Administrators can publish project changes"). Nobody adds or
--          removes a row: no policy and no right for that.
--        * Rights: authenticated may SELECT, and UPDATE only the column
--          slugs. service_role may SELECT only the column slugs (the list
--          is public anyway: it is the order visitors see). Nothing for
--          anon or braunwork_function_owner.
--
--   2. A new trigger function braunwork_private.project_order_stamp() and
--      its one trigger on the new table (BEFORE INSERT OR UPDATE). It runs
--      with the rights of the person making the change (SECURITY INVOKER,
--      empty search path, no EXECUTE right for anyone) and calls nothing
--      else in braunwork_private. On every save it
--        * keeps id true and stamps updated_by and updated_at;
--        * refuses (23514) a list that is missing, has more than one
--          dimension, does not start at 1, has more than 200 entries, an
--          empty entry, an entry longer than 80 characters or not shaped
--          like a public address (^[a-z0-9]+(-[a-z0-9]+)*$), or the same
--          entry twice;
--        * refuses (BWORD) a list that names something that is not a
--          published project at that moment.
--      The limits are the same as in shared/projectOrderSpec.js (a test
--      compares the two).
--
-- What does not change
--   * Every stored row of every existing table. Nothing is rewritten,
--     seeded or deleted outside the new table.
--   * Every existing function, trigger, table, policy, right, role and
--     membership. In particular public.project_published keeps its rights:
--     the service role still reads only slug, content and published_at.
--   * What visitors see: the list starts empty, which is today's order.
--   * The Activity history (A1): it has no trigger on the new table, so a
--     change of the order is not listed there; the row itself says who
--     saved it last and when.
--
-- Safeguards in this file: a preflight (Projects and the project website
-- side are applied; nothing of P6 exists yet); a self-test of the new
-- function on a temporary table inside this transaction (it reads the
-- addresses of up to two published projects and writes no real row);
-- post-checks of the new table, its one row, its rules and rights, the new
-- function, and of fingerprints of everything else taken before the change.
-- Any failure undoes everything.
--
-- Rollback: backend/sql/p6_project_order_rollback.sql (possible only while
-- the stored list is empty).

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- Preflight: the expected starting state, or nothing happens.
-- ---------------------------------------------------------------------------
DO $pre$
BEGIN
  IF to_regclass('public.project_website') IS NULL OR to_regclass('public.project_published') IS NULL
     OR to_regclass('public.projects') IS NULL OR to_regclass('public.project_photos') IS NULL
     OR to_regclass('public.staff_profiles') IS NULL
     OR to_regprocedure('braunwork_private.project_website_publish()') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'P6 preflight failed: Projects (P1) and the project website side (P2) are not applied here.';
  END IF;
  -- This script must see every stored row (the tables have forced
  -- row-level security), or its checks of the stored rows would mean nothing.
  IF NOT (SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'P6 preflight failed: the role running this script cannot see every stored row.';
  END IF;
  IF to_regclass('public.project_website_order') IS NOT NULL THEN
    RAISE EXCEPTION 'P6 preflight failed: public.project_website_order exists already.';
  END IF;
  IF to_regprocedure('braunwork_private.project_order_stamp()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
                 WHERE n.nspname IN ('public', 'braunwork_private') AND p.proname = 'project_order_stamp') THEN
    RAISE EXCEPTION 'P6 preflight failed: a function project_order_stamp exists already.';
  END IF;
  IF (SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = 'public.project_published'::regclass)
     <> (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'P6 preflight failed: the project tables are not owned by the role running this script.';
  END IF;
  -- The three rules the new policies copy must be there.
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_policy AS p
       WHERE p.polrelid = 'public.project_published'::regclass
         AND p.polname IN ('Active staff can view published projects', 'The public website reads published projects',
                           'Administrators can publish project changes')) <> 3 THEN
    RAISE EXCEPTION 'P6 preflight failed: the policies of public.project_published are not the ones of P2.';
  END IF;
  -- Fingerprints of everything around the change, compared at the end:
  -- every function; the triggers of the project tables; every policy; the
  -- owner, row-level security and rights of every table and of its columns.
  PERFORM pg_catalog.set_config('braunwork.p6_before', pg_catalog.concat_ws('/',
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
        WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.attnum > 0 AND NOT a.attisdropped)), true);
END
$pre$;

-- ---------------------------------------------------------------------------
-- 1. The check of every save. It runs with the rights of the person making
--    the change (SECURITY INVOKER) and calls nothing else in
--    braunwork_private. Reading the published projects runs with those
--    rights too: an administrator is active staff and may see every one.
-- ---------------------------------------------------------------------------
CREATE FUNCTION braunwork_private.project_order_stamp()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  NEW.id := true;
  NEW.updated_by := auth.uid();
  NEW.updated_at := pg_catalog.clock_timestamp();

  -- The shape of the list: at most 200 different public addresses.
  IF NEW.slugs IS NULL
     OR COALESCE(pg_catalog.array_ndims(NEW.slugs), 1) <> 1
     OR COALESCE(pg_catalog.array_lower(NEW.slugs, 1), 1) <> 1
     OR pg_catalog.cardinality(NEW.slugs) > 200
     OR EXISTS (SELECT 1 FROM pg_catalog.unnest(NEW.slugs) AS s(slug)
                 WHERE s.slug IS NULL
                    OR pg_catalog.char_length(s.slug) > 80
                    OR s.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$')
     OR (SELECT pg_catalog.count(DISTINCT s.slug) FROM pg_catalog.unnest(NEW.slugs) AS s(slug))
        <> pg_catalog.cardinality(NEW.slugs) THEN
    RAISE EXCEPTION 'The order of the projects is invalid.' USING ERRCODE = '23514';
  END IF;
  -- Only projects that are on the website now can be placed.
  IF EXISTS (SELECT 1 FROM pg_catalog.unnest(NEW.slugs) AS s(slug)
              WHERE NOT EXISTS (SELECT 1 FROM public.project_published AS pp WHERE pp.slug = s.slug)) THEN
    RAISE EXCEPTION 'A project in the order is not on the website.' USING ERRCODE = 'BWORD';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION braunwork_private.project_order_stamp() FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Self-test: the new function, on a temporary table with the columns of the
-- order table. It reads the addresses of up to two published projects (to
-- try an accepted list) and writes no real row.
-- ---------------------------------------------------------------------------
CREATE TEMPORARY TABLE p6_selftest (
  id          boolean,
  slugs       text[],
  updated_by  uuid,
  updated_at  timestamptz
) ON COMMIT DROP;
CREATE TRIGGER p6_selftest_stamp BEFORE INSERT OR UPDATE ON pg_temp.p6_selftest
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.project_order_stamp();

DO $selftest$
DECLARE
  -- Well-formed addresses that name no published project.
  v_missing text := 'p6-selftest-' || pg_catalog.md5(pg_catalog.clock_timestamp()::text);
  v_real    text[] := ARRAY(SELECT pp.slug FROM public.project_published AS pp ORDER BY pp.slug LIMIT 2);
  v_many    text[] := ARRAY(SELECT pg_catalog.format('%s-%s', 'p6-selftest', g) FROM pg_catalog.generate_series(1, 201) AS g);
  v_list    text[];
  v_result  text;
  v_before  timestamptz;
BEGIN
  IF EXISTS (SELECT 1 FROM public.project_published AS pp WHERE pp.slug = v_missing OR pp.slug = ANY (v_many)) THEN
    RAISE EXCEPTION 'P6 self-test failed: a made-up address is a real one.';
  END IF;

  -- An empty list is the starting state and is always accepted; the row is
  -- stamped and its key is true whatever was sent.
  INSERT INTO pg_temp.p6_selftest (id, slugs, updated_by, updated_at)
       VALUES (false, '{}', '00000000-0000-4000-8000-0000000000a1', '2000-01-01T00:00:00Z');
  IF (SELECT pg_catalog.count(*) FROM pg_temp.p6_selftest) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_temp.p6_selftest AS s
                     WHERE s.id AND s.slugs = '{}'::text[] AND s.updated_by IS NOT DISTINCT FROM auth.uid()
                       AND s.updated_at > pg_catalog.now() - interval '1 hour') THEN
    RAISE EXCEPTION 'P6 self-test failed: an empty list was not stored and stamped as designed.';
  END IF;

  -- Lists with a wrong shape: refused as invalid (23514), whatever they name.
  FOREACH v_list SLICE 1 IN ARRAY ARRAY[
    ARRAY[NULL, 'x', 'x', 'x']::text[],
    ARRAY['Bad Slug', 'x', 'y', 'z'],
    ARRAY['a--b', 'x', 'y', 'z'],
    ARRAY['-a', 'x', 'y', 'z'],
    ARRAY['a-', 'x', 'y', 'z'],
    ARRAY['', 'x', 'y', 'z'],
    ARRAY['a_b', 'x', 'y', 'z'],
    ARRAY['a b', 'x', 'y', 'z'],
    ARRAY[E'a\n', 'x', 'y', 'z'],
    ARRAY[pg_catalog.repeat('a', 81), 'x', 'y', 'z'],
    ARRAY['same', 'x', 'same', 'z']
  ] LOOP
    BEGIN
      UPDATE pg_temp.p6_selftest SET slugs = v_list;
      v_result := 'accepted';
    EXCEPTION WHEN check_violation THEN
      v_result := 'invalid';
    WHEN SQLSTATE 'BWORD' THEN
      v_result := 'not published';
    END;
    IF v_result <> 'invalid' THEN
      RAISE EXCEPTION 'P6 self-test failed: a list with a wrong shape was % (%).', v_result, v_list;
    END IF;
  END LOOP;
  -- No list, more than one dimension, a list that does not start at 1, and
  -- one entry too many.
  FOR v_result IN SELECT x.kind FROM (VALUES ('null'), ('two dimensions'), ('lower bound'), ('201 entries')) AS x(kind) LOOP
    BEGIN
      UPDATE pg_temp.p6_selftest
         SET slugs = CASE v_result
                       WHEN 'null' THEN NULL
                       WHEN 'two dimensions' THEN ARRAY[ARRAY['a', 'b'], ARRAY['c', 'd']]
                       WHEN 'lower bound' THEN '[0:1]={a,b}'::text[]
                       ELSE v_many
                     END;
      RAISE EXCEPTION 'P6 self-test failed: a list with a wrong shape was accepted (%).', v_result;
    EXCEPTION WHEN check_violation THEN
      NULL;
    WHEN SQLSTATE 'BWORD' THEN
      RAISE EXCEPTION 'P6 self-test failed: a list with a wrong shape was checked for published projects (%).', v_result;
    END;
  END LOOP;

  -- Well-shaped lists that name something that is not published: refused
  -- with the signal of its own (BWORD). 200 entries are within the limit
  -- and an address of 80 characters is within the length.
  FOREACH v_list SLICE 1 IN ARRAY ARRAY[
    ARRAY[v_missing, pg_catalog.repeat('a', 80)]
  ] LOOP
    BEGIN
      UPDATE pg_temp.p6_selftest SET slugs = v_list;
      v_result := 'accepted';
    EXCEPTION WHEN check_violation THEN
      v_result := 'invalid';
    WHEN SQLSTATE 'BWORD' THEN
      v_result := 'not published';
    END;
    IF v_result <> 'not published' THEN
      RAISE EXCEPTION 'P6 self-test failed: a list naming an unpublished project was % (%).', v_result, v_list;
    END IF;
  END LOOP;
  BEGIN
    UPDATE pg_temp.p6_selftest SET slugs = v_many[1:200];
    RAISE EXCEPTION 'P6 self-test failed: 200 made-up addresses were accepted.';
  EXCEPTION WHEN SQLSTATE 'BWORD' THEN
    NULL;
  WHEN check_violation THEN
    RAISE EXCEPTION 'P6 self-test failed: a list of 200 entries was refused as too long.';
  END;

  -- Nothing of the refused saves was stored.
  IF NOT EXISTS (SELECT 1 FROM pg_temp.p6_selftest AS s WHERE s.slugs = '{}'::text[]) THEN
    RAISE EXCEPTION 'P6 self-test failed: a refused list was stored.';
  END IF;

  -- With published projects here: their addresses are accepted, in the
  -- order given, and a list that also names an unpublished one is refused.
  IF pg_catalog.cardinality(v_real) > 0 THEN
    SELECT s.updated_at INTO v_before FROM pg_temp.p6_selftest AS s;
    UPDATE pg_temp.p6_selftest SET id = false, slugs = ARRAY(SELECT x.slug FROM pg_catalog.unnest(v_real) WITH ORDINALITY AS x(slug, n) ORDER BY x.n DESC);
    IF NOT EXISTS (SELECT 1 FROM pg_temp.p6_selftest AS s
                    WHERE s.id AND s.updated_at > v_before
                      AND s.slugs = ARRAY(SELECT x.slug FROM pg_catalog.unnest(v_real) WITH ORDINALITY AS x(slug, n) ORDER BY x.n DESC)) THEN
      RAISE EXCEPTION 'P6 self-test failed: published projects were not stored in the order given.';
    END IF;
    BEGIN
      UPDATE pg_temp.p6_selftest SET slugs = v_real || v_missing;
      RAISE EXCEPTION 'P6 self-test failed: a list naming an unpublished project beside published ones was accepted.';
    EXCEPTION WHEN SQLSTATE 'BWORD' THEN
      NULL;
    END;
    BEGIN
      UPDATE pg_temp.p6_selftest SET slugs = v_real || v_real[1];
      RAISE EXCEPTION 'P6 self-test failed: a published project was accepted twice.';
    EXCEPTION WHEN check_violation THEN
      NULL;
    END;
    UPDATE pg_temp.p6_selftest SET slugs = '{}';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_temp.p6_selftest) <> 1 THEN
    RAISE EXCEPTION 'P6 self-test failed: the test table does not hold its one row.';
  END IF;
END
$selftest$;

DROP TABLE pg_temp.p6_selftest;

-- ---------------------------------------------------------------------------
-- 2. The order: one row, created here with an empty list (today's order).
-- ---------------------------------------------------------------------------
CREATE TABLE public.project_website_order (
  id          boolean PRIMARY KEY DEFAULT true,
  slugs       text[] NOT NULL DEFAULT '{}',
  updated_by  uuid,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_website_order_one_row CHECK (id)
);
COMMENT ON TABLE public.project_website_order IS
  'One row: the public addresses of the projects the website shows first, in that order. Every other published project follows newest first.';

CREATE TRIGGER project_website_order_stamp BEFORE INSERT OR UPDATE ON public.project_website_order
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.project_order_stamp();

INSERT INTO public.project_website_order (id, slugs) VALUES (true, '{}');

ALTER TABLE public.project_website_order ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_website_order FORCE ROW LEVEL SECURITY;

-- The same rules as on the published copies (a post-check compares them).
CREATE POLICY "Active staff can view the project order" ON public.project_website_order
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true));

CREATE POLICY "The public website reads the project order" ON public.project_website_order
  FOR SELECT TO service_role
  USING (true);

CREATE POLICY "Administrators can change the project order" ON public.project_website_order
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true AND sp.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true AND sp.role = 'admin'));

-- Explicit, narrow grants (the database grants nothing by default).
REVOKE ALL ON TABLE public.project_website_order FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.project_website_order TO authenticated;
GRANT UPDATE (slugs) ON TABLE public.project_website_order TO authenticated;
GRANT SELECT (slugs) ON TABLE public.project_website_order TO service_role;

-- ---------------------------------------------------------------------------
-- Post-checks: the result is exactly as designed, or everything is undone.
-- ---------------------------------------------------------------------------
DO $post$
DECLARE
  v_proc  oid := to_regprocedure('braunwork_private.project_order_stamp()');
  v_table oid := to_regclass('public.project_website_order');
  v_after text;
BEGIN
  IF v_proc IS NULL OR v_table IS NULL THEN
    RAISE EXCEPTION 'P6 post-check failed: the order table or its function is missing.';
  END IF;
  -- Everything around the change is as it was (the new function, the new
  -- table, its columns and its three policies left out).
  v_after := pg_catalog.concat_ws('/',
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
          AND c.oid <> v_table));
  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.p6_before') THEN
    RAISE EXCEPTION 'P6 post-check failed: something other than the new table and its function changed.';
  END IF;

  -- The new function: its text, owner, settings and rights; used by exactly
  -- the one trigger on the new table.
  IF (SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc)
     IS DISTINCT FROM '746e059766c48f78d6c9e10be4f982f5' THEN
    RAISE EXCEPTION 'P6 post-check failed: the function does not have the designed text.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p
                  WHERE p.oid = v_proc
                    AND p.proowner = (SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = 'public.project_published'::regclass)
                    AND NOT p.prosecdef AND p.provolatile = 'v' AND p.prorettype = 'trigger'::regtype AND p.pronargs = 0
                    AND p.proconfig = ARRAY['search_path=""']::text[])
     OR EXISTS (SELECT 1 FROM pg_catalog.aclexplode((SELECT p.proacl FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc)) AS acl
                 WHERE acl.grantee <> (SELECT p.proowner FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc))
     OR (SELECT p.proacl IS NULL FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc)
     OR pg_catalog.has_function_privilege('anon', v_proc, 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', v_proc, 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', v_proc, 'EXECUTE') THEN
    RAISE EXCEPTION 'P6 post-check failed: the owner, settings or rights of the function are not the designed ones.';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t WHERE t.tgfoid = v_proc) <> 1
     OR (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t WHERE t.tgrelid = v_table AND NOT t.tgisinternal) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger AS t
                     WHERE t.tgrelid = v_table AND t.tgfoid = v_proc AND t.tgname = 'project_website_order_stamp'
                       AND NOT t.tgisinternal AND t.tgenabled = 'O'
                       -- BEFORE (2), each ROW (1), INSERT (4) and UPDATE (16).
                       AND t.tgtype = 23) THEN
    RAISE EXCEPTION 'P6 post-check failed: the trigger of the order table is not the designed one.';
  END IF;

  -- The new table: owner, row-level security, columns, rules, indexes.
  IF (SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = v_table)
     <> (SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = 'public.project_published'::regclass)
     OR NOT (SELECT c.relrowsecurity AND c.relforcerowsecurity FROM pg_catalog.pg_class AS c WHERE c.oid = v_table) THEN
    RAISE EXCEPTION 'P6 post-check failed: the order table has another owner than the published copies, or row-level security is not enabled and forced.';
  END IF;
  IF (SELECT pg_catalog.string_agg(pg_catalog.format('%s %s %s %s', a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull,
            COALESCE(pg_catalog.pg_get_expr(d.adbin, d.adrelid), '-')), ', ' ORDER BY a.attnum)
        FROM pg_catalog.pg_attribute AS a LEFT JOIN pg_catalog.pg_attrdef AS d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = v_table AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'id boolean t true, slugs text[] t ''{}''::text[], updated_by uuid f -, updated_at timestamp with time zone t now()' THEN
    RAISE EXCEPTION 'P6 post-check failed: the columns of the order table are not the designed ones.';
  END IF;
  IF (SELECT pg_catalog.string_agg(pg_catalog.format('%s %s', k.conname, k.contype), ' | ' ORDER BY k.conname)
        FROM pg_catalog.pg_constraint AS k WHERE k.conrelid = v_table)
     IS DISTINCT FROM 'project_website_order_one_row c | project_website_order_pkey p'
     OR (SELECT pg_catalog.pg_get_constraintdef(k.oid) FROM pg_catalog.pg_constraint AS k WHERE k.conrelid = v_table AND k.conname = 'project_website_order_pkey')
        IS DISTINCT FROM 'PRIMARY KEY (id)'
     -- (Compared without brackets and spaces: how PostgreSQL prints the
     -- brackets of a rule is not part of the rule.)
     OR (SELECT pg_catalog.regexp_replace(pg_catalog.pg_get_constraintdef(k.oid), '[() ]', '', 'g') FROM pg_catalog.pg_constraint AS k
          WHERE k.conrelid = v_table AND k.conname = 'project_website_order_one_row')
        IS DISTINCT FROM 'CHECKid' THEN
    RAISE EXCEPTION 'P6 post-check failed: the key or the one-row rule of the order table is not the designed one.';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_index AS i WHERE i.indrelid = v_table) <> 1 THEN
    RAISE EXCEPTION 'P6 post-check failed: the order table has another index than its key.';
  END IF;
  -- Exactly three policies, each with the very rule of its counterpart on
  -- the published copies.
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_policy AS p WHERE p.polrelid = v_table) <> 3
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS p WHERE p.polrelid = v_table AND NOT p.polpermissive)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS o, pg_catalog.pg_policy AS pp
                     WHERE o.polrelid = v_table AND o.polname = 'Active staff can view the project order' AND o.polcmd = 'r'
                       AND o.polroles = ARRAY[(SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'authenticated')]
                       AND pp.polrelid = 'public.project_published'::regclass AND pp.polname = 'Active staff can view published projects'
                       AND pg_catalog.pg_get_expr(o.polqual, o.polrelid) = pg_catalog.pg_get_expr(pp.polqual, pp.polrelid)
                       AND o.polwithcheck IS NULL)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS o, pg_catalog.pg_policy AS pp
                     WHERE o.polrelid = v_table AND o.polname = 'The public website reads the project order' AND o.polcmd = 'r'
                       AND o.polroles = ARRAY[(SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'service_role')]
                       AND pp.polrelid = 'public.project_published'::regclass AND pp.polname = 'The public website reads published projects'
                       AND pg_catalog.pg_get_expr(o.polqual, o.polrelid) = pg_catalog.pg_get_expr(pp.polqual, pp.polrelid)
                       AND o.polwithcheck IS NULL)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS o, pg_catalog.pg_policy AS pp
                     WHERE o.polrelid = v_table AND o.polname = 'Administrators can change the project order' AND o.polcmd = 'w'
                       AND o.polroles = ARRAY[(SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'authenticated')]
                       AND pp.polrelid = 'public.project_published'::regclass AND pp.polname = 'Administrators can publish project changes'
                       AND pg_catalog.pg_get_expr(o.polqual, o.polrelid) = pg_catalog.pg_get_expr(pp.polqual, pp.polrelid)
                       AND pg_catalog.pg_get_expr(o.polwithcheck, o.polrelid) = pg_catalog.pg_get_expr(pp.polwithcheck, pp.polrelid)) THEN
    RAISE EXCEPTION 'P6 post-check failed: the policies of the order table are not the designed ones.';
  END IF;
  -- Rights: nothing for anon and braunwork_function_owner; authenticated
  -- reads the row and changes only the list; the service role reads only
  -- the list.
  IF EXISTS (
    SELECT 1
      FROM (VALUES ('anon'), ('braunwork_function_owner')) AS r(name)
      JOIN pg_catalog.pg_roles AS pr ON pr.rolname = r.name
     CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) AS x(priv)
     WHERE pg_catalog.has_table_privilege(r.name, 'public.project_website_order', x.priv)
        OR pg_catalog.has_any_column_privilege(r.name, 'public.project_website_order', 'SELECT, INSERT, UPDATE, REFERENCES')) THEN
    RAISE EXCEPTION 'P6 post-check failed: anon or braunwork_function_owner has a right on the order table.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.project_website_order', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_website_order', 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_website_order', 'UPDATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_website_order', 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_website_order', 'TRUNCATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_website_order', 'REFERENCES')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_website_order', 'TRIGGER')
     OR pg_catalog.has_any_column_privilege('authenticated', 'public.project_website_order', 'INSERT, REFERENCES')
     OR (SELECT pg_catalog.string_agg(a.attname::text, ',' ORDER BY a.attnum) FROM pg_catalog.pg_attribute AS a
          WHERE a.attrelid = v_table AND a.attnum > 0 AND NOT a.attisdropped
            AND pg_catalog.has_column_privilege('authenticated', v_table, a.attnum, 'UPDATE'))
        IS DISTINCT FROM 'slugs' THEN
    RAISE EXCEPTION 'P6 post-check failed: the rights of authenticated on the order table are not the designed ones.';
  END IF;
  IF pg_catalog.has_table_privilege('service_role', 'public.project_website_order', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'public.project_website_order', 'INSERT')
     OR pg_catalog.has_table_privilege('service_role', 'public.project_website_order', 'UPDATE')
     OR pg_catalog.has_table_privilege('service_role', 'public.project_website_order', 'DELETE')
     OR pg_catalog.has_table_privilege('service_role', 'public.project_website_order', 'TRUNCATE')
     OR pg_catalog.has_table_privilege('service_role', 'public.project_website_order', 'REFERENCES')
     OR pg_catalog.has_table_privilege('service_role', 'public.project_website_order', 'TRIGGER')
     OR pg_catalog.has_any_column_privilege('service_role', 'public.project_website_order', 'INSERT, UPDATE, REFERENCES')
     OR (SELECT pg_catalog.string_agg(a.attname::text, ',' ORDER BY a.attnum) FROM pg_catalog.pg_attribute AS a
          WHERE a.attrelid = v_table AND a.attnum > 0 AND NOT a.attisdropped
            AND pg_catalog.has_column_privilege('service_role', v_table, a.attnum, 'SELECT'))
        IS DISTINCT FROM 'slugs' THEN
    RAISE EXCEPTION 'P6 post-check failed: the rights of the service role on the order table are not the designed ones.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.aclexplode((SELECT c.relacl FROM pg_catalog.pg_class AS c WHERE c.oid = v_table)) AS acl
              WHERE acl.grantee NOT IN ((SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = v_table),
                                        (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'authenticated')))
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a, pg_catalog.aclexplode(a.attacl) AS acl
                 WHERE a.attrelid = v_table AND a.attnum > 0 AND NOT a.attisdropped
                   AND acl.grantee NOT IN ((SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'authenticated'),
                                           (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'service_role'))) THEN
    RAISE EXCEPTION 'P6 post-check failed: another role has a right on the order table.';
  END IF;
  -- The published copies keep their rights: the service role still reads
  -- only slug, content and published_at there.
  IF pg_catalog.has_table_privilege('service_role', 'public.project_published', 'SELECT')
     OR pg_catalog.has_any_column_privilege('service_role', 'public.project_published', 'INSERT, UPDATE')
     OR pg_catalog.has_column_privilege('service_role', 'public.project_published', 'project_id', 'SELECT')
     OR pg_catalog.has_column_privilege('service_role', 'public.project_published', 'published_by', 'SELECT') THEN
    RAISE EXCEPTION 'P6 post-check failed: the rights of the service role on the published copies are not the ones of P2.';
  END IF;
  -- Exactly the one row, with an empty list.
  IF (SELECT pg_catalog.count(*) FROM public.project_website_order) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.project_website_order AS o
                     WHERE o.id AND o.slugs = '{}'::text[] AND o.updated_by IS NOT DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'P6 post-check failed: the order table does not hold exactly its one row with an empty list.';
  END IF;
END
$post$;

-- Tell the API layer (PostgREST) about the new table when this commits.
NOTIFY pgrst, 'reload schema';

COMMIT;   -- ROLLBACK; for a dry run
