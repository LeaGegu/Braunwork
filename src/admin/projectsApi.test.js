import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createProject,
  loadProject,
  loadProjectPhoto,
  loadProjects,
  loadProjectsAccess,
  loadProjectSummary,
  projectListAddress,
  ProjectsApiError,
  removeProjectPhoto,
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
  assert.deepEqual(await loadProjectsAccess(off.request), { enabled: false, isAdmin: false, canEdit: false })
  const on = fakeRequest(200, { success: true, data: { is_admin: false, can_edit: true } })
  assert.deepEqual(await loadProjectsAccess(on.request), { enabled: true, isAdmin: false, canEdit: true })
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
