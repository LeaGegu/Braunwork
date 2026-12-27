// Puts the REAL backend code of the featured projects (the star beside a
// project in Project Management, and the order of the public list) in
// front of the throwaway database, first WITHOUT the order script (P6) and
// then WITH it:
//
//   node tools/projects-sql/stack-check-p6.mjs
//
// HTTP request -> the real routes (backend/routes/projects.js with its
// list, summary and star routes, backend/routes/portfolioPublic.js, the real sign-in
// middleware) -> the real stores (projectStore with the person's own token;
// portfolioStore with the service key) -> supabase-js -> PostgREST ->
// PostgreSQL.
//
// Why both states: the backend and the website carry the stars before the
// database does. Without P6 (the database as it is after W6) the public
// list must be newest first as before, the Projects list must load without
// stars, and a star must answer the plain hint (400 ORDER_NOT_READY)
// without storing anything; with P6 an administrator stars up to six
// projects, visitors get them first in that order at once, and nobody else
// can change it.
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
import { projectFeaturedLimit } from '../../shared/projectOrderSpec.js'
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
    const star = (who, k, featured) => call(who, 'PUT', `/api/admin/projects/${ids[k]}/featured`, { json: { featured } })
    const listOf = (who = 'admin', query = '') => call(who, 'GET', `/api/admin/projects${query}`)
    const summaryOf = (who = 'admin') => call(who, 'GET', '/api/admin/projects/summary')
    const publicSlugs = async () => ((await visitor('/projects')).data ?? []).map((p) => p.slug)
    const ids = {}
    // What the list says of each project: [on the website, featured place].
    const starsOf = (list) => Object.fromEntries((list.data?.items ?? []).map((item) => [Object.keys(ids).find((k) => ids[k] === item.id), [item.on_website, item.featured_place]]))
    try {
      // ---- Set-up through the real routes: eight projects with a photo and
      // a saved draft each; seven of them published, one after the other ----
      const titles = { a: 'A shop in Pasig', b: 'A home in Marikina', c: 'An office in Makati', d: 'A kitchen in Taguig', e: 'A closet in Manila', f: 'A cafe in Quezon City', g: 'A studio in Mandaluyong', h: 'Only a draft' }
      const slug = Object.fromEntries(Object.entries(titles).map(([k, t]) => [k, projectSlug(t)]))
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
      for (const k of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) { published.push((await publish(k)).status); await sleep(30) }
      check('set-up through the real routes: eight projects with a photo and a draft; seven published one after the other', Object.values(ids).every(Boolean)
        && Object.values(drafts).every(Boolean) && published.every((s) => s === 200), JSON.stringify([ids, drafts, published]))
      // Newest first: the one published last leads.
      const natural = ['g', 'f', 'e', 'd', 'c', 'b', 'a'].map((k) => slug[k])
      const after = (...first) => [...first.map((k) => slug[k]), ...natural.filter((s) => !first.some((k) => slug[k] === s))]

      // ---- WITHOUT the order script: the database as it is after W6 ----
      const list0 = await publicSlugs()
      check('without P6: visitors get the projects newest first, as before', same(list0, natural), JSON.stringify(list0))
      const admin0 = await listOf()
      const summary0 = await summaryOf()
      check('without P6: the Projects list and its counts load as before, without stars (featured: null, no star fields)', admin0.status === 200 && admin0.data.total === 8
        && admin0.data.featured === null && admin0.data.items.every((item) => !Object.hasOwn(item, 'on_website') && !Object.hasOwn(item, 'featured_place'))
        && summary0.status === 200 && summary0.data.total === 8 && summary0.data.featured === null, JSON.stringify([admin0.data?.featured, summary0.payload]))
      const only0 = await listOf('admin', '?featured=1')
      check('without P6: the list of featured projects is simply empty', only0.status === 200 && only0.data.total === 0 && only0.data.items.length === 0, JSON.stringify(only0.payload))
      const early = await star('admin', 'a', true)
      check('without P6: a star answers the plain hint (400 ORDER_NOT_READY); visitors still get the newest first', early.status === 400 && early.payload.code === 'ORDER_NOT_READY'
        && typeof early.payload.message === 'string' && early.payload.message.length > 0 && same(await publicSlugs(), natural), JSON.stringify(early.payload))
      check('without P6: a project page works as before', (await visitor(`/projects/${slug.b}`)).status === 200)
      check('without P6: nothing went wrong unnoticed (the backend logged no error)', logged.length === 0, JSON.stringify(logged))

      // ---- The script is applied (throwaway database) ----
      const applied = sqlFile('p6_project_order.sql')
      check('the order script applies to the database in use (seven published projects, one draft)', applied.status === 0 && functionText() === P6_TEXT && orderTable() === 'there', applied.err)
      // PostgREST learns of the new table from the script's own notice.
      let admin1 = await listOf()
      for (let i = 0; i < 40 && !admin1.data?.featured; i++) { await sleep(500); admin1 = await listOf() }

      // ---- WITH the order script ----
      const stars1 = starsOf(admin1)
      check(`with P6: the list is ready for stars: nothing featured, at most ${projectFeaturedLimit}; every published project can get one, the draft cannot`,
        admin1.status === 200 && same(admin1.data.featured, { count: 0, limit: projectFeaturedLimit }) && projectFeaturedLimit === 6
        && ['a', 'b', 'c', 'd', 'e', 'f', 'g'].every((k) => same(stars1[k], [true, null])) && same(stars1.h, [false, null]) && (await summaryOf()).data.featured === 0, JSON.stringify(stars1))
      portfolioStore.clear()
      check('with P6 and nothing featured: visitors get the newest first, as before', same(await publicSlugs(), natural))

      const first = await star('admin', 'a', true)
      check('with P6: an administrator stars a project; the answer says where it stands', first.status === 200 && same(first.data, { featured: true, place: 1, count: 1, limit: 6 }), JSON.stringify(first.payload))
      const list1 = await publicSlugs()
      check('with P6: visitors get the featured project first, then the others newest first, at once (no wait for the 15 s memory)', same(list1, after('a')), JSON.stringify(list1))
      check('with P6: the database row holds the list and names the administrator who saved it',
        sql('SELECT concat_ws(\'/\', to_jsonb(slugs)::text, updated_by, id) FROM public.project_website_order;').out === `${JSON.stringify([slug.a])}/${ADMIN}/t`)
      const second = await star('two', 'c', true)
      check('with P6: another administrator stars a second project: it comes after the first', second.status === 200 && same(second.data, { featured: true, place: 2, count: 2, limit: 6 })
        && same(storedOrder(), [slug.a, slug.c]) && same(await publicSlugs(), after('a', 'c'))
        && sql('SELECT updated_by FROM public.project_website_order;').out === ADMIN_TWO, JSON.stringify(second.payload))
      const stars2 = starsOf(await listOf('two'))
      check('with P6: the list shows both stars with their places', same(stars2.a, [true, 1]) && same(stars2.c, [true, 2]) && same(stars2.b, [true, null]) && same(stars2.h, [false, null])
        && (await summaryOf()).data.featured === 2, JSON.stringify(stars2))
      const only = await listOf('admin', '?featured=1&sort=name')
      check('with P6: "featured only" lists exactly the starred projects, in their order on the website whatever the sorting', only.status === 200 && only.data.total === 2
        && same(only.data.items.map((item) => item.id), [ids.a, ids.c]) && same(only.data.featured, { count: 2, limit: 6 }), JSON.stringify(only.data?.items?.map((item) => item.name)))
      const stampBefore = sql('SELECT updated_at::text FROM public.project_website_order;').out
      const same1 = await star('admin', 'a', true)
      const same2 = await star('admin', 'b', false)
      check('with P6: asking for what already is answers 200 and writes nothing', same1.status === 200 && same(same1.data, { featured: true, place: 1, count: 2, limit: 6 })
        && same2.status === 200 && same(same2.data, { featured: false, place: null, count: 2, limit: 6 })
        && sql('SELECT updated_at::text FROM public.project_website_order;').out === stampBefore, JSON.stringify([same1.payload, same2.payload]))
      check('with P6: the project pages work as before', (await Promise.all(natural.map((s) => visitor(`/projects/${s}`)))).every((r) => r.status === 200))

      // Requests the rules refuse.
      const raw = (json) => call('admin', 'PUT', `/api/admin/projects/${ids.b}/featured`, { json })
      const wrong = {
        'nothing': await raw({}),
        'text instead of yes or no': await raw({ featured: 'yes' }),
        'a number': await raw({ featured: 1 }),
        'an extra field': await raw({ featured: true, place: 1 }),
        'a list of addresses': await raw({ slugs: [slug.b] }),
        'a list': await raw([true]),
      }
      check(`with P6: ${Object.keys(wrong).length} malformed requests are refused (400 each, never ORDER_NOT_READY), nothing saved`,
        Object.values(wrong).every((r) => r.status === 400 && r.payload.code !== 'ORDER_NOT_READY') && same(storedOrder(), [slug.a, slug.c]),
        Object.entries(wrong).map(([k, r]) => `${k}: ${r.status} ${r.payload.code ?? ''}`).join(', '))
      const draftOnly = await star('admin', 'h', true)
      const nothing = await call('admin', 'PUT', '/api/admin/projects/99999999-9999-4999-8999-999999999999/featured', { json: { featured: true } })
      const noId = await call('admin', 'PUT', '/api/admin/projects/not-a-project/featured', { json: { featured: true } })
      check('with P6: a project that is not on the website cannot get a star (409 NOT_ON_WEBSITE with a plain message); an address that is no project answers 404; nothing saved',
        [draftOnly, nothing].every((r) => r.status === 409 && r.payload.code === 'NOT_ON_WEBSITE' && /not on the website/.test(r.payload.message)) && noId.status === 404
        && same(storedOrder(), [slug.a, slug.c]), `${draftOnly.status} ${nothing.status} ${noId.status}`)

      // At most six.
      const more = []
      for (const k of ['b', 'd', 'e', 'f']) more.push(await star('admin', k, true))
      const seventh = await star('admin', 'g', true)
      check('with P6: six projects can be featured; a seventh is refused with the reason (409 FEATURED_FULL), nothing saved',
        more.every((r, i) => r.status === 200 && r.data.place === i + 3) && seventh.status === 409 && seventh.payload.code === 'FEATURED_FULL'
        && /^6 projects are featured already/.test(seventh.payload.message) && same(storedOrder(), ['a', 'c', 'b', 'd', 'e', 'f'].map((k) => slug[k]))
        && same(await publicSlugs(), after('a', 'c', 'b', 'd', 'e', 'f')), JSON.stringify([more.map((r) => r.status), seventh.payload]))
      const freed = await star('admin', 'd', false)
      const now7 = await star('admin', 'g', true)
      check('with P6: with one star taken off, the seventh project can be featured and comes last of the featured', freed.status === 200 && same(freed.data, { featured: false, place: null, count: 5, limit: 6 })
        && now7.status === 200 && now7.data.place === 6 && same(storedOrder(), ['a', 'c', 'b', 'e', 'f', 'g'].map((k) => slug[k])), JSON.stringify([freed.payload, now7.payload]))
      for (const k of ['b', 'e', 'f', 'g']) await star('admin', k, false)
      check('with P6: stars taken off one by one leave the others in their order', same(storedOrder(), [slug.a, slug.c]) && same(await publicSlugs(), after('a', 'c')), JSON.stringify(storedOrder()))

      // Two administrators at the same moment: never a lost star.
      const pair = await Promise.all([star('admin', 'b', true), star('two', 'd', true)])
      const kept = storedOrder()
      check('with P6: two stars at the same moment: each is saved or refused as changed in between (409 FEATURED_CHANGED); the stored list holds exactly the saved ones',
        pair.every((r) => r.status === 200 || (r.status === 409 && r.payload.code === 'FEATURED_CHANGED')) && pair.some((r) => r.status === 200)
        && kept.includes(slug.b) === (pair[0].status === 200) && kept.includes(slug.d) === (pair[1].status === 200) && same(kept.slice(0, 2), [slug.a, slug.c]),
        JSON.stringify([pair.map((r) => r.status), kept]))
      for (const k of ['b', 'd']) await star('admin', k, false)

      // Who may not.
      const staffSave = await star('staff', 'b', true)
      const staffList = starsOf(await listOf('staff'))
      check('with P6: a staff member cannot star a project (403) and still sees which ones are featured', staffSave.status === 403 && same(staffList.a, [true, 1]) && same(staffList.c, [true, 2])
        && same(staffList.b, [true, null]), `${staffSave.status} ${JSON.stringify(staffList)}`)
      sql(`INSERT INTO public.project_editors (staff_id, granted_by) VALUES ('${STAFF}', '${ADMIN}');`)
      const editorSave = await star('staff', 'b', true)
      check('with P6: nor can a staff member with project access (403); the featured projects stay', editorSave.status === 403 && same(storedOrder(), [slug.a, slug.c]), JSON.stringify(editorSave.payload))
      const nobody = [await call(null, 'PUT', `/api/admin/projects/${ids.b}/featured`, { json: { featured: true } }), await call(null, 'GET', '/api/admin/projects?featured=1')]
      check('with P6: without a login the routes answer 401', nobody.every((r) => r.status === 401), nobody.map((r) => r.status).join(' '))
      const gone = [await call('admin', 'GET', '/api/admin/projects/website-order'), await call('admin', 'PUT', '/api/admin/projects/website-order', { json: { expected_updated_at: '2026-12-27T00:00:00+00:00', slugs: [] } })]
      check('with P6: the earlier "Website order" routes are gone (404 each); nothing changes', gone.every((r) => r.status === 404) && same(storedOrder(), [slug.a, slug.c]), gone.map((r) => r.status).join(' '))
      // Straight to the database, past the backend.
      const staffClient = personClient(tokens.staff)
      const staffRead = await staffClient.from('project_website_order').select('slugs')
      const staffWrite = await staffClient.from('project_website_order').update({ slugs: [] }).eq('id', true).select('slugs')
      check('with P6: straight to the database that staff member can read the list and change no row (row-level security)', !staffRead.error && staffRead.data.length === 1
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

      // A featured project is taken off the website.
      const off = await api('POST', `/${ids.a}/website/unpublish`, { json: {} })
      const list2 = await publicSlugs()
      const stars3 = starsOf(await listOf())
      check('with P6: a featured project is unpublished: visitors get the rest in order; the list shows it without a star and counts one featured; the stored list still names it',
        off.status === 200 && same(list2, after('c').filter((s) => s !== slug.a)) && same(stars3.a, [false, null]) && same(stars3.c, [true, 1])
        && (await summaryOf()).data.featured === 1 && same(storedOrder(), [slug.a, slug.c]), JSON.stringify([off.payload, list2, stars3]))
      const next = await star('admin', 'b', true)
      check('with P6: the next star is saved without the project that left (the database would refuse a list that names it)', next.status === 200
        && same(next.data, { featured: true, place: 2, count: 2, limit: 6 }) && same(storedOrder(), [slug.c, slug.b]), JSON.stringify(next.payload))
      const back = await publish('a')
      const list3 = await publicSlugs()
      check('with P6: published again, it comes back among the others by its date (now the newest of them), without its star', back.status === 200
        && same(list3, [slug.c, slug.b, slug.a, ...natural.filter((s) => ![slug.a, slug.b, slug.c].includes(s))]) && same(starsOf(await listOf()).a, [true, null]), JSON.stringify([back.payload, list3]))

      // Back to today's order.
      await star('admin', 'c', false)
      const cleared = await star('two', 'b', false)
      check('with P6: the last star is taken off; visitors get the newest first again; the row names the administrator who saved it', cleared.status === 200
        && same(cleared.data, { featured: false, place: null, count: 0, limit: 6 }) && same(await publicSlugs(), [slug.a, ...natural.filter((s) => s !== slug.a)])
        && sql('SELECT concat_ws(\'/\', cardinality(slugs), updated_by) FROM public.project_website_order;').out === `0/${ADMIN_TWO}`, JSON.stringify(cleared.payload))
      const internalWords = /internal|Staff only|created_by|updated_by|project_id|expected_updated_at|featured/
      check('with P6: nothing internal in what visitors get (no list of featured projects, no who or when)', !internalWords.test(JSON.stringify((await visitor('/projects')).payload)))
      check('with P6: nothing went wrong unnoticed (the backend logged no error)', logged.length === 0, JSON.stringify(logged))
      check('the database holds what the routes say: 8 projects, 8 drafts, 7 published copies, one order row with an empty list',
        sql(`SELECT concat_ws('/', (SELECT count(*) FROM public.projects), (SELECT count(*) FROM public.project_website), (SELECT count(*) FROM public.project_published),
          (SELECT count(*) FROM public.project_website_order), (SELECT sum(cardinality(slugs)) FROM public.project_website_order));`).out === '8/8/7/1/0')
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
