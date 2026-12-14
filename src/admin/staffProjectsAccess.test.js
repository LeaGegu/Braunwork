import assert from 'node:assert/strict'
import test from 'node:test'
import { hasProjectsAccessInfo, projectsAccessControl } from './staffProjectsAccess.js'

const me = 'me'

test('nothing is shown unless the server sent the flag', () => {
  assert.equal(hasProjectsAccessInfo([{ id: 'a', role: 'staff' }]), false)
  assert.equal(hasProjectsAccessInfo([{ id: 'a', role: 'staff', can_manage_projects: false }]), true)
  assert.equal(hasProjectsAccessInfo(null), false)
})

test('what the page offers for each kind of staff member', () => {
  assert.deepEqual(
    [
      projectsAccessControl({ id: 'a', role: 'admin', is_active: true, can_manage_projects: false }, me),
      projectsAccessControl({ id: 'b', role: 'staff', is_active: true, can_manage_projects: false }, me),
      projectsAccessControl({ id: 'c', role: 'staff', is_active: true, can_manage_projects: true }, me),
      projectsAccessControl({ id: 'd', role: 'staff', is_active: false, can_manage_projects: false }, me),
      projectsAccessControl({ id: 'e', role: 'staff', is_active: false, can_manage_projects: true }, me),
      projectsAccessControl({ id: me, role: 'staff', is_active: true, can_manage_projects: true }, me),
    ].map((control) => [control.badge, control.action]),
    [
      ['Projects: administrator', null],
      ['Projects: view only', 'grant'],
      ['Can edit projects', 'remove'],
      ['Projects: view only', null],
      ['Can edit projects', 'remove'],
      ['Can edit projects', null],
    ],
  )
})
