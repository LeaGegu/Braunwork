-- Shared database stage: functional checks of Projects that change nothing
-- (written 2026-12-14). Everything runs inside ONE transaction that always
-- ends in ROLLBACK; this file contains no COMMIT. Uncommitted rows are
-- never visible to other sessions. Output: "key|json" lines with counts and
-- yes/no answers only: never a name or an ID (the staff IDs it uses stay in
-- psql variables and are not printed). An error in one check is reported
-- (standard error) and the next check still runs (ON_ERROR_ROLLBACK).
--
-- Each kind of person is tried the way the API presents them: the caller's
-- ID in request.jwt.claims and the API role (authenticated / anon /
-- service_role). Six statements are EXPECTED to be refused; the runner
-- compares the exact errors (judgeProjectsVerify in apply.mjs).
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

-- An active administrator, an active staff member who is not one (there
-- may be none), and an ID that belongs to nobody.
SELECT (SELECT s.id FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS vp_admin,
       (SELECT s.id FROM public.staff_profiles AS s WHERE s.role <> 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS vp_staff,
       gen_random_uuid() AS vp_stranger, gen_random_uuid() AS vp_photo \gset
SELECT 'vp_people', jsonb_build_object('admin', :{?vp_admin}, 'staff', :{?vp_staff});

-- 1. The administrator: create, edit, add a photo; deleting is refused.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vp_admin', 'role', 'authenticated')::text, true) AS claims \gset vp_quiet_
SET LOCAL ROLE authenticated;
WITH made AS (INSERT INTO public.projects (name, project_type) VALUES ('Shared verification (rolled back)', 'other') RETURNING status, created_by)
SELECT 'vp_admin_create', jsonb_build_object('rows', count(*), 'status', min(status), 'creator_is_caller', bool_and(created_by = auth.uid())) FROM made;
SELECT p.id AS vp_project FROM public.projects AS p WHERE p.name = 'Shared verification (rolled back)' LIMIT 1 \gset
WITH edited AS (UPDATE public.projects SET status = 'ongoing', internal_notes = 'Rolled back.' WHERE id = :'vp_project' RETURNING updated_by, updated_at > created_at AS moved)
SELECT 'vp_admin_edit', jsonb_build_object('rows', count(*), 'editor_is_caller', bool_and(updated_by = auth.uid()), 'time_moved', bool_and(moved)) FROM edited;
WITH photo AS (INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (:'vp_photo', :'vp_project', 800, 600, 1000) RETURNING created_by)
SELECT 'vp_admin_photo', jsonb_build_object('rows', count(*), 'adder_is_caller', bool_and(created_by = auth.uid())) FROM photo;
DELETE FROM public.projects WHERE id = :'vp_project';   -- EXPECTED error 1: permission denied for table projects
RESET ROLE;

-- 2. A staff member without project access: reads, cannot change; then the
--    administrator gives access and the staff member can create.
\if :{?vp_staff}
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vp_staff', 'role', 'authenticated')::text, true) AS claims \gset vp_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vp_staff_read', jsonb_build_object('projects', (SELECT count(*) FROM public.projects), 'photos', (SELECT count(*) FROM public.project_photos),
  'access_rows_seen', (SELECT count(*) FROM public.project_editors));
WITH edited AS (UPDATE public.projects SET name = 'Changed by staff' WHERE id = :'vp_project' RETURNING id)
SELECT 'vp_staff_edit', jsonb_build_object('rows', count(*)) FROM edited;
INSERT INTO public.projects (name, project_type) VALUES ('Shared verification 2 (rolled back)', 'other');   -- EXPECTED error 2: row-level security, projects
INSERT INTO public.project_editors (staff_id) VALUES (:'vp_staff');   -- EXPECTED error 3: row-level security, project_editors
RESET ROLE;
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vp_admin', 'role', 'authenticated')::text, true) AS claims \gset vp_quiet_
SET LOCAL ROLE authenticated;
WITH given AS (INSERT INTO public.project_editors (staff_id) VALUES (:'vp_staff') RETURNING granted_by)
SELECT 'vp_admin_grant', jsonb_build_object('rows', count(*), 'giver_is_caller', bool_and(granted_by = auth.uid())) FROM given;
RESET ROLE;
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vp_staff', 'role', 'authenticated')::text, true) AS claims \gset vp_quiet_
SET LOCAL ROLE authenticated;
WITH made AS (INSERT INTO public.projects (name, project_type) VALUES ('Shared verification 2 (rolled back)', 'other') RETURNING created_by)
SELECT 'vp_editor_create', jsonb_build_object('rows', count(*), 'creator_is_caller', bool_and(created_by = auth.uid()),
  'access_rows_seen', (SELECT count(*) FROM public.project_editors)) FROM made;
RESET ROLE;
\endif

-- 3. A signed-in account that is not staff: sees nothing, cannot create.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vp_stranger', 'role', 'authenticated')::text, true) AS claims \gset vp_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vp_stranger_read', jsonb_build_object('projects', (SELECT count(*) FROM public.projects), 'photos', (SELECT count(*) FROM public.project_photos),
  'access_rows_seen', (SELECT count(*) FROM public.project_editors));
INSERT INTO public.projects (name, project_type) VALUES ('Shared verification 3 (rolled back)', 'other');   -- EXPECTED error 4: row-level security, projects
RESET ROLE;

-- 4. Without a sign-in (anon) and with the service key: the tables are closed.
SET LOCAL ROLE anon;
SELECT 'vp_anon_read', jsonb_build_object('projects', count(*)) FROM public.projects;   -- EXPECTED error 5: permission denied for table projects
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT 'vp_service_read', jsonb_build_object('projects', count(*)) FROM public.projects;   -- EXPECTED error 6: permission denied for table projects
RESET ROLE;

-- What exists inside this transaction, seen as the database owner.
SELECT 'vp_rows_inside', jsonb_build_object('projects', (SELECT count(*) FROM public.projects), 'photos', (SELECT count(*) FROM public.project_photos),
  'editors', (SELECT count(*) FROM public.project_editors));

ROLLBACK;
