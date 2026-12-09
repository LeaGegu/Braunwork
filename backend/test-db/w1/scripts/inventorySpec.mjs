// The W1 Rule T1 inventory, as accepted in the design. NOT YET RUN.
// Sources: R8.1 §2.1 (rules) and §2.2 (inventory), R8.2 §2.2 (probe classes),
// R8.3 §1 (controls). Used by inventory.mjs and probes.mjs.
//
// Rule T1: nothing that runs "before registration" may assign a transaction
// ID. R8.1 §2.1 rule 4 defines "before registration" as: DECLARE
// initialisers; every P0 statement; P1 (SET CONSTRAINTS); the P2 VALUES list
// (variables only); column defaults on website_requests (none); and G0 up to
// and including its T1 test.
//
// Notes recorded for review (not guessed):
//   N1. R8.1 §2.2 erratum (approved 2026-12-08): `>` on integers (int4gt) is
//       used before registration (H6 lines 556 and 574) but was omitted from
//       the original table. Included below.
//   N2. Withdrawn: the '{}' literal is the text[] path operand of `#>>` in H6
//       line 601, converted through array_in as R8.1 §2.2 says.
//   N3. PostgreSQL 17 naming differences are wording only (see README); the
//       catalog's actual function is still looked up at run time and any
//       difference fails the check for review.

// R8.1 §2.1 rule 3: never allowed before registration, whatever their label.
export const NEVER_ALLOWED_FUNCTIONS = Object.freeze([
  { name: 'pg_current_xact_id', source: 'design R8.1 §2.1 rule 3' },
  { name: 'txid_current', source: 'design R8.1 §2.1 rule 3' },
  { name: 'nextval', source: 'design R8.1 §2.1 rule 3 (kept by R8.3 §1.1)' },
  { name: 'setval', source: 'design R8.1 §2.1 rule 3 (kept by R8.3 §1.1)' },
  // Additional safeguards added for these scripts; NOT original design
  // requirements (kept by the owner's decision of 2026-12-02).
  { name: 'pg_advisory_lock', source: 'additional safeguard' },
  { name: 'pg_advisory_xact_lock', source: 'additional safeguard' },
  { name: 'set_config', source: 'additional safeguard' },
  { name: 'pg_notify', source: 'additional safeguard' },
  { name: 'dblink', source: 'additional safeguard' },
  { name: 'lo_import', source: 'additional safeguard' },
  { name: 'lo_export', source: 'additional safeguard' },
]);

// R8.1 §2.1 rule 3, statement categories (checked on the source text).
export const NEVER_ALLOWED_STATEMENTS = Object.freeze([
  { label: 'row-locking statement', pattern: /\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b|\bFOR\s+(?:KEY\s+)?SHARE\b/i,
    source: 'design R8.1 §2.1 rule 3' },
  { label: 'data-changing statement', pattern: /\b(?:INSERT|UPDATE|DELETE|MERGE|TRUNCATE|COPY)\b/i,
    source: 'design R8.1 §2.1 rule 3' },
  { label: 'temporary-table creation', pattern: /\bCREATE\s+(?:LOCAL\s+|GLOBAL\s+)?(?:TEMP|TEMPORARY|UNLOGGED)?\s*TABLE\b/i,
    source: 'design R8.1 §2.1 rule 3' },
]);

// The allowlist for W-T1-f: function names that may appear, as written,
// before registration (all other user or catalog functions are refused:
// R8.1 §2.1 rule 3 "any user function not in the inventory").
export const ALLOWED_NAMES_AS_WRITTEN = Object.freeze([
  'array_position', 'braunwork_private.website_validate_content', 'unnest', 'cardinality',
  'gen_random_uuid', 'uuid_send', 'encode', 'translate', 'convert_to', 'sha256',
  'jsonb_typeof', 'octet_length', 'jsonb_object_keys', 'array_agg', 'btrim', 'char_length',
  'jsonb_array_length', 'jsonb_array_elements', 'current_setting', 'pg_current_xact_id_if_assigned',
]);

// Operator tokens that may appear before registration, with the operand types
// they are used on and the function the design says they resolve to
// (pg_operator.oprcode). `IN`/`NOT IN` and `IS DISTINCT FROM` use `=`.
export const OPERATORS = Object.freeze([
  { token: '=', left: 'text', right: 'text', design: 'texteq', where: 'NOT IN (...) in five functions; H6 doc_key tests', expected: 'i' },
  { token: '<>', left: 'integer', right: 'integer', design: 'int4ne', where: 'save (cardinality <> cardinality)', expected: 'i' },
  { token: '<@', left: 'anyarray', right: 'anyarray', design: 'arraycontained', where: 'save (v_confirm <@ v_fields)', expected: 'i' },
  { token: '||', left: 'bytea', right: 'bytea', design: 'byteacat', where: 'preview (uuid_send || uuid_send)', expected: 'i' },
  { token: '!~', left: 'text', right: 'text', design: 'textregexne', where: 'publish token check; H6', expected: 'i' },
  { token: '=', left: 'uuid', right: 'uuid', design: 'uuid_eq', where: 'access (p_actor_id = p_target_staff_id)', expected: 'i' },
  { token: '=', left: 'anyarray', right: 'anyarray', design: 'array_eq', where: 'H6 (IS DISTINCT FROM on text[])', expected: 'i' },
  { token: '->', left: 'jsonb', right: 'text', design: 'jsonb_object_field', where: 'H6', expected: 'i' },
  { token: '->>', left: 'jsonb', right: 'text', design: 'jsonb_object_field_text', where: 'H6', expected: 'i' },
  { token: '#>>', left: 'jsonb', right: 'text[]', design: 'jsonb_extract_path_text', where: 'H6 (#>> \'{}\')', expected: 'i' },
  { token: '<>', left: 'text', right: 'text', design: 'textne', where: 'H6; G0 (TG_OP, session_replication_role)', expected: 'i' },
  { token: '~', left: 'text', right: 'text', design: 'textregexeq', where: 'H6', expected: 'i' },
  { token: '>=', left: 'integer', right: 'integer', design: 'int4ge', where: 'H6 (BETWEEN)', expected: 'i' },
  { token: '<=', left: 'integer', right: 'integer', design: 'int4le', where: 'H6 (BETWEEN)', expected: 'i' },
  { token: '>', left: 'integer', right: 'integer', design: 'int4gt', where: 'H6 (octet_length > 8192, char_length > 254)', expected: 'i',
    note: 'N1: missing from the R8.1 §2.2 table' },
]);

