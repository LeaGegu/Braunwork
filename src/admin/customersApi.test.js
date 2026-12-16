import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addCustomerContact,
  createCustomer,
  createCustomerFromInquiry,
  createProjectFromInquiry,
  customerListAddress,
  CustomersApiError,
  linkInquiryCustomer,
  loadCustomer,
  loadCustomersAccess,
  loadInquiryCustomer,
  loadProjectCustomer,
  pickCustomers,
  removeCustomerContact,
  saveProjectCustomer,
  updateCustomer,
  updateCustomerContact,
} from './customersApi.js'

const id = '10000000-0000-4000-8000-000000000001'
const other = '10000000-0000-4000-8000-000000000002'
const inquiryId = '30000000-0000-4000-8000-000000000001'
const projectId = '40000000-0000-4000-8000-000000000001'

function fakeRequest(status, payload) {
  const calls = []
  const request = async (path, init) => {
    calls.push([path, init])
    return { ok: status >= 200 && status < 300, status, async json() { return payload } }
  }
  return { request, calls }
}

const body = (calls, index = 0) => JSON.parse(calls[index][1].body)

test('access: switched off or not on the server yet is not an error', async () => {
  const off = fakeRequest(503, { success: false, code: 'CUSTOMERS_DISABLED', message: 'off' })
  assert.deepEqual(await loadCustomersAccess(off.request), { enabled: false, canManage: false, canEditProjects: false, projects: false })
  const missing = fakeRequest(404, { success: false, message: 'Not found' })
  assert.equal((await loadCustomersAccess(missing.request)).enabled, false)
  const on = fakeRequest(200, { success: true, data: { can_manage: true, can_edit_projects: false, projects: true } })
  assert.deepEqual(await loadCustomersAccess(on.request), { enabled: true, canManage: true, canEditProjects: false, projects: true })
  assert.equal(on.calls[0][0], '/api/admin/customers/access')
  const projectOnly = fakeRequest(200, { success: true, data: { can_manage: false, can_edit_projects: false, projects: true } })
  assert.equal((await loadCustomersAccess(projectOnly.request)).canManage, false)
})

test('access: other failures are reported', async () => {
  const broken = fakeRequest(500, { success: false, message: 'Down' })
  await assert.rejects(loadCustomersAccess(broken.request), (error) => error instanceof CustomersApiError && error.status === 500)
  const signedOut = fakeRequest(401, { success: false, message: 'Sign in' })
  await assert.rejects(loadCustomersAccess(signedOut.request), (error) => error.status === 401)
})

test('list address: defaults are left out; search and paging are encoded', () => {
  assert.equal(customerListAddress(), '/api/admin/customers')
  assert.equal(customerListAddress({ search: 'Dela Cruz & Co', filter: 'archived', page: 3 }),
    '/api/admin/customers?q=Dela+Cruz+%26+Co&filter=archived&page=3')
  assert.equal(customerListAddress({ filter: 'active', page: 1 }), '/api/admin/customers')
})

test('create, load and update send what the server expects', async () => {
  const saved = fakeRequest(201, { success: true, data: { id, name: 'Ana' } })
  await createCustomer(saved.request, { name: 'Ana', company: '', location: '', notes: '' }, [{ kind: 'email', value: 'a@x.ph', label: '' }])
  assert.equal(saved.calls[0][0], '/api/admin/customers')
  assert.equal(saved.calls[0][1].method, 'POST')
  assert.deepEqual(body(saved.calls), { customer: { name: 'Ana', company: '', location: '', notes: '' }, contacts: [{ kind: 'email', value: 'a@x.ph', label: '' }] })

  const one = fakeRequest(200, { success: true, data: { id } })
  await loadCustomer(one.request, id)
  assert.equal(one.calls[0][0], `/api/admin/customers/${id}`)

  const edit = fakeRequest(200, { success: true, data: { id } })
  await updateCustomer(edit.request, id, '2026-12-16T01:00:00.000Z', { archived: true })
  assert.equal(edit.calls[0][1].method, 'PATCH')
  assert.deepEqual(body(edit.calls), { expected_updated_at: '2026-12-16T01:00:00.000Z', changes: { archived: true } })
})

test('a refused form keeps the field messages; a conflict keeps its code', async () => {
  const refused = fakeRequest(400, { success: false, message: 'Check the customer details.', errors: { name: 'Enter a name.' } })
  await assert.rejects(createCustomer(refused.request, {}, []), (error) => error.errors.name === 'Enter a name.' && error.message === 'Check the customer details.')
  const changed = fakeRequest(409, { success: false, code: 'CUSTOMER_CHANGED', message: 'Someone else changed it.' })
  await assert.rejects(updateCustomer(changed.request, id, 'x', {}), (error) => error.code === 'CUSTOMER_CHANGED' && error.status === 409)
})

