import assert from 'node:assert/strict'
import test from 'node:test'
import { validateWebsiteContent } from '../../backend/services/websiteCms.js'
import { validateWebsitePageContent, websitePageKeys } from '../../shared/websiteContentSpec.js'
import { builtInSiteContent, completePageContent } from '../data/siteContent.js'
import {
  changedPhotoSections,
  changedWebsiteFields,
  contentToForm,
  contentToSave,
  describeWebsiteError,
  fieldLabel,
  formToContent,
  isPhotoList,
  isVideoList,
  itemToForm,
  listItemName,
  photosPartLabel,
  shownWebsiteFields,
  summarizeWebsiteValue,
  validateWebsiteForm,
  versionCreatorText,
  versionSourceLabel,
  websiteDocumentKeys,
  websiteDocuments,
  websiteSectionPhotoFields,
  websiteSectionTabs,
  websiteTabOrder,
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

// ---- Page sections (Home, About, Services, Materials, Process, Reviews) ----

test('every section form round-trips the built-in content without errors or changes', () => {
  assert.deepEqual(websiteTabOrder.toSorted(), websiteDocumentKeys.toSorted())
  for (const key of websiteDocumentKeys) {
    const form = contentToForm(key, builtInSiteContent[key])
    assert.deepEqual(formToContent(key, form), builtInSiteContent[key], key)
    assert.deepEqual(validateWebsiteForm(key, form), {}, key)
    assert.deepEqual(changedWebsiteFields(key, form, builtInSiteContent[key]), [], key)
  }
})

// The database (jsonb) returns the keys of every object sorted by length,
// then by text, not in the order they were saved in.
function asStoredByTheDatabase(value) {
  if (Array.isArray(value)) return value.map(asStoredByTheDatabase)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value)
      .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))
      .map((key) => [key, asStoredByTheDatabase(value[key])]))
  }
  return value
}

test('an untouched form has no changes when the database returns the fields in its own order', () => {
  let reordered = 0
  for (const key of websiteDocumentKeys) {
    const stored = asStoredByTheDatabase(builtInSiteContent[key])
    if (JSON.stringify(stored) !== JSON.stringify(builtInSiteContent[key])) reordered += 1
    const form = contentToForm(key, stored)
    assert.deepEqual(changedWebsiteFields(key, form, stored), [], key)
    assert.deepEqual(validateWebsiteForm(key, form), {}, key)
  }
  // The check means something only if the order really differs somewhere.
  assert.ok(reordered >= 3, `${reordered} documents were reordered`)

  // A real edit is still seen, and only in its own field.
  const stored = asStoredByTheDatabase(builtInSiteContent.about)
  const form = contentToForm('about', stored)
  const edited = { ...form, story: form.story.map((entry, index) => (index === 0 ? { ...entry, title: 'Changed title' } : entry)) }
  assert.deepEqual(changedWebsiteFields('about', edited, stored), ['story'])
})

test('page form content is accepted by the shared rules the server uses', () => {
  for (const key of websitePageKeys) {
    const content = formToContent(key, contentToForm(key, builtInSiteContent[key]))
    assert.deepEqual(validateWebsitePageContent(key, content), builtInSiteContent[key], key)
  }
})

test('page form: required, too long and forbidden characters are reported per value', () => {
  const form = contentToForm('home', builtInSiteContent.home)
  form.hero_title = '   '
  form.hero_script = ''
  form.hero_kicker = 'a <b> tag'
  form.cta_primary = 'x'.repeat(41)
  form.cards = form.cards.map((card, index) => (index === 1 ? { ...card, title: '' } : card))
  assert.deepEqual(validateWebsiteForm('home', form), {
    hero_title: 'Required.',
    hero_kicker: 'Remove line breaks and the characters < and >.',
    cta_primary: 'Use at most 40 characters.',
    'cards.1.title': 'Required.',
  })
  assert.deepEqual(changedWebsiteFields('home', form, builtInSiteContent.home).toSorted(),
    ['cards', 'cta_primary', 'hero_kicker', 'hero_script', 'hero_title'])
})

