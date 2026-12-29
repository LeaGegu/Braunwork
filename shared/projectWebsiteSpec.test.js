import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { projectTypeKeys } from './projectSpec.js'
import {
  emptyProjectJourney,
  isProjectSlug,
  projectFilmFields,
  projectFilmLength,
  projectFilmOf,
  projectGalleryPhotoIds,
  projectJourneyCanShow,
  projectJourneyComplete,
  projectJourneyFields,
  projectJourneyHasContent,
  projectJourneyKeys,
  projectJourneyMissingStages,
  projectJourneyNoteKeys,
  projectJourneyOf,
  projectJourneyShown,
  projectJourneyStages,
  projectSlug,
  projectWebsiteFields,
  projectWebsiteLimits,
  projectWebsiteOptionalFields,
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
const photoC = '20000000-0000-4000-8000-00000000000c'
const photoD = '20000000-0000-4000-8000-00000000000d'
const noNotes = { plan: '', site: '', turnover: '', compare: '' }
const noJourney = { plan: null, site: null, turnover: null, before: null, after: null, shown: false, notes: noNotes }
// A journey as it is stored: the five places, the switch, the descriptions.
const journey = (overrides = {}, notes = {}) => ({ ...noJourney, ...overrides, notes: { ...noNotes, ...notes } })
// The five places only: the shape of the earlier script (P3).
const fivePlaces = { plan: null, site: null, turnover: null, before: null, after: null }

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
    'cover_photo_id', 'photo_ids', 'journey', 'video', 'published_at',
  ])
  assert.equal(shown.journey, null)
  assert.equal(shown.video, null)
  assert.deepEqual(shown.photo_ids, [photoA, photoB])
  // A journey that names a photo which is not published with the project: not shown at all.
  assert.equal(publicProject('ok', content({ journey: journey({ plan: photoC, turnover: photoB }) })), null)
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

test('the Build Journey script (P3) checks the same five places and keeps every earlier rule', () => {
  const sql = readFileSync(new URL('../backend/sql/p3_project_journey.sql', import.meta.url), 'utf8')
  const has = (text) => assert.ok(sql.includes(text), `the script should contain: ${text}`)
  // The seven earlier fields are still required; the journey is the one optional eighth.
  has(`c ?& ARRAY[${projectWebsiteFields.map((field) => `'${field}'`).join(', ')}]`)
  has(`= CASE WHEN c ? 'journey' THEN ${projectWebsiteFields.length + 1} ELSE ${projectWebsiteFields.length} END`)
  has(`jsonb_object_keys(j)) = ${projectJourneyKeys.length}`)
  has(`j ?& ARRAY[${projectJourneyKeys.map((key) => `'${key}'`).join(', ')}]`)
  // The three stages must be three different photos; a pair is both or neither.
  has(`(VALUES ${projectJourneyStages.map((stage) => `(j ->> '${stage}')`).join(', ')})`)
  has("((j ->> 'before') IS NULL) = ((j ->> 'after') IS NULL)")
  has(`char_length(c ->> 'title') <= ${projectWebsiteLimits.title}`)
  has(`char_length(c ->> 'description') <= ${projectWebsiteLimits.description}`)
  has(`char_length(c ->> 'location') <= ${projectWebsiteLimits.location}`)
  has(`BETWEEN ${projectWebsiteLimits.yearMin} AND ${projectWebsiteLimits.yearMax}`)
  has(`jsonb_array_length(c -> 'photo_ids') <= ${projectWebsiteLimits.photos}`)
  assert.deepEqual([...projectJourneyKeys], [...projectJourneyStages, 'before', 'after'])
})

