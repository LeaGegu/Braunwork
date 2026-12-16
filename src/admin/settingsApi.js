// API client for Settings (/api/admin/settings): the Activity history and
// the System status. Administrators only; the backend and, for the
// history, the database check that again. Read only.

const settingsPath = '/api/admin/settings'

export class SettingsApiError extends Error {
  constructor(message, { status = 0, code = null } = {}) {
    super(message)
    this.name = 'SettingsApiError'
    this.status = status
    this.code = code
  }
}

async function readResponse(response, fallback) {
  let payload
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok || payload?.success !== true) {
    throw new SettingsApiError(typeof payload?.message === 'string' ? payload.message : fallback, {
      status: response.status ?? 0,
      code: typeof payload?.code === 'string' ? payload.code : null,
    })
  }
  return payload.data
}

export function activityAddress({ search = '', offset = 0 } = {}) {
  const params = new URLSearchParams()
  const q = search.trim()
  if (q) params.set('q', q)
  if (offset > 0) params.set('offset', String(offset))
  const query = params.toString()
  return `${settingsPath}/activity${query ? `?${query}` : ''}`
}

async function send(request, address, fallback) {
  let response
  try {
    response = await request(address)
  } catch {
    throw new SettingsApiError(fallback)
  }
  return readResponse(response, fallback)
}

// { entries, has_more, page_size }
export function loadActivity(request, options) {
  return send(request, activityAddress(options), 'Unable to load the activity history.')
}

export function loadSystemStatus(request) {
  return send(request, `${settingsPath}/system`, 'Unable to load the system status.')
}
