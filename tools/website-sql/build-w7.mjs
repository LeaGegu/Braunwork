// Builds the W7 migration and its rollback: the video reviews of the
// Reviews section, one optional field in the Photos document of the Website
// CMS (reviews_videos: up to six entries, each an uploaded video, who
// speaks, one short line under the name and one line said in the video).
//
// The new field is OPTIONAL: content that was stored before it stays valid
// as it is, so W7 changes no stored row. No size limit changes and no list
// gets more room. It only widens the rules, the same three things W3 to W6
// widened:
//
//   1. the CHECK constraint that lists the allowed field names;
//   2. braunwork_private.website_validate_content (new embedded rules);
//   3. public.website_save_draft (the longer list of field names of Photos).
//
// Sources, so that nothing is retyped by hand:
//   - the generated W6 functions (build-w6.mjs, which builds on the W5, W4,
//     W3 and W2 generators), changed only by the substitutions below; the
//     rollback puts the W6 text back unchanged;
//   - tools/website-sql/w7-inputs.json: the rules as W7 embeds them (taken
//     from shared/websiteContentSpec.js on 2026-12-28). Once W7 is applied
//     that file is final, like w2- to w6-inputs.json.
//
// Usage:  node tools/website-sql/build-w7.mjs          (writes both files)
//         node tools/website-sql/build-w7.mjs --check  (exit 1 if a file differs)
// The unit test (node --test tools/website-sql/) runs the same check.
// This program never connects to a database.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { jsonbTextLength } from '../../shared/websiteContentSpec.js'
import {
  ALL_KEYS, HELPER, REPO, VALIDATOR, W1_FIELDS, asciiJson, bodyText, functionCheck, helperBody, keyList, mapBody,
  quote, replaceOnce, roleCheck, signatures, statement, tableCheck, textArray, triggerCheck,
} from './build-w2.mjs'
import { EDITOR, SAVE, fieldsConstraintSql, fingerprintSql, publishedOf, tempAccessEnd, tempAccessStart } from './build-w3.mjs'
import { W6_FILE, W6_INPUTS, build as buildW6 } from './build-w6.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const W7_INPUTS = JSON.parse(fs.readFileSync(path.join(HERE, 'w7-inputs.json'), 'utf8'))
export const W7_FILE = 'backend/sql/w7_website_review_videos.sql'
export const W7_ROLLBACK_FILE = 'backend/sql/w7_website_review_videos_rollback.sql'
export { W6_FILE }

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const pageKeys = W7_INPUTS.pageKeys
const sorted = (fields) => Object.keys(fields).sort()
const w6FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W6_INPUTS.specs[key].fields)
const w7FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W7_INPUTS.specs[key].fields)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// The documents that get fields, with the names of those fields (in the
// order of the rules file).
export const addedFields = Object.fromEntries(pageKeys
  .map((key) => [key, Object.keys(W7_INPUTS.specs[key].fields).filter((name) => !Object.hasOwn(W6_INPUTS.specs[key].fields, name))])
  .filter(([, names]) => names.length > 0))
const changedKeys = Object.keys(addedFields)
const allAdded = Object.values(addedFields).flat()
// The fields W3 to W6 added: the constraint of the W6 state lists them.
const earlierAdded = pageKeys.flatMap((key) => W6_INPUTS.specs[key].optional)

// What W7 may be built on: the same documents as W6, every W6 field with
// its W6 rule (no list with more room), every optional field still
// optional, every size limit as in W6. The only difference: added fields,
// each of them optional.
function requireCompatible() {
  if (!same(pageKeys, W6_INPUTS.pageKeys)) throw new Error('W7: the page documents differ from W6')
  for (const key of pageKeys) {
    const before = W6_INPUTS.specs[key]
    const after = W7_INPUTS.specs[key]
    if (after.maxBytes !== before.maxBytes) throw new Error(`W7: the size limit of ${key} differs from W6 (W7 changes no size limit)`)
    for (const [name, rule] of Object.entries(before.fields)) {
      if (!same(after.fields[name], rule)) throw new Error(`W7: rule of ${key}.${name} differs from W6`)
    }
    const added = Object.keys(after.fields).filter((name) => !Object.hasOwn(before.fields, name))
    if (!same(after.optional, [...before.optional, ...added])) {
      throw new Error(`W7: the optional fields of ${key} must be those of W6 followed by exactly the added fields`)
    }
  }
  if (changedKeys.length === 0) throw new Error('W7: nothing to add')
}

