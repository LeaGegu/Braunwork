// Drives the public "All projects" page (/portfolio) and the "Website
// order" view of Project Management (administrators) in headless Edge
// against mock-api.mjs: the cards, the filters and "Show more"; placing
// projects first, saving, what visitors get, and every refusal.
// Usage: node tools/browser-checks/drive-order.mjs <baseUrlOn> <baseUrlOlder> [outDir]
// (normally started by run.mjs). All base URLs must be http://127.0.0.1:<port>.
// Fake API and fake projects only: this checks the pages, not the real
// backend or database (see tools/projects-sql/ for those).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { OUT_DIR, PORTS, browserArgs, browserPath, profileDir, requireLocalUrl } from './config.mjs'

const ON = requireLocalUrl(process.argv[2], 'baseUrlOn')
// A database without the public side of projects (Projects on, Portfolio off).
const OLDER = requireLocalUrl(process.argv[3], 'baseUrlOlder')
const OUT = path.resolve(process.argv[4] ?? path.join(OUT_DIR, 'order'))
fs.mkdirSync(OUT, { recursive: true })
const DEBUG_PORT = PORTS.debugOrder
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const edge = spawn(browserPath(), browserArgs(DEBUG_PORT, profileDir('order')), { stdio: 'ignore' })

async function getJson(url) {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(url); if (r.ok) return await r.json() } catch { /* not ready yet */ } await sleep(250) }
  throw new Error('DevTools endpoint did not respond')
}
let ws; let nextId = 1; const pending = new Map(); const problems = []; const results = []
// Messages the browser prints for an answer the check itself provokes.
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
const has = async (snippet) => (await js('document.body.textContent')).includes(snippet)
const waitText = (snippet, timeout) => waitFor(`document.body.textContent.includes(${q(snippet)})`, timeout)
const clickButton = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
const buttonState = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)}); return b ? (b.disabled ? 'disabled' : 'enabled') : 'missing' })()`)
// A button of the order view, by its full name for screen readers.
const named = (label) => `[...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === ${q(label)})`
const clickNamed = (label) => js(`(() => { const b = ${named(label)}; if (!b || b.disabled) return false; b.click(); return true })()`)
const namedState = (label) => js(`(() => { const b = ${named(label)}; return b ? (b.disabled ? 'disabled' : 'enabled') : 'missing' })()`)
const add = (title) => clickNamed(`Add ${title} to the projects shown first`)
const toTop = (title) => clickNamed(`Show ${title} first of all`)
const earlier = (title) => clickNamed(`Move ${title} earlier`)
const later = (title) => clickNamed(`Move ${title} later`)
const remove = (title) => clickNamed(`Remove ${title} from the projects shown first`)
const slugsIn = (sel) => js(`[...document.querySelectorAll(${q(sel + ' li')})].map((li) => li.dataset.slug)`)
const placed = () => slugsIn('#project-order-placed')
const others = () => slugsIn('#project-order-others')
const setSearch = (value) => js(`(() => { const el = document.querySelector('.adm-po-search input'); if (!el) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
async function shot(name) {
  const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(s.data, 'base64'))
}
const noOverflow = () => js('document.documentElement.scrollWidth <= document.documentElement.clientWidth')
const desktop = () => send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
const phone = () => send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true })
const open = async (url) => { await send('Page.navigate', { url }); await sleep(300); await waitFor(`document.readyState === 'complete'`) }
// What a visitor (no login) gets from an address, asked of the server itself.
const visitor = (base, pathname, init) => js(`fetch(${q(base + pathname)}, { cache: 'no-store', ...${q(init ?? {})} }).then(async (r) => ({ status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : null }))`)
const hook = (pathname) => js(`fetch(${q(ON + pathname)}).then((r) => r.json())`)
const publicSlugs = async () => (await visitor(ON, '/api/website/projects')).body.data.map((item) => item.slug)
const stored = () => hook('/__test/order-state')
const seeded = (n) => `seeded-place-${String(n).padStart(2, '0')}`
const title = (n) => `Seeded Place ${String(n).padStart(2, '0')}`
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

