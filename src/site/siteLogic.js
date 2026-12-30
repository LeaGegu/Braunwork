// Small rules of the public website that need no browser: which inquiry
// category an "Ask about this" link chooses, which close-up belongs to
// which material, and the order of the first screen's cards.
import { inquiryCategories } from '../data/inquiryCategories.js'

const normalize = (value) => String(value ?? '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()

const singular = (value) => value.replace(/s$/, '')

const generalCategory = 'General Inquiry'
const openCategories = new Set(['general inquiry', 'other'])

// The inquiry category that fits a service or a group of materials, or
// null when none does. "Official / Store Installations" finds "Official /
// Store Installation"; "Countertop Materials" finds "Countertops".
export function inquiryCategoryFor(name) {
  const wanted = normalize(name)
  if (!wanted) return null
  const exact = inquiryCategories.find((category) => normalize(category) === wanted)
  if (exact) return exact
  return inquiryCategories.find((category) => {
    const key = normalize(category)
    if (openCategories.has(key)) return false
    return wanted.startsWith(singular(key)) || key.startsWith(singular(wanted))
  }) ?? null
}

// What an "Ask about this" link puts into the inquiry form. A name without
// a category of its own chooses General Inquiry and becomes the subject.
export function inquiryPickFor(name) {
  const category = inquiryCategoryFor(name)
  return category ? { category, subject: '' } : { category: generalCategory, subject: String(name ?? '').trim() }
}

// The same for one material of a group ("Quartz" in "Countertop
// Materials"): the group decides the category, the material is the subject.
export function materialPickFor(groupTitle, item) {
  return { category: inquiryCategoryFor(groupTitle) ?? generalCategory, subject: String(item ?? '').trim() }
}

const words = (value) => normalize(value).split(' ').filter(Boolean)

// Pairs every close-up with the one material it shows. `categories` is the
// Materials list ([{ title, items: [...] }]), `swatches` the close-ups
// ([{ name }]). Returns, per close-up, { group, item } (positions in the
// list) or null. A material gets at most one close-up. The closest name
// wins: the same name, then a material that starts with the close-up's
// name, then one that holds all of its words.
export function matchSwatches(categories, swatches) {
  const items = []
  ;(categories ?? []).forEach((category, group) => {
    ;(category?.items ?? []).forEach((name, item) => {
      items.push({ group, item, key: normalize(name), words: new Set(words(name)) })
    })
  })
  const result = (swatches ?? []).map(() => null)
  const taken = new Set()
  const rules = [
    (entry, key) => entry.key === key,
    (entry, key) => entry.key.startsWith(`${key} `),
    (entry, key, keyWords) => keyWords.length > 0 && keyWords.every((word) => entry.words.has(word)),
  ]
  for (const rule of rules) {
    ;(swatches ?? []).forEach((swatch, index) => {
      if (result[index]) return
      const key = normalize(swatch?.name)
      if (!key) return
      const found = items.find((entry) => !taken.has(entry) && rule(entry, key, words(swatch?.name)))
      if (found) {
        taken.add(found)
        result[index] = { group: found.group, item: found.item }
      }
    })
  }
  return result
}

// The cards of the first screen after the headline: the published projects
// first, then the Home cards, three at most.
// The first screen's highlights 2 to 4 (W5, 2026-12-24): the ones chosen
// in Website Management (home.highlights) that are still on the website,
// then the newest published projects, then the service tiles in their
// order; never one twice. A project is { kind: 'project', project }, a
// service { kind: 'service', tile, index } (tile: its title and text).
export function heroHighlights(projects, tiles, picks = [], limit = 3) {
  const published = Array.isArray(projects) ? projects : []
  const services = (Array.isArray(tiles) ? tiles : [])
    .map((tile, index) => ({ kind: 'service', tile, index }))
    .filter((entry) => entry.tile?.title)
  const chosen = []
  const seen = new Set()
  const add = (entry, key) => {
    if (chosen.length >= limit || seen.has(key)) return
    seen.add(key)
    chosen.push(entry)
  }
  for (const pick of Array.isArray(picks) ? picks : []) {
    if (pick?.kind === 'project') {
      const project = published.find((entry) => entry.slug === pick.ref)
      if (project) add({ kind: 'project', project }, `project:${project.slug}`)
    } else if (pick?.kind === 'service') {
      const service = services.find((entry) => String(entry.index + 1) === pick.ref)
      if (service) add(service, `service:${service.index}`)
    }
  }
  for (const project of published) add({ kind: 'project', project }, `project:${project.slug}`)
  for (const service of services) add(service, `service:${service.index}`)
  return chosen
}

// The names in the moving line under the first screen: the services, and
// the further services whose names are short enough for one line.
export function stripNames(services) {
  const names = [
    ...(services?.products ?? []).map((product) => product?.title),
    ...(services?.other_services ?? []).filter((name) => String(name ?? '').length <= 30),
  ]
  return names.map((name) => String(name ?? '').trim()).filter(Boolean)
}

// The ways to name a place, from the whole name to its last part:
// "Bonifacio High Street, BGC, Taguig City" gives the whole name, then
// "BGC, Taguig City", then "Taguig City". The strip under the first
// screen shows the longest one that fits on one line.
export function placeNames(location) {
  const parts = String(location ?? '').split(',').map((part) => part.trim()).filter(Boolean)
  return parts.map((_, index) => parts.slice(index).join(', '))
}

// A project description as the page shows it: a short first paragraph
// stands as the lead line, the rest as ordinary paragraphs.
export function splitDescription(description) {
  const paragraphs = String(description ?? '').split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)
  if (paragraphs.length > 1 && paragraphs[0].length <= 160) {
    return { lead: paragraphs[0], rest: paragraphs.slice(1) }
  }
  return { lead: '', rest: paragraphs }
}

