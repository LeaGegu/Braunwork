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
    ['Customer Management', '/admin/customers'],
    ['Project Management', '/admin/projects'],
    ['Website Management', '/admin/website'],
    ['Settings', '/admin/settings'],
  ])
  assert.equal(
    getDashboardNavigation('admin', '/admin/settings')
      .find((item) => item.label === 'Settings').active,
    true,
  )
})

test('staff navigation does not include staff management', () => {
  const labels = getDashboardNavigation('staff').map((item) => item.label)
  assert.deepEqual(labels, [
    'Dashboard',
    'Customer Management',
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
