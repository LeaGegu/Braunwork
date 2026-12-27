import assert from 'node:assert/strict'
import test from 'node:test'
import {
  changedProjectFields,
  describeProjectDates,
  describeProjectError,
  describeProjectListEmpty,
  emptyProjectForm,
  formatProjectDate,
  isProjectFormDirty,
  listAfterStar,
  listHasStars,
  localToday,
  pageCount,
  photoFileProblem,
  planStatusChange,
  projectChangesFromForm,
  projectFromForm,
  projectStar,
  projectSummaryTiles,
  projectToForm,
  starProblem,
  starSavedText,
  tileChosen,
  tileFilters,
} from './projects.js'

const stored = {
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Corner house',
  project_type: 'renovation',
  location: 'Dasmariñas',
  status: 'ongoing',
  start_date: '2026-05-10',
  expected_completion_date: null,
  actual_completion_date: null,
  description: 'Kitchen\nand closets',
  internal_notes: '',
  updated_at: '2026-12-14T03:00:00.123456+00:00',
  photos: [],
}

test('form: a stored project fills the form; empty dates are empty text', () => {
  const form = projectToForm(stored)
  assert.equal(form.name, 'Corner house')
  assert.equal(form.expected_completion_date, '')
  assert.deepEqual(Object.keys(form), Object.keys(emptyProjectForm()))
})

test('form: an untouched form has no changes; spaces and line-break styles do not count', () => {
  const form = projectToForm(stored)
  assert.deepEqual(changedProjectFields(form, stored), [])
  assert.equal(isProjectFormDirty(form, stored), false)
  assert.deepEqual(changedProjectFields({ ...form, name: ' Corner house ', description: 'Kitchen\r\nand closets' }, stored), [])
  assert.deepEqual(changedProjectFields({ ...form, status: 'on_hold', expected_completion_date: '2026-09-01' }, stored), ['status', 'expected_completion_date'])
  assert.equal(isProjectFormDirty(emptyProjectForm(), null), false)
  assert.equal(isProjectFormDirty({ ...emptyProjectForm(), name: 'x' }, null), true)
})

test('form: a new project is sent cleaned; an edit sends only what changed', () => {
  const made = projectFromForm({ ...emptyProjectForm(), name: ' New ', project_type: 'other' })
  assert.deepEqual(made.errors, {})
  assert.equal(made.project.name, 'New')
  assert.equal(made.project.start_date, null)
  assert.ok(projectFromForm(emptyProjectForm()).errors.name)

  const edit = projectChangesFromForm({ ...projectToForm(stored), location: '', actual_completion_date: '2026-08-01' }, stored)
  assert.deepEqual(edit, { changes: { location: '', actual_completion_date: '2026-08-01' }, errors: {} })
  const cleared = projectChangesFromForm({ ...projectToForm({ ...stored, expected_completion_date: '2026-09-01' }), expected_completion_date: '' }, { ...stored, expected_completion_date: '2026-09-01' })
  assert.deepEqual(cleared.changes, { expected_completion_date: null })
  assert.ok(projectChangesFromForm({ ...projectToForm(stored), actual_completion_date: '2026-01-01' }, stored).errors.actual_completion_date)
})

test('dates are shown as plain calendar dates', () => {
  assert.equal(formatProjectDate('2026-12-04'), 'Dec 4, 2026')
  assert.equal(formatProjectDate(null), '')
  assert.equal(describeProjectDates(stored), 'Started May 10, 2026')
  assert.equal(describeProjectDates({ ...stored, expected_completion_date: '2026-09-01' }), 'May 10, 2026 – Sep 1, 2026 (expected)')
  assert.equal(describeProjectDates({ ...stored, actual_completion_date: '2026-08-20' }), 'May 10, 2026 – Aug 20, 2026')
  assert.equal(describeProjectDates({ start_date: null, expected_completion_date: '2026-09-01' }), 'Expected Sep 1, 2026')
  assert.equal(describeProjectDates({}), 'No dates yet')
  assert.equal(localToday(new Date(2026, 0, 5, 23, 59)), '2026-01-05')
})

test('summary row: all, active, completed; Cancelled only when there is one; a dash while unknown', () => {
  const look = (tiles) => tiles.map((tile) => [tile.key, tile.label, tile.count])
  const summary = { total: 7, planning: 1, ongoing: 2, on_hold: 0, completed: 3, cancelled: 1 }
  assert.deepEqual(look(projectSummaryTiles(summary)), [
    ['', 'All projects', 7],
    ['active', 'Active', 3],
    ['completed', 'Completed', 3],
    ['cancelled', 'Cancelled', 1],
  ])
  const none = { total: 55, planning: 1, ongoing: 0, on_hold: 0, completed: 54, cancelled: 0 }
  assert.deepEqual(look(projectSummaryTiles(none)), [['', 'All projects', 55], ['active', 'Active', 1], ['completed', 'Completed', 54]])
  // A filter the row has no button for still shows as chosen.
  assert.deepEqual(look(projectSummaryTiles(none, { status: 'cancelled' })).at(-1), ['cancelled', 'Cancelled', 0])
  assert.deepEqual(look(projectSummaryTiles(none, { status: 'on_hold' })).map((tile) => tile[0]), ['', 'active', 'on_hold', 'completed'])
  assert.deepEqual(projectSummaryTiles(null).map((tile) => tile.count), [null, null, null])
  assert.equal(projectSummaryTiles({ total: 2, planning: 1, completed: 1 })[1].count, null)
})

