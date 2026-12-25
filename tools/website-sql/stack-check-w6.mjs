// Puts the REAL backend code in front of the throwaway database, before
// and after W6:
//
//   node tools/website-sql/stack-check-w6.mjs before   (W5 state, no W6)
//   node tools/website-sql/stack-check-w6.mjs after    (W6 applied)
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
// W6 (the shared database until its stage runs). Ordinary saves of
// Services and Photos still work; a description of a further service, a
// picture of a material group, a further picture of a further service, a
// ninth picture of a service and a Photos content above the earlier size
// limit are refused by the database (shown as 400), although the
// backend's own check (already on the W6 rules) accepts them; the page's
// message names what was changed (laterFieldsRefusal).
//
// "after": the descriptions of the further services, up to 15 further
// pictures per service, up to 6 pictures per material group and up to 5
// further pictures per further service are saved through the real content
// store, refused when they break a rule, previewed and published; the
// fullest Photos content is accepted at exactly the new size limit and
// refused one byte above it; an uploaded picture is not served before the
// Photos document that names it is published, served after, and gone
// again when it is taken out. Picture files go to a stand-in kept in
// memory (this throwaway setup has no Supabase Storage). The website's own
// loader (src/data/siteContent.js) and the page's refusal message
// (src/admin/websiteManagement.js) are asked too; their checks are listed
// separately, marked [website]. Not covered: the sign-in step of the admin
// routes (unit-tested with mocks).
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { createWebsitePublicRouter } from '../../backend/routes/websitePublic.js'
import { mapWebsiteRpcError, validateWebsiteContent } from '../../backend/services/websiteCms.js'
import { createWebsiteContentStore } from '../../backend/services/websiteContentStore.js'
import { createWebsitePhotoStore } from '../../backend/services/websitePhotos.js'
import { createWebsiteVideoStore } from '../../backend/services/websiteVideos.js'
import { jsonbTextLength, websitePageKeys, websitePageSpecs } from '../../shared/websiteContentSpec.js'
import { REPO } from './build-w2.mjs'
import { addedFields, raisedLimits, widenedLists } from './build-w6.mjs'

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const sharp = requireBackend('sharp')
const DOCUMENTS = websitePageKeys.length + 2
const SERVICES_NEW = addedFields.services
const PHOTOS_NEW = addedFields.photos
const GROUPS = PHOTOS_NEW.filter((f) => f.startsWith('materials_group_'))
const FURTHER = PHOTOS_NEW.filter((f) => f.startsWith('services_other_more_'))
const SERVICE_LISTS = widenedLists.map((w) => w.name)
const WIDE = widenedLists[0].after
const EARLIER_WIDE = widenedLists[0].before
const PHOTOS_LIMIT = raisedLimits.photos.after
const EARLIER_LIMIT = raisedLimits.photos.before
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
const repeat = (length, make) => Array.from({ length }, (_, i) => make(i))
// The fields of a loaded content that the stored content has (the loader
// also fills in older optional fields the stored content lacks).
const storedPart = (loaded, stored) => Object.fromEntries(Object.entries(loaded).filter(([key]) => key in stored))

// A Photos content made exactly `bytes` long in the database's own count:
// the named lists filled to the given lengths, then descriptions of
// three-byte letters (one character each, in JavaScript and in the
// database), then one-byte letters for the rest.
const MATERIAL_LISTS = ['materials_more_1', 'materials_more_2', 'materials_more_3', 'materials_more_4', 'materials_more_5', 'materials_more_6']
const most = (name) => websitePageSpecs.photos.fields[name][2]
// Every list at its most (W6).
const FULLEST = Object.fromEntries([...SERVICE_LISTS, ...GROUPS, ...FURTHER, ...MATERIAL_LISTS, 'about_team_more'].map((name) => [name, most(name)]))
// Every list at its most under the W5 rules.
const FULLEST_EARLIER = Object.fromEntries([...SERVICE_LISTS.map((name) => [name, EARLIER_WIDE]), ...[...MATERIAL_LISTS, 'about_team_more'].map((name) => [name, most(name)])])
function photosOfSize(base, image, bytes, lists = FULLEST) {
  const content = structuredClone(base)
  for (const [name, length] of Object.entries(lists)) content[name] = repeat(length, () => spot(image))
  const spots = Object.values(content).flatMap((list) => (Array.isArray(list) ? list : [])).filter((x) => x && 'image' in x && 'alt' in x)
  for (const s of spots) s.alt = ''
  let left = bytes - jsonbTextLength(content)
  if (left < 0) throw new Error(`the fullest content without descriptions is already ${bytes - left} bytes`)
  for (const s of spots) {
    if (left <= 0) break
    const wide = Math.min(160, Math.floor(left / 3))
    const narrow = Math.min(160 - wide, left - 3 * wide)
    s.alt = `${'\u20ac'.repeat(wide)}${'d'.repeat(narrow)}`
    left -= 3 * wide + narrow
  }
  if (left !== 0 || jsonbTextLength(content) !== bytes) throw new Error(`could not make a content of exactly ${bytes} bytes`)
  return content
}

