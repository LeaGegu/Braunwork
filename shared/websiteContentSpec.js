// Content rules for the Website Management page documents (W2): Home, About,
// Services, Materials, Process, Reviews and Photos. Contact and Footer (W1)
// keep their own rules.
//
// One description, used three times: the admin form checks it, the backend
// checks it, and the database checks it (the W2 migration embeds this same
// JSON; a test compares the two). Field types:
//   ['s', min, max]                      one line of text
//   ['t', min, max]                      text that may contain line breaks
//   ['b']                                true or false
//   ['l', minItems, maxItems, min, max]  list of one-line texts
//   ['o', minItems, maxItems, {fields}]  list of items; fields are s, t, b, l, i or c
//   ['i']                                a photo: '' (the website's built-in
//                                        photo) or the ID of an uploaded photo
//   ['c', [words]]                       one of a fixed list of words
// Lengths count characters. Text has no spaces (or line breaks) at either
// end and never contains control characters or the characters < and >.
//
// `optional` lists fields that were added after a document's first rules
// went into the database (W3, 2026-12-15). A stored document may lack them:
// content written before they existed stays valid, and whoever reads it
// uses the website's built-in value for a missing one. When present, an
// optional field is checked like any other. The further pictures of the
// services and materials (2026-12-24) are optional fields of Photos too.
//
// A rule may also grow later (W6, 2026-12-25: a service's further pictures
// went from 7 to 15): a list may then hold more entries, and a size limit
// may be larger (W8, 2026-12-30: the Photos document again). Content that
// passed the earlier rule passes the new one.

// One photo spot of the layout. image '' keeps the built-in photo (with its
// own description and framing); alt describes an uploaded photo for people
// who cannot see it (empty for a purely decorative background); focus says
// which part of an uploaded photo stays visible when the spot crops it.
export const websitePhotoFocus = Object.freeze(['center', 'top', 'bottom', 'left', 'right'])
const photoSpot = Object.freeze({ image: ['i'], alt: ['s', 0, 160], focus: ['c', websitePhotoFocus] })
// A video spot of the layout: behind the Home headline (home_video) and,
// since W5 (2026-12-24), behind Process (process_video). video '' means no
// video: the section's photos show. Otherwise the ID of an uploaded video
// (same form as a photo ID); alt describes it, caption is the short line
// next to the pause button.
const videoSpot = Object.freeze({ video: ['i'], alt: ['s', 0, 160], caption: ['s', 0, 60] })

// Further pictures (2026-12-24). A service tile and a material close-up
// each keep their one fixed spot (the first picture) and may have more:
// services_more_1 belongs to the first service tile, materials_more_3 to
// the third close-up, and so on. Every entry there is an uploaded photo
// (an entry without one is not shown). services_other has one spot per
// further service, by its place in the list of names of the Services text.
// A service may have 15 further pictures since W6 (2026-12-25; 7 before).
export const websiteMorePhotos = Object.freeze({
  services: Object.freeze({ tiles: 6, max: 15 }),
  materials: Object.freeze({ tiles: 6, max: 3 }),
})
export const websiteOtherServiceSpots = 8
export const websiteMorePhotosField = (section, index) => `${section}_more_${index + 1}`
const morePhotoFields = Object.freeze(Object.fromEntries(Object.entries(websiteMorePhotos)
  .flatMap(([section, { tiles, max }]) => Array.from(
    { length: tiles },
    (_, index) => [websiteMorePhotosField(section, index), ['o', 0, max, photoSpot]],
  ))))

// W5 (2026-12-24). The About page's team frame keeps its fixed spot (the
// fourth About photo, the first picture) and may have up to 7 more
// (about_team_more). The first screen's highlights 2 to 4 can be chosen
// (home.highlights): each is a published project, by its public address,
// or a service tile, by its place ('1' to '6'). Fewer than three, or one
// that is no longer on the website, are filled in by the website itself.
export const websiteTeamMorePhotos = 7
export const websiteHighlightKinds = Object.freeze(['project', 'service'])
export const websiteHighlightLimit = 3
const highlight = Object.freeze({ kind: ['c', websiteHighlightKinds], ref: ['s', 1, 80] })

