import assert from 'node:assert/strict'
import test from 'node:test'
import { builtInPageContent } from '../data/sitePageContent.js'
import {
  coverFrameRatio,
  filmFillsCover,
  heroHighlights,
  inquiryCategoryFor,
  inquiryPickFor,
  matchSwatches,
  paragraphsOf,
  materialPickFor,
  placeNames,
  projectsShown,
  projectsStep,
  reviewVideosOf,
  splitDescription,
  stripNames,
  teamEventFirst,
  teamEventOf,
  yearRecapsOf,
  yearSpan,
  filmClock,
} from './siteLogic.js'

test('a service finds its inquiry category', () => {
  assert.equal(inquiryCategoryFor('Modular Kitchen'), 'Modular Kitchen')
  assert.equal(inquiryCategoryFor('Official / Store Installations'), 'Official / Store Installation')
  assert.equal(inquiryCategoryFor('Interior Fit-out'), 'Interior Fit-out')
  assert.equal(inquiryCategoryFor('Countertop Materials'), 'Countertops')
  assert.equal(inquiryCategoryFor('2D & 3D Design Layout and Visualization'), null)
  assert.equal(inquiryCategoryFor('System Door Fronts'), null)
  assert.equal(inquiryCategoryFor(''), null)
})

test('every built-in service and further service gets a usable pick', () => {
  const { services } = builtInPageContent
  for (const product of services.products) {
    const pick = inquiryPickFor(product.title)
    assert.notEqual(pick.category, 'General Inquiry', product.title)
    assert.equal(pick.subject, '')
  }
  assert.deepEqual(inquiryPickFor('Renovation'), { category: 'Renovation', subject: '' })
  assert.deepEqual(inquiryPickFor('2D & 3D Design Layout and Visualization'), {
    category: 'General Inquiry',
    subject: '2D & 3D Design Layout and Visualization',
  })
})

test('a material asks under its group, with its own name as the subject', () => {
  assert.deepEqual(materialPickFor('Countertop Materials', 'Quartz'), { category: 'Countertops', subject: 'Quartz' })
  assert.deepEqual(materialPickFor('Hardware & Accessories', 'Plinth'), { category: 'General Inquiry', subject: 'Plinth' })
})

test('the six built-in close-ups each find one material, and no material twice', () => {
  const { materials } = builtInPageContent
  const pairs = matchSwatches(materials.categories, materials.swatches)
  assert.equal(pairs.length, materials.swatches.length)
  const named = pairs.map((pair) => (pair ? materials.categories[pair.group].items[pair.item] : null))
  assert.deepEqual(named, [
    'Solid wood doors',
    'Lacquered doors (automotive paint)',
    'Glass doors',
    'Melamine-faced marine plywood laminate',
    'Quartz',
    'Solid surface',
  ])
  assert.equal(new Set(named).size, named.length)
})

test('a close-up without a matching material stays unpaired', () => {
  const pairs = matchSwatches([{ title: 'Doors', items: ['Glass doors'] }], [{ name: 'Marble' }, { name: 'Glass doors' }, { name: '' }])
  assert.deepEqual(pairs, [null, { group: 0, item: 0 }, null])
  assert.deepEqual(matchSwatches(undefined, undefined), [])
})

test('the first screen shows projects first and tops up with the service tiles', () => {
  const tiles = [{ title: 'a' }, { title: 'b' }, { title: 'c' }]
  assert.deepEqual(heroHighlights(null, tiles).map((entry) => entry.kind), ['service', 'service', 'service'])
  const one = heroHighlights([{ slug: 'x' }], tiles)
  assert.deepEqual(one.map((entry) => entry.kind), ['project', 'service', 'service'])
  assert.equal(one[1].index, 0)
  assert.equal(one[1].tile.title, 'a')
  const many = heroHighlights([{ slug: '1' }, { slug: '2' }, { slug: '3' }, { slug: '4' }], tiles)
  assert.deepEqual(many.map((entry) => entry.kind), ['project', 'project', 'project'])
  // A tile without a title is left out.
  assert.deepEqual(heroHighlights([], [{ title: '' }, { title: 'b' }]).map((entry) => entry.index), [1])
})

