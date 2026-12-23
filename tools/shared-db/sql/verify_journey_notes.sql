-- Shared database stage: functional checks of the second Build Journey
-- change (P4: the switch and the descriptions) that change nothing (written
-- 2026-12-23). Everything runs inside ONE transaction that always ends in
-- ROLLBACK; this file contains no COMMIT. Uncommitted rows are never
-- visible to other sessions, so nothing here can appear on the public
-- website. Output: "key|json" lines with counts and yes/no answers only:
-- never a name or an ID (the IDs it uses stay in psql variables and are not
-- printed). An error in one check is reported (standard error) and the next
-- check still runs (ON_ERROR_ROLLBACK).
--
-- The administrator is tried the way the API presents them: the caller's
-- ID in request.jwt.claims and the API role authenticated; the public
-- website's read with the API role service_role. Some statements are
-- EXPECTED to be refused; the runner compares the exact errors
-- (judgeJourneyNotesVerify in apply.mjs). The project it works on is made
-- here and rolled back with everything else; no existing project, draft or
-- published copy is read or changed.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

-- An active administrator, and IDs that belong to nothing yet: five photos
-- of the project (four of them chosen for the website) and one that is not
-- a photo of it.
SELECT (SELECT s.id FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS vj_admin,
       gen_random_uuid() AS vj_a, gen_random_uuid() AS vj_b, gen_random_uuid() AS vj_c, gen_random_uuid() AS vj_d, gen_random_uuid() AS vj_e,
       gen_random_uuid() AS vj_x \gset
SELECT 'vj_people', jsonb_build_object('admin', :{?vj_admin});

SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vj_admin', 'role', 'authenticated')::text, true) AS claims \gset vj_quiet_
SET LOCAL ROLE authenticated;

-- 1. A project with five photos and a website draft WITHOUT a journey (the
--    seven fields, as every draft stored so far): still accepted.
INSERT INTO public.projects (name, project_type, internal_notes) VALUES ('Shared verification N (rolled back)', 'other', 'Internal note (rolled back).');
SELECT (SELECT p.id FROM public.projects AS p WHERE p.name = 'Shared verification N (rolled back)' LIMIT 1) AS vj_project \gset
WITH photo AS (INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (:'vj_a', :'vj_project', 800, 600, 1000),
  (:'vj_b', :'vj_project', 800, 600, 1000), (:'vj_c', :'vj_project', 800, 600, 1000), (:'vj_d', :'vj_project', 800, 600, 1000),
  (:'vj_e', :'vj_project', 800, 600, 1000) RETURNING id)
SELECT 'vj_photos', jsonb_build_object('rows', count(*)) FROM photo;
SELECT jsonb_build_object('title', 'Shared verification N (rolled back)', 'description', 'Rolled back.', 'category', 'other', 'location', '', 'year', 2026,
  'cover_photo_id', :'vj_a', 'photo_ids', jsonb_build_array(:'vj_a', :'vj_b', :'vj_c', :'vj_d'))::text AS vj_seven,
  jsonb_build_object('plan', :'vj_a', 'site', :'vj_b', 'turnover', :'vj_c', 'before', :'vj_d', 'after', :'vj_c', 'shown', true,
    'notes', jsonb_build_object('plan', 'Rolled back.', 'site', '', 'turnover', '', 'compare', 'Rolled back too.'))::text AS vj_journey \gset
WITH draft AS (INSERT INTO public.project_website (project_id, content) VALUES (:'vj_project', :'vj_seven'::jsonb) RETURNING created_by, content)
SELECT 'vj_plain_draft', jsonb_build_object('rows', count(*), 'creator_is_caller', bool_and(created_by = auth.uid()),
  'seven_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 7)) FROM draft;

-- 2. The same draft with a journey that is switched on and has two
--    descriptions: accepted and stored as sent.
WITH saved AS (UPDATE public.project_website SET content = :'vj_seven'::jsonb || jsonb_build_object('journey', :'vj_journey'::jsonb)
   WHERE project_id = :'vj_project' RETURNING updated_by, content)
SELECT 'vj_journey_saved', jsonb_build_object('rows', count(*), 'editor_is_caller', bool_and(updated_by = auth.uid()),
  'eight_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 8), 'as_sent', bool_and(content -> 'journey' = :'vj_journey'::jsonb)) FROM saved;

-- 3. Journeys the rules refuse. Each statement is EXPECTED to fail with
--    "The website details of the project are invalid." (errors 1 to 15).
UPDATE public.project_website SET content = jsonb_set(content, '{journey}',
  '{"plan": null, "site": null, "turnover": null, "before": null, "after": null, "shown": false, "notes": {"plan": "", "site": "", "turnover": "", "compare": ""}}'::jsonb)
 WHERE project_id = :'vj_project';   -- EXPECTED error 1: nothing in it
UPDATE public.project_website SET content = content #- '{journey,shown}' #- '{journey,notes}' WHERE project_id = :'vj_project';   -- EXPECTED error 2: the earlier shape (the five places only)
UPDATE public.project_website SET content = jsonb_set(content, '{journey,plan}', to_jsonb(:'vj_e'::text)) WHERE project_id = :'vj_project';   -- EXPECTED error 3: a photo of the project that is not chosen for the website
UPDATE public.project_website SET content = jsonb_set(content, '{journey,plan}', to_jsonb(:'vj_x'::text)) WHERE project_id = :'vj_project';   -- EXPECTED error 4: a photo that does not exist
UPDATE public.project_website SET content = jsonb_set(content, '{journey,site}', content #> '{journey,plan}') WHERE project_id = :'vj_project';   -- EXPECTED error 5: the same photo for two stages
UPDATE public.project_website SET content = jsonb_set(content, '{journey,after}', 'null'::jsonb) WHERE project_id = :'vj_project';   -- EXPECTED error 6: before without after
UPDATE public.project_website SET content = jsonb_set(content, '{journey,after}', content #> '{journey,before}') WHERE project_id = :'vj_project';   -- EXPECTED error 7: the same photo before and after
UPDATE public.project_website SET content = content #- '{journey,turnover}' WHERE project_id = :'vj_project';   -- EXPECTED error 8: a place missing
UPDATE public.project_website SET content = jsonb_set(content, '{journey,turnover}', 'null'::jsonb) WHERE project_id = :'vj_project';   -- EXPECTED error 9: switched on with a stage missing
UPDATE public.project_website SET content = jsonb_set(content, '{journey,shown}', '"true"'::jsonb) WHERE project_id = :'vj_project';   -- EXPECTED error 10: the switch as a text
UPDATE public.project_website SET content = content #- '{journey,notes,compare}' WHERE project_id = :'vj_project';   -- EXPECTED error 11: a description missing
UPDATE public.project_website SET content = jsonb_set(content, '{journey,notes,site}', to_jsonb(repeat('x', 201))) WHERE project_id = :'vj_project';   -- EXPECTED error 12: a description of 201 characters
UPDATE public.project_website SET content = jsonb_set(content, '{journey,notes,site}', to_jsonb(E'one\ntwo'::text)) WHERE project_id = :'vj_project';   -- EXPECTED error 13: a description with a line break
UPDATE public.project_website SET content = jsonb_set(content, '{journey}', to_jsonb(ARRAY[:'vj_a'::text])) WHERE project_id = :'vj_project';   -- EXPECTED error 14: a list instead of the journey
UPDATE public.project_website SET content = content || '{"internal_notes": "x"}'::jsonb WHERE project_id = :'vj_project';   -- EXPECTED error 15: a ninth field next to the journey
SELECT 'vj_draft_kept', jsonb_build_object('rows', count(*), 'journey_as_sent', bool_and(w.content -> 'journey' = :'vj_journey'::jsonb))
  FROM public.project_website AS w WHERE w.project_id = :'vj_project';

-- 4. Publishing: only the saved draft, journey included.
INSERT INTO public.project_published (project_id, slug, content) VALUES (:'vj_project', 'shared-verification-n-rolled-back', :'vj_seven'::jsonb);   -- EXPECTED error 16: only the saved draft
WITH live AS (INSERT INTO public.project_published (project_id, slug, content)
  SELECT w.project_id, 'shared-verification-n-rolled-back', w.content FROM public.project_website AS w WHERE w.project_id = :'vj_project' RETURNING published_by, content)
SELECT 'vj_publish', jsonb_build_object('rows', count(*), 'publisher_is_caller', bool_and(published_by = auth.uid()),
  'journey_as_sent', bool_and(content -> 'journey' = :'vj_journey'::jsonb)) FROM live;
DELETE FROM public.project_photos WHERE id = :'vj_d';   -- EXPECTED error 17: this photo is shown on the website (it stands in the journey)
WITH removed AS (DELETE FROM public.project_photos WHERE id = :'vj_e' RETURNING id)
SELECT 'vj_other_photo_removed', jsonb_build_object('rows', count(*)) FROM removed;
RESET ROLE;

-- 5. The service key (the public website, through the backend) reads the
--    journey with the published copy, and still nothing else.
SET LOCAL ROLE service_role;
SELECT 'vj_service_read', jsonb_build_object('rows', count(*), 'eight_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(x.content)) = 8),
  'seven_keys', bool_and((SELECT count(*) FROM jsonb_object_keys(x.content -> 'journey')) = 7),
  'four_descriptions', bool_and((SELECT count(*) FROM jsonb_object_keys(x.content #> '{journey,notes}')) = 4),
  'switched_on', bool_and(x.content #> '{journey,shown}' = 'true'::jsonb),
  'places_are_chosen_photos', bool_and((SELECT bool_and(x.content -> 'photo_ids' @> jsonb_build_array(e.value)) FROM jsonb_each(x.content -> 'journey') AS e
                                         WHERE e.key IN ('plan', 'site', 'turnover', 'before', 'after'))))
  FROM (SELECT p.slug, p.content, p.published_at FROM public.project_published AS p WHERE p.slug = 'shared-verification-n-rolled-back') AS x;
SELECT 'vj_service_drafts', jsonb_build_object('rows', count(*)) FROM public.project_website;   -- EXPECTED error 18: permission denied for table project_website
RESET ROLE;

-- 6. The administrator switches the journey off the ordinary way (save the
--    draft with the switch off, publish): photos and descriptions stay
--    stored. Then takes it out altogether: seven fields again.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vj_admin', 'role', 'authenticated')::text, true) AS claims \gset vj_quiet_
SET LOCAL ROLE authenticated;
WITH saved AS (UPDATE public.project_website SET content = jsonb_set(content, '{journey,shown}', 'false'::jsonb) WHERE project_id = :'vj_project' RETURNING content)
SELECT 'vj_switched_off', jsonb_build_object('rows', count(*), 'eight_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 8),
  'switched_off', bool_and(content #> '{journey,shown}' = 'false'::jsonb),
  'rest_as_sent', bool_and(jsonb_set(content -> 'journey', '{shown}', 'true'::jsonb) = :'vj_journey'::jsonb)) FROM saved;
WITH live AS (UPDATE public.project_published AS p SET content = w.content FROM public.project_website AS w
   WHERE p.project_id = :'vj_project' AND w.project_id = p.project_id RETURNING p.content)
SELECT 'vj_published_off', jsonb_build_object('rows', count(*), 'switched_off', bool_and(content #> '{journey,shown}' = 'false'::jsonb)) FROM live;
WITH saved AS (UPDATE public.project_website SET content = content - 'journey' WHERE project_id = :'vj_project' RETURNING content)
SELECT 'vj_journey_removed', jsonb_build_object('rows', count(*), 'seven_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 7)) FROM saved;
WITH live AS (UPDATE public.project_published AS p SET content = w.content FROM public.project_website AS w
   WHERE p.project_id = :'vj_project' AND w.project_id = p.project_id RETURNING p.content)
SELECT 'vj_published_without', jsonb_build_object('rows', count(*), 'seven_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 7)) FROM live;
RESET ROLE;

-- What this transaction itself holds, seen as the database owner.
SELECT 'vj_rows_inside', jsonb_build_object('own_drafts', (SELECT count(*) FROM public.project_website WHERE project_id = :'vj_project'),
  'own_published', (SELECT count(*) FROM public.project_published WHERE project_id = :'vj_project'),
  'own_with_journey', (SELECT count(*) FROM public.project_website WHERE project_id = :'vj_project' AND content ? 'journey')
    + (SELECT count(*) FROM public.project_published WHERE project_id = :'vj_project' AND content ? 'journey'));

ROLLBACK;
