// Rehearses the W3 migration and its rollback in a THROWAWAY container.
//
//   node tools/website-sql/rehearse-w3.mjs
//
// Needs the running container bw-rehearsal-db (the pinned PostgreSQL image
// on an internal Docker network, no published port) with W2 applied and W3
// not: setup-rehearsal.sh, then rehearse-w2.mjs (which leaves W2 applied
// and a website history behind, like a database in real use). It refuses
// any other container and never opens a network connection: every
// statement goes through `docker exec bw-rehearsal-db psql`. Never the
// local Supabase stack, never the shared database.
//
// Steps: W3 dry run (nothing may change) -> W3 (no stored row changes; the
// schema differs only in the rule about field names and two functions) ->
// W3 a second time is refused -> rollback dry run -> rollback (schema and
// data equal the state before W3) -> W3 again -> checks as service_role
// (old content still saves without the later fields; core values and the
// video are saved, previewed, published; refusals; permissions) -> the
// database rules against the JavaScript rules on generated cases -> the
// rollback now refuses (a stored version uses a later field) and changes
// nothing. Leaves W3 applied.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { validateWebsitePageContent, websitePageSpecs as liveSpecs } from '../../shared/websiteContentSpec.js'
import { builtInSiteContent as liveSiteContent } from '../../src/data/siteContent.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'
import { W3_FILE, W3_INPUTS, W3_ROLLBACK_FILE, build, laterFields } from './build-w3.mjs'

// W3 as it was applied: its documents and rules (frozen in w3-inputs.json).
// Fields added to the website later are not part of it, so the built-in
// content is cut to the fields W3 knows.
const websitePageKeys = W3_INPUTS.pageKeys
const websitePageSpecs = W3_INPUTS.specs
const builtInSiteContent = { ...liveSiteContent, ...Object.fromEntries(websitePageKeys.map((key) => [key,
  Object.fromEntries(Object.entries(liveSiteContent[key]).filter(([field]) => Object.hasOwn(websitePageSpecs[key].fields, field)))])) }

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'
const VIDEO = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 600) }) }
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')

function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true })
  return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
function psql(sql, { stop = true } = {}) {
  return docker(['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t',
    '-v', `ON_ERROR_STOP=${stop ? 1 : 0}`], sql)
}
const value = (sql) => { const r = psql(sql); if (r.status !== 0) throw new Error(r.err.trim()); return r.out.trim() }
const lit = (text) => `'${String(text).replaceAll("'", "''")}'`
const json = (content) => `${lit(JSON.stringify(content))}::jsonb`
const dryRun = (text) => text.replace(/\nCOMMIT; {3}-- ROLLBACK; for a dry run\n$/, '\nROLLBACK;\n')

const schemaExport = () => {
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=w3rehearsal'])
  if (r.status !== 0) throw new Error(r.err)
  return r.out
}
// Every stored website row and the staff rows.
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
// Owner, grants and settings of every function of the two schemas.
const functionRights = () => value(`SELECT md5(string_agg(concat_ws('|', p.oid::regprocedure, p.proowner::regrole, coalesce(p.proacl::text, ''), p.prosecdef, p.provolatile, coalesce(p.proconfig::text, '')), E'\\n' ORDER BY p.oid::regprocedure::text))
  FROM pg_proc AS p WHERE p.pronamespace IN ('public'::regnamespace, 'braunwork_private'::regnamespace)`)
// The text of every function except the two W3 replaces.
const otherFunctionText = () => value(`SELECT md5(string_agg(p.oid::regprocedure || '|' || md5(p.prosrc), E'\\n' ORDER BY p.oid::regprocedure::text))
  FROM pg_proc AS p WHERE p.pronamespace IN ('public'::regnamespace, 'braunwork_private'::regnamespace)
   AND p.oid NOT IN ('braunwork_private.website_validate_content(text, jsonb)'::regprocedure, 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'::regprocedure)`)

