import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  isProjectDate,
  projectFields,
  projectLimits,
  projectStatuses,
  projectStatusLabel,
  projectTypeKeys,
  projectTypeLabel,
  validateProject,
} from './projectSpec.js'

test('statuses and types: the five statuses the owner named, with labels', () => {
  assert.deepEqual(projectStatuses, ['planning', 'ongoing', 'on_hold', 'completed', 'cancelled'])
  assert.deepEqual(projectStatuses.map(projectStatusLabel), ['Planning', 'Ongoing', 'On Hold', 'Completed', 'Cancelled'])
  assert.equal(projectStatusLabel('nonsense'), 'Unknown')
  assert.ok(projectTypeKeys.includes('other'))
  assert.equal(projectTypeLabel('renovation'), 'Renovation')
  assert.equal(projectTypeLabel('nonsense'), 'Other')
  // The database accepts a type key of this shape (p1_projects.sql).
  for (const key of projectTypeKeys) assert.match(key, /^[a-z][a-z_]{1,39}$/)
})

test('dates: real calendar dates only', () => {
  assert.equal(isProjectDate('2026-12-14'), true)
  assert.equal(isProjectDate('2028-02-29'), true)
  for (const bad of ['2026-02-30', '2026-13-01', '1999-12-31', '2101-01-01', '14/12/2026', '2026-1-5', '', null, 20261214]) {
    assert.equal(isProjectDate(bad), false, String(bad))
  }
})

test('a new project needs only a name and a type; the rest gets safe defaults', () => {
  const { value, errors } = validateProject({ name: '  Corner house  ', project_type: 'renovation' })
  assert.deepEqual(errors, {})
  assert.deepEqual(value, {
    name: 'Corner house',
    project_type: 'renovation',
    location: '',
    status: 'planning',
    start_date: null,
    expected_completion_date: null,
    actual_completion_date: null,
    description: '',
    internal_notes: '',
  })
  assert.deepEqual(Object.keys(validateProject({}).errors).sort(), ['name', 'project_type'])
})

test('text is trimmed and limited; line breaks only where they belong', () => {
  const long = (count) => 'x'.repeat(count)
  assert.ok(validateProject({ name: long(projectLimits.name + 1), project_type: 'other' }).errors.name)
  assert.deepEqual(validateProject({ name: long(projectLimits.name), project_type: 'other' }).errors, {})
  assert.ok(validateProject({ name: 'two\nlines', project_type: 'other' }).errors.name)
  assert.ok(validateProject({ name: 'X', project_type: 'other', location: 'a\tb' }).errors.location)
  assert.ok(validateProject({ name: 'X', project_type: 'other', description: long(projectLimits.description + 1) }).errors.description)
  assert.ok(validateProject({ name: 'X', project_type: 'other', internal_notes: 'bell\u0007' }).errors.internal_notes)
  const { value, errors } = validateProject({ name: 'X', project_type: 'other', description: ' a\r\nb\tc ', internal_notes: 'n\rm' })
  assert.deepEqual(errors, {})
  assert.equal(value.description, 'a\nb\tc')
  assert.equal(value.internal_notes, 'n\nm')
  assert.ok(validateProject({ name: 'X', project_type: 'other', status: 'done' }).errors.status)
  assert.ok(validateProject({ name: 'X', project_type: 'castle' }).errors.project_type)
  assert.ok(validateProject({ name: 5, project_type: 'other' }).errors.name)
})

test('dates: empty means none; completion is never before the start', () => {
  const base = { name: 'X', project_type: 'other' }
  assert.equal(validateProject({ ...base, start_date: '' }).value.start_date, null)
  assert.ok(validateProject({ ...base, start_date: 'soon' }).errors.start_date)
  assert.ok(validateProject({ ...base, start_date: '2026-05-02', expected_completion_date: '2026-05-01' }).errors.expected_completion_date)
  assert.ok(validateProject({ ...base, start_date: '2026-05-02', actual_completion_date: '2026-05-01' }).errors.actual_completion_date)
  assert.deepEqual(validateProject({ ...base, start_date: '2026-05-02', expected_completion_date: '2026-05-02', actual_completion_date: '2026-06-01' }).errors, {})
  // The actual date may be before the expected one (finished early).
  assert.deepEqual(validateProject({ ...base, expected_completion_date: '2026-09-01', actual_completion_date: '2026-08-01' }).errors, {})
})

test('nothing but the nine fields can be set', () => {
  assert.equal(projectFields.length, 9)
  for (const extra of ['id', 'created_by', 'updated_by', 'created_at', 'updated_at', 'customer_id', '__proto__x']) {
    assert.ok(validateProject({ name: 'X', project_type: 'other', [extra]: 'x' }).errors.form, extra)
  }
  for (const bad of [null, 'text', [], 5]) {
    assert.ok(validateProject(bad).errors.form)
  }
})

test('an edit checks only what was sent, and uses the stored dates for the date rule', () => {
  const current = { start_date: '2026-05-10', expected_completion_date: null, actual_completion_date: null }
  assert.deepEqual(validateProject({ status: 'ongoing' }, { partial: true, current }), { value: { status: 'ongoing' }, errors: {} })
  assert.ok(validateProject({ actual_completion_date: '2026-05-01' }, { partial: true, current }).errors.actual_completion_date)
  assert.deepEqual(validateProject({ actual_completion_date: '2026-05-10' }, { partial: true, current }).errors, {})
  // Moving the start date after a stored completion date is refused too.
  assert.ok(validateProject({ start_date: '2026-07-01' }, {
    partial: true,
    current: { ...current, expected_completion_date: '2026-06-01' },
  }).errors.expected_completion_date)
  assert.ok(validateProject({ name: '' }, { partial: true, current }).errors.name)
})

test('the database script uses the same fixed values and lengths', () => {
  const sql = fs.readFileSync(new URL('../backend/sql/p1_projects.sql', import.meta.url), 'utf8')
  assert.ok(sql.includes(`status IN (${projectStatuses.map((status) => `'${status}'`).join(', ')})`))
  assert.ok(sql.includes(`char_length(name) BETWEEN 1 AND ${projectLimits.name}`))
  assert.ok(sql.includes(`char_length(location) <= ${projectLimits.location}`))
  assert.ok(sql.includes(`char_length(description) <= ${projectLimits.description}`))
  assert.ok(sql.includes(`char_length(internal_notes) <= ${projectLimits.internalNotes}`))
  assert.ok(sql.includes(`>= ${projectLimits.photosPerProject} THEN`))
  // The columns a signed-in person may fill in are exactly the nine fields.
  const granted = [...sql.matchAll(/GRANT (?:INSERT|UPDATE) \(([^)]+)\)\s+ON TABLE public\.projects TO authenticated/g)]
  assert.equal(granted.length, 2)
  for (const match of granted) {
    assert.deepEqual(match[1].split(',').map((column) => column.trim()).sort(), [...projectFields].sort())
  }
})
