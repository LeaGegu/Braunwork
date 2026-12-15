-- P2: the public side of a project (Website tab and public Portfolio)
-- Written 2026-12-15. PROPOSED: needs the owner's approval before it runs on
-- the shared database (tools/shared-db/apply.mjs, phases P12 and P13).
-- Never run by the application. One transaction; a dry run changes the last
-- line to ROLLBACK.
--
-- It only ADDS things. No existing column, row, function, policy or grant is
-- changed. One trigger is added to the existing table public.project_photos
-- (see 4); public.projects and public.staff_profiles are only referenced.
--
-- The idea: the internal project record (public.projects) stays internal.
-- What visitors may see is a small record of its own per project.
--
-- What it adds
--   1. public.project_website: the DRAFT of a project's public side (title,
--      description, category, general location, year, the chosen photos and
--      the cover photo), one row per project. Never public.
--   2. public.project_published: the PUBLISHED copy, one row per published
--      project, under a public address part (slug). A row exists only while
--      the project is published; unpublishing deletes the row and nothing
--      else. This is the only thing the public website reads.
--   3. Row-level security, enabled and forced, on both tables:
--        read the draft and the published copy:  every active staff member
--        save the draft:        administrators and project editors
--        publish, unpublish:    administrators only
--        the public website:    the backend reads slug, content and
--                               published_at of project_published with the
--                               service role (those three columns only)
--      anon and braunwork_function_owner get nothing. The service role gets
--      nothing on the draft, and still nothing on the internal project
--      tables.
--   4. Three trigger functions in braunwork_private:
--        project_website_stamp     checks the draft's shape; who and when
--        project_website_publish   only the saved draft can be published,
--                                  and only when it has a title, at least
--                                  one photo of this project and a cover
--        project_website_photo_guard (on public.project_photos, BEFORE
--                                  DELETE) a photo that is shown on the
--                                  website cannot be removed
--
-- The photo files stay where they are: in the PRIVATE bucket
-- "project-photos". The backend hands a photo to a visitor only while a
-- published copy names it.

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- Preflight: the expected starting state, or nothing happens.
-- ---------------------------------------------------------------------------
DO $pre$
BEGIN
  IF to_regclass('public.projects') IS NULL OR to_regclass('public.project_photos') IS NULL
     OR to_regclass('public.project_editors') IS NULL THEN
    RAISE EXCEPTION 'P2 preflight failed: Projects (P1) is not applied here.';
  END IF;
  IF to_regclass('public.project_website') IS NOT NULL OR to_regclass('public.project_published') IS NOT NULL THEN
    RAISE EXCEPTION 'P2 preflight failed: the project website side is already applied (a table exists).';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
              WHERE n.nspname = 'braunwork_private' AND p.proname LIKE 'project\_website\_%') THEN
    RAISE EXCEPTION 'P2 preflight failed: a braunwork_private.project_website_* function already exists.';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'P2 preflight failed: auth.uid() is missing.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION 'P2 preflight failed: the API roles are missing.';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t
       WHERE t.tgrelid = 'public.project_photos'::regclass AND NOT t.tgisinternal) <> 2 THEN
    RAISE EXCEPTION 'P2 preflight failed: public.project_photos does not have exactly its two P1 triggers.';
  END IF;
END
$pre$;

