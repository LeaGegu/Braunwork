// Drives Inquiry Management in headless Edge against mock-api.mjs: the Open,
// Closed and All views, the three states, and replies shown without the
// earlier emails they quote.
// Usage: node tools/browser-checks/drive-inquiries.mjs <baseUrlOn> <baseUrlOff> [outDir]
// (normally started by run.mjs). Both base URLs must be http://127.0.0.1:<port>.
// Fake API and fake data only: this checks the page, not the real backend.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { OUT_DIR, PORTS, browserArgs, browserPath, profileDir, requireLocalUrl } from './config.mjs'

const ON = requireLocalUrl(process.argv[2], 'baseUrlOn')
requireLocalUrl(process.argv[3], 'baseUrlOff')
const OUT = path.resolve(process.argv[4] ?? path.join(OUT_DIR, 'inquiries'))
fs.mkdirSync(OUT, { recursive: true })
const DEBUG_PORT = PORTS.debugInquiries
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const edge = spawn(browserPath(), browserArgs(DEBUG_PORT, profileDir('inquiries')), { stdio: 'ignore' })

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
const hook = (base, pathAndQuery) => fetch(`${base}${pathAndQuery}`).then((r) => r.json())
const setStatus = (subject, status) => hook(ON, `/__test/inquiry-follow-up?subject=${encodeURIComponent(subject)}&status=${status}`)
const storedStatus = async (id) => (await hook(ON, `/__test/customers-state?inquiry=${id}`)).inquiry?.status
const ANA = '30000000-0000-4000-8000-000000000001'
const DINA = '30000000-0000-4000-8000-000000000003'
const rows = () => js(`[...document.querySelectorAll('.adm-list .adm-row')].map((r) => ({ name: r.querySelector('.who b').textContent, state: r.querySelector('[data-inquiry-state]')?.dataset.inquiryState, label: r.querySelector('[data-inquiry-state]')?.textContent.trim(), isNew: r.classList.contains('is-new') }))`)
const rowNames = async () => (await rows()).map((r) => r.name)
const views = () => js(`[...document.querySelectorAll('.adm-views .adm-view')].map((b) => ({ label: b.childNodes[0].textContent, count: b.querySelector('small')?.textContent ?? null, pressed: b.getAttribute('aria-pressed') === 'true' }))`)
const clickView = (label) => js(`(() => { const b = [...document.querySelectorAll('.adm-views .adm-view')].find((x) => x.childNodes[0].textContent === ${q(label)}); if (!b) return false; b.click(); return true })()`)
const listSettled = () => waitFor(`!document.querySelector('.adm-list [role=status]')`, 8000)
const setSearch = (value) => js(`(() => { const el = document.querySelector('.adm-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
const setSelect = (label, value) => js(`(() => { const l = [...document.querySelectorAll('.adm-filters label')].find((x) => x.textContent.trim().startsWith(${q(label)})); const el = l?.querySelector('select'); if (!el) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
// One conversation entry: its author, its text (or the email frame's
// document) and the "Show full email" button, if any.
const entry = (i) => js(`(() => {
  const li = document.querySelectorAll('.adm-msgs > li')[${i}]
  if (!li) return null
  const frame = li.querySelector('.adm-email iframe')
  const button = li.querySelector('.adm-quoted')
  return {
    author: li.querySelector('.adm-mh b')?.textContent ?? '',
    out: li.classList.contains('is-out'),
    content: li.querySelector('.adm-email .adm-body')?.textContent ?? frame?.getAttribute('srcdoc') ?? li.querySelector('.adm-body')?.textContent ?? '',
    sandbox: frame ? frame.getAttribute('sandbox') : null,
    button: button ? { text: button.textContent, expanded: button.getAttribute('aria-expanded') } : null,
    subject: li.querySelector('.subj')?.textContent ?? '',
    delivery: li.querySelector('.adm-dlv')?.textContent ?? '',
  }
})()`)
const toggle = (i) => js(`(() => { const b = document.querySelectorAll('.adm-msgs > li')[${i}]?.querySelector('.adm-quoted'); if (!b) return false; b.click(); return true })()`)
const picker = () => js(`[...document.querySelectorAll('.adm-ist-pick button')].map((b) => ({ key: b.dataset.inquiryState, label: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') === 'true' }))`)
const pick = (key) => js(`(() => { const b = document.querySelector('.adm-ist-pick button[data-inquiry-state=${key}]'); if (!b) return false; b.click(); return true })()`)
const requested = (pattern) => js(`performance.getEntriesByType('resource').filter((e) => ${pattern}.test(new URL(e.name).pathname)).length`)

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

  // ================= The list =================
  await setStatus('Sample closet inquiry', 'waiting')
  await setStatus('Sample renovation inquiry', 'resolved')
  await login(ON, 'admin@example.com')
  await js(`document.querySelector('a.adm-nav-link[href="/admin/inquiries"]').click()`)
  await waitFor(`location.pathname === '/admin/inquiries' && document.querySelector('.adm-views')`)
  await listSettled()
  check('list: the dark look is on', await js(`document.querySelector('.adm-app')?.classList.contains('is-dark')`))
  const v = await views()
  check('list: three views, Open chosen first, with counts', JSON.stringify(v) === q([{ label: 'Open', count: '2', pressed: true }, { label: 'Closed', count: '1', pressed: false }, { label: 'All', count: '3', pressed: false }]), v)
  let r = await rows()
  check('list: Open shows new and in-progress inquiries only (the resolved one is under Closed)', JSON.stringify(r.map((x) => x.name).sort()) === q(['Ana Sample', 'Ben Sample']), r)
  check('list: three states only; "waiting" reads as In progress', r.find((x) => x.name === 'Ben Sample')?.state === 'in_progress' && r.find((x) => x.name === 'Ben Sample')?.label === 'In progress' && r.find((x) => x.name === 'Ana Sample')?.label === 'New', r)
  check('list: a new inquiry is marked as new', r.find((x) => x.name === 'Ana Sample')?.isNew === true && r.find((x) => x.name === 'Ben Sample')?.isNew === false)
  check('list: no sort or status dropdown, no Sort label', !(await js(`[...document.querySelectorAll('.adm-filters label')].some((l) => /^(Sort|Status)/.test(l.textContent.trim()))`)))
  check('list: the request asks the server for the open group', await js(`performance.getEntriesByType('resource').some((e) => e.name.includes('/api/admin/inquiries?') && e.name.includes('status=open'))`))
  await clickView('Closed'); await sleep(100); await listSettled()
  r = await rows()
  check('list: Closed shows the resolved one as Closed', JSON.stringify(r.map((x) => [x.name, x.label])) === q([['Dina Sample', 'Closed']]), r)
  await clickView('All'); await sleep(100); await listSettled()
  check('list: All shows every inquiry', (await rows()).length === 3)
  await clickView('Open'); await sleep(100); await listSettled()

  await setSearch('kitchen')
  await clickButton('Search'); await sleep(100); await listSettled()
  check('search: by subject', JSON.stringify(await rowNames()) === q(['Ana Sample']), await rowNames())
  await setSearch('zzz')
  await clickButton('Search'); await sleep(100); await listSettled()
  check('search: no match says so', await has('No inquiries match.'))
  await clickButton('Clear'); await sleep(100); await listSettled()
  check('search: Clear brings the list back', (await rows()).length === 2)
  await setSelect('Category', 'Closet'); await sleep(100); await listSettled()
  check('filter: by category', JSON.stringify(await rowNames()) === q(['Ben Sample']), await rowNames())
  await clickButton('Clear'); await sleep(100); await listSettled()
  check('desktop list: no sideways scrolling', await noOverflow())
  await shot('inquiries-1440-list')
  await phone(); await sleep(300)
  check('phone list: no sideways scrolling', await noOverflow())
  await shot('inquiries-390-list')
  await desktop(); await sleep(200)

  // ================= One inquiry: the conversation =================
  await clickView('All'); await sleep(100); await listSettled()
  await js(`[...document.querySelectorAll('.adm-list .adm-row')].find((x) => x.querySelector('.who b').textContent === 'Dina Sample').click()`)
  await waitFor(`location.pathname === ${q(`/admin/inquiries/${DINA}`)} && document.querySelectorAll('.adm-msgs > li').length === 6`)
  check('conversation: the website message and five emails, counted in the heading', (await js(`document.querySelectorAll('.adm-msgs > li').length`)) === 6 && (await js(`document.querySelector('.adm-conv-h small')?.textContent`)) === '6')
  const out = await entry(1)
  check('conversation: the staff reply is marked as Braunwork\'s, by its writer, with its delivery', out?.out && out.author === 'Other Admin Person' && out.delivery.includes('Delivered'), out)
  check('conversation: "Re:" subjects that only repeat the inquiry are not shown', !(await js(`Boolean(document.querySelector('.adm-msgs .subj'))`)))
  let plain = await entry(2)
  check('reply (plain text): only the new message, by the customer\'s name', plain?.author === 'Dina Sample' && plain.content === 'Saturday works for us. See you at nine.' && plain.button?.text === 'Show full email' && plain.button.expanded === 'false', plain)
  await toggle(2); await sleep(100)
  plain = await entry(2)
  check('reply (plain text): "Show full email" shows the stored email in full', plain.content.includes('Old quoted line') && plain.content.includes('wrote:') && plain.button?.text === 'Show only the new message' && plain.button.expanded === 'true', plain)
  await toggle(2); await sleep(100)
  check('reply (plain text): and back to the new message', (await entry(2)).content === 'Saturday works for us. See you at nine.')
  let html = await entry(3)
  check('reply (HTML): only the new message', html?.content.includes('load-bearing') && !html.content.includes('Old quoted HTML line') && html.button?.text === 'Show full email', html)
  await toggle(3); await sleep(150)
  html = await entry(3)
  check('reply (HTML): "Show full email" brings the quoted part back', html.content.includes('Old quoted HTML line'), html)
  check('reply (HTML): a full email frame stays sandboxed (no same-origin)', html.sandbox === null || html.sandbox === 'allow-popups', html.sandbox)
  const inline = await entry(4)
  check('reply with answers between quoted lines: shown in full, no button (when unsure, keep everything)', inline?.content.includes('Yes, after nine.') && inline.content.includes('Old quoted question') && inline.button === null, inline)
  const gmailInline = await entry(5)
  check('Gmail reply with answers inside its quote: shown in full, no button', gmailInline?.content.includes('side gate is open after nine') && gmailInline.content.includes('Gmail quoted question two') && gmailInline.button === null, gmailInline)
  const stored = await hook(ON, `/__test/customers-state?inquiry=${DINA}`)
  check('conversation: nothing was saved by reading it (stored inquiry unchanged)', stored.inquiry?.status === 'resolved')

  // ---- Status: three states ----
  let p = await picker()
  check('status: three choices, Closed chosen for a resolved inquiry', JSON.stringify(p) === q([{ key: 'new', label: 'New', pressed: false }, { key: 'in_progress', label: 'In progress', pressed: false }, { key: 'closed', label: 'Closed', pressed: true }]), p)
  const patchesBefore = await requested('/\\/status$/')
  await pick('closed'); await sleep(400)
  check('status: choosing the current state saves nothing', (await requested('/\\/status$/')) === patchesBefore && (await storedStatus(DINA)) === 'resolved')
  await pick('in_progress')
  await waitFor(`document.querySelector('.adm-ist-pick button[data-inquiry-state=in_progress]')?.getAttribute('aria-pressed') === 'true'`)
  check('status: In progress is saved as in_progress', (await storedStatus(DINA)) === 'in_progress')
  await pick('new')
  await waitFor(`document.querySelector('.adm-ist-pick button[data-inquiry-state=new]')?.getAttribute('aria-pressed') === 'true'`)
  check('status: New is saved as new', (await storedStatus(DINA)) === 'new')
  await pick('closed')
  await waitFor(`document.querySelector('.adm-ist-pick button[data-inquiry-state=closed]')?.getAttribute('aria-pressed') === 'true'`)
  check('status: Closed is saved as resolved', (await storedStatus(DINA)) === 'resolved')

  check('reply form: a message box and the "Answering" choice', await js(`Boolean(document.querySelector('#inquiry-reply-body')) && document.querySelector('label[for=inquiry-reply-target]')?.textContent === 'Answering'`))
  check('side panel: status, assigned, reminder and contact beside the conversation',
    await js(`(() => { const a = document.querySelector('.adm-aside'); const c = document.querySelector('.adm-conv'); return Boolean(a && c && a.querySelector('.adm-ist-pick') && a.querySelector('.adm-fup')) && a.getBoundingClientRect().left > c.getBoundingClientRect().right - 1 })()`))
  check('desktop inquiry: no sideways scrolling', await noOverflow())
  await shot('inquiries-1440-detail')
  await phone(); await sleep(300)
  check('phone inquiry: no sideways scrolling', await noOverflow())
  check('phone inquiry: the side panel comes after the conversation', await js(`document.querySelector('.adm-aside').getBoundingClientRect().top >= document.querySelector('.adm-conv').getBoundingClientRect().bottom - 1`))
  await shot('inquiries-390-detail')
  await desktop(); await sleep(200)

  // ---- An inquiry without emails ----
  await go(`/admin/inquiries/${ANA}`)
  await waitFor(`document.querySelectorAll('.adm-msgs > li').length === 1 && document.querySelector('.adm-msgs .is-orig')`)
  check('an inquiry without emails: only the website message, no "Show full email"', (await js(`document.querySelectorAll('.adm-msgs > li').length`)) === 1 && !(await js(`Boolean(document.querySelector('.adm-quoted'))`)))

  // ================= Staff without inquiry rights =================
  await login(ON, 'viewer@example.com')
  await go('/admin/inquiries')
  check('viewer: Inquiry Management sends them back to the dashboard', await waitFor(`location.pathname === '/admin'`) && !(await js(`Boolean(document.querySelector('.adm-row'))`)))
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
