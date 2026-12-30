// Pure helpers for the admin Website page: field definitions, form
// conversion and checks (mirroring the server rules), labels and messages.
import {
  isWebsitePhotoId,
  jsonbTextLength,
  textProblem,
  websiteGroupPhotos,
  websiteGroupPhotosField,
  websiteMorePhotos,
  websiteMorePhotosField,
  websiteOptionalFields,
  websiteOtherServiceMoreField,
  websiteOtherServiceSpots,
  websitePageSpecs,
} from '../../shared/websiteContentSpec.js'
import { builtInPageContent } from '../data/sitePageContent.js'
import { WebsiteApiError } from './websiteManagementApi.js'

// What each page field is called in the form. The rules (lengths, how many
// items) come from shared/websiteContentSpec.js; only names and hints live
// here. `item` is what one entry of a list is called.
const accentHelp = 'Shown in the accent style after the heading. May be left empty.'
const sectionHead = [
  { key: 'label', label: 'Small numbered label', help: 'The small line above the heading, for example “02 — Services & Solutions”.' },
  { key: 'heading', label: 'Section heading' },
  { key: 'heading_accent', label: 'Section heading, second part', help: accentHelp },
]
// One photo spot. `names` on a list names its spots in layout order (the
// same order as src/data/sitePhotoSpots.js); `decorative` lists the spots
// that are pure background, where a description may stay empty.
const photoSpotFields = [
  { key: 'image', label: 'Photo' },
  {
    key: 'alt',
    label: 'Description of the photo',
    help: 'A few words for people who cannot see the photo, for example “Walnut kitchen with a stone island”.',
  },
  {
    key: 'focus',
    label: 'Part of the photo to keep in view',
    help: 'The spot may show only part of a photo. Choose the part that must stay visible.',
    options: { center: 'Centre', top: 'Top', bottom: 'Bottom', left: 'Left side', right: 'Right side' },
  },
]
const photoSpots = (key, label, names, extra = {}) => ({ key, label, item: 'Photo', names, fields: photoSpotFields, ...extra })
// The further pictures of the tiles of a section (one list per tile, see
// shared/websiteContentSpec.js). `more` marks such a list: it has no fixed
// spots, every entry is an uploaded picture, and an entry without one is
// not stored.
const morePhotoLists = (section, tileName, extra = {}) => Array.from({ length: websiteMorePhotos[section].tiles }, (_, index) => ({
  key: websiteMorePhotosField(section, index),
  label: `${tileName} ${index + 1}: more pictures`,
  item: 'Picture',
  more: true,
  fields: photoSpotFields,
  ...extra,
}))
// W6 (2026-12-25): the pictures of a material group (no first spot of its
// own, so they count from 1) and the further pictures of a further service
// (after its one photo spot, so they count from 2).
const groupPhotoLists = () => Array.from({ length: websiteGroupPhotos.groups }, (_, index) => ({
  key: websiteGroupPhotosField(index),
  label: `Group ${index + 1}: pictures`,
  item: 'Picture',
  more: true,
  startAt: 1,
  fields: photoSpotFields,
  help: 'Pictures of this material group as a whole, by its place in the list of groups: for example hinges and drawer systems for Hardware & Accessories. Shown on the group’s own page, each with its description as the caption.',
}))
const otherMoreLists = () => Array.from({ length: websiteOtherServiceSpots }, (_, index) => ({
  key: websiteOtherServiceMoreField(index),
  label: `Other service ${index + 1}: more pictures`,
  item: 'Picture',
  more: true,
  fields: photoSpotFields,
  help: 'Shown on the further service’s own page after its photo, each with its description as the caption. A further service with a description or more pictures gets a page of its own.',
}))
// A video spot (behind the Home headline, behind Process).
const videoSpotFields = [
  { key: 'video', label: 'Video', media: 'video' },
  {
    key: 'alt',
    label: 'Description of the video',
    help: 'A few words for people who cannot see the video, for example “The team walks through a unit on kickoff day”.',
  },
  {
    key: 'caption',
    label: 'Short line next to the pause button',
    help: 'For example “Kickoff day highlights”. May be left empty.',
  },
]

