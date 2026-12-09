// W1 test harness preflight (WK-0c, WM-0 to WM-4). NOT YET RUN. Read-only.
// Usage (local database only): node backend/test-db/w1/scripts/harness.mjs [out.json]
// Run it before `npm run test:db:w1`; any FAIL means: do not start the tests.
//
// Checks:
//   - P-A: the 127.0.0.1:54322 listener belongs to Docker only (checked before
//     any connection; a failure stops here without connecting);
//   - P-B: the local seed login and the local-only migration markers exist;
//   - local-only target (enforced by helpers.js) and Migration A + W1 present;
//   - postgres has BYPASSRLS (W1 prerequisite);
//   - WK-0c: record server_version and the pinned image tag;
//   - WM-0: the admin session can see other sessions' pg_stat_activity
//     state and wait fields, read pg_locks, and call pg_blocking_pids();
//   - WM-1: test connections carry the run tag in application_name;
//   - WM-2: record statement_timeout / lock_timeout of the API path
//     (authenticator -> service_role); test windows must fit inside them;
//   - WM-3: idle_in_transaction_session_timeout is 60 s on test sessions;
//   - WM-4: no sessions or ungranted locks left from an earlier run.
// Prints statuses only, never credentials or keys.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { admin, api, requireW1, RUN_TAG } from '../helpers.js';
import { readPortOwners } from '../../localTarget.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const versionFile = path.resolve(here, '../../../../supabase/.temp/postgres-version');
const checks = [];
const record = (id, ok, detail) => checks.push({ id, status: ok ? 'PASS' : 'FAIL', detail });

function finish() {
  const out = process.argv[2];
  if (out) fs.writeFileSync(out, JSON.stringify({ runTag: RUN_TAG, checks }, null, 2));
  for (const c of checks) console.log(`${c.status} ${c.id}: ${c.detail}`);
  const failed = checks.filter((c) => c.status === 'FAIL');
  console.log(failed.length ? 'HARNESS: FAIL - do not start the W1 database tests.' : 'HARNESS: PASS');
  process.exitCode = failed.length ? 1 : 0;
}

// P-A before any connection.
const owners = readPortOwners();
record('P-A port owner', owners.ok,
  `${owners.reason} ${owners.owners.map((o) => `${o.address}=${o.name}`).join(', ')}`.trim());
if (!owners.ok) {
  finish();
  process.exit();
}

let db;
try {
  db = await admin(); // runs P-A (cached) and P-B
  record('P-B local markers', true, 'seed login and local-only migrations found');
} catch (error) {
  record('P-B local markers', false, error.message);
  finish();
  process.exit();
}
let witness;
let apiClient;
try {
  await requireW1(db);
  record('W1 present', true, 'Migration A and W1 objects found');

  const bypass = await db.query("SELECT rolbypassrls FROM pg_roles WHERE rolname = 'postgres'");
  record('BYPASSRLS', bypass.rows[0]?.rolbypassrls === true, 'postgres must have BYPASSRLS');

  const server = await db.query("SELECT current_setting('server_version') AS v");
  const image = fs.existsSync(versionFile) ? fs.readFileSync(versionFile, 'utf8').trim() : null;
  record('WK-0c', Boolean(image), `server_version ${server.rows[0].v}; image tag ${image ?? 'MISSING (recreate supabase/.temp/postgres-version)'}`);

  // WM-0: a second session that holds a lock, watched from the admin session.
  witness = await admin();
  const pid = (await witness.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  await witness.query('BEGIN');
  await witness.query("SELECT pg_advisory_xact_lock(710249835, 99)");
  const seen = await db.query(`
    SELECT a.state IS NOT NULL AS state_visible, a.application_name,
           (SELECT count(*) FROM pg_locks l WHERE l.pid = a.pid)::int AS locks
      FROM pg_stat_activity a WHERE a.pid = $1`, [pid]);
  const blocking = await db.query('SELECT pg_blocking_pids($1) AS b', [pid]);
  await witness.query('ROLLBACK');
  record('WM-0', seen.rows[0]?.state_visible === true && seen.rows[0].locks > 0 && Array.isArray(blocking.rows[0].b),
    'state, pg_locks and pg_blocking_pids visible for another session');
  record('WM-1', seen.rows[0]?.application_name === `${RUN_TAG}-admin`, `application_name ${seen.rows[0]?.application_name}`);

  apiClient = await api();
  const t = await apiClient.query(`
    SELECT current_setting('statement_timeout') AS statement_timeout, current_setting('lock_timeout') AS lock_timeout,
           current_setting('idle_in_transaction_session_timeout') AS idle, session_user, current_setting('role') AS role`);
  const s = t.rows[0];
  record('API path', s.session_user === 'authenticator' && s.role === 'service_role', `${s.session_user} -> ${s.role}`);
  record('WM-2', true, `statement_timeout ${s.statement_timeout}; lock_timeout ${s.lock_timeout} (test windows must fit)`);
  record('WM-3', s.idle === '1min', `idle_in_transaction_session_timeout ${s.idle}`);

  const leftovers = await db.query(`
    SELECT count(*)::int AS sessions FROM pg_stat_activity
     WHERE application_name LIKE 'w1-test-%' AND application_name NOT LIKE $1`, [`${RUN_TAG}-%`]);
  const waiting = await db.query(`
    SELECT count(*)::int AS n FROM pg_locks l JOIN pg_database d ON d.oid = l.database
     WHERE NOT l.granted AND d.datname = current_database()`);
  record('WM-4', leftovers.rows[0].sessions === 0 && waiting.rows[0].n === 0,
    `${leftovers.rows[0].sessions} leftover test session(s); ${waiting.rows[0].n} ungranted lock(s)`);
} catch (error) {
  record('harness', false, error.message);
} finally {
  await apiClient?.end().catch(() => {});
  await witness?.end().catch(() => {});
  await db.end();
}

finish();
