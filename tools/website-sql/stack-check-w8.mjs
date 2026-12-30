// Puts the REAL backend code in front of the throwaway database, before
// and after W8:
//
//   node tools/website-sql/stack-check-w8.mjs before   (W7 state, no W8)
//   node tools/website-sql/stack-check-w8.mjs after    (W8 applied)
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
// W8 (the shared database until its stage runs). Ordinary saves of About
// and Photos still work; a team event, its pictures, a year in review (even
// an empty list) and a Photos content above the earlier size limit are
// refused by the database (shown as 400), although the backend's own check
// (already on the W8 rules) accepts them; the page's message names what was
// changed (laterFieldsRefusal); an uploaded recap video is never served.
//
// "after": the team event (About) and its pictures and the years in review
// (Photos) are saved through the real content store, refused when they
// break a rule, previewed and published. The recap videos go through the
// real video service (ffmpeg on this computer; a recap video is made here
// with a sound track and 50 seconds long: the service's own profile for
// recap videos stores it without sound, and the same file is too long for a
// background video) into a stand-in for Storage kept in memory; the
// pictures go through the real photo service. A recap video and a team
// event picture are not served before the Photos document that names them
// is published, served after, and gone again when they are taken out. The
// size limits are tried to the byte. The website's own loader
// (src/data/siteContent.js) and the page's refusal message
// (src/admin/websiteManagement.js) are asked too; their checks are listed
// separately, marked [website]. Not covered: the sign-in step and the
// upload route of the admin side (unit-tested with mocks).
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
import { jsonbTextLength, websitePageKeys, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { REPO } from './build-w2.mjs'
import { W7_INPUTS } from './build-w7.mjs'
import { addedFields, raisedLimits } from './build-w8.mjs'

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const sharp = requireBackend('sharp')
const { createWebsiteVideoStore } = websiteVideos
// The backend's own settings for a year's recap video (no sound, longer).
const RECAP_PROFILE = websiteVideos.WEBSITE_RECAP_VIDEO ?? null
const BACKGROUND_MOST = websiteVideos.WEBSITE_VIDEO_MAX_SECONDS
const DOCUMENTS = websitePageKeys.length + 2
const ABOUT_NEW = addedFields.about
const PHOTOS_NEW = addedFields.photos
const ALL_NEW = [...ABOUT_NEW, ...PHOTOS_NEW]
const TITLE = 'team_event_title'
const TEXT = 'team_event_text'
const EVENT = 'about_team_event'
const YEARS = 'year_recaps'
const EVENT_MOST = websitePageSpecs.photos.fields[EVENT][2]
const YEARS_MOST = websitePageSpecs.photos.fields[YEARS][2]
const MESSAGE_MOST = websitePageSpecs.photos.fields[YEARS][3].text[2]
const PHOTOS_LIMIT = raisedLimits.photos.after
const EARLIER_LIMIT = raisedLimits.photos.before
const LAST_OF_W7 = W7_INPUTS.specs.photos.optional.at(-1)
// The lists of photo spots Photos already had (W4 to W6).
const EARLIER_LISTS = W7_INPUTS.specs.photos.optional.filter((name) => W7_INPUTS.specs.photos.fields[name][0] === 'o' && !['home_video', 'process_video', LAST_OF_W7].includes(name))
const SAMPLE = path.join(REPO, 'tools', 'browser-checks', 'fixtures', 'sample-video.mp4')
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe'
const WIDEST = '\u{1F60D}'                 // four bytes in the database, one character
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
const recap = (year, text = '', id = '') => ({ year, text, video: id })
const repeat = (length, make) => Array.from({ length }, (_, i) => make(i))
// The fields of a loaded content that the stored content has (the loader
// also fills in older optional fields the stored content lacks).
const storedPart = (loaded, stored) => Object.fromEntries(Object.entries(loaded).filter(([key]) => key in stored))

// A content whose size in the database is exactly `bytes`: every text of
// the entries of its lists as short as its rule allows, then as many
// four-byte characters as fit, then plain letters to the byte. Every text
// stays within its rule, so only the size limit decides.
function sized(base, bytes) {
  const content = structuredClone(base)
  const slots = []
  for (const [field, r] of Object.entries(websitePageSpecs.photos.fields)) {
    if (!(field in content)) continue
    for (const entry of content[field]) {
      for (const [sub, sr] of Object.entries(r[3])) if (sr[0] === 's' || sr[0] === 't') slots.push({ min: sr[1], max: sr[2], set: (v) => { entry[sub] = v } })
    }
  }
  for (const slot of slots) slot.set('a'.repeat(slot.min))
  let left = bytes - jsonbTextLength(content)
  if (left < 0) throw new Error(`sized: the base is already ${bytes - left} bytes`)
  for (const slot of slots) {
    const room = slot.max - slot.min
    const wide = Math.min(room, Math.floor(left / 4))
    const plain = Math.min(room - wide, left - wide * 4)
    slot.set(WIDEST.repeat(wide) + 'a'.repeat(slot.min + plain))
    left -= wide * 4 + plain
  }
  if (left !== 0 || jsonbTextLength(content) !== bytes) throw new Error(`sized: cannot make a content of exactly ${bytes} bytes`)
  return content
}

// A test video WITH a sound track, made by ffmpeg in a temporary folder of
// this computer (a test picture and a plain tone; nobody's footage), and
// the kinds of streams of a stored video, read by ffprobe.
function inTempFolder(work) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-stack-w8-'))
  try { return work(dir) } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}
