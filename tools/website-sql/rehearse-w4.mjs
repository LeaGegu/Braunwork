// Rehearses the W4 migration and its rollback in a THROWAWAY container.
//
//   node tools/website-sql/rehearse-w4.mjs
//
// Needs the running container bw-rehearsal-db (the pinned PostgreSQL image
// on an internal Docker network, no published port) with W3 applied and W4
// not. The documented way to get there: setup-rehearsal.sh, optionally
// prior-use.mjs, tools/projects-sql/auth-uid.sql as supabase_admin, then the
// shared-stage runner with --rehearsal --auto-go --from=P8. The runner goes
// on to its last phases, which apply W4 and then W5: run the W5 rollback
// and then the W4 rollback in the throwaway container before this file
// (possible while no stored version uses a new field), or bring the
// container to the stage before W4 some other way. This file refuses any other container and never opens a
// network connection: every statement goes through
// `docker exec bw-rehearsal-db psql`. Never the local Supabase stack, never
// the shared database.
//
// Steps: W4 dry run (nothing may change) -> W4 (no stored row changes; the
// schema differs only in the rule about field names and two functions) ->
// W4 a second time is refused -> rollback dry run -> rollback (schema and
// data equal the state before W4) -> W4 again -> checks as service_role
// (old content still saves without the new fields; further pictures are
// saved, previewed, published; a content between the earlier and the new
// size limit is saved; refusals; permissions) -> the database rules against
// the JavaScript rules on generated cases, and the size limit to the byte
// -> the rollback now refuses (stored versions use a new field, one is
// larger than the earlier limit) and changes nothing. Leaves W4 applied.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { jsonbTextLength, validateWebsitePageContent, websitePageSpecs as liveSpecs } from '../../shared/websiteContentSpec.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'
import { W3_INPUTS } from './build-w3.mjs'
import { W4_FILE, W4_INPUTS, W4_ROLLBACK_FILE, build, moreFields, raisedLimits } from './build-w4.mjs'

// W4 as it was applied: its documents and rules (frozen in w4-inputs.json).
// Fields added to the website later (W5) are not part of it.
const websitePageKeys = W4_INPUTS.pageKeys
const websitePageSpecs = W4_INPUTS.specs

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'
const PHOTO = ['3a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', '4b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e', '5c3d4e5f-6a7b-4c8d-ae9f-1a2b3c4d5e6f']
const NEW = moreFields.photos
const OLD_LIMIT = raisedLimits.photos.before
const NEW_LIMIT = raisedLimits.photos.after
const WIDE = String.fromCharCode(233)      // two bytes in the database
const WIDER = String.fromCharCode(8364)    // three bytes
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
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=w4rehearsal'])
  if (r.status !== 0) throw new Error(r.err)
  return r.out
}
// Every stored row of every table of the two schemas, as one hash.
const dataFingerprint = () => value(`SELECT md5(string_agg(x.name || ':' || x.h, ',' ORDER BY x.name)) FROM (
  SELECT n.nspname || '.' || c.relname AS name,
         (xpath('/row/h/text()', query_to_xml(format('SELECT count(*) || ''/'' || md5(coalesce(string_agg(md5(r.j::text), '''' ORDER BY md5(r.j::text)), '''')) AS h'
           || ' FROM (SELECT to_jsonb(t) AS j FROM %I.%I AS t) AS r', n.nspname, c.relname), false, true, '')))[1]::text AS h
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
   WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r') AS x`)
const roleFingerprint = () => value(`SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s', r.rolname, m.rolname, g.rolname, am.admin_option, am.inherit_option, am.set_option), E'\\n'
  ORDER BY r.rolname, m.rolname, g.rolname), '')) || '/' || (SELECT string_agg(format('%s:%s', n.nspname, n.nspacl), ',' ORDER BY n.nspname) FROM pg_namespace AS n WHERE n.nspname IN ('public', 'braunwork_private'))
  FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member JOIN pg_roles AS g ON g.oid = am.grantor`)
