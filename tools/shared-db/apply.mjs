// Shared database stage runner (written 2026-12-11 under the owner's
// approval of 2026-12-11: Migration A, then the last-admin fix, then W1, on
// the shared Supabase database, each after read-only checks and a dry run).
//
// Started by the OWNER in their own terminal:
//   node tools/shared-db/apply.mjs
// It asks for the Session pooler connection string (as the Supabase
// dashboard shows it, with [YOUR-PASSWORD] still in it) and then for the
// database password (hidden). The password stays in this process's memory;
// it is handed to Docker as the environment variable PGPASSWORD (by name,
// never on a command line) and is never written to disk or printed.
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
// BEGIN READ ONLY ... ROLLBACK; verify.sql runs in one transaction that
// always ends in ROLLBACK. Nothing here resets, drops, truncates or deletes
// company data. Any unexpected result stops the runner before the next
// phase.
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

// ---- Pure helpers (unit-tested) ----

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
    readOnly(label, file) {
      // Our own check files: line endings normalised (Git may check them
      // out with CR LF on Windows; psql meta-commands must see plain LF).
      const input = Buffer.from(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), 'utf8');
      const r = docker('psql', ['-X', '-q', '-A', '-t', '-F', '|'], input, 120000);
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

function askVisible(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); resolve(a); }));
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

// ---- Phases ----

export const PHASES = Object.freeze([
  { id: 'P0', title: 'Read-only checks and the "before" export' },
  { id: 'P1', title: 'Migration A dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P2', title: 'Migration A (COMMIT)' },
  { id: 'P3', title: 'Last-admin fix dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P4', title: 'Last-admin fix (COMMIT)' },
  { id: 'P5', title: 'W1 checks: MG-1 (refuses when a W1 role exists) and MG-6 dry run (ROLLBACK)' },
  { id: 'P6', title: 'W1 (COMMIT)' },
  { id: 'P7', title: 'Functional checks (one transaction, always ROLLBACK)' },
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
  if (rehearsal) {
    conn = { host: process.env.BW_REHEARSAL_HOST, port: 5432, user: 'postgres', database: 'postgres', sslmode: 'disable',
      network: process.env.BW_REHEARSAL_NETWORK, password: process.env.BW_REHEARSAL_PASSWORD };
    if (!conn.host || !conn.network || !conn.password || !/^bw-rehearsal-/.test(conn.host) || !/^bw-rehearsal-/.test(conn.network)) {
      throw new Error('rehearsal needs BW_REHEARSAL_HOST, BW_REHEARSAL_NETWORK (both bw-rehearsal-*) and BW_REHEARSAL_PASSWORD');
    }
  } else {
    console.log('Shared database stage: Migration A, then the last-admin fix, then W1.\n');
    console.log('Paste the "Session pooler" connection string from the Supabase dashboard,');
    console.log('exactly as shown, with [YOUR-PASSWORD] still in it (do not type the password here).');
    const parsed = parsePoolerString(await askVisible('Connection string: '));
    if (!parsed) throw new Error('that is not a Session pooler connection string with [YOUR-PASSWORD] (port 5432). Nothing was done.');
    const password = await askHidden('Database password (hidden while you type or paste): ');
    if (!password) throw new Error('no password entered. Nothing was done.');
    conn = { ...parsed, password };
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = path.join(HERE, '.out', `${stamp}-${rehearsal ? 'rehearsal' : 'shared'}`);
  fs.mkdirSync(out, { recursive: true });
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
  const change = (id, key, kind) => {
    const c = CHANGES[key];
    const input = kind === 'apply' ? bytesOf(key) : kind === 'dry' ? dryRunCopy(bytesOf(key), c) : mg1Copy(bytesOf(key));
    say(`  ${key} ${kind}: running…`);
    const r = run.change(`${id}_${key}_${kind}`, input);
    const problems = judgeChange(kind, c, r);
    say(`  ${key} ${kind}: ${problems.length ? `PROBLEM: ${problems.join('; ')}` : 'as expected'}`);
    return { problems, notices: noticesOf(r.stderr), errors: errorsOf(r.stderr), lastTag: lastTag(r.stdout), exit: r.status };
  };
  const sameAs = (a, b) => a?.schema && a.schema === b?.schema && (a.roles ?? null) === (b?.roles ?? null);

  const order = PHASES.map((p) => p.id);
  const runs = (id) => order.indexOf(id) >= order.indexOf(from);
  try {
    // P0 always: read-only only.
    say(`\n${PHASES[0].id}: ${PHASES[0].title}`);
    const pre = run.readOnly('P0_preflight', sql('preflight.sql'));
    const st0 = state('P0_state');
    exports.E0 = run.exportE('E0');
    const p0 = [];
    if (pre.status !== 0 || !pre.values.identity) p0.push(`could not read the database (psql exit ${pre.status}${pre.errors.length ? `: ${pre.errors.join(' | ')}` : ''})`);
    else if (pre.values.identity.current_user !== 'postgres') p0.push(`connected as ${pre.values.identity.current_user}, not postgres`);
    if (!exports.E0.schema) p0.push(`the schema export failed: ${exports.E0.schemaError}`);
    stopIf('P0', p0, { preflight: pre.values, state: st0.values });
    const local0 = { expectedSchema: LOCAL_EXPECTED.before, matches: exports.E0.schema === LOCAL_EXPECTED.before };
    say(`  schema export ${local0.matches ? 'EQUALS' : 'DIFFERS FROM'} the committed baseline as replayed locally (before any change)`);
    phaseResult('P0', { ok: true, preflight: pre.values, preflightErrors: pre.errors, state: st0.values, stateErrors: st0.errors, export: exports.E0, localComparison: local0 });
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
        data.state = state('P2_state').values;
        data.export = exports.E1 = run.exportE('E1_after_migration_a');
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterMigrationA, matches: exports.E1.schema === LOCAL_EXPECTED.afterMigrationA };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (Migration A)`);
        stopIf('P2', data.steps.apply.problems, data);
      } else if (ph.id === 'P3') {
        data.steps.dry = change('P3', 'fix', 'dry');
        stopIf('P3', data.steps.dry.problems, data);
        data.state = state('P3_state').values;
        data.export = exports.E1b = run.exportE('E1_after_fix_dry_run');
        if (exports.E1) stopIf('P3', sameAs(exports.E1b, exports.E1) ? [] : ['the export after the dry run differs from E1'], data);
      } else if (ph.id === 'P4') {
        data.steps.apply = change('P4', 'fix', 'apply');
        data.state = state('P4_state').values;
        data.export = exports.E2 = run.exportE('E2_after_fix');
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterFix, matches: exports.E2.schema === LOCAL_EXPECTED.afterFix };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (Migration A + fix)`);
        stopIf('P4', data.steps.apply.problems, data);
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
        const v = run.readOnly('P7_verify', sql('verify.sql'));
        data.verify = v.values;
        data.verifyNotices = v.notices;
        data.verifyErrors = v.errors;
        data.state = state('P7_state').values;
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
  main().catch((e) => { console.error(`Not started: ${e.message}`); process.exitCode = 1; });
}
