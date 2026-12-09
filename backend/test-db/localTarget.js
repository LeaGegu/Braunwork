// Local-target verification shared by the Migration A and W1 database test
// helpers. Every check fails closed: if it cannot prove the target is the
// local Supabase test database, the test run stops.
//
// P-A (port owner): before the first connection in a process, the listener on
//   127.0.0.1:54322 must belong only to Docker Desktop's port forwarders
//   (com.docker.backend, wslrelay), as observed on 2026-11-30. An SSH tunnel,
//   proxy or any other program listening there is refused. Windows only
//   (read-only PowerShell query); any other platform or any query error stops.
// P-B (local markers), on every postgres session:
//   - the fake seed login from supabase/seed.sql exists (the shared database
//     never has it);
//   - supabase_migrations.schema_migrations records the two local-only helper
//     migrations, which are never pushed to the shared database.
// [VERIFY on first use] the exact process names and that postgres can read
// supabase_migrations.schema_migrations; a mismatch stops the run.
import { spawnSync } from 'node:child_process';

export const LOCAL_HOST = '127.0.0.1';
export const LOCAL_PORT = 54322;
export const LOCAL_SEED_EMAIL = 'local-admin@example.test';
export const LOCAL_ONLY_MIGRATIONS = Object.freeze(['20261125235959', '20261126000001']);
export const ALLOWED_PORT_OWNERS = Object.freeze(['com.docker.backend', 'wslrelay']);

let portOwnerResult = null;

// Lists the listeners on the local test port with their owning process names.
export function readPortOwners(port = LOCAL_PORT) {
  if (process.platform !== 'win32') {
    return { ok: false, reason: 'Port-owner check is implemented for Windows only.', owners: [] };
  }
  // "No listener" is a silenced, non-fatal error in Get-NetTCPConnection that
  // would still end PowerShell with exit code 1, so the script exits 0
  // explicitly once the query completes, and 3 on any real error.
  const command = [
    'try {',
    `$c = Get-NetTCPConnection -State Listen -LocalPort ${Number(port)} -ErrorAction SilentlyContinue;`,
    'foreach ($x in $c) { $p = Get-Process -Id $x.OwningProcess -ErrorAction Stop;',
    "'{0}|{1}' -f $x.LocalAddress, $p.ProcessName };",
    'exit 0',
    '} catch { exit 3 }',
  ].join(' ');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
    { encoding: 'utf8', timeout: 20000, windowsHide: true });
  if (result.error || result.status !== 0) {
    return { ok: false, reason: 'Could not read the port owners (PowerShell query failed).', owners: [] };
  }
  const owners = result.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    .map((line) => { const [address, name] = line.split('|'); return { address, name }; });
  if (owners.length === 0) {
    return { ok: false, reason: `Nothing is listening on port ${port}.`, owners };
  }
  const foreign = owners.filter((o) => !ALLOWED_PORT_OWNERS.includes(o.name));
  if (foreign.length > 0) {
    return { ok: false, reason: `Port ${port} has a listener that is not Docker: ${foreign.map((o) => o.name).join(', ')}.`, owners };
  }
  if (!owners.some((o) => ['127.0.0.1', '0.0.0.0', '::'].includes(o.address))) {
    return { ok: false, reason: `No Docker listener serves 127.0.0.1:${port}.`, owners };
  }
  return { ok: true, reason: 'Only Docker listeners on the local test port.', owners };
}

// P-A, once per process, before any connection.
export function requireDockerPortOwner() {
  portOwnerResult ??= readPortOwners();
  if (!portOwnerResult.ok) {
    throw new Error(`Local target check failed (P-A): ${portOwnerResult.reason} Stopping.`);
  }
  return portOwnerResult;
}

// P-B, on a postgres session (before any role switch).
export async function requireLocalMarkers(client) {
  const seed = await client.query('SELECT count(*)::int AS n FROM auth.users WHERE email = $1', [LOCAL_SEED_EMAIL]);
  if (seed.rows[0].n !== 1) {
    throw new Error('This is not the local seeded test database (seed login missing). Stopping.');
  }
  let rows;
  try {
    ({ rows } = await client.query(
      'SELECT version FROM supabase_migrations.schema_migrations WHERE version = ANY($1::text[])',
      [[...LOCAL_ONLY_MIGRATIONS]]));
  } catch {
    throw new Error('Local target check failed (P-B): cannot read the local migration history. Stopping.');
  }
  const found = new Set(rows.map((r) => r.version));
  const missing = LOCAL_ONLY_MIGRATIONS.filter((v) => !found.has(v));
  if (missing.length > 0) {
    throw new Error(`Local target check failed (P-B): local-only migrations missing (${missing.join(', ')}). Stopping.`);
  }
}
