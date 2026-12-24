// Rehearses the W5 migration and its rollback in a THROWAWAY container.
//
//   node tools/website-sql/rehearse-w5.mjs
//
// Needs the running container bw-rehearsal-db (the pinned PostgreSQL image
// on an internal Docker network, no published port) with W4 applied and W5
// not. The documented way to get there: setup-rehearsal.sh, optionally
// prior-use.mjs, tools/projects-sql/auth-uid.sql as supabase_admin, then the
// shared-stage runner with --rehearsal --auto-go --from=P8. The runner goes
// on to its last phases, which apply W5: run the W5 rollback in the
// throwaway container before this file (possible while no stored version
// uses a new field), or bring the container to the stage before W5 some
// other way. This file refuses any other container and never opens a
// network connection: every statement goes through
// `docker exec bw-rehearsal-db psql`. Never the local Supabase stack, never
// the shared database.
//
// Steps: W5 dry run (nothing may change) -> W5 (no stored row changes; the
// schema differs only in the rule about field names and two functions) ->
// W5 a second time is refused -> rollback dry run -> rollback (schema and
// data equal the state before W5) -> the rollback a second time is refused
// -> W5 again -> checks as service_role (Home and Photos without the new
// fields still save; the highlights, the Process video and further team
// pictures are saved, previewed and published; refusals; permissions; the
// size limits, unchanged, to the byte) -> the database rules against the
// JavaScript rules on generated cases -> the rollback now refuses (stored
// versions use a new field) and changes nothing. Leaves W5 applied.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { jsonbTextLength, validateWebsitePageContent, websitePageSpecs as liveSpecs } from '../../shared/websiteContentSpec.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'
import { W4_INPUTS } from './build-w4.mjs'
import { W5_FILE, W5_INPUTS, W5_ROLLBACK_FILE, addedFields, build, functionTextMd5 } from './build-w5.mjs'

// W5 as generated: its documents and rules (frozen in w5-inputs.json).
const websitePageKeys = W5_INPUTS.pageKeys
const websitePageSpecs = W5_INPUTS.specs

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'
const PHOTO = ['3a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', '4b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e', '5c3d4e5f-6a7b-4c8d-ae9f-1a2b3c4d5e6f']
const VIDEO = ['6d4e5f6a-7b8c-4d9e-8f0a-2b3c4d5e6f7a', '7e5f6a7b-8c9d-4e0f-9a1b-3c4d5e6f7a8b']
const HOME_NEW = addedFields.home
const PHOTOS_NEW = addedFields.photos
const ALL_NEW = [...HOME_NEW, ...PHOTOS_NEW]
// The lists W4 added to Photos (every optional field of W4 except the video).
const W4_LISTS = W4_INPUTS.specs.photos.optional.filter((name) => name !== 'home_video')
const HOME_LIMIT = websitePageSpecs.home.maxBytes
const PHOTOS_LIMIT = websitePageSpecs.photos.maxBytes
const W3_PHOTOS_LIMIT = 24576
// 3 lists of field names in the rule for each of the two documents, the
// validator's rules line, the two field lists of website_save_draft.
const EXPECTED_LINES = 3 * 2 + 1 + 2
const WIDEST = '\u{1F60D}'                 // four bytes in the database, one character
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
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=w5rehearsal'])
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
// The text of every function except the two W5 replaces.
const otherFunctionText = () => value(`SELECT md5(string_agg(p.oid::regprocedure || '|' || md5(p.prosrc), E'\\n' ORDER BY p.oid::regprocedure::text))
  FROM pg_proc AS p WHERE p.pronamespace IN ('public'::regnamespace, 'braunwork_private'::regnamespace)
   AND p.oid NOT IN ('braunwork_private.website_validate_content(text, jsonb)'::regprocedure, 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'::regprocedure)`)
// md5 of the text of the two functions W5 replaces, as the catalog holds it.
const expectedMd5 = functionTextMd5()
const twoFunctionsAre = (state) => Object.entries(expectedMd5).every(([sig, md5]) => value(`SELECT md5(p.prosrc) FROM pg_proc AS p WHERE p.oid = to_regprocedure(${lit(sig)})`) === md5[state])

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
const without = (content, names) => Object.fromEntries(Object.entries(content).filter(([k]) => !names.includes(k)))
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

// ---- Contents for the checks ----

const spot = (image, alt = '', focus = 'center') => ({ image, alt, focus })
const unused = () => spot('')
const video = (id, alt = '', caption = '') => ({ video: id, alt, caption })
const noVideo = () => video('')
const highlight = (kind, ref) => ({ kind, ref })
const photoRule = (name) => websitePageSpecs.photos.fields[name]
// Every W4 list with its fewest entries, or filled to its limit.
const w4Lists = (full) => Object.fromEntries(W4_LISTS.map((name) => [name, Array.from({ length: photoRule(name)[full ? 2 : 1] }, (_, i) => (full ? spot(PHOTO[i % PHOTO.length]) : unused()))]))
const team = (n, alt = '') => Array.from({ length: n }, (_, i) => spot(PHOTO[i % PHOTO.length], alt, i % 2 ? 'top' : 'center'))

