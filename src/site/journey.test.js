import assert from 'node:assert/strict'
import test from 'node:test'
import {
  featuredJourneyProject,
  journeyCompareText,
  journeyOfProject,
  journeyOfSamples,
  journeyStageText,
} from './journey.js'

const photoA = '20000000-0000-4000-8000-00000000000a'
const photoB = '20000000-0000-4000-8000-00000000000b'
const photoC = '20000000-0000-4000-8000-00000000000c'
const none = { plan: null, site: null, turnover: null, before: null, after: null }
const url = (id) => `/photos/${id}`
const project = (journey, overrides = {}) => ({
  slug: 'garden-house',
  title: 'Garden house',
  cover_photo_id: photoA,
  photo_ids: [photoA, photoB, photoC],
  journey: journey ? { ...none, ...journey } : null,
  ...overrides,
})

test('a project without a journey, or with too little for one, shows none', () => {
  assert.equal(journeyOfProject(project(null), url), null)
  assert.equal(journeyOfProject(project({ plan: photoA }), url), null)
  assert.equal(journeyOfProject(project({ after: photoA }), url), null)
})

test('the stages come in their order with the fixed words and the project\'s own photos', () => {
  const journey = journeyOfProject(project({ turnover: photoB, plan: photoC }), url)
  assert.deepEqual(journey.stages.map((stage) => stage.key), ['plan', 'turnover'])
  assert.deepEqual(journey.stages[0], {
    key: 'plan',
    title: journeyStageText.plan.title,
    text: journeyStageText.plan.text,
    photo: { src: `/photos/${photoC}`, alt: 'Garden house — the plan' },
  })
  assert.equal(journey.pair, null)
  // A photo address that is still being fetched, or cannot be shown, is passed on as it is.
  assert.equal(journeyOfProject(project({ plan: photoA, site: photoB }), () => undefined).stages[0].photo.src, undefined)
  assert.equal(journeyOfProject(project({ plan: photoA, site: photoB }), () => null).stages[1].photo.src, null)
})

test('a before/after pair comes along, also without stages', () => {
  const journey = journeyOfProject(project({ before: photoB, after: photoC }, { title: '' }), url)
  assert.deepEqual(journey.stages, [])
  assert.deepEqual(journey.pair, {
    before: { src: `/photos/${photoB}`, alt: 'Project — before' },
    after: { src: `/photos/${photoC}`, alt: 'Project — after' },
  })
  assert.ok(journeyCompareText.title.includes('Before'))
})

test('the home page shows the first published project that has a journey', () => {
  const plain = project(null, { slug: 'first' })
  const little = project({ plan: photoA }, { slug: 'second' })
  const withJourney = project({ plan: photoA, turnover: photoB }, { slug: 'third' })
  const later = project({ before: photoA, after: photoB }, { slug: 'fourth' })
  assert.equal(featuredJourneyProject([plain, little, withJourney, later]), withJourney)
  assert.equal(featuredJourneyProject([plain, little]), null)
  for (const nothing of [undefined, null, [], 'projects']) {
    assert.equal(featuredJourneyProject(nothing), null)
  }
})

test('the stand-in: the three stages with the given sample photos, no pair', () => {
  const sample = { src: '/sample.jpg', alt: 'Sample photo: plans', sample: true }
  const journey = journeyOfSamples({ plan: sample })
  assert.deepEqual(journey.stages.map((stage) => stage.key), ['plan', 'site', 'turnover'])
  assert.equal(journey.stages[0].photo, sample)
  assert.equal(journey.stages[1].photo, null)
  assert.equal(journey.pair, null)
  assert.deepEqual(journeyOfSamples().stages.map((stage) => stage.photo), [null, null, null])
})
