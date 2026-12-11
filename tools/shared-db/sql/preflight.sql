-- Shared database stage, phase P0: read-only preflight (written 2026-12-11).
-- Run by tools/shared-db/apply.mjs with psql -q -A -t -F '|'. Every line of
-- output is "key|json". Prints no names, e-mail addresses or message text:
-- only counts, timestamps, hashes, settings and role/object names.
-- READ ONLY transaction: any write attempt fails; ends in ROLLBACK.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

SELECT 'identity', jsonb_build_object(
  'current_user', current_user, 'session_user', session_user, 'database', current_database(),
  'server_version', current_setting('server_version'), 'server_version_num', current_setting('server_version_num')::int,
  'in_recovery', pg_is_in_recovery(), 'read_only_tx', current_setting('transaction_read_only'), 'now', now());

SELECT 'postgres_role', jsonb_build_object('super', rolsuper, 'createrole', rolcreaterole, 'bypassrls', rolbypassrls,
  'replication', rolreplication, 'createdb', rolcreatedb, 'inherit', rolinherit)
  FROM pg_roles WHERE rolname = 'postgres';

SELECT 'settings', jsonb_object_agg(name, setting ORDER BY name) FROM pg_settings
 WHERE name IN ('createrole_self_grant', 'archive_mode', 'wal_level', 'default_transaction_isolation', 'max_connections',
                'idle_in_transaction_session_timeout', 'statement_timeout', 'lock_timeout', 'TimeZone', 'server_encoding');

SELECT 'project_roles', jsonb_agg(jsonb_build_object('role', rolname, 'super', rolsuper, 'login', rolcanlogin,
  'inherit', rolinherit, 'bypassrls', rolbypassrls, 'createrole', rolcreaterole) ORDER BY rolname)
  FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator', 'supabase_admin',
    'braunwork_function_owner', 'braunwork_assignee_sync');

SELECT 'extensions', jsonb_agg(extname || ' ' || extversion ORDER BY extname) FROM pg_extension;

SELECT 'event_triggers', coalesce(jsonb_agg(jsonb_build_object('name', evtname, 'event', evtevent, 'enabled', evtenabled,
  'function', evtfoid::regproc::text) ORDER BY evtname), '[]'::jsonb) FROM pg_event_trigger;

SELECT 'publications', coalesce(jsonb_agg(jsonb_build_object('name', p.pubname, 'all_tables', p.puballtables,
  'project_tables', (SELECT jsonb_agg(t.schemaname || '.' || t.tablename ORDER BY 1) FROM pg_publication_tables AS t
                      WHERE t.pubname = p.pubname AND t.schemaname IN ('public', 'braunwork_private'))) ORDER BY p.pubname), '[]'::jsonb)
  FROM pg_publication AS p;

-- The existing public inquiry function (Migration A's preflight requires
-- exactly the reviewed one) and the function the last-admin fix replaces.
SELECT 'submit_public_inquiry', jsonb_build_object(
  'body_md5', md5(replace(p.prosrc, chr(13), '')), 'owner', pg_get_userbyid(p.proowner), 'secdef', p.prosecdef,
  'config', p.proconfig, 'acl', p.proacl::text)
  FROM pg_proc AS p WHERE p.oid = to_regprocedure('public.submit_public_inquiry(text, text, text, text, text, text)');

SELECT 'admin_update_staff_profile', jsonb_build_object(
  'body_sha256', encode(sha256(convert_to(replace(p.prosrc, E'\r', ''), 'UTF8')), 'hex'),
  'owner', pg_get_userbyid(p.proowner), 'secdef', p.prosecdef, 'config', p.proconfig, 'acl', p.proacl::text)
  FROM pg_proc AS p WHERE p.oid = to_regprocedure('public.admin_update_staff_profile(uuid, text, text, boolean, boolean)');

-- Exposure: anon and authenticated must have no access to the private schema.
SELECT 'private_schema_access', jsonb_build_object(
  'anon_usage', has_schema_privilege('anon', 'braunwork_private', 'USAGE'),
  'authenticated_usage', has_schema_privilege('authenticated', 'braunwork_private', 'USAGE'),
  'service_role_usage', has_schema_privilege('service_role', 'braunwork_private', 'USAGE'));

-- EX-2 evidence: the schemas the API (PostgREST) is configured to expose,
-- where the platform keeps that as a role or database setting. Only these
-- two setting names are read (other settings can hold secrets). An empty
-- list means the platform keeps it elsewhere: the dashboard then decides.
SELECT 'api_settings', coalesce(jsonb_agg(jsonb_build_object('role', coalesce(r.rolname::text, '(all roles)'),
  'database', coalesce(d.datname::text, '(all databases)'), 'setting', c.cfg) ORDER BY r.rolname, c.cfg), '[]'::jsonb)
  FROM pg_db_role_setting AS s
  LEFT JOIN pg_roles AS r ON r.oid = s.setrole
  LEFT JOIN pg_database AS d ON d.oid = s.setdatabase
  CROSS JOIN LATERAL unnest(s.setconfig) AS c(cfg)
 WHERE c.cfg LIKE 'pgrst.db\_schemas=%' OR c.cfg LIKE 'pgrst.db\_extra\_search\_path=%';

-- Migration history kept by the Supabase CLI, if any (shared-database SQL
-- is applied by hand, so the table is expected to be missing or empty).
SELECT 'migration_history', jsonb_build_object(
  'table', to_regclass('supabase_migrations.schema_migrations')::text,
  'rows', CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN NULL
               ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM supabase_migrations.schema_migrations', false, true, '')))[1]::text::bigint END);

SELECT 'stats', jsonb_build_object(
  'stats_reset', (SELECT stats_reset FROM pg_stat_database WHERE datname = current_database()),
  'inquiries', (SELECT jsonb_build_object('ins', n_tup_ins, 'upd', n_tup_upd, 'del', n_tup_del,
                  'last_analyze', greatest(last_analyze, last_autoanalyze))
                  FROM pg_stat_user_tables WHERE relid = 'public.inquiries'::regclass),
  'staff_profiles', (SELECT jsonb_build_object('ins', n_tup_ins, 'upd', n_tup_upd, 'del', n_tup_del)
                  FROM pg_stat_user_tables WHERE relid = 'public.staff_profiles'::regclass));

ROLLBACK;
