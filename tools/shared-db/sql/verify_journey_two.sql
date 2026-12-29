-- Shared database stage: functional checks of the "two or three" Build
-- Journey change (P7: a journey may be shown with a Before and After pair,
-- or with two of its three stages) that change nothing (written
-- 2026-12-29). Everything runs inside ONE transaction that always ends in
-- ROLLBACK; this file contains no COMMIT. Uncommitted rows are never
-- visible to other sessions, so nothing here can appear on the public
-- website. Output: "key|json" lines with counts and yes/no answers only:
-- never a name or an ID (the IDs it uses stay in psql variables and are not
-- printed). An error in one check is reported (standard error) and the next
-- check still runs (ON_ERROR_ROLLBACK).
--
-- The administrator and, if there is one, a staff member without project
-- access are tried the way the API presents them: the caller's ID in
-- request.jwt.claims and the API role authenticated; the public website's
-- read with the API role service_role. Some statements are EXPECTED to be
-- refused; the runner compares the exact errors (judgeJourneyTwoVerify in
-- apply.mjs). The project it works on is made here and rolled back with
-- everything else; no existing project, draft or published copy is read or
-- changed.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

-- An active administrator, an active staff member who is not one and has
-- no project access (if there is one), and IDs that belong to nothing yet:
-- five photos of the project (four of them chosen for the website) and one
-- that is not a photo of it.
SELECT (SELECT s.id FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS vt_admin,
       (SELECT s.id FROM public.staff_profiles AS s WHERE s.role <> 'admin' AND s.is_active
           AND NOT EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = s.id) ORDER BY s.created_at, s.id LIMIT 1) AS vt_staff,
       gen_random_uuid() AS vt_a, gen_random_uuid() AS vt_b, gen_random_uuid() AS vt_c, gen_random_uuid() AS vt_d, gen_random_uuid() AS vt_e,
       gen_random_uuid() AS vt_x \gset
SELECT 'vt_people', jsonb_build_object('admin', :{?vt_admin}, 'staff', :{?vt_staff});

SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vt_admin', 'role', 'authenticated')::text, true) AS claims \gset vt_quiet_
SET LOCAL ROLE authenticated;

-- 1. A project with five photos and a website draft WITHOUT a journey (the
--    seven fields): still accepted.
INSERT INTO public.projects (name, project_type, internal_notes) VALUES ('Shared verification T (rolled back)', 'other', 'Internal note (rolled back).');
SELECT (SELECT p.id FROM public.projects AS p WHERE p.name = 'Shared verification T (rolled back)' LIMIT 1) AS vt_project \gset
WITH photo AS (INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (:'vt_a', :'vt_project', 800, 600, 1000),
  (:'vt_b', :'vt_project', 800, 600, 1000), (:'vt_c', :'vt_project', 800, 600, 1000), (:'vt_d', :'vt_project', 800, 600, 1000),
  (:'vt_e', :'vt_project', 800, 600, 1000) RETURNING id)
SELECT 'vt_photos', jsonb_build_object('rows', count(*)) FROM photo;
-- The journeys tried below, each switched on: three stages (allowed before
-- this change too); the pair alone; one stage and the pair; two stages.
SELECT jsonb_build_object('title', 'Shared verification T (rolled back)', 'description', 'Rolled back.', 'category', 'other', 'location', '', 'year', 2026,
  'cover_photo_id', :'vt_a', 'photo_ids', jsonb_build_array(:'vt_a', :'vt_b', :'vt_c', :'vt_d'))::text AS vt_seven,
  jsonb_build_object('plan', :'vt_a', 'site', :'vt_b', 'turnover', :'vt_c', 'before', NULL, 'after', NULL, 'shown', true,
    'notes', jsonb_build_object('plan', '', 'site', '', 'turnover', '', 'compare', ''))::text AS vt_three,
  jsonb_build_object('plan', NULL, 'site', NULL, 'turnover', NULL, 'before', :'vt_c', 'after', :'vt_d', 'shown', true,
    'notes', jsonb_build_object('plan', '', 'site', '', 'turnover', '', 'compare', 'Rolled back too.'))::text AS vt_pair,
  jsonb_build_object('plan', NULL, 'site', NULL, 'turnover', :'vt_a', 'before', :'vt_c', 'after', :'vt_d', 'shown', true,
    'notes', jsonb_build_object('plan', '', 'site', '', 'turnover', '', 'compare', ''))::text AS vt_stage_pair,
  jsonb_build_object('plan', :'vt_a', 'site', :'vt_b', 'turnover', NULL, 'before', NULL, 'after', NULL, 'shown', true,
    'notes', jsonb_build_object('plan', 'Rolled back.', 'site', '', 'turnover', '', 'compare', ''))::text AS vt_two \gset
