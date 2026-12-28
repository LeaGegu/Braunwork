// Database-free checks of the generated W6 SQL. Run: node --test tools/website-sql/
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { jsonbTextLength, validateWebsitePageContent, websitePageKeys, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { builtInPageContent } from '../../src/data/sitePageContent.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'
import { isSameOrWider, withRoomOf } from './rules-widening.mjs'
import {
  W5_FILE, W5_INPUTS, build as buildW5, functionTextMd5 as w5FunctionTextMd5, pagesSpecJson as w5PagesSpecJson,
} from './build-w5.mjs'
import {
  W6_FILE, W6_INPUTS, W6_ROLLBACK_FILE, addedFields, build, functionTextMd5, pagesSpecJson, raisedLimits, selfTest, widenedLists,
} from './build-w6.mjs'

const { files, functions } = build()
const read = (name) => fs.readFileSync(path.join(REPO, name), 'utf8').replaceAll('\r\n', '\n')
const VALIDATOR = 'braunwork_private.website_validate_content'
const SAVE = 'public.website_save_draft'
const statementOf = (fn) => [...fn.head, ...fn.bodyLines, '$$;'].join('\n')
const GROUPS = ['materials_group_1', 'materials_group_2', 'materials_group_3', 'materials_group_4', 'materials_group_5', 'materials_group_6']
const OTHERS = Array.from({ length: 8 }, (_, i) => `services_other_more_${i + 1}`)
const NEW_FIELDS = { services: ['other_descriptions'], photos: [...GROUPS, ...OTHERS] }
const ALL_NEW = Object.values(NEW_FIELDS).flat()
const WIDENED = Array.from({ length: 6 }, (_, i) => `services_more_${i + 1}`)
const ID = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'

test('the committed W6 files are exactly what the generator builds', () => {
  assert.equal(read(W6_FILE), files[W6_FILE])
  assert.equal(read(W6_ROLLBACK_FILE), files[W6_ROLLBACK_FILE])
})

// W6 is applied and final. Its rules are the ones frozen in w6-inputs.json
// (the shared rules of the night of 2026-12-25). Today's rules have moved
// on (W7, see build-w7.test.mjs) and may only have added to them: every W6
// field keeps its rule or, for a list, makes room for more entries, every
// field W6 made optional is still optional, and a size limit is the same
// or larger.
test('the rules W6 embeds are the frozen W6 rules; today\'s rules only add to them or make room', () => {
  assert.deepEqual(W6_INPUTS.pageKeys, [...websitePageKeys])
  for (const key of websitePageKeys) {
    const live = JSON.parse(JSON.stringify({ maxBytes: websitePageSpecs[key].maxBytes, fields: websitePageSpecs[key].fields,
      optional: websitePageSpecs[key].optional ?? [] }))
    const frozen = W6_INPUTS.specs[key]
    assert.ok(live.maxBytes >= frozen.maxBytes, key)
    for (const [field, rule] of Object.entries(frozen.fields)) assert.ok(isSameOrWider(rule, live.fields[field]), `${key}.${field}`)
    assert.deepEqual(live.optional.slice(0, frozen.optional.length), frozen.optional, key)
    assert.deepEqual(Object.keys(live.fields).filter((field) => !Object.hasOwn(frozen.fields, field)), live.optional.slice(frozen.optional.length), key)
  }
  const pages = JSON.parse(files[W6_FILE].match(/c_pages CONSTANT jsonb := '(\{.*\})'::jsonb;/)[1])
  assert.deepEqual(pages, pagesSpecJson())
  assert.deepEqual(pages.services.optional, ['other_descriptions'])
  assert.deepEqual(pages.photos.optional, [...W5_INPUTS.specs.photos.optional, ...GROUPS, ...OTHERS])
  assert.equal(pages.services.max_bytes, 8192)
  assert.equal(pages.photos.max_bytes, 65536)
  // Every other document has the rules W5 embedded, word for word.
  const w5Pages = w5PagesSpecJson()
  for (const key of websitePageKeys) if (key !== 'services' && key !== 'photos') assert.deepEqual(pages[key], w5Pages[key], key)
  // Services: the W5 rules plus the descriptions, nothing else.
  assert.equal(pages.services.max_bytes, w5Pages.services.max_bytes)
  for (const [field, rule] of Object.entries(w5Pages.services.fields)) assert.deepEqual(pages.services.fields[field], rule, field)
  // Photos: the W5 rules, the six lists of a service tile with room for
  // 15 instead of 7, the new lists, the larger limit; nothing else.
  for (const [field, rule] of Object.entries(w5Pages.photos.fields)) {
    if (WIDENED.includes(field)) assert.deepEqual(pages.photos.fields[field], ['o', 0, 15, rule[3]], field)
    else assert.deepEqual(pages.photos.fields[field], rule, field)
  }
  for (const key of ['services', 'photos']) {
    assert.deepEqual(Object.keys(pages[key].fields).filter((f) => !(f in w5Pages[key].fields)), NEW_FIELDS[key], key)
  }
})

test('W6 adds optional fields to Services and Photos, more room in six lists and a larger Photos limit; stored content stays valid', () => {
  assert.deepEqual(addedFields, NEW_FIELDS)
  assert.deepEqual(widenedLists, WIDENED.map((name) => ({ doc: 'photos', name, before: 7, after: 15 })))
  assert.deepEqual(raisedLimits, { photos: { before: 32768, after: 65536 } })
  for (const key of W5_INPUTS.pageKeys) {
    const before = W5_INPUTS.specs[key]
    const after = W6_INPUTS.specs[key]
    assert.equal(after.maxBytes, key === 'photos' ? 65536 : before.maxBytes, key)
    for (const [field, rule] of Object.entries(before.fields)) {
      if (key === 'photos' && WIDENED.includes(field)) assert.deepEqual(after.fields[field], [rule[0], rule[1], 15, rule[3]], field)
      else assert.deepEqual(after.fields[field], rule, `${key}.${field}`)
    }
    assert.deepEqual(Object.keys(after.fields).filter((f) => !(f in before.fields)), NEW_FIELDS[key] ?? [], key)
    assert.deepEqual(after.optional, [...before.optional, ...(NEW_FIELDS[key] ?? [])], key)
    // The text W2 seeded passes the W6 rules as it is (also as today's
    // rules read it), and so does the website's built-in content.
    assert.notEqual(validateWebsitePageContent(key, W2_INPUTS.seed[key], W6_INPUTS.specs), null, key)
    assert.notEqual(validateWebsitePageContent(key, W2_INPUTS.seed[key]), null, key)
    // The built-in content: cut to the fields W6 knows under the W6 rules,
    // whole under today's rules.
    const known = Object.fromEntries(Object.entries(builtInPageContent[key]).filter(([field]) => Object.hasOwn(after.fields, field)))
    assert.notEqual(validateWebsitePageContent(key, known, W6_INPUTS.specs), null, key)
    assert.notEqual(validateWebsitePageContent(key, builtInPageContent[key]), null, key)
  }
  // The new rules: one description per further service (8 places, '' for
  // none, one line of at most 300 characters); up to 6 pictures per
  // material group and up to 5 further pictures per further service, each
  // like every photo spot.
  const services = W6_INPUTS.specs.services.fields
  const photos = W6_INPUTS.specs.photos.fields
  assert.deepEqual(services.other_descriptions, ['l', 8, 8, 0, 300])
  for (const name of GROUPS) assert.deepEqual(photos[name], ['o', 0, 6, photos.services[3]], name)
  for (const name of OTHERS) assert.deepEqual(photos[name], ['o', 0, 5, photos.services[3]], name)
  assert.equal(photos.services_other[1], 8)
  // Room left in Services for the descriptions: the seeded and the
  // built-in text with every description at its longest stay well inside.
  for (const content of [W2_INPUTS.seed.services, builtInPageContent.services]) {
    const longest = { ...content, other_descriptions: Array.from({ length: 8 }, () => 'd'.repeat(300)) }
    assert.notEqual(validateWebsitePageContent('services', longest, W6_INPUTS.specs), null)
    assert.ok(jsonbTextLength(longest) < 8192 * 0.75, String(jsonbTextLength(longest)))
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
    for (const fn of [functions.w5[VALIDATOR], functions.w5[SAVE], functions.w6[VALIDATOR], functions.w6[SAVE]]) outside = outside.replaceAll(statementOf(fn), '')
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

test('the two replaced functions differ from the generated W5 text only where W6 says so', () => {
  const w5 = buildW5().functions
  assert.deepEqual(functions.w2, w5.w2)
  assert.deepEqual(functions.w3, w5.w3)
  assert.deepEqual(functions.w4, w5.w4)
  assert.deepEqual(functions.w5, w5.w5)
  assert.deepEqual(Object.keys(functions.w6).sort(), [VALIDATOR, SAVE].sort())
  // website_save_draft: the WHEN lines of Services and Photos, nothing else.
  const before = functions.w5[SAVE].bodyLines
  const after = functions.w6[SAVE].bodyLines
  assert.equal(after.length, before.length)
  const changed = after.map((line, i) => [before[i], line]).filter(([a, b]) => a !== b)
  assert.equal(changed.length, 2)
  const names = (line) => [...line.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).slice(1)
  for (const [[a, b], key, count] of [[changed[0], 'services', 12], [changed[1], 'photos', 38]]) {
    assert.match(a, new RegExp(`^\\s+WHEN '${key}' THEN ARRAY\\[`), key)
    assert.deepEqual(names(b).filter((n) => !names(a).includes(n)).sort(), [...NEW_FIELDS[key]].sort(), key)
    assert.deepEqual(names(a).filter((n) => !names(b).includes(n)), [], key)
    assert.deepEqual(names(b), [...names(b)].sort(), key)
    assert.equal(names(b).length, count, key)
  }
  assert.deepEqual(functions.w6[SAVE].head, functions.w5[SAVE].head)
  // The validator: the one line with the embedded rules, nothing else.
  const v0 = functions.w5[VALIDATOR].bodyLines
  const v1 = functions.w6[VALIDATOR].bodyLines
  assert.equal(v1.length, v0.length)
  const lines = v1.map((line, i) => [v0[i], line]).filter(([x, y]) => x !== y)
  assert.equal(lines.length, 1)
  assert.ok(lines[0].every((line) => line.startsWith('  c_pages CONSTANT jsonb := ')))
  assert.deepEqual(functions.w6[VALIDATOR].head, functions.w5[VALIDATOR].head)
  // The size limit is read from those rules, and nowhere else.
  assert.equal(v1.filter((line) => line.includes("octet_length(p_content::text) > COALESCE((c_pages -> p_doc_key ->> 'max_bytes')::integer, 8192)")).length, 1)
  assert.equal(v1.filter((line) => /octet_length/.test(line)).length, 1)
})

test('the migration applies the W6 text and the rollback puts the W5 text back unchanged', () => {
  const w5Sql = read(W5_FILE)
  for (const name of [VALIDATOR, SAVE]) {
    assert.ok(files[W6_FILE].includes(statementOf(functions.w6[name])), name)
    assert.ok(files[W6_ROLLBACK_FILE].includes(statementOf(functions.w5[name])), name)
    assert.equal(files[W6_FILE].includes(statementOf(functions.w5[name])), false, name)
    assert.equal(files[W6_ROLLBACK_FILE].includes(statementOf(functions.w6[name])), false, name)
    // ... and that W5 text is the text of the applied W5 file.
    assert.ok(w5Sql.includes(statementOf(functions.w5[name])), name)
  }
  // The constraint: the rollback's statement is W5's own, character for character.
  const constraint = (text) => text.match(/ALTER TABLE braunwork_private\.website_document_versions\n {2}DROP CONSTRAINT website_versions_fields_check,[\s\S]*?\);\n/)[0]
  assert.equal(constraint(files[W6_ROLLBACK_FILE]), constraint(w5Sql))
  assert.notEqual(constraint(files[W6_FILE]), constraint(w5Sql))
  for (const name of ALL_NEW) {
    assert.equal(constraint(files[W6_FILE]).split(`'${name}'`).length - 1, 3, name)
    assert.equal(constraint(w5Sql).includes(`'${name}'`), false, name)
  }
  // The only difference between the two constraints is the new names.
  const without = ALL_NEW.reduce((text, name) => text.replaceAll(`'${name}', `, '').replaceAll(`, '${name}'`, ''), constraint(files[W6_FILE]))
  assert.equal(without, constraint(w5Sql))
  // It runs on the W5 state only, and only once.
  assert.match(files[W6_FILE], /LIKE '%''about_team_more''%'\) THEN\n {4}RAISE EXCEPTION 'W6 preflight failed: W5 is not applied\.';/)
  assert.match(files[W6_FILE], /LIKE '%''other_descriptions''%'\) THEN\n {4}RAISE EXCEPTION 'W6 preflight failed: W6 is already applied\.';/)
  assert.match(files[W6_FILE], /function text is not the generated W5 text: /)
  // Every name W3, W4 and W5 added is checked in the constraint before
  // and after; the new names are absent before and present after.
  const linesOf = (text, line) => text.split('\n').filter((l) => l.replace(/;$/, '') === line).length
  const earlier = W5_INPUTS.pageKeys.flatMap((key) => W5_INPUTS.specs[key].optional)
  assert.equal(earlier.length, 20)
  for (const name of earlier) {
    for (const text of [files[W6_FILE], files[W6_ROLLBACK_FILE]]) {
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`), 2, name)
    }
  }
  for (const name of ALL_NEW) {
    for (const text of [files[W6_FILE], files[W6_ROLLBACK_FILE]]) {
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) NOT LIKE '%''${name}''%'`), 1, name)
      assert.equal(linesOf(text, `    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''${name}''%'`), 1, name)
    }
  }
  // The rollback refuses while a stored version uses a new field, holds
  // more than 7 further pictures of a service tile, or is larger than the
  // earlier Photos limit.
  const rollback = files[W6_ROLLBACK_FILE]
  assert.match(rollback, /IF v_n > 0 OR v_room > 0 OR v_big > 0 THEN\n {4}RAISE EXCEPTION 'W6 rollback refused: % stored version\(s\) use a new field, % hold more entries in a list than W5 allows, % are larger than the earlier size limit\. Nothing was changed\.', v_n, v_room, v_big;/)
  const uses = rollback.match(/SELECT count\(\*\) INTO v_n FROM braunwork_private\.website_document_versions AS v\n[\s\S]*?;\n/)[0]
  for (const name of ALL_NEW) assert.equal(uses.split(`'${name}'`).length - 1, 4, name)
  assert.match(uses, /v\.doc_key = 'services' AND \(v\.content \?\| ARRAY\['other_descriptions'\]::text\[\]/)
  assert.match(uses, /v\.doc_key = 'photos' AND \(v\.content \?\| ARRAY\['materials_group_1', /)
  const room = rollback.match(/SELECT count\(\*\) INTO v_room FROM braunwork_private\.website_document_versions AS v\n[\s\S]*?;\n/)[0]
  assert.ok(room.includes(`v.doc_key = 'photos' AND EXISTS (`))
  assert.ok(room.includes(`unnest(ARRAY['services_more_1', 'services_more_2', 'services_more_3', 'services_more_4', 'services_more_5', 'services_more_6']::text[])`))
  assert.ok(room.includes(') > 7))'))
  const big = rollback.match(/SELECT count\(\*\) INTO v_big FROM braunwork_private\.website_document_versions AS v\n[\s\S]*?;\n/)[0]
  assert.ok(big.includes(`(v.doc_key = 'photos' AND pg_catalog.octet_length(v.content::text) > 32768)`))
  assert.match(rollback, /RAISE EXCEPTION 'W6 rollback preflight failed: W6 is not applied\.';/)
  // The migration never refuses for the room or the size (nothing stored can use them yet).
  assert.equal(/v_room|v_big/.test(files[W6_FILE]), false)
})

test('the hashes the shared-stage tool expects are those of the generated function texts', () => {
  const md5 = functionTextMd5()
  const w5 = w5FunctionTextMd5()
  assert.deepEqual(Object.keys(md5).sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'])
  // What W5 left behind on the shared database (its P29 found these texts).
  assert.equal(md5['braunwork_private.website_validate_content(text, jsonb)'].w5, 'b2a3c7e50b0ae4ee5cd87e9de08b7af0')
  assert.equal(md5['public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'].w5, 'b04670493a96d4c17d26e6b4d4c67c14')
  for (const [sig, pair] of Object.entries(md5)) {
    assert.match(pair.w5, /^[0-9a-f]{32}$/)
    assert.match(pair.w6, /^[0-9a-f]{32}$/)
    assert.notEqual(pair.w5, pair.w6)
    // What W6 expects to find is what W5 left behind.
    assert.equal(pair.w5, w5[sig].w5, sig)
    // The SQL files pin exactly these texts.
    assert.ok(files[W6_FILE].includes(`'${pair.w5}')`) && files[W6_FILE].includes(`'${pair.w6}')`), sig)
    assert.ok(files[W6_ROLLBACK_FILE].includes(`'${pair.w5}')`) && files[W6_ROLLBACK_FILE].includes(`'${pair.w6}')`), sig)
  }
})

// The self-test inside the migration, held against the rules without a
// database: the JavaScript rules give the verdict the SQL expects for every
// sample, whatever Services and Photos content is published at that moment.
test('the samples of the self-test: accepted and refused as the migration expects, also by the rules in JavaScript', () => {
  const samples = selfTest()
  const longText = String.fromCharCode(233).repeat(160)
  const spot = (alt) => ({ image: ID, alt, focus: 'center' })
  const published = [
    // Freshly seeded.
    { ...W2_INPUTS.seed },
    // In real use, as on the shared database since W5: a Home and a
    // Process video, long descriptions on every fixed photo spot, the
    // further pictures of every service, material and the team, the
    // further services in use.
    { ...W2_INPUTS.seed,
      photos: { ...Object.fromEntries(Object.entries(W2_INPUTS.seed.photos).map(([name, list]) => [name, list.map((s) => ({ ...s, alt: longText }))])),
        home_video: [{ video: ID, alt: longText, caption: 'On site, day two' }],
        process_video: [{ video: ID, alt: longText, caption: 'Kickoff day' }],
        services_more_1: Array.from({ length: 7 }, () => spot('A further picture of the work')),
        services_more_2: Array.from({ length: 7 }, () => spot('A further picture of the work')),
        materials_more_1: Array.from({ length: 2 }, () => spot('A close-up')),
        services_other: Array.from({ length: 8 }, (_, i) => spot(i < 3 ? 'A further service' : '')),
        about_team_more: Array.from({ length: 7 }, () => spot('The team on site')) } },
  ]
  assert.equal(samples.accepted.length, 18)
  assert.equal(samples.refused.length, 26)
  const needsW6 = (doc, content) => ALL_NEW.some((name) => Object.hasOwn(content, name))
    || (doc === 'photos' && (WIDENED.some((name) => (content[name]?.length ?? 0) > 7) || jsonbTextLength(content) > 32768))
  for (const pub of published) {
    for (const s of samples.accepted) {
      const content = s.js(pub[s.doc])
      assert.notEqual(validateWebsitePageContent(s.doc, content, W6_INPUTS.specs), null, s.label)
      assert.notEqual(validateWebsitePageContent(s.doc, content), null, s.label)
      // The W5 rules refuse every one that needs W6.
      assert.equal(validateWebsitePageContent(s.doc, content, W5_INPUTS.specs) === null, needsW6(s.doc, content), s.label)
    }
    for (const s of samples.refused) {
      const content = s.js(pub[s.doc])
      assert.equal(validateWebsitePageContent(s.doc, content, W6_INPUTS.specs), null, s.label)
      // Today's rules refuse it too, unless only the room a later
      // migration made lets it in (none so far: W7 only adds a field).
      assert.equal(validateWebsitePageContent(s.doc, content, withRoomOf(W6_INPUTS.specs)), null, s.label)
    }
  }
  // The samples that need W6 cover every new field and every widened list.
  for (const name of ALL_NEW) assert.ok(samples.accepted.some((s) => Object.hasOwn(s.js(W2_INPUTS.seed[s.doc]), name)), name)
  for (const name of [WIDENED[0], WIDENED.at(-1)]) assert.ok(samples.accepted.some((s) => s.js(W2_INPUTS.seed[s.doc])[name]?.length === 15), name)
  // The size samples do not depend on what is published: the fullest
  // Photos content fits with plain letters; one between the two limits
  // fits now and did not before; only its size makes the one with
  // three-byte letters invalid.
  const fullest = samples.accepted.find((s) => s.label.startsWith('the fullest Photos content')).js()
  const wide = samples.accepted.find((s) => s.label.startsWith('a Photos content between')).js()
  const over = samples.refused.find((s) => s.label.startsWith('the fullest Photos content in three-byte letters')).js()
  for (const content of [fullest, over]) {
    assert.deepEqual(Object.keys(content), Object.keys(W6_INPUTS.specs.photos.fields))
    for (const [name, [, , most]] of Object.entries(W6_INPUTS.specs.photos.fields)) assert.equal(content[name].length, most, name)
  }
  assert.deepEqual(samples.sizes, { fullest: 55619, wide: 37498, over: 128499 })
  assert.equal(jsonbTextLength(fullest), samples.sizes.fullest)
  assert.equal(jsonbTextLength(wide), samples.sizes.wide)
  assert.equal(jsonbTextLength(over), samples.sizes.over)
  assert.ok(samples.sizes.wide > 32768 && samples.sizes.wide <= 65536)
  assert.equal(validateWebsitePageContent('photos', wide, { photos: { ...W6_INPUTS.specs.photos, maxBytes: 32768 } }), null)
  assert.notEqual(validateWebsitePageContent('photos', over, { photos: { ...W6_INPUTS.specs.photos, maxBytes: 262144 } }), null)
  // Every sample is in the migration, under its label, and nowhere in the rollback.
  for (const s of [...samples.accepted, ...samples.refused]) {
    assert.ok(files[W6_FILE].includes(`      ('${s.label.replaceAll("'", "''")}', '${s.doc}',\n        ${s.sql})`), s.label)
    assert.equal(files[W6_ROLLBACK_FILE].includes(s.label), false, s.label)
  }
  assert.ok(files[W6_FILE].includes('IF pg_catalog.octet_length(v_fullest::text) > 65536\n     OR pg_catalog.octet_length(v_wide::text) NOT BETWEEN 32769 AND 65536\n     OR pg_catalog.octet_length(v_over::text) <= 65536 THEN'))
})
