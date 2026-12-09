// Helpers for the LOCAL-ONLY database tests of Migration A
// (backend/sql/public_inquiry_idempotency.sql).
//
// These tests need the local Supabase database (Docker) with Migration A
// applied. They refuse to connect anywhere except 127.0.0.1:54322, and must run
// one file at a time: `npm run test:db` (node --test --test-concurrency=1).
// Calls run as service_role (like the backend); checks, backdating and cleanup
// run as postgres. Every test records what it creates and removes it afterwards.
//
// Target protection: TEST_DB_URL is parsed into explicit fields (the client
// never gets a connection string, so ?host=/?port= cannot redirect it); query
// strings, fragments and any host or port but 127.0.0.1:54322 are refused.
// Before the first connection the port's listener must belong to Docker only
// (P-A), and every session must find the local seed login and the local-only
// migration markers (P-B). See localTarget.js. All checks fail closed.
import pg from 'pg';
import {
  LOCAL_HOST, LOCAL_PORT, requireDockerPortOwner, requireLocalMarkers,
} from './localTarget.js';

function localConnection() {
  const url = process.env.TEST_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('TEST_DB_URL is not a valid connection URL.');
  }
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error('TEST_DB_URL must use the postgresql: protocol.');
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new Error('TEST_DB_URL must not contain query parameters or a fragment.');
  }
  if (parsed.hostname !== LOCAL_HOST || parsed.port !== String(LOCAL_PORT)) {
    throw new Error('Database tests only run against the local Supabase database.');
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!database || database.includes('/')) {
    throw new Error('TEST_DB_URL must name one database.');
  }
  return Object.freeze({
    host: LOCAL_HOST,
    port: LOCAL_PORT,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database,
  });
}

const connection = localConnection();

