// Puts the REAL backend code in front of the throwaway W2 database:
//
//   node tools/website-sql/stack-check-w2.mjs
//
// supabase-js -> PostgREST -> PostgreSQL, the same path the backend uses
// against Supabase. Needs the bw-rehearsal-db container with W2 applied
// (setup-rehearsal.sh, then rehearse-w2.mjs). It starts one more throwaway
// container, bw-rehearsal-rest (the cached PostgREST image, no download),
// published on 127.0.0.1 only on a random port, and removes it at the end.
// Fake data only; random secrets that live in this process's memory only
// and are never printed. Never the local Supabase stack, never the shared
// database, and no .env.
//
// Checked: the public route (/api/website/content through the real router
// and the website's own loader), and the store methods the admin routes
// call: list, read, save, history, preview, publish, restore, discard, the
// error codes for a conflict and for refused content; and the photo path:
// the real photo service (sharp) and the real public photo route, with the
// published Photos document read from the database. The photo FILES go to
// a stand-in kept in memory (this throwaway setup has no Supabase Storage).
// Not covered: the
// sign-in step of the admin routes (Supabase Auth is not part of this
// check; the routes above the store are unit-tested with mocks).
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { loadSiteContent, builtInSiteContent } from '../../src/data/siteContent.js'
import { createWebsitePublicRouter } from '../../backend/routes/websitePublic.js'
import { mapWebsiteRpcError } from '../../backend/services/websiteCms.js'
import { createWebsiteContentStore } from '../../backend/services/websiteContentStore.js'
import { createWebsitePhotoStore } from '../../backend/services/websitePhotos.js'
import { websitePageKeys } from '../../shared/websiteContentSpec.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const sharp = requireBackend('sharp')
const DOCUMENTS = websitePageKeys.length + 2
// What a database with W2 holds: the text W2 seeded (fields added to the
// website later are not in it; the website's loader fills those in).
const seeded = { ...builtInSiteContent, ...structuredClone(W2_INPUTS.seed) }