const pageDefinitions = {
  home: {
    title: 'Home',
    description: 'The top of the website: the big heading over the background video or the large photos, and highlights 2 to 4 after it.',
    fields: [
      { key: 'hero_script', label: 'Small line at the very top', help: 'In the decorative script above the company name, for example “Since 2019”. May be left empty.' },
      { key: 'hero_kicker', label: 'Line above the big heading', help: 'For example “Braunwork Builders Corporation”.' },
      { key: 'hero_title', label: 'Big heading', help: 'The large heading at the top of the website, for example “Built on experience.”' },
      { key: 'hero_title_accent', label: 'Big heading, second part', help: 'Shown in the accent colour right after the big heading. May be left empty.' },
      { key: 'hero_lead', label: 'Introduction under the big heading' },
      { key: 'cta_primary', label: 'Main button', help: 'Leads to the Contact section.' },
      { key: 'cta_secondary', label: 'Second button', help: 'Leads to the Projects section.' },
      {
        key: 'hero_facts',
        label: 'Short facts under the buttons',
        help: 'For example the location and the founding year. They are typed here on their own: the location also sits in Contact, the year in the About badge, so update them together.',
      },
      { key: 'hero_side', label: 'Vertical side text', help: 'Runs along the right edge, only on wide screens (1280 pixels and wider). May be left empty.' },
      {
        key: 'slides',
        label: 'Captions of the large photos',
        help: 'One caption for each of the four large photos, in the order they appear. A caption shows with the big heading; while a highlight is on screen it is hidden, so it never reads as the highlight’s name.',
        item: 'Photo',
        fields: [{ key: 'caption', label: 'Caption' }],
      },
      {
        // No longer shown on the website (W5, 2026-12-24): the highlights
        // below took their place. Kept in the stored document, not edited.
        key: 'cards',
        label: 'Three cards (no longer shown)',
        help: 'Earlier cards of the first screen. The highlights took their place.',
        item: 'Card',
        fields: [
          { key: 'label', label: 'Small label' },
          { key: 'title', label: 'Title' },
          { key: 'description', label: 'Description' },
        ],
      },
      {
        key: 'highlights',
        label: 'Highlights 2 to 4',
        help: 'Choose what the first screen shows after the big heading: a published project or a service tile. Places you leave open are filled in by the website: the newest published projects first, then the service tiles.',
        item: 'Highlight',
        fields: [
          { key: 'kind', label: 'Kind', options: { project: 'A published project', service: 'A service tile' } },
          { key: 'ref', label: 'Which one' },
        ],
      },
    ],
  },
  about: {
    title: 'About',
    description: 'The company story, Vision, Mission, values and the team text.',
    fields: [
      ...sectionHead,
      {
        key: 'motto',
        label: 'Motto line',
        help: 'Shown under the heading. The Footer shows the same words under the logo, but those are fixed in the website’s code. May be left empty.',
      },
      { key: 'intro', label: 'Introduction paragraphs' },
      {
        key: 'story',
        label: 'Story (timeline)',
        item: 'Story point',
        fields: [
          { key: 'marker', label: 'Marker', help: 'For example a year: 2019' },
          { key: 'title', label: 'Title' },
          { key: 'description', label: 'Text' },
        ],
      },
      { key: 'badge_label', label: 'Badge: small word', help: 'The small badge on the photos, for example “Founded”.' },
      { key: 'badge_value', label: 'Badge: large value', help: 'For example the founding year. Home → short facts has its own copy of the year.' },
      { key: 'badge_text', label: 'Badge: line below', help: 'Typed here on its own: Contact → Location and Home → short facts have their own copy of the location.' },
      { key: 'vision_label', label: 'Vision: small label' },
      { key: 'vision_title', label: 'Vision: title' },
      { key: 'vision_text', label: 'Vision: text' },
      { key: 'mission_label', label: 'Mission: small label' },
      { key: 'mission_title', label: 'Mission: title' },
      { key: 'mission_text', label: 'Mission: text' },
      { key: 'core_values_label', label: 'Core values: small label', help: 'May be left empty.' },
      { key: 'core_values_title', label: 'Core values: title', help: 'For example “C.A.R.E. as our CORE”. May be left empty.' },
      {
        key: 'core_values',
        label: 'Core values',
        help: 'Each value shows its first letter, its name and two small buttons: visitors choose the text for the internal team or for external stakeholders.',
        item: 'Value',
        fields: [
          { key: 'title', label: 'Name', help: 'For example “Craftsmanship”. Its first letter is shown large.' },
          { key: 'internal', label: 'Text for the internal team' },
          { key: 'external', label: 'Text for external stakeholders' },
        ],
      },
      {
        key: 'values',
        label: 'Core values, simple form',
        help: 'One text per value, without the two buttons. The website shows these only while the list above has no entries.',
        item: 'Value',
        // Shown in the form only while the newer list is empty.
        onlyWhileEmpty: 'core_values',
        fields: [{ key: 'title', label: 'Title' }, { key: 'description', label: 'Text' }],
      },
      { key: 'team_label', label: 'Team: small label' },
      { key: 'team_title', label: 'Team: title' },
      { key: 'team_text', label: 'Team: text' },
      // W8 (2026-12-30): one event of the team on the Meet the Team page
      // (its pictures are the Photos list 'about_team_event').
      { key: 'team_event_title', label: 'Team event: title', help: 'For example “Team Building 2026”. Shown above the event’s pictures on the Meet the Team page. May be left empty.' },
      { key: 'team_event_text', label: 'Team event: text', help: 'A few lines about the day, without names or positions of staff. May be left empty.' },
    ],
  },
  services: {
    title: 'Services',
    description: 'The Services section: six service tiles, the other services and the call to action. The Footer has its own short Services list.',
    fields: [
      ...sectionHead,
      { key: 'intro', label: 'Introduction' },
      { key: 'link_label', label: 'Consultation link', help: 'The button on each service’s own page and the link under each further service. Leads to the Contact section with the service filled in.' },
      {
        key: 'products',
        label: 'Service tiles',
        help: 'Six tiles, each shown with its photo. The service names are also typed, on their own, in Home → Three cards and in the Footer’s services list.',
        item: 'Tile',
        fields: [{ key: 'title', label: 'Title' }, { key: 'description', label: 'Description' }],
      },
      { key: 'other_label', label: 'Other services: heading' },
      { key: 'other_services', label: 'Other services' },
      { key: 'cta_label', label: 'Call to action: small label' },
      { key: 'cta_title', label: 'Call to action: title' },
      { key: 'cta_button', label: 'Call to action: button', help: 'Leads to the Contact section.' },
      {
        // One text per further service, by its place in the list of names
        // (W6, 2026-12-25). Edited beside each further service's photos.
        key: 'other_descriptions',
        label: 'Other services: descriptions',
        places: 'other_services',
        help: 'A short description of the further service, shown on its own page. May be left empty. A further service with a description or more pictures gets a page of its own.',
      },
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
  photos: {
    title: 'Photos',
    description: 'The photos in the fixed photo spots of the website. A spot keeps its sample photo, with the “Sample photo” label, until you upload your own photo for it and publish.',
    fields: [
      {
        key: 'home_video',
        label: 'Background video',
        help: 'A short video behind the big heading at the top of the website. It plays without sound and repeats. While there is none, the four large photos are shown.',
        item: 'Video',
        names: ['Background video'],
        fields: videoSpotFields,
      },
      photoSpots('home_slides', 'The four large photos', ['Large photo 1', 'Large photo 2', 'Large photo 3', 'Large photo 4'],
        { help: 'Visitors page through these at the top of the website. With a background video they are shown only when the video cannot play.' }),
      photoSpots('home_cards', 'Photos of the three cards', ['Card 1', 'Card 2', 'Card 3']),
      photoSpots('about', 'About', ['Main photo', 'Small photo', 'Background of the Vision card', 'Team photo'],
        { decorative: [2], help: 'The team photo spot stays empty on the website until a photo is published for it.' }),
      photoSpots('services', 'Services: the six tiles', ['Tile 1', 'Tile 2', 'Tile 3', 'Tile 4', 'Tile 5', 'Tile 6'],
        { help: 'In the order of the six services on the Services tab.' }),
      photoSpots('materials', 'Materials: the six sample squares', ['Sample 1', 'Sample 2', 'Sample 3', 'Sample 4', 'Sample 5', 'Sample 6'],
        { decorative: [0, 1, 2, 3, 4, 5], help: 'Small squares next to the material names on the Materials tab, in the same order.' }),
      photoSpots('process', 'Process', ['Section photo']),
      photoSpots('reviews', 'Reviews', ['Section photo']),
      photoSpots('contact', 'Contact', ['Background photo'], { decorative: [0] }),
      ...morePhotoLists('services', 'Tile', {
        help: 'Shown on the service’s own page after its first picture, each with its description as the caption; visitors can open them full screen. The tile on the home page shows the first picture and how many there are.',
      }),
      ...morePhotoLists('materials', 'Sample', {
        decorative: 'all',
        help: 'Further close-ups of this material: another click on the open close-up shows the next one, and the material group’s own page shows them all with their descriptions.',
      }),
      photoSpots(
        'services_other',
        'Other services',
        Array.from({ length: websiteOtherServiceSpots }, (_, index) => `Other service ${index + 1}`),
        { help: 'One photo for each further service, in the order of their names. Until a photo is published, a sample photo that fits the name is shown.' },
      ),
      {
        key: 'process_video',
        label: 'Process: background video',
        help: 'A short video behind the Process section. It plays without sound and repeats. While there is none, the section photo is shown.',
        item: 'Video',
        names: ['Background video'],
        fields: videoSpotFields,
      },
      {
        key: 'about_team_more',
        label: 'Team: more pictures',
        item: 'Picture',
        more: true,
        fields: photoSpotFields,
        help: 'Further pictures on the Meet the Team page, after the team photo, each with its description as the caption; visitors can open them full screen. Describe what a picture shows, without names or positions.',
      },
      ...groupPhotoLists(),
      ...otherMoreLists(),
      {
        // W7 (2026-12-28). `clips` marks the list: every entry is an
        // uploaded video with its words, and an entry without a video is
        // not stored.
        key: 'reviews_videos',
        label: 'Reviews: video reviews',
        item: 'Video review',
        clips: true,
        help: 'Clients speaking on camera. They are the first cards in the row of reviews; a click plays the video full screen, with its sound.',
        fields: [
          { key: 'video', label: 'Video', media: 'video' },
          { key: 'name', label: 'Name', help: 'Who speaks in the video, as the name should read on the website.' },
          { key: 'detail', label: 'Line under the name', help: 'For example what they do, or the project. Left empty, the card says “Video review”.' },
          { key: 'quote', label: 'One line said in the video', help: 'Word for word as it is said in the video, without quotation marks. May be left empty.' },
        ],
      },
      {
        // W8 (2026-12-30): the pictures of the team event, a chapter of the
        // Meet the Team page. No first spot of its own, so they count from 1.
        key: 'about_team_event',
        label: 'Team event: pictures',
        item: 'Picture',
        more: true,
        startAt: 1,
        fields: photoSpotFields,
        help: 'The pictures of the team event on the Meet the Team page. Visitors see the first twelve and can show them all; each opens full screen with its description as the caption. Describe what a picture shows, without names or positions, and upload no picture with a readable name on it.',
      },
      {
        // W8. `years` marks the list: one entry per year of the Year in
        // review page, with its message and (optionally) its recap video.
        // An entry with nothing typed and no video is not stored.
        key: 'year_recaps',
        label: 'Year in review',
        item: 'Year',
        years: true,
        help: 'One chapter per year on the Year in review page, the newest year first: the year, the company’s message and the recap video, which plays without sound after a click.',
        fields: [
          { key: 'video', label: 'Recap video', media: 'video' },
          { key: 'year', label: 'Year', help: 'Four digits, for example 2025.' },
          { key: 'text', label: 'Message', help: 'The company’s words for that year. May be left empty.' },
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
  if (type === 'i') {
    return { ...field, input: field.media === 'video' ? 'video' : 'photo', rule }
  }
  if (type === 'c') {
    const missing = rule[1].filter((word) => !field.options?.[word])
    if (missing.length > 0) {
      throw new Error(`Website form definition: no name for the choice ${missing.join(', ')}.`)
    }
    return { ...field, input: 'choice', rule, choices: rule[1].map((value) => ({ value, label: field.options[value] })) }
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
  if (type === 'l' && field.places) {
    const [, minItems, maxItems, , max] = rule
    if (minItems !== maxItems) throw new Error(`Website form definition: ${field.key} needs a fixed number of places.`)
    const hint = `Up to ${max} characters each.`
    return { ...field, input: 'places', rule, count: maxItems, help: field.help ? `${field.help} ${hint}` : hint }
  }
  if (type === 'l') {
    const [, minItems, maxItems, , max] = rule
    const hint = `One per line, ${minItems === maxItems ? minItems : `${minItems} to ${maxItems}`} lines, each up to ${max} characters.`
    return { ...field, input: 'lines', rule, help: field.help ? `${field.help} ${hint}` : hint }
  }
  const [, minItems, maxItems, subRules] = rule
  const fixed = minItems === maxItems
  if (field.names && (!fixed || field.names.length !== minItems)) {
    throw new Error(`Website form definition: ${field.key} needs one name per entry.`)
  }
  const hint = field.more
    ? `Up to ${maxItems}${field.startAt === 1 ? '' : ' more'}.`
    : field.clips
      ? `Up to ${maxItems}.`
    : field.years
      ? `Up to ${maxItems} years.`
    : fixed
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
      { key: 'email', label: 'Email address', help: 'For example braunworkbuilderscorp@gmail.com', input: 'email' },
      {
        key: 'phone_e164',
        label: 'Phone number',
        help: 'International format without spaces, for example +639054528100. Shown on the website as +63 905 452 8100.',
        input: 'tel',
      },
      { key: 'instagram_handle', label: 'Instagram handle', help: 'Without the @, for example braunwork.h', input: 'text' },
      {
        key: 'location',
        label: 'Location',
        help: 'Up to 120 characters. The Footer’s bottom line is built from this. Home → short facts and the About badge have their own copy of the location.',
        input: 'text',
      },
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
        help: 'One service per line, 1 to 8 lines, each up to 60 characters. Typed here on their own, separate from the Services tiles and the Home cards.',
        input: 'lines',
      },
    ]),
  }),
  ...Object.fromEntries(Object.keys(pageDefinitions).map((key) => [key, pageDocument(key)])),
})

export const websiteDocumentKeys = Object.freeze(Object.keys(websiteDocuments))

// The documents in the order of the sections on the website. Photos, which
// belong to several sections, come last.
export const websiteTabOrder = Object.freeze(['home', 'about', 'services', 'materials', 'process', 'reviews', 'contact', 'footer', 'photos'])

// The tabs of the page: one per section. The photo spots (and the Home
// video) are stored together in the Photos document, but each tab shows
// the ones of its own section (its "Photos" part).
export const websiteSectionTabs = Object.freeze(websiteTabOrder.filter((key) => key !== 'photos'))
// Photos fields that the stored document still holds but the website no
// longer shows, so no tab lists them (the photos of the Home cards, which
// gave their place to the highlights, W5, 2026-12-24).
export const websiteRetiredPhotoFields = Object.freeze(['home_cards'])
const moreFieldsOf = (section) => Array.from({ length: websiteMorePhotos[section].tiles }, (_, index) => websiteMorePhotosField(section, index))
const groupFields = Array.from({ length: websiteGroupPhotos.groups }, (_, index) => websiteGroupPhotosField(index))
const otherMoreFields = Array.from({ length: websiteOtherServiceSpots }, (_, index) => websiteOtherServiceMoreField(index))
export const websiteSectionPhotoFields = Object.freeze({
  home: Object.freeze(['home_video', 'home_slides']),
  about: Object.freeze(['about', 'about_team_more', 'about_team_event', 'year_recaps']),
  services: Object.freeze(['services', ...moreFieldsOf('services'), 'services_other', ...otherMoreFields]),
  materials: Object.freeze(['materials', ...moreFieldsOf('materials'), ...groupFields]),
  process: Object.freeze(['process_video', 'process']),
  reviews: Object.freeze(['reviews', 'reviews_videos']),
  contact: Object.freeze(['contact']),
})

// The fields a tab shows: for the text part every field of the section's
// own document; for the photos part the Photos fields of that section.
export function shownWebsiteFields(docKey, section) {
  const fields = websiteDocuments[docKey]?.fields ?? []
  if (docKey !== 'photos' || !section) return fields
  const keys = websiteSectionPhotoFields[section] ?? []
  return keys.map((key) => fields.find((field) => field.key === key)).filter(Boolean)
}

// What the photos part of a tab is called.
export function photosPartLabel(section) {
  return (websiteSectionPhotoFields[section] ?? []).some(isVideoField) ? 'Photos & video' : 'Photos'
}

export function fieldLabel(docKey, fieldKey) {
  return websiteDocuments[docKey]?.fields.find((field) => field.key === fieldKey)?.label ?? fieldKey
}

// A list of photo spots (its entries have a photo field).
export function isPhotoList(field) {
  return field.input === 'list' && field.fields.some((sub) => sub.input === 'photo')
}

// The video spots of the Photos document.
export const websiteVideoFields = Object.freeze(['home_video', 'process_video'])
export function isVideoField(field) {
  return websiteVideoFields.includes(field)
}

// The list of further pictures that belongs to one spot of a photo list
// (tile 2 of 'services' has 'services_more_2', the team photo of About has
// 'about_team_more'); null where there is none.
export function morePhotosFieldOf(photoField, index) {
  if (photoField === 'about' && index === 3) return 'about_team_more'
  // A further service's photo spot and its further pictures (W6).
  if (photoField === 'services_other') {
    return Number.isInteger(index) && index >= 0 && index < websiteOtherServiceSpots ? websiteOtherServiceMoreField(index) : null
  }
  const set = Object.hasOwn(websiteMorePhotos, photoField) ? websiteMorePhotos[photoField] : null
  return set && index >= 0 && index < set.tiles ? websiteMorePhotosField(photoField, index) : null
}

// One place of a text list kept by place (the description of one further
// service), as a field of its own for the editor beside that place.
export function placeField(field) {
  return {
    key: field.key,
    label: 'Description',
    input: 'paragraph',
    rule: ['s', 0, field.rule[4]],
    optional: true,
    help: field.help,
  }
}

// Which earlier entry each entry of a changed list was: an array with, for
// every position of the new list, the position it had in the old one (or
// null for a new entry). An entry keeps its things when it moves or when
// others are removed or added before it: the first unused old entry that
// is the same (`same`) counts; otherwise an entry that took the place of
// an old one that is gone (it was renamed or edited) keeps that place.
// Positions from `newList.length` up to `count` keep what was there unless
// it moved. Exported for the tests.
export function followerMap(oldList, newList, count, same) {
  const used = new Set()
  const map = Array.from({ length: count }, () => null)
  newList.forEach((entry, index) => {
    if (index >= count) return
    const found = oldList.findIndex((old, position) => !used.has(position) && same(old, entry))
    if (found >= 0) {
      map[index] = found
      used.add(found)
    }
  })
  const stillThere = (position) => newList.some((entry) => same(oldList[position], entry))
  for (let index = 0; index < count; index += 1) {
    if (map[index] !== null || used.has(index)) continue
    const isNamed = index < newList.length
    if (index < oldList.length && (!isNamed || !stillThere(index))) {
      map[index] = index
      used.add(index)
    } else if (!isNamed && index >= oldList.length) {
      map[index] = index
      used.add(index)
    }
  }
  return map
}

function isIdentity(map) {
  return map.every((from, index) => from === index)
}

// What follows a list entry by its place: the further services' photos,
// further pictures and descriptions follow their names; a material group's
// pictures follow the group (W6, 2026-12-25).
const otherServiceFollowers = (forms) => ({
  photos: ['services_other', ...Array.from({ length: websiteOtherServiceSpots }, (_, index) => websiteOtherServiceMoreField(index))]
    .filter((key) => Array.isArray(forms.photos?.[key])),
  services: Array.isArray(forms.services?.other_descriptions) ? ['other_descriptions'] : [],
})

function rearranged(values, map, empty) {
  return map.map((from) => (from === null || from >= values.length ? empty() : values[from]))
}

// The forms after one field changed, with what follows that field's
// entries moved along. Returns a new forms object; the old one is kept.
export function withFormValue(forms, docKey, fieldKey, value) {
  const next = { ...forms, [docKey]: { ...forms[docKey], [fieldKey]: value } }
  if (docKey === 'services' && fieldKey === 'other_services') {
    const map = followerMap(splitLines(forms.services?.other_services ?? ''), splitLines(value ?? ''), websiteOtherServiceSpots,
      (a, b) => a === b)
    if (isIdentity(map)) return next
    const followers = otherServiceFollowers(forms)
    if (followers.photos.length > 0) {
      const photos = { ...next.photos }
      if (followers.photos.includes('services_other')) {
        photos.services_other = rearranged(forms.photos.services_other, map, () => emptyPhotoSpot(websiteDocuments.photos.fields.find((field) => field.key === 'services_other')))
      }
      const lists = map.map((from) => (from === null ? [] : forms.photos[websiteOtherServiceMoreField(from)] ?? []))
      lists.forEach((list, index) => {
        const key = websiteOtherServiceMoreField(index)
        if (followers.photos.includes(key)) photos[key] = list
      })
      next.photos = photos
    }
    if (followers.services.length > 0) {
      next.services = { ...next.services, other_descriptions: rearranged(forms.services.other_descriptions, map, () => '') }
    }
    return next
  }
  if (docKey === 'materials' && fieldKey === 'categories' && forms.photos) {
    // The groups are edited one by one: an entry that moved is the same
    // object in the new list.
    const map = followerMap(forms.materials?.categories ?? [], value ?? [], websiteGroupPhotos.groups, (a, b) => a === b)
    if (isIdentity(map)) return next
    const photos = { ...next.photos }
    map.forEach((from, index) => {
      const key = websiteGroupPhotosField(index)
      if (!Array.isArray(forms.photos[key])) return
      photos[key] = from === null ? [] : forms.photos[websiteGroupPhotosField(from)] ?? []
    })
    next.photos = photos
    return next
  }
  return next
}

// Whether a spot is pure background or decoration: its description may
// stay empty.
export function isDecorativeSpot(field, index) {
  return field.decorative === 'all' || Boolean(field.decorative?.includes(index))
}

// The video spot (its entry has a video field).
export function isVideoList(field) {
  return field.input === 'list' && !field.clips && !field.years && field.fields.some((sub) => sub.input === 'video')
}

// The video reviews (W7): a list of uploaded videos, each with its words.
export function isClipList(field) {
  return field.input === 'list' && field.clips === true
}

// The years of the Year in review page (W8): a year, its message and,
// where there is one, its recap video.
export function isYearList(field) {
  return field.input === 'list' && field.years === true
}

// A year as the Year in review page takes it: four digits, 1900 to 2099.
export const yearShape = /^(19|20)[0-9]{2}$/

function emptyPhotoSpot(field) {
  return Object.fromEntries(field.fields.map((sub) => [
    sub.key,
    sub.input === 'choice' ? sub.choices[0].value : '',
  ]))
}

// What an entry of a list is called: its own name where the layout fixes
// the entries (photo spots), otherwise "Review 2", "Step 3" and so on.
export function listItemName(field, index) {
  // Further pictures count on from the tile's own picture, which is the first.
  return field.names?.[index] ?? `${field.item} ${index + (field.more ? (field.startAt ?? 2) : 1)}`
}

function splitLines(value) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
}

