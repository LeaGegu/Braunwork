// Rehearses the W2 migration and its rollback in a THROWAWAY container.
//
//   node tools/website-sql/rehearse-w2.mjs
//
// Needs a running container named bw-rehearsal-db (the pinned PostgreSQL
// image on an internal Docker network, no published port) that already has
// the baseline, Migration A, the last-admin fix and W1, with the three
// fake staff rows of the rehearsal setup. It refuses any other container
// and never opens a network connection: every statement goes through
// `docker exec bw-rehearsal-db psql`. Never the local Supabase stack, never
// the shared database.
//
// Steps: W2 dry run (nothing may change) -> W2 -> checks as service_role
// (public read equals the built-in text; save, preview, publish, restore,
// discard; permissions; refusals) -> the database rules against the
// JavaScript rules on generated cases -> rollback dry run -> rollback
// (schema and data must equal the state before W2) -> W2 again -> W2 must
// refuse a second run. Leaves W2 applied.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { jsonbTextLength, validateWebsitePageContent } from '../../shared/websiteContentSpec.js'
import { builtInSiteContent as liveSiteContent } from '../../src/data/siteContent.js'
import { REPO, W2_FILE, W2_INPUTS, W2_ROLLBACK_FILE, build } from './build-w2.mjs'

// W2 as it was applied: its documents, rules and seeded text (frozen in
// w2-inputs.json). Fields added to the website later are not part of it.
const websitePageKeys = W2_INPUTS.pageKeys
const websitePageSpecs = W2_INPUTS.specs
const builtInSiteContent = { ...liveSiteContent, ...structuredClone(W2_INPUTS.seed) }

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 600) }) }
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')

function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true })
  return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
// One psql session as postgres. Returns exit status, output and messages.
function psql(sql, { stop = true } = {}) {
  return docker(['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t',
    '-v', `ON_ERROR_STOP=${stop ? 1 : 0}`], sql)
}
const value = (sql) => { const r = psql(sql); if (r.status !== 0) throw new Error(r.err.trim()); return r.out.trim() }
const lit = (text) => `'${String(text).replaceAll("'", "''")}'`
const json = (content) => `${lit(JSON.stringify(content))}::jsonb`
const dryRun = (text) => text.replace(/\nCOMMIT; {3}-- ROLLBACK; for a dry run\n$/, '\nROLLBACK;\n')

// Schema of the two schemas the website tables live in, and a fingerprint
// of every stored website row and of the staff rows.
const schemaExport = () => {
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=w2rehearsal'])
  if (r.status !== 0) throw new Error(r.err)
  return r.out
}
const dataFingerprint = () => value(`SELECT md5(concat_ws('|',
  (SELECT md5(coalesce(string_agg(t::text, E'\\n' ORDER BY t.request_id), '')) FROM braunwork_private.website_requests AS t),
  (SELECT md5(coalesce(string_agg(t::text, E'\\n' ORDER BY t.id), '')) FROM braunwork_private.website_document_versions AS t),
  (SELECT md5(coalesce(string_agg(t::text, E'\\n' ORDER BY t.id), '')) FROM braunwork_private.website_preview_grants AS t),
  (SELECT md5(coalesce(string_agg(t::text, E'\\n' ORDER BY t.doc_key), '')) FROM braunwork_private.website_documents AS t),
  (SELECT md5(coalesce(string_agg(t::text, E'\\n' ORDER BY t.id), '')) FROM braunwork_private.website_security_events AS t),
  (SELECT md5(coalesce(string_agg(t::text, E'\\n' ORDER BY t.id), '')) FROM public.staff_profiles AS t)))`)
const roleFingerprint = () => value(`SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s', r.rolname, m.rolname, g.rolname, am.admin_option, am.inherit_option, am.set_option), E'\\n'
  ORDER BY r.rolname, m.rolname, g.rolname), '')) || '/' || (SELECT string_agg(format('%s:%s', n.nspname, n.nspacl), ',' ORDER BY n.nspname) FROM pg_namespace AS n WHERE n.nspname IN ('public', 'braunwork_private'))
  FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member JOIN pg_roles AS g ON g.oid = am.grantor`)

