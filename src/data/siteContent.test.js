import assert from 'node:assert/strict'
import test from 'node:test'
import { validateWebsiteContent } from '../../backend/services/websiteCms.js'
import {
  builtInSiteContent,
  emailHref,
  footerLocationLine,
  formatPhone,
  instagramUrl,
  loadSiteContent,
  normalizeSiteContent,
  phoneHref,
  siteContentPath,
} from './siteContent.js'

const published = {
  contact: {
    email: 'hello@example.com',
    phone_e164: '+639171234567',
    instagram_handle: 'example.studio',
    location: 'Makati City, Metro Manila, Philippines',
  },
  footer: {
    company_name: 'Example Company',
    service_labels: ['Kitchens', 'Closets'],
  },
}

function jsonResponse(body, { ok = true } = {}) {
  return { ok, async json() { return body } }
}

test('built-in content equals the values the site shipped with (the W1 seed)', () => {
  assert.deepEqual(builtInSiteContent, {
    contact: {
      email: 'braunwork.hcorp@gmail.com',
      phone_e164: '+639054528100',
      instagram_handle: 'braunwork.h',
      location: 'Dasmariñas City, Cavite, Philippines',
    },
    footer: {
      company_name: 'Braunwork Builders Corporation',
      service_labels: [
        'Modular Kitchen', 'Closet', 'Vanity', 'Entertainment Cabinet',
        'Countertops', 'Official / Store Installations',
      ],
    },
  })
  assert.ok(Object.isFrozen(builtInSiteContent.contact))
  assert.ok(Object.isFrozen(builtInSiteContent.footer.service_labels))
})

test('built-in content passes the backend (database-mirroring) content rules', () => {
  assert.ok(validateWebsiteContent('contact', builtInSiteContent.contact))
  assert.ok(validateWebsiteContent('footer', builtInSiteContent.footer))
})

test('the built-in content renders exactly today\'s footer bottom line', () => {
  assert.equal(
    footerLocationLine(builtInSiteContent.contact.location),
    'Dasmariñas City · Cavite · Philippines',
  )
  assert.equal(footerLocationLine('Makati City,, Metro Manila , Philippines'), 'Makati City · Metro Manila · Philippines')
  assert.equal(footerLocationLine('Cavite'), 'Cavite')
})

test('one shared phone format: +63 905 452 8100', () => {
  assert.equal(formatPhone('+639054528100'), '+63 905 452 8100')
  assert.equal(formatPhone('+639171234567'), '+63 917 123 4567')
  assert.equal(formatPhone('+6328123456'), '+6328123456')
  assert.equal(formatPhone('+14155550100'), '+14155550100')
})

test('links are built from plain values', () => {
  assert.equal(emailHref('braunwork.hcorp@gmail.com'), 'mailto:braunwork.hcorp@gmail.com')
  assert.equal(phoneHref('+639054528100'), 'tel:+639054528100')
  assert.equal(instagramUrl('braunwork.h'), 'https://www.instagram.com/braunwork.h/')
})

test('normalizes valid published content field by field', () => {
  assert.deepEqual(normalizeSiteContent(published), published)
  const copy = normalizeSiteContent(published)
  assert.notEqual(copy.footer.service_labels, published.footer.service_labels)
})

test('rejects published content with the wrong shape', () => {
  const invalid = [
    null,
    [],
    { contact: published.contact },
    { ...published, footer: null },
    { ...published, contact: { ...published.contact, extra: 'x' } },
    { ...published, contact: { ...published.contact, email: 'not-an-email' } },
    { ...published, contact: { ...published.contact, phone_e164: '0917 123 4567' } },
    { ...published, contact: { ...published.contact, instagram_handle: 'javascript:alert(1)' } },
    { ...published, contact: { ...published.contact, location: '' } },
    { ...published, contact: { ...published.contact, location: 'x'.repeat(121) } },
    { ...published, footer: { ...published.footer, company_name: '   ' } },
    { ...published, footer: { ...published.footer, service_labels: [] } },
    { ...published, footer: { ...published.footer, service_labels: Array(9).fill('A') } },
    { ...published, footer: { ...published.footer, service_labels: ['A', 7] } },
  ]
  for (const data of invalid) {
    assert.equal(normalizeSiteContent(data), null, JSON.stringify(data))
  }
})

test('loads published content from the public endpoint', async () => {
  const calls = []
  const content = await loadSiteContent({
    fetchImpl: async (url, options) => {
      calls.push({ url, accept: options.headers.Accept })
      return jsonResponse({ success: true, data: published })
    },
  })
  assert.deepEqual(content, published)
  assert.deepEqual(calls, [{ url: siteContentPath, accept: 'application/json' }])
  assert.equal(siteContentPath, '/api/website/content')
})

test('falls back to the built-in content whenever published content is unavailable', async () => {
  const cases = [
    ['W1 switched off', async () => jsonResponse({ success: true, data: null })],
    ['HTTP 503', async () => jsonResponse({ success: false }, { ok: false })],
    ['HTTP 429', async () => jsonResponse({ success: false }, { ok: false })],
    ['success false', async () => jsonResponse({ success: false, data: published })],
    ['invalid data', async () => jsonResponse({ success: true, data: { contact: {} } })],
    ['bad JSON', async () => ({ ok: true, async json() { throw new SyntaxError('bad') } })],
    ['network error', async () => { throw new TypeError('fetch failed') }],
    ['aborted', async () => { throw new DOMException('aborted', 'AbortError') }],
  ]
  for (const [name, fetchImpl] of cases) {
    assert.equal(await loadSiteContent({ fetchImpl }), builtInSiteContent, name)
  }
})

test('passes the abort signal to fetch', async () => {
  const controller = new AbortController()
  let received
  await loadSiteContent({
    signal: controller.signal,
    fetchImpl: async (url, options) => {
      received = options.signal
      return jsonResponse({ success: true, data: null })
    },
  })
  assert.equal(received, controller.signal)
})
