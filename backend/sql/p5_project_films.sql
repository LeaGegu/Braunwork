-- P5: a film for a project's public page ("Watch the film")
-- Written 2026-12-24. PROPOSED / NOT APPROVED: needs the owner's approval
-- before it runs on the shared database (tools/shared-db/apply.mjs, phases
-- P30 and P31). Never run by the application. One transaction; a dry run
-- changes the last line to ROLLBACK.
--
-- It changes two things:
--
--   1. A new table public.project_videos: the list of a project's uploaded
--      films (internal, like public.project_photos is the list of its
--      photos). The files themselves are <id>.mp4 and <id>.jpg (its still
--      picture) in the private Storage bucket project-videos, which the
--      backend creates private on the first upload. One row per film:
--      id, project_id, width, height, seconds (its length, 1 to 600),
--      bytes, created_by (filled in by the database: the person adding it),
--      created_at.
--        * Row-level security enabled and forced; two policies, both for
--          authenticated only, with exactly the rules of the photo list:
--          active staff see the films; administrators and staff with project
--          access add them. Nobody changes or removes a film row (no policy
--          and no right for that), so a film named in a draft stays what it
--          was when the draft was checked.
--        * Rights: authenticated may SELECT, and INSERT only these six
--          columns: id, project_id, width, height, seconds, bytes. Nothing
--          for anon, service_role or braunwork_function_owner. The public
--          website never reads this table: the backend delivers a film only
--          while a published copy names it (it reads public.project_published
--          only, as before).
--        * A link to public.projects (ON DELETE RESTRICT, like the photos),
--          an index on (project_id, created_at), a CHECK on the sizes
--          (width and height 1 to 4000 pixels, seconds 1 to 600, bytes 1 to
--          41943040 = 40 MB, the backend's own limit for a stored film).
--
--   2. The text of the trigger function braunwork_private.project_website_
--      stamp(), the check every website draft of a project passes when it
--      is saved (P2 added it; P3 and P4 gave it the Build Journey). The
--      public side may now have a ninth field, "video":
--          { "id": "<uuid>", "seconds": <1 to 600> }
--      exactly these two keys; id must be one of THIS project's films in
--      public.project_videos, with the same length. Everything else it
--      checks is unchanged (the seven fields, the Build Journey).
--
-- The rules of the "video" field are the same as in
-- shared/projectWebsiteSpec.js (a test compares the two).
--
-- What does not change
--   * Every stored row. No stored draft or published copy has "video" (the
--     function before this script refuses it), and one without "video" is
--     valid before and after, so nothing is rewritten, seeded or deleted.
--   * The publish rule (braunwork_private.project_website_publish(), not
--     touched): only the saved draft can be published, so a film becomes
--     public only when an administrator publishes a draft that has it.
--   * The function's owner, rights and settings: still SECURITY INVOKER
--     with an empty search path, still no EXECUTE right for anyone, still
--     calling nothing else in braunwork_private. Reading the film list runs
--     with the rights of the person saving the draft (an administrator or
--     an editor, who are active staff and may see every film).
--   * Every other function, trigger, table, policy, right, role and
--     membership. No new function and no trigger on the new table.
--
-- Safeguards in this file: a preflight (the function must have exactly its
-- P4 text; no film table yet; no stored row has "video"); a self-test of
-- the new function on a temporary table inside this transaction (accepted
-- and refused films, with made-up film rows in the brand-new table that are
-- undone again inside the test itself: no real row is read or written);
-- post-checks of the new table, its rules and rights, and of fingerprints
-- taken before the change. Any failure undoes everything.
--
-- Rollback: backend/sql/p5_project_films_rollback.sql (possible only while
-- no film was uploaded and no stored draft or published copy has a film).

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
     OR to_regclass('public.projects') IS NULL OR to_regclass('public.project_photos') IS NULL
     OR to_regclass('public.project_editors') IS NULL OR to_regclass('public.staff_profiles') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'P5 preflight failed: Projects (P1) and the project website side (P2) are not applied here.';
  END IF;
  -- This script must see every stored row (the tables have forced
  -- row-level security), or its checks of the stored rows would mean nothing.
  IF NOT (SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'P5 preflight failed: the role running this script cannot see every stored row.';
  END IF;
  IF to_regclass('public.project_videos') IS NOT NULL THEN
    RAISE EXCEPTION 'P5 preflight failed: public.project_videos exists already.';
  END IF;
  SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) INTO v_src FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc;
  IF v_src = '7909b7ea81212b06fdc8e287d1a001b1' THEN
    RAISE EXCEPTION 'P5 preflight failed: the films are already applied (the function has its P5 text).';
  END IF;
  IF v_src IN ('ef39b60f78dc82e67227ea31e186255c', 'b6c235ca6a28706e50ce28e691bc4312') THEN
    RAISE EXCEPTION 'P5 preflight failed: the Build Journey scripts (P3, P4) are not both applied here.';
  END IF;
  IF v_src <> '33a56a9055996debe4a6d7df319e324a' THEN
    RAISE EXCEPTION 'P5 preflight failed: braunwork_private.project_website_stamp() does not have its P4 text.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p
                  WHERE p.oid = v_proc
                    AND p.proowner = (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user)
                    AND NOT p.prosecdef AND p.provolatile = 'v' AND p.prorettype = 'trigger'::regtype
                    AND p.proconfig = ARRAY['search_path=""']::text[]) THEN
    RAISE EXCEPTION 'P5 preflight failed: the function is not owned by the role running this script, or its settings are not the designed ones.';
  END IF;
  IF (SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = 'public.project_photos'::regclass)
     <> (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'P5 preflight failed: the project tables are not owned by the role running this script.';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t WHERE t.tgfoid = v_proc) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger AS t
                     WHERE t.tgfoid = v_proc AND t.tgrelid = 'public.project_website'::regclass
                       AND t.tgname = 'project_website_stamp' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'P5 preflight failed: the function is not used by exactly the one trigger on public.project_website.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.project_website AS w WHERE w.content ? 'video')
     OR EXISTS (SELECT 1 FROM public.project_published AS pp WHERE pp.content ? 'video') THEN
    RAISE EXCEPTION 'P5 preflight failed: a stored draft or published copy already has a film.';
  END IF;
  -- Fingerprints of everything around the change, compared at the end:
  -- the function's owner, rights and settings; every other function; the
  -- triggers of the project tables (not the link's own internal ones);
  -- every policy; the owner, row-level security and rights of every table.
  PERFORM pg_catalog.set_config('braunwork.p5_before', pg_catalog.concat_ws('/',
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
        WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.attnum > 0 AND NOT a.attisdropped)), true);
