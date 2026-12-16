// Rules for a customer record (Customer Management). One description, used
// by the admin pages, by the backend and, for the lengths, the patterns and
// the matching form of an email address or phone number, by the database
// script backend/sql/c1_customers.sql (the rehearsal compares the two).
//
// Customers are INTERNAL: nothing here is ever public. Nothing is linked or
// merged automatically: matches are only suggestions, staff decide.

export const customerLimits = Object.freeze({
  name: 160,
  company: 160,
  location: 300,
  notes: 8000,
  label: 60,
  contactsPerCustomer: 20,
  emailLength: 254,
  phoneLength: 40,
  phoneDigitsMin: 7,
  phoneDigitsMax: 15,
  search: 100,
})

export const contactKinds = Object.freeze(['email', 'phone'])
export const customerFields = Object.freeze(['name', 'company', 'location', 'notes'])
export const customerFilters = Object.freeze(['active', 'archived', 'all'])

export const customerActivityLabels = Object.freeze({
  inquiry_linked: 'Inquiry linked',
  inquiry_unlinked: 'Inquiry unlinked',
  project_linked: 'Project linked',
  project_unlinked: 'Project unlinked',
})

const controlCharacters = /\p{Cc}/u
const controlExceptBreaks = /[^\P{Cc}\n\t]/u
// The same patterns as the database (c1_customers.sql).
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/u
const phonePattern = /^\+?[0-9 ().-]+$/

const characters = (value) => [...value].length
const digitsOf = (value) => String(value).replace(/[^0-9]/g, '')

// The matching form of an email address: lower case. (The database stores
// the same value in customer_contacts.normalized.)
export function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase()
}

// The matching form of a phone number: digits only; a Philippine mobile
// number written 0917…, 917… or +63 917… always becomes 63917….
export function normalizePhone(value) {
  const digits = digitsOf(value ?? '')
  if (/^09\d{9}$/.test(digits)) return `63${digits.slice(1)}`
  if (/^9\d{9}$/.test(digits)) return `63${digits}`
  return digits
}

export function normalizeContact(kind, value) {
  return kind === 'email' ? normalizeEmail(value) : normalizePhone(value)
}

function lineText(value, max, { required = false } = {}) {
  if (typeof value !== 'string') return { error: 'Enter text.' }
  const text = value.trim()
  if (required && text === '') return { error: 'Required.' }
  if (characters(text) > max) return { error: `Use at most ${max} characters.` }
  if (controlCharacters.test(text)) return { error: 'Remove line breaks and tabs.' }
  return { value: text }
}

function longText(value, max) {
  if (typeof value !== 'string') return { error: 'Enter text.' }
  const text = value.replace(/\r\n?/g, '\n').trim()
  if (characters(text) > max) return { error: `Use at most ${max} characters.` }
  if (controlExceptBreaks.test(text)) return { error: 'Remove the unusual characters.' }
  return { value: text }
}

// One customer as a person entered it. Returns { value, errors } like
// validateProject; with partial: true only the fields present are checked.
export function validateCustomer(input, { partial = false } = {}) {
  const errors = {}
  const value = {}
  if (input === null || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some((key) => !customerFields.includes(key))) {
    return { value, errors: { form: 'The customer is invalid.' } }
  }
  const has = (key) => Object.hasOwn(input, key)
  const take = (key, result) => {
    if (result.error) errors[key] = result.error
    else value[key] = result.value
  }
  if (has('name') || !partial) take('name', lineText(input.name ?? '', customerLimits.name, { required: true }))
  for (const key of ['company', 'location']) {
    if (has(key)) take(key, lineText(input[key], customerLimits[key]))
    else if (!partial) value[key] = ''
  }
  if (has('notes')) take('notes', longText(input.notes, customerLimits.notes))
  else if (!partial) value.notes = ''
  return { value, errors }
}

// One contact. Returns { value: { kind, value, label }, errors }.
export function validateContact(input) {
  const errors = {}
  if (input === null || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some((key) => !['kind', 'value', 'label'].includes(key))) {
    return { value: {}, errors: { form: 'The contact is invalid.' } }
  }
  const kind = input.kind
  if (!contactKinds.includes(kind)) errors.kind = 'Choose email or phone.'
  const text = typeof input.value === 'string' ? input.value.trim() : ''
  if (text === '') errors.value = 'Required.'
  else if (controlCharacters.test(text)) errors.value = 'Remove line breaks and tabs.'
  else if (kind === 'email') {
    if (characters(text) > customerLimits.emailLength || !emailPattern.test(text)) errors.value = 'Enter a valid email address.'
  } else if (kind === 'phone') {
    const digits = digitsOf(text).length
    if (characters(text) > customerLimits.phoneLength || !phonePattern.test(text)
        || digits < customerLimits.phoneDigitsMin || digits > customerLimits.phoneDigitsMax) {
      errors.value = 'Enter a phone number (digits, spaces, + - ( ) . only; 7 to 15 digits).'
    }
  }
  const label = lineText(input.label ?? '', customerLimits.label)
  if (label.error) errors.label = label.error
  return { value: { kind, value: text, label: label.value ?? '' }, errors }
}

// A contact list for a new customer: each one valid, none twice.
export function validateContacts(list) {
  if (!Array.isArray(list)) return { value: [], errors: { form: 'The contacts are invalid.' } }
  if (list.length > customerLimits.contactsPerCustomer) {
    return { value: [], errors: { form: `A customer can have at most ${customerLimits.contactsPerCustomer} contacts.` } }
  }
  const value = []
  const errors = {}
  const seen = new Set()
  list.forEach((item, index) => {
    const checked = validateContact(item)
    if (Object.keys(checked.errors).length > 0) {
      errors[index] = checked.errors
      return
    }
    const key = `${checked.value.kind}:${normalizeContact(checked.value.kind, checked.value.value)}`
    if (seen.has(key)) {
      errors[index] = { value: 'This contact is listed twice.' }
      return
    }
    seen.add(key)
    value.push(checked.value)
  })
  return { value, errors }
}

// A phone or email from an inquiry, ready to offer as a new contact (or
// null when it would not pass the rules). The inquiry itself is never
// changed.
export function contactFromInquiry(kind, raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return null
  const checked = validateContact({ kind, value: raw, label: 'From inquiry' })
  return Object.keys(checked.errors).length === 0 ? checked.value : null
}
