import assert from 'node:assert/strict'
import test from 'node:test'
import {
  discardWebsiteDraft,
  loadWebsiteAccess,
  loadWebsiteDocument,
  loadWebsiteDocuments,
  loadWebsiteVersion,
  loadWebsiteVersions,
  openWebsitePreview,
  publishWebsiteDocument,
  restoreWebsiteVersion,
  saveWebsiteDraft,
  WebsiteApiError,
} from './websiteManagementApi.js'

const versionId = '00000000-0000-4000-8000-0000000000aa'
const token = 'p'.repeat(43)

function response(status, payload) {
  return { ok: status >= 200 && status < 300, status, async json() { return payload } }
}

function recorder(result) {
  const calls = []
  const request = async (path, options) => {
    calls.push({ path, method: options?.method ?? 'GET', body: options?.body ? JSON.parse(options.body) : undefined })
    return typeof result === 'function' ? result(path) : result
  }
  return { calls, request }
}

test('access: switched off on the server is reported as not enabled', async () => {
  const { request } = recorder(response(503, {
    success: false, code: 'WEBSITE_CMS_DISABLED', message: 'Website management is not enabled.',
  }))
  assert.deepEqual(await loadWebsiteAccess(request), { enabled: false, isAdmin: false, canEdit: false })
})

test('access: reads only the server flags, as exact booleans', async () => {
  const cases = [
    [{ is_admin: true, can_edit: true }, { enabled: true, isAdmin: true, canEdit: true }],
    [{ is_admin: false, can_edit: true }, { enabled: true, isAdmin: false, canEdit: true }],
    [{ is_admin: 'yes', can_edit: 1 }, { enabled: true, isAdmin: false, canEdit: false }],
  ]
  for (const [data, expected] of cases) {
    const { request, calls } = recorder(response(200, { success: true, data }))
    assert.deepEqual(await loadWebsiteAccess(request), expected)
    assert.equal(calls[0].path, '/api/admin/website/access')
  }
})

test('access: other failures are errors, not "switched off"', async () => {
  const { request } = recorder(response(503, { success: false, message: 'Unable to verify website access.' }))
  await assert.rejects(loadWebsiteAccess(request), (error) =>
    error instanceof WebsiteApiError && error.status === 503 && error.message === 'Unable to verify website access.')
})

test('reads use the expected paths and check the response shape', async () => {
  const { request, calls } = recorder((path) => {
    if (path.endsWith('/documents')) return response(200, { success: true, data: [{ doc_key: 'contact' }] })
    if (path.includes('/versions?')) return response(200, { success: true, data: [] })
    if (path.includes('/versions/')) return response(200, { success: true, data: { content: {} } })
    return response(200, { success: true, data: { doc_key: 'footer', draft_content: {} } })
  })
  await loadWebsiteDocuments(request)
  await loadWebsiteDocument(request, 'footer')
  await loadWebsiteVersions(request, 'footer')
  await loadWebsiteVersions(request, 'footer', { before: versionId, limit: 5 })
  await loadWebsiteVersion(request, versionId)
  assert.deepEqual(calls.map((call) => call.path), [
    '/api/admin/website/documents',
    '/api/admin/website/documents/footer',
    '/api/admin/website/documents/footer/versions?limit=20',
    `/api/admin/website/documents/footer/versions?limit=5&before=${versionId}`,
    `/api/admin/website/versions/${versionId}`,
  ])

  const wrongDoc = recorder(response(200, { success: true, data: { doc_key: 'contact', draft_content: {} } }))
  await assert.rejects(loadWebsiteDocument(wrongDoc.request, 'footer'), WebsiteApiError)
  const notList = recorder(response(200, { success: true, data: { items: [] } }))
  await assert.rejects(loadWebsiteVersions(notList.request, 'footer'), WebsiteApiError)
})

test('changes send only the allowed body fields; never a request ID or actor', async () => {
  const { request, calls } = recorder(response(200, { success: true, data: { preview_token: token } }))
  const content = { company_name: 'B', service_labels: ['A'] }
  await saveWebsiteDraft(request, 'footer', { expectedRevision: 2, content, confirmFields: [] })
  await saveWebsiteDraft(request, 'footer', { expectedRevision: 2, content, confirmFields: ['company_name'] })
  await discardWebsiteDraft(request, 'footer', { expectedRevision: 3 })
  await restoreWebsiteVersion(request, 'footer', { expectedRevision: 4, versionId })
  await openWebsitePreview(request, 'footer', { expectedRevision: 5 })
  await publishWebsiteDocument(request, 'footer', { previewToken: token })
  assert.deepEqual(calls, [
    { path: '/api/admin/website/documents/footer/draft', method: 'PUT', body: { expected_revision: 2, content } },
    {
      path: '/api/admin/website/documents/footer/draft',
      method: 'PUT',
      body: { expected_revision: 2, content, confirm_fields: ['company_name'] },
    },
    { path: '/api/admin/website/documents/footer/discard', method: 'POST', body: { expected_revision: 3 } },
    { path: '/api/admin/website/documents/footer/restore', method: 'POST', body: { expected_revision: 4, version_id: versionId } },
    { path: '/api/admin/website/documents/footer/preview', method: 'POST', body: { expected_revision: 5 } },
    { path: '/api/admin/website/documents/footer/publish', method: 'POST', body: { preview_token: token } },
  ])
})

test('failed changes carry the HTTP status and the safe server message', async () => {
  for (const [status, message] of [[409, 'This content was changed meanwhile. Reload and try again.'], [410, 'Preview invalid'], [403, 'Only an admin can confirm fields.']]) {
    const { request } = recorder(response(status, { success: false, message }))
    await assert.rejects(
      publishWebsiteDocument(request, 'contact', { previewToken: token }),
      (error) => error instanceof WebsiteApiError && error.status === status && error.message === message,
    )
  }
  const broken = recorder({ ok: false, status: 502, async json() { throw new SyntaxError('html') } })
  await assert.rejects(discardWebsiteDraft(broken.request, 'contact', { expectedRevision: 0 }),
    (error) => error.status === 502 && error.message === 'Unable to complete the website request.')
})

test('a preview response without a token is rejected', async () => {
  const { request } = recorder(response(200, { success: true, data: { expires_at: 'x' } }))
  await assert.rejects(openWebsitePreview(request, 'contact', { expectedRevision: 0 }), WebsiteApiError)
})
