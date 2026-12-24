-- Shared database stage: read-only snapshot around the W5 change (the
-- highlights of the first screen, a video behind Process, further team
-- pictures; written 2026-12-24). The runner takes it right before and right
-- after backend/sql/w5_website_highlights_video_team.sql and compares the
-- two (w5Readiness and judgeW5 in apply.mjs). Works with and without W5.
-- Output: "key|json" lines: object names, counts and hashes only, no
-- content. READ ONLY; ROLLBACK.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

-- The rule that lists the allowed field names of a stored version: every
-- field W3 and W4 added (they must all be there) and which of the W5 names
-- it contains.
SELECT 'w5_fields_rule', jsonb_build_object('count', count(*), 'validated', bool_and(con.convalidated),
  'earlier', bool_and((SELECT bool_and(pg_get_constraintdef(con.oid) LIKE '%''' || e.name || '''%') FROM unnest(ARRAY['core_values_label', 'core_values_title', 'core_values',
    'home_video', 'services_more_1', 'services_more_2', 'services_more_3', 'services_more_4', 'services_more_5', 'services_more_6',
    'materials_more_1', 'materials_more_2', 'materials_more_3', 'materials_more_4', 'materials_more_5', 'materials_more_6', 'services_other']) AS e(name))),
  'highlights', bool_and(pg_get_constraintdef(con.oid) LIKE '%''highlights''%'),
  'process_video', bool_and(pg_get_constraintdef(con.oid) LIKE '%''process_video''%'),
  'about_team_more', bool_and(pg_get_constraintdef(con.oid) LIKE '%''about_team_more''%'))
  FROM pg_constraint AS con
 WHERE con.conrelid = to_regclass('braunwork_private.website_document_versions') AND con.conname = 'website_versions_fields_check';

-- The two functions W5 replaces: owner, grants, settings and a hash of
-- their text.
SELECT 'w5_two_functions', coalesce(jsonb_object_agg(n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')',
  jsonb_build_object('owner', pg_get_userbyid(p.proowner)::text, 'acl', coalesce(p.proacl::text, ''), 'security_definer', p.prosecdef,
    'config', coalesce(p.proconfig::text, ''), 'volatility', p.provolatile::text, 'md5', md5(replace(p.prosrc, E'\r', '')))), '{}'::jsonb)
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE (n.nspname = 'braunwork_private' AND p.proname = 'website_validate_content') OR (n.nspname = 'public' AND p.proname = 'website_save_draft');

-- Every OTHER function of the two schemas: owner, grants, settings, text.
SELECT 'w5_other_functions', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, p.proname,
  oidvectortypes(p.proargtypes), pg_get_userbyid(p.proowner), coalesce(p.proacl::text, ''), p.prosecdef, coalesce(p.proconfig::text, ''), md5(p.prosrc)),
  E'\n' ORDER BY n.nspname, p.proname, oidvectortypes(p.proargtypes)), '')))
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'braunwork_private')
   AND NOT (n.nspname = 'braunwork_private' AND p.proname = 'website_validate_content') AND NOT (n.nspname = 'public' AND p.proname = 'website_save_draft');

-- Every table of the two schemas: columns, owner, grants, row-level
-- security, policies, triggers (with the function each one runs) and
-- constraints, as one fingerprint. Only the one rule W5 widens (the field
-- names of a version) is left out of it.
SELECT 'w5_tables', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, c.relname,
  pg_get_userbyid(c.relowner), coalesce(c.relacl::text, ''), c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || a.atttypid::regtype::text || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum)
     FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT coalesce(string_agg(concat_ws(':', p.polname, p.polcmd, p.polroles::text, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY p.polname), '')
     FROM pg_policy AS p WHERE p.polrelid = c.oid),
  (SELECT coalesce(string_agg(t.tgname || ':' || t.tgenabled::text || ':' || t.tgtype || ':' || t.tgfoid::text, ',' ORDER BY t.tgname), '') FROM pg_trigger AS t
    WHERE t.tgrelid = c.oid AND NOT t.tgisinternal),
  (SELECT coalesce(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), ',' ORDER BY con.conname), '') FROM pg_constraint AS con
    WHERE con.conrelid = c.oid AND con.conname <> 'website_versions_fields_check')),
  E'\n' ORDER BY n.nspname, c.relname), '')))
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r';

-- Roles: their attributes, who is a member of what, the rights on the two
-- schemas, and whether a website owner role may create objects in schema
-- public (the change gives one of them that right and a membership for a
-- moment and takes both away again in the same transaction).
SELECT 'w5_roles', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', r.rolname, r.rolsuper, r.rolinherit, r.rolcreaterole,
  r.rolcreatedb, r.rolcanlogin, r.rolreplication, r.rolbypassrls), E'\n' ORDER BY r.rolname), ''))) FROM pg_roles AS r;
SELECT 'w5_memberships', jsonb_build_object('md5', md5(coalesce(string_agg(concat_ws('|', r.rolname, m.rolname, g.rolname, am.admin_option, am.inherit_option, am.set_option),
  E'\n' ORDER BY r.rolname, m.rolname, g.rolname), '')), 'count', count(*))
  FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member JOIN pg_roles AS g ON g.oid = am.grantor;
SELECT 'w5_schema_rights', jsonb_object_agg(n.nspname, coalesce(n.nspacl::text, '') ORDER BY n.nspname)
  FROM pg_namespace AS n WHERE n.nspname IN ('public', 'braunwork_private');
SELECT 'w5_schema_create', coalesce(jsonb_object_agg(r.rolname, has_schema_privilege(r.rolname, 'public', 'CREATE') ORDER BY r.rolname), '{}'::jsonb)
  FROM pg_roles AS r WHERE r.rolname LIKE 'braunwork\_website\_%';

-- What the website shows, per document, as a hash.
SELECT 'w5_published', coalesce(jsonb_object_agg(d.doc_key, md5(v.content::text) ORDER BY d.doc_key), '{}'::jsonb)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id;

-- How many stored versions use one of the W5 fields (in their content or
-- in one of their lists of field names; the W5 rollback refuses while that
-- count is above 0), and the size of the largest stored Home and Photos
-- contents (no size limit changes; evidence only).
SELECT 'w5_uses', jsonb_build_object(
  'versions', count(*) FILTER (WHERE (v.doc_key = 'home' AND (v.content ? 'highlights' OR v.changed_fields && ARRAY['highlights']
      OR v.unconfirmed_fields && ARRAY['highlights'] OR v.confirmed_fields && ARRAY['highlights']))
    OR (v.doc_key = 'photos' AND (v.content ?| ARRAY['process_video', 'about_team_more'] OR v.changed_fields && ARRAY['process_video', 'about_team_more']
      OR v.unconfirmed_fields && ARRAY['process_video', 'about_team_more'] OR v.confirmed_fields && ARRAY['process_video', 'about_team_more']))),
  'home_largest_bytes', coalesce(max(octet_length(v.content::text)) FILTER (WHERE v.doc_key = 'home'), 0),
  'photos_largest_bytes', coalesce(max(octet_length(v.content::text)) FILTER (WHERE v.doc_key = 'photos'), 0))
  FROM braunwork_private.website_document_versions AS v WHERE v.doc_key IN ('home', 'photos');

-- The rules now in place, asked directly (nothing is stored): every stored
-- version of every document passes them. The line appears only if they
-- all do; a refusal is an error and leaves the line out.
SELECT 'w5_accepts_stored', jsonb_build_object('versions', count(*), 'ok', coalesce(bool_and(braunwork_private.website_validate_content(v.doc_key, v.content) IS NOT NULL), false))
  FROM braunwork_private.website_document_versions AS v;

-- Every stored row of every table of the two schemas, per table, as a
-- count and a hash. Hashes only, never a value. People may be working
-- while this runs, so a difference outside the website tables is evidence
-- to look at, not proof of a fault: the change itself writes no row.
SELECT 'w5_data', coalesce(jsonb_object_agg(x.name, jsonb_build_object('rows', x.n, 'md5', x.h) ORDER BY x.name), '{}'::jsonb) FROM (
  SELECT n.nspname || '.' || c.relname AS name,
         (xpath('/row/n/text()', y.xml))[1]::text::bigint AS n, (xpath('/row/h/text()', y.xml))[1]::text AS h
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace,
         LATERAL (SELECT query_to_xml(format('SELECT count(*) AS n, md5(coalesce(string_agg(md5(r.j::text), '''' ORDER BY md5(r.j::text)), '''')) AS h'
           || ' FROM (SELECT to_jsonb(t) AS j FROM %I.%I AS t) AS r', n.nspname, c.relname), false, true, '') AS xml) AS y
   WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r') AS x;

ROLLBACK;
