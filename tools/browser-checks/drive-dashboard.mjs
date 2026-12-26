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
// "Needs attention": the flags (new inquiries, held emails), the reminders
// due (overdue and today together), the quiet line, and what is coming up.
const attention = () => js(`(() => {
  const s = document.querySelector('.adm-dash-attn')
  if (!s) return null
  const list = (box) => box ? {
    label: box.querySelector('.adm-label')?.textContent ?? '',
    names: [...box.querySelectorAll('.adm-dash-list li b')].map((b) => b.textContent),
    groups: [...box.querySelectorAll('.adm-dash-list li')].map((li) => li.dataset.group),
    when: [...box.querySelectorAll('.adm-dash-list li .when')].map((x) => x.textContent),
    notes: [...box.querySelectorAll('.adm-dash-list li .note')].map((x) => x.textContent),
    links: [...box.querySelectorAll('.adm-dash-list a')].map((a) => a.getAttribute('href')),
    more: box.querySelector('.adm-dash-more')?.textContent ?? '',
  } : null
  return {
    flags: [...s.querySelectorAll('.adm-dash-flag')].map((a) => ({ key: a.dataset.attention, n: a.querySelector('b').textContent, text: a.querySelector('span').textContent, href: a.getAttribute('href') })),
    none: s.querySelector('[data-attention=none]')?.textContent ?? '',
    due: list(s.querySelector('[data-attention=due]')),
    upcoming: list(s.querySelector('[data-attention=upcoming]')),
    alerts: s.querySelectorAll('[role=alert]').length,
  }
})()`)
const stat = (key) => js(`(() => { const s = document.querySelector('[data-stat=${key}]'); return s ? { label: s.querySelector('.k').textContent, value: s.querySelector('b').textContent, small: s.querySelector('small')?.textContent ?? '', href: s.getAttribute('href') } : null })()`)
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
  const result = await hook(base, `/__test/inquiry-follow-up?subject=${encodeURIComponent(subject)}${at === null ? '' : `&at=${encodeURIComponent(at)}`}${extra}`)
  if (!result.ok) throw new Error(`could not set a follow-up for ${subject}`)
  return result.id
}
const samples = ['Sample kitchen inquiry', 'Sample closet inquiry', 'Sample renovation inquiry']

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

  // ================= Admin: three new inquiries, nothing due =================
  await login(ON, 'admin@example.com')
  await settled()
  check('admin: the dashboard is the page after signing in, with a greeting', (await js('location.pathname')) === '/admin' && /^Good (morning|afternoon|evening), Sample$/.test(await js(`document.querySelector('h1')?.textContent`) ?? ''), await js(`document.querySelector('h1')?.textContent`))
  check('admin: the dark look is on', await js(`document.querySelector('.adm-app')?.classList.contains('is-dark')`))
  check('admin: the old counter boxes are gone (no Total/Waiting/Archived overview, no three follow-up boxes)',
    !(await js(`Boolean(document.querySelector('.adm-stats, .adm-dash-fu, .adm-dash-fu-g, #followups-heading, #business-heading'))`)) && !(await has('Inquiry overview')) && !(await has('Planned modules')))
  // The picture is the website's Contact background: the published photo, or
  // the layout's sample with its label while none is published.
  await waitFor(`document.querySelector('.adm-hello .pic img')?.complete && document.querySelector('.adm-hello .pic img').naturalWidth > 0`)
  const helloPic = await js(`(() => { const i = document.querySelector('.adm-hello .pic img'); return i ? { src: i.getAttribute('src'), loaded: i.complete && i.naturalWidth > 0, alt: i.alt, label: Boolean(document.querySelector('.adm-hello .pic .bw-sample, .adm-hello .pic [class*=sample]')) } : null })()`)
  check('picture: the website\'s Contact photo, labelled only while it is a sample',
    helloPic?.loaded && helloPic.alt === '' && helloPic.label === !helloPic.src.startsWith('/api/website/photos/'), helloPic)
  let att = await attention()
  check('needs attention: "3 new inquiries to start", linking to Inquiry Management',
    att?.flags.length === 1 && att.flags[0].key === 'new' && att.flags[0].n === '3' && att.flags[0].text === 'new inquiries to start' && att.flags[0].href === '/admin/inquiries', att)
  check('needs attention: no reminder list and nothing coming up while none is set', !att.due && !att.upcoming && !att.none, att)
  check('needs attention: no received-emails flag while that feature is off', !att.flags.some((f) => f.key === 'held'))

  // ---- All started: one quiet line ----
  for (const subject of samples) await setFollowUp(ON, subject, null, '&status=in_progress')
  await refresh()
  att = await attention()
  check('nothing to do: one quiet line instead of empty boxes', att.none === 'Nothing needs attention. All caught up.' && att.flags.length === 0 && !att.due && !att.upcoming, att)

  // ================= Reminders set =================
  const anaId = await setFollowUp(ON, 'Sample kitchen inquiry', localDay(-2, 10), '&note=Call%20back%20about%20the%20sink&status=new')
  const benId = await setFollowUp(ON, 'Sample closet inquiry', localDay(0, 15), '&status=in_progress')
  await setFollowUp(ON, 'Sample renovation inquiry', localDay(3, 10, 30), '&status=waiting')
  for (let i = 1; i <= 6; i++) await setFollowUp(ON, `Overdue sample ${i}`, localDay(-1, 8 + i), '&add=1')
  await setFollowUp(ON, 'Closed sample', localDay(-1, 9), '&add=1&status=resolved')
  await setFollowUp(ON, 'Far sample', localDay(9, 10), '&add=1')
  await refresh()

  att = await attention()
  check('needs attention: new inquiries counted (8)', att.flags.find((f) => f.key === 'new')?.n === '8', att.flags)
  check('reminders: overdue and today together, open inquiries only ("8 reminders due"; the resolved one left out)', att.due?.label === '8 reminders due' && !att.due.names.includes('Sample Person 10'), att.due)
  check('reminders: at most 5 shown, oldest first, then "and 3 more"', att.due.names.length === 5 && att.due.names[0] === 'Ana Sample' && att.due.more === 'and 3 more', att.due)
  check('reminders: an overdue one says how late it is', att.due.groups[0] === 'overdue' && /^2 days overdue · was /.test(att.due.when[0] ?? ''), att.due.when[0])
  check('reminders: the reminder note is shown', att.due.notes.includes('Call back about the sink'), att.due.notes)
  check('reminders: each item links to its inquiry', att.due.links[0] === `/admin/inquiries/${anaId}`, att.due.links[0])
  check('coming up: the one in 3 days, not the one in 9', att.upcoming?.names.length === 1 && att.upcoming.names[0] === 'Dina Sample' && att.upcoming.label === 'Coming up · next 7 days', att.upcoming)

  const openInq = await stat('open-inquiries')
  const active = await stat('active-projects')
  const completed = await stat('completed-projects')
  const customers = await stat('customers')
  check('figures: open inquiries = new + in progress + waiting, with the total beside it', openInq?.value === '10' && openInq.small === '11 in all' && openInq.href === '/admin/inquiries', openInq)
  check('figures: active projects = Planning + Ongoing + On hold', active?.value === '2' && active.small === 'Planning 1 · Ongoing 1 · On hold 0', active)
  check('figures: completed projects on their own', completed?.value === '1' && completed.small === '3 projects in all', completed)
  check('figures: active customers with the archived ones beside them', customers?.value === '3' && customers.small === '1 archived', customers)
  const inquiriesShown = await recentNames('recent-inquiries-heading')
  check('latest inquiries: at most 5', inquiriesShown.length === 5, inquiriesShown)
  check('latest inquiries: three states only on the badges', await js(`[...document.getElementById('recent-inquiries-heading').closest('section').querySelectorAll('[data-inquiry-state]')].every((b) => ['new', 'in_progress', 'closed'].includes(b.dataset.inquiryState))`))
  const projectsShown = await recentNames('recent-projects-heading')
  check('recent projects: shown with type and "Updated"', projectsShown.length >= 1 && projectsShown.length <= 5 && (await has('Updated ')), projectsShown)
  check('desktop: no sideways scrolling', await noOverflow())
  await shot('dashboard-1440-admin')

  // ---- Links ----
  await js(`document.querySelector('[data-attention=due] .adm-dash-list a').click()`)
  check('link: a reminder opens that inquiry', await waitFor(`location.pathname === ${q(`/admin/inquiries/${anaId}`)}`))
  await go('/admin'); await settled()
  await js(`document.querySelector('.adm-dash-flag[data-attention=new]').click()`)
  check('link: the new-inquiries flag opens Inquiry Management', await waitFor(`location.pathname === '/admin/inquiries'`))
  await go('/admin'); await settled()
  await js(`document.querySelector('[data-stat=active-projects]').click()`)
  check('link: Active projects opens Project Management', await waitFor(`location.pathname === '/admin/projects'`))
  await go('/admin'); await settled()
  await js(`document.querySelector('[data-stat=customers]').click()`)
  check('link: Customers opens Customer Management', await waitFor(`location.pathname === '/admin/customers'`))
  await go('/admin'); await settled()
  check('today\'s reminder is still there after moving around', (await attention()).due?.label === '8 reminders due' && benId)

  // ---- One part fails, the others stay ----
  await hook(ON, '/__test/inquiries-fail-next?path=/api/admin/inquiries/follow-ups')
  await refresh()
  att = await attention()
  check('failure: reminders show their own error and "Try again"', att.alerts === 1 && await js(`[...document.querySelector('.adm-dash-attn').querySelectorAll('button')].some((b) => b.textContent === 'Try again')`), att)
  check('failure: the other parts still show', att.flags.find((f) => f.key === 'new')?.n === '8' && (await stat('open-inquiries'))?.value === '10' && (await stat('active-projects'))?.value === '2' && (await stat('customers'))?.value === '3')
  await js(`[...document.querySelector('.adm-dash-attn').querySelectorAll('button')].find((b) => b.textContent === 'Try again').click()`)
  await sleep(150); await settled()
  check('failure: "Try again" brings the reminders back', (await attention()).due?.label === '8 reminders due')
  await hook(ON, '/__test/projects-fail-next')
  await refresh()
  const figSection = `document.getElementById('figures-heading').closest('section')`
  check('failure: a projects error shows once, customers still show', await js(`${figSection}.querySelectorAll('[role=alert]').length === 1`) && !(await stat('active-projects')) && (await stat('customers'))?.value === '3' && !(await js(`Boolean(document.getElementById('recent-projects-heading'))`)))
  await refresh()
  check('failure: Refresh brings the projects back', (await stat('active-projects'))?.value === '2' && (await js(`Boolean(document.getElementById('recent-projects-heading'))`)))

  // ---- Phone width ----
  await phone(); await sleep(300)
  check('phone: no sideways scrolling', await noOverflow())
  check('phone: figures two to a row, the two lists in one column',
    await js(`getComputedStyle(document.querySelector('.adm-figs')).gridTemplateColumns.split(' ').length === 2 && getComputedStyle(document.querySelector('.adm-dash-recents')).gridTemplateColumns.split(' ').length === 1`),
    await js(`[getComputedStyle(document.querySelector('.adm-figs')).gridTemplateColumns, getComputedStyle(document.querySelector('.adm-dash-recents')).gridTemplateColumns]`))
  await shot('dashboard-390-admin')
  await desktop()

  // ================= Staff with inquiry rights =================
  await login(ON, 'inquiries@example.com')
  await settled()
  check('inquiry staff: sees what needs attention and the customers', (await attention())?.due?.label === '8 reminders due' && (await stat('customers'))?.value === '3')
  check('inquiry staff: the page does not ask for received emails (administrators only)', (await requested('/^\\/api\\/admin\\/received-emails/')).length === 0)

  // ================= Staff without inquiry rights =================
  await login(ON, 'viewer@example.com')
  await settled()
  check('viewer: no attention list, inquiry figure, latest inquiries or customers',
    !(await js(`Boolean(document.querySelector('.adm-dash-attn, [data-stat=open-inquiries], #recent-inquiries-heading, [data-stat=customers]'))`)))
  check('viewer: a short note says who sees inquiries', await has('Inquiries and customers are shown to administrators and staff with inquiry access.'))
  check('viewer: projects are shown', (await stat('active-projects'))?.value === '2' && (await js(`Boolean(document.getElementById('recent-projects-heading'))`)))
  check('viewer: the page asks nothing about inquiries, customers or received emails', (await requested('/^\\/api\\/admin\\/(inquiries|customers|received-emails)/')).length === 0, await requested('/^\\/api\\/admin\\/(inquiries|customers|received-emails)/'))
  await shot('dashboard-1440-viewer')
  await phone(); await sleep(300)
  check('viewer phone: no sideways scrolling', await noOverflow())
  await desktop()

  // ================= Projects and Customers switched off =================
  await login(OFF, 'admin@example.com')
  await settled()
  check('off: no projects or customers figures, no error', !(await js(`Boolean(document.querySelector('[data-stat=active-projects], [data-stat=completed-projects], [data-stat=customers], #recent-projects-heading, [role=alert]'))`)))
  check('off: what needs attention, the open inquiries and the latest inquiries still show',
    (await attention())?.flags[0]?.n === '3' && (await stat('open-inquiries'))?.value === '3' && (await recentNames('recent-inquiries-heading')).length === 3)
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
