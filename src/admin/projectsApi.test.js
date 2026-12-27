import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createProject,
  loadProject,
  loadProjectPhoto,
  loadProjects,
  loadProjectsAccess,
  loadProjectSummary,
  loadProjectWebsite,
  loadWebsiteOrder,
  projectListAddress,
  ProjectsApiError,
  publishProjectWebsite,
  removeProjectPhoto,
  saveProjectWebsite,
  saveWebsiteOrder,
  unpublishProjectWebsite,
  updateProject,
  uploadProjectPhoto,
} from './projectsApi.js'

const id = '10000000-0000-4000-8000-000000000001'
const photoId = '20000000-0000-4000-8000-000000000001'

function fakeRequest(status, payload) {
  const calls = []
  const request = async (path, init) => {
    calls.push([path, init])
    return {
      ok: status >= 200 && status < 300,
      status,
      async json() { return payload },
      async blob() { return 'blob' },
    }
  }
  return { request, calls }
}

test('access: switched off is not an error; otherwise what the person may do', async () => {
  const off = fakeRequest(503, { success: false, code: 'PROJECTS_DISABLED', message: 'off' })
  assert.deepEqual(await loadProjectsAccess(off.request), { enabled: false, isAdmin: false, canEdit: false, website: false })
  const on = fakeRequest(200, { success: true, data: { is_admin: false, can_edit: true } })
  assert.deepEqual(await loadProjectsAccess(on.request), { enabled: true, isAdmin: false, canEdit: true, website: false })
  // The Website tab shows only when the server says the public side is on.
  const withWebsite = fakeRequest(200, { success: true, data: { is_admin: true, can_edit: true, website: true } })
  assert.deepEqual(await loadProjectsAccess(withWebsite.request), { enabled: true, isAdmin: true, canEdit: true, website: true })
  const oddWebsite = fakeRequest(200, { success: true, data: { is_admin: true, can_edit: true, website: 'yes' } })
  assert.equal((await loadProjectsAccess(oddWebsite.request)).website, false)
  await assert.rejects(loadProjectsAccess(fakeRequest(503, { success: false, message: 'down' }).request), ProjectsApiError)
})

test('list address: only what is set is sent', () => {
  assert.equal(projectListAddress(), '/api/admin/projects')
  assert.equal(projectListAddress({ search: '', status: '', type: '', sort: 'recently_updated', page: 1 }), '/api/admin/projects?sort=recently_updated')
  assert.equal(
    projectListAddress({ search: ' a&b ', status: 'on_hold', type: 'renovation', sort: 'name', page: 3 }),
    '/api/admin/projects?q=a%26b&status=on_hold&type=renovation&sort=name&page=3',
  )
})

test('list, summary and one project: invalid answers are refused', async () => {
  const list = fakeRequest(200, { success: true, data: { items: [], total: 0, page: 1, page_size: 20 } })
  assert.equal((await loadProjects(list.request, { status: 'ongoing' })).total, 0)
  assert.equal(list.calls[0][0], '/api/admin/projects?status=ongoing')
  await assert.rejects(loadProjects(fakeRequest(200, { success: true, data: {} }).request, {}), ProjectsApiError)
  assert.equal((await loadProjectSummary(fakeRequest(200, { success: true, data: { total: 3 } }).request)).total, 3)
  await assert.rejects(loadProjectSummary(fakeRequest(200, { success: true, data: [] }).request), ProjectsApiError)
  const one = await loadProject(fakeRequest(200, { success: true, data: { id, updated_at: 't' } }).request, id)
  assert.deepEqual(one.photos, [])
  await assert.rejects(loadProject(fakeRequest(404, { success: false, message: 'Project not found.' }).request, id), (error) => error.status === 404 && error.message === 'Project not found.')
})

