// Database-free checks of the generated W4 SQL. Run: node --test tools/website-sql/
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { jsonbTextLength, validateWebsitePageContent, websitePageKeys, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { builtInPageContent } from '../../src/data/sitePageContent.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'
import { isSameOrWider, withRoomOf } from './rules-widening.mjs'
import { W3_FILE, W3_INPUTS, build as buildW3, functionTextMd5 as w3FunctionTextMd5, pagesSpecJson as w3PagesSpecJson } from './build-w3.mjs'
import {
  W4_FILE, W4_INPUTS, W4_ROLLBACK_FILE, build, functionTextMd5, moreFields, pagesSpecJson, raisedLimits, selfTest,
} from './build-w4.mjs'

const { files, functions } = build()
const read = (name) => fs.readFileSync(path.join(REPO, name), 'utf8').replaceAll('\r\n', '\n')
const VALIDATOR = 'braunwork_private.website_validate_content'
const SAVE = 'public.website_save_draft'
const statementOf = (fn) => [...fn.head, ...fn.bodyLines, '$$;'].join('\n')
const NEW_FIELDS = [
  'services_more_1', 'services_more_2', 'services_more_3', 'services_more_4', 'services_more_5', 'services_more_6',
  'materials_more_1', 'materials_more_2', 'materials_more_3', 'materials_more_4', 'materials_more_5', 'materials_more_6',
  'services_other',
]

test('the committed W4 files are exactly what the generator builds', () => {
  assert.equal(read(W4_FILE), files[W4_FILE])
  assert.equal(read(W4_ROLLBACK_FILE), files[W4_ROLLBACK_FILE])
})

// W4 is applied and final. Its rules are the ones frozen in w4-inputs.json
// (the shared rules of the morning of 2026-12-24). Today's rules have moved
// on (W5 and W6, see build-w5.test.mjs and build-w6.test.mjs) and may only
// have added to them: every W4 field keeps its rule or, for a list, makes
// room for more entries (W6), every field W4 made optional is still
// optional, and a size limit is the same or larger.
test('the rules W4 embeds are the frozen W4 rules; today\'s rules only add to them', () => {
  assert.deepEqual(W4_INPUTS.pageKeys, [...websitePageKeys])
  for (const key of websitePageKeys) {
    const live = JSON.parse(JSON.stringify({ maxBytes: websitePageSpecs[key].maxBytes, fields: websitePageSpecs[key].fields,
      optional: websitePageSpecs[key].optional ?? [] }))
    const frozen = W4_INPUTS.specs[key]
    assert.ok(live.maxBytes >= frozen.maxBytes, key)
    for (const [field, rule] of Object.entries(frozen.fields)) assert.ok(isSameOrWider(rule, live.fields[field]), `${key}.${field}`)
    assert.deepEqual(live.optional.slice(0, frozen.optional.length), frozen.optional, key)
    // What today's rules have on top is optional too.
    assert.deepEqual(Object.keys(live.fields).filter((field) => !Object.hasOwn(frozen.fields, field)), live.optional.slice(frozen.optional.length), key)
  }
  const pages = JSON.parse(files[W4_FILE].match(/c_pages CONSTANT jsonb := '(\{.*\})'::jsonb;/)[1])
  assert.deepEqual(pages, pagesSpecJson())
  assert.deepEqual(pages.photos.optional, ['home_video', ...NEW_FIELDS])
  assert.equal(pages.photos.max_bytes, 32768)
  // Every other document has the rules W3 embedded, word for word.
  const w3Pages = w3PagesSpecJson()
  for (const key of websitePageKeys) if (key !== 'photos') assert.deepEqual(pages[key], w3Pages[key], key)
})

test('W4 only adds optional fields to Photos and raises its size limit: every W3 rule is unchanged, and stored content stays valid', () => {
  assert.deepEqual(moreFields, { photos: NEW_FIELDS })
  assert.deepEqual(raisedLimits, { photos: { before: 24576, after: 32768 } })
  for (const key of W3_INPUTS.pageKeys) {
    const before = W3_INPUTS.specs[key]
    const after = W4_INPUTS.specs[key]
    assert.equal(after.maxBytes, key === 'photos' ? 32768 : before.maxBytes, key)
    for (const [field, rule] of Object.entries(before.fields)) assert.deepEqual(after.fields[field], rule, `${key}.${field}`)
    assert.deepEqual(Object.keys(after.fields).filter((f) => !(f in before.fields)), moreFields[key] ?? [], key)
    assert.deepEqual(after.optional, [...before.optional, ...(moreFields[key] ?? [])], key)
    // The text W2 seeded passes the W4 rules as it is (also as today's
    // rules read it), and so does the website's built-in content: cut to
    // the fields W4 knows under the W4 rules, whole under today's rules.
    assert.notEqual(validateWebsitePageContent(key, W2_INPUTS.seed[key], W4_INPUTS.specs), null, key)
    assert.notEqual(validateWebsitePageContent(key, W2_INPUTS.seed[key]), null, key)
    const known = Object.fromEntries(Object.entries(builtInPageContent[key]).filter(([field]) => Object.hasOwn(after.fields, field)))
    assert.notEqual(validateWebsitePageContent(key, known, W4_INPUTS.specs), null, key)
    assert.notEqual(validateWebsitePageContent(key, builtInPageContent[key]), null, key)
  }
  // The new lists: up to seven further pictures per service tile, up to
  // three per material close-up, eight places for the further services.
  const rule = (name) => W4_INPUTS.specs.photos.fields[name]
  for (const name of NEW_FIELDS.slice(0, 6)) assert.deepEqual(rule(name).slice(0, 3), ['o', 0, 7], name)
  for (const name of NEW_FIELDS.slice(6, 12)) assert.deepEqual(rule(name).slice(0, 3), ['o', 0, 3], name)
  assert.deepEqual(rule('services_other').slice(0, 3), ['o', 8, 8])
  for (const name of NEW_FIELDS) assert.deepEqual(rule(name)[3], W3_INPUTS.specs.photos.fields.services[3], name)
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
    for (const fn of [functions.w3[VALIDATOR], functions.w3[SAVE], functions.w4[VALIDATOR], functions.w4[SAVE]]) outside = outside.replaceAll(statementOf(fn), '')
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

test('the two replaced functions differ from the generated W3 text only where W4 says so', () => {
  const w3 = buildW3().functions
  assert.deepEqual(functions.w2, w3.w2)
  assert.deepEqual(functions.w3, w3.w3)
  assert.deepEqual(Object.keys(functions.w4).sort(), [VALIDATOR, SAVE].sort())
  // website_save_draft: the one WHEN line of Photos, nothing else.
  const before = functions.w3[SAVE].bodyLines
  const after = functions.w4[SAVE].bodyLines
  assert.equal(after.length, before.length)
  const changed = after.map((line, i) => [before[i], line]).filter(([a, b]) => a !== b)
  assert.equal(changed.length, 1)
  const [a, b] = changed[0]
  assert.match(a, /^\s+WHEN 'photos' THEN ARRAY\[/)
  const names = (line) => [...line.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).slice(1)
  assert.deepEqual(names(b).filter((n) => !names(a).includes(n)).sort(), [...NEW_FIELDS].sort())
  assert.deepEqual(names(a).filter((n) => !names(b).includes(n)), [])
  assert.deepEqual(names(b), [...names(b)].sort())
  assert.equal(names(b).length, 22)
  assert.deepEqual(functions.w4[SAVE].head, functions.w3[SAVE].head)
  // The validator: the one line with the embedded rules, nothing else.
  const v0 = functions.w3[VALIDATOR].bodyLines
  const v1 = functions.w4[VALIDATOR].bodyLines
  assert.equal(v1.length, v0.length)
  const lines = v1.map((line, i) => [v0[i], line]).filter(([x, y]) => x !== y)
  assert.equal(lines.length, 1)
  assert.ok(lines[0].every((line) => line.startsWith('  c_pages CONSTANT jsonb := ')))
  assert.deepEqual(functions.w4[VALIDATOR].head, functions.w3[VALIDATOR].head)
  // The size limit is read from those rules, and nowhere else.
  assert.equal(v1.filter((line) => line.includes("octet_length(p_content::text) > COALESCE((c_pages -> p_doc_key ->> 'max_bytes')::integer, 8192)")).length, 1)
  assert.equal(v1.filter((line) => /octet_length/.test(line)).length, 1)
})

test('the migration applies the W4 text and the rollback puts the W3 text back unchanged', () => {
  const w3Sql = read(W3_FILE)
  for (const name of [VALIDATOR, SAVE]) {
    assert.ok(files[W4_FILE].includes(statementOf(functions.w4[name])), name)
    assert.ok(files[W4_ROLLBACK_FILE].includes(statementOf(functions.w3[name])), name)
    assert.equal(files[W4_FILE].includes(statementOf(functions.w3[name])), false, name)
    assert.equal(files[W4_ROLLBACK_FILE].includes(statementOf(functions.w4[name])), false, name)
    // ... and that W3 text is the text of the applied W3 file.
    assert.ok(w3Sql.includes(statementOf(functions.w3[name])), name)
  }
  // The constraint: the rollback's statement is W3's own, character for character.
  const constraint = (text) => text.match(/ALTER TABLE braunwork_private\.website_document_versions\n {2}DROP CONSTRAINT website_versions_fields_check,[\s\S]*?\);\n/)[0]
  assert.equal(constraint(files[W4_ROLLBACK_FILE]), constraint(w3Sql))
  assert.notEqual(constraint(files[W4_FILE]), constraint(w3Sql))
  for (const name of NEW_FIELDS) {
    assert.equal(constraint(files[W4_FILE]).split(`'${name}'`).length - 1, 3, name)
    assert.equal(constraint(w3Sql).includes(`'${name}'`), false, name)
  }
  // The only difference between the two constraints is the new names.
  const without = NEW_FIELDS.reduce((text, name) => text.replaceAll(`'${name}', `, '').replaceAll(`, '${name}'`, ''), constraint(files[W4_FILE]))
  assert.equal(without, constraint(w3Sql))
  // It runs on the W3 state only, and only once.
  assert.match(files[W4_FILE], /RAISE EXCEPTION 'W4 preflight failed: W3 is not applied\.';/)
  assert.match(files[W4_FILE], /RAISE EXCEPTION 'W4 preflight failed: W4 is already applied\.';/)
  assert.match(files[W4_FILE], /function text is not the generated W3 text: /)
  // The rollback refuses while a stored version uses a new field or is
  // larger than the earlier limit.
  assert.match(files[W4_ROLLBACK_FILE], /IF v_n > 0 OR v_big > 0 THEN\n {4}RAISE EXCEPTION 'W4 rollback refused: % stored version\(s\) use a new field, % are larger than the earlier size limit\. Nothing was changed\.', v_n, v_big;/)
  assert.match(files[W4_ROLLBACK_FILE], /SELECT count\(\*\) INTO v_big FROM braunwork_private\.website_document_versions AS v\n {2}WHERE \(v\.doc_key = 'photos' AND pg_catalog\.octet_length\(v\.content::text\) > 24576\);/)
  for (const name of NEW_FIELDS) assert.equal(files[W4_ROLLBACK_FILE].match(/SELECT count\(\*\) INTO v_n FROM[\s\S]*?;\n/)[0].split(`'${name}'`).length - 1, 4, name)
  assert.match(files[W4_ROLLBACK_FILE], /RAISE EXCEPTION 'W4 rollback preflight failed: W4 is not applied\.';/)
})

test('the hashes the shared-stage tool expects are those of the generated function texts', () => {
  const md5 = functionTextMd5()
  const w3 = w3FunctionTextMd5()
  assert.deepEqual(Object.keys(md5).sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'])
  for (const [sig, pair] of Object.entries(md5)) {
    assert.match(pair.w3, /^[0-9a-f]{32}$/)
    assert.match(pair.w4, /^[0-9a-f]{32}$/)
    assert.notEqual(pair.w3, pair.w4)
    // What W4 expects to find is what W3 left behind.
    assert.equal(pair.w3, w3[sig].w3, sig)
    // The SQL files pin exactly these texts.
    assert.ok(files[W4_FILE].includes(`'${pair.w3}')`) && files[W4_FILE].includes(`'${pair.w4}')`), sig)
    assert.ok(files[W4_ROLLBACK_FILE].includes(`'${pair.w3}')`) && files[W4_ROLLBACK_FILE].includes(`'${pair.w4}')`), sig)
  }
})

// The self-test inside the migration, held against the rules without a
// database: the JavaScript rules give the verdict the SQL expects for every
// sample, whatever Photos content is published at that moment.
test('the samples of the self-test: accepted and refused as the migration expects, also by the rules in JavaScript', () => {
  const samples = selfTest()
  const longText = String.fromCharCode(233).repeat(160)
  const published = [
    // Freshly seeded.
    { ...W2_INPUTS.seed },
    // In real use: a video and long descriptions on every fixed photo spot.
    { ...W2_INPUTS.seed,
      photos: { ...Object.fromEntries(Object.entries(W2_INPUTS.seed.photos).map(([name, list]) => [name, list.map((spot) => ({ ...spot, alt: longText }))])),
        home_video: [{ video: '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b', alt: longText, caption: 'Kickoff day highlights' }] } },
  ]
  assert.equal(samples.accepted.length, 9)
  assert.equal(samples.refused.length, 17)
  for (const pub of published) {
    for (const s of samples.accepted) {
      const content = s.js(pub[s.doc])
      assert.notEqual(validateWebsitePageContent(s.doc, content, W4_INPUTS.specs), null, s.label)
      assert.notEqual(validateWebsitePageContent(s.doc, content), null, s.label)
      // The W3 rules refuse every one that needs W4.
      const needsW4 = NEW_FIELDS.some((name) => Object.hasOwn(content, name))
      assert.equal(validateWebsitePageContent(s.doc, content, W3_INPUTS.specs) === null, needsW4, s.label)
    }
    for (const s of samples.refused) {
      const content = s.js(pub[s.doc])
      assert.equal(validateWebsitePageContent(s.doc, content, W4_INPUTS.specs), null, s.label)
      // Today's rules refuse it too, unless only the room a later
      // migration made lets it in (W6: more pictures, a larger limit).
      assert.equal(validateWebsitePageContent(s.doc, content, withRoomOf(W4_INPUTS.specs)), null, s.label)
    }
  }
  // The two size samples do not depend on what is published.
  const between = samples.accepted.find((s) => s.label === 'a content between the earlier and the new size limit').js()
  const above = samples.refused.find((s) => s.label === 'a content above the new size limit').js()
  assert.equal(jsonbTextLength(between), 28828)
  assert.ok(jsonbTextLength(between) > 24576 && jsonbTextLength(between) <= 32768)
  assert.equal(jsonbTextLength(above), 39708)
  // Only its size makes the larger one invalid.
  assert.notEqual(validateWebsitePageContent('photos', above, { photos: { ...W4_INPUTS.specs.photos, maxBytes: 65536 } }), null)
  // How much room the new limit gives: the fullest possible Photos content
  // (every place used, every description 160 characters long) fits with
  // plain ASCII descriptions, even below the earlier limit; with nothing
  // but two-byte characters it would not fit.
  const id = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const fullest = (character) => Object.fromEntries(Object.entries(W4_INPUTS.specs.photos.fields).map(([name, [, , most, shape]]) => [name,
    Array.from({ length: most }, () => (Object.hasOwn(shape, 'video')
      ? { video: id, alt: character.repeat(160), caption: character.repeat(60) }
      : { image: id, alt: character.repeat(160), focus: 'center' }))]))
  assert.equal(jsonbTextLength(fullest('a')), 23357)
  assert.notEqual(validateWebsitePageContent('photos', fullest('a'), W4_INPUTS.specs), null)
  assert.equal(jsonbTextLength(fullest(String.fromCharCode(233))), 38617)
  assert.equal(validateWebsitePageContent('photos', fullest(String.fromCharCode(233)), W4_INPUTS.specs), null)
  // Every sample is in the migration, under its label, and nowhere in the rollback.
  for (const s of [...samples.accepted, ...samples.refused]) {
    assert.ok(files[W4_FILE].includes(`      ('${s.label}', '${s.doc}',\n        ${s.sql})`), s.label)
    assert.equal(files[W4_ROLLBACK_FILE].includes(s.label), false, s.label)
  }
  assert.ok(files[W4_FILE].includes('NOT BETWEEN 24577 AND 32768'))
})
