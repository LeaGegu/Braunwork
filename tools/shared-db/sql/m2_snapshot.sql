-- Shared database stage: read-only snapshot around the inquiry email
-- change (M2, backend/sql/m2_inquiry_email.sql; written 2026-12-17). The
-- runner takes it before and after the change and compares the two
-- (m2Readiness and judgeM2 in apply.mjs); the check inside the transaction
-- (sql/m2_gate.sql) uses the same statements. Works with and without the
-- change. Output: "key|json" lines: object names, counts and hashes only,
-- never a stored value. READ ONLY; ROLLBACK.
--
-- M2 adds five tables and thirteen functions, and CHANGES three existing
-- tables (new optional columns, new rules and unique keys, one column made
-- optional, one rule replaced under the same name). So:
--   - the new objects are read on their own and must be exactly as designed;
--   - the three changed tables are read on their own (m_altered: columns,
--     rules, indexes, and one fingerprint of everything that must stay:
--     owner, rights, row-level security, policies, triggers); after the
--     change each must be "the state before + exactly the designed changes";
--   - the fingerprints of "everything else" leave out exactly those eight
--     tables and the thirteen functions, and nothing more;
--   - stored rows of the three changed tables are hashed WITHOUT the new
--     columns (empty for every existing row), so an unchanged row has the
--     same hash before and after.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '120s';
SET LOCAL lock_timeout = '2s';
-- Every name below is written in full: the hashes do not depend on the
-- session's settings, so the shared database and the rehearsal compare.
SET LOCAL search_path = pg_catalog;

-- The order of the changes: each earlier stage must be there.
SELECT 'm_order', jsonb_build_object(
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
  'inquiry_customer_column', EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.inquiries'::regclass AND attname = 'customer_id' AND NOT attisdropped),
  'activity', to_regclass('public.activity_log') IS NOT NULL,
  'activity_triggers', (SELECT count(*) FROM pg_trigger AS t WHERE NOT t.tgisinternal AND t.tgname LIKE 'activity\_%'));

-- What the change's own preflight requires (it refuses otherwise): this
-- session owns the three tables it changes, may bypass row-level security,
-- the three roles and the two Migration A functions exist; and what the
-- checks after it need (an active administrator, acting as the API roles,
-- auth.uid() reading the request's claims).
SELECT 'm_prereqs', jsonb_build_object(
  'owns_the_three', (SELECT count(*) FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
                      WHERE c.relkind = 'r' AND n.nspname || '.' || c.relname IN ('public.inquiry_messages', 'public.inquiry_attachments',
                            'braunwork_private.inquiry_confirmation_emails')
                        AND c.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) = 3,
  'bypassrls', (SELECT r.rolbypassrls FROM pg_roles AS r WHERE r.rolname = current_user),
  'roles', (SELECT count(*) FROM pg_roles WHERE rolname IN ('braunwork_function_owner', 'service_role', 'authenticated')) = 3,
  'migration_a_functions', to_regprocedure('public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text)') IS NOT NULL
                           AND to_regprocedure('public.claim_inquiry_confirmations(integer, integer, text)') IS NOT NULL,
  'gmail_tables', to_regclass('public.gmail_reply_attempts') IS NOT NULL AND to_regclass('public.inquiries') IS NOT NULL,
  'staff_readable', has_table_privilege('authenticated', 'public.staff_profiles', 'SELECT'),
  'active_admin', EXISTS (SELECT 1 FROM public.staff_profiles AS s WHERE s.role = 'admin' AND s.is_active),
  'auth_uid_reads_claims', pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%',
  'can_act_as', pg_has_role(current_user, 'anon', 'SET') AND pg_has_role(current_user, 'authenticated', 'SET') AND pg_has_role(current_user, 'service_role', 'SET'));

-- The five new tables: owner and row-level security ({} while they do not exist).
SELECT 'm_tables', coalesce(jsonb_object_agg(n.nspname || '.' || c.relname, jsonb_build_object('owner', pg_get_userbyid(c.relowner)::text,
  'rls', c.relrowsecurity, 'forced', c.relforcerowsecurity) ORDER BY n.nspname || '.' || c.relname), '{}'::jsonb)
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE c.relkind = 'r' AND n.nspname || '.' || c.relname IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts',
       'public.inbound_emails', 'public.email_delivery_events', 'braunwork_private.inquiry_notices');

