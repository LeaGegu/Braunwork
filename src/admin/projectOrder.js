// Page logic of the "Website order" view in Project Management: which
// published projects visitors see first. No browser needed; the rules
// themselves are in shared/projectOrderSpec.js.

import { projectOrderLimits, projectOrderParts } from '../../shared/projectOrderSpec.js'

// The two lists of the view: the projects placed by hand (in their order)
// and every other published project (newest first), the latter narrowed by
// the search words.
export function orderLists(projects, slugs, search = '') {
  const { first, rest } = projectOrderParts(projects, slugs)
  const words = String(search).toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (project) => {
    const text = `${project.title} ${project.categoryLabel ?? ''} ${project.location ?? ''}`.toLowerCase()
    return words.every((word) => text.includes(word))
  }
  return { first, rest: words.length ? rest.filter(matches) : rest, restTotal: rest.length }
}

// Whether another project can still be placed.
export function orderHasRoom(slugs) {
  return slugs.length < projectOrderLimits.slugs
}

// Adds a project at the end of the placed ones (or at the very front).
export function placeInOrder(slugs, slug, { atFront = false } = {}) {
  if (slugs.includes(slug) || !orderHasRoom(slugs)) return slugs
  return atFront ? [slug, ...slugs] : [...slugs, slug]
}

export function takeFromOrder(slugs, slug) {
  return slugs.includes(slug) ? slugs.filter((item) => item !== slug) : slugs
}

// Moves a placed project one place earlier (-1) or later (+1).
export function moveInOrder(slugs, slug, step) {
  const from = slugs.indexOf(slug)
  const to = from + step
  if (from < 0 || to < 0 || to >= slugs.length || (step !== 1 && step !== -1)) return slugs
  const next = [...slugs]
  next[from] = slugs[to]
  next[to] = slug
  return next
}

export function sameOrder(a, b) {
  return a.length === b.length && a.every((slug, index) => slug === b[index])
}

// "Residence · Pasig City", or one of the two, or nothing.
export function orderFacts(project) {
  return [project.categoryLabel, project.location].filter(Boolean).join(' · ')
}

// What the line under the heading says about the state of the order.
export function orderSummary(firstCount, total) {
  if (total === 0) return 'No project is on the website yet.'
  if (firstCount === 0) return `${total} ${total === 1 ? 'project' : 'projects'} on the website, newest first.`
  return `${firstCount} placed by hand, ${total - firstCount} after ${firstCount === 1 ? 'it' : 'them'}, newest first.`
}
