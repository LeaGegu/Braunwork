// The public Portfolio: the projects an administrator published from the
// admin Projects page (a project's Website tab). The site reads them from
// the backend; only the published copy of a project ever arrives here.
//
// While nothing is published, or the Portfolio is not switched on, or the
// backend cannot be reached, the Projects section keeps its built-in
// "coming soon" content.
import { projectFilmOf, projectJourneyKeys, projectJourneyOf, projectJourneyShown } from '../../shared/projectWebsiteSpec.js'

export const portfolioPath = '/api/website/projects'

const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/
const photoIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function isPortfolioSlug(value) {
  return typeof value === 'string' && value.length <= 80 && slugPattern.test(value)
}

// The address of a published project photo. The backend serves a photo only
// while a published project names it.
export function portfolioPhotoUrl(photoId) {
  return photoIdPattern.test(photoId ?? '') ? `/api/website/project-photos/${photoId}` : null
}

// The addresses of a published project's film and its still picture. The
// backend serves a film only while a published project names it, and in
// parts, as players ask; it has no sound.
export function portfolioFilmUrls(film) {
  return film && photoIdPattern.test(film.id ?? '')
    ? { src: `/api/website/project-videos/${film.id}`, poster: `/api/website/project-videos/${film.id}/poster` }
    : null
}

export function portfolioProjectPath(slug) {
  return `/portfolio/${slug}`
}

const text = (value) => (typeof value === 'string' ? value : '')

// The Build Journey of an answer (see shared/projectWebsiteSpec.js), or
// null when it has none to show: the backend hands a journey out only while
// it is switched on, and an answer that is not a whole journey (a stage
// without a photo) counts as none. With `known`, only photos the answer
// itself names are kept.
function journeyOf(item, known = null) {
  const journey = projectJourneyOf(item)
  if (known) {
    for (const key of projectJourneyKeys) {
      if (journey[key] && !known.has(journey[key])) journey[key] = null
    }
  }
  // Before and After only as a pair.
  if (!journey.before || !journey.after) {
    journey.before = null
    journey.after = null
  }
  return projectJourneyShown({ journey }) ? journey : null
}

function commonFields(item) {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) return null
  if (!isPortfolioSlug(item.slug) || text(item.title).trim() === '' || !portfolioPhotoUrl(item.cover_photo_id)) {
    return null
  }
  return {
    slug: item.slug,
    title: item.title,
    category: text(item.category),
    category_label: text(item.category_label),
    location: text(item.location),
    year: Number.isInteger(item.year) ? item.year : null,
    cover_photo_id: item.cover_photo_id,
  }
}

// One entry of the list. Returns null for anything that is not a usable
// project (it is then left out).
export function normalizePortfolioCard(item) {
  const common = commonFields(item)
  if (!common) return null
  return {
    ...common,
    summary: text(item.summary),
    journey: journeyOf(item),
    photo_count: Number.isInteger(item.photo_count) && item.photo_count > 0 ? item.photo_count : 1,
  }
}

// The list answer: an array of projects (possibly empty), or null when the
// Portfolio is not available.
export function normalizePortfolioList(data) {
  if (!Array.isArray(data)) return null
  return data.map(normalizePortfolioCard).filter(Boolean)
}

// One whole project, or null when the answer is not usable.
export function normalizePortfolioProject(data) {
  const common = commonFields(data)
  if (!common || !Array.isArray(data.photo_ids)) return null
  const photoIds = [...new Set(data.photo_ids.filter((id) => portfolioPhotoUrl(id)))]
  if (!photoIds.includes(common.cover_photo_id)) return null
  return {
    ...common,
    description: text(data.description),
    photo_ids: photoIds,
    journey: journeyOf(data, new Set(photoIds)),
    // The film ({ id, seconds }), or null.
    video: projectFilmOf(data),
  }
}

async function readData(response) {
  let payload
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  return response.ok && payload?.success === true ? { ok: true, data: payload.data } : { ok: false }
}

// The published projects: an array, or null when there is nothing to show
// from the backend (not switched on, unreachable, unusable answer). Never
// throws.
export async function loadPortfolio({ fetchImpl = globalThis.fetch, signal } = {}) {
  try {
    const response = await fetchImpl(portfolioPath, { headers: { Accept: 'application/json' }, signal })
    const answer = await readData(response)
    return answer.ok ? normalizePortfolioList(answer.data) : null
  } catch {
    return null
  }
}

// One published project: { status: 'found', project } | { status: 'missing' }
// | { status: 'error' }. Never throws.
export async function loadPortfolioProject(slug, { fetchImpl = globalThis.fetch, signal } = {}) {
  if (!isPortfolioSlug(slug)) return { status: 'missing' }
  try {
    const response = await fetchImpl(`${portfolioPath}/${slug}`, { headers: { Accept: 'application/json' }, signal })
    if (response.status === 404) return { status: 'missing' }
    const answer = await readData(response)
    const project = answer.ok ? normalizePortfolioProject(answer.data) : null
    return project ? { status: 'found', project } : { status: 'error' }
  } catch {
    return { status: 'error' }
  }
}

// One shared request for the list, so the page asks once however many parts
// of it show projects. A failed request is forgotten, so a later visit to
// the page asks again.
let sharedList = null

export function sharedPortfolio(fetchImpl = globalThis.fetch) {
  if (!sharedList) {
    const request = loadPortfolio({ fetchImpl }).then((projects) => {
      if (projects === null && sharedList === request) sharedList = null
      return projects
    })
    sharedList = request
  }
  return sharedList
}

// The same for one whole project: the Projects section shows more photos of
// a project while only a few are published, and its page asks again later.
const sharedProjects = new Map()

export function sharedPortfolioProject(slug, fetchImpl = globalThis.fetch) {
  if (!sharedProjects.has(slug)) {
    const request = loadPortfolioProject(slug, { fetchImpl }).then((result) => {
      if (result.status !== 'found' && sharedProjects.get(slug) === request) sharedProjects.delete(slug)
      return result
    })
    sharedProjects.set(slug, request)
  }
  return sharedProjects.get(slug)
}

export function forgetSharedPortfolio() {
  sharedList = null
  sharedProjects.clear()
}

// The category choices for the list: only categories that have a project,
// in the order they first appear. Empty when there are fewer than two.
export function portfolioCategories(projects) {
  const seen = new Map()
  for (const project of projects) {
    if (project.category && project.category_label && !seen.has(project.category)) {
      seen.set(project.category, project.category_label)
    }
  }
  return seen.size < 2 ? [] : [...seen].map(([key, label]) => ({ key, label }))
}

// "Makati City · 2024" style line; parts that are not set are left out.
export function portfolioFacts(project) {
  return [project.category_label, project.location, project.year ? String(project.year) : '']
    .filter(Boolean)
}
