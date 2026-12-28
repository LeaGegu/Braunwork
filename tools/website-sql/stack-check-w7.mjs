// Puts the REAL backend code in front of the throwaway database, before
// and after W7:
//
//   node tools/website-sql/stack-check-w7.mjs before   (W6 state, no W7)
//   node tools/website-sql/stack-check-w7.mjs after    (W7 applied)
//
// supabase-js -> PostgREST -> PostgreSQL, the same path the backend uses
// against Supabase. Needs the bw-rehearsal-db container in the named state;
// the check refuses to start in any other. It starts one more throwaway
// container, bw-rehearsal-rest (the cached PostgREST image, no download),
// published on 127.0.0.1 only on a random port, and removes it at the end.
// Fake data only; random secrets that live in this process's memory only
// and are never printed. Never the local Supabase stack, never the shared
// database, and no .env.
//
// "before": what the newer backend and website meet on a database without
// W7 (the shared database until its stage runs). Ordinary saves of Photos
// still work; a video review, and even an empty list of them, is refused
// by the database (shown as 400), although the backend's own check
// (already on the W7 rules) accepts it; the page's message names what was
// changed (laterFieldsRefusal); an uploaded review video is never served.
//
// "after": video reviews are saved through the real content store, refused
// when they break a rule, previewed and published. The videos themselves
// go through the real video service (ffmpeg on this computer; a review
// video is made here with a sound track, and the service's own profile
// for review videos keeps it, while a background video loses it) into a
// stand-in for Storage kept in memory. A review video is not served
// before the Photos document that names it is published, served after
// (whole, in parts, with its still picture), and gone again when it is
// taken out. The website's own loader (src/data/siteContent.js) and the
// page's refusal message (src/admin/websiteManagement.js) are asked too;
// their checks are listed separately, marked [website]. Not covered: the
// sign-in step and the upload route of the admin side (unit-tested with
// mocks).
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { createWebsitePublicRouter } from '../../backend/routes/websitePublic.js'
import { mapWebsiteRpcError, validateWebsiteContent } from '../../backend/services/websiteCms.js'
import { createWebsiteContentStore } from '../../backend/services/websiteContentStore.js'
import { createWebsitePhotoStore } from '../../backend/services/websitePhotos.js'
import * as websiteVideos from '../../backend/services/websiteVideos.js'
import { websitePageKeys, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { REPO } from './build-w2.mjs'
import { W6_INPUTS } from './build-w6.mjs'
import { addedFields } from './build-w7.mjs'

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const sharp = requireBackend('sharp')
const { createWebsiteVideoStore } = websiteVideos
// The backend's own settings for a review video (its sound stays).
const REVIEW_PROFILE = websiteVideos.WEBSITE_REVIEW_VIDEO ?? null
const DOCUMENTS = websitePageKeys.length + 2
const PHOTOS_NEW = addedFields.photos
const FIELD = 'reviews_videos'
const MOST = websitePageSpecs.photos.fields[FIELD][2]
const LAST_OF_W6 = W6_INPUTS.specs.photos.optional.at(-1)
const SAMPLE = path.join(REPO, 'tools', 'browser-checks', 'fixtures', 'sample-video.mp4')
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe'
const MODE = process.argv[2]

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
// The website code's checks, kept apart (src/ is being changed meanwhile).
const websiteCheck = (name, ok, detail = '') => check(`[website] ${name}`, ok, detail)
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
const review = (id, name, detail = '', quote = '') => ({ video: id, name, detail, quote })
const repeat = (length, make) => Array.from({ length }, (_, i) => make(i))
// The fields of a loaded content that the stored content has (the loader
// also fills in older optional fields the stored content lacks).
const storedPart = (loaded, stored) => Object.fromEntries(Object.entries(loaded).filter(([key]) => key in stored))

// A short test video WITH a sound track, made by ffmpeg in a temporary
// folder of this computer (a test picture and a plain tone; nobody's
// footage), and the kinds of streams of a stored video, read by ffprobe.
function inTempFolder(work) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-stack-w7-'))
  try { return work(dir) } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}
