// API client for the W1 admin Website page (/api/admin/website). The backend
// and the database check every permission and rule again; this client only
// sends requests and turns failures into WebsiteApiError with the HTTP status.
// Request IDs are generated on the server, never here.

const websitePath = '/api/admin/website'

export class WebsiteApiError extends Error {
  constructor(message, { status = 0, code = null } = {}) {
    super(message)
    this.name = 'WebsiteApiError'
    this.status = status
    this.code = code
  }
}

async function readResponse(response) {
  let payload
  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (!response.ok || payload?.success !== true) {
    throw new WebsiteApiError(
      typeof payload?.message === 'string'
        ? payload.message
        : 'Unable to complete the website request.',
      {
        status: response.status ?? 0,
        code: typeof payload?.code === 'string' ? payload.code : null,
      },
    )
  }
  return payload.data
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function invalidResponse() {
  return new WebsiteApiError('The website response was invalid.', { status: 0 })
}

function jsonRequest(method, body) {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

function documentPath(docKey, suffix = '') {
  return `${websitePath}/documents/${encodeURIComponent(docKey)}${suffix}`
}

// { enabled: false } when W1 is switched off on the server; otherwise what
// the signed-in user may do.
export async function loadWebsiteAccess(request) {
  let data
  try {
    data = await readResponse(await request(`${websitePath}/access`))
  } catch (error) {
    if (error instanceof WebsiteApiError && error.code === 'WEBSITE_CMS_DISABLED') {
      return { enabled: false, isAdmin: false, canEdit: false }
    }
    throw error
  }
  if (!isRecord(data)) {
    throw invalidResponse()
  }
  return {
    enabled: true,
    isAdmin: data.is_admin === true,
    canEdit: data.can_edit === true,
  }
}

export async function loadWebsiteDocuments(request) {
  const data = await readResponse(await request(`${websitePath}/documents`))
  if (!Array.isArray(data) || !data.every(isRecord)) {
    throw invalidResponse()
  }
  return data
}

export async function loadWebsiteDocument(request, docKey) {
  const data = await readResponse(await request(documentPath(docKey)))
  if (!isRecord(data) || data.doc_key !== docKey || !isRecord(data.draft_content)) {
    throw invalidResponse()
  }
  return data
}

export async function loadWebsiteVersions(request, docKey, { before = null, limit = 20 } = {}) {
  const query = new URLSearchParams({ limit: String(limit) })
  if (before) {
    query.set('before', before)
  }
  const data = await readResponse(await request(documentPath(docKey, `/versions?${query}`)))
  if (!Array.isArray(data) || !data.every(isRecord)) {
    throw invalidResponse()
  }
  return data
}

export async function loadWebsiteVersion(request, versionId) {
  const data = await readResponse(
    await request(`${websitePath}/versions/${encodeURIComponent(versionId)}`),
  )
  if (!isRecord(data) || !isRecord(data.content)) {
    throw invalidResponse()
  }
  return data
}

export async function saveWebsiteDraft(request, docKey, { expectedRevision, content, confirmFields = [] }) {
  const body = { expected_revision: expectedRevision, content }
  if (confirmFields.length > 0) {
    body.confirm_fields = confirmFields
  }
  return readResponse(await request(documentPath(docKey, '/draft'), jsonRequest('PUT', body)))
}

export async function discardWebsiteDraft(request, docKey, { expectedRevision }) {
  return readResponse(await request(
    documentPath(docKey, '/discard'),
    jsonRequest('POST', { expected_revision: expectedRevision }),
  ))
}

export async function restoreWebsiteVersion(request, docKey, { expectedRevision, versionId }) {
  return readResponse(await request(
    documentPath(docKey, '/restore'),
    jsonRequest('POST', { expected_revision: expectedRevision, version_id: versionId }),
  ))
}

export async function openWebsitePreview(request, docKey, { expectedRevision }) {
  const data = await readResponse(await request(
    documentPath(docKey, '/preview'),
    jsonRequest('POST', { expected_revision: expectedRevision }),
  ))
  if (!isRecord(data) || typeof data.preview_token !== 'string') {
    throw invalidResponse()
  }
  return data
}

// What may be uploaded as a website photo (the server checks again and
// cleans every file before storing it).
export const websitePhotoTypes = Object.freeze(['image/jpeg', 'image/png', 'image/webp'])
export const websitePhotoMaxBytes = 15 * 1024 * 1024

// Why a chosen file cannot be uploaded, or null.
export function photoFileProblem(file) {
  if (!websitePhotoTypes.includes(file?.type)) {
    return 'Use a JPEG, PNG or WebP photo.'
  }
  if (file.size > websitePhotoMaxBytes) {
    return 'This photo is too large. Use a file of up to 15 MB.'
  }
  return file.size > 0 ? null : 'This file is empty.'
}

// Sends the photo file itself. Resolves to { id, width, height, bytes }.
export async function uploadWebsitePhoto(request, file) {
  const data = await readResponse(await request(`${websitePath}/photos`, {
    method: 'POST',
    headers: { 'Content-Type': file.type },
    body: file,
  }))
  if (!isRecord(data) || typeof data.id !== 'string') {
    throw invalidResponse()
  }
  return data
}

// An uploaded photo as the server stored it. Photos of a draft are not
// public, so they are fetched with the login.
export async function loadWebsitePhoto(request, photoId) {
  const response = await request(`${websitePath}/photos/${encodeURIComponent(photoId)}`)
  if (!response.ok) {
    throw new WebsiteApiError('The photo could not be loaded.', { status: response.status ?? 0 })
  }
  return response.blob()
}

// What may be uploaded as the Home background video (the server checks
// again and encodes every video afresh, without sound).
export const websiteVideoTypes = Object.freeze(['video/mp4', 'video/quicktime'])
export const websiteVideoMaxBytes = 60 * 1024 * 1024

// Why a chosen file cannot be uploaded, or null.
export function videoFileProblem(file) {
  if (!websiteVideoTypes.includes(file?.type)) {
    return 'Use an MP4 or MOV video.'
  }
  if (file.size > websiteVideoMaxBytes) {
    return 'This video file is too large. Use a short clip of up to 60 MB.'
  }
  return file.size > 0 ? null : 'This file is empty.'
}

// Sends the video file itself. Resolves to { id, width, height, seconds, bytes }.
// kind 'review' is a video review of the Reviews section: the server keeps
// its sound (every other video is stored without). kind 'recap' is the
// recap video of a year (Year in review): longer, upright allowed, no sound.
export const websiteVideoKinds = Object.freeze(['review', 'recap'])
export async function uploadWebsiteVideo(request, file, kind) {
  const data = await readResponse(await request(`${websitePath}/videos${websiteVideoKinds.includes(kind) ? `?kind=${kind}` : ''}`, {
    method: 'POST',
    headers: { 'Content-Type': file.type },
    body: file,
  }))
  if (!isRecord(data) || typeof data.id !== 'string') {
    throw invalidResponse()
  }
  return data
}

// An uploaded video (or its still picture) as the server stored it,
// fetched with the login like the photos of a draft.
export async function loadWebsiteVideo(request, videoId, { poster = false } = {}) {
  const response = await request(`${websitePath}/videos/${encodeURIComponent(videoId)}${poster ? '/poster' : ''}`)
  if (!response.ok) {
    throw new WebsiteApiError('The video could not be loaded.', { status: response.status ?? 0 })
  }
  return response.blob()
}

export async function publishWebsiteDocument(request, docKey, { previewToken }) {
  return readResponse(await request(
    documentPath(docKey, '/publish'),
    jsonRequest('POST', { preview_token: previewToken }),
  ))
}
