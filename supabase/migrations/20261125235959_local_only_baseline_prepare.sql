-- LOCAL REPLAY HELPER ONLY. Never apply to the shared/live database.
-- Prepares a fresh local Supabase database so that replaying the live schema
-- dump (20261126000000_baseline_schema.sql, kept byte-identical to the
-- reviewed export) produces the same privileges as the live database.

-- 1. Permanent: match live default privileges.
-- Local Supabase gives anon/authenticated/service_role ALL on every new
-- table, sequence and function that postgres creates in public. The live
-- database has had these defaults removed (its dump shows defaults for
-- postgres only), and relies on the explicit narrow GRANTs in the dump.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role;

-- 2. Temporary (removed by 20261126000001_local_only_baseline_finish.sql):
-- the dump hands function ownership to braunwork_assignee_sync and
-- braunwork_function_owner, then GRANTs/REVOKEs on those functions. On
-- PostgreSQL 16+ the migration user must be able to SET ROLE to the new owner
-- and inherit its rights (so the dump's REVOKE ... FROM PUBLIC takes effect),
-- and the new owner needs CREATE on the function's schema. The live setup
-- scripts used the same kind of temporary grants; a dump does not record them.
GRANT braunwork_assignee_sync TO postgres WITH INHERIT TRUE, SET TRUE;
GRANT braunwork_function_owner TO postgres WITH INHERIT TRUE, SET TRUE;

-- The baseline creates this schema with IF NOT EXISTS and sets owner postgres.
CREATE SCHEMA IF NOT EXISTS braunwork_private;
GRANT CREATE ON SCHEMA braunwork_private TO braunwork_assignee_sync;
GRANT CREATE ON SCHEMA public TO braunwork_function_owner;
