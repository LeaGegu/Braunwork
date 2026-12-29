import assert from 'node:assert/strict'
import test from 'node:test'
import {
  sameProjectWebsite,
  startingProjectWebsite,
  validateProjectWebsite,
} from '../../shared/projectWebsiteSpec.js'
import {
  clearJourney,
  contentFromWebsiteForm,
  journeyPlaces,
  journeyRows,
  journeyStatus,
  journeyStatusLine,
  journeyUseOf,
  listInWords,
  placeJourneyPhoto,
  setJourneyNote,
  setJourneyShown,
  toggleWebsitePhoto,
  websiteFormFrom,
  websiteFormPruned,
  websiteTabMark,
} from './projectWebsite.js'

const photoA = '20000000-0000-4000-8000-00000000000a'
const photoB = '20000000-0000-4000-8000-00000000000b'
const photoC = '20000000-0000-4000-8000-00000000000c'
const photoD = '20000000-0000-4000-8000-00000000000d'
const photoE = '20000000-0000-4000-8000-00000000000e'
const noNotes = { plan: '', site: '', turnover: '', compare: '' }
const noJourney = { plan: null, site: null, turnover: null, before: null, after: null, shown: false, notes: noNotes }
const journey = (places = {}, notes = {}) => ({ ...noJourney, ...places, notes: { ...noNotes, ...notes } })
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
    journey: noJourney, video: null,
  })
})

test('the film: kept as { id, seconds }, stored only while there is one, untouched by the photos', () => {
  const film = { id: '00000000-0000-4000-8000-0000000000f1', seconds: 64 }
  // Without a film the stored shape stays as it was.
  const plain = contentFromWebsiteForm(websiteFormFrom(stored, [photoA, photoB]))
  assert.equal('video' in plain, false)

  const form = websiteFormFrom({ ...stored, video: film }, [photoA, photoB])
  assert.deepEqual(form.video, film)
  const content = contentFromWebsiteForm(form)
  assert.deepEqual(content.video, film)
  assert.deepEqual(validateProjectWebsite(content).errors, {})

  // A photo leaving the project does not take the film along.
  assert.deepEqual(websiteFormPruned(form, [photoA]).video, film)
  // Removed from the form: gone from what is stored.
  assert.equal('video' in contentFromWebsiteForm({ ...form, video: null }), false)
  // Something that is not a film is not taken over.
  assert.equal(websiteFormFrom({ ...stored, video: { id: 'x', seconds: 64 } }, [photoA, photoB]).video, null)
})

test('the Build Journey: stored only when it holds something, and it follows the photos', () => {
  // Without a journey the stored shape is the seven fields, as it always was.
  const plain = contentFromWebsiteForm(websiteFormFrom(stored, [photoA, photoB]))
  assert.equal('journey' in plain, false)
  assert.equal(Object.keys(plain).length, 7)

  const all = [photoA, photoB, photoC, photoD]
  const withJourney = {
    ...stored,
    photo_ids: all,
    journey: journey({ plan: photoA, site: photoC, turnover: photoB, shown: true }, { site: 'Tiles going in.' }),
  }
  const form = websiteFormFrom(withJourney, all)
  assert.deepEqual(form.journey, withJourney.journey)
  const content = contentFromWebsiteForm(form)
  assert.deepEqual(content.journey, withJourney.journey)
  assert.deepEqual(validateProjectWebsite(content).errors, {})
  assert.ok(sameProjectWebsite(content, withJourney))
  assert.equal(sameProjectWebsite(content, { ...stored, photo_ids: all }), false)

  // A photo that left the project leaves the journey too; with two stages left the switch stays on,
  // and it goes off once only one is left.
  const afterRemoval = websiteFormFrom(withJourney, [photoB, photoC, photoD])
  assert.deepEqual(afterRemoval.journey, journey({ site: photoC, turnover: photoB, shown: true }, { site: 'Tiles going in.' }))
  assert.deepEqual(websiteFormFrom(withJourney, [photoB, photoD]).journey, journey({ turnover: photoB }, { site: 'Tiles going in.' }))
  // What is typed into a description is stored trimmed; a description alone is kept.
  const typed = contentFromWebsiteForm(setJourneyNote(websiteFormFrom(stored, [photoA, photoB]), 'plan', '  Drawn first.  '))
  assert.deepEqual(typed.journey, journey({}, { plan: 'Drawn first.' }))
  assert.deepEqual(validateProjectWebsite(typed).errors, {})
  // Nothing in it: no journey is stored at all.
  assert.equal('journey' in contentFromWebsiteForm({ ...form, journey: journey({}, { plan: '   ' }) }), false)
  assert.deepEqual(journeyPlaces.map((place) => place.key), ['plan', 'site', 'turnover', 'before', 'after'])
  assert.deepEqual(journeyRows.map((row) => row.key), ['plan', 'site', 'turnover', 'compare'])
})