// W6 (2026-12-25). Pictures of a whole material group (materials_group_1
// belongs to the first group of the Materials text, by its place), for
// groups such as Hardware & Accessories that have no close-up; further
// pictures of a further service (services_other_more_2 follows the photo
// spot services_other[1], the second further service); and a short
// description of each further service (services.other_descriptions, by
// place, '' for none). With a description or further pictures a further
// service gets a page of its own on the website.
export const websiteGroupPhotos = Object.freeze({ groups: 6, max: 6 })
export const websiteOtherServiceMore = 5
export const websiteOtherDescriptionMax = 300
export const websiteGroupPhotosField = (index) => `materials_group_${index + 1}`
export const websiteOtherServiceMoreField = (index) => `services_other_more_${index + 1}`
const groupPhotoFields = Object.freeze(Object.fromEntries(Array.from(
  { length: websiteGroupPhotos.groups },
  (_, index) => [websiteGroupPhotosField(index), ['o', 0, websiteGroupPhotos.max, photoSpot]],
)))
const otherServiceMoreFields = Object.freeze(Object.fromEntries(Array.from(
  { length: websiteOtherServiceSpots },
  (_, index) => [websiteOtherServiceMoreField(index), ['o', 0, websiteOtherServiceMore, photoSpot]],
)))

// W7 (2026-12-28). Video reviews of the Reviews section (reviews_videos):
// a client speaking on camera, played with its sound once a visitor opens
// it. video is the ID of an uploaded video (an entry without one is not
// shown); name says who speaks, detail is one short line under the name
// (a role or a project, '' for none), quote one line said in the video
// ('' for none).
export const websiteReviewVideos = 6
const reviewVideo = Object.freeze({
  video: ['i'], name: ['s', 1, 80], detail: ['s', 0, 80], quote: ['s', 0, 240],
})

// W8 (2026-12-30). A team event on the team's page (about.team_event_title
// and team_event_text name and describe it, '' for none; its pictures are
// photos.about_team_event, each an uploaded photo), and the years in review
// (photos.year_recaps): per year its four digits, the company's message
// ('' for none) and the ID of an uploaded recap video ('' for none). A year
// with neither a message nor a video is not shown. The Photos document may
// be larger for them.
export const websiteTeamEventPhotos = 100
export const websiteYearRecaps = 12
const yearRecap = Object.freeze({ year: ['s', 4, 4], text: ['t', 0, 600], video: ['i'] })

