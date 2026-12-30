import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { websiteDocuments, websiteSectionPhotoFields, websiteSectionTabs } from './websiteManagement.js'
import {
  blockOfField,
  blockOfSpot,
  blockPhotoStrip,
  blockSpots,
  clipHighlight,
  clipsBlock,
  galleryBlock,
  yearsBlock,
  entryHighlight,
  entrySnippet,
  entryTitle,
  fieldNotes,
  firstBlockKey,
  overviewFocus,
  pairedListField,
  pairedPhotoField,
  sameContent,
  sectionBlocks,
  sectionPhotoCounts,
  spotCount,
  spotHighlight,
  spotLimitsOf,
  spotStatus,
  textRole,
  websiteOverviewOrder,
  websiteProjectFedTabs,
  websiteRetiredFields,
  websiteSectionGuide,
} from './websiteSections.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('every section tab has a guide, in the overview in website order with Projects and the Build Journey in their place', () => {
  assert.deepEqual(Object.keys(websiteSectionGuide), websiteSectionTabs)
  assert.deepEqual(websiteOverviewOrder.filter((key) => !(key in websiteProjectFedTabs)), websiteSectionTabs)
  assert.equal(websiteOverviewOrder.indexOf('projects'), websiteOverviewOrder.indexOf('process') + 1)
  assert.equal(websiteOverviewOrder.indexOf('journey'), websiteOverviewOrder.indexOf('projects') + 1)
  assert.deepEqual(websiteProjectFedTabs, { projects: 'Projects', journey: 'Build Journey' })
})

test('every field of a section belongs to exactly one part, except the retired ones', () => {
  assert.deepEqual(websiteRetiredFields, { home: ['cards'] })
  for (const section of websiteSectionTabs) {
    const retired = websiteRetiredFields[section] ?? []
    const fieldKeys = websiteDocuments[section].fields.map((field) => field.key).filter((key) => !retired.includes(key))
    const listed = sectionBlocks(section).flatMap((block) => block.fields)
    assert.deepEqual([...listed].sort(), [...fieldKeys].sort(), section)
    assert.equal(new Set(listed).size, listed.length, `${section}: a field is listed twice`)
  }
})

test('every photo spot of a section belongs to exactly one part', () => {
  for (const section of websiteSectionTabs) {
    const expected = (websiteSectionPhotoFields[section] ?? []).flatMap((key) => {
      const count = websitePageSpecs.photos.fields[key][1]
      return Array.from({ length: count }, (_, index) => `${key}:${index}`)
    })
    const listed = sectionBlocks(section).flatMap((block) => (block.photos ?? []).flatMap((photo) => {
      const count = websitePageSpecs.photos.fields[photo.field][1]
      return (photo.spots ?? Array.from({ length: count }, (_, index) => index)).map((index) => `${photo.field}:${index}`)
    }))
    assert.deepEqual([...listed].sort(), [...expected].sort(), section)
  }
})

// The public sections' code: the pages and the parts they share.
const sources = ['pages', 'components', 'site'].flatMap((folder) => fs.readdirSync(path.join(root, folder))
  .filter((name) => name.endsWith('.jsx'))
  .map((name) => fs.readFileSync(path.join(root, folder, name), 'utf8'))).join('\n')