test('putting a photo into the Build Journey ticks it; taking it out never fills the gallery', () => {
  const all = [photoA, photoB, photoC, photoD]
  const start = websiteFormFrom(stored, all) // A and B ticked, B is the cover
  // A photo that was not ticked is ticked with it, in the order of the project's photos.
  const planned = placeJourneyPhoto(start, 'plan', photoC, all)
  assert.deepEqual(planned.photo_ids, [photoA, photoB, photoC])
  assert.equal(planned.journey.plan, photoC)
  assert.equal(planned.cover_photo_id, photoB)
  assert.deepEqual(journeyUseOf(planned, photoC), { label: 'Bare shell', only: true })
  assert.deepEqual(journeyUseOf(planned, photoA), { label: '', only: false })
  // Replacing it: the photo that stood there goes back to "not on the website".
  const replaced = placeJourneyPhoto(planned, 'plan', photoD, all)
  assert.deepEqual(replaced.photo_ids, [photoA, photoB, photoD])
  // Emptying the place: the same.
  assert.deepEqual(placeJourneyPhoto(replaced, 'plan', null, all).photo_ids, [photoA, photoB])
  // ...unless another place still uses it, or it is the cover.
  const twice = placeJourneyPhoto(placeJourneyPhoto(start, 'site', photoC, all), 'before', photoC, all)
  assert.deepEqual(placeJourneyPhoto(twice, 'site', null, all).photo_ids, [photoA, photoB, photoC])
  assert.deepEqual(placeJourneyPhoto(placeJourneyPhoto(start, 'plan', photoB, all), 'plan', null, all).photo_ids, [photoA, photoB])
  // Turnover and After are finished work: such a photo stays ticked when it leaves the place.
  const finished = placeJourneyPhoto(start, 'turnover', photoD, all)
  assert.deepEqual(journeyUseOf(finished, photoD), { label: 'Turnover', only: false })
  assert.deepEqual(placeJourneyPhoto(finished, 'turnover', null, all).photo_ids, [photoA, photoB, photoD])
  // A photo uploaded this moment is not in the project's list yet: it comes last.
  const uploaded = placeJourneyPhoto(start, 'site', photoE, all)
  assert.deepEqual(uploaded.photo_ids, [photoA, photoB, photoE])
  // Choosing the same photo again changes nothing.
  assert.equal(placeJourneyPhoto(planned, 'plan', photoC, all), planned)
  // With only journey photos ticked there is no cover yet: it is not picked from them.
  const empty = websiteFormFrom({ ...stored, photo_ids: [], cover_photo_id: null }, all)
  const onlyJourney = placeJourneyPhoto(empty, 'plan', photoA, all)
  assert.deepEqual(onlyJourney.photo_ids, [photoA])
  assert.equal(onlyJourney.cover_photo_id, null)
  assert.equal(placeJourneyPhoto(onlyJourney, 'turnover', photoB, all).cover_photo_id, photoB)
})

test('the switch goes on with two stages or a Before and After pair, and off when too little is left', () => {
  const all = [photoA, photoB, photoC, photoD]
  let form = websiteFormFrom(stored, all)
  assert.deepEqual(journeyStatus(form), { state: 'empty', missing: ['Bare shell', 'Build-out', 'Turnover'], shows: [], home: false })
  assert.equal(setJourneyShown(form, true).journey.shown, false)
  form = placeJourneyPhoto(form, 'plan', photoC, all)
  assert.deepEqual(journeyStatus(form), { state: 'incomplete', missing: ['Build-out', 'Turnover'], shows: ['Bare shell'], home: false })
  assert.equal(setJourneyShown(form, true).journey.shown, false)
  // Two stages are enough.
  form = placeJourneyPhoto(form, 'site', photoD, all)
  assert.deepEqual(journeyStatus(form), { state: 'ready', missing: ['Turnover'], shows: ['Bare shell', 'Build-out'], home: false })
  const two = setJourneyShown(form, true)
  assert.equal(journeyStatus(two).state, 'on')
  assert.deepEqual(validateProjectWebsite(contentFromWebsiteForm(two)).errors, {})
  // With one of the two gone it goes off again.
  assert.equal(placeJourneyPhoto(two, 'site', null, all).journey.shown, false)
  form = placeJourneyPhoto(form, 'turnover', photoA, all)
  assert.deepEqual(journeyStatus(form), { state: 'ready', missing: [], shows: ['Bare shell', 'Build-out', 'Turnover'], home: true })
  form = setJourneyShown(form, true)
  assert.equal(journeyStatus(form).state, 'on')
  assert.deepEqual(validateProjectWebsite(contentFromWebsiteForm(form)).errors, {})
  // Unticking a stage photo empties its place; with two stages left it stays on.
  const unticked = toggleWebsitePhoto(form, photoD, all)
  assert.equal(unticked.journey.site, null)
  assert.equal(unticked.journey.shown, true)
  assert.deepEqual(journeyStatus(unticked), { state: 'on', missing: ['Build-out'], shows: ['Bare shell', 'Turnover'], home: false })
  // Emptying a second place switches it off; so does a second photo that left the project.
  assert.equal(placeJourneyPhoto(form, 'plan', null, all).journey.shown, true)
  assert.equal(placeJourneyPhoto(unticked, 'plan', null, all).journey.shown, false)
  assert.equal(websiteFormPruned(form, [photoA, photoB]).journey.shown, false)
  const pruned = websiteFormPruned({ ...form, title: 'Typed, not saved' }, [photoA, photoB, photoC])
  assert.equal(pruned.journey.site, null)
  assert.equal(pruned.journey.shown, true)
  assert.equal(pruned.title, 'Typed, not saved')
  assert.deepEqual(pruned.photo_ids, [photoA, photoB, photoC])
  // A photo that was added to the project changes nothing in the form.
  assert.deepEqual(websiteFormPruned(form, [...all, photoE]), form)
  // Ticking keeps the order of the project's photos and gives a first photo the cover.
  const fresh = websiteFormFrom({ ...stored, photo_ids: [], cover_photo_id: null }, all)
  assert.equal(toggleWebsitePhoto(fresh, photoC, all).cover_photo_id, photoC)
  assert.deepEqual(toggleWebsitePhoto(toggleWebsitePhoto(fresh, photoC, all), photoA, all).photo_ids, [photoA, photoC])
})

