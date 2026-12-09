// W1 transaction-ID probes (Rule T1). NOT YET RUN.
// Classes per R8.2 §2.2, controls per R8.3 §1.2, rules I-1..I-6 per R8.3.
// Everything is rolled back, except a session-local TEMP table for control
// C+2 (created in its own committed statement; dropped when the session ends).
// Usage (local database only):
//   node backend/test-db/w1/scripts/inventory.mjs inventory.json
//   node backend/test-db/w1/scripts/probes.mjs inventory.json [out.json]
//
// Classes:
//   F  every function the inventory resolved (R8.1 §2.2 "Resolves to"),
//      called directly by name. A resolved function without a probe here
//      fails the run. Exceptions, stated not hidden: H6 is covered by class
//      S; array_agg_transfn / array_agg_finalfn take an `internal` argument
//      and cannot be called from SQL, so they run only inside array_agg.
//   E  each pre-registration expression as written in the SQL (operators,
//      NOT IN, IS DISTINCT FROM, <@, casts, ARRAY[...], ARRAY(SELECT ...),
//      CASE, regex, ||), once with parameters (as PL/pgSQL runs them) and
//      once with literals (the constant-folded case), each in its own
//      transaction.
//   S  H6 with valid Contact content, valid Footer content, and invalid
//      content (caught inside a block); plus P1 (SET CONSTRAINTS).
//   C  R8.3 controls: C+1 pg_current_xact_id(), C+2 one INSERT into a
//      throwaway table (positive, must assign an ID equal to
//      pg_current_xact_id()); an empty probe and an empty block with an
//      exception handler (negative, must assign none).
// Rules: I-1 one probe per new transaction; I-2 the first statement proves no
// ID yet, else the probe is INVALID; I-3 baseline -> probe -> check ->
// ROLLBACK; I-4 the next baseline re-proves the connection is fresh; I-5 one
// at a time on the admin session; I-6 each result records class, exact text
// and outcome. If any control fails, the whole run is invalid.
import fs from 'node:fs';
import { admin } from '../helpers.js';

const U1 = '00000000-0000-4000-8000-000000000001';
const U2 = '00000000-0000-4000-8000-000000000002';
const contact = JSON.stringify({
  email: 'braunwork.hcorp@gmail.com', phone_e164: '+639054528100',
  instagram_handle: 'braunwork.h', location: 'Dasmariñas City, Cavite, Philippines',
});
const footer = JSON.stringify({
  company_name: 'Braunwork Builders Corporation',
  service_labels: ['Modular Kitchen', 'Closet', 'Vanity', 'Entertainment Cabinet', 'Countertops',
    'Official / Store Installations'],
});

