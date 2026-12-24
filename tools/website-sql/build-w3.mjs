// Builds the W3 migration and its rollback: fields that were added to two
// page documents of the Website CMS after W2 (the Home background video in
// Photos; the core values with two texts in About).
//
// The new fields are OPTIONAL: content that was stored before them stays
// valid as it is, so W3 changes no stored row. It only widens the rules:
//
//   1. the CHECK constraint that lists the allowed field names;
//   2. braunwork_private.website_validate_content (new embedded rules; a
//      field listed as optional may be missing);
//   3. public.website_save_draft (the longer list of field names).
//
// Sources, so that nothing is retyped by hand:
//   - the generated W2 functions (build-w2.mjs), changed only by the
//     substitutions below; the rollback puts the W2 text back unchanged;
//   - tools/website-sql/w3-inputs.json: the rules as W3 embeds them (taken
//     from shared/websiteContentSpec.js on 2026-12-15). Once W3 is applied
//     that file is final, like w2-inputs.json.
//
// Usage:  node tools/website-sql/build-w3.mjs          (writes both files)
//         node tools/website-sql/build-w3.mjs --check  (exit 1 if a file differs)
// The unit test (node --test tools/website-sql/) runs the same check.
// This program never connects to a database.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  ALL_KEYS, HELPER, REPO, VALIDATOR, W1_FIELDS, W2_FILE, W2_INPUTS, asciiJson, bodyText, build as buildW2,
  functionCheck, helperBody, keyList, mapBody, quote, replaceOnce, roleCheck, signatures, statement, tableCheck,
  textArray, triggerCheck,
} from './build-w2.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const W3_INPUTS = JSON.parse(fs.readFileSync(path.join(HERE, 'w3-inputs.json'), 'utf8'))
export const W3_FILE = 'backend/sql/w3_website_later_fields.sql'
export const W3_ROLLBACK_FILE = 'backend/sql/w3_website_later_fields_rollback.sql'
export { W2_FILE }

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const SAVE = 'public.website_save_draft'
const EDITOR = 'braunwork_website_editor'
const pageKeys = W3_INPUTS.pageKeys
const sorted = (fields) => Object.keys(fields).sort()
const w2FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W2_INPUTS.specs[key].fields)
const w3FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W3_INPUTS.specs[key].fields)

// The documents that get fields, with the names of those fields.
export const laterFields = Object.fromEntries(pageKeys
  .map((key) => [key, [...W3_INPUTS.specs[key].optional]])
  .filter(([, names]) => names.length > 0))
const changedKeys = Object.keys(laterFields)
const allLater = Object.values(laterFields).flat()

// What W3 may be built on: the same documents as W2, every W2 field with
// its W2 rule, the same size limits; the only difference is added fields,
// and every added field is optional.
function requireCompatible() {
  if (JSON.stringify(pageKeys) !== JSON.stringify(W2_INPUTS.pageKeys)) throw new Error('W3: the page documents differ from W2')
  for (const key of pageKeys) {
    const before = W2_INPUTS.specs[key]
    const after = W3_INPUTS.specs[key]
    if (after.maxBytes !== before.maxBytes) throw new Error(`W3: size limit of ${key} differs from W2`)
    for (const [name, rule] of Object.entries(before.fields)) {
      if (JSON.stringify(after.fields[name]) !== JSON.stringify(rule)) throw new Error(`W3: rule of ${key}.${name} differs from W2`)
    }
    const added = Object.keys(after.fields).filter((name) => !Object.hasOwn(before.fields, name))
    if (JSON.stringify(added.toSorted()) !== JSON.stringify(after.optional.toSorted())) {
      throw new Error(`W3: the added fields of ${key} must be exactly its optional fields`)
    }
  }
  if (changedKeys.length === 0) throw new Error('W3: nothing to add')
}

// The page rules as the database reads them: per document its size limit,
// its fields and, where there are any, the names of the optional fields.
export function pagesSpecJson() {
  return Object.fromEntries(pageKeys.map((key) => [key, {
    max_bytes: W3_INPUTS.specs[key].maxBytes,
    fields: W3_INPUTS.specs[key].fields,
    ...(W3_INPUTS.specs[key].optional.length > 0 ? { optional: W3_INPUTS.specs[key].optional } : {}),
  }]))
}

