-- P3: the Build Journey of a project's public side (an optional eighth field)
-- Written 2026-12-23. PROPOSED: needs the owner's approval before it runs on
-- the shared database (tools/shared-db/apply.mjs, phases P22 and P23).
-- Never run by the application. One transaction; a dry run changes the last
-- line to ROLLBACK.
--
-- It changes ONE thing: the text of the trigger function
-- braunwork_private.project_website_stamp(), the check every website draft
-- of a project passes when it is saved. P2 added that function
-- (backend/sql/p2_project_website.sql, which must be applied first).
--
--   Before  a draft has exactly seven fields: title, description, category,
--           location, year, cover_photo_id, photo_ids.
--   After   the same seven and, OPTIONALLY, an eighth: "journey". It says
--           which of the chosen photos stands for each stage of the
--           project's Build Journey on the public website:
--             plan, site, turnover   one photo each, or empty
--             before, after          the same spot twice: both or neither
--
-- The rules of a journey (the same as in shared/projectWebsiteSpec.js; a
-- test compares the two): exactly these five places; each is empty (null)
-- or one of the draft's own photo_ids; the three stages use different
-- photos; before and after are two different photos; at least one place is
-- filled (a public side without a journey simply has no such field).
--
-- What does not change
--   * Every stored row. A draft or published copy without "journey" is
--     valid before and after, so nothing is rewritten, seeded or deleted.
--   * Both tables with their columns, policies, grants and triggers; the
--     publish rule (only the saved draft can be published, so a journey
--     becomes public only when an administrator publishes it); the photo
--     guard. A journey photo is always one of photo_ids, so the guard and
--     the public photo delivery, which both go by photo_ids, cover it.
--   * The function's owner, rights and settings: still SECURITY INVOKER
--     with an empty search path, still no EXECUTE right for anyone, still
--     calling nothing else in braunwork_private.
--   * Every other function, every trigger, every role and membership.
--   No table, column, policy, grant, role or new function is added.
--
-- Safeguards in this file: a preflight (the function must have exactly its
-- P2 text; no stored row has a journey yet); a self-test of the new function
-- on a temporary table inside this transaction (accepted and refused
-- journeys; no real row is touched and the table is gone before the end);
-- post-checks against fingerprints taken before the change. Any failure
-- undoes everything.
--
-- Rollback: backend/sql/p3_project_journey_rollback.sql (possible only
-- while no stored draft or published copy has a journey).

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
  IF to_regclass('public.project_website') IS NULL OR to_regclass('public.project_published') IS NULL OR v_proc IS NULL THEN
    RAISE EXCEPTION 'P3 preflight failed: the project website side (P2) is not applied here.';
  END IF;
  -- This script must see every stored row (the two tables have forced
  -- row-level security), or its checks of the stored rows would mean nothing.
  IF NOT (SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'P3 preflight failed: the role running this script cannot see every stored row.';
  END IF;
  SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) INTO v_src FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc;
  IF v_src = 'ef39b60f78dc82e67227ea31e186255c' THEN
    RAISE EXCEPTION 'P3 preflight failed: the Build Journey is already applied (the function has its P3 text).';
  END IF;
  IF v_src <> 'b6c235ca6a28706e50ce28e691bc4312' THEN
    RAISE EXCEPTION 'P3 preflight failed: braunwork_private.project_website_stamp() does not have its P2 text.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p
                  WHERE p.oid = v_proc
                    AND p.proowner = (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user)
                    AND NOT p.prosecdef AND p.provolatile = 'v' AND p.prorettype = 'trigger'::regtype
                    AND p.proconfig = ARRAY['search_path=""']::text[]) THEN
    RAISE EXCEPTION 'P3 preflight failed: the function is not owned by the role running this script, or its settings are not the P2 ones.';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t WHERE t.tgfoid = v_proc) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger AS t
                     WHERE t.tgfoid = v_proc AND t.tgrelid = 'public.project_website'::regclass
                       AND t.tgname = 'project_website_stamp' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'P3 preflight failed: the function is not used by exactly the one trigger on public.project_website.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.project_website AS w WHERE w.content ? 'journey')
     OR EXISTS (SELECT 1 FROM public.project_published AS pp WHERE pp.content ? 'journey') THEN
    RAISE EXCEPTION 'P3 preflight failed: a stored draft or published copy already has a journey.';
  END IF;
  PERFORM pg_catalog.set_config('braunwork.p3_before', pg_catalog.concat_ws('/',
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

-- ---------------------------------------------------------------------------
-- The change: the same function with the optional journey. It still runs
-- with the rights of the person making the change (SECURITY INVOKER) and
-- calls nothing else in braunwork_private. CREATE OR REPLACE keeps the
-- owner, the rights and the trigger that uses it.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Self-test: the new function, on a temporary table with the draft table's
-- columns. No real row is read or written here.
-- ---------------------------------------------------------------------------
CREATE TEMPORARY TABLE p3_selftest (
  project_id  uuid,
  content     jsonb,
  created_by  uuid,
  updated_by  uuid,
  created_at  timestamptz,
  updated_at  timestamptz
) ON COMMIT DROP;
CREATE TRIGGER p3_selftest_stamp BEFORE INSERT OR UPDATE ON pg_temp.p3_selftest
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.project_website_stamp();

DO $selftest$
DECLARE
  -- #1 to #4 are the chosen photos; #9 is a photo that is not chosen.
  v_ids  constant text[] := ARRAY['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002',
                                  '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004'];
  v_base constant jsonb := pg_catalog.jsonb_build_object('title', 'Self-test', 'description', '', 'category', '', 'location', '',
    'year', NULL, 'cover_photo_id', v_ids[1], 'photo_ids', pg_catalog.to_jsonb(v_ids));
  v_case    record;
  v_text    text;
  v_content jsonb;
  v_result  text;
BEGIN
  FOR v_case IN
    SELECT * FROM (VALUES
      ('no journey (the seven fields as before)',            'accepted', NULL),
      ('all five places',                                    'accepted', '{"plan": "#1", "site": "#2", "turnover": "#3", "before": "#4", "after": "#3"}'),
      ('two stages only',                                    'accepted', '{"plan": "#1", "site": null, "turnover": "#3", "before": null, "after": null}'),
      ('one stage only',                                     'accepted', '{"plan": null, "site": "#2", "turnover": null, "before": null, "after": null}'),
      ('the before/after pair only',                         'accepted', '{"plan": null, "site": null, "turnover": null, "before": "#4", "after": "#1"}'),
      ('nothing chosen',                                     'refused',  '{"plan": null, "site": null, "turnover": null, "before": null, "after": null}'),
      ('a place missing',                                    'refused',  '{"plan": "#1", "site": "#2", "turnover": "#3", "before": null}'),
      ('a sixth place',                                      'refused',  '{"plan": "#1", "site": null, "turnover": null, "before": null, "after": null, "extra": null}'),
      ('a wrong place name',                                 'refused',  '{"plan": "#1", "site": null, "handover": null, "before": null, "after": null}'),
      ('a photo that is not among the chosen photos',        'refused',  '{"plan": "#9", "site": null, "turnover": null, "before": null, "after": null}'),
      ('something that is not a photo id',                   'refused',  '{"plan": "plan.webp", "site": null, "turnover": null, "before": null, "after": null}'),
      ('a number instead of a photo',                        'refused',  '{"plan": 1, "site": null, "turnover": null, "before": null, "after": null}'),
      ('a list instead of a photo',                          'refused',  '{"plan": ["#1"], "site": null, "turnover": null, "before": null, "after": null}'),
      ('the same photo for two stages',                      'refused',  '{"plan": "#1", "site": "#1", "turnover": null, "before": null, "after": null}'),
      ('before without after',                               'refused',  '{"plan": "#1", "site": "#2", "turnover": null, "before": "#4", "after": null}'),
      ('after without before',                               'refused',  '{"plan": "#1", "site": "#2", "turnover": null, "before": null, "after": "#4"}'),
      ('the same photo as before and after',                 'refused',  '{"plan": null, "site": null, "turnover": null, "before": "#4", "after": "#4"}'),
      ('a list instead of the five places',                  'refused',  '["#1", "#2"]'),
      ('a text instead of the five places',                  'refused',  '"#1"'),
      ('an empty journey field',                             'refused',  'null')
    ) AS t(label, expected, journey)
  LOOP
    v_content := v_base;
    IF v_case.journey IS NOT NULL THEN
      v_text := pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_case.journey,
        '#1', v_ids[1]), '#2', v_ids[2]), '#3', v_ids[3]), '#4', v_ids[4]), '#9', '00000000-0000-4000-8000-000000000009');
      v_content := v_base || pg_catalog.jsonb_build_object('journey', v_text::jsonb);
    END IF;
    BEGIN
      INSERT INTO pg_temp.p3_selftest (content) VALUES (v_content);
      v_result := 'accepted';
    EXCEPTION WHEN check_violation THEN
      v_result := 'refused';
    END;
    IF v_result <> v_case.expected THEN
      RAISE EXCEPTION 'P3 self-test failed: "%" was %, expected %.', v_case.label, v_result, v_case.expected;
    END IF;
  END LOOP;

  -- An eighth field must be the journey, and nothing may come on top of it.
  FOREACH v_content IN ARRAY ARRAY[
    v_base || '{"internal_notes": "x"}'::jsonb,
    v_base || pg_catalog.jsonb_build_object('journey', pg_catalog.jsonb_build_object('plan', v_ids[1], 'site', NULL, 'turnover', NULL, 'before', NULL, 'after', NULL), 'internal_notes', 'x'),
    v_base - 'location',
    '[]'::jsonb
  ] LOOP
    BEGIN
      INSERT INTO pg_temp.p3_selftest (content) VALUES (v_content);
      v_result := 'accepted';
    EXCEPTION WHEN check_violation THEN
      v_result := 'refused';
    END;
    IF v_result <> 'refused' THEN
      RAISE EXCEPTION 'P3 self-test failed: a wrong set of fields was accepted (%).', v_content;
    END IF;
  END LOOP;

  -- The same rules on a later save (UPDATE), and a journey can be taken out again.
  UPDATE pg_temp.p3_selftest SET content = v_base
    || pg_catalog.jsonb_build_object('journey', pg_catalog.jsonb_build_object('plan', v_ids[2], 'site', v_ids[3], 'turnover', NULL, 'before', NULL, 'after', NULL));
  UPDATE pg_temp.p3_selftest SET content = v_base;
  BEGIN
    UPDATE pg_temp.p3_selftest SET content = v_base
      || pg_catalog.jsonb_build_object('journey', pg_catalog.jsonb_build_object('plan', v_ids[2], 'site', v_ids[2], 'turnover', NULL, 'before', NULL, 'after', NULL));
    v_result := 'accepted';
  EXCEPTION WHEN check_violation THEN
    v_result := 'refused';
  END;
  IF v_result <> 'refused' OR (SELECT pg_catalog.count(*) FROM pg_temp.p3_selftest) <> 5
     OR EXISTS (SELECT 1 FROM pg_temp.p3_selftest AS s WHERE s.content ? 'journey') THEN
    RAISE EXCEPTION 'P3 self-test failed: the rules on a later save are not as designed.';
  END IF;
