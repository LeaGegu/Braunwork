-- Rollback of P5 (backend/sql/p5_project_films.sql): takes the films out
-- again. Written 2026-12-24. PROPOSED / NOT APPROVED: never run on the
-- shared database without the owner's approval. One transaction; a dry run
-- changes the last line to ROLLBACK.
--
-- It puts back exactly the state before P5:
--   * the text of braunwork_private.project_website_stamp() as P4 left it
--     (byte for byte: md5 33a56a90...; a test compares it with the P4 file),
--     so the draft check refuses a "video" field again;
--   * public.project_videos removed, with its policies, rights, index and
--     link to the projects.
-- It refuses while any film was uploaded (a row in public.project_videos)
-- or any stored draft or published copy has a film: those would be lost or
-- left invalid. The film files in the private bucket project-videos are not
-- touched by any SQL; with no film row there is none to keep.
--
-- Run it BEFORE a rollback of P4 (which needs the P4 text) and of P1/P2.

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE
  v_proc oid := to_regprocedure('braunwork_private.project_website_stamp()');
BEGIN
  IF v_proc IS NULL OR to_regclass('public.project_videos') IS NULL THEN
    RAISE EXCEPTION 'P5 rollback refused: P5 is not applied here (no film table).';
  END IF;
  IF NOT (SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'P5 rollback refused: the role running this script cannot see every stored row.';
  END IF;
  IF (SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc)
     IS DISTINCT FROM '7909b7ea81212b06fdc8e287d1a001b1' THEN
    RAISE EXCEPTION 'P5 rollback refused: braunwork_private.project_website_stamp() does not have its P5 text.';
  END IF;
  -- No one may save, publish or upload a film between this check and the end.
  LOCK TABLE public.project_website, public.project_published, public.project_videos IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM public.project_videos) THEN
    RAISE EXCEPTION 'P5 rollback refused: films have been uploaded (public.project_videos has rows).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.project_website AS w WHERE w.content ? 'video')
     OR EXISTS (SELECT 1 FROM public.project_published AS pp WHERE pp.content ? 'video') THEN
    RAISE EXCEPTION 'P5 rollback refused: a stored draft or published copy has a film.';
  END IF;
  PERFORM pg_catalog.set_config('braunwork.p5r_before', pg_catalog.concat_ws('/',
      (SELECT pg_catalog.format('%s|%s|%s|%s|%s|%s|%s|%s', p.proowner, p.proacl, p.proconfig, p.prosecdef, p.provolatile, p.prorettype, p.prolang, p.pronargs)
         FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s|%s', p.oid, p.proname, p.proowner, p.proacl, p.proconfig, p.prosecdef, pg_catalog.md5(p.prosrc)), E'\n' ORDER BY p.oid))
         FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND p.oid <> v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s', t.oid, t.tgrelid, t.tgname, t.tgfoid, t.tgtype, t.tgenabled), E'\n' ORDER BY t.oid))
         FROM pg_catalog.pg_trigger AS t
        WHERE NOT t.tgisinternal
          AND t.tgrelid IN ('public.projects'::regclass, 'public.project_photos'::regclass, 'public.project_website'::regclass, 'public.project_published'::regclass)),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s|%s', pol.oid, pol.polrelid, pol.polname, pol.polcmd, pol.polroles,
                pg_catalog.pg_get_expr(pol.polqual, pol.polrelid), pg_catalog.pg_get_expr(pol.polwithcheck, pol.polrelid)), E'\n' ORDER BY pol.oid))
         FROM pg_catalog.pg_policy AS pol WHERE pol.polrelid <> 'public.project_videos'::regclass),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s', c.oid, c.relname, c.relowner, c.relacl, c.relrowsecurity, c.relforcerowsecurity), E'\n' ORDER BY c.oid))
         FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND c.oid <> 'public.project_videos'::regclass),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s', a.attrelid, a.attname, a.attacl), E'\n' ORDER BY a.attrelid, a.attnum))
         FROM pg_catalog.pg_attribute AS a JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.attnum > 0 AND NOT a.attisdropped
          AND c.oid <> 'public.project_videos'::regclass)), true);
END
$pre$;

