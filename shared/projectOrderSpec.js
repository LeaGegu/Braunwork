// The order of the projects on the public website: one rules file for the
// admin page, the backend and the database script (p6_project_order.sql,
// compared with this file by shared/projectOrderSql.test.js).
//
// The order is a list of public addresses (slugs). The projects it names
// are shown first, in that order; every other published project follows
// newest first, as before. An empty list is today's order. The highlights
// of the first screen (Website Management, Home) are separate.
//
// The list is filled from the Projects page: a star beside a project that
// is on the website features it (adds it at the end of the list), up to
// projectFeaturedLimit projects. The database itself allows a longer list.

import { isProjectSlug, projectWebsiteLimits } from './projectWebsiteSpec.js'

export const projectOrderLimits = Object.freeze({
  // How many projects can be placed by hand.
  slugs: 200,
  slug: projectWebsiteLimits.slug,
})

// How many projects can be featured (starred) at once.
export const projectFeaturedLimit = 6

// Newest work first: by year, then by when it was published. The order
// every project has while nobody placed it by hand.
export function newestProjectFirst(a, b) {
  return (b.year ?? -Infinity) - (a.year ?? -Infinity)
    || String(b.published_at ?? '').localeCompare(String(a.published_at ?? ''))
    || a.slug.localeCompare(b.slug)
}

// { ok: true, slugs } or { ok: false, message }.
export function validateProjectOrder(input) {
  if (!Array.isArray(input)) {
    return { ok: false, message: 'The order must be a list of projects.' }
  }
  if (input.length > projectOrderLimits.slugs) {
    return { ok: false, message: `At most ${projectOrderLimits.slugs} projects can be placed by hand.` }
  }
  const seen = new Set()
  for (const slug of input) {
    if (!isProjectSlug(slug)) {
      return { ok: false, message: 'The order names a project that does not exist.' }
    }
    if (seen.has(slug)) {
      return { ok: false, message: 'A project can be in the order only once.' }
    }
    seen.add(slug)
  }
  return { ok: true, slugs: [...input] }
}

function listed(slugs) {
  return Array.isArray(slugs) ? slugs.filter((slug) => typeof slug === 'string') : []
}

// The projects placed by hand (in their order) and the others (in the
// order they came in). A slug that names no project of the list is skipped,
// and so is a repeated one.
export function projectOrderParts(projects, slugs) {
  const list = Array.isArray(projects) ? projects : []
  const bySlug = new Map(list.map((project) => [project.slug, project]))
  const first = []
  const used = new Set()
  for (const slug of listed(slugs)) {
    const project = bySlug.get(slug)
    if (project && !used.has(slug)) {
      used.add(slug)
      first.push(project)
    }
  }
  return { first, rest: list.filter((project) => !used.has(project.slug)) }
}

// The list after a star is switched on or off. `current` is the stored
// list without what is no longer on the website. A newly featured project
// goes to the end. { ok: true, slugs, changed } or { ok: false } when the
// featured places are full.
export function featureProject(current, slug, featured) {
  const list = [...new Set(listed(current))]
  const has = list.includes(slug)
  if (Boolean(featured) === has) {
    return { ok: true, slugs: list, changed: false }
  }
  if (!featured) {
    return { ok: true, slugs: list.filter((item) => item !== slug), changed: true }
  }
  if (list.length >= projectFeaturedLimit) {
    return { ok: false }
  }
  return { ok: true, slugs: [...list, slug], changed: true }
}

// The public order: the placed projects first, then the others.
export function applyProjectOrder(projects, slugs) {
  const { first, rest } = projectOrderParts(projects, slugs)
  return [...first, ...rest]
}

// The stored list without what no longer names a published project.
export function currentProjectOrder(projects, slugs) {
  return projectOrderParts(projects, slugs).first.map((project) => project.slug)
}
