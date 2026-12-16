-- Shared database stage: read-only snapshot around the activity history
-- change (A1, backend/sql/a1_activity_log.sql; written 2026-12-16). The
-- runner takes it before and after the change and compares the two
-- (activityReadiness and judgeActivity in apply.mjs); the check inside the
-- transaction (sql/activity_gate.sql) uses the same statements. Works with
-- and without the change. Output: "key|json" lines: object names, counts
-- and hashes only, never a stored value. READ ONLY; ROLLBACK.
--
-- A1 adds one trigger to each of six existing tables. The fingerprints of
-- "everything else" below therefore leave out exactly what A1 adds (the
-- table public.activity_log, the activity_* functions and the activity_*
-- triggers) and nothing more; the trigger lists of the six tables are read
-- separately (a_table_triggers) and must be the ones before plus one each.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '120s';
SET LOCAL lock_timeout = '2s';
-- Every name below is written in full: the hashes do not depend on the
-- session's settings, so the shared database and the rehearsal compare.
SET LOCAL search_path = pg_catalog;

-- The order of the changes: each earlier stage must be there.
SELECT 'a_order', jsonb_build_object(
  'migration_a', to_regprocedure('public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text)') IS NOT NULL,
  'w1', to_regclass('braunwork_private.website_security_events') IS NOT NULL,
  'w2_documents', CASE WHEN to_regclass('braunwork_private.website_documents') IS NULL THEN 0
    ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM braunwork_private.website_documents', false, true, '')))[1]::text::int END,
  'projects', (SELECT count(*) FROM pg_class AS c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                AND c.relname IN ('projects', 'project_photos', 'project_editors') AND c.relrowsecurity AND c.relforcerowsecurity),
  'project_website', (SELECT count(*) FROM pg_class AS c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                AND c.relname IN ('project_website', 'project_published') AND c.relrowsecurity AND c.relforcerowsecurity),
  'customers', (SELECT count(*) FROM pg_class AS c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                AND c.relname IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity') AND c.relrowsecurity),
  'inquiry_customer_column', EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.inquiries'::regclass AND attname = 'customer_id' AND NOT attisdropped));

-- What the change's own preflight requires (it refuses otherwise): this
-- session owns the six tables that get a trigger, may bypass row-level
-- security (the read function reads W1's events, whose row-level security
-- is forced with no policy) and may read the five sources it joins; and
-- what the checks after it need (an active administrator with a name).
SELECT 'a_prereqs', jsonb_build_object(
  'owns_the_six', (SELECT count(*) FROM pg_class AS c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                    AND c.relname IN ('staff_profiles', 'project_editors', 'projects', 'project_published', 'customers', 'customer_contacts')
                    AND c.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) = 6,
  'bypassrls', (SELECT r.rolbypassrls FROM pg_roles AS r WHERE r.rolname = current_user),
  'reads_sources', to_regclass('braunwork_private.website_security_events') IS NOT NULL AND to_regclass('public.inquiry_activity') IS NOT NULL
                   AND to_regclass('public.customers') IS NOT NULL AND to_regclass('public.projects') IS NOT NULL
                   AND has_table_privilege(current_user, 'braunwork_private.website_security_events', 'SELECT')
                   AND has_table_privilege(current_user, 'public.inquiry_activity', 'SELECT') AND has_table_privilege(current_user, 'public.inquiries', 'SELECT')
                   AND has_table_privilege(current_user, 'public.customers', 'SELECT') AND has_table_privilege(current_user, 'public.projects', 'SELECT'),
  'staff_readable', has_table_privilege('authenticated', 'public.staff_profiles', 'SELECT'),
  'named_admin', EXISTS (SELECT 1 FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active AND nullif(btrim(s.full_name), '') IS NOT NULL),
  'auth_uid_reads_claims', pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%',
  'can_act_as', pg_has_role(current_user, 'anon', 'SET') AND pg_has_role(current_user, 'authenticated', 'SET') AND pg_has_role(current_user, 'service_role', 'SET'));

-- The new table: owner and row-level security ({} while it does not exist).
SELECT 'a_tables', coalesce(jsonb_object_agg(c.relname, jsonb_build_object('owner', pg_get_userbyid(c.relowner)::text,
  'rls', c.relrowsecurity, 'forced', c.relforcerowsecurity) ORDER BY c.relname), '{}'::jsonb)
  FROM pg_class AS c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname = 'activity_log';

-- How many records it holds (null: the table does not exist).
SELECT 'a_rows', jsonb_build_object('activity_log', CASE WHEN to_regclass('public.activity_log') IS NULL THEN NULL
  ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public.activity_log', false, true, '')))[1]::text::bigint END);

-- Its policies (designed: none).
SELECT 'a_policies', coalesce(jsonb_agg(p.polname ORDER BY p.polname COLLATE "C"), '[]'::jsonb)
  FROM pg_policy AS p JOIN pg_class AS c ON c.oid = p.polrelid
 WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'activity_log';

-- What each API role may do with the table and its number sequence
-- (designed: nothing at all; {} while they do not exist).
SELECT 'a_grants', coalesce(jsonb_object_agg(r.rolname || ' on activity_log', jsonb_build_object(
    'table', (SELECT coalesce(jsonb_agg(p.priv ORDER BY p.priv COLLATE "C"), '[]'::jsonb)
                FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
               WHERE has_table_privilege(r.oid, c.oid, p.priv)),
    'columns', (SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attname COLLATE "C"), '[]'::jsonb) FROM pg_attribute AS a
                 WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                   AND (has_column_privilege(r.oid, c.oid, a.attnum, 'SELECT') OR has_column_privilege(r.oid, c.oid, a.attnum, 'INSERT')
                        OR has_column_privilege(r.oid, c.oid, a.attnum, 'UPDATE'))),
    'sequence', (SELECT coalesce(jsonb_agg(p.priv ORDER BY p.priv COLLATE "C"), '[]'::jsonb)
                   FROM unnest(ARRAY['USAGE', 'SELECT', 'UPDATE']) AS p(priv) JOIN pg_class AS s ON s.oid = to_regclass('public.activity_log_id_seq')
                  WHERE has_sequence_privilege(r.oid, s.oid, p.priv)))
  ORDER BY r.rolname), '{}'::jsonb)
  FROM pg_roles AS r CROSS JOIN pg_class AS c
 WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'braunwork_function_owner')
   AND c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname = 'activity_log';

