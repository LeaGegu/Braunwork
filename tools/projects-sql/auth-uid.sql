-- For THROWAWAY rehearsal containers only (bw-rehearsal-*). Never the
-- shared database, never the local Supabase stack.
--
-- The bare database image still has the first version of auth.uid(), which
-- reads a setting the API layer no longer sends. A real Supabase project
-- has the version below (its Auth service installs it): the signed-in
-- person's id from request.jwt.claims. Without it nobody is recognised in
-- a rehearsal container and every Projects check is refused for the wrong
-- reason. Run as supabase_admin:
--   docker exec -i bw-rehearsal-db psql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 < tools/projects-sql/auth-uid.sql
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$f$;