END
$pre$;

-- ---------------------------------------------------------------------------
-- 1. The list of a project's films. The link to public.projects is added at
--    the very end, after the self-test (see there).
-- ---------------------------------------------------------------------------
CREATE TABLE public.project_videos (
  id          uuid PRIMARY KEY,
  project_id  uuid NOT NULL,
  width       integer NOT NULL,
  height      integer NOT NULL,
  seconds     integer NOT NULL,
  bytes       integer NOT NULL,
  created_by  uuid DEFAULT auth.uid(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_videos_size_check CHECK (
    width BETWEEN 1 AND 4000 AND height BETWEEN 1 AND 4000 AND seconds BETWEEN 1 AND 600 AND bytes BETWEEN 1 AND 41943040)
);
COMMENT ON TABLE public.project_videos IS
  'Uploaded project films (internal). The film is <id>.mp4 and its still picture <id>.jpg in the private bucket project-videos.';

CREATE INDEX project_videos_project_idx ON public.project_videos (project_id, created_at);

ALTER TABLE public.project_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_videos FORCE ROW LEVEL SECURITY;

-- The same rules as the photo list (a post-check compares them).
CREATE POLICY "Active staff can view project films" ON public.project_videos
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true));

CREATE POLICY "Project managers can add project films" ON public.project_videos
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin'
                              OR EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id))));

