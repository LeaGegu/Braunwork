// Builds the W8 migration and its rollback: the years in review and a team
// event on the team's page, in the Website CMS.
//
//   - About gets two optional fields: the name and the description of a
//     team event (team_event_title, team_event_text).
//   - Photos gets two optional lists: the pictures of that team event
//     (about_team_event, up to 100) and the years in review (year_recaps,
//     up to 12: per year its four characters, the company's message and an
//     uploaded recap video).
//   - The Photos document gets a larger size limit.
//
// Content that was stored before W8 stays valid as it is (a new field may
// be missing; a larger limit still accepts the smaller content), so W8
// changes no stored row. No list of before gets more room. It only widens
// the rules, the same three things W3 to W7 widened:
//
//   1. the CHECK constraint that lists the allowed field names;
//   2. braunwork_private.website_validate_content (new embedded rules);
//   3. public.website_save_draft (the longer lists of field names, of About
//      and of Photos).
//
// Sources, so that nothing is retyped by hand:
//   - the generated W7 functions (build-w7.mjs, which builds on the W6 to
//     W2 generators), changed only by the substitutions below; the
//     rollback puts the W7 text back unchanged;
//   - tools/website-sql/w8-inputs.json: the rules as W8 embeds them (taken
//     from shared/websiteContentSpec.js on 2026-12-30). Once W8 is applied
//     that file is final, like w2- to w7-inputs.json.
//
// Usage:  node tools/website-sql/build-w8.mjs          (writes both files)
//         node tools/website-sql/build-w8.mjs --check  (exit 1 if a file differs)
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
import { W7_FILE, W7_INPUTS, build as buildW7 } from './build-w7.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const W8_INPUTS = JSON.parse(fs.readFileSync(path.join(HERE, 'w8-inputs.json'), 'utf8'))
export const W8_FILE = 'backend/sql/w8_website_years_team_event.sql'
export const W8_ROLLBACK_FILE = 'backend/sql/w8_website_years_team_event_rollback.sql'
export { W7_FILE }

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const pageKeys = W8_INPUTS.pageKeys
const sorted = (fields) => Object.keys(fields).sort()
const w7FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W7_INPUTS.specs[key].fields)
const w8FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W8_INPUTS.specs[key].fields)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// The documents that get fields, with the names of those fields (in the
// order of the rules file).
export const addedFields = Object.fromEntries(pageKeys
  .map((key) => [key, Object.keys(W8_INPUTS.specs[key].fields).filter((name) => !Object.hasOwn(W7_INPUTS.specs[key].fields, name))])
  .filter(([, names]) => names.length > 0))
// The documents whose size limit rises.
export const raisedLimits = Object.fromEntries(pageKeys
  .filter((key) => W8_INPUTS.specs[key].maxBytes !== W7_INPUTS.specs[key].maxBytes)
  .map((key) => [key, { before: W7_INPUTS.specs[key].maxBytes, after: W8_INPUTS.specs[key].maxBytes }]))
const changedKeys = Object.keys(addedFields)
const allAdded = Object.values(addedFields).flat()
// The fields W3 to W7 added: the constraint of the W7 state lists them.
const earlierAdded = pageKeys.flatMap((key) => W7_INPUTS.specs[key].optional)

// What W8 may be built on: the same documents as W7, every W7 field with
// its W7 rule (no list with more room), every optional field still
// optional. The only differences: added fields, each of them optional, and
// a size limit that grew (never one that shrank), only for a document that
// gets fields.
function requireCompatible() {
  if (!same(pageKeys, W7_INPUTS.pageKeys)) throw new Error('W8: the page documents differ from W7')
  for (const key of pageKeys) {
    const before = W7_INPUTS.specs[key]
    const after = W8_INPUTS.specs[key]
    if (after.maxBytes < before.maxBytes) throw new Error(`W8: the size limit of ${key} is smaller than in W7`)
    for (const [name, rule] of Object.entries(before.fields)) {
      if (!same(after.fields[name], rule)) throw new Error(`W8: rule of ${key}.${name} differs from W7`)
    }
    const added = Object.keys(after.fields).filter((name) => !Object.hasOwn(before.fields, name))
    if (!same(after.optional, [...before.optional, ...added])) {
      throw new Error(`W8: the optional fields of ${key} must be those of W7 followed by exactly the added fields`)
    }
    if (after.maxBytes !== before.maxBytes && added.length === 0) throw new Error(`W8: the size limit of ${key} changed without a new field`)
  }
  if (changedKeys.length === 0) throw new Error('W8: nothing to add')
}

