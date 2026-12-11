// The reviewed baseline manifest (G3 consolidated remediation, round 2,
// 2026-12-10). Replaces the trust-on-first-use baseline reference
// (.out/BASELINE-REFERENCE.json, no longer read or written anywhere).
// Written 2026-12-10 without any database, Docker or Supabase. R0 passed on
// 2026-12-11 for the original baseline (recorded in supersededR0 below).
//
// REVISION 1 (2026-12-11, approved by the owner; NOT reviewed by G3): the
// last-admin fix (backend/sql/fix_admin_update_staff_profile_last_admin.sql,
// pinned as ADMIN_FIX in rebuild.mjs) is now applied by every rebuild right
// after Migration A. It changes only the body of
// public.admin_update_staff_profile (two variable names), so the roles hash
// stays and the schema hash changes from e00f431a… to 7b9e4879…. The new
// value was derived without a database: the passing R0's E_REBUILD schema
// dump (= e00f431a…) with only the seven lines that hold the two renamed
// variables changed (line endings kept), as the fix's post-check requires.
// Only a new R0 proves it: that R0 passed on 2026-12-11 (report
// 2026-12-11T05-29-05-449Z-r0, E_REBUILD = 7b9e4879…) and is recorded in r0
// below, so the W1 SQL sessions pass the gate again.
//
// Rule: the trusted baseline lives ONLY in this reviewed file. No session,
// rebuild or R0 run ever writes, records or updates it; a mismatch always
// fails closed and is never "fixed" by copying a result in here. Changing
// any value below needs a new review (G3 and the owner).
//
// STATUS: REVIEWED (activated 2026-12-11). G3 approved the values on
// 2026-12-11 after two confirmations (postgres-version pinning; E_BEFORE_R0
// is evidence only); the owner instructed the activation. The values below
// are exactly those in backend/test-db/w1/README.md, "G3 consolidated
// remediation, round 2", section 1 (unchanged by the activation; Revision 1
// above then changed the inputs, the expected schema hash and the R0
// record). Gates: --r0 and --rebuild pass the manifest gate (each with its
// marker preconditions); --w1-tests, --w1-fixtures and --w1-publish also
// need the R0 record, which is filled in only after a passing R0 report for
// the current values has been read (see r0 below).
//
// What the manifest pins and how each part is checked:
//   inputs     the committed files a rebuild is built from (static: hashed
//              by every preflight before anything starts). The migration
//              files and Migration A are byte-protected in .gitattributes
//              (-text), so they are hashed as raw bytes; config.toml,
//              roles.sql and seed.sql are not protected, so Git may convert
//              them (core.autocrlf is true on this PC; they are LF in the
//              working tree as of 2026-12-10); they contain no multi-line
//              literal and are hashed with CRLF normalised to LF
//              (textSha256, as the W1 test-file pins).
//   migrations supabase/migrations/ must contain exactly these files (an
//              extra migration would change the rebuild).
//   machine    supabase/.temp/postgres-version (git-ignored machine state;
//              checked at preflight) and the image tag. Image TAGS are
//              pinned, not digests (REQUIRED_IMAGES in run.mjs).
//   exports    the export commands, which must be exactly mg2's
//              E_EXPORT_ARGS (asserted, not copied).
//   expected   the schema and roles hashes a fresh rebuild must produce
//              (dynamic: only a real rebuild can show them; first proven
//              by R0).
//   r0         the reviewed R0 record (report folder and time), filled in
//              by a reviewer after reading a passing R0 report. Ordinary SQL
//              sessions require it; R0 and --rebuild do not.
// Not covered by the manifest (stated, not hidden): the auth, storage,
// extensions, realtime and other image-owned schemas, extensions, event
// triggers, publications, database-level settings, sequence values and role
// passwords. Committed files create nothing there (checked 2026-12-10); they
// come from the Supabase images and the CLI, which are pinned by tag and
// version only. Data is checked separately by the rebuild's seed profile.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { E_EXPORT_ARGS } from './mg2.mjs';
import { ADMIN_FIX, MIGRATION_A } from './rebuild.mjs';

