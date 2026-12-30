import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isWebsitePhotoId,
  jsonbTextLength,
  textProblem,
  validateWebsitePageContent,
  websiteGroupPhotos,
  websiteGroupPhotosField,
  websiteMorePhotos,
  websiteMorePhotosField,
  websiteOptionalFields,
  websiteHighlightKinds,
  websiteHighlightLimit,
  websiteOtherDescriptionMax,
  websiteOtherServiceMore,
  websiteOtherServiceMoreField,
  websiteOtherServiceSpots,
  websitePageFields,
  websitePageKeys,
  websitePageSpecs,
  websitePhotoFocus,
  websiteReviewVideos,
  websiteTeamEventPhotos,
  websiteTeamMorePhotos,
  websiteYearRecaps,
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
  assert.deepEqual(websitePageFields('photos'), [
    'about', 'about_team_event', 'about_team_more', 'contact', 'home_cards', 'home_slides', 'home_video',
    'materials', 'materials_group_1', 'materials_group_2', 'materials_group_3', 'materials_group_4', 'materials_group_5', 'materials_group_6',
    'materials_more_1', 'materials_more_2', 'materials_more_3', 'materials_more_4', 'materials_more_5', 'materials_more_6',
    'process', 'process_video', 'reviews', 'reviews_videos',
    'services', 'services_more_1', 'services_more_2', 'services_more_3', 'services_more_4', 'services_more_5', 'services_more_6',
    'services_other', 'services_other_more_1', 'services_other_more_2', 'services_other_more_3', 'services_other_more_4',
    'services_other_more_5', 'services_other_more_6', 'services_other_more_7', 'services_other_more_8',
    'year_recaps',
  ])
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

test('fields added later are optional: content without them stays valid, and they are checked when present', () => {
  assert.deepEqual(websiteOptionalFields('about'), ['core_values_label', 'core_values_title', 'core_values', 'team_event_title', 'team_event_text'])
  assert.deepEqual(websiteOptionalFields('photos'), [
    'home_video',
    'services_more_1', 'services_more_2', 'services_more_3', 'services_more_4', 'services_more_5', 'services_more_6',
    'materials_more_1', 'materials_more_2', 'materials_more_3', 'materials_more_4', 'materials_more_5', 'materials_more_6',
    'services_other', 'process_video', 'about_team_more',
    'materials_group_1', 'materials_group_2', 'materials_group_3', 'materials_group_4', 'materials_group_5', 'materials_group_6',
    'services_other_more_1', 'services_other_more_2', 'services_other_more_3', 'services_other_more_4',
    'services_other_more_5', 'services_other_more_6', 'services_other_more_7', 'services_other_more_8',
    'reviews_videos', 'about_team_event', 'year_recaps',
  ])
  assert.deepEqual(websiteOptionalFields('home'), ['highlights'])
  assert.deepEqual(websiteOptionalFields('services'), ['other_descriptions'])
  assert.deepEqual(websiteOptionalFields('process'), [])
  assert.deepEqual(websiteOptionalFields('contact'), [])
  assert.deepEqual(websiteOptionalFields('__proto__'), [])

  // Content as it was stored before the fields existed.
  const about = structuredClone(builtInPageContent.about)
  for (const key of websiteOptionalFields('about')) delete about[key]
  const olderAbout = validateWebsitePageContent('about', about)
  assert.deepEqual(olderAbout, about)
  assert.equal(Object.hasOwn(olderAbout, 'core_values'), false)
  // Some of them, all of them.
  assert.notEqual(validateWebsitePageContent('about', { ...about, core_values: builtInPageContent.about.core_values }), null)
  assert.deepEqual(validateWebsitePageContent('about', builtInPageContent.about), builtInPageContent.about)
  // Checked like every other field when present.
  const set = (change) => { const copy = structuredClone(builtInPageContent.about); change(copy); return validateWebsitePageContent('about', copy) }
  assert.notEqual(set((a) => { a.core_values = [] }), null)
  assert.notEqual(set((a) => { a.core_values_label = ''; a.core_values_title = '' }), null)
  assert.equal(set((a) => { a.core_values[0].internal = '' }), null)
  assert.equal(set((a) => { a.core_values[0].external = 'x'.repeat(401) }), null)
  assert.equal(set((a) => { delete a.core_values[1].external }), null)
  assert.equal(set((a) => { a.core_values[1].extra = 'x' }), null)
  assert.equal(set((a) => { a.core_values = Array.from({ length: 7 }, () => ({ title: 'T', internal: 'I', external: 'E' })) }), null)
  assert.equal(set((a) => { a.core_values = null }), null)
  // A field that is not optional is still required.
  assert.equal(set((a) => { delete a.values }), null)
  // An unknown field is still refused.
  assert.equal(set((a) => { a.core_values_extra = '' }), null)
})

