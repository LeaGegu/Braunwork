// Database-free unit tests for baselineManifest.mjs (G3 round 2,
// 2026-12-10). Nothing here starts a process or touches Docker, Supabase or
// a database: the "repository" is a throwaway temp folder.
// Run: node --test tools/offline-db-session/baselineManifest.test.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  BASELINE_MANIFEST, MIGRATION_FILES, baselineGate, compareWithManifest, inputProblems, manifestProblems, r0Problems,
} from './baselineManifest.mjs';
import { E_EXPORT_ARGS } from './mg2.mjs';
import { ADMIN_FIX, MIGRATION_A } from './rebuild.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const H = (c) => c.repeat(64);

// A temp repository with CRLF text inputs, LF migrations, the real
// Migration A file and a postgres-version file; plus a reviewed manifest
// that matches it.
function fakeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-manifest-'));
  const put = (rel, content) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), content); };
  const text = { 'supabase/config.toml': 'a = 1\r\nb = 2\r\n', 'supabase/roles.sql': 'CREATE ROLE x;\r\n', 'supabase/seed.sql': 'INSERT 1;\r\n' };
  for (const [f, c] of Object.entries(text)) put(f, c);
  const mig = {};
  for (const f of MIGRATION_FILES) { mig[`supabase/migrations/${f}`] = `-- ${f}\nSELECT 1;\r\n`; put(`supabase/migrations/${f}`, mig[`supabase/migrations/${f}`]); }
  put(MIGRATION_A.file, fs.readFileSync(path.join(REPO, MIGRATION_A.file)));
  put(ADMIN_FIX.file, fs.readFileSync(path.join(REPO, ADMIN_FIX.file)));
  put('supabase/.temp/postgres-version', '17.11.0.006\n');
  const inputs = {};
  for (const [f, c] of Object.entries(text)) inputs[f] = { hash: 'text', sha256: sha(Buffer.from(c.replace(/\r\n/g, '\n'))) };
  for (const [f, c] of Object.entries(mig)) inputs[f] = { hash: 'bytes', sha256: sha(Buffer.from(c)) };
  inputs[MIGRATION_A.file] = { hash: 'bytes', sha256: 'MIGRATION_A' };
  inputs[ADMIN_FIX.file] = { hash: 'bytes', sha256: 'ADMIN_FIX' };
  const manifest = { ...BASELINE_MANIFEST, status: 'REVIEWED', reviewed: { by: 'test', at: 'T', evidence: ['folder'] }, inputs,
    machine: { ...BASELINE_MANIFEST.machine, postgresVersion: '17.11.0.006' }, expected: { schema: H('a'), roles: H('b') },
    r0: { report: 'r0-folder', at: 'T', reviewedBy: 'test' } };
  return { dir, put, manifest, rm: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// The values G3 approved on 2026-12-11 (README, round 2, section 1). The
// schema value is the pre-fix one; Revision 1 replaced it (CURRENT below).
const REVIEWED_VALUES = {
  schema: 'e00f431a4f4392a9a11bcf0630e5c7e2b64fcc89633d91e76f596ef8ca711365',
  roles: '61288d6ef35f9cdd98f9030d03488c307e43ac0730b229bbb3ca24478eada118',
  postgresVersion: '17.11.0.006',
  inputs: {
    'supabase/config.toml': '9cfe4bd6588c8d32344c44932b2e517e91cfa1f238757833facf57fc55bed950',
    'supabase/roles.sql': '6f1ab1b156cd238c697a92da9eeed6d366af65d56294e1ccc052e384823c75fe',
    'supabase/seed.sql': '29f3c9356c09b263d76fd8703cdb95faf292324b8a4d98e2642ca1c71834113a',
    'supabase/migrations/20261125235959_local_only_baseline_prepare.sql': '70d42731d082f6ad3a62ee211838814a066115d894e4dca14888e17e58579597',
    'supabase/migrations/20261126000000_baseline_schema.sql': 'c16470b018798c1751fa91e5822da6a44f511c03620e61caf5b2145a5b53db85',
    'supabase/migrations/20261126000001_local_only_baseline_finish.sql': '26524935e21a3a077ee5e7a815fdf904e61563fa1be5804d53a627f5a829c265',
  },
};

const EVIDENCE = ['2026-12-08T14-01-25-620Z-mg2', '2026-12-08T18-19-26-172Z-mg2', '2026-12-09T09-16-59-072Z-w1tests',
  '2026-12-09T09-41-12-610Z-w1tests', '2026-12-09T10-39-04-851Z-w1tests'];

// The R0 of the original values (2026-12-11): the passing R0 report, read
// step by step. Superseded by Revision 1; kept as history.
const SUPERSEDED_R0 = {
  report: '2026-12-11T03-04-29-443Z-r0',
  at: '2026-12-11T03:08:41.441Z',
  schema: REVIEWED_VALUES.schema,
  reviewedBy: "Claude Code (report read step by step) under the owner's full execution authorization of 2026-12-11; not reviewed by G3",
};

// Revision 1 (2026-12-11, owner-approved, not G3-reviewed): the last-admin
// fix is an input and the expected schema hash is the derived post-fix one.
const CURRENT = { schema: '7b9e48798e0f5b8f9ed3af2009342c8905c75c137042db41dca93869b3cd709d', roles: REVIEWED_VALUES.roles };

// The R0 record for the current values (Revision 1): the R0 of 2026-12-11,
// 05:29 UTC, read step by step before it was recorded.
const R0_RECORD = {
  report: '2026-12-11T05-29-05-449Z-r0',
  at: '2026-12-11T05:31:49.775Z',
  schema: CURRENT.schema,
  reviewedBy: "Claude Code (report read step by step) under the owner's full execution authorization of 2026-12-11; not reviewed by G3",
};

// Replaces the two variable names in the dumped body of
// public.admin_update_staff_profile only; returns the whole dump and the
// body as it was and as it becomes.
function renameInDump(dump) {
  const start = dump.indexOf('CREATE FUNCTION public.admin_update_staff_profile(');
  const open = dump.indexOf('    AS $$', start) + '    AS $$'.length;
  const close = dump.indexOf('$$;', open);
  assert.ok(start > 0 && open > start && close > open, 'the function body is found in the dump');
  const body = dump.slice(open, close);
  const renamed = body.replace(/\bcurrent_role\b/g, 'v_current_role').replace(/\bcurrent_is_active\b/g, 'v_current_is_active');
  return { body, renamed, dump: dump.slice(0, open) + renamed + dump.slice(close) };
}

test('manifest as committed: REVIEWED values with Revision 1 (last-admin fix) and its R0 record, so every gate is open', () => {
  assert.equal(BASELINE_MANIFEST.status, 'REVIEWED');
  assert.equal(BASELINE_MANIFEST.reviewed.at, '2026-12-11');
  assert.match(BASELINE_MANIFEST.reviewed.by, /G3/);
  assert.deepEqual([...BASELINE_MANIFEST.reviewed.evidence], EVIDENCE);
  assert.deepEqual({ ...BASELINE_MANIFEST.r0 }, R0_RECORD);
  assert.ok(Object.isFrozen(BASELINE_MANIFEST.r0));
  assert.deepEqual({ ...BASELINE_MANIFEST.supersededR0 }, SUPERSEDED_R0);
  assert.equal(BASELINE_MANIFEST.revision.number, 1);
  assert.match(BASELINE_MANIFEST.revision.approvedBy, /^owner/);
  assert.equal(BASELINE_MANIFEST.revision.g3, 'not reviewed');
  assert.ok(Object.isFrozen(BASELINE_MANIFEST.supersededR0) && Object.isFrozen(BASELINE_MANIFEST.revision));
  assert.deepEqual(r0Problems(), []);
  // The recorded R0 (checked only where .out is present): PASS at the
  // recorded time, no blocker, every step OK, the fix applied with both of
  // its NOTICEs, and the rebuilt export equal to the Revision 1 values,
  // re-hashed here from the dump files themselves.
  const newR0Dir = path.join(HERE, '.out', R0_RECORD.report);
  if (fs.existsSync(newR0Dir)) {
    const rep = JSON.parse(fs.readFileSync(path.join(newR0Dir, 'report.json'), 'utf8'));
    assert.equal(rep.result, 'PASS');
    assert.equal(rep.finished, R0_RECORD.at);
    assert.deepEqual(rep.blockers, []);
    assert.ok(rep.steps.every((s) => s.ok === true));
    assert.ok(rep.steps.some((s) => s.step.startsWith('R0 passed: a fresh rebuild from committed files equals the reviewed manifest')));
    const fixStep = rep.steps.find((s) => s.step.startsWith('rebuild: last-admin fix local apply'));
    assert.ok(fixStep && fixStep.detail.lastTag === 'COMMIT' && fixStep.detail.missingNotices.length === 0);
    assert.equal(sha(fs.readFileSync(path.join(newR0Dir, 'E_REBUILD_schema.sql'))), CURRENT.schema);
    assert.equal(sha(fs.readFileSync(path.join(newR0Dir, 'E_REBUILD_roles.sql'))), CURRENT.roles);
  }
  // The superseded R0 (.out is git-ignored, so checked only where present):
  // a passing R0 that finished at the recorded time, with no blocker and the
  // rebuilt export equal to the pre-fix values.
  const r0Dir = path.join(HERE, '.out', SUPERSEDED_R0.report);
  if (fs.existsSync(r0Dir)) {
    const rep = JSON.parse(fs.readFileSync(path.join(r0Dir, 'report.json'), 'utf8'));
    assert.equal(rep.result, 'PASS');
    assert.equal(rep.finished, SUPERSEDED_R0.at);
    assert.deepEqual(rep.blockers, []);
    assert.ok(rep.steps.every((s) => s.ok === true));
    assert.ok(rep.steps.some((s) => s.step.startsWith('R0 passed: a fresh rebuild from committed files equals the reviewed manifest')));
    const exp = rep.steps.find((s) => s.step === 'rebuild: schema and roles export = baseline');
    assert.deepEqual(exp.detail.rebuilt, { schema: REVIEWED_VALUES.schema.slice(0, 16), roles: REVIEWED_VALUES.roles.slice(0, 16) });
    // The derivation of the Revision 1 schema hash, repeated: that R0's
    // schema dump with only the two variables renamed in this one function
    // body (seven lines) hashes to the new expected value, and the renamed
    // body is byte for byte the body the fix file creates.
    const dump = fs.readFileSync(path.join(r0Dir, 'E_REBUILD_schema.sql'));
    assert.equal(sha(dump), REVIEWED_VALUES.schema);
    const r = renameInDump(dump.toString('utf8'));
    assert.equal((r.body.match(/\bcurrent_role\b|\bcurrent_is_active\b/g) ?? []).length, 8, 'eight uses on seven lines');
    assert.equal(r.body.split('\n').filter((l, i) => l !== r.renamed.split('\n')[i]).length, 7, 'seven lines change');
    assert.equal(sha(Buffer.from(r.dump, 'utf8')), CURRENT.schema);
    const fix = fs.readFileSync(path.join(REPO, ADMIN_FIX.file), 'utf8');
    const fixBody = fix.slice(fix.indexOf('AS $function$') + 'AS $function$'.length, fix.indexOf('$function$;'));
    assert.equal(fixBody, r.renamed, 'the fix creates exactly the renamed body');
  }
  assert.deepEqual({ ...BASELINE_MANIFEST.expected }, CURRENT);
  assert.equal(BASELINE_MANIFEST.machine.postgresVersion, REVIEWED_VALUES.postgresVersion);
  const refs = { [MIGRATION_A.file]: 'MIGRATION_A', [ADMIN_FIX.file]: 'ADMIN_FIX' };
  for (const [f, spec] of Object.entries(BASELINE_MANIFEST.inputs)) {
    assert.equal(spec.sha256, refs[f] ?? REVIEWED_VALUES.inputs[f], f);
  }
  assert.equal(Object.keys(BASELINE_MANIFEST.inputs).length, Object.keys(REVIEWED_VALUES.inputs).length + 2);
  assert.ok(Object.isFrozen(BASELINE_MANIFEST) && Object.isFrozen(BASELINE_MANIFEST.inputs) && Object.isFrozen(BASELINE_MANIFEST.expected)
    && Object.isFrozen(BASELINE_MANIFEST.reviewed) && Object.isFrozen(BASELINE_MANIFEST.reviewed.evidence));
  assert.deepEqual(manifestProblems(), []);
  // The committed inputs and this PC's postgres-version file match (file hashing only).
  assert.deepEqual(inputProblems(REPO), []);
  // Open at manifest level for --r0 and --rebuild (each run still has the
  // marker rules: --r0 without any marker, --rebuild only while
  // REBUILD-REQUIRED exists) and, with the R0 record, for the W1 SQL
  // sessions ('sql'); without the record 'sql' closes for exactly one reason.
  for (const mode of ['r0', 'rebuild']) {
    assert.deepEqual(baselineGate(mode, REPO), { ok: true, problems: [], expected: CURRENT }, mode);
  }
  assert.deepEqual(baselineGate('sql', REPO), { ok: true, problems: [], expected: CURRENT });
  const withoutR0 = baselineGate('sql', REPO, { ...BASELINE_MANIFEST, r0: null });
  assert.deepEqual(withoutR0, { ok: false, problems: ['no reviewed R0 record in the baseline manifest (R0 has not passed and been reviewed yet)'], expected: null });
  assert.deepEqual(baselineGate('none', REPO), { ok: true, problems: [], expected: null });
  // E0 and every rebuild export are compared with exactly these values; the
  // pre-fix schema no longer matches.
  assert.deepEqual(compareWithManifest(CURRENT), { ok: true, how: 'equals the reviewed baseline manifest' });
  assert.equal(compareWithManifest({ schema: REVIEWED_VALUES.schema, roles: REVIEWED_VALUES.roles }).ok, false);
  assert.equal(compareWithManifest({ schema: CURRENT.schema, roles: H('b') }).ok, false);
  assert.equal(compareWithManifest({ schema: H('a'), roles: CURRENT.roles }).ok, false);
  // The evidence folders still hold E0 dumps with exactly these hashes
  // (git-ignored machine evidence; checked where present).
  for (const d of EVIDENCE) {
    const dir = path.join(HERE, '.out', d);
    if (!fs.existsSync(dir)) continue;
    assert.equal(sha(fs.readFileSync(path.join(dir, 'E0_schema.sql'))), REVIEWED_VALUES.schema, `${d} E0 schema`);
    assert.equal(sha(fs.readFileSync(path.join(dir, 'E0_roles.sql'))), REVIEWED_VALUES.roles, `${d} E0 roles`);
  }
});

test('manifest structure: exactly the three committed migration files, the mg2 export commands, Migration A and the fix by reference to their one pin', () => {
  assert.deepEqual(fs.readdirSync(path.join(REPO, 'supabase', 'migrations')).filter((n) => !n.startsWith('.')).sort(), [...MIGRATION_FILES].sort());
  assert.equal(BASELINE_MANIFEST.exports, E_EXPORT_ARGS);
  assert.deepEqual(Object.keys(BASELINE_MANIFEST.inputs).sort(), ['supabase/config.toml', 'supabase/roles.sql', 'supabase/seed.sql',
    ...MIGRATION_FILES.map((f) => `supabase/migrations/${f}`), MIGRATION_A.file, ADMIN_FIX.file].sort());
  for (const f of MIGRATION_FILES) assert.equal(BASELINE_MANIFEST.inputs[`supabase/migrations/${f}`].hash, 'bytes', f);
  assert.equal(BASELINE_MANIFEST.inputs[MIGRATION_A.file].hash, 'bytes');
  assert.equal(BASELINE_MANIFEST.inputs[ADMIN_FIX.file].hash, 'bytes');
  for (const f of ['supabase/config.toml', 'supabase/roles.sql', 'supabase/seed.sql']) assert.equal(BASELINE_MANIFEST.inputs[f].hash, 'text', f);
  // The byte-hashed files are the ones Git never converts.
  const ga = fs.readFileSync(path.join(REPO, '.gitattributes'), 'utf8');
  assert.match(ga, /^supabase\/migrations\/\*\.sql -text$/m);
  assert.match(ga, /^backend\/sql\/\*\.sql -text$/m);
});

test('a reviewed manifest that matches the inputs passes every gate; E0 must equal both expected hashes', () => {
  const r = fakeRepo();
  try {
    assert.deepEqual(manifestProblems(r.manifest), []);
    assert.deepEqual(inputProblems(r.dir, r.manifest), []);
    for (const mode of ['sql', 'rebuild', 'r0']) {
      const g = baselineGate(mode, r.dir, r.manifest);
      assert.deepEqual(g, { ok: true, problems: [], expected: { schema: H('a'), roles: H('b') } }, mode);
    }
    assert.deepEqual(compareWithManifest({ schema: H('a'), roles: H('b') }, r.manifest), { ok: true, how: 'equals the reviewed baseline manifest' });
    assert.match(compareWithManifest({ schema: H('c'), roles: H('b') }, r.manifest).how, /differs .*\(schema\)/);
    assert.match(compareWithManifest({ schema: H('a'), roles: H('c') }, r.manifest).how, /differs .*\(roles\)/);
    assert.match(compareWithManifest({ schema: H('c'), roles: H('c') }, r.manifest).how, /\(schema, roles\)/);
    assert.equal(compareWithManifest(null, r.manifest).ok, false);
    // CRLF vs LF of a text input makes no difference; any content change does.
    r.put('supabase/seed.sql', 'INSERT 1;\n');
    assert.deepEqual(inputProblems(r.dir, r.manifest), []);
  } finally { r.rm(); }
});

test('mismatches fail closed: changed input, missing input, extra or missing migration, wrong postgres version, changed Migration A', () => {
  const r = fakeRepo();
  try {
    r.put('supabase/roles.sql', 'CREATE ROLE y;\r\n');
    assert.match(inputProblems(r.dir, r.manifest).join(), /supabase\/roles\.sql: SHA-256 .* is not the reviewed/);
    r.put('supabase/roles.sql', 'CREATE ROLE x;\r\n');
    // A byte-hashed migration: a CRLF conversion alone is a mismatch.
    const m0 = `supabase/migrations/${MIGRATION_FILES[0]}`;
    r.put(m0, `-- ${MIGRATION_FILES[0]}\r\nSELECT 1;\r\n`);
    assert.match(inputProblems(r.dir, r.manifest).join(), new RegExp(MIGRATION_FILES[0]));
    r.put(m0, `-- ${MIGRATION_FILES[0]}\nSELECT 1;\r\n`);
    r.put('supabase/migrations/20270101000000_extra.sql', 'SELECT 2;');
    assert.match(inputProblems(r.dir, r.manifest).join(), /not exactly the reviewed 3 files/);
    fs.rmSync(path.join(r.dir, 'supabase/migrations/20270101000000_extra.sql'));
    fs.rmSync(path.join(r.dir, `supabase/migrations/${MIGRATION_FILES[2]}`));
    const missing = inputProblems(r.dir, r.manifest).join();
    assert.match(missing, /cannot be read/);
    assert.match(missing, /not exactly the reviewed 3 files/);
    r.put(`supabase/migrations/${MIGRATION_FILES[2]}`, `-- ${MIGRATION_FILES[2]}\nSELECT 1;\r\n`);
    r.put('supabase/.temp/postgres-version', '17.12.0.001\n');
    assert.match(inputProblems(r.dir, r.manifest).join(), /postgres-version: 17\.12\.0\.001, reviewed 17\.11\.0\.006/);
    fs.rmSync(path.join(r.dir, 'supabase/.temp/postgres-version'));
    assert.match(inputProblems(r.dir, r.manifest).join(), /postgres-version: missing/);
    r.put('supabase/.temp/postgres-version', '17.11.0.006\n');
    r.put(MIGRATION_A.file, 'changed');
    assert.match(inputProblems(r.dir, r.manifest).join(), /public_inquiry_idempotency\.sql: SHA-256/);
    r.put(MIGRATION_A.file, fs.readFileSync(path.join(REPO, MIGRATION_A.file)));
    assert.deepEqual(inputProblems(r.dir, r.manifest), []);
    // The fix file is byte-hashed: a CR LF → LF conversion alone is a mismatch.
    const realFix = fs.readFileSync(path.join(REPO, ADMIN_FIX.file));
    r.put(ADMIN_FIX.file, Buffer.from(realFix.toString('utf8').replace(/\r\n/g, '\n')));
    assert.match(inputProblems(r.dir, r.manifest).join(), /fix_admin_update_staff_profile_last_admin\.sql: SHA-256/);
    fs.rmSync(path.join(r.dir, ADMIN_FIX.file));
    assert.match(inputProblems(r.dir, r.manifest).join(), /fix_admin_update_staff_profile_last_admin\.sql: cannot be read/);
    r.put(ADMIN_FIX.file, realFix);
    assert.deepEqual(inputProblems(r.dir, r.manifest), []);
    // The gate reports input problems and gives no expected hashes.
    r.put('supabase/config.toml', 'a = 9\r\n');
    const g = baselineGate('rebuild', r.dir, r.manifest);
    assert.equal(g.ok, false);
    assert.equal(g.expected, null);
  } finally { r.rm(); }
});

test('review fields: status, review record, hashes, version and export commands are all required; R0 record only for SQL sessions', () => {
  const r = fakeRepo();
  try {
    const bad = [
      [{ status: 'REVIEWED?' }, /not REVIEWED/],
      [{ reviewed: null }, /no review record/],
      [{ reviewed: { by: 'x', at: 'T', evidence: [] } }, /no review record/],
      [{ expected: { schema: H('a'), roles: null } }, /no reviewed schema\/roles hashes/],
      [{ expected: { schema: 'A'.repeat(64), roles: H('b') } }, /no reviewed schema\/roles hashes/],
      [{ machine: { ...r.manifest.machine, postgresVersion: '17.11' } }, /no reviewed postgres image version/],
      [{ exports: { ...E_EXPORT_ARGS, extra: ['x'] } }, /export commands differ/],
      [{ inputs: { ...r.manifest.inputs, 'supabase/seed.sql': { hash: 'text', sha256: null } } }, /seed\.sql: no reviewed SHA-256/],
      [{ inputs: { ...r.manifest.inputs, 'supabase/seed.sql': { hash: 'crlf', sha256: H('a') } } }, /unknown hash kind/],
      [{ inputs: Object.fromEntries(Object.entries(r.manifest.inputs).filter(([f]) => !f.endsWith(MIGRATION_FILES[1]))) }, /is not a listed input/],
      [{ inputs: {} }, /lists no inputs/],
    ];
    for (const [patch, re] of bad) {
      const m = { ...r.manifest, ...patch };
      assert.match(manifestProblems(m).join('; '), re, JSON.stringify(patch).slice(0, 80));
      for (const mode of ['sql', 'rebuild', 'r0']) assert.equal(baselineGate(mode, r.dir, m).ok, false);
      assert.equal(compareWithManifest({ schema: H('a'), roles: H('b') }, m).ok, false);
    }
    assert.equal(manifestProblems(null)[0], 'baseline manifest missing');
    // R0 record: needed by SQL sessions only.
    const noR0 = { ...r.manifest, r0: null };
    assert.match(r0Problems(noR0)[0], /no reviewed R0 record/);
    assert.equal(baselineGate('sql', r.dir, noR0).ok, false);
    assert.equal(baselineGate('rebuild', r.dir, noR0).ok, true);
    assert.equal(baselineGate('r0', r.dir, noR0).ok, true);
    assert.equal(r0Problems({ r0: { report: '', at: 'T', reviewedBy: 'x' } }).length, 1);
  } finally { r.rm(); }
});

test('no trust on first use: nothing reads or writes BASELINE-REFERENCE.json, nothing writes the manifest, and no baseline is recorded at run time', () => {
  for (const f of fs.readdirSync(HERE).filter((n) => n.endsWith('.mjs') && !n.endsWith('.test.mjs'))) {
    const src = fs.readFileSync(path.join(HERE, f), 'utf8');
    const code = src.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    assert.ok(!/BASELINE-REFERENCE|BASELINE_REFERENCE|checkOrRecordBaseline|readBaselineReference/.test(code), `${f} has no baseline-reference code`);
    assert.ok(!/writeFileSync\([^)]*baselineManifest|baselineManifest\.mjs['"]?\s*,\s*[^)]*write/i.test(code), `${f} never writes the manifest`);
  }
  const src = fs.readFileSync(path.join(HERE, 'baselineManifest.mjs'), 'utf8');
  assert.ok(!/writeFileSync|renameSync|appendFileSync|atomicWriteJson|linkSync/.test(src), 'the manifest module only reads files');
  assert.equal(fs.existsSync(path.join(HERE, '.out', 'BASELINE-REFERENCE.json')), false, 'no reference file exists');
});
