// Drives Settings (Team, Activity, System) in headless Edge against mock-api.mjs.
// Usage: node tools/browser-checks/drive-settings.mjs <baseUrlOn> <baseUrlOff> [outDir]
// (normally started by run.mjs). Both base URLs must be http://127.0.0.1:<port>.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { OUT_DIR, PORTS, browserArgs, browserPath, profileDir, requireLocalUrl } from './config.mjs'

const ON = requireLocalUrl(process.argv[2], 'baseUrlOn')
const OFF = requireLocalUrl(process.argv[3], 'baseUrlOff')
const OUT = path.resolve(process.argv[4] ?? path.join(OUT_DIR, 'settings'))
fs.mkdirSync(OUT, { recursive: true })
const DEBUG_PORT = PORTS.debugSettings
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const edge = spawn(browserPath(), browserArgs(DEBUG_PORT, profileDir('settings')), { stdio: 'ignore' })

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
const bodyText = () => js('document.body.innerText')
const clickButton = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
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
  const navLinks = () => js(`[...document.querySelectorAll('a.adm-nav-link')].map((a) => a.textContent.trim())`)
  const go = (pathname) => js(`(() => { history.pushState({}, '', ${JSON.stringify(pathname)}); dispatchEvent(new PopStateEvent('popstate')); return true })()`)
  const clickTab = (label) => js(`(() => { const a = [...document.querySelectorAll('nav[aria-label="Settings sections"] a')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!a) return false; a.click(); return true })()`)
  const entries = () => js(`[...document.querySelectorAll('.adm-set-entry')].map((li) => li.textContent)`)
  async function signIn(base, email) {
    await send('Page.navigate', { url: `${base}/admin/login` })
    await waitFor(`document.querySelector('#admin-email')`)
    await setValue('#admin-email', email)
    await setValue('#admin-password', 'not-a-real-password')
    await js(`document.querySelector('button[type=submit]').click()`)
    const ok = await waitFor(`location.pathname === '/admin' && document.querySelector('a.adm-nav-link')`)
    if (!ok) problems.push(`sign-in as ${email}: the admin menu did not appear`)
    return ok
  }

  // ---- Administrator ----
  await signIn(ON, 'admin@example.com')
  const links = await navLinks()
  check('menu: Settings is there and Staff Management is gone', links.some((t) => t.endsWith('Settings')) && !links.some((t) => t.includes('Staff Management')), links.join(' | '))
  await go('/admin/staff')
  check('old address /admin/staff opens Settings → Team', await waitFor(`location.pathname === '/admin/settings/team' && document.querySelectorAll('.adm-srow').length > 0`))
  check('Team: the staff list with its controls, no second page frame', (await bodyText()).includes('Sample Viewer') && (await buttonState('Send invitation')) !== 'missing'
    && await js(`document.querySelectorAll('h1').length === 1 && document.querySelector('h1').textContent === 'Settings'`))
  check('Settings menu item is highlighted', await js(`[...document.querySelectorAll('a.adm-nav-link.is-active')].some((a) => a.textContent.trim().endsWith('Settings'))`))
  await shot('settings-1440-team')

  // Activity
  await clickTab('Activity')
  await waitFor(`document.querySelectorAll('.adm-set-entry').length > 0`)
  let rows = await entries()
  check('Activity: first page of 50, newest first, with "Load more"', rows.length === 50 && (await buttonState('Load more')) === 'enabled', String(rows.length))
  check('Activity: the customer is shown by its current name; a rename says only "Name changed"', rows[0].includes('Edited customer Zeta Client Holdings') && rows[0].includes('Name changed'))
  check('Activity: a contact change shows only its kind', rows[1].includes('A phone number was added'))
  check('Activity: archive and restore name the customer', rows[2].includes('Archived customer Zeta Client Holdings') && rows[3].includes('Restored customer Zeta Client Holdings'))
  check('Activity: an unidentified server actor is shown as such', rows[6].includes('Server (unidentified)') && rows[6].includes('Role: Staff → Administrator'))
  check('Activity: website publishing in words', rows[7].includes('Published the website section Home'))
  await shot('settings-1440-activity')
  await clickButton('Load more')
  await waitFor(`document.querySelectorAll('.adm-set-entry').length === 61`)
  check('Activity: "Load more" adds the rest and then disappears', (await entries()).length === 61 && (await buttonState('Load more')) === 'missing')
  await setValue('#activity-search', 'zeta client')
  await js(`document.querySelector('form[role=search]').requestSubmit()`)
  await waitFor(`document.querySelectorAll('.adm-set-entry').length === 5`)
  rows = await entries()
  check('Activity: search by the current customer name finds its five entries', rows.length === 5 && rows.every((t) => t.includes('Zeta Client Holdings')), String(rows.length))
  await setValue('#activity-search', 'nothing like this')
  await js(`document.querySelector('form[role=search]').requestSubmit()`)
  check('Activity: an empty search result says so', await waitFor(`document.body.textContent.includes('Nothing matches this search.')`))
  await clickButton('Clear')
  await waitFor(`document.querySelectorAll('.adm-set-entry').length === 50`)
  check('Activity: "Clear" shows everything again', (await entries()).length === 50)

  // System
  await clickTab('System')
  await waitFor(`document.querySelector('#system-staff-email')`)
  const system = await bodyText()
  check('System: no invitation since the start is said honestly', system.includes('No attempt yet') && system.includes('No staff invitation has been sent since the backend last started'))
  check('System: customer email (Gmail) is a separate section', system.includes('Customer email (Gmail)') && system.includes('No mailbox linked'))
  check('System: inquiry email says which service sends it (Gmail)', system.includes('Inquiry email') && system.includes('Sent through') && system.includes('The company email service (Resend) is not in use'))
  check('System: never says "Working" or "Connected"', !/\bWorking\b|\bConnected\b/.test(await js(`document.querySelector('main')?.innerText ?? document.body.innerText`)))
  check('System: missing video tools shown as a problem', system.includes('Tools missing'))
  check('System: switches listed, read only', system.includes('Activity history (reading)') && system.includes('they cannot be changed here') && (await js(`document.querySelectorAll('.adm-set-rows input, .adm-set-rows select').length`)) === 0)
  await shot('settings-1440-system')

  // Phone width
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true })
  for (const tab of ['Team', 'Activity', 'System']) {
    await clickTab(tab)
    await sleep(500)
    check(`phone: ${tab} has no sideways scrolling`, !(await js('document.documentElement.scrollWidth > document.documentElement.clientWidth')))
    await shot(`settings-390-${tab.toLowerCase()}`)
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  // ---- Staff member: no Settings ----
  await signIn(ON, 'viewer@example.com')
  check('staff: no Settings in the menu', !(await navLinks()).some((t) => t.endsWith('Settings')))
  await go('/admin/settings/activity')
  check('staff: the Settings address sends them back to the Dashboard', await waitFor(`location.pathname === '/admin'`))
  await go('/admin/staff')
  check('staff: the old staff address ends on the Dashboard too', await waitFor(`location.pathname === '/admin'`))
  const direct = await js(`fetch('/api/admin/settings/activity').then((r) => r.status)`)
  check('server: reading without a sign-in is refused', direct === 401)

  // ---- Reading switched off ----
  await signIn(OFF, 'admin@example.com')
  await go('/admin/settings/activity')
  check('off: the Activity tab says reading is switched off and that recording is not', await waitFor(`document.body.textContent.includes('Reading the activity history is switched off')`)
    && (await bodyText()).includes('never stops the database from recording'))
  await clickTab('Team')
  check('off: Team still works', await waitFor(`document.querySelectorAll('.adm-srow').length > 0`))
  await clickTab('System')
  check('off: System still works', await waitFor(`document.querySelector('#system-staff-email')`))
  await shot('settings-1440-off')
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
