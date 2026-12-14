// Puts the REAL Projects backend code in front of the throwaway database:
//
//   node tools/projects-sql/stack-check-p1.mjs
//
// HTTP request -> the real routes (backend/routes/projects.js and the
// project-access part of backend/routes/staff.js, with the real sign-in
// middleware) -> the real project store -> supabase-js -> PostgREST ->
// PostgreSQL with the Projects script applied. That is the path the
// backend uses against Supabase, with each person's own token.
//
// Needs the bw-rehearsal-db container with Projects applied
// (tools/website-sql/setup-rehearsal.sh, rehearse-w2.mjs, then
// tools/projects-sql/rehearse-p1.mjs). It starts one more throwaway
// container, bw-rehearsal-rest (the cached PostgREST image, no download),
// published on 127.0.0.1 only on a random port, and removes it at the end.
// Fake data only; random secrets that live in this process's memory only
// and are never printed. Never the local Supabase stack, never the shared
// database, and no .env.
//
// Two things here are stand-ins, because this throwaway setup has no
// Supabase Auth and no Supabase Storage:
//   - "who is this token?" is answered by checking the token's signature
//     with the same secret PostgREST uses (Supabase Auth does that for
//     real); everything after that, including the staff-profile lookup and
//     every permission, is the real code and the real database;
//   - photo FILES go to a private bucket kept in memory. The photo service
//     itself (sharp: checking, re-encoding, stripping details) is real,
//     and so is the list of photos in the database.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createProjectsRouter } from '../../backend/routes/projects.js'
import { createStaffRouter } from '../../backend/routes/staff.js'
import { PROJECTS_PAGE_SIZE } from '../../backend/services/projectStore.js'
import { createWebsiteContentStore } from '../../backend/services/websiteContentStore.js'
import { createWebsitePhotoStore } from '../../backend/services/websitePhotos.js'
import { projectLimits, projectStatuses } from '../../shared/projectSpec.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const sharp = requireBackend('sharp')