export const websitePageSpecs = Object.freeze({
  home: {
    maxBytes: 8192,
    fields: {
      hero_script: ['s', 0, 40],
      hero_kicker: ['s', 1, 80],
      hero_title: ['s', 1, 80],
      hero_title_accent: ['s', 0, 80],
      hero_lead: ['s', 1, 400],
      cta_primary: ['s', 1, 40],
      cta_secondary: ['s', 1, 40],
      hero_facts: ['l', 1, 4, 1, 60],
      hero_side: ['s', 0, 60],
      slides: ['o', 4, 4, { caption: ['s', 1, 60] }],
      cards: ['o', 3, 3, { label: ['s', 1, 40], title: ['s', 1, 60], description: ['s', 1, 200] }],
      highlights: ['o', 0, websiteHighlightLimit, highlight],
    },
    optional: ['highlights'],
  },
  about: {
    maxBytes: 16384,
    fields: {
      label: ['s', 1, 60],
      heading: ['s', 1, 80],
      heading_accent: ['s', 0, 80],
      motto: ['s', 0, 120],
      intro: ['l', 1, 3, 1, 500],
      story: ['o', 1, 5, { marker: ['s', 1, 20], title: ['s', 1, 80], description: ['s', 1, 500] }],
      badge_label: ['s', 1, 30],
      badge_value: ['s', 1, 20],
      badge_text: ['s', 1, 60],
      vision_label: ['s', 1, 60],
      vision_title: ['s', 1, 60],
      vision_text: ['s', 1, 500],
      mission_label: ['s', 1, 60],
      mission_title: ['s', 1, 60],
      mission_text: ['s', 1, 500],
      // The older, simple form of the core values (one text each). Shown
      // only while core_values below is empty.
      values: ['o', 2, 6, { title: ['s', 1, 60], description: ['s', 1, 300] }],
      team_label: ['s', 1, 60],
      team_title: ['s', 1, 60],
      team_text: ['s', 1, 400],
      // Core values with one text for the internal team and one for
      // external stakeholders (visitors switch between the two).
      core_values_label: ['s', 0, 60],
      core_values_title: ['s', 0, 80],
      core_values: ['o', 0, 6, { title: ['s', 1, 60], internal: ['s', 1, 400], external: ['s', 1, 400] }],
      team_event_title: ['s', 0, 80],
      team_event_text: ['t', 0, 500],
    },
    optional: ['core_values_label', 'core_values_title', 'core_values', 'team_event_title', 'team_event_text'],
  },
  services: {
    maxBytes: 8192,
    fields: {
      label: ['s', 1, 60],
      heading: ['s', 1, 80],
      heading_accent: ['s', 0, 80],
      intro: ['s', 1, 500],
      link_label: ['s', 1, 40],
      products: ['o', 6, 6, { title: ['s', 1, 60], description: ['s', 1, 200] }],
      other_label: ['s', 1, 40],
      other_services: ['l', 1, 8, 1, 60],
      cta_label: ['s', 1, 60],
      cta_title: ['s', 1, 80],
      cta_button: ['s', 1, 40],
      other_descriptions: ['l', websiteOtherServiceSpots, websiteOtherServiceSpots, 0, websiteOtherDescriptionMax],
    },
    optional: ['other_descriptions'],
  },
  materials: {
    maxBytes: 8192,
    fields: {
      label: ['s', 1, 60],
      heading: ['s', 1, 80],
      heading_accent: ['s', 0, 80],
      intro: ['s', 1, 500],
      categories: ['o', 1, 6, { title: ['s', 1, 60], items: ['l', 1, 8, 1, 120] }],
      swatches: ['o', 6, 6, { name: ['s', 1, 40], note: ['s', 1, 40] }],
    },
  },
  process: {
    maxBytes: 8192,
    fields: {
      label: ['s', 1, 60],
      heading: ['s', 1, 80],
      heading_accent: ['s', 0, 80],
      intro: ['s', 1, 500],
      steps: ['o', 2, 6, { title: ['s', 1, 60], description: ['s', 1, 400] }],
    },
  },
  reviews: {
    maxBytes: 65536,
    fields: {
      label: ['s', 1, 60],
      heading: ['s', 1, 80],
      heading_accent: ['s', 0, 80],
      intro: ['s', 1, 500],
      reviews: ['o', 0, 30, { author: ['s', 1, 80], quote: ['t', 1, 1500], hidden: ['b'] }],
      mentions_label: ['s', 1, 60],
      mentions: ['o', 0, 12, { author: ['s', 1, 80], quote: ['t', 1, 1500], hidden: ['b'] }],
    },
  },
  // The fixed photo spots of the layout, section by section (their number
  // and order belong to the layout; see src/data/sitePhotoSpots.js).
  photos: {
    maxBytes: 98304,
    fields: {
      home_slides: ['o', 4, 4, photoSpot],
      home_cards: ['o', 3, 3, photoSpot],
      about: ['o', 4, 4, photoSpot],
      services: ['o', 6, 6, photoSpot],
      materials: ['o', 6, 6, photoSpot],
      process: ['o', 1, 1, photoSpot],
      reviews: ['o', 1, 1, photoSpot],
      contact: ['o', 1, 1, photoSpot],
      home_video: ['o', 1, 1, videoSpot],
      ...morePhotoFields,
      services_other: ['o', websiteOtherServiceSpots, websiteOtherServiceSpots, photoSpot],
      process_video: ['o', 1, 1, videoSpot],
      about_team_more: ['o', 0, websiteTeamMorePhotos, photoSpot],
      ...groupPhotoFields,
      ...otherServiceMoreFields,
      reviews_videos: ['o', 0, websiteReviewVideos, reviewVideo],
      about_team_event: ['o', 0, websiteTeamEventPhotos, photoSpot],
      year_recaps: ['o', 0, websiteYearRecaps, yearRecap],
    },
    optional: [
      'home_video', ...Object.keys(morePhotoFields), 'services_other', 'process_video', 'about_team_more',
      ...Object.keys(groupPhotoFields), ...Object.keys(otherServiceMoreFields), 'reviews_videos',
      'about_team_event', 'year_recaps',
    ],
  },
})

export const websitePageKeys = Object.freeze(Object.keys(websitePageSpecs))

export function websitePageFields(docKey) {
  const spec = Object.hasOwn(websitePageSpecs, docKey) ? websitePageSpecs[docKey] : null
  return spec ? Object.keys(spec.fields).sort() : null
}

