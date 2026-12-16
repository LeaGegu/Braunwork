// Checks the activity history (A1) through a REAL PostgREST, the program
// Supabase puts in front of the database:
//
//   node tools/activity-sql/stack-check-a1.mjs
//
// supabase-js -> PostgREST -> PostgreSQL with A1 applied. The one thing
// the database-only rehearsal cannot show: that a header the backend adds
// (x-braunwork-actor) really reaches the database as request.headers, so
// that staff changes made with the server key name the administrator.
//
// Needs the bw-rehearsal-db container with A1 applied
// (tools/activity-sql/rehearse-a1.mjs leaves it so). It starts one more
// throwaway container, bw-rehearsal-rest (the cached PostgREST image, no
// download), published on 127.0.0.1 only on a random port, and removes it
// at the end. Fake data only; random secrets kept in this process's memory
// and never printed. Never the local Supabase stack, never the shared
// database.
//
// The last part runs the backend's real staff route with its real server
// client. Loading that client's module makes dotenv read backend/.env into
// this process (as the backend's own tests do); nothing from it is printed
// or used: SUPABASE_URL and the key are set to the throwaway values first
// (dotenv does not override them), and every outgoing request that is not
// for the throwaway PostgREST is refused.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')

const DB = 'bw-rehearsal-db'
const REST = 'bw-rehearsal-rest'
const REST_IMAGE = 'public.ecr.aws/supabase/postgrest:v16.6'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const INQ = '22222222-2222-4222-8222-222222222222'
const VIEWER = '44444444-4444-4444-8444-444444444444'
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
const newestRow = () => {
  const r = sql('SELECT row_to_json(x) FROM (SELECT actor_user_id, actor_name, action, target_type, target_id, target_label, changes FROM public.activity_log ORDER BY id DESC LIMIT 1) AS x;')
  return r.status === 0 && r.out ? JSON.parse(r.out) : null
}
const logCount = () => Number(sql('SELECT count(*) FROM public.activity_log;').out)
let stackSecret = null

