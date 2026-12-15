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
// needs is checked by projectWebsitePublishProblems.
export function validateProjectWebsite(input) {
  const errors = {}
  const value = {}
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { value, errors: { form: 'The website details are invalid.' } }
  }
  const keys = Object.keys(input)
  if (keys.length !== projectWebsiteFields.length || keys.some((key) => !projectWebsiteFields.includes(key))) {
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
// be (it is then not shown at all).
export function publicProject(slug, content, publishedAt = null) {
  if (!isProjectSlug(slug)) return null
  const { value, errors } = validateProjectWebsite(content)
  if (Object.keys(errors).length > 0 || value.title === '' || !value.cover_photo_id || value.photo_ids.length === 0) {
    return null
  }
  return {
    slug,
    title: value.title,
    description: value.description,
    category: value.category,
    category_label: value.category ? projectTypeLabel(value.category) : '',
    location: value.location,
    year: value.year,
    cover_photo_id: value.cover_photo_id,
    photo_ids: value.photo_ids,
    published_at: typeof publishedAt === 'string' ? publishedAt : null,
  }
}

// Draft and published copy hold the same thing?
export function sameProjectWebsite(a, b) {
  if (!a || !b) return false
  return projectWebsiteFields.every((key) => (key === 'photo_ids'
    ? Array.isArray(a.photo_ids) && Array.isArray(b.photo_ids) && a.photo_ids.length === b.photo_ids.length && a.photo_ids.every((id, i) => id === b.photo_ids[i])
    : a[key] === b[key]))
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