// The page rules as the database reads them: per document its size limit,
// its fields and, where there are any, the names of the optional fields.
export function pagesSpecJson() {
  return Object.fromEntries(pageKeys.map((key) => [key, {
    max_bytes: W8_INPUTS.specs[key].maxBytes,
    fields: W8_INPUTS.specs[key].fields,
    ...(W8_INPUTS.specs[key].optional.length > 0 ? { optional: W8_INPUTS.specs[key].optional } : {}),
  }]))
}

// w2: every website function as W2 created it; w3 to w8: the two functions
// that W3 to W8 replace, with the text of that state.
function buildFunctions() {
  const { functions } = buildW7()
  const { w2, w3, w4, w5, w6, w7 } = functions
  const pages = asciiJson(pagesSpecJson())
  if (pages.includes("'") || pages.includes('$')) throw new Error('page rules must not contain quotes or dollar signs')
  const w8 = {}
  // The validator: only the embedded rules. How an optional field is
  // treated is W3's text, word for word; how the size limit is checked is
  // W2's text, word for word (it reads max_bytes from these rules).
  w8[VALIDATOR] = mapBody(w7[VALIDATOR], (body) => {
    const constant = body.split('\n').filter((line) => line.startsWith('  c_pages CONSTANT jsonb := '))
    if (constant.length !== 1) throw new Error('W7 validator: expected one c_pages line')
    return replaceOnce(body, constant[0], `  c_pages CONSTANT jsonb := '${pages}'::jsonb;`, 'validator constant')
  })
  w8[SAVE] = mapBody(w7[SAVE], (body) => changedKeys.reduce((text, key) => replaceOnce(text,
    `WHEN ${quote(key)} THEN ${textArray(w7FieldsOf(key))}`,
    `WHEN ${quote(key)} THEN ${textArray(w8FieldsOf(key))}`, `website_save_draft field list of ${key}`), body))
  return { w2, w3, w4, w5, w6, w7, w8 }
}

