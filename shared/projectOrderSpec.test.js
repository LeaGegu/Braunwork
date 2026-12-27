import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyProjectOrder,
  currentProjectOrder,
  featureProject,
  projectFeaturedLimit,
  projectOrderLimits,
  projectOrderParts,
  validateProjectOrder,
} from './projectOrderSpec.js'

const projects = ['newest', 'second', 'third', 'oldest'].map((slug) => ({ slug }))
const slugsOf = (list) => list.map((project) => project.slug)

test('an empty order is valid and keeps the order the projects came in', () => {
  assert.deepEqual(validateProjectOrder([]), { ok: true, slugs: [] })
  assert.deepEqual(slugsOf(applyProjectOrder(projects, [])), ['newest', 'second', 'third', 'oldest'])
  assert.deepEqual(slugsOf(applyProjectOrder(projects, null)), ['newest', 'second', 'third', 'oldest'])
})

test('placed projects come first in their order, the others follow as they came', () => {
  assert.deepEqual(
    slugsOf(applyProjectOrder(projects, ['oldest', 'second'])),
    ['oldest', 'second', 'newest', 'third'],
  )
  const parts = projectOrderParts(projects, ['third'])
  assert.deepEqual(slugsOf(parts.first), ['third'])
  assert.deepEqual(slugsOf(parts.rest), ['newest', 'second', 'oldest'])
})

test('a slug that names no project, a repeated one and a non-text one are skipped', () => {
  assert.deepEqual(
    slugsOf(applyProjectOrder(projects, ['gone', 'third', 'third', 7, null, 'newest'])),
    ['third', 'newest', 'second', 'oldest'],
  )
  assert.deepEqual(currentProjectOrder(projects, ['gone', 'third', 'third', 'newest']), ['third', 'newest'])
  assert.deepEqual(currentProjectOrder(null, ['third']), [])
})

test('the list of projects is not changed', () => {
  const before = slugsOf(projects)
  applyProjectOrder(projects, ['oldest'])
  assert.deepEqual(slugsOf(projects), before)
})

test('only a list of different, well-formed slugs is a valid order', () => {
  assert.equal(validateProjectOrder(null).ok, false)
  assert.equal(validateProjectOrder('joie').ok, false)
  assert.equal(validateProjectOrder({ 0: 'joie' }).ok, false)
  assert.equal(validateProjectOrder(['joie', 'joie']).ok, false)
  for (const bad of ['', 'Joie', 'joie ', '-joie', 'joie-', 'jo--ie', 'jo_ie', 7, null, 'a'.repeat(81)]) {
    assert.equal(validateProjectOrder([bad]).ok, false, String(bad))
  }
  assert.deepEqual(validateProjectOrder(['joie', 'matcha-mama', 'a'.repeat(80)]).ok, true)
})

test('the limit is the one the database script uses', () => {
  assert.equal(projectOrderLimits.slugs, 200)
  assert.equal(projectOrderLimits.slug, 80)
  const many = Array.from({ length: 201 }, (_, index) => `p-${index}`)
  assert.equal(validateProjectOrder(many).ok, false)
  assert.equal(validateProjectOrder(many.slice(0, 200)).ok, true)
})

test('validation hands back a copy', () => {
  const input = ['joie']
  const result = validateProjectOrder(input)
  assert.notEqual(result.slugs, input)
})

test('a star adds the project after the featured ones; taking it off removes only that project', () => {
  assert.deepEqual(featureProject([], 'joie', true), { ok: true, slugs: ['joie'], changed: true })
  assert.deepEqual(featureProject(['joie'], 'cafe', true), { ok: true, slugs: ['joie', 'cafe'], changed: true })
  assert.deepEqual(featureProject(['joie', 'cafe', 'home'], 'cafe', false), { ok: true, slugs: ['joie', 'home'], changed: true })
})

test('asking for what already is changes nothing', () => {
  assert.deepEqual(featureProject(['joie'], 'joie', true), { ok: true, slugs: ['joie'], changed: false })
  assert.deepEqual(featureProject(['joie'], 'cafe', false), { ok: true, slugs: ['joie'], changed: false })
  // The list handed in is never changed itself.
  const current = ['joie']
  assert.notEqual(featureProject(current, 'joie', true).slugs, current)
})

test('at most six projects are featured; a star can still be taken off a full set', () => {
  assert.equal(projectFeaturedLimit, 6)
  assert.ok(projectFeaturedLimit <= projectOrderLimits.slugs)
  const full = ['a', 'b', 'c', 'd', 'e', 'f']
  assert.deepEqual(featureProject(full, 'g', true), { ok: false })
  assert.deepEqual(featureProject(full.slice(0, 5), 'g', true).slugs, ['a', 'b', 'c', 'd', 'e', 'g'])
  assert.deepEqual(featureProject(full, 'c', false).slugs, ['a', 'b', 'd', 'e', 'f'])
  assert.deepEqual(featureProject(full, 'c', true), { ok: true, slugs: full, changed: false })
  // Every list a star can produce is one the rules accept.
  assert.equal(validateProjectOrder(featureProject(full.slice(0, 5), 'g', true).slugs).ok, true)
})
