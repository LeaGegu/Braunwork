// Builds the W4 migration and its rollback: further pictures for the
// services and the materials. The Photos document of the Website CMS gets
// thirteen more fields: one list of further pictures per service tile and
// per material close-up, and one photo spot per further service.
//
// The new fields are OPTIONAL: content that was stored before them stays
// valid as it is, so W4 changes no stored row. It only widens the rules,
// the same three things W3 widened:
//
//   1. the CHECK constraint that lists the allowed field names;
//   2. braunwork_private.website_validate_content (new embedded rules: the
//      new fields, and a larger size limit for the Photos document);
//   3. public.website_save_draft (the longer list of field names).
//
// Sources, so that nothing is retyped by hand:
//   - the generated W3 functions (build-w3.mjs, which builds on build-w2.mjs),
//     changed only by the substitutions below; the rollback puts the W3
//     text back unchanged;
//   - tools/website-sql/w4-inputs.json: the rules as W4 embeds them (taken
//     from shared/websiteContentSpec.js on 2026-12-24). Once W4 is applied
//     that file is final, like w2-inputs.json and w3-inputs.json.
//
// Usage:  node tools/website-sql/build-w4.mjs          (writes both files)
//         node tools/website-sql/build-w4.mjs --check  (exit 1 if a file differs)
// The unit test (node --test tools/website-sql/) runs the same check.
// This program never connects to a database.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  ALL_KEYS, HELPER, REPO, VALIDATOR, W1_FIELDS, asciiJson, bodyText, functionCheck, helperBody, keyList, mapBody,
  quote, replaceOnce, roleCheck, signatures, statement, tableCheck, textArray, triggerCheck,
} from './build-w2.mjs'
import {
  EDITOR, SAVE, W3_FILE, W3_INPUTS, build as buildW3, fieldsConstraintSql, fingerprintSql, publishedOf,
  tempAccessEnd, tempAccessStart,
} from './build-w3.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const W4_INPUTS = JSON.parse(fs.readFileSync(path.join(HERE, 'w4-inputs.json'), 'utf8'))
export const W4_FILE = 'backend/sql/w4_website_more_photos.sql'
export const W4_ROLLBACK_FILE = 'backend/sql/w4_website_more_photos_rollback.sql'
export { W3_FILE }

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const pageKeys = W4_INPUTS.pageKeys
const sorted = (fields) => Object.keys(fields).sort()
const w3FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W3_INPUTS.specs[key].fields)
const w4FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W4_INPUTS.specs[key].fields)

// The documents that get fields, with the names of those fields (in the
// order of the rules file), and the documents whose size limit rises.
export const moreFields = Object.fromEntries(pageKeys
  .map((key) => [key, Object.keys(W4_INPUTS.specs[key].fields).filter((name) => !Object.hasOwn(W3_INPUTS.specs[key].fields, name))])
  .filter(([, names]) => names.length > 0))
export const raisedLimits = Object.fromEntries(pageKeys
  .filter((key) => W4_INPUTS.specs[key].maxBytes !== W3_INPUTS.specs[key].maxBytes)
  .map((key) => [key, { before: W3_INPUTS.specs[key].maxBytes, after: W4_INPUTS.specs[key].maxBytes }]))
const changedKeys = Object.keys(moreFields)
const allMore = Object.values(moreFields).flat()
// The fields W3 added: the constraint of the W3 state lists them.
const w3Later = pageKeys.flatMap((key) => W3_INPUTS.specs[key].optional)

// What W4 may be built on: the same documents as W3, every W3 field with
// its W3 rule, every optional field still optional. The only differences:
// added fields, each of them optional, and a size limit that grew (never
// one that shrank), and only for a document that gets fields.
function requireCompatible() {
  if (JSON.stringify(pageKeys) !== JSON.stringify(W3_INPUTS.pageKeys)) throw new Error('W4: the page documents differ from W3')
  for (const key of pageKeys) {
    const before = W3_INPUTS.specs[key]
    const after = W4_INPUTS.specs[key]
    if (after.maxBytes < before.maxBytes) throw new Error(`W4: the size limit of ${key} is smaller than in W3`)
    for (const [name, rule] of Object.entries(before.fields)) {
      if (JSON.stringify(after.fields[name]) !== JSON.stringify(rule)) throw new Error(`W4: rule of ${key}.${name} differs from W3`)
    }
    const added = Object.keys(after.fields).filter((name) => !Object.hasOwn(before.fields, name))
    if (JSON.stringify(after.optional) !== JSON.stringify([...before.optional, ...added])) {
      throw new Error(`W4: the optional fields of ${key} must be those of W3 followed by exactly the added fields`)
    }
    if (after.maxBytes !== before.maxBytes && added.length === 0) throw new Error(`W4: the size limit of ${key} changed without a new field`)
  }
  if (changedKeys.length === 0) throw new Error('W4: nothing to add')
}

