import assert from 'node:assert/strict'
import test from 'node:test'
import {
  sameProjectWebsite,
  startingProjectWebsite,
  validateProjectWebsite,
} from '../../shared/projectWebsiteSpec.js'
import { contentFromWebsiteForm, journeyPlaces, websiteFormFrom, websiteTabMark } from './projectWebsite.js'

const photoA = '20000000-0000-4000-8000-00000000000a'
const photoB = '20000000-0000-4000-8000-00000000000b'
const stored = {
  title: 'Hillside kitchen',
  description: 'One.\n\nTwo.',
  category: 'renovation',
  location: 'Quezon City',
  year: 2026,
  cover_photo_id: photoB,
  photo_ids: [photoA, photoB],
}

test('a stored public side survives the trip through the form unchanged', () => {
  const form = websiteFormFrom(stored, [photoA, photoB])
  assert.equal(form.year, '2026')
  assert.ok(sameProjectWebsite(contentFromWebsiteForm(form), stored))
  const start = startingProjectWebsite({ name: 'New project', project_type: 'renovation' })
  assert.ok(sameProjectWebsite(contentFromWebsiteForm(websiteFormFrom(start, [])), start))
})

test('photos that left the project are dropped, and the cover follows', () => {
  const form = websiteFormFrom(stored, [photoA])
  assert.deepEqual(form.photo_ids, [photoA])
  assert.equal(form.cover_photo_id, photoA)
  const none = websiteFormFrom(stored, [])
  assert.deepEqual(none.photo_ids, [])
  assert.equal(none.cover_photo_id, null)
  assert.equal(sameProjectWebsite(contentFromWebsiteForm(form), stored), false)
})

test('what is typed is cleaned; a year that is not a number is refused by the rules', () => {
  const form = { ...websiteFormFrom(stored, [photoA, photoB]), title: '  Title ', description: 'a\r\nb  ', location: ' Makati ', year: ' 2024 ' }
  const content = contentFromWebsiteForm(form)
  assert.equal(content.title, 'Title')
  assert.equal(content.description, 'a\nb')
  assert.equal(content.location, 'Makati')
  assert.equal(content.year, 2024)
  assert.equal(contentFromWebsiteForm({ ...form, year: '' }).year, null)
  for (const year of ['20x4', '2024.5', '-2024', 'next year']) {
    const typed = contentFromWebsiteForm({ ...form, year })
    assert.ok(Number.isNaN(typed.year), year)
    assert.deepEqual(Object.keys(validateProjectWebsite(typed).errors), ['year'], year)
  }
  assert.deepEqual(Object.keys(validateProjectWebsite(contentFromWebsiteForm({ ...form, year: '123' })).errors), ['year'])
})

test('nothing usable stored: an empty form, never a crash', () => {
  assert.deepEqual(websiteFormFrom(null, [photoA]), {
    title: '', description: '', category: '', location: '', year: '', cover_photo_id: null, photo_ids: [],
    journey: { plan: null, site: null, turnover: null, before: null, after: null },
  })
})

test('the Build Journey: stored only when a photo is chosen for it, and it follows the photos', () => {
  // Without a journey the stored shape is the seven fields, as it always was.
  const plain = contentFromWebsiteForm(websiteFormFrom(stored, [photoA, photoB]))
  assert.equal('journey' in plain, false)
  assert.equal(Object.keys(plain).length, 7)

  const withJourney = { ...stored, journey: { plan: photoA, site: null, turnover: photoB, before: null, after: null } }
  const form = websiteFormFrom(withJourney, [photoA, photoB])
  assert.deepEqual(form.journey, withJourney.journey)
  const content = contentFromWebsiteForm(form)
  assert.deepEqual(content.journey, withJourney.journey)
  assert.deepEqual(validateProjectWebsite(content).errors, {})
  assert.ok(sameProjectWebsite(content, withJourney))
  assert.equal(sameProjectWebsite(content, stored), false)

  // A photo that left the project leaves the journey too.
  const afterRemoval = websiteFormFrom(withJourney, [photoB])
  assert.deepEqual(afterRemoval.journey, { plan: null, site: null, turnover: photoB, before: null, after: null })
  // Clearing every place stores no journey at all.
  const cleared = contentFromWebsiteForm({ ...form, journey: { plan: null, site: null, turnover: null, before: null, after: null } })
  assert.equal('journey' in cleared, false)
  assert.deepEqual(journeyPlaces.map((place) => place.key), ['plan', 'site', 'turnover', 'before', 'after'])
})

test('the mark on the Website tab', () => {
  assert.equal(websiteTabMark('not_published'), '')
  assert.equal(websiteTabMark('draft'), 'Draft')
  assert.equal(websiteTabMark('published'), 'Published')
  assert.equal(websiteTabMark('changed'), 'Changes not published')
  assert.equal(websiteTabMark('something else'), '')
})