const DB = 'bw-rehearsal-db'
const REST = 'bw-rehearsal-rest'
const REST_IMAGE = 'public.ecr.aws/supabase/postgrest:v16.6'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const EDITOR = '22222222-2222-4222-8222-222222222222'
const VIEWER = '44444444-4444-4444-8444-444444444444'
const INACTIVE = '55555555-5555-4555-8555-555555555555'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 500) }) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const docker = (args, { input, env } = {}) => {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', windowsHide: true, env: { ...process.env, ...env } })
  return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const sql = (text, user = 'postgres') => docker(['exec', '-i', DB, 'psql', '-U', user, '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], { input: text })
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
  const state = sql(`SELECT concat_ws('/', to_regclass('public.projects') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE id IN ('${ADMIN}', '${EDITOR}', '${VIEWER}', '${INACTIVE}')),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%');`)
  if (state.status !== 0 || state.out !== 't/4/t') throw new Error(`${DB} must be running with Projects applied by rehearse-p1.mjs (found: ${state.out || state.err})`)
  if (docker(['image', 'inspect', REST_IMAGE]).status !== 0) throw new Error(`${REST_IMAGE} is not cached locally (no download is allowed)`)
  // A clean start: no project, no photo, no editor (throwaway container only).
  const clean = sql('DELETE FROM public.project_photos;\nDELETE FROM public.projects;\nDELETE FROM public.project_editors;')
  if (clean.status !== 0) throw new Error(`could not empty the project tables of the throwaway database: ${clean.err}`)

  const password = crypto.randomBytes(24).toString('hex')
  const secret = crypto.randomBytes(48).toString('hex')
  const set = sql(`ALTER ROLE authenticator PASSWORD '${password}';`, 'supabase_admin')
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
    const restUrl = `http://127.0.0.1:${Number(binding[0]?.split(':')[1])}`

    // supabase-js asks <url>/rest/v1/...; PostgREST itself serves at /.
    const rewrite = (input, init) => fetch(String(input).replace(`${restUrl}/rest/v1/`, `${restUrl}/`), init)
    const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    const anonKey = mint(secret, { role: 'anon' })
    // The same two kinds of client as backend/config/supabase.js makes.
    const personClient = (accessToken) => createClient(restUrl, anonKey, { global: { headers: { Authorization: `Bearer ${accessToken}` }, fetch: rewrite }, auth })
    const serviceClient = createClient(restUrl, mint(secret, { role: 'service_role' }), { global: { fetch: rewrite }, auth })
    const anonClient = createClient(restUrl, anonKey, { global: { fetch: rewrite }, auth })

    let ready = false
    for (let i = 0; i < 60 && !ready; i++) {
      const probe = await serviceClient.from('staff_profiles').select('id').limit(1)
      ready = !probe.error
      if (!ready) await sleep(500)
    }
    check('PostgREST answers', ready)
    if (!ready) return

    const logged = []
    const logger = { error: (...parts) => logged.push(parts), warn() {}, info() {}, log() {} }
    const storage = memoryStorage()
    const photoStore = createWebsitePhotoStore({ storageClient: storage, bucket: 'project-photos' })
    const app = express()
    app.locals.supabase = { auth: { async getUser(token) { const user = whoIs(secret, token); return user ? { data: { user }, error: null } : { data: { user: null }, error: { status: 401 } } } } }
    app.locals.createAuthenticatedSupabaseClient = personClient
    app.use('/api/admin/projects', createProjectsRouter({ enabled: true, photoStore, logger }))
    app.use('/api/admin/staff', createStaffRouter({
      supabaseAdmin: serviceClient, inviteRedirectTo: 'https://example.test/admin/invite', logger,
      websiteCmsEnabled: true, websiteStore: createWebsiteContentStore(serviceClient), projectsEnabled: true,
    }))
    // The same answer backend/server.js gives for a body over the size limit.
    app.use((error, req, res, next) => (error.type === 'entity.too.large' || error.type === 'entity.parse.failed'
      ? res.status(400).json({ success: false, message: 'Request body exceeds the allowed size.' })
      : next(error)))
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
    const base = `http://127.0.0.1:${server.address().port}`
    const tokens = Object.fromEntries(Object.entries({ admin: ADMIN, editor: EDITOR, viewer: VIEWER, inactive: INACTIVE, stranger: crypto.randomUUID() })
      .map(([name, sub]) => [name, mint(secret, { role: 'authenticated', sub })]))
    tokens.forged = mint(crypto.randomBytes(48).toString('hex'), { role: 'authenticated', sub: ADMIN })
    // One request. `who` names a token above, or null for no token.
    async function api(who, method, address, { json, body, type } = {}) {
      const headers = {}
      if (who) headers.Authorization = `Bearer ${tokens[who]}`
      if (json !== undefined) headers['Content-Type'] = 'application/json'
      if (type) headers['Content-Type'] = type
      const response = await fetch(`${base}/api/admin${address}`, { method, headers, body: json !== undefined ? JSON.stringify(json) : body })
      const kind = response.headers.get('content-type') ?? ''
      const payload = kind.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer())
      return { status: response.status, headers: response.headers, payload, data: payload?.data }
    }
    const P = '/projects'
    try {
      // ---- Who gets in ----
      const noToken = await Promise.all([api(null, 'GET', P), api(null, 'GET', `${P}/summary`), api(null, 'POST', P, { json: { name: 'X', project_type: 'other' } }),
        api(null, 'GET', `${P}/${crypto.randomUUID()}/photos/${crypto.randomUUID()}`), api(null, 'PUT', `/staff/${EDITOR}/projects-access`, { json: { enabled: true } })])
      check('no token: every project route and the access switch answer 401', noToken.every((r) => r.status === 401), noToken.map((r) => r.status).join(','))
      check('a token signed with another key: 401', (await api('forged', 'GET', P)).status === 401)
      check('a signed-in account without a staff profile: 403', (await api('stranger', 'GET', P)).status === 403 && (await api('stranger', 'POST', P, { json: { name: 'X', project_type: 'other' } })).status === 403)
      check('a deactivated staff member: 403', (await api('inactive', 'GET', P)).status === 403)
      const access = { admin: await api('admin', 'GET', `${P}/access`), viewer: await api('viewer', 'GET', `${P}/access`) }
      check('access: the administrator may edit, staff without project access may only view',
        access.admin.data?.is_admin === true && access.admin.data?.can_edit === true && access.viewer.data?.is_admin === false && access.viewer.data?.can_edit === false, JSON.stringify([access.admin.payload, access.viewer.payload]))
      const empty = await api('viewer', 'GET', P)
      const emptySummary = await api('viewer', 'GET', `${P}/summary`)
      check('no projects yet: an empty list and all-zero counts', empty.status === 200 && empty.data.items.length === 0 && empty.data.total === 0
        && emptySummary.status === 200 && emptySummary.data.total === 0 && projectStatuses.every((s) => emptySummary.data[s] === 0), JSON.stringify(emptySummary.payload))

      // ---- Create ----
      const house = {
        name: 'Stack check house — “Casa Ñ”', project_type: 'residential_construction', location: 'Imus, Cavite', status: 'planning',
        start_date: '2026-01-10', expected_completion_date: '2026-06-30', actual_completion_date: null,
        description: 'Two storeys.\nSecond line with ñ and \u{1F3E0}.', internal_notes: 'Staff only: gate code is with the foreman.',
      }
      const created = await api('admin', 'POST', P, { json: house })
      const id = created.data?.id
      check('admin creates a project: 201, stored exactly as sent, no photos', created.status === 201 && Object.entries(house).every(([k, v]) => created.data[k] === v) && created.data.photos.length === 0, JSON.stringify(created.payload))
      const reread = await api('viewer', 'GET', `${P}/${id}`)
      check('it is there after a fresh read by another staff member (name, dates, description, internal notes, timestamps)', reread.status === 200 && Object.entries(house).every(([k, v]) => reread.data[k] === v)
        && reread.data.created_at === reread.data.updated_at && !('created_by' in reread.data), JSON.stringify(reread.payload))
      check('create with a missing name, an unknown type, wrong date order or an unknown field: 400 with the field named', (await Promise.all([
        [{ ...house, name: '  ' }, 'name'], [{ ...house, project_type: 'spaceship' }, 'project_type'],
        [{ ...house, expected_completion_date: '2026-01-01' }, 'expected_completion_date'], [{ ...house, start_date: '2026-02-30' }, 'start_date'],
        [{ ...house, status: 'archived' }, 'status'], [{ ...house, name: 'x'.repeat(projectLimits.name + 1) }, 'name'],
      ].map(async ([json, field]) => { const r = await api('admin', 'POST', P, { json }); return r.status === 400 && typeof r.payload.errors?.[field] === 'string' }))).every(Boolean)
        && (await api('admin', 'POST', P, { json: { ...house, created_by: VIEWER } })).status === 400)
      check('only the name and the type are required', await (async () => {
        const r = await api('admin', 'POST', P, { json: { name: 'Bare minimum', project_type: 'other' } })
        return r.status === 201 && r.data.status === 'planning' && r.data.location === '' && r.data.start_date === null && r.data.description === ''
      })())
      check('staff without project access cannot create: 403', (await api('viewer', 'POST', P, { json: house })).status === 403)

      // ---- Project access through the Staff route ----
      check('staff cannot use the project-access switch: 403', (await api('viewer', 'PUT', `/staff/${VIEWER}/projects-access`, { json: { enabled: true } })).status === 403
        && (await api('editor', 'PUT', `/staff/${EDITOR}/projects-access`, { json: { enabled: true } })).status === 403)
      const give = await api('admin', 'PUT', `/staff/${EDITOR}/projects-access`, { json: { enabled: true } })
      const giveAgain = await api('admin', 'PUT', `/staff/${EDITOR}/projects-access`, { json: { enabled: true } })
      check('admin gives a staff member project access (twice is fine)', give.status === 200 && give.data.can_manage_projects === true && giveAgain.status === 200, JSON.stringify(give.payload))
      check('admin: unknown staff id 404, own id 409', (await api('admin', 'PUT', `/staff/${crypto.randomUUID()}/projects-access`, { json: { enabled: true } })).status === 404
        && (await api('admin', 'PUT', `/staff/${ADMIN}/projects-access`, { json: { enabled: true } })).status === 409)
      const staffList = await api('admin', 'GET', '/staff')
      const flag = (staffId) => staffList.data?.find((m) => m.id === staffId)?.can_manage_projects
      check('the staff list shows who has project access (and still the website access)', staffList.status === 200 && flag(EDITOR) === true && flag(VIEWER) === false && flag(INACTIVE) === false
        && staffList.data.every((m) => typeof m.can_manage_website === 'boolean'), JSON.stringify(staffList.data?.map((m) => [m.full_name, m.can_manage_projects])))
      check('the new editor may edit now', (await api('editor', 'GET', `${P}/access`)).data?.can_edit === true)

      // ---- Edit, status, dates, notes; two people at once ----
      const before = (await api('editor', 'GET', `${P}/${id}`)).data
      const patch = (who, expected, changes) => api(who, 'PATCH', `${P}/${id}`, { json: { expected_updated_at: expected, changes } })
      const edited = await patch('editor', before.updated_at, { status: 'ongoing', internal_notes: 'Changed by the editor.\nSecond line.', location: 'Bacoor, Cavite' })
      check('editor edits status, notes and location: 200, saved, other fields untouched, update time moved on', edited.status === 200 && edited.data.status === 'ongoing' && edited.data.internal_notes === 'Changed by the editor.\nSecond line.'
        && edited.data.location === 'Bacoor, Cavite' && edited.data.name === house.name && edited.data.description === house.description && edited.data.updated_at !== before.updated_at && edited.data.created_at === before.created_at, JSON.stringify(edited.payload))
      const stale = await patch('admin', before.updated_at, { name: 'Overwritten' })
      check('a second person saving from the older copy: 409, nothing overwritten', stale.status === 409 && stale.payload.code === 'PROJECT_CHANGED' && (await api('admin', 'GET', `${P}/${id}`)).data.name === house.name, JSON.stringify(stale.payload))
      const done = await patch('admin', edited.data.updated_at, { status: 'completed', actual_completion_date: '2026-07-04' })
      check('status Completed with an actual completion date: saved', done.status === 200 && done.data.status === 'completed' && done.data.actual_completion_date === '2026-07-04', JSON.stringify(done.payload))
      const badDates = await patch('admin', done.data.updated_at, { actual_completion_date: '2025-12-31' })
      check('a completion date before the start date: 400 with the field named, nothing saved', badDates.status === 400 && typeof badDates.payload.errors?.actual_completion_date === 'string'
        && (await api('admin', 'GET', `${P}/${id}`)).data.actual_completion_date === '2026-07-04', JSON.stringify(badDates.payload))
      const cleared = await patch('admin', done.data.updated_at, { status: 'on_hold', actual_completion_date: null, expected_completion_date: null })
      check('dates can be cleared again; status On Hold', cleared.status === 200 && cleared.data.actual_completion_date === null && cleared.data.expected_completion_date === null && cleared.data.status === 'on_hold', JSON.stringify(cleared.payload))
      check('staff without project access cannot edit: 403, nothing changed', (await patch('viewer', cleared.data.updated_at, { name: 'By viewer' })).status === 403
        && (await api('admin', 'GET', `${P}/${id}`)).data.updated_at === cleared.data.updated_at)
      check('an unknown project: 404 to read and to edit', (await api('admin', 'GET', `${P}/${crypto.randomUUID()}`)).status === 404
        && (await api('admin', 'PATCH', `${P}/${crypto.randomUUID()}`, { json: { expected_updated_at: cleared.data.updated_at, changes: { name: 'X' } } })).status === 404 && (await api('admin', 'GET', `${P}/not-an-id`)).status === 404)

      // ---- Photos ----
      const picture = (width, height, format, color = { r: 122, g: 90, b: 60 }) => {
        const image = sharp({ create: { width, height, channels: 3, background: color } })
        if (format === 'jpeg') return image.withExif({ IFD0: { Make: 'Stack check camera' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '14/1 25/1 0/1' } }).jpeg().toBuffer()
        return format === 'png' ? image.png().toBuffer() : image.webp().toBuffer()
      }
      const upload = (who, body, type, project = id) => api(who, 'POST', `${P}/${project}/photos`, { body, type })
      const uploads = [await upload('editor', await picture(1600, 1200, 'jpeg'), 'image/jpeg'), await upload('editor', await picture(900, 1400, 'png', { r: 20, g: 80, b: 120 }), 'image/png'),
        await upload('admin', await picture(1000, 1000, 'webp', { r: 200, g: 200, b: 190 }), 'image/webp')]
      check('three photos (JPEG, PNG, WebP) uploaded to one project: 201 each with size details', uploads.every((u) => u.status === 201 && typeof u.data.id === 'string' && u.data.width > 0 && u.data.bytes > 0), JSON.stringify(uploads.map((u) => u.payload)))
      const photoIds = uploads.map((u) => u.data?.id)
      const fileOf = (photoId) => storage.files.get(`project-photos/${photoId}.webp`)
      const meta = await sharp(fileOf(photoIds[0])).metadata()
      check('stored in the private bucket "project-photos" as WebP, without camera or location details', storage.buckets.get('project-photos')?.public === false && storage.buckets.size === 1
        && photoIds.every((p) => Buffer.isBuffer(fileOf(p))) && meta.format === 'webp' && !meta.exif && !meta.xmp && !meta.iptc, JSON.stringify({ format: meta.format, exif: Boolean(meta.exif), buckets: [...storage.buckets.values()] }))
      const withPhotos = await api('viewer', 'GET', `${P}/${id}`)
      check('the project lists its three photos, oldest first', withPhotos.data.photos.map((p) => p.id).join() === photoIds.join(), JSON.stringify(withPhotos.data.photos))
      const shown = await api('viewer', 'GET', `${P}/${id}/photos/${photoIds[0]}`)
      check('a signed-in staff member can view a photo: WebP, never cached or shared, no sniffing, exactly the stored file', shown.status === 200 && shown.headers.get('content-type') === 'image/webp'
        && shown.headers.get('cache-control') === 'private, no-store' && shown.headers.get('x-content-type-options') === 'nosniff' && shown.payload.equals(fileOf(photoIds[0])),
      `${shown.status} ${shown.headers.get('content-type')} ${shown.headers.get('cache-control')}`)
      const other = (await api('admin', 'POST', P, { json: { name: 'Other project', project_type: 'renovation' } })).data.id
      check('a photo is not served without a token (401), to a non-staff account (403), under another project (404), or with an unknown id (404)',
        (await api(null, 'GET', `${P}/${id}/photos/${photoIds[0]}`)).status === 401 && (await api('stranger', 'GET', `${P}/${id}/photos/${photoIds[0]}`)).status === 403
        && (await api('inactive', 'GET', `${P}/${id}/photos/${photoIds[0]}`)).status === 403
        && (await api('viewer', 'GET', `${P}/${other}/photos/${photoIds[0]}`)).status === 404 && (await api('viewer', 'GET', `${P}/${id}/photos/${crypto.randomUUID()}`)).status === 404)
      const filesBefore = storage.files.size
      const refusals = {
        'a text file': await upload('editor', Buffer.from('hello'), 'text/plain'),
        'a PDF': await upload('editor', Buffer.from('%PDF-1.7 not a photo'), 'application/pdf'),
        'a text file called a JPEG': await upload('editor', Buffer.from('this is not a photo at all'), 'image/jpeg'),
        'an SVG called a PNG': await upload('editor', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><script>alert(1)</script></svg>'), 'image/png'),
        'a tiny photo': await upload('editor', await picture(120, 120, 'jpeg'), 'image/jpeg'),
        'an empty file': await upload('editor', Buffer.alloc(0), 'image/jpeg'),
        'a file over 15 MB': await upload('editor', Buffer.alloc(15 * 1024 * 1024 + 1024, 1), 'image/jpeg'),
      }
      check('refused uploads: wrong file types (415), unreadable or too small photos (400), a file over 15 MB (400); nothing stored',
        refusals['a text file'].status === 415 && refusals['a PDF'].status === 415 && refusals['a text file called a JPEG'].status === 400 && refusals['an SVG called a PNG'].status === 400
        && refusals['a tiny photo'].status === 400 && refusals['an empty file'].status === 415 && refusals['a file over 15 MB'].status === 400 && storage.files.size === filesBefore
        && (await api('viewer', 'GET', `${P}/${id}`)).data.photos.length === 3, Object.entries(refusals).map(([k, r]) => `${k}: ${r.status}`).join(', '))
      check('staff without project access cannot upload or remove a photo: 403, nothing changed', (await upload('viewer', await picture(900, 900, 'jpeg'), 'image/jpeg')).status === 403
        && (await api('viewer', 'DELETE', `${P}/${id}/photos/${photoIds[0]}`)).status === 403 && storage.files.size === filesBefore && (await api('viewer', 'GET', `${P}/${id}`)).data.photos.length === 3)
      check('upload to an unknown project: 404, nothing stored', (await upload('editor', await picture(900, 900, 'jpeg'), 'image/jpeg', crypto.randomUUID())).status === 404 && storage.files.size === filesBefore)
      const removed = await api('editor', 'DELETE', `${P}/${id}/photos/${photoIds[1]}`)
      check('editor removes a photo: off the project, the file deleted from storage, no longer served', removed.status === 200 && !fileOf(photoIds[1]) && storage.files.size === filesBefore - 1
        && (await api('viewer', 'GET', `${P}/${id}/photos/${photoIds[1]}`)).status === 404 && (await api('viewer', 'GET', `${P}/${id}`)).data.photos.map((p) => p.id).join() === [photoIds[0], photoIds[2]].join()
        && (await api('editor', 'DELETE', `${P}/${id}/photos/${photoIds[1]}`)).status === 404, JSON.stringify(removed.payload))
      // The limit: fill the other project's list directly (throwaway
      // container only), then try one more through the route.
      const filled = sql(`INSERT INTO public.project_photos (id, project_id, width, height, bytes) SELECT gen_random_uuid(), '${other}', 800, 600, 1000 FROM generate_series(1, ${projectLimits.photosPerProject});`)
      const tooMany = await upload('editor', await picture(900, 900, 'jpeg'), 'image/jpeg', other)
      check(`a project with ${projectLimits.photosPerProject} photos takes no more: 409, nothing stored`, filled.status === 0 && tooMany.status === 409 && storage.files.size === filesBefore - 1, `${filled.err} ${tooMany.status}`)

      // ---- Search, filter, sort, pages: on stored data ----
      const batch = [
        ['Alvarez kitchen cabinets', 'modular_cabinetry', 'ongoing', '2026-03-01'], ['Bautista condo fit-out', 'interior_fit_out', 'planning', '2026-05-15'],
        ['Cruz house renovation', 'renovation', 'on_hold', '2026-02-01'], ['Dela Cruz cabinets', 'modular_cabinetry', 'completed', '2025-11-20'],
        ['Estrada office', 'commercial_installation', 'cancelled', null], ['100% oak wardrobe', 'modular_cabinetry', 'planning', null],
        ['Unit_7 interior design', 'interior_design', 'ongoing', '2026-04-10'], ['unit 7b interior design', 'interior_design', 'ongoing', '2026-04-11'],
        ...Array.from({ length: 16 }, (_, i) => [`Garcia row house ${String(i + 1).padStart(2, '0')}`, 'residential_construction', 'planning', null]),
      ]
      for (const [name, type, status, start] of batch) {
        const r = await api(type === 'modular_cabinetry' ? 'editor' : 'admin', 'POST', P, { json: { name, project_type: type, status, start_date: start } })
        if (r.status !== 201) throw new Error(`could not create "${name}": ${r.status}`)
      }
      const total = batch.length + 3 // + the house, "Bare minimum" and "Other project"
      const list = async (query = '') => (await api('viewer', 'GET', `${P}${query}`))
      const names = async (query) => (await list(query)).data.items.map((p) => p.name)
      const summary = (await api('viewer', 'GET', `${P}/summary`)).data
      const stored = Object.fromEntries(sql('SELECT status, count(*) FROM public.projects GROUP BY status;').out.split('\n').map((line) => line.split('|')).map(([s, n]) => [s, Number(n)]))
      check(`overview counts equal what the database holds (${total} projects)`, summary.total === total && projectStatuses.every((s) => summary[s] === (stored[s] ?? 0)), JSON.stringify([summary, stored]))
      const page1 = await list()
      const page2 = await list('?page=2')
      check(`pages: ${PROJECTS_PAGE_SIZE} on the first, the rest on the second, no project twice, the total on each; a page past the end is empty`, page1.data.items.length === PROJECTS_PAGE_SIZE && page2.data.items.length === total - PROJECTS_PAGE_SIZE
        && page1.data.total === total && page2.data.total === total && new Set([...page1.data.items, ...page2.data.items].map((p) => p.id)).size === total
        && (await list('?page=9')).status === 200 && (await list('?page=9')).data.items.length === 0, JSON.stringify([page1.data.items.length, page2.data.items.length, page1.data.total]))
      check('the list never carries the internal notes or the description; it carries the photo count', page1.data.items.every((p) => !('internal_notes' in p) && !('description' in p) && Number.isInteger(p.photo_count))
        && (await list('?q=stack check')).data.items[0].photo_count === 2 && (await list('?q=other project')).data.items[0].photo_count === projectLimits.photosPerProject)
      check('search by name: any letter case, part of a name', (await names('?q=CABINET')).sort().join('|') === 'Alvarez kitchen cabinets|Dela Cruz cabinets' && (await names('?q=casa ñ')).length === 1)
      check('search treats % and _ as plain characters', (await names('?q=%25')).join('|') === '100% oak wardrobe' && (await names('?q=_')).join('|') === 'Unit_7 interior design'
        && (await names('?q=unit 7')).join('|') === 'unit 7b interior design' && (await names('?q=nothing like this')).length === 0)
      check('filter by status and by type, alone and together with a search', (await list('?status=ongoing')).data.total === 3 && (await list('?type=modular_cabinetry')).data.total === 3
        && (await names('?type=modular_cabinetry&status=planning')).join('|') === '100% oak wardrobe' && (await names('?q=interior&status=ongoing&type=interior_design')).length === 2
        && (await list('?status=cancelled&type=renovation')).data.total === 0)
      const byName = await names('?sort=name')
      const byStart = (await list('?sort=start_date')).data.items.map((p) => p.start_date)
      const dated = byStart.filter(Boolean)
      check('sort: by name; by start date with undated projects last; newest and oldest are each other\'s reverse', byName[0] === '100% oak wardrobe' && byName[1] === 'Alvarez kitchen cabinets'
        && dated.join() === [...dated].sort().join() && byStart.indexOf(null) === dated.length && dated[0] === '2025-11-20'
        && (await names('?sort=newest'))[0] === batch.at(-1)[0] && (await names('?sort=oldest'))[0] === house.name, JSON.stringify([byName.slice(0, 3), byStart.slice(0, 8)]))
      const touched = (await list('?q=Estrada')).data.items[0]
      const full = (await api('admin', 'GET', `${P}/${touched.id}`)).data
      await api('admin', 'PATCH', `${P}/${touched.id}`, { json: { expected_updated_at: full.updated_at, changes: { location: 'Makati' } } })
      check('sort by recently updated: the project just edited comes first', (await names())[0] === 'Estrada office')
      check('an invalid filter, sort or page: 400', (await Promise.all(['?status=archived', '?type=spaceship', '?sort=price', '?page=0', '?page=abc', `?q=${'x'.repeat(projectLimits.search + 1)}`, '?color=red']
        .map(async (query) => (await list(query)).status))).every((status) => status === 400))

      // ---- Going around the backend: the database itself decides ----
      const viewerDirect = personClient(tokens.viewer)
      const viewerInsert = await viewerDirect.from('projects').insert({ name: 'Direct', project_type: 'other' })
      const viewerUpdate = await viewerDirect.from('projects').update({ name: 'Direct' }).eq('id', id).select('id')
      const viewerPhotoDelete = await viewerDirect.from('project_photos').delete().eq('id', photoIds[0]).select('id')
      const viewerGrant = await viewerDirect.from('project_editors').insert({ staff_id: VIEWER })
      check('staff without project access, talking to the database API directly with their own token: cannot create, edit, remove a photo or give themselves access',
        viewerInsert.error?.code === '42501' && !viewerUpdate.error && viewerUpdate.data.length === 0 && !viewerPhotoDelete.error && viewerPhotoDelete.data.length === 0 && viewerGrant.error?.code === '42501'
        && (await api('admin', 'GET', `${P}/${id}`)).data.name === house.name, JSON.stringify([viewerInsert.error, viewerUpdate.data, viewerPhotoDelete.data, viewerGrant.error]))
      const editorDirect = personClient(tokens.editor)
      const forgedStamp = await editorDirect.from('projects').insert({ name: 'Direct', project_type: 'other', created_by: ADMIN })
      const badStatus = await editorDirect.from('projects').insert({ name: 'Direct', project_type: 'other', status: 'archived' })
      const deleteProject = await editorDirect.from('projects').delete().eq('id', other)
      const selfGrant = await editorDirect.from('project_editors').insert({ staff_id: VIEWER })
      check('a project editor, directly: cannot forge who created a project, store an unknown status, delete a project or give access to others',
        forgedStamp.error?.code === '42501' && badStatus.error?.code === '23514' && deleteProject.error?.code === '42501' && selfGrant.error?.code === '42501',
        JSON.stringify([forgedStamp.error?.code, badStatus.error?.code, deleteProject.error?.code, selfGrant.error?.code]))
      const strangerRead = await personClient(tokens.stranger).from('projects').select('id')
      const inactiveRead = await personClient(tokens.inactive).from('project_photos').select('id')
      const anonRead = await anonClient.from('projects').select('id')
      const serviceRead = await serviceClient.from('projects').select('id')
      const serviceWrite = await serviceClient.from('project_editors').insert({ staff_id: VIEWER })
      check('directly: a non-staff account and a deactivated staff member see nothing; without a token and with the service key the tables are closed',
        !strangerRead.error && strangerRead.data.length === 0 && !inactiveRead.error && inactiveRead.data.length === 0
        && anonRead.error?.code === '42501' && serviceRead.error?.code === '42501' && serviceWrite.error?.code === '42501',
        JSON.stringify([strangerRead.data?.length, inactiveRead.data?.length, anonRead.error?.code, serviceRead.error?.code, serviceWrite.error?.code]))

      // ---- Access taken away again ----
      const take = await api('admin', 'PUT', `/staff/${EDITOR}/projects-access`, { json: { enabled: false } })
      check('admin removes project access: the former editor can still view but no longer create, edit or upload', take.status === 200 && take.data.can_manage_projects === false
        && (await api('editor', 'GET', `${P}/access`)).data.can_edit === false && (await api('editor', 'GET', `${P}/${id}`)).status === 200
        && (await api('editor', 'POST', P, { json: { name: 'After', project_type: 'other' } })).status === 403
        && (await upload('editor', await picture(900, 900, 'jpeg'), 'image/jpeg')).status === 403, JSON.stringify(take.payload))
      check('nothing went wrong unnoticed: the backend logged no error', logged.length === 0, JSON.stringify(logged))
      check('every project created through the routes is in the database with its creator recorded',
        sql(`SELECT concat_ws('/', count(*), count(*) FILTER (WHERE created_by = '${ADMIN}'), count(*) FILTER (WHERE created_by = '${EDITOR}')) FROM public.projects;`).out === `${total}/${total - 3}/3`,
        sql('SELECT created_by, count(*) FROM public.projects GROUP BY 1;').out)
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
