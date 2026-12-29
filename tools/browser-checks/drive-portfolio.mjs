// Drives a project's Website tab (admin) and the public Portfolio in headless
// Edge against mock-api.mjs: prepare, save a draft, preview, publish, look at
// the public site, change, publish again, unpublish; and who may do what.
// Usage: node tools/browser-checks/drive-portfolio.mjs <baseUrlOn> <baseUrlOff> <baseUrlOlder> [outDir]
// (normally started by run.mjs). All base URLs must be http://127.0.0.1:<port>.
// Fake API and fake projects only: this checks the pages, not the real
// backend, database or storage (see tools/projects-sql/ for those).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { OUT_DIR, PORTS, browserArgs, browserPath, profileDir, requireLocalUrl } from './config.mjs'

const ON = requireLocalUrl(process.argv[2], 'baseUrlOn')
const OFF = requireLocalUrl(process.argv[3], 'baseUrlOff')
// A database without the public side of projects (Projects on, Portfolio off).
const OLDER = requireLocalUrl(process.argv[4], 'baseUrlOlder')
const OUT = path.resolve(process.argv[5] ?? path.join(OUT_DIR, 'portfolio'))
fs.mkdirSync(OUT, { recursive: true })
const DEBUG_PORT = PORTS.debugPortfolio
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const edge = spawn(browserPath(), browserArgs(DEBUG_PORT, profileDir('portfolio')), { stdio: 'ignore' })

async function getJson(url) {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(url); if (r.ok) return await r.json() } catch { /* not ready yet */ } await sleep(250) }
  throw new Error('DevTools endpoint did not respond')
}
let ws; let nextId = 1; const pending = new Map(); const problems = []; const results = []
// Messages the browser prints for an answer the check itself provokes
// (a 404 for a private photo, a refused save).
const expectedNoise = /Failed to load resource: the server responded with a status of (400|401|403|404|409|503)/
const send = (method, params = {}) => { const id = nextId++; ws.send(JSON.stringify({ id, method, params })); return new Promise((resolve, reject) => pending.set(id, { resolve, reject })) }
const js = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result.value
}
function check(name, ok, detail = '') { results.push({ name, ok: Boolean(ok), detail: typeof detail === 'string' ? detail : JSON.stringify(detail) }) }
async function waitFor(expression, timeout = 6000) {
  const end = Date.now() + timeout
  while (Date.now() < end) { if (await js(`Boolean(${expression})`)) return true; await sleep(100) }
  return false
}
// A viewer's top bar: its colour (the first non-transparent one from the bar
// up), the "Close" text colour and their contrast ratio (WCAG).
const viewerBar = (dialog) => `(() => {
  const rgb = (c) => (c.match(/[\\d.]+/g) || []).map(Number)
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const bar = document.querySelector(${JSON.stringify(dialog + ' .tb19')})
  const close = document.querySelector(${JSON.stringify(dialog + ' .cl19')})
  let el = bar; let bg = [0, 0, 0, 0]
  while (el) { const c = rgb(getComputedStyle(el).backgroundColor); if (c.length === 3 || c[3] > 0) { bg = c; break } el = el.parentElement }
  const fg = rgb(getComputedStyle(close).color)
  const a = lum(bg) + 0.05; const b = lum(fg) + 0.05
  return { bg: bg.join(','), fg: fg.join(','), bgLight: Math.round(lum(bg) * 1000) / 1000, ratio: Math.round((Math.max(a, b) / Math.min(a, b)) * 10) / 10 }
})()`
const q = (value) => JSON.stringify(value)
const text = (sel) => js(`(document.querySelector(${q(sel)})?.textContent ?? '').replace(/\\s+/g, ' ').trim()`)
const bodyText = () => js('document.body.textContent')
const has = async (snippet) => (await bodyText()).includes(snippet)
const waitText = (snippet, timeout) => waitFor(`document.body.textContent.includes(${q(snippet)})`, timeout)
const clickButton = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)} && !x.disabled && !x.closest('dialog:not([open])')); if (!b) return false; b.click(); return true })()`)
const clickDialog = (label) => js(`(() => { const b = [...document.querySelectorAll('dialog[open] button')].find((x) => x.textContent.trim() === ${q(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
const buttonState = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)} && !x.closest('dialog:not([open])')); return b ? (b.disabled ? 'disabled' : 'enabled') : 'missing' })()`)
const control = (label) => `(() => { const l = [...document.querySelectorAll('label')].find((x) => x.textContent.trim().startsWith(${q(label)})); return l ? (l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input, select, textarea')) : null })()`
const setField = (label, value) => js(`(() => { const el = ${control(label)}; if (!el) return false; const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true })()`)
const fieldValue = (label) => js(`${control(label)}?.value ?? null`)
const fieldDisabled = (label) => js(`${control(label)}?.disabled ?? null`)
const chooseFiles = (files) => js(`(async () => {
  const input = document.querySelector('#project-photo-files')
  const data = new DataTransfer()
  for (const [name, shade] of ${q(files)}) {
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480
    const c = canvas.getContext('2d'); c.fillStyle = shade; c.fillRect(0, 0, 640, 480); c.fillStyle = '#e9dfd0'; c.fillRect(80, 60, 300, 200)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    data.items.add(new File([blob], name, { type: 'image/jpeg' }))
  }
  input.files = data.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  return true
})()`)
async function shot(name) {
  const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(s.data, 'base64'))
}
const noOverflow = () => js('document.documentElement.scrollWidth <= document.documentElement.clientWidth')
const desktop = () => send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
const phone = () => send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true })
// A phone has no mouse: with touch on, the page's "is there a mouse" question answers no.
const touch = (on) => send('Emulation.setTouchEmulationEnabled', on ? { enabled: true, maxTouchPoints: 5 } : { enabled: false })
const mouseTo = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
const mouseClick = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}
const open = async (url) => { await send('Page.navigate', { url }); await sleep(300); await waitFor(`document.readyState === 'complete'`) }
// What a visitor (no login) gets from an address: status and body.
// (Asked of the server itself, not of the browser's own copy.)
const visitor = (base, pathname) => js(`fetch(${q(base + pathname)}, { cache: 'no-store' }).then(async (r) => ({ status: r.status, type: r.headers.get('content-type') ?? '', body: (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : null }))`)
const state = (base, name) => js(`fetch(${q(`${base}/__test/project-state?name=`)} + encodeURIComponent(${q(name)})).then((r) => r.json())`)

