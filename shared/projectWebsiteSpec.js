// Rules for the PUBLIC side of a project (the project's Website tab and the
// public Portfolio). One description, used by the admin form, by the
// backend and, for the shape and the lengths, by the database script
// backend/sql/p2_project_website.sql (a test compares the two).
//
// The public side is a small record of its own, next to the internal
// project: nothing of the internal project (notes, dates, description,
// photos) is public unless someone puts it here and an administrator
// publishes it.
//
//   draft      what staff are preparing (never public)
//   published  the copy visitors see; it changes only when an administrator
//              publishes the saved draft, and goes away on unpublish
import { projectTypeKeys, projectTypeLabel } from './projectSpec.js'

export const projectWebsiteLimits = Object.freeze({
  title: 160,
  description: 4000,
  location: 200,
  photos: 30,
  yearMin: 1900,
  yearMax: 2100,
  slug: 80,
  journeyNote: 200,
  // The length of a project's film in whole seconds, as the database
  // accepts it (the backend takes uploads of up to two minutes).
  filmSecondsMin: 1,
  filmSecondsMax: 600,
})

// The fields of the public side, in the order the database checks them.
export const projectWebsiteFields = Object.freeze([
  'title',
  'description',
  'category',
  'location',
  'year',
  'cover_photo_id',
  'photo_ids',
])

// The Build Journey of a project: an optional eighth field, `journey`.
//
//   plan, site, turnover   one of the chosen photos for each stage, or empty
//   before, after          a before/after pair of the same spot, or empty
//   shown                  the switch: is the journey on the project's page?
//   notes                  a short description per photo (plan, site,
//                          turnover) and one for the before/after pair; an
//                          empty one means "use the standard sentence"
//
// The switch can only be on while there is something to show: a before/
// after pair, or a photo for at least two of the three stages (since
// 2026-12-29; until then all three stages were needed). The project's page
// then shows the stages that have a photo and the pair; a place without a
// photo is simply not there. Only a journey with all three stages can be
// the home page's (projectJourneyComplete). While the switch is off, the
// journey and the photos that belong to it alone are not public.
// A public side without a journey simply has no such field, so everything
// stored before this existed stays valid. The database accepts this shape
// once backend/sql/p4_project_journey_notes.sql is applied (the earlier
// backend/sql/p3_project_journey.sql knew the five photo places only), and
// a journey switched on with fewer than three stages once
// backend/sql/p7_project_journey_two.sql is applied.
export const projectJourneyStages = Object.freeze(['plan', 'site', 'turnover'])
// The five photo places.
export const projectJourneyKeys = Object.freeze([...projectJourneyStages, 'before', 'after'])
// What a description belongs to: each stage, and the before/after pair.
export const projectJourneyNoteKeys = Object.freeze([...projectJourneyStages, 'compare'])
// Every key of a stored journey, in their order.
export const projectJourneyFields = Object.freeze([...projectJourneyKeys, 'shown', 'notes'])

// The film of a project: an optional field `video`, next to the journey.
//
//   id        the uploaded film (a row of public.project_videos of THIS
//             project; the file is <id>.mp4 in the private bucket
//             project-videos, with a still picture <id>.jpg)
//   seconds   its length in whole seconds, as stored with it
//
// On the project's page it is one tile among the pictures ("Watch the
// film") and plays only when a visitor asks for it, without sound. A public
// side without a film simply has no such field. The database accepts it
// once backend/sql/p5_project_films.sql is applied; that script also makes
// sure the film belongs to the project and the length is the stored one.
export const projectFilmFields = Object.freeze(['id', 'seconds'])
// The optional fields that may come after the seven, in their order.
export const projectWebsiteOptionalFields = Object.freeze(['journey', 'video'])

const photoIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/
const controlCharacters = /\p{Cc}/u
const controlExceptBreaks = /[^\P{Cc}\n\t]/u
const characters = (value) => [...value].length