-- Anything granted to everyone (PUBLIC) on the table or its sequence: must be nothing.
SELECT 'a_public_grants', jsonb_build_object('count', count(*))
  FROM pg_class AS c, LATERAL aclexplode(c.relacl) AS a
 WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('activity_log', 'activity_log_id_seq') AND a.grantee = 0;

-- The activity_* functions in both schemas: owner, rights, who may call them.
SELECT 'a_functions', coalesce(jsonb_object_agg(n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')', jsonb_build_object(
  'owner', pg_get_userbyid(p.proowner)::text, 'security_definer', p.prosecdef, 'search_path_empty', p.proconfig = ARRAY['search_path=""']::text[],
  'anon', has_function_privilege('anon', p.oid, 'EXECUTE'), 'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'),
  'service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'), 'braunwork_function_owner', has_function_privilege('braunwork_function_owner', p.oid, 'EXECUTE'),
  'public', EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS x WHERE x.grantee = 0))), '{}'::jsonb)
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND p.proname LIKE 'activity\_%';

-- Every activity_* trigger anywhere in the database: table, name, state.
SELECT 'a_triggers', coalesce(jsonb_agg(x.t ORDER BY x.t COLLATE "C"), '[]'::jsonb) FROM (
  SELECT c.relname || ':' || t.tgname || ':' || t.tgenabled::text AS t
    FROM pg_trigger AS t JOIN pg_class AS c ON c.oid = t.tgrelid
   WHERE NOT t.tgisinternal AND t.tgname LIKE 'activity\_%') AS x;

-- Every trigger of the six tables that get one (the change adds exactly one each).
SELECT 'a_table_triggers', jsonb_object_agg(x.name, x.triggers ORDER BY x.name) FROM (
  SELECT t.name, (SELECT coalesce(jsonb_agg(g.tgname || ':' || g.tgenabled::text ORDER BY g.tgname COLLATE "C"), '[]'::jsonb)
                    FROM pg_trigger AS g WHERE g.tgrelid = to_regclass('public.' || t.name) AND NOT g.tgisinternal) AS triggers
    FROM (VALUES ('staff_profiles'), ('project_editors'), ('projects'), ('project_published'), ('customers'), ('customer_contacts')) AS t(name)) AS x;