test('the Home video spot: no video or the ID of an uploaded one, a description, a short caption', () => {
  const id = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const photos = structuredClone(builtInPageContent.photos)
  assert.deepEqual(photos.home_video, [{ video: '', alt: '', caption: '' }])
  const older = structuredClone(photos)
  delete older.home_video
  assert.deepEqual(validateWebsitePageContent('photos', older), older)
  const set = (change) => { const copy = structuredClone(photos); change(copy); return validateWebsitePageContent('photos', copy) }
  assert.notEqual(set((p) => { p.home_video[0] = { video: id, alt: 'The team on kickoff day', caption: 'Kickoff day highlights' } }), null)
  for (const video of [id.toUpperCase(), 'clip.mp4', 'https://example.com/a.mp4', null, 5]) {
    assert.equal(set((p) => { p.home_video[0].video = video }), null, String(video))
  }
  assert.equal(set((p) => { p.home_video[0].caption = 'x'.repeat(61) }), null)
  assert.equal(set((p) => { p.home_video[0].alt = 'a <b> c' }), null)
  assert.equal(set((p) => { p.home_video = [] }), null)
  assert.equal(set((p) => { p.home_video.push({ video: '', alt: '', caption: '' }) }), null)
  assert.equal(set((p) => { p.home_video[0].image = '' }), null)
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
  // The 26 spots of the layout; the lists added later are counted in their own test.
  const layoutSpots = ['home_slides', 'home_cards', 'about', 'services', 'materials', 'process', 'reviews', 'contact']
  assert.equal(layoutSpots.flatMap((key) => photos[key]).length, 26)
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

test('further pictures of a tile and the photos of the further services: optional lists with their own limits', () => {
  assert.deepEqual(websiteMorePhotos, { services: { tiles: 6, max: 15 }, materials: { tiles: 6, max: 3 } })
  assert.equal(websiteOtherServiceSpots, 8)
  assert.equal(websiteMorePhotosField('services', 0), 'services_more_1')
  assert.equal(websiteMorePhotosField('materials', 5), 'materials_more_6')
  const id = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const picture = (alt = 'Drawer with a walnut front') => ({ image: id, alt, focus: 'center' })
  const several = (count) => Array.from({ length: count }, () => picture())
  const photos = structuredClone(builtInPageContent.photos)
  // The built-in content: no further pictures, eight empty spots for the further services.
  for (const section of ['services', 'materials']) {
    for (let index = 0; index < 6; index += 1) assert.deepEqual(photos[websiteMorePhotosField(section, index)], [])
  }
  assert.deepEqual(photos.services_other, Array.from({ length: 8 }, () => ({ image: '', alt: '', focus: 'center' })))

  // Content as it was stored before these lists existed stays valid.
  const older = structuredClone(photos)
  for (const key of websiteOptionalFields('photos')) delete older[key]
  assert.deepEqual(validateWebsitePageContent('photos', older), older)
  assert.deepEqual(Object.keys(older).toSorted(), ['about', 'contact', 'home_cards', 'home_slides', 'materials', 'process', 'reviews', 'services'])
  // Some of them present, the others not.
  assert.notEqual(validateWebsitePageContent('photos', { ...older, services_more_3: several(2) }), null)

  const set = (change) => { const copy = structuredClone(photos); change(copy); return validateWebsitePageContent('photos', copy) }
  // Up to 15 more per service since W6 (16 pictures in all; 7 more before), up to 3 more per material (4 in all).
  assert.notEqual(set((p) => { p.services_more_1 = several(15) }), null)
  assert.equal(set((p) => { p.services_more_1 = several(16) }), null)
  assert.notEqual(set((p) => { p.materials_more_6 = several(3) }), null)
  assert.equal(set((p) => { p.materials_more_6 = several(4) }), null)
  // Six tiles each: there is no seventh list and none numbered 0.
  assert.equal(set((p) => { p.services_more_7 = [] }), null)
  assert.equal(set((p) => { p.materials_more_0 = [] }), null)
  // Every entry is checked like a photo spot.
  assert.equal(set((p) => { p.services_more_2 = [{ image: 'photo.jpg', alt: '', focus: 'center' }] }), null)
  assert.equal(set((p) => { p.services_more_2 = [{ image: id, alt: 'x', focus: 'middle' }] }), null)
  assert.equal(set((p) => { p.services_more_2 = [{ image: id, alt: 'x' }] }), null)
  assert.equal(set((p) => { p.services_more_2 = [{ image: id, alt: 'x', focus: 'center', caption: '' }] }), null)
  assert.equal(set((p) => { p.services_more_2 = [{ image: id, alt: 'x'.repeat(161), focus: 'center' }] }), null)
  assert.equal(set((p) => { p.services_more_2 = 'x' }), null)
  assert.equal(set((p) => { p.services_more_2 = null }), null)
  // The further services: always eight spots, used from the first.
  assert.notEqual(set((p) => { p.services_other[7] = picture('Site visit') }), null)
  assert.equal(set((p) => { p.services_other.pop() }), null)
  assert.equal(set((p) => { p.services_other.push({ image: '', alt: '', focus: 'center' }) }), null)
  assert.equal(set((p) => { p.services_other[0] = { image: 'x', alt: '', focus: 'center' } }), null)

  // The fullest document (every spot and every list full, every description at full length) fits the size limit.
  const fullest = structuredClone(photos)
  const long = 'x'.repeat(160)
  for (const [key, value] of Object.entries(fullest)) {
    if (key === 'home_video' || key === 'process_video') fullest[key] = [{ video: id, alt: long, caption: 'x'.repeat(60) }]
    else if (/_more|_group_/.test(key)) fullest[key] = Array.from({ length: websitePageSpecs.photos.fields[key][2] }, () => picture(long))
    else fullest[key] = value.map(() => ({ image: id, alt: long, focus: 'bottom' }))
  }
  assert.deepEqual(validateWebsitePageContent('photos', fullest), fullest)
  assert.ok(jsonbTextLength(fullest) < websitePageSpecs.photos.maxBytes)
  assert.equal(websitePageSpecs.photos.maxBytes, 98304)
})

test('W6: pictures of a material group, further pictures and a description of a further service', () => {
  const id = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  assert.deepEqual(websiteGroupPhotos, { groups: 6, max: 6 })
  assert.equal(websiteOtherServiceMore, 5)
  assert.equal(websiteOtherDescriptionMax, 300)
  assert.equal(websiteGroupPhotosField(0), 'materials_group_1')
  assert.equal(websiteGroupPhotosField(5), 'materials_group_6')
  assert.equal(websiteOtherServiceMoreField(0), 'services_other_more_1')
  assert.equal(websiteOtherServiceMoreField(7), 'services_other_more_8')
  const picture = (alt = 'Cabinet hinges in a row') => ({ image: id, alt, focus: 'center' })
  const several = (count) => Array.from({ length: count }, () => picture())

  // Photos: the built-in content has none; 0 to 6 per group, 0 to 5 per further service.
  const photos = structuredClone(builtInPageContent.photos)
  for (let index = 0; index < 6; index += 1) assert.deepEqual(photos[websiteGroupPhotosField(index)], [])
  for (let index = 0; index < 8; index += 1) assert.deepEqual(photos[websiteOtherServiceMoreField(index)], [])
  const setPhotos = (change) => { const copy = structuredClone(photos); change(copy); return validateWebsitePageContent('photos', copy) }
  assert.notEqual(setPhotos((p) => { p.materials_group_3 = several(6) }), null)
  assert.equal(setPhotos((p) => { p.materials_group_3 = several(7) }), null)
  assert.notEqual(setPhotos((p) => { p.services_other_more_8 = several(5) }), null)
  assert.equal(setPhotos((p) => { p.services_other_more_8 = several(6) }), null)
  assert.equal(setPhotos((p) => { p.materials_group_7 = [] }), null)
  assert.equal(setPhotos((p) => { p.materials_group_0 = [] }), null)
  assert.equal(setPhotos((p) => { p.services_other_more_9 = [] }), null)
  assert.equal(setPhotos((p) => { p.materials_group_1 = [{ image: 'x', alt: '', focus: 'center' }] }), null)
  assert.equal(setPhotos((p) => { p.services_other_more_1 = [{ video: id, alt: '', caption: '' }] }), null)
  assert.equal(setPhotos((p) => { p.materials_group_1 = null }), null)
  // Photos stored before W6 stay valid.
  const older = structuredClone(photos)
  for (let index = 0; index < 6; index += 1) delete older[websiteGroupPhotosField(index)]
  for (let index = 0; index < 8; index += 1) delete older[websiteOtherServiceMoreField(index)]
  assert.deepEqual(validateWebsitePageContent('photos', older), older)

  // Services: exactly eight descriptions, one line each, '' for none, at most 300 characters.
  const services = structuredClone(builtInPageContent.services)
  assert.deepEqual(services.other_descriptions, Array.from({ length: 8 }, () => ''))
  const olderServices = structuredClone(services)
  delete olderServices.other_descriptions
  assert.deepEqual(validateWebsitePageContent('services', olderServices), olderServices)
  const setServices = (change) => { const copy = structuredClone(services); change(copy); return validateWebsitePageContent('services', copy) }
  assert.notEqual(setServices((x) => { x.other_descriptions[0] = 'Layouts and 3D views before anything is built.' }), null)
  assert.notEqual(setServices((x) => { x.other_descriptions[7] = 'x'.repeat(300) }), null)
  assert.equal(setServices((x) => { x.other_descriptions[7] = 'x'.repeat(301) }), null)
  assert.equal(setServices((x) => { x.other_descriptions[1] = 'Two\nlines' }), null)
  assert.equal(setServices((x) => { x.other_descriptions[1] = ' edge' }), null)
  assert.equal(setServices((x) => { x.other_descriptions[1] = 'a <b> c' }), null)
  assert.equal(setServices((x) => { x.other_descriptions.pop() }), null)
  assert.equal(setServices((x) => { x.other_descriptions.push('') }), null)
  assert.equal(setServices((x) => { x.other_descriptions[2] = null }), null)
  assert.equal(setServices((x) => { x.other_descriptions = '' }), null)
})

test('W5: the chosen highlights of the first screen, a video behind Process, more team pictures', () => {
  const id = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  assert.deepEqual(websiteHighlightKinds, ['project', 'service'])
  assert.equal(websiteHighlightLimit, 3)
  assert.equal(websiteTeamMorePhotos, 7)

  // Home: content without highlights stays valid; none, one to three are fine.
  const home = structuredClone(builtInPageContent.home)
  assert.deepEqual(home.highlights, [])
  const older = structuredClone(home)
  delete older.highlights
  assert.deepEqual(validateWebsitePageContent('home', older), older)
  const setHome = (change) => { const copy = structuredClone(home); change(copy); return validateWebsitePageContent('home', copy) }
  assert.notEqual(setHome((h) => { h.highlights = [{ kind: 'project', ref: 'valle-verde-residence' }] }), null)
  assert.notEqual(setHome((h) => { h.highlights = [{ kind: 'service', ref: '3' }, { kind: 'project', ref: 'a' }, { kind: 'service', ref: '1' }] }), null)
  assert.equal(setHome((h) => { h.highlights = Array.from({ length: 4 }, () => ({ kind: 'service', ref: '1' })) }), null)
  assert.equal(setHome((h) => { h.highlights = [{ kind: 'card', ref: '1' }] }), null)
  assert.equal(setHome((h) => { h.highlights = [{ kind: 'project', ref: '' }] }), null)
  assert.equal(setHome((h) => { h.highlights = [{ kind: 'project', ref: 'x'.repeat(81) }] }), null)
  assert.equal(setHome((h) => { h.highlights = [{ kind: 'project', ref: 'a', title: 'b' }] }), null)
  assert.equal(setHome((h) => { h.highlights = [{ kind: 'project' }] }), null)
  assert.equal(setHome((h) => { h.highlights = [{ kind: 'project', ref: '<a>' }] }), null)

  // Photos: a video spot behind Process like the Home one; 0 to 7 more team pictures.
  const photos = structuredClone(builtInPageContent.photos)
  assert.deepEqual(photos.process_video, [{ video: '', alt: '', caption: '' }])
  assert.deepEqual(photos.about_team_more, [])
  const setPhotos = (change) => { const copy = structuredClone(photos); change(copy); return validateWebsitePageContent('photos', copy) }
  assert.notEqual(setPhotos((p) => { p.process_video = [{ video: id, alt: 'The team at work', caption: 'Kickoff day' }] }), null)
  assert.equal(setPhotos((p) => { p.process_video = [] }), null)
  assert.equal(setPhotos((p) => { p.process_video = [{ image: id, alt: '', focus: 'center' }] }), null)
  assert.equal(setPhotos((p) => { p.process_video[0].caption = 'x'.repeat(61) }), null)
  const picture = { image: id, alt: 'The team on site', focus: 'center' }
  assert.notEqual(setPhotos((p) => { p.about_team_more = Array.from({ length: 7 }, () => ({ ...picture })) }), null)
  assert.equal(setPhotos((p) => { p.about_team_more = Array.from({ length: 8 }, () => ({ ...picture })) }), null)
  assert.equal(setPhotos((p) => { p.about_team_more = [{ video: id, alt: '', caption: '' }] }), null)
})

test('W7: video reviews are optional; up to six, each an uploaded video with a name, a line under it and a line said in it', () => {
  const id = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  assert.equal(websiteReviewVideos, 6)
  assert.deepEqual(websitePageSpecs.photos.fields.reviews_videos, ['o', 0, 6, { video: ['i'], name: ['s', 1, 80], detail: ['s', 0, 80], quote: ['s', 0, 240] }])
  assert.deepEqual(builtInPageContent.photos.reviews_videos, [])
  const withVideos = (list) => validateWebsitePageContent('photos', { ...structuredClone(builtInPageContent.photos), reviews_videos: list })
  const one = { video: id, name: 'Sample Client', detail: 'Sample Studio', quote: 'It came out perfect.' }
  // Stored content without the field stays valid and is returned without it.
  const older = structuredClone(builtInPageContent.photos)
  delete older.reviews_videos
  assert.equal(Object.hasOwn(validateWebsitePageContent('photos', older), 'reviews_videos'), false)
  assert.deepEqual(withVideos([]).reviews_videos, [])
  assert.deepEqual(withVideos([one]).reviews_videos, [one])
  assert.deepEqual(withVideos([{ ...one, detail: '', quote: '' }]).reviews_videos, [{ ...one, detail: '', quote: '' }])
  assert.equal(withVideos(Array.from({ length: 6 }, () => one)).reviews_videos.length, 6)
  assert.deepEqual(withVideos([{ ...one, name: 'x'.repeat(80), detail: 'y'.repeat(80), quote: 'z'.repeat(240) }]).reviews_videos[0].quote.length, 240)
  for (const bad of [
    Array.from({ length: 7 }, () => one),
    [{ ...one, name: '' }],
    [{ ...one, name: 'x'.repeat(81) }],
    [{ ...one, detail: 'x'.repeat(81) }],
    [{ ...one, quote: 'x'.repeat(241) }],
    [{ ...one, quote: 'Two\nlines' }],
    [{ ...one, name: '<b>Name</b>' }],
    [{ ...one, video: 'clip.mp4' }],
    [{ ...one, video: id.toUpperCase() }],
    [{ video: id, name: 'Sample Client', detail: '' }],
    [{ ...one, alt: 'An extra key' }],
    [id],
    'not a list',
    null,
  ]) assert.equal(withVideos(bad), null, JSON.stringify(bad).slice(0, 80))
})

test('W8: a team event (title, text, up to 100 pictures) and the years of the Year in review are optional', () => {
  const id = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  assert.equal(websiteTeamEventPhotos, 100)
  assert.equal(websiteYearRecaps, 12)
  assert.deepEqual(websitePageSpecs.about.fields.team_event_title, ['s', 0, 80])
  assert.deepEqual(websitePageSpecs.about.fields.team_event_text, ['t', 0, 500])
  assert.deepEqual(websitePageSpecs.photos.fields.year_recaps, ['o', 0, 12, { year: ['s', 4, 4], text: ['t', 0, 600], video: ['i'] }])
  assert.deepEqual(websitePageSpecs.photos.fields.about_team_event.slice(0, 3), ['o', 0, 100])
  // The further team pictures keep their own limit.
  assert.equal(websiteTeamMorePhotos, 7)

  // About: built in empty; stored content without the two fields stays valid.
  const about = structuredClone(builtInPageContent.about)
  assert.deepEqual([about.team_event_title, about.team_event_text], ['', ''])
  const older = structuredClone(about)
  delete older.team_event_title
  delete older.team_event_text
  const kept = validateWebsitePageContent('about', older)
  assert.notEqual(kept, null)
  assert.equal(Object.hasOwn(kept, 'team_event_title'), false)
  const setAbout = (change) => { const copy = structuredClone(about); change(copy); return validateWebsitePageContent('about', copy) }
  assert.notEqual(setAbout((a) => { a.team_event_title = 'Team Building 2026'; a.team_event_text = 'A day together.\nThank you.' }), null)
  assert.equal(setAbout((a) => { a.team_event_title = 'x'.repeat(81) }), null)
  assert.equal(setAbout((a) => { a.team_event_title = 'Two\nlines' }), null)
  assert.equal(setAbout((a) => { a.team_event_text = 'x'.repeat(501) }), null)

  // Photos: built in empty; without the fields still valid.
  const photos = structuredClone(builtInPageContent.photos)
  assert.deepEqual([photos.about_team_event, photos.year_recaps], [[], []])
  const olderPhotos = structuredClone(photos)
  delete olderPhotos.about_team_event
  delete olderPhotos.year_recaps
  assert.equal(Object.hasOwn(validateWebsitePageContent('photos', olderPhotos), 'year_recaps'), false)
  const setPhotos = (change) => { const copy = structuredClone(photos); change(copy); return validateWebsitePageContent('photos', copy) }
  const picture = { image: id, alt: 'The team at a table', focus: 'center' }
  assert.notEqual(setPhotos((p) => { p.about_team_event = Array.from({ length: 100 }, () => ({ ...picture })) }), null)
  assert.equal(setPhotos((p) => { p.about_team_event = Array.from({ length: 101 }, () => ({ ...picture })) }), null)
  assert.equal(setPhotos((p) => { p.about_team_event = [{ video: id, alt: '', caption: '' }] }), null)
  const year = { year: '2025', text: 'Thank you.', video: id }
  assert.notEqual(setPhotos((p) => { p.year_recaps = [year, { year: '2024', text: '', video: '' }] }), null)
  assert.notEqual(setPhotos((p) => { p.year_recaps = Array.from({ length: 12 }, () => ({ ...year })) }), null)
  for (const bad of [
    Array.from({ length: 13 }, () => ({ ...year })),
    [{ ...year, year: '25' }],
    [{ ...year, year: '20255' }],
    [{ ...year, text: 'x'.repeat(601) }],
    [{ ...year, text: '<b>Thanks</b>' }],
    [{ ...year, video: 'recap.mp4' }],
    [{ year: '2025', text: '' }],
    [{ ...year, alt: 'An extra key' }],
    ['2025'],
    'not a list',
    null,
  ]) assert.equal(setPhotos((p) => { p.year_recaps = bad }), null, JSON.stringify(bad).slice(0, 80))

  // Everything full at once, descriptions at full length in plain letters, fits the limit.
  const long = 'x'.repeat(160)
  const fullest = structuredClone(photos)
  for (const [key, value] of Object.entries(fullest)) {
    const rule = websitePageSpecs.photos.fields[key]
    if (key === 'home_video' || key === 'process_video') fullest[key] = [{ video: id, alt: long, caption: 'x'.repeat(60) }]
    else if (key === 'reviews_videos') fullest[key] = Array.from({ length: rule[2] }, () => ({ video: id, name: 'x'.repeat(80), detail: 'x'.repeat(80), quote: 'x'.repeat(240) }))
    else if (key === 'year_recaps') fullest[key] = Array.from({ length: rule[2] }, () => ({ year: '2025', text: 'x'.repeat(600), video: id }))
    else fullest[key] = Array.from({ length: rule[1] === rule[2] ? value.length : rule[2] }, () => ({ image: id, alt: long, focus: 'bottom' }))
  }
  assert.deepEqual(validateWebsitePageContent('photos', fullest), fullest)
  assert.ok(jsonbTextLength(fullest) < websitePageSpecs.photos.maxBytes, String(jsonbTextLength(fullest)))
})