const W2_RULES_CALL = `  -- Page documents (W2): checked against their rules, field by field.
  IF c_pages ? p_doc_key THEN
    PERFORM braunwork_private.website_validate_fields(p_content, c_pages -> p_doc_key -> 'fields');
    RETURN;
  END IF;`
const W3_RULES_CALL = `  -- Page documents: checked against their rules, field by field. A field
  -- listed as optional (W3: added after the document was first stored) may
  -- be missing; when it is there, it is checked like every other field.
  IF c_pages ? p_doc_key THEN
    PERFORM braunwork_private.website_validate_fields(
      p_content,
      (c_pages -> p_doc_key -> 'fields')
        - ARRAY(SELECT o.name
                FROM pg_catalog.jsonb_array_elements_text(
                       COALESCE(c_pages -> p_doc_key -> 'optional', '[]'::jsonb)) AS o(name)
                WHERE NOT (p_content ? o.name)));
    RETURN;
  END IF;`

function buildFunctions() {
  const { functions } = buildW2()
  const w2 = functions.w2
  const pages = asciiJson(pagesSpecJson())
  if (pages.includes("'") || pages.includes('$')) throw new Error('page rules must not contain quotes or dollar signs')
  const w3 = {}
  w3[VALIDATOR] = mapBody(w2[VALIDATOR], (body) => {
    const constant = body.split('\n').filter((line) => line.startsWith('  c_pages CONSTANT jsonb := '))
    if (constant.length !== 1) throw new Error('W2 validator: expected one c_pages line')
    const next = replaceOnce(body, constant[0], `  c_pages CONSTANT jsonb := '${pages}'::jsonb;`, 'validator constant')
    return replaceOnce(next, W2_RULES_CALL, W3_RULES_CALL, 'validator rules call')
  })
  w3[SAVE] = mapBody(w2[SAVE], (body) => changedKeys.reduce((text, key) => replaceOnce(text,
    `WHEN ${quote(key)} THEN ${textArray(w2FieldsOf(key))}`,
    `WHEN ${quote(key)} THEN ${textArray(w3FieldsOf(key))}`, `website_save_draft field list of ${key}`), body))
  return { w2, w3 }
}

// md5 of the text of the two functions W3 replaces, before (W2) and after
// (W3), keyed by signature: what the shared-stage tool expects to read
// from the database's own catalog.
export function functionTextMd5() {
  const fns = buildFunctions()
  const md5 = (fn) => crypto.createHash('md5').update(bodyText(fn.bodyLines), 'utf8').digest('hex')
  return Object.fromEntries([VALIDATOR, SAVE].map((name) => [signatures[name], { w2: md5(fns.w2[name]), w3: md5(fns.w3[name]) }]))
}

// ---- Shared SQL pieces ----

const fieldsConstraintSql = (fieldsOf) => {
  const fieldCase = `(CASE doc_key\n${ALL_KEYS.map((key) => `           WHEN ${quote(key)} THEN ${textArray(fieldsOf(key))}`).join('\n')}\n           ELSE ARRAY[]::text[] END)`
  return `ALTER TABLE braunwork_private.website_document_versions
  DROP CONSTRAINT website_versions_fields_check,
  ADD CONSTRAINT website_versions_fields_check CHECK (
        unconfirmed_fields <@ ${fieldCase}
    AND confirmed_fields   <@ ${fieldCase}
    AND changed_fields     <@ ${fieldCase});`
}

