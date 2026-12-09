// Drives the W1 admin Website page in headless Edge against mock-api.mjs.
// Usage: node tools/browser-checks/drive-website.mjs <baseUrlOn> <baseUrlOff> [outDir]
// (normally started by run.mjs). Both base URLs must be http://127.0.0.1:<port>.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { OUT_DIR, PORTS, browserArgs, browserPath, profileDir, requireLocalUrl } from './config.mjs'

const ON = requireLocalUrl(process.argv[2], 'baseUrlOn')
const OFF = requireLocalUrl(process.argv[3], 'baseUrlOff')
const OUT = path.resolve(process.argv[4] ?? path.join(OUT_DIR, 'website'))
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
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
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
const clickDialog = (label) => js(`(() => { const b = [...document.querySelectorAll('dialog[open] button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
const buttonState = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); return b ? (b.disabled ? 'disabled' : 'enabled') : 'missing' })()`)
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
  await waitFor(`document.querySelector('#website-contact-email')`)
  check('admin: form shows saved Contact values', (await js(`document.querySelector('#website-contact-email').value`)) === 'braunwork.hcorp@gmail.com')
  check('admin: unconfirmed notice lists fields', (await bodyText()).includes('Not yet confirmed by the company: Email address, Instagram handle, Location, Phone number'))
  await waitFor(`document.querySelector('.adm-w-history')?.innerText.includes('Initial content')`)
  const history = await text('.adm-w-history')
  check('admin: history shows names with labels', history.includes('Other Admin Person (Admin)') && history.includes('Initial content'), history.slice(0, 200))
  check('admin: Save draft disabled with no changes', (await buttonState('Save draft')) === 'disabled')
  check('admin: Preview disabled while draft matches website', (await buttonState('Preview draft')) === 'disabled')
  await shot('admin-1440-initial')

  await setValue('#website-contact-location', 'Imus City, Cavite, Philippines')
  await sleep(150)
  check('admin: changed field is tagged', (await bodyText()).includes('CHANGED') || (await text('.adm-w-form')).includes('Changed'))
  check('admin: confirm checkbox offered for changed/unconfirmed fields', (await js(`document.querySelectorAll('.adm-w-form input[type=checkbox]').length`)) === 4)
  await js(`[...document.querySelectorAll('.adm-w-field')].find((f) => f.textContent.includes('Location')).querySelector('input[type=checkbox]').click()`)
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
  check('admin: confirmed location no longer listed as unconfirmed', !(await bodyText()).includes('Instagram handle, Location, Phone number'))
  const latest = await js(`document.querySelector('.adm-w-history li')?.innerText ?? ''`)
  check('admin: newest history entry is "You"', latest.includes('You') && latest.includes('Current draft'), latest)

  await clickButton('Preview draft')
  await waitFor(`document.querySelector('.adm-w-preview')`)
  const previewText = await text('.adm-w-preview')
  check('preview: real Contact section shows the draft location', previewText.includes('Imus City, Cavite, Philippines') && previewText.includes('+63 905 452 8100'))
  check('preview: real Footer bottom line built from the draft location', previewText.toUpperCase().includes('IMUS CITY · CAVITE · PHILIPPINES'))
  check('preview: preview area is inert (form cannot be used)', await js(`document.querySelector('.adm-w-preview').inert === true`))
  check('preview: form is locked while preview is open', await js(`document.querySelector('.adm-w-form fieldset').disabled`))
  check('preview: unconfirmed warning shown before publishing', (await text('.adm-w-publish')).includes('not been confirmed by the company yet: Email address, Instagram handle, Phone number'))
  await shot('admin-1440-preview')
  await shot('admin-1440-preview-area', '.adm-w-preview-card')

  await clickButton('Publish to website')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('publish: confirmation dialog repeats the warning', (await text('dialog[open]')).includes('not been confirmed'))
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
  await clickButton('Discard draft')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('discard: dialog says the draft stays in history', (await text('dialog[open]')).includes('stays in the version history'))
  await clickDialog('Discard draft')
  await waitFor(`document.body.innerText.includes('Draft discarded.')`)
  await waitFor(`document.querySelector('#website-contact-location')?.value === 'Imus City, Cavite, Philippines'`)
  check('discard: form back to published content', (await js(`document.querySelector('#website-contact-location').value`)) === 'Imus City, Cavite, Philippines')

  // Footer tab.
  await js(`[...document.querySelectorAll('[role=tab]')].find((t) => t.textContent.startsWith('Footer')).click()`)
  await waitFor(`document.querySelector('#website-footer-service_labels')?.value.split(String.fromCharCode(10)).length === 6`)
  check('footer: services list one per line', (await js(`document.querySelector('#website-footer-service_labels').value.split('\\n').length`)) === 6)

  // Mobile layout.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true })
  await sleep(400)
  check('mobile: no horizontal overflow', !(await js('document.documentElement.scrollWidth > document.documentElement.clientWidth')))
  await shot('admin-390-footer')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  // ---- Staff with website access ----
  await login(ON, 'staff@example.com')
  await waitFor(`document.querySelector('#website-contact-email')`)
  const staffHistory = await text('.adm-w-history')
  check('staff: history shows labels only, no names', !/Sample Admin|Other Admin Person|Sample Editor/.test(staffHistory) && staffHistory.includes('Admin'), staffHistory.slice(0, 200))
  check('staff: no confirm checkboxes', (await js(`document.querySelectorAll('.adm-w-form input[type=checkbox]').length`)) === 0)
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
  check('off: page explains website management is off', (await bodyText()).includes('built-in Contact and Footer content'))
  await shot('off-1440')
} catch (error) {
  problems.push(`driver: ${error.message}`)
} finally {
  try { ws?.close() } catch { /* already closed */ }
  edge.kill()
}
const failed = results.filter((r) => !r.ok)
console.log(results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : ` :: ${r.detail}`}`).join('\n'))
console.log(`\n${results.length - failed.length}/${results.length} passed; problems: ${problems.length ? '\n' + problems.join('\n') : 'none'}`)
// Any failed check, or any page error or driver abort, fails the run.
process.exitCode = failed.length || problems.length ? 1 : 0