test('page form: list sizes follow the rules', () => {
  const reviews = contentToForm('reviews', builtInSiteContent.reviews)
  const list = websiteDocuments.reviews.fields.find((field) => field.key === 'reviews')
  assert.equal(list.fixed, false)
  assert.deepEqual(itemToForm(list), { author: '', quote: '', hidden: false })
  // No reviews at all is allowed; 31 are not.
  assert.deepEqual(validateWebsiteForm('reviews', { ...reviews, reviews: [], mentions: [] }), {})
  const many = Array.from({ length: 31 }, () => ({ author: 'A', quote: 'Q', hidden: false }))
  assert.deepEqual(validateWebsiteForm('reviews', { ...reviews, reviews: many }),
    { reviews: 'This list needs 0 to 30 entries.' })
  // The six service tiles follow the photos: exactly six.
  const services = contentToForm('services', builtInSiteContent.services)
  assert.equal(websiteDocuments.services.fields.find((field) => field.key === 'products').fixed, true)
  assert.deepEqual(validateWebsiteForm('services', { ...services, products: services.products.slice(0, 5) }),
    { products: 'This list needs exactly 6 entries.' })
  const lines = contentToForm('home', builtInSiteContent.home)
  assert.deepEqual(validateWebsiteForm('home', { ...lines, hero_facts: 'a\nb\nc\nd\ne' }),
    { hero_facts: 'Enter 1 to 4 lines, one per line.' })
})

test('page form: text is tidied the way the server expects', () => {
  const form = contentToForm('reviews', builtInSiteContent.reviews)
  form.intro = '  Two lines\n  pasted.  '
  form.reviews = [{ author: '  Ana  ', quote: '\n First line.  \r\n\r\nSecond line. \n\n', hidden: true }]
  const content = formToContent('reviews', form)
  assert.equal(content.intro, 'Two lines pasted.')
  assert.deepEqual(content.reviews, [{ author: 'Ana', quote: 'First line.\n\nSecond line.', hidden: true }])
  assert.deepEqual(validateWebsiteForm('reviews', form), {})
  assert.notEqual(validateWebsitePageContent('reviews', content), null)
})

test('history summary of list values is short and marks hidden entries', () => {
  const field = (docKey, key) => websiteDocuments[docKey].fields.find((item) => item.key === key)
  assert.equal(summarizeWebsiteValue(field('reviews', 'reviews'), [
    { author: 'Ana', quote: 'Q', hidden: false }, { author: 'Ben', quote: 'Q', hidden: true },
  ]), 'Ana · Ben (hidden)')
  assert.equal(summarizeWebsiteValue(field('reviews', 'reviews'), []), 'None')
  assert.equal(summarizeWebsiteValue(field('footer', 'service_labels'), ['A', 'B']), 'A · B')
  assert.equal(summarizeWebsiteValue(field('home', 'hero_title'), 'Title'), 'Title')
  assert.equal(summarizeWebsiteValue(field('home', 'hero_title'), undefined), '')
})