// A fingerprint of everything W3 must not change: EVERY stored row of the
// five website tables, and owner plus grants of every website function.
const fingerprintSql = (setting) => `DO $fingerprint$
DECLARE
  v_rows text;
  v_acl  text;
BEGIN
  SELECT pg_catalog.md5(pg_catalog.concat_ws('|',
    (SELECT pg_catalog.md5(COALESCE(pg_catalog.string_agg(t::text, E'\\n' ORDER BY t.request_id), ''))
       FROM braunwork_private.website_requests AS t),
    (SELECT pg_catalog.md5(COALESCE(pg_catalog.string_agg(t::text, E'\\n' ORDER BY t.id), ''))
       FROM braunwork_private.website_document_versions AS t),
    (SELECT pg_catalog.md5(COALESCE(pg_catalog.string_agg(t::text, E'\\n' ORDER BY t.id), ''))
       FROM braunwork_private.website_preview_grants AS t),
    (SELECT pg_catalog.md5(COALESCE(pg_catalog.string_agg(t::text, E'\\n' ORDER BY t.doc_key), ''))
       FROM braunwork_private.website_documents AS t),
    (SELECT pg_catalog.md5(COALESCE(pg_catalog.string_agg(t::text, E'\\n' ORDER BY t.id), ''))
       FROM braunwork_private.website_security_events AS t)))
  INTO v_rows;
  SELECT pg_catalog.md5(pg_catalog.string_agg(
           pg_catalog.format('%s|%s|%s', p.oid::pg_catalog.regprocedure, p.proowner::pg_catalog.regrole, p.proacl), E'\\n'
           ORDER BY p.oid::pg_catalog.regprocedure::text))
  INTO v_acl
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE (n.nspname = 'public' AND (p.proname LIKE 'website\\_%' OR p.proname = 'admin_set_staff_website_access'))
     OR (n.nspname = 'braunwork_private' AND (p.proname LIKE 'website\\_%' OR p.proname LIKE 'staff\\_website\\_%'));
  IF pg_catalog.current_setting('${setting}_rows', true) IS NULL OR pg_catalog.current_setting('${setting}_rows', true) = '' THEN
    PERFORM pg_catalog.set_config('${setting}_rows', v_rows, true);
    PERFORM pg_catalog.set_config('${setting}_acl', v_acl, true);
  ELSE
    IF v_rows IS DISTINCT FROM pg_catalog.current_setting('${setting}_rows') THEN
      RAISE EXCEPTION 'A stored website row changed; aborting.';
    END IF;
    IF v_acl IS DISTINCT FROM pg_catalog.current_setting('${setting}_acl') THEN
      RAISE EXCEPTION 'Owner or grants of a website function changed; aborting.';
    END IF;
  END IF;
END
$fingerprint$;`

// Replacing website_save_draft needs to act as its owner role: a temporary
// SET-only membership and temporary CREATE on schema public, both removed
// again in the same transaction (the W2 pattern, for the one role).
const tempAccessStart = (prefix) => `DO $temp_access$
DECLARE
  v_me     oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_role   text := ${quote(EDITOR)};
  v_oid    oid := v_role::pg_catalog.regrole;
  v_before text;
BEGIN
  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
  INTO v_before
  FROM pg_catalog.pg_auth_members AS m
  WHERE m.roleid = v_oid AND m.member = v_me;
  PERFORM pg_catalog.set_config('${prefix}_before', v_before, true);

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid = v_oid AND m.member = v_me AND m.grantor = v_me) THEN
    RAISE EXCEPTION 'A membership in % granted by % already exists; not modifying it.', v_role, current_user;
  END IF;

  IF pg_catalog.pg_has_role(current_user, v_role, 'SET') THEN
    PERFORM pg_catalog.set_config('${prefix}_revoke_member', 'off', true);
  ELSE
    EXECUTE pg_catalog.format('GRANT %I TO %I WITH INHERIT FALSE, SET TRUE', v_role, current_user);
    PERFORM pg_catalog.set_config('${prefix}_revoke_member', 'on', true);
  END IF;

  -- Replacing a function needs CREATE on its schema, like creating one.
  IF pg_catalog.has_schema_privilege(v_role, 'public', 'CREATE') THEN
    PERFORM pg_catalog.set_config('${prefix}_revoke_create', 'off', true);
  ELSE
    EXECUTE pg_catalog.format('GRANT CREATE ON SCHEMA public TO %I', v_role);
    PERFORM pg_catalog.set_config('${prefix}_revoke_create', 'on', true);
  END IF;
END
$temp_access$;`