-- The draft check as P4 left it (copied from backend/sql/p4_project_journey_notes.sql).
CREATE OR REPLACE FUNCTION braunwork_private.project_website_stamp()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  c jsonb := NEW.content;
  j jsonb;
  n jsonb;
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
  -- The Build Journey, when there is one: exactly seven keys.
  --   plan, site, turnover, before, after   the five places, each empty or
  --     one of the chosen photos; a different photo for each stage; before
  --     and after together or not at all, and then two different photos
  --   shown   the switch (true or false); on only while all three stages
  --     have a photo
  --   notes   exactly four short descriptions (plan, site, turnover,
  --     compare): each one line of at most 200 characters, possibly empty
  -- At least one place is filled or one description written (a public side
  -- without a journey has no such field).
  IF v_ok AND c ? 'journey' THEN
    j := c -> 'journey';
    v_ok := pg_catalog.jsonb_typeof(j) = 'object';
    IF v_ok THEN
      v_ok := (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(j)) = 7
        AND j ?& ARRAY['plan', 'site', 'turnover', 'before', 'after', 'shown', 'notes']
        AND pg_catalog.jsonb_typeof(j -> 'shown') = 'boolean'
        AND pg_catalog.jsonb_typeof(j -> 'notes') = 'object';
    END IF;
    IF v_ok THEN
      n := j -> 'notes';
      v_ok := (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(n)) = 4
        AND n ?& ARRAY['plan', 'site', 'turnover', 'compare']
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_each(n) AS e(part, item)
                         WHERE pg_catalog.jsonb_typeof(e.item) <> 'string'
                            OR (e.item #>> '{}') <> pg_catalog.btrim(e.item #>> '{}')
                            OR pg_catalog.char_length(e.item #>> '{}') > 200
                            OR (e.item #>> '{}') ~ '[[:cntrl:]]')
        AND NOT EXISTS (SELECT 1 FROM (VALUES (j -> 'plan'), (j -> 'site'), (j -> 'turnover'), (j -> 'before'), (j -> 'after')) AS e(item)
                         WHERE pg_catalog.jsonb_typeof(e.item) NOT IN ('string', 'null')
                            OR (pg_catalog.jsonb_typeof(e.item) = 'string'
                                AND NOT (c -> 'photo_ids') @> pg_catalog.jsonb_build_array(e.item)))
        AND (EXISTS (SELECT 1 FROM (VALUES (j ->> 'plan'), (j ->> 'site'), (j ->> 'turnover'), (j ->> 'before'), (j ->> 'after')) AS e(id)
                      WHERE e.id IS NOT NULL)
             OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_each(n) AS e(part, item) WHERE (e.item #>> '{}') <> ''))
        AND (SELECT pg_catalog.count(s.id) = pg_catalog.count(DISTINCT s.id)
               FROM (VALUES (j ->> 'plan'), (j ->> 'site'), (j ->> 'turnover')) AS s(id))
        AND ((j ->> 'before') IS NULL) = ((j ->> 'after') IS NULL)
        AND ((j ->> 'before') IS NULL OR (j ->> 'before') <> (j ->> 'after'))
        AND ((j -> 'shown') = 'false'::jsonb
             OR ((j ->> 'plan') IS NOT NULL AND (j ->> 'site') IS NOT NULL AND (j ->> 'turnover') IS NOT NULL));
    END IF;
  END IF;
  IF NOT COALESCE(v_ok, false) THEN
    RAISE EXCEPTION 'The website details of the project are invalid.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

-- The film list, with its policies, rights, index and link.
DROP TABLE public.project_videos;

DO $post$
DECLARE
  v_proc  oid := to_regprocedure('braunwork_private.project_website_stamp()');
  v_after text;
BEGIN
  IF (SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc)
     IS DISTINCT FROM '33a56a9055996debe4a6d7df319e324a' THEN
    RAISE EXCEPTION 'P5 rollback post-check failed: the function does not have its P4 text again.';
  END IF;
  IF to_regclass('public.project_videos') IS NOT NULL THEN
    RAISE EXCEPTION 'P5 rollback post-check failed: the film table is still there.';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t WHERE t.tgfoid = v_proc) <> 1 THEN
    RAISE EXCEPTION 'P5 rollback post-check failed: the function is not used by exactly its one trigger.';
  END IF;
  v_after := pg_catalog.concat_ws('/',
      (SELECT pg_catalog.format('%s|%s|%s|%s|%s|%s|%s|%s', p.proowner, p.proacl, p.proconfig, p.prosecdef, p.provolatile, p.prorettype, p.prolang, p.pronargs)
         FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s|%s', p.oid, p.proname, p.proowner, p.proacl, p.proconfig, p.prosecdef, pg_catalog.md5(p.prosrc)), E'\n' ORDER BY p.oid))
         FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND p.oid <> v_proc),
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
  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.p5r_before') THEN
    RAISE EXCEPTION 'P5 rollback post-check failed: something other than the function text and the film table changed.';
  END IF;
END
$post$;

-- Tell the API layer (PostgREST) that the table is gone when this commits.
NOTIFY pgrst, 'reload schema';

COMMIT;   -- ROLLBACK; for a dry run
