-- P4 rollback: takes the switch and the descriptions out of the Build Journey
-- check again (backend/sql/p4_project_journey_notes.sql).
-- Written 2026-12-23. Never run by the application. Running it on the
-- shared database needs the owner's own approval, separately from P4.
--
-- It puts back the P3 text of braunwork_private.project_website_stamp(),
-- character for character, and changes nothing else.
--
-- It REFUSES to run while any stored draft or published copy has a journey:
-- chosen journey photos and their descriptions are company work, this
-- script never deletes them, and the P3 text would not accept them. (To
-- take a journey off the website without this script, switch it off in the
-- project's Website tab and publish.)
--
-- It must run BEFORE a P3 rollback (that one asks for the P3 text). It does
-- not have to run before a P2 rollback: that one removes the function
-- whatever its text is.

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE
  v_proc      oid := to_regprocedure('braunwork_private.project_website_stamp()');
  v_src       text;
  v_drafts    bigint;
  v_published bigint;
BEGIN
  IF to_regclass('public.project_website') IS NULL OR to_regclass('public.project_published') IS NULL OR v_proc IS NULL THEN
    RAISE EXCEPTION 'P4 rollback failed: the project website side (P2) is not applied here.';
  END IF;
  -- This script must see every stored row (the two tables have forced
  -- row-level security), or its checks of the stored rows would mean nothing.
  IF NOT (SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'P4 rollback failed: the role running this script cannot see every stored row.';
  END IF;
  SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) INTO v_src FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc;
  IF v_src = 'ef39b60f78dc82e67227ea31e186255c' THEN
    RAISE EXCEPTION 'P4 rollback refused: the switch and the descriptions are not applied here (the function has its P3 text).';
  END IF;
  IF v_src <> '33a56a9055996debe4a6d7df319e324a' THEN
    RAISE EXCEPTION 'P4 rollback refused: braunwork_private.project_website_stamp() does not have its P4 text.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p
                  WHERE p.oid = v_proc
                    AND p.proowner = (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user)) THEN
    RAISE EXCEPTION 'P4 rollback refused: the function is not owned by the role running this script.';
  END IF;
  -- No one may save or publish between this check and the change.
  LOCK TABLE public.project_website, public.project_published IN SHARE ROW EXCLUSIVE MODE;
  SELECT pg_catalog.count(*) INTO v_drafts FROM public.project_website AS w WHERE w.content ? 'journey';
  SELECT pg_catalog.count(*) INTO v_published FROM public.project_published AS pp WHERE pp.content ? 'journey';
  IF v_drafts > 0 OR v_published > 0 THEN
    RAISE EXCEPTION 'P4 rollback refused: % website draft(s) and % published project(s) have a Build Journey. This script never deletes them.',
      v_drafts, v_published;
  END IF;
  PERFORM pg_catalog.set_config('braunwork.p4_before', pg_catalog.concat_ws('/',
      (SELECT pg_catalog.format('%s|%s|%s|%s|%s|%s|%s|%s', p.proowner, p.proacl, p.proconfig, p.prosecdef, p.provolatile, p.prorettype, p.prolang, p.pronargs)
         FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s|%s', p.oid, p.proname, p.proowner, p.proacl, p.proconfig, p.prosecdef, pg_catalog.md5(p.prosrc)), E'\n' ORDER BY p.oid))
         FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND p.oid <> v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s', t.oid, t.tgrelid, t.tgname, t.tgfoid, t.tgtype, t.tgenabled), E'\n' ORDER BY t.oid))
         FROM pg_catalog.pg_trigger AS t
        WHERE t.tgrelid IN ('public.project_website'::regclass, 'public.project_published'::regclass, 'public.project_photos'::regclass))), true);
END
$pre$;