test('chosen highlights come first, in their order, and only while they are on the website', () => {
  const tiles = [{ title: 'a' }, { title: 'b' }, { title: 'c' }, { title: 'd' }]
  const projects = [{ slug: 'new' }, { slug: 'old' }]
  const picks = [{ kind: 'service', ref: '3' }, { kind: 'project', ref: 'old' }]
  const shown = heroHighlights(projects, tiles, picks)
  assert.deepEqual(shown.map((entry) => entry.kind === 'project' ? entry.project.slug : entry.index), [2, 'old', 'new'])
  // An unpublished project and a missing tile are skipped; the rest fills in.
  const gone = heroHighlights(projects, tiles, [{ kind: 'project', ref: 'gone' }, { kind: 'service', ref: '9' }, { kind: 'service', ref: '2' }])
  assert.deepEqual(gone.map((entry) => entry.kind === 'project' ? entry.project.slug : entry.index), [1, 'new', 'old'])
  // Never one twice, and never more than three.
  const twice = heroHighlights([], tiles, [{ kind: 'service', ref: '1' }, { kind: 'service', ref: '1' }])
  assert.deepEqual(twice.map((entry) => entry.index), [0, 1, 2])
  assert.equal(heroHighlights(projects, tiles, picks, 3).length, 3)
  // Nonsense is ignored.
  assert.deepEqual(heroHighlights([], tiles, [null, { kind: 'card', ref: '1' }, 'x']).map((entry) => entry.index), [0, 1, 2])
})

test('the moving line leaves out names too long for it', () => {
  const names = stripNames(builtInPageContent.services)
  assert.ok(names.includes('Modular Kitchen'))
  assert.ok(names.includes('Interior Fit-out'))
  assert.ok(!names.includes('2D & 3D Design Layout and Visualization'))
})

test('a place can be named from its whole name down to its last part', () => {
  assert.deepEqual(placeNames('Bonifacio High Street, BGC, Taguig City'), [
    'Bonifacio High Street, BGC, Taguig City',
    'BGC, Taguig City',
    'Taguig City',
  ])
  assert.deepEqual(placeNames(' Greenhills Promenade ,San Juan City '), ['Greenhills Promenade, San Juan City', 'San Juan City'])
  assert.deepEqual(placeNames('Pasig City'), ['Pasig City'])
  assert.deepEqual(placeNames(', ,'), [])
  assert.deepEqual(placeNames(null), [])
})

test('a short first paragraph becomes the lead of a project description', () => {
  assert.deepEqual(splitDescription('Short lead.\n\nSecond paragraph.'), { lead: 'Short lead.', rest: ['Second paragraph.'] })
  assert.deepEqual(splitDescription('Only one paragraph.'), { lead: '', rest: ['Only one paragraph.'] })
  assert.deepEqual(splitDescription(''), { lead: '', rest: [] })
})

test('a further service takes the sample photo that fits its name', async () => {
  const { furtherServicePhotoKey } = await import('./siteLogic.js')
  assert.equal(furtherServicePhotoKey('Interior Design', 0), 'livingStone')
  assert.equal(furtherServicePhotoKey('Renovation', 1), 'constructionSite')
  assert.equal(furtherServicePhotoKey('Interior Fit-out', 2), 'commercialInterior')
  assert.equal(furtherServicePhotoKey('2D & 3D Design Layout and Visualization', 3), 'blueprint')
  assert.equal(furtherServicePhotoKey('Something new', 5), 'constructionSite')
})