// Class F: catalog function name -> direct call.
const F = {
  texteq: "SELECT texteq('a', 'b')",
  bttextcmp: "SELECT bttextcmp('a', 'b')",
  int4ne: 'SELECT int4ne(1, 2)',
  int4ge: 'SELECT int4ge(1, 2)',
  int4le: 'SELECT int4le(1, 2)',
  int4gt: 'SELECT int4gt(1, 2)',
  textne: "SELECT textne('a', 'b')",
  textregexeq: "SELECT textregexeq('abc', '^a')",
  textregexne: "SELECT textregexne('abc', '^a')",
  arraycontained: "SELECT arraycontained(ARRAY['a']::text[], ARRAY['a', 'b']::text[])",
  array_eq: "SELECT array_eq(ARRAY['a']::text[], ARRAY['a']::text[])",
  byteacat: String.raw`SELECT byteacat('\x01'::bytea, '\x02'::bytea)`,
  uuid_eq: `SELECT uuid_eq('${U1}'::uuid, '${U2}'::uuid)`,
  array_position: "SELECT array_position(ARRAY['a', NULL]::text[], NULL::text)",
  unnest: "SELECT x FROM unnest(ARRAY['b', 'a']::text[]) AS x",
  cardinality: "SELECT cardinality(ARRAY['a', 'b']::text[])",
  gen_random_uuid: 'SELECT gen_random_uuid()',
  uuid_send: `SELECT uuid_send('${U1}'::uuid)`,
  encode: String.raw`SELECT encode('\x0102'::bytea, 'base64')`,
  translate: "SELECT translate('a+b/c=', '+/=', '-_')",
  convert_to: "SELECT convert_to('probe', 'UTF8')",
  sha256: String.raw`SELECT sha256('\x01'::bytea)`,
  jsonb_typeof: `SELECT jsonb_typeof('{}'::jsonb)`,
  jsonb_out: `SELECT jsonb_out('{"a":1}'::jsonb)`,
  octet_length: "SELECT octet_length('abc'::text)",
  char_length: "SELECT char_length('abc'::text)",
  btrim: "SELECT btrim(' a ')",
  jsonb_object_keys: `SELECT k FROM jsonb_object_keys('{"a":1,"b":2}'::jsonb) AS k`,
  array_agg: "SELECT array_agg(x ORDER BY x) FROM unnest(ARRAY['b', 'a']::text[]) AS x",
  jsonb_array_length: `SELECT jsonb_array_length('["a","b"]'::jsonb)`,
  jsonb_array_elements: `SELECT e FROM jsonb_array_elements('["a","b"]'::jsonb) AS e`,
  jsonb_object_field: `SELECT jsonb_object_field('{"a":1}'::jsonb, 'a')`,
  jsonb_object_field_text: `SELECT jsonb_object_field_text('{"a":1}'::jsonb, 'a')`,
  jsonb_extract_path_text: `SELECT jsonb_extract_path_text('{"a":"b"}'::jsonb, 'a')`,
  array_in: "SELECT array_in('{a,b}'::cstring, 'text'::regtype, -1)",
  current_setting: "SELECT current_setting('session_replication_role')",
  pg_current_xact_id_if_assigned: 'SELECT pg_current_xact_id_if_assigned()',
};
const NOT_DIRECTLY_CALLABLE = {
  website_validate_content: 'covered by class S (H6 with valid Contact, valid Footer and invalid content)',
  array_agg_transfn: 'takes an internal argument; runs only inside the array_agg probe',
  array_agg_finalfn: 'takes an internal argument; runs only inside the array_agg probe',
};