const tempAccessEnd = (prefix) => `DO $temp_access_end$
DECLARE
  v_me    oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_role  text := ${quote(EDITOR)};
  v_after text;
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Role was not reset to postgres.';
  END IF;
  IF pg_catalog.current_setting('${prefix}_revoke_create') = 'on' THEN
    EXECUTE pg_catalog.format('REVOKE CREATE ON SCHEMA public FROM %I', v_role);
  END IF;
  IF pg_catalog.current_setting('${prefix}_revoke_member') = 'on' THEN
    EXECUTE pg_catalog.format('REVOKE %I FROM %I GRANTED BY %I', v_role, current_user, current_user);
  END IF;

  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
  INTO v_after
  FROM pg_catalog.pg_auth_members AS m
  WHERE m.roleid = v_role::pg_catalog.regrole AND m.member = v_me;

  IF v_after IS DISTINCT FROM pg_catalog.current_setting('${prefix}_before') THEN
    RAISE EXCEPTION 'Membership of % in % changed (before [%], after [%]); aborting.',
      current_user, v_role, pg_catalog.current_setting('${prefix}_before'), v_after;
  END IF;
  IF pg_catalog.has_schema_privilege(v_role, 'public', 'CREATE') THEN
    RAISE EXCEPTION '% can still create objects in schema public; aborting.', v_role;
  END IF;
END
$temp_access_end$;`

// Where a stored version uses one of the later fields (in its content or in
// one of its lists of field names).
const usesLaterField = (alias) => changedKeys.map((key) => {
  const names = `ARRAY[${keyList(laterFields[key])}]::text[]`
  return `(${alias}.doc_key = ${quote(key)} AND (${alias}.content ?| ${names} OR ${alias}.changed_fields && ${names}
          OR ${alias}.unconfirmed_fields && ${names} OR ${alias}.confirmed_fields && ${names}))`
}).join('\n       OR ')

const publishedOf = (key) => `(SELECT v.content FROM braunwork_private.website_documents AS d
         JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
         WHERE d.doc_key = ${quote(key)})`

const constraintState = (later) => `  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint AS c
  WHERE c.contype = 'c' AND c.connamespace = 'braunwork_private'::pg_catalog.regnamespace
    AND c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
    AND c.conname = 'website_versions_fields_check' AND c.convalidated
    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%reviews%'
${allLater.map((name) => `    AND pg_catalog.pg_get_constraintdef(c.oid) ${later ? '' : 'NOT '}LIKE '%''${name}''%'`).join('\n')};`

const laterList = changedKeys.map((key) => `${key}: ${laterFields[key].join(', ')}`).join('; ')

// ---- The migration ----

