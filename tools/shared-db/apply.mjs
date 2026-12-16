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
// W2 (added 2026-12-12; approved by the owner and run on the shared
// database on 2026-12-13, every phase as expected; a further run needs the
// owner's new approval and the preflight refuses it): phases P8 and P9 apply
// backend/sql/w2_website_pages.sql (the page documents of the Website
// CMS: page text, reviews and photos) the same way: dry run first, then COMMIT, then read-only and
// rolled-back checks. Start there with --from=P8 (Migration A, the fix and
// W1 are already on the shared database).
//
// Projects (added 2026-12-14; approved by the owner and run on the shared
// database the same day, every phase as expected; a further run needs the
// owner's new approval and the readiness check refuses it): phases P10 and
// P11 apply backend/sql/p1_projects.sql
// (three new tables for the internal Projects page; nothing existing is
// changed) the same way: read-only readiness check and dry run first, then
// COMMIT, then a look from outside, the existing checks (inquiries, staff,
// website) and the Projects checks, all rolled back. Start there with
// --from=P10.
//
// Project website side (added 2026-12-15; approved by the owner and run on
// the shared database the same day, every phase as expected; a further run
// needs the owner's new approval and the readiness check refuses it): phases
// P12 and P13 apply backend/sql/p2_project_website.sql (two new tables for the
// Website tab of a project and the public Portfolio, and one new trigger on
// the photo list; nothing else existing is changed) the same way: read-only
// readiness check and dry run first, then COMMIT, then a look from outside,
// the existing checks (inquiries, staff, website) and the checks of the
// website side, all rolled back. Start there with --from=P12.
//
// W3 (added 2026-12-15; approved by the owner and run on the shared
// database the same day, every phase as expected; a further run needs the
// owner's new approval and the readiness check refuses it): phases P14 and
// P15 apply
// backend/sql/w3_website_later_fields.sql (fields added to two website
// documents after W2: the Home video and the core values with two texts;
// it widens one rule and replaces the text of two functions; no stored row
// and nothing else is changed) the same way: read-only readiness check and
// dry run first, then COMMIT, then a look from outside and the existing
// checks (inquiries, staff, website), rolled back. Start there with
// --from=P14.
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
import { isDeepStrictEqual } from 'node:util';
import { projectFields } from '../../shared/projectSpec.js';
import { websitePageKeys } from '../../shared/websiteContentSpec.js';
import { W2_FILE, W2_INPUTS, signatures as W2_SIGNATURES } from '../website-sql/build-w2.mjs';
import { W3_FILE, functionTextMd5 as w3FunctionTextMd5, laterFields as W3_LATER_FIELDS } from '../website-sql/build-w3.mjs';
import { MIGRATION as W1 } from '../offline-db-session/mg2.mjs';
import { ADMIN_FIX, MIGRATION_A } from '../offline-db-session/rebuild.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..');
export const IMAGE = 'ghcr.io/supabase/postgres:17.11.0.006';
export const APP_NAME = 'braunwork-shared-runner';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// The changes, in the approved order (W2: applied on the shared database 2026-12-13, generated by
// tools/website-sql/build-w2.mjs and pinned here; a rebuilt file needs a
// new pin and a new review). commitLine/commitText: the one line a dry run
// changes to ROLLBACK.
export const CHANGES = Object.freeze({
  migration_a: Object.freeze({ file: MIGRATION_A.file, sha256: MIGRATION_A.sha256, commitLine: MIGRATION_A.commitLine, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  fix: Object.freeze({ file: ADMIN_FIX.file, sha256: ADMIN_FIX.sha256, commitLine: ADMIN_FIX.commitLine, commitText: 'COMMIT;', notices: ADMIN_FIX.notices }),
  w1: Object.freeze({ file: W1.file, sha256: W1.sha256, commitLine: W1.commitLine, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  w2: Object.freeze({ file: W2_FILE, sha256: '87b9562f876eca520e51d50cbc779a130417a3b0d9ca7a84938a7a49d6e58379', commitLine: 1338, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // Projects (written by hand; applied on the shared database 2026-12-14, final since then).
  projects: Object.freeze({ file: 'backend/sql/p1_projects.sql', sha256: 'b570d16ca98d64697caf40b71c7e41a201f87d64c2985ce8c35e6ba40bf5ea4a', commitLine: 395, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // The website side of projects (written by hand, 2026-12-15).
  projectWebsite: Object.freeze({ file: 'backend/sql/p2_project_website.sql', sha256: 'c2cb2645eda938170462fb0ee1b22155f8ec20e84a8d84a1a0acc63a23f4cfa1', commitLine: 418, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // W3: fields added to two website documents after W2 (generated by
  // tools/website-sql/build-w3.mjs, 2026-12-15, and pinned here).
  w3: Object.freeze({ file: W3_FILE, sha256: '03343fb380e1fcdfaf2eda9d27f45e3db21c66614798602ad841282d2a531432', commitLine: 804, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
});

// W3: the two functions whose text it replaces, with the hash of their
// text before and after (from the generator), the field names it adds, and
// how many lines of the schema export it removes and adds (the rule about
// field names and the two functions; from the rehearsal of 2026-12-15).
export const W3_FUNCTION_MD5 = Object.freeze(w3FunctionTextMd5());
export const W3_FIELD_NAMES = Object.freeze(Object.values(W3_LATER_FIELDS).flat());
export const W3_SCHEMA_DIFF = Object.freeze({ removed: 11, added: 19 });

// Projects: what the change adds, and nothing else.
export const PROJECT_TABLES = Object.freeze(['project_editors', 'project_photos', 'projects']);
export const PROJECT_FUNCTIONS = Object.freeze(['projects_editor_stamp', 'projects_photo_limit', 'projects_photo_stamp', 'projects_stamp']);
export const PROJECT_TRIGGERS = Object.freeze(['project_editors:project_editors_stamp:O', 'project_photos:project_photos_limit:O',
  'project_photos:project_photos_stamp:O', 'projects:projects_stamp:O']);
// [table, policy name, action (r read, a add, w change, d delete)]; all for the role authenticated only.
export const PROJECT_POLICIES = Object.freeze([
  ['project_editors', 'Administrators can give project access', 'a'],
  ['project_editors', 'Administrators can remove project access', 'd'],
  ['project_editors', 'Own project access or administrators', 'r'],
  ['project_photos', 'Active staff can view project photos', 'r'],
  ['project_photos', 'Project managers can add project photos', 'a'],
  ['project_photos', 'Project managers can remove project photos', 'd'],
  ['projects', 'Active staff can view projects', 'r'],
  ['projects', 'Project managers can create projects', 'a'],
  ['projects', 'Project managers can update projects', 'w'],
].map(Object.freeze));
const NOTHING = Object.freeze({ table: [], insert_columns: [], update_columns: [], select_any_column: false });
// What each API role may do with each table (signed-in people: read; fill
// in or change only the listed columns; remove photos and access rows).
export const PROJECT_GRANTS = Object.freeze({
  ...Object.fromEntries(['anon', 'service_role', 'braunwork_function_owner'].flatMap((role) => PROJECT_TABLES.map((table) => [`${role} on ${table}`, NOTHING]))),
  'authenticated on projects': { table: ['SELECT'], insert_columns: [...projectFields].sort(), update_columns: [...projectFields].sort(), select_any_column: true },
  'authenticated on project_photos': { table: ['DELETE', 'SELECT'], insert_columns: ['bytes', 'height', 'id', 'project_id', 'width'], update_columns: [], select_any_column: true },
  'authenticated on project_editors': { table: ['DELETE', 'SELECT'], insert_columns: ['staff_id'], update_columns: [], select_any_column: true },
});

// The website side of projects: what the change adds, and nothing else.
export const PORTFOLIO_TABLES = Object.freeze(['project_published', 'project_website']);
export const PORTFOLIO_FUNCTIONS = Object.freeze(['project_website_photo_guard', 'project_website_publish', 'project_website_stamp']);
export const PORTFOLIO_PHOTO_TRIGGER = 'project_photos:project_photos_website_guard:O';
// The triggers on the two tables and ALL triggers on the photo list afterwards.
export const PORTFOLIO_TRIGGERS = Object.freeze([...PROJECT_TRIGGERS.filter((t) => t.startsWith('project_photos:')), PORTFOLIO_PHOTO_TRIGGER,
  'project_published:project_published_publish:O', 'project_website:project_website_stamp:O'].sort());
// [table, policy name, action, role]: signed-in people, except the one read
// rule for the backend's service key (the public website reads through it).
export const PORTFOLIO_POLICIES = Object.freeze([
  ['project_published', 'Active staff can view published projects', 'r', 'authenticated'],
  ['project_published', 'Administrators can publish project changes', 'w', 'authenticated'],
  ['project_published', 'Administrators can publish projects', 'a', 'authenticated'],
  ['project_published', 'Administrators can unpublish projects', 'd', 'authenticated'],
  ['project_published', 'The public website reads published projects', 'r', 'service_role'],
  ['project_website', 'Active staff can view project website drafts', 'r', 'authenticated'],
  ['project_website', 'Project managers can save project website drafts', 'w', 'authenticated'],
  ['project_website', 'Project managers can start project website drafts', 'a', 'authenticated'],
].map(Object.freeze));
const NO_ACCESS = Object.freeze({ table: [], select_columns: [], insert_columns: [], update_columns: [] });
// What each API role may do with the two tables. The service key reads
// three columns of the published copies and nothing else; without a
// sign-in (anon) there is nothing at all.
export const PORTFOLIO_GRANTS = Object.freeze({
  ...Object.fromEntries(['anon', 'braunwork_function_owner'].flatMap((role) => PORTFOLIO_TABLES.map((table) => [`${role} on ${table}`, NO_ACCESS]))),
  'service_role on project_website': NO_ACCESS,
  'service_role on project_published': { table: [], select_columns: ['content', 'published_at', 'slug'], insert_columns: [], update_columns: [] },
  'authenticated on project_website': { table: ['SELECT'], select_columns: ['content', 'created_at', 'created_by', 'project_id', 'updated_at', 'updated_by'],
    insert_columns: ['content', 'project_id'], update_columns: ['content'] },
  'authenticated on project_published': { table: ['DELETE', 'SELECT'], select_columns: ['content', 'project_id', 'published_at', 'published_by', 'slug'],
    insert_columns: ['content', 'project_id', 'slug'], update_columns: ['content'] },
});

// W2: the functions whose text the change replaces (owner and grants must
// stay as they are) and the one function it adds.
export const W2_HELPER = W2_SIGNATURES['braunwork_private.website_validate_fields'];
export const W2_REPLACED = Object.freeze(Object.values(W2_SIGNATURES).filter((s) => s !== W2_HELPER).sort());
export const W2_ALL_KEYS = Object.freeze(['contact', 'footer', ...websitePageKeys]);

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
  // After W2 (with the Photos document) on top of that: the rehearsal of
  // 2026-12-13 (throwaway container, full run P1 to P9; its export after
  // W1 was the value above).
  afterW2: 'fdfedd5f1f89ab1055befc5dd41db32847ff22d82ff45cd3742f7852c2104f66',
  // After Projects on top of that: the rehearsal of 2026-12-14 (throwaway
  // container with W2, run from P10; its export before was the value above).
  afterProjects: '5f2ca1b1759b3501660799849c987e9c59f6b45ecc59fb713212e3ec6d803bd7',
  // After the project website side on top of that: the rehearsal of
  // 2026-12-15 (throwaway container with Projects, run from P12; its export
  // before was the value above).
  afterProjectWebsite: 'e5bd1f889159ebdcc1f0ca010f8e3cfa9933ef3bab0cd039fe1a915bbf413013',
  // After W3 on top of that: the rehearsal of 2026-12-15 (throwaway
  // container with the project website side, run from P14; its export
  // before was the value above).
  afterW3: 'b1269d0bb7a380fade7179099d1b6b33563b824decf90d3dfff2479368a69895',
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
// the last-administrator rule), 3 after W1 (plus the W1 read paths), 4 after
// W2 (the same checks; every document, and the page documents must be
// published with the text W2 seeded, pages), 5 after W3 (as 4, but the
// page documents only have to be there: by then the website is in real
// use and shows what its editors published).
// v: the result of the read-only run; before, after: the state snapshots
// taken before the first change and right after the checks.
export const VERIFY_BW001 = 'BW001 At least one active administrator must remain';
export const VERIFY_DENIED = Object.freeze({
  submit: 'permission denied for function submit_public_inquiry_idempotent',
  published: 'permission denied for function website_get_published',
});
export function judgeVerify(level, v, before, after, pages = W2_INPUTS.seed) {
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
    is('verify_w1_documents', { type: 'array', size: level >= 4 ? W2_ALL_KEYS.length : 2 });
    if (level >= 4) {
      const keys = isObject(p) ? Object.keys(p).sort() : [];
      if (!isDeepStrictEqual(keys, [...W2_ALL_KEYS].sort())) problems.push(`verify_w1_published: documents ${keys.join(', ') || 'none'}, expected the ${W2_ALL_KEYS.length} documents`);
      for (const key of websitePageKeys) {
        if (level >= 5) { if (!isObject(p?.[key])) problems.push(`verify_w1_published: no ${key} content`); continue; }
        if (!isDeepStrictEqual(p?.[key], JSON.parse(JSON.stringify(pages[key] ?? null)))) problems.push(`verify_w1_published: ${key} is not the website's built-in text`);
      }
    }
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

// What the read-only snapshots around the W2 change must show. pre, post:
// { w1: values of sql/after_w1.sql, w2: values of sql/after_w2.sql } taken
// right before and right after the change. The change file checks itself
// before its COMMIT; this is a second look from outside.
export function judgeW2(pre, post) {
  const problems = [];
  const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  // Unchanged: roles, memberships, grants, table protection, triggers.
  for (const k of ['V1', 'V2', 'V5', 'w1_execute', 'migration_a_execute', 'private_schema_access', 'w1_tables_rls']) {
    if (post?.w1?.[k] === undefined || !isDeepStrictEqual(pre?.w1?.[k], post.w1[k])) problems.push(`${k} differs from the state before W2 (or could not be read)`);
  }
  for (const k of ['w2_triggers', 'w2_schema_create']) {
    if (post?.w2?.[k] === undefined || !isDeepStrictEqual(pre?.w2?.[k], post.w2[k])) problems.push(`${k} differs from the state before W2 (or could not be read)`);
  }
  if (isObject(post?.w2?.w2_schema_create) && Object.values(post.w2.w2_schema_create).some((x) => x !== false)) problems.push('an owner role may still create objects in schema public');
  // Functions: one new (the helper), the replaced ones with new text, every
  // other one untouched; owner and grants of all existing ones as before.
  const a = pre?.w2?.w2_functions;
  const b = post?.w2?.w2_functions;
  if (!isObject(a) || !isObject(b)) {
    problems.push('the function list could not be read');
  } else {
    const added = Object.keys(b).filter((s) => !(s in a));
    if (!isDeepStrictEqual(added, [W2_HELPER])) problems.push(`functions added: ${added.join(', ') || 'none'}, expected only ${W2_HELPER}`);
    for (const s of Object.keys(a)) {
      if (!(s in b)) { problems.push(`function missing afterwards: ${s}`); continue; }
      if (a[s].owner !== b[s].owner || a[s].acl !== b[s].acl) problems.push(`owner or grants changed: ${s}`);
      const replaced = W2_REPLACED.includes(s);
      if (replaced && a[s].md5 === b[s].md5) problems.push(`function text not replaced: ${s}`);
      if (!replaced && a[s].md5 !== b[s].md5) problems.push(`function text changed unexpectedly: ${s}`);
    }
    for (const s of W2_REPLACED) if (!(s in a)) problems.push(`function to replace was not there before: ${s}`);
  }
  const h = post?.w2?.w2_helper;
  const wantHelper = { exists: true, owner: 'postgres', security_definer: false, editor: true, publisher: false, access_admin: false, service_role: false, anon: false, authenticated: false };
  if (!isObject(h) || Object.keys(wantHelper).some((k) => h[k] !== wantHelper[k])) problems.push(`the helper function is not as designed: ${JSON.stringify(h ?? null)}`);
  if (pre?.w2?.w2_helper?.exists !== false) problems.push('the helper function existed before W2 (or could not be read)');
  // Documents: the two W1 documents untouched, the new ones as seeded.
  const docs = (x) => (Array.isArray(x) ? Object.fromEntries(x.map((d) => [d.doc_key, d])) : null);
  const d0 = docs(pre?.w2?.w2_documents);
  const d1 = docs(post?.w2?.w2_documents);
  if (!d0 || !d1) {
    problems.push('the document list could not be read');
  } else {
    if (!isDeepStrictEqual(Object.keys(d0).sort(), ['contact', 'footer'])) problems.push(`documents before W2: ${Object.keys(d0).sort().join(', ') || 'none'}`);
    if (!isDeepStrictEqual(Object.keys(d1).sort(), [...W2_ALL_KEYS].sort())) problems.push(`documents after W2: ${Object.keys(d1).sort().join(', ') || 'none'}`);
    for (const k of ['contact', 'footer']) if (!isDeepStrictEqual(d0[k], d1[k])) problems.push(`the ${k} document changed`);
    for (const k of websitePageKeys) {
      const want = { doc_key: k, draft_revision: 0, published_generation: 0, draft_is_published: true, versions: 1 };
      if (!isDeepStrictEqual(d1[k], want)) problems.push(`the ${k} document is not as seeded: ${JSON.stringify(d1[k] ?? null)}`);
    }
  }
  // The six rules that list documents: before, the five lists of allowed
  // documents name two and the rule about field names spells out only
  // "contact"; afterwards each of the six names every document.
  const lists = (x, want) => isObject(x) && isDeepStrictEqual(Object.values(x).sort(), want);
  if (!lists(pre?.w2?.w2_doc_lists, [1, 2, 2, 2, 2, 2])) problems.push(`document lists before W2 not as expected: ${JSON.stringify(pre?.w2?.w2_doc_lists ?? null)}`);
  if (!lists(post?.w2?.w2_doc_lists, Array(6).fill(W2_ALL_KEYS.length))) problems.push(`document lists after W2 not as expected: ${JSON.stringify(post?.w2?.w2_doc_lists ?? null)}`);
  return problems;
}

// True when `after` is `before` with lines added and nothing else: no
// existing line removed or changed (schema exports before and after a
// change that only adds objects).
export function onlyAdditions(before, after) {
  const old = String(before).split('\n');
  let i = 0;
  for (const line of String(after).split('\n')) if (i < old.length && line === old[i]) i += 1;
  return i === old.length;
}

const isRecord = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// Before the Projects change is even tried as a dry run: s is the result of
// sql/projects_snapshot.sql. Nothing of Projects may be there, and what its
// access rules rely on must be in place.
export function projectsReadiness(s) {
  const problems = [];
  if (!isRecord(s) || !isRecord(s.p_tables) || !isRecord(s.p_functions)) return ['the Projects snapshot could not be read'];
  if (Object.keys(s.p_tables).length) problems.push(`a project table already exists: ${Object.keys(s.p_tables).join(', ')}`);
  if (Object.keys(s.p_functions).length) problems.push(`a Projects function already exists: ${Object.keys(s.p_functions).join(', ')}`);
  if (s.p_auth_uid?.reads_request_claims !== true) problems.push('auth.uid() does not read request.jwt.claims: the access rules would recognise nobody');
  if (s.p_staff_can_read_own_profile?.table_select !== true) problems.push('signed-in people cannot read their own staff profile');
  if (!isRecord(s.p_can_act_as) || ['anon', 'authenticated', 'service_role'].some((r) => s.p_can_act_as[r] !== true)) problems.push('this session cannot act as the API roles, so the checks after the change could not run');
  if (!isRecord(s.p_staff_table) || !(s.p_staff_table.rows >= 1)) problems.push('the staff table could not be read');
  return problems;
}

// What the read-only snapshots around the Projects change must show. pre,
// post: { w1, w2, projects } (values of sql/after_w1.sql, sql/after_w2.sql
// and sql/projects_snapshot.sql) taken right before and right after it.
// The change file checks itself before its COMMIT; this is a second look
// from outside: the three tables exactly as designed, everything else as
// it was.
export function judgeProjects(pre, post) {
  const problems = [...projectsReadiness(pre?.projects).map((p) => `before the change: ${p}`)];
  const a = pre?.projects;
  const b = post?.projects;
  if (!isRecord(a) || !isRecord(b)) return [...problems, 'the Projects snapshot after the change could not be read'];
  // Unchanged: the staff table, every other table and function, the website.
  for (const k of ['p_staff_table', 'p_other_tables', 'p_other_functions', 'p_auth_uid', 'p_public_functions', 'p_published']) {
    if (b[k] === undefined || !isDeepStrictEqual(a[k], b[k])) problems.push(`${k} differs from the state before Projects (or could not be read)`);
  }
  for (const k of ['V1', 'V2', 'V5', 'w1_execute', 'migration_a_execute', 'private_schema_access', 'w1_tables_rls']) {
    if (post?.w1?.[k] === undefined || !isDeepStrictEqual(pre?.w1?.[k], post.w1[k])) problems.push(`${k} differs from the state before Projects (or could not be read)`);
  }
  for (const k of ['w2_functions', 'w2_helper', 'w2_schema_create', 'w2_triggers', 'w2_doc_lists']) {
    if (post?.w2?.[k] === undefined || !isDeepStrictEqual(pre?.w2?.[k], post.w2[k])) problems.push(`${k} differs from the state before Projects (or could not be read)`);
  }
  // Added: exactly the three tables, protected, empty.
  const wantTable = { owner: 'postgres', rls: true, forced: true };
  if (!isDeepStrictEqual(Object.keys(b.p_tables ?? {}).sort(), [...PROJECT_TABLES])) problems.push(`project tables: ${Object.keys(b.p_tables ?? {}).sort().join(', ') || 'none'}`);
  for (const t of PROJECT_TABLES) {
    if (!isDeepStrictEqual(b.p_tables?.[t], wantTable)) problems.push(`${t} is not owned by postgres with row-level security enabled and forced: ${JSON.stringify(b.p_tables?.[t] ?? null)}`);
    if (b.p_rows?.[t] !== 0) problems.push(`${t} is not empty: ${JSON.stringify(b.p_rows?.[t] ?? null)}`);
  }
  const policies = Array.isArray(b.p_policies) ? b.p_policies : [];
  const wantPolicies = PROJECT_POLICIES.map(([table, name, cmd]) => ({ table, name, cmd, permissive: true, roles: ['authenticated'] }));
  if (!isDeepStrictEqual(policies, wantPolicies)) problems.push(`the policies are not the ${wantPolicies.length} designed ones (each for signed-in people only): ${JSON.stringify(policies.map((p) => [p.table, p.name, p.cmd, p.roles]))}`.slice(0, 600));
  if (!isDeepStrictEqual(b.p_grants, PROJECT_GRANTS)) {
    const keys = [...new Set([...Object.keys(b.p_grants ?? {}), ...Object.keys(PROJECT_GRANTS)])].filter((k) => !isDeepStrictEqual(b.p_grants?.[k], PROJECT_GRANTS[k]));
    problems.push(`the grants are not as designed: ${keys.map((k) => `${k} ${JSON.stringify(b.p_grants?.[k] ?? null)}`).join('; ')}`.slice(0, 600));
  }
  if (b.p_public_grants?.count !== 0) problems.push('something on a project table is granted to everyone (PUBLIC)');
  const wantFunction = { owner: 'postgres', security_definer: false, search_path_empty: true, api_roles_may_call: false };
  if (!isDeepStrictEqual(Object.keys(b.p_functions ?? {}).sort(), [...PROJECT_FUNCTIONS])) problems.push(`Projects functions: ${Object.keys(b.p_functions ?? {}).sort().join(', ') || 'none'}`);
  for (const f of PROJECT_FUNCTIONS) if (!isDeepStrictEqual(b.p_functions?.[f], wantFunction)) problems.push(`${f} is not as designed: ${JSON.stringify(b.p_functions?.[f] ?? null)}`);
  if (b.p_public_functions?.count !== 0) problems.push('a Projects function exists in the public schema');
  if (!isDeepStrictEqual(b.p_triggers, [...PROJECT_TRIGGERS])) problems.push(`triggers: ${JSON.stringify(b.p_triggers ?? null)}`);
  if (!isDeepStrictEqual(b.p_published, [])) problems.push('a project table is sent to Realtime subscribers');
  return problems;
}

// What the Projects functional checks (sql/verify_projects.sql) must show.
// v: the result of that run; rowsAfter: p_rows of a snapshot taken after it
// (nothing may be kept).
export const PROJECTS_VERIFY_ERRORS = Object.freeze({
  denied: 'permission denied for table projects',
  rlsProjects: 'new row violates row-level security policy for table "projects"',
  rlsEditors: 'new row violates row-level security policy for table "project_editors"',
});
export function judgeProjectsVerify(v, rowsAfter) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  const people = val.vp_people;
  if (!isRecord(people) || people.admin !== true || typeof people.staff !== 'boolean') return [...problems, `no active administrator to check with: ${JSON.stringify(people ?? null)}`];
  const staff = people.staff;
  is('vp_admin_create', { rows: 1, status: 'planning', creator_is_caller: true });
  is('vp_admin_edit', { rows: 1, editor_is_caller: true, time_moved: true });
  is('vp_admin_photo', { rows: 1, adder_is_caller: true });
  if (staff) {
    is('vp_staff_read', { projects: 1, photos: 1, access_rows_seen: 0 });
    is('vp_staff_edit', { rows: 0 });
    is('vp_admin_grant', { rows: 1, giver_is_caller: true });
    is('vp_editor_create', { rows: 1, creator_is_caller: true, access_rows_seen: 1 });
  } else {
    for (const k of ['vp_staff_read', 'vp_staff_edit', 'vp_admin_grant', 'vp_editor_create']) if (k in val) problems.push(`${k} present although no staff member was found`);
  }
  is('vp_stranger_read', { projects: 0, photos: 0, access_rows_seen: 0 });
  is('vp_rows_inside', { projects: staff ? 2 : 1, photos: 1, editors: staff ? 1 : 0 });
  for (const k of ['vp_anon_read', 'vp_service_read']) if (k in val) problems.push(`${k}: the role was allowed to read projects`);
  // Exactly the expected refusals, nothing else.
  const E = PROJECTS_VERIFY_ERRORS;
  const want = staff ? [E.denied, E.rlsProjects, E.rlsEditors, E.rlsProjects, E.denied, E.denied] : [E.denied, E.rlsProjects, E.denied, E.denied];
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 700));
  for (const t of PROJECT_TABLES) if (rowsAfter?.[t] !== 0) problems.push(`${t} is not empty after the checks: ${JSON.stringify(rowsAfter?.[t] ?? null)}`);
  return problems;
}

// Before the project website change is even tried as a dry run: s is the
// result of sql/portfolio_snapshot.sql. Projects must be there, nothing of
// the website side yet, and the photo list must have exactly its two
// Projects triggers.
export function portfolioReadiness(s) {
  const problems = [];
  if (!isRecord(s) || !isRecord(s.w_tables) || !isRecord(s.w_functions)) return ['the snapshot of the project website side could not be read'];
  if (s.w_projects_there?.tables !== 3) problems.push('Projects is not applied here (its three protected tables were not found)');
  if (Object.keys(s.w_tables).length) problems.push(`a table of the website side already exists: ${Object.keys(s.w_tables).join(', ')}`);
  if (Object.keys(s.w_functions).length) problems.push(`a function of the website side already exists: ${Object.keys(s.w_functions).join(', ')}`);
  const photoTriggers = PROJECT_TRIGGERS.filter((t) => t.startsWith('project_photos:'));
  if (!isDeepStrictEqual(s.w_triggers, photoTriggers)) problems.push(`the photo list does not have exactly its two Projects triggers: ${JSON.stringify(s.w_triggers ?? null)}`);
  if (s.w_auth_uid?.reads_request_claims !== true) problems.push('auth.uid() does not read request.jwt.claims: the access rules would recognise nobody');
  if (!isRecord(s.w_can_act_as) || ['anon', 'authenticated', 'service_role'].some((r) => s.w_can_act_as[r] !== true)) problems.push('this session cannot act as the API roles, so the checks after the change could not run');
  return problems;
}

// What the read-only snapshots around the project website change must show.
// pre, post: { w1, w2, projects, portfolio } (values of sql/after_w1.sql,
// sql/after_w2.sql, sql/projects_snapshot.sql and sql/portfolio_snapshot.sql)
// taken right before and right after it. A second look from outside: the
// two tables exactly as designed, one more trigger on the photo list,
// everything else as it was. Row counts of the internal project tables are
// evidence only (people may be working).
export function judgePortfolio(pre, post) {
  const problems = [...portfolioReadiness(pre?.portfolio).map((p) => `before the change: ${p}`)];
  const a = pre?.portfolio;
  const b = post?.portfolio;
  if (!isRecord(a) || !isRecord(b)) return [...problems, 'the snapshot of the project website side after the change could not be read'];
  const unchanged = (before, after, keys) => {
    for (const k of keys) if (after?.[k] === undefined || !isDeepStrictEqual(before?.[k], after[k])) problems.push(`${k} differs from the state before the change (or could not be read)`);
  };
  // Unchanged: every other table (projects, photos, editors and staff among
  // them) and function, the Projects rules, the website.
  unchanged(a, b, ['w_other_tables', 'w_other_functions', 'w_public_functions', 'w_auth_uid']);
  unchanged(pre?.projects, post?.projects, ['p_tables', 'p_policies', 'p_grants', 'p_public_grants', 'p_functions', 'p_public_functions', 'p_published', 'p_staff_table', 'p_auth_uid']);
  unchanged(pre?.w1, post?.w1, ['V1', 'V2', 'V5', 'w1_execute', 'migration_a_execute', 'private_schema_access', 'w1_tables_rls']);
  unchanged(pre?.w2, post?.w2, ['w2_functions', 'w2_helper', 'w2_schema_create', 'w2_triggers', 'w2_doc_lists']);
  if (!isDeepStrictEqual(post?.projects?.p_triggers, [...PROJECT_TRIGGERS, PORTFOLIO_PHOTO_TRIGGER].sort())) problems.push(`the Projects triggers are not the four of Projects plus the photo guard: ${JSON.stringify(post?.projects?.p_triggers ?? null)}`);
  // Added: exactly the two tables, protected, empty.
  const wantTable = { owner: 'postgres', rls: true, forced: true };
  if (!isDeepStrictEqual(Object.keys(b.w_tables ?? {}).sort(), [...PORTFOLIO_TABLES])) problems.push(`tables of the website side: ${Object.keys(b.w_tables ?? {}).sort().join(', ') || 'none'}`);
  for (const t of PORTFOLIO_TABLES) {
    if (!isDeepStrictEqual(b.w_tables?.[t], wantTable)) problems.push(`${t} is not owned by postgres with row-level security enabled and forced: ${JSON.stringify(b.w_tables?.[t] ?? null)}`);
    if (b.w_rows?.[t] !== 0) problems.push(`${t} is not empty: ${JSON.stringify(b.w_rows?.[t] ?? null)}`);
  }
  const policies = Array.isArray(b.w_policies) ? b.w_policies : [];
  const wantPolicies = PORTFOLIO_POLICIES.map(([table, name, cmd, role]) => ({ table, name, cmd, permissive: true, roles: [role] }));
  if (!isDeepStrictEqual(policies, wantPolicies)) problems.push(`the policies are not the ${wantPolicies.length} designed ones: ${JSON.stringify(policies.map((p) => [p.table, p.name, p.cmd, p.roles]))}`.slice(0, 700));
  if (!isDeepStrictEqual(b.w_grants, PORTFOLIO_GRANTS)) {
    const keys = [...new Set([...Object.keys(b.w_grants ?? {}), ...Object.keys(PORTFOLIO_GRANTS)])].filter((k) => !isDeepStrictEqual(b.w_grants?.[k], PORTFOLIO_GRANTS[k]));
    problems.push(`the grants are not as designed: ${keys.map((k) => `${k} ${JSON.stringify(b.w_grants?.[k] ?? null)}`).join('; ')}`.slice(0, 700));
  }
  if (b.w_public_grants?.count !== 0) problems.push('something on a table of the website side is granted to everyone (PUBLIC)');
  const wantFunction = { owner: 'postgres', security_definer: false, search_path_empty: true, api_roles_may_call: false };
  if (!isDeepStrictEqual(Object.keys(b.w_functions ?? {}).sort(), [...PORTFOLIO_FUNCTIONS])) problems.push(`functions of the website side: ${Object.keys(b.w_functions ?? {}).sort().join(', ') || 'none'}`);
  for (const f of PORTFOLIO_FUNCTIONS) if (!isDeepStrictEqual(b.w_functions?.[f], wantFunction)) problems.push(`${f} is not as designed: ${JSON.stringify(b.w_functions?.[f] ?? null)}`);
  if (b.w_public_functions?.count !== 0) problems.push('a project function exists in the public schema');
  if (!isDeepStrictEqual(b.w_triggers, [...PORTFOLIO_TRIGGERS])) problems.push(`triggers: ${JSON.stringify(b.w_triggers ?? null)}`);
  if (!isDeepStrictEqual(b.w_realtime, [])) problems.push('a table of the website side is sent to Realtime subscribers');
  return problems;
}

// Lines of `before` that are not in `after` and the other way round, as
// counts (each line as often as it occurs).
export function lineDiff(before, after) {
  const count = (text) => { const m = new Map(); for (const l of String(text).split('\n')) m.set(l, (m.get(l) ?? 0) + 1); return m; };
  const a = count(before);
  const b = count(after);
  let removed = 0;
  let added = 0;
  for (const [l, n] of a) removed += Math.max(0, n - (b.get(l) ?? 0));
  for (const [l, n] of b) added += Math.max(0, n - (a.get(l) ?? 0));
  return { removed, added };
}

// Before the W3 change is even tried as a dry run: s is the result of
// sql/w3_snapshot.sql. W2 must be there exactly (the two functions W3
// replaces still have their W2 text), nothing of W3 yet, and no stored
// version may use one of the later fields.
const W3_ACCEPT_KEYS = Object.freeze(['w3_accepts_published_about', 'w3_accepts_published_photos', 'w3_accepts_core_values', 'w3_accepts_home_video']);
const W3_REFUSE_KEYS = Object.freeze(['w3_accepts_bad_core_value', 'w3_accepts_unknown_field']);
export function w3Readiness(s) {
  const problems = [];
  if (!isRecord(s) || !isRecord(s.w3_fields_rule) || !isRecord(s.w3_two_functions)) return ['the W3 snapshot could not be read'];
  if (s.w3_fields_rule.count !== 1 || s.w3_fields_rule.validated !== true) problems.push('the rule about field names is not there or not validated');
  const there = W3_FIELD_NAMES.filter((n) => s.w3_fields_rule[n] !== false);
  if (there.length) problems.push(`the rule about field names already lists: ${there.join(', ')} (W3 is applied, or the rule could not be read)`);
  if (!isDeepStrictEqual(Object.keys(s.w3_two_functions).sort(), Object.keys(W3_FUNCTION_MD5).sort())) problems.push(`the two functions W3 replaces were not found: ${Object.keys(s.w3_two_functions).join(', ') || 'none'}`);
  for (const [sig, md5] of Object.entries(W3_FUNCTION_MD5)) {
    if (s.w3_two_functions[sig] && s.w3_two_functions[sig].md5 !== md5.w2) problems.push(`${sig} does not have its W2 text`);
  }
  if (s.w3_uses?.versions !== 0) problems.push(`stored versions that use a later field: ${JSON.stringify(s.w3_uses ?? null)}`);
  for (const k of ['w3_accepts_published_about', 'w3_accepts_published_photos']) if (s[k]?.ok !== true) problems.push(`${k}: the rules do not accept what the website shows today`);
  for (const k of ['w3_accepts_core_values', 'w3_accepts_home_video', ...W3_REFUSE_KEYS]) if (k in s) problems.push(`${k}: accepted before W3`);
  if (!isRecord(s.w3_rows) || !isRecord(s.w3_published) || Object.keys(s.w3_published).length !== W2_ALL_KEYS.length) problems.push('the stored website rows could not be read, or not every document is published');
  return problems;
}

// What the read-only snapshots around the W3 change must show. pre, post:
// { w1, w2, w3, projects, portfolio } taken right before and right after
// it. A second look from outside: the rule about field names lists the new
// names, exactly two functions have new text (the generated W3 text) with
// owner, grants and settings as before, and everything else is as it was:
// every other function, every table, every stored website row, roles and
// memberships, Projects and its website side.
export function judgeW3(pre, post) {
  const problems = [...w3Readiness(pre?.w3).map((p) => `before the change: ${p}`)];
  const a = pre?.w3;
  const b = post?.w3;
  if (!isRecord(a) || !isRecord(b)) return [...problems, 'the W3 snapshot after the change could not be read'];
  const unchanged = (before, after, keys) => {
    for (const k of keys) if (after?.[k] === undefined || !isDeepStrictEqual(before?.[k], after[k])) problems.push(`${k} differs from the state before W3 (or could not be read)`);
  };
  unchanged(a, b, ['w3_other_functions', 'w3_tables', 'w3_memberships', 'w3_schema_rights', 'w3_rows', 'w3_published', 'w3_uses', 'w3_accepts_published_about', 'w3_accepts_published_photos']);
  unchanged(pre?.w1, post?.w1, ['V1', 'V2', 'V5', 'w1_execute', 'migration_a_execute', 'private_schema_access', 'w1_tables_rls']);
  unchanged(pre?.w2, post?.w2, ['w2_documents', 'w2_helper', 'w2_schema_create', 'w2_triggers', 'w2_doc_lists']);
  unchanged(pre?.projects, post?.projects, ['p_tables', 'p_rows', 'p_policies', 'p_grants', 'p_public_grants', 'p_functions', 'p_public_functions', 'p_triggers', 'p_published', 'p_staff_table', 'p_auth_uid']);
  unchanged(pre?.portfolio, post?.portfolio, ['w_tables', 'w_rows', 'w_policies', 'w_grants', 'w_public_grants', 'w_functions', 'w_public_functions', 'w_triggers', 'w_realtime', 'w_auth_uid']);
  if (isRecord(post?.w2?.w2_schema_create) && Object.values(post.w2.w2_schema_create).some((x) => x !== false)) problems.push('an owner role may still create objects in schema public');
  // The rule about field names: the same single, validated rule, now with the new names.
  if (b.w3_fields_rule?.count !== 1 || b.w3_fields_rule?.validated !== true) problems.push('the rule about field names is not there or not validated afterwards');
  const missing = W3_FIELD_NAMES.filter((n) => b.w3_fields_rule?.[n] !== true);
  if (missing.length) problems.push(`the rule about field names does not list: ${missing.join(', ')}`);
  // The two functions: the generated W3 text; owner, grants, settings as before.
  if (!isDeepStrictEqual(Object.keys(b.w3_two_functions ?? {}).sort(), Object.keys(W3_FUNCTION_MD5).sort())) problems.push('the two functions W3 replaces were not found afterwards');
  for (const [sig, md5] of Object.entries(W3_FUNCTION_MD5)) {
    const x = a.w3_two_functions?.[sig];
    const y = b.w3_two_functions?.[sig];
    if (!isRecord(x) || !isRecord(y)) continue;
    if (y.md5 !== md5.w3) problems.push(`${sig} does not have the generated W3 text`);
    if (x.owner !== y.owner || x.acl !== y.acl || x.security_definer !== y.security_definer || x.config !== y.config) problems.push(`owner, grants or settings changed: ${sig}`);
  }
  // Seen through the W2 snapshot too: no function added or removed, and
  // only those two have new text.
  const f0 = pre?.w2?.w2_functions;
  const f1 = post?.w2?.w2_functions;
  if (!isRecord(f0) || !isRecord(f1)) problems.push('the function list could not be read');
  else {
    if (!isDeepStrictEqual(Object.keys(f0).sort(), Object.keys(f1).sort())) problems.push('a website function was added or removed');
    for (const sig of Object.keys(f0)) {
      if (!f1[sig]) continue;
      if (f0[sig].owner !== f1[sig].owner || f0[sig].acl !== f1[sig].acl) problems.push(`owner or grants changed: ${sig}`);
      const replaced = sig in W3_FUNCTION_MD5;
      if (replaced && f0[sig].md5 === f1[sig].md5) problems.push(`function text not replaced: ${sig}`);
      if (!replaced && f0[sig].md5 !== f1[sig].md5) problems.push(`function text changed unexpectedly: ${sig}`);
    }
  }
  // The rules: the later fields are accepted now, faulty content is not.
  for (const k of W3_ACCEPT_KEYS) if (b[k]?.ok !== true) problems.push(`${k}: not accepted after W3`);
  for (const k of W3_REFUSE_KEYS) if (k in b) problems.push(`${k}: faulty content was accepted after W3`);
  return problems;
}

// What the functional checks of the website side (sql/verify_portfolio.sql)
// must show. v: the result of that run; rowsAfter: w_rows of a snapshot
// taken after it (nothing may be kept).
export const PORTFOLIO_VERIFY_ERRORS = Object.freeze({
  shape: 'The website details of the project are invalid.',
  notTheDraft: 'Only the saved draft of a project can be published.',
  photoOnWebsite: 'This photo is shown on the website.',
  deniedDrafts: 'permission denied for table project_website',
  deniedPublished: 'permission denied for table project_published',
  deniedProjects: 'permission denied for table projects',
  rlsPublished: 'new row violates row-level security policy for table "project_published"',
});
export function judgePortfolioVerify(v, rowsAfter) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  const people = val.vw_people;
  if (!isRecord(people) || people.admin !== true || typeof people.staff !== 'boolean') return [...problems, `no active administrator to check with: ${JSON.stringify(people ?? null)}`];
  const staff = people.staff;
  is('vw_admin_photos', { rows: 3, adder_is_caller: true });
  is('vw_admin_draft', { rows: 2, creator_is_caller: true });
  is('vw_admin_publish', { rows: 1, publisher_is_caller: true });
  is('vw_draft_edit', { rows: 1, editor_is_caller: true });
  is('vw_published_unchanged', { rows: 1, old_title: true, draft_differs: true });
  is('vw_other_photo_removed', { rows: 1 });
  if (staff) {
    is('vw_staff_read', { drafts: 2, published: 1 });
    is('vw_staff_save', { rows: 0 });
    is('vw_staff_unpublish', { rows: 0 });
  } else {
    for (const k of ['vw_staff_read', 'vw_staff_save', 'vw_staff_unpublish']) if (k in val) problems.push(`${k} present although no staff member was found`);
  }
  is('vw_stranger_read', { drafts: 0, published: 0 });
  is('vw_service_read', { rows: 1, seven_fields: true, dated: true });
  is('vw_admin_unpublish', { rows: 1, draft_kept: true, project_kept: true, photo_kept: true });
  is('vw_photo_removed_after', { rows: 1 });
  is('vw_rows_inside', { drafts: 2, published: 0 });
  for (const k of ['vw_anon_read', 'vw_anon_drafts', 'vw_service_ids', 'vw_service_drafts', 'vw_service_projects']) if (k in val) problems.push(`${k}: the role was allowed to read what it must not`);
  // Exactly the expected refusals, nothing else.
  const E = PORTFOLIO_VERIFY_ERRORS;
  const want = [E.shape, E.notTheDraft, E.photoOnWebsite, E.deniedDrafts, ...(staff ? [E.rlsPublished] : []),
    E.deniedPublished, E.deniedDrafts, E.deniedPublished, E.deniedDrafts, E.deniedProjects, E.deniedPublished];
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of PORTFOLIO_TABLES) if (rowsAfter?.[t] !== 0) problems.push(`${t} is not empty after the checks: ${JSON.stringify(rowsAfter?.[t] ?? null)}`);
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
    // The saved schema export of an earlier exportE(label), as text.
    savedSchema(label) {
      try { return fs.readFileSync(path.join(out, `${label}_schema.sql`), 'utf8'); } catch { return null; }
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
  say('Shared database stage: reviewed, pinned changes only, each after read-only checks and a dry run.\n');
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
  { id: 'P8', title: 'W2 (website page text) dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P9', title: 'W2 (COMMIT), then the checks: inquiries, staff, website (rolled back)' },
  { id: 'P10', title: 'Projects: readiness check and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P11', title: 'Projects (COMMIT), then the checks: inquiries, staff, website, projects (rolled back)' },
  { id: 'P12', title: 'Project website side: readiness check and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P13', title: 'Project website side (COMMIT), then the checks: inquiries, staff, website, project website side (rolled back)' },
  { id: 'P14', title: 'W3 (later website fields): readiness check and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P15', title: 'W3 (COMMIT), then the checks: inquiries, staff, website (rolled back)' },
]);

// The record of a stopped phase: its data, then ok: false and the problems
// (in this order, so the phase's own "ok: true" cannot overwrite them; until
// 2026-12-16 a stopped phase's file said ok: true next to its problems).
export const stoppedRecord = (problems, data) => ({ ...data, ok: false, problems });

class Stop extends Error {}

async function main() {
  const argv = process.argv.slice(2);
  const rehearsal = argv.includes('--rehearsal');
  const autoGo = argv.includes('--auto-go');
  const from = (argv.find((a) => a.startsWith('--from=')) ?? '--from=P1').slice(7);
  if (autoGo && !rehearsal) throw new Error('--auto-go is only allowed with --rehearsal');
  if (!PHASES.some((p) => p.id === from) || from === 'P0') throw new Error(`--from must be one of P1..${PHASES.at(-1).id} (P0 always runs first)`);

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
  const exportLabels = {};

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
    if (problems.length) { phaseResult(id, stoppedRecord(problems, data)); throw new Stop(`${id} stopped: ${problems.join('; ')}`); }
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
    const local0 = { expectedSchema: LOCAL_EXPECTED.before, matches: exports.E0.schema === LOCAL_EXPECTED.before,
      equalsLocalState: Object.entries(LOCAL_EXPECTED).find(([, hash]) => hash === exports.E0.schema)?.[0] ?? null };
    say(`  schema export ${local0.equalsLocalState ? `EQUALS the locally tested state "${local0.equalsLocalState}"` : 'equals none of the locally tested states'}`);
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
      } else if (ph.id === 'P8') {
        // The export to compare with: the one after W1 from this run, or,
        // when the run starts here, the one P0 has just taken.
        const base = exports.E3 ?? (from === 'P8' ? exports.E0 : null);
        data.steps.dry = change('P8', 'w2', 'dry');
        stopIf('P8', data.steps.dry.problems, data);
        data.state = state('P8_state').values;
        data.export = exports.E3b = run.exportE('E3_after_w2_dry_run');
        if (base) stopIf('P8', sameAs(exports.E3b, base) ? [] : ['the export after the W2 dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P9') {
        const snapshot = (label) => ({ w1: run.readOnly(`P9_${label}_w1`, sql('after_w1.sql')).values, w2: run.readOnly(`P9_${label}_w2`, sql('after_w2.sql')).values });
        data.before = snapshot('before');
        data.steps.apply = change('P9', 'w2', 'apply');
        data.after = snapshot('after');
        if (data.steps.apply.problems.length === 0) {
          data.w2Problems = judgeW2(data.before, data.after);
          say(`  W2 seen from outside: ${data.w2Problems.length ? `PROBLEM: ${data.w2Problems.join('; ')}` : 'as expected'}`);
          verify('P9', 4, data);
        } else data.state = state('P9_state').values;
        data.export = exports.E4 = run.exportE('E4_after_w2');
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterW2, matches: exports.E4.schema === LOCAL_EXPECTED.afterW2 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (Migration A + fix + W1 + W2)`);
        stopIf('P9', [...data.steps.apply.problems, ...(data.w2Problems ?? []), ...(data.verifyProblems ?? [])], data);
        exportLabels.beforeProjects = 'E4_after_w2';
      } else if (ph.id === 'P10') {
        // The export to compare with: the one after W2 from this run, or,
        // when the run starts here, the one P0 has just taken.
        const base = exports.E4 ?? (from === 'P10' ? exports.E0 : null);
        const ready = run.readOnly('P10_projects_snapshot', sql('projects_snapshot.sql'));
        data.projects = ready.values;
        data.readinessProblems = projectsReadiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (nothing of Projects there yet)'}`);
        stopIf('P10', data.readinessProblems, data);
        data.steps.dry = change('P10', 'projects', 'dry');
        stopIf('P10', data.steps.dry.problems, data);
        data.state = state('P10_state').values;
        data.export = exports.E4b = run.exportE('E4_after_projects_dry_run');
        if (base) stopIf('P10', sameAs(exports.E4b, base) ? [] : ['the export after the Projects dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P11') {
        const snapshot = (label) => ({ w1: run.readOnly(`P11_${label}_w1`, sql('after_w1.sql')).values, w2: run.readOnly(`P11_${label}_w2`, sql('after_w2.sql')).values,
          projects: run.readOnly(`P11_${label}_projects`, sql('projects_snapshot.sql')).values });
        data.before = snapshot('before');
        data.steps.apply = change('P11', 'projects', 'apply');
        data.after = snapshot('after');
        if (data.steps.apply.problems.length === 0) {
          data.projectsProblems = judgeProjects(data.before, data.after);
          say(`  Projects seen from outside: ${data.projectsProblems.length ? `PROBLEM: ${data.projectsProblems.join('; ')}` : 'as expected'}`);
          // The existing checks (inquiries, staff, website), unchanged.
          verify('P11', 4, data);
          say('  Projects checks: running…');
          const v = run.readOnly('P11_verify_projects', sql('verify_projects.sql'));
          data.verifyProjects = v.values;
          data.verifyProjectsErrors = v.errors;
          data.afterChecks = run.readOnly('P11_after_checks_projects', sql('projects_snapshot.sql')).values;
          data.projectsVerifyProblems = judgeProjectsVerify(v, data.afterChecks?.p_rows);
          say(`  Projects checks: ${data.projectsVerifyProblems.length ? `PROBLEM: ${data.projectsVerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P11_state').values;
        data.export = exports.E5 = run.exportE('E5_after_projects');
        // Line by line: the export after is the export before plus new lines.
        const beforeText = run.savedSchema(exportLabels.beforeProjects ?? (from === 'P10' || from === 'P11' ? 'E0' : ''));
        const afterText = run.savedSchema('E5_after_projects');
        data.schemaOnlyGained = beforeText && afterText ? beforeText !== afterText && onlyAdditions(beforeText, afterText) : null;
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaOnlyGained === true ? 'only new lines were added; no existing line changed' : data.schemaOnlyGained === false ? 'PROBLEM: an existing line changed or was removed' : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterProjects, matches: exports.E5.schema === LOCAL_EXPECTED.afterProjects };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + W2 + Projects)`);
        stopIf('P11', [...data.steps.apply.problems, ...(data.projectsProblems ?? []), ...(data.verifyProblems ?? []), ...(data.projectsVerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && data.schemaOnlyGained !== true ? ['the schema export after Projects is not the export before it plus new lines'] : [])], data);
        exportLabels.beforeProjectWebsite = 'E5_after_projects';
      } else if (ph.id === 'P12') {
        // The export to compare with: the one after Projects from this run,
        // or, when the run starts here, the one P0 has just taken.
        const base = exports.E5 ?? (from === 'P12' ? exports.E0 : null);
        const ready = run.readOnly('P12_portfolio_snapshot', sql('portfolio_snapshot.sql'));
        data.portfolio = ready.values;
        data.readinessProblems = portfolioReadiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (Projects is there, nothing of its website side yet)'}`);
        stopIf('P12', data.readinessProblems, data);
        data.steps.dry = change('P12', 'projectWebsite', 'dry');
        stopIf('P12', data.steps.dry.problems, data);
        data.state = state('P12_state').values;
        data.export = exports.E5b = run.exportE('E5_after_project_website_dry_run');
        if (base) stopIf('P12', sameAs(exports.E5b, base) ? [] : ['the export after the dry run of the project website side differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P13') {
        const snapshot = (label) => ({ w1: run.readOnly(`P13_${label}_w1`, sql('after_w1.sql')).values, w2: run.readOnly(`P13_${label}_w2`, sql('after_w2.sql')).values,
          projects: run.readOnly(`P13_${label}_projects`, sql('projects_snapshot.sql')).values, portfolio: run.readOnly(`P13_${label}_portfolio`, sql('portfolio_snapshot.sql')).values });
        data.before = snapshot('before');
        data.steps.apply = change('P13', 'projectWebsite', 'apply');
        data.after = snapshot('after');
        if (data.steps.apply.problems.length === 0) {
          data.portfolioProblems = judgePortfolio(data.before, data.after);
          say(`  project website side seen from outside: ${data.portfolioProblems.length ? `PROBLEM: ${data.portfolioProblems.join('; ')}` : 'as expected'}`);
          // The existing checks (inquiries, staff, website), unchanged.
          verify('P13', 4, data);
          say('  checks of the project website side: running…');
          const v = run.readOnly('P13_verify_portfolio', sql('verify_portfolio.sql'));
          data.verifyPortfolio = v.values;
          data.verifyPortfolioErrors = v.errors;
          data.afterChecks = run.readOnly('P13_after_checks_portfolio', sql('portfolio_snapshot.sql')).values;
          data.portfolioVerifyProblems = judgePortfolioVerify(v, data.afterChecks?.w_rows);
          // Evidence: the internal project tables hold as many rows as before the checks.
          data.projectRowsKept = isDeepStrictEqual(data.after?.portfolio?.w_project_rows, data.afterChecks?.w_project_rows);
          say(`  checks of the project website side: ${data.portfolioVerifyProblems.length ? `PROBLEM: ${data.portfolioVerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P13_state').values;
        data.export = exports.E6 = run.exportE('E6_after_project_website');
        // Line by line: the export after is the export before plus new lines.
        const beforeText = run.savedSchema(exportLabels.beforeProjectWebsite ?? (from === 'P12' || from === 'P13' ? 'E0' : ''));
        const afterText = run.savedSchema('E6_after_project_website');
        data.schemaOnlyGained = beforeText && afterText ? beforeText !== afterText && onlyAdditions(beforeText, afterText) : null;
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaOnlyGained === true ? 'only new lines were added; no existing line changed' : data.schemaOnlyGained === false ? 'PROBLEM: an existing line changed or was removed' : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterProjectWebsite, matches: exports.E6.schema === LOCAL_EXPECTED.afterProjectWebsite };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + Projects + project website side)`);
        stopIf('P13', [...data.steps.apply.problems, ...(data.portfolioProblems ?? []), ...(data.verifyProblems ?? []), ...(data.portfolioVerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && data.schemaOnlyGained !== true ? ['the schema export after the project website side is not the export before it plus new lines'] : [])], data);
        exportLabels.beforeW3 = 'E6_after_project_website';
      } else if (ph.id === 'P14') {
        // The export to compare with: the one after the project website
        // side from this run, or, when the run starts here, the one P0 has
        // just taken.
        const base = exports.E6 ?? (from === 'P14' ? exports.E0 : null);
        const ready = run.readOnly('P14_w3_snapshot', sql('w3_snapshot.sql'));
        data.w3 = ready.values;
        data.readinessProblems = w3Readiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (W2 is there exactly, nothing of W3 yet, no stored version uses a later field)'}`);
        stopIf('P14', data.readinessProblems, data);
        data.steps.dry = change('P14', 'w3', 'dry');
        stopIf('P14', data.steps.dry.problems, data);
        data.state = state('P14_state').values;
        data.w3After = run.readOnly('P14_w3_snapshot_after', sql('w3_snapshot.sql')).values;
        data.export = exports.E6b = run.exportE('E6_after_w3_dry_run');
        stopIf('P14', isDeepStrictEqual(data.w3After, data.w3) ? [] : ['the W3 snapshot after the dry run differs from the one before it'], data);
        if (base) stopIf('P14', sameAs(exports.E6b, base) ? [] : ['the export after the W3 dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P15') {
        const snapshot = (label) => ({ w1: run.readOnly(`P15_${label}_w1`, sql('after_w1.sql')).values, w2: run.readOnly(`P15_${label}_w2`, sql('after_w2.sql')).values,
          w3: run.readOnly(`P15_${label}_w3`, sql('w3_snapshot.sql')).values,
          projects: run.readOnly(`P15_${label}_projects`, sql('projects_snapshot.sql')).values, portfolio: run.readOnly(`P15_${label}_portfolio`, sql('portfolio_snapshot.sql')).values });
        data.before = snapshot('before');
        data.steps.apply = change('P15', 'w3', 'apply');
        data.after = snapshot('after');
        if (data.steps.apply.problems.length === 0) {
          data.w3Problems = judgeW3(data.before, data.after);
          say(`  W3 seen from outside: ${data.w3Problems.length ? `PROBLEM: ${data.w3Problems.join('; ')}` : 'as expected'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P15', 5, data);
          data.afterChecks = run.readOnly('P15_after_checks_w3', sql('w3_snapshot.sql')).values;
          data.rowsKept = isDeepStrictEqual(data.after?.w3?.w3_rows, data.afterChecks?.w3_rows);
        } else data.state = state('P15_state').values;
        data.export = exports.E7 = run.exportE('E7_after_w3');
        // Line by line: W3 replaces lines of the export (one rule, two
        // functions); how many it removes and adds is known from the rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeW3 ?? (from === 'P14' || from === 'P15' ? 'E0' : ''));
        const afterText = run.savedSchema('E7_after_w3');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...W3_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${W3_SCHEMA_DIFF.removed} and ${W3_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterW3, matches: exports.E7.schema === LOCAL_EXPECTED.afterW3 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + project website side + W3)`);
        stopIf('P15', [...data.steps.apply.problems, ...(data.w3Problems ?? []), ...(data.verifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after W3 does not differ from the export before it in the expected number of lines'] : [])], data);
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
