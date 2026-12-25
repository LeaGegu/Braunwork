// The rules of the pages of their own (2026-12-25): one page per service
// (/services/<name>), one per further service that has more to show than
// its one photo (also /services/<name>, W6), one per material group
// (/materials/<name>) and the team page (/about/team). Nothing here needs a browser, so it is tested
// on its own (detailPages.test.js).
//
// How photos are shown on the public website (the photo rules):
//   - A tile on the home page is a small frame of a fixed shape: it crops
//     its photo, keeping the part chosen in Website Management ("Part to
//     keep in view"). A wide photo gets a wide tile, an upright or square
//     one an upright tile, so a tile never cuts away half of a photo.
//   - A page of its own never crops: every photo keeps its own shape,
//     wide or upright, and is only made smaller to fit (at most about the
//     height of the window).
//   - The full-screen view shows the whole photo (as before).
//   - A photo's description from Website Management is its caption,
//     under the photo, on the pages of their own and full screen.

// The address part of a title: "Official / Store Installations" →
// "official-store-installations", "Hardware & Accessories" →
// "hardware-and-accessories".
export function slugOf(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

// One address part per title, in order, all different: an empty title
// gets "item-<n>", a repeated one "-2", "-3" after it.
export function slugsOf(titles) {
  const taken = new Set()
  return titles.map((title, index) => {
    const base = slugOf(title) || `item-${index + 1}`
    let slug = base
    for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`
    taken.add(slug)
    return slug
  })
}

// The further services (the names listed after the six services): their
// address parts come after the six services' in one list, so every address
// is different and a service's address never changes when a further service
// gets a page.
export function furtherSlugs(productTitles, names) {
  const titles = Array.isArray(productTitles) ? productTitles : []
  return slugsOf([...titles, ...(Array.isArray(names) ? names : [])]).slice(titles.length)
}

// A further service has a page of its own once it has a description or
// further pictures (W6). Its one photo alone is on the home page already;
// a page with nothing more would be empty.
export function furtherHasPage(description, furtherPictures) {
  return (typeof description === 'string' && description.trim() !== '') || (Number.isInteger(furtherPictures) && furtherPictures > 0)
}

export const servicePath = (slug) => `/services/${slug}`
export const materialPath = (slug) => `/materials/${slug}`
export const teamPath = '/about/team'

// "1 photograph", "8 photographs" (the words on the pages are English).
export function countText(count, word) {
  const number = Number.isInteger(count) && count >= 0 ? count : 0
  return `${number} ${word}${number === 1 ? '' : 's'}`
}

// The shape of a photo from its size: 'wide', 'tall' or 'square' (within
// 12 %), or null while the size is unknown.
// The home page's service tiles: a frame has the height of its photo's
// shape (upright 4:5, square 1:1, wide 4:3; in widths of the column). In a
// grid of `columns`, a tile under a shorter one is pulled up by the room
// that tile leaves empty in its row, so no hole opens under a wide photo.
// Returns, per tile, how far (in column widths) it is pulled up; the style
// sheet reads it as --pull3 (three columns) and --pull2 (two). A photo whose
// shape is not known yet counts as upright, so nothing moves until it is.
const tileFrames = { wide: 0.75, square: 1, tall: 1.25 }
export function tilePulls(shapes, columns) {
  const frames = shapes.map((shape) => tileFrames[shape] ?? tileFrames.tall)
  const pulls = frames.map(() => 0)
  if (!Number.isInteger(columns) || columns < 2) return pulls
  for (let start = 0; start + columns < frames.length; start += columns) {
    const row = frames.slice(start, start + columns).map((frame, offset) => frame - pulls[start + offset])
    const height = Math.max(...row)
    row.forEach((own, offset) => {
      const below = start + offset + columns
      if (below < frames.length) pulls[below] = Math.round((height - own) * 10000) / 10000
    })
  }
  return pulls
}

// The letters of a title's longest word. A page's big title is made small
// enough for that word to fit its column whole (the style sheet reads it as
// --lw), so a long word like "Entertainment" is never broken in two.
export function longestWord(text) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean)
  return Math.max(1, ...words.map((word) => [...word].length))
}

export function photoShape(width, height) {
  if (!(width > 0) || !(height > 0)) return null
  const ratio = width / height
  if (ratio >= 1.12) return 'wide'
  if (ratio <= 1 / 1.12) return 'tall'
  return 'square'
}

// Where each picture of a page's sheet of photos goes. A wide photo has a
// row of its own, set to the left or right in turn; upright and square
// photos go in pairs, the second a little lower; one left over stands on
// its own. Returns one { kind: 'wide' | 'pair-a' | 'pair-b' | 'solo',
// side: 'l' | 'r' } per photo, in order. An unknown shape counts as
// square.
export function sheetLayout(shapes) {
  const placed = []
  let turn = 0
  for (let index = 0; index < shapes.length;) {
    const side = turn % 2 === 0 ? 'l' : 'r'
    const shape = shapes[index] ?? 'square'
    const next = index + 1 < shapes.length ? (shapes[index + 1] ?? 'square') : null
    if (shape === 'wide') {
      placed.push({ kind: 'wide', side })
      index += 1
    } else if (next && next !== 'wide') {
      placed.push({ kind: 'pair-a', side }, { kind: 'pair-b', side })
      index += 2
    } else {
      placed.push({ kind: 'solo', side })
      index += 1
    }
    turn += 1
  }
  return placed
}

// Which published projects a service page lists. The projects only have
// broad categories, so the words of a project's public title and summary
// decide; a service whose title matches none of these topics lists none.
// The list is text only (a project's cover may show another room).
const projectTopics = [
  { service: /kitchen/i, project: /\bkitchen/i },
  { service: /closet|wardrobe/i, project: /\b(closet|wardrobe)/i },
  { service: /vanit/i, project: /\bvanit/i },
  { service: /entertainment|media|\btv\b/i, project: /\b(media (wall|console|unit)|entertainment|tv (wall|cabinet|console))/i },
  { service: /counter/i, project: /\b(stone top|stone island|countertop|quartz|solid surface)/i },
  { service: /store|office|official|commercial|shop/i, category: 'commercial_installation' },
]

export function relatedProjects(serviceTitle, projects, limit = 6) {
  const topic = projectTopics.find((entry) => entry.service.test(String(serviceTitle ?? '')))
  if (!topic || !Array.isArray(projects)) return []
  return projects
    .filter((project) => (topic.category
      ? project.category === topic.category
      : topic.project.test(`${project.title ?? ''} ${project.summary ?? ''}`)))
    .slice(0, limit)
}
