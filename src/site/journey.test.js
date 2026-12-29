import assert from 'node:assert/strict'
import test from 'node:test'
import {
  featuredJourneyProject,
  journeyCompareText,
  journeyIntro,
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

test('a project without a journey, with one that is switched off or has too little, shows none', () => {
  assert.equal(journeyOfProject(project(null), url), null)
  assert.equal(journeyOfProject(project({ ...three, shown: false }), url), null)
  assert.equal(journeyOfProject(project({ plan: photoA, shown: true }), url), null)
  assert.equal(journeyOfProject(project({ site: photoB, before: photoA, shown: true }), url), null)
})

test('two stages, or a before/after pair alone, are a journey of their own: only the places with a photo', () => {
  const two = journeyOfProject(project({ plan: photoA, turnover: photoC, shown: true }, {}, { turnover: 'Handed over.' }), url)
  assert.deepEqual(two.stages.map((stage) => [stage.key, stage.title, stage.text]), [
    ['plan', journeyStageText.plan.title, journeyStageText.plan.text],
    ['turnover', journeyStageText.turnover.title, 'Handed over.'],
  ])
  assert.equal(two.pair, null)
  assert.deepEqual(journeyIntro(two), {
    main: 'From groundbreaking',
    accent: 'to turnover.',
    text: 'How this project came about. Choose a stage to see it large.',
  })
  const pair = journeyOfProject(project({ before: photoA, after: photoB, shown: true }), url)
  assert.deepEqual(pair.stages, [])
  assert.equal(pair.pair.before.src, `/photos/${photoA}`)
  // With nothing to choose, the pair's own sentence stands above it.
  assert.deepEqual(journeyIntro(pair), { main: 'Before', accent: 'and after.', text: journeyCompareText.text })
  const told = journeyOfProject(project({ before: photoA, after: photoB, shown: true }, {}, { compare: 'The same wall.' }), url)
  assert.equal(journeyIntro(told).text, 'The same wall.')
  // The pair with one stage: that stage and the comparison.
  const both = journeyOfProject(project({ turnover: photoC, before: photoA, after: photoC, shown: true }), url)
  assert.deepEqual(both.stages.map((stage) => stage.key), ['turnover'])
  assert.equal(journeyIntro(both).main, 'From groundbreaking')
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

test('the home page shows the first published project whose journey is switched on with all three stages', () => {
  const plain = project(null, { slug: 'first' })
  const off = project({ ...three, shown: false }, { slug: 'second' })
  const twoStages = project({ plan: photoA, turnover: photoC, shown: true }, { slug: 'two-stages' })
  const pairOnly = project({ before: photoA, after: photoB, shown: true }, { slug: 'pair-only' })
  const withJourney = project(three, { slug: 'third' })
  const later = project({ ...three, before: photoA, after: photoD }, { slug: 'fourth' })
  assert.equal(featuredJourneyProject([plain, off, twoStages, pairOnly, withJourney, later]), withJourney)
  assert.equal(featuredJourneyProject([plain, off]), null)
  // A journey of two stages or of the pair alone stays on its project's page.
  assert.equal(featuredJourneyProject([twoStages, pairOnly]), null)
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