// Owner, grants and settings of every function of the two schemas.
const functionRights = () => value(`SELECT md5(string_agg(concat_ws('|', p.oid::regprocedure, p.proowner::regrole, coalesce(p.proacl::text, ''), p.prosecdef, p.provolatile, coalesce(p.proconfig::text, '')), E'\\n' ORDER BY p.oid::regprocedure::text))
  FROM pg_proc AS p WHERE p.pronamespace IN ('public'::regnamespace, 'braunwork_private'::regnamespace)`)
// The text of every function except the two W4 replaces.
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

// ---- Photos contents for the checks ----

const spot = (image, alt = '', focus = 'center') => ({ image, alt, focus })
const unused = () => spot('')
const rule = (name) => W4_INPUTS.specs.photos.fields[name]
// Every new list with its fewest entries (no further picture anywhere).
const emptyLists = () => Object.fromEntries(NEW.map((name) => [name, Array.from({ length: rule(name)[1] }, unused)]))
// Every new list filled to its limit, each entry an uploaded photo with the
// given description.
const fullLists = (alt) => Object.fromEntries(NEW.map((name) => [name, Array.from({ length: rule(name)[2] }, (_, i) => spot(PHOTO[i % PHOTO.length], alt))]))
// A Photos content whose size in the database is exactly `bytes`: the
// fixed photo spots as given, every new list filled; as many descriptions
// of 160 three-byte characters as fit, then plain letters to the byte.
function sized(base, bytes) {
  const content = { ...structuredClone(base), ...fullLists('') }
  const entries = NEW.flatMap((name) => content[name])
  let left = bytes - jsonbTextLength(content)
  if (left < 0) throw new Error('sized: the base is too large')
  for (const entry of entries) {
    if (left >= 480) { entry.alt = WIDER.repeat(160); left -= 480 } else { const n = Math.min(160, left); entry.alt = 'a'.repeat(n); left -= n }
  }
  if (left !== 0 || jsonbTextLength(content) !== bytes) throw new Error(`sized: cannot make ${bytes} bytes`)
  return content
}

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const { files } = build()
  for (const file of [W4_FILE, W4_ROLLBACK_FILE]) {
    if (fs.readFileSync(path.join(REPO, file), 'utf8').replaceAll('\r\n', '\n') !== files[file]) throw new Error(`${file} is not the generated file`)
  }
  const w4 = files[W4_FILE]
  const rollback = files[W4_ROLLBACK_FILE]
  check('the rules W4 embeds are the frozen W4 rules; today\'s rules only add optional fields to them', websitePageKeys.every((key) => {
    const live = { maxBytes: liveSpecs[key].maxBytes, fields: liveSpecs[key].fields, optional: liveSpecs[key].optional ?? [] }
    const frozen = websitePageSpecs[key]
    return live.maxBytes >= frozen.maxBytes
      && Object.entries(frozen.fields).every(([field, rule]) => same(live.fields[field], rule))
      && frozen.optional.every((field) => live.optional.includes(field))
      && Object.keys(live.fields).every((field) => Object.hasOwn(frozen.fields, field) || live.optional.includes(field))
  }))

  const start = value(`SELECT (to_regprocedure('braunwork_private.website_validate_fields(jsonb, jsonb)') IS NOT NULL)::text || '/' ||
    (SELECT pg_get_constraintdef(c.oid) LIKE '%''home_video''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text || '/' ||
    (SELECT pg_get_constraintdef(c.oid) LIKE '%''${NEW[0]}''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text`)
  if (start !== 'true/true/false') throw new Error(`the container must have W3 and not W4 (found ${start})`)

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
  let r = psql(dryRun(w4))
  check('W4 dry run: exit 0', r.status === 0, r.err)
  check('W4 dry run: schema, every stored row, role memberships and function rights unchanged', schemaExport() === schema0 && unchangedOutside())

  // ---- 2. Apply ----
  r = psql(w4)
  check('W4: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  check('W4: no stored row changed in any table; role memberships, schema grants, owner and grants of every function, and the text of every other function unchanged', unchangedOutside())
  const diff = lineDiff(schema0, schema1)
  const named = new RegExp(NEW.map((n) => `'${n}'`).join('|'))
  check(`W4: the schema export differs in ${diff.removed.length} removed and ${diff.added.length} added lines, all in the rule about field names and the two functions`,
    diff.removed.length > 0 && diff.added.length === diff.removed.length
      && diff.added.every((l) => named.test(l) || /c_pages CONSTANT jsonb/.test(l)) && diff.removed.every((l) => /'photos'|c_pages CONSTANT jsonb|'home_video'/.test(l) && !named.test(l)),
    JSON.stringify({ removed: diff.removed.map((l) => l.slice(0, 80)), added: diff.added.map((l) => l.slice(0, 80)) }))
  check('W4: the public read and the admin list are exactly as before', same(call('public.website_get_published()').data, published0)
    && same(call(`public.website_admin_list_documents(${lit(ADMIN)})`).data, list0))
  r = psql(w4)
  check('W4 a second time: refused by its preflight, nothing changed', r.status !== 0 && /W4 preflight failed: W4 is already applied/.test(r.err) && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 3. Rollback while nothing uses the new fields ----
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before W4, byte for byte; no stored row changed', schemaExport() === schema0 && unchangedOutside())
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /W4 rollback preflight failed: W4 is not applied/.test(r.err), r.err)
  const photosW3 = getDocument('photos').data
  check('after the rollback the new fields are refused again', saveDraft(ADMIN, 'photos', photosW3.draft_revision, { ...photosW3.draft_content, [NEW[0]]: [] }).code === '22023')
  check('after the rollback the earlier size limit is back', (() => {
    const t = psql(`SELECT braunwork_private.website_validate_content('photos', ${json(sized(W2_INPUTS.seed.photos, OLD_LIMIT + 1))});`)
    return t.status !== 0 && /Invalid content/.test(t.err)
  })())
  r = psql(w4)
  check('W4 again after the rollback: exit 0, the schema equals the schema after the first W4', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 4. As the backend (service_role) ----
  for (const role of ['anon', 'authenticated']) {
    const refused = psql(`SET ROLE ${role};\nSELECT public.website_save_draft(${lit(ADMIN)}, 'photos', 0, '{}'::jsonb, '{}'::text[], ${lit(uuid())});`)
    check(`${role} cannot call website_save_draft directly`, refused.status !== 0 && /permission denied/.test(refused.err), refused.err)
  }
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const t = psql(`SET ROLE ${role};\nSELECT braunwork_private.website_validate_content('photos', '{}'::jsonb);`)
    check(`the validator cannot be called by ${role}`, t.status !== 0 && /permission denied/.test(t.err), t.err)
  }

  // Photos without the new fields (what an older website would send).
  let photos = getDocument('photos').data
  check('photos: the stored document has none of the new fields', NEW.every((f) => !(f in photos.draft_content)))
  const plain = structuredClone(photos.draft_content)
  plain.home_slides[1] = { ...plain.home_slides[1], alt: 'Rehearsal description' }
  let saved = saveDraft(ADMIN, 'photos', photos.draft_revision, plain)
  check('photos: a draft WITHOUT the new fields is still saved', saved.ok && saved.data.draft_revision === photos.draft_revision + 1, saved.message)
  // Two further pictures of the first service, one of the third material.
  const some = { ...plain, services_more_1: [spot(PHOTO[0], 'Rehearsal: the same kitchen from the other side'), spot(PHOTO[1], '', 'top')],
    materials_more_3: [spot(PHOTO[2], 'Rehearsal: the grain close up', 'left')] }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision + 1, some)
  check('photos: a draft WITH further pictures in two lists is saved', saved.ok, saved.message)
  photos = getDocument('photos').data
  check('photos: stored exactly as sent', same(photos.draft_content, some))
  let history = call(`public.website_list_versions(${lit(ADMIN)}, 'photos', 20, NULL)`)
  check('photos: history names the two new fields as changed', history.ok && same([...history.data[0].changed_fields].sort(), ['materials_more_3', 'services_more_1']), JSON.stringify(history.data?.[0]?.changed_fields))
  check('photos: the public read still shows the published photos (no further picture while it is a draft)', same(call('public.website_get_published()').data, published0))
  check('photos: staff without website access cannot save', saveDraft(STAFF, 'photos', photos.draft_revision, { ...some, services_more_2: [] }).code === '42501')
  check('photos: staff cannot open a preview to publish', call(`public.website_open_preview(${lit(STAFF)}, 'photos', ${photos.draft_revision}, ${lit(uuid())})`).code === '42501')

  // The rollback at this point: a stored version uses a new field, none is
  // larger than the earlier limit yet.
  const dataUsed = dataFingerprint()
  r = psql(rollback)
  check('rollback with a stored draft that uses a new field: refused, nothing changed',
    r.status !== 0 && /W4 rollback refused: 1 stored version\(s\) use a new field, 0 are larger than the earlier size limit\. Nothing was changed\./.test(r.err)
      && schemaExport() === schema1 && dataFingerprint() === dataUsed, r.err)

  let published = publishDraft('photos', photos.draft_revision)
  check('photos: admin previews and publishes; the public read carries the further pictures', published.ok && same(call('public.website_get_published()').data.photos, some), published.message)
  check('photos: every other document on the public read is unchanged', same({ ...call('public.website_get_published()').data, photos: null }, { ...published0, photos: null }))

  // Every new field at once: all lists empty, then all filled to the limit.
  const none = { ...some, ...emptyLists() }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, none)
  check('photos: every new list empty and the eight places of the further services unused: saved', saved.ok, saved.message)
  const other = Array.from({ length: 8 }, unused)
  other[4] = spot(PHOTO[1], 'Rehearsal: a further service')
  const full = { ...some, ...fullLists('Rehearsal picture'), services_other: other }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision + 1, full)
  check(`photos: every new list filled to its limit (${NEW.reduce((n, f) => n + full[f].length, 0)} entries in the 13 new fields): saved`, saved.ok, saved.message)
  photos = getDocument('photos').data
  check('photos: stored exactly as sent, with all 13 new fields', same(photos.draft_content, full) && NEW.every((f) => f in photos.draft_content))
  history = call(`public.website_list_versions(${lit(ADMIN)}, 'photos', 20, NULL)`)
  check('photos: history names the 13 new fields as changed', history.ok && same([...history.data[0].changed_fields].sort(), [...NEW].sort()), JSON.stringify(history.data?.[0]?.changed_fields))

  const refusals = [
    ['eight further pictures of a service', { services_more_1: Array.from({ length: 8 }, () => spot(PHOTO[0])) }],
    ['four further pictures of a material', { materials_more_1: Array.from({ length: 4 }, () => spot(PHOTO[0])) }],
    ['seven places for the further services', { services_other: Array.from({ length: 7 }, unused) }],
    ['nine places for the further services', { services_other: Array.from({ length: 9 }, unused) }],
    ['a further picture with a wrong key', { services_more_2: [{ image: PHOTO[0], alt: '', position: 'center' }] }],
    ['a further picture with an extra key', { services_more_2: [{ ...spot(PHOTO[0]), caption: 'x' }] }],
    ['a further picture without its description key', { services_more_2: [{ image: PHOTO[0], focus: 'center' }] }],
    ['a file name instead of a photo ID', { materials_more_2: [spot('photo.jpg')] }],
    ['a web address instead of a photo ID', { materials_more_2: [spot('https://example.com/a.jpg')] }],
    ['an upper-case ID', { materials_more_2: [spot(PHOTO[0].toUpperCase())] }],
    ['an unknown framing', { materials_more_2: [spot(PHOTO[0], '', 'middle')] }],
    ['a description of 161 characters', { services_more_3: [spot(PHOTO[0], 'x'.repeat(161))] }],
    ['a description with markup', { services_more_3: [spot(PHOTO[0], 'a <b> tag')] }],
    ['a description with a line break', { services_more_3: [spot(PHOTO[0], 'two\nlines')] }],
    ['further pictures that are not a list', { services_more_4: spot(PHOTO[0]) }],
    ['a further picture that is only an ID', { services_more_4: [PHOTO[0]] }],
    ['an unknown field (a seventh service)', { services_more_7: [] }],
    ['an unknown field (a material numbered 0)', { materials_more_0: [] }],
    ['an unknown field (further pictures of the process)', { process_more_1: [] }],
  ]
  for (const [label, patch] of refusals) check(`photos refused: ${label}`, saveDraft(ADMIN, 'photos', photos.draft_revision, { ...full, ...patch }).code === '22023')

  // The size limit. With descriptions of two-byte characters the content
  // passes the earlier limit; the new one holds to the byte.
  const between = { ...some, ...fullLists(WIDE.repeat(160)) }
  check(`photos: a content of ${jsonbTextLength(between)} bytes lies between the earlier limit (${OLD_LIMIT}) and the new one (${NEW_LIMIT})`,
    jsonbTextLength(between) > OLD_LIMIT && jsonbTextLength(between) <= NEW_LIMIT && validateWebsitePageContent('photos', between, W3_INPUTS.specs) === null)
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, between)
  check('photos: that content is saved', saved.ok, saved.message)
  photos = getDocument('photos').data
  check('photos: stored exactly as sent, and the database counts the same bytes', same(photos.draft_content, between)
    && Number(value("SELECT max(octet_length(v.content::text)) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'photos'")) === jsonbTextLength(between))
  const atLimit = sized(some, NEW_LIMIT)
  const overLimit = sized(some, NEW_LIMIT + 1)
  check(`photos refused: a content of ${NEW_LIMIT + 1} bytes (one byte above the new limit)`, saveDraft(ADMIN, 'photos', photos.draft_revision, overLimit).code === '22023')
  check('photos refused: every description of 160 three-byte characters', saveDraft(ADMIN, 'photos', photos.draft_revision, { ...some, ...fullLists(WIDER.repeat(160)) }).code === '22023')
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, atLimit)
  check(`photos: a content of exactly ${NEW_LIMIT} bytes is saved`, saved.ok
    && Number(value("SELECT max(octet_length(v.content::text)) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'photos'")) === NEW_LIMIT, saved.message)
  photos = getDocument('photos').data
  published = publishDraft('photos', photos.draft_revision)
  check('photos: the largest content is previewed and published; the public read carries it', published.ok && same(call('public.website_get_published()').data.photos, atLimit), published.message)

  // History: the first version (without the new fields) and discard.
  history = call(`public.website_list_versions(${lit(ADMIN)}, 'photos', 20, NULL)`)
  const seed = history.data.at(-1)
  const restored = call(`public.website_restore_version(${lit(ADMIN)}, 'photos', ${lit(seed.version_id)}, ${photos.draft_revision}, ${lit(uuid())})`)
  check('photos: the first version (without the new fields) can still be restored as the draft', restored.ok && NEW.every((f) => !(f in getDocument('photos').data.draft_content)), restored.message)
  const discarded = call(`public.website_discard_draft(${lit(ADMIN)}, 'photos', ${photos.draft_revision + 1}, ${lit(uuid())})`)
  check('photos: discard puts the draft back to the published photos (with the further pictures)', discarded.ok && same(getDocument('photos').data.draft_content, atLimit), discarded.message)
  photos = getDocument('photos').data
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, { ...atLimit, ...emptyLists() })
  check('photos: the further pictures can be taken out again (every list empty: saved)', saved.ok, saved.message)

  // Other documents are untouched by W4.
  check('a new field under another document is refused', ['services', 'materials', 'home'].every((key) => {
    const doc = getDocument(key).data
    return saveDraft(ADMIN, key, doc.draft_revision, { ...doc.draft_content, [`${key === 'home' ? 'services' : key}_more_1`]: [] }).code === '22023'
  }))
  const servicesNow = getDocument('services').data
  check('the size limit of the other documents is as before (Services: 8192 bytes)', W4_INPUTS.specs.services.maxBytes === 8192
    && psql(`SELECT braunwork_private.website_validate_content('services', ${json({ ...servicesNow.draft_content, x: 'y'.repeat(9000) })});`).status !== 0)
  const aboutNow = getDocument('about').data
  const values = [{ title: 'Rehearsal value', internal: 'For the team.', external: 'For everyone else.' }]
  saved = saveDraft(ADMIN, 'about', aboutNow.draft_revision, { ...aboutNow.draft_content, core_values_label: 'Rehearsal', core_values_title: 'Rehearsal', core_values: values })
  check('About still works with the fields W3 added: saved; a core value without its second text is refused', saved.ok
    && saveDraft(ADMIN, 'about', aboutNow.draft_revision + 1, { ...aboutNow.draft_content, core_values_label: '', core_values_title: '', core_values: [{ title: 'T', internal: 'I' }] }).code === '22023', saved.message)
  const withVideo = { ...getDocument('photos').data.draft_content, home_video: [{ video: PHOTO[2], alt: 'Rehearsal video', caption: 'Rehearsal' }] }
  saved = saveDraft(ADMIN, 'photos', getDocument('photos').data.draft_revision, withVideo)
  check('Photos still takes the Home video next to the new fields', saved.ok && Object.keys(getDocument('photos').data.draft_content).length === 22, saved.message)
  const contactNow = getDocument('contact').data
  saved = saveDraft(ADMIN, 'contact', contactNow.draft_revision, { ...contactNow.draft_content, location: 'Rehearsal Town, Laguna' })
  check('Contact still works: draft saved; a bad phone number is refused', saved.ok
    && saveDraft(ADMIN, 'contact', contactNow.draft_revision + 1, { ...contactNow.draft_content, phone_e164: '0905' }).code === '22023', saved.message)
  check('an unknown document is refused', saveDraft(ADMIN, 'blog', 0, {}).code === '22023')
  check('guards are on: a direct change of a stored version as postgres is refused', psql("UPDATE braunwork_private.website_document_versions SET content = content WHERE doc_key = 'photos';").status !== 0)
  check('the field-name rule is on: no stored version names a field outside its document', Number(value(`SELECT count(*) FROM braunwork_private.website_document_versions AS v
    WHERE v.doc_key <> 'photos' AND v.changed_fields && ARRAY[${NEW.map(lit).join(', ')}]::text[]`)) === 0)

  // ---- 5. The database rules against the JavaScript rules ----
  const cases = buildCases(some)
  const rows = cases.map((c, i) => `(${i}, ${lit(c.key)}, ${json(c.content)})`).join(',\n')
  const answer = psql(`CREATE FUNCTION pg_temp.accepts(p_key text, p_content jsonb) RETURNS boolean LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM braunwork_private.website_validate_content(p_key, p_content);
  RETURN true;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN false;
END $f$;
SELECT c.i || ':' || pg_temp.accepts(c.k, c.content) || ':' || octet_length(c.content::text) FROM (VALUES\n${rows}) AS c(i, k, content) ORDER BY c.i;`)
  check('rule comparison ran', answer.status === 0, answer.err)
  const db = new Map(answer.out.trim().split('\n').map((line) => { const [i, v, bytes] = line.split(':'); return [Number(i), { accepts: v === 't' || v === 'true', bytes: Number(bytes) }] }))
  const jsAccepts = (c) => validateWebsitePageContent(c.key, c.content, W4_INPUTS.specs) !== null
  const differ = cases.filter((c, i) => db.get(i)?.accepts !== jsAccepts(c))
  const accepted = cases.filter((c, i) => db.get(i)?.accepts).length
  check(`database rules = JavaScript rules on ${cases.length} cases (${accepted} accepted, ${cases.length - accepted} refused)`,
    differ.length === 0 && accepted > 100 && cases.length - accepted > 400, differ.slice(0, 5).map((c) => c.label).join(' | '))
  check('today\'s rules in JavaScript give the same answers as the frozen W4 rules on every case', cases.every((c) => jsAccepts(c) === (validateWebsitePageContent(c.key, c.content) !== null)))
  // The W3 rules: content they accepted is still accepted.
  const stillValid = cases.filter((c, i) => validateWebsitePageContent(c.key, c.content, W3_INPUTS.specs) !== null && !db.get(i)?.accepts)
  check(`everything the W3 rules accepted is still accepted (${cases.filter((c) => validateWebsitePageContent(c.key, c.content, W3_INPUTS.specs) !== null).length} of the cases)`, stillValid.length === 0, stillValid.slice(0, 5).map((c) => c.label).join(' | '))
  // The size limit to the byte, and the sizes as the database counts them.
  const sizeCases = cases.map((c, i) => ({ ...c, i })).filter((c) => c.bytes !== undefined)
  check(`sizes: the database counts exactly the bytes JavaScript counts (${sizeCases.length} contents)`, sizeCases.length >= 12 && sizeCases.every((c) => db.get(c.i)?.bytes === c.bytes && jsonbTextLength(c.content) === c.bytes),
    sizeCases.filter((c) => db.get(c.i)?.bytes !== c.bytes).map((c) => `${c.label}: ${db.get(c.i)?.bytes}`).join(' | '))
  check(`sizes: up to ${NEW_LIMIT} bytes accepted, from ${NEW_LIMIT + 1} bytes refused`, sizeCases.every((c) => db.get(c.i)?.accepts === (c.bytes <= NEW_LIMIT))
    && sizeCases.some((c) => c.bytes === NEW_LIMIT) && sizeCases.some((c) => c.bytes === NEW_LIMIT + 1) && sizeCases.some((c) => c.bytes === OLD_LIMIT + 1))

  // ---- 6. The rollback refuses once a new field is stored ----
  const schema2 = schemaExport()
  const data2 = dataFingerprint()
  check('schema did not change while W4 was used', schema2 === schema1)
  r = psql(rollback)
  const refused = /W4 rollback refused: (\d+) stored version\(s\) use a new field, (\d+) are larger than the earlier size limit\. Nothing was changed\./.exec(r.err)
  const expectUses = Number(value(`SELECT count(*) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'photos' AND v.content ?| ARRAY[${NEW.map(lit).join(', ')}]::text[]`))
  const expectLarge = Number(value(`SELECT count(*) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'photos' AND octet_length(v.content::text) > ${OLD_LIMIT}`))
  check(`rollback with stored new fields: refused (${refused?.[1]} versions use a new field, ${refused?.[2]} are larger than the earlier limit), nothing changed`,
    r.status !== 0 && refused && Number(refused[1]) === expectUses && Number(refused[2]) === expectLarge && expectUses >= 5 && expectLarge >= 2
      && schemaExport() === schema2 && dataFingerprint() === data2 && roleFingerprint() === roles0 && functionRights() === rights0, r.err)
  r = psql(dryRun(rollback))
  check('rollback dry run with stored new fields: refused the same way', r.status !== 0 && /W4 rollback refused/.test(r.err) && dataFingerprint() === data2, r.err)

  return { schemaBefore: sha256(schema0), schemaAfter: sha256(schema1), removed: diff.removed.length, added: diff.added.length }
}