// Calls an API function the way the backend does: logged in as
// authenticator (inside the container, over its own loopback), then
// service_role; one statement, its own transaction. Returns { ok, data } or
// { ok: false, code }.
function call(expression) {
  const r = docker(['exec', '-i', CONTAINER, 'psql', '-U', 'authenticator', '-h', '127.0.0.1', '-d', 'postgres', '-X', '-q', '-A', '-t',
    '-v', 'ON_ERROR_STOP=1'], `\\set VERBOSITY verbose\nSET ROLE service_role;\nSELECT ${expression};`)
  if (r.status === 0) {
    const text = r.out.trim()
    return { ok: true, data: text === '' ? null : JSON.parse(text) }
  }
  const code = /ERROR:\s+([0-9A-Z]{5}):/.exec(r.err)?.[1] ?? 'unknown'
  return { ok: false, code, message: r.err.trim().split('\n')[0] }
}
const uuid = () => crypto.randomUUID()
const saveDraft = (actor, key, revision, content) => call(`public.website_save_draft(${lit(actor)}, ${lit(key)}, ${revision}, ${json(content)}, '{}'::text[], ${lit(uuid())})`)
const getDocument = (key) => call(`public.website_admin_get_document(${lit(ADMIN)}, ${lit(key)})`)

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const { files } = build()
  for (const file of [W2_FILE, W2_ROLLBACK_FILE]) {
    if (fs.readFileSync(path.join(REPO, file), 'utf8').replaceAll('\r\n', '\n') !== files[file]) throw new Error(`${file} is not the generated file`)
  }
  const w2 = files[W2_FILE]
  const rollback = files[W2_ROLLBACK_FILE]

  const start = value(`SELECT (to_regclass('braunwork_private.website_documents') IS NOT NULL)::text || '/' ||
    (to_regprocedure('braunwork_private.website_validate_fields(jsonb, jsonb)') IS NOT NULL)::text`)
  if (start !== 'true/false') throw new Error(`the container must have W1 and not W2 (found ${start}); create a fresh one`)

  const schema0 = schemaExport()
  const data0 = dataFingerprint()
  const roles0 = roleFingerprint()
  // Contact and Footer as they are before W2. On a fresh database that is
  // the built-in content with no drafts; after prior-use.mjs (a database
  // that was in real use) it is whatever was published and drafted there.
  // W2 must leave it exactly as it is, so the checks compare with this.
  const publishedBefore = call('public.website_get_published()').data
  const listBefore = call(`public.website_admin_list_documents(${lit(ADMIN)})`).data
  const expectedPublished = { ...builtInSiteContent, contact: publishedBefore.contact, footer: publishedBefore.footer }

  // ---- 1. Dry run ----
  let r = psql(dryRun(w2))
  check('W2 dry run: exit 0', r.status === 0, r.err)
  check('W2 dry run: schema, data and role memberships unchanged', schemaExport() === schema0 && dataFingerprint() === data0 && roleFingerprint() === roles0)

  // ---- 2. Apply ----
  r = psql(w2)
  check('W2: exit 0', r.status === 0, r.err)
  check('W2: role memberships and schema grants unchanged', roleFingerprint() === roles0)
  const schema1 = schemaExport()
  const data1 = dataFingerprint()
  const allKeys = ['contact', 'footer', ...websitePageKeys]
  check(`W2: ${allKeys.length} documents`, value('SELECT string_agg(doc_key, \',\' ORDER BY doc_key COLLATE "C") FROM braunwork_private.website_documents') === [...allKeys].sort().join(','))
  r = psql(w2)
  check('W2 a second time: refused by its preflight, nothing changed', r.status !== 0 && /W2 preflight failed: W2 is already applied/.test(r.err) && schemaExport() === schema1 && dataFingerprint() === data1, r.err)

  // ---- 3. As the backend (service_role) ----
  const published = call('public.website_get_published()')
  check('public read: every document; pages with the built-in website content, Contact and Footer as before W2', published.ok && JSON.stringify(sortKeys(published.data)) === JSON.stringify(sortKeys(expectedPublished)),
    published.ok ? Object.keys(published.data).join(',') : published.message)
  for (const key of websitePageKeys) {
    const size = Number(value(`SELECT octet_length(v.content::text) FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id WHERE d.doc_key = ${lit(key)}`))
    check(`size of ${key} as the database stores it equals the JavaScript calculation (${size} bytes)`, size === jsonbTextLength(builtInSiteContent[key]), `${size} vs ${jsonbTextLength(builtInSiteContent[key])}`)
  }
  for (const role of ['anon', 'authenticated']) {
    const refused = psql(`SET ROLE ${role};\nSELECT public.website_get_published();`)
    check(`${role} cannot call the public read function directly`, refused.status !== 0 && /permission denied/.test(refused.err), refused.err)
  }
  const list = call(`public.website_admin_list_documents(${lit(ADMIN)})`)
  check('admin list: every document; no page has a draft, Contact and Footer are listed as before W2', list.ok && list.data.length === allKeys.length
    && list.data.filter((d) => websitePageKeys.includes(d.doc_key)).every((d) => d.draft_differs === false && d.draft_revision === 0)
    && JSON.stringify(sortKeys(list.data.filter((d) => !websitePageKeys.includes(d.doc_key)))) === JSON.stringify(sortKeys(listBefore)),
  list.ok ? JSON.stringify(list.data.filter((d) => !websitePageKeys.includes(d.doc_key))) : list.message)

  // Home: save -> preview -> publish.
  const home = structuredClone(builtInSiteContent.home)
  home.hero_title = 'Rehearsal headline'
  home.cards[1].title = 'Rehearsal card'
  let saved = saveDraft(ADMIN, 'home', 0, home)
  check('home: admin saves a draft (revision 1, changed fields named)', saved.ok && saved.data.draft_revision === 1, saved.message)
  let doc = getDocument('home')
  check('home: the draft differs from the website and holds the new text', doc.ok && doc.data.draft_differs === true && doc.data.draft_content.hero_title === 'Rehearsal headline'
    && doc.data.published_content.hero_title === builtInSiteContent.home.hero_title)
  const versions = call(`public.website_list_versions(${lit(ADMIN)}, 'home', 20, NULL)`)
  check('home: history lists the draft with its changed fields', versions.ok && versions.data.length === 2 && JSON.stringify(versions.data[0].changed_fields) === '["cards","hero_title"]', JSON.stringify(versions.data?.[0]))
  check('home: saving again with the old revision is a conflict (BW409)', saveDraft(ADMIN, 'home', 0, home).code === 'BW409')
  check('home: saving unchanged content is refused', saveDraft(ADMIN, 'home', 1, home).code === '22023')
  check('home: the public read still shows the published text', call('public.website_get_published()').data.home.hero_title === builtInSiteContent.home.hero_title)
  const preview = call(`public.website_open_preview(${lit(ADMIN)}, 'home', 1, ${lit(uuid())})`)
  check('home: admin opens a preview', preview.ok && typeof preview.data.preview_token === 'string', preview.message)
  check('home: staff cannot publish', call(`public.website_publish(${lit(STAFF)}, 'home', ${lit(preview.data?.preview_token)}, ${lit(uuid())})`).code === '42501')
  const publish = call(`public.website_publish(${lit(ADMIN)}, 'home', ${lit(preview.data?.preview_token)}, ${lit(uuid())})`)
  check('home: admin publishes from the preview (generation 1)', publish.ok && publish.data.published_generation === 1, publish.message)
  check('home: the public read shows the new text; other documents unchanged', (() => {
    const now = call('public.website_get_published()').data
    return now.home.hero_title === 'Rehearsal headline' && now.home.cards[1].title === 'Rehearsal card'
      && JSON.stringify(sortKeys({ ...now, home: null })) === JSON.stringify(sortKeys({ ...expectedPublished, home: null }))
  })())
  check('home: the used preview cannot publish again', call(`public.website_publish(${lit(ADMIN)}, 'home', ${lit(preview.data?.preview_token)}, ${lit(uuid())})`).ok === false)

  // Reviews: add, hide, multi-line text, emoji; restore and discard.
  const reviews = structuredClone(builtInSiteContent.reviews)
  reviews.reviews[0].hidden = true
  reviews.reviews.push({ author: 'Rehearsal Person', quote: 'First line.\n\nSecond line \u{1F60D} with “quotes”.', hidden: false })
  saved = saveDraft(ADMIN, 'reviews', 0, reviews)
  check('reviews: a hidden review and a new multi-line review are saved', saved.ok, saved.message)
  doc = getDocument('reviews')
  check('reviews: stored exactly as sent', doc.ok && JSON.stringify(sortKeys(doc.data.draft_content)) === JSON.stringify(sortKeys(reviews)))
  const seedVersion = call(`public.website_list_versions(${lit(ADMIN)}, 'reviews', 20, NULL)`).data.at(-1)
  const restored = call(`public.website_restore_version(${lit(ADMIN)}, 'reviews', ${lit(seedVersion.version_id)}, 1, ${lit(uuid())})`)
  check('reviews: admin restores the first version as the draft', restored.ok && restored.data.draft_revision === 2, restored.message)
  saved = saveDraft(ADMIN, 'reviews', 2, reviews)
  const discarded = call(`public.website_discard_draft(${lit(ADMIN)}, 'reviews', 3, ${lit(uuid())})`)
  check('reviews: discard puts the draft back to the published text', saved.ok && discarded.ok && getDocument('reviews').data.draft_differs === false, discarded.message)

  // Permissions.
  const process = structuredClone(builtInSiteContent.process)
  process.intro = 'Rehearsal introduction.'
  check('staff without website access cannot save a page draft', saveDraft(STAFF, 'process', 0, process).code === '42501')
  check('staff without website access cannot read a page document', call(`public.website_admin_get_document(${lit(STAFF)}, 'process')`).code === '42501')
  const granted = call(`public.admin_set_staff_website_access(${lit(ADMIN)}, ${lit(STAFF)}, true, ${lit(uuid())})`)
  saved = saveDraft(STAFF, 'process', 0, process)
  check('staff with website access can save a page draft', granted.ok && saved.ok && saved.data.draft_revision === 1, granted.message ?? saved.message)
  check('staff with website access cannot open a preview', call(`public.website_open_preview(${lit(STAFF)}, 'process', 1, ${lit(uuid())})`).code === '42501')
  check('an unknown actor is refused', saveDraft(uuid(), 'process', 1, { ...process, intro: 'Other.' }).code === '42501')

  // Photos: staff places an uploaded photo in a spot; an admin publishes it.
  const PHOTO = '5e0f3c1a-7b2d-4e6f-8a9b-0c1d2e3f4a5b'
  const photos = structuredClone(builtInSiteContent.photos)
  photos.home_slides[1] = { image: PHOTO, alt: 'Rehearsal kitchen with a stone island', focus: 'top' }
  saved = saveDraft(STAFF, 'photos', 0, photos)
  check('photos: staff with website access saves a photo spot as a draft', saved.ok && saved.data.draft_revision === 1, saved.message)
  check('photos: the public read still shows no uploaded photo', call('public.website_get_published()').data.photos.home_slides[1].image === '')
  const photoPreview = call(`public.website_open_preview(${lit(ADMIN)}, 'photos', 1, ${lit(uuid())})`)
  const photoPublish = call(`public.website_publish(${lit(ADMIN)}, 'photos', ${lit(photoPreview.data?.preview_token)}, ${lit(uuid())})`)
  check('photos: admin previews and publishes; the public read carries the photo, its description and focus', (() => {
    const spot = call('public.website_get_published()').data.photos.home_slides
    return photoPublish.ok && spot[1].image === PHOTO && spot[1].alt === 'Rehearsal kitchen with a stone island' && spot[1].focus === 'top' && spot[0].image === ''
  })(), photoPublish.message)
  check('photos: a file name or a web address instead of a photo ID is refused', ['kitchen.jpg', 'https://example.com/a.jpg', PHOTO.toUpperCase()].every((image) => {
    const bad = structuredClone(photos)
    bad.about[0].image = image
    return saveDraft(ADMIN, 'photos', 1, bad).code === '22023'
  }))
  check('photos: the number of spots is fixed', (() => {
    const bad = structuredClone(photos)
    bad.home_slides.push({ image: '', alt: '', focus: 'center' })
    return saveDraft(ADMIN, 'photos', 1, bad).code === '22023'
  })())

  // Refusals.
  check('an unknown document is refused', saveDraft(ADMIN, 'blog', 0, {}).code === '22023' && call(`public.website_admin_get_document(${lit(ADMIN)}, 'blog')`).code === '22023')
  check('page content under another document key is refused', saveDraft(ADMIN, 'about', 0, builtInSiteContent.process).code === '22023')
  const contactNow = getDocument('contact').data
  const contactRevision = contactNow.draft_revision
  const contact = { ...contactNow.draft_content, location: 'Rehearsal City, Cavite' }
  saved = saveDraft(ADMIN, 'contact', contactRevision, contact)
  check('Contact still works: draft saved and listed', saved.ok && getDocument('contact').data.draft_content.location === 'Rehearsal City, Cavite', saved.message)
  check('Contact rules unchanged: a bad phone number is refused', saveDraft(ADMIN, 'contact', contactRevision + 1, { ...contact, phone_e164: '0905' }).code === '22023')
  check('direct table access as service_role is refused', (() => {
    const t = psql('SET ROLE service_role;\nSELECT count(*) FROM braunwork_private.website_documents;')
    return t.status !== 0 && /permission denied/.test(t.err)
  })())
  check('the helper cannot be called by service_role', (() => {
    const t = psql("SET ROLE service_role;\nSELECT braunwork_private.website_validate_fields('{}'::jsonb, '{}'::jsonb);")
    return t.status !== 0 && /permission denied/.test(t.err)
  })())
  check('guards are on again: a direct insert of a document as postgres is refused', (() => {
    const t = psql("INSERT INTO braunwork_private.website_documents (doc_key, draft_version_id, draft_revision, published_version_id, published_generation) SELECT 'home', draft_version_id, 0, published_version_id, 0 FROM braunwork_private.website_documents WHERE doc_key = 'contact';")
    return t.status !== 0
  })())

  // ---- 4. The database rules against the JavaScript rules ----
  const cases = buildCases()
  const rows = cases.map((c, i) => `(${i}, ${lit(c.key)}, ${json(c.content)})`).join(',\n')
  const answer = psql(`CREATE FUNCTION pg_temp.accepts(p_key text, p_content jsonb) RETURNS boolean LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM braunwork_private.website_validate_content(p_key, p_content);
  RETURN true;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN false;
END $f$;
SELECT c.i || ':' || pg_temp.accepts(c.k, c.content) FROM (VALUES\n${rows}) AS c(i, k, content) ORDER BY c.i;`)
  check('rule comparison ran', answer.status === 0, answer.err)
  const dbAccepts = new Map(answer.out.trim().split('\n').map((line) => { const [i, v] = line.split(':'); return [Number(i), v === 't' || v === 'true'] }))
  const differ = cases.filter((c, i) => dbAccepts.get(i) !== (validateWebsitePageContent(c.key, c.content, websitePageSpecs) !== null))
  const accepted = cases.filter((c, i) => dbAccepts.get(i)).length
  check(`database rules = JavaScript rules on ${cases.length} cases (${accepted} accepted, ${cases.length - accepted} refused)`,
    differ.length === 0 && accepted > 20 && cases.length - accepted > 100, differ.slice(0, 5).map((c) => c.label).join(' | '))

  // ---- 5. Rollback ----
  const schema2 = schemaExport()
  const data2 = dataFingerprint()
  check('W2 function text and schema did not change while it was used', schema2 === schema1)
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema2 && dataFingerprint() === data2, r.err)
  // Undo what the checks did to Contact and to the staff member, so that
  // the state before W2 can be compared exactly.
  const undo = call(`public.website_discard_draft(${lit(ADMIN)}, 'contact', ${contactRevision + 1}, ${lit(uuid())})`)
  const revoke = call(`public.admin_set_staff_website_access(${lit(ADMIN)}, ${lit(STAFF)}, false, ${lit(uuid())})`)
  check('Contact draft discarded and staff access removed before the rollback', undo.ok && revoke.ok, undo.message ?? revoke.message)
  const w1Rows = () => value(`SELECT concat_ws('/',
    (SELECT count(*) FROM braunwork_private.website_documents),
    (SELECT count(*) FROM braunwork_private.website_document_versions WHERE doc_key IN ('contact', 'footer')),
    (SELECT count(*) FROM braunwork_private.website_requests WHERE doc_key IS NULL OR doc_key IN ('contact', 'footer')),
    (SELECT count(*) FROM braunwork_private.website_security_events WHERE doc_key IS NULL OR doc_key IN ('contact', 'footer')),
    (SELECT count(*) FROM braunwork_private.website_document_versions WHERE doc_key NOT IN ('contact', 'footer')),
    (SELECT count(*) FROM braunwork_private.website_requests WHERE doc_key NOT IN ('contact', 'footer')),
    (SELECT count(*) FROM braunwork_private.website_preview_grants WHERE doc_key NOT IN ('contact', 'footer')),
    (SELECT count(*) FROM braunwork_private.website_security_events WHERE doc_key NOT IN ('contact', 'footer')))`)
  const before = w1Rows().split('/')
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  const after = w1Rows().split('/')
  check('rollback: the schema equals the schema before W2, byte for byte', schemaExport() === schema0)
  check('rollback: role memberships and schema grants unchanged', roleFingerprint() === roles0)
  check(`rollback: page rows deleted (${before.slice(4).join(', ')} -> 0), Contact, Footer and staff-access rows all kept`,
    after[0] === '2' && after.slice(4).every((n) => n === '0') && after.slice(1, 4).join('/') === before.slice(1, 4).join('/') && Number(before[4]) > websitePageKeys.length, `${before} -> ${after}`)
  check('rollback: the public read returns exactly Contact and Footer again', (() => {
    const now = call('public.website_get_published()')
    return now.ok && JSON.stringify(Object.keys(now.data).sort()) === '["contact","footer"]' && saveDraft(ADMIN, 'home', 0, home).code === '22023'
  })())
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /W2 is not applied/.test(r.err), r.err)

  // ---- 6. W2 again, on a database that has website history ----
  r = psql(w2)
  check('W2 again after the rollback: exit 0', r.status === 0, r.err)
  check('W2 again: the schema equals the schema after the first W2', schemaExport() === schema1)
  check('W2 again: the public read shows the built-in page content, Contact and Footer as before', JSON.stringify(sortKeys(call('public.website_get_published()').data)) === JSON.stringify(sortKeys(expectedPublished)))

  return { schemaBefore: sha256(schema0), schemaAfterW2: sha256(schema1) }
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]))
  return v
}

