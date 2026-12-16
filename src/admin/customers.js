import { customerActivityLabels, normalizeContact } from '../../shared/customerSpec.js'

// Small helpers for the customer pages (no requests here).

export const initialCustomerFilters = Object.freeze({ search: '', filter: 'active' })

export const customerFilterOptions = Object.freeze([
  Object.freeze({ value: 'active', label: 'Active' }),
  Object.freeze({ value: 'archived', label: 'Archived' }),
  Object.freeze({ value: 'all', label: 'All' }),
])

export function describeCustomerError(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.status === 401) return 'Your session has ended. Sign in again.'
  if (error?.name === 'CustomersApiError' && typeof error.message === 'string' && error.message) return error.message
  if (error?.status === 403) return 'You do not have permission to do this.'
  return fallback
}

// True when a save may or may not have happened: no answer (network), a
// server fault (5xx, except "switched off") or an answer that could not be
// read. A form must not offer the same create again blindly then: the
// record may already exist. A 4xx answer means the server refused it.
export function isUnknownOutcome(error) {
  if (error?.name !== 'CustomersApiError') return true
  if (['CUSTOMERS_DISABLED', 'PROJECTS_DISABLED'].includes(error.code)) return false
  return !(error.status >= 400 && error.status < 500)
}

export const unknownOutcomeMessage = (what) =>
  `The result is unknown: ${what} may have been saved. Press Cancel to see the current state before trying again.`

export function contactKindLabel(kind) {
  return kind === 'email' ? 'Email' : kind === 'phone' ? 'Phone' : 'Contact'
}

// "Inquiry linked: Kitchen renovation" for one history row.
export function describeActivity(row) {
  const label = customerActivityLabels[row?.action] ?? 'Change'
  const kind = String(row?.action ?? '').startsWith('project') ? 'a project' : 'an inquiry'
  return `${label}: ${row?.target || `${kind} (no longer visible)`}`
}

// The contacts shown first in a list row: the first email and phone.
export function primaryContacts(customer) {
  const contacts = Array.isArray(customer?.contacts) ? customer.contacts : []
  return ['email', 'phone'].map((kind) => contacts.find((c) => c.kind === kind)?.value).filter(Boolean)
}

export function describeCustomerListEmpty({ search, filter }) {
  if (search) return { title: 'No customer matches this search.', text: 'Search looks at names, companies, locations, emails and phone numbers.' }
  if (filter === 'archived') return { title: 'No archived customers.', text: 'Archived customers appear here.' }
  return { title: 'No customers yet.', text: 'Create one here, or from an inquiry.' }
}

// What a suggestion matched, in words.
export function describeMatch(matchedBy) {
  const list = Array.isArray(matchedBy) ? matchedBy : []
  if (list.includes('email') && list.includes('phone')) return 'Same email and phone'
  if (list.includes('email')) return 'Same email'
  if (list.includes('phone')) return 'Same phone'
  return 'Possible match'
}

// The contacts offered for a new customer made from an inquiry (the
// inquiry itself is never changed).
export function contactsFromInquiry(inquiry) {
  const list = []
  if (inquiry?.email) list.push({ kind: 'email', value: inquiry.email, label: 'From inquiry' })
  if (inquiry?.phone) list.push({ kind: 'phone', value: inquiry.phone, label: 'From inquiry' })
  return list
}

// True when two contacts are the same email or phone, written either way.
export function sameContact(a, b) {
  return a?.kind === b?.kind && normalizeContact(a.kind, a.value) === normalizeContact(b.kind, b.value)
}