export function isProjectPhotoId(value) {
  return typeof value === 'string' && photoIdPattern.test(value)
}

export function isProjectSlug(value) {
  return typeof value === 'string' && value.length <= projectWebsiteLimits.slug && slugPattern.test(value)
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

// A journey with nothing in it: the starting point of every form.
export function emptyProjectJourney() {
  return {
    plan: null,
    site: null,
    turnover: null,
    before: null,
    after: null,
    shown: false,
    notes: { plan: '', site: '', turnover: '', compare: '' },
  }
}

// The journey of a public side with every key: the five places, each a
// photo or empty, the switch, and the four descriptions (everything empty
// and the switch off when the public side has no journey).
export function projectJourneyOf(content) {
  const stored = content?.journey
  const journey = emptyProjectJourney()
  if (isRecord(stored)) {
    for (const key of projectJourneyKeys) {
      if (isProjectPhotoId(stored[key])) journey[key] = stored[key]
    }
    journey.shown = stored.shown === true
    if (isRecord(stored.notes)) {
      for (const key of projectJourneyNoteKeys) {
        if (typeof stored.notes[key] === 'string') journey.notes[key] = stored.notes[key]
      }
    }
  }
  return journey
}

// The film of a public side ({ id, seconds }), or null when it has none.
export function projectFilmOf(content) {
  const film = content?.video
  return isRecord(film) && isProjectPhotoId(film.id) && Number.isInteger(film.seconds) ? { id: film.id, seconds: film.seconds } : null
}

// "1:04" for 64 seconds.
export function projectFilmLength(seconds) {
  const whole = Number.isInteger(seconds) && seconds > 0 ? seconds : 0
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

// The stages without a photo.
export function projectJourneyMissingStages(content) {
  const journey = projectJourneyOf(content)
  return projectJourneyStages.filter((key) => !journey[key])
}

// How many stages a journey needs for the switch when it has no before/
// after pair.
export const projectJourneyMinStages = 2

// Is there enough to show, so that the switch may be on? A before/after
// pair, or a photo for at least two of the three stages.
export function projectJourneyCanShow(content) {
  const journey = projectJourneyOf(content)
  return Boolean(journey.before && journey.after)
    || projectJourneyStages.filter((key) => journey[key]).length >= projectJourneyMinStages
}

// Switched on with a photo for every stage: only such a journey can be the
// home page's Build Journey.
export function projectJourneyComplete(content) {
  const journey = projectJourneyOf(content)
  return journey.shown && projectJourneyStages.every((key) => journey[key])
}

// Does this public side hold anything of a journey (a photo, a description)?
export function projectJourneyHasContent(content) {
  const journey = projectJourneyOf(content)
  return projectJourneyKeys.some((key) => journey[key]) || projectJourneyNoteKeys.some((key) => journey.notes[key].trim() !== '')
}

// What the website shows of a journey: the stages that have a photo, in
// their order, and the before/after pair when both photos are there, each
// with its description (empty = the standard sentence). Null while the
// switch is off or there is not enough to show (projectJourneyCanShow):
// then nothing of the journey is public.
export function projectJourneyShown(content) {
  const journey = projectJourneyOf(content)
  if (!journey.shown || !projectJourneyCanShow({ journey })) return null
  return {
    stages: projectJourneyStages.filter((key) => journey[key]).map((key) => ({ key, photo_id: journey[key], note: journey.notes[key] })),
    pair: journey.before && journey.after
      ? { before: journey.before, after: journey.after, note: journey.notes.compare }
      : null,
  }
}

// The photos of the project page's gallery, in their order. The gallery
// shows the finished work, so a photo that stands in the Build Journey for
// the plan, the work on site or "before" is never part of it, whether the
// journey is switched on or not (the switch then changes nothing in the
// gallery). The cover, the turnover photo and "after" always stay.
export function projectGalleryPhotoIds(content) {
  const photoIds = Array.isArray(content?.photo_ids) ? content.photo_ids : []
  const journey = projectJourneyOf(content)
  const stay = new Set([content?.cover_photo_id, journey.turnover, journey.after].filter(Boolean))
  const leave = new Set([journey.plan, journey.site, journey.before].filter((id) => id && !stay.has(id)))
  return photoIds.filter((id) => !leave.has(id))
}

// What the Website tab starts with for a project that has no public side
// yet. Only the name, the type and the completion year are taken over; the
// internal description, location and notes are not (they may hold things
// that are not meant for visitors).
export function startingProjectWebsite(project = null) {
  const year = /^(\d{4})-/.exec(project?.actual_completion_date ?? '')?.[1]
  return {
    title: typeof project?.name === 'string' ? project.name : '',
    description: '',
    category: projectTypeKeys.includes(project?.project_type) ? project.project_type : '',
    location: '',
    year: year ? Number(year) : null,
    cover_photo_id: null,
    photo_ids: [],
  }
}

// Checks the public side as a person entered it. Returns { value, errors };
// value is the cleaned record and only meaningful when errors is empty. A
// draft may be incomplete (no title yet, no photos yet): what publishing
// needs is checked by projectWebsitePublishProblems. `journey` may be
// missing; value.journey exists only when the journey holds something (a
// photo or a description). `video` may be missing; value.video exists only
// when there is a film.
export function validateProjectWebsite(input) {
  const errors = {}
  const value = {}
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { value, errors: { form: 'The website details are invalid.' } }
  }
  // The seven fields, and nothing else but the optional journey and film.
  const keys = Object.keys(input)
  if (
    projectWebsiteFields.some((key) => !keys.includes(key)) ||
    keys.some((key) => !projectWebsiteOptionalFields.includes(key) && !projectWebsiteFields.includes(key))
  ) {
    return { value, errors: { form: 'The website details are invalid.' } }
  }

  if (typeof input.title !== 'string') errors.title = 'Enter text.'
  else {
    const title = input.title.trim()
    if (characters(title) > projectWebsiteLimits.title) errors.title = `Use at most ${projectWebsiteLimits.title} characters.`
    else if (controlCharacters.test(title)) errors.title = 'Remove line breaks and tabs.'
    else value.title = title
  }

  if (typeof input.description !== 'string') errors.description = 'Enter text.'
  else {
    const description = input.description.replace(/\r\n?/g, '\n').trim()
    if (characters(description) > projectWebsiteLimits.description) errors.description = `Use at most ${projectWebsiteLimits.description} characters.`
    else if (controlExceptBreaks.test(description)) errors.description = 'Remove the unusual characters.'
    else value.description = description
  }

  if (input.category === '' || projectTypeKeys.includes(input.category)) value.category = input.category
  else errors.category = 'Choose a category.'

  if (typeof input.location !== 'string') errors.location = 'Enter text.'
  else {
    const location = input.location.trim()
    if (characters(location) > projectWebsiteLimits.location) errors.location = `Use at most ${projectWebsiteLimits.location} characters.`
    else if (controlCharacters.test(location)) errors.location = 'Remove line breaks and tabs.'
    else value.location = location
  }

  if (input.year === null) value.year = null
  else if (Number.isInteger(input.year) && input.year >= projectWebsiteLimits.yearMin && input.year <= projectWebsiteLimits.yearMax) value.year = input.year
  else errors.year = `Enter a year between ${projectWebsiteLimits.yearMin} and ${projectWebsiteLimits.yearMax}, or leave it empty.`

  if (
    !Array.isArray(input.photo_ids) ||
    input.photo_ids.length > projectWebsiteLimits.photos ||
    input.photo_ids.some((id) => !isProjectPhotoId(id)) ||
    new Set(input.photo_ids).size !== input.photo_ids.length
  ) {
    errors.photo_ids = `Choose at most ${projectWebsiteLimits.photos} photos.`
  } else {
    value.photo_ids = [...input.photo_ids]
  }

  if (input.cover_photo_id === null) value.cover_photo_id = null
  else if (!isProjectPhotoId(input.cover_photo_id)) errors.cover_photo_id = 'Choose a cover photo.'
  else if (value.photo_ids && !value.photo_ids.includes(input.cover_photo_id)) errors.cover_photo_id = 'The cover photo must be one of the chosen photos.'
  else value.cover_photo_id = input.cover_photo_id

  // The Build Journey, when there is one: five places, each one of the
  // chosen photos or empty; the switch; four short descriptions. A journey
  // with nothing in it is left out, so "no journey" is stored in one way
  // only.
  if (keys.includes('journey')) {
    const journey = input.journey
    const shaped = isRecord(journey)
      && Object.keys(journey).length === projectJourneyFields.length
      && projectJourneyFields.every((key) => Object.hasOwn(journey, key))
      && projectJourneyKeys.every((key) => journey[key] === null || isProjectPhotoId(journey[key]))
      && typeof journey.shown === 'boolean'
      && isRecord(journey.notes)
      && Object.keys(journey.notes).length === projectJourneyNoteKeys.length
      && projectJourneyNoteKeys.every((key) => typeof journey.notes[key] === 'string')
    if (!shaped) {
      errors.journey = 'Choose the Build Journey photos again.'
    } else {
      const notes = Object.fromEntries(projectJourneyNoteKeys.map((key) => [key, journey.notes[key].trim()]))
      const written = projectJourneyNoteKeys.map((key) => notes[key]).filter((note) => note !== '')
      const used = projectJourneyKeys.map((key) => journey[key]).filter(Boolean)
      const stagePhotos = projectJourneyStages.map((key) => journey[key]).filter(Boolean)
      if (written.some((note) => characters(note) > projectWebsiteLimits.journeyNote)) {
        errors.journey = `Keep each Build Journey description to ${projectWebsiteLimits.journeyNote} characters.`
      } else if (written.some((note) => controlCharacters.test(note))) {
        errors.journey = 'Remove line breaks and tabs from the Build Journey descriptions.'
      } else if (value.photo_ids && used.some((id) => !value.photo_ids.includes(id))) {
        errors.journey = 'A Build Journey photo must be one of the photos chosen for the website.'
      } else if (new Set(stagePhotos).size !== stagePhotos.length) {
        errors.journey = 'Use a different photo for each stage of the Build Journey.'
      } else if (Boolean(journey.before) !== Boolean(journey.after)) {
        errors.journey = 'Choose both a Before and an After photo, or neither.'
      } else if (journey.before && journey.before === journey.after) {
        errors.journey = 'Before and After need two different photos.'
      } else if (journey.shown && !(journey.before && journey.after) && stagePhotos.length < projectJourneyMinStages) {
        errors.journey = 'The Build Journey needs a Before and After photo, or a photo for two of Bare shell, Build-out and Turnover, before it can be shown.'
      } else if (used.length > 0 || written.length > 0) {
        value.journey = {
          ...Object.fromEntries(projectJourneyKeys.map((key) => [key, journey[key]])),
          shown: journey.shown,
          notes,
        }
      }
    }
  }

  // The film, when there is one: exactly its ID and its length. Whether
  // the film belongs to this project is the backend's and the database's
  // part (they know the project's films).
  if (keys.includes('video')) {
    const film = input.video
    if (
      isRecord(film)
      && Object.keys(film).length === projectFilmFields.length
      && projectFilmFields.every((key) => Object.hasOwn(film, key))
      && isProjectPhotoId(film.id)
      && Number.isInteger(film.seconds)
      && film.seconds >= projectWebsiteLimits.filmSecondsMin
      && film.seconds <= projectWebsiteLimits.filmSecondsMax
    ) {
      value.video = { id: film.id, seconds: film.seconds }
    } else {
      errors.video = 'Upload the film again.'
    }
  }

  return { value, errors }
}

// What still stands in the way of publishing this (valid) public side.
// `projectPhotoIds` are the photos the project has right now. Returns
// { field: message }; empty means it can be published.
export function projectWebsitePublishProblems(content, projectPhotoIds) {
  const problems = {}
  const known = new Set(projectPhotoIds)
  if (!content || typeof content.title !== 'string' || content.title.trim() === '') {
    problems.title = 'Add a public title.'
  }
  const chosen = Array.isArray(content?.photo_ids) ? content.photo_ids : []
  if (chosen.length === 0) problems.photo_ids = 'Choose at least one photo for the website.'
  else if (chosen.some((id) => !known.has(id))) problems.photo_ids = 'A chosen photo is no longer part of this project. Choose the photos again.'
  if (chosen.length > 0 && !content.cover_photo_id) problems.cover_photo_id = 'Choose the cover photo.'
  return problems
}

// A web address part from a title: lower-case letters, digits and hyphens.
export function projectSlug(title) {
  const base = String(title ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
  return base || 'project'
}

// What a visitor gets for one published project: the public fields only,
// under the public address part. No internal id, no dates, no notes, no
// names of staff. Returns null when the stored copy is not what it should
// be (it is then not shown at all). A Build Journey that is switched off is
// not handed out, and neither are the photos that belong to it alone:
// `photo_ids` then lists the gallery only. `video` is the film or null.
export function publicProject(slug, content, publishedAt = null) {
  if (!isProjectSlug(slug)) return null
  const { value, errors } = validateProjectWebsite(content)
  if (Object.keys(errors).length > 0 || value.title === '' || !value.cover_photo_id || value.photo_ids.length === 0) {
    return null
  }
  const journeyShown = projectJourneyShown(value) !== null
  return {
    slug,
    title: value.title,
    description: value.description,
    category: value.category,
    category_label: value.category ? projectTypeLabel(value.category) : '',
    location: value.location,
    year: value.year,
    cover_photo_id: value.cover_photo_id,
    photo_ids: journeyShown ? value.photo_ids : projectGalleryPhotoIds(value),
    journey: journeyShown ? value.journey : null,
    video: value.video ?? null,
    published_at: typeof publishedAt === 'string' ? publishedAt : null,
  }
}

// Draft and published copy hold the same thing?
export function sameProjectWebsite(a, b) {
  if (!a || !b) return false
  const journeyA = projectJourneyOf(a)
  const journeyB = projectJourneyOf(b)
  const filmA = projectFilmOf(a)
  const filmB = projectFilmOf(b)
  return (filmA?.id ?? null) === (filmB?.id ?? null)
    && (filmA?.seconds ?? null) === (filmB?.seconds ?? null)
    && projectWebsiteFields.every((key) => (key === 'photo_ids'
    ? Array.isArray(a.photo_ids) && Array.isArray(b.photo_ids) && a.photo_ids.length === b.photo_ids.length && a.photo_ids.every((id, i) => id === b.photo_ids[i])
    : a[key] === b[key]))
    && projectJourneyKeys.every((key) => journeyA[key] === journeyB[key])
    && journeyA.shown === journeyB.shown
    && projectJourneyNoteKeys.every((key) => journeyA.notes[key].trim() === journeyB.notes[key].trim())
}

// The label staff see for the public side of a project.
//   not_published  nothing is public and nothing has been prepared
//   draft          something is prepared, nothing is public
//   published      public, and the draft is what is public
//   changed        public, with newer changes that are not public yet
export function projectWebsiteState(draft, published) {
  if (published) return sameProjectWebsite(draft, published) ? 'published' : 'changed'
  return draft ? 'draft' : 'not_published'
}

export const projectWebsiteStateLabels = Object.freeze({
  not_published: 'Not published',
  draft: 'Draft · not published',
  published: 'Published',
  changed: 'Published · changes not published yet',
})
