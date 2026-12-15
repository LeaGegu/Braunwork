-- Shared database stage: functional checks of the project website side
-- that change nothing (written 2026-12-15). Everything runs inside ONE
-- transaction that always ends in ROLLBACK; this file contains no COMMIT.
-- Uncommitted rows are never visible to other sessions, so nothing here
-- can appear on the public website. Output: "key|json" lines with counts
-- and yes/no answers only: never a name or an ID (the IDs it uses stay in
-- psql variables and are not printed). An error in one check is reported
-- (standard error) and the next check still runs (ON_ERROR_ROLLBACK).
--
-- Each kind of person is tried the way the API presents them: the caller's
-- ID in request.jwt.claims and the API role (authenticated / anon /
-- service_role). Some statements are EXPECTED to be refused; the runner
-- compares the exact errors (judgePortfolioVerify in apply.mjs). The two
-- projects it works on are made here and rolled back with everything else;
-- no existing project is read or changed.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

-- An active administrator, an active staff member who is not one and has
-- no project access (there may be none), and IDs that belong to nobody yet.
SELECT (SELECT s.id FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS vw_admin,
       (SELECT s.id FROM public.staff_profiles AS s WHERE s.role <> 'admin' AND s.is_active
           AND NOT EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = s.id) ORDER BY s.created_at, s.id LIMIT 1) AS vw_staff,
       gen_random_uuid() AS vw_stranger, gen_random_uuid() AS vw_photo, gen_random_uuid() AS vw_photo2, gen_random_uuid() AS vw_photo3 \gset
SELECT 'vw_people', jsonb_build_object('admin', :{?vw_admin}, 'staff', :{?vw_staff});

-- 1. The administrator: two projects with photos (the Projects paths still
--    work with the new trigger on the photo list), a draft, the rules,
--    publishing, the photo guard.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vw_admin', 'role', 'authenticated')::text, true) AS claims \gset vw_quiet_
SET LOCAL ROLE authenticated;
INSERT INTO public.projects (name, project_type, internal_notes) VALUES ('Shared verification W (rolled back)', 'other', 'Internal note (rolled back).'),
  ('Shared verification W2 (rolled back)', 'other', '');
SELECT (SELECT p.id FROM public.projects AS p WHERE p.name = 'Shared verification W (rolled back)' LIMIT 1) AS vw_project,
       (SELECT p.id FROM public.projects AS p WHERE p.name = 'Shared verification W2 (rolled back)' LIMIT 1) AS vw_project2 \gset
WITH photo AS (INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (:'vw_photo', :'vw_project', 800, 600, 1000),
  (:'vw_photo2', :'vw_project', 800, 600, 1000), (:'vw_photo3', :'vw_project2', 800, 600, 1000) RETURNING created_by)
SELECT 'vw_admin_photos', jsonb_build_object('rows', count(*), 'adder_is_caller', bool_and(created_by = auth.uid())) FROM photo;
WITH draft AS (INSERT INTO public.project_website (project_id, content) VALUES
  (:'vw_project', jsonb_build_object('title', 'Shared verification (rolled back)', 'description', 'Rolled back.', 'category', 'other', 'location', '', 'year', 2026,
     'cover_photo_id', :'vw_photo', 'photo_ids', jsonb_build_array(:'vw_photo'))),
  (:'vw_project2', jsonb_build_object('title', 'Shared verification 2 (rolled back)', 'description', '', 'category', '', 'location', '', 'year', NULL,
     'cover_photo_id', :'vw_photo3', 'photo_ids', jsonb_build_array(:'vw_photo3')))
  RETURNING created_by, updated_by)
SELECT 'vw_admin_draft', jsonb_build_object('rows', count(*), 'creator_is_caller', bool_and(created_by = auth.uid() AND updated_by = auth.uid())) FROM draft;
UPDATE public.project_website SET content = content || '{"internal_notes": "x"}'::jsonb WHERE project_id = :'vw_project';   -- EXPECTED error 1: the website details are invalid
INSERT INTO public.project_published (project_id, slug, content) VALUES (:'vw_project', 'shared-verification-rolled-back', '{}'::jsonb);   -- EXPECTED error 2: only the saved draft
WITH live AS (INSERT INTO public.project_published (project_id, slug, content)
  SELECT w.project_id, 'shared-verification-rolled-back', w.content FROM public.project_website AS w WHERE w.project_id = :'vw_project' RETURNING published_by, slug)
SELECT 'vw_admin_publish', jsonb_build_object('rows', count(*), 'publisher_is_caller', bool_and(published_by = auth.uid())) FROM live;
WITH edited AS (UPDATE public.project_website SET content = jsonb_set(content, '{title}', '"Changed draft (rolled back)"'::jsonb) WHERE project_id = :'vw_project' RETURNING updated_by)
SELECT 'vw_draft_edit', jsonb_build_object('rows', count(*), 'editor_is_caller', bool_and(updated_by = auth.uid())) FROM edited;
SELECT 'vw_published_unchanged', jsonb_build_object('rows', count(*), 'old_title', bool_and(p.content ->> 'title' = 'Shared verification (rolled back)'),
  'draft_differs', bool_and(p.content IS DISTINCT FROM (SELECT w.content FROM public.project_website AS w WHERE w.project_id = p.project_id)))
  FROM public.project_published AS p WHERE p.project_id = :'vw_project';
