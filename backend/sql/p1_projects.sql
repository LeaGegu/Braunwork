-- P1: Projects (internal project management)
-- Written 2026-12-14. PROPOSED: needs the owner's approval before it runs on
-- the shared database (tools/shared-db/apply.mjs, phases P10 and P11).
-- Never run by the application. One transaction; a dry run changes the last
-- line to ROLLBACK.
--
-- It only ADDS things. No existing table, column, row, function, trigger,
-- policy or grant is changed (public.staff_profiles is only referenced).
--
-- What it adds
--   1. public.projects: one row per project (internal information only).
--   2. public.project_photos: one row per uploaded project photo. The file
--      itself lives in the PRIVATE Storage bucket "project-photos" as
--      <id>.webp, written and read only by the backend.
--   3. public.project_editors: the staff members who may create and edit
--      projects and their photos (one row each). Administrators always may
--      and need no row. Only administrators can add or remove a row.
--   4. Four small trigger functions in braunwork_private (who and when;
--      a limit of 60 photos per project).
--   5. Row-level security, enabled and forced, on the three tables:
--        read projects and photos:  every active staff member
--        create, edit, add or remove a photo:
--                                   administrators and project editors
--        delete a project:          nobody (use the status Cancelled)
--        project_editors:           administrators read, add and remove;
--                                   a staff member reads their own row
--      anon, service_role and braunwork_function_owner get nothing.
--
-- The backend reaches these tables only with the signed-in person's own
-- token, so these rules decide, not the backend alone.
--
-- Not public: nothing here is readable by the public website. Showing a
-- project publicly (Website tab, Portfolio) will be a later, separately
-- approved change that builds on these same project records; nothing here
-- becomes public by itself.

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- Preflight: the expected starting state, or nothing happens.
-- ---------------------------------------------------------------------------
DO $pre$
BEGIN
  IF to_regclass('public.staff_profiles') IS NULL THEN
    RAISE EXCEPTION 'P1 preflight failed: public.staff_profiles is missing.';
  END IF;
  IF to_regnamespace('braunwork_private') IS NULL THEN
    RAISE EXCEPTION 'P1 preflight failed: schema braunwork_private is missing.';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'P1 preflight failed: auth.uid() is missing.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION 'P1 preflight failed: the API roles are missing.';
  END IF;
  IF to_regclass('public.projects') IS NOT NULL OR to_regclass('public.project_photos') IS NOT NULL
     OR to_regclass('public.project_editors') IS NOT NULL THEN
    RAISE EXCEPTION 'P1 preflight failed: Projects is already applied (a project table exists).';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
              WHERE n.nspname = 'braunwork_private' AND p.proname LIKE 'projects\_%') THEN
    RAISE EXCEPTION 'P1 preflight failed: a braunwork_private.projects_* function already exists.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.staff_profiles', 'SELECT') THEN
    RAISE EXCEPTION 'P1 preflight failed: authenticated cannot read its own staff profile.';
  END IF;
END
$pre$;

-- ---------------------------------------------------------------------------
-- 1. Projects
-- ---------------------------------------------------------------------------
CREATE TABLE public.projects (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                      text NOT NULL,
  project_type              text NOT NULL,
  location                  text NOT NULL DEFAULT '',
  status                    text NOT NULL DEFAULT 'planning',
  start_date                date,
  expected_completion_date  date,
  actual_completion_date    date,
  description               text NOT NULL DEFAULT '',
  internal_notes            text NOT NULL DEFAULT '',
  created_by                uuid,
  updated_by                uuid,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT projects_name_check CHECK (
    name = btrim(name) AND char_length(name) BETWEEN 1 AND 160 AND name !~ '[[:cntrl:]]'),
  CONSTRAINT projects_type_check CHECK (project_type ~ '^[a-z][a-z_]{1,39}$'),
  CONSTRAINT projects_location_check CHECK (
    location = btrim(location) AND char_length(location) <= 200 AND location !~ '[[:cntrl:]]'),
  CONSTRAINT projects_status_check CHECK (
    status IN ('planning', 'ongoing', 'on_hold', 'completed', 'cancelled')),
  CONSTRAINT projects_description_check CHECK (
    char_length(description) <= 4000 AND translate(description, E'\n\t', '') !~ '[[:cntrl:]]'),
  CONSTRAINT projects_internal_notes_check CHECK (
    char_length(internal_notes) <= 8000 AND translate(internal_notes, E'\n\t', '') !~ '[[:cntrl:]]'),
  CONSTRAINT projects_expected_after_start_check CHECK (
    start_date IS NULL OR expected_completion_date IS NULL OR expected_completion_date >= start_date),
  CONSTRAINT projects_actual_after_start_check CHECK (
    start_date IS NULL OR actual_completion_date IS NULL OR actual_completion_date >= start_date)
);
COMMENT ON TABLE public.projects IS
  'Internal project records (Projects page). Nothing in this table is public.';
COMMENT ON COLUMN public.projects.internal_notes IS 'Staff only. Never shown outside the admin.';
COMMENT ON COLUMN public.projects.created_by IS 'Staff profile id of the creator (set by trigger).';

