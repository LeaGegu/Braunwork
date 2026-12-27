-- Shared database stage: functional checks of the project order change (P6)
-- that change nothing (written 2026-12-27). Everything runs inside ONE
-- transaction that always ends in ROLLBACK; this file contains no COMMIT.
-- Uncommitted rows are never visible to other sessions, so nothing here can
-- appear on the public website: the order visitors get stays the stored
-- one. Output: "key|json" lines with counts and yes/no answers only: never
-- a name, an address or an ID (the IDs it uses stay in psql variables and
-- are not printed). An error in one check is reported (standard error) and
-- the next check still runs (ON_ERROR_ROLLBACK).
--
-- People are tried the way the API presents them: the caller's ID in
-- request.jwt.claims and the API role authenticated; the public website's
-- read with the API role service_role; a visitor without a sign-in with
-- anon. Some statements are EXPECTED to be refused; the runner compares the
-- exact errors (judgeOrderVerify in apply.mjs). The two projects it works
-- on are made and published here and rolled back with everything else; no
-- existing project, draft or published copy is read or changed. The one
-- row of the order is changed inside this transaction only and is back as
-- it was at the ROLLBACK (while this runs, a real save of the order waits
-- a moment for it). Every change names the row (WHERE id), as the backend's
-- save does: through the API, Supabase refuses a change without a WHERE
-- part before anything else.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

