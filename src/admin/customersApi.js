// API client for Customer Management (/api/admin/customers) and for the
// customer cards on the inquiry and project pages. The backend and the
// database check every permission and rule again; this client only sends
// requests and turns failures into CustomersApiError (HTTP status, the
// server's code and, for a refused form, the field messages).

const customersPath = '/api/admin/customers'

export class CustomersApiError extends Error {
  constructor(message, { status = 0, code = null, errors = null } = {}) {
    super(message)
    this.name = 'CustomersApiError'
    this.status = status
    this.code = code
    this.errors = errors
  }
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

async function readResponse(response, fallback = 'Unable to complete the request.') {
  let payload
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok || payload?.success !== true) {
    throw new CustomersApiError(typeof payload?.message === 'string' ? payload.message : fallback, {
      status: response.status ?? 0,
      code: typeof payload?.code === 'string' ? payload.code : null,
      errors: isRecord(payload?.errors) ? payload.errors : null,
    })
  }
  return payload.data
}

const path = (...parts) => [customersPath, ...parts.map((part) => encodeURIComponent(part))].join('/')
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

// { enabled: false } while Customers is switched off on the server (or the
// server does not have it yet); otherwise what the signed-in person may do.
export async function loadCustomersAccess(request) {
  let data
  try {
    data = await readResponse(await request(`${customersPath}/access`))
  } catch (error) {
    if (error instanceof CustomersApiError && (error.code === 'CUSTOMERS_DISABLED' || error.status === 404)) {
      return { enabled: false, canManage: false, canEditProjects: false, projects: false }
    }
    throw error
  }
  if (!isRecord(data)) throw new CustomersApiError('The server answer was invalid.')
  return {
    enabled: true,
    canManage: data.can_manage === true,
    canEditProjects: data.can_edit_projects === true,
    projects: data.projects === true,
  }
}

export function customerListAddress({ search = '', filter = 'active', page = 1 } = {}) {
  const query = new URLSearchParams()
  if (search) query.set('q', search)
  if (filter !== 'active') query.set('filter', filter)
  if (page > 1) query.set('page', String(page))
  const text = query.toString()
  return text ? `${customersPath}?${text}` : customersPath
}

export async function loadCustomers(request, filters) {
  return readResponse(await request(customerListAddress(filters)), 'Unable to load customers.')
}

export async function loadCustomerSummary(request) {
  return readResponse(await request(`${customersPath}/summary`))
}

export async function loadCustomer(request, customerId) {
  return readResponse(await request(path(customerId)), 'Unable to load the customer.')
}

// customer: { name, company, location, notes }; contacts: [{ kind, value, label }].
export async function createCustomer(request, customer, contacts) {
  return readResponse(await request(customersPath, json('POST', { customer, contacts })), 'The customer could not be saved.')
}

export async function updateCustomer(request, customerId, expectedUpdatedAt, changes) {
  return readResponse(await request(path(customerId), json('PATCH', { expected_updated_at: expectedUpdatedAt, changes })),
    'The customer could not be saved.')
}

export async function addCustomerContact(request, customerId, contact) {
  return readResponse(await request(path(customerId, 'contacts'), json('POST', contact)), 'The contact could not be added.')
}

export async function updateCustomerContact(request, customerId, contactId, changes) {
  return readResponse(await request(path(customerId, 'contacts', contactId), json('PATCH', changes)), 'The contact could not be saved.')
}

export async function removeCustomerContact(request, customerId, contactId) {
  await readResponse(await request(path(customerId, 'contacts', contactId), { method: 'DELETE' }), 'The contact could not be removed.')
}

// The customer card on an inquiry.
export async function loadInquiryCustomer(request, inquiryId) {
  return readResponse(await request(path('inquiry', inquiryId)), 'Unable to load the customer of this inquiry.')
}

// Links, moves or unlinks; `expected` is the customer the screen showed.
export async function linkInquiryCustomer(request, inquiryId, { customerId, expected, addEmail = false, addPhone = false }) {
  const body = { customer_id: customerId, expected_customer_id: expected }
  if (addEmail) body.add_email = true
  if (addPhone) body.add_phone = true
  return readResponse(await request(path('inquiry', inquiryId, 'customer'), json('PUT', body)), 'The link could not be saved.')
}

export async function createCustomerFromInquiry(request, inquiryId, customer, contacts) {
  return readResponse(await request(path('inquiry', inquiryId, 'customer'), json('POST', { customer, contacts })), 'The customer could not be saved.')
}

export async function createProjectFromInquiry(request, inquiryId, project, linkCustomer) {
  return readResponse(await request(path('inquiry', inquiryId, 'project'), json('POST', { project, link_customer: linkCustomer })),
    'The project could not be created.')
}

export async function pickCustomers(request, search) {
  return readResponse(await request(`${customersPath}/pick?${new URLSearchParams({ q: search })}`), 'Unable to search customers.')
}

// The customer card on a project.
export async function loadProjectCustomer(request, projectId) {
  return readResponse(await request(path('project', projectId)), 'Unable to load the customer of this project.')
}

export async function saveProjectCustomer(request, projectId, { customerId, sourceInquiryId, expectedUpdatedAt }) {
  return readResponse(await request(path('project', projectId), json('PUT', {
    customer_id: customerId, source_inquiry_id: sourceInquiryId, expected_updated_at: expectedUpdatedAt,
  })), 'The link could not be saved.')
}
