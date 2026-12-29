-- P7: a Build Journey can be shown with a before/after pair, or with two of
-- its three stages
-- Written 2026-12-29. PROPOSED / NOT APPROVED: needs the owner's approval
-- before it runs on the shared database (tools/shared-db/apply.mjs, phases
-- P38 and P39). Never run by the application. One transaction; a dry run
-- changes the last line to ROLLBACK.
--
-- It changes ONE thing: the text of the trigger function
-- braunwork_private.project_website_stamp(), the check every website draft
-- of a project passes when it is saved. P2 added that function, P3 and P4
-- gave it the Build Journey and P5 the film (backend/sql/
-- p5_project_films.sql, which must be applied first).
--
--   Before  the switch of a Build Journey ("shown") can be true only while
--           plan, site and turnover each have a photo.
--   After   it can be true while the journey has a before/after pair, or a
--           photo for at least two of plan, site and turnover.
--
-- Inside the function exactly one condition and the two comment lines that
-- describe it differ from the P5 text (a test compares the two texts).
-- Every other rule of a journey is unchanged: exactly seven keys; each
-- place empty (null) or one of the draft's own photo_ids; the stages use
-- different photos; before and after come together and are two different
-- photos; four short descriptions; at least one place filled or one
-- description written. The seven fields and the film are checked as before.
-- The rule is the same as in shared/projectWebsiteSpec.js (a test compares
-- the two).
--
-- What the website does with it is the application's part: a project's
-- page shows the stages that have a photo and the pair; the home page shows
-- only a journey with all three stages.
--
-- What does not change
--   * Every stored row. Whatever the P5 text accepts, this text accepts
--     too, so every stored draft and published copy stays valid as it is;
--     nothing is rewritten, seeded or deleted. (The script compares a
--     fingerprint of both tables' rows before and after.)
--   * Both tables with their columns, policies, grants and triggers; the
--     film table; the publish rule (only the saved draft can be published,
--     so a journey becomes public only when an administrator publishes it);
--     the photo guard.
--   * The function's owner, rights and settings: still SECURITY INVOKER
--     with an empty search path, still no EXECUTE right for anyone, still
--     calling nothing else in braunwork_private.
--   * Every other function, every trigger, every role and membership.
--   No table, column, policy, grant, role or new function is added.
--
-- Safeguards in this file: a preflight (the function must have exactly its
-- P5 text; saving and publishing wait while this runs; every stored journey
-- that is switched on has its three stages, as the P5 text guarantees); a
-- self-test of the new function on a temporary table inside this
-- transaction (accepted and refused journeys; no real row is written, and
-- the table is gone before the end); post-checks against fingerprints taken
-- before the change. Any failure undoes everything.
--
-- Rollback: backend/sql/p7_project_journey_two_rollback.sql (possible only
-- while no stored draft or published copy has a journey switched on with
-- fewer than three stages).

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- Preflight: the expected starting state, or nothing happens.
-- ---------------------------------------------------------------------------
DO $pre$
DECLARE
  v_proc oid := to_regprocedure('braunwork_private.project_website_stamp()');
  v_src  text;
BEGIN
  IF to_regclass('public.project_website') IS NULL OR to_regclass('public.project_published') IS NULL OR v_proc IS NULL
     OR to_regclass('public.project_photos') IS NULL OR to_regclass('public.project_videos') IS NULL THEN
    RAISE EXCEPTION 'P7 preflight failed: the project website side (P2) and the films (P5) are not applied here.';
  END IF;
  -- This script must see every stored row (the tables have forced
  -- row-level security), or its checks of the stored rows would mean nothing.
  IF NOT (SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'P7 preflight failed: the role running this script cannot see every stored row.';
  END IF;
  SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) INTO v_src FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc;
  IF v_src = '43762c13c77cd540732afa04865b1c60' THEN
    RAISE EXCEPTION 'P7 preflight failed: the rule is already applied (the function has its P7 text).';
  END IF;
  IF v_src IN ('33a56a9055996debe4a6d7df319e324a', 'ef39b60f78dc82e67227ea31e186255c', 'b6c235ca6a28706e50ce28e691bc4312') THEN
    RAISE EXCEPTION 'P7 preflight failed: the Build Journey and film scripts (P3, P4, P5) are not all applied here.';
  END IF;
  IF v_src <> '7909b7ea81212b06fdc8e287d1a001b1' THEN
    RAISE EXCEPTION 'P7 preflight failed: braunwork_private.project_website_stamp() does not have its P5 text.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p
                  WHERE p.oid = v_proc
                    AND p.proowner = (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user)
                    AND NOT p.prosecdef AND p.provolatile = 'v' AND p.prorettype = 'trigger'::regtype
                    AND p.proconfig = ARRAY['search_path=""']::text[]) THEN
    RAISE EXCEPTION 'P7 preflight failed: the function is not owned by the role running this script, or its settings are not the designed ones.';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t WHERE t.tgfoid = v_proc) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger AS t
                     WHERE t.tgfoid = v_proc AND t.tgrelid = 'public.project_website'::regclass
                       AND t.tgname = 'project_website_stamp' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'P7 preflight failed: the function is not used by exactly the one trigger on public.project_website.';
  END IF;
  -- No one may save or publish between this check and the end, so that the
  -- fingerprint of the stored rows means the same before and after.
  LOCK TABLE public.project_website, public.project_published IN SHARE ROW EXCLUSIVE MODE;
  -- The P5 text lets the switch be on only with all three stages. A stored
  -- row that says otherwise would mean this is not the expected database.
  IF EXISTS (SELECT 1 FROM public.project_website AS w
              WHERE w.content ? 'journey' AND (w.content #> '{journey,shown}') = 'true'::jsonb
                    AND NOT ((w.content #>> '{journey,plan}') IS NOT NULL AND (w.content #>> '{journey,site}') IS NOT NULL
                             AND (w.content #>> '{journey,turnover}') IS NOT NULL))
     OR EXISTS (SELECT 1 FROM public.project_published AS pp
                 WHERE pp.content ? 'journey' AND (pp.content #> '{journey,shown}') = 'true'::jsonb
                       AND NOT ((pp.content #>> '{journey,plan}') IS NOT NULL AND (pp.content #>> '{journey,site}') IS NOT NULL
                                AND (pp.content #>> '{journey,turnover}') IS NOT NULL)) THEN
    RAISE EXCEPTION 'P7 preflight failed: a stored journey is switched on without its three stages, which the P5 text does not allow.';
  END IF;
  -- Fingerprints of everything around the change, compared at the end: the
  -- function's owner, rights and settings; every other function; the
  -- triggers of the project tables; every stored draft and published copy.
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

-- ---------------------------------------------------------------------------
-- The change: the same function; only the condition for the switch is new.
-- It still runs with the rights of the person making the change (SECURITY
-- INVOKER) and calls nothing else in braunwork_private. CREATE OR REPLACE
-- keeps the owner, the rights and the trigger that uses it.
-- ---------------------------------------------------------------------------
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
  --   shown   the switch (true or false); on only with a before/after
  --     pair, or with a photo for at least two of the three stages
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
             OR ((j ->> 'before') IS NOT NULL AND (j ->> 'after') IS NOT NULL)
             OR (SELECT pg_catalog.count(s.id) >= 2
                   FROM (VALUES (j ->> 'plan'), (j ->> 'site'), (j ->> 'turnover')) AS s(id)));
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

-- ---------------------------------------------------------------------------
-- Self-test: the new function, on a temporary table with the draft table's
-- columns. No real row is written here. (The one film case makes the
-- function look for a made-up film in public.project_videos; it finds none.)
-- ---------------------------------------------------------------------------
CREATE TEMPORARY TABLE p7_selftest (
  project_id  uuid,
  content     jsonb,
  created_by  uuid,
  updated_by  uuid,
  created_at  timestamptz,
  updated_at  timestamptz
) ON COMMIT DROP;
CREATE TRIGGER p7_selftest_stamp BEFORE INSERT OR UPDATE ON pg_temp.p7_selftest
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.project_website_stamp();

DO $selftest$
DECLARE
  -- #1 to #4 are the chosen photos; #9 is a photo that is not chosen.
  v_ids  constant text[] := ARRAY['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002',
                                  '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004'];
  v_base constant jsonb := pg_catalog.jsonb_build_object('title', 'Self-test', 'description', '', 'category', '', 'location', '',
    'year', NULL, 'cover_photo_id', v_ids[1], 'photo_ids', pg_catalog.to_jsonb(v_ids));
  -- @N stands for four empty descriptions; @201 for a text of that many
  -- characters.
  v_none constant text := '{"plan": "", "site": "", "turnover": "", "compare": ""}';
  v_good constant jsonb := pg_catalog.jsonb_build_object('plan', v_ids[2], 'site', v_ids[3], 'turnover', v_ids[4], 'before', NULL, 'after', NULL,
    'shown', true, 'notes', v_none::jsonb);
  v_case    record;
  v_text    text;
  v_content jsonb;
  v_result  text;
  v_rows    bigint;
BEGIN
  FOR v_case IN
    SELECT * FROM (VALUES
      ('no journey (the seven fields as before)',                'accepted', NULL),
      ('all five places, switched on, with descriptions',        'accepted', '{"plan": "#1", "site": "#2", "turnover": "#3", "before": "#4", "after": "#3", "shown": true, "notes": {"plan": "Bare boards.", "site": "", "turnover": "Handed over.", "compare": "The same corner."}}'),
      ('the three stages, switched on',                          'accepted', '{"plan": "#1", "site": "#2", "turnover": "#3", "before": null, "after": null, "shown": true, "notes": @N}'),
      ('two stages, switched on (no build-out)',                 'accepted', '{"plan": "#1", "site": null, "turnover": "#3", "before": null, "after": null, "shown": true, "notes": @N}'),
      ('two stages, switched on (no bare shell)',                'accepted', '{"plan": null, "site": "#2", "turnover": "#3", "before": null, "after": null, "shown": true, "notes": @N}'),
      ('two stages, switched on (no turnover)',                  'accepted', '{"plan": "#1", "site": "#2", "turnover": null, "before": null, "after": null, "shown": true, "notes": @N}'),
      ('the before/after pair only, switched on',                'accepted', '{"plan": null, "site": null, "turnover": null, "before": "#4", "after": "#1", "shown": true, "notes": @N}'),
      ('the pair and its description only, switched on',         'accepted', '{"plan": null, "site": null, "turnover": null, "before": "#4", "after": "#1", "shown": true, "notes": {"plan": "", "site": "", "turnover": "", "compare": "The same wall."}}'),
      ('one stage and the pair, switched on',                    'accepted', '{"plan": null, "site": null, "turnover": "#3", "before": "#4", "after": "#3", "shown": true, "notes": @N}'),
      ('two stages and the pair, switched on',                   'accepted', '{"plan": "#1", "site": null, "turnover": "#3", "before": "#4", "after": "#3", "shown": true, "notes": @N}'),
      ('the three stages, switched off',                         'accepted', '{"plan": "#1", "site": "#2", "turnover": "#3", "before": null, "after": null, "shown": false, "notes": @N}'),
      ('one stage only, switched off',                           'accepted', '{"plan": null, "site": "#2", "turnover": null, "before": null, "after": null, "shown": false, "notes": @N}'),
      ('the before/after pair only, switched off',               'accepted', '{"plan": null, "site": null, "turnover": null, "before": "#4", "after": "#1", "shown": false, "notes": @N}'),
      ('a description only, no photo yet',                       'accepted', '{"plan": null, "site": null, "turnover": null, "before": null, "after": null, "shown": false, "notes": {"plan": "", "site": "Tiles going in.", "turnover": "", "compare": ""}}'),
      ('switched on with one stage only',                        'refused',  '{"plan": null, "site": null, "turnover": "#3", "before": null, "after": null, "shown": true, "notes": @N}'),
      ('switched on with one stage and descriptions',            'refused',  '{"plan": "#1", "site": null, "turnover": null, "before": null, "after": null, "shown": true, "notes": {"plan": "Bare.", "site": "Soon.", "turnover": "", "compare": ""}}'),
      ('switched on with a description only',                    'refused',  '{"plan": null, "site": null, "turnover": null, "before": null, "after": null, "shown": true, "notes": {"plan": "Soon.", "site": "", "turnover": "", "compare": ""}}'),
      ('switched on with nothing in it',                         'refused',  '{"plan": null, "site": null, "turnover": null, "before": null, "after": null, "shown": true, "notes": @N}'),
      ('nothing in it (no photo, no description)',               'refused',  '{"plan": null, "site": null, "turnover": null, "before": null, "after": null, "shown": false, "notes": @N}'),
      ('switched on with one stage and before without after',    'refused',  '{"plan": "#1", "site": null, "turnover": null, "before": "#4", "after": null, "shown": true, "notes": @N}'),
      ('before without after, two stages',                       'refused',  '{"plan": "#1", "site": "#2", "turnover": null, "before": "#4", "after": null, "shown": true, "notes": @N}'),
      ('after without before, two stages',                       'refused',  '{"plan": "#1", "site": "#2", "turnover": null, "before": null, "after": "#4", "shown": false, "notes": @N}'),
      ('the same photo as before and after, switched on',        'refused',  '{"plan": null, "site": null, "turnover": null, "before": "#4", "after": "#4", "shown": true, "notes": @N}'),
      ('the same photo for two stages, switched on',             'refused',  '{"plan": "#1", "site": "#1", "turnover": null, "before": null, "after": null, "shown": true, "notes": @N}'),
      ('a pair photo that is not among the chosen photos',       'refused',  '{"plan": null, "site": null, "turnover": null, "before": "#9", "after": "#1", "shown": true, "notes": @N}'),
      ('a stage photo that is not among the chosen photos',      'refused',  '{"plan": "#9", "site": "#2", "turnover": null, "before": null, "after": null, "shown": true, "notes": @N}'),
      ('the earlier shape (the five places only)',               'refused',  '{"plan": "#1", "site": "#2", "turnover": "#3", "before": null, "after": null}'),
      ('the switch missing',                                     'refused',  '{"plan": "#1", "site": "#2", "turnover": null, "before": null, "after": null, "notes": @N}'),
      ('the switch as a text',                                   'refused',  '{"plan": "#1", "site": "#2", "turnover": null, "before": null, "after": null, "shown": "true", "notes": @N}'),
      ('the switch empty',                                       'refused',  '{"plan": "#1", "site": "#2", "turnover": null, "before": null, "after": null, "shown": null, "notes": @N}'),
      ('an eighth key',                                          'refused',  '{"plan": "#1", "site": "#2", "turnover": null, "before": null, "after": null, "shown": true, "notes": @N, "extra": null}'),
      ('a description of 201 characters',                        'refused',  '{"plan": "#1", "site": "#2", "turnover": null, "before": null, "after": null, "shown": true, "notes": {"plan": "", "site": "@201", "turnover": "", "compare": ""}}'),
      ('a list instead of the journey',                          'refused',  '["#1", "#2"]'),
      ('an empty journey field',                                 'refused',  'null')
    ) AS t(label, expected, journey)
  LOOP
    v_content := v_base;
    IF v_case.journey IS NOT NULL THEN
      v_text := pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_case.journey,
        '#1', v_ids[1]), '#2', v_ids[2]), '#3', v_ids[3]), '#4', v_ids[4]), '#9', '00000000-0000-4000-8000-000000000009');
      v_text := pg_catalog.replace(pg_catalog.replace(v_text, '@N', v_none), '@201', pg_catalog.repeat('x', 201));
      v_content := v_base || pg_catalog.jsonb_build_object('journey', v_text::jsonb);
    END IF;
    BEGIN
      INSERT INTO pg_temp.p7_selftest (content) VALUES (v_content);
      v_result := 'accepted';
    EXCEPTION WHEN check_violation THEN
      v_result := 'refused';
    END;
    IF v_result <> v_case.expected THEN
      RAISE EXCEPTION 'P7 self-test failed: "%" was %, expected %.', v_case.label, v_result, v_case.expected;
    END IF;
  END LOOP;
  SELECT pg_catalog.count(*) INTO v_rows FROM pg_temp.p7_selftest;

  -- The other fields are checked as before: a ninth field must be the film,
  -- a film must be one of the project's own, and nothing else may be added.
  FOREACH v_content IN ARRAY ARRAY[
    v_base || '{"internal_notes": "x"}'::jsonb,
    v_base || pg_catalog.jsonb_build_object('journey', v_good, 'internal_notes', 'x'),
    v_base || pg_catalog.jsonb_build_object('video', pg_catalog.jsonb_build_object('id', '00000000-0000-4000-8000-0000000000f1', 'seconds', 20)),
    (v_base - 'location'::text) || pg_catalog.jsonb_build_object('journey', v_good),
    '[]'::jsonb
  ] LOOP
    BEGIN
      INSERT INTO pg_temp.p7_selftest (content) VALUES (v_content);
      v_result := 'accepted';
    EXCEPTION WHEN check_violation THEN
      v_result := 'refused';
    END;
    IF v_result <> 'refused' THEN
      RAISE EXCEPTION 'P7 self-test failed: a wrong set of fields was accepted (%).', v_content;
    END IF;
  END LOOP;

  -- The same rule on a later save (UPDATE): a journey that is on can go
  -- from three stages to two, and to the pair alone; it cannot stay on with
  -- one stage and no pair; it can be switched off and taken out again.
  UPDATE pg_temp.p7_selftest SET content = v_base || pg_catalog.jsonb_build_object('journey', v_good);
  UPDATE pg_temp.p7_selftest SET content = v_base || pg_catalog.jsonb_build_object('journey', v_good || '{"site": null}'::jsonb);
  UPDATE pg_temp.p7_selftest SET content = v_base || pg_catalog.jsonb_build_object('journey', v_good
    || pg_catalog.jsonb_build_object('plan', NULL, 'site', NULL, 'turnover', NULL, 'before', v_ids[2], 'after', v_ids[1]));
  BEGIN
    UPDATE pg_temp.p7_selftest SET content = v_base || pg_catalog.jsonb_build_object('journey', v_good || '{"site": null, "turnover": null}'::jsonb);
    v_result := 'accepted';
  EXCEPTION WHEN check_violation THEN
    v_result := 'refused';
  END;
  UPDATE pg_temp.p7_selftest SET content = v_base || pg_catalog.jsonb_build_object('journey', v_good || '{"site": null, "turnover": null, "shown": false}'::jsonb);
  UPDATE pg_temp.p7_selftest SET content = v_base;
  IF v_result <> 'refused' OR v_rows <> 14 OR (SELECT pg_catalog.count(*) FROM pg_temp.p7_selftest) <> v_rows
     OR EXISTS (SELECT 1 FROM pg_temp.p7_selftest AS s WHERE s.content ? 'journey') THEN
    RAISE EXCEPTION 'P7 self-test failed: the rules on a later save are not as designed.';
  END IF;
END
$selftest$;

DROP TABLE pg_temp.p7_selftest;

-- ---------------------------------------------------------------------------
-- Post-checks: the result is exactly as designed, or everything is undone.
-- ---------------------------------------------------------------------------
DO $post$
DECLARE
  v_proc  oid := to_regprocedure('braunwork_private.project_website_stamp()');
  v_after text;
BEGIN
  IF (SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc)
     IS DISTINCT FROM '43762c13c77cd540732afa04865b1c60' THEN
    RAISE EXCEPTION 'P7 post-check failed: the function does not have the designed text.';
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
    RAISE EXCEPTION 'P7 post-check failed: something other than the function text changed (its owner, rights or settings, another function, a trigger, or a stored row).';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t WHERE t.tgfoid = v_proc) <> 1 THEN
    RAISE EXCEPTION 'P7 post-check failed: the function is not used by exactly its one trigger.';
  END IF;
END
$post$;

COMMIT;   -- ROLLBACK; for a dry run
