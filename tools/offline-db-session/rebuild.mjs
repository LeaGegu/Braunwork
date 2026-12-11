// The verified rebuild of the LOCAL database (D-5, approved by the owner
// 2026-12-10; C1/C3 of the consolidated W1 safety review). Written
// 2026-12-10 without any database, Docker or Supabase; NOT YET RUN.
//
// Used by run.mjs in two places, each needing its own runtime approval:
//   - --online --w1-tests (Sessions 3 and 4): the standard end of the
//     session, after the reviewed W1 rollback (E3 = E0, schema restored);
//   - --online --rebuild: the only route allowed while the REBUILD-REQUIRED
//     marker exists (after an abnormal end);
//   - --online --r0 (G3 round 2, 2026-12-10): the first verified rebuild,
//     which checks the reviewed baseline manifest itself.
// In every case the expected schema/roles come from the reviewed baseline
// manifest (baselineManifest.mjs, passed in by run.mjs; this file does not
// import it). The trust-on-first-use reference file is gone.
// Steps, in order; any failure is a StepError (the marker stays, the session
// is VOID, nothing is retried, no automatic recovery is claimed):
//   1. the Migration A file and the last-admin fix file are the pinned ones
//      (SHA-256, final COMMIT line), checked before anything is reset;
//   2. `supabase db reset` with the pinned CLI 2.122.1 (run by run.mjs; its
//      standard output is discarded). From the CLI 2.122.1 source
//      (apps/cli-go/internal/db/reset/reset.go, read 2026-12-10, not run):
//      on PostgreSQL 15+ it removes the database container AND its volume,
//      starts a new one, waits for it to be healthy, applies roles.sql,
//      migrations and seed (inside start.SetupLocalDatabase, not read), then
//      restarts storage, auth, realtime and the pooler (not waited for) and
//      reloads Kong; PostgREST is not restarted. Port 54322 is therefore
//      down for a while; the session's guards check addresses, firewall and
//      Docker setting, not that ports listen, so this does not trip them;
//   3. P-B again on the new database (seed login + local-only migrations);
//   4. Migration A re-applied with psql inside the container (ON_ERROR_STOP,
//      last command tag COMMIT), exactly as documented in CLAUDE.md; then
//      (since 2026-12-11, approved by the owner) the last-admin fix the same
//      way, which must also report its preflight and post-check NOTICEs;
//   5. schema + roles export (the same pg_dump/pg_dumpall commands as E0)
//      equal to the reviewed baseline manifest's expected hashes;
//   6. the seed data profile equals a fresh seed (EXPECTED_SEED_PROFILE:
//      key lists of the seeded tables, every other table in public and
//      braunwork_private empty). UNVERIFIED expectation until the first run:
//      if it is wrong, the rebuild fails closed and the marker stays;
//   7. no W1 objects: no braunwork_website_* role in pg_roles (cluster-wide),
//      no W1 memberships, tables or functions, staff_profiles columns = F1;
//   8. only then the marker is cleared (renamed, kept as evidence).
// D4 = D0 is NOT claimed in these sessions: the rebuild replaces it.
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CONTAINER, E_EXPORT_ARGS, F1_COLUMNS, StepError } from './mg2.mjs';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// Migration A as applied to the local database (CLAUDE.md, "Local test
// database"); hash of the file as committed in 356dff5 and checked
// 2026-12-10. Never applied to the shared database by this harness.
export const MIGRATION_A = Object.freeze({
  file: 'backend/sql/public_inquiry_idempotency.sql',
  sha256: '4e2b0fee7223f4fdf97594e813e6076afce7afd6f1e34f51bc0fd7f2f28bdf36',
  commitLine: 1571,
});

