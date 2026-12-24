import assert from 'node:assert/strict'
import test from 'node:test'
import {
  featuredJourneyProject,
  journeyCompareText,
  journeyOfProject,
  journeyOfSamples,
  journeyStageText,
  journeyText,
} from './journey.js'

const photoA = '20000000-0000-4000-8000-00000000000a'
const photoB = '20000000-0000-4000-8000-00000000000b'
const photoC = '20000000-0000-4000-8000-00000000000c'
const photoD = '20000000-0000-4000-8000-00000000000d'
const noNotes = { plan: '', site: '', turnover: '', compare: '' }
const none = { plan: null, site: null, turnover: null, before: null, after: null, shown: false, notes: noNotes }
const three = { plan: photoA, site: photoB, turnover: photoC, shown: true }
const url = (id) => `/photos/${id}`
const project = (journey, overrides = {}, notes = {}) => ({
  slug: 'garden-house',
  title: 'Garden house',
  cover_photo_id: photoA,
  photo_ids: [photoA, photoB, photoC, photoD],
  journey: journey ? { ...none, ...journey, notes: { ...noNotes, ...notes } } : null,
  ...overrides,
})

test('a project without a journey, with one that is switched off or incomplete, shows none', () => {
  assert.equal(journeyOfProject(project(null), url), null)
  assert.equal(journeyOfProject(project({ ...three, shown: false }), url), null)
  assert.equal(journeyOfProject(project({ plan: photoA, site: photoB, shown: true }), url), null)
  assert.equal(journeyOfProject(project({ before: photoA, after: photoB, shown: true }), url), null)
})

test('the three stages come in their order with the project\'s own photos', () => {
  const journey = journeyOfProject(project(three), url)
  assert.deepEqual(journey.stages.map((stage) => stage.key), ['plan', 'site', 'turnover'])
  assert.deepEqual(journey.stages[0], {
    key: 'plan',
    title: journeyStageText.plan.title,
    text: journeyStageText.plan.text,
    photo: { src: `/photos/${photoA}`, alt: 'Garden house — the bare shell' },
  })
  assert.equal(journey.pair, null)
  // A photo address that is still being fetched, or cannot be shown, is passed on as it is.
  assert.equal(journeyOfProject(project(three), () => undefined).stages[0].photo.src, undefined)
  assert.equal(journeyOfProject(project(three), () => null).stages[1].photo.src, null)
})

test('each photo shows its own description, or the standard sentence without one', () => {
  const journey = journeyOfProject(
    project({ ...three, before: photoB, after: photoD }, {}, { site: '  Tiles going in.  ', compare: 'The same corner.' }),
    url,
  )
  assert.equal(journey.stages[0].text, journeyStageText.plan.text)
  assert.equal(journey.stages[1].text, 'Tiles going in.')
  assert.equal(journey.stages[2].text, journeyStageText.turnover.text)
  assert.equal(journey.pair.text, 'The same corner.')
  assert.equal(journeyText('plan'), journeyStageText.plan.text)
  assert.equal(journeyText('turnover', '   '), journeyStageText.turnover.text)
  assert.equal(journeyText('compare', null), journeyCompareText.text)
  assert.equal(journeyText('compare', ' Ours. '), 'Ours.')
})

test('a before/after pair comes along as the fourth choice', () => {
  const journey = journeyOfProject(project({ ...three, before: photoB, after: photoD }, { title: '' }), url)
  assert.equal(journey.stages.length, 3)
  assert.deepEqual(journey.pair, {
    before: { src: `/photos/${photoB}`, alt: 'Project — before' },
    after: { src: `/photos/${photoD}`, alt: 'Project — after' },
    text: journeyCompareText.text,
  })
  assert.ok(journeyCompareText.title.includes('Before'))
})

test('the home page shows the first published project whose journey is switched on', () => {
  const plain = project(null, { slug: 'first' })
  const off = project({ ...three, shown: false }, { slug: 'second' })
  const withJourney = project(three, { slug: 'third' })
  const later = project({ ...three, before: photoA, after: photoD }, { slug: 'fourth' })
  assert.equal(featuredJourneyProject([plain, off, withJourney, later]), withJourney)
  assert.equal(featuredJourneyProject([plain, off]), null)
  for (const nothing of [undefined, null, [], 'projects']) {
    assert.equal(featuredJourneyProject(nothing), null)
  }
})

test('the stand-in: the three stages with the given sample photos, and the comparison with two of them', () => {
  const sample = { src: '/sample.jpg', alt: 'Sample photo: plans', sample: true }
  const other = { src: '/other.jpg', alt: 'Sample photo: kitchen', sample: true }
  const stages = journeyOfSamples({ plan: sample })
  assert.deepEqual(stages.stages.map((stage) => stage.key), ['plan', 'site', 'turnover'])
  assert.equal(stages.stages[0].photo, sample)
  assert.equal(stages.stages[1].photo, null)
  // No comparison without both photos.
  assert.equal(stages.pair, null)
  assert.equal(journeyOfSamples({ before: sample }).pair, null)
  assert.deepEqual(journeyOfSamples().stages.map((stage) => stage.photo), [null, null, null])
  const withPair = journeyOfSamples({ plan: sample, before: sample, after: other })
  assert.equal(withPair.pair.before, sample)
  assert.equal(withPair.pair.after, other)
  // Two sample photos are not one spot: the sentence under it must not say so.
  assert.equal(withPair.pair.text, journeyCompareText.sampleText)
  assert.equal(/Drag the line/.test(withPair.pair.text), true)
})
