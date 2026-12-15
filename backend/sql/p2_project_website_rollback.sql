-- P2 rollback: takes the public side of projects
-- (backend/sql/p2_project_website.sql) out again.
-- Written 2026-12-15. Never run by the application. Running it on the
-- shared database needs the owner's own approval, separately from P2.
--
-- It REFUSES to run while any project has a website draft or is published:
-- prepared website texts are company work and this script never deletes
-- them. (To take the Portfolio off the website without losing anything,
-- unpublish the projects or switch the backend setting PORTFOLIO_ENABLED
-- off instead.)
--
-- What it removes: the two tables (empty), their policies and triggers, the
-- one trigger P2 added to public.project_photos, and the three trigger
-- functions. Nothing else: everything it removes was added by P2. Projects
-- (P1), the project records and the photo files are not touched.
-- It has to run BEFORE a P1 rollback (the tables here refer to P1's).

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE
  v_drafts    bigint;
  v_published bigint;
BEGIN
  IF to_regclass('public.project_website') IS NULL OR to_regclass('public.project_published') IS NULL THEN
    RAISE EXCEPTION 'P2 rollback refused: the project website side is not applied here.';
  END IF;
  -- No one may save or publish between this check and the drop.
  LOCK TABLE public.project_website, public.project_published IN ACCESS EXCLUSIVE MODE;
  SELECT pg_catalog.count(*) INTO v_drafts FROM public.project_website;
  SELECT pg_catalog.count(*) INTO v_published FROM public.project_published;
  IF v_drafts > 0 OR v_published > 0 THEN
    RAISE EXCEPTION 'P2 rollback refused: % website draft(s) and % published project(s) are stored. This script never deletes them.',
      v_drafts, v_published;
  END IF;
END
$pre$;

DROP TRIGGER project_photos_website_guard ON public.project_photos;
DROP TABLE public.project_published;
DROP TABLE public.project_website;
DROP FUNCTION braunwork_private.project_website_photo_guard();
DROP FUNCTION braunwork_private.project_website_publish();
DROP FUNCTION braunwork_private.project_website_stamp();

DO $post$
BEGIN
  IF to_regclass('public.project_website') IS NOT NULL OR to_regclass('public.project_published') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'braunwork_private' AND p.proname LIKE 'project\_website\_%')
     OR (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t
          WHERE t.tgrelid = 'public.project_photos'::regclass AND NOT t.tgisinternal) <> 2 THEN
    RAISE EXCEPTION 'P2 rollback post-check failed: something of the project website side is still there.';
  END IF;
END
$post$;

COMMIT;   -- ROLLBACK; for a dry run