// The page rules as the database reads them: per document its size limit,
// its fields and, where there are any, the names of the optional fields.
export function pagesSpecJson() {
  return Object.fromEntries(pageKeys.map((key) => [key, {
    max_bytes: W7_INPUTS.specs[key].maxBytes,
    fields: W7_INPUTS.specs[key].fields,
    ...(W7_INPUTS.specs[key].optional.length > 0 ? { optional: W7_INPUTS.specs[key].optional } : {}),
  }]))
}

// w2: every website function as W2 created it; w3 to w7: the two functions
// that W3, W4, W5, W6 and W7 replace, with the text of that state.
function buildFunctions() {
  const { functions } = buildW6()
  const { w2, w3, w4, w5, w6 } = functions
  const pages = asciiJson(pagesSpecJson())
  if (pages.includes("'") || pages.includes('$')) throw new Error('page rules must not contain quotes or dollar signs')
  const w7 = {}
  // The validator: only the embedded rules. How an optional field is
  // treated is W3's text, word for word; how the size limit is checked is
  // W2's text, word for word (it reads max_bytes from these rules).
  w7[VALIDATOR] = mapBody(w6[VALIDATOR], (body) => {
    const constant = body.split('\n').filter((line) => line.startsWith('  c_pages CONSTANT jsonb := '))
    if (constant.length !== 1) throw new Error('W6 validator: expected one c_pages line')
    return replaceOnce(body, constant[0], `  c_pages CONSTANT jsonb := '${pages}'::jsonb;`, 'validator constant')
  })
  w7[SAVE] = mapBody(w6[SAVE], (body) => changedKeys.reduce((text, key) => replaceOnce(text,
    `WHEN ${quote(key)} THEN ${textArray(w6FieldsOf(key))}`,
    `WHEN ${quote(key)} THEN ${textArray(w7FieldsOf(key))}`, `website_save_draft field list of ${key}`), body))
  return { w2, w3, w4, w5, w6, w7 }
}

