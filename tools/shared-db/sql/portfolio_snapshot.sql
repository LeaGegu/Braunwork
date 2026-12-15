-- Shared database stage: read-only snapshot around the project website
-- change (written 2026-12-15). The runner takes it before and after
-- backend/sql/p2_project_website.sql and compares the two (judgePortfolio
-- in apply.mjs). Works with and without the change. Output: "key|json"
-- lines: object names, counts and hashes only, no content. READ ONLY;
-- ROLLBACK.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

-- The two tables of the website side: owner and row-level security.
SELECT 'w_tables', coalesce(jsonb_object_agg(c.relname, jsonb_build_object('owner', pg_get_userbyid(c.relowner)::text,
  'rls', c.relrowsecurity, 'forced', c.relforcerowsecurity) ORDER BY c.relname), '{}'::jsonb)
  FROM pg_class AS c
 WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('project_website', 'project_published');

-- How many rows each holds (null: the table does not exist).
SELECT 'w_rows', jsonb_object_agg(t.name, CASE WHEN to_regclass('public.' || t.name) IS NULL THEN NULL
  ELSE (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', t.name), false, true, '')))[1]::text::bigint END ORDER BY t.name)
  FROM (VALUES ('project_website'), ('project_published')) AS t(name);

-- Their policies: which action, for which roles.
SELECT 'w_policies', coalesce(jsonb_agg(jsonb_build_object('table', c.relname, 'name', p.polname, 'cmd', p.polcmd::text, 'permissive', p.polpermissive,
  'roles', (SELECT coalesce(jsonb_agg(r.rolname ORDER BY r.rolname), '["PUBLIC"]'::jsonb) FROM pg_roles AS r WHERE r.oid = ANY (p.polroles)))
  ORDER BY c.relname, p.polname), '[]'::jsonb)
  FROM pg_policy AS p JOIN pg_class AS c ON c.oid = p.polrelid
 WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('project_website', 'project_published');

-- What each API role may do with them: whole-table rights, and the columns
-- it may read, fill in or change.
SELECT 'w_grants', coalesce(jsonb_object_agg(x.k, x.v ORDER BY x.k), '{}'::jsonb) FROM (
  SELECT r.rolname || ' on ' || c.relname AS k, jsonb_build_object(
    'table', (SELECT coalesce(jsonb_agg(p.priv ORDER BY p.priv), '[]'::jsonb)
                FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
               WHERE has_table_privilege(r.oid, c.oid, p.priv)),
    'select_columns', (SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attname), '[]'::jsonb) FROM pg_attribute AS a
                        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege(r.oid, c.oid, a.attnum, 'SELECT')),
    'insert_columns', (SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attname), '[]'::jsonb) FROM pg_attribute AS a
                        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege(r.oid, c.oid, a.attnum, 'INSERT')),
    'update_columns', (SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attname), '[]'::jsonb) FROM pg_attribute AS a
                        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege(r.oid, c.oid, a.attnum, 'UPDATE'))) AS v
    FROM pg_roles AS r CROSS JOIN pg_class AS c
   WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'braunwork_function_owner')
     AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('project_website', 'project_published')) AS x;

-- Anything granted to everyone (PUBLIC) on them: must be nothing.
SELECT 'w_public_grants', jsonb_build_object('count', count(*))
  FROM pg_class AS c, LATERAL aclexplode(c.relacl) AS a
 WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('project_website', 'project_published') AND a.grantee = 0;

-- The trigger functions of the website side.
SELECT 'w_functions', coalesce(jsonb_object_agg(p.proname, jsonb_build_object('owner', pg_get_userbyid(p.proowner)::text,
  'security_definer', p.prosecdef, 'search_path_empty', p.proconfig = ARRAY['search_path=""']::text[],
  'api_roles_may_call', has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        OR has_function_privilege('service_role', p.oid, 'EXECUTE')) ORDER BY p.proname), '{}'::jsonb)
  FROM pg_proc AS p WHERE p.pronamespace = 'braunwork_private'::regnamespace AND p.proname LIKE 'project\_website\_%';

