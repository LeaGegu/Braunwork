// Puts the REAL backend code in front of the throwaway database with W4:
//
//   node tools/website-sql/stack-check-w4.mjs
//
// supabase-js -> PostgREST -> PostgreSQL, the same path the backend uses
// against Supabase. Needs the bw-rehearsal-db container with W4 applied
// (the chain of rehearse-w4.mjs, which leaves W4 applied). It starts one
// more throwaway container, bw-rehearsal-rest (the cached PostgREST image,
// no download), published on 127.0.0.1 only on a random port, and removes
// it at the end. Fake data only; random secrets that live in this
// process's memory only and are never printed. Never the local Supabase
// stack, never the shared database, and no .env.
//
// Checked: the further pictures of services and materials through the real
// content store, the backend's own content check, the real photo service
// (sharp) and the real public routes: a Photos document without the new
// fields still saves and the website's loader fills them in; further
// pictures are saved, refused when they break a rule, previewed and
// published; an uploaded picture is not served before the Photos document
// that names it is published, served after, and gone again when it is
// taken out; and a Photos document between the earlier and the new size
// limit is saved and published. The photo FILES go to a stand-in kept in
// memory (this throwaway setup has no Supabase Storage). Not covered: the
// sign-in step of the admin routes (unit-tested with mocks).
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { loadSiteContent } from '../../src/data/siteContent.js'
import { createWebsitePublicRouter } from '../../backend/routes/websitePublic.js'
import { mapWebsiteRpcError, validateWebsiteContent } from '../../backend/services/websiteCms.js'
import { createWebsiteContentStore } from '../../backend/services/websiteContentStore.js'
import { createWebsitePhotoStore } from '../../backend/services/websitePhotos.js'
import { jsonbTextLength, websitePageKeys } from '../../shared/websiteContentSpec.js'
import { REPO } from './build-w2.mjs'
import { W4_INPUTS, moreFields, raisedLimits } from './build-w4.mjs'

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const sharp = requireBackend('sharp')
const DOCUMENTS = websitePageKeys.length + 2
const NEW = moreFields.photos
const OLD_LIMIT = raisedLimits.photos.before
const NEW_LIMIT = raisedLimits.photos.after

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
const spot = (image, alt = '', focus = 'center') => ({ image, alt, focus })
const unused = () => spot('')
const rule = (name) => W4_INPUTS.specs.photos.fields[name]
const emptyLists = () => Object.fromEntries(NEW.map((name) => [name, Array.from({ length: rule(name)[1] }, unused)]))