REVOKE ALL ON TABLE public.project_videos FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.project_videos TO authenticated;
GRANT INSERT (id, project_id, width, height, seconds, bytes) ON TABLE public.project_videos TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. The draft check: the same function; only the count of fields and the
--    part that checks the film are new. It still runs with the rights of
--    the person making the change (SECURITY INVOKER) and calls nothing else
--    in braunwork_private. CREATE OR REPLACE keeps the owner, the rights and
--    the trigger that uses it.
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

-- ---------------------------------------------------------------------------
-- Self-test: the new function, on a temporary table with the draft table's
-- columns. The film cases need film rows, and the function reads them from
-- public.project_videos itself: two made-up films (of two made-up projects;
-- the link to public.projects does not exist yet) are added inside an inner
-- block that always ends by undoing itself. No real row is read or written.
-- ---------------------------------------------------------------------------
CREATE TEMPORARY TABLE p5_selftest (
  project_id  uuid,
  content     jsonb,
  created_by  uuid,
  updated_by  uuid,
  created_at  timestamptz,
  updated_at  timestamptz
) ON COMMIT DROP;
CREATE TRIGGER p5_selftest_stamp BEFORE INSERT OR UPDATE ON pg_temp.p5_selftest
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.project_website_stamp();

DO $selftest$
DECLARE
  v_project constant uuid := '00000000-0000-4000-8000-0000000000a1';
  v_other   constant uuid := '00000000-0000-4000-8000-0000000000a2';
  -- @F: a film of v_project, 64 seconds; @G: a film of the other project,
  -- 64 seconds; @X: a well-formed id that is no film.
  v_film    constant text := '00000000-0000-4000-8000-0000000000f1';
  v_foreign constant text := '00000000-0000-4000-8000-0000000000f2';
  v_ids  constant text[] := ARRAY['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002',
                                  '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004'];
  v_base constant jsonb := pg_catalog.jsonb_build_object('title', 'Self-test', 'description', '', 'category', '', 'location', '',
    'year', NULL, 'cover_photo_id', v_ids[1], 'photo_ids', pg_catalog.to_jsonb(v_ids));
  v_journey constant jsonb := pg_catalog.jsonb_build_object('plan', v_ids[2], 'site', v_ids[3], 'turnover', v_ids[4], 'before', NULL, 'after', NULL,
    'shown', true, 'notes', '{"plan": "", "site": "", "turnover": "", "compare": ""}'::jsonb);
  v_good    constant jsonb := pg_catalog.jsonb_build_object('id', v_film, 'seconds', 64);
  v_case    record;
  v_text    text;
  v_content jsonb;
  v_result  text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.project_videos) THEN
    RAISE EXCEPTION 'P5 self-test failed: the new film table is not empty.';
  END IF;
  BEGIN
    INSERT INTO public.project_videos (id, project_id, width, height, seconds, bytes)
    VALUES (v_film::uuid, v_project, 1600, 900, 64, 1000), (v_foreign::uuid, v_other, 900, 1600, 64, 1000);

    FOR v_case IN
      SELECT * FROM (VALUES
        ('no film (the seven fields as before)',     'accepted', false, NULL),
        ('a film of this project',                   'accepted', false, '{"id": "@F", "seconds": 64}'),
        ('a film and a Build Journey (nine fields)', 'accepted', true,  '{"id": "@F", "seconds": 64}'),
        ('a Build Journey without a film',           'accepted', true,  NULL),
        ('the film of another project',              'refused',  false, '{"id": "@G", "seconds": 64}'),
        ('a film id that is no film',                'refused',  false, '{"id": "@X", "seconds": 64}'),
        ('this film with another length',            'refused',  false, '{"id": "@F", "seconds": 65}'),
        ('a length of 0',                            'refused',  false, '{"id": "@F", "seconds": 0}'),
        ('a length of 601',                          'refused',  false, '{"id": "@F", "seconds": 601}'),
        ('a negative length',                        'refused',  false, '{"id": "@F", "seconds": -64}'),
        ('a length with a fraction',                 'refused',  false, '{"id": "@F", "seconds": 64.5}'),
        ('a length written as 64.0',                 'refused',  false, '{"id": "@F", "seconds": 64.0}'),
        ('the length as a text',                     'refused',  false, '{"id": "@F", "seconds": "64"}'),
        ('the length empty (null)',                  'refused',  false, '{"id": "@F", "seconds": null}'),
        ('the length missing',                       'refused',  false, '{"id": "@F"}'),
        ('the id missing',                           'refused',  false, '{"seconds": 64}'),
        ('a third key',                              'refused',  false, '{"id": "@F", "seconds": 64, "title": "x"}'),
        ('the id in capitals',                       'refused',  false, '{"id": "@U", "seconds": 64}'),
        ('an id that is no uuid',                    'refused',  false, '{"id": "film.mp4", "seconds": 64}'),
        ('the id as a number',                       'refused',  false, '{"id": 1, "seconds": 64}'),
        ('the film empty (null)',                    'refused',  false, 'null'),
        ('a list instead of the film',               'refused',  false, '["@F", 64]'),
        ('a text instead of the film',               'refused',  false, '"@F"'),
        ('a number instead of the film',             'refused',  false, '64'),
        ('an empty object',                          'refused',  false, '{}')
      ) AS t(label, expected, with_journey, video)
    LOOP
      v_content := v_base;
      IF v_case.with_journey THEN
        v_content := v_content || pg_catalog.jsonb_build_object('journey', v_journey);
      END IF;
      IF v_case.video IS NOT NULL THEN
        v_text := pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_case.video,
          '@F', v_film), '@G', v_foreign), '@X', '00000000-0000-4000-8000-0000000000f9'), '@U', pg_catalog.upper(v_film));
        v_content := v_content || pg_catalog.jsonb_build_object('video', v_text::jsonb);
      END IF;
      BEGIN
        INSERT INTO pg_temp.p5_selftest (project_id, content) VALUES (v_project, v_content);
        v_result := 'accepted';
      EXCEPTION WHEN check_violation THEN
        v_result := 'refused';
      END;
      IF v_result <> v_case.expected THEN
        RAISE EXCEPTION 'P5 self-test failed: "%" was %, expected %.', v_case.label, v_result, v_case.expected;
      END IF;
    END LOOP;

    -- A further field must be the journey or the film, and nothing may come
    -- on top of them.
    FOREACH v_content IN ARRAY ARRAY[
      v_base || '{"internal_notes": "x"}'::jsonb,
      v_base || pg_catalog.jsonb_build_object('video', v_good, 'internal_notes', 'x'),
      v_base || pg_catalog.jsonb_build_object('video', v_good, 'journey', v_journey, 'internal_notes', 'x'),
      (v_base - 'location'::text) || pg_catalog.jsonb_build_object('video', v_good),
      (v_base - 'location'::text) || pg_catalog.jsonb_build_object('video', v_good, 'journey', v_journey)
    ] LOOP
      BEGIN
        INSERT INTO pg_temp.p5_selftest (project_id, content) VALUES (v_project, v_content);
        v_result := 'accepted';
      EXCEPTION WHEN check_violation THEN
        v_result := 'refused';
      END;
      IF v_result <> 'refused' THEN
        RAISE EXCEPTION 'P5 self-test failed: a wrong set of fields was accepted (%).', v_content;
      END IF;
    END LOOP;

    -- The same rules on a later save (UPDATE): a film can be put in and
    -- taken out again; moving a draft to the other project does not happen
    -- (the project stays), so that project's film is refused.
    DELETE FROM pg_temp.p5_selftest;
    INSERT INTO pg_temp.p5_selftest (project_id, content) VALUES (v_project, v_base);
    UPDATE pg_temp.p5_selftest SET content = v_base || pg_catalog.jsonb_build_object('video', v_good);
    UPDATE pg_temp.p5_selftest SET content = v_base;
    BEGIN
      UPDATE pg_temp.p5_selftest SET project_id = v_other,
        content = v_base || pg_catalog.jsonb_build_object('video', pg_catalog.jsonb_build_object('id', v_foreign, 'seconds', 64));
      v_result := 'accepted';
    EXCEPTION WHEN check_violation THEN
      v_result := 'refused';
    END;
    IF v_result <> 'refused'
       OR (SELECT pg_catalog.count(*) FROM pg_temp.p5_selftest) <> 1
       OR EXISTS (SELECT 1 FROM pg_temp.p5_selftest AS s WHERE s.project_id <> v_project OR s.content ? 'video') THEN
      RAISE EXCEPTION 'P5 self-test failed: the rules on a later save are not as designed.';
    END IF;

    -- Done: undo the made-up film rows (and the test rows) by leaving this
    -- block with its own signal.
    RAISE EXCEPTION 'P5 self-test passed.' USING ERRCODE = 'BWP5T';
  EXCEPTION WHEN SQLSTATE 'BWP5T' THEN
    NULL;
  END;
  IF EXISTS (SELECT 1 FROM public.project_videos) OR EXISTS (SELECT 1 FROM pg_temp.p5_selftest) THEN
    RAISE EXCEPTION 'P5 self-test failed: its made-up rows were not undone.';
  END IF;