test('photos form: 26 named spots; an uploaded photo needs a description unless the spot is pure background', () => {
  const photoId = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const definition = websiteDocuments.photos
  assert.equal(websiteTabOrder.at(-1), 'photos')
  assert.equal(definition.fields.every((field) => isPhotoList(field) !== isVideoList(field)), true)
  assert.deepEqual(definition.fields.filter(isVideoList).map((field) => field.key), ['home_video'])
  assert.equal(definition.fields.filter(isPhotoList).reduce((sum, field) => sum + field.names.length, 0), 26)
  const about = definition.fields.find((field) => field.key === 'about')
  assert.equal(listItemName(about, 3), 'Team photo')
  assert.equal(listItemName(websiteDocuments.reviews.fields.find((field) => field.key === 'reviews'), 1), 'Review 2')
  const focus = about.fields.find((sub) => sub.key === 'focus')
  assert.deepEqual(focus.choices.map((choice) => choice.value), ['center', 'top', 'bottom', 'left', 'right'])
  assert.equal(focus.choices[0].label, 'Centre')

  const form = contentToForm('photos', builtInSiteContent.photos)
  assert.deepEqual(form.contact, [{ image: '', alt: '', focus: 'center' }])
  assert.deepEqual(validateWebsiteForm('photos', form), {})
  assert.deepEqual(changedWebsiteFields('photos', form, builtInSiteContent.photos), [])

  // An uploaded photo in an ordinary spot, in the Vision background and in a material square.
  form.home_slides = form.home_slides.map((item, index) => (index === 1 ? { image: photoId, alt: '', focus: 'top' } : item))
  form.about = form.about.map((item, index) => (index === 2 ? { image: photoId, alt: '', focus: 'center' } : item))
  form.materials = form.materials.map((item, index) => (index === 4 ? { image: photoId, alt: '', focus: 'left' } : item))
  assert.deepEqual(validateWebsiteForm('photos', form), { 'home_slides.1.alt': 'Describe the photo in a few words.' })
  form.home_slides[1].alt = '  Walnut kitchen with a stone island  '
  assert.deepEqual(validateWebsiteForm('photos', form), {})
  const content = formToContent('photos', form)
  assert.deepEqual(content.home_slides[1], { image: photoId, alt: 'Walnut kitchen with a stone island', focus: 'top' })
  assert.deepEqual(validateWebsitePageContent('photos', content), content)
  assert.deepEqual(changedWebsiteFields('photos', form, builtInSiteContent.photos).toSorted(), ['about', 'home_slides', 'materials'])

  // Going back to the built-in photo clears the description and the focus with it.
  form.home_slides[1] = { image: '', alt: 'left over', focus: 'bottom' }
  assert.deepEqual(formToContent('photos', form).home_slides[1], { image: '', alt: '', focus: 'center' })
  assert.deepEqual(validateWebsiteForm('photos', form), {})

  // Anything that is not an uploaded photo's ID, an unknown focus, a description that breaks the text rules.
  form.process = [{ image: 'kitchen.jpg', alt: 'a <b>', focus: 'middle' }]
  assert.deepEqual(validateWebsiteForm('photos', form), {
    'process.0.image': 'Upload the photo again.',
    'process.0.alt': 'Remove line breaks and the characters < and >.',
    'process.0.focus': 'Choose one of the options.',
  })
})

test('the tabs: one per section, no Photos tab; each tab shows its own photo spots', () => {
  assert.deepEqual(websiteSectionTabs, ['home', 'about', 'services', 'materials', 'process', 'reviews', 'contact', 'footer'])
  // Every Photos field belongs to exactly one tab.
  const placed = Object.values(websiteSectionPhotoFields).flat()
  assert.deepEqual(placed.toSorted(), websiteDocuments.photos.fields.map((field) => field.key).toSorted())
  assert.equal(websiteSectionPhotoFields.footer, undefined)
  assert.deepEqual(shownWebsiteFields('photos', 'home').map((field) => field.key), ['home_video', 'home_slides', 'home_cards'])
  assert.deepEqual(shownWebsiteFields('photos', 'about').map((field) => field.key), ['about'])
  assert.deepEqual(shownWebsiteFields('photos', 'footer'), [])
  assert.equal(shownWebsiteFields('about', 'about'), websiteDocuments.about.fields)
  assert.equal(photosPartLabel('home'), 'Photos & video')
  assert.equal(photosPartLabel('services'), 'Photos')
})

