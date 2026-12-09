// Pure helpers for the W1 admin Website page: field definitions, form
// conversion and checks (mirroring the server rules), labels and messages.
import { WebsiteApiError } from './websiteManagementApi.js'

export const websiteDocuments = Object.freeze({
  contact: Object.freeze({
    key: 'contact',
    title: 'Contact',
    description: 'Shown in the Contact section and reused in the Footer.',
    fields: Object.freeze([
      { key: 'email', label: 'Email address', help: 'For example braunwork.hcorp@gmail.com', input: 'email' },
      {
        key: 'phone_e164',
        label: 'Phone number',
        help: 'International format without spaces, for example +639054528100. Shown on the website as +63 905 452 8100.',
        input: 'tel',
      },
      { key: 'instagram_handle', label: 'Instagram handle', help: 'Without the @, for example braunwork.h', input: 'text' },
      { key: 'location', label: 'Location', help: 'Up to 120 characters. The Footer’s bottom line is built from this.', input: 'text' },
    ]),
  }),
  footer: Object.freeze({
    key: 'footer',
    title: 'Footer',
    description: 'Company name and the Services list in the Footer. Contact details come from Contact.',
    fields: Object.freeze([
      { key: 'company_name', label: 'Company name', help: 'Shown after the © year, up to 120 characters.', input: 'text' },
      {
        key: 'service_labels',
        label: 'Services list',
        help: 'One service per line, 1 to 8 lines, each up to 60 characters.',
        input: 'lines',
      },
    ]),
  }),
})

export const websiteDocumentKeys = Object.freeze(['contact', 'footer'])

export function fieldLabel(docKey, fieldKey) {
  return websiteDocuments[docKey]?.fields.find((field) => field.key === fieldKey)?.label ?? fieldKey
}

export function contentToForm(docKey, content) {
  const form = {}
  for (const field of websiteDocuments[docKey].fields) {
    const value = content?.[field.key]
    form[field.key] = field.input === 'lines'
      ? (Array.isArray(value) ? value.join('\n') : '')
      : (typeof value === 'string' ? value : '')
  }
  return form
}

function splitLines(value) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
}

// Trimmed content in the shape the server expects.
export function formToContent(docKey, form) {
  const content = {}
  for (const field of websiteDocuments[docKey].fields) {
    const value = form[field.key] ?? ''
    content[field.key] = field.input === 'lines' ? splitLines(value) : value.trim()
  }
  return content
}

const forbiddenCharacters = /[\p{Cc}<>]/u

function textError(value, max) {
  if ([...value].length < 1) return 'Required.'
  if ([...value].length > max) return `Use at most ${max} characters.`
  if (forbiddenCharacters.test(value)) return 'Remove line breaks and the characters < and >.'
  return null
}

// Field errors with plain messages; empty object when the form is valid.
export function validateWebsiteForm(docKey, form) {
  const content = formToContent(docKey, form)
  const errors = {}
  if (docKey === 'contact') {
    const emailError = textError(content.email, 254)
    errors.email = emailError ??
      (/^[^@\s]+@[^@\s]+\.[^@\s]+$/u.test(content.email) ? null : 'Enter a valid email address.')
    errors.phone_e164 = /^\+[1-9][0-9]{7,14}$/.test(content.phone_e164)
      ? null
      : 'Use international format: + then 8 to 15 digits, no spaces (for example +639054528100).'
    errors.instagram_handle = /^[A-Za-z0-9._]{1,30}$/.test(content.instagram_handle)
      ? null
      : 'Use 1 to 30 letters, numbers, dots or underscores, without the @.'
    errors.location = textError(content.location, 120)
  } else {
    errors.company_name = textError(content.company_name, 120)
    const labels = content.service_labels
    if (labels.length < 1 || labels.length > 8) {
      errors.service_labels = 'Enter 1 to 8 services, one per line.'
    } else {
      const bad = labels.find((label) => textError(label, 60))
      errors.service_labels = bad ? `Each service: ${textError(bad, 60).toLowerCase()}` : null
    }
  }
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message))
}

// Fields whose value in the form differs from the saved draft.
export function changedWebsiteFields(docKey, form, draftContent) {
  const content = formToContent(docKey, form)
  return websiteDocuments[docKey].fields
    .map((field) => field.key)
    .filter((key) => JSON.stringify(content[key]) !== JSON.stringify(draftContent?.[key]))
}

// An admin may confirm a field that is unconfirmed in the draft or changed in
// the form (the same rule as the database).
export function confirmableFields(docKey, unconfirmed, changed) {
  const set = new Set([...(unconfirmed ?? []), ...(changed ?? [])])
  return websiteDocuments[docKey].fields.map((field) => field.key).filter((key) => set.has(key))
}

// Whether "Save draft" has anything to send.
export function hasSomethingToSave(changed, confirmFields) {
  return changed.length > 0 || confirmFields.length > 0
}

// Publishing with unconfirmed values is allowed, with a warning.
export function publishWarning(docKey, unconfirmed) {
  if (!Array.isArray(unconfirmed) || unconfirmed.length === 0) {
    return null
  }
  const names = unconfirmed.map((key) => fieldLabel(docKey, key)).join(', ')
  return `${unconfirmed.length === 1 ? 'This value has' : 'These values have'} not been confirmed by the company yet: ${names}. They will appear on the public website if you publish.`
}

const sourceLabels = { seed: 'Initial content', draft: 'Draft saved', restore: 'Restored' }

export function versionSourceLabel(source) {
  return sourceLabels[source] ?? 'Version'
}

// FE-D8-1: show the creator name only when the server supplied one (admins);
// otherwise the fixed label. Never "undefined" or an empty name.
export function versionCreatorText(version) {
  const label = typeof version?.created_by_label === 'string' && version.created_by_label.trim()
    ? version.created_by_label
    : 'Team member'
  const name = typeof version?.created_by_name === 'string' ? version.created_by_name.trim() : ''
  if (!name || label === 'You' || label === 'Initial content') {
    return label
  }
  return `${name} (${label})`
}

// Turns a failed request into what the page shows. Changes whose result is
// unknown are never retried automatically: the user reloads to check.
export function describeWebsiteError(error, { change = false } = {}) {
  if (!(error instanceof WebsiteApiError)) {
    return {
      kind: change ? 'unknown' : 'error',
      message: change
        ? 'The result of this change is unknown. Reload to check the current content before trying again.'
        : 'Unable to reach the service. Please try again.',
    }
  }
  if (error.status === 409) {
    return {
      kind: 'conflict',
      message: 'This content was changed meanwhile (perhaps by someone else). Reload the latest version, then make your change again.',
    }
  }
  if (error.status === 410) {
    return { kind: 'expired', message: 'This preview is no longer valid. Open a new preview before publishing.' }
  }
  if (error.status === 403) {
    return { kind: 'forbidden', message: error.message || 'You do not have permission for this website action.' }
  }
  if (change && error.status === 503) {
    return { kind: 'unknown', message: error.message }
  }
  return { kind: 'error', message: error.message }
}
