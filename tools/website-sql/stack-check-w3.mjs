// Puts the REAL backend code in front of the throwaway database with W3:
//
//   node tools/website-sql/stack-check-w3.mjs
//
// supabase-js -> PostgREST -> PostgreSQL, the same path the backend uses
// against Supabase. Needs the bw-rehearsal-db container with W3 applied
// (setup-rehearsal.sh, rehearse-w2.mjs, then rehearse-w3.mjs). It starts
// one more throwaway container, bw-rehearsal-rest (the cached PostgREST
// image, no download), published on 127.0.0.1 only on a random port, and
// removes it at the end. Fake data only; random secrets that live in this
// process's memory only and are never printed. Never the local Supabase
// stack, never the shared database, and no .env.
//
// Checked: the core values and the Home video through the real content
// store and the real public routes: saved, previewed, published, read by
// the website's own loader; a document without the later fields still
// saves; and the video path with the REAL video service (ffmpeg on this
// PC cleans a small test clip): not served before it is published, served
// with byte ranges after, its still picture too, and gone again when it is
// taken out. The video FILES go to a stand-in kept in memory (this
// throwaway setup has no Supabase Storage). Not covered: the sign-in step
// of the admin routes (unit-tested with mocks).
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { loadSiteContent, builtInSiteContent } from '../../src/data/siteContent.js'
import { createWebsitePublicRouter } from '../../backend/routes/websitePublic.js'
import { mapWebsiteRpcError } from '../../backend/services/websiteCms.js'
import { createWebsiteContentStore } from '../../backend/services/websiteContentStore.js'
import { createWebsiteVideoStore } from '../../backend/services/websiteVideos.js'
import { websitePageKeys } from '../../shared/websiteContentSpec.js'
import { REPO } from './build-w2.mjs'

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const DOCUMENTS = websitePageKeys.length + 2
const SAMPLE = path.join(REPO, 'tools', 'browser-checks', 'fixtures', 'sample-video.mp4')

// Stand-in for Supabase Storage: one private bucket kept in memory.
function memoryStorage() {
  const files = new Map()
  let bucket = null
  const missing = (message) => ({ data: null, error: { status: 404, message } })
  return {
    files,
    get bucket() { return bucket },
    async getBucket() { return bucket ? { data: bucket, error: null } : missing('Bucket not found') },
    async createBucket(name, options) { bucket = { id: name, name, ...options }; return { data: { name }, error: null } },
    from() {
      return {
        async upload(file, data) { files.set(file, Buffer.from(data)); return { data: { path: file }, error: null } },
        async download(file) { return files.has(file) ? { data: new Blob([files.get(file)]), error: null } : missing('Object not found') },
      }
    },
  }
}

const DB = 'bw-rehearsal-db'
const REST = 'bw-rehearsal-rest'
const REST_IMAGE = 'public.ecr.aws/supabase/postgrest:v16.6'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) }) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const docker = (args, { input, env } = {}) => {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', windowsHide: true, env: { ...process.env, ...env } })
  return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const b64 = (value) => Buffer.from(value).toString('base64url')
function serviceToken(secret) {
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = b64(JSON.stringify({ role: 'service_role', iss: 'rehearsal', exp: Math.floor(Date.now() / 1000) + 3600 }))
  return `${head}.${body}.${crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`
}
const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v)
const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b))