function buildMigration(fns) {
  const w2Bodies = { ...Object.fromEntries(Object.entries(fns.w2).map(([name, fn]) => [name, bodyText(fn.bodyLines)])), [HELPER]: helperBody }
  const w3Bodies = { ...w2Bodies, [VALIDATOR]: bodyText(fns.w3[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w3[SAVE].bodyLines) }
  const all = Object.keys(w2Bodies)
  return `-- =====================================================================
-- PROPOSED / NOT APPROVED for the shared database.
-- Do not run this file against the shared database until the project
-- owner has approved it. Generated by tools/website-sql/build-w3.mjs; do
-- not edit by hand (change the generator or its sources and rebuild).
--
-- W3: fields added to two page documents of the Website CMS after W2
-- (backend/sql/w2_website_pages.sql, which must be applied first):
--   ${laterList}
-- (the Home background video; the core values with one text for the
-- internal team and one for external stakeholders).
--
-- The new fields are OPTIONAL. Content stored before them stays valid as
-- it is, so NO STORED ROW IS CHANGED: no seed, no update, no delete. The
-- website fills a missing field with its built-in value.
--
-- What changes:
--   1. The CHECK constraint website_versions_fields_check (allowed field
--      names of a version) also lists the new names.
--   2. braunwork_private.website_validate_content: the embedded page rules
--      get the new fields; a field listed as optional may be missing and is
--      checked like every other field when present. Contact and Footer
--      rules and the helper website_validate_fields are unchanged.
--   3. public.website_save_draft: only its list of field names is longer.
--      Owner and grants are kept (CREATE OR REPLACE, acting as the owner
--      role through a temporary membership that is removed again in this
--      transaction).
--
-- What does not change: every stored row, the documents, the other
-- functions, roles, memberships, table grants, policies, triggers. The
-- post-checks compare fingerprints taken before the change.
--
-- Run as postgres, in ONE psql session, with -v ON_ERROR_STOP=1, never
-- through \`supabase db push\`. Dry run: replace the final COMMIT with
-- ROLLBACK. Rollback: backend/sql/w3_website_later_fields_rollback.sql
-- (possible only while no stored version uses a new field).
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- =====================================================================
-- 0. PREFLIGHT (read-only). Any problem aborts first.
-- =====================================================================
DO $preflight$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_n        integer;
  v_item     record;
BEGIN
  IF pg_catalog.current_setting('server_version_num')::integer < 160000 THEN
    RAISE EXCEPTION 'PostgreSQL 16 or newer is required.';
  END IF;
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'must run as postgres'::text;
  END IF;
  IF pg_catalog.to_regclass('braunwork_private.website_documents') IS NULL
     OR pg_catalog.to_regclass('braunwork_private.website_document_versions') IS NULL
     OR pg_catalog.to_regprocedure(${quote(signatures[HELPER])}) IS NULL THEN
    RAISE EXCEPTION 'W3 preflight failed: W2 is not applied.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint AS c
             WHERE c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
               AND c.conname = 'website_versions_fields_check'
               AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${allLater[0]}''%') THEN
    RAISE EXCEPTION 'W3 preflight failed: W3 is already applied.';
  END IF;
  IF (SELECT pg_catalog.array_agg(d.doc_key ORDER BY d.doc_key) FROM braunwork_private.website_documents AS d)
     IS DISTINCT FROM (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.unnest(ARRAY[${keyList(ALL_KEYS)}]::text[]) AS k) THEN
    v_problems := v_problems || 'website_documents does not hold exactly the nine documents'::text;
  END IF;
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W2 one'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM braunwork_private.website_document_versions AS v
             WHERE ${usesLaterField('v')}) THEN
    v_problems := v_problems || 'a stored version already uses a new field'::text;
  END IF;

  -- Every website function must be exactly the generated W2 function.
${functionCheck('generated W2', all, w2Bodies)}

  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W3 preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

-- Fingerprints of what must not change (compared again in the post-checks).
${fingerprintSql('braunwork.w3')}

-- =====================================================================
-- 1. Allowed field names (CHECK constraint): the new names are added
-- =====================================================================
${fieldsConstraintSql(w3FieldsOf)}

-- =====================================================================
-- 2. Content rules: the validator (owned by postgres)
-- =====================================================================
${statement(fns.w3[VALIDATOR])}

-- =====================================================================
-- 3. website_save_draft: the W2 text with the longer field lists. Replaced
--    while acting as its owner role (temporary SET-only membership and
--    temporary CREATE on schema public, both removed again below).
-- =====================================================================
${tempAccessStart('braunwork.w3')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w3[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w3')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT). Any mismatch aborts the transaction.
-- =====================================================================
${fingerprintSql('braunwork.w3')}

DO $postcheck$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_n        integer;
  v_item     record;
  v_doc      record;
  v_failed   boolean;
BEGIN
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'not running as postgres at the end'::text;
  END IF;
${roleCheck}
${tableCheck}
${triggerCheck}

  -- Functions: owner, SECURITY DEFINER flag, volatility, search_path, text.
  -- Two have the generated W3 text; the others still have their W2 text.
${functionCheck('expected', all, w3Bodies)}

${constraintState(true)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint does not list the new names'::text;
  END IF;

  -- EVERY stored version still passes the rules (none was changed).
  FOR v_doc IN
    SELECT v.id, v.doc_key, v.content FROM braunwork_private.website_document_versions AS v
  LOOP
    BEGIN
      PERFORM braunwork_private.website_validate_content(v_doc.doc_key, v_doc.content);
    EXCEPTION WHEN OTHERS THEN
      v_problems := v_problems || ('a stored version fails the rules: ' || v_doc.doc_key || ' ' || v_doc.id);
    END;
  END LOOP;
  IF (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.jsonb_object_keys(public.website_get_published()) AS k)
     IS DISTINCT FROM (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.unnest(ARRAY[${keyList(ALL_KEYS)}]::text[]) AS k) THEN
    v_problems := v_problems || 'website_get_published does not return the nine documents'::text;
  END IF;

  -- The rules accept the new fields ...
  FOR v_doc IN
    SELECT * FROM (VALUES
      ('core values with two texts', 'about',
        ${publishedOf('about')} || '{"core_values": [{"title": "T", "internal": "I", "external": "E"}]}'::jsonb),
      ('no core values', 'about',
        ${publishedOf('about')} || '{"core_values": [], "core_values_label": "", "core_values_title": ""}'::jsonb),
      ('no video', 'photos',
        ${publishedOf('photos')} || '{"home_video": [{"video": "", "alt": "", "caption": ""}]}'::jsonb),
      ('an uploaded video', 'photos',
        ${publishedOf('photos')} || '{"home_video": [{"video": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "alt": "A", "caption": "C"}]}'::jsonb)
    ) AS t(label, doc_key, content)
  LOOP
    BEGIN
      PERFORM braunwork_private.website_validate_content(v_doc.doc_key, v_doc.content);
    EXCEPTION WHEN OTHERS THEN
      v_problems := v_problems || ('the rules refused: ' || v_doc.label);
    END;
  END LOOP;

  -- ... and still refuse what they must refuse.
  FOR v_doc IN
    SELECT * FROM (VALUES
      ('a core value without its second text', 'about',
        ${publishedOf('about')} || '{"core_values": [{"title": "T", "internal": "I"}]}'::jsonb),
      ('core values that are not a list', 'about',
        ${publishedOf('about')} || '{"core_values": "x"}'::jsonb),
      ('a required field missing', 'about',
        ${publishedOf('about')} - 'values'),
      ('an unknown field', 'about',
        ${publishedOf('about')} || '{"extra": "x"}'::jsonb),
      ('an empty video list', 'photos',
        ${publishedOf('photos')} || '{"home_video": []}'::jsonb),
      ('a video that is not an uploaded one', 'photos',
        ${publishedOf('photos')} || '{"home_video": [{"video": "clip.mp4", "alt": "", "caption": ""}]}'::jsonb),
      ('a field of another document', 'process',
        ${publishedOf('process')} || '{"core_values": []}'::jsonb),
      ('markup in a page text', 'process',
        pg_catalog.jsonb_set(${publishedOf('process')}, '{heading}', '"<b>x</b>"'::jsonb))
    ) AS t(label, doc_key, content)
  LOOP
    v_failed := false;
    BEGIN
      PERFORM braunwork_private.website_validate_content(v_doc.doc_key, v_doc.content);
    EXCEPTION WHEN invalid_parameter_value THEN
      v_failed := true;
    END;
    IF NOT v_failed THEN
      v_problems := v_problems || ('the rules accepted: ' || v_doc.label);
    END IF;
  END LOOP;

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W3 post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
`
}

// ---- The rollback ----

function buildRollback(fns) {
  const w2Bodies = { ...Object.fromEntries(Object.entries(fns.w2).map(([name, fn]) => [name, bodyText(fn.bodyLines)])), [HELPER]: helperBody }
  const w3Bodies = { ...w2Bodies, [VALIDATOR]: bodyText(fns.w3[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w3[SAVE].bodyLines) }
  const all = Object.keys(w2Bodies)
  return `-- =====================================================================
-- PROPOSED / NOT APPROVED for the shared database.
-- Rollback of backend/sql/w3_website_later_fields.sql. Generated by
-- tools/website-sql/build-w3.mjs; do not edit by hand.
--
-- Puts the rules back to the W2 state: the W2 field-name constraint, the
-- W2 text of website_validate_content and of website_save_draft.
--
-- It changes and deletes NO stored row. That is why it REFUSES to run
-- while any stored version uses a new field (${laterList}):
-- the version history cannot be changed, and the W2 rules would not
-- accept such a version. Before the first save of a new field it runs;
-- after it, the way back is a new, reviewed migration.
--
-- Run the backend and website of before W3 afterwards (the newer ones
-- would offer fields the database then refuses).
--
-- Run as postgres, in ONE psql session, with -v ON_ERROR_STOP=1. Dry run:
-- replace the final COMMIT with ROLLBACK.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- =====================================================================
-- 0. PREFLIGHT (read-only)
-- =====================================================================
DO $preflight$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_n        integer;
  v_item     record;
BEGIN
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'must run as postgres'::text;
  END IF;
  IF pg_catalog.to_regclass('braunwork_private.website_document_versions') IS NULL
     OR pg_catalog.to_regprocedure(${quote(signatures[HELPER])}) IS NULL THEN
    RAISE EXCEPTION 'W3 rollback preflight failed: W2 is not applied.';
  END IF;
${constraintState(true)}
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'W3 rollback preflight failed: W3 is not applied.';
  END IF;
  SELECT count(*) INTO v_n FROM braunwork_private.website_document_versions AS v
  WHERE ${usesLaterField('v')};
  IF v_n > 0 THEN
    RAISE EXCEPTION 'W3 rollback refused: % stored version(s) use a new field. Nothing was changed.', v_n;
  END IF;
  -- Only the expected functions are replaced.
${functionCheck('expected', all, w3Bodies)}
  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W3 rollback preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

${fingerprintSql('braunwork.w3rb')}

-- =====================================================================
-- 1. The W2 field-name constraint
-- =====================================================================
${fieldsConstraintSql(w2FieldsOf)}

-- =====================================================================
-- 2. The W2 validator
-- =====================================================================
${statement(fns.w2[VALIDATOR])}

-- =====================================================================
-- 3. The W2 text of website_save_draft, acting as its owner role
-- =====================================================================
${tempAccessStart('braunwork.w3rb')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w2[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w3rb')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT)
-- =====================================================================
${fingerprintSql('braunwork.w3rb')}

DO $postcheck$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_n        integer;
  v_item     record;
  v_doc      record;
BEGIN
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'not running as postgres at the end'::text;
  END IF;
${roleCheck}
${tableCheck}
${triggerCheck}
${functionCheck('generated W2', all, w2Bodies)}
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W2 one'::text;
  END IF;
  FOR v_doc IN
    SELECT v.id, v.doc_key, v.content FROM braunwork_private.website_document_versions AS v
  LOOP
    BEGIN
      PERFORM braunwork_private.website_validate_content(v_doc.doc_key, v_doc.content);
    EXCEPTION WHEN OTHERS THEN
      v_problems := v_problems || ('a stored version fails the W2 rules: ' || v_doc.doc_key || ' ' || v_doc.id);
    END;
  END LOOP;
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W3 rollback post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
`
}

export function build() {
  requireCompatible()
  const fns = buildFunctions()
  const files = { [W3_FILE]: buildMigration(fns), [W3_ROLLBACK_FILE]: buildRollback(fns) }
  for (const [name, text] of Object.entries(files)) {
    // Plain ASCII, LF only, and exactly one COMMIT: the last line.
    // eslint-disable-next-line no-control-regex
    if (/[^\x09\x0a\x20-\x7e]/.test(text)) throw new Error(`${name}: not plain ASCII`)
    const commits = text.split('\n').filter((line) => /^COMMIT\b/.test(line))
    if (commits.length !== 1 || !text.endsWith('COMMIT;   -- ROLLBACK; for a dry run\n')) throw new Error(`${name}: COMMIT line not as expected`)
  }
  return { files, functions: fns }
}

// Pieces the next migration of the Website CMS reuses (build-w4.mjs).
// Exporting them changes nothing in the two W3 files.
export { EDITOR, SAVE, fieldsConstraintSql, fingerprintSql, publishedOf, tempAccessEnd, tempAccessStart }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { files } = build()
  let differs = false
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(REPO, name)
    const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n') : null
    if (process.argv.includes('--check')) {
      if (current !== text) { differs = true; console.log(`DIFFERS: ${name}`) } else console.log(`up to date: ${name}`)
    } else {
      fs.writeFileSync(target, text)
      console.log(`${current === text ? 'unchanged' : 'written'}: ${name} (${text.split('\n').length - 1} lines, sha256 ${sha256(Buffer.from(text, 'utf8'))})`)
    }
  }
  process.exitCode = differs ? 1 : 0
}
