// Drives the admin Website page in headless Edge against mock-api.mjs.
// Usage: node tools/browser-checks/drive-website.mjs <baseUrlOn> <baseUrlOff> [outDir]
// (normally started by run.mjs). Both base URLs must be http://127.0.0.1:<port>.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import jsQR from 'jsqr'
import { websiteQrMatrix, websiteQrPath } from '../../src/admin/websiteQr.js'
import { OUT_DIR, PORTS, REPO_ROOT, browserArgs, browserPath, profileDir, requireLocalUrl } from './config.mjs'

// sharp (a backend dependency) turns a downloaded picture into pixels, so a
// QR reader can check where the code really leads.
const sharp = createRequire(path.join(REPO_ROOT, 'backend', 'package.json'))('sharp')
async function scanQrFile(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height)?.data ?? null
}
async function waitForFile(file, timeout = 6000) {
  const end = Date.now() + timeout
  while (Date.now() < end) { if (fs.existsSync(file) && fs.statSync(file).size > 0) return true; await new Promise((r) => setTimeout(r, 100)) }
  return false
}

const ON = requireLocalUrl(process.argv[2], 'baseUrlOn')
const OFF = requireLocalUrl(process.argv[3], 'baseUrlOff')
const OUT = path.resolve(process.argv[4] ?? path.join(OUT_DIR, 'website'))
const W1ONLY = process.argv[5] ? requireLocalUrl(process.argv[5], 'baseUrlW1Only') : null
const W2ONLY = process.argv[6] ? requireLocalUrl(process.argv[6], 'baseUrlW2Only') : null
fs.mkdirSync(OUT, { recursive: true })
const DEBUG_PORT = PORTS.debugWebsite
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const edge = spawn(browserPath(), browserArgs(DEBUG_PORT, profileDir('website')), { stdio: 'ignore' })

async function getJson(url) {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(url); if (r.ok) return await r.json() } catch { /* not ready yet */ } await sleep(250) }
  throw new Error('DevTools endpoint did not respond')
}
let ws; let nextId = 1; const pending = new Map(); const problems = []; const results = []
const send = (method, params = {}) => { const id = nextId++; ws.send(JSON.stringify({ id, method, params })); return new Promise((resolve, reject) => pending.set(id, { resolve, reject })) }
const js = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text} [in: ${expression.replace(/\s+/g, ' ').slice(0, 160)}]`)
  return r.result.value
}
function check(name, ok, detail = '') { results.push({ name, ok: Boolean(ok), detail }); }
async function waitFor(expression, timeout = 6000) {
  const end = Date.now() + timeout
  while (Date.now() < end) { if (await js(`Boolean(${expression})`)) return true; await sleep(100) }
  return false
}
const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ''`)
const bodyText = () => js('document.body.innerText')
const clickButton = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
const clickTab = (title) => js(`(() => { const t = [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.startsWith(${JSON.stringify(title)})); if (!t) return false; t.click(); return true })()`)
// The two parts of a tab: "Text" and "Photos" (Home: "Photos & video").
const clickPart = (label) => js(`(() => { const b = [...document.querySelectorAll('.adm-w-part')].find((x) => x.firstChild.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true })()`)
// A photo spot (the video spot of Home has its own class on top).
const P = '.adm-w-photo:not(.adm-w-video)'
const tabTitles = () => js(`[...document.querySelectorAll('[role=tab]')].map((t) => t.firstChild.textContent.trim()).join(',')`)
// The parts of a section's text: one is open at a time.
const openBlock = async (title) => {
  const found = await js(`(() => { const b = [...document.querySelectorAll('.adm-w-block-h')].find((x) => x.querySelector('.t')?.textContent === ${JSON.stringify(title)}); if (!b) return false; if (b.tagName === 'BUTTON' && b.getAttribute('aria-expanded') !== 'true') b.click(); return true })()`)
  await sleep(150)
  return found
}
const openBlockTitles = () => js(`[...document.querySelectorAll('.adm-w-block.is-open .adm-w-block-h .t')].map((t) => t.textContent).join(',')`)
const inViewport = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight })()`)
const overviewReady = `document.querySelector('.adm-w-overview .adm-w-ov li')`
const clickWhenReady = async (label) => { await waitFor(`[...document.querySelectorAll('button')].some((x) => x.textContent.trim() === ${JSON.stringify(label)} && !x.disabled)`); return clickButton(label) }
const clickDialog = (label) => js(`(() => { const b = [...document.querySelectorAll('dialog[open] button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
const buttonState = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); return b ? (b.disabled ? 'disabled' : 'enabled') : 'missing' })()`)
// Puts a file into a file input the way a person choosing a file does. A
// picture is drawn in the page; other types get a few bytes of text.
const chooseFile = (sel, name, type) => js(`(async () => {
  const input = document.querySelector(${JSON.stringify(sel)})
  let blob = new Blob(['not a picture'], { type: ${JSON.stringify(type)} })
  if (${JSON.stringify(type)}.startsWith('image/')) {
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480
    const c = canvas.getContext('2d'); c.fillStyle = '#7a5a3c'; c.fillRect(0, 0, 640, 480); c.fillStyle = '#e9dfd0'; c.fillRect(80, 60, 300, 200)
    blob = await new Promise((resolve) => canvas.toBlob(resolve, ${JSON.stringify(type)}, 0.9))
  }
  const data = new DataTransfer(); data.items.add(new File([blob], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} }))
  input.files = data.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  return true
})()`)
// The small test video of the fake API, chosen like a file from disk.
const chooseVideo = (sel) => js(`(async () => {
  const input = document.querySelector(${JSON.stringify(sel)})
  const blob = await fetch('/__test/sample-video').then((r) => r.blob())
  const data = new DataTransfer(); data.items.add(new File([blob], 'clip.mp4', { type: 'video/mp4' }))
  input.files = data.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  return true
})()`)
const setSelect = (sel, value) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
const setValue = (sel, value) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
async function shot(name, selector) {
  let clip
  if (selector) {
    const box = await js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height } })()`)
    clip = { ...box, scale: 1 }
  }
  const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, ...(clip ? { clip } : {}) })
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(s.data, 'base64'))
}
async function login(base, email) {
  await send('Page.navigate', { url: `${base}/admin/login` })
  await waitFor(`document.querySelector('#admin-email')`)
  await setValue('#admin-email', email)
  await setValue('#admin-password', 'not-a-real-password')
  await js(`document.querySelector('button[type=submit]').click()`)
  await waitFor(`location.pathname === '/admin'`)
  await js(`[...document.querySelectorAll('a')].find((a) => a.textContent.includes('Website Management')).click()`)
  await waitFor(`location.pathname === '/admin/website'`)
  await sleep(600)
}
// Back to this page through the sidebar (no reload).
async function openWebsitePage() {
  await js(`[...document.querySelectorAll('a')].find((a) => a.textContent.includes('Website Management')).click()`)
  await waitFor(`location.pathname === '/admin/website'`)
  return waitFor(overviewReady)
}

