-- Shared database stage: functional checks of the project film change (P5)
-- that change nothing (written 2026-12-24). Everything runs inside ONE
-- transaction that always ends in ROLLBACK; this file contains no COMMIT.
-- Uncommitted rows are never visible to other sessions, so nothing here can
-- appear on the public website. Output: "key|json" lines with counts and
-- yes/no answers only: never a name or an ID (the IDs it uses stay in psql
-- variables and are not printed). An error in one check is reported
-- (standard error) and the next check still runs (ON_ERROR_ROLLBACK).
--
-- People are tried the way the API presents them: the caller's ID in
-- request.jwt.claims and the API role authenticated; the public website's
-- read with the API role service_role; a visitor without a sign-in with
-- anon. Some statements are EXPECTED to be refused; the runner compares the
-- exact errors (judgeFilmsVerify in apply.mjs). The projects and films it
-- works on are made here and rolled back with everything else; no existing
-- project, film, draft or published copy is read or changed. No file is
-- uploaded: a film row is only the record of a file.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

-- An active administrator, an active staff member who is not one and has
-- no project access (if there is one), and IDs that belong to nothing yet:
-- four photos, two films (one of each of two projects), one id that is no
-- film, and a signed-in account that is not staff.
SELECT (SELECT s.id FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS vf_admin,
       (SELECT s.id FROM public.staff_profiles AS s WHERE s.role <> 'admin' AND s.is_active
           AND NOT EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = s.id) ORDER BY s.created_at, s.id LIMIT 1) AS vf_staff,
       gen_random_uuid() AS vf_a, gen_random_uuid() AS vf_b, gen_random_uuid() AS vf_c, gen_random_uuid() AS vf_d,
       gen_random_uuid() AS vf_f, gen_random_uuid() AS vf_g, gen_random_uuid() AS vf_x, gen_random_uuid() AS vf_stranger \gset
SELECT 'vf_people', jsonb_build_object('admin', :{?vf_admin}, 'staff', :{?vf_staff});

SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vf_admin', 'role', 'authenticated')::text, true) AS claims \gset vf_quiet_
SET LOCAL ROLE authenticated;

-- 1. Two projects; the first with four photos and a website draft WITHOUT
--    a film (the seven fields, as stored so far): still accepted.
INSERT INTO public.projects (name, project_type, internal_notes) VALUES ('Shared verification F (rolled back)', 'other', 'Internal note (rolled back).'),
  ('Shared verification F2 (rolled back)', 'other', '');
SELECT (SELECT p.id FROM public.projects AS p WHERE p.name = 'Shared verification F (rolled back)' LIMIT 1) AS vf_project,
       (SELECT p.id FROM public.projects AS p WHERE p.name = 'Shared verification F2 (rolled back)' LIMIT 1) AS vf_project2 \gset
WITH photo AS (INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (:'vf_a', :'vf_project', 800, 600, 1000),
  (:'vf_b', :'vf_project', 800, 600, 1000), (:'vf_c', :'vf_project', 800, 600, 1000), (:'vf_d', :'vf_project', 800, 600, 1000) RETURNING id)
SELECT 'vf_photos', jsonb_build_object('rows', count(*)) FROM photo;
SELECT jsonb_build_object('title', 'Shared verification F (rolled back)', 'description', 'Rolled back.', 'category', 'other', 'location', '', 'year', 2026,
  'cover_photo_id', :'vf_a', 'photo_ids', jsonb_build_array(:'vf_a', :'vf_b', :'vf_c', :'vf_d'))::text AS vf_seven,
  jsonb_build_object('id', :'vf_f', 'seconds', 64)::text AS vf_film \gset
