-- Shared database stage: functional checks of the activity history (A1)
-- that change nothing (written 2026-12-16). Everything runs inside ONE
-- transaction that always ends in ROLLBACK; this file contains no COMMIT.
-- Uncommitted rows are never visible to other sessions. Output: "key|json"
-- lines with counts and yes/no answers only: never a name, a label or an
-- ID (the IDs and the administrator's name it uses stay in psql variables
-- and are not printed; project names can carry a client's family name).
-- An error in one check is reported (standard error) and the next check
-- still runs (ON_ERROR_ROLLBACK).
--
-- Each kind of caller is tried the way the API presents them: the caller's
-- ID in request.jwt.claims and the API role (authenticated / anon /
-- service_role), and for the backend's server key the header
-- x-braunwork-actor in request.headers. Some statements are EXPECTED to be
-- refused; the runner compares the exact errors (judgeActivityVerify in
-- apply.mjs). The project and the customer it works on are made here and
-- rolled back with everything else; the one existing row it changes (the
-- administrator's name, changed and put back through the same function the
-- backend uses) is rolled back too. No other existing row is changed.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

-- An active administrator with a name (the check renames them and puts
-- the name back; the readiness check makes sure one exists); an active
-- staff member who is not one (there may be none); an ID that belongs to
-- nobody; the newest record so far.
SELECT (SELECT s.id FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active AND nullif(btrim(s.full_name), '') IS NOT NULL
         ORDER BY s.created_at, s.id LIMIT 1) AS va_admin,
       (SELECT s.id FROM public.staff_profiles AS s WHERE s.role <> 'admin' AND s.is_active ORDER BY s.created_at, s.id LIMIT 1) AS va_staff,
       gen_random_uuid() AS va_stranger,
       (SELECT coalesce(max(a.id), 0) FROM public.activity_log AS a) AS va_max0 \gset
SELECT s.full_name AS va_admin_name FROM public.staff_profiles AS s WHERE s.id = :'va_admin' \gset
SELECT 'va_people', jsonb_build_object('admin', :{?va_admin}, 'staff', :{?va_staff});

-- 1. The administrator with their own sign-in: a project (created, renamed
--    and moved on in one change) and a customer with one contact (created,
--    then renamed and archived in one change).
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'va_admin', 'role', 'authenticated')::text, true) AS claims \gset va_quiet_
SET LOCAL ROLE authenticated;
WITH made AS (INSERT INTO public.projects (name, project_type) VALUES ('Shared verification A (rolled back)', 'other') RETURNING id)
SELECT made.id AS va_project FROM made \gset
WITH edited AS (UPDATE public.projects SET name = 'Shared verification A2 (rolled back)', status = 'ongoing' WHERE id = :'va_project' RETURNING id)
SELECT 'va_admin_project', jsonb_build_object('made', :{?va_project}, 'edited', count(*)) FROM edited;
SELECT public.customers_create('Shared verification A customer (rolled back)', '', '', '',
  '[{"kind": "email", "value": "shared-verify-activity@example.test", "label": ""}]'::jsonb, NULL) AS va_customer \gset
WITH edited AS (UPDATE public.customers SET name = 'Shared verification A customer 2 (rolled back)', archived = true WHERE id = :'va_customer' RETURNING id)
SELECT 'va_admin_customer', jsonb_build_object('made', :{?va_customer}, 'edited', count(*)) FROM edited;
-- Reading: the administrator sees the new records with the CURRENT names.
SELECT 'va_admin_list', jsonb_build_object(
  'project_created', count(*) FILTER (WHERE l.action = 'project_created' AND l.target_id = :'va_project'),
  'project_renamed', count(*) FILTER (WHERE l.action = 'project_updated' AND l.target_id = :'va_project' AND l.changes = '{"name": "changed"}'::jsonb),
  'project_status', count(*) FILTER (WHERE l.action = 'project_status_changed' AND l.target_id = :'va_project'
                                      AND l.changes = '{"status": {"old": "planning", "new": "ongoing"}}'::jsonb),
  'customer_created', count(*) FILTER (WHERE l.action = 'customer_created' AND l.target_id = :'va_customer'),
  'customer_renamed', count(*) FILTER (WHERE l.action = 'customer_updated' AND l.target_id = :'va_customer' AND l.changes = '{"name": "changed"}'::jsonb),
  'customer_archived', count(*) FILTER (WHERE l.action = 'customer_archived' AND l.target_id = :'va_customer'),
  'current_names', bool_and(CASE l.target_type WHEN 'project' THEN l.target_label = 'Shared verification A2 (rolled back)'
                                               ELSE l.target_label = 'Shared verification A customer 2 (rolled back)' END),
  'actor_is_admin', bool_and(l.actor_name = left(coalesce(nullif(btrim(:'va_admin_name'), ''), 'Unknown user'), 200)))
  FROM public.activity_list(NULL, 100, 0) AS l WHERE l.target_id IN (:'va_project', :'va_customer');
SELECT 'va_admin_search', jsonb_build_object(
  'project', count(*) FILTER (WHERE l.target_id = :'va_project'), 'customer', count(*) FILTER (WHERE l.target_id = :'va_customer'))
  FROM public.activity_list('shared verification a2', 50, 0) AS l;
SELECT count(*) FROM public.activity_list(NULL, 101, 0);   -- EXPECTED error 1: Invalid search or paging.
SELECT count(*) FROM public.activity_log;   -- EXPECTED error 2: permission denied for table activity_log
RESET ROLE;