-- The rules (CHECK constraints) of the new table, with "validated".
SELECT 'a_checks', coalesce(jsonb_agg(k.conname || ':' || k.convalidated::text ORDER BY k.conname COLLATE "C"), '[]'::jsonb)
  FROM pg_constraint AS k WHERE k.conrelid = to_regclass('public.activity_log') AND k.contype = 'c';

-- Not sent to Realtime subscribers.
SELECT 'a_realtime', coalesce(jsonb_agg(t.pubname ORDER BY t.pubname), '[]'::jsonb)
  FROM pg_publication_tables AS t WHERE t.schemaname = 'public' AND t.tablename = 'activity_log';

-- The built structure of the new table (columns, defaults, constraints,
-- indexes, policies, triggers), the text of the activity_* functions and
-- the definitions of the activity_* triggers, as hashes. Compared with the
-- rehearsal's values: the same file on the same PostgreSQL version gives
-- the same text.
SELECT 'a_structure', jsonb_build_object(
  'table', md5(coalesce((SELECT concat_ws('|', c.relname,
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || a.attidentity::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), ',' ORDER BY a.attnum)
       FROM pg_attribute AS a LEFT JOIN pg_attrdef AS d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT coalesce(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), ',' ORDER BY con.conname COLLATE "C"), '') FROM pg_constraint AS con WHERE con.conrelid = c.oid),
    (SELECT coalesce(string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C"), '') FROM pg_index AS i WHERE i.indrelid = c.oid),
    (SELECT coalesce(string_agg(p.polname, ',' ORDER BY p.polname COLLATE "C"), '') FROM pg_policy AS p WHERE p.polrelid = c.oid),
    (SELECT coalesce(string_agg(pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C"), '') FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal))
    FROM pg_class AS c WHERE c.oid = to_regclass('public.activity_log')), '')),
  'functions', md5(coalesce((SELECT string_agg(n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')|' || md5(p.prosrc), E'\n' ORDER BY n.nspname, p.proname COLLATE "C")
    FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'braunwork_private') AND p.proname LIKE 'activity\_%'), '')),
  'triggers', md5(coalesce((SELECT string_agg(pg_get_triggerdef(t.oid), E'\n' ORDER BY pg_get_triggerdef(t.oid) COLLATE "C")
    FROM pg_trigger AS t WHERE NOT t.tgisinternal AND t.tgname LIKE 'activity\_%'), '')));

-- The exact rights lists of what the change adds (the table, its
-- sequence, the functions), for EVERY role. Compared with the rehearsal's values.
SELECT 'a_acl', jsonb_build_object(
  'tables', (SELECT coalesce(jsonb_object_agg(c.relname, coalesce(c.relacl::text, '')), '{}'::jsonb) FROM pg_class AS c
              WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('activity_log', 'activity_log_id_seq')),
  'columns', (SELECT coalesce(jsonb_object_agg(a.attname, a.attacl::text), '{}'::jsonb) FROM pg_attribute AS a
               WHERE a.attrelid = to_regclass('public.activity_log') AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL),
  'functions', (SELECT coalesce(jsonb_object_agg(n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')', coalesce(p.proacl::text, '')), '{}'::jsonb)
                 FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'braunwork_private') AND p.proname LIKE 'activity\_%'));

-- Every OTHER table of the two schemas (all but public.activity_log):
-- columns, owner, grants, row-level security, policies, constraints,
-- indexes and triggers WITHOUT the activity_* triggers, as one fingerprint.
SELECT 'a_other_tables', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, c.relname,
  pg_get_userbyid(c.relowner), coalesce(c.relacl::text, ''), c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum)
     FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT coalesce(string_agg(concat_ws(':', p.polname, p.polcmd, p.polroles::text, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY p.polname COLLATE "C"), '')
     FROM pg_policy AS p WHERE p.polrelid = c.oid),
  (SELECT coalesce(string_agg(pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C"), '') FROM pg_trigger AS t
    WHERE t.tgrelid = c.oid AND NOT t.tgisinternal AND t.tgname NOT LIKE 'activity\_%'),
  (SELECT coalesce(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), ',' ORDER BY con.conname COLLATE "C"), '') FROM pg_constraint AS con WHERE con.conrelid = c.oid),
  (SELECT coalesce(string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C"), '') FROM pg_index AS i WHERE i.indrelid = c.oid)),
  E'\n' ORDER BY n.nspname, c.relname COLLATE "C"), '')))
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r'
   AND NOT (n.nspname = 'public' AND c.relname = 'activity_log');