function fieldToForm(field, value) {
  if (field.input === 'checkbox') return value === true
  if (field.input === 'choice') return field.choices.some((choice) => choice.value === value) ? value : field.choices[0].value
  if (field.input === 'lines') return Array.isArray(value) ? value.join('\n') : ''
  if (field.input === 'places') return Array.from({ length: field.count }, (_, index) => (typeof value?.[index] === 'string' ? value[index] : ''))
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
  // One paragraph per place: a pasted line break becomes a space.
  if (field.input === 'places') return Array.from({ length: field.count }, (_, index) => String(value?.[index] ?? '').replace(/\s*\r?\n\s*/g, ' ').trim())
  if (field.input === 'list') {
    // A list of further pictures holds uploaded pictures only.
    // So does a list of video reviews: uploaded videos only.
    const items = field.more
      ? (value ?? []).filter((item) => item.image !== '')
      : field.clips ? (value ?? []).filter((item) => item.video !== '')
        // A year that was added and left empty is not stored.
        : field.years ? (value ?? []).filter((item) => item.video !== '' || String(item.year ?? '').trim() !== '' || String(item.text ?? '').trim() !== '')
          : value ?? []
    return items.map((item) => {
      const entry = Object.fromEntries(field.fields.map((sub) => [sub.key, fieldToContent(sub, item[sub.key])]))
      // A photo spot without an uploaded photo carries nothing else, and
      // neither does the video spot without a video.
      if (isPhotoList(field) && entry.image === '') return emptyPhotoSpot(field)
      if (isVideoList(field) && entry.video === '') return emptyPhotoSpot(field)
      return entry
    })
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
  if (field.input === 'places') {
    const rule = ['s', 0, field.rule[4]]
    value.forEach((text, index) => {
      const problem = textProblem(text, rule)
      if (problem) errors[`${path}.${index}`] = problemMessages[problem](rule)
    })
    return
  }
  if (field.input === 'list') {
    if (value.length < field.minItems || value.length > field.maxItems) {
      errors[path] = field.more
        ? `At most ${field.maxItems}${field.startAt === 1 ? '' : ' more'} pictures fit here. Remove one.`
        : field.clips
          ? `At most ${field.maxItems} video reviews fit here. Remove one.`
        : field.years
          ? `At most ${field.maxItems} years fit here. Remove one.`
        : field.fixed
          ? `This list needs exactly ${field.minItems} entries.`
          : `This list needs ${field.minItems} to ${field.maxItems} entries.`
    }
    value.forEach((item, index) => {
      for (const sub of field.fields) {
        collectFieldErrors(sub, item[sub.key], `${path}.${index}.${sub.key}`, errors)
      }
      // An uploaded photo needs a description, unless the spot is pure background.
      if (isPhotoList(field) && item.image !== '' && item.alt === '' && !isDecorativeSpot(field, index)) {
        errors[`${path}.${index}.alt`] ??= 'Describe the photo in a few words.'
      }
      if (isVideoList(field) && item.video !== '' && item.alt === '') {
        errors[`${path}.${index}.alt`] ??= 'Describe the video in a few words.'
      }
      // A year reads as a year, and each year has one chapter.
      if (isYearList(field)) {
        if (!yearShape.test(item.year)) {
          errors[`${path}.${index}.year`] = 'Enter the year as four digits, for example 2025.'
        } else if (value.findIndex((other) => other.year === item.year) !== index) {
          errors[`${path}.${index}.year`] = 'This year is already in the list.'
        }
      }
    })
    return
  }
  if (field.input === 'photo') {
    if (value !== '' && !isWebsitePhotoId(value)) errors[path] = 'Upload the photo again.'
    return
  }
  if (field.input === 'video') {
    if (value !== '' && !isWebsitePhotoId(value)) errors[path] = 'Upload the video again.'
    return
  }
  if (field.input === 'choice') {
    if (!field.rule[1].includes(value)) errors[path] = 'Choose one of the options.'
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
    if (isPhotoList(field)) {
      const uploaded = value.map((item, index) => (item?.image ? `${listItemName(field, index)}${item.alt ? ` (${item.alt})` : ''}` : null)).filter(Boolean)
      return uploaded.length === 0 ? 'No uploaded photo' : `Uploaded: ${uploaded.join(' · ')}`
    }
    if (isVideoList(field)) {
      const item = value[0]
      return item?.video ? `Uploaded video${item.alt ? ` (${item.alt})` : ''}` : 'No video'
    }
    if (isClipList(field)) {
      return value.map((item) => String(item?.name ?? '')).join(' · ')
    }
    if (isYearList(field)) {
      return value.map((item) => `${String(item?.year ?? '')}${item?.video ? ' (with video)' : ''}`).join(' · ')
    }
    if (field.key === 'highlights') {
      return value.map((item) => `${item?.kind === 'service' ? 'Service tile' : 'Project'} ${item?.ref ?? ''}`.trim()).join(' · ')
    }
    const first = field.fields.find((sub) => sub.input !== 'checkbox')
    return value.map((item) => {
      const text = String(item?.[first.key] ?? '')
      return item?.hidden === true ? `${text} (hidden)` : text
    }).join(' · ')
  }
  if (field.input === 'places') {
    const texts = (Array.isArray(value) ? value : []).map((text, index) => (text ? `${index + 1}: ${text}` : null)).filter(Boolean)
    return texts.length === 0 ? 'None' : texts.join(' · ')
  }
  if (Array.isArray(value)) return value.join(' · ')
  return String(value ?? '')
}

// Fields whose value in the form differs from the saved draft.
// The database returns the fields of an entry in its own order (jsonb), so
// two values are compared with their keys sorted: the order of the keys is
// never a change.
function comparable(value) {
  if (Array.isArray(value)) return value.map(comparable)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, comparable(value[key])]))
  }
  return value
}