test('status change: Completed fills in today when no completion date is set', () => {
  const done = planStatusChange(stored, 'completed', '2026-12-14')
  assert.deepEqual(done.changes, { status: 'completed', actual_completion_date: '2026-12-14' })
  assert.match(done.note, /Dec 14, 2026/)
  assert.equal(done.title, 'Mark this project as Completed?')
  // An existing completion date is kept; a project starting later gets none.
  assert.deepEqual(planStatusChange({ ...stored, actual_completion_date: '2026-08-01' }, 'completed', '2026-12-14').changes, { status: 'completed' })
  assert.deepEqual(planStatusChange({ ...stored, start_date: '2027-01-01' }, 'completed', '2026-12-14').changes, { status: 'completed' })
  const reopened = planStatusChange({ ...stored, status: 'completed', actual_completion_date: '2026-08-01' }, 'ongoing', '2026-12-14')
  assert.deepEqual(reopened.changes, { status: 'ongoing' })
  assert.match(reopened.note, /stays as it is/)
  assert.match(planStatusChange(stored, 'cancelled').note, /stays in the list/)
  assert.equal(planStatusChange(stored, 'on_hold').note, '')
})

test('photo files are checked before upload', () => {
  assert.equal(photoFileProblem({ type: 'image/jpeg', size: 5000 }), '')
  assert.equal(photoFileProblem({ type: 'image/webp', size: 15 * 1024 * 1024 }), '')
  assert.match(photoFileProblem({ type: 'application/pdf', size: 5000 }), /JPEG, PNG or WebP/)
  assert.match(photoFileProblem({ type: 'image/gif', size: 5000 }), /JPEG, PNG or WebP/)
  assert.match(photoFileProblem({ type: 'image/png', size: 15 * 1024 * 1024 + 1 }), /15 MB/)
  assert.match(photoFileProblem({ type: 'image/png', size: 0 }), /empty/)
})

test('list: empty texts, page count and error texts', () => {
  assert.equal(describeProjectListEmpty({ search: '', status: '', type: '' }).title, 'No projects yet')
  assert.equal(describeProjectListEmpty({ search: 'x', status: '', type: '' }).title, 'No projects match')
  assert.equal(describeProjectListEmpty({ search: '', status: '', type: '', featured: true }).title, 'No featured projects')
  assert.equal(describeProjectListEmpty({ search: 'x', status: '', type: '', featured: true }).title, 'No projects match')
  assert.equal(pageCount(0, 20), 0)
  assert.equal(pageCount(20, 20), 1)
  assert.equal(pageCount(21, 20), 2)
  assert.equal(describeProjectError({ status: 403, name: 'ProjectsApiError', message: 'x' }), 'You do not have permission to do this.')
  assert.equal(describeProjectError({ status: 409, name: 'ProjectsApiError', message: 'Changed.' }), 'Changed.')
  assert.equal(describeProjectError(new TypeError('Failed to fetch'), 'Fallback.'), 'Fallback.')
})

// --- Featured projects: the star beside a project ---

test('summary row: Featured is shown while a project is featured, or while the list is filtered by it', () => {
  const base = { total: 55, planning: 1, ongoing: 0, on_hold: 0, completed: 54, cancelled: 0 }
  const keys = (tiles) => tiles.map((tile) => tile.key)
  assert.deepEqual(keys(projectSummaryTiles({ ...base, featured: 0 })), ['', 'active', 'completed'])
  assert.deepEqual(keys(projectSummaryTiles({ ...base, featured: null })), ['', 'active', 'completed'])
  assert.deepEqual(keys(projectSummaryTiles(base, { featured: true })), ['', 'active', 'completed'])
  const tiles = projectSummaryTiles({ ...base, featured: 3 })
  assert.deepEqual(keys(tiles), ['', 'active', 'completed', 'featured'])
  assert.deepEqual([tiles.at(-1).label, tiles.at(-1).count, tiles.at(-1).featured], ['Featured', 3, true])
  assert.deepEqual(keys(projectSummaryTiles({ ...base, featured: 0 }, { featured: true })), ['', 'active', 'completed', 'featured'])
})