// Stand-in for Supabase Storage: one private bucket kept in memory.
function memoryStorage() {
  const files = new Map()
  let bucket = null
  const missing = (message) => ({ data: null, error: { status: 404, message } })
  return {
    files,
    async getBucket() { return bucket ? { data: bucket, error: null } : missing('Bucket not found') },
    async createBucket(name, options) { bucket = { id: name, name, public: options.public }; return { data: { name }, error: null } },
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
    input: "SELECT (to_regprocedure('braunwork_private.website_validate_fields(jsonb, jsonb)') IS NOT NULL)::text || '/' || (SELECT count(*) FROM braunwork_private.website_documents);",
  })
  if (state.status !== 0 || state.out !== `true/${DOCUMENTS}`) throw new Error(`${DB} must be running with W2 applied (found: ${state.out || state.err})`)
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
    const photoStore = createWebsitePhotoStore({ storageClient: storage })
    app.use('/api/website', createWebsitePublicRouter({ enabled: true, store, logger: quiet, photoStore, publishedPhotosTtlMs: 0 }))
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
    const base = `http://127.0.0.1:${server.address().port}`
    const publicContent = async () => loadSiteContent({ fetchImpl: (url, init) => fetch(`${base}${url}`, init) })
    const rawPublic = async () => (await fetch(`${base}/api/website/content`)).json()
    try {
      // ---- Public route ----
      const first = await rawPublic()
      check(`public route: success with all ${DOCUMENTS} sections`, first.success === true && Object.keys(first.data).length === DOCUMENTS, Object.keys(first.data ?? {}).join(','))
      check('public route: every section equals the built-in website text', same(first.data, seeded))
      check('the website loader accepts it (no fallback needed)', same(await publicContent(), builtInSiteContent))

      // ---- Reads the admin routes use ----
      const list = await store.listDocuments({ actorId: ADMIN })
      check(`list: ${DOCUMENTS} documents`, !list.error && list.data.length === DOCUMENTS, list.error?.code)
      const before = await store.getDocument({ actorId: ADMIN, docKey: 'services' })
      check('read: the Services document with draft and published text', !before.error && same(before.data.draft_content, seeded.services) && before.data.draft_differs === false, before.error?.code)

      // ---- Save -> preview -> publish ----
      const services = structuredClone(seeded.services)
      services.heading = 'Stack check heading'
      services.products[2].description = 'Stack check description with ñ, “quotes” and \u{1F60D}.'
      const saved = await store.saveDraft({ actorId: ADMIN, docKey: 'services', expectedRevision: before.data.draft_revision, content: services, confirmFields: [] })
      check('save: draft stored (next revision)', !saved.error && saved.data.draft_revision === before.data.draft_revision + 1, saved.error?.code)
      const conflict = await store.saveDraft({ actorId: ADMIN, docKey: 'services', expectedRevision: before.data.draft_revision, content: services, confirmFields: [] })
      check('save with an old revision: conflict, shown as 409', conflict.error?.code === 'BW409' && mapWebsiteRpcError(conflict.error, { mutation: true }).status === 409, JSON.stringify(conflict.error))
      const refused = await store.saveDraft({ actorId: ADMIN, docKey: 'services', expectedRevision: saved.data.draft_revision, content: { ...services, heading: 'a <b> tag' }, confirmFields: [] })
      check('save with markup: refused by the database, shown as 400', refused.error?.code === '22023' && mapWebsiteRpcError(refused.error, { mutation: true }).status === 400, JSON.stringify(refused.error))
      const noAccess = await store.saveDraft({ actorId: STAFF, docKey: 'services', expectedRevision: saved.data.draft_revision, content: { ...services, heading: 'Other' }, confirmFields: [] })
      check('save by staff without website access: refused, shown as 403', noAccess.error?.code === '42501' && mapWebsiteRpcError(noAccess.error, { mutation: true }).status === 403, JSON.stringify(noAccess.error))
      check('public route: still the published text while a draft exists', same((await rawPublic()).data, seeded))
      const versions = await store.listVersions({ actorId: ADMIN, docKey: 'services', limit: 20 })
      check('history: the draft is listed with its changed fields', !versions.error && versions.data[0].is_draft === true && same(versions.data[0].changed_fields, ['heading', 'products']), JSON.stringify(versions.data?.[0]?.changed_fields))
      const preview = await store.openPreview({ actorId: ADMIN, docKey: 'services', expectedRevision: saved.data.draft_revision })
      check('preview: token issued for the saved draft', !preview.error && typeof preview.data.preview_token === 'string' && preview.data.version_id === saved.data.version_id, preview.error?.code)
      const version = await store.getVersion({ actorId: ADMIN, versionId: preview.data.version_id })
      check('preview: the version read returns exactly the saved text', !version.error && same(version.data.content, services), version.error?.code)
      const published = await store.publish({ actorId: ADMIN, docKey: 'services', previewToken: preview.data.preview_token })
      check('publish: accepted', !published.error && published.data.published_generation === 1, published.error?.code)
      const after = await publicContent()
      check('public route and website loader: the new Services text, everything else unchanged',
        same(after.services, services) && same({ ...after, services: null }, { ...builtInSiteContent, services: null }))
      const again = await store.publish({ actorId: ADMIN, docKey: 'services', previewToken: preview.data.preview_token })
      check('publish with a used preview: refused', Boolean(again.error), JSON.stringify(again.data))

      // ---- Restore and discard ----
      const seed = versions.data.at(-1)
      const restored = await store.restoreVersion({ actorId: ADMIN, docKey: 'services', sourceVersionId: seed.version_id, expectedRevision: saved.data.draft_revision })
      check('restore: the first version becomes the draft', !restored.error, restored.error?.code)
      const draftNow = await store.getDocument({ actorId: ADMIN, docKey: 'services' })
      check('restore: draft holds the built-in text again, the website still the published one',
        same(draftNow.data.draft_content, seeded.services) && same(draftNow.data.published_content, services))
      const discarded = await store.discardDraft({ actorId: ADMIN, docKey: 'services', expectedRevision: draftNow.data.draft_revision })
      const end = await store.getDocument({ actorId: ADMIN, docKey: 'services' })
      check('discard: draft equals the published text again', !discarded.error && end.data.draft_differs === false && same(end.data.draft_content, services), discarded.error?.code)

      // ---- A full-size Reviews document through the whole path ----
      const reviews = structuredClone(seeded.reviews)
      reviews.reviews = Array.from({ length: 30 }, (_, i) => ({ author: `Reviewer ${i + 1}`, quote: `Line one of review ${i + 1}.\n${'Kind words. '.repeat(100)}`.trim(), hidden: i % 7 === 0 }))
      const bigBefore = await store.getDocument({ actorId: ADMIN, docKey: 'reviews' })
      const big = await store.saveDraft({ actorId: ADMIN, docKey: 'reviews', expectedRevision: bigBefore.data.draft_revision, content: reviews, confirmFields: [] })
      check(`a large Reviews document (30 reviews, ${JSON.stringify(reviews).length} characters) is saved`, !big.error, big.error?.code)
      const bigPreview = await store.openPreview({ actorId: ADMIN, docKey: 'reviews', expectedRevision: big.data?.draft_revision })
      const bigPublished = await store.publish({ actorId: ADMIN, docKey: 'reviews', previewToken: bigPreview.data?.preview_token })
      check('large Reviews document: published and returned whole by the public route', !bigPublished.error && same((await publicContent()).reviews, reviews), bigPublished.error?.code)

      // ---- Photos: upload -> draft -> publish -> public photo route ----
      const picture = await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 122, g: 90, b: 60 } } })
        .withExif({ IFD0: { Make: 'Stack check camera' }, IFD3: { GPSLatitudeRef: 'N' } }).jpeg().toBuffer()
      const photo = await photoStore.save(picture)
      const storedMeta = await sharp(storage.files.get(`${photo.id}.webp`)).metadata()
      check('photo upload: stored as WebP without camera or location details', photo.width === 1200 && storedMeta.format === 'webp' && !storedMeta.exif && !storedMeta.xmp, JSON.stringify({ format: storedMeta.format, exif: Boolean(storedMeta.exif) }))
      const photoUrl = `${base}/api/website/photos/${photo.id}`
      check('public photo route: an uploaded but unpublished photo is not served', (await fetch(photoUrl)).status === 404)
      const photos = structuredClone(seeded.photos)
      photos.home_slides[0] = { image: photo.id, alt: 'Stack check photo', focus: 'top' }
      const photosBefore = await store.getDocument({ actorId: ADMIN, docKey: 'photos' })
      const photosSaved = await store.saveDraft({ actorId: ADMIN, docKey: 'photos', expectedRevision: photosBefore.data.draft_revision, content: photos, confirmFields: [] })
      check('photos: draft naming the uploaded photo is saved', !photosSaved.error, photosSaved.error?.code)
      check('public photo route: still not served while it is only in a draft', (await fetch(photoUrl)).status === 404)
      const badPhotos = structuredClone(photos)
      badPhotos.home_slides[1] = { image: 'not-a-photo-id', alt: '', focus: 'center' }
      const photosRefused = await store.saveDraft({ actorId: ADMIN, docKey: 'photos', expectedRevision: photosSaved.data?.draft_revision, content: badPhotos, confirmFields: [] })
      check('photos: a value that is not a photo ID is refused by the database', photosRefused.error?.code === '22023', JSON.stringify(photosRefused.error))
      const photosPreview = await store.openPreview({ actorId: ADMIN, docKey: 'photos', expectedRevision: photosSaved.data?.draft_revision })
      const photosPublished = await store.publish({ actorId: ADMIN, docKey: 'photos', previewToken: photosPreview.data?.preview_token })
      check('photos: published', !photosPublished.error, photosPublished.error?.code)
      const served = await fetch(photoUrl)
      const servedBytes = Buffer.from(await served.arrayBuffer())
      check('public photo route: the published photo is served as WebP, cacheable, no sniffing',
        served.status === 200 && served.headers.get('content-type') === 'image/webp' && /public/.test(served.headers.get('cache-control') ?? '') &&
        served.headers.get('x-content-type-options') === 'nosniff' && servedBytes.equals(storage.files.get(`${photo.id}.webp`)),
        `${served.status} ${served.headers.get('content-type')} ${served.headers.get('cache-control')}`)
      check('public route: the Photos document names the photo; the website loader accepts it', same((await rawPublic()).data.photos, photos) && (await publicContent()).photos.home_slides[0].image === photo.id)
      const photosNow = await store.getDocument({ actorId: ADMIN, docKey: 'photos' })
      const back = await store.saveDraft({ actorId: ADMIN, docKey: 'photos', expectedRevision: photosNow.data.draft_revision, content: seeded.photos, confirmFields: [] })
      const backPreview = await store.openPreview({ actorId: ADMIN, docKey: 'photos', expectedRevision: back.data?.draft_revision })
      const backPublished = await store.publish({ actorId: ADMIN, docKey: 'photos', previewToken: backPreview.data?.preview_token })
      check('public photo route: no longer served once the sample photo is published again', !backPublished.error && (await fetch(photoUrl)).status === 404, backPublished.error?.code)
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
  check('stack check ran to the end', false, error.message)
}
const failed = results.filter((x) => !x.ok)
console.log(results.map((x) => `${x.ok ? 'PASS' : 'FAIL'} ${x.name}${x.ok ? '' : ` :: ${x.detail}`}`).join('\n'))
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exitCode = failed.length ? 1 : 0
