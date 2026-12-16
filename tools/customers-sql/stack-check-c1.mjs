// Puts the REAL Customers backend code in front of the throwaway database:
//
//   node tools/customers-sql/stack-check-c1.mjs
//
// HTTP request -> the real routes (backend/routes/customers.js, and for the
// regression checks backend/routes/inquiries.js and projects.js, with the
// real sign-in middleware) -> the real stores -> supabase-js -> PostgREST ->
// PostgreSQL with the Customers script applied. That is the path the backend
// uses against Supabase, with each person's own token.
//
// Needs the bw-rehearsal-db container with Customers applied
// (tools/customers-sql/rehearse-c1.mjs leaves it so). It starts one more
// throwaway container, bw-rehearsal-rest (the cached PostgREST image, no
// download), published on 127.0.0.1 only on a random port, and removes it
// at the end. Fake data only; random secrets kept in this process's memory
// and never printed. Never the local Supabase stack, never the shared
// database, and no .env. "Who is this token?" is a stand-in for Supabase
// Auth (the token's signature is checked with PostgREST's secret);
// everything after that is the real code and the real database.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCustomersRouter } from '../../backend/routes/customers.js'
import { createInquiriesRouter } from '../../backend/routes/inquiries.js'
import { createProjectsRouter } from '../../backend/routes/projects.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')

