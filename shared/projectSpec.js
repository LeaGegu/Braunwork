// Rules for an internal project record (Projects page). One description,
// used by the admin form, by the backend and, for the fixed values and the
// lengths, by the database script backend/sql/p1_projects.sql (a test
// compares the two).
//
// A project here is INTERNAL: nothing in this record is public. The public
// side of a project (title, text and photos for the Portfolio) will live in
// its own place and is decided on the project's Website tab (not built yet).

export const projectStatuses = Object.freeze(['planning', 'ongoing', 'on_hold', 'completed', 'cancelled'])

export const projectStatusLabels = Object.freeze({
  planning: 'Planning',
  ongoing: 'Ongoing',
  on_hold: 'On Hold',
  completed: 'Completed',
  cancelled: 'Cancelled',
})

// Work that is neither finished nor cancelled. The Projects overview shows
// these three as one group, "Active" (the Dashboard counts them the same
// way); the list filter `status=active` asks for them together. A display
// group only: a project still stores one of the five statuses above.
export const projectActiveStatuses = Object.freeze(['planning', 'ongoing', 'on_hold'])
export const projectActiveFilter = 'active'

// What the list filter accepts for the status: a status or the group.
export function isProjectStatusFilter(value) {
  return value === projectActiveFilter || projectStatuses.includes(value)
}

// The kinds of work Braunwork lists on its website, plus "Other".
export const projectTypes = Object.freeze([
  Object.freeze({ key: 'residential_construction', label: 'Residential Construction' }),
  Object.freeze({ key: 'modular_cabinetry', label: 'Modular Cabinetry' }),
  Object.freeze({ key: 'interior_fit_out', label: 'Interior Fit-out' }),
  Object.freeze({ key: 'renovation', label: 'Renovation' }),
  Object.freeze({ key: 'interior_design', label: 'Interior Design' }),
  Object.freeze({ key: 'commercial_installation', label: 'Office / Store Installation' }),
  Object.freeze({ key: 'other', label: 'Other' }),
])

export const projectTypeKeys = Object.freeze(projectTypes.map((type) => type.key))

export const projectLimits = Object.freeze({
  name: 160,
  location: 200,
  description: 4000,
  internalNotes: 8000,
  photosPerProject: 60,
  search: 100,
})

export const projectSorts = Object.freeze(['recently_updated', 'newest', 'oldest', 'name', 'start_date'])

// The fields a person fills in. Everything else (id, who, when) is set by
// the database.
export const projectFields = Object.freeze([
  'name',
  'project_type',
  'location',
  'status',
  'start_date',
  'expected_completion_date',
  'actual_completion_date',
  'description',
  'internal_notes',
])

export function projectStatusLabel(status) {
  return projectStatusLabels[status] ?? 'Unknown'
}

export function projectTypeLabel(key) {
  return projectTypes.find((type) => type.key === key)?.label ?? 'Other'
}

const controlCharacters = /\p{Cc}/u
// Control characters other than line breaks and tabs.
const controlExceptBreaks = /[^\P{Cc}\n\t]/u
const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/

function characters(value) {
  return [...value].length
}

// A real calendar date between 2000 and 2100, written YYYY-MM-DD.
export function isProjectDate(value) {
  if (typeof value !== 'string') return false
  const match = datePattern.exec(value)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  if (year < 2000 || year > 2100) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function lineText(value, max, { required = false } = {}) {
  if (typeof value !== 'string') return { error: 'Enter text.' }
  const text = value.trim()
  if (required && text === '') return { error: 'Required.' }
  if (characters(text) > max) return { error: `Use at most ${max} characters.` }
  if (controlCharacters.test(text)) return { error: 'Remove line breaks and tabs.' }
  return { value: text }
}

function longText(value, max) {
  if (typeof value !== 'string') return { error: 'Enter text.' }
  const text = value.replace(/\r\n?/g, '\n').trim()
  if (characters(text) > max) return { error: `Use at most ${max} characters.` }
  if (controlExceptBreaks.test(text)) return { error: 'Remove the unusual characters.' }
  return { value: text }
}

function dateValue(value) {
  if (value === null || value === undefined || value === '') return { value: null }
  if (!isProjectDate(value)) return { error: 'Enter a valid date.' }
  return { value }
}

// Checks one project as a person entered it. Returns { value, errors }:
// value is the cleaned record (trimmed text, null for an empty date) and is
// only meaningful when errors is empty. With partial: true only the fields
// that are present are checked (an edit of some fields); the date-order
// rules then use `current` for the dates that were not sent.
export function validateProject(input, { partial = false, current = null } = {}) {
  const errors = {}
  const value = {}
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { value, errors: { form: 'The project is invalid.' } }
  }
  const unknown = Object.keys(input).filter((key) => !projectFields.includes(key))
  if (unknown.length > 0) {
    return { value, errors: { form: 'The project is invalid.' } }
  }
  const has = (key) => Object.hasOwn(input, key)
  const take = (key, result) => {
    if (result.error) errors[key] = result.error
    else value[key] = result.value
  }

  if (has('name') || !partial) take('name', lineText(input.name ?? '', projectLimits.name, { required: true }))
  if (has('project_type') || !partial) {
    if (projectTypeKeys.includes(input.project_type)) value.project_type = input.project_type
    else errors.project_type = 'Choose a project type.'
  }
  if (has('location')) take('location', lineText(input.location, projectLimits.location))
  else if (!partial) value.location = ''
  if (has('status')) {
    if (projectStatuses.includes(input.status)) value.status = input.status
    else errors.status = 'Choose a status.'
  } else if (!partial) value.status = 'planning'
  for (const key of ['start_date', 'expected_completion_date', 'actual_completion_date']) {
    if (has(key)) take(key, dateValue(input[key]))
    else if (!partial) value[key] = null
  }
  if (has('description')) take('description', longText(input.description, projectLimits.description))
  else if (!partial) value.description = ''
  if (has('internal_notes')) take('internal_notes', longText(input.internal_notes, projectLimits.internalNotes))
  else if (!partial) value.internal_notes = ''

  const dateOf = (key) => (Object.hasOwn(value, key) ? value[key] : current?.[key] ?? null)
  const start = dateOf('start_date')
  const expected = dateOf('expected_completion_date')
  const actual = dateOf('actual_completion_date')
  if (start && expected && expected < start && !errors.expected_completion_date && !errors.start_date) {
    errors.expected_completion_date = 'The expected completion date is before the start date.'
  }
  if (start && actual && actual < start && !errors.actual_completion_date && !errors.start_date) {
    errors.actual_completion_date = 'The actual completion date is before the start date.'
  }
  return { value, errors }
}
