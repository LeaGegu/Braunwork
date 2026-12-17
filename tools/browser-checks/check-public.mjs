// W1 Frontend Step 1 check: serves the built site (dist) with a FAKE
// /api/website/content in three modes and reads the rendered Contact and
// Footer text in headless Edge. No real backend or database. Its servers bind
// to 127.0.0.1 only.
// Usage: node tools/browser-checks/check-public.mjs [distDir] [outDir]
// (normally started by run.mjs; defaults: <repo>/dist and .out/public).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { LOCAL_HOST, OUT_DIR, PORTS, REPO_ROOT, browserArgs, browserPath, profileDir } from './config.mjs'

const DIST = path.resolve(process.argv[2] ?? path.join(REPO_ROOT, 'dist'))
const OUT = path.resolve(process.argv[3] ?? path.join(OUT_DIR, 'public'))
fs.mkdirSync(OUT, { recursive: true })
const DEBUG_PORT = PORTS.debugPublic
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const published = {
  contact: {
    email: 'hello@example.com',
    phone_e164: '+639171234567',
    instagram_handle: 'example.studio',
    location: 'Makati City, Metro Manila, Philippines',
  },
  footer: { company_name: 'Example Company', service_labels: ['Kitchens', 'Closets', 'Vanities'] },
}
const submitted = []
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }

function startServer(mode) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    // The contact form's submit (fake: accepted, nothing stored or sent).
    if (url.pathname === '/api/inquiries' && req.method === 'POST') {
      let body = ''
      req.on('data', (chunk) => { body += chunk })
      req.on('end', () => {
        let ok
        try { const b = JSON.parse(body); ok = Boolean(typeof b.submission_id === 'string' && b.name && b.email && b.message) } catch { ok = false }
        submitted.push(ok)
        res.writeHead(ok ? 201 : 400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(ok ? { success: true } : { success: false, message: 'Invalid.' }))
      })
      return undefined
    }
    if (url.pathname === '/api/website/content') {
      if (mode === 'none') { res.writeHead(404); return res.end() }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ success: true, data: mode === 'off' ? null : published }))
    }
    let file = path.join(DIST, decodeURIComponent(url.pathname))
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' })
    fs.createReadStream(file).pipe(res)
  })
  return new Promise((resolve) => server.listen(0, LOCAL_HOST, () => resolve(server)))
}

const edge = spawn(browserPath(), browserArgs(DEBUG_PORT, profileDir('public')), { stdio: 'ignore' })

async function getJson(url) {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(url); if (r.ok) return await r.json() } catch { /* not ready yet */ } await sleep(250) }
  throw new Error('DevTools endpoint did not respond')
}

let ws; let nextId = 1; const pending = new Map(); const problems = []
const send = (method, params = {}) => { const id = nextId++; ws.send(JSON.stringify({ id, method, params })); return new Promise((resolve, reject) => pending.set(id, { resolve, reject })) }
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value

const results = {}
try {
  await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`)
  const page = (await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).find((t) => t.type === 'page')
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result) }
    if (msg.method === 'Runtime.exceptionThrown') problems.push(`exception: ${msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text}`)
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') problems.push(`console error: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200)}`)
  }
  await send('Page.enable'); await send('Runtime.enable')

  for (const [mode, width] of [['none', 1440], ['off', 1440], ['published', 1440], ['none', 390]]) {
    const server = await startServer(mode)
    const { port } = server.address()
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 })
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/` })
    await sleep(2500)
    const data = await evaluate(`(() => {
      const t = (el) => el ? el.innerText.replace(/\\s+/g, ' ').trim() : null
      const links = (sel) => [...document.querySelectorAll(sel + ' a')].map((a) => a.getAttribute('href'))
      return {
        contactList: t(document.querySelector('.bw-c-list')),
        contactLinks: links('.bw-c-list'),
        footerGrid: t(document.querySelector('.bw-f-grid')),
        footerLinks: links('.bw-f-grid').filter((h) => !h.startsWith('#')),
        footerBase: t(document.querySelector('.bw-f-base')),
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })()`)
    results[`${mode}-${width}`] = data
    // Screenshot of the footer and the contact details.
    for (const [name, sel] of [['footer', '.bw-footer'], ['contact', '.bw-c-list']]) {
      const box = await evaluate(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height } })()`)
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...box, scale: 1 } })
      fs.writeFileSync(path.join(OUT, `${mode}-${width}-${name}.png`), Buffer.from(shot.data, 'base64'))
    }
    server.close()
  }

  // The contact form: after a successful submit an "Inquiry sent" window
  // opens over the page, names the visitor and their address, takes the
  // focus, and closes with "Done" (focus back on the status line).
  for (const width of [1440, 390]) {
    const server = await startServer('none')
    const { port } = server.address()
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 })
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/` })
    await sleep(2500)
    await evaluate(`(() => {
      const set = (sel, value) => { const el = document.querySelector(sel); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) }
      set('input[name=name]', 'Maria Santos')
      set('input[name=email]', 'maria.santos@example.test')
      set('input[name=phone]', '09171234567')
      set('select[name=category]', 'Modular Kitchen')
      set('input[name=subject]', 'Kitchen renovation')
      set('textarea[name=message]', 'We would like a new kitchen.')
      document.querySelector('.bw-sent') && document.querySelector('input[name=name]').closest('form').querySelector('button[type=submit]').click()
    })()`)
    await sleep(1500)
    const opened = await evaluate(`(() => { const d = document.querySelector('.bw-sent'); return { open: Boolean(d?.open), modal: Boolean(d?.matches(':modal')), text: d?.innerText.replace(/\\s+/g, ' ').trim() ?? '', focus: document.activeElement?.textContent?.trim() ?? '', overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth, box: (() => { const r = d.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom } })(), vw: innerWidth, vh: innerHeight } })()`)
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(OUT, `contact-sent-${width}.png`), Buffer.from(shot.data, 'base64'))
    await evaluate(`[...document.querySelectorAll('.bw-sent button')].find((b) => b.textContent.trim() === 'Done')?.click()`)
    await sleep(600)
    const closed = await evaluate(`({ open: Boolean(document.querySelector('.bw-sent')?.open), focusIsStatus: document.activeElement?.classList.contains('bw-alert-success') ?? false, status: document.querySelector('.bw-alert-success')?.innerText.trim() ?? '', name: document.querySelector('input[name=name]').value })`)
    results[`sent-${width}`] = { opened, closed }
    server.close()
  }
} catch (error) {
  problems.push(`check: ${error.message}`)
} finally {
  // Ask the browser to close itself first: stopping the launcher alone
  // leaves its helper processes running.
  try { await Promise.race([send('Browser.close'), sleep(2000)]) } catch { /* not connected */ }
  try { ws?.close() } catch { /* already closed */ }
  edge.kill()
}
console.log(JSON.stringify({ results, problems }, null, 2))