test('summary row: Featured and a status are not combined; exactly one button shows as chosen', () => {
  const tiles = projectSummaryTiles({ total: 3, planning: 1, ongoing: 0, on_hold: 0, completed: 2, cancelled: 0, featured: 2 })
  const [all, active, completed, featured] = tiles
  const start = { search: 'x', status: '', type: 'renovation', sort: 'name', featured: false }
  const onFeatured = tileFilters({ ...start, status: 'completed' }, featured)
  assert.deepEqual(onFeatured, { search: 'x', status: '', type: 'renovation', sort: 'name', featured: true })
  assert.deepEqual(tileFilters(onFeatured, completed), { ...start, status: 'completed' })
  assert.deepEqual(tileFilters(onFeatured, all), start)
  const chosen = (filters) => tiles.filter((tile) => tileChosen(filters, tile)).map((tile) => tile.key)
  assert.deepEqual(chosen(start), [''])
  assert.deepEqual(chosen({ ...start, status: 'active' }), ['active'])
  assert.deepEqual(chosen(onFeatured), ['featured'])
  assert.equal(tileChosen({}, active), false)
})

const info = { count: 2, limit: 6 }
const house = { id: 'h', name: 'House', on_website: true, featured_place: 2 }
const shop = { id: 's', name: 'Shop', on_website: true, featured_place: null }
const draft = { id: 'd', name: 'Draft', on_website: false, featured_place: null }

test('star: only a project that is on the website has one; an administrator gets a button', () => {
  assert.equal(projectStar(draft, info, true), null)
  assert.equal(projectStar(house, null, true), null)
  assert.equal(projectStar({ id: 'x', name: 'Old answer' }, info, true), null)
  const on = projectStar(house, info, true)
  assert.deepEqual([on.featured, on.place, on.canToggle, on.label], [true, 2, true, 'Take the star off House'])
  assert.match(on.title, /place 2 of 2/)
  const off = projectStar(shop, info, true)
  assert.deepEqual([off.featured, off.place, off.canToggle, off.label], [false, null, true, 'Feature Shop on the website'])
})

test('star: everyone else sees a mark on a featured project and nothing else', () => {
  assert.deepEqual(projectStar(house, info, false), { featured: true, place: 2, canToggle: false, label: 'Featured on the website, place 2 of 2' })
  assert.equal(projectStar(shop, info, false), null)
  assert.equal(listHasStars({ items: [shop, draft], featured: info }, false), false)
  assert.equal(listHasStars({ items: [shop, house], featured: info }, false), true)
  assert.equal(listHasStars({ items: [shop, draft], featured: info }, true), true)
  assert.equal(listHasStars({ items: [draft], featured: info }, true), false)
  assert.equal(listHasStars({ items: [house], featured: null }, true), false)
  assert.equal(listHasStars({ items: [] }, true), false)
})

test('star: a seventh project is told why; a featured one can always lose its star', () => {
  const full = { count: 6, limit: 6 }
  assert.equal(starProblem(shop, full), '6 projects are featured already. Take the star off one of them first.')
  assert.equal(starProblem(house, full), '')
  assert.equal(starProblem(shop, info), '')
  assert.equal(starProblem(shop, null), '')
})

test('star: the list shows what the server saved without loading again', () => {
  const first = { id: 'f', name: 'First', on_website: true, featured_place: 1 }
  const list = { items: [first, house, shop, draft], total: 4, page_size: 20, featured: info }
  const added = listAfterStar(list, 's', { featured: true, place: 3, count: 3 })
  assert.deepEqual(added.items.map((project) => project.featured_place), [1, 2, 3, null])
  assert.deepEqual(added.featured, { count: 3, limit: 6 })
  assert.equal(added.total, 4)
  // Taking the first star off moves the later ones up.
  const removed = listAfterStar(added, 'f', { featured: false, place: null, count: 2 })
  assert.deepEqual(removed.items.map((project) => project.featured_place), [null, 1, 2, null])
  assert.deepEqual(removed.featured, { count: 2, limit: 6 })
  assert.equal(removed.items.length, 4)
  // In the list of featured projects only, the project leaves the list.
  const only = listAfterStar({ ...added, items: [first, house, { ...shop, featured_place: 3 }], total: 3 }, 'h', { featured: false, place: null, count: 2 }, { onlyFeatured: true })
  assert.deepEqual(only.items.map((project) => [project.id, project.featured_place]), [['f', 1], ['s', 2]])
  assert.equal(only.total, 2)
  // A project that is not in the list, or a list without stars: unchanged.
  assert.equal(listAfterStar(list, 'zz', { featured: true, place: 3, count: 3 }), list)
  const plain = { items: [house], total: 1, featured: null }
  assert.equal(listAfterStar(plain, 'h', { featured: false, place: null, count: 0 }), plain)
  // The list handed in is never changed itself.
  assert.deepEqual(list.items.map((project) => project.featured_place), [1, 2, null, null])
})

test('star: what the page says after saving', () => {
  assert.equal(starSavedText(shop, { featured: true, place: 3, count: 3 }), '\u201cShop\u201d is featured on the website now (3 of 3).')
  assert.equal(starSavedText(house, { featured: false, place: null, count: 1 }), '\u201cHouse\u201d is no longer featured.')
})
