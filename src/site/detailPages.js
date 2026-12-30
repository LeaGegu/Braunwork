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
// The Year in review (W8), and one year's chapter on it.
export const yearsPath = '/about/year-in-review'
export const yearAnchor = (year) => `y${year}`

// "1 photograph", "8 photographs" (the words on the pages are English).
export function countText(count, word) {
  const number = Number.isInteger(count) && count >= 0 ? count : 0
  return `${number} ${word}${number === 1 ? '' : 's'}`
}

// The letters of a title's longest word. A page's big title is made small
// enough for that word to fit its column whole (the style sheet reads it as
// --lw), so a long word like "Entertainment" is never broken in two.
export function longestWord(text) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean)
  return Math.max(1, ...words.map((word) => [...word].length))
}

// How a page of its own lays out its photos (owner, 2026-12-25: clean,
// level and premium, no pictures set here and there). The photos keep the
// order given in Website Management and are grouped into rows that fill the
// column exactly: the photos of a row share one height, so each keeps its
// whole shape and both edges of the sheet line up. All rows are chosen
// together, the last one too, so their heights stay close to `target` and
// no row is a stretched leftover; `max` photos at most per row. A photo
// that would be narrower than `narrow` pixels beside others (its caption
// squeezed into a sliver) costs a row so much that it stands alone or
// beside a photo of its own kind instead. A ratio (width / height) that is
// unknown counts as 1. Returns one { items: [index, …], height } per row,
// top to bottom.
export function photoRows(ratios, width, { target, gap = 0, max = 3, narrow = 0 } = {}) {
  const count = Array.isArray(ratios) ? ratios.length : 0
  if (!count || !(width > 0) || !(target > 0) || !(max >= 1)) return []
  const shape = ratios.map((ratio) => (Number.isFinite(ratio) && ratio > 0 ? ratio : 1))
  const best = [0]
  const start = [0]
  for (let end = 1; end <= count; end += 1) {
    best[end] = Infinity
    let sum = 0
    for (let size = 1; size <= max && size <= end; size += 1) {
      sum += shape[end - size]
      const height = (width - gap * (size - 1)) / sum
      let cost = best[end - size] + ((height - target) / target) ** 2
      if (size > 1) for (let index = end - size; index < end; index += 1) if (shape[index] * height < narrow) cost += 2
      if (cost < best[end] - 1e-12) {
        best[end] = cost
        start[end] = end - size
      }
    }
  }
  const placed = []
  for (let end = count; end > 0; end = start[end]) {
    const items = []
    for (let index = start[end]; index < end; index += 1) items.push(index)
    const sum = items.reduce((total, index) => total + shape[index], 0)
    placed.unshift({ items, height: Math.round(((width - gap * (items.length - 1)) / sum) * 10) / 10 })
  }
  return placed
}

// The row rule for a column `width` pixels wide: about three photos of
// ordinary shape per row on a wide screen, two on a tablet, and on a phone
// one, or two upright ones side by side.
export function rowRule(width) {
  if (width >= 900) return { target: width / 2.9, gap: 16, max: 3, narrow: width * 0.15 }
  if (width >= 600) return { target: width / 2.1, gap: 14, max: 3, narrow: width * 0.22 }
  return { target: width / 1.45, gap: 8, max: 2, narrow: width * 0.4 }
}

// The row rule of a large set (the team event's pictures, W8): smaller
// photos, so many of them stay a sheet and not a long road: about three
// landscape photos per row on a wide screen and on a tablet, two on a
// phone. Under them only their numbers stand (the descriptions show full
// screen), so no photo is too narrow for its caption.
export function denseRowRule(width) {
  if (width >= 900) return { target: width / 4.4, gap: 14, max: 4, narrow: 0 }
  if (width >= 600) return { target: width / 4.2, gap: 12, max: 3, narrow: 0 }
  return { target: width / 2.9, gap: 8, max: 2, narrow: 0 }
}

// Which of the next service's first photos (their shapes, width / height)
// its band shows in one level row, in their order: always the first, then
// each later one that keeps the row at least `low` × its width high, up to
// `most` (so the photos stay large; a photo that would make the row low is
// passed over for a later one). If none fits, the first two while they
// stay at least `least` × the width high; one photo only when there is
// one, or two would be a thin strip.
export function lookPick(ratios, width, { gap = 16, low = 0.36, least = 0.25, most = 3 } = {}) {
  const shapes = ratios
    .map((ratio, index) => ({ ratio, index }))
    .filter(({ ratio }) => Number.isFinite(ratio) && ratio > 0)
  if (!shapes.length) return []
  if (shapes.length === 1 || !(width > 0)) return [shapes[0].index]
  const height = (list) => (width - gap * (list.length - 1)) / list.reduce((total, shape) => total + shape.ratio, 0)
  const picked = [shapes[0]]
  for (const shape of shapes.slice(1)) {
    if (picked.length >= most) break
    if (height([...picked, shape]) >= width * low) picked.push(shape)
  }
  if (picked.length === 1 && height(shapes.slice(0, 2)) >= width * least) picked.push(shapes[1])
  return picked.map((shape) => shape.index)
}

// The columns of a set of picture cards, so each card stays large: three
// for up to three cards, four for four, three for five or six (two rows),
// else two rows as even as they can be, at most seven to a row.
export function cardColumns(count) {
  if (!(count > 0)) return 0
  if (count === 4) return 4
  if (count <= 6) return 3
  return Math.min(Math.ceil(count / 2), 7)
}
