// Puts the REAL backend code of the project Website tab and the public
// Portfolio in front of the throwaway database, first WITHOUT the second
// Build Journey script (P4: the switch and the descriptions) and then WITH
// it:
//
//   node tools/projects-sql/stack-check-p4.mjs
//
// HTTP request -> the real routes (backend/routes/projects.js with its
// website routes, backend/routes/portfolioPublic.js, the real sign-in
// middleware) -> the real stores (projectStore with the person's own token;
// portfolioStore with the service key) -> supabase-js -> PostgREST ->
// PostgreSQL.
//
// Why both states: the backend and the website carry the switch and the
// descriptions before the database does. Without P4 (the database as it is
// after P3) everything else must work as before and a journey must be
// refused with a plain hint (400 JOURNEY_NOT_READY); with P4 a journey is
// saved; while its switch is off visitors get no journey and not the photos
// that belong to it alone; switched on, they get it with its descriptions.
//
// Needs the bw-rehearsal-db container with the Build Journey script (P3)
// applied and P4 NOT applied (as rehearse-p4.mjs leaves it). It empties the
// project tables, applies P4 itself half-way and rolls it back at the end.
// It starts one more throwaway container, bw-rehearsal-rest (the cached
// PostgREST image, no download), published on 127.0.0.1 only on a random
// port, and removes it at the end. Fake data only; random secrets that live
// in this process's memory only and are never printed. Never the local
// Supabase stack, never the shared database, and no .env.
//
// Stand-ins, as in stack-check-p2.mjs: "who is this token?" is answered by
// checking the token's signature, and photo files go to a private bucket
// kept in memory.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPortfolioPublicRouter } from '../../backend/routes/portfolioPublic.js'
import { createProjectsRouter } from '../../backend/routes/projects.js'
import { createPortfolioStore } from '../../backend/services/portfolioStore.js'
import { createWebsitePhotoStore } from '../../backend/services/websitePhotos.js'
import { emptyProjectJourney, projectSlug, projectWebsiteLimits } from '../../shared/projectWebsiteSpec.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const sharp = requireBackend('sharp')