DELETE FROM public.project_photos WHERE id = :'vw_photo';   -- EXPECTED error 3: this photo is shown on the website
WITH removed AS (DELETE FROM public.project_photos WHERE id = :'vw_photo2' RETURNING id)
SELECT 'vw_other_photo_removed', jsonb_build_object('rows', count(*)) FROM removed;
DELETE FROM public.project_website WHERE project_id = :'vw_project2';   -- EXPECTED error 4: permission denied for table project_website
RESET ROLE;

-- 2. A staff member without project access: reads; cannot save a draft,
--    publish or unpublish.
\if :{?vw_staff}
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vw_staff', 'role', 'authenticated')::text, true) AS claims \gset vw_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vw_staff_read', jsonb_build_object('drafts', (SELECT count(*) FROM public.project_website WHERE project_id IN (:'vw_project', :'vw_project2')),
  'published', (SELECT count(*) FROM public.project_published WHERE project_id = :'vw_project'));
WITH saved AS (UPDATE public.project_website SET content = jsonb_set(content, '{title}', '"By staff"'::jsonb) WHERE project_id = :'vw_project2' RETURNING project_id)
SELECT 'vw_staff_save', jsonb_build_object('rows', count(*)) FROM saved;
WITH gone AS (DELETE FROM public.project_published WHERE project_id = :'vw_project' RETURNING project_id)
SELECT 'vw_staff_unpublish', jsonb_build_object('rows', count(*)) FROM gone;
INSERT INTO public.project_published (project_id, slug, content)
  SELECT w.project_id, 'shared-verification-2-rolled-back', w.content FROM public.project_website AS w WHERE w.project_id = :'vw_project2';   -- EXPECTED error 5: row-level security, project_published
RESET ROLE;
\endif

-- 3. A signed-in account that is not staff: sees nothing.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vw_stranger', 'role', 'authenticated')::text, true) AS claims \gset vw_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vw_stranger_read', jsonb_build_object('drafts', (SELECT count(*) FROM public.project_website), 'published', (SELECT count(*) FROM public.project_published));
RESET ROLE;

-- 4. Without a sign-in (anon): both tables are closed.
SET LOCAL ROLE anon;
SELECT 'vw_anon_read', jsonb_build_object('published', count(*)) FROM public.project_published;   -- EXPECTED error 6: permission denied for table project_published
SELECT 'vw_anon_drafts', jsonb_build_object('drafts', count(*)) FROM public.project_website;   -- EXPECTED error 7: permission denied for table project_website
RESET ROLE;

-- 5. The service key (the public website, through the backend): address,
--    content and date of published projects, and nothing else.
SET LOCAL ROLE service_role;
SELECT 'vw_service_read', jsonb_build_object('rows', count(*), 'seven_fields', bool_and((SELECT count(*) FROM jsonb_object_keys(x.content)) = 7), 'dated', bool_and(x.published_at IS NOT NULL))
  FROM (SELECT p.slug, p.content, p.published_at FROM public.project_published AS p WHERE p.slug = 'shared-verification-rolled-back') AS x;
SELECT 'vw_service_ids', jsonb_build_object('rows', count(p.project_id)) FROM public.project_published AS p;   -- EXPECTED error 8: permission denied for table project_published
SELECT 'vw_service_drafts', jsonb_build_object('rows', count(*)) FROM public.project_website;   -- EXPECTED error 9: permission denied for table project_website
SELECT 'vw_service_projects', jsonb_build_object('rows', count(*)) FROM public.projects;   -- EXPECTED error 10: permission denied for table projects
DELETE FROM public.project_published WHERE slug = 'shared-verification-rolled-back';   -- EXPECTED error 11: permission denied for table project_published
RESET ROLE;

-- 6. The administrator unpublishes: only the published copy goes.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vw_admin', 'role', 'authenticated')::text, true) AS claims \gset vw_quiet_
SET LOCAL ROLE authenticated;
WITH gone AS (DELETE FROM public.project_published WHERE project_id = :'vw_project' RETURNING project_id)
SELECT 'vw_admin_unpublish', jsonb_build_object('rows', count(*),
  'draft_kept', (SELECT count(*) FROM public.project_website WHERE project_id = :'vw_project') = 1,
  'project_kept', (SELECT count(*) FROM public.projects WHERE id = :'vw_project') = 1,
  'photo_kept', (SELECT count(*) FROM public.project_photos WHERE id = :'vw_photo') = 1) FROM gone;
WITH removed AS (DELETE FROM public.project_photos WHERE id = :'vw_photo' RETURNING id)
SELECT 'vw_photo_removed_after', jsonb_build_object('rows', count(*)) FROM removed;
RESET ROLE;

-- What exists inside this transaction, seen as the database owner.
SELECT 'vw_rows_inside', jsonb_build_object('drafts', (SELECT count(*) FROM public.project_website), 'published', (SELECT count(*) FROM public.project_published));

ROLLBACK;
