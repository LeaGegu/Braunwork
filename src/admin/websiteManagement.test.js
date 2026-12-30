import assert from 'node:assert/strict'
import test from 'node:test'
import { validateWebsiteContent } from '../../backend/services/websiteCms.js'
import { validateWebsitePageContent, websitePageKeys, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { builtInSiteContent, completePageContent } from '../data/siteContent.js'
import {
  changedPhotoSections,
  changedWebsiteFields,
  contentSizeProblem,
  contentToForm,
  contentToSave,
  laterFieldsRefusal,
  describeWebsiteError,
  fieldLabel,
  followerMap,
  formToContent,
  isClipList,
  isYearList,
  isDecorativeSpot,
  isPhotoList,
  isVideoList,
  itemToForm,
  listItemName,
  morePhotosFieldOf,
  photosPartLabel,
  placeField,
  shownWebsiteFields,
  summarizeWebsiteValue,
  validateWebsiteForm,
  versionCreatorText,
  versionSourceLabel,
  websiteDocumentKeys,
  websiteDocuments,
  websiteRetiredPhotoFields,
  websiteSectionPhotoFields,
  websiteSectionTabs,
  websiteTabOrder,
  withFormValue,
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

test('photos form: 26 named spots and 8 for the further services; an uploaded photo needs a description unless the spot is pure background', () => {
  const photoId = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const definition = websiteDocuments.photos
  assert.equal(websiteTabOrder.at(-1), 'photos')
  // Every list is exactly one of: photo spots, a video spot, the video reviews, the years in review.
  assert.equal(definition.fields.every((field) => [isPhotoList(field), isVideoList(field), isClipList(field), isYearList(field)].filter(Boolean).length === 1), true)
  assert.deepEqual(definition.fields.filter(isYearList).map((field) => field.key), ['year_recaps'])
  assert.deepEqual(definition.fields.filter(isClipList).map((field) => field.key), ['reviews_videos'])
  assert.deepEqual(definition.fields.filter(isVideoList).map((field) => field.key), ['home_video', 'process_video'])
  const named = definition.fields.filter((field) => isPhotoList(field) && !field.more)
  assert.equal(named.filter((field) => field.key !== 'services_other').reduce((sum, field) => sum + field.names.length, 0), 26)
  assert.equal(definition.fields.find((field) => field.key === 'services_other').names.length, 8)
  // The lists of further pictures have no fixed spots.
  const more = definition.fields.filter((field) => field.more)
  // 6 + 6 for the tiles, the team (W5), 6 groups and 8 further services (W6), the team event (W8).
  assert.equal(more.length, 13 + 6 + 8 + 1)
  assert.equal(morePhotosFieldOf('about', 3), 'about_team_more')
  assert.equal(morePhotosFieldOf('about', 2), null)
  assert.equal(more.every((field) => isPhotoList(field) && field.names === undefined && field.item === 'Picture'), true)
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
  // Every Photos field belongs to exactly one tab, except the retired photos of the Home cards.
  assert.deepEqual(websiteRetiredPhotoFields, ['home_cards'])
  const placed = Object.values(websiteSectionPhotoFields).flat()
  assert.deepEqual(
    placed.toSorted(),
    websiteDocuments.photos.fields.map((field) => field.key).filter((key) => !websiteRetiredPhotoFields.includes(key)).toSorted(),
  )
  assert.equal(websiteSectionPhotoFields.footer, undefined)
  assert.deepEqual(shownWebsiteFields('photos', 'home').map((field) => field.key), ['home_video', 'home_slides'])
  assert.deepEqual(shownWebsiteFields('photos', 'about').map((field) => field.key), ['about', 'about_team_more', 'about_team_event', 'year_recaps'])
  assert.deepEqual(shownWebsiteFields('photos', 'process').map((field) => field.key), ['process_video', 'process'])
  assert.equal(photosPartLabel('process'), 'Photos & video')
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

test('further pictures: where they belong, how they are named, what is stored', () => {
  const photoId = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const field = (key) => websiteDocuments.photos.fields.find((item) => item.key === key)
  // The list of further pictures of a tile; no other spot has one.
  assert.equal(morePhotosFieldOf('services', 0), 'services_more_1')
  assert.equal(morePhotosFieldOf('materials', 5), 'materials_more_6')
  // A further service's photo spot has its own further pictures (W6).
  assert.equal(morePhotosFieldOf('services_other', 0), 'services_other_more_1')
  assert.equal(morePhotosFieldOf('services_other', 7), 'services_other_more_8')
  for (const [key, index] of [['services', 6], ['services', -1], ['about', 0], ['services_other', 8], ['services_other', -1], ['home_video', 0], ['__proto__', 0]]) {
    assert.equal(morePhotosFieldOf(key, index), null, `${key} ${index}`)
  }
  // They are edited on their own section's tab, with the tile they belong to.
  assert.deepEqual(websiteSectionPhotoFields.services, [
    'services', 'services_more_1', 'services_more_2', 'services_more_3', 'services_more_4', 'services_more_5', 'services_more_6', 'services_other',
    'services_other_more_1', 'services_other_more_2', 'services_other_more_3', 'services_other_more_4',
    'services_other_more_5', 'services_other_more_6', 'services_other_more_7', 'services_other_more_8',
  ])
  assert.deepEqual(websiteSectionPhotoFields.materials, [
    'materials', 'materials_more_1', 'materials_more_2', 'materials_more_3', 'materials_more_4', 'materials_more_5', 'materials_more_6',
    'materials_group_1', 'materials_group_2', 'materials_group_3', 'materials_group_4', 'materials_group_5', 'materials_group_6',
  ])
  assert.deepEqual(shownWebsiteFields('photos', 'materials').map((item) => item.key), websiteSectionPhotoFields.materials)
  assert.equal(fieldLabel('photos', 'services_more_2'), 'Tile 2: more pictures')
  assert.equal(fieldLabel('photos', 'materials_more_4'), 'Sample 4: more pictures')
  // The tile's own picture is the first, so the further ones count from 2.
  assert.equal(listItemName(field('services_more_2'), 0), 'Picture 2')
  assert.equal(listItemName(field('services_other'), 2), 'Other service 3')
  // Which spots may go without a description: pure background and the material close-ups.
  assert.equal(isDecorativeSpot(field('about'), 2), true)
  assert.equal(isDecorativeSpot(field('about'), 0), false)
  assert.equal(isDecorativeSpot(field('materials'), 5), true)
  assert.equal(isDecorativeSpot(field('materials_more_1'), 2), true)
  assert.equal(isDecorativeSpot(field('services_more_1'), 0), false)
  assert.equal(isDecorativeSpot(field('services_other'), 0), false)

  const form = contentToForm('photos', builtInSiteContent.photos)
  assert.deepEqual(form.services_more_1, [])
  assert.equal(form.services_other.length, 8)
  // A further picture of a service needs a description; a further close-up of a material does not.
  form.services_more_1 = [{ image: photoId, alt: '', focus: 'center' }, { image: photoId, alt: '  Pull-out pantry  ', focus: 'top' }]
  form.materials_more_3 = [{ image: photoId, alt: '', focus: 'center' }]
  form.services_other[1] = { image: photoId, alt: '', focus: 'center' }
  assert.deepEqual(validateWebsiteForm('photos', form), {
    'services_more_1.0.alt': 'Describe the photo in a few words.',
    'services_other.1.alt': 'Describe the photo in a few words.',
  })
  form.services_more_1[0].alt = 'Corner drawers'
  form.services_other[1].alt = 'A fitted office'
  assert.deepEqual(validateWebsiteForm('photos', form), {})
  // An entry whose picture was never uploaded (or failed) is not stored.
  form.services_more_1.push({ image: '', alt: 'left over', focus: 'bottom' })
  const content = formToContent('photos', form)
  assert.deepEqual(content.services_more_1, [
    { image: photoId, alt: 'Corner drawers', focus: 'center' },
    { image: photoId, alt: 'Pull-out pantry', focus: 'top' },
  ])
  assert.deepEqual(content.materials_more_3, [{ image: photoId, alt: '', focus: 'center' }])
  assert.deepEqual(content.services_other[1], { image: photoId, alt: 'A fitted office', focus: 'center' })
  assert.deepEqual(content.services_other[0], { image: '', alt: '', focus: 'center' })
  assert.deepEqual(validateWebsitePageContent('photos', content), content)
  assert.deepEqual(changedWebsiteFields('photos', form, builtInSiteContent.photos).toSorted(), ['materials_more_3', 'services_more_1', 'services_other'])
  assert.deepEqual(changedPhotoSections(content, builtInSiteContent.photos), ['services', 'materials'])
  // Too many for one tile.
  form.materials_more_3 = Array.from({ length: 4 }, () => ({ image: photoId, alt: '', focus: 'center' }))
  assert.equal(validateWebsiteForm('photos', form).materials_more_3, 'At most 3 more pictures fit here. Remove one.')
  assert.equal(field('materials_more_3').help.endsWith('Up to 3 more.'), true)
  assert.equal(field('services_more_1').help.endsWith('Up to 15 more.'), true)
  // In the history: counted from the second picture.
  assert.equal(summarizeWebsiteValue(field('services_more_1'), content.services_more_1), 'Uploaded: Picture 2 (Corner drawers) · Picture 3 (Pull-out pantry)')
  assert.equal(summarizeWebsiteValue(field('services_more_1'), []), 'None')
})

test('saving: the lists added on 2026-12-24 are left out while the stored draft lacks them and nothing was added', () => {
  const photoId = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  // The stored Photos content is older than the further pictures.
  const stored = structuredClone(builtInSiteContent.photos)
  const later = Object.keys(stored).filter((key) => /^(services|materials)_more_\d$/.test(key) || key === 'services_other')
  assert.equal(later.length, 13)
  for (const key of later) delete stored[key]
  const form = contentToForm('photos', completePageContent('photos', stored))
  assert.deepEqual(changedWebsiteFields('photos', form, completePageContent('photos', stored)), [])
  // An ordinary photo change: none of the later lists is sent, so a database without them accepts the save.
  form.about[0] = { image: photoId, alt: 'Workshop', focus: 'center' }
  const saved = contentToSave('photos', form, stored)
  assert.equal(later.some((key) => Object.hasOwn(saved, key)), false)
  assert.deepEqual(validateWebsitePageContent('photos', saved), saved)
  // A further picture: only its own list is sent.
  form.services_more_4 = [{ image: photoId, alt: 'Walk-in closet', focus: 'center' }]
  const withMore = contentToSave('photos', form, stored)
  assert.deepEqual(later.filter((key) => Object.hasOwn(withMore, key)), ['services_more_4'])
  assert.deepEqual(validateWebsitePageContent('photos', withMore), withMore)
  // Once stored, a list is always sent, also when it is empty again.
  const kept = contentToSave('photos', contentToForm('photos', completePageContent('photos', stored)), { ...stored, services_more_4: [] })
  assert.deepEqual(kept.services_more_4, [])
})

test('a content that is too large altogether gets a plain message before anything is sent', () => {
  const photoId = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const fill = (alt) => {
    const photos = structuredClone(builtInSiteContent.photos)
    for (const [key, value] of Object.entries(photos)) {
      if (key === 'home_video' || key === 'process_video') continue
      if (key === 'reviews_videos') {
        // Six video reviews with every text at its full length.
        photos[key] = Array.from({ length: 6 }, () => ({ video: photoId, name: alt.slice(0, 80), detail: alt.slice(0, 80), quote: alt + alt.slice(0, 80) }))
        continue
      }
      if (key === 'year_recaps') {
        // Twelve years, each with a message at its full length.
        photos[key] = Array.from({ length: 12 }, (_, index) => ({ video: photoId, year: String(2014 + index), text: alt.repeat(4).slice(0, 600) }))
        continue
      }
      const rule = websitePageSpecs.photos.fields[key]
      const count = rule[1] === rule[2] ? value.length : rule[2]
      photos[key] = Array.from({ length: count }, () => ({ image: photoId, alt, focus: 'center' }))
    }
    return photos
  }
  // Every spot and list full, every description at its full length in plain letters: fits.
  const plain = fill('x'.repeat(160))
  assert.notEqual(validateWebsitePageContent('photos', plain), null)
  assert.equal(contentSizeProblem('photos', plain), null)
  // The same in accented letters: every value passes its own rule, the whole is too large.
  const accented = fill('é'.repeat(160))
  assert.deepEqual(validateWebsiteForm('photos', contentToForm('photos', accented)), {})
  assert.equal(validateWebsitePageContent('photos', accented), null)
  assert.equal(contentSizeProblem('photos', accented), 'The descriptions of the photos are too long altogether. Shorten a few of them and save again.')
  // Other documents: their own wording; Contact and Footer have no such limit here.
  assert.equal(contentSizeProblem('process', builtInSiteContent.process), null)
  assert.equal(contentSizeProblem('contact', builtInSiteContent.contact), null)
  assert.equal(contentSizeProblem('__proto__', {}), null)
})

test('saving: a refused save names only the later fields it changes', () => {
  const home = structuredClone(builtInSiteContent.home)
  delete home.highlights
  const picked = { ...home, highlights: [{ kind: 'service', ref: '2' }] }
  assert.equal(laterFieldsRefusal('home', picked, home), 'Not saved. You changed the highlights of the first screen: the database may not have that update yet. Everything else can be saved; the change stays in the form.')
  // Nothing later changed: no such message (the ordinary one is shown).
  assert.equal(laterFieldsRefusal('home', home, home), null)
  assert.equal(laterFieldsRefusal('home', picked, picked), null)
  // Photos: only what differs from the stored draft, each named once.
  const photos = structuredClone(builtInSiteContent.photos)
  photos.services_more_1 = [{ image: '', alt: '', focus: 'center' }]
  const changed = { ...photos, process_video: [{ video: '11111111-1111-4111-8111-111111111111', alt: 'On site', caption: '' }], about_team_more: [{ image: '', alt: 'The team', focus: 'center' }] }
  assert.equal(laterFieldsRefusal('photos', changed, photos), 'Not saved. You changed the Process background video or the further team pictures: the database may not have that update yet. Everything else can be saved; the change stays in the form.')
  const more = { ...photos, services_more_2: [{ image: '', alt: 'Shelves', focus: 'center' }], materials_more_1: [{ image: '', alt: '', focus: 'center' }] }
  assert.match(laterFieldsRefusal('photos', more, photos), /^Not saved\. You changed the further pictures of a service or material: /)
  const values = { ...builtInSiteContent.about, core_values_title: 'Ours' }
  assert.match(laterFieldsRefusal('about', values, builtInSiteContent.about), /You changed the core values:/)
})

test('W6: a further service\'s description and further pictures, a material group\'s pictures', () => {
  const photoId = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const field = (doc, key) => websiteDocuments[doc].fields.find((item) => item.key === key)
  // The descriptions: one place per further service, edited beside its photo.
  const places = field('services', 'other_descriptions')
  assert.equal(places.input, 'places')
  assert.equal(places.count, 8)
  assert.deepEqual(placeField(places), { key: 'other_descriptions', label: 'Description', input: 'paragraph', rule: ['s', 0, 300], optional: true, help: places.help })
  const services = contentToForm('services', builtInSiteContent.services)
  assert.deepEqual(services.other_descriptions, Array.from({ length: 8 }, () => ''))
  assert.deepEqual(validateWebsiteForm('services', services), {})
  services.other_descriptions[1] = '  Layouts and 3D views\nbefore anything is built.  '
  services.other_descriptions[2] = 'x'.repeat(301)
  services.other_descriptions[3] = 'a <b>'
  assert.deepEqual(validateWebsiteForm('services', services), {
    'other_descriptions.2': 'Use at most 300 characters.',
    'other_descriptions.3': 'Remove line breaks and the characters < and >.',
  })
  services.other_descriptions[2] = ''
  services.other_descriptions[3] = ''
  // A pasted line break becomes a space; the edges are trimmed.
  assert.equal(formToContent('services', services).other_descriptions[1], 'Layouts and 3D views before anything is built.')
  assert.deepEqual(validateWebsitePageContent('services', formToContent('services', services)), formToContent('services', services))
  assert.equal(summarizeWebsiteValue(places, formToContent('services', services).other_descriptions), '2: Layouts and 3D views before anything is built.')
  assert.equal(summarizeWebsiteValue(places, Array.from({ length: 8 }, () => '')), 'None')
  // Left out of a save while the stored draft lacks them and they are empty.
  const storedServices = structuredClone(builtInSiteContent.services)
  delete storedServices.other_descriptions
  assert.equal(Object.hasOwn(contentToSave('services', contentToForm('services', completePageContent('services', storedServices)), storedServices), 'other_descriptions'), false)
  assert.deepEqual(contentToSave('services', services, storedServices).other_descriptions[1], 'Layouts and 3D views before anything is built.')

  // The pictures of a material group count from 1; a further service's from 2.
  assert.equal(listItemName(field('photos', 'materials_group_2'), 0), 'Picture 1')
  assert.equal(listItemName(field('photos', 'services_other_more_2'), 0), 'Picture 2')
  assert.equal(fieldLabel('photos', 'materials_group_2'), 'Group 2: pictures')
  assert.equal(fieldLabel('photos', 'services_other_more_3'), 'Other service 3: more pictures')
  assert.equal(field('photos', 'materials_group_1').help.endsWith('Up to 6.'), true)
  assert.equal(field('photos', 'services_other_more_1').help.endsWith('Up to 5 more.'), true)
  // Both need a description: it is the caption on the page.
  const photos = contentToForm('photos', builtInSiteContent.photos)
  photos.materials_group_1 = [{ image: photoId, alt: '', focus: 'center' }]
  photos.services_other_more_4 = [{ image: photoId, alt: '', focus: 'center' }]
  assert.deepEqual(validateWebsiteForm('photos', photos), {
    'materials_group_1.0.alt': 'Describe the photo in a few words.',
    'services_other_more_4.0.alt': 'Describe the photo in a few words.',
  })
  photos.materials_group_1[0].alt = 'Soft-close hinges'
  photos.services_other_more_4[0].alt = 'A fitted office'
  assert.deepEqual(validateWebsiteForm('photos', photos), {})
  photos.materials_group_1 = Array.from({ length: 7 }, () => ({ image: photoId, alt: 'Hinge', focus: 'center' }))
  assert.equal(validateWebsiteForm('photos', photos).materials_group_1, 'At most 6 pictures fit here. Remove one.')
  // Their sections.
  photos.materials_group_1 = [{ image: photoId, alt: 'Soft-close hinges', focus: 'center' }]
  assert.deepEqual(changedPhotoSections(formToContent('photos', photos), builtInSiteContent.photos), ['services', 'materials'])
  assert.deepEqual(shownWebsiteFields('photos', 'materials').map((item) => item.key).slice(-6), [
    'materials_group_1', 'materials_group_2', 'materials_group_3', 'materials_group_4', 'materials_group_5', 'materials_group_6',
  ])
})

test('W6: a refused save names the new fields, and an eighth further picture of a service', () => {
  const photos = structuredClone(builtInSiteContent.photos)
  for (const key of Object.keys(photos)) if (/_group_|^services_other_more_/.test(key)) delete photos[key]
  const picture = { image: '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b', alt: 'Drawer', focus: 'center' }
  const eight = { ...photos, services_more_1: Array.from({ length: 8 }, () => ({ ...picture })) }
  assert.match(laterFieldsRefusal('photos', eight, photos), /^Not saved\. You changed more than 8 pictures of a service: /)
  const seven = { ...photos, services_more_1: Array.from({ length: 7 }, () => ({ ...picture })) }
  assert.match(laterFieldsRefusal('photos', seven, photos), /You changed the further pictures of a service or material:/)
  const group = { ...photos, materials_group_2: [{ ...picture }], services_other_more_1: [{ ...picture }] }
  assert.match(laterFieldsRefusal('photos', group, photos), /You changed the pictures of a material group or the further pictures of a further service:/)
  const services = structuredClone(builtInSiteContent.services)
  delete services.other_descriptions
  const described = { ...services, other_descriptions: ['Design', '', '', '', '', '', '', ''] }
  assert.match(laterFieldsRefusal('services', described, services), /You changed the descriptions of the further services:/)
})

test('W6: what belongs to a further service or a material group moves with it', () => {
  const same = (a, b) => a === b
  // Moved, removed, inserted, swapped, renamed.
  assert.deepEqual(followerMap(['A', 'B', 'C', 'D'], ['A', 'C', 'D'], 8, same), [0, 2, 3, null, 4, 5, 6, 7])
  assert.deepEqual(followerMap(['A', 'B'], ['B', 'A'], 8, same), [1, 0, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(followerMap(['A', 'B'], ['A', 'X', 'B'], 8, same), [0, null, 1, 3, 4, 5, 6, 7])
  assert.deepEqual(followerMap(['A', 'B'], ['A', 'Bee'], 8, same), [0, 1, 2, 3, 4, 5, 6, 7])
  // Two of the same name: each keeps its own.
  assert.deepEqual(followerMap(['A', 'A', 'B'], ['B', 'A', 'A'], 3, same), [2, 0, 1])

  const id = (n) => `${n}b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b`
  const spot = (n) => ({ image: id(n), alt: `Photo ${n}`, focus: 'center' })
  const forms = {
    services: { ...contentToForm('services', builtInSiteContent.services), other_services: 'Design\nRenovation\nFit-out' },
    photos: contentToForm('photos', builtInSiteContent.photos),
  }
  forms.services.other_descriptions = ['About design', 'About renovation', 'About fit-out', '', '', '', '', '']
  forms.photos.services_other = forms.photos.services_other.map((item, index) => (index < 3 ? spot(index + 1) : item))
  forms.photos.services_other_more_1 = [spot(4)]
  forms.photos.services_other_more_3 = [spot(5), spot(6)]
  // Typing in a name keeps everything where it is (the same object comes back for the photos).
  const typed = withFormValue(forms, 'services', 'other_services', 'Design\nRenovatio\nFit-out')
  assert.equal(typed.photos, forms.photos)
  assert.equal(typed.services.other_descriptions, forms.services.other_descriptions)
  // Removing Renovation: Fit-out's photo, pictures and description move up with it.
  const removed = withFormValue(forms, 'services', 'other_services', 'Design\nFit-out')
  assert.deepEqual(removed.photos.services_other.slice(0, 3), [spot(1), spot(3), { image: '', alt: '', focus: 'center' }])
  assert.deepEqual(removed.photos.services_other_more_1, [spot(4)])
  assert.deepEqual(removed.photos.services_other_more_2, [spot(5), spot(6)])
  assert.deepEqual(removed.photos.services_other_more_3, [])
  assert.deepEqual(removed.services.other_descriptions.slice(0, 3), ['About design', 'About fit-out', ''])
  assert.equal(removed.services.other_services, 'Design\nFit-out')
  // The forms before the change are left as they were.
  assert.deepEqual(forms.photos.services_other_more_3, [spot(5), spot(6)])
  // Moving Fit-out first.
  const moved = withFormValue(forms, 'services', 'other_services', 'Fit-out\nDesign\nRenovation')
  assert.deepEqual(moved.photos.services_other.slice(0, 3), [spot(3), spot(1), spot(2)])
  assert.deepEqual(moved.photos.services_other_more_1, [spot(5), spot(6)])
  assert.deepEqual(moved.photos.services_other_more_2, [spot(4)])
  assert.deepEqual(moved.services.other_descriptions.slice(0, 3), ['About fit-out', 'About design', 'About renovation'])

  // A material group's pictures follow the group when it moves or one before it goes.
  const materials = contentToForm('materials', builtInSiteContent.materials)
  const groups = { materials, photos: { ...forms.photos, materials_group_1: [spot(7)], materials_group_2: [spot(8)] } }
  const [first, second, ...rest] = materials.categories
  const swapped = withFormValue(groups, 'materials', 'categories', [second, first, ...rest])
  assert.deepEqual(swapped.photos.materials_group_1, [spot(8)])
  assert.deepEqual(swapped.photos.materials_group_2, [spot(7)])
  const dropped = withFormValue(groups, 'materials', 'categories', [second, ...rest])
  assert.deepEqual(dropped.photos.materials_group_1, [spot(8)])
  assert.deepEqual(dropped.photos.materials_group_2, [])
  // Editing a group's title keeps its pictures.
  const edited = withFormValue(groups, 'materials', 'categories', [{ ...first, title: 'Other title' }, second, ...rest])
  assert.equal(edited.photos, groups.photos)
  // Other fields change only themselves.
  assert.equal(withFormValue(groups, 'materials', 'heading', 'X').photos, groups.photos)
})

test('W7: the video reviews in the Reviews tab: uploaded videos only, a name each, at most six, saved only once one exists', () => {
  const idA = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const idB = '5e0f3c1a-7b2d-4e6f-8a9b-0c1d2e3f4a5b'
  const field = websiteDocuments.photos.fields.find((entry) => entry.key === 'reviews_videos')
  assert.equal(isClipList(field) && !isVideoList(field) && !isPhotoList(field), true)
  assert.deepEqual([field.minItems, field.maxItems, field.fixed], [0, 6, false])
  assert.deepEqual(field.fields.map((sub) => [sub.key, sub.input, Boolean(sub.optional)]), [['video', 'video', false], ['name', 'text', false], ['detail', 'text', true], ['quote', 'paragraph', true]])
  assert.match(field.help, /Up to 6\.$/)
  assert.deepEqual(websiteSectionPhotoFields.reviews, ['reviews', 'reviews_videos'])
  assert.deepEqual(shownWebsiteFields('photos', 'reviews').map((entry) => entry.key), ['reviews', 'reviews_videos'])
  // Still "Photos" (no background video in this section).
  assert.equal(photosPartLabel('reviews'), 'Photos')
  assert.deepEqual(itemToForm(field), { video: '', name: '', detail: '', quote: '' })

  // Content stored before the field existed.
  const stored = structuredClone(builtInSiteContent.photos)
  delete stored.reviews_videos
  const form = contentToForm('photos', stored)
  assert.deepEqual(form.reviews_videos, [])
  assert.deepEqual(validateWebsiteForm('photos', form), {})
  assert.deepEqual(changedWebsiteFields('photos', form, completePageContent('photos', stored)), [])
  // Nothing added: the field is not sent, so a database without the update still saves.
  assert.equal(Object.hasOwn(contentToSave('photos', form, stored), 'reviews_videos'), false)

  // One added, with its words trimmed; a pasted line break in the quote becomes a space.
  form.reviews_videos = [{ video: idA, name: '  Sample Client ', detail: '', quote: 'It came out\nperfect. ' }]
  assert.deepEqual(validateWebsiteForm('photos', form), {})
  const saved = contentToSave('photos', form, stored)
  assert.deepEqual(saved.reviews_videos, [{ video: idA, name: 'Sample Client', detail: '', quote: 'It came out perfect.' }])
  assert.notEqual(validateWebsitePageContent('photos', saved), null)
  assert.deepEqual(changedWebsiteFields('photos', form, completePageContent('photos', stored)), ['reviews_videos'])
  assert.deepEqual(changedPhotoSections(saved, completePageContent('photos', stored)), ['reviews'])
  assert.equal(laterFieldsRefusal('photos', saved, stored), 'Not saved. You changed the video reviews: the database may not have that update yet. Everything else can be saved; the change stays in the form.')
  // Once stored, an emptied list is sent as an empty list.
  assert.deepEqual(contentToSave('photos', { ...form, reviews_videos: [] }, saved).reviews_videos, [])

  // An entry without a video is not stored; a video needs a name.
  form.reviews_videos = [{ video: '', name: 'Nobody', detail: '', quote: '' }, { video: idB, name: '', detail: 'x'.repeat(81), quote: '' }]
  assert.deepEqual(formToContent('photos', form).reviews_videos, [{ video: idB, name: '', detail: 'x'.repeat(81), quote: '' }])
  assert.deepEqual(validateWebsiteForm('photos', form), { 'reviews_videos.0.name': 'Required.', 'reviews_videos.0.detail': 'Use at most 80 characters.' })
  form.reviews_videos = [{ video: 'clip.mp4', name: 'Sample Client', detail: '', quote: '' }]
  assert.deepEqual(validateWebsiteForm('photos', form), { 'reviews_videos.0.video': 'Upload the video again.' })
  form.reviews_videos = Array.from({ length: 7 }, () => ({ video: idA, name: 'Sample Client', detail: '', quote: '' }))
  assert.deepEqual(validateWebsiteForm('photos', form), { reviews_videos: 'At most 6 video reviews fit here. Remove one.' })

  // The history names who speaks.
  assert.equal(summarizeWebsiteValue(field, []), 'None')
  assert.equal(summarizeWebsiteValue(field, [{ video: idA, name: 'Sample Client', detail: '', quote: '' }, { video: idB, name: 'Second Client', detail: '', quote: '' }]), 'Sample Client · Second Client')
  assert.equal(listItemName(field, 1), 'Video review 2')
})

test('W8: the team event and the Year in review in the form', () => {
  const idA = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const about = websiteDocuments.about
  assert.deepEqual(about.fields.slice(-2).map((field) => [field.key, field.input, field.optional]), [['team_event_title', 'text', true], ['team_event_text', 'multiline', true]])
  const event = websiteDocuments.photos.fields.find((entry) => entry.key === 'about_team_event')
  assert.deepEqual([event.more, event.startAt, event.maxItems, isPhotoList(event)], [true, 1, 100, true])
  assert.equal(listItemName(event, 0), 'Picture 1')
  const years = websiteDocuments.photos.fields.find((entry) => entry.key === 'year_recaps')
  assert.deepEqual([isYearList(years), isClipList(years), isVideoList(years), isPhotoList(years), years.maxItems], [true, false, false, false, 12])
  assert.deepEqual(years.fields.map((sub) => [sub.key, sub.input]), [['video', 'video'], ['year', 'text'], ['text', 'multiline']])
  assert.match(years.help, /Up to 12 years\.$/)

  // Stored content from before W8: the form fills the new fields, and a save leaves them out untouched.
  const storedAbout = structuredClone(builtInSiteContent.about)
  delete storedAbout.team_event_title
  delete storedAbout.team_event_text
  const aboutForm = contentToForm('about', completePageContent('about', storedAbout))
  assert.deepEqual([aboutForm.team_event_title, aboutForm.team_event_text], ['', ''])
  assert.deepEqual(validateWebsiteForm('about', aboutForm), {})
  const savedAbout = contentToSave('about', aboutForm, storedAbout)
  assert.equal(Object.hasOwn(savedAbout, 'team_event_title'), false)
  assert.equal(Object.hasOwn(savedAbout, 'team_event_text'), false)
  aboutForm.team_event_title = '  Team Building 2026 '
  aboutForm.team_event_text = 'A day together. \n\nThank you.\n'
  const changedAbout = contentToSave('about', aboutForm, storedAbout)
  assert.equal(changedAbout.team_event_title, 'Team Building 2026')
  assert.equal(changedAbout.team_event_text, 'A day together.\n\nThank you.')
  assert.deepEqual(validateWebsitePageContent('about', changedAbout), changedAbout)
  assert.equal(laterFieldsRefusal('about', changedAbout, storedAbout), 'Not saved. You changed the team event: the database may not have that update yet. Everything else can be saved; the change stays in the form.')

  const stored = structuredClone(builtInSiteContent.photos)
  delete stored.about_team_event
  delete stored.year_recaps
  const form = contentToForm('photos', completePageContent('photos', stored))
  assert.deepEqual([form.about_team_event, form.year_recaps], [[], []])
  const untouched = contentToSave('photos', form, stored)
  assert.equal(Object.hasOwn(untouched, 'about_team_event'), false)
  assert.equal(Object.hasOwn(untouched, 'year_recaps'), false)

  // The team event's pictures: uploaded pictures only, each with a description.
  form.about_team_event = [{ image: idA, alt: '', focus: 'center' }, { image: '', alt: 'left over', focus: 'top' }]
  assert.deepEqual(formToContent('photos', form).about_team_event, [{ image: idA, alt: '', focus: 'center' }])
  assert.deepEqual(validateWebsiteForm('photos', form), { 'about_team_event.0.alt': 'Describe the photo in a few words.' })
  form.about_team_event = Array.from({ length: 101 }, () => ({ image: idA, alt: 'The team at a table', focus: 'center' }))
  assert.deepEqual(validateWebsiteForm('photos', form), { about_team_event: 'At most 100 pictures fit here. Remove one.' })
  form.about_team_event = [{ image: idA, alt: 'The team at a table', focus: 'center' }]

  // The years: an untouched new entry is dropped; a year needs four digits and is there once; the video is optional.
  form.year_recaps = [
    { video: idA, year: ' 2025 ', text: 'Thank you. \nSee you next year.\n' },
    { video: '', year: '', text: '  ' },
    { video: '', year: '2024', text: '' },
  ]
  const saved = contentToSave('photos', form, stored)
  assert.deepEqual(saved.year_recaps, [{ video: idA, year: '2025', text: 'Thank you.\nSee you next year.' }, { video: '', year: '2024', text: '' }])
  assert.deepEqual(validateWebsiteForm('photos', form), {})
  assert.deepEqual(validateWebsitePageContent('photos', saved), saved)
  assert.deepEqual(changedWebsiteFields('photos', form, completePageContent('photos', stored)).toSorted(), ['about_team_event', 'year_recaps'])
  assert.equal(laterFieldsRefusal('photos', saved, stored), 'Not saved. You changed the pictures of the team event or the Year in review: the database may not have that update yet. Everything else can be saved; the change stays in the form.')
  assert.equal(summarizeWebsiteValue(years, saved.year_recaps), '2025 (with video) · 2024')
  assert.equal(summarizeWebsiteValue(years, []), 'None')

  form.year_recaps = [{ video: '', year: '25', text: '' }, { video: 'recap.mp4', year: 'next', text: '' }, { video: '', year: '2025', text: 'x' }, { video: '', year: '2025', text: '' }, { video: idA, year: '', text: '' }]
  assert.deepEqual(validateWebsiteForm('photos', form), {
    'year_recaps.0.year': 'Enter the year as four digits, for example 2025.',
    'year_recaps.1.video': 'Upload the video again.',
    'year_recaps.1.year': 'Enter the year as four digits, for example 2025.',
    'year_recaps.3.year': 'This year is already in the list.',
    'year_recaps.4.year': 'Enter the year as four digits, for example 2025.',
  })
  form.year_recaps = Array.from({ length: 13 }, (_, index) => ({ video: '', year: String(2010 + index), text: '' }))
  assert.deepEqual(validateWebsiteForm('photos', form), { year_recaps: 'At most 12 years fit here. Remove one.' })
})
