import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getDashboardNavigation,
  getDashboardNavigationGroups,
} from './dashboardNavigation.js'

test('admin navigation includes all seven tabs in order', () => {
  const navigation = getDashboardNavigation('admin')
  const labels = navigation.map((item) => item.label)
  assert.deepEqual(labels, [
    'Dashboard',
    'Inquiry Management',
    'Customer Management',
    'Project Management',
    'Staff Management',
    'Website Management',
    'Settings',
  ])
  assert.equal(
    navigation.find((item) => item.label === 'Staff Management').to,
    '/admin/staff',
  )
  assert.equal(
    navigation.find((item) => item.label === 'Inquiry Management').to,
    '/admin/inquiries',
  )
  assert.equal(
    getDashboardNavigation('admin', '/admin/inquiries/00000000')
      .find((item) => item.label === 'Inquiry Management').active,
    true,
  )
  assert.equal(
    getDashboardNavigation('admin', '/admin/staff')
      .find((item) => item.label === 'Staff Management').active,
    true,
  )
})

test('admin navigation is grouped into Overview, Business and Administration', () => {
  const groups = getDashboardNavigationGroups('admin')
  assert.deepEqual(
    groups.map((group) => [group.label, group.items.map((item) => item.label)]),
    [
      ['Overview', ['Dashboard', 'Inquiry Management']],
      ['Business', ['Customer Management', 'Project Management']],
      ['Administration', ['Staff Management', 'Website Management', 'Settings']],
    ],
  )
})

test('only unfinished modules are marked as planned', () => {
  const planned = getDashboardNavigation('admin')
    .filter((item) => item.planned)
    .map((item) => [item.label, item.to])
  assert.deepEqual(planned, [
    ['Settings', '/admin/settings'],
  ])
  // Customers is a working page; it stays highlighted on a customer's page.
  const customers = getDashboardNavigation('admin', '/admin/customers/10000000-0000-4000-8000-000000000001')
    .find((item) => item.label === 'Customer Management')
  assert.equal(customers.planned, false)
  assert.equal(customers.active, true)
  // Projects is a working page for admins and staff (the page asks the
  // server who may edit); it stays highlighted on a project's own page.
  for (const role of ['admin', 'staff']) {
    const projects = getDashboardNavigation(role, '/admin/projects/10000000-0000-4000-8000-000000000001')
      .find((item) => item.label === 'Project Management')
    assert.equal(projects.planned, false, role)
    assert.equal(projects.active, true, role)
  }
  assert.equal(
    getDashboardNavigation('admin', '/admin/projects').find((item) => item.label === 'Project Management').active,
    true,
  )
  // W1: Website Management is a working page, visible to admins and staff
  // (the page checks website access with the server).
  for (const role of ['admin', 'staff']) {
    const website = getDashboardNavigation(role).find((item) => item.label === 'Website Management')
    assert.equal(website.planned, false, role)
  }
  assert.equal(
    getDashboardNavigation('admin', '/admin/settings')
      .find((item) => item.label === 'Settings').active,
    true,
  )
})

test('staff navigation does not include staff management', () => {
  // Without inquiry permission there is no customer access either.
  const labels = getDashboardNavigation('staff').map((item) => item.label)
  assert.deepEqual(labels, [
    'Dashboard',
    'Project Management',
    'Website Management',
    'Settings',
  ])
})

test('staff with inquiry permission can access the inquiry workspace', () => {
  const labels = getDashboardNavigation('staff', '/admin', true)
    .map((item) => item.label)
  assert.deepEqual(labels, [
    'Dashboard',
    'Inquiry Management',
    'Customer Management',
    'Project Management',
    'Website Management',
    'Settings',
  ])
})
