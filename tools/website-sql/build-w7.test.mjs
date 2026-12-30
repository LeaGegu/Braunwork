// Database-free checks of the generated W7 SQL. Run: node --test tools/website-sql/
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { jsonbTextLength, validateWebsitePageContent, websitePageKeys, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { builtInPageContent } from '../../src/data/sitePageContent.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'
import { isSameOrWider, withRoomOf } from './rules-widening.mjs'
import {
  W6_FILE, W6_INPUTS, build as buildW6, functionTextMd5 as w6FunctionTextMd5, pagesSpecJson as w6PagesSpecJson,
} from './build-w6.mjs'
import { W7_FILE, W7_INPUTS, W7_ROLLBACK_FILE, addedFields, build, functionTextMd5, pagesSpecJson, selfTest } from './build-w7.mjs'

const { files, functions } = build()
const read = (name) => fs.readFileSync(path.join(REPO, name), 'utf8').replaceAll('\r\n', '\n')
const VALIDATOR = 'braunwork_private.website_validate_content'
const SAVE = 'public.website_save_draft'
const statementOf = (fn) => [...fn.head, ...fn.bodyLines, '$$;'].join('\n')
const NEW_FIELDS = { photos: ['reviews_videos'] }
const ALL_NEW = Object.values(NEW_FIELDS).flat()
const ID = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'

test('the committed W7 files are exactly what the generator builds', () => {
  assert.equal(read(W7_FILE), files[W7_FILE])
  assert.equal(read(W7_ROLLBACK_FILE), files[W7_ROLLBACK_FILE])
})

// W7 is applied and final. Its rules are the ones frozen in w7-inputs.json
// (the shared rules of the evening of 2026-12-28). Today's rules have moved
// on (W8, see build-w8.test.mjs) and may only have added to them: every W7
// field keeps its rule or, for a list, makes room for more entries, every
// field W7 made optional is still optional, and a size limit is the same
// or larger.
test('the rules W7 embeds are the frozen W7 rules; today\'s rules only add to them or make room', () => {
  assert.deepEqual(W7_INPUTS.pageKeys, [...websitePageKeys])
  for (const key of websitePageKeys) {
    const live = JSON.parse(JSON.stringify({ maxBytes: websitePageSpecs[key].maxBytes, fields: websitePageSpecs[key].fields,
      optional: websitePageSpecs[key].optional ?? [] }))
    const frozen = W7_INPUTS.specs[key]
    assert.ok(live.maxBytes >= frozen.maxBytes, key)
    for (const [field, rule] of Object.entries(frozen.fields)) assert.ok(isSameOrWider(rule, live.fields[field]), `${key}.${field}`)
    assert.deepEqual(live.optional.slice(0, frozen.optional.length), frozen.optional, key)
    assert.deepEqual(Object.keys(live.fields).filter((field) => !Object.hasOwn(frozen.fields, field)), live.optional.slice(frozen.optional.length), key)
  }
  const pages = JSON.parse(files[W7_FILE].match(/c_pages CONSTANT jsonb := '(\{.*\})'::jsonb;/)[1])
  assert.deepEqual(pages, pagesSpecJson())
  assert.deepEqual(pages.photos.optional, [...W6_INPUTS.specs.photos.optional, 'reviews_videos'])
  assert.equal(pages.photos.max_bytes, 65536)
  // Every other document has the rules W6 embedded, word for word.
  const w6Pages = w6PagesSpecJson()
  for (const key of websitePageKeys) if (key !== 'photos') assert.deepEqual(pages[key], w6Pages[key], key)
  // Photos: the W6 rules plus the new field, nothing else.
  assert.equal(pages.photos.max_bytes, w6Pages.photos.max_bytes)
  for (const [field, rule] of Object.entries(w6Pages.photos.fields)) assert.deepEqual(pages.photos.fields[field], rule, field)
  assert.deepEqual(Object.keys(pages.photos.fields).filter((f) => !(f in w6Pages.photos.fields)), NEW_FIELDS.photos)
  assert.equal(Object.keys(pages.photos.fields).at(-1), 'reviews_videos')
})

test('W7 only adds one optional field to Photos: every W6 rule and size limit is unchanged, and stored content stays valid', () => {
  assert.deepEqual(addedFields, NEW_FIELDS)
  for (const key of W6_INPUTS.pageKeys) {
    const before = W6_INPUTS.specs[key]
    const after = W7_INPUTS.specs[key]
    assert.equal(after.maxBytes, before.maxBytes, key)
    for (const [field, rule] of Object.entries(before.fields)) assert.deepEqual(after.fields[field], rule, `${key}.${field}`)
    assert.deepEqual(Object.keys(after.fields).filter((f) => !(f in before.fields)), NEW_FIELDS[key] ?? [], key)
    assert.deepEqual(after.optional, [...before.optional, ...(NEW_FIELDS[key] ?? [])], key)
    // The text W2 seeded passes the W7 rules as it is (also as today's
    // rules read it), and so does the website's built-in content.
    assert.notEqual(validateWebsitePageContent(key, W2_INPUTS.seed[key], W7_INPUTS.specs), null, key)
    assert.notEqual(validateWebsitePageContent(key, W2_INPUTS.seed[key]), null, key)
    // The built-in content: cut to the fields W7 knows under the W7 rules,
    // whole under today's rules.
    const known = Object.fromEntries(Object.entries(builtInPageContent[key]).filter(([field]) => Object.hasOwn(after.fields, field)))
    assert.notEqual(validateWebsitePageContent(key, known, W7_INPUTS.specs), null, key)
    assert.notEqual(validateWebsitePageContent(key, builtInPageContent[key]), null, key)
  }
  // The new rule: up to six video reviews; each names an uploaded video (or
  // none), who speaks (1 to 80 characters), one short line under the name
  // (up to 80) and one line said in the video (up to 240), each one line.
  const photos = W7_INPUTS.specs.photos.fields
  assert.deepEqual(photos.reviews_videos, ['o', 0, 6, { video: ['i'], name: ['s', 1, 80], detail: ['s', 0, 80], quote: ['s', 0, 240] }])
  // A video is named the way the Home and the Process video are.
  assert.deepEqual(photos.reviews_videos[3].video, photos.home_video[3].video)
  // The six reviews at their longest add well under 4 KB to Photos.
  const six = Array.from({ length: 6 }, () => ({ video: ID, name: 'n'.repeat(80), detail: 'd'.repeat(80), quote: 'q'.repeat(240) }))
  assert.ok(jsonbTextLength({ reviews_videos: six }) < 4096, String(jsonbTextLength({ reviews_videos: six })))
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
    for (const fn of [functions.w6[VALIDATOR], functions.w6[SAVE], functions.w7[VALIDATOR], functions.w7[SAVE]]) outside = outside.replaceAll(statementOf(fn), '')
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

test('the two replaced functions differ from the generated W6 text only where W7 says so', () => {
  const w6 = buildW6().functions
  assert.deepEqual(functions.w2, w6.w2)
  assert.deepEqual(functions.w3, w6.w3)
  assert.deepEqual(functions.w4, w6.w4)
  assert.deepEqual(functions.w5, w6.w5)
  assert.deepEqual(functions.w6, w6.w6)
  assert.deepEqual(Object.keys(functions.w7).sort(), [VALIDATOR, SAVE].sort())
  // website_save_draft: the WHEN line of Photos, nothing else.
  const before = functions.w6[SAVE].bodyLines
  const after = functions.w7[SAVE].bodyLines
  assert.equal(after.length, before.length)
  const changed = after.map((line, i) => [before[i], line]).filter(([a, b]) => a !== b)
  assert.equal(changed.length, 1)
  const names = (line) => [...line.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).slice(1)
  const [a, b] = changed[0]
  assert.match(a, /^\s+WHEN 'photos' THEN ARRAY\[/)
  assert.deepEqual(names(b).filter((n) => !names(a).includes(n)), ['reviews_videos'])
  assert.deepEqual(names(a).filter((n) => !names(b).includes(n)), [])
  assert.deepEqual(names(b), [...names(b)].sort())
  assert.equal(names(a).length, 38)
  assert.equal(names(b).length, 39)
  assert.deepEqual(functions.w7[SAVE].head, functions.w6[SAVE].head)
  // The validator: the one line with the embedded rules, nothing else.
  const v0 = functions.w6[VALIDATOR].bodyLines
  const v1 = functions.w7[VALIDATOR].bodyLines
  assert.equal(v1.length, v0.length)
  const lines = v1.map((line, i) => [v0[i], line]).filter(([x, y]) => x !== y)
  assert.equal(lines.length, 1)
  assert.ok(lines[0].every((line) => line.startsWith('  c_pages CONSTANT jsonb := ')))
  assert.deepEqual(functions.w7[VALIDATOR].head, functions.w6[VALIDATOR].head)
  // The size limit is read from those rules, and nowhere else.
  assert.equal(v1.filter((line) => line.includes("octet_length(p_content::text) > COALESCE((c_pages -> p_doc_key ->> 'max_bytes')::integer, 8192)")).length, 1)
  assert.equal(v1.filter((line) => /octet_length/.test(line)).length, 1)
})

test('the migration applies the W7 text and the rollback puts the W6 text back unchanged', () => {
  const w6Sql = read(W6_FILE)
  for (const name of [VALIDATOR, SAVE]) {
    assert.ok(files[W7_FILE].includes(statementOf(functions.w7[name])), name)
    assert.ok(files[W7_ROLLBACK_FILE].includes(statementOf(functions.w6[name])), name)
    assert.equal(files[W7_FILE].includes(statementOf(functions.w6[name])), false, name)
    assert.equal(files[W7_ROLLBACK_FILE].includes(statementOf(functions.w7[name])), false, name)
    // ... and that W6 text is the text of the applied W6 file.
    assert.ok(w6Sql.includes(statementOf(functions.w6[name])), name)
  }
  // The constraint: the rollback's statement is W6's own, character for character.
  const constraint = (text) => text.match(/ALTER TABLE braunwork_private\.website_document_versions\n {2}DROP CONSTRAINT website_versions_fields_check,[\s\S]*?\);\n/)[0]
  assert.equal(constraint(files[W7_ROLLBACK_FILE]), constraint(w6Sql))
  assert.notEqual(constraint(files[W7_FILE]), constraint(w6Sql))
  for (const name of ALL_NEW) {
    assert.equal(constraint(files[W7_FILE]).split(`'${name}'`).length - 1, 3, name)
    assert.equal(constraint(w6Sql).includes(`'${name}'`), false, name)
  }
  // The only difference between the two constraints is the new name.
  const without = ALL_NEW.reduce((text, name) => text.replaceAll(`'${name}', `, '').replaceAll(`, '${name}'`, ''), constraint(files[W7_FILE]))
  assert.equal(without, constraint(w6Sql))
  // It runs on the W6 state only, and only once.
  assert.match(files[W7_FILE], /LIKE '%''services_other_more_8''%'\) THEN\n {4}RAISE EXCEPTION 'W7 preflight failed: W6 is not applied\.';/)
  assert.match(files[W7_FILE], /LIKE '%''reviews_videos''%'\) THEN\n {4}RAISE EXCEPTION 'W7 preflight failed: W7 is already applied\.';/)
  assert.match(files[W7_FILE], /function text is not the generated W6 text: /)
  // Every name W3 to W6 added is checked in the constraint before and
  // after; the new name is absent before and present after.
  const linesOf = (text, line) => text.split('\n').filter((l) => l.replace(/;$/, '') === line).length
  const earlier = W6_INPUTS.pageKeys.flatMap((key) => W6_INPUTS.specs[key].optional)
  assert.equal(earlier.length, 35)
  for (const name of earlier) {
    for (const text of [files[W7_FILE], files[W7_ROLLBACK_FILE]]) {
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`), 2, name)
    }
  }
  for (const name of ALL_NEW) {
    for (const text of [files[W7_FILE], files[W7_ROLLBACK_FILE]]) {
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) NOT LIKE '%''${name}''%'`), 1, name)
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`), 1, name)
    }
  }
  // The rollback refuses while a stored version uses the new field. No size
  // limit changed and no list got more room, so there is nothing else to
  // refuse for.
  const rollback = files[W7_ROLLBACK_FILE]
  assert.match(rollback, /IF v_n > 0 THEN\n {4}RAISE EXCEPTION 'W7 rollback refused: % stored version\(s\) use the new field\. Nothing was changed\.', v_n;/)
  assert.equal(/v_room|v_big|octet_length\(v\.content/.test(rollback), false)
  assert.equal(/v_room|v_big|octet_length\(v\.content/.test(files[W7_FILE]), false)
  const uses = rollback.match(/SELECT count\(\*\) INTO v_n FROM braunwork_private\.website_document_versions AS v\n[\s\S]*?;\n/)[0]
  for (const name of ALL_NEW) assert.equal(uses.split(`'${name}'`).length - 1, 4, name)
  assert.match(uses, /v\.doc_key = 'photos' AND \(v\.content \?\| ARRAY\['reviews_videos'\]::text\[\]/)
  assert.match(rollback, /RAISE EXCEPTION 'W7 rollback preflight failed: W7 is not applied\.';/)
})

test('the hashes the shared-stage tool expects are those of the generated function texts', () => {
  const md5 = functionTextMd5()
  const w6 = w6FunctionTextMd5()
  assert.deepEqual(Object.keys(md5).sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'])
  // What W6 left behind on the shared database (its P33 found these texts).
  assert.equal(md5['braunwork_private.website_validate_content(text, jsonb)'].w6, 'd5e39a4b549fdbed3f9781c30223edfd')
  assert.equal(md5['public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'].w6, 'd5c1306b7249a9dab101099264873e70')
  for (const [sig, pair] of Object.entries(md5)) {
    assert.match(pair.w6, /^[0-9a-f]{32}$/)
    assert.match(pair.w7, /^[0-9a-f]{32}$/)
    assert.notEqual(pair.w6, pair.w7)
    // What W7 expects to find is what W6 left behind.
    assert.equal(pair.w6, w6[sig].w6, sig)
    // The SQL files pin exactly these texts.
    assert.ok(files[W7_FILE].includes(`'${pair.w6}')`) && files[W7_FILE].includes(`'${pair.w7}')`), sig)
    assert.ok(files[W7_ROLLBACK_FILE].includes(`'${pair.w6}')`) && files[W7_ROLLBACK_FILE].includes(`'${pair.w7}')`), sig)
  }
})

// The self-test inside the migration, held against the rules without a
// database: the JavaScript rules give the verdict the SQL expects for every
// sample, whatever Photos content is published at that moment.
test('the samples of the self-test: accepted and refused as the migration expects, also by the rules in JavaScript', () => {
  const samples = selfTest()
  const longText = String.fromCharCode(233).repeat(160)
  const spot = (alt) => ({ image: ID, alt, focus: 'center' })
  const published = [
    // Freshly seeded.
    { ...W2_INPUTS.seed },
    // In real use, as on the shared database since W6: a Home and a
    // Process video, long descriptions on every fixed photo spot, the
    // further pictures of every service, material and the team, the
    // further services in use, a material group's own pictures.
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
        services_other_more_3: Array.from({ length: 2 }, () => spot('A further picture of the work')) } },
  ]
  assert.equal(samples.accepted.length, 10)
  assert.equal(samples.refused.length, 23)
  for (const pub of published) {
    for (const s of samples.accepted) {
      const content = s.js(pub[s.doc])
      assert.notEqual(validateWebsitePageContent(s.doc, content, W7_INPUTS.specs), null, s.label)
      assert.notEqual(validateWebsitePageContent(s.doc, content), null, s.label)
      // The W6 rules refuse every one that needs W7.
      const needsW7 = ALL_NEW.some((name) => Object.hasOwn(content, name))
      assert.equal(validateWebsitePageContent(s.doc, content, W6_INPUTS.specs) === null, needsW7, s.label)
    }
    for (const s of samples.refused) {
      const content = s.js(pub[s.doc])
      assert.equal(validateWebsitePageContent(s.doc, content, W7_INPUTS.specs), null, s.label)
      // Today's rules refuse it too, unless only the room a later
      // migration made lets it in (W8 raised the size limit of Photos).
      assert.equal(validateWebsitePageContent(s.doc, content, withRoomOf(W7_INPUTS.specs)), null, s.label)
    }
  }
  // The samples that need W7 cover the new field, with all its places used.
  for (const name of ALL_NEW) assert.ok(samples.accepted.some((s) => Object.hasOwn(s.js(W2_INPUTS.seed[s.doc]), name)), name)
  assert.ok(samples.accepted.some((s) => s.js(W2_INPUTS.seed[s.doc]).reviews_videos?.length === 6))
  assert.ok(samples.refused.some((s) => s.js(W2_INPUTS.seed[s.doc]).reviews_videos?.length === 7))
  // The two size samples do not depend on what is published: the fullest
  // Photos content fits with plain letters, and only its size makes the
  // one with three-byte letters invalid.
  const fullest = samples.accepted.find((s) => s.label.startsWith('the fullest Photos content')).js()
  const over = samples.refused.find((s) => s.label.startsWith('the fullest Photos content in three-byte letters')).js()
  for (const content of [fullest, over]) {
    assert.deepEqual(Object.keys(content), Object.keys(W7_INPUTS.specs.photos.fields))
    for (const [name, [, , most]] of Object.entries(W7_INPUTS.specs.photos.fields)) assert.equal(content[name].length, most, name)
  }
  assert.deepEqual(samples.sizes, { fullest: 58579, over: 136259 })
  assert.equal(jsonbTextLength(fullest), samples.sizes.fullest)
  assert.equal(jsonbTextLength(over), samples.sizes.over)
  assert.ok(samples.sizes.fullest <= 65536)
  assert.notEqual(validateWebsitePageContent('photos', over, { photos: { ...W7_INPUTS.specs.photos, maxBytes: 262144 } }), null)
  // Every sample is in the migration, under its label, and nowhere in the rollback.
  for (const s of [...samples.accepted, ...samples.refused]) {
    assert.ok(files[W7_FILE].includes(`      ('${s.label.replaceAll("'", "''")}', '${s.doc}',\n        ${s.sql})`), s.label)
    assert.equal(files[W7_ROLLBACK_FILE].includes(s.label), false, s.label)
  }
  assert.ok(files[W7_FILE].includes('IF pg_catalog.octet_length(v_fullest::text) > 65536\n     OR pg_catalog.octet_length(v_over::text) <= 65536 THEN'))
})
