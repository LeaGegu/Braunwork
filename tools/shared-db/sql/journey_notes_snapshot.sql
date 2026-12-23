-- Shared database stage: read-only snapshot around the second Build Journey
-- change (P4: the switch and the descriptions; written 2026-12-23). The
-- runner takes it right before and right after
-- backend/sql/p4_project_journey_notes.sql and compares the two
-- (journeyNotesReadiness and judgeJourneyNotes in apply.mjs). Works with and
-- without P4. The same queries as sql/journey_snapshot.sql; only the
-- "leftovers" one also looks for this change's own temporary table. Output:
-- "key|json" lines: object names, counts and hashes only, no content.
-- READ ONLY; ROLLBACK.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

-- The one function P4 replaces (the check of a project's website draft):
-- owner, rights, settings, who may call it, which triggers use it, and a
-- hash of its text.
SELECT 'j_function', jsonb_build_object('count', count(*),
  'owner', min(pg_get_userbyid(p.proowner)::text), 'acl', min(coalesce(p.proacl::text, '')), 'security_definer', bool_or(p.prosecdef),
  'search_path_empty', bool_and(p.proconfig = ARRAY['search_path=""']::text[]), 'config', min(coalesce(p.proconfig::text, '')),
  'volatility', min(p.provolatile::text), 'returns', min(p.prorettype::regtype::text), 'arguments', min(p.pronargs),
  'api_roles_may_call', bool_or(has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                OR has_function_privilege('service_role', p.oid, 'EXECUTE')),
  'triggers', (SELECT coalesce(jsonb_agg(ns.nspname || '.' || cl.relname || ':' || t.tgname || ':' || t.tgenabled::text ORDER BY ns.nspname, cl.relname, t.tgname), '[]'::jsonb)
                 FROM pg_trigger AS t JOIN pg_class AS cl ON cl.oid = t.tgrelid JOIN pg_namespace AS ns ON ns.oid = cl.relnamespace
                WHERE t.tgfoid = to_regprocedure('braunwork_private.project_website_stamp()')),
  'md5', min(md5(replace(p.prosrc, E'\r', ''))))
  FROM pg_proc AS p WHERE p.oid = to_regprocedure('braunwork_private.project_website_stamp()');

-- Every OTHER function of the two schemas: owner, grants, settings, text.
SELECT 'j_other_functions', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, p.proname,
  oidvectortypes(p.proargtypes), pg_get_userbyid(p.proowner), coalesce(p.proacl::text, ''), p.prosecdef, coalesce(p.proconfig::text, ''), md5(p.prosrc)),
  E'\n' ORDER BY n.nspname, p.proname, oidvectortypes(p.proargtypes)), '')))
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND p.oid IS DISTINCT FROM to_regprocedure('braunwork_private.project_website_stamp()');

-- Every table of the two schemas: columns, owner, grants, row-level
-- security, policies, triggers (with the function each one runs) and
-- constraints, as one fingerprint.
SELECT 'j_tables', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, c.relname,
  pg_get_userbyid(c.relowner), coalesce(c.relacl::text, ''), c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || a.atttypid::regtype::text || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum)
     FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT coalesce(string_agg(concat_ws(':', p.polname, p.polcmd, p.polroles::text, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY p.polname), '')
     FROM pg_policy AS p WHERE p.polrelid = c.oid),
  (SELECT coalesce(string_agg(t.tgname || ':' || t.tgenabled::text || ':' || t.tgtype || ':' || t.tgfoid::text, ',' ORDER BY t.tgname), '') FROM pg_trigger AS t
    WHERE t.tgrelid = c.oid AND NOT t.tgisinternal),
  (SELECT coalesce(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), ',' ORDER BY con.conname), '') FROM pg_constraint AS con
    WHERE con.conrelid = c.oid)),
  E'\n' ORDER BY n.nspname, c.relname), '')))
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r';

-- Roles: their attributes, who is a member of what, and the rights on the
-- two schemas.
SELECT 'j_roles', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', r.rolname, r.rolsuper, r.rolinherit, r.rolcreaterole,
  r.rolcreatedb, r.rolcanlogin, r.rolreplication, r.rolbypassrls), E'\n' ORDER BY r.rolname), ''))) FROM pg_roles AS r;
SELECT 'j_memberships', jsonb_build_object('md5', md5(coalesce(string_agg(concat_ws('|', r.rolname, m.rolname, g.rolname, am.admin_option, am.inherit_option, am.set_option),
  E'\n' ORDER BY r.rolname, m.rolname, g.rolname), '')), 'count', count(*))
  FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member JOIN pg_roles AS g ON g.oid = am.grantor;
SELECT 'j_schema_rights', jsonb_object_agg(n.nspname, coalesce(n.nspacl::text, '') ORDER BY n.nspname)
  FROM pg_namespace AS n WHERE n.nspname IN ('public', 'braunwork_private');

-- The website drafts and published copies of projects: how many there are,
-- how many have a journey, and how many have exactly the fields the rules
-- allow (the seven, or the seven and the journey).
SELECT 'j_rows', jsonb_build_object('drafts', (SELECT count(*) FROM public.project_website), 'published', (SELECT count(*) FROM public.project_published));
SELECT 'j_uses', jsonb_build_object('drafts', (SELECT count(*) FROM public.project_website AS w WHERE w.content ? 'journey'),
  'published', (SELECT count(*) FROM public.project_published AS p WHERE p.content ? 'journey'));
SELECT 'j_shapes', jsonb_build_object(
  'drafts', (SELECT count(*) FROM public.project_website AS w
              WHERE jsonb_typeof(w.content) = 'object' AND w.content ?& ARRAY['title', 'description', 'category', 'location', 'year', 'cover_photo_id', 'photo_ids']
                AND (SELECT count(*) FROM jsonb_object_keys(w.content)) = CASE WHEN w.content ? 'journey' THEN 8 ELSE 7 END),
  'published', (SELECT count(*) FROM public.project_published AS p
              WHERE jsonb_typeof(p.content) = 'object' AND p.content ?& ARRAY['title', 'description', 'category', 'location', 'year', 'cover_photo_id', 'photo_ids']
                AND (SELECT count(*) FROM jsonb_object_keys(p.content)) = CASE WHEN p.content ? 'journey' THEN 8 ELSE 7 END));

-- Nothing of a self-test is left (the temporary table of this change or of
-- the one before it).
SELECT 'j_leftovers', jsonb_build_object('count', count(*)) FROM pg_class AS c WHERE c.relname IN ('p3_selftest', 'p4_selftest');

-- Every stored row of every table of the two schemas, per table, as a
-- count and a hash. Hashes only, never a value. People may be working
-- while this runs, so a difference is evidence to look at, not proof of a
-- fault: the change itself writes no row.
SELECT 'j_data', coalesce(jsonb_object_agg(x.name, jsonb_build_object('rows', x.n, 'md5', x.h) ORDER BY x.name), '{}'::jsonb) FROM (
  SELECT n.nspname || '.' || c.relname AS name,
         (xpath('/row/n/text()', y.xml))[1]::text::bigint AS n, (xpath('/row/h/text()', y.xml))[1]::text AS h
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace,
         LATERAL (SELECT query_to_xml(format('SELECT count(*) AS n, md5(coalesce(string_agg(md5(r.j::text), '''' ORDER BY md5(r.j::text)), '''')) AS h'
           || ' FROM (SELECT to_jsonb(t) AS j FROM %I.%I AS t) AS r', n.nspname, c.relname), false, true, '') AS xml) AS y
   WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r') AS x;

ROLLBACK;