-- Every OTHER function of the two schemas: owner, grants, settings, text.
SELECT 'a_other_functions', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, p.proname,
  oidvectortypes(p.proargtypes), pg_get_userbyid(p.proowner), coalesce(p.proacl::text, ''), p.prosecdef, coalesce(p.proconfig::text, ''), md5(p.prosrc)),
  E'\n' ORDER BY n.nspname, p.proname COLLATE "C", oidvectortypes(p.proargtypes)), '')))
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND p.proname NOT LIKE 'activity\_%';

-- Every OTHER sequence and view of the two schemas: owner and grants.
SELECT 'a_other_relations', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, c.relname, c.relkind::text,
  pg_get_userbyid(c.relowner), coalesce(c.relacl::text, '')), E'\n' ORDER BY n.nspname, c.relname COLLATE "C"), '')))
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('S', 'v', 'm')
   AND NOT (n.nspname = 'public' AND c.relname = 'activity_log_id_seq');

-- Roles and who is a member of which role (no passwords, no settings).
-- The change creates no role and grants no membership.
SELECT 'a_roles', jsonb_build_object(
  'roles', md5(coalesce((SELECT string_agg(concat_ws('|', r.rolname, r.rolsuper, r.rolinherit, r.rolcreaterole, r.rolcreatedb, r.rolcanlogin, r.rolreplication, r.rolbypassrls),
      E'\n' ORDER BY r.rolname COLLATE "C") FROM pg_roles AS r), '')),
  'memberships', md5(coalesce((SELECT string_agg(x.m, E'\n' ORDER BY x.m COLLATE "C") FROM (
      SELECT concat_ws('|', pg_get_userbyid(m.roleid), pg_get_userbyid(m.member), pg_get_userbyid(m.grantor), m.admin_option, m.inherit_option, m.set_option) AS m
        FROM pg_auth_members AS m) AS x), '')));

-- Every schema's owner and rights, the default rights for new objects, and
-- the publications (Realtime) with their tables. The change touches none.
SELECT 'a_schemas', jsonb_build_object(
  'schemas', md5(coalesce((SELECT string_agg(concat_ws('|', n.nspname, pg_get_userbyid(n.nspowner), coalesce(n.nspacl::text, '')), E'\n' ORDER BY n.nspname COLLATE "C")
      FROM pg_namespace AS n WHERE n.nspname NOT LIKE 'pg\_%' AND n.nspname <> 'information_schema'), '')),
  'default_rights', md5(coalesce((SELECT string_agg(x.d, E'\n' ORDER BY x.d COLLATE "C") FROM (
      SELECT concat_ws('|', pg_get_userbyid(d.defaclrole), CASE WHEN d.defaclnamespace = 0 THEN '' ELSE d.defaclnamespace::regnamespace::text END,
             d.defaclobjtype::text, d.defaclacl::text) AS d FROM pg_default_acl AS d) AS x), '')),
  'publications', md5(coalesce((SELECT string_agg(x.p, E'\n' ORDER BY x.p COLLATE "C") FROM (
      SELECT concat_ws('|', p.pubname, p.puballtables, p.pubinsert, p.pubupdate, p.pubdelete, p.pubtruncate) AS p FROM pg_publication AS p
      UNION ALL SELECT concat_ws('|', t.pubname, t.schemaname, t.tablename) FROM pg_publication_tables AS t) AS x), '')));

-- Every stored row of every OTHER table of the two schemas, per table, as
-- a count and a hash. Hashes only, never a value. People may be working
-- while this runs, so a difference after the COMMIT is evidence to look
-- at, not proof of a fault. (Not read inside the change's transaction.)
SELECT 'a_data', coalesce(jsonb_object_agg(x.name, jsonb_build_object('rows', x.n, 'md5', x.h) ORDER BY x.name), '{}'::jsonb) FROM (
  SELECT n.nspname || '.' || c.relname AS name,
         (xpath('/row/n/text()', y.xml))[1]::text::bigint AS n, (xpath('/row/h/text()', y.xml))[1]::text AS h
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace,
         LATERAL (SELECT query_to_xml(format('SELECT count(*) AS n, md5(coalesce(string_agg(md5(to_jsonb(t)::text), '''' ORDER BY md5(to_jsonb(t)::text)), '''')) AS h FROM %I.%I AS t',
           n.nspname, c.relname), false, true, '') AS xml) AS y
   WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r'
     AND NOT (n.nspname = 'public' AND c.relname = 'activity_log')) AS x;

ROLLBACK;