// The page rules as the database reads them: per document its size limit,
// its fields and, where there are any, the names of the optional fields.
export function pagesSpecJson() {
  return Object.fromEntries(pageKeys.map((key) => [key, {
    max_bytes: W4_INPUTS.specs[key].maxBytes,
    fields: W4_INPUTS.specs[key].fields,
    ...(W4_INPUTS.specs[key].optional.length > 0 ? { optional: W4_INPUTS.specs[key].optional } : {}),
  }]))
}

// w2: every website function as W2 created it; w3 and w4: the two functions
// that W3 and W4 replace, with the text of that state.
function buildFunctions() {
  const { functions } = buildW3()
  const { w2, w3 } = functions
  const pages = asciiJson(pagesSpecJson())
  if (pages.includes("'") || pages.includes('$')) throw new Error('page rules must not contain quotes or dollar signs')
  const w4 = {}
  // The validator: only the embedded rules. How an optional field is
  // treated is W3's text, word for word.
  w4[VALIDATOR] = mapBody(w3[VALIDATOR], (body) => {
    const constant = body.split('\n').filter((line) => line.startsWith('  c_pages CONSTANT jsonb := '))
    if (constant.length !== 1) throw new Error('W3 validator: expected one c_pages line')
    return replaceOnce(body, constant[0], `  c_pages CONSTANT jsonb := '${pages}'::jsonb;`, 'validator constant')
  })
  w4[SAVE] = mapBody(w3[SAVE], (body) => changedKeys.reduce((text, key) => replaceOnce(text,
    `WHEN ${quote(key)} THEN ${textArray(w3FieldsOf(key))}`,
    `WHEN ${quote(key)} THEN ${textArray(w4FieldsOf(key))}`, `website_save_draft field list of ${key}`), body))
  return { w2, w3, w4 }
}

