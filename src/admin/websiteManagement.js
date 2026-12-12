// Pure helpers for the admin Website page: field definitions, form
// conversion and checks (mirroring the server rules), labels and messages.
import { textProblem, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { WebsiteApiError } from './websiteManagementApi.js'

// What each page field is called in the form. The rules (lengths, how many
// items) come from shared/websiteContentSpec.js; only names and hints live
// here. `item` is what one entry of a list is called.
const accentHelp = 'Shown in the accent style after the heading. May be left empty.'
const sectionHead = [
  { key: 'label', label: 'Small label above the heading' },
  { key: 'heading', label: 'Heading' },
  { key: 'heading_accent', label: 'Heading, second part', help: accentHelp },
]
const pageDefinitions = {
  home: {
    title: 'Home',
    description: 'The opening section of the website: the large photo, the headline and the three cards below it.',
    fields: [
      { key: 'hero_script', label: 'Small script line', help: 'For example “Since 2019”. May be left empty.' },
      { key: 'hero_kicker', label: 'Line above the headline' },
      { key: 'hero_title', label: 'Headline' },
      { key: 'hero_title_accent', label: 'Headline, second part', help: 'Shown in the accent colour after the headline. May be left empty.' },
      { key: 'hero_lead', label: 'Introduction' },
      { key: 'cta_primary', label: 'Main button', help: 'Leads to the Contact section.' },
      { key: 'cta_secondary', label: 'Second button', help: 'Leads to the Projects section.' },
      { key: 'hero_facts', label: 'Short facts under the buttons' },
      { key: 'hero_side', label: 'Vertical side text', help: 'May be left empty.' },
      {
        key: 'slides',
        label: 'Photo captions',
        help: 'One caption for each of the four large photos, in the order they appear.',
        item: 'Photo',
        fields: [{ key: 'caption', label: 'Caption' }],
      },
      {
        key: 'cards',
        label: 'Three cards',
        help: 'The three cards under the large photo. They lead to the Services section.',
        item: 'Card',
        fields: [
          { key: 'label', label: 'Small label' },
          { key: 'title', label: 'Title' },
          { key: 'description', label: 'Description' },
        ],
      },
    ],
  },
  about: {
    title: 'About',
    description: 'The company story, Vision, Mission, values and the team text.',
    fields: [
      ...sectionHead,
      { key: 'motto', label: 'Motto line', help: 'May be left empty.' },
      { key: 'intro', label: 'Introduction paragraphs' },
      {
        key: 'story',
        label: 'Story',
        item: 'Story point',
        fields: [
          { key: 'marker', label: 'Marker', help: 'For example a year: 2019' },
          { key: 'title', label: 'Title' },
          { key: 'description', label: 'Text' },
        ],
      },
      { key: 'badge_label', label: 'Badge: small word', help: 'The badge on the photos, for example “Founded”.' },
      { key: 'badge_value', label: 'Badge: large value' },
      { key: 'badge_text', label: 'Badge: line below' },
      { key: 'vision_label', label: 'Vision: small label' },
      { key: 'vision_title', label: 'Vision: title' },
      { key: 'vision_text', label: 'Vision: text' },
      { key: 'mission_label', label: 'Mission: small label' },
      { key: 'mission_title', label: 'Mission: title' },
      { key: 'mission_text', label: 'Mission: text' },
      {
        key: 'values',
        label: 'Core values',
        item: 'Value',
        fields: [{ key: 'title', label: 'Title' }, { key: 'description', label: 'Text' }],
      },
      { key: 'team_label', label: 'Team: small label' },
      { key: 'team_title', label: 'Team: title' },
      { key: 'team_text', label: 'Team: text' },
    ],
  },
  services: {
    title: 'Services',
    description: 'The Services section: six service tiles, the other services and the call to action. The Footer has its own short Services list.',
    fields: [
      ...sectionHead,
      { key: 'intro', label: 'Introduction' },
      { key: 'link_label', label: 'Link under the introduction', help: 'Leads to the Contact section.' },
      {
        key: 'products',
        label: 'Service tiles',
        help: 'Six tiles, in the order of the photos on the website.',
        item: 'Tile',
        fields: [{ key: 'title', label: 'Title' }, { key: 'description', label: 'Description' }],
      },
      { key: 'other_label', label: 'Other services: heading' },
      { key: 'other_services', label: 'Other services' },
      { key: 'cta_label', label: 'Call to action: small label' },
      { key: 'cta_title', label: 'Call to action: title' },
      { key: 'cta_button', label: 'Call to action: button', help: 'Leads to the Contact section.' },
    ],
  },
  materials: {
    title: 'Materials',
    description: 'The Materials & Specifications section: the material groups and the six sample swatches.',
    fields: [
      ...sectionHead,
      { key: 'intro', label: 'Introduction' },
      {
        key: 'categories',
        label: 'Material groups',
        item: 'Group',
        fields: [{ key: 'title', label: 'Title' }, { key: 'items', label: 'Materials' }],
      },
      {
        key: 'swatches',
        label: 'Swatches',
        help: 'Six swatches, in the order of the pictures on the website.',
        item: 'Swatch',
        fields: [{ key: 'name', label: 'Name' }, { key: 'note', label: 'Note' }],
      },
    ],
  },
  process: {
    title: 'Process',
    description: 'The “Our process” section and its steps. The steps are numbered automatically.',
    fields: [
      ...sectionHead,
      { key: 'intro', label: 'Introduction' },
      {
        key: 'steps',
        label: 'Steps',
        item: 'Step',
        fields: [{ key: 'title', label: 'Title' }, { key: 'description', label: 'Text' }],
      },
    ],
  },
  reviews: {
    title: 'Reviews',
    description: 'Client reviews and notable mentions. Add only real reviews that the client agreed to show. A hidden entry stays here but does not appear on the website.',
    fields: [
      ...sectionHead,
      { key: 'intro', label: 'Introduction' },
      {
        key: 'reviews',
        label: 'Client reviews',
        item: 'Review',
        fields: [
          { key: 'author', label: 'Name shown' },
          { key: 'quote', label: 'Review text' },
          { key: 'hidden', label: 'Hide this review on the website' },
        ],
      },
      { key: 'mentions_label', label: 'Notable mentions: heading' },
      {
        key: 'mentions',
        label: 'Notable mentions',
        item: 'Mention',
        fields: [
          { key: 'author', label: 'Name shown' },
          { key: 'quote', label: 'Text' },
          { key: 'hidden', label: 'Hide this mention on the website' },
        ],
      },
    ],
  },
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

// Adds the input kind, the rule and a hint to a page field from its spec.
function describeField(field, rule) {
  const [type] = rule
  if (type === 'b') {
    return { ...field, input: 'checkbox', rule }
  }
  if (type === 's' || type === 't') {
    const optional = rule[1] === 0
    const hint = `Up to ${rule[2]} characters.`
    return {
      ...field,
      input: type === 't' ? 'multiline' : (rule[2] > 120 ? 'paragraph' : 'text'),
      rule,
      optional,
      help: field.help ? `${field.help} ${hint}` : hint,
    }
  }
  if (type === 'l') {
    const [, minItems, maxItems, , max] = rule
    const hint = `One per line, ${minItems === maxItems ? minItems : `${minItems} to ${maxItems}`} lines, each up to ${max} characters.`
    return { ...field, input: 'lines', rule, help: field.help ? `${field.help} ${hint}` : hint }
  }
  const [, minItems, maxItems, subRules] = rule
  const fixed = minItems === maxItems
  const hint = fixed
    ? `Always ${plural(minItems, 'entry').replace('entrys', 'entries')}.`
    : `${minItems} to ${maxItems} entries.`
  return {
    ...field,
    input: 'list',
    rule,
    fixed,
    minItems,
    maxItems,
    help: field.help ? `${field.help} ${hint}` : hint,
    fields: field.fields.map((sub) => describeField(sub, subRules[sub.key])),
  }
}

function pageDocument(key) {
  const definition = pageDefinitions[key]
  const rules = websitePageSpecs[key].fields
  const fields = definition.fields.map((field) => describeField(field, rules[field.key]))
  const missing = Object.keys(rules).filter((name) => !fields.some((field) => field.key === name))
  if (missing.length > 0 || fields.length !== Object.keys(rules).length) {
    throw new Error(`Website form definition for ${key} does not match its rules.`)
  }
  return Object.freeze({ key, title: definition.title, description: definition.description, fields: Object.freeze(fields) })
}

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
    description: 'Company name and the short Services list in the Footer. Contact details come from Contact; the Services section has its own tiles.',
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
  ...Object.fromEntries(Object.keys(pageDefinitions).map((key) => [key, pageDocument(key)])),
})

