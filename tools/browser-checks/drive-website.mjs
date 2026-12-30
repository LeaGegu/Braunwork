// Drives the admin Website page in headless Edge against mock-api.mjs.
// The page works visual first: Overview (one card per section, drawn from
// the website) → a section (its parts as cards, the live picture beside
// them) → one item (a text part, a list entry or a photo spot).
// Usage: node tools/browser-checks/drive-website.mjs <baseUrlOn> <baseUrlOff> [outDir] [w1Only] [w2Only]
// (normally started by run.mjs). Every base URL must be http://127.0.0.1:<port>.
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
const q = (value) => JSON.stringify(value)
// The text of an element as written (labels styled in capitals compare as
// typed), with runs of white space made one space.
const text = (sel) => js(`(document.querySelector(${q(sel)})?.textContent ?? '').replace(/\\s+/g, ' ').trim()`)
// The text as a visitor reads it (line breaks, capitals from the styling).
const shown = (sel) => js(`document.querySelector(${q(sel)})?.innerText ?? ''`)
const bodyText = () => js('document.body.innerText')
const count = (sel) => js(`document.querySelectorAll(${q(sel)}).length`)
const exists = (sel) => js(`Boolean(document.querySelector(${q(sel)}))`)
const clickButton = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
// A click as a visitor makes it (a pressed and released mouse button): a
// browser lets a video start with its sound only after one of those.
const pressOn = async (selector) => {
  const at = await js(`(() => { const el = document.querySelector(${q(selector)}); if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
  if (!at) return false
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'left', clickCount: 1 })
  return true
}
const clickLabel = (label) => js(`(() => { const b = document.querySelector(${q(`[aria-label="${label}"]`)}); if (!b || b.disabled) return false; b.click(); return true })()`)
// The page ignores a click on a tab while it is working (the reload after a
// discard, a restore or a publish ends a moment after its notice shows), and
// marks the tabs as busy for that time: wait for it to end, then click once.
const clickTab = async (title) => {
  await waitFor(`!document.querySelector('[role=tablist][aria-busy=true]')`)
  return js(`(() => { const t = [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.trim() === ${q(title)}); if (!t) return false; t.click(); return true })()`)
}
const tabTitles = () => js(`[...document.querySelectorAll('[role=tab]')].map((t) => t.textContent.trim()).join(',')`)
const clickWhenReady = async (label) => { await waitFor(`[...document.querySelectorAll('button')].some((x) => x.textContent.trim() === ${q(label)} && !x.disabled)`); return clickButton(label) }
const clickDialog = (label) => js(`(() => { const b = [...document.querySelectorAll('dialog[open] button')].find((x) => x.textContent.trim() === ${q(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
const dialogOpen = () => exists('dialog[open]')
const buttonState = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)}); return b ? (b.disabled ? 'disabled' : 'enabled') : 'missing' })()`)
const noOverflow = () => js('document.documentElement.scrollWidth <= document.documentElement.clientWidth')
// A page of its own (a service, a material group, the team): scroll it
// through so every photo comes in and loads, then read each photo: its
// number and caption, whether the caption is its description, whether it is
// a sample or published, and whether it keeps its own shape: shown whole
// (the service's opening photo sits in a fixed upright frame, so it is left
// out; the team's opening photo may meet its height limit, the window's),
// and the photos of one row level, the same height and top.
async function readDetailPhotos(scope = 'body') {
  await js(`(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)) } window.scrollTo(0, 0) })()`)
  await waitFor(`[...document.querySelectorAll(${q(`${scope} .dp-sh`)})].every((sheet) => sheet.dataset.ready === 'yes')`)
  await waitFor(`[...document.querySelectorAll(${q(`${scope} figure.dp-ph img`)})].every((img) => img.complete && img.naturalWidth > 0)`)
  return js(`(() => { const figs = [...document.querySelectorAll(${q(`${scope} figure.dp-ph`)})]; return {
    caps: figs.map((f) => ((f.querySelector('.dp-n')?.textContent ?? '') + ' ' + (f.querySelector('.dp-c')?.textContent ?? '')).trim()).join('|'),
    own: figs.every((f) => (f.querySelector('.dp-c')?.textContent ?? '') === f.querySelector('img').alt && f.querySelector('img').alt !== ''),
    sample: figs.map((f) => (f.querySelector('.bw-sample') ? 1 : 0)).join(''),
    published: figs.map((f) => (f.querySelector('img').src.includes('/api/website/photos/') ? 1 : 0)).join(''),
    shapes: figs.every((f) => { if (f.matches('.dp-op .ld')) return true; const i = f.querySelector('img'); const r = i.getBoundingClientRect(); const cap = parseFloat(getComputedStyle(f.querySelector('.dp-fr')).maxHeight); return r.width > 0 && (Math.abs(i.naturalWidth / i.naturalHeight - r.width / r.height) < 0.02 || (f.matches('.ld') && cap > 0 && r.height >= cap - 1)) })
      && [...document.querySelectorAll(${q(`${scope} .dp-row`)})].every((row) => { const b = [...row.querySelectorAll('.dp-fr')].map((x) => x.getBoundingClientRect()); return b.every((x) => Math.abs(x.top - b[0].top) < 1.5 && Math.abs(x.height - b[0].height) < 1.5) }),
    inside: figs.every((f) => { const r = f.querySelector('img').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 }),
  } })()`)
}
// The band of the next service on a service's page: its first photos at
// one height, each whole, in the column (on a phone a sideways row that
// starts in the column).
async function readNextBand() {
  await js(`document.querySelector('.dp-nx')?.scrollIntoView({ block: 'center', behavior: 'instant' })`)
  await waitFor(`document.querySelector('.dp-nx .pw')?.dataset.ready === 'yes' && [...document.querySelectorAll('.dp-nx .fr img')].every((img) => img.complete && img.naturalWidth > 0)`)
  await sleep(900)
  return js(`(() => { const band = document.querySelector('.dp-nx'); const frames = [...band.querySelectorAll('.fr')]; const boxes = frames.map((f) => f.getBoundingClientRect()); const col = band.querySelector('.w').getBoundingClientRect(); const row = band.querySelector('.ph'); const scrolls = row.scrollWidth > row.clientWidth + 1; return {
    kick: band.querySelector('.kick')?.textContent ?? '', number: band.querySelector('.nb')?.textContent ?? '', name: band.querySelector('h2')?.textContent ?? '', to: band.querySelector('a.btn')?.getAttribute('href') ?? '', photos: row.getAttribute('href') ?? '', more: band.querySelector('.mo')?.textContent ?? '', frames: frames.length, scrolls,
    whole: frames.every((f) => { const i = f.querySelector('img'); const r = f.getBoundingClientRect(); return r.width > 0 && Math.abs(i.naturalWidth / i.naturalHeight - r.width / r.height) < 0.02 }),
    level: boxes.every((b) => Math.abs(b.top - boxes[0].top) < 1.5 && Math.abs(b.height - boxes[0].height) < 1.5),
    inside: scrolls ? boxes[0].left >= col.left - 1 && row.getBoundingClientRect().right <= innerWidth + 1 : boxes.every((b) => b.left >= col.left - 1 && b.right <= col.right + 1),
    height: Math.round(boxes[0]?.height ?? 0), total: frames.length + (Number((band.querySelector('.mo')?.textContent ?? '').match(/\\d+/)?.[0]) || 0),
  } })()`)
}
// The picture cards under a heading: where each leads, its name, its
// number and count on one level line in every row, every photo in the same
// upright frame (4:5), inside the column (on a phone a sideways row).
// The full-screen view's frame (owner, 2026-12-26: "the fixed frame so
// nothing is cropped"): steps through every photo of the open view and
// reads the frame's size and the photo inside it.
async function readViewerFrame(dialog) {
  const one = `(() => {
    const d = document.querySelector(${q(dialog + '[open]')}); const frame = d?.querySelector('.fr19 > .mt19'); const img = frame?.querySelector('img')
    if (!img || !img.complete || !img.naturalWidth) return null
    const f = frame.getBoundingClientRect(); const r = img.getBoundingClientRect(); const tag = frame.querySelector('.bw-sample')?.getBoundingClientRect()
    return { at: d.querySelector('.ct19').textContent.replace(/\\s/g, ''), w: Math.round(f.width), h: Math.round(f.height),
      own: Math.abs((r.width / r.height) / (img.naturalWidth / img.naturalHeight) - 1) < 0.01, notEnlarged: r.width <= img.naturalWidth + 0.5,
      ground: Math.min(r.left - f.left, f.right - r.right, r.top - f.top, f.bottom - r.bottom), fit: getComputedStyle(img).objectFit,
      inScreen: f.left >= 0 && f.right <= innerWidth + 0.5 && f.top >= 0 && f.bottom <= innerHeight + 0.5,
      tagInFrame: tag ? tag.top >= f.top && tag.bottom <= f.bottom && tag.left >= f.left && tag.right <= f.right : null }
  })()`
  const count = Number((await text(`${dialog} .ct19`)).split('|')[1])
  const photos = []
  for (let k = 0; k < count; k++) {
    await waitFor(`Boolean(${one})`, 8000)
    photos.push(await js(one))
    await clickLabel('Next photo')
    await sleep(300)
  }
  const sizes = [...new Set(photos.map((p) => p && `${p.w}x${p.h}`))]
  return { sizes, shape: photos[0] ? photos[0].w / photos[0].h : 0, whole: photos.every((p) => p && p.own && p.notEnlarged && p.fit === 'contain' && p.ground >= 8 && p.inScreen), tags: photos.filter((p) => p && p.tagInFrame !== null).map((p) => p.tagInFrame), photos }
}
// A click on the frame's own ground, beside the photo.
async function clickFrameGround(dialog) {
  const at = await js(`(() => { const r = document.querySelector(${q(dialog + '[open] .mt19')}).getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 } })()`)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 })
}
const readCards = (label) => js(`(() => { const nav = document.querySelector(${q(`nav[aria-label="${label}"]`)}); if (!nav) return null; const cards = [...nav.querySelectorAll('a.cd')]; const col = nav.closest('.w').getBoundingClientRect(); const scrolls = nav.scrollWidth > nav.clientWidth + 1; const rows = new Map(); for (const card of cards) { const top = Math.round(card.querySelector('.im').getBoundingClientRect().top); rows.set(top, [...(rows.get(top) ?? []), card]) } return {
  hrefs: cards.map((c) => c.getAttribute('href')), names: cards.map((c) => c.querySelector('.nm')?.textContent ?? ''), numbers: cards.map((c) => c.querySelector('.no')?.textContent ?? ''), counts: cards.map((c) => c.querySelector('.cn')?.textContent ?? ''),
  pictures: cards.filter((c) => c.querySelector('.im img')).length, texts: cards.filter((c) => c.querySelector('.vl')).length, rows: rows.size, scrolls,
  frames: cards.every((c) => { const r = c.querySelector('.im').getBoundingClientRect(); return r.width > 0 && Math.abs(r.width / r.height - 0.8) < 0.01 }),
  level: [...rows.values()].every((row) => row.every((c) => Math.abs(c.querySelector('.ft').getBoundingClientRect().top - row[0].querySelector('.ft').getBoundingClientRect().top) < 1.5)),
  inside: scrolls ? cards[0].getBoundingClientRect().left >= col.left - 1 && nav.getBoundingClientRect().right <= innerWidth + 1 && cards[0].getBoundingClientRect().width > 180 : cards.every((c) => { const r = c.getBoundingClientRect(); return r.left >= col.left - 1 && r.right <= col.right + 1 }),
} })()`)
const errorsShown = () => js(`[...document.querySelectorAll('.adm-alert, .adm-w-err, .adm-wv-result')].map((el) => el.innerText).join(' | ')`)
// Puts a file into a file input the way a person choosing a file does. A
// picture is drawn in the page; other types get a few bytes of text.
const chooseFile = (sel, name, type) => js(`(async () => {
  const input = document.querySelector(${q(sel)})
  let blob = new Blob(['not a picture'], { type: ${q(type)} })
  if (${q(type)}.startsWith('image/')) {
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480
    const c = canvas.getContext('2d'); c.fillStyle = '#7a5a3c'; c.fillRect(0, 0, 640, 480); c.fillStyle = '#e9dfd0'; c.fillRect(80, 60, 300, 200)
    blob = await new Promise((resolve) => canvas.toBlob(resolve, ${q(type)}, 0.9))
  }
  const data = new DataTransfer(); data.items.add(new File([blob], ${q(name)}, { type: ${q(type)} }))
  input.files = data.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  return true
})()`)
// Several pictures chosen at once (each drawn differently).
const chooseFiles = (sel, names) => js(`(async () => {
  const input = document.querySelector(${q(sel)})
  const data = new DataTransfer()
  for (const [index, name] of ${q(names)}.entries()) {
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480
    const c = canvas.getContext('2d'); c.fillStyle = ['#3c5a7a', '#5a7a3c', '#7a3c5a', '#3c7a70'][index % 4]; c.fillRect(0, 0, 640, 480); c.fillStyle = '#e9dfd0'; c.fillRect(60 + index * 60, 60, 260, 200)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    data.items.add(new File([blob], name, { type: 'image/jpeg' }))
  }
  input.files = data.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  return true
})()`)
// The small test video of the fake API, chosen like a file from disk.
const chooseVideo = (sel, from = '/__test/sample-video') => js(`(async () => {
  const input = document.querySelector(${q(sel)})
  const blob = await fetch(${q(from)}).then((r) => r.blob())
  const data = new DataTransfer(); data.items.add(new File([blob], 'clip.mp4', { type: 'video/mp4' }))
  input.files = data.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  return true
})()`)
const setSelect = (sel, value) => js(`(() => { const el = document.querySelector(${q(sel)}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
const setValue = (sel, value) => js(`(() => { const el = document.querySelector(${q(sel)}); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
const valueOf = (sel) => js(`document.querySelector(${q(sel)})?.value ?? null`)
async function shot(name, selector) {
  let clip
  if (selector) {
    const box = await js(`(() => { const r = document.querySelector(${q(selector)}).getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height } })()`)
    clip = { ...box, scale: 1 }
  }
  const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, ...(clip ? { clip } : {}) })
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(s.data, 'base64'))
}
const viewport = (width, height = 1000) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 })
// The mouse over an element (the live picture outlines what is pointed at).
async function hover(selector) {
  const box = await js(`(() => { const el = document.querySelector(${q(selector)}); el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y })
}
async function login(base, email) {
  await send('Page.navigate', { url: `${base}/admin/login` })
  await waitFor(`document.querySelector('#admin-email')`)
  await setValue('#admin-email', email)
  await setValue('#admin-password', 'not-a-real-password')
  await js(`document.querySelector('button[type=submit]').click()`)
  // The menu comes a moment after the address changes ("Checking your session…" first).
  await waitFor(`location.pathname === '/admin' && document.querySelector('a.adm-nav-link')`)
  await js(`[...document.querySelectorAll('a')].find((a) => a.textContent.includes('Website Management')).click()`)
  await waitFor(`location.pathname === '/admin/website'`)
  await sleep(600)
}
const overviewReady = `document.querySelector('.adm-wv-overview .adm-wv-card')`
// Back to this page through the sidebar (no reload).
async function openWebsitePage() {
  await js(`[...document.querySelectorAll('a')].find((a) => a.textContent.includes('Website Management')).click()`)
  await waitFor(`location.pathname === '/admin/website'`)
  return waitFor(overviewReady)
}

// ---- Moving around the page ----
const sectionTitle = () => js(`document.querySelector('.adm-wv-title')?.firstChild?.textContent ?? ''`)
const statusChip = () => text('.adm-wv-title .adm-wv-chip')
// Opens a section through its tab; an unexpected question about unsaved
// edits is answered and reported.
async function openSection(title, { expectQuestion = false } = {}) {
  await clickTab(title)
  await sleep(150)
  const asked = await dialogOpen()
  if (asked) await clickDialog('Leave without saving')
  const loaded = await waitFor(`document.querySelector('.adm-wv-title')?.firstChild?.textContent === ${q(title)} && document.querySelector('.adm-wv-map')`)
  if (asked && !expectQuestion) problems.push(`opening ${title} asked about unsaved edits`)
  return { loaded, asked }
}
// A part by its name, or any CSS scope (starting with "."), such as the
// list of one field (`.adm-wv-grid.is-reviews`) without the part's photos.
const partSel = (part) => (part.startsWith('.') ? part : `section.adm-wv-part[aria-label="${part}"]`)
const partTitles = () => js(`[...document.querySelectorAll('.adm-wv-part')].map((p) => p.getAttribute('aria-label')).join(',')`)
const REVIEWS = '.adm-wv-grid.is-reviews'
const itemReady = `document.querySelector('.adm-wv-item .adm-wv-fields')`
async function openText(block) {
  const ok = await clickLabel(`Edit ${block}`)
  return ok && waitFor(itemReady)
}
// The nth entry (from 0) of a part: a list entry or a photo spot.
async function openEntry(part, n) {
  const ok = await js(`(() => { const b = [...document.querySelectorAll(${q(`${partSel(part)} .adm-wv-entry:not(.is-add)`)})][${n}]; if (!b) return false; b.click(); return true })()`)
  return ok && waitFor(itemReady)
}
const entryNames = (part) => js(`[...document.querySelectorAll(${q(`${partSel(part)} .adm-wv-entry:not(.is-add) .t`)})].map((t) => t.textContent).join('|')`)
const itemHeading = () => text('.adm-wv-item-h h3')
async function closeItem() {
  await clickButton('Done')
  return waitFor(`document.querySelector('.adm-wv-map')`)
}
// The save bar: what is not saved, and the result of the last save.
const saveState = () => text('.adm-wv-savebar')
const saveResults = () => js(`[...document.querySelectorAll('.adm-wv-result')].map((el) => el.innerText.trim()).join(' | ')`)
async function save() {
  await clickButton('Save draft')
  return waitFor(`document.querySelector('.adm-wv-savebar .adm-wv-result') && ![...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Saving…')`)
}
// The Preview & publish panel (administrators).
async function openPublish() {
  await clickWhenReady('Preview & publish')
  return waitFor(`document.querySelector('#website-publish-heading')`)
}
const pubRows = () => js(`[...document.querySelectorAll('.adm-wv-pubrows > li')].map((li) => li.querySelector('b').textContent).join(',')`)
const pubRowText = (row) => js(`[...document.querySelectorAll('.adm-wv-pubrows > li')].find((li) => li.querySelector('b').textContent === ${q(row)})?.innerText ?? ''`)
const rowButton = (row, label) => js(`(() => { const li = [...document.querySelectorAll('.adm-wv-pubrows > li')].find((x) => x.querySelector('b').textContent === ${q(row)}); const b = li && [...li.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
async function previewRow(row) {
  await waitFor(`[...document.querySelectorAll('.adm-wv-pubrows > li')].some((li) => li.querySelector('b').textContent === ${q(row)})`)
  await rowButton(row, 'Preview')
  return waitFor(`document.querySelector('.adm-wv-pubpreview .adm-w-preview')`)
}
async function publishRow(row, confirm = row === 'Photos' ? 'Publish all photos' : 'Publish now') {
  await rowButton(row, row === 'Photos' ? 'Publish all photos' : 'Publish')
  await waitFor(`document.querySelector('dialog[open]')`)
  const dialogText = await text('dialog[open]')
  await clickDialog(confirm)
  await waitFor(`document.querySelector('.adm-alert.is-success')?.textContent.includes('published')`)
  return dialogText
}
async function openHistory(which) {
  await clickWhenReady('History')
  await waitFor(`document.querySelector('#website-history-heading') && document.querySelector('.adm-w-history li')`)
  if (which) {
    await clickButton(which)
    await waitFor(`document.querySelector('.adm-wv-seg [aria-pressed=true]')?.textContent === ${q(which)}`)
    await sleep(300)
  }
}
async function discardDraft() {
  await clickWhenReady('Discard draft')
  await waitFor(`document.querySelector('dialog[open]')`)
  const dialogText = await text('dialog[open]')
  await clickDialog('Discard draft')
  await waitFor(`document.body.innerText.includes('Draft discarded.')`)
  return dialogText
}
async function backToEditing() {
  await clickButton('Back to editing')
  return waitFor(`document.querySelector('.adm-wv-map, .adm-wv-item')`)
}
const publicContent = () => js(`fetch('/api/website/content').then((r) => r.json())`)
const draftCount = (key) => js(`fetch('/__test/draft-count?key=${key}').then((r) => r.json()).then((x) => x.count)`)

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
  await viewport(1440)

  // ---- Overview ----
  await login(ON, 'admin@example.com')
  await waitFor(overviewReady)
  check('overview: the page opens on the overview; tabs follow the website, with Projects and Build Journey in their place', (await tabTitles()) === 'Overview,Home,About,Services,Materials,Process,Projects,Build Journey,Reviews,Contact,Footer', await tabTitles())
  const cardTitles = await js(`[...document.querySelectorAll('.adm-wv-card-t')].map((h) => h.textContent).join(',')`)
  check('overview: one card per section in website order', cardTitles === 'Home,About,Services,Materials,Process,Projects,Build Journey,Reviews,Contact,Footer', cardTitles)
  await waitFor(`document.querySelectorAll('.adm-wv-card .adm-w-live-view').length === 8`)
  check('overview: every section card shows the real public section, drawn small and not usable', (await count('.adm-wv-card .adm-w-live-view')) === 8 && (await js(`[...document.querySelectorAll('.adm-wv-card .adm-w-live-view')].every((el) => el.inert)`)))
  check('overview: the Home card is a picture of the real hero', (await text('.adm-wv-card .adm-w-live-view .bw-hero-title')).includes('Built on experience.'))
  check('overview: everything is published, 27 photos still to replace (23 spots in use and the four further services)', (await text('.adm-wv-status')).includes('Everything is published') && (await text('.adm-wv-status')).includes('27 photos to replace'), await text('.adm-wv-status'))
  const cardMeta = (title) => js(`[...document.querySelectorAll('.adm-wv-card')].find((c) => c.querySelector('.adm-wv-card-t').textContent === ${q(title)})?.querySelector('.adm-wv-card-m').innerText.replace(/\\s+/g, ' ').trim() ?? ''`)
  check('overview: each card counts its photos and the samples to replace (About: one empty)', (await cardMeta('Home')).includes('4 photos') && (await cardMeta('Home')).includes('4 sample') && (await cardMeta('About')).includes('3 sample · 1 empty') && (await cardMeta('Footer')) === '', `${await cardMeta('Home')} / ${await cardMeta('About')}`)
  check('overview: each card says Published', (await js(`[...document.querySelectorAll('.adm-wv-card .adm-wv-chip.is-live')].length`)) === 8)
  check('overview: the Projects card is fed by Project Management', (await cardMeta('Projects')).includes('Edited in Project Management') && /on the website|Off/.test(await text('.adm-wv-card .adm-wv-chip.is-plain')))
  check('overview: one line names what is fixed in the code', (await text('.adm-wv-fixed')).startsWith('Fixed in the code'))
  const overviewWords = await js(`[...document.querySelectorAll('.adm-wv-status, .adm-wv-card-b, .adm-wv-card-m, .adm-wv-fixed')].map((el) => el.textContent).join(' ').split(/\\s+/).filter(Boolean).length`)
  check('overview: little text beside the pictures, no form, nothing to save', overviewWords < 90 && !(await exists('.adm-wv-fields, .adm-wv-savebar')), `${overviewWords} words`)
  check('overview: no horizontal overflow at 1440', await noOverflow())
  await shot('admin-1440-overview')
  await viewport(768)
  await sleep(400)
  check('overview: no horizontal overflow at 768', await noOverflow())
  await shot('admin-768-overview')
  await viewport(1440)

  // ---- A section: its parts as cards, the live picture beside them ----
  await clickLabel('Open Home')
  await waitFor(`document.querySelector('.adm-wv-title')?.firstChild?.textContent === 'Home' && document.querySelector('.adm-wv-map')`)
  check('section: a card opens its section, marked Published', (await sectionTitle()) === 'Home' && (await statusChip()) === 'Published' && (await js(`document.querySelector('[role=tab][aria-selected=true]').textContent.trim()`)) === 'Home')
  check('section: the parts of Home in page order', (await partTitles()) === 'Hero,Large photos,Highlights', await partTitles())
  check('section: the hero part shows the video spot and the hero text', (await text(`${partSel('Hero')} .adm-wv-entry.is-video`)).includes('No video') && (await text(`${partSel('Hero')} .adm-wv-text`)).includes('Built on experience.'))
  check('section: the large photos are shown as pictures with their names', (await entryNames('Large photos')).split('|').length === 4 &&
    (await js(`[...document.querySelectorAll(${q(`${partSel('Large photos')} .adm-wv-tag`)})].map((t) => t.textContent).join(',')`)) === 'Sample,Sample,Sample,Sample', await entryNames('Large photos'))
  check('section: fixed lists have no Add card', !(await exists(`${partSel('Large photos')} .adm-wv-entry.is-add`)))
  check('section: nothing is chosen for the highlights yet, and one can be added', (await entryNames('Highlights')) === '' && (await exists(`${partSel('Highlights')} .adm-wv-entry.is-add`)), await entryNames('Highlights'))
  check('section: the old cards are gone from the page', !(await exists('[id^="website-home-cards-"]')) && !(await bodyText()).includes('Three cards'))
  check('section: no "Changed" mark and nothing to save while untouched', !(await exists('.adm-wv-map .adm-wv-dot')) && !(await exists('.adm-wv-savebar')))
  await waitFor(`document.querySelector('.adm-wv-live .adm-w-live-view .bw-hero-title')`)
  check('live: the real Home section is drawn beside the cards, not usable', (await text('.adm-wv-live .bw-hero-title')).includes('Built on experience.') && (await js(`document.querySelector('.adm-wv-live .adm-w-live-view').inert`)))
  check('live: it sits beside the cards, inside the window', await js(`(() => { const l = document.querySelector('.adm-wv-live').getBoundingClientRect(); const m = document.querySelector('.adm-wv-map').getBoundingClientRect(); return l.left >= m.right && l.right <= innerWidth })()`) && (await noOverflow()))
  await hover(`${partSel('Large photos')} .adm-wv-entry`)
  check('live: pointing at a card outlines its place in the live picture', await waitFor(`document.querySelector('.adm-wv-live .adm-wv-spot')`))
  await shot('admin-1440-home')
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 })

  // ---- One item: a text part ----
  check('item: one click opens the hero text', await openText('Hero'))
  check('item: named by its part, with the way back', (await itemHeading()) === 'Hero' && (await text('.adm-wv-item-h .adm-wv-back')).trim() === 'Home · Hero')
  check('item: the big heading with its label and a counter', (await valueOf('#website-home-hero_title')) === 'Built on experience.' &&
    (await js(`document.querySelector('label[for=website-home-hero_title]').textContent`)) === 'Big heading' &&
    /^20 \/ \d+$/.test(await js(`document.querySelector('label[for=website-home-hero_title]').parentElement.querySelector('.adm-wv-count')?.textContent ?? ''`)))
  check('item: a short note where a value is typed in more places', (await text('#website-home-hero_facts-note')).includes('also typed in About and Contact'))
  check('item: the live picture zooms to the part and outlines it', await waitFor(`document.querySelector('.adm-wv-live .adm-wv-frame.is-zoom .adm-wv-spot')`))
  await setValue('#website-home-hero_title', 'Typed but not saved')
  await waitFor(`document.querySelector('.adm-wv-live .bw-hero-title')?.textContent.includes('Typed but not saved')`)
  const stillPublic = await publicContent()
  check('item: the live picture follows the typing; nothing is saved or public', (await text('.adm-wv-live .bw-hero-title')).includes('Typed but not saved') && stillPublic.data.home.hero_title === 'Built on experience.')
  check('save bar: names what is not saved', (await saveState()).includes('Not saved: Home text') && (await buttonState('Save draft')) === 'enabled')
  await shot('admin-1440-home-hero')
  await setValue('#website-home-hero_title', '')
  await sleep(150)
  check('item: an empty required value blocks saving with a message', (await text('#website-home-hero_title-note')) === 'Required.' && (await buttonState('Save draft')) === 'disabled' && (await saveState()).includes('1 value needs fixing'))
  await clickButton('Undo')
  await sleep(150)
  check('save bar: Undo puts the saved text back', (await valueOf('#website-home-hero_title')) === 'Built on experience.' && !(await exists('.adm-wv-savebar')))
  check('item: Done goes back to the section', await closeItem())

  // ---- One item: a list entry with its photo ----
  check('entry: a card of the Large photos part opens that photo', await openEntry('Large photos', 1))
  check('entry: photo 2 with its picture, its caption and steps', (await text('.adm-wv-step')).includes('2 / 4') && (await exists('#website-home-slides-1-caption')) &&
    (await text('.adm-wv-stage .adm-wv-tag')) === 'Sample' && (await buttonState('Upload photo')) === 'enabled')
  check('entry: a fixed list has no add, move or remove buttons', (await js(`[...document.querySelectorAll('.adm-wv-item button')].filter((b) => /^(Add|Remove|Earlier|Later)/.test(b.textContent.trim())).length`)) === 0)
  check('entry: no description fields before an upload', (await count('.adm-wv-media input[type=text], .adm-wv-media select')) === 0)
  await waitFor(`document.querySelector('.adm-wv-stage img')?.complete && document.querySelector('.adm-wv-stage img').naturalWidth > 0`)
  check('entry: the photo is shown large with its size', /^\d+ × \d+ px$/.test(await text('.adm-wv-size')), await text('.adm-wv-size'))
  await shot('admin-1440-home-card')
  await clickLabel('Next')
  await clickLabel('Next')
  await waitFor(`document.querySelector('.adm-wv-step')?.textContent.includes('4 / 4')`)
  check('entry: Next goes to the last photo, where Next stops', (await exists('#website-home-slides-3-caption')) && (await js(`document.querySelector('[aria-label=Next]').disabled`)))
  await closeItem()

  // ---- Projects ----
  await clickTab('Projects')
  await waitFor(`document.querySelector('.adm-w-projects')`)
  check('projects tab: explains the two sides of a project and links to Project Management', (await text('.adm-w-projects')).includes('Project · internal') && (await text('.adm-w-projects')).includes('Website · public') && (await exists('.adm-w-projects a[href="/admin/projects"]')))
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
  check('qr: a wrong address shows a plain message and no code', (await text('dialog.adm-qr [role=alert]')).includes('does not look like a website address') && !(await exists('dialog.adm-qr .adm-qr-figure')) && (await buttonState('Download PNG')) === 'missing')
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
  await viewport(390, 900)
  await sleep(300)
  check('mobile: the QR dialog fits the screen', (await js(`(() => { const r = document.querySelector('dialog.adm-qr').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 })()`)) && (await noOverflow()))
  await shot('admin-390-qr')
  await viewport(1440)
  await js(`document.querySelector('dialog.adm-qr [aria-label=Close]').click()`)
  await sleep(150)
  check('qr: Close closes the dialog', !(await dialogOpen()))
  await clickButton('Website QR code')
  await waitFor(`document.querySelector('dialog.adm-qr[open] .adm-qr-figure path')`)
  check('qr: the address used for a download is remembered in this browser', (await qrAddress()) === 'https://www.example.com/')
  await js(`localStorage.removeItem('braunwork.websiteQrAddress'); document.querySelector('dialog.adm-qr [aria-label=Close]').click()`)
  await sleep(150)

  // ---- Every section opens untouched: no question, nothing to save ----
  const tags = []
  for (const [title, parts] of [
    ['Home', 'Hero,Large photos,Highlights'], ['About', 'Heading & story,Photos & badge,Vision & Mission,Core values,Team,Team event,Year in review'],
    ['Services', 'Heading,Tiles,Other services,Call to action'], ['Materials', 'Heading,Material groups,Swatches'],
    ['Process', 'Heading,Steps'], ['Reviews', 'Heading,Video reviews,Reviews,Mentions'], ['Contact', 'Contact details'], ['Footer', 'Footer'],
  ]) {
    const { loaded, asked } = await openSection(title)
    await sleep(150)
    tags.push(...await js(`[...document.querySelectorAll('.adm-wv-map .adm-wv-tag')].map((t) => t.textContent)`))
    check(`untouched: ${title} opens with its parts, asks nothing and has nothing to save`, loaded && !asked && (await partTitles()) === parts && !(await exists('.adm-wv-savebar, .adm-wv-map .adm-wv-dot')) && (await statusChip()) === 'Published', `${await partTitles()} asked=${asked}`)
  }
  check('untouched: 23 photo spots in use, one per further service (4) and the two video spots across the sections (26 sample, 1 empty, two without video)', tags.length === 29 && tags.filter((t) => t === 'Sample').length === 26 && tags.filter((t) => t === 'Empty').length === 1 && tags.filter((t) => t === 'No video').length === 2, tags.join(','))
  check('untouched: the Footer, which has no photos, shows no photo spot', (await count('.adm-wv-map .adm-wv-entry-pic')) === 0)

  // ---- Contact: edit, save, preview, publish ----
  await openSection('Contact')
  await openText('Contact details')
  check('contact: the saved values are in the form', (await valueOf('#website-contact-email')) === 'braunworkbuilderscorp@gmail.com')
  check('contact: format notes beside the values', (await text('#website-contact-phone_e164-note')) === 'Like +639054528100' && (await text('#website-contact-instagram_handle-note')) === 'Without the @')
  check('contact: no "not yet confirmed" notice and no confirm boxes', !/not yet confirmed|unconfirmed/i.test(await bodyText()) && (await count('.adm-wv-fields input[type=checkbox]')) === 0)
  await setValue('#website-contact-location', 'Imus City, Cavite, Philippines')
  await setValue('#website-contact-email', 'bad-email')
  await sleep(150)
  check('contact: an invalid email blocks saving with a message', (await buttonState('Save draft')) === 'disabled' && (await text('#website-contact-email-note')) === 'Enter a valid email address.')
  await setValue('#website-contact-email', 'braunworkbuilderscorp@gmail.com')
  await sleep(150)
  await closeItem()
  check('contact: the edited part is marked Changed on its card', (await text(`${partSel('Contact details')} .adm-wv-text`)).includes('Changed'))
  check('contact: Preview & publish waits for the save', await openPublish() && (await pubRows()) === '' && (await text('.adm-wv-panel')).includes('Nothing to publish'))
  await backToEditing()
  check('contact: the edits are still there after looking', (await saveState()).includes('Not saved: Contact text'))
  check('contact: Save draft reports the saved part', await save() && (await saveResults()) === 'Contact text saved', await saveResults())
  check('contact: the section is now marked Draft changes, the tab has a dot', (await statusChip()) === 'Draft changes' && (await exists('[role=tab][aria-selected=true] .adm-wv-tabdot')))
  await openHistory()
  const history = await text('.adm-w-history')
  check('history: newest entry is "You", the current draft; older ones with names and labels', history.includes('You') && history.includes('Current draft') && history.includes('Other Admin Person (Admin)') && history.includes('Initial content'), history.slice(0, 200))
  check('history: one history per section (Contact text and the photos)', (await js(`[...document.querySelectorAll('.adm-wv-seg button')].map((b) => b.textContent).join(',')`)) === 'Contact text,Photos · all sections')
  await backToEditing()
  await openPublish()
  check('publish: only the saved Contact text is offered; the photos have no changes', (await pubRows()) === 'Contact text', await pubRows())
  await previewRow('Contact text')
  const previewText = await text('.adm-wv-pubpreview')
  check('preview: the real Contact section and Footer with the draft location', previewText.includes('Imus City, Cavite, Philippines') && (await shown('.adm-wv-pubpreview')).toUpperCase().includes('IMUS CITY · CAVITE · PHILIPPINES'))
  check('preview: inert, and labelled as not published', (await js(`[...document.querySelectorAll('.adm-wv-pubpreview .adm-w-preview')].every((el) => el.inert)`)) && previewText.includes('not published'))
  await shot('admin-1440-contact-preview')
  const contactDialog = await publishRow('Contact text')
  check('publish: the question says visitors see it at once', contactDialog.includes('Publish to the website?') && contactDialog.includes('Visitors see it as soon as you publish.') && !/confirmed by the company/i.test(contactDialog))
  check('publish: success notice; the panel has nothing left to publish', (await text('.adm-alert.is-success')).includes('Contact text published.') && await waitFor(`document.querySelector('.adm-wv-panel')?.innerText.includes('Nothing to publish')`))
  check('publish: public content has the new location', (await publicContent()).data.contact.location === 'Imus City, Cavite, Philippines')
  await backToEditing()
  check('publish: the section is Published again', await waitFor(`document.querySelector('.adm-wv-title .adm-wv-chip')?.textContent === 'Published'`))

  // ---- Conflict: someone else saves meanwhile ----
  await openText('Contact details')
  await setValue('#website-contact-instagram_handle', 'braunwork.new')
  await sleep(100)
  await js(`fetch('/__test/bump?key=contact')`)
  await save()
  check('conflict: plain message, "Reload text", and saving is blocked until then', (await saveResults()).includes('Contact text not saved. This content was changed meanwhile') && (await exists('.adm-wv-result .adm-link')) && (await buttonState('Reload first')) === 'disabled', await saveResults())
  check('conflict: the edits stay in the form', (await valueOf('#website-contact-instagram_handle')) === 'braunwork.new')
  await clickButton('Reload text')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('conflict: reloading asks before losing edits', (await text('dialog[open]')).includes('unsaved edits'))
  await clickDialog('Reload and lose edits')
  await waitFor(`document.querySelector('#website-contact-instagram_handle')?.value === 'braunwork.h'`)
  check('conflict: reload shows the latest saved values', (await valueOf('#website-contact-instagram_handle')) === 'braunwork.h' && !(await exists('.adm-wv-savebar')))
  await closeItem()

  // ---- Text and photos are saved separately: a part that fails ----
  await openText('Contact details')
  await setValue('#website-contact-location', 'Partial Save Town, Cavite')
  await closeItem()
  await openEntry('Contact details', 0)
  check('photo: the contact background photo opens large', (await itemHeading()) === 'Background photo')
  await chooseFile('[aria-label="Photo file for Background photo"]', 'room.jpg', 'image/jpeg')
  await waitFor(`document.querySelector('.adm-wv-stage .adm-wv-tag')?.textContent === 'Your photo'`)
  check('photo: a decorative photo needs no description', (await text('label[for=website-photos-contact-0-alt]')) === 'Description of the photo' && (await text('.adm-wv-media .adm-wv-opt')) === 'Optional' && (await buttonState('Save draft')) === 'enabled')
  check('save bar: both parts are named', (await saveState()).includes('Not saved: Contact text · Photos'), await saveState())
  const textDrafts = await draftCount('contact')
  const photoDrafts = await draftCount('photos')
  await js(`fetch('/__test/fail-next-save?key=contact&mode=error')`)
  await save()
  const partial = await saveResults()
  check('partial: the failed text and the saved photos are reported one by one', partial.includes('Contact text not saved. The draft could not be saved.') && partial.includes('Photos saved'), partial)
  check('partial: only the photos were stored', (await draftCount('contact')) === textDrafts && (await draftCount('photos')) === photoDrafts + 1)
  check('partial: the text edits stay; only the text is left to save', (await saveState()).includes('Not saved: Contact text') && !(await saveState()).includes('Photos ·') && (await buttonState('Save draft')) === 'enabled', await saveState())
  await save()
  check('partial: saving again sends only the text; the photos are not stored twice', (await saveResults()) === 'Contact text saved' && (await draftCount('contact')) === textDrafts + 1 && (await draftCount('photos')) === photoDrafts + 1, await saveResults())
  // An unknown result: that part must be reloaded before it can be saved again.
  await chooseFile('[aria-label="Photo file for Background photo"]', 'room2.jpg', 'image/jpeg')
  await waitFor(`document.querySelector('.adm-wv-savebar')`)
  await js(`fetch('/__test/fail-next-save?key=photos&mode=unknown')`)
  await save()
  check('unknown: the result is called unknown, never sent again by itself', (await saveResults()).includes('Photos not saved. The result of this change is unknown') && (await buttonState('Reload first')) === 'disabled' && (await draftCount('photos')) === photoDrafts + 1, await saveResults())
  await clickButton('Reload photos')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Reload and lose edits')
  await waitFor(`!document.querySelector('.adm-wv-savebar')`)
  check('unknown: after reloading, the stored photo is shown and nothing is left to save', (await text('.adm-wv-stage .adm-wv-tag')) === 'Your photo' && !(await exists('.adm-wv-savebar')))
  await closeItem()
  await shot('admin-1440-contact-partial')

  // ---- Discard the photo draft (it covers every section) ----
  await openHistory('Photos · all sections')
  const photoDiscard = await discardDraft()
  check('discard: the photos question says every section goes back', photoDiscard.includes('The photo draft of every section goes back') && photoDiscard.includes('stays in the history'))
  await backToEditing()
  check('discard: the contact photo is the sample again', await waitFor(`document.querySelector(${q(`${partSel('Contact details')} .adm-wv-tag`)})?.textContent === 'Sample'`))

  // ---- Restore an older version, then discard the text draft ----
  await openHistory('Contact text')
  check('restore: offered to administrators on versions other than the draft', (await js(`[...document.querySelectorAll('.adm-w-history button')].filter((b) => b.textContent.trim() === 'Restore as draft').length`)) >= 1)
  await js(`[...document.querySelectorAll('.adm-w-history li')].find((li) => li.textContent.includes('Other Admin Person')).querySelector('button:nth-of-type(2)').click()`)
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Restore as draft')
  await waitFor(`document.body.innerText.includes('Version restored')`)
  await backToEditing()
  await openText('Contact details')
  check('restore: the draft holds the old location', await waitFor(`document.querySelector('#website-contact-location')?.value === 'Old Location, Cavite'`))
  await closeItem()
  await openHistory('Contact text')
  const textDiscard = await discardDraft()
  check('discard: the text question names the section', textDiscard.includes('The Contact draft goes back'))
  await backToEditing()
  await openText('Contact details')
  check('discard: the form is back to the published content', await waitFor(`document.querySelector('#website-contact-location')?.value === 'Imus City, Cavite, Philippines'`))
  await closeItem()

  // ---- Footer ----
  await openSection('Footer')
  await openText('Footer')
  check('footer: the services list, one per line, with its note', (await js(`document.querySelector('#website-footer-service_labels').value.split('\\n').length`)) === 6 && (await text('#website-footer-service_labels-note')).includes('One per line'))
  await closeItem()

  // ---- Home text: edit two parts, save, preview, publish ----
  await openSection('Home')
  await js(`document.querySelector(${q(`${partSel('Highlights')} .adm-wv-entry.is-add`)}).click()`)
  await waitFor(itemReady)
  const highlightOptions = await js(`[...document.querySelectorAll('#website-home-highlights-0 option')].map((o) => o.textContent + (o.disabled ? '(taken)' : '')).join('|')`)
  check('highlights: the new highlight offers only what the website has: the six service tiles (no project is published here)', highlightOptions === 'Choose a project or a service…|Modular Kitchen|Closet|Vanity|Entertainment Cabinet|Countertops|Official / Store Installations', highlightOptions)
  check('highlights: an empty choice blocks saving', (await buttonState('Save draft')) === 'disabled')
  await setSelect('#website-home-highlights-0', 'service:5')
  await sleep(150)
  check('highlights: a chosen service tile can be saved', (await buttonState('Save draft')) === 'enabled' && (await valueOf('#website-home-highlights-0')) === 'service:5')
  await closeItem()
  check('highlights: the chosen one is a card named after it', (await entryNames('Highlights')) === 'Countertops', await entryNames('Highlights'))
  await openText('Hero')
  await setValue('#website-home-hero_title', 'Design. Build. Checked.')
  await closeItem()
  check('home: both edited parts are marked Changed', (await text(`${partSel('Hero')} .adm-wv-text`)).includes('Changed') && (await text(`${partSel('Highlights')} .adm-wv-entry:not(.is-add)`)).includes('Changed'))
  await save()
  check('home: saved', (await saveResults()) === 'Home text saved', await saveResults())
  await openHistory()
  const homeEntry = await js(`document.querySelector('.adm-w-history li')?.innerText ?? ''`)
  check('home: history names the changed values', homeEntry.includes('Changed:') && homeEntry.includes('Big heading'), homeEntry)
  await backToEditing()
  await openPublish()
  await previewRow('Home text')
  const homePreview = await text('.adm-wv-pubpreview')
  const previewCards = await js(`[...document.querySelectorAll('.adm-wv-pubpreview .bw-trio [data-t]:not([data-t="0"]) strong')].map((s) => s.textContent.trim()).join('|')`)
  check('home: preview shows the real Home section with the draft text and the sample labels', homePreview.toUpperCase().includes('DESIGN. BUILD. CHECKED.') && (await count('.adm-wv-pubpreview .bw-sample')) > 0)
  check('home: the chosen highlight comes first in the preview, the rest filled by the website', previewCards === 'Countertops|Modular Kitchen|Closet', previewCards)
  check('home: the preview lists the large photo captions visitors page through', (await text('.adm-wv-pubpreview .adm-w-preview-list h3')) === 'Large photo captions')
  check('preview: the cards cannot be edited while a preview is open', !(await exists('.adm-wv-map')))
  await shot('admin-1440-home-preview')
  await publishRow('Home text')
  const publishedHome = (await publicContent()).data.home
  check('home: public content has the new headline and the chosen highlight', publishedHome.hero_title === 'Design. Build. Checked.' && publishedHome.highlights?.length === 1 && publishedHome.highlights[0].kind === 'service' && publishedHome.highlights[0].ref === '5', JSON.stringify(publishedHome.highlights))
  await backToEditing()

  // ---- Reviews: add, hide, reorder, remove ----
  await openSection('Reviews')
  const reviewNames = (await entryNames(REVIEWS)).split('|')
  check('reviews: each review is a card named after its author', reviewNames.length >= 2 && reviewNames.every((name) => name.length > 0), reviewNames.join('|'))
  await js(`document.querySelector(${q(`${partSel(REVIEWS)} .adm-wv-entry.is-add`)}).click()`)
  await waitFor(itemReady)
  const reviewCount = reviewNames.length
  check('reviews: Add review opens the new, empty review', (await text('.adm-wv-step')).includes(`${reviewCount + 1} / ${reviewCount + 1}`) && (await valueOf(`#website-reviews-reviews-${reviewCount}-author`)) === '')
  check('reviews: an empty review blocks saving', (await buttonState('Save draft')) === 'disabled' && (await text(`#website-reviews-reviews-${reviewCount}-author-note`)) === 'Required.')
  await setValue(`#website-reviews-reviews-${reviewCount}-author`, 'Check Person')
  await setValue(`#website-reviews-reviews-${reviewCount}-quote`, 'First line of the check review.\nSecond line.')
  await closeItem()
  await openEntry(REVIEWS, 0)
  await js(`document.querySelector('#website-reviews-reviews-0-hidden').click()`)
  await closeItem()
  check('reviews: a hidden review is marked on its card', (await js(`document.querySelector(${q(`${partSel(REVIEWS)} .adm-wv-entry.is-hidden`)})?.textContent ?? ''`)).includes('Hidden'))
  await openEntry(REVIEWS, 1)
  await clickLabel('Move review 2 up')
  await sleep(150)
  const followed = (await text('.adm-wv-step')).startsWith('1 /') && (await valueOf('#website-reviews-reviews-0-author')) === reviewNames[1]
  await closeItem()
  const reordered = (await entryNames(REVIEWS)).split('|')
  check('reviews: Earlier moves the review up and follows it', followed && reordered[0] === reviewNames[1] && reordered[1] === reviewNames[0], reordered.join('|'))
  await save()
  check('reviews: saved', (await saveResults()) === 'Reviews text saved', await saveResults())
  await openPublish()
  await previewRow('Reviews text')
  const reviewsPreview = await js(`document.querySelector('.adm-wv-pubpreview').textContent`)
  check('reviews: preview lists every shown review, not the hidden one', reviewsPreview.includes('Check Person') && reviewsPreview.includes(reviewNames[1]) && !reviewsPreview.includes(reviewNames[0]), reviewNames[0])
  check('reviews: preview keeps the line break of a review', await js(`[...document.querySelectorAll('.adm-w-preview-list li')].some((li) => li.innerText.includes('First line of the check review.\\nSecond line.'))`))
  await shot('admin-1440-reviews-preview')
  await clickButton('Close preview')
  await backToEditing()
  await openEntry(REVIEWS, reviewCount)
  await clickLabel(`Remove review ${reviewCount + 1}`)
  await waitFor(`document.querySelector('.adm-wv-map')`)
  check('reviews: Remove takes the review out', (await entryNames(REVIEWS)).split('|').length === reviewCount)
  await clickButton('Undo')
  await openHistory()
  await discardDraft()
  await backToEditing()

  // ---- About, Services, Materials, Process: save, preview, discard ----
  for (const [title, key, part] of [['About', 'about', 'Heading & story'], ['Services', 'services', 'Heading'], ['Materials', 'materials', 'Heading'], ['Process', 'process', 'Heading']]) {
    await openSection(title)
    await openText(part)
    const original = await valueOf(`#website-${key}-heading`)
    check(`${key}: the form loads with no errors`, original?.length > 0 && (await count('.adm-wv-fields .adm-w-err')) === 0)
    await setValue(`#website-${key}-heading`, `${original} checked`)
    await sleep(120)
    await save()
    check(`${key}: draft saved`, (await saveResults()) === `${title} text saved`, await errorsShown())
    await openPublish()
    await previewRow(`${title} text`)
    check(`${key}: preview shows the real section with the draft heading`, (await js(`document.querySelector('.adm-wv-pubpreview').textContent`)).includes(`${original} checked`))
    await shot(`admin-1440-${key}-preview`, '.adm-wv-pubpreview')
    await clickButton('Close preview')
    await backToEditing()
    await openHistory()
    await discardDraft()
    await backToEditing()
    check(`${key}: discarding puts the published heading back`, await waitFor(`document.querySelector('#website-${key}-heading')?.value === ${q(original)}`))
    await closeItem()
  }

  // ---- About: the core values with two texts (C.A.R.E.) ----
  await openSection('About')
  check('about: the core values are four cards; the simple list is not shown while they exist', (await entryNames('Core values')) === 'Craftsmanship|Accountability|Reliability|Excellence', await entryNames('Core values'))
  await openText('Heading & story')
  const aboutHeading = await valueOf('#website-about-heading')
  await setValue('#website-about-heading', `${aboutHeading} again`)
  await closeItem()
  await save()
  const storedAbout = await js(`fetch('/__test/website-draft?key=about').then((r) => r.json())`)
  check('about: saving another value leaves the untouched new fields out of the stored content', storedAbout.fields.includes('heading') && !storedAbout.fields.some((name) => name.startsWith('core_values')), storedAbout.fields.join(','))
  await openEntry('Core values', 0)
  check('about: one core value with its text for the team and for stakeholders', (await valueOf('#website-about-core_values-0-title')) === 'Craftsmanship' && (await exists('#website-about-core_values-0-internal')) && (await exists('#website-about-core_values-0-external')))
  await setValue('#website-about-core_values-0-internal', 'Checked text for the team.')
  await save()
  const storedAbout2 = await js(`fetch('/__test/website-draft?key=about').then((r) => r.json())`)
  check('about: an edited core value is stored', storedAbout2.fields.includes('core_values'), storedAbout2.fields.join(','))
  await openPublish()
  await previewRow('About text')
  await waitFor(`document.querySelector('.adm-wv-pubpreview .bw-values-block')`)
  const valuesPreview = await js(`(() => { const block = document.querySelector('.adm-wv-pubpreview .bw-values-block'); return { letters: [...block.querySelectorAll('.rn')].map((el) => el.textContent.trim()).join(''), buttons: [...block.querySelectorAll('.bw-value-tabs button')].map((b) => b.textContent.trim()).join(' / '), team: [...block.querySelectorAll('[data-part="int"]')].map((el) => el.textContent) } })()`)
  check('about: preview shows the four C·A·R·E panels, the "For clients / For our team" switch and the edited text', valuesPreview.letters === 'CARE' && valuesPreview.buttons === 'For clients / For our team' && valuesPreview.team.length === 4 && valuesPreview.team[0] === 'Checked text for the team.', JSON.stringify(valuesPreview))
  await clickButton('Close preview')
  await backToEditing()
  await openHistory()
  await discardDraft()
  await backToEditing()

  // ---- Photos: in their section, saved and published all together ----
  await openSection('Home')
  await openEntry('Large photos', 0)
  check('photo: a large photo opens with its caption and its photo', (await exists('#website-home-slides-0-caption')) && (await text('.adm-wv-stage .adm-wv-tag')) === 'Sample')
  const firstFile = '[aria-label="Photo file for Large photo 1"]'
  await chooseFile(firstFile, 'notes.txt', 'text/plain')
  await waitFor(`document.querySelector('.adm-wv-media [role=alert]')`)
  check('photo: a file that is not a photo is refused with a plain message', (await text('.adm-wv-media [role=alert]')).includes('Use a JPEG, PNG or WebP photo.'))
  await chooseFile(firstFile, 'kitchen.jpg', 'image/jpeg')
  await waitFor(`document.querySelector('.adm-wv-stage .adm-wv-tag')?.textContent === 'Your photo'`)
  await waitFor(`document.querySelector('.adm-wv-stage img')?.src.startsWith('blob:') && document.querySelector('.adm-wv-stage img').naturalWidth > 0`)
  check('photo: the uploaded photo is shown large with its real size', (await js(`document.querySelector('.adm-wv-stage img').naturalWidth`)) === 640 && (await text('.adm-wv-size')) === '640 × 480 px' && (await buttonState('Use sample again')) === 'enabled')
  check('photo: the live picture shows the new photo at once', await waitFor(`[...document.querySelectorAll('.adm-wv-live .bw-hero-img')].some((img) => img.src.startsWith('blob:'))`))
  await sleep(150)
  check('photo: a photo without a description blocks saving', (await buttonState('Save draft')) === 'disabled' && (await text('#website-photos-home_slides-0-alt-note')) === 'Describe the photo in a few words.')
  await setValue('#website-photos-home_slides-0-alt', 'Walnut kitchen with a stone island')
  await setSelect('#website-photos-home_slides-0-focus', 'top')
  await sleep(150)
  await shot('admin-1440-photo')
  await save()
  check('photo: saved as Photos', (await saveResults()) === 'Photos saved', await errorsShown())
  check('photo: nothing public before publishing', (await publicContent()).data.photos.home_slides[0].image === '')
  const storedPhotos = await js(`fetch('/__test/website-draft?key=photos').then((r) => r.json())`)
  check('photo: a photo save leaves the untouched video field out of the stored content', storedPhotos.fields.includes('home_slides') && !storedPhotos.fields.includes('home_video'), storedPhotos.fields.join(','))
  await closeItem()
  check('photo: the section and the Overview show draft changes', (await statusChip()) === 'Draft changes')
  // A photo of another section goes into the same Photos draft.
  await openSection('About')
  await openEntry('Photos & badge', 0)
  check('photo: About photos open from their part (Main photo)', (await itemHeading()) === 'Main photo')
  await chooseFile('[aria-label="Photo file for Main photo"]', 'workshop.jpg', 'image/jpeg')
  await waitFor(`document.querySelector('#website-photos-about-0-alt')`)
  await setValue('#website-photos-about-0-alt', 'Workshop bench with tools')
  await sleep(150)
  await save()
  check('photo: the About photo is saved into the same Photos draft', (await saveResults()) === 'Photos saved', await errorsShown())
  await closeItem()
  await openPublish()
  check('publish: the Photos row is marked "All sections" and names both sections', (await pubRows()) === 'Photos' && (await pubRowText('Photos')).includes('All sections') && (await pubRowText('Photos')).includes('The photos of every section go live together: Home, About.'), await pubRowText('Photos'))
  check('publish: there is no way to publish one photo or one section\'s photos alone', (await js(`[...document.querySelectorAll('.adm-wv-panel button')].filter((b) => /publish/i.test(b.textContent)).length`)) === 0 && (await rowButton('Photos', 'Preview')) === true)
  await waitFor(`document.querySelectorAll('.adm-wv-pubpreview .adm-w-preview').length === 2`)
  check('preview: shows every section whose photos change (Home and About)', (await exists('.adm-wv-pubpreview #home')) && (await exists('.adm-wv-pubpreview #about-top')))
  await waitFor(`document.querySelector('.adm-wv-pubpreview #home .bw-hero-img')?.src.startsWith('blob:') && document.querySelector('.adm-wv-pubpreview .bw-stack-main img[src^="blob:"]')`)
  const previewHero = await js(`(() => { const img = document.querySelector('.adm-wv-pubpreview .bw-hero-img'); return { src: img.src.slice(0, 5), alt: img.alt, position: img.style.objectPosition } })()`)
  check('preview: the uploaded photo in the real Home section, with its focus', previewHero.src === 'blob:' && previewHero.alt === 'Walnut kitchen with a stone island' && /top| 0%$/.test(previewHero.position), JSON.stringify(previewHero))
  check('preview: the sample label is gone on the uploaded photo only', !(await exists('.adm-wv-pubpreview .bw-hero-sample')) && (await count('.adm-wv-pubpreview .bw-sample')) > 0)
  check('preview: the only publish button is "Publish all photos"', (await js(`[...document.querySelectorAll('.adm-wv-panel button')].filter((b) => /publish/i.test(b.textContent)).map((b) => b.textContent.trim()).join(',')`)) === 'Publish all photos')
  await shot('admin-1440-photos-publish')
  const photosDialog = await publishRow('Photos')
  check('publish: the question says all photos go live together and names the sections', photosDialog.includes('Publish all photos?') && photosDialog.includes('All photos are published together') && photosDialog.includes('Goes live: Home, About.'), photosDialog)
  check('publish: the notice names the sections', (await text('.adm-alert.is-success')).includes('Photos published: Home, About.'))
  const publishedPhotos = await publicContent()
  const photoId = publishedPhotos.data.photos.home_slides[0].image
  check('publish: public content names both uploaded photos', /^[0-9a-f-]{36}$/.test(photoId) && publishedPhotos.data.photos.home_slides[0].focus === 'top' && /^[0-9a-f-]{36}$/.test(publishedPhotos.data.photos.about[0].image))
  check('publish: the published photo is served without a login', (await js(`fetch('/api/website/photos/${photoId}', { credentials: 'omit' }).then((r) => r.status + ' ' + r.headers.get('content-type'))`)) === '200 image/jpeg')
  check('publish: an unknown photo is not served', (await js(`fetch('/api/website/photos/00000000-0000-4000-8000-000000000000').then((r) => r.status)`)) === 404)
  await backToEditing()
  // The public website shows the published photo, without the sample label.
  await send('Page.navigate', { url: `${ON}/` })
  await waitFor(`document.querySelector('#home .bw-hero-img')?.src.includes('/api/website/photos/')`)
  await waitFor(`document.querySelector('#home .bw-hero-img').naturalWidth > 0`)
  const publicHero = await js(`(() => { const img = document.querySelector('#home .bw-hero-img'); return { src: new URL(img.src).pathname, alt: img.alt, width: img.naturalWidth, sample: Boolean(document.querySelector('#home .bw-hero-sample')) } })()`)
  check('public: the Home section shows the published photo, no sample label', publicHero.src === `/api/website/photos/${photoId}` && publicHero.alt === 'Walnut kitchen with a stone island' && publicHero.width === 640 && !publicHero.sample, JSON.stringify(publicHero))
  check('public: the other photos keep their sample labels', (await count('.bw-sample')) > 5)
  await shot('public-1440-home-photo', '#home')
  // The chosen highlight on the first screen: a service tile, and the way to it.
  await js(`document.querySelector('#home .bw-trio [data-t="1"]').click()`)
  await waitFor(`!document.querySelector('#home .bw-trio-card[data-p="1"]')?.hasAttribute('data-hidden')`)
  await sleep(900)
  const serviceCard = await js(`(() => { const c = document.querySelector('#home .bw-trio-card[data-p="1"]'); const a = c.querySelector('a.btn'); return { tile: c.dataset.serviceCard, name: c.querySelector('.big')?.textContent, kind: c.querySelector('.pk')?.textContent, link: a?.textContent.trim(), tab: a?.tabIndex, img: Boolean(c.querySelector('figure img')), sample: Boolean(c.querySelector('.bw-sample')) } })()`)
  check('public: highlight 02 is the chosen service tile, with its picture (still a labelled sample) and a way to the service', serviceCard.tile === '5' && serviceCard.name === 'Countertops' && serviceCard.kind === 'Service' && serviceCard.link === 'See the service →' && serviceCard.tab === 0 && serviceCard.img && serviceCard.sample, JSON.stringify(serviceCard))
  check('public: beside a highlight the large photo keeps its sample label but not its caption', (await exists('#home .bw-hero-sample')) && !(await exists('#home .vc .cap')))
  await shot('public-1440-home-highlight', '#home')
  await js(`document.querySelector('#home .bw-trio-card[data-p="1"] a.btn').click()`)
  check('public: "See the service" brings the Countertops tile into view', await waitFor(`(() => { const r = document.querySelector('#services .bw-tile-5').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 2 })()`), await js(`JSON.stringify(document.querySelector('#services .bw-tile-5').getBoundingClientRect())`))
  check('public: the hero has no "Ask about this" card any more', !(await js(`[...document.querySelectorAll('#home a, #home button')].some((el) => /ask about this/i.test(el.textContent))`)))
  await login(ON, 'admin@example.com')
  await waitFor(overviewReady)
  check('overview: after publishing, the Home card counts one photo of yours', (await cardMeta('Home')).includes('3 sample'), await cardMeta('Home'))
  await openSection('Home')
  await openEntry('Large photos', 0)
  await waitFor(`document.querySelector('#website-photos-home_slides-0-alt')`)
  await clickButton('Use sample again')
  await sleep(150)
  check('photo: "Use sample again" puts the sample back in the form', (await text('.adm-wv-stage .adm-wv-tag')) === 'Sample' && (await buttonState('Save draft')) === 'enabled')
  await clickButton('Undo')
  await sleep(150)
  await closeItem()

  // ---- More pictures for a service tile and a material close-up; a photo for a further service ----
  const moreList = (key) => `#website-${key}-more`
  const moreCount = (key) => count(`${moreList(key)} .adm-wv-more-item`)
  const moreReady = (key, n) => waitFor(`document.querySelectorAll(${q(`${moreList(key)} .adm-wv-more-item img`)}).length === ${n} && ![...document.querySelectorAll(${q(`${moreList(key)} button`)})].some((b) => /Uploading/.test(b.textContent))`, 12000)
  const moreAlts = (key) => js(`[...document.querySelectorAll(${q(`${moreList(key)} .adm-wv-more-item [id$="-alt"]`)})].map((el) => el.value).join('|')`)
  await openSection('Services')
  check('more pictures: the Tiles part says each tile leads to the service\'s own page with all its pictures', (await js(`document.querySelector('section.adm-wv-part[aria-label="Tiles"]').title`)).includes('Each tile leads to the service’s own page, which shows all its pictures'))
  await openEntry('Tiles', 0)
  check('more pictures: a service tile offers them under its own photo, none yet', (await text(`${moreList('services_more_1')} .adm-wv-more-h`)).replace(/\s+/g, '') === 'Morepictures0/15' && (await moreCount('services_more_1')) === 0 && (await buttonState('Add pictures')) === 'enabled', await text(moreList('services_more_1')))
  await chooseFiles(`${moreList('services_more_1')} [aria-label="Photo files for more pictures"]`, ['drawers.jpg', 'pantry.jpg', 'island.jpg'])
  check('more pictures: three files chosen at once are uploaded one after the other', await moreReady('services_more_1', 3))
  check('more pictures: they are pictures 2 to 4 of the tile', (await js(`[...document.querySelectorAll(${q(`${moreList('services_more_1')} .adm-wv-more-pic .n`)})].map((el) => el.textContent).join(',')`)) === '2,3,4' && (await text(`${moreList('services_more_1')} .adm-wv-count`)) === '3 / 15')
  await sleep(150)
  check('more pictures: a picture of a service needs a description before saving', (await buttonState('Save draft')) === 'disabled' && (await text('#website-photos-services_more_1-0-alt-note')) === 'Describe the photo in a few words.', await saveState())
  await setValue('#website-photos-services_more_1-0-alt', 'Corner drawers')
  await setValue('#website-photos-services_more_1-1-alt', 'Pull-out pantry')
  await setValue('#website-photos-services_more_1-2-alt', 'Island with seating')
  await setSelect('#website-photos-services_more_1-1-focus', 'top')
  await sleep(150)
  await shot('admin-1440-more-pictures')
  await clickLabel('Move picture 4 earlier')
  await sleep(150)
  check('more pictures: a picture moves earlier with its description', (await moreAlts('services_more_1')) === 'Corner drawers|Island with seating|Pull-out pantry', await moreAlts('services_more_1'))
  check('more pictures: the first cannot move earlier, the last not later', (await js(`document.querySelector('[aria-label="Move picture 2 earlier"]').disabled && document.querySelector('[aria-label="Move picture 4 later"]').disabled && !document.querySelector('[aria-label="Move picture 3 later"]').disabled`)))
  await clickLabel('Remove picture 2')
  await sleep(150)
  check('more pictures: one is removed, the others close up', (await moreAlts('services_more_1')) === 'Island with seating|Pull-out pantry' && (await text(`${moreList('services_more_1')} .adm-wv-count`)) === '2 / 15')
  check('more pictures: the live picture\'s tile counts its three pictures', await waitFor(`document.querySelector('.adm-wv-live .bw-tile-1 .pc29')?.textContent === '3 photos'`), await text('.adm-wv-live .bw-tile-1'))
  await save()
  check('more pictures: saved as Photos', (await saveResults()) === 'Photos saved', await errorsShown())
  const storedMore = await js(`fetch('/__test/website-draft?key=photos').then((r) => r.json())`)
  check('more pictures: only the list that was used is added to the stored content', storedMore.fields.includes('services_more_1') && !storedMore.fields.includes('services_more_2') && !storedMore.fields.includes('materials_more_1') && !storedMore.fields.includes('services_other'), storedMore.fields.join(','))
  check('more pictures: nothing public before publishing', (await publicContent()).data.photos.services_more_1 === undefined)
  await closeItem()
  check('more pictures: the tile\'s card counts them', (await text('section.adm-wv-part[aria-label="Tiles"] .adm-wv-entry .adm-wv-more-n')) === '+2' && (await count('section.adm-wv-part[aria-label="Tiles"] .adm-wv-more-n')) === 1)
  // A further service: its own photo spot, named after the service.
  const otherNames = await js(`[...document.querySelectorAll('section.adm-wv-part[aria-label="Other services"] .adm-wv-grid.is-media .adm-wv-entry .t')].map((t) => t.textContent).join('|')`)
  check('other services: one photo spot per further service, named after it, each with a sample', otherNames === 'Interior Design|Renovation|Interior Fit-out|2D & 3D Design Layout and Visualization' && (await js(`[...document.querySelectorAll('section.adm-wv-part[aria-label="Other services"] .adm-wv-grid.is-media .adm-wv-tag')].every((tag) => tag.textContent === 'Sample')`)), otherNames)
  await clickLabel('Edit Renovation')
  await waitFor(`document.querySelector('.adm-wv-item .adm-wv-media')`)
  check('other services: the spot opens with the sample that fits its name', (await itemHeading()) === 'Renovation' && (await text('.adm-wv-stage .adm-wv-tag')) === 'Sample' && (await exists('[aria-label="Photo file for Renovation"]')), await itemHeading())
  await chooseFile('[aria-label="Photo file for Renovation"]', 'renovation.jpg', 'image/jpeg')
  await waitFor(`document.querySelector('#website-photos-services_other-1-alt')`)
  await setValue('#website-photos-services_other-1-alt', 'A kitchen during renovation')
  await sleep(150)
  check('other services: the live picture shows the new photo on that service, without the sample label', await waitFor(`(() => { const card = document.querySelector('.adm-wv-live .bw-tile-other .sa27:nth-child(2)'); return card?.querySelector('img')?.src.startsWith('blob:') && !card.querySelector('.bw-sample') })()`))
  await shot('admin-1440-other-service')
  await save()
  check('other services: saved as Photos', (await saveResults()) === 'Photos saved', await errorsShown())
  await closeItem()
  // W6: a further service's description and further pictures, beside its
  // photo. A further service with either gets a page of its own.
  await clickLabel('Edit Interior Fit-out')
  await waitFor(`document.querySelector('#website-services-other_descriptions-2')`)
  check('other services: a further service has a description box and more pictures under its photo, none yet', (await itemHeading()) === 'Interior Fit-out' && (await valueOf('#website-services-other_descriptions-2')) === '' && (await text(`${moreList('services_other_more_3')} .adm-wv-more-h`)).replace(/\s+/g, '') === 'Morepictures0/5', await text('.adm-wv-item'))
  await setValue('#website-services-other_descriptions-2', 'Shop and office interiors fitted out from bare shell to handover.')
  await chooseFiles(`${moreList('services_other_more_3')} [aria-label="Photo files for more pictures"]`, ['fitout1.jpg', 'fitout2.jpg'])
  check('other services: its more pictures follow its photo, as pictures 2 and 3', (await moreReady('services_other_more_3', 2)) && (await js(`[...document.querySelectorAll(${q(`${moreList('services_other_more_3')} .adm-wv-more-pic .n`)})].map((el) => el.textContent).join(',')`)) === '2,3')
  await sleep(150)
  check('other services: a further picture of a further service needs a description', (await buttonState('Save draft')) === 'disabled' && (await text('#website-photos-services_other_more_3-0-alt-note')) === 'Describe the photo in a few words.', await saveState())
  await setValue('#website-photos-services_other_more_3-0-alt', 'Counter during the fit-out')
  await setValue('#website-photos-services_other_more_3-1-alt', 'Finished shelving')
  await sleep(150)
  check('other services: the live picture counts its three pictures and leads to its page', await waitFor(`(() => { const card = document.querySelector('.adm-wv-live .bw-tile-other .sa27:nth-child(3)'); return card?.querySelector('.pc29')?.textContent === '3 photos' && Boolean(card.querySelector('a.lk2')?.textContent.includes('See the service')) })()`), await text('.adm-wv-live .bw-tile-other'))
  await shot('admin-1440-other-service-page')
  await save()
  check('other services: the description is saved with the Services text, the pictures with the Photos', (await saveResults()) === 'Services text saved | Photos saved', await saveResults())
  const storedOther = await js(`Promise.all(['services', 'photos'].map((key) => fetch('/__test/website-draft?key=' + key).then((r) => r.json()).then((x) => x.fields)))`)
  check('other services: only what was used is added: the descriptions, and the one list of pictures', storedOther[0].includes('other_descriptions') && storedOther[1].includes('services_other_more_3') && !storedOther[1].includes('services_other_more_1') && !storedOther[1].some((key) => key.startsWith('materials_group_')), JSON.stringify(storedOther))
  await closeItem()
  // A further service with only a description.
  await clickLabel('Edit Interior Design')
  await waitFor(`document.querySelector('#website-services-other_descriptions-0')`)
  await setValue('#website-services-other_descriptions-0', 'Interiors planned room by room before anything is built.')
  await sleep(150)
  await save()
  check('other services: a description alone is saved as Services text', (await saveResults()) === 'Services text saved', await saveResults())
  await closeItem()
  // A material close-up: up to three more, no description needed.
  await openSection('Materials')
  await openEntry('Swatches', 2)
  check('more pictures: a material close-up takes up to three more', (await text(`${moreList('materials_more_3')} .adm-wv-count`)) === '0 / 3')
  await chooseFiles(`${moreList('materials_more_3')} [aria-label="Photo files for more pictures"]`, ['grain1.jpg', 'grain2.jpg', 'grain3.jpg', 'grain4.jpg'])
  check('more pictures: of four files, three are added', (await moreReady('materials_more_3', 3)) && (await moreCount('materials_more_3')) === 3)
  check('more pictures: the fourth is left out with a plain note, and no more can be added', (await text(`${moreList('materials_more_3')} [role=status]`)) === 'Only 3 added: up to 3 more pictures fit here.' && (await buttonState('Add pictures')) === 'disabled' && (await text(moreList('materials_more_3'))).includes('That is the most that fit here.'), await text(moreList('materials_more_3')))
  await sleep(150)
  check('more pictures: a further close-up needs no description', (await buttonState('Save draft')) === 'enabled' && !(await exists('#website-photos-materials_more_3-0-alt-note.adm-w-err')), await saveState())
  await save()
  check('more pictures: the close-ups are saved into the same Photos draft', (await saveResults()) === 'Photos saved', await errorsShown())
  await closeItem()
  // W6: pictures of a material group as a whole (it has no photo spot of
  // its own, so they count from 1).
  await openEntry('Material groups', 0)
  check('group pictures: a material group offers pictures of its own, none yet', (await itemHeading()) === 'System Door Fronts' && (await text(`${moreList('materials_group_1')} .adm-wv-more-h`)).replace(/\s+/g, '') === 'Pictures0/6' && (await moreCount('materials_group_1')) === 0, await text('.adm-wv-item'))
  await chooseFiles(`${moreList('materials_group_1')} [aria-label="Photo files for more pictures"]`, ['fronts1.jpg', 'fronts2.jpg'])
  check('group pictures: they count from 1', (await moreReady('materials_group_1', 2)) && (await js(`[...document.querySelectorAll(${q(`${moreList('materials_group_1')} .adm-wv-more-pic .n`)})].map((el) => el.textContent).join(',')`)) === '1,2')
  await sleep(150)
  check('group pictures: each needs a description before saving', (await buttonState('Save draft')) === 'disabled' && (await text('#website-photos-materials_group_1-0-alt-note')) === 'Describe the photo in a few words.', await saveState())
  await setValue('#website-photos-materials_group_1-0-alt', 'Door fronts side by side')
  await setValue('#website-photos-materials_group_1-1-alt', 'Glass and lacquered fronts')
  await sleep(150)
  await shot('admin-1440-group-pictures')
  await save()
  check('group pictures: saved into the same Photos draft', (await saveResults()) === 'Photos saved', await errorsShown())
  await closeItem()
  check('group pictures: the group\'s card counts them', (await text('section.adm-wv-part[aria-label="Material groups"] .adm-wv-entry')).includes('2 pictures'), await text('section.adm-wv-part[aria-label="Material groups"] .adm-wv-entry'))
  // A group without close-ups (Hardware & Accessories): its page lists its
  // materials as lines, so its pictures stand on their own there.
  await openEntry('Material groups', 3)
  await chooseFiles(`${moreList('materials_group_4')} [aria-label="Photo files for more pictures"]`, ['hinges.jpg'])
  const hardwareReady = await moreReady('materials_group_4', 1)
  await setValue('#website-photos-materials_group_4-0-alt', 'Hinges and drawer runners')
  await sleep(150)
  await save()
  check('group pictures: a group without close-ups takes pictures too', hardwareReady && (await itemHeading()) === 'Hardware & Accessories' && (await saveResults()) === 'Photos saved', `${await itemHeading()} :: ${await saveResults()}`)
  await closeItem()
  await openPublish()
  check('more pictures: the Photos row names Services and Materials', (await pubRowText('Photos')).includes('The photos of every section go live together: Services, Materials.'), await pubRowText('Photos'))
  await rowButton('Photos', 'Preview')
  await waitFor(`document.querySelectorAll('.adm-wv-pubpreview .adm-w-preview').length === 2`)
  check('more pictures: the preview shows the tile\'s count, the further service\'s photo and the marked close-up', (await waitFor(`document.querySelector('.adm-wv-pubpreview .bw-tile-1 .pc29')?.textContent === '3 photos'`)) && (await js(`document.querySelector('.adm-wv-pubpreview .bw-tile-other .sa27:nth-child(2) img')?.src.startsWith('blob:')`)) && (await count('.adm-wv-pubpreview .sp26.more28')) === 1)
  await shot('admin-1440-more-preview')
  await publishRow('Photos')
  const morePublic = (await publicContent()).data.photos
  check('more pictures: published content has the two lists and the further service\'s photo', morePublic.services_more_1?.length === 2 && morePublic.materials_more_3?.length === 3 && /^[0-9a-f-]{36}$/.test(morePublic.services_other?.[1]?.image ?? '') && morePublic.services_other[0].image === '', JSON.stringify(Object.keys(morePublic)))
  check('more pictures: a published further picture is served without a login', (await js(`fetch('/api/website/photos/${morePublic.services_more_1[0].image}', { credentials: 'omit' }).then((r) => r.status)`)) === 200)
  check('W6: published content has the group\'s pictures and the further service\'s pictures', morePublic.materials_group_1?.length === 2 && morePublic.materials_group_4?.length === 1 && morePublic.services_other_more_3?.length === 2 && morePublic.services_other_more_1 === undefined, JSON.stringify(Object.keys(morePublic)))
  await backToEditing()
  await openSection('Services')
  await openPublish()
  await previewRow('Services text')
  const furtherPreview = await js(`JSON.stringify([...document.querySelectorAll('.adm-wv-pubpreview .bw-tile-other .sa27')].map((card) => card.querySelector('.bd27 a.lk2')?.getAttribute('href') ?? ''))`)
  check('W6: the preview of the Services text shows which further services lead to a page of their own', furtherPreview === JSON.stringify(['/services/interior-design', '/#contact', '/services/interior-fit-out', '/#contact']), furtherPreview)
  await publishRow('Services text')
  await waitFor(`document.querySelector('.adm-alert.is-success')?.textContent.includes('Services text published')`)
  const publicDescriptions = (await publicContent()).data.services.other_descriptions ?? []
  check('W6: the descriptions are published by place', publicDescriptions.length === 8 && publicDescriptions[0] === 'Interiors planned room by room before anything is built.' && publicDescriptions[1] === '' && publicDescriptions[2] === 'Shop and office interiors fitted out from bare shell to handover.', JSON.stringify(publicDescriptions))
  await backToEditing()
  await openSection('Footer')
  await openText('Footer')
  const footerLabels = await valueOf('#website-footer-service_labels')
  await setValue('#website-footer-service_labels', `${footerLabels}\nInterior Fit-out\nRenovation`)
  await sleep(150)
  await save()
  check('footer: two further services added to its list', (await saveResults()) === 'Footer text saved', await saveResults())
  await closeItem()
  await openPublish()
  await previewRow('Footer text')
  await publishRow('Footer text')
  await waitFor(`document.querySelector('.adm-alert.is-success')?.textContent.includes('Footer text published')`)
  const publicFooter = (await publicContent()).data.footer.service_labels ?? []
  check('footer: published with eight services', publicFooter.length === 8 && publicFooter.slice(6).join('|') === 'Interior Fit-out|Renovation', JSON.stringify(publicFooter))
  await backToEditing()
  // The public website: the home page's tile shows its first picture and
  // how many there are, and leads to the service's own page.
  await send('Page.navigate', { url: `${ON}/` })
  await waitFor(`document.querySelector('#services .bw-tile-1 .im16 img')`)
  await js(`document.querySelector('#services').scrollIntoView({ block: 'start', behavior: 'instant' })`)
  await sleep(600)
  check('public: the first service\'s tile counts three pictures, the others show no count', (await text('#services .bw-tile-1 .pc29')) === '3 photos' && (await count('#services .bw-mosaic .pc29')) === 1)
  check('public: the tile shows its own picture, still labelled as a sample, and leads to the service\'s page', (await exists('#services .bw-tile-1 .im16 .bw-sample')) && (await js(`document.querySelector('#services .bw-tile-1 a.lk2')?.getAttribute('href')`)) === '/services/modular-kitchen')
  await shot('public-1440-services-tiles', '#services')
  const otherCard = await js(`(() => { const card = document.querySelector('#services .bw-tile-other .sa27:nth-child(2)'); const img = card.querySelector('img'); return { name: card.dataset.service, src: new URL(img.src).pathname.slice(0, 20), alt: img.alt, sample: Boolean(card.querySelector('.bw-sample')), others: document.querySelectorAll('#services .bw-tile-other .bw-sample').length } })()`)
  check('public: the further service shows its published photo; the other three keep their samples', otherCard.name === 'Renovation' && otherCard.src === '/api/website/photos/' && otherCard.alt === 'A kitchen during renovation' && !otherCard.sample && otherCard.others === 3, JSON.stringify(otherCard))
  // Materials: the third close-up has three more pictures.
  await js(`document.querySelector('#materials').scrollIntoView({ block: 'start', behavior: 'instant' })`)
  await sleep(500)
  check('public: only the close-up with more pictures is marked', (await count('#materials .sp26.more28')) === 1 && (await js(`[...document.querySelectorAll('#materials .sp26')].indexOf(document.querySelector('#materials .sp26.more28'))`)) === 2)
  await js(`document.querySelector('#materials .sp26.more28').click()`)
  await sleep(500)
  const closeUp = () => js(`(() => { const b = document.querySelector('#materials .sp26.more28'); return { pressed: b.getAttribute('aria-pressed') ?? b.getAttribute('aria-expanded') ?? '', label: b.getAttribute('aria-label'), turn: b.querySelector('.tn28 b')?.textContent ?? '', published: getComputedStyle(b.querySelector('.cu26')).backgroundImage.includes('/api/website/photos/') || Boolean(b.querySelector('.cu26 img')?.src.includes('/api/website/photos/')) } })()`)
  const firstUp = await closeUp()
  check('public: the open close-up says how many pictures it has', firstUp.turn === '1 / 4' && firstUp.label.includes('picture 1 of 4') && !firstUp.published, JSON.stringify(firstUp))
  await js(`document.querySelector('#materials .sp26.more28').click()`)
  await sleep(700)
  const secondUp = await closeUp()
  check('public: another click on the open close-up shows the next picture', secondUp.turn === '2 / 4' && secondUp.label.includes('picture 2 of 4') && secondUp.published, JSON.stringify(secondUp))
  await shot('public-1440-materials-more', '#materials')
  check('public: no sideways scrolling with the picture sets', await noOverflow())
  // The service's own page: every picture with its own description.
  await js(`document.querySelector('#services .bw-tile-1 a.lk2').click()`)
  check('public: the tile\'s link opens the service\'s page', await waitFor(`location.pathname === '/services/modular-kitchen' && document.querySelectorAll('figure.dp-ph').length === 3`), await js('location.pathname'))
  const svcPhotos = await readDetailPhotos()
  const svcHead = await js(`({ title: document.title, h1: document.querySelector('h1')?.textContent.trim(), self: document.querySelectorAll('main a[href="/services/modular-kitchen"]').length, extras: document.querySelectorAll('nav[aria-label="Material groups"], .dp-mx, .dp-pj, a[href^="/portfolio/"], a[href^="/materials/"]').length })`)
  check('public: the service\'s page has its title and the three pictures in order, each captioned with its own description, and no materials or projects (owner, 2026-12-25)', svcHead.title.startsWith('Modular Kitchen') && svcHead.h1 === 'Modular Kitchen' && svcHead.self === 0 && svcPhotos.caps.startsWith('01 ') && svcPhotos.caps.endsWith('|02 Island with seating|03 Pull-out pantry') && svcPhotos.own && svcHead.extras === 0, JSON.stringify({ ...svcHead, ...svcPhotos }))
  check('public: the sample keeps its label, the published pictures have none, and no picture is cropped or stretched', svcPhotos.sample === '100' && svcPhotos.published === '011' && svcPhotos.shapes, JSON.stringify(svcPhotos))
  await shot('public-1440-service-page')
  // After the photos: the next service with a look at its first photos,
  // then the other services as picture cards (owner, 2026-12-25, night).
  const svcCards = await readCards('More services')
  const svcNext = await readNextBand()
  check('public: the next service: its number, name and link beside two or three of its photos, each whole, at one height, inside the column', svcNext.kick === 'Next service' && svcNext.number === '02' && svcNext.name === svcCards?.names[0] && svcNext.to === svcCards?.hrefs[0] && svcNext.photos === svcNext.to && svcNext.frames >= Math.min(2, svcNext.total) && svcNext.frames <= 3 && svcNext.whole && svcNext.level && svcNext.inside && svcNext.height >= 200 && !svcNext.scrolls, JSON.stringify(svcNext))
  await shot('public-1440-service-next', '.dp-nx')
  check('public: the other services as picture cards: every service but this one, numbered, in the same upright frame, the lines level, inside the column', svcCards && svcCards.hrefs.length === 7 && !svcCards.hrefs.includes('/services/modular-kitchen') && svcCards.hrefs.slice(5).join(',') === '/services/interior-design,/services/interior-fit-out' && svcCards.numbers.join(',') === '02,03,04,05,06,07,09' && svcCards.counts.every((c) => / photos?$/.test(c)) && svcCards.pictures === 7 && svcCards.frames && svcCards.level && svcCards.inside && svcCards.rows === 2 && !svcCards.scrolls, JSON.stringify(svcCards))
  await hover('nav[aria-label="More services"] a.cd:has(.vl)')
  await sleep(800)
  const svcVeil = await js(`(() => { const card = document.querySelector('nav[aria-label="More services"] a.cd:has(.vl)'); const others = [...document.querySelectorAll('nav[aria-label="More services"] .vl')].filter((v) => !card.contains(v)); return { shown: getComputedStyle(card.querySelector('.vl')).opacity, rest: others.map((v) => getComputedStyle(v).opacity).join(','), text: card.querySelector('.vl').textContent.length } })()`)
  check('public: pointing at a card brings up the service\'s own words over its photo; the other cards stay quiet', svcCards.texts > 0 && svcVeil.shown === '1' && svcVeil.rest.split(',').every((o) => o === '0') && svcVeil.text > 0, JSON.stringify({ texts: svcCards.texts, ...svcVeil }))
  await shot('public-1440-service-cards', 'section.dp-cs')
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 })
  await js(`window.scrollTo(0, 0)`)
  await sleep(300)
  await js(`document.querySelectorAll('figure.dp-ph .dp-fr')[1].click()`)
  await waitFor(`document.querySelector('dialog.bw-svc-viewer[open]')`)
  await sleep(400)
  check('public: a click on a picture opens it full screen at the same picture, with its description', (await text('dialog.bw-svc-viewer .ct19')) === '2 | 3' && (await text('dialog.bw-svc-viewer .nm19')) === 'Modular Kitchen' && (await text('dialog.bw-svc-viewer figcaption')) === 'Island with seating', `${await text('dialog.bw-svc-viewer .ct19')} :: ${await text('dialog.bw-svc-viewer figcaption')}`)
  await clickLabel('Previous photo')
  await sleep(400)
  check('public: full screen, the sample picture keeps its label', (await text('dialog.bw-svc-viewer .ct19')) === '1 | 3' && (await exists('dialog.bw-svc-viewer .fr19 .bw-sample')))
  await shot('public-1440-services-viewer')
  const deskFrame = await readViewerFrame('dialog.bw-svc-viewer')
  check('public: full screen, one 4:3 frame of the same size for every photo, each photo whole in its own shape inside it, never enlarged, the frame inside the screen', deskFrame.sizes.length === 1 && Math.abs(deskFrame.shape - 4 / 3) < 0.01 && deskFrame.whole && deskFrame.photos.length === 3, JSON.stringify(deskFrame))
  check('public: full screen, the "Sample" label of the sample photo sits inside the frame', deskFrame.tags.length === 1 && deskFrame.tags[0] === true, JSON.stringify(deskFrame.tags))
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  check('public: Escape closes the full-screen view', await waitFor(`!document.querySelector('dialog.bw-svc-viewer[open]')`))
  // The page hears of the closing a moment after the view is gone: a click
  // sent in that same moment (no visitor is that fast) would be undone by it.
  await sleep(300)
  await js(`document.querySelectorAll('figure.dp-ph .dp-fr')[1].click()`)
  check('public: a click on another picture opens the view again', await waitFor(`document.querySelector('dialog.bw-svc-viewer[open] .mt19')`))
  await sleep(400)
  await clickFrameGround('dialog.bw-svc-viewer')
  check('public: a click on the frame\'s ground beside the photo closes the full-screen view', await waitFor(`!document.querySelector('dialog.bw-svc-viewer[open]')`))
  check('public: no sideways scrolling on the service\'s page', await noOverflow())
  // "Request a consultation" on the service's page: the home page's form,
  // with the service chosen (never sent).
  await js(`document.querySelector('.dp-op .dp-act a').click()`)
  check('public: "Request a consultation" on the service\'s page opens the home page\'s form with the service chosen', await waitFor(`location.pathname === '/' && location.hash === '#contact' && document.querySelector('#contact select[name=category]')?.value === 'Modular Kitchen'`), await js(`location.pathname + location.hash + ' ' + (document.querySelector('#contact select[name=category]')?.value ?? '-') + ' / ' + (document.querySelector('#contact #subject')?.value ?? '-')`))
  await sleep(600)
  check('public: the form is brought into view', await js(`(() => { const r = document.querySelector('#contact').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0 })()`))
  // Leaving and coming back within the minute does not choose it again.
  await js(`document.querySelector('a[href="/about"]').click()`)
  await waitFor(`location.pathname === '/about'`)
  await js(`document.querySelector('a.logo').click()`)
  await waitFor(`location.pathname === '/' && Boolean(document.querySelector('#contact select[name=category]'))`)
  await sleep(600)
  check('public: the choice is used once: back on the home page the form is empty', (await js(`(document.querySelector('#contact select[name=category]')?.value ?? '-') + ' / ' + (document.querySelector('#contact #subject')?.value ?? '-')`)) === ' / ', await js(`(document.querySelector('#contact select[name=category]')?.value ?? '-') + ' / ' + (document.querySelector('#contact #subject')?.value ?? '-')`))
  // W6: a further service with a description or more pictures leads to a
  // page of its own; one with neither keeps "Request a consultation".
  await js(`document.querySelector('#services .bw-tile-other').scrollIntoView({ block: 'center', behavior: 'instant' })`)
  await sleep(600)
  const furtherCards = await js(`JSON.stringify([...document.querySelectorAll('#services .bw-tile-other .sa27')].map((card) => [card.dataset.service, card.querySelector('.bd27 a.lk2')?.getAttribute('href') ?? '', card.querySelector('.pc29')?.textContent ?? '', card.querySelector('.no27')?.textContent ?? '']))`)
  check('public: a further service with a description or more pictures leads to its own page; the others keep "Request a consultation"', furtherCards === JSON.stringify([['Interior Design', '/services/interior-design', '', '07'], ['Renovation', '#contact', '', '08'], ['Interior Fit-out', '/services/interior-fit-out', '3 photos', '09'], ['2D & 3D Design Layout and Visualization', '#contact', '', '10']]), furtherCards)
  await sleep(1500)
  await shot('public-1440-further-services', '#services .bw-tile-other')
  await js(`document.querySelector('#services .bw-tile-other .sa27:nth-child(3) .bd27 a.lk2').click()`)
  check('public: the further service\'s link opens its page', await waitFor(`location.pathname === '/services/interior-fit-out' && document.querySelectorAll('figure.dp-ph').length === 3`), await js('location.pathname'))
  const fitPhotos = await readDetailPhotos()
  const fitHead = await js(`({ title: document.title, h1: document.querySelector('h1')?.textContent.trim(), num: document.querySelector('.dp-op .dp-num')?.textContent ?? '', text: document.querySelector('.dp-op .ds')?.textContent ?? '', count: document.querySelector('.dp-op .dp-ct')?.textContent ?? '', index: [...document.querySelectorAll('nav[aria-label="More services"] a')].map((a) => a.getAttribute('href')) })`)
  check('public: the further service\'s page has its name, number and description, its photo (still a labelled sample) and its two further pictures with their descriptions', fitHead.title.startsWith('Interior Fit-out') && fitHead.h1 === 'Interior Fit-out' && fitHead.num === '09' && fitHead.text === 'Shop and office interiors fitted out from bare shell to handover.' && fitHead.count === '3 photographs' && fitPhotos.caps.startsWith('01 ') && fitPhotos.caps.endsWith('|02 Counter during the fit-out|03 Finished shelving') && fitPhotos.sample === '100' && fitPhotos.published === '011' && fitPhotos.own && fitPhotos.shapes, JSON.stringify({ ...fitHead, ...fitPhotos }))
  check('public: the picture cards name the six, then the further services that have a page, but not the page itself', fitHead.index.length === 7 && fitHead.index[0] === '/services/modular-kitchen' && fitHead.index.slice(6).join(',') === '/services/interior-design' && !fitHead.index.includes('/services/interior-fit-out'), JSON.stringify(fitHead.index))
  const fitNext = await readNextBand()
  check('public: after the last further service, the next service is the first again, with at least two of its three photos', fitNext.number === '01' && fitNext.to === '/services/modular-kitchen' && fitNext.total === 3 && fitNext.frames >= 2 && fitNext.whole && fitNext.level && fitNext.inside, JSON.stringify(fitNext))
  check('public: no sideways scrolling on a further service\'s page', await noOverflow())
  await shot('public-1440-further-service-page')
  const footerLinks = await js(`JSON.stringify(['Interior Fit-out', 'Renovation'].map((name) => [...document.querySelectorAll('.bw-footer a')].find((a) => a.textContent === name)?.getAttribute('href') ?? ''))`)
  check('public: the footer leads to a further service\'s page only when it has one', footerLinks === JSON.stringify(['/services/interior-fit-out', '/#services']), footerLinks)
  await js(`document.querySelectorAll('figure.dp-ph .dp-fr')[2].click()`)
  await waitFor(`document.querySelector('dialog.bw-svc-viewer[open]')`)
  await sleep(400)
  check('public: full screen, the further service\'s pictures with their descriptions', (await text('dialog.bw-svc-viewer .ct19')) === '3 | 3' && (await text('dialog.bw-svc-viewer figcaption')) === 'Finished shelving', `${await text('dialog.bw-svc-viewer .ct19')} :: ${await text('dialog.bw-svc-viewer figcaption')}`)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Page.navigate', { url: `${ON}/services/interior-design` })
  await waitFor(`document.querySelector('h1')?.textContent.trim() === 'Interior Design' && document.querySelector('figure.dp-ph img')?.complete`)
  const designHead = await js(`({ num: document.querySelector('.dp-op .dp-num')?.textContent ?? '', text: document.querySelector('.dp-op .ds')?.textContent ?? '', figures: document.querySelectorAll('figure.dp-ph').length, count: Boolean(document.querySelector('.dp-op .dp-ct')), sheet: Boolean(document.querySelector('.dp-ps')), sample: Boolean(document.querySelector('figure.dp-ph .bw-sample')) })`)
  check('public: a further service with only a description has a page with that description and its photo, still labelled as a sample', designHead.num === '07' && designHead.text === 'Interiors planned room by room before anything is built.' && designHead.figures === 1 && !designHead.count && !designHead.sheet && designHead.sample, JSON.stringify(designHead))
  await send('Page.navigate', { url: `${ON}/services/renovation` })
  check('public: a further service with neither has no page of its own', await waitFor(`document.querySelector('h1')?.textContent.trim() === 'Service not found'`), await text('h1'))
  // The material group's page: the close-up and its further pictures.
  await send('Page.navigate', { url: `${ON}/materials/system-door-fronts` })
  await waitFor(`document.querySelectorAll('#m-glass-doors figure.dp-ph').length === 4`)
  const matPhotos = await readDetailPhotos('#m-glass-doors')
  const matHead = await js(`({ h1: document.querySelector('h1')?.textContent.trim(), h2: document.querySelector('#m-glass-doors h2')?.textContent, count: document.querySelector('#m-glass-doors .dp-ct')?.textContent ?? '' })`)
  check('public: the material group\'s page shows the close-up and its three further pictures, described by the material where they have no description of their own', matHead.h1 === 'System Door Fronts' && matHead.h2 === 'Glass doors' && matHead.count === '4 close-up photos' && matPhotos.published === '0111' && matPhotos.own && matPhotos.caps.split('|').slice(1).every((cap) => / Glass doors$/.test(cap)) && matPhotos.shapes, JSON.stringify({ ...matHead, ...matPhotos }))
  await shot('public-1440-material-page')
  const groupPics = await readDetailPhotos('.dm-ps')
  const groupHead = await js(`({ count: document.querySelector('.dm-op .dp-ct')?.textContent ?? '', label: document.querySelector('.dm-ps')?.getAttribute('aria-label') ?? '', before: Boolean(document.querySelector('.dm-ps').compareDocumentPosition(document.querySelector('.dm-ch')) & Node.DOCUMENT_POSITION_FOLLOWING), numbers: [...document.querySelectorAll('figure.dp-ph .dp-n')].map((n) => n.textContent) })`)
  check('public: the group\'s own pictures come first, captioned with their descriptions, whole', groupHead.label === 'Pictures: System Door Fronts' && groupHead.before && groupPics.caps === '01 Door fronts side by side|02 Glass and lacquered fronts' && groupPics.published === '11' && groupPics.own && groupPics.shapes && groupHead.count.includes(' · 2 photographs · '), JSON.stringify({ ...groupHead, ...groupPics }))
  const doorGap = await js(`Math.round(document.querySelector('.dm-ps .dp-fr').getBoundingClientRect().top - document.querySelector('.dm-op').getBoundingClientRect().bottom)`)
  check('public: the group\'s pictures keep a clear space from the opening above', doorGap >= 64, String(doorGap))
  check('public: the close-ups are numbered after the group\'s pictures, without gaps', groupHead.numbers.length > 2 && groupHead.numbers.every((n, index) => n === String(index + 1).padStart(2, '0')), groupHead.numbers.join(','))
  await shot('public-1440-material-group-pictures', '.dm-ps')
  await js(`document.querySelector('#m-glass-doors figure.dp-ph .dp-fr').click()`)
  await waitFor(`document.querySelector('dialog.bw-mat-viewer[open]')`)
  await sleep(400)
  const glassNumber = await js(`document.querySelector('#m-glass-doors figure.dp-ph .dp-n')?.textContent ?? ''`)
  check('public: full screen, a close-up opens at its own number, after the group\'s pictures', (await text('dialog.bw-mat-viewer .ct19')).startsWith(`${Number(glassNumber)} | ${groupHead.numbers.length}`), `${glassNumber} :: ${await text('dialog.bw-mat-viewer .ct19')}`)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await waitFor(`!document.querySelector('dialog.bw-mat-viewer[open]')`)
  check('public: no sideways scrolling on the material group\'s page', await noOverflow())
  const matCards = await readCards('More materials')
  check('public: the other material groups as picture cards, not this one, each with its count of options, the lines level', matCards && matCards.hrefs.length > 0 && matCards.hrefs.every((h) => h.startsWith('/materials/')) && !matCards.hrefs.includes('/materials/system-door-fronts') && matCards.counts.every((c) => / options?$/.test(c)) && matCards.frames && matCards.level && matCards.inside && matCards.rows === (matCards.hrefs.length <= 4 ? 1 : 2), JSON.stringify(matCards))
  await js(`document.querySelector('nav[aria-label="More materials"]').scrollIntoView({ block: 'center', behavior: 'instant' })`)
  await sleep(900)
  await shot('public-1440-material-cards', 'section.dp-cs')
  await js(`document.querySelector('#m-glass-doors .tx a').click()`)
  check('public: "Ask about this material" opens the home page\'s form with the material as the subject', await waitFor(`location.pathname === '/' && document.querySelector('#contact #subject')?.value === 'Glass doors' && document.querySelector('#contact select[name=category]')?.value === 'General Inquiry'`), await js(`(document.querySelector('#contact select[name=category]')?.value ?? '-') + ' / ' + (document.querySelector('#contact #subject')?.value ?? '-')`))
  await send('Page.navigate', { url: `${ON}/materials/hardware-and-accessories` })
  await waitFor(`document.querySelectorAll('.dm-ps figure.dp-ph').length === 1`)
  const hardwarePics = await readDetailPhotos('.dm-ps')
  const hardwareHead = await js(`({ h1: document.querySelector('h1')?.textContent.trim(), count: document.querySelector('.dm-op .dp-ct')?.textContent ?? '', list: Boolean(document.querySelector('.dm-ix')), rows: document.querySelectorAll('.dm-rows li').length, after: Boolean(document.querySelector('.dm-ps').compareDocumentPosition(document.querySelector('.dm-rows')) & Node.DOCUMENT_POSITION_FOLLOWING) })`)
  check('public: a group without close-ups shows its picture first, then its materials as lines', hardwareHead.h1 === 'Hardware & Accessories' && hardwareHead.count === '3 options · 1 photograph' && !hardwareHead.list && hardwareHead.rows === 3 && hardwareHead.after && hardwarePics.caps === '01 Hinges and drawer runners' && hardwarePics.published === '1' && hardwarePics.own && hardwarePics.shapes, JSON.stringify({ ...hardwareHead, ...hardwarePics }))
  const hardwareGaps = await js(`(() => { const head = document.querySelector('.dm-op').getBoundingClientRect(); const pic = document.querySelector('.dm-ps .dp-fr').getBoundingClientRect(); const cap = document.querySelector('.dm-ps figcaption').getBoundingClientRect(); const rows = document.querySelector('.dm-rows li').getBoundingClientRect(); return { top: Math.round(pic.top - head.bottom), bottom: Math.round(rows.top - cap.bottom) } })()`)
  check('public: the group\'s pictures keep a clear space from the opening above and the lines below', hardwareGaps.top >= 64 && hardwareGaps.bottom >= 64, JSON.stringify(hardwareGaps))
  check('public: no sideways scrolling on the page of a group without close-ups', await noOverflow())
  await shot('public-1440-material-group-no-closeups')
  await js(`document.querySelector('.dm-ps .dp-fr').click()`)
  await waitFor(`document.querySelector('dialog.bw-mat-viewer[open]')`)
  await sleep(400)
  check('public: full screen, the group\'s picture with its description', (await text('dialog.bw-mat-viewer .ct19')) === '1 | 1' && (await text('dialog.bw-mat-viewer figcaption')) === 'Hinges and drawer runners', `${await text('dialog.bw-mat-viewer .ct19')} :: ${await text('dialog.bw-mat-viewer figcaption')}`)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await login(ON, 'admin@example.com')
  await waitFor(overviewReady)
  await openSection('Home')

  // ---- The Home background video ----
  await js(`document.querySelector('.adm-wv-entry.is-video').click()`)
  await waitFor(itemReady)
  const videoFile = '[aria-label="Video file for the background video"]'
  check('video: the video spot opens, empty at first', (await itemHeading()) === 'Background video' && !(await exists('.adm-wv-stage video')) && (await text('.adm-wv-stage')).includes('No video'))
  await chooseFile(videoFile, 'notes.txt', 'text/plain')
  await waitFor(`document.querySelector('.adm-wv-media [role=alert]')`)
  check('video: a file that is not a video is refused with a plain message', (await text('.adm-wv-media [role=alert]')).includes('Use an MP4 or MOV video.'))
  await chooseVideo(videoFile)
  await waitFor(`document.querySelector('.adm-wv-stage .adm-wv-tag')?.textContent === 'Video'`)
  await waitFor(`document.querySelector('.adm-wv-stage video')?.src.startsWith('blob:') && document.querySelector('.adm-wv-stage video').readyState >= 1`)
  check('video: the uploaded video plays in its spot, muted, with its size and length', (await js(`(() => { const v = document.querySelector('.adm-wv-stage video'); return v.src.startsWith('blob:') && v.videoWidth === 640 && v.muted })()`)) && /^640 × 360 · \d+ s$/.test(await text('.adm-wv-size')), await text('.adm-wv-size'))
  await sleep(150)
  check('video: a video without a description blocks saving', (await buttonState('Save draft')) === 'disabled' && (await text('#website-photos-home_video-0-alt-note')) === 'Describe the video in a few words.')
  await setValue('#website-photos-home_video-0-alt', 'Test pattern video')
  await setValue('#website-photos-home_video-0-caption', 'Checked caption')
  await sleep(150)
  await shot('admin-1440-video')
  await save()
  check('video: saved as Photos', (await saveResults()) === 'Photos saved', await errorsShown())
  check('video: nothing public before publishing', !(await publicContent()).data.photos.home_video?.[0]?.video)
  await closeItem()
  check('video: the large photos part says they are hidden while the video plays', (await text(`${partSel('Large photos')} .adm-wv-banner`)).includes('Hidden while the video plays.'))
  await waitFor(`document.querySelector('.adm-wv-live video.bw-hero-video')`)
  check('video: the live picture shows the video', await exists('.adm-wv-live video.bw-hero-video'))
  await openPublish()
  await previewRow('Photos')
  await waitFor(`document.querySelector('.adm-wv-pubpreview video.bw-hero-video')?.src.startsWith('blob:')`)
  await waitFor(`document.querySelector('.adm-wv-pubpreview video.bw-hero-video').readyState >= 2`)
  const previewVideo = await js(`(() => { const v = document.querySelector('.adm-wv-pubpreview video.bw-hero-video'); const card = document.querySelector('.adm-wv-pubpreview .bw-hero-film'); return { label: v.getAttribute('aria-label'), muted: v.muted, loop: v.loop, card: card?.querySelector('.cap')?.innerText.trim() ?? '', button: card?.querySelector('button')?.innerText.trim() ?? '', sample: Boolean(document.querySelector('.adm-wv-pubpreview .bw-hero-sample')) } })()`)
  check('video: preview plays the video in the real Home section, with its caption, a pause button and no sample label', previewVideo.label === 'Test pattern video' && previewVideo.muted && previewVideo.loop && previewVideo.card.toUpperCase() === 'CHECKED CAPTION' && previewVideo.button.toUpperCase() === 'PAUSE VIDEO' && !previewVideo.sample, JSON.stringify(previewVideo))
  check('video: the preview says the large photos are shown only if the video cannot play', (await text('.adm-wv-pubpreview .adm-w-preview-list h3')).includes('only if the video cannot play'))
  await publishRow('Photos')
  const publishedVideo = await publicContent()
  const videoId = publishedVideo.data.photos.home_video[0].video
  check('video: public content names the uploaded video', /^[0-9a-f-]{36}$/.test(videoId) && publishedVideo.data.photos.home_video[0].caption === 'Checked caption')
  check('video: the published video and its still picture are served without a login', (await js(`Promise.all(['', '/poster'].map((part) => fetch('/api/website/videos/${videoId}' + part, { credentials: 'omit' }).then((r) => r.status + ' ' + r.headers.get('content-type')))).then((all) => all.join(' | '))`)) === '200 video/mp4 | 200 image/jpeg')
  check('video: an unknown video is not served', (await js(`fetch('/api/website/videos/00000000-0000-4000-8000-000000000000').then((r) => r.status)`)) === 404)
  await backToEditing()
  await send('Page.navigate', { url: `${ON}/` })
  await waitFor(`document.querySelector('#home video.bw-hero-video')?.src.includes('/api/website/videos/')`)
  await waitFor(`document.querySelector('#home video.bw-hero-video').readyState >= 2`)
  const publicVideo = await js(`(() => { const v = document.querySelector('#home video.bw-hero-video'); return { src: new URL(v.src).pathname, poster: new URL(v.poster).pathname, width: v.videoWidth, card: document.querySelector('#home .bw-hero-film .cap').innerText.trim(), text: document.querySelector('#home').innerText } })()`)
  check('public: the Home section plays the published video', publicVideo.src === `/api/website/videos/${videoId}` && publicVideo.poster === `/api/website/videos/${videoId}/poster` && publicVideo.width === 640 && publicVideo.card.toUpperCase() === 'CHECKED CAPTION', JSON.stringify({ ...publicVideo, text: undefined }))
  check('public: the page does not say "Silent video"', !/silent video/i.test(publicVideo.text))
  await sleep(1500)
  check('public: the published video starts by itself', await js(`(() => { const v = document.querySelector('#home video.bw-hero-video'); return !v.paused && v.currentTime > 0 })()`))
  await shot('public-1440-home-video', '#home')
  await login(ON, 'admin@example.com')
  await waitFor(overviewReady)
  check('overview: the Home card shows the video', (await cardMeta('Home')).includes('Video'))
  await openSection('Home')
  check('video: the video spot card says Video', (await text(`${partSel('Hero')} .adm-wv-entry.is-video .adm-wv-tag`)) === 'Video')
  await js(`document.querySelector('.adm-wv-entry.is-video').click()`)
  await waitFor(`document.querySelector('#website-photos-home_video-0-alt')`)
  await clickButton('Remove video')
  await sleep(150)
  check('video: "Remove video" empties the spot in the form', !(await exists('.adm-wv-stage video')) && !(await exists('#website-photos-home_video-0-alt')) && (await buttonState('Save draft')) === 'enabled')
  await clickButton('Undo')
  await sleep(150)
  await closeItem()

  // ---- W5: a video behind Process, more pictures in the team frame ----
  await openSection('Process')
  check('process video: the opening part shows a video spot beside the section photo, empty at first', (await text(`${partSel('Heading')} .adm-wv-entry.is-video`)).includes('No video') && (await count(`${partSel('Heading')} .adm-wv-entry.is-video`)) === 1, await text(partSel('Heading')))
  await js(`document.querySelector(${q(`${partSel('Heading')} .adm-wv-entry.is-video`)}).click()`)
  await waitFor(itemReady)
  check('process video: it opens as the background video, saying the photo shows while there is none', (await itemHeading()) === 'Background video' && (await text('.adm-wv-stage')).includes('the section photo shows'), await text('.adm-wv-stage'))
  await chooseVideo(videoFile)
  await waitFor(`document.querySelector('.adm-wv-stage .adm-wv-tag')?.textContent === 'Video'`)
  await waitFor(`document.querySelector('.adm-wv-stage video')?.src.startsWith('blob:')`)
  await sleep(150)
  check('process video: a video without a description blocks saving', (await buttonState('Save draft')) === 'disabled' && (await text('#website-photos-process_video-0-alt-note')) === 'Describe the video in a few words.')
  await setValue('#website-photos-process_video-0-alt', 'Process test video')
  await setValue('#website-photos-process_video-0-caption', 'On site')
  await sleep(150)
  await save()
  check('process video: saved as Photos', (await saveResults()) === 'Photos saved', await errorsShown())
  const storedProcess = await js(`fetch('/__test/website-draft?key=photos').then((r) => r.json())`)
  check('process video: only the field that was used is added to the stored content', storedProcess.fields.includes('process_video') && !storedProcess.fields.includes('about_team_more'), storedProcess.fields.join(','))
  await closeItem()
  check('process video: the live picture plays it behind the steps', await waitFor(`document.querySelector('.adm-wv-live video.bw-proc-video')`))
  await shot('admin-1440-process-video')
  await openSection('About')
  await openEntry('Team', 0)
  check('team: the team photo offers more pictures under it, none yet', (await text(`${moreList('about_team_more')} .adm-wv-more-h`)).replace(/\s+/g, '') === 'Morepictures0/7' && (await moreCount('about_team_more')) === 0, await text(moreList('about_team_more')))
  check('team: the help asks for no names or positions', (await text('.adm-wv-item')).includes('without names or positions'))
  await chooseFiles(`${moreList('about_team_more')} [aria-label="Photo files for more pictures"]`, ['team-a.jpg', 'team-b.jpg'])
  check('team: two pictures are uploaded', await moreReady('about_team_more', 2))
  await sleep(150)
  check('team: a team picture needs a description', (await buttonState('Save draft')) === 'disabled' && (await text('#website-photos-about_team_more-0-alt-note')) === 'Describe the photo in a few words.')
  await setValue('#website-photos-about_team_more-0-alt', 'The team on site')
  await setValue('#website-photos-about_team_more-1-alt', 'The team at the workshop')
  await sleep(150)
  await save()
  check('team: saved into the same Photos draft', (await saveResults()) === 'Photos saved', await errorsShown())
  await closeItem()
  check('team: the team card counts the further pictures', (await text(`${partSel('Team')} .adm-wv-more-n`)) === '+2', await text(partSel('Team')))
  await openPublish()
  check('W5: the Photos row names Process and About', /Process/.test(await pubRowText('Photos')) && /About/.test(await pubRowText('Photos')), await pubRowText('Photos'))
  await rowButton('Photos', 'Preview')
  await waitFor(`document.querySelectorAll('.adm-wv-pubpreview .adm-w-preview').length === 2`)
  check('W5: the preview shows the Process video and counts the team pictures', (await waitFor(`document.querySelector('.adm-wv-pubpreview video.bw-proc-video')?.src.startsWith('blob:')`)) && (await waitFor(`document.querySelector('.adm-wv-pubpreview .bw-team .tm29 .dp-ct')?.textContent === '2 photographs'`)), await text('.adm-wv-pubpreview'))
  await shot('admin-1440-w5-preview')
  await publishRow('Photos')
  const w5Public = (await publicContent()).data.photos
  const processVideoId = w5Public.process_video?.[0]?.video ?? ''
  check('W5: published content has the Process video and the two team pictures', /^[0-9a-f-]{36}$/.test(processVideoId) && w5Public.process_video[0].caption === 'On site' && w5Public.about_team_more?.length === 2, JSON.stringify(Object.keys(w5Public)))
  check('W5: the Process video is served without a login', (await js(`fetch('/api/website/videos/${processVideoId}', { credentials: 'omit' }).then((r) => r.status)`)) === 200)
  await backToEditing()
  await send('Page.navigate', { url: `${ON}/` })
  await waitFor(`document.querySelector('#process video.bw-proc-video')`)
  await js(`document.querySelector('#process').scrollIntoView({ block: 'start', behavior: 'instant' })`)
  await waitFor(`document.querySelector('#process video.bw-proc-video')?.readyState >= 2`)
  await sleep(1200)
  // On a busy PC the video can take a little longer to start: wait for it up to 6 s more.
  for (let i = 0; i < 30 && (await js(`document.querySelector('#process video.bw-proc-video').paused`)); i += 1) await sleep(200)
  const processFilm = await js(`(() => { const v = document.querySelector('#process video.bw-proc-video'); const c = document.querySelector('#process .bw-proc-film'); return { src: new URL(v.src || v.currentSrc).pathname, muted: v.muted, loop: v.loop, playing: !v.paused, label: v.getAttribute('aria-label'), cap: c?.innerText.trim() ?? '', button: c?.querySelector('button')?.innerText.trim() ?? '', sample: Boolean(document.querySelector('#process .bg .bw-sample')) } })()`)
  check('public: Process plays the published video, muted and looping, with its caption and a pause button', processFilm.src === `/api/website/videos/${processVideoId}` && processFilm.muted && processFilm.loop && processFilm.playing && processFilm.label === 'Process test video' && /ON SITE/i.test(processFilm.cap) && /PAUSE/i.test(processFilm.button) && !processFilm.sample, JSON.stringify(processFilm))
  await shot('public-1440-process-video', '#process')
  await send('Page.navigate', { url: `${ON}/about` })
  await waitFor(`document.querySelector('#team .bw-team-photo img')`)
  await js(`document.querySelector('#team').scrollIntoView({ block: 'center', behavior: 'instant' })`)
  await sleep(700)
  // The test data has no team photo: the team's pictures are the two uploaded ones.
  check('public: the About page\'s team part counts the pictures and leads to the team\'s page', (await text('#team .tm29 .dp-ct')) === '2 photographs' && (await js(`document.querySelector('#team .tm29 a.btn')?.getAttribute('href')`)) === '/about/team' && (await js(`document.querySelector('#team .bw-team-photo a')?.getAttribute('href')`)) === '/about/team', await text('#team'))
  await shot('public-1440-team-teaser', '#team')
  await js(`document.querySelector('#team .tm29 a.btn').click()`)
  check('public: "Meet the team" opens the team\'s page', await waitFor(`location.pathname === '/about/team' && document.querySelectorAll('figure.dp-ph').length === 2`), await js('location.pathname'))
  const teamPhotos = await readDetailPhotos()
  const teamPage = await js(`({ h1: document.querySelector('h1')?.textContent.trim(), values: document.querySelectorAll('.tm-vl .vl > li').length })`)
  check('public: the team\'s page opens with the first picture, then the second, each with its description, then the core values', teamPage.h1 !== '' && teamPhotos.caps === '01 The team on site|02 The team at the workshop' && teamPhotos.own && teamPhotos.published === '11' && teamPhotos.shapes && teamPage.values === 4, JSON.stringify({ ...teamPage, ...teamPhotos }))
  await shot('public-1440-team-page')
  check('public: no sideways scrolling on the team\'s page', await noOverflow())

  // ---- W7: video reviews (a client speaking on camera) ----
  await login(ON, 'admin@example.com')
  await waitFor(overviewReady)
  await openSection('Reviews')
  const clipsPart = partSel('Video reviews')
  const clipsList = '#website-reviews_videos-clips'
  const reviewFile = '[aria-label="Video file for a video review"]'
  check('W7: the Reviews tab has a Video reviews part before the written reviews, empty, with a card to add one', (await partTitles()) === 'Heading,Video reviews,Reviews,Mentions' && (await text(`${clipsPart} .adm-wv-part-h .adm-wv-count`)) === '0' && (await count(`${clipsPart} .adm-wv-entry:not(.is-add)`)) === 0 && (await text(`${clipsPart} .adm-wv-entry.is-add`)) === 'Add video review', await partTitles())
  await js(`document.querySelector(${q(`${clipsPart} .adm-wv-entry.is-add`)}).click()`)
  await waitFor(itemReady)
  check('W7: it opens the list of video reviews, none yet, and says they play with their sound', (await itemHeading()) === 'Video reviews' && (await text(`${clipsList} .adm-wv-more-h`)).replace(/\s+/g, '') === 'Videoreviews0/6' && (await text(clipsList)).includes('with its sound') && (await text(clipsList)).includes('up to 90 s'), await text(clipsList))
  const kindsBefore = (await js(`fetch('/__test/video-kinds').then((r) => r.json())`)).kinds.length
  await chooseFile(reviewFile, 'notes.txt', 'text/plain')
  await sleep(200)
  check('W7: a file that is not a video is refused before anything is sent', (await text(`${clipsList} .adm-w-err`)) === 'Use an MP4 or MOV video.' && (await count(`${clipsList} .adm-wv-more-item`)) === 0, await text(clipsList))
  await chooseVideo(reviewFile)
  await waitFor(`document.querySelector(${q(`${clipsList} .adm-wv-more-item video`)})?.src.startsWith('blob:')`, 12000)
  await sleep(150)
  const kindsAfter = (await js(`fetch('/__test/video-kinds').then((r) => r.json())`)).kinds
  check('W7: the video is sent as a video review, so the server keeps its sound', kindsAfter.length === kindsBefore + 1 && kindsAfter.at(-1) === 'review' && kindsAfter.slice(0, kindsBefore).every((kind) => kind === ''), JSON.stringify(kindsAfter))
  const clipPlayer = await js(`(() => { const v = document.querySelector(${q(`${clipsList} .adm-wv-more-item video`)}); return { controls: v.controls, muted: v.muted, autoplay: v.autoplay, poster: v.poster.startsWith('blob:') } })()`)
  check('W7: the uploaded video can be played here with its sound; it does not start by itself', clipPlayer.controls && !clipPlayer.muted && !clipPlayer.autoplay && clipPlayer.poster, JSON.stringify(clipPlayer))
  check('W7: a video review without a name blocks saving', (await buttonState('Save draft')) === 'disabled' && (await text('#website-photos-reviews_videos-0-name-note')) === 'Required.', await saveState())
  await setValue('#website-photos-reviews_videos-0-name', 'Sample Client')
  await setValue('#website-photos-reviews_videos-0-detail', 'Sample Studio')
  await setValue('#website-photos-reviews_videos-0-quote', 'It came out perfect.')
  await chooseVideo(reviewFile, '/__test/sample-video-upright')
  await waitFor(`[...document.querySelectorAll(${q(`${clipsList} .adm-wv-more-item video`)})].filter((v) => v.src.startsWith('blob:')).length === 2`, 12000)
  await setValue('#website-photos-reviews_videos-1-name', 'Second Client')
  await sleep(150)
  await clickLabel('Move video review 2 earlier')
  await sleep(200)
  check('W7: the second video review moved to the front with its words', (await valueOf('#website-photos-reviews_videos-0-name')) === 'Second Client' && (await valueOf('#website-photos-reviews_videos-1-name')) === 'Sample Client' && (await valueOf('#website-photos-reviews_videos-1-quote')) === 'It came out perfect.' && (await text(`${clipsList} .adm-wv-more-h`)).replace(/\s+/g, '') === 'Videoreviews2/6')
  await shot('admin-1440-video-reviews-item')
  await save()
  check('W7: saved as Photos', (await saveResults()) === 'Photos saved', await errorsShown())
  const storedClips = await js(`fetch('/__test/website-draft?key=photos').then((r) => r.json())`)
  check('W7: the stored Photos draft has the video reviews', storedClips.fields.includes('reviews_videos'), storedClips.fields.join(','))
  await closeItem()
  check('W7: the part shows a card per video review, by name, each marked Video', (await entryNames('Video reviews')) === 'Second Client|Sample Client' && (await text(`${clipsPart} .adm-wv-part-h .adm-wv-count`)) === '2' && (await count(`${clipsPart} .adm-wv-entry.is-video .adm-wv-tag.is-own`)) === 2, await text(clipsPart))
  check('W7: the live picture shows the two video cards first in the row, then the written reviews', (await waitFor(`[...document.querySelectorAll('.adm-wv-live .bw-rev-row figure.rc.v img')].filter((i) => i.src.startsWith('blob:')).length === 2`)) && (await js(`(() => { const kids = [...document.querySelector('.adm-wv-live .bw-rev-row').children].map((c) => c.tagName); return kids.slice(0, 2).join() === 'FIGURE,FIGURE' && kids.slice(2).every((t) => t === 'BLOCKQUOTE') && kids.length > 2 })()`)))
  check('W7: the live picture\'s row starts at the first video review', (await js(`document.querySelector('.adm-wv-live .bw-rev-row').scrollLeft`)) === 0)
  await js(`document.querySelector('.adm-wv-live')?.scrollIntoView({ block: 'center', behavior: 'instant' })`)
  await shot('admin-1440-video-reviews')
  await openPublish()
  check('W7: the Photos row names Reviews', /Reviews/.test(await pubRowText('Photos')), await pubRowText('Photos'))
  await rowButton('Photos', 'Preview')
  await waitFor(`document.querySelector('.adm-wv-pubpreview .adm-w-preview')`)
  check('W7: the preview shows the two video cards with their names', (await waitFor(`[...document.querySelectorAll('.adm-wv-pubpreview .bw-rev-row figure.rc.v img')].filter((i) => i.src.startsWith('blob:')).length === 2`)) && (await js(`[...document.querySelectorAll('.adm-wv-pubpreview .bw-rev-row figure.rc.v figcaption b')].map((b) => b.textContent).join('|')`)) === 'Second Client|Sample Client', await text('.adm-wv-pubpreview'))
  await shot('admin-1440-w7-preview')
  await publishRow('Photos')
  const w7Public = (await publicContent()).data.photos.reviews_videos ?? []
  check('W7: published content has the two video reviews in their order, with their words', w7Public.length === 2 && w7Public[0].name === 'Second Client' && w7Public[0].quote === '' && w7Public[1].name === 'Sample Client' && w7Public[1].detail === 'Sample Studio' && w7Public[1].quote === 'It came out perfect.' && w7Public.every((entry) => /^[0-9a-f-]{36}$/.test(entry.video)), JSON.stringify(w7Public))
  check('W7: a published video review and its still picture are served without a login', (await js(`Promise.all(['', '/poster'].map((part) => fetch('/api/website/videos/${w7Public[1]?.video}' + part, { credentials: 'omit' }).then((r) => r.status + ' ' + r.headers.get('content-type')))).then((all) => all.join(' | '))`)) === '200 video/mp4 | 200 image/jpeg')
  await backToEditing()
  await send('Page.navigate', { url: `${ON}/` })
  await waitFor(`document.querySelectorAll('#reviews .bw-rev-row figure.rc.v').length === 2`)
  await js(`document.querySelector('#reviews').scrollIntoView({ block: 'start', behavior: 'instant' })`)
  await waitFor(`[...document.querySelectorAll('#reviews .bw-rev-row figure.rc.v img')].every((img) => img.complete && img.naturalWidth > 0)`)
  await sleep(1200)
  const reviewRow = await js(`(() => { const row = document.querySelector('#reviews .bw-rev-row'); const kids = [...row.children]; const figs = kids.filter((k) => k.tagName === 'FIGURE'); const boxes = kids.slice(0, 3).map((k) => k.getBoundingClientRect()); return {
    order: kids.map((k) => k.tagName[0]).join(''), names: figs.map((f) => f.querySelector('figcaption b').textContent).join('|'), lines: figs.map((f) => f.querySelector('figcaption span').textContent).join('|'),
    quotes: figs.map((f) => f.querySelector('.vq28')?.textContent ?? '').join('|'), labels: figs.map((f) => f.querySelector('button').getAttribute('aria-label')).join('|'),
    posters: figs.map((f) => new URL(f.querySelector('img').src).pathname).join('|'), videos: row.querySelectorAll('video').length,
    level: boxes.every((b) => Math.abs(b.top - boxes[0].top) < 1.5 && Math.abs(b.height - boxes[0].height) < 1.5 && Math.abs(b.width - boxes[0].width) < 1.5),
    filled: figs.every((f) => { const b = f.querySelector('button').getBoundingClientRect(); const i = f.querySelector('img').getBoundingClientRect(); return b.height > 150 && Math.abs(i.width - b.width) < 1.5 && Math.abs(i.height - b.height) < 1.5 }),
    counter: document.querySelector('#reviews .nv17 span')?.textContent ?? '', left: row.scrollLeft,
    firstInView: (() => { const b = figs[0].getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth })(),
  } })()`)
  check('public: the video reviews are the first cards of the Reviews row, level with the written ones, each a still picture with a play mark, a name and a line', /^FFB+$/.test(reviewRow.order) && reviewRow.names === 'Second Client|Sample Client' && reviewRow.lines === 'Video review|Sample Studio' && reviewRow.quotes === '|“It came out perfect.”' && reviewRow.labels === 'Play the video review by Second Client|Play the video review by Sample Client' && reviewRow.posters === `/api/website/videos/${w7Public[0].video}/poster|/api/website/videos/${w7Public[1].video}/poster` && reviewRow.level && reviewRow.filled, JSON.stringify(reviewRow))
  check('public: the row starts at the first video review (not at the first written one)', reviewRow.left === 0 && reviewRow.firstInView && reviewRow.counter === '1–3 of 8', JSON.stringify({ left: reviewRow.left, counter: reviewRow.counter, firstInView: reviewRow.firstInView }))
  check('public: nothing plays in the row (no video is loaded until a visitor opens one)', reviewRow.videos === 0 && (await count('dialog.fv19[open]')) === 0)
  await shot('public-1440-video-reviews', '#reviews')
  await clickLabel('Play the video review by Sample Client')
  await waitFor(`document.querySelector('dialog.fv19[open] video')?.readyState >= 1`)
  await sleep(600)
  const reviewPlayer = await js(`(() => { const d = document.querySelector('dialog.fv19[open]'); const v = d.querySelector('video'); const r = v.getBoundingClientRect(); return { src: new URL(v.src).pathname, muted: v.muted, controls: v.controls, fit: getComputedStyle(v).objectFit, kind: d.querySelector('.ct19').textContent, title: d.querySelector('.nm19').textContent, label: d.getAttribute('aria-label'), name: v.getAttribute('aria-label'), inScreen: r.width > 0 && r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5, locked: document.documentElement.style.overflow === 'hidden' } })()`)
  check('public: a click opens the video review full screen, whole, with its sound on and controls', reviewPlayer.src === `/api/website/videos/${w7Public[1].video}` && reviewPlayer.muted === false && reviewPlayer.controls && reviewPlayer.fit === 'contain' && reviewPlayer.kind === 'Video review' && reviewPlayer.title === 'Sample Client' && reviewPlayer.label === 'Video review by Sample Client' && reviewPlayer.name === 'Sample Client: the video review' && reviewPlayer.inScreen && reviewPlayer.locked, JSON.stringify(reviewPlayer))
  await shot('public-1440-video-review-open')
  await js(`document.querySelector('dialog.fv19[open] .cl19').click()`)
  await sleep(300)
  check('public: closing it stops the video and frees the page', (await count('dialog.fv19[open]')) === 0 && (await count('#reviews video')) === 0 && (await js(`document.documentElement.style.overflow !== 'hidden'`)))
  // A visitor's own click this time, so the browser lets it start with its
  // sound. (The fake server's still picture is always a wide one: the
  // player takes the video's own shape once it plays.)
  await pressOn('[aria-label="Play the video review by Second Client"]')
  const uprightStarted = await waitFor(`(() => { const v = document.querySelector('dialog.fv19[open] video'); return Boolean(v && !v.paused && v.currentTime > 0 && v.videoWidth > 0) })()`, 8000)
  await sleep(400)
  const uprightReview = await js(`(() => { const v = document.querySelector('dialog.fv19[open] video'); if (!v) return { open: false }; const r = v.getBoundingClientRect(); const f = v.closest('.fr19').getBoundingClientRect(); return { open: true, vw: v.videoWidth, vh: v.videoHeight, muted: v.muted, paused: v.paused, upright: r.height > r.width, whole: Math.abs(r.width / r.height - v.videoWidth / v.videoHeight) < 0.02, inFrame: r.left >= f.left - 1 && r.right <= f.right + 1 && r.top >= f.top - 1 && r.bottom <= f.bottom + 1, inScreen: r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5 } })()`)
  check('public: after a visitor\'s click the video review plays with its sound', uprightStarted && uprightReview.open && uprightReview.muted === false && uprightReview.paused === false, JSON.stringify(uprightReview))
  check('public: an upright video review stays upright and whole', uprightReview.vh > uprightReview.vw && uprightReview.upright && uprightReview.whole && uprightReview.inFrame && uprightReview.inScreen, JSON.stringify(uprightReview))
  await shot('public-1440-video-review-upright')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(300)
  check('public: Escape closes the video review', (await count('dialog.fv19[open]')) === 0)
  await viewport(390, 844)
  await sleep(500)
  await js(`document.querySelector('#reviews').scrollIntoView({ block: 'start', behavior: 'instant' })`)
  await sleep(500)
  const phoneRow = await js(`(() => { const f = document.querySelector('#reviews .bw-rev-row figure.rc.v'); const r = f.getBoundingClientRect(); const b = f.querySelector('button').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), picture: Math.round(b.height), inside: r.left >= 0 && r.right <= innerWidth, left: document.querySelector('#reviews .bw-rev-row').scrollLeft, counter: document.querySelector('#reviews .nv17 span')?.textContent ?? '' } })()`)
  check('390: the row still starts at the first video review; its card fits the phone, with room for its picture', phoneRow.inside && phoneRow.left === 0 && phoneRow.counter === '1–1 of 8' && phoneRow.w > 280 && phoneRow.picture > 200 && (await noOverflow()), JSON.stringify(phoneRow))
  await shot('public-390-video-reviews', '#reviews')
  await viewport(1440)
  await sleep(300)

  // ---- W8: a team event on the Meet the Team page, and the Year in review ----
  await login(ON, 'admin@example.com')
  await waitFor(overviewReady)
  await openSection('About')
  const eventPart = partSel('Team event')
  const yearsPart = partSel('Year in review')
  const eventList = moreList('about_team_event')
  const yearsList = '#website-year_recaps-years'
  check('W8: the About tab ends with a Team event part and a Year in review part, both empty', (await partTitles()) === 'Heading & story,Photos & badge,Vision & Mission,Core values,Team,Team event,Year in review' && (await text(`${eventPart} .adm-wv-part-h .adm-wv-count`)) === '0' && (await text(`${yearsPart} .adm-wv-part-h .adm-wv-count`)) === '0' && (await text(`${yearsPart} .adm-wv-entry.is-add`)) === 'Add year', await partTitles())
  await openText('Team event')
  await setValue('#website-about-team_event_title', 'Sample Team Day 2026')
  await setValue('#website-about-team_event_text', 'A day of trust and learning.\nThank you for making it a memorable one.')
  await sleep(150)
  await closeItem()
  await clickLabel('Edit the pictures of Team event')
  await waitFor(itemReady)
  check('W8: the event\'s pictures open as one set, counted from 1, up to 100', (await itemHeading()) === 'Team event: pictures' && (await text(`${eventList} .adm-wv-more-h`)).replace(/\s+/g, '') === 'Pictures0/100' && (await text(eventList)).includes('without names or positions'), await text(eventList))
  const eventNames = Array.from({ length: 14 }, (_, index) => `event-${index + 1}.jpg`)
  await chooseFiles(`${eventList} [aria-label="Photo files for more pictures"]`, eventNames)
  check('W8: fourteen files chosen at once are uploaded one after the other', await moreReady('about_team_event', 14))
  check('W8: an event picture needs a description before saving', (await buttonState('Save draft')) === 'disabled' && (await text('#website-photos-about_team_event-0-alt-note')) === 'Describe the photo in a few words.', await saveState())
  for (let index = 0; index < 14; index += 1) await setValue(`#website-photos-about_team_event-${index}-alt`, `The team, moment ${index + 1}`)
  await sleep(200)
  check('W8: the set counts its pictures from 1', (await js(`[...document.querySelectorAll(${q(`${eventList} .adm-wv-more-pic .n`)})].slice(0, 3).map((el) => el.textContent).join(',')`)) === '1,2,3' && (await text(`${eventList} .adm-wv-count`)) === '14 / 100')
  await shot('admin-1440-w8-event-pictures')
  await closeItem()
  check('W8: the part shows one card for the set, with its count', (await text(`${eventPart} .adm-wv-entry .t`)) === '14 pictures' && (await text(`${eventPart} .adm-wv-more-n`)) === '+13' && (await text(`${eventPart} .adm-wv-part-h .adm-wv-count`)) === '14', await text(eventPart))

  await js(`document.querySelector(${q(`${yearsPart} .adm-wv-entry.is-add`)}).click()`)
  await waitFor(itemReady)
  check('W8: the years open as one list, none yet, and say the recap plays without sound', (await itemHeading()) === 'Year in review' && (await text(`${yearsList} .adm-wv-more-h`)).replace(/\s+/g, '') === 'Yearinreview0/12' && (await text(yearsList)).includes('stored without sound') && (await text(yearsList)).includes('up to 2 minutes'), await text(yearsList))
  await clickButton('Add year')
  await sleep(150)
  await setValue('#website-photos-year_recaps-0-year', '25')
  await sleep(150)
  check('W8: a year must be four digits', (await text('#website-photos-year_recaps-0-year-note')) === 'Enter the year as four digits, for example 2025.' && (await buttonState('Save draft')) === 'disabled', await text(yearsList))
  await setValue('#website-photos-year_recaps-0-year', '2025')
  await setValue('#website-photos-year_recaps-0-text', 'Thank you to everyone who walked with us.\nYour support fueled our growth.')
  await sleep(150)
  const recapKindsBefore = (await js(`fetch('/__test/video-kinds').then((r) => r.json())`)).kinds.length
  await chooseVideo('[aria-label="Recap video file for the year 2025"]', '/__test/sample-video-upright')
  await waitFor(`document.querySelector(${q(`${yearsList} .adm-wv-more-item video`)})?.src.startsWith('blob:')`, 12000)
  await sleep(150)
  const recapKinds = (await js(`fetch('/__test/video-kinds').then((r) => r.json())`)).kinds
  check('W8: the video is sent as a recap video', recapKinds.length === recapKindsBefore + 1 && recapKinds.at(-1) === 'recap', JSON.stringify(recapKinds))
  const recapPlayer = await js(`(() => { const v = document.querySelector(${q(`${yearsList} .adm-wv-more-item video`)}); return { controls: v.controls, muted: v.muted, autoplay: v.autoplay } })()`)
  check('W8: the recap can be played here, without sound; it does not start by itself', recapPlayer.controls && recapPlayer.muted && !recapPlayer.autoplay, JSON.stringify(recapPlayer))
  await clickButton('Add year')
  await sleep(150)
  await setValue('#website-photos-year_recaps-1-year', '2025')
  await sleep(150)
  check('W8: a year can be in the list only once', (await text('#website-photos-year_recaps-1-year-note')) === 'This year is already in the list.', await text(yearsList))
  await setValue('#website-photos-year_recaps-1-year', '2024')
  await setValue('#website-photos-year_recaps-1-text', 'Thank you, 2024. Looking forward to another year ahead.')
  await clickButton('Add year')
  await sleep(200)
  check('W8: three years in the list; the one added last is still empty', (await count(`${yearsList} .adm-wv-more-item`)) === 3 && (await text(`${yearsList} .adm-wv-count`)) === '3 / 12')
  await shot('admin-1440-w8-years-item')
  await save()
  check('W8: saved as About text and Photos', (await saveResults()) === 'About text saved | Photos saved', await errorsShown())
  const storedW8 = await js(`Promise.all(['about', 'photos'].map((key) => fetch('/__test/website-draft?key=' + key).then((r) => r.json()).then((x) => x.fields))).then((all) => all.flat())`)
  check('W8: the stored drafts have the event and the years', ['team_event_title', 'team_event_text', 'about_team_event', 'year_recaps'].every((key) => storedW8.includes(key)), storedW8.join(','))
  await closeItem()
  check('W8: the part shows a card per year; the year left empty was not stored', (await entryNames('Year in review')) === '2025|2024' && (await text(`${yearsPart} .adm-wv-part-h .adm-wv-count`)) === '2' && (await js(`[...document.querySelectorAll(${q(`${yearsPart} .adm-wv-entry.is-video .adm-wv-tag`)})].map((t) => t.textContent).join('|')`)) === 'Video|No video', await text(yearsPart))
  check('W8: the live picture of About shows the quiet line of years before the team', await waitFor(`[...document.querySelectorAll('.adm-wv-live .bw-years-link .ys a')].map((a) => a.textContent).join(',') === '2025,2024'`), await text('.adm-wv-live .bw-years-link'))
  await shot('admin-1440-w8-about')
  await openPublish()
  check('W8: the Photos row names About', /About/.test(await pubRowText('Photos')), await pubRowText('Photos'))
  await previewRow('About text')
  await publishRow('About text')
  await waitFor(`document.querySelector('.adm-alert.is-success')?.textContent.includes('About text published')`)
  await previewRow('Photos')
  check('W8: the preview of the photos shows the line of years on the About page', await waitFor(`[...document.querySelectorAll('.adm-wv-pubpreview .bw-years-link .ys a')].map((a) => a.textContent).join(',') === '2025,2024'`), await text('.adm-wv-pubpreview .bw-years-link'))
  await publishRow('Photos')
  await waitFor(`fetch('/api/website/content').then((r) => r.json()).then((x) => (x.data.photos.year_recaps ?? []).length === 2 && x.data.about.team_event_title === 'Sample Team Day 2026')`)
  const w8Public = (await publicContent()).data
  check('W8: published content has the event, its 14 pictures and the two years', w8Public.about.team_event_title === 'Sample Team Day 2026' && w8Public.photos.about_team_event.length === 14 && w8Public.photos.year_recaps.map((entry) => entry.year).join(',') === '2025,2024' && w8Public.photos.year_recaps[1].video === '', JSON.stringify(w8Public.photos.year_recaps))
  check('W8: the published recap and its still picture are served without a login', (await js(`Promise.all(['', '/poster'].map((part) => fetch('/api/website/videos/${w8Public.photos.year_recaps[0]?.video}' + part, { credentials: 'omit' }).then((r) => r.status))).then((all) => all.join(','))`)) === '200,200')
  await backToEditing()

  // The About page: one quiet line of years, leading to the page.
  await send('Page.navigate', { url: `${ON}/about` })
  await waitFor(`document.querySelector('.bw-years-link .ys a')`)
  await js(`document.querySelector('.bw-years-link').scrollIntoView({ block: 'center', behavior: 'instant' })`)
  await sleep(900)
  const band = await js(`(() => { const b = document.querySelector('.bw-years-link'); const kids = [...b.parentElement.children]; return { years: [...b.querySelectorAll('.ys a')].map((a) => a.textContent + '>' + a.getAttribute('href')).join(' '), link: b.querySelector('.lk2').getAttribute('href'), before: kids[kids.indexOf(b) + 1]?.id, after: kids[kids.indexOf(b) - 1]?.id } })()`)
  check('public About: the years stand in one quiet line between the core values and the team, each leading to its chapter', band.years === '2025>/about/year-in-review#y2025 2024>/about/year-in-review#y2024' && band.link === '/about/year-in-review' && band.before === 'team' && band.after === 'values' && (await noOverflow()), JSON.stringify(band))
  await shot('public-1440-w8-about-band', '.bw-years-link')
  await js(`document.querySelector('.bw-years-link .ys a[href$="#y2024"]').click()`)
  await waitFor(`location.pathname === '/about/year-in-review' && document.querySelector('#y2024')`)
  await sleep(900)
  const arrived = await js(`(() => { const r = document.querySelector('#y2024').getBoundingClientRect(); return { top: Math.round(r.top), h1: document.querySelector('h1').textContent.replace(/\\s+/g, ' ').trim(), title: document.title } })()`)
  check('public years: a year\'s link arrives at that chapter of the Year in review page', arrived.h1 === 'Year in review.' && arrived.top >= 0 && arrived.top < 200 && arrived.title.startsWith('Year in review'), JSON.stringify(arrived))
  await js(`scrollTo({ top: 0, behavior: 'instant' })`)
  await waitFor(`[...document.querySelectorAll('.yr-fr img')].every((img) => img.complete && img.naturalWidth > 0) && document.querySelector('.yr-fr img')`)
  await sleep(900)
  const yearsPage = await js(`(() => {
    const chapters = [...document.querySelectorAll('.yr-ch')]
    const first = chapters[0]
    const frame = first.querySelector('.yr-fr').getBoundingClientRect()
    const img = first.querySelector('.yr-fr img')
    const column = first.querySelector('.w').getBoundingClientRect()
    return {
      order: chapters.map((c) => c.querySelector('.yr-n').textContent).join(','),
      kick: document.querySelector('.yr-op .kick').textContent,
      nav: [...document.querySelectorAll('.yr-nav a.yi')].map((a) => a.querySelector('.yy').textContent + '>' + a.getAttribute('href') + '>' + a.querySelector('.kd').textContent + '>' + (a.querySelector('.th img') ? 'still' : a.querySelector('.th.em') ? 'no still' : '?')).join(' '),
      label: first.querySelector('.yr-n').getAttribute('aria-label'), digits: first.querySelectorAll('.yr-n .dg').length,
      index: [...document.querySelectorAll('.yr-ix')].map((p) => p.textContent).join(','),
      next: [...document.querySelectorAll('.yr-go a')].map((a) => a.textContent.replace(/\\s+/g, ' ').trim() + '>' + a.getAttribute('href')).join(' '),
      bar: document.querySelector('.yr-bar').dataset.on ?? 'off', barShown: getComputedStyle(document.querySelector('.yr-bar .in2')).visibility,
      playing: [...document.querySelectorAll('.yr-fr video')].filter((v) => !v.paused).length,
      msg: [...first.querySelectorAll('.yr-msg p')].map((p) => p.textContent).join(' | '),
      play: first.querySelector('.yr-fr').getAttribute('aria-label'),
      whole: Math.abs(frame.width / frame.height - img.naturalWidth / img.naturalHeight) < 0.02,
      inScreen: frame.height <= innerHeight,
      endsWithColumn: Math.abs(frame.right - column.right) < 2,
      second: chapters[1].className, secondFilm: Boolean(chapters[1].querySelector('.yr-fr')),
    }
  })()`)
  check('public years: the newest year first, each with its message; the span of the years above the title', yearsPage.order === '2025,2024' && yearsPage.label === '2025' && yearsPage.digits === 4 && yearsPage.kick === '2024 – 2025' && yearsPage.msg === 'Thank you to everyone who walked with us. | Your support fueled our growth.', JSON.stringify(yearsPage))
  check('public years: the opening shows the years on one line, each with its still picture or none, leading to its chapter', yearsPage.nav === '2025>#y2025>Recap film>still 2024>#y2024>Message>no still', yearsPage.nav)
  check('public years: each chapter says its place and leads to the next one, the last back to the first', yearsPage.index === '0102,0202' && yearsPage.next === 'Before that: 2024 ↓>#y2024 Back to 2025 ↑>#y2025', JSON.stringify([yearsPage.index, yearsPage.next]))
  check('public years: the recap stands in a frame of its own shape, whole, ending with the column; at the top of the page nothing plays and the bar of the years is away', yearsPage.play === 'Play the 2025 recap' && yearsPage.whole && yearsPage.inScreen && yearsPage.endsWithColumn && yearsPage.playing === 0 && yearsPage.bar === 'off' && yearsPage.barShown === 'hidden', JSON.stringify(yearsPage))
  check('public years: a year without a recap video shows its message beside the year, no frame', yearsPage.second.includes('nov') && !yearsPage.secondFilm && (await noOverflow()), JSON.stringify(yearsPage))
  await shot('public-1440-w8-years-top')
  // The chapter on screen: its recap plays inside the frame, without sound.
  const inlineState = () => js(`(() => { const v = document.querySelector('.yr-ch .yr-fr video'); const bar = document.querySelector('.yr-bar'); const pp = document.querySelector('.yr-pp'); return { video: Boolean(v), paused: v ? v.paused : null, muted: v ? v.muted : null, loop: v ? v.loop : null, controls: v ? v.controls : null, src: v ? new URL(v.src).pathname : null, on: document.querySelector('.yr-film').classList.contains('on'), bar: bar.dataset.on ?? 'off', barShown: getComputedStyle(bar.querySelector('.in2')).visibility, current: [...bar.querySelectorAll('a[aria-current]')].map((a) => a.textContent).join(','), place: bar.querySelector('.ix').textContent, button: pp ? pp.textContent + '>' + pp.getAttribute('aria-label') : null, videos: document.querySelectorAll('.yr-fr video').length } })()`)
  const inlineUntil = async (test) => { let state = await inlineState(); for (let i = 0; i < 40 && !test(state); i += 1) { await sleep(200); state = await inlineState() } return state }
  await js(`document.querySelector('.yr-ch').scrollIntoView({ block: 'start', behavior: 'instant' })`)
  const inline = await inlineUntil((state) => state.video && state.paused === false && state.on && state.bar === 'yes')
  check('public years: while a chapter is on screen its recap plays inside the frame, without sound, over and over', inline.video && inline.paused === false && inline.muted === true && inline.loop === true && inline.controls === false && inline.src === `/api/website/videos/${w8Public.photos.year_recaps[0].video}` && inline.on && inline.videos === 1, JSON.stringify(inline))
  check('public years: a bar under the top bar says which year is in view', inline.bar === 'yes' && inline.barShown === 'visible' && inline.current === '2025' && inline.place === '01 / 02', JSON.stringify(inline))
  fs.writeFileSync(path.join(OUT, 'public-1440-w8-years.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  await js(`document.querySelector('.yr-pp').click()`)
  const held = await inlineUntil((state) => state.paused === true && state.button?.startsWith('Play'))
  check('public years: "Pause" under the frame stops the recap', inline.button === 'Pause>Pause the 2025 recap' && held.paused === true && held.button === 'Play>Play the 2025 recap here' && !held.on, JSON.stringify(held))
  await js(`document.querySelector('.yr-pp').click()`)
  const resumed = await inlineUntil((state) => state.paused === false && state.on)
  check('public years: "Play" under the frame plays it on', resumed.paused === false && resumed.button === 'Pause>Pause the 2025 recap', JSON.stringify(resumed))
  await clickLabel('Play the 2025 recap')
  await waitFor(`document.querySelector('dialog.fv19[open] video')`)
  await sleep(700)
  const recapOpen = await js(`(() => { const v = document.querySelector('dialog.fv19[open] video'); const r = v.getBoundingClientRect(); return { src: new URL(v.src).pathname, muted: v.muted, controls: v.controls, kind: document.querySelector('dialog.fv19 .ct19').textContent, name: document.querySelector('dialog.fv19 .nm19').textContent, inScreen: r.top >= 0 && r.bottom <= innerHeight + 1 && r.width > 0 } })()`)
  const behind = await inlineUntil((state) => state.paused === true)
  check('public years: while the recap is open full screen, the one in the frame behind it stops', behind.paused === true, JSON.stringify(behind))
  check('public years: a click opens the recap full screen, whole, without sound', recapOpen.src === `/api/website/videos/${w8Public.photos.year_recaps[0].video}` && recapOpen.muted === true && recapOpen.controls && recapOpen.kind === 'Recap' && recapOpen.name === '2025' && recapOpen.inScreen, JSON.stringify(recapOpen))
  await shot('public-1440-w8-recap-open')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(300)
  check('public years: Escape closes the recap', (await count('dialog.fv19[open]')) === 0)
  await js(`document.querySelectorAll('.yr-ch')[1].scrollIntoView({ block: 'start', behavior: 'instant' })`)
  const onward = await inlineUntil((state) => state.current === '2024' && state.paused === true)
  check('public years: at the next chapter the bar names that year and the recap that left the screen has stopped', onward.current === '2024' && onward.place === '02 / 02' && onward.paused === true, JSON.stringify(onward))
  await js(`document.querySelector('.yr-ch').scrollIntoView({ block: 'start', behavior: 'instant' })`)
  await sleep(400)
  await viewport(390, 844)
  await sleep(500)
  const yearsPhone = await js(`(() => { const first = document.querySelector('.yr-ch'); const frame = first.querySelector('.yr-fr').getBoundingClientRect(); const year = first.querySelector('.yr-n').getBoundingClientRect(); return { below: frame.top > year.bottom, inside: frame.left >= 0 && frame.right <= innerWidth + 1 && year.right <= innerWidth + 1, h: Math.round(frame.height) } })()`)
  check('390: on the Year in review page the film stands under its year and message, inside the phone', yearsPhone.below && yearsPhone.inside && yearsPhone.h <= 844 && (await noOverflow()), JSON.stringify(yearsPhone))
  check('390: the phone has no bar of the years (the opening\'s line of years is enough)', (await js(`getComputedStyle(document.querySelector('.yr-bar')).display`)) === 'none')
  await shot('public-390-w8-years')
  await viewport(1440)
  await sleep(300)

  // The Meet the Team page: the event as a chapter of its own.
  await send('Page.navigate', { url: `${ON}/about/team` })
  await waitFor(`document.querySelectorAll('#event .dp-sh[data-ready] .dp-ph').length === 12`, 12000)
  await js(`document.querySelector('#event').scrollIntoView({ block: 'start', behavior: 'instant' })`)
  await sleep(900)
  const eventPage = await js(`(() => { const e = document.querySelector('#event'); const kids = [...e.parentElement.children]; return { title: e.querySelector('h2').textContent.replace(/\\s+/g, ' ').trim(), text: [...e.querySelectorAll('.tx p')].map((p) => p.textContent).join(' | '), count: e.querySelector('.dp-ct').textContent, shown: e.querySelectorAll('.dp-ph').length, numbers: [...e.querySelectorAll('.dp-n')].map((n) => n.textContent).join(','), more: e.querySelector('.tm-more button')?.textContent, note: e.querySelector('.tm-more span')?.textContent, next: kids[kids.indexOf(e) + 1]?.className ?? '' } })()`)
  check('public team: the event is a chapter after the team\'s pictures, with its title, lines and count; the first twelve pictures are shown', eventPage.title === 'Sample Team Day 2026' && eventPage.text === 'A day of trust and learning. | Thank you for making it a memorable one.' && eventPage.count === '14 photographs' && eventPage.shown === 12 && eventPage.numbers.startsWith('01,02,03') && eventPage.numbers.endsWith('11,12') && eventPage.more === 'Show all 14 photographs' && eventPage.note === '12 of 14 shown' && eventPage.next.includes('tm-vl') && (await noOverflow()), JSON.stringify(eventPage))
  const eventRows = { ...(await readDetailPhotos('#event')), perRow: await js(`[...document.querySelectorAll('#event .dp-row')].map((row) => row.querySelectorAll('.dp-ph').length).join(',')`) }
  check('public team: the event\'s pictures stand whole in level rows, inside the column, each with its description', eventRows.shapes && eventRows.inside && eventRows.own && eventRows.perRow === '3,3,3,3', JSON.stringify(eventRows).slice(0, 400))
  await shot('public-1440-w8-team-event', '#event')
  await clickButton('Show all 14 photographs')
  await waitFor(`document.querySelectorAll('#event .dp-sh[data-ready] .dp-ph').length === 14`, 12000)
  await sleep(300)
  check('public team: "Show all" adds the rest, numbered on; the button goes', (await js(`[...document.querySelectorAll('#event .dp-n')].slice(-2).map((n) => n.textContent).join(',')`)) === '13,14' && !(await exists('#event .tm-more')) && (await js(`getComputedStyle(document.querySelector('#event .tm-ld')).display`)) === 'none')
  await js(`[...document.querySelectorAll('#event .dp-fr')][12].click()`)
  await waitFor(`document.querySelector('#event dialog.vw19[open]')`)
  await sleep(500)
  const eventViewer = await js(`(() => { const d = document.querySelector('#event dialog.vw19[open]'); return { text: d.querySelector('.tb19').textContent.replace(/\\s+/g, ' '), thumbs: d.querySelectorAll('.th19 button').length } })()`)
  check('public team: a click opens the event\'s own full-screen view at that picture, with all fourteen to choose from', /13 \| 14/.test(eventViewer.text) && eventViewer.text.includes('Sample Team Day 2026') && eventViewer.thumbs === 14, JSON.stringify(eventViewer))
  await shot('public-1440-w8-team-viewer')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(300)
  await viewport(390, 844)
  await sleep(600)
  check('390: the team event fits the phone', (await noOverflow()) && (await js(`[...document.querySelectorAll('#event .dp-fr')].every((f) => { const r = f.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 })`)))
  await waitFor(`document.querySelectorAll('#event .dp-sh[data-ready] .dp-ph').length === 14`, 12000)
  await js(`document.querySelector('#event .dp-sh').scrollIntoView({ block: 'start', behavior: 'instant' })`)
  await sleep(1200)
  const eventPhone = await js(`(() => { const seen = [...document.querySelectorAll('#event .dp-ph')].filter((f) => { const r = f.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight }); return { seen: seen.length, shown: seen.every((f) => { const img = f.querySelector('img'); return img.complete && img.naturalWidth > 0 && Number(getComputedStyle(f).opacity) > 0.95 && f.getBoundingClientRect().height > 60 }), perRow: [...document.querySelectorAll('#event .dp-row')].map((row) => row.querySelectorAll('.dp-ph').length).join(',') } })()`)
  check('390: on the phone the event\'s pictures in view are shown, two to a row', eventPhone.seen >= 4 && eventPhone.shown && eventPhone.perRow === '2,2,2,2,2,2,2', JSON.stringify(eventPhone))
  // The window only: pictures further down wait until they are scrolled to.
  fs.writeFileSync(path.join(OUT, 'public-390-w8-team-event.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  await viewport(1440)
  await sleep(300)

  await login(ON, 'admin@example.com')
  await waitFor(overviewReady)
  await openSection('Home')

  // ---- Smaller screens ----
  await viewport(768)
  await sleep(400)
  check('768: the section has no horizontal overflow', await noOverflow())
  await shot('admin-768-home')
  await viewport(390, 900)
  await sleep(400)
  check('390: the section has no horizontal overflow', await noOverflow())
  await shot('admin-390-home')
  await openEntry('Large photos', 0)
  await sleep(300)
  check('390: an open item has an Edit / Preview switch; the form shows first', (await exists('.adm-wv-mobile')) && (await js(`getComputedStyle(document.querySelector('.adm-wv-mobile')).display !== 'none'`)) &&
    (await js(`getComputedStyle(document.querySelector('.adm-wv-live')).display === 'none'`)) && (await noOverflow()))
  await shot('admin-390-item')
  await clickButton('Preview')
  await sleep(400)
  check('390: Preview shows the live picture, inside the screen', (await js(`(() => { const l = document.querySelector('.adm-wv-live'); const r = l.getBoundingClientRect(); return getComputedStyle(l).display !== 'none' && r.width > 0 && r.right <= innerWidth + 1 })()`)) && (await noOverflow()))
  await shot('admin-390-item-preview')
  await clickButton('Edit')
  await closeItem()
  await openSection('Reviews')
  await sleep(300)
  check('390: the Reviews section has no horizontal overflow', await noOverflow())
  await shot('admin-390-reviews')
  await openSection('Services')
  await openEntry('Tiles', 0)
  await waitFor(`document.querySelectorAll('#website-services_more_1-more .adm-wv-more-item img').length === 2`)
  await sleep(300)
  check('390: a tile with more pictures fits the screen, each picture beside its fields', (await noOverflow()) && (await js(`(() => { const item = document.querySelector('#website-services_more_1-more .adm-wv-more-item'); const pic = item.querySelector('.adm-wv-more-pic').getBoundingClientRect(); const body = item.querySelector('.adm-wv-more-b').getBoundingClientRect(); return pic.width >= 80 && body.left >= pic.right && body.right <= innerWidth })()`)))
  await shot('admin-390-more-pictures')
  await closeItem()
  // The public pages on a phone: the tile says how many pictures it has; the
  // service's page shows them inside the screen and opens them full screen.
  await send('Page.navigate', { url: `${ON}/` })
  await waitFor(`document.querySelector('#services .bw-tile-1 .im16 img')`)
  await js(`document.querySelector('#services .bw-tile-1').scrollIntoView({ block: 'center', behavior: 'instant' })`)
  await sleep(600)
  const phoneTile = await js(`(() => { const c = document.querySelector('#services .bw-tile-1 .pc29'); const r = c.getBoundingClientRect(); return { text: c.textContent, shown: getComputedStyle(c).display !== 'none' && r.width > 0, link: document.querySelector('#services .bw-tile-1 a.lk2')?.getAttribute('href') } })()`)
  check('390 public: the tile shows "3 photos" and leads to the service\'s page', phoneTile.shown && phoneTile.text === '3 photos' && phoneTile.link === '/services/modular-kitchen' && (await noOverflow()), JSON.stringify(phoneTile))
  await shot('public-390-services-tile')
  await send('Page.navigate', { url: `${ON}/services/modular-kitchen` })
  await waitFor(`document.querySelectorAll('figure.dp-ph').length === 3`)
  const phonePhotos = await readDetailPhotos()
  check('390 public: the service\'s page shows every picture whole, inside the screen, with its description', phonePhotos.shapes && phonePhotos.inside && phonePhotos.own && (await noOverflow()), JSON.stringify(phonePhotos))
  await shot('public-390-service-page')
  const phoneNext = await readNextBand()
  check('390 public: the next service\'s photos are whole, start in the column and end at the screen\'s edge', phoneNext.frames >= Math.min(2, phoneNext.total) && phoneNext.whole && phoneNext.inside && phoneNext.height >= 150 && (await noOverflow()), JSON.stringify(phoneNext))
  await shot('public-390-service-next', '.dp-nx')
  const phoneCards = await readCards('More services')
  check('390 public: the picture cards are a sideways row that starts in the column, large enough to read, the lines level', phoneCards && phoneCards.hrefs.length === 7 && phoneCards.scrolls && phoneCards.frames && phoneCards.level && phoneCards.inside && (await noOverflow()), JSON.stringify(phoneCards))
  await js(`document.querySelector('section.dp-cs').scrollIntoView({ block: 'start', behavior: 'instant' })`)
  await sleep(900)
  await shot('public-390-service-cards', 'section.dp-cs')
  await js(`window.scrollTo(0, 0)`)
  await sleep(300)
  await js(`document.querySelector('figure.dp-ph .dp-fr').click()`)
  await waitFor(`document.querySelector('dialog.bw-svc-viewer[open]')`)
  await sleep(400)
  check('390 public: a tap opens the pictures full screen, inside the screen', (await text('dialog.bw-svc-viewer .ct19')) === '1 | 3' && (await js(`(() => { const r = document.querySelector('dialog.bw-svc-viewer .fr19').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.width > 200 })()`)))
  await shot('public-390-services-viewer')
  const phoneFrame = await readViewerFrame('dialog.bw-svc-viewer')
  check('390 public: full screen, one upright 4:5 frame of the same size for every photo, each photo whole inside it, inside the screen', phoneFrame.sizes.length === 1 && Math.abs(phoneFrame.shape - 4 / 5) < 0.01 && phoneFrame.whole, JSON.stringify(phoneFrame))
  await send('Page.navigate', { url: `${ON}/services/interior-fit-out` })
  await waitFor(`document.querySelectorAll('figure.dp-ph').length === 3`)
  const phoneFit = await readDetailPhotos()
  check('390 public: a further service\'s page shows its pictures whole, inside the screen', phoneFit.shapes && phoneFit.inside && phoneFit.own && (await noOverflow()), JSON.stringify(phoneFit))
  await shot('public-390-further-service-page')
  await send('Page.navigate', { url: `${ON}/materials/system-door-fronts` })
  await waitFor(`document.querySelectorAll('.dm-ps figure.dp-ph').length === 2`)
  const phoneGroup = await readDetailPhotos('.dm-ps')
  check('390 public: a group\'s own pictures fit the screen, whole', phoneGroup.shapes && phoneGroup.inside && phoneGroup.own && (await noOverflow()), JSON.stringify(phoneGroup))
  await shot('public-390-material-group-pictures')
  await send('Page.navigate', { url: `${ON}/materials/hardware-and-accessories` })
  await waitFor(`document.querySelectorAll('.dm-ps figure.dp-ph').length === 1`)
  const phoneHardware = await readDetailPhotos('.dm-ps')
  check('390 public: a group without close-ups fits the screen, its picture whole', phoneHardware.shapes && phoneHardware.inside && phoneHardware.own && (await noOverflow()), JSON.stringify(phoneHardware))
  await shot('public-390-material-group-no-closeups')
  await login(ON, 'admin@example.com')
  await waitFor(overviewReady)
  await openSection('Reviews')
  await sleep(300)
  await clickTab('Overview')
  await waitFor(overviewReady)
  await sleep(400)
  check('390: the overview has no horizontal overflow', await noOverflow())
  await shot('admin-390-overview')
  await viewport(1440)

  // ---- Staff with website access ----
  await login(ON, 'staff@example.com')
  await waitFor(overviewReady)
  await openSection('Contact')
  check('staff: no Preview & publish; the page says an administrator publishes', (await buttonState('Preview & publish')) === 'missing' && (await text('.adm-wv-head')).includes('An administrator publishes.'))
  check('staff: the live picture is shown (they cannot open the publish preview)', await waitFor(`document.querySelector('.adm-wv-live .bw-c-list')`))
  await openHistory()
  const staffHistory = await text('.adm-w-history')
  check('staff: history shows labels only, no names', !/Sample Admin|Other Admin Person|Sample Editor/.test(staffHistory) && staffHistory.includes('Admin'), staffHistory.slice(0, 200))
  check('staff: no restore', (await buttonState('Restore as draft')) === 'missing')
  await backToEditing()
  await openText('Contact details')
  await setValue('#website-contact-location', 'Staff Edit, Cavite')
  await save()
  check('staff: can save a draft', (await saveResults()) === 'Contact text saved' && (await statusChip()) === 'Draft changes', await saveResults())
  await shot('staff-1440')

  // ---- Staff without website access ----
  await login(ON, 'viewer@example.com')
  await waitFor(`document.body.innerText.includes('No website access')`)
  check('viewer: told they have no website access', (await bodyText()).includes('Ask an administrator'))

  // ---- Website management switched off ----
  await login(OFF, 'admin@example.com')
  await waitFor(`document.body.innerText.includes('not switched on yet')`)
  check('off: the page explains website management is off', (await bodyText()).includes('built-in content'))
  check('off: the QR code is still offered', (await buttonState('Website QR code')) === 'enabled')
  await shot('off-1440')

  // ---- A database that only has Contact and Footer ----
  if (W1ONLY) {
    await login(W1ONLY, 'admin@example.com')
    await waitFor(overviewReady)
    check('w1 only: the overview, Projects, Build Journey, and just the Contact and Footer tabs', (await tabTitles()) === 'Overview,Projects,Build Journey,Contact,Footer', await tabTitles())
    await openSection('Contact')
    check('w1 only: Contact opens, without photos', (await partTitles()) === 'Contact details' && (await count('.adm-wv-map .adm-wv-entry')) === 0)
    await send('Page.navigate', { url: `${W1ONLY}/` })
    await waitFor(`document.querySelector('#home h1')`)
    check('w1 only: the public site shows its built-in Home text', (await text('#home h1')).toUpperCase().includes('BUILT ON EXPERIENCE.'))
  }

  // ---- A database that has the page sections but not the later fields ----
  if (W2ONLY) {
    await login(W2ONLY, 'admin@example.com')
    await waitFor(overviewReady)
    await openSection('About')
    await openText('Heading & story')
    const heading = await valueOf('#website-about-heading')
    await setValue('#website-about-heading', `${heading} again`)
    await save()
    check('older database: an ordinary About edit is still saved', (await saveResults()) === 'About text saved', await errorsShown())
    await closeItem()
    await openEntry('Core values', 0)
    await setValue('#website-about-core_values-0-internal', 'Text the older database cannot store.')
    await save()
    check('older database: a core value edit is refused with a plain reason, the edit kept', (await saveResults()).includes('You changed the core values: the database may not have that update yet.') && (await valueOf('#website-about-core_values-0-internal')) === 'Text the older database cannot store.', await saveResults())
    await closeItem()
    // A further picture is one of the later fields too; an ordinary photo is not.
    // (Leaving About asks about the core value edit that could not be saved.)
    await openSection('Services', { expectQuestion: true })
    await openEntry('Tiles', 1)
    await chooseFile('[aria-label="Photo file for Tile 2"]', 'closet.jpg', 'image/jpeg')
    await waitFor(`document.querySelector('#website-photos-services-1-alt')`)
    await setValue('#website-photos-services-1-alt', 'Walk-in closet')
    await sleep(150)
    await save()
    check('older database: an ordinary photo of a tile is still saved', (await saveResults()) === 'Photos saved', await errorsShown())
    await chooseFiles('#website-services_more_2-more [aria-label="Photo files for more pictures"]', ['shelves.jpg'])
    await waitFor(`document.querySelector('#website-photos-services_more_2-0-alt')`)
    await setValue('#website-photos-services_more_2-0-alt', 'Open shelves')
    await sleep(150)
    await save()
    check('older database: a further picture is refused with a plain reason, the picture kept in the form', (await saveResults()).includes('You changed the further pictures of a service or material: the database may not have that update yet.') && (await count('#website-services_more_2-more .adm-wv-more-item')) === 1, await saveResults())
    // A highlight of the first screen is a later field too (W5).
    await openSection('Home', { expectQuestion: true })
    await js(`document.querySelector(${q(`${partSel('Highlights')} .adm-wv-entry.is-add`)}).click()`)
    await waitFor(itemReady)
    await setSelect('#website-home-highlights-0', 'service:3')
    await sleep(150)
    await save()
    check('older database: a chosen highlight is refused with a plain reason, the choice kept', (await saveResults()).includes('You changed the highlights of the first screen: the database may not have that update yet.') && (await valueOf('#website-home-highlights-0')) === 'service:3', await saveResults())
    await closeItem()
    await send('Page.navigate', { url: `${W2ONLY}/about` })
    await waitFor(`document.querySelector('.bw-values-block .bw-value-tabs')`)
    check('older database: the public About page still shows the built-in core values', (await js(`[...document.querySelectorAll('.bw-values-block .rn')].map((el) => el.textContent.trim()).join('')`)) === 'CARE')
  }

  // W8: the all-projects page has a small way to the Year in review while a
  // year is published (last, because it publishes fake projects).
  await send('Page.navigate', { url: `${ON}/about` })
  await waitFor(`document.querySelector('.bw-years-link')`)
  await js(`fetch('/__test/seed-portfolio?count=3').then((r) => r.json())`)
  await send('Page.navigate', { url: `${ON}/portfolio` })
  await waitFor(`document.querySelector('.pf-bar .pf-count')`, 12000)
  await sleep(600)
  const yearsWay = await js(`(() => { const a = document.querySelector('.pf-bar a.pf-yr'); if (!a) return null; const r = a.getBoundingClientRect(); const c = document.querySelector('.pf-count').getBoundingClientRect(); return { text: a.textContent.trim(), href: a.getAttribute('href'), level: Math.abs((r.top + r.bottom) / 2 - (c.top + c.bottom) / 2) < 14, inside: r.right <= innerWidth } })()`)
  check('public all projects: a small link leads to the Year in review, level with the count', yearsWay?.text === 'Year in review →' && yearsWay.href === '/about/year-in-review' && yearsWay.level && yearsWay.inside && (await noOverflow()), JSON.stringify(yearsWay))
  await shot('public-1440-w8-projects-link', '.pf-bar')
  await js(`document.querySelector('.pf-bar a.pf-yr').click()`)
  await waitFor(`location.pathname === '/about/year-in-review' && document.querySelectorAll('.yr-ch').length === 2`)
  check('public all projects: the link opens the Year in review page', true)
} catch (error) {
  problems.push(`driver: ${error.message}`)
  // What the page showed when the driver stopped.
  try {
    problems.push(`page: ${await js(`[location.pathname, document.querySelector('.adm-wv-title')?.textContent ?? '-', document.querySelector('.adm-wv-item-h h3')?.textContent ?? '-', (document.querySelector('.adm-wv-savebar')?.innerText ?? '').slice(0, 300)].join(' :: ')`)}`)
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
