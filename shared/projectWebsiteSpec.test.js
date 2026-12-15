import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { projectTypeKeys } from './projectSpec.js'
import {
  isProjectSlug,
  projectSlug,
  projectWebsiteFields,
  projectWebsiteLimits,
  projectWebsitePublishProblems,
  projectWebsiteState,
  projectWebsiteStateLabels,
  publicProject,
  sameProjectWebsite,
  startingProjectWebsite,
  validateProjectWebsite,
} from './projectWebsiteSpec.js'

const photoA = '20000000-0000-4000-8000-00000000000a'
const photoB = '20000000-0000-4000-8000-00000000000b'

function content(overrides = {}) {
  return {
    title: 'Hillside kitchen',
    description: 'A warm kitchen.\n\nBuilt in walnut.',
    category: projectTypeKeys[0],
    location: 'Quezon City',
    year: 2026,
    cover_photo_id: photoA,
    photo_ids: [photoA, photoB],
    ...overrides,
  }
}

test('a new public side takes over the name, the type and the completion year only', () => {
  const start = startingProjectWebsite({
    name: 'Santos residence',
    project_type: projectTypeKeys[1],
    actual_completion_date: '2025-08-30',
    description: 'internal description',
    location: '12 Private Street',
    internal_notes: 'client phone 0917',
  })
  assert.deepEqual(start, {
    title: 'Santos residence',
    description: '',
    category: projectTypeKeys[1],
    location: '',
    year: 2025,
    cover_photo_id: null,
    photo_ids: [],
  })
  assert.equal(JSON.stringify(start).includes('internal'), false)
  assert.equal(JSON.stringify(start).includes('Private Street'), false)
  assert.deepEqual(startingProjectWebsite(null), {
    title: '', description: '', category: '', location: '', year: null, cover_photo_id: null, photo_ids: [],
  })
  assert.deepEqual(Object.keys(start), projectWebsiteFields)
  assert.deepEqual(validateProjectWebsite(start).errors, {})
})

test('validation: cleans the text and accepts an incomplete draft', () => {
  const { value, errors } = validateProjectWebsite(content({
    title: '  Hillside kitchen  ',
    description: 'One\r\n\r\nTwo  ',
    location: ' Quezon City ',
  }))
  assert.deepEqual(errors, {})
  assert.equal(value.title, 'Hillside kitchen')
  assert.equal(value.description, 'One\n\nTwo')
  assert.equal(value.location, 'Quezon City')
  assert.deepEqual(validateProjectWebsite(content({
    title: '', description: '', category: '', location: '', year: null, cover_photo_id: null, photo_ids: [],
  })).errors, {})
})

test('validation: exactly the seven fields, nothing else', () => {
  for (const bad of [null, [], 'text', 3, {}, { ...content(), internal_notes: 'x' }, { ...content(), slug: 'x' }]) {
    assert.ok(validateProjectWebsite(bad).errors.form, JSON.stringify(bad))
  }
  const withoutYear = content()
  delete withoutYear.year
  assert.ok(validateProjectWebsite(withoutYear).errors.form)
})

test('validation: each field has its rule', () => {
  const errorsOf = (overrides) => Object.keys(validateProjectWebsite(content(overrides)).errors)
  assert.deepEqual(errorsOf({ title: 'x'.repeat(projectWebsiteLimits.title + 1) }), ['title'])
  assert.deepEqual(errorsOf({ title: 'two\nlines' }), ['title'])
  assert.deepEqual(errorsOf({ title: 7 }), ['title'])
  assert.deepEqual(errorsOf({ description: 'x'.repeat(projectWebsiteLimits.description + 1) }), ['description'])
  assert.deepEqual(errorsOf({ description: 'bell\u0007' }), ['description'])
  assert.deepEqual(errorsOf({ category: 'not_a_type' }), ['category'])
  assert.deepEqual(errorsOf({ location: 'x'.repeat(projectWebsiteLimits.location + 1) }), ['location'])
  assert.deepEqual(errorsOf({ location: 'a\tb' }), ['location'])
  for (const year of [1899, 2101, 2026.5, '2026', Number.NaN]) {
    assert.deepEqual(errorsOf({ year }), ['year'], String(year))
  }
  assert.deepEqual(errorsOf({ photo_ids: [photoA, photoA] }), ['photo_ids'])
  assert.deepEqual(errorsOf({ photo_ids: ['../etc/passwd'], cover_photo_id: null }), ['photo_ids'])
  assert.deepEqual(errorsOf({ photo_ids: [photoA.toUpperCase()], cover_photo_id: null }), ['photo_ids'])
  assert.deepEqual(errorsOf({ photo_ids: 'all', cover_photo_id: null }), ['photo_ids'])
  assert.deepEqual(errorsOf({ cover_photo_id: 'cover' }), ['cover_photo_id'])
  assert.deepEqual(errorsOf({ photo_ids: [photoB] }), ['cover_photo_id'])
  const many = Array.from({ length: projectWebsiteLimits.photos + 1 }, (_, index) =>
    `20000000-0000-4000-8000-${String(index).padStart(12, '0')}`)
  assert.deepEqual(errorsOf({ photo_ids: many, cover_photo_id: many[0] }), ['photo_ids'])
  assert.deepEqual(errorsOf({ photo_ids: many.slice(1), cover_photo_id: many[1] }), [])
})