// The last-admin fix (CLAUDE.md, Known risks 11; approved by the owner on
// 2026-12-11 for the local baseline, then the shared database): applied right
// after Migration A, so the local baseline is the shared database as it will
// be after Migration A and the fix. Hash of the file as committed in fd2fc0a.
// One transaction; its preflight refuses anything but the known faulty body
// and its post-checks prove that only the two variable names changed; each
// reports one NOTICE starting with the text below.
export const ADMIN_FIX = Object.freeze({
  file: 'backend/sql/fix_admin_update_staff_profile_last_admin.sql',
  sha256: '25e98ee1b0dabb9cd8914cabecec2d9f336d5888bbbf0119abca2d91f8de55e9',
  commitLine: 299,
  notices: Object.freeze(['BWFIX preflight passed', 'BWFIX post-checks passed']),
});

// The seeded rows (supabase/seed.sql; ids fixed there) plus the rows the
// baseline trigger sync_inquiry_assignee_directory derives from the two
// active staff profiles. Checked against seed.sql by the unit tests.
export const EXPECTED_SEED_PROFILE = Object.freeze({
  'auth.users': { key: 'id', values: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'] },
  'auth.identities': { key: 'id', values: ['11111111-1111-4111-8111-111111111112', '22222222-2222-4222-8222-222222222223'] },
  'public.staff_profiles': { key: 'id', values: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'] },
  'public.inquiry_assignee_directory': { key: 'id', values: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'], derived: true },
  'public.inquiries': { key: 'id', values: ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000003'] },
  'public.inquiry_messages': { key: 'inquiry_id', values: ['aaaaaaaa-0000-4000-8000-000000000002'] },
  'storage.buckets': { key: 'id', values: ['inquiry-attachments'] },
});
const PROFILE_SCHEMAS = ['public', 'braunwork_private'];
const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;

// ---- Pure checks ----

export function migrationAProblems(repo, fsi = fs) {
  let bytes;
  try { bytes = fsi.readFileSync(path.join(repo, MIGRATION_A.file)); } catch { return [`${MIGRATION_A.file} cannot be read`]; }
  const problems = [];
  const hash = sha256(bytes);
  if (hash !== MIGRATION_A.sha256) problems.push(`${MIGRATION_A.file} hash ${hash} is not the pinned ${MIGRATION_A.sha256}`);
  const lines = bytes.toString('utf8').split('\n').map((l) => l.replace(/\r$/, ''));
  const at = MIGRATION_A.commitLine - 1;
  if (lines[at] !== 'COMMIT;   -- ROLLBACK; for a dry run') problems.push(`line ${MIGRATION_A.commitLine} is not the final COMMIT line`);
  // Everything after the COMMIT is the reference-only block (Migrations B/C,
  // emergency rollback, monitoring): one /* ... */ comment that psql never
  // runs. Its own COMMIT lines are therefore not counted, but the block must
  // be exactly one comment that opens right after the COMMIT and closes on
  // the last line, so nothing after the COMMIT is executed.
  if (lines.slice(0, at).some((l) => /^COMMIT\b/.test(l))) problems.push('a COMMIT line comes before the final COMMIT line');
  const rest = lines.slice(at + 1);
  const opens = rest.filter((l) => l.includes('/*')).length;
  const closes = rest.filter((l) => l.includes('*/')).length;
  const body = rest.join('\n').trim();
  if (opens !== 1 || closes !== 1 || !body.startsWith('/*') || !body.endsWith('*/')) {
    problems.push('after the final COMMIT there must be exactly one reference-only /* ... */ block and nothing else');
  }
  if (lines.slice(0, at).some((l) => l.includes('/*') || l.includes('*/'))) problems.push('a block comment appears before the final COMMIT line');
  return problems;
}

// The fix file: pinned bytes, one BEGIN, the only COMMIT on the pinned last
// line, no ROLLBACK, nothing after the COMMIT.
export function adminFixProblems(repo, fsi = fs) {
  let bytes;
  try { bytes = fsi.readFileSync(path.join(repo, ADMIN_FIX.file)); } catch { return [`${ADMIN_FIX.file} cannot be read`]; }
  const problems = [];
  const hash = sha256(bytes);
  if (hash !== ADMIN_FIX.sha256) problems.push(`${ADMIN_FIX.file} hash ${hash} is not the pinned ${ADMIN_FIX.sha256}`);
  const lines = bytes.toString('utf8').split('\n').map((l) => l.replace(/\r$/, ''));
  const at = ADMIN_FIX.commitLine - 1;
  if (lines[at] !== 'COMMIT;') problems.push(`line ${ADMIN_FIX.commitLine} is not the final COMMIT line`);
  if (lines.filter((l) => /^COMMIT\b/.test(l)).length !== 1) problems.push('the fix must contain exactly one COMMIT line');
  if (lines.filter((l) => /^BEGIN;/.test(l)).length !== 1) problems.push('the fix must contain exactly one BEGIN line');
  if (lines.some((l) => /^\s*ROLLBACK\b/i.test(l))) problems.push('the fix must not contain a ROLLBACK line');
  if (lines.slice(at + 1).join('').trim() !== '') problems.push('nothing may follow the final COMMIT line');
  return problems;
}

// profile: { 'schema.table': { rows, keys? } } for every table read.
export function seedProfileProblems(profile) {
  const problems = [];
  for (const [t, spec] of Object.entries(EXPECTED_SEED_PROFILE)) {
    const got = profile[t];
    if (!got) { problems.push(`${t} was not read`); continue; }
    const want = [...spec.values].sort();
    const keys = [...(got.keys ?? [])].sort();
    if (got.rows !== want.length || JSON.stringify(keys) !== JSON.stringify(want)) {
      problems.push(`${t}: ${got.rows} row(s), expected ${want.length} with the seeded ${spec.key} values`);
    }
  }
  for (const [t, got] of Object.entries(profile)) {
    if (Object.hasOwn(EXPECTED_SEED_PROFILE, t)) continue;
    if (got.rows !== 0) problems.push(`${t}: ${got.rows} row(s), expected 0 after a fresh seed`);
  }
  return problems;
}

export function w1ObjectProblems(f) {
  const problems = [];
  if (f.roles !== 0) problems.push(`${f.roles} braunwork_website_* role(s) in pg_roles`);
  if (f.memberships !== 0) problems.push(`${f.memberships} W1 role membership(s)`);
  if (f.tables !== 0) problems.push(`${f.tables} W1 table(s)`);
  if (f.functions !== 0) problems.push(`${f.functions} W1 function(s)`);
  if (f.staffColumns !== F1_COLUMNS) problems.push(`staff_profiles columns ${f.staffColumns} (expected F1)`);
  return problems;
}

// ---- Database reads (read-only, through run.mjs/mg2 readOnly: P-B each time) ----

export async function readSeedProfile(readOnly) {
  return readOnly(async (q) => {
    // Any RLS filtering becomes an error, never a silent partial count.
    await q('SET LOCAL row_security = off');
    const tables = await q(`SELECT n.nspname::text AS s, c.relname::text AS t FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('${PROFILE_SCHEMAS.join("', '")}') ORDER BY 1, 2`);
    const out = {};
    const read = async (s, t) => {
      if (!IDENT.test(s) || !IDENT.test(t)) throw new StepError(`rebuild: table name ${s}.${t} cannot be read safely`);
      const name = `${s}.${t}`;
      const spec = EXPECTED_SEED_PROFILE[name];
      if (spec) {
        if (!IDENT.test(spec.key)) throw new StepError('rebuild: invalid key column');
        const keys = (await q(`SELECT "${spec.key}"::text AS k FROM "${s}"."${t}" ORDER BY 1`)).map((r) => r.k);
        out[name] = { rows: keys.length, keys };
      } else {
        out[name] = { rows: (await q(`SELECT count(*)::int AS n FROM "${s}"."${t}"`))[0].n };
      }
    };
    for (const r of tables) await read(r.s, r.t);
    for (const name of Object.keys(EXPECTED_SEED_PROFILE)) {
      if (!out[name]) { const [s, t] = name.split('.'); await read(s, t); }
    }
    return out;
  });
}

export async function readW1Objects(readOnly) {
  return readOnly(async (q) => ({
    roles: (await q("SELECT count(*)::int AS n FROM pg_roles WHERE rolname LIKE 'braunwork\\_website\\_%'"))[0].n,
    memberships: (await q(`SELECT count(*)::int AS n FROM pg_auth_members am JOIN pg_roles r ON r.oid = am.roleid
       JOIN pg_roles m ON m.oid = am.member
      WHERE r.rolname LIKE 'braunwork\\_website\\_%' OR m.rolname LIKE 'braunwork\\_website\\_%'`))[0].n,
    tables: (await q(`SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'braunwork_private' AND c.relname LIKE 'website\\_%'`))[0].n,
    functions: (await q(`SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE (n.nspname = 'public' AND (p.proname LIKE 'website\\_%' OR p.proname = 'admin_set_staff_website_access'))
         OR (n.nspname = 'braunwork_private' AND (p.proname LIKE 'website\\_%' OR p.proname LIKE 'staff\\_website\\_%'))`))[0].n,
    staffColumns: (await q(`SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text COLLATE "C") AS c FROM pg_attribute a
      WHERE a.attrelid = 'public.staff_profiles'::regclass AND a.attnum > 0 AND NOT a.attisdropped`))[0].c,
  }));
}

// ---- Tools for the standalone route (run.mjs --rebuild) ----

// exec into the local database container; exportE uses exactly mg2's E0
// commands; runSqlFile mirrors mg2's runSql (ON_ERROR_STOP, last tag).
export function makeDbTools({ docker, out, log, h, isRunning, spawn = spawnSync }) {
  const alive = () => { if (!isRunning()) throw new StepError('Supabase is no longer running (guard, watchdog or stop)'); };
  const exec = (args, input, env = []) => {
    const r = spawn(docker, ['exec', ...(input ? ['-i'] : []), ...env.flatMap((e) => ['-e', e]), CONTAINER, ...args],
      { input, timeout: 300000, windowsHide: true, maxBuffer: 512 * 1024 * 1024 });
    return { status: r.status, stdout: r.stdout ?? Buffer.alloc(0), stderr: (r.stderr ?? Buffer.alloc(0)).toString('utf8'), error: r.error?.message };
  };
  async function readOnly(fn) {
    alive();
    const c = await h.admin(); // P-B every time
    try {
      await c.query('BEGIN READ ONLY');
      const r = await fn(async (sql) => (await c.query(sql)).rows);
      await c.query('ROLLBACK');
      return r;
    } finally {
      await c.end();
    }
  }
  function exportE(label) {
    alive();
    const result = {};
    for (const [kind, args] of Object.entries(E_EXPORT_ARGS)) {
      const r = exec(args);
      if (r.status !== 0 || r.stdout.length === 0) throw new StepError(`export ${label} ${kind} failed: exit ${r.status} ${r.error ?? ''}`);
      fs.writeFileSync(path.join(out, `${label}_${kind}.sql`), r.stdout);
      result[kind] = sha256(r.stdout);
    }
    log(`export ${label}`, true, { schema: result.schema.slice(0, 16), roles: result.roles.slice(0, 16) });
    return result;
  }
  function runSqlFile(label, file, expectTag) {
    alive();
    const r = exec(['psql', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1'], fs.readFileSync(file), ['PGCLIENTENCODING=UTF8']);
    const stdout = r.stdout.toString('utf8');
    fs.writeFileSync(path.join(out, `${label.replace(/[^A-Za-z0-9_-]+/g, '_')}.log`), `--- stdout\n${stdout}\n--- stderr\n${r.stderr}\n--- exit ${r.status}\n`);
    const lastTag = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1);
    const ok = r.status === 0 && lastTag === expectTag && !/\bERROR\b/.test(stdout + r.stderr);
    // Server NOTICE texts (psql writes them to standard error), shortened.
    const notices = r.stderr.split(/\r?\n/).map((l) => l.match(/NOTICE:\s+(.*)$/)?.[1]).filter(Boolean).map((n) => n.slice(0, 200));
    return { ok, exit: r.status, lastTag, expected: expectTag, notices, timeout: r.error ?? undefined };
  }
  return { alive, exec, readOnly, exportE, runSqlFile };
}

// ---- The rebuild ----

// ctx: { repo, log, report, alive, readOnly, exportE(label), runSqlFile(label,
// file, tag), resetDb() -> { exit, downloadAttempt, ... }, baseline:
// { schema, roles, source }, clearMarker() -> new name, fsi? }.
export async function runRebuild(ctx) {
  const { repo, log, report, alive, readOnly, exportE, runSqlFile, resetDb, baseline, clearMarker } = ctx;
  const rb = { started: new Date().toISOString(), baseline: baseline?.source ?? 'none', checks: {}, verified: false };
  report.rebuild = rb;
  const check = (name, ok, detail) => {
    rb.checks[name] = ok;
    log(name, ok, detail);
    if (!ok) throw new StepError(`${name} failed; the REBUILD-REQUIRED marker stays (manual intervention may be needed)`);
  };
  check('rebuild: baseline to compare with is available', !!baseline && /^[0-9a-f]{64}$/.test(baseline.schema ?? '') && /^[0-9a-f]{64}$/.test(baseline.roles ?? ''),
    baseline?.source ?? 'no baseline');
  const ma = migrationAProblems(repo, ctx.fsi ?? fs);
  check('rebuild: Migration A file is the pinned one', ma.length === 0, ma.length ? ma : MIGRATION_A.sha256.slice(0, 16));
  const af = adminFixProblems(repo, ctx.fsi ?? fs);
  check('rebuild: last-admin fix file is the pinned one', af.length === 0, af.length ? af : ADMIN_FIX.sha256.slice(0, 16));
  alive();
  const reset = await resetDb();
  // Exit 0, no download attempt, and afterwards every required port listening
  // on 127.0.0.1/::1 only (the database container was recreated).
  check('rebuild: supabase db reset (pinned CLI 2.122.1, local only; ports listening on localhost only afterwards)',
    reset?.exit === 0 && reset.downloadAttempt === false && reset.listenersOk === true, reset);
  alive();
  try {
    await readOnly(async (q) => q('SELECT 1'));
    check('rebuild: P-B local markers after the reset (seed login, local-only migrations)', true, 'found');
  } catch (e) {
    check('rebuild: P-B local markers after the reset (seed login, local-only migrations)', false, e.message);
  }
  const applied = runSqlFile('rebuild: Migration A local apply', path.join(repo, MIGRATION_A.file), 'COMMIT');
  check('rebuild: Migration A local apply (last command tag COMMIT, no error)', applied.ok, applied);
  const fixed = runSqlFile('rebuild: last-admin fix local apply', path.join(repo, ADMIN_FIX.file), 'COMMIT');
  const missingNotices = ADMIN_FIX.notices.filter((n) => !(fixed.notices ?? []).some((x) => x.startsWith(n)));
  check('rebuild: last-admin fix local apply (last command tag COMMIT, no error, preflight and post-check NOTICEs)',
    fixed.ok === true && missingNotices.length === 0, { ...fixed, missingNotices });
  const er = exportE('E_REBUILD');
  check('rebuild: schema and roles export = baseline', er.schema === baseline.schema && er.roles === baseline.roles,
    { rebuilt: { schema: er.schema.slice(0, 16), roles: er.roles.slice(0, 16) }, baseline: { schema: baseline.schema.slice(0, 16), roles: baseline.roles.slice(0, 16) } });
  const profile = await readSeedProfile(readOnly);
  const sp = seedProfileProblems(profile);
  rb.seedTables = Object.keys(profile).length;
  check('rebuild: seed data profile = a fresh seed (expectation unverified until the first run)', sp.length === 0, sp.length ? sp : `${rb.seedTables} tables match`);
  const w1 = await readW1Objects(readOnly);
  const wp = w1ObjectProblems(w1);
  check('rebuild: no W1 objects (pg_roles, memberships, tables, functions, staff_profiles = F1)', wp.length === 0, wp.length ? wp : w1);
  alive();
  rb.markerClearedTo = clearMarker();
  rb.verified = true;
  rb.finished = new Date().toISOString();
  log('rebuild verified; REBUILD-REQUIRED marker cleared (kept as evidence)', true, path.basename(rb.markerClearedTo));
  return rb;
}