// Calls an API function the way the backend does: logged in as
// authenticator (inside the container, over its own loopback), then
// service_role; one statement, its own transaction.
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
const publishDraft = (key, revision) => {
  const preview = call(`public.website_open_preview(${lit(ADMIN)}, ${lit(key)}, ${revision}, ${lit(uuid())})`)
  if (!preview.ok) return preview
  return call(`public.website_publish(${lit(ADMIN)}, ${lit(key)}, ${lit(preview.data.preview_token)}, ${lit(uuid())})`)
}
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]))
  return v
}
const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b))
// Lines of one export that are not in the other.
function lineDiff(before, after) {
  const count = (text) => { const m = new Map(); for (const l of text.split('\n')) m.set(l, (m.get(l) ?? 0) + 1); return m }
  const a = count(before)
  const b = count(after)
  const removed = []
  const added = []
  for (const [l, n] of a) for (let i = 0; i < n - (b.get(l) ?? 0); i++) removed.push(l)
  for (const [l, n] of b) for (let i = 0; i < n - (a.get(l) ?? 0); i++) added.push(l)
  return { removed, added }
}

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const { files } = build()
  for (const file of [W3_FILE, W3_ROLLBACK_FILE]) {
    if (fs.readFileSync(path.join(REPO, file), 'utf8').replaceAll('\r\n', '\n') !== files[file]) throw new Error(`${file} is not the generated file`)
  }
  const w3 = files[W3_FILE]
  const rollback = files[W3_ROLLBACK_FILE]
  check('the rules W3 embeds are the frozen W3 rules; today\'s rules only add optional fields to them', websitePageKeys.every((key) => {
    const live = { maxBytes: liveSpecs[key].maxBytes, fields: liveSpecs[key].fields, optional: liveSpecs[key].optional ?? [] }
    const frozen = websitePageSpecs[key]
    return live.maxBytes >= frozen.maxBytes
      && Object.entries(frozen.fields).every(([field, rule]) => same(live.fields[field], rule))
      && frozen.optional.every((field) => live.optional.includes(field))
      && Object.keys(live.fields).every((field) => Object.hasOwn(frozen.fields, field) || live.optional.includes(field))
  }))

  const start = value(`SELECT (to_regprocedure('braunwork_private.website_validate_fields(jsonb, jsonb)') IS NOT NULL)::text || '/' ||
    (SELECT pg_get_constraintdef(c.oid) LIKE '%''home_video''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text`)
  if (start !== 'true/false') throw new Error(`the container must have W2 and not W3 (found ${start})`)

  const schema0 = schemaExport()
  const data0 = dataFingerprint()
  const roles0 = roleFingerprint()
  const rights0 = functionRights()
  const others0 = otherFunctionText()
  const versions0 = Number(value('SELECT count(*) FROM braunwork_private.website_document_versions'))
  const published0 = call('public.website_get_published()').data
  const list0 = call(`public.website_admin_list_documents(${lit(ADMIN)})`).data
  check(`starting point: a database with website history (${versions0} stored versions)`, versions0 > 9)
  const unchangedOutside = () => dataFingerprint() === data0 && roleFingerprint() === roles0 && functionRights() === rights0 && otherFunctionText() === others0

  // ---- 1. Dry run ----
  let r = psql(dryRun(w3))
  check('W3 dry run: exit 0', r.status === 0, r.err)
  check('W3 dry run: schema, data, role memberships and function rights unchanged', schemaExport() === schema0 && unchangedOutside())

  // ---- 2. Apply ----
  r = psql(w3)
  check('W3: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  check('W3: no stored row changed; role memberships, schema grants, owner and grants of every function, and the text of every other function unchanged', unchangedOutside())
  const diff = lineDiff(schema0, schema1)
  const touched = (lines) => lines.every((l) => /core_values|home_video|c_pages|website_validate_fields|jsonb_array_elements_text|optional|^\s*(-- .*|\(c_pages .*|p_content,?|- ARRAY.*|FROM pg_catalog.*|COALESCE.*|WHERE NOT.*)?$/.test(l))
  check(`W3: the schema export differs in ${diff.removed.length} removed and ${diff.added.length} added lines, all in the rule about field names and the two functions`,
    diff.removed.length > 0 && diff.added.length >= diff.removed.length && touched(diff.added) && diff.removed.every((l) => /'about'|'photos'|c_pages|website_validate_fields|-- Page documents/.test(l)),
    JSON.stringify({ removed: diff.removed.map((l) => l.slice(0, 80)), added: diff.added.map((l) => l.slice(0, 80)) }))
  check('W3: the public read and the admin list are exactly as before', same(call('public.website_get_published()').data, published0)
    && same(call(`public.website_admin_list_documents(${lit(ADMIN)})`).data, list0))
  r = psql(w3)
  check('W3 a second time: refused by its preflight, nothing changed', r.status !== 0 && /W3 preflight failed: W3 is already applied/.test(r.err) && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 3. Rollback while nothing uses the later fields ----
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before W3, byte for byte; no stored row changed', schemaExport() === schema0 && unchangedOutside())
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /W3 is not applied/.test(r.err), r.err)
  const aboutW2 = getDocument('about').data
  check('after the rollback the later fields are refused again', saveDraft(ADMIN, 'about', aboutW2.draft_revision, { ...aboutW2.draft_content, core_values: [] }).code === '22023')
  r = psql(w3)
  check('W3 again after the rollback: exit 0, the schema equals the schema after the first W3', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 4. As the backend (service_role) ----
  for (const role of ['anon', 'authenticated']) {
    const refused = psql(`SET ROLE ${role};\nSELECT public.website_save_draft(${lit(ADMIN)}, 'about', 0, '{}'::jsonb, '{}'::text[], ${lit(uuid())});`)
    check(`${role} cannot call website_save_draft directly`, refused.status !== 0 && /permission denied/.test(refused.err), refused.err)
  }
  check('the validator cannot be called by service_role', (() => {
    const t = psql("SET ROLE service_role;\nSELECT braunwork_private.website_validate_content('about', '{}'::jsonb);")
    return t.status !== 0 && /permission denied/.test(t.err)
  })())

  // About without the later fields (what an older website would send).
  let about = getDocument('about').data
  const plain = { ...structuredClone(about.draft_content), motto: 'Rehearsal motto without the later fields.' }
  check('about: the stored document has none of the later fields', laterFields.about.every((f) => !(f in about.draft_content)))
  let saved = saveDraft(ADMIN, 'about', about.draft_revision, plain)
  check('about: a draft WITHOUT the later fields is still saved', saved.ok && saved.data.draft_revision === about.draft_revision + 1, saved.message)
  // About with the core values.
  const values = structuredClone(builtInSiteContent.about.core_values)
  const withValues = { ...plain, core_values_label: builtInSiteContent.about.core_values_label, core_values_title: builtInSiteContent.about.core_values_title, core_values: values }
  check('the built-in core values are four entries with a title and two texts', values.length === 4 && values.every((v) => v.title && v.internal && v.external))
  saved = saveDraft(ADMIN, 'about', about.draft_revision + 1, withValues)
  check('about: a draft WITH the core values is saved', saved.ok, saved.message)
  about = getDocument('about').data
  check('about: stored exactly as sent', same(about.draft_content, withValues))
  const history = call(`public.website_list_versions(${lit(ADMIN)}, 'about', 20, NULL)`)
  check('about: history names the later fields as changed', history.ok && same(history.data[0].changed_fields, ['core_values', 'core_values_label', 'core_values_title']), JSON.stringify(history.data?.[0]?.changed_fields))
  check('about: the public read still shows the published text', same(call('public.website_get_published()').data, published0))
  check('about: staff without website access cannot save', saveDraft(STAFF, 'about', about.draft_revision, { ...withValues, motto: 'Other.' }).code === '42501')
  let published = publishDraft('about', about.draft_revision)
  check('about: admin previews and publishes; the public read carries the core values', published.ok && same(call('public.website_get_published()').data.about, withValues), published.message)
  check('about: every other document on the public read is unchanged', same({ ...call('public.website_get_published()').data, about: null }, { ...published0, about: null }))
  const refusals = [
    ['a core value without its second text', { ...withValues, core_values: [{ title: 'T', internal: 'I' }] }],
    ['a core value with an extra field', { ...withValues, core_values: [{ title: 'T', internal: 'I', external: 'E', more: 'x' }] }],
    ['a core value with an empty title', { ...withValues, core_values: [{ title: '', internal: 'I', external: 'E' }] }],
    ['a core value text with markup', { ...withValues, core_values: [{ title: 'T', internal: 'a <b> tag', external: 'E' }] }],
    ['a core value text that is too long', { ...withValues, core_values: [{ title: 'T', internal: 'x'.repeat(401), external: 'E' }] }],
    ['seven core values', { ...withValues, core_values: Array.from({ length: 7 }, () => values[0]) }],
    ['core values that are not a list', { ...withValues, core_values: 'x' }],
    ['a required field missing', Object.fromEntries(Object.entries(withValues).filter(([k]) => k !== 'values'))],
    ['an unknown field', { ...withValues, extra: 'x' }],
  ]
  for (const [label, content] of refusals) check(`about refused: ${label}`, saveDraft(ADMIN, 'about', about.draft_revision, content).code === '22023')
  const fewer = { ...withValues, core_values: [], core_values_label: '', core_values_title: '' }
  saved = saveDraft(ADMIN, 'about', about.draft_revision, fewer)
  check('about: an empty list of core values (the simple values show instead) is saved', saved.ok, saved.message)
  const seed = history.data.at(-1)
  const restored = call(`public.website_restore_version(${lit(ADMIN)}, 'about', ${lit(seed.version_id)}, ${about.draft_revision + 1}, ${lit(uuid())})`)
  check('about: the first version (without the later fields) can still be restored as the draft', restored.ok && laterFields.about.every((f) => !(f in getDocument('about').data.draft_content)), restored.message)
  const discarded = call(`public.website_discard_draft(${lit(ADMIN)}, 'about', ${about.draft_revision + 2}, ${lit(uuid())})`)
  check('about: discard puts the draft back to the published text (with the core values)', discarded.ok && same(getDocument('about').data.draft_content, withValues), discarded.message)

  // Photos: the Home background video.
  let photos = getDocument('photos').data
  check('photos: the stored document has no video field', !('home_video' in photos.draft_content))
  const slide = { ...structuredClone(photos.draft_content) }
  slide.home_slides[2] = { ...slide.home_slides[2], alt: 'Rehearsal description' }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, slide)
  check('photos: a draft WITHOUT the video field is still saved', saved.ok, saved.message)
  const withVideo = { ...slide, home_video: [{ video: VIDEO, alt: 'Rehearsal video of a site visit', caption: 'Rehearsal caption' }] }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision + 1, withVideo)
  check('photos: a draft WITH an uploaded video is saved', saved.ok, saved.message)
  photos = getDocument('photos').data
  check('photos: the public read shows no video while it is only a draft', !('home_video' in call('public.website_get_published()').data.photos))
  check('photos: staff cannot publish', (() => {
    const preview = call(`public.website_open_preview(${lit(STAFF)}, 'photos', ${photos.draft_revision}, ${lit(uuid())})`)
    return preview.code === '42501'
  })())
  published = publishDraft('photos', photos.draft_revision)
  check('photos: admin previews and publishes; the public read names the video', published.ok && same(call('public.website_get_published()').data.photos.home_video, withVideo.home_video), published.message)
  const videoRefusals = [
    ['a file name instead of a video ID', [{ video: 'clip.mp4', alt: '', caption: '' }]],
    ['a web address instead of a video ID', [{ video: 'https://example.com/a.mp4', alt: '', caption: '' }]],
    ['an upper-case ID', [{ video: VIDEO.toUpperCase(), alt: '', caption: '' }]],
    ['no video entry', []],
    ['two video entries', [withVideo.home_video[0], withVideo.home_video[0]]],
    ['a video entry without a caption field', [{ video: VIDEO, alt: 'A' }]],
    ['a video entry with a photo focus', [{ video: VIDEO, alt: 'A', caption: '', focus: 'top' }]],
    ['a caption that is too long', [{ video: VIDEO, alt: 'A', caption: 'x'.repeat(61) }]],
    ['a video that is not a list', { video: VIDEO, alt: 'A', caption: '' }],
  ]
  for (const [label, video] of videoRefusals) check(`photos refused: ${label}`, saveDraft(ADMIN, 'photos', photos.draft_revision, { ...withVideo, home_video: video }).code === '22023')
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, { ...withVideo, home_video: [{ video: '', alt: '', caption: '' }] })
  check('photos: the video can be taken out again (an empty spot is saved)', saved.ok, saved.message)

  // Other documents are untouched by W3.
  check('a later field under another document is refused', (() => {
    const process = getDocument('process').data
    return saveDraft(ADMIN, 'process', process.draft_revision, { ...process.draft_content, core_values: [] }).code === '22023'
      && saveDraft(ADMIN, 'home', getDocument('home').data.draft_revision, { ...getDocument('home').data.draft_content, home_video: withVideo.home_video }).code === '22023'
  })())
  const contactNow = getDocument('contact').data
  saved = saveDraft(ADMIN, 'contact', contactNow.draft_revision, { ...contactNow.draft_content, location: 'Rehearsal Town, Laguna' })
  check('Contact still works: draft saved; a bad phone number is refused', saved.ok
    && saveDraft(ADMIN, 'contact', contactNow.draft_revision + 1, { ...contactNow.draft_content, phone_e164: '0905' }).code === '22023', saved.message)
  check('an unknown document is refused', saveDraft(ADMIN, 'blog', 0, {}).code === '22023')
  check('guards are on: a direct change of a stored version as postgres is refused', psql("UPDATE braunwork_private.website_document_versions SET content = content WHERE doc_key = 'about';").status !== 0)

  // ---- 5. The database rules against the JavaScript rules ----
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
    differ.length === 0 && accepted > 40 && cases.length - accepted > 150, differ.slice(0, 5).map((c) => c.label).join(' | '))
  // And the W2 rules: content the W2 rules accepted is still accepted.
  const stillValid = cases.filter((c, i) => validateWebsitePageContent(c.key, c.content, W2_INPUTS.specs) !== null && !dbAccepts.get(i))
  check('everything the W2 rules accepted is still accepted', stillValid.length === 0, stillValid.slice(0, 5).map((c) => c.label).join(' | '))

  // ---- 6. The rollback refuses once a later field is stored ----
  const schema2 = schemaExport()
  const data2 = dataFingerprint()
  check('schema did not change while W3 was used', schema2 === schema1)
  r = psql(rollback)
  check('rollback with stored later fields: refused, nothing changed', r.status !== 0 && /W3 rollback refused: \d+ stored version\(s\) use a new field/.test(r.err)
    && schemaExport() === schema2 && dataFingerprint() === data2 && roleFingerprint() === roles0 && functionRights() === rights0, r.err)

  return { schemaBefore: sha256(schema0), schemaAfter: sha256(schema1), removed: diff.removed.length, added: diff.added.length }
}

