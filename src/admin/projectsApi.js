// API client for the admin Projects page (/api/admin/projects). The backend
// and the database check every permission and rule again; this client only
// sends requests and turns failures into ProjectsApiError with the HTTP
// status, the server's code and, for a refused form, the field messages.

const projectsPath = '/api/admin/projects'

export class ProjectsApiError extends Error {
  constructor(message, { status = 0, code = null, errors = null } = {}) {
    super(message)
    this.name = 'ProjectsApiError'
    this.status = status
    this.code = code
    this.errors = errors
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function readResponse(response, fallback = 'Unable to complete the request.') {
  let payload
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok || payload?.success !== true) {
    throw new ProjectsApiError(
      typeof payload?.message === 'string' ? payload.message : fallback,
      {
        status: response.status ?? 0,
        code: typeof payload?.code === 'string' ? payload.code : null,
        errors: isRecord(payload?.errors) ? payload.errors : null,
      },
    )
  }
  return payload.data
}

function invalidResponse() {
  return new ProjectsApiError('The server answer was invalid.', { status: 0 })
}

function projectPath(projectId, suffix = '') {
  return `${projectsPath}/${encodeURIComponent(projectId)}${suffix}`
}

function jsonRequest(method, body) {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

// { enabled: false } while Projects is switched off on the server;
// otherwise what the signed-in person may do.
export async function loadProjectsAccess(request) {
  let data
  try {
    data = await readResponse(await request(`${projectsPath}/access`))
  } catch (error) {
    if (error instanceof ProjectsApiError && error.code === 'PROJECTS_DISABLED') {
      return { enabled: false, isAdmin: false, canEdit: false, website: false }
    }
    throw error
  }
  if (!isRecord(data)) {
    throw invalidResponse()
  }
  // website: the public side (a project's Website tab) is switched on.
  return {
    enabled: true,
    isAdmin: data.is_admin === true,
    canEdit: data.can_edit === true,
    website: data.website === true,
  }
}

export async function loadProjectSummary(request) {
  const data = await readResponse(await request(`${projectsPath}/summary`), 'Unable to load the project counts.')
  if (!isRecord(data) || !Number.isInteger(data.total)) {
    throw invalidResponse()
  }
  return data
}

// filters: { search, status, type, sort, page }. Empty values are left out.
export function projectListAddress({ search = '', status = '', type = '', sort = '', page = 1 } = {}) {
  const query = new URLSearchParams()
  if (search.trim()) query.set('q', search.trim())
  if (status) query.set('status', status)
  if (type) query.set('type', type)
  if (sort) query.set('sort', sort)
  if (page > 1) query.set('page', String(page))
  const text = query.toString()
  return text ? `${projectsPath}?${text}` : projectsPath
}

export async function loadProjects(request, filters) {
  const data = await readResponse(await request(projectListAddress(filters)), 'Unable to load projects.')
  if (!isRecord(data) || !Array.isArray(data.items) || !Number.isInteger(data.total)) {
    throw invalidResponse()
  }
  return data
}

function projectFrom(data) {
  if (!isRecord(data) || typeof data.id !== 'string' || typeof data.updated_at !== 'string') {
    throw invalidResponse()
  }
  return { ...data, photos: Array.isArray(data.photos) ? data.photos : [] }
}

export async function loadProject(request, projectId) {
  return projectFrom(await readResponse(await request(projectPath(projectId)), 'Unable to load the project.'))
}

export async function createProject(request, project) {
  return projectFrom(await readResponse(
    await request(projectsPath, jsonRequest('POST', project)),
    'The project could not be saved.',
  ))
}

// Changes only the given fields, and only if nobody changed the project
// since `expectedUpdatedAt` (otherwise the server answers 409).
export async function updateProject(request, projectId, expectedUpdatedAt, changes) {
  return projectFrom(await readResponse(
    await request(projectPath(projectId), jsonRequest('PATCH', {
      expected_updated_at: expectedUpdatedAt,
      changes,
    })),
    'The project could not be saved.',
  ))
}

// The request body is the photo file itself.
export async function uploadProjectPhoto(request, projectId, file) {
  const data = await readResponse(await request(projectPath(projectId, '/photos'), {
    method: 'POST',
    headers: { 'Content-Type': file.type },
    body: file,
  }), 'The photo could not be uploaded.')
  if (!isRecord(data) || typeof data.id !== 'string') {
    throw invalidResponse()
  }
  return data
}

// Project photos are internal, so they are fetched with the login.
export async function loadProjectPhoto(request, projectId, photoId) {
  const response = await request(projectPath(projectId, `/photos/${encodeURIComponent(photoId)}`))
  if (!response.ok) {
    throw new ProjectsApiError('The photo could not be loaded.', { status: response.status ?? 0 })
  }
  return response.blob()
}

export async function removeProjectPhoto(request, projectId, photoId) {
  return readResponse(await request(
    projectPath(projectId, `/photos/${encodeURIComponent(photoId)}`),
    { method: 'DELETE' },
  ), 'The photo could not be removed.')
}

// The request body is the film itself (MP4 or MOV). The server cleans it
// (no sound, no location or camera details) and answers the stored film:
// { id, width, height, seconds, bytes, created_at }.
export async function uploadProjectFilm(request, projectId, file) {
  const data = await readResponse(await request(projectPath(projectId, '/films'), {
    method: 'POST',
    headers: { 'Content-Type': file.type },
    body: file,
  }), 'The film could not be uploaded.')
  if (!isRecord(data) || typeof data.id !== 'string' || !Number.isInteger(data.seconds)) {
    throw invalidResponse()
  }
  return data
}

// A project film (or its still picture) is internal until it is published,
// so staff fetch it with the login.
export async function loadProjectFilm(request, projectId, filmId, { poster = false } = {}) {
  const suffix = `/films/${encodeURIComponent(filmId)}${poster ? '/poster' : ''}`
  const response = await request(projectPath(projectId, suffix))
  if (!response.ok) {
    throw new ProjectsApiError('The film could not be loaded.', { status: response.status ?? 0 })
  }
  return response.blob()
}

// ---- The public side of a project (its Website tab) ----
// draft: what staff are preparing; published: the copy visitors see. Each
// is null when there is none.

function websiteFrom(data) {
  if (!isRecord(data)) {
    throw invalidResponse()
  }
  const draft = data.draft ?? null
  const published = data.published ?? null
  if (draft !== null && (!isRecord(draft) || !isRecord(draft.content) || typeof draft.updated_at !== 'string')) {
    throw invalidResponse()
  }
  if (published !== null && (!isRecord(published) || !isRecord(published.content) || typeof published.slug !== 'string')) {
    throw invalidResponse()
  }
  return { draft, published }
}

export async function loadProjectWebsite(request, projectId) {
  return websiteFrom(await readResponse(
    await request(projectPath(projectId, '/website')),
    'Unable to load the website details.',
  ))
}

// Saves the draft. Nothing on the public website changes. expectedUpdatedAt
// is the time of the draft that was edited, or null for a first save
// (the server answers 409 when someone else saved in between).
export async function saveProjectWebsite(request, projectId, expectedUpdatedAt, content) {
  return websiteFrom(await readResponse(
    await request(projectPath(projectId, '/website'), jsonRequest('PUT', {
      expected_updated_at: expectedUpdatedAt,
      content,
    })),
    'The website details could not be saved.',
  ))
}

// Publishes the saved draft (administrators only).
export async function publishProjectWebsite(request, projectId, expectedUpdatedAt) {
  return websiteFrom(await readResponse(
    await request(projectPath(projectId, '/website/publish'), jsonRequest('POST', {
      expected_updated_at: expectedUpdatedAt,
    })),
    'The project could not be published.',
  ))
}

// Takes the project off the public website (administrators only). The
// project, its draft and its photos stay.
export async function unpublishProjectWebsite(request, projectId) {
  const data = await readResponse(
    await request(projectPath(projectId, '/website/unpublish'), { method: 'POST' }),
    'The project could not be unpublished.',
  )
  if (!isRecord(data)) {
    throw invalidResponse()
  }
  return { published: null }
}

// --- The order of the projects on the website (administrators) -----------

function websiteOrderFrom(data) {
  if (
    !isRecord(data) ||
    !Array.isArray(data.slugs) ||
    !Array.isArray(data.projects) ||
    data.slugs.some((slug) => typeof slug !== 'string') ||
    data.projects.some((project) => !isRecord(project) || typeof project.slug !== 'string' || typeof project.title !== 'string')
  ) {
    throw invalidResponse()
  }
  return {
    // false: the database cannot store an order yet.
    ready: data.ready === true,
    updatedAt: typeof data.updated_at === 'string' ? data.updated_at : null,
    slugs: data.slugs,
    // Every published project, newest first.
    projects: data.projects.map((project) => ({
      slug: project.slug,
      title: project.title,
      categoryLabel: typeof project.category_label === 'string' ? project.category_label : '',
      location: typeof project.location === 'string' ? project.location : '',
      coverPhotoId: typeof project.cover_photo_id === 'string' ? project.cover_photo_id : null,
    })),
  }
}

export async function loadWebsiteOrder(request) {
  return websiteOrderFrom(await readResponse(
    await request(`${projectsPath}/website-order`),
    'Unable to load the order of the projects.',
  ))
}

// Saves which projects the website shows first. expectedUpdatedAt is the
// time of the order that was edited (the server answers 409 when someone
// else saved in between, or when a project left the website meanwhile).
export async function saveWebsiteOrder(request, expectedUpdatedAt, slugs) {
  const data = await readResponse(
    await request(`${projectsPath}/website-order`, jsonRequest('PUT', {
      expected_updated_at: expectedUpdatedAt,
      slugs,
    })),
    'The order could not be saved.',
  )
  if (!isRecord(data) || !Array.isArray(data.slugs) || typeof data.updated_at !== 'string') {
    throw invalidResponse()
  }
  return { slugs: data.slugs, updatedAt: data.updated_at }
}