// Verdict: the same expectations that were checked by eye on 2026-11-30.
const builtIn = {
  contact: 'EMAIL braunworkbuilderscorp@gmail.com PHONE +63 905 452 8100 INSTAGRAM @braunwork.h LOCATION Dasmariñas City, Cavite, Philippines',
  base: '© 2026 BRAUNWORK BUILDERS CORPORATION DASMARIÑAS CITY · CAVITE · PHILIPPINES BACK TO TOP',
}
const verdicts = []
const expect = (name, ok) => verdicts.push({ name, ok: Boolean(ok) })
for (const key of ['none-1440', 'off-1440', 'none-390']) {
  const r = results[key]
  expect(`${key}: built-in Contact details`, r?.contactList === builtIn.contact)
  expect(`${key}: footer bottom line from the Contact location`,
    r?.footerBase?.replace(/© \d{4}/, '© 2026') === builtIn.base)
  expect(`${key}: links built from plain values`, JSON.stringify(r?.contactLinks) ===
    JSON.stringify(['mailto:braunworkbuilderscorp@gmail.com', 'tel:+639054528100', 'https://www.instagram.com/braunwork.h/']))
  expect(`${key}: no horizontal overflow`, r && !r.overflowX)
}
const pub = results['published-1440']
expect('published: Contact shows published values', pub?.contactList?.includes('hello@example.com') &&
  pub.contactList.includes('+63 917 123 4567') && pub.contactList.includes('Makati City, Metro Manila, Philippines'))
expect('published: Footer services and company name', pub?.footerGrid?.includes('Kitchens') &&
  pub.footerBase?.includes('EXAMPLE COMPANY') && pub.footerBase.includes('MAKATI CITY · METRO MANILA · PHILIPPINES'))
for (const width of [1440, 390]) {
  const r = results[`sent-${width}`]
  expect(`${width}: contact form sent once`, submitted.filter(Boolean).length >= (width === 1440 ? 1 : 2))
  expect(`${width}: "Inquiry sent" window opens over the page`, r?.opened.open && r.opened.modal)
  expect(`${width}: it thanks the visitor and names their address`, /inquiry sent/i.test(r?.opened.text) && /thank you, maria\./i.test(r.opened.text) && r.opened.text.includes('maria.santos@example.test'))
  expect(`${width}: the window fits the screen and takes the focus`, r && r.opened.box.left >= 0 && r.opened.box.right <= r.opened.vw && r.opened.box.top >= 0 && r.opened.box.bottom <= r.opened.vh && r.opened.focus === 'Done' && !r.opened.overflowX)
  expect(`${width}: "Done" closes it, focus on the status line, form emptied`, r && !r.closed.open && r.closed.focusIsStatus && r.closed.status.startsWith('Thank you. Your inquiry has been sent.') && r.closed.name === '')
}
expect('no page errors', problems.length === 0)
const failed = verdicts.filter((v) => !v.ok)
console.log(verdicts.map((v) => `${v.ok ? 'PASS' : 'FAIL'} ${v.name}`).join('\n'))
console.log(`\n${verdicts.length - failed.length}/${verdicts.length} passed; problems: ${problems.length ? '\n' + problems.join('\n') : 'none'}`)
process.exitCode = failed.length ? 1 : 0
