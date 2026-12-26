import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getDashboardNavigation,
  getDashboardNavigationGroups,
  usesDarkLook,
} from './dashboardNavigation.js'

test('admin navigation includes all six tabs in order', () => {
  const navigation = getDashboardNavigation('admin')
  const labels = navigation.map((item) => item.label)
  assert.deepEqual(labels, [
    'Dashboard',
    'Inquiry Management',
    'Customer Management',
    'Project Management',
    'Website Management',
    'Settings',
  ])
  // Staff Management is the Team tab of Settings since 2026-12-16.
  assert.equal(
    navigation.find((item) => item.label === 'Settings').to,
    '/admin/settings',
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
  for (const path of ['/admin/staff', '/admin/settings/team', '/admin/settings/activity', '/admin/settings/system']) {
    assert.equal(
      getDashboardNavigation('admin', path).find((item) => item.label === 'Settings').active,
      true,
      path,
    )
  }
})

test('admin navigation is grouped into Overview, Business and Administration', () => {
  const groups = getDashboardNavigationGroups('admin')
  assert.deepEqual(
    groups.map((group) => [group.label, group.items.map((item) => item.label)]),
    [
      ['Overview', ['Dashboard', 'Inquiry Management']],
      ['Business', ['Customer Management', 'Project Management']],
      ['Administration', ['Website Management', 'Settings']],
    ],
  )
})

test('no module is marked as planned any more', () => {
  const planned = getDashboardNavigation('admin')
    .filter((item) => item.planned)
    .map((item) => [item.label, item.to])
  assert.deepEqual(planned, [])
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

test('staff navigation does not include Settings (administrators only)', () => {
  // Without inquiry permission there is no customer access either.
  const labels = getDashboardNavigation('staff').map((item) => item.label)
  assert.deepEqual(labels, [
    'Dashboard',
    'Project Management',
    'Website Management',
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
  ])
})

test('only the Dashboard, Inquiries, Projects and Customers use the dark look', () => {
  for (const path of ['/admin', '/admin/', '/admin/inquiries', '/admin/inquiries/abc', '/admin/projects', '/admin/projects/new', '/admin/customers/x/']) {
    assert.equal(usesDarkLook(path), true, path)
  }
  for (const path of ['/admin/website', '/admin/settings', '/admin/settings/team', '/admin/staff', '/admin/login', '/admin/inquiries-old', '/admin/projectsx', '/', '', undefined]) {
    assert.equal(usesDarkLook(path), false, String(path))
  }
})