async function main() {
  if (MODE !== 'before' && MODE !== 'after') throw new Error('say "before" (the W5 state) or "after" (W6 applied)')
  const like = (field) => `(SELECT pg_get_constraintdef(c.oid) LIKE '%''${field}''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text`
  const state = docker(['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], {
    input: `SELECT ${['process_video', ...SERVICES_NEW, ...PHOTOS_NEW].map(like).join(" || '/' || ")} || '/' || (SELECT count(*) FROM braunwork_private.website_documents);`,
  })
  const w6 = MODE === 'after' ? 'true' : 'false'
  const wanted = ['true', ...repeat(SERVICES_NEW.length + PHOTOS_NEW.length, () => w6), String(DOCUMENTS)].join('/')
  if (state.status !== 0 || state.out !== wanted) {
    throw new Error(`${DB} must be running ${MODE === 'after' ? 'with W6 applied' : 'at the W5 state (W5 applied, W6 not)'} (found: ${state.out || state.err})`)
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
    const photoStore = createWebsitePhotoStore({ storageClient: photoStorage })
    const videoStore = createWebsiteVideoStore({ storageClient: memoryStorage() })
    app.use('/api/website', createWebsitePublicRouter({ enabled: true, store, logger: quiet, photoStore, videoStore, publishedPhotosTtlMs: 0 }))
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
    const base = `http://127.0.0.1:${server.address().port}`
    const publicContent = async () => (loadSiteContent ? loadSiteContent({ fetchImpl: (url, init) => fetch(`${base}${url}`, init) }) : null)
    const rawPublic = async () => (await fetch(`${base}/api/website/content`)).json()
    const status = async (url) => (await fetch(`${base}${url}`)).status
    const photoStatus = (id) => status(`/api/website/photos/${id}`)
    const allStatus = async (photos) => Promise.all(photos.map((p) => photoStatus(p.id)))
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
    // (a database without W6).
    const refusedByDatabaseOnly = (result, docKey, content) => as400(result) && same(validateWebsiteContent(docKey, content), content)
    const upload = async (r, g, b) => photoStore.save(await sharp({ create: { width: 480, height: 360, channels: 3, background: { r, g, b } } })
      .withExif({ IFD0: { Make: 'Stack check camera' }, IFD3: { GPSLatitudeRef: 'N' } }).jpeg().toBuffer())
    try {
      const first = await rawPublic()
      check(`public route: success with all ${DOCUMENTS} sections`, first.success === true && Object.keys(first.data).length === DOCUMENTS, Object.keys(first.data ?? {}).join(','))

      // ---- Services and Photos as an older website sends them ----
      let servicesDoc = await draft('services')
      const servicesPlain = { ...without(structuredClone(servicesDoc.draft_content), SERVICES_NEW), heading: `Stack check W6 heading ${crypto.randomBytes(3).toString('hex')}` }
      const servicesPlainSaved = await save(ADMIN, 'services', servicesDoc.draft_revision, servicesPlain)
      check('services: a draft without the descriptions of the further services is saved; the backend\'s own check accepts it',
        !servicesPlainSaved.error && same(validateWebsiteContent('services', servicesPlain), servicesPlain), servicesPlainSaved.error?.code)
      const servicesPlainPublished = await publish('services', servicesPlainSaved.data?.draft_revision)
      const rawServicesPlain = (await rawPublic()).data?.services
      check('services without the descriptions: published; the public route sends it as stored', !servicesPlainPublished.error && same(rawServicesPlain, servicesPlain)
        && !('other_descriptions' in rawServicesPlain), servicesPlainPublished.error?.code)
      if (loadSiteContent) {
        const loaded = (await publicContent()).services
        websiteCheck('services without the descriptions: the website loader fills in eight empty ones and keeps every stored field',
          same(loaded.other_descriptions, repeat(8, () => '')) && same(storedPart(loaded, servicesPlain), servicesPlain), JSON.stringify(loaded.other_descriptions))
      }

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
        const loaded = (await publicContent()).photos
        websiteCheck('photos without the new lists: the website loader fills each in as an empty list and keeps every stored field',
          PHOTOS_NEW.every((f) => same(loaded[f], [])) && same(storedPart(loaded, photosPlain), photosPlain), JSON.stringify(PHOTOS_NEW.map((f) => loaded[f])))
      }

      const pictures = [await upload(122, 90, 60), await upload(60, 90, 122), await upload(90, 122, 60), await upload(150, 150, 150)]
      const never = await upload(30, 30, 30)
      const storedMeta = await sharp(photoStorage.files.get(`${pictures[0].id}.webp`)).metadata()
      check('photo upload: stored as WebP without camera or location details, in a private bucket', storedMeta.format === 'webp' && !storedMeta.exif && !storedMeta.xmp
        && photoStorage.bucket?.public === false && photoStorage.files.size === 5, JSON.stringify({ format: storedMeta.format, exif: Boolean(storedMeta.exif), bucket: photoStorage.bucket }))
      check('public route: uploaded pictures no published list names are not served', (await allStatus([...pictures, never])).every((s) => s === 404))
      const [one, two, three, four] = pictures

      // ---- Before W6: the database refuses what only W6 allows ----
      if (MODE === 'before') {
        servicesDoc = await draft('services')
        const descriptions = ['Stack check: walls and ceilings', ...repeat(7, () => '')]
        const withDescriptions = { ...servicesPlain, other_descriptions: descriptions }
        const refusedDescriptions = await save(ADMIN, 'services', servicesDoc.draft_revision, withDescriptions)
        check('before W6: a description of a further service is refused by the database (shown as 400), though the backend\'s own check accepts it',
          refusedByDatabaseOnly(refusedDescriptions, 'services', withDescriptions), JSON.stringify(refusedDescriptions.error))
        if (laterFieldsRefusal) {
          websiteCheck('before W6: the page says the descriptions of the further services may not be in the database yet',
            /the descriptions of the further services/.test(laterFieldsRefusal('services', withDescriptions, servicesDoc.draft_content) ?? ''),
            laterFieldsRefusal('services', withDescriptions, servicesDoc.draft_content))
        }
        const emptyDescriptions = { ...servicesPlain, other_descriptions: repeat(8, () => '') }
        const refusedEmpty = await save(ADMIN, 'services', servicesDoc.draft_revision, emptyDescriptions)
        check('before W6: even eight empty descriptions are refused (the page leaves them out while they are empty)',
          refusedByDatabaseOnly(refusedEmpty, 'services', emptyDescriptions), JSON.stringify(refusedEmpty.error))

        photosDoc = await draft('photos')
        const sevenMore = { ...photosPlain, services_more_1: repeat(EARLIER_WIDE, (i) => spot(pictures[i % 4].id, `Stack check: picture ${i + 2}`)) }
        const sevenSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, sevenMore)
        check(`before W6: ${EARLIER_WIDE} further pictures of a service (8 in all) are still saved`, !sevenSaved.error, sevenSaved.error?.code)
        const photosRevision = sevenSaved.data?.draft_revision
        const stored = (await draft('photos')).draft_content
        const tooEarly = [
          ['a ninth picture of a service', { services_more_1: repeat(EARLIER_WIDE + 1, () => spot(one.id)) }, /more than 8 pictures of a service/],
          ['a picture of a material group', { materials_group_1: [spot(two.id)] }, /the pictures of a material group/],
          ['a further picture of a further service', { services_other_more_1: [spot(three.id)] }, /the further pictures of a further service/],
          ['an empty list of group pictures', { materials_group_6: [] }, /the pictures of a material group/],
        ]
        for (const [label, patch, words] of tooEarly) {
          const content = { ...sevenMore, ...patch }
          const refused = await save(ADMIN, 'photos', photosRevision, content)
          check(`before W6: ${label} is refused by the database (shown as 400), though the backend's own check accepts it`,
            refusedByDatabaseOnly(refused, 'photos', content), JSON.stringify(refused.error))
          if (laterFieldsRefusal) {
            const message = laterFieldsRefusal('photos', content, stored) ?? ''
            websiteCheck(`before W6: the page's message for ${label} names it`, words.test(message), message)
          }
        }
        // Valid on the W5 rules except for its size: refused only for that,
        // to the byte.
        const earlierAt = photosOfSize(sevenMore, four.id, EARLIER_LIMIT, FULLEST_EARLIER)
        const earlierOver = photosOfSize(sevenMore, four.id, EARLIER_LIMIT + 1, FULLEST_EARLIER)
        const refusedLarge = await save(ADMIN, 'photos', photosRevision, earlierOver)
        check(`before W6: a Photos content of ${EARLIER_LIMIT + 1} bytes (one above the earlier limit, within the new ${PHOTOS_LIMIT}) is refused by the database, though the backend's own check accepts it`,
          refusedByDatabaseOnly(refusedLarge, 'photos', earlierOver), JSON.stringify(refusedLarge.error))
        if (laterFieldsRefusal) {
          const message = laterFieldsRefusal('photos', earlierOver, stored) ?? ''
          websiteCheck('before W6: the page explains the refused large content (it changed the further pictures)', /^Not saved\./.test(message), message)
        }
        const atEarlier = await save(ADMIN, 'photos', photosRevision, earlierAt)
        check(`before W6: exactly ${EARLIER_LIMIT} bytes, every list at its most under the W5 rules, are still saved`, !atEarlier.error
          && same((await draft('photos')).draft_content, earlierAt), atEarlier.error?.code)
        const sevenAgain = await save(ADMIN, 'photos', atEarlier.data?.draft_revision, sevenMore)
        const stillPublished = (await rawPublic()).data
        check('before W6: nothing refused reached the public route; the published Services and Photos are unchanged',
          same(stillPublished.services, servicesPlain) && same(stillPublished.photos, photosPlain))
        const sevenPublished = await publish('photos', sevenAgain.data?.draft_revision)
        check('before W6: the 8 pictures of a service are published and served', !sevenPublished.error
          && (await allStatus(pictures)).every((s) => s === 200) && await photoStatus(never.id) === 404, sevenPublished.error?.code)
        photosDoc = await draft('photos')
        const back = await save(ADMIN, 'photos', photosDoc.draft_revision, photosPlain)
        const backPublished = await publish('photos', back.data?.draft_revision)
        check('before W6: the pictures taken out again are no longer served', !back.error && !backPublished.error
          && (await allStatus(pictures)).every((s) => s === 404), back.error?.code ?? backPublished.error?.code)
        return
      }

      // ---- After W6: the descriptions of the further services ----
      servicesDoc = await draft('services')
      const descriptions = ['Stack check: walls, ceilings and “quotes”', '', `${'\u00f1'.repeat(150)}${'\u20ac'.repeat(150)}`, '', '', '', '', 'Last place']
      const servicesWith = { ...servicesPlain, other_descriptions: descriptions }
      check('the backend\'s own content check accepts eight descriptions (one of 300 characters) unchanged', same(validateWebsiteContent('services', servicesWith), servicesWith))
      const servicesSaved = await save(ADMIN, 'services', servicesDoc.draft_revision, servicesWith)
      check('services: a draft with the descriptions of the further services is saved', !servicesSaved.error && servicesSaved.data.draft_revision === servicesDoc.draft_revision + 1, servicesSaved.error?.code)
      check('services: the admin read returns the draft exactly as saved', same((await draft('services')).draft_content, servicesWith))
      check('public route: the published Services is unchanged while the descriptions are a draft', same((await rawPublic()).data.services, servicesPlain))
      const servicesVersions = await store.listVersions({ actorId: ADMIN, docKey: 'services', limit: 20 })
      check('services: history lists the draft with the descriptions as changed', !servicesVersions.error && servicesVersions.data[0].is_draft === true
        && same(servicesVersions.data[0].changed_fields, SERVICES_NEW), JSON.stringify(servicesVersions.data?.[0]?.changed_fields))
      const servicesRevision = servicesSaved.data?.draft_revision
      const descriptionRefusals = [
        ['seven descriptions', descriptions.slice(0, 7)],
        ['nine descriptions', [...descriptions, '']],
        ['a description of 301 characters', ['d'.repeat(301), ...descriptions.slice(1)]],
        ['a description on two lines', ['One\nTwo', ...descriptions.slice(1)]],
        ['a description with a space at its end', ['Padded ', ...descriptions.slice(1)]],
        ['a description with markup', ['<b>bold</b>', ...descriptions.slice(1)]],
        ['a description that is a number', [7, ...descriptions.slice(1)]],
        ['descriptions that are not a list', 'Walls and ceilings'],
      ]
      for (const [label, value] of descriptionRefusals) {
        const content = { ...servicesWith, other_descriptions: value }
        const refused = await save(ADMIN, 'services', servicesRevision, content)
        check(`services refused by the database and by the backend's own check: ${label} (shown as 400)`, refusedByBoth(refused, 'services', content), JSON.stringify(refused.error))
      }
      const groupInServices = { ...servicesWith, materials_group_1: [] }
      const refusedGroupInServices = await save(ADMIN, 'services', servicesRevision, groupInServices)
      check('services: a list of the Photos document is refused there, shown as 400', refusedByBoth(refusedGroupInServices, 'services', groupInServices), JSON.stringify(refusedGroupInServices.error))
      const servicesStaff = await save(STAFF, 'services', servicesRevision, servicesPlain)
      check('services: staff without website access is refused, shown as 403', servicesStaff.error?.code === '42501' && mapWebsiteRpcError(servicesStaff.error, { mutation: true }).status === 403, JSON.stringify(servicesStaff.error))
      const servicesStale = await save(ADMIN, 'services', servicesRevision - 1, servicesPlain)
      check('services: a save from an outdated page is a conflict, shown as 409', mapWebsiteRpcError(servicesStale.error, { mutation: true }).status === 409, JSON.stringify(servicesStale.error))
      const servicesPublished = await publish('services', servicesRevision)
      check('services: previewed and published; the public route carries the descriptions exactly as saved', !servicesPublished.error && same((await rawPublic()).data.services, servicesWith), servicesPublished.error?.code)
      if (loadSiteContent) {
        websiteCheck('services with descriptions: the website loader passes them on as published', same((await publicContent()).services.other_descriptions, descriptions))
      }

      // ---- After W6: the new picture lists ----
      const photosWith = { ...structuredClone(photosPlain),
        services_more_1: repeat(WIDE, (i) => spot(pictures[i % 2].id, `Stack check: kitchen picture ${i + 2}`)),
        materials_group_1: repeat(6, (i) => spot(i === 5 ? three.id : two.id, i ? '' : 'Stack check: a group of finishes', i === 1 ? 'top' : 'center')),
        materials_group_6: [spot(three.id)],
        services_other_more_1: repeat(5, () => spot(one.id, 'Stack check: a further service, “ñ”')),
        services_other_more_8: [spot(four.id, '', 'left')] }
      check(`the backend's own content check accepts ${WIDE} further pictures of a service, 6 pictures of a group and 5 further pictures of a further service unchanged`,
        same(validateWebsiteContent('photos', photosWith), photosWith))
      photosDoc = await draft('photos')
      const photosSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, photosWith)
      check('photos: a draft with the new lists (and the longer list of a service) is saved', !photosSaved.error && photosSaved.data.draft_revision === photosDoc.draft_revision + 1, photosSaved.error?.code)
      check('photos: the admin read returns the draft exactly as saved', same((await draft('photos')).draft_content, photosWith))
      check('public route: the new pictures are still not served while they are only in a draft', (await allStatus(pictures)).every((s) => s === 404))
      check('public route: the published Photos document is unchanged while the new lists are a draft', same((await rawPublic()).data.photos, photosPlain))
      const changed = ['services_more_1', 'materials_group_1', 'materials_group_6', 'services_other_more_1', 'services_other_more_8']
      const photosVersions = await store.listVersions({ actorId: ADMIN, docKey: 'photos', limit: 20 })
      check('photos: history lists the draft with exactly the five changed lists', !photosVersions.error && photosVersions.data[0].is_draft === true
        && same([...photosVersions.data[0].changed_fields].sort(), [...changed].sort()), JSON.stringify(photosVersions.data?.[0]?.changed_fields))
      const photosRevision = photosSaved.data?.draft_revision
      const photoRefusals = [
        [`${WIDE + 1} further pictures of a service`, { services_more_1: repeat(WIDE + 1, () => spot(one.id)) }],
        ['seven pictures of a material group', { materials_group_2: repeat(7, () => spot(two.id)) }],
        ['six further pictures of a further service', { services_other_more_2: repeat(6, () => spot(three.id)) }],
        ['a group picture with a wrong key', { materials_group_1: [{ image: two.id, alt: '', position: 'center' }] }],
        ['a group picture that is not a photo ID', { materials_group_1: [spot('group.jpg')] }],
        ['a further picture with an unknown part to keep in view', { services_other_more_1: [spot(one.id, '', 'middle')] }],
        ['a further picture with a description of 161 characters', { services_other_more_1: [spot(one.id, 'd'.repeat(161))] }],
        ['group pictures that are not a list', { materials_group_1: spot(two.id) }],
        ['a seventh material group', { materials_group_7: [] }],
        ['a ninth further service', { services_other_more_9: [] }],
        ['descriptions of the further services in the Photos document', { other_descriptions: repeat(8, () => '') }],
      ]
      for (const [label, patch] of photoRefusals) {
        const content = { ...photosWith, ...patch }
        const refused = await save(ADMIN, 'photos', photosRevision, content)
        check(`photos refused by the database and by the backend's own check: ${label} (shown as 400)`, refusedByBoth(refused, 'photos', content), JSON.stringify(refused.error))
      }
      const photosStaff = await save(STAFF, 'photos', photosRevision, photosPlain)
      check('photos: staff without website access is refused, shown as 403', photosStaff.error?.code === '42501' && mapWebsiteRpcError(photosStaff.error, { mutation: true }).status === 403, JSON.stringify(photosStaff.error))
      const photosStale = await save(ADMIN, 'photos', photosRevision - 1, photosPlain)
      check('photos: a save from an outdated page is a conflict, shown as 409', mapWebsiteRpcError(photosStale.error, { mutation: true }).status === 409, JSON.stringify(photosStale.error))

      const photosPublished = await publish('photos', photosRevision)
      check('photos: previewed and published; the public route carries the new lists exactly as saved', !photosPublished.error && same((await rawPublic()).data.photos, photosWith), photosPublished.error?.code)
      const served = await fetch(`${base}/api/website/photos/${three.id}`)
      const servedBytes = Buffer.from(await served.arrayBuffer())
      check('public photo route: a picture named only in the material groups is served as WebP, cacheable, no sniffing',
        served.status === 200 && served.headers.get('content-type') === 'image/webp' && /public/.test(served.headers.get('cache-control') ?? '')
          && served.headers.get('x-content-type-options') === 'nosniff' && servedBytes.equals(photoStorage.files.get(`${three.id}.webp`)),
        `${served.status} ${served.headers.get('content-type')} ${served.headers.get('cache-control')}`)
      check('public photo route: a picture named only as the further picture of the eighth further service is served', await photoStatus(four.id) === 200)
      check('public photo route: the pictures of the longer list of a service are served', await photoStatus(one.id) === 200 && await photoStatus(two.id) === 200)
      check('public routes: a picture no published list names is not served; nor other or malformed IDs', await photoStatus(never.id) === 404
        && await photoStatus(crypto.randomUUID()) === 404 && await photoStatus('not-an-id') === 404)
      if (loadSiteContent) {
        const loaded = (await publicContent()).photos
        websiteCheck('photos with the new lists: the website loader passes them on as published', changed.every((f) => same(loaded[f], photosWith[f]))
          && PHOTOS_NEW.filter((f) => !changed.includes(f)).every((f) => same(loaded[f], [])), JSON.stringify(changed.map((f) => loaded[f]?.length)))
      }

      // ---- After W6: the size limit, to the byte ----
      const atLimit = photosOfSize(photosWith, one.id, PHOTOS_LIMIT)
      const overLimit = photosOfSize(photosWith, one.id, PHOTOS_LIMIT + 1)
      check(`the backend's own check accepts the fullest Photos content at exactly ${PHOTOS_LIMIT} bytes and refuses it one byte above`,
        same(validateWebsiteContent('photos', atLimit), atLimit) && validateWebsiteContent('photos', overLimit) === null)
      photosDoc = await draft('photos')
      const overSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, overLimit)
      check(`photos: ${PHOTOS_LIMIT + 1} bytes are refused by the database (shown as 400)`, refusedByBoth(overSaved, 'photos', overLimit), JSON.stringify(overSaved.error))
      const atSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, atLimit)
      check(`photos: exactly ${PHOTOS_LIMIT} bytes, every list at its most, are saved and read back unchanged`, !atSaved.error
        && same((await draft('photos')).draft_content, atLimit), atSaved.error?.code)
      const atPublished = await publish('photos', atSaved.data?.draft_revision)
      check('photos: the fullest content is previewed and published; the public route carries it exactly', !atPublished.error && same((await rawPublic()).data.photos, atLimit), atPublished.error?.code)

      // ---- One group picture taken out: only that one stops ----
      photosDoc = await draft('photos')
      const fewer = { ...structuredClone(photosWith), materials_group_6: [] }
      const fewerSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, fewer)
      const fewerPublished = await publish('photos', fewerSaved.data?.draft_revision)
      check('public photo route: a picture named in two group lists stays while one of them still names it',
        !fewerSaved.error && !fewerPublished.error && await photoStatus(three.id) === 200, fewerSaved.error?.code ?? fewerPublished.error?.code)
      photosDoc = await draft('photos')
      const fewest = { ...fewer, materials_group_1: fewer.materials_group_1.slice(0, 5) }
      const fewestSaved = await save(ADMIN, 'photos', photosDoc.draft_revision, fewest)
      check('public photo route: a group picture taken out is still served while that is only a draft', !fewestSaved.error && await photoStatus(three.id) === 200, fewestSaved.error?.code)
      const fewestPublished = await publish('photos', fewestSaved.data?.draft_revision)
      check('public photo route: once published, the group picture taken out is no longer served; the others stay',
        !fewestPublished.error && await photoStatus(three.id) === 404 && await photoStatus(two.id) === 200 && await photoStatus(four.id) === 200, fewestPublished.error?.code)

      // ---- Everything new taken out again ----
      photosDoc = await draft('photos')
      const back = await save(ADMIN, 'photos', photosDoc.draft_revision, { ...photosPlain, ...Object.fromEntries(PHOTOS_NEW.map((f) => [f, []])) })
      const backPublished = await publish('photos', back.data?.draft_revision)
      check('public route: with every new list empty and the list of a service back as before, none of the pictures is served',
        !back.error && !backPublished.error && (await allStatus([...pictures, never])).every((s) => s === 404), back.error?.code ?? backPublished.error?.code)
      servicesDoc = await draft('services')
      const servicesBack = await save(ADMIN, 'services', servicesDoc.draft_revision, { ...servicesPlain, other_descriptions: repeat(8, () => '') })
      const servicesBackPublished = await publish('services', servicesBack.data?.draft_revision)
      check('services: eight empty descriptions are saved and published', !servicesBack.error && !servicesBackPublished.error
        && same((await rawPublic()).data.services.other_descriptions, repeat(8, () => '')), servicesBack.error?.code ?? servicesBackPublished.error?.code)
      check('public route: every document other than Services and Photos is as before', same({ ...(await rawPublic()).data, services: null, photos: null }, { ...first.data, services: null, photos: null }))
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
