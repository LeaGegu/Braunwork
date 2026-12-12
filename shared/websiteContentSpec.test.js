import assert from 'node:assert/strict'
import test from 'node:test'
import {
  jsonbTextLength,
  textProblem,
  validateWebsitePageContent,
  websitePageFields,
  websitePageKeys,
  websitePageSpecs,
} from './websiteContentSpec.js'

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

test('the six page documents and their sorted field lists', () => {
  assert.deepEqual(websitePageKeys, ['home', 'about', 'services', 'materials', 'process', 'reviews'])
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
