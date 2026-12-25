// Database-free checks of the generated W5 SQL. Run: node --test tools/website-sql/
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { jsonbTextLength, validateWebsitePageContent, websitePageKeys, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { builtInPageContent } from '../../src/data/sitePageContent.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'
import { isSameOrWider, withRoomOf } from './rules-widening.mjs'
import {
  W4_FILE, W4_INPUTS, build as buildW4, functionTextMd5 as w4FunctionTextMd5, pagesSpecJson as w4PagesSpecJson,
} from './build-w4.mjs'
import { W5_FILE, W5_INPUTS, W5_ROLLBACK_FILE, addedFields, build, functionTextMd5, pagesSpecJson, selfTest } from './build-w5.mjs'

const { files, functions } = build()
const read = (name) => fs.readFileSync(path.join(REPO, name), 'utf8').replaceAll('\r\n', '\n')
const VALIDATOR = 'braunwork_private.website_validate_content'
const SAVE = 'public.website_save_draft'
const statementOf = (fn) => [...fn.head, ...fn.bodyLines, '$$;'].join('\n')
const NEW_FIELDS = { home: ['highlights'], photos: ['process_video', 'about_team_more'] }
const ALL_NEW = Object.values(NEW_FIELDS).flat()
const W4_PHOTOS_OPTIONAL = [
  'home_video',
  'services_more_1', 'services_more_2', 'services_more_3', 'services_more_4', 'services_more_5', 'services_more_6',
  'materials_more_1', 'materials_more_2', 'materials_more_3', 'materials_more_4', 'materials_more_5', 'materials_more_6',
  'services_other',
]
const ID = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'

test('the committed W5 files are exactly what the generator builds', () => {
  assert.equal(read(W5_FILE), files[W5_FILE])
  assert.equal(read(W5_ROLLBACK_FILE), files[W5_ROLLBACK_FILE])
})

// W5 is applied and final. Its rules are the ones frozen in w5-inputs.json
// (the shared rules of the evening of 2026-12-24). Today's rules have moved
// on (W6, see build-w6.test.mjs) and may only have added to them: every W5
// field keeps its rule or, for a list, makes room for more entries, every
// field W5 made optional is still optional, and a size limit is the same
// or larger.
test('the rules W5 embeds are the frozen W5 rules; today\'s rules only add to them or make room', () => {
  assert.deepEqual(W5_INPUTS.pageKeys, [...websitePageKeys])
  for (const key of websitePageKeys) {
    const live = JSON.parse(JSON.stringify({ maxBytes: websitePageSpecs[key].maxBytes, fields: websitePageSpecs[key].fields,
      optional: websitePageSpecs[key].optional ?? [] }))
    const frozen = W5_INPUTS.specs[key]
    assert.ok(live.maxBytes >= frozen.maxBytes, key)
    for (const [field, rule] of Object.entries(frozen.fields)) assert.ok(isSameOrWider(rule, live.fields[field]), `${key}.${field}`)
    assert.deepEqual(live.optional.slice(0, frozen.optional.length), frozen.optional, key)
    assert.deepEqual(Object.keys(live.fields).filter((field) => !Object.hasOwn(frozen.fields, field)), live.optional.slice(frozen.optional.length), key)
  }
  const pages = JSON.parse(files[W5_FILE].match(/c_pages CONSTANT jsonb := '(\{.*\})'::jsonb;/)[1])
  assert.deepEqual(pages, pagesSpecJson())
  assert.deepEqual(pages.home.optional, ['highlights'])
  assert.deepEqual(pages.photos.optional, [...W4_PHOTOS_OPTIONAL, 'process_video', 'about_team_more'])
  assert.equal(pages.home.max_bytes, 8192)
  assert.equal(pages.photos.max_bytes, 32768)
  // Every other document has the rules W4 embedded, word for word.
  const w4Pages = w4PagesSpecJson()
  for (const key of websitePageKeys) if (key !== 'home' && key !== 'photos') assert.deepEqual(pages[key], w4Pages[key], key)
  // Home and Photos: the W4 rules plus the new fields, nothing else.
  for (const key of ['home', 'photos']) {
    assert.equal(pages[key].max_bytes, w4Pages[key].max_bytes, key)
    for (const [field, rule] of Object.entries(w4Pages[key].fields)) assert.deepEqual(pages[key].fields[field], rule, `${key}.${field}`)
    assert.deepEqual(Object.keys(pages[key].fields).filter((f) => !(f in w4Pages[key].fields)), NEW_FIELDS[key], key)
  }
})

test('W5 only adds optional fields to Home and Photos: every W4 rule and size limit is unchanged, and stored content stays valid', () => {
  assert.deepEqual(addedFields, NEW_FIELDS)
  for (const key of W4_INPUTS.pageKeys) {
    const before = W4_INPUTS.specs[key]
    const after = W5_INPUTS.specs[key]
    assert.equal(after.maxBytes, before.maxBytes, key)
    for (const [field, rule] of Object.entries(before.fields)) assert.deepEqual(after.fields[field], rule, `${key}.${field}`)
    assert.deepEqual(Object.keys(after.fields).filter((f) => !(f in before.fields)), NEW_FIELDS[key] ?? [], key)
    assert.deepEqual(after.optional, [...before.optional, ...(NEW_FIELDS[key] ?? [])], key)
    // The text W2 seeded passes the W5 rules as it is (also as today's
    // rules read it), and so does the website's built-in content.
    assert.notEqual(validateWebsitePageContent(key, W2_INPUTS.seed[key], W5_INPUTS.specs), null, key)
    assert.notEqual(validateWebsitePageContent(key, W2_INPUTS.seed[key]), null, key)
    // The built-in content: cut to the fields W5 knows under the W5 rules,
    // whole under today's rules.
    const known = Object.fromEntries(Object.entries(builtInPageContent[key]).filter(([field]) => Object.hasOwn(after.fields, field)))
    assert.notEqual(validateWebsitePageContent(key, known, W5_INPUTS.specs), null, key)
    assert.notEqual(validateWebsitePageContent(key, builtInPageContent[key]), null, key)
  }
  // The new rules: up to three highlights, each a published project or a
  // service tile named by a short address; one video behind Process, like
  // the Home video; up to seven further team pictures, like every photo spot.
  const home = W5_INPUTS.specs.home.fields
  const photos = W5_INPUTS.specs.photos.fields
  assert.deepEqual(home.highlights, ['o', 0, 3, { kind: ['c', ['project', 'service']], ref: ['s', 1, 80] }])
  assert.deepEqual(photos.process_video, photos.home_video)
  assert.deepEqual(photos.process_video.slice(0, 3), ['o', 1, 1])
  assert.deepEqual(photos.about_team_more, ['o', 0, 7, photos.services[3]])
  // Room left in Home for the highlights: the seeded and the built-in text
  // with three highlights at their longest stay well inside the limit.
  const three = Array.from({ length: 3 }, () => ({ kind: 'project', ref: 'r'.repeat(80) }))
  for (const content of [W2_INPUTS.seed.home, builtInPageContent.home]) {
    const withThree = { ...content, highlights: three }
    assert.notEqual(validateWebsitePageContent('home', withThree, W5_INPUTS.specs), null)
    assert.ok(jsonbTextLength(withThree) < 8192 / 2, String(jsonbTextLength(withThree)))
  }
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
    for (const fn of [functions.w4[VALIDATOR], functions.w4[SAVE], functions.w5[VALIDATOR], functions.w5[SAVE]]) outside = outside.replaceAll(statementOf(fn), '')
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

test('the two replaced functions differ from the generated W4 text only where W5 says so', () => {
  const w4 = buildW4().functions
  assert.deepEqual(functions.w2, w4.w2)
  assert.deepEqual(functions.w3, w4.w3)
  assert.deepEqual(functions.w4, w4.w4)
  assert.deepEqual(Object.keys(functions.w5).sort(), [VALIDATOR, SAVE].sort())
  // website_save_draft: the WHEN lines of Home and Photos, nothing else.
  const before = functions.w4[SAVE].bodyLines
  const after = functions.w5[SAVE].bodyLines
  assert.equal(after.length, before.length)
  const changed = after.map((line, i) => [before[i], line]).filter(([a, b]) => a !== b)
  assert.equal(changed.length, 2)
  const names = (line) => [...line.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).slice(1)
  for (const [[a, b], key, count] of [[changed[0], 'home', 12], [changed[1], 'photos', 24]]) {
    assert.match(a, new RegExp(`^\\s+WHEN '${key}' THEN ARRAY\\[`), key)
    assert.deepEqual(names(b).filter((n) => !names(a).includes(n)).sort(), [...NEW_FIELDS[key]].sort(), key)
    assert.deepEqual(names(a).filter((n) => !names(b).includes(n)), [], key)
    assert.deepEqual(names(b), [...names(b)].sort(), key)
    assert.equal(names(b).length, count, key)
  }
  assert.deepEqual(functions.w5[SAVE].head, functions.w4[SAVE].head)
  // The validator: the one line with the embedded rules, nothing else.
  const v0 = functions.w4[VALIDATOR].bodyLines
  const v1 = functions.w5[VALIDATOR].bodyLines
  assert.equal(v1.length, v0.length)
  const lines = v1.map((line, i) => [v0[i], line]).filter(([x, y]) => x !== y)
  assert.equal(lines.length, 1)
  assert.ok(lines[0].every((line) => line.startsWith('  c_pages CONSTANT jsonb := ')))
  assert.deepEqual(functions.w5[VALIDATOR].head, functions.w4[VALIDATOR].head)
  // The size limit is read from those rules, and nowhere else.
  assert.equal(v1.filter((line) => line.includes("octet_length(p_content::text) > COALESCE((c_pages -> p_doc_key ->> 'max_bytes')::integer, 8192)")).length, 1)
  assert.equal(v1.filter((line) => /octet_length/.test(line)).length, 1)
})

test('the migration applies the W5 text and the rollback puts the W4 text back unchanged', () => {
  const w4Sql = read(W4_FILE)
  for (const name of [VALIDATOR, SAVE]) {
    assert.ok(files[W5_FILE].includes(statementOf(functions.w5[name])), name)
    assert.ok(files[W5_ROLLBACK_FILE].includes(statementOf(functions.w4[name])), name)
    assert.equal(files[W5_FILE].includes(statementOf(functions.w4[name])), false, name)
    assert.equal(files[W5_ROLLBACK_FILE].includes(statementOf(functions.w5[name])), false, name)
    // ... and that W4 text is the text of the applied W4 file.
    assert.ok(w4Sql.includes(statementOf(functions.w4[name])), name)
  }
  // The constraint: the rollback's statement is W4's own, character for character.
  const constraint = (text) => text.match(/ALTER TABLE braunwork_private\.website_document_versions\n {2}DROP CONSTRAINT website_versions_fields_check,[\s\S]*?\);\n/)[0]
  assert.equal(constraint(files[W5_ROLLBACK_FILE]), constraint(w4Sql))
  assert.notEqual(constraint(files[W5_FILE]), constraint(w4Sql))
  for (const name of ALL_NEW) {
    assert.equal(constraint(files[W5_FILE]).split(`'${name}'`).length - 1, 3, name)
    assert.equal(constraint(w4Sql).includes(`'${name}'`), false, name)
  }
  // The only difference between the two constraints is the new names.
  const without = ALL_NEW.reduce((text, name) => text.replaceAll(`'${name}', `, '').replaceAll(`, '${name}'`, ''), constraint(files[W5_FILE]))
  assert.equal(without, constraint(w4Sql))
  // It runs on the W4 state only, and only once.
  assert.match(files[W5_FILE], /RAISE EXCEPTION 'W5 preflight failed: W4 is not applied\.';/)
  assert.match(files[W5_FILE], /LIKE '%''services_other''%'\) THEN\n {4}RAISE EXCEPTION 'W5 preflight failed: W4 is not applied\.';/)
  assert.match(files[W5_FILE], /LIKE '%''highlights''%'\) THEN\n {4}RAISE EXCEPTION 'W5 preflight failed: W5 is already applied\.';/)
  assert.match(files[W5_FILE], /function text is not the generated W4 text: /)
  // Every name W3 and W4 added is checked in the constraint before and
  // after; the new names are absent before and present after.
  const linesOf = (text, line) => text.split('\n').filter((l) => l.replace(/;$/, '') === line).length
  for (const name of [...W4_INPUTS.specs.about.optional, ...W4_PHOTOS_OPTIONAL]) {
    for (const text of [files[W5_FILE], files[W5_ROLLBACK_FILE]]) {
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`), 2, name)
    }
  }
  for (const name of ALL_NEW) {
    for (const text of [files[W5_FILE], files[W5_ROLLBACK_FILE]]) {
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) NOT LIKE '%''${name}''%'`), 1, name)
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`), 1, name)
    }
  }
  // The rollback refuses while a stored version uses a new field. No size
  // limit changed, so there is nothing else to refuse for.
  assert.match(files[W5_ROLLBACK_FILE], /IF v_n > 0 THEN\n {4}RAISE EXCEPTION 'W5 rollback refused: % stored version\(s\) use a new field\. Nothing was changed\.', v_n;/)
  assert.equal(/v_big|octet_length\(v\.content/.test(files[W5_ROLLBACK_FILE]), false)
  const uses = files[W5_ROLLBACK_FILE].match(/SELECT count\(\*\) INTO v_n FROM braunwork_private\.website_document_versions AS v\n[\s\S]*?;\n/)[0]
  for (const name of ALL_NEW) assert.equal(uses.split(`'${name}'`).length - 1, 4, name)
  assert.match(uses, /v\.doc_key = 'home' AND \(v\.content \?\| ARRAY\['highlights'\]::text\[\]/)
  assert.match(uses, /v\.doc_key = 'photos' AND \(v\.content \?\| ARRAY\['process_video', 'about_team_more'\]::text\[\]/)
  assert.match(files[W5_ROLLBACK_FILE], /RAISE EXCEPTION 'W5 rollback preflight failed: W5 is not applied\.';/)
})

test('the hashes the shared-stage tool expects are those of the generated function texts', () => {
  const md5 = functionTextMd5()
  const w4 = w4FunctionTextMd5()
  assert.deepEqual(Object.keys(md5).sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'])
  // What W4 left behind on the shared database (its P27 found these texts).
  assert.equal(md5['braunwork_private.website_validate_content(text, jsonb)'].w4, 'd3108b459f22e29b5caa0cce5f713d0a')
  assert.equal(md5['public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'].w4, '821ce3ae4a5793a3b03994a256f72665')
  for (const [sig, pair] of Object.entries(md5)) {
    assert.match(pair.w4, /^[0-9a-f]{32}$/)
    assert.match(pair.w5, /^[0-9a-f]{32}$/)
    assert.notEqual(pair.w4, pair.w5)
    // What W5 expects to find is what W4 left behind.
    assert.equal(pair.w4, w4[sig].w4, sig)
    // The SQL files pin exactly these texts.
    assert.ok(files[W5_FILE].includes(`'${pair.w4}')`) && files[W5_FILE].includes(`'${pair.w5}')`), sig)
    assert.ok(files[W5_ROLLBACK_FILE].includes(`'${pair.w4}')`) && files[W5_ROLLBACK_FILE].includes(`'${pair.w5}')`), sig)
  }
})

// The self-test inside the migration, held against the rules without a
// database: the JavaScript rules give the verdict the SQL expects for every
// sample, whatever Home and Photos content is published at that moment.
test('the samples of the self-test: accepted and refused as the migration expects, also by the rules in JavaScript', () => {
  const samples = selfTest()
  const longText = String.fromCharCode(233).repeat(160)
  const spot = (alt) => ({ image: ID, alt, focus: 'center' })
  const published = [
    // Freshly seeded.
    { ...W2_INPUTS.seed },
    // In real use: a Home video, long descriptions on every fixed photo
    // spot, the further pictures of every service and material and the
    // four further services in use (as on the shared database since W4).
    { ...W2_INPUTS.seed,
      photos: { ...Object.fromEntries(Object.entries(W2_INPUTS.seed.photos).map(([name, list]) => [name, list.map((s) => ({ ...s, alt: longText }))])),
        home_video: [{ video: ID, alt: longText, caption: 'On site, day two' }],
        services_more_1: Array.from({ length: 7 }, () => spot('A further picture of the work')),
        services_more_2: Array.from({ length: 2 }, () => spot('A further picture of the work')),
        materials_more_1: Array.from({ length: 2 }, () => spot('A close-up')),
        services_other: Array.from({ length: 8 }, (_, i) => spot(i < 3 ? 'A further service' : '')) } },
  ]
  assert.equal(samples.accepted.length, 15)
  assert.equal(samples.refused.length, 30)
  for (const pub of published) {
    for (const s of samples.accepted) {
      const content = s.js(pub[s.doc])
      assert.notEqual(validateWebsitePageContent(s.doc, content, W5_INPUTS.specs), null, s.label)
      assert.notEqual(validateWebsitePageContent(s.doc, content), null, s.label)
      // The W4 rules refuse every one that needs W5.
      const needsW5 = ALL_NEW.some((name) => Object.hasOwn(content, name))
      assert.equal(validateWebsitePageContent(s.doc, content, W4_INPUTS.specs) === null, needsW5, s.label)
    }
    for (const s of samples.refused) {
      const content = s.js(pub[s.doc])
      assert.equal(validateWebsitePageContent(s.doc, content, W5_INPUTS.specs), null, s.label)
      // Today's rules refuse it too, unless only the room a later
      // migration made lets it in (W6: more pictures, a larger limit).
      assert.equal(validateWebsitePageContent(s.doc, content, withRoomOf(W5_INPUTS.specs)), null, s.label)
    }
  }
  // The samples that need W5 cover every new field.
  for (const name of ALL_NEW) assert.ok(samples.accepted.some((s) => Object.hasOwn(s.js(W2_INPUTS.seed[s.doc]), name)), name)
  // The two size samples do not depend on what is published: the fullest
  // Photos content fits with plain letters, and only its size makes the
  // one with three-byte letters invalid.
  const fullest = samples.accepted.find((s) => s.label.startsWith('the fullest Photos content')).js()
  const over = samples.refused.find((s) => s.label.startsWith('the fullest Photos content in three-byte letters')).js()
  for (const content of [fullest, over]) {
    assert.deepEqual(Object.keys(content), Object.keys(W5_INPUTS.specs.photos.fields))
    for (const [name, [, , most]] of Object.entries(W5_INPUTS.specs.photos.fields)) assert.equal(content[name].length, most, name)
  }
  assert.equal(jsonbTextLength(fullest), 25381)
  assert.ok(jsonbTextLength(fullest) <= 32768)
  assert.equal(jsonbTextLength(over), 58581)
  assert.notEqual(validateWebsitePageContent('photos', over, { photos: { ...W5_INPUTS.specs.photos, maxBytes: 131072 } }), null)
  // Every sample is in the migration, under its label, and nowhere in the rollback.
  for (const s of [...samples.accepted, ...samples.refused]) {
    assert.ok(files[W5_FILE].includes(`      ('${s.label}', '${s.doc}',\n        ${s.sql})`), s.label)
    assert.equal(files[W5_ROLLBACK_FILE].includes(s.label), false, s.label)
  }
  assert.ok(files[W5_FILE].includes('IF pg_catalog.octet_length(v_fullest::text) > 32768\n     OR pg_catalog.octet_length(v_over::text) <= 32768 THEN'))
})
