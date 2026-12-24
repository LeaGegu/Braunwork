// Puts the REAL backend code in front of the throwaway database with W5:
//
//   node tools/website-sql/stack-check-w5.mjs
//
// supabase-js -> PostgREST -> PostgreSQL, the same path the backend uses
// against Supabase. Needs the bw-rehearsal-db container with W5 applied
// (the chain of rehearse-w5.mjs, which leaves W5 applied). It starts one
// more throwaway container, bw-rehearsal-rest (the cached PostgREST image,
// no download), published on 127.0.0.1 only on a random port, and removes
// it at the end. Fake data only; random secrets that live in this
// process's memory only and are never printed. Never the local Supabase
// stack, never the shared database, and no .env.
//
// Checked: the highlights of Home, the Process video and the further team
// pictures through the real content store, the backend's own content
// check, the real photo service (sharp), the real video service (ffmpeg on
// this computer) and the real public routes: Home and Photos without the
// new fields still save; the new fields are saved, refused when they break
// a rule, previewed and published; an uploaded video or picture is not
// served before the Photos document that names it is published, served
// after, and gone again when it is taken out. The files go to stand-ins
// kept in memory (this throwaway setup has no Supabase Storage). The
// website's own loader (src/data/siteContent.js) is asked too; its checks
// are listed separately, marked [loader], because the website code is
// being changed at the same time. Not covered: the sign-in step of the
// admin routes (unit-tested with mocks).
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { createWebsitePublicRouter } from '../../backend/routes/websitePublic.js'
import { mapWebsiteRpcError, validateWebsiteContent } from '../../backend/services/websiteCms.js'
import { createWebsiteContentStore } from '../../backend/services/websiteContentStore.js'
import { createWebsitePhotoStore } from '../../backend/services/websitePhotos.js'
import { createWebsiteVideoStore } from '../../backend/services/websiteVideos.js'
import { websitePageKeys } from '../../shared/websiteContentSpec.js'
import { REPO } from './build-w2.mjs'
import { addedFields } from './build-w5.mjs'

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const sharp = requireBackend('sharp')
const DOCUMENTS = websitePageKeys.length + 2
const HOME_NEW = addedFields.home
const PHOTOS_NEW = addedFields.photos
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
// The website loader's checks, kept apart (src/ is being changed meanwhile).
const loaderCheck = (name, ok, detail = '') => check(`[loader] ${name}`, ok, detail)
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
const without = (content, names) => Object.fromEntries(Object.entries(content).filter(([k]) => !names.includes(k)))
const spot = (image, alt = '', focus = 'center') => ({ image, alt, focus })
const video = (id, alt = '', caption = '') => ({ video: id, alt, caption })

