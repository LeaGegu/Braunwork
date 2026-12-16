// Drives the W1 website-access switch of the staff list (Settings → Team since
// 2026-12-16, formerly Staff Management) in headless Edge against mock-api.mjs.
// Usage: node tools/browser-checks/drive-staff.mjs <baseUrlOn> <baseUrlOff> [outDir]
// (normally started by run.mjs). Both base URLs must be http://127.0.0.1:<port>.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { OUT_DIR, PORTS, browserArgs, browserPath, profileDir, requireLocalUrl } from './config.mjs'

const ON = requireLocalUrl(process.argv[2], 'baseUrlOn')
const OFF = requireLocalUrl(process.argv[3], 'baseUrlOff')
const OUT = path.resolve(process.argv[4] ?? path.join(OUT_DIR, 'staff'))
fs.mkdirSync(OUT, { recursive: true })
const DEBUG_PORT = PORTS.debugStaff
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const edge = spawn(browserPath(), browserArgs(DEBUG_PORT, profileDir('staff')), { stdio: 'ignore' })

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

  const row = (name) => `[...document.querySelectorAll('.adm-srow')].find((li) => li.textContent.includes(${JSON.stringify(name)}))`
  const rowText = (name) => js(`${row(name)}?.textContent ?? ''`)
  const rowButtons = (name) => js(`[...(${row(name)}?.querySelectorAll('button') ?? [])].map((b) => b.textContent.trim() + (b.disabled ? ' [disabled]' : ''))`)
  const clickRow = (name, label) => js(`(() => { const b = [...${row(name)}.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b || b.disabled) return false; b.click(); return true })()`)
  async function openStaff(base, email) {
    await send('Page.navigate', { url: `${base}/admin/login` })
    await waitFor(`document.querySelector('#admin-email')`)
    await setValue('#admin-email', email)
    await setValue('#admin-password', 'not-a-real-password')
    await js(`document.querySelector('button[type=submit]').click()`)
    // The address changes to /admin while the page still says "Checking your
    // session…"; the menu comes a moment later. Look for the link only once
    // the menu is there (until 2026-12-16 it was looked for at once, and
    // about 1 run in 6 then went on with an empty page).
    const signedIn = await waitFor(`location.pathname === '/admin' && document.querySelector('a.adm-nav-link')`)
    if (!signedIn) { problems.push(`sign-in as ${email}: the admin menu did not appear`); return false }
    const hasLink = await js(`[...document.querySelectorAll('a.adm-nav-link')].some((a) => a.textContent.trim().endsWith('Settings'))`)
    if (!hasLink) return false
    await js(`[...document.querySelectorAll('a.adm-nav-link')].find((a) => a.textContent.trim().endsWith('Settings')).click()`)
    await waitFor(`location.pathname.startsWith('/admin/settings')`)
    if (!(await waitFor(`document.querySelectorAll('.adm-srow').length > 0`))) { problems.push(`as ${email}: the staff list did not appear`); return false }
    await sleep(300)
    return true
  }

  // ---- Admin, W1 on ----
  await openStaff(ON, 'admin@example.com')
  check('status: editor shows "Website access"', (await rowText('Sample Editor')).includes('Website access') && !(await rowText('Sample Editor')).includes('No website access'))
  check('status: viewer shows "No website access"', (await rowText('Sample Viewer')).includes('No website access'))
  check('admins: badge "Website: administrator" and no switch', (await rowText('Other Admin Person')).includes('Website: administrator') &&
    !(await rowButtons('Other Admin Person')).some((b) => b.includes('website access')))
  check('self: no switch on own row', !(await rowButtons('Sample Admin')).some((b) => b.includes('website access')))
  check('inactive: no grant button, reason shown', !(await rowButtons('Inactive Person')).some((b) => b.includes('Give website access')) &&
    (await rowText('Inactive Person')).includes('Activate this account before giving website access.'))
  await shot('staff-1440-initial')

  // Grant (no confirmation needed), then the list is refreshed from the server.
  check('grant: button offered to active staff without access', (await rowButtons('Sample Viewer')).includes('Give website access'))
  await clickRow('Sample Viewer', 'Give website access')
  await waitFor(`document.body.textContent.includes('Website access given to Sample Viewer.')`)
  await waitFor(`${row('Sample Viewer')}?.textContent.includes('Remove website access')`)
  check('grant: success notice and refreshed status', (await rowText('Sample Viewer')).includes('Website access') && (await rowButtons('Sample Viewer')).includes('Remove website access'))

  // Remove asks first; cancelling changes nothing.
  await clickRow('Sample Viewer', 'Remove website access')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('remove: confirmation dialog shown', (await text('dialog[open]')).includes('Remove website access?'))
  await clickDialog('Cancel')
  await sleep(200)
  check('remove: cancel keeps access', (await rowButtons('Sample Viewer')).includes('Remove website access'))
  await clickRow('Sample Viewer', 'Remove website access')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Remove website access')
  await waitFor(`document.body.textContent.includes('Website access removed from Sample Viewer.')`)
  await waitFor(`${row('Sample Viewer')}?.textContent.includes('Give website access')`)
  check('remove: success notice and refreshed status', (await rowText('Sample Viewer')).includes('No website access'))

  // Unknown outcome: clear message, reload offered, no automatic retry.
  const before = await js(`performance.getEntriesByType('resource').filter((e) => e.name.includes('/website-access')).length`)
  await js(`fetch('/__test/fail-next-access')`)
  await clickRow('Sample Viewer', 'Give website access')
  await waitFor(`document.body.textContent.includes('result of this change is unknown')`)
  const after = await js(`performance.getEntriesByType('resource').filter((e) => e.name.includes('/website-access')).length`)
  check('unknown: message tells the user to reload', (await bodyText()).includes('Reload the staff list'))
  check('unknown: exactly one request, no automatic retry', after - before === 1, `requests=${after - before}`)
  check('unknown: "Try again" reloads the list (not the change)', (await buttonState('Try again')) === 'enabled')
  await clickButton('Try again')
  await sleep(500)
  check('unknown: list reloaded shows stored state', (await rowText('Sample Viewer')).includes('No website access'))

  // Deactivating a staff member with access: list refresh shows the reset.
  await clickRow('Sample Editor', 'Manage')
  await waitFor(`document.querySelector('.adm-edit-grid')`)
  await js(`(() => { const s = [...document.querySelectorAll('.adm-edit-grid select')][1]; const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, 'inactive'); s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await clickButton('Save')
  await waitFor(`document.body.textContent.includes('Staff account updated successfully.')`)
  await waitFor(`${row('Sample Editor')}?.textContent.includes('Activate this account')`)
  check('edit: deactivation refresh shows access removed', (await rowText('Sample Editor')).includes('No website access') && (await rowText('Sample Editor')).includes('Inactive'))

  // Mobile layout.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true })
  await sleep(400)
  check('mobile: no horizontal overflow', !(await js('document.documentElement.scrollWidth > document.documentElement.clientWidth')))
  const narrowNames = await js(`[...document.querySelectorAll('.adm-srow .who b')].filter((b) => b.getBoundingClientRect().width < 80).map((b) => b.textContent)`)
  check('mobile: every staff name stays visible (not squeezed by buttons)', narrowNames.length === 0, narrowNames.join(', '))
  await shot('staff-390')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  // ---- Staff user: Settings (with the staff list) is admin-only ----
  // An ACTIVE staff member (Sample Editor was deactivated above). openStaff
  // returns false here only after the signed-in menu has appeared; a failed
  // sign-in is reported as a problem instead. (Until 2026-12-16 this used
  // staff@example.com, deactivated by then, so the menu never appeared and
  // the check passed without seeing a signed-in page.)
  const staffSees = await openStaff(ON, 'viewer@example.com')
  check('staff user: signed in, menu shown, no Settings item', staffSees === false &&
    await js(`document.querySelectorAll('a.adm-nav-link').length > 0 && ![...document.querySelectorAll('a.adm-nav-link')].some((a) => /Settings|Staff Management/.test(a.textContent))`))
  const direct = await js(`fetch('/api/admin/staff/a0000000-0000-4000-8000-000000000003/website-access', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"enabled":true}' }).then((r) => r.status)`)
  check('server: unauthenticated change refused', direct === 401)

  // ---- W1 off: page looks as before ----
  await openStaff(OFF, 'admin@example.com')
  const offText = await bodyText()
  check('off: no website badges or buttons', !/website access|Website: administrator/i.test(offText))
  check('off: existing badges unchanged', offText.includes('No inquiry management') && offText.includes('Manage'))
  await shot('staff-1440-off')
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
