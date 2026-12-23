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
  check('project page: tabs "Project · internal" and "Website · public", with a line on the two sides', (await tabText('Project')) === 'Project · internal' && (await tabText('Website')) === 'Website · public' && (await has('One project, two sides.')))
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
    (await text('dialog[open]')).includes('Publish this project on the website?') && (await text('dialog[open]')).includes('2 chosen photos') &&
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
  // stages with labelled sample pictures.
  const [j1, j2, j3] = before.photo_ids
  const sameJourney = (found, want) => Boolean(found) && Object.keys(found).length === 5 && ['plan', 'site', 'turnover', 'before', 'after'].every((key) => found[key] === want[key])
  const fullJourney = { plan: j1, site: j2, turnover: j3, before: j1, after: j3 }
  const journeyChoices = (root) => js(`[...document.querySelectorAll(${q(root + ' .ls17 button')})].map((b) => b.querySelector('strong').textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : ''))`)
  const journeyFrames = (root) => js(`[...document.querySelectorAll(${q(root + ' .vw17 > .pc17')})].map((f) => (f.hasAttribute('data-hidden') || getComputedStyle(f).visibility === 'hidden' ? 'h' : 's')).join('')`)
  // The picture frame and the list beside it: width and height of each, and whether the frame's coming-in has ended.
  const journeyBox = (root) => js(`(() => { const f = document.querySelector(${q(root + ' .vw17')}); const l = document.querySelector(${q(root + ' .ls17')}); const a = f.getBoundingClientRect(); const b = l.getBoundingClientRect(); return { frame: [Math.round(a.width), Math.round(a.height)], list: [Math.round(b.width), Math.round(b.height)], moving: f.getAnimations().some((x) => x.playState === 'running') } })()`)
  const pressChoice = (root, index) => js(`(() => { const b = document.querySelectorAll(${q(root + ' .ls17 button')})[${index}]; if (!b) return false; b.click(); return true })()`)
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#journey .bw-journey .st17')`)
  await scrollTo('#journey .bw-journey')
  await waitFor(`(() => { const img = document.querySelector('#journey .pc17:not([data-hidden]) img'); return Boolean(img && img.complete && img.naturalWidth > 0) })()`, 8000)
  check('journey, home with nothing published: the section sits between Projects and Process, with its label and heading',
    (await js(`Boolean(document.getElementById('projects').compareDocumentPosition(document.getElementById('journey')) & 4) && Boolean(document.getElementById('journey').compareDocumentPosition(document.getElementById('process')) & 4)`)) &&
    (await text('#journey .kick')) === 'Build Journey' && (await text('#journey .sh16')).includes('From groundbreaking') && (await text('#journey .sh16')).includes('to turnover.'))
  check('journey, home with nothing published: three stages, the first one shown, labelled sample pictures, no project named and no before/after',
    JSON.stringify(await journeyChoices('#journey')) === JSON.stringify(['Plan*', 'On site', 'Turnover']) && (await journeyFrames('#journey')) === 'shh' && (await has('here with sample images')) &&
    (await js(`document.querySelectorAll('#journey .pc17 .bw-sample').length`)) === 3 && !(await js(`Boolean(document.querySelector('#journey a.jl27, #journey .cmp'))`)), await journeyChoices('#journey'))
  await pressChoice('#journey', 1)
  await sleep(500)
  check('journey, home: choosing a stage shows its picture and marks the choice',
    JSON.stringify(await journeyChoices('#journey')) === JSON.stringify(['Plan', 'On site*', 'Turnover']) && (await journeyFrames('#journey')) === 'hsh' &&
    (await text('#journey .pc17:not([data-hidden]) .tg17')) === '02 · On site', [await journeyChoices('#journey'), await journeyFrames('#journey')])
  check('journey, home: no sideways scrolling', await noOverflow())
  await sleep(1500)
  const homeBox = await journeyBox('#journey')
  check('journey, home: the picture is a 3:2 frame and the list beside it is exactly as tall (no hollow space)',
    !homeBox.moving && Math.abs(homeBox.frame[1] - homeBox.frame[0] * 2 / 3) <= 2 && Math.abs(homeBox.frame[1] - homeBox.list[1]) <= 2 && homeBox.frame[0] > homeBox.list[0], homeBox)
  await shot('journey-1440-home-sample')
  await js('window.scrollTo(0, 0)')
  await js(`[...document.querySelectorAll('.bw-nav-links a')].find((b) => b.textContent.trim() === 'Build Journey').click()`)
  await waitFor(`Math.abs(document.getElementById('journey').getBoundingClientRect().top) < 60`, 4000)
  await sleep(300)
  check('journey, home: "Build Journey" in the top bar leads to the section', (await js(`Math.abs(document.getElementById('journey').getBoundingClientRect().top) < 60`)), await js(`document.getElementById('journey').getBoundingClientRect().top`))

  // ---- The Build Journey card of the Website tab ----
  const place = (key) => `document.getElementById('project-website-journey-${key}')`
  const choosePlace = (key, photoId) => js(`(() => { const el = ${place(key)}; if (!el || el.disabled || ![...el.options].some((o) => o.value === ${q(photoId)})) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, ${q(photoId)}); el.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
  const placeValues = () => js(`['plan', 'site', 'turnover', 'before', 'after'].map((key) => document.getElementById('project-website-journey-' + key)?.value ?? null)`)
  const journeyNote = () => js(`document.getElementById('project-website-journey')?.parentElement.querySelector('small')?.textContent ?? null`)
  await login(ON, 'admin@example.com')
  await openProject()
  await openWebsiteTab()
  await waitFor(`document.querySelectorAll('.adm-ps-photo').length === 3`)
  check('journey card: five places, each "Not shown" at first, offering only the photos chosen for the website',
    (await js(`[...document.querySelectorAll('.adm-ps-journey label')].map((l) => l.textContent.trim()).join('|')`)) === 'Plan|On site|Turnover|Before|After' &&
    JSON.stringify(await placeValues()) === JSON.stringify(['', '', '', '', '']) && (await journeyNote()) === 'Optional · not used' &&
    (await js(`[...${place('plan')}.options].map((o) => o.value).sort().join()`)) === ['', j1, j3].sort().join(), [await placeValues(), await journeyNote()])
  if ((await chosen())[1] === 'off') await tick(1)
  await waitFor(`${place('plan')}.options.length === 4`)
  await choosePlace('plan', j1)
  check('journey card: one photo alone is "not shown yet", and the page says what is missing',
    (await journeyNote()) === 'Not shown yet' && (await has('Not shown yet: the Build Journey needs two stages, or both Before and After.')), await journeyNote())
  await choosePlace('site', j1)
  await clickButton('Save draft')
  await waitText('Use a different photo for each stage of the Build Journey.')
  check('journey card: the same photo for two stages is refused with a message; nothing saved',
    (await has('Use a different photo for each stage of the Build Journey.')) && !(await state(ON, PROJECT)).website.draft.content.journey)
  await choosePlace('site', j2)
  await choosePlace('turnover', j3)
  await choosePlace('before', j1)
  await clickButton('Save draft')
  await waitText('Choose both a Before and an After photo, or neither.')
  check('journey card: a Before photo without an After photo is refused with a message; nothing saved',
    (await has('Choose both a Before and an After photo, or neither.')) && !(await state(ON, PROJECT)).website.draft.content.journey)
  await choosePlace('after', j3)
  check('journey card: with the stages and the pair chosen it says "Shown on the project page", each place with its small picture',
    (await journeyNote()) === 'Shown on the project page' && JSON.stringify(await placeValues()) === JSON.stringify([j1, j2, j3, j1, j3]) &&
    (await waitFor(`document.querySelectorAll('.adm-ps-stage .pic img').length === 5`)), [await journeyNote(), await placeValues()])
  // A photo that is taken off the website leaves the journey too.
  await tick(1)
  await sleep(200)
  check('journey card: unticking a photo empties the place that used it', JSON.stringify(await placeValues()) === JSON.stringify([j1, '', j3, j1, j3]), await placeValues())
  await tick(1)
  await waitFor(`${place('site')}.options.length === 4`)
  await choosePlace('site', j2)
  await shot('journey-1440-tab-card')
  // A database that does not have the Build Journey script yet refuses it.
  await js(`fetch(${q(`${ON}/__test/journey-not-ready`)})`)
  await clickButton('Save draft')
  await waitText('The Build Journey cannot be saved on this system yet.')
  check('journey card: a system without the database change says so plainly; nothing saved, the choices stay',
    (await has('Set its photos to "Not shown" to save the rest.')) && !(await state(ON, PROJECT)).website.draft.content.journey &&
    JSON.stringify(await placeValues()) === JSON.stringify([j1, j2, j3, j1, j3]))
  await clickButton('Save draft')
  await waitText('Draft saved. Nothing is public yet.')
  const journeyDraft = (await state(ON, PROJECT)).website
  check('journey card: saved with the draft, exactly as chosen; nothing public',
    sameJourney(journeyDraft.draft.content.journey, fullJourney) && journeyDraft.published === null &&
    (await visitor(ON, '/api/website/projects')).body.data.length === 0, journeyDraft.draft.content)

  // ---- Preview ----
  await clickButton('Preview')
  await waitFor(`document.querySelector('dialog.adm-ps-preview[open] #project-journey .st17')`)
  const inPreview = 'dialog.adm-ps-preview[open] #project-journey'
  check('journey preview: the three stages and the before/after choice, the first stage shown',
    JSON.stringify(await journeyChoices(inPreview)) === JSON.stringify(['Plan*', 'On site', 'Turnover', 'Before / After']) && (await journeyFrames(inPreview)) === 'shhh' &&
    (await text(inPreview + ' .kick')) === 'Build Journey', [await journeyChoices(inPreview), await journeyFrames(inPreview)])
  check('journey preview: the gallery leaves the plan, site and "before" photos to the journey (the cover stays)',
    (await js(`document.querySelectorAll('dialog.adm-ps-preview[open] .bw-pf-gallery .ph19').length`)) === 1)
  await shot('journey-1440-preview')
  await clickDialog('Close preview')
  await sleep(200)

  // ---- Publish, then the public site ----
  // (Published again under its new title, the project gets a new public address.)
  await clickButton('Publish')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Publish')
  const journeyWentPublic = await waitText('Published. The project is on the public website now.')
  check('journey: a draft with a Build Journey can be published', journeyWentPublic && (await websiteState()) === 'Published', [await websiteState(), await buttonState('Publish'), (await text('dialog[open]')).slice(0, 200), (await text('.adm-alert, [role=alert]')).slice(0, 200)])
  const journeyList = await visitor(ON, '/api/website/projects')
  const journeyPage = await visitor(ON, '/api/website/projects/walnut-closet-build')
  check('journey published: visitors get the five places with the list and the page; the photo count is the gallery\'s',
    sameJourney(journeyList.body.data?.[0]?.journey, fullJourney) && journeyList.body.data[0].photo_count === 1 &&
    sameJourney(journeyPage.body.data?.journey, fullJourney) && journeyPage.body.data.photo_ids.length === 3, [journeyList.body, journeyPage.body])
  const journeyPhotos = await Promise.all([j1, j2, j3].map((id) => visitor(ON, `/api/website/project-photos/${id}`)))
  check('journey published: its photos are served to visitors', journeyPhotos.every((a) => a.status === 200 && a.type.startsWith('image/')), journeyPhotos.map((a) => a.status))
  await openProjectTab()
  await waitFor(`document.querySelectorAll('.adm-p-photo').length === 3`)
  const journeyMarks = await js(`[...document.querySelectorAll('.adm-p-photo')].map((li) => (li.querySelector('.adm-tag.rm') ? 'website' : li.querySelector('button.rm') ? 'remove' : 'none'))`)
  check('journey published: none of its photos can be removed from the project', JSON.stringify(journeyMarks) === JSON.stringify(['website', 'website', 'website']), journeyMarks)

  await open(`${ON}/`)
  await waitFor(`document.querySelector('#journey a.jl27')`)
  await scrollTo('#journey .bw-journey')
  await waitFor(`(() => { const img = document.querySelector('#journey .pc17:not([data-hidden]) img'); return Boolean(img && img.complete && img.naturalWidth > 0) })()`, 8000)
  check('journey, home with a published journey: the section shows that project and leads to its page; no sample label, no "sample images" line',
    (await text('#journey .sh16 p')).startsWith('Walnut closet build.') && (await js(`document.querySelector('#journey a.jl27').getAttribute('href')`)) === '/portfolio/walnut-closet-build' &&
    !(await js(`Boolean(document.querySelector('#journey .bw-sample'))`)) && !(await has('here with sample images')) &&
    JSON.stringify(await journeyChoices('#journey')) === JSON.stringify(['Plan*', 'On site', 'Turnover', 'Before / After']) &&
    (await js(`document.querySelector('#journey .pc17:not([data-hidden]) img').src`)).includes(j1), [await text('#journey .sh16 p'), await journeyChoices('#journey')])
  await shot('journey-1440-home-project')
  await pressChoice('#journey', 3)
  await waitFor(`(() => { const all = [...document.querySelectorAll('#journey .cmp img')]; return all.length === 2 && all.every((img) => img.complete && img.naturalWidth > 0) })()`, 8000)
  const slider = `document.querySelector('#journey .cmp input[type=range]')`
  const cutAt = () => js(`document.querySelector('#journey .cmp').style.getPropertyValue('--cut')`)
  const cutBefore = await cutAt()
  await js(`(() => { const el = ${slider}; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '20'); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await sleep(200)
  check('journey, home: "Before / After" shows both photos in one frame with a line that can be moved (also by keyboard: it is a slider)',
    (await journeyFrames('#journey')) === 'hhhs' && cutBefore === '50%' && (await cutAt()) === '20%' && (await js(`${slider}.getAttribute('aria-label')`)) === 'Drag to compare before and after' &&
    (await js(`[...document.querySelectorAll('#journey .cmp .tg')].map((x) => x.textContent).join('|')`)) === 'Before|After' &&
    (await js(`document.querySelector('#journey .cmp .b img').src`)).includes(j1) && (await js(`document.querySelector('#journey .cmp .a img').src`)).includes(j3), [cutBefore, await cutAt(), await journeyFrames('#journey')])
  await sleep(1200)
  await shot('journey-1440-home-compare')
  await js(`document.querySelector('#journey a.jl27').click()`)
  await waitFor(`location.pathname === '/portfolio/walnut-closet-build' && document.querySelector('#project-journey .st17')`)
  await scrollTo('#project-journey .bw-journey')
  await waitFor(`(() => { const img = document.querySelector('#project-journey .pc17:not([data-hidden]) img'); return Boolean(img && img.complete && img.naturalWidth > 0) })()`, 8000)
  check('journey, project page: "View project" leads there; the page has the journey with its stages and the pair, and the gallery without the journey\'s own photos',
    JSON.stringify(await journeyChoices('#project-journey')) === JSON.stringify(['Plan*', 'On site', 'Turnover', 'Before / After']) && (await text('#project-journey .kick')) === 'Build Journey' &&
    (await js(`document.querySelectorAll('.bw-pf-gallery .ph19').length`)) === 1 && !(await js(`Boolean(document.querySelector('#project-journey .bw-sample'))`)), await journeyChoices('#project-journey'))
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
  const anonymous = await js(`Promise.all([['GET', '/website'], ['PUT', '/website'], ['POST', '/website/publish'], ['POST', '/website/unpublish']].map(([method, suffix]) =>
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