test('the Build Journey: optional; five places, the switch and four descriptions', () => {
  const four = [photoA, photoB, photoC, photoD]
  const check = (value) => validateProjectWebsite(content({ photo_ids: four, journey: value }))
  const full = journey(
    { plan: photoB, site: photoC, turnover: photoA, before: photoC, after: photoD, shown: true },
    { plan: 'Drawn with the family.', compare: 'The same corner.' },
  )
  assert.deepEqual(check(full).errors, {})
  assert.deepEqual(check(full).value.journey, full)
  assert.deepEqual(Object.keys(check(full).value.journey), projectJourneyFields)
  assert.deepEqual(Object.keys(check(full).value.journey.notes), projectJourneyNoteKeys)
  assert.deepEqual([...projectJourneyFields], [...projectJourneyKeys, 'shown', 'notes'])
  assert.deepEqual([...projectJourneyNoteKeys], [...projectJourneyStages, 'compare'])
  assert.deepEqual(emptyProjectJourney(), noJourney)
  // Without a journey the cleaned record has the seven fields, as before.
  assert.equal('journey' in validateProjectWebsite(content()).value, false)
  // A journey with nothing in it is the same as none.
  assert.deepEqual(check(journey()).errors, {})
  assert.equal('journey' in check(journey()).value, false)
  assert.equal('journey' in check(journey({}, { plan: '   ' })).value, false)
  // A description alone is kept (the photo may follow later); it is stored trimmed.
  assert.deepEqual(check(journey({}, { site: '  Tiles going in.  ' })).value.journey, journey({}, { site: 'Tiles going in.' }))
  // The shape: exactly these seven keys, and exactly the four descriptions.
  for (const bad of [
    null, [], 'plan', 7, {}, { plan: photoA }, fivePlaces, { ...journey(), extra: null },
    journey({ plan: 'photo' }), journey({ plan: photoA.toUpperCase() }), journey({ site: '' }), journey({ after: 3 }),
    journey({ shown: 'yes' }), journey({ shown: null }), journey({ shown: 1 }),
    { ...journey(), notes: null }, { ...journey(), notes: [] }, { ...journey(), notes: { plan: '', site: '', turnover: '' } },
    { ...journey(), notes: { ...noNotes, before: '' } }, journey({}, { plan: null }), journey({}, { compare: 5 }),
  ]) {
    assert.deepEqual(Object.keys(check(bad).errors), ['journey'], JSON.stringify(bad))
  }
  // Descriptions: short, one line.
  assert.deepEqual(check(journey({ plan: photoA }, { plan: 'x'.repeat(projectWebsiteLimits.journeyNote) })).errors, {})
  assert.match(check(journey({ plan: photoA }, { plan: 'x'.repeat(projectWebsiteLimits.journeyNote + 1) })).errors.journey, /200 characters/)
  assert.match(check(journey({ plan: photoA }, { turnover: 'one\ntwo' })).errors.journey, /line breaks/)
  assert.match(check(journey({ plan: photoA }, { compare: 'tab\there' })).errors.journey, /line breaks/)
  // Only photos that are chosen for the website.
  assert.match(validateProjectWebsite(content({ journey: journey({ plan: photoC, turnover: photoA }) })).errors.journey, /chosen/)
  // A different photo for each stage; Before and After as a pair of two photos.
  assert.match(check(journey({ plan: photoA, turnover: photoA })).errors.journey, /different photo/)
  assert.match(check(journey({ before: photoA })).errors.journey, /both/)
  assert.match(check(journey({ after: photoA })).errors.journey, /both/)
  assert.match(check(journey({ before: photoA, after: photoA })).errors.journey, /two different/)
  // The finished space may stand as Turnover and as After, the site photo as Before.
  assert.deepEqual(check(journey({ site: photoB, turnover: photoA, before: photoB, after: photoA })).errors, {})
  // The switch: with a Before and After photo, or with a photo for two of the three stages.
  assert.deepEqual(check(journey({ plan: photoA, site: photoB, shown: true })).errors, {})
  assert.deepEqual(check(journey({ plan: photoA, turnover: photoB, shown: true })).errors, {})
  assert.deepEqual(check(journey({ before: photoA, after: photoB, shown: true })).errors, {})
  assert.deepEqual(check(journey({ turnover: photoA, before: photoB, after: photoA, shown: true })).errors, {})
  assert.match(check(journey({ turnover: photoA, shown: true })).errors.journey, /a Before and After photo, or a photo for two of Bare shell, Build-out and Turnover/)
  assert.match(check(journey({ shown: true }, { plan: 'Soon.' })).errors.journey, /a Before and After photo, or a photo for two/)
  // Half a pair does not count for the switch (and is refused as half a pair).
  assert.match(check(journey({ plan: photoA, before: photoB, shown: true })).errors.journey, /both/)
  // Switched on with nothing in it: the same as no journey.
  assert.equal('journey' in check(journey({ shown: true })).value, false)
  assert.deepEqual(check(journey({ plan: photoA, site: photoB, turnover: photoC, shown: true })).errors, {})
  assert.deepEqual(check(journey({ plan: photoA, site: photoB, turnover: photoC, shown: false })).errors, {})
  // Nothing else may ride along with it.
  assert.ok(validateProjectWebsite({ ...content({ journey: full }), internal_notes: 'x' }).errors.form)
})

