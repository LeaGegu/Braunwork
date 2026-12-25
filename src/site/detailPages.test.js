import assert from 'node:assert/strict'
import test from 'node:test'
import { builtInPageContent } from '../data/sitePageContent.js'
import {
  countText, furtherHasPage, furtherSlugs, longestWord, tilePulls, photoShape, relatedProjects, sheetLayout, slugOf, slugsOf,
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

test('a photo shape comes from its size', () => {
  assert.equal(photoShape(2400, 1600), 'wide')
  assert.equal(photoShape(1600, 2400), 'tall')
  assert.equal(photoShape(1500, 1500), 'square')
  assert.equal(photoShape(1100, 1000), 'square')
  assert.equal(photoShape(1130, 1000), 'wide')
  assert.equal(photoShape(0, 100), null)
  assert.equal(photoShape(undefined, undefined), null)
})

test('the sheet gives wide photos a row and pairs the others', () => {
  assert.deepEqual(sheetLayout([]), [])
  assert.deepEqual(sheetLayout(['wide', 'tall', 'tall', 'wide', 'square']), [
    { kind: 'wide', side: 'l' },
    { kind: 'pair-a', side: 'r' },
    { kind: 'pair-b', side: 'r' },
    { kind: 'wide', side: 'l' },
    { kind: 'solo', side: 'r' },
  ])
  // An upright photo before a wide one stands on its own; unknown shapes
  // count as square.
  assert.deepEqual(sheetLayout(['tall', 'wide', null, undefined]), [
    { kind: 'solo', side: 'l' },
    { kind: 'wide', side: 'r' },
    { kind: 'pair-a', side: 'l' },
    { kind: 'pair-b', side: 'l' },
  ])
  // Every photo gets exactly one place.
  const shapes = ['tall', 'tall', 'tall', 'wide', 'wide', 'square', 'tall', 'square']
  assert.equal(sheetLayout(shapes).length, shapes.length)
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

test('a tile under a shorter one is pulled up by the room that one leaves', () => {
  const six = ['wide', 'tall', 'tall', 'tall', 'tall', 'wide']
  // Three columns: Modular Kitchen (wide) is half a column shorter than its row.
  assert.deepEqual(tilePulls(six, 3), [0, 0, 0, 0.5, 0, 0])
  // Two columns: the tile under the kitchen is pulled up, and so is the one under it.
  assert.deepEqual(tilePulls(six, 2), [0, 0, 0.5, 0, 0.5, 0])
  // A square photo leaves a quarter; a row of the same shape leaves nothing.
  assert.deepEqual(tilePulls(['square', 'tall', 'tall', 'tall'], 3), [0, 0, 0, 0.25])
  assert.deepEqual(tilePulls(['wide', 'wide', 'wide', 'tall', 'tall', 'tall'], 3), [0, 0, 0, 0, 0, 0])
  // Unknown shapes count as upright; one column moves nothing.
  assert.deepEqual(tilePulls([undefined, null, 'tall', 'wide'], 3), [0, 0, 0, 0])
  assert.deepEqual(tilePulls(six, 1), [0, 0, 0, 0, 0, 0])
})