// Every class or id a selector names exists in the public sections' code.
function assertInSources(selector, label) {
  for (const name of selector.match(/[.#][a-z][a-z0-9-]*/g) ?? []) {
    const word = name.slice(1)
    // A numbered class (bw-tile-3) is built from the entry's position.
    const numbered = /-\d+$/.test(word) && sources.includes(`${word.replace(/\d+$/, '')}\${index + 1}`)
    assert.ok(numbered || sources.includes(name.startsWith('#') ? `id="${word}"` : word), `${label}: ${name} not found`)
  }
}

test('every part has a name, a place on the page and an outline target in the public section', () => {
  for (const section of websiteSectionTabs) {
    const keys = new Set()
    for (const block of sectionBlocks(section)) {
      assert.ok(block.title.length > 3 && block.where.length > 10, `${section}.${block.key}`)
      assert.ok(!keys.has(block.key), `${section}: part ${block.key} twice`)
      keys.add(block.key)
      // Words that would read as "edited" on an untouched form are avoided.
      assert.ok(!/changed/i.test(`${block.title} ${block.where}`), `${section}.${block.key}`)
      assertInSources(block.highlight, `${section}.${block.key}`)
    }
  }
})

test('lists paired with photos have one photo per entry', () => {
  for (const section of websiteSectionTabs) {
    for (const [list, photos] of Object.entries(websiteSectionGuide[section].listPhotos ?? {})) {
      const rule = websitePageSpecs[section].fields[list]
      assert.equal(rule[1], rule[2], `${section}.${list} must have a fixed length`)
      assert.equal(rule[1], websitePageSpecs.photos.fields[photos][1], `${section}.${list}`)
      assert.equal(blockOfField(section, list), sectionBlocks(section).find((block) => block.photos?.some((photo) => photo.field === photos)).key)
    }
  }
})

test('finding the part of a field, a photo and the photos shown small', () => {
  assert.equal(firstBlockKey('home'), 'hero')
  assert.equal(blockOfField('home', 'hero_title'), 'hero')
  assert.equal(blockOfField('home', 'highlights.1.ref'), 'highlights')
  assert.equal(blockOfField('home', 'cards.1.title'), null)
  assert.equal(blockOfSpot('process', 'process_video', 0), 'opening')
  assert.equal(blockOfSpot('process', 'process', 0), 'opening')
  assert.equal(blockOfField('about', 'core_values.0.internal'), 'values')
  assert.equal(blockOfSpot('about', 'about', 3), 'team')
  assert.equal(blockOfSpot('home', 'home_video', 0), 'hero')
  assert.equal(pairedPhotoField('services', 'products'), 'services')
  assert.equal(pairedPhotoField('services', 'intro'), null)
  const tiles = sectionBlocks('services').find((block) => block.key === 'tiles')
  assert.deepEqual(blockPhotoStrip('services', tiles), [])
  const hero = sectionBlocks('home').find((block) => block.key === 'hero')
  assert.deepEqual(blockPhotoStrip('home', hero), [{ field: 'home_video' }])
  assert.deepEqual(sectionBlocks('nothing'), [])
  assert.equal(firstBlockKey('overview'), null)
})

test('the overview cards, entries and photo spots point at places that exist in the public sections', () => {
  assert.deepEqual(Object.keys(overviewFocus), websiteSectionTabs)
  for (const [section, selector] of Object.entries(overviewFocus)) assertInSources(selector, `overview ${section}`)
  for (const section of websiteSectionTabs) {
    for (const block of sectionBlocks(section)) {
      for (const key of block.fields) assertInSources(entryHighlight(section, key, 0, [{}]) ?? '', `${section}.${key}`)
    }
    for (const field of websiteSectionPhotoFields[section] ?? []) {
      for (let index = 0; index < spotCount(field); index += 1) {
        const selector = spotHighlight(field, index)
        assert.ok(selector, `${field}:${index} has a place`)
        assertInSources(selector, `${field}:${index}`)
      }
    }
  }
})

test('the place of an entry counts only the entries visitors see', () => {
  const items = [{ title: 'a' }, { title: 'b', hidden: true }, { title: 'c' }]
  assert.equal(entryHighlight('services', 'products', 0, items), '.bw-tile-1')
  assert.equal(entryHighlight('services', 'products', 2, items), '.bw-tile-2')
  // A hidden entry and a list without places of its own point at their part.
  assert.equal(entryHighlight('services', 'products', 1, items), '.bw-mosaic')
  assert.equal(entryHighlight('home', 'slides', 2, items), '.bw-hero')
  // The written reviews come after the video reviews in the same row.
  assert.equal(entryHighlight('reviews', 'reviews', 3, items), '.bw-rev-row > :nth-child(3 of blockquote:not(.mn27))')
  assert.equal(entryHighlight('reviews', 'mentions', 2, items), '.bw-rev-row > :nth-child(2 of .mn27)')
  assert.equal(spotHighlight('about', 3), '.bw-team-photo')
  assert.equal(spotHighlight('nothing', 0), null)
})

test('field notes name only fields that exist', () => {
  for (const [section, notes] of Object.entries(fieldNotes)) {
    const keys = websiteDocuments[section].fields.map((field) => field.key)
    for (const [key, note] of Object.entries(notes)) {
      assert.ok(keys.includes(key), `${section}.${key}`)
      assert.ok(note.length > 3 && note.length <= 60, `${section}.${key}: short note`)
    }
  }
})

test('photo spots: status, counts and the spots of a part', () => {
  assert.equal(spotStatus('home_slides', { image: '' }, true), 'sample')
  assert.equal(spotStatus('about', { image: '' }, false), 'empty')
  assert.equal(spotStatus('about', { image: '11111111-1111-4111-8111-111111111111' }, false), 'uploaded')
  assert.equal(spotStatus('home_video', { video: '' }, true), 'empty')
  assert.equal(spotStatus('home_video', { video: '11111111-1111-4111-8111-111111111111' }, false), 'uploaded')
  assert.equal(spotStatus('process_video', { video: '' }, true), 'empty')
  assert.equal(spotStatus('process_video', { video: '11111111-1111-4111-8111-111111111111' }, false), 'uploaded')
  assert.deepEqual(sectionPhotoCounts('process', { process_video: [{ video: '11111111-1111-4111-8111-111111111111' }] }, () => true), { photos: 1, sample: 1, empty: 0, video: true })
  const onlyTeamEmpty = (field, index) => !(field === 'about' && index === 3)
  assert.deepEqual(sectionPhotoCounts('about', {}, onlyTeamEmpty), { photos: 4, sample: 3, empty: 1, video: false })
  const home = { home_slides: [{ image: '11111111-1111-4111-8111-111111111111' }], home_video: [{ video: '22222222-2222-4222-8222-222222222222' }] }
  // The Home cards are no longer shown, so their three spots are not counted.
  assert.deepEqual(sectionPhotoCounts('home', home, () => true), { photos: 4, sample: 3, empty: 0, video: true })
  assert.deepEqual(sectionPhotoCounts('footer', {}, () => true), { photos: 0, sample: 0, empty: 0, video: false })
  const team = sectionBlocks('about').find((block) => block.key === 'team')
  assert.deepEqual(blockSpots('about', team), [{ field: 'about', index: 3 }])
  const hero = sectionBlocks('home').find((block) => block.key === 'hero')
  assert.deepEqual(blockSpots('home', hero), [{ field: 'home_video', index: 0 }])
  const tiles = sectionBlocks('services').find((block) => block.key === 'tiles')
  assert.deepEqual(blockSpots('services', tiles), [])
  assert.equal(pairedListField('services', 'services'), 'products')
  assert.equal(pairedListField('about', 'about'), null)
})

test('how a text looks on its card, and how entries are named', () => {
  assert.equal(textRole('cta_primary'), 'button')
  assert.equal(textRole('heading_accent'), 'accent')
  assert.equal(textRole('hero_kicker'), 'kicker')
  assert.equal(textRole('vision_label'), 'kicker')
  assert.equal(textRole('hero_title'), 'heading')
  assert.equal(textRole('company_name'), 'heading')
  assert.equal(textRole('intro'), 'text')
  const products = websiteDocuments.services.fields.find((field) => field.key === 'products')
  const first = products.fields.find((sub) => ['text', 'paragraph', 'multiline'].includes(sub.input))
  assert.equal(entryTitle('services', 'products', { [first.key]: '  Kitchen   cabinets ' }), 'Kitchen cabinets')
  assert.equal(entryTitle('services', 'products', { [first.key]: 'x'.repeat(60) }).length, 48)
  assert.equal(entryTitle('nothing', 'nothing', {}), '')
  assert.equal(entrySnippet('nothing', 'nothing', {}), '')
})

test('same content ignores the order of keys, not the order of entries', () => {
  assert.ok(sameContent({ a: 1, b: [{ x: 1, y: 2 }] }, { b: [{ y: 2, x: 1 }], a: 1 }))
  assert.ok(!sameContent({ b: [1, 2] }, { b: [2, 1] }))
  assert.ok(!sameContent({ a: '1' }, { a: 1 }))
})

test('the further services have one photo spot per name; further pictures are not spots', () => {
  assert.equal(spotCount('services_other'), 8)
  assert.equal(spotCount('services_more_1'), 0)
  assert.deepEqual(spotLimitsOf({ services: { other_services: ['Interior design', 'Renovation', 'Fit-out'] } }), { services_other: 3 })
  assert.deepEqual(spotLimitsOf({ services: { other_services: Array.from({ length: 12 }, (_, index) => `Service ${index}`) } }), { services_other: 8 })
  for (const content of [undefined, null, {}, { services: {} }, { services: { other_services: 'x' } }]) {
    assert.deepEqual(spotLimitsOf(content), { services_other: 0 })
  }
  const other = sectionBlocks('services').find((block) => block.key === 'other')
  assert.deepEqual(blockPhotoStrip('services', other), [{ field: 'services_other' }])
  assert.deepEqual(blockSpots('services', other, { services_other: 2 }), [{ field: 'services_other', index: 0 }, { field: 'services_other', index: 1 }])
  assert.equal(blockSpots('services', other).length, 8)
  assert.deepEqual(blockSpots('services', other, { services_other: 0 }), [])
  assert.equal(blockOfSpot('services', 'services_other', 1), 'other')
  assert.equal(spotHighlight('services_other', 2), '.bw-tile-other .sa27:nth-child(3)')
  // Counted: the six tiles and one spot per further service; never the further pictures.
  const id = '11111111-1111-4111-8111-111111111111'
  const photos = {
    services: [{ image: id }],
    services_more_1: [{ image: id }, { image: id }],
    services_other: [{ image: '' }, { image: id }],
  }
  assert.deepEqual(sectionPhotoCounts('services', photos, () => true, { services_other: 4 }), { photos: 10, sample: 8, empty: 0, video: false })
  assert.deepEqual(sectionPhotoCounts('services', photos, () => true), { photos: 14, sample: 12, empty: 0, video: false })
  assert.deepEqual(sectionPhotoCounts('materials', { materials_more_2: [{ image: id }] }, () => true), { photos: 6, sample: 6, empty: 0, video: false })
})

test('W7: the Reviews tab has a part for the video reviews, between the heading and the written reviews', () => {
  assert.deepEqual(sectionBlocks('reviews').map((block) => block.key), ['opening', 'videos', 'reviews', 'mentions'])
  const block = clipsBlock('reviews', 'reviews_videos')
  assert.deepEqual([block.key, block.title, block.fields.length, block.highlight], ['videos', 'Video reviews', 0, '.bw-rev-row'])
  assert.equal(clipsBlock('reviews', 'reviews'), null)
  assert.equal(clipsBlock('home', 'reviews_videos'), null)
  // Every list a part edits this way is a Photos list of that section.
  for (const section of websiteSectionTabs) {
    for (const part of sectionBlocks(section).filter((entry) => entry.clips)) {
      assert.equal(websiteSectionPhotoFields[section].includes(part.clips), true, part.clips)
      assert.deepEqual(websitePageSpecs.photos.fields[part.clips].slice(0, 3), ['o', 0, 6])
    }
  }
  assert.equal(clipHighlight(0), '.bw-rev-row > :nth-child(1 of figure)')
  assert.equal(clipHighlight(2), '.bw-rev-row > :nth-child(3 of figure)')
  // Video reviews are not photo spots: the counts of the section are unchanged.
  assert.equal(spotCount('reviews_videos'), 0)
  const counts = sectionPhotoCounts('reviews', { reviews: [{ image: '', alt: '', focus: 'center' }], reviews_videos: [{ video: 'x', name: 'A', detail: '', quote: '' }] }, () => true)
  assert.deepEqual(counts, { photos: 1, sample: 1, empty: 0, video: false })
})

test('W8: the About tab has a part for the team event and one for the Year in review', () => {
  assert.deepEqual(sectionBlocks('about').map((block) => block.key), ['opening', 'photos', 'vision', 'values', 'team', 'event', 'years'])
  const event = galleryBlock('about', 'about_team_event')
  assert.deepEqual([event.key, event.title, event.fields], ['event', 'Team event', ['team_event_title', 'team_event_text']])
  const years = yearsBlock('about', 'year_recaps')
  assert.deepEqual([years.key, years.title, years.fields.length], ['years', 'Year in review', 0])
  assert.equal(galleryBlock('about', 'about_team_more'), null)
  assert.equal(yearsBlock('reviews', 'year_recaps'), null)
  assert.equal(blockOfField('about', 'team_event_text'), 'event')
  // Every list a part edits this way is a Photos list of that section.
  for (const section of websiteSectionTabs) {
    for (const part of sectionBlocks(section)) {
      for (const key of [part.gallery, part.years].filter(Boolean)) {
        assert.equal(websiteSectionPhotoFields[section].includes(key), true, key)
        assert.equal(websitePageSpecs.photos.fields[key][1], 0, key)
      }
    }
  }
  // Neither is a photo spot of the layout: the section's counts are unchanged.
  assert.equal(spotCount('about_team_event'), 0)
  assert.equal(spotCount('year_recaps'), 0)
  const spot = { image: '', alt: '', focus: 'center' }
  const counts = sectionPhotoCounts('about', { about: [spot, spot, spot, spot], about_team_event: [{ image: 'x', alt: 'A', focus: 'center' }], year_recaps: [{ video: 'x', year: '2025', text: '' }] }, () => true)
  assert.deepEqual(counts, { photos: 4, sample: 4, empty: 0, video: false })
})
