import assert from 'node:assert/strict'
import test from 'node:test'
import { activityLink, appendActivityPage, describeActivity, formatActivityTime } from './activityText.js'

const id = '10000000-0000-4000-8000-000000000001'
const entry = (action, target_type, target_label, changes = {}) => ({
  entry_key: 'a1', occurred_at: '2026-12-16T10:03:00Z', actor_name: 'Admin User', action, target_type, target_id: id, target_label, changes,
})

test('a customer is named by the label the server gives (its current name); a rename says only "Name changed"', () => {
  const said = describeActivity(entry('customer_updated', 'customer', 'Current Name', { name: 'changed', company: 'changed' }))
  assert.equal(said.kind, 'Customer')
  assert.equal(said.title, 'Edited customer Current Name')
  assert.deepEqual(said.details, ['Name changed', 'Company changed'])
})

test('a contact change shows only its kind', () => {
  assert.deepEqual(describeActivity(entry('customer_updated', 'customer', 'C', { contact: { kind: 'email', change: 'removed' } })).details,
    ['An email address was removed'])
  assert.deepEqual(describeActivity(entry('customer_updated', 'customer', 'C', { contact: { kind: 'phone', change: 'added' } })).details,
    ['A phone number was added'])
})

test('archive and restore', () => {
  assert.equal(describeActivity(entry('customer_archived', 'customer', 'C')).title, 'Archived customer C')
  assert.equal(describeActivity(entry('customer_restored', 'customer', 'C')).title, 'Restored customer C')
})

test('projects: changes, status, website', () => {
  const edited = describeActivity(entry('project_updated', 'project', 'P', {
    name: 'changed', project_type: { old: 'renovation', new: 'interior_design' }, start_date: { old: null, new: '2026-12-01' }, location: 'changed', internal_notes: 'changed',
  }))
  assert.deepEqual(edited.details, ['Name changed', 'Type: Renovation → Interior Design', 'Location changed', 'Start date: no date → 2026-12-01', 'Internal notes changed'])
  assert.deepEqual(describeActivity(entry('project_status_changed', 'project', 'P', { status: { old: 'planning', new: 'on_hold' } })).details, ['Status: Planning → On Hold'])
  assert.deepEqual(describeActivity(entry('project_published', 'project', 'P', { public_title: 'Public', address: 'public' })).details,
    ['Public title: Public', 'Address: /portfolio/public'])
  assert.equal(describeActivity(entry('project_unpublished', 'project', 'P')).title, 'Took project P off the website')
})

test('staff, website and inquiries', () => {
  assert.deepEqual(describeActivity(entry('staff_role_changed', 'staff', 'S', { role: { old: 'staff', new: 'admin' } })).details, ['Role: Staff → Administrator'])
  assert.deepEqual(describeActivity(entry('staff_invited', 'staff', 'S', { role: 'staff', can_manage_inquiries: false })).details, ['Role: Staff', 'Cannot manage inquiries'])
  assert.equal(describeActivity({ ...entry('website_published', 'website_page', 'home'), target_id: 'home' }).title, 'Published the website section Home')
  assert.deepEqual(describeActivity(entry('inquiry_status_changed', 'inquiry', 'Kitchen', { status: { old: 'new', new: 'in_progress' } })).details, ['Status: New → In Progress'])
  assert.equal(describeActivity(entry('staff_website_access_auto_removed', 'staff', 'S')).title, 'Website access of S was removed automatically')
})

test('unknown actions and odd data do not break the page', () => {
  assert.equal(describeActivity(entry('something_new', 'x', '')).title, 'Other activity')
  assert.equal(describeActivity(null).title, 'Other activity')
  assert.deepEqual(describeActivity(entry('project_updated', 'project', 'P', 'not an object')).details, [])
})

test('links open the record', () => {
  assert.equal(activityLink(entry('customer_updated', 'customer', 'C')), `/admin/customers/${id}`)
  assert.equal(activityLink(entry('project_updated', 'project', 'P')), `/admin/projects/${id}`)
  assert.equal(activityLink(entry('inquiry_status_changed', 'inquiry', 'I')), `/admin/inquiries/${id}`)
  assert.equal(activityLink(entry('staff_activated', 'staff', 'S')), '/admin/settings/team')
  assert.equal(activityLink({ ...entry('website_published', 'website_page', 'home'), target_id: 'home' }), '/admin/website')
})

test('times are shown readably, and nothing for a broken time', () => {
  assert.match(formatActivityTime('2026-12-16T10:03:00Z', 'en-PH'), /2026/)
  assert.equal(formatActivityTime('not a time'), '')
})

test('"Load more" keeps each entry once when the list moved down while it was open', () => {
  const page1 = [{ entry_key: 'a3' }, { entry_key: 'a2' }]
  const page2 = [{ entry_key: 'a2' }, { entry_key: 'a1' }]
  assert.deepEqual(appendActivityPage(page1, page2).map((e) => e.entry_key), ['a3', 'a2', 'a1'])
  assert.deepEqual(appendActivityPage([], page2).map((e) => e.entry_key), ['a2', 'a1'])
})