CREATE INDEX projects_status_idx ON public.projects (status);
CREATE INDEX projects_updated_at_idx ON public.projects (updated_at DESC);

-- ---------------------------------------------------------------------------
-- 2. Project photos (the files are in private Storage; this is the list)
-- ---------------------------------------------------------------------------
CREATE TABLE public.project_photos (
  id          uuid PRIMARY KEY,
  project_id  uuid NOT NULL REFERENCES public.projects (id) ON DELETE RESTRICT,
  width       integer NOT NULL,
  height      integer NOT NULL,
  bytes       integer NOT NULL,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_photos_size_check CHECK (
    width BETWEEN 1 AND 20000 AND height BETWEEN 1 AND 20000 AND bytes BETWEEN 1 AND 20971520)
);
COMMENT ON TABLE public.project_photos IS
  'Uploaded project photos (internal). The file is <id>.webp in the private bucket project-photos.';

CREATE INDEX project_photos_project_idx ON public.project_photos (project_id, created_at);

-- ---------------------------------------------------------------------------
-- 3. Who may create and edit (administrators always may, without a row)
-- ---------------------------------------------------------------------------
CREATE TABLE public.project_editors (
  staff_id    uuid PRIMARY KEY REFERENCES public.staff_profiles (id) ON DELETE CASCADE,
  granted_by  uuid,
  granted_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.project_editors IS
  'Staff members who may create and edit projects and their photos. Administrators always may.';

-- ---------------------------------------------------------------------------
-- 4. Trigger functions (who and when; photo limit). They run with the
--    caller's rights and use nothing from braunwork_private.
-- ---------------------------------------------------------------------------
CREATE FUNCTION braunwork_private.projects_stamp()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
    NEW.updated_by := NEW.created_by;
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := NEW.created_at;
  ELSE
    NEW.id := OLD.id;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.updated_by := auth.uid();
    NEW.updated_at := pg_catalog.clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION braunwork_private.projects_photo_stamp()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  NEW.created_by := auth.uid();
  NEW.created_at := pg_catalog.now();
  RETURN NEW;
END
$$;

-- A practical limit, not an exact one: two uploads at the very same moment
-- could both be counted before either is stored.
CREATE FUNCTION braunwork_private.projects_photo_limit()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF (SELECT pg_catalog.count(*) FROM public.project_photos AS p WHERE p.project_id = NEW.project_id) >= 60 THEN
    RAISE EXCEPTION 'A project can have at most 60 photos.' USING ERRCODE = 'BWP60';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION braunwork_private.projects_editor_stamp()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  NEW.granted_by := auth.uid();
  NEW.granted_at := pg_catalog.now();
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION braunwork_private.projects_stamp() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.projects_photo_stamp() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.projects_photo_limit() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.projects_editor_stamp() FROM PUBLIC;

CREATE TRIGGER projects_stamp BEFORE INSERT OR UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.projects_stamp();
CREATE TRIGGER project_photos_limit BEFORE INSERT ON public.project_photos
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.projects_photo_limit();
CREATE TRIGGER project_photos_stamp BEFORE INSERT ON public.project_photos
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.projects_photo_stamp();
CREATE TRIGGER project_editors_stamp BEFORE INSERT ON public.project_editors
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.projects_editor_stamp();

-- ---------------------------------------------------------------------------
-- 5. Row-level security and grants
-- ---------------------------------------------------------------------------
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects FORCE ROW LEVEL SECURITY;
ALTER TABLE public.project_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_photos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.project_editors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_editors FORCE ROW LEVEL SECURITY;

CREATE POLICY "Active staff can view projects" ON public.projects
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true));

CREATE POLICY "Project managers can create projects" ON public.projects
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin'
                              OR EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id))));

CREATE POLICY "Project managers can update projects" ON public.projects
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin'
                              OR EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id))))
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin'
                              OR EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id))));

CREATE POLICY "Active staff can view project photos" ON public.project_photos
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true));

CREATE POLICY "Project managers can add project photos" ON public.project_photos
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin'
                              OR EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id))));

CREATE POLICY "Project managers can remove project photos" ON public.project_photos
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin'
                              OR EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id))));

CREATE POLICY "Own project access or administrators" ON public.project_editors
  FOR SELECT TO authenticated
  USING (staff_id = auth.uid()
         OR EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                     WHERE sp.id = auth.uid() AND sp.is_active = true AND sp.role = 'admin'));

CREATE POLICY "Administrators can give project access" ON public.project_editors
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true AND sp.role = 'admin'));

CREATE POLICY "Administrators can remove project access" ON public.project_editors
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true AND sp.role = 'admin'));

-- Explicit, narrow grants (the database grants nothing by default).
REVOKE ALL ON TABLE public.projects FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.project_photos FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.project_editors FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.projects TO authenticated;
GRANT INSERT (name, project_type, location, status, start_date, expected_completion_date,
              actual_completion_date, description, internal_notes)
  ON TABLE public.projects TO authenticated;
