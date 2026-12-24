-- Shared database stage: read-only snapshot around the project film change
-- (P5: a project's film on its public side; written 2026-12-24). The runner
-- takes it right before and right after backend/sql/p5_project_films.sql
-- and compares the two (filmsReadiness and judgeFilms in apply.mjs). Works
-- with and without P5. The queries of sql/journey_notes_snapshot.sql, with
-- the new table public.project_videos taken out of the fingerprint of the
-- other tables and described on its own. Output: "key|json" lines: object
-- names, counts and hashes only, no content. READ ONLY; ROLLBACK.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

-- The one function P5 replaces (the check of a project's website draft):
-- owner, rights, settings, who may call it, which triggers use it, and a
-- hash of its text.
SELECT 'f_function', jsonb_build_object('count', count(*),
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
SELECT 'f_other_functions', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, p.proname,
  oidvectortypes(p.proargtypes), pg_get_userbyid(p.proowner), coalesce(p.proacl::text, ''), p.prosecdef, coalesce(p.proconfig::text, ''), md5(p.prosrc)),
  E'\n' ORDER BY n.nspname, p.proname, oidvectortypes(p.proargtypes)), '')))
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'braunwork_private') AND p.oid IS DISTINCT FROM to_regprocedure('braunwork_private.project_website_stamp()');

-- Every OTHER table of the two schemas (all of them but the new film
-- table): columns, owner, grants, row-level security, policies, triggers
-- (with the function each one runs) and constraints, as one fingerprint.
-- The link from the film table to the projects lives on the film table;
-- the triggers PostgreSQL adds for it on public.projects are internal and
-- not part of this fingerprint.
SELECT 'f_other_tables', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', n.nspname, c.relname,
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
 WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r' AND NOT (n.nspname = 'public' AND c.relname = 'project_videos');

-- The film table itself (null while it does not exist): owner (and the
-- owner of the photo list next to it), row-level security, columns with
-- their defaults, constraints, indexes, triggers, comment, Realtime.
SELECT 'f_film_table', CASE WHEN to_regclass('public.project_videos') IS NULL THEN 'null'::jsonb ELSE jsonb_build_object(
  'owner', pg_get_userbyid(c.relowner)::text,
  'photos_owner', (SELECT pg_get_userbyid(pc.relowner)::text FROM pg_class AS pc WHERE pc.oid = to_regclass('public.project_photos')),
  'rls', c.relrowsecurity, 'forced', c.relforcerowsecurity,
  'columns', (SELECT jsonb_agg(concat_ws(' ', a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, coalesce(pg_get_expr(d.adbin, d.adrelid), '-')) ORDER BY a.attnum)
                FROM pg_attribute AS a LEFT JOIN pg_attrdef AS d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
               WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  'constraints', (SELECT jsonb_agg(con.conname || ' ' || CASE WHEN con.contype = 'f' THEN 'FOREIGN KEY' ELSE pg_get_constraintdef(con.oid) END ORDER BY con.conname)
                    FROM pg_constraint AS con WHERE con.conrelid = c.oid),
  'link', (SELECT jsonb_build_object('to', rn.nspname || '.' || rc.relname, 'on_delete', con.confdeltype::text, 'validated', con.convalidated,
                    'columns', (SELECT jsonb_agg(a.attname ORDER BY a.attnum) FROM pg_attribute AS a WHERE a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)),
                    'to_columns', (SELECT jsonb_agg(a.attname ORDER BY a.attnum) FROM pg_attribute AS a WHERE a.attrelid = con.confrelid AND a.attnum = ANY (con.confkey)))
             FROM pg_constraint AS con JOIN pg_class AS rc ON rc.oid = con.confrelid JOIN pg_namespace AS rn ON rn.oid = rc.relnamespace
            WHERE con.conrelid = c.oid AND con.contype = 'f'),
  'indexes', (SELECT jsonb_agg(pg_get_indexdef(i.indexrelid) ORDER BY pg_get_indexdef(i.indexrelid)) FROM pg_index AS i WHERE i.indrelid = c.oid),
  'triggers', (SELECT count(*) FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal),
  'comment', obj_description(c.oid, 'pg_class') IS NOT NULL,
  'realtime', (SELECT count(*) FROM pg_publication_tables AS pt WHERE pt.schemaname = 'public' AND pt.tablename = 'project_videos'))
  END
  FROM (SELECT 1) AS one LEFT JOIN pg_class AS c ON c.oid = to_regclass('public.project_videos');