export const websiteDocumentKeys = Object.freeze(Object.keys(websiteDocuments))

// The order of the tabs: the order of the sections on the website.
export const websiteTabOrder = Object.freeze(['home', 'about', 'services', 'materials', 'process', 'reviews', 'contact', 'footer'])

export function fieldLabel(docKey, fieldKey) {
  return websiteDocuments[docKey]?.fields.find((field) => field.key === fieldKey)?.label ?? fieldKey
}

function splitLines(value) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
}

function fieldToForm(field, value) {
  if (field.input === 'checkbox') return value === true
  if (field.input === 'lines') return Array.isArray(value) ? value.join('\n') : ''
  if (field.input === 'list') {
    return (Array.isArray(value) ? value : []).map((item) => itemToForm(field, item))
  }
  return typeof value === 'string' ? value : ''
}

// One entry of a list as form values; with no item, an empty entry.
export function itemToForm(field, item) {
  return Object.fromEntries(field.fields.map((sub) => [sub.key, fieldToForm(sub, item?.[sub.key])]))
}

function fieldToContent(field, value) {
  if (field.input === 'checkbox') return value === true
  if (field.input === 'lines') return splitLines(value ?? '')
  if (field.input === 'list') {
    return (value ?? []).map((item) => Object.fromEntries(
      field.fields.map((sub) => [sub.key, fieldToContent(sub, item[sub.key])]),
    ))
  }
  if (field.input === 'multiline') {
    // Line breaks are kept; spaces at the ends of lines and blank lines at
    // the ends of the text are not.
    return (value ?? '').split(/\r?\n/).map((line) => line.trim()).join('\n').replace(/^\n+|\n+$/g, '')
  }
  if (field.input === 'paragraph') {
    // One paragraph: a pasted line break becomes a space.
    return (value ?? '').replace(/\s*\r?\n\s*/g, ' ').trim()
  }
  return (value ?? '').trim()
}

