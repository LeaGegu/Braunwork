// Puts the REAL backend code of the project Website tab and the public
// Portfolio in front of the throwaway database:
//
//   node tools/projects-sql/stack-check-p2.mjs
//
// HTTP request -> the real routes (backend/routes/projects.js with its
// website routes, backend/routes/portfolioPublic.js, the project-access
// part of backend/routes/staff.js, the real sign-in middleware) -> the
// real stores (projectStore with each person's own token; portfolioStore
// with the service key) -> supabase-js -> PostgREST -> PostgreSQL with the
// project website script applied.
//
// Needs the bw-rehearsal-db container as rehearse-p2.mjs leaves it. It
// starts one more throwaway container, bw-rehearsal-rest (the cached
// PostgREST image, no download), published on 127.0.0.1 only on a random
// port, and removes it at the end. Fake data only; random secrets that live
// in this process's memory only and are never printed. Never the local
// Supabase stack, never the shared database, and no .env.
//
// Two things here are stand-ins, as in stack-check-p1.mjs, because this
// throwaway setup has no Supabase Auth and no Supabase Storage:
//   - "who is this token?" is answered by checking the token's signature;
//   - photo FILES go to a private bucket kept in memory. So this check
//     shows that the BACKEND hands out a photo only while a published
//     project names it; what Supabase Storage itself answers to a guessed
//     file address is a real-use check on the live system.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPortfolioPublicRouter } from '../../backend/routes/portfolioPublic.js'
import { createProjectsRouter } from '../../backend/routes/projects.js'
import { createStaffRouter } from '../../backend/routes/staff.js'
import { createPortfolioStore } from '../../backend/services/portfolioStore.js'
import { createWebsiteContentStore } from '../../backend/services/websiteContentStore.js'
import { createWebsitePhotoStore } from '../../backend/services/websitePhotos.js'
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
const EDITOR = '22222222-2222-4222-8222-222222222222'
const VIEWER = '44444444-4444-4444-8444-444444444444'
const INACTIVE = '55555555-5555-4555-8555-555555555555'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 600) }) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// The same fields with the same values (the database stores them in its own order).
const same = (a, b) => Boolean(a && b) && JSON.stringify(a, Object.keys(a).sort()) === JSON.stringify(b, Object.keys(b).sort()) && Object.keys(a).length === Object.keys(b).length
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

