-- Shared database stage: read-only snapshot around the W2 change (written
-- 2026-12-12). The runner takes it right before and right after
-- backend/sql/w2_website_pages.sql and compares the two (judgeW2 in
-- apply.mjs). Works with and without W2. Output: "key|json" lines: object
-- names, counts and hashes only, no content. READ ONLY; ROLLBACK.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

-- The documents: counters, whether the draft is the published version, and
-- how many stored versions each has.
SELECT 'w2_documents', coalesce(jsonb_agg(jsonb_build_object('doc_key', d.doc_key, 'draft_revision', d.draft_revision,
  'published_generation', d.published_generation, 'draft_is_published', d.draft_version_id = d.published_version_id,
  'versions', (SELECT count(*) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = d.doc_key))
  ORDER BY d.doc_key), '[]'::jsonb)
  FROM braunwork_private.website_documents AS d;

-- Every website function: owner, grants and a hash of its text.
SELECT 'w2_functions', jsonb_object_agg(x.sig, jsonb_build_object('owner', x.owner, 'acl', x.acl, 'md5', x.md5) ORDER BY x.sig) FROM (
  SELECT n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')' AS sig,
         pg_get_userbyid(p.proowner)::text AS owner, coalesce(p.proacl::text, '') AS acl, md5(replace(p.prosrc, E'\r', '')) AS md5
    FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
   WHERE (n.nspname = 'braunwork_private' AND (p.proname LIKE 'website\_%' OR p.proname LIKE 'staff\_website\_%'))
      OR (n.nspname = 'public' AND (p.proname LIKE 'website\_%' OR p.proname = 'admin_set_staff_website_access'))) AS x;

-- The helper W2 adds: who owns it and who may run it.
SELECT 'w2_helper', jsonb_build_object('exists', p.oid IS NOT NULL, 'owner', pg_get_userbyid(p.proowner)::text,
  'security_definer', p.prosecdef,
  'editor', has_function_privilege('braunwork_website_editor', p.oid, 'EXECUTE'),
  'publisher', has_function_privilege('braunwork_website_publisher', p.oid, 'EXECUTE'),
  'access_admin', has_function_privilege('braunwork_website_access_admin', p.oid, 'EXECUTE'),
  'service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'),
  'anon', has_function_privilege('anon', p.oid, 'EXECUTE'),
  'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  FROM (SELECT 1) AS one
  LEFT JOIN pg_proc AS p ON p.oid = to_regprocedure('braunwork_private.website_validate_fields(jsonb, jsonb)');

-- The owner roles must not be able to add objects to schema public (the
-- change gives them that for a moment and takes it away again).
SELECT 'w2_schema_create', jsonb_object_agg(r.rolname, has_schema_privilege(r.rolname, 'public', 'CREATE') ORDER BY r.rolname)
  FROM pg_roles AS r WHERE r.rolname LIKE 'braunwork\_website\_%';

-- Guard triggers per table and state (A = always on).
SELECT 'w2_triggers', jsonb_object_agg(x.k, x.n ORDER BY x.k) FROM (
  SELECT n.nspname || '.' || c.relname || ':' || t.tgenabled::text AS k, count(*) AS n
    FROM pg_trigger AS t JOIN pg_class AS c ON c.oid = t.tgrelid JOIN pg_namespace AS n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal
     AND ((n.nspname = 'braunwork_private' AND c.relname LIKE 'website\_%') OR (n.nspname = 'public' AND c.relname = 'staff_profiles'))
   GROUP BY 1) AS x;

-- The rules that list the allowed documents: how many of the
-- document names each of them contains.
SELECT 'w2_doc_lists', jsonb_object_agg(x.name, x.n ORDER BY x.name) FROM (
  SELECT c.relname || '.' || con.conname AS name,
         (SELECT count(*) FROM unnest(ARRAY['contact', 'footer', 'home', 'about', 'services', 'materials', 'process', 'reviews', 'photos']) AS k
           WHERE pg_get_constraintdef(con.oid) LIKE '%''' || k || '''%') AS n
    FROM pg_constraint AS con JOIN pg_class AS c ON c.oid = con.conrelid JOIN pg_namespace AS n ON n.oid = c.relnamespace
   WHERE n.nspname = 'braunwork_private' AND c.relname LIKE 'website\_%' AND con.contype = 'c'
     AND pg_get_constraintdef(con.oid) LIKE '%''contact''%') AS x;

ROLLBACK;
