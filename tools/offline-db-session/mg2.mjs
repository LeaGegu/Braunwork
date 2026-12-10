// MG-2: the W1 local migration session (approved by the owner 2026-12-08).
// Runs ONLY inside run.mjs --online --w1-tests / --w1-fixtures (the plain
// --mg2 route was retired on 2026-12-10, G3 round 2: --w1-tests runs this
// whole sequence), after isolation, P-A, P-B and the read-only preflight
// have all passed. Local database only.
//
// Order (the accepted MG-2 checklist, 2026-11-30, incl. its corrections):
//   baseline E0 + D0 -> diagnostic dry run (approved 2026-12-08: psql
//   ON_ERROR_ROLLBACK=on, ON_ERROR_STOP off, final ROLLBACK; lists every
//   error; E/D must still equal E0/D0; any error stops the session) ->
//   step 1 migration dry run (E1 = E0, D1 = D0) ->
//   step 2 local apply (V1-V5, E2, D2 rules) -> step 3 rollback dry run
//   (export = E2, D3 = D2) -> step 4 local rollback apply (E3 = E0, D4 = D0,
//   V1 empty, no W1 roles).
// L1/L2 (no locks on staff_profiles, no idle-in-transaction sessions) run
// before every SQL step. Any failure stops at once: evidence is taken (E, D,
// L2, W1 role count, V1) and nothing else runs. No retries, and no db reset
// here (a db reset happens only inside the verified rebuild, rebuild.mjs,
// through the afterRollback hook or run.mjs --rebuild; never after a failure).
// Outputs: exports, fingerprints and psql logs in OUT. Fingerprints and logs
// hold names, counts, hashes and command tags only, never row contents.
//
// Optional hook (added 2026-12-09 for run.mjs --w1-tests, see w1tests.mjs):
// `afterRollbackDryRun` runs after step 3 and before step 4, while W1 is
// applied. Without it the sequence is exactly as before. A
// StepError from the hook is a safety stop: evidence only, no rollback, no
// reset. When the hook returns, step 4 (rollback apply, E3 = E0, D4 = D0)
// runs as usual and is the normal cleanup after the W1 tests.
//
// Fail-safe additions (D-1/D-5 approved 2026-12-10; C1/C3; NOT YET RUN):
//   - `afterBaseline(E0)` runs right after E0/D0 and before any SQL is run
//     (run.mjs: leftover re-check, then E0 must equal the reviewed baseline
//     manifest in baselineManifest.mjs; nothing is ever recorded as a
//     baseline; then the session marker moves to "database-change" and the
//     planned REBUILD-REQUIRED marker is written). A StepError stops before
//     any write.
//   - `afterRollback()` (run.mjs --w1-tests only): the verified rebuild
//     (rebuild.mjs) as the standard end of Sessions 3 and 4. With it, step 4
//     still requires E3 = E0, V1 empty and no W1 roles (schema restored),
//     but D4 is recorded as evidence only and D4 = D0 is NOT claimed (the
//     stack step leaves Auth and staff rows; the rebuild replaces that
//     check). localDatabaseClean is then true only after the rebuild has
//     been verified. Without it step 4 is exactly as before.
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Migration hash after the approved G5b correction (2026-12-09: no typed
// DECLARE, PERFORM instead of an assignment; TX-1 finding of Session 1).
// Earlier: 4b37c519…1664f60 (REG-6 bracket fix, 2026-12-08), before that
// 6a529add…8ff47f. Exported (frozen) so other session modules reuse these
// reviewed pins instead of copying them.
export const MIGRATION = Object.freeze({ file: 'backend/sql/w1_website_cms.sql', sha256: '114ea0a9f99702f749320d77992258bd39a8eb82d707d10f8c4f9e093016da7b', commitLine: 2815 });
export const ROLLBACK = Object.freeze({ file: 'backend/sql/w1_website_cms_rollback.sql', sha256: '7166d9322cbefc3276f3eb328d83be769023e2c0501038ab94282f2d89031b78', commitLine: 288 });
export const CONTAINER = 'supabase_db_Braunwork';
const OWNER_ROLES = ['braunwork_website_access_admin', 'braunwork_website_editor', 'braunwork_website_publisher'];
const W1_TABLES = ['website_document_versions', 'website_documents', 'website_preview_grants', 'website_requests', 'website_security_events']
  .map((t) => `braunwork_private.${t}`);
const W1_COUNTS = {
  'braunwork_private.website_documents': 2,
  'braunwork_private.website_document_versions': 2,
  'braunwork_private.website_security_events': 4,
  'braunwork_private.website_requests': 0,
  'braunwork_private.website_preview_grants': 0,
};
const W1_STAFF_COLUMNS = ['can_manage_website', 'website_access_changed_by', 'website_access_changed_txid', 'website_access_request_id'];
export const F1_COLUMNS = 'can_manage_inquiries,created_at,full_name,id,is_active,role';
// E exports (checklist §2; fixed restrict key). Shared with rebuild.mjs so the
// rebuild compares with exactly the same commands.
export const E_EXPORT_ARGS = Object.freeze({
  schema: Object.freeze(['pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=w1dryrun']),
  roles: Object.freeze(['pg_dumpall', '-U', 'postgres', '--roles-only', '--no-role-passwords', '--restrict-key=w1dryrun']),
});

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
class StepError extends Error {}

// Checklist §2b, with the accepted row_security line. Read-only; prints table
// names, row counts and hashes only.
const FINGERPRINT_SQL = String.raw`BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL DateStyle = 'ISO, YMD';
SET LOCAL TimeZone = 'UTC';
SET LOCAL IntervalStyle = 'postgres';
SET LOCAL extra_float_digits = 1;
SET LOCAL bytea_output = 'hex';
SET LOCAL lc_monetary = 'C';
SET LOCAL row_security = off;   -- any RLS filtering becomes an error, never a silent partial count
DO $fp$
DECLARE
  v_tpl constant text :=
    'SELECT COALESCE(sum(g.c), 0)::bigint,
            encode(sha256(convert_to(COALESCE(string_agg(g.h || '':'' || g.c, '','' ORDER BY g.h COLLATE "C"), ''''), ''UTF8'')), ''hex'')
     FROM (SELECT x.h, count(*) AS c
           FROM (SELECT encode(sha256(convert_to(%1$s, ''UTF8'')), ''hex'') AS h FROM %2$s AS t) AS x
           GROUP BY x.h) AS g';
  r record; n bigint; h text; v_cols text;
BEGIN
  FOR r IN SELECT ns.nspname, c.relname
           FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
           WHERE c.relkind IN ('r', 'p') AND ns.nspname IN ('public', 'braunwork_private')
           ORDER BY 1, 2 LOOP
    EXECUTE format(v_tpl, 't::text', format('%I.%I', r.nspname, r.relname)) INTO n, h;
    RAISE NOTICE 'FULL %.% rows=% sha256=%', r.nspname, r.relname, n, h;
  END LOOP;
  EXECUTE format(v_tpl,
    'ROW(t.can_manage_inquiries, t.created_at, t.full_name, t.id, t.is_active, t.role)::text',
    'public.staff_profiles') INTO n, h;
  RAISE NOTICE 'F1 public.staff_profiles rows=% sha256=%', n, h;
  SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text COLLATE "C") INTO v_cols
  FROM pg_attribute a
  WHERE a.attrelid = 'public.staff_profiles'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  RAISE NOTICE 'COLS public.staff_profiles %', v_cols;
END
$fp$;
ROLLBACK;
`;

// Before going offline: P1 hashes, then the two dry-run copies (only the final
// COMMIT line becomes ROLLBACK;). Returns the paths, or throws.
export function prepareMg2(repo, out) {
  const files = {};
  for (const [key, spec] of Object.entries({ migration: MIGRATION, rollback: ROLLBACK })) {
    const bytes = fs.readFileSync(path.join(repo, spec.file));
    const hash = sha256(bytes);
    if (hash !== spec.sha256) throw new StepError(`P1: ${spec.file} hash ${hash} is not the reviewed ${spec.sha256}`);
    const lines = bytes.toString('utf8').split('\n');
    if (lines.at(-1) !== '') throw new StepError(`${spec.file}: no final newline`);
    const idx = spec.commitLine - 1;
    if (lines.length - 1 !== spec.commitLine || lines[idx] !== 'COMMIT;   -- ROLLBACK; for a dry run') {
      throw new StepError(`${spec.file}: line ${spec.commitLine} is not the expected final COMMIT line`);
    }
    const copy = [...lines];
    copy[idx] = 'ROLLBACK;';
    const changed = copy.map((l, i) => (l === lines[i] ? null : i + 1)).filter(Boolean);
    const commits = copy.filter((l) => /^COMMIT/.test(l)).length;
    const lastLine = copy.at(-2);
    if (changed.length !== 1 || changed[0] !== spec.commitLine || commits !== 0 || lastLine !== 'ROLLBACK;') {
      throw new StepError(`${spec.file}: dry-run copy check failed (changed ${changed.join(',')}, COMMIT lines ${commits}, last ${lastLine})`);
    }
    const dryPath = path.join(out, `${key}_dryrun.sql`);
    fs.writeFileSync(dryPath, copy.join('\n'));
    files[key] = { original: path.join(repo, spec.file), dryRun: dryPath, sha256: hash, dryRunSha256: sha256(fs.readFileSync(dryPath)), changedLine: spec.commitLine };
  }
  return files;
}

export async function runMg2({ h, out, log, report, docker, isRunning, bootstrap, files, afterRollbackDryRun = null,
  afterBaseline = null, afterRollback = null }) {
  for (const [name, fn] of Object.entries({ afterRollbackDryRun, afterBaseline, afterRollback })) {
    if (fn !== null && typeof fn !== 'function') throw new StepError(`${name} must be a function or omitted`);
  }
  const mg2 = { exports: {}, fingerprints: {}, verification: {}, comparisons: {} };
  report.mg2 = mg2;

  const exec = (args, input, env = []) => {
    const r = spawnSync(docker, ['exec', ...(input ? ['-i'] : []), ...env.flatMap((e) => ['-e', e]), CONTAINER, ...args],
      { input, timeout: 300000, windowsHide: true, maxBuffer: 512 * 1024 * 1024 });
    return { status: r.status, stdout: r.stdout ?? Buffer.alloc(0), stderr: (r.stderr ?? Buffer.alloc(0)).toString('utf8'), error: r.error?.message };
  };
  const alive = () => { if (!isRunning()) throw new StepError('Supabase is no longer running (isolation guard or stop)'); };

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

  // E: schema + roles exports (checklist §2; fixed restrict key).
  function exportE(label) {
    alive();
    const result = {};
    for (const [kind, args] of Object.entries(E_EXPORT_ARGS)) {
      const r = exec([...args]);
      if (r.status !== 0 || r.stdout.length === 0) throw new StepError(`export ${label} ${kind} failed: exit ${r.status} ${r.error ?? ''} ${r.stderr.slice(0, 500)}`);
      fs.writeFileSync(path.join(out, `${label}_${kind}.sql`), r.stdout);
      result[kind] = sha256(r.stdout);
      if (r.stderr.trim()) result[`${kind}Stderr`] = r.stderr.trim().slice(0, 500);
    }
    mg2.exports[label] = result;
    log(`export ${label}`, true, { schema: result.schema.slice(0, 16), roles: result.roles.slice(0, 16) });
    return result;
  }

  // D: data fingerprint (checklist §2b). Returns parsed lines.
  function fingerprint(label) {
    alive();
    const r = exec(['psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1'], Buffer.from(FINGERPRINT_SQL, 'utf8'), ['PGCLIENTENCODING=UTF8']);
    const text = r.stderr;
    fs.writeFileSync(path.join(out, `${label}_fingerprint.txt`), `${text}\n--- exit ${r.status}\n`);
    const lines = text.split(/\r?\n/).map((l) => l.match(/^NOTICE:\s+(FULL|F1|COLS) (.*)$/)).filter(Boolean).map((m) => `${m[1]} ${m[2]}`);
    if (r.status !== 0 || /\bERROR\b/.test(text) || !lines.some((l) => l.startsWith('COLS '))) {
      throw new StepError(`fingerprint ${label} failed: exit ${r.status} ${r.error ?? ''} ${text.split(/\r?\n/).filter((l) => /ERROR/.test(l)).slice(0, 3).join(' | ')}`);
    }
    const parsed = { lines, full: {}, f1: null, cols: null };
    for (const l of lines) {
      let m;
      if ((m = l.match(/^FULL (\S+) rows=(\d+) sha256=([0-9a-f]{64})$/))) parsed.full[m[1]] = { rows: Number(m[2]), sha: m[3] };
      else if ((m = l.match(/^F1 public\.staff_profiles rows=(\d+) sha256=([0-9a-f]{64})$/))) parsed.f1 = { rows: Number(m[1]), sha: m[2] };
      else if ((m = l.match(/^COLS public\.staff_profiles (.*)$/))) parsed.cols = m[1];
    }
    mg2.fingerprints[label] = { tables: Object.keys(parsed.full).length, sha256OfLines: sha256(lines.join('\n')), f1: parsed.f1, cols: parsed.cols };
    log(`fingerprint ${label}`, true, { tables: Object.keys(parsed.full).length, staffProfilesRows: parsed.f1?.rows });
    return parsed;
  }

  async function lockCheck(before) {
    const r = await readOnly(async (q) => ({
      l1: await q(`SELECT l.pid, a.backend_type, a.state, l.mode, l.granted FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
        WHERE l.locktype = 'relation' AND l.relation = 'public.staff_profiles'::regclass AND l.pid <> pg_backend_pid()`),
      l2: await q(`SELECT pid, backend_type, state FROM pg_stat_activity
        WHERE state LIKE 'idle in transaction%' AND pid <> pg_backend_pid()`),
    }));
    const ok = r.l1.length === 0 && r.l2.length === 0;
    log(`L1/L2 before ${before}`, ok, ok ? 'no locks, no open transactions' : r);
    if (!ok) throw new StepError(`L1/L2 before ${before}: other sessions hold locks or open transactions`);
  }

  const w1Roles = () => readOnly(async (q) => (await q("SELECT count(*)::int AS n FROM pg_roles WHERE rolname LIKE 'braunwork\\_website\\_%'"))[0].n);
  const v1 = () => readOnly(async (q) => q(`SELECT r.rolname AS role, m.rolname AS member, g.rolname AS grantor,
       am.admin_option, am.inherit_option, am.set_option
    FROM pg_auth_members am JOIN pg_roles r ON r.oid = am.roleid JOIN pg_roles m ON m.oid = am.member JOIN pg_roles g ON g.oid = am.grantor
    WHERE r.rolname LIKE 'braunwork\\_website\\_%' OR m.rolname LIKE 'braunwork\\_website\\_%' ORDER BY 1, 2, 3`));

  function runSql(label, file, expectTag) {
    alive();
    const r = exec(['psql', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1'], fs.readFileSync(file), ['PGCLIENTENCODING=UTF8']);
    const stdout = r.stdout.toString('utf8');
    // File-safe name: a ':' would become a hidden NTFS stream on Windows.
    fs.writeFileSync(path.join(out, `${label.replace(/[^A-Za-z0-9_-]+/g, '_')}.log`), `--- stdout\n${stdout}\n--- stderr\n${r.stderr}\n--- exit ${r.status}\n`);
    const tags = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const lastTag = tags.at(-1);
    const errors = r.stderr.split(/\r?\n/).filter((l) => /ERROR|DETAIL|HINT|CONTEXT/.test(l)).slice(0, 8);
    const ok = r.status === 0 && lastTag === expectTag && !/\bERROR\b/.test(stdout + r.stderr);
    log(label, ok, { exit: r.status, lastTag, expected: expectTag, errors, timeout: r.error ?? undefined });
    if (!ok) throw new StepError(`${label}: exit ${r.status}, last tag ${lastTag}, expected ${expectTag}${errors.length ? `; ${errors.join(' | ')}` : ''}`);
  }

  // Diagnostic dry run: every statement in its own savepoint, so one error
  // doesn't hide the next; the copy ends in ROLLBACK. `-f -` makes psql
  // prefix each error with its input line ("psql:<stdin>:LINE: ERROR: ...").
  function diagnosticRun(file) {
    alive();
    const r = exec(['psql', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_ROLLBACK=on', '-v', 'ON_ERROR_STOP=0', '-f', '-'],
      fs.readFileSync(file), ['PGCLIENTENCODING=UTF8']);
    const stdout = r.stdout.toString('utf8');
    fs.writeFileSync(path.join(out, 'diagnostic_dry_run.log'), `--- stdout\n${stdout}\n--- stderr\n${r.stderr}\n--- exit ${r.status}\n`);
    const lastTag = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1);
    const sql = fs.readFileSync(file, 'utf8').split('\n');
    // The object a failed statement creates: the nearest CREATE ... name at or
    // above the reported line (the line psql reports is where the statement ends).
    const objectAt = (line) => {
      for (let i = Math.min(line, sql.length) - 1; i >= 0; i--) {
        const m = sql[i].match(/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|TABLE|INDEX|UNIQUE\s+INDEX|TRIGGER|POLICY|ROLE|VIEW|TYPE)\s+(?:IF\s+NOT\s+EXISTS\s+)?("?[\w.]+"?)/i);
        if (m) return m[1].replace(/"/g, '');
        if (/^\s*(DO\s+\$|ALTER\s|GRANT\s|REVOKE\s|COMMENT\s)/i.test(sql[i])) return null;
      }
      return null;
    };
    const errors = [];
    const lines = r.stderr.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^psql:[^:]*:(\d+): ERROR:\s+(.*)$/) ?? lines[i].match(/^()ERROR:\s+(.*)$/);
      if (!m) continue;
      const context = [];
      for (let j = i + 1; j < lines.length && !/^psql:[^:]*:\d+: |^ERROR:/.test(lines[j]) && context.length < 6; j++) {
        if (lines[j].trim()) context.push(lines[j].trimEnd());
      }
      const line = m[1] ? Number(m[1]) : null;
      errors.push({ line, message: m[2], object: line ? objectAt(line) : null, context });
    }
    // Primary vs cascading: an error is "cascading" when its message or context
    // names an object whose own CREATE failed earlier, or it is a later
    // self-check/post-check that fails after an earlier error.
    const failedObjects = [];
    for (const e of errors) {
      const text = `${e.message} ${e.context.join(' ')}`;
      const base = (n) => n.split('.').at(-1);
      const cause = failedObjects.find((o) => text.includes(base(o)));
      const isCheck = /post-check failed|self-check|preflight failed/i.test(e.message);
      e.kind = cause ? 'cascading' : (isCheck && errors.indexOf(e) > 0 ? 'cascading (check after earlier errors)' : 'primary');
      if (cause) e.causedBy = cause;
      if (e.object) failedObjects.push(e.object);
    }
    const summary = { exit: r.status, lastTag, errors: errors.length, primary: errors.filter((e) => e.kind === 'primary').length };
    mg2.diagnostic = { ...summary, list: errors };
    const ok = r.status === 0 && lastTag === 'ROLLBACK' && errors.length === 0 && !/\bERROR\b/.test(r.stderr);
    log('diagnostic dry run (all errors, ends in ROLLBACK)', ok, ok ? summary : { ...summary, list: errors });
    return { ok, lastTag, errors };
  }

  const check = (name, ok, detail) => {
    mg2.comparisons[name] = ok;
    log(name, ok, detail);
    if (!ok) throw new StepError(`${name} failed`);
  };
  const sameExports = (a, b) => a.schema === b.schema && a.roles === b.roles;
  const sameLines = (a, b) => a.lines.join('\n') === b.lines.join('\n');
  const lineDiff = (a, b) => ({ onlyBefore: a.lines.filter((l) => !b.lines.includes(l)).slice(0, 10), onlyAfter: b.lines.filter((l) => !a.lines.includes(l)).slice(0, 10) });

  let lastGood = null; // which baseline evidence should be compared with
  try {
    // Baseline.
    log('MG-2 dry-run copies (prepared before going offline)', true, {
      migration: { sha256: files.migration.sha256.slice(0, 16), changedLine: files.migration.changedLine },
      rollback: { sha256: files.rollback.sha256.slice(0, 16), changedLine: files.rollback.changedLine } });
    for (const [k, spec] of [['migration', MIGRATION], ['rollback', ROLLBACK]]) {
      check(`P1 ${k} hash unchanged`, sha256(fs.readFileSync(files[k].original)) === spec.sha256, spec.sha256.slice(0, 16));
    }
    check('Q1 no W1 roles at baseline', (await w1Roles()) === 0, 'w1_roles = 0');
    const E0 = exportE('E0');
    const D0 = fingerprint('D0');
    check('D0 staff_profiles columns = F1', D0.cols === F1_COLUMNS, D0.cols);
    lastGood = 'E0/D0';
    // Before any SQL is run: the reviewed baseline manifest (run.mjs).
    if (afterBaseline) await afterBaseline(E0);

    // Diagnostic dry run (approved 2026-12-08). Database must be unchanged
    // afterwards; any SQL error stops the session before step 1.
    await lockCheck('diagnostic dry run');
    const diag = diagnosticRun(files.migration.dryRun);
    const Ed = exportE('E_diag');
    check('export after diagnostic run = E0', sameExports(Ed, E0), { Ed, E0 });
    const Dd = fingerprint('D_diag');
    check('fingerprint after diagnostic run = D0', sameLines(Dd, D0), sameLines(Dd, D0) ? 'identical' : lineDiff(D0, Dd));
    check('no W1 roles after diagnostic run', (await w1Roles()) === 0, 'w1_roles = 0');
    if (!diag.ok) {
      throw new StepError(`diagnostic dry run: ${diag.errors.length} SQL error(s) (${diag.errors.filter((e) => e.kind === 'primary').length} primary), last tag ${diag.lastTag}; migration NOT applied`);
    }

    // Step 1: migration dry run.
    await lockCheck('step 1 (migration dry run)');
    runSql('step 1: W1 migration dry run', files.migration.dryRun, 'ROLLBACK');
    const E1 = exportE('E1');
    check('E1 = E0 (schema and roles unchanged by dry run)', sameExports(E1, E0), { E1, E0 });
    const D1 = fingerprint('D1');
    check('D1 = D0 (data unchanged by dry run)', sameLines(D1, D0), sameLines(D1, D0) ? 'identical' : lineDiff(D0, D1));
    check('Q1 still no W1 roles after dry run', (await w1Roles()) === 0, 'w1_roles = 0');

    // Step 2: local apply (A3).
    await lockCheck('step 2 (W1 local apply)');
    runSql('step 2: W1 migration local apply', files.migration.original, 'COMMIT');
    lastGood = 'E0/D0 (step 2 committed: W1 is now applied locally)';
    const V = await readOnly(async (q) => ({
      V1: await q(`SELECT r.rolname AS role, m.rolname AS member, g.rolname AS grantor,
             am.admin_option, am.inherit_option, am.set_option
           FROM pg_auth_members am JOIN pg_roles r ON r.oid = am.roleid JOIN pg_roles m ON m.oid = am.member JOIN pg_roles g ON g.oid = am.grantor
           WHERE r.rolname LIKE 'braunwork\\_website\\_%' OR m.rolname LIKE 'braunwork\\_website\\_%' ORDER BY 1, 2, 3`),
      V2: await q(`SELECT rolname, rolsuper, rolcanlogin, rolinherit, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication
           FROM pg_roles WHERE rolname LIKE 'braunwork\\_website\\_%' ORDER BY rolname`),
      V3: await q(`SELECT pg_get_userbyid(p.proowner) AS owner, count(*)::int AS n
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE (n.nspname = 'braunwork_private' AND (p.proname LIKE 'website\\_%' OR p.proname LIKE 'staff\\_website\\_%'))
              OR (n.nspname = 'public' AND (p.proname LIKE 'website\\_%' OR p.proname = 'admin_set_staff_website_access'))
           GROUP BY 1 ORDER BY 1`),
      V4: (await q(`SELECT (SELECT count(*) FROM braunwork_private.website_documents)::int AS docs,
             (SELECT count(*) FROM braunwork_private.website_document_versions)::int AS versions,
             (SELECT count(*) FROM braunwork_private.website_security_events)::int AS events,
             (SELECT count(*) FROM braunwork_private.website_requests)::int AS requests,
             (SELECT count(*) FROM braunwork_private.website_preview_grants)::int AS grants,
             (SELECT count(*) FROM public.staff_profiles WHERE can_manage_website)::int AS staff_with_access`))[0],
      V5: (await q("SELECT rolbypassrls, rolcreaterole, rolsuper FROM pg_roles WHERE rolname = 'postgres'"))[0],
    }));
    mg2.verification = V;
    check('V1 memberships (3 rows: member postgres, granted by bootstrap superuser, admin only)',
      V.V1.length === 3
        && JSON.stringify(V.V1.map((x) => x.role)) === JSON.stringify(OWNER_ROLES)
        && V.V1.every((x) => x.member === 'postgres' && x.grantor === bootstrap && x.admin_option === true && x.inherit_option === false && x.set_option === false),
      { rows: V.V1, bootstrap });
    check('V2 owner-role attributes all false',
      V.V2.length === 3 && V.V2.every((x) => !x.rolsuper && !x.rolcanlogin && !x.rolinherit && !x.rolbypassrls && !x.rolcreaterole && !x.rolcreatedb && !x.rolreplication), V.V2);
    const v3 = Object.fromEntries(V.V3.map((x) => [x.owner, x.n]));
    check('V3 function owners (access_admin 1, editor 8, publisher 2, postgres 21)',
      JSON.stringify(v3) === JSON.stringify({ braunwork_website_access_admin: 1, braunwork_website_editor: 8, braunwork_website_publisher: 2, postgres: 21 }), v3);
    check('V4 seed rows (2/2/4/0/0/0)',
      V.V4.docs === 2 && V.V4.versions === 2 && V.V4.events === 4 && V.V4.requests === 0 && V.V4.grants === 0 && V.V4.staff_with_access === 0, V.V4);
    check('V5 postgres unchanged (BYPASSRLS t, CREATEROLE t, superuser f)',
      V.V5.rolbypassrls === true && V.V5.rolcreaterole === true && V.V5.rolsuper === false, V.V5);
    const E2 = exportE('E2');
    const D2 = fingerprint('D2');
    {
      const problems = [];
      const names0 = Object.keys(D0.full).sort();
      const names2 = Object.keys(D2.full).sort();
      const expectNames = [...names0, ...W1_TABLES].sort();
      if (JSON.stringify(names2) !== JSON.stringify(expectNames)) problems.push('table list is not baseline + the 5 W1 tables');
      for (const n of names0) {
        if (n === 'public.staff_profiles') {
          if (D2.full[n]?.rows !== D0.full[n].rows) problems.push('staff_profiles row count changed');
          if (D0.full[n].rows > 0 && D2.full[n]?.sha === D0.full[n].sha) problems.push('staff_profiles full hash did not change (new columns expected)');
        } else if (JSON.stringify(D2.full[n]) !== JSON.stringify(D0.full[n])) problems.push(`${n} changed`);
      }
      for (const [t, rows] of Object.entries(W1_COUNTS)) if (D2.full[t]?.rows !== rows) problems.push(`${t} rows ${D2.full[t]?.rows}, expected ${rows}`);
      if (JSON.stringify(D2.f1) !== JSON.stringify(D0.f1)) problems.push('F1 (original staff_profiles columns and values) changed');
      const expectCols = [...D0.cols.split(','), ...W1_STAFF_COLUMNS].sort().join(',');
      if (D2.cols !== expectCols) problems.push(`COLS ${D2.cols}`);
      check('D2 rules (baseline data unchanged, F1 = D0, 4 new columns, W1 seed counts)', problems.length === 0, problems.length ? problems : 'all rules met');
    }
    lastGood = 'E2/D2';

    // Step 3: rollback dry run.
    await lockCheck('step 3 (rollback dry run)');
    runSql('step 3: W1 rollback dry run', files.rollback.dryRun, 'ROLLBACK');
    const E2b = exportE('E2b');
    check('export after rollback dry run = E2', sameExports(E2b, E2), { E2b, E2 });
    const D3 = fingerprint('D3');
    check('D3 = D2 (incl. W1 seed hashes)', sameLines(D3, D2), sameLines(D3, D2) ? 'identical' : lineDiff(D2, D3));
    check('W1 still present after rollback dry run (3 owner roles)', (await w1Roles()) === 3, 'w1_roles = 3');

    // Optional hook (run.mjs --w1-tests only): W1 is applied here.
    if (afterRollbackDryRun) {
      lastGood = 'E2/D2 (W1 applied; the W1 tests ran or were running)';
      await afterRollbackDryRun({ alive, readOnly });
      alive();
      check('W1 still present after the hook (3 owner roles)', (await w1Roles()) === 3, 'w1_roles = 3');
    }

    // Step 4: local rollback apply (A4).
    await lockCheck('step 4 (W1 rollback local apply)');
    runSql('step 4: W1 rollback local apply', files.rollback.original, 'COMMIT');
    lastGood = 'E2/D2 (step 4 committed: W1 is now removed locally)';
    const E3 = exportE('E3');
    check('E3 = E0 (schema and roles back to baseline)', sameExports(E3, E0), { E3, E0 });
    const D4 = fingerprint('D4');
    if (afterRollback) {
      // C3: evidence only; D4 = D0 is not claimed (the rebuild replaces it).
      mg2.d4 = { identicalToD0: sameLines(D4, D0), claimed: false };
      log('D4 recorded (evidence only; D4 = D0 is NOT a pass condition here, the verified rebuild replaces it)', true,
        sameLines(D4, D0) ? 'identical to D0' : { differsFromD0: lineDiff(D0, D4) });
    } else {
      check('D4 = D0 (all data, F1 columns and values, row counts, column list)', sameLines(D4, D0), sameLines(D4, D0) ? 'identical' : lineDiff(D0, D4));
    }
    const v1After = await v1();
    check('V1 after rollback: no W1 memberships', v1After.length === 0, v1After);
    check('no W1 roles after rollback', (await w1Roles()) === 0, 'w1_roles = 0');
    if (afterRollback) {
      mg2.schemaRestored = true;
      log('W1 rollback verified (E3 = E0, no W1 memberships or roles); the verified rebuild follows', true, 'schema restored; data not claimed');
      lastGood = 'E3 = E0 (W1 removed; the rebuild was starting or running)';
      await afterRollback();
      mg2.localDatabaseClean = true;
      log('MG-2 complete', true, 'local database rebuilt and verified (all rebuild checks passed; D4 = D0 not claimed)');
    } else {
      mg2.localDatabaseClean = true;
      log('MG-2 complete', true, 'local database is back at the baseline (E3 = E0, D4 = D0)');
    }
  } catch (e) {
    mg2.failedAt = e.message;
    mg2.localDatabaseClean = false;
    log('MG-2 stopped', false, e.message);
    report.blockers.push(`MG-2: ${e.message}`);
    // Evidence only (read-only), then stop. Never a rollback or reset here.
    if (isRunning() && lastGood !== null) {
      const evidence = { compareWith: lastGood };
      try { evidence.E = exportE('EVIDENCE_E'); } catch (x) { evidence.E = x.message; }
      try { evidence.D = fingerprint('EVIDENCE_D').lines.length; } catch (x) { evidence.D = x.message; }
      try {
        evidence.L2 = await readOnly(async (q) => q(`SELECT pid, backend_type, state FROM pg_stat_activity
          WHERE state LIKE 'idle in transaction%' AND pid <> pg_backend_pid()`));
      } catch (x) { evidence.L2 = x.message; }
      try { evidence.w1Roles = await w1Roles(); } catch (x) { evidence.w1Roles = x.message; }
      try { evidence.V1 = await v1(); } catch (x) { evidence.V1 = x.message; }
      mg2.evidence = evidence;
      log('failure evidence (read-only)', true, evidence);
    }
    if (!(e instanceof StepError)) throw e;
  }
}

export { StepError };