-- How many rows each holds (null: the table does not exist).
SELECT 'm_rows', jsonb_object_agg(t.name, CASE WHEN to_regclass(t.name) IS NULL THEN NULL
  ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM ' || t.name, false, true, '')))[1]::text::bigint END ORDER BY t.name)
  FROM (VALUES ('braunwork_private.inquiry_reply_codes'), ('public.email_reply_attempts'), ('public.inbound_emails'),
               ('public.email_delivery_events'), ('braunwork_private.inquiry_notices')) AS t(name);

-- Their policies: table, name, command, roles (designed: two read policies).
SELECT 'm_policies', coalesce(jsonb_agg(x.p ORDER BY x.p COLLATE "C"), '[]'::jsonb) FROM (
  SELECT n.nspname || '.' || c.relname || ':' || p.polname || ':' || p.polcmd::text || ':'
         || (SELECT string_agg(CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END, ',' ORDER BY 1) FROM unnest(p.polroles) AS r) AS p
    FROM pg_policy AS p JOIN pg_class AS c ON c.oid = p.polrelid JOIN pg_namespace AS n ON n.oid = c.relnamespace
   WHERE n.nspname || '.' || c.relname IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts',
         'public.inbound_emails', 'public.email_delivery_events', 'braunwork_private.inquiry_notices')) AS x;

-- What each API role may do with each new table ({} while they do not exist).
SELECT 'm_grants', coalesce(jsonb_object_agg(r.rolname || ' on ' || n.nspname || '.' || c.relname, jsonb_build_object(
    'table', (SELECT coalesce(jsonb_agg(p.priv ORDER BY p.priv COLLATE "C"), '[]'::jsonb)
                FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
               WHERE has_table_privilege(r.oid, c.oid, p.priv)),
    'columns', (SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attname COLLATE "C"), '[]'::jsonb) FROM pg_attribute AS a
                 WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                   AND (has_column_privilege(r.oid, c.oid, a.attnum, 'SELECT') OR has_column_privilege(r.oid, c.oid, a.attnum, 'INSERT')
                        OR has_column_privilege(r.oid, c.oid, a.attnum, 'UPDATE'))))
  ORDER BY r.rolname || ' on ' || n.nspname || '.' || c.relname), '{}'::jsonb)
  FROM pg_roles AS r CROSS JOIN pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'braunwork_function_owner') AND c.relkind = 'r'
   AND n.nspname || '.' || c.relname IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts',
       'public.inbound_emails', 'public.email_delivery_events', 'braunwork_private.inquiry_notices');

-- Anything granted to everyone (PUBLIC) on a new table: must be nothing.
SELECT 'm_public_grants', jsonb_build_object('count', count(*))
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace, LATERAL aclexplode(c.relacl) AS a
 WHERE n.nspname || '.' || c.relname IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts',
       'public.inbound_emails', 'public.email_delivery_events', 'braunwork_private.inquiry_notices') AND a.grantee = 0;

-- The thirteen functions: owner, rights, who may call them.
SELECT 'm_functions', coalesce(jsonb_object_agg(n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')', jsonb_build_object(
  'owner', pg_get_userbyid(p.proowner)::text, 'security_definer', p.prosecdef, 'search_path_empty', p.proconfig = ARRAY['search_path=""']::text[],
  'anon', has_function_privilege('anon', p.oid, 'EXECUTE'), 'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'),
  'service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'), 'braunwork_function_owner', has_function_privilege('braunwork_function_owner', p.oid, 'EXECUTE'),
  'public', EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS x WHERE x.grantee = 0))), '{}'::jsonb)
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname IN ('register_inquiry_reply_code', 'reserve_email_reply', 'complete_email_reply',
       'set_email_reply_outcome', 'record_inbound_email', 'add_inbound_attachment', 'decide_held_inbound_email',
       'purge_rejected_inbound_emails', 'record_email_delivery_event', 'claim_inquiry_notices', 'complete_inquiry_notice',
       'claim_inquiry_confirmations_resend', 'complete_inquiry_confirmation_resend');