// Valid documents and many single faults of the two documents W3 touches,
// with and without the later fields. Texts never hold a NUL or a lone
// surrogate (the backend refuses those before the database is asked).
function buildCases() {
  const cases = []
  const add = (label, key, content) => cases.push({ label, key, content })
  const texts = ['', ' ', 'x', ' x', 'x ', 'x\n', 'a\nb', 'a\tb', 'a<b', 'a>b', 'a\u007fb', 'a\u0085b', 'ñ', '\u{1F60D}', 'a\\b', 'a"b', "a'b", 'a\u0001b', '&amp;', '$$', '%s']
  for (const key of websitePageKeys) {
    const full = builtInSiteContent[key]
    const optional = websitePageSpecs[key].optional ?? []
    add(`${key}: built-in`, key, full)
    add(`${key}: extra field`, key, { ...full, extra: 'x' })
    if (optional.length === 0) continue
    const bare = Object.fromEntries(Object.entries(full).filter(([k]) => !optional.includes(k)))
    add(`${key}: without the later fields`, key, bare)
    for (const field of optional) {
      add(`${key}: without ${field} only`, key, Object.fromEntries(Object.entries(full).filter(([k]) => k !== field)))
      add(`${key}: with ${field} only`, key, { ...bare, [field]: full[field] })
      const rule = websitePageSpecs[key].fields[field]
      const set = (label, v) => { add(`${key}.${field}: ${label}`, key, { ...structuredClone(full), [field]: v }); add(`${key}.${field} alone: ${label}`, key, { ...structuredClone(bare), [field]: v }) }
      set('null', null); set('number', 5); set('true', true); set('object', {}); set('array of number', [1])
      if (rule[0] === 's') {
        for (const t of texts) set(`text ${JSON.stringify(t)}`, t)
        for (const n of [rule[1], rule[2], rule[2] + 1]) set(`length ${n}`, 'x'.repeat(n))
      } else if (rule[0] === 'o') {
        const [, minItems, maxItems, sub] = rule
        const item = full[field][0] ?? Object.fromEntries(Object.keys(sub).map((k) => [k, 'x']))
        for (const n of [minItems - 1, minItems, maxItems, maxItems + 1]) if (n >= 0) set(`${n} entries`, Array.from({ length: n }, () => structuredClone(item)))
        const first = (label, v) => set(`entry ${label}`, [v, ...full[field].slice(1)])
        first('is a string', 'x'); first('is null', null); first('has an extra field', { ...item, extra: 'x' })
        first('misses a field', Object.fromEntries(Object.entries(item).slice(1)))
        for (const [subField, subRule] of Object.entries(sub)) {
          first(`${subField} null`, { ...item, [subField]: null }); first(`${subField} number`, { ...item, [subField]: 5 })
          if (subRule[0] === 's') {
            for (const t of texts) first(`${subField} ${JSON.stringify(t)}`, { ...item, [subField]: t })
            for (const n of [subRule[1] - 1, subRule[1], subRule[2], subRule[2] + 1]) if (n >= 0) first(`${subField} length ${n}`, { ...item, [subField]: 'y'.repeat(n) })
          }
          if (subRule[0] === 'i') {
            for (const v of ['', VIDEO, VIDEO.toUpperCase(), `${VIDEO}\n`, ` ${VIDEO}`, VIDEO.slice(1), `${VIDEO}0`, VIDEO.replaceAll('-', ''), 'x', 'clip.mp4', '../../x', 'https://example.com/a.mp4', true, [VIDEO], { id: VIDEO }]) {
              first(`${subField} ${JSON.stringify(v)}`, { ...item, [subField]: v })
            }
          }
        }
      }
    }
  }
  // The size limit of About with the later fields.
  for (const length of [300, 400]) {
    for (const count of [4, 6]) {
      const content = structuredClone(builtInSiteContent.about)
      content.core_values = Array.from({ length: count }, (_, i) => ({ title: `Value ${i}`, internal: '\u{1F60D}'.repeat(length), external: 'ñ'.repeat(length) }))
      add(`about size: ${count} x ${length} wide`, 'about', content)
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
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before W3 ${summary.schemaBefore.slice(0, 12)}, after W3 ${summary.schemaAfter.slice(0, 12)} (${summary.removed} lines replaced by ${summary.added})` : ''}`)
process.exitCode = failed.length ? 1 : 0