// Valid Photos documents and many single faults in the new fields, with
// and without them, and contents around the two size limits. Texts never
// hold a NUL or a lone surrogate (the backend refuses those before the
// database is asked).
function buildCases(some) {
  const cases = []
  const add = (label, key, content, bytes) => cases.push({ label, key, content, ...(bytes === undefined ? {} : { bytes }) })
  const texts = ['', ' ', 'x', ' x', 'x ', 'x\n', 'a\nb', 'a\tb', 'a<b', 'a>b', 'a\u007fb', 'a\u0085b', 'ñ', '\u{1F60D}', 'a\\b', 'a"b', "a'b", 'a\u0001b', '&amp;', '$$', '%s']
  const ids = ['', PHOTO[0], PHOTO[0].toUpperCase(), `${PHOTO[0]}\n`, ` ${PHOTO[0]}`, PHOTO[0].slice(1), `${PHOTO[0]}0`, PHOTO[0].replaceAll('-', ''), 'x', 'photo.jpg', '../../x',
    'https://example.com/a.jpg', true, [PHOTO[0]], { id: PHOTO[0] }]
  // Every document as W2 seeded it: valid, and refused with an extra field.
  for (const key of W2_INPUTS.pageKeys) {
    add(`${key}: as seeded`, key, W2_INPUTS.seed[key])
    add(`${key}: extra field`, key, { ...W2_INPUTS.seed[key], extra: 'x' })
    for (const field of NEW) add(`${key}: with ${field} empty`, key, { ...W2_INPUTS.seed[key], [field]: [] })
  }
  const bare = structuredClone(W2_INPUTS.seed.photos)
  const lists = { ...emptyLists() }
  for (const field of NEW) if (rule(field)[1] === 0) lists[field] = [spot(PHOTO[0], 'A further picture')]
  const full = { ...structuredClone(bare), ...structuredClone(lists) }
  add('photos: every new field', 'photos', full)
  add('photos: every new field and the video', 'photos', { ...full, home_video: [{ video: PHOTO[1], alt: 'A', caption: '' }] })
  add('photos: the published content of this rehearsal', 'photos', some)
  // What the W3 rules accepted with the fields W3 added is still valid.
  add('photos: as seeded, with the Home video', 'photos', { ...structuredClone(bare), home_video: [{ video: PHOTO[1], alt: 'A', caption: '' }] })
  add('about: as seeded, with core values', 'about', { ...structuredClone(W2_INPUTS.seed.about), core_values_label: 'Values', core_values_title: 'Our values',
    core_values: [{ title: 'T', internal: 'I', external: 'E' }] })
  // The full matrix of faults for one list of each kind, the lighter set
  // for the others.
  const deep = [NEW[0], NEW.find((f) => f.startsWith('materials_more_') && f.endsWith('6')), NEW.at(-1)]
  for (const field of NEW) {
    const [, minItems, maxItems, sub] = rule(field)
    add(`photos: without ${field} only`, 'photos', Object.fromEntries(Object.entries(full).filter(([k]) => k !== field)))
    add(`photos: with ${field} only`, 'photos', { ...structuredClone(bare), [field]: structuredClone(full[field]) })
    const set = (label, v) => { add(`photos.${field}: ${label}`, 'photos', { ...structuredClone(full), [field]: v }); add(`photos.${field} alone: ${label}`, 'photos', { ...structuredClone(bare), [field]: v }) }
    set('null', null); set('number', 5); set('true', true); set('object', {}); set('array of number', [1]); set('text', 'x')
    const item = spot(PHOTO[1], 'A description')
    for (const n of [minItems - 1, minItems, minItems + 1, maxItems - 1, maxItems, maxItems + 1]) if (n >= 0) set(`${n} entries`, Array.from({ length: n }, () => structuredClone(item)))
    const first = (label, v) => set(`entry ${label}`, [v, ...Array.from({ length: Math.max(minItems, 1) - 1 }, unused)])
    first('is a string', 'x'); first('is null', null); first('is a list', [item]); first('has an extra field', { ...item, extra: 'x' })
    first('misses a field', Object.fromEntries(Object.entries(item).slice(1)))
    if (!deep.includes(field)) continue
    for (const [subField, subRule] of Object.entries(sub)) {
      first(`${subField} null`, { ...item, [subField]: null }); first(`${subField} number`, { ...item, [subField]: 5 })
      if (subRule[0] === 's') {
        for (const t of texts) first(`${subField} ${JSON.stringify(t)}`, { ...item, [subField]: t })
        for (const n of [subRule[1], subRule[2], subRule[2] + 1]) first(`${subField} length ${n}`, { ...item, [subField]: 'y'.repeat(n) })
        first(`${subField} ${subRule[2]} wide characters`, { ...item, [subField]: '\u{1F60D}'.repeat(subRule[2]) })
        first(`${subField} ${subRule[2] + 1} wide characters`, { ...item, [subField]: '\u{1F60D}'.repeat(subRule[2] + 1) })
      }
      if (subRule[0] === 'i') for (const v of ids) first(`${subField} ${JSON.stringify(v)}`, { ...item, [subField]: v })
      if (subRule[0] === 'c') for (const v of [...subRule[1], '', 'middle', 'Center', ' center', 'center ', true, ['center']]) first(`${subField} ${JSON.stringify(v)}`, { ...item, [subField]: v })
    }
  }
  // Around the two size limits, to the byte.
  for (const bytes of [OLD_LIMIT - 1, OLD_LIMIT, OLD_LIMIT + 1, OLD_LIMIT + 2, 28000, NEW_LIMIT - 1, NEW_LIMIT, NEW_LIMIT + 1, NEW_LIMIT + 2, 36000]) {
    add(`photos size: exactly ${bytes} bytes`, 'photos', sized(bare, bytes), bytes)
  }
  for (const [label, character] of [['plain', 'a'], ['two-byte', WIDE], ['three-byte', WIDER], ['four-byte', '\u{1F60D}']]) {
    const content = { ...structuredClone(bare), ...fullLists(character.repeat(160)) }
    add(`photos size: every new entry with 160 ${label} characters`, 'photos', content, jsonbTextLength(content))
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
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before W4 ${summary.schemaBefore.slice(0, 12)}, after W4 ${summary.schemaAfter.slice(0, 12)} (${summary.removed} lines replaced by ${summary.added})` : ''}`)
process.exitCode = failed.length ? 1 : 0