-- Triggers on the new tables (designed: none).
SELECT 'm_triggers', coalesce(jsonb_agg(x.t ORDER BY x.t COLLATE "C"), '[]'::jsonb) FROM (
  SELECT n.nspname || '.' || c.relname || ':' || t.tgname || ':' || t.tgenabled::text AS t
    FROM pg_trigger AS t JOIN pg_class AS c ON c.oid = t.tgrelid JOIN pg_namespace AS n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND n.nspname || '.' || c.relname IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts',
         'public.inbound_emails', 'public.email_delivery_events', 'braunwork_private.inquiry_notices')) AS x;

-- The rules (CHECK constraints) of the new tables, with "validated".
SELECT 'm_checks', coalesce(jsonb_agg(x.k ORDER BY x.k COLLATE "C"), '[]'::jsonb) FROM (
  SELECT c.relname || ':' || k.conname || ':' || k.convalidated::text AS k
    FROM pg_constraint AS k JOIN pg_class AS c ON c.oid = k.conrelid JOIN pg_namespace AS n ON n.oid = c.relnamespace
   WHERE k.contype = 'c' AND n.nspname || '.' || c.relname IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts',
         'public.inbound_emails', 'public.email_delivery_events', 'braunwork_private.inquiry_notices')) AS x;

-- Not sent to Realtime subscribers.
SELECT 'm_realtime', coalesce(jsonb_agg(t.schemaname || '.' || t.tablename ORDER BY t.schemaname, t.tablename), '[]'::jsonb)
  FROM pg_publication_tables AS t
 WHERE t.schemaname || '.' || t.tablename IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts',
       'public.inbound_emails', 'public.email_delivery_events', 'braunwork_private.inquiry_notices');

-- The built structure of the new tables (columns, defaults, comments,
-- constraints, indexes, policies with their conditions, triggers) and the
-- text of the thirteen functions, as hashes. Compared with the rehearsal's
-- values: the same file on the same PostgreSQL version gives the same text.
SELECT 'm_structure', jsonb_build_object(
  'tables', md5(coalesce((SELECT string_agg(concat_ws('|', n.nspname, c.relname, coalesce(md5(obj_description(c.oid, 'pg_class')), ''),
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || a.attidentity::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || ':' || coalesce(md5(col_description(c.oid, a.attnum)), ''), ',' ORDER BY a.attnum)
       FROM pg_attribute AS a LEFT JOIN pg_attrdef AS d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT coalesce(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), ',' ORDER BY con.conname COLLATE "C"), '') FROM pg_constraint AS con WHERE con.conrelid = c.oid),
    (SELECT coalesce(string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C"), '') FROM pg_index AS i WHERE i.indrelid = c.oid),
    (SELECT coalesce(string_agg(concat_ws(':', p.polname, p.polcmd, p.polpermissive, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY p.polname COLLATE "C"), '')
       FROM pg_policy AS p WHERE p.polrelid = c.oid),
    (SELECT coalesce(string_agg(pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C"), '') FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal)),
    E'\n' ORDER BY n.nspname, c.relname COLLATE "C")
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
   WHERE c.relkind = 'r' AND n.nspname || '.' || c.relname IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts',
         'public.inbound_emails', 'public.email_delivery_events', 'braunwork_private.inquiry_notices')), '')),
  'functions', md5(coalesce((SELECT string_agg(p.proname || '(' || oidvectortypes(p.proargtypes) || ')|' || md5(p.prosrc) || '|'
      || pg_get_function_result(p.oid) || '|' || pg_get_function_arguments(p.oid) || '|' || p.provolatile::text, E'\n' ORDER BY p.proname COLLATE "C")
    FROM pg_proc AS p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('register_inquiry_reply_code', 'reserve_email_reply',
       'complete_email_reply', 'set_email_reply_outcome', 'record_inbound_email', 'add_inbound_attachment', 'decide_held_inbound_email',
       'purge_rejected_inbound_emails', 'record_email_delivery_event', 'claim_inquiry_notices', 'complete_inquiry_notice',
       'claim_inquiry_confirmations_resend', 'complete_inquiry_confirmation_resend')), '')));

-- The exact rights lists of what the change adds (the tables, their
-- columns, the functions), for EVERY role. Compared with the rehearsal's values.
SELECT 'm_acl', jsonb_build_object(
  'tables', (SELECT coalesce(jsonb_object_agg(n.nspname || '.' || c.relname, coalesce(c.relacl::text, '')), '{}'::jsonb)
               FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
              WHERE n.nspname || '.' || c.relname IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts',
                    'public.inbound_emails', 'public.email_delivery_events', 'braunwork_private.inquiry_notices')),
  'columns', (SELECT coalesce(jsonb_object_agg(n.nspname || '.' || c.relname || '.' || a.attname, a.attacl::text), '{}'::jsonb)
                FROM pg_attribute AS a JOIN pg_class AS c ON c.oid = a.attrelid JOIN pg_namespace AS n ON n.oid = c.relnamespace
               WHERE n.nspname || '.' || c.relname IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts',
                     'public.inbound_emails', 'public.email_delivery_events', 'braunwork_private.inquiry_notices')
                 AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL),
  'functions', (SELECT coalesce(jsonb_object_agg(p.proname || '(' || oidvectortypes(p.proargtypes) || ')', coalesce(p.proacl::text, '')), '{}'::jsonb)
                  FROM pg_proc AS p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('register_inquiry_reply_code', 'reserve_email_reply',
                       'complete_email_reply', 'set_email_reply_outcome', 'record_inbound_email', 'add_inbound_attachment', 'decide_held_inbound_email',
                       'purge_rejected_inbound_emails', 'record_email_delivery_event', 'claim_inquiry_notices', 'complete_inquiry_notice',
                       'claim_inquiry_confirmations_resend', 'complete_inquiry_confirmation_resend')));