-- No project function in the public schema (nothing new callable through the API).
SELECT 'w_public_functions', jsonb_build_object('count', count(*))
  FROM pg_proc AS p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE '%project%';

-- The triggers on the two tables, and every trigger on the photo list
-- (the change adds exactly one there).
SELECT 'w_triggers', coalesce(jsonb_agg(x.t ORDER BY x.t), '[]'::jsonb) FROM (
  SELECT c.relname || ':' || t.tgname || ':' || t.tgenabled::text AS t
    FROM pg_trigger AS t JOIN pg_class AS c ON c.oid = t.tgrelid
   WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('project_website', 'project_published', 'project_photos')) AS x;

-- Not sent to Realtime subscribers.
SELECT 'w_realtime', coalesce(jsonb_agg(t.pubname || ':' || t.tablename ORDER BY 1), '[]'::jsonb)
  FROM pg_publication_tables AS t WHERE t.schemaname = 'public' AND t.tablename IN ('project_website', 'project_published');

-- Every OTHER table of the two project schemas (the project, photo, editor
-- and staff tables among them): columns, owner, grants, row-level security,
-- policies, constraints and triggers, as one fingerprint. Only the one
-- trigger this change adds to the photo list is left out of it.
SELECT 'w_other_tables', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, c.relname,
  pg_get_userbyid(c.relowner), coalesce(c.relacl::text, ''), c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || a.atttypid::regtype::text || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum)
     FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT coalesce(string_agg(concat_ws(':', p.polname, p.polcmd, p.polroles::text, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY p.polname), '')
     FROM pg_policy AS p WHERE p.polrelid = c.oid),
  (SELECT coalesce(string_agg(t.tgname || ':' || t.tgenabled::text, ',' ORDER BY t.tgname), '') FROM pg_trigger AS t
    WHERE t.tgrelid = c.oid AND NOT t.tgisinternal AND t.tgname <> 'project_photos_website_guard'),
  (SELECT coalesce(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), ',' ORDER BY con.conname), '') FROM pg_constraint AS con WHERE con.conrelid = c.oid)),
  E'\n' ORDER BY n.nspname, c.relname), '')))
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r'
   AND NOT (n.nspname = 'public' AND c.relname IN ('project_website', 'project_published'));

-- Every OTHER function of the two schemas: owner, grants, text.
SELECT 'w_other_functions', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, p.proname,
  oidvectortypes(p.proargtypes), pg_get_userbyid(p.proowner), coalesce(p.proacl::text, ''), p.prosecdef, coalesce(p.proconfig::text, ''), md5(p.prosrc)),
  E'\n' ORDER BY n.nspname, p.proname, oidvectortypes(p.proargtypes)), '')))
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND NOT (n.nspname = 'braunwork_private' AND p.proname LIKE 'project\_website\_%');

-- Evidence only (people may be working while this runs): how many internal
-- projects and photos there are. The change does not touch them.
SELECT 'w_project_rows', jsonb_object_agg(t.name, CASE WHEN to_regclass('public.' || t.name) IS NULL THEN NULL
  ELSE (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', t.name), false, true, '')))[1]::text::bigint END ORDER BY t.name)
  FROM (VALUES ('projects'), ('project_photos'), ('project_editors')) AS t(name);

-- What the rules rely on: Projects is there, the API's way of naming the
-- signed-in person, and that this session may act as the API roles.
SELECT 'w_projects_there', jsonb_build_object('tables', (SELECT count(*) FROM pg_class AS c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
  AND c.relname IN ('projects', 'project_photos', 'project_editors') AND c.relrowsecurity AND c.relforcerowsecurity));
SELECT 'w_auth_uid', jsonb_build_object('reads_request_claims', pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%');
SELECT 'w_can_act_as', jsonb_build_object('anon', pg_has_role(current_user, 'anon', 'SET'), 'authenticated', pg_has_role(current_user, 'authenticated', 'SET'),
  'service_role', pg_has_role(current_user, 'service_role', 'SET'));

ROLLBACK;