try {
  await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`)
  const page = (await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).find((t) => t.type === 'page')
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result) }
    if (msg.method === 'Runtime.exceptionThrown') problems.push(`exception: ${msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text}`)
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') problems.push(`console error: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300)}`)
  }
  await send('Page.enable'); await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  // ---- Admin ----
  await login(ON, 'admin@example.com')
  await waitFor(overviewReady)
  check('admin: opens on the overview; tabs follow the website, with Projects in its place', (await tabTitles()) === 'Overview,Home,About,Services,Materials,Process,Projects,Reviews,Contact,Footer', await tabTitles())
  const overviewSections = await js(`[...document.querySelectorAll('.adm-w-ov h3')].map((h) => h.textContent).join(',')`)
  check('overview: every section in website order', overviewSections === 'Home,About,Services,Materials,Process,Projects,Reviews,Contact,Footer', overviewSections)
  const homeParts = await js(`[...document.querySelectorAll('.adm-w-ov li')][0].querySelectorAll('.adm-w-ov-parts button').length`)
  check('overview: each section lists its parts (Home: three)', homeParts === 3)
  check('overview: says plainly what cannot be edited here', (await text('.adm-w-overview')).includes('Not editable here') && (await text('.adm-w-overview')).includes('inquiry form'))
  check('overview: no form, no live picture, nothing to save', (await js(`document.querySelector('.adm-w-form, .adm-w-live') === null`)) && (await buttonState('Save draft')) === 'missing')
  await shot('admin-1440-overview')
  await clickButton('Hero — top of the page')
  await waitFor(`document.querySelector('#website-home-hero_title')`)
  check('find the hero heading: two clicks from the overview, named "Big heading"', (await js(`document.querySelector('#website-home-hero_title').value`)) === 'Built on experience.' &&
    (await js(`document.querySelector('label[for=website-home-hero_title]').textContent`)) === 'Big heading' &&
    (await js(`document.querySelector('[role=tab][aria-selected=true]').firstChild.textContent`)) === 'Home')
  check('parts: one open at a time, with where it sits on the page', (await openBlockTitles()) === 'Hero — top of the page' && (await text('.adm-w-block.is-open .w')).includes('big heading') && (await js(`document.querySelector('#website-home-cards-0-title') === null`)))
  // The live picture beside the form.
  await waitFor(`document.querySelector('.adm-w-live .adm-w-live-view .bw-hero-title')`)
  check('live: the real Home section is drawn beside the form, the open part outlined', (await js(`document.querySelector('.adm-w-live .bw-hero-title').textContent`)).includes('Built on experience.') && (await js(`Boolean(document.querySelector('.adm-w-live .adm-w-live-spot'))`)) && (await text('.adm-w-live')).includes('Hero — top of the page'))
  check('live: it is not the publish preview, and its area is inert', (await js(`document.querySelector('.adm-w-preview') === null && document.querySelector('.adm-w-live-view').inert === true`)))
  check('live: it sits beside the form, inside the window width', await js(`(() => { const f = document.querySelector('.adm-w-card').getBoundingClientRect(); const l = document.querySelector('.adm-w-live').getBoundingClientRect(); return l.left >= f.right && l.right <= innerWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth })()`))
  await setValue('#website-home-hero_title', 'Typed but not saved')
  await waitFor(`document.querySelector('.adm-w-live .bw-hero-title')?.textContent.includes('Typed but not saved')`)
  const stillPublic = await js(`fetch('/api/website/content').then((r) => r.json())`)
  check('live: the picture follows the typing; nothing is saved or public', (await js(`document.querySelector('.adm-w-live .bw-hero-title').textContent`)).includes('Typed but not saved') && (await buttonState('Save draft')) === 'enabled' && stillPublic.data.home.hero_title === 'Built on experience.')
  await shot('admin-1440-home-live')
  await clickButton('Undo edits')
  await sleep(150)
  await openBlock('Three cards under the hero')
  check('parts: opening another part closes the first', (await openBlockTitles()) === 'Three cards under the hero' && (await js(`document.querySelector('#website-home-hero_title') === null && Boolean(document.querySelector('#website-home-cards-0-title'))`)))
  check('parts: each card shows its own photo, with a way to change it', (await js(`document.querySelectorAll('.adm-w-block.is-open .adm-w-item .adm-w-item-photo img').length`)) === 3 && (await js(`[...document.querySelectorAll('.adm-w-block.is-open .adm-w-item-photo')].map((el) => el.querySelector('small').textContent).join('|')`)) === 'Card 1 · Sample photo|Card 2 · Sample photo|Card 3 · Sample photo')
  await waitFor(`document.querySelector('.adm-w-live .adm-w-live-spot')`)
  await shot('admin-1440-home-cards')
  // The Projects tab leads to Project Management.
  await clickTab('Projects')
  await waitFor(`document.querySelector('.adm-w-projects')`)
  check('projects tab: explains the two sides of a project and links to Project Management', (await text('.adm-w-projects')).includes('Project · internal') && (await text('.adm-w-projects')).includes('Website · public') && (await js(`Boolean(document.querySelector('.adm-w-projects a[href="/admin/projects"]'))`)))
  await shot('admin-1440-projects-tab')
  await js(`document.querySelector('.adm-w-projects a[href="/admin/projects"]').click()`)
  check('projects tab: the link opens Project Management', await waitFor(`location.pathname === '/admin/projects'`))
  check('back: the sidebar brings the Website page back at its overview', await openWebsitePage())

  // ---- QR code of the public website ----
  const downloads = path.join(OUT, 'downloads')
  fs.rmSync(downloads, { recursive: true, force: true })
  fs.mkdirSync(downloads, { recursive: true })
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })
  await waitFor(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Website QR code')`)
  await clickButton('Website QR code')
  await waitFor(`document.querySelector('dialog.adm-qr[open] .adm-qr-figure path')`)
  const qrAddress = () => js(`document.querySelector('dialog.adm-qr input').value`)
  const qrPath = () => js(`document.querySelector('dialog.adm-qr .adm-qr-figure path')?.getAttribute('d') ?? ''`)
  check('qr: opens with the address of this website', (await qrAddress()) === `${ON}/`, await qrAddress())
  check('qr: the code shown is the code for that address', (await qrPath()) === websiteQrPath(websiteQrMatrix(`${ON}/`)))
  check('qr: a test address is pointed out before printing', (await text('dialog.adm-qr')).includes('test address'))
  await setValue('dialog.adm-qr input', 'not an address')
  await sleep(150)
  check('qr: a wrong address shows a plain message and no code', (await text('dialog.adm-qr [role=alert]')).includes('does not look like a website address') && (await js(`document.querySelector('dialog.adm-qr .adm-qr-figure') === null`)) && (await buttonState('Download PNG')) === 'missing')
  await setValue('dialog.adm-qr input', 'www.example.com')
  await waitFor(`document.querySelector('dialog.adm-qr figcaption')?.textContent === 'https://www.example.com/'`)
  check('qr: a typed name becomes a full address, with its own code and no test notice', (await qrPath()) === websiteQrPath(websiteQrMatrix('https://www.example.com/')) && !(await text('dialog.adm-qr')).includes('test address'))
  await shot('admin-1440-qr')
  await js(`[...document.querySelectorAll('dialog.adm-qr button')].find((b) => b.textContent.trim() === 'Download PNG').click()`)
  const pngFile = path.join(downloads, 'qr-code-example.com.png')
  check('qr: Download PNG saves a picture', await waitForFile(pngFile))
  await sleep(300)
  const pngInfo = fs.existsSync(pngFile) ? await sharp(pngFile).metadata() : {}
  check('qr: the PNG is a large square picture', pngInfo.format === 'png' && pngInfo.width === pngInfo.height && pngInfo.width >= 1000, JSON.stringify({ format: pngInfo.format, width: pngInfo.width, height: pngInfo.height }))
  check('qr: a QR reader opens the right address from the PNG', fs.existsSync(pngFile) && (await scanQrFile(pngFile)) === 'https://www.example.com/')
  await js(`[...document.querySelectorAll('dialog.adm-qr button')].find((b) => b.textContent.trim() === 'Download SVG').click()`)
  const svgFile = path.join(downloads, 'qr-code-example.com.svg')
  check('qr: Download SVG saves a file', await waitForFile(svgFile))
  await sleep(300)
  check('qr: a QR reader opens the right address from the SVG', fs.existsSync(svgFile) && (await scanQrFile(svgFile)) === 'https://www.example.com/')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true })
  await sleep(300)
  check('mobile: the QR dialog fits the screen', (await js(`(() => { const r = document.querySelector('dialog.adm-qr').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && document.documentElement.scrollWidth <= document.documentElement.clientWidth })()`)))
  await shot('admin-390-qr')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await js(`document.querySelector('dialog.adm-qr [aria-label=Close]').click()`)
  await sleep(150)
  check('qr: Close closes the dialog', (await js(`document.querySelector('dialog[open]') === null`)))
  await clickButton('Website QR code')
  await waitFor(`document.querySelector('dialog.adm-qr[open] .adm-qr-figure path')`)
  check('qr: the address used for a download is remembered in this browser', (await qrAddress()) === 'https://www.example.com/')
  await js(`localStorage.removeItem('braunwork.websiteQrAddress'); document.querySelector('dialog.adm-qr [aria-label=Close]').click()`)
  await sleep(150)
  await clickTab('Contact')
  await waitFor(`document.querySelector('#website-contact-email')`)
  check('admin: form shows saved Contact values', (await js(`document.querySelector('#website-contact-email').value`)) === 'braunwork.hcorp@gmail.com')
  check('admin: no "not yet confirmed" notice', !/not yet confirmed|unconfirmed/i.test(await bodyText()))
  await waitFor(`document.querySelector('.adm-w-history')?.innerText.includes('Initial content')`)
  const history = await text('.adm-w-history')
  check('admin: history shows names with labels', history.includes('Other Admin Person (Admin)') && history.includes('Initial content'), history.slice(0, 200))
  check('admin: Save draft disabled with no changes', (await buttonState('Save draft')) === 'disabled')
  check('admin: Preview disabled while draft matches website', (await buttonState('Preview draft')) === 'disabled')
  await shot('admin-1440-initial')

  // Opening and leaving every section without an edit never asks about
  // unsaved edits (the fake API returns fields in the database's order).
  const dialogOpen = () => js(`Boolean(document.querySelector('dialog[open]'))`)
  for (const [title, key] of [['Footer', 'footer'], ['Home', 'home'], ['About', 'about'], ['Services', 'services'], ['Materials', 'materials'], ['Process', 'process'], ['Reviews', 'reviews'], ['Contact', 'contact']]) {
    await clickTab(title)
    await sleep(150)
    const asked = await dialogOpen()
    if (asked) await clickDialog('Leave without saving')
    const loaded = await waitFor(`document.querySelector('[role=tab][aria-selected=true]')?.textContent.startsWith(${JSON.stringify(title)}) && Boolean(document.querySelector('.adm-w-form [id^=website-${key}-], .adm-w-form .adm-w-photo'))`)
    await sleep(150)
    check(`untouched: opening ${title} asks nothing and shows no unsaved edits`, loaded && !asked && (await buttonState('Save draft')) === 'disabled' && (await buttonState('Undo edits')) === 'disabled' && !(await text('.adm-w-form')).toUpperCase().includes('CHANGED'), `asked=${asked} loaded=${loaded}`)
  }

  // The photos of each section sit in its own tab (there is no separate
  // Photos tab); opening them untouched asks nothing either.
  const spotTags = []
  for (const [title, part, count] of [['Home', 'Photos & video', 7], ['About', 'Photos', 4], ['Services', 'Photos', 6], ['Materials', 'Photos', 6], ['Process', 'Photos', 1], ['Reviews', 'Photos', 1], ['Contact', 'Photos', 1]]) {
    await clickTab(title)
    await sleep(150)
    let asked = await dialogOpen()
    if (asked) await clickDialog('Leave without saving')
    await waitFor(`document.querySelector('[role=tab][aria-selected=true]')?.textContent.startsWith(${JSON.stringify(title)}) && document.querySelector('.adm-w-part')`)
    await clickPart(part)
    await sleep(150)
    if (await dialogOpen()) { asked = true; await clickDialog('Leave without saving') }
    const loaded = await waitFor(`document.querySelector('#website-form-heading')?.textContent === ${JSON.stringify(`${title} · ${part}`)} && document.querySelectorAll('${P}').length === ${count}`)
    await sleep(150)
    spotTags.push(...await js(`[...document.querySelectorAll('${P} legend .adm-tag')].map((t) => t.textContent.trim())`))
    check(`untouched: ${title} shows its own ${count} photo spot${count === 1 ? '' : 's'} and asks nothing`, loaded && !asked && (await buttonState('Save draft')) === 'disabled' && (await buttonState('Undo edits')) === 'disabled' && !(await text('.adm-w-form')).toUpperCase().includes('CHANGED'), `asked=${asked} loaded=${loaded}`)
  }
  await clickTab('Services')
  await sleep(150)
  if (await dialogOpen()) await clickDialog('Leave without saving')
  await waitFor(`document.querySelector('#website-services-heading')`)
  await openBlock('Service tiles')
  check('photos: each service tile shows its photo in the text part', (await js(`document.querySelectorAll('.adm-w-block.is-open .adm-w-item-photo img').length`)) === 6)
  await js(`[...document.querySelectorAll('.adm-w-block.is-open .adm-w-item')][2].querySelector('.adm-w-item-photo button').click()`)
  await waitFor(`document.querySelector('#website-form-heading')?.textContent === 'Services · Photos' && document.querySelector('#website-spot-services-2')`)
  await sleep(300)
  check('photos: "Change photo" of tile 3 opens the photos part at Tile 3', (await inViewport('#website-spot-services-2')) && (await js(`document.querySelector('#website-spot-services-2 legend').textContent.startsWith('Tile 3')`)))
  check('photos: the photos part is grouped by the parts of the section', (await js(`[...document.querySelectorAll('.adm-w-group-h')].map((h) => h.firstChild.textContent).join(',')`)) === 'Service tiles')
  await clickTab('About')
  await sleep(150)
  if (await dialogOpen()) await clickDialog('Leave without saving')
  await waitFor(`document.querySelector('#website-about-heading')`)
  await openBlock('Team')
  check('photos: a part without a list shows its photo small (About → Team: the empty team photo)', (await text('.adm-w-block.is-open .adm-w-strip')).includes('Team photo') && (await text('.adm-w-block.is-open .adm-w-strip')).includes('Empty'))
  await clickPart('Photos')
  await waitFor(`document.querySelector('#website-form-heading')?.textContent === 'About · Photos'`)
  check('photos: About photos are grouped by part', (await js(`[...document.querySelectorAll('.adm-w-group-h')].map((h) => h.firstChild.textContent).join(',')`)) === 'Two photos and the badge,Vision and Mission,Team')
  check('photos: 26 spots across the tabs, 25 with a sample photo and one empty (team photo)', spotTags.length === 26 && spotTags.filter((t) => t === 'Sample photo').length === 25 && spotTags.filter((t) => t === 'Empty').length === 1, spotTags.join(','))
  await clickTab('Footer')
  await waitFor(`document.querySelector('#website-footer-company_name')`)
  check('photos: the Footer tab, which has no photos, has no photos part', (await js(`document.querySelector('.adm-w-part') === null`)))
  await clickTab('Contact')
  await waitFor(`document.querySelector('#website-contact-location')`)

  await setValue('#website-contact-location', 'Imus City, Cavite, Philippines')
  await sleep(150)
  check('admin: changed field is tagged', (await bodyText()).includes('CHANGED') || (await text('.adm-w-form')).includes('Changed'))
  check('admin: no confirm checkboxes', (await js(`document.querySelectorAll('.adm-w-form input[type=checkbox]').length`)) === 0)
  await setValue('#website-contact-email', 'bad-email')
  await sleep(150)
  check('admin: invalid email blocks saving with a message', (await buttonState('Save draft')) === 'disabled' && (await bodyText()).includes('Enter a valid email address.'))
  await setValue('#website-contact-email', 'braunwork.hcorp@gmail.com')
  await sleep(150)
  check('admin: preview blocked while edits are unsaved', (await buttonState('Preview draft')) === 'disabled')
  await clickButton('Save draft')
  await waitFor(`document.body.innerText.includes('Draft saved.')`)
  // The page shows the notice, then reloads the document and history; wait
  // for that reload (the checks below are unchanged).
  await waitFor(`document.body.innerText.includes('Draft differs from the website') &&
    (document.querySelector('.adm-w-history li')?.textContent ?? '').includes('Current draft')`)
  check('admin: save shows notice and marks draft', (await bodyText()).includes('Draft differs from the website'))
  check('admin: still no confirmation notice after saving', !/not yet confirmed|unconfirmed/i.test(await bodyText()))
  const latest = await js(`document.querySelector('.adm-w-history li')?.innerText ?? ''`)
  check('admin: newest history entry is "You"', latest.includes('You') && latest.includes('Current draft'), latest)

  await clickWhenReady('Preview draft')
  await waitFor(`document.querySelector('.adm-w-preview')`)
  const previewText = await text('.adm-w-preview')
  check('preview: real Contact section shows the draft location', previewText.includes('Imus City, Cavite, Philippines') && previewText.includes('+63 905 452 8100'))
  check('preview: real Footer bottom line built from the draft location', previewText.toUpperCase().includes('IMUS CITY · CAVITE · PHILIPPINES'))
  check('preview: preview area is inert (form cannot be used)', await js(`document.querySelector('.adm-w-preview').inert === true`))
  check('preview: form is locked while preview is open', await js(`document.querySelector('.adm-w-form fieldset').disabled`))
  check('preview: no confirmation warning before publishing', !/confirmed by the company/i.test(await text('.adm-w-publish')))
  await shot('admin-1440-preview')
  await shot('admin-1440-preview-area', '.adm-w-preview-card')

  await clickButton('Publish to website')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('publish: dialog says visitors see it at once, no confirmation warning', (await text('dialog[open]')).includes('Visitors see the new content as soon as you publish.') && !/confirmed by the company/i.test(await text('dialog[open]')))
  await shot('admin-1440-publish-dialog')
  await clickDialog('Publish now')
  await waitFor(`document.body.innerText.includes('Contact published.')`)
  check('publish: success notice and draft matches website', (await bodyText()).includes('Matches the website'))
  const publicData = await js(`fetch('/api/website/content').then((r) => r.json())`)
  check('publish: public content now has the new location', publicData.data.contact.location === 'Imus City, Cavite, Philippines')

  // Conflict: someone else saves meanwhile.
  await setValue('#website-contact-instagram_handle', 'braunwork.new')
  await sleep(100)
  await js(`fetch('/__test/bump')`)
  await clickButton('Save draft')
  await waitFor(`document.body.innerText.includes('changed meanwhile')`)
  check('conflict: clear message and Reload latest button', (await buttonState('Reload latest')) === 'enabled')
  check('conflict: user edits kept in the form', (await js(`document.querySelector('#website-contact-instagram_handle').value`)) === 'braunwork.new')
  await clickButton('Reload latest')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('conflict: reload asks before losing edits', (await text('dialog[open]')).includes('unsaved edits'))
  await clickDialog('Reload and lose edits')
  await waitFor(`document.querySelector('#website-contact-instagram_handle')?.value === 'braunwork.h'`)
  check('conflict: reload shows latest saved values', (await js(`document.querySelector('#website-contact-instagram_handle').value`)) === 'braunwork.h')

  // Restore an older version (admin only).
  const restoreButtons = await js(`[...document.querySelectorAll('.adm-w-history button')].filter((b) => b.textContent.trim() === 'Restore as draft').length`)
  check('restore: offered to admins on non-current versions', restoreButtons >= 1)
  await js(`[...document.querySelectorAll('.adm-w-history li')].find((li) => li.textContent.includes('Other Admin Person')).querySelector('button:nth-of-type(2)').click()`)
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Restore as draft')
  await waitFor(`document.body.innerText.includes('Version restored')`)
  // Notice first, then the reload: wait for the reloaded form (check unchanged).
  await waitFor(`document.querySelector('#website-contact-location')?.value === 'Old Location, Cavite'`)
  check('restore: draft now holds the old location', (await js(`document.querySelector('#website-contact-location').value`)) === 'Old Location, Cavite')

  // Discard (back to published).
  await clickWhenReady('Discard draft')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('discard: dialog says the draft stays in history', (await text('dialog[open]')).includes('stays in the version history'))
  await clickDialog('Discard draft')
  await waitFor(`document.body.innerText.includes('Draft discarded.')`)
  await waitFor(`document.querySelector('#website-contact-location')?.value === 'Imus City, Cavite, Philippines'`)
  check('discard: form back to published content', (await js(`document.querySelector('#website-contact-location').value`)) === 'Imus City, Cavite, Philippines')

  // Footer tab.
  await clickTab('Footer')
  await waitFor(`document.querySelector('#website-footer-service_labels')?.value.split(String.fromCharCode(10)).length === 6`)
  check('footer: services list one per line', (await js(`document.querySelector('#website-footer-service_labels').value.split('\\n').length`)) === 6)

  // ---- Page sections ----
  // Home: edit the headline, save, preview through the real Home section, publish.
  await clickTab('Home')
  await waitFor(`document.querySelector('#website-home-hero_title')`)
  await openBlock('Large photos behind the hero')
  const slideItems = await js(`document.querySelectorAll('.adm-w-item').length`)
  const slideNote = await text('.adm-w-block.is-open .adm-notice')
  await openBlock('Three cards under the hero')
  check('home: four photo captions and three cards, each in its part', slideItems === 4 && (await js(`document.querySelectorAll('.adm-w-item').length`)) === 3, `${slideItems}`)
  check('home: with no video, the large photos part says visitors page through them', slideNote.includes('Visitors page through these four photos'), slideNote)
  check('home: fixed lists have no add or remove buttons', (await js(`[...document.querySelectorAll('.adm-w-form button')].filter((b) => /^(Add|Remove|Move)/.test(b.textContent.trim())).length`)) === 0)
  await openBlock('Hero — top of the page')
  await setValue('#website-home-hero_title', '')
  await sleep(150)
  check('home: an empty required value blocks saving with a message', (await buttonState('Save draft')) === 'disabled' && (await text('.adm-w-form')).includes('Required.'))
  await openBlock('Three cards under the hero')
  check('home: a closed part with a problem says so, and the message names it', (await text('.adm-w-block:not(.is-open) .adm-w-block-h')).toUpperCase().includes('NEEDS CORRECTING') && (await text('.adm-w-form')).includes('See: Hero — top of the page.'))
  await setValue('#website-home-cards-1-title', 'Checked card title')
  await openBlock('Hero — top of the page')
  await setValue('#website-home-hero_title', 'Design. Build. Checked.')
  await sleep(150)
  const cardsHead = await js(`[...document.querySelectorAll('.adm-w-block-h')].find((h) => h.querySelector('.t').textContent === 'Three cards under the hero').innerText`)
  check('home: a part with an edit is tagged in its heading', cardsHead.toUpperCase().includes('CHANGED'), cardsHead)
  await clickButton('Save draft')
  await waitFor(`document.body.innerText.includes('Draft saved.')`)
  await waitFor(`document.body.innerText.includes('Draft differs from the website')`)
  const homeEntry = await js(`document.querySelector('.adm-w-history li')?.innerText ?? ''`)
  check('home: history names the changed values', homeEntry.includes('Changed:') && homeEntry.includes('Big heading') && homeEntry.includes('Three cards'), homeEntry)
  await clickWhenReady('Preview draft')
  await waitFor(`document.querySelector('.adm-w-preview')`)
  const homePreview = await text('.adm-w-preview')
  check('home: preview shows the real Home section with the draft text', homePreview.toUpperCase().includes('DESIGN. BUILD. CHECKED.') && homePreview.toUpperCase().includes('CHECKED CARD TITLE'), homePreview.slice(0, 200))
  check('home: preview keeps the sample photo labels', (await js(`document.querySelectorAll('.adm-w-preview .bw-sample, .adm-w-preview [class*=sample]').length`)) > 0)
  await shot('admin-1440-home-preview', '.adm-w-preview-card')
  await clickButton('Publish to website')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Publish now')
  await waitFor(`document.body.innerText.includes('Home published.')`)
  const publishedHome = await js(`fetch('/api/website/content').then((r) => r.json())`)
  check('home: public content has the new headline', publishedHome.data.home.hero_title === 'Design. Build. Checked.')

  // Reviews: add one, hide one, reorder, remove.
  await clickTab('Reviews')
  await waitFor(`document.querySelector('#website-reviews-heading')`)
  await openBlock('Client reviews')
  await waitFor(`document.querySelector('#website-reviews-reviews-0-author')`)
  check('reviews: each entry is headed with its name', (await js(`document.querySelector('.adm-w-item legend').textContent`)).includes('·'))
  const reviewCount = await js(`document.querySelectorAll('[id^=website-reviews-reviews-][id$=-author]').length`)
  await js(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add review').click()`)
  await sleep(150)
  check('reviews: Add review adds an empty entry', (await js(`document.querySelectorAll('[id^=website-reviews-reviews-][id$=-author]').length`)) === reviewCount + 1)
  check('reviews: an empty entry blocks saving', (await buttonState('Save draft')) === 'disabled' && (await text('.adm-w-form')).includes('Required.'))
  await setValue(`#website-reviews-reviews-${reviewCount}-author`, 'Check Person')
  await setValue(`#website-reviews-reviews-${reviewCount}-quote`, 'First line of the check review.\nSecond line.')
  await js(`document.querySelector('#website-reviews-reviews-0-hidden').click()`)
  await sleep(150)
  check('reviews: a hidden review is marked in the form', (await js(`document.querySelector('.adm-w-item.is-hidden')?.innerText ?? ''`)).toUpperCase().includes('HIDDEN'))
  const firstAuthor = await js(`document.querySelector('#website-reviews-reviews-0-author').value`)
  const secondAuthor = await js(`document.querySelector('#website-reviews-reviews-1-author').value`)
  await js(`document.querySelector('[aria-label="Move review 2 up"]').click()`)
  await sleep(150)
  check('reviews: Move up changes the order', (await js(`document.querySelector('#website-reviews-reviews-0-author').value`)) === secondAuthor && (await js(`document.querySelector('#website-reviews-reviews-1-author').value`)) === firstAuthor)
  await clickButton('Save draft')
  await waitFor(`document.body.innerText.includes('Draft saved.')`)
  await waitFor(`document.body.innerText.includes('Draft differs from the website')`)
  await clickWhenReady('Preview draft')
  await waitFor(`document.querySelector('.adm-w-preview')`)
  const reviewsPreview = await js(`document.querySelector('.adm-w-preview-card').textContent`)
  check('reviews: preview lists every shown review, not the hidden one', reviewsPreview.includes('Check Person') && reviewsPreview.includes(secondAuthor) && !reviewsPreview.includes(firstAuthor), firstAuthor)
  check('reviews: preview keeps the line break of a review', (await js(`[...document.querySelectorAll('.adm-w-preview-list li')].some((li) => li.innerText.includes('First line of the check review.\\nSecond line.'))`)))
  await shot('admin-1440-reviews-preview', '.adm-w-preview-card')
  await clickButton('Close preview')
  await sleep(150)
  await js(`document.querySelector('[aria-label="Remove review ${reviewCount + 1}"]').click()`)
  await sleep(150)
  check('reviews: Remove takes the entry out', (await js(`document.querySelectorAll('[id^=website-reviews-reviews-][id$=-author]').length`)) === reviewCount)
  await clickButton('Undo edits')
  await shot('admin-1440-reviews')

  // The other sections load, validate and can be previewed.
  for (const [title, key, fieldId] of [['About', 'about', 'heading'], ['Services', 'services', 'heading'], ['Materials', 'materials', 'heading'], ['Process', 'process', 'heading']]) {
    await clickTab(title)
    await sleep(150)
    if (await dialogOpen()) { check(`${key}: no question about unsaved edits when nothing was edited`, false); await clickDialog('Leave without saving') }
    await waitFor(`document.querySelector('#website-${key}-${fieldId}')`)
    const original = await js(`document.querySelector('#website-${key}-${fieldId}').value`)
    check(`${key}: form loads with no errors`, original.length > 0 && !(await text('.adm-w-form')).includes('Required.') && (await js(`document.querySelectorAll('.adm-w-err').length`)) === 0)
    await setValue(`#website-${key}-${fieldId}`, `${original} checked`)
    await sleep(120)
    await clickButton('Save draft')
    const saved = await waitFor(`document.body.innerText.includes('Draft saved.')`)
    check(`${key}: draft saved`, saved, await js(`[...document.querySelectorAll('.adm-alert, .adm-w-err')].map((el) => el.innerText).join(' | ')`))
    await waitFor(`document.body.innerText.includes('Draft differs from the website')`)
    await clickWhenReady('Preview draft')
    await waitFor(`document.querySelector('.adm-w-preview')`)
    check(`${key}: preview shows the real section with the draft heading`, (await js(`document.querySelector('.adm-w-preview').textContent`)).includes(`${original} checked`))
    await shot(`admin-1440-${key}-preview`, '.adm-w-preview-card')
    await clickButton('Close preview')
    await sleep(120)
    await clickWhenReady('Discard draft')
    await waitFor(`document.querySelector('dialog[open]')`)
    await clickDialog('Discard draft')
    await waitFor(`document.body.innerText.includes('Draft discarded.')`)
    await waitFor(`document.querySelector('#website-${key}-${fieldId}')?.value === ${JSON.stringify('')} + ${JSON.stringify(original)}`)
  }

  // About: the core values with two texts (C.A.R.E.). The stored About
  // content is older than these fields; the form fills them in.
  await clickTab('About')
  await sleep(150)
  if (await dialogOpen()) { check('about: no question about unsaved edits when nothing was edited', false); await clickDialog('Leave without saving') }
  await waitFor(`document.querySelector('#website-about-heading')`)
  await openBlock('Core values (C.A.R.E.)')
  await waitFor(`document.querySelector('#website-about-core_values-0-title')`)
  const valueNames = await js(`[...document.querySelectorAll('[id^=website-about-core_values-][id$=-title]')].map((el) => el.value).join(',')`)
  check('about: four core values, each with a text for the team and one for stakeholders', valueNames === 'Craftsmanship,Accountability,Reliability,Excellence' && (await js(`document.querySelectorAll('[id^=website-about-core_values-][id$=-internal]').length + document.querySelectorAll('[id^=website-about-core_values-][id$=-external]').length`)) === 8, valueNames)
  check('about: the simple values list is hidden while the new list has entries', (await js(`document.querySelector('#website-about-values-0-title') === null`)) && (await buttonState('Save draft')) === 'disabled')
  await openBlock('Heading, introduction and story')
  const aboutHeading = await js(`document.querySelector('#website-about-heading').value`)
  await setValue('#website-about-heading', `${aboutHeading} again`)
  await sleep(120)
  await clickButton('Save draft')
  await waitFor(`document.body.innerText.includes('Draft saved.')`)
  await waitFor(`document.body.innerText.includes('Draft differs from the website')`)
  const storedAbout = await js(`fetch('/__test/website-draft?key=about').then((r) => r.json())`)
  check('about: saving another value leaves the untouched new fields out of the stored content', storedAbout.fields.includes('heading') && !storedAbout.fields.some((name) => name.startsWith('core_values')), storedAbout.fields.join(','))
  check('about: the open part stays open after saving', (await openBlockTitles()) === 'Heading, introduction and story')
  await openBlock('Core values (C.A.R.E.)')
  await waitFor(`document.querySelector('#website-about-core_values-0-internal')`)
  await setValue('#website-about-core_values-0-internal', 'Checked text for the team.')
  await sleep(120)
  await clickButton('Save draft')
  await waitFor(`document.querySelector('#website-about-core_values-0-internal')?.value === 'Checked text for the team.' && document.querySelector('.adm-w-history li')?.innerText.includes('Core values')`)
  const storedAbout2 = await js(`fetch('/__test/website-draft?key=about').then((r) => r.json())`)
  check('about: an edited core value is stored', storedAbout2.fields.includes('core_values'), storedAbout2.fields.join(','))
  await clickWhenReady('Preview draft')
  await waitFor(`document.querySelector('.adm-w-preview .bw-values-block')`)
  const valuesPreview = await js(`(() => { const block = document.querySelector('.adm-w-preview .bw-values-block'); return { letters: [...block.querySelectorAll('.rn')].map((el) => el.textContent.trim()).join(''), buttons: block.querySelectorAll('.bw-value-tabs button').length, shown: block.querySelector('.bw-value-texts .is-shown')?.textContent ?? '' } })()`)
  check('about: preview shows C.A.R.E. with two small buttons per value and the edited text', valuesPreview.letters === 'CARE' && valuesPreview.buttons === 8 && valuesPreview.shown === 'Checked text for the team.', JSON.stringify(valuesPreview))
  await shot('admin-1440-about-values-preview', '.adm-w-preview-card')
  await clickButton('Close preview')
  await sleep(120)
  await clickWhenReady('Discard draft')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Discard draft')
  await waitFor(`document.body.innerText.includes('Draft discarded.')`)

  // ---- Photos and the video, inside the tab of their section ----
  const openPhotos = async (title, part = 'Photos') => {
    await clickTab(title)
    await sleep(150)
    if (await dialogOpen()) await clickDialog('Leave without saving')
    await waitFor(`document.querySelector('[role=tab][aria-selected=true]')?.textContent.startsWith(${JSON.stringify(title)}) && document.querySelector('.adm-w-part')`)
    await clickPart(part)
    await sleep(150)
    if (await dialogOpen()) await clickDialog('Leave without saving')
    return waitFor(`document.querySelector('#website-form-heading')?.textContent === ${JSON.stringify(`${title} · ${part}`)} && document.querySelector('${P}')`)
  }
  await openPhotos('Home', 'Photos & video')
  check('photos: no description or focus fields before an upload', (await js(`document.querySelectorAll('.adm-w-photo select, .adm-w-photo input[type=text]').length`)) === 0)
  await waitFor(`[...document.querySelectorAll('${P} .adm-w-photo-thumb img')].filter((img) => img.complete && img.naturalWidth > 0).length === 7`)
  check('photos: every sample spot of Home shows its sample photo', (await js(`[...document.querySelectorAll('${P} .adm-w-photo-thumb img')].filter((img) => img.complete && img.naturalWidth > 0).length`)) === 7, await js(`[...document.querySelectorAll('.adm-w-form legend')].map((l) => l.textContent).join('|')`))
  const firstFile = '[aria-label="Photo file for Large photo 1"]'
  await chooseFile(firstFile, 'notes.txt', 'text/plain')
  await waitFor(`document.querySelector('${P} [role=alert]')`)
  check('photos: a file that is not a photo is refused with a plain message', (await text(`${P} [role=alert]`)).includes('Use a JPEG, PNG or WebP photo.'))
  await chooseFile(firstFile, 'kitchen.jpg', 'image/jpeg')
  await waitFor(`document.querySelector('${P} legend .adm-tag')?.textContent.trim() === 'Your photo'`)
  await waitFor(`document.querySelector('${P} .adm-w-photo-thumb img')?.src.startsWith('blob:') && document.querySelector('${P} .adm-w-photo-thumb img').naturalWidth > 0`)
  check('photos: the uploaded photo is shown in its spot', (await js(`(() => { const img = document.querySelector('${P} .adm-w-photo-thumb img'); return img.src.startsWith('blob:') && img.naturalWidth === 640 })()`)))
  await sleep(150)
  check('photos: a photo without a description blocks saving', (await buttonState('Save draft')) === 'disabled' && (await text('.adm-w-form')).includes('Describe the photo in a few words.'))
  await setValue('#website-photos-home_slides-0-alt', 'Walnut kitchen with a stone island')
  await setSelect('#website-photos-home_slides-0-focus', 'top')
  await sleep(150)
  await clickButton('Save draft')
  const photoSaved = await waitFor(`document.body.innerText.includes('Draft saved.')`)
  check('photos: draft saved', photoSaved, await js(`[...document.querySelectorAll('.adm-alert, .adm-w-err')].map((el) => el.innerText).join(' | ')`))
  await waitFor(`document.body.innerText.includes('Draft differs from the website')`)
  check('photos: the page names the section with unpublished photo changes', (await text('.adm-w-card')).includes('Unpublished photo changes: Home.'))
  const draftPhotos = await js(`fetch('/api/website/content').then((r) => r.json())`)
  check('photos: nothing public before publishing', draftPhotos.data.photos.home_slides[0].image === '')
  const storedPhotos = await js(`fetch('/__test/website-draft?key=photos').then((r) => r.json())`)
  check('photos: a photo save leaves the untouched video field out of the stored content', storedPhotos.fields.includes('home_slides') && !storedPhotos.fields.includes('home_video'), storedPhotos.fields.join(','))
  await clickWhenReady('Preview draft')
  await waitFor(`document.querySelector('.adm-w-preview .bw-hero-img')?.src.startsWith('blob:')`)
  const previewHero = await js(`(() => { const img = document.querySelector('.adm-w-preview .bw-hero-img'); return { src: img.src.slice(0, 5), alt: img.alt, position: img.style.objectPosition } })()`)
  check('photos: preview shows the uploaded photo in the real Home section', previewHero.src === 'blob:' && previewHero.alt === 'Walnut kitchen with a stone island' && /top| 0%$/.test(previewHero.position), JSON.stringify(previewHero))
  check('photos: preview drops the sample label on the uploaded photo only', (await js(`document.querySelector('.adm-w-preview .bw-hero-sample') === null && document.querySelectorAll('.adm-w-preview .bw-sample').length > 0`)))
  check('photos: preview shows this section only, and no video while none is uploaded', (await js(`Boolean(document.querySelector('.adm-w-preview #home')) && !document.querySelector('.adm-w-preview #about') && !document.querySelector('.adm-w-preview video')`)))
  await shot('admin-1440-photos-preview', '.adm-w-preview-card')
  await clickButton('Close preview')
  await sleep(150)

  // A photo of another section: saved into the same draft, and the preview
  // says that publishing covers both sections.
  await openPhotos('About')
  check('photos: the About tab shows only its own four spots', (await js(`document.querySelectorAll('.adm-w-photo').length`)) === 4 && (await buttonState('Save draft')) === 'disabled')
  await chooseFile('[aria-label="Photo file for Main photo"]', 'workshop.jpg', 'image/jpeg')
  await waitFor(`document.querySelector('#website-photos-about-0-alt')`)
  await setValue('#website-photos-about-0-alt', 'Workshop bench with tools')
  await sleep(150)
  await clickButton('Save draft')
  await waitFor(`document.body.innerText.includes('Draft saved.')`)
  await waitFor(`document.body.innerText.includes('Unpublished photo changes: Home, About.')`)
  await clickWhenReady('Preview draft')
  await waitFor(`document.querySelector('.adm-w-preview #about img[src^="blob:"]')`)
  const aboutPreview = await text('.adm-w-preview-card')
  check('photos: the About preview shows About only and says Home is published with it', (await js(`Boolean(document.querySelector('.adm-w-preview #about')) && !document.querySelector('.adm-w-preview #home')`)) && aboutPreview.includes('unpublished photo changes of Home'), aboutPreview.slice(0, 200))
  await clickButton('Publish to website')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('photos: the publish question names the other section too', (await text('dialog[open]')).includes('also publishes the unpublished photo changes of Home'))
  await clickDialog('Publish now')
  await waitFor(`document.body.innerText.includes('About · Photos published.')`)
  const publishedPhotos = await js(`fetch('/api/website/content').then((r) => r.json())`)
  const photoId = publishedPhotos.data.photos.home_slides[0].image
  check('photos: public content names both uploaded photos', /^[0-9a-f-]{36}$/.test(photoId) && publishedPhotos.data.photos.home_slides[0].focus === 'top' && /^[0-9a-f-]{36}$/.test(publishedPhotos.data.photos.about[0].image))
  check('photos: the published photo is served without a login', (await js(`fetch('/api/website/photos/${photoId}', { credentials: 'omit' }).then((r) => r.status + ' ' + r.headers.get('content-type'))`)) === '200 image/jpeg')
  check('photos: an unknown photo is not served', (await js(`fetch('/api/website/photos/00000000-0000-4000-8000-000000000000').then((r) => r.status)`)) === 404)
  await shot('admin-1440-photos')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true })
  await sleep(400)
  check('mobile: photos form has no horizontal overflow', !(await js('document.documentElement.scrollWidth > document.documentElement.clientWidth')))
  await shot('admin-390-photos')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  // The public website shows the published photo, without the sample label.
  await send('Page.navigate', { url: `${ON}/` })
  await waitFor(`document.querySelector('#home .bw-hero-img')?.src.includes('/api/website/photos/')`)
  await waitFor(`document.querySelector('#home .bw-hero-img').naturalWidth > 0`)
  const publicHero = await js(`(() => { const img = document.querySelector('#home .bw-hero-img'); return { src: new URL(img.src).pathname, alt: img.alt, width: img.naturalWidth, sample: Boolean(document.querySelector('#home .bw-hero-sample')) } })()`)
  check('photos: the public Home section shows the published photo, no sample label', publicHero.src === `/api/website/photos/${photoId}` && publicHero.alt === 'Walnut kitchen with a stone island' && publicHero.width === 640 && !publicHero.sample, JSON.stringify(publicHero))
  check('photos: the other public photos keep their sample labels', (await js(`document.querySelectorAll('.bw-sample').length`)) > 5)
  await shot('public-1440-home-photo', '#home')
  await login(ON, 'admin@example.com')
  await waitFor(overviewReady)
  await openPhotos('Home', 'Photos & video')
  await waitFor(`document.querySelector('#website-photos-home_slides-0-alt')`)
  await clickButton('Use the sample photo again')
  await sleep(150)
  check('photos: "Use the sample photo again" puts the sample back in the form', (await js(`document.querySelector('${P} legend .adm-tag').textContent.trim()`)) === 'Sample photo' && (await buttonState('Save draft')) === 'enabled')
  await clickButton('Undo edits')
  await sleep(150)

  // ---- The Home background video ----
  const V = '.adm-w-video'
  const videoFile = '[aria-label="Video file for the background video"]'
  check('video: the Home tab has one video spot, empty at first', (await js(`document.querySelectorAll('${V}').length`)) === 1 && (await js(`document.querySelector('${V} video') === null && document.querySelectorAll('${V} input[type=text]').length === 0`)))
  await chooseFile(videoFile, 'notes.txt', 'text/plain')
  await waitFor(`document.querySelector('${V} [role=alert]')`)
  check('video: a file that is not a video is refused with a plain message', (await text(`${V} [role=alert]`)).includes('Use an MP4 or MOV video.'))
  await chooseVideo(videoFile)
  await waitFor(`document.querySelector('${V} legend .adm-tag')?.textContent.trim() === 'Your video'`)
  await waitFor(`document.querySelector('${V} video')?.src.startsWith('blob:') && document.querySelector('${V} video').readyState >= 1`)
  check('video: the uploaded video is shown in its spot', (await js(`(() => { const v = document.querySelector('${V} video'); return v.src.startsWith('blob:') && v.videoWidth === 640 && v.muted })()`)))
  await sleep(150)
  check('video: a video without a description blocks saving', (await buttonState('Save draft')) === 'disabled' && (await text('.adm-w-form')).includes('Describe the video in a few words.'))
  await setValue('#website-photos-home_video-0-alt', 'Test pattern video')
  await setValue('#website-photos-home_video-0-caption', 'Checked caption')
  await sleep(150)
  await clickButton('Save draft')
  const videoSaved = await waitFor(`document.body.innerText.includes('Draft saved.')`)
  check('video: draft saved', videoSaved, await js(`[...document.querySelectorAll('.adm-alert, .adm-w-err')].map((el) => el.innerText).join(' | ')`))
  await waitFor(`document.body.innerText.includes('Draft differs from the website')`)
  const draftVideo = await js(`fetch('/api/website/content').then((r) => r.json())`)
  check('video: nothing public before publishing', !draftVideo.data.photos.home_video?.[0]?.video)
  await clickWhenReady('Preview draft')
  await waitFor(`document.querySelector('.adm-w-preview video.bw-hero-video')?.src.startsWith('blob:')`)
  await waitFor(`document.querySelector('.adm-w-preview video.bw-hero-video').readyState >= 2`)
  const previewVideo = await js(`(() => { const v = document.querySelector('.adm-w-preview video.bw-hero-video'); const card = document.querySelector('.adm-w-preview .bw-hero-film'); return { label: v.getAttribute('aria-label'), muted: v.muted, loop: v.loop, card: card?.innerText.trim() ?? '', slider: Boolean(document.querySelector('.adm-w-preview .bw-hero-slider .num')) } })()`)
  check('video: preview plays the uploaded video in the real Home section, with its caption and no "Silent video" text', previewVideo.label === 'Test pattern video' && previewVideo.muted && previewVideo.loop && previewVideo.card.toUpperCase() === 'CHECKED CAPTION' && !previewVideo.slider, JSON.stringify(previewVideo))
  await shot('admin-1440-video-preview', '.adm-w-preview-card')
  await clickButton('Publish to website')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Publish now')
  await waitFor(`document.body.innerText.includes('Home · Photos & video published.')`)
  const publishedVideo = await js(`fetch('/api/website/content').then((r) => r.json())`)
  const videoId = publishedVideo.data.photos.home_video[0].video
  check('video: public content names the uploaded video', /^[0-9a-f-]{36}$/.test(videoId) && publishedVideo.data.photos.home_video[0].caption === 'Checked caption')
  check('video: the published video and its still picture are served without a login', (await js(`Promise.all(['', '/poster'].map((part) => fetch('/api/website/videos/${videoId}' + part, { credentials: 'omit' }).then((r) => r.status + ' ' + r.headers.get('content-type')))).then((all) => all.join(' | '))`)) === '200 video/mp4 | 200 image/jpeg')
  check('video: an unknown video is not served', (await js(`fetch('/api/website/videos/00000000-0000-4000-8000-000000000000').then((r) => r.status)`)) === 404)
  await shot('admin-1440-video')
  await send('Page.navigate', { url: `${ON}/` })
  await waitFor(`document.querySelector('#home video.bw-hero-video')?.src.includes('/api/website/videos/')`)
  await waitFor(`document.querySelector('#home video.bw-hero-video').readyState >= 2`)
  const publicVideo = await js(`(() => { const v = document.querySelector('#home video.bw-hero-video'); return { src: new URL(v.src).pathname, poster: new URL(v.poster).pathname, width: v.videoWidth, card: document.querySelector('#home .bw-hero-film').innerText.trim(), text: document.querySelector('#home').innerText } })()`)
  check('video: the public Home section plays the published video', publicVideo.src === `/api/website/videos/${videoId}` && publicVideo.poster === `/api/website/videos/${videoId}/poster` && publicVideo.width === 640 && publicVideo.card.toUpperCase() === 'CHECKED CAPTION', JSON.stringify({ ...publicVideo, text: undefined }))
  check('video: the public page does not say "Silent video"', !/silent video/i.test(publicVideo.text))
  await sleep(1500)
  check('video: the published video starts by itself on the public page', await js(`(() => { const v = document.querySelector('#home video.bw-hero-video'); return !v.paused && v.currentTime > 0 })()`))
  await shot('public-1440-home-video', '#home')
  await login(ON, 'admin@example.com')
  await waitFor(overviewReady)
  await openPhotos('Home', 'Photos & video')
  await waitFor(`document.querySelector('#website-photos-home_video-0-alt')`)
  await clickButton('Remove video')
  await sleep(150)
  check('video: "Remove video" empties the spot in the form', (await js(`document.querySelector('${V} video') === null && document.querySelector('#website-photos-home_video-0-alt') === null`)) && (await buttonState('Save draft')) === 'enabled')
  await clickButton('Undo edits')
  await sleep(150)
  await clickPart('Text')
  await waitFor(`document.querySelector('#website-form-heading')?.textContent === 'Home' && document.querySelector('.adm-w-block')`)
  await openBlock('Hero — top of the page')
  check('video: the hero part shows the video small, as yours', (await text('.adm-w-block.is-open .adm-w-strip')).includes('Your video'))
  await openBlock('Large photos behind the hero')
  check('video: the large photos part says visitors do not see them while the video is set', (await text('.adm-w-block.is-open .adm-notice')).includes('A background video is set'))
  await waitFor(`document.querySelector('.adm-w-live video.bw-hero-video')`)
  check('video: the live picture shows the video', await js(`Boolean(document.querySelector('.adm-w-live video.bw-hero-video'))`))

  // Mobile layout: a long form with lists.
  await clickTab('Reviews')
  await waitFor(`document.querySelector('#website-reviews-heading')`)
  await openBlock('Client reviews')
  await waitFor(`document.querySelector('#website-reviews-reviews-0-author')`)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true })
  await sleep(400)
  check('mobile: reviews form has no horizontal overflow', !(await js('document.documentElement.scrollWidth > document.documentElement.clientWidth')))
  await shot('admin-390-reviews')
  check('mobile: the live picture fits the screen width', (await js(`(() => { const r = document.querySelector('.adm-w-live').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 })()`)))
  await clickTab('Overview')
  await waitFor(overviewReady)
  await sleep(300)
  check('mobile: the overview has no horizontal overflow', !(await js('document.documentElement.scrollWidth > document.documentElement.clientWidth')))
  await shot('admin-390-overview')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await clickTab('Footer')
  await waitFor(`document.querySelector('#website-footer-service_labels')`)

  // Mobile layout.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true })
  await sleep(400)
  check('mobile: no horizontal overflow', !(await js('document.documentElement.scrollWidth > document.documentElement.clientWidth')))
  await shot('admin-390-footer')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  // ---- Staff with website access ----
  await login(ON, 'staff@example.com')
  await waitFor(overviewReady)
  await clickTab('Contact')
  await waitFor(`document.querySelector('#website-contact-email')`)
  const staffHistory = await text('.adm-w-history')
  check('staff: history shows labels only, no names', !/Sample Admin|Other Admin Person|Sample Editor/.test(staffHistory) && staffHistory.includes('Admin'), staffHistory.slice(0, 200))
  check('staff: no confirm checkboxes', (await js(`document.querySelectorAll('.adm-w-form input[type=checkbox]').length`)) === 0)
  await waitFor(`document.querySelector('.adm-w-live .adm-w-live-view .bw-c-list')`)
  check('staff: see how it looks beside the form (they cannot open the publish preview)', await js(`Boolean(document.querySelector('.adm-w-live .bw-c-list'))`))
  check('staff: no preview/publish or restore controls', (await buttonState('Preview draft')) === 'missing' && (await js(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Restore as draft')`)) === false)
  await setValue('#website-contact-location', 'Staff Edit, Cavite')
  await sleep(100)
  await clickButton('Save draft')
  await waitFor(`document.body.innerText.includes('Draft saved.')`)
  await waitFor(`document.body.innerText.includes('Draft differs from the website')`)
  check('staff: can save a draft', (await bodyText()).includes('Draft differs from the website'))
  await shot('staff-1440')

  // ---- Staff without website access ----
  await login(ON, 'viewer@example.com')
  await waitFor(`document.body.innerText.includes('No website access')`)
  check('viewer: told they have no website access', (await bodyText()).includes('Ask an administrator'))

  // ---- W1 switched off ----
  await login(OFF, 'admin@example.com')
  await waitFor(`document.body.innerText.includes('not switched on yet')`)
  check('off: page explains website management is off', (await bodyText()).includes('built-in content'))
  check('off: the QR code is still offered', (await buttonState('Website QR code')) === 'enabled')
  await shot('off-1440')

  // ---- A database that only has Contact and Footer ----
  if (W1ONLY) {
    await login(W1ONLY, 'admin@example.com')
    await waitFor(overviewReady)
    check('w1 only: the overview, Projects, and just the Contact and Footer tabs', (await tabTitles()) === 'Overview,Projects,Contact,Footer', await tabTitles())
    await clickTab('Contact')
    await waitFor(`document.querySelector('#website-contact-email')`)
    check('w1 only: Contact opens, without photos', (await js(`document.querySelector('.adm-w-part, .adm-w-strip') === null`)))
    await send('Page.navigate', { url: `${W1ONLY}/` })
    await waitFor(`document.querySelector('#home h1')`)
    check('w1 only: the public site shows its built-in Home text', (await text('#home h1')).toUpperCase().includes('BUILT ON EXPERIENCE.'))
  }

  // ---- A database that has the page sections but not the later fields ----
  if (W2ONLY) {
    await login(W2ONLY, 'admin@example.com')
    await waitFor(overviewReady)
    await clickTab('About')
    await waitFor(`document.querySelector('#website-about-heading')`)
    const heading = await js(`document.querySelector('#website-about-heading').value`)
    await setValue('#website-about-heading', `${heading} again`)
    await sleep(120)
    await clickButton('Save draft')
    check('older database: an ordinary About edit is still saved', await waitFor(`document.body.innerText.includes('Draft saved.')`), await js(`[...document.querySelectorAll('.adm-alert, .adm-w-err')].map((el) => el.innerText).join(' | ')`))
    await waitFor(`document.body.innerText.includes('Draft differs from the website')`)
    await openBlock('Core values (C.A.R.E.)')
    await waitFor(`document.querySelector('#website-about-core_values-0-internal')`)
    await setValue('#website-about-core_values-0-internal', 'Text the older database cannot store.')
    await sleep(120)
    await clickButton('Save draft')
    await waitFor(`document.querySelector('.adm-alert.is-error')`)
    check('older database: a core value edit is refused with a plain reason', (await text('.adm-alert.is-error')).includes('the database may not have the update for them yet'), await text('.adm-alert.is-error'))
    await send('Page.navigate', { url: `${W2ONLY}/` })
    await waitFor(`document.querySelector('#about .bw-values-block .bw-value-tabs')`)
    check('older database: the public site still shows the built-in core values', (await js(`[...document.querySelectorAll('#about .bw-values-block .rn')].map((el) => el.textContent.trim()).join('')`)) === 'CARE')
  }
} catch (error) {
  problems.push(`driver: ${error.message}`)
  // What the page showed when the driver stopped.
  try {
    problems.push(`page: ${await js(`[location.pathname, document.querySelector('#website-form-heading')?.textContent ?? '-', [...document.querySelectorAll('.adm-w-form legend, .adm-w-group-h, .adm-w-block-h .t')].map((el) => el.textContent).join(' | ').slice(0, 600)].join(' :: ')`)}`)
    await shot('driver-stopped')
  } catch { /* page not reachable */ }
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