-- 2. The backend's server key, as for staff changes: with the header that
--    names the signed-in administrator, then with a header that names
--    nobody (not believed). The administrator's name is changed and put
--    back through the function the backend uses.
SELECT set_config('request.jwt.claims', '{"role": "service_role"}', true) AS claims \gset va_quiet_
SELECT set_config('request.headers', jsonb_build_object('x-braunwork-actor', :'va_admin')::text, true) AS headers \gset va_quiet_
SET LOCAL ROLE service_role;
SELECT 'va_server_rename', jsonb_build_object('rows', count(*))
  FROM public.admin_update_staff_profile(:'va_admin', 'Shared verification name (rolled back)', NULL, NULL, NULL);
RESET ROLE;
SELECT set_config('request.headers', jsonb_build_object('x-braunwork-actor', :'va_stranger')::text, true) AS headers \gset va_quiet_
SET LOCAL ROLE service_role;
SELECT 'va_server_restore', jsonb_build_object('rows', count(*))
  FROM public.admin_update_staff_profile(:'va_admin', :'va_admin_name', NULL, NULL, NULL);
SELECT count(*) FROM public.activity_list(NULL, 50, 0);   -- EXPECTED error 3: permission denied for function activity_list
SELECT count(*) FROM public.activity_log;   -- EXPECTED error 4: permission denied for table activity_log
RESET ROLE;
SELECT set_config('request.headers', '', true) AS headers \gset va_quiet_

-- 3. Work done directly in the database (no API request at all).
SELECT set_config('request.jwt.claims', '', true) AS claims \gset va_quiet_
WITH edited AS (UPDATE public.projects SET status = 'on_hold' WHERE id = :'va_project' RETURNING id)
SELECT 'va_direct', jsonb_build_object('rows', count(*)) FROM edited;

-- 4. Nobody writes, changes or deletes the history, not even the owner
--    of the table; only administrators read it.
INSERT INTO public.activity_log (actor_name, action, target_type, target_id) VALUES ('Forged', 'project_created', 'project', :'va_project');   -- EXPECTED error 5: The activity history is written only by its triggers.
UPDATE public.activity_log SET actor_name = 'Forged' WHERE target_id = :'va_project';   -- EXPECTED error 6: The activity history cannot be changed or deleted.
DELETE FROM public.activity_log WHERE target_id = :'va_project';   -- EXPECTED error 7: The activity history cannot be changed or deleted.
\if :{?va_staff}
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'va_staff', 'role', 'authenticated')::text, true) AS claims \gset va_quiet_
SET LOCAL ROLE authenticated;
SELECT count(*) FROM public.activity_list(NULL, 50, 0);   -- EXPECTED error 8: Only active administrators can read the activity history.
RESET ROLE;
\endif
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', :'va_stranger', 'role', 'authenticated')::text, true) AS claims \gset va_quiet_
SET LOCAL ROLE authenticated;
SELECT count(*) FROM public.activity_list(NULL, 50, 0);   -- EXPECTED error 9: Only active administrators can read the activity history.
RESET ROLE;
SET LOCAL ROLE anon;
SELECT count(*) FROM public.activity_list(NULL, 50, 0);   -- EXPECTED error 10: permission denied for function activity_list
RESET ROLE;
SELECT set_config('request.jwt.claims', '', true) AS claims \gset va_quiet_

-- What was recorded inside this transaction, seen as the table's owner
-- (only the records about the rows made or changed here are counted).
-- Project and customer records hold no names (Option B); staff records
-- keep the staff name as it was (owner's decision), so they are left out
-- of no_labels and no_names.
SELECT 'va_stored', jsonb_build_object(
  'project', count(*) FILTER (WHERE a.target_type = 'project' AND a.target_id = :'va_project'),
  'customer', count(*) FILTER (WHERE a.target_type = 'customer' AND a.target_id = :'va_customer'),
  'staff', count(*) FILTER (WHERE a.target_type = 'staff' AND a.target_id = :'va_admin'),
  'no_labels', coalesce(bool_and(a.target_label = '') FILTER (WHERE a.target_type <> 'staff'), false),
  'no_names', NOT coalesce(bool_or(a.changes::text LIKE '%Shared verification%' OR a.changes::text LIKE '%example.test%') FILTER (WHERE a.target_type <> 'staff'), true),
  'contacts_recorded', count(*) FILTER (WHERE a.changes ? 'contact'))
  FROM public.activity_log AS a WHERE a.id > :va_max0 AND a.target_id IN (:'va_project', :'va_customer', :'va_admin');
SELECT 'va_actors', jsonb_build_object(
  'own_sign_in', count(*) FILTER (WHERE a.target_id IN (:'va_project', :'va_customer') AND a.actor_user_id = :'va_admin') = 6,
  'header_admin', count(*) FILTER (WHERE a.action = 'staff_name_changed' AND a.actor_user_id = :'va_admin') = 1,
  'header_nobody', count(*) FILTER (WHERE a.action = 'staff_name_changed' AND a.actor_user_id IS NULL AND a.actor_name = 'Server (unidentified)') = 1,
  'direct', count(*) FILTER (WHERE a.action = 'project_status_changed' AND a.actor_user_id IS NULL AND a.actor_name = 'Database (direct)'
                              AND a.changes = '{"status": {"old": "ongoing", "new": "on_hold"}}'::jsonb) = 1,
  'staff_label_kept', count(*) FILTER (WHERE a.action = 'staff_name_changed' AND a.target_label = 'Shared verification name (rolled back)') = 1)
  FROM public.activity_log AS a WHERE a.id > :va_max0 AND a.target_id IN (:'va_project', :'va_customer', :'va_admin');
SELECT 'va_name_back', jsonb_build_object('same', (SELECT s.full_name FROM public.staff_profiles AS s WHERE s.id = :'va_admin') IS NOT DISTINCT FROM :'va_admin_name');

ROLLBACK;