test('contacts: add, edit and remove use the contact address', async () => {
  const add = fakeRequest(201, { success: true, data: {} })
  await addCustomerContact(add.request, id, { kind: 'phone', value: '0917 123 4567', label: 'Mobile' })
  assert.equal(add.calls[0][0], `/api/admin/customers/${id}/contacts`)
  assert.deepEqual(body(add.calls), { kind: 'phone', value: '0917 123 4567', label: 'Mobile' })

  const edit = fakeRequest(200, { success: true, data: {} })
  await updateCustomerContact(edit.request, id, other, { label: 'Office' })
  assert.equal(edit.calls[0][0], `/api/admin/customers/${id}/contacts/${other}`)
  assert.equal(edit.calls[0][1].method, 'PATCH')

  const remove = fakeRequest(200, { success: true, data: null })
  await removeCustomerContact(remove.request, id, other)
  assert.equal(remove.calls[0][1].method, 'DELETE')
})

test('inquiry card: link sends the expected customer and only the contacts asked for', async () => {
  const card = fakeRequest(200, { success: true, data: { inquiry: { id: inquiryId } } })
  await loadInquiryCustomer(card.request, inquiryId)
  assert.equal(card.calls[0][0], `/api/admin/customers/inquiry/${inquiryId}`)

  const link = fakeRequest(200, { success: true, data: { customer_id: id, contacts_added: [], problems: [] } })
  await linkInquiryCustomer(link.request, inquiryId, { customerId: id, expected: null })
  assert.equal(link.calls[0][1].method, 'PUT')
  assert.deepEqual(body(link.calls), { customer_id: id, expected_customer_id: null })

  await linkInquiryCustomer(link.request, inquiryId, { customerId: other, expected: id, addEmail: true })
  assert.deepEqual(body(link.calls, 1), { customer_id: other, expected_customer_id: id, add_email: true })

  await linkInquiryCustomer(link.request, inquiryId, { customerId: null, expected: other })
  assert.deepEqual(body(link.calls, 2), { customer_id: null, expected_customer_id: other })

  const moved = fakeRequest(409, { success: false, code: 'LINK_CHANGED', message: 'Changed' })
  await assert.rejects(linkInquiryCustomer(moved.request, inquiryId, { customerId: id, expected: null }), (error) => error.code === 'LINK_CHANGED')
})

test('inquiry card: new customer and new project from the inquiry', async () => {
  const customer = fakeRequest(201, { success: true, data: { id } })
  await createCustomerFromInquiry(customer.request, inquiryId, { name: 'Ana' }, [])
  assert.equal(customer.calls[0][0], `/api/admin/customers/inquiry/${inquiryId}/customer`)
  assert.equal(customer.calls[0][1].method, 'POST')

  const project = fakeRequest(201, { success: true, data: { project_id: projectId } })
  const created = await createProjectFromInquiry(project.request, inquiryId, { name: 'Kitchen', project_type: 'renovation', location: '', description: '' }, true)
  assert.equal(created.project_id, projectId)
  assert.equal(project.calls[0][0], `/api/admin/customers/inquiry/${inquiryId}/project`)
  assert.deepEqual(body(project.calls), { project: { name: 'Kitchen', project_type: 'renovation', location: '', description: '' }, link_customer: true })
})

test('pick and project card', async () => {
  const pick = fakeRequest(200, { success: true, data: [] })
  await pickCustomers(pick.request, 'ana & co')
  assert.equal(pick.calls[0][0], '/api/admin/customers/pick?q=ana+%26+co')

  const card = fakeRequest(200, { success: true, data: { customer: null } })
  await loadProjectCustomer(card.request, projectId)
  assert.equal(card.calls[0][0], `/api/admin/customers/project/${projectId}`)

  const save = fakeRequest(200, { success: true, data: {} })
  await saveProjectCustomer(save.request, projectId, { customerId: id, sourceInquiryId: null, expectedUpdatedAt: null })
  assert.equal(save.calls[0][1].method, 'PUT')
  assert.deepEqual(body(save.calls), { customer_id: id, source_inquiry_id: null, expected_updated_at: null })
})

test('an unreadable answer becomes a plain error', async () => {
  const request = async () => ({ ok: true, status: 200, async json() { throw new Error('not json') } })
  await assert.rejects(loadCustomer(request, id), (error) => error instanceof CustomersApiError && error.message === 'Unable to load the customer.')
})
