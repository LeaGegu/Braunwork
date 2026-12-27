// Drives the admin Projects page in headless Edge against mock-api.mjs.
// Usage: node tools/browser-checks/drive-projects.mjs <baseUrlOn> <baseUrlOff> [outDir]
// (normally started by run.mjs). Both base URLs must be http://127.0.0.1:<port>.
// Fake API and fake projects only: this checks the page, not the real
// backend or database (see tools/projects-sql/ for those).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { OUT_DIR, PORTS, browserArgs, browserPath, profileDir, requireLocalUrl } from './config.mjs'

const ON = requireLocalUrl(process.argv[2], 'baseUrlOn')
const OFF = requireLocalUrl(process.argv[3], 'baseUrlOff')
const OUT = path.resolve(process.argv[4] ?? path.join(OUT_DIR, 'projects'))
fs.mkdirSync(OUT, { recursive: true })
const DEBUG_PORT = PORTS.debugProjects
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const edge = spawn(browserPath(), browserArgs(DEBUG_PORT, profileDir('projects')), { stdio: 'ignore' })

async function getJson(url) {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(url); if (r.ok) return await r.json() } catch { /* not ready yet */ } await sleep(250) }
  throw new Error('DevTools endpoint did not respond')
}
let ws; let nextId = 1; const pending = new Map(); const problems = []; const results = []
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
const text = (sel) => js(`document.querySelector(${q(sel)})?.textContent ?? ''`)
const bodyText = () => js('document.body.textContent')
const has = async (snippet) => (await bodyText()).includes(snippet)
const waitText = (snippet, timeout) => waitFor(`document.body.textContent.includes(${q(snippet)})`, timeout)
const clickButton = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)} && !x.disabled && !x.closest('dialog:not([open])')); if (!b) return false; b.click(); return true })()`)
const clickDialog = (label) => js(`(() => { const b = [...document.querySelectorAll('dialog[open] button')].find((x) => x.textContent.trim() === ${q(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
const buttonState = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)} && !x.closest('dialog:not([open])')); return b ? (b.disabled ? 'disabled' : 'enabled') : 'missing' })()`)
const dialogOpen = () => js(`Boolean(document.querySelector('dialog[open]'))`)
// A form control found by the text of its label, the way a person finds it.
const control = (label) => `(() => { const l = [...document.querySelectorAll('label')].find((x) => x.textContent.trim().startsWith(${q(label)})); return l ? (l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input, select, textarea')) : null })()`
const setField = (label, value) => js(`(() => { const el = ${control(label)}; if (!el) return false; const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true })()`)
const fieldValue = (label) => js(`${control(label)}?.value ?? null`)
const fieldError = (label) => js(`(() => { const el = ${control(label)}; const id = el?.getAttribute('aria-describedby'); return id ? document.getElementById(id)?.textContent ?? '' : '' })()`)
// Puts files into the photo input the way a person choosing files does.
const chooseFiles = (files) => js(`(async () => {
  const input = document.querySelector('#project-photo-files')
  const data = new DataTransfer()
  for (const [name, type, shade] of ${q(files)}) {
    let blob = new Blob(['not a picture'], { type })
    if (type.startsWith('image/') && type !== 'image/gif') {
      const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480
      const c = canvas.getContext('2d'); c.fillStyle = shade; c.fillRect(0, 0, 640, 480); c.fillStyle = '#e9dfd0'; c.fillRect(80, 60, 300, 200)
      blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.9))
    }
    data.items.add(new File([blob], name, { type }))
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
// Moves inside the app without reloading (the login lives in page memory).
const go = (pathname) => js(`(() => { history.pushState({}, '', ${q(pathname)}); dispatchEvent(new PopStateEvent('popstate')); return true })()`)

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
const openProjects = async () => {
  await js(`[...document.querySelectorAll('a')].find((a) => a.textContent.includes('Project Management')).click()`)
  await waitFor(`location.pathname === '/admin/projects'`)
  await waitFor(`document.querySelector('.adm-p-row') || document.querySelector('.adm-notice')`)
}
const rowNames = () => js(`[...document.querySelectorAll('.adm-p-row .nm b')].map((b) => b.textContent)`)
const listSettled = () => waitFor(`!document.body.textContent.includes('Loading projects…')`)
const tiles = () => js(`Object.fromEntries([...document.querySelectorAll('.adm-p-stat')].map((t) => [t.querySelector('.k').textContent, t.querySelector('b').textContent]))`)
const clickTile = (label) => js(`(() => { const t = [...document.querySelectorAll('.adm-p-stat')].find((x) => x.querySelector('.k').textContent === ${q(label)}); t.click(); return true })()`)
const pager = () => text('.adm-pager span')
const openRow = async (name) => {
  await js(`[...document.querySelectorAll('.adm-p-row')].find((r) => r.querySelector('.nm b').textContent === ${q(name)}).click()`)
  await waitFor(`document.querySelector('.adm-p-head h1')?.textContent === ${q(name)}`)
}
const backToList = async () => { await clickButton('All projects'); await waitFor(`location.pathname === '/admin/projects'`); await listSettled(); await waitFor(`document.querySelector('.adm-p-row')`) }
const detail = (label) => js(`(() => { const d = [...document.querySelectorAll('.adm-kv div')].find((x) => x.querySelector('dt').textContent === ${q(label)}); return d ? d.querySelector('dd').textContent : null })()`)
const photoRequests = () => js(`performance.getEntriesByType('resource').filter((e) => /\\/photos$/.test(new URL(e.name).pathname)).length`)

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
      problems.push(`console error: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300)}`)
    }
  }
  await send('Page.enable'); await send('Runtime.enable')
  await desktop()

  // ================= Admin =================
  await login(ON, 'admin@example.com')
  check('menu: Project Management is a working page, no "Planned" tag',
    await js(`(() => { const a = [...document.querySelectorAll('a.adm-nav-link')].find((x) => x.textContent.includes('Project Management')); return Boolean(a) && !a.textContent.includes('Planned') })()`))
  await openProjects()
  await listSettled()
  check('menu: item is highlighted on the page', await js(`document.querySelector('a.adm-nav-link.is-active')?.textContent.includes('Project Management')`))

  // ---- Overview ----
  check('overview: counts per status', JSON.stringify(await tiles()) === JSON.stringify({ 'All projects': '3', Active: '2', Completed: '1' }), await tiles())
  check('overview: first page of the list', (await pager()).includes('3 projects') && (await pager()).includes('Page 1 of 2'), await pager())
  const firstRow = await text('.adm-p-row')
  check('overview: a row shows name, type, status and dates', /Sample/.test(firstRow) && /(Planning|Ongoing|Completed)/.test(firstRow), firstRow)
  await shot('projects-1440-overview')
  await clickButton('Next')
  await waitFor(`document.querySelector('.adm-pager span')?.textContent.includes('Page 2 of 2')`)
  check('overview: next page', (await rowNames()).length === 1 && (await buttonState('Next')) === 'disabled')
  await clickButton('Previous')
  await waitFor(`document.querySelector('.adm-pager span')?.textContent.includes('Page 1 of 2')`)

  // ---- Search, filters, sort (answered by the server) ----
  await js(`(() => { const el = document.querySelector('.adm-p-filters input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'CLOSET'); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await clickButton('Search')
  await waitFor(`document.querySelectorAll('.adm-p-row').length === 1`)
  check('search: by name, any letter case', JSON.stringify(await rowNames()) === q(['Sample closet build']), await rowNames())
  await js(`(() => { const el = document.querySelector('.adm-p-filters input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'zzz'); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await clickButton('Search')
  await waitText('No projects match')
  check('search: no match says so', (await has('No projects match')) && (await has('Try another search')))
  await clickButton('Clear')
  await waitFor(`document.querySelectorAll('.adm-p-row').length === 2`)
  check('search: Clear brings the list back', (await pager()).includes('3 projects'))
  await clickTile('Completed')
  await waitFor(`document.querySelectorAll('.adm-p-row').length === 1`)
  check('filter: a status tab filters the list and shows as chosen', JSON.stringify(await rowNames()) === q(['Sample closet build']) && (await js(`[...document.querySelectorAll('.adm-p-stat[aria-pressed=true] .k')].map((k) => k.textContent).join()`)) === 'Completed')
  await clickTile('Active')
  await waitFor(`document.querySelectorAll('.adm-p-row').length === 2 && !document.querySelector('.adm-p-list, .adm-list')?.textContent.includes('Sample closet build')`)
  check('filter: Active shows Planning, Ongoing and On Hold together', (await rowNames()).length === 2 && !(await rowNames()).includes('Sample closet build') && (await js(`performance.getEntriesByType('resource').some((e) => e.name.includes('/api/admin/projects?') && e.name.includes('status=active'))`)), await rowNames())
  check('filter: no Cancelled button while nothing is cancelled', !(await js(`[...document.querySelectorAll('.adm-p-stat .k')].some((k) => k.textContent === 'Cancelled')`)))
  await clickTile('All projects')
  await waitFor(`document.querySelectorAll('.adm-p-row').length === 2`)
  await setField('Type', 'interior_fit_out')
  await waitFor(`document.querySelectorAll('.adm-p-row').length === 1`)
  check('filter: by type', JSON.stringify(await rowNames()) === q(['Sample office fit-out']), await rowNames())
  await setField('Type', '')
  await waitFor(`document.querySelectorAll('.adm-p-row').length === 2`)
  await setField('Sort', 'name')
  await waitFor(`document.querySelector('.adm-p-row .nm b')?.textContent === 'Sample closet build'`)
  check('sort: by name', JSON.stringify(await rowNames()) === q(['Sample closet build', 'Sample kitchen renovation']), await rowNames())
  await setField('Sort', 'recently_updated')
  await listSettled()

  // ---- Failed request ----
  await js(`fetch('/__test/projects-fail-next')`)
  await clickButton('Search')
  await waitFor(`document.querySelector('.adm-list [role=alert]')`)
  check('error: a failed list request is shown with "Try again"', (await text('.adm-list [role=alert]')).includes('Unable to load projects') && (await buttonState('Try again')) === 'enabled')
  await clickButton('Try again')
  await waitFor(`document.querySelectorAll('.adm-p-row').length === 2`)
  check('error: trying again loads the list', (await rowNames()).length === 2)

  // ---- Create ----
  await clickButton('New project')
  await waitFor(`location.pathname === '/admin/projects/new'`)
  await waitText('Create project')
  await clickButton('Create project')
  await waitText('Please check the marked fields.')
  check('create: an empty form is refused with a message per field',
    (await fieldError('Project name')) === 'Required.' && (await fieldError('Project type')) === 'Choose a project type.',
    [await fieldError('Project name'), await fieldError('Project type')])
  await setField('Project name', 'Sample townhouse build')
  await setField('Project type', 'residential_construction')
  await setField('Location', 'Sample District')
  await setField('Start date', '2026-12-10')
  await setField('Expected completion', '2026-12-01')
  await clickButton('Create project')
  await waitFor(`${control('Expected completion')}?.getAttribute('aria-invalid') === 'true'`)
  check('create: a completion date before the start is refused', (await fieldError('Expected completion')).includes('before the start date'), await fieldError('Expected completion'))
  check('create: the name error is gone once fixed', (await fieldError('Project name')) === '')
  await setField('Expected completion', '2027-03-31')
  await setField('Description', 'Sample description.\nSecond line.')
  await setField('Internal notes', 'Sample note for staff.')
  await shot('projects-1440-form')
  await clickButton('Create project')
  await waitFor(`document.querySelector('.adm-p-head h1')?.textContent === 'Sample townhouse build'`)
  check('create: saved and opened', (await has('Project created.')) && /^\/admin\/projects\/[0-9a-f-]{36}$/.test(await js('location.pathname')), await js('location.pathname'))
  const createdPath = await js('location.pathname')

  // ---- Details ----
  check('details: status, type, location and dates', (await detail('Status')) === 'Planning' && (await detail('Type')) === 'Residential Construction' &&
    (await detail('Location')) === 'Sample District' && (await detail('Start date')) === 'Dec 10, 2026' &&
    (await detail('Expected completion')) === 'Mar 31, 2027' && (await detail('Actual completion')) === 'Not set',
  [await detail('Status'), await detail('Start date'), await detail('Expected completion'), await detail('Actual completion')])
  check('details: description keeps its line breaks; notes are marked staff only',
    (await js(`getComputedStyle(document.querySelector('#project-description-heading').closest('section').querySelector('.adm-body')).whiteSpace`)) === 'pre-wrap' &&
    (await text('#project-notes-heading ~ small')).includes('Staff only') && (await has('Sample note for staff.')))
  check('details: created and last-updated times are shown', Boolean(await detail('Created')) && Boolean(await detail('Last updated')), [await detail('Created'), await detail('Last updated')])
  check('details: no photos yet', (await has('No photos yet')) && (await has('0 of 60')))

  // ---- Edit ----
  await clickButton('Edit project')
  await waitText('Save changes')
  check('edit: the form holds the stored values', (await fieldValue('Project name')) === 'Sample townhouse build' && (await fieldValue('Start date')) === '2026-12-10' && (await fieldValue('Internal notes')) === 'Sample note for staff.')
  await clickButton('Cancel')
  await sleep(200)
  check('edit: leaving an untouched form asks nothing', !(await dialogOpen()) && (await buttonState('Edit project')) === 'enabled')
  await clickButton('Edit project')
  await waitText('Save changes')
  await setField('Project name', 'Sample townhouse build (phase 1)')
  await clickButton('Cancel')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('edit: leaving with unsaved edits asks first', (await text('dialog[open]')).includes('Leave without saving?'))
  await clickDialog('Keep editing')
  await sleep(200)
  check('edit: "Keep editing" keeps what was typed', (await fieldValue('Project name')) === 'Sample townhouse build (phase 1)')
  await setField('Internal notes', 'Sample note for staff.\nSecond note line.')
  await setField('Location', '')
  await clickButton('Save changes')
  await waitText('Changes saved.')
  check('edit: saved', (await text('.adm-p-head h1')) === 'Sample townhouse build (phase 1)' && (await detail('Location')) === 'Not set' && (await has('Second note line.')))

  // ---- Status ----
  check('status: nothing to change until a status is chosen', (await buttonState('Change status')) === 'disabled')
  await setField('New status', 'ongoing')
  await clickButton('Change status')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('status: asks first', (await text('dialog[open]')).includes('Mark this project as Ongoing?'))
  await clickDialog('Cancel')
  await sleep(200)
  check('status: cancel changes nothing', (await detail('Status')) === 'Planning')
  await clickButton('Change status')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Mark as Ongoing')
  await waitText('Status changed to Ongoing.')
  check('status: changed', (await detail('Status')) === 'Ongoing' && (await text('.adm-p-head .adm-p-st')) === 'Ongoing')
  await setField('New status', 'completed')
  await clickButton('Change status')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('status: Completed says the completion date will be set to today', (await text('dialog[open]')).includes('actual completion date will be set to today'))
  await clickDialog('Mark as Completed')
  await waitText('Status changed to Completed.')
  check('status: Completed filled in the actual completion date', (await detail('Status')) === 'Completed' && (await detail('Actual completion')) !== 'Not set', await detail('Actual completion'))

  // ---- Someone else changed the project meanwhile ----
  await clickButton('Edit project')
  await waitText('Save changes')
  await setField('Description', 'My edit.')
  await js(`fetch('/__test/projects-touch?name=' + encodeURIComponent('Sample townhouse build (phase 1)'))`)
  await clickButton('Save changes')
  await waitText('Someone else changed this project')
  check('conflict: the edit is refused and a reload is offered', (await buttonState('Reload the project')) === 'enabled' && (await fieldValue('Description')) === 'My edit.')
  await clickButton('Reload the project')
  await waitFor(`document.querySelector('.adm-p-head h1')`)
  check('conflict: after the reload the stored text is shown', (await has('Sample description.')) && !(await has('My edit.')))

  // ---- Photos ----
  const before = await photoRequests()
  await chooseFiles([['site-1.jpg', 'image/jpeg', '#7a5a3c'], ['plan.pdf', 'application/pdf', ''], ['site-2.png', 'image/png', '#3c5a7a'], ['clip.gif', 'image/gif', '']])
  await waitText('2 photos added.')
  await waitFor(`[...document.querySelectorAll('.adm-p-photo img')].length === 2 && [...document.querySelectorAll('.adm-p-photo img')].every((i) => i.complete && i.naturalWidth > 0)`)
  check('photos: several at once; both pictures are shown', (await js(`document.querySelectorAll('.adm-p-photo img').length`)) === 2 && (await has('2 of 60')))
  check('photos: files that are not photos are named and never sent', (await has('plan.pdf: Use a JPEG, PNG or WebP photo.')) && (await has('clip.gif: Use a JPEG, PNG or WebP photo.')) && (await photoRequests()) - before === 2, `requests=${(await photoRequests()) - before}`)
  check('photos: shown from memory, not from a public address', await js(`[...document.querySelectorAll('.adm-p-photo img')].every((i) => i.src.startsWith('blob:'))`))
  await js(`fetch('/__test/projects-refuse-photo')`)
  await chooseFiles([['tiny.webp', 'image/webp', '#555555']])
  await waitText('tiny.webp: This photo is too small.')
  check('photos: a photo the server refuses is reported; nothing is added', (await js(`document.querySelectorAll('.adm-p-photo').length`)) === 2)
  await shot('projects-1440-details')
  await js(`document.querySelector('.adm-p-photo button.pic').click()`)
  await waitFor(`document.querySelector('dialog.adm-p-viewer[open] img')`)
  check('photos: a photo opens large', await js(`document.querySelector('dialog.adm-p-viewer[open] img').naturalWidth > 0`))
  await clickDialog('Close')
  await sleep(200)
  await js(`document.querySelector('.adm-p-photo .rm').click()`)
  await waitFor(`document.querySelector('dialog[open]')`)
  check('photos: removing asks first', (await text('dialog[open]')).includes('Remove this photo?'))
  await clickDialog('Cancel')
  await sleep(200)
  check('photos: cancel keeps the photo', (await js(`document.querySelectorAll('.adm-p-photo').length`)) === 2)
  await js(`document.querySelector('.adm-p-photo .rm').click()`)
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Remove photo')
  await waitText('Photo removed.')
  check('photos: removed', (await js(`document.querySelectorAll('.adm-p-photo').length`)) === 1 && (await has('1 of 60')))

  // ---- Everything is still there after leaving and coming back ----
  await backToList()
  check('persistence: the overview counts the new project', (await tiles())['All projects'] === '4' && (await tiles()).Completed === '2', await tiles())
  await setField('Sort', 'newest')
  await sleep(250)
  await listSettled()
  await waitFor(`document.querySelector('.adm-p-row .nm b')?.textContent === 'Sample townhouse build (phase 1)'`)
  check('persistence: the list shows the new name, status and photo count',
    (await text('.adm-p-row')).includes('Completed') && (await text('.adm-p-row .ph')).trim() === '1', await text('.adm-p-row'))
  await openRow('Sample townhouse build (phase 1)')
  await waitFor(`document.querySelectorAll('.adm-p-photo img').length === 1`)
  check('persistence: details, notes and the photo come back from the server',
    (await detail('Status')) === 'Completed' && (await has('Second note line.')) && (await js('location.pathname')) === createdPath)

  // ---- A project that does not exist ----
  await go('/admin/projects/00000000-0000-4000-8000-00000000dead')
  await waitText('This project could not be found.')
  check('not found: a clear message and a way back', (await buttonState('Back to projects')) === 'enabled' && (await buttonState('Try again')) === 'missing')
  await clickButton('Back to projects')
  await waitFor(`location.pathname === '/admin/projects'`)
  await listSettled()

  // ---- Phone ----
  await phone()
  await sleep(400)
  check('phone: overview has no sideways scrolling', await noOverflow())
  await shot('projects-390-overview')
  await js(`document.querySelector('.adm-p-row').click()`)
  await waitFor(`document.querySelector('.adm-p-head h1')`)
  await sleep(300)
  check('phone: details have no sideways scrolling', await noOverflow())
  await shot('projects-390-details')
  await clickButton('Edit project')
  await waitText('Save changes')
  await sleep(300)
  check('phone: the form has no sideways scrolling', await noOverflow())
  await shot('projects-390-form')
  await clickButton('Cancel')
  await desktop()
  await sleep(300)

  // ---- Settings → Team (the staff list): who may create and edit projects ----
  await js(`[...document.querySelectorAll('a.adm-nav-link')].find((a) => a.textContent.trim().endsWith('Settings')).click()`)
  await waitFor(`document.querySelectorAll('.adm-srow').length > 0`)
  const row = (name) => `[...document.querySelectorAll('.adm-srow')].find((li) => li.textContent.includes(${q(name)}))`
  const rowText = (name) => js(`${row(name)}?.textContent ?? ''`)
  const clickRow = (name, label) => js(`(() => { const b = [...${row(name)}.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)}); if (!b || b.disabled) return false; b.click(); return true })()`)
  check('staff page: badges show who can edit projects', (await rowText('Sample Editor')).includes('Can edit projects') && (await rowText('Sample Viewer')).includes('Projects: view only') &&
    (await rowText('Other Admin Person')).includes('Projects: administrator'))
  check('staff page: no project switch on the own row or for administrators', !(await rowText('Sample Admin')).includes('project access') && !(await rowText('Other Admin Person')).includes('project access'))
  await clickRow('Sample Viewer', 'Give project access')
  await waitText('Sample Viewer can now create and edit projects.')
  await waitFor(`${row('Sample Viewer')}?.textContent.includes('Remove project access')`)
  check('staff page: project access given', (await rowText('Sample Viewer')).includes('Can edit projects'))
  await clickRow('Sample Viewer', 'Remove project access')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('staff page: removing asks first', (await text('dialog[open]')).includes('Remove project access?'))
  await clickDialog('Remove project access')
  await waitText('Sample Viewer can now only view projects.')
  await waitFor(`${row('Sample Viewer')}?.textContent.includes('Give project access')`)
  check('staff page: project access removed', (await rowText('Sample Viewer')).includes('Projects: view only'))
  await shot('projects-1440-staff')

  // ================= Staff with project access =================
  await login(ON, 'staff@example.com')
  await openProjects()
  await listSettled()
  check('staff with access: can create', (await buttonState('New project')) === 'enabled' && !(await has('View only')))
  await openRow((await rowNames())[0])
  check('staff with access: can edit, change status and add photos', (await buttonState('Edit project')) === 'enabled' && (await buttonState('Add photos')) === 'enabled' && (await buttonState('Change status')) === 'disabled')

  // ================= View-only staff =================
  await login(ON, 'viewer@example.com')
  await openProjects()
  await listSettled()
  check('view only: sees the projects and a "View only" note', (await rowNames()).length === 2 && (await has('View only.')))
  check('view only: no "New project"', (await buttonState('New project')) === 'missing')
  await setField('Sort', 'newest')
  await sleep(250)
  await listSettled()
  await waitFor(`document.querySelector('.adm-p-row .nm b')?.textContent === 'Sample townhouse build (phase 1)'`)
  await openRow('Sample townhouse build (phase 1)')
  await waitFor(`document.querySelectorAll('.adm-p-photo img').length === 1`)
  check('view only: sees details, notes and photos', (await has('Second note line.')) && (await js(`document.querySelector('.adm-p-photo img').naturalWidth > 0`)))
  check('view only: no edit, no status change, no photo upload or removal',
    (await buttonState('Edit project')) === 'missing' && (await buttonState('Add photos')) === 'missing' && (await buttonState('Change status')) === 'missing' &&
    (await js(`document.querySelectorAll('.adm-p-photo .rm').length`)) === 0 && !(await js(`Boolean(document.querySelector('#project-photo-files'))`)))
  await go('/admin/projects/new')
  await waitText('No project access.')
  check('view only: the address of the form shows no form', !(await js(`Boolean(document.querySelector('form.adm-p-form'))`)))
  await shot('projects-1440-viewer')

  // ================= Signed out =================
  const anonymous = await js(`Promise.all(['/api/admin/projects', '/api/admin/projects/summary', '/api/admin/projects/access'].map((u) => fetch(u).then((r) => r.status)))`)
  check('server: without a login every project address answers 401', anonymous.every((status) => status === 401), anonymous)

  // ================= Projects switched off =================
  await login(OFF, 'admin@example.com')
  await openProjects()
  await waitText('not switched on yet')
  check('off: the page says it is not switched on; no list, no form', (await has('Project management is not switched on yet.')) && !(await js(`Boolean(document.querySelector('.adm-p-row, .adm-p-filters, .adm-p-stat'))`)))
  await go('/admin/projects/new')
  await sleep(300)
  check('off: the form address shows the same note', (await has('not switched on yet')) && !(await js(`Boolean(document.querySelector('form.adm-p-form'))`)))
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