test('the Build Journey: what is read from a stored record', () => {
  assert.deepEqual(projectJourneyOf(null), noJourney)
  assert.deepEqual(projectJourneyOf(content()), noJourney)
  assert.deepEqual(projectJourneyOf({ journey: { plan: photoA, site: 'x', other: photoB } }), journey({ plan: photoA }))
  assert.deepEqual(projectJourneyOf({ journey: [photoA] }), noJourney)
  // The five places of the earlier shape read as a journey that is switched off.
  assert.deepEqual(projectJourneyOf({ journey: { ...fivePlaces, plan: photoA } }), journey({ plan: photoA }))
  // Only a real "true" switches it on; descriptions that are not text are dropped.
  assert.equal(projectJourneyOf({ journey: { ...journey(), shown: 'true' } }).shown, false)
  assert.deepEqual(projectJourneyOf({ journey: { ...journey(), notes: { plan: 'A', site: 4 } } }).notes, { ...noNotes, plan: 'A' })
  assert.deepEqual(projectJourneyMissingStages(content()), ['plan', 'site', 'turnover'])
  assert.deepEqual(projectJourneyMissingStages({ journey: journey({ site: photoA }) }), ['plan', 'turnover'])
  assert.deepEqual(projectJourneyMissingStages({ journey: journey({ plan: photoA, site: photoB, turnover: photoC }) }), [])
  assert.equal(projectJourneyHasContent(content()), false)
  assert.equal(projectJourneyHasContent({ journey: journey({}, { compare: ' ' }) }), false)
  assert.equal(projectJourneyHasContent({ journey: journey({}, { compare: 'x' }) }), true)
  assert.equal(projectJourneyHasContent({ journey: journey({ after: photoA }) }), true)
})

test('the Build Journey shows while it is switched on and has a pair or two stages; only the places with a photo', () => {
  const three = { plan: photoA, site: photoB, turnover: photoC }
  assert.equal(projectJourneyShown(content()), null)
  // Complete but switched off: not shown.
  assert.equal(projectJourneyShown({ journey: journey(three) }), null)
  assert.equal(projectJourneyShown({ journey: journey({ ...three, before: photoA, after: photoD }) }), null)
  // Two stages: those two, in their order; the empty place is not there.
  assert.deepEqual(projectJourneyShown({ journey: journey({ plan: photoA, turnover: photoB, shown: true }, { turnover: 'Handed over.' }) }), {
    stages: [
      { key: 'plan', photo_id: photoA, note: '' },
      { key: 'turnover', photo_id: photoB, note: 'Handed over.' },
    ],
    pair: null,
  })
  // The pair alone, and the pair with one stage.
  assert.deepEqual(projectJourneyShown({ journey: journey({ before: photoA, after: photoB, shown: true }) }), {
    stages: [],
    pair: { before: photoA, after: photoB, note: '' },
  })
  assert.deepEqual(
    projectJourneyShown({ journey: journey({ turnover: photoB, before: photoA, after: photoB, shown: true }) }).stages.map((stage) => stage.key),
    ['turnover'],
  )
  // Switched on with too little (a stored record that should not exist): not shown.
  assert.equal(projectJourneyShown({ journey: journey({ site: photoB, shown: true }) }), null)
  assert.equal(projectJourneyShown({ journey: journey({ site: photoB, before: photoA, shown: true }) }), null)
  assert.equal(projectJourneyShown({ journey: journey({ shown: true }, { plan: 'Soon.' }) }), null)
  // Enough to show, whatever the switch says.
  assert.equal(projectJourneyCanShow(content()), false)
  assert.equal(projectJourneyCanShow({ journey: journey({ site: photoB }) }), false)
  assert.equal(projectJourneyCanShow({ journey: journey({ site: photoB, turnover: photoC }) }), true)
  assert.equal(projectJourneyCanShow({ journey: journey({ before: photoA, after: photoB }) }), true)
  // The home page takes only a journey that is on with all three stages.
  assert.equal(projectJourneyComplete({ journey: journey({ ...three, shown: true }) }), true)
  assert.equal(projectJourneyComplete({ journey: journey(three) }), false)
  assert.equal(projectJourneyComplete({ journey: journey({ plan: photoA, turnover: photoB, before: photoA, after: photoB, shown: true }) }), false)
  assert.equal(projectJourneyComplete(content()), false)
  assert.deepEqual(projectJourneyShown({ journey: journey({ ...three, shown: true }, { site: 'Tiles going in.' }) }), {
    stages: [
      { key: 'plan', photo_id: photoA, note: '' },
      { key: 'site', photo_id: photoB, note: 'Tiles going in.' },
      { key: 'turnover', photo_id: photoC, note: '' },
    ],
    pair: null,
  })
  assert.deepEqual(
    projectJourneyShown({ journey: journey({ ...three, before: photoB, after: photoD, shown: true }, { compare: 'The same corner.' }) }).pair,
    { before: photoB, after: photoD, note: 'The same corner.' },
  )
})

