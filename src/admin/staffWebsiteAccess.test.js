import assert from 'node:assert/strict'
import test from 'node:test'
import { setStaffWebsiteAccess, loadStaffProfiles } from './staffManagementApi.js'
import {
  describeWebsiteAccessError,
  hasWebsiteAccessInfo,
  websiteAccessControl,
} from './staffWebsiteAccess.js'

const adminId = '00000000-0000-4000-8000-000000000001'
const staffId = '00000000-0000-4000-8000-000000000002'

function response(status, payload) {
  return { ok: status >= 200 && status < 300, status, async json() { return payload } }
}

const member = (overrides) => ({
  id: staffId, full_name: 'Sam Staff', role: 'staff', is_active: true, can_manage_inquiries: false,
  can_manage_website: false, ...overrides,
})

test('nothing W1-related is shown while the server sends no website flag (W1 off)', () => {
  const withoutFlag = [{ id: staffId, role: 'staff', is_active: true, can_manage_inquiries: true }]
  assert.equal(hasWebsiteAccessInfo(withoutFlag), false)
  assert.equal(hasWebsiteAccessInfo([]), false)
  assert.equal(hasWebsiteAccessInfo(null), false)
  assert.equal(hasWebsiteAccessInfo([member()]), true)
})

test('active staff without access can be given access', () => {
  assert.deepEqual(websiteAccessControl(member(), adminId), {
    badge: 'No website access', badgeTone: '', action: 'grant', reason: null,
  })
})

test('staff with access show it clearly and can have it removed', () => {
  assert.deepEqual(websiteAccessControl(member({ can_manage_website: true }), adminId), {
    badge: 'Website access', badgeTone: 'is-active', action: 'remove', reason: null,
  })
})

test('administrators cannot have the permission switched', () => {
  for (const flag of [true, false]) {
    const control = websiteAccessControl(member({ id: adminId, role: 'admin', can_manage_website: flag }), staffId)
    assert.equal(control.action, null)
    assert.equal(control.badge, 'Website: administrator')
    assert.match(control.reason, /Administrators always have website access/)
  }
})

test('inactive staff cannot be given access (with the reason shown)', () => {
  const control = websiteAccessControl(member({ is_active: false }), adminId)
  assert.equal(control.action, null)
  assert.match(control.reason, /Activate this account/)
  // If inactive staff somehow still have access, an admin can remove it.
  assert.equal(websiteAccessControl(member({ is_active: false, can_manage_website: true }), adminId).action, 'remove')
})

test('nobody can switch their own access from the page', () => {
  assert.equal(websiteAccessControl(member(), staffId).action, null)
})

test('the switch sends one PUT with only { enabled } and returns the stored value', async () => {
  const calls = []
  const result = await setStaffWebsiteAccess(async (path, options) => {
    calls.push({ path, method: options.method, body: JSON.parse(options.body) })
    return response(200, { success: true, data: { staff_id: staffId, can_manage_website: true } })
  }, staffId, true)
  assert.deepEqual(result, { staff_id: staffId, can_manage_website: true })
  assert.deepEqual(calls, [{ path: `/api/admin/staff/${staffId}/website-access`, method: 'PUT', body: { enabled: true } }])
})

test('refusals keep the server message and its status; no retry happens', async () => {
  const cases = [
    [403, 'Admin access is required.'],
    [400, 'Target must be active.'],
    [409, 'You cannot change your own website access.'],
  ]
  for (const [status, message] of cases) {
    let calls = 0
    const error = await setStaffWebsiteAccess(async () => {
      calls += 1
      return response(status, { success: false, message })
    }, staffId, true).catch((caught) => caught)
    assert.equal(calls, 1)
    assert.equal(error.status, status)
    assert.deepEqual(describeWebsiteAccessError(error), { unknown: false, message })
  }
})

test('unknown outcomes ask for a reload instead of a retry', async () => {
  const serverUnknown = await setStaffWebsiteAccess(async () => response(503, {
    success: false, message: 'The result of this change is unknown. Reload the staff list to check before trying again.',
  }), staffId, false).catch((error) => error)
  assert.equal(describeWebsiteAccessError(serverUnknown).unknown, true)

  const network = await setStaffWebsiteAccess(async () => { throw new Error('Unable to reach the service.') }, staffId, false)
    .catch((error) => error)
  assert.deepEqual(describeWebsiteAccessError(network), {
    unknown: true,
    message: 'The result of this change is unknown. Reload the staff list to check before trying again.',
  })

  const badBody = await setStaffWebsiteAccess(async () => response(200, { success: true, data: {} }), staffId, true)
    .catch((error) => error)
  assert.equal(describeWebsiteAccessError(badBody).unknown, true)

  const gateway = await setStaffWebsiteAccess(async () => response(502, {}), staffId, true).catch((error) => error)
  assert.equal(describeWebsiteAccessError(gateway).unknown, true)
})

test('W1 switched off on the server is a plain refusal, not an unknown outcome', async () => {
  const error = await setStaffWebsiteAccess(async () => response(503, {
    success: false, code: 'WEBSITE_CMS_DISABLED', message: 'Website management is not enabled.',
  }), staffId, true).catch((caught) => caught)
  assert.deepEqual(describeWebsiteAccessError(error), { unknown: false, message: 'Website management is not enabled.' })
})

test('the refreshed staff list carries the stored website flag', async () => {
  const list = await loadStaffProfiles(async () => response(200, {
    success: true, data: [member({ can_manage_website: true })],
  }))
  assert.equal(websiteAccessControl(list[0], adminId).badge, 'Website access')
})