// Every place where text goes in one content, by the rules of its document:
// every text field, every item of a list of texts, every text inside the
// entries of a list.
function textSlots(content, spec) {
  const slots = []
  for (const [field, r] of Object.entries(spec.fields)) {
    if (!(field in content)) continue
    if (r[0] === 's') slots.push({ min: r[1], max: r[2], set: (v) => { content[field] = v } })
    if (r[0] === 'l') content[field].forEach((_, i) => slots.push({ min: r[3], max: r[4], set: (v) => { content[field][i] = v } }))
    if (r[0] === 'o') {
      for (const entry of content[field]) {
        for (const [sub, sr] of Object.entries(r[3])) if (sr[0] === 's') slots.push({ min: sr[1], max: sr[2], set: (v) => { entry[sub] = v } })
      }
    }
  }
  return slots
}
// A content whose size in the database is exactly `bytes`: every text as
// short as its rule allows, then as many four-byte characters as fit, then
// plain letters to the byte. Every text stays within its rule, so only the
// size limit decides.
function sized(base, key, bytes) {
  const content = structuredClone(base)
  const slots = textSlots(content, websitePageSpecs[key])
  for (const slot of slots) slot.set('a'.repeat(slot.min))
  let left = bytes - jsonbTextLength(content)
  if (left < 0) throw new Error(`sized: the ${key} base is too large`)
  for (const slot of slots) {
    const room = slot.max - slot.min
    const wide = Math.min(room, Math.floor(left / 4))
    const plain = Math.min(room - wide, left - wide * 4)
    slot.set(WIDEST.repeat(wide) + 'a'.repeat(slot.min + plain))
    left -= wide * 4 + plain
  }
  if (left !== 0 || jsonbTextLength(content) !== bytes) throw new Error(`sized: cannot make ${bytes} bytes of ${key}`)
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
  for (const file of [W5_FILE, W5_ROLLBACK_FILE]) {
    if (fs.readFileSync(path.join(REPO, file), 'utf8').replaceAll('\r\n', '\n') !== files[file]) throw new Error(`${file} is not the generated file`)
  }
  const w5 = files[W5_FILE]
  const rollback = files[W5_ROLLBACK_FILE]
  check('the rules W5 embeds are the frozen W5 rules; today\'s rules equal them or only add optional fields', websitePageKeys.every((key) => {
    const live = { maxBytes: liveSpecs[key].maxBytes, fields: liveSpecs[key].fields, optional: liveSpecs[key].optional ?? [] }
    const frozen = websitePageSpecs[key]
    return live.maxBytes >= frozen.maxBytes
      && Object.entries(frozen.fields).every(([field, rule]) => same(live.fields[field], rule))
      && frozen.optional.every((field) => live.optional.includes(field))
      && Object.keys(live.fields).every((field) => Object.hasOwn(frozen.fields, field) || live.optional.includes(field))
  }))
  check(`W5 adds ${HOME_NEW.join(', ')} to Home and ${PHOTOS_NEW.join(', ')} to Photos, nothing else, and changes no size limit`,
    same(addedFields, { home: ['highlights'], photos: ['process_video', 'about_team_more'] })
      && websitePageKeys.every((key) => websitePageSpecs[key].maxBytes === W4_INPUTS.specs[key].maxBytes))

  const like = (field) => `(SELECT pg_get_constraintdef(c.oid) LIKE '%''${field}''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text`
  const start = value(`SELECT ${[W4_LISTS.at(-1), ...ALL_NEW].map(like).join(" || '/' || ")}`)
  if (start !== 'true/false/false/false') throw new Error(`the container must have W4 and not W5 (found ${start})`)
  check('starting point: the two functions carry the generated W4 text', twoFunctionsAre('w4'))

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
  let r = psql(dryRun(w5))
  check('W5 dry run: exit 0', r.status === 0, r.err)
  check('W5 dry run: schema, every stored row, role memberships and function rights unchanged', schemaExport() === schema0 && unchangedOutside() && twoFunctionsAre('w4'))

  // ---- 2. Apply ----
  r = psql(w5)
  check('W5: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  check('W5: no stored row changed in any table; role memberships, schema grants, owner and grants of every function, and the text of every other function unchanged', unchangedOutside())
  check('W5: the two functions carry the generated W5 text', twoFunctionsAre('w5'))
  const diff = lineDiff(schema0, schema1)
  const named = new RegExp(ALL_NEW.map((n) => `'${n}'`).join('|'))
  check(`W5: the schema export differs in ${diff.removed.length} removed and ${diff.added.length} added lines (expected ${EXPECTED_LINES} each), all in the rule about field names and the two functions`,
    diff.removed.length === EXPECTED_LINES && diff.added.length === EXPECTED_LINES
      && diff.added.every((l) => named.test(l) || /^ {2}c_pages CONSTANT jsonb := /.test(l))
      && diff.added.filter((l) => /^ {2}c_pages CONSTANT jsonb := /.test(l)).length === 1
      && diff.removed.every((l) => !named.test(l) && (/'(home|photos)'/.test(l) || /^ {2}c_pages CONSTANT jsonb := /.test(l))),
    JSON.stringify({ removed: diff.removed.map((l) => l.slice(0, 80)), added: diff.added.map((l) => l.slice(0, 80)) }))
  check('W5: the public read and the admin list are exactly as before', same(call('public.website_get_published()').data, published0)
    && same(call(`public.website_admin_list_documents(${lit(ADMIN)})`).data, list0))
  r = psql(w5)
  check('W5 a second time: refused by its preflight, nothing changed', r.status !== 0 && /W5 preflight failed: W5 is already applied/.test(r.err) && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 3. Rollback while nothing uses the new fields ----
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before W5, byte for byte; no stored row changed; the W4 text is back', schemaExport() === schema0 && unchangedOutside() && twoFunctionsAre('w4'))
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /W5 rollback preflight failed: W5 is not applied/.test(r.err), r.err)
  const homeW4 = getDocument('home').data
  const photosW4 = getDocument('photos').data
  check('after the rollback the new fields are refused again', saveDraft(ADMIN, 'home', homeW4.draft_revision, { ...homeW4.draft_content, highlights: [] }).code === '22023'
    && saveDraft(ADMIN, 'photos', photosW4.draft_revision, { ...photosW4.draft_content, process_video: [noVideo()] }).code === '22023'
    && saveDraft(ADMIN, 'photos', photosW4.draft_revision, { ...photosW4.draft_content, about_team_more: [] }).code === '22023')
  r = psql(w5)
  check('W5 again after the rollback: exit 0, the schema equals the schema after the first W5', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 4. As the backend (service_role) ----
  for (const role of ['anon', 'authenticated']) {
    const refused = psql(`SET ROLE ${role};\nSELECT public.website_save_draft(${lit(ADMIN)}, 'home', 0, '{}'::jsonb, '{}'::text[], ${lit(uuid())});`)
    check(`${role} cannot call website_save_draft directly`, refused.status !== 0 && /permission denied/.test(refused.err), refused.err)
  }
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const t = psql(`SET ROLE ${role};\nSELECT braunwork_private.website_validate_content('home', '{}'::jsonb);`)
    check(`the validator cannot be called by ${role}`, t.status !== 0 && /permission denied/.test(t.err), t.err)
  }

  // Home: without the highlights (what an older website sends), then with.
  let home = getDocument('home').data
  check('home: the stored document has no highlights', !('highlights' in home.draft_content))
  const homePlain = { ...structuredClone(home.draft_content), hero_lead: 'Rehearsal lead without highlights.' }
  let saved = saveDraft(ADMIN, 'home', home.draft_revision, homePlain)
  check('home: a draft WITHOUT highlights is still saved', saved.ok && saved.data.draft_revision === home.draft_revision + 1, saved.message)
  const picks = [highlight('project', 'rehearsal-residence'), highlight('service', '3')]
  const homeWith = { ...homePlain, highlights: picks }
  saved = saveDraft(ADMIN, 'home', home.draft_revision + 1, homeWith)
  check('home: a draft WITH two highlights (a project and a service) is saved', saved.ok, saved.message)
  home = getDocument('home').data
  check('home: stored exactly as sent', same(home.draft_content, homeWith))
  let history = call(`public.website_list_versions(${lit(ADMIN)}, 'home', 20, NULL)`)
  check('home: history names the highlights as changed', history.ok && same(history.data[0].changed_fields, ['highlights']), JSON.stringify(history.data?.[0]?.changed_fields))
  check('home: the public read still shows the published Home (no highlights while they are a draft)', same(call('public.website_get_published()').data, published0))
  check('home: staff without website access cannot save', saveDraft(STAFF, 'home', home.draft_revision, { ...homeWith, highlights: [] }).code === '42501')
  check('home: staff cannot open a preview to publish', call(`public.website_open_preview(${lit(STAFF)}, 'home', ${home.draft_revision}, ${lit(uuid())})`).code === '42501')

  // The rollback at this point: one stored version uses a new field.
  const dataUsed = dataFingerprint()
  r = psql(rollback)
  check('rollback with a stored draft that uses a new field: refused, nothing changed',
    r.status !== 0 && /W5 rollback refused: 1 stored version\(s\) use a new field\. Nothing was changed\./.test(r.err)
      && schemaExport() === schema1 && dataFingerprint() === dataUsed, r.err)

  let published = publishDraft('home', home.draft_revision)
  check('home: admin previews and publishes; the public read carries the highlights', published.ok && same(call('public.website_get_published()').data.home, homeWith), published.message)
  saved = saveDraft(ADMIN, 'home', home.draft_revision, { ...homeWith, highlights: [] })
  check('home: no highlight at all (an empty list) is saved', saved.ok, saved.message)
  const three = [highlight('service', '1'), highlight('project', 'p'.repeat(80)), highlight('service', '6')]
  saved = saveDraft(ADMIN, 'home', home.draft_revision + 1, { ...homeWith, highlights: three })
  check('home: three highlights (one address of 80 characters) are saved', saved.ok, saved.message)
  home = getDocument('home').data

  const homeRefusals = [
    ['four highlights', { highlights: [...three, highlight('service', '2')] }],
    ['an unknown kind', { highlights: [highlight('blog', 'x')] }],
    ['a kind in capitals', { highlights: [highlight('Project', 'x')] }],
    ['an empty address', { highlights: [highlight('project', '')] }],
    ['an address of 81 characters', { highlights: [highlight('project', 'p'.repeat(81))] }],
    ['an address with markup', { highlights: [highlight('project', 'a <b> c')] }],
    ['an address with a leading space', { highlights: [highlight('project', ' x')] }],
    ['an address with a line break', { highlights: [highlight('project', 'a\nb')] }],
    ['a highlight with an extra key', { highlights: [{ ...highlight('service', '1'), title: 'x' }] }],
    ['a highlight without its address', { highlights: [{ kind: 'service' }] }],
    ['a highlight that is only a text', { highlights: ['service-1'] }],
    ['highlights that are not a list', { highlights: highlight('service', '1') }],
    ['the highlights as null', { highlights: null }],
    ['a Process video under Home', { process_video: [noVideo()] }],
    ['an unknown field', { highlight: [] }],
  ]
  for (const [label, patch] of homeRefusals) check(`home refused: ${label}`, saveDraft(ADMIN, 'home', home.draft_revision, { ...homeWith, ...patch }).code === '22023')

  // Photos: without the new fields, then with a Process video and team pictures.
  let photos = getDocument('photos').data
  check('photos: the stored document has neither the Process video nor further team pictures', PHOTOS_NEW.every((f) => !(f in photos.draft_content)))
  const photosPlain = structuredClone(photos.draft_content)
  photosPlain.home_slides[1] = { ...photosPlain.home_slides[1], alt: 'Rehearsal description W5' }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, photosPlain)
  check('photos: a draft WITHOUT the new fields is still saved', saved.ok && saved.data.draft_revision === photos.draft_revision + 1, saved.message)
  const photosWith = { ...photosPlain, process_video: [video(VIDEO[0], 'Rehearsal: the team at work on site', 'On site')], about_team_more: [spot(PHOTO[0], 'Rehearsal: the team'), spot(PHOTO[1], '', 'top')] }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision + 1, photosWith)
  check('photos: a draft WITH a Process video and two further team pictures is saved', saved.ok, saved.message)
  photos = getDocument('photos').data
  check('photos: stored exactly as sent', same(photos.draft_content, photosWith))
  history = call(`public.website_list_versions(${lit(ADMIN)}, 'photos', 20, NULL)`)
  check('photos: history names the two new fields as changed', history.ok && same([...history.data[0].changed_fields].sort(), [...PHOTOS_NEW].sort()), JSON.stringify(history.data?.[0]?.changed_fields))
  check('photos: the public read still shows the published photos (no Process video or team picture while they are a draft)',
    same(call('public.website_get_published()').data.photos, published0.photos))
  check('photos: staff without website access cannot save', saveDraft(STAFF, 'photos', photos.draft_revision, { ...photosWith, about_team_more: [] }).code === '42501')
  published = publishDraft('photos', photos.draft_revision)
  check('photos: admin previews and publishes; the public read carries the Process video and the team pictures', published.ok && same(call('public.website_get_published()').data.photos, photosWith), published.message)
  check('every document other than Home and Photos is unchanged on the public read', same({ ...call('public.website_get_published()').data, home: null, photos: null }, { ...published0, home: null, photos: null }))

  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, { ...photosWith, process_video: [noVideo()], about_team_more: [] })
  check('photos: "no Process video" (an empty video ID) and no further team picture are saved', saved.ok, saved.message)
  const photosFull = { ...photosWith, ...w4Lists(true), home_video: [video(VIDEO[1], 'Rehearsal Home video', 'Day two')], about_team_more: team(7, 'Rehearsal team picture') }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision + 1, photosFull)
  check(`photos: every list of W4 full, the Home video, the Process video and 7 further team pictures: saved (${jsonbTextLength(photosFull)} bytes)`, saved.ok, saved.message)
  photos = getDocument('photos').data
  check('photos: stored exactly as sent', same(photos.draft_content, photosFull))

  const photoRefusals = [
    ['no entry for the Process video', { process_video: [] }],
    ['two Process videos', { process_video: [video(VIDEO[0]), video(VIDEO[1])] }],
    ['a Process video without its caption key', { process_video: [{ video: VIDEO[0], alt: '' }] }],
    ['a Process video with an extra key', { process_video: [{ ...video(VIDEO[0]), poster: PHOTO[0] }] }],
    ['a photo spot in place of the Process video', { process_video: [spot(PHOTO[0])] }],
    ['a file name in place of a video ID', { process_video: [video('clip.mp4')] }],
    ['a caption of 61 characters', { process_video: [video(VIDEO[0], '', 'c'.repeat(61))] }],
    ['a description with markup', { process_video: [video(VIDEO[0], 'a <i> b')] }],
    ['the Process video as a single entry, not a list', { process_video: video(VIDEO[0]) }],
    ['eight further team pictures', { about_team_more: team(8) }],
    ['a video entry in place of a team picture', { about_team_more: [video(VIDEO[0])] }],
    ['a team picture with an unknown framing', { about_team_more: [spot(PHOTO[0], '', 'middle')] }],
    ['a team picture with a description of 161 characters', { about_team_more: [spot(PHOTO[0], 'd'.repeat(161))] }],
    ['a team picture that is only an ID', { about_team_more: [PHOTO[0]] }],
    ['a team picture with an upper-case ID', { about_team_more: [spot(PHOTO[0].toUpperCase())] }],
    ['an unknown field (a second team list)', { about_team_more_2: [] }],
    ['an unknown field (further Process pictures)', { process_more: [] }],
    ['the highlights under Photos', { highlights: [] }],
  ]
  for (const [label, patch] of photoRefusals) check(`photos refused: ${label}`, saveDraft(ADMIN, 'photos', photos.draft_revision, { ...photosFull, ...patch }).code === '22023')

  // Other documents are untouched by W5.
  check('a new field under another document is refused', ['about', 'services', 'process', 'reviews', 'materials'].every((key) => {
    const doc = getDocument(key).data
    return ALL_NEW.every((field) => saveDraft(ADMIN, key, doc.draft_revision, { ...doc.draft_content, [field]: [] }).code === '22023')
  }))

  // The size limits (unchanged by W5), to the byte, with the new fields in.
  const homeAt = sized({ ...homeWith, highlights: three }, 'home', HOME_LIMIT)
  const homeOver = sized({ ...homeWith, highlights: three }, 'home', HOME_LIMIT + 1)
  check(`home refused: a content of ${HOME_LIMIT + 1} bytes with three highlights (one byte above the limit)`, saveDraft(ADMIN, 'home', home.draft_revision, homeOver).code === '22023')
  saved = saveDraft(ADMIN, 'home', home.draft_revision, homeAt)
  check(`home: a content of exactly ${HOME_LIMIT} bytes with three highlights is saved; the database counts the same bytes`, saved.ok
    && Number(value("SELECT max(octet_length(v.content::text)) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'home'")) === HOME_LIMIT, saved.message)
  const photosAt = sized(photosFull, 'photos', PHOTOS_LIMIT)
  const photosOver = sized(photosFull, 'photos', PHOTOS_LIMIT + 1)
  check(`photos refused: a content of ${PHOTOS_LIMIT + 1} bytes with every new field (one byte above the limit)`, saveDraft(ADMIN, 'photos', photos.draft_revision, photosOver).code === '22023')
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, photosAt)
  check(`photos: a content of exactly ${PHOTOS_LIMIT} bytes with every new field is saved; the database counts the same bytes`, saved.ok
    && Number(value("SELECT max(octet_length(v.content::text)) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'photos'")) === PHOTOS_LIMIT, saved.message)

  // History: the first version (without the new fields), restore and discard.
  home = getDocument('home').data
  history = call(`public.website_list_versions(${lit(ADMIN)}, 'home', 50, NULL)`)
  const seed = history.data.at(-1)
  const restored = call(`public.website_restore_version(${lit(ADMIN)}, 'home', ${lit(seed.version_id)}, ${home.draft_revision}, ${lit(uuid())})`)
  check('home: the first version (without highlights) can still be restored as the draft', restored.ok && !('highlights' in getDocument('home').data.draft_content), restored.message)
  const discarded = call(`public.website_discard_draft(${lit(ADMIN)}, 'home', ${home.draft_revision + 1}, ${lit(uuid())})`)
  check('home: discard puts the draft back to the published Home (with the highlights)', discarded.ok && same(getDocument('home').data.draft_content, homeWith), discarded.message)
  // Leave Photos published with the new fields in a plain form (the stack check reads it).
  photos = getDocument('photos').data
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, photosWith)
  published = saved.ok ? publishDraft('photos', photos.draft_revision + 1) : saved
  check('photos: the plain content with the new fields is saved and published again', saved.ok && published.ok && same(call('public.website_get_published()').data.photos, photosWith), saved.message ?? published.message)

  check('About still works with the fields W3 added; a core value without its second text is refused', (() => {
    const about = getDocument('about').data
    const ok = saveDraft(ADMIN, 'about', about.draft_revision, { ...about.draft_content, core_values_label: 'Rehearsal', core_values_title: 'Rehearsal', core_values: [{ title: 'Rehearsal value', internal: 'For the team.', external: 'For everyone else.' }] })
    return ok.ok && saveDraft(ADMIN, 'about', about.draft_revision + 1, { ...about.draft_content, core_values_label: '', core_values_title: '', core_values: [{ title: 'T', internal: 'I' }] }).code === '22023'
  })())
  const contactNow = getDocument('contact').data
  saved = saveDraft(ADMIN, 'contact', contactNow.draft_revision, { ...contactNow.draft_content, location: 'Rehearsal Town, Laguna' })
  check('Contact still works: draft saved; a bad phone number is refused', saved.ok
    && saveDraft(ADMIN, 'contact', contactNow.draft_revision + 1, { ...contactNow.draft_content, phone_e164: '0905' }).code === '22023', saved.message)
  check('an unknown document is refused', saveDraft(ADMIN, 'blog', 0, {}).code === '22023')
  check('guards are on: a direct change of a stored version as postgres is refused', psql("UPDATE braunwork_private.website_document_versions SET content = content WHERE doc_key = 'home';").status !== 0)
  check('the field-name rule is on: no stored version names a new field outside its document', Number(value(`SELECT count(*) FROM braunwork_private.website_document_versions AS v
    WHERE (v.doc_key <> 'home' AND v.changed_fields && ARRAY[${HOME_NEW.map(lit).join(', ')}]::text[])
       OR (v.doc_key <> 'photos' AND v.changed_fields && ARRAY[${PHOTOS_NEW.map(lit).join(', ')}]::text[])`)) === 0)

  // ---- 5. The database rules against the JavaScript rules ----
  const cases = buildCases({ homeWith, photosWith })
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
  const jsAccepts = (c) => validateWebsitePageContent(c.key, c.content, websitePageSpecs) !== null
  const differ = cases.filter((c, i) => db.get(i)?.accepts !== jsAccepts(c))
  const accepted = cases.filter((c, i) => db.get(i)?.accepts).length
  check(`database rules = JavaScript rules on ${cases.length} cases (${accepted} accepted, ${cases.length - accepted} refused)`,
    db.size === cases.length && differ.length === 0 && accepted >= 100 && cases.length - accepted >= 300, differ.slice(0, 5).map((c) => c.label).join(' | '))
  check('today\'s rules in JavaScript give the same answers as the frozen W5 rules on every case', cases.every((c) => jsAccepts(c) === (validateWebsitePageContent(c.key, c.content) !== null)),
    cases.filter((c) => jsAccepts(c) !== (validateWebsitePageContent(c.key, c.content) !== null)).slice(0, 5).map((c) => c.label).join(' | '))
  // The W4 rules: content they accepted is still accepted; what needs W5 they refused.
  const w4Accepted = cases.filter((c) => validateWebsitePageContent(c.key, c.content, W4_INPUTS.specs) !== null)
  const stillValid = w4Accepted.filter((c) => !db.get(cases.indexOf(c))?.accepts)
  check(`everything the W4 rules accepted is still accepted (${w4Accepted.length} of the cases)`, stillValid.length === 0, stillValid.slice(0, 5).map((c) => c.label).join(' | '))
  const needW5 = cases.filter((c, i) => db.get(i)?.accepts && ALL_NEW.some((f) => f in c.content))
  check(`the W4 rules refuse every accepted case that uses a new field (${needW5.length} cases)`, needW5.length >= 50 && needW5.every((c) => validateWebsitePageContent(c.key, c.content, W4_INPUTS.specs) === null))
  // The size limits to the byte, and the sizes as the database counts them.
  const sizeCases = cases.map((c, i) => ({ ...c, i })).filter((c) => c.bytes !== undefined)
  check(`sizes: the database counts exactly the bytes JavaScript counts (${sizeCases.length} contents)`, sizeCases.length >= 12 && sizeCases.every((c) => db.get(c.i)?.bytes === c.bytes && jsonbTextLength(c.content) === c.bytes),
    sizeCases.filter((c) => db.get(c.i)?.bytes !== c.bytes).map((c) => `${c.label}: ${db.get(c.i)?.bytes}`).join(' | '))
  const limitOf = (key) => websitePageSpecs[key].maxBytes
  check(`sizes: Home up to ${HOME_LIMIT} bytes accepted and from ${HOME_LIMIT + 1} refused; Photos up to ${PHOTOS_LIMIT} and from ${PHOTOS_LIMIT + 1}`,
    sizeCases.every((c) => db.get(c.i)?.accepts === (c.bytes <= limitOf(c.key)))
      && ['home', 'photos'].every((key) => sizeCases.some((c) => c.key === key && c.bytes === limitOf(key)) && sizeCases.some((c) => c.key === key && c.bytes === limitOf(key) + 1)))

  // ---- 6. The rollback refuses once a new field is stored ----
  const schema2 = schemaExport()
  const data2 = dataFingerprint()
  check('schema did not change while W5 was used', schema2 === schema1)
  r = psql(rollback)
  const refused = /W5 rollback refused: (\d+) stored version\(s\) use a new field\. Nothing was changed\./.exec(r.err)
  const uses = (doc, names) => `(v.doc_key = ${lit(doc)} AND (v.content ?| ${names} OR v.changed_fields && ${names} OR v.unconfirmed_fields && ${names} OR v.confirmed_fields && ${names}))`
  const arr = (names) => `ARRAY[${names.map(lit).join(', ')}]::text[]`
  const expectUses = Number(value(`SELECT count(*) FROM braunwork_private.website_document_versions AS v WHERE ${uses('home', arr(HOME_NEW))} OR ${uses('photos', arr(PHOTOS_NEW))}`))
  check(`rollback with stored new fields: refused (${refused?.[1]} versions use a new field), nothing changed`,
    r.status !== 0 && refused && Number(refused[1]) === expectUses && expectUses >= 8
      && schemaExport() === schema2 && dataFingerprint() === data2 && roleFingerprint() === roles0 && functionRights() === rights0, r.err)
  r = psql(dryRun(rollback))
  check('rollback dry run with stored new fields: refused the same way', r.status !== 0 && /W5 rollback refused/.test(r.err) && dataFingerprint() === data2, r.err)

  return { schemaBefore: sha256(schema0), schemaAfter: sha256(schema1), removed: diff.removed.length, added: diff.added.length }
}

