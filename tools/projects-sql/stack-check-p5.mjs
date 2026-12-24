// Puts the REAL backend code of a project's film ("Watch the film") in
// front of the throwaway database, first WITHOUT the film script (P5) and
// then WITH it:
//
//   node tools/projects-sql/stack-check-p5.mjs
//
// HTTP request -> the real routes (backend/routes/projects.js with its
// website and film routes, backend/routes/portfolioPublic.js, the real
// sign-in middleware) -> the real stores (projectStore with the person's
// own token; portfolioStore with the service key; the real film store with
// ffmpeg on this PC) -> supabase-js -> PostgREST -> PostgreSQL.
//
// Why both states: the backend and the website carry the films before the
// database does. Without P5 (the database as it is after P4 and W5)
// everything else must work as before, and an upload, a draft with a film
// and a look at a film must answer the plain hint (400 FILM_NOT_READY)
// without storing anything; with P5 a film is uploaded, listed, chosen,
// saved, published and handed to visitors, and only then.
//
// Needs the bw-rehearsal-db container with the Build Journey switch (P4)
// applied and P5 NOT applied (as rehearse-p5.mjs leaves it; after a runner
// rehearsal run backend/sql/p5_project_films_rollback.sql in it first). It
// empties the project tables and the project editors, applies P5 itself
// half-way and rolls it back at the end. It starts one more throwaway
// container, bw-rehearsal-rest (the cached PostgREST image, no download),
// published on 127.0.0.1 only on a random port, and removes it at the end.
// Fake data only; random secrets that live in this process's memory only
// and are never printed. Never the local Supabase stack, never the shared
// database, and no .env.
//
// Stand-ins, as in stack-check-p4.mjs: "who is this token?" is answered by
// checking the token's signature, and files go to private buckets kept in
// memory. The film itself is cleaned by the real ffmpeg.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPortfolioPublicRouter } from '../../backend/routes/portfolioPublic.js'
import { createProjectsRouter } from '../../backend/routes/projects.js'
import { createPortfolioStore } from '../../backend/services/portfolioStore.js'
import { createProjectFilmStore, PROJECT_FILM_BUCKET } from '../../backend/services/projectFilms.js'
import { createWebsitePhotoStore } from '../../backend/services/websitePhotos.js'
import { projectSlug } from '../../shared/projectWebsiteSpec.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const SAMPLE = path.join(REPO, 'tools', 'browser-checks', 'fixtures', 'sample-video.mp4')

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const sharp = requireBackend('sharp')

