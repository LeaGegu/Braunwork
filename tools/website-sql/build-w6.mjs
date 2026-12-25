// Builds the W6 migration and its rollback: more picture places and a
// description per further service in the Website CMS.
//
//   - Services gets one optional field: a short description of each further
//     service, kept by its place in the list of names (other_descriptions).
//   - Photos gets optional lists: pictures of each material group
//     (materials_group_1..6) and further pictures of each further service
//     (services_other_more_1..8).
//   - A service tile may have more further pictures (services_more_1..6: up
//     to 15 instead of 7), and the Photos document a larger size limit.
//
// Content that was stored before W6 stays valid as it is (a list that may
// hold more entries still accepts the fewer it held; a larger limit still
// accepts the smaller content), so W6 changes no stored row. It only widens
// the rules, the same three things W3, W4 and W5 widened:
//
//   1. the CHECK constraint that lists the allowed field names;
//   2. braunwork_private.website_validate_content (new embedded rules);
//   3. public.website_save_draft (the longer lists of field names, of
//      Services and of Photos).
//
// Sources, so that nothing is retyped by hand:
//   - the generated W5 functions (build-w5.mjs, which builds on the W4, W3
//     and W2 generators), changed only by the substitutions below; the
//     rollback puts the W5 text back unchanged;
//   - tools/website-sql/w6-inputs.json: the rules as W6 embeds them (taken
//     from shared/websiteContentSpec.js on 2026-12-25). Once W6 is applied
//     that file is final, like w2- to w5-inputs.json.
//
// Usage:  node tools/website-sql/build-w6.mjs          (writes both files)
//         node tools/website-sql/build-w6.mjs --check  (exit 1 if a file differs)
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
import { W5_FILE, W5_INPUTS, build as buildW5 } from './build-w5.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const W6_INPUTS = JSON.parse(fs.readFileSync(path.join(HERE, 'w6-inputs.json'), 'utf8'))
export const W6_FILE = 'backend/sql/w6_website_more_places.sql'
export const W6_ROLLBACK_FILE = 'backend/sql/w6_website_more_places_rollback.sql'
export { W5_FILE }

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const pageKeys = W6_INPUTS.pageKeys
const sorted = (fields) => Object.keys(fields).sort()
const w5FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W5_INPUTS.specs[key].fields)
const w6FieldsOf = (key) => W1_FIELDS[key] ?? sorted(W6_INPUTS.specs[key].fields)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// The documents that get fields, with the names of those fields (in the
// order of the rules file).
export const addedFields = Object.fromEntries(pageKeys
  .map((key) => [key, Object.keys(W6_INPUTS.specs[key].fields).filter((name) => !Object.hasOwn(W5_INPUTS.specs[key].fields, name))])
  .filter(([, names]) => names.length > 0))
// The lists that may hold more entries: [{ doc, name, before, after }].
export const widenedLists = pageKeys.flatMap((key) => Object.entries(W5_INPUTS.specs[key].fields)
  .filter(([name, rule]) => !same(W6_INPUTS.specs[key].fields[name], rule))
  .map(([name, rule]) => ({ doc: key, name, before: rule[2], after: W6_INPUTS.specs[key].fields[name][2] })))
// The documents whose size limit rises.
export const raisedLimits = Object.fromEntries(pageKeys
  .filter((key) => W6_INPUTS.specs[key].maxBytes !== W5_INPUTS.specs[key].maxBytes)
  .map((key) => [key, { before: W5_INPUTS.specs[key].maxBytes, after: W6_INPUTS.specs[key].maxBytes }]))
const changedKeys = Object.keys(addedFields)
const allAdded = Object.values(addedFields).flat()
// The fields W3, W4 and W5 added: the constraint of the W5 state lists them.
const earlierAdded = pageKeys.flatMap((key) => W5_INPUTS.specs[key].optional)

// What W6 may be built on: the same documents as W5, every W5 field with
// its W5 rule or the same list with room for more entries, every optional
// field still optional. The only differences: added fields, each of them
// optional; lists whose most entries grew (never shrank, nothing else of
// the rule changed); a size limit that grew (never one that shrank), only
// for a document that gets fields or room.
function requireCompatible() {
  if (!same(pageKeys, W5_INPUTS.pageKeys)) throw new Error('W6: the page documents differ from W5')
  for (const key of pageKeys) {
    const before = W5_INPUTS.specs[key]
    const after = W6_INPUTS.specs[key]
    if (after.maxBytes < before.maxBytes) throw new Error(`W6: the size limit of ${key} is smaller than in W5`)
    for (const [name, rule] of Object.entries(before.fields)) {
      const next = after.fields[name]
      if (same(next, rule)) continue
      const isList = (rule[0] === 'o' || rule[0] === 'l') && next?.[0] === rule[0]
      const onlyMore = isList && next.length === rule.length && next[1] === rule[1] && next[2] > rule[2]
        && same(next.slice(3), rule.slice(3))
      if (!onlyMore) throw new Error(`W6: rule of ${key}.${name} differs from W5 in more than the most entries of a list`)
    }
    const added = Object.keys(after.fields).filter((name) => !Object.hasOwn(before.fields, name))
    if (!same(after.optional, [...before.optional, ...added])) {
      throw new Error(`W6: the optional fields of ${key} must be those of W5 followed by exactly the added fields`)
    }
    const widened = widenedLists.some((list) => list.doc === key)
    if (after.maxBytes !== before.maxBytes && added.length === 0 && !widened) throw new Error(`W6: the size limit of ${key} changed without a new field`)
  }
  if (changedKeys.length === 0) throw new Error('W6: nothing to add')
}

