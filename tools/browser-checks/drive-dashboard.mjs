// Drives the admin Dashboard in headless Edge against mock-api.mjs.
// Usage: node tools/browser-checks/drive-dashboard.mjs <baseUrlOn> <baseUrlOff> [outDir]
// (normally started by run.mjs). Both base URLs must be http://127.0.0.1:<port>.
// Fake API and fake data only: this checks the page, not the real backend.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { OUT_DIR, PORTS, browserArgs, browserPath, profileDir, requireLocalUrl } from './config.mjs'

const ON = requireLocalUrl(process.argv[2], 'baseUrlOn')
const OFF = requireLocalUrl(process.argv[3], 'baseUrlOff')
const OUT = path.resolve(process.argv[4] ?? path.join(OUT_DIR, 'dashboard'))
fs.mkdirSync(OUT, { recursive: true })
const DEBUG_PORT = PORTS.debugDashboard
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const edge = spawn(browserPath(), browserArgs(DEBUG_PORT, profileDir('dashboard')), { stdio: 'ignore' })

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
const bodyText = () => js('document.body.textContent')
const has = async (snippet) => (await bodyText()).includes(snippet)
const clickButton = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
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
  await waitFor(`location.pathname === '/admin' && document.querySelector('a.adm-nav-link')`)
}
// The page is settled when the header button reads "Refresh" again.
const settled = () => waitFor(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Refresh' && !b.disabled)`, 8000)
const refresh = async () => { await clickButton('Refresh'); await sleep(150); await settled() }
const group = (key) => js(`(() => {
  const g = document.querySelector('.adm-dash-fu-g[data-group=${key}]')
  if (!g) return null
  return {
    count: g.querySelector('.adm-dash-fu-h b').textContent,
    names: [...g.querySelectorAll('.adm-dash-list li b')].map((b) => b.textContent),
    when: [...g.querySelectorAll('.adm-dash-list li .when')].map((s) => s.textContent),
    links: [...g.querySelectorAll('.adm-dash-list a')].map((a) => a.getAttribute('href')),
    empty: g.querySelector('.adm-dash-none')?.textContent ?? '',
    more: g.querySelector('.adm-dash-more')?.textContent ?? '',
  }
})()`)
const stat = (key) => js(`(() => { const s = document.querySelector('[data-stat=${key}]'); return s ? { value: s.querySelector('b').textContent, small: s.querySelector('small').textContent, href: s.getAttribute('href') } : null })()`)
const overviewValue = (label) => js(`(() => { const c = [...document.querySelectorAll('.adm-stats .adm-stat')].find((x) => x.textContent.includes(${q(label)})); return c ? c.querySelector('b').textContent : null })()`)
const recentNames = (headingId) => js(`[...(document.getElementById(${q(headingId)})?.closest('section')?.querySelectorAll('.adm-dash-list li b') ?? [])].map((b) => b.textContent)`)
const requested = (pattern) => js(`performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((p) => ${pattern}.test(p))`)
const hook = (base, pathAndQuery) => fetch(`${base}${pathAndQuery}`).then((r) => r.json())

// Follow-up times on this PC's own calendar (the browser runs here too).
function localDay(offsetDays, hour, minute = 0) {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + offsetDays)
  d.setHours(hour, minute)
  return d.toISOString()
}
async function setFollowUp(base, subject, at, extra = '') {
  const result = await hook(base, `/__test/inquiry-follow-up?subject=${encodeURIComponent(subject)}&at=${encodeURIComponent(at)}${extra}`)
  if (!result.ok) throw new Error(`could not set a follow-up for ${subject}`)
  return result.id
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
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      problems.push(`console error: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300)}`)
    }
  }
  await send('Page.enable'); await send('Runtime.enable')
  await desktop()

  // ================= Admin, nothing due yet =================
  await login(ON, 'admin@example.com')
  await settled()
  check('admin: the dashboard is the page after signing in', (await js('location.pathname')) === '/admin' && (await js(`document.querySelector('h1')?.textContent`)) === 'Dashboard')
  check('admin: the old "Planned modules" box is gone', !(await has('Planned modules')) && !(await has('Workspace')))
  // The welcome picture is the website's Contact background: the published
  // photo, or the layout's sample with its label while none is published.
  await waitFor(`document.querySelector('.adm-welcome .w-pic img')?.complete && document.querySelector('.adm-welcome .w-pic img').naturalWidth > 0`)
  const welcomePic = await js(`(() => { const i = document.querySelector('.adm-welcome .w-pic img'); return i ? { src: i.getAttribute('src'), loaded: i.complete && i.naturalWidth > 0, alt: i.alt, label: Boolean(document.querySelector('.adm-welcome .w-pic .bw-sample, .adm-welcome .w-pic [class*=sample]')) } : null })()`)
  check('welcome picture: the website\'s Contact photo, labelled only while it is a sample',
    welcomePic?.loaded && welcomePic.alt === '' && welcomePic.label === !welcomePic.src.startsWith('/api/website/photos/'), welcomePic)
  const empty = await Promise.all(['overdue', 'today', 'upcoming'].map(group))
  check('follow-ups: three groups, nothing due yet, each says so',
    empty.every((g) => g?.count === '0') && empty[0].empty === 'Nothing overdue.' && empty[1].empty === 'Nothing due today.' && empty[2].empty === 'Nothing in the next 7 days.', empty)

  // ================= Follow-ups set =================
  const anaId = await setFollowUp(ON, 'Sample kitchen inquiry', localDay(-2, 10), '&note=Call%20back%20about%20the%20sink')
  const benId = await setFollowUp(ON, 'Sample closet inquiry', localDay(0, 15), '&status=in_progress')
  await setFollowUp(ON, 'Sample renovation inquiry', localDay(3, 10, 30), '&status=waiting')
  for (let i = 1; i <= 6; i++) await setFollowUp(ON, `Overdue sample ${i}`, localDay(-1, 8 + i), '&add=1')
  await setFollowUp(ON, 'Closed sample', localDay(-1, 9), '&add=1&status=resolved')
  await setFollowUp(ON, 'Far sample', localDay(9, 10), '&add=1')
  await refresh()

  const overdue = await group('overdue')
  check('follow-ups: overdue counts only open inquiries (7; the resolved one is left out)', overdue.count === '7' && !overdue.names.includes('Sample Person 10'), overdue)
  check('follow-ups: overdue shows the oldest 5, oldest first', overdue.names.length === 5 && overdue.names[0] === 'Ana Sample', overdue.names)
  check('follow-ups: "and 2 more" points to Inquiry Management', overdue.more.startsWith('and 2 more'), overdue.more)
  check('follow-ups: overdue time says how late it is', /^2 days overdue · was /.test(overdue.when[0] ?? ''), overdue.when[0])
  check('follow-ups: the follow-up note is shown', await js(`document.querySelector('.adm-dash-fu-g[data-group=overdue] .note')?.textContent === 'Call back about the sink'`))
  const today = await group('today')
  check('follow-ups: due today has the one for today, with its time', today.count === '1' && today.names[0] === 'Ben Sample' && /^Today · /.test(today.when[0] ?? ''), today)
  const upcoming = await group('upcoming')
  check('follow-ups: next 7 days has the one in 3 days, not the one in 9', upcoming.count === '1' && upcoming.names[0] === 'Dina Sample', upcoming)
  check('follow-ups: each item links to its inquiry', overdue.links[0] === `/admin/inquiries/${anaId}` && today.links[0] === `/admin/inquiries/${benId}`, [overdue.links[0], today.links[0]])

  check('inquiry overview: counts by status', (await overviewValue('Total')) === '11' && (await overviewValue('Resolved')) === '1' && (await overviewValue('Waiting')) === '1', [await overviewValue('Total'), await overviewValue('Resolved')])
  const active = await stat('active-projects')
  const completed = await stat('completed-projects')
  const customers = await stat('customers')
  check('projects: active = Planning + Ongoing + On hold', active?.value === '2' && active.small === 'Planning 1 · Ongoing 1 · On hold 0', active)
  check('projects: completed counted on its own', completed?.value === '1' && completed.small === '3 projects in all', completed)
  check('customers: active count with the archived ones beside it', customers?.value === '3' && customers.small === 'Active · 1 archived', customers)
  const inquiriesShown = await recentNames('recent-inquiries-heading')
  check('recent inquiries: at most 5', inquiriesShown.length === 5, inquiriesShown)
  const projectsShown = await recentNames('recent-projects-heading')
  check('recent projects: shown with type and "Updated"', projectsShown.length >= 1 && projectsShown.length <= 5 && (await has('Updated ')), projectsShown)
  check('desktop: no sideways scrolling', await noOverflow())
  await shot('dashboard-1440-admin')

  // ---- Links ----
  await js(`document.querySelector('.adm-dash-fu-g[data-group=overdue] .adm-dash-list a').click()`)
  check('link: an overdue item opens that inquiry', await waitFor(`location.pathname === ${q(`/admin/inquiries/${anaId}`)}`))
  await go('/admin'); await settled()
  await js(`document.querySelector('[data-stat=active-projects]').click()`)
  check('link: Active projects opens Project Management', await waitFor(`location.pathname === '/admin/projects'`))
  await go('/admin'); await settled()
  await js(`document.querySelector('[data-stat=customers]').click()`)
  check('link: Customers opens Customer Management', await waitFor(`location.pathname === '/admin/customers'`))
  await go('/admin'); await settled()

  // ---- One part fails, the others stay ----
  await hook(ON, '/__test/inquiries-fail-next?path=/api/admin/inquiries/follow-ups')
  await refresh()
  const fuSection = `document.getElementById('followups-heading').closest('section')`
  check('failure: follow-ups show their own error and "Try again"', await js(`Boolean(${fuSection}.querySelector('[role=alert]')) && [...${fuSection}.querySelectorAll('button')].some((b) => b.textContent === 'Try again')`))
  check('failure: the other parts still show', (await overviewValue('Total')) === '11' && (await stat('active-projects'))?.value === '2' && (await stat('customers'))?.value === '3')
  await js(`[...${fuSection}.querySelectorAll('button')].find((b) => b.textContent === 'Try again').click()`)
  await sleep(150); await settled()
  check('failure: "Try again" brings the follow-ups back', (await group('overdue'))?.count === '7')
  await hook(ON, '/__test/projects-fail-next')
  await refresh()
  const bizSection = `document.getElementById('business-heading').closest('section')`
  check('failure: a projects error shows once, customers still show', await js(`${bizSection}.querySelectorAll('[role=alert]').length === 1`) && !(await stat('active-projects')) && (await stat('customers'))?.value === '3' && !(await js(`Boolean(document.getElementById('recent-projects-heading'))`)))
  await refresh()
  check('failure: Refresh brings the projects back', (await stat('active-projects'))?.value === '2' && (await js(`Boolean(document.getElementById('recent-projects-heading'))`)))

  // ---- Phone width ----
  await phone(); await sleep(300)
  check('phone: no sideways scrolling', await noOverflow())
  check('phone: follow-up groups stack in one column', await js(`getComputedStyle(document.querySelector('.adm-dash-fu')).gridTemplateColumns.split(' ').length === 1`))
  await shot('dashboard-390-admin')
  await desktop()

  // ================= Staff with inquiry rights =================
  await login(ON, 'inquiries@example.com')
  await settled()
  check('inquiry staff: sees follow-ups and customers', (await group('overdue'))?.count === '7' && (await stat('customers'))?.value === '3')

  // ================= Staff without inquiry rights =================
  await login(ON, 'viewer@example.com')
  await settled()
  check('viewer: no follow-ups, inquiry overview, recent inquiries or customers',
    !(await js(`Boolean(document.querySelector('.adm-dash-fu, .adm-stats, #recent-inquiries-heading, [data-stat=customers]'))`)))
  check('viewer: a short note says who sees inquiries', await has('Inquiries, follow-ups and customers are shown to administrators and staff with inquiry-management access.'))
  check('viewer: projects are shown', (await stat('active-projects'))?.value === '2' && (await js(`Boolean(document.getElementById('recent-projects-heading'))`)))
  check('viewer: the page asks nothing about inquiries or customers', (await requested('/^\\/api\\/admin\\/(inquiries|customers)/')).length === 0, await requested('/^\\/api\\/admin\\/(inquiries|customers)/'))
  check('viewer: no "Open Inquiry Management" button', !(await has('Open Inquiry Management')))
  await shot('dashboard-1440-viewer')
  await phone(); await sleep(300)
  check('viewer phone: no sideways scrolling', await noOverflow())
  await desktop()

  // ================= Projects and Customers switched off =================
  await login(OFF, 'admin@example.com')
  await settled()
  check('off: no projects or customers part, no error', !(await js(`Boolean(document.querySelector('#business-heading, #recent-projects-heading, [role=alert]'))`)))
  check('off: follow-ups and recent inquiries still show', Boolean(await group('overdue')) && (await recentNames('recent-inquiries-heading')).length === 3)
  await shot('dashboard-1440-off')
} catch (error) {
  problems.push(`driver: ${error.message}`)
} finally {
  try { await Promise.race([send('Browser.close'), sleep(2000)]) } catch { /* not connected */ }
  try { ws?.close() } catch { /* already closed */ }
  edge.kill()
}
const failed = results.filter((r) => !r.ok)
console.log(results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : ` :: ${r.detail}`}`).join('\n'))
console.log(`\n${results.length - failed.length}/${results.length} passed; problems: ${problems.length ? '\n' + problems.join('\n') : 'none'}`)
process.exitCode = failed.length || problems.length ? 1 : 0