async function main() {
  const state = docker(['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], {
    input: "SELECT (SELECT pg_get_constraintdef(c.oid) LIKE '%''home_video''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text || '/' || (SELECT count(*) FROM braunwork_private.website_documents);",
  })
  if (state.status !== 0 || state.out !== `true/${DOCUMENTS}`) throw new Error(`${DB} must be running with W3 applied (found: ${state.out || state.err})`)
  if (docker(['image', 'inspect', REST_IMAGE]).status !== 0) throw new Error(`${REST_IMAGE} is not cached locally (no download is allowed)`)

  // A password for the API login role of the throwaway database, and a
  // signing secret. Both random, both only in memory.
  const password = crypto.randomBytes(24).toString('hex')
  const secret = crypto.randomBytes(48).toString('hex')
  const set = docker(['exec', '-i', DB, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1'], {
    input: `ALTER ROLE authenticator PASSWORD '${password}';`,
  })
  if (set.status !== 0) throw new Error('could not prepare the API login role of the throwaway database')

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
    const port = Number(binding[0]?.split(':')[1])
    const restUrl = `http://127.0.0.1:${port}`
    const token = serviceToken(secret)

    // supabase-js asks <url>/rest/v1/...; PostgREST itself serves at /.
    const client = createClient(restUrl, token, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(String(input).replace(`${restUrl}/rest/v1/`, `${restUrl}/`), init) },
    })
    let ready = false
    for (let i = 0; i < 60 && !ready; i++) {
      const probe = await client.rpc('website_get_published', {})
      ready = !probe.error
      if (!ready) await sleep(500)
    }
    check('PostgREST answers with the website functions', ready)
    if (!ready) return

    const store = createWebsiteContentStore(client)
    const quiet = { error() {}, warn() {}, info() {}, log() {} }
    const app = express()
    const storage = memoryStorage()
    const videoStore = createWebsiteVideoStore({ storageClient: storage })
    app.use('/api/website', createWebsitePublicRouter({ enabled: true, store, logger: quiet, videoStore, publishedPhotosTtlMs: 0 }))
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
    const base = `http://127.0.0.1:${server.address().port}`
    const publicContent = async () => loadSiteContent({ fetchImpl: (url, init) => fetch(`${base}${url}`, init) })
    const rawPublic = async () => (await fetch(`${base}/api/website/content`)).json()
    const publish = async (docKey, revision) => {
      const preview = await store.openPreview({ actorId: ADMIN, docKey, expectedRevision: revision })
      if (preview.error) return preview
      return store.publish({ actorId: ADMIN, docKey, previewToken: preview.data.preview_token })
    }
    try {
      const first = await rawPublic()
      check(`public route: success with all ${DOCUMENTS} sections`, first.success === true && Object.keys(first.data).length === DOCUMENTS, Object.keys(first.data ?? {}).join(','))

      // ---- Services: a document W3 does not touch ----
      const servicesDoc = await store.getDocument({ actorId: ADMIN, docKey: 'services' })
      const services = { ...structuredClone(servicesDoc.data.draft_content), heading: 'Stack check W3 heading' }
      const servicesSaved = await store.saveDraft({ actorId: ADMIN, docKey: 'services', expectedRevision: servicesDoc.data.draft_revision, content: services, confirmFields: [] })
      check('services (untouched by W3): a draft is saved as before', !servicesSaved.error, servicesSaved.error?.code)
      const servicesRefused = await store.saveDraft({ actorId: ADMIN, docKey: 'services', expectedRevision: servicesSaved.data?.draft_revision, content: { ...services, core_values: [] }, confirmFields: [] })
      check('services: a later field of another document is refused, shown as 400', servicesRefused.error?.code === '22023' && mapWebsiteRpcError(servicesRefused.error, { mutation: true }).status === 400, JSON.stringify(servicesRefused.error))

      // ---- About: the core values ----
      const aboutDoc = await store.getDocument({ actorId: ADMIN, docKey: 'about' })
      const about = structuredClone(aboutDoc.data.draft_content)
      about.core_values_label = 'Stack check values'
      about.core_values_title = builtInSiteContent.about.core_values_title
      about.core_values = structuredClone(builtInSiteContent.about.core_values)
      about.core_values[0].internal = 'Stack check text for the internal team, with ñ, “quotes” and \u{1F60D}.'
      const aboutSaved = await store.saveDraft({ actorId: ADMIN, docKey: 'about', expectedRevision: aboutDoc.data.draft_revision, content: about, confirmFields: [] })
      check('about: a draft with the core values is saved', !aboutSaved.error && aboutSaved.data.draft_revision === aboutDoc.data.draft_revision + 1, aboutSaved.error?.code)
      const aboutBad = await store.saveDraft({ actorId: ADMIN, docKey: 'about', expectedRevision: aboutSaved.data?.draft_revision, content: { ...about, core_values: [{ title: 'T', internal: 'I' }] }, confirmFields: [] })
      check('about: a core value without its second text is refused by the database, shown as 400', aboutBad.error?.code === '22023' && mapWebsiteRpcError(aboutBad.error, { mutation: true }).status === 400, JSON.stringify(aboutBad.error))
      const aboutStaff = await store.saveDraft({ actorId: STAFF, docKey: 'about', expectedRevision: aboutSaved.data?.draft_revision, content: { ...about, core_values_label: 'Other' }, confirmFields: [] })
      check('about: staff without website access is refused, shown as 403', aboutStaff.error?.code === '42501' && mapWebsiteRpcError(aboutStaff.error, { mutation: true }).status === 403, JSON.stringify(aboutStaff.error))
      const aboutVersions = await store.listVersions({ actorId: ADMIN, docKey: 'about', limit: 20 })
      check('about: history lists the draft with the later fields as changed', !aboutVersions.error && aboutVersions.data[0].is_draft === true
        && ['core_values', 'core_values_label'].every((f) => aboutVersions.data[0].changed_fields.includes(f)), JSON.stringify(aboutVersions.data?.[0]?.changed_fields))
      const beforePublish = await rawPublic()
      check('about: the public route still shows the published text while it is a draft', !same(beforePublish.data.about, about))
      const aboutPublished = await publish('about', aboutSaved.data?.draft_revision)
      check('about: published', !aboutPublished.error, aboutPublished.error?.code)
      const afterAbout = await publicContent()
      check('public route and website loader: the core values as saved, both texts of each value', same(afterAbout.about, about) && same((await rawPublic()).data.about, about)
        && afterAbout.about.core_values.every((v) => v.internal && v.external))

      // ---- Photos: the Home video ----
      const photosDoc = await store.getDocument({ actorId: ADMIN, docKey: 'photos' })
      const uploaded = await videoStore.save(fs.readFileSync(SAMPLE))
      const storedVideo = storage.files.get(`${uploaded.id}.mp4`)
      const storedPoster = storage.files.get(`${uploaded.id}.jpg`)
      check('video upload: cleaned by ffmpeg and stored with its still picture in a private bucket', Boolean(storedVideo) && Boolean(storedPoster) && storage.bucket?.public === false
        && storedVideo.subarray(4, 8).toString('latin1') === 'ftyp' && storedPoster[0] === 0xff && storedPoster[1] === 0xd8 && uploaded.width === 640 && uploaded.seconds >= 2,
      JSON.stringify({ ...uploaded, bucket: storage.bucket }))
      const videoUrl = `${base}/api/website/videos/${uploaded.id}`
      check('public video route: an uploaded but unpublished video is not served (nor its still picture)', (await fetch(videoUrl)).status === 404 && (await fetch(`${videoUrl}/poster`)).status === 404)
      const photos = structuredClone(photosDoc.data.draft_content)
      photos.home_video = [{ video: uploaded.id, alt: 'Stack check video', caption: 'Stack check caption' }]
      const photosSaved = await store.saveDraft({ actorId: ADMIN, docKey: 'photos', expectedRevision: photosDoc.data.draft_revision, content: photos, confirmFields: [] })
      check('photos: a draft naming the uploaded video is saved', !photosSaved.error, photosSaved.error?.code)
      check('public video route: still not served while it is only in a draft', (await fetch(videoUrl)).status === 404)
      const photosBad = await store.saveDraft({ actorId: ADMIN, docKey: 'photos', expectedRevision: photosSaved.data?.draft_revision, content: { ...photos, home_video: [{ video: 'clip.mp4', alt: '', caption: '' }] }, confirmFields: [] })
      check('photos: a value that is not a video ID is refused by the database', photosBad.error?.code === '22023', JSON.stringify(photosBad.error))
      const photosPublished = await publish('photos', photosSaved.data?.draft_revision)
      check('photos: published', !photosPublished.error, photosPublished.error?.code)
      const whole = await fetch(videoUrl)
      const wholeBytes = Buffer.from(await whole.arrayBuffer())
      check('public video route: the published video is served as MP4, cacheable, no sniffing, ranges offered',
        whole.status === 200 && whole.headers.get('content-type') === 'video/mp4' && /public/.test(whole.headers.get('cache-control') ?? '')
        && whole.headers.get('x-content-type-options') === 'nosniff' && whole.headers.get('accept-ranges') === 'bytes' && wholeBytes.equals(storedVideo),
        `${whole.status} ${whole.headers.get('content-type')} ${whole.headers.get('cache-control')} ${whole.headers.get('accept-ranges')}`)
      const part = await fetch(videoUrl, { headers: { Range: 'bytes=100-299' } })
      const partBytes = Buffer.from(await part.arrayBuffer())
      check('public video route: a byte range is answered with exactly that part (206)', part.status === 206
        && part.headers.get('content-range') === `bytes 100-299/${storedVideo.length}` && partBytes.equals(storedVideo.subarray(100, 300)), `${part.status} ${part.headers.get('content-range')}`)
      const beyond = await fetch(videoUrl, { headers: { Range: `bytes=${storedVideo.length + 10}-` } })
      check('public video route: a range past the end is refused (416)', beyond.status === 416, String(beyond.status))
      const poster = await fetch(`${videoUrl}/poster`)
      check('public video route: the still picture is served as JPEG', poster.status === 200 && poster.headers.get('content-type') === 'image/jpeg' && Buffer.from(await poster.arrayBuffer()).equals(storedPoster), `${poster.status} ${poster.headers.get('content-type')}`)
      check('public video route: another ID and a malformed ID are not served', (await fetch(`${base}/api/website/videos/${crypto.randomUUID()}`)).status === 404
        && (await fetch(`${base}/api/website/videos/not-an-id`)).status === 404)
      check('public route and website loader: the Photos document names the video', same((await publicContent()).photos.home_video, photos.home_video))
      const photosNow = await store.getDocument({ actorId: ADMIN, docKey: 'photos' })
      const back = await store.saveDraft({ actorId: ADMIN, docKey: 'photos', expectedRevision: photosNow.data.draft_revision, content: { ...photos, home_video: [{ video: '', alt: '', caption: '' }] }, confirmFields: [] })
      const backPublished = await publish('photos', back.data?.draft_revision)
      check('public video route: no longer served once the video is taken out and that is published', !backPublished.error && (await fetch(videoUrl)).status === 404 && (await fetch(`${videoUrl}/poster`)).status === 404, backPublished.error?.code)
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
