// Puts the REAL backend code of the project order ("Website order" in
// Project Management, and the order of the public list) in front of the
// throwaway database, first WITHOUT the order script (P6) and then WITH it:
//
//   node tools/projects-sql/stack-check-p6.mjs
//
// HTTP request -> the real routes (backend/routes/projects.js with its
// website-order routes, backend/routes/portfolioPublic.js, the real sign-in
// middleware) -> the real stores (projectStore with the person's own token;
// portfolioStore with the service key) -> supabase-js -> PostgREST ->
// PostgreSQL.
//
// Why both states: the backend and the website carry the order before the
// database does. Without P6 (the database as it is after W6) the public
// list must be newest first as before, the "Website order" view must say
// it is not ready, and a save must answer the plain hint (400
// ORDER_NOT_READY) without storing anything; with P6 an administrator
// places projects, visitors get them in that order at once, and nobody
// else can change it.
//
// Needs the bw-rehearsal-db container with W6 applied and P6 NOT applied
// (as rehearse-p6.mjs leaves it; after a runner rehearsal run
// backend/sql/p6_project_order_rollback.sql in it first). It empties the
// project tables and the project editors, applies P6 itself half-way and
// rolls it back at the end. It starts one more throwaway container,
// bw-rehearsal-rest (the cached PostgREST image, no download), published
// on 127.0.0.1 only on a random port, and removes it at the end. Fake data
// only; random secrets that live in this process's memory only and are
// never printed. Never the local Supabase stack, never the shared
// database, and no .env.
//
// Stand-ins, as in stack-check-p5.mjs: "who is this token?" is answered by
// checking the token's signature, and files go to private buckets kept in
// memory.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPortfolioPublicRouter } from '../../backend/routes/portfolioPublic.js'
import { createProjectsRouter } from '../../backend/routes/projects.js'
import { createPortfolioStore } from '../../backend/services/portfolioStore.js'
import { createProjectFilmStore } from '../../backend/services/projectFilms.js'
import { createWebsitePhotoStore } from '../../backend/services/websitePhotos.js'
import { projectOrderLimits } from '../../shared/projectOrderSpec.js'
import { projectSlug } from '../../shared/projectWebsiteSpec.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const sharp = requireBackend('sharp')