// The text of every website function at each state, keyed by name.
function bodiesOf(fns) {
  const w2 = { ...Object.fromEntries(Object.entries(fns.w2).map(([name, fn]) => [name, bodyText(fn.bodyLines)])), [HELPER]: helperBody }
  const w6 = { ...w2, [VALIDATOR]: bodyText(fns.w6[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w6[SAVE].bodyLines) }
  const w7 = { ...w6, [VALIDATOR]: bodyText(fns.w7[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w7[SAVE].bodyLines) }
  return { w6, w7, all: Object.keys(w2) }
}

// md5 of the text of the two functions W7 replaces, before (W6) and after
// (W7), keyed by signature: what the shared-stage tool expects to read
// from the database's own catalog.
export function functionTextMd5() {
  const fns = buildFunctions()
  const md5 = (fn) => crypto.createHash('md5').update(bodyText(fn.bodyLines), 'utf8').digest('hex')
  return Object.fromEntries([VALIDATOR, SAVE].map((name) => [signatures[name], { w6: md5(fns.w6[name]), w7: md5(fns.w7[name]) }]))
}

// ---- Shared SQL pieces ----

// Where a stored version uses one of the new fields (in its content or in
// one of its lists of field names).
const usesAddedField = (alias) => changedKeys.map((key) => {
  const names = `ARRAY[${keyList(addedFields[key])}]::text[]`
  return `(${alias}.doc_key = ${quote(key)} AND (${alias}.content ?| ${names}
          OR ${alias}.changed_fields && ${names}
          OR ${alias}.unconfirmed_fields && ${names}
          OR ${alias}.confirmed_fields && ${names}))`
}).join('\n       OR ')

// The field-name constraint: it lists every field W3 to W6 added, and the
// fields W7 adds (added = true) or none of them (added = false).
const constraintState = (added) => `  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint AS c
  WHERE c.contype = 'c' AND c.connamespace = 'braunwork_private'::pg_catalog.regnamespace
    AND c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
    AND c.conname = 'website_versions_fields_check' AND c.convalidated
    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%reviews%'
${earlierAdded.map((name) => `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`).join('\n')}
${allAdded.map((name) => `    AND pg_catalog.pg_get_constraintdef(c.oid) ${added ? '' : 'NOT '}LIKE '%''${name}''%'`).join('\n')};`

const addedList = changedKeys.map((key) => `${key}: ${addedFields[key].join(', ')}`).join('; ')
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

// ---- The self-test of the post-check: sample contents the new rules must
// accept or refuse. Nothing is stored. Each sample is written twice, as the
// SQL the migration runs and as the same value in JavaScript, so the unit
// test can hold the samples against the rules without a database. The
// samples that build on published content add little to it (a few short
// entries), so a published document near its size limit cannot make them
// fail.

// A made-up ID that belongs to no photo and no video (the one W3 to W6 use).
const SAMPLE_ID = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
const sampleSpot = Object.freeze({ image: SAMPLE_ID, alt: 'A sample picture', focus: 'center' })
const unusedSpot = Object.freeze({ image: '', alt: '', focus: 'center' })
const sampleVideo = Object.freeze({ video: SAMPLE_ID, alt: 'A sample video', caption: 'On site' })
const noVideo = Object.freeze({ video: '', alt: '', caption: '' })
const sampleReview = Object.freeze({ video: SAMPLE_ID, name: 'A sample client', detail: 'A sample project', quote: 'A sample line said in the video.' })
const WIDER = String.fromCharCode(8364)    // three bytes in the database
const copies = (value, n) => Array.from({ length: n }, () => structuredClone(value))
const json = (value) => {
  const text = asciiJson(value)
  if (text.includes("'") || text.includes('$')) throw new Error('a sample must not contain quotes or dollar signs')
  return `'${text}'::jsonb`
}
const without = (content, name) => Object.fromEntries(Object.entries(content).filter(([key]) => key !== name))

// The shapes the samples are written for, checked against the W7 rules.
function sampleParts() {
  if (!same(addedFields, { photos: ['reviews_videos'] })) throw new Error('W7: the self-test is written for photos.reviews_videos')
  const photos = W7_INPUTS.specs.photos
  const [rType, rMin, rMax, rFields] = photos.fields.reviews_videos
  if (rType !== 'o' || rMin !== 0 || !same(Object.keys(rFields), ['video', 'name', 'detail', 'quote']) || !same(rFields.video, ['i'])
      || rFields.name[0] !== 's' || rFields.name[1] !== 1 || rFields.detail[0] !== 's' || rFields.detail[1] !== 0
      || rFields.quote[0] !== 's' || rFields.quote[1] !== 0) {
    throw new Error('W7: reviews_videos is not an open list of { video, name, detail, quote } with only the name required')
  }
  const spotShape = photos.fields.services[3]
  const videoShape = photos.fields.home_video[3]
  // The fixed photo spots alone: every required list with its fewest
  // entries, each showing the built-in photo; no optional field.
  const plain = Object.fromEntries(Object.entries(photos.fields)
    .filter(([name]) => !photos.optional.includes(name))
    .map(([name, [type, min, , fields]]) => {
      if (type !== 'o' || !same(fields, spotShape)) throw new Error(`W7: ${name} is not a list of photo spots`)
      return [name, copies(unusedSpot, min)]
    }))
  // Every Photos field with its most entries: [name, entries, kind of entry].
  const lists = Object.entries(photos.fields).map(([name, [type, , max, fields]]) => {
    const kind = same(fields, spotShape) ? 'photo' : same(fields, videoShape) ? 'video' : same(fields, rFields) ? 'review' : null
    if (type !== 'o' || kind === null) throw new Error(`W7: ${name} is neither photo spots, video spots nor video reviews`)
    return [name, max, kind]
  })
  return {
    reviewMax: rMax, nameMax: rFields.name[2], detailMax: rFields.detail[2], quoteMax: rFields.quote[2], plain, lists,
    altMax: spotShape.alt[2], videoAltMax: videoShape.alt[2], captionMax: videoShape.caption[2], maxBytes: photos.maxBytes,
  }
}

export function selfTest() {
  const parts = sampleParts()
  const { reviewMax, nameMax, detailMax, quoteMax, plain, lists, altMax, videoAltMax, captionMax, maxBytes } = parts
  const many = (name, n, entry) => `pg_catalog.jsonb_build_object(${quote(name)},
          (SELECT pg_catalog.jsonb_agg(${entry}) FROM pg_catalog.generate_series(1, ${n})))`
  const reviews = (...entries) => ({ reviews_videos: entries })
  const nameOnly = { video: SAMPLE_ID, name: 'A sample client', detail: '', quote: '' }
  const notShown = { video: '', name: 'A sample client', detail: '', quote: '' }
  const longest = { video: SAMPLE_ID, name: 'n'.repeat(nameMax), detail: 'd'.repeat(detailMax), quote: 'q'.repeat(quoteMax) }
  // Every field W3 to W6 added to Photos with its fewest entries, none in use.
  const earlierPhotos = Object.fromEntries(W6_INPUTS.specs.photos.optional.map((name) => {
    const [, min, , fields] = W7_INPUTS.specs.photos.fields[name]
    return [name, copies(Object.hasOwn(fields, 'video') ? noVideo : unusedSpot, min)]
  }))
  // The fullest Photos content: every place of every list used, every text
  // at its longest; in plain letters (it must fit) and in three-byte
  // letters (it must not).
  const fullest = (letter) => Object.fromEntries(lists.map(([name, n, kind]) => [name, Array.from({ length: n }, () => (kind === 'video'
    ? { video: SAMPLE_ID, alt: letter.repeat(videoAltMax), caption: letter.repeat(captionMax) }
    : kind === 'review'
      ? { video: SAMPLE_ID, name: letter.repeat(nameMax), detail: letter.repeat(detailMax), quote: letter.repeat(quoteMax) }
      : { image: SAMPLE_ID, alt: letter.repeat(altMax), focus: 'center' }))]))
  // The sizes the two size samples are meant to have, checked here in
  // JavaScript and again in the database.
  const sizes = { fullest: jsonbTextLength(fullest('a')), over: jsonbTextLength(fullest(WIDER)) }
  if (sizes.fullest > maxBytes || sizes.over <= maxBytes) throw new Error(`W7: a size sample does not have its intended size (${JSON.stringify(sizes)})`)
  const unknown = 'reviews_videos_2'
  if (Object.hasOwn(W7_INPUTS.specs.photos.fields, unknown)) throw new Error('W7: the unknown field of the self-test exists')

  // `js` gets the published content of the sample's own document.
  const sample = (label, doc, value, base = 'v_photos') => ({ label, doc, sql: `${base} || ${json(value)}`, js: (p) => ({ ...p, ...structuredClone(value) }) })
  const accepted = [
    { label: 'the published photos as they are', doc: 'photos', sql: 'v_photos', js: (p) => ({ ...p }) },
    { label: 'the fixed photo spots alone, without any later field', doc: 'photos', sql: 'c_plain', js: () => structuredClone(plain) },
    sample('photos: no video review', 'photos', reviews()),
    sample('photos: one video review', 'photos', reviews(sampleReview)),
    sample('photos: a video review with a name only (no line under it, no quote)', 'photos', reviews(nameOnly)),
    sample('photos: an entry without a video', 'photos', reviews(notShown)),
    { label: `photos: every place for a video review used (${reviewMax})`, doc: 'photos',
      sql: `v_photos || ${many('reviews_videos', reviewMax, 'c_review')}`, js: (p) => ({ ...p, reviews_videos: copies(sampleReview, reviewMax) }) },
    sample(`photos: a video review with every text at its longest (${nameMax}, ${detailMax} and ${quoteMax} characters)`, 'photos', reviews(longest)),
    { label: 'photos: the new field next to every earlier one, all at their fewest', doc: 'photos',
      sql: `c_plain || ${json({ ...earlierPhotos, ...reviews() })}`,
      js: () => ({ ...structuredClone(plain), ...structuredClone(earlierPhotos), ...reviews() }) },
    { label: 'the fullest Photos content, every text at its longest in plain letters', doc: 'photos', sql: 'v_fullest', js: () => fullest('a') },
  ]
  const refused = [
    { label: 'photos: one video review too many', doc: 'photos',
      sql: `v_photos || ${many('reviews_videos', reviewMax + 1, 'c_review')}`, js: (p) => ({ ...p, reviews_videos: copies(sampleReview, reviewMax + 1) }) },
    sample('photos: a video review without a name', 'photos', reviews({ ...sampleReview, name: '' })),
    sample(`photos: a name of ${nameMax + 1} characters`, 'photos', reviews({ ...sampleReview, name: 'n'.repeat(nameMax + 1) })),
    sample(`photos: a line under the name of ${detailMax + 1} characters`, 'photos', reviews({ ...sampleReview, detail: 'd'.repeat(detailMax + 1) })),
    sample(`photos: a quote of ${quoteMax + 1} characters`, 'photos', reviews({ ...sampleReview, quote: 'q'.repeat(quoteMax + 1) })),
    sample('photos: a quote on two lines', 'photos', reviews({ ...sampleReview, quote: 'Two\nlines' })),
    sample('photos: a name with a space at the end', 'photos', reviews({ ...sampleReview, name: 'A sample client ' })),
    sample('photos: a quote with markup', 'photos', reviews({ ...sampleReview, quote: 'a <b> tag' })),
    sample('photos: a video review whose video is not an uploaded one', 'photos', reviews({ ...sampleReview, video: 'review.mp4' })),
    sample('photos: a video review with a key missing', 'photos', reviews(without(sampleReview, 'detail'))),
    sample('photos: a video review with a key too many', 'photos', reviews({ ...sampleReview, caption: '' })),
    sample('photos: a video spot in place of a video review', 'photos', reviews(sampleVideo)),
    sample('photos: a photo spot in place of a video review', 'photos', reviews(sampleSpot)),
    sample('photos: a name that is not text', 'photos', reviews({ ...sampleReview, name: 1 })),
    sample('photos: video reviews that are not a list', 'photos', { reviews_videos: {} }),
    sample('photos: a video review that is not an object', 'photos', reviews('A sample client')),
    sample(`photos: an unknown field (${unknown})`, 'photos', { [unknown]: [] }),
    { label: 'photos: a required field missing', doc: 'photos', sql: "v_photos - 'reviews'", js: (p) => without(p, 'reviews') },
    { label: 'the fullest Photos content in three-byte letters, above the size limit', doc: 'photos', sql: 'v_over', js: () => fullest(WIDER) },
    sample('the video reviews in the Reviews text', 'reviews', reviews(), 'v_reviews'),
    sample('a video review among the written reviews', 'reviews', { reviews: [sampleReview] }, 'v_reviews'),
    sample('the video reviews in the Process text', 'process', reviews(), 'v_process'),
    { label: 'markup in a page text', doc: 'process',
      sql: `pg_catalog.jsonb_set(v_process, '{heading}', '"<b>x</b>"'::jsonb)`, js: (p) => ({ ...p, heading: '<b>x</b>' }) },
  ]
  // The SQL that declares and fills the values the samples use.
  const declare = `  -- Values for the self-test below (nothing is stored): one picture, one
  -- video review, the fixed photo spots alone, and the published documents
  -- the samples change.
  c_spot    CONSTANT jsonb := ${json(sampleSpot)};
  c_review  CONSTANT jsonb := ${json(sampleReview)};
  c_plain   CONSTANT jsonb := ${json(plain)};
  v_photos  jsonb;
  v_reviews jsonb;
  v_process jsonb;
  v_fullest jsonb;
  v_over    jsonb;`
  const letters = (letter) => `pg_catalog.jsonb_object_agg(f.name, (SELECT pg_catalog.jsonb_agg(s.entry) FROM (SELECT CASE f.kind
      WHEN 'video' THEN pg_catalog.jsonb_build_object('video', ${quote(SAMPLE_ID)}, 'alt', pg_catalog.repeat(${letter}, ${videoAltMax}), 'caption', pg_catalog.repeat(${letter}, ${captionMax}))
      WHEN 'review' THEN pg_catalog.jsonb_build_object('video', ${quote(SAMPLE_ID)}, 'name', pg_catalog.repeat(${letter}, ${nameMax}), 'detail', pg_catalog.repeat(${letter}, ${detailMax}), 'quote', pg_catalog.repeat(${letter}, ${quoteMax}))
      ELSE c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat(${letter}, ${altMax})) END AS entry
      FROM pg_catalog.generate_series(1, f.n)) AS s))`
  const fill = `  v_photos := ${publishedOf('photos')};
  v_reviews := ${publishedOf('reviews')};
  v_process := ${publishedOf('process')};
  -- The fullest Photos content: every place of every list used, every text
  -- at its longest, in plain letters and in three-byte letters.
  SELECT
    ${letters("'a'")},
    ${letters(`pg_catalog.chr(${WIDER.charCodeAt(0)})`)}
  INTO v_fullest, v_over
  FROM (VALUES
${lists.map(([name, n, kind]) => `    (${quote(name)}, ${n}, ${quote(kind)})`).join(',\n')}
  ) AS f(name, n, kind);
  -- The two size samples must have the sizes they are meant to have.
  IF pg_catalog.octet_length(v_fullest::text) > ${maxBytes}
     OR pg_catalog.octet_length(v_over::text) <= ${maxBytes} THEN
    v_problems := v_problems || 'a size sample of the self-test does not have its intended size'::text;
  END IF;`
  const rows = (list) => list.map((s) => `      (${quote(s.label)}, ${quote(s.doc)},\n        ${s.sql})`).join(',\n')
  return { accepted, refused, parts, sizes, sql: { declare, fill, accepted: rows(accepted), refused: rows(refused) } }
}

// ---- The migration ----

function buildMigration(fns) {
  const bodies = bodiesOf(fns)
  const test = selfTest()
  const { reviewMax, nameMax, detailMax, quoteMax } = test.parts
  return `-- =====================================================================
-- PROPOSED / NOT APPROVED for the shared database.
-- Do not run this file against the shared database until the project
-- owner has approved it. Generated by tools/website-sql/build-w7.mjs; do
-- not edit by hand (change the generator or its sources and rebuild).
--
-- W7: the video reviews of the Reviews section. After W6
-- (${W6_FILE}, which must be applied first), one
-- page document of the Website CMS gets one more field:
${wrap(addedList, '--   ')}
-- (up to ${reviewMax} video reviews; each entry names an uploaded video, who speaks
-- (1 to ${nameMax} characters), one short line under the name (up to ${detailMax}) and
-- one line said in the video (up to ${quoteMax}); an entry without a video is not
-- shown).
--
-- The new field is OPTIONAL. Content stored before it stays valid as it
-- is, so NO STORED ROW IS CHANGED: no seed, no update, no delete. The
-- website fills a missing field in itself (no video review).
--
-- What changes:
--   1. The CHECK constraint website_versions_fields_check (allowed field
--      names of a version) also lists the new name.
--   2. braunwork_private.website_validate_content: the embedded page rules
--      get the new field. No size limit changes and no list gets more
--      room. Everything else in the function is the W6 text: a field
--      listed as optional may be missing and is checked like every other
--      field when present. Contact and Footer rules and the helper
--      website_validate_fields are unchanged.
--   3. public.website_save_draft: only its list of field names of Photos
--      is longer. Owner and grants are kept (CREATE OR REPLACE, acting as
--      the owner role through a temporary membership that is removed again
--      in this transaction).
--
-- What does not change: every stored row, the documents, the other
-- functions, roles, memberships, table grants, policies, triggers. The
-- post-checks compare fingerprints taken before the change.
--
-- Run as postgres, in ONE psql session, with -v ON_ERROR_STOP=1, never
-- through \`supabase db push\`. Dry run: replace the final COMMIT with
-- ROLLBACK. Rollback: ${W7_ROLLBACK_FILE}
-- (possible only while no stored version uses the new field).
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
                      AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${earlierAdded.at(-1)}''%') THEN
    RAISE EXCEPTION 'W7 preflight failed: W6 is not applied.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint AS c
             WHERE c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
               AND c.conname = 'website_versions_fields_check'
               AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${allAdded[0]}''%') THEN
    RAISE EXCEPTION 'W7 preflight failed: W7 is already applied.';
  END IF;
  IF (SELECT pg_catalog.array_agg(d.doc_key ORDER BY d.doc_key) FROM braunwork_private.website_documents AS d)
     IS DISTINCT FROM (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.unnest(ARRAY[${keyList(ALL_KEYS)}]::text[]) AS k) THEN
    v_problems := v_problems || 'website_documents does not hold exactly the nine documents'::text;
  END IF;
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W6 one'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM braunwork_private.website_document_versions AS v
             WHERE ${usesAddedField('v')}) THEN
    v_problems := v_problems || 'a stored version already uses the new field'::text;
  END IF;

  -- Every website function must be exactly the generated W6 function
  -- (two of them have the W6 text, the others still their W2 text).
${functionCheck('generated W6', bodies.all, bodies.w6)}

  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W7 preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

-- Fingerprints of what must not change (compared again in the post-checks).
${fingerprintSql('braunwork.w7')}

-- =====================================================================
-- 1. Allowed field names (CHECK constraint): the new name is added
-- =====================================================================
${fieldsConstraintSql(w7FieldsOf)}

-- =====================================================================
-- 2. Content rules: the validator (owned by postgres)
-- =====================================================================
${statement(fns.w7[VALIDATOR])}

-- =====================================================================
-- 3. website_save_draft: the W6 text with the longer field list. Replaced
--    while acting as its owner role (temporary SET-only membership and
--    temporary CREATE on schema public, both removed again below).
-- =====================================================================
${tempAccessStart('braunwork.w7')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w7[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w7')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT). Any mismatch aborts the transaction.
-- =====================================================================
${fingerprintSql('braunwork.w7')}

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
  -- Two have the generated W7 text; the others still have their text.
${functionCheck('expected', bodies.all, bodies.w7)}

${constraintState(true)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint does not list the new name'::text;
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

  -- The rules accept the new field, and content without it ...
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
    RAISE EXCEPTION 'W7 post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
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
-- Rollback of ${W7_FILE}. Generated by
-- tools/website-sql/build-w7.mjs; do not edit by hand.
--
-- Puts the rules back to the W6 state: the W6 field-name constraint, the
-- W6 text of website_validate_content and of website_save_draft.
--
-- It changes and deletes NO stored row. That is why it REFUSES to run
-- while any stored version uses the new field: the version history cannot
-- be changed, and the W6 rules would not accept such a version. Before the
-- first save of the new field it runs; after it, the way back is a new,
-- reviewed migration. The new field:
${wrap(addedList, '--   ')}
--
-- Run the backend and website of before W7 afterwards (the newer ones
-- would offer a field the database then refuses).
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
    RAISE EXCEPTION 'W7 rollback preflight failed: W6 is not applied.';
  END IF;
${constraintState(true)}
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'W7 rollback preflight failed: W7 is not applied.';
  END IF;
  SELECT count(*) INTO v_n FROM braunwork_private.website_document_versions AS v
  WHERE ${usesAddedField('v')};
  IF v_n > 0 THEN
    RAISE EXCEPTION 'W7 rollback refused: % stored version(s) use the new field. Nothing was changed.', v_n;
  END IF;
  -- Only the expected functions are replaced.
${functionCheck('expected', bodies.all, bodies.w7)}
  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W7 rollback preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

${fingerprintSql('braunwork.w7rb')}

-- =====================================================================
-- 1. The W6 field-name constraint
-- =====================================================================
${fieldsConstraintSql(w6FieldsOf)}

-- =====================================================================
-- 2. The W6 validator
-- =====================================================================
${statement(fns.w6[VALIDATOR])}

-- =====================================================================
-- 3. The W6 text of website_save_draft, acting as its owner role
-- =====================================================================
${tempAccessStart('braunwork.w7rb')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w6[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w7rb')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT)
-- =====================================================================
${fingerprintSql('braunwork.w7rb')}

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
${functionCheck('generated W6', bodies.all, bodies.w6)}
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W6 one'::text;
  END IF;
  FOR v_doc IN
    SELECT v.id, v.doc_key, v.content FROM braunwork_private.website_document_versions AS v
  LOOP
    BEGIN
      PERFORM braunwork_private.website_validate_content(v_doc.doc_key, v_doc.content);
    EXCEPTION WHEN OTHERS THEN
      v_problems := v_problems || ('a stored version fails the W6 rules: ' || v_doc.doc_key || ' ' || v_doc.id);
    END;
  END LOOP;
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W7 rollback post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
`
}

export function build() {
  requireCompatible()
  const fns = buildFunctions()
  const files = { [W7_FILE]: buildMigration(fns), [W7_ROLLBACK_FILE]: buildRollback(fns) }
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
