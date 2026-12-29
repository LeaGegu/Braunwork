// Puts the REAL backend code of the project Website tab and the public
// Portfolio in front of the throwaway database, first WITHOUT the "two or
// three" Build Journey script (P7) and then WITH it:
//
//   node tools/projects-sql/stack-check-p7.mjs
//
// HTTP request -> the real routes (backend/routes/projects.js with its
// website routes, backend/routes/portfolioPublic.js, the real sign-in
// middleware) -> the real stores (projectStore with the person's own token;
// portfolioStore with the service key) -> supabase-js -> PostgREST ->
// PostgreSQL.
//
// Why both states: the backend and the website carry the new rule (a
// journey may be switched on with a before/after pair, or with at least two
// of its three stages) before the database does. Without P7 (the database
// as it is after W7) everything else must work as before and such a journey
// must be refused with the plain hint (400 JOURNEY_NOT_READY); with P7 it
// is saved and published, and visitors get exactly the stages that have a
// photo. A journey switched on with one stage only is refused by the
// backend's own check in both states.
//
// Needs the bw-rehearsal-db container at the state after W7 (the films and
// the project order applied, the draft check with its P5 text) and P7 NOT
// applied (as the runner's rehearsal leaves it after P37, and as
// rehearse-p7.mjs leaves it). It empties the project tables, applies P7
// itself half-way and rolls it back at the end. It starts one more
// throwaway container, bw-rehearsal-rest (the cached PostgREST image, no
// download), published on 127.0.0.1 only on a random port, and removes it
// at the end. Fake data only; random secrets that live in this process's
// memory only and are never printed. Never the local Supabase stack, never
// the shared database, and no .env.
//
// Stand-ins, as in stack-check-p4.mjs: "who is this token?" is answered by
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
import { projectJourneyShown, projectSlug } from '../../shared/projectWebsiteSpec.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const sharp = requireBackend('sharp')

