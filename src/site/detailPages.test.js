import assert from 'node:assert/strict'
import test from 'node:test'
import { builtInPageContent } from '../data/sitePageContent.js'
import {
  countText, furtherHasPage, furtherSlugs, longestWord, photoRows, relatedProjects, rowRule, slugOf, slugsOf,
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

const projects = [
  { slug: 'a', title: 'Alpha Residence', category: 'modular_cabinetry', summary: 'Kitchen cabinetry for a house. A long island under a dark veined stone top.' },
  { slug: 'b', title: 'Beta Walk-in Closet', category: 'modular_cabinetry', summary: 'Wardrobes behind glass doors.' },
  { slug: 'c', title: 'Gamma Residence', category: 'modular_cabinetry', summary: 'A bathroom vanity with a black stone top and an undermount basin.' },
  { slug: 'd', title: 'Delta Living Room', category: 'modular_cabinetry', summary: 'A long, low media console beneath the screen.' },
  { slug: 'e', title: 'Epsilon Store', category: 'commercial_installation', summary: 'Store fit-out with lit shelving.' },
  { slug: 'f', title: 'Zeta Kitchen', category: 'modular_cabinetry', summary: 'White shaker-style cabinets.' },
]

test('a service lists the projects whose words match it', () => {
  const slugs = (title) => relatedProjects(title, projects).map((project) => project.slug)
  assert.deepEqual(slugs('Modular Kitchen'), ['a', 'f'])
  assert.deepEqual(slugs('Closet'), ['b'])
  assert.deepEqual(slugs('Vanity'), ['c'])
  assert.deepEqual(slugs('Entertainment Cabinet'), ['d'])
  assert.deepEqual(slugs('Countertops'), ['a', 'c'])
  assert.deepEqual(slugs('Official / Store Installations'), ['e'])
  // A title that matches no topic lists nothing; so does a missing list.
  assert.deepEqual(slugs('2D & 3D Design Layout and Visualization'), [])
  assert.deepEqual(relatedProjects('Closet', null), [])
  assert.deepEqual(relatedProjects('Modular Kitchen', projects, 1).map((project) => project.slug), ['a'])
})

test('every built-in service has a topic of related projects', () => {
  const kinds = [...projects, { slug: 'g', title: 'X', category: 'x', summary: 'kitchen closet vanity media wall stone top' }]
  for (const product of builtInPageContent.services.products) {
    assert.ok(relatedProjects(product.title, kinds).length > 0, product.title)
  }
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
