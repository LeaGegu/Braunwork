// Builds the W5 migration and its rollback: three optional fields in two
// page documents of the Website CMS. Home gets the highlights of the first
// screen (which published projects or service tiles fill places 2 to 4);
// Photos gets a video behind Process and further pictures of the team.
//
// The new fields are OPTIONAL: content that was stored before them stays
// valid as it is, so W5 changes no stored row. No size limit changes. It
// only widens the rules, the same three things W3 and W4 widened:
//
//   1. the CHECK constraint that lists the allowed field names;
//   2. braunwork_private.website_validate_content (new embedded rules);
//   3. public.website_save_draft (the longer lists of field names, of Home
//      and of Photos).
//
// Sources, so that nothing is retyped by hand:
//   - the generated W4 functions (build-w4.mjs, which builds on build-w3.mjs
//     and build-w2.mjs), changed only by the substitutions below; the
//     rollback puts the W4 text back unchanged;
//   - tools/website-sql/w5-inputs.json: the rules as W5 embeds them (taken
//     from shared/websiteContentSpec.js on 2026-12-24). Once W5 is applied
//     that file is final, like w2-, w3- and w4-inputs.json.
//
// Usage:  node tools/website-sql/build-w5.mjs          (writes both files)
//         node tools/website-sql/build-w5.mjs --check  (exit 1 if a file differs)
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
import { EDITOR, SAVE, fieldsConstraintSql, fingerprintSql, publishedOf, tempAccessEnd, tempAccessStart } from './build-w3.mjs'
import { W4_FILE, W4_INPUTS, build as buildW4 } from './build-w4.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const W5_INPUTS = JSON.parse(fs.readFileSync(path.join(HERE, 'w5-inputs.json'), 'utf8'))
export const W5_FILE = 'backend/sql/w5_website_highlights_video_team.sql'
export const W5_ROLLBACK_FILE = 'backend/sql/w5_website_highlights_video_team_rollback.sql'
export { W4_FILE }

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const pageKeys = W5_INPUTS.pageKeys
const sorted = (fields) => Object.keys(fields).sort()
const w4FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W4_INPUTS.specs[key].fields)
const w5FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W5_INPUTS.specs[key].fields)

// The documents that get fields, with the names of those fields (in the
// order of the rules file).
export const addedFields = Object.fromEntries(pageKeys
  .map((key) => [key, Object.keys(W5_INPUTS.specs[key].fields).filter((name) => !Object.hasOwn(W4_INPUTS.specs[key].fields, name))])
  .filter(([, names]) => names.length > 0))
const changedKeys = Object.keys(addedFields)
const allAdded = Object.values(addedFields).flat()
// The fields W3 and W4 added: the constraint of the W4 state lists them.
const earlierAdded = pageKeys.flatMap((key) => W4_INPUTS.specs[key].optional)

// What W5 may be built on: the same documents as W4, every W4 field with
// its W4 rule, every optional field still optional, every size limit as in
// W4. The only difference: added fields, each of them optional.
function requireCompatible() {
  if (JSON.stringify(pageKeys) !== JSON.stringify(W4_INPUTS.pageKeys)) throw new Error('W5: the page documents differ from W4')
  for (const key of pageKeys) {
    const before = W4_INPUTS.specs[key]
    const after = W5_INPUTS.specs[key]
    if (after.maxBytes !== before.maxBytes) throw new Error(`W5: the size limit of ${key} differs from W4 (W5 changes no size limit)`)
    for (const [name, rule] of Object.entries(before.fields)) {
      if (JSON.stringify(after.fields[name]) !== JSON.stringify(rule)) throw new Error(`W5: rule of ${key}.${name} differs from W4`)
    }
    const added = Object.keys(after.fields).filter((name) => !Object.hasOwn(before.fields, name))
    if (JSON.stringify(after.optional) !== JSON.stringify([...before.optional, ...added])) {
      throw new Error(`W5: the optional fields of ${key} must be those of W4 followed by exactly the added fields`)
    }
  }
  if (changedKeys.length === 0) throw new Error('W5: nothing to add')
}

