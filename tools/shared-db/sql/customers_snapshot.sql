-- Shared database stage: read-only snapshot around the Customers change
-- (Migration 1, backend/sql/c1_customers.sql; written 2026-12-16). The
-- runner takes it before and after the change and compares the two
-- (customersReadiness and judgeCustomers in apply.mjs). Works with and
-- without the change. Output: "key|json" lines: object names, counts and
-- hashes only, never a stored value. READ ONLY; ROLLBACK.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '120s';
SET LOCAL lock_timeout = '2s';
-- Every name below is written in full, and the database's own wording of
-- constraints, indexes, policies and triggers names every table with its
-- schema: the hashes do not depend on the session's settings, so the
-- shared database and the rehearsal can be compared.
SET LOCAL search_path = pg_catalog;

-- The order of the changes: each earlier stage must be there.
SELECT 'c_order', jsonb_build_object(
  'migration_a', to_regprocedure('public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text)') IS NOT NULL,
  'w1', to_regclass('braunwork_private.website_documents') IS NOT NULL,
  'w2_documents', CASE WHEN to_regclass('braunwork_private.website_documents') IS NULL THEN 0
    ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM braunwork_private.website_documents', false, true, '')))[1]::text::int END,
  'projects', (SELECT count(*) FROM pg_class AS c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                AND c.relname IN ('projects', 'project_photos', 'project_editors') AND c.relrowsecurity AND c.relforcerowsecurity),
  'project_website', (SELECT count(*) FROM pg_class AS c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                AND c.relname IN ('project_website', 'project_published') AND c.relrowsecurity AND c.relforcerowsecurity));

-- What the change relies on.
SELECT 'c_prereqs', jsonb_build_object(
  'can_manage_inquiries', EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.staff_profiles') AND attname = 'can_manage_inquiries' AND NOT attisdropped),
  'inquiries_owned_by_me', (SELECT c.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user) FROM pg_class AS c WHERE c.oid = to_regclass('public.inquiries')),
  'staff_readable', has_table_privilege('authenticated', 'public.staff_profiles', 'SELECT'),
  'auth_uid_reads_claims', pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%',
  'can_act_as', pg_has_role(current_user, 'anon', 'SET') AND pg_has_role(current_user, 'authenticated', 'SET') AND pg_has_role(current_user, 'service_role', 'SET'));

-- The four customer tables: owner and row-level security.
SELECT 'c_tables', coalesce(jsonb_object_agg(c.relname, jsonb_build_object('owner', pg_get_userbyid(c.relowner)::text,
  'rls', c.relrowsecurity, 'forced', c.relforcerowsecurity) ORDER BY c.relname), '{}'::jsonb)
  FROM pg_class AS c
 WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity');

