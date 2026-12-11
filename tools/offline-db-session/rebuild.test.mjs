// Database-free unit tests for rebuild.mjs (D-5 verified rebuild). Written
// 2026-12-10. Nothing here starts a process, touches Docker or Supabase, or
// connects to a database: spawn, the database client and the reset are
// fakes; only the Migration A, last-admin fix and seed files are read from
// the repository.
// Run: node --test tools/offline-db-session/rebuild.test.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CONTAINER, E_EXPORT_ARGS, F1_COLUMNS, StepError } from './mg2.mjs';
import {
  ADMIN_FIX, EXPECTED_SEED_PROFILE, MIGRATION_A, adminFixProblems, makeDbTools, migrationAProblems, readSeedProfile, readW1Objects,
  runRebuild, seedProfileProblems, w1ObjectProblems,
} from './rebuild.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const H = (c) => c.repeat(64);

// ---- Migration A pin ----

test('Migration A: the repository file matches the pin (SHA-256, single final COMMIT on the pinned line)', () => {
  assert.deepEqual(migrationAProblems(REPO), []);
  const bytes = fs.readFileSync(path.join(REPO, MIGRATION_A.file));
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), MIGRATION_A.sha256);
});

test('Migration A: a changed, unreadable or re-committed file is refused', () => {
  const real = fs.readFileSync(path.join(REPO, MIGRATION_A.file));
  const fake = (buf) => ({ readFileSync: () => buf });
  assert.match(migrationAProblems(REPO, fake(Buffer.concat([real, Buffer.from('\n')])))[0], /is not the pinned/);
  assert.match(migrationAProblems(REPO, { readFileSync: () => { throw new Error('EACCES'); } })[0], /cannot be read/);
  const lines = real.toString('utf8').split('\n');
  lines[MIGRATION_A.commitLine - 1] = 'ROLLBACK;';
  const p = migrationAProblems(REPO, fake(Buffer.from(lines.join('\n'))));
  assert.ok(p.some((x) => /is not the final COMMIT line/.test(x)), p.join('; '));
  // Anything executable after the reference-only block, or a second block, is refused.
  for (const tail of ['\nSELECT 1;\n', '\n/* x */\n']) {
    const q = migrationAProblems(REPO, fake(Buffer.concat([real, Buffer.from(tail)])));
    assert.ok(q.some((x) => /exactly one reference-only/.test(x)), q.join('; '));
  }
});

// ---- Last-admin fix pin (Revision 1, 2026-12-11) ----

test('last-admin fix: the repository file matches the pin (SHA-256, one BEGIN, the only COMMIT on the pinned last line)', () => {
  assert.deepEqual(adminFixProblems(REPO), []);
  const bytes = fs.readFileSync(path.join(REPO, ADMIN_FIX.file));
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), ADMIN_FIX.sha256);
  // Its preflight and post-check NOTICE texts are the ones the rebuild requires.
  const text = bytes.toString('utf8');
  for (const n of ADMIN_FIX.notices) assert.ok(text.includes(`RAISE NOTICE '${n}`), n);
  // The body keeps the live function's CR LF line endings (byte-protected file).
  assert.match(fs.readFileSync(path.join(REPO, '.gitattributes'), 'utf8'),
    /^backend\/sql\/fix_admin_update_staff_profile_last_admin\.sql -text whitespace=cr-at-eol$/m);
});