export async function connect({ asServiceRole = false } = {}) {
  requireDockerPortOwner(); // P-A, before connecting
  const client = new pg.Client({ ...connection });
  await client.connect();
  try {
    // P-B, checked as the login role, before any role switch.
    await requireLocalMarkers(client);
    if (asServiceRole) await client.query('SET ROLE service_role');
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
  return client;
}

export const DOMAIN = 'braunwork.test';

export function tracker() {
  return { sids: [], inquiryIds: [], markers: [] };
}

export const payload = (marker, message = 'Test message.') => ({
  name: 'DB Test', email: 'db-test@example.test', phone: null,
  category: 'General Inquiry', subject: 'DB test', message: `${marker} ${message}`,
});

export async function submit(client, sid, p) {
  const { rows } = await client.query(
    'SELECT * FROM public.submit_public_inquiry_idempotent($1,$2,$3,$4,$5,$6,$7)',
    [sid, p.name, p.email, p.phone, p.category, p.subject, p.message]);
  return rows[0];
}

// Submits a new inquiry and records everything cleanup needs.
export async function submitTracked(client, t, sid, p, marker) {
  if (!t.sids.includes(sid)) t.sids.push(sid);
  if (marker && !t.markers.includes(marker)) t.markers.push(marker);
  const row = await submit(client, sid, p);
  if (row?.submitted_inquiry_id) t.inquiryIds.push(row.submitted_inquiry_id);
  return row;
}

export async function claim(client, domain = DOMAIN) {
  const { rows } = await client.query(
    'SELECT * FROM public.claim_inquiry_confirmations(20, 120, $1)', [domain]);
  return rows;
}

// Claims jobs, but only commits the claim if every returned job belongs to
// the current test. Otherwise the whole claim is rolled back, so no lease,
// Message-ID, cancellation or expiry it made survives.
//
// Default: runs in its own transaction (BEGIN ... COMMIT/ROLLBACK).
// If the caller already has an open transaction on this client (for example
// the SKIP LOCKED concurrency test), pass { inTransaction: true }: the claim
// then runs inside a SAVEPOINT, and is rolled back to that savepoint instead.
export async function claimOnly(client, t, { domain = DOMAIN, inTransaction = false } = {}) {
  const begin = inTransaction ? 'SAVEPOINT claim_only' : 'BEGIN';
  const undo = inTransaction ? 'ROLLBACK TO SAVEPOINT claim_only' : 'ROLLBACK';
  const keep = inTransaction ? 'RELEASE SAVEPOINT claim_only' : 'COMMIT';

  await client.query(begin);
  let rows;
  try {
    rows = await claim(client, domain);
  } catch (error) {
    await client.query(undo);
    if (inTransaction) await client.query('RELEASE SAVEPOINT claim_only');
    throw error;
  }

  const foreign = rows.filter((j) => !t.sids.includes(j.job_submission_id));
  if (foreign.length > 0) {
    await client.query(undo);
    if (inTransaction) await client.query('RELEASE SAVEPOINT claim_only');
    throw new Error(
      `Claim returned ${foreign.length} job(s) from another test; the claim was rolled back.`);
  }

  await client.query(keep);
  return rows;
}

export async function complete(client, sid, token, outcome, ids = {}, code = null) {
  const { rows } = await client.query(
    'SELECT public.complete_inquiry_confirmation($1,$2,$3,$4,$5,$6) AS ok',
    [sid, token, outcome, ids.messageId ?? null, ids.threadId ?? null, code]);
  return rows[0].ok;
}

export async function job(admin, sid) {
  const { rows } = await admin.query(
    'SELECT * FROM braunwork_private.inquiry_confirmation_emails WHERE submission_id = $1', [sid]);
  return rows[0];
}

// Seconds between the job's scheduled next attempt and its last update
// (both are set from the same now() in complete_inquiry_confirmation).
export async function delaySeconds(admin, sid) {
  const { rows } = await admin.query(
    `SELECT extract(epoch FROM next_attempt_at - updated_at)::int AS s
     FROM braunwork_private.inquiry_confirmation_emails WHERE submission_id = $1`, [sid]);
  return rows[0].s;
}

export const makeDue = (admin, sid) => admin.query(
  `UPDATE braunwork_private.inquiry_confirmation_emails
   SET next_attempt_at = now() - interval '1 second' WHERE submission_id = $1`, [sid]);

const BACKDATE_COLUMNS = new Set(['created_at', 'uncertain_since', 'lease_expires_at']);
export function backdate(admin, sid, column, interval) {
  if (!BACKDATE_COLUMNS.has(column)) throw new Error(`Unexpected column ${column}`);
  return admin.query(
    `UPDATE braunwork_private.inquiry_confirmation_emails
     SET ${column} = now() - $2::interval WHERE submission_id = $1`, [sid, interval]);
}

export async function waitForLock(admin, pid, timeoutMs = 5000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const { rows } = await admin.query(
      'SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1', [pid]);
    if (rows[0]?.wait_event_type === 'Lock') return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Second session never waited on the first.');
}

export async function assertQueueClean(admin) {
  const { rows } = await admin.query(
    `SELECT count(*)::int AS n FROM braunwork_private.inquiry_confirmation_emails
     WHERE status IN ('pending','sending','uncertain','failed')`);
  if (rows[0].n !== 0) throw new Error('Queue not clean before test; tests must run one at a time.');
}

export async function cleanup(admin, t) {
  await admin.query(
    'DELETE FROM braunwork_private.inquiry_confirmation_emails WHERE submission_id = ANY($1)', [t.sids]);
  await admin.query(
    'DELETE FROM braunwork_private.public_inquiry_submissions WHERE submission_id = ANY($1)', [t.sids]);
  await admin.query('DELETE FROM public.inquiries WHERE id = ANY($1)', [t.inquiryIds]);
  for (const m of t.markers) {
    await admin.query('DELETE FROM public.inquiries WHERE strpos(message, $1) > 0', [m]);
  }
  t.sids.length = 0; t.inquiryIds.length = 0; t.markers.length = 0;
}