// The page rules as the database reads them: per document its size limit,
// its fields and, where there are any, the names of the optional fields.
export function pagesSpecJson() {
  return Object.fromEntries(pageKeys.map((key) => [key, {
    max_bytes: W6_INPUTS.specs[key].maxBytes,
    fields: W6_INPUTS.specs[key].fields,
    ...(W6_INPUTS.specs[key].optional.length > 0 ? { optional: W6_INPUTS.specs[key].optional } : {}),
  }]))
}

// w2: every website function as W2 created it; w3 to w6: the two functions
// that W3, W4, W5 and W6 replace, with the text of that state.
function buildFunctions() {
  const { functions } = buildW5()
  const { w2, w3, w4, w5 } = functions
  const pages = asciiJson(pagesSpecJson())
  if (pages.includes("'") || pages.includes('$')) throw new Error('page rules must not contain quotes or dollar signs')
  const w6 = {}
  // The validator: only the embedded rules. How an optional field is
  // treated is W3's text, word for word; how the size limit is checked is
  // W2's text, word for word (it reads max_bytes from these rules).
  w6[VALIDATOR] = mapBody(w5[VALIDATOR], (body) => {
    const constant = body.split('\n').filter((line) => line.startsWith('  c_pages CONSTANT jsonb := '))
    if (constant.length !== 1) throw new Error('W5 validator: expected one c_pages line')
    return replaceOnce(body, constant[0], `  c_pages CONSTANT jsonb := '${pages}'::jsonb;`, 'validator constant')
  })
  w6[SAVE] = mapBody(w5[SAVE], (body) => changedKeys.reduce((text, key) => replaceOnce(text,
    `WHEN ${quote(key)} THEN ${textArray(w5FieldsOf(key))}`,
    `WHEN ${quote(key)} THEN ${textArray(w6FieldsOf(key))}`, `website_save_draft field list of ${key}`), body))
  return { w2, w3, w4, w5, w6 }
}