// The text of every website function at each state, keyed by name.
function bodiesOf(fns) {
  const w2 = { ...Object.fromEntries(Object.entries(fns.w2).map(([name, fn]) => [name, bodyText(fn.bodyLines)])), [HELPER]: helperBody }
  const w3 = { ...w2, [VALIDATOR]: bodyText(fns.w3[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w3[SAVE].bodyLines) }
  const w4 = { ...w3, [VALIDATOR]: bodyText(fns.w4[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w4[SAVE].bodyLines) }
  return { w3, w4, all: Object.keys(w2) }
}

// md5 of the text of the two functions W4 replaces, before (W3) and after
// (W4), keyed by signature: what the shared-stage tool expects to read
// from the database's own catalog.
export function functionTextMd5() {
  const fns = buildFunctions()
  const md5 = (fn) => crypto.createHash('md5').update(bodyText(fn.bodyLines), 'utf8').digest('hex')
  return Object.fromEntries([VALIDATOR, SAVE].map((name) => [signatures[name], { w3: md5(fns.w3[name]), w4: md5(fns.w4[name]) }]))
}

// ---- Shared SQL pieces ----

// Where a stored version uses one of the new fields (in its content or in
// one of its lists of field names).
const usesMoreField = (alias) => changedKeys.map((key) => {
  const names = `ARRAY[${keyList(moreFields[key])}]::text[]`
  return `(${alias}.doc_key = ${quote(key)} AND (${alias}.content ?| ${names}
          OR ${alias}.changed_fields && ${names}
          OR ${alias}.unconfirmed_fields && ${names}
          OR ${alias}.confirmed_fields && ${names}))`
}).join('\n       OR ')

// Where a stored version is larger than the size limit of before W4.
const aboveEarlierLimit = (alias) => Object.entries(raisedLimits)
  .map(([key, { before }]) => `(${alias}.doc_key = ${quote(key)} AND pg_catalog.octet_length(${alias}.content::text) > ${before})`)
  .join('\n       OR ')

// The field-name constraint: it lists the fields W3 added, and the fields
// W4 adds (more = true) or none of them (more = false).
const constraintState = (more) => `  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint AS c
  WHERE c.contype = 'c' AND c.connamespace = 'braunwork_private'::pg_catalog.regnamespace
    AND c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
    AND c.conname = 'website_versions_fields_check' AND c.convalidated
    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%reviews%'
${w3Later.map((name) => `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`).join('\n')}
${allMore.map((name) => `    AND pg_catalog.pg_get_constraintdef(c.oid) ${more ? '' : 'NOT '}LIKE '%''${name}''%'`).join('\n')};`

const moreList = changedKeys.map((key) => `${key}: ${moreFields[key].join(', ')}`).join('; ')
const wrap = (text, prefix) => {
  const out = []
  let line = prefix
  for (const word of text.split(' ')) {
    if (line.length + word.length + 1 > 72 && line.trim() !== '--') { out.push(line.trimEnd()); line = prefix }
    line += `${line === prefix ? '' : ' '}${word}`
  }
  out.push(line.trimEnd())
  return out.join('\n')
}
const limitList = Object.entries(raisedLimits).map(([key, { before, after }]) => `${key}: ${before} -> ${after} bytes`).join('; ')
const limitBack = Object.entries(raisedLimits).map(([key, { before }]) => `${key}: ${before} bytes again`).join('; ')

// ---- The self-test of the post-check: sample contents the new rules must
// accept or refuse. Nothing is stored. Each sample is written twice, as the
// SQL the migration runs and as the same value in JavaScript, so the unit
// test can hold the samples against the rules without a database.

const SAMPLE_PHOTO = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
const sampleSpot = Object.freeze({ image: SAMPLE_PHOTO, alt: 'A further picture', focus: 'center' })
const unusedSpot = Object.freeze({ image: '', alt: '', focus: 'center' })
const WIDE = String.fromCharCode(233)      // two bytes in the database
const WIDER = String.fromCharCode(8364)    // three bytes in the database
const copies = (spot, n) => Array.from({ length: n }, () => ({ ...spot }))
const json = (value) => {
  const text = asciiJson(value)
  if (text.includes("'") || text.includes('$')) throw new Error('a sample must not contain quotes or dollar signs')
  return `'${text}'::jsonb`
}

function sampleParts() {
  const doc = changedKeys[0]
  const spec = W4_INPUTS.specs[doc]
  if (changedKeys.length !== 1 || doc !== 'photos') throw new Error('W4: the self-test is written for new fields of Photos only')
  const shape = JSON.stringify(spec.fields.services.at(3))
  // [name, fewest entries, most entries] of every new list.
  const lists = moreFields[doc].map((name) => {
    const [type, min, max, fields] = spec.fields[name]
    if (type !== 'o' || JSON.stringify(fields) !== shape) throw new Error(`W4: ${name} is not a list of photo spots`)
    return [name, min, max]
  })
  // The fixed photo spots alone: every required list with its fewest
  // entries, each showing the built-in photo; no optional field.
  const plain = Object.fromEntries(Object.entries(spec.fields)
    .filter(([name]) => !spec.optional.includes(name))
    .map(([name, [type, min, , fields]]) => {
      if (type !== 'o' || JSON.stringify(fields) !== shape) throw new Error(`W4: ${name} is not a list of photo spots`)
      return [name, copies(unusedSpot, min)]
    }))
  const open = lists.filter(([, min]) => min === 0)
  const fixed = lists.filter(([, min, max]) => min === max && min > 0)
  if (open.length + fixed.length !== lists.length || fixed.length !== 1) throw new Error('W4: unexpected kinds of new lists')
  return { doc, lists, plain, open, fixed: fixed[0] }
}

export function selfTest() {
  const { doc, lists, plain, open, fixed } = sampleParts()
  const [firstOpen, , firstMax] = open[0]
  const [lastOpen, , lastMax] = open.at(-1)
  const [fixedName, fixedCount] = fixed
  const many = (name, n, spot = 'c_spot') => `pg_catalog.jsonb_build_object(${quote(name)},
          (SELECT pg_catalog.jsonb_agg(${spot}) FROM pg_catalog.generate_series(1, ${n})))`
  const filled = (alt) => Object.fromEntries(lists.map(([name, , max]) => [name, copies({ ...sampleSpot, alt }, max)]))
  const none = Object.fromEntries(lists.map(([name, min]) => [name, copies(unusedSpot, min)]))
  const oneUsed = [{ ...sampleSpot }, ...copies(unusedSpot, fixedCount - 1)]
  // Another document, to show that a new field belongs to Photos only, and
  // a field name that no rule knows (one past the last list of its kind).
  const other = 'services'
  if (other === doc || !pageKeys.includes(other)) throw new Error('W4: no other document for the self-test')
  const kind = firstOpen.replace(/\d+$/, '')
  const unknown = `${kind}${open.filter(([name]) => name.startsWith(kind)).length + 1}`
  if (Object.hasOwn(W4_INPUTS.specs[doc].fields, unknown)) throw new Error('W4: the unknown field of the self-test exists')
  // `js` gets the published content of the sample's own document.
  const accepted = [
    { label: 'the published photos as they are', doc, sql: 'v_photos', js: (p) => ({ ...p }) },
    { label: 'the fixed photo spots alone, without any later field', doc, sql: 'c_plain', js: () => ({ ...plain }) },
    { label: `one further picture (${firstOpen})`, doc,
      sql: `v_photos || ${json({ [firstOpen]: [sampleSpot] })}`, js: (p) => ({ ...p, [firstOpen]: [{ ...sampleSpot }] }) },
    { label: `one further picture (${lastOpen})`, doc,
      sql: `v_photos || ${json({ [lastOpen]: [sampleSpot] })}`, js: (p) => ({ ...p, [lastOpen]: [{ ...sampleSpot }] }) },
    { label: 'an entry without a photo in a list of further pictures', doc,
      sql: `v_photos || ${json({ [firstOpen]: [unusedSpot] })}`, js: (p) => ({ ...p, [firstOpen]: [{ ...unusedSpot }] }) },
    { label: 'every new list with its fewest entries, none with a photo', doc,
      sql: `v_photos || ${json(none)}`, js: (p) => ({ ...p, ...none }) },
    { label: `an uploaded photo in one place of ${fixedName}`, doc,
      sql: `v_photos || ${json({ [fixedName]: oneUsed })}`, js: (p) => ({ ...p, [fixedName]: oneUsed.map((s) => ({ ...s })) }) },
    { label: 'every new list filled to its limit', doc, sql: 'v_photos || v_full', js: (p) => ({ ...p, ...filled(sampleSpot.alt) }) },
    { label: 'a content between the earlier and the new size limit', doc, sql: 'c_plain || v_wide', js: () => ({ ...plain, ...filled(WIDE.repeat(160)) }) },
  ]
  const refused = [
    { label: `one entry too many in ${firstOpen}`, doc,
      sql: `v_photos || ${many(firstOpen, firstMax + 1)}`, js: (p) => ({ ...p, [firstOpen]: copies(sampleSpot, firstMax + 1) }) },
    { label: `one entry too many in ${lastOpen}`, doc,
      sql: `v_photos || ${many(lastOpen, lastMax + 1)}`, js: (p) => ({ ...p, [lastOpen]: copies(sampleSpot, lastMax + 1) }) },
    { label: `one place too few in ${fixedName}`, doc,
      sql: `v_photos || ${many(fixedName, fixedCount - 1, 'c_unused')}`, js: (p) => ({ ...p, [fixedName]: copies(unusedSpot, fixedCount - 1) }) },
    { label: `one place too many in ${fixedName}`, doc,
      sql: `v_photos || ${many(fixedName, fixedCount + 1, 'c_unused')}`, js: (p) => ({ ...p, [fixedName]: copies(unusedSpot, fixedCount + 1) }) },
    { label: 'a further picture with a wrong key', doc,
      sql: `v_photos || ${json({ [firstOpen]: [{ image: '', alt: '', position: 'center' }] })}`,
      js: (p) => ({ ...p, [firstOpen]: [{ image: '', alt: '', position: 'center' }] }) },
    { label: 'a further picture with a key missing', doc,
      sql: `v_photos || ${json({ [firstOpen]: [{ image: '', alt: '' }] })}`, js: (p) => ({ ...p, [firstOpen]: [{ image: '', alt: '' }] }) },
    { label: 'a further picture with a key too many', doc,
      sql: `v_photos || ${json({ [firstOpen]: [{ ...unusedSpot, caption: '' }] })}`, js: (p) => ({ ...p, [firstOpen]: [{ ...unusedSpot, caption: '' }] }) },
    { label: 'a further picture that is not an uploaded photo', doc,
      sql: `v_photos || ${json({ [lastOpen]: [{ ...unusedSpot, image: 'photo.jpg' }] })}`,
      js: (p) => ({ ...p, [lastOpen]: [{ ...unusedSpot, image: 'photo.jpg' }] }) },
    { label: 'a further picture with an unknown framing', doc,
      sql: `v_photos || ${json({ [lastOpen]: [{ ...sampleSpot, focus: 'middle' }] })}`,
      js: (p) => ({ ...p, [lastOpen]: [{ ...sampleSpot, focus: 'middle' }] }) },
    { label: 'a description of 161 characters', doc,
      sql: `v_photos || pg_catalog.jsonb_build_object(${quote(firstOpen)}, pg_catalog.jsonb_build_array(
          c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat('a', 161))))`,
      js: (p) => ({ ...p, [firstOpen]: [{ ...sampleSpot, alt: 'a'.repeat(161) }] }) },
    { label: 'further pictures that are not a list', doc,
      sql: `v_photos || ${json({ [firstOpen]: {} })}`, js: (p) => ({ ...p, [firstOpen]: {} }) },
    { label: 'a further picture that is not an object', doc,
      sql: `v_photos || ${json({ [firstOpen]: [SAMPLE_PHOTO] })}`, js: (p) => ({ ...p, [firstOpen]: [SAMPLE_PHOTO] }) },
    { label: `an unknown field (${unknown})`, doc,
      sql: `v_photos || ${json({ [unknown]: [] })}`, js: (p) => ({ ...p, [unknown]: [] }) },
    { label: 'a required field missing', doc,
      sql: "v_photos - 'services'", js: (p) => Object.fromEntries(Object.entries(p).filter(([name]) => name !== 'services')) },
    { label: 'a content above the new size limit', doc, sql: 'c_plain || v_over', js: () => ({ ...plain, ...filled(WIDER.repeat(160)) }) },
    { label: 'a new field in another document', doc: other,
      sql: `v_other || ${json({ [firstOpen]: [] })}`, js: (p) => ({ ...p, [firstOpen]: [] }) },
    { label: 'markup in a page text', doc: 'process',
      sql: `pg_catalog.jsonb_set(${publishedOf('process')}, '{heading}', '"<b>x</b>"'::jsonb)`,
      js: (p) => ({ ...p, heading: '<b>x</b>' }) },
  ]
  // The SQL that declares and fills the values the samples use.
  const declare = `  -- Values for the self-test below (nothing is stored): one further
  -- picture, an unused photo spot, and the fixed photo spots alone.
  c_spot    CONSTANT jsonb := ${json(sampleSpot)};
  c_unused  CONSTANT jsonb := ${json(unusedSpot)};
  c_plain   CONSTANT jsonb := ${json(plain)};
  v_photos  jsonb;
  v_other   jsonb;
  v_full    jsonb;
  v_wide    jsonb;
  v_over    jsonb;`
  const fill = `  v_photos := ${publishedOf(doc)};
  v_other := ${publishedOf(other)};
  -- Every new list filled to its limit: with a short description, with a
  -- description of 160 two-byte characters, and with 160 three-byte ones.
  SELECT
    pg_catalog.jsonb_object_agg(f.name, (SELECT pg_catalog.jsonb_agg(c_spot) FROM pg_catalog.generate_series(1, f.n))),
    pg_catalog.jsonb_object_agg(f.name, (SELECT pg_catalog.jsonb_agg(
      c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat(pg_catalog.chr(${WIDE.charCodeAt(0)}), 160)))
      FROM pg_catalog.generate_series(1, f.n))),
    pg_catalog.jsonb_object_agg(f.name, (SELECT pg_catalog.jsonb_agg(
      c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat(pg_catalog.chr(${WIDER.charCodeAt(0)}), 160)))
      FROM pg_catalog.generate_series(1, f.n)))
  INTO v_full, v_wide, v_over
  FROM (VALUES
${lists.map(([name, , max]) => `    (${quote(name)}, ${max})`).join(',\n')}
  ) AS f(name, n);
  -- The two size samples must have the sizes they are meant to have.
  IF pg_catalog.octet_length((c_plain || v_wide)::text) NOT BETWEEN ${raisedLimits[doc].before + 1} AND ${raisedLimits[doc].after}
     OR pg_catalog.octet_length((c_plain || v_over)::text) <= ${raisedLimits[doc].after} THEN
    v_problems := v_problems || 'a size sample of the self-test does not have its intended size'::text;
  END IF;`
  const rows = (list) => list.map((s) => `      (${quote(s.label)}, ${quote(s.doc)},\n        ${s.sql})`).join(',\n')
  return { accepted, refused, sql: { declare, fill, accepted: rows(accepted), refused: rows(refused) } }
}

// ---- The migration ----

function buildMigration(fns) {
  const bodies = bodiesOf(fns)
  const test = selfTest()
  return `-- =====================================================================
-- PROPOSED / NOT APPROVED for the shared database.
-- Do not run this file against the shared database until the project
-- owner has approved it. Generated by tools/website-sql/build-w4.mjs; do
-- not edit by hand (change the generator or its sources and rebuild).
--
-- W4: further pictures for the services and the materials. The Photos
-- document of the Website CMS gets more fields, after W3
-- (${W3_FILE}, which must be applied first):
${wrap(moreList, '--   ')}
-- (a list of further pictures per service tile and per material
-- close-up, and one photo spot per further service).
--
-- The new fields are OPTIONAL. Content stored before them stays valid as
-- it is, so NO STORED ROW IS CHANGED: no seed, no update, no delete. The
-- website shows nothing further where a field is missing.
--
-- What changes:
--   1. The CHECK constraint website_versions_fields_check (allowed field
--      names of a version) also lists the new names.
--   2. braunwork_private.website_validate_content: the embedded page rules
--      get the new fields, and the size limit of the document that gets
--      them rises (${limitList}). That limit is
--      nowhere else in the database. Everything else in the function is
--      the W3 text: a field listed as optional may be missing and is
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
-- ROLLBACK. Rollback: ${W4_ROLLBACK_FILE}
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
     OR pg_catalog.to_regprocedure(${quote(signatures[HELPER])}) IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint AS c
                    WHERE c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
                      AND c.conname = 'website_versions_fields_check'
                      AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${w3Later.at(-1)}''%') THEN
    RAISE EXCEPTION 'W4 preflight failed: W3 is not applied.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint AS c
             WHERE c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
               AND c.conname = 'website_versions_fields_check'
               AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${allMore[0]}''%') THEN
    RAISE EXCEPTION 'W4 preflight failed: W4 is already applied.';
  END IF;
  IF (SELECT pg_catalog.array_agg(d.doc_key ORDER BY d.doc_key) FROM braunwork_private.website_documents AS d)
     IS DISTINCT FROM (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.unnest(ARRAY[${keyList(ALL_KEYS)}]::text[]) AS k) THEN
    v_problems := v_problems || 'website_documents does not hold exactly the nine documents'::text;
  END IF;
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W3 one'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM braunwork_private.website_document_versions AS v
             WHERE ${usesMoreField('v')}) THEN
    v_problems := v_problems || 'a stored version already uses a new field'::text;
  END IF;

  -- Every website function must be exactly the generated W3 function
  -- (two of them have the W3 text, the others still their W2 text).
${functionCheck('generated W3', bodies.all, bodies.w3)}

  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W4 preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

-- Fingerprints of what must not change (compared again in the post-checks).
${fingerprintSql('braunwork.w4')}

-- =====================================================================
-- 1. Allowed field names (CHECK constraint): the new names are added
-- =====================================================================
${fieldsConstraintSql(w4FieldsOf)}

-- =====================================================================
-- 2. Content rules: the validator (owned by postgres)
-- =====================================================================
${statement(fns.w4[VALIDATOR])}

-- =====================================================================
-- 3. website_save_draft: the W3 text with the longer field list. Replaced
--    while acting as its owner role (temporary SET-only membership and
--    temporary CREATE on schema public, both removed again below).
-- =====================================================================
${tempAccessStart('braunwork.w4')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w4[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w4')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT). Any mismatch aborts the transaction.
-- =====================================================================
${fingerprintSql('braunwork.w4')}

DO $postcheck$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_n        integer;
  v_item     record;
  v_doc      record;
  v_failed   boolean;
${test.sql.declare}
BEGIN
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'not running as postgres at the end'::text;
  END IF;
${roleCheck}
${tableCheck}
${triggerCheck}

  -- Functions: owner, SECURITY DEFINER flag, volatility, search_path, text.
  -- Two have the generated W4 text; the others still have their text.
${functionCheck('expected', bodies.all, bodies.w4)}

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

${test.sql.fill}

  -- The rules accept the new fields, and content without them ...
  FOR v_doc IN
    SELECT * FROM (VALUES
${test.sql.accepted}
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
${test.sql.refused}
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
    RAISE EXCEPTION 'W4 post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
`
}

// ---- The rollback ----

function buildRollback(fns) {
  const bodies = bodiesOf(fns)
  return `-- =====================================================================
-- PROPOSED / NOT APPROVED for the shared database.
-- Rollback of ${W4_FILE}. Generated by
-- tools/website-sql/build-w4.mjs; do not edit by hand.
--
-- Puts the rules back to the W3 state: the W3 field-name constraint, the
-- W3 text of website_validate_content (with the earlier size limit,
-- ${limitBack}) and of website_save_draft.
--
-- It changes and deletes NO stored row. That is why it REFUSES to run
-- while any stored version uses a new field, or is larger than the
-- earlier size limit: the version history cannot be changed, and the W3
-- rules would not accept such a version. Before the first save of a new
-- field it runs; after it, the way back is a new, reviewed migration.
-- The new fields:
${wrap(moreList, '--   ')}
--
-- Run the backend and website of before W4 afterwards (the newer ones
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
  v_big      integer;
  v_item     record;
BEGIN
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'must run as postgres'::text;
  END IF;
  IF pg_catalog.to_regclass('braunwork_private.website_document_versions') IS NULL
     OR pg_catalog.to_regprocedure(${quote(signatures[HELPER])}) IS NULL THEN
    RAISE EXCEPTION 'W4 rollback preflight failed: W3 is not applied.';
  END IF;
${constraintState(true)}
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'W4 rollback preflight failed: W4 is not applied.';
  END IF;
  SELECT count(*) INTO v_n FROM braunwork_private.website_document_versions AS v
  WHERE ${usesMoreField('v')};
  SELECT count(*) INTO v_big FROM braunwork_private.website_document_versions AS v
  WHERE ${aboveEarlierLimit('v')};
  IF v_n > 0 OR v_big > 0 THEN
    RAISE EXCEPTION 'W4 rollback refused: % stored version(s) use a new field, % are larger than the earlier size limit. Nothing was changed.', v_n, v_big;
  END IF;
  -- Only the expected functions are replaced.
${functionCheck('expected', bodies.all, bodies.w4)}
  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W4 rollback preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

${fingerprintSql('braunwork.w4rb')}

-- =====================================================================
-- 1. The W3 field-name constraint
-- =====================================================================
${fieldsConstraintSql(w3FieldsOf)}

-- =====================================================================
-- 2. The W3 validator
-- =====================================================================
${statement(fns.w3[VALIDATOR])}

-- =====================================================================
-- 3. The W3 text of website_save_draft, acting as its owner role
-- =====================================================================
${tempAccessStart('braunwork.w4rb')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w3[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w4rb')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT)
-- =====================================================================
${fingerprintSql('braunwork.w4rb')}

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
${functionCheck('generated W3', bodies.all, bodies.w3)}
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W3 one'::text;
  END IF;
  FOR v_doc IN
    SELECT v.id, v.doc_key, v.content FROM braunwork_private.website_document_versions AS v
  LOOP
    BEGIN
      PERFORM braunwork_private.website_validate_content(v_doc.doc_key, v_doc.content);
    EXCEPTION WHEN OTHERS THEN
      v_problems := v_problems || ('a stored version fails the W3 rules: ' || v_doc.doc_key || ' ' || v_doc.id);
    END;
  END LOOP;
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W4 rollback post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
`
}

export function build() {
  requireCompatible()
  const fns = buildFunctions()
  const files = { [W4_FILE]: buildMigration(fns), [W4_ROLLBACK_FILE]: buildRollback(fns) }
  for (const [name, text] of Object.entries(files)) {
    // Plain ASCII, LF only, and exactly one COMMIT: the last line.
    // eslint-disable-next-line no-control-regex
    if (/[^\x09\x0a\x20-\x7e]/.test(text)) throw new Error(`${name}: not plain ASCII`)
    const commits = text.split('\n').filter((line) => /^COMMIT\b/.test(line))
    if (commits.length !== 1 || !text.endsWith('COMMIT;   -- ROLLBACK; for a dry run\n')) throw new Error(`${name}: COMMIT line not as expected`)
  }
  return { files, functions: fns }
}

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
