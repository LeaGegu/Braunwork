-- P7 rollback: the switch of a Build Journey needs all three stages again
-- (backend/sql/p7_project_journey_two.sql).
-- Written 2026-12-29. PROPOSED / NOT APPROVED: never run by the application.
-- Running it on the shared database needs the owner's own approval,
-- separately from P7. One transaction; a dry run changes the last line to
-- ROLLBACK.
--
-- It puts back the P5 text of braunwork_private.project_website_stamp(),
-- character for character (md5 7909b7ea...; a test compares it with the P5
-- file), and changes nothing else.
--
-- It REFUSES to run while any stored draft or published copy has a Build
-- Journey that is switched on with fewer than three stages: the P5 text
-- would not accept such a row on its next save, and this script never
-- changes or deletes a stored row. (To get there without this script:
-- switch that Build Journey off in the project's Website tab, or give it
-- its three stages, and publish.)
--
-- It must run BEFORE a P5 rollback (that one asks for the P5 text).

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
  IF to_regclass('public.project_website') IS NULL OR to_regclass('public.project_published') IS NULL OR v_proc IS NULL
     OR to_regclass('public.project_photos') IS NULL OR to_regclass('public.project_videos') IS NULL THEN
    RAISE EXCEPTION 'P7 rollback failed: the project website side (P2) and the films (P5) are not applied here.';
  END IF;
  -- This script must see every stored row (the tables have forced
  -- row-level security), or its checks of the stored rows would mean nothing.
  IF NOT (SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'P7 rollback failed: the role running this script cannot see every stored row.';
  END IF;
  SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) INTO v_src FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc;
  IF v_src = '7909b7ea81212b06fdc8e287d1a001b1' THEN
    RAISE EXCEPTION 'P7 rollback refused: the rule is not applied here (the function has its P5 text).';
  END IF;
  IF v_src <> '43762c13c77cd540732afa04865b1c60' THEN
    RAISE EXCEPTION 'P7 rollback refused: braunwork_private.project_website_stamp() does not have its P7 text.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p
                  WHERE p.oid = v_proc
                    AND p.proowner = (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user)) THEN
    RAISE EXCEPTION 'P7 rollback refused: the function is not owned by the role running this script.';
  END IF;
  -- No one may save or publish between this check and the change.
  LOCK TABLE public.project_website, public.project_published IN SHARE ROW EXCLUSIVE MODE;
  SELECT pg_catalog.count(*) INTO v_drafts FROM public.project_website AS w
   WHERE w.content ? 'journey' AND (w.content #> '{journey,shown}') = 'true'::jsonb
         AND NOT ((w.content #>> '{journey,plan}') IS NOT NULL AND (w.content #>> '{journey,site}') IS NOT NULL
                  AND (w.content #>> '{journey,turnover}') IS NOT NULL);
  SELECT pg_catalog.count(*) INTO v_published FROM public.project_published AS pp
   WHERE pp.content ? 'journey' AND (pp.content #> '{journey,shown}') = 'true'::jsonb
         AND NOT ((pp.content #>> '{journey,plan}') IS NOT NULL AND (pp.content #>> '{journey,site}') IS NOT NULL
                  AND (pp.content #>> '{journey,turnover}') IS NOT NULL);
  IF v_drafts > 0 OR v_published > 0 THEN
    RAISE EXCEPTION 'P7 rollback refused: % website draft(s) and % published project(s) have a Build Journey switched on with fewer than three stages. This script never changes them.',
      v_drafts, v_published;
  END IF;
  PERFORM pg_catalog.set_config('braunwork.p7_before', pg_catalog.concat_ws('/',
      (SELECT pg_catalog.format('%s|%s|%s|%s|%s|%s|%s|%s', p.proowner, p.proacl, p.proconfig, p.prosecdef, p.provolatile, p.prorettype, p.prolang, p.pronargs)
         FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s|%s', p.oid, p.proname, p.proowner, p.proacl, p.proconfig, p.prosecdef, pg_catalog.md5(p.prosrc)), E'\n' ORDER BY p.oid))
         FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND p.oid <> v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s', t.oid, t.tgrelid, t.tgname, t.tgfoid, t.tgtype, t.tgenabled), E'\n' ORDER BY t.oid))
         FROM pg_catalog.pg_trigger AS t
        WHERE t.tgrelid IN ('public.project_website'::regclass, 'public.project_published'::regclass,
                            'public.project_photos'::regclass, 'public.project_videos'::regclass)),
      (SELECT pg_catalog.concat_ws(':', pg_catalog.count(*), pg_catalog.md5(pg_catalog.string_agg(pg_catalog.md5(pg_catalog.to_jsonb(w)::text), E'\n' ORDER BY w.project_id)))
         FROM public.project_website AS w),
      (SELECT pg_catalog.concat_ws(':', pg_catalog.count(*), pg_catalog.md5(pg_catalog.string_agg(pg_catalog.md5(pg_catalog.to_jsonb(pp)::text), E'\n' ORDER BY pp.project_id)))
         FROM public.project_published AS pp)), true);
END
$pre$;

-- The P5 text, character for character.
CREATE OR REPLACE FUNCTION braunwork_private.project_website_stamp()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  c jsonb := NEW.content;
  j jsonb;
  n jsonb;
  f jsonb;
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
  -- Build Journey and the film.
  v_ok := c IS NOT NULL
    AND pg_catalog.jsonb_typeof(c) = 'object'
    AND (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(c))
        = 7 + CASE WHEN c ? 'journey' THEN 1 ELSE 0 END + CASE WHEN c ? 'video' THEN 1 ELSE 0 END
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
  -- The film, when there is one: exactly two keys.
  --   id        one of THIS project's films (public.project_videos)
  --   seconds   its length in whole seconds, 1 to 600, as stored with it
  -- The shape is checked first; only then are the two values converted, so
  -- that a wrong value is always refused as invalid (and never fails some
  -- other way). The project cannot change on a later save (see above), so
  -- a draft cannot use another project's film.
  IF v_ok AND c ? 'video' THEN
    f := c -> 'video';
    v_ok := pg_catalog.jsonb_typeof(f) = 'object';
    IF v_ok THEN
      v_ok := (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(f)) = 2
        AND f ?& ARRAY['id', 'seconds']
        AND pg_catalog.jsonb_typeof(f -> 'id') = 'string'
        AND (f ->> 'id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND pg_catalog.jsonb_typeof(f -> 'seconds') = 'number'
        AND (f ->> 'seconds') ~ '^[1-9][0-9]{0,2}$';
    END IF;
    IF v_ok THEN
      v_ok := (f ->> 'seconds')::integer <= 600
        AND EXISTS (SELECT 1 FROM public.project_videos AS v
                     WHERE v.id = (f ->> 'id')::uuid
                       AND v.project_id = NEW.project_id
                       AND v.seconds = (f ->> 'seconds')::integer);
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
     IS DISTINCT FROM '7909b7ea81212b06fdc8e287d1a001b1' THEN
    RAISE EXCEPTION 'P7 rollback post-check failed: the function does not have its P5 text.';
  END IF;
  v_after := pg_catalog.concat_ws('/',
      (SELECT pg_catalog.format('%s|%s|%s|%s|%s|%s|%s|%s', p.proowner, p.proacl, p.proconfig, p.prosecdef, p.provolatile, p.prorettype, p.prolang, p.pronargs)
         FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s|%s', p.oid, p.proname, p.proowner, p.proacl, p.proconfig, p.prosecdef, pg_catalog.md5(p.prosrc)), E'\n' ORDER BY p.oid))
         FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND p.oid <> v_proc),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s', t.oid, t.tgrelid, t.tgname, t.tgfoid, t.tgtype, t.tgenabled), E'\n' ORDER BY t.oid))
         FROM pg_catalog.pg_trigger AS t
        WHERE t.tgrelid IN ('public.project_website'::regclass, 'public.project_published'::regclass,
                            'public.project_photos'::regclass, 'public.project_videos'::regclass)),
      (SELECT pg_catalog.concat_ws(':', pg_catalog.count(*), pg_catalog.md5(pg_catalog.string_agg(pg_catalog.md5(pg_catalog.to_jsonb(w)::text), E'\n' ORDER BY w.project_id)))
         FROM public.project_website AS w),
      (SELECT pg_catalog.concat_ws(':', pg_catalog.count(*), pg_catalog.md5(pg_catalog.string_agg(pg_catalog.md5(pg_catalog.to_jsonb(pp)::text), E'\n' ORDER BY pp.project_id)))
         FROM public.project_published AS pp));
  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.p7_before') THEN
    RAISE EXCEPTION 'P7 rollback post-check failed: something other than the function text changed.';
  END IF;
END
$post$;

COMMIT;   -- ROLLBACK; for a dry run