const sameValue = (a, b) => JSON.stringify(comparable(a)) === JSON.stringify(comparable(b))

// Whether a content is larger than its document may be (the database
// counts the bytes of its own text form). Every value can pass its own
// rule and the whole still be too large: many pictures with long
// descriptions in accented letters, for example. The message says what to
// do; null when the content fits.
export function contentSizeProblem(docKey, content) {
  const limit = Object.hasOwn(websitePageSpecs, docKey) ? websitePageSpecs[docKey].maxBytes : null
  if (!limit || jsonbTextLength(content) <= limit) return null
  return docKey === 'photos'
    ? 'The descriptions of the photos are too long altogether. Shorten a few of them and save again.'
    : 'The text of this section is too long altogether. Shorten some of it and save again.'
}

// What a save sends. A field that was added to the rules later (an
// "optional" one) and that the stored draft does not have yet is left out
// while it still holds the website's built-in value. The stored content
// then keeps its form, and a database that does not know the field yet
// still accepts the save.
export function contentToSave(docKey, form, storedDraft) {
  const content = formToContent(docKey, form)
  for (const key of websiteOptionalFields(docKey)) {
    if (!Object.hasOwn(storedDraft ?? {}, key) && sameValue(content[key], builtInPageContent[docKey][key])) {
      delete content[key]
    }
  }
  return content
}

