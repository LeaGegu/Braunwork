// Database-free checks of the generated W3 SQL. Run: node --test tools/website-sql/
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { validateWebsitePageContent, websitePageKeys, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { builtInPageContent } from '../../src/data/sitePageContent.js'
import { REPO, W2_FILE, W2_INPUTS, build as buildW2 } from './build-w2.mjs'
import { W3_FILE, W3_INPUTS, W3_ROLLBACK_FILE, build, functionTextMd5, laterFields, pagesSpecJson } from './build-w3.mjs'

const { files, functions } = build()
const read = (name) => fs.readFileSync(path.join(REPO, name), 'utf8').replaceAll('\r\n', '\n')
const VALIDATOR = 'braunwork_private.website_validate_content'
const SAVE = 'public.website_save_draft'
const statementOf = (fn) => [...fn.head, ...fn.bodyLines, '$$;'].join('\n')

test('the committed W3 files are exactly what the generator builds', () => {
  assert.equal(read(W3_FILE), files[W3_FILE])
  assert.equal(read(W3_ROLLBACK_FILE), files[W3_ROLLBACK_FILE])
})

// W3 is applied and final. Its rules are the ones frozen in w3-inputs.json
// (the shared rules of 2026-12-15). Today's rules have moved on (W4, see
// build-w4.test.mjs) and may only have added to them: every W3 field keeps
// its rule, every field W3 made optional is still optional, and a size
// limit is the same or larger.
test('the rules W3 embeds are the frozen W3 rules; today\'s rules only add to them', () => {
  assert.deepEqual(W3_INPUTS.pageKeys, [...websitePageKeys])
  for (const key of websitePageKeys) {
    const live = JSON.parse(JSON.stringify({ maxBytes: websitePageSpecs[key].maxBytes, fields: websitePageSpecs[key].fields,
      optional: websitePageSpecs[key].optional ?? [] }))
    const frozen = W3_INPUTS.specs[key]
    assert.ok(live.maxBytes >= frozen.maxBytes, key)
    for (const [field, rule] of Object.entries(frozen.fields)) assert.deepEqual(live.fields[field], rule, `${key}.${field}`)
    assert.deepEqual(live.optional.slice(0, frozen.optional.length), frozen.optional, key)
    // What today's rules have on top is optional too.
    assert.deepEqual(Object.keys(live.fields).filter((field) => !Object.hasOwn(frozen.fields, field)), live.optional.slice(frozen.optional.length), key)
  }
  const pages = JSON.parse(files[W3_FILE].match(/c_pages CONSTANT jsonb := '(\{.*\})'::jsonb;/)[1])
  assert.deepEqual(pages, pagesSpecJson())
  assert.deepEqual(pages.about.optional, ['core_values_label', 'core_values_title', 'core_values'])
  assert.deepEqual(pages.photos.optional, ['home_video'])
  for (const key of websitePageKeys) if (!(key in laterFields)) assert.equal('optional' in pages[key], false, key)
})

test('W3 only adds optional fields: every W2 rule and size limit is unchanged, and W2 content stays valid', () => {
  assert.deepEqual(laterFields, { about: ['core_values_label', 'core_values_title', 'core_values'], photos: ['home_video'] })
  for (const key of W2_INPUTS.pageKeys) {
    assert.equal(W3_INPUTS.specs[key].maxBytes, W2_INPUTS.specs[key].maxBytes, key)
    for (const [field, rule] of Object.entries(W2_INPUTS.specs[key].fields)) assert.deepEqual(W3_INPUTS.specs[key].fields[field], rule, `${key}.${field}`)
    assert.deepEqual(Object.keys(W3_INPUTS.specs[key].fields).filter((f) => !(f in W2_INPUTS.specs[key].fields)), laterFields[key] ?? [], key)
    // The text W2 seeded passes today's rules as it is, and so does the
    // website's built-in content with the later fields.
    assert.notEqual(validateWebsitePageContent(key, W2_INPUTS.seed[key]), null, key)
    assert.notEqual(validateWebsitePageContent(key, builtInPageContent[key]), null, key)
  }
})

test('both files are one transaction that ends in the pinned COMMIT line; no row is written and nothing is granted to an API role', () => {
  for (const [name, text] of Object.entries(files)) {
    const lines = text.split('\n')
    assert.equal(lines.filter((line) => /^BEGIN;$/.test(line)).length, 1, name)
    assert.equal(lines.filter((line) => /^(COMMIT|ROLLBACK)\b/.test(line)).length, 1, name)
    assert.equal(lines.at(-2), 'COMMIT;   -- ROLLBACK; for a dry run', name)
    assert.equal(lines.at(-1), '', name)
    assert.equal(lines.filter((line) => /^SET LOCAL ROLE /.test(line)).length, 1, name)
    assert.equal(lines.filter((line) => line === 'RESET ROLE;').length, 1, name)
    assert.ok(lines.includes('SET LOCAL ROLE braunwork_website_editor;'), name)
    assert.equal(/\b(TRUNCATE|DROP TABLE|DROP SCHEMA|DROP ROLE|DROP FUNCTION|CREATE ROLE|CREATE TABLE|ALTER ROLE|DISABLE TRIGGER|session_replication_role)\b/.test(text), false, name)
    assert.equal(/\bGRANT\b[^;]*\b(anon|authenticated|service_role|PUBLIC)\b/.test(text), false, name)
    // Outside the function texts (which are W2's own, with their INSERTs
    // into the version history): no statement that writes a row.
    let outside = text
    for (const fn of [functions.w2[VALIDATOR], functions.w2[SAVE], functions.w3[VALIDATOR], functions.w3[SAVE]]) outside = outside.replaceAll(statementOf(fn), '')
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
  }
})

test('the two replaced functions differ from the generated W2 text only where W3 says so', () => {
  const w2 = buildW2().functions.w2
  assert.deepEqual(functions.w2, w2)
  assert.deepEqual(Object.keys(functions.w3).sort(), [VALIDATOR, SAVE].sort())
  // website_save_draft: one WHEN line per changed document, nothing else.
  const before = w2[SAVE].bodyLines
  const after = functions.w3[SAVE].bodyLines
  assert.equal(after.length, before.length)
  const changed = after.map((line, i) => [before[i], line]).filter(([a, b]) => a !== b)
  assert.equal(changed.length, 2)
  for (const [a, b] of changed) {
    assert.match(a, /^\s+WHEN '(about|photos)' THEN ARRAY\[/)
    const names = (line) => [...line.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).slice(1)
    const key = a.match(/WHEN '([a-z]+)'/)[1]
    assert.deepEqual(names(b).filter((n) => !names(a).includes(n)).sort(), [...laterFields[key]].sort())
    assert.deepEqual(names(a).filter((n) => !names(b).includes(n)), [])
    assert.deepEqual(names(b), [...names(b)].sort())
  }
  assert.deepEqual(functions.w3[SAVE].head, w2[SAVE].head)
  // The validator: the rules constant and the one call of the helper.
  const v0 = w2[VALIDATOR].bodyLines
  const v1 = functions.w3[VALIDATOR].bodyLines
  const removed = v0.filter((line) => !v1.includes(line))
  const added = v1.filter((line) => !v0.includes(line))
  assert.equal(removed.length, 3, removed.join('\n'))
  assert.ok(removed.some((line) => line.startsWith('  c_pages CONSTANT jsonb := ')) && removed.some((line) => line.includes('website_validate_fields(p_content, c_pages')))
  assert.ok(added.every((line) => /c_pages|optional|website_validate_fields\($|p_content,$|- ARRAY\(SELECT o\.name|jsonb_array_elements_text|COALESCE|WHERE NOT \(p_content \? o\.name\)|^\s+-- /.test(line)), added.join('\n'))
  assert.deepEqual(functions.w3[VALIDATOR].head, w2[VALIDATOR].head)
  // Contact and Footer rules are word for word the same.
  const tail = (lines) => lines.slice(lines.findIndex((line) => line === "  IF p_doc_key = 'contact' THEN"))
  assert.ok(tail(v0).length > 20)
  assert.deepEqual(tail(v1), tail(v0))
})

test('the migration applies the W3 text and the rollback puts the W2 text back unchanged', () => {
  const w2Sql = read(W2_FILE)
  for (const name of [VALIDATOR, SAVE]) {
    assert.ok(files[W3_FILE].includes(statementOf(functions.w3[name])), name)
    assert.ok(files[W3_ROLLBACK_FILE].includes(statementOf(functions.w2[name])), name)
    assert.equal(files[W3_FILE].includes(statementOf(functions.w2[name])), false, name)
    assert.equal(files[W3_ROLLBACK_FILE].includes(statementOf(functions.w3[name])), false, name)
    // ... and that W2 text is the text of the applied W2 file.
    assert.ok(w2Sql.includes(statementOf(functions.w2[name])), name)
  }
  // The constraint: the rollback's statement is W2's own, character for character.
  const constraint = (text) => text.match(/ALTER TABLE braunwork_private\.website_document_versions\n {2}DROP CONSTRAINT website_versions_fields_check,[\s\S]*?\);\n/)[0]
  assert.equal(constraint(files[W3_ROLLBACK_FILE]), constraint(w2Sql))
  assert.notEqual(constraint(files[W3_FILE]), constraint(w2Sql))
  for (const name of Object.values(laterFields).flat()) {
    assert.ok(constraint(files[W3_FILE]).includes(`'${name}'`), name)
    assert.equal(constraint(w2Sql).includes(`'${name}'`), false, name)
  }
  // The rollback refuses while a stored version uses a later field.
  assert.match(files[W3_ROLLBACK_FILE], /RAISE EXCEPTION 'W3 rollback refused: % stored version\(s\) use a new field\. Nothing was changed\.', v_n;/)
  assert.match(files[W3_FILE], /RAISE EXCEPTION 'W3 preflight failed: W3 is already applied\.';/)
})

test('the hashes the shared-stage tool expects are those of the generated function texts', () => {
  const md5 = functionTextMd5()
  assert.deepEqual(Object.keys(md5).sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'])
  for (const pair of Object.values(md5)) {
    assert.match(pair.w2, /^[0-9a-f]{32}$/)
    assert.match(pair.w3, /^[0-9a-f]{32}$/)
    assert.notEqual(pair.w2, pair.w3)
  }
})