test('the Projects row adds more photos while few projects are published', async () => {
  const { reelEntries } = await import('./siteLogic.js')
  const one = { slug: 'a', cover_photo_id: 'a2', photo_count: 4 }
  assert.deepEqual(reelEntries([one]).map((entry) => entry.photoId), ['a2'])
  const withPhotos = reelEntries([one], { a: ['a1', 'a2', 'a3', 'a4'] })
  assert.deepEqual(withPhotos.map((entry) => entry.photoId), ['a2', 'a1', 'a3', 'a4'])
  assert.deepEqual(withPhotos.map((entry) => entry.place), [1, 1, 3, 4])
  assert.equal(withPhotos[0].cover, true)
  assert.equal(withPhotos[1].cover, false)
  const two = [one, { slug: 'b', cover_photo_id: 'b1', photo_count: 9 }]
  const photos = { a: ['a1', 'a2', 'a3', 'a4'], b: ['b1', 'b2', 'b3', 'b4', 'b5'] }
  assert.deepEqual(reelEntries(two, photos).map((entry) => entry.photoId), ['a2', 'a1', 'a3', 'b1', 'b2', 'b3'])
  const three = [...two, { slug: 'c', cover_photo_id: 'c1', photo_count: 2 }]
  assert.deepEqual(reelEntries(three, photos).map((entry) => entry.photoId), ['a2', 'b1', 'c1'])
  assert.deepEqual(reelEntries(null), [])
})

test('the value panels keep uploaded About photos and fill up with project photos', async () => {
  const { valuePanelPhotos } = await import('./siteLogic.js')
  const sample = (name) => ({ photo: { src: name, sample: true }, position: '50% 50%', uploaded: false })
  const uploaded = (name) => ({ photo: { src: name, sample: false }, position: '50% 20%', uploaded: true })
  const project = { slug: 'a', title: 'A', cover_photo_id: 'a1' }

  const none = valuePanelPhotos([sample('s'), sample('v'), sample('m')], [], {})
  assert.deepEqual(none.map((entry) => entry.src), ['s', 'v', 'm', 's'])
  assert.ok(none.every((entry) => entry.sample))

  const cover = valuePanelPhotos([sample('s'), sample('v'), sample('m')], [project], {})
  assert.deepEqual(cover.map((entry) => entry.photoId ?? entry.src), ['a1', 'v', 'm', 's'])

  const full = valuePanelPhotos([sample('s'), uploaded('v'), sample('m')], [project], { a: ['a1', 'a2', 'a3', 'a4'] })
  assert.deepEqual(full.map((entry) => entry.photoId ?? entry.src), ['a1', 'v', 'a2', 'a3'])
  assert.equal(full[1].sample, false)
  assert.equal(full[0].project, project)

  assert.deepEqual(valuePanelPhotos([null, null, null], [], {}), [null, null, null, null])
})

test('the all-projects page shows a first group and one more group per step', () => {
  assert.equal(projectsStep, 18)
  assert.equal(projectsShown(54), 18)
  assert.equal(projectsShown(54, 1), 36)
  assert.equal(projectsShown(54, 2), 54)
  assert.equal(projectsShown(54, 9), 54)
  assert.equal(projectsShown(7), 7)
  assert.equal(projectsShown(0), 0)
  assert.equal(projectsShown(undefined, -3), 0)
})

test('the video reviews the Reviews row shows: an uploaded video and a name, in their order', () => {
  const idA = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const idB = '5e0f3c1a-7b2d-4e6f-8a9b-0c1d2e3f4a5b'
  assert.deepEqual(reviewVideosOf(builtInPageContent.photos), [])
  assert.deepEqual(reviewVideosOf(undefined), [])
  assert.deepEqual(reviewVideosOf({ reviews_videos: 'x' }), [])
  assert.deepEqual(reviewVideosOf({ reviews_videos: [
    { video: idA, name: ' Sample  Client ', detail: 'Sample Studio', quote: 'It came out perfect.' },
    { video: '', name: 'No video', detail: '', quote: '' },
    { video: idB, name: '   ', detail: '', quote: '' },
    { video: 'clip.mp4', name: 'Not an upload', detail: '', quote: '' },
    null,
    { video: idB, name: 'Second Client' },
  ] }), [
    { id: idA, name: 'Sample Client', detail: 'Sample Studio', quote: 'It came out perfect.' },
    { id: idB, name: 'Second Client', detail: '', quote: '' },
  ])
})

