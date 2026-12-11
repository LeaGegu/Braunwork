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
import { MIGRATION_A } from './rebuild.mjs';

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
  put('supabase/.temp/postgres-version', '17.11.0.006\n');
  const inputs = {};
  for (const [f, c] of Object.entries(text)) inputs[f] = { hash: 'text', sha256: sha(Buffer.from(c.replace(/\r\n/g, '\n'))) };
  for (const [f, c] of Object.entries(mig)) inputs[f] = { hash: 'bytes', sha256: sha(Buffer.from(c)) };
  inputs[MIGRATION_A.file] = { hash: 'bytes', sha256: 'MIGRATION_A' };
  const manifest = { ...BASELINE_MANIFEST, status: 'REVIEWED', reviewed: { by: 'test', at: 'T', evidence: ['folder'] }, inputs,
    machine: { ...BASELINE_MANIFEST.machine, postgresVersion: '17.11.0.006' }, expected: { schema: H('a'), roles: H('b') },
    r0: { report: 'r0-folder', at: 'T', reviewedBy: 'test' } };
  return { dir, put, manifest, rm: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// The values G3 approved on 2026-12-11 (README, round 2, section 1).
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

// The R0 record (2026-12-11): the passing R0 report, read step by step.
const R0_RECORD = {
  report: '2026-12-11T03-04-29-443Z-r0',
  at: '2026-12-11T03:08:41.441Z',
  reviewedBy: "Claude Code (report read step by step) under the owner's full execution authorization of 2026-12-11; not reviewed by G3",
};

test('manifest as committed: REVIEWED with the approved values unchanged; the R0 record of the passing R0 opens the W1 SQL sessions too', () => {
  assert.equal(BASELINE_MANIFEST.status, 'REVIEWED');
  assert.equal(BASELINE_MANIFEST.reviewed.at, '2026-12-11');
  assert.match(BASELINE_MANIFEST.reviewed.by, /G3/);
  assert.deepEqual([...BASELINE_MANIFEST.reviewed.evidence], EVIDENCE);
  assert.deepEqual({ ...BASELINE_MANIFEST.r0 }, R0_RECORD);
  assert.ok(Object.isFrozen(BASELINE_MANIFEST.r0));
  assert.deepEqual(r0Problems(), []);
  // On this PC the recorded report folder exists (.out is git-ignored, so it
  // is checked only where present): it must be a passing R0 that finished at
  // the recorded time, with no blocker and the rebuilt export equal to the
  // manifest.
  const r0Dir = path.join(HERE, '.out', R0_RECORD.report);
  if (fs.existsSync(r0Dir)) {
    const rep = JSON.parse(fs.readFileSync(path.join(r0Dir, 'report.json'), 'utf8'));
    assert.equal(rep.result, 'PASS');
    assert.equal(rep.finished, R0_RECORD.at);
    assert.deepEqual(rep.blockers, []);
    assert.ok(rep.steps.every((s) => s.ok === true));
    assert.ok(rep.steps.some((s) => s.step.startsWith('R0 passed: a fresh rebuild from committed files equals the reviewed manifest')));
    const exp = rep.steps.find((s) => s.step === 'rebuild: schema and roles export = baseline');
    assert.deepEqual(exp.detail.rebuilt, { schema: REVIEWED_VALUES.schema.slice(0, 16), roles: REVIEWED_VALUES.roles.slice(0, 16) });
  }
  assert.deepEqual({ ...BASELINE_MANIFEST.expected }, { schema: REVIEWED_VALUES.schema, roles: REVIEWED_VALUES.roles });
  assert.equal(BASELINE_MANIFEST.machine.postgresVersion, REVIEWED_VALUES.postgresVersion);
  for (const [f, spec] of Object.entries(BASELINE_MANIFEST.inputs)) {
    assert.equal(spec.sha256, f === MIGRATION_A.file ? 'MIGRATION_A' : REVIEWED_VALUES.inputs[f], f);
  }
  assert.equal(Object.keys(BASELINE_MANIFEST.inputs).length, Object.keys(REVIEWED_VALUES.inputs).length + 1);
  assert.ok(Object.isFrozen(BASELINE_MANIFEST) && Object.isFrozen(BASELINE_MANIFEST.inputs) && Object.isFrozen(BASELINE_MANIFEST.expected)
    && Object.isFrozen(BASELINE_MANIFEST.reviewed) && Object.isFrozen(BASELINE_MANIFEST.reviewed.evidence));
  assert.deepEqual(manifestProblems(), []);
  // The committed inputs and this PC's postgres-version file match (file hashing only).
  assert.deepEqual(inputProblems(REPO), []);
  // Open at manifest level (each run still has the marker rules: --r0
  // without any marker, --rebuild only while REBUILD-REQUIRED exists, a W1
  // session only without it); the W1 SQL sessions ('sql') since the R0 record.
  for (const mode of ['r0', 'rebuild', 'sql']) {
    assert.deepEqual(baselineGate(mode, REPO), { ok: true, problems: [], expected: { schema: REVIEWED_VALUES.schema, roles: REVIEWED_VALUES.roles } }, mode);
  }
  // Without the R0 record the W1 SQL sessions would be refused, for exactly one reason.
  const noR0 = baselineGate('sql', REPO, { ...BASELINE_MANIFEST, r0: null });
  assert.equal(noR0.ok, false);
  assert.equal(noR0.expected, null);
  assert.deepEqual(noR0.problems, ['no reviewed R0 record in the baseline manifest (R0 has not passed and been reviewed yet)']);
  assert.deepEqual(baselineGate('none', REPO), { ok: true, problems: [], expected: null });
  // E0 and every rebuild export are compared with exactly these values.
  assert.deepEqual(compareWithManifest({ schema: REVIEWED_VALUES.schema, roles: REVIEWED_VALUES.roles }), { ok: true, how: 'equals the reviewed baseline manifest' });
  assert.equal(compareWithManifest({ schema: REVIEWED_VALUES.schema, roles: H('b') }).ok, false);
  assert.equal(compareWithManifest({ schema: H('a'), roles: REVIEWED_VALUES.roles }).ok, false);
  // The evidence folders still hold E0 dumps with exactly these hashes
  // (git-ignored machine evidence; checked where present).
  for (const d of EVIDENCE) {
    const dir = path.join(HERE, '.out', d);
    if (!fs.existsSync(dir)) continue;
    assert.equal(sha(fs.readFileSync(path.join(dir, 'E0_schema.sql'))), REVIEWED_VALUES.schema, `${d} E0 schema`);
    assert.equal(sha(fs.readFileSync(path.join(dir, 'E0_roles.sql'))), REVIEWED_VALUES.roles, `${d} E0 roles`);
  }
});

test('manifest structure: exactly the three committed migration files, the mg2 export commands, Migration A by reference to its one pin', () => {
  assert.deepEqual(fs.readdirSync(path.join(REPO, 'supabase', 'migrations')).filter((n) => !n.startsWith('.')).sort(), [...MIGRATION_FILES].sort());
  assert.equal(BASELINE_MANIFEST.exports, E_EXPORT_ARGS);
  assert.deepEqual(Object.keys(BASELINE_MANIFEST.inputs).sort(), ['supabase/config.toml', 'supabase/roles.sql', 'supabase/seed.sql',
    ...MIGRATION_FILES.map((f) => `supabase/migrations/${f}`), MIGRATION_A.file].sort());
  for (const f of MIGRATION_FILES) assert.equal(BASELINE_MANIFEST.inputs[`supabase/migrations/${f}`].hash, 'bytes', f);
  assert.equal(BASELINE_MANIFEST.inputs[MIGRATION_A.file].hash, 'bytes');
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
