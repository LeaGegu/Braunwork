// Page logic for a project's Website tab (no React, no network): turning the
// stored public side into what the form holds and back. The rules themselves
// are in shared/projectWebsiteSpec.js.

// What the form holds for a stored (or starting) public side. Photos that
// are no longer part of the project are dropped, and the cover follows.
export function websiteFormFrom(content, projectPhotoIds) {
  const known = new Set(projectPhotoIds)
  const photoIds = (Array.isArray(content?.photo_ids) ? content.photo_ids : []).filter((id) => known.has(id))
  const cover = photoIds.includes(content?.cover_photo_id) ? content.cover_photo_id : (photoIds[0] ?? null)
  return {
    title: typeof content?.title === 'string' ? content.title : '',
    description: typeof content?.description === 'string' ? content.description : '',
    category: typeof content?.category === 'string' ? content.category : '',
    location: typeof content?.location === 'string' ? content.location : '',
    year: Number.isInteger(content?.year) ? String(content.year) : '',
    cover_photo_id: cover,
    photo_ids: photoIds,
  }
}

// The public side as the form holds it now, in the stored shape. A year that
// is not a whole number becomes NaN, which the rules then refuse.
export function contentFromWebsiteForm(form) {
  const yearText = form.year.trim()
  return {
    title: form.title.trim(),
    description: form.description.replace(/\r\n?/g, '\n').trim(),
    category: form.category,
    location: form.location.trim(),
    year: yearText === '' ? null : (/^\d{1,4}$/.test(yearText) ? Number(yearText) : Number.NaN),
    cover_photo_id: form.cover_photo_id,
    photo_ids: [...form.photo_ids],
  }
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
