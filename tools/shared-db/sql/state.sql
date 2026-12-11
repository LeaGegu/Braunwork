-- Shared database stage: read-only state snapshot (written 2026-12-11), run
-- by tools/shared-db/apply.mjs before the first change and after every
-- phase. Output: "key|json" lines. No names, e-mail addresses or message
-- text: counts, timestamps, hashes and object names only. The runner's own
-- sessions (application_name braunwork-shared-runner) are left out of the
-- activity and lock counts. READ ONLY transaction; ends in ROLLBACK.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

SELECT 'now', jsonb_build_object('now', now());

-- Which of the three changes are present.
SELECT 'migration_a', jsonb_build_object(
  'tables', (SELECT count(*) FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
              WHERE n.nspname = 'braunwork_private' AND c.relname IN ('public_inquiry_submissions', 'inquiry_confirmation_emails')),
  'functions', (SELECT count(*) FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('submit_public_inquiry_idempotent', 'claim_inquiry_confirmations',
                'complete_inquiry_confirmation', 'purge_public_inquiry_submissions', 'get_inquiry_confirmation_status')),
  'owner_may_insert_id', has_column_privilege('braunwork_function_owner', 'public.inquiries', 'id', 'INSERT'));

SELECT 'fix', jsonb_build_object(
  'body_sha256', (SELECT encode(sha256(convert_to(replace(p.prosrc, E'\r', ''), 'UTF8')), 'hex') FROM pg_proc AS p
                   WHERE p.oid = to_regprocedure('public.admin_update_staff_profile(uuid, text, text, boolean, boolean)')),
  'acl', (SELECT p.proacl::text FROM pg_proc AS p
           WHERE p.oid = to_regprocedure('public.admin_update_staff_profile(uuid, text, text, boolean, boolean)')));

SELECT 'w1', jsonb_build_object(
  'roles', (SELECT count(*) FROM pg_roles WHERE rolname LIKE 'braunwork\_website\_%'),
  'memberships', (SELECT count(*) FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member
                   WHERE r.rolname LIKE 'braunwork\_website\_%' OR m.rolname LIKE 'braunwork\_website\_%'),
  'tables', (SELECT count(*) FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
              WHERE n.nspname = 'braunwork_private' AND c.relname LIKE 'website\_%' AND c.relkind IN ('r', 'p')),
  'functions', (SELECT count(*) FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
              WHERE (n.nspname = 'public' AND (p.proname LIKE 'website\_%' OR p.proname = 'admin_set_staff_website_access'))
                 OR (n.nspname = 'braunwork_private' AND (p.proname LIKE 'website\_%' OR p.proname LIKE 'staff\_website\_%'))),
  'staff_columns', (SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text COLLATE "C") FROM pg_attribute AS a
              WHERE a.attrelid = 'public.staff_profiles'::regclass AND a.attnum > 0 AND NOT a.attisdropped),
  'staff_triggers', (SELECT string_agg(t.tgname::text, ',' ORDER BY t.tgname::text COLLATE "C") FROM pg_trigger AS t
              WHERE t.tgrelid = 'public.staff_profiles'::regclass AND NOT t.tgisinternal));

-- Is anyone using the database? Aggregates only.
SELECT 'usage_inquiries', jsonb_build_object('total', count(*), 'last_created', max(created_at), 'last_updated', max(updated_at),
  'created_24h', count(*) FILTER (WHERE created_at > now() - interval '24 hours'),
  'created_7d', count(*) FILTER (WHERE created_at > now() - interval '7 days'),
  'created_30d', count(*) FILTER (WHERE created_at > now() - interval '30 days'),
  'self_test_rows', count(*) FILTER (WHERE email LIKE '%@example.test'))
  FROM public.inquiries;

SELECT 'usage_messages', jsonb_build_object('total', count(*), 'last_created', max(created_at),
  'created_7d', count(*) FILTER (WHERE created_at > now() - interval '7 days'))
  FROM public.inquiry_messages;

