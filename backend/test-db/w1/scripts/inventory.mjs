// W1 Rule T1 inventory check (W-T1-e, W-T1-f, W-T1-g; R8.1 §2). NOT YET RUN.
// Read-only. Usage (local database only):
//   node backend/test-db/w1/scripts/inventory.mjs [out.json]
// The output feeds probes.mjs (every resolved function needs a class-F probe).
//
// Checks, all fail closed:
//   W-T1-e  every R8.1 §2.2 entry is found by exact signature (operators via
//           pg_operator.oprcode for the exact operand types); the catalog
//           function must match the design's name, otherwise FAIL for review;
//           volatility: H6 's', gen_random_uuid 'v', every other entry i or s.
//   W-T1-f  in the regions "before registration" (P0..P2 of the six
//           functions, all of H6, G0 up to its T1 test): function names only
//           from the allowlist; no never-allowed function; no row-locking,
//           data-changing or temporary-table statement (R8.1 §2.1 rule 3);
//           every operator token is one listed in the inventory.
//   W-T1-g  no DECLARE initialisers in the six functions.
//   rule 4  no column defaults on website_requests.
// Limits: a text check cannot prove how PostgreSQL plans an expression; the
// class-E probes in probes.mjs and manual review (design: "manual review
// remains the final authority") cover that. Passing this script alone does
// not prove complete Rule T1 coverage.
import fs from 'node:fs';
import { admin } from '../helpers.js';
import {
  ALLOWED_NAMES_AS_WRITTEN, API_FUNCTIONS, FUNCTIONS, G0, G0_T1_END, H6, NEVER_ALLOWED_FUNCTIONS,
  NEVER_ALLOWED_STATEMENTS, OPERATORS, REGISTRY_INSERT,
} from './inventorySpec.mjs';

const KEYWORDS = new Set(['if', 'in', 'and', 'or', 'not', 'values', 'select', 'from', 'where', 'array', 'exists',
  'case', 'when', 'then', 'else', 'end', 'raise', 'exception', 'using', 'into', 'return', 'begin', 'declare',
  'loop', 'foreach', 'for', 'is', 'null', 'distinct', 'order', 'by', 'as', 'on', 'any', 'all', 'set', 'elsif',
  'between', 'perform', 'coalesce', 'nullif', 'row', 'cast', 'with', 'insert', 'update', 'delete', 'returning',
  'constraints', 'deferred', 'immediate', 'join', 'lateral', 'group', 'limit']);
const ALLOWED_TOKENS = new Set(OPERATORS.map((o) => o.token));

// Removes comments, then string literals (kept as '' so expressions stay intact).
function stripCommentsAndStrings(src) {
  return src.replace(/--[^\n]*/g, '').replace(/'(?:[^']|'')*'/g, "''");
}