-- How many rows each holds (null: the table does not exist), and how many
-- inquiries have a customer (null: the column does not exist).
SELECT 'c_rows', jsonb_object_agg(t.name, CASE WHEN to_regclass('public.' || t.name) IS NULL THEN NULL
  ELSE (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', t.name), false, true, '')))[1]::text::bigint END ORDER BY t.name)
  || jsonb_build_object('linked_inquiries', CASE WHEN NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.inquiries'::regclass AND attname = 'customer_id' AND NOT attisdropped) THEN NULL
  ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public.inquiries WHERE customer_id IS NOT NULL', false, true, '')))[1]::text::bigint END)
  FROM (VALUES ('customers'), ('customer_contacts'), ('project_customer_links'), ('customer_activity')) AS t(name);

-- The one new column on inquiries: type, empty allowed, what it points to.
SELECT 'c_inquiry_column', jsonb_build_object('exists', a.attname IS NOT NULL, 'type', a.atttypid::regtype::text, 'not_null', a.attnotnull, 'has_default', a.atthasdef,
  'references', (SELECT string_agg(pg_get_constraintdef(con.oid), ',' ORDER BY con.conname COLLATE "C") FROM pg_constraint AS con
                  WHERE con.conrelid = 'public.inquiries'::regclass AND con.contype = 'f' AND a.attnum = ANY (con.conkey)))
  FROM (SELECT 1) AS one LEFT JOIN pg_attribute AS a ON a.attrelid = 'public.inquiries'::regclass AND a.attname = 'customer_id' AND NOT a.attisdropped;

-- Who may read, fill in or change that column ({} while it does not exist).
SELECT 'c_inquiry_column_rights', coalesce(jsonb_object_agg(r.rolname, jsonb_build_object(
  'select', has_column_privilege(r.oid, a.attrelid, a.attnum, 'SELECT'), 'insert', has_column_privilege(r.oid, a.attrelid, a.attnum, 'INSERT'),
  'update', has_column_privilege(r.oid, a.attrelid, a.attnum, 'UPDATE'), 'references', has_column_privilege(r.oid, a.attrelid, a.attnum, 'REFERENCES'))
  ORDER BY r.rolname), '{}'::jsonb)
  FROM pg_attribute AS a CROSS JOIN pg_roles AS r
 WHERE a.attrelid = 'public.inquiries'::regclass AND a.attname = 'customer_id' AND NOT a.attisdropped
   AND r.rolname IN ('anon', 'authenticated', 'service_role', 'braunwork_function_owner');

-- Every trigger on inquiries (the change adds exactly two).
SELECT 'c_inquiry_triggers', coalesce(jsonb_agg(t.tgname || ':' || t.tgenabled::text ORDER BY t.tgname COLLATE "C"), '[]'::jsonb)
  FROM pg_trigger AS t WHERE t.tgrelid = 'public.inquiries'::regclass AND NOT t.tgisinternal;

-- The policies of the four tables: which action, for which roles.
SELECT 'c_policies', coalesce(jsonb_agg(jsonb_build_object('table', c.relname, 'name', p.polname, 'cmd', p.polcmd::text, 'permissive', p.polpermissive,
  'roles', (SELECT coalesce(jsonb_agg(r.rolname ORDER BY r.rolname COLLATE "C"), '["PUBLIC"]'::jsonb) FROM pg_roles AS r WHERE r.oid = ANY (p.polroles)))
  ORDER BY c.relname COLLATE "C", p.polname COLLATE "C"), '[]'::jsonb)
  FROM pg_policy AS p JOIN pg_class AS c ON c.oid = p.polrelid
 WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity');

-- What each API role may do with the four tables: whole-table rights, and
-- the columns it may read, fill in or change.
SELECT 'c_grants', coalesce(jsonb_object_agg(x.k, x.v ORDER BY x.k), '{}'::jsonb) FROM (
  SELECT r.rolname || ' on ' || c.relname AS k, jsonb_build_object(
    'table', (SELECT coalesce(jsonb_agg(p.priv ORDER BY p.priv COLLATE "C"), '[]'::jsonb)
                FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
               WHERE has_table_privilege(r.oid, c.oid, p.priv)),
    'select_columns', (SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attname COLLATE "C"), '[]'::jsonb) FROM pg_attribute AS a
                        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege(r.oid, c.oid, a.attnum, 'SELECT')),
    'insert_columns', (SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attname COLLATE "C"), '[]'::jsonb) FROM pg_attribute AS a
                        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege(r.oid, c.oid, a.attnum, 'INSERT')),
    'update_columns', (SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attname COLLATE "C"), '[]'::jsonb) FROM pg_attribute AS a
                        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege(r.oid, c.oid, a.attnum, 'UPDATE'))) AS v
    FROM pg_roles AS r CROSS JOIN pg_class AS c
   WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'braunwork_function_owner')
     AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity')) AS x;

-- Anything granted to everyone (PUBLIC) on them: must be nothing.
SELECT 'c_public_grants', jsonb_build_object('count', count(*))
  FROM pg_class AS c, LATERAL aclexplode(c.relacl) AS a
 WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity') AND a.grantee = 0;

-- The customers_* functions in both schemas: owner, rights, who may call them.
SELECT 'c_functions', coalesce(jsonb_object_agg(n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')', jsonb_build_object(
  'owner', pg_get_userbyid(p.proowner)::text, 'security_definer', p.prosecdef, 'search_path_empty', p.proconfig = ARRAY['search_path=""']::text[],
  'anon', has_function_privilege('anon', p.oid, 'EXECUTE'), 'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'),
  'service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'), 'braunwork_function_owner', has_function_privilege('braunwork_function_owner', p.oid, 'EXECUTE'),
  'public', EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS x WHERE x.grantee = 0))), '{}'::jsonb)
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND p.proname LIKE 'customers\_%';

