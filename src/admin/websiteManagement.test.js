import assert from 'node:assert/strict'
import test from 'node:test'
import { validateWebsiteContent } from '../../backend/services/websiteCms.js'
import { builtInSiteContent } from '../data/siteContent.js'
import {
  changedWebsiteFields,
  confirmableFields,
  contentToForm,
  describeWebsiteError,
  fieldLabel,
  formToContent,
  hasSomethingToSave,
  publishWarning,
  validateWebsiteForm,
  versionCreatorText,
  versionSourceLabel,
  websiteDocuments,
} from './websiteManagement.js'
import { WebsiteApiError } from './websiteManagementApi.js'

const contact = builtInSiteContent.contact
const footer = builtInSiteContent.footer

test('every field has a clear label and help text', () => {
  for (const definition of Object.values(websiteDocuments)) {
    for (const field of definition.fields) {
      assert.ok(field.label.length > 3 && field.help.length > 10, field.key)
    }
  }
  assert.equal(fieldLabel('contact', 'phone_e164'), 'Phone number')
  assert.equal(fieldLabel('footer', 'service_labels'), 'Services list')
})

test('form round trip keeps the content exactly; services are one per line', () => {
  assert.deepEqual(formToContent('contact', contentToForm('contact', contact)), contact)
  const form = contentToForm('footer', footer)
  assert.equal(form.service_labels.split('\n').length, 6)
  assert.deepEqual(formToContent('footer', form), footer)
})

test('form values are trimmed and empty service lines dropped', () => {
  assert.deepEqual(
    formToContent('footer', { company_name: '  Braunwork  ', service_labels: ' Closet \r\n\n  Vanity\n' }),
    { company_name: 'Braunwork', service_labels: ['Closet', 'Vanity'] },
  )
})

test('a form that passes the page checks also passes the server rules', () => {
  for (const [docKey, content] of [['contact', contact], ['footer', footer]]) {
    const form = contentToForm(docKey, content)
    assert.deepEqual(validateWebsiteForm(docKey, form), {})
    assert.ok(validateWebsiteContent(docKey, formToContent(docKey, form)))
  }
})

test('page checks give a plain message per invalid field', () => {
  const errors = validateWebsiteForm('contact', {
    email: 'not-an-email', phone_e164: '0905 452 8100', instagram_handle: '@braunwork.h', location: '',
  })
  assert.deepEqual(Object.keys(errors).sort(), ['email', 'instagram_handle', 'location', 'phone_e164'])
  assert.match(errors.phone_e164, /international format/)
  assert.match(errors.instagram_handle, /without the @/)

  assert.match(validateWebsiteForm('contact', { ...contentToForm('contact', contact), location: 'A <b>' }).location, /< and >/)
  assert.match(validateWebsiteForm('footer', { company_name: 'B', service_labels: '' }).service_labels, /1 to 8/)
  assert.match(validateWebsiteForm('footer', { company_name: 'B', service_labels: Array(9).fill('A').join('\n') }).service_labels, /1 to 8/)
  assert.match(validateWebsiteForm('footer', { company_name: 'B', service_labels: 'x'.repeat(61) }).service_labels, /at most 60/)
})

test('changed fields compare the trimmed form with the saved draft', () => {
  const form = contentToForm('contact', contact)
  assert.deepEqual(changedWebsiteFields('contact', form, contact), [])
  assert.deepEqual(changedWebsiteFields('contact', { ...form, location: ` ${contact.location} ` }, contact), [])
  assert.deepEqual(
    changedWebsiteFields('contact', { ...form, email: 'new@example.com', location: 'Cavite' }, contact),
    ['email', 'location'],
  )
  const footerForm = contentToForm('footer', footer)
  assert.deepEqual(changedWebsiteFields('footer', { ...footerForm, service_labels: 'Closet' }, footer), ['service_labels'])
})

test('admins may confirm unconfirmed or changed fields (the database rule)', () => {
  assert.deepEqual(confirmableFields('contact', ['phone_e164'], ['email']), ['email', 'phone_e164'])
  assert.deepEqual(confirmableFields('contact', [], []), [])
  assert.equal(hasSomethingToSave([], []), false)
  assert.equal(hasSomethingToSave([], ['email']), true)
  assert.equal(hasSomethingToSave(['email'], []), true)
})

test('publishing with unconfirmed values shows a warning naming them', () => {
  assert.equal(publishWarning('contact', []), null)
  assert.match(publishWarning('contact', ['email', 'phone_e164']), /These values .*Email address, Phone number/)
  assert.match(publishWarning('footer', ['company_name']), /^This value has not been confirmed.*Company name/)
})

test('FE-D8-1: history shows a name only when the server supplies one', () => {
  assert.equal(versionCreatorText({ created_by_label: 'Staff' }), 'Staff')
  assert.equal(versionCreatorText({ created_by_label: 'Admin', created_by_name: 'Ana Admin' }), 'Ana Admin (Admin)')
  assert.equal(versionCreatorText({ created_by_label: 'Admin', created_by_name: null }), 'Admin')
  assert.equal(versionCreatorText({ created_by_label: 'Admin', created_by_name: '   ' }), 'Admin')
  assert.equal(versionCreatorText({ created_by_label: 'You', created_by_name: 'Viewer' }), 'You')
  assert.equal(versionCreatorText({ created_by_label: 'Initial content', created_by_name: null }), 'Initial content')
  for (const version of [{}, { created_by_label: '' }, { created_by_label: undefined, created_by_name: undefined }, null]) {
    const text = versionCreatorText(version)
    assert.equal(text, 'Team member')
    assert.doesNotMatch(text, /undefined|null/)
  }
})

test('version sources have readable names', () => {
  assert.equal(versionSourceLabel('seed'), 'Initial content')
  assert.equal(versionSourceLabel('draft'), 'Draft saved')
  assert.equal(versionSourceLabel('restore'), 'Restored')
  assert.equal(versionSourceLabel('other'), 'Version')
})

test('errors: conflicts, expired previews and unknown outcomes are told apart', () => {
  assert.equal(describeWebsiteError(new WebsiteApiError('x', { status: 409 }), { change: true }).kind, 'conflict')
  assert.equal(describeWebsiteError(new WebsiteApiError('x', { status: 410 }), { change: true }).kind, 'expired')
  assert.deepEqual(
    describeWebsiteError(new WebsiteApiError('Only an admin can confirm fields.', { status: 403 })),
    { kind: 'forbidden', message: 'Only an admin can confirm fields.' },
  )
  const unknown = describeWebsiteError(new WebsiteApiError('The result of this change is unknown. Reload…', { status: 503 }), { change: true })
  assert.equal(unknown.kind, 'unknown')
  // A connection failure during a change is an unknown outcome, never "try again".
  const network = describeWebsiteError(new Error('Unable to reach the service.'), { change: true })
  assert.equal(network.kind, 'unknown')
  assert.match(network.message, /unknown\. Reload/)
  assert.equal(describeWebsiteError(new Error('x')).kind, 'error')
  assert.deepEqual(
    describeWebsiteError(new WebsiteApiError('Nothing to save.', { status: 400 }), { change: true }),
    { kind: 'error', message: 'Nothing to save.' },
  )
})