function namesIn(text) {
  const names = new Set();
  for (const m of text.matchAll(/([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?)\s*\(/g)) {
    const name = m[1].toLowerCase();
    const bare = name.includes('.') ? name.split('.')[1] : name;
    if (!KEYWORDS.has(bare)) names.add(name);
  }
  return [...names].sort();
}

// Operator-symbol tokens, ignoring PL/pgSQL assignment (:=) and casts (::).
function operatorTokens(text) {
  const cleaned = text.replace(/:=/g, ' ').replace(/::/g, ' ');
  return [...new Set([...cleaned.matchAll(/[<>=!~#|@&+*/%^-]+/g)].map((m) => m[0]))].sort();
}

const report = { generatedAt: new Date().toISOString(), regions: {}, functions: [], operators: [], problems: [] };
const fail = (message) => report.problems.push(message);

const db = await admin();
try {
  report.serverVersion = (await db.query("SELECT current_setting('server_version') AS v")).rows[0].v;

  // ---- W-T1-f / W-T1-g / rule 3 on the source text ----
  const regions = [];
  for (const sig of API_FUNCTIONS) {
    const src = (await db.query('SELECT prosrc FROM pg_proc WHERE oid = $1::regprocedure', [sig])).rows[0].prosrc;
    const at = src.indexOf(REGISTRY_INSERT);
    if (at < 0) { fail(`${sig}: registry INSERT not found`); continue; }
    regions.push({ name: `${sig} (before registration)`, text: src.slice(0, at) });
    const declare = /DECLARE([\s\S]*?)\bBEGIN\b/i.exec(src)?.[1] ?? '';
    if (/:=|\bDEFAULT\b/i.test(stripCommentsAndStrings(declare))) fail(`${sig}: DECLARE initialiser (W-T1-g)`);
  }
  regions.push({ name: `${H6} (whole)`, text: (await db.query('SELECT prosrc FROM pg_proc WHERE oid = $1::regprocedure', [H6])).rows[0].prosrc });
  const g0 = (await db.query('SELECT prosrc FROM pg_proc WHERE oid = $1::regprocedure', [G0])).rows[0].prosrc;
  const g0End = g0.indexOf(G0_T1_END);
  if (g0End < 0) fail('G0: T1 test not found');
  else regions.push({ name: `${G0} (up to the T1 test)`, text: g0.slice(0, g0End + G0_T1_END.length) });

  for (const region of regions) {
    const code = stripCommentsAndStrings(region.text);
    const names = namesIn(code);
    const tokens = operatorTokens(code);
    report.regions[region.name] = { names, operatorTokens: tokens };
    for (const name of names) {
      const bare = name.includes('.') ? name.split('.')[1] : name;
      const banned = NEVER_ALLOWED_FUNCTIONS.find((f) => f.name === bare);
      if (banned) fail(`${region.name}: never-allowed function ${name} (${banned.source})`);
      else if (!ALLOWED_NAMES_AS_WRITTEN.includes(name)) fail(`${region.name}: ${name} is not in the inventory allowlist`);
    }
    for (const statement of NEVER_ALLOWED_STATEMENTS) {
      if (statement.pattern.test(code)) fail(`${region.name}: ${statement.label} (${statement.source})`);
    }
    for (const token of tokens) {
      if (!ALLOWED_TOKENS.has(token)) fail(`${region.name}: operator ${token} is not in the inventory`);
    }
  }

  // ---- Rule 4: no column defaults on the registry ----
  const defaults = await db.query(
    "SELECT count(*)::int AS n FROM pg_attrdef WHERE adrelid = 'braunwork_private.website_requests'::regclass");
  if (defaults.rows[0].n !== 0) fail('website_requests has column defaults (R8.1 §2.1 rule 4)');

  // ---- W-T1-e: exact signatures and volatility ----
  const volatilityOk = (name, vol) => (name === 'website_validate_content' ? vol === 's'
    : name === 'gen_random_uuid' ? vol === 'v' : vol === 'i' || vol === 's');

  for (const entry of FUNCTIONS) {
    let found = null;
    for (const candidate of entry.candidates) {
      const r = await db.query(`
        SELECT p.oid::regprocedure::text AS signature, p.proname, p.provolatile, p.prosrc
          FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [candidate]);
      if (r.rows.length) { found = r.rows[0]; break; }
    }
    if (!found) { fail(`W-T1-e: ${entry.name} not found by any candidate signature (${entry.candidates.join(' | ')})`); continue; }
    if (entry.prosrc && found.prosrc !== entry.prosrc) fail(`W-T1-e: ${found.signature} source ${found.prosrc}, design expects ${entry.prosrc}`);
    if (!volatilityOk(entry.name, found.provolatile)) fail(`W-T1-e: ${found.signature} volatility ${found.provolatile}`);
    report.functions.push({ name: entry.name, signature: found.signature, proname: found.proname,
      volatility: found.provolatile, expected: entry.expected, where: entry.where, internal: Boolean(entry.internal) });
  }

  for (const op of OPERATORS) {
    const r = await db.query(`
      SELECT o.oprcode::regprocedure::text AS signature, p.proname, p.provolatile
        FROM pg_operator o JOIN pg_proc p ON p.oid = o.oprcode
       WHERE o.oprname = $1 AND o.oprleft = $2::regtype AND o.oprright = $3::regtype`, [op.token, op.left, op.right]);
    if (r.rows.length !== 1) { fail(`W-T1-e: operator ${op.token} (${op.left}, ${op.right}) not found exactly once`); continue; }
    const found = r.rows[0];
    if (found.proname !== op.design) fail(`W-T1-e: operator ${op.token} (${op.left}, ${op.right}) resolves to ${found.proname}; design says ${op.design} (review)`);
    if (!volatilityOk(found.proname, found.provolatile)) fail(`W-T1-e: ${found.signature} volatility ${found.provolatile}`);
    report.operators.push({ token: op.token, left: op.left, right: op.right, signature: found.signature,
      proname: found.proname, volatility: found.provolatile, design: op.design, where: op.where, note: op.note ?? null });
  }
} finally {
  await db.end();
}

// Every resolved function, for probes.mjs (class F).
report.resolvedFunctions = [...new Set([
  ...report.functions.map((f) => f.proname), ...report.operators.map((o) => o.proname)])].sort();

const out = process.argv[2];
if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ resolvedFunctions: report.resolvedFunctions, problems: report.problems }, null, 2));
console.log(report.problems.length === 0
  ? 'INVENTORY: PASS for the listed checks. Run probes.mjs next; manual review remains the final authority.'
  : 'INVENTORY: FAIL');
process.exitCode = report.problems.length === 0 ? 0 : 1;
