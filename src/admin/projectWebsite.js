// Page logic for a project's Website tab (no React, no network): turning the
// stored public side into what the form holds and back. The rules themselves
// are in shared/projectWebsiteSpec.js.
import { projectJourneyKeys, projectJourneyOf } from '../../shared/projectWebsiteSpec.js'

// The places of a Build Journey as the form names them.
export const journeyPlaces = Object.freeze([
  { key: 'plan', label: 'Plan', hint: 'A drawing, a plan or a measurement.' },
  { key: 'site', label: 'On site', hint: 'The work under way.' },
  { key: 'turnover', label: 'Turnover', hint: 'The finished space.' },
  { key: 'before', label: 'Before', hint: 'The spot before the work.' },
  { key: 'after', label: 'After', hint: 'The same spot, from the same side, after the work.' },
])

// What the form holds for a stored (or starting) public side. Photos that
// are no longer part of the project are dropped, and the cover and the
// Build Journey follow.
export function websiteFormFrom(content, projectPhotoIds) {
  const known = new Set(projectPhotoIds)
  const photoIds = (Array.isArray(content?.photo_ids) ? content.photo_ids : []).filter((id) => known.has(id))
  const cover = photoIds.includes(content?.cover_photo_id) ? content.cover_photo_id : (photoIds[0] ?? null)
  const journey = projectJourneyOf(content)
  for (const key of projectJourneyKeys) {
    if (!photoIds.includes(journey[key])) journey[key] = null
  }
  return {
    title: typeof content?.title === 'string' ? content.title : '',
    description: typeof content?.description === 'string' ? content.description : '',
    category: typeof content?.category === 'string' ? content.category : '',
    location: typeof content?.location === 'string' ? content.location : '',
    year: Number.isInteger(content?.year) ? String(content.year) : '',
    cover_photo_id: cover,
    photo_ids: photoIds,
    journey,
  }
}

// The public side as the form holds it now, in the stored shape. A year that
// is not a whole number becomes NaN, which the rules then refuse. The
// journey is part of it only when a photo is chosen for it: a public side
// without one is stored as it always was.
export function contentFromWebsiteForm(form) {
  const yearText = form.year.trim()
  const journey = projectJourneyOf(form)
  const content = {
    title: form.title.trim(),
    description: form.description.replace(/\r\n?/g, '\n').trim(),
    category: form.category,
    location: form.location.trim(),
    year: yearText === '' ? null : (/^\d{1,4}$/.test(yearText) ? Number(yearText) : Number.NaN),
    cover_photo_id: form.cover_photo_id,
    photo_ids: [...form.photo_ids],
  }
  if (projectJourneyKeys.some((key) => journey[key])) content.journey = journey
  return content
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