// The page rules as the database reads them: per document its size limit,
// its fields and, where there are any, the names of the optional fields.
export function pagesSpecJson() {
  return Object.fromEntries(pageKeys.map((key) => [key, {
    max_bytes: W5_INPUTS.specs[key].maxBytes,
    fields: W5_INPUTS.specs[key].fields,
    ...(W5_INPUTS.specs[key].optional.length > 0 ? { optional: W5_INPUTS.specs[key].optional } : {}),
  }]))
}

// w2: every website function as W2 created it; w3, w4 and w5: the two
// functions that W3, W4 and W5 replace, with the text of that state.
function buildFunctions() {
  const { functions } = buildW4()
  const { w2, w3, w4 } = functions
  const pages = asciiJson(pagesSpecJson())
  if (pages.includes("'") || pages.includes('$')) throw new Error('page rules must not contain quotes or dollar signs')
  const w5 = {}
  // The validator: only the embedded rules. How an optional field is
  // treated is W3's text, word for word.
  w5[VALIDATOR] = mapBody(w4[VALIDATOR], (body) => {
    const constant = body.split('\n').filter((line) => line.startsWith('  c_pages CONSTANT jsonb := '))
    if (constant.length !== 1) throw new Error('W4 validator: expected one c_pages line')
    return replaceOnce(body, constant[0], `  c_pages CONSTANT jsonb := '${pages}'::jsonb;`, 'validator constant')
  })
  w5[SAVE] = mapBody(w4[SAVE], (body) => changedKeys.reduce((text, key) => replaceOnce(text,
    `WHEN ${quote(key)} THEN ${textArray(w4FieldsOf(key))}`,
    `WHEN ${quote(key)} THEN ${textArray(w5FieldsOf(key))}`, `website_save_draft field list of ${key}`), body))
  return { w2, w3, w4, w5 }
}