test('create and edit: the body, the version seen, and field messages on refusal', async () => {
  const created = fakeRequest(201, { success: true, data: { id, updated_at: 't' } })
  await createProject(created.request, { name: 'X', project_type: 'other' })
  assert.equal(created.calls[0][0], '/api/admin/projects')
  assert.equal(created.calls[0][1].method, 'POST')
  assert.deepEqual(JSON.parse(created.calls[0][1].body), { name: 'X', project_type: 'other' })

  const edited = fakeRequest(200, { success: true, data: { id, updated_at: 't2' } })
  await updateProject(edited.request, id, 't', { status: 'ongoing' })
  assert.equal(edited.calls[0][0], `/api/admin/projects/${id}`)
  assert.equal(edited.calls[0][1].method, 'PATCH')
  assert.deepEqual(JSON.parse(edited.calls[0][1].body), { expected_updated_at: 't', changes: { status: 'ongoing' } })

  const refused = fakeRequest(400, { success: false, message: 'Check the project details.', errors: { name: 'Required.' } })
  await assert.rejects(createProject(refused.request, {}), (error) => error.status === 400 && error.errors.name === 'Required.')
  const conflict = fakeRequest(409, { success: false, code: 'PROJECT_CHANGED', message: 'Changed.' })
  await assert.rejects(updateProject(conflict.request, id, 't', { status: 'ongoing' }), (error) => error.status === 409 && error.code === 'PROJECT_CHANGED')
})

test('photos: the file itself is the body; reading and removing use the project path', async () => {
  const file = { type: 'image/png', name: 'a.png' }
  const up = fakeRequest(201, { success: true, data: { id: photoId, width: 800, height: 600 } })
  assert.equal((await uploadProjectPhoto(up.request, id, file)).id, photoId)
  assert.equal(up.calls[0][0], `/api/admin/projects/${id}/photos`)
  assert.equal(up.calls[0][1].body, file)
  assert.deepEqual(up.calls[0][1].headers, { 'Content-Type': 'image/png' })
  await assert.rejects(uploadProjectPhoto(fakeRequest(400, { success: false, message: 'Too small.' }).request, id, file), (error) => error.message === 'Too small.')

  const read = fakeRequest(200, null)
  assert.equal(await loadProjectPhoto(read.request, id, photoId), 'blob')
  assert.equal(read.calls[0][0], `/api/admin/projects/${id}/photos/${photoId}`)
  await assert.rejects(loadProjectPhoto(fakeRequest(404, null).request, id, photoId), (error) => error.status === 404)

  const gone = fakeRequest(200, { success: true, data: { id: photoId } })
  await removeProjectPhoto(gone.request, id, photoId)
  assert.equal(gone.calls[0][1].method, 'DELETE')
})

test('website side: load, save a draft, publish and unpublish', async () => {
  const draft = { content: { title: 'T' }, updated_at: '2026-12-15T02:00:00+00:00' }
  const published = { slug: 't', content: { title: 'T' }, published_at: '2026-12-15T03:00:00+00:00' }

  const load = fakeRequest(200, { success: true, data: { draft, published: null } })
  assert.deepEqual(await loadProjectWebsite(load.request, id), { draft, published: null })
  assert.deepEqual(load.calls[0], [`/api/admin/projects/${id}/website`, undefined])
  assert.deepEqual(
    await loadProjectWebsite(fakeRequest(200, { success: true, data: {} }).request, id),
    { draft: null, published: null },
  )

  const save = fakeRequest(200, { success: true, data: { draft, published } })
  assert.deepEqual(await saveProjectWebsite(save.request, id, null, { title: 'T' }), { draft, published })
  assert.equal(save.calls[0][0], `/api/admin/projects/${id}/website`)
  assert.equal(save.calls[0][1].method, 'PUT')
  assert.deepEqual(JSON.parse(save.calls[0][1].body), { expected_updated_at: null, content: { title: 'T' } })

  const publish = fakeRequest(200, { success: true, data: { draft, published } })
  assert.deepEqual(await publishProjectWebsite(publish.request, id, draft.updated_at), { draft, published })
  assert.equal(publish.calls[0][0], `/api/admin/projects/${id}/website/publish`)
  assert.equal(publish.calls[0][1].method, 'POST')
  // Only the time of the draft that was looked at is sent, never content.
  assert.deepEqual(JSON.parse(publish.calls[0][1].body), { expected_updated_at: draft.updated_at })

  const unpublish = fakeRequest(200, { success: true, data: { published: null, was_published: true } })
  assert.deepEqual(await unpublishProjectWebsite(unpublish.request, id), { published: null })
  assert.deepEqual(unpublish.calls[0], [`/api/admin/projects/${id}/website/unpublish`, { method: 'POST' }])
})