// Valid documents and many single faults, for the rule comparison. Texts
// here never hold a NUL or a lone surrogate (JSON the database cannot
// store; the backend refuses those before the database is asked).
function buildCases() {
  const cases = []
  const PHOTO_ID = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
  const add = (label, key, content) => cases.push({ label, key, content })
  const texts = ['', ' ', 'x', ' x', 'x ', 'x\n', '\nx', 'a\nb', 'a\n\nb', 'a\tb', 'a\rb', 'a<b', 'a>b', 'a\u007fb', 'a\u0085b', 'a\u009fb',
    'a b', ' x', 'a b', 'ñ', '\u{1F60D}', 'a​b', 'a\\b', 'a"b', "a'b", 'a\u0001b', 'a\u001fb', '&amp;', '$$', '%s']
  for (const key of websitePageKeys) {
    const base = builtInSiteContent[key]
    const spec = websitePageSpecs[key].fields
    add(`${key}: built-in`, key, base)
    add(`${key}: missing field`, key, Object.fromEntries(Object.entries(base).slice(1)))
    add(`${key}: extra field`, key, { ...base, extra: 'x' })
    add(`${key}: not an object`, key, [base])
    for (const [field, rule] of Object.entries(spec)) {
      const set = (label, v) => add(`${key}.${field}: ${label}`, key, { ...structuredClone(base), [field]: v })
      const [type] = rule
      set('null', null); set('number', 5); set('array of number', [1]); set('object', {}); set('true', true)
      if (type === 's' || type === 't') {
        for (const t of texts) set(`text ${JSON.stringify(t)}`, t)
        for (const n of [rule[1] - 1, rule[1], rule[2], rule[2] + 1]) if (n >= 0) { set(`length ${n}`, 'x'.repeat(n)); set(`length ${n} wide`, '\u{1F60D}'.repeat(n)) }
      } else if (type === 'l') {
        const [, minItems, maxItems, min, max] = rule
        for (const n of [minItems - 1, minItems, maxItems, maxItems + 1]) if (n >= 0) set(`${n} lines`, Array.from({ length: n }, (_, i) => `line ${i}`))
        for (const t of texts) set(`line ${JSON.stringify(t)}`, [t, ...base[field].slice(1)])
        for (const n of [min - 1, min, max, max + 1]) if (n >= 0) set(`line length ${n}`, ['x'.repeat(n), ...base[field].slice(1)])
        set('line is a number', [5, ...base[field].slice(1)])
      } else if (type === 'o') {
        const [, minItems, maxItems, sub] = rule
        const item = base[field][0] ?? Object.fromEntries(Object.entries(sub).map(([k, r]) => [k, r[0] === 'b' ? false : r[0] === 'l' ? ['x'] : r[0] === 'i' ? '' : r[0] === 'c' ? r[1][0] : 'x']))
        for (const n of [minItems - 1, minItems, maxItems, maxItems + 1]) if (n >= 0) set(`${n} entries`, Array.from({ length: n }, () => structuredClone(item)))
        const rest = base[field].slice(1)
        const first = (label, v) => set(`entry ${label}`, [v, ...rest])
        if (base[field].length >= 1) {
          first('is a string', 'x'); first('is null', null); first('has an extra field', { ...item, extra: 'x' })
          first('misses a field', Object.fromEntries(Object.entries(item).slice(1)))
          for (const [subField, subRule] of Object.entries(sub)) {
            if (subRule[0] === 'b') { first(`${subField} as text`, { ...item, [subField]: 'true' }); first(`${subField} null`, { ...item, [subField]: null }); first(`${subField} true`, { ...item, [subField]: true }) }
            if (subRule[0] === 's' || subRule[0] === 't') {
              for (const t of texts) first(`${subField} ${JSON.stringify(t)}`, { ...item, [subField]: t })
              for (const n of [subRule[1] - 1, subRule[2], subRule[2] + 1]) if (n >= 0) first(`${subField} length ${n}`, { ...item, [subField]: 'y'.repeat(n) })
            }
            if (subRule[0] === 'i') {
              // A photo: '' or the ID of an uploaded photo, nothing else.
              for (const v of ['', PHOTO_ID, PHOTO_ID.toUpperCase(), `${PHOTO_ID}\n`, ` ${PHOTO_ID}`, `{${PHOTO_ID}}`, PHOTO_ID.slice(1), `${PHOTO_ID}0`, PHOTO_ID.replaceAll('-', ''),
                'g'.repeat(36), ' ', 'x', 'photo.jpg', '../../x', 'https://example.com/a.jpg', null, 5, true, [PHOTO_ID], { id: PHOTO_ID }]) {
                first(`${subField} ${JSON.stringify(v)}`, { ...item, [subField]: v })
              }
            }
            if (subRule[0] === 'c') {
              // One of the listed words, exactly.
              for (const v of [...subRule[1], '', 'Center', 'TOP', 'top ', ' top', 'top\n', 'middle', 'top left', 'center,top', null, 5, false, ['top'], { top: true }]) {
                first(`${subField} ${JSON.stringify(v)}`, { ...item, [subField]: v })
              }
            }
            if (subRule[0] === 'l') { first(`${subField} empty list`, { ...item, [subField]: [] }); first(`${subField} bad line`, { ...item, [subField]: ['a<b'] }); first(`${subField} too many`, { ...item, [subField]: Array.from({ length: subRule[2] + 1 }, () => 'x') }) }
          }
        }
      }
    }
  }
  // The size limit, with plain and with wide characters.
  for (const [fill, label] of [['x', 'plain'], ['ñ', 'two-byte'], ['\u{1F60D}', 'four-byte'], ['"', 'escaped']]) {
    for (const count of [28, 29, 30]) {
      for (const length of [1400, 1456, 1457, 1458, 1500]) {
        const content = structuredClone(builtInSiteContent.reviews)
        content.reviews = Array.from({ length: count }, (_, i) => ({ author: `Person ${i}`, quote: fill.repeat(Math.min(length, 1500)), hidden: false }))
        content.mentions = []
        add(`reviews size: ${count} x ${length} ${label}`, 'reviews', content)
      }
    }
  }
  return cases
}

let summary
try {
  summary = main()
} catch (error) {
  check('rehearsal ran to the end', false, error.stack ?? error.message)
}
const failed = results.filter((x) => !x.ok)
console.log(results.map((x) => `${x.ok ? 'PASS' : 'FAIL'} ${x.name}${x.ok ? '' : ` :: ${x.detail}`}`).join('\n'))
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before W2 ${summary.schemaBefore.slice(0, 12)}, after W2 ${summary.schemaAfterW2.slice(0, 12)}` : ''}`)
process.exitCode = failed.length ? 1 : 0