test('the Home video in the form: needs a description; without a video nothing else is kept', () => {
  const videoId = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const field = websiteDocuments.photos.fields.find((item) => item.key === 'home_video')
  assert.equal(listItemName(field, 0), 'Background video')
  const form = contentToForm('photos', builtInSiteContent.photos)
  assert.deepEqual(form.home_video, [{ video: '', alt: '', caption: '' }])
  form.home_video = [{ video: videoId, alt: '', caption: ' Kickoff day highlights ' }]
  assert.deepEqual(validateWebsiteForm('photos', form), { 'home_video.0.alt': 'Describe the video in a few words.' })
  form.home_video[0].alt = 'The team walks through a unit'
  assert.deepEqual(validateWebsiteForm('photos', form), {})
  const content = formToContent('photos', form)
  assert.deepEqual(content.home_video, [{ video: videoId, alt: 'The team walks through a unit', caption: 'Kickoff day highlights' }])
  assert.deepEqual(validateWebsitePageContent('photos', content), content)
  assert.equal(summarizeWebsiteValue(field, content.home_video), 'Uploaded video (The team walks through a unit)')
  assert.equal(summarizeWebsiteValue(field, builtInSiteContent.photos.home_video), 'No video')
  form.home_video = [{ video: '', alt: 'left over', caption: 'left over' }]
  assert.deepEqual(formToContent('photos', form).home_video, [{ video: '', alt: '', caption: '' }])
  form.home_video = [{ video: 'clip.mp4', alt: 'x', caption: '' }]
  assert.deepEqual(validateWebsiteForm('photos', form), { 'home_video.0.video': 'Upload the video again.' })
})

test('saving: a later field the stored draft lacks is left out while it still has its built-in value', () => {
  // The stored About content is older than the core values with two texts.
  const stored = structuredClone(builtInSiteContent.about)
  for (const key of ['core_values_label', 'core_values_title', 'core_values']) delete stored[key]
  const form = contentToForm('about', completePageContent('about', stored))
  assert.equal(form.core_values.length, 4)
  assert.deepEqual(changedWebsiteFields('about', form, completePageContent('about', stored)), [])
  form.heading = 'A new heading'
  const saved = contentToSave('about', form, stored)
  assert.equal(saved.heading, 'A new heading')
  assert.equal(['core_values_label', 'core_values_title', 'core_values'].some((key) => Object.hasOwn(saved, key)), false)
  assert.deepEqual(validateWebsitePageContent('about', saved), saved)
  // Changed: it is sent (the others still are not).
  form.core_values[0].internal = 'Our own words.'
  const edited = contentToSave('about', form, stored)
  assert.equal(edited.core_values[0].internal, 'Our own words.')
  assert.equal(Object.hasOwn(edited, 'core_values_title'), false)
  // Once the stored draft has a field, it is always sent, changed or not.
  const later = contentToSave('about', contentToForm('about', builtInSiteContent.about), builtInSiteContent.about)
  assert.deepEqual(later, formToContent('about', contentToForm('about', builtInSiteContent.about)))
  // The same for the Home video in the Photos content.
  const photos = structuredClone(builtInSiteContent.photos)
  delete photos.home_video
  const photosForm = contentToForm('photos', completePageContent('photos', photos))
  assert.equal(Object.hasOwn(contentToSave('photos', photosForm, photos), 'home_video'), false)
  // Sections without later fields are sent whole.
  assert.deepEqual(contentToSave('process', contentToForm('process', builtInSiteContent.process), builtInSiteContent.process), builtInSiteContent.process)
})

test('photos: which sections differ between two Photos documents', () => {
  const photoId = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const published = builtInSiteContent.photos
  const draft = structuredClone(published)
  assert.deepEqual(changedPhotoSections(draft, published), [])
  draft.about[0] = { image: photoId, alt: 'Workshop', focus: 'center' }
  draft.home_video[0] = { video: photoId, alt: 'Kickoff day', caption: '' }
  assert.deepEqual(changedPhotoSections(draft, published), ['home', 'about'])
  // The order of the keys inside a spot is never a change.
  const reordered = structuredClone(published)
  reordered.contact[0] = { focus: 'center', alt: '', image: '' }
  assert.deepEqual(changedPhotoSections(reordered, published), [])
})

test('photos history: names the spots that have an uploaded photo', () => {
  const photoId = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const about = websiteDocuments.photos.fields.find((field) => field.key === 'about')
  const value = structuredClone(builtInSiteContent.photos.about)
  assert.equal(summarizeWebsiteValue(about, value), 'No uploaded photo')
  value[0] = { image: photoId, alt: 'Dark facade at dusk', focus: 'center' }
  value[2] = { image: photoId, alt: '', focus: 'center' }
  assert.equal(summarizeWebsiteValue(about, value), 'Uploaded: Main photo (Dark facade at dusk) · Background of the Vision card')
})