async function login(base, email) {
  await send('Page.navigate', { url: `${base}/admin/login` })
  await waitFor(`document.querySelector('#admin-email')`)
  const set = (sel, value) => js(`(() => { const el = document.querySelector(${q(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await set('#admin-email', email)
  await set('#admin-password', 'not-a-real-password')
  await js(`document.querySelector('button[type=submit]').click()`)
  await waitFor(`location.pathname === '/admin' && document.querySelector('a.adm-nav-link')`)
}
// Through the sidebar: a full page load of an admin address signs the test
// window out.
const openProjects = async () => {
  await js(`[...document.querySelectorAll('a')].find((a) => a.textContent.includes('Project Management')).click()`)
  await waitFor(`location.pathname === '/admin/projects'`)
  return waitFor(`document.querySelector('.adm-p-row')`)
}
const openOrder = async () => {
  await openProjects()
  if (!(await js(`(() => { const b = document.querySelector('#projects-website-order'); if (!b) return false; b.click(); return true })()`))) return false
  await waitFor(`location.pathname === '/admin/projects/website-order'`)
  return waitFor(`document.querySelector('#project-order-summary')`)
}
// The same address without a page load (as a link inside the app does).
const goInApp = (pathname) => js(`(() => { history.pushState({}, '', ${q(pathname)}); dispatchEvent(new PopStateEvent('popstate')); return true })()`)
// Every button of a row lies inside its row (a displaced button is still
// clickable by script, so it is measured).
const buttonsInside = (sel) => js(`[...document.querySelectorAll(${q(sel + ' li')})].every((li) => { const r = li.getBoundingClientRect(); return [...li.querySelectorAll('button')].every((b) => { const x = b.getBoundingClientRect(); return x.width > 0 && x.left >= r.left - 1 && x.right <= r.right + 1 && x.top >= r.top - 1 && x.bottom <= r.bottom + 1 }) })`)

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

  // ================= All projects: nothing published =================
  await open(`${ON}/portfolio`)
  await waitText('Portfolio coming soon.')
  check('all projects, nothing published: the page says "coming soon" and shows no card',
    (await has('Portfolio coming soon.')) && (await js(`document.querySelectorAll('.pf-grid .cd').length`)) === 0 && (await js(`document.title`)).startsWith('All projects'), await js('document.title'))
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#projects .bw-soon')`)
  check('home, nothing published: no "See all projects" link', (await js(`document.querySelectorAll('#projects .all26').length`)) === 0)

  // ================= All projects: 22 published =================
  const seed = await hook('/__test/seed-portfolio?count=22')
  check('22 fake projects are published for the checks', seed.slugs.length === 22 && same(await publicSlugs(), [...seed.slugs].reverse()), seed.slugs.length)
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#projects .pj16')`)
  const allLink = await js(`(() => { const a = document.querySelector('#projects .rn26 .all26'); return a ? { text: a.textContent.replace(/\\s+/g, ' ').trim(), href: a.getAttribute('href') } : null })()`)
  check('home: the Projects section offers "See all projects"', allLink?.href === '/portfolio' && allLink.text.startsWith('See all projects'), allLink)
  await js(`document.querySelector('#projects .rn26 .all26').scrollIntoView({ block: 'center' })`)
  await sleep(300)
  await shot('01-home-see-all')
  await js(`document.querySelector('#projects .rn26 .all26').click()`)
  await waitFor(`location.pathname === '/portfolio' && document.querySelector('.pf-grid .cd')`)
  check('the link opens the page of all projects, at its top, without a page load',
    (await text('.pf-op h1')) === 'All projects.' && (await js('window.scrollY')) < 5 && (await js('document.title')).startsWith('All projects'), [await text('.pf-op h1'), await js('window.scrollY')])
  const cardsNow = () => js(`[...document.querySelectorAll('.pf-grid .cd')].map((a) => ({ href: a.getAttribute('href'), name: a.querySelector('.nm').textContent, place: a.querySelector('.pl')?.textContent ?? '', no: a.querySelector('.no').textContent }))`)
  let cards = await cardsNow()
  check('18 of the 22 projects are shown at first, newest first, numbered from 01',
    cards.length === 18 && cards[0].href === `/portfolio/${seeded(22)}` && cards[0].no === '01' && cards[17].no === '18' && (await text('.pf-count')) === '22 projects', [cards.length, cards[0], await text('.pf-count')])
  check('a card names the project, its kind and its place', cards[0].name === title(22) && cards[0].place.includes('·') && cards[0].place.includes('Sample City'), cards[0])
  check('"Show 4 more" says how many are shown', (await buttonState('Show 4 more')) === 'enabled' && (await text('.pf-more span')) === '18 of 22 shown', await text('.pf-more'))
  check('all projects at 1440 px: no sideways scrolling, three cards to a row',
    (await noOverflow()) && (await js(`(() => { const c = [...document.querySelectorAll('.pf-grid > li')].slice(0, 4).map((li) => Math.round(li.getBoundingClientRect().top)); return c[0] === c[1] && c[1] === c[2] && c[3] > c[2] })()`)))
  await shot('02-all-projects-1440')
  await clickButton('Show 4 more')
  await waitFor(`document.querySelectorAll('.pf-grid .cd').length === 22`)
  cards = await cardsNow()
  check('"Show more" brings the rest and then goes away', cards.length === 22 && cards[21].href === `/portfolio/${seeded(1)}` && (await buttonState('Show 4 more')) === 'missing' && (await js(`document.querySelectorAll('.pf-more').length`)) === 0, cards.length)
  const pills = await js(`[...document.querySelectorAll('.pf-op .flt16 button')].map((b) => b.textContent.trim())`)
  check('the filters name the kinds of the published projects', pills[0] === 'All' && pills.includes('Renovation') && pills.includes('Modular Cabinetry') && pills.length === 5, pills)
  await clickButton('Renovation')
  await waitFor(`document.querySelector('.pf-count').textContent.includes('of 22')`)
  cards = await cardsNow()
  const renovationCount = cards.length
  check('a filter shows only its kind, counted against all, numbered from 01 again',
    renovationCount > 0 && renovationCount < 22 && cards.every((card) => card.place.startsWith('Renovation')) && (await text('.pf-count')) === `${renovationCount} projects of 22` && cards[0].no === '01' &&
    (await js(`document.querySelector('.pf-op .flt16 button[aria-pressed=true]').textContent.trim()`)) === 'Renovation', [renovationCount, await text('.pf-count')])
  await clickButton('All')
  await waitFor(`document.querySelector('.pf-count').textContent.trim() === '22 projects'`)
  check('"All" shows every kind again, 18 at first', (await js(`document.querySelectorAll('.pf-grid .cd').length`)) === 18)
  await js(`document.querySelector('.pf-grid .cd').click()`)
  await waitFor(`location.pathname === ${q(`/portfolio/${seeded(22)}`)}`)
  check('a card opens its project page', await waitText(title(22)))
  await phone()
  await open(`${ON}/portfolio`)
  await waitFor(`document.querySelector('.pf-grid .cd')`)
  check('all projects on a phone: no sideways scrolling, one card to a row',
    (await noOverflow()) && (await js(`(() => { const c = [...document.querySelectorAll('.pf-grid > li')].slice(0, 2).map((li) => Math.round(li.getBoundingClientRect().left)); return c[0] === c[1] })()`)))
  await shot('03-all-projects-390')
  await desktop()

  // ================= Website order: who may =================
  const anonymous = await Promise.all([visitor(ON, '/api/admin/projects/website-order'), visitor(ON, '/api/admin/projects/website-order', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' })])
  check('without a login the order answers 401', anonymous.every((answer) => answer.status === 401), anonymous.map((answer) => answer.status))
  await login(ON, 'staff@example.com')
  await openProjects()
  check('a project editor who is not an administrator sees no "Website order" button', (await js(`document.querySelectorAll('#projects-website-order').length`)) === 0 && (await buttonState('New project')) === 'enabled')
  await goInApp('/admin/projects/website-order')
  await waitText('Administrators only.')
  check('the address itself tells a project editor it is for administrators, and shows no list',
    (await has('Administrators only.')) && (await js(`document.querySelectorAll('.adm-po-list, #project-order-save').length`)) === 0)

  await login(ON, 'admin@example.com')
  check('an administrator opens "Website order" from the Projects page', await openOrder())
  check('at first nothing is placed: every project is listed newest first',
    (await text('#project-order-summary')) === '22 projects on the website, newest first.' && (await js(`Boolean(document.querySelector('#project-order-empty'))`)) &&
    same(await others(), [...seed.slugs].reverse()) && (await buttonState('Save order')) === 'disabled', [await text('#project-order-summary'), (await others()).length])
  check('the page is in the dark look and says in one line what it is for',
    (await js(`document.querySelector('.adm-app').classList.contains('is-dark')`)) && (await has('Choose the projects visitors see first.')))
  await waitFor(`[...document.querySelectorAll('#project-order-others .th img')].slice(0, 6).every((img) => img.complete && img.naturalWidth > 0)`)
  check('the rows show the projects\' cover photos', await js(`[...document.querySelectorAll('#project-order-others .th img')].slice(0, 6).every((img) => img.complete && img.naturalWidth > 0)`))

  // ================= Placing, moving, saving =================
  await add(title(5))
  await waitFor(`document.querySelector('#project-order-placed')`)
  check('"Add" places a project first; it leaves the other list; nothing is saved yet',
    same(await placed(), [seeded(5)]) && !(await others()).includes(seeded(5)) && (await others()).length === 21 && (await buttonState('Save order')) === 'enabled' &&
    (await has('Not saved yet.')) && same((await stored()).slugs, []) && (await publicSlugs())[0] === seeded(22), await placed())
  check('the first placed project is marked as the featured one', (await text('#project-order-placed li .nm small')).startsWith('Featured project'), await text('#project-order-placed li .nm small'))
  await toTop(title(10))
  check('"To the top" puts a project before every placed one', same(await placed(), [seeded(10), seeded(5)]), await placed())
  check('the first cannot go earlier and the last cannot go later',
    (await namedState(`Move ${title(10)} earlier`)) === 'disabled' && (await namedState(`Move ${title(5)} later`)) === 'disabled' &&
    (await namedState(`Move ${title(10)} later`)) === 'enabled' && (await namedState(`Move ${title(5)} earlier`)) === 'enabled')
  await later(title(10))
  check('"Later" moves a project one place down', same(await placed(), [seeded(5), seeded(10)]), await placed())
  await earlier(title(10))
  await earlier(title(5))
  check('"Earlier" moves a project one place up', same(await placed(), [seeded(5), seeded(10)]), await placed())
  await add(title(1))
  check('the summary counts what is placed', (await text('#project-order-summary')) === '3 placed by hand, 19 after them, newest first.', await text('#project-order-summary'))
  check('website order at 1440 px: no sideways scrolling, every button inside its row',
    (await noOverflow()) && (await buttonsInside('#project-order-placed')) && (await buttonsInside('#project-order-others')))
  check('the search icon sits inside the search field', await js(`(() => { const box = document.querySelector('.adm-po-search input').getBoundingClientRect(); const icon = document.querySelector('.adm-po-search .bw-icon').getBoundingClientRect(); return icon.width > 0 && icon.left >= box.left && icon.right <= box.right && icon.top >= box.top && icon.bottom <= box.bottom })()`))
  await shot('04-order-1440')
  await clickButton('Save order')
  await waitText('Order saved.')
  const afterSave = await publicSlugs()
  check('"Save order" stores the order, and visitors get the placed projects first, then the others newest first',
    same((await stored()).slugs, [seeded(5), seeded(10), seeded(1)]) && same(afterSave.slice(0, 5), [seeded(5), seeded(10), seeded(1), seeded(22), seeded(21)]) && afterSave.length === 22 &&
    (await buttonState('Save order')) === 'disabled' && !(await has('Not saved yet.')), afterSave.slice(0, 5))
  check('a project\'s own page is as before', (await visitor(ON, `/api/website/projects/${seeded(22)}`)).body.data.title === title(22))

  await remove(title(10))
  check('"Remove" hands a project back to the other list, at its place by date',
    same(await placed(), [seeded(5), seeded(1)]) && (await others()).indexOf(seeded(10)) === (await others()).indexOf(seeded(11)) + 1, await placed())
  await clickButton('Undo changes')
  check('"Undo changes" goes back to the saved order', same(await placed(), [seeded(5), seeded(10), seeded(1)]) && (await buttonState('Save order')) === 'disabled' && (await buttonState('Undo changes')) === 'missing', await placed())

  // ================= Search =================
  await setSearch('other town')
  await sleep(200)
  const found = await others()
  check('the search narrows the other projects by name, kind or place and leaves the placed ones',
    found.length > 0 && found.length < 19 && (await js(`[...document.querySelectorAll('#project-order-others li .nm small')].every((s) => s.textContent.includes('Other Town'))`)) && (await placed()).length === 3, found.length)
  await setSearch('nothing like this')
  await sleep(200)
  check('a search without a match says so', (await has('No project matches the search.')) && (await js(`document.querySelectorAll('#project-order-others').length`)) === 0)
  await setSearch('')
  await sleep(200)
  check('an emptied search shows the other projects again', (await others()).length === 19)

  // ================= Refusals =================
  await hook('/__test/order-bump')
  await remove(title(1))
  await clickButton('Save order')
  await waitFor(`document.querySelector('#project-order-notice')`)
  check('an order someone else changed meanwhile is not overwritten: the page says so and offers "Reload"',
    (await text('#project-order-notice')).includes('Someone else changed the order') && (await buttonState('Reload')) === 'enabled' && same((await stored()).slugs, [seeded(5), seeded(10), seeded(1)]), await text('#project-order-notice'))
  await clickButton('Reload')
  await waitFor(`!document.querySelector('#project-order-notice')`)
  check('"Reload" shows the stored order again', same(await placed(), [seeded(5), seeded(10), seeded(1)]) && (await buttonState('Save order')) === 'disabled', await placed())

  await add(title(7))
  await hook(`/__test/unpublish-slug?slug=${seeded(7)}`)
  await clickButton('Save order')
  await waitFor(`document.querySelector('#project-order-notice')`)
  check('a project that left the website meanwhile cannot be placed: nothing is saved',
    (await text('#project-order-notice')).includes('no longer on the website') && same((await stored()).slugs, [seeded(5), seeded(10), seeded(1)]), await text('#project-order-notice'))
  await clickButton('Reload')
  await waitFor(`!document.querySelector('#project-order-notice')`)
  check('after "Reload" that project is in neither list', !(await placed()).includes(seeded(7)) && !(await others()).includes(seeded(7)) && (await others()).length === 18, (await others()).length)

  await hook(`/__test/unpublish-slug?slug=${seeded(10)}`)
  const without10 = await publicSlugs()
  check('a placed project that is unpublished later is simply skipped on the website',
    same(without10.slice(0, 3), [seeded(5), seeded(1), seeded(22)]) && without10.length === 20, without10.slice(0, 3))

  // ================= What visitors see =================
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#projects .pj16')`)
  check('home: the first placed project is the featured project', (await text('#projects .pj16')).includes(title(5)) && (await text('#projects .pj16 .tg16.f')) === 'Featured project', (await text('#projects .pj16')).slice(0, 80))
  await open(`${ON}/portfolio`)
  await waitFor(`document.querySelector('.pf-grid .cd')`)
  const orderedCards = await js(`[...document.querySelectorAll('.pf-grid .cd')].slice(0, 3).map((a) => a.getAttribute('href'))`)
  check('all projects: the placed projects lead, the newest follows', same(orderedCards, [`/portfolio/${seeded(5)}`, `/portfolio/${seeded(1)}`, `/portfolio/${seeded(22)}`]), orderedCards)

  // ================= Phone =================
  await login(ON, 'admin@example.com')
  await phone()
  await openOrder()
  check('website order on a phone: no sideways scrolling, every button inside its row',
    (await noOverflow()) && (await buttonsInside('#project-order-placed')) && (await buttonsInside('#project-order-others')) && same(await placed(), [seeded(5), seeded(1)]), await placed())
  await shot('05-order-390')
  await desktop()

  // ================= A database without the order table =================
  await hook('/__test/order-table?on=0')
  await openOrder()
  check('a database that cannot store an order yet: the page says so, nothing can be placed or saved',
    (await js(`Boolean(document.querySelector('#project-order-not-ready'))`)) && (await has('Not ready yet.')) && (await placed()).length === 0 && (await others()).length === 20 &&
    (await namedState(`Add ${title(22)} to the projects shown first`)) === 'disabled' && (await buttonState('Save order')) === 'disabled', [await placed(), (await others()).length])
  check('on such a database visitors get the newest project first', (await publicSlugs())[0] === seeded(22))
  await shot('06-order-not-ready')
  await hook('/__test/order-table?on=1')
  check('with the table back the stored order counts again', same((await publicSlugs()).slice(0, 2), [seeded(5), seeded(1)]))

  // ================= Website side switched off =================
  await login(OLDER, 'admin@example.com')
  await js(`[...document.querySelectorAll('a')].find((a) => a.textContent.includes('Project Management')).click()`)
  await waitFor(`location.pathname === '/admin/projects' && document.querySelector('.adm-p-row')`)
  check('website side off: no "Website order" button', (await js(`document.querySelectorAll('#projects-website-order').length`)) === 0 && (await buttonState('New project')) === 'enabled')
  await goInApp('/admin/projects/website-order')
  await waitText('Not switched on.')
  check('website side off: the address says it is not switched on', await has('Not switched on.'))
  await open(`${OLDER}/portfolio`)
  await waitText('Portfolio coming soon.')
  check('website side off: the page of all projects says "coming soon"', (await has('Portfolio coming soon.')) && (await js(`document.querySelectorAll('.pf-grid .cd').length`)) === 0)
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