-- An active administrator, an active staff member who is not one (if there
-- is one), IDs that belong to nothing yet (two photos, a signed-in account
-- that is not staff) and the order as stored now.
SELECT (SELECT s.id FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS vo_admin,
       (SELECT s.id FROM public.staff_profiles AS s WHERE s.role <> 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS vo_staff,
       gen_random_uuid() AS vo_a, gen_random_uuid() AS vo_b, gen_random_uuid() AS vo_stranger,
       (SELECT o.slugs FROM public.project_website_order AS o) AS vo_stored \gset
SELECT 'vo_people', jsonb_build_object('admin', :{?vo_admin}, 'staff', :{?vo_staff});

SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vo_admin', 'role', 'authenticated')::text, true) AS claims \gset vo_quiet_
SET LOCAL ROLE authenticated;

-- 1. The administrator sees the one row.
SELECT 'vo_admin_read', jsonb_build_object('rows', count(*), 'as_stored', bool_and(o.slugs = :'vo_stored'::text[]), 'key', bool_and(o.id))
  FROM public.project_website_order AS o;

-- 2. Two projects, each with a photo and a website draft, both published
--    (rolled back with everything else).
INSERT INTO public.projects (name, project_type, internal_notes) VALUES ('Shared verification O (rolled back)', 'other', 'Internal note (rolled back).'),
  ('Shared verification O2 (rolled back)', 'other', '');
SELECT (SELECT p.id FROM public.projects AS p WHERE p.name = 'Shared verification O (rolled back)' LIMIT 1) AS vo_project,
       (SELECT p.id FROM public.projects AS p WHERE p.name = 'Shared verification O2 (rolled back)' LIMIT 1) AS vo_project2 \gset
WITH photo AS (INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (:'vo_a', :'vo_project', 800, 600, 1000),
  (:'vo_b', :'vo_project2', 800, 600, 1000) RETURNING id)
SELECT 'vo_photos', jsonb_build_object('rows', count(*)) FROM photo;
WITH draft AS (INSERT INTO public.project_website (project_id, content) VALUES
  (:'vo_project', jsonb_build_object('title', 'Shared verification O (rolled back)', 'description', 'Rolled back.', 'category', 'other', 'location', '', 'year', 2026,
     'cover_photo_id', :'vo_a', 'photo_ids', jsonb_build_array(:'vo_a'))),
  (:'vo_project2', jsonb_build_object('title', 'Shared verification O2 (rolled back)', 'description', 'Rolled back.', 'category', 'other', 'location', '', 'year', 2026,
     'cover_photo_id', :'vo_b', 'photo_ids', jsonb_build_array(:'vo_b'))) RETURNING project_id)
SELECT 'vo_drafts', jsonb_build_object('rows', count(*)) FROM draft;
WITH live AS (INSERT INTO public.project_published (project_id, slug, content)
  SELECT w.project_id, CASE WHEN w.project_id = :'vo_project' THEN 'shared-verification-o-rolled-back' ELSE 'shared-verification-o2-rolled-back' END, w.content
    FROM public.project_website AS w WHERE w.project_id IN (:'vo_project', :'vo_project2') RETURNING slug)
SELECT 'vo_published', jsonb_build_object('rows', count(*)) FROM live;

-- 3. The administrator saves an order: the second project before the
--    first. Stored as sent; the database notes who saved it and when.
WITH saved AS (UPDATE public.project_website_order SET slugs = ARRAY['shared-verification-o2-rolled-back', 'shared-verification-o-rolled-back']
  WHERE id RETURNING slugs, updated_by, updated_at, id)
SELECT 'vo_saved', jsonb_build_object('rows', count(*), 'as_sent', bool_and(slugs = ARRAY['shared-verification-o2-rolled-back', 'shared-verification-o-rolled-back']),
  'saver_is_caller', bool_and(updated_by = auth.uid()), 'dated', bool_and(updated_at > now() - interval '1 hour'), 'key', bool_and(id)) FROM saved;

-- 4. Orders the rules refuse. Each statement is EXPECTED to fail with "The
--    order of the projects is invalid." (errors 1 to 7).
UPDATE public.project_website_order SET slugs = ARRAY['shared-verification-o-rolled-back', 'shared-verification-o-rolled-back'] WHERE id;   -- EXPECTED error 1: the same project twice
UPDATE public.project_website_order SET slugs = ARRAY['Shared-Verification-O-Rolled-Back'] WHERE id;   -- EXPECTED error 2: capitals
UPDATE public.project_website_order SET slugs = ARRAY['shared-verification-o-rolled-back', ''] WHERE id;   -- EXPECTED error 3: an empty entry
UPDATE public.project_website_order SET slugs = ARRAY['shared-verification-o-rolled-back', NULL] WHERE id;   -- EXPECTED error 4: a missing entry
UPDATE public.project_website_order SET slugs = ARRAY[repeat('a', 81)] WHERE id;   -- EXPECTED error 5: an entry of 81 characters
UPDATE public.project_website_order SET slugs = ARRAY[ARRAY['shared-verification-o-rolled-back'], ARRAY['shared-verification-o2-rolled-back']] WHERE id;   -- EXPECTED error 6: a list of lists
UPDATE public.project_website_order SET slugs = NULL WHERE id;   -- EXPECTED error 7: no list

-- 5. A project that is not on the website cannot be placed. EXPECTED to
--    fail with "A project in the order is not on the website." (error 8).
UPDATE public.project_website_order SET slugs = ARRAY['shared-verification-o-rolled-back', 'shared-verification-o3-rolled-back'] WHERE id;   -- EXPECTED error 8

-- 6. Nothing but the list can be changed, and no row added or removed, not
--    even by an administrator (errors 9 to 13).
UPDATE public.project_website_order SET updated_by = NULL WHERE id;   -- EXPECTED error 9: permission denied for table project_website_order
UPDATE public.project_website_order SET updated_at = now() WHERE id;   -- EXPECTED error 10: permission denied for table project_website_order
UPDATE public.project_website_order SET id = false WHERE id;   -- EXPECTED error 11: permission denied for table project_website_order
INSERT INTO public.project_website_order (slugs) VALUES ('{}');   -- EXPECTED error 12: permission denied for table project_website_order
DELETE FROM public.project_website_order WHERE id;   -- EXPECTED error 13: permission denied for table project_website_order
SELECT 'vo_kept', jsonb_build_object('rows', count(*), 'as_saved', bool_and(o.slugs = ARRAY['shared-verification-o2-rolled-back', 'shared-verification-o-rolled-back']))
  FROM public.project_website_order AS o;
RESET ROLE;

-- 7. The service key (the public website, through the backend) reads the
--    list and nothing else of the row, and cannot change it.
SET LOCAL ROLE service_role;
SELECT 'vo_service_read', jsonb_build_object('rows', count(*), 'as_saved', bool_and(o.slugs = ARRAY['shared-verification-o2-rolled-back', 'shared-verification-o-rolled-back']))
  FROM public.project_website_order AS o;
SELECT 'vo_service_who', jsonb_build_object('rows', count(o.updated_by)) FROM public.project_website_order AS o;   -- EXPECTED error 14: permission denied for table project_website_order
UPDATE public.project_website_order SET slugs = '{}' WHERE id;   -- EXPECTED error 15: permission denied for table project_website_order
RESET ROLE;

-- 8. A staff member who is not an administrator sees the order and cannot
--    change it (the change reaches no row).
\if :{?vo_staff}
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vo_staff', 'role', 'authenticated')::text, true) AS claims \gset vo_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vo_staff_read', jsonb_build_object('rows', count(*)) FROM public.project_website_order;
WITH tried AS (UPDATE public.project_website_order SET slugs = '{}' WHERE id RETURNING id)
SELECT 'vo_staff_change', jsonb_build_object('rows', count(*)) FROM tried;
RESET ROLE;
\endif

-- 9. A signed-in account that is not staff sees no row and changes none;
--    without a sign-in (anon) the table is closed.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vo_stranger', 'role', 'authenticated')::text, true) AS claims \gset vo_quiet_
SET LOCAL ROLE authenticated;
SELECT 'vo_stranger_read', jsonb_build_object('rows', count(*)) FROM public.project_website_order;
WITH tried AS (UPDATE public.project_website_order SET slugs = '{}' WHERE id RETURNING id)
SELECT 'vo_stranger_change', jsonb_build_object('rows', count(*)) FROM tried;
RESET ROLE;
SET LOCAL ROLE anon;
SELECT 'vo_anon_read', jsonb_build_object('rows', count(*)) FROM public.project_website_order;   -- EXPECTED error 16: permission denied for table project_website_order
RESET ROLE;

-- 10. The administrator takes the second project off the website. The
--     order still names it (the backend skips such a name); saving the same
--     list again is refused (error 17), and a list without it is accepted.
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'vo_admin', 'role', 'authenticated')::text, true) AS claims \gset vo_quiet_
SET LOCAL ROLE authenticated;
WITH gone AS (DELETE FROM public.project_published WHERE project_id = :'vo_project2' RETURNING slug)
SELECT 'vo_unpublished', jsonb_build_object('rows', count(*)) FROM gone;
SELECT 'vo_stale', jsonb_build_object('rows', count(*), 'still_named', bool_and(o.slugs = ARRAY['shared-verification-o2-rolled-back', 'shared-verification-o-rolled-back']))
  FROM public.project_website_order AS o;