END
$selftest$;

DROP TABLE pg_temp.p3_selftest;

-- ---------------------------------------------------------------------------
-- Post-checks: the result is exactly as designed, or everything is undone.
-- ---------------------------------------------------------------------------
DO $post$
DECLARE
  v_proc  oid := to_regprocedure('braunwork_private.project_website_stamp()');
  v_after text;
BEGIN
  IF (SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r', '')) FROM pg_catalog.pg_proc AS p WHERE p.oid = v_proc)
     IS DISTINCT FROM 'ef39b60f78dc82e67227ea31e186255c' THEN
    RAISE EXCEPTION 'P3 post-check failed: the function does not have the designed text.';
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
  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.p3_before') THEN
    RAISE EXCEPTION 'P3 post-check failed: something other than the function text changed (its owner, rights or settings, another function, or a trigger).';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t WHERE t.tgfoid = v_proc) <> 1 THEN
    RAISE EXCEPTION 'P3 post-check failed: the function is not used by exactly its one trigger.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.project_website AS w WHERE w.content ? 'journey')
     OR EXISTS (SELECT 1 FROM public.project_published AS pp WHERE pp.content ? 'journey') THEN
    RAISE EXCEPTION 'P3 post-check failed: a stored row has a journey although nothing was written.';
  END IF;
END
$post$;

COMMIT;   -- ROLLBACK; for a dry run