-- The three CHANGED tables, each on its own: every column (type, NOT NULL,
-- default, comment), every constraint (its definition), every index (its
-- definition), and one fingerprint of what must stay as it was (owner,
-- rights, row-level security, policies, triggers, column rights, table
-- comment). The change must turn "before" into "before + the designed
-- changes" (M2_ALTERED_DELTA in apply.mjs).
SELECT 'm_altered', jsonb_object_agg(n.nspname || '.' || c.relname, jsonb_build_object(
  'columns', (SELECT jsonb_object_agg(a.attname, format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|'
                || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || '|' || coalesce(md5(col_description(c.oid, a.attnum)), ''))
                FROM pg_attribute AS a LEFT JOIN pg_attrdef AS d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
               WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  'constraints', (SELECT coalesce(jsonb_object_agg(con.conname, pg_get_constraintdef(con.oid) || '|' || con.convalidated::text), '{}'::jsonb)
                    FROM pg_constraint AS con WHERE con.conrelid = c.oid),
  'indexes', (SELECT coalesce(jsonb_object_agg(ic.relname, pg_get_indexdef(i.indexrelid)), '{}'::jsonb)
                FROM pg_index AS i JOIN pg_class AS ic ON ic.oid = i.indexrelid WHERE i.indrelid = c.oid),
  'kept', md5(concat_ws('|', pg_get_userbyid(c.relowner), coalesce(c.relacl::text, ''), c.relrowsecurity, c.relforcerowsecurity,
    coalesce(md5(obj_description(c.oid, 'pg_class')), ''),
    (SELECT coalesce(string_agg(concat_ws(':', p.polname, p.polcmd, p.polpermissive, p.polroles::text, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY p.polname COLLATE "C"), '')
       FROM pg_policy AS p WHERE p.polrelid = c.oid),
    (SELECT coalesce(string_agg(pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C"), '') FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal),
    (SELECT coalesce(string_agg(a.attname || ':' || a.attacl::text, ',' ORDER BY a.attname COLLATE "C"), '') FROM pg_attribute AS a
      WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL)))) ORDER BY n.nspname || '.' || c.relname)
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE c.relkind = 'r' AND n.nspname || '.' || c.relname IN ('public.inquiry_messages', 'public.inquiry_attachments', 'braunwork_private.inquiry_confirmation_emails');

-- Existing rows with a value in a new column (or, for attachments, without
-- a Gmail attachment ID): null while the columns do not exist; designed: 0.
SELECT 'm_new_values', jsonb_build_object(
  'public.inquiry_messages', CASE WHEN EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.inquiry_messages'::regclass AND attname = 'provider' AND NOT attisdropped)
    THEN (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public.inquiry_messages WHERE provider IS NOT NULL OR provider_message_id IS NOT NULL
      OR rfc_message_id IS NOT NULL OR references_header IS NOT NULL', false, true, '')))[1]::text::bigint END,
  'public.inquiry_attachments', CASE WHEN EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.inquiry_attachments'::regclass AND attname = 'provider_attachment_id' AND NOT attisdropped)
    THEN (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public.inquiry_attachments WHERE provider_attachment_id IS NOT NULL
      OR gmail_attachment_id IS NULL', false, true, '')))[1]::text::bigint END,
  'braunwork_private.inquiry_confirmation_emails', CASE WHEN EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'braunwork_private.inquiry_confirmation_emails'::regclass AND attname = 'provider' AND NOT attisdropped)
    THEN (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM braunwork_private.inquiry_confirmation_emails WHERE provider IS NOT NULL
      OR provider_message_id IS NOT NULL', false, true, '')))[1]::text::bigint END);

-- Every OTHER table of the two schemas (not the five new ones, not the
-- three changed ones): columns, owner, grants, row-level security,
-- policies, constraints, indexes and triggers, as one fingerprint.
SELECT 'm_other_tables', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, c.relname,
  pg_get_userbyid(c.relowner), coalesce(c.relacl::text, ''), c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum)
     FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT coalesce(string_agg(concat_ws(':', p.polname, p.polcmd, p.polroles::text, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY p.polname COLLATE "C"), '')
     FROM pg_policy AS p WHERE p.polrelid = c.oid),
  (SELECT coalesce(string_agg(pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C"), '') FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal),
  (SELECT coalesce(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), ',' ORDER BY con.conname COLLATE "C"), '') FROM pg_constraint AS con WHERE con.conrelid = c.oid),
  (SELECT coalesce(string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C"), '') FROM pg_index AS i WHERE i.indrelid = c.oid)),
  E'\n' ORDER BY n.nspname, c.relname COLLATE "C"), '')))
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r'
   AND n.nspname || '.' || c.relname NOT IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts', 'public.inbound_emails',
       'public.email_delivery_events', 'braunwork_private.inquiry_notices',
       'public.inquiry_messages', 'public.inquiry_attachments', 'braunwork_private.inquiry_confirmation_emails');

-- Every OTHER function of the two schemas: owner, grants, settings, text.
SELECT 'm_other_functions', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, p.proname,
  oidvectortypes(p.proargtypes), pg_get_userbyid(p.proowner), coalesce(p.proacl::text, ''), p.prosecdef, coalesce(p.proconfig::text, ''), md5(p.prosrc)),
  E'\n' ORDER BY n.nspname, p.proname COLLATE "C", oidvectortypes(p.proargtypes)), '')))
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'braunwork_private')
   AND NOT (n.nspname = 'public' AND p.proname IN ('register_inquiry_reply_code', 'reserve_email_reply', 'complete_email_reply',
       'set_email_reply_outcome', 'record_inbound_email', 'add_inbound_attachment', 'decide_held_inbound_email',
       'purge_rejected_inbound_emails', 'record_email_delivery_event', 'claim_inquiry_notices', 'complete_inquiry_notice',
       'claim_inquiry_confirmations_resend', 'complete_inquiry_confirmation_resend'));

