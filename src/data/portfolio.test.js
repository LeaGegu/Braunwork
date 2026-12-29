import assert from 'node:assert/strict'
import test from 'node:test'
import {
  forgetSharedPortfolio,
  isPortfolioSlug,
  loadPortfolio,
  loadPortfolioProject,
  normalizePortfolioCard,
  normalizePortfolioList,
  normalizePortfolioProject,
  portfolioCategories,
  portfolioFacts,
  portfolioPhotoUrl,
  portfolioProjectPath,
  sharedPortfolio,
} from './portfolio.js'

const photoA = '20000000-0000-4000-8000-00000000000a'
const photoB = '20000000-0000-4000-8000-00000000000b'

const card = (overrides = {}) => ({
  slug: 'hillside-kitchen',
  title: 'Hillside kitchen',
  category: 'renovation',
  category_label: 'Renovation',
  location: 'Quezon City',
  year: 2026,
  summary: 'A warm kitchen.',
  cover_photo_id: photoA,
  photo_count: 2,
  journey: null,
  ...overrides,
})
const photoC = '20000000-0000-4000-8000-00000000000c'
const photoD = '20000000-0000-4000-8000-00000000000d'
const noNotes = { plan: '', site: '', turnover: '', compare: '' }
const noJourney = { plan: null, site: null, turnover: null, before: null, after: null, shown: false, notes: noNotes }
const shownJourney = { ...noJourney, plan: photoA, site: photoB, turnover: photoC, shown: true }

function answer(status, payload) {
  const calls = []
  const fetchImpl = async (path, init) => {
    calls.push([path, init])
    if (payload instanceof Error) throw payload
    return { ok: status >= 200 && status < 300, status, async json() { return payload } }
  }
  return { fetchImpl, calls }
}

test('photo addresses and page addresses are built only from well-formed parts', () => {
  assert.equal(portfolioPhotoUrl(photoA), `/api/website/project-photos/${photoA}`)
  for (const bad of [null, undefined, '', 'photo', `${photoA}/../x`, photoA.toUpperCase(), 'https://example.com/a.jpg']) {
    assert.equal(portfolioPhotoUrl(bad), null, String(bad))
  }
  assert.equal(portfolioProjectPath('hillside-kitchen'), '/portfolio/hillside-kitchen')
  assert.equal(isPortfolioSlug('hillside-kitchen-2'), true)
  for (const bad of ['', 'A', 'a b', '../admin', 'a--b', 'x'.repeat(81), 7, null]) {
    assert.equal(isPortfolioSlug(bad), false, String(bad))
  }
})

test('the list: unusable entries are left out; anything but a list means "not available"', () => {
  assert.deepEqual(normalizePortfolioList([card()]), [card()])
  assert.deepEqual(normalizePortfolioList([]), [])
  for (const notAvailable of [null, undefined, {}, 'projects', 3]) {
    assert.equal(normalizePortfolioList(notAvailable), null)
  }
  const list = normalizePortfolioList([
    card(),
    null,
    card({ slug: 'Bad Slug' }),
    card({ title: '  ' }),
    card({ cover_photo_id: 'https://example.com/tracker.gif' }),
    card({ slug: 'second', year: '2026', photo_count: 0, summary: 5, location: null }),
  ])
  assert.deepEqual(list.map((item) => item.slug), ['hillside-kitchen', 'second'])
  assert.deepEqual(list[1], card({ slug: 'second', year: null, photo_count: 1, summary: '', location: '' }))
  // Unknown extra fields from the server are not carried along.
  assert.equal('internal_notes' in normalizePortfolioCard({ ...card(), internal_notes: 'x' }), false)
  // A Build Journey comes along whole (switched on, a photo for each stage), with its descriptions.
  const told = { ...shownJourney, notes: { ...noNotes, site: 'Tiles going in.' } }
  assert.deepEqual(normalizePortfolioCard(card({ journey: told })).journey, told)
  assert.deepEqual(
    normalizePortfolioCard(card({ journey: { ...shownJourney, notes: { site: 7 }, extra: 'x' } })).journey,
    shownJourney,
  )
  // A lone Before or After is dropped. A place that is not a photo is empty; two stages are still a journey, one is none.
  assert.deepEqual(normalizePortfolioCard(card({ journey: { ...shownJourney, before: photoD } })).journey, shownJourney)
  assert.deepEqual(
    normalizePortfolioCard(card({ journey: { ...shownJourney, site: 'https://example.com/x.gif' } })).journey,
    { ...shownJourney, site: null },
  )
  assert.equal(normalizePortfolioCard(card({ journey: { ...shownJourney, site: 'x', turnover: null } })).journey, null)
  // A Before and After pair alone is a journey.
  const pairOnly = { ...noJourney, before: photoA, after: photoB, shown: true }
  assert.deepEqual(normalizePortfolioCard(card({ journey: pairOnly })).journey, pairOnly)
  assert.equal(normalizePortfolioCard(card({ journey: { ...shownJourney, shown: false } })).journey, null)
  assert.equal(normalizePortfolioCard(card({ journey: noJourney })).journey, null)
  assert.equal(normalizePortfolioCard(card({ journey: 'plan' })).journey, null)
})

