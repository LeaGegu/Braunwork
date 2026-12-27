import assert from 'node:assert/strict'
import test from 'node:test'
import {
  moveInOrder,
  orderFacts,
  orderHasRoom,
  orderLists,
  orderSummary,
  placeInOrder,
  sameOrder,
  takeFromOrder,
} from './projectOrder.js'

const projects = [
  { slug: 'newest', title: 'Newest Cafe', categoryLabel: 'Commercial Fit-out', location: 'Makati City' },
  { slug: 'second', title: 'Second Residence', categoryLabel: 'Modular Cabinetry', location: 'Pasig City' },
  { slug: 'oldest', title: 'Oldest Residence', categoryLabel: '', location: '' },
]
const slugsOf = (list) => list.map((project) => project.slug)

test('the two lists: placed projects in their order, the others newest first', () => {
  const lists = orderLists(projects, ['oldest', 'gone'])
  assert.deepEqual(slugsOf(lists.first), ['oldest'])
  assert.deepEqual(slugsOf(lists.rest), ['newest', 'second'])
  assert.equal(lists.restTotal, 2)
})

test('the search narrows only the other projects, by every word, in title, category and place', () => {
  assert.deepEqual(slugsOf(orderLists(projects, ['oldest'], 'residence').rest), ['second'])
  assert.deepEqual(slugsOf(orderLists(projects, [], 'RESIDENCE pasig').rest), ['second'])
  assert.deepEqual(slugsOf(orderLists(projects, [], 'makati fit-out').rest), ['newest'])
  assert.deepEqual(slugsOf(orderLists(projects, [], '   ').rest), ['newest', 'second', 'oldest'])
  const none = orderLists(projects, ['oldest'], 'nothing like it')
  assert.deepEqual(none.rest, [])
  assert.equal(none.restTotal, 2)
  assert.deepEqual(slugsOf(none.first), ['oldest'])
})

test('placing, taking away and moving never change the list they were given', () => {
  const slugs = ['a', 'b', 'c']
  assert.deepEqual(placeInOrder(slugs, 'd'), ['a', 'b', 'c', 'd'])
  assert.deepEqual(placeInOrder(slugs, 'd', { atFront: true }), ['d', 'a', 'b', 'c'])
  assert.equal(placeInOrder(slugs, 'b'), slugs, 'already placed')
  assert.deepEqual(takeFromOrder(slugs, 'b'), ['a', 'c'])
  assert.equal(takeFromOrder(slugs, 'x'), slugs)
  assert.deepEqual(moveInOrder(slugs, 'b', -1), ['b', 'a', 'c'])
  assert.deepEqual(moveInOrder(slugs, 'b', 1), ['a', 'c', 'b'])
  assert.equal(moveInOrder(slugs, 'a', -1), slugs, 'the first cannot go earlier')
  assert.equal(moveInOrder(slugs, 'c', 1), slugs, 'the last cannot go later')
  assert.equal(moveInOrder(slugs, 'x', 1), slugs)
  assert.equal(moveInOrder(slugs, 'a', 2), slugs)
  assert.deepEqual(slugs, ['a', 'b', 'c'])
})

test('at most 200 projects can be placed', () => {
  const full = Array.from({ length: 200 }, (_, index) => `p-${index}`)
  assert.equal(orderHasRoom(full), false)
  assert.equal(placeInOrder(full, 'one-more'), full)
  assert.equal(orderHasRoom(full.slice(1)), true)
})

test('same order: the same slugs in the same places', () => {
  assert.equal(sameOrder([], []), true)
  assert.equal(sameOrder(['a', 'b'], ['a', 'b']), true)
  assert.equal(sameOrder(['a', 'b'], ['b', 'a']), false)
  assert.equal(sameOrder(['a'], ['a', 'b']), false)
})

test('the facts line and the summary', () => {
  assert.equal(orderFacts(projects[0]), 'Commercial Fit-out · Makati City')
  assert.equal(orderFacts({ categoryLabel: '', location: 'Pasig City' }), 'Pasig City')
  assert.equal(orderFacts(projects[2]), '')
  assert.equal(orderSummary(0, 0), 'No project is on the website yet.')
  assert.equal(orderSummary(0, 1), '1 project on the website, newest first.')
  assert.equal(orderSummary(0, 54), '54 projects on the website, newest first.')
  assert.equal(orderSummary(1, 54), '1 placed by hand, 53 after it, newest first.')
  assert.equal(orderSummary(3, 54), '3 placed by hand, 51 after them, newest first.')
})
