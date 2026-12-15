-- Shared database stage: read-only snapshot around the W3 change (written
-- 2026-12-15). The runner takes it right before and right after
-- backend/sql/w3_website_later_fields.sql and compares the two (judgeW3 in
-- apply.mjs). Works with and without W3. Output: "key|json" lines: object
-- names, counts and hashes only, no content. READ ONLY; ROLLBACK.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

-- The rule that lists the allowed field names of a stored version: which
-- of the later field names it contains.
SELECT 'w3_fields_rule', jsonb_build_object('count', count(*), 'validated', bool_and(con.convalidated),
  'core_values_label', bool_and(pg_get_constraintdef(con.oid) LIKE '%''core_values_label''%'),
  'core_values_title', bool_and(pg_get_constraintdef(con.oid) LIKE '%''core_values_title''%'),
  'core_values', bool_and(pg_get_constraintdef(con.oid) LIKE '%''core_values''%'),
  'home_video', bool_and(pg_get_constraintdef(con.oid) LIKE '%''home_video''%'))
  FROM pg_constraint AS con
 WHERE con.conrelid = to_regclass('braunwork_private.website_document_versions') AND con.conname = 'website_versions_fields_check';

-- The two functions W3 replaces: owner, grants, settings and a hash of
-- their text.
SELECT 'w3_two_functions', coalesce(jsonb_object_agg(n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')',
  jsonb_build_object('owner', pg_get_userbyid(p.proowner)::text, 'acl', coalesce(p.proacl::text, ''), 'security_definer', p.prosecdef,
    'config', coalesce(p.proconfig::text, ''), 'md5', md5(replace(p.prosrc, E'\r', '')))), '{}'::jsonb)
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE (n.nspname = 'braunwork_private' AND p.proname = 'website_validate_content') OR (n.nspname = 'public' AND p.proname = 'website_save_draft');

-- Every OTHER function of the two schemas: owner, grants, settings, text.
SELECT 'w3_other_functions', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, p.proname,
  oidvectortypes(p.proargtypes), pg_get_userbyid(p.proowner), coalesce(p.proacl::text, ''), p.prosecdef, coalesce(p.proconfig::text, ''), md5(p.prosrc)),
  E'\n' ORDER BY n.nspname, p.proname, oidvectortypes(p.proargtypes)), '')))
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'braunwork_private')
   AND NOT (n.nspname = 'braunwork_private' AND p.proname = 'website_validate_content') AND NOT (n.nspname = 'public' AND p.proname = 'website_save_draft');

-- Every table of the two schemas: columns, owner, grants, row-level
-- security, policies, triggers and constraints, as one fingerprint. Only
-- the one rule W3 widens (the field names of a version) is left out of it.
SELECT 'w3_tables', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, c.relname,
  pg_get_userbyid(c.relowner), coalesce(c.relacl::text, ''), c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || a.atttypid::regtype::text || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum)
     FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT coalesce(string_agg(concat_ws(':', p.polname, p.polcmd, p.polroles::text, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY p.polname), '')
     FROM pg_policy AS p WHERE p.polrelid = c.oid),
  (SELECT coalesce(string_agg(t.tgname || ':' || t.tgenabled::text, ',' ORDER BY t.tgname), '') FROM pg_trigger AS t
    WHERE t.tgrelid = c.oid AND NOT t.tgisinternal),
  (SELECT coalesce(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), ',' ORDER BY con.conname), '') FROM pg_constraint AS con
    WHERE con.conrelid = c.oid AND con.conname <> 'website_versions_fields_check')),
  E'\n' ORDER BY n.nspname, c.relname), '')))
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r';

-- Roles: who is a member of what, and what the website owner roles may do
-- in the two schemas (the change gives one of them a right for a moment
-- and takes it away again).
SELECT 'w3_memberships', jsonb_build_object('md5', md5(coalesce(string_agg(concat_ws('|', r.rolname, m.rolname, g.rolname, am.admin_option, am.inherit_option, am.set_option),
  E'\n' ORDER BY r.rolname, m.rolname, g.rolname), '')), 'count', count(*))
  FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member JOIN pg_roles AS g ON g.oid = am.grantor;