const DB = 'bw-rehearsal-db'
const REST = 'bw-rehearsal-rest'
const REST_IMAGE = 'public.ecr.aws/supabase/postgrest:v16.6'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'
const P4_TEXT = '33a56a9055996debe4a6d7df319e324a'
const P5_TEXT = '7909b7ea81212b06fdc8e287d1a001b1'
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
const functionText = () => sql("SELECT md5(replace(prosrc, E'\\r', '')) FROM pg_proc WHERE oid = to_regprocedure('braunwork_private.project_website_stamp()');").out
const filmTable = () => sql("SELECT CASE WHEN to_regclass('public.project_videos') IS NULL THEN 'none' ELSE 'there' END;").out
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
    (SELECT count(*) FROM public.staff_profiles WHERE id = '${ADMIN}' AND role = 'admin' AND is_active),
    (SELECT count(*) FROM public.staff_profiles WHERE id = '${STAFF}' AND role = 'staff' AND is_active),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%');`)
  if (state.status !== 0 || state.out !== 't/1/1/t') throw new Error(`${DB} must be running with the project website script applied, the fake administrator and the fake staff member (found: ${state.out || state.err})`)
  if (functionText() !== P4_TEXT || filmTable() !== 'none') throw new Error(`${DB} must have the Build Journey switch (P4) applied and the films (P5) not yet (run backend/sql/p5_project_films_rollback.sql in it first)`)
  if (docker(['image', 'inspect', REST_IMAGE]).status !== 0) throw new Error(`${REST_IMAGE} is not cached locally (no download is allowed)`)
  if (!fs.existsSync(SAMPLE)) throw new Error('the sample clip tools/browser-checks/fixtures/sample-video.mp4 is missing')
  // A clean start (throwaway container only).
  const empty = 'DELETE FROM public.project_published;\nDELETE FROM public.project_website;\nDELETE FROM public.project_photos;\nDELETE FROM public.project_editors;\nDELETE FROM public.projects;'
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
    const tokens = { admin: mint(secret, { role: 'authenticated', sub: ADMIN }), staff: mint(secret, { role: 'authenticated', sub: STAFF }) }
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
    const staffApi = (method, address, options) => call('staff', method, `/api/admin/projects${address}`, options)
    const visitor = (address, options) => call(null, 'GET', `/api/website${address}`, options)
    const clip = fs.readFileSync(SAMPLE)
    const uploadFilm = (who, projectId) => call(who, 'POST', `/api/admin/projects/${projectId}/films`, { body: clip, type: 'video/mp4' })
    const filmFiles = () => [...storage.files.keys()].filter((k) => k.startsWith(`${PROJECT_FILM_BUCKET}/`))
    try {
      // ---- Set-up: two projects; the first with three photos ----
      const id = (await api('POST', '', { json: { name: 'Stack check shop (internal name)', project_type: 'commercial_installation', internal_notes: 'Staff only.' } })).data?.id
      const other = (await api('POST', '', { json: { name: 'Stack check other (internal name)', project_type: 'residential_construction' } })).data?.id
      const picture = (color) => sharp({ create: { width: 1200, height: 900, channels: 3, background: color } }).jpeg().toBuffer()
      const upload = async (color) => (await api('POST', `/${id}/photos`, { body: await picture(color), type: 'image/jpeg' })).data?.id
      const [a, b, c] = [await upload({ r: 122, g: 90, b: 60 }), await upload({ r: 20, g: 80, b: 120 }), await upload({ r: 200, g: 200, b: 190 })]
      check('set-up through the real routes: two projects, three photos in the private bucket', Boolean(id && other && a && b && c) && storage.buckets.get('project-photos')?.public === false)
      const W = `/${id}/website`
      const good = (changes = {}) => ({ title: 'A shop in Pasig', description: 'A small shop, fitted out in six weeks.', category: 'commercial_installation',
        location: 'Pasig City', year: 2025, cover_photo_id: a, photo_ids: [a, b, c], ...changes })
      const save = (expected, content) => api('PUT', W, { json: { expected_updated_at: expected, content } })
      const publish = (expected) => api('POST', `${W}/publish`, { json: { expected_updated_at: expected } })
      const slug = projectSlug(good().title)
      const madeUp = crypto.randomUUID()

      // ---- WITHOUT the film script: the database as it is after P4 and W5 ----
      const early = await uploadFilm('admin', id)
      check('without P5: a film upload answers the plain hint (400 FILM_NOT_READY) before any file is cleaned or stored', early.status === 400 && early.payload.code === 'FILM_NOT_READY'
        && typeof early.payload.message === 'string' && early.payload.message.length > 0 && filmFiles().length === 0 && !storage.buckets.has(PROJECT_FILM_BUCKET), JSON.stringify(early.payload))
      const plain = await save(null, good())
      check('without P5: a draft without a film is saved as before, with exactly the seven fields', plain.status === 200 && same(plain.data.draft.content, good())
        && Object.keys(plain.data.draft.content).length === 7, JSON.stringify(plain.payload))
      const at0 = plain.data?.draft?.updated_at
      const withFilm = await save(at0, good({ video: { id: madeUp, seconds: 5 } }))
      const kept = await api('GET', W)
      check('without P5: a draft WITH a film is refused with the plain hint (400 FILM_NOT_READY), and the stored draft stays as it was', withFilm.status === 400 && withFilm.payload.code === 'FILM_NOT_READY'
        && kept.data.draft.updated_at === at0 && same(kept.data.draft.content, good()), JSON.stringify([withFilm.payload, kept.payload]))
      const look = await api('GET', `/${id}/films/${madeUp}`)
      check('without P5: looking at a film answers the plain hint (400 FILM_NOT_READY)', look.status === 400 && look.payload.code === 'FILM_NOT_READY', JSON.stringify(look.payload))
      const firstPublish = await publish(at0)
      const list0 = await visitor('/projects')
      const page0 = await visitor(`/projects/${slug}`)
      // The public list never carries a film (only the project page does).
      check('without P5: publishing works; visitors get the project with no film', firstPublish.status === 200 && list0.status === 200 && list0.data.length === 1 && !('video' in list0.data[0])
        && page0.status === 200 && page0.data.video === null && same(page0.data.photo_ids, [a, b, c]), JSON.stringify([firstPublish.payload, list0.payload, page0.payload]))
      check('without P5: the public film route answers 404 for any film', (await visitor(`/project-videos/${madeUp}`)).status === 404)
      check('without P5: nothing went wrong unnoticed (the backend logged no error)', logged.length === 0, JSON.stringify(logged))

      // ---- The script is applied (throwaway database) ----
      const applied = sqlFile('p5_project_films.sql')
      check('the film script applies to the database in use (a draft and a published project are stored, neither with a film)', applied.status === 0 && functionText() === P5_TEXT
        && filmTable() === 'there', applied.err)

      // ---- WITH the film script ----
      const still = await api('GET', W)
      check('with P5: the stored draft and the published project are untouched', still.data.draft.updated_at === at0 && same(still.data.draft.content, good())
        && same(still.data.published.content, good()), JSON.stringify(still.payload))
      const none = await api('GET', `/${id}/films/${madeUp}`)
      check('with P5: looking at a film that does not exist answers 404 (no longer FILM_NOT_READY)', none.status === 404 && none.payload.code !== 'FILM_NOT_READY', JSON.stringify(none.payload))
      const added = await uploadFilm('admin', id)
      const film = added.data
      const stored = film ? storage.files.get(`${PROJECT_FILM_BUCKET}/${film.id}.mp4`) : null
      const poster = film ? storage.files.get(`${PROJECT_FILM_BUCKET}/${film.id}.jpg`) : null
      check('with P5: an administrator uploads a film; ffmpeg cleans it; the film and its still picture go to the private bucket project-videos; the answer says its size and length',
        added.status === 201 && /^[0-9a-f-]{36}$/.test(film?.id ?? '') && Number.isInteger(film.seconds) && film.seconds >= 2 && film.width > 0 && film.height > 0 && film.bytes === stored?.length
        && stored?.subarray(4, 8).toString('latin1') === 'ftyp' && poster?.[0] === 0xff && poster?.[1] === 0xd8 && storage.buckets.get(PROJECT_FILM_BUCKET)?.public === false,
      JSON.stringify([added.payload, [...storage.buckets.values()]]))
      check('with P5: the film is listed in the database for this project, by the administrator who uploaded it',
        sql(`SELECT concat_ws('/', project_id, created_by, seconds, bytes) FROM public.project_videos WHERE id = '${film?.id}';`).out === `${id}/${ADMIN}/${film?.seconds}/${film?.bytes}`)
      const seen = await api('GET', `/${id}/films/${film?.id}`)
      const seenPoster = await api('GET', `/${id}/films/${film?.id}/poster`)
      check('with P5: signed-in staff can look at the film and its still picture', seen.status === 200 && Buffer.isBuffer(seen.payload) && seen.payload.length === stored?.length
        && seenPoster.status === 200 && seenPoster.type.startsWith('image/jpeg'), `${seen.status} ${seenPoster.status}`)
      check('with P5: the film is not under another project\'s address (404)', (await api('GET', `/${other}/films/${film?.id}`)).status === 404)
      const between = await visitor(`/project-videos/${film?.id}`)
      check('with P5: an uploaded film that is not published is not handed to visitors (404, nor its still picture)', between.status === 404
        && (await visitor(`/project-videos/${film?.id}/poster`)).status === 404, String(between.status))

      // Who may add a film.
      const staffAdd = await uploadFilm('staff', id)
      check('with P5: a staff member without project access cannot upload a film (403); nothing is stored', staffAdd.status === 403 && filmFiles().length === 2, JSON.stringify(staffAdd.payload))
      const staffLook = await staffApi('GET', `/${id}/films/${film?.id}`)
      check('with P5: that staff member can still look at the film (active staff see projects)', staffLook.status === 200 && Buffer.isBuffer(staffLook.payload), String(staffLook.status))
      const direct = await personClient(tokens.staff).from('project_videos').insert({ id: crypto.randomUUID(), project_id: id, width: 640, height: 360, seconds: 5, bytes: 1000 })
      check('with P5: straight to the database, that staff member cannot add a film either (row-level security)', direct.error?.code === '42501', JSON.stringify(direct.error))
      sql(`INSERT INTO public.project_editors (staff_id, granted_by) VALUES ('${STAFF}', '${ADMIN}');`)
      const editorAdd = await uploadFilm('staff', other)
      check('with P5: a project editor uploads a film to another project (201), listed with them as the one who added it', editorAdd.status === 201
        && sql(`SELECT concat_ws('/', project_id, created_by) FROM public.project_videos WHERE id = '${editorAdd.data?.id}';`).out === `${other}/${STAFF}`, JSON.stringify(editorAdd.payload))
      const otherFilm = editorAdd.data

      // Nobody changes or removes a film row through the API; the service key and visitors do not read the list.
      const adminClient = personClient(tokens.admin)
      const changed = await adminClient.from('project_videos').update({ seconds: 99 }).eq('id', film?.id).select()
      const removed = await adminClient.from('project_videos').delete().eq('id', film?.id).select()
      const serviceRead = await serviceClient.from('project_videos').select('id')
      const anonRead = await anonClient.from('project_videos').select('id')
      check('with P5: no change and no removal of a film row through the API, even for an administrator; the service key and visitors cannot read the list (42501 each)',
        [changed, removed, serviceRead, anonRead].every((r) => r.error?.code === '42501') && sql(`SELECT seconds FROM public.project_videos WHERE id = '${film?.id}';`).out === String(film?.seconds),
      JSON.stringify([changed.error, removed.error, serviceRead.error, anonRead.error]))

      // The film in the draft.
      const chosen = { id: film?.id, seconds: film?.seconds }
      const filmSaved = await save(at0, good({ video: chosen }))
      check('with P5: the draft with the film is saved, stored exactly as sent (eight fields)', filmSaved.status === 200 && same(filmSaved.data.draft.content, good({ video: chosen }))
        && Object.keys(filmSaved.data.draft.content).length === 8, JSON.stringify(filmSaved.payload))
      const at1 = filmSaved.data?.draft?.updated_at
      const wrong = {
        'the film of another project': await save(at1, good({ video: { id: otherFilm?.id, seconds: otherFilm?.seconds } })),
        'a film that was never uploaded': await save(at1, good({ video: { id: madeUp, seconds: film?.seconds } })),
        'this film with another length': await save(at1, good({ video: { ...chosen, seconds: film?.seconds + 1 } })),
        'the length as a text': await save(at1, good({ video: { ...chosen, seconds: String(film?.seconds) } })),
        'a length of zero': await save(at1, good({ video: { ...chosen, seconds: 0 } })),
        'something that is not a film ID': await save(at1, good({ video: { ...chosen, id: 'film-1' } })),
        'the ID in capitals': await save(at1, good({ video: { ...chosen, id: String(film?.id).toUpperCase() } })),
        'an extra field': await save(at1, good({ video: { ...chosen, title: 'x' } })),
        'the length missing': await save(at1, good({ video: { id: film?.id } })),
        'a list instead of one film': await save(at1, good({ video: [chosen] })),
      }
      check(`with P5: ${Object.keys(wrong).length} wrong films are refused (400 each, never FILM_NOT_READY), nothing saved`, Object.values(wrong).every((r) => r.status === 400 && r.payload.code !== 'FILM_NOT_READY')
        && (await api('GET', W)).data.draft.updated_at === at1, Object.entries(wrong).map(([k, r]) => `${k}: ${r.status} ${r.payload.code ?? ''}`).join(', '))
      const unchanged = await visitor(`/projects/${slug}`)
      check('with P5: a saved draft changes nothing public (no film; the film still 404)', unchanged.status === 200 && unchanged.data.video === null
        && (await visitor(`/project-videos/${film?.id}`)).status === 404, JSON.stringify(unchanged.payload))

      // Published with the film.
      const second = await publish(at1)
      const list1 = await visitor('/projects')
      const page1 = await visitor(`/projects/${slug}`)
      check('with P5: "Publish changes" puts the film on the project page, with its length (the public list stays without it)', second.status === 200 && same(second.data.published.content, good({ video: chosen }))
        && list1.data?.length === 1 && !('video' in list1.data[0]) && page1.status === 200 && same(page1.data.video, chosen) && same(page1.data.photo_ids, [a, b, c]), JSON.stringify([second.payload, list1.payload, page1.payload]))
      const whole = await visitor(`/project-videos/${film?.id}`)
      const part = await visitor(`/project-videos/${film?.id}`, { headers: { Range: 'bytes=0-1023' } })
      const still1 = await visitor(`/project-videos/${film?.id}/poster`)
      check('with P5: visitors get the published film (whole and in parts) and its still picture', whole.status === 200 && whole.type.startsWith('video/mp4') && whole.payload.length === stored?.length
        && part.status === 206 && part.payload.length === 1024 && still1.status === 200 && still1.type.startsWith('image/jpeg'), `${whole.status} ${whole.type} ${part.status} ${still1.status}`)
      check('with P5: the other project\'s film, never published, stays 404 for visitors', (await visitor(`/project-videos/${otherFilm?.id}`)).status === 404)
      const internalWords = /internal|Staff only|created_by|updated_by|project_id|bytes|width|height/
      check('with P5: nothing internal in what visitors get (no film size, no who or when)', !internalWords.test(JSON.stringify([list1.payload, page1.payload])))

      // Taken out again.
      const without = await save(at1, good())
      const third = await publish(without.data?.draft?.updated_at)
      const page2 = await visitor(`/projects/${slug}`)
      check('with P5: the film can be taken out again (draft and published copy back to seven fields; visitors get no film and the film answers 404)', without.status === 200
        && Object.keys(without.data.draft.content).length === 7 && third.status === 200 && Object.keys(third.data.published.content).length === 7 && page2.status === 200
        && page2.data.video === null && (await visitor(`/project-videos/${film?.id}`)).status === 404, JSON.stringify([without.payload, third.payload, page2.payload]))
      check('with P5: the film stays uploaded for staff after it left the website', (await api('GET', `/${id}/films/${film?.id}`)).status === 200 && filmFiles().length === 4)
      const busy = sql(`DELETE FROM public.projects WHERE id = '${other}';`)
      check('with P5: a project that has a film cannot be removed from the database (the link refuses)', busy.status !== 0 && /project_videos/.test(busy.err) && sql(`SELECT count(*) FROM public.projects WHERE id = '${other}';`).out === '1', busy.err)
      check('with P5: nothing went wrong unnoticed (the backend logged no error)', logged.length === 0, JSON.stringify(logged))
      check('the database holds what the routes say: 2 projects, 1 draft and 1 published copy without a film, 2 films',
        sql(`SELECT concat_ws('/', (SELECT count(*) FROM public.projects), (SELECT count(*) FROM public.project_website WHERE NOT content ? 'video'),
          (SELECT count(*) FROM public.project_published WHERE NOT content ? 'video'), (SELECT count(*) FROM public.project_videos));`).out === '2/1/1/2')
    } finally {
      await new Promise((resolve) => server.close(resolve))
      // Leave the throwaway database as it was found: no project rows, P5 rolled back.
      sql(filmTable() === 'none' ? empty : `DELETE FROM public.project_videos;\n${empty}`)
      const back = functionText() === P5_TEXT ? sqlFile('p5_project_films_rollback.sql') : { status: 0, err: '' }
      check('the throwaway database is left as it was found (project tables empty, P5 rolled back: the function has its P4 text, no film table)', back.status === 0 && functionText() === P4_TEXT
        && filmTable() === 'none', back.err)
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