-- The triggers of the change: on the four tables, and the two on inquiries.
SELECT 'c_triggers', coalesce(jsonb_agg(x.t ORDER BY x.t COLLATE "C"), '[]'::jsonb) FROM (
  SELECT c.relname || ':' || t.tgname || ':' || t.tgenabled::text AS t
    FROM pg_trigger AS t JOIN pg_class AS c ON c.oid = t.tgrelid
   WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace
     AND (c.relname IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity')
          OR (c.relname = 'inquiries' AND t.tgname LIKE 'inquiries\_customer\_%'))) AS x;

-- Not sent to Realtime subscribers.
SELECT 'c_realtime', coalesce(jsonb_agg(t.pubname || ':' || t.tablename ORDER BY t.pubname, t.tablename), '[]'::jsonb)
  FROM pg_publication_tables AS t WHERE t.schemaname = 'public' AND t.tablename IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity');

-- The built structure of the four tables (columns, defaults, constraints,
-- indexes, policy texts, triggers) and the text of the nine functions, as
-- hashes. Compared with the rehearsal's values: the same file on the same
-- PostgreSQL version gives the same text.
SELECT 'c_structure', jsonb_build_object(
  'tables', md5(coalesce((SELECT string_agg(concat_ws('|', c.relname,
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || a.attgenerated::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), ',' ORDER BY a.attnum)
       FROM pg_attribute AS a LEFT JOIN pg_attrdef AS d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT coalesce(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), ',' ORDER BY con.conname COLLATE "C"), '') FROM pg_constraint AS con WHERE con.conrelid = c.oid),
    (SELECT coalesce(string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C"), '') FROM pg_index AS i WHERE i.indrelid = c.oid),
    (SELECT coalesce(string_agg(concat_ws(':', p.polname, p.polcmd, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY p.polname COLLATE "C"), '')
       FROM pg_policy AS p WHERE p.polrelid = c.oid),
    (SELECT coalesce(string_agg(pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C"), '') FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal)),
    E'\n' ORDER BY c.relname COLLATE "C")
    FROM pg_class AS c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
     AND c.relname IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity')), '')),
  'functions', md5(coalesce((SELECT string_agg(n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')|' || md5(p.prosrc), E'\n' ORDER BY n.nspname, p.proname COLLATE "C")
    FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'braunwork_private') AND p.proname LIKE 'customers\_%'), '')),
  'inquiry_additions', md5(coalesce((SELECT string_agg(x, E'\n' ORDER BY x COLLATE "C") FROM (
    SELECT 'trigger:' || pg_get_triggerdef(t.oid) AS x FROM pg_trigger AS t WHERE t.tgrelid = 'public.inquiries'::regclass AND t.tgname LIKE 'inquiries\_customer\_%'
    UNION ALL SELECT 'index:' || pg_get_indexdef(i.indexrelid) FROM pg_index AS i JOIN pg_class AS ic ON ic.oid = i.indexrelid
     WHERE i.indrelid = 'public.inquiries'::regclass AND ic.relname = 'inquiries_customer_id_idx'
    UNION ALL SELECT 'constraint:' || con.conname || ':' || pg_get_constraintdef(con.oid) FROM pg_constraint AS con
     WHERE con.conrelid = 'public.inquiries'::regclass AND con.conname = 'inquiries_customer_id_fkey') AS y), '')));

-- No customer column anywhere else (projects and staff_profiles above all).
SELECT 'c_elsewhere', coalesce(jsonb_agg(c.relname || '.' || a.attname ORDER BY c.relname COLLATE "C", a.attname COLLATE "C"), '[]'::jsonb)
  FROM pg_attribute AS a JOIN pg_class AS c ON c.oid = a.attrelid
 WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped AND a.attname LIKE '%customer%'
   AND c.relname NOT IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity')
   AND NOT (c.relname = 'inquiries' AND a.attname = 'customer_id');

-- inquiries ALONE, without what the change adds to it (the column
-- customer_id, its foreign key, its index and the two triggers): columns,
-- owner, grants, row-level security, policies, constraints, indexes and
-- triggers, as one fingerprint. It must not change.
SELECT 'c_inquiries', jsonb_build_object('md5', md5(concat_ws('|', pg_get_userbyid(c.relowner), coalesce(c.relacl::text, ''), c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum)
     FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attname <> 'customer_id'),
  (SELECT coalesce(string_agg(concat_ws(':', p.polname, p.polcmd, p.polroles::text, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY p.polname COLLATE "C"), '')
     FROM pg_policy AS p WHERE p.polrelid = c.oid),
  (SELECT coalesce(string_agg(t.tgname || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C"), '') FROM pg_trigger AS t
    WHERE t.tgrelid = c.oid AND NOT t.tgisinternal AND t.tgname NOT LIKE 'inquiries\_customer\_%'),
  (SELECT coalesce(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), ',' ORDER BY con.conname COLLATE "C"), '') FROM pg_constraint AS con
    WHERE con.conrelid = c.oid AND con.conname <> 'inquiries_customer_id_fkey'),
  (SELECT coalesce(string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C"), '') FROM pg_index AS i JOIN pg_class AS ic ON ic.oid = i.indexrelid
    WHERE i.indrelid = c.oid AND ic.relname <> 'inquiries_customer_id_idx'))))
  FROM pg_class AS c WHERE c.oid = 'public.inquiries'::regclass;

-- Every OTHER table of the two schemas (all but the four customer tables
-- and inquiries): columns, owner, grants, row-level security, policies,
-- constraints, indexes and triggers, as one fingerprint.
SELECT 'c_other_tables', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, c.relname,
  pg_get_userbyid(c.relowner), coalesce(c.relacl::text, ''), c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum)
     FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT coalesce(string_agg(concat_ws(':', p.polname, p.polcmd, p.polroles::text, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY p.polname COLLATE "C"), '')
     FROM pg_policy AS p WHERE p.polrelid = c.oid),
  (SELECT coalesce(string_agg(t.tgname || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C"), '') FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal),
  (SELECT coalesce(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), ',' ORDER BY con.conname COLLATE "C"), '') FROM pg_constraint AS con WHERE con.conrelid = c.oid),
  (SELECT coalesce(string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C"), '') FROM pg_index AS i WHERE i.indrelid = c.oid)),
  E'\n' ORDER BY n.nspname, c.relname COLLATE "C"), '')))
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r'
   AND NOT (n.nspname = 'public' AND c.relname IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity', 'inquiries'));

-- Every OTHER function of the two schemas: owner, grants, settings, text.
SELECT 'c_other_functions', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, p.proname,
  oidvectortypes(p.proargtypes), pg_get_userbyid(p.proowner), coalesce(p.proacl::text, ''), p.prosecdef, coalesce(p.proconfig::text, ''), md5(p.prosrc)),
  E'\n' ORDER BY n.nspname, p.proname COLLATE "C", oidvectortypes(p.proargtypes)), '')))
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND p.proname NOT LIKE 'customers\_%';