const videoWithSound = (seconds) => inTempFolder((dir) => {
  const file = path.join(dir, 'recap.mp4')
  const made = spawnSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=640x360:rate=25:duration=${seconds}`, '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', file], { encoding: 'utf8', windowsHide: true })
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
  if (MODE !== 'before' && MODE !== 'after') throw new Error('say "before" (the W7 state) or "after" (W8 applied)')
  const like = (field) => `(SELECT pg_get_constraintdef(c.oid) LIKE '%''${field}''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text`
  const state = docker(['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], {
    input: `SELECT ${[LAST_OF_W7, ...ALL_NEW].map(like).join(" || '/' || ")} || '/' || (SELECT count(*) FROM braunwork_private.website_documents);`,
  })
  const w8 = MODE === 'after' ? 'true' : 'false'
  const wanted = ['true', ...repeat(ALL_NEW.length, () => w8), String(DOCUMENTS)].join('/')
  if (state.status !== 0 || state.out !== wanted) {
    throw new Error(`${DB} must be running ${MODE === 'after' ? 'with W8 applied' : 'at the W7 state (W7 applied, W8 not)'} (found: ${state.out || state.err})`)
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
    // (a database without W8).
    const refusedByDatabaseOnly = (result, docKey, content) => as400(result) && same(validateWebsiteContent(docKey, content), content)
    const upload = async (r, g, b) => photoStore.save(await sharp({ create: { width: 480, height: 360, channels: 3, background: { r, g, b } } })
      .withExif({ IFD0: { Make: 'Stack check camera' }, IFD3: { GPSLatitudeRef: 'N' } }).jpeg().toBuffer())
    const others = (data) => ({ ...data, about: null, photos: null })
    try {
      const first = await rawPublic()
      check(`public route: success with all ${DOCUMENTS} sections`, first.success === true && Object.keys(first.data).length === DOCUMENTS, Object.keys(first.data ?? {}).join(','))

      // ---- About and Photos as an older website sends them ----
      let aboutDoc = await draft('about')
      const aboutPlain = { ...without(structuredClone(aboutDoc.draft_content), ABOUT_NEW), heading: `Stack check ${crypto.randomBytes(3).toString('hex')}` }
      const aboutPlainSaved = await save(ADMIN, 'about', aboutDoc.draft_revision, aboutPlain)
      check('about: a draft without the team event is saved; the backend\'s own check accepts it',
        !aboutPlainSaved.error && same(validateWebsiteContent('about', aboutPlain), aboutPlain), aboutPlainSaved.error?.code)
      const aboutPlainPublished = await publish('about', aboutPlainSaved.data?.draft_revision)
      const rawAboutPlain = (await rawPublic()).data?.about
      check('about without the team event: published; the public route sends it as stored', !aboutPlainPublished.error && same(rawAboutPlain, aboutPlain)
        && ABOUT_NEW.every((f) => !(f in rawAboutPlain)), aboutPlainPublished.error?.code)
      let photosDoc = await draft('photos')
      const photosPlain = without(structuredClone(photosDoc.draft_content), PHOTOS_NEW)
      photosPlain.home_cards[0] = { ...photosPlain.home_cards[0], alt: `Stack check ${crypto.randomBytes(3).toString('hex')}` }
      const photosPlainSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, photosPlain)
      check('photos: a draft without the new lists is saved; the backend\'s own check accepts it',
        !photosPlainSaved.error && same(validateWebsiteContent('photos', photosPlain), photosPlain), photosPlainSaved.error?.code)
      const photosPlainPublished = await publish('photos', photosPlainSaved.data?.draft_revision)
      const rawPhotosPlain = (await rawPublic()).data?.photos
      check('photos without the new lists: published; the public route sends it as stored', !photosPlainPublished.error && same(rawPhotosPlain, photosPlain)
        && PHOTOS_NEW.every((f) => !(f in rawPhotosPlain)), photosPlainPublished.error?.code)
      if (loadSiteContent) {
        const loaded = await publicContent()
        websiteCheck('about without the team event: the website loader fills in an empty title and text and keeps every stored field',
          loaded.about[TITLE] === '' && loaded.about[TEXT] === '' && same(storedPart(loaded.about, aboutPlain), aboutPlain), JSON.stringify([loaded.about[TITLE], loaded.about[TEXT]]))
        websiteCheck('photos without the new lists: the website loader fills them in as empty lists and keeps every stored field',
          same(loaded.photos[EVENT], []) && same(loaded.photos[YEARS], []) && same(storedPart(loaded.photos, photosPlain), photosPlain), JSON.stringify([loaded.photos[EVENT], loaded.photos[YEARS]]))
      }

      // ---- Uploads: recap videos (one made with sound, longer than a background video), pictures ----
      check('the backend has its own settings for a recap video: no sound kept, up to 120 seconds (a background video: 45)',
        RECAP_PROFILE !== null && RECAP_PROFILE.keepSound !== true && RECAP_PROFILE.maxSeconds === 120 && BACKGROUND_MOST === 45, JSON.stringify(RECAP_PROFILE))
      const long = videoWithSound(50)
      check('the test video made here has a picture and a sound track', same(streamKinds(long), ['audio', 'video']), streamKinds(long).join(','))
      const asBackground = await videoStore.save(long).then(() => 'saved', (error) => error?.code ?? 'error')
      check('video upload: the 50-second test video is refused as a background video (too long)', asBackground === 'VIDEO_TOO_LONG', asBackground)
      const recapOne = await videoStore.save(long, RECAP_PROFILE ?? {})
      const recapTwo = await videoStore.save(fs.readFileSync(SAMPLE), RECAP_PROFILE ?? {})
      const background = await videoStore.save(fs.readFileSync(SAMPLE))
      const never = await videoStore.save(fs.readFileSync(SAMPLE), RECAP_PROFILE ?? {})
      const storedVideo = videoStorage.files.get(`${recapOne.id}.mp4`)
      const storedPoster = videoStorage.files.get(`${recapOne.id}.jpg`)
      check('video upload: as a recap video the same file is cleaned by ffmpeg and stored with its still picture in a private bucket', Boolean(storedVideo) && Boolean(storedPoster) && videoStorage.bucket?.public === false
        && videoStorage.files.size === 8 && storedVideo.subarray(4, 8).toString('latin1') === 'ftyp' && storedPoster[0] === 0xff && storedPoster[1] === 0xd8
        && Math.round(recapOne.seconds) === 50,
        JSON.stringify({ files: [...videoStorage.files.keys()], bucket: videoStorage.bucket, seconds: recapOne.seconds }))
      check('video upload: a recap video is stored WITHOUT its sound track', same(streamKinds(storedVideo), ['video']) && same(streamKinds(videoStorage.files.get(`${recapTwo.id}.mp4`)), ['video']),
        JSON.stringify([streamKinds(storedVideo), streamKinds(videoStorage.files.get(`${recapTwo.id}.mp4`))]))
      const pictureOne = await upload(122, 90, 60)
      const pictureTwo = await upload(60, 90, 122)
      const pictureNever = await upload(90, 122, 60)
      const clips = [recapOne, recapTwo, background, never]
      const pics = [pictureOne, pictureTwo, pictureNever]
      const allVideos = async () => (await Promise.all(clips.map((c) => videoStatus(c.id)))).flat()
      const allPictures = async () => Promise.all(pics.map((p) => photoStatus(p.id)))
      check('public routes: uploaded videos (with their still pictures) and pictures no published document names are not served',
        (await allVideos()).every((s) => s === 404) && (await allPictures()).every((s) => s === 404))

      const aboutWith = { ...structuredClone(aboutPlain), [TITLE]: 'Team Building 2026', [TEXT]: 'Stack check: a day together, with ñ and “quotes”.\n\nThank you, team.' }
      const threeYears = [
        recap('2025', 'Stack check: a year of new kitchens.\n\nThank you for building with us.', recapOne.id),
        recap('2024', '', recapTwo.id),
        recap('2023', 'A message only: the video comes later.'),
      ]
      const twoPictures = [spot(pictureOne.id, 'Stack check: the team at a long table'), spot(pictureTwo.id, 'Stack check: the team outside', 'top')]
      const photosWith = { ...structuredClone(photosPlain), [EVENT]: twoPictures, [YEARS]: threeYears }
      check('the backend\'s own content check accepts a team event (About) and its pictures and three years (Photos) unchanged',
        same(validateWebsiteContent('about', aboutWith), aboutWith) && same(validateWebsiteContent('photos', photosWith), photosWith))
      // Every list W7 allows at its most, with made-up picture IDs.
      const fullestEarlier = Object.fromEntries(EARLIER_LISTS.map((name) => [name, repeat(W7_INPUTS.specs.photos.fields[name][2], () => spot(pictureOne.id))]))

      // ---- Before W8: the database refuses what only W8 allows ----
      if (MODE === 'before') {
        aboutDoc = await draft('about')
        photosDoc = await draft('photos')
        const tooEarly = [
          ['about', 'a team event (a title and a text)', aboutWith, aboutDoc],
          ['about', 'an empty team event (the page leaves it out while it is empty)', { ...aboutPlain, [TITLE]: '', [TEXT]: '' }, aboutDoc],
          ['photos', 'two pictures of the team event and three years', photosWith, photosDoc],
          ['photos', 'one year with a message only', { ...photosPlain, [YEARS]: [recap('2023', 'A message.')] }, photosDoc],
          ['photos', 'one picture of the team event', { ...photosPlain, [EVENT]: [twoPictures[0]] }, photosDoc],
          ['photos', 'the two new lists empty (the page leaves them out while they are empty)', { ...photosPlain, [EVENT]: [], [YEARS]: [] }, photosDoc],
        ]
        for (const [docKey, label, content, doc] of tooEarly) {
          const refused = await save(ADMIN, docKey, doc.draft_revision, content)
          check(`before W8: a ${docKey} draft with ${label} is refused by the database (shown as 400), though the backend's own check accepts it`,
            refusedByDatabaseOnly(refused, docKey, content), JSON.stringify(refused.error))
        }
        const earlierOver = sized({ ...photosPlain, ...structuredClone(fullestEarlier) }, EARLIER_LIMIT + 1)
        const earlierAt = sized({ ...photosPlain, ...structuredClone(fullestEarlier) }, EARLIER_LIMIT)
        const overRefused = await save(ADMIN, 'photos', photosDoc.draft_revision, earlierOver)
        check(`before W8: a Photos content of ${EARLIER_LIMIT + 1} bytes without any new list (one above the earlier limit, within the new ${PHOTOS_LIMIT}) is refused by the database, though the backend's own check accepts it`,
          refusedByDatabaseOnly(overRefused, 'photos', earlierOver), JSON.stringify(overRefused.error))
        if (laterFieldsRefusal) {
          const aboutMessage = laterFieldsRefusal('about', aboutWith, aboutDoc.draft_content) ?? ''
          websiteCheck('before W8: the page says the team event may not be in the database yet', /^Not saved\. You changed the team event: the database may not have that update yet\./.test(aboutMessage), aboutMessage)
          const photosMessage = laterFieldsRefusal('photos', photosWith, photosDoc.draft_content) ?? ''
          websiteCheck('before W8: the page says the pictures of the team event or the Year in review may not be in the database yet',
            /^Not saved\. You changed the pictures of the team event or the Year in review: the database may not have that update yet\./.test(photosMessage), photosMessage)
          websiteCheck('before W8: the page has no such message for a save that leaves the new fields out',
            laterFieldsRefusal('about', aboutPlain, aboutDoc.draft_content) === null && laterFieldsRefusal('photos', photosPlain, photosDoc.draft_content) === null)
        }
        // The same saves without the new fields go through.
        const atSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, earlierAt)
        check(`before W8: exactly ${EARLIER_LIMIT} bytes, every list at its most under the W7 rules, are still saved`, !atSaved.error && same((await draft('photos')).draft_content, earlierAt), atSaved.error?.code)
        const other = { ...photosPlain, process_video: [video(background.id, 'Stack check: a background video', 'On site')] }
        const otherSaved = await save(ADMIN, 'photos', atSaved.data?.draft_revision, other)
        check('before W8: everything else can be saved (here: the Process background video)', !otherSaved.error && same((await draft('photos')).draft_content, other), otherSaved.error?.code)
        const aboutOther = { ...aboutPlain, motto: 'Stack check: a motto.' }
        const aboutOtherSaved = await save(ADMIN, 'about', aboutDoc.draft_revision, aboutOther)
        check('before W8: the rest of About can be saved (here: the motto)', !aboutOtherSaved.error && same((await draft('about')).draft_content, aboutOther), aboutOtherSaved.error?.code)
        const stillPublished = (await rawPublic()).data
        check('before W8: nothing refused reached the public route; the published About and Photos are unchanged and no video or new picture is served',
          same(stillPublished.photos, photosPlain) && same(stillPublished.about, aboutPlain) && (await allVideos()).every((s) => s === 404) && (await allPictures()).every((s) => s === 404))
        const otherPublished = await publish('photos', otherSaved.data?.draft_revision)
        check('before W8: the Process background video is published and served; the recap videos are not', !otherPublished.error
          && same(await videoStatus(background.id), [200, 200]) && same(await videoStatus(recapOne.id), [404, 404]) && same(await videoStatus(recapTwo.id), [404, 404]), otherPublished.error?.code)
        photosDoc = await draft('photos')
        const back = await save(ADMIN, 'photos', photosDoc.draft_revision, { ...photosPlain, process_video: [video('')] })
        const backPublished = await publish('photos', back.data?.draft_revision)
        check('before W8: the background video taken out again is no longer served', !back.error && !backPublished.error
          && (await allVideos()).every((s) => s === 404), back.error?.code ?? backPublished.error?.code)
        aboutDoc = await draft('about')
        const aboutBack = await save(ADMIN, 'about', aboutDoc.draft_revision, aboutPlain)
        check('before W8: About is put back to the published content', !aboutBack.error, aboutBack.error?.code)
        check('public route: every document other than About and Photos is as before', same(others((await rawPublic()).data), others(first.data)))
        return
      }

      // ---- After W8: the team event (About) ----
      aboutDoc = await draft('about')
      const aboutSaved = await save(ADMIN, 'about', aboutDoc.draft_revision, aboutWith)
      check('about: a draft with a team event is saved', !aboutSaved.error && aboutSaved.data.draft_revision === aboutDoc.draft_revision + 1, aboutSaved.error?.code)
      check('about: the admin read returns the draft exactly as saved (the line breaks of the text too)', same((await draft('about')).draft_content, aboutWith))
      check('public route: the published About is unchanged while the team event is a draft', same((await rawPublic()).data.about, aboutPlain))
      const aboutVersions = await store.listVersions({ actorId: ADMIN, docKey: 'about', limit: 20 })
      check('about: history lists the draft with the title and the text of the team event as changed, and nothing else', !aboutVersions.error && aboutVersions.data[0].is_draft === true
        && same([...aboutVersions.data[0].changed_fields].sort(), [...ABOUT_NEW].sort()), JSON.stringify(aboutVersions.data?.[0]?.changed_fields))
      const aboutRevision = aboutSaved.data?.draft_revision
      const aboutRefusals = [
        ['a title of 81 characters', { [TITLE]: 't'.repeat(81) }],
        ['a title on two lines', { [TITLE]: 'Team\nBuilding' }],
        ['a title with a space at its end', { [TITLE]: 'Padded ' }],
        ['a text of 501 characters', { [TEXT]: 'x'.repeat(501) }],
        ['a text that ends with a line break', { [TEXT]: 'A day together.\n' }],
        ['a text with markup', { [TEXT]: 'A day <b>together</b>.' }],
        ['a text with a tab', { [TEXT]: 'One\tTwo' }],
        ['a text that is a list of lines', { [TEXT]: ['One.', 'Two.'] }],
        ['an unknown field', { team_event_photos: [] }],
        ['the pictures of the team event under About', { [EVENT]: [] }],
      ]
      for (const [label, patch] of aboutRefusals) {
        const content = { ...aboutWith, ...patch }
        const refused = await save(ADMIN, 'about', aboutRevision, content)
        check(`about refused by the database and by the backend's own check: ${label} (shown as 400)`, refusedByBoth(refused, 'about', content), JSON.stringify(refused.error))
      }
      const aboutStaff = await save(STAFF, 'about', aboutRevision, aboutPlain)
      check('about: staff without website access is refused, shown as 403', aboutStaff.error?.code === '42501' && mapWebsiteRpcError(aboutStaff.error, { mutation: true }).status === 403, JSON.stringify(aboutStaff.error))
      const aboutStale = await save(ADMIN, 'about', aboutRevision - 1, aboutPlain)
      check('about: a save from an outdated page is a conflict, shown as 409', mapWebsiteRpcError(aboutStale.error, { mutation: true }).status === 409, JSON.stringify(aboutStale.error))
      const aboutPublished = await publish('about', aboutRevision)
      check('about: previewed and published; the public route carries the team event exactly as saved', !aboutPublished.error && same((await rawPublic()).data.about, aboutWith), aboutPublished.error?.code)
      const longest = { ...aboutWith, [TITLE]: '\u00f1'.repeat(80), [TEXT]: `${'\u20ac'.repeat(249)}\n\n${'\u00f1'.repeat(249)}` }
      aboutDoc = await draft('about')
      const longestSaved = await save(ADMIN, 'about', aboutDoc.draft_revision, longest)
      check('about: a title of 80 characters and a text of 500 (a blank line in it) pass the backend\'s own check and are saved and read back unchanged',
        same(validateWebsiteContent('about', longest), longest) && !longestSaved.error && same((await draft('about')).draft_content, longest), longestSaved.error?.code)

      // ---- After W8: the pictures of the team event and the years (Photos) ----
      photosDoc = await draft('photos')
      const photosSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, photosWith)
      check('photos: a draft with two pictures of the team event and three years is saved', !photosSaved.error && photosSaved.data.draft_revision === photosDoc.draft_revision + 1, photosSaved.error?.code)
      check('photos: the admin read returns the draft exactly as saved', same((await draft('photos')).draft_content, photosWith))
      check('public routes: the recap videos, their still pictures and the team event pictures are still not served while they are only in a draft',
        (await allVideos()).every((s) => s === 404) && (await allPictures()).every((s) => s === 404))
      check('public route: the published Photos document is unchanged while the new lists are a draft', same((await rawPublic()).data.photos, photosPlain))
      const photosVersions = await store.listVersions({ actorId: ADMIN, docKey: 'photos', limit: 20 })
      check('photos: history lists the draft with the two new lists as changed, and nothing else', !photosVersions.error && photosVersions.data[0].is_draft === true
        && same([...photosVersions.data[0].changed_fields].sort(), [...PHOTOS_NEW].sort()), JSON.stringify(photosVersions.data?.[0]?.changed_fields))
      const photosRevision = photosSaved.data?.draft_revision
      const oneYear = threeYears[0]
      const photoRefusals = [
        [`${EVENT_MOST + 1} pictures of the team event`, { [EVENT]: repeat(EVENT_MOST + 1, () => spot(pictureOne.id)) }],
        ['a team event picture with a description of 161 characters', { [EVENT]: [spot(pictureOne.id, 'd'.repeat(161))] }],
        ['a team event picture with an unknown framing', { [EVENT]: [spot(pictureOne.id, '', 'middle')] }],
        ['a background video entry among the team event pictures', { [EVENT]: [video(recapOne.id)] }],
        [`${YEARS_MOST + 1} years`, { [YEARS]: repeat(YEARS_MOST + 1, (i) => recap(String(2026 - i))) }],
        ['a year of three characters', { [YEARS]: [{ ...oneYear, year: '202' }] }],
        ['a year that is a number', { [YEARS]: [{ ...oneYear, year: 2025 }] }],
        [`a message of ${MESSAGE_MOST + 1} characters`, { [YEARS]: [{ ...oneYear, text: 'm'.repeat(MESSAGE_MOST + 1) }] }],
        ['a message that ends with a line break', { [YEARS]: [{ ...oneYear, text: 'Thank you.\n' }] }],
        ['a message with markup', { [YEARS]: [{ ...oneYear, text: '<b>Thank you</b>' }] }],
        ['a video that is not a video ID', { [YEARS]: [{ ...oneYear, video: 'recap-2025.mp4' }] }],
        ['a year without its text key', { [YEARS]: [without(oneYear, ['text'])] }],
        ['a year with an extra key', { [YEARS]: [{ ...oneYear, title: 'Year in review' }] }],
        ['a video review in place of a year', { [YEARS]: [review(recapOne.id, 'A sample client')] }],
        ['a picture in place of a year', { [YEARS]: [spot(pictureOne.id)] }],
        ['years that are not a list', { [YEARS]: oneYear }],
        ['an unknown field', { year_recaps_2: [] }],
        ['the title of the team event under Photos', { [TITLE]: '' }],
      ]
      for (const [label, patch] of photoRefusals) {
        const content = { ...photosWith, ...patch }
        const refused = await save(ADMIN, 'photos', photosRevision, content)
        check(`photos refused by the database and by the backend's own check: ${label} (shown as 400)`, refusedByBoth(refused, 'photos', content), JSON.stringify(refused.error))
      }
      const reviewsDoc = await draft('reviews')
      const inReviews = { ...reviewsDoc.draft_content, [YEARS]: [oneYear] }
      const refusedInReviews = await save(ADMIN, 'reviews', reviewsDoc.draft_revision, inReviews)
      check('reviews: the years in review are refused there, shown as 400', refusedByBoth(refusedInReviews, 'reviews', inReviews), JSON.stringify(refusedInReviews.error))
      const photosStaff = await save(STAFF, 'photos', photosRevision, photosPlain)
      check('photos: staff without website access is refused, shown as 403', photosStaff.error?.code === '42501' && mapWebsiteRpcError(photosStaff.error, { mutation: true }).status === 403, JSON.stringify(photosStaff.error))
      const photosStale = await save(ADMIN, 'photos', photosRevision - 1, photosPlain)
      check('photos: a save from an outdated page is a conflict, shown as 409', mapWebsiteRpcError(photosStale.error, { mutation: true }).status === 409, JSON.stringify(photosStale.error))

      const photosPublished = await publish('photos', photosRevision)
      check('photos: previewed and published; the public route carries the pictures of the team event and the years exactly as saved', !photosPublished.error && same((await rawPublic()).data.photos, photosWith), photosPublished.error?.code)
      const videoUrl = `${base}/api/website/videos/${recapOne.id}`
      const whole = await fetch(videoUrl)
      const wholeBytes = Buffer.from(await whole.arrayBuffer())
      check('public video route: a published recap video is served as MP4, cacheable, no sniffing, ranges offered, without sound',
        whole.status === 200 && whole.headers.get('content-type') === 'video/mp4' && /public/.test(whole.headers.get('cache-control') ?? '')
          && whole.headers.get('x-content-type-options') === 'nosniff' && whole.headers.get('accept-ranges') === 'bytes' && wholeBytes.equals(storedVideo)
          && same(streamKinds(wholeBytes), ['video']),
        `${whole.status} ${whole.headers.get('content-type')} ${whole.headers.get('cache-control')}`)
      const part = await fetch(videoUrl, { headers: { Range: 'bytes=100-299' } })
      const partBytes = Buffer.from(await part.arrayBuffer())
      check('public video route: a byte range of the recap video is answered with exactly that part (206)', part.status === 206
        && part.headers.get('content-range') === `bytes 100-299/${storedVideo.length}` && partBytes.equals(storedVideo.subarray(100, 300)), `${part.status} ${part.headers.get('content-range')}`)
      const poster = await fetch(`${videoUrl}/poster`)
      check('public video route: the still picture of the recap video is served as JPEG', poster.status === 200 && poster.headers.get('content-type') === 'image/jpeg'
        && Buffer.from(await poster.arrayBuffer()).equals(storedPoster), `${poster.status} ${poster.headers.get('content-type')}`)
      check('public video route: the second recap video and its still picture are served too', same(await videoStatus(recapTwo.id), [200, 200]))
      const picture = await fetch(`${base}/api/website/photos/${pictureOne.id}`)
      const pictureBytes = Buffer.from(await picture.arrayBuffer())
      check('public photo route: a published picture of the team event is served as WebP, without camera or location details', picture.status === 200 && picture.headers.get('content-type') === 'image/webp'
        && pictureBytes.subarray(8, 12).toString('latin1') === 'WEBP' && !pictureBytes.includes('Stack check camera') && await photoStatus(pictureTwo.id) === 200,
        `${picture.status} ${picture.headers.get('content-type')}`)
      check('public routes: videos and pictures no published document names are not served; nor other or malformed IDs', same(await videoStatus(background.id), [404, 404])
        && same(await videoStatus(never.id), [404, 404]) && same(await videoStatus(crypto.randomUUID()), [404, 404]) && await status('/api/website/videos/not-an-id') === 404
        && await photoStatus(pictureNever.id) === 404)
      check('public routes: a recap video ID is not served as a picture, nor a picture ID as a video', await photoStatus(recapOne.id) === 404 && same(await videoStatus(pictureOne.id), [404, 404]))
      if (loadSiteContent) {
        const loaded = await publicContent()
        websiteCheck('photos with a team event and years: the website loader passes them on as published and keeps every stored field',
          same(loaded.photos[EVENT], twoPictures) && same(loaded.photos[YEARS], threeYears) && same(storedPart(loaded.photos, photosWith), photosWith), JSON.stringify(loaded.photos[YEARS]))
        websiteCheck('about with a team event: the website loader passes the title and the text on as published (its line breaks too)',
          loaded.about[TITLE] === aboutWith[TITLE] && loaded.about[TEXT] === aboutWith[TEXT] && same(storedPart(loaded.about, aboutWith), aboutWith), JSON.stringify([loaded.about[TITLE], loaded.about[TEXT]]))
      }
      check('public route: every document other than About and Photos is as before', same(others((await rawPublic()).data), others(first.data)))

      // ---- A hundred pictures, twelve years, the longest messages; the size limits to the byte ----
      photosDoc = await draft('photos')
      const hundred = repeat(EVENT_MOST, (i) => spot(i % 2 ? pictureTwo.id : pictureOne.id, i ? '' : '\u00f1'.repeat(160), i % 3 ? 'center' : 'top'))
      const twelve = repeat(YEARS_MOST, (i) => recap(String(2026 - i), i < 2 ? `${'\u20ac'.repeat(299)}\n\n${'\u00f1'.repeat(299)}` : `Year ${2026 - i}.`, i % 2 ? recapTwo.id : recapOne.id))
      const photosMost = { ...structuredClone(photosWith), [EVENT]: hundred, [YEARS]: twelve, process_video: [video(recapOne.id, 'Stack check: also behind Process', 'On site')] }
      check(`the backend's own content check accepts ${EVENT_MOST} pictures of the team event and ${YEARS_MOST} years (two with a message of ${MESSAGE_MOST} characters) unchanged`, same(validateWebsiteContent('photos', photosMost), photosMost))
      const mostSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, photosMost)
      const mostPublished = await publish('photos', mostSaved.data?.draft_revision)
      check(`photos: ${EVENT_MOST} pictures, ${YEARS_MOST} years and the same video behind Process are saved, published and sent exactly as saved (${jsonbTextLength(photosMost)} bytes)`, !mostSaved.error && !mostPublished.error
        && same((await rawPublic()).data.photos, photosMost), mostSaved.error?.code ?? mostPublished.error?.code)
      photosDoc = await draft('photos')
      const fullest = { ...structuredClone(photosMost), ...structuredClone(fullestEarlier), [LAST_OF_W7]: repeat(W7_INPUTS.specs.photos.fields[LAST_OF_W7][2], (i) => review(recapOne.id, `Sample client ${i + 1}`)) }
      const between = sized(without(fullest, PHOTOS_NEW), EARLIER_LIMIT + 1)
      const atLimit = sized(fullest, PHOTOS_LIMIT)
      const overLimit = sized(fullest, PHOTOS_LIMIT + 1)
      check(`the backend's own check accepts the fullest Photos content at exactly ${PHOTOS_LIMIT} bytes and refuses it one byte above`,
        same(validateWebsiteContent('photos', atLimit), atLimit) && validateWebsiteContent('photos', overLimit) === null && jsonbTextLength(atLimit) === PHOTOS_LIMIT)
      const betweenSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, between)
      check(`photos: ${EARLIER_LIMIT + 1} bytes without any new list (above the earlier limit) are saved now`, !betweenSaved.error && same((await draft('photos')).draft_content, between), betweenSaved.error?.code)
      const overSaved = await save(ADMIN, 'photos', betweenSaved.data?.draft_revision, overLimit)
      check(`photos: ${PHOTOS_LIMIT + 1} bytes are refused by the database (shown as 400)`, refusedByBoth(overSaved, 'photos', overLimit), JSON.stringify(overSaved.error))
      const atSaved = await save(ADMIN, 'photos', betweenSaved.data?.draft_revision, atLimit)
      check(`photos: exactly ${PHOTOS_LIMIT} bytes, every list at its most, are saved and read back unchanged`, !atSaved.error && same((await draft('photos')).draft_content, atLimit), atSaved.error?.code)

      // ---- A year and a picture taken out: only they stop ----
      photosDoc = await draft('photos')
      const fewer = { ...structuredClone(photosWith), [YEARS]: threeYears.filter((entry) => entry.video !== recapTwo.id), [EVENT]: [twoPictures[0]],
        process_video: [video(recapOne.id, 'Stack check: also behind Process', 'On site')] }
      const fewerSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, fewer)
      check('public routes: a recap video and a team event picture taken out are still served while that is only a draft', !fewerSaved.error
        && same(await videoStatus(recapTwo.id), [200, 200]) && await photoStatus(pictureTwo.id) === 200, fewerSaved.error?.code)
      const fewerPublished = await publish('photos', fewerSaved.data?.draft_revision)
      check('public routes: once published, the recap video taken out (with its still picture) and the picture taken out are no longer served; the others stay',
        !fewerPublished.error && same(await videoStatus(recapTwo.id), [404, 404]) && await photoStatus(pictureTwo.id) === 404
          && same(await videoStatus(recapOne.id), [200, 200]) && await photoStatus(pictureOne.id) === 200, fewerPublished.error?.code)
      photosDoc = await draft('photos')
      const noYears = { ...structuredClone(fewer), [YEARS]: [], [EVENT]: [] }
      const noYearsSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, noYears)
      const noYearsPublished = await publish('photos', noYearsSaved.data?.draft_revision)
      check('public routes: with no year left, a video that is also behind Process stays served; the last team event picture is gone',
        !noYearsSaved.error && !noYearsPublished.error && same(await videoStatus(recapOne.id), [200, 200]) && await photoStatus(pictureOne.id) === 404
          && same((await rawPublic()).data.photos[YEARS], []) && same((await rawPublic()).data.photos[EVENT], []),
        noYearsSaved.error?.code ?? noYearsPublished.error?.code)
      if (loadSiteContent) {
        const loaded = (await publicContent()).photos
        websiteCheck('photos with the two new lists empty: the website loader passes the empty lists on', same(loaded[YEARS], []) && same(loaded[EVENT], []))
      }

      // ---- Everything new taken out again ----
      photosDoc = await draft('photos')
      const back = await save(ADMIN, 'photos', photosDoc.draft_revision, { ...structuredClone(photosPlain), [EVENT]: [], [YEARS]: [], process_video: [video('')] })
      const backPublished = await publish('photos', back.data?.draft_revision)
      check('public routes: no year, no team event picture and no Process video published: no video, still picture or new picture is served',
        !back.error && !backPublished.error && (await allVideos()).every((s) => s === 404) && (await allPictures()).every((s) => s === 404), back.error?.code ?? backPublished.error?.code)
      aboutDoc = await draft('about')
      const aboutBack = await save(ADMIN, 'about', aboutDoc.draft_revision, { ...structuredClone(aboutPlain), [TITLE]: '', [TEXT]: '' })
      const aboutBackPublished = await publish('about', aboutBack.data?.draft_revision)
      const aboutNow = (await rawPublic()).data.about
      check('about: the team event emptied again is saved and published; the public route sends an empty title and text', !aboutBack.error && !aboutBackPublished.error
        && aboutNow[TITLE] === '' && aboutNow[TEXT] === '', aboutBack.error?.code ?? aboutBackPublished.error?.code)
      check('public route: every document other than About and Photos is still as before', same(others((await rawPublic()).data), others(first.data)))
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