// Class E: expressions as written before registration ($n = a PL/pgSQL
// parameter or variable). params are sent as text; types come from the casts.
const E = [
  { where: 'save/restore/discard/preview/publish P0', sql: "SELECT $1::uuid IS NULL OR $2::uuid IS NULL OR $3::text IS NULL OR $3::text NOT IN ('contact', 'footer') OR $4::integer IS NULL", params: [U1, U2, 'contact', '0'] },
  { where: 'save P0 confirm list', sql: 'SELECT $1::text[] IS NULL OR array_position($1::text[], NULL) IS NOT NULL', params: ['{email}'] },
  { where: 'save P0 v_fields', sql: "SELECT CASE $1::text WHEN 'contact' THEN ARRAY['email', 'instagram_handle', 'location', 'phone_e164'] ELSE ARRAY['company_name', 'service_labels'] END", params: ['contact'] },
  { where: 'save P0 v_confirm', sql: 'SELECT ARRAY(SELECT DISTINCT f FROM unnest($1::text[]) AS f ORDER BY f)', params: ['{phone_e164,email}'] },
  { where: 'save P0 confirm check', sql: 'SELECT cardinality($1::text[]) <> cardinality($2::text[]) OR NOT ($1::text[] <@ $2::text[])', params: ['{email}', '{email,instagram_handle,location,phone_e164}'] },
  { where: 'preview P0 token', sql: "SELECT translate(encode(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'base64'), '+/=', '-_')", params: [] },
  { where: 'preview/publish P0 hash', sql: "SELECT sha256(convert_to($1::text, 'UTF8'))", params: ['probe-token'] },
  { where: 'publish P0 token format', sql: "SELECT $1::text IS NULL OR $1::text !~ '^[A-Za-z0-9_-]{43}$'", params: ['a'.repeat(43)] },
  { where: 'access P0', sql: 'SELECT $1::uuid IS NULL OR $2::uuid IS NULL OR $3::boolean IS NULL OR $4::uuid IS NULL OR $1::uuid = $2::uuid', params: [U1, U2, 'true', U1] },
  { where: 'H6 shape', sql: "SELECT $1::text IS NULL OR $2::jsonb IS NULL OR jsonb_typeof($2::jsonb) <> 'object' OR octet_length($2::jsonb::text) > 8192", params: ['contact', contact] },
  { where: 'H6 keys', sql: 'SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys($1::jsonb) AS k', params: [contact] },
  { where: 'H6 key match', sql: "SELECT $1::text[] IS DISTINCT FROM ARRAY['email', 'instagram_handle', 'location', 'phone_e164']::text[]", params: ['{email,instagram_handle,location,phone_e164}'] },
  { where: 'H6 field type', sql: "SELECT jsonb_typeof($1::jsonb -> $2::text) <> 'string'", params: [contact, 'email'] },
  { where: 'H6 field value', sql: 'SELECT $1::jsonb ->> $2::text', params: [contact, 'email'] },
  { where: 'H6 clean text', sql: "SELECT $1::text <> btrim($1::text) OR $1::text ~ '[[:cntrl:]<>]'", params: ['Closet'] },
  { where: 'H6 contact rules', sql: String.raw`SELECT char_length($1::jsonb ->> 'email') > 254 OR ($1::jsonb ->> 'email') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' OR ($1::jsonb ->> 'phone_e164') !~ '^\+[1-9][0-9]{7,14}$' OR ($1::jsonb ->> 'instagram_handle') !~ '^[A-Za-z0-9._]{1,30}$' OR char_length($1::jsonb ->> 'location') NOT BETWEEN 1 AND 120`, params: [contact] },
  { where: 'H6 footer shape', sql: "SELECT jsonb_typeof($1::jsonb -> 'company_name') <> 'string' OR jsonb_typeof($1::jsonb -> 'service_labels') <> 'array' OR jsonb_array_length($1::jsonb -> 'service_labels') NOT BETWEEN 1 AND 8", params: [footer] },
  { where: 'H6 footer labels', sql: "SELECT e FROM jsonb_array_elements($1::jsonb -> 'service_labels') AS e", params: [footer] },
  { where: 'H6 label text (#>>)', sql: "SELECT $1::jsonb #>> '{}'", params: ['"Closet"'] },
  { where: "H6 path literal as text[] (R8.1 array_in row)", sql: "SELECT '{}'::text[]", params: [] },
  { where: 'G0 up to the T1 test', sql: "SELECT current_setting('session_replication_role') <> 'origin' OR pg_current_xact_id_if_assigned() IS NOT NULL", params: [] },
];

const S = [
  { name: 'H6 valid Contact', sql: `SELECT braunwork_private.website_validate_content('contact', '${contact.replace(/'/g, "''")}'::jsonb)` },
  { name: 'H6 valid Footer', sql: `SELECT braunwork_private.website_validate_content('footer', '${footer.replace(/'/g, "''")}'::jsonb)` },
  { name: 'H6 invalid content (caught)', sql: "DO $$ BEGIN PERFORM braunwork_private.website_validate_content('contact', '{}'::jsonb); EXCEPTION WHEN others THEN NULL; END $$" },
  { name: 'P1 SET CONSTRAINTS', sql: 'SET CONSTRAINTS braunwork_private.website_operation_complete DEFERRED' },
];

const C_NEGATIVE = [
  { name: 'empty probe', sql: 'SELECT 1' },
  { name: 'empty block with exception handler', sql: 'DO $$ BEGIN NULL; EXCEPTION WHEN others THEN NULL; END $$' },
];
const C_POSITIVE = [
  { name: 'C+1 pg_current_xact_id()', sql: 'SELECT pg_current_xact_id()::text AS assigned' },
  { name: 'C+2 INSERT into a throwaway table', sql: 'INSERT INTO w1_probe_c2 VALUES (1)' },
];