test('website side: refusals carry the code and the field messages; odd answers are rejected', async () => {
  const notReady = fakeRequest(400, {
    success: false, code: 'WEBSITE_NOT_READY', message: 'Not yet.', errors: { title: 'Add a public title.' },
  })
  await assert.rejects(publishProjectWebsite(notReady.request, id, 'x'), (error) => {
    assert.ok(error instanceof ProjectsApiError)
    assert.equal(error.status, 400)
    assert.equal(error.code, 'WEBSITE_NOT_READY')
    assert.deepEqual(error.errors, { title: 'Add a public title.' })
    return true
  })
  const conflict = fakeRequest(409, { success: false, code: 'WEBSITE_CHANGED', message: 'Changed.' })
  await assert.rejects(saveProjectWebsite(conflict.request, id, null, {}), (error) => error.code === 'WEBSITE_CHANGED')
  const off = fakeRequest(503, { success: false, code: 'PORTFOLIO_DISABLED', message: 'off' })
  await assert.rejects(loadProjectWebsite(off.request, id), (error) => error.code === 'PORTFOLIO_DISABLED')
  for (const data of [null, [], { draft: 'text' }, { draft: { content: {} } }, { published: { content: {} } }]) {
    await assert.rejects(loadProjectWebsite(fakeRequest(200, { success: true, data }).request, id), ProjectsApiError)
  }
  await assert.rejects(unpublishProjectWebsite(fakeRequest(200, { success: true, data: null }).request, id), ProjectsApiError)
})

// --- The order of the projects on the website ------------------------------

test('website order: read as the published projects newest first with the stored order', async () => {
  const { request, calls } = fakeRequest(200, {
    success: true,
    data: {
      ready: true,
      updated_at: '2026-12-27T01:00:00.654321+00:00',
      slugs: ['joie'],
      projects: [
        { slug: 'cafe', title: 'Cafe', category_label: 'Commercial Fit-out', location: 'Makati City', cover_photo_id: photoId },
        { slug: 'joie', title: 'Joie', category_label: 7, cover_photo_id: null, internal: 'never kept' },
      ],
    },
  })
  assert.deepEqual(await loadWebsiteOrder(request), {
    ready: true,
    updatedAt: '2026-12-27T01:00:00.654321+00:00',
    slugs: ['joie'],
    projects: [
      { slug: 'cafe', title: 'Cafe', categoryLabel: 'Commercial Fit-out', location: 'Makati City', coverPhotoId: photoId },
      { slug: 'joie', title: 'Joie', categoryLabel: '', location: '', coverPhotoId: null },
    ],
  })
  assert.deepEqual(calls, [['/api/admin/projects/website-order', undefined]])
  const notReady = fakeRequest(200, { success: true, data: { ready: false, updated_at: null, slugs: [], projects: [] } })
  assert.deepEqual(await loadWebsiteOrder(notReady.request), { ready: false, updatedAt: null, slugs: [], projects: [] })
  for (const data of [null, [], { slugs: [] }, { slugs: [7], projects: [] }, { slugs: [], projects: [{ slug: 'x' }] }, { slugs: [], projects: ['x'] }]) {
    await assert.rejects(loadWebsiteOrder(fakeRequest(200, { success: true, data }).request), ProjectsApiError)
  }
  await assert.rejects(loadWebsiteOrder(fakeRequest(503, { success: false, message: 'down' }).request), /down/)
})

test('website order: saved with the version the person saw; refusals keep their code', async () => {
  const { request, calls } = fakeRequest(200, { success: true, data: { slugs: ['joie', 'cafe'], updated_at: '2026-12-27T02:00:00+00:00' } })
  assert.deepEqual(
    await saveWebsiteOrder(request, '2026-12-27T01:00:00.654321+00:00', ['joie', 'cafe']),
    { slugs: ['joie', 'cafe'], updatedAt: '2026-12-27T02:00:00+00:00' },
  )
  assert.equal(calls[0][0], '/api/admin/projects/website-order')
  assert.equal(calls[0][1].method, 'PUT')
  assert.deepEqual(JSON.parse(calls[0][1].body), { expected_updated_at: '2026-12-27T01:00:00.654321+00:00', slugs: ['joie', 'cafe'] })
  for (const [status, code] of [[409, 'ORDER_CHANGED'], [400, 'ORDER_NOT_READY']]) {
    await assert.rejects(
      saveWebsiteOrder(fakeRequest(status, { success: false, code, message: 'no' }).request, 'x', []),
      (error) => error instanceof ProjectsApiError && error.status === status && error.code === code,
    )
  }
  await assert.rejects(saveWebsiteOrder(fakeRequest(200, { success: true, data: { slugs: [] } }).request, 'x', []), ProjectsApiError)
})
