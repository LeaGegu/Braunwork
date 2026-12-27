// Drives the public "All projects" page (/portfolio) and the star beside a
// project in Project Management (administrators) in headless Edge against
// mock-api.mjs: the cards, the filters and "Show more"; featuring a
// project, the "Featured" filter, what visitors get, and every refusal.
// Usage: node tools/browser-checks/drive-featured.mjs <baseUrlOn> <baseUrlOlder> [outDir]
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
const OUT = path.resolve(process.argv[4] ?? path.join(OUT_DIR, 'featured'))
fs.mkdirSync(OUT, { recursive: true })
const DEBUG_PORT = PORTS.debugOrder
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const edge = spawn(browserPath(), browserArgs(DEBUG_PORT, profileDir('featured')), { stdio: 'ignore' })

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
// The Projects list of the admin.
const rowNames = () => js(`[...document.querySelectorAll('.adm-p-row .nm b')].map((b) => b.textContent)`)
const listSettled = () => waitFor(`document.querySelector('.adm-p-row') && !document.querySelector('.adm-list[aria-busy=true]')`)
const tiles = () => js(`Object.fromEntries([...document.querySelectorAll('.adm-p-stat')].map((t) => [t.querySelector('.k').textContent, t.querySelector('b').textContent]))`)
const tileNames = async () => Object.keys(await tiles())
const clickTile = (label) => js(`(() => { const t = [...document.querySelectorAll('.adm-p-stat')].find((x) => x.querySelector('.k').textContent === ${q(label)}); if (!t) return false; t.click(); return true })()`)
// The list narrowed to one project by its name (the fake list has two rows a page).
const searchFor = async (name) => {
  await js(`(() => { const el = document.querySelector('.adm-p-filters input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${q(name)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await clickButton('Search')
  return waitFor(`(() => { const rows = [...document.querySelectorAll('.adm-p-row .nm b')]; return rows.length === 1 && rows[0].textContent === ${q(name)} && !document.querySelector('.adm-list[aria-busy=true]') })()`)
}
// The row of a project and what stands before it.
const itemOf = (name) => `[...document.querySelectorAll('.adm-p-item')].find((li) => li.querySelector('.adm-p-row .nm b')?.textContent === ${q(name)})`
const starOf = (name) => js(`(() => { const el = ${itemOf(name)}?.querySelector('.adm-p-star'); return el ? { tag: el.tagName, on: el.classList.contains('is-on'), pressed: el.getAttribute('aria-pressed'), label: el.getAttribute('aria-label'), title: el.getAttribute('title') ?? '', role: el.getAttribute('role'), hidden: el.getAttribute('aria-hidden') === 'true' } : { tag: 'none' } })()`)
const clickStar = (name) => js(`(() => { const b = ${itemOf(name)}?.querySelector('button.adm-p-star'); if (!b || b.disabled) return false; b.click(); return true })()`)
// The star lies inside its row, before the name (a displaced button is
// still clickable by script, so it is measured).
const starInside = (name) => js(`(() => { const li = ${itemOf(name)}; const s = li?.querySelector('.adm-p-star'); const nm = li?.querySelector('.adm-p-row .nm'); if (!s || !nm) return false; const r = li.getBoundingClientRect(), x = s.getBoundingClientRect(), n = nm.getBoundingClientRect(); return x.width > 0 && x.left >= r.left - 1 && x.right <= n.left + 1 && x.top >= r.top - 1 && x.bottom <= r.bottom + 1 })()`)
// The names start where their column heading starts.
const headAligned = () => js(`(() => { const head = document.querySelector('.adm-p-row-head span'); const nm = document.querySelector('.adm-p-row .nm'); return Boolean(head && nm) && Math.abs(head.getBoundingClientRect().left - nm.getBoundingClientRect().left) <= 1 })()`)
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
// The same address without a page load (as a link inside the app does).
const goInApp = (pathname) => js(`(() => { history.pushState({}, '', ${q(pathname)}); dispatchEvent(new PopStateEvent('popstate')); return true })()`)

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

  // ================= The star: who may =================
  const anonymous = await visitor(ON, `/api/admin/projects/${'0'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}/featured`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"featured":true}' })
  check('without a login a star answers 401', anonymous.status === 401, anonymous.status)
  await login(ON, 'staff@example.com')
  await openProjects()
  await searchFor('Seeded project 05')
  check('a project editor who is not an administrator has no star to click, and no "Website order" button',
    (await js(`document.querySelectorAll('button.adm-p-star, #projects-website-order').length`)) === 0 && (await buttonState('New project')) === 'enabled')

  await login(ON, 'admin@example.com')
  await openProjects()
  check('the "Website order" page is gone: no button for it on the Projects page', (await js(`document.querySelectorAll('#projects-website-order').length`)) === 0 && !(await has('Website order')))
  check('the page is in the dark look', await js(`document.querySelector('.adm-app').classList.contains('is-dark')`))
  check('nothing is featured at first: the row above the list has no "Featured" button',
    !(await tileNames()).includes('Featured') && same((await stored()).slugs, []), await tileNames())

  // ================= The star beside a project =================
  await searchFor('Seeded project 05')
  let star = await starOf('Seeded project 05')
  check('a project that is on the website has an empty star beside it, named for screen readers',
    star.tag === 'BUTTON' && star.pressed === 'false' && !star.on && star.label === 'Feature Seeded project 05 on the website' && star.title.startsWith('Feature on the website'), star)
  check('the star is a button of its own before the row, never a button inside the row\'s button',
    (await js(`document.querySelectorAll('.adm-p-row .adm-p-star, .adm-p-row button').length`)) === 0 && (await starInside('Seeded project 05')), await starInside('Seeded project 05'))
  check('with the star column the names still stand under their heading', await headAligned(), await headAligned())
  await searchFor('Sample closet build')
  check('a list without any project that is on the website has no star column at all', (await js(`document.querySelectorAll('.adm-p-star, .has-star').length`)) === 0)
  // Both kinds on one page (the fake list shows the two last changed).
  await hook('/__test/projects-touch?name=Seeded%20project%2005')
  await hook('/__test/projects-touch?name=Sample%20closet%20build')
  await clickButton('Clear')
  await waitFor(`(() => { const rows = [...document.querySelectorAll('.adm-p-row .nm b')].map((b) => b.textContent); return rows.join() === 'Sample closet build,Seeded project 05' && !document.querySelector('.adm-list[aria-busy=true]') })()`)
  star = await starOf('Sample closet build')
  check('beside a project with a star, a project that is not on the website has an empty place and no star',
    star.tag === 'SPAN' && !star.on && star.hidden && (await starOf('Seeded project 05')).tag === 'BUTTON' && (await headAligned()), star)
  await shot('04-star-none-1440')

  await searchFor('Seeded project 05')
  await clickStar('Seeded project 05')
  await waitFor(`document.querySelector('#projects-star-note')`)
  star = await starOf('Seeded project 05')
  check('a click on the star features the project at once and says so; the project is not opened',
    star.on && star.pressed === 'true' && star.label === 'Take the star off Seeded project 05' && star.title.includes('place 1 of 1') &&
    (await text('#projects-star-note')) === '“Seeded project 05” is featured on the website now (1 of 1).' && (await js('location.pathname')) === '/admin/projects', [star, await text('#projects-star-note')])
  check('the star is filled in the muted gold', await js(`(() => { const svg = document.querySelector('.adm-p-star.is-on svg'); const s = getComputedStyle(svg); return s.fill !== 'none' && s.fill === s.color })()`))
  check('visitors get the featured project first, then the others newest first',
    same((await publicSlugs()).slice(0, 3), [seeded(5), seeded(22), seeded(21)]) && same((await stored()).slugs, [seeded(5)]), (await publicSlugs()).slice(0, 3))
  check('the row above the list now offers "Featured" with its count', (await tiles()).Featured === '1', await tiles())

  await searchFor('Seeded project 10')
  await clickStar('Seeded project 10')
  await waitFor(`document.querySelector('#projects-star-note')?.textContent.includes('(2 of 2)')`)
  await searchFor('Seeded project 01')
  await clickStar('Seeded project 01')
  await waitFor(`document.querySelector('#projects-star-note')?.textContent.includes('(3 of 3)')`)
  check('a newly featured project comes after the ones featured before it',
    same((await publicSlugs()).slice(0, 4), [seeded(5), seeded(10), seeded(1), seeded(22)]) && (await tiles()).Featured === '3', (await publicSlugs()).slice(0, 4))
  check('a project\'s own page is as before', (await visitor(ON, `/api/website/projects/${seeded(22)}`)).body.data.title === title(22))

  // ================= The "Featured" filter =================
  await clickButton('Clear')
  await listSettled()
  await clickTile('Featured')
  await waitFor(`document.querySelector('.adm-pager span')?.textContent.includes('3 projects')`)
  check('"Featured" lists only the featured projects, in their order on the website',
    same(await rowNames(), ['Seeded project 05', 'Seeded project 10']) && (await text('.adm-pager span')).includes('3 projects') &&
    (await js(`[...document.querySelectorAll('.adm-p-stat[aria-pressed=true] .k')].map((k) => k.textContent).join()`)) === 'Featured' &&
    (await js(`performance.getEntriesByType('resource').some((e) => e.name.includes('/api/admin/projects?') && e.name.includes('featured=1'))`)), await rowNames())
  await shot('05-featured-1440')
  await clickStar('Seeded project 05')
  await waitFor(`document.querySelector('#projects-star-note')?.textContent.includes('no longer featured')`)
  check('taking a star off there removes the project from that list at once; the next one moves up',
    same(await rowNames(), ['Seeded project 10']) && (await starOf('Seeded project 10')).title.includes('place 1 of 2') && (await text('.adm-pager span')).includes('2 projects') &&
    (await tiles()).Featured === '2' && (await text('#projects-star-note')) === '“Seeded project 05” is no longer featured.', [await rowNames(), await text('#projects-star-note')])
  check('visitors no longer get that project first', same((await publicSlugs()).slice(0, 3), [seeded(10), seeded(1), seeded(22)]) && same((await stored()).slugs, [seeded(10), seeded(1)]), (await publicSlugs()).slice(0, 3))
  await clickTile('All projects')
  await listSettled()
  check('"All projects" shows every project again and the note is gone', (await text('.adm-pager span')).includes('25 projects') && !(await js(`Boolean(document.querySelector('#projects-star-note'))`)), await text('.adm-pager span'))

  // ================= Refusals =================
  await hook(`/__test/order-set?slugs=${[10, 1, 2, 3, 4, 6].map(seeded).join(',')}`)
  await searchFor('Seeded project 07')
  check('six projects are featured: the list says so', (await tiles()).Featured === '6', await tiles())
  await clickStar('Seeded project 07')
  await waitFor(`document.querySelector('#projects-star-note')`)
  check('a seventh star is refused with the reason, and nothing is saved',
    (await text('#projects-star-note')) === '6 projects are featured already. Take the star off one of them first.' && !(await starOf('Seeded project 07')).on &&
    (await js(`document.querySelector('#projects-star-note').getAttribute('role')`)) === 'alert' && (await stored()).slugs.length === 6 && !(await stored()).slugs.includes(seeded(7)), await text('#projects-star-note'))
  await shot('06-star-full-1440')

  await hook(`/__test/order-set?slugs=${[10, 1].map(seeded).join(',')}`)
  await searchFor('Seeded project 07')
  await hook('/__test/featured-changed-once')
  await clickStar('Seeded project 07')
  await waitFor(`document.querySelector('#projects-star-note')`)
  check('a star someone else got in the way of is not saved: the page says so and shows the list again',
    (await text('#projects-star-note')).includes('Someone else changed the featured projects') && same((await stored()).slugs, [seeded(10), seeded(1)]), await text('#projects-star-note'))
  await listSettled()
  await clickStar('Seeded project 07')
  await waitFor(`document.querySelector('#projects-star-note')?.textContent.includes('(3 of 3)')`)
  check('a second try then works', same((await stored()).slugs, [seeded(10), seeded(1), seeded(7)]), (await stored()).slugs)

  await searchFor('Seeded project 08')
  await hook(`/__test/unpublish-slug?slug=${seeded(8)}`)
  await clickStar('Seeded project 08')
  await waitFor(`document.querySelector('#projects-star-note')`)
  check('a project that left the website meanwhile cannot be featured: nothing is saved',
    (await text('#projects-star-note')).includes('not on the website') && same((await stored()).slugs, [seeded(10), seeded(1), seeded(7)]), await text('#projects-star-note'))
  await waitFor(`document.querySelector('.adm-p-item') && !document.querySelector('button.adm-p-star')`)
  check('after that the list shows the project without a star', (await starOf('Seeded project 08')).tag !== 'BUTTON', await starOf('Seeded project 08'))

  await hook(`/__test/unpublish-slug?slug=${seeded(10)}`)
  const without10 = await publicSlugs()
  check('a featured project that is unpublished later is simply skipped on the website',
    same(without10.slice(0, 3), [seeded(1), seeded(7), seeded(22)]) && without10.length === 20, without10.slice(0, 3))
  await clickButton('Clear')
  await listSettled()
  check('and it no longer counts as featured', (await tiles()).Featured === '2', await tiles())

  // ================= What visitors see =================
  await open(`${ON}/`)
  await waitFor(`document.querySelector('#projects .pj16')`)
  check('home: the first featured project is the featured project', (await text('#projects .pj16')).includes(title(1)) && (await text('#projects .pj16 .tg16.f')) === 'Featured project', (await text('#projects .pj16')).slice(0, 80))
  await open(`${ON}/portfolio`)
  await waitFor(`document.querySelector('.pf-grid .cd')`)
  const orderedCards = await js(`[...document.querySelectorAll('.pf-grid .cd')].slice(0, 3).map((a) => a.getAttribute('href'))`)
  check('all projects: the featured projects lead, the newest follows', same(orderedCards, [`/portfolio/${seeded(1)}`, `/portfolio/${seeded(7)}`, `/portfolio/${seeded(22)}`]), orderedCards)

  // ================= Everyone else sees a mark =================
  await login(ON, 'staff@example.com')
  await openProjects()
  await searchFor('Seeded project 07')
  star = await starOf('Seeded project 07')
  check('a project editor sees which project is featured, as a mark that cannot be clicked',
    star.tag === 'SPAN' && star.on && star.role === 'img' && star.label === 'Featured on the website, place 2 of 2' && (await js(`document.querySelectorAll('button.adm-p-star').length`)) === 0, star)
  await searchFor('Seeded project 05')
  check('and no star at all where no project of the page is featured', (await js(`document.querySelectorAll('.adm-p-star').length`)) === 0)

  // ================= Phone =================
  await login(ON, 'admin@example.com')
  await phone()
  await openProjects()
  await clickTile('Featured')
  await waitFor(`document.querySelector('.adm-pager span')?.textContent.includes('2 projects')`)
  check('the stars on a phone: no sideways scrolling, each star inside its row and large enough to tap',
    (await noOverflow()) && (await starInside('Seeded project 01')) && (await starInside('Seeded project 07')) &&
    (await js(`[...document.querySelectorAll('button.adm-p-star')].every((b) => { const r = b.getBoundingClientRect(); return r.width >= 44 && r.height >= 44 })`)), await rowNames())
  await shot('07-featured-390')
  await desktop()

  // ================= A database without the order table =================
  await hook('/__test/order-table?on=0')
  await clickTile('All projects')
  await listSettled()
  check('a database that cannot store featured projects yet: the list works, without stars and without "Featured"',
    (await js(`document.querySelectorAll('.adm-p-star').length`)) === 0 && !(await tileNames()).includes('Featured') && (await rowNames()).length === 2, await tileNames())
  check('on such a database visitors get the newest project first', (await publicSlugs())[0] === seeded(22))
  await hook('/__test/order-table?on=1')
  check('with the table back the featured projects count again', same((await publicSlugs()).slice(0, 2), [seeded(1), seeded(7)]))

  // ================= The old address =================
  await goInApp('/admin/projects/website-order')
  await sleep(600)
  check('the old "Website order" address shows no order page', !(await has('Choose the projects visitors see first.')) && (await js(`document.querySelectorAll('.adm-po-list, #project-order-save').length`)) === 0)

  // ================= Website side switched off =================
  await login(OLDER, 'admin@example.com')
  await js(`[...document.querySelectorAll('a')].find((a) => a.textContent.includes('Project Management')).click()`)
  await waitFor(`location.pathname === '/admin/projects' && document.querySelector('.adm-p-row')`)
  check('website side off: no stars, no "Featured", no "Website order"',
    (await js(`document.querySelectorAll('.adm-p-star, #projects-website-order').length`)) === 0 && !(await tileNames()).includes('Featured') && (await buttonState('New project')) === 'enabled')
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
