-- P1 rollback: takes Projects (backend/sql/p1_projects.sql) out again.
-- Written 2026-12-14. Never run by the application. Running it on the
-- shared database needs the owner's own approval, separately from P1.
--
-- It REFUSES to run while any project or project photo is stored: project
-- records are company data and this script never deletes them. (To take
-- Projects away from people without losing anything, switch the backend
-- setting PROJECTS_ENABLED off instead.)
--
-- What it removes: the two project tables (empty), the list of project
-- editors (who had project access is lost; the staff rows themselves are
-- not touched), their policies, triggers and indexes, and the four trigger
-- functions. Nothing else: everything it removes was added by P1.
-- The private Storage bucket "project-photos" is not touched by this file.

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE
  v_projects bigint;
  v_photos   bigint;
BEGIN
  IF to_regclass('public.projects') IS NULL OR to_regclass('public.project_photos') IS NULL
     OR to_regclass('public.project_editors') IS NULL THEN
    RAISE EXCEPTION 'P1 rollback refused: Projects is not applied here.';
  END IF;
  -- No one may add a project between this check and the drop.
  LOCK TABLE public.projects, public.project_photos, public.project_editors IN ACCESS EXCLUSIVE MODE;
  SELECT pg_catalog.count(*) INTO v_projects FROM public.projects;
  SELECT pg_catalog.count(*) INTO v_photos FROM public.project_photos;
  IF v_projects > 0 OR v_photos > 0 THEN
    RAISE EXCEPTION 'P1 rollback refused: % project(s) and % photo(s) are stored. This script never deletes project records.',
      v_projects, v_photos;
  END IF;
END
$pre$;

DROP TABLE public.project_photos;
DROP TABLE public.projects;
DROP TABLE public.project_editors;
DROP FUNCTION braunwork_private.projects_photo_limit();
DROP FUNCTION braunwork_private.projects_photo_stamp();
DROP FUNCTION braunwork_private.projects_stamp();
DROP FUNCTION braunwork_private.projects_editor_stamp();

DO $post$
BEGIN
  IF to_regclass('public.projects') IS NOT NULL OR to_regclass('public.project_photos') IS NOT NULL
     OR to_regclass('public.project_editors') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'braunwork_private' AND p.proname LIKE 'projects\_%') THEN
    RAISE EXCEPTION 'P1 rollback post-check failed: something of Projects is still there.';
  END IF;
END
$post$;

COMMIT;   -- ROLLBACK; for a dry run
