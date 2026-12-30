import assert from 'node:assert/strict'
import test from 'node:test'
import { builtInPageContent } from '../data/sitePageContent.js'
import {
  cardColumns, countText, denseRowRule, furtherHasPage, furtherSlugs, longestWord, lookPick, photoRows, rowRule, slugOf, slugsOf,
} from './detailPages.js'

test('a title becomes an address part', () => {
  assert.equal(slugOf('Modular Kitchen'), 'modular-kitchen')
  assert.equal(slugOf('Official / Store Installations'), 'official-store-installations')
  assert.equal(slugOf('Hardware & Accessories'), 'hardware-and-accessories')
  assert.equal(slugOf('  Café   Fit-out  '), 'cafe-fit-out')
  assert.equal(slugOf('2D & 3D'), '2d-and-3d')
  assert.equal(slugOf(''), '')
  assert.equal(slugOf(null), '')
})

test('address parts are unique and never empty', () => {
  assert.deepEqual(slugsOf(['Closet', 'Closet', '', 'Closet']), ['closet', 'closet-2', 'item-3', 'closet-3'])
  const { services, materials } = builtInPageContent
  const serviceSlugs = slugsOf(services.products.map((product) => product.title))
  assert.equal(new Set(serviceSlugs).size, services.products.length)
  assert.ok(serviceSlugs.every((slug) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)))
  const groupSlugs = slugsOf(materials.categories.map((category) => category.title))
  assert.equal(new Set(groupSlugs).size, materials.categories.length)
})

test('a further service gets an address after the six services, all different', () => {
  const products = ['Modular Kitchen', 'Interior Design']
  assert.deepEqual(furtherSlugs(products, ['Interior Design', 'Renovation', 'Renovation']), ['interior-design-2', 'renovation', 'renovation-2'])
  assert.deepEqual(furtherSlugs(products, []), [])
  assert.deepEqual(furtherSlugs(products, undefined), [])
  assert.deepEqual(furtherSlugs(undefined, ['Renovation']), ['renovation'])
  // The six services keep the addresses they have on their own.
  const { services } = builtInPageContent
  const titles = services.products.map((product) => product.title)
  const all = slugsOf([...titles, ...services.other_services])
  assert.deepEqual(all.slice(0, titles.length), slugsOf(titles))
  assert.deepEqual(all.slice(titles.length), furtherSlugs(titles, services.other_services))
  assert.equal(new Set(all).size, all.length)
})

test('a further service has a page once it has a description or further pictures', () => {
  assert.equal(furtherHasPage('', 0), false)
  assert.equal(furtherHasPage(undefined, 0), false)
  assert.equal(furtherHasPage(null, undefined), false)
  assert.equal(furtherHasPage('  ', 0), false)
  assert.equal(furtherHasPage('Walls, ceilings and floors.', 0), true)
  assert.equal(furtherHasPage('', 1), true)
  assert.equal(furtherHasPage('', 5), true)
  assert.equal(furtherHasPage('', -1), false)
  // The built-in content: no further service has a page.
  const { services } = builtInPageContent
  assert.ok(services.other_descriptions.every((description) => !furtherHasPage(description, 0)))
})

test('photos are grouped, in order, into rows that fill the width', () => {
  assert.deepEqual(photoRows([], 1000, { target: 300 }), [])
  assert.deepEqual(photoRows([1.5], 0, { target: 300 }), [])
  // Six 3:2 photos, about three per row on a wide screen.
  const six = photoRows([1.5, 1.5, 1.5, 1.5, 1.5, 1.5], 1200, { target: 1200 / 2.9, gap: 16, max: 3 })
  assert.deepEqual(six.map((row) => row.items), [[0, 1], [2, 3], [4, 5]])
  assert.equal(six[0].height, Math.round(((1200 - 16) / 3) * 10) / 10)
  // Every photo once, in its order, and no row above the limit.
  const mixed = [1.5, 0.75, 0.58, 0.77, 1, 1.33, 2.39, 0.67, 1.24, 0.8]
  const rows = photoRows(mixed, 1240, { target: 1240 / 2.9, gap: 16, max: 3 })
  assert.deepEqual(rows.flatMap((row) => row.items), mixed.map((_, index) => index))
  assert.ok(rows.every((row) => row.items.length >= 1 && row.items.length <= 3))
  // The rows stay near the target, the last one too.
  assert.ok(rows.every((row) => row.height > 1240 / 2.9 * 0.6 && row.height < 1240 / 2.9 * 1.5), JSON.stringify(rows))
  // Each row fills the width: its photos at its height plus the gaps.
  for (const row of rows) {
    const used = row.items.reduce((total, index) => total + mixed[index] * row.height, 0) + 16 * (row.items.length - 1)
    assert.ok(Math.abs(used - 1240) < row.items.length, `${used}`)
  }
  // On a phone: a wide photo alone, two upright ones side by side, and an
  // upright one left over beside its neighbour rather than alone and very tall.
  const phone = photoRows([1.5, 0.75, 0.75, 1.33, 0.67], 350, { target: 350 / 1.45, gap: 8, max: 2 })
  assert.deepEqual(phone.map((row) => row.items), [[0], [1, 2], [3, 4]])
  // A photo that would be a sliver beside another stands alone instead.
  const kept = photoRows([1.5, 0.75, 0.75, 1.33, 0.67], 350, { target: 350 / 1.45, gap: 8, max: 2, narrow: 140 })
  assert.deepEqual(kept.map((row) => row.items), [[0], [1, 2], [3], [4]])
  // Unknown ratios count as square.
  assert.deepEqual(photoRows([undefined, null, Number.NaN], 900, { target: 450, max: 2 }).flatMap((row) => row.items), [0, 1, 2])
})