export function contentToForm(docKey, content) {
  return Object.fromEntries(
    websiteDocuments[docKey].fields.map((field) => [field.key, fieldToForm(field, content?.[field.key])]),
  )
}

// Trimmed content in the shape the server expects.
export function formToContent(docKey, form) {
  return Object.fromEntries(
    websiteDocuments[docKey].fields.map((field) => [field.key, fieldToContent(field, form[field.key])]),
  )
}

const forbiddenCharacters = /[\p{Cc}<>]/u

function textError(value, max) {
  if ([...value].length < 1) return 'Required.'
  if ([...value].length > max) return `Use at most ${max} characters.`
  if (forbiddenCharacters.test(value)) return 'Remove line breaks and the characters < and >.'
  return null
}

const problemMessages = {
  required: () => 'Required.',
  short: (rule) => `Use at least ${rule[1]} characters.`,
  long: (rule) => `Use at most ${rule[2]} characters.`,
  characters: (rule) => (rule[0] === 't'
    ? 'Remove the characters < and > and any tabs.'
    : 'Remove line breaks and the characters < and >.'),
  edge: () => 'Remove the spaces at the start or the end.',
  type: () => 'Enter text.',
}

// Errors of one page field, added to `errors` under `path` (list entries
// use "field.index.subfield").
function collectFieldErrors(field, value, path, errors) {
  if (field.input === 'checkbox') return
  if (field.input === 'lines') {
    const [, minItems, maxItems, min, max] = field.rule
    if (value.length < minItems || value.length > maxItems) {
      errors[path] = minItems === maxItems
        ? `Enter exactly ${plural(minItems, 'line')}.`
        : `Enter ${minItems} to ${maxItems} lines, one per line.`
      return
    }
    const bad = value.find((line) => textProblem(line, ['s', min, max]))
    if (bad !== undefined) {
      const problem = textProblem(bad, ['s', min, max])
      errors[path] = `Each line: ${problemMessages[problem](['s', min, max]).toLowerCase()}`
    }
    return
  }
  if (field.input === 'list') {
    if (value.length < field.minItems || value.length > field.maxItems) {
      errors[path] = field.fixed
        ? `This list needs exactly ${field.minItems} entries.`
        : `This list needs ${field.minItems} to ${field.maxItems} entries.`
    }
    value.forEach((item, index) => {
      for (const sub of field.fields) {
        collectFieldErrors(sub, item[sub.key], `${path}.${index}.${sub.key}`, errors)
      }
    })
    return
  }
  const problem = textProblem(value, field.rule)
  if (problem) errors[path] = problemMessages[problem](field.rule)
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
  } else if (docKey === 'footer') {
    errors.company_name = textError(content.company_name, 120)
    const labels = content.service_labels
    if (labels.length < 1 || labels.length > 8) {
      errors.service_labels = 'Enter 1 to 8 services, one per line.'
    } else {
      const bad = labels.find((label) => textError(label, 60))
      errors.service_labels = bad ? `Each service: ${textError(bad, 60).toLowerCase()}` : null
    }
  } else {
    for (const field of websiteDocuments[docKey].fields) {
      collectFieldErrors(field, content[field.key], field.key, errors)
    }
  }
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message))
}

// A short plain summary of one stored value, for the version history.
export function summarizeWebsiteValue(field, value) {
  if (field.input === 'checkbox') return value === true ? 'Yes' : 'No'
  if (field.input === 'list') {
    if (!Array.isArray(value) || value.length === 0) return 'None'
    const first = field.fields.find((sub) => sub.input !== 'checkbox')
    return value.map((item) => {
      const text = String(item?.[first.key] ?? '')
      return item?.hidden === true ? `${text} (hidden)` : text
    }).join(' · ')
  }
  if (Array.isArray(value)) return value.join(' · ')
  return String(value ?? '')
}

// Fields whose value in the form differs from the saved draft.
export function changedWebsiteFields(docKey, form, draftContent) {
  const content = formToContent(docKey, form)
  return websiteDocuments[docKey].fields
    .map((field) => field.key)
    .filter((key) => JSON.stringify(content[key]) !== JSON.stringify(draftContent?.[key]))
}

// The database still keeps a list of values "not yet confirmed by the
// company" (unconfirmed_fields) and accepts confirm_fields from admins. The
// page no longer shows or sets it (owner's decision, 2026-12-12).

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