SELECT 'w3_schema_rights', jsonb_object_agg(n.nspname, coalesce(n.nspacl::text, '') ORDER BY n.nspname)
  FROM pg_namespace AS n WHERE n.nspname IN ('public', 'braunwork_private');

-- The stored website rows, as hashes: W3 changes none of them. (While
-- someone edits the website at that very moment these can differ; the
-- change file itself compares them inside its own transaction.)
SELECT 'w3_rows', jsonb_build_object(
  'requests', (SELECT jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(t::text, E'\n' ORDER BY t.request_id), ''))) FROM braunwork_private.website_requests AS t),
  'versions', (SELECT jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(t::text, E'\n' ORDER BY t.id), ''))) FROM braunwork_private.website_document_versions AS t),
  'previews', (SELECT jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(t::text, E'\n' ORDER BY t.id), ''))) FROM braunwork_private.website_preview_grants AS t),
  'documents', (SELECT jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(t::text, E'\n' ORDER BY t.doc_key), ''))) FROM braunwork_private.website_documents AS t),
  'events', (SELECT jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(t::text, E'\n' ORDER BY t.id), ''))) FROM braunwork_private.website_security_events AS t));

-- What the website shows, per document, as a hash.
SELECT 'w3_published', jsonb_object_agg(d.doc_key, md5(v.content::text) ORDER BY d.doc_key)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id;

-- How many stored versions use one of the later fields.
SELECT 'w3_uses', jsonb_build_object('versions', count(*))
  FROM braunwork_private.website_document_versions AS v
 WHERE (v.doc_key = 'about' AND (v.content ?| ARRAY['core_values_label', 'core_values_title', 'core_values']
          OR v.changed_fields && ARRAY['core_values_label', 'core_values_title', 'core_values']))
    OR (v.doc_key = 'photos' AND (v.content ? 'home_video' OR v.changed_fields && ARRAY['home_video']));

-- The rules themselves, asked directly (nothing is stored). Each line
-- appears only if the rules ACCEPT the content; a refusal is an error and
-- leaves the line out.
SELECT 'w3_accepts_published_about', jsonb_build_object('ok', braunwork_private.website_validate_content('about', v.content) IS NOT NULL)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id WHERE d.doc_key = 'about';
SELECT 'w3_accepts_published_photos', jsonb_build_object('ok', braunwork_private.website_validate_content('photos', v.content) IS NOT NULL)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id WHERE d.doc_key = 'photos';
SELECT 'w3_accepts_core_values', jsonb_build_object('ok', braunwork_private.website_validate_content('about',
    (v.content - 'core_values') || '{"core_values": [{"title": "T", "internal": "I", "external": "E"}]}'::jsonb) IS NOT NULL)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id WHERE d.doc_key = 'about';
SELECT 'w3_accepts_home_video', jsonb_build_object('ok', braunwork_private.website_validate_content('photos',
    (v.content - 'home_video') || '{"home_video": [{"video": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "alt": "A", "caption": ""}]}'::jsonb) IS NOT NULL)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id WHERE d.doc_key = 'photos';
SELECT 'w3_accepts_bad_core_value', jsonb_build_object('ok', braunwork_private.website_validate_content('about',
    (v.content - 'core_values') || '{"core_values": [{"title": "T", "internal": "I"}]}'::jsonb) IS NOT NULL)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id WHERE d.doc_key = 'about';
SELECT 'w3_accepts_unknown_field', jsonb_build_object('ok', braunwork_private.website_validate_content('about',
    v.content || '{"something_else": "x"}'::jsonb) IS NOT NULL)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id WHERE d.doc_key = 'about';

ROLLBACK;