test('publishing needs a title, at least one photo of the project and a cover', () => {
  const own = [photoA, photoB]
  assert.deepEqual(projectWebsitePublishProblems(content(), own), {})
  assert.deepEqual(Object.keys(projectWebsitePublishProblems(content({ title: '  ' }), own)), ['title'])
  assert.deepEqual(
    Object.keys(projectWebsitePublishProblems(content({ photo_ids: [], cover_photo_id: null }), own)),
    ['photo_ids'],
  )
  assert.deepEqual(Object.keys(projectWebsitePublishProblems(content({ cover_photo_id: null }), own)), ['cover_photo_id'])
  // A chosen photo that was removed from the project since.
  assert.deepEqual(Object.keys(projectWebsitePublishProblems(content(), [photoA])), ['photo_ids'])
  assert.deepEqual(Object.keys(projectWebsitePublishProblems(null, own)), ['title', 'photo_ids'])
})

test('the public address part comes from the title', () => {
  assert.equal(projectSlug('Hillside Kitchen & Closet'), 'hillside-kitchen-closet')
  assert.equal(projectSlug('  Résidence Peña — 2026 '), 'residence-pena-2026')
  assert.equal(projectSlug('!!!'), 'project')
  assert.equal(projectSlug(''), 'project')
  const long = projectSlug('word '.repeat(40))
  assert.ok(long.length <= 60 && isProjectSlug(long), long)
  for (const title of ['A', '../../admin', '<script>', 'a--b', '日本語', 'x'.repeat(200)]) {
    assert.ok(isProjectSlug(projectSlug(title)), title)
    assert.ok(isProjectSlug(`${projectSlug(title)}-8`), title)
  }
  for (const bad of ['', '-a', 'a-', 'a--b', 'A', 'a b', 'a/b', '..', 'x'.repeat(projectWebsiteLimits.slug + 1), null, 5]) {
    assert.equal(isProjectSlug(bad), false, String(bad))
  }
})

test('what a visitor gets holds the public fields only', () => {
  const shown = publicProject('hillside-kitchen', content(), '2026-12-15T01:00:00+00:00')
  assert.deepEqual(Object.keys(shown), [
    'slug', 'title', 'description', 'category', 'category_label', 'location', 'year',
    'cover_photo_id', 'photo_ids', 'published_at',
  ])
  assert.equal(shown.slug, 'hillside-kitchen')
  assert.ok(shown.category_label.length > 0)
  assert.equal(publicProject('hillside-kitchen', content({ category: '' })).category_label, '')
  // A stored copy that is not what it should be is not shown at all.
  assert.equal(publicProject('Bad Slug', content()), null)
  assert.equal(publicProject('ok', { ...content(), internal_notes: 'secret' }), null)
  assert.equal(publicProject('ok', content({ title: '' })), null)
  assert.equal(publicProject('ok', content({ photo_ids: [], cover_photo_id: null })), null)
  assert.equal(publicProject('ok', content({ cover_photo_id: null })), null)
  assert.equal(publicProject('ok', null), null)
})

test('the status staff see', () => {
  assert.equal(projectWebsiteState(null, null), 'not_published')
  assert.equal(projectWebsiteState(content(), null), 'draft')
  assert.equal(projectWebsiteState(content(), content()), 'published')
  assert.equal(projectWebsiteState(content({ title: 'Newer' }), content()), 'changed')
  assert.equal(projectWebsiteState(content({ photo_ids: [photoB, photoA] }), content()), 'changed')
  assert.equal(projectWebsiteState(null, content()), 'changed')
  assert.equal(sameProjectWebsite(null, null), false)
  assert.deepEqual(Object.keys(projectWebsiteStateLabels), ['not_published', 'draft', 'published', 'changed'])
})

test('the database script checks the same shape and the same limits', () => {
  const sql = readFileSync(new URL('../backend/sql/p2_project_website.sql', import.meta.url), 'utf8')
  const has = (text) => assert.ok(sql.includes(text), `the script should contain: ${text}`)
  has(`ARRAY[${projectWebsiteFields.map((field) => `'${field}'`).join(', ')}]`)
  has(`jsonb_object_keys(c)) = ${projectWebsiteFields.length}`)
  has(`char_length(c ->> 'title') <= ${projectWebsiteLimits.title}`)
  has(`char_length(c ->> 'description') <= ${projectWebsiteLimits.description}`)
  has(`char_length(c ->> 'location') <= ${projectWebsiteLimits.location}`)
  has(`BETWEEN ${projectWebsiteLimits.yearMin} AND ${projectWebsiteLimits.yearMax}`)
  has(`jsonb_array_length(c -> 'photo_ids') <= ${projectWebsiteLimits.photos}`)
  has(`char_length(slug) BETWEEN 1 AND ${projectWebsiteLimits.slug}`)
  has("slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'")
  // Every category the form offers passes the script's category pattern.
  for (const key of projectTypeKeys) {
    assert.match(key, /^[a-z][a-z_]{1,39}$/)
  }
})
