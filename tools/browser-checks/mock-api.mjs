// FAKE local API for checking the admin pages in a browser.
// Serves dist/ and imitates /api/auth, /api/admin/website, /api/admin/staff
// and /api/admin/projects (with the Website tab and the public Portfolio
// routes /api/website/projects and /api/website/project-photos) with in-memory
// data, following the SQL contracts in simplified form. No database, no .env,
// no real backend, Supabase or Gmail; fake people and fake passwords only.
// Listens on 127.0.0.1 only.
// Usage: node tools/browser-checks/mock-api.mjs [repoRoot] [port] [off]
// (normally started by run.mjs; repoRoot defaults to this repository).
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { validateWebsitePageContent, websiteOptionalFields, websitePageFields, websitePageKeys } from '../../shared/websiteContentSpec.js'
import { isProjectStatusFilter, projectActiveFilter, projectActiveStatuses, projectLimits, projectSorts, projectStatuses, projectTypeKeys, validateProject } from '../../shared/projectSpec.js'
import { projectGalleryPhotoIds, projectSlug, projectWebsitePublishProblems, publicProject, validateProjectWebsite } from '../../shared/projectWebsiteSpec.js'
import { applyProjectOrder, featureProject, newestProjectFirst, projectFeaturedLimit } from '../../shared/projectOrderSpec.js'
import { LOCAL_HOST, PORTS, REPO_ROOT } from './config.mjs'
import { createCustomersMock } from './mock-customers.mjs'

const repo = path.resolve(process.argv[2] ?? REPO_ROOT)
const port = Number(process.argv[3] ?? PORTS.apiOn)
const enabled = process.argv[4] !== 'off'
// "w1": a database that only has Contact and Footer (no page sections yet).
const docKeys = process.argv[4] === 'w1' ? ['contact', 'footer'] : ['contact', 'footer', ...websitePageKeys]
// The same "older database" also has no public side of projects (Portfolio off).
const portfolioOn = enabled && process.argv[4] !== 'w1'
// "w2": a database with the page sections whose rules do not know the fields
// that were added later (it refuses content that has one of them).
const knowsLaterFields = process.argv[4] !== 'w2'
const dist = path.join(repo, 'dist')
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp4': 'video/mp4' }

const ids = {
  admin: 'a0000000-0000-4000-8000-000000000001',
  staff: 'a0000000-0000-4000-8000-000000000002',
  viewer: 'a0000000-0000-4000-8000-000000000003',
  other: 'a0000000-0000-4000-8000-000000000005',
}
const profiles = {
  [ids.admin]: { id: ids.admin, full_name: 'Sample Admin', role: 'admin', is_active: true, can_manage_inquiries: true },
  [ids.staff]: { id: ids.staff, full_name: 'Sample Editor', role: 'staff', is_active: true, can_manage_inquiries: false, can_manage_website: true, can_manage_projects: true },
  [ids.viewer]: { id: ids.viewer, full_name: 'Sample Viewer', role: 'staff', is_active: true, can_manage_inquiries: false, can_manage_website: false },
  [ids.other]: { id: ids.other, full_name: 'Other Admin Person', role: 'admin', is_active: true },
  'a0000000-0000-4000-8000-000000000006': { id: 'a0000000-0000-4000-8000-000000000006', full_name: 'Inactive Person', role: 'staff', is_active: false, can_manage_inquiries: false, can_manage_website: false },
  // Customers: inquiry access (so customer access) but no project access.
  'a0000000-0000-4000-8000-000000000007': { id: 'a0000000-0000-4000-8000-000000000007', full_name: 'Sample Inquiry Staff', role: 'staff', is_active: true, can_manage_inquiries: true, can_manage_website: false, can_manage_projects: false },
}
// Settings → Activity: a fake history (newest first). The customer is shown
// by its CURRENT name, as the database does (Option B).
const activityEntries = (() => {
  const customer = 'c0000000-0000-4000-8000-0000000000c1'
  const project = 'p0000000-0000-4000-8000-0000000000p1'.replaceAll('p', 'b')
  const list = [
    { action: 'customer_updated', target_type: 'customer', target_id: customer, target_label: 'Zeta Client Holdings', changes: { name: 'changed' } },
    { action: 'customer_updated', target_type: 'customer', target_id: customer, target_label: 'Zeta Client Holdings', changes: { contact: { kind: 'phone', change: 'added' } } },
    { action: 'customer_archived', target_type: 'customer', target_id: customer, target_label: 'Zeta Client Holdings', changes: {} },
    { action: 'customer_restored', target_type: 'customer', target_id: customer, target_label: 'Zeta Client Holdings', changes: {} },
    { action: 'customer_created', target_type: 'customer', target_id: customer, target_label: 'Zeta Client Holdings', changes: {} },
    { action: 'project_status_changed', target_type: 'project', target_id: project, target_label: 'Sample townhouse build', changes: { status: { old: 'planning', new: 'ongoing' } } },
    { action: 'staff_role_changed', target_type: 'staff', target_id: 'a0000000-0000-4000-8000-000000000003', target_label: 'Sample Viewer', changes: { role: { old: 'staff', new: 'admin' } } },
    { action: 'website_published', target_type: 'website_page', target_id: 'home', target_label: 'home', changes: {} },
  ]
  for (let i = 0; list.length < 61; i += 1) {
    list.push({ action: 'inquiry_status_changed', target_type: 'inquiry', target_id: `d0000000-0000-4000-8000-${String(i).padStart(12, '0')}`, target_label: `Sample inquiry ${i + 1}`, changes: { status: { old: 'new', new: 'in_progress' } } })
  }
  return list.map((e, i) => ({ entry_key: `a${1000 - i}`, occurred_at: new Date(Date.parse('2026-12-16T10:00:00Z') - i * 3_600_000).toISOString(), actor_name: i === 6 ? 'Server (unidentified)' : 'Sample Admin', ...e }))
})()

const logins = { 'admin@example.com': ids.admin, 'staff@example.com': ids.staff, 'viewer@example.com': ids.viewer, 'inquiries@example.com': 'a0000000-0000-4000-8000-000000000007' }
const tokens = new Map()

