import assert from 'node:assert/strict'
import test from 'node:test'
import {
  sameProjectWebsite,
  startingProjectWebsite,
  validateProjectWebsite,
} from '../../shared/projectWebsiteSpec.js'
import { contentFromWebsiteForm, websiteFormFrom, websiteTabMark } from './projectWebsite.js'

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
  })
})

test('the mark on the Website tab', () => {
  assert.equal(websiteTabMark('not_published'), '')
  assert.equal(websiteTabMark('draft'), 'Draft')
  assert.equal(websiteTabMark('published'), 'Published')
  assert.equal(websiteTabMark('changed'), 'Changes not published')
  assert.equal(websiteTabMark('something else'), '')
})
