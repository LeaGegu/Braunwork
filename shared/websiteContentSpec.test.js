import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isWebsitePhotoId,
  jsonbTextLength,
  textProblem,
  validateWebsitePageContent,
  websitePageFields,
  websitePageKeys,
  websitePageSpecs,
  websitePhotoFocus,
} from './websiteContentSpec.js'
import { builtInPageContent } from '../src/data/sitePageContent.js'

const process = {
  label: '04 — Our process',
  heading: 'A clear path',
  heading_accent: '',
  intro: 'Intro.',
  steps: [
    { title: 'One', description: 'First.' },
    { title: 'Two', description: 'Second.' },
  ],
}

test('the page documents and their sorted field lists', () => {
  assert.deepEqual(websitePageKeys, ['home', 'about', 'services', 'materials', 'process', 'reviews', 'photos'])
  assert.deepEqual(websitePageFields('photos'), ['about', 'contact', 'home_cards', 'home_slides', 'materials', 'process', 'reviews', 'services'])
  assert.deepEqual(websitePageFields('process'), ['heading', 'heading_accent', 'intro', 'label', 'steps'])
  assert.equal(websitePageFields('contact'), null)
  assert.equal(websitePageFields('__proto__'), null)
})

test('valid content is copied; unknown documents are refused', () => {
  const copy = validateWebsitePageContent('process', process)
  assert.deepEqual(copy, process)
  assert.notEqual(copy.steps, process.steps)
  assert.equal(validateWebsitePageContent('contact', process), null)
  assert.equal(validateWebsitePageContent('constructor', process), null)
})

test('text rules: edges, control characters, angle brackets, lengths', () => {
  assert.equal(textProblem('ok', ['s', 1, 5]), null)
  assert.equal(textProblem('', ['s', 0, 5]), null)
  assert.equal(textProblem('', ['s', 1, 5]), 'required')
  assert.equal(textProblem(' x', ['s', 1, 5]), 'edge')
  assert.equal(textProblem('x ', ['s', 1, 5]), 'edge')
  assert.equal(textProblem('a\nb', ['s', 1, 5]), 'characters')
  assert.equal(textProblem('a\nb', ['t', 1, 5]), null)
  assert.equal(textProblem('a\n', ['t', 1, 5]), 'edge')
  assert.equal(textProblem('a\tb', ['t', 1, 5]), 'characters')
  assert.equal(textProblem('a<b', ['s', 1, 5]), 'characters')
  assert.equal(textProblem('abcdef', ['s', 1, 5]), 'long')
  assert.equal(textProblem('😍🙌', ['s', 1, 2]), null)
  assert.equal(textProblem(7, ['s', 1, 5]), 'type')
})

test('wrong shapes are refused', () => {
  const bad = [
    null,
    [],
    { ...process, extra: 'x' },
    { ...process, label: undefined },
    Object.fromEntries(Object.entries(process).filter(([key]) => key !== 'label')),
    { ...process, steps: [] },
    { ...process, steps: [process.steps[0]] },
    { ...process, steps: Array(7).fill(process.steps[0]) },
    { ...process, steps: [{ title: 'One' }, process.steps[1]] },
    { ...process, steps: [{ ...process.steps[0], more: 1 }, process.steps[1]] },
    { ...process, steps: ['One', 'Two'] },
    { ...process, heading: 'x'.repeat(81) },
    { ...process, intro: 'two\nlines' },
  ]
  for (const content of bad) {
    assert.equal(validateWebsitePageContent('process', content), null, JSON.stringify(content))
  }
})

test('lists, booleans and multi-line text inside items', () => {
  const reviews = {
    label: 'l', heading: 'h', heading_accent: '', intro: 'i', mentions_label: 'm',
    reviews: [{ author: 'A', quote: 'one\n\ntwo', hidden: false }],
    mentions: [],
  }
  assert.deepEqual(validateWebsitePageContent('reviews', reviews), reviews)
  assert.equal(validateWebsitePageContent('reviews', { ...reviews, reviews: [{ author: 'A', quote: 'q', hidden: 'no' }] }), null)
  assert.equal(validateWebsitePageContent('reviews', { ...reviews, mentions: Array(13).fill({ author: 'A', quote: 'q', hidden: true }) }), null)
})

test('the size limit uses the database\'s own text form', () => {
  assert.equal(jsonbTextLength({ a: [1, 'x'], b: true }), '{"a": [1, "x"], "b": true}'.length)
  assert.equal(jsonbTextLength({ a: 'ñ', b: [] }), new TextEncoder().encode('{"a": "ñ", "b": []}').length)
  const big = {
    label: 'l', heading: 'h', heading_accent: '', intro: 'i', mentions_label: 'm', mentions: [],
    reviews: Array(30).fill({ author: 'A', quote: '😍'.repeat(1500), hidden: false }),
  }
  assert.ok(jsonbTextLength(big) > websitePageSpecs.reviews.maxBytes)
  assert.equal(validateWebsitePageContent('reviews', big), null)
})

test('text with half of a character pair is refused; whole pairs are fine', () => {
  assert.equal(textProblem('a\uD83Db', ['s', 1, 20]), 'characters')
  assert.equal(textProblem('a\uDE0Db', ['s', 1, 20]), 'characters')
  assert.equal(textProblem('\uDE0D', ['t', 1, 20]), 'characters')
  assert.equal(textProblem('a\uD83D\uDE0Db \uD83D\uDE0D', ['s', 1, 20]), null)
})

test('photo spots: an empty image or the ID of an uploaded photo, a description, one of the focus words', () => {
  const photos = structuredClone(builtInPageContent.photos)
  assert.deepEqual(validateWebsitePageContent('photos', photos), photos)
  assert.equal(Object.values(photos).flat().length, 26)
  const id = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  assert.equal(isWebsitePhotoId(id), true)
  const set = (change) => { const copy = structuredClone(photos); change(copy); return validateWebsitePageContent('photos', copy) }
  assert.notEqual(set((p) => { p.home_slides[0] = { image: id, alt: 'Kitchen with a stone island', focus: 'top' } }), null)
  for (const focus of websitePhotoFocus) assert.notEqual(set((p) => { p.contact[0].focus = focus }), null, focus)
  // Not an ID the backend issues.
  for (const image of [id.toUpperCase(), ` ${id}`, id.slice(1), `${id}0`, 'photo.jpg', '../x', 'https://example.com/a.jpg', null, 5]) {
    assert.equal(set((p) => { p.about[1].image = image }), null, String(image))
    assert.equal(isWebsitePhotoId(image), false, String(image))
  }
  // Not one of the focus words.
  for (const focus of ['', 'Center', 'middle', 'top left', null, 1, ['top']]) {
    assert.equal(set((p) => { p.about[1].focus = focus }), null, String(focus))
  }
  // The usual text rules for the description.
  assert.equal(set((p) => { p.reviews[0].alt = 'x'.repeat(161) }), null)
  assert.equal(set((p) => { p.reviews[0].alt = ' edge' }), null)
  assert.equal(set((p) => { p.reviews[0].alt = 'a <b> c' }), null)
  // The spots are fixed by the layout.
  assert.equal(set((p) => { p.home_slides.pop() }), null)
  assert.equal(set((p) => { p.process.push({ image: '', alt: '', focus: 'center' }) }), null)
  assert.equal(set((p) => { delete p.materials[0].focus }), null)
  assert.equal(set((p) => { p.materials[0].extra = '' }), null)
})