test('last-admin fix: a changed, unreadable, rolled-back or extended file is refused', () => {
  const real = fs.readFileSync(path.join(REPO, ADMIN_FIX.file));
  const fake = (buf) => ({ readFileSync: () => buf });
  assert.match(adminFixProblems(REPO, fake(Buffer.concat([real, Buffer.from('\n')])))[0], /is not the pinned/);
  assert.match(adminFixProblems(REPO, { readFileSync: () => { throw new Error('EACCES'); } })[0], /cannot be read/);
  const lines = real.toString('utf8').split('\n');
  const swap = (i, v) => { const c = [...lines]; c[i] = v; return Buffer.from(c.join('\n')); };
  assert.ok(adminFixProblems(REPO, fake(swap(ADMIN_FIX.commitLine - 1, 'ROLLBACK;'))).some((x) => /final COMMIT line/.test(x)));
  assert.ok(adminFixProblems(REPO, fake(swap(ADMIN_FIX.commitLine - 1, 'ROLLBACK;'))).some((x) => /ROLLBACK/.test(x)));
  assert.ok(adminFixProblems(REPO, fake(Buffer.concat([real, Buffer.from('SELECT 1;\n')]))).some((x) => /nothing may follow/.test(x)));
  assert.ok(adminFixProblems(REPO, fake(swap(0, 'COMMIT;'))).some((x) => /exactly one COMMIT/.test(x)));
});

// ---- Seed profile against supabase/seed.sql ----