GRANT UPDATE (name, project_type, location, status, start_date, expected_completion_date,
              actual_completion_date, description, internal_notes)
  ON TABLE public.projects TO authenticated;

GRANT SELECT, DELETE ON TABLE public.project_photos TO authenticated;
GRANT INSERT (id, project_id, width, height, bytes) ON TABLE public.project_photos TO authenticated;

GRANT SELECT, DELETE ON TABLE public.project_editors TO authenticated;
GRANT INSERT (staff_id) ON TABLE public.project_editors TO authenticated;

-- ---------------------------------------------------------------------------
-- Post-checks: the result is exactly as designed, or everything is undone.
-- ---------------------------------------------------------------------------
DO $post$
DECLARE
  v_count integer;
BEGIN
  IF (SELECT pg_catalog.count(*) FROM public.projects) <> 0
     OR (SELECT pg_catalog.count(*) FROM public.project_photos) <> 0
     OR (SELECT pg_catalog.count(*) FROM public.project_editors) <> 0 THEN
    RAISE EXCEPTION 'P1 post-check failed: the new tables are not empty.';
  END IF;
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_class AS c
   WHERE c.oid IN ('public.projects'::regclass, 'public.project_photos'::regclass, 'public.project_editors'::regclass)
     AND c.relrowsecurity AND c.relforcerowsecurity;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'P1 post-check failed: row-level security is not enabled and forced on the three tables.';
  END IF;
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_policy AS p
   WHERE p.polrelid IN ('public.projects'::regclass, 'public.project_photos'::regclass, 'public.project_editors'::regclass);
  IF v_count <> 9 THEN
    RAISE EXCEPTION 'P1 post-check failed: % policies, expected 9.', v_count;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS p
              WHERE p.polrelid IN ('public.projects'::regclass, 'public.project_photos'::regclass, 'public.project_editors'::regclass)
                AND p.polroles <> ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')]) THEN
    RAISE EXCEPTION 'P1 post-check failed: a policy is not limited to authenticated.';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM (VALUES ('anon'), ('service_role'), ('braunwork_function_owner')) AS r(name)
      JOIN pg_catalog.pg_roles AS pr ON pr.rolname = r.name
     CROSS JOIN (VALUES ('public.projects'), ('public.project_photos'), ('public.project_editors')) AS t(name)
     CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) AS x(priv)
     WHERE pg_catalog.has_table_privilege(r.name, t.name, x.priv)
        OR pg_catalog.has_any_column_privilege(r.name, t.name, 'SELECT, INSERT, UPDATE')) THEN
    RAISE EXCEPTION 'P1 post-check failed: anon, service_role or braunwork_function_owner has a privilege on the project tables.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.projects', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.projects', 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.projects', 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.projects', 'UPDATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.projects', 'TRUNCATE')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.projects', 'name', 'INSERT')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.projects', 'internal_notes', 'UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.projects', 'id', 'INSERT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.projects', 'id', 'UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.projects', 'created_by', 'INSERT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.projects', 'created_by', 'UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.projects', 'updated_at', 'UPDATE') THEN
    RAISE EXCEPTION 'P1 post-check failed: the grants on public.projects are not as designed.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.project_photos', 'SELECT')
     OR NOT pg_catalog.has_table_privilege('authenticated', 'public.project_photos', 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_photos', 'UPDATE')
     OR pg_catalog.has_any_column_privilege('authenticated', 'public.project_photos', 'UPDATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_photos', 'TRUNCATE')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.project_photos', 'project_id', 'INSERT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.project_photos', 'created_by', 'INSERT') THEN
    RAISE EXCEPTION 'P1 post-check failed: the grants on public.project_photos are not as designed.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.project_editors', 'SELECT')
     OR NOT pg_catalog.has_table_privilege('authenticated', 'public.project_editors', 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_editors', 'UPDATE')
     OR pg_catalog.has_any_column_privilege('authenticated', 'public.project_editors', 'UPDATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_editors', 'TRUNCATE')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.project_editors', 'staff_id', 'INSERT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.project_editors', 'granted_by', 'INSERT') THEN
    RAISE EXCEPTION 'P1 post-check failed: the grants on public.project_editors are not as designed.';
  END IF;
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_trigger AS t
   WHERE t.tgrelid IN ('public.projects'::regclass, 'public.project_photos'::regclass, 'public.project_editors'::regclass) AND NOT t.tgisinternal;
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'P1 post-check failed: % triggers, expected 4.', v_count;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
              WHERE n.nspname = 'braunwork_private' AND p.proname LIKE 'projects\_%' AND p.prosecdef) THEN
    RAISE EXCEPTION 'P1 post-check failed: a projects trigger function is SECURITY DEFINER.';
  END IF;
  -- Nothing of the staff table changed: same columns as before this script.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
              WHERE attrelid = 'public.staff_profiles'::regclass AND attname LIKE '%project%' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'P1 post-check failed: the staff table has a project column.';
  END IF;
END
$post$;

-- Tell the API layer (PostgREST) about the new tables when this commits.
NOTIFY pgrst, 'reload schema';

COMMIT;   -- ROLLBACK; for a dry run