WITH draft AS (INSERT INTO public.project_website (project_id, content) VALUES (:'vf_project', :'vf_seven'::jsonb) RETURNING created_by, content)
SELECT 'vf_plain_draft', jsonb_build_object('rows', count(*), 'creator_is_caller', bool_and(created_by = auth.uid()),
  'seven_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 7)) FROM draft;

-- 2. The administrator records a film of each project (the backend does
--    this after it has cleaned and stored the file).
WITH film AS (INSERT INTO public.project_videos (id, project_id, width, height, seconds, bytes)
  VALUES (:'vf_f', :'vf_project', 1600, 900, 64, 1000), (:'vf_g', :'vf_project2', 900, 1600, 64, 1000) RETURNING created_by, created_at)
SELECT 'vf_films_added', jsonb_build_object('rows', count(*), 'adder_is_caller', bool_and(created_by = auth.uid()), 'dated', bool_and(created_at IS NOT NULL)) FROM film;

-- 3. The draft with the film of its project: accepted and stored as sent.
WITH saved AS (UPDATE public.project_website SET content = :'vf_seven'::jsonb || jsonb_build_object('video', :'vf_film'::jsonb)
   WHERE project_id = :'vf_project' RETURNING updated_by, content)
SELECT 'vf_film_saved', jsonb_build_object('rows', count(*), 'editor_is_caller', bool_and(updated_by = auth.uid()),
  'eight_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 8), 'as_sent', bool_and(content -> 'video' = :'vf_film'::jsonb)) FROM saved;

-- 4. Films the rules refuse. Each statement is EXPECTED to fail with
--    "The website details of the project are invalid." (errors 1 to 10).
UPDATE public.project_website SET content = jsonb_set(content, '{video,id}', to_jsonb(:'vf_g'::text)) WHERE project_id = :'vf_project';   -- EXPECTED error 1: the film of another project
UPDATE public.project_website SET content = jsonb_set(content, '{video,id}', to_jsonb(:'vf_x'::text)) WHERE project_id = :'vf_project';   -- EXPECTED error 2: an id that is no film
UPDATE public.project_website SET content = jsonb_set(content, '{video,seconds}', '65'::jsonb) WHERE project_id = :'vf_project';   -- EXPECTED error 3: another length than the stored one
UPDATE public.project_website SET content = jsonb_set(content, '{video,seconds}', '0'::jsonb) WHERE project_id = :'vf_project';   -- EXPECTED error 4: a length of 0
UPDATE public.project_website SET content = jsonb_set(content, '{video,seconds}', '601'::jsonb) WHERE project_id = :'vf_project';   -- EXPECTED error 5: a length of 601
UPDATE public.project_website SET content = jsonb_set(content, '{video,seconds}', '"64"'::jsonb) WHERE project_id = :'vf_project';   -- EXPECTED error 6: the length as a text
UPDATE public.project_website SET content = jsonb_set(content, '{video,seconds}', '64.5'::jsonb) WHERE project_id = :'vf_project';   -- EXPECTED error 7: a length with a fraction
UPDATE public.project_website SET content = jsonb_set(content, '{video,title}', '"x"'::jsonb) WHERE project_id = :'vf_project';   -- EXPECTED error 8: a third key
UPDATE public.project_website SET content = jsonb_set(content, '{video,id}', to_jsonb(upper(:'vf_f'::text))) WHERE project_id = :'vf_project';   -- EXPECTED error 9: the id in capitals
UPDATE public.project_website SET content = jsonb_set(content, '{video}', 'null'::jsonb) WHERE project_id = :'vf_project';   -- EXPECTED error 10: the film empty (null)
SELECT 'vf_draft_kept', jsonb_build_object('rows', count(*), 'film_as_sent', bool_and(w.content -> 'video' = :'vf_film'::jsonb))
  FROM public.project_website AS w WHERE w.project_id = :'vf_project';

-- 5. A film row cannot be changed or removed through the API, not even by
--    an administrator (errors 11 and 12).
UPDATE public.project_videos SET seconds = 65 WHERE id = :'vf_f';   -- EXPECTED error 11: permission denied for table project_videos
DELETE FROM public.project_videos WHERE id = :'vf_f';   -- EXPECTED error 12: permission denied for table project_videos

-- 6. Publishing: the saved draft, film included.
WITH live AS (INSERT INTO public.project_published (project_id, slug, content)
  SELECT w.project_id, 'shared-verification-f-rolled-back', w.content FROM public.project_website AS w WHERE w.project_id = :'vf_project' RETURNING published_by, content)
SELECT 'vf_publish', jsonb_build_object('rows', count(*), 'publisher_is_caller', bool_and(published_by = auth.uid()),
  'film_as_sent', bool_and(content -> 'video' = :'vf_film'::jsonb)) FROM live;
RESET ROLE;

-- 7. The service key (the public website, through the backend) reads the
--    film with the published copy, and the film table not at all.
SET LOCAL ROLE service_role;
SELECT 'vf_service_read', jsonb_build_object('rows', count(*), 'eight_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(x.content)) = 8),
  'film_as_sent', bool_and(x.content -> 'video' = :'vf_film'::jsonb))
  FROM (SELECT p.slug, p.content, p.published_at FROM public.project_published AS p WHERE p.slug = 'shared-verification-f-rolled-back') AS x;
SELECT 'vf_service_films', jsonb_build_object('rows', count(*)) FROM public.project_videos;   -- EXPECTED error 13: permission denied for table project_videos
RESET ROLE;

-- 8. A staff member without project access: sees the films; cannot add one.
\if :{?vf_staff}
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vf_staff', 'role', 'authenticated')::text, true) AS claims \gset vf_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vf_staff_read', jsonb_build_object('films', (SELECT count(*) FROM public.project_videos WHERE id IN (:'vf_f', :'vf_g')));
INSERT INTO public.project_videos (id, project_id, width, height, seconds, bytes) VALUES (gen_random_uuid(), :'vf_project', 1600, 900, 30, 1000);   -- EXPECTED error 14: row-level security, project_videos
RESET ROLE;
\endif

-- 9. A signed-in account that is not staff sees no film; without a sign-in
--    (anon) the table is closed.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vf_stranger', 'role', 'authenticated')::text, true) AS claims \gset vf_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vf_stranger_read', jsonb_build_object('films', (SELECT count(*) FROM public.project_videos));
RESET ROLE;
SET LOCAL ROLE anon;
SELECT 'vf_anon_films', jsonb_build_object('rows', count(*)) FROM public.project_videos;   -- EXPECTED error 15: permission denied for table project_videos
RESET ROLE;

-- 10. The administrator takes the film off the website again: seven fields
--     in the draft and, after publishing, in the published copy. The film
--     row stays (the backend never deletes one either).
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vf_admin', 'role', 'authenticated')::text, true) AS claims \gset vf_quiet_
SET LOCAL ROLE authenticated;
WITH saved AS (UPDATE public.project_website SET content = content - 'video' WHERE project_id = :'vf_project' RETURNING content)
SELECT 'vf_film_removed', jsonb_build_object('rows', count(*), 'seven_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 7)) FROM saved;
WITH live AS (UPDATE public.project_published AS p SET content = w.content FROM public.project_website AS w
   WHERE p.project_id = :'vf_project' AND w.project_id = p.project_id RETURNING p.content)
SELECT 'vf_published_without', jsonb_build_object('rows', count(*), 'seven_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(content)) = 7)) FROM live;
RESET ROLE;

-- What this transaction itself holds, seen as the database owner.
SELECT 'vf_rows_inside', jsonb_build_object('own_films', (SELECT count(*) FROM public.project_videos WHERE project_id IN (:'vf_project', :'vf_project2')),
  'own_drafts', (SELECT count(*) FROM public.project_website WHERE project_id = :'vf_project'),
  'own_published', (SELECT count(*) FROM public.project_published WHERE project_id = :'vf_project'),
  'own_with_film', (SELECT count(*) FROM public.project_website WHERE project_id = :'vf_project' AND content ? 'video')
    + (SELECT count(*) FROM public.project_published WHERE project_id = :'vf_project' AND content ? 'video'));

ROLLBACK;