async function login(base, email) {
  await send('Page.navigate', { url: `${base}/admin/login` })
  await waitFor(`document.querySelector('#admin-email')`)
  const set = (sel, value) => js(`(() => { const el = document.querySelector(${q(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await set('#admin-email', email)
  await set('#admin-password', 'not-a-real-password')
  await js(`document.querySelector('button[type=submit]').click()`)
  // The menu comes a moment after the address changes ("Checking your session…" first).
  await waitFor(`location.pathname === '/admin' && document.querySelector('a.adm-nav-link')`)
}
const PROJECT = 'Sample closet build'
const openProject = async (name = PROJECT) => {
  await js(`[...document.querySelectorAll('a')].find((a) => a.textContent.includes('Project Management')).click()`)
  await waitFor(`location.pathname === '/admin/projects'`)
  await waitFor(`[...document.querySelectorAll('.adm-p-row .nm b')].some((b) => b.textContent === ${q(name)})`)
  await js(`[...document.querySelectorAll('.adm-p-row')].find((r) => r.querySelector('.nm b').textContent === ${q(name)}).click()`)
  await waitFor(`document.querySelector('.adm-p-head h1')?.textContent === ${q(name)}`)
}
const tab = (name) => `[...document.querySelectorAll('[role=tab]')].find((b) => b.textContent.trim().startsWith(${q(name)}))`
const tabText = (name) => js(`${tab(name)}?.textContent.trim() ?? null`)
const clickTab = (name) => js(`(() => { const b = ${tab(name)}; if (!b) return false; b.click(); return true })()`)
const openWebsiteTab = async () => {
  await waitFor(tab('Website'))
  await clickTab('Website')
  return waitFor(`document.querySelector('.adm-ps-state')`)
}
const openProjectTab = async () => { await clickTab('Project'); return waitFor(`document.querySelector('#project-photos-heading')`) }
const websiteState = () => text('.adm-ps-state')
const tick = (index) => js(`(() => { const box = document.querySelectorAll('.adm-ps-photo input[type=checkbox]')[${index}]; if (!box || box.disabled) return false; box.click(); return true })()`)
const chosen = () => js(`[...document.querySelectorAll('.adm-ps-photo')].map((li) => (li.querySelector('input').checked ? (li.querySelector('.cover') ? 'cover' : 'on') : 'off'))`)
const loadedImages = (sel) => js(`[...document.querySelectorAll(${q(sel)})].filter((img) => img.complete && img.naturalWidth > 0).length`)
const scrollTo = (sel) => js(`(() => { document.querySelector(${q(sel)})?.scrollIntoView({ block: 'center' }); return true })()`)
const middleOf = (sel) => js(`(() => { const b = document.querySelector(${q(sel)}).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`)
// The film in a project's cover (2026-12-29): the tiles of the gallery, what
// the cover shows and does, and a real mouse over it.
const tilesOf = (scope = '') => js(`[...document.querySelectorAll(${q(`${scope}.bw-pf-gallery > .ph19`)})].map((b) => (b.classList.contains('bw-pf-cover') ? (b.querySelector('.bw-pf-film') ? 'cover with film' : 'cover') : 'photo'))`)
const coverFilm = (scope = '') => js(`(() => {
  const c = document.querySelector(${q(`${scope}.bw-pf-cover`)})
  const v = c.querySelector('video')
  return {
    state: c.dataset.film ?? null, fills: c.classList.contains('fill19'), videos: c.querySelectorAll('video').length,
    mark: [...c.querySelectorAll('.lb19 span')].filter((s) => s.textContent && getComputedStyle(s).display !== 'none').map((s) => s.textContent).join(' '),
    label: c.querySelector('.bw-pf-film')?.getAttribute('aria-label') ?? null,
    playing: Boolean(v && !v.paused && v.currentTime > 0), paused: v ? v.paused : null, muted: v ? v.muted : null, controls: v ? v.controls : null,
    blob: Boolean(v && v.src.startsWith('blob:')), path: v && !v.src.startsWith('blob:') ? new URL(v.src).pathname : null,
    fit: v ? getComputedStyle(v).objectFit : null, vw: v ? v.videoWidth : null, vh: v ? v.videoHeight : null,
    veil: getComputedStyle(c.querySelector('.vl19')).opacity,
  }
})()`)
const hoverCover = async (scope = '') => {
  await scrollTo(`${scope}.bw-pf-cover`)
  await sleep(400)
  const at = await middleOf(`${scope}.bw-pf-cover`)
  await mouseTo(2, 2)
  await mouseTo(at.x, at.y)
  await waitFor(`(() => { const v = document.querySelector(${q(`${scope}.bw-pf-cover video`)}); return Boolean(v && !v.paused && v.currentTime > 0.1) })()`, 8000)
  await sleep(500)
  return at
}
const fullScreenFromCover = async (scope = '') => { const at = await middleOf(`${scope}.bw-pf-cover .fs19`); await mouseClick(at.x, at.y) }

try {
  await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`)
  const page = (await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).find((t) => t.type === 'page')
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result) }
    if (msg.method === 'Runtime.exceptionThrown') problems.push(`exception: ${msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text}`)
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      const line = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300)
      if (!expectedNoise.test(line)) problems.push(`console error: ${line}`)
    }
  }
  await send('Page.enable'); await send('Runtime.enable')
  await desktop()

  // ================= Public site while nothing is published =================
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#projects .bw-soon')`)
  check('nothing published: the Projects section says "coming soon" and shows no project and no sample photo',
    (await has('Portfolio coming soon.')) && (await js(`document.querySelectorAll('#projects .pj16, #projects .bw-sample').length`)) === 0 &&
    (await js(`document.querySelectorAll('#projects a[href^="/portfolio/"]').length`)) === 0)
  const emptyList = await visitor(ON, '/api/website/projects')
  check('nothing published: the public list is empty', emptyList.status === 200 && Array.isArray(emptyList.body.data) && emptyList.body.data.length === 0, emptyList)
  await open(`${ON}/portfolio/sample-closet-build`)
  await waitText('Project not found')
  check('nothing published: a guessed project address says "not found", with the site around it',
    (await has('This project is not on our website')) && (await js(`Boolean(document.querySelector('.bw-nav')) && Boolean(document.querySelector('.bw-footer'))`)))
  await open(`${ON}/portfolio/..%2Fadmin`)
  check('a malformed project address says "not found" too', (await waitText('Project not found')) && !(await js(`Boolean(document.querySelector('#admin-email'))`)))

  // ================= Admin: prepare the public side =================
  await login(ON, 'admin@example.com')
  await openProject()
  check('project page: tabs "Project · internal" and "Website · public"', (await tabText('Project')) === 'Project · internal' && (await tabText('Website')) === 'Website · public')
  check('project page: photos are described as internal unless chosen and published', await has('internal unless chosen and published on the Website tab'))
  await openWebsiteTab()
  check('website tab: starts as "Not published", private', (await websiteState()) === 'Not published' && (await has('This project is private.')))
  check('website tab: takes over the name, the type and the completion year',
    (await fieldValue('Public title')) === PROJECT && (await fieldValue('Category')) === 'modular_cabinetry' && (await fieldValue('Year completed')) === '2026')
  check('website tab: does NOT take over the internal description or location',
    (await fieldValue('Public description')) === '' && (await fieldValue('General location')) === '')
  check('website tab: no photos yet, so nothing can be published',
    (await has('This project has no photos yet.')) && (await buttonState('Publish')) === 'disabled' && (await has('Choose at least one photo for the website.')))
  // Clicking by script works even on a misplaced button, so look at the layout too.
  const layout = await js(`(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, h: r.height } }
    const inside = (el, parent) => { const a = box(el), b = box(parent); return a.x >= b.x - 1 && a.right <= b.right + 1 && a.y >= b.y - 1 && a.bottom <= b.bottom + 1 }
    const find = (label) => [...document.querySelectorAll('.adm-ps button')].find((x) => x.textContent.trim() === label)
    const form = document.querySelector('.adm-ps form'), aside = document.querySelector('.adm-ps .adm-aside')
    return { save: inside(find('Save draft'), form) && box(find('Save draft')).h < 70, preview: inside(find('Preview'), form) && box(find('Preview')).h < 70,
      publish: inside(find('Publish'), aside) && box(find('Publish')).h < 70, apart: box(find('Preview')).x >= box(find('Save draft')).right }
  })()`)
  check('website tab: the buttons sit in their places (Save draft and Preview under the form, Publish in the side card)',
    layout.save && layout.preview && layout.publish && layout.apart, layout)
  await shot('portfolio-1440-tab-empty')

  // Photos are added on the Project tab; none of them is public by that.
  await openProjectTab()
  await chooseFiles([['one.jpg', '#6b5847'], ['two.jpg', '#3f4a45'], ['three.jpg', '#8a6a40']])
  await waitFor(`document.querySelectorAll('.adm-p-photo').length === 3`, 10000)
  await waitText('3 photos added.')
  const before = await state(ON, PROJECT)
  const [photo1, photo2, photo3] = before.photo_ids
  const privateAnswers = await Promise.all(before.photo_ids.map((id) => visitor(ON, `/api/website/project-photos/${id}`)))
  check('uploaded project photos are not public', before.photo_ids.length === 3 && privateAnswers.every((a) => a.status === 404), privateAnswers.map((a) => a.status))

  await openWebsiteTab()
  await scrollTo('.adm-ps-photos')
  await waitFor(`document.querySelectorAll('.adm-ps-photo img').length === 3`, 10000)
  check('website tab: the project photos can be ticked; none is ticked by itself', JSON.stringify(await chosen()) === JSON.stringify(['off', 'off', 'off']), await chosen())
  await tick(0)
  await tick(2)
  check('website tab: the first ticked photo becomes the cover', JSON.stringify(await chosen()) === JSON.stringify(['cover', 'off', 'on']), await chosen())
  await js(`[...document.querySelectorAll('.adm-ps-photo')][2].querySelector('button.adm-link').click()`)
  check('website tab: another photo can be made the cover', JSON.stringify(await chosen()) === JSON.stringify(['on', 'off', 'cover']), await chosen())
  await setField('Public description', 'A walk-in closet in warm walnut.\n\nSoft lighting and full-height doors.')
  await setField('General location', 'Sample Town')

  // A year that is not a year is refused on the page; nothing is saved.
  await setField('Year completed', '20x6')
  await clickButton('Save draft')
  await waitText('Check the marked fields.')
  check('save: a wrong year is refused with a message; nothing saved', (await has('Enter a year between 1900 and 2100')) && (await state(ON, PROJECT)).website.draft === null)
  await setField('Year completed', '2026')

  // Leaving with unsaved changes asks first.
  await clickTab('Project')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('unsaved changes: leaving the tab asks first', (await text('dialog[open]')).includes('Leave without saving?'))
  await clickDialog('Cancel')
  await sleep(200)
  check('unsaved changes: staying keeps what was typed', (await fieldValue('General location')) === 'Sample Town' && (await has('You have changes that are not saved yet.')))

  await clickButton('Save draft')
  await waitText('Draft saved. Nothing is public yet.')
  check('save draft: status "Draft · not published"; the tab shows "Draft"', (await websiteState()) === 'Draft · not published' && (await tabText('Website')) === 'Website · publicDraft')
  check('save draft: the Save button rests until something changes', (await buttonState('Save draft')) === 'disabled')
  const drafted = await state(ON, PROJECT)
  check('save draft: stored as a draft only', drafted.website.draft?.content.title === PROJECT && drafted.website.published === null &&
    JSON.stringify(drafted.website.draft.content.photo_ids) === JSON.stringify([photo1, photo3]) && drafted.website.draft.content.cover_photo_id === photo3, drafted.website)
  const draftList = await visitor(ON, '/api/website/projects')
  const draftPage = await visitor(ON, '/api/website/projects/sample-closet-build')
  const draftPhoto = await visitor(ON, `/api/website/project-photos/${photo3}`)
  check('a draft is not public: not in the list, no page, no photo',
    draftList.body.data.length === 0 && draftPage.status === 404 && draftPhoto.status === 404, [draftList.body.data.length, draftPage.status, draftPhoto.status])

  // ---- Preview: the real page layout, from what is on screen ----
  await clickButton('Preview')
  await waitFor(`document.querySelector('dialog.adm-ps-preview[open] .bw-pf-title')`)
  await waitFor(`document.querySelectorAll('dialog.adm-ps-preview[open] img').length === 2`, 8000)
  check('preview: title, facts, description and the chosen photos, cover first',
    (await text('dialog.adm-ps-preview[open] .bw-pf-title')) === PROJECT &&
    (await text('dialog.adm-ps-preview[open] .bw-pf-facts')).includes('Sample Town') && (await text('dialog.adm-ps-preview[open] .bw-pf-facts')).includes('2026') &&
    (await js(`document.querySelectorAll('dialog.adm-ps-preview[open] .bw-pf-text > h2, dialog.adm-ps-preview[open] .bw-pf-text > p').length`)) === 2 &&
    (await js(`[...document.querySelectorAll('dialog.adm-ps-preview[open] .bw-pf-gallery .ph19')].map((b) => b.classList.contains('bw-pf-cover')).join()`)) === 'true,false')
  check('preview: says clearly that it is not public', (await text('dialog.adm-ps-preview[open] .bar')).includes('It is not public.'))
  await shot('portfolio-1440-preview')
  await clickDialog('Close preview')
  await sleep(200)

  // ---- The draft is still there after leaving and coming back ----
  await clickButton('All projects')
  await waitFor(`location.pathname === '/admin/projects'`)
  await openProject()
  await openWebsiteTab()
  check('persistence: the saved draft comes back from the server',
    (await fieldValue('General location')) === 'Sample Town' && (await fieldValue('Public description')).includes('warm walnut') &&
    JSON.stringify(await chosen()) === JSON.stringify(['on', 'off', 'cover']) && (await websiteState()) === 'Draft · not published')

  // ---- Publish ----
  check('publish: possible now', (await buttonState('Publish')) === 'enabled' && !(await has('Before this can be published')))
  await clickButton('Publish')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('publish: asks first and says what becomes public',
    (await text('dialog[open]')).includes('Publish this project on the website?') && (await text('dialog[open]')).includes('2 gallery photos') &&
    (await text('dialog[open]')).includes('Notes, dates and the other photos stay internal.'))
  await clickDialog('Cancel')
  await sleep(200)
  check('publish: cancelling publishes nothing', (await state(ON, PROJECT)).website.published === null)
  await clickButton('Publish')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Publish')
  await waitText('Published. The project is on the public website now.')
  check('publish: status "Published", with the public address', (await websiteState()) === 'Published' && (await has('/portfolio/sample-closet-build')) && (await tabText('Website')) === 'Website · publicPublished')
  check('publish: nothing left to publish until the draft changes', (await buttonState('Publish changes')) === 'disabled' && (await buttonState('Unpublish')) === 'enabled')
  await shot('portfolio-1440-tab-published')

  const list1 = await visitor(ON, '/api/website/projects')
  const page1 = await visitor(ON, '/api/website/projects/sample-closet-build')
  check('public list: the project with its public fields only',
    list1.body.data.length === 1 && JSON.stringify(Object.keys(list1.body.data[0]).sort()) === JSON.stringify(['category', 'category_label', 'cover_photo_id', 'journey', 'location', 'photo_count', 'slug', 'summary', 'title', 'year']) && list1.body.data[0].journey === null, list1.body.data)
  check('public page data: no internal id, notes, dates or status',
    page1.status === 200 && !JSON.stringify(page1.body).includes(before.id) && !/internal_notes|start_date|expected_completion|status|created_|updated_/.test(JSON.stringify(page1.body)) &&
    !JSON.stringify(page1.body).includes('Sample closet.'), page1.body)
  const shownPhoto = await visitor(ON, `/api/website/project-photos/${photo3}`)
  const hiddenPhoto = await visitor(ON, `/api/website/project-photos/${photo2}`)
  check('public photos: the chosen ones are served, the unchosen one is not', shownPhoto.status === 200 && shownPhoto.type.startsWith('image/') && hiddenPhoto.status === 404, [shownPhoto.status, hiddenPhoto.status])

  // A photo that is on the website cannot be removed from the project.
  await openProjectTab()
  await waitFor(`document.querySelectorAll('.adm-p-photo').length === 3`)
  const marks = await js(`[...document.querySelectorAll('.adm-p-photo')].map((li) => (li.querySelector('.adm-tag.rm') ? 'website' : li.querySelector('button.rm') ? 'remove' : 'none'))`)
  check('project tab: published photos are marked "On the website" and cannot be removed', JSON.stringify(marks) === JSON.stringify(['website', 'remove', 'website']), marks)

  // ---- A newer draft does not change what is public ----
  await openWebsiteTab()
  await setField('Public title', 'Walnut closet build')
  await clickButton('Save draft')
  await waitText('The public website still shows the published version')
  check('newer draft: status says the changes are not public yet', (await websiteState()) === 'Published · changes not published yet' && (await tabText('Website')) === 'Website · publicChanges not published')
  const still = await visitor(ON, '/api/website/projects/sample-closet-build')
  check('newer draft: visitors still get the published version', still.body.data.title === PROJECT, still.body.data.title)

  // Someone else saved the draft meanwhile: no silent overwrite.
  await js(`fetch(${q(`${ON}/__test/project-website-touch?name=`)} + encodeURIComponent(${q(PROJECT)}))`)
  await setField('General location', 'Another Town')
  await clickButton('Save draft')
  await waitText('Someone else changed the website details in the meantime.')
  check('conflict: the save is refused and a reload is offered', (await buttonState('Reload')) === 'enabled' && (await state(ON, PROJECT)).website.draft.content.location === 'Sample Town')
  await clickButton('Reload')
  await waitFor(`${control('General location')}?.value === 'Sample Town'`)
  check('conflict: after the reload the page shows what is stored', (await fieldValue('Public title')) === 'Walnut closet build')

  await clickButton('Publish changes')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('publish changes: says the public page is replaced', (await text('dialog[open]')).includes('The public page is replaced with the saved draft.'))
  await clickDialog('Publish changes')
  await waitText('Published. The project is on the public website now.')
  const updated = await visitor(ON, '/api/website/projects/sample-closet-build')
  check('publish changes: the new version is public under the same address', updated.status === 200 && updated.body.data.title === 'Walnut closet build' && (await websiteState()) === 'Published')

  // ================= Public site with a published project =================
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#projects .bw-feat-info h3')`)
  await scrollTo('#projects .pj16')
  await waitFor(`(() => { const all = [...document.querySelectorAll('#projects .pj16 img')]; return all.length === 2 && all.every((img) => img.complete && img.naturalWidth > 0) })()`, 8000)
  check('home: the Projects section shows the published project',
    (await text('#projects .bw-feat-info h3')) === 'Walnut closet build' && (await text('#projects .bw-feat-info p')).includes('Sample Town') &&
    // One project: its cover and its other chosen photo, both leading to its page.
    (await loadedImages('#projects .pj16 img')) === 2 && (await js(`document.querySelectorAll('#projects .pj16 a[href="/portfolio/sample-closet-build"]').length`)) === 2 &&
    (await text('#projects .pcnt16')) === 'One published project')
  check('home: real work carries no sample label, preview note or "coming soon"',
    !(await js(`Boolean(document.querySelector('#projects .bw-sample, #projects .bw-preview-note'))`)) && !(await has('Portfolio coming soon.')))
  check('home: one project needs no filter', (await js(`document.querySelectorAll('#projects .bw-pills').length`)) === 0)
  check('home: the rest of the page is still there', (await js(`['home', 'about', 'services', 'process', 'reviews', 'contact'].every((id) => document.getElementById(id))`)))
  await shot('portfolio-1440-home')
  await js(`[...document.querySelectorAll('#projects a')].find((a) => a.textContent.includes('View project')).click()`)
  await waitFor(`location.pathname === '/portfolio/sample-closet-build' && document.querySelector('.bw-pf-title')`)
  await waitFor(`(() => { const img = document.querySelector('.bw-pf-cover img'); return img && img.complete && img.naturalWidth > 0 })()`, 8000)
  check('project page: title, facts, description and cover',
    (await text('.bw-pf-title')) === 'Walnut closet build' && (await text('.bw-pf-facts')).includes('Modular') && (await text('.bw-pf-facts')).includes('Sample Town') &&
    (await text('.bw-pf-facts')).includes('2026') && (await js(`document.querySelectorAll('.bw-pf-text > h2, .bw-pf-text > p').length`)) === 2 && (await js('scrollY')) === 0)
  check('project page: browser title names the project', (await js('document.title')).startsWith('Walnut closet build'))
  check('project page: nothing internal on it', !(await has('Sample closet.')) && !(await has('internal')) && !(await bodyText()).includes(before.id))
  await scrollTo('.bw-pf-gallery')
  await waitFor(`(() => { const all = [...document.querySelectorAll('.bw-pf-gallery img')]; return all.length === 2 && all.every((img) => img.complete && img.naturalWidth > 0) })()`, 8000)
  check('project page: the other chosen photo, and only that', (await js(`document.querySelectorAll('.bw-pf-gallery .ph19:not(.bw-pf-cover)').length`)) === 1 &&
    !(await js(`[...document.querySelectorAll('.bw-pf img')].some((img) => img.src.includes(${q(photo2)}))`)))
  check('project page: no sideways scrolling', await noOverflow())
  await shot('portfolio-1440-project')
  await js(`document.querySelector('.bw-pf-cover').click()`)
  await waitFor(`document.querySelector('dialog.bw-pf-viewer[open] img')`)
  const firstLarge = await js(`document.querySelector('dialog.bw-pf-viewer[open] img').src`)
  await js(`document.querySelector('dialog.bw-pf-viewer[open] [aria-label="Next photo"]').click()`)
  await waitFor(`document.querySelector('dialog.bw-pf-viewer[open] .bar .ct19').textContent.replace(/\\s/g, '') === '2|2'`)
  check('project page: photos open large and can be stepped through',
    firstLarge.includes(photo3) && (await js(`document.querySelector('dialog.bw-pf-viewer[open] img').src`)).includes(photo1))
  // One fixed frame for every photo (2026-12-26), each photo whole inside it.
  const frameOf = `(() => { const f = document.querySelector('dialog.bw-pf-viewer[open] .fr19 > .mt19'); const img = f?.querySelector('img'); if (!img || !img.complete || !img.naturalWidth) return null
    const b = f.getBoundingClientRect(); const r = img.getBoundingClientRect()
    return { size: Math.round(b.width) + 'x' + Math.round(b.height), whole: Math.abs((r.width / r.height) / (img.naturalWidth / img.naturalHeight) - 1) < 0.01 && r.left > b.left && r.right < b.right && r.top > b.top && r.bottom < b.bottom } })()`
  await waitFor(`Boolean(${frameOf})`, 8000)
  const frameTwo = await js(frameOf)
  await js(`document.querySelector('dialog.bw-pf-viewer[open] [aria-label="Previous photo"]').click()`)
  await waitFor(`document.querySelector('dialog.bw-pf-viewer[open] .bar .ct19').textContent.replace(/\\s/g, '') === '1|2'`)
  await waitFor(`Boolean(${frameOf})`, 8000)
  const frameOne = await js(frameOf)
  check('project page: full screen, both photos in one frame of the same size, each whole inside it',
    frameOne && frameTwo && frameOne.size === frameTwo.size && frameOne.whole && frameTwo.whole, JSON.stringify({ frameOne, frameTwo }))
  await js(`document.querySelector('dialog.bw-pf-viewer[open] .cl19').click()`)
  await sleep(200)

  // Navigation from the project page.
  await js(`document.querySelector('.bw-pf-back').click()`)
  await waitFor(`location.pathname === '/' && location.hash === '#projects'`)
  await sleep(700)
  check('project page: "Projects" above the title returns to the Projects section', (await js('scrollY')) > 500 &&
    (await js(`Math.abs(document.getElementById('projects').getBoundingClientRect().top) < 60`)), await js(`document.getElementById('projects').getBoundingClientRect().top`))
  await open(`${ON}/portfolio/sample-closet-build`)
  await waitFor(`document.querySelector('.bw-pf-title')`)
  await js(`[...document.querySelectorAll('.bw-nav-links a')].find((b) => b.textContent.trim() === 'Contact').click()`)
  await waitFor(`location.pathname === '/' && location.hash === '#contact'`)
  await sleep(700)
  check('project page: the main menu leads back to the home page sections', (await js(`Math.abs(document.getElementById('contact').getBoundingClientRect().top) < 60`)))
  await js(`[...document.querySelectorAll('.bw-nav-links a')].find((b) => b.textContent.trim() === 'Projects').click()`)
  // (The scroll takes about a second on the long home page: wait for the landing, not for a fixed time.)
  await waitFor(`Math.abs(document.getElementById('projects').getBoundingClientRect().top) < 60`, 4000)
  await sleep(300)
  check('home: the Projects menu item still scrolls to the section', (await js(`Math.abs(document.getElementById('projects').getBoundingClientRect().top) < 60`)))

  // A failing backend: the visitor gets a clear state, never a broken page.
  await js(`fetch(${q(`${ON}/__test/portfolio-fail-next`)})`)
  await open(`${ON}/portfolio/sample-closet-build`)
  await waitText('This project could not be loaded')
  check('project page: a failed load says so and offers "Try again"', (await buttonState('Try again')) === 'enabled')
  await clickButton('Try again')
  check('project page: "Try again" loads it', await waitFor(`document.querySelector('.bw-pf-title')?.textContent === 'Walnut closet build'`))
  await js(`fetch(${q(`${ON}/__test/portfolio-fail-next`)})`)
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#projects .bw-soon')`)
  check('home: when the projects cannot be loaded the section falls back to its built-in content', (await has('Portfolio coming soon.')) && (await js(`Boolean(document.getElementById('contact'))`)))

  // ---- Phone ----
  await phone()
  await open(`${ON}/portfolio/sample-closet-build`)
  await waitFor(`document.querySelector('.bw-pf-title')`)
  await sleep(400)
  check('phone: the project page has no sideways scrolling', await noOverflow())
  await shot('portfolio-390-project')
  await js(`document.querySelector('.bw-nav-toggle').click()`)
  await waitFor(`document.querySelector('.bw-nav.open')`)
  await js(`[...document.querySelectorAll('.bw-nav.open .bw-nav-links a')].find((b) => b.textContent.trim() === 'Projects').click()`)
  await waitFor(`location.pathname === '/' && location.hash === '#projects'`)
  await waitFor(`document.querySelector('#projects .bw-feat-info h3')`)
  await sleep(700)
  check('phone: the menu works from the project page', !(await js(`Boolean(document.querySelector('.bw-nav.open'))`)) && (await js('scrollY')) > 500)
  check('phone: the home page has no sideways scrolling', await noOverflow())
  await scrollTo('#projects .pj16')
  await sleep(300)
  await shot('portfolio-390-home')
  await desktop()

  // ================= Staff with project access: drafts, no publishing =================
  await login(ON, 'staff@example.com')
  await openProject()
  await openWebsiteTab()
  check('staff with project access: can prepare the draft', (await fieldDisabled('Public title')) === false && (await buttonState('Save draft')) !== 'missing')
  check('staff with project access: no Publish, no Unpublish; told that administrators publish',
    (await buttonState('Publish changes')) === 'missing' && (await buttonState('Publish')) === 'missing' && (await buttonState('Unpublish')) === 'missing' && (await has('Administrators publish.')))
  await setField('General location', 'Sample Town, North')
  await clickButton('Save draft')
  await waitText('The public website still shows the published version')
  const afterStaff = await visitor(ON, '/api/website/projects/sample-closet-build')
  check('staff with project access: a saved draft changes nothing public', afterStaff.body.data.location === 'Sample Town' && (await websiteState()) === 'Published · changes not published yet')

  // ================= View-only staff =================
  await login(ON, 'viewer@example.com')
  await openProject()
  await openWebsiteTab()
  check('view only: sees the status and the draft, but cannot change anything',
    (await websiteState()) === 'Published · changes not published yet' && (await fieldDisabled('Public title')) === true && (await fieldDisabled('Public description')) === true &&
    (await js(`[...document.querySelectorAll('.adm-ps-photo input')].every((box) => box.disabled)`)) &&
    (await buttonState('Save draft')) === 'missing' && (await buttonState('Publish changes')) === 'missing' && (await buttonState('Unpublish')) === 'missing')
  await clickButton('Preview')
  check('view only: can look at the preview', await waitFor(`document.querySelector('dialog.adm-ps-preview[open] .bw-pf-title')`))
  await clickDialog('Close preview')

  // ================= Unpublish =================
  await login(ON, 'admin@example.com')
  await openProject()
  await openWebsiteTab()
  await clickButton('Unpublish')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('unpublish: asks first and says nothing is deleted',
    (await text('dialog[open]')).includes('Take this project off the website?') && (await text('dialog[open]')).includes('Nothing is deleted'))
  await clickDialog('Unpublish')
  await waitText('Unpublished. The project is no longer on the public website.')
  check('unpublish: status back to "Draft · not published"', (await websiteState()) === 'Draft · not published' && (await buttonState('Unpublish')) === 'missing')
  const gone = await Promise.all([
    visitor(ON, '/api/website/projects'),
    visitor(ON, '/api/website/projects/sample-closet-build'),
    visitor(ON, `/api/website/project-photos/${photo3}`),
    visitor(ON, `/api/website/project-photos/${photo1}`),
  ])
  check('unpublish: gone from the list, its page and its photos', gone[0].body.data.length === 0 && gone[1].status === 404 && gone[2].status === 404 && gone[3].status === 404, gone.map((a) => a.status))
  const kept = await state(ON, PROJECT)
  check('unpublish: the project, its draft and all three photos are still there',
    kept.photo_ids.length === 3 && kept.website.draft?.content.title === 'Walnut closet build' && kept.website.published === null, kept)
  await openProjectTab()
  await waitFor(`document.querySelectorAll('.adm-p-photo').length === 3`)
  check('unpublish: the photos can be removed again', (await js(`document.querySelectorAll('.adm-p-photo button.rm').length`)) === 3)
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#projects .bw-soon')`)
  check('unpublish: the home page is back to "coming soon"', (await has('Portfolio coming soon.')) && !(await has('Walnut closet build')))
  await open(`${ON}/portfolio/sample-closet-build`)
  check('unpublish: the old project address says "not found"', await waitText('Project not found'))

  // ================= Build Journey =================
  // Nothing is published at this point: the home page shows the three
  // stages and the comparison with labelled sample pictures.
  const [j1, j2, j3] = before.photo_ids
  const journeyPlaceKeys = ['plan', 'site', 'turnover', 'before', 'after']
  const journeyNoteKeys = ['plan', 'site', 'turnover', 'compare']
  // (The fake API stores keys in the database's order, so compare field by field.)
  const sameJourney = (found, want) => Boolean(found) && Object.keys(found).length === 7 &&
    journeyPlaceKeys.every((key) => found[key] === want[key]) && found.shown === want.shown &&
    Boolean(found.notes) && Object.keys(found.notes).length === 4 && journeyNoteKeys.every((key) => found.notes[key] === want.notes[key])
  const journeyChoices = (root) => js(`[...document.querySelectorAll(${q(root + ' .ls17 button')})].map((b) => b.querySelector('strong').textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : ''))`)
  const journeyTexts = (root) => js(`[...document.querySelectorAll(${q(root + ' .ls17 button .tx17 > span')})].map((s) => s.textContent)`)
  const journeyFrames = (root) => js(`[...document.querySelectorAll(${q(root + ' .vw17 > .pc17')})].map((f) => (f.hasAttribute('data-hidden') || getComputedStyle(f).visibility === 'hidden' ? 'h' : 's')).join('')`)
  // The picture frame and the list beside it: width and height of each, and whether the frame's coming-in has ended.
  const journeyBox = (root) => js(`(() => { const f = document.querySelector(${q(root + ' .vw17')}); const l = document.querySelector(${q(root + ' .ls17')}); const a = f.getBoundingClientRect(); const b = l.getBoundingClientRect(); return { frame: [Math.round(a.width), Math.round(a.height)], list: [Math.round(b.width), Math.round(b.height)], moving: f.getAnimations().some((x) => x.playState === 'running') } })()`)
  const pressChoice = (root, index) => js(`(() => { const b = document.querySelectorAll(${q(root + ' .ls17 button')})[${index}]; if (!b) return false; b.click(); return true })()`)
  const moveSlider = (root, value) => js(`(() => { const el = document.querySelector(${q(root + ' .cmp input[type=range]')}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${q(String(value))}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  const cutAt = (root) => js(`document.querySelector(${q(root + ' .cmp')}).style.getPropertyValue('--cut')`)
  const standard = {
    plan: 'The empty space, before anything is built.',
    site: 'Walls, floors, lights and fittings going in on site.',
    turnover: 'The finished space, handed over to the client.',
    compare: 'Drag the line across the picture to compare the same spot before and after.',
  }
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#journey .bw-journey .st17')`)
  await scrollTo('#journey .bw-journey')
  await waitFor(`(() => { const img = document.querySelector('#journey .pc17:not([data-hidden]) img'); return Boolean(img && img.complete && img.naturalWidth > 0) })()`, 8000)
  check('journey, home with nothing published: the section sits between Projects and Process, with its label and heading',
    (await js(`Boolean(document.getElementById('projects').compareDocumentPosition(document.getElementById('journey')) & 4) && Boolean(document.getElementById('journey').compareDocumentPosition(document.getElementById('process')) & 4)`)) &&
    (await text('#journey .kick')) === 'Build Journey' && (await text('#journey .sh16')).includes('From groundbreaking') && (await text('#journey .sh16')).includes('to turnover.'))
  check('journey, home with nothing published: four choices as in the approved design (three stages and "Before / After"), the first one shown, every picture a labelled sample, no project named',
    JSON.stringify(await journeyChoices('#journey')) === JSON.stringify(['Bare shell*', 'Build-out', 'Turnover', 'Before / After']) && (await journeyFrames('#journey')) === 'shhh' && (await has('here with sample images')) &&
    (await js(`document.querySelectorAll('#journey .pc17 .bw-sample').length`)) === 4 && !(await js(`Boolean(document.querySelector('#journey a.jl27'))`)), [await journeyChoices('#journey'), await js(`document.querySelectorAll('#journey .pc17 .bw-sample').length`)])
  await pressChoice('#journey', 1)
  await sleep(500)
  check('journey, home: choosing a stage shows its picture and marks the choice',
    JSON.stringify(await journeyChoices('#journey')) === JSON.stringify(['Bare shell', 'Build-out*', 'Turnover', 'Before / After']) && (await journeyFrames('#journey')) === 'hshh' &&
    (await text('#journey .pc17:not([data-hidden]) .tg17')) === '02 · Build-out', [await journeyChoices('#journey'), await journeyFrames('#journey')])
  check('journey, home: no sideways scrolling', await noOverflow())
  await sleep(1500)
  const homeBox = await journeyBox('#journey')
  check('journey, home: the picture is a 3:2 frame and the list of four beside it is exactly as tall (no hollow space)',
    !homeBox.moving && Math.abs(homeBox.frame[1] - homeBox.frame[0] * 2 / 3) <= 2 && Math.abs(homeBox.frame[1] - homeBox.list[1]) <= 2 && homeBox.frame[0] > homeBox.list[0], homeBox)
  await shot('journey-1440-home-sample')
  await pressChoice('#journey', 3)
  await waitFor(`(() => { const all = [...document.querySelectorAll('#journey .cmp img')]; return all.length === 2 && all.every((img) => img.complete && img.naturalWidth > 0) })()`, 8000)
  await moveSlider('#journey', 35)
  await sleep(300)
  check('journey, home samples: "Before / After" compares two labelled sample pictures, and its sentence does not call them the same spot',
    (await journeyFrames('#journey')) === 'hhhs' && (await cutAt('#journey')) === '35%' && (await js(`Boolean(document.querySelector('#journey .cmp .bw-sample'))`)) &&
    (await js(`[...document.querySelectorAll('#journey .cmp .tg')].map((x) => x.textContent).join('|')`)) === 'Before|After' &&
    (await journeyTexts('#journey'))[3] === 'Drag the line across the picture. A real project compares the same spot before and after.', await journeyTexts('#journey'))
  await sleep(900)
  await shot('journey-1440-home-sample-compare')
  await js('window.scrollTo(0, 0)')
  await js(`[...document.querySelectorAll('.bw-nav-links a')].find((b) => b.textContent.trim() === 'Build Journey').click()`)
  await waitFor(`Math.abs(document.getElementById('journey').getBoundingClientRect().top) < 60`, 4000)
  await sleep(300)
  check('journey, home: "Build Journey" in the top bar leads to the section', (await js(`Math.abs(document.getElementById('journey').getBoundingClientRect().top) < 60`)), await js(`document.getElementById('journey').getBoundingClientRect().top`))

  // ---- Website Management: the Build Journey has its own card and tab ----
  const websiteTab = (name) => `[...document.querySelectorAll('.adm-w-tab')].find((b) => b.textContent.trim() === ${q(name)})`
  const openJourneyTab = async () => {
    await js(`[...document.querySelectorAll('a')].find((a) => a.textContent.includes('Website Management')).click()`)
    await waitFor(`location.pathname === '/admin/website'`)
    await waitFor(websiteTab('Build Journey'), 8000)
    await waitFor(`[...document.querySelectorAll('.adm-wv-card .adm-wv-card-t')].some((t) => t.textContent === 'Build Journey')`, 8000)
  }
  const journeyCardChip = () => js(`[...document.querySelectorAll('.adm-wv-card')].find((c) => c.querySelector('.adm-wv-card-t')?.textContent === 'Build Journey')?.querySelector('.adm-wv-chip')?.textContent.trim() ?? null`)
  await login(ON, 'admin@example.com')
  await openJourneyTab()
  await waitFor(`[...document.querySelectorAll('.adm-wv-card')].find((c) => c.querySelector('.adm-wv-card-t')?.textContent === 'Build Journey')?.querySelector('.adm-wv-chip')?.textContent.trim() === 'Sample images'`, 6000)
  const overviewTitles = await js(`[...document.querySelectorAll('.adm-wv-card .adm-wv-card-t')].map((t) => t.textContent)`)
  check('website management: the Overview has a "Build Journey" card right after "Projects"; with nothing published it says "Sample images"',
    overviewTitles.indexOf('Build Journey') === overviewTitles.indexOf('Projects') + 1 && (await journeyCardChip()) === 'Sample images', [overviewTitles, await journeyCardChip()])
  await js(`${websiteTab('Build Journey')}.click()`)
  await waitFor(`document.getElementById('website-journey-heading')`)
  check('website management: the "Build Journey" tab says what the home page shows now, how to set it, and leads to Project Management',
    (await js(`document.querySelector('.adm-wj-now').dataset.journeySource`)) === 'samples' && (await has('Sample images, labelled as samples.')) &&
    (await js(`document.querySelectorAll('.adm-wj-steps li').length`)) === 4 &&
    (await js(`document.querySelector('.adm-w-journey a.adm-btn').getAttribute('href')`)) === '/admin/projects')
  await shot('journey-1440-website-management')

  // ---- The Build Journey card of the Website tab ----
  const placePhoto = (key) => js(`document.querySelector('[data-journey-place="${key}"] .pic img')?.alt ?? ''`)
  const placePhotos = async () => { const all = []; for (const key of journeyPlaceKeys) all.push(await placePhoto(key)); return all }
  const pickPlace = async (key, photoId) => {
    await js(`document.getElementById('project-website-journey-pick-${key}').click()`)
    await waitFor(`document.querySelector('#project-website-journey-picker [data-photo-id="${photoId}"]')`)
    return js(`(() => { const b = document.querySelector('#project-website-journey-picker [data-photo-id="${photoId}"]'); if (!b || b.disabled) return false; b.click(); return true })()`)
  }
  const uploadPlace = (key, name, shade) => js(`(async () => {
    const input = document.getElementById('project-website-journey-file-${key}')
    if (!input || input.disabled) return false
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480
    const c = canvas.getContext('2d'); c.fillStyle = ${q(shade)}; c.fillRect(0, 0, 640, 480); c.fillStyle = '#e9dfd0'; c.fillRect(60, 240, 520, 180)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    const data = new DataTransfer(); data.items.add(new File([blob], ${q(name)}, { type: 'image/jpeg' }))
    input.files = data.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  })()`)
  const typeNote = (row, value) => js(`(() => { const el = document.getElementById('project-website-journey-note-${row}'); if (!el || el.disabled) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  const noteValue = (row) => js(`document.getElementById('project-website-journey-note-${row}')?.value ?? null`)
  const journeyHead = () => js(`document.getElementById('project-website-journey')?.parentElement.querySelector('small')?.textContent ?? null`)
  const journeyStatus = () => text('#project-website-journey-status')
  const journeySwitch = () => js(`(() => { const el = document.getElementById('project-website-journey-shown'); return el ? (el.checked ? 'on' : 'off') + (el.disabled ? ' disabled' : '') : null })()`)
  const flipSwitch = () => js(`(() => { const el = document.getElementById('project-website-journey-shown'); if (!el || el.disabled) return false; el.click(); return true })()`)
  const photoMarks = () => js(`[...document.querySelectorAll('.adm-ps-photo')].map((li) => li.querySelector('.adm-ps-jmark')?.textContent.trim() ?? '')`)
  const savedJourney = async () => (await state(ON, PROJECT)).website.draft.content.journey ?? null
  await openProject()
  await openWebsiteTab()
  await waitFor(`document.querySelectorAll('.adm-ps-photo').length === 3`)
  check('journey card: laid out like the public list (Bare shell, Build-out, Turnover, Before / After); nothing chosen, the switch off and not available yet',
    (await js(`[...document.querySelectorAll('.adm-ps-jrow .name b')].map((b) => b.textContent).join('|')`)) === 'Bare shell|Build-out|Turnover|Before / After' &&
    (await js(`[...document.querySelectorAll('[data-journey-place]')].map((p) => p.dataset.journeyPlace).join('|')`)) === journeyPlaceKeys.join('|') &&
    JSON.stringify(await placePhotos()) === JSON.stringify(['', '', '', '', '']) && (await journeySwitch()) === 'off disabled' && (await journeyHead()) === 'Optional · not used' &&
    (await journeyStatus()) === 'Off. It can be switched on with a Before and After photo, or with a photo for two of Bare shell, Build-out and Turnover.' && !(await js(`Boolean(document.getElementById('project-website-journey-clear'))`)),
    [await placePhotos(), await journeySwitch(), await journeyHead(), await journeyStatus()])
  check('journey card: each entry has a description box that shows the standard sentence while it is empty',
    (await js(`['plan', 'site', 'turnover', 'compare'].map((row) => document.getElementById('project-website-journey-note-' + row)?.placeholder ?? '').join('|')`)) === journeyNoteKeys.map((key) => standard[key]).join('|') &&
    (await js(`document.getElementById('project-website-journey-note-plan').maxLength`)) === 200)
  // Photo 2 is not ticked for the website yet: choosing it for a stage ticks it.
  check('journey card: before anything is chosen, photo 2 is not on the website', (await chosen())[1] === 'off', await chosen())
  await pickPlace('plan', j2)
  await waitFor(`document.querySelector('[data-journey-place="plan"] .pic img')`)
  check('journey card: "Choose from this project\'s photos" puts the photo in the place and ticks it for the website, marked as shown in the Build Journey only',
    (await placePhoto('plan')) === 'Bare shell: photo 2' && (await chosen())[1] === 'on' && (await photoMarks())[1] === 'Build Journey · Bare shell · not in the gallery' &&
    !(await js(`Boolean(document.getElementById('project-website-journey-picker'))`)), [await placePhoto('plan'), await chosen(), await photoMarks()])
  check('journey card: with one stage it is "not complete", says what is still needed (one more stage, or a Before and After photo), and the switch stays unavailable',
    (await journeyHead()) === 'Not complete yet · off' && (await journeyStatus()) === 'Off. Still needed to switch it on: a photo for Build-out or Turnover, or a Before and After photo.' && (await journeySwitch()) === 'off disabled' &&
    (await js(`Boolean(document.getElementById('project-website-journey-clear'))`)), [await journeyHead(), await journeyStatus(), await journeySwitch()])
  await pickPlace('site', j2)
  await clickButton('Save draft')
  await waitText('Use a different photo for each stage of the Build Journey.')
  check('journey card: the same photo for two stages is refused with a message; nothing saved',
    (await has('Use a different photo for each stage of the Build Journey.')) && !(await savedJourney()))
  // A description typed before an upload must still be there after it.
  await typeNote('site', 'Carcasses going in.')
  await uploadPlace('site', 'site-progress.jpg', '#6f7f8a')
  await waitFor(`document.querySelector('[data-journey-place="site"] .pic img')?.alt === 'Build-out: photo 4'`, 8000)
  const afterUpload = await state(ON, PROJECT)
  const j4 = afterUpload.photo_ids[3]
  check('journey card: "Upload photo" adds the photo to the project, puts it in the place and ticks it; what was typed and chosen before stays',
    afterUpload.photo_ids.length === 4 && (await placePhoto('site')) === 'Build-out: photo 4' && (await placePhoto('plan')) === 'Bare shell: photo 2' && (await noteValue('site')) === 'Carcasses going in.' &&
    (await js(`document.querySelectorAll('.adm-ps-photo').length`)) === 4 && (await chosen())[3] === 'on' && (await photoMarks())[3] === 'Build Journey · Build-out · not in the gallery' &&
    !(await savedJourney()), [afterUpload.photo_ids.length, await placePhotos(), await noteValue('site'), await chosen(), await photoMarks()])
  check('journey card: two stages are enough: it is "ready", the switch can be used, and the line names what visitors would see',
    (await journeyHead()) === 'Ready · switched off' && (await journeySwitch()) === 'off' &&
    (await journeyStatus()) === 'Off. Ready to show: Bare shell and Build-out. Switch it on to show it.', [await journeyHead(), await journeySwitch(), await journeyStatus()])
  await flipSwitch()
  check('journey card: switched on with two stages, it says which two visitors see and that the home page takes all three',
    (await journeySwitch()) === 'on' && (await journeyStatus()) === 'On. Visitors see Bare shell and Build-out on the project’s page once this draft is published. Not on the home page: that takes all three stages (no photo yet for Turnover).',
    [await journeySwitch(), await journeyStatus()])
  await flipSwitch()
  await pickPlace('turnover', j3)
  await waitFor(`document.querySelector('[data-journey-place="turnover"] .pic img')`)
  check('journey card: with a photo for each stage it is "ready", and the switch can be used; the turnover photo stays a gallery photo',
    (await journeyHead()) === 'Ready · switched off' && (await journeySwitch()) === 'off' && (await journeyStatus()) === 'Off. Ready to show: Bare shell, Build-out and Turnover. Switch it on to show it.' &&
    (await photoMarks())[2] === 'Build Journey · Turnover', [await journeyHead(), await journeySwitch(), await photoMarks()])
  await pickPlace('before', j4)
  await clickButton('Save draft')
  await waitText('Choose both a Before and an After photo, or neither.')
  check('journey card: a Before photo without an After photo is refused with a message; nothing saved',
    (await has('Choose both a Before and an After photo, or neither.')) && !(await savedJourney()))
  await pickPlace('after', j3)
  await typeNote('compare', '  The same wall, before and after.  ')
  await flipSwitch()
  check('journey card: switched on, it says so and what that means; every place shows its small picture',
    (await journeySwitch()) === 'on' && (await journeyHead()) === 'Switched on' &&
    (await journeyStatus()) === 'On. Visitors see Bare shell, Build-out, Turnover and Before / After on the project’s page once this draft is published. With all three stages it can also be the home page’s Build Journey (the newest such published project is shown there).' &&
    (await js(`document.querySelector('[aria-labelledby="project-website-journey"]').dataset.journeyState`)) === 'on' &&
    (await waitFor(`document.querySelectorAll('[data-journey-place] .pic img').length === 5`)) &&
    JSON.stringify(await placePhotos()) === JSON.stringify(['Bare shell: photo 2', 'Build-out: photo 4', 'Turnover: photo 3', 'Before: photo 4', 'After: photo 3']), [await journeySwitch(), await journeyHead(), await placePhotos()])
  // A photo that is taken off the website leaves the journey too. Two stages and the pair are left, so it stays on.
  await tick(1)
  await sleep(200)
  check('journey card: unticking a stage photo empties its place; with two stages left the journey stays on and says what is missing for the home page',
    (await placePhoto('plan')) === '' && (await journeySwitch()) === 'on' &&
    (await journeyStatus()) === 'On. Visitors see Build-out, Turnover and Before / After on the project’s page once this draft is published. Not on the home page: that takes all three stages (no photo yet for Bare shell).', [await placePhotos(), await journeySwitch(), await journeyStatus()])
  await pickPlace('plan', j2)
  await waitFor(`document.querySelector('[data-journey-place="plan"] .pic img')`)
  await js(`document.querySelector('.adm-ps-jrows').scrollIntoView({ block: 'center' })`)
  await sleep(400)
  await shot('journey-1440-tab-card')
  // A database that does not have the second Build Journey script yet refuses it.
  await js(`fetch(${q(`${ON}/__test/journey-not-ready`)})`)
  await clickButton('Save draft')
  await waitText('The Build Journey cannot be saved on this system yet')
  check('journey card: a system without the database change says so plainly; nothing saved, everything entered stays',
    (await has('Use "Clear the Build Journey" to save the rest.')) && !(await savedJourney()) && (await journeySwitch()) === 'on' &&
    (await noteValue('site')) === 'Carcasses going in.' && (await placePhoto('before')) === 'Before: photo 4')

  // ---- First with the switch OFF: saved, published, and nothing of it public ----
  await flipSwitch()
  await clickButton('Save draft')
  await waitText('Draft saved. Nothing is public yet.')
  const journeyNotes = { plan: '', site: 'Carcasses going in.', turnover: '', compare: 'The same wall, before and after.' }
  const journeyOff = { plan: j2, site: j4, turnover: j3, before: j4, after: j3, shown: false, notes: journeyNotes }
  const journeyOn = { ...journeyOff, shown: true }
  const shutDraft = (await state(ON, PROJECT)).website
  check('journey card: saved with the draft exactly as entered (descriptions trimmed), switched off; nothing public',
    sameJourney(shutDraft.draft.content.journey, journeyOff) && shutDraft.published === null && (await visitor(ON, '/api/website/projects')).body.data.length === 0, shutDraft.draft.content)
  await clickButton('Preview')
  await waitFor(`document.querySelector('dialog.adm-ps-preview[open] .bw-pf-gallery .ph19')`)
  check('journey preview, switched off: the project page has no Build Journey, and the gallery has the two finished-work photos only',
    !(await js(`Boolean(document.querySelector('dialog.adm-ps-preview[open] #project-journey'))`)) &&
    (await js(`document.querySelectorAll('dialog.adm-ps-preview[open] .bw-pf-gallery .ph19').length`)) === 2, await js(`document.querySelectorAll('dialog.adm-ps-preview[open] .bw-pf-gallery .ph19').length`))
  await clickDialog('Close preview')
  await sleep(200)
  // (Published again under its new title, the project gets a new public address.)
  await clickButton('Publish')
  await waitFor(`document.querySelector('dialog[open]')`)
  const shutDialog = await text('dialog[open]')
  await clickDialog('Publish')
  const shutWentPublic = await waitText('Published. The project is on the public website now.')
  const shutList = await visitor(ON, '/api/website/projects')
  const shutPage = await visitor(ON, '/api/website/projects/walnut-closet-build')
  const shutPhotos = await Promise.all([j1, j2, j3, j4].map((id) => visitor(ON, `/api/website/project-photos/${id}`)))
  check('journey switched off, published: the dialog names the two gallery photos and no Build Journey',
    shutWentPublic && shutDialog.includes('2 gallery photos') && !shutDialog.includes('Build Journey'), shutDialog.slice(0, 300))
  check('journey switched off, published: visitors get no journey, no description of it, and only the gallery photos',
    shutList.body.data?.[0]?.journey === null && shutList.body.data[0].photo_count === 2 && shutPage.body.data?.journey === null &&
    JSON.stringify(shutPage.body.data.photo_ids) === JSON.stringify([j1, j3]) && !JSON.stringify([shutList.body, shutPage.body]).includes('Carcasses') &&
    JSON.stringify(shutPhotos.map((a) => a.status)) === JSON.stringify([200, 404, 200, 404]), [shutList.body, shutPage.body, shutPhotos.map((a) => a.status)])
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#projects .pj16')`)
  await scrollTo('#journey .bw-journey')
  check('journey switched off, published: the home page still shows the sample Build Journey, and the project is in Projects',
    (await has('here with sample images')) && !(await js(`Boolean(document.querySelector('#journey a.jl27'))`)) && (await has('Walnut closet build')))
  await open(`${ON}/portfolio/walnut-closet-build`)
  await waitFor(`document.querySelector('.bw-pf-gallery .ph19')`)
  check('journey switched off, published: the project page has no Build Journey section',
    !(await js(`Boolean(document.getElementById('project-journey'))`)) && (await js(`document.querySelectorAll('.bw-pf-gallery .ph19').length`)) === 2)

  // ---- Switched ON: saved, previewed, published ----
  await login(ON, 'admin@example.com')
  await openProject()
  await openWebsiteTab()
  await waitFor(`document.querySelectorAll('[data-journey-place] .pic img').length === 5`)
  check('journey card: opened again, it shows what was saved (photos, descriptions, switch off)',
    (await journeySwitch()) === 'off' && (await noteValue('site')) === 'Carcasses going in.' && (await noteValue('compare')) === 'The same wall, before and after.' &&
    (await journeyHead()) === 'Ready · switched off', [await journeySwitch(), await noteValue('compare'), await journeyHead()])
  await flipSwitch()
  await clickButton('Save draft')
  await waitText('Draft saved. The public website still shows the published version')
  check('journey card: switching it on is a change of the draft only, until it is published',
    sameJourney(await savedJourney(), journeyOn) && (await visitor(ON, '/api/website/projects')).body.data[0].journey === null && (await websiteState()).includes('changes not published'), await websiteState())
  await clickButton('Preview')
  await waitFor(`document.querySelector('dialog.adm-ps-preview[open] #project-journey .st17')`)
  const inPreview = 'dialog.adm-ps-preview[open] #project-journey'
  check('journey preview: the three stages and the before/after choice, the first stage shown',
    JSON.stringify(await journeyChoices(inPreview)) === JSON.stringify(['Bare shell*', 'Build-out', 'Turnover', 'Before / After']) && (await journeyFrames(inPreview)) === 'shhh' &&
    (await text(inPreview + ' .kick')) === 'Build Journey', [await journeyChoices(inPreview), await journeyFrames(inPreview)])
  check('journey preview: each entry shows its own description, or the standard sentence where none was written',
    JSON.stringify(await journeyTexts(inPreview)) === JSON.stringify([standard.plan, 'Carcasses going in.', standard.turnover, 'The same wall, before and after.']), await journeyTexts(inPreview))
  check('journey preview: the gallery is the same as with the switch off (the plan, site and "before" photos are in the journey only)',
    (await js(`document.querySelectorAll('dialog.adm-ps-preview[open] .bw-pf-gallery .ph19').length`)) === 2)
  await shot('journey-1440-preview')
  await clickDialog('Close preview')
  await sleep(200)
  await clickButton('Publish changes')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Publish changes')
  const journeyWentPublic = await waitText('Published. The project is on the public website now.')
  check('journey: a draft with the Build Journey switched on can be published', journeyWentPublic && (await websiteState()) === 'Published', [await websiteState(), (await text('dialog[open]')).slice(0, 200), (await text('.adm-alert, [role=alert]')).slice(0, 200)])
  const journeyList = await visitor(ON, '/api/website/projects')
  const journeyPage = await visitor(ON, '/api/website/projects/walnut-closet-build')
  check('journey published: visitors get the journey with its descriptions, with the list and the page; the photo count is the gallery\'s',
    sameJourney(journeyList.body.data?.[0]?.journey, journeyOn) && journeyList.body.data[0].photo_count === 2 &&
    sameJourney(journeyPage.body.data?.journey, journeyOn) && journeyPage.body.data.photo_ids.length === 4, [journeyList.body, journeyPage.body])
  const journeyPhotos = await Promise.all([j1, j2, j3, j4].map((id) => visitor(ON, `/api/website/project-photos/${id}`)))
  check('journey published: its photos are served to visitors now', journeyPhotos.every((a) => a.status === 200 && a.type.startsWith('image/')), journeyPhotos.map((a) => a.status))
  await openProjectTab()
  await waitFor(`document.querySelectorAll('.adm-p-photo').length === 4`)
  const journeyMarks = await js(`[...document.querySelectorAll('.adm-p-photo')].map((li) => (li.querySelector('.adm-tag.rm') ? 'website' : li.querySelector('button.rm') ? 'remove' : 'none'))`)
  check('journey published: none of its photos can be removed from the project', JSON.stringify(journeyMarks) === JSON.stringify(['website', 'website', 'website', 'website']), journeyMarks)
  await openJourneyTab()
  await waitFor(`[...document.querySelectorAll('.adm-wv-card')].find((c) => c.querySelector('.adm-wv-card-t')?.textContent === 'Build Journey')?.querySelector('.adm-wv-chip')?.textContent.trim() === 'From a project'`, 6000)
  const overviewChip = await journeyCardChip()
  await js(`${websiteTab('Build Journey')}.click()`)
  await waitFor(`document.querySelector('.adm-wj-stages img')`)
  check('website management: with a journey published, the card and the tab name the project and show its three stage photos',
    overviewChip === 'From a project' && (await js(`document.querySelector('.adm-wj-now').dataset.journeySource`)) === 'project' && (await has('The Build Journey of “Walnut closet build”')) &&
    (await js(`document.querySelectorAll('.adm-wj-stages img').length`)) === 3 && (await has('Build Journey on')), overviewChip)

  await open(`${ON}/`)
  await waitFor(`document.querySelector('#journey a.jl27')`)
  await scrollTo('#journey .bw-journey')
  await waitFor(`(() => { const img = document.querySelector('#journey .pc17:not([data-hidden]) img'); return Boolean(img && img.complete && img.naturalWidth > 0) })()`, 8000)
  check('journey, home with a published journey: the section shows that project and leads to its page; no sample label, no "sample images" line',
    (await text('#journey .sh16 p')).startsWith('Walnut closet build.') && (await js(`document.querySelector('#journey a.jl27').getAttribute('href')`)) === '/portfolio/walnut-closet-build' &&
    !(await js(`Boolean(document.querySelector('#journey .bw-sample'))`)) && !(await has('here with sample images')) &&
    JSON.stringify(await journeyChoices('#journey')) === JSON.stringify(['Bare shell*', 'Build-out', 'Turnover', 'Before / After']) &&
    (await js(`document.querySelector('#journey .pc17:not([data-hidden]) img').src`)).includes(j2), [await text('#journey .sh16 p'), await journeyChoices('#journey')])
  check('journey, home with a published journey: the project\'s own descriptions stand under its photos',
    JSON.stringify(await journeyTexts('#journey')) === JSON.stringify([standard.plan, 'Carcasses going in.', standard.turnover, 'The same wall, before and after.']), await journeyTexts('#journey'))
  await sleep(1500)
  await shot('journey-1440-home-project')
  await pressChoice('#journey', 3)
  await waitFor(`(() => { const all = [...document.querySelectorAll('#journey .cmp img')]; return all.length === 2 && all.every((img) => img.complete && img.naturalWidth > 0) })()`, 8000)
  const slider = `document.querySelector('#journey .cmp input[type=range]')`
  const cutBefore = await cutAt('#journey')
  await moveSlider('#journey', 20)
  await sleep(200)
  check('journey, home: "Before / After" shows both photos in one frame with a line that can be moved (also by keyboard: it is a slider)',
    (await journeyFrames('#journey')) === 'hhhs' && cutBefore === '50%' && (await cutAt('#journey')) === '20%' && (await js(`${slider}.getAttribute('aria-label')`)) === 'Drag to compare before and after' &&
    (await js(`[...document.querySelectorAll('#journey .cmp .tg')].map((x) => x.textContent).join('|')`)) === 'Before|After' &&
    (await js(`document.querySelector('#journey .cmp .b img').src`)).includes(j4) && (await js(`document.querySelector('#journey .cmp .a img').src`)).includes(j3), [cutBefore, await cutAt('#journey'), await journeyFrames('#journey')])
  await sleep(1200)
  await shot('journey-1440-home-compare')
  await js(`document.querySelector('#journey a.jl27').click()`)
  await waitFor(`location.pathname === '/portfolio/walnut-closet-build' && document.querySelector('#project-journey .st17')`)
  await scrollTo('#project-journey .bw-journey')
  await waitFor(`(() => { const img = document.querySelector('#project-journey .pc17:not([data-hidden]) img'); return Boolean(img && img.complete && img.naturalWidth > 0) })()`, 8000)
  check('journey, project page: "View project" leads there; the page has the journey with its stages and the pair, and the gallery without the journey\'s own photos',
    JSON.stringify(await journeyChoices('#project-journey')) === JSON.stringify(['Bare shell*', 'Build-out', 'Turnover', 'Before / After']) && (await text('#project-journey .kick')) === 'Build Journey' &&
    (await js(`document.querySelectorAll('.bw-pf-gallery .ph19').length`)) === 2 && !(await js(`Boolean(document.querySelector('#project-journey .bw-sample'))`)) &&
    (await journeyTexts('#project-journey'))[1] === 'Carcasses going in.', await journeyChoices('#project-journey'))
  await pressChoice('#project-journey', 2)
  await sleep(500)
  check('journey, project page: choosing "Turnover" shows the finished space', (await journeyFrames('#project-journey')) === 'hhsh' &&
    (await js(`document.querySelector('#project-journey .pc17:not([data-hidden]) img').src`)).includes(j3) && (await noOverflow()), await journeyFrames('#project-journey'))
  await sleep(1500)
  const pageBox = await journeyBox('#project-journey')
  check('journey, project page: the picture frame and the list of four choices are equally tall (no hollow space)',
    !pageBox.moving && Math.abs(pageBox.frame[1] - pageBox.list[1]) <= 2 && pageBox.frame[1] >= Math.round(pageBox.frame[0] * 2 / 3) - 2, pageBox)
  await shot('journey-1440-project')
  await phone()
  await open(`${ON}/portfolio/walnut-closet-build`)
  await waitFor(`document.querySelector('#project-journey .st17')`)
  await scrollTo('#project-journey .bw-journey')
  await sleep(500)
  await pressChoice('#project-journey', 3)
  await sleep(500)
  check('journey, phone: the project page has no sideways scrolling, and the choices work', (await noOverflow()) && (await journeyFrames('#project-journey')) === 'hhhs', await journeyFrames('#project-journey'))
  await sleep(1200)
  await shot('journey-390-project')
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#journey a.jl27')`)
  await scrollTo('#journey .bw-journey')
  await sleep(600)
  check('journey, phone: the home page has no sideways scrolling', await noOverflow())
  await sleep(1200)
  await shot('journey-390-home')
  await login(ON, 'admin@example.com')
  await openProject()
  await openWebsiteTab()
  await waitFor(`document.querySelectorAll('[data-journey-place]').length === 5`)
  await js(`document.querySelector('.adm-ps-jrows').scrollIntoView({ block: 'start' })`)
  await sleep(500)
  check('journey card, phone: no sideways scrolling', await noOverflow())
  await shot('journey-390-tab-card')
  await desktop()

  // ---- Fewer than three stages: two stages, or the pair alone, are a journey of the project's page only ----
  const clearPlace = (key) => js(`(() => { const b = document.getElementById('project-website-journey-clear-${key}'); if (!b || b.disabled) return false; b.click(); return true })()`)
  const publishChanges = async () => {
    await clickButton('Save draft')
    await waitText('Draft saved.')
    await clickButton('Publish changes')
    await waitFor(`document.querySelector('dialog[open]')`)
    await clickDialog('Publish changes')
    const done = await waitText('Published. The project is on the public website now.')
    await waitFor(`document.querySelector('.adm-ps-state')?.textContent.trim() === 'Published'`, 6000)
    return done
  }
  await openProject()
  await openWebsiteTab()
  await waitFor(`document.querySelectorAll('[data-journey-place] .pic img').length === 5`)
  await clearPlace('site')
  await sleep(200)
  check('journey card: emptying one stage of a journey that is on leaves it on, with two stages and the pair',
    (await placePhoto('site')) === '' && (await journeySwitch()) === 'on' && (await journeyHead()) === 'Switched on' &&
    (await journeyStatus()) === 'On. Visitors see Bare shell, Turnover and Before / After on the project’s page once this draft is published. Not on the home page: that takes all three stages (no photo yet for Build-out).',
    [await placePhotos(), await journeySwitch(), await journeyStatus()])
  const twoPublished = await publishChanges()
  const twoList = await visitor(ON, '/api/website/projects')
  const twoPage = await visitor(ON, '/api/website/projects/walnut-closet-build')
  check('journey with two stages, published: visitors get it with the empty place empty, with the list and the page',
    twoPublished && sameJourney(twoPage.body.data?.journey, { ...journeyOn, site: null }) && sameJourney(twoList.body.data?.[0]?.journey, { ...journeyOn, site: null }), [twoPage.body, await websiteState()])
  await open(`${ON}/portfolio/walnut-closet-build`)
  await waitFor(`document.querySelector('#project-journey .st17')`)
  await scrollTo('#project-journey .bw-journey')
  await waitFor(`(() => { const img = document.querySelector('#project-journey .pc17:not([data-hidden]) img'); return Boolean(img && img.complete && img.naturalWidth > 0) })()`, 8000)
  check('journey with two stages, project page: only the places that have a photo, numbered in their order, then the pair',
    JSON.stringify(await journeyChoices('#project-journey')) === JSON.stringify(['Bare shell*', 'Turnover', 'Before / After']) && (await journeyFrames('#project-journey')) === 'shh' &&
    (await js(`[...document.querySelectorAll('#project-journey .pc17 .tg17')].map((t) => t.textContent).join('|')`)) === '01 · Bare shell|02 · Turnover' &&
    (await text('#project-journey .sh16')).includes('From groundbreaking') && (await noOverflow()), [await journeyChoices('#project-journey'), await journeyFrames('#project-journey')])
  await sleep(1800)
  let twoBox = await journeyBox('#project-journey')
  if (twoBox.moving) { await sleep(1500); twoBox = await journeyBox('#project-journey') }
  check('journey with two stages, project page: the picture frame and the list of three choices are equally tall (no hollow space)',
    !twoBox.moving && Math.abs(twoBox.frame[1] - twoBox.list[1]) <= 2, twoBox)
  await shot('journey-1440-project-two-stages')
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#journey .bw-journey .st17')`)
  await scrollTo('#journey .bw-journey')
  await sleep(400)
  check('journey with two stages: the home page does not show it (that takes all three stages) and is back at the labelled samples',
    (await has('here with sample images')) && !(await js(`Boolean(document.querySelector('#journey a.jl27'))`)) &&
    JSON.stringify(await journeyChoices('#journey')) === JSON.stringify(['Bare shell*', 'Build-out', 'Turnover', 'Before / After']) && (await has('Walnut closet build')), await journeyChoices('#journey'))
  await login(ON, 'admin@example.com')
  await openProject()
  await openWebsiteTab()
  await waitFor(`document.querySelectorAll('[data-journey-place] .pic img').length === 4`)
  await clearPlace('plan')
  await clearPlace('turnover')
  await sleep(200)
  check('journey card: with the Before and After photos alone it stays on, and photo 2 (Bare shell only) left the website',
    (await journeySwitch()) === 'on' && JSON.stringify(await placePhotos()) === JSON.stringify(['', '', '', 'Before: photo 4', 'After: photo 3']) && (await chosen())[1] === 'off' &&
    (await journeyStatus()) === 'On. Visitors see Before / After on the project’s page once this draft is published. Not on the home page: that takes all three stages (no photo yet for Bare shell, Build-out and Turnover).',
    [await placePhotos(), await chosen(), await journeyStatus()])
  const pairPublished = await publishChanges()
  const pairPage = await visitor(ON, '/api/website/projects/walnut-closet-build')
  check('journey of the pair alone, published: visitors get the two photos and their description; the photo that was Bare shell only is not served any more',
    pairPublished && sameJourney(pairPage.body.data?.journey, { ...journeyOn, plan: null, site: null, turnover: null }) &&
    (await visitor(ON, `/api/website/project-photos/${j2}`)).status === 404 && (await visitor(ON, `/api/website/project-photos/${j4}`)).status === 200, pairPage.body)
  await open(`${ON}/portfolio/walnut-closet-build`)
  await waitFor(`document.querySelector('#project-journey .cmp')`)
  await scrollTo('#project-journey .bw-journey')
  await waitFor(`(() => { const all = [...document.querySelectorAll('#project-journey .cmp img')]; return all.length === 2 && all.every((img) => img.complete && img.naturalWidth > 0) })()`, 8000)
  await moveSlider('#project-journey', 30)
  await sleep(200)
  check('journey of the pair alone, project page: the comparison stands by itself (no list), under "Before and after." with the project\'s own sentence',
    (await js(`Boolean(document.querySelector('#project-journey .jr17.one17')) && !document.querySelector('#project-journey .ls17') && document.querySelectorAll('#project-journey .vw17 > .pc17').length === 1`)) &&
    (await text('#project-journey .sh16')).includes('Before') && (await text('#project-journey .sh16')).includes('and after.') && !(await text('#project-journey .sh16')).includes('groundbreaking') &&
    (await text('#project-journey .sh16 p')) === 'The same wall, before and after.' && (await cutAt('#project-journey')) === '30%' &&
    (await js(`document.querySelector('#project-journey .cmp .b img').src`)).includes(j4) && (await js(`document.querySelector('#project-journey .cmp .a img').src`)).includes(j3) && (await noOverflow()),
    [await text('#project-journey .sh16'), await cutAt('#project-journey')])
  await sleep(1200)
  await shot('journey-1440-project-pair-only')
  await phone()
  await open(`${ON}/portfolio/walnut-closet-build`)
  await waitFor(`document.querySelector('#project-journey .cmp')`)
  await scrollTo('#project-journey .bw-journey')
  await sleep(800)
  check('journey of the pair alone, phone: no sideways scrolling', await noOverflow())
  await shot('journey-390-project-pair-only')
  await desktop()
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#journey .bw-journey .st17')`)
  check('journey of the pair alone: the home page still shows the labelled samples', (await has('here with sample images')) && !(await js(`Boolean(document.querySelector('#journey a.jl27'))`)))
  // Back to the whole journey, so that what follows starts from the same published project as before.
  await login(ON, 'admin@example.com')
  await openProject()
  await openWebsiteTab()
  await waitFor(`document.querySelectorAll('[data-journey-place] .pic img').length === 2`)
  await clearPlace('before')
  await sleep(200)
  check('journey card: with too little left (one photo of the pair) the switch goes off and says what is needed',
    (await journeySwitch()) === 'off disabled' && (await journeyHead()) === 'Not complete yet · off' &&
    (await journeyStatus()) === 'Off. Still needed to switch it on: photos for two of Bare shell, Build-out and Turnover, or a Before and After photo.', [await journeySwitch(), await journeyStatus()])
  await pickPlace('plan', j2)
  await pickPlace('site', j4)
  await pickPlace('turnover', j3)
  await pickPlace('before', j4)
  await waitFor(`document.querySelectorAll('[data-journey-place] .pic img').length === 5`)
  await flipSwitch()
  const wholeAgain = await publishChanges()
  check('journey: put back whole and published again, visitors get the three stages and the pair as before',
    wholeAgain && sameJourney((await visitor(ON, '/api/website/projects/walnut-closet-build')).body.data?.journey, journeyOn) &&
    sameJourney((await visitor(ON, '/api/website/projects')).body.data?.[0]?.journey, journeyOn), await websiteState())

  // ================= Film =================
  // The project is published with its Build Journey on. A film is uploaded
  // on the Website tab, saved, previewed and published; visitors get it only
  // once it is published, and it plays only when they open it.
  const filmState = () => js(`document.querySelector('[data-film-state]')?.dataset.filmState ?? null`)
  const chooseFilm = (name = 'site-walkthrough.mp4', type = 'video/mp4', source = '/__test/sample-video') => js(`(async () => {
    const bytes = await fetch(${q(source)}).then((r) => r.arrayBuffer())
    const input = document.querySelector('#project-website-film-file')
    const data = new DataTransfer()
    data.items.add(new File([bytes], ${q(name)}, { type: ${q(type)} }))
    input.files = data.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  })()`)
  const pictureReady = (sel) => `(() => { const img = document.querySelector(${q(sel)}); return Boolean(img && img.complete && img.naturalWidth > 0) })()`
  await openProject()
  await openWebsiteTab()
  await waitFor(`document.querySelector('[data-film-state]')`)
  const cardOrder = await js(`[...document.querySelectorAll('.adm-ps form h2')].map((h) => h.textContent)`)
  check('film card: between "Website photos" and "Build Journey"; no film yet, and it says what a film is for',
    JSON.stringify(cardOrder) === JSON.stringify(['Public details', 'Website photos', 'Film', 'Build Journey']) && (await filmState()) === 'empty' &&
    (await text('[data-film-state] .adm-card-h small')) === 'Optional · not used' && (await has('Visitors see it in the cover photo')) &&
    (await buttonState('Upload film')) === 'enabled' && (await buttonState('Remove from the website')) === 'missing', cardOrder)
  await chooseFilm('notes.txt', 'text/plain')
  check('film card: a file that is not a film is refused before anything is sent', (await waitText('notes.txt: Use an MP4 or MOV film.')) && (await filmState()) === 'empty')
  await js(`fetch('/__test/film-not-ready')`)
  await chooseFilm()
  check('film card: a system without the database change says so plainly; nothing changes',
    (await waitText('Films cannot be added on this system yet')) && (await filmState()) === 'empty' && (await buttonState('Upload film')) === 'enabled')
  await chooseFilm()
  await waitFor(pictureReady('[data-film-state=chosen] .pic img'), 8000)
  check('film card: "Upload film" shows the film\'s first picture and its length; it is a change of the draft only',
    (await text('[data-film-state] .adm-card-h small')) === '0:03 · on the project’s page' && (await text('[data-film-state] .pic .adm-tag')) === '0:03' &&
    (await buttonState('Upload another film')) === 'enabled' && (await buttonState('Remove from the website')) === 'enabled' &&
    !(await has('Films cannot be added on this system yet')) && (await has('You have changes that are not saved yet.')))
  await scrollTo('[data-film-state]')
  await sleep(300)
  await shot('film-1440-card')
  await clickButton('Save draft')
  await waitText('Draft saved.')
  const filmDraft = (await state(ON, PROJECT)).website
  const filmId = filmDraft.draft.content.video?.id ?? 'missing'
  const filmBefore = await Promise.all([visitor(ON, '/api/website/projects/walnut-closet-build'), visitor(ON, `/api/website/project-videos/${filmId}`), visitor(ON, `/api/website/project-videos/${filmId}/poster`)])
  check('film saved: stored with the draft as { id, seconds } only; visitors get no film yet',
    filmDraft.draft.content.video?.seconds === 3 && Object.keys(filmDraft.draft.content.video).length === 2 && filmDraft.published.content.video === undefined &&
    filmBefore[0].body.data.video === null && filmBefore[1].status === 404 && filmBefore[2].status === 404 && (await websiteState()) === 'Published · changes not published yet',
    [filmDraft.draft.content.video, filmBefore.map((a) => a.status)])
  await clickButton('Preview')
  await waitFor(pictureReady('dialog.adm-ps-preview[open] .bw-pf-cover img'), 8000)
  const PREVIEW = 'dialog.adm-ps-preview[open] '
  const previewTiles = await tilesOf(PREVIEW)
  const previewRest = await coverFilm(PREVIEW)
  check('film preview: the film is in the cover (a "Film" mark with its length), not a tile of its own; nothing loads or plays by itself',
    JSON.stringify(previewTiles) === JSON.stringify(['cover with film', 'photo']) && previewRest.mark === 'Film 0:03' && previewRest.state === 'rest' &&
    (await js(`document.querySelectorAll('dialog.adm-ps-preview video').length`)) === 0, [previewTiles, previewRest])
  await hoverCover(PREVIEW)
  const previewPlay = await coverFilm(PREVIEW)
  check('film preview: with the mouse over the cover the draft film plays inside it, without sound',
    previewPlay.playing && previewPlay.muted && !previewPlay.controls && previewPlay.blob && previewPlay.state === 'play' && previewPlay.mark === 'Playing 0:03', previewPlay)
  await fullScreenFromCover(PREVIEW)
  await waitFor(`(() => { const v = document.querySelector('dialog.fv19[open] video'); return Boolean(v && v.readyState >= 2) })()`, 8000)
  check('film preview: "Full screen" on the cover plays the film in the dark room, without sound, with the controls; the cover goes back to its photo',
    await js(`(() => { const v = document.querySelector('dialog.fv19[open] video'); return v.muted && v.controls && v.src.startsWith('blob:') && document.querySelector('dialog.fv19[open] .nm19').textContent === 'Walnut closet build' && document.querySelector('dialog.adm-ps-preview[open] .bw-pf-cover').dataset.film === 'rest' && document.querySelector('dialog.adm-ps-preview[open] .bw-pf-cover video').paused })()`))
  const filmBar = await js(viewerBar('dialog.fv19[open]'))
  check('film preview: the viewer keeps the public dark bar with a readable "Close" (the preview\'s own bar style does not reach it)',
    filmBar.ratio >= 4.5 && filmBar.bgLight < 0.2, filmBar)
  await js(`document.querySelector('dialog.fv19[open] .cl19').click()`)
  await sleep(300)
  check('film preview: "Close" stops the film and leaves the preview open', (await js(`document.querySelectorAll('dialog.fv19[open], dialog.fv19 video').length`)) === 0 && (await js(`Boolean(document.querySelector('dialog.adm-ps-preview[open]'))`)))
  await mouseTo(2, 2)
  await js(`document.querySelector('dialog.adm-ps-preview[open] .bw-pf-gallery > button.ph19').click()`)
  await waitFor(`document.querySelector('dialog.adm-ps-preview dialog.bw-pf-viewer[open] .cl19')`, 8000)
  const photoBar = await js(viewerBar('dialog.adm-ps-preview dialog.bw-pf-viewer[open]'))
  // Since 2026-12-26 the Projects page is dark, and so is the preview's own
  // bar (charcoal with light text); the viewer's bar is still its own.
  const ownBar = await js(`(() => { const s = getComputedStyle(document.querySelector('dialog.adm-ps-preview[open] > .bar')); return [s.backgroundColor, s.color] })()`)
  check('photo preview: the photo viewer keeps the dark bar with a readable "Close"; the preview\'s own bar is the dark page\'s, with light text',
    photoBar.ratio >= 4.5 && photoBar.bgLight < 0.2 && ownBar[0] === 'rgb(26, 24, 23)' && ownBar[1] === 'rgb(244, 239, 232)', [photoBar, ownBar])
  await js(`document.querySelector('dialog.bw-pf-viewer[open] .cl19').click()`)
  await sleep(200)
  await clickDialog('Close preview')
  await sleep(200)
  await clickButton('Publish changes')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('film publish: the dialog says the film goes public with the rest', (await text('dialog[open]')).includes('The public page is replaced with the saved draft.'))
  await clickDialog('Publish changes')
  await waitText('Published. The project is on the public website now.')
  const filmAfter = await Promise.all([visitor(ON, '/api/website/projects/walnut-closet-build'), visitor(ON, `/api/website/project-videos/${filmId}`), visitor(ON, `/api/website/project-videos/${filmId}/poster`)])
  check('film published: visitors get the film and its picture now',
    filmAfter[0].body.data.video?.id === filmId && filmAfter[0].body.data.video.seconds === 3 && filmAfter[1].status === 200 && filmAfter[1].type.startsWith('video/mp4') &&
    filmAfter[2].status === 200 && filmAfter[2].type.startsWith('image/jpeg'), filmAfter.map((a) => [a.status, a.type]))
  await open(`${ON}/portfolio/walnut-closet-build`)
  await waitFor(`document.querySelector('.bw-pf-film')`)
  await scrollTo('.bw-pf-cover')
  await waitFor(pictureReady('.bw-pf-cover img'), 8000)
  const pageTiles = await tilesOf()
  const coverRest = await coverFilm()
  check('film, project page: the film is in the cover, named for screen readers; no film loads or plays until the visitor asks',
    JSON.stringify(pageTiles) === JSON.stringify(['cover with film', 'photo']) && coverRest.mark === 'Film 0:03' && coverRest.state === 'rest' &&
    coverRest.label === 'Watch the film of Walnut closet build, 0:03, without sound' &&
    (await js(`document.querySelectorAll('video').length`)) === 0 && (await noOverflow()), [pageTiles, coverRest])
  await sleep(1200)
  await shot('film-1440-project')
  const coverAt = await hoverCover()
  const coverPlay = await coverFilm()
  check('film, project page: with the mouse over the cover the film plays inside it from the public address, without sound or controls',
    coverPlay.playing && coverPlay.muted && !coverPlay.controls && coverPlay.path === `/api/website/project-videos/${filmId}` && coverPlay.state === 'play' &&
    coverPlay.mark === 'Playing 0:03' && coverPlay.label === 'Pause the film of Walnut closet build' && coverPlay.videos === 1, coverPlay)
  check('film, project page: a film of another shape than the cover (16:9 here) is shown whole over the darkened photo, not cropped',
    coverPlay.fit === 'contain' && !coverPlay.fills && coverPlay.vw === 640 && coverPlay.vh === 360 && coverPlay.veil === '1', coverPlay)
  await shot('film-1440-cover-playing')
  await mouseClick(coverAt.x, coverAt.y)
  await sleep(400)
  const coverPause = await coverFilm()
  await mouseClick(coverAt.x, coverAt.y)
  await waitFor(`document.querySelector('.bw-pf-cover').dataset.film === 'play'`, 4000)
  const coverAgain = await coverFilm()
  check('film, project page: a click pauses the film where it is, another click plays it on',
    coverPause.state === 'pause' && coverPause.paused && coverPause.mark === 'Paused 0:03' && coverPause.label === 'Play the film of Walnut closet build again' &&
    coverAgain.state === 'play' && coverAgain.paused === false && (await js(`document.querySelectorAll('dialog[open]').length`)) === 0, [coverPause, coverAgain])
  await mouseTo(2, 2)
  await sleep(600)
  const coverAway = await coverFilm()
  check('film, project page: with the mouse away the cover is its photo again and the film has stopped',
    coverAway.state === 'rest' && coverAway.paused && coverAway.mark === 'Film 0:03' && coverAway.veil === '0', coverAway)
  await hoverCover()
  await fullScreenFromCover()
  await waitFor(`(() => { const v = document.querySelector('dialog.fv19[open] video'); return Boolean(v && v.readyState >= 2) })()`, 8000)
  check('film, project page: "Full screen" on the cover opens the dark room; it plays from the public address, without sound; the cover stops; the page behind stays put',
    await js(`(() => { const v = document.querySelector('dialog.fv19[open] video'); return v.muted && v.controls && new URL(v.src).pathname === ${q(`/api/website/project-videos/${filmId}`)} && document.documentElement.style.overflow === 'hidden' && document.querySelector('.bw-pf-cover').dataset.film === 'rest' && document.querySelector('.bw-pf-cover video').paused })()`))
  const deskFilm = await js(`(() => { const v = document.querySelector('dialog.fv19[open] video').getBoundingClientRect(); return { w: Math.round(v.width), h: Math.round(v.height), mid: Math.round(v.left + v.width / 2), vw: innerWidth } })()`)
  check('film, project page: the film stands in the middle of the dark room at its own size (640 × 360 here), not squeezed to the side',
    deskFilm.w === 640 && deskFilm.h === 360 && Math.abs(deskFilm.mid - deskFilm.vw / 2) <= 2, deskFilm)
  await sleep(800)
  await shot('film-1440-viewer')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(300)
  await sleep(700)
  const afterRoom = await coverFilm()
  check('film, project page: Escape closes it and the film stops; the cover does not start it again by itself while the mouse still rests on it',
    (await js(`document.querySelectorAll('dialog.fv19[open], dialog.fv19 video').length`)) === 0 && afterRoom.state === 'rest' && afterRoom.paused &&
    (await js(`[...document.querySelectorAll('video')].every((v) => v.paused)`)) && (await js(`document.documentElement.style.overflow`)) !== 'hidden', afterRoom)
  await mouseTo(2, 2)
  await sleep(300)
  await hoverCover()
  const afterBack = await coverFilm()
  check('film, project page: once the mouse has left and come back, the film plays in the cover again', afterBack.state === 'play' && afterBack.playing, afterBack)
  await mouseTo(2, 2)
  await phone()
  await touch(true)
  await open(`${ON}/portfolio/walnut-closet-build`)
  await waitFor(`document.querySelector('.bw-pf-film')`)
  await scrollTo('.bw-pf-cover')
  await waitFor(pictureReady('.bw-pf-cover img'), 8000)
  const phoneRest = await coverFilm()
  check('film, phone: the cover fits, no sideways scrolling; without a mouse the mark reads "Watch the film"; nothing is loaded',
    (await noOverflow()) && (await js(`document.querySelector('.bw-pf-cover').getBoundingClientRect().width <= innerWidth`)) &&
    (await js(`matchMedia('(hover: hover) and (pointer: fine)').matches`)) === false && phoneRest.mark === 'Watch the film 0:03' && phoneRest.videos === 0, phoneRest)
  await sleep(1200)
  await shot('film-390-project')
  await js(`document.querySelector('.bw-pf-film').click()`)
  await waitFor(`(() => { const v = document.querySelector('dialog.fv19[open] video'); return Boolean(v && v.readyState >= 2) })()`, 8000)
  const phoneFilm = await js(`(() => { const v = document.querySelector('dialog.fv19[open] video').getBoundingClientRect(); return { w: Math.round(v.width), h: Math.round(v.height), vw: innerWidth, vh: innerHeight } })()`)
  const phoneCover = await coverFilm()
  check('film, phone: a tap on the cover opens the film full screen, whole inside the screen; nothing plays in the cover',
    phoneFilm.w <= phoneFilm.vw && phoneFilm.h <= phoneFilm.vh && phoneFilm.w > 0 && phoneCover.state === 'rest' && phoneCover.videos === 0, [phoneFilm, phoneCover])
  await sleep(800)
  await shot('film-390-viewer')
  await touch(false)
  await desktop()
  await login(ON, 'admin@example.com')
  await openProject()
  await openWebsiteTab()
  await waitFor(`document.querySelector('[data-film-state=chosen]')`)
  await clickButton('Remove from the website')
  check('film card: "Remove from the website" empties the card; a change of the draft only', (await filmState()) === 'empty' && (await has('You have changes that are not saved yet.')) &&
    (await visitor(ON, `/api/website/project-videos/${filmId}`)).status === 200)
  await clickButton('Save draft')
  await waitText('Draft saved.')
  await clickButton('Publish changes')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Publish changes')
  await waitText('Published. The project is on the public website now.')
  const filmGone = await Promise.all([visitor(ON, '/api/website/projects/walnut-closet-build'), visitor(ON, `/api/website/project-videos/${filmId}`), visitor(ON, `/api/website/project-videos/${filmId}/poster`)])
  check('film removed and published: visitors get no film, and its addresses answer "not found"', filmGone[0].body.data.video === null && filmGone[1].status === 404 && filmGone[2].status === 404, filmGone.map((a) => a.status))

  // An upright film (as a phone films it; one of the company's films is):
  // the full-screen player shows it whole and upright, never cropped, in
  // the middle of the dark room, on a desktop and on a phone.
  await chooseFilm('upright.mp4', 'video/mp4', '/__test/sample-video-upright')
  await waitFor(pictureReady('[data-film-state=chosen] .pic img'), 8000)
  const uprightCard = await js(`(() => { const i = document.querySelector('[data-film-state=chosen] .pic img'); return { w: i.naturalWidth, h: i.naturalHeight } })()`)
  check('film card, upright film: its first picture is the upright one', uprightCard.w === 360 && uprightCard.h === 640, uprightCard)
  await clickButton('Save draft')
  await waitText('Draft saved.')
  await clickButton('Publish changes')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Publish changes')
  await waitText('Published. The project is on the public website now.')
  const uprightId = (await state(ON, PROJECT)).website.published.content.video?.id ?? 'missing'
  const uprightPlayer = `(() => {
    const v = document.querySelector('dialog.fv19[open] video')
    const r = v.getBoundingClientRect()
    const f = v.closest('.fr19').getBoundingClientRect()
    return { w: r.width, h: r.height, vw: v.videoWidth, vh: v.videoHeight, mid: r.left + r.width / 2, iw: innerWidth, ih: innerHeight,
      left: r.left, right: r.right, top: r.top, bottom: r.bottom, fl: f.left, fr: f.right, ft: f.top, fb: f.bottom, fit: getComputedStyle(v).objectFit, src: new URL(v.src).pathname }
  })()`
  const wholeAndUpright = (x) => x.src === `/api/website/project-videos/${uprightId}` && x.vw === 360 && x.vh === 640 && x.fit === 'contain' && x.w > 0
    && Math.abs(x.w / x.h - 360 / 640) < 0.02 && x.left >= x.fl - 1 && x.right <= x.fr + 1 && x.top >= x.ft - 1 && x.bottom <= x.fb + 1
    && x.left >= 0 && x.right <= x.iw && x.top >= 0 && x.bottom <= x.ih
  let uprightCover = null
  const openUpright = async (byTouch = false) => {
    await open(`${ON}/portfolio/walnut-closet-build`)
    await waitFor(`document.querySelector('.bw-pf-film')`)
    await scrollTo('.bw-pf-cover')
    await waitFor(pictureReady('.bw-pf-cover img'), 8000)
    if (byTouch) await js(`document.querySelector('.bw-pf-film').click()`)
    else {
      await hoverCover()
      uprightCover = await coverFilm()
      await shot('film-1440-cover-upright')
      await fullScreenFromCover()
    }
    await waitFor(`(() => { const v = document.querySelector('dialog.fv19[open] video'); return Boolean(v && v.readyState >= 2) })()`, 8000)
    return js(uprightPlayer)
  }
  const upDesk = await openUpright()
  check('upright film, project page: in the cover it plays whole and upright over the darkened photo, not cropped to the cover\'s shape',
    uprightCover.playing && uprightCover.fit === 'contain' && !uprightCover.fills && uprightCover.vw === 360 && uprightCover.vh === 640 && uprightCover.veil === '1', uprightCover)
  check('upright film, project page: shown whole and upright (its own shape, inside its frame and the screen), in the middle of the dark room',
    wholeAndUpright(upDesk) && Math.abs(upDesk.mid - upDesk.iw / 2) <= 2, upDesk)
  await sleep(800)
  await shot('film-1440-viewer-upright')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(300)
  await mouseTo(2, 2)
  await phone()
  await touch(true)
  const upPhone = await openUpright(true)
  check('upright film, phone: shown whole and upright inside the screen', wholeAndUpright(upPhone), upPhone)
  await sleep(800)
  await shot('film-390-viewer-upright')
  await touch(false)
  await desktop()

  // ---- Taken off again: the home page goes back to its sample pictures ----
  await login(ON, 'admin@example.com')
  await openProject()
  await openWebsiteTab()
  await clickButton('Unpublish')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Unpublish')
  await waitText('Unpublished. The project is no longer on the public website.')
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#projects .bw-soon')`)
  check('journey, unpublished: the home page shows the sample stages again, and the journey photos are private again',
    (await has('here with sample images')) && !(await js(`Boolean(document.querySelector('#journey a.jl27'))`)) && (await visitor(ON, `/api/website/project-photos/${j2}`)).status === 404)

  // ================= Signed out =================
  const anonymous = await js(`Promise.all([['GET', '/website'], ['PUT', '/website'], ['POST', '/website/publish'], ['POST', '/website/unpublish'], ['POST', '/films']].map(([method, suffix]) =>
    fetch('/api/admin/projects/' + ${q(before.id)} + suffix, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : '{}' }).then((r) => r.status)))`)
  check('server: without a login every website-side address answers 401', anonymous.every((status) => status === 401), anonymous)

  // ================= A database without the public side =================
  await open(`${OLDER}/`)
  await waitFor(`document.querySelector('#projects .bw-soon')`)
  const olderList = await visitor(OLDER, '/api/website/projects')
  check('portfolio off: the public list says "not available"', olderList.status === 200 && olderList.body.data === null, olderList.body)
  check('portfolio off: the home page keeps its built-in Projects section', (await has('Portfolio coming soon.')) && (await js(`document.querySelectorAll('#projects .pj16').length`)) === 0)
  await login(OLDER, 'admin@example.com')
  await openProject()
  await sleep(400)
  check('portfolio off: the project page has no Website tab and says photos are internal',
    (await js(`document.querySelectorAll('[role=tab]').length`)) === 0 && (await has('internal, not on the website')) && (await buttonState('Edit project')) === 'enabled')

  // ================= Everything switched off =================
  await open(`${OFF}/`)
  await waitFor(`document.querySelector('#projects .bw-soon')`)
  const offList = await visitor(OFF, '/api/website/projects')
  check('all off: the public site works with its built-in content', offList.body.data === null && (await has('Portfolio coming soon.')))
} catch (error) {
  problems.push(`driver: ${error.message}`)
} finally {
  // Ask the browser to close itself first: stopping the launcher alone
  // leaves its helper processes running.
  try { await Promise.race([send('Browser.close'), sleep(2000)]) } catch { /* not connected */ }
  try { ws?.close() } catch { /* already closed */ }
  edge.kill()
}
const failed = results.filter((r) => !r.ok)
console.log(results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : ` :: ${r.detail}`}`).join('\n'))
console.log(`\n${results.length - failed.length}/${results.length} passed; problems: ${problems.length ? '\n' + problems.join('\n') : 'none'}`)
// Any failed check, or any page error or driver abort, fails the run.
process.exitCode = failed.length || problems.length ? 1 : 0