-- Every sequence and view of the two schemas: owner and grants (the change adds none).
SELECT 'm_other_relations', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, c.relname, c.relkind::text,
  pg_get_userbyid(c.relowner), coalesce(c.relacl::text, '')), E'\n' ORDER BY n.nspname, c.relname COLLATE "C"), '')))
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind IN ('S', 'v', 'm');

-- Roles and who is a member of which role (no passwords, no settings).
-- The change creates no role; its temporary membership is removed inside it.
SELECT 'm_roles', jsonb_build_object(
  'roles', md5(coalesce((SELECT string_agg(concat_ws('|', r.rolname, r.rolsuper, r.rolinherit, r.rolcreaterole, r.rolcreatedb, r.rolcanlogin, r.rolreplication, r.rolbypassrls),
      E'\n' ORDER BY r.rolname COLLATE "C") FROM pg_roles AS r), '')),
  'memberships', md5(coalesce((SELECT string_agg(x.m, E'\n' ORDER BY x.m COLLATE "C") FROM (
      SELECT concat_ws('|', pg_get_userbyid(m.roleid), pg_get_userbyid(m.member), pg_get_userbyid(m.grantor), m.admin_option, m.inherit_option, m.set_option) AS m
        FROM pg_auth_members AS m) AS x), '')));

