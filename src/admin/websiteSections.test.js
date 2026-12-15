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
  firstBlockKey,
  pairedPhotoField,
  sectionBlocks,
  websiteOverviewOrder,
  websiteSectionGuide,
} from './websiteSections.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('every section tab has a guide, in the overview in website order with Projects in its place', () => {
  assert.deepEqual(Object.keys(websiteSectionGuide), websiteSectionTabs)
  assert.deepEqual(websiteOverviewOrder.filter((key) => key !== 'projects'), websiteSectionTabs)
  assert.equal(websiteOverviewOrder.indexOf('projects'), websiteOverviewOrder.indexOf('process') + 1)
})

test('every field of a section belongs to exactly one part', () => {
  for (const section of websiteSectionTabs) {
    const fieldKeys = websiteDocuments[section].fields.map((field) => field.key)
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

test('every part has a name, a place on the page and an outline target in the public section', () => {
  const sources = ['pages', 'components'].flatMap((folder) => fs.readdirSync(path.join(root, folder))
    .filter((name) => name.endsWith('.jsx'))
    .map((name) => fs.readFileSync(path.join(root, folder, name), 'utf8'))).join('\n')
  for (const section of websiteSectionTabs) {
    const keys = new Set()
    for (const block of sectionBlocks(section)) {
      assert.ok(block.title.length > 3 && block.where.length > 10, `${section}.${block.key}`)
      assert.ok(!keys.has(block.key), `${section}: part ${block.key} twice`)
      keys.add(block.key)
      // Words that would read as "edited" on an untouched form are avoided.
      assert.ok(!/changed/i.test(`${block.title} ${block.where}`), `${section}.${block.key}`)
      for (const name of block.highlight.match(/[.#][a-z][a-z0-9-]*/g)) {
        const word = name.slice(1)
        assert.ok(sources.includes(name.startsWith('#') ? `id="${word}"` : word), `${section}.${block.key}: ${name} not found`)
      }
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
  assert.equal(blockOfField('home', 'cards.1.title'), 'cards')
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