const DB = 'bw-rehearsal-db'
const REST = 'bw-rehearsal-rest'
const REST_IMAGE = 'public.ecr.aws/supabase/postgrest:v16.6'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'
const ADMIN_TWO = '33333333-3333-4333-8333-333333333333'
const P6_TEXT = '746e059766c48f78d6c9e10be4f982f5'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 700) }) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// The same fields with the same values (the database stores them in its own order).
const sorted = (value) => (Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, sorted(value[k])])) : value)
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
const docker = (args, { input, env } = {}) => {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', windowsHide: true, env: { ...process.env, ...env } })
  return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const sql = (text, user = 'postgres') => docker(['exec', '-i', DB, 'psql', '-U', user, '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], { input: text })
const sqlFile = (name) => sql(fs.readFileSync(path.join(REPO, 'backend', 'sql', name), 'utf8'))
const b64 = (value) => Buffer.from(value).toString('base64url')
const sign = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('base64url')
function mint(secret, claims) {
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = b64(JSON.stringify({ iss: 'rehearsal', exp: Math.floor(Date.now() / 1000) + 3600, ...claims }))
  return `${head}.${body}.${sign(secret, `${head}.${body}`)}`
}
// Stand-in for Supabase Auth's "who is this token?".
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
// Stand-in for Supabase Storage: private buckets kept in memory.
function memoryStorage() {
  const buckets = new Map()
  const files = new Map()
  const missing = (message) => ({ data: null, error: { status: 404, message } })
  return {
    buckets,
    files,
    async getBucket(name) { return buckets.has(name) ? { data: buckets.get(name), error: null } : missing('Bucket not found') },
    async createBucket(name, options) { buckets.set(name, { id: name, name, public: options.public }); return { data: { name }, error: null } },
    from(bucket) {
      const key = (file) => `${bucket}/${file}`
      return {
        async upload(file, data) { files.set(key(file), Buffer.from(data)); return { data: { path: file }, error: null } },
        async download(file) { return files.has(key(file)) ? { data: new Blob([files.get(key(file))]), error: null } : missing('Object not found') },
        async remove(list) { for (const file of list) files.delete(key(file)); return { data: list.map((name) => ({ name })), error: null } },
      }
    },
  }
}

const functionText = () => sql("SELECT coalesce((SELECT md5(replace(prosrc, E'\\r', '')) FROM pg_proc WHERE oid = to_regprocedure('braunwork_private.project_order_stamp()')), 'none');").out
const orderTable = () => sql("SELECT CASE WHEN to_regclass('public.project_website_order') IS NULL THEN 'none' ELSE 'there' END;").out
const storedOrder = () => JSON.parse(sql('SELECT to_jsonb(slugs)::text FROM public.project_website_order;').out)

async function main() {
  const state = sql(`SELECT concat_ws('/', to_regclass('public.project_published') IS NOT NULL, to_regclass('public.project_videos') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE id IN ('${ADMIN}', '${ADMIN_TWO}') AND role = 'admin' AND is_active),
    (SELECT count(*) FROM public.staff_profiles WHERE id = '${STAFF}' AND role = 'staff' AND is_active),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%');`)
  if (state.status !== 0 || state.out !== 't/t/2/1/t') throw new Error(`${DB} must be running with the project website side and the films applied, the two fake administrators and the fake staff member (found: ${state.out || state.err})`)
  if (functionText() !== 'none' || orderTable() !== 'none') throw new Error(`${DB} must not have the project order (P6) yet (run backend/sql/p6_project_order_rollback.sql in it first)`)
  if (docker(['image', 'inspect', REST_IMAGE]).status !== 0) throw new Error(`${REST_IMAGE} is not cached locally (no download is allowed)`)
  // A clean start (throwaway container only).
  const empty = 'DELETE FROM public.project_published;\nDELETE FROM public.project_website;\nDELETE FROM public.project_videos;\nDELETE FROM public.project_photos;\nDELETE FROM public.project_editors;\nDELETE FROM public.projects;'
  if (sql(empty).status !== 0) throw new Error('could not empty the project tables of the throwaway database')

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
    // The same kinds of client as backend/config/supabase.js makes.
    const personClient = (accessToken) => createClient(restUrl, anonKey, { global: { headers: { Authorization: `Bearer ${accessToken}` }, fetch: rewrite }, auth })
    const serviceClient = createClient(restUrl, mint(secret, { role: 'service_role' }), { global: { fetch: rewrite }, auth })
    const anonClient = createClient(restUrl, anonKey, { global: { fetch: rewrite }, auth })

    let ready = false
    for (let i = 0; i < 60 && !ready; i++) {
      const probe = await serviceClient.from('project_published').select('slug').limit(1)
      ready = !probe.error
      if (!ready) await sleep(500)
    }
    check('PostgREST answers', ready)
    if (!ready) return

    const logged = []
    const logger = { error: (...parts) => logged.push(parts), warn() {}, info() {}, log() {} }
    const storage = memoryStorage()
    const photoStore = createWebsitePhotoStore({ storageClient: storage, bucket: 'project-photos' })
    const filmStore = createProjectFilmStore({ storageClient: storage }) // as server.js makes it
    const portfolioStore = createPortfolioStore(serviceClient) // as server.js makes it, with its 15 s memory
    const supabase = { auth: { async getUser(token) { const user = whoIs(secret, token); return user ? { data: { user }, error: null } : { data: { user: null }, error: { status: 401 } } } } }
    // The backend with the website side switched on, wired as in server.js.
    const app = express()
    app.locals.supabase = supabase
    app.locals.createAuthenticatedSupabaseClient = personClient
    app.use('/api/admin/projects', createProjectsRouter({ enabled: true, photoStore, filmStore, logger, portfolioEnabled: true, onPublishedChange: () => portfolioStore.clear() }))
    app.use('/api/website', createPortfolioPublicRouter({ enabled: true, store: portfolioStore, photoStore, filmStore, logger, rateLimitMax: 100000, photoRateLimitMax: 100000 }))
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
    const base = `http://127.0.0.1:${server.address().port}`
    const tokens = { admin: mint(secret, { role: 'authenticated', sub: ADMIN }), two: mint(secret, { role: 'authenticated', sub: ADMIN_TWO }), staff: mint(secret, { role: 'authenticated', sub: STAFF }) }
    async function call(who, method, address, { json, body, type, headers: extra = {} } = {}) {
      const headers = { ...extra }
      if (who) headers.Authorization = `Bearer ${tokens[who]}`
      if (json !== undefined) headers['Content-Type'] = 'application/json'
      if (type) headers['Content-Type'] = type
      const response = await fetch(`${base}${address}`, { method, headers, body: json !== undefined ? JSON.stringify(json) : body })
      const kind = response.headers.get('content-type') ?? ''
      const payload = kind.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer())
      return { status: response.status, type: kind, payload, data: payload?.data }
    }
    const api = (method, address, options) => call('admin', method, `/api/admin/projects${address}`, options)
    const visitor = (address, options) => call(null, 'GET', `/api/website${address}`, options)
    const ORDER = '/api/admin/projects/website-order'
    const getOrder = (who = 'admin') => call(who, 'GET', ORDER)
    const putOrder = (who, expected, slugs) => call(who, 'PUT', ORDER, { json: { expected_updated_at: expected, slugs } })
    const publicSlugs = async () => ((await visitor('/projects')).data ?? []).map((p) => p.slug)
    try {
      // ---- Set-up through the real routes: four projects with a photo and
      // a saved draft each; three of them published, one after the other ----
      const titles = { a: 'A shop in Pasig', b: 'A home in Marikina', c: 'An office in Makati', d: 'Only a draft' }
      const slug = Object.fromEntries(Object.entries(titles).map(([k, t]) => [k, projectSlug(t)]))
      const ids = {}
      const drafts = {}
      const picture = (color) => sharp({ create: { width: 1200, height: 900, channels: 3, background: color } }).jpeg().toBuffer()
      for (const [k, title] of Object.entries(titles)) {
        ids[k] = (await api('POST', '', { json: { name: `Stack check ${k} (internal name)`, project_type: 'other', internal_notes: 'Staff only.' } })).data?.id
        const photo = (await api('POST', `/${ids[k]}/photos`, { body: await picture({ r: 122, g: 90, b: 60 }), type: 'image/jpeg' })).data?.id
        const saved = await api('PUT', `/${ids[k]}/website`, { json: { expected_updated_at: null,
          content: { title, description: 'Fake.', category: 'other', location: 'Pasig City', year: 2026, cover_photo_id: photo, photo_ids: [photo] } } })
        drafts[k] = saved.data?.draft?.updated_at
      }
      const publish = (k) => api('POST', `/${ids[k]}/website/publish`, { json: { expected_updated_at: drafts[k] } })
      const published = []
      for (const k of ['a', 'b', 'c']) { published.push((await publish(k)).status); await sleep(30) }
      check('set-up through the real routes: four projects with a photo and a draft; three published one after the other', Object.values(ids).every(Boolean)
        && Object.values(drafts).every(Boolean) && published.every((s) => s === 200), JSON.stringify([ids, drafts, published]))
      // Newest first: the one published last leads.
      const natural = [slug.c, slug.b, slug.a]

      // ---- WITHOUT the order script: the database as it is after W6 ----
      const list0 = await publicSlugs()
      check('without P6: visitors get the projects newest first, as before', JSON.stringify(list0) === JSON.stringify(natural), JSON.stringify(list0))
      const view0 = await getOrder()
      check('without P6: the "Website order" view loads and says it is not ready: no order, the published projects newest first', view0.status === 200 && view0.data.ready === false
        && view0.data.updated_at === null && same(view0.data.slugs, []) && JSON.stringify(view0.data.projects.map((p) => p.slug)) === JSON.stringify(natural), JSON.stringify(view0.payload))
      const early = await putOrder('admin', '2026-12-27T00:00:00+00:00', [slug.a])
      check('without P6: a save answers the plain hint (400 ORDER_NOT_READY); visitors still get the newest first', early.status === 400 && early.payload.code === 'ORDER_NOT_READY'
        && typeof early.payload.message === 'string' && early.payload.message.length > 0 && JSON.stringify(await publicSlugs()) === JSON.stringify(natural), JSON.stringify(early.payload))
      check('without P6: a project page works as before', (await visitor(`/projects/${slug.b}`)).status === 200)
      check('without P6: nothing went wrong unnoticed (the backend logged no error)', logged.length === 0, JSON.stringify(logged))

      // ---- The script is applied (throwaway database) ----
      const applied = sqlFile('p6_project_order.sql')
      check('the order script applies to the database in use (three published projects, one draft)', applied.status === 0 && functionText() === P6_TEXT && orderTable() === 'there', applied.err)
      // PostgREST learns of the new table from the script's own notice.
      let view = await getOrder()
      for (let i = 0; i < 40 && view.data?.ready !== true; i++) { await sleep(500); view = await getOrder() }

      // ---- WITH the order script ----
      const at0 = view.data?.updated_at
      check('with P6: the view is ready: an empty order with its date, the published projects newest first (not the draft)', view.status === 200 && view.data.ready === true
        && typeof at0 === 'string' && same(view.data.slugs, []) && JSON.stringify(view.data.projects.map((p) => p.slug)) === JSON.stringify(natural), JSON.stringify(view.payload))
      check('with P6: each project of the view carries its address, title, category, place and cover, nothing else',
        view.data.projects.every((p) => same(Object.keys(p).sort(), ['category_label', 'cover_photo_id', 'location', 'slug', 'title'])) && view.data.projects[2].title === titles.a)
      portfolioStore.clear()
      check('with P6 and an empty order: visitors get the newest first, as before', JSON.stringify(await publicSlugs()) === JSON.stringify(natural))

      const first = await putOrder('admin', at0, [slug.a, slug.c])
      const at1 = first.data?.updated_at
      check('with P6: an administrator saves an order; the answer carries the saved list and its new date', first.status === 200 && same(first.data.slugs, [slug.a, slug.c])
        && typeof at1 === 'string' && at1 !== at0, JSON.stringify(first.payload))
      const list1 = await publicSlugs()
      check('with P6: visitors get the placed projects first, in that order, then the others, at once (no wait for the 15 s memory)',
        JSON.stringify(list1) === JSON.stringify([slug.a, slug.c, slug.b]), JSON.stringify(list1))
      check('with P6: the database row holds the list and names the administrator who saved it',
        sql('SELECT concat_ws(\'/\', to_jsonb(slugs)::text, updated_by, id) FROM public.project_website_order;').out === `${JSON.stringify([slug.a, slug.c]).replaceAll(',', ', ')}/${ADMIN}/t`)
      const again = await getOrder('two')
      check('with P6: another administrator sees the saved order; the projects beside it stay newest first', again.status === 200 && same(again.data.slugs, [slug.a, slug.c])
        && again.data.updated_at === at1 && JSON.stringify(again.data.projects.map((p) => p.slug)) === JSON.stringify(natural), JSON.stringify(again.payload))
      check('with P6: the project pages work as before', (await Promise.all(natural.map((s) => visitor(`/projects/${s}`)))).every((r) => r.status === 200))

      // Two people at once: the second save names the older state.
      const late = await putOrder('two', at0, [slug.b])
      check('with P6: a save made from an older state of the order is refused (409 ORDER_CHANGED); nothing changes', late.status === 409 && late.payload.code === 'ORDER_CHANGED'
        && same(storedOrder(), [slug.a, slug.c]) && JSON.stringify(await publicSlugs()) === JSON.stringify([slug.a, slug.c, slug.b]), JSON.stringify(late.payload))

      // Requests the rules refuse.
      const many = Array.from({ length: projectOrderLimits.slugs + 1 }, (_, i) => `made-up-${i + 1}`)
      const raw = (json) => call('admin', 'PUT', ORDER, { json })
      const wrong = {
        'the same project twice': await putOrder('admin', at1, [slug.a, slug.a]),
        'capitals': await putOrder('admin', at1, ['A-Shop-In-Pasig']),
        'an empty entry': await putOrder('admin', at1, [slug.a, '']),
        'an entry that is not text': await putOrder('admin', at1, [slug.a, 5]),
        'a missing entry': await putOrder('admin', at1, [slug.a, null]),
        'text instead of a list': await putOrder('admin', at1, slug.a),
        'a list of lists': await putOrder('admin', at1, [[slug.a]]),
        [`${projectOrderLimits.slugs + 1} entries`]: await putOrder('admin', at1, many),
        'no date of the state it was made from': await raw({ slugs: [slug.a] }),
        'a date that is not one': await raw({ expected_updated_at: 'yesterday', slugs: [slug.a] }),
        'an extra field': await raw({ expected_updated_at: at1, slugs: [slug.a], updated_by: STAFF }),
        'no list': await raw({ expected_updated_at: at1 }),
      }
      check(`with P6: ${Object.keys(wrong).length} malformed requests are refused (400 each, never ORDER_NOT_READY), nothing saved`,
        Object.values(wrong).every((r) => r.status === 400 && r.payload.code !== 'ORDER_NOT_READY') && same(storedOrder(), [slug.a, slug.c]),
        Object.entries(wrong).map(([k, r]) => `${k}: ${r.status} ${r.payload.code ?? ''}`).join(', '))
      const notOnSite = { 'a project that has only a draft': await putOrder('admin', at1, [slug.a, slug.d]), 'an address that names nothing': await putOrder('admin', at1, ['never-published']) }
      check('with P6: a project that is not on the website cannot be placed (409 ORDER_CHANGED with a plain message: reload), nothing saved',
        Object.values(notOnSite).every((r) => r.status === 409 && r.payload.code === 'ORDER_CHANGED' && /no longer on the website/.test(r.payload.message)) && same(storedOrder(), [slug.a, slug.c]),
        Object.entries(notOnSite).map(([k, r]) => `${k}: ${r.status} ${r.payload.code ?? ''}`).join(', '))

      // Who may not.
      const staffView = await getOrder('staff')
      const staffSave = await putOrder('staff', at1, [slug.b])
      check('with P6: a staff member neither sees the view nor saves an order (403 each)', staffView.status === 403 && staffSave.status === 403, `${staffView.status} ${staffSave.status}`)
      sql(`INSERT INTO public.project_editors (staff_id, granted_by) VALUES ('${STAFF}', '${ADMIN}');`)
      const editorSave = await putOrder('staff', at1, [slug.b])
      check('with P6: nor does a staff member with project access (403); the order stays', editorSave.status === 403 && same(storedOrder(), [slug.a, slug.c]), JSON.stringify(editorSave.payload))
      const nobody = [await call(null, 'GET', ORDER), await call(null, 'PUT', ORDER, { json: { expected_updated_at: at1, slugs: [] } })]
      check('with P6: without a login the routes answer 401', nobody.every((r) => r.status === 401), nobody.map((r) => r.status).join(' '))
      // Straight to the database, past the backend.
      const staffClient = personClient(tokens.staff)
      const staffRead = await staffClient.from('project_website_order').select('slugs')
      const staffWrite = await staffClient.from('project_website_order').update({ slugs: [] }).eq('id', true).select('slugs')
      check('with P6: straight to the database that staff member can read the order and change no row (row-level security)', !staffRead.error && staffRead.data.length === 1
        && !staffWrite.error && staffWrite.data.length === 0 && same(storedOrder(), [slug.a, slug.c]), JSON.stringify([staffRead.error, staffWrite.error, staffWrite.data]))
      const adminClient = personClient(tokens.admin)
      const closed = {
        'a visitor reads': await anonClient.from('project_website_order').select('slugs'),
        'a visitor changes': await anonClient.from('project_website_order').update({ slugs: [] }).eq('id', true).select('slugs'),
        'the service key reads who saved it': await serviceClient.from('project_website_order').select('slugs, updated_by'),
        'the service key changes': await serviceClient.from('project_website_order').update({ slugs: [] }).eq('slugs', '{}').select('slugs'),
        'an administrator changes who saved it': await adminClient.from('project_website_order').update({ updated_by: STAFF }).eq('id', true).select('slugs'),
        'an administrator adds a row': await adminClient.from('project_website_order').insert({ slugs: [] }).select('slugs'),
        'an administrator removes the row': await adminClient.from('project_website_order').delete().eq('id', true).select('slugs'),
      }
      const serviceRead = await serviceClient.from('project_website_order').select('slugs')
      check('with P6: straight to the database everything else is closed (42501 each); the service key reads the list and nothing more',
        Object.values(closed).every((r) => r.error?.code === '42501') && !serviceRead.error && same(serviceRead.data, [{ slugs: [slug.a, slug.c] }]) && same(storedOrder(), [slug.a, slug.c]),
        Object.entries(closed).map(([k, r]) => `${k}: ${r.error?.code ?? 'accepted'}`).join(', '))

      // A placed project is taken off the website.
      const off = await api('POST', `/${ids.a}/website/unpublish`, { json: {} })
      const list2 = await publicSlugs()
      const view2 = await getOrder()
      check('with P6: a placed project is unpublished: visitors get the rest in order; the view shows the order without it; the stored list still names it',
        off.status === 200 && JSON.stringify(list2) === JSON.stringify([slug.c, slug.b]) && same(view2.data.slugs, [slug.c]) && view2.data.projects.length === 2
        && same(storedOrder(), [slug.a, slug.c]), JSON.stringify([off.payload, list2, view2.payload]))
      const stale = await putOrder('admin', view2.data.updated_at, [slug.c, slug.a])
      const fresh = await putOrder('admin', view2.data.updated_at, [slug.b])
      check('with P6: a list that still names it is refused (409, reload); the list the view shows can be changed and saved', stale.status === 409 && stale.payload.code === 'ORDER_CHANGED'
        && fresh.status === 200 && same(storedOrder(), [slug.b]) && JSON.stringify(await publicSlugs()) === JSON.stringify([slug.b, slug.c]), JSON.stringify([stale.payload, fresh.payload]))
      const back = await publish('a')
      const list3 = await publicSlugs()
      check('with P6: published again, it comes back among the others by its date (now the newest of them)', back.status === 200
        && JSON.stringify(list3) === JSON.stringify([slug.b, slug.a, slug.c]), JSON.stringify([back.payload, list3]))

      // Back to today's order.
      const cleared = await putOrder('two', fresh.data?.updated_at, [])
      check('with P6: an empty order is saved; visitors get the newest first again; the row names the administrator who saved it', cleared.status === 200 && same(cleared.data.slugs, [])
        && JSON.stringify(await publicSlugs()) === JSON.stringify([slug.a, slug.c, slug.b])
        && sql('SELECT concat_ws(\'/\', cardinality(slugs), updated_by) FROM public.project_website_order;').out === `0/${ADMIN_TWO}`, JSON.stringify(cleared.payload))
      const internalWords = /internal|Staff only|created_by|updated_by|project_id|expected_updated_at/
      check('with P6: nothing internal in what visitors get (no order list, no who or when)', !internalWords.test(JSON.stringify((await visitor('/projects')).payload)))
      check('with P6: nothing went wrong unnoticed (the backend logged no error)', logged.length === 0, JSON.stringify(logged))
      check('the database holds what the routes say: 4 projects, 4 drafts, 3 published copies, one order row with an empty list',
        sql(`SELECT concat_ws('/', (SELECT count(*) FROM public.projects), (SELECT count(*) FROM public.project_website), (SELECT count(*) FROM public.project_published),
          (SELECT count(*) FROM public.project_website_order), (SELECT sum(cardinality(slugs)) FROM public.project_website_order));`).out === '4/4/3/1/0')
    } finally {
      await new Promise((resolve) => server.close(resolve))
      // Leave the throwaway database as it was found: no project rows, P6 rolled back.
      if (orderTable() === 'there') sql("UPDATE public.project_website_order SET slugs = '{}' WHERE id;")
      const emptied = sql(empty)
      const back = orderTable() === 'there' ? sqlFile('p6_project_order_rollback.sql') : { status: 0, err: '' }
      check('the throwaway database is left as it was found (project tables empty, P6 rolled back: no order table, no order function)', emptied.status === 0 && back.status === 0
        && functionText() === 'none' && orderTable() === 'none', `${emptied.err} ${back.err}`)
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