// The text of every website function at each state, keyed by name.
function bodiesOf(fns) {
  const w2 = { ...Object.fromEntries(Object.entries(fns.w2).map(([name, fn]) => [name, bodyText(fn.bodyLines)])), [HELPER]: helperBody }
  const w5 = { ...w2, [VALIDATOR]: bodyText(fns.w5[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w5[SAVE].bodyLines) }
  const w6 = { ...w5, [VALIDATOR]: bodyText(fns.w6[VALIDATOR].bodyLines), [SAVE]: bodyText(fns.w6[SAVE].bodyLines) }
  return { w5, w6, all: Object.keys(w2) }
}

// md5 of the text of the two functions W6 replaces, before (W5) and after
// (W6), keyed by signature: what the shared-stage tool expects to read
// from the database's own catalog.
export function functionTextMd5() {
  const fns = buildFunctions()
  const md5 = (fn) => crypto.createHash('md5').update(bodyText(fn.bodyLines), 'utf8').digest('hex')
  return Object.fromEntries([VALIDATOR, SAVE].map((name) => [signatures[name], { w5: md5(fns.w5[name]), w6: md5(fns.w6[name]) }]))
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

// Where a stored version has more entries in a widened list than the W5
// rules allow (grouped by document and earlier limit).
const widenedGroups = Object.values(Object.groupBy(widenedLists, (list) => `${list.doc}:${list.before}`))
const usesRoom = (alias) => widenedGroups.map((lists) => `(${alias}.doc_key = ${quote(lists[0].doc)} AND EXISTS (
          SELECT 1 FROM pg_catalog.unnest(ARRAY[${keyList(lists.map((list) => list.name))}]::text[]) AS w(name)
          WHERE pg_catalog.jsonb_array_length(CASE WHEN pg_catalog.jsonb_typeof(${alias}.content -> w.name) = 'array'
                                                   THEN ${alias}.content -> w.name END) > ${lists[0].before}))`).join('\n       OR ')

// Where a stored version is larger than the size limit of before W6.
const aboveEarlierLimit = (alias) => Object.entries(raisedLimits)
  .map(([key, { before }]) => `(${alias}.doc_key = ${quote(key)} AND pg_catalog.octet_length(${alias}.content::text) > ${before})`)
  .join('\n       OR ')

// The field-name constraint: it lists every field W3, W4 and W5 added, and
// the fields W6 adds (added = true) or none of them (added = false).
const constraintState = (added) => `  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint AS c
  WHERE c.contype = 'c' AND c.connamespace = 'braunwork_private'::pg_catalog.regnamespace
    AND c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
    AND c.conname = 'website_versions_fields_check' AND c.convalidated
    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%reviews%'
${earlierAdded.map((name) => `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`).join('\n')}
${allAdded.map((name) => `    AND pg_catalog.pg_get_constraintdef(c.oid) ${added ? '' : 'NOT '}LIKE '%''${name}''%'`).join('\n')};`

const addedList = changedKeys.map((key) => `${key}: ${addedFields[key].join(', ')}`).join('; ')
const roomList = widenedLists.map((list) => `${list.doc}.${list.name}: ${list.before} -> ${list.after}`).join('; ')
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
// samples that build on published content add little to it (short texts),
// so a published document near its size limit cannot make them fail.

// A made-up ID that belongs to no photo and no video (the one W3 to W5 use).
const SAMPLE_ID = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
const sampleSpot = Object.freeze({ image: SAMPLE_ID, alt: 'A sample picture', focus: 'center' })
const unusedSpot = Object.freeze({ image: '', alt: '', focus: 'center' })
const sampleVideo = Object.freeze({ video: SAMPLE_ID, alt: 'A sample video', caption: 'On site' })
const noVideo = Object.freeze({ video: '', alt: '', caption: '' })
const WIDE = String.fromCharCode(233)      // two bytes in the database
const WIDER = String.fromCharCode(8364)    // three bytes in the database
const copies = (value, n) => Array.from({ length: n }, () => structuredClone(value))
const json = (value) => {
  const text = asciiJson(value)
  if (text.includes("'") || text.includes('$')) throw new Error('a sample must not contain quotes or dollar signs')
  return `'${text}'::jsonb`
}
const without = (content, name) => Object.fromEntries(Object.entries(content).filter(([key]) => key !== name))

// The shapes the samples are written for, checked against the W6 rules.
function sampleParts() {
  const groups = addedFields.photos?.filter((name) => name.startsWith('materials_group_')) ?? []
  const others = addedFields.photos?.filter((name) => name.startsWith('services_other_more_')) ?? []
  if (!same(addedFields, { services: ['other_descriptions'], photos: [...groups, ...others] }) || groups.length === 0 || others.length === 0) {
    throw new Error('W6: the self-test is written for services.other_descriptions, photos.materials_group_N and photos.services_other_more_N')
  }
  if (widenedLists.length === 0 || widenedLists.some((list) => list.doc !== 'photos' || !/^services_more_\d$/.test(list.name))) {
    throw new Error('W6: the self-test is written for more room in photos.services_more_N only')
  }
  if (!same(Object.keys(raisedLimits), ['photos'])) throw new Error('W6: the self-test is written for a larger Photos limit only')
  const services = W6_INPUTS.specs.services.fields
  const photos = W6_INPUTS.specs.photos
  const [dType, dMin, dMax, dCharMin, dCharMax] = services.other_descriptions
  if (dType !== 'l' || dMin !== dMax || dCharMin !== 0) throw new Error('W6: other_descriptions is not a fixed list of texts that may be empty')
  if (dMin !== photos.fields.services_other[1]) throw new Error('W6: one description per further service')
  const spotShape = photos.fields.services[3]
  const videoShape = photos.fields.home_video[3]
  const listOf = (name) => {
    const [type, min, max, fields] = photos.fields[name]
    if (type !== 'o' || min !== 0 || !same(fields, spotShape)) throw new Error(`W6: ${name} is not an open list of photo spots`)
    return max
  }
  // The fixed photo spots alone: every required list with its fewest
  // entries, each showing the built-in photo; no optional field.
  const plain = Object.fromEntries(Object.entries(photos.fields)
    .filter(([name]) => !photos.optional.includes(name))
    .map(([name, [type, min, , fields]]) => {
      if (type !== 'o' || !same(fields, spotShape)) throw new Error(`W6: ${name} is not a list of photo spots`)
      return [name, copies(unusedSpot, min)]
    }))
  // Every Photos field with its most entries: [name, entries, is a video].
  const lists = Object.entries(photos.fields).map(([name, [type, , max, fields]]) => {
    if (type !== 'o' || !(same(fields, spotShape) || same(fields, videoShape))) throw new Error(`W6: ${name} is neither photo nor video spots`)
    return [name, max, same(fields, videoShape)]
  })
  return {
    groups, others, groupMax: listOf(groups[0]), otherMax: listOf(others[0]), widened: widenedLists,
    places: dMin, descriptionMax: dCharMax, plain, lists,
    altMax: spotShape.alt[2], videoAltMax: videoShape.alt[2], captionMax: videoShape.caption[2],
    limit: raisedLimits.photos,
  }
}

export function selfTest() {
  const parts = sampleParts()
  const { groups, others, groupMax, otherMax, widened, places, descriptionMax, plain, lists, altMax, videoAltMax, captionMax, limit } = parts
  const many = (name, n, spot = 'c_spot') => `pg_catalog.jsonb_build_object(${quote(name)},
          (SELECT pg_catalog.jsonb_agg(${spot}) FROM pg_catalog.generate_series(1, ${n})))`
  const firstWide = widened[0]
  const lastWide = widened.at(-1)
  const firstGroup = groups[0]
  const lastGroup = groups.at(-1)
  const firstOther = others[0]
  const lastOther = others.at(-1)
  // A field name past the last of each new kind.
  const nextOf = (names) => names.at(-1).replace(/\d+$/, (n) => String(Number(n) + 1))
  const unknownGroup = nextOf(groups)
  const unknownOther = nextOf(others)
  for (const name of [unknownGroup, unknownOther]) {
    if (Object.hasOwn(W6_INPUTS.specs.photos.fields, name)) throw new Error(`W6: the unknown field ${name} of the self-test exists`)
  }
  // Descriptions: none, one, every one at its longest.
  const blank = Array.from({ length: places }, () => '')
  const oneDescribed = ['Layouts and 3D views before anything is built', ...blank.slice(1)]
  const longest = Array.from({ length: places }, () => 'd'.repeat(descriptionMax))
  const withText = (index, text) => blank.map((value, position) => (position === index ? text : value))
  // Every field W3, W4 and W5 added to Photos with its fewest entries, none in use.
  const earlierPhotos = Object.fromEntries(W5_INPUTS.specs.photos.optional.map((name) => {
    const [, min, , fields] = W6_INPUTS.specs.photos.fields[name]
    return [name, copies(Object.hasOwn(fields, 'video') ? noVideo : unusedSpot, min)]
  }))
  const allNewEmpty = Object.fromEntries(addedFields.photos.map((name) => [name, []]))
  // The fullest Photos content: every place of every list used, every
  // description and caption at its longest; in plain letters (it must fit)
  // and in three-byte letters (it must not).
  const fullest = (letter) => Object.fromEntries(lists.map(([name, n, video]) => [name, Array.from({ length: n }, () => (video
    ? { video: SAMPLE_ID, alt: letter.repeat(videoAltMax), caption: letter.repeat(captionMax) }
    : { image: SAMPLE_ID, alt: letter.repeat(altMax), focus: 'center' }))]))
  // Between the earlier and the new size limit: the fixed spots and every
  // widened list at its new most, with descriptions of two-byte letters.
  const wide = () => ({
    ...structuredClone(plain),
    ...Object.fromEntries(widened.map((list) => [list.name, copies({ ...sampleSpot, alt: WIDE.repeat(altMax) }, list.after)])),
  })
  // The sizes the size samples are meant to have, checked here in
  // JavaScript and again in the database.
  const sizes = { fullest: jsonbTextLength(fullest('a')), wide: jsonbTextLength(wide()), over: jsonbTextLength(fullest(WIDER)) }
  if (sizes.fullest > limit.after || sizes.wide <= limit.before || sizes.wide > limit.after || sizes.over <= limit.after) {
    throw new Error(`W6: a size sample does not have its intended size (${JSON.stringify(sizes)})`)
  }

  // `js` gets the published content of the sample's own document.
  const accepted = [
    { label: 'the published services text as it is', doc: 'services', sql: 'v_services', js: (p) => ({ ...p }) },
    { label: 'services: no further service described', doc: 'services',
      sql: `v_services || ${json({ other_descriptions: blank })}`, js: (p) => ({ ...p, other_descriptions: [...blank] }) },
    { label: 'services: one further service described', doc: 'services',
      sql: `v_services || ${json({ other_descriptions: oneDescribed })}`, js: (p) => ({ ...p, other_descriptions: [...oneDescribed] }) },
    { label: `services: every description at its longest (${descriptionMax} characters)`, doc: 'services',
      sql: `v_services || ${json({ other_descriptions: longest })}`, js: (p) => ({ ...p, other_descriptions: [...longest] }) },
    { label: 'the published photos as they are', doc: 'photos', sql: 'v_photos', js: (p) => ({ ...p }) },
    { label: 'the fixed photo spots alone, without any later field', doc: 'photos', sql: 'c_plain', js: () => structuredClone(plain) },
    { label: `photos: ${firstWide.after} further pictures in ${firstWide.name}`, doc: 'photos',
      sql: `v_photos || ${many(firstWide.name, firstWide.after)}`, js: (p) => ({ ...p, [firstWide.name]: copies(sampleSpot, firstWide.after) }) },
    { label: `photos: ${lastWide.after} further pictures in ${lastWide.name}`, doc: 'photos',
      sql: `v_photos || ${many(lastWide.name, lastWide.after)}`, js: (p) => ({ ...p, [lastWide.name]: copies(sampleSpot, lastWide.after) }) },
    { label: `photos: ${firstWide.before} further pictures in ${firstWide.name}, as before`, doc: 'photos',
      sql: `v_photos || ${many(firstWide.name, firstWide.before)}`, js: (p) => ({ ...p, [firstWide.name]: copies(sampleSpot, firstWide.before) }) },
    { label: `photos: one picture of a material group (${firstGroup})`, doc: 'photos',
      sql: `v_photos || ${json({ [firstGroup]: [sampleSpot] })}`, js: (p) => ({ ...p, [firstGroup]: [{ ...sampleSpot }] }) },
    { label: `photos: every place of ${lastGroup} used (${groupMax})`, doc: 'photos',
      sql: `v_photos || ${many(lastGroup, groupMax)}`, js: (p) => ({ ...p, [lastGroup]: copies(sampleSpot, groupMax) }) },
    { label: `photos: one further picture of a further service (${firstOther})`, doc: 'photos',
      sql: `v_photos || ${json({ [firstOther]: [sampleSpot] })}`, js: (p) => ({ ...p, [firstOther]: [{ ...sampleSpot }] }) },
    { label: `photos: every place of ${lastOther} used (${otherMax})`, doc: 'photos',
      sql: `v_photos || ${many(lastOther, otherMax)}`, js: (p) => ({ ...p, [lastOther]: copies(sampleSpot, otherMax) }) },
    { label: 'photos: an entry without a photo in a list of group pictures', doc: 'photos',
      sql: `v_photos || ${json({ [firstGroup]: [unusedSpot] })}`, js: (p) => ({ ...p, [firstGroup]: [{ ...unusedSpot }] }) },
    { label: 'photos: every new list empty', doc: 'photos',
      sql: `v_photos || ${json(allNewEmpty)}`, js: (p) => ({ ...p, ...structuredClone(allNewEmpty) }) },
    { label: 'photos: the new fields next to every earlier one, all at their fewest', doc: 'photos',
      sql: `c_plain || ${json({ ...earlierPhotos, ...allNewEmpty })}`,
      js: () => ({ ...structuredClone(plain), ...structuredClone(earlierPhotos), ...structuredClone(allNewEmpty) }) },
    { label: 'a Photos content between the earlier and the new size limit', doc: 'photos', sql: 'v_wide', js: () => wide() },
    { label: 'the fullest Photos content, every text at its longest in plain letters', doc: 'photos', sql: 'v_fullest', js: () => fullest('a') },
  ]
  const refused = [
    { label: `services: ${places - 1} descriptions`, doc: 'services',
      sql: `v_services || ${json({ other_descriptions: blank.slice(1) })}`, js: (p) => ({ ...p, other_descriptions: blank.slice(1) }) },
    { label: `services: ${places + 1} descriptions`, doc: 'services',
      sql: `v_services || ${json({ other_descriptions: [...blank, ''] })}`, js: (p) => ({ ...p, other_descriptions: [...blank, ''] }) },
    { label: `services: a description of ${descriptionMax + 1} characters`, doc: 'services',
      sql: `v_services || ${json({ other_descriptions: withText(2, 'd'.repeat(descriptionMax + 1)) })}`,
      js: (p) => ({ ...p, other_descriptions: withText(2, 'd'.repeat(descriptionMax + 1)) }) },
    { label: 'services: a description with a line break', doc: 'services',
      sql: `v_services || ${json({ other_descriptions: withText(1, 'Two\nlines') })}`, js: (p) => ({ ...p, other_descriptions: withText(1, 'Two\nlines') }) },
    { label: 'services: a description with a space at the end', doc: 'services',
      sql: `v_services || ${json({ other_descriptions: withText(1, 'Design ') })}`, js: (p) => ({ ...p, other_descriptions: withText(1, 'Design ') }) },
    { label: 'services: a description with markup', doc: 'services',
      sql: `v_services || ${json({ other_descriptions: withText(1, 'a <b> tag') })}`, js: (p) => ({ ...p, other_descriptions: withText(1, 'a <b> tag') }) },
    { label: 'services: descriptions that are not a list', doc: 'services',
      sql: `v_services || ${json({ other_descriptions: {} })}`, js: (p) => ({ ...p, other_descriptions: {} }) },
    { label: 'services: a description that is not text', doc: 'services',
      sql: `v_services || ${json({ other_descriptions: [1, ...blank.slice(1)] })}`, js: (p) => ({ ...p, other_descriptions: [1, ...blank.slice(1)] }) },
    { label: 'services: a required field missing', doc: 'services', sql: "v_services - 'heading'", js: (p) => without(p, 'heading') },
    { label: `photos: one picture too many in ${firstWide.name}`, doc: 'photos',
      sql: `v_photos || ${many(firstWide.name, firstWide.after + 1)}`, js: (p) => ({ ...p, [firstWide.name]: copies(sampleSpot, firstWide.after + 1) }) },
    { label: `photos: one picture too many in ${lastGroup}`, doc: 'photos',
      sql: `v_photos || ${many(lastGroup, groupMax + 1)}`, js: (p) => ({ ...p, [lastGroup]: copies(sampleSpot, groupMax + 1) }) },
    { label: `photos: one picture too many in ${lastOther}`, doc: 'photos',
      sql: `v_photos || ${many(lastOther, otherMax + 1)}`, js: (p) => ({ ...p, [lastOther]: copies(sampleSpot, otherMax + 1) }) },
    { label: `photos: an unknown field (${unknownGroup})`, doc: 'photos',
      sql: `v_photos || ${json({ [unknownGroup]: [] })}`, js: (p) => ({ ...p, [unknownGroup]: [] }) },
    { label: `photos: an unknown field (${unknownOther})`, doc: 'photos',
      sql: `v_photos || ${json({ [unknownOther]: [] })}`, js: (p) => ({ ...p, [unknownOther]: [] }) },
    { label: 'photos: a group picture that is not an uploaded photo', doc: 'photos',
      sql: `v_photos || ${json({ [firstGroup]: [{ ...unusedSpot, image: 'photo.jpg' }] })}`,
      js: (p) => ({ ...p, [firstGroup]: [{ ...unusedSpot, image: 'photo.jpg' }] }) },
    { label: 'photos: a video spot among the further pictures of a further service', doc: 'photos',
      sql: `v_photos || ${json({ [firstOther]: [sampleVideo] })}`, js: (p) => ({ ...p, [firstOther]: [{ ...sampleVideo }] }) },
    { label: 'photos: a group picture with a key too many', doc: 'photos',
      sql: `v_photos || ${json({ [firstGroup]: [{ ...sampleSpot, caption: '' }] })}`, js: (p) => ({ ...p, [firstGroup]: [{ ...sampleSpot, caption: '' }] }) },
    { label: 'photos: a group picture with an unknown framing', doc: 'photos',
      sql: `v_photos || ${json({ [firstGroup]: [{ ...sampleSpot, focus: 'middle' }] })}`, js: (p) => ({ ...p, [firstGroup]: [{ ...sampleSpot, focus: 'middle' }] }) },
    { label: `photos: a description of ${altMax + 1} characters for a further service's picture`, doc: 'photos',
      sql: `v_photos || pg_catalog.jsonb_build_object(${quote(firstOther)}, pg_catalog.jsonb_build_array(
          c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat('a', ${altMax + 1}))))`,
      js: (p) => ({ ...p, [firstOther]: [{ ...sampleSpot, alt: 'a'.repeat(altMax + 1) }] }) },
    { label: 'photos: group pictures that are not a list', doc: 'photos',
      sql: `v_photos || ${json({ [firstGroup]: {} })}`, js: (p) => ({ ...p, [firstGroup]: {} }) },
    { label: 'photos: a required field missing', doc: 'photos', sql: "v_photos - 'materials'", js: (p) => without(p, 'materials') },
    { label: 'the fullest Photos content in three-byte letters, above the size limit', doc: 'photos', sql: 'v_over', js: () => fullest(WIDER) },
    { label: 'the descriptions in the Photos document', doc: 'photos',
      sql: `v_photos || ${json({ other_descriptions: blank })}`, js: (p) => ({ ...p, other_descriptions: [...blank] }) },
    { label: 'group pictures in the Materials text', doc: 'materials',
      sql: `v_materials || ${json({ [firstGroup]: [] })}`, js: (p) => ({ ...p, [firstGroup]: [] }) },
    { label: 'further pictures of a further service in the Services text', doc: 'services',
      sql: `v_services || ${json({ [firstOther]: [] })}`, js: (p) => ({ ...p, [firstOther]: [] }) },
    { label: 'markup in a page text', doc: 'process',
      sql: `pg_catalog.jsonb_set(v_process, '{heading}', '"<b>x</b>"'::jsonb)`, js: (p) => ({ ...p, heading: '<b>x</b>' }) },
  ]
  // The SQL that declares and fills the values the samples use.
  const declare = `  -- Values for the self-test below (nothing is stored): one picture, an
  -- unused photo spot, the fixed photo spots alone, and the published
  -- documents the samples change.
  c_spot       CONSTANT jsonb := ${json(sampleSpot)};
  c_plain      CONSTANT jsonb := ${json(plain)};
  v_services   jsonb;
  v_photos     jsonb;
  v_materials  jsonb;
  v_process    jsonb;
  v_fullest    jsonb;
  v_over       jsonb;
  v_wide       jsonb;`
  const letters = (letter) => `pg_catalog.jsonb_object_agg(f.name, (SELECT pg_catalog.jsonb_agg(s.entry) FROM (SELECT CASE WHEN f.video
      THEN pg_catalog.jsonb_build_object('video', ${quote(SAMPLE_ID)}, 'alt', pg_catalog.repeat(${letter}, ${videoAltMax}), 'caption', pg_catalog.repeat(${letter}, ${captionMax}))
      ELSE c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat(${letter}, ${altMax})) END AS entry
      FROM pg_catalog.generate_series(1, f.n)) AS s))`
  const fill = `  v_services := ${publishedOf('services')};
  v_photos := ${publishedOf('photos')};
  v_materials := ${publishedOf('materials')};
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
  -- Between the earlier and the new size limit: the fixed photo spots and
  -- every widened list at its new most, with descriptions of two-byte
  -- letters.
  SELECT c_plain || pg_catalog.jsonb_object_agg(f.name, (SELECT pg_catalog.jsonb_agg(
      c_spot || pg_catalog.jsonb_build_object('alt', pg_catalog.repeat(pg_catalog.chr(${WIDE.charCodeAt(0)}), ${altMax})))
      FROM pg_catalog.generate_series(1, f.n)))
  INTO v_wide
  FROM (VALUES
${widened.map((list) => `    (${quote(list.name)}, ${list.after})`).join(',\n')}
  ) AS f(name, n);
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
  return `-- =====================================================================
-- PROPOSED / NOT APPROVED for the shared database.
-- Do not run this file against the shared database until the project
-- owner has approved it. Generated by tools/website-sql/build-w6.mjs; do
-- not edit by hand (change the generator or its sources and rebuild).
--
-- W6: more picture places and a description per further service. After
-- W5 (${W5_FILE}, which must be applied
-- first), two page documents of the Website CMS get more fields:
${wrap(addedList, '--   ')}
-- (a short description of each further service, by its place in the list
-- of names; pictures of each material group; further pictures of each
-- further service). Lists that may hold more entries:
${wrap(roomList, '--   ')}
-- (the further pictures of a service tile). A larger size limit:
${wrap(limitList, '--   ')}
--
-- The new fields are OPTIONAL, a list that may hold more entries still
-- accepts the fewer it held, and a larger limit still accepts the smaller
-- content. Content stored before W6 stays valid as it is, so NO STORED ROW
-- IS CHANGED: no seed, no update, no delete. The website fills a missing
-- field in itself (no description, no further pictures).
--
-- What changes:
--   1. The CHECK constraint website_versions_fields_check (allowed field
--      names of a version) also lists the new names.
--   2. braunwork_private.website_validate_content: the embedded page rules
--      get the new fields, the room and the limit. Everything else in the
--      function is the W5 text: a field listed as optional may be missing
--      and is checked like every other field when present. Contact and
--      Footer rules and the helper website_validate_fields are unchanged.
--   3. public.website_save_draft: only its lists of field names (Services
--      and Photos) are longer. Owner and grants are kept (CREATE OR
--      REPLACE, acting as the owner role through a temporary membership
--      that is removed again in this transaction).
--
-- What does not change: every stored row, the documents, the other
-- functions, roles, memberships, table grants, policies, triggers. The
-- post-checks compare fingerprints taken before the change.
--
-- Run as postgres, in ONE psql session, with -v ON_ERROR_STOP=1, never
-- through \`supabase db push\`. Dry run: replace the final COMMIT with
-- ROLLBACK. Rollback: ${W6_ROLLBACK_FILE}
-- (possible only while no stored version uses a new field or the room or
-- the limit that W6 adds).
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
    RAISE EXCEPTION 'W6 preflight failed: W5 is not applied.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint AS c
             WHERE c.conrelid = 'braunwork_private.website_document_versions'::pg_catalog.regclass
               AND c.conname = 'website_versions_fields_check'
               AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${allAdded[0]}''%') THEN
    RAISE EXCEPTION 'W6 preflight failed: W6 is already applied.';
  END IF;
  IF (SELECT pg_catalog.array_agg(d.doc_key ORDER BY d.doc_key) FROM braunwork_private.website_documents AS d)
     IS DISTINCT FROM (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.unnest(ARRAY[${keyList(ALL_KEYS)}]::text[]) AS k) THEN
    v_problems := v_problems || 'website_documents does not hold exactly the nine documents'::text;
  END IF;
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W5 one'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM braunwork_private.website_document_versions AS v
             WHERE ${usesAddedField('v')}) THEN
    v_problems := v_problems || 'a stored version already uses a new field'::text;
  END IF;

  -- Every website function must be exactly the generated W5 function
  -- (two of them have the W5 text, the others still their W2 text).
${functionCheck('generated W5', bodies.all, bodies.w5)}

  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W6 preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

-- Fingerprints of what must not change (compared again in the post-checks).
${fingerprintSql('braunwork.w6')}

-- =====================================================================
-- 1. Allowed field names (CHECK constraint): the new names are added
-- =====================================================================
${fieldsConstraintSql(w6FieldsOf)}

-- =====================================================================
-- 2. Content rules: the validator (owned by postgres)
-- =====================================================================
${statement(fns.w6[VALIDATOR])}

-- =====================================================================
-- 3. website_save_draft: the W5 text with the longer field lists. Replaced
--    while acting as its owner role (temporary SET-only membership and
--    temporary CREATE on schema public, both removed again below).
-- =====================================================================
${tempAccessStart('braunwork.w6')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w6[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w6')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT). Any mismatch aborts the transaction.
-- =====================================================================
${fingerprintSql('braunwork.w6')}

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
  -- Two have the generated W6 text; the others still have their text.
${functionCheck('expected', bodies.all, bodies.w6)}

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

  -- The rules accept the new fields, the room and the limit, and content
  -- without them ...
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
    RAISE EXCEPTION 'W6 post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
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
-- Rollback of ${W6_FILE}. Generated by
-- tools/website-sql/build-w6.mjs; do not edit by hand.
--
-- Puts the rules back to the W5 state: the W5 field-name constraint, the
-- W5 text of website_validate_content (with the earlier room in the lists
-- and the earlier size limit, ${limitBack}) and of website_save_draft.
--
-- It changes and deletes NO stored row. That is why it REFUSES to run
-- while any stored version uses a new field, holds more entries in a list
-- than W5 allows, or is larger than the earlier size limit: the version
-- history cannot be changed, and the W5 rules would not accept such a
-- version. Before the first such save it runs; after it, the way back is
-- a new, reviewed migration. The new fields:
${wrap(addedList, '--   ')}
-- The room it takes back:
${wrap(roomList, '--   ')}
--
-- Run the backend and website of before W6 afterwards (the newer ones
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
  v_room     integer;
  v_big      integer;
  v_item     record;
BEGIN
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'must run as postgres'::text;
  END IF;
  IF pg_catalog.to_regclass('braunwork_private.website_document_versions') IS NULL
     OR pg_catalog.to_regprocedure(${quote(signatures[HELPER])}) IS NULL THEN
    RAISE EXCEPTION 'W6 rollback preflight failed: W5 is not applied.';
  END IF;
${constraintState(true)}
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'W6 rollback preflight failed: W6 is not applied.';
  END IF;
  SELECT count(*) INTO v_n FROM braunwork_private.website_document_versions AS v
  WHERE ${usesAddedField('v')};
  SELECT count(*) INTO v_room FROM braunwork_private.website_document_versions AS v
  WHERE ${usesRoom('v')};
  SELECT count(*) INTO v_big FROM braunwork_private.website_document_versions AS v
  WHERE ${aboveEarlierLimit('v')};
  IF v_n > 0 OR v_room > 0 OR v_big > 0 THEN
    RAISE EXCEPTION 'W6 rollback refused: % stored version(s) use a new field, % hold more entries in a list than W5 allows, % are larger than the earlier size limit. Nothing was changed.', v_n, v_room, v_big;
  END IF;
  -- Only the expected functions are replaced.
${functionCheck('expected', bodies.all, bodies.w6)}
  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W6 rollback preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

${fingerprintSql('braunwork.w6rb')}

-- =====================================================================
-- 1. The W5 field-name constraint
-- =====================================================================
${fieldsConstraintSql(w5FieldsOf)}

-- =====================================================================
-- 2. The W5 validator
-- =====================================================================
${statement(fns.w5[VALIDATOR])}

-- =====================================================================
-- 3. The W5 text of website_save_draft, acting as its owner role
-- =====================================================================
${tempAccessStart('braunwork.w6rb')}

SET LOCAL ROLE ${EDITOR};

${statement(fns.w5[SAVE])}

RESET ROLE;

${tempAccessEnd('braunwork.w6rb')}

-- =====================================================================
-- 4. POST-CHECKS (before COMMIT)
-- =====================================================================
${fingerprintSql('braunwork.w6rb')}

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
${functionCheck('generated W5', bodies.all, bodies.w5)}
${constraintState(false)}
  IF v_n <> 1 THEN
    v_problems := v_problems || 'the field-name constraint is not the W5 one'::text;
  END IF;
  FOR v_doc IN
    SELECT v.id, v.doc_key, v.content FROM braunwork_private.website_document_versions AS v
  LOOP
    BEGIN
      PERFORM braunwork_private.website_validate_content(v_doc.doc_key, v_doc.content);
    EXCEPTION WHEN OTHERS THEN
      v_problems := v_problems || ('a stored version fails the W5 rules: ' || v_doc.doc_key || ' ' || v_doc.id);
    END;
  END LOOP;
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W6 rollback post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
`
}

export function build() {
  requireCompatible()
  const fns = buildFunctions()
  const files = { [W6_FILE]: buildMigration(fns), [W6_ROLLBACK_FILE]: buildRollback(fns) }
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