test('the gallery never holds the plan, site and "before" photos of a Build Journey', () => {
  const four = [photoA, photoB, photoC, photoD]
  const gallery = (value, extra = {}) => projectGalleryPhotoIds(content({ photo_ids: four, journey: value, ...extra }))
  assert.deepEqual(projectGalleryPhotoIds(content()), [photoA, photoB])
  assert.deepEqual(projectGalleryPhotoIds(null), [])
  // Plan and site go to the journey; the turnover photo stays.
  assert.deepEqual(gallery(journey({ plan: photoB, site: photoC, turnover: photoD })), [photoA, photoD])
  // "Before" goes, "after" stays.
  assert.deepEqual(gallery(journey({ before: photoB, after: photoC })), [photoA, photoC, photoD])
  // The cover always stays, whatever it stands for.
  assert.deepEqual(gallery(journey({ plan: photoA, site: photoB })), [photoA, photoC, photoD])
  // A photo that is also the turnover or "after" photo stays.
  assert.deepEqual(gallery(journey({ site: photoB, turnover: photoC, before: photoB, after: photoC })), [photoA, photoC, photoD])
  // The switch changes nothing in the gallery.
  const complete = { plan: photoB, site: photoC, turnover: photoD }
  assert.deepEqual(gallery(journey({ ...complete, shown: true })), gallery(journey(complete)))
  assert.deepEqual(gallery(journey({ plan: photoB })), [photoA, photoC, photoD])
})

test('a visitor gets a Build Journey only while it is switched on, and then its photos too', () => {
  const four = [photoA, photoB, photoC, photoD]
  const complete = { plan: photoB, site: photoC, turnover: photoD }
  const off = publicProject('ok', content({ photo_ids: four, journey: journey(complete, { plan: 'Not public yet.' }) }))
  // Switched off: no journey, and the photos that belong to it alone are not handed out.
  assert.equal(off.journey, null)
  assert.deepEqual(off.photo_ids, [photoA, photoD])
  assert.equal(JSON.stringify(off).includes('Not public yet.'), false)
  assert.equal(JSON.stringify(off).includes(photoB), false)
  // Switched on: the journey with its descriptions, and every chosen photo.
  const stored = journey({ ...complete, shown: true }, { plan: 'Drawn with the family.' })
  const on = publicProject('ok', content({ photo_ids: four, journey: stored }))
  assert.deepEqual(on.journey, stored)
  assert.deepEqual(on.photo_ids, four)
  assert.deepEqual(projectGalleryPhotoIds(on), [photoA, photoD])
  assert.deepEqual(projectGalleryPhotoIds(off), [photoA, photoD])
  // A stored copy in the earlier five-place shape is not what it should be: not shown at all.
  assert.equal(publicProject('ok', content({ photo_ids: four, journey: { ...fivePlaces, plan: photoB } })), null)
})