async function main() {
  const state = sql(`SELECT concat_ws('/', to_regclass('public.project_published') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE id IN ('${ADMIN}', '${EDITOR}', '${VIEWER}', '${INACTIVE}')),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%');`)
  if (state.status !== 0 || state.out !== 't/4/t') throw new Error(`${DB} must be running with the project website script applied by rehearse-p2.mjs (found: ${state.out || state.err})`)
  if (docker(['image', 'inspect', REST_IMAGE]).status !== 0) throw new Error(`${REST_IMAGE} is not cached locally (no download is allowed)`)
  // A clean start (throwaway container only).
  const empty = 'DELETE FROM public.project_published;\nDELETE FROM public.project_website;\nDELETE FROM public.project_photos;\nDELETE FROM public.projects;\nDELETE FROM public.project_editors;'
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
    // The same two kinds of client as backend/config/supabase.js makes.
    const personClient = (accessToken) => createClient(restUrl, anonKey, { global: { headers: { Authorization: `Bearer ${accessToken}` }, fetch: rewrite }, auth })
    const serviceClient = createClient(restUrl, mint(secret, { role: 'service_role' }), { global: { fetch: rewrite }, auth })
    const anonClient = createClient(restUrl, anonKey, { global: { fetch: rewrite }, auth })

    let ready = false
    for (let i = 0; i < 60 && !ready; i++) {
      // The new table must be known to PostgREST (its schema cache).
      const probe = await serviceClient.from('project_published').select('slug').limit(1)
      ready = !probe.error
      if (!ready) await sleep(500)
    }
    check('PostgREST answers and knows the new tables', ready)
    if (!ready) return

    const logged = []
    const logger = { error: (...parts) => logged.push(parts), warn() {}, info() {}, log() {} }
    const storage = memoryStorage()
    const photoStore = createWebsitePhotoStore({ storageClient: storage, bucket: 'project-photos' })
    const portfolioStore = createPortfolioStore(serviceClient) // as server.js makes it, with its 15 s memory
    const supabase = { auth: { async getUser(token) { const user = whoIs(secret, token); return user ? { data: { user }, error: null } : { data: { user: null }, error: { status: 401 } } } } }
    const tooLarge = (error, req, res, next) => (error.type === 'entity.too.large' || error.type === 'entity.parse.failed'
      ? res.status(400).json({ success: false, message: 'Request body exceeds the allowed size.' })
      : next(error))
    // The backend with the website side switched ON, wired as in server.js.
    const app = express()
    app.locals.supabase = supabase
    app.locals.createAuthenticatedSupabaseClient = personClient
    app.use('/api/admin/projects', createProjectsRouter({ enabled: true, photoStore, logger, portfolioEnabled: true, onPublishedChange: () => portfolioStore.clear() }))
    app.use('/api/admin/staff', createStaffRouter({
      supabaseAdmin: serviceClient, inviteRedirectTo: 'https://example.test/admin/invite', logger,
      websiteCmsEnabled: true, websiteStore: createWebsiteContentStore(serviceClient), projectsEnabled: true,
    }))
    app.use('/api/website', createPortfolioPublicRouter({ enabled: true, store: portfolioStore, photoStore, logger, rateLimitMax: 100000, photoRateLimitMax: 100000 }))
    app.use(tooLarge)
    // The same backend with the website side switched OFF (same database, same files).
    const appOff = express()
    appOff.locals.supabase = supabase
    appOff.locals.createAuthenticatedSupabaseClient = personClient
    appOff.use('/api/admin/projects', createProjectsRouter({ enabled: true, photoStore, logger }))
    appOff.use('/api/website', createPortfolioPublicRouter({ enabled: false, photoStore, logger }))
    appOff.use(tooLarge)
    const listen = (a) => new Promise((resolve) => { const s = a.listen(0, '127.0.0.1', () => resolve(s)) })
    const [server, serverOff] = [await listen(app), await listen(appOff)]
    const base = `http://127.0.0.1:${server.address().port}`
    const baseOff = `http://127.0.0.1:${serverOff.address().port}`
    const tokens = Object.fromEntries(Object.entries({ admin: ADMIN, editor: EDITOR, viewer: VIEWER, inactive: INACTIVE, stranger: crypto.randomUUID() })
      .map(([name, sub]) => [name, mint(secret, { role: 'authenticated', sub })]))
    // One request. `who` names a token above, or null for a visitor.
    async function call(origin, who, method, address, { json, body, type, headers: extra } = {}) {
      const headers = { ...extra }
      if (who) headers.Authorization = `Bearer ${tokens[who]}`
      if (json !== undefined) headers['Content-Type'] = 'application/json'
      if (type) headers['Content-Type'] = type
      const response = await fetch(`${origin}${address}`, { method, headers, body: json !== undefined ? JSON.stringify(json) : body })
      const kind = response.headers.get('content-type') ?? ''
      const payload = kind.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer())
      return { status: response.status, headers: response.headers, payload, data: payload?.data }
    }
    const api = (who, method, address, options) => call(base, who, method, `/api/admin${address}`, options)
    const visitor = (address, options) => call(base, null, 'GET', `/api/website${address}`, options)
    const P = '/projects'
    try {
      // ---- Nothing published yet ----
      const none = await visitor('/projects')
      check('visitor, nothing published: an empty list; an unknown project and an unknown photo answer 404', none.status === 200 && Array.isArray(none.data) && none.data.length === 0
        && (await visitor('/projects/a-house-in-imus')).status === 404 && (await visitor(`/project-photos/${crypto.randomUUID()}`)).status === 404, JSON.stringify(none.payload))

      // ---- Two internal projects with photos ----
      const internal = {
        name: 'Santos residence (internal name)', project_type: 'residential_construction', location: 'Lot 5 Block 2, Private Street, Imus', status: 'completed',
        start_date: '2025-02-03', expected_completion_date: '2025-11-28', actual_completion_date: '2025-12-19',
        description: 'Internal description: budget overrun on the roof.', internal_notes: 'Staff only: gate code 4471, owner phone 0917 000 0000.',
      }
      const id = (await api('admin', 'POST', P, { json: internal })).data?.id
      const other = (await api('admin', 'POST', P, { json: { name: 'Other job (internal)', project_type: 'renovation', internal_notes: 'Other private note.' } })).data?.id
      const give = await api('admin', 'PUT', `/staff/${EDITOR}/projects-access`, { json: { enabled: true } })
      const picture = (width, height, color) => sharp({ create: { width, height, channels: 3, background: color } })
        .withExif({ IFD0: { Make: 'Stack check camera' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '14/1 25/1 0/1' } }).jpeg().toBuffer()
      const upload = async (project, color) => (await api('editor', 'POST', `${P}/${project}/photos`, { body: await picture(1600, 1200, color), type: 'image/jpeg' })).data?.id
      const [a, b, c] = [await upload(id, { r: 122, g: 90, b: 60 }), await upload(id, { r: 20, g: 80, b: 120 }), await upload(id, { r: 200, g: 200, b: 190 })]
      const x = await upload(other, { r: 10, g: 10, b: 10 })
      const fileOf = (photoId) => storage.files.get(`project-photos/${photoId}.webp`)
      check('set-up through the real routes: two projects, an editor, four photos in the private bucket', Boolean(id && other && a && b && c && x) && give.status === 200
        && storage.buckets.get('project-photos')?.public === false && storage.buckets.size === 1 && [a, b, c, x].every((p) => Buffer.isBuffer(fileOf(p))))
      const W = `${P}/${id}/website`
      const good = (changes = {}) => ({ title: 'A house in Imus', description: 'Two storeys for a family of five.\n\nFinished in narra and stone.', category: 'residential_construction',
        location: 'Imus, Cavite', year: 2025, cover_photo_id: a, photo_ids: [a, b], ...changes })
      const save = (who, expected, content, address = W) => api(who, 'PUT', address, { json: { expected_updated_at: expected, content } })
      const publish = (who, expected, address = W) => api(who, 'POST', `${address}/publish`, { json: { expected_updated_at: expected } })
      const unpublish = (who, address = W) => api(who, 'POST', `${address}/unpublish`)

      // ---- Who gets in ----
      const noToken = await Promise.all([api(null, 'GET', W), save(null, null, good()), publish(null, '2026-01-01T00:00:00+00:00'), unpublish(null)])
      check('no token: reading, saving, publishing and unpublishing answer 401', noToken.every((r) => r.status === 401), noToken.map((r) => r.status).join(','))
      const outsiders = await Promise.all(['stranger', 'inactive'].flatMap((who) => [api(who, 'GET', W), save(who, null, good()), publish(who, '2026-01-01T00:00:00+00:00'), unpublish(who)]))
      check('a signed-in account without a staff profile and a deactivated staff member: 403 everywhere', outsiders.every((r) => r.status === 403), outsiders.map((r) => r.status).join(','))
      const access = await Promise.all(['admin', 'editor', 'viewer'].map((who) => api(who, 'GET', `${P}/access`)))
      check('access: everyone is told the website side is on; only the administrator is an administrator', access.every((r) => r.data?.website === true) && access.map((r) => r.data?.is_admin).join() === 'true,false,false'
        && access.map((r) => r.data?.can_edit).join() === 'true,true,false', JSON.stringify(access.map((r) => r.payload)))

      // ---- Draft ----
      const blank = await api('viewer', 'GET', W)
      check('a project starts with no website details at all: private by default', blank.status === 200 && blank.data.draft === null && blank.data.published === null, JSON.stringify(blank.payload))
      check('staff without project access cannot save a draft: 403', (await save('viewer', null, good())).status === 403 && (await api('admin', 'GET', W)).data.draft === null)
      const first = await save('editor', null, good())
      check('project editor saves a draft: 200, stored exactly as sent, still not published', first.status === 200 && same(first.data.draft.content, good()) && first.data.published === null, JSON.stringify(first.payload))
      const reread = await api('viewer', 'GET', W)
      check('the draft is there after a fresh read by another staff member', reread.status === 200 && same(reread.data.draft.content, good()) && reread.data.draft.updated_at === first.data.draft.updated_at)
      const stillNone = await visitor('/projects')
      check('a saved draft is not public: the visitor list is still empty, the address and the chosen photos answer 404', stillNone.status === 200 && stillNone.data.length === 0
        && (await visitor(`/projects/${projectSlug(good().title)}`)).status === 404 && (await visitor(`/project-photos/${a}`)).status === 404, JSON.stringify(stillNone.payload))
      const at = first.data.draft.updated_at
      const refusals = {
        'no title type': await save('editor', at, good({ title: 5 })), 'a year out of range': await save('editor', at, good({ year: 1500 })), 'an unknown category': await save('editor', at, good({ category: 'spaceship' })),
        'an internal field smuggled in': await save('editor', at, { ...good(), internal_notes: 'x' }), 'a cover that is not chosen': await save('editor', at, good({ cover_photo_id: c })),
        "another project's photo": await save('editor', at, good({ photo_ids: [a, x] })), 'a photo that does not exist': await save('editor', at, good({ photo_ids: [a, crypto.randomUUID()] })),
        'an extra request field': await api('editor', 'PUT', W, { json: { expected_updated_at: at, content: good(), publish: true } }),
      }
      check('refused saves (wrong shape, unknown field, a photo that is not this project\'s): 400 each, nothing saved', Object.values(refusals).every((r) => r.status === 400)
        && (await api('admin', 'GET', W)).data.draft.updated_at === at, Object.entries(refusals).map(([k, r]) => `${k}: ${r.status}`).join(', '))
      const stale = await save('admin', null, good({ title: 'Overwritten' }))
      const stale2 = await save('admin', '2020-01-01T00:00:00+00:00', good({ title: 'Overwritten' }))
      check('a second person saving from an older copy: 409, nothing overwritten', stale.status === 409 && stale.payload.code === 'WEBSITE_CHANGED' && stale2.status === 409
        && (await api('admin', 'GET', W)).data.draft.content.title === good().title, JSON.stringify([stale.payload, stale2.payload]))
      check('an unknown project: 404 to read, save, publish', (await api('admin', 'GET', `${P}/${crypto.randomUUID()}/website`)).status === 404
        && (await save('admin', null, good({ cover_photo_id: null, photo_ids: [] }), `${P}/${crypto.randomUUID()}/website`)).status === 404
        && (await publish('admin', at, `${P}/${crypto.randomUUID()}/website`)).status === 404)

      // ---- Publish ----
      check('a project editor and staff without access cannot publish or unpublish: 403', (await publish('editor', at)).status === 403 && (await publish('viewer', at)).status === 403
        && (await unpublish('editor')).status === 403 && (await unpublish('viewer')).status === 403 && (await visitor('/projects')).data.length === 0)
      const noCover = await save('editor', at, good({ cover_photo_id: null }))
      const notReady = await publish('admin', noCover.data.draft.updated_at)
      check('administrator: a draft without a cover photo is not published: 400 with the reason, nothing public', notReady.status === 400 && notReady.payload.code === 'WEBSITE_NOT_READY'
        && typeof notReady.payload.errors?.cover_photo_id === 'string' && (await visitor('/projects')).data.length === 0, JSON.stringify(notReady.payload))
      const draft1 = await save('editor', noCover.data.draft.updated_at, good())
      check('administrator: publishing a draft someone changed since it was looked at: 409, nothing public', (await publish('admin', at)).status === 409 && (await visitor('/projects')).data.length === 0)
      const live = await publish('admin', draft1.data.draft.updated_at)
      const slug = projectSlug(good().title)
      check('administrator publishes: 200, a public address made from the title', live.status === 200 && live.data.published.slug === slug && slug === 'a-house-in-imus'
        && same(live.data.published.content, good()), JSON.stringify(live.payload))

      // ---- What a visitor gets ----
      const list = await visitor('/projects')
      const one = await visitor(`/projects/${slug}`)
      check('visitor: the project appears in the list at once, as a card', list.status === 200 && list.data.length === 1
        && Object.keys(list.data[0]).sort().join() === 'category,category_label,cover_photo_id,location,photo_count,slug,summary,title,year'
        && list.data[0].title === 'A house in Imus' && list.data[0].photo_count === 2 && list.data[0].cover_photo_id === a && list.headers.get('cache-control') === 'public, max-age=60', JSON.stringify(list.payload))
      check('visitor: the project page has the public fields only', one.status === 200 && Object.keys(one.data).sort().join() === 'category,category_label,cover_photo_id,description,location,photo_ids,slug,title,year'
        && one.data.description === good().description && one.data.location === 'Imus, Cavite' && one.data.year === 2025 && one.data.photo_ids.join() === [a, b].join(), JSON.stringify(one.payload))
      const everything = JSON.stringify([list.payload, one.payload])
      check('nothing internal is in what a visitor receives: no internal name, note, description, street address, dates, project id or staff id',
        ![internal.name, 'gate code', '0917', 'budget overrun', 'Private Street', '2025-02-03', '2025-11-28', '2025-12-19', id, other, ADMIN, EDITOR, 'updated_at', 'published_by', 'created_by'].some((text) => everything.includes(text)), everything)
      const shownA = await visitor(`/project-photos/${a}`)
      check('visitor: a chosen photo is served as WebP, exactly the stored file, without camera or location details', shownA.status === 200 && shownA.headers.get('content-type') === 'image/webp'
        && shownA.headers.get('x-content-type-options') === 'nosniff' && shownA.headers.get('cache-control') === 'public, max-age=300, must-revalidate' && shownA.payload.equals(fileOf(a))
        && !(await sharp(shownA.payload).metadata()).exif, `${shownA.status} ${shownA.headers.get('cache-control')}`)
      const again = await visitor(`/project-photos/${a}`, { headers: { 'If-None-Match': shownA.headers.get('etag') } })
      check('visitor: a browser that already has the photo is told "still the same" (304) without the file being sent again', again.status === 304 && again.payload.length === 0)
      check("visitor: a photo of the project that was NOT chosen, another project's photo and a made-up id answer 404", (await visitor(`/project-photos/${c}`)).status === 404
        && (await visitor(`/project-photos/${x}`)).status === 404 && (await visitor(`/project-photos/${crypto.randomUUID()}`)).status === 404 && (await visitor('/project-photos/..%2F..%2Fetc')).status === 404)
      check('visitor: the internal routes stay closed (project, its website details, its photos through the staff route: 401); other addresses of the project do not exist',
        (await api(null, 'GET', `${P}/${id}`)).status === 401 && (await api(null, 'GET', W)).status === 401 && (await api(null, 'GET', `${P}/${id}/photos/${a}`)).status === 401
        && (await visitor(`/projects/${id}`)).status === 404 && (await visitor('/projects/A-House-In-Imus')).status === 404 && (await visitor(`/projects/${slug}/website`)).status === 404)

      // ---- The draft changes; the public copy does not ----
      const draft2 = await save('editor', draft1.data.draft.updated_at, good({ title: 'A house in Imus, finished', description: 'New text that is not public yet.', cover_photo_id: c, photo_ids: [c, a] }))
      const during = await visitor(`/projects/${slug}`)
      const both = await api('viewer', 'GET', W)
      check('a draft saved after publication changes nothing a visitor sees; the new photo stays private', draft2.status === 200 && during.data.title === 'A house in Imus' && during.data.description === good().description
        && during.data.photo_ids.join() === [a, b].join() && (await visitor(`/project-photos/${c}`)).status === 404 && (await visitor('/projects')).data[0].title === 'A house in Imus')
      check('staff see both: the draft with the changes and the published copy as visitors have it', both.data.draft.content.title === 'A house in Imus, finished' && both.data.published.content.title === 'A house in Imus' && both.data.published.slug === slug)
      const internalEdit = await api('editor', 'PATCH', `${P}/${id}`, { json: { expected_updated_at: (await api('editor', 'GET', `${P}/${id}`)).data.updated_at, changes: { name: 'Renamed internally', description: 'Changed internal text.' } } })
      check('editing the internal project changes nothing a visitor sees', internalEdit.status === 200 && JSON.stringify((await visitor(`/projects/${slug}`)).data) === JSON.stringify(during.data))
      const live2 = await publish('admin', draft2.data.draft.updated_at)
      const after = await visitor(`/projects/${slug}`)
      check('administrator publishes the changes: same address, new content public at once, the new photo is served and the dropped one is not', live2.status === 200 && live2.data.published.slug === slug
        && after.data.title === 'A house in Imus, finished' && after.data.cover_photo_id === c && (await visitor(`/project-photos/${c}`)).status === 200 && (await visitor(`/project-photos/${b}`)).status === 404, JSON.stringify(live2.payload))

      // ---- Photos: public access apart from the internal original ----
      const filesBefore = storage.files.size
      const refusedRemoval = await api('editor', 'DELETE', `${P}/${id}/photos/${a}`)
      check('a photo that is on the website cannot be removed from the project: 409 with the reason; the file is still stored and still served', refusedRemoval.status === 409 && refusedRemoval.payload.code === 'PHOTO_ON_WEBSITE'
        && storage.files.size === filesBefore && Buffer.isBuffer(fileOf(a)) && (await visitor(`/project-photos/${a}`)).status === 200 && (await api('viewer', 'GET', `${P}/${id}`)).data.photos.length === 3, JSON.stringify(refusedRemoval.payload))
      const draft3 = await save('editor', draft2.data.draft.updated_at, good({ title: 'A house in Imus, finished', cover_photo_id: c, photo_ids: [c] }))
      check('taking a photo out of the DRAFT does not take it off the website', draft3.status === 200 && (await visitor(`/project-photos/${a}`)).status === 200)
      const live3 = await publish('admin', draft3.data.draft.updated_at)
      const internalCopy = await api('viewer', 'GET', `${P}/${id}/photos/${a}`)
      check('once that is published the photo is private again at once, and the internal original is untouched (still stored, still shown to staff)', live3.status === 200 && (await visitor(`/project-photos/${a}`)).status === 404
        && storage.files.size === filesBefore && internalCopy.status === 200 && internalCopy.payload.equals(fileOf(a)) && internalCopy.headers.get('cache-control') === 'private, no-store')
      check('now the photo can be removed from the project', (await api('editor', 'DELETE', `${P}/${id}/photos/${a}`)).status === 200 && !fileOf(a))

      // ---- A second project; addresses ----
      const otherW = `${P}/${other}/website`
      const otherDraft = await save('editor', null, { title: 'A house in Imus', description: '', category: '', location: '', year: 2026, cover_photo_id: x, photo_ids: [x] }, otherW)
      const otherLive = await publish('admin', otherDraft.data.draft.updated_at, otherW)
      const two = await visitor('/projects')
      check('a second project whose title gives the same address gets its own (-2); the list shows the newest year first', otherLive.status === 200 && otherLive.data.published.slug === `${slug}-2`
        && two.data.map((p) => p.year).join() === '2026,2025' && two.data[0].category === '' && two.data[0].summary === '', JSON.stringify(two.payload))

      // ---- Going around the backend: the database itself decides ----
      const draftNow = (await api('admin', 'GET', W)).data.draft.content
      const anonRead = [await anonClient.from('project_published').select('slug'), await anonClient.from('project_website').select('project_id')]
      const serviceOk = await serviceClient.from('project_published').select('slug, content, published_at')
      const serviceNo = [await serviceClient.from('project_published').select('*'), await serviceClient.from('project_published').select('project_id'), await serviceClient.from('project_website').select('project_id'),
        await serviceClient.from('project_published').delete().eq('slug', slug), await serviceClient.from('project_published').update({ content: draftNow }).eq('slug', slug),
        await serviceClient.from('projects').select('id'), await serviceClient.from('project_photos').select('id')]
      check('directly, without a token: the published table and the drafts are closed', anonRead.every((r) => r.error?.code === '42501'), JSON.stringify(anonRead.map((r) => r.error?.code)))
      check('directly, with the service key: it reads address, content and date of published projects and nothing else; it cannot change or remove them, and the internal tables stay closed',
        !serviceOk.error && serviceOk.data.length === 2 && serviceNo.every((r) => r.error?.code === '42501'), JSON.stringify([serviceOk.error, ...serviceNo.map((r) => r.error?.code)]))
      const editorDirect = personClient(tokens.editor)
      const viewerDirect = personClient(tokens.viewer)
      const direct = {
        'viewer saves a draft': await viewerDirect.from('project_website').update({ content: good({ title: 'Direct' }) }).eq('project_id', id).select('project_id'),
        'editor changes the published copy': await editorDirect.from('project_published').update({ content: draftNow }).eq('project_id', id).select('slug'),
        'editor unpublishes': await editorDirect.from('project_published').delete().eq('project_id', id).select('slug'),
        'editor deletes a draft': await editorDirect.from('project_website').delete().eq('project_id', id),
      }
      const unpublishedForTest = await unpublish('admin', otherW)
      const editorPublish = await editorDirect.from('project_published').insert({ project_id: other, slug: 'direct', content: otherDraft.data.draft.content })
      const adminDirect = await personClient(tokens.admin).from('project_published').insert({ project_id: other, slug: 'direct', content: { ...otherDraft.data.draft.content, title: 'Not the saved draft' } })
      const strangerRead = [await personClient(tokens.stranger).from('project_published').select('slug'), await personClient(tokens.inactive).from('project_website').select('project_id')]
      check('directly, with their own token: staff without access cannot save a draft; an editor cannot publish, change the published copy, unpublish or delete a draft',
        !direct['viewer saves a draft'].error && direct['viewer saves a draft'].data.length === 0 && !direct['editor changes the published copy'].error && direct['editor changes the published copy'].data.length === 0
        && !direct['editor unpublishes'].error && direct['editor unpublishes'].data.length === 0 && direct['editor deletes a draft'].error?.code === '42501' && editorPublish.error?.code === '42501'
        && (await visitor(`/projects/${slug}`)).data.title === 'A house in Imus, finished', JSON.stringify([Object.entries(direct).map(([k, r]) => [k, r.error?.code, r.data?.length]), editorPublish.error?.code]))
      check('directly: even an administrator cannot publish anything but the saved draft; a non-staff account and a deactivated staff member see nothing', unpublishedForTest.status === 200 && adminDirect.error?.code === 'BWPDR'
        && strangerRead.every((r) => !r.error && r.data.length === 0), JSON.stringify([adminDirect.error?.code, strangerRead.map((r) => r.data?.length)]))

      // ---- Unpublish ----
      const projectBefore = (await api('viewer', 'GET', `${P}/${id}`)).data
      const gone = await unpublish('admin')
      const listAfter = await visitor('/projects')
      check('administrator unpublishes: the project disappears from the list at once; its address and its photos answer 404', gone.status === 200 && gone.data.published === null && gone.data.was_published === true
        && listAfter.status === 200 && listAfter.data.length === 0 && (await visitor(`/projects/${slug}`)).status === 404 && (await visitor(`/project-photos/${c}`)).status === 404, JSON.stringify([gone.payload, listAfter.payload]))
      const kept = await api('viewer', 'GET', W)
      const projectAfter = (await api('viewer', 'GET', `${P}/${id}`)).data
      check('unpublishing deleted nothing: the internal project is unchanged, its photos and files are there, the draft is kept', JSON.stringify(projectAfter) === JSON.stringify(projectBefore) && projectAfter.photos.length === 2
        && Buffer.isBuffer(fileOf(c)) && Buffer.isBuffer(fileOf(b)) && kept.data.published === null && kept.data.draft.content.title === 'A house in Imus, finished')
      check('unpublishing again is harmless', await (async () => { const r = await unpublish('admin'); return r.status === 200 && r.data.was_published === false })())
      const back = await publish('admin', kept.data.draft.updated_at)
      check('the project can be published again; its address is then made from its current title', back.status === 200 && back.data.published.slug === projectSlug('A house in Imus, finished')
        && (await visitor('/projects')).data.length === 1, JSON.stringify(back.payload))

      // ---- The switch off (same database, same files) ----
      const off = {
        list: await call(baseOff, null, 'GET', '/api/website/projects'), page: await call(baseOff, null, 'GET', `/api/website/projects/${back.data.published.slug}`),
        photo: await call(baseOff, null, 'GET', `/api/website/project-photos/${c}`), access: await call(baseOff, 'admin', 'GET', `/api/admin${P}/access`),
        read: await call(baseOff, 'admin', 'GET', `/api/admin${W}`), publish: await call(baseOff, 'admin', 'POST', `/api/admin${W}/publish`, { json: { expected_updated_at: kept.data.draft.updated_at } }),
        project: await call(baseOff, 'admin', 'GET', `/api/admin${P}/${id}`),
      }
      check('with the website side switched off: visitors get "no portfolio" (the site keeps its built-in section) and 404 for a published project and its photo; the staff routes answer 503; Projects itself works',
        off.list.status === 200 && off.list.data === null && off.page.status === 404 && off.photo.status === 404 && off.access.data?.website === false
        && off.read.status === 503 && off.read.payload.code === 'PORTFOLIO_DISABLED' && off.publish.status === 503 && off.project.status === 200, JSON.stringify(Object.entries(off).map(([k, r]) => [k, r.status])))

      check('nothing went wrong unnoticed: the backend logged no error', logged.length === 0, JSON.stringify(logged))
      check('the database holds what the routes say: 2 projects, 2 drafts, 1 published with the administrator recorded as publisher',
        sql(`SELECT concat_ws('/', (SELECT count(*) FROM public.projects), (SELECT count(*) FROM public.project_website), (SELECT count(*) FROM public.project_published WHERE published_by = '${ADMIN}'),
          (SELECT count(*) FROM public.project_website WHERE created_by = '${EDITOR}'));`).out === '2/2/1/2')
    } finally {
      await Promise.all([server, serverOff].map((s) => new Promise((resolve) => s.close(resolve))))
      // Leave the throwaway database as rehearse-p2.mjs left it.
      sql(empty)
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