async function main() {
  const state = sql(`SELECT concat_ws('/', to_regclass('public.activity_log') IS NOT NULL, (SELECT count(*) > 0 FROM public.activity_log));`)
  if (state.status !== 0 || state.out !== 't/t') throw new Error(`${DB} must be running with A1 applied, as rehearse-a1.mjs leaves it (found: ${state.out || state.err})`)
  if (docker(['image', 'inspect', REST_IMAGE]).status !== 0) throw new Error(`${REST_IMAGE} is not cached locally (no download is allowed)`)

  const password = crypto.randomBytes(24).toString('hex')
  const secret = crypto.randomBytes(48).toString('hex')
  stackSecret = secret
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
    const serviceKey = mint(secret, { role: 'service_role' })
    const personClient = (sub, headers = {}) => createClient(restUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${mint(secret, { role: 'authenticated', sub })}`, ...headers }, fetch: rewrite }, auth })
    // What the backend will do for staff routes: a server-key client for this
    // one request, naming the signed-in administrator.
    const serviceClient = (actor) => createClient(restUrl, serviceKey, {
      global: { headers: actor ? { 'x-braunwork-actor': actor } : {}, fetch: rewrite }, auth })
    const anonClient = createClient(restUrl, anonKey, { global: { fetch: rewrite }, auth })

    let ready = false
    for (let i = 0; i < 60 && !ready; i++) {
      const probe = await serviceClient(null).from('staff_profiles').select('id').limit(1)
      ready = !probe.error
      if (!ready) await sleep(500)
    }
    check('PostgREST answers', ready)
    if (!ready) return

    const update = (client, fields) => client.rpc('admin_update_staff_profile', {
      p_user_id: VIEWER, p_full_name: null, p_role: null, p_is_active: null, p_can_manage_inquiries: null, ...fields })
    let n = logCount()
    let r = await update(serviceClient(ADMIN), { p_is_active: false })
    let row = newestRow()
    check('through PostgREST, the server key plus the header names the administrator', !r.error && logCount() === n + 1
      && row?.action === 'staff_deactivated' && row?.actor_user_id === ADMIN && row?.actor_name === 'Rehearsal Admin', JSON.stringify([r.error, row]))
    n = logCount()
    r = await update(serviceClient(null), { p_is_active: true })
    row = newestRow()
    check('through PostgREST, the server key without the header: "Server (unidentified)"', !r.error && logCount() === n + 1
      && row?.action === 'staff_activated' && row?.actor_user_id === null && row?.actor_name === 'Server (unidentified)', JSON.stringify([r.error, row]))
    n = logCount()
    r = await update(serviceClient(INQ), { p_can_manage_inquiries: true })
    row = newestRow()
    check('through PostgREST, a header naming a non-administrator is not believed', !r.error && row?.actor_user_id === null, JSON.stringify([r.error, row]))
    r = await update(serviceClient(ADMIN), { p_can_manage_inquiries: false })
    check('the fake staff member is put back', !r.error, JSON.stringify(r.error))
    n = logCount()
    r = await personClient(INQ, { 'x-braunwork-actor': ADMIN }).from('customers').update({ location: 'Changed through the API' }).eq('name', 'Zeta Client Holdings').select('id')
    row = newestRow()
    check('through PostgREST, a signed-in person adding the header is still recorded as themselves', !r.error && r.data?.length === 1
      && row?.actor_user_id === INQ, JSON.stringify([r.error, row]))
    check('through PostgREST, the customer change is stored without any name (Option B)', row?.target_type === 'customer' && row?.target_label === ''
      && JSON.stringify(row?.changes) === '{"location":"changed"}', JSON.stringify(row))

    const adminList = await personClient(ADMIN).rpc('activity_list', { p_search: null, p_limit: 20, p_offset: 0 })
    check('an administrator reads the history through the API', !adminList.error && adminList.data?.length === 20, JSON.stringify(adminList.error))
    const byName = await personClient(ADMIN).rpc('activity_list', { p_search: 'zeta client', p_limit: 100, p_offset: 0 })
    check('through the API, the customer is found and shown by its CURRENT name', !byName.error && byName.data?.length >= 10
      && byName.data.every((e) => e.target_type === 'customer' && e.target_label === 'Zeta Client Holdings'), JSON.stringify([byName.error, byName.data?.length]))
    const staffList = await personClient(INQ).rpc('activity_list', { p_search: null, p_limit: 20, p_offset: 0 })
    const anonList = await anonClient.rpc('activity_list', { p_search: null, p_limit: 20, p_offset: 0 })
    const serviceList = await serviceClient(ADMIN).rpc('activity_list', { p_search: null, p_limit: 20, p_offset: 0 })
    check('staff, no sign-in and the server key are refused (42501)', staffList.error?.code === '42501' && anonList.error?.code === '42501'
      && serviceList.error?.code === '42501', JSON.stringify([staffList.error, anonList.error, serviceList.error]))
    const tableReads = [await personClient(ADMIN).from('activity_log').select('id'), await anonClient.from('activity_log').select('id'),
      await serviceClient(null).from('activity_log').select('id')]
    check('the table itself is closed to everyone through the API (42501)', tableReads.every((x) => x.error?.code === '42501'),
      JSON.stringify(tableReads.map((x) => x.error)))
    const writes = [await personClient(ADMIN).from('activity_log').delete().gt('id', 0), await serviceClient(null).from('activity_log').delete().gt('id', 0),
      await serviceClient(null).from('activity_log').insert({ actor_name: 'x', action: 'customer_created', target_type: 'customer', target_id: 'x' })]
    check('nobody can delete or add records through the API (42501)', writes.every((x) => x.error?.code === '42501'), JSON.stringify(writes.map((x) => x.error)))

    // ---- The backend's REAL staff route and REAL actor client ----
    // Browser request -> backend/routes/staff.js -> config/supabaseAdmin.js
    // (createSupabaseAdminClient({ actorId })) -> PostgREST -> database.
    // Supabase Auth is the only stand-in: it "verifies" two made-up tokens.
    // Every outgoing request is checked: anything not for the throwaway
    // PostgREST is refused (so no other address can ever be reached).
    await backendRouteChecks({ restUrl, personClient })
  } finally {
    const removed = docker(['rm', '-f', REST])
    check('PostgREST container removed', removed.status === 0 && docker(['ps', '-a', '--filter', `name=${REST}`, '--format', '{{.Names}}']).out === '', removed.err)
  }
}

async function backendRouteChecks({ restUrl, personClient }) {
  const OTHER_ADMIN = '33333333-3333-4333-8333-333333333333' // a real, active administrator in the fake data
  const realFetch = globalThis.fetch
  const refused = []
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.startsWith(`${restUrl}/`)) {
      refused.push(url.slice(0, 40))
      return Promise.reject(new Error('stack check: request to another address refused'))
    }
    return realFetch(url.replace(`${restUrl}/rest/v1/`, `${restUrl}/`), init)
  }
  // The backend's server client reads these two values; they point at the
  // throwaway PostgREST and its made-up key (set before the module loads).
  process.env.SUPABASE_URL = restUrl
  process.env.SUPABASE_SERVICE_ROLE_KEY = mint(stackSecret, { role: 'service_role' })
  const { createSupabaseAdminClient } = await import(pathToFileURL(path.join(REPO, 'backend', 'config', 'supabaseAdmin.js')).href)
  const { createStaffRouter } = await import(pathToFileURL(path.join(REPO, 'backend', 'routes', 'staff.js')).href)
  const express = requireBackend('express')
  const tokens = { 'admin-token': ADMIN, 'staff-token': INQ }
  const app = express()
  app.locals.supabase = { auth: { getUser: async (token) => (tokens[token] ? { data: { user: { id: tokens[token] } }, error: null } : { data: { user: null }, error: { code: 'bad_jwt' } }) } }
  app.locals.createAuthenticatedSupabaseClient = (token) => personClient(tokens[token])
  app.use('/api/admin/staff', createStaffRouter({
    supabaseAdmin: createSupabaseAdminClient(),
    supabaseAdminFor: (actorId) => createSupabaseAdminClient({ actorId }),
    inviteRedirectTo: 'http://127.0.0.1/admin/invite',
    logger: { error() {} },
  }))
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const base = `http://127.0.0.1:${server.address().port}/api/admin/staff`
  const call = (method, pathPart, { token = 'admin-token', headers = {}, body } = {}) => realFetch(`${base}${pathPart}`, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined })
  try {
    // The browser names ANOTHER real, active administrator in every way it can.
    const fakes = { 'x-braunwork-actor': OTHER_ADMIN, 'x-actor-id': OTHER_ADMIN, 'x-user-id': OTHER_ADMIN }
    let n = logCount()
    let r = await call('PATCH', `/${VIEWER}?actor_id=${OTHER_ADMIN}&x-braunwork-actor=${OTHER_ADMIN}`, { headers: fakes, body: { is_active: false } })
    let row = newestRow()
    check('real backend route: the record names the signed-in administrator, not the administrator the browser named', r.status === 200
      && logCount() === n + 1 && row?.action === 'staff_deactivated' && row?.actor_user_id === ADMIN && row?.actor_name === 'Rehearsal Admin', JSON.stringify([r.status, row]))
    n = logCount()
    r = await call('PATCH', `/${VIEWER}`, { headers: fakes, body: { is_active: true } })
    row = newestRow()
    check('real backend route: and again when changing back', r.status === 200 && logCount() === n + 1 && row?.action === 'staff_activated' && row?.actor_user_id === ADMIN, JSON.stringify([r.status, row]))
    n = logCount()
    r = await call('PATCH', `/${VIEWER}`, { body: { full_name: 'Nope', actor_id: OTHER_ADMIN } })
    check('real backend route: an actor field in the body is refused (400) and nothing is recorded', r.status === 400 && logCount() === n)
    r = await call('PATCH', `/${VIEWER}`, { token: 'staff-token', headers: { 'x-braunwork-actor': ADMIN }, body: { full_name: 'Nope' } })
    check('real backend route: a staff member naming an administrator in the header is refused (403); nothing recorded', r.status === 403 && logCount() === n)
    check('real backend route: no request left for any other address', refused.length === 0, refused.join(','))
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    globalThis.fetch = realFetch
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