SELECT 'usage_auth', jsonb_build_object('users', count(*), 'last_sign_in', max(last_sign_in_at),
  'signed_in_24h', count(*) FILTER (WHERE last_sign_in_at > now() - interval '24 hours'),
  'signed_in_7d', count(*) FILTER (WHERE last_sign_in_at > now() - interval '7 days'))
  FROM auth.users;

SELECT 'usage_sessions', jsonb_build_object('sessions', count(*), 'last_updated', max(updated_at),
  'updated_24h', count(*) FILTER (WHERE updated_at > now() - interval '24 hours'))
  FROM auth.sessions;

-- Sign-in activity log (token refreshes show a browser session in use).
SELECT 'usage_auth_log', jsonb_build_object('last', max(created_at),
  'last_1h', count(*) FILTER (WHERE created_at > now() - interval '1 hour'),
  'last_24h', count(*) FILTER (WHERE created_at > now() - interval '24 hours'),
  'last_7d', count(*) FILTER (WHERE created_at > now() - interval '7 days'))
  FROM auth.audit_log_entries;

SELECT 'staff', jsonb_build_object(
  'active_admins', count(*) FILTER (WHERE role = 'admin' AND is_active),
  'active_staff', count(*) FILTER (WHERE role = 'staff' AND is_active),
  'inactive', count(*) FILTER (WHERE NOT is_active))
  FROM public.staff_profiles;

-- Other sessions, open transactions and locks (this runner excluded).
SELECT 'activity', coalesce(jsonb_agg(x ORDER BY x.usename, x.application_name, x.state), '[]'::jsonb) FROM (
  SELECT coalesce(usename::text, '') AS usename, coalesce(application_name, '') AS application_name,
         coalesce(backend_type, '') AS backend_type, coalesce(state, '') AS state, count(*) AS n,
         max(now() - xact_start) AS oldest_transaction
    FROM pg_stat_activity
   WHERE pid <> pg_backend_pid() AND coalesce(application_name, '') <> 'braunwork-shared-runner'
   GROUP BY 1, 2, 3, 4) AS x;

SELECT 'locks', jsonb_build_object(
  'waiting', (SELECT count(*) FROM pg_locks WHERE NOT granted),
  'on_project_tables', (SELECT coalesce(jsonb_agg(jsonb_build_object('relation', l.relation::regclass::text, 'mode', l.mode, 'granted', l.granted)), '[]'::jsonb)
     FROM pg_locks AS l LEFT JOIN pg_stat_activity AS a ON a.pid = l.pid
    WHERE l.pid <> pg_backend_pid() AND coalesce(a.application_name, '') <> 'braunwork-shared-runner'
      AND l.relation IN ('public.inquiries'::regclass, 'public.staff_profiles'::regclass, 'public.inquiry_messages'::regclass)),
  'prepared_transactions', (SELECT count(*) FROM pg_prepared_xacts),
  'transactions_over_60s', (SELECT count(*) FROM pg_stat_activity
     WHERE pid <> pg_backend_pid() AND coalesce(application_name, '') <> 'braunwork-shared-runner'
       AND xact_start < now() - interval '60 seconds'));

-- Data fingerprint: row counts of every table in public and
-- braunwork_private, and a hash of the original staff_profiles columns (F1).
SELECT 'row_counts', jsonb_object_agg(t.name, t.n ORDER BY t.name) FROM (
  SELECT table_schema || '.' || table_name AS name,
         (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text::bigint AS n
    FROM information_schema.tables
   WHERE table_schema IN ('public', 'braunwork_private') AND table_type = 'BASE TABLE') AS t;

SELECT 'staff_f1', jsonb_build_object('rows', count(*), 'sha256', encode(sha256(convert_to(coalesce(string_agg(
  concat_ws('|', id, full_name, role, can_manage_inquiries, is_active, created_at), E'\n' ORDER BY id), ''), 'UTF8')), 'hex'))
  FROM public.staff_profiles;

ROLLBACK;