const DB = 'bw-rehearsal-db'
const REST = 'bw-rehearsal-rest'
const REST_IMAGE = 'public.ecr.aws/supabase/postgrest:v16.6'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const P5_TEXT = '7909b7ea81212b06fdc8e287d1a001b1'
const P7_TEXT = '43762c13c77cd540732afa04865b1c60'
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
  const state = sql(`SELECT concat_ws('/', to_regclass('public.project_published') IS NOT NULL, to_regclass('public.project_videos') IS NOT NULL,
    to_regclass('public.project_website_order') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE id = '${ADMIN}' AND role = 'admin' AND is_active),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%');`)
  if (state.status !== 0 || state.out !== 't/t/t/1/t') throw new Error(`${DB} must be running with the project website side, the films and the project order applied and the fake administrator (found: ${state.out || state.err})`)
  if (functionText() !== P5_TEXT) throw new Error(`${DB} must have the draft check with its P5 text: the "two or three" script (P7) not yet applied (run backend/sql/p7_project_journey_two_rollback.sql in it first)`)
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
    // The same two kinds of client as backend/config/supabase.js makes.
    const personClient = (accessToken) => createClient(restUrl, anonKey, { global: { headers: { Authorization: `Bearer ${accessToken}` }, fetch: rewrite }, auth })
    const serviceClient = createClient(restUrl, mint(secret, { role: 'service_role' }), { global: { fetch: rewrite }, auth })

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
    const token = mint(secret, { role: 'authenticated', sub: ADMIN })
    async function call(signedIn, method, address, { json, body, type } = {}) {
      const headers = {}
      if (signedIn) headers.Authorization = `Bearer ${token}`
      if (json !== undefined) headers['Content-Type'] = 'application/json'
      if (type) headers['Content-Type'] = type
      const response = await fetch(`${base}${address}`, { method, headers, body: json !== undefined ? JSON.stringify(json) : body })
      const kind = response.headers.get('content-type') ?? ''
      const payload = kind.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer())
      return { status: response.status, payload, data: payload?.data }
    }
    const api = (method, address, options) => call(true, method, `/api/admin/projects${address}`, options)
    const visitor = (address) => call(false, 'GET', `/api/website${address}`)
    try {
      // ---- Set-up: one project with five photos ----
      const id = (await api('POST', '', { json: { name: 'Stack check shop (internal name)', project_type: 'commercial_installation', internal_notes: 'Staff only.' } })).data?.id
      const picture = (color) => sharp({ create: { width: 1200, height: 900, channels: 3, background: color } }).jpeg().toBuffer()
      const upload = async (color) => (await api('POST', `/${id}/photos`, { body: await picture(color), type: 'image/jpeg' })).data?.id
      const [a, b, c, d, e] = [await upload({ r: 122, g: 90, b: 60 }), await upload({ r: 20, g: 80, b: 120 }), await upload({ r: 200, g: 200, b: 190 }),
        await upload({ r: 60, g: 60, b: 60 }), await upload({ r: 230, g: 220, b: 200 })]
      check('set-up through the real routes: one project, five photos in the private bucket', Boolean(id && a && b && c && d && e) && storage.buckets.get('project-photos')?.public === false)
      const W = `/${id}/website`
      const good = (changes = {}) => ({ title: 'A shop in the mall', description: 'A small shop, fitted out in six weeks.', category: 'commercial_installation',
        location: 'Pasig City', year: 2026, cover_photo_id: a, photo_ids: [a, b, c, d, e], ...changes })
      // The cover (a) is also the turnover photo where there is one; the bare
      // shell (b), the build-out (c) and "before" (d) belong to the journey
      // alone; "after" (e) is part of the gallery.
      const notes = { plan: 'Bare boards and scaffolding.', site: 'Counters and lights going in.', turnover: 'Open for business.', compare: 'The same corner, six weeks apart.' }
      const none = { plan: null, site: null, turnover: null, before: null, after: null }
      const threeOn = { ...none, plan: b, site: c, turnover: a, shown: true, notes }
      const twoOn = { ...none, plan: b, site: c, shown: true, notes: { ...notes, turnover: '' } }
      const twoOff = { ...twoOn, shown: false }
      const pairOn = { ...none, before: d, after: e, shown: true, notes: { plan: '', site: '', turnover: '', compare: notes.compare } }
      const oneAndPairOn = { ...pairOn, turnover: a, notes: { ...pairOn.notes, turnover: notes.turnover } }
      const oneOn = { ...none, turnover: a, shown: true, notes: { plan: '', site: '', turnover: notes.turnover, compare: '' } }
      const wordsOn = { ...none, shown: true, notes }
      const save = (expected, content) => api('PUT', W, { json: { expected_updated_at: expected, content } })
      const publish = (expected) => api('POST', `${W}/publish`, { json: { expected_updated_at: expected } })
      const slug = projectSlug(good().title)
      const pictures = async (ids) => (await Promise.all(ids.map((p) => visitor(`/project-photos/${p}`)))).map((r) => (r.status === 200 && Buffer.isBuffer(r.payload) && r.payload.length > 0 ? 200 : r.status))
      // What a visitor's page shows of a journey: the stages that have a photo, in their order, and the pair.
      const shownOf = (project) => { const shown = projectJourneyShown(project); return shown ? `${shown.stages.map((x) => `${x.key}=${x.photo_id}`).join(',')}|${shown.pair ? `${shown.pair.before}>${shown.pair.after}` : 'no pair'}` : 'not shown' }
      const draftAt = async () => (await api('GET', W)).data?.draft?.updated_at

      // ---- WITHOUT P7: the database as it is after W7 ----
      const plain = await save(null, good())
      check('without P7: a draft without a journey is saved as before, with exactly the seven fields', plain.status === 200 && same(plain.data.draft.content, good())
        && Object.keys(plain.data.draft.content).length === 7, JSON.stringify(plain.payload))
      const partial = await save(plain.data?.draft?.updated_at, good({ journey: twoOff }))
      check('without P7: a journey with two stages, switched OFF, is saved as before', partial.status === 200 && same(partial.data.draft.content, good({ journey: twoOff })), JSON.stringify(partial.payload))
      const full = await save(partial.data?.draft?.updated_at, good({ journey: threeOn }))
      check('without P7: a journey with all three stages, switched on, is saved as before', full.status === 200 && same(full.data.draft.content, good({ journey: threeOn })), JSON.stringify(full.payload))
      const at0 = full.data?.draft?.updated_at
      const early = { two: await save(at0, good({ journey: twoOn })), pair: await save(at0, good({ journey: pairOn })), oneAndPair: await save(at0, good({ journey: oneAndPairOn })) }
      const kept = await api('GET', W)
      check('without P7: a journey switched on with two stages, with the pair alone, or with one stage and the pair is refused with the plain hint (400 JOURNEY_NOT_READY), and the stored draft stays as it was',
        Object.values(early).every((r) => r.status === 400 && r.payload.code === 'JOURNEY_NOT_READY' && typeof r.payload.message === 'string' && r.payload.message.length > 0)
        && kept.data.draft.updated_at === at0 && same(kept.data.draft.content, good({ journey: threeOn })), JSON.stringify([early.two.payload, early.pair.payload, early.oneAndPair.payload]))
      const earlyOwn = { one: await save(at0, good({ journey: oneOn })), words: await save(at0, good({ journey: wordsOn })) }
      check('without P7: a journey switched on with one stage only, or with descriptions only, is refused by the backend\'s own check (400, not JOURNEY_NOT_READY); nothing saved',
        Object.values(earlyOwn).every((r) => r.status === 400 && r.payload.code !== 'JOURNEY_NOT_READY') && (await draftAt()) === at0, JSON.stringify([earlyOwn.one.payload, earlyOwn.words.payload]))
      const firstPublish = await publish(at0)
      const list0 = await visitor('/projects')
      const page0 = await visitor(`/projects/${slug}`)
      check('without P7: publishing works; visitors get the journey with its three stages', firstPublish.status === 200 && list0.status === 200 && list0.data.length === 1
        && same(list0.data[0].journey, threeOn) && list0.data[0].photo_count === 3 && page0.status === 200 && same(page0.data.journey, threeOn) && same(page0.data.photo_ids, [a, b, c, d, e])
        && shownOf(page0.data) === `plan=${b},site=${c},turnover=${a}|no pair` && (await pictures([a, b, c, d, e])).every((x) => x === 200), JSON.stringify([firstPublish.payload, list0.payload, page0.payload]))
      check('without P7: nothing went wrong unnoticed (the backend logged no error)', logged.length === 0, JSON.stringify(logged))

      // ---- The script is applied (throwaway database) ----
      const applied = sqlFile('p7_project_journey_two.sql')
      check('the "two or three" script applies to the database in use (a draft and a published project are stored, each with three stages switched on)', applied.status === 0 && functionText() === P7_TEXT, applied.err)

      // ---- WITH P7 ----
      const still = await api('GET', W)
      check('with P7: the stored draft and the published project are untouched', still.data.draft.updated_at === at0 && same(still.data.draft.content, good({ journey: threeOn }))
        && same(still.data.published.content, good({ journey: threeOn })), JSON.stringify(still.payload))
      const twoSaved = await save(at0, good({ journey: twoOn }))
      check('with P7: the same draft with two stages switched on is saved, stored exactly as sent (eight fields; the third stage empty)', twoSaved.status === 200 && same(twoSaved.data.draft.content, good({ journey: twoOn }))
        && Object.keys(twoSaved.data.draft.content).length === 8 && twoSaved.data.draft.content.journey.turnover === null, JSON.stringify(twoSaved.payload))
      const at1 = twoSaved.data?.draft?.updated_at
      const wrong = {
        'one stage (turnover), switched on': await save(at1, good({ journey: oneOn })),
        'one stage (bare shell), switched on': await save(at1, good({ journey: { ...none, plan: b, shown: true, notes: { plan: '', site: '', turnover: '', compare: '' } } })),
        'descriptions only, switched on': await save(at1, good({ journey: wordsOn })),
        'one stage and a "before" without an "after", switched on': await save(at1, good({ journey: { ...oneOn, before: d } })),
        'the same photo before and after, switched on': await save(at1, good({ journey: { ...pairOn, after: d } })),
        'one photo for both stages, switched on': await save(at1, good({ journey: { ...twoOn, site: b } })),
        'a stage photo that is not chosen for the website': await save(at1, good({ photo_ids: [a, b, d, e], journey: twoOn })),
        'the switch as a text': await save(at1, good({ journey: { ...twoOn, shown: 'yes' } })),
        'a place missing': await save(at1, good({ journey: { plan: b, site: c, turnover: null, before: null, shown: true, notes: twoOn.notes } })),
        'the earlier form (the five places only)': await save(at1, good({ journey: { ...none, plan: b, site: c } })),
      }
      check(`with P7: ${Object.keys(wrong).length} wrong journeys are refused by the backend's own check (400 each, never JOURNEY_NOT_READY), a journey switched on with one stage among them; nothing saved`,
        Object.values(wrong).every((r) => r.status === 400 && r.payload.code !== 'JOURNEY_NOT_READY') && (await draftAt()) === at1, Object.entries(wrong).map(([k, r]) => `${k}: ${r.status} ${r.payload.code ?? ''}`).join(', '))
      // Past the backend, with the person's own token straight at the API of
      // the database: the database decides the same way.
      const direct = await personClient(token).from('project_website').update({ content: good({ journey: oneOn }) }).eq('project_id', id).select('project_id')
      check('with P7: the database itself refuses a journey switched on with one stage (23514), asked directly with the person\'s own token; nothing saved', direct.error?.code === '23514' && (await draftAt()) === at1, JSON.stringify(direct.error ?? direct.data))
      const before = await visitor(`/projects/${slug}`)
      check('with P7: a saved draft changes nothing public (the published project still has its three stages)', before.status === 200 && same(before.data.journey, threeOn), JSON.stringify(before.payload))

      // Two stages, published.
      const second = await publish(at1)
      const list1 = await visitor('/projects')
      const page1 = await visitor(`/projects/${slug}`)
      check('with P7, two stages switched on: "Publish changes" works; the public list and the project page hand out the journey with exactly the two stages that have a photo (the third stage and the pair empty); all chosen photos are listed; the gallery count leaves out the two stage photos',
        second.status === 200 && same(second.data.published.content, good({ journey: twoOn })) && list1.data?.length === 1 && same(list1.data[0].journey, twoOn) && list1.data[0].photo_count === 3
        && page1.status === 200 && same(page1.data.journey, twoOn) && page1.data.journey.turnover === null && page1.data.journey.before === null && page1.data.journey.after === null
        && same(page1.data.photo_ids, [a, b, c, d, e]) && shownOf(page1.data) === `plan=${b},site=${c}|no pair` && shownOf(list1.data[0]) === `plan=${b},site=${c}|no pair`,
        JSON.stringify([second.payload, list1.payload, page1.payload]))
      const twoPictures = await pictures([a, b, c, d, e])
      check('with P7, two stages switched on: all five photos are handed to visitors, the two stage photos among them', twoPictures.every((x) => x === 200), twoPictures.join())
      const guarded = await api('DELETE', `/${id}/photos/${b}`)
      check('with P7, two stages switched on: a photo used in the published journey cannot be removed from the project (409 PHOTO_ON_WEBSITE)', guarded.status === 409 && guarded.payload.code === 'PHOTO_ON_WEBSITE'
        && storage.files.has(`project-photos/${b}.webp`), JSON.stringify(guarded.payload))

      // The pair alone.
      const pairSaved = await save(at1, good({ journey: pairOn }))
      const third = await publish(pairSaved.data?.draft?.updated_at)
      const list2 = await visitor('/projects')
      const page2 = await visitor(`/projects/${slug}`)
      check('with P7, the pair alone switched on: saved and published; visitors get the journey with no stage and the before/after pair with its description; the gallery count leaves out the "before" photo',
        pairSaved.status === 200 && same(pairSaved.data.draft.content, good({ journey: pairOn })) && third.status === 200 && same(list2.data?.[0]?.journey, pairOn) && list2.data[0].photo_count === 4
        && same(page2.data?.journey, pairOn) && same(page2.data.photo_ids, [a, b, c, d, e]) && shownOf(page2.data) === `|${d}>${e}` && page2.data.journey.notes.compare === notes.compare
        && (await pictures([a, b, c, d, e])).every((x) => x === 200), JSON.stringify([pairSaved.payload, third.payload, list2.payload, page2.payload]))

      // One stage and the pair.
      const mixedSaved = await save(pairSaved.data?.draft?.updated_at, good({ journey: oneAndPairOn }))
      const fourth = await publish(mixedSaved.data?.draft?.updated_at)
      const page3 = await visitor(`/projects/${slug}`)
      check('with P7, one stage and the pair switched on: saved and published; visitors get that one stage and the pair',
        mixedSaved.status === 200 && fourth.status === 200 && same(page3.data?.journey, oneAndPairOn) && shownOf(page3.data) === `turnover=${a}|${d}>${e}`
        && (await visitor('/projects')).data[0].photo_count === 4, JSON.stringify([mixedSaved.payload, fourth.payload, page3.payload]))

      // Two stages, switched off.
      const offSaved = await save(mixedSaved.data?.draft?.updated_at, good({ journey: twoOff }))
      const fifth = await publish(offSaved.data?.draft?.updated_at)
      const list4 = await visitor('/projects')
      const page4 = await visitor(`/projects/${slug}`)
      const offPictures = await pictures([a, b, c, d, e])
      const offText = JSON.stringify([list4.payload, page4.payload])
      check('with P7, two stages switched off: visitors get no journey; the two stage photos are missing from the public photo list and answer 404; no description and no id of theirs in what visitors get',
        offSaved.status === 200 && fifth.status === 200 && same(fifth.data.published.content, good({ journey: twoOff })) && list4.data[0].journey === null && list4.data[0].photo_count === 3
        && page4.data.journey === null && same(page4.data.photo_ids, [a, d, e]) && shownOf(page4.data) === 'not shown' && offPictures.join() === '200,404,404,200,200'
        && ![notes.plan, notes.site].some((note) => offText.includes(note)) && ![b, c].some((p) => offText.includes(p)), JSON.stringify([offSaved.payload, fifth.payload, list4.payload, page4.payload, offPictures]))

      // And on again: the state that is checked in the database below.
      const onAgain = await save(offSaved.data?.draft?.updated_at, good({ journey: twoOn }))
      const sixth = await publish(onAgain.data?.draft?.updated_at)
      const page5 = await visitor(`/projects/${slug}`)
      check('with P7: switched on again and published: the two stages are back for visitors', onAgain.status === 200 && sixth.status === 200 && same(page5.data?.journey, twoOn) && shownOf(page5.data) === `plan=${b},site=${c}|no pair`
        && (await pictures([b, c])).join() === '200,200', JSON.stringify([onAgain.payload, sixth.payload, page5.payload]))
      const internalWords = /internal|Staff only|created_by|updated_by|project_id/
      check('with P7: nothing internal in what visitors get', !internalWords.test(JSON.stringify([list1.payload, page1.payload, list2.payload, page2.payload, page3.payload, list4.payload, page4.payload, page5.payload])))
      check('with P7: nothing went wrong unnoticed (the backend logged no error)', logged.length === 0, JSON.stringify(logged))
      check('the database holds what the routes say: 1 project, 5 photos, 1 draft and 1 published copy, each with a journey switched on with two stages',
        sql(`SELECT concat_ws('/', (SELECT count(*) FROM public.projects), (SELECT count(*) FROM public.project_photos),
          (SELECT count(*) FROM public.project_website WHERE content #> '{journey,shown}' = 'true'::jsonb AND content #>> '{journey,turnover}' IS NULL AND content #>> '{journey,plan}' IS NOT NULL AND content #>> '{journey,site}' IS NOT NULL),
          (SELECT count(*) FROM public.project_published WHERE content #> '{journey,shown}' = 'true'::jsonb AND content #>> '{journey,turnover}' IS NULL AND content #>> '{journey,plan}' IS NOT NULL AND content #>> '{journey,site}' IS NOT NULL));`).out === '1/5/1/1')
      const held = sqlFile('p7_project_journey_two_rollback.sql')
      check('while that journey is stored, the rollback of P7 refuses to run', held.status !== 0 && /P7 rollback refused: 1 website draft\(s\) and 1 published project\(s\) have a Build Journey switched on with fewer than three stages/.test(held.err)
        && functionText() === P7_TEXT, held.err)
    } finally {
      await new Promise((resolve) => server.close(resolve))
      // Leave the throwaway database as it was found: no project rows, P7 rolled back.
      sql(empty)
      const back = functionText() === P7_TEXT ? sqlFile('p7_project_journey_two_rollback.sql') : { status: 0, err: '' }
      check('the throwaway database is left as it was found (project tables empty, P7 rolled back: the function has its P5 text)', back.status === 0 && functionText() === P5_TEXT, back.err)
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