// The fields of a document that stored content may lack (see `optional`).
export function websiteOptionalFields(docKey, specs = websitePageSpecs) {
  const spec = Object.hasOwn(specs, docKey) ? specs[docKey] : null
  return spec ? [...(spec.optional ?? [])] : []
}

// [[:cntrl:]<>] in the database.
const forbiddenCharacters = /[\p{Cc}<>]/u
// Half of a character pair on its own: JSON the database cannot store.
// The ID of an uploaded photo (lower-case UUID), as the backend issues it.
const photoIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export function isWebsitePhotoId(value) {
  return typeof value === 'string' && photoIdPattern.test(value)
}
const brokenPair = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function characterLength(value) {
  return [...value].length
}

// The same rule as the database: null when the text is fine, otherwise a
// short reason code.
export function textProblem(value, [type, min, max]) {
  if (typeof value !== 'string') return 'type'
  const multiline = type === 't'
  const edge = multiline ? /^[ \n]|[ \n]$/ : /^ | $/
  if (edge.test(value)) return 'edge'
  if (forbiddenCharacters.test(multiline ? value.replaceAll('\n', '') : value) || brokenPair.test(value)) return 'characters'
  const length = characterLength(value)
  if (length < min) return length === 0 ? 'required' : 'short'
  if (length > max) return 'long'
  return null
}

function copyValue(value, rule) {
  const type = rule[0]
  if (type === 's' || type === 't') {
    return textProblem(value, rule) === null ? value : undefined
  }
  if (type === 'b') {
    return typeof value === 'boolean' ? value : undefined
  }
  if (type === 'i') {
    return value === '' || isWebsitePhotoId(value) ? value : undefined
  }
  if (type === 'c') {
    return typeof value === 'string' && rule[1].includes(value) ? value : undefined
  }
  if (type === 'l') {
    const [, minItems, maxItems, min, max] = rule
    if (!Array.isArray(value) || value.length < minItems || value.length > maxItems) return undefined
    return value.every((item) => textProblem(item, ['s', min, max]) === null) ? [...value] : undefined
  }
  if (type === 'o') {
    const [, minItems, maxItems, fields] = rule
    if (!Array.isArray(value) || value.length < minItems || value.length > maxItems) return undefined
    const items = value.map((item) => copyRecord(item, fields))
    return items.every((item) => item !== null) ? items : undefined
  }
  return undefined
}

function copyRecord(record, fields) {
  if (!isRecord(record)) return null
  const expected = Object.keys(fields)
  const actual = Object.keys(record)
  if (actual.length !== expected.length || !expected.every((key) => Object.hasOwn(record, key))) {
    return null
  }
  const copy = {}
  for (const key of expected) {
    const value = copyValue(record[key], fields[key])
    if (value === undefined) return null
    copy[key] = value
  }
  return copy
}

function utf8Length(text) {
  return new TextEncoder().encode(text).length
}

// Length in bytes of the text PostgreSQL prints for a jsonb value (it puts a
// space after every colon and comma), which is what the database limits.
export function jsonbTextLength(value) {
  if (Array.isArray(value)) {
    return 2 + value.reduce((sum, item) => sum + jsonbTextLength(item), 0) + 2 * Math.max(0, value.length - 1)
  }
  if (isRecord(value)) {
    const keys = Object.keys(value)
    return 2 + keys.reduce((sum, key) => sum + utf8Length(JSON.stringify(key)) + 2 + jsonbTextLength(value[key]), 0) +
      2 * Math.max(0, keys.length - 1)
  }
  return utf8Length(JSON.stringify(value))
}

// Returns a clean copy (keys in the spec's order), or null when the database
// would reject the content. An optional field that the content lacks stays
// out of the copy. `specs` is only given by the tools that check an older
// state of the rules.
export function validateWebsitePageContent(docKey, content, specs = websitePageSpecs) {
  const spec = Object.hasOwn(specs, docKey) ? specs[docKey] : null
  if (!spec) return null
  let fields = spec.fields
  const left = isRecord(content) ? (spec.optional ?? []).filter((key) => !Object.hasOwn(content, key)) : []
  if (left.length > 0) {
    fields = Object.fromEntries(Object.entries(spec.fields).filter(([key]) => !left.includes(key)))
  }
  const copy = copyRecord(content, fields)
  if (copy === null) return null
  return jsonbTextLength(copy) <= spec.maxBytes ? copy : null
}