const videoWithSound = () => inTempFolder((dir) => {
  const file = path.join(dir, 'review.mp4')
  const made = spawnSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', file], { encoding: 'utf8', windowsHide: true })
  if (made.status !== 0) throw new Error(`ffmpeg could not make the test video with sound: ${made.stderr || made.error?.message}`)
  return fs.readFileSync(file)
})
const streamKinds = (bytes) => inTempFolder((dir) => {
  const file = path.join(dir, 'stored.mp4')
  fs.writeFileSync(file, bytes)
  const probed = spawnSync(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file], { encoding: 'utf8', windowsHide: true })
  if (probed.status !== 0) throw new Error(`ffprobe could not read a stored video: ${probed.stderr || probed.error?.message}`)
  return probed.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).sort()
})

async function main() {
  if (MODE !== 'before' && MODE !== 'after') throw new Error('say "before" (the W6 state) or "after" (W7 applied)')
  const like = (field) => `(SELECT pg_get_constraintdef(c.oid) LIKE '%''${field}''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text`
  const state = docker(['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], {
    input: `SELECT ${[LAST_OF_W6, ...PHOTOS_NEW].map(like).join(" || '/' || ")} || '/' || (SELECT count(*) FROM braunwork_private.website_documents);`,
  })
  const w7 = MODE === 'after' ? 'true' : 'false'
  const wanted = ['true', ...repeat(PHOTOS_NEW.length, () => w7), String(DOCUMENTS)].join('/')
  if (state.status !== 0 || state.out !== wanted) {
    throw new Error(`${DB} must be running ${MODE === 'after' ? 'with W7 applied' : 'at the W6 state (W6 applied, W7 not)'} (found: ${state.out || state.err})`)
  }
  if (docker(['image', 'inspect', REST_IMAGE]).status !== 0) throw new Error(`${REST_IMAGE} is not cached locally (no download is allowed)`)

  // The website's own code, asked on its own: a change in progress there
  // must not stop the backend checks.
  let loadSiteContent = null
  let laterFieldsRefusal = null
  try {
    ({ loadSiteContent } = await import('../../src/data/siteContent.js'))
    ;({ laterFieldsRefusal } = await import('../../src/admin/websiteManagement.js'))
  } catch (error) {
    websiteCheck('the website loader and the page logic could be loaded', false, error.message)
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
    const as400 = (result) => result.error?.code === '22023' && mapWebsiteRpcError(result.error, { mutation: true }).status === 400
    // Refused by the database AND by the backend's own check.
    const refusedByBoth = (result, docKey, content) => as400(result) && validateWebsiteContent(docKey, content) === null
    // Refused by the database although the backend's own check accepts it
    // (a database without W7).
    const refusedByDatabaseOnly = (result, docKey, content) => as400(result) && same(validateWebsiteContent(docKey, content), content)
    const upload = async (r, g, b) => photoStore.save(await sharp({ create: { width: 480, height: 360, channels: 3, background: { r, g, b } } })
      .withExif({ IFD0: { Make: 'Stack check camera' }, IFD3: { GPSLatitudeRef: 'N' } }).jpeg().toBuffer())
    try {
      const first = await rawPublic()
      check(`public route: success with all ${DOCUMENTS} sections`, first.success === true && Object.keys(first.data).length === DOCUMENTS, Object.keys(first.data ?? {}).join(','))

      // ---- Photos as an older website sends it ----
      let photosDoc = await draft('photos')
      const photosPlain = without(structuredClone(photosDoc.draft_content), PHOTOS_NEW)
      photosPlain.home_cards[0] = { ...photosPlain.home_cards[0], alt: `Stack check ${crypto.randomBytes(3).toString('hex')}` }
      const photosPlainSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, photosPlain)
      check('photos: a draft without the video reviews is saved; the backend\'s own check accepts it',
        !photosPlainSaved.error && same(validateWebsiteContent('photos', photosPlain), photosPlain), photosPlainSaved.error?.code)
      const photosPlainPublished = await publish('photos', photosPlainSaved.data?.draft_revision)
      const rawPhotosPlain = (await rawPublic()).data?.photos
      check('photos without the video reviews: published; the public route sends it as stored', !photosPlainPublished.error && same(rawPhotosPlain, photosPlain)
        && PHOTOS_NEW.every((f) => !(f in rawPhotosPlain)), photosPlainPublished.error?.code)
      if (loadSiteContent) {
        const loaded = (await publicContent()).photos
        websiteCheck('photos without the video reviews: the website loader fills them in as an empty list and keeps every stored field',
          same(loaded[FIELD], []) && same(storedPart(loaded, photosPlain), photosPlain), JSON.stringify(loaded[FIELD]))
      }

      // ---- Uploads: two review videos (one made with sound), one never named ----
      check('the backend has its own settings for a review video, and they keep the sound', REVIEW_PROFILE?.keepSound === true, JSON.stringify(REVIEW_PROFILE))
      const withSound = videoWithSound()
      check('the test video made here has a picture and a sound track', same(streamKinds(withSound), ['audio', 'video']), streamKinds(withSound).join(','))
      const spoken = await videoStore.save(withSound, REVIEW_PROFILE ?? {})
      const second = await videoStore.save(fs.readFileSync(SAMPLE), REVIEW_PROFILE ?? {})
      const background = await videoStore.save(withSound)
      const never = await videoStore.save(fs.readFileSync(SAMPLE))
      const storedVideo = videoStorage.files.get(`${spoken.id}.mp4`)
      const storedPoster = videoStorage.files.get(`${spoken.id}.jpg`)
      check('video upload: cleaned by ffmpeg and stored with its still picture in a private bucket', Boolean(storedVideo) && Boolean(storedPoster) && videoStorage.bucket?.public === false
        && videoStorage.files.size === 8 && storedVideo.subarray(4, 8).toString('latin1') === 'ftyp' && storedPoster[0] === 0xff && storedPoster[1] === 0xd8,
        JSON.stringify({ files: [...videoStorage.files.keys()], bucket: videoStorage.bucket }))
      check('video upload: a review video keeps its sound track; the same file as a background video is stored without sound; a review video without sound stays silent',
        same(streamKinds(storedVideo), ['audio', 'video']) && same(streamKinds(videoStorage.files.get(`${background.id}.mp4`)), ['video'])
          && same(streamKinds(videoStorage.files.get(`${second.id}.mp4`)), ['video']),
        JSON.stringify([streamKinds(storedVideo), streamKinds(videoStorage.files.get(`${background.id}.mp4`)), streamKinds(videoStorage.files.get(`${second.id}.mp4`))]))
      const picture = await upload(122, 90, 60)
      const clips = [spoken, second, background, never]
      const allVideos = async () => (await Promise.all(clips.map((c) => videoStatus(c.id)))).flat()
      check('public routes: uploaded videos (and their still pictures) no published document names are not served', (await allVideos()).every((s) => s === 404) && await photoStatus(picture.id) === 404)

      const twoReviews = [
        review(spoken.id, 'A sample client', 'A sample kitchen, with ñ and “quotes”', 'Stack check: it turned out the way we pictured it.'),
        review(second.id, 'Another sample client'),
      ]
      const photosWith = { ...structuredClone(photosPlain), [FIELD]: twoReviews }
      check('the backend\'s own content check accepts two video reviews unchanged', same(validateWebsiteContent('photos', photosWith), photosWith))

      // ---- Before W7: the database refuses the video reviews ----
      if (MODE === 'before') {
        photosDoc = await draft('photos')
        const stored = photosDoc.draft_content
        const tooEarly = [
          ['two video reviews', photosWith],
          ['one video review with a name only', { ...photosPlain, [FIELD]: [review(spoken.id, 'A sample client')] }],
          ['an empty list of video reviews (the page leaves it out while it is empty)', { ...photosPlain, [FIELD]: [] }],
        ]
        for (const [label, content] of tooEarly) {
          const refused = await save(ADMIN, 'photos', photosDoc.draft_revision, content)
          check(`before W7: a draft with ${label} is refused by the database (shown as 400), though the backend's own check accepts it`,
            refusedByDatabaseOnly(refused, 'photos', content), JSON.stringify(refused.error))
        }
        if (laterFieldsRefusal) {
          const message = laterFieldsRefusal('photos', photosWith, stored) ?? ''
          websiteCheck('before W7: the page says the video reviews may not be in the database yet', /^Not saved\. You changed the video reviews: the database may not have that update yet\./.test(message), message)
          websiteCheck('before W7: the page has no such message for a save that leaves the video reviews out', laterFieldsRefusal('photos', photosPlain, stored) === null,
            laterFieldsRefusal('photos', photosPlain, stored))
        }
        // The same save without the new field goes through.
        const other = { ...photosPlain, process_video: [video(background.id, 'Stack check: a background video', 'On site')] }
        const otherSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, other)
        check('before W7: everything else can be saved (here: the Process background video)', !otherSaved.error && same((await draft('photos')).draft_content, other), otherSaved.error?.code)
        const stillPublished = (await rawPublic()).data
        check('before W7: nothing refused reached the public route; the published Photos is unchanged and no video is served',
          same(stillPublished.photos, photosPlain) && (await allVideos()).every((s) => s === 404))
        const otherPublished = await publish('photos', otherSaved.data?.draft_revision)
        check('before W7: the Process background video is published and served; the review videos are not', !otherPublished.error
          && same(await videoStatus(background.id), [200, 200]) && same(await videoStatus(spoken.id), [404, 404]) && same(await videoStatus(second.id), [404, 404]), otherPublished.error?.code)
        photosDoc = await draft('photos')
        const back = await save(ADMIN, 'photos', photosDoc.draft_revision, { ...photosPlain, process_video: [video('')] })
        const backPublished = await publish('photos', back.data?.draft_revision)
        check('before W7: the background video taken out again is no longer served', !back.error && !backPublished.error
          && (await allVideos()).every((s) => s === 404), back.error?.code ?? backPublished.error?.code)
        check('public route: every document other than Photos is as before', same({ ...(await rawPublic()).data, photos: null }, { ...first.data, photos: null }))
        return
      }

      // ---- After W7: the video reviews ----
      photosDoc = await draft('photos')
      const photosSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, photosWith)
      check('photos: a draft with two video reviews is saved', !photosSaved.error && photosSaved.data.draft_revision === photosDoc.draft_revision + 1, photosSaved.error?.code)
      check('photos: the admin read returns the draft exactly as saved', same((await draft('photos')).draft_content, photosWith))
      check('public routes: the review videos and their still pictures are still not served while they are only in a draft', (await allVideos()).every((s) => s === 404))
      check('public route: the published Photos document is unchanged while the video reviews are a draft', same((await rawPublic()).data.photos, photosPlain))
      const photosVersions = await store.listVersions({ actorId: ADMIN, docKey: 'photos', limit: 20 })
      check('photos: history lists the draft with the video reviews as changed, and nothing else', !photosVersions.error && photosVersions.data[0].is_draft === true
        && same(photosVersions.data[0].changed_fields, PHOTOS_NEW), JSON.stringify(photosVersions.data?.[0]?.changed_fields))
      const photosRevision = photosSaved.data?.draft_revision
      const one = twoReviews[0]
      const photoRefusals = [
        [`${MOST + 1} video reviews`, repeat(MOST + 1, (i) => review(spoken.id, `Sample client ${i + 1}`))],
        ['a review without a name', [{ ...one, name: '' }]],
        ['a name of 81 characters', [{ ...one, name: 'n'.repeat(81) }]],
        ['a detail of 81 characters', [{ ...one, detail: 'd'.repeat(81) }]],
        ['a quote of 241 characters', [{ ...one, quote: 'q'.repeat(241) }]],
        ['a quote on two lines', [{ ...one, quote: 'One\nTwo' }]],
        ['a name with a space at its end', [{ ...one, name: 'Padded ' }]],
        ['a quote with markup', [{ ...one, quote: '<b>bold</b>' }]],
        ['a video that is not a video ID', [{ ...one, video: 'review.mp4' }]],
        ['a review without its quote key', [without(one, ['quote'])]],
        ['a review with an extra key', [{ ...one, stars: 5 }]],
        ['a background video entry in place of a review', [video(spoken.id, 'A', 'B')]],
        ['a picture in place of a review', [spot(picture.id)]],
        ['video reviews that are not a list', one],
      ]
      for (const [label, value] of photoRefusals) {
        const content = { ...photosWith, [FIELD]: value }
        const refused = await save(ADMIN, 'photos', photosRevision, content)
        check(`photos refused by the database and by the backend's own check: ${label} (shown as 400)`, refusedByBoth(refused, 'photos', content), JSON.stringify(refused.error))
      }
      const unknown = { ...photosWith, reviews_videos_2: [] }
      const refusedUnknown = await save(ADMIN, 'photos', photosRevision, unknown)
      check('photos refused by the database and by the backend\'s own check: an unknown field (shown as 400)', refusedByBoth(refusedUnknown, 'photos', unknown), JSON.stringify(refusedUnknown.error))
      const reviewsDoc = await draft('reviews')
      const inReviews = { ...reviewsDoc.draft_content, [FIELD]: [one] }
      const refusedInReviews = await save(ADMIN, 'reviews', reviewsDoc.draft_revision, inReviews)
      check('reviews (the written reviews): the video reviews are refused there, shown as 400', refusedByBoth(refusedInReviews, 'reviews', inReviews), JSON.stringify(refusedInReviews.error))
      const photosStaff = await save(STAFF, 'photos', photosRevision, photosPlain)
      check('photos: staff without website access is refused, shown as 403', photosStaff.error?.code === '42501' && mapWebsiteRpcError(photosStaff.error, { mutation: true }).status === 403, JSON.stringify(photosStaff.error))
      const photosStale = await save(ADMIN, 'photos', photosRevision - 1, photosPlain)
      check('photos: a save from an outdated page is a conflict, shown as 409', mapWebsiteRpcError(photosStale.error, { mutation: true }).status === 409, JSON.stringify(photosStale.error))

      const photosPublished = await publish('photos', photosRevision)
      check('photos: previewed and published; the public route carries the video reviews exactly as saved', !photosPublished.error && same((await rawPublic()).data.photos, photosWith), photosPublished.error?.code)
      const videoUrl = `${base}/api/website/videos/${spoken.id}`
      const whole = await fetch(videoUrl)
      const wholeBytes = Buffer.from(await whole.arrayBuffer())
      check('public video route: a published review video is served as MP4, cacheable, no sniffing, ranges offered, with its sound',
        whole.status === 200 && whole.headers.get('content-type') === 'video/mp4' && /public/.test(whole.headers.get('cache-control') ?? '')
          && whole.headers.get('x-content-type-options') === 'nosniff' && whole.headers.get('accept-ranges') === 'bytes' && wholeBytes.equals(storedVideo)
          && same(streamKinds(wholeBytes), ['audio', 'video']),
        `${whole.status} ${whole.headers.get('content-type')} ${whole.headers.get('cache-control')}`)
      const part = await fetch(videoUrl, { headers: { Range: 'bytes=100-299' } })
      const partBytes = Buffer.from(await part.arrayBuffer())
      check('public video route: a byte range of the review video is answered with exactly that part (206)', part.status === 206
        && part.headers.get('content-range') === `bytes 100-299/${storedVideo.length}` && partBytes.equals(storedVideo.subarray(100, 300)), `${part.status} ${part.headers.get('content-range')}`)
      const poster = await fetch(`${videoUrl}/poster`)
      check('public video route: the still picture of the review video is served as JPEG', poster.status === 200 && poster.headers.get('content-type') === 'image/jpeg'
        && Buffer.from(await poster.arrayBuffer()).equals(storedPoster), `${poster.status} ${poster.headers.get('content-type')}`)
      check('public video route: the second review video and its still picture are served too', same(await videoStatus(second.id), [200, 200]))
      check('public routes: videos no published document names are not served; nor other or malformed IDs', same(await videoStatus(background.id), [404, 404])
        && same(await videoStatus(never.id), [404, 404]) && same(await videoStatus(crypto.randomUUID()), [404, 404]) && await status('/api/website/videos/not-an-id') === 404)
      check('public routes: a review video ID is not served as a picture, nor a picture ID as a video', await photoStatus(spoken.id) === 404 && same(await videoStatus(picture.id), [404, 404]))
      if (loadSiteContent) {
        const loaded = (await publicContent()).photos
        websiteCheck('photos with video reviews: the website loader passes them on as published and keeps every stored field',
          same(loaded[FIELD], twoReviews) && same(storedPart(loaded, photosWith), photosWith), JSON.stringify(loaded[FIELD]))
      }
      check('public route: every document other than Photos is as before', same({ ...(await rawPublic()).data, photos: null }, { ...first.data, photos: null }))

      // ---- Six reviews, the longest texts; a video named twice ----
      photosDoc = await draft('photos')
      const six = repeat(MOST, (i) => review(i % 2 ? second.id : spoken.id, i ? `Sample client ${i + 1}` : '\u00f1'.repeat(80), i ? '' : '\u20ac'.repeat(80), i ? '' : '\u00f1'.repeat(240)))
      const photosSix = { ...structuredClone(photosWith), [FIELD]: six, process_video: [video(spoken.id, 'Stack check: also behind Process', 'On site')] }
      check(`the backend's own content check accepts ${MOST} video reviews (one with every text at its longest) unchanged`, same(validateWebsiteContent('photos', photosSix), photosSix))
      const sixSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, photosSix)
      const sixPublished = await publish('photos', sixSaved.data?.draft_revision)
      check(`photos: ${MOST} video reviews and the same video behind Process are saved, published and sent exactly as saved`, !sixSaved.error && !sixPublished.error
        && same((await rawPublic()).data.photos, photosSix), sixSaved.error?.code ?? sixPublished.error?.code)

      // ---- One review taken out: only its video stops ----
      photosDoc = await draft('photos')
      const fewer = { ...structuredClone(photosSix), [FIELD]: six.filter((entry) => entry.video === spoken.id) }
      const fewerSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, fewer)
      check('public video route: a review video taken out is still served while that is only a draft', !fewerSaved.error && same(await videoStatus(second.id), [200, 200]), fewerSaved.error?.code)
      const fewerPublished = await publish('photos', fewerSaved.data?.draft_revision)
      check('public video route: once published, the review video taken out and its still picture are no longer served; the other one stays',
        !fewerPublished.error && same(await videoStatus(second.id), [404, 404]) && same(await videoStatus(spoken.id), [200, 200]), fewerPublished.error?.code)
      photosDoc = await draft('photos')
      const noReviews = { ...structuredClone(fewer), [FIELD]: [] }
      const noReviewsSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, noReviews)
      const noReviewsPublished = await publish('photos', noReviewsSaved.data?.draft_revision)
      check('public video route: with no video review left, a video that is also behind Process stays served',
        !noReviewsSaved.error && !noReviewsPublished.error && same(await videoStatus(spoken.id), [200, 200]) && same((await rawPublic()).data.photos[FIELD], []),
        noReviewsSaved.error?.code ?? noReviewsPublished.error?.code)
      if (loadSiteContent) {
        websiteCheck('photos with an empty list of video reviews: the website loader passes the empty list on', same((await publicContent()).photos[FIELD], []))
      }

      // ---- Everything new taken out again ----
      photosDoc = await draft('photos')
      const back = await save(ADMIN, 'photos', photosDoc.draft_revision, { ...structuredClone(photosPlain), [FIELD]: [], process_video: [video('')] })
      const backPublished = await publish('photos', back.data?.draft_revision)
      check('public routes: no video review and no Process video published: no video and no still picture is served',
        !back.error && !backPublished.error && (await allVideos()).every((s) => s === 404) && await photoStatus(picture.id) === 404, back.error?.code ?? backPublished.error?.code)
      check('public route: every document other than Photos is still as before', same({ ...(await rawPublic()).data, photos: null }, { ...first.data, photos: null }))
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
const site = results.filter((x) => x.name.startsWith('[website] '))
console.log(results.map((x) => `${x.ok ? 'PASS' : 'FAIL'} ${x.name}${x.ok ? '' : ` :: ${x.detail}`}`).join('\n'))
console.log(`\n${MODE ?? '?'}: ${results.length - failed.length}/${results.length} passed (backend and database ${results.length - site.length - failed.filter((x) => !site.includes(x)).length}/${results.length - site.length}; [website] ${site.length - failed.filter((x) => site.includes(x)).length}/${site.length})`)
process.exitCode = failed.length ? 1 : 0