const seed = {
  contact: { email: 'braunworkbuilderscorp@gmail.com', phone_e164: '+639054528100', instagram_handle: 'braunwork.h', location: 'Dasmariñas City, Cavite, Philippines' },
  footer: { company_name: 'Braunwork Builders Corporation', service_labels: ['Modular Kitchen', 'Closet', 'Vanity', 'Entertainment Cabinet', 'Countertops', 'Official / Store Installations'] },
}
const fields = { contact: ['email', 'instagram_handle', 'location', 'phone_e164'], footer: ['company_name', 'service_labels'] }
// Like the real database: the page sections were stored before the later
// fields existed, so the stored content does not have them.
const firstPages = JSON.parse(fs.readFileSync(path.join(repo, 'tools', 'website-sql', 'w2-inputs.json'), 'utf8')).seed
for (const key of websitePageKeys) {
  seed[key] = JSON.parse(JSON.stringify(firstPages[key]))
  fields[key] = websitePageFields(key)
}
// Like the real database (jsonb): the keys of every object come back sorted
// by length, then by text, not in the order they were saved in.
function stored(value) {
  if (Array.isArray(value)) return value.map(stored)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value)
      .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))
      .map((key) => [key, stored(value[key])]))
  }
  return value
}
let clock = Date.parse('2026-11-30T08:00:00Z')
const nextTime = () => new Date((clock += 60_000)).toISOString()
const versions = []
const docs = {}
for (const key of docKeys) {
  const id = randomUUID()
  versions.push({ id, doc_key: key, content: seed[key], unconfirmed: [...fields[key]], confirmed: [], changed: [], source: 'seed', restored_from: null, created_by: null, created_at: nextTime() })
  docs[key] = { draft: id, revision: 0, published: id, generation: 0 }
}
// One earlier draft by another admin, for the history labels.
{
  const id = randomUUID()
  versions.push({ id, doc_key: 'contact', content: { ...seed.contact, location: 'Old Location, Cavite' }, unconfirmed: [...fields.contact], confirmed: [], changed: ['location'], source: 'draft', restored_from: null, created_by: ids.other, created_at: nextTime() })
}
const grants = new Map()
// Uploaded photos (kept as sent; the real backend re-encodes them as WebP).
const photos = new Map()
const photoTypes = ['image/jpeg', 'image/png', 'image/webp']
const photoIdsOf = (content) => Object.values(content ?? {}).flat().map((spot) => spot.image).filter(Boolean)
const sendPhoto = (res, photo, cache) => { res.writeHead(200, { 'Content-Type': photo.type, 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' }); res.end(photo.bytes) }
// The Home background video (kept as sent; the real backend encodes it
// afresh). Its still picture is one fixed test picture.
const videos = new Map()
const videoTypes = ['video/mp4', 'video/quicktime']
// The kind each uploaded website video was sent with ('' for none).
const videoKinds = []
const videoIdsOf = (content) => Object.values(content ?? {}).flat().map((spot) => spot.video).filter(Boolean)
const fixture = (name) => fs.readFileSync(path.join(repo, 'tools', 'browser-checks', 'fixtures', name))
const sendVideoPart = (res, id, poster, cache) => sendPhoto(res, poster ? { type: 'image/jpeg', bytes: fixture('sample-video-poster.jpg') } : { type: 'video/mp4', bytes: videos.get(id) }, cache)
async function readBytes(req) { const parts = []; for await (const c of req) parts.push(c); return Buffer.concat(parts) }

const send = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)) }
const fail = (res, status, message, code) => send(res, status, { success: false, message, ...(code ? { code } : {}) })
async function readBody(req) { let raw = ''; for await (const c of req) raw += c; try { return raw ? JSON.parse(raw) : {} } catch { return {} } }
const userOf = (p) => ({ id: p.id, email: Object.keys(logins).find((k) => logins[k] === p.id) })
const version = (id) => versions.find((v) => v.id === id)
const canEdit = (p) => p.role === 'admin' || (p.role === 'staff' && p.can_manage_website === true)

function creator(v, viewer) {
  const admin = viewer.role === 'admin'
  let label
  if (v.created_by === null) label = 'Initial content'
  else if (v.created_by === viewer.id) label = 'You'
  else if (!profiles[v.created_by]) label = 'Former team member'
  else label = profiles[v.created_by].role === 'admin' ? 'Admin' : 'Staff'
  const out = { created_by_label: label }
  if (admin) { out.created_by = v.created_by; out.created_by_name = v.created_by ? profiles[v.created_by]?.full_name ?? null : null }
  return out
}
function versionView(v, viewer, detail) {
  const d = docs[v.doc_key]
  const base = { version_id: v.id, source: v.source, restored_from: v.restored_from, created_at: v.created_at, changed_fields: v.changed, confirmed_fields: v.confirmed, unconfirmed_fields: v.unconfirmed, is_draft: v.id === d.draft, is_published: v.id === d.published, ...creator(v, viewer) }
  return detail ? { ...base, doc_key: v.doc_key, content: stored(v.content) } : base
}

