// Drives Customer Management, the customer card on an inquiry and the
// customer card on a project in headless Edge against mock-api.mjs.
// Usage: node tools/browser-checks/drive-customers.mjs <baseUrlOn> <baseUrlOff> [outDir]
// (normally started by run.mjs). Both base URLs must be http://127.0.0.1:<port>.
// Fake API and fake people only: this checks the pages, not the real
// backend or database (see tools/customers-sql/ for those).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { OUT_DIR, PORTS, browserArgs, browserPath, profileDir, requireLocalUrl } from './config.mjs'

const ON = requireLocalUrl(process.argv[2], 'baseUrlOn')
const OFF = requireLocalUrl(process.argv[3], 'baseUrlOff')
const OUT = path.resolve(process.argv[4] ?? path.join(OUT_DIR, 'customers'))
fs.mkdirSync(OUT, { recursive: true })
const DEBUG_PORT = PORTS.debugCustomers
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const edge = spawn(browserPath(), browserArgs(DEBUG_PORT, profileDir('customers')), { stdio: 'ignore' })

const INQ = {
  ana: '30000000-0000-4000-8000-000000000001',
  ben: '30000000-0000-4000-8000-000000000002',
  dina: '30000000-0000-4000-8000-000000000003',
}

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
const waitText = (snippet, timeout) => waitFor(`document.body.textContent.includes(${q(snippet)})`, timeout)
const visibleButton = (label, scope = 'document') => `[...${scope}.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)} && !x.closest('dialog:not([open])'))`
const clickButton = (label, scope) => js(`(() => { const b = ${visibleButton(label, scope)}; if (!b || b.disabled) return false; b.click(); return true })()`)
const buttonState = (label, scope) => js(`(() => { const b = ${visibleButton(label, scope)}; return b ? (b.disabled ? 'disabled' : 'enabled') : 'missing' })()`)
const clickDialog = (label) => js(`(() => { const b = [...document.querySelectorAll('dialog[open] button')].find((x) => x.textContent.trim() === ${q(label)} && !x.disabled); if (!b) return false; b.click(); return true })()`)
const control = (label) => `(() => { const l = [...document.querySelectorAll('label')].find((x) => x.textContent.trim().startsWith(${q(label)})); return l ? (l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input, select, textarea')) : null })()`
const setValue = (elementExpression, value) => js(`(() => { const el = ${elementExpression}; if (!el) return false; const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true })()`)
const setField = (label, value) => setValue(control(label), value)
const setAria = (aria, value) => setValue(`document.querySelector(${q(`[aria-label="${aria}"]`)})`, value)
const card = `document.querySelector('.adm-cu-card')`
const cardText = () => js(`${card}?.textContent ?? ''`)
// Clicks a button inside the list item that contains `text`.
const clickInItem = (itemSelector, text, label) => js(`(() => { const li = [...document.querySelectorAll(${q(itemSelector)})].find((x) => x.textContent.includes(${q(text)})); const b = li && [...li.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)}); if (!b || b.disabled) return false; b.click(); return true })()`)
const itemButtonState = (itemSelector, text, label) => js(`(() => { const li = [...document.querySelectorAll(${q(itemSelector)})].find((x) => x.textContent.includes(${q(text)})); const b = li && [...li.querySelectorAll('button')].find((x) => x.textContent.trim() === ${q(label)}); return b ? (b.disabled ? 'disabled' : 'enabled') : 'missing' })()`)
const stateOf = (base, query) => fetch(`${base}/__test/customers-state?${new URLSearchParams(query)}`).then((r) => r.json())
async function shot(name) {
  const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(s.data, 'base64'))
}
const noOverflow = () => js('document.documentElement.scrollWidth <= document.documentElement.clientWidth')
const desktop = () => send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
const phone = () => send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true })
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
const menuHas = (label) => js(`[...document.querySelectorAll('a.adm-nav-link')].some((a) => a.textContent.includes(${q(label)}))`)
const rowNames = () => js(`[...document.querySelectorAll('.adm-cu-row .nm b')].map((b) => b.textContent)`)
const listSettled = () => waitFor(`!document.body.textContent.includes('Loading customers…') && !document.body.textContent.includes('Loading…')`)
const tiles = () => js(`Object.fromEntries([...document.querySelectorAll('.adm-cu-stats .adm-stat')].map((t) => [t.querySelector('.k').textContent, t.querySelector('b').textContent]))`)
const openCustomers = async () => {
  await go('/admin/customers')
  await waitFor(`document.querySelector('.adm-cu-row') || document.querySelector('.adm-notice') || document.querySelector('.adm-empty')`)
  await listSettled()
}
const search = async (text) => {
  await setField('Search', text)
  await js(`document.querySelector('.adm-cu-filters').requestSubmit()`)
  await sleep(200)
  await listSettled()
}
const openRow = async (name) => {
  await js(`[...document.querySelectorAll('.adm-cu-row')].find((r) => r.querySelector('.nm b').textContent === ${q(name)}).click()`)
  await waitFor(`document.querySelector('.adm-p-head h1')?.textContent === ${q(name)}`)
}
const openInquiry = async (id) => {
  await go(`/admin/inquiries/${id}`)
  await waitFor(`document.querySelector('#inquiry-details-heading')`)
  await waitFor(`${card} && !${card}.textContent.includes('Loading…')`)
}
// Opens a project by its address (the fake list shows only 2 per page).
const openProject = async (name) => {
  const base = await js('location.origin')
  const { id } = await fetch(`${base}/__test/project-state?${new URLSearchParams({ name })}`).then((r) => r.json())
  await go(`/admin/projects/${id}`)
  await waitFor(`document.querySelector('.adm-p-head h1')?.textContent === ${q(name)}`)
  await sleep(400)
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

  // ================= Admin: the Customers page =================
  await login(ON, 'admin@example.com')
  check('menu: Customer Management is a working page, no "Planned" tag',
    await js(`(() => { const a = [...document.querySelectorAll('a.adm-nav-link')].find((x) => x.textContent.includes('Customer Management')); return Boolean(a) && !a.textContent.includes('Planned') })()`))
  await openCustomers()
  check('menu: item is highlighted on the page', await js(`document.querySelector('a.adm-nav-link.is-active')?.textContent.includes('Customer Management')`))
  check('list: counts Active 3, Archived 1, All 4', JSON.stringify(await tiles()) === JSON.stringify({ Active: '3', Archived: '1', All: '4' }), await tiles())
  const active = await rowNames()
  check('list: active customers only by default', active.length === 3 && !active.includes('Old Sample Customer'), active)
  check('list: a row shows its contacts', (await js(`[...document.querySelectorAll('.adm-cu-row')].find((r) => r.textContent.includes('Carla Sample'))?.textContent ?? ''`)).includes('0917 555 0303'))
  await shot('customers-1440-list')

  await search('family@example.com')
  const shared = await rowNames()
  check('search: a shared email finds both customers who use it', shared.length === 2 && shared.includes('Ben Sample') && shared.includes('Carla Sample'), shared)
  await search('+63 917 555 0303')
  check('search: a phone written another way still matches', JSON.stringify(await rowNames()) === JSON.stringify(['Carla Sample']), await rowNames())
  await search('no such customer')
  check('search: no match explains itself', await has('No customer matches this search.'))
  await clickButton('Clear')
  await sleep(200)
  await listSettled()
  await js(`[...document.querySelectorAll('.adm-cu-stats .adm-stat')].find((t) => t.querySelector('.k').textContent === 'Archived').click()`)
  await sleep(200)
  await listSettled()
  check('filter: Archived shows the archived customer with its tag', JSON.stringify(await rowNames()) === JSON.stringify(['Old Sample Customer']) && (await has('Archived')))

  // ---- New customer ----
  await clickButton('New customer')
  await waitFor(`location.pathname === '/admin/customers/new' && document.querySelector('.adm-cu-form')`)
  await clickButton('Create customer')
  await sleep(150)
  check('new: a name is required', await js(`document.querySelector('#customer-name')?.getAttribute('aria-invalid') === 'true'`))
  // A wrong contact below an empty row: the message stays on its own row.
  await clickButton('Add contact')
  await clickButton('Add contact')
  await setAria('Contact 2', 'not-an-email')
  await clickButton('Create customer')
  await sleep(150)
  check('new: a contact error is shown on its own row (an empty row above it)', await js(`(() => { const rows = document.querySelectorAll('.adm-cu-crow'); return rows.length === 2 && !rows[0].querySelector('.adm-field-error') && rows[1].querySelector('.adm-field-error')?.textContent === 'Enter a valid email address.' })()`))
  await js(`document.querySelector('[aria-label="Remove contact 2"]').click()`)
  await js(`document.querySelector('[aria-label="Remove contact 1"]').click()`)
  await sleep(100)
  await setField('Name', 'Eva Sample')
  await setField('Company', 'Sample Company')
  await clickButton('Add contact')
  await setAria('Contact 1', 'eva.sample@example.com')
  await clickButton('Add contact')
  await setAria('Contact 2', 'EVA.Sample@Example.com')
  await clickButton('Create customer')
  await sleep(150)
  check('new: the same email twice (other case) is refused', await has('This contact is listed twice.'))
  await setValue(`document.querySelector('[aria-label="Contact 2 kind"]')`, 'phone')
  await setAria('Contact 2', '0917 555 0505')
  await setAria('Contact 2 label', 'Mobile')
  await setField('Private notes', 'Prefers calls after lunch.\nSample note.')
  await clickButton('Create customer')
  await waitFor(`document.querySelector('.adm-p-head h1')?.textContent === 'Eva Sample'`)
  check('new: saved and the profile opens with a notice', await has('Customer created.'))
  check('profile: contacts, labels and private notes are shown', (await has('eva.sample@example.com')) && (await has('0917 555 0505')) && (await has('Mobile')) && (await has('Prefers calls after lunch.')) && (await has('Staff only')))

  // ---- Contacts on the profile ----
  await setValue(`document.querySelector('[aria-label="New contact kind"]')`, 'phone')
  await setAria('New contact', '+63 917 555 0505')
  await clickButton('Add')
  await waitText('This customer already has that contact.')
  check('contacts: the same phone written another way is refused (one customer)', await has('This customer already has that contact.'))
  await setValue(`document.querySelector('[aria-label="New contact kind"]')`, 'email')
  await setAria('New contact', 'family@example.com')
  await setAria('New contact label', 'Shared')
  await clickButton('Add')
  await waitText('Contact added.')
  check('contacts: an email another customer uses is allowed', (await has('Contact added.')) && (await has('family@example.com')))
  await clickInItem('.adm-cu-contact', 'family@example.com', 'Edit')
  await setValue(`document.querySelector('.adm-cu-contact.is-editing [aria-label="Label"]')`, 'Family email')
  await clickInItem('.adm-cu-contact.is-editing', '', 'Save')
  await waitText('Contact saved.')
  check('contacts: a label can be edited', await has('Family email'))
  await clickInItem('.adm-cu-contact', 'family@example.com', 'Remove')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('contacts: removing asks first and says inquiries keep their details', (await js(`document.querySelector('dialog[open]').textContent`)).includes('Inquiries keep their own email and phone'))
  await clickDialog('Remove contact')
  await waitText('Contact removed.')
  check('contacts: removed', !(await has('Family email')))

  // ---- Edit, archive, unarchive ----
  await clickButton('Edit details')
  await waitFor(`document.querySelector('.adm-cu-form')`)
  await setField('Location', 'Sample City')
  await clickButton('Save changes')
  await waitText('Changes saved.')
  check('edit: details saved', (await has('Changes saved.')) && (await has('Sample City')))
  // Someone else saves while the form is open: this form's older values
  // must not be sent over theirs.
  await clickButton('Edit details')
  await waitFor(`document.querySelector('.adm-cu-form')`)
  await setField('Location', 'Form City')
  await fetch(`${ON}/__test/customers-touch?${new URLSearchParams({ name: 'Eva Sample', location: 'Elsewhere City' })}`)
  await clickButton('Save changes')
  await waitText('Someone else changed this customer')
  check('edit conflict: the form closes and shows what is stored, nothing overwritten',
    !(await js(`Boolean(document.querySelector('.adm-cu-form'))`)) && (await has('Elsewhere City')) && !(await has('Form City')) && !(await has('Changes saved.')) &&
    (await stateOf(ON, { customer: 'Eva Sample' })).customer.location === 'Elsewhere City')
  await clickButton('Edit details')
  await waitFor(`document.querySelector('.adm-cu-form')`)
  await setField('Location', 'Sample City')
  await clickButton('Save changes')
  await waitText('Changes saved.')
  check('edit conflict: the next edit saves', (await stateOf(ON, { customer: 'Eva Sample' })).customer.location === 'Sample City' && !(await has('Someone else changed this customer')))
  await clickButton('Archive')
  await waitFor(`document.querySelector('dialog[open]')`)
  check('archive: asks first and says nothing is deleted', (await js(`document.querySelector('dialog[open]').textContent`)).includes('Nothing is deleted.'))
  await clickDialog('Archive')
  await waitText('Customer archived.')
  check('archive: tag and explanation shown', (await js(`document.querySelector('.adm-p-head').textContent`)).includes('Archived') && (await has('cannot be linked to another inquiry or project')))
  await clickButton('Unarchive')
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Unarchive')
  await waitText('Customer unarchived.')
  check('unarchive: active again', !(await js(`document.querySelector('.adm-p-head').textContent`)).includes('Archived'))
  await shot('customers-1440-profile')

  // ---- A create whose answer is lost (saved, but 503) ----
  await openCustomers()
  await clickButton('New customer')
  await waitFor(`location.pathname === '/admin/customers/new' && document.querySelector('.adm-cu-form')`)
  await setField('Name', 'Lost Answer Sample')
  const countBefore = (await stateOf(ON, {})).customers
  await fetch(`${ON}/__test/customers-lose-next-answer`)
  await clickButton('Create customer')
  await waitText('The result is unknown')
  check('unknown result: says it may have been saved; "Create customer" stays off, Cancel works',
    (await has('the customer may have been saved')) && (await buttonState('Create customer')) === 'disabled' && (await buttonState('Cancel')) === 'enabled')
  check('unknown result: the fake database saved it once', (await stateOf(ON, {})).customers === countBefore + 1)
  await clickButton('Cancel')
  await waitFor(`location.pathname === '/admin/customers'`)
  await listSettled()
  // The list keeps its filter (Archived, from above); the new one is active.
  await js(`[...document.querySelectorAll('.adm-cu-stats .adm-stat')].find((t) => t.querySelector('.k').textContent === 'Active').click()`)
  await sleep(200)
  await listSettled()
  check('unknown result: Cancel shows the list with the saved customer', (await rowNames()).includes('Lost Answer Sample'), await rowNames())

  // ================= Admin: the customer card on an inquiry =================
  await openInquiry(INQ.ana)
  let text = await cardText()
  check('inquiry: nothing linked automatically; the match is only suggested',
    text.includes('No customer is linked to this inquiry.') && text.includes('Possible matches') && text.includes('Ana Sample') && text.includes('Same email'))
  check('inquiry: the database state agrees (no link)', (await stateOf(ON, { inquiry: INQ.ana })).inquiry.customer_id === null)
  await clickInItem('.adm-cu-pick', 'Ana Sample', 'Link')
  await waitText('Link this inquiry to Ana Sample?')
  text = await cardText()
  check('link: confirm step offers only the contact the customer does not have (the phone)', text.includes('0917 555 0101') && !text.includes("inquiry's email"))
  await js(`document.querySelector('.adm-cu-check input').click()`)
  await clickButton('Confirm link')
  await waitText('Linked to Ana Sample.')
  let state = await stateOf(ON, { inquiry: INQ.ana, customer: 'Ana Sample' })
  check('link: saved, and the phone added as a new contact', (await has('Added as contact: phone.')) && state.inquiry.customer_id === state.customer.id && state.customer.contacts.some((c) => c.value === '0917 555 0101' && c.label === 'From inquiry'))
  check('link: the inquiry keeps its own name, email and phone', state.inquiry.name === 'Ana Sample' && state.inquiry.email === 'ana.sample@example.com' && state.inquiry.phone === '0917 555 0101')
  check('link: the card shows the customer with a link to the profile', await js(`Boolean(document.querySelector('.adm-cu-linked a[href^="/admin/customers/"]'))`))
  await shot('customers-1440-inquiry-linked')

  // ---- Create project from inquiry ----
  await clickButton('Create project from inquiry')
  await waitFor(`document.querySelector('#inq-project-name')`)
  check('project from inquiry: name taken from the subject', (await js(`document.querySelector('#inq-project-name').value`)) === 'Sample kitchen inquiry')
  await clickButton('Create project')
  await sleep(150)
  check('project from inquiry: a type is required', await has('Give the project a name and a type.'))
  await setField('Type', 'renovation')
  await clickButton('Create project')
  await waitFor(`location.pathname.startsWith('/admin/projects/') && document.querySelector('.adm-p-head h1')?.textContent === 'Sample kitchen inquiry'`)
  await waitFor(`${card} && ${card}.textContent.includes('From inquiry') && !${card}.textContent.includes('Loading…')`)
  text = await cardText()
  check('project from inquiry: the project opens with its customer and inquiry', text.includes('Ana Sample') && text.includes('Sample kitchen inquiry'))
  check('project from inquiry: it starts as Planning', (await js(`document.querySelector('.adm-p-head').textContent`)).includes('Planning'))
  await shot('customers-1440-project-card')

  // ---- Unlink ----
  await openInquiry(INQ.ana)
  check('inquiry: the project made from it is listed', (await cardText()).includes('Projects from this inquiry') && (await cardText()).includes('Sample kitchen inquiry'))
  await clickButton('Unlink', `document.querySelector('.adm-cu-card')`)
  await waitFor(`document.querySelector('dialog[open]')`)
  await clickDialog('Unlink')
  await waitText('Customer unlinked.')
  state = await stateOf(ON, { inquiry: INQ.ana, customer: 'Ana Sample' })
  check('unlink: the link is gone; the customer and its contacts stay', state.inquiry.customer_id === null && state.customer !== null && state.customer.contacts.length === 2)
  check('history: link and unlink recorded with who did it',
    state.customer.activity.some((a) => a.action === 'inquiry_linked' && a.actor_name === 'Sample Admin') && state.customer.activity.some((a) => a.action === 'inquiry_unlinked') &&
    state.customer.activity.some((a) => a.action === 'project_linked'))

  // ---- Shared email: two suggestions, then a new customer from the inquiry ----
  await openInquiry(INQ.ben)
  text = await cardText()
  check('shared email: both customers who use it are suggested, none linked', text.includes('Ben Sample') && text.includes('Carla Sample') && text.includes('No customer is linked'))
  const before = (await stateOf(ON, {})).customers
  await clickButton('Create customer from this inquiry')
  await waitFor(`document.querySelector('.adm-cu-card .adm-cu-form')`)
  check('create from inquiry: name and contacts filled in from the inquiry', (await js(`document.querySelector('#customer-name').value`)) === 'Ben Sample' &&
    (await js(`document.querySelector('[aria-label="Contact 1"]').value`)) === 'family@example.com' && (await js(`document.querySelector('[aria-label="Contact 2"]').value`)) === '+63 917 555 0202')
  await clickButton('Create and link')
  await waitText('created and linked')
  state = await stateOf(ON, { inquiry: INQ.ben })
  check('create from inquiry: a new customer (shared email allowed) linked to the inquiry', (await stateOf(ON, {})).customers === before + 1 && state.inquiry.customer_id !== null)
  check('create from inquiry: the inquiry itself is unchanged', state.inquiry.email === 'family@example.com' && state.inquiry.phone === '+63 917 555 0202')

  // ---- Archived suggestion; manual search ----
  await openInquiry(INQ.dina)
  check('archived match: shown but cannot be linked', (await itemButtonState('.adm-cu-pick', 'Old Sample Customer', 'Archived')) === 'disabled')
  await setField('Find a customer', 'Carla')
  await js(`document.querySelector('.adm-cu-search').requestSubmit()`)
  await waitFor(`[...document.querySelectorAll('.adm-cu-pick')].some((li) => li.textContent.includes('Carla Sample'))`)
  await clickInItem('.adm-cu-pick', 'Carla Sample', 'Link')
  await waitText('Link this inquiry to Carla Sample?')
  await clickButton('Confirm link')
  await waitText('Linked to Carla Sample.')
  check('manual search: linked to the chosen customer', (await stateOf(ON, { inquiry: INQ.dina, customer: 'Carla Sample' })).inquiry.customer_id === (await stateOf(ON, { customer: 'Carla Sample' })).customer.id)

  // ---- Project card: link an existing project ----
  await openProject('Sample office fit-out')
  check('project card: nothing linked yet', (await cardText()).includes('None'))
  await clickButton('Link a customer', `document.querySelector('.adm-cu-card')`)
  await setAria('Find a customer', 'Carla')
  await js(`document.querySelector('.adm-cu-card .adm-cu-search').requestSubmit()`)
  await waitFor(`[...document.querySelectorAll('.adm-cu-card .adm-cu-pick')].some((li) => li.textContent.includes('Carla Sample'))`)
  await clickInItem('.adm-cu-card .adm-cu-pick', 'Carla Sample', 'Choose')
  await waitFor(`[...document.querySelectorAll('.adm-cu-card select option')].some((o) => o.textContent.includes('Sample renovation inquiry'))`)
  check('project card: only the chosen customer\'s inquiries are offered', await js(`[...document.querySelectorAll('.adm-cu-card select option')].map((o) => o.textContent).join('|') === 'None|Sample renovation inquiry · Dina Sample'`))
  await setField('From inquiry', INQ.dina)
  await clickButton('Save', `document.querySelector('.adm-cu-card')`)
  await waitText('Saved.')
  text = await cardText()
  check('project card: customer and inquiry saved', text.includes('Carla Sample') && text.includes('Sample renovation inquiry'))
  await openCustomers()
  await openRow('Carla Sample')
  check('profile: the customer\'s inquiries and projects are listed', (await has('Sample renovation inquiry')) && (await has('Sample office fit-out')))
  check('profile: history names the project and the inquiry', (await js(`document.querySelector('.adm-cu-history').textContent`)).includes('Project linked: Sample office fit-out'))

  // ---- A project create whose answer is lost (saved, but 503) ----
  await openInquiry(INQ.ben)
  await clickButton('Create project from inquiry')
  await waitFor(`document.querySelector('#inq-project-name')`)
  await setField('Type', 'renovation')
  await fetch(`${ON}/__test/customers-lose-next-answer`)
  await clickButton('Create project')
  await waitText('The result is unknown')
  check('project unknown result: says it may have been saved; "Create project" stays off',
    (await has('the project may have been saved')) && (await buttonState('Create project')) === 'disabled')
  await clickButton('Cancel', card)
  await waitFor(`${card} && ${card}.textContent.includes('Sample closet inquiry') && !${card}.textContent.includes('Loading…')`)
  check('project unknown result: Cancel reloads the card, which lists the project once',
    (await js(`[...document.querySelectorAll('.adm-cu-projects .adm-cu-pick')].filter((li) => li.textContent.includes('Sample closet inquiry')).length`)) === 1)

  // ---- Phone width ----
  await phone()
  await openCustomers()
  check('phone: list fits, no sideways scrolling', await noOverflow())
  await shot('customers-390-list')
  await openRow('Carla Sample')
  check('phone: profile fits', await noOverflow())
  await shot('customers-390-profile')
  await openInquiry(INQ.ana)
  check('phone: inquiry page with the card fits', await noOverflow())
  await js(`document.querySelector('.adm-cu-card').scrollIntoView()`)
  await shot('customers-390-inquiry')
  await desktop()

  // ================= Staff with inquiry access, no project access =================
  await login(ON, 'inquiries@example.com')
  check('inquiry staff: Customer Management is in the menu', await menuHas('Customer Management'))
  await openCustomers()
  check('inquiry staff: sees the customer list', (await rowNames()).length >= 3)
  await openInquiry(INQ.ana)
  check('inquiry staff: card shown, but no "Create project from inquiry"', (await cardText()).includes('Possible matches') && (await buttonState('Create project from inquiry')) === 'missing')
  await openProject('Sample kitchen inquiry')
  await waitFor(`${card}`)
  check('inquiry staff: sees a project\'s customer, cannot change it', (await cardText()).includes('Ana Sample') && (await buttonState('Change', `document.querySelector('.adm-cu-card')`)) === 'missing')

  // ================= Project-only staff =================
  await login(ON, 'staff@example.com')
  check('project-only staff: no Customer Management in the menu', !(await menuHas('Customer Management')))
  await go('/admin/customers')
  await waitText('No customer access.')
  check('project-only staff: the page says no access and shows no customer', (await has('No customer access.')) && !(await js(`Boolean(document.querySelector('.adm-cu-row, .adm-cu-stats'))`)))
  await openProject('Sample kitchen inquiry')
  await sleep(600)
  check('project-only staff: the project page has no customer card', !(await js(`Boolean(${card})`)) && !(await has('Ana Sample')))
  const projectId = await js('location.pathname.split("/").pop()')
  const refused = await js(`(async () => {
    const login = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'staff@example.com', password: 'x' }) }).then((r) => r.json())
    const headers = { Authorization: 'Bearer ' + login.access_token }
    const paths = ['/api/admin/customers', '/api/admin/customers/summary', '/api/admin/customers/pick?q=Ana', '/api/admin/customers/inquiry/${INQ.ana}', '/api/admin/customers/project/${projectId}']
    const statuses = await Promise.all(paths.map((u) => fetch(u, { headers }).then((r) => r.status)))
    const write = await fetch('/api/admin/customers/project/${projectId}', { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: null, source_inquiry_id: null, expected_updated_at: null }) }).then((r) => r.status)
    const access = await fetch('/api/admin/customers/access', { headers }).then((r) => r.json())
    return { statuses, write, access: access.data }
  })()`)
  check('project-only staff: every customer address answers 403 (also through a project)', refused.statuses.every((s) => s === 403) && refused.write === 403, refused)
  check('project-only staff: the access answer says no customer access', refused.access?.can_manage === false && refused.access?.can_edit_projects === false, refused.access)

  // ================= Signed out =================
  const anonymous = await js(`Promise.all(['/api/admin/customers', '/api/admin/customers/access', '/api/admin/customers/inquiry/${INQ.ana}'].map((u) => fetch(u).then((r) => r.status)))`)
  check('signed out: every customer address answers 401', anonymous.every((s) => s === 401), anonymous)
  const publicText = await js(`Promise.all(['/api/website/content', '/api/website/projects'].map((u) => fetch(u).then((r) => r.text()))).then((t) => t.join(' '))`)
  check('public answers (fake API) hold no customer names', !/Ana Sample|Carla Sample|Eva Sample|family@example/.test(publicText))

  // ================= Customers switched off =================
  await login(OFF, 'admin@example.com')
  await go('/admin/customers')
  await waitText('not switched on yet')
  check('off: the page says it is not switched on; no list', (await has('Customer management is not switched on yet.')) && !(await js(`Boolean(document.querySelector('.adm-cu-row, .adm-cu-stats'))`)))
  await go(`/admin/inquiries/${INQ.ana}`)
  await waitFor(`document.querySelector('#inquiry-details-heading')`)
  await sleep(600)
  check('off: the inquiry page works and shows no customer card', !(await js(`Boolean(${card})`)) && (await has('Sample kitchen inquiry')))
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