-- The exact rights lists of what the change adds (the four tables, their
-- columns and inquiries.customer_id, the nine functions), for EVERY role,
-- not only the four API roles above. Compared with the rehearsal's values.
SELECT 'c_acl', jsonb_build_object(
  'tables', (SELECT coalesce(jsonb_object_agg(c.relname, coalesce(c.relacl::text, '')), '{}'::jsonb) FROM pg_class AS c
              WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity')),
  'columns', (SELECT coalesce(jsonb_object_agg(c.relname || '.' || a.attname, a.attacl::text), '{}'::jsonb) FROM pg_attribute AS a JOIN pg_class AS c ON c.oid = a.attrelid
               WHERE c.relnamespace = 'public'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL
                 AND (c.relname IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity') OR (c.relname = 'inquiries' AND a.attname = 'customer_id'))),
  'functions', (SELECT coalesce(jsonb_object_agg(n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')', coalesce(p.proacl::text, '')), '{}'::jsonb)
                 FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'braunwork_private') AND p.proname LIKE 'customers\_%'));

-- Roles and who is a member of which role (no passwords, no settings).
-- The change creates no role and grants no membership.
SELECT 'c_roles', jsonb_build_object(
  'roles', md5(coalesce((SELECT string_agg(concat_ws('|', r.rolname, r.rolsuper, r.rolinherit, r.rolcreaterole, r.rolcreatedb, r.rolcanlogin, r.rolreplication, r.rolbypassrls),
      E'\n' ORDER BY r.rolname COLLATE "C") FROM pg_roles AS r), '')),
  'memberships', md5(coalesce((SELECT string_agg(x.m, E'\n' ORDER BY x.m COLLATE "C") FROM (
      SELECT concat_ws('|', pg_get_userbyid(m.roleid), pg_get_userbyid(m.member), pg_get_userbyid(m.grantor), m.admin_option, m.inherit_option, m.set_option) AS m
        FROM pg_auth_members AS m) AS x), '')));

-- Every schema's owner and rights, the default rights for new objects, and
-- the publications (Realtime) with their tables. The change touches none.
SELECT 'c_schemas', jsonb_build_object(
  'schemas', md5(coalesce((SELECT string_agg(concat_ws('|', n.nspname, pg_get_userbyid(n.nspowner), coalesce(n.nspacl::text, '')), E'\n' ORDER BY n.nspname COLLATE "C")
      FROM pg_namespace AS n WHERE n.nspname NOT LIKE 'pg\_%' AND n.nspname <> 'information_schema'), '')),
  'default_rights', md5(coalesce((SELECT string_agg(x.d, E'\n' ORDER BY x.d COLLATE "C") FROM (
      SELECT concat_ws('|', pg_get_userbyid(d.defaclrole), CASE WHEN d.defaclnamespace = 0 THEN '' ELSE d.defaclnamespace::regnamespace::text END,
             d.defaclobjtype::text, d.defaclacl::text) AS d FROM pg_default_acl AS d) AS x), '')),
  'publications', md5(coalesce((SELECT string_agg(x.p, E'\n' ORDER BY x.p COLLATE "C") FROM (
      SELECT concat_ws('|', p.pubname, p.puballtables, p.pubinsert, p.pubupdate, p.pubdelete, p.pubtruncate) AS p FROM pg_publication AS p
      UNION ALL SELECT concat_ws('|', t.pubname, t.schemaname, t.tablename) FROM pg_publication_tables AS t) AS x), '')));

-- inquiries' stored rows without the new column, as a count and a hash
-- (never a value). The change adds an empty column and must not touch them.
SELECT 'c_inquiry_rows', jsonb_build_object('rows', count(*), 'md5', md5(coalesce(string_agg(x.h, '' ORDER BY x.h COLLATE "C"), '')))
  FROM (SELECT md5((to_jsonb(t) - 'customer_id')::text) AS h FROM public.inquiries AS t) AS x;

-- Every stored row of every OTHER table of the two schemas, per table, as
-- a count and a hash (inquiries without the new column). Hashes only,
-- never a value. People may be working while this runs, so a difference
-- after the COMMIT is evidence to look at, not proof of a fault.
SELECT 'c_data', coalesce(jsonb_object_agg(x.name, jsonb_build_object('rows', x.n, 'md5', x.h) ORDER BY x.name), '{}'::jsonb) FROM (
  SELECT n.nspname || '.' || c.relname AS name,
         (xpath('/row/n/text()', y.xml))[1]::text::bigint AS n, (xpath('/row/h/text()', y.xml))[1]::text AS h
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace,
         LATERAL (SELECT query_to_xml(format('SELECT count(*) AS n, md5(coalesce(string_agg(md5((to_jsonb(t) - ''customer_id'')::text), '''' ORDER BY md5((to_jsonb(t) - ''customer_id'')::text)), '''')) AS h FROM %I.%I AS t',
           n.nspname, c.relname), false, true, '') AS xml) AS y
   WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r'
     AND NOT (n.nspname = 'public' AND c.relname IN ('customers', 'customer_contacts', 'project_customer_links', 'customer_activity'))) AS x;

ROLLBACK;
