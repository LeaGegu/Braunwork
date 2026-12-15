// How the Website page is organised: for every section of the public
// website, the parts ("blocks") a visitor sees, in page order, with the
// fields and photo spots that belong to each part. Names and notes only:
// the rules of every field stay in shared/websiteContentSpec.js and the
// field labels in websiteManagement.js. Nothing here changes what is
// stored.
//
// A block:
//   key, title     the part's name in the form
//   where          one line: where visitors see it
//   fields         the section's own fields shown in this part
//   photos         photo spots of this part: { field, spots? } (spots =
//                  the positions within that photo list; all when left out)
//   highlight      a CSS selector in the public section, outlined in the
//                  live picture while the part is open
//
// `listPhotos` pairs a list with a photo list entry by entry (tile 3 and
// its photo), so each entry shows its own photo.

export const websiteSectionGuide = Object.freeze({
  home: {
    where: 'The top of the website: the first thing visitors see.',
    blocks: [
      {
        key: 'hero',
        title: 'Hero — top of the page',
        where: 'The big heading, the introduction, the two buttons and the background video.',
        fields: ['hero_script', 'hero_kicker', 'hero_title', 'hero_title_accent', 'hero_lead', 'cta_primary', 'cta_secondary', 'hero_facts', 'hero_side'],
        photos: [{ field: 'home_video' }],
        highlight: '.bw-hero-content',
      },
      {
        key: 'slides',
        title: 'Large photos behind the hero',
        where: 'The four large photos behind the big heading, with their captions.',
        fields: ['slides'],
        photos: [{ field: 'home_slides' }],
        highlight: '.bw-hero',
      },
      {
        key: 'cards',
        title: 'Three cards under the hero',
        where: 'The three cards just below the top of the page. They lead to the Services section.',
        fields: ['cards'],
        photos: [{ field: 'home_cards' }],
        highlight: '.bw-trio',
      },
    ],
    listPhotos: { slides: 'home_slides', cards: 'home_cards' },
  },
  about: {
    where: 'The “About” section: the company story, Vision and Mission, the core values and the team.',
    blocks: [
      {
        key: 'opening',
        title: 'Heading, introduction and story',
        where: 'The start of the About section, next to the two photos.',
        fields: ['label', 'heading', 'heading_accent', 'motto', 'intro', 'story'],
        highlight: '.bw-about-grid > :not(.bw-stack)',
      },
      {
        key: 'photos',
        title: 'Two photos and the badge',
        where: 'The two photos at the start of the About section, with the small badge on them.',
        fields: ['badge_label', 'badge_value', 'badge_text'],
        photos: [{ field: 'about', spots: [0, 1] }],
        highlight: '.bw-stack',
      },
      {
        key: 'vision',
        title: 'Vision and Mission',
        where: 'The two cards below the story.',
        fields: ['vision_label', 'vision_title', 'vision_text', 'mission_label', 'mission_title', 'mission_text'],
        photos: [{ field: 'about', spots: [2] }],
        highlight: '.bw-vm',
      },
      {
        key: 'values',
        title: 'Core values (C.A.R.E.)',
        where: 'The core values below Vision and Mission, each with its two small buttons.',
        fields: ['core_values_label', 'core_values_title', 'core_values', 'values'],
        highlight: '.bw-values-block',
      },
      {
        key: 'team',
        title: 'Team',
        where: 'The end of the About section: the team text and the team photo.',
        fields: ['team_label', 'team_title', 'team_text'],
        photos: [{ field: 'about', spots: [3] }],
        highlight: '.bw-team',
      },
    ],
  },
  services: {
    where: 'The dark “Services” section: six service tiles, the other services and a call to action.',
    blocks: [
      {
        key: 'opening',
        title: 'Heading and introduction',
        where: 'The start of the Services section.',
        fields: ['label', 'heading', 'heading_accent', 'intro', 'link_label'],
        highlight: '#services .bw-head',
      },
      {
        key: 'tiles',
        title: 'Service tiles',
        where: 'The six tiles with photos.',
        fields: ['products'],
        photos: [{ field: 'services' }],
        highlight: '.bw-mosaic',
      },
      {
        key: 'other',
        title: 'Other services',
        where: 'The plain tile after the six photo tiles.',
        fields: ['other_label', 'other_services'],
        highlight: '.bw-tile-other',
      },
      {
        key: 'cta',
        title: 'Call to action',
        where: 'The band at the end of the Services section, with a button to Contact.',
        fields: ['cta_label', 'cta_title', 'cta_button'],
        highlight: '.bw-cta-band',
      },
    ],
    listPhotos: { products: 'services' },
  },
  materials: {
    where: 'The “Materials & Specifications” section, shown right after Services (it has no menu item of its own).',
    blocks: [
      {
        key: 'opening',
        title: 'Heading and introduction',
        where: 'The start of the Materials section.',
        fields: ['label', 'heading', 'heading_accent', 'intro'],
        highlight: '#materials .bw-head',
      },
      {
        key: 'groups',
        title: 'Material groups',
        where: 'The list of materials on the left.',
        fields: ['categories'],
        highlight: '.bw-spec',
      },
      {
        key: 'swatches',
        title: 'Swatches',
        where: 'The six small sample squares on the right.',
        fields: ['swatches'],
        photos: [{ field: 'materials' }],
        highlight: '.bw-swatches',
      },
    ],
    listPhotos: { swatches: 'materials' },
  },
  process: {
    where: 'The “Our process” section: a dark card with the heading and the numbered steps.',
    blocks: [
      {
        key: 'opening',
        title: 'Heading and introduction',
        where: 'The dark card on the left, with its photo.',
        fields: ['label', 'heading', 'heading_accent', 'intro'],
        photos: [{ field: 'process' }],
        highlight: '.bw-pcard',
      },
      {
        key: 'steps',
        title: 'Steps',
        where: 'The numbered steps on the right. The numbers are added automatically.',
        fields: ['steps'],
        highlight: '.bw-steps',
      },
    ],
  },
  reviews: {
    where: 'The “Reviews” section: client reviews, one at a time, and notable mentions.',
    blocks: [
      {
        key: 'opening',
        title: 'Heading and introduction',
        where: 'The start of the Reviews section.',
        fields: ['label', 'heading', 'heading_accent', 'intro'],
        highlight: '.bw-rev-grid > :first-child',
      },
      {
        key: 'reviews',
        title: 'Client reviews',
        where: 'The review card next to the photo. Visitors page through the reviews.',
        fields: ['reviews'],
        photos: [{ field: 'reviews' }],
        highlight: '.bw-rev-art',
      },
      {
        key: 'mentions',
        title: 'Notable mentions',
        where: 'The row of short mentions at the end of the section.',
        fields: ['mentions_label', 'mentions'],
        highlight: '.bw-mentions',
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

// The sections in the order visitors meet them, with the Projects section
// in its place. Projects has no fields here: its content lives in each
// project's Website tab in Project Management.
export const websiteOverviewOrder = Object.freeze(['home', 'about', 'services', 'materials', 'process', 'projects', 'reviews', 'contact', 'footer'])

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

// The photo spots a block shows as small pictures in its text part: those
// that no list of the block shows entry by entry.
export function blockPhotoStrip(section, block) {
  const paired = new Set(block.fields.map((key) => pairedPhotoField(section, key)).filter(Boolean))
  return (block.photos ?? []).filter((photo) => !paired.has(photo.field))
}