// The text of every website function at each state, keyed by name.
function bodiesOf(fns) {
  const w2 = { ...Object.fromEntries(Object.entries(fns.w2).map(([name, fn]) => [name, bodyText(fn.bodyLines)])), [HELPER]: helperBody }
  const w4 = { ...w2, [VALIDATOR]: bodyText(fns.w4[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w4[SAVE].bodyLines) }
  const w5 = { ...w4, [VALIDATOR]: bodyText(fns.w5[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w5[SAVE].bodyLines) }
  return { w4, w5, all: Object.keys(w2) }
}

// md5 of the text of the two functions W5 replaces, before (W4) and after
// (W5), keyed by signature: what the shared-stage tool expects to read
// from the database's own catalog.
export function functionTextMd5() {
  const fns = buildFunctions()
  const md5 = (fn) => crypto.createHash('md5').update(bodyText(fn.bodyLines), 'utf8').digest('hex')
  return Object.fromEntries([VALIDATOR, SAVE].map((name) => [signatures[name], { w4: md5(fns.w4[name]), w5: md5(fns.w5[name]) }]))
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

// The field-name constraint: it lists every field W3 and W4 added, and the
// fields W5 adds (added = true) or none of them (added = false).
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
// samples that build on published content add little to it (short texts),
// so a published document near its size limit cannot make them fail.

// A made-up ID that belongs to no photo and no video (the one W3 and W4 use).
const SAMPLE_ID = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
const sampleSpot = Object.freeze({ image: SAMPLE_ID, alt: 'A team picture', focus: 'center' })
const unusedSpot = Object.freeze({ image: '', alt: '', focus: 'center' })
const sampleVideo = Object.freeze({ video: SAMPLE_ID, alt: 'A process video', caption: 'On site' })
const noVideo = Object.freeze({ video: '', alt: '', caption: '' })
const project = Object.freeze({ kind: 'project', ref: 'sample-project' })
const serviceOne = Object.freeze({ kind: 'service', ref: '1' })
const serviceSix = Object.freeze({ kind: 'service', ref: '6' })
const WIDER = String.fromCharCode(8364)    // three bytes in the database
const copies = (value, n) => Array.from({ length: n }, () => structuredClone(value))
const json = (value) => {
  const text = asciiJson(value)
  if (text.includes("'") || text.includes('$')) throw new Error('a sample must not contain quotes or dollar signs')
  return `'${text}'::jsonb`
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const without = (content, name) => Object.fromEntries(Object.entries(content).filter(([key]) => key !== name))

// The shapes the samples are written for, checked against the W5 rules.
function sampleParts() {
  if (!same(addedFields, { home: ['highlights'], photos: ['process_video', 'about_team_more'] })) {
    throw new Error('W5: the self-test is written for home.highlights, photos.process_video and photos.about_team_more')
  }
  const home = W5_INPUTS.specs.home.fields
  const photos = W5_INPUTS.specs.photos
  const [hType, hMin, hMax, hFields] = home.highlights
  if (hType !== 'o' || hMin !== 0 || !same(Object.keys(hFields), ['kind', 'ref']) || hFields.kind[0] !== 'c' || hFields.ref[0] !== 's'
      || !hFields.kind[1].includes(project.kind) || !hFields.kind[1].includes(serviceOne.kind) || hFields.ref[1] !== 1) {
    throw new Error('W5: home.highlights is not a list of { kind, ref }')
  }
  if (!same(photos.fields.process_video, photos.fields.home_video)) throw new Error('W5: process_video is not a video spot like home_video')
  const [tType, tMin, tMax, tFields] = photos.fields.about_team_more
  const spotShape = photos.fields.services[3]
  if (tType !== 'o' || tMin !== 0 || !same(tFields, spotShape)) throw new Error('W5: about_team_more is not a list of photo spots')
  const videoShape = photos.fields.home_video[3]
  // The fixed photo spots alone: every required list with its fewest
  // entries, each showing the built-in photo; no optional field.
  const plain = Object.fromEntries(Object.entries(photos.fields)
    .filter(([name]) => !photos.optional.includes(name))
    .map(([name, [type, min, , fields]]) => {
      if (type !== 'o' || !same(fields, spotShape)) throw new Error(`W5: ${name} is not a list of photo spots`)
      return [name, copies(unusedSpot, min)]
    }))
  // Every Photos field with its most entries: [name, entries, is a video].
  const lists = Object.entries(photos.fields).map(([name, [type, , max, fields]]) => {
    if (type !== 'o' || !(same(fields, spotShape) || same(fields, videoShape))) throw new Error(`W5: ${name} is neither photo nor video spots`)
    return [name, max, same(fields, videoShape)]
  })
  return {
    highlightMax: hMax, refMax: hFields.ref[2], kinds: hFields.kind[1], teamMax: tMax, plain, lists,
    altMax: spotShape.alt[2], videoAltMax: videoShape.alt[2], captionMax: videoShape.caption[2], maxBytes: photos.maxBytes,
  }
}

export function selfTest() {
  const parts = sampleParts()
  const { highlightMax, refMax, teamMax, plain, lists, altMax, videoAltMax, captionMax, maxBytes } = parts
  const many = (name, n, spot) => `pg_catalog.jsonb_build_object(${quote(name)},
          (SELECT pg_catalog.jsonb_agg(${spot}) FROM pg_catalog.generate_series(1, ${n})))`
  // Every field W3 and W4 added to Photos with its fewest entries, none in use.
  const earlierPhotos = Object.fromEntries(W4_INPUTS.specs.photos.optional.map((name) => {
    const [, min, , fields] = W5_INPUTS.specs.photos.fields[name]
    return [name, copies(Object.hasOwn(fields, 'video') ? noVideo : unusedSpot, min)]
  }))
  const allNew = { process_video: [{ ...sampleVideo }], about_team_more: [{ ...sampleSpot }] }
  // The fullest Photos content: every place of every list used, every
  // description and caption at its longest; in plain letters (it must fit)
  // and in three-byte letters (it must not).
  const fullest = (letter) => Object.fromEntries(lists.map(([name, n, video]) => [name, Array.from({ length: n }, () => (video
    ? { video: SAMPLE_ID, alt: letter.repeat(videoAltMax), caption: letter.repeat(captionMax) }
    : { image: SAMPLE_ID, alt: letter.repeat(altMax), focus: 'center' }))]))
  const three = [{ ...project }, { ...serviceOne }, { ...serviceSix }].slice(0, highlightMax)
  if (three.length !== highlightMax) throw new Error('W5: the self-test expects three highlights at most')
  const unknown = 'process_more_1'
  if (Object.hasOwn(W5_INPUTS.specs.photos.fields, unknown)) throw new Error('W5: the unknown field of the self-test exists')

  // `js` gets the published content of the sample's own document.
  const accepted = [
    { label: 'the published home text as it is', doc: 'home', sql: 'v_home', js: (p) => ({ ...p }) },
    { label: 'home: no highlight chosen', doc: 'home',
      sql: `v_home || ${json({ highlights: [] })}`, js: (p) => ({ ...p, highlights: [] }) },
    { label: 'home: one published project as a highlight', doc: 'home',
      sql: `v_home || ${json({ highlights: [project] })}`, js: (p) => ({ ...p, highlights: [{ ...project }] }) },
    { label: `home: ${highlightMax} highlights, projects and service tiles`, doc: 'home',
      sql: `v_home || ${json({ highlights: three })}`, js: (p) => ({ ...p, highlights: structuredClone(three) }) },
    { label: `home: a highlight address of ${refMax} characters`, doc: 'home',
      sql: `v_home || ${json({ highlights: [{ kind: 'project', ref: 'r'.repeat(refMax) }] })}`,
      js: (p) => ({ ...p, highlights: [{ kind: 'project', ref: 'r'.repeat(refMax) }] }) },
    { label: 'the published photos as they are', doc: 'photos', sql: 'v_photos', js: (p) => ({ ...p }) },
    { label: 'the fixed photo spots alone, without any later field', doc: 'photos', sql: 'c_plain', js: () => structuredClone(plain) },
    { label: 'photos: no video behind Process', doc: 'photos',
      sql: `v_photos || ${json({ process_video: [noVideo] })}`, js: (p) => ({ ...p, process_video: [{ ...noVideo }] }) },
    { label: 'photos: an uploaded video behind Process', doc: 'photos',
      sql: `v_photos || ${json({ process_video: [sampleVideo] })}`, js: (p) => ({ ...p, process_video: [{ ...sampleVideo }] }) },
    { label: 'photos: no further team picture', doc: 'photos',
      sql: `v_photos || ${json({ about_team_more: [] })}`, js: (p) => ({ ...p, about_team_more: [] }) },
    { label: 'photos: one further team picture', doc: 'photos',
      sql: `v_photos || ${json({ about_team_more: [sampleSpot] })}`, js: (p) => ({ ...p, about_team_more: [{ ...sampleSpot }] }) },
    { label: 'photos: an entry without a photo in the team pictures', doc: 'photos',
      sql: `v_photos || ${json({ about_team_more: [unusedSpot] })}`, js: (p) => ({ ...p, about_team_more: [{ ...unusedSpot }] }) },
    { label: `photos: every team place used (${teamMax})`, doc: 'photos',
      sql: `v_photos || ${many('about_team_more', teamMax, 'c_spot')}`, js: (p) => ({ ...p, about_team_more: copies(sampleSpot, teamMax) }) },
    { label: 'photos: the new fields next to every earlier one, all at their fewest', doc: 'photos',
      sql: `c_plain || ${json({ ...earlierPhotos, ...allNew })}`, js: () => ({ ...structuredClone(plain), ...structuredClone(earlierPhotos), ...structuredClone(allNew) }) },
    { label: 'the fullest Photos content, every text at its longest in plain letters', doc: 'photos', sql: 'v_fullest', js: () => fullest('a') },
  ]
  const refused = [
    { label: 'home: one highlight too many', doc: 'home',
      sql: `v_home || ${json({ highlights: [...three, project] })}`, js: (p) => ({ ...p, highlights: [...structuredClone(three), { ...project }] }) },
    { label: 'home: a highlight of an unknown kind', doc: 'home',
      sql: `v_home || ${json({ highlights: [{ kind: 'page', ref: 'about' }] })}`, js: (p) => ({ ...p, highlights: [{ kind: 'page', ref: 'about' }] }) },
    { label: 'home: a kind written with a capital letter', doc: 'home',
      sql: `v_home || ${json({ highlights: [{ kind: 'Project', ref: 'sample-project' }] })}`, js: (p) => ({ ...p, highlights: [{ kind: 'Project', ref: 'sample-project' }] }) },
    { label: 'home: a highlight without an address', doc: 'home',
      sql: `v_home || ${json({ highlights: [{ kind: 'project', ref: '' }] })}`, js: (p) => ({ ...p, highlights: [{ kind: 'project', ref: '' }] }) },
    { label: `home: a highlight address of ${refMax + 1} characters`, doc: 'home',
      sql: `v_home || ${json({ highlights: [{ kind: 'project', ref: 'r'.repeat(refMax + 1) }] })}`,
      js: (p) => ({ ...p, highlights: [{ kind: 'project', ref: 'r'.repeat(refMax + 1) }] }) },
    { label: 'home: a highlight address with markup', doc: 'home',
      sql: `v_home || ${json({ highlights: [{ kind: 'project', ref: 'a <b> tag' }] })}`, js: (p) => ({ ...p, highlights: [{ kind: 'project', ref: 'a <b> tag' }] }) },
    { label: 'home: a highlight address with a space at the end', doc: 'home',
      sql: `v_home || ${json({ highlights: [{ kind: 'project', ref: 'sample-project ' }] })}`, js: (p) => ({ ...p, highlights: [{ kind: 'project', ref: 'sample-project ' }] }) },
    { label: 'home: a highlight with a key missing', doc: 'home',
      sql: `v_home || ${json({ highlights: [{ kind: 'project' }] })}`, js: (p) => ({ ...p, highlights: [{ kind: 'project' }] }) },
    { label: 'home: a highlight with a key too many', doc: 'home',
      sql: `v_home || ${json({ highlights: [{ ...project, title: 'x' }] })}`, js: (p) => ({ ...p, highlights: [{ ...project, title: 'x' }] }) },
    { label: 'home: highlights that are not a list', doc: 'home',
      sql: `v_home || ${json({ highlights: {} })}`, js: (p) => ({ ...p, highlights: {} }) },
    { label: 'home: a highlight that is not an object', doc: 'home',
      sql: `v_home || ${json({ highlights: ['sample-project'] })}`, js: (p) => ({ ...p, highlights: ['sample-project'] }) },
    { label: 'home: a required field missing', doc: 'home', sql: "v_home - 'hero_title'", js: (p) => without(p, 'hero_title') },
    { label: 'photos: no entry for the Process video', doc: 'photos',
      sql: `v_photos || ${json({ process_video: [] })}`, js: (p) => ({ ...p, process_video: [] }) },
    { label: 'photos: two Process videos', doc: 'photos',
      sql: `v_photos || ${json({ process_video: [noVideo, noVideo] })}`, js: (p) => ({ ...p, process_video: copies(noVideo, 2) }) },
    { label: 'photos: a Process video that is not an uploaded one', doc: 'photos',
      sql: `v_photos || ${json({ process_video: [{ ...noVideo, video: 'clip.mp4' }] })}`, js: (p) => ({ ...p, process_video: [{ ...noVideo, video: 'clip.mp4' }] }) },
    { label: 'photos: a photo spot in place of the Process video', doc: 'photos',
      sql: `v_photos || ${json({ process_video: [unusedSpot] })}`, js: (p) => ({ ...p, process_video: [{ ...unusedSpot }] }) },
    { label: 'photos: one team picture too many', doc: 'photos',
      sql: `v_photos || ${many('about_team_more', teamMax + 1, 'c_spot')}`, js: (p) => ({ ...p, about_team_more: copies(sampleSpot, teamMax + 1) }) },
    { label: 'photos: a team picture that is not an uploaded photo', doc: 'photos',
      sql: `v_photos || ${json({ about_team_more: [{ ...unusedSpot, image: 'photo.jpg' }] })}`, js: (p) => ({ ...p, about_team_more: [{ ...unusedSpot, image: 'photo.jpg' }] }) },
    { label: 'photos: a video spot in the team pictures', doc: 'photos',
      sql: `v_photos || ${json({ about_team_more: [sampleVideo] })}`, js: (p) => ({ ...p, about_team_more: [{ ...sampleVideo }] }) },
    { label: 'photos: a team picture with an unknown framing', doc: 'photos',
      sql: `v_photos || ${json({ about_team_more: [{ ...sampleSpot, focus: 'middle' }] })}`, js: (p) => ({ ...p, about_team_more: [{ ...sampleSpot, focus: 'middle' }] }) },
    { label: `photos: a team picture description of ${altMax + 1} characters`, doc: 'photos',
      sql: `v_photos || pg_catalog.jsonb_build_object('about_team_more', pg_catalog.jsonb_build_array(
          c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat('a', ${altMax + 1}))))`,
      js: (p) => ({ ...p, about_team_more: [{ ...sampleSpot, alt: 'a'.repeat(altMax + 1) }] }) },
    { label: `photos: an unknown field (${unknown})`, doc: 'photos',
      sql: `v_photos || ${json({ [unknown]: [] })}`, js: (p) => ({ ...p, [unknown]: [] }) },
    { label: 'photos: a required field missing', doc: 'photos', sql: "v_photos - 'about'", js: (p) => without(p, 'about') },
    { label: 'the fullest Photos content in three-byte letters, above the size limit', doc: 'photos', sql: 'v_over', js: () => fullest(WIDER) },
    { label: 'the Home highlights in the About text', doc: 'about',
      sql: `v_about || ${json({ highlights: [] })}`, js: (p) => ({ ...p, highlights: [] }) },
    { label: 'the team pictures in the About text', doc: 'about',
      sql: `v_about || ${json({ about_team_more: [] })}`, js: (p) => ({ ...p, about_team_more: [] }) },
    { label: 'the Process video in the Process text', doc: 'process',
      sql: `v_process || ${json({ process_video: [noVideo] })}`, js: (p) => ({ ...p, process_video: [{ ...noVideo }] }) },
    { label: 'a Photos field in the Home text', doc: 'home',
      sql: `v_home || ${json({ about_team_more: [] })}`, js: (p) => ({ ...p, about_team_more: [] }) },
    { label: 'the Home highlights in the Photos document', doc: 'photos',
      sql: `v_photos || ${json({ highlights: [] })}`, js: (p) => ({ ...p, highlights: [] }) },
    { label: 'markup in a page text', doc: 'process',
      sql: `pg_catalog.jsonb_set(v_process, '{heading}', '"<b>x</b>"'::jsonb)`, js: (p) => ({ ...p, heading: '<b>x</b>' }) },
  ]
  // The SQL that declares and fills the values the samples use.
  const declare = `  -- Values for the self-test below (nothing is stored): one team picture,
  -- the fixed photo spots alone, and the published documents the samples
  -- change.
  c_spot    CONSTANT jsonb := ${json(sampleSpot)};
  c_plain   CONSTANT jsonb := ${json(plain)};
  v_home    jsonb;
  v_photos  jsonb;
  v_about   jsonb;
  v_process jsonb;
  v_fullest jsonb;
  v_over    jsonb;`
  const letters = (letter) => `pg_catalog.jsonb_object_agg(f.name, (SELECT pg_catalog.jsonb_agg(s.entry) FROM (SELECT CASE WHEN f.video
      THEN pg_catalog.jsonb_build_object('video', ${quote(SAMPLE_ID)}, 'alt', pg_catalog.repeat(${letter}, ${videoAltMax}), 'caption', pg_catalog.repeat(${letter}, ${captionMax}))
      ELSE c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat(${letter}, ${altMax})) END AS entry
      FROM pg_catalog.generate_series(1, f.n)) AS s))`
  const fill = `  v_home := ${publishedOf('home')};
  v_photos := ${publishedOf('photos')};
  v_about := ${publishedOf('about')};
  v_process := ${publishedOf('process')};
  -- The fullest Photos content: every place of every list used, every
  -- description and caption at its longest, in plain letters and in
  -- three-byte letters.
  SELECT
    ${letters("'a'")},
    ${letters(`pg_catalog.chr(${WIDER.charCodeAt(0)})`)}
  INTO v_fullest, v_over
  FROM (VALUES
${lists.map(([name, n, video]) => `    (${quote(name)}, ${n}, ${video})`).join(',\n')}
  ) AS f(name, n, video);
  -- The two size samples must have the sizes they are meant to have.
  IF pg_catalog.octet_length(v_fullest::text) > ${maxBytes}
     OR pg_catalog.octet_length(v_over::text) <= ${maxBytes} THEN
    v_problems := v_problems || 'a size sample of the self-test does not have its intended size'::text;
  END IF;`
  const rows = (list) => list.map((s) => `      (${quote(s.label)}, ${quote(s.doc)},\n        ${s.sql})`).join(',\n')
  return { accepted, refused, parts, sql: { declare, fill, accepted: rows(accepted), refused: rows(refused) } }
}

// ---- The migration ----

function buildMigration(fns) {
  const bodies = bodiesOf(fns)
  const test = selfTest()
  return `-- =====================================================================
-- PROPOSED / NOT APPROVED for the shared database.
-- Do not run this file against the shared database until the project
-- owner has approved it. Generated by tools/website-sql/build-w5.mjs; do
-- not edit by hand (change the generator or its sources and rebuild).
--
-- W5: the highlights of the first screen, a video behind Process and
-- further pictures of the team. Two page documents of the Website CMS get
-- more fields, after W4 (${W4_FILE}, which must be applied
-- first):
${wrap(addedList, '--   ')}
-- (which published projects or service tiles fill the highlights 2 to 4
-- of the first screen; a video behind the Process section, like the Home
-- video; up to ${W5_INPUTS.specs.photos.fields.about_team_more[2]} further pictures in the team frame of the About page).
--
-- The new fields are OPTIONAL. Content stored before them stays valid as
-- it is, so NO STORED ROW IS CHANGED: no seed, no update, no delete. The
-- website fills a missing field in itself (no highlight chosen, no video
-- behind Process, no further team picture).
--
-- What changes:
--   1. The CHECK constraint website_versions_fields_check (allowed field
--      names of a version) also lists the new names.
--   2. braunwork_private.website_validate_content: the embedded page rules
--      get the new fields. No size limit changes. Everything else in the
--      function is the W4 text: a field listed as optional may be missing
--      and is checked like every other field when present. Contact and
--      Footer rules and the helper website_validate_fields are unchanged.
--   3. public.website_save_draft: only its lists of field names (Home and
--      Photos) are longer. Owner and grants are kept (CREATE OR REPLACE,
--      acting as the owner role through a temporary membership that is
--      removed again in this transaction).
--
-- What does not change: every stored row, the documents, the other
-- functions, roles, memberships, table grants, policies, triggers. The
-- post-checks compare fingerprints taken before the change.
--
-- Run as postgres, in ONE psql session, with -v ON_ERROR_STOP=1, never
-- through \`supabase db push\`. Dry run: replace the final COMMIT with
-- ROLLBACK. Rollback: ${W5_ROLLBACK_FILE}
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
                      AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${earlierAdded.at(-1)}''%') THEN
    RAISE EXCEPTION 'W5 preflight failed: W4 is not applied.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint AS c
             WHERE c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
               AND c.conname = 'website_versions_fields_check'
               AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${allAdded[0]}''%') THEN
    RAISE EXCEPTION 'W5 preflight failed: W5 is already applied.';
  END IF;
  IF (SELECT pg_catalog.array_agg(d.doc_key ORDER BY d.doc_key) FROM braunwork_private.website_documents AS d)
     IS DISTINCT FROM (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.unnest(ARRAY[${keyList(ALL_KEYS)}]::text[]) AS k) THEN
    v_problems := v_problems || 'website_documents does not hold exactly the nine documents'::text;
  END IF;
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W4 one'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM braunwork_private.website_document_versions AS v
             WHERE ${usesAddedField('v')}) THEN
    v_problems := v_problems || 'a stored version already uses a new field'::text;
  END IF;

  -- Every website function must be exactly the generated W4 function
  -- (two of them have the W4 text, the others still their W2 text).
${functionCheck('generated W4', bodies.all, bodies.w4)}

  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W5 preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

-- Fingerprints of what must not change (compared again in the post-checks).
${fingerprintSql('braunwork.w5')}

-- =====================================================================
-- 1. Allowed field names (CHECK constraint): the new names are added
-- =====================================================================
${fieldsConstraintSql(w5FieldsOf)}

-- =====================================================================
-- 2. Content rules: the validator (owned by postgres)
-- =====================================================================
${statement(fns.w5[VALIDATOR])}

-- =====================================================================
-- 3. website_save_draft: the W4 text with the longer field lists. Replaced
--    while acting as its owner role (temporary SET-only membership and
--    temporary CREATE on schema public, both removed again below).
-- =====================================================================
${tempAccessStart('braunwork.w5')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w5[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w5')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT). Any mismatch aborts the transaction.
-- =====================================================================
${fingerprintSql('braunwork.w5')}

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
  -- Two have the generated W5 text; the others still have their text.
${functionCheck('expected', bodies.all, bodies.w5)}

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
    RAISE EXCEPTION 'W5 post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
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
-- Rollback of ${W5_FILE}. Generated by
-- tools/website-sql/build-w5.mjs; do not edit by hand.
--
-- Puts the rules back to the W4 state: the W4 field-name constraint, the
-- W4 text of website_validate_content and of website_save_draft.
--
-- It changes and deletes NO stored row. That is why it REFUSES to run
-- while any stored version uses a new field: the version history cannot
-- be changed, and the W4 rules would not accept such a version. Before the
-- first save of a new field it runs; after it, the way back is a new,
-- reviewed migration. The new fields:
${wrap(addedList, '--   ')}
--
-- Run the backend and website of before W5 afterwards (the newer ones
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
    RAISE EXCEPTION 'W5 rollback preflight failed: W4 is not applied.';
  END IF;
${constraintState(true)}
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'W5 rollback preflight failed: W5 is not applied.';
  END IF;
  SELECT count(*) INTO v_n FROM braunwork_private.website_document_versions AS v
  WHERE ${usesAddedField('v')};
  IF v_n > 0 THEN
    RAISE EXCEPTION 'W5 rollback refused: % stored version(s) use a new field. Nothing was changed.', v_n;
  END IF;
  -- Only the expected functions are replaced.
${functionCheck('expected', bodies.all, bodies.w5)}
  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W5 rollback preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

${fingerprintSql('braunwork.w5rb')}

-- =====================================================================
-- 1. The W4 field-name constraint
-- =====================================================================
${fieldsConstraintSql(w4FieldsOf)}

-- =====================================================================
-- 2. The W4 validator
-- =====================================================================
${statement(fns.w4[VALIDATOR])}

-- =====================================================================
-- 3. The W4 text of website_save_draft, acting as its owner role
-- =====================================================================
${tempAccessStart('braunwork.w5rb')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w4[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w5rb')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT)
-- =====================================================================
${fingerprintSql('braunwork.w5rb')}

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
${functionCheck('generated W4', bodies.all, bodies.w4)}
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W4 one'::text;
  END IF;
  FOR v_doc IN
    SELECT v.id, v.doc_key, v.content FROM braunwork_private.website_document_versions AS v
  LOOP
    BEGIN
      PERFORM braunwork_private.website_validate_content(v_doc.doc_key, v_doc.content);
    EXCEPTION WHEN OTHERS THEN
      v_problems := v_problems || ('a stored version fails the W4 rules: ' || v_doc.doc_key || ' ' || v_doc.id);
    END;
  END LOOP;
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W5 rollback post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
`
}

export function build() {
  requireCompatible()
  const fns = buildFunctions()
  const files = { [W5_FILE]: buildMigration(fns), [W5_ROLLBACK_FILE]: buildRollback(fns) }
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