async function main() {
  const state = docker(['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], {
    input: `SELECT (SELECT pg_get_constraintdef(c.oid) LIKE '%''${NEW[0]}''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text || '/' || (SELECT count(*) FROM braunwork_private.website_documents);`,
  })
  if (state.status !== 0 || state.out !== `true/${DOCUMENTS}`) throw new Error(`${DB} must be running with W4 applied (found: ${state.out || state.err})`)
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
    const photoStatus = async (id) => (await fetch(`${base}/api/website/photos/${id}`)).status
    const draft = async (docKey) => (await store.getDocument({ actorId: ADMIN, docKey })).data
    const save = (actorId, docKey, expectedRevision, content) => store.saveDraft({ actorId, docKey, expectedRevision, content, confirmFields: [] })
    const publish = async (docKey, revision) => {
      const preview = await store.openPreview({ actorId: ADMIN, docKey, expectedRevision: revision })
      if (preview.error) return preview
      return store.publish({ actorId: ADMIN, docKey, previewToken: preview.data.preview_token })
    }
    const upload = async (r, g, b) => photoStore.save(await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r, g, b } } })
      .withExif({ IFD0: { Make: 'Stack check camera' }, IFD3: { GPSLatitudeRef: 'N' } }).jpeg().toBuffer())
    try {
      const first = await rawPublic()
      check(`public route: success with all ${DOCUMENTS} sections`, first.success === true && Object.keys(first.data).length === DOCUMENTS, Object.keys(first.data ?? {}).join(','))

      // ---- Services: a document W4 does not touch ----
      const servicesDoc = await draft('services')
      const services = { ...structuredClone(servicesDoc.draft_content), heading: 'Stack check W4 heading' }
      const servicesSaved = await save(ADMIN, 'services', servicesDoc.draft_revision, services)
      check('services (untouched by W4): a draft is saved as before', !servicesSaved.error, servicesSaved.error?.code)
      const servicesRefused = await save(ADMIN, 'services', servicesSaved.data?.draft_revision, { ...services, [NEW[0]]: [] })
      check('services: a field of the Photos document is refused there, shown as 400', servicesRefused.error?.code === '22023'
        && mapWebsiteRpcError(servicesRefused.error, { mutation: true }).status === 400 && validateWebsiteContent('services', { ...services, [NEW[0]]: [] }) === null, JSON.stringify(servicesRefused.error))

      // ---- Photos WITHOUT the new fields (what an older website sends) ----
      let photosDoc = await draft('photos')
      const plain = Object.fromEntries(Object.entries(structuredClone(photosDoc.draft_content)).filter(([key]) => !NEW.includes(key)))
      plain.home_cards[0] = { ...plain.home_cards[0], alt: `Stack check ${crypto.randomBytes(3).toString('hex')}` }
      const plainSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, plain)
      check('photos: a draft without any of the new fields is saved', !plainSaved.error && validateWebsiteContent('photos', plain) !== null, plainSaved.error?.code)
      const plainPublished = await publish('photos', plainSaved.data?.draft_revision)
      const rawPlain = (await rawPublic()).data?.photos
      const loadedPlain = (await publicContent()).photos
      check('photos without the new fields: published; the public route sends it as stored, and the website loader fills every new field in',
        !plainPublished.error && same(rawPlain, plain) && NEW.every((f) => !(f in rawPlain)) && NEW.every((f) => Array.isArray(loadedPlain[f]))
          && same(Object.fromEntries(Object.entries(loadedPlain).filter(([key]) => !NEW.includes(key) && key in plain)), plain), plainPublished.error?.code)

      // ---- Photos WITH further pictures ----
      const one = await upload(122, 90, 60)
      const two = await upload(60, 90, 122)
      const three = await upload(90, 122, 60)
      const never = await upload(30, 30, 30)
      const storedMeta = await sharp(storage.files.get(`${one.id}.webp`)).metadata()
      check('photo upload: stored as WebP without camera or location details, in a private bucket', one.width === 1200 && storedMeta.format === 'webp' && !storedMeta.exif && !storedMeta.xmp
        && storage.bucket?.public === false && storage.files.size === 4, JSON.stringify({ format: storedMeta.format, exif: Boolean(storedMeta.exif), bucket: storage.bucket, files: storage.files.size }))
      check('public photo route: uploaded but unpublished pictures are not served', (await Promise.all([one, two, three, never].map((p) => photoStatus(p.id)))).every((s) => s === 404))

      const other = Array.from({ length: rule('services_other')[1] }, unused)
      other[2] = spot(three.id, 'Stack check: a further service', 'bottom')
      const more = { ...structuredClone(plain), ...emptyLists(),
        services_more_1: [spot(one.id, 'Stack check: the room from the other side, with ñ and “quotes”'), spot(two.id, '', 'top')],
        materials_more_2: [spot(two.id, 'Stack check: the grain close up', 'left')],
        services_other: other }
      photosDoc = await draft('photos')
      check('the backend\'s own content check accepts the further pictures', validateWebsiteContent('photos', more) !== null && same(validateWebsiteContent('photos', more), more))
      const moreSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, more)
      check('photos: a draft with further pictures of a service, of a material and of a further service is saved', !moreSaved.error && moreSaved.data.draft_revision === photosDoc.draft_revision + 1, moreSaved.error?.code)
      check('photos: the admin read returns the draft exactly as saved', same((await draft('photos')).draft_content, more))
      check('public photo route: still not served while the pictures are only in a draft', (await Promise.all([one, two, three].map((p) => photoStatus(p.id)))).every((s) => s === 404))
      check('public route: the published Photos document is unchanged while the further pictures are a draft', same((await rawPublic()).data.photos, plain))
      const versions = await store.listVersions({ actorId: ADMIN, docKey: 'photos', limit: 20 })
      check('photos: history lists the draft with the new fields as changed', !versions.error && versions.data[0].is_draft === true
        && same([...versions.data[0].changed_fields].sort(), [...NEW].sort()), JSON.stringify(versions.data?.[0]?.changed_fields))

      const revision = moreSaved.data?.draft_revision
      const refusals = [
        ['eight further pictures of one service', { services_more_1: Array.from({ length: 8 }, () => spot(one.id)) }],
        ['four further pictures of one material', { materials_more_2: Array.from({ length: 4 }, () => spot(one.id)) }],
        ['seven places for the further services', { services_other: other.slice(1) }],
        ['a value that is not a photo ID', { services_more_3: [spot('picture.jpg')] }],
        ['a further picture with a wrong key', { services_more_3: [{ image: one.id, alt: '', position: 'center' }] }],
        ['an unknown field', { services_more_7: [] }],
      ]
      for (const [label, patch] of refusals) {
        const refused = await save(ADMIN, 'photos', revision, { ...more, ...patch })
        check(`photos refused by the database and by the backend's own check: ${label} (shown as 400)`, refused.error?.code === '22023'
          && mapWebsiteRpcError(refused.error, { mutation: true }).status === 400 && validateWebsiteContent('photos', { ...more, ...patch }) === null, JSON.stringify(refused.error))
      }
      const staff = await save(STAFF, 'photos', revision, { ...more, services_more_2: [spot(one.id)] })
      check('photos: staff without website access is refused, shown as 403', staff.error?.code === '42501' && mapWebsiteRpcError(staff.error, { mutation: true }).status === 403, JSON.stringify(staff.error))
      const stale = await save(ADMIN, 'photos', revision - 1, { ...more, services_more_2: [spot(one.id)] })
      check('photos: a save from an outdated page is a conflict, shown as 409', mapWebsiteRpcError(stale.error, { mutation: true }).status === 409, JSON.stringify(stale.error))

      const morePublished = await publish('photos', revision)
      check('photos: previewed and published', !morePublished.error, morePublished.error?.code)
      const served = await fetch(`${base}/api/website/photos/${one.id}`)
      const servedBytes = Buffer.from(await served.arrayBuffer())
      check('public photo route: a further picture of a service is served as WebP, cacheable, no sniffing',
        served.status === 200 && served.headers.get('content-type') === 'image/webp' && /public/.test(served.headers.get('cache-control') ?? '')
        && served.headers.get('x-content-type-options') === 'nosniff' && servedBytes.equals(storage.files.get(`${one.id}.webp`)),
        `${served.status} ${served.headers.get('content-type')} ${served.headers.get('cache-control')}`)
      check('public photo route: the further picture of a material and the picture of a further service are served too', await photoStatus(two.id) === 200 && await photoStatus(three.id) === 200)
      check('public photo route: an uploaded picture no published list names is not served; nor another or a malformed ID', await photoStatus(never.id) === 404
        && await photoStatus(crypto.randomUUID()) === 404 && await photoStatus('not-an-id') === 404)
      const loaded = (await publicContent()).photos
      check('public route and website loader: the Photos document carries the further pictures exactly as saved', same((await rawPublic()).data.photos, more) && same(loaded, { ...loaded, ...more })
        && loaded.services_more_1.length === 2 && loaded.materials_more_2[0].image === two.id && loaded.services_other[2].image === three.id)
      check('public route: every other document is as before', same({ ...(await rawPublic()).data, photos: null }, { ...first.data, photos: null }))

      // One picture taken out of one list: only that picture stops.
      photosDoc = await draft('photos')
      const fewer = { ...structuredClone(more), services_more_1: [more.services_more_1[1]], services_other: Array.from({ length: other.length }, unused) }
      const fewerSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, fewer)
      const fewerPublished = await publish('photos', fewerSaved.data?.draft_revision)
      check('public photo route: a picture taken out of its list is no longer served once that is published; a picture another list still names stays',
        !fewerSaved.error && !fewerPublished.error && await photoStatus(one.id) === 404 && await photoStatus(three.id) === 404 && await photoStatus(two.id) === 200, fewerSaved.error?.code ?? fewerPublished.error?.code)

      // ---- The larger size limit ----
      const wide = String.fromCharCode(233).repeat(160)
      const large = { ...structuredClone(fewer), ...Object.fromEntries(NEW.map((name) => [name, Array.from({ length: rule(name)[2] }, (_, i) => spot([one.id, two.id, three.id][i % 3], wide))])) }
      const bytes = jsonbTextLength(large)
      check(`a Photos document with every list full (${NEW.reduce((n, f) => n + large[f].length, 0)} further entries, ${bytes} bytes) lies between the earlier limit (${OLD_LIMIT}) and the new one (${NEW_LIMIT}); the backend's own check accepts it`,
        bytes > OLD_LIMIT && bytes <= NEW_LIMIT && validateWebsiteContent('photos', large) !== null)
      photosDoc = await draft('photos')
      const largeSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, large)
      check('that document is saved', !largeSaved.error, largeSaved.error?.code)
      const largePublished = await publish('photos', largeSaved.data?.draft_revision)
      check('that document is previewed, published and returned whole by the public route; all three pictures are served', !largePublished.error && same((await rawPublic()).data.photos, large)
        && same((await publicContent()).photos, { ...(await publicContent()).photos, ...large }) && (await Promise.all([one, two, three].map((p) => photoStatus(p.id)))).every((s) => s === 200), largePublished.error?.code)
      const wider = String.fromCharCode(8364).repeat(160)
      const tooLarge = { ...large, ...Object.fromEntries(NEW.map((name) => [name, large[name].map((entry) => ({ ...entry, alt: wider }))])) }
      const tooLargeSaved = await save(ADMIN, 'photos', largeSaved.data?.draft_revision, tooLarge)
      check(`a Photos document of ${jsonbTextLength(tooLarge)} bytes is refused by the database and by the backend's own check (shown as 400)`, jsonbTextLength(tooLarge) > NEW_LIMIT
        && tooLargeSaved.error?.code === '22023' && mapWebsiteRpcError(tooLargeSaved.error, { mutation: true }).status === 400 && validateWebsiteContent('photos', tooLarge) === null, JSON.stringify(tooLargeSaved.error))

      // ---- The further pictures taken out again ----
      photosDoc = await draft('photos')
      const back = await save(ADMIN, 'photos', photosDoc.draft_revision, { ...structuredClone(plain), ...emptyLists() })
      const backPublished = await publish('photos', back.data?.draft_revision)
      check('public photo route: no further picture is served once every list is emptied and that is published', !back.error && !backPublished.error
        && (await Promise.all([one, two, three, never].map((p) => photoStatus(p.id)))).every((s) => s === 404), back.error?.code ?? backPublished.error?.code)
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