async function api(req, res, url) {
  const p = url.pathname, m = req.method
  if (p === '/api/website/content') {
    if (!enabled) return send(res, 200, { success: true, data: null })
    return send(res, 200, { success: true, data: Object.fromEntries(docKeys.map((key) => [key, stored(version(docs[key].published).content)])) })
  }
  // Public photos: only those the published Photos document names.
  const pp = /^\/api\/website\/photos\/([0-9a-f-]{36})$/.exec(p)
  if (pp) {
    const published = enabled && docs.photos ? photoIdsOf(version(docs.photos.published).content) : []
    return published.includes(pp[1]) && photos.has(pp[1]) ? sendPhoto(res, photos.get(pp[1]), 'public, max-age=86400') : fail(res, 404, 'Not found.')
  }
  // The public Home video: only the one the published Photos document names.
  const pv = /^\/api\/website\/videos\/([0-9a-f-]{36})(\/poster)?$/.exec(p)
  if (pv) {
    const published = enabled && docs.photos ? videoIdsOf(version(docs.photos.published).content) : []
    return published.includes(pv[1]) && videos.has(pv[1]) ? sendVideoPart(res, pv[1], Boolean(pv[2]), 'public, max-age=86400') : fail(res, 404, 'Video not found.')
  }
  // Public Portfolio: only the published copies; a photo only while a
  // published project names it.
  if (p === '/__test/portfolio-fail-next') { globalThis.failNextPortfolio = true; return send(res, 200, { ok: true }) }
  if (p.startsWith('/api/website/projects') || p.startsWith('/api/website/project-photos/') || p.startsWith('/api/website/project-videos/')) {
    if (globalThis.failNextPortfolio) { globalThis.failNextPortfolio = false; return fail(res, 503, 'The portfolio is unavailable right now.') }
    const shown = portfolioOn ? orderedProjects() : []
    if (p === '/api/website/projects') {
      if (!portfolioOn) return send(res, 200, { success: true, data: null })
      return send(res, 200, { success: true, data: shown.map((item) => { const { description, photo_ids, published_at, video, ...rest } = item; void photo_ids; void published_at; void video; return { ...rest, summary: description.replace(/\s+/g, ' ').slice(0, 220), photo_count: projectGalleryPhotoIds(item).length } }) })
    }
    const one = /^\/api\/website\/projects\/([a-z0-9-]{1,80})$/.exec(p)
    if (one) {
      const found = shown.find((item) => item.slug === one[1])
      if (!found) return fail(res, 404, 'Project not found.')
      const { published_at, ...rest } = found
      void published_at
      return send(res, 200, { success: true, data: rest })
    }
    // A project's film (and its still picture) only while a published
    // project names it.
    const vid = /^\/api\/website\/project-videos\/([0-9a-f-]{36})(\/poster)?$/.exec(p)
    if (vid) return shown.some((item) => item.video?.id === vid[1]) && projectFilms.has(vid[1]) ? sendFilmPart(res, vid[1], Boolean(vid[2]), 'public, max-age=300, must-revalidate') : fail(res, 404, 'Film not found.')
    const pic = /^\/api\/website\/project-photos\/([0-9a-f-]{36})$/.exec(p)
    const photo = pic && shown.some((item) => item.photo_ids.includes(pic[1])) && projectPhotos.get(pic[1])
    return photo ? sendPhoto(res, photo, 'public, max-age=300, must-revalidate') : fail(res, 404, 'Photo not found.')
  }
  if (p === '/api/auth/login' && m === 'POST') {
    const body = await readBody(req)
    const id = logins[String(body.email ?? '').toLowerCase()]
    if (!id || !body.password) return send(res, 401, { success: false })
    const access = randomUUID(); tokens.set(access, id)
    return send(res, 200, { access_token: access, refresh_token: randomUUID(), user: userOf(profiles[id]), staffProfile: profiles[id] })
  }
  const me = profiles[tokens.get((req.headers.authorization ?? '').replace(/^Bearer /, ''))]
  if (p === '/api/auth/me') return me ? send(res, 200, { user: userOf(me), staffProfile: me }) : send(res, 401, {})
  if (p === '/api/auth/logout') return send(res, 200, { success: true })
  if (p === '/api/auth/refresh') return send(res, 401, {})
  // Test hook: someone else saves meanwhile (bumps the revision).
  if (p === '/__test/video-kinds') return send(res, 200, { kinds: videoKinds })
  if (p === '/__test/sample-video') { res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' }); return res.end(fixture('sample-video.mp4')) }
  // An upright test film (360 × 640), as a phone films it.
  if (p === '/__test/sample-video-upright') { res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' }); return res.end(fixture('sample-video-upright.mp4')) }
  // The field names the stored draft of a section has.
  if (p === '/__test/website-draft') { const d = docs[url.searchParams.get('key')]; return send(res, 200, { fields: d ? Object.keys(version(d.draft).content) : [] }) }
  // Someone else saves a document meanwhile (?key=, Contact by default).
  if (p === '/__test/bump') { docs[url.searchParams.get('key') ?? 'contact'].revision += 1; return send(res, 200, { ok: true }) }
  // The next draft save of one document fails: ?mode=unknown (no answer,
  // nothing stored) or ?mode=error (refused, nothing stored).
  if (p === '/__test/fail-next-save') { globalThis.failNextSave = { key: url.searchParams.get('key'), mode: url.searchParams.get('mode') ?? 'error' }; return send(res, 200, { ok: true }) }
  // How many drafts a document has had saved (each save makes a version).
  if (p === '/__test/draft-count') { return send(res, 200, { count: versions.filter((v) => v.doc_key === url.searchParams.get('key') && v.source === 'draft').length }) }
  if (p === '/__test/fail-next-access') { globalThis.failNextAccess = true; return send(res, 200, { ok: true }) }
  // Projects test hooks: the next request fails; the next upload is refused;
  // someone else changes the first project meanwhile.
  if (p === '/__test/projects-fail-next') { globalThis.failNextProjects = true; return send(res, 200, { ok: true }) }
  if (p === '/__test/projects-refuse-photo') { globalThis.refuseNextProjectPhoto = true; return send(res, 200, { ok: true }) }
  if (p === '/__test/projects-touch') { const row = projects.find((item) => item.name === url.searchParams.get('name')); if (row) row.updated_at = projectTime(); return send(res, 200, { ok: Boolean(row) }) }
  // What the fake data holds for one project (for the checks only).
  if (p === '/__test/project-state') { const row = projects.find((item) => item.name === url.searchParams.get('name')); return send(res, 200, row ? { id: row.id, photo_ids: projectView(row).photos.map((ph) => ph.id), website: websiteOf(row.id) } : {}) }
  // --- The order of the projects on the website ---
  // Publishes ?count= more fake projects (one photo each, types in turn).
  if (p === '/__test/seed-portfolio') {
    const count = Math.min(60, Number(url.searchParams.get('count')) || 0)
    const kinds = ['modular_cabinetry', 'renovation', 'interior_fit_out', 'commercial_installation']
    const slugs = []
    for (let n = 1; n <= count; n += 1) {
      const number = String(n).padStart(2, '0')
      const row = addProject({ name: `Seeded project ${number}`, project_type: kinds[n % kinds.length], location: 'Sample City', status: 'completed', start_date: null, expected_completion_date: null, actual_completion_date: null, description: '', internal_notes: 'Seeded internal note: staff only.' })
      const photoId = randomUUID()
      projectPhotos.set(photoId, { project_id: row.id, type: 'image/jpeg', bytes: fixture('sample-video-poster.jpg'), row: { id: photoId, width: 640, height: 360, bytes: 1, created_at: projectTime() } })
      const content = { title: `Seeded Place ${number}`, description: `Public words of seeded project ${number}.`, category: kinds[n % kinds.length], location: n % 3 === 0 ? 'Other Town' : 'Sample City', year: null, cover_photo_id: photoId, photo_ids: [photoId] }
      const slug = `seeded-place-${number}`
      projectWebsites.set(row.id, { draft: { content, updated_at: projectTime() }, published: { slug, content, published_at: projectTime() } })
      slugs.push(slug)
    }
    return send(res, 200, { ok: true, slugs })
  }
  // ?on=0: a database without the order table (before p6_project_order.sql).
  if (p === '/__test/order-table') { orderTable = url.searchParams.get('on') !== '0'; return send(res, 200, { ok: true, table: orderTable }) }
  // The next star is refused once: someone else changed the featured projects meanwhile.
  if (p === '/__test/featured-changed-once') { globalThis.featuredChangedOnce = true; return send(res, 200, { ok: true }) }
  // Someone else features or unfeatures a project meanwhile (?slugs=a,b).
  if (p === '/__test/order-set') { projectOrder = { slugs: (url.searchParams.get('slugs') ?? '').split(',').filter(Boolean), updated_at: projectTime() }; return send(res, 200, { ok: true }) }
  if (p === '/__test/order-state') return send(res, 200, { table: orderTable, slugs: projectOrder.slugs, updated_at: projectOrder.updated_at })
  // A project leaves the website meanwhile.
  if (p === '/__test/unpublish-slug') {
    for (const [id, site] of projectWebsites) if (site.published?.slug === url.searchParams.get('slug')) projectWebsites.set(id, { draft: site.draft, published: null })
    return send(res, 200, { ok: true })
  }
  // The next draft save that has a Build Journey is refused the way a
  // database without the Build Journey script refuses it.
  if (p === '/__test/journey-not-ready') { globalThis.journeyNotReady = true; return send(res, 200, { ok: true }) }
  // The next film upload is refused the way a database without the films
  // script refuses it.
  if (p === '/__test/film-not-ready') { globalThis.filmNotReady = true; return send(res, 200, { ok: true }) }
  // Someone else saves the website draft of a project meanwhile.
  if (p === '/__test/project-website-touch') { const row = projects.find((item) => item.name === url.searchParams.get('name')); const site = row && projectWebsites.get(row.id); if (site?.draft) site.draft.updated_at = projectTime(); return send(res, 200, { ok: Boolean(site?.draft) }) }
  if (p === '/__test/customers-state') return send(res, 200, customersMock.state(url))
  if (p === '/__test/customers-touch') return send(res, 200, customersMock.touch(url))
  if (p === '/__test/customers-lose-next-answer') { customersMock.loseNextAnswer(); return send(res, 200, { ok: true }) }
  if (p === '/__test/inquiry-follow-up') return send(res, 200, customersMock.followUp(url))
  if (p === '/__test/inquiries-fail-next') { customersMock.failNextInquiry(url.searchParams.get('path') ?? ''); return send(res, 200, { ok: true }) }
  if (!me) return send(res, 401, { success: false })
  // Inquiries (enough for the inquiry page) and Customer Management.
  if (p === '/api/admin/gmail/connection') return send(res, 200, { connected: false })
  if (p.startsWith('/api/admin/inquiries')) return customersMock.inquiriesApi(req, res, url, me)
  if (p.startsWith('/api/admin/customers')) return customersMock.customersApi(req, res, url, me)
  // Settings: Activity and System (admin only), following
  // backend/routes/settings.js. Activity reading is on only in the "on"
  // mode; "off" answers ACTIVITY_DISABLED like a switched-off backend.
  if (p.startsWith('/api/admin/settings')) {
    if (me.role !== 'admin') return fail(res, 403, 'Admin access is required.')
    if (p === '/api/admin/settings/activity' && m === 'GET') {
      if (!enabled) return fail(res, 503, 'The activity history is not switched on.', 'ACTIVITY_DISABLED')
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const offset = Number(url.searchParams.get('offset') ?? '0')
      if (q.length > 100 || !Number.isInteger(offset) || offset < 0) return fail(res, 400, 'The search text or page is invalid.')
      const found = activityEntries.filter((e) => !q || e.actor_name.toLowerCase().includes(q) || e.target_label.toLowerCase().includes(q) || e.action.replaceAll('_', ' ').includes(q))
      return send(res, 200, { success: true, data: { entries: found.slice(offset, offset + 50), has_more: found.length > offset + 50, page_size: 50 } })
    }
    if (p === '/api/admin/settings/system' && m === 'GET') {
      return send(res, 200, { success: true, data: {
        backend_started_at: '2026-12-16T09:00:00.000Z',
        features: { website: enabled, projects: enabled, portfolio: portfolioOn, customers: enabled, activity: enabled },
        staff_invitations: { last_attempt: null },
        video_tools: { available: false, checked_at: '2026-12-16T09:00:05.000Z' },
        inquiry_confirmations: { worker_on: false },
        inquiry_email: { provider: 'gmail', ready: true, problems: [], notice_on: false, webhook_on: false },
      } })
    }
    return fail(res, 404, 'Not found.')
  }
  // Staff Management (admin only), following backend/routes/staff.js.
  if (p.startsWith('/api/admin/staff')) {
    if (me.role !== 'admin') return fail(res, 403, 'Admin access is required.')
    const listFields = (pr) => {
      const out = { id: pr.id, full_name: pr.full_name, role: pr.role, can_manage_inquiries: pr.can_manage_inquiries ?? false, is_active: pr.is_active, created_at: '2026-01-01T00:00:00Z' }
      if (enabled) out.can_manage_website = pr.can_manage_website === true
      if (enabled) out.can_manage_projects = pr.can_manage_projects === true
      return out
    }
    if (p === '/api/admin/staff' && m === 'GET') return send(res, 200, { success: true, data: Object.values(profiles).map(listFields) })
    const wa = /^\/api\/admin\/staff\/([0-9a-f-]+)\/website-access$/.exec(p)
    if (wa && m === 'PUT') {
      if (!enabled) return fail(res, 503, 'Website management is not enabled.', 'WEBSITE_CMS_DISABLED')
      const body = await readBody(req)
      if (wa[1] === me.id) return fail(res, 409, 'You cannot change your own website access.')
      if (globalThis.failNextAccess) { globalThis.failNextAccess = false; return fail(res, 503, 'The result of this change is unknown. Reload the staff list to check before trying again.') }
      const t = profiles[wa[1]]
      if (!t || t.role !== 'staff') return fail(res, 400, 'Target must be an existing staff member.')
      if (body.enabled && !t.is_active) return fail(res, 400, 'Target must be active.')
      if ((t.can_manage_website === true) === body.enabled) return fail(res, 400, 'Nothing to change.')
      t.can_manage_website = body.enabled
      return send(res, 200, { success: true, data: { staff_id: t.id, can_manage_website: t.can_manage_website } })
    }
    const pa = /^\/api\/admin\/staff\/([0-9a-f-]+)\/projects-access$/.exec(p)
    if (pa && m === 'PUT') {
      if (!enabled) return fail(res, 503, 'Project management is not enabled.', 'PROJECTS_DISABLED')
      const body = await readBody(req)
      if (pa[1] === me.id) return fail(res, 409, 'You cannot change your own project access.')
      const t = profiles[pa[1]]
      if (!t) return fail(res, 404, 'The staff account was not found.')
      t.can_manage_projects = body.enabled === true
      return send(res, 200, { success: true, data: { staff_id: t.id, can_manage_projects: t.can_manage_projects } })
    }
    const pm = /^\/api\/admin\/staff\/([0-9a-f-]+)$/.exec(p)
    if (pm && m === 'PATCH') {
      const body = await readBody(req); const t = profiles[pm[1]]
      // Like the database guard: a role or status change resets website access.
      if ((body.is_active !== undefined && body.is_active !== t.is_active) || (body.role !== undefined && body.role !== t.role)) t.can_manage_website = false
      Object.assign(t, body)
      // admin_update_staff_profile returns the base profile only (no W1 flag).
      const base = listFields(t); delete base.can_manage_website; delete base.can_manage_projects
      return send(res, 200, { success: true, data: [base] })
    }
    return fail(res, 404, 'Not found.')
  }
  if (p.startsWith('/api/admin/projects')) return projectsApi(req, res, url, me)
  if (!p.startsWith('/api/admin/website')) return send(res, 404, { success: false })
  if (!enabled) return fail(res, 503, 'Website management is not enabled.', 'WEBSITE_CMS_DISABLED')

  if (p === '/api/admin/website/access') return send(res, 200, { success: true, data: { is_admin: me.role === 'admin', can_edit: canEdit(me) } })
  if (!canEdit(me)) return fail(res, 403, 'Website management access is required.')

  if (p === '/api/admin/website/photos' && m === 'POST') {
    const type = String(req.headers['content-type'] ?? '')
    const bytes = await readBytes(req)
    if (!photoTypes.includes(type) || !bytes.length) return fail(res, 415, 'Use a JPEG, PNG or WebP photo.')
    const id = randomUUID()
    photos.set(id, { type, bytes })
    return send(res, 201, { success: true, data: { id, width: 1600, height: 1200, bytes: bytes.length } })
  }
  const ap = /^\/api\/admin\/website\/photos\/([0-9a-f-]{36})$/.exec(p)
  if (ap && m === 'GET') return photos.has(ap[1]) ? sendPhoto(res, photos.get(ap[1]), 'private, max-age=3600') : fail(res, 404, 'Not found.')

  if (p === '/api/admin/website/videos' && m === 'POST') {
    // A video review is sent with ?kind=review (stored with its sound), the
    // recap video of a year with ?kind=recap (stored without).
    if (url.searchParams.has('kind') && !['review', 'recap'].includes(url.searchParams.get('kind'))) return fail(res, 400, 'Unknown kind of video.')
    videoKinds.push(url.searchParams.get('kind') ?? '')
    const type = String(req.headers['content-type'] ?? '')
    const bytes = await readBytes(req)
    if (!videoTypes.includes(type) || bytes.subarray(4, 8).toString('latin1') !== 'ftyp') return fail(res, 400, 'This file could not be read as a video. Use an MP4 or MOV video.')
    const id = randomUUID()
    videos.set(id, bytes)
    return send(res, 201, { success: true, data: { id, width: 640, height: 360, seconds: 3, bytes: bytes.length } })
  }
  const av = /^\/api\/admin\/website\/videos\/([0-9a-f-]{36})(\/poster)?$/.exec(p)
  if (av && m === 'GET') return videos.has(av[1]) ? sendVideoPart(res, av[1], Boolean(av[2]), 'private, max-age=3600') : fail(res, 404, 'Video not found.')

  if (p === '/api/admin/website/documents') {
    return send(res, 200, { success: true, data: docKeys.map((key) => { const d = docs[key]; return { doc_key: key, draft_revision: d.revision, draft_differs: d.draft !== d.published, draft_unconfirmed_count: version(d.draft).unconfirmed.length, published_unconfirmed_count: version(d.published).unconfirmed.length, published_generation: d.generation, draft_updated_at: null, published_at: null } }) })
  }
  const vm = /^\/api\/admin\/website\/versions\/([0-9a-f-]+)$/.exec(p)
  if (vm) { const v = version(vm[1]); return v ? send(res, 200, { success: true, data: versionView(v, me, true) }) : fail(res, 404, 'Version not found.') }
  const dm = /^\/api\/admin\/website\/documents\/([a-z]+)(\/[a-z]+)?$/.exec(p)
  if (!dm || !docKeys.includes(dm[1])) return fail(res, 404, 'Unknown website document.')
  const key = dm[1], action = dm[2] ?? '', d = docs[key]
  if (action === '' && m === 'GET') {
    const dv = version(d.draft), pv = version(d.published)
    return send(res, 200, { success: true, data: { doc_key: key, draft_revision: d.revision, draft_version_id: d.draft, draft_content: stored(dv.content), unconfirmed_fields: dv.unconfirmed, published_version_id: d.published, published_content: stored(pv.content), published_generation: d.generation, draft_differs: d.draft !== d.published } })
  }
  if (action === '/versions' && m === 'GET') {
    const list = versions.filter((v) => v.doc_key === key).sort((a, b) => b.created_at.localeCompare(a.created_at))
    return send(res, 200, { success: true, data: list.map((v) => versionView(v, me, false)) })
  }
  const body = await readBody(req)
  const adminOnly = ['/restore', '/preview', '/publish']
  if (adminOnly.includes(action) && me.role !== 'admin') return fail(res, 403, 'Admin access is required.')
  const checkRevision = () => body.expected_revision !== d.revision
  if (action === '/draft' && m === 'PUT') {
    if (globalThis.failNextSave?.key === key) {
      const { mode } = globalThis.failNextSave
      globalThis.failNextSave = null
      if (mode === 'unknown') return fail(res, 503, 'The result of this change is unknown. Reload to check the current content before trying again.')
      return fail(res, 500, 'The draft could not be saved. Please try again.')
    }
    if (checkRevision()) return fail(res, 409, 'This content was changed meanwhile. Reload and try again.')
    const confirm = body.confirm_fields ?? []
    if (confirm.length && me.role !== 'admin') return fail(res, 403, 'Only an admin can confirm fields.')
    if (websitePageKeys.includes(key) && !validateWebsitePageContent(key, body.content)) return fail(res, 400, 'Invalid request.')
    if (!knowsLaterFields && websiteOptionalFields(key).some((name) => Object.hasOwn(body.content, name))) return fail(res, 400, 'Invalid request.')
    if (key === 'photos' && photoIdsOf(body.content).some((id) => !photos.has(id))) return fail(res, 400, 'A photo in this draft could not be found. Upload it again.')
    if (key === 'photos' && videoIdsOf(body.content).some((id) => !videos.has(id))) return fail(res, 400, 'The video in this draft could not be found. Upload it again.')
    const cur = version(d.draft)
    const changed = fields[key].filter((f) => JSON.stringify(body.content[f]) !== JSON.stringify(cur.content[f]))
    const unconf = [...new Set([...cur.unconfirmed, ...changed])].filter((f) => !confirm.includes(f)).sort()
    if (!changed.length && JSON.stringify(unconf) === JSON.stringify(cur.unconfirmed)) return fail(res, 400, 'Nothing to save.')
    const id = randomUUID()
    versions.push({ id, doc_key: key, content: body.content, unconfirmed: unconf, confirmed: confirm, changed, source: 'draft', restored_from: null, created_by: me.id, created_at: nextTime() })
    d.draft = id; d.revision += 1
    return send(res, 200, { success: true, data: { doc_key: key, draft_revision: d.revision, version_id: id, unconfirmed_fields: unconf } })
  }
  if (action === '/discard') {
    if (checkRevision()) return fail(res, 409, 'This content was changed meanwhile. Reload and try again.')
    if (d.draft === d.published) return fail(res, 400, 'Nothing to discard.')
    d.draft = d.published; d.revision += 1
    return send(res, 200, { success: true, data: { doc_key: key, draft_revision: d.revision, version_id: d.draft } })
  }
  if (action === '/restore') {
    if (checkRevision()) return fail(res, 409, 'This content was changed meanwhile. Reload and try again.')
    const src = version(body.version_id)
    const id = randomUUID()
    versions.push({ id, doc_key: key, content: src.content, unconfirmed: src.unconfirmed, confirmed: [], changed: [], source: 'restore', restored_from: src.id, created_by: me.id, created_at: nextTime() })
    d.draft = id; d.revision += 1
    return send(res, 200, { success: true, data: { doc_key: key, draft_revision: d.revision, version_id: id } })
  }
  if (action === '/preview') {
    if (checkRevision()) return fail(res, 409, 'This content was changed meanwhile. Reload and try again.')
    if (d.draft === d.published) return fail(res, 400, 'Nothing to preview.')
    const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '').slice(0, 11)
    grants.set(token, { key, version: d.draft, revision: d.revision, by: me.id, used: false })
    return send(res, 200, { success: true, data: { doc_key: key, preview_token: token, expires_at: new Date(Date.now() + 1800000).toISOString(), version_id: d.draft, draft_revision: d.revision } })
  }
  if (action === '/publish') {
    const g = grants.get(body.preview_token)
    if (!g || g.used || g.by !== me.id || g.key !== key) return fail(res, 410, 'This preview is no longer valid. Open a new preview.')
    if (g.revision !== d.revision || g.version !== d.draft) return fail(res, 409, 'This content was changed meanwhile. Reload and try again.')
    g.used = true; d.published = g.version; d.generation += 1
    return send(res, 200, { success: true, data: { doc_key: key, published_version_id: d.published, published_generation: d.generation } })
  }
  return fail(res, 404, 'Not found.')
}

// ---- Projects (internal project management), following
// backend/routes/projects.js in simplified form. Fake projects only. ----
const projects = []
const projectPhotos = new Map() // photo id -> { project_id, type, bytes, row }
// Project films (kept as sent; the real backend encodes them afresh). Their
// still picture is a fixed test picture: the upright one for the upright
// test film, the wide one for any other.
const projectFilms = new Map() // film id -> { project_id, bytes, row, poster }
const sendFilmPart = (res, id, poster, cache) => sendPhoto(res, poster ? { type: 'image/jpeg', bytes: fixture(projectFilms.get(id).poster) } : { type: 'video/mp4', bytes: projectFilms.get(id).bytes }, cache)
const FILM_NOT_READY = 'Films cannot be added on this system yet: a database update is still waiting. Remove the film to save the rest.'
let projectClock = Date.parse('2026-12-01T01:00:00Z')
const projectTime = () => new Date((projectClock += 60_000)).toISOString().replace('Z', '+00:00').replace(/\.(\d{3})/, '.$1000')
function addProject(value) {
  const now = projectTime()
  const row = { id: randomUUID(), ...value, created_at: now, updated_at: now }
  projects.push(row)
  return row
}
for (const sample of [
  { name: 'Sample kitchen renovation', project_type: 'renovation', location: 'Sample City', status: 'ongoing', start_date: '2026-10-05', expected_completion_date: '2027-01-20', actual_completion_date: null, description: 'Sample description of a kitchen renovation.\nSecond line.', internal_notes: 'Sample internal note: staff only.' },
  { name: 'Sample office fit-out', project_type: 'interior_fit_out', location: '', status: 'planning', start_date: null, expected_completion_date: null, actual_completion_date: null, description: '', internal_notes: '' },
  { name: 'Sample closet build', project_type: 'modular_cabinetry', location: 'Sample Town', status: 'completed', start_date: '2026-06-01', expected_completion_date: '2026-07-15', actual_completion_date: '2026-07-10', description: 'Sample closet.', internal_notes: '' },
]) addProject(sample)
const customersMock = createCustomersMock({ enabled, profiles, projects, addProject, projectTime, send, fail, readBody })
// The public side of a project: project id -> { draft, published }.
const projectWebsites = new Map()
const websiteOf = (id) => projectWebsites.get(id) ?? { draft: null, published: null }
function publishedProjects() {
  return [...projectWebsites.values()]
    .filter((site) => site.published)
    .map((site) => publicProject(site.published.slug, site.published.content, site.published.published_at))
    .filter(Boolean)
    .sort(newestProjectFirst)
}
// The featured projects (the star beside a project), following
// backend/sql/p6_project_order.sql in simplified form: the slugs to show
// first; every other project follows newest first. orderTable false: a
// database without that table.
let orderTable = true
let projectOrder = { slugs: [], updated_at: null }
const orderedProjects = () => applyProjectOrder(publishedProjects(), orderTable ? projectOrder.slugs : [])
// As backend/routes/projects.js reads it: the stored list without what is
// no longer on the website; null where nothing can be featured.
function featuredNow() {
  if (!portfolioOn || !orderTable) return null
  const idOf = new Map([...projectWebsites].filter(([, site]) => site.published).map(([id, site]) => [site.published.slug, id]))
  const slugs = [...new Set(projectOrder.slugs)].filter((slug) => idOf.has(slug))
  return { slugs, ids: slugs.map((slug) => idOf.get(slug)) }
}
const canEditProjects = (pr) => pr.role === 'admin' || (pr.role === 'staff' && pr.can_manage_projects === true)
const projectView = (row) => ({ ...row, photos: [...projectPhotos.values()].filter((ph) => ph.project_id === row.id).map((ph) => ph.row) })
const projectOrders = {
  recently_updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
  newest: (a, b) => b.created_at.localeCompare(a.created_at),
  oldest: (a, b) => a.created_at.localeCompare(b.created_at),
  name: (a, b) => a.name.localeCompare(b.name),
  start_date: (a, b) => (a.start_date ?? '9999').localeCompare(b.start_date ?? '9999'),
}
async function projectsApi(req, res, url, me) {
  const p = url.pathname, m = req.method
  if (!enabled) return fail(res, 503, 'Project management is not enabled.', 'PROJECTS_DISABLED')
  if (globalThis.failNextProjects) { globalThis.failNextProjects = false; return fail(res, 503, 'Unable to load projects right now. Please try again.') }
  const editor = canEditProjects(me)
  if (p === '/api/admin/projects/access') return send(res, 200, { success: true, data: { is_admin: me.role === 'admin', can_edit: editor, website: portfolioOn } })
  if (p === '/api/admin/projects/summary') {
    const data = { total: projects.length }
    for (const status of projectStatuses) data[status] = projects.filter((row) => row.status === status).length
    return send(res, 200, { success: true, data: { ...data, featured: featuredNow()?.slugs.length ?? null } })
  }
  if (p === '/api/admin/projects' && m === 'GET') {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
    const status = url.searchParams.get('status') ?? '', type = url.searchParams.get('type') ?? ''
    const sort = url.searchParams.get('sort') ?? 'recently_updated', page = Number(url.searchParams.get('page') ?? '1')
    const onlyFeatured = url.searchParams.get('featured') === '1'
    if (url.searchParams.has('featured') && !onlyFeatured) return fail(res, 400, 'The search or filter is invalid.')
    const state = featuredNow()
    if ((status && !isProjectStatusFilter(status)) || (type && !projectTypeKeys.includes(type)) || !projectSorts.includes(sort) || !(page >= 1) || q.length > projectLimits.search) return fail(res, 400, 'The search or filter is invalid.')
    const found = projects.filter((row) => (!onlyFeatured || state?.ids.includes(row.id)) && (!q || row.name.toLowerCase().includes(q)) && (!status || (status === projectActiveFilter ? projectActiveStatuses.includes(row.status) : row.status === status)) && (!type || row.project_type === type)).sort(projectOrders[sort])
    const pageSize = 2 // small, so the checks can turn pages
    const items = found.slice((page - 1) * pageSize, page * pageSize).map((row) => {
      const { description, internal_notes, ...rest } = row
      void description; void internal_notes
      const item = { ...rest, photo_count: projectView(row).photos.length }
      return state ? { ...item, on_website: Boolean(websiteOf(row.id).published), featured_place: state.ids.indexOf(row.id) + 1 || null } : item
    })
    if (onlyFeatured) items.sort((a, b) => a.featured_place - b.featured_place)
    return send(res, 200, { success: true, data: { items, total: found.length, page, page_size: pageSize, featured: state ? { count: state.slugs.length, limit: projectFeaturedLimit } : null } })
  }
  if (p === '/api/admin/projects' && m === 'POST') {
    if (!editor) return fail(res, 403, 'You do not have permission to change projects.')
    const { value, errors } = validateProject(await readBody(req))
    if (Object.keys(errors).length) return send(res, 400, { success: false, message: 'Check the project details.', errors })
    return send(res, 201, { success: true, data: projectView(addProject(value)) })
  }
  // The star beside a project, following backend/routes/projects.js.
  const starMatch = /^\/api\/admin\/projects\/([0-9a-f-]{36})\/featured$/.exec(p)
  if (starMatch && m === 'PUT') {
    if (!portfolioOn) return fail(res, 503, 'The website side of projects is not enabled.', 'PORTFOLIO_DISABLED')
    if (me.role !== 'admin') return fail(res, 403, 'Only an administrator can choose the featured projects.')
    const body = await readBody(req)
    if (Object.keys(body).length !== 1 || typeof body.featured !== 'boolean') return fail(res, 400, 'The request is invalid.')
    const state = featuredNow()
    if (!state) return fail(res, 400, 'Projects cannot be featured on this system yet: the database needs a small addition first (p6_project_order.sql). Until then the website shows the newest project first.', 'ORDER_NOT_READY')
    const slug = websiteOf(starMatch[1]).published?.slug
    if (!slug) return fail(res, 409, 'This project is not on the website. Publish it on its Website tab first.', 'NOT_ON_WEBSITE')
    const next = featureProject(state.slugs, slug, body.featured)
    if (!next.ok) return fail(res, 409, `${projectFeaturedLimit} projects are featured already. Take the star off one of them first.`, 'FEATURED_FULL')
    if (next.changed) {
      if (globalThis.featuredChangedOnce) { globalThis.featuredChangedOnce = false; return fail(res, 409, 'Someone else changed the featured projects in the meantime. Nothing was saved. Please try again.', 'FEATURED_CHANGED') }
      projectOrder = { slugs: next.slugs, updated_at: projectTime() }
    }
    return send(res, 200, { success: true, data: { featured: next.slugs.includes(slug), place: next.slugs.indexOf(slug) + 1 || null, count: next.slugs.length, limit: projectFeaturedLimit } })
  }
  // The Website tab, following backend/routes/projects.js.
  const wm = /^\/api\/admin\/projects\/([0-9a-f-]{36})\/website(\/publish|\/unpublish)?$/.exec(p)
  if (wm) {
    if (!portfolioOn) return fail(res, 503, 'The website side of projects is not enabled.', 'PORTFOLIO_DISABLED')
    const target = projects.find((item) => item.id === wm[1])
    if (!target) return fail(res, 404, 'Project not found.')
    const site = websiteOf(target.id)
    const own = projectView(target).photos.map((ph) => ph.id)
    const changed = () => send(res, 409, { success: false, code: 'WEBSITE_CHANGED', message: 'Someone else changed the website details in the meantime. Reload them and try again.' })
    if (!wm[2] && m === 'GET') return send(res, 200, { success: true, data: site })
    if (!wm[2] && m === 'PUT') {
      if (!editor) return fail(res, 403, 'You do not have permission to change projects.')
      const body = await readBody(req)
      const { value, errors } = validateProjectWebsite(body.content)
      if (Object.keys(errors).length) return send(res, 400, { success: false, message: 'Check the website details.', errors })
      if (value.photo_ids.some((id) => !own.includes(id))) return send(res, 400, { success: false, message: 'Check the website details.', errors: { photo_ids: 'A chosen photo is not part of this project. Choose the photos again.' } })
      if (site.draft ? Date.parse(body.expected_updated_at) !== Date.parse(site.draft.updated_at) : body.expected_updated_at !== null) return changed()
      if (value.video) {
        const film = projectFilms.get(value.video.id)
        if (!film || film.project_id !== target.id || film.row.seconds !== value.video.seconds) return send(res, 400, { success: false, message: 'Check the website details.', errors: { video: 'This film is not part of this project. Upload it again.' } })
      }
      if (value.journey && globalThis.journeyNotReady) {
        globalThis.journeyNotReady = false
        return send(res, 400, { success: false, code: 'JOURNEY_NOT_READY', message: 'The Build Journey cannot be saved on this system yet: a database update is still waiting. Use "Clear the Build Journey" to save the rest.' })
      }
      const next = { draft: { content: stored(value), updated_at: projectTime() }, published: site.published }
      projectWebsites.set(target.id, next)
      return send(res, 200, { success: true, data: next })
    }
    if (me.role !== 'admin') return fail(res, 403, 'Only an administrator can publish or unpublish a project.')
    if (wm[2] === '/publish' && m === 'POST') {
      const body = await readBody(req)
      if (!site.draft) return fail(res, 400, 'Save the website details first.')
      if (Date.parse(body.expected_updated_at) !== Date.parse(site.draft.updated_at)) return changed()
      const problems = projectWebsitePublishProblems(site.draft.content, own)
      if (Object.keys(problems).length) return send(res, 400, { success: false, code: 'WEBSITE_NOT_READY', message: 'This project cannot be published yet.', errors: problems })
      let slug = site.published?.slug
      if (!slug) {
        const taken = new Set([...projectWebsites.values()].map((item) => item.published?.slug).filter(Boolean))
        const base = projectSlug(site.draft.content.title)
        slug = base
        for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`
      }
      const next = { draft: site.draft, published: { slug, content: site.draft.content, published_at: projectTime() } }
      projectWebsites.set(target.id, next)
      return send(res, 200, { success: true, data: next })
    }
    if (wm[2] === '/unpublish' && m === 'POST') {
      projectWebsites.set(target.id, { draft: site.draft, published: null })
      return send(res, 200, { success: true, data: { published: null, was_published: Boolean(site.published) } })
    }
    return fail(res, 404, 'Not found.')
  }
  // Films, following backend/routes/projects.js: uploaded by editors, read
  // by staff; only while the website side is on.
  const fm = /^\/api\/admin\/projects\/([0-9a-f-]{36})\/films(?:\/([0-9a-f-]{36})(\/poster)?)?$/.exec(p)
  if (fm) {
    if (!portfolioOn) return fail(res, 503, 'The website side of projects is not enabled.', 'PORTFOLIO_DISABLED')
    const target = projects.find((item) => item.id === fm[1])
    if (!target) return fail(res, 404, 'Project not found.')
    if (!fm[2] && m === 'POST') {
      if (!editor) return fail(res, 403, 'You do not have permission to change projects.')
      const type = String(req.headers['content-type'] ?? '')
      const bytes = await readBytes(req)
      if (!videoTypes.includes(type) || !bytes.length) return fail(res, 415, 'This file could not be read as a film. Use an MP4 or MOV film.')
      if (globalThis.filmNotReady) { globalThis.filmNotReady = false; return fail(res, 400, FILM_NOT_READY, 'FILM_NOT_READY') }
      const id = randomUUID()
      const upright = bytes.equals(fixture('sample-video-upright.mp4'))
      const row = { id, width: upright ? 360 : 640, height: upright ? 640 : 360, seconds: 3, bytes: bytes.length, created_at: projectTime() }
      projectFilms.set(id, { project_id: target.id, bytes, row, poster: upright ? 'sample-video-upright-poster.jpg' : 'sample-video-poster.jpg' })
      return send(res, 201, { success: true, data: row })
    }
    const film = fm[2] && projectFilms.get(fm[2])
    if (m === 'GET' && film && film.project_id === target.id) return sendFilmPart(res, fm[2], Boolean(fm[3]), 'private, no-store')
    return fail(res, 404, 'Film not found.')
  }
  const pm = /^\/api\/admin\/projects\/([0-9a-f-]{36})(?:\/photos(?:\/([0-9a-f-]{36}))?)?$/.exec(p)
  const row = pm && projects.find((item) => item.id === pm[1])
  if (!pm || !row) return fail(res, 404, 'Project not found.')
  const photosPath = p.includes('/photos')
  if (!photosPath && m === 'GET') return send(res, 200, { success: true, data: projectView(row) })
  if (!photosPath && m === 'PATCH') {
    if (!editor) return fail(res, 403, 'You do not have permission to change projects.')
    const body = await readBody(req)
    if (Date.parse(body.expected_updated_at) !== Date.parse(row.updated_at)) return send(res, 409, { success: false, code: 'PROJECT_CHANGED', message: 'Someone else changed this project in the meantime. Reload it and try again.' })
    const { value, errors } = validateProject(body.changes, { partial: true, current: row })
    if (Object.keys(errors).length) return send(res, 400, { success: false, message: 'Check the project details.', errors })
    Object.assign(row, value, { updated_at: projectTime() })
    return send(res, 200, { success: true, data: projectView(row) })
  }
  if (photosPath && !pm[2] && m === 'POST') {
    if (!editor) return fail(res, 403, 'You do not have permission to change projects.')
    const type = String(req.headers['content-type'] ?? '')
    const bytes = await readBytes(req)
    if (!photoTypes.includes(type) || !bytes.length) return fail(res, 415, 'This file could not be read as a photo. Use a JPEG, PNG or WebP photo.')
    if (projectView(row).photos.length >= projectLimits.photosPerProject) return fail(res, 409, 'A project can have at most 60 photos. Remove one first.')
    if (globalThis.refuseNextProjectPhoto) { globalThis.refuseNextProjectPhoto = false; return fail(res, 400, 'This photo is too small. Use one that is at least 300 pixels on its shorter side.') }
    const id = randomUUID()
    const photoRow = { id, width: 640, height: 480, bytes: bytes.length, created_at: projectTime() }
    projectPhotos.set(id, { project_id: row.id, type, bytes, row: photoRow })
    return send(res, 201, { success: true, data: photoRow })
  }
  const photo = pm[2] && projectPhotos.get(pm[2])
  if (!photo || photo.project_id !== row.id) return fail(res, 404, 'Photo not found.')
  if (m === 'GET') return sendPhoto(res, photo, 'private, no-store')
  if (m === 'DELETE') {
    if (!editor) return fail(res, 403, 'You do not have permission to change projects.')
    // Like the database guard: a photo the published copy shows stays.
    if (websiteOf(row.id).published?.content.photo_ids.includes(pm[2])) return fail(res, 409, 'This photo is shown on the website. Publish the project without it, or unpublish the project, and then remove it.', 'PHOTO_ON_WEBSITE')
    projectPhotos.delete(pm[2])
    return send(res, 200, { success: true, data: { id: pm[2] } })
  }
  return fail(res, 404, 'Not found.')
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`)
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/__test/')) {
    try { return await api(req, res, url) } catch (error) { console.error(error); return send(res, 500, {}) }
  }
  let file = path.resolve(dist, `.${decodeURIComponent(url.pathname)}`)
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' })
  fs.createReadStream(file).pipe(res)
}).listen(port, LOCAL_HOST, () => console.log(`mock W1 server on http://${LOCAL_HOST}:${port} (${enabled ? 'on' : 'off'})`))