// Functions called directly (including casts and sort support), with
// candidate exact signatures (first one found in the catalog is used).
export const FUNCTIONS = Object.freeze([
  { name: 'array_position', candidates: ['array_position(anycompatiblearray,anycompatible)', 'array_position(anyarray,anyelement)'], expected: 'i', where: 'save' },
  { name: 'website_validate_content', candidates: ['braunwork_private.website_validate_content(text,jsonb)'], expected: 's', where: 'save (H6)' },
  { name: 'unnest', candidates: ['unnest(anyarray)'], expected: 'i', where: 'save' },
  { name: 'bttextcmp', candidates: ['bttextcmp(text,text)'], expected: 'i', where: 'save DISTINCT ... ORDER BY; H6 array_agg ORDER BY' },
  { name: 'cardinality', candidates: ['cardinality(anyarray)'], expected: 'i', where: 'save' },
  { name: 'gen_random_uuid', candidates: ['gen_random_uuid()'], expected: 'v', where: 'save, restore, preview (listed VOLATILE exception)' },
  { name: 'uuid_send', candidates: ['uuid_send(uuid)'], expected: 'i', where: 'preview' },
  { name: 'encode', candidates: ['encode(bytea,text)'], expected: 'i', where: 'preview' },
  { name: 'translate', candidates: ['translate(text,text,text)'], expected: 'i', where: 'preview' },
  { name: 'convert_to', candidates: ['convert_to(text,name)'], expected: 's', where: 'preview, publish' },
  { name: 'sha256', candidates: ['sha256(bytea)'], expected: 'i', where: 'preview, publish' },
  { name: 'jsonb_typeof', candidates: ['jsonb_typeof(jsonb)'], expected: 'i', where: 'H6' },
  { name: 'jsonb_out', candidates: ['jsonb_out(jsonb)'], expected: 'i', where: 'H6 (p_content::text, I/O conversion)' },
  { name: 'octet_length', candidates: ['octet_length(text)'], prosrc: 'textoctetlen', expected: 'i', where: 'H6' },
  { name: 'jsonb_object_keys', candidates: ['jsonb_object_keys(jsonb)'], expected: 'i', where: 'H6' },
  { name: 'array_agg', candidates: ['array_agg(anynonarray)'], expected: 'i', where: 'H6 (aggregate)' },
  { name: 'array_agg_transfn', candidates: ['array_agg_transfn(internal,anynonarray)'], expected: 'i', where: 'H6 (aggregate support)', internal: true },
  { name: 'array_agg_finalfn', candidates: ['array_agg_finalfn(internal,anynonarray)'], expected: 'i', where: 'H6 (aggregate support)', internal: true },
  { name: 'array_in', candidates: ['array_in(cstring,oid,integer)'], expected: 's', where: "H6 line 601: path literal in #>> '{}' (text[])" },
  { name: 'btrim', candidates: ['btrim(text)'], expected: 'i', where: 'H6' },
  { name: 'char_length', candidates: ['char_length(text)'], prosrc: 'textlen', expected: 'i', where: 'H6' },
  { name: 'jsonb_array_length', candidates: ['jsonb_array_length(jsonb)'], expected: 'i', where: 'H6' },
  { name: 'jsonb_array_elements', candidates: ['jsonb_array_elements(jsonb)'], expected: 'i', where: 'H6' },
  { name: 'current_setting', candidates: ['current_setting(text)'], expected: 's', where: 'G0 up to the T1 test' },
  { name: 'pg_current_xact_id_if_assigned', candidates: ['pg_current_xact_id_if_assigned()'], expected: 's', where: 'G0 T1 test (only reports; never assigns)' },
]);

// The regions of source text that count as "before registration".
export const API_FUNCTIONS = Object.freeze([
  'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)',
  'public.website_restore_version(uuid, text, uuid, integer, uuid)',
  'public.website_discard_draft(uuid, text, integer, uuid)',
  'public.website_open_preview(uuid, text, integer, uuid)',
  'public.website_publish(uuid, text, text, uuid)',
  'public.admin_set_staff_website_access(uuid, uuid, boolean, uuid)',
]);
export const H6 = 'braunwork_private.website_validate_content(text, jsonb)';
export const G0 = 'braunwork_private.website_requests_guard()';
export const REGISTRY_INSERT = 'INSERT INTO braunwork_private.website_requests';
export const G0_T1_END = "USING ERRCODE = 'BWTXN'";