-- Its policies: which action, for which roles, and whether the rule is the
-- very rule of its counterpart on the photo list.
SELECT 'f_film_policies', coalesce(jsonb_agg(jsonb_build_object('name', p.polname, 'cmd', p.polcmd::text, 'permissive', p.polpermissive,
  'roles', (SELECT coalesce(jsonb_agg(r.rolname ORDER BY r.rolname), '["PUBLIC"]'::jsonb) FROM pg_roles AS r WHERE r.oid = ANY (p.polroles)),
  'has_using', p.polqual IS NOT NULL, 'has_check', p.polwithcheck IS NOT NULL,
  'same_as_photos', EXISTS (SELECT 1 FROM pg_policy AS ph WHERE ph.polrelid = to_regclass('public.project_photos') AND ph.polcmd = p.polcmd
                              AND pg_get_expr(ph.polqual, ph.polrelid) IS NOT DISTINCT FROM pg_get_expr(p.polqual, p.polrelid)
                              AND pg_get_expr(ph.polwithcheck, ph.polrelid) IS NOT DISTINCT FROM pg_get_expr(p.polwithcheck, p.polrelid)))
  ORDER BY p.polname), '[]'::jsonb)
  FROM pg_policy AS p WHERE p.polrelid = to_regclass('public.project_videos');

-- What each API role may do with it: whole-table rights, and the columns it
-- may read, fill in or change; and anything granted to everyone (PUBLIC).
SELECT 'f_film_grants', coalesce(jsonb_object_agg(r.rolname, jsonb_build_object(
    'table', (SELECT coalesce(jsonb_agg(p.priv ORDER BY p.priv), '[]'::jsonb)
                FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
               WHERE has_table_privilege(r.oid, c.oid, p.priv)),
    'select_columns', (SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attnum), '[]'::jsonb) FROM pg_attribute AS a
                        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege(r.oid, c.oid, a.attnum, 'SELECT')),
    'insert_columns', (SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attnum), '[]'::jsonb) FROM pg_attribute AS a
                        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege(r.oid, c.oid, a.attnum, 'INSERT')),
    'update_columns', (SELECT coalesce(jsonb_agg(a.attname ORDER BY a.attnum), '[]'::jsonb) FROM pg_attribute AS a
                        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege(r.oid, c.oid, a.attnum, 'UPDATE')))
    ORDER BY r.rolname), '{}'::jsonb)
  FROM pg_roles AS r CROSS JOIN pg_class AS c
 WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'braunwork_function_owner') AND c.oid = to_regclass('public.project_videos');
SELECT 'f_film_acl', jsonb_build_object('public', count(*) FILTER (WHERE a.grantee = 0),
  'others', count(*) FILTER (WHERE a.grantee <> 0 AND a.grantee <> c.relowner AND a.grantee <> 'authenticated'::regrole))
  FROM pg_class AS c, LATERAL aclexplode(c.relacl) AS a WHERE c.oid = to_regclass('public.project_videos');

-- Roles: their attributes, who is a member of what, and the rights on the
-- two schemas.
SELECT 'f_roles', jsonb_build_object('count', count(*), 'md5', md5(coalesce(string_agg(concat_ws('|', r.rolname, r.rolsuper, r.rolinherit, r.rolcreaterole,
  r.rolcreatedb, r.rolcanlogin, r.rolreplication, r.rolbypassrls), E'\n' ORDER BY r.rolname), ''))) FROM pg_roles AS r;
