// Shared database stage runner (written 2026-12-11 under the owner's
// approval of 2026-12-11: Migration A, then the last-admin fix, then W1, on
// the shared Supabase database, each after read-only checks and a dry run).
//
// Runs in a console window that only the OWNER types into:
//   node tools/shared-db/apply.mjs
// It asks for the Session pooler connection string as the Supabase
// dashboard shows it: either with [YOUR-PASSWORD] still in it, and then for
// the database password (hidden), or with the password already in it (the
// screen is cleared right after that paste). The password stays in this
// process's memory; it is handed to Docker as the environment variable
// PGPASSWORD (by name, never on a command line) and is never written to
// disk or printed.
//
// The stage ran on the shared database on 2026-12-12: Migration A was
// already there (--from=P3), the fix and W1 were applied. A further run
// needs the owner's new approval.
//
// psql, pg_dump and pg_dumpall run in the pinned local image
// (docker run --rm, no published ports, --pull never). One phase at a time;
// after each phase the runner writes its results to
// tools/shared-db/.out/<run>/ (git-ignored) and WAITS until Claude Code has
// read them and created GO-<next phase> in that folder (or STOP to end).
//
// Safety: only the three reviewed, SHA-256-pinned files change anything, and
// each of them runs in one transaction with its own preflight and
// post-checks (all-or-nothing). Dry runs are exact copies with only the
// final COMMIT line changed to ROLLBACK. The read-only files run in
// BEGIN READ ONLY ... ROLLBACK; verify.sql (the functional checks) runs in
// one transaction that always ends in ROLLBACK, after every committed
// change: public inquiries after Migration A, also staff updates and the
// last-administrator rule after the fix, also the W1 read paths after W1.
// Nothing here resets, drops, truncates or deletes company data. Any
// unexpected result stops the runner before the next phase.
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { MIGRATION as W1 } from '../offline-db-session/mg2.mjs';
import { ADMIN_FIX, MIGRATION_A } from '../offline-db-session/rebuild.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..');
export const IMAGE = 'ghcr.io/supabase/postgres:17.11.0.006';
export const APP_NAME = 'braunwork-shared-runner';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// The three changes, in the approved order. commitLine/commitText: the one
// line a dry run changes to ROLLBACK.
export const CHANGES = Object.freeze({
  migration_a: Object.freeze({ file: MIGRATION_A.file, sha256: MIGRATION_A.sha256, commitLine: MIGRATION_A.commitLine, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  fix: Object.freeze({ file: ADMIN_FIX.file, sha256: ADMIN_FIX.sha256, commitLine: ADMIN_FIX.commitLine, commitText: 'COMMIT;', notices: ADMIN_FIX.notices }),
  w1: Object.freeze({ file: W1.file, sha256: W1.sha256, commitLine: W1.commitLine, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
});

// MG-1: one W1 object present before the W1 preflight (inside the same,
// never committed transaction) must make the preflight refuse.
export const MG1_PROBE = 'CREATE ROLE braunwork_website_editor NOLOGIN;  -- MG-1 probe (this transaction is never committed)';
export const MG1_EXPECTED = 'W1 preflight failed: a braunwork_website_* role already exists';

// Expected schema exports from the local tests (evidence; a mismatch pauses
// for review like every phase, it does not stop by itself).
export const LOCAL_EXPECTED = Object.freeze({
  // Before any change: the committed baseline (supabase/roles.sql and the
  // three migrations) replayed on the pinned image, exported with these
  // commands (both rehearsals of 2026-12-11 gave this value).
  before: 'dbe20c142fcab929bed0b9447d818effab0e21500117a06777189c7692109956',
  // After Migration A: the reviewed manifest value before Revision 1 (and
  // both rehearsals' export after Migration A).
  afterMigrationA: 'e00f431a4f4392a9a11bcf0630e5c7e2b64fcc89633d91e76f596ef8ca711365',
  // baselineManifest.mjs Revision 1 (Migration A + the fix on the baseline).
  afterFix: '7b9e48798e0f5b8f9ed3af2009342c8905c75c137042db41dca93869b3cd709d',
  // After W1 on top of that: the local Session 3 export after the W1 apply
  // (E2 of 2026-12-11T03-16-27-268Z-w1tests) with only the fix's renames
  // applied; the rehearsal of 2026-12-11 produced exactly this value.
  afterW1: 'bd8f48e92ec90fb848491ba1eb0fe6b1128d77311b664218e21f4376f215e692',
});

const exportArgs = Object.freeze({
  schema: ['pg_dump', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=w1dryrun'],
  roles: ['pg_dumpall', '--roles-only', '--no-role-passwords', '--restrict-key=w1dryrun'],
});

// The optional backup copy before the first change: these two schemas hold
// every table the three changes touch. Not included (the changes do not
// touch them): sign-in accounts (auth) and uploaded files (storage).
export const BACKUP_SCHEMAS = Object.freeze(['public', 'braunwork_private']);

// ---- Pure helpers (unit-tested) ----

// "schema.table" for every TABLE DATA entry of a pg_restore -l listing
// (lines like "4012; 0 16501 TABLE DATA public inquiries postgres").
export function tablesInToc(listing) {
  return listing.split(/\r?\n/).map((l) => l.match(/^\d+; \d+ \d+ TABLE DATA (\S+) (\S+) \S+$/)).filter(Boolean)
    .map((m) => `${m[1]}.${m[2]}`).sort();
}

export function pinProblems(repo = REPO, fsi = fs) {
  const problems = [];
  for (const [key, c] of Object.entries(CHANGES)) {
    let bytes;
    try { bytes = fsi.readFileSync(path.join(repo, c.file)); } catch { problems.push(`${key}: ${c.file} cannot be read`); continue; }
    if (sha256(bytes) !== c.sha256) problems.push(`${key}: ${c.file} is not the pinned file`);
    const lines = bytes.toString('utf8').split('\n').map((l) => l.replace(/\r$/, ''));
    if (lines[c.commitLine - 1] !== c.commitText) problems.push(`${key}: line ${c.commitLine} is not the final COMMIT line`);
  }
  return problems;
}

// An exact copy of the file with only the pinned COMMIT line changed to
// ROLLBACK (line endings kept). Throws if anything else would differ.
export function dryRunCopy(bytes, change) {
  const text = bytes.toString('utf8');
  const lines = text.split('\n');
  const i = change.commitLine - 1;
  const cr = lines[i].endsWith('\r') ? '\r' : '';
  if (lines[i].replace(/\r$/, '') !== change.commitText) throw new Error(`line ${change.commitLine} is not the final COMMIT line`);
  const copy = [...lines];
  copy[i] = `ROLLBACK;${cr}`;
  const changed = copy.filter((l, k) => l !== lines[k]).length;
  if (changed !== 1) throw new Error('the dry-run copy must differ in exactly one line');
  if (copy.slice(0, i + 1).some((l) => /^COMMIT\b/.test(l))) throw new Error('the dry-run copy still contains a COMMIT line');
  // After the final line: nothing, or exactly one /* ... */ block that psql
  // never runs (Migration A's reference-only Migrations B/C).
  const rest = copy.slice(i + 1).join('\n').trim();
  if (rest !== '' && !(rest.startsWith('/*') && rest.endsWith('*/') && rest.split('/*').length === 2 && rest.split('*/').length === 2)) {
    throw new Error('only one reference-only /* ... */ block may follow the final line');
  }
  return Buffer.from(copy.join('\n'), 'utf8');
}

// The W1 dry-run copy with the MG-1 probe inserted right before the
// preflight DO block (after BEGIN and the SET LOCAL lines).
export function mg1Copy(bytes) {
  const dry = dryRunCopy(bytes, CHANGES.w1).toString('utf8');
  const lines = dry.split('\n');
  const at = lines.findIndex((l) => l.replace(/\r$/, '') === 'DO $preflight$');
  const begin = lines.findIndex((l) => l.replace(/\r$/, '') === 'BEGIN;');
  if (at < 0 || begin < 0 || begin > at) throw new Error('W1: BEGIN; and DO $preflight$ not found in order');
  lines.splice(at, 0, MG1_PROBE);
  return Buffer.from(lines.join('\n'), 'utf8');
}

export const lastTag = (stdout) => stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1) ?? null;
export const noticesOf = (stderr) => stderr.split(/\r?\n/).map((l) => l.match(/NOTICE:\s+(.*)$/)?.[1]).filter(Boolean);
export const errorsOf = (stderr) => stderr.split(/\r?\n/).map((l) => l.match(/(?:ERROR|FATAL):\s+(.*)$/)?.[1]).filter(Boolean);

// "key|json" lines from the read-only files.
export function parseKv(stdout) {
  const out = {};
  for (const line of stdout.split(/\r?\n/)) {
    const k = line.indexOf('|');
    if (k <= 0) continue;
    const key = line.slice(0, k);
    const raw = line.slice(k + 1);
    try { out[key] = JSON.parse(raw); } catch { out[key] = raw; }
  }
  return out;
}

// What a change run must show. kind: 'dry' | 'apply' | 'mg1'.
export function judgeChange(kind, change, r) {
  const problems = [];
  const errors = errorsOf(r.stderr);
  if (kind === 'mg1') {
    if (r.status !== 3) problems.push(`psql exit ${r.status}, expected 3 (stopped by the W1 preflight)`);
    if (!errors.some((e) => e.includes(MG1_EXPECTED))) problems.push('the W1 preflight did not report the present W1 role');
    if (/^COMMIT$/m.test(r.stdout)) problems.push('a COMMIT tag appeared');
    return problems;
  }
  const want = kind === 'dry' ? 'ROLLBACK' : 'COMMIT';
  if (r.status !== 0) problems.push(`psql exit ${r.status}`);
  if (errors.length) problems.push(`errors: ${errors.join(' | ').slice(0, 400)}`);
  const tag = lastTag(r.stdout);
  if (tag !== want) problems.push(`last command tag ${tag}, expected ${want}`);
  if (kind === 'dry' && /^COMMIT$/m.test(r.stdout)) problems.push('a COMMIT tag appeared in a dry run');
  for (const n of change.notices ?? []) if (!noticesOf(r.stderr).some((x) => x.startsWith(n))) problems.push(`NOTICE missing: ${n}`);
  return problems;
}

// What the functional checks (sql/verify.sql) must show. level: 1 after
// Migration A (public inquiries), 2 after the fix (plus staff updates and
// the last-administrator rule), 3 after W1 (plus the W1 read paths).
// v: the result of the read-only run; before, after: the state snapshots
// taken before the first change and right after the checks.
export const VERIFY_BW001 = 'BW001 At least one active administrator must remain';
export const VERIFY_DENIED = Object.freeze({
  submit: 'permission denied for function submit_public_inquiry_idempotent',
  published: 'permission denied for function website_get_published',
});
export function judgeVerify(level, v, before, after) {
  const problems = [];
  const val = v.values ?? {};
  const notices = (v.notices ?? []).filter((n) => n.startsWith('VERIFY '));
  const errors = v.errors ?? [];
  const is = (key, want) => {
    const got = val[key];
    const same = got !== null && typeof got === 'object' && Object.keys(got).length === Object.keys(want).length
      && Object.keys(want).every((k) => got[k] === want[k]);
    if (!same) problems.push(`${key}: ${JSON.stringify(got ?? null)}, expected ${JSON.stringify(want)}`);
  };
  if (v.status !== 0) problems.push(`psql exit ${v.status}`);
  if (val.verify_level?.level !== level) problems.push(`the checks ran at level ${val.verify_level?.level ?? 'unknown'}, expected ${level}`);

  // Level 1 and up: public inquiries (created once, then 'duplicate').
  is('verify_submit_first', { result: 'created', has_id: true });
  is('verify_submit_again', { result: 'duplicate', has_id: true });
  is('verify_submit_rows', { inquiries: 1, jobs: 1, job_status: 'pending', reservations: 1 });

  // Level 2 and up: staff updates and the last-administrator rule.
  if (level >= 2) {
    const n = Number(notices.map((x) => x.match(/^VERIFY active administrators: (\d+)$/)?.[1]).find(Boolean) ?? NaN);
    if (!Number.isInteger(n) || n < 1) {
      problems.push('the last-administrator rule was not exercised (no active administrator reported)');
    } else {
      const want = [`VERIFY active administrators: ${n}`, 'VERIFY staff update allowed (role kept): 1 row(s)',
        `VERIFY demotions allowed while another administrator remained: ${n - 1}`,
        `VERIFY BW001 result (demote): ${VERIFY_BW001}`, `VERIFY BW001 result (deactivate): ${VERIFY_BW001}`];
      for (const w of want) if (!notices.includes(w)) problems.push(`NOTICE missing: ${w}`);
      for (const x of notices) if (!want.includes(x)) problems.push(`unexpected NOTICE: ${x}`);
      if (after?.staff?.active_admins !== n) problems.push(`active administrators afterwards: ${after?.staff?.active_admins}, during the check: ${n}`);
    }
    is('verify_staff_restored', { active_admins: after?.staff?.active_admins, active_staff: after?.staff?.active_staff, inactive: after?.staff?.inactive });
  } else {
    if (notices.length) problems.push(`staff checks ran at level ${level}: ${notices.join(' | ')}`);
    if ('verify_staff_restored' in val) problems.push(`verify_staff_restored present at level ${level}`);
  }

  // Level 3: the W1 read paths (the two documents, published content).
  if (level >= 3) {
    const p = val.verify_w1_published;
    const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
    if (!(isObject(p) && isObject(p.contact) && isObject(p.footer))) problems.push('verify_w1_published: no contact and footer content');
    is('verify_w1_documents', { type: 'array', size: 2 });
  } else {
    for (const k of ['verify_w1_published', 'verify_w1_documents']) if (k in val) problems.push(`${k} present at level ${level}`);
  }

  // anon must be refused: exactly these errors, each once, and no result.
  const wantErrors = level >= 3 ? [VERIFY_DENIED.submit, VERIFY_DENIED.published] : [VERIFY_DENIED.submit];
  for (const w of wantErrors) if (errors.filter((e) => e === w).length !== 1) problems.push(`expected exactly once: ${w}`);
  for (const e of errors) if (!wantErrors.includes(e)) problems.push(`unexpected error: ${e}`.slice(0, 300));
  for (const k of ['verify_anon_submit', 'verify_anon_published']) if (k in val) problems.push(`${k}: anon was allowed to call the function`);

  // Nothing was kept: staff data as before the first change, no test rows.
  if (!before?.staff_f1?.sha256 || after?.staff_f1?.sha256 !== before.staff_f1.sha256) problems.push('the staff_profiles data fingerprint differs from the one before the first change');
  if (!Number.isInteger(before?.usage_inquiries?.self_test_rows) || after?.usage_inquiries?.self_test_rows !== before.usage_inquiries.self_test_rows) problems.push('the number of test inquiries (example.test addresses) changed or could not be read');
  return problems;
}

// The first connection decides whether anything else is tried: a failed
// sign-in is never repeated by this program (Supabase blocks an address for
// a while after repeated wrong passwords). The text comes from psql and
// names at most the host and the user, never the password.
export function firstConnectionProblem(pre) {
  if (pre?.status === 0 && pre.values?.identity) return null;
  const detail = pre?.errors?.length ? pre.errors.join(' | ') : pre?.timeout ? `no answer (${pre.timeout})` : 'no details; see P0_preflight.err.txt';
  const signIn = /authentication|SASL|circuit breaker/i.test(detail);
  return `could not read the database (psql exit ${pre?.status}: ${detail})${signIn
    ? '. The database password was not accepted: do not try again several times in a row, tell Claude Code first' : ''}`;
}

// ---- Process plumbing ----

export function makeRunner({ conn, out, spawn = spawnSync, log = console.log }) {
  const env = { ...process.env, PGHOST: conn.host, PGPORT: String(conn.port), PGUSER: conn.user, PGDATABASE: conn.database,
    PGSSLMODE: conn.sslmode, PGAPPNAME: APP_NAME, PGCONNECT_TIMEOUT: '20', PGPASSWORD: conn.password };
  const docker = (tool, args, input, timeout) => {
    const r = spawn('docker', ['run', '--rm', '-i', '--pull', 'never', ...(conn.network ? ['--network', conn.network] : []),
      ...['PGHOST', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGSSLMODE', 'PGAPPNAME', 'PGCONNECT_TIMEOUT', 'PGPASSWORD'].flatMap((n) => ['-e', n]),
      '--entrypoint', tool, IMAGE, ...args], { input, env, timeout, windowsHide: true, maxBuffer: 512 * 1024 * 1024 });
    return { status: r.status, stdout: (r.stdout ?? Buffer.alloc(0)), stderr: (r.stderr ?? Buffer.alloc(0)).toString('utf8'), error: r.error?.message };
  };
  const save = (name, content) => fs.writeFileSync(path.join(out, name), content);
  return {
    // vars: psql variables for the file (-v name=value); the names and
    // values are fixed in this program, never typed in.
    readOnly(label, file, vars = {}) {
      // Our own check files: line endings normalised (Git may check them
      // out with CR LF on Windows; psql meta-commands must see plain LF).
      const input = Buffer.from(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), 'utf8');
      const r = docker('psql', ['-X', '-q', '-A', '-t', '-F', '|', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`])], input, 120000);
      const stdout = r.stdout.toString('utf8');
      save(`${label}.out.txt`, stdout);
      save(`${label}.err.txt`, r.stderr);
      return { status: r.status, values: parseKv(stdout), errors: errorsOf(r.stderr), notices: noticesOf(r.stderr), timeout: r.error };
    },
    change(label, input) {
      const r = docker('psql', ['-X', '-v', 'ON_ERROR_STOP=1'], input, 600000);
      const stdout = r.stdout.toString('utf8');
      save(`${label}.log`, `--- stdout\n${stdout}\n--- stderr\n${r.stderr}\n--- exit ${r.status}\n`);
      return { status: r.status, stdout, stderr: r.stderr, timeout: r.error };
    },
    exportE(label) {
      const result = {};
      for (const [kind, args] of Object.entries(exportArgs)) {
        const [tool, ...rest] = args;
        const r = docker(tool, rest, undefined, 300000);
        if (r.status !== 0 || r.stdout.length === 0) {
          result[kind] = null;
          result[`${kind}Error`] = errorsOf(r.stderr).join(' | ').slice(0, 300) || `exit ${r.status} ${r.error ?? ''}`;
          continue;
        }
        save(`${label}_${kind}.sql`, r.stdout);
        result[kind] = sha256(r.stdout);
      }
      log(`  export ${label}: schema ${result.schema?.slice(0, 16) ?? 'FAILED'}…, roles ${result.roles?.slice(0, 16) ?? 'not available'}…`);
      return result;
    },
    // A copy (structure and data) of the two project schemas in pg_dump's
    // custom format, saved in the git-ignored results folder. The content
    // is confidential company data: it is never printed, parsed or logged
    // here. Only the archive's table of contents is read back (object
    // names, no rows), which also proves the file is a readable archive.
    backup(label) {
      const r = docker('pg_dump', ['-Fc', ...BACKUP_SCHEMAS.flatMap((s) => ['-n', s])], undefined, 600000);
      if (r.status !== 0 || r.stdout.length === 0) {
        return { ok: false, error: errorsOf(r.stderr).join(' | ').slice(0, 300) || `pg_dump exit ${r.status} ${r.error ?? ''}`.trim() };
      }
      const file = `${label}.dump`;
      save(file, r.stdout);
      const toc = docker('pg_restore', ['-l'], r.stdout, 120000);
      const tables = toc.status === 0 ? tablesInToc(toc.stdout.toString('utf8')) : [];
      const ok = toc.status === 0 && tables.length > 0;
      return { ok, file, bytes: r.stdout.length, sha256: sha256(r.stdout), tables,
        ...(ok ? {} : { error: toc.status === 0 ? 'the archive lists no table data' : `the archive could not be read back (pg_restore exit ${toc.status})` }) };
    },
  };
}

// ---- Connection details ----

// The Session pooler string as the dashboard shows it (password placeholder
// still in it). Anything else is refused without echoing it.
const POOLER = /^postgres(?:ql)?:\/\/(postgres\.[a-z0-9]{20}):\[YOUR-PASSWORD\]@(aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com):5432\/postgres$/;
export function parsePoolerString(s) {
  const m = String(s ?? '').trim().match(POOLER);
  return m ? { user: m[1], host: m[2], port: 5432, database: 'postgres', sslmode: 'require' } : null;
}

// The same Session pooler text with the password already in the place of
// [YOUR-PASSWORD] (people follow Supabase's own hint and fill it in). The
// password is read as libpq reads a connection URI (percent-decoded; square
// brackets left around it are dropped). It is used for this run only and is
// never shown, stored or logged by this program.
const POOLER_FILLED = /^postgres(?:ql)?:\/\/(postgres\.[a-z0-9]{20}):(.+)@(aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com):5432\/postgres$/;
export function parseFilledPoolerString(s) {
  const t = String(s ?? '').trim();
  if (parsePoolerString(t)) return null;
  const m = t.match(POOLER_FILLED);
  if (!m) return null;
  let password = m[2];
  if (/^\[.+\]$/.test(password)) password = password.slice(1, -1);
  try { password = decodeURIComponent(password); } catch { /* not percent-encoded: taken as it is */ }
  password = cleanSecret(password);
  return password ? { user: m[1], host: m[3], port: 5432, database: 'postgres', sslmode: 'require', password } : null;
}

// Why a pasted text is not accepted: one of a few fixed sentences. The text
// itself is never repeated or stored (it may contain a password).
export function connectionTextProblem(s) {
  const t = String(s ?? '').trim();
  if (parsePoolerString(t) || parseFilledPoolerString(t)) return null;
  if (!t) return 'nothing was pasted';
  if (!/^postgres(?:ql)?:\/\//.test(t)) return 'that is not a connection text (it does not start with postgresql://)';
  if (/@db\.[a-z0-9]+\.supabase\.co:/.test(t)) return 'that is the "Direct connection" text; the "Session pooler" text is needed';
  if (/\.pooler\.supabase\.com:6543\//.test(t)) return 'that is the "Transaction pooler" text (port 6543); the "Session pooler" text (port 5432) is needed';
  if (/\.pooler\.supabase\.com:5432\/postgres\?/.test(t)) return 'the text has extra settings after /postgres; the plain "Session pooler" text is needed';
  if (/\.pooler\.supabase\.com:5432\/postgres$/.test(t) && !t.includes(':[YOUR-PASSWORD]@')) {
    return 'the text must still contain [YOUR-PASSWORD] exactly as Supabase shows it (the password is typed at a later question, never inside this text)';
  }
  const port = /:5432\/[^/]*$/.test(t) ? '5432' : /:6543\/[^/]*$/.test(t) ? '6543' : 'other';
  return `the text is not in the form Supabase shows for the "Session pooler" (placeholder ${t.includes('[YOUR-PASSWORD]') ? 'present' : 'missing'}, `
    + `pooler address ${/\.pooler\.supabase\.com/.test(t) ? 'present' : 'missing'}, port ${port})`;
}
export const MAX_TEXT_TRIES = 5;

// 'y'/'yes' → true, 'n'/'no' → false, anything else → null (asked again).
export function parseYesNo(answer) {
  const a = String(answer ?? '').trim().toLowerCase();
  return a === 'y' || a === 'yes' ? true : a === 'n' || a === 'no' ? false : null;
}

// What a terminal may add around a pasted secret: bracketed-paste markers
// and stray control characters. Everything printable is kept as typed.
export function cleanSecret(raw) {
  // eslint-disable-next-line no-control-regex
  return String(raw ?? '').replace(/\u001b\[20[01]~/g, '').replace(/[\u0000-\u001f\u007f]/g, '');
}

// One reader for all visible questions (closing and re-opening a reader on
// the same input can lose typed-ahead text).
function visiblePrompts() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, historySize: 0 });
  let closed = false;
  let pending = null;
  rl.on('close', () => { closed = true; if (pending) pending(new Error('input closed. Nothing was done.')); });
  return {
    ask: (question) => new Promise((resolve, reject) => {
      if (closed) { reject(new Error('input closed. Nothing was done.')); return; }
      pending = reject;
      rl.question(question, (a) => { pending = null; resolve(a); });
    }),
    close: () => { pending = null; rl.close(); },
  };
}
function askHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) { reject(new Error('the password prompt needs an interactive terminal')); return; }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const done = (fn) => { stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', onData); process.stdout.write('\n'); fn(); };
    function onData(chunk) {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') { done(() => resolve(value)); return; }
        if (c === '\u0003') { done(() => reject(new Error('cancelled'))); return; }
        if (c === '\u007f' || c === '\b') { value = value.slice(0, -1); continue; }
        value += c;
      }
    }
    stdin.on('data', onData);
  });
}

// A note about where a real start stands, for Claude Code to read instead
// of the screen: stage names and this program's own fixed messages only,
// never anything that was typed or pasted. Writing it never stops a run.
const START_NOTE = path.join(HERE, '.out', 'last-start.json');
export function noteStart(stage, extra = {}, file = START_NOTE) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, stage, ...extra })}\n`);
  } catch { /* a note only */ }
}

// Clears the window and what can be scrolled back to: a pasted text may
// contain a password and must not stay on the screen.
const CLEAR_SCREEN = '\u001b[2J\u001b[3J\u001b[H';

// The questions of a real run, in order: the connection string and the
// backup question (visible), then the password (hidden; not asked when the
// pasted text already contains it). Nothing is connected or changed here.
// A text that is not accepted is asked for again (with the reason), a few
// times. note() gets fixed stage names and the fixed reason sentences only.
export async function askConnection(say = console.log, note = () => {}, write = (t) => process.stdout.write(t)) {
  say('Shared database stage: Migration A, then the last-admin fix, then W1.\n');
  say('Paste the "Session pooler" connection string from the Supabase dashboard');
  say('(as it is shown there, or with the database password already filled in).');
  // The two visible questions share one reader; the hidden one comes last.
  const visible = visiblePrompts();
  let parsed;
  let wantBackup;
  try {
    let refused = null;
    for (let tries = 1; !parsed; tries += 1) {
      note('waiting for the connection text', refused ? { tries, refused } : {});
      const text = await visible.ask('Connection string: ');
      write(CLEAR_SCREEN);
      refused = connectionTextProblem(text);
      if (!refused) { parsed = parsePoolerString(text) ?? parseFilledPoolerString(text); break; }
      if (tries >= MAX_TEXT_TRIES) throw new Error(`the connection text was not accepted ${tries} times (last reason: ${refused}). Nothing was done.`);
      say(`Not accepted: ${refused}.`);
      say('Nothing was done. Copy the "Session pooler" text again, paste it here and press Enter.');
    }
    say(`Connection text accepted${parsed.password ? ' (with the password that was in it; it is not saved anywhere)' : ''}.`);
    say('\nBackup copy (recommended): before any change, the project tables can be copied');
    say('into a file on this PC. It stays in a results folder of this project that Git ignores.');
    note('waiting for the backup answer');
    for (wantBackup = null; wantBackup === null;) {
      wantBackup = parseYesNo(await visible.ask('Save a backup copy first? Type y or n, then press Enter: '));
    }
  } finally { visible.close(); }
  say('');
  if (parsed.password) {
    note('questions answered');
    return { conn: parsed, wantBackup };
  }
  note('waiting for the password');
  const password = cleanSecret(await askHidden('Database password (nothing appears while you type or paste; then press Enter): '));
  if (!password) throw new Error('no password entered. Nothing was done.');
  note('questions answered');
  return { conn: { ...parsed, password }, wantBackup };
}

// ---- Phases ----

export const PHASES = Object.freeze([
  { id: 'P0', title: 'Read-only checks and the "before" export' },
  { id: 'P1', title: 'Migration A dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P2', title: 'Migration A (COMMIT), then the inquiry checks (rolled back)' },
  { id: 'P3', title: 'Last-admin fix dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P4', title: 'Last-admin fix (COMMIT), then the inquiry and staff checks (rolled back)' },
  { id: 'P5', title: 'W1 checks: MG-1 (refuses when a W1 role exists) and MG-6 dry run (ROLLBACK)' },
  { id: 'P6', title: 'W1 (COMMIT)' },
  { id: 'P7', title: 'Functional checks: inquiries, staff, W1 (one transaction, always ROLLBACK)' },
]);

class Stop extends Error {}

async function main() {
  const argv = process.argv.slice(2);
  const rehearsal = argv.includes('--rehearsal');
  const autoGo = argv.includes('--auto-go');
  const from = (argv.find((a) => a.startsWith('--from=')) ?? '--from=P1').slice(7);
  if (autoGo && !rehearsal) throw new Error('--auto-go is only allowed with --rehearsal');
  if (!PHASES.some((p) => p.id === from) || from === 'P0') throw new Error(`--from must be one of P1..P7 (P0 always runs first)`);

  const pins = pinProblems();
  if (pins.length) throw new Error(`pinned files differ: ${pins.join('; ')}`);
  const img = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], { windowsHide: true });
  if (img.status !== 0) throw new Error(`the pinned image ${IMAGE} is not available locally (no download is allowed)`);

  let conn;
  let wantBackup;
  if (rehearsal) {
    conn = { host: process.env.BW_REHEARSAL_HOST, port: 5432, user: 'postgres', database: 'postgres', sslmode: 'disable',
      network: process.env.BW_REHEARSAL_NETWORK, password: process.env.BW_REHEARSAL_PASSWORD };
    if (!conn.host || !conn.network || !conn.password || !/^bw-rehearsal-/.test(conn.host) || !/^bw-rehearsal-/.test(conn.network)) {
      throw new Error('rehearsal needs BW_REHEARSAL_HOST, BW_REHEARSAL_NETWORK (both bw-rehearsal-*) and BW_REHEARSAL_PASSWORD');
    }
    wantBackup = argv.includes('--backup');
  } else {
    ({ conn, wantBackup } = await askConnection(console.log, noteStart));
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = path.join(HERE, '.out', `${stamp}-${rehearsal ? 'rehearsal' : 'shared'}`);
  fs.mkdirSync(out, { recursive: true });
  if (!rehearsal) noteStart('running', { folder: path.basename(out) });
  const status = { started: new Date().toISOString(), target: rehearsal ? 'rehearsal container' : 'shared database (Session pooler)', from, phases: {} };
  const writeStatus = () => fs.writeFileSync(path.join(out, 'status.json'), `${JSON.stringify(status, null, 2)}\n`);
  writeStatus();
  const say = (s) => console.log(s);
  say(`\nResults folder: ${path.relative(REPO, out)}`);
  const run = makeRunner({ conn, out, log: say });
  const sql = (f) => path.join(HERE, 'sql', f);
  const bytesOf = (key) => fs.readFileSync(path.join(REPO, CHANGES[key].file));
  const exports = {};

  const waitFor = async (id) => {
    if (autoGo) return;
    status.waitingFor = id;
    writeStatus();
    say(`\nWaiting for Claude Code to review the results before ${id} (nothing is running; safe to wait).`);
    for (;;) {
      if (fs.existsSync(path.join(out, 'STOP'))) throw new Stop(`stopped before ${id} (STOP file)`);
      if (fs.existsSync(path.join(out, `GO-${id}`))) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    delete status.waitingFor;
  };
  const phaseResult = (id, data) => {
    status.phases[id] = { ...data, finished: new Date().toISOString() };
    fs.writeFileSync(path.join(out, `phase-${id}.json`), `${JSON.stringify(data, null, 2)}\n`);
    writeStatus();
  };
  const stopIf = (id, problems, data) => {
    if (problems.length) { phaseResult(id, { ok: false, problems, ...data }); throw new Stop(`${id} stopped: ${problems.join('; ')}`); }
  };
  const state = (label) => run.readOnly(label, sql('state.sql'));
  // The functional checks after a committed change (everything they do is
  // rolled back), then the state snapshot, judged against the state before
  // the first change.
  let stateBefore = null;
  const verify = (id, level, data) => {
    say(`  functional checks (level ${level}): running…`);
    const v = run.readOnly(`${id}_verify`, sql('verify.sql'), { verify_level: level });
    data.verify = v.values;
    data.verifyNotices = v.notices;
    data.verifyErrors = v.errors;
    data.state = state(`${id}_state`).values;
    data.verifyProblems = judgeVerify(level, v, stateBefore, data.state);
    say(`  functional checks (level ${level}): ${data.verifyProblems.length ? `PROBLEM: ${data.verifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
    return data.verifyProblems;
  };
  const change = (id, key, kind) => {
    const c = CHANGES[key];
    const input = kind === 'apply' ? bytesOf(key) : kind === 'dry' ? dryRunCopy(bytesOf(key), c) : mg1Copy(bytesOf(key));
    say(`  ${key} ${kind}: running…`);
    // Wall time of the whole psql run (evidence: a W1 dry run holds the
    // staff_profiles lock about as long as the real apply will).
    const t0 = Date.now();
    const r = run.change(`${id}_${key}_${kind}`, input);
    const ms = Date.now() - t0;
    const problems = judgeChange(kind, c, r);
    say(`  ${key} ${kind}: ${problems.length ? `PROBLEM: ${problems.join('; ')}` : 'as expected'} (${(ms / 1000).toFixed(1)} s)`);
    return { problems, notices: noticesOf(r.stderr), errors: errorsOf(r.stderr), lastTag: lastTag(r.stdout), exit: r.status, ms };
  };
  const sameAs = (a, b) => a?.schema && a.schema === b?.schema && (a.roles ?? null) === (b?.roles ?? null);

  const order = PHASES.map((p) => p.id);
  const runs = (id) => order.indexOf(id) >= order.indexOf(from);
  try {
    // P0 always: read-only only.
    say(`\n${PHASES[0].id}: ${PHASES[0].title}`);
    const pre = run.readOnly('P0_preflight', sql('preflight.sql'));
    // A failed first connection ends the run here, before any second attempt.
    const noConnection = firstConnectionProblem(pre);
    if (noConnection) stopIf('P0', [noConnection], { preflight: pre.values, preflightErrors: pre.errors });
    const st0 = state('P0_state');
    stateBefore = st0.values;
    exports.E0 = run.exportE('E0');
    const p0 = [];
    if (pre.values.identity.current_user !== 'postgres') p0.push(`connected as ${pre.values.identity.current_user}, not postgres`);
    if (!exports.E0.schema) p0.push(`the schema export failed: ${exports.E0.schemaError}`);
    // The backup copy, if asked for, must exist before any change: a failed
    // backup stops here (only when nothing else has failed already).
    let backup = { requested: wantBackup === true };
    if (wantBackup && p0.length === 0) {
      say('  backup: copying the project tables…');
      backup = { requested: true, ...run.backup('P0_backup') };
      say(`  backup: ${backup.ok ? `saved (${backup.tables.length} tables, ${Math.ceil(backup.bytes / 1024)} KB)` : `FAILED: ${backup.error}`}`);
      if (!backup.ok) p0.push(`the backup copy failed: ${backup.error}`);
    }
    stopIf('P0', p0, { preflight: pre.values, state: st0.values, backup });
    const local0 = { expectedSchema: LOCAL_EXPECTED.before, matches: exports.E0.schema === LOCAL_EXPECTED.before };
    say(`  schema export ${local0.matches ? 'EQUALS' : 'DIFFERS FROM'} the committed baseline as replayed locally (before any change)`);
    phaseResult('P0', { ok: true, preflight: pre.values, preflightErrors: pre.errors, state: st0.values, stateErrors: st0.errors, export: exports.E0, localComparison: local0, backup });
    say('  P0 done (read-only).');

    for (const ph of PHASES.slice(1)) {
      if (!runs(ph.id)) continue;
      await waitFor(ph.id);
      say(`\n${ph.id}: ${ph.title}`);
      const data = { ok: true, steps: {} };
      if (ph.id === 'P1') {
        data.steps.dry = change('P1', 'migration_a', 'dry');
        stopIf('P1', data.steps.dry.problems, data);
        data.state = state('P1_state').values;
        data.export = exports.E0b = run.exportE('E0_after_migration_a_dry_run');
        stopIf('P1', sameAs(exports.E0b, exports.E0) ? [] : ['the export after the dry run differs from E0'], data);
      } else if (ph.id === 'P2') {
        data.steps.apply = change('P2', 'migration_a', 'apply');
        if (data.steps.apply.problems.length === 0) verify('P2', 1, data); else data.state = state('P2_state').values;
        data.export = exports.E1 = run.exportE('E1_after_migration_a');
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterMigrationA, matches: exports.E1.schema === LOCAL_EXPECTED.afterMigrationA };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (Migration A)`);
        stopIf('P2', [...data.steps.apply.problems, ...(data.verifyProblems ?? [])], data);
      } else if (ph.id === 'P3') {
        data.steps.dry = change('P3', 'fix', 'dry');
        stopIf('P3', data.steps.dry.problems, data);
        data.state = state('P3_state').values;
        data.export = exports.E1b = run.exportE('E1_after_fix_dry_run');
        if (exports.E1) stopIf('P3', sameAs(exports.E1b, exports.E1) ? [] : ['the export after the dry run differs from E1'], data);
      } else if (ph.id === 'P4') {
        data.steps.apply = change('P4', 'fix', 'apply');
        if (data.steps.apply.problems.length === 0) verify('P4', 2, data); else data.state = state('P4_state').values;
        data.export = exports.E2 = run.exportE('E2_after_fix');
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterFix, matches: exports.E2.schema === LOCAL_EXPECTED.afterFix };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (Migration A + fix)`);
        stopIf('P4', [...data.steps.apply.problems, ...(data.verifyProblems ?? [])], data);
      } else if (ph.id === 'P5') {
        data.steps.mg1 = change('P5', 'w1', 'mg1');
        stopIf('P5', data.steps.mg1.problems, data);
        data.steps.dry = change('P5', 'w1', 'dry');
        stopIf('P5', data.steps.dry.problems, data);
        data.state = state('P5_state').values;
        data.export = exports.E2b = run.exportE('E2_after_w1_dry_runs');
        if (exports.E2) stopIf('P5', sameAs(exports.E2b, exports.E2) ? [] : ['the export after the W1 dry runs differs from E2'], data);
      } else if (ph.id === 'P6') {
        data.steps.apply = change('P6', 'w1', 'apply');
        const after = run.readOnly('P6_after_w1', sql('after_w1.sql'));
        data.afterW1 = after.values;
        data.afterW1Errors = after.errors;
        data.state = state('P6_state').values;
        data.export = exports.E3 = run.exportE('E3_after_w1');
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterW1, matches: exports.E3.schema === LOCAL_EXPECTED.afterW1 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (Migration A + fix + W1)`);
        stopIf('P6', data.steps.apply.problems, data);
      } else if (ph.id === 'P7') {
        stopIf('P7', verify('P7', 3, data), data);
      }
      phaseResult(ph.id, data);
      say(`  ${ph.id} done.`);
    }
    status.finished = new Date().toISOString();
    status.result = 'all phases done';
    writeStatus();
    say('\nAll phases done. Claude Code will now read the final results.');
  } catch (e) {
    status.finished = new Date().toISOString();
    status.result = e instanceof Stop ? `STOPPED: ${e.message}` : `ERROR: ${e.message}`;
    writeStatus();
    say(`\n${status.result}`);
    say('Nothing further was run. Claude Code will read the results.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`Not started: ${e.message}`);
    if (!process.argv.includes('--rehearsal')) noteStart('not started', { message: e.message });
    process.exitCode = 1;
  });
}
