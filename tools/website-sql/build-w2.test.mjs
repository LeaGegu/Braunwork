// Database-free checks of the generated W2 SQL. Run: node --test tools/website-sql/
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { validateWebsitePageContent, websiteOptionalFields, websitePageKeys, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { builtInPageContent } from '../../src/data/sitePageContent.js'
import { ALL_KEYS, REPO, W1_FILE, W2_FILE, W2_INPUTS, W2_ROLLBACK_FILE, build, pagesSpecJson } from './build-w2.mjs'

const { files, functions } = build()
const read = (name) => fs.readFileSync(path.join(REPO, name), 'utf8').replaceAll('\r\n', '\n')
const w1Text = read(W1_FILE)

test('the committed W2 files are exactly what the generator builds', () => {
  assert.equal(read(W2_FILE), files[W2_FILE])
  assert.equal(read(W2_ROLLBACK_FILE), files[W2_ROLLBACK_FILE])
})

test('both files are one transaction that ends in the pinned COMMIT line', () => {
  for (const text of Object.values(files)) {
    const lines = text.split('\n')
    assert.equal(lines.filter((line) => /^BEGIN;$/.test(line)).length, 1)
    assert.equal(lines.filter((line) => /^(COMMIT|ROLLBACK)\b/.test(line)).length, 1)
    assert.equal(lines.at(-2), 'COMMIT;   -- ROLLBACK; for a dry run')
    assert.equal(lines.at(-1), '')
    // Every temporary role change is undone, and nothing drops or empties a table.
    assert.equal(lines.filter((line) => /^SET LOCAL ROLE /.test(line)).length, lines.filter((line) => line === 'RESET ROLE;').length)
    assert.equal(/\b(TRUNCATE|DROP TABLE|DROP SCHEMA|DROP ROLE)\b/.test(text), false)
    assert.equal(/\bGRANT\b[^;]*\b(anon|authenticated|service_role|PUBLIC)\b/.test(text), false)
  }
})

test('the migration deletes nothing; only the rollback deletes, and only page rows', () => {
  assert.equal(/\bDELETE FROM\b/.test(files[W2_FILE]), false)
  const deletes = files[W2_ROLLBACK_FILE].split('\n').filter((line) => line.startsWith('DELETE FROM'))
  assert.equal(deletes.length, 5)
  for (const line of deletes) {
    assert.match(line, /WHERE doc_key IN \('home', 'about', 'services', 'materials', 'process', 'reviews', 'photos'\);$/)
  }
})

test('replaced functions differ from the W1 text only by the document list', () => {
  const oldList = "p_doc_key NOT IN ('contact', 'footer')"
  const newList = `p_doc_key NOT IN (${ALL_KEYS.map((key) => `'${key}'`).join(', ')})`
  for (const name of ['public.website_restore_version', 'public.website_discard_draft', 'public.website_open_preview',
    'public.website_publish', 'public.website_admin_get_document', 'public.website_list_versions']) {
    const before = functions.w1[name].bodyLines.join('\n')
    const after = functions.w2[name].bodyLines.join('\n')
    assert.equal(after, before.replace(oldList, newList), name)
    assert.notEqual(after, before, name)
    assert.deepEqual(functions.w2[name].head.slice(1), functions.w1[name].head.slice(1), name)
    assert.equal(functions.w2[name].head[0], functions.w1[name].head[0].replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'), name)
  }
  // website_save_draft: the document list and the field-name list, nothing else.
  const before = functions.w1['public.website_save_draft'].bodyLines
  const after = functions.w2['public.website_save_draft'].bodyLines
  const changed = after.filter((line) => !before.includes(line))
  // One line for the document list, one WHEN line per document, the ELSE line.
  assert.equal(changed.length, ALL_KEYS.length + 2, changed.join('\n'))
  assert.ok(changed.every((line) => line.includes('p_doc_key') || /^\s+(WHEN '[a-z]+' THEN ARRAY\[|ELSE ARRAY\[\]::text\[\] END;)/.test(line)), changed.join('\n'))
})

test('the rollback puts the W1 function text back unchanged', () => {
  for (const [name, fn] of Object.entries(functions.w1)) {
    const original = [...fn.head, ...fn.bodyLines, '$$;'].join('\n')
    assert.ok(w1Text.includes(original), name)
    const restored = original.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
    assert.ok(files[W2_ROLLBACK_FILE].includes(restored), name)
  }
})

// W2 is applied and final. Its rules and seed are the ones frozen in
// w2-inputs.json (the shared rules and the built-in text of that day).
test('the embedded rules and seed are the frozen W2 rules and page text', () => {
  const sql = files[W2_FILE]
  const pages = JSON.parse(sql.match(/c_pages CONSTANT jsonb := '(\{.*\})'::jsonb;/)[1])
  assert.deepEqual(pages, pagesSpecJson())
  assert.deepEqual(Object.keys(pages), W2_INPUTS.pageKeys)
  for (const key of W2_INPUTS.pageKeys) {
    assert.equal(pages[key].max_bytes, W2_INPUTS.specs[key].maxBytes)
    assert.deepEqual(pages[key].fields, W2_INPUTS.specs[key].fields)
    const literal = sql.match(new RegExp(`  c_${key} jsonb := '(.*)'::jsonb;`))[1].replaceAll("''", "'")
    const content = JSON.parse(literal)
    assert.deepEqual(content, W2_INPUTS.seed[key], key)
  }
})

// What keeps the content already in the database valid: the rules of today
// are the W2 rules plus fields that may be missing, and today's built-in
// text is the W2 text plus exactly those fields.
test('today\'s rules are the W2 rules plus optional fields; the W2 seed is still valid content', () => {
  assert.deepEqual(websitePageKeys, W2_INPUTS.pageKeys)
  for (const key of websitePageKeys) {
    const optional = websiteOptionalFields(key)
    const live = websitePageSpecs[key]
    // A size limit is the W2 one, or larger (Photos since W4): content
    // that fitted then still fits.
    assert.ok(live.maxBytes >= W2_INPUTS.specs[key].maxBytes, key)
    const first = Object.fromEntries(Object.entries(live.fields).filter(([name]) => !optional.includes(name)))
    assert.deepEqual(JSON.parse(JSON.stringify(first)), W2_INPUTS.specs[key].fields, key)
    assert.equal(optional.every((name) => Object.hasOwn(live.fields, name)), true, key)
    // The stored seed passes today's rules unchanged.
    assert.deepEqual(validateWebsitePageContent(key, W2_INPUTS.seed[key]), W2_INPUTS.seed[key], key)
    // Today's built-in content: the seed and the optional fields.
    const builtIn = JSON.parse(JSON.stringify(builtInPageContent[key]))
    assert.deepEqual(Object.keys(builtIn).filter((name) => !optional.includes(name)).toSorted(), Object.keys(W2_INPUTS.seed[key]).toSorted(), key)
    for (const name of Object.keys(W2_INPUTS.seed[key])) assert.deepEqual(builtIn[name], W2_INPUTS.seed[key][name], `${key}.${name}`)
    assert.deepEqual(validateWebsitePageContent(key, builtIn), builtIn, key)
  }
})

test('the checks in the SQL pin the generated function text', () => {
  // The md5 the post-check expects for website_get_published is the md5 of
  // the text between its dollar quotes.
  const fn = functions.w2['public.website_get_published']
  const md5 = crypto.createHash('md5').update(`\n${fn.bodyLines.join('\n')}\n`, 'utf8').digest('hex')
  assert.ok(files[W2_FILE].includes(`('public.website_get_published()', 'braunwork_website_editor', true, 's', '${md5}')`))
  assert.ok(files[W2_ROLLBACK_FILE].includes(`'${md5}'`))
})