UPDATE public.project_website_order SET slugs = ARRAY['shared-verification-o2-rolled-back', 'shared-verification-o-rolled-back'] WHERE id;   -- EXPECTED error 17: A project in the order is not on the website.
WITH saved AS (UPDATE public.project_website_order SET slugs = ARRAY['shared-verification-o-rolled-back'] WHERE id RETURNING slugs)
SELECT 'vo_saved_without', jsonb_build_object('rows', count(*), 'as_sent', bool_and(slugs = ARRAY['shared-verification-o-rolled-back'])) FROM saved;

-- 11. The order as it was stored before these checks is accepted again
--     (an empty list right after the change).
WITH saved AS (UPDATE public.project_website_order SET slugs = :'vo_stored'::text[] WHERE id RETURNING slugs)
SELECT 'vo_put_back', jsonb_build_object('rows', count(*), 'as_stored', bool_and(slugs = :'vo_stored'::text[])) FROM saved;
RESET ROLE;

-- What this transaction itself holds, seen as the database owner.
SELECT 'vo_rows_inside', jsonb_build_object('order_rows', (SELECT count(*) FROM public.project_website_order),
  'own_projects', (SELECT count(*) FROM public.projects WHERE id IN (:'vo_project', :'vo_project2')),
  'own_drafts', (SELECT count(*) FROM public.project_website WHERE project_id IN (:'vo_project', :'vo_project2')),
  'own_published', (SELECT count(*) FROM public.project_published WHERE project_id IN (:'vo_project', :'vo_project2')));

ROLLBACK;