test('clearing the Build Journey takes its photos off the website and keeps the gallery', () => {
  const all = [photoA, photoB, photoC, photoD]
  let form = websiteFormFrom(stored, all)
  for (const [place, id] of [['plan', photoC], ['site', photoD], ['turnover', photoA], ['before', photoD], ['after', photoA]]) {
    form = placeJourneyPhoto(form, place, id, all)
  }
  form = setJourneyNote(setJourneyShown(form, true), 'compare', 'The same corner.')
  const cleared = clearJourney(form)
  assert.deepEqual(cleared.journey, noJourney)
  assert.deepEqual(cleared.photo_ids, [photoA, photoB])
  assert.equal(cleared.cover_photo_id, photoB)
  assert.equal('journey' in contentFromWebsiteForm(cleared), false)
  assert.equal(listInWords([]), '')
  assert.equal(listInWords(['Plan']), 'Plan')
  assert.equal(listInWords(['Plan', 'On site']), 'Plan and On site')
  assert.equal(listInWords(['Plan', 'On site', 'Turnover']), 'Plan, On site and Turnover')
})

test('a Before and After pair alone can be switched on; the line under the switch says what visitors see', () => {
  const all = [photoA, photoB, photoC, photoD]
  const empty = websiteFormFrom(stored, all)
  assert.equal(
    journeyStatusLine(journeyStatus(empty)),
    'Off. It can be switched on with a Before and After photo, or with a photo for two of Bare shell, Build-out and Turnover.',
  )
  // Half a pair is not enough yet.
  let form = placeJourneyPhoto(empty, 'before', photoC, all)
  assert.equal(journeyStatus(form).state, 'incomplete')
  assert.equal(
    journeyStatusLine(journeyStatus(form)),
    'Off. Still needed to switch it on: photos for two of Bare shell, Build-out and Turnover, or a Before and After photo.',
  )
  form = placeJourneyPhoto(form, 'after', photoA, all)
  assert.deepEqual(journeyStatus(form), { state: 'ready', missing: ['Bare shell', 'Build-out', 'Turnover'], shows: ['Before / After'], home: false })
  assert.equal(journeyStatusLine(journeyStatus(form)), 'Off. Ready to show: Before / After. Switch it on to show it.')
  form = setJourneyShown(form, true)
  assert.equal(form.journey.shown, true)
  assert.deepEqual(validateProjectWebsite(contentFromWebsiteForm(form)).errors, {})
  assert.equal(
    journeyStatusLine(journeyStatus(form)),
    'On. Visitors see Before / After on the project’s page once this draft is published. Not on the home page: that takes all three stages (no photo yet for Bare shell, Build-out and Turnover).',
  )
  // The pair gone: off again.
  assert.equal(placeJourneyPhoto(form, 'before', null, all).journey.shown, false)
  // One stage: what is still needed is named.
  const one = placeJourneyPhoto(empty, 'turnover', photoA, all)
  assert.equal(
    journeyStatusLine(journeyStatus(one)),
    'Off. Still needed to switch it on: a photo for Bare shell or Build-out, or a Before and After photo.',
  )
  // All three stages: the home page can show it.
  let whole = empty
  for (const [place, id] of [['plan', photoC], ['site', photoD], ['turnover', photoA]]) whole = placeJourneyPhoto(whole, place, id, all)
  assert.equal(
    journeyStatusLine(journeyStatus(setJourneyShown(whole, true))),
    'On. Visitors see Bare shell, Build-out and Turnover on the project’s page once this draft is published. With all three stages it can also be the home page’s Build Journey (the newest such published project is shown there).',
  )
  assert.equal(listInWords(['Bare shell', 'Build-out'], 'or'), 'Bare shell or Build-out')
})

test('the mark on the Website tab', () => {
  assert.equal(websiteTabMark('not_published'), '')
  assert.equal(websiteTabMark('draft'), 'Draft')
  assert.equal(websiteTabMark('published'), 'Published')
  assert.equal(websiteTabMark('changed'), 'Changes not published')
  assert.equal(websiteTabMark('something else'), '')
})