test('the row rule follows the width of the column', () => {
  assert.deepEqual(rowRule(1240), { target: 1240 / 2.9, gap: 16, max: 3, narrow: 1240 * 0.15 })
  assert.deepEqual(rowRule(700), { target: 700 / 2.1, gap: 14, max: 3, narrow: 700 * 0.22 })
  assert.deepEqual(rowRule(350), { target: 350 / 1.45, gap: 8, max: 2, narrow: 350 * 0.4 })
})

test('a count names its word once or in the plural', () => {
  assert.equal(countText(1, 'photograph'), '1 photograph')
  assert.equal(countText(8, 'photograph'), '8 photographs')
  assert.equal(countText(0, 'option'), '0 options')
  assert.equal(countText(undefined, 'option'), '0 options')
})

test('a title names the length of its longest word', () => {
  assert.equal(longestWord('Entertainment Cabinet'), 13)
  assert.equal(longestWord('Official / Store Installations'), 13)
  assert.equal(longestWord('  Closet '), 6)
  assert.equal(longestWord(''), 1)
  assert.equal(longestWord(undefined), 1)
})

test('the band of the next service shows two or three large photos in their order', () => {
  // Three uprights fit; a third that would make the row low is passed over
  // for a later one that fits.
  assert.deepEqual(lookPick([0.75, 0.75, 0.8], 842), [0, 1, 2])
  assert.deepEqual(lookPick([0.75, 1.333, 0.667], 842), [0, 1])
  assert.deepEqual(lookPick([0.75, 1.333, 0.667, 0.5], 842), [0, 1, 3])
  // Two wide photos: a later upright one joins the first instead.
  assert.deepEqual(lookPick([1.5, 1.5, 0.75], 842), [0, 2])
  assert.deepEqual(lookPick([1.5, 1.5, 1.5, 1.5, 0.8, 1.5], 842), [0, 4])
  // None fits: the first two, unless they would be a thin strip.
  assert.deepEqual(lookPick([1.5, 1.5, 1.5], 842), [0, 1])
  assert.deepEqual(lookPick([2.4, 2.4], 842), [0])
  // Fewer photos: what there is.
  assert.deepEqual(lookPick([0.8, 1], 842), [0, 1])
  assert.deepEqual(lookPick([1.5], 842), [0])
  // Nothing to show, no width yet, a photo without a shape.
  assert.deepEqual(lookPick([], 842), [])
  assert.deepEqual(lookPick([1.2, 0.8], 0), [0])
  assert.deepEqual(lookPick([null, 1.2], 842), [1])
})

test('picture cards: large enough to see, in even rows', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 14, 15].map(cardColumns), [0, 3, 3, 3, 4, 3, 3, 4, 4, 5, 7, 7, 7])
})

test('W8: a large set stands smaller: three landscape photos to a row on a wide screen and a tablet, two on a phone', () => {
  const landscape = Array.from({ length: 12 }, () => 1.5)
  const perRow = (width) => photoRows(landscape, width, denseRowRule(width)).map((row) => row.items.length).join(',')
  assert.equal(perRow(1280), '3,3,3,3')
  assert.equal(perRow(700), '3,3,3,3')
  assert.equal(perRow(350), '2,2,2,2,2,2')
  // The ordinary rule would give two to a row on a wide screen: twice the length.
  assert.equal(photoRows(landscape, 1280, rowRule(1280)).length, 6)
  // Ninety-five of them: 31 rows (two of them with four photos) where the ordinary rule needs 47.
  const many = Array.from({ length: 95 }, () => 1.5)
  assert.equal(photoRows(many, 1280, denseRowRule(1280)).length, 31)
  assert.equal(photoRows(many, 1280, rowRule(1280)).length, 47)
  // Every row fills the column; upright photos may stand four to a row.
  for (const row of photoRows(many, 1280, denseRowRule(1280))) assert.ok(row.height > 200 && row.height < 430, String(row.height))
  assert.equal(photoRows([0.67, 0.67, 0.67, 0.67], 1280, denseRowRule(1280)).length, 1)
})