const DB = 'bw-rehearsal-db'
const REST = 'bw-rehearsal-rest'
const REST_IMAGE = 'public.ecr.aws/supabase/postgrest:v16.6'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const INQ = '22222222-2222-4222-8222-222222222222'
const VIEWER = '44444444-4444-4444-8444-444444444444'
const INACTIVE = '55555555-5555-4555-8555-555555555555'
const PROJONLY = '66666666-6666-4666-8666-666666666666'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 700) }) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const docker = (args, { input, env } = {}) => {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', windowsHide: true, env: { ...process.env, ...env } })
  return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const sql = (text, user = 'postgres') => docker(['exec', '-i', DB, 'psql', '-U', user, '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], { input: text })
const b64 = (value) => Buffer.from(value).toString('base64url')
const sign = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('base64url')
function mint(secret, claims) {
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = b64(JSON.stringify({ iss: 'rehearsal', exp: Math.floor(Date.now() / 1000) + 3600, ...claims }))
  return `${head}.${body}.${sign(secret, `${head}.${body}`)}`
}
function whoIs(secret, token) {
  const [head, body, signature, ...rest] = String(token).split('.')
  if (!head || !body || !signature || rest.length > 0) return null
  const expected = Buffer.from(sign(secret, `${head}.${body}`))
  const given = Buffer.from(signature)
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null
  try {
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    return claims.role === 'authenticated' && typeof claims.sub === 'string' && claims.exp > Date.now() / 1000 ? { id: claims.sub } : null
  } catch {
    return null
  }
}

async function main() {
  const state = sql(`SELECT concat_ws('/', to_regclass('public.customers') IS NOT NULL,
    (SELECT count(*) FROM public.customers), (SELECT count(*) FROM public.staff_profiles WHERE id IN ('${ADMIN}', '${INQ}', '${VIEWER}', '${INACTIVE}', '${PROJONLY}')));`)
  if (state.status !== 0 || state.out !== 't/0/5') throw new Error(`${DB} must be running with Customers applied and empty, as rehearse-c1.mjs leaves it (found: ${state.out || state.err})`)
  if (docker(['image', 'inspect', REST_IMAGE]).status !== 0) throw new Error(`${REST_IMAGE} is not cached locally (no download is allowed)`)
  // Staff 2222 manages inquiries and is NOT a project editor at the start; 6666 is a project editor only.
  const prep = sql(`DELETE FROM public.project_editors WHERE staff_id = '${INQ}';
    UPDATE public.staff_profiles SET can_manage_inquiries = true, is_active = true WHERE id = '${INQ}';`)
  if (prep.status !== 0) throw new Error(`could not prepare the fake staff: ${prep.err}`)

  const password = crypto.randomBytes(24).toString('hex')
  const secret = crypto.randomBytes(48).toString('hex')
  if (sql(`ALTER ROLE authenticator PASSWORD '${password}';`, 'supabase_admin').status !== 0) throw new Error('could not prepare the API login role of the throwaway database')

  docker(['rm', '-f', REST])
  const run = docker(['run', '-d', '--name', REST, '--pull', 'never', '-p', '127.0.0.1::3000',
    '-e', 'PGRST_DB_URI', '-e', 'PGRST_JWT_SECRET', '-e', 'PGRST_DB_SCHEMAS=public', '-e', 'PGRST_DB_ANON_ROLE=anon', REST_IMAGE], {
    env: { PGRST_DB_URI: `postgres://authenticator:${password}@${DB}:5432/postgres`, PGRST_JWT_SECRET: secret },
  })
  if (run.status !== 0) throw new Error(`PostgREST container did not start: ${run.err}`)
  try {
    const connect = docker(['network', 'connect', 'bw-rehearsal-net', REST])
    if (connect.status !== 0) throw new Error(`could not attach PostgREST to the rehearsal network: ${connect.err}`)
    const binding = docker(['port', REST, '3000/tcp']).out.split('\n').filter(Boolean)
    check('PostgREST is published on 127.0.0.1 only', binding.length === 1 && binding[0].startsWith('127.0.0.1:'), binding.join(','))
    const restUrl = `http://127.0.0.1:${Number(binding[0]?.split(':')[1])}`
    const rewrite = (input, init) => fetch(String(input).replace(`${restUrl}/rest/v1/`, `${restUrl}/`), init)
    const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    const anonKey = mint(secret, { role: 'anon' })
    const personClient = (accessToken) => createClient(restUrl, anonKey, { global: { headers: { Authorization: `Bearer ${accessToken}` }, fetch: rewrite }, auth })
    const serviceClient = createClient(restUrl, mint(secret, { role: 'service_role' }), { global: { fetch: rewrite }, auth })
    const anonClient = createClient(restUrl, anonKey, { global: { fetch: rewrite }, auth })

    let ready = false
    for (let i = 0; i < 60 && !ready; i++) {
      const probe = await serviceClient.from('staff_profiles').select('id').limit(1)
      ready = !probe.error
      if (!ready) await sleep(500)
    }
    check('PostgREST answers', ready)
    if (!ready) return

    const logged = []
    const logger = { error: (...parts) => logged.push(parts), warn() {}, info() {}, log() {} }
    const app = express()
    app.locals.supabase = { auth: { async getUser(token) { const user = whoIs(secret, token); return user ? { data: { user }, error: null } : { data: { user: null }, error: { status: 401 } } } } }
    app.locals.createAuthenticatedSupabaseClient = personClient
    app.use('/api/admin/customers', createCustomersRouter({ enabled: true, projectsEnabled: true, logger }))
    app.use('/api/admin/projects', createProjectsRouter({ enabled: true, logger }))
    app.use('/api/admin/inquiries', createInquiriesRouter({ logger, storageClient: null, replyService: null }))
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
    const base = `http://127.0.0.1:${server.address().port}`
    const tokens = Object.fromEntries(Object.entries({ admin: ADMIN, inq: INQ, viewer: VIEWER, inactive: INACTIVE, projonly: PROJONLY, stranger: crypto.randomUUID() })
      .map(([name, sub]) => [name, mint(secret, { role: 'authenticated', sub })]))
    async function api(who, method, address, json) {
      const headers = {}
      if (who) headers.Authorization = `Bearer ${tokens[who]}`
      if (json !== undefined) headers['Content-Type'] = 'application/json'
      const response = await fetch(`${base}/api/admin${address}`, { method, headers, body: json !== undefined ? JSON.stringify(json) : undefined })
      const payload = (response.headers.get('content-type') ?? '').includes('application/json') ? await response.json() : null
      return { status: response.status, payload, data: payload?.data }
    }
    const C = '/customers'
    const submit = async (name, email, phone) => {
      const { data, error } = await serviceClient.rpc('submit_public_inquiry_idempotent', {
        p_submission_id: crypto.randomUUID(), p_name: name, p_email: email, p_phone: phone, p_category: 'Renovation', p_subject: `Inquiry from ${name}`, p_message: 'A fake message.' })
      if (error) throw new Error(`could not submit a fake inquiry: ${error.code}`)
      return data[0].submitted_inquiry_id
    }
    try {
      const inqA = await submit('Ana Santos', 'ana@example.test', '0917 123 4567')
      const inqB = await submit('Ana S.', 'Ana@Example.TEST', '+63 917 123 4567')
      const inqC = await submit('Carla Reyes', 'carla@example.test', '(02) 8123 4567')

      // ---- Who gets in ----
      const noToken = await Promise.all([api(null, 'GET', C), api(null, 'GET', `${C}/access`), api(null, 'GET', `${C}/inquiry/${inqA}`)])
      check('no token: 401', noToken.every((r) => r.status === 401), noToken.map((r) => r.status).join())
      check('a signed-in account without a staff profile, and a deactivated staff member: 403', (await api('stranger', 'GET', C)).status === 403 && (await api('inactive', 'GET', C)).status === 403)
      const access = Object.fromEntries(await Promise.all(['admin', 'inq', 'viewer', 'projonly'].map(async (who) => [who, (await api(who, 'GET', `${C}/access`)).data])))
      check('access: administrator manages customers and projects; staff with inquiry access manage customers; project-only staff and staff with neither do not',
        access.admin.can_manage && access.admin.can_edit_projects && access.inq.can_manage && !access.inq.can_edit_projects
        && !access.projonly.can_manage && !access.projonly.can_edit_projects && !access.viewer.can_manage, JSON.stringify(access))
      const projonlyAll = await Promise.all([api('projonly', 'GET', C), api('projonly', 'GET', `${C}/inquiry/${inqA}`), api('projonly', 'GET', `${C}/pick?q=a`),
        api('projonly', 'POST', C, { customer: { name: 'X' } })])
      check('project-only staff: every customer route answers 403', projonlyAll.every((r) => r.status === 403), projonlyAll.map((r) => r.status).join())

      // ---- Customers ----
      const created = await api('admin', 'POST', C, { customer: { name: 'Ana Santos', company: 'Santos Family', location: 'Imus, Cavite', notes: 'Prefers calls.\nAfter 5 pm.' },
        contacts: [{ kind: 'email', value: 'ana@example.test', label: 'Personal' }, { kind: 'phone', value: '0917 123 4567', label: '' }] })
      const ana = created.data?.id
      check('administrator: creates a customer with two contacts (201); the answer holds the stored customer', created.status === 201 && created.data.contacts.length === 2 && created.data.notes === 'Prefers calls.\nAfter 5 pm.', JSON.stringify(created.payload))
      const ben = (await api('inq', 'POST', C, { customer: { name: 'Ben Cruz' }, contacts: [{ kind: 'email', value: 'ANA@example.test', label: 'Spouse' }] })).data?.id
      check('staff with inquiry access: creates a second customer who shares the same email (allowed)', Boolean(ben))
      const searches = {
        name: await api('inq', 'GET', `${C}?q=santos`), email: await api('inq', 'GET', `${C}?q=ana%40example`), phone: await api('inq', 'GET', `${C}?q=%2B63%20917%20123`),
        none: await api('inq', 'GET', `${C}?q=zzz`), wild: await api('inq', 'GET', `${C}?q=%25`),
      }
      check('search: by name, by part of an email (both customers who share it), by a phone written another way; a % finds nothing by accident',
        searches.name.data.items.map((x) => x.id).join() === ana && searches.email.data.total === 2 && searches.phone.data.items.map((x) => x.id).join() === ana
        && searches.none.data.total === 0 && searches.wild.data.total === 0, JSON.stringify(Object.fromEntries(Object.entries(searches).map(([k, v]) => [k, v.data?.total ?? v.status]))))
      const dup = await api('inq', 'POST', `${C}/${ana}/contacts`, { kind: 'phone', value: '+63 (917) 123-4567' })
      check('the same phone in another format on the same customer: 409 CONTACT_EXISTS', dup.status === 409 && dup.payload.code === 'CONTACT_EXISTS', JSON.stringify(dup.payload))

      // ---- The inquiry card ----
      const card = await api('inq', 'GET', `${C}/inquiry/${inqB}`)
      check('inquiry card: no customer yet; both customers who share the email and phone are suggested, with what matched',
        card.status === 200 && card.data.customer === null && card.data.suggestions.length === 2
        && card.data.suggestions.find((s) => s.id === ana)?.matched_by.join() === 'email,phone' && card.data.suggestions.find((s) => s.id === ben)?.matched_by.join() === 'email', JSON.stringify(card.payload))
      check('looking at the card linked nothing', sql(`SELECT count(*) FROM public.inquiries WHERE customer_id IS NOT NULL;`).out === '0')
      const link = await api('inq', 'PUT', `${C}/inquiry/${inqB}/customer`, { customer_id: ana, expected_customer_id: null, add_email: true, add_phone: true })
      check('staff link the inquiry to the customer; its email and phone are already there, so nothing is added twice', link.status === 200 && link.data.contacts_added.length === 0 && link.data.problems.length === 0, JSON.stringify(link.payload))
      const stale = await api('inq', 'PUT', `${C}/inquiry/${inqB}/customer`, { customer_id: ben, expected_customer_id: null })
      check('a second person working from the old screen gets 409 LINK_CHANGED', stale.status === 409 && stale.payload.code === 'LINK_CHANGED')
      const after = await api('inq', 'GET', `${C}/inquiry/${inqB}`)
      check('the card now shows the customer, nothing missing, and only the other customer as a suggestion', after.data.customer?.id === ana
        && after.data.missing.email === false && after.data.missing.phone === false && after.data.suggestions.map((s) => s.id).join() === ben)
      check('the inquiry\'s own name, email and phone were not changed', sql(`SELECT concat_ws('|', name, email, phone) FROM public.inquiries WHERE id = '${inqB}';`).out === 'Ana S.|Ana@Example.TEST|+63 917 123 4567')
      const fromInquiry = await api('inq', 'POST', `${C}/inquiry/${inqC}/customer`, { customer: { name: 'Carla Reyes' }, contacts: [{ kind: 'email', value: 'carla@example.test', label: 'From inquiry' }, { kind: 'phone', value: '(02) 8123 4567', label: 'From inquiry' }] })
      const carla = fromInquiry.data?.id
      check('a new customer from an inquiry: created with the inquiry\'s contacts and linked in one go', fromInquiry.status === 201 && sql(`SELECT customer_id FROM public.inquiries WHERE id = '${inqC}';`).out === carla, JSON.stringify(fromInquiry.payload))
      const again = await api('inq', 'POST', `${C}/inquiry/${inqC}/customer`, { customer: { name: 'Carla again' } })
      check('the same again (the inquiry has a customer now): 409, and no second customer was stored', again.status === 409 && sql("SELECT count(*) FROM public.customers WHERE name = 'Carla again';").out === '0')
      const pick = await api('inq', 'GET', `${C}/pick?q=carla`)
      check('manual search for the card finds active customers', pick.status === 200 && pick.data.map((x) => x.id).join() === carla)

      // ---- Projects ----
      const noProject = await api('inq', 'POST', `${C}/inquiry/${inqA}/project`, { project: { name: 'Kitchen', project_type: 'renovation' }, link_customer: false })
      check('staff with inquiry access but without project access cannot create a project from an inquiry (403)', noProject.status === 403)
      await api('inq', 'PUT', `${C}/inquiry/${inqA}/customer`, { customer_id: ana, expected_customer_id: null })
      const made = await api('admin', 'POST', `${C}/inquiry/${inqA}/project`, { project: { name: 'Santos kitchen', project_type: 'renovation', location: 'Imus, Cavite', description: 'From the inquiry.' }, link_customer: true })
      const projectId = made.data?.project_id
      check('administrator: creates a project from the inquiry with its customer (201)', made.status === 201 && Boolean(projectId), JSON.stringify(made.payload))
      const projectCard = await api('admin', 'GET', `${C}/project/${projectId}`)
      check('project card: the customer and the originating inquiry', projectCard.status === 200 && projectCard.data.customer?.id === ana && projectCard.data.source_inquiry?.id === inqA && projectCard.data.can_edit === true, JSON.stringify(projectCard.payload))
      const internal = await api('projonly', 'GET', `/projects/${projectId}`)
      check('the Projects page still works for project-only staff, and its project answer holds no customer or inquiry', internal.status === 200 && internal.data.name === 'Santos kitchen'
        && !Object.keys(internal.data).some((k) => /customer|inquir/i.test(k)) && !/Ana Santos|ana@example|Ben Cruz/.test(JSON.stringify(internal.data)), JSON.stringify(internal.payload))
      check('project-only staff cannot open the project\'s customer card (403)', (await api('projonly', 'GET', `${C}/project/${projectId}`)).status === 403)
      const moved = await api('admin', 'PUT', `${C}/project/${projectId}`, { customer_id: ben, source_inquiry_id: inqA, expected_updated_at: projectCard.data.updated_at })
      const staleProject = await api('admin', 'PUT', `${C}/project/${projectId}`, { customer_id: null, source_inquiry_id: null, expected_updated_at: projectCard.data.updated_at })
      check('changing the project\'s customer works once; the same change from the old screen is 409', moved.status === 200 && staleProject.status === 409, JSON.stringify([moved.payload, staleProject.payload]))
      const fresh = (await api('admin', 'GET', `${C}/project/${projectId}`)).data
      const cleared = await api('admin', 'PUT', `${C}/project/${projectId}`, { customer_id: null, source_inquiry_id: null, expected_updated_at: fresh.updated_at })
      check('clearing both links removes the link row; the card is empty again', cleared.status === 200 && sql(`SELECT count(*) FROM public.project_customer_links WHERE project_id = '${projectId}';`).out === '0'
        && (await api('admin', 'GET', `${C}/project/${projectId}`)).data.customer === null)
      const relinked = await api('admin', 'PUT', `${C}/project/${projectId}`, { customer_id: ana, source_inquiry_id: inqA, expected_updated_at: null })
      check('linking again from an empty card works', relinked.status === 200, JSON.stringify(relinked.payload))

      // ---- One customer ----
      const profile = await api('inq', 'GET', `${C}/${ana}`)
      check('customer profile: contacts, both inquiries, the project, and a history with names', profile.status === 200 && profile.data.contacts.length === 2
        && profile.data.inquiries.length === 2 && profile.data.projects.map((p) => p.id).join() === projectId
        && profile.data.activity.some((a) => a.action === 'project_unlinked' && a.target === 'Santos kitchen')
        && profile.data.activity.some((a) => a.action === 'inquiry_linked' && a.target === 'Inquiry from Ana S.' && a.actor_name === 'Rehearsal Staff'), JSON.stringify(profile.payload).slice(0, 600))
      const archive = await api('inq', 'PATCH', `${C}/${ben}`, { expected_updated_at: (await api('inq', 'GET', `${C}/${ben}`)).data.updated_at, changes: { archived: true } })
      check('archive: the customer is archived; it leaves the active list and appears under Archived', archive.status === 200 && archive.data.archived === true
        && !(await api('inq', 'GET', C)).data.items.some((x) => x.id === ben) && (await api('inq', 'GET', `${C}?filter=archived`)).data.items.map((x) => x.id).join() === ben)
      const archivedLink = await api('inq', 'PUT', `${C}/inquiry/${inqA}/customer`, { customer_id: ben, expected_customer_id: ana })
      check('an archived customer cannot be linked (409 CUSTOMER_ARCHIVED); the link stays as it was', archivedLink.status === 409 && archivedLink.payload.code === 'CUSTOMER_ARCHIVED'
        && sql(`SELECT customer_id FROM public.inquiries WHERE id = '${inqA}';`).out === ana, JSON.stringify(archivedLink.payload))
      const contact = profile.data.contacts.find((c) => c.kind === 'phone')
      const edit = await api('inq', 'PATCH', `${C}/${ana}/contacts/${contact.id}`, { value: '0918 765 4321', label: 'Mobile' })
      const removed = await api('inq', 'DELETE', `${C}/${ana}/contacts/${contact.id}`)
      check('a contact is edited and removed', edit.status === 200 && edit.data.label === 'Mobile' && removed.status === 200 && (await api('inq', 'GET', `${C}/${ana}`)).data.contacts.length === 1)

      // ---- Regressions and what is closed ----
      const inquiryDetail = await api('inq', 'GET', `/inquiries/${inqA}`)
      check('the existing inquiry detail route still answers for a linked inquiry, and does not expose the customer', inquiryDetail.status === 200
        && !Object.hasOwn(inquiryDetail.payload.data?.inquiry ?? inquiryDetail.payload.data ?? {}, 'customer_id'), JSON.stringify(inquiryDetail.payload).slice(0, 300))
      const list = await api('inq', 'GET', '/inquiries')
      check('the existing inquiry list still answers', list.status === 200, JSON.stringify(list.payload).slice(0, 300))
      const direct = {
        projonlyCustomers: await personClient(tokens.projonly).from('customers').select('id'),
        projonlyLinks: await personClient(tokens.projonly).from('project_customer_links').select('customer_id'),
        projonlyInquiries: await personClient(tokens.projonly).from('inquiries').select('customer_id'),
        projonlyEmbed: await personClient(tokens.projonly).from('projects').select('id, project_customer_links(customer_id)'),
        anon: await anonClient.from('customers').select('id'),
        service: await serviceClient.from('customers').select('id'),
        serviceLinks: await serviceClient.from('project_customer_links').select('customer_id'),
        anonRpc: await anonClient.rpc('customers_create', { p_name: 'x', p_company: '', p_location: '', p_notes: '', p_contacts: [], p_inquiry_id: null }),
      }
      check('directly through the API with their own token: project-only staff get no customer, no link and no inquiry (also not embedded in projects)',
        direct.projonlyCustomers.data?.length === 0 && direct.projonlyLinks.data?.length === 0 && direct.projonlyInquiries.data?.length === 0
        && Array.isArray(direct.projonlyEmbed.data) && direct.projonlyEmbed.data.every((p) => (p.project_customer_links ?? []).length === 0 || p.project_customer_links === null),
        JSON.stringify(Object.fromEntries(Object.entries(direct).map(([k, v]) => [k, v.error?.code ?? v.data?.length ?? v.data]))))
      check('without a token and with the service key the customer tables and functions are closed (42501)', direct.anon.error?.code === '42501' && direct.service.error?.code === '42501'
        && direct.serviceLinks.error?.code === '42501' && direct.anonRpc.error?.code === '42501', JSON.stringify([direct.anon.error, direct.service.error, direct.anonRpc.error]))
      const published = await serviceClient.from('project_published').select('slug, content')
      check('the published Portfolio copies (what the public site reads) hold no customer data', !published.error
        && !/Ana Santos|ana@example|Ben Cruz|Carla|customer/i.test(JSON.stringify(published.data)), JSON.stringify(published.error ?? published.data).slice(0, 300))
      check('nothing went wrong unnoticed: the backend logged no error', logged.length === 0, JSON.stringify(logged))
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  } finally {
    const removed = docker(['rm', '-f', REST])
    check('PostgREST container removed', removed.status === 0 && docker(['ps', '-a', '--filter', `name=${REST}`, '--format', '{{.Names}}']).out === '', removed.err)
  }
}

try {
  await main()
} catch (error) {
  check('stack check ran to the end', false, error.stack ?? error.message)
}
const failed = results.filter((x) => !x.ok)
console.log(results.map((x) => `${x.ok ? 'PASS' : 'FAIL'} ${x.name}${x.ok ? '' : ` :: ${x.detail}`}`).join('\n'))
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exitCode = failed.length ? 1 : 0
