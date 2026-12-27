// Page logic of the admin Projects page (no React here, so it can be
// tested on its own). The rules for a project live in
// shared/projectSpec.js; the backend and the database apply them again.

import {
  projectFields,
  projectActiveFilter,
  projectActiveStatuses,
  projectStatusLabel,
  validateProject,
} from '../../shared/projectSpec.js'

export const initialProjectFilters = Object.freeze({ search: '', status: '', type: '', sort: 'recently_updated', featured: false })

export const projectSortOptions = Object.freeze([
  { value: 'recently_updated', label: 'Recently updated' },
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'name', label: 'Name (A to Z)' },
  { value: 'start_date', label: 'Start date' },
])

// Photo files the page offers to upload (the server checks the real
// content of each file again).
export const projectPhotoTypes = Object.freeze(['image/jpeg', 'image/png', 'image/webp'])
export const projectPhotoMaxBytes = 15 * 1024 * 1024

export function emptyProjectForm() {
  return {
    name: '',
    project_type: '',
    location: '',
    status: 'planning',
    start_date: '',
    expected_completion_date: '',
    actual_completion_date: '',
    description: '',
    internal_notes: '',
  }
}

export function projectToForm(project) {
  const form = emptyProjectForm()
  for (const key of projectFields) {
    form[key] = project?.[key] ?? ''
  }
  return form
}

// The cleaned value of every field, as the server would store it.
function cleaned(form) {
  return validateProject(form).value
}

// The fields of the form that differ from the stored project.
export function changedProjectFields(form, project) {
  const now = cleaned(form)
  const before = cleaned(projectToForm(project))
  return projectFields.filter((key) => {
    const [a, b] = [
      Object.hasOwn(now, key) ? now[key] : form[key],
      Object.hasOwn(before, key) ? before[key] : project?.[key] ?? null,
    ]
    return a !== b
  })
}

export function isProjectFormDirty(form, project) {
  if (!project) {
    const empty = emptyProjectForm()
    return projectFields.some((key) => String(form[key] ?? '').trim() !== empty[key])
  }
  return changedProjectFields(form, project).length > 0
}

// What to send for a new project: { project, errors }.
export function projectFromForm(form) {
  const { value, errors } = validateProject(form)
  return { project: value, errors }
}

// What to send for an edit: only the changed fields. { changes, errors }.
export function projectChangesFromForm(form, project) {
  const { errors } = validateProject(form)
  const value = cleaned(form)
  const changes = {}
  for (const key of changedProjectFields(form, project)) {
    if (Object.hasOwn(value, key)) changes[key] = value[key]
  }
  return { changes, errors }
}

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "2026-12-14" -> "Dec 14, 2026". A plain calendar date, no time zone.
export function formatProjectDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '')
  if (!match) return ''
  return `${monthNames[Number(match[2]) - 1]} ${Number(match[3])}, ${match[1]}`
}

// One line about the dates of a project, for the list.
export function describeProjectDates(project) {
  const start = formatProjectDate(project.start_date)
  const actual = formatProjectDate(project.actual_completion_date)
  const expected = formatProjectDate(project.expected_completion_date)
  if (actual) return start ? `${start} – ${actual}` : `Completed ${actual}`
  if (start && expected) return `${start} – ${expected} (expected)`
  if (start) return `Started ${start}`
  if (expected) return `Expected ${expected}`
  return 'No dates yet'
}