test('a film fills the cover only when little of it would be trimmed', () => {
  assert.equal(coverFrameRatio, 4 / 3)
  // the cover's own shape, and shapes close to it
  assert.equal(filmFillsCover(1600, 1200), true)
  assert.equal(filmFillsCover(1440, 1080), true)
  assert.equal(filmFillsCover(1500, 1200), true)
  assert.equal(filmFillsCover(1600, 1100), true)
  // wide, square and upright films are shown whole instead
  assert.equal(filmFillsCover(1600, 900), false)
  assert.equal(filmFillsCover(640, 360), false)
  assert.equal(filmFillsCover(1080, 1080), false)
  assert.equal(filmFillsCover(720, 1280), false)
  assert.equal(filmFillsCover(360, 640), false)
  // exactly at the limit (12% trimmed) it still fills; just past it, not
  assert.equal(filmFillsCover(1100, 937.5), true)
  assert.equal(filmFillsCover(1100, 950), false)
  // another frame
  assert.equal(filmFillsCover(1600, 900, 16 / 9), true)
  assert.equal(filmFillsCover(1600, 1200, 16 / 9), false)
  // no size yet, or nonsense
  for (const [w, h] of [[0, 0], [1600, 0], [0, 900], [-1600, 900], [NaN, 900], [1600, Infinity], [undefined, undefined], ['1600', '900']]) {
    assert.equal(filmFillsCover(w, h), false)
  }
})

test('W8: the years in review, newest first, and the team event', () => {
  const id = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  assert.deepEqual(yearRecapsOf(builtInPageContent.photos), [])
  assert.deepEqual(yearRecapsOf(undefined), [])
  assert.deepEqual(yearRecapsOf({ year_recaps: 'x' }), [])
  const years = yearRecapsOf({ year_recaps: [
    { year: '2023', text: 'Grateful.\n\n  Thank   you. ', video: id },
    { year: '2025', text: '', video: id },
    { year: '2024', text: 'Looking ahead.', video: '' },
    { year: '2024', text: 'A second entry for the same year', video: id },
    { year: '2022', text: '', video: '' },
    { year: 'next', text: 'Not a year', video: id },
    { year: '2021', text: '', video: 'recap.mp4' },
    null,
  ] })
  assert.deepEqual(years, [
    { year: '2025', paragraphs: [], video: id },
    { year: '2024', paragraphs: ['Looking ahead.'], video: null },
    { year: '2023', paragraphs: ['Grateful.', 'Thank you.'], video: id },
  ])
  assert.equal(yearSpan(years), '2023 – 2025')
  assert.equal(yearSpan(years.slice(0, 1)), '2025')
  assert.equal(yearSpan([]), '')
  assert.equal(yearSpan(undefined), '')
  assert.deepEqual(paragraphsOf('One.\r\nTwo.\n\n'), ['One.', 'Two.'])
  assert.deepEqual(paragraphsOf(null), [])

  assert.equal(teamEventFirst, 12)
  assert.deepEqual(teamEventOf(builtInPageContent.about), { title: '', paragraphs: [] })
  assert.deepEqual(teamEventOf({ team_event_title: ' Team  Building 2026 ', team_event_text: 'A day together.\nThank you.' }), { title: 'Team Building 2026', paragraphs: ['A day together.', 'Thank you.'] })
  assert.deepEqual(teamEventOf(undefined), { title: '', paragraphs: [] })
})

test("a film's clock reads minutes and seconds", () => {
  assert.equal(filmClock(0), '0:00')
  assert.equal(filmClock(7.9), '0:07')
  assert.equal(filmClock(66.7), '1:06')
  assert.equal(filmClock(600), '10:00')
  assert.equal(filmClock(NaN), '0:00')
  assert.equal(filmClock(undefined), '0:00')
  assert.equal(filmClock(-3), '0:00')
  assert.equal(filmClock(Infinity), '0:00')
})
