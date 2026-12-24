// Page logic for a project's Website tab (no React, no network): turning the
// stored public side into what the form holds and back, and what happens to
// the form when a photo is ticked or put into the Build Journey. The rules
// themselves are in shared/projectWebsiteSpec.js.
import {
  emptyProjectJourney,
  projectGalleryPhotoIds,
  projectJourneyHasContent,
  projectJourneyKeys,
  projectJourneyMissingStages,
  projectJourneyNoteKeys,
  projectJourneyOf,
  projectJourneyStages,
  projectFilmOf,
} from '../../shared/projectWebsiteSpec.js'

// The rows of the Build Journey card, in the order visitors see them: the
// three stages, then the before/after comparison. Each row has its photo
// places and one description.
export const journeyRows = Object.freeze([
  { key: 'plan', label: 'Bare shell', mark: '01', places: [{ key: 'plan', label: 'Bare shell', hint: 'The empty space before the work.' }] },
  { key: 'site', label: 'Build-out', mark: '02', places: [{ key: 'site', label: 'Build-out', hint: 'The work under way.' }] },
  { key: 'turnover', label: 'Turnover', mark: '03', places: [{ key: 'turnover', label: 'Turnover', hint: 'The finished space.' }] },
  {
    key: 'compare',
    label: 'Before / After',
    mark: '⇆',
    optional: true,
    places: [
      { key: 'before', label: 'Before', hint: 'The spot before the work.' },
      { key: 'after', label: 'After', hint: 'The same spot, from the same side, after the work.' },
    ],
  },
])

// The five photo places of a Build Journey as the form names them.
export const journeyPlaces = Object.freeze(journeyRows.flatMap((row) => row.places))

// A photo in one of these places is shown in the Build Journey only, never
// in the gallery (see projectGalleryPhotoIds).
const journeyOnlyPlaces = Object.freeze(['plan', 'site', 'before'])

const placeLabel = (key) => journeyPlaces.find((place) => place.key === key)?.label ?? key

function copyJourney(journey) {
  return { ...journey, notes: { ...journey.notes } }
}

// The switch cannot stay on without a photo for every stage.
function settleJourney(journey) {
  if (projectJourneyStages.some((key) => !journey[key])) journey.shown = false
  return journey
}

// The cover of a form: the one it has while that photo is still chosen;
// otherwise the first photo of the gallery (a photo that is there for the
// Build Journey alone is not picked as the cover by itself).
function coverFor(form) {
  if (form.photo_ids.includes(form.cover_photo_id)) return form.cover_photo_id
  return projectGalleryPhotoIds({ ...form, cover_photo_id: null })[0] ?? null
}

// What the form holds for a stored (or starting) public side. Photos that
// are no longer part of the project are dropped, and the cover and the
// Build Journey follow.
export function websiteFormFrom(content, projectPhotoIds) {
  const known = new Set(projectPhotoIds)
  const photoIds = (Array.isArray(content?.photo_ids) ? content.photo_ids : []).filter((id) => known.has(id))
  const journey = projectJourneyOf(content)
  for (const key of projectJourneyKeys) {
    if (!photoIds.includes(journey[key])) journey[key] = null
  }
  settleJourney(journey)
  const form = {
    title: typeof content?.title === 'string' ? content.title : '',
    description: typeof content?.description === 'string' ? content.description : '',
    category: typeof content?.category === 'string' ? content.category : '',
    location: typeof content?.location === 'string' ? content.location : '',
    year: Number.isInteger(content?.year) ? String(content.year) : '',
    cover_photo_id: content?.cover_photo_id ?? null,
    photo_ids: photoIds,
    journey,
    // The project's film on the website ({ id, seconds }), or null. It is
    // not a photo, so the project's photos do not change it.
    video: projectFilmOf(content),
  }
  return { ...form, cover_photo_id: coverFor(form) }
}

// The form as it is on screen after the project's photos changed (one was
// uploaded or removed): what was typed stays; photos that left the project
// leave the form.
export function websiteFormPruned(form, projectPhotoIds) {
  const known = new Set(projectPhotoIds)
  const photoIds = form.photo_ids.filter((id) => known.has(id))
  const journey = copyJourney(form.journey)
  for (const key of projectJourneyKeys) {
    if (journey[key] && !photoIds.includes(journey[key])) journey[key] = null
  }
  settleJourney(journey)
  const next = { ...form, photo_ids: photoIds, journey }
  return { ...next, cover_photo_id: coverFor(next) }
}