END
$selftest$;

DROP TABLE pg_temp.p5_selftest;

-- The link to the projects, now that the test rows are gone (the table is
-- empty, so this checks nothing old and holds the projects table only for
-- a moment).
ALTER TABLE public.project_videos
  ADD CONSTRAINT project_videos_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects (id) ON DELETE RESTRICT;

-- ---------------------------------------------------------------------------
-- Post-checks: the result is exactly as designed, or everything is undone.
-- ---------------------------------------------------------------------------
DO $post$
DECLARE
  v_proc  oid := to_regprocedure('braunwork_private.project_website_stamp()');
  v_table oid := to_regclass('public.project_videos');
  v_after text;
  v_count integer;
BEGIN
  IF (SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc)
     IS DISTINCT FROM '7909b7ea81212b06fdc8e287d1a001b1' THEN
    RAISE EXCEPTION 'P5 post-check failed: the function does not have the designed text.';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t WHERE t.tgfoid = v_proc) <> 1 THEN
    RAISE EXCEPTION 'P5 post-check failed: the function is not used by exactly its one trigger.';
  END IF;
  -- Everything around the change is as it was (the new table, its columns
  -- and its two policies left out).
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
         FROM pg_catalog.pg_policy AS pol WHERE pol.polrelid <> v_table),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s|%s|%s|%s', c.oid, c.relname, c.relowner, c.relacl, c.relrowsecurity, c.relforcerowsecurity), E'\n' ORDER BY c.oid))
         FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND c.oid <> v_table),
      (SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.format('%s|%s|%s', a.attrelid, a.attname, a.attacl), E'\n' ORDER BY a.attrelid, a.attnum))
         FROM pg_catalog.pg_attribute AS a JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.attnum > 0 AND NOT a.attisdropped
          AND c.oid <> v_table));
  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.p5_before') THEN
    RAISE EXCEPTION 'P5 post-check failed: something other than the function text and the new table changed.';
  END IF;

  -- The new table: owner, row-level security, columns, rules, link, index.
  IF (SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = v_table)
     <> (SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = 'public.project_photos'::regclass)
     OR NOT (SELECT c.relrowsecurity AND c.relforcerowsecurity FROM pg_catalog.pg_class AS c WHERE c.oid = v_table) THEN
    RAISE EXCEPTION 'P5 post-check failed: the film table has another owner than the photo list, or row-level security is not enabled and forced.';
  END IF;
  IF (SELECT pg_catalog.string_agg(pg_catalog.format('%s %s %s %s', a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull,
            COALESCE(pg_catalog.pg_get_expr(d.adbin, d.adrelid), '-')), ', ' ORDER BY a.attnum)
        FROM pg_catalog.pg_attribute AS a LEFT JOIN pg_catalog.pg_attrdef AS d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = v_table AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'id uuid t -, project_id uuid t -, width integer t -, height integer t -, seconds integer t -, '
                      'bytes integer t -, created_by uuid f auth.uid(), created_at timestamp with time zone t now()' THEN
    RAISE EXCEPTION 'P5 post-check failed: the columns of the film table are not the designed ones.';
  END IF;
  IF (SELECT pg_catalog.string_agg(pg_catalog.format('%s %s', k.conname, k.contype), ' | ' ORDER BY k.conname)
        FROM pg_catalog.pg_constraint AS k WHERE k.conrelid = v_table)
     IS DISTINCT FROM 'project_videos_pkey p | project_videos_project_id_fkey f | project_videos_size_check c'
     OR (SELECT pg_catalog.pg_get_constraintdef(k.oid) FROM pg_catalog.pg_constraint AS k WHERE k.conrelid = v_table AND k.conname = 'project_videos_pkey')
        IS DISTINCT FROM 'PRIMARY KEY (id)'
     -- (Compared without brackets and spaces: how deeply PostgreSQL nests the
     -- brackets of a rule when it prints it is not part of the rule.)
     OR (SELECT pg_catalog.regexp_replace(pg_catalog.pg_get_constraintdef(k.oid), '[() ]', '', 'g') FROM pg_catalog.pg_constraint AS k
          WHERE k.conrelid = v_table AND k.conname = 'project_videos_size_check')
        IS DISTINCT FROM 'CHECKwidth>=1ANDwidth<=4000ANDheight>=1ANDheight<=4000ANDseconds>=1ANDseconds<=600ANDbytes>=1ANDbytes<=41943040'
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint AS k
                     WHERE k.conrelid = v_table AND k.conname = 'project_videos_project_id_fkey' AND k.contype = 'f'
                       AND k.confrelid = 'public.projects'::regclass AND k.confdeltype = 'r' AND k.convalidated
                       AND k.conkey = ARRAY[(SELECT a.attnum FROM pg_catalog.pg_attribute AS a WHERE a.attrelid = v_table AND a.attname = 'project_id')]
                       AND k.confkey = ARRAY[(SELECT a.attnum FROM pg_catalog.pg_attribute AS a WHERE a.attrelid = 'public.projects'::regclass AND a.attname = 'id')]) THEN
    RAISE EXCEPTION 'P5 post-check failed: the key, the link to the projects or the size check of the film table is not the designed one.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_indexes AS i
                  WHERE i.schemaname = 'public' AND i.tablename = 'project_videos' AND i.indexname = 'project_videos_project_idx'
                    AND i.indexdef = 'CREATE INDEX project_videos_project_idx ON public.project_videos USING btree (project_id, created_at)')
     OR (SELECT pg_catalog.count(*) FROM pg_catalog.pg_index AS i WHERE i.indrelid = v_table) <> 2 THEN
    RAISE EXCEPTION 'P5 post-check failed: the indexes of the film table are not the designed ones.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger AS t WHERE t.tgrelid = v_table AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'P5 post-check failed: the film table has a trigger.';
  END IF;
  -- Exactly two policies, for authenticated only, each with the very rule
  -- of its counterpart on the photo list.
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_policy AS p WHERE p.polrelid = v_table;
  IF v_count <> 2
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS p
                 WHERE p.polrelid = v_table
                   AND (p.polroles <> ARRAY[(SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'authenticated')] OR NOT p.polpermissive))
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS v, pg_catalog.pg_policy AS ph
                     WHERE v.polrelid = v_table AND v.polname = 'Active staff can view project films' AND v.polcmd = 'r'
                       AND ph.polrelid = 'public.project_photos'::regclass AND ph.polname = 'Active staff can view project photos'
                       AND pg_catalog.pg_get_expr(v.polqual, v.polrelid) = pg_catalog.pg_get_expr(ph.polqual, ph.polrelid)
                       AND v.polwithcheck IS NULL)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS v, pg_catalog.pg_policy AS ph
                     WHERE v.polrelid = v_table AND v.polname = 'Project managers can add project films' AND v.polcmd = 'a'
                       AND ph.polrelid = 'public.project_photos'::regclass AND ph.polname = 'Project managers can add project photos'
                       AND pg_catalog.pg_get_expr(v.polwithcheck, v.polrelid) = pg_catalog.pg_get_expr(ph.polwithcheck, ph.polrelid)
                       AND v.polqual IS NULL) THEN
    RAISE EXCEPTION 'P5 post-check failed: the policies of the film table are not the designed ones.';
  END IF;
  -- Rights: nothing for anon, service_role and braunwork_function_owner;
  -- authenticated reads, and adds only the six columns.
  IF EXISTS (
    SELECT 1
      FROM (VALUES ('anon'), ('service_role'), ('braunwork_function_owner')) AS r(name)
      JOIN pg_catalog.pg_roles AS pr ON pr.rolname = r.name
     CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) AS x(priv)
     WHERE pg_catalog.has_table_privilege(r.name, 'public.project_videos', x.priv)
        OR pg_catalog.has_any_column_privilege(r.name, 'public.project_videos', 'SELECT, INSERT, UPDATE, REFERENCES')) THEN
    RAISE EXCEPTION 'P5 post-check failed: anon, service_role or braunwork_function_owner has a right on the film table.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.project_videos', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_videos', 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_videos', 'UPDATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_videos', 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_videos', 'TRUNCATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_videos', 'REFERENCES')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_videos', 'TRIGGER')
     OR pg_catalog.has_any_column_privilege('authenticated', 'public.project_videos', 'UPDATE, REFERENCES')
     OR (SELECT pg_catalog.string_agg(a.attname::text, ',' ORDER BY a.attnum) FROM pg_catalog.pg_attribute AS a
          WHERE a.attrelid = v_table AND a.attnum > 0 AND NOT a.attisdropped
            AND pg_catalog.has_column_privilege('authenticated', v_table, a.attnum, 'INSERT'))
        IS DISTINCT FROM 'id,project_id,width,height,seconds,bytes' THEN
    RAISE EXCEPTION 'P5 post-check failed: the rights of authenticated on the film table are not the designed ones.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.aclexplode((SELECT c.relacl FROM pg_catalog.pg_class AS c WHERE c.oid = v_table)) AS acl
              WHERE acl.grantee NOT IN ((SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = v_table),
                                        (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'authenticated'))) THEN
    RAISE EXCEPTION 'P5 post-check failed: another role has a right on the film table.';
  END IF;
  -- Nothing stored: no film, and no draft or published copy with a film.
  IF EXISTS (SELECT 1 FROM public.project_videos)
     OR EXISTS (SELECT 1 FROM public.project_website AS w WHERE w.content ? 'video')
     OR EXISTS (SELECT 1 FROM public.project_published AS pp WHERE pp.content ? 'video') THEN
    RAISE EXCEPTION 'P5 post-check failed: a film row or a stored film exists although nothing was written.';
  END IF;
END
$post$;

-- Tell the API layer (PostgREST) about the new table when this commits.
NOTIFY pgrst, 'reload schema';

COMMIT;   -- ROLLBACK; for a dry run