// The text of every website function at each state, keyed by name.
function bodiesOf(fns) {
  const w2 = { ...Object.fromEntries(Object.entries(fns.w2).map(([name, fn]) => [name, bodyText(fn.bodyLines)])), [HELPER]: helperBody }
  const w7 = { ...w2, [VALIDATOR]: bodyText(fns.w7[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w7[SAVE].bodyLines) }
  const w8 = { ...w7, [VALIDATOR]: bodyText(fns.w8[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w8[SAVE].bodyLines) }
  return { w7, w8, all: Object.keys(w2) }
}

// md5 of the text of the two functions W8 replaces, before (W7) and after
// (W8), keyed by signature: what the shared-stage tool expects to read
// from the database's own catalog.
export function functionTextMd5() {
  const fns = buildFunctions()
  const md5 = (fn) => crypto.createHash('md5').update(bodyText(fn.bodyLines), 'utf8').digest('hex')
  return Object.fromEntries([VALIDATOR, SAVE].map((name) => [signatures[name], { w7: md5(fns.w7[name]), w8: md5(fns.w8[name]) }]))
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

// Where a stored version is larger than the size limit of before W8.
const aboveEarlierLimit = (alias) => Object.entries(raisedLimits)
  .map(([key, { before }]) => `(${alias}.doc_key = ${quote(key)} AND pg_catalog.octet_length(${alias}.content::text) > ${before})`)
  .join('\n       OR ')

// The field-name constraint: it lists every field W3 to W7 added, and the
// fields W8 adds (added = true) or none of them (added = false).
const constraintState = (added) => `  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint AS c
  WHERE c.contype = 'c' AND c.connamespace = 'braunwork_private'::pg_catalog.regnamespace
    AND c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
    AND c.conname = 'website_versions_fields_check' AND c.convalidated
    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%reviews%'
${earlierAdded.map((name) => `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`).join('\n')}
${allAdded.map((name) => `    AND pg_catalog.pg_get_constraintdef(c.oid) ${added ? '' : 'NOT '}LIKE '%''${name}''%'`).join('\n')};`

const addedList = changedKeys.map((key) => `${key}: ${addedFields[key].join(', ')}`).join('; ')
const limitList = Object.entries(raisedLimits).map(([key, { before, after }]) => `${key}: ${before} -> ${after} bytes`).join('; ')
const limitBack = Object.entries(raisedLimits).map(([key, { before }]) => `${key}: ${before} bytes again`).join('; ')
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
// samples that build on published content add little to it (at most the
// hundred short team event pictures, well inside the new limit), so a
// published document near its earlier size limit cannot make them fail.

// A made-up ID that belongs to no photo and no video (the one W3 to W7 use).
const SAMPLE_ID = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
const sampleSpot = Object.freeze({ image: SAMPLE_ID, alt: 'A sample picture', focus: 'center' })
const unusedSpot = Object.freeze({ image: '', alt: '', focus: 'center' })
const sampleVideo = Object.freeze({ video: SAMPLE_ID, alt: 'A sample video', caption: 'On site' })
const noVideo = Object.freeze({ video: '', alt: '', caption: '' })
const sampleReview = Object.freeze({ video: SAMPLE_ID, name: 'A sample client', detail: 'A sample project', quote: 'A sample line said in the video.' })
const sampleYear = Object.freeze({ year: '2025', text: 'A sample message for the year.', video: SAMPLE_ID })
const WIDER = String.fromCharCode(8364)    // three bytes in the database
const copies = (value, n) => Array.from({ length: n }, () => structuredClone(value))
const json = (value) => {
  const text = asciiJson(value)
  if (text.includes("'") || text.includes('$')) throw new Error('a sample must not contain quotes or dollar signs')
  return `'${text}'::jsonb`
}
const without = (content, name) => Object.fromEntries(Object.entries(content).filter(([key]) => key !== name))

// The shapes the samples are written for, checked against the W8 rules.
function sampleParts() {
  if (!same(addedFields, { about: ['team_event_title', 'team_event_text'], photos: ['about_team_event', 'year_recaps'] })) {
    throw new Error('W8: the self-test is written for about.team_event_title, about.team_event_text, photos.about_team_event and photos.year_recaps')
  }
  if (!same(Object.keys(raisedLimits), ['photos'])) throw new Error('W8: the self-test is written for a larger Photos limit only')
  const about = W8_INPUTS.specs.about.fields
  const photos = W8_INPUTS.specs.photos
  const [tType, tMin, titleMax] = about.team_event_title
  const [xType, xMin, textMax] = about.team_event_text
  if (tType !== 's' || tMin !== 0 || xType !== 't' || xMin !== 0) throw new Error('W8: the team event is not a one-line name and a text, both of which may be empty')
  const spotShape = photos.fields.services[3]
  const videoShape = photos.fields.home_video[3]
  const reviewShape = photos.fields.reviews_videos[3]
  const [eType, eMin, eventMax, eFields] = photos.fields.about_team_event
  if (eType !== 'o' || eMin !== 0 || !same(eFields, spotShape)) throw new Error('W8: about_team_event is not an open list of photo spots')
  const [yType, yMin, yearMax, yFields] = photos.fields.year_recaps
  if (yType !== 'o' || yMin !== 0 || !same(Object.keys(yFields), ['year', 'text', 'video']) || !same(yFields.video, ['i'])
      || yFields.year[0] !== 's' || yFields.year[1] !== yFields.year[2] || yFields.text[0] !== 't' || yFields.text[1] !== 0) {
    throw new Error('W8: year_recaps is not an open list of { year, text, video } with a year of fixed length and a text that may be empty')
  }
  // The fixed photo spots alone: every required list with its fewest
  // entries, each showing the built-in photo; no optional field.
  const plain = Object.fromEntries(Object.entries(photos.fields)
    .filter(([name]) => !photos.optional.includes(name))
    .map(([name, [type, min, , fields]]) => {
      if (type !== 'o' || !same(fields, spotShape)) throw new Error(`W8: ${name} is not a list of photo spots`)
      return [name, copies(unusedSpot, min)]
    }))
  // Every Photos field with its most entries: [name, entries, kind of entry].
  const lists = Object.entries(photos.fields).map(([name, [type, , max, fields]]) => {
    const kind = same(fields, spotShape) ? 'photo' : same(fields, videoShape) ? 'video' : same(fields, reviewShape) ? 'review'
      : same(fields, yFields) ? 'year' : null
    if (type !== 'o' || kind === null) throw new Error(`W8: ${name} is neither photo spots, video spots, video reviews nor years`)
    return [name, max, kind]
  })
  return {
    titleMax, textMax, eventMax, yearMax, yearLength: yFields.year[2], messageMax: yFields.text[2], plain, lists,
    nameMax: reviewShape.name[2], detailMax: reviewShape.detail[2], quoteMax: reviewShape.quote[2],
    altMax: spotShape.alt[2], videoAltMax: videoShape.alt[2], captionMax: videoShape.caption[2],
    limit: raisedLimits.photos,
  }
}

export function selfTest() {
  const parts = sampleParts()
  const {
    titleMax, textMax, eventMax, yearMax, yearLength, messageMax, plain, lists, nameMax, detailMax, quoteMax,
    altMax, videoAltMax, captionMax, limit,
  } = parts
  const many = (name, n, entry) => `pg_catalog.jsonb_build_object(${quote(name)},
          (SELECT pg_catalog.jsonb_agg(${entry}) FROM pg_catalog.generate_series(1, ${n})))`
  const years = (...entries) => ({ year_recaps: entries })
  const event = (...entries) => ({ about_team_event: entries })
  const messageOnly = { year: '2023', text: 'A sample message for the year.', video: '' }
  const videoOnly = { year: '2024', text: '', video: SAMPLE_ID }
  const severalLines = { year: '2025', text: 'A first line.\nA second line.\n\nA last line.', video: SAMPLE_ID }
  const longestYear = { year: '2025', text: 'm'.repeat(messageMax), video: SAMPLE_ID }
  const named = { team_event_title: 'A sample team day', team_event_text: 'A first line about the day.\nA second line.' }
  const noEvent = { team_event_title: '', team_event_text: '' }
  const longestEvent = { team_event_title: 't'.repeat(titleMax), team_event_text: 'x'.repeat(textMax) }
  // Every field W3 to W7 added to Photos with its fewest entries, none in use.
  const earlierPhotos = Object.fromEntries(W7_INPUTS.specs.photos.optional.map((name) => {
    const [, min, , fields] = W8_INPUTS.specs.photos.fields[name]
    return [name, copies(Object.hasOwn(fields, 'caption') ? noVideo : unusedSpot, min)]
  }))
  const allNewEmpty = { about_team_event: [], year_recaps: [] }
  // The fullest Photos content: every place of every list used, every text
  // at its longest; in plain letters (it must fit) and in three-byte
  // letters (it must not).
  const fullest = (letter) => Object.fromEntries(lists.map(([name, n, kind]) => [name, Array.from({ length: n }, () => (kind === 'video'
    ? { video: SAMPLE_ID, alt: letter.repeat(videoAltMax), caption: letter.repeat(captionMax) }
    : kind === 'review'
      ? { video: SAMPLE_ID, name: letter.repeat(nameMax), detail: letter.repeat(detailMax), quote: letter.repeat(quoteMax) }
      : kind === 'year'
        ? { year: letter.repeat(yearLength), text: letter.repeat(messageMax), video: SAMPLE_ID }
        : { image: SAMPLE_ID, alt: letter.repeat(altMax), focus: 'center' }))]))
  // Between the earlier and the new size limit: the fixed spots, every
  // team event picture described at full length and every year with a
  // message at full length, in three-byte letters.
  const wide = () => ({
    ...structuredClone(plain),
    about_team_event: copies({ ...sampleSpot, alt: WIDER.repeat(altMax) }, eventMax),
    year_recaps: copies({ year: '2025', text: WIDER.repeat(messageMax), video: SAMPLE_ID }, yearMax),
  })
  // The sizes the size samples are meant to have, checked here in
  // JavaScript and again in the database.
  const sizes = { fullest: jsonbTextLength(fullest('a')), wide: jsonbTextLength(wide()), over: jsonbTextLength(fullest(WIDER)) }
  if (sizes.fullest > limit.after || sizes.wide <= limit.before || sizes.wide > limit.after || sizes.over <= limit.after) {
    throw new Error(`W8: a size sample does not have its intended size (${JSON.stringify(sizes)})`)
  }
  const unknown = 'year_recaps_2'
  if (Object.hasOwn(W8_INPUTS.specs.photos.fields, unknown)) throw new Error('W8: the unknown field of the self-test exists')

  // `js` gets the published content of the sample's own document.
  const sample = (label, doc, value, base = 'v_photos') => ({ label, doc, sql: `${base} || ${json(value)}`, js: (p) => ({ ...p, ...structuredClone(value) }) })
  const accepted = [
    { label: 'the published About text as it is', doc: 'about', sql: 'v_about', js: (p) => ({ ...p }) },
    sample('about: no team event', 'about', noEvent, 'v_about'),
    sample('about: a team event with a name and a description on two lines', 'about', named, 'v_about'),
    sample('about: a team event with a name only', 'about', { ...named, team_event_text: '' }, 'v_about'),
    sample(`about: the name and the description at their longest (${titleMax} and ${textMax} characters)`, 'about', longestEvent, 'v_about'),
    { label: 'the published photos as they are', doc: 'photos', sql: 'v_photos', js: (p) => ({ ...p }) },
    { label: 'the fixed photo spots alone, without any later field', doc: 'photos', sql: 'c_plain', js: () => structuredClone(plain) },
    sample('photos: no team event picture and no year', 'photos', allNewEmpty),
    sample('photos: one team event picture', 'photos', event(sampleSpot)),
    sample('photos: an entry without a photo among the team event pictures', 'photos', event(unusedSpot)),
    { label: `photos: every place for a team event picture used (${eventMax})`, doc: 'photos',
      sql: `v_photos || ${many('about_team_event', eventMax, 'c_spot')}`, js: (p) => ({ ...p, about_team_event: copies(sampleSpot, eventMax) }) },
    sample('photos: one year with a message and a video', 'photos', years(sampleYear)),
    sample('photos: a year with a message only', 'photos', years(messageOnly)),
    sample('photos: a year with a video only', 'photos', years(videoOnly)),
    sample('photos: a year with a message on several lines', 'photos', years(severalLines)),
    { label: `photos: every place for a year used (${yearMax})`, doc: 'photos',
      sql: `v_photos || ${many('year_recaps', yearMax, 'c_year')}`, js: (p) => ({ ...p, year_recaps: copies(sampleYear, yearMax) }) },
    sample(`photos: a year with its message at its longest (${messageMax} characters)`, 'photos', years(longestYear)),
    { label: 'photos: the new fields next to every earlier one, all at their fewest', doc: 'photos',
      sql: `c_plain || ${json({ ...earlierPhotos, ...allNewEmpty })}`,
      js: () => ({ ...structuredClone(plain), ...structuredClone(earlierPhotos), ...structuredClone(allNewEmpty) }) },
    { label: 'a Photos content between the earlier and the new size limit', doc: 'photos', sql: 'v_wide', js: () => wide() },
    { label: 'the fullest Photos content, every text at its longest in plain letters', doc: 'photos', sql: 'v_fullest', js: () => fullest('a') },
  ]
  const refused = [
    sample(`about: a name of ${titleMax + 1} characters`, 'about', { ...named, team_event_title: 't'.repeat(titleMax + 1) }, 'v_about'),
    sample(`about: a description of ${textMax + 1} characters`, 'about', { ...named, team_event_text: 'x'.repeat(textMax + 1) }, 'v_about'),
    sample('about: a name on two lines', 'about', { ...named, team_event_title: 'Two\nlines' }, 'v_about'),
    sample('about: a description with a space at the end', 'about', { ...named, team_event_text: 'A day out ' }, 'v_about'),
    sample('about: a description that ends in a line break', 'about', { ...named, team_event_text: 'A day out\n' }, 'v_about'),
    sample('about: a description with markup', 'about', { ...named, team_event_text: 'a <b> tag' }, 'v_about'),
    sample('about: a name that is not text', 'about', { ...named, team_event_title: 1 }, 'v_about'),
    sample('about: a description that is a list', 'about', { ...named, team_event_text: ['A day out'] }, 'v_about'),
    { label: 'about: a required field missing', doc: 'about', sql: "v_about - 'heading'", js: (p) => without(p, 'heading') },
    sample('the team event pictures in the About text', 'about', event(), 'v_about'),
    sample('the years in the About text', 'about', years(), 'v_about'),
    { label: 'photos: one team event picture too many', doc: 'photos',
      sql: `v_photos || ${many('about_team_event', eventMax + 1, 'c_spot')}`, js: (p) => ({ ...p, about_team_event: copies(sampleSpot, eventMax + 1) }) },
    { label: 'photos: one year too many', doc: 'photos',
      sql: `v_photos || ${many('year_recaps', yearMax + 1, 'c_year')}`, js: (p) => ({ ...p, year_recaps: copies(sampleYear, yearMax + 1) }) },
    sample(`photos: a year of ${yearLength - 1} characters`, 'photos', years({ ...sampleYear, year: '2'.repeat(yearLength - 1) })),
    sample(`photos: a year of ${yearLength + 1} characters`, 'photos', years({ ...sampleYear, year: '2'.repeat(yearLength + 1) })),
    sample('photos: a year that is a number', 'photos', years({ ...sampleYear, year: 2025 })),
    sample(`photos: a message of ${messageMax + 1} characters`, 'photos', years({ ...sampleYear, text: 'm'.repeat(messageMax + 1) })),
    sample('photos: a message with a space at the end', 'photos', years({ ...sampleYear, text: 'Thank you ' })),
    sample('photos: a message with markup', 'photos', years({ ...sampleYear, text: 'a <b> tag' })),
    sample('photos: a year whose video is not an uploaded one', 'photos', years({ ...sampleYear, video: 'recap.mp4' })),
    sample('photos: a year with a key missing', 'photos', years(without(sampleYear, 'text'))),
    sample('photos: a year with a key too many', 'photos', years({ ...sampleYear, caption: '' })),
    sample('photos: a photo spot in place of a year', 'photos', years(sampleSpot)),
    sample('photos: a video review in place of a year', 'photos', years(sampleReview)),
    sample('photos: years that are not a list', 'photos', { year_recaps: {} }),
    sample('photos: a year that is not an object', 'photos', years('2025')),
    sample('photos: a year among the team event pictures', 'photos', event(sampleYear)),
    sample('photos: a video spot among the team event pictures', 'photos', event(sampleVideo)),
    sample('photos: a team event picture that is not an uploaded photo', 'photos', event({ ...unusedSpot, image: 'photo.jpg' })),
    sample('photos: a team event picture with an unknown framing', 'photos', event({ ...sampleSpot, focus: 'middle' })),
    { label: `photos: a description of ${altMax + 1} characters for a team event picture`, doc: 'photos',
      sql: `v_photos || pg_catalog.jsonb_build_object('about_team_event', pg_catalog.jsonb_build_array(
          c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat('a', ${altMax + 1}))))`,
      js: (p) => ({ ...p, about_team_event: [{ ...sampleSpot, alt: 'a'.repeat(altMax + 1) }] }) },
    sample('photos: team event pictures that are not a list', 'photos', { about_team_event: {} }),
    sample(`photos: an unknown field (${unknown})`, 'photos', { [unknown]: [] }),
    { label: 'photos: a required field missing', doc: 'photos', sql: "v_photos - 'reviews'", js: (p) => without(p, 'reviews') },
    { label: 'the fullest Photos content in three-byte letters, above the size limit', doc: 'photos', sql: 'v_over', js: () => fullest(WIDER) },
    sample('the name of the team event in the Photos document', 'photos', { team_event_title: '' }),
    sample('the years in the Reviews text', 'reviews', years(), 'v_reviews'),
    { label: 'markup in a page text', doc: 'process',
      sql: `pg_catalog.jsonb_set(v_process, '{heading}', '"<b>x</b>"'::jsonb)`, js: (p) => ({ ...p, heading: '<b>x</b>' }) },
  ]
  // The SQL that declares and fills the values the samples use.
  const declare = `  -- Values for the self-test below (nothing is stored): one picture, one
  -- year, the fixed photo spots alone, and the published documents the
  -- samples change.
  c_spot    CONSTANT jsonb := ${json(sampleSpot)};
  c_year    CONSTANT jsonb := ${json(sampleYear)};
  c_plain   CONSTANT jsonb := ${json(plain)};
  v_about   jsonb;
  v_photos  jsonb;
  v_reviews jsonb;
  v_process jsonb;
  v_fullest jsonb;
  v_over    jsonb;
  v_wide    jsonb;`
  const letters = (letter) => `pg_catalog.jsonb_object_agg(f.name, (SELECT pg_catalog.jsonb_agg(s.entry) FROM (SELECT CASE f.kind
      WHEN 'video' THEN pg_catalog.jsonb_build_object('video', ${quote(SAMPLE_ID)}, 'alt', pg_catalog.repeat(${letter}, ${videoAltMax}), 'caption', pg_catalog.repeat(${letter}, ${captionMax}))
      WHEN 'review' THEN pg_catalog.jsonb_build_object('video', ${quote(SAMPLE_ID)}, 'name', pg_catalog.repeat(${letter}, ${nameMax}), 'detail', pg_catalog.repeat(${letter}, ${detailMax}), 'quote', pg_catalog.repeat(${letter}, ${quoteMax}))
      WHEN 'year' THEN pg_catalog.jsonb_build_object('year', pg_catalog.repeat(${letter}, ${yearLength}), 'text', pg_catalog.repeat(${letter}, ${messageMax}), 'video', ${quote(SAMPLE_ID)})
      ELSE c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat(${letter}, ${altMax})) END AS entry
      FROM pg_catalog.generate_series(1, f.n)) AS s))`
  const wideLetter = `pg_catalog.chr(${WIDER.charCodeAt(0)})`
  const fill = `  v_about := ${publishedOf('about')};
  v_photos := ${publishedOf('photos')};
  v_reviews := ${publishedOf('reviews')};
  v_process := ${publishedOf('process')};
  -- The fullest Photos content: every place of every list used, every text
  -- at its longest, in plain letters and in three-byte letters.
  SELECT
    ${letters("'a'")},
    ${letters(wideLetter)}
  INTO v_fullest, v_over
  FROM (VALUES
${lists.map(([name, n, kind]) => `    (${quote(name)}, ${n}, ${quote(kind)})`).join(',\n')}
  ) AS f(name, n, kind);
  -- Between the earlier and the new size limit: the fixed photo spots,
  -- every team event picture described at full length and every year with
  -- a message at full length, in three-byte letters.
  v_wide := c_plain
    || pg_catalog.jsonb_build_object('about_team_event', (SELECT pg_catalog.jsonb_agg(
         c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat(${wideLetter}, ${altMax})))
         FROM pg_catalog.generate_series(1, ${eventMax})))
    || pg_catalog.jsonb_build_object('year_recaps', (SELECT pg_catalog.jsonb_agg(
         c_year || pg_catalog.jsonb_build_object('text', pg_catalog.repeat(${wideLetter}, ${messageMax})))
         FROM pg_catalog.generate_series(1, ${yearMax})));
  -- The size samples must have the sizes they are meant to have.
  IF pg_catalog.octet_length(v_fullest::text) > ${limit.after}
     OR pg_catalog.octet_length(v_wide::text) NOT BETWEEN ${limit.before + 1} AND ${limit.after}
     OR pg_catalog.octet_length(v_over::text) <= ${limit.after} THEN
    v_problems := v_problems || 'a size sample of the self-test does not have its intended size'::text;
  END IF;`
  const rows = (list) => list.map((s) => `      (${quote(s.label)}, ${quote(s.doc)},\n        ${s.sql})`).join(',\n')
  return { accepted, refused, parts, sizes, sql: { declare, fill, accepted: rows(accepted), refused: rows(refused) } }
}

// ---- The migration ----

function buildMigration(fns) {
  const bodies = bodiesOf(fns)
  const test = selfTest()
  const { titleMax, textMax, eventMax, yearMax, yearLength, messageMax } = test.parts
  return `-- =====================================================================
-- PROPOSED / NOT APPROVED for the shared database.
-- Do not run this file against the shared database until the project
-- owner has approved it. Generated by tools/website-sql/build-w8.mjs; do
-- not edit by hand (change the generator or its sources and rebuild).
--
-- W8: the years in review and a team event on the team's page. After W7
-- (${W7_FILE}, which must be applied first),
-- two page documents of the Website CMS get more fields:
${wrap(addedList, '--   ')}
-- (the name of a team event, one line of up to ${titleMax} characters, and its
-- description, up to ${textMax} characters that may run over several lines; up to
-- ${eventMax} pictures of that event; up to ${yearMax} years in review, each with its
-- ${yearLength} characters, the company's message of up to ${messageMax} characters and an
-- uploaded recap video, where a year may have a message only or a video
-- only). A larger size limit:
${wrap(limitList, '--   ')}
--
-- The new fields are OPTIONAL and a larger limit still accepts the smaller
-- content. Content stored before W8 stays valid as it is, so NO STORED ROW
-- IS CHANGED: no seed, no update, no delete. The website fills a missing
-- field in itself (no team event, no year). No list of before gets more
-- room.
--
-- What changes:
--   1. The CHECK constraint website_versions_fields_check (allowed field
--      names of a version) also lists the new names.
--   2. braunwork_private.website_validate_content: the embedded page rules
--      get the new fields and the limit. Everything else in the function
--      is the W7 text: a field listed as optional may be missing and is
--      checked like every other field when present. Contact and Footer
--      rules and the helper website_validate_fields are unchanged.
--   3. public.website_save_draft: only its lists of field names (About and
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
-- ROLLBACK. Rollback: ${W8_ROLLBACK_FILE}
-- (possible only while no stored version uses a new field or the limit
-- that W8 adds).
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
    RAISE EXCEPTION 'W8 preflight failed: W7 is not applied.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint AS c
             WHERE c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
               AND c.conname = 'website_versions_fields_check'
               AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${allAdded[0]}''%') THEN
    RAISE EXCEPTION 'W8 preflight failed: W8 is already applied.';
  END IF;
  IF (SELECT pg_catalog.array_agg(d.doc_key ORDER BY d.doc_key) FROM braunwork_private.website_documents AS d)
     IS DISTINCT FROM (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.unnest(ARRAY[${keyList(ALL_KEYS)}]::text[]) AS k) THEN
    v_problems := v_problems || 'website_documents does not hold exactly the nine documents'::text;
  END IF;
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W7 one'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM braunwork_private.website_document_versions AS v
             WHERE ${usesAddedField('v')}) THEN
    v_problems := v_problems || 'a stored version already uses a new field'::text;
  END IF;

  -- Every website function must be exactly the generated W7 function
  -- (two of them have the W7 text, the others still their W2 text).
${functionCheck('generated W7', bodies.all, bodies.w7)}

  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W8 preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

-- Fingerprints of what must not change (compared again in the post-checks).
${fingerprintSql('braunwork.w8')}

-- =====================================================================
-- 1. Allowed field names (CHECK constraint): the new names are added
-- =====================================================================
${fieldsConstraintSql(w8FieldsOf)}

-- =====================================================================
-- 2. Content rules: the validator (owned by postgres)
-- =====================================================================
${statement(fns.w8[VALIDATOR])}

-- =====================================================================
-- 3. website_save_draft: the W7 text with the longer field lists. Replaced
--    while acting as its owner role (temporary SET-only membership and
--    temporary CREATE on schema public, both removed again below).
-- =====================================================================
${tempAccessStart('braunwork.w8')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w8[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w8')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT). Any mismatch aborts the transaction.
-- =====================================================================
${fingerprintSql('braunwork.w8')}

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
  -- Two have the generated W8 text; the others still have their text.
${functionCheck('expected', bodies.all, bodies.w8)}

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
    RAISE EXCEPTION 'W8 post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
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
-- Rollback of ${W8_FILE}. Generated by
-- tools/website-sql/build-w8.mjs; do not edit by hand.
--
-- Puts the rules back to the W7 state: the W7 field-name constraint, the
-- W7 text of website_validate_content (with the earlier size limit,
-- ${limitBack}) and of website_save_draft.
--
-- It changes and deletes NO stored row. That is why it REFUSES to run
-- while any stored version uses a new field or is larger than the earlier
-- size limit: the version history cannot be changed, and the W7 rules
-- would not accept such a version. Before the first such save it runs;
-- after it, the way back is a new, reviewed migration. The new fields:
${wrap(addedList, '--   ')}
--
-- Run the backend and website of before W8 afterwards (the newer ones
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
    RAISE EXCEPTION 'W8 rollback preflight failed: W7 is not applied.';
  END IF;
${constraintState(true)}
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'W8 rollback preflight failed: W8 is not applied.';
  END IF;
  SELECT count(*) INTO v_n FROM braunwork_private.website_document_versions AS v
  WHERE ${usesAddedField('v')};
  SELECT count(*) INTO v_big FROM braunwork_private.website_document_versions AS v
  WHERE ${aboveEarlierLimit('v')};
  IF v_n > 0 OR v_big > 0 THEN
    RAISE EXCEPTION 'W8 rollback refused: % stored version(s) use a new field, % are larger than the earlier size limit. Nothing was changed.', v_n, v_big;
  END IF;
  -- Only the expected functions are replaced.
${functionCheck('expected', bodies.all, bodies.w8)}
  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W8 rollback preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

${fingerprintSql('braunwork.w8rb')}

-- =====================================================================
-- 1. The W7 field-name constraint
-- =====================================================================
${fieldsConstraintSql(w7FieldsOf)}

-- =====================================================================
-- 2. The W7 validator
-- =====================================================================
${statement(fns.w7[VALIDATOR])}

-- =====================================================================
-- 3. The W7 text of website_save_draft, acting as its owner role
-- =====================================================================
${tempAccessStart('braunwork.w8rb')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w7[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w8rb')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT)
-- =====================================================================
${fingerprintSql('braunwork.w8rb')}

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
${functionCheck('generated W7', bodies.all, bodies.w7)}
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W7 one'::text;
  END IF;
  FOR v_doc IN
    SELECT v.id, v.doc_key, v.content FROM braunwork_private.website_document_versions AS v
  LOOP
    BEGIN
      PERFORM braunwork_private.website_validate_content(v_doc.doc_key, v_doc.content);
    EXCEPTION WHEN OTHERS THEN
      v_problems := v_problems || ('a stored version fails the W7 rules: ' || v_doc.doc_key || ' ' || v_doc.id);
    END;
  END LOOP;
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W8 rollback post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
`
}

export function build() {
  requireCompatible()
  const fns = buildFunctions()
  const files = { [W8_FILE]: buildMigration(fns), [W8_ROLLBACK_FILE]: buildRollback(fns) }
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