test('draft and published copy differ when only the Build Journey differs', () => {
  const places = { plan: photoA, site: photoB, turnover: photoC }
  const a = content({ journey: journey(places) })
  assert.equal(sameProjectWebsite(a, content()), false)
  assert.equal(sameProjectWebsite(a, content({ journey: journey(places) })), true)
  assert.equal(sameProjectWebsite(a, content({ journey: journey({ ...places, plan: photoD }) })), false)
  // The switch and a description count as a difference.
  assert.equal(sameProjectWebsite(a, content({ journey: journey({ ...places, shown: true }) })), false)
  assert.equal(sameProjectWebsite(a, content({ journey: journey(places, { site: 'Tiles going in.' }) })), false)
  // No journey and an empty one are the same thing.
  assert.equal(sameProjectWebsite(content({ journey: journey() }), content()), true)
  assert.equal(projectWebsiteState(a, content()), 'changed')
})

const filmA = '30000000-0000-4000-8000-00000000000a'
const filmB = '30000000-0000-4000-8000-00000000000b'

test('the film: optional; exactly its ID and its length in whole seconds', () => {
  assert.deepEqual([...projectFilmFields], ['id', 'seconds'])
  assert.deepEqual([...projectWebsiteOptionalFields], ['journey', 'video'])
  assert.equal(projectWebsiteLimits.filmSecondsMin, 1)
  assert.equal(projectWebsiteLimits.filmSecondsMax, 600)
  // Without a film: no such field in the cleaned record.
  assert.equal(Object.hasOwn(validateProjectWebsite(content()).value, 'video'), false)
  for (const seconds of [1, 64, 600]) {
    const { value, errors } = validateProjectWebsite(content({ video: { id: filmA, seconds } }))
    assert.deepEqual(errors, {})
    assert.deepEqual(value.video, { id: filmA, seconds })
  }
  // With a journey as well: both optional fields together.
  const both = validateProjectWebsite(content({ journey: journey({ plan: photoA }), video: { id: filmA, seconds: 20 } }))
  assert.deepEqual(both.errors, {})
  assert.deepEqual(Object.keys(both.value).slice(-2), ['journey', 'video'])
  for (const bad of [
    null, 'x', [], filmA, {}, { id: filmA }, { seconds: 20 }, { id: filmA, seconds: 20, poster: 'x' },
    { id: 'film.mp4', seconds: 20 }, { id: filmA.toUpperCase(), seconds: 20 }, { id: filmA, seconds: 0 },
    { id: filmA, seconds: 601 }, { id: filmA, seconds: 20.5 }, { id: filmA, seconds: '20' }, { id: filmA, seconds: null },
  ]) {
    assert.ok(validateProjectWebsite(content({ video: bad })).errors.video, JSON.stringify(bad))
  }
  // Any other extra field is still refused.
  assert.ok(validateProjectWebsite({ ...content(), film: { id: filmA, seconds: 20 } }).errors.form)
})

test('the film: what is read from a stored record, and its length as text', () => {
  assert.equal(projectFilmOf(content()), null)
  assert.equal(projectFilmOf(null), null)
  assert.equal(projectFilmOf(content({ video: { id: 'x', seconds: 3 } })), null)
  assert.deepEqual(projectFilmOf(content({ video: { id: filmA, seconds: 64 } })), { id: filmA, seconds: 64 })
  assert.equal(projectFilmLength(64), '1:04')
  assert.equal(projectFilmLength(9), '0:09')
  assert.equal(projectFilmLength(600), '10:00')
  assert.equal(projectFilmLength(null), '0:00')
})

test('a visitor gets the film of a published project; a draft with another film is a change', () => {
  const withFilm = content({ video: { id: filmA, seconds: 64 } })
  assert.deepEqual(publicProject('ok', withFilm).video, { id: filmA, seconds: 64 })
  // The film is not one of the photos and changes nothing in the gallery.
  assert.deepEqual(publicProject('ok', withFilm).photo_ids, [photoA, photoB])
  assert.equal(publicProject('ok', content({ video: { id: filmA, seconds: 0 } })), null)
  assert.equal(sameProjectWebsite(withFilm, content()), false)
  assert.equal(sameProjectWebsite(withFilm, content({ video: { id: filmA, seconds: 64 } })), true)
  assert.equal(sameProjectWebsite(withFilm, content({ video: { id: filmB, seconds: 64 } })), false)
  assert.equal(sameProjectWebsite(withFilm, content({ video: { id: filmA, seconds: 65 } })), false)
  assert.equal(projectWebsiteState(withFilm, content()), 'changed')
  assert.equal(projectWebsiteState(content(), withFilm), 'changed')
})
