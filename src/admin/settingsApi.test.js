import assert from 'node:assert/strict'
import test from 'node:test'
import { activityAddress, loadActivity, loadSystemStatus, SettingsApiError } from './settingsApi.js'

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

test('activity address: search and page only when given', () => {
  assert.equal(activityAddress(), '/api/admin/settings/activity')
  assert.equal(activityAddress({ search: '  zeta client ', offset: 50 }), '/api/admin/settings/activity?q=zeta+client&offset=50')
})

test('activity: returns the page; the server code comes through on failure', async () => {
  const page = { entries: [], has_more: false, page_size: 50 }
  assert.deepEqual(await loadActivity(async () => reply(200, { success: true, data: page })), page)
  await assert.rejects(loadActivity(async () => reply(503, { success: false, code: 'ACTIVITY_DISABLED', message: 'off' })),
    (error) => error instanceof SettingsApiError && error.code === 'ACTIVITY_DISABLED' && error.status === 503)
  await assert.rejects(loadActivity(async () => { throw new Error('offline') }), /Unable to load the activity history/)
})

test('system status', async () => {
  let asked = ''
  const data = await loadSystemStatus(async (path) => { asked = path; return reply(200, { success: true, data: { features: {} } }) })
  assert.equal(asked, '/api/admin/settings/system')
  assert.deepEqual(data, { features: {} })
  await assert.rejects(loadSystemStatus(async () => reply(403, { success: false, message: 'Admin access is required.' })), /Admin access/)
})