-- ---------------------------------------------------------------------------
-- 1. The draft of a project's public side
-- ---------------------------------------------------------------------------
CREATE TABLE public.project_website (
  project_id  uuid PRIMARY KEY REFERENCES public.projects (id) ON DELETE RESTRICT,
  content     jsonb NOT NULL,
  created_by  uuid,
  updated_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.project_website IS
  'Draft of a project''s public side (Website tab). Never public; see project_published.';

-- ---------------------------------------------------------------------------
-- 2. The published copy (exists only while the project is published)
-- ---------------------------------------------------------------------------
CREATE TABLE public.project_published (
  project_id    uuid PRIMARY KEY REFERENCES public.project_website (project_id) ON DELETE RESTRICT,
  slug          text NOT NULL,
  content       jsonb NOT NULL,
  published_by  uuid,
  published_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_published_slug_key UNIQUE (slug),
  CONSTRAINT project_published_slug_check CHECK (
    slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 1 AND 80)
);
COMMENT ON TABLE public.project_published IS
  'Published copy of a project''s public side. The only project data the public website reads.';

-- ---------------------------------------------------------------------------
-- 3. Trigger functions. They run with the rights of the person making the
--    change (SECURITY INVOKER) and call nothing else in braunwork_private.
-- ---------------------------------------------------------------------------
CREATE FUNCTION braunwork_private.project_website_stamp()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  c jsonb := NEW.content;
  v_ok boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
    NEW.updated_by := NEW.created_by;
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := NEW.created_at;
  ELSE
    NEW.project_id := OLD.project_id;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.updated_by := auth.uid();
    NEW.updated_at := pg_catalog.clock_timestamp();
  END IF;

  -- The shape of the public side: exactly these seven fields.
  v_ok := c IS NOT NULL
    AND pg_catalog.jsonb_typeof(c) = 'object'
    AND (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(c)) = 7
    AND c ?& ARRAY['title', 'description', 'category', 'location', 'year', 'cover_photo_id', 'photo_ids']
    AND pg_catalog.jsonb_typeof(c -> 'title') = 'string'
    AND pg_catalog.jsonb_typeof(c -> 'description') = 'string'
    AND pg_catalog.jsonb_typeof(c -> 'category') = 'string'
    AND pg_catalog.jsonb_typeof(c -> 'location') = 'string'
    AND pg_catalog.jsonb_typeof(c -> 'year') IN ('number', 'null')
    AND pg_catalog.jsonb_typeof(c -> 'cover_photo_id') IN ('string', 'null')
    AND pg_catalog.jsonb_typeof(c -> 'photo_ids') = 'array';
  IF v_ok THEN
    v_ok := (c ->> 'title') = pg_catalog.btrim(c ->> 'title')
      AND pg_catalog.char_length(c ->> 'title') <= 160
      AND (c ->> 'title') !~ '[[:cntrl:]]'
      AND pg_catalog.char_length(c ->> 'description') <= 4000
      AND pg_catalog.translate(c ->> 'description', E'\n\t', '') !~ '[[:cntrl:]]'
      AND (c ->> 'category') ~ '^([a-z][a-z_]{1,39})?$'
      AND (c ->> 'location') = pg_catalog.btrim(c ->> 'location')
      AND pg_catalog.char_length(c ->> 'location') <= 200
      AND (c ->> 'location') !~ '[[:cntrl:]]'
      AND (pg_catalog.jsonb_typeof(c -> 'year') = 'null'
           OR ((c ->> 'year') ~ '^[0-9]{4}$' AND (c ->> 'year')::integer BETWEEN 1900 AND 2100))
      AND (pg_catalog.jsonb_typeof(c -> 'cover_photo_id') = 'null'
           OR (c ->> 'cover_photo_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      AND pg_catalog.jsonb_array_length(c -> 'photo_ids') <= 30
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(c -> 'photo_ids') AS e(item)
                       WHERE pg_catalog.jsonb_typeof(e.item) <> 'string'
                          OR (e.item #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      AND (SELECT pg_catalog.count(DISTINCT e.item) FROM pg_catalog.jsonb_array_elements(c -> 'photo_ids') AS e(item))
          = pg_catalog.jsonb_array_length(c -> 'photo_ids')
      AND (pg_catalog.jsonb_typeof(c -> 'cover_photo_id') = 'null'
           OR (c -> 'photo_ids') @> pg_catalog.jsonb_build_array(c -> 'cover_photo_id'));
  END IF;
  IF NOT COALESCE(v_ok, false) THEN
    RAISE EXCEPTION 'The website details of the project are invalid.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION braunwork_private.project_website_publish()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  d jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- The address of a published project does not change while it is public.
    NEW.project_id := OLD.project_id;
    NEW.slug := OLD.slug;
  END IF;
  NEW.published_by := auth.uid();
  NEW.published_at := pg_catalog.clock_timestamp();

  SELECT w.content INTO d FROM public.project_website AS w WHERE w.project_id = NEW.project_id;
  IF d IS NULL OR NEW.content IS DISTINCT FROM d THEN
    RAISE EXCEPTION 'Only the saved draft of a project can be published.' USING ERRCODE = 'BWPDR';
  END IF;
  IF (d ->> 'title') = ''
     OR pg_catalog.jsonb_typeof(d -> 'cover_photo_id') = 'null'
     OR pg_catalog.jsonb_array_length(d -> 'photo_ids') = 0
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements_text(d -> 'photo_ids') AS e(id)
                 WHERE NOT EXISTS (SELECT 1 FROM public.project_photos AS p
                                    WHERE p.project_id = NEW.project_id AND p.id = e.id::uuid)) THEN
    RAISE EXCEPTION 'A published project needs a title, at least one of its own photos and a cover photo.'
      USING ERRCODE = 'BWPRQ';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION braunwork_private.project_website_photo_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.project_published AS pp
              WHERE pp.project_id = OLD.project_id
                AND (pp.content -> 'photo_ids') @> pg_catalog.jsonb_build_array(OLD.id::text)) THEN
    RAISE EXCEPTION 'This photo is shown on the website.' USING ERRCODE = 'BWPUB';
  END IF;
  RETURN OLD;
END
$$;

REVOKE ALL ON FUNCTION braunwork_private.project_website_stamp() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.project_website_publish() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.project_website_photo_guard() FROM PUBLIC;

CREATE TRIGGER project_website_stamp BEFORE INSERT OR UPDATE ON public.project_website
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.project_website_stamp();
CREATE TRIGGER project_published_publish BEFORE INSERT OR UPDATE ON public.project_published
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.project_website_publish();
CREATE TRIGGER project_photos_website_guard BEFORE DELETE ON public.project_photos
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.project_website_photo_guard();

-- ---------------------------------------------------------------------------
-- 4. Row-level security and grants
-- ---------------------------------------------------------------------------
ALTER TABLE public.project_website ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_website FORCE ROW LEVEL SECURITY;
ALTER TABLE public.project_published ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_published FORCE ROW LEVEL SECURITY;

CREATE POLICY "Active staff can view project website drafts" ON public.project_website
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true));

