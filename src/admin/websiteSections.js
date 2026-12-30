// How the Website page is organised: for every section of the public
// website, the parts ("blocks") a visitor sees, in page order, with the
// fields and photo spots that belong to each part, and where each part and
// each entry sits in the public section (for the live picture). Names and
// notes only: the rules of every field stay in shared/websiteContentSpec.js
// and the field labels in websiteManagement.js. Nothing here changes what
// is stored.
//
// A block:
//   key, title     the part's short name on the page
//   where          one line: where visitors see it (shown as a tooltip)
//   fields         the section's own fields shown in this part
//   photos         photo spots of this part: { field, spots? } (spots =
//                  the positions within that photo list; all when left out)
//                  A photo list with one spot per entry of a text list
//                  (the further services) shows only as many spots as
//                  there are entries: see spotLimitsOf.
//   highlight      a CSS selector in the public section, outlined in the
//                  live picture for this part
//   clips          the Photos list of uploaded videos with their words that
//                  this part edits (the video reviews, W7); such a part has
//                  no fields of the section's own document
//   gallery        the Photos list of uploaded pictures this part edits as
//                  one set (the team event's pictures, W8)
//   years          the Photos list of years this part edits (the Year in
//                  review, W8); such a part has no fields of the section's
//                  own document
//
// `listPhotos` pairs a list with a photo list entry by entry (tile 3 and
// its photo), so each entry shows its own photo. `listMore` gives an entry
// of a list without a photo spot a list of pictures of its own (a material
// group, W6).
import { websiteGroupPhotos, websiteGroupPhotosField, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { isVideoField, morePhotosFieldOf, websiteDocuments, websiteSectionPhotoFields } from './websiteManagement.js'

export const websiteSectionGuide = Object.freeze({
  home: {
    where: 'The top of the website: the first thing visitors see.',
    blocks: [
      {
        key: 'hero',
        title: 'Hero',
        where: 'The big heading, the introduction, the two buttons and the background video.',
        fields: ['hero_script', 'hero_kicker', 'hero_title', 'hero_title_accent', 'hero_lead', 'cta_primary', 'cta_secondary', 'hero_facts', 'hero_side'],
        photos: [{ field: 'home_video' }],
        highlight: '.bw-hero-content',
      },
      {
        key: 'slides',
        title: 'Large photos',
        where: 'The large photos behind the big heading while no video is published, with their captions.',
        fields: ['slides'],
        photos: [{ field: 'home_slides' }],
        highlight: '.bw-hero',
      },
      {
        key: 'highlights',
        title: 'Highlights',
        where: 'Highlights 2 to 4 of the first screen, each with a tab in the row at its bottom: the published projects and service tiles chosen here, then the newest published projects, then the service tiles.',
        fields: ['highlights'],
        highlight: '.bw-trio',
      },
    ],
    listPhotos: { slides: 'home_slides' },
  },
  about: {
    where: 'The “About” page (and the short About band on the home page): the company story, Vision and Mission, the core values and the team.',
    blocks: [
      {
        key: 'opening',
        title: 'Heading & story',
        where: 'The top of the About page, “Who we are” and “Our history”.',
        fields: ['label', 'heading', 'heading_accent', 'motto', 'intro', 'story'],
        highlight: '.bw-about-head',
      },
      {
        key: 'photos',
        title: 'Photos & badge',
        where: 'The photo at the top of the About page and the two facts beside “Who we are”. An uploaded second photo shows in the first core value panel.',
        fields: ['badge_label', 'badge_value', 'badge_text'],
        photos: [{ field: 'about', spots: [0, 1] }],
        highlight: '.bw-stack-main',
      },
      {
        key: 'vision',
        title: 'Vision & Mission',
        where: 'Vision and Mission below the story. An uploaded photo here shows in the second core value panel.',
        fields: ['vision_label', 'vision_title', 'vision_text', 'mission_label', 'mission_title', 'mission_text'],
        photos: [{ field: 'about', spots: [2] }],
        highlight: '.bw-vm',
      },
      {
        key: 'values',
        title: 'Core values',
        where: 'The four core value panels below Vision and Mission, with the “For clients / For our team” switch.',
        fields: ['core_values_label', 'core_values_title', 'core_values', 'values'],
        highlight: '.bw-values-block',
      },
      {
        key: 'team',
        title: 'Team',
        where: 'The end of the About page: the team text and the team photo. The same text, the photo and its further pictures make the Meet the Team page, which the About page leads to (the first photo is also on the home page’s About band).',
        fields: ['team_label', 'team_title', 'team_text'],
        photos: [{ field: 'about', spots: [3] }],
        highlight: '.bw-team',
      },
      {
        key: 'event',
        title: 'Team event',
        where: 'A chapter of the Meet the Team page, after the team’s own pictures: the event’s title, a few lines about the day and its pictures. Visitors see the first twelve pictures and can show them all. Nothing shows while there is no picture.',
        fields: ['team_event_title', 'team_event_text'],
        gallery: 'about_team_event',
        highlight: '.bw-team',
      },
      {
        key: 'years',
        title: 'Year in review',
        where: 'The Year in review page, which the About page and the all-projects page lead to once a year is published: one chapter per year, newest first, with the company’s message and the recap video.',
        fields: [],
        years: 'year_recaps',
        highlight: '.bw-years-link',
      },
    ],
  },
  services: {
    where: 'The “Services” section: six service tiles and the further services.',
    blocks: [
      {
        key: 'opening',
        title: 'Heading',
        where: 'The start of the Services section.',
        fields: ['label', 'heading', 'heading_accent', 'intro', 'link_label'],
        highlight: '#services .bw-head',
      },
      {
        key: 'tiles',
        title: 'Tiles',
        where: 'The six tiles with photos. Each tile leads to the service’s own page, which shows all its pictures with their descriptions.',
        fields: ['products'],
        photos: [{ field: 'services' }],
        highlight: '.bw-mosaic',
      },
      {
        key: 'other',
        title: 'Other services',
        where: 'The row of further services after the six tiles, each with a photo of its own (a sample photo that fits the name until one is published). A further service with a description or more pictures gets a page of its own.',
        fields: ['other_label', 'other_services', 'other_descriptions'],
        photos: [{ field: 'services_other' }],
        highlight: '.bw-tile-other',
      },
      {
        key: 'cta',
        title: 'Call to action',
        where: 'The band at the end of the About page, with a button to Contact.',
        fields: ['cta_label', 'cta_title', 'cta_button'],
        highlight: '.bw-cta-band',
      },
    ],
    listPhotos: { products: 'services' },
  },
  materials: {
    where: 'The “Materials” section, right after Services.',
    blocks: [
      {
        key: 'opening',
        title: 'Heading',
        where: 'The start of the Materials section.',
        fields: ['label', 'heading', 'heading_accent', 'intro'],
        highlight: '#materials .bw-head',
      },
      {
        key: 'groups',
        title: 'Material groups',
        where: 'The list of materials on the left. Each group has a page of its own; a group can have pictures of its own there.',
        fields: ['categories'],
        highlight: '.bw-spec',
      },
      {
        key: 'swatches',
        title: 'Swatches',
        where: 'The board of six close-up photos on the right. One opens when its material is chosen in the list. A close-up can have more pictures: another click on the open one shows the next.',
        fields: ['swatches'],
        photos: [{ field: 'materials' }],
        highlight: '.bw-swatches',
      },
    ],
    listPhotos: { swatches: 'materials' },
    listMore: { categories: (index) => (index >= 0 && index < websiteGroupPhotos.groups ? websiteGroupPhotosField(index) : null) },
  },
  process: {
    where: 'The “Process” section: the heading over its photo and the numbered steps.',
    blocks: [
      {
        key: 'opening',
        title: 'Heading',
        where: 'The heading and introduction, with the video or photo behind the section.',
        fields: ['label', 'heading', 'heading_accent', 'intro'],
        photos: [{ field: 'process_video' }, { field: 'process' }],
        highlight: '.bw-pcard',
      },
      {
        key: 'steps',
        title: 'Steps',
        where: 'The numbered steps. The numbers are added automatically.',
        fields: ['steps'],
        highlight: '.bw-steps',
      },
    ],
  },
  reviews: {
    where: 'The “Reviews” section: client reviews and notable mentions in one row of cards.',
    blocks: [
      {
        key: 'opening',
        title: 'Heading',
        where: 'The start of the Reviews section.',
        fields: ['label', 'heading', 'heading_accent', 'intro'],
        highlight: '.bw-rev-head',
      },
      {
        key: 'videos',
        title: 'Video reviews',
        where: 'Clients speaking on camera: the first cards of the row. A click plays the video full screen, with its sound.',
        fields: [],
        clips: 'reviews_videos',
        highlight: '.bw-rev-row',
      },
      {
        key: 'reviews',
        title: 'Reviews',
        where: 'The review cards, after the video reviews. Visitors move through the row. The photo lies behind the whole section, darkened.',
        fields: ['reviews'],
        photos: [{ field: 'reviews' }],
        highlight: '.bw-rev-row',
      },
      {
        key: 'mentions',
        title: 'Mentions',
        where: 'The mention cards, after the reviews in the same row.',
        fields: ['mentions_label', 'mentions'],
        highlight: '.bw-rev-row',
      },
    ],
  },
  contact: {
    where: 'The contact details in the “Contact” section and in the Footer.',
    blocks: [
      {
        key: 'details',
        title: 'Contact details',
        where: 'The list next to the inquiry form, and the contact column and bottom line of the Footer.',
        fields: ['email', 'phone_e164', 'instagram_handle', 'location'],
        photos: [{ field: 'contact' }],
        highlight: '.bw-c-list',
      },
    ],
  },
  footer: {
    where: 'The Footer at the very bottom of every page.',
    blocks: [
      {
        key: 'footer',
        title: 'Footer',
        where: 'The company name in the bottom line and the Services column.',
        fields: ['company_name', 'service_labels'],
        highlight: '.bw-footer',
      },
    ],
  },
})

// Fields that the stored documents still hold but the website no longer
// shows, so no part lists them (they are kept as they are): the Home cards
// gave their place to the highlights (W5, 2026-12-24).
export const websiteRetiredFields = Object.freeze({ home: Object.freeze(['cards']) })

// The sections in the order visitors meet them, with the Projects section
// and the Build Journey in their place. Those two have no fields here:
// their content lives in each project's Website tab in Project Management.
export const websiteOverviewOrder = Object.freeze(['home', 'about', 'services', 'materials', 'process', 'projects', 'journey', 'reviews', 'contact', 'footer'])

// The entries of that list that are fed by Project Management.
export const websiteProjectFedTabs = Object.freeze({ projects: 'Projects', journey: 'Build Journey' })

// The part of each public section its Overview card shows.
export const overviewFocus = Object.freeze({
  home: '.bw-hero',
  about: '.bw-about-grid',
  services: '.bw-mosaic',
  materials: '.bw-mat-grid',
  process: '.bw-proc-grid',
  reviews: '#reviews',
  contact: '.bw-c-grid',
  footer: '.bw-footer',
})

// Short notes kept beside a field: only where the same value is typed in
// more than one place, where a format must be followed, or where the
// current design does not show the field (the small label above a section
// is the word in the top bar).
const notShown = 'Not shown in the current design'
export const fieldNotes = Object.freeze({
  home: { hero_kicker: notShown, hero_facts: 'Only the first shows · also typed in About and Contact', hero_side: notShown },
  about: { label: notShown, motto: 'The Footer tagline is fixed in the code', badge_value: 'Year also in Home', badge_text: 'Location also in Home and Contact', core_values_title: notShown },
  services: { label: notShown, products: 'Names also in the Footer' },
  materials: { label: notShown },
  process: { label: notShown },
  reviews: { label: notShown, intro: notShown },
  contact: { phone_e164: 'Like +639054528100', instagram_handle: 'Without the @', location: 'Also in Home and the About badge' },
  footer: { service_labels: 'One per line · typed separately from the Services tiles' },
})

// Where one entry of a list sits in the public section. Hidden entries are
// not shown to visitors, so the place counts only the shown ones; a hidden
// entry (and a list without places of its own) points at its part.
const entryPlaces = {
  home: { highlights: (n) => `.bw-trio [data-t="${n}"]` },
  about: {
    story: (n) => `.bw-story > :nth-child(${n})`,
    core_values: (n) => `.bw-values > :nth-child(${n})`,
    values: (n) => `.bw-values > :nth-child(${n})`,
  },
  services: { products: (n) => `.bw-tile-${n}` },
  materials: { categories: (n) => `.bw-spec > :nth-child(${n})`, swatches: (n) => `.bw-swatches > :nth-child(${n})` },
  process: { steps: (n) => `.bw-steps > :nth-child(${n})` },
  // One row: the video reviews first (figures), then the shown reviews,
  // then the shown mentions.
  reviews: { mentions: (n) => `.bw-rev-row > :nth-child(${n} of .mn27)`, reviews: (n) => `.bw-rev-row > :nth-child(${n} of blockquote:not(.mn27))` },
}

export function entryHighlight(section, fieldKey, index, items = []) {
  const place = entryPlaces[section]?.[fieldKey]
  const fallback = sectionBlocks(section).find((block) => block.fields.includes(fieldKey))?.highlight ?? null
  if (!place || items[index]?.hidden === true) return fallback
  const shown = items.slice(0, index).filter((item) => item?.hidden !== true).length
  return place(shown + 1)
}

// Where one photo spot (or the video) sits in the public section.
const spotPlaces = {
  home_video: () => '.bw-hero',
  home_slides: () => '.bw-hero',
  home_cards: (index) => `.bw-trio [data-t="${index + 1}"]`,
  about: (index) => ['.bw-stack-main', '.bw-values > :nth-child(1)', '.bw-values > :nth-child(2)', '.bw-team-photo'][index],
  services: (index) => `.bw-tile-${index + 1}`,
  services_other: (index) => `.bw-tile-other .sa27:nth-child(${index + 1})`,
  materials: (index) => `.bw-swatches > :nth-child(${index + 1})`,
  process: () => '.bw-pcard',
  process_video: () => '.bw-proc-grid',
  // The Reviews photo lies behind the whole section, faded.
  reviews: () => '#reviews',
  contact: () => '.bw-contact',
}

export function spotHighlight(field, index) {
  return spotPlaces[field]?.(index) ?? null
}

// Where one video review sits in the public section.
export function clipHighlight(index) {
  return `.bw-rev-row > :nth-child(${index + 1} of figure)`
}

// The part of a section that edits a list of video reviews, if any.
export function clipsBlock(section, field) {
  return sectionBlocks(section).find((block) => block.clips === field) ?? null
}

// The part of a section that edits a set of pictures (the team event) or
// the years of the Year in review, if any (W8).
export function galleryBlock(section, field) {
  return sectionBlocks(section).find((block) => block.gallery === field) ?? null
}
export function yearsBlock(section, field) {
  return sectionBlocks(section).find((block) => block.years === field) ?? null
}

export const projectsSectionWhere = 'The “Projects” section: the projects an administrator has published, each with its own page.'

// Words on the website that are fixed in its code and cannot be changed on
// this page (said plainly, so nobody looks for them here).
export const websiteFixedText = 'The menu, the heading and texts of the Projects section, the heading, introduction and inquiry form of the Contact section, the Footer’s tagline and its “Explore” links, and small link words such as “Explore” and “Inquire”.'

export function sectionBlocks(section) {
  return websiteSectionGuide[section]?.blocks ?? []
}

export function firstBlockKey(section) {
  return sectionBlocks(section)[0]?.key ?? null
}

// The block a field (or a path such as "cards.1.title") belongs to.
export function blockOfField(section, path) {
  const key = String(path).split('.')[0]
  return sectionBlocks(section).find((block) => block.fields.includes(key))?.key ?? null
}

// The block a photo spot belongs to.
export function blockOfSpot(section, field, index) {
  return sectionBlocks(section).find((block) => (block.photos ?? [])
    .some((photo) => photo.field === field && (!photo.spots || photo.spots.includes(index))))?.key ?? null
}

// The photo list paired with a list field of the section, if any.
export function pairedPhotoField(section, fieldKey) {
  return websiteSectionGuide[section]?.listPhotos?.[fieldKey] ?? null
}

// The list of pictures that belongs to one entry of a list: the further
// pictures of a tile's photo, or the pictures of a material group; null
// where there is none.
export function entryMoreField(section, listKey, index) {
  const photo = pairedPhotoField(section, listKey)
  if (photo) return morePhotosFieldOf(photo, index)
  return websiteSectionGuide[section]?.listMore?.[listKey]?.(index) ?? null
}

// The list paired with a photo list, if any (the other way round).
export function pairedListField(section, photoField) {
  const pairs = Object.entries(websiteSectionGuide[section]?.listPhotos ?? {})
  return pairs.find(([, photos]) => photos === photoField)?.[0] ?? null
}

// The photo spots a block shows on their own: those that no list of the
// block shows entry by entry.
export function blockPhotoStrip(section, block) {
  const paired = new Set(block.fields.map((key) => pairedPhotoField(section, key)).filter(Boolean))
  return (block.photos ?? []).filter((photo) => !paired.has(photo.field))
}

// How many spots a photo list has (fixed by the rules).
export function spotCount(field) {
  return websitePageSpecs.photos.fields[field]?.[1] ?? 0
}

// How many spots of a photo list are in use where that depends on the
// content: the further services have one spot per name. `content` holds
// the documents by key (the Services text is the one that counts here).
export function spotLimitsOf(content) {
  const names = content?.services?.other_services
  return { services_other: Array.isArray(names) ? Math.min(names.length, spotCount('services_other')) : 0 }
}

// The photo spots of a block one by one: [{ field, index }]. `limits`
// (see spotLimitsOf) shortens a list whose spots follow the content.
export function blockSpots(section, block, limits = {}) {
  return blockPhotoStrip(section, block).flatMap((photo) => {
    const count = limits[photo.field] ?? spotCount(photo.field)
    return (photo.spots ?? Array.from({ length: count }, (_, index) => index)).map((index) => ({ field: photo.field, index }))
  })
}

// How a text field looks on its part's card: a small label, the heading,
// the accent after it, a button, a list of short lines or plain text.
export function textRole(fieldKey) {
  if (/^cta_(primary|secondary|button)$|^link_label$/.test(fieldKey)) return 'button'
  if (/accent$/.test(fieldKey)) return 'accent'
  if (/(^|_)label$|kicker|script/.test(fieldKey)) return 'kicker'
  if (/(^|_)(heading|title)$|^company_name$/.test(fieldKey)) return 'heading'
  return 'text'
}

// What a photo spot (or the video spot) shows: 'uploaded', 'sample' (the
// photo the layout ships with; `hasSample` says whether the spot has one)
// or 'empty'.
export function spotStatus(field, item, hasSample) {
  if (isVideoField(field)) return item?.video ? 'uploaded' : 'empty'
  if (item?.image) return 'uploaded'
  return hasSample ? 'sample' : 'empty'
}

// Counts of a section's photo spots in a Photos document: how many show a
// sample photo or nothing (both need a real photo before launch), and
// whether a video is set (Home and Process each have a video spot).
// `hasSample(field, index)` says whether a spot ships with a photo;
// `limits` as in blockSpots. Further pictures of a tile are not spots:
// they are not counted here.
export function sectionPhotoCounts(section, photos, hasSample, limits = {}) {
  const counts = { photos: 0, sample: 0, empty: 0, video: false }
  for (const field of websiteSectionPhotoFields[section] ?? []) {
    if (isVideoField(field)) {
      counts.video = spotStatus(field, photos?.[field]?.[0]) === 'uploaded'
      continue
    }
    for (let index = 0; index < (limits[field] ?? spotCount(field)); index += 1) {
      counts.photos += 1
      const status = spotStatus(field, photos?.[field]?.[index], hasSample(field, index))
      if (status !== 'uploaded') counts[status] += 1
    }
  }
  return counts
}

// Two stored values are the same when they hold the same data; the order
// of the keys of an entry is never a difference (the database keeps its
// own order).
function stable(value) {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]))
  }
  return value
}

export function sameContent(a, b) {
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b))
}

// The text a list entry is known by (its title or name).
export function entryTitle(docKey, fieldKey, item) {
  const field = websiteDocuments[docKey]?.fields.find((entry) => entry.key === fieldKey)
  const first = field?.fields?.find((sub) => ['text', 'paragraph', 'multiline'].includes(sub.input))
  const value = first ? String(item?.[first.key] ?? '').replace(/\s+/g, ' ').trim() : ''
  return value.length > 48 ? `${value.slice(0, 47)}…` : value
}

// A short line of an entry under its title (its description or quote).
export function entrySnippet(docKey, fieldKey, item, max = 90) {
  const field = websiteDocuments[docKey]?.fields.find((entry) => entry.key === fieldKey)
  const texts = (field?.fields ?? []).filter((sub) => ['text', 'paragraph', 'multiline', 'lines'].includes(sub.input))
  const second = texts[1]
  if (!second) return ''
  const raw = item?.[second.key]
  const lines = Array.isArray(raw) ? raw : String(raw ?? '').split(/\r?\n/)
  const value = lines.map((line) => line.trim()).filter(Boolean).join(' · ').replace(/\s+/g, ' ')
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}