// Splits each INSERT statement of seed.sql into tuples and returns the quoted
// literals per tuple (every key column in seed.sql is preceded only by quoted
// literals, which the test also checks).
function seedInserts() {
  const sql = fs.readFileSync(path.join(REPO, 'supabase', 'seed.sql'), 'utf8').replace(/^--.*$/gm, '');
  const out = {};
  const re = /INSERT INTO ([a-z_]+\.[a-z_]+)\s*\(([^)]*)\)\s*VALUES/g;
  let m;
  while ((m = re.exec(sql))) {
    const cols = m[2].split(',').map((c) => c.trim());
    const tuples = [];
    let depth = 0; let start = -1; let inStr = false;
    for (let i = re.lastIndex; i < sql.length; i += 1) {
      const ch = sql[i];
      if (inStr) { if (ch === "'" && sql[i + 1] === "'") i += 1; else if (ch === "'") inStr = false; continue; }
      if (ch === "'") inStr = true;
      else if (ch === '(') { if (depth === 0) start = i + 1; depth += 1; } else if (ch === ')') { depth -= 1; if (depth === 0) tuples.push(sql.slice(start, i)); } else if (ch === ';' && depth === 0) break;
      // After the VALUES list (e.g. ON CONFLICT (id) ...): stop at the first other word.
      else if (depth === 0 && tuples.length > 0 && !/[\s,]/.test(ch)) break;
    }
    out[m[1]] = { cols, tuples };
  }
  return out;
}
const tupleValue = (tuple, index) => {
  // Top-level values of the tuple; the key value must be a plain quoted literal.
  const parts = []; let depth = 0; let inStr = false; let cur = '';
  for (let i = 0; i < tuple.length; i += 1) {
    const ch = tuple[i];
    if (inStr) { cur += ch; if (ch === "'" && tuple[i + 1] === "'") { cur += "'"; i += 1; } else if (ch === "'") inStr = false; continue; }
    if (ch === "'") inStr = true;
    if (ch === '(' || ch === '[') depth += 1;
    if (ch === ')' || ch === ']') depth -= 1;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  parts.push(cur.trim());
  const v = parts[index];
  assert.match(v, /^'[^']*'$/, `key value ${v} is a plain quoted literal`);
  return v.slice(1, -1);
};

test('seed profile: EXPECTED_SEED_PROFILE equals the key values in supabase/seed.sql (seeded tables) and the trigger-derived directory', () => {
  const ins = seedInserts();
  const seeded = Object.entries(EXPECTED_SEED_PROFILE).filter(([, s]) => !s.derived).map(([t]) => t).sort();
  assert.deepEqual(Object.keys(ins).sort(), seeded, 'every seed INSERT is profiled, and every non-derived profile table is seeded');
  for (const t of seeded) {
    const spec = EXPECTED_SEED_PROFILE[t];
    const idx = ins[t].cols.indexOf(spec.key);
    assert.ok(idx >= 0, `${t} has a ${spec.key} column in seed.sql`);
    const values = ins[t].tuples.map((tu) => tupleValue(tu, idx)).sort();
    assert.deepEqual(values, [...spec.values].sort(), t);
  }
  // The baseline trigger sync_inquiry_assignee_directory adds one row per
  // active staff profile (both seeded profiles are active).
  const sp = ins['public.staff_profiles'];
  const active = sp.tuples.filter((tu) => tupleValue(tu, sp.cols.indexOf('id')) && /,\s*true\s*$/.test(tu.trim()));
  assert.equal(sp.cols.at(-1), 'is_active');
  assert.deepEqual(EXPECTED_SEED_PROFILE['public.inquiry_assignee_directory'].values,
    active.map((tu) => tupleValue(tu, 0)).sort());
  const baseline = fs.readFileSync(path.join(REPO, 'supabase', 'migrations', '20261126000000_baseline_schema.sql'), 'utf8');
  assert.match(baseline, /AFTER INSERT OR DELETE OR UPDATE OF "id", "full_name", "is_active" ON "public"\."staff_profiles"/);
  assert.match(baseline, /INSERT INTO public\.inquiry_assignee_directory \(id, full_name\)/);
});

const freshProfile = () => {
  const p = {};
  for (const [t, s] of Object.entries(EXPECTED_SEED_PROFILE)) p[t] = { rows: s.values.length, keys: [...s.values].reverse() };
  p['braunwork_private.inquiry_confirmation_jobs'] = { rows: 0 };
  p['public.inquiry_attachments'] = { rows: 0 };
  return p;
};

test('seed profile: a fresh seed passes; extra, missing or changed rows anywhere fail', () => {
  assert.deepEqual(seedProfileProblems(freshProfile()), []);
  const extra = freshProfile(); extra['braunwork_private.inquiry_confirmation_jobs'] = { rows: 1 };
  assert.match(seedProfileProblems(extra)[0], /inquiry_confirmation_jobs: 1 row\(s\), expected 0/);
  const user = freshProfile(); user['auth.users'] = { rows: 3, keys: [...EXPECTED_SEED_PROFILE['auth.users'].values, 'x'] };
  assert.match(seedProfileProblems(user)[0], /auth\.users: 3 row\(s\), expected 2/);
  const changed = freshProfile(); changed['public.inquiries'].keys[0] = 'aaaaaaaa-0000-4000-8000-000000000009';
  assert.equal(seedProfileProblems(changed).length, 1);
  const missing = freshProfile(); delete missing['storage.buckets'];
  assert.deepEqual(seedProfileProblems(missing), ['storage.buckets was not read']);
});

test('W1 objects: none present passes; any role, membership, table, function or extra staff_profiles column fails', () => {
  const clean = { roles: 0, memberships: 0, tables: 0, functions: 0, staffColumns: F1_COLUMNS };
  assert.deepEqual(w1ObjectProblems(clean), []);
  for (const k of ['roles', 'memberships', 'tables', 'functions']) assert.equal(w1ObjectProblems({ ...clean, [k]: 1 }).length, 1, k);
  assert.match(w1ObjectProblems({ ...clean, staffColumns: `${F1_COLUMNS},website_access_changed_txid` })[0], /expected F1/);
});

// ---- Fake database for the read functions ----

function fakeDb({ extraRows = {}, w1 = {} } = {}) {
  const seen = [];
  const tables = [
    { s: 'braunwork_private', t: 'inquiry_confirmation_jobs' },
    { s: 'public', t: 'inquiries' }, { s: 'public', t: 'inquiry_assignee_directory' }, { s: 'public', t: 'inquiry_attachments' },
    { s: 'public', t: 'inquiry_messages' }, { s: 'public', t: 'staff_profiles' },
  ];
  const q = async (sql) => {
    seen.push(sql);
    if (/^SET LOCAL row_security = off$/.test(sql)) return [];
    if (sql === 'SELECT 1') return [{ one: 1 }];
    if (/FROM pg_class c\s+JOIN pg_namespace n/.test(sql) && /relkind/.test(sql)) return tables;
    let m = sql.match(/^SELECT "([a-z_]+)"::text AS k FROM "([a-z_]+)"\."([a-z_]+)" ORDER BY 1$/);
    if (m) {
      const name = `${m[2]}.${m[3]}`;
      return [...EXPECTED_SEED_PROFILE[name].values, ...(extraRows[name] ?? [])].sort().map((k) => ({ k }));
    }
    m = sql.match(/^SELECT count\(\*\)::int AS n FROM "([a-z_]+)"\."([a-z_]+)"$/);
    if (m) return [{ n: (extraRows[`${m[1]}.${m[2]}`] ?? []).length }];
    if (/FROM pg_roles WHERE rolname LIKE/.test(sql)) return [{ n: w1.roles ?? 0 }];
    if (/FROM pg_auth_members/.test(sql)) return [{ n: w1.memberships ?? 0 }];
    if (/c\.relname LIKE 'website\\_%'/.test(sql)) return [{ n: w1.tables ?? 0 }];
    if (/FROM pg_proc p/.test(sql)) return [{ n: w1.functions ?? 0 }];
    if (/string_agg\(a\.attname/.test(sql)) return [{ c: w1.staffColumns ?? F1_COLUMNS }];
    throw new Error(`unexpected SQL in the fake: ${sql}`);
  };
  const readOnly = async (fn) => fn(q);
  return { readOnly, seen };
}

test('reads: the seed profile and W1 object reads send only SELECT (plus SET LOCAL row_security = off), never a write', async () => {
  const db = fakeDb();
  const profile = await readSeedProfile(db.readOnly);
  assert.deepEqual(seedProfileProblems(profile), []);
  assert.equal(Object.keys(profile).length, 6 + 3, 'listed tables plus the keyed auth/storage tables');
  assert.deepEqual(w1ObjectProblems(await readW1Objects(db.readOnly)), []);
  assert.equal(db.seen[0], 'SET LOCAL row_security = off');
  for (const sql of db.seen) {
    assert.match(sql, /^(SELECT |SET LOCAL row_security = off$)/, sql);
    assert.ok(!/\b(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER|CREATE|GRANT|REVOKE|COPY|CALL)\b/i.test(sql), sql);
  }
  const dirty = fakeDb({ extraRows: { 'public.inquiry_attachments': ['x'], 'auth.users': ['33333333-3333-4333-8333-333333333333'] } });
  assert.equal(seedProfileProblems(await readSeedProfile(dirty.readOnly)).length, 2);
});

test('reads: a table name that is not a plain identifier is refused before it is put into SQL', async () => {
  const readOnly = async (fn) => fn(async (sql) => (/relkind/.test(sql) ? [{ s: 'public', t: 'x"; DROP TABLE y; --' }] : []));
  await assert.rejects(readSeedProfile(readOnly), (e) => e instanceof StepError && /cannot be read safely/.test(e.message));
});

// ---- makeDbTools with a fake spawn and a fake client ----

test('db tools: exports use exactly the E0 commands in the local container; SQL files run with ON_ERROR_STOP and must end in the expected tag', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-rebuild-'));
  try {
    const calls = [];
    let psqlOut = 'BEGIN\nCREATE TABLE\nCOMMIT\n';
    let psqlStatus = 0;
    let psqlStderr = '';
    const spawn = (cmd, args, opts) => {
      calls.push({ cmd, args, input: opts.input });
      if (args.includes('psql')) return { status: psqlStatus, stdout: Buffer.from(psqlOut), stderr: Buffer.from(psqlStderr) };
      return { status: 0, stdout: Buffer.from(`dump of ${args.join(' ')}`), stderr: Buffer.alloc(0) };
    };
    const logs = [];
    let running = true;
    const tools = makeDbTools({ docker: 'docker.exe', out, log: (...a) => logs.push(a), h: null, isRunning: () => running, spawn });
    const e = tools.exportE('E_REBUILD');
    assert.match(e.schema, /^[0-9a-f]{64}$/);
    assert.deepEqual(calls.slice(0, 2).map((c) => c.args), [['exec', CONTAINER, ...E_EXPORT_ARGS.schema], ['exec', CONTAINER, ...E_EXPORT_ARGS.roles]]);
    assert.ok(fs.existsSync(path.join(out, 'E_REBUILD_schema.sql')));
    const file = path.join(out, 'a.sql');
    fs.writeFileSync(file, 'BEGIN; COMMIT;');
    assert.equal(tools.runSqlFile('rebuild: Migration A local apply', file, 'COMMIT').ok, true);
    assert.deepEqual(calls[2].args, ['exec', '-i', '-e', 'PGCLIENTENCODING=UTF8', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1']);
    assert.ok(fs.existsSync(path.join(out, 'rebuild_Migration_A_local_apply.log')));
    psqlOut = 'BEGIN\nROLLBACK\n';
    assert.equal(tools.runSqlFile('x', file, 'COMMIT').ok, false, 'wrong last tag');
    psqlOut = 'BEGIN\nERROR:  boom\nCOMMIT\n';
    assert.equal(tools.runSqlFile('x', file, 'COMMIT').ok, false, 'an ERROR line');
    psqlOut = 'COMMIT\n'; psqlStatus = 3;
    assert.equal(tools.runSqlFile('x', file, 'COMMIT').ok, false, 'non-zero exit');
    // Server NOTICEs (psql writes them to standard error) are returned, shortened.
    psqlStatus = 0;
    psqlStderr = 'psql:<stdin>:137: NOTICE:  BWFIX preflight passed: x\r\npsql:<stdin>:297: NOTICE:  BWFIX post-checks passed: y\n';
    assert.deepEqual(tools.runSqlFile('x', file, 'COMMIT').notices, ['BWFIX preflight passed: x', 'BWFIX post-checks passed: y']);
    psqlStderr = '';
    assert.deepEqual(tools.runSqlFile('x', file, 'COMMIT').notices, []);
    running = false;
    assert.throws(() => tools.exportE('E_X'), /no longer running/);
    assert.throws(() => tools.runSqlFile('x', file, 'COMMIT'), /no longer running/);
    await assert.rejects(tools.readOnly(async () => 1), /no longer running/);
    assert.ok(calls.every((c) => c.cmd === 'docker.exe' && c.args[0] === 'exec' && c.args.includes(CONTAINER)));
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('db tools: readOnly opens a P-B connection per call, runs inside BEGIN READ ONLY, rolls back and always closes', async () => {
  const log = [];
  const client = { query: async (sql) => { log.push(sql); if (sql === 'boom') throw new Error('boom'); return { rows: [{ ok: 1 }] }; }, end: async () => log.push('end') };
  let admins = 0;
  const tools = makeDbTools({ docker: 'd', out: os.tmpdir(), log: () => {}, h: { admin: async () => { admins += 1; return client; } }, isRunning: () => true, spawn: () => ({}) });
  assert.deepEqual(await tools.readOnly(async (q) => q('SELECT 1')), [{ ok: 1 }]);
  await assert.rejects(tools.readOnly(async (q) => q('boom')), /boom/);
  assert.equal(admins, 2);
  assert.deepEqual(log, ['BEGIN READ ONLY', 'SELECT 1', 'ROLLBACK', 'end', 'BEGIN READ ONLY', 'boom', 'end']);
});

// ---- runRebuild with fakes ----

const BASE = { schema: H('a'), roles: H('b'), source: 'E0 of this session' };
function ctxFor(overrides = {}) {
  const order = [];
  const db = fakeDb(overrides.db);
  let cleared = 0;
  const ctx = {
    repo: REPO,
    log: (name, ok) => order.push(`${ok ? 'ok' : 'FAIL'} ${name}`),
    report: {},
    alive: overrides.alive ?? (() => {}),
    readOnly: overrides.readOnly ?? db.readOnly,
    exportE: (label) => { order.push(`export ${label}`); return overrides.exported ?? { schema: BASE.schema, roles: BASE.roles }; },
    runSqlFile: (label, file, tag) => {
      order.push(`sql ${path.basename(file)} ${tag}`);
      if (path.basename(file) === path.basename(ADMIN_FIX.file)) {
        return overrides.fixed ?? { ok: true, lastTag: 'COMMIT', notices: ['BWFIX preflight passed: the known faulty version was found; active administrators right now: 1', 'BWFIX post-checks passed: only the two variable names changed'] };
      }
      return overrides.applied ?? { ok: true, lastTag: 'COMMIT', notices: [] };
    },
    resetDb: async () => { order.push('reset'); return overrides.reset ?? { exit: 0, downloadAttempt: false, listenersOk: true }; },
    baseline: Object.hasOwn(overrides, 'baseline') ? overrides.baseline : BASE,
    clearMarker: () => { cleared += 1; order.push('clear marker'); return 'C:/x/.out/REBUILD-REQUIRED.cleared-T.json'; },
    fsi: overrides.fsi,
  };
  return { ctx, order, cleared: () => cleared };
}

test('rebuild: a clean run checks everything in order and clears the marker only at the very end', async () => {
  const { ctx, order, cleared } = ctxFor();
  const rb = await runRebuild(ctx);
  assert.equal(rb.verified, true);
  assert.equal(cleared(), 1);
  assert.equal(ctx.report.rebuild, rb);
  const steps = order.map((s) => s.replace(/ \(.*$/, ''));
  assert.deepEqual(steps, [
    'ok rebuild: baseline to compare with is available',
    'ok rebuild: Migration A file is the pinned one',
    'ok rebuild: last-admin fix file is the pinned one',
    'reset',
    'ok rebuild: supabase db reset',
    'ok rebuild: P-B local markers after the reset',
    'sql public_inquiry_idempotency.sql COMMIT',
    'ok rebuild: Migration A local apply',
    'sql fix_admin_update_staff_profile_last_admin.sql COMMIT',
    'ok rebuild: last-admin fix local apply',
    'export E_REBUILD',
    'ok rebuild: schema and roles export = baseline',
    'ok rebuild: seed data profile = a fresh seed',
    'ok rebuild: no W1 objects',
    'clear marker',
    'ok rebuild verified; REBUILD-REQUIRED marker cleared',
  ]);
  assert.ok(Object.values(rb.checks).every(Boolean));
});

test('rebuild: every failed check stops the rebuild, keeps the marker (never cleared) and reports a StepError; nothing after it runs', async () => {
  const real = fs.readFileSync(path.join(REPO, MIGRATION_A.file));
  const realFix = fs.readFileSync(path.join(REPO, ADMIN_FIX.file));
  const onlyFixChanged = { readFileSync: (p) => (String(p).endsWith(path.basename(ADMIN_FIX.file)) ? Buffer.concat([realFix, Buffer.from(' ')]) : real) };
  const preflightOnly = ['BWFIX preflight passed: the known faulty version was found; active administrators right now: 1'];
  const cases = [
    ['no baseline', { baseline: null }, /baseline to compare with/, []],
    ['malformed baseline', { baseline: { schema: 'x', roles: H('b') } }, /baseline to compare with/, []],
    ['Migration A changed', { fsi: { readFileSync: () => Buffer.concat([real, Buffer.from(' ')]) } }, /Migration A file is the pinned one/, []],
    ['fix file changed', { fsi: onlyFixChanged }, /last-admin fix file is the pinned one/, []],
    ['reset failed', { reset: { exit: 1, downloadAttempt: false, listenersOk: true } }, /db reset/, ['reset']],
    ['reset tried a download', { reset: { exit: 0, downloadAttempt: true, listenersOk: true } }, /db reset/, ['reset']],
    ['ports not on localhost after reset', { reset: { exit: 0, downloadAttempt: false, listenersOk: false } }, /db reset/, ['reset']],
    ['reset result unknown', { reset: { exit: 0 } }, /db reset/, ['reset']],
    ['P-B failed', { readOnly: async () => { throw new Error('P-B: seed login not found'); } }, /P-B local markers/, ['reset']],
    ['Migration A apply failed', { applied: { ok: false, lastTag: 'ROLLBACK' } }, /Migration A local apply/, ['reset', 'sql']],
    ['fix apply failed', { fixed: { ok: false, lastTag: 'ROLLBACK', notices: [] } }, /last-admin fix local apply/, ['reset', 'sql', 'sql']],
    ['fix without its post-check NOTICE', { fixed: { ok: true, lastTag: 'COMMIT', notices: preflightOnly } }, /last-admin fix local apply/, ['reset', 'sql', 'sql']],
    ['fix result without notices', { fixed: { ok: true, lastTag: 'COMMIT' } }, /last-admin fix local apply/, ['reset', 'sql', 'sql']],
    ['schema differs', { exported: { schema: H('c'), roles: BASE.roles } }, /export = baseline/, ['reset', 'sql', 'sql', 'export']],
    ['roles differ', { exported: { schema: BASE.schema, roles: H('c') } }, /export = baseline/, ['reset', 'sql', 'sql', 'export']],
    ['extra data', { db: { extraRows: { 'public.inquiry_attachments': ['x'] } } }, /seed data profile/, ['reset', 'sql', 'sql', 'export']],
    ['W1 left', { db: { w1: { functions: 2 } } }, /no W1 objects/, ['reset', 'sql', 'sql', 'export']],
  ];
  for (const [label, o, re, ran] of cases) {
    const { ctx, order, cleared } = ctxFor(o);
    await assert.rejects(runRebuild(ctx), (e) => e instanceof StepError && re.test(e.message) && /REBUILD-REQUIRED marker stays/.test(e.message), label);
    assert.equal(cleared(), 0, `${label}: marker not cleared`);
    assert.equal(ctx.report.rebuild.verified, false, label);
    const actions = order.filter((s) => !/^(ok|FAIL) /.test(s)).map((s) => s.split(' ')[0]);
    assert.deepEqual(actions, ran, `${label}: actions run`);
    assert.equal(order.filter((s) => s.startsWith('FAIL ')).length, 1, `${label}: exactly one failed check`);
  }
});

test('rebuild: Supabase stopping (guard, watchdog) at any point stops the rebuild before the marker is cleared', async () => {
  // runRebuild checks alive() itself 3 times (before the reset, after it, before
  // clearing); in real use readOnly, exportE and runSqlFile check it as well.
  let calls = 0;
  await runRebuild(ctxFor({ alive: () => { calls += 1; } }).ctx);
  assert.equal(calls, 3);
  for (let failAt = 1; failAt <= 3; failAt += 1) {
    let n = 0;
    const { ctx, cleared } = ctxFor({ alive: () => { n += 1; if (n === failAt) throw new StepError('Supabase is no longer running'); } });
    await assert.rejects(runRebuild(ctx), /no longer running/);
    assert.equal(cleared(), 0, `alive call ${failAt}`);
    assert.equal(ctx.report.rebuild.verified, false);
  }
});

test('rebuild: the module never deletes or writes the marker itself and never claims D4 = D0', () => {
  const src = fs.readFileSync(new URL('./rebuild.mjs', import.meta.url), 'utf8');
  assert.ok(!/unlinkSync|rmSync|REBUILD-REQUIRED'\)/.test(src));
  assert.ok(!/writeRebuildMarker|clearRebuildMarker/.test(src), 'the marker is handled only through ctx.clearMarker (run.mjs)');
  assert.match(src, /D4 = D0 is NOT claimed/);
  assert.ok(!/['"]db['"],\s*['"]reset['"]/.test(src), 'db reset itself runs only in run.mjs (resetDb)');
});
