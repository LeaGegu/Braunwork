import assert from 'node:assert/strict'
import test from 'node:test'
import {
  changedProjectFields,
  describeProjectDates,
  describeProjectError,
  describeProjectListEmpty,
  emptyProjectForm,
  formatProjectDate,
  isProjectFormDirty,
  localToday,
  pageCount,
  photoFileProblem,
  planStatusChange,
  projectChangesFromForm,
  projectFromForm,
  projectSummaryTiles,
  projectToForm,
} from './projects.js'

const stored = {
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Corner house',
  project_type: 'renovation',
  location: 'Dasmariñas',
  status: 'ongoing',
  start_date: '2026-05-10',
  expected_completion_date: null,
  actual_completion_date: null,
  description: 'Kitchen\nand closets',
  internal_notes: '',
  updated_at: '2026-12-14T03:00:00.123456+00:00',
  photos: [],
}

test('form: a stored project fills the form; empty dates are empty text', () => {
  const form = projectToForm(stored)
  assert.equal(form.name, 'Corner house')
  assert.equal(form.expected_completion_date, '')
  assert.deepEqual(Object.keys(form), Object.keys(emptyProjectForm()))
})

test('form: an untouched form has no changes; spaces and line-break styles do not count', () => {
  const form = projectToForm(stored)
  assert.deepEqual(changedProjectFields(form, stored), [])
  assert.equal(isProjectFormDirty(form, stored), false)
  assert.deepEqual(changedProjectFields({ ...form, name: ' Corner house ', description: 'Kitchen\r\nand closets' }, stored), [])
  assert.deepEqual(changedProjectFields({ ...form, status: 'on_hold', expected_completion_date: '2026-09-01' }, stored), ['status', 'expected_completion_date'])
  assert.equal(isProjectFormDirty(emptyProjectForm(), null), false)
  assert.equal(isProjectFormDirty({ ...emptyProjectForm(), name: 'x' }, null), true)
})

test('form: a new project is sent cleaned; an edit sends only what changed', () => {
  const made = projectFromForm({ ...emptyProjectForm(), name: ' New ', project_type: 'other' })
  assert.deepEqual(made.errors, {})
  assert.equal(made.project.name, 'New')
  assert.equal(made.project.start_date, null)
  assert.ok(projectFromForm(emptyProjectForm()).errors.name)

  const edit = projectChangesFromForm({ ...projectToForm(stored), location: '', actual_completion_date: '2026-08-01' }, stored)
  assert.deepEqual(edit, { changes: { location: '', actual_completion_date: '2026-08-01' }, errors: {} })
  const cleared = projectChangesFromForm({ ...projectToForm({ ...stored, expected_completion_date: '2026-09-01' }), expected_completion_date: '' }, { ...stored, expected_completion_date: '2026-09-01' })
  assert.deepEqual(cleared.changes, { expected_completion_date: null })
  assert.ok(projectChangesFromForm({ ...projectToForm(stored), actual_completion_date: '2026-01-01' }, stored).errors.actual_completion_date)
})

test('dates are shown as plain calendar dates', () => {
  assert.equal(formatProjectDate('2026-12-04'), 'Dec 4, 2026')
  assert.equal(formatProjectDate(null), '')
  assert.equal(describeProjectDates(stored), 'Started May 10, 2026')
  assert.equal(describeProjectDates({ ...stored, expected_completion_date: '2026-09-01' }), 'May 10, 2026 – Sep 1, 2026 (expected)')
  assert.equal(describeProjectDates({ ...stored, actual_completion_date: '2026-08-20' }), 'May 10, 2026 – Aug 20, 2026')
  assert.equal(describeProjectDates({ start_date: null, expected_completion_date: '2026-09-01' }), 'Expected Sep 1, 2026')
  assert.equal(describeProjectDates({}), 'No dates yet')
  assert.equal(localToday(new Date(2026, 0, 5, 23, 59)), '2026-01-05')
})

test('summary tiles: total first, then the five statuses; a dash while unknown', () => {
  const tiles = projectSummaryTiles({ total: 7, planning: 1, ongoing: 2, on_hold: 0, completed: 3, cancelled: 1 })
  assert.deepEqual(tiles.map((tile) => [tile.key, tile.label, tile.count]), [
    ['', 'All projects', 7],
    ['planning', 'Planning', 1],
    ['ongoing', 'Ongoing', 2],
    ['on_hold', 'On Hold', 0],
    ['completed', 'Completed', 3],
    ['cancelled', 'Cancelled', 1],
  ])
  assert.deepEqual(projectSummaryTiles(null).map((tile) => tile.count), [null, null, null, null, null, null])
})

test('status change: Completed fills in today when no completion date is set', () => {
  const done = planStatusChange(stored, 'completed', '2026-12-14')
  assert.deepEqual(done.changes, { status: 'completed', actual_completion_date: '2026-12-14' })
  assert.match(done.note, /Dec 14, 2026/)
  assert.equal(done.title, 'Mark this project as Completed?')
  // An existing completion date is kept; a project starting later gets none.
  assert.deepEqual(planStatusChange({ ...stored, actual_completion_date: '2026-08-01' }, 'completed', '2026-12-14').changes, { status: 'completed' })
  assert.deepEqual(planStatusChange({ ...stored, start_date: '2027-01-01' }, 'completed', '2026-12-14').changes, { status: 'completed' })
  const reopened = planStatusChange({ ...stored, status: 'completed', actual_completion_date: '2026-08-01' }, 'ongoing', '2026-12-14')
  assert.deepEqual(reopened.changes, { status: 'ongoing' })
  assert.match(reopened.note, /stays as it is/)
  assert.match(planStatusChange(stored, 'cancelled').note, /stays in the list/)
  assert.equal(planStatusChange(stored, 'on_hold').note, '')
})

test('photo files are checked before upload', () => {
  assert.equal(photoFileProblem({ type: 'image/jpeg', size: 5000 }), '')
  assert.equal(photoFileProblem({ type: 'image/webp', size: 15 * 1024 * 1024 }), '')
  assert.match(photoFileProblem({ type: 'application/pdf', size: 5000 }), /JPEG, PNG or WebP/)
  assert.match(photoFileProblem({ type: 'image/gif', size: 5000 }), /JPEG, PNG or WebP/)
  assert.match(photoFileProblem({ type: 'image/png', size: 15 * 1024 * 1024 + 1 }), /15 MB/)
  assert.match(photoFileProblem({ type: 'image/png', size: 0 }), /empty/)
})

test('list: empty texts, page count and error texts', () => {
  assert.equal(describeProjectListEmpty({ search: '', status: '', type: '' }).title, 'No projects yet')
  assert.equal(describeProjectListEmpty({ search: 'x', status: '', type: '' }).title, 'No projects match')
  assert.equal(pageCount(0, 20), 0)
  assert.equal(pageCount(20, 20), 1)
  assert.equal(pageCount(21, 20), 2)
  assert.equal(describeProjectError({ status: 403, name: 'ProjectsApiError', message: 'x' }), 'You do not have permission to do this.')
  assert.equal(describeProjectError({ status: 409, name: 'ProjectsApiError', message: 'Changed.' }), 'Changed.')
  assert.equal(describeProjectError(new TypeError('Failed to fetch'), 'Fallback.'), 'Fallback.')
})
