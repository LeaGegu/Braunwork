-- Shared database stage: read-only checks after the W1 migration (written
-- 2026-12-11). The same V1-V5 queries as the local MG-2 sequence
-- (tools/offline-db-session/mg2.mjs) plus the W1 execute grants and the
-- public/private exposure. Output: "key|json" lines. READ ONLY; ROLLBACK.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

SELECT 'V1', coalesce(jsonb_agg(jsonb_build_object('role', r.rolname, 'member', m.rolname, 'grantor', g.rolname,
  'admin_option', am.admin_option, 'inherit_option', am.inherit_option, 'set_option', am.set_option)
  ORDER BY r.rolname, m.rolname, g.rolname), '[]'::jsonb)
  FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member
  JOIN pg_roles AS g ON g.oid = am.grantor
 WHERE r.rolname LIKE 'braunwork\_website\_%' OR m.rolname LIKE 'braunwork\_website\_%';

SELECT 'V2', coalesce(jsonb_agg(jsonb_build_object('role', rolname, 'super', rolsuper, 'login', rolcanlogin, 'inherit', rolinherit,
  'bypassrls', rolbypassrls, 'createrole', rolcreaterole, 'createdb', rolcreatedb, 'replication', rolreplication) ORDER BY rolname), '[]'::jsonb)
  FROM pg_roles WHERE rolname LIKE 'braunwork\_website\_%';

SELECT 'V3', jsonb_object_agg(x.owner, x.n ORDER BY x.owner) FROM (
  SELECT pg_get_userbyid(p.proowner)::text AS owner, count(*) AS n
    FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
   WHERE (n.nspname = 'braunwork_private' AND (p.proname LIKE 'website\_%' OR p.proname LIKE 'staff\_website\_%'))
      OR (n.nspname = 'public' AND (p.proname LIKE 'website\_%' OR p.proname = 'admin_set_staff_website_access'))
   GROUP BY 1) AS x;

SELECT 'V4', jsonb_build_object(
  'docs', (SELECT count(*) FROM braunwork_private.website_documents),
  'versions', (SELECT count(*) FROM braunwork_private.website_document_versions),
  'events', (SELECT count(*) FROM braunwork_private.website_security_events),
  'requests', (SELECT count(*) FROM braunwork_private.website_requests),
  'grants', (SELECT count(*) FROM braunwork_private.website_preview_grants),
  'staff_with_access', (SELECT count(*) FROM public.staff_profiles WHERE can_manage_website));

SELECT 'V5', jsonb_build_object('bypassrls', rolbypassrls, 'createrole', rolcreaterole, 'super', rolsuper)
  FROM pg_roles WHERE rolname = 'postgres';

-- Only service_role may run the W1 functions; anon and authenticated may not.
SELECT 'w1_execute', jsonb_object_agg(f.sig, jsonb_build_object(
  'service_role', has_function_privilege('service_role', f.sig, 'EXECUTE'),
  'anon', has_function_privilege('anon', f.sig, 'EXECUTE'),
  'authenticated', has_function_privilege('authenticated', f.sig, 'EXECUTE')) ORDER BY f.sig)
  FROM (VALUES ('public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'),
               ('public.website_restore_version(uuid, text, uuid, integer, uuid)'),
               ('public.website_discard_draft(uuid, text, integer, uuid)'),
               ('public.website_open_preview(uuid, text, integer, uuid)'),
               ('public.website_publish(uuid, text, text, uuid)'),
               ('public.admin_set_staff_website_access(uuid, uuid, boolean, uuid)'),
               ('public.website_get_published()'),
               ('public.website_admin_list_documents(uuid)'),
               ('public.website_admin_get_document(uuid, text)'),
               ('public.website_list_versions(uuid, text, integer, uuid)'),
               ('public.website_get_version(uuid, uuid)')) AS f(sig);

SELECT 'migration_a_execute', jsonb_object_agg(f.sig, jsonb_build_object(
  'service_role', has_function_privilege('service_role', f.sig, 'EXECUTE'),
  'anon', has_function_privilege('anon', f.sig, 'EXECUTE'),
  'authenticated', has_function_privilege('authenticated', f.sig, 'EXECUTE')) ORDER BY f.sig)
  FROM (VALUES ('public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text)'),
               ('public.claim_inquiry_confirmations(integer, integer, text)'),
               ('public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text)'),
               ('public.purge_public_inquiry_submissions(integer)'),
               ('public.get_inquiry_confirmation_status(uuid)'),
               ('public.admin_update_staff_profile(uuid, text, text, boolean, boolean)')) AS f(sig);

SELECT 'private_schema_access', jsonb_build_object(
  'anon_usage', has_schema_privilege('anon', 'braunwork_private', 'USAGE'),
  'authenticated_usage', has_schema_privilege('authenticated', 'braunwork_private', 'USAGE'));

SELECT 'w1_tables_rls', coalesce(jsonb_agg(jsonb_build_object('table', c.relname, 'rls', c.relrowsecurity, 'force', c.relforcerowsecurity,
  'owner', pg_get_userbyid(c.relowner)) ORDER BY c.relname), '[]'::jsonb)
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE n.nspname = 'braunwork_private' AND c.relname LIKE 'website\_%' AND c.relkind = 'r';

ROLLBACK;