SELECT 'f_memberships', jsonb_build_object('md5', md5(coalesce(string_agg(concat_ws('|', r.rolname, m.rolname, g.rolname, am.admin_option, am.inherit_option, am.set_option),
  E'\n' ORDER BY r.rolname, m.rolname, g.rolname), '')), 'count', count(*))
  FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member JOIN pg_roles AS g ON g.oid = am.grantor;
SELECT 'f_schema_rights', jsonb_object_agg(n.nspname, coalesce(n.nspacl::text, '') ORDER BY n.nspname)
  FROM pg_namespace AS n WHERE n.nspname IN ('public', 'braunwork_private');

-- The website drafts and published copies of projects: how many there are,
-- how many have a film, and how many have exactly the fields the rules
-- allow (the seven, and optionally the journey and the film).
SELECT 'f_rows', jsonb_build_object('drafts', (SELECT count(*) FROM public.project_website), 'published', (SELECT count(*) FROM public.project_published),
  'films', CASE WHEN to_regclass('public.project_videos') IS NULL THEN NULL
    ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public.project_videos', false, true, '')))[1]::text::bigint END);
SELECT 'f_uses', jsonb_build_object('drafts', (SELECT count(*) FROM public.project_website AS w WHERE w.content ? 'video'),
  'published', (SELECT count(*) FROM public.project_published AS p WHERE p.content ? 'video'));
SELECT 'f_shapes', jsonb_build_object(
  'drafts', (SELECT count(*) FROM public.project_website AS w
              WHERE jsonb_typeof(w.content) = 'object' AND w.content ?& ARRAY['title', 'description', 'category', 'location', 'year', 'cover_photo_id', 'photo_ids']
                AND (SELECT count(*) FROM jsonb_object_keys(w.content))
                    = 7 + CASE WHEN w.content ? 'journey' THEN 1 ELSE 0 END + CASE WHEN w.content ? 'video' THEN 1 ELSE 0 END),
  'published', (SELECT count(*) FROM public.project_published AS p
              WHERE jsonb_typeof(p.content) = 'object' AND p.content ?& ARRAY['title', 'description', 'category', 'location', 'year', 'cover_photo_id', 'photo_ids']
                AND (SELECT count(*) FROM jsonb_object_keys(p.content))
                    = 7 + CASE WHEN p.content ? 'journey' THEN 1 ELSE 0 END + CASE WHEN p.content ? 'video' THEN 1 ELSE 0 END));

-- Nothing of a self-test is left (the temporary table of this change or of
-- the two before it).
SELECT 'f_leftovers', jsonb_build_object('count', count(*)) FROM pg_class AS c WHERE c.relname IN ('p3_selftest', 'p4_selftest', 'p5_selftest');

-- Every stored row of every table of the two schemas, per table, as a
-- count and a hash. Hashes only, never a value. People may be working
-- while this runs, so a difference is evidence to look at, not proof of a
-- fault: the change itself writes no row.
SELECT 'f_data', coalesce(jsonb_object_agg(x.name, jsonb_build_object('rows', x.n, 'md5', x.h) ORDER BY x.name), '{}'::jsonb) FROM (
  SELECT n.nspname || '.' || c.relname AS name,
         (xpath('/row/n/text()', y.xml))[1]::text::bigint AS n, (xpath('/row/h/text()', y.xml))[1]::text AS h
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace,
         LATERAL (SELECT query_to_xml(format('SELECT count(*) AS n, md5(coalesce(string_agg(md5(r.j::text), '''' ORDER BY md5(r.j::text)), '''')) AS h'
           || ' FROM (SELECT to_jsonb(t) AS j FROM %I.%I AS t) AS r', n.nspname, c.relname), false, true, '') AS xml) AS y
   WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r') AS x;

ROLLBACK;