const HEX64 = /^[0-9a-f]{64}$/;
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const textSha256 = (buf) => sha256(Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n'), 'utf8'));

export const MIGRATION_FILES = Object.freeze([
  '20261125235959_local_only_baseline_prepare.sql',
  '20261126000000_baseline_schema.sql',
  '20261126000001_local_only_baseline_finish.sql',
]);

export const BASELINE_MANIFEST = Object.freeze({
  status: 'REVIEWED',
  // Report folders under tools/offline-db-session/.out/ whose E0 dumps (and
  // E3 dumps, in the four completed runs) give the expected hashes below.
  reviewed: Object.freeze({
    by: 'G3 reviewer (values and E_BEFORE_R0 behaviour approved); activation instructed by the owner',
    at: '2026-12-11',
    evidence: Object.freeze([
      '2026-12-08T14-01-25-620Z-mg2', '2026-12-08T18-19-26-172Z-mg2',
      '2026-12-09T09-16-59-072Z-w1tests', '2026-12-09T09-41-12-610Z-w1tests',
      '2026-12-09T10-39-04-851Z-w1tests',
    ]),
  }),
  inputs: Object.freeze({
    'supabase/config.toml': Object.freeze({ hash: 'text', sha256: '9cfe4bd6588c8d32344c44932b2e517e91cfa1f238757833facf57fc55bed950' }),
    'supabase/roles.sql': Object.freeze({ hash: 'text', sha256: '6f1ab1b156cd238c697a92da9eeed6d366af65d56294e1ccc052e384823c75fe' }),
    'supabase/seed.sql': Object.freeze({ hash: 'text', sha256: '29f3c9356c09b263d76fd8703cdb95faf292324b8a4d98e2642ca1c71834113a' }),
    [`supabase/migrations/${MIGRATION_FILES[0]}`]: Object.freeze({ hash: 'bytes', sha256: '70d42731d082f6ad3a62ee211838814a066115d894e4dca14888e17e58579597' }),
    [`supabase/migrations/${MIGRATION_FILES[1]}`]: Object.freeze({ hash: 'bytes', sha256: 'c16470b018798c1751fa91e5822da6a44f511c03620e61caf5b2145a5b53db85' }),
    [`supabase/migrations/${MIGRATION_FILES[2]}`]: Object.freeze({ hash: 'bytes', sha256: '26524935e21a3a077ee5e7a815fdf904e61563fa1be5804d53a627f5a829c265' }),
    // Migration A: the existing pin in rebuild.mjs is the one source of
    // truth (MIGRATION_A.sha256); the manifest refers to it.
    [MIGRATION_A.file]: Object.freeze({ hash: 'bytes', sha256: 'MIGRATION_A' }),
    // The last-admin fix (Revision 1): likewise pinned once, in rebuild.mjs.
    [ADMIN_FIX.file]: Object.freeze({ hash: 'bytes', sha256: 'ADMIN_FIX' }),
  }),
  migrationsDir: 'supabase/migrations',
  machine: Object.freeze({
    postgresVersionFile: 'supabase/.temp/postgres-version',
    // Git-ignored machine state (supabase/.gitignore: .temp); checked at
    // every preflight, backed by the cached-image list, the no-download
    // rule and the "Dumped from/by 17.11" lines inside the schema export.
    postgresVersion: '17.11.0.006',
  }),
  exports: E_EXPORT_ARGS,
  // roles: E0 (and, in the four completed runs, E3) of the five report
  // folders above; re-hashed from the dump files on 2026-12-10; unchanged by
  // Revision 1. schema: Revision 1 (derived, see the header; the reviewed
  // pre-fix value was e00f431a4f4392a9a11bcf0630e5c7e2b64fcc89633d91e76f596ef8ca711365).
  expected: Object.freeze({
    schema: '7b9e48798e0f5b8f9ed3af2009342c8905c75c137042db41dca93869b3cd709d',
    roles: '61288d6ef35f9cdd98f9030d03488c307e43ac0730b229bbb3ca24478eada118',
  }),
  revision: Object.freeze({
    number: 1,
    at: '2026-12-11',
    approvedBy: 'owner (2026-12-11: add the last-admin fix to the local baseline, then R0 and Session 3 again)',
    g3: 'not reviewed',
    changed: Object.freeze(['inputs: + backend/sql/fix_admin_update_staff_profile_last_admin.sql',
      'expected.schema: e00f431a… → 7b9e4879… (derived; proven only by a new R0)', 'r0: cleared until the new R0']),
  }),
  // The R0 record for the CURRENT values (Revision 1): PASS, report read step
  // by step (45 steps, all OK, no blocker; E_BEFORE_R0 e00f431a… = the
  // pre-fix state, evidence only; db reset exit 0, no download attempt; P-B
  // before and after; Migration A and the fix each ended in COMMIT, the fix
  // with both BWFIX NOTICEs; E_REBUILD schema 7b9e4879… and roles 61288d6e…
  // = the values above, re-hashed from the dump files; seed profile 14
  // tables; no W1 objects; planned marker written and cleared; clean stop;
  // watchdog ended on request after 19 checks, about 7.5 s per check).
  r0: Object.freeze({
    report: '2026-12-11T05-29-05-449Z-r0',
    at: '2026-12-11T05:31:49.775Z',
    schema: '7b9e48798e0f5b8f9ed3af2009342c8905c75c137042db41dca93869b3cd709d',
    reviewedBy: "Claude Code (report read step by step) under the owner's full execution authorization of 2026-12-11; not reviewed by G3",
  }),
  // The R0 of the original (pre-fix) values: PASS, report read step by step
  // (43 steps, all OK; E_BEFORE_R0 and E_REBUILD both e00f431a…). Kept as
  // history only; it does not open any session.
  supersededR0: Object.freeze({
    report: '2026-12-11T03-04-29-443Z-r0',
    at: '2026-12-11T03:08:41.441Z',
    schema: 'e00f431a4f4392a9a11bcf0630e5c7e2b64fcc89633d91e76f596ef8ca711365',
    reviewedBy: "Claude Code (report read step by step) under the owner's full execution authorization of 2026-12-11; not reviewed by G3",
  }),
});

const PINS = Object.freeze({ MIGRATION_A: MIGRATION_A.sha256, ADMIN_FIX: ADMIN_FIX.sha256 });
const inputHash = (spec) => (Object.hasOwn(PINS, spec.sha256 ?? '') ? PINS[spec.sha256] : spec.sha256);

// Structural validity of the manifest itself (no file access). Returns
// problems; empty = usable. Fails closed on anything not reviewed.
export function manifestProblems(m = BASELINE_MANIFEST) {
  const p = [];
  if (!m || typeof m !== 'object') return ['baseline manifest missing'];
  if (m.status !== 'REVIEWED') p.push(`baseline manifest status is ${JSON.stringify(m.status)}, not REVIEWED (pending G3/owner review)`);
  if (!m.reviewed || typeof m.reviewed.by !== 'string' || typeof m.reviewed.at !== 'string'
    || !Array.isArray(m.reviewed.evidence) || m.reviewed.evidence.length === 0) p.push('baseline manifest has no review record');
  const inputs = Object.entries(m.inputs ?? {});
  if (inputs.length === 0) p.push('baseline manifest lists no inputs');
  for (const [f, spec] of inputs) {
    if (!['bytes', 'text'].includes(spec?.hash)) p.push(`input ${f}: unknown hash kind`);
    if (!HEX64.test(inputHash(spec ?? {}) ?? '')) p.push(`input ${f}: no reviewed SHA-256`);
  }
  for (const f of MIGRATION_FILES) if (!m.inputs?.[`${m.migrationsDir}/${f}`]) p.push(`migration ${f} is not a listed input`);
  if (typeof m.machine?.postgresVersion !== 'string' || !/^\d+\.\d+\.\d+\.\d+$/.test(m.machine.postgresVersion)) {
    p.push('baseline manifest has no reviewed postgres image version');
  }
  if (JSON.stringify(m.exports) !== JSON.stringify(E_EXPORT_ARGS)) p.push('baseline manifest export commands differ from mg2 E_EXPORT_ARGS');
  if (!HEX64.test(m.expected?.schema ?? '') || !HEX64.test(m.expected?.roles ?? '')) p.push('baseline manifest has no reviewed schema/roles hashes');
  return p;
}

// The committed inputs and the machine state against the manifest (file
// reads only). Returns problems; empty = they match.
export function inputProblems(repo, m = BASELINE_MANIFEST, fsi = fs) {
  const p = [];
  for (const [f, spec] of Object.entries(m.inputs ?? {})) {
    let bytes;
    try { bytes = fsi.readFileSync(path.join(repo, f)); } catch { p.push(`${f}: cannot be read`); continue; }
    const actual = spec.hash === 'text' ? textSha256(bytes) : sha256(bytes);
    const want = inputHash(spec);
    if (actual !== want) p.push(`${f}: SHA-256 ${actual.slice(0, 16)}… is not the reviewed ${String(want).slice(0, 16)}…`);
  }
  let listed;
  try { listed = fsi.readdirSync(path.join(repo, m.migrationsDir)).filter((n) => !n.startsWith('.')).sort(); } catch { listed = null; }
  if (!listed) p.push(`${m.migrationsDir}: cannot be listed`);
  else if (JSON.stringify(listed) !== JSON.stringify([...MIGRATION_FILES].sort())) {
    p.push(`${m.migrationsDir} contains ${JSON.stringify(listed)}, not exactly the reviewed ${MIGRATION_FILES.length} files`);
  }
  let version = null;
  try { version = fsi.readFileSync(path.join(repo, m.machine.postgresVersionFile), 'utf8').trim(); } catch { /* missing */ }
  if (version !== m.machine?.postgresVersion) p.push(`${m.machine.postgresVersionFile}: ${version ?? 'missing'}, reviewed ${m.machine?.postgresVersion ?? 'none'}`);
  return p;
}

// The R0 record (reviewed, in this file). Ordinary SQL sessions need it.
export function r0Problems(m = BASELINE_MANIFEST) {
  const r = m?.r0;
  return r && typeof r.report === 'string' && r.report !== '' && typeof r.at === 'string' && typeof r.reviewedBy === 'string'
    ? [] : ['no reviewed R0 record in the baseline manifest (R0 has not passed and been reviewed yet)'];
}

// The gate for one run.mjs mode, before anything starts. mode: 'sql'
// (--w1-tests, --w1-fixtures), 'rebuild' (--rebuild), 'r0' (--r0), anything
// else: no gate (read-only preflight). Returns { ok, problems, expected }.
export function baselineGate(mode, repo, m = BASELINE_MANIFEST, fsi = fs) {
  if (!['sql', 'rebuild', 'r0'].includes(mode)) return { ok: true, problems: [], expected: null };
  const problems = manifestProblems(m);
  if (problems.length === 0) problems.push(...inputProblems(repo, m, fsi));
  if (mode === 'sql') problems.push(...r0Problems(m));
  return { ok: problems.length === 0, problems, expected: problems.length === 0 ? { schema: m.expected.schema, roles: m.expected.roles } : null };
}

// A session's E0 (or a rebuild's export) against the manifest. Pure.
export function compareWithManifest(exported, m = BASELINE_MANIFEST) {
  if (manifestProblems(m).length) return { ok: false, how: 'baseline manifest not reviewed' };
  const schema = exported?.schema === m.expected.schema;
  const roles = exported?.roles === m.expected.roles;
  return schema && roles ? { ok: true, how: 'equals the reviewed baseline manifest' }
    : { ok: false, how: `differs from the reviewed baseline manifest (${[!schema && 'schema', !roles && 'roles'].filter(Boolean).join(', ')})` };
}