test('one project: needs its photos, with the cover among them', () => {
  const full = { ...card(), description: 'One.\n\nTwo.', photo_ids: [photoA, photoB, photoB, 'bad'] }
  const project = normalizePortfolioProject(full)
  assert.deepEqual(project.photo_ids, [photoA, photoB])
  assert.equal(project.description, 'One.\n\nTwo.')
  assert.equal('summary' in project, false)
  assert.equal(project.journey, null)
  // A Build Journey keeps only photos the project itself names.
  const three = { ...full, photo_ids: [photoA, photoB, photoC] }
  assert.deepEqual(normalizePortfolioProject({ ...three, journey: shownJourney }).journey, shownJourney)
  assert.deepEqual(
    normalizePortfolioProject({ ...three, journey: { ...shownJourney, before: photoB, after: photoD } }).journey,
    shownJourney,
  )
  // A place whose photo the project does not name is empty: two stages are left here, and with one more gone, none.
  assert.deepEqual(normalizePortfolioProject({ ...full, journey: shownJourney }).journey, { ...shownJourney, turnover: null })
  assert.equal(normalizePortfolioProject({ ...full, journey: { ...shownJourney, site: photoD } }).journey, null)
  assert.equal(normalizePortfolioProject({ ...full, photo_ids: [photoB] }), null)
  assert.equal(normalizePortfolioProject({ ...full, photo_ids: undefined }), null)
  assert.equal(normalizePortfolioProject(null), null)
})

test('loading the list never throws: off, failure and nonsense all mean "not available"', async () => {
  const on = answer(200, { success: true, data: [card()] })
  assert.deepEqual(await loadPortfolio({ fetchImpl: on.fetchImpl }), [card()])
  assert.equal(on.calls[0][0], '/api/website/projects')
  assert.deepEqual(await loadPortfolio({ fetchImpl: answer(200, { success: true, data: [] }).fetchImpl }), [])
  assert.equal(await loadPortfolio({ fetchImpl: answer(200, { success: true, data: null }).fetchImpl }), null)
  assert.equal(await loadPortfolio({ fetchImpl: answer(503, { success: false }).fetchImpl }), null)
  assert.equal(await loadPortfolio({ fetchImpl: answer(200, { success: false, data: [card()] }).fetchImpl }), null)
  assert.equal(await loadPortfolio({ fetchImpl: answer(200, new Error('offline')).fetchImpl }), null)
})

test('loading one project: found, missing or error', async () => {
  const full = { ...card(), description: '', photo_ids: [photoA] }
  const found = answer(200, { success: true, data: full })
  const result = await loadPortfolioProject('hillside-kitchen', { fetchImpl: found.fetchImpl })
  assert.equal(result.status, 'found')
  assert.equal(result.project.title, 'Hillside kitchen')
  assert.equal(found.calls[0][0], '/api/website/projects/hillside-kitchen')
  assert.deepEqual(
    await loadPortfolioProject('gone', { fetchImpl: answer(404, { success: false }).fetchImpl }),
    { status: 'missing' },
  )
  // A malformed address is never sent to the server.
  const never = answer(200, { success: true, data: full })
  assert.deepEqual(await loadPortfolioProject('../admin', { fetchImpl: never.fetchImpl }), { status: 'missing' })
  assert.deepEqual(never.calls, [])
  for (const broken of [answer(503, { success: false }), answer(200, { success: true, data: {} }), answer(200, new Error('offline'))]) {
    assert.deepEqual(await loadPortfolioProject('hillside-kitchen', { fetchImpl: broken.fetchImpl }), { status: 'error' })
  }
})

test('the page asks for the list once; a failed request is asked again later', async () => {
  forgetSharedPortfolio()
  const good = answer(200, { success: true, data: [card()] })
  const [first, second] = await Promise.all([sharedPortfolio(good.fetchImpl), sharedPortfolio(good.fetchImpl)])
  assert.deepEqual(first, [card()])
  assert.equal(first, second)
  await sharedPortfolio(good.fetchImpl)
  assert.equal(good.calls.length, 1)

  forgetSharedPortfolio()
  const bad = answer(503, { success: false })
  assert.equal(await sharedPortfolio(bad.fetchImpl), null)
  assert.equal(await sharedPortfolio(bad.fetchImpl), null)
  assert.equal(bad.calls.length, 2)
  forgetSharedPortfolio()
})

test('category choices appear only when there are at least two; facts leave out what is not set', () => {
  assert.deepEqual(portfolioCategories([card(), card({ slug: 'b' })]), [])
  assert.deepEqual(
    portfolioCategories([card(), card({ slug: 'b', category: 'fit_out', category_label: 'Fit-out' }), card({ slug: 'c', category: '', category_label: '' })]),
    [{ key: 'renovation', label: 'Renovation' }, { key: 'fit_out', label: 'Fit-out' }],
  )
  assert.deepEqual(portfolioFacts(card()), ['Renovation', 'Quezon City', '2026'])
  assert.deepEqual(portfolioFacts(card({ category_label: '', location: '', year: null })), [])
})
