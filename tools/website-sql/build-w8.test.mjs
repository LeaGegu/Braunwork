// Database-free checks of the generated W8 SQL. Run: node --test tools/website-sql/
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { jsonbTextLength, validateWebsitePageContent, websitePageKeys, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { builtInPageContent } from '../../src/data/sitePageContent.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'
import {
  W7_FILE, W7_INPUTS, build as buildW7, functionTextMd5 as w7FunctionTextMd5, pagesSpecJson as w7PagesSpecJson,
} from './build-w7.mjs'
import {
  W8_FILE, W8_INPUTS, W8_ROLLBACK_FILE, addedFields, build, functionTextMd5, pagesSpecJson, raisedLimits, selfTest,
} from './build-w8.mjs'

const { files, functions } = build()
const read = (name) => fs.readFileSync(path.join(REPO, name), 'utf8').replaceAll('\r\n', '\n')
const VALIDATOR = 'braunwork_private.website_validate_content'
const SAVE = 'public.website_save_draft'
const statementOf = (fn) => [...fn.head, ...fn.bodyLines, '$$;'].join('\n')
const NEW_FIELDS = { about: ['team_event_title', 'team_event_text'], photos: ['about_team_event', 'year_recaps'] }
const ALL_NEW = Object.values(NEW_FIELDS).flat()
const LIMITS = { photos: { before: 65536, after: 98304 } }
const ID = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'

test('the committed W8 files are exactly what the generator builds', () => {
  assert.equal(read(W8_FILE), files[W8_FILE])
  assert.equal(read(W8_ROLLBACK_FILE), files[W8_ROLLBACK_FILE])
})

// The deliberate check: the rules W8 embeds are today's shared rules. A
// later change of shared/websiteContentSpec.js makes this test fail on
// purpose; once W8 is applied it needs a new, separately approved
// migration built the way W8 was built on W7 (and this check moves there).
test('the rules W8 embeds are the rules the backend and the forms use today', () => {
  assert.deepEqual(W8_INPUTS.pageKeys, [...websitePageKeys])
  for (const key of websitePageKeys) {
    assert.deepEqual(W8_INPUTS.specs[key], JSON.parse(JSON.stringify({ maxBytes: websitePageSpecs[key].maxBytes, fields: websitePageSpecs[key].fields,
      optional: websitePageSpecs[key].optional ?? [] })), key)
  }
  const pages = JSON.parse(files[W8_FILE].match(/c_pages CONSTANT jsonb := '(\{.*\})'::jsonb;/)[1])
  assert.deepEqual(pages, pagesSpecJson())
  assert.deepEqual(pages.about.optional, [...W7_INPUTS.specs.about.optional, ...NEW_FIELDS.about])
  assert.deepEqual(pages.photos.optional, [...W7_INPUTS.specs.photos.optional, ...NEW_FIELDS.photos])
  assert.equal(pages.photos.max_bytes, 98304)
  // Every other document has the rules W7 embedded, word for word.
  const w7Pages = w7PagesSpecJson()
  for (const key of websitePageKeys) if (!Object.hasOwn(NEW_FIELDS, key)) assert.deepEqual(pages[key], w7Pages[key], key)
  // About and Photos: the W7 rules plus the new fields, nothing else; only
  // Photos has a larger size limit.
  for (const key of Object.keys(NEW_FIELDS)) {
    for (const [field, rule] of Object.entries(w7Pages[key].fields)) assert.deepEqual(pages[key].fields[field], rule, `${key}.${field}`)
    assert.deepEqual(Object.keys(pages[key].fields).filter((f) => !(f in w7Pages[key].fields)), NEW_FIELDS[key], key)
    assert.deepEqual(Object.keys(pages[key].fields).slice(-NEW_FIELDS[key].length), NEW_FIELDS[key], key)
  }
  assert.equal(pages.about.max_bytes, w7Pages.about.max_bytes)
  assert.equal(w7Pages.photos.max_bytes, 65536)
})

test('W8 adds optional fields to About and Photos and a larger Photos limit: every W7 rule is unchanged, and stored content stays valid', () => {
  assert.deepEqual(addedFields, NEW_FIELDS)
  assert.deepEqual(raisedLimits, LIMITS)
  for (const key of W7_INPUTS.pageKeys) {
    const before = W7_INPUTS.specs[key]
    const after = W8_INPUTS.specs[key]
    assert.equal(after.maxBytes, LIMITS[key]?.after ?? before.maxBytes, key)
    for (const [field, rule] of Object.entries(before.fields)) assert.deepEqual(after.fields[field], rule, `${key}.${field}`)
    assert.deepEqual(Object.keys(after.fields).filter((f) => !(f in before.fields)), NEW_FIELDS[key] ?? [], key)
    assert.deepEqual(after.optional, [...before.optional, ...(NEW_FIELDS[key] ?? [])], key)
    // The text W2 seeded passes the W8 rules as it is, and so does the
    // website's built-in content.
    assert.notEqual(validateWebsitePageContent(key, W2_INPUTS.seed[key], W8_INPUTS.specs), null, key)
    assert.notEqual(validateWebsitePageContent(key, builtInPageContent[key], W8_INPUTS.specs), null, key)
  }
  // The new rules. About: the name of a team event (one line, up to 80
  // characters, may be empty) and its description (up to 500 characters,
  // may run over several lines, may be empty).
  const about = W8_INPUTS.specs.about.fields
  assert.deepEqual(about.team_event_title, ['s', 0, 80])
  assert.deepEqual(about.team_event_text, ['t', 0, 500])
  // Photos: up to 100 pictures of the team event, each a photo spot like
  // every other; up to 12 years, each with its four characters, a message
  // of up to 600 characters that may run over several lines, and a video
  // named the way the Home and the Process video are.
  const photos = W8_INPUTS.specs.photos.fields
  assert.deepEqual(photos.about_team_event, ['o', 0, 100, photos.about_team_more[3]])
  assert.deepEqual(photos.about_team_event[3], photos.services[3])
  assert.deepEqual(photos.year_recaps, ['o', 0, 12, { year: ['s', 4, 4], text: ['t', 0, 600], video: ['i'] }])
  assert.deepEqual(photos.year_recaps[3].video, photos.home_video[3].video)
  // What the new lists add at their fullest is why the limit rose: more
  // than the room the W7 limit had left, less than the new one has.
  const spot = { image: ID, alt: 'a'.repeat(photos.services[3].alt[2]), focus: 'center' }
  const added = jsonbTextLength({
    about_team_event: Array.from({ length: 100 }, () => spot),
    year_recaps: Array.from({ length: 12 }, () => ({ year: '2025', text: 'm'.repeat(600), video: ID })),
  })
  assert.equal(added, 32287)
  assert.ok(58579 + added > 65536 && 58579 + added <= 98304)
})

test('both files are one transaction that ends in the pinned COMMIT line; no row is written and nothing is granted to an API role', () => {
  for (const [name, text] of Object.entries(files)) {
    const lines = text.split('\n')
    assert.equal(lines.filter((line) => /^BEGIN;$/.test(line)).length, 1, name)
    assert.equal(lines.filter((line) => /^(COMMIT|ROLLBACK)\b/.test(line)).length, 1, name)
    assert.equal(lines.at(-2), 'COMMIT;   -- ROLLBACK; for a dry run', name)
    assert.equal(lines.at(-1), '', name)
    assert.match(lines[1], /^-- PROPOSED \/ NOT APPROVED for the shared database\.$/, name)
    assert.equal(lines.filter((line) => /^SET LOCAL ROLE /.test(line)).length, 1, name)
    assert.equal(lines.filter((line) => line === 'RESET ROLE;').length, 1, name)
    assert.ok(lines.includes('SET LOCAL ROLE braunwork_website_editor;'), name)
    assert.equal(/\b(TRUNCATE|DROP TABLE|DROP SCHEMA|DROP ROLE|DROP FUNCTION|CREATE ROLE|CREATE TABLE|ALTER ROLE|DISABLE TRIGGER|session_replication_role)\b/.test(text), false, name)
    assert.equal(/\bGRANT\b[^;]*\b(anon|authenticated|service_role|PUBLIC)\b/.test(text), false, name)
    // Outside the function texts (which are W2's own, with their INSERTs
    // into the version history): no statement that writes a row.
    let outside = text
    for (const fn of [functions.w7[VALIDATOR], functions.w7[SAVE], functions.w8[VALIDATOR], functions.w8[SAVE]]) outside = outside.replaceAll(statementOf(fn), '')
    assert.equal(/^\s*(INSERT INTO|UPDATE |DELETE FROM|COPY )/m.test(outside), false, name)
    // Exactly one constraint statement, on the version table.
    assert.equal(outside.match(/\bALTER TABLE\b/g).length, 1, name)
    assert.match(outside, /ALTER TABLE braunwork_private\.website_document_versions\n {2}DROP CONSTRAINT website_versions_fields_check,\n {2}ADD CONSTRAINT website_versions_fields_check CHECK \(/, name)
    // Two functions are replaced, nothing is created anew.
    assert.deepEqual(lines.filter((line) => /^\s*(CREATE|DROP|ALTER) /.test(line)).map((line) => line.replace(/ FUNCTION .*/, ' FUNCTION')),
      ['ALTER TABLE braunwork_private.website_document_versions', '  DROP CONSTRAINT website_versions_fields_check,', 'CREATE OR REPLACE FUNCTION', 'CREATE OR REPLACE FUNCTION'], name)
    // The temporary rights are taken back in the same transaction.
    assert.equal(text.match(/GRANT CREATE ON SCHEMA public TO %I/g).length, 1, name)
    assert.equal(text.match(/REVOKE CREATE ON SCHEMA public FROM %I/g).length, 1, name)
    assert.equal(text.match(/GRANT %I TO %I WITH INHERIT FALSE, SET TRUE/g).length, 1, name)
    assert.equal(text.match(/REVOKE %I FROM %I GRANTED BY %I/g).length, 1, name)
    // The fingerprint of the stored rows and of the function rights is
    // taken before the change and compared after it.
    assert.equal(text.match(/^DO \$fingerprint\$$/gm).length, 2, name)
  }
})

test('the two replaced functions differ from the generated W7 text only where W8 says so', () => {
  const w7 = buildW7().functions
  for (const state of ['w2', 'w3', 'w4', 'w5', 'w6', 'w7']) assert.deepEqual(functions[state], w7[state], state)
  assert.deepEqual(Object.keys(functions.w8).sort(), [VALIDATOR, SAVE].sort())
  // website_save_draft: the WHEN lines of About and Photos, nothing else.
  const before = functions.w7[SAVE].bodyLines
  const after = functions.w8[SAVE].bodyLines
  assert.equal(after.length, before.length)
  const changed = after.map((line, i) => [before[i], line]).filter(([a, b]) => a !== b)
  assert.equal(changed.length, 2)
  const names = (line) => [...line.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).slice(1)
  const counts = { about: [22, 24], photos: [39, 41] }
  for (const [a, b] of changed) {
    const key = a.match(/^\s+WHEN '([a-z]+)' THEN ARRAY\[/)[1]
    assert.ok(Object.hasOwn(NEW_FIELDS, key), key)
    assert.deepEqual(names(b).filter((n) => !names(a).includes(n)).sort(), [...NEW_FIELDS[key]].sort(), key)
    assert.deepEqual(names(a).filter((n) => !names(b).includes(n)), [], key)
    assert.deepEqual(names(b), [...names(b)].sort(), key)
    assert.deepEqual([names(a).length, names(b).length], counts[key], key)
    assert.equal(names(a).length, Object.keys(W7_INPUTS.specs[key].fields).length, key)
  }
  assert.deepEqual(changed.map(([a]) => a.match(/WHEN '([a-z]+)'/)[1]).sort(), ['about', 'photos'])
  assert.deepEqual(functions.w8[SAVE].head, functions.w7[SAVE].head)
  // The validator: the one line with the embedded rules, nothing else.
  const v0 = functions.w7[VALIDATOR].bodyLines
  const v1 = functions.w8[VALIDATOR].bodyLines
  assert.equal(v1.length, v0.length)
  const lines = v1.map((line, i) => [v0[i], line]).filter(([x, y]) => x !== y)
  assert.equal(lines.length, 1)
  assert.ok(lines[0].every((line) => line.startsWith('  c_pages CONSTANT jsonb := ')))
  assert.deepEqual(functions.w8[VALIDATOR].head, functions.w7[VALIDATOR].head)
  // The size limit is read from those rules, and nowhere else.
  assert.equal(v1.filter((line) => line.includes("octet_length(p_content::text) > COALESCE((c_pages -> p_doc_key ->> 'max_bytes')::integer, 8192)")).length, 1)
  assert.equal(v1.filter((line) => /octet_length/.test(line)).length, 1)
  // In that line only Photos has another limit (Reviews keeps its own).
  const limits = (line) => Object.fromEntries(Object.entries(JSON.parse(line.match(/'(\{.*\})'::jsonb;$/)[1])).map(([key, page]) => [key, page.max_bytes]))
  assert.deepEqual(limits(lines[0][1]), { ...limits(lines[0][0]), photos: 98304 })
  assert.equal(limits(lines[0][0]).photos, 65536)
})

test('the migration applies the W8 text and the rollback puts the W7 text back unchanged', () => {
  const w7Sql = read(W7_FILE)
  for (const name of [VALIDATOR, SAVE]) {
    assert.ok(files[W8_FILE].includes(statementOf(functions.w8[name])), name)
    assert.ok(files[W8_ROLLBACK_FILE].includes(statementOf(functions.w7[name])), name)
    assert.equal(files[W8_FILE].includes(statementOf(functions.w7[name])), false, name)
    assert.equal(files[W8_ROLLBACK_FILE].includes(statementOf(functions.w8[name])), false, name)
    // ... and that W7 text is the text of the applied W7 file.
    assert.ok(w7Sql.includes(statementOf(functions.w7[name])), name)
  }
  // The constraint: the rollback's statement is W7's own, character for character.
  const constraint = (text) => text.match(/ALTER TABLE braunwork_private\.website_document_versions\n {2}DROP CONSTRAINT website_versions_fields_check,[\s\S]*?\);\n/)[0]
  assert.equal(constraint(files[W8_ROLLBACK_FILE]), constraint(w7Sql))
  assert.notEqual(constraint(files[W8_FILE]), constraint(w7Sql))
  for (const name of ALL_NEW) {
    assert.equal(constraint(files[W8_FILE]).split(`'${name}'`).length - 1, 3, name)
    assert.equal(constraint(w7Sql).includes(`'${name}'`), false, name)
  }
  // The only difference between the two constraints are the new names.
  const without = ALL_NEW.reduce((text, name) => text.replaceAll(`'${name}', `, '').replaceAll(`, '${name}'`, ''), constraint(files[W8_FILE]))
  assert.equal(without, constraint(w7Sql))
  // It runs on the W7 state only, and only once.
  assert.match(files[W8_FILE], /LIKE '%''reviews_videos''%'\) THEN\n {4}RAISE EXCEPTION 'W8 preflight failed: W7 is not applied\.';/)
  assert.match(files[W8_FILE], /LIKE '%''team_event_title''%'\) THEN\n {4}RAISE EXCEPTION 'W8 preflight failed: W8 is already applied\.';/)
  assert.match(files[W8_FILE], /function text is not the generated W7 text: /)
  // Every name W3 to W7 added is checked in the constraint before and
  // after; the new names are absent before and present after.
  const linesOf = (text, line) => text.split('\n').filter((l) => l.replace(/;$/, '') === line).length
  const earlier = W7_INPUTS.pageKeys.flatMap((key) => W7_INPUTS.specs[key].optional)
  assert.equal(earlier.length, 36)
  for (const name of earlier) {
    for (const text of [files[W8_FILE], files[W8_ROLLBACK_FILE]]) {
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`), 2, name)
    }
  }
  for (const name of ALL_NEW) {
    for (const text of [files[W8_FILE], files[W8_ROLLBACK_FILE]]) {
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) NOT LIKE '%''${name}''%'`), 1, name)
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`), 1, name)
    }
  }
  // The rollback refuses while a stored version uses a new field or a
  // Photos version is above the earlier size limit. No list got more room,
  // so there is nothing else to refuse for.
  const rollback = files[W8_ROLLBACK_FILE]
  assert.match(rollback, /IF v_n > 0 OR v_big > 0 THEN\n {4}RAISE EXCEPTION 'W8 rollback refused: % stored version\(s\) use a new field, % are larger than the earlier size limit\. Nothing was changed\.', v_n, v_big;/)
  assert.equal(/v_room/.test(rollback), false)
  assert.equal(/v_room|v_big/.test(files[W8_FILE]), false)
  const uses = rollback.match(/SELECT count\(\*\) INTO v_n FROM braunwork_private\.website_document_versions AS v\n[\s\S]*?;\n/)[0]
  for (const name of ALL_NEW) assert.equal(uses.split(`'${name}'`).length - 1, 4, name)
  assert.match(uses, /v\.doc_key = 'about' AND \(v\.content \?\| ARRAY\['team_event_title', 'team_event_text'\]::text\[\]/)
  assert.match(uses, /v\.doc_key = 'photos' AND \(v\.content \?\| ARRAY\['about_team_event', 'year_recaps'\]::text\[\]/)
  const big = rollback.match(/SELECT count\(\*\) INTO v_big FROM braunwork_private\.website_document_versions AS v\n[\s\S]*?;\n/)[0]
  assert.equal(big, `SELECT count(*) INTO v_big FROM braunwork_private.website_document_versions AS v
  WHERE (v.doc_key = 'photos' AND pg_catalog.octet_length(v.content::text) > 65536);\n`)
  // The migration itself asks for a new field already in use before it
  // changes anything (the same condition, word for word).
  assert.ok(files[W8_FILE].includes(uses.slice(uses.indexOf('WHERE ') + 6, -2)))
  assert.match(rollback, /RAISE EXCEPTION 'W8 rollback preflight failed: W8 is not applied\.';/)
})

test('the hashes the shared-stage tool expects are those of the generated function texts', () => {
  const md5 = functionTextMd5()
  const w7 = w7FunctionTextMd5()
  assert.deepEqual(Object.keys(md5).sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'])
  // What W7 left behind on the shared database (its P37 found these texts).
  assert.equal(md5['braunwork_private.website_validate_content(text, jsonb)'].w7, '060d62ee' + w7['braunwork_private.website_validate_content(text, jsonb)'].w7.slice(8))
  assert.equal(md5['public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'].w7, '09e9b7c9' + w7['public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'].w7.slice(8))
  for (const [sig, pair] of Object.entries(md5)) {
    assert.match(pair.w7, /^[0-9a-f]{32}$/)
    assert.match(pair.w8, /^[0-9a-f]{32}$/)
    assert.notEqual(pair.w7, pair.w8)
    // What W8 expects to find is what W7 left behind.
    assert.equal(pair.w7, w7[sig].w7, sig)
    // The SQL files pin exactly these texts.
    assert.ok(files[W8_FILE].includes(`'${pair.w7}')`) && files[W8_FILE].includes(`'${pair.w8}')`), sig)
    assert.ok(files[W8_ROLLBACK_FILE].includes(`'${pair.w7}')`) && files[W8_ROLLBACK_FILE].includes(`'${pair.w8}')`), sig)
  }
})

// The self-test inside the migration, held against the rules without a
// database: the JavaScript rules give the verdict the SQL expects for every
// sample, whatever About and Photos content is published at that moment.
test('the samples of the self-test: accepted and refused as the migration expects, also by the rules in JavaScript', () => {
  const samples = selfTest()
  const longText = String.fromCharCode(233).repeat(160)
  const spot = (alt) => ({ image: ID, alt, focus: 'center' })
  const published = [
    // Freshly seeded.
    { ...W2_INPUTS.seed },
    // In real use, as on the shared database since W7: a Home and a
    // Process video, long descriptions on every fixed photo spot, the
    // further pictures of every service, material and the team, the
    // further services in use, a material group's own pictures, two video
    // reviews.
    { ...W2_INPUTS.seed,
      photos: { ...Object.fromEntries(Object.entries(W2_INPUTS.seed.photos).map(([name, list]) => [name, list.map((s) => ({ ...s, alt: longText }))])),
        home_video: [{ video: ID, alt: longText, caption: 'On site, day two' }],
        process_video: [{ video: ID, alt: longText, caption: 'Kickoff day' }],
        services_more_1: Array.from({ length: 13 }, () => spot('A further picture of the work')),
        services_more_2: Array.from({ length: 9 }, () => spot('A further picture of the work')),
        materials_more_1: Array.from({ length: 2 }, () => spot('A close-up')),
        services_other: Array.from({ length: 8 }, (_, i) => spot(i < 3 ? 'A further service' : '')),
        about_team_more: Array.from({ length: 7 }, () => spot('The team on site')),
        materials_group_4: Array.from({ length: 2 }, () => spot('Hardware')),
        services_other_more_3: Array.from({ length: 2 }, () => spot('A further picture of the work')),
        reviews_videos: [{ video: ID, name: 'A sample client', detail: 'A sample studio', quote: 'It came out well.' },
          { video: ID, name: 'Another sample client', detail: '', quote: '' }] } },
  ]
  assert.equal(samples.accepted.length, 20)
  assert.equal(samples.refused.length, 38)
  for (const pub of published) {
    for (const s of samples.accepted) {
      const content = s.js(pub[s.doc])
      assert.notEqual(validateWebsitePageContent(s.doc, content, W8_INPUTS.specs), null, s.label)
      assert.notEqual(validateWebsitePageContent(s.doc, content), null, s.label)
      // The W7 rules refuse every one that needs W8: a new field, or the
      // room between the earlier and the new size limit.
      const needsW8 = ALL_NEW.some((name) => Object.hasOwn(content, name))
        || (s.doc === 'photos' && jsonbTextLength(content) > LIMITS.photos.before)
      assert.equal(validateWebsitePageContent(s.doc, content, W7_INPUTS.specs) === null, needsW8, s.label)
    }
    for (const s of samples.refused) {
      const content = s.js(pub[s.doc])
      assert.equal(validateWebsitePageContent(s.doc, content, W8_INPUTS.specs), null, s.label)
      assert.equal(validateWebsitePageContent(s.doc, content), null, s.label)
    }
  }
  // The samples that need W8 cover every new field, in the document it
  // belongs to, with all its places used and with one place too many.
  const seeded = (s) => s.js(W2_INPUTS.seed[s.doc])
  for (const [key, names] of Object.entries(NEW_FIELDS)) {
    for (const name of names) assert.ok(samples.accepted.some((s) => s.doc === key && Object.hasOwn(seeded(s), name)), name)
  }
  assert.ok(samples.accepted.some((s) => seeded(s).about_team_event?.length === 100))
  assert.ok(samples.refused.some((s) => seeded(s).about_team_event?.length === 101))
  assert.ok(samples.accepted.some((s) => seeded(s).year_recaps?.length === 12 && s.sql.startsWith('v_photos')))
  assert.ok(samples.refused.some((s) => seeded(s).year_recaps?.length === 13))
  // The new text of several lines: accepted with line breaks at its longest
  // lengths, refused one character longer.
  assert.ok(samples.accepted.some((s) => seeded(s).team_event_text?.includes('\n')))
  assert.ok(samples.accepted.some((s) => seeded(s).year_recaps?.[0]?.text.includes('\n')))
  assert.ok(samples.accepted.some((s) => seeded(s).team_event_text?.length === 500 && seeded(s).team_event_title.length === 80))
  assert.ok(samples.refused.some((s) => seeded(s).team_event_text?.length === 501))
  assert.ok(samples.refused.some((s) => seeded(s).team_event_title?.length === 81))
  assert.ok(samples.accepted.some((s) => seeded(s).year_recaps?.[0]?.text.length === 600))
  assert.ok(samples.refused.some((s) => seeded(s).year_recaps?.[0]?.text?.length === 601))
  assert.ok(samples.refused.some((s) => seeded(s).year_recaps?.[0]?.year?.length === 3))
  assert.ok(samples.refused.some((s) => seeded(s).year_recaps?.[0]?.year?.length === 5))
  // A new field in a document it does not belong to is refused.
  assert.ok(samples.refused.some((s) => s.doc === 'about' && Object.hasOwn(seeded(s), 'year_recaps')))
  assert.ok(samples.refused.some((s) => s.doc === 'about' && Object.hasOwn(seeded(s), 'about_team_event')))
  assert.ok(samples.refused.some((s) => s.doc === 'photos' && Object.hasOwn(seeded(s), 'team_event_title')))
  assert.ok(samples.refused.some((s) => s.doc === 'reviews' && Object.hasOwn(seeded(s), 'year_recaps')))
  // The three size samples do not depend on what is published: the fullest
  // Photos content fits with plain letters, one content lies between the
  // earlier and the new limit, and only its size makes the one with
  // three-byte letters invalid.
  const fullest = samples.accepted.find((s) => s.label.startsWith('the fullest Photos content')).js()
  const wide = samples.accepted.find((s) => s.label.startsWith('a Photos content between')).js()
  const over = samples.refused.find((s) => s.label.startsWith('the fullest Photos content in three-byte letters')).js()
  for (const content of [fullest, over]) {
    assert.deepEqual(Object.keys(content), Object.keys(W8_INPUTS.specs.photos.fields))
    for (const [name, [, , most]] of Object.entries(W8_INPUTS.specs.photos.fields)) assert.equal(content[name].length, most, name)
  }
  assert.deepEqual(samples.sizes, { fullest: 90866, wide: 79969, over: 215042 })
  assert.equal(jsonbTextLength(fullest), samples.sizes.fullest)
  assert.equal(jsonbTextLength(wide), samples.sizes.wide)
  assert.equal(jsonbTextLength(over), samples.sizes.over)
  assert.ok(samples.sizes.fullest <= 98304)
  assert.ok(samples.sizes.wide > 65536 && samples.sizes.wide <= 98304)
  assert.notEqual(validateWebsitePageContent('photos', over, { photos: { ...W8_INPUTS.specs.photos, maxBytes: 262144 } }), null)
  // Every sample is in the migration, under its label, and nowhere in the rollback.
  for (const s of [...samples.accepted, ...samples.refused]) {
    assert.ok(files[W8_FILE].includes(`      ('${s.label.replaceAll("'", "''")}', '${s.doc}',\n        ${s.sql})`), s.label)
    assert.equal(files[W8_ROLLBACK_FILE].includes(s.label), false, s.label)
  }
  assert.ok(files[W8_FILE].includes('IF pg_catalog.octet_length(v_fullest::text) > 98304\n     OR pg_catalog.octet_length(v_wide::text) NOT BETWEEN 65537 AND 98304\n     OR pg_catalog.octet_length(v_over::text) <= 98304 THEN'))
})