// Literal form: each $n becomes a quoted literal; the expression's own casts apply.
function literalForm(sql, params) {
  return sql.replace(/\$(\d+)/g, (_, n) => `'${String(params[Number(n) - 1]).replace(/'/g, "''")}'`);
}

async function runProbe(db, probe) {
  await db.query('BEGIN');
  try {
    const base = await db.query('SELECT pg_current_xact_id_if_assigned() IS NULL AS fresh');
    if (!base.rows[0].fresh) return { ...probe, result: 'INVALID (baseline already had an ID)' };
    let returned = null;
    try {
      const r = probe.params ? await db.query(probe.sql, probe.params) : await db.query(probe.sql);
      returned = r.rows?.[0]?.assigned ?? null;
    } catch (e) {
      return { ...probe, result: `ERROR ${e.code}` };
    }
    const after = await db.query(
      'SELECT pg_current_xact_id_if_assigned()::text AS assigned, pg_current_xact_id_if_assigned() IS NOT NULL AS has_id');
    if (!after.rows[0].has_id) return { ...probe, result: 'NO ID' };
    const now = await db.query('SELECT pg_current_xact_id()::text AS id');
    const equal = now.rows[0].id === after.rows[0].assigned && (returned === null || returned === after.rows[0].assigned);
    return { ...probe, result: 'ID ASSIGNED', equal };
  } finally {
    await db.query('ROLLBACK');
  }
}

const [inventoryPath, outPath] = process.argv.slice(2);
if (!inventoryPath) throw new Error('Usage: node probes.mjs inventory.json [out.json]');
const inventory = JSON.parse(fs.readFileSync(inventoryPath, 'utf8'));
const problems = [];
if (!Array.isArray(inventory.resolvedFunctions) || inventory.resolvedFunctions.length === 0) {
  problems.push('inventory.json has no resolvedFunctions; run inventory.mjs first (fail-closed)');
}
const fProbes = [];
for (const name of inventory.resolvedFunctions ?? []) {
  if (F[name]) fProbes.push({ class: 'F', name, sql: F[name] });
  else if (!NOT_DIRECTLY_CALLABLE[name]) problems.push(`no class-F probe for resolved function ${name} (fail-closed)`);
}
const eProbes = E.flatMap((e) => [
  { class: 'E', name: `${e.where} [parameters]`, sql: e.sql, params: e.params },
  { class: 'E', name: `${e.where} [literals]`, sql: literalForm(e.sql, e.params) },
]);

const db = await admin();
const results = [];
try {
  await db.query('CREATE TEMP TABLE w1_probe_c2 (a int)'); // own committed statement
  for (const probe of [
    ...C_NEGATIVE.map((p) => ({ class: 'C-', ...p })),
    ...C_POSITIVE.map((p) => ({ class: 'C+', ...p })),
    ...fProbes, ...eProbes,
    ...S.map((p) => ({ class: 'S', ...p })),
  ]) {
    results.push(await runProbe(db, probe));
  }
} finally {
  await db.end();
}

for (const r of results) {
  if (r.class === 'C-' && r.result !== 'NO ID') problems.push(`negative control failed: ${r.name} -> ${r.result}`);
  if (r.class === 'C+' && !(r.result === 'ID ASSIGNED' && r.equal)) problems.push(`positive control failed: ${r.name} -> ${r.result}`);
  if (['F', 'E', 'S'].includes(r.class) && r.result !== 'NO ID') problems.push(`${r.class} probe did not pass: ${r.name} -> ${r.result}`);
}
const runValid = !problems.some((p) => p.includes('control'));
const report = { generatedAt: new Date().toISOString(), runValid, notDirectlyCallable: NOT_DIRECTLY_CALLABLE, results, problems };
if (outPath) fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
for (const r of results) console.log(`${r.class.padEnd(3)} ${r.result.padEnd(12)} ${r.name}`);
console.log(problems.length ? `PROBES: FAIL\n${problems.join('\n')}` : 'PROBES: PASS');
if (!runValid) console.log('The run is INVALID because a control failed; no probe result from it counts.');
process.exitCode = problems.length ? 1 : 0;