-- The P3 text, character for character.
CREATE OR REPLACE FUNCTION braunwork_private.project_website_stamp()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  c jsonb := NEW.content;
  j jsonb;
  v_ok boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
    NEW.updated_by := NEW.created_by;
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := NEW.created_at;
  ELSE
    NEW.project_id := OLD.project_id;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.updated_by := auth.uid();
    NEW.updated_at := pg_catalog.clock_timestamp();
  END IF;

  -- The shape of the public side: these seven fields and, optionally, the
  -- Build Journey as an eighth.
  v_ok := c IS NOT NULL
    AND pg_catalog.jsonb_typeof(c) = 'object'
    AND (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(c)) = CASE WHEN c ? 'journey' THEN 8 ELSE 7 END
    AND c ?& ARRAY['title', 'description', 'category', 'location', 'year', 'cover_photo_id', 'photo_ids']
    AND pg_catalog.jsonb_typeof(c -> 'title') = 'string'
    AND pg_catalog.jsonb_typeof(c -> 'description') = 'string'
    AND pg_catalog.jsonb_typeof(c -> 'category') = 'string'
    AND pg_catalog.jsonb_typeof(c -> 'location') = 'string'
    AND pg_catalog.jsonb_typeof(c -> 'year') IN ('number', 'null')
    AND pg_catalog.jsonb_typeof(c -> 'cover_photo_id') IN ('string', 'null')
    AND pg_catalog.jsonb_typeof(c -> 'photo_ids') = 'array';
  IF v_ok THEN
    v_ok := (c ->> 'title') = pg_catalog.btrim(c ->> 'title')
      AND pg_catalog.char_length(c ->> 'title') <= 160
      AND (c ->> 'title') !~ '[[:cntrl:]]'
      AND pg_catalog.char_length(c ->> 'description') <= 4000
      AND pg_catalog.translate(c ->> 'description', E'\n\t', '') !~ '[[:cntrl:]]'
      AND (c ->> 'category') ~ '^([a-z][a-z_]{1,39})?$'
      AND (c ->> 'location') = pg_catalog.btrim(c ->> 'location')
      AND pg_catalog.char_length(c ->> 'location') <= 200
      AND (c ->> 'location') !~ '[[:cntrl:]]'
      AND (pg_catalog.jsonb_typeof(c -> 'year') = 'null'
           OR ((c ->> 'year') ~ '^[0-9]{4}$' AND (c ->> 'year')::integer BETWEEN 1900 AND 2100))
      AND (pg_catalog.jsonb_typeof(c -> 'cover_photo_id') = 'null'
           OR (c ->> 'cover_photo_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      AND pg_catalog.jsonb_array_length(c -> 'photo_ids') <= 30
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(c -> 'photo_ids') AS e(item)
                       WHERE pg_catalog.jsonb_typeof(e.item) <> 'string'
                          OR (e.item #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      AND (SELECT pg_catalog.count(DISTINCT e.item) FROM pg_catalog.jsonb_array_elements(c -> 'photo_ids') AS e(item))
          = pg_catalog.jsonb_array_length(c -> 'photo_ids')
      AND (pg_catalog.jsonb_typeof(c -> 'cover_photo_id') = 'null'
           OR (c -> 'photo_ids') @> pg_catalog.jsonb_build_array(c -> 'cover_photo_id'));
  END IF;
  -- The Build Journey, when there is one: exactly five places (plan, site,
  -- turnover, before, after), each empty or one of the chosen photos; a
  -- different photo for each stage; before and after together or not at
  -- all, and then two different photos; at least one place filled (a public
  -- side without a journey has no such field).
  IF v_ok AND c ? 'journey' THEN
    j := c -> 'journey';
    v_ok := pg_catalog.jsonb_typeof(j) = 'object';
    IF v_ok THEN
      v_ok := (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(j)) = 5
        AND j ?& ARRAY['plan', 'site', 'turnover', 'before', 'after']
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_each(j) AS e(place, item)
                         WHERE pg_catalog.jsonb_typeof(e.item) NOT IN ('string', 'null')
                            OR (pg_catalog.jsonb_typeof(e.item) = 'string'
                                AND NOT (c -> 'photo_ids') @> pg_catalog.jsonb_build_array(e.item)))
        AND EXISTS (SELECT 1 FROM pg_catalog.jsonb_each(j) AS e(place, item)
                     WHERE pg_catalog.jsonb_typeof(e.item) = 'string')
        AND (SELECT pg_catalog.count(s.id) = pg_catalog.count(DISTINCT s.id)
               FROM (VALUES (j ->> 'plan'), (j ->> 'site'), (j ->> 'turnover')) AS s(id))
        AND ((j ->> 'before') IS NULL) = ((j ->> 'after') IS NULL)
        AND ((j ->> 'before') IS NULL OR (j ->> 'before') <> (j ->> 'after'));
    END IF;
  END IF;
  IF NOT COALESCE(v_ok, false) THEN
    RAISE EXCEPTION 'The website details of the project are invalid.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

DO $post$
DECLARE
  v_proc  oid := to_regprocedure('braunwork_private.project_website_stamp()');
  v_after text;
BEGIN
  IF (SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc)
     IS DISTINCT FROM 'ef39b60f78dc82e67227ea31e186255c' THEN
    RAISE EXCEPTION 'P4 rollback post-check failed: the function does not have its P3 text.';
  END IF;
  v_after := pg_catalog.concat_ws('/',
      (SELECT pg_catalog.format('%s|%s|%s|%s|%s|%s|%s|%s', p.proowner, p.proacl, p.proconfig, p.prosecdef, p.provolatile, p.prorettype, p.prolang, p.pronargs)
         FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s|%s', p.oid, p.proname, p.proowner, p.proacl, p.proconfig, p.prosecdef, pg_catalog.md5(p.prosrc)), E'\n' ORDER BY p.oid))
         FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND p.oid <> v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s', t.oid, t.tgrelid, t.tgname, t.tgfoid, t.tgtype, t.tgenabled), E'\n' ORDER BY t.oid))
         FROM pg_catalog.pg_trigger AS t
        WHERE t.tgrelid IN ('public.project_website'::regclass, 'public.project_published'::regclass, 'public.project_photos'::regclass)));
  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.p4_before') THEN
    RAISE EXCEPTION 'P4 rollback post-check failed: something other than the function text changed.';
  END IF;
END
$post$;

COMMIT;   -- ROLLBACK; for a dry run