// When something was saved, in the viewer's own time zone.
export function formatProjectTimestamp(value, locale = 'en-PH') {
  const date = new Date(value)
  if (!value || Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

// Today's calendar date where the person is, as YYYY-MM-DD.
export function localToday(now = new Date()) {
  const pad = (number) => String(number).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

// The row above the list: every project, the active ones (Planning,
// Ongoing and On Hold together) and the completed ones. Cancelled is shown
// only while there is a cancelled project, or while the list is filtered by
// it; the same goes for a single active status the list is filtered by.
// Featured (the projects with a star, shown first on the website) is shown
// while there is one, or while the list is filtered by it.
export function projectSummaryTiles(summary, filters = {}) {
  const chosen = filters.featured ? '' : (filters.status ?? '')
  const count = (key) => (Number.isInteger(summary?.[key]) ? summary[key] : null)
  const parts = projectActiveStatuses.map(count)
  const tile = (status) => ({ key: status, label: projectStatusLabel(status), count: count(status), total: false })
  return [
    { key: '', label: 'All projects', count: count('total'), total: true },
    { key: projectActiveFilter, label: 'Active', count: parts.includes(null) ? null : parts.reduce((sum, part) => sum + part, 0), total: false },
    ...(projectActiveStatuses.includes(chosen) ? [tile(chosen)] : []),
    tile('completed'),
    ...(count('cancelled') > 0 || chosen === 'cancelled' ? [tile('cancelled')] : []),
    ...(count('featured') > 0 || (filters.featured && count('featured') !== null)
      ? [{ key: 'featured', label: 'Featured', count: count('featured'), total: false, featured: true }]
      : []),
  ]
}

// The filters after a click in that row, and whether a button of the row
// shows as chosen. Featured and a status are not combined by the row.
export function tileFilters(filters, tile) {
  return { ...filters, status: tile.featured ? '' : tile.key, featured: Boolean(tile.featured) }
}

export function tileChosen(filters, tile) {
  return tile.featured ? Boolean(filters.featured) : !filters.featured && (filters.status ?? '') === tile.key
}

// --- Featured projects: the star beside a project ------------------------
// A project that is on the website can be featured: the featured projects
// are shown first on the website, in the order they were starred; every
// other project follows newest first. Administrators switch the star; the
// server and the database decide again.

// What stands beside a project in the list. null: nothing (the project is
// not on the website, or nothing can be featured on this system).
// info: the list's `featured` ({ count, limit }) or null.
export function projectStar(project, info, isAdmin) {
  if (!info || project?.on_website !== true) return null
  const place = Number.isInteger(project.featured_place) ? project.featured_place : null
  if (!isAdmin) {
    return place ? { featured: true, place, canToggle: false, label: `Featured on the website, place ${place} of ${info.count}` } : null
  }
  return place
    ? {
      featured: true,
      place,
      canToggle: true,
      label: `Take the star off ${project.name}`,
      title: `Featured on the website, place ${place} of ${info.count}. Click to take the star off.`,
    }
    : {
      featured: false,
      place: null,
      canToggle: true,
      label: `Feature ${project.name} on the website`,
      title: 'Feature on the website: shown before the other projects.',
    }
}

// Whether the list shows a column of stars.
export function listHasStars(list, isAdmin) {
  return Boolean(list?.featured) && list.items.some((project) => projectStar(project, list.featured, isAdmin))
}

// Why a project cannot get a star right now, or ''.
export function starProblem(project, info) {
  if (!Number.isInteger(project?.featured_place) && info && info.count >= info.limit) {
    return `${info.limit} projects are featured already. Take the star off one of them first.`
  }
  return ''
}

// The list after the server saved a star. saved: { featured, place, count }.
// A project that lost its star hands its place to the ones after it, and
// leaves a list that shows only the featured projects.
export function listAfterStar(list, projectId, saved, { onlyFeatured = false } = {}) {
  const before = list.items.find((project) => project.id === projectId)
  if (!before || !list.featured) return list
  const left = Number.isInteger(before.featured_place) && !saved.featured ? before.featured_place : null
  let items = list.items.map((project) => {
    if (project.id === projectId) return { ...project, featured_place: saved.featured ? saved.place : null }
    return left && Number.isInteger(project.featured_place) && project.featured_place > left
      ? { ...project, featured_place: project.featured_place - 1 }
      : project
  })
  let total = list.total
  if (onlyFeatured && !saved.featured) {
    items = items.filter((project) => project.id !== projectId)
    total = Math.max(0, total - 1)
  }
  return { ...list, items, total, featured: { ...list.featured, count: saved.count } }
}

// What the page says after a star was saved.
export function starSavedText(project, saved) {
  return saved.featured
    ? `“${project.name}” is featured on the website now (${saved.place} of ${saved.count}).`
    : `“${project.name}” is no longer featured.`
}

// What a status change sends, and what the page asks first. Marking a
// project Completed fills in today's date when there is no actual
// completion date yet (and the project did not start after today).
export function planStatusChange(project, status, today = localToday()) {
  const changes = { status }
  const label = projectStatusLabel(status)
  let note = ''
  if (status === 'completed' && !project.actual_completion_date && (!project.start_date || project.start_date <= today)) {
    changes.actual_completion_date = today
    note = `The actual completion date will be set to today (${formatProjectDate(today)}). You can change it by editing the project.`
  } else if (status !== 'completed' && project.status === 'completed' && project.actual_completion_date) {
    note = `The actual completion date (${formatProjectDate(project.actual_completion_date)}) stays as it is. Edit the project to change or clear it.`
  } else if (status === 'cancelled') {
    note = 'The project stays in the list with all its details and photos. You can change the status again later.'
  }
  return {
    changes,
    title: `Mark this project as ${label}?`,
    description: `“${project.name}” is ${projectStatusLabel(project.status)} now.`,
    note,
    confirmLabel: `Mark as ${label}`,
  }
}

// Why a chosen file is not uploaded, or '' when it can be.
export function photoFileProblem(file) {
  if (!file || !projectPhotoTypes.includes(file.type)) {
    return 'Use a JPEG, PNG or WebP photo.'
  }
  if (file.size > projectPhotoMaxBytes) {
    return 'This photo is larger than 15 MB.'
  }
  if (file.size === 0) {
    return 'This file is empty.'
  }
  return ''
}

// A project film: MP4 or MOV, up to 100 MB (the server checks again and
// also the length, at most 2 minutes).
export const projectFilmTypes = Object.freeze(['video/mp4', 'video/quicktime'])
export const projectFilmMaxBytes = 100 * 1024 * 1024

// Why a chosen film is not uploaded, or '' when it can be.
export function filmFileProblem(file) {
  if (!file || !projectFilmTypes.includes(file.type)) {
    return 'Use an MP4 or MOV film.'
  }
  if (file.size > projectFilmMaxBytes) {
    return 'This film is larger than 100 MB. Use a shorter one.'
  }
  if (file.size === 0) {
    return 'This file is empty.'
  }
  return ''
}

export function describeProjectListEmpty(filters) {
  if (filters.featured && !filters.search && !filters.type) {
    return { title: 'No featured projects', text: 'Click the star beside a project that is on the website to show it first there.' }
  }
  return filters.search || filters.status || filters.type || filters.featured
    ? { title: 'No projects match', text: 'Try another search, or clear the filters.' }
    : { title: 'No projects yet', text: 'Projects you create will appear here.' }
}

export function pageCount(total, pageSize) {
  return total > 0 && pageSize > 0 ? Math.ceil(total / pageSize) : 0
}

// What the page says when a request failed.
export function describeProjectError(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.status === 403) return 'You do not have permission to do this.'
  if (error?.status === 401) return 'Your session has ended. Sign in again.'
  if (typeof error?.message === 'string' && error.message && error.name === 'ProjectsApiError') return error.message
  return fallback
}