const DB = 'bw-rehearsal-db'
const REST = 'bw-rehearsal-rest'
const REST_IMAGE = 'public.ecr.aws/supabase/postgrest:v16.6'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const P3_TEXT = 'ef39b60f78dc82e67227ea31e186255c'
const P4_TEXT = '33a56a9055996debe4a6d7df319e324a'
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
  const state = sql(`SELECT concat_ws('/', to_regclass('public.project_published') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE id = '${ADMIN}' AND role = 'admin' AND is_active),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%');`)
  if (state.status !== 0 || state.out !== 't/1/t') throw new Error(`${DB} must be running with the project website script applied and the fake administrator (found: ${state.out || state.err})`)
  if (functionText() !== P3_TEXT) throw new Error(`${DB} must have the Build Journey script (P3) applied and its second script (P4) not yet (run backend/sql/p4_project_journey_notes_rollback.sql in it first)`)
  if (docker(['image', 'inspect', REST_IMAGE]).status !== 0) throw new Error(`${REST_IMAGE} is not cached locally (no download is allowed)`)
  // A clean start (throwaway container only).
  const empty = 'DELETE FROM public.project_published;\nDELETE FROM public.project_website;\nDELETE FROM public.project_photos;\nDELETE FROM public.projects;'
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
    const portfolioStore = createPortfolioStore(serviceClient) // as server.js makes it, with its 15 s memory
    const supabase = { auth: { async getUser(token) { const user = whoIs(secret, token); return user ? { data: { user }, error: null } : { data: { user: null }, error: { status: 401 } } } } }
    // The backend with the website side switched on, wired as in server.js.
    const app = express()
    app.locals.supabase = supabase
    app.locals.createAuthenticatedSupabaseClient = personClient
    app.use('/api/admin/projects', createProjectsRouter({ enabled: true, photoStore, logger, portfolioEnabled: true, onPublishedChange: () => portfolioStore.clear() }))
    app.use('/api/website', createPortfolioPublicRouter({ enabled: true, store: portfolioStore, photoStore, logger, rateLimitMax: 100000, photoRateLimitMax: 100000 }))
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
      const id = (await api('POST', '', { json: { name: 'Stack check house (internal name)', project_type: 'residential_construction', internal_notes: 'Staff only.' } })).data?.id
      const picture = (color) => sharp({ create: { width: 1200, height: 900, channels: 3, background: color } }).jpeg().toBuffer()
      const upload = async (color) => (await api('POST', `/${id}/photos`, { body: await picture(color), type: 'image/jpeg' })).data?.id
      const [a, b, c, d, e] = [await upload({ r: 122, g: 90, b: 60 }), await upload({ r: 20, g: 80, b: 120 }), await upload({ r: 200, g: 200, b: 190 }),
        await upload({ r: 60, g: 60, b: 60 }), await upload({ r: 230, g: 220, b: 200 })]
      check('set-up through the real routes: one project, five photos in the private bucket', Boolean(id && a && b && c && d && e) && storage.buckets.get('project-photos')?.public === false)
      const W = `/${id}/website`
      const good = (changes = {}) => ({ title: 'A house in Imus', description: 'Two storeys for a family of five.', category: 'residential_construction',
        location: 'Imus, Cavite', year: 2025, cover_photo_id: a, photo_ids: [a, b, c, d, e], ...changes })
      // The cover is also the turnover photo; plan, site and "before" belong
      // to the journey alone (b, c, d); "after" (e) is part of the gallery.
      const notes = { plan: 'Drawings and permits.', site: 'Structure and roofing.', turnover: 'Keys handed over.', compare: 'The same corner, a year apart.' }
      const journeyOff = { plan: b, site: c, turnover: a, before: d, after: e, shown: false, notes }
      const journeyOn = { ...journeyOff, shown: true }
      const fivePlaces = { plan: b, site: c, turnover: a, before: d, after: e } // the form of P3
      const save = (expected, content) => api('PUT', W, { json: { expected_updated_at: expected, content } })
      const publish = (expected) => api('POST', `${W}/publish`, { json: { expected_updated_at: expected } })
      const slug = projectSlug(good().title)
      const pictures = async (ids) => (await Promise.all(ids.map((p) => visitor(`/project-photos/${p}`)))).map((r) => (r.status === 200 && Buffer.isBuffer(r.payload) && r.payload.length > 0 ? 200 : r.status))

      // ---- WITHOUT the second script: the database as it is after P3 ----
      const plain = await save(null, good())
      check('without P4: a draft without a journey is saved as before, with exactly the seven fields', plain.status === 200 && same(plain.data.draft.content, good())
        && Object.keys(plain.data.draft.content).length === 7, JSON.stringify(plain.payload))
      const unset = await save(plain.data?.draft?.updated_at, good({ journey: emptyProjectJourney() }))
      check('without P4: a journey with nothing in it is not stored at all (still seven fields)', unset.status === 200 && Object.keys(unset.data.draft.content).length === 7
        && !('journey' in unset.data.draft.content), JSON.stringify(unset.payload))
      const at0 = unset.data?.draft?.updated_at
      const early = await save(at0, good({ journey: journeyOff }))
      const earlyOn = await save(at0, good({ journey: journeyOn }))
      const kept = await api('GET', W)
      check('without P4: a draft WITH a journey (switched off or on) is refused with the plain hint (400 JOURNEY_NOT_READY), and the stored draft stays as it was',
        early.status === 400 && early.payload.code === 'JOURNEY_NOT_READY' && earlyOn.status === 400 && earlyOn.payload.code === 'JOURNEY_NOT_READY'
        && typeof early.payload.message === 'string' && early.payload.message.length > 0 && kept.data.draft.updated_at === at0 && same(kept.data.draft.content, good()), JSON.stringify([early.payload, earlyOn.payload, kept.payload]))
      const oldForm = await save(at0, good({ journey: fivePlaces }))
      check('without P4: the earlier form of a journey (the five places only) is no longer taken by the backend (400, not JOURNEY_NOT_READY); nothing saved',
        oldForm.status === 400 && oldForm.payload.code !== 'JOURNEY_NOT_READY' && (await api('GET', W)).data.draft.updated_at === at0, JSON.stringify(oldForm.payload))
      const firstPublish = await publish(at0)
      const list0 = await visitor('/projects')
      const page0 = await visitor(`/projects/${slug}`)
      check('without P4: publishing works; visitors get the project without a journey and with the whole gallery', firstPublish.status === 200 && list0.status === 200 && list0.data.length === 1
        && list0.data[0].journey === null && list0.data[0].photo_count === 5 && page0.status === 200 && page0.data.journey === null && same(page0.data.photo_ids, [a, b, c, d, e])
        && (await pictures([a, b, c, d, e])).every((x) => x === 200), JSON.stringify([firstPublish.payload, list0.payload, page0.payload]))
      check('without P4: nothing went wrong unnoticed (the backend logged no error)', logged.length === 0, JSON.stringify(logged))

      // ---- The script is applied (throwaway database) ----
      const applied = sqlFile('p4_project_journey_notes.sql')
      check('the second Build Journey script applies to the database in use (a draft and a published project are stored, neither with a journey)', applied.status === 0 && functionText() === P4_TEXT, applied.err)

      // ---- WITH the second script ----
      const still = await api('GET', W)
      check('with P4: the stored draft and the published project are untouched', still.data.draft.updated_at === at0 && same(still.data.draft.content, good())
        && same(still.data.published.content, good()), JSON.stringify(still.payload))
      const offSaved = await save(at0, good({ journey: journeyOff }))
      check('with P4: the same draft with a journey (switched off, four descriptions) is saved, stored exactly as sent (eight fields)', offSaved.status === 200 && same(offSaved.data.draft.content, good({ journey: journeyOff }))
        && Object.keys(offSaved.data.draft.content).length === 8, JSON.stringify(offSaved.payload))
      const at1 = offSaved.data?.draft?.updated_at
      const tooLong = 'x'.repeat(projectWebsiteLimits.journeyNote + 1)
      const wrong = {
        'a photo that is not chosen for the website': await save(at1, good({ photo_ids: [a, b, c, d], journey: journeyOff })),
        'one photo for two stages': await save(at1, good({ journey: { ...journeyOff, site: b } })),
        'a "before" without an "after"': await save(at1, good({ journey: { ...journeyOff, after: null } })),
        'the same photo before and after': await save(at1, good({ journey: { ...journeyOff, after: d } })),
        'an unknown place': await save(at1, good({ journey: { ...journeyOff, handover: a } })),
        'a place missing': await save(at1, good({ journey: { plan: b, site: c, turnover: a, before: d, shown: false, notes } })),
        'something that is not a photo ID': await save(at1, good({ journey: { ...journeyOff, plan: 'photo-b' } })),
        'switched on with a stage missing': await save(at1, good({ journey: { ...journeyOn, site: null } })),
        'the switch as a text': await save(at1, good({ journey: { ...journeyOff, shown: 'yes' } })),
        'a description that is too long': await save(at1, good({ journey: { ...journeyOff, notes: { ...notes, plan: tooLong } } })),
        'a description with a line break inside': await save(at1, good({ journey: { ...journeyOff, notes: { ...notes, site: 'one\ntwo' } } })),
        'a description missing': await save(at1, good({ journey: { ...journeyOff, notes: { plan: '', site: '', turnover: '' } } })),
        'the earlier form (the five places only)': await save(at1, good({ journey: fivePlaces })),
      }
      check(`with P4: ${Object.keys(wrong).length} wrong journeys are refused (400 each, never JOURNEY_NOT_READY), nothing saved`, Object.values(wrong).every((r) => r.status === 400 && r.payload.code !== 'JOURNEY_NOT_READY')
        && (await api('GET', W)).data.draft.updated_at === at1, Object.entries(wrong).map(([k, r]) => `${k}: ${r.status} ${r.payload.code ?? ''}`).join(', '))
      const before = await visitor(`/projects/${slug}`)
      check('with P4: a saved draft changes nothing public (the published project still has no journey and its whole gallery)', before.status === 200 && before.data.journey === null
        && same(before.data.photo_ids, [a, b, c, d, e]), JSON.stringify(before.payload))

      // Published with the switch OFF.
      const second = await publish(at1)
      const list1 = await visitor('/projects')
      const page1 = await visitor(`/projects/${slug}`)
      check('with P4, switch off: "Publish changes" stores the journey with the published copy, but visitors get no journey; the photos that belong to the journey alone (plan, site, "before") are missing from the public photo list',
        second.status === 200 && same(second.data.published.content, good({ journey: journeyOff })) && list1.data?.length === 1 && list1.data[0].journey === null && list1.data[0].photo_count === 2
        && page1.status === 200 && page1.data.journey === null && same(page1.data.photo_ids, [a, e]), JSON.stringify([second.payload, list1.payload, page1.payload]))
      const offPictures = await pictures([a, b, c, d, e])
      check('with P4, switch off: the public photo route answers 404 for those three photos and hands out the other two', offPictures.join() === '200,404,404,404,200', offPictures.join())
      const offText = JSON.stringify([list1.payload, page1.payload])
      check('with P4, switch off: no description of the journey and no id of its three photos in what visitors get', !Object.values(notes).some((note) => offText.includes(note)) && ![b, c, d].some((p) => offText.includes(p)))
      const guardedOff = await api('DELETE', `/${id}/photos/${b}`)
      check('with P4, switch off: a photo of the stored journey still cannot be removed from the project (409 PHOTO_ON_WEBSITE)', guardedOff.status === 409 && guardedOff.payload.code === 'PHOTO_ON_WEBSITE'
        && storage.files.has(`project-photos/${b}.webp`), JSON.stringify(guardedOff.payload))

      // Switched ON.
      const padded = await save(at1, good({ journey: { ...journeyOn, notes: { ...notes, compare: `  ${notes.compare} ` } } }))
      check('with P4: switching on is saved; a description with spaces around it is stored without them', padded.status === 200 && same(padded.data.draft.content, good({ journey: journeyOn })), JSON.stringify(padded.payload))
      const at2 = padded.data?.draft?.updated_at
      const between = await visitor(`/projects/${slug}`)
      check('with P4: the saved switch changes nothing public until it is published', between.status === 200 && between.data.journey === null && same(between.data.photo_ids, [a, e])
        && (await pictures([b, c, d])).join() === '404,404,404', JSON.stringify(between.payload))
      const third = await publish(at2)
      const list2 = await visitor('/projects')
      const page2 = await visitor(`/projects/${slug}`)
      check('with P4, switch on: "Publish changes" puts the journey with its four descriptions on the public list and the project page; all chosen photos are listed; the gallery count leaves out the plan, site and "before" photos',
        third.status === 200 && same(third.data.published.content, good({ journey: journeyOn })) && same(list2.data?.[0]?.journey, journeyOn) && list2.data[0].photo_count === 2
        && same(page2.data?.journey, journeyOn) && same(page2.data.photo_ids, [a, b, c, d, e]), JSON.stringify([third.payload, list2.payload, page2.payload]))
      const onPictures = await pictures([a, b, c, d, e])
      check('with P4, switch on: all five photos are handed to visitors, the journey photos among them', onPictures.every((x) => x === 200), onPictures.join())
      const internalWords = /internal|Staff only|created_by|updated_by|project_id/
      check('with P4: nothing internal in what visitors get', !internalWords.test(JSON.stringify([list1.payload, page1.payload, list2.payload, page2.payload])))
      const guarded = await api('DELETE', `/${id}/photos/${b}`)
      check('with P4, switch on: a photo used in the published journey cannot be removed from the project (409 PHOTO_ON_WEBSITE)', guarded.status === 409 && guarded.payload.code === 'PHOTO_ON_WEBSITE'
        && storage.files.has(`project-photos/${b}.webp`), JSON.stringify(guarded.payload))

      // Off again, then taken out.
      const offAgain = await save(at2, good({ journey: journeyOff }))
      const fourth = await publish(offAgain.data?.draft?.updated_at)
      const page3 = await visitor(`/projects/${slug}`)
      check('with P4: switched off again and published: the journey and its three photos are gone for visitors, and stay stored for staff', offAgain.status === 200 && fourth.status === 200
        && same(fourth.data.published.content, good({ journey: journeyOff })) && page3.status === 200 && page3.data.journey === null && same(page3.data.photo_ids, [a, e])
        && (await pictures([a, b, c, d, e])).join() === '200,404,404,404,200', JSON.stringify([offAgain.payload, fourth.payload, page3.payload]))
      const without = await save(offAgain.data?.draft?.updated_at, good())
      const fifth = await publish(without.data?.draft?.updated_at)
      const page4 = await visitor(`/projects/${slug}`)
      check('with P4: the journey can be taken out altogether (draft and published copy back to seven fields; visitors get no journey and the whole gallery again)', without.status === 200
        && Object.keys(without.data.draft.content).length === 7 && fifth.status === 200 && Object.keys(fifth.data.published.content).length === 7 && page4.status === 200 && page4.data.journey === null
        && same(page4.data.photo_ids, [a, b, c, d, e]) && (await visitor('/projects')).data[0].photo_count === 5 && (await pictures([a, b, c, d, e])).every((x) => x === 200),
      JSON.stringify([without.payload, fifth.payload, page4.payload]))
      check('with P4: nothing went wrong unnoticed (the backend logged no error)', logged.length === 0, JSON.stringify(logged))
      check('the database holds what the routes say: 1 project, 1 draft and 1 published copy, none with a journey',
        sql(`SELECT concat_ws('/', (SELECT count(*) FROM public.projects), (SELECT count(*) FROM public.project_website WHERE NOT content ? 'journey'),
          (SELECT count(*) FROM public.project_published WHERE NOT content ? 'journey'), (SELECT count(*) FROM public.project_photos));`).out === '1/1/1/5')
    } finally {
      await new Promise((resolve) => server.close(resolve))
      // Leave the throwaway database as it was found: no project rows, P4 rolled back.
      sql(empty)
      const back = functionText() === P4_TEXT ? sqlFile('p4_project_journey_notes_rollback.sql') : { status: 0, err: '' }
      check('the throwaway database is left as it was found (project tables empty, P4 rolled back: the function has its P3 text)', back.status === 0 && functionText() === P3_TEXT, back.err)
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
