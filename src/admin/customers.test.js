import assert from 'node:assert/strict'
import test from 'node:test'
import {
  contactKindLabel,
  contactsFromInquiry,
  customerFilterOptions,
  describeActivity,
  describeCustomerError,
  describeCustomerListEmpty,
  describeMatch,
  initialCustomerFilters,
  isUnknownOutcome,
  primaryContacts,
  sameContact,
  unknownOutcomeMessage,
} from './customers.js'

test('filters: Active first and the default', () => {
  assert.deepEqual(customerFilterOptions.map((o) => o.value), ['active', 'archived', 'all'])
  assert.equal(initialCustomerFilters.filter, 'active')
})

test('errors: signed out, server message, no permission, fallback', () => {
  assert.equal(describeCustomerError({ status: 401 }), 'Your session has ended. Sign in again.')
  assert.equal(describeCustomerError({ name: 'CustomersApiError', status: 409, message: 'Someone else changed it.' }), 'Someone else changed it.')
  assert.equal(describeCustomerError({ status: 403 }), 'You do not have permission to do this.')
  assert.equal(describeCustomerError(new Error('boom'), 'Try later.'), 'Try later.')
})

test('unknown outcome: no answer, server faults and unreadable answers; never a refusal or "switched off"', () => {
  const api = (status, code = null) => ({ name: 'CustomersApiError', status, code })
  assert.equal(isUnknownOutcome(new TypeError('Failed to fetch')), true)
  assert.equal(isUnknownOutcome(undefined), true)
  assert.equal(isUnknownOutcome(api(0)), true)
  assert.equal(isUnknownOutcome(api(200)), true)
  assert.equal(isUnknownOutcome(api(500)), true)
  assert.equal(isUnknownOutcome(api(503, 'SAVE_UNAVAILABLE')), true)
  assert.equal(isUnknownOutcome(api(503, 'CUSTOMERS_DISABLED')), false)
  assert.equal(isUnknownOutcome(api(503, 'PROJECTS_DISABLED')), false)
  for (const status of [400, 401, 403, 404, 409]) assert.equal(isUnknownOutcome(api(status)), false)
  assert.match(unknownOutcomeMessage('the customer'), /^The result is unknown: the customer may have been saved\. Press Cancel/)
})

test('history rows read as plain sentences, also when the target is gone', () => {
  assert.match(describeActivity({ action: 'inquiry_linked', target: 'Kitchen renovation' }), /Kitchen renovation$/)
  assert.match(describeActivity({ action: 'project_unlinked', target: null }), /a project \(no longer visible\)$/)
  assert.match(describeActivity({ action: 'inquiry_unlinked' }), /an inquiry \(no longer visible\)$/)
  assert.equal(contactKindLabel('email'), 'Email')
  assert.equal(contactKindLabel('phone'), 'Phone')
})

test('list row shows the first email and phone', () => {
  assert.deepEqual(primaryContacts({ contacts: [
    { kind: 'email', value: 'a@x.ph' }, { kind: 'email', value: 'b@x.ph' }, { kind: 'phone', value: '0917 123 4567' },
  ] }), ['a@x.ph', '0917 123 4567'])
  assert.deepEqual(primaryContacts({}), [])
})

test('empty list explains itself', () => {
  assert.match(describeCustomerListEmpty({ search: 'x', filter: 'active' }).title, /No customer matches/)
  assert.match(describeCustomerListEmpty({ search: '', filter: 'archived' }).title, /No archived/)
  assert.match(describeCustomerListEmpty({ search: '', filter: 'active' }).title, /No customers yet/)
})

test('matches say what matched; nothing more is claimed', () => {
  assert.equal(describeMatch(['email', 'phone']), 'Same email and phone')
  assert.equal(describeMatch(['email']), 'Same email')
  assert.equal(describeMatch(['phone']), 'Same phone')
  assert.equal(describeMatch(undefined), 'Possible match')
})

test('contacts from an inquiry: only what it has; the same contact written two ways is one', () => {
  assert.deepEqual(contactsFromInquiry({ email: 'Ana@X.ph', phone: '' }), [{ kind: 'email', value: 'Ana@X.ph', label: 'From inquiry' }])
  assert.equal(contactsFromInquiry({ email: 'a@x.ph', phone: '0917 123 4567' }).length, 2)
  assert.equal(sameContact({ kind: 'phone', value: '0917 123 4567' }, { kind: 'phone', value: '+63 917-123-4567' }), true)
  assert.equal(sameContact({ kind: 'email', value: 'Ana@X.ph' }, { kind: 'email', value: 'ana@x.ph' }), true)
  assert.equal(sameContact({ kind: 'email', value: 'a@x.ph' }, { kind: 'phone', value: 'a@x.ph' }), false)
})
