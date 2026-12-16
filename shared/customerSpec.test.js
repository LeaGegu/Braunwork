import assert from 'node:assert/strict'
import test from 'node:test'
import {
  contactFromInquiry,
  customerLimits,
  normalizeContact,
  normalizeEmail,
  normalizePhone,
  validateContact,
  validateContacts,
  validateCustomer,
} from './customerSpec.js'

test('matching form: email lower case; Philippine mobiles written three ways are one', () => {
  assert.equal(normalizeEmail('  Ana.Cruz@Example.PH '), 'ana.cruz@example.ph')
  for (const written of ['0917 123 4567', '917-123-4567', '+63 (917) 123 4567', '63 917 123 4567']) {
    assert.equal(normalizePhone(written), '639171234567', written)
  }
  // A landline or a foreign number keeps its digits as written.
  assert.equal(normalizePhone('(02) 8123 4567'), '0281234567')
  assert.equal(normalizePhone('+1 415 555 0100'), '14155550100')
  assert.equal(normalizeContact('email', 'A@B.CO'), 'a@b.co')
  assert.equal(normalizeContact('phone', '0917.123.4567'), '639171234567')
})

test('customer: a name is required; the rest is optional and trimmed', () => {
  assert.deepEqual(validateCustomer({ name: '  Ana Cruz ' }), { value: { name: 'Ana Cruz', company: '', location: '', notes: '' }, errors: {} })
  assert.equal(validateCustomer({ name: '   ' }).errors.name, 'Required.')
  assert.equal(validateCustomer({ name: 'A', extra: 1 }).errors.form, 'The customer is invalid.')
  assert.equal(validateCustomer(null).errors.form, 'The customer is invalid.')
  assert.equal(validateCustomer([]).errors.form, 'The customer is invalid.')
})

test('customer: limits and characters', () => {
  assert.match(validateCustomer({ name: 'x'.repeat(customerLimits.name + 1) }).errors.name, /at most 160/)
  assert.equal(Object.keys(validateCustomer({ name: 'x'.repeat(customerLimits.name) }).errors).length, 0)
  assert.match(validateCustomer({ name: 'Ana\nCruz' }).errors.name, /line breaks/)
  // Notes may have line breaks and tabs, but not other control characters.
  assert.equal(validateCustomer({ name: 'A', notes: 'Line one\r\n\tLine two' }).value.notes, 'Line one\n\tLine two')
  assert.ok(validateCustomer({ name: 'A', notes: 'bad\u0007bell' }).errors.notes)
  assert.ok(validateCustomer({ name: 'A', notes: 'x'.repeat(customerLimits.notes + 1) }).errors.notes)
})

test('customer: partial checks only the fields sent (for an edit)', () => {
  assert.deepEqual(validateCustomer({ company: ' Casa ' }, { partial: true }), { value: { company: 'Casa' }, errors: {} })
  assert.deepEqual(validateCustomer({}, { partial: true }), { value: {}, errors: {} })
})

test('contact: email and phone rules', () => {
  assert.deepEqual(validateContact({ kind: 'email', value: ' ana@x.ph ', label: ' Work ' }), { value: { kind: 'email', value: 'ana@x.ph', label: 'Work' }, errors: {} })
  assert.ok(validateContact({ kind: 'email', value: 'ana@x' }).errors.value)
  assert.ok(validateContact({ kind: 'email', value: 'a b@x.ph' }).errors.value)
  assert.ok(validateContact({ kind: 'email', value: `${'a'.repeat(250)}@x.ph` }).errors.value)
  assert.equal(Object.keys(validateContact({ kind: 'phone', value: '+63 (917) 123-4567' }).errors).length, 0)
  assert.ok(validateContact({ kind: 'phone', value: '12345' }).errors.value, 'too few digits')
  assert.ok(validateContact({ kind: 'phone', value: '1234567890123456' }).errors.value, 'too many digits')
  assert.ok(validateContact({ kind: 'phone', value: '0917 ABC 4567' }).errors.value)
  assert.ok(validateContact({ kind: 'fax', value: '1234567' }).errors.kind)
  assert.ok(validateContact({ kind: 'email', value: '' }).errors.value)
  assert.ok(validateContact({ kind: 'email', value: 'a@x.ph', label: 'x'.repeat(customerLimits.label + 1) }).errors.label)
  assert.equal(validateContact({ kind: 'email', value: 'a@x.ph', id: 'x' }).errors.form, 'The contact is invalid.')
})

test('contacts: the same contact twice is refused, written either way; at most 20', () => {
  const twice = validateContacts([
    { kind: 'phone', value: '0917 123 4567' },
    { kind: 'phone', value: '+63 917 123 4567' },
    { kind: 'email', value: 'A@X.PH' },
    { kind: 'email', value: 'a@x.ph' },
  ])
  assert.equal(twice.value.length, 2)
  assert.deepEqual(Object.keys(twice.errors), ['1', '3'])
  // The same email as a phone is no duplicate (different kinds).
  assert.equal(validateContacts([{ kind: 'email', value: 'a@x.ph' }, { kind: 'phone', value: '0917 123 4567' }]).value.length, 2)
  const many = Array.from({ length: 21 }, (_, i) => ({ kind: 'email', value: `p${i}@x.ph` }))
  assert.match(validateContacts(many).errors.form, /at most 20/)
  assert.equal(validateContacts(many.slice(0, 20)).value.length, 20)
  assert.equal(validateContacts('x').errors.form, 'The contacts are invalid.')
})

test('a contact from an inquiry is offered only when it passes the rules', () => {
  assert.deepEqual(contactFromInquiry('email', 'Ana@X.ph'), { kind: 'email', value: 'Ana@X.ph', label: 'From inquiry' })
  assert.equal(contactFromInquiry('phone', 'call me'), null)
  assert.equal(contactFromInquiry('phone', ''), null)
  assert.equal(contactFromInquiry('phone', null), null)
})