WITH draft AS (INSERT INTO public.project_website (project_id, content) VALUES (:'vt_project', :'vt_seven'::jsonb) RETURNING created_by, content)
SELECT 'vt_plain_draft', jsonb_build_object('rows', count(*), 'creator_is_caller', bool_and(created_by = auth.uid()),
  'seven_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 7)) FROM draft;

-- 2. Journeys that may be shown: three stages (as before); the Before and
--    After pair alone; one stage and the pair; two stages. Each is accepted
--    and stored as sent. The last one stays the saved draft.
WITH saved AS (UPDATE public.project_website SET content = :'vt_seven'::jsonb || jsonb_build_object('journey', :'vt_three'::jsonb)
   WHERE project_id = :'vt_project' RETURNING content)
SELECT 'vt_three_stages', jsonb_build_object('rows', count(*), 'as_sent', bool_and(content -> 'journey' = :'vt_three'::jsonb)) FROM saved;
WITH saved AS (UPDATE public.project_website SET content = :'vt_seven'::jsonb || jsonb_build_object('journey', :'vt_pair'::jsonb)
   WHERE project_id = :'vt_project' RETURNING content)
SELECT 'vt_pair_only', jsonb_build_object('rows', count(*), 'as_sent', bool_and(content -> 'journey' = :'vt_pair'::jsonb)) FROM saved;
WITH saved AS (UPDATE public.project_website SET content = :'vt_seven'::jsonb || jsonb_build_object('journey', :'vt_stage_pair'::jsonb)
   WHERE project_id = :'vt_project' RETURNING content)
SELECT 'vt_stage_and_pair', jsonb_build_object('rows', count(*), 'as_sent', bool_and(content -> 'journey' = :'vt_stage_pair'::jsonb)) FROM saved;
WITH saved AS (UPDATE public.project_website SET content = :'vt_seven'::jsonb || jsonb_build_object('journey', :'vt_two'::jsonb)
   WHERE project_id = :'vt_project' RETURNING updated_by, content)
SELECT 'vt_two_stages', jsonb_build_object('rows', count(*), 'editor_is_caller', bool_and(updated_by = auth.uid()),
  'eight_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 8), 'as_sent', bool_and(content -> 'journey' = :'vt_two'::jsonb)) FROM saved;

-- 3. Journeys the rules refuse. Each statement is EXPECTED to fail with
--    "The website details of the project are invalid." (errors 1 to 11).
UPDATE public.project_website SET content = jsonb_set(content, '{journey,site}', 'null'::jsonb) WHERE project_id = :'vt_project';   -- EXPECTED error 1: one stage, switched on
UPDATE public.project_website SET content = jsonb_set(jsonb_set(content, '{journey,plan}', 'null'::jsonb), '{journey,site}', 'null'::jsonb)
 WHERE project_id = :'vt_project';   -- EXPECTED error 2: a description only, switched on
UPDATE public.project_website SET content = jsonb_set(content, '{journey}',
  '{"plan": null, "site": null, "turnover": null, "before": null, "after": null, "shown": true, "notes": {"plan": "", "site": "", "turnover": "", "compare": ""}}'::jsonb)
 WHERE project_id = :'vt_project';   -- EXPECTED error 3: nothing in it, switched on
UPDATE public.project_website SET content = jsonb_set(content, '{journey,before}', to_jsonb(:'vt_c'::text)) WHERE project_id = :'vt_project';   -- EXPECTED error 4: before without after
UPDATE public.project_website SET content = jsonb_set(jsonb_set(content, '{journey,before}', to_jsonb(:'vt_c'::text)), '{journey,after}', to_jsonb(:'vt_c'::text))
 WHERE project_id = :'vt_project';   -- EXPECTED error 5: the same photo before and after
UPDATE public.project_website SET content = jsonb_set(content, '{journey,site}', content #> '{journey,plan}') WHERE project_id = :'vt_project';   -- EXPECTED error 6: the same photo for two stages
UPDATE public.project_website SET content = jsonb_set(content, '{journey,plan}', to_jsonb(:'vt_e'::text)) WHERE project_id = :'vt_project';   -- EXPECTED error 7: a photo of the project that is not chosen for the website
UPDATE public.project_website SET content = content #- '{journey,shown}' #- '{journey,notes}' WHERE project_id = :'vt_project';   -- EXPECTED error 8: the earlier shape (the five places only)
UPDATE public.project_website SET content = jsonb_set(content, '{journey,shown}', '"true"'::jsonb) WHERE project_id = :'vt_project';   -- EXPECTED error 9: the switch as a text
UPDATE public.project_website SET content = content #- '{journey,turnover}' WHERE project_id = :'vt_project';   -- EXPECTED error 10: a place missing
UPDATE public.project_website SET content = content || '{"internal_notes": "x"}'::jsonb WHERE project_id = :'vt_project';   -- EXPECTED error 11: a ninth field next to the journey
SELECT 'vt_draft_kept', jsonb_build_object('rows', count(*), 'journey_as_sent', bool_and(w.content -> 'journey' = :'vt_two'::jsonb))
  FROM public.project_website AS w WHERE w.project_id = :'vt_project';

-- 4. Publishing: only the saved draft, with its two-stage journey.
INSERT INTO public.project_published (project_id, slug, content) VALUES (:'vt_project', 'shared-verification-t-rolled-back', :'vt_seven'::jsonb);   -- EXPECTED error 12: only the saved draft
WITH live AS (INSERT INTO public.project_published (project_id, slug, content)
  SELECT w.project_id, 'shared-verification-t-rolled-back', w.content FROM public.project_website AS w WHERE w.project_id = :'vt_project' RETURNING published_by, content)
SELECT 'vt_publish', jsonb_build_object('rows', count(*), 'publisher_is_caller', bool_and(published_by = auth.uid()),
  'journey_as_sent', bool_and(content -> 'journey' = :'vt_two'::jsonb)) FROM live;
DELETE FROM public.project_photos WHERE id = :'vt_b';   -- EXPECTED error 13: this photo is shown on the website (it stands in the journey)
WITH removed AS (DELETE FROM public.project_photos WHERE id = :'vt_e' RETURNING id)
SELECT 'vt_other_photo_removed', jsonb_build_object('rows', count(*)) FROM removed;
RESET ROLE;

-- 5. The service key (the public website, through the backend) reads the
--    journey with the published copy: switched on, two stages with a photo,
--    the third stage and the pair empty; and still nothing else.
SET LOCAL ROLE service_role;
SELECT 'vt_service_read', jsonb_build_object('rows', count(*), 'eight_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(x.content)) = 8),
  'seven_keys', bool_and((SELECT count(*) FROM jsonb_object_keys(x.content -> 'journey')) = 7),
  'switched_on', bool_and(x.content #> '{journey,shown}' = 'true'::jsonb),
  'two_stages', bool_and((SELECT count(*) FROM jsonb_each(x.content -> 'journey') AS e
                           WHERE e.key IN ('plan', 'site', 'turnover') AND jsonb_typeof(e.value) = 'string') = 2),
  'no_pair', bool_and(x.content #> '{journey,before}' = 'null'::jsonb AND x.content #> '{journey,after}' = 'null'::jsonb),
  'places_are_chosen_photos', bool_and((SELECT bool_and(x.content -> 'photo_ids' @> jsonb_build_array(e.value)) FROM jsonb_each(x.content -> 'journey') AS e
                                         WHERE e.key IN ('plan', 'site', 'turnover', 'before', 'after') AND jsonb_typeof(e.value) = 'string')))
  FROM (SELECT p.slug, p.content, p.published_at FROM public.project_published AS p WHERE p.slug = 'shared-verification-t-rolled-back') AS x;
SELECT 'vt_service_drafts', jsonb_build_object('rows', count(*)) FROM public.project_website;   -- EXPECTED error 14: permission denied for table project_website
RESET ROLE;

-- 6. A staff member without project access: sees the draft; a save changes
--    no row (row-level security), so the journey stays as it is.
\if :{?vt_staff}
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vt_staff', 'role', 'authenticated')::text, true) AS claims \gset vt_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vt_staff_read', jsonb_build_object('drafts', (SELECT count(*) FROM public.project_website WHERE project_id = :'vt_project'));
WITH saved AS (UPDATE public.project_website SET content = jsonb_set(content, '{journey,shown}', 'false'::jsonb) WHERE project_id = :'vt_project' RETURNING content)
SELECT 'vt_staff_save', jsonb_build_object('rows', count(*)) FROM saved;
RESET ROLE;
\endif

-- 7. The administrator switches the journey off the ordinary way (save the
--    draft with the switch off, publish): its photos and description stay
--    stored. Then takes it out altogether: seven fields again.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vt_admin', 'role', 'authenticated')::text, true) AS claims \gset vt_quiet_
SET LOCAL ROLE authenticated;
WITH saved AS (UPDATE public.project_website SET content = jsonb_set(content, '{journey,shown}', 'false'::jsonb) WHERE project_id = :'vt_project' RETURNING content)
SELECT 'vt_switched_off', jsonb_build_object('rows', count(*), 'eight_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 8),
  'switched_off', bool_and(content #> '{journey,shown}' = 'false'::jsonb),
  'rest_as_sent', bool_and(jsonb_set(content -> 'journey', '{shown}', 'true'::jsonb) = :'vt_two'::jsonb)) FROM saved;
WITH live AS (UPDATE public.project_published AS p SET content = w.content FROM public.project_website AS w
   WHERE p.project_id = :'vt_project' AND w.project_id = p.project_id RETURNING p.content)
SELECT 'vt_published_off', jsonb_build_object('rows', count(*), 'switched_off', bool_and(content #> '{journey,shown}' = 'false'::jsonb)) FROM live;
WITH saved AS (UPDATE public.project_website SET content = content - 'journey' WHERE project_id = :'vt_project' RETURNING content)
SELECT 'vt_journey_removed', jsonb_build_object('rows', count(*), 'seven_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 7)) FROM saved;
WITH live AS (UPDATE public.project_published AS p SET content = w.content FROM public.project_website AS w
   WHERE p.project_id = :'vt_project' AND w.project_id = p.project_id RETURNING p.content)
SELECT 'vt_published_without', jsonb_build_object('rows', count(*), 'seven_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 7)) FROM live;
RESET ROLE;

-- What this transaction itself holds, seen as the database owner.
SELECT 'vt_rows_inside', jsonb_build_object('own_drafts', (SELECT count(*) FROM public.project_website WHERE project_id = :'vt_project'),
  'own_published', (SELECT count(*) FROM public.project_published WHERE project_id = :'vt_project'),
  'own_with_journey', (SELECT count(*) FROM public.project_website WHERE project_id = :'vt_project' AND content ? 'journey')
    + (SELECT count(*) FROM public.project_published WHERE project_id = :'vt_project' AND content ? 'journey'));

ROLLBACK;