async function main() {
  const like = (field) => `(SELECT pg_get_constraintdef(c.oid) LIKE '%''${field}''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text`
  const state = docker(['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], {
    input: `SELECT ${[...HOME_NEW, ...PHOTOS_NEW].map(like).join(" || '/' || ")} || '/' || (SELECT count(*) FROM braunwork_private.website_documents);`,
  })
  if (state.status !== 0 || state.out !== `true/true/true/${DOCUMENTS}`) throw new Error(`${DB} must be running with W5 applied (found: ${state.out || state.err})`)
  if (docker(['image', 'inspect', REST_IMAGE]).status !== 0) throw new Error(`${REST_IMAGE} is not cached locally (no download is allowed)`)

  // The website's loader, asked on its own: a change in progress there must
  // not stop the backend checks.
  let loadSiteContent = null
  try {
    ({ loadSiteContent } = await import('../../src/data/siteContent.js'))
  } catch (error) {
    loaderCheck('the website loader could be loaded', false, error.message)
  }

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
    const photoStorage = memoryStorage()
    const videoStorage = memoryStorage()
    const photoStore = createWebsitePhotoStore({ storageClient: photoStorage })
    const videoStore = createWebsiteVideoStore({ storageClient: videoStorage })
    app.use('/api/website', createWebsitePublicRouter({ enabled: true, store, logger: quiet, photoStore, videoStore, publishedPhotosTtlMs: 0 }))
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
    const base = `http://127.0.0.1:${server.address().port}`
    const publicContent = async () => (loadSiteContent ? loadSiteContent({ fetchImpl: (url, init) => fetch(`${base}${url}`, init) }) : null)
    const rawPublic = async () => (await fetch(`${base}/api/website/content`)).json()
    const status = async (url) => (await fetch(`${base}${url}`)).status
    const photoStatus = (id) => status(`/api/website/photos/${id}`)
    const videoStatus = async (id) => [await status(`/api/website/videos/${id}`), await status(`/api/website/videos/${id}/poster`)]
    const draft = async (docKey) => (await store.getDocument({ actorId: ADMIN, docKey })).data
    const save = (actorId, docKey, expectedRevision, content) => store.saveDraft({ actorId, docKey, expectedRevision, content, confirmFields: [] })
    const publish = async (docKey, revision) => {
      const preview = await store.openPreview({ actorId: ADMIN, docKey, expectedRevision: revision })
      if (preview.error) return preview
      return store.publish({ actorId: ADMIN, docKey, previewToken: preview.data.preview_token })
    }
    const refusedAs400 = (result, docKey, content) => result.error?.code === '22023'
      && mapWebsiteRpcError(result.error, { mutation: true }).status === 400 && validateWebsiteContent(docKey, content) === null
    const upload = async (r, g, b) => photoStore.save(await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r, g, b } } })
      .withExif({ IFD0: { Make: 'Stack check camera' }, IFD3: { GPSLatitudeRef: 'N' } }).jpeg().toBuffer())
    try {
      const first = await rawPublic()
      check(`public route: success with all ${DOCUMENTS} sections`, first.success === true && Object.keys(first.data).length === DOCUMENTS, Object.keys(first.data ?? {}).join(','))

      // ---- Services: a document W5 does not touch ----
      const servicesDoc = await draft('services')
      const services = { ...structuredClone(servicesDoc.draft_content), heading: 'Stack check W5 heading' }
      const servicesSaved = await save(ADMIN, 'services', servicesDoc.draft_revision, services)
      check('services (untouched by W5): a draft is saved as before', !servicesSaved.error, servicesSaved.error?.code)
      for (const field of [...HOME_NEW, ...PHOTOS_NEW]) {
        const refused = await save(ADMIN, 'services', servicesSaved.data?.draft_revision, { ...services, [field]: [] })
        check(`services: ${field} (a field of another document) is refused there, shown as 400`, refusedAs400(refused, 'services', { ...services, [field]: [] }), JSON.stringify(refused.error))
      }

      // ---- Home WITHOUT the highlights (what an older website sends) ----
      let homeDoc = await draft('home')
      const homePlain = { ...without(structuredClone(homeDoc.draft_content), HOME_NEW), hero_lead: `Stack check lead ${crypto.randomBytes(3).toString('hex')}` }
      const homePlainSaved = await save(ADMIN, 'home', homeDoc.draft_revision, homePlain)
      check('home: a draft without the highlights is saved; the backend\'s own check accepts it', !homePlainSaved.error && validateWebsiteContent('home', homePlain) !== null, homePlainSaved.error?.code)
      const homePlainPublished = await publish('home', homePlainSaved.data?.draft_revision)
      const rawHomePlain = (await rawPublic()).data?.home
      check('home without the highlights: published; the public route sends it as stored', !homePlainPublished.error && same(rawHomePlain, homePlain) && !('highlights' in rawHomePlain), homePlainPublished.error?.code)
      if (loadSiteContent) {
        const loaded = (await publicContent()).home
        loaderCheck('home without the highlights: the website loader fills them in (a list) and keeps every stored field', Array.isArray(loaded.highlights)
          && same(Object.fromEntries(Object.entries(loaded).filter(([key]) => key in homePlain)), homePlain), JSON.stringify(loaded.highlights))
      }

      // ---- Home WITH highlights ----
      const picks = [{ kind: 'project', ref: 'stack-check-project' }, { kind: 'service', ref: '2' }, { kind: 'service', ref: '5' }]
      const homeWith = { ...homePlain, highlights: picks }
      check('the backend\'s own content check accepts three highlights unchanged', same(validateWebsiteContent('home', homeWith), homeWith))
      homeDoc = await draft('home')
      const homeSaved = await save(ADMIN, 'home', homeDoc.draft_revision, homeWith)
      check('home: a draft with three highlights (a project and two services) is saved', !homeSaved.error && homeSaved.data.draft_revision === homeDoc.draft_revision + 1, homeSaved.error?.code)
      check('home: the admin read returns the draft exactly as saved', same((await draft('home')).draft_content, homeWith))
      check('public route: the published Home is unchanged while the highlights are a draft', same((await rawPublic()).data.home, homePlain))
      const homeVersions = await store.listVersions({ actorId: ADMIN, docKey: 'home', limit: 20 })
      check('home: history lists the draft with the highlights as changed', !homeVersions.error && homeVersions.data[0].is_draft === true
        && same(homeVersions.data[0].changed_fields, HOME_NEW), JSON.stringify(homeVersions.data?.[0]?.changed_fields))
      const homeRevision = homeSaved.data?.draft_revision
      const homeRefusals = [
        ['four highlights', { highlights: [...picks, { kind: 'service', ref: '6' }] }],
        ['an unknown kind', { highlights: [{ kind: 'page', ref: 'about' }] }],
        ['an empty address', { highlights: [{ kind: 'project', ref: '' }] }],
        ['an address of 81 characters', { highlights: [{ kind: 'project', ref: 'p'.repeat(81) }] }],
        ['an address with markup', { highlights: [{ kind: 'project', ref: '<a>' }] }],
        ['a highlight with an extra key', { highlights: [{ kind: 'service', ref: '1', title: 'x' }] }],
        ['a highlight without its kind', { highlights: [{ ref: '1' }] }],
        ['highlights that are not a list', { highlights: { kind: 'service', ref: '1' } }],
      ]
      for (const [label, patch] of homeRefusals) {
        const refused = await save(ADMIN, 'home', homeRevision, { ...homeWith, ...patch })
        check(`home refused by the database and by the backend's own check: ${label} (shown as 400)`, refusedAs400(refused, 'home', { ...homeWith, ...patch }), JSON.stringify(refused.error))
      }
      const homeStaff = await save(STAFF, 'home', homeRevision, { ...homeWith, highlights: [] })
      check('home: staff without website access is refused, shown as 403', homeStaff.error?.code === '42501' && mapWebsiteRpcError(homeStaff.error, { mutation: true }).status === 403, JSON.stringify(homeStaff.error))
      const homeStale = await save(ADMIN, 'home', homeRevision - 1, { ...homeWith, highlights: [] })
      check('home: a save from an outdated page is a conflict, shown as 409', mapWebsiteRpcError(homeStale.error, { mutation: true }).status === 409, JSON.stringify(homeStale.error))
      const homePublished = await publish('home', homeRevision)
      check('home: previewed and published; the public route carries the highlights exactly as saved', !homePublished.error && same((await rawPublic()).data.home, homeWith), homePublished.error?.code)
      if (loadSiteContent) {
        const loaded = (await publicContent()).home
        loaderCheck('home with highlights: the website loader passes them on as published', same(loaded.highlights, picks), JSON.stringify(loaded.highlights))
      }

      // ---- Photos WITHOUT the new fields ----
      let photosDoc = await draft('photos')
      const photosPlain = without(structuredClone(photosDoc.draft_content), PHOTOS_NEW)
      photosPlain.home_cards[0] = { ...photosPlain.home_cards[0], alt: `Stack check ${crypto.randomBytes(3).toString('hex')}` }
      const photosPlainSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, photosPlain)
      check('photos: a draft without the Process video and the team pictures is saved', !photosPlainSaved.error && validateWebsiteContent('photos', photosPlain) !== null, photosPlainSaved.error?.code)
      const photosPlainPublished = await publish('photos', photosPlainSaved.data?.draft_revision)
      const rawPhotosPlain = (await rawPublic()).data?.photos
      check('photos without the new fields: published; the public route sends it as stored', !photosPlainPublished.error && same(rawPhotosPlain, photosPlain)
        && PHOTOS_NEW.every((f) => !(f in rawPhotosPlain)), photosPlainPublished.error?.code)
      if (loadSiteContent) {
        const loaded = (await publicContent()).photos
        loaderCheck('photos without the new fields: the website loader fills both in (lists) and keeps every stored field', PHOTOS_NEW.every((f) => Array.isArray(loaded[f]))
          && same(Object.fromEntries(Object.entries(loaded).filter(([key]) => key in photosPlain)), photosPlain), JSON.stringify(PHOTOS_NEW.map((f) => loaded[f])))
      }

      // ---- Uploads: a video for Process, two team pictures, one never named ----
      const clip = await videoStore.save(fs.readFileSync(SAMPLE))
      const storedVideo = videoStorage.files.get(`${clip.id}.mp4`)
      const storedPoster = videoStorage.files.get(`${clip.id}.jpg`)
      check('video upload: cleaned by ffmpeg and stored with its still picture in a private bucket', Boolean(storedVideo) && Boolean(storedPoster) && videoStorage.bucket?.public === false
        && storedVideo.subarray(4, 8).toString('latin1') === 'ftyp' && storedPoster[0] === 0xff && storedPoster[1] === 0xd8,
        JSON.stringify({ files: [...videoStorage.files.keys()], bucket: videoStorage.bucket }))
      const teamOne = await upload(122, 90, 60)
      const teamTwo = await upload(60, 90, 122)
      const never = await upload(30, 30, 30)
      const storedMeta = await sharp(photoStorage.files.get(`${teamOne.id}.webp`)).metadata()
      check('photo upload: stored as WebP without camera or location details, in a private bucket', storedMeta.format === 'webp' && !storedMeta.exif && !storedMeta.xmp
        && photoStorage.bucket?.public === false && photoStorage.files.size === 3, JSON.stringify({ format: storedMeta.format, exif: Boolean(storedMeta.exif), bucket: photoStorage.bucket, files: photoStorage.files.size }))
      check('public routes: the uploaded but unnamed video (and its still picture) and pictures are not served',
        same(await videoStatus(clip.id), [404, 404]) && (await Promise.all([teamOne, teamTwo, never].map((p) => photoStatus(p.id)))).every((s) => s === 404))

      // ---- Photos WITH the Process video and further team pictures ----
      const photosWith = { ...structuredClone(photosPlain),
        process_video: [video(clip.id, 'Stack check: the team at work, with ñ and “quotes”', 'On site')],
        about_team_more: [spot(teamOne.id, 'Stack check: the team'), spot(teamTwo.id, '', 'top')] }
      check('the backend\'s own content check accepts the Process video and the team pictures unchanged', same(validateWebsiteContent('photos', photosWith), photosWith))
      photosDoc = await draft('photos')
      const photosSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, photosWith)
      check('photos: a draft with a Process video and two further team pictures is saved', !photosSaved.error && photosSaved.data.draft_revision === photosDoc.draft_revision + 1, photosSaved.error?.code)
      check('photos: the admin read returns the draft exactly as saved', same((await draft('photos')).draft_content, photosWith))
      check('public routes: the video and the team pictures are still not served while they are only in a draft',
        same(await videoStatus(clip.id), [404, 404]) && (await Promise.all([teamOne, teamTwo].map((p) => photoStatus(p.id)))).every((s) => s === 404))
      check('public route: the published Photos document is unchanged while the new fields are a draft', same((await rawPublic()).data.photos, photosPlain))
      const photosVersions = await store.listVersions({ actorId: ADMIN, docKey: 'photos', limit: 20 })
      check('photos: history lists the draft with the two new fields as changed', !photosVersions.error && photosVersions.data[0].is_draft === true
        && same([...photosVersions.data[0].changed_fields].sort(), [...PHOTOS_NEW].sort()), JSON.stringify(photosVersions.data?.[0]?.changed_fields))
      const photosRevision = photosSaved.data?.draft_revision
      const photoRefusals = [
        ['two Process videos', { process_video: [video(clip.id), video(clip.id)] }],
        ['no entry for the Process video', { process_video: [] }],
        ['a value that is not a video ID', { process_video: [video('clip.mp4')] }],
        ['a picture in place of the Process video', { process_video: [spot(teamOne.id)] }],
        ['a caption of 61 characters', { process_video: [video(clip.id, '', 'c'.repeat(61))] }],
        ['eight further team pictures', { about_team_more: Array.from({ length: 8 }, () => spot(teamOne.id)) }],
        ['a team picture with a wrong key', { about_team_more: [{ image: teamOne.id, alt: '', position: 'center' }] }],
        ['a team picture that is not a photo ID', { about_team_more: [spot('team.jpg')] }],
        ['an unknown field', { about_team_more_2: [] }],
      ]
      for (const [label, patch] of photoRefusals) {
        const refused = await save(ADMIN, 'photos', photosRevision, { ...photosWith, ...patch })
        check(`photos refused by the database and by the backend's own check: ${label} (shown as 400)`, refusedAs400(refused, 'photos', { ...photosWith, ...patch }), JSON.stringify(refused.error))
      }
      const photosStaff = await save(STAFF, 'photos', photosRevision, { ...photosWith, about_team_more: [] })
      check('photos: staff without website access is refused, shown as 403', photosStaff.error?.code === '42501' && mapWebsiteRpcError(photosStaff.error, { mutation: true }).status === 403, JSON.stringify(photosStaff.error))
      const photosStale = await save(ADMIN, 'photos', photosRevision - 1, { ...photosWith, about_team_more: [] })
      check('photos: a save from an outdated page is a conflict, shown as 409', mapWebsiteRpcError(photosStale.error, { mutation: true }).status === 409, JSON.stringify(photosStale.error))

      const photosPublished = await publish('photos', photosRevision)
      check('photos: previewed and published; the public route carries the new fields exactly as saved', !photosPublished.error && same((await rawPublic()).data.photos, photosWith), photosPublished.error?.code)
      const videoUrl = `${base}/api/website/videos/${clip.id}`
      const whole = await fetch(videoUrl)
      const wholeBytes = Buffer.from(await whole.arrayBuffer())
      check('public video route: the published Process video is served as MP4, cacheable, no sniffing, ranges offered',
        whole.status === 200 && whole.headers.get('content-type') === 'video/mp4' && /public/.test(whole.headers.get('cache-control') ?? '')
          && whole.headers.get('x-content-type-options') === 'nosniff' && whole.headers.get('accept-ranges') === 'bytes' && wholeBytes.equals(storedVideo),
        `${whole.status} ${whole.headers.get('content-type')} ${whole.headers.get('cache-control')}`)
      const part = await fetch(videoUrl, { headers: { Range: 'bytes=100-299' } })
      const partBytes = Buffer.from(await part.arrayBuffer())
      check('public video route: a byte range of the Process video is answered with exactly that part (206)', part.status === 206
        && part.headers.get('content-range') === `bytes 100-299/${storedVideo.length}` && partBytes.equals(storedVideo.subarray(100, 300)), `${part.status} ${part.headers.get('content-range')}`)
      const poster = await fetch(`${videoUrl}/poster`)
      check('public video route: the still picture of the Process video is served as JPEG', poster.status === 200 && poster.headers.get('content-type') === 'image/jpeg'
        && Buffer.from(await poster.arrayBuffer()).equals(storedPoster), `${poster.status} ${poster.headers.get('content-type')}`)
      const served = await fetch(`${base}/api/website/photos/${teamOne.id}`)
      const servedBytes = Buffer.from(await served.arrayBuffer())
      check('public photo route: a published team picture is served as WebP, cacheable, no sniffing',
        served.status === 200 && served.headers.get('content-type') === 'image/webp' && /public/.test(served.headers.get('cache-control') ?? '')
          && served.headers.get('x-content-type-options') === 'nosniff' && servedBytes.equals(photoStorage.files.get(`${teamOne.id}.webp`)),
        `${served.status} ${served.headers.get('content-type')} ${served.headers.get('cache-control')}`)
      check('public photo route: the second team picture is served too', await photoStatus(teamTwo.id) === 200)
      check('public routes: a picture no published list names is not served; nor other or malformed IDs', await photoStatus(never.id) === 404
        && await photoStatus(crypto.randomUUID()) === 404 && await photoStatus('not-an-id') === 404
        && same(await videoStatus(crypto.randomUUID()), [404, 404]) && await status('/api/website/videos/not-an-id') === 404)
      check('public routes: the video ID is not served as a picture, nor a team picture ID as a video', await photoStatus(clip.id) === 404 && same(await videoStatus(teamOne.id), [404, 404]))
      if (loadSiteContent) {
        const loaded = (await publicContent()).photos
        loaderCheck('photos with the new fields: the website loader passes the Process video and the team pictures on as published',
          same(loaded.process_video, photosWith.process_video) && same(loaded.about_team_more, photosWith.about_team_more), JSON.stringify(PHOTOS_NEW.map((f) => loaded[f])))
      }
      check('public route: every document other than Home and Photos is as before', same({ ...(await rawPublic()).data, home: null, photos: null }, { ...first.data, home: null, photos: null }))

      // ---- One team picture taken out: only that one stops ----
      photosDoc = await draft('photos')
      const fewer = { ...structuredClone(photosWith), about_team_more: [photosWith.about_team_more[1]] }
      const fewerSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, fewer)
      check('public photo route: a team picture taken out is still served while that is only a draft', !fewerSaved.error && await photoStatus(teamOne.id) === 200, fewerSaved.error?.code)
      const fewerPublished = await publish('photos', fewerSaved.data?.draft_revision)
      check('public photo route: once published, the picture taken out is no longer served; the other one and the video stay',
        !fewerPublished.error && await photoStatus(teamOne.id) === 404 && await photoStatus(teamTwo.id) === 200 && same(await videoStatus(clip.id), [200, 200]), fewerPublished.error?.code)

      // ---- The new fields taken out again ----
      photosDoc = await draft('photos')
      const back = await save(ADMIN, 'photos', photosDoc.draft_revision, { ...structuredClone(photosPlain), process_video: [video('')], about_team_more: [] })
      const backPublished = await publish('photos', back.data?.draft_revision)
      check('public routes: "no Process video" and no team picture published: the video, its still picture and every team picture are no longer served',
        !back.error && !backPublished.error && same(await videoStatus(clip.id), [404, 404])
          && (await Promise.all([teamOne, teamTwo, never].map((p) => photoStatus(p.id)))).every((s) => s === 404), back.error?.code ?? backPublished.error?.code)
      homeDoc = await draft('home')
      const homeBack = await save(ADMIN, 'home', homeDoc.draft_revision, { ...homeWith, highlights: [] })
      const homeBackPublished = await publish('home', homeBack.data?.draft_revision)
      check('home: no highlight (an empty list) is saved and published', !homeBack.error && !homeBackPublished.error && same((await rawPublic()).data.home.highlights, []), homeBack.error?.code ?? homeBackPublished.error?.code)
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
const loader = results.filter((x) => x.name.startsWith('[loader] '))
console.log(results.map((x) => `${x.ok ? 'PASS' : 'FAIL'} ${x.name}${x.ok ? '' : ` :: ${x.detail}`}`).join('\n'))
console.log(`\n${results.length - failed.length}/${results.length} passed (backend and database ${results.length - loader.length - failed.filter((x) => !loader.includes(x)).length}/${results.length - loader.length}; [loader] ${loader.length - failed.filter((x) => loader.includes(x)).length}/${loader.length})`)
process.exitCode = failed.length ? 1 : 0