// Valid Home and Photos documents and many single faults in the new
// fields, with and without them, and contents around the two size limits.
// Texts never hold a NUL or a lone surrogate (the backend refuses those
// before the database is asked).
function buildCases({ homeWith, photosWith }) {
  const cases = []
  const add = (label, key, content, bytes) => cases.push({ label, key, content, ...(bytes === undefined ? {} : { bytes }) })
  const texts = ['', ' ', 'x', ' x', 'x ', 'x\n', 'a\nb', 'a\tb', 'a<b', 'a>b', 'a\u007fb', 'a\u0085b', 'ñ', '\u{1F60D}', 'a\\b', 'a"b', "a'b", 'a\u0001b', '&amp;', '$$', '%s', '1', 'valle-verde', '../x']
  const ids = ['', PHOTO[0], VIDEO[0], PHOTO[0].toUpperCase(), `${PHOTO[0]}\n`, ` ${PHOTO[0]}`, PHOTO[0].slice(1), `${PHOTO[0]}0`, PHOTO[0].replaceAll('-', ''), 'x', 'photo.jpg', 'clip.mp4', '../../x',
    'https://example.com/a.jpg', true, [PHOTO[0]], { id: PHOTO[0] }]
  const validValue = { highlights: [highlight('project', 'a-project')], process_video: [video(VIDEO[0], 'A', '')], about_team_more: [spot(PHOTO[0], 'A')] }
  // Every document as W2 seeded it: valid, and refused with an extra field;
  // each new field is valid in its own document only.
  for (const key of W2_INPUTS.pageKeys) {
    add(`${key}: as seeded`, key, W2_INPUTS.seed[key])
    add(`${key}: extra field`, key, { ...W2_INPUTS.seed[key], extra: 'x' })
    for (const field of ALL_NEW) add(`${key}: with ${field}`, key, { ...W2_INPUTS.seed[key], [field]: structuredClone(validValue[field]) })
  }
  // Generic faults of a list of entries, and of one entry's fields.
  const listFaults = (prefix, key, bases, field, rule, item, filler) => {
    const [, minItems, maxItems, sub] = rule
    const set = (label, v) => { for (const [name, base] of bases) add(`${prefix}.${field} (${name}): ${label}`, key, { ...structuredClone(base), [field]: v }) }
    set('null', null); set('number', 5); set('true', true); set('object', {}); set('array of number', [1]); set('text', 'x'); set('list in a list', [[]])
    for (const n of [minItems - 1, minItems, minItems + 1, maxItems - 1, maxItems, maxItems + 1]) if (n >= 0) set(`${n} entries`, Array.from({ length: n }, () => structuredClone(item)))
    const first = (label, v) => set(`entry ${label}`, [v, ...Array.from({ length: Math.max(minItems, 2) - 1 }, filler)].slice(0, Math.max(1, Math.min(maxItems, 2))))
    first('is a string', 'x'); first('is null', null); first('is a list', [item]); first('is empty', {}); first('has an extra field', { ...item, extra: 'x' })
    for (const subField of Object.keys(sub)) first(`misses ${subField}`, without(item, [subField]))
    for (const [subField, subRule] of Object.entries(sub)) {
      first(`${subField} null`, { ...item, [subField]: null }); first(`${subField} number`, { ...item, [subField]: 5 })
      if (subRule[0] === 's') {
        for (const t of texts) first(`${subField} ${JSON.stringify(t)}`, { ...item, [subField]: t })
        for (const n of [subRule[1], subRule[2], subRule[2] + 1]) first(`${subField} length ${n}`, { ...item, [subField]: 'y'.repeat(n) })
        first(`${subField} ${subRule[2]} wide characters`, { ...item, [subField]: WIDEST.repeat(subRule[2]) })
        first(`${subField} ${subRule[2] + 1} wide characters`, { ...item, [subField]: WIDEST.repeat(subRule[2] + 1) })
      }
      if (subRule[0] === 'i') for (const v of ids) first(`${subField} ${JSON.stringify(v)}`, { ...item, [subField]: v })
      if (subRule[0] === 'c') {
        const c0 = subRule[1][0]
        for (const v of [...subRule[1], '', c0.toUpperCase(), ` ${c0}`, `${c0} `, `${c0}s`, 'middle', true, [c0]]) first(`${subField} ${JSON.stringify(v)}`, { ...item, [subField]: v })
      }
    }
  }

  // Home.
  const homeBare = structuredClone(W2_INPUTS.seed.home)
  const homeFull = { ...homeBare, highlights: [highlight('project', 'valle'), highlight('service', '1'), highlight('service', '6')] }
  add('home: three highlights', 'home', homeFull)
  add('home: no highlight', 'home', { ...homeBare, highlights: [] })
  add('home: the published content of this rehearsal', 'home', homeWith)
  add('home: the published content without the highlights', 'home', without(homeWith, HOME_NEW))
  add('home: highlights and the Home video in the wrong document', 'home', { ...homeFull, home_video: [noVideo()] })
  listFaults('home', 'home', [['bare', homeBare], ['with all', homeFull]], 'highlights', websitePageSpecs.home.fields.highlights,
    highlight('service', '2'), () => highlight('project', 'x'))

  // Photos.
  const photosBare = structuredClone(W2_INPUTS.seed.photos)
  const photosAll = { ...photosBare, ...w4Lists(false), services_more_1: [spot(PHOTO[0], 'A further picture')], home_video: [video(VIDEO[1], 'Home', '')],
    process_video: [video(VIDEO[0], 'Process', 'On site')], about_team_more: [spot(PHOTO[1], 'The team', 'top')] }
  add('photos: every field', 'photos', photosAll)
  add('photos: every field, no Process video and no team picture', 'photos', { ...photosAll, process_video: [noVideo()], about_team_more: [] })
  add('photos: every W4 field, without the W5 fields', 'photos', without(photosAll, PHOTOS_NEW))
  add('photos: the published content of this rehearsal', 'photos', photosWith)
  add('photos: the published content without the W5 fields', 'photos', without(photosWith, PHOTOS_NEW))
  add('photos: as seeded, with only the Process video', 'photos', { ...photosBare, process_video: [video(VIDEO[0])] })
  add('photos: as seeded, with only team pictures', 'photos', { ...photosBare, about_team_more: team(3, 'Team') })
  add('photos: the same video behind Home and Process', 'photos', { ...photosAll, process_video: [video(VIDEO[1], 'Home', '')] })
  add('photos: a team picture that is also a further service picture', 'photos', { ...photosAll, about_team_more: [spot(PHOTO[0])] })
  for (const field of PHOTOS_NEW) {
    add(`photos: without ${field} only`, 'photos', without(photosAll, [field]))
    add(`photos: with ${field} only`, 'photos', { ...photosBare, [field]: structuredClone(photosAll[field]) })
  }
  listFaults('photos', 'photos', [['bare', photosBare], ['with all', photosAll]], 'process_video', photoRule('process_video'), video(VIDEO[0], 'A', 'B'), noVideo)
  listFaults('photos', 'photos', [['bare', photosBare], ['with all', photosAll]], 'about_team_more', photoRule('about_team_more'), spot(PHOTO[0], 'A', 'left'), unused)
  add('photos: a photo spot in place of the Process video', 'photos', { ...photosAll, process_video: [spot(PHOTO[0])] })
  add('photos: a video entry in place of a team picture', 'photos', { ...photosAll, about_team_more: [video(VIDEO[0])] })
  for (const field of [...HOME_NEW, 'process_more', 'about_team_more_2', 'team_more', 'about_more_1']) add(`photos: unknown field ${field}`, 'photos', { ...photosAll, [field]: [] })
  for (const field of ['about_team_more', 'team_more', 'process_videos']) add(`about: field ${field}`, 'about', { ...W2_INPUTS.seed.about, [field]: [] })
  for (const field of ['process_video', 'video']) add(`process: field ${field}`, 'process', { ...W2_INPUTS.seed.process, [field]: [video(VIDEO[0])] })

  // Around the two size limits (unchanged by W5), to the byte.
  for (const bytes of [4000, HOME_LIMIT - 2, HOME_LIMIT - 1, HOME_LIMIT, HOME_LIMIT + 1, HOME_LIMIT + 2, 9000]) add(`home size: exactly ${bytes} bytes, three highlights`, 'home', sized(homeFull, 'home', bytes), bytes)
  add(`home size: exactly ${HOME_LIMIT + 1} bytes, no highlight`, 'home', sized({ ...homeFull, highlights: [] }, 'home', HOME_LIMIT + 1), HOME_LIMIT + 1)
  const photosLarge = { ...photosAll, ...w4Lists(true), about_team_more: team(7) }
  for (const bytes of [W3_PHOTOS_LIMIT + 1, 28000, PHOTOS_LIMIT - 2, PHOTOS_LIMIT - 1, PHOTOS_LIMIT, PHOTOS_LIMIT + 1, PHOTOS_LIMIT + 2, 36000]) add(`photos size: exactly ${bytes} bytes, every list full`, 'photos', sized(photosLarge, 'photos', bytes), bytes)
  add(`photos size: exactly ${PHOTOS_LIMIT + 1} bytes, without the W5 fields`, 'photos', sized(without(photosLarge, PHOTOS_NEW), 'photos', PHOTOS_LIMIT + 1), PHOTOS_LIMIT + 1)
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
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before W5 ${summary.schemaBefore.slice(0, 12)}, after W5 ${summary.schemaAfter.slice(0, 12)} (${summary.removed} lines replaced by ${summary.added})` : ''}`)
process.exitCode = failed.length ? 1 : 0