// A refused save that changes a field added to the rules later: the
// database may not have the update for it yet. The message names only the
// later fields this save changes, in plain words; null when it changes none.
function laterFieldWords(key, value) {
  if (key === 'highlights') return 'the highlights of the first screen'
  if (key === 'other_descriptions') return 'the descriptions of the further services'
  if (key.startsWith('materials_group_')) return 'the pictures of a material group'
  if (key.startsWith('services_other_more_')) return 'the further pictures of a further service'
  // A service had at most 8 pictures before W6 (its tile's and 7 more).
  if (key.startsWith('services_more_') && Array.isArray(value) && value.length > 7) return 'more than 8 pictures of a service'
  if (key.startsWith('core_values')) return 'the core values'
  if (key === 'home_video') return 'the Home background video'
  if (key === 'process_video') return 'the Process background video'
  if (key === 'about_team_more') return 'the further team pictures'
  if (key === 'reviews_videos') return 'the video reviews'
  if (key === 'about_team_event') return 'the pictures of the team event'
  if (key.startsWith('team_event_')) return 'the team event'
  if (key === 'year_recaps') return 'the Year in review'
  if (/^(services|materials)_more_/.test(key)) return 'the further pictures of a service or material'
  if (key === 'services_other') return 'the photo of a further service'
  return 'a newer part of this section'
}
export function laterFieldsRefusal(docKey, content, storedDraft) {
  const words = [...new Set(websiteOptionalFields(docKey)
    .filter((key) => Object.hasOwn(content ?? {}, key) && !sameValue(content[key], storedDraft?.[key]))
    .map((key) => laterFieldWords(key, content[key])))]
  if (!words.length) return null
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`
  return `Not saved. You changed ${list}: the database may not have that update yet. Everything else can be saved; the change stays in the form.`
}

// The sections whose photos (or video) differ between two Photos documents.
export function changedPhotoSections(photos, otherPhotos) {
  return websiteSectionTabs.filter((section) => (websiteSectionPhotoFields[section] ?? [])
    .some((key) => !sameValue(photos?.[key], otherPhotos?.[key])))
}

export function changedWebsiteFields(docKey, form, draftContent) {
  const content = formToContent(docKey, form)
  return websiteDocuments[docKey].fields
    .map((field) => field.key)
    .filter((key) => JSON.stringify(comparable(content[key])) !== JSON.stringify(comparable(draftContent?.[key])))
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