CREATE POLICY "Project managers can start project website drafts" ON public.project_website
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin'
                              OR EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id))));

CREATE POLICY "Project managers can save project website drafts" ON public.project_website
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin'
                         OR EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id))))
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin'
                              OR EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id))));

CREATE POLICY "Active staff can view published projects" ON public.project_published
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true));

CREATE POLICY "The public website reads published projects" ON public.project_published
  FOR SELECT TO service_role
  USING (true);

CREATE POLICY "Administrators can publish projects" ON public.project_published
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true AND sp.role = 'admin'));

CREATE POLICY "Administrators can publish project changes" ON public.project_published
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true AND sp.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true AND sp.role = 'admin'));

CREATE POLICY "Administrators can unpublish projects" ON public.project_published
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true AND sp.role = 'admin'));

-- Explicit, narrow grants (the database grants nothing by default).
REVOKE ALL ON TABLE public.project_website FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.project_published FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.project_website TO authenticated;
GRANT INSERT (project_id, content) ON TABLE public.project_website TO authenticated;
GRANT UPDATE (content) ON TABLE public.project_website TO authenticated;

GRANT SELECT, DELETE ON TABLE public.project_published TO authenticated;
GRANT INSERT (project_id, slug, content) ON TABLE public.project_published TO authenticated;
GRANT UPDATE (content) ON TABLE public.project_published TO authenticated;

-- The public website (through the backend): the public copy only.
GRANT SELECT (slug, content, published_at) ON TABLE public.project_published TO service_role;

-- ---------------------------------------------------------------------------
-- Post-checks: the result is exactly as designed, or everything is undone.
-- ---------------------------------------------------------------------------
DO $post$
DECLARE
  v_count integer;