export const twoDigits = (value) => String(value).padStart(2, '0')

// A moment of a film as the clock shows it: 72.4 is "1:12". Anything that is
// not a time yet (a film still loading) is "0:00".
export function filmClock(seconds) {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  return `${Math.floor(whole / 60)}:${twoDigits(whole % 60)}`
}

// The sample photo that stands for a further service until Braunwork has a
// photo spot for it (a key of src/data/sitePhotos.js). The name decides
// where it can; any other name takes the next one in turn.
const furtherServiceKeys = ['livingStone', 'constructionSite', 'commercialInterior', 'blueprint']
const furtherServiceRules = [
  [/\b(2d|3d|layout|visuali[sz]ation|drawing|plan)\b/, 'blueprint'],
  [/\brenovat/, 'constructionSite'],
  [/\bfit ?out\b/, 'commercialInterior'],
  [/\binterior\b/, 'livingStone'],
]

export function furtherServicePhotoKey(name, index = 0) {
  const key = normalize(name)
  const rule = furtherServiceRules.find(([pattern]) => pattern.test(key))
  return rule ? rule[1] : furtherServiceKeys[index % furtherServiceKeys.length]
}

// The cards of the Projects row. Every published project stands there with
// its cover. While fewer than three are published, each also shows some of
// its other photos, so the row is not a single picture. `photosBySlug`
// holds the photos of the projects that have answered so far.
export function reelEntries(projects, photosBySlug = {}, target = 6) {
  const list = Array.isArray(projects) ? projects : []
  const more = list.length > 0 && list.length < 3 ? Math.floor((target - list.length) / list.length) : 0
  return list.flatMap((project) => {
    const all = photosBySlug[project.slug] ?? []
    const others = all.filter((id) => id !== project.cover_photo_id).slice(0, more)
    return [
      { project, photoId: project.cover_photo_id, cover: true, place: 1, of: project.photo_count },
      ...others.map((photoId) => ({ project, photoId, cover: false, place: all.indexOf(photoId) + 1, of: all.length })),
    ]
  })
}