// The public side as the form holds it now, in the stored shape. A year that
// is not a whole number becomes NaN, which the rules then refuse. The
// journey is part of it only when it holds something (a photo or a
// description): a public side without one is stored as it always was.
export function contentFromWebsiteForm(form) {
  const yearText = form.year.trim()
  const journey = settleJourney(projectJourneyOf(form))
  for (const key of projectJourneyNoteKeys) journey.notes[key] = journey.notes[key].trim()
  const content = {
    title: form.title.trim(),
    description: form.description.replace(/\r\n?/g, '\n').trim(),
    category: form.category,
    location: form.location.trim(),
    year: yearText === '' ? null : (/^\d{1,4}$/.test(yearText) ? Number(yearText) : Number.NaN),
    cover_photo_id: form.cover_photo_id,
    photo_ids: [...form.photo_ids],
  }
  if (projectJourneyHasContent({ journey })) content.journey = journey
  if (form.video) content.video = { id: form.video.id, seconds: form.video.seconds }
  return content
}

// Ticks or unticks a photo for the website. A photo that is no longer shown
// leaves the Build Journey too. `projectPhotoIds` gives the order.
export function toggleWebsitePhoto(form, photoId, projectPhotoIds) {
  const chosen = new Set(form.photo_ids)
  if (chosen.has(photoId)) chosen.delete(photoId)
  else chosen.add(photoId)
  const photoIds = projectPhotoIds.filter((id) => chosen.has(id))
  const journey = copyJourney(form.journey)
  for (const key of projectJourneyKeys) {
    if (journey[key] && !photoIds.includes(journey[key])) journey[key] = null
  }
  settleJourney(journey)
  const next = { ...form, photo_ids: photoIds, journey }
  return { ...next, cover_photo_id: coverFor(next) }
}

// Puts a photo into a place of the Build Journey, or empties the place
// (photoId null). The photo is ticked for the website with it: a journey
// photo must be one of the chosen photos. The photo that stood in a
// "journey only" place before (plan, on site, before) is unticked again
// when nothing else uses it, so taking a photo out of the journey never
// puts it into the gallery by itself.
export function placeJourneyPhoto(form, place, photoId, projectPhotoIds) {
  const next = photoId || null
  const previous = form.journey[place] ?? null
  if (previous === next) return form
  const journey = copyJourney(form.journey)
  journey[place] = next
  const chosen = new Set(form.photo_ids)
  if (next) chosen.add(next)
  if (
    previous && journeyOnlyPlaces.includes(place) && previous !== form.cover_photo_id
    && !projectJourneyKeys.some((key) => journey[key] === previous)
  ) {
    chosen.delete(previous)
  }
  // In the order of the project's photos; a photo uploaded this moment comes last.
  const order = next && !projectPhotoIds.includes(next) ? [...projectPhotoIds, next] : projectPhotoIds
  settleJourney(journey)
  const changed = { ...form, photo_ids: order.filter((id) => chosen.has(id)), journey }
  return { ...changed, cover_photo_id: coverFor(changed) }
}

// The description of a row ('plan', 'site', 'turnover', 'compare').
export function setJourneyNote(form, row, text) {
  const journey = copyJourney(form.journey)
  journey.notes[row] = text
  return { ...form, journey }
}

// The switch. It only goes on while every stage has a photo.
export function setJourneyShown(form, on) {
  const journey = copyJourney(form.journey)
  journey.shown = Boolean(on)
  return { ...form, journey: settleJourney(journey) }
}

// Takes everything of the Build Journey out of the form. Photos that were
// on the website for the journey alone are unticked.
export function clearJourney(form) {
  const gallery = new Set(projectGalleryPhotoIds(form))
  const next = { ...form, photo_ids: form.photo_ids.filter((id) => gallery.has(id)), journey: emptyProjectJourney() }
  return { ...next, cover_photo_id: coverFor(next) }
}

// Where the Build Journey of the form stands.
//   empty       nothing entered
//   incomplete  something entered, a stage still has no photo
//   ready       every stage has a photo, switched off
//   on          switched on
// `missing` names the stages without a photo.
export function journeyStatus(form) {
  const missing = projectJourneyMissingStages(form).map(placeLabel)
  if (!projectJourneyHasContent(form)) return { state: 'empty', missing }
  if (missing.length > 0) return { state: 'incomplete', missing }
  return { state: form.journey.shown ? 'on' : 'ready', missing }
}

// What a ticked photo does in the Build Journey: the names of its places
// ('' when it has none), and whether it is shown there only (not in the
// gallery).
export function journeyUseOf(form, photoId) {
  const places = projectJourneyKeys.filter((key) => form.journey[key] === photoId)
  return {
    label: places.map(placeLabel).join(' · '),
    only: places.length > 0 && form.photo_ids.includes(photoId) && !projectGalleryPhotoIds(form).includes(photoId),
  }
}

// "Bare shell", "Bare shell and Build-out", "Bare shell, Build-out and Turnover".
export function listInWords(words) {
  if (words.length < 2) return words.join('')
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

// The short mark on the Website tab button; '' while nothing is prepared.
export function websiteTabMark(state) {
  return {
    not_published: '',
    draft: 'Draft',
    published: 'Published',
    changed: 'Changes not published',
  }[state] ?? ''
}
