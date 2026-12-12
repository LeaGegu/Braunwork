#!/usr/bin/env bash
# Throwaway database for tools/website-sql/rehearse-w2.mjs: the pinned
# PostgreSQL image on an internal Docker network (no published port, no
# route outside), the committed roles and baseline, three fake staff rows,
# then Migration A, the last-admin fix and W1. Any earlier bw-rehearsal-db
# container is removed first. Never the local Supabase stack, never the
# shared database. Usage: bash tools/website-sql/setup-rehearsal.sh
#   --baseline   stop after the fake staff rows (no Migration A, fix or W1):
#                the starting point for a full rehearsal of the shared-stage
#                tool (tools/shared-db/apply.mjs --rehearsal).
# BW_REHEARSAL_PASSWORD, if set, becomes the container's database password
# (the shared-stage tool's rehearsal needs to know it); otherwise a random
# one that nobody uses.
set -u
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.." || exit 1
IMAGE=ghcr.io/supabase/postgres:17.11.0.006
docker image inspect "$IMAGE" >/dev/null 2>&1 || { echo "the pinned image is not available locally (no download)"; exit 1; }
docker rm -f bw-rehearsal-db >/dev/null 2>&1
docker network inspect bw-rehearsal-net >/dev/null 2>&1 || docker network create --internal bw-rehearsal-net >/dev/null || exit 1
# The password is random and used by nobody: every statement goes through
# docker exec. It is never printed or stored.
docker run -d --name bw-rehearsal-db --network bw-rehearsal-net --pull never \
  -e POSTGRES_PASSWORD="${BW_REHEARSAL_PASSWORD:-$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')}" \
  -e JWT_SECRET=rehearsal-jwt-secret-at-least-32-characters-long "$IMAGE" >/dev/null || exit 1
s=starting
for i in $(seq 1 60); do s=$(docker inspect -f '{{.State.Health.Status}}' bw-rehearsal-db 2>/dev/null); [ "$s" = healthy ] && break; sleep 3; done
echo "database container: $s"
[ "$s" = healthy ] || exit 1
run() { docker exec -i bw-rehearsal-db psql -U "$1" -d postgres -X -q -v ON_ERROR_STOP=1 > /dev/null; }
run postgres < supabase/roles.sql || { echo "FAILED roles.sql"; exit 1; }
for f in supabase/migrations/2026112*.sql; do run postgres < "$f" || { echo "FAILED $f"; exit 1; }; done
run supabase_admin <<'SQL' || { echo "FAILED fake staff"; exit 1; }
INSERT INTO auth.users (id, aud, role, email, created_at, updated_at) VALUES
  ('11111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'rehearsal-admin@example.test', now(), now()),
  ('22222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated', 'rehearsal-staff@example.test', now(), now()),
  ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'rehearsal-admin-two@example.test', now(), now());
INSERT INTO public.staff_profiles (id, full_name, role, can_manage_inquiries, is_active) VALUES
  ('11111111-1111-4111-8111-111111111111', 'Rehearsal Admin', 'admin', true, true),
  ('22222222-2222-4222-8222-222222222222', 'Rehearsal Staff', 'staff', true, true),
  ('33333333-3333-4333-8333-333333333333', 'Rehearsal Admin Two', 'admin', true, true);
SQL
if [ "${1:-}" = "--baseline" ]; then
  echo "rehearsal database ready: baseline only (2 administrators, 1 staff, all fake)"
  exit 0
fi
for f in backend/sql/public_inquiry_idempotency.sql backend/sql/fix_admin_update_staff_profile_last_admin.sql backend/sql/w1_website_cms.sql; do
  run postgres < "$f" 2>/dev/null || { echo "FAILED $f"; exit 1; }
done
echo "rehearsal database ready: baseline + Migration A + last-admin fix + W1 (2 administrators, 1 staff, all fake)"
docker ps --filter name=bw-rehearsal-db --format "{{.Names}} | {{.Status}} | container ports (not published to the PC): [{{.Ports}}]"