// The pictures of the core value panels on the About page. `spots` are
// the About photo spots that may stand there ([second, third, main], as
// useSitePhotos gives them). The first two panels keep a photo uploaded
// for their spot; every other panel shows a photo of a published project
// while there are any ({ photoId, project }), and after that the spots'
// own photos in turn ({ src, position, sample }).
export function valuePanelPhotos(spots, projects, photosBySlug = {}, count = 4) {
  const list = spots ?? []
  const usable = list.filter(Boolean)
  const fromProjects = (Array.isArray(projects) ? projects : []).flatMap((project) => (
    (photosBySlug[project.slug] ?? [project.cover_photo_id]).map((photoId) => ({ photoId, project, sample: false }))
  ))
  let next = 0
  return Array.from({ length: count }, (_, index) => {
    const own = index < 2 ? list[index] : null
    if (own?.uploaded) return { src: own.photo.src, position: own.position, sample: false }
    if (next < fromProjects.length) {
      next += 1
      return fromProjects[next - 1]
    }
    const spare = usable.length > 0 ? usable[index % usable.length] : null
    return spare ? { src: spare.photo.src, position: spare.position, sample: Boolean(spare.photo.sample) } : null
  })
}

// The all-projects page shows its first cards at once and the rest a group
// at a time: how many cards are on the page after `more` further groups.
// The video reviews of the Reviews section, as the row shows them: only
// entries with an uploaded video and a name, in their order. `detail` and
// `quote` are '' when there is none.
const videoIdShape = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const oneLine = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')
export function reviewVideosOf(photos) {
  const list = Array.isArray(photos?.reviews_videos) ? photos.reviews_videos : []
  return list
    .filter((entry) => typeof entry?.video === 'string' && videoIdShape.test(entry.video) && oneLine(entry.name) !== '')
    .map((entry) => ({ id: entry.video, name: oneLine(entry.name), detail: oneLine(entry.detail), quote: oneLine(entry.quote) }))
}

// The Year in review (W8): the years as the page shows them, newest first.
// Only entries whose year reads as one (four digits) and that have a
// message or a recap video; a year named twice is shown once (its first
// entry). `paragraphs` are the lines of the message; `video` is the recap
// video's ID or null.
const yearShape = /^(19|20)[0-9]{2}$/
export function paragraphsOf(text) {
  return typeof text === 'string' ? text.split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean) : []
}
export function yearRecapsOf(photos) {
  const list = Array.isArray(photos?.year_recaps) ? photos.year_recaps : []
  const seen = new Set()
  const years = []
  for (const entry of list) {
    const year = typeof entry?.year === 'string' ? entry.year.trim() : ''
    if (!yearShape.test(year) || seen.has(year)) continue
    const paragraphs = paragraphsOf(entry.text)
    const video = typeof entry.video === 'string' && videoIdShape.test(entry.video) ? entry.video : null
    if (paragraphs.length === 0 && !video) continue
    seen.add(year)
    years.push({ year, paragraphs, video })
  }
  return years.sort((a, b) => Number(b.year) - Number(a.year))
}

// The span of the years in review in a few characters: "2025", or
// "2023 – 2025".
export function yearSpan(years) {
  if (!Array.isArray(years) || years.length === 0) return ''
  const first = years.at(-1).year
  const last = years[0].year
  return first === last ? last : `${first} – ${last}`
}

// The team event of the Meet the Team page (W8): its title and the lines
// of its text. The page shows the first pictures at once and the rest
// when the visitor asks for them.
export const teamEventFirst = 12
export function teamEventOf(about) {
  return { title: oneLine(about?.team_event_title), paragraphs: paragraphsOf(about?.team_event_text) }
}

export const projectsStep = 18

export function projectsShown(total, more = 0) {
  const count = Number.isInteger(total) && total > 0 ? total : 0
  const groups = Number.isInteger(more) && more > 0 ? more : 0
  return Math.min(count, projectsStep * (groups + 1))
}

// A project's film inside its cover: the cover's frame is 4:3. A film of
// nearly that shape fills the frame (a little of its edges is trimmed); any
// other film, square, upright or very wide, is shown whole over the darkened
// cover photo, so none of it (and none of its captions) is cut off.
export const coverFrameRatio = 4 / 3
export const coverFilmTrimLimit = 0.12

export function filmFillsCover(width, height, frame = coverFrameRatio) {
  if (!(Number.isFinite(width) && Number.isFinite(height)) || width <= 0 || height <= 0) return false
  const ratio = width / height
  const kept = Math.min(ratio / frame, frame / ratio)
  return 1 - kept <= coverFilmTrimLimit
}