BEGIN
  IF (SELECT pg_catalog.count(*) FROM public.project_website) <> 0
     OR (SELECT pg_catalog.count(*) FROM public.project_published) <> 0 THEN
    RAISE EXCEPTION 'P2 post-check failed: the new tables are not empty.';
  END IF;
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_class AS c
   WHERE c.oid IN ('public.project_website'::regclass, 'public.project_published'::regclass)
     AND c.relrowsecurity AND c.relforcerowsecurity;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'P2 post-check failed: row-level security is not enabled and forced on the two tables.';
  END IF;
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_policy AS p
   WHERE p.polrelid IN ('public.project_website'::regclass, 'public.project_published'::regclass);
  IF v_count <> 8 THEN
    RAISE EXCEPTION 'P2 post-check failed: % policies, expected 8.', v_count;
  END IF;
  -- Every policy is for signed-in staff, except the one read rule of the public copy.
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_policy AS p
   WHERE p.polrelid IN ('public.project_website'::regclass, 'public.project_published'::regclass)
     AND p.polroles <> ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')];
  IF v_count <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS p
                     WHERE p.polrelid = 'public.project_published'::regclass AND p.polcmd = 'r'
                       AND p.polroles = ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'service_role')]) THEN
    RAISE EXCEPTION 'P2 post-check failed: the policies are not for the designed roles.';
  END IF;
  -- anon and braunwork_function_owner: nothing on either table. service_role: nothing on the draft.
  IF EXISTS (
    SELECT 1
      FROM (VALUES ('anon', 'public.project_website'), ('anon', 'public.project_published'),
                   ('braunwork_function_owner', 'public.project_website'), ('braunwork_function_owner', 'public.project_published'),
                   ('service_role', 'public.project_website')) AS r(name, tbl)
      JOIN pg_catalog.pg_roles AS pr ON pr.rolname = r.name
     CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) AS x(priv)
     WHERE pg_catalog.has_table_privilege(r.name, r.tbl, x.priv)
        OR pg_catalog.has_any_column_privilege(r.name, r.tbl, 'SELECT, INSERT, UPDATE')) THEN
    RAISE EXCEPTION 'P2 post-check failed: anon, braunwork_function_owner or service_role has a privilege it must not have.';
  END IF;
  -- service_role on the public copy: reads three columns, nothing else.
  IF pg_catalog.has_table_privilege('service_role', 'public.project_published', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'public.project_published', 'INSERT')
     OR pg_catalog.has_table_privilege('service_role', 'public.project_published', 'UPDATE')
     OR pg_catalog.has_table_privilege('service_role', 'public.project_published', 'DELETE')
     OR pg_catalog.has_table_privilege('service_role', 'public.project_published', 'TRUNCATE')
     OR pg_catalog.has_any_column_privilege('service_role', 'public.project_published', 'INSERT, UPDATE')
     OR NOT pg_catalog.has_column_privilege('service_role', 'public.project_published', 'slug', 'SELECT')
     OR NOT pg_catalog.has_column_privilege('service_role', 'public.project_published', 'content', 'SELECT')
     OR NOT pg_catalog.has_column_privilege('service_role', 'public.project_published', 'published_at', 'SELECT')
     OR pg_catalog.has_column_privilege('service_role', 'public.project_published', 'project_id', 'SELECT')
     OR pg_catalog.has_column_privilege('service_role', 'public.project_published', 'published_by', 'SELECT') THEN
    RAISE EXCEPTION 'P2 post-check failed: the service role''s rights on public.project_published are not as designed.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.project_website', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_website', 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_website', 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_website', 'UPDATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_website', 'TRUNCATE')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.project_website', 'project_id', 'INSERT')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.project_website', 'content', 'INSERT')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.project_website', 'content', 'UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.project_website', 'project_id', 'UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.project_website', 'updated_by', 'INSERT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.project_website', 'updated_at', 'UPDATE') THEN
    RAISE EXCEPTION 'P2 post-check failed: the grants on public.project_website are not as designed.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.project_published', 'SELECT')
     OR NOT pg_catalog.has_table_privilege('authenticated', 'public.project_published', 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_published', 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_published', 'UPDATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_published', 'TRUNCATE')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.project_published', 'slug', 'INSERT')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.project_published', 'content', 'UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.project_published', 'slug', 'UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.project_published', 'published_by', 'INSERT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.project_published', 'published_at', 'UPDATE') THEN
    RAISE EXCEPTION 'P2 post-check failed: the grants on public.project_published are not as designed.';
  END IF;
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_trigger AS t
   WHERE t.tgrelid IN ('public.project_website'::regclass, 'public.project_published'::regclass) AND NOT t.tgisinternal;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'P2 post-check failed: % triggers on the two tables, expected 2.', v_count;
  END IF;
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_trigger AS t
   WHERE t.tgrelid = 'public.project_photos'::regclass AND NOT t.tgisinternal;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'P2 post-check failed: % triggers on public.project_photos, expected 3.', v_count;
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
       WHERE n.nspname = 'braunwork_private' AND p.proname LIKE 'project\_website\_%') <> 3
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'braunwork_private' AND p.proname LIKE 'project\_website\_%' AND p.prosecdef) THEN
    RAISE EXCEPTION 'P2 post-check failed: the trigger functions are not as designed.';
  END IF;
  -- The internal tables are still closed to the service role and to anon.
  IF pg_catalog.has_table_privilege('service_role', 'public.projects', 'SELECT')
     OR pg_catalog.has_any_column_privilege('service_role', 'public.projects', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'public.project_photos', 'SELECT')
     OR pg_catalog.has_any_column_privilege('service_role', 'public.project_photos', 'SELECT')
     OR pg_catalog.has_table_privilege('anon', 'public.projects', 'SELECT')
     OR pg_catalog.has_table_privilege('anon', 'public.project_photos', 'SELECT') THEN
    RAISE EXCEPTION 'P2 post-check failed: the internal project tables are no longer closed.';
  END IF;
END
$post$;

-- Tell the API layer (PostgREST) about the new tables when this commits.
NOTIFY pgrst, 'reload schema';

COMMIT;   -- ROLLBACK; for a dry run
