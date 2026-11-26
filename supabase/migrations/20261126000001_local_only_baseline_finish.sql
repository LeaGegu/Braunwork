-- LOCAL REPLAY HELPER ONLY. Never apply to the shared/live database.
-- Removes the temporary grants made in
-- 20261125235959_local_only_baseline_prepare.sql so the local roles and schema
-- privileges end up matching the live database. Memberships granted by other
-- roles (supabase_admin's ADMIN grant from role creation) are kept.
-- The default-privilege change in the prepare file is intentionally kept.
REVOKE CREATE ON SCHEMA braunwork_private FROM braunwork_assignee_sync;
REVOKE CREATE ON SCHEMA public FROM braunwork_function_owner;
REVOKE braunwork_assignee_sync FROM postgres GRANTED BY postgres;
REVOKE braunwork_function_owner FROM postgres GRANTED BY postgres;