-- Every schema's owner and rights, the default rights for new objects, and
-- the publications (Realtime) with their tables. The change's temporary
-- CREATE right on public is removed inside it.
SELECT 'm_schemas', jsonb_build_object(
  'schemas', md5(coalesce((SELECT string_agg(concat_ws('|', n.nspname, pg_get_userbyid(n.nspowner), coalesce(n.nspacl::text, '')), E'\n' ORDER BY n.nspname COLLATE "C")
      FROM pg_namespace AS n WHERE n.nspname NOT LIKE 'pg\_%' AND n.nspname <> 'information_schema'), '')),
  'default_rights', md5(coalesce((SELECT string_agg(x.d, E'\n' ORDER BY x.d COLLATE "C") FROM (
      SELECT concat_ws('|', pg_get_userbyid(d.defaclrole), CASE WHEN d.defaclnamespace = 0 THEN '' ELSE d.defaclnamespace::regnamespace::text END,
             d.defaclobjtype::text, d.defaclacl::text) AS d FROM pg_default_acl AS d) AS x), '')),
  'publications', md5(coalesce((SELECT string_agg(x.p, E'\n' ORDER BY x.p COLLATE "C") FROM (
      SELECT concat_ws('|', p.pubname, p.puballtables, p.pubinsert, p.pubupdate, p.pubdelete, p.pubtruncate) AS p FROM pg_publication AS p
      UNION ALL SELECT concat_ws('|', t.pubname, t.schemaname, t.tablename) FROM pg_publication_tables AS t) AS x), '')));

-- Every stored row of every table of the two schemas except the five new
-- ones, per table, as a count and a hash (the three changed tables WITHOUT
-- the new columns). Hashes only, never a value. People may be working
-- while this runs, so a difference after the COMMIT is evidence to look
-- at, not proof of a fault. (Not read inside the change's transaction.)
SELECT 'm_data', coalesce(jsonb_object_agg(x.name, jsonb_build_object('rows', x.n, 'md5', x.h) ORDER BY x.name), '{}'::jsonb) FROM (
  SELECT n.nspname || '.' || c.relname AS name,
         (xpath('/row/n/text()', y.xml))[1]::text::bigint AS n, (xpath('/row/h/text()', y.xml))[1]::text AS h
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace,
         LATERAL (SELECT query_to_xml(format('SELECT count(*) AS n, md5(coalesce(string_agg(md5(r.j::text), '''' ORDER BY md5(r.j::text)), '''')) AS h'
           || ' FROM (SELECT %s AS j FROM %I.%I AS t) AS r',
           CASE WHEN n.nspname || '.' || c.relname IN ('public.inquiry_messages', 'public.inquiry_attachments', 'braunwork_private.inquiry_confirmation_emails')
                THEN 'to_jsonb(t) - ARRAY[''provider'', ''provider_message_id'', ''rfc_message_id'', ''references_header'', ''provider_attachment_id'']::text[]'
                ELSE 'to_jsonb(t)' END, n.nspname, c.relname), false, true, '') AS xml) AS y
   WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r'
     AND n.nspname || '.' || c.relname NOT IN ('braunwork_private.inquiry_reply_codes', 'public.email_reply_attempts', 'public.inbound_emails',
         'public.email_delivery_events', 'braunwork_private.inquiry_notices')) AS x;

ROLLBACK;
