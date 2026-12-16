// Public website content: Contact and Footer (W1) and the page sections
// Home, About, Services, Materials, Process and Reviews (W2).
//
// The site always starts with the built-in content, which matches the seed
// values (the content the site shipped with). When the backend has
// published content (GET /api/website/content), that replaces it. Any problem
// (CMS switched off, network error, bad response) keeps the built-in
// content; a page section that is missing or not valid keeps its own
// built-in content while the others use what was published.
// Only plain values are stored; links are built here, never taken from data.
import { validateWebsitePageContent, websiteOptionalFields, websitePageKeys } from '../../shared/websiteContentSpec.js'
import { builtInPageContent } from './sitePageContent.js'

export const siteContentPath = '/api/website/content'

export const builtInSiteContent = Object.freeze({
  contact: Object.freeze({
    email: 'braunworkbuilderscorp@gmail.com',
    phone_e164: '+639054528100',
    instagram_handle: 'braunwork.h',
    location: 'Dasmariñas City, Cavite, Philippines',
  }),
  footer: Object.freeze({
    company_name: 'Braunwork Builders Corporation',
    service_labels: Object.freeze([
      'Modular Kitchen',
      'Closet',
      'Vanity',
      'Entertainment Cabinet',
      'Countertops',
      'Official / Store Installations',
    ]),
  }),
  ...builtInPageContent,
})

const contactKeys = ['email', 'instagram_handle', 'location', 'phone_e164']
const footerKeys = ['company_name', 'service_labels']
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/u
const phonePattern = /^\+[1-9][0-9]{7,14}$/
const instagramPattern = /^[A-Za-z0-9._]{1,30}$/

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// Stored content of a page may lack the fields that were added after it was
// written (the `optional` ones of the rules). This gives every such field
// the website's built-in value, so the pages and the admin forms always
// work with complete content. Anything else is returned unchanged.
export function completePageContent(docKey, content) {
  const optional = websiteOptionalFields(docKey)
  if (!isRecord(content) || optional.every((key) => Object.hasOwn(content, key))) {
    return content
  }
  const complete = { ...content }
  for (const key of optional) {
    if (!Object.hasOwn(complete, key)) complete[key] = builtInPageContent[docKey][key]
  }
  return complete
}

function hasExactKeys(record, keys) {
  const actual = Object.keys(record).sort()
  return actual.length === keys.length && actual.every((key, index) => key === keys[index])
}

function isText(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && [...value].length <= maxLength
}

// Returns the content copied field by field, or null if the published Contact
// or Footer doesn't have the expected shape. Page sections fall back one by
// one.
export function normalizeSiteContent(data) {
  if (!isRecord(data) || !isRecord(data.contact) || !isRecord(data.footer)) {
    return null
  }
  const { contact, footer } = data
  if (
    !hasExactKeys(contact, contactKeys) ||
    !hasExactKeys(footer, footerKeys) ||
    !isText(contact.email, 254) ||
    !emailPattern.test(contact.email) ||
    typeof contact.phone_e164 !== 'string' ||
    !phonePattern.test(contact.phone_e164) ||
    typeof contact.instagram_handle !== 'string' ||
    !instagramPattern.test(contact.instagram_handle) ||
    !isText(contact.location, 120) ||
    !isText(footer.company_name, 120) ||
    !Array.isArray(footer.service_labels) ||
    footer.service_labels.length < 1 ||
    footer.service_labels.length > 8 ||
    !footer.service_labels.every((label) => isText(label, 60))
  ) {
    return null
  }
  return {
    contact: {
      email: contact.email,
      phone_e164: contact.phone_e164,
      instagram_handle: contact.instagram_handle,
      location: contact.location,
    },
    footer: {
      company_name: footer.company_name,
      service_labels: [...footer.service_labels],
    },
    ...Object.fromEntries(websitePageKeys.map((key) => [
      key,
      completePageContent(key, validateWebsitePageContent(key, data[key])) ?? builtInPageContent[key],
    ])),
  }
}

// Never throws. Resolves to the published content, or the built-in content.
export async function loadSiteContent({ fetchImpl = globalThis.fetch, signal } = {}) {
  try {
    const response = await fetchImpl(siteContentPath, {
      headers: { Accept: 'application/json' },
      signal,
    })
    if (!response.ok) {
      return builtInSiteContent
    }
    const body = await response.json()
    if (body?.success !== true) {
      return builtInSiteContent
    }
    return normalizeSiteContent(body.data) ?? builtInSiteContent
  } catch {
    return builtInSiteContent
  }
}

// One shared phone format for the whole site (accepted W1 decision):
// Philippine numbers as "+63 905 452 8100"; any other valid number as stored.
export function formatPhone(phoneE164) {
  const match = /^\+63(\d{3})(\d{3})(\d{4})$/.exec(phoneE164)
  return match ? `+63 ${match[1]} ${match[2]} ${match[3]}` : phoneE164
}

export function phoneHref(phoneE164) {
  return `tel:${phoneE164}`
}

export function emailHref(email) {
  return `mailto:${email}`
}

export function instagramUrl(handle) {
  return `https://www.instagram.com/${encodeURIComponent(handle)}/`
}

// Footer bottom line: the Contact location with " · " between its parts,
// e.g. "Dasmariñas City, Cavite, Philippines" -> "Dasmariñas City · Cavite · Philippines".
export function footerLocationLine(location) {
  return location
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' · ')
}
