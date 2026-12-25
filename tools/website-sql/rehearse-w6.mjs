// Rehearses the W6 migration and its rollback in a THROWAWAY container.
//
//   node tools/website-sql/rehearse-w6.mjs
//
// Needs the running container bw-rehearsal-db (the pinned PostgreSQL image
// on an internal Docker network, no published port) with W5 applied and W6
// not. The documented way to get there: setup-rehearsal.sh, optionally
// prior-use.mjs, tools/projects-sql/auth-uid.sql as supabase_admin, then the
// shared-stage runner with --rehearsal --from=P8 up to P31 (the project
// films), stopped before P32; or the runner through P33 followed by the W6
// rollback in the throwaway container (possible while no stored version
// uses what only W6 allows). This file refuses any other container and
// never opens a network connection: every statement goes through
// `docker exec bw-rehearsal-db psql`. Never the local Supabase stack, never
// the shared database.
//
// Steps: W6 dry run (nothing may change) -> W6 (no stored row changes; the
// schema differs only in the rule about field names and two functions) ->
// W6 a second time is refused -> rollback dry run -> rollback (schema and
// data equal the state before W6) -> the rollback a second time is refused
// -> W6 again -> the rollback's three reasons to refuse, one at a time (a
// Photos version above the earlier size limit, a list of a service above
// its earlier length, a new field) -> checks as service_role (Services and
// Photos without the new fields still save; the descriptions of the
// further services, up to 15 further pictures per service, the pictures of
// the material groups and the further pictures of the further services are
// saved, previewed and published; refusals; permissions; the size limits,
// to the byte) -> the database rules against the JavaScript rules on
// generated cases -> the rollback still refuses, with exact counts, and
// changes nothing. Leaves W6 applied.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { jsonbTextLength, validateWebsitePageContent, websitePageSpecs as liveSpecs } from '../../shared/websiteContentSpec.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'
import { W5_INPUTS } from './build-w5.mjs'
import { W6_FILE, W6_INPUTS, W6_ROLLBACK_FILE, addedFields, build, functionTextMd5, raisedLimits, widenedLists } from './build-w6.mjs'

// W6 as generated: its documents and rules (frozen in w6-inputs.json).
const websitePageKeys = W6_INPUTS.pageKeys
const websitePageSpecs = W6_INPUTS.specs

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'
const PHOTO = ['3a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', '4b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e', '5c3d4e5f-6a7b-4c8d-ae9f-1a2b3c4d5e6f']
const VIDEO = ['6d4e5f6a-7b8c-4d9e-8f0a-2b3c4d5e6f7a']
const SERVICES_NEW = addedFields.services
const PHOTOS_NEW = addedFields.photos
const ALL_NEW = [...SERVICES_NEW, ...PHOTOS_NEW]
const GROUPS = PHOTOS_NEW.filter((f) => f.startsWith('materials_group_'))
const FURTHER = PHOTOS_NEW.filter((f) => f.startsWith('services_other_more_'))
const SERVICE_LISTS = widenedLists.map((w) => w.name)
const WIDE = widenedLists[0].after
const EARLIER_WIDE = widenedLists[0].before
const SERVICES_LIMIT = websitePageSpecs.services.maxBytes
const PHOTOS_LIMIT = raisedLimits.photos.after
const EARLIER_LIMIT = raisedLimits.photos.before
// The lists of Photos with entries that W5 already had (W4's and W5's).
const EARLIER_LISTS = W5_INPUTS.specs.photos.optional.filter((name) => W5_INPUTS.specs.photos.fields[name][0] === 'o' && !['home_video', 'process_video'].includes(name))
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
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=w6rehearsal'])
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
// The text of every function except the two W6 replaces.
const otherFunctionText = () => value(`SELECT md5(string_agg(p.oid::regprocedure || '|' || md5(p.prosrc), E'\\n' ORDER BY p.oid::regprocedure::text))
  FROM pg_proc AS p WHERE p.pronamespace IN ('public'::regnamespace, 'braunwork_private'::regnamespace)
   AND p.oid NOT IN ('braunwork_private.website_validate_content(text, jsonb)'::regprocedure, 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'::regprocedure)`)
// md5 of the text of the two functions W6 replaces, as the catalog holds it.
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
// The rollback's own three counts, asked the same way it asks them.
const arr = (names) => `ARRAY[${names.map(lit).join(', ')}]::text[]`
const uses = (doc, names) => `(v.doc_key = ${lit(doc)} AND (v.content ?| ${names} OR v.changed_fields && ${names} OR v.unconfirmed_fields && ${names} OR v.confirmed_fields && ${names}))`
const rollbackCounts = () => value(`SELECT
  (SELECT count(*) FROM braunwork_private.website_document_versions AS v WHERE ${uses('services', arr(SERVICES_NEW))} OR ${uses('photos', arr(PHOTOS_NEW))}) || '/' ||
  (SELECT count(*) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'photos' AND EXISTS (
     SELECT 1 FROM unnest(${arr(SERVICE_LISTS)}) AS w(name) WHERE jsonb_typeof(v.content -> w.name) = 'array' AND jsonb_array_length(v.content -> w.name) > ${EARLIER_WIDE})) || '/' ||
  (SELECT count(*) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'photos' AND octet_length(v.content::text) > ${EARLIER_LIMIT})`)
const refusalText = (counts) => {
  const [n, room, big] = counts.split('/')
  return `W6 rollback refused: ${n} stored version(s) use a new field, ${room} hold more entries in a list than W5 allows, ${big} are larger than the earlier size limit. Nothing was changed.`
}

// ---- Contents for the checks ----

const spot = (image, alt = '', focus = 'center') => ({ image, alt, focus })
const unused = () => spot('')
const video = (id, alt = '', caption = '') => ({ video: id, alt, caption })
const photoRule = (name) => websitePageSpecs.photos.fields[name]
const pictures = (n, alt = '') => Array.from({ length: n }, (_, i) => spot(PHOTO[i % PHOTO.length], alt, i % 2 ? 'top' : 'center'))
// Lists filled to the given lengths.
const filled = (lengths) => Object.fromEntries(Object.entries(lengths).map(([name, n]) => [name, pictures(n)]))
// Every list of Photos at its most: under W6, and under the W5 rules.
const FULLEST = Object.fromEntries([...EARLIER_LISTS, ...GROUPS, ...FURTHER].map((name) => [name, photoRule(name)[2]]))
const FULLEST_EARLIER = Object.fromEntries(EARLIER_LISTS.map((name) => [name, W5_INPUTS.specs.photos.fields[name][2]]))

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
  for (const file of [W6_FILE, W6_ROLLBACK_FILE]) {
    if (fs.readFileSync(path.join(REPO, file), 'utf8').replaceAll('\r\n', '\n') !== files[file]) throw new Error(`${file} is not the generated file`)
  }
  const w6 = files[W6_FILE]
  const rollback = files[W6_ROLLBACK_FILE]
  check('the rules W6 embeds are today\'s rules, field by field and limit by limit', websitePageKeys.every((key) => {
    const live = liveSpecs[key]
    return live.maxBytes === websitePageSpecs[key].maxBytes && same(live.fields, websitePageSpecs[key].fields) && same(live.optional ?? [], websitePageSpecs[key].optional)
  }) && same(Object.keys(liveSpecs), websitePageKeys))
  check(`W6 adds ${SERVICES_NEW.join(', ')} to Services and ${PHOTOS_NEW.length} lists to Photos, gives six lists room for ${WIDE} instead of ${EARLIER_WIDE} and raises only the Photos limit (${EARLIER_LIMIT} to ${PHOTOS_LIMIT})`,
    same(addedFields, { services: ['other_descriptions'], photos: [...GROUPS, ...FURTHER] }) && GROUPS.length === 6 && FURTHER.length === 8
      && same(SERVICE_LISTS, ['services_more_1', 'services_more_2', 'services_more_3', 'services_more_4', 'services_more_5', 'services_more_6'])
      && same(Object.keys(raisedLimits), ['photos']) && websitePageKeys.every((key) => key === 'photos' || websitePageSpecs[key].maxBytes === W5_INPUTS.specs[key].maxBytes))

  const like = (field) => `(SELECT pg_get_constraintdef(c.oid) LIKE '%''${field}''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text`
  const start = value(`SELECT ${['process_video', ...ALL_NEW].map(like).join(" || '/' || ")}`)
  if (start !== ['true', ...ALL_NEW.map(() => 'false')].join('/')) throw new Error(`the container must have W5 and not W6 (found ${start})`)
  check('starting point: the two functions carry the generated W5 text', twoFunctionsAre('w5'))

  const schema0 = schemaExport()
  const data0 = dataFingerprint()
  const roles0 = roleFingerprint()
  const rights0 = functionRights()
  const others0 = otherFunctionText()
  const versions0 = Number(value('SELECT count(*) FROM braunwork_private.website_document_versions'))
  const published0 = call('public.website_get_published()').data
  const list0 = call(`public.website_admin_list_documents(${lit(ADMIN)})`).data
  check(`starting point: a database with website history (${versions0} stored versions), none of them using what only W6 allows`, versions0 > 9 && rollbackCounts() === '0/0/0', rollbackCounts())
  const unchangedOutside = () => dataFingerprint() === data0 && roleFingerprint() === roles0 && functionRights() === rights0 && otherFunctionText() === others0

  // ---- 1. Dry run ----
  let r = psql(dryRun(w6))
  check('W6 dry run: exit 0', r.status === 0, r.err)
  check('W6 dry run: schema, every stored row, role memberships and function rights unchanged', schemaExport() === schema0 && unchangedOutside() && twoFunctionsAre('w5'))

  // ---- 2. Apply ----
  r = psql(w6)
  check('W6: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  check('W6: no stored row changed in any table; role memberships, schema grants, owner and grants of every function, and the text of every other function unchanged', unchangedOutside())
  check('W6: the two functions carry the generated W6 text', twoFunctionsAre('w6'))
  const diff = lineDiff(schema0, schema1)
  const named = new RegExp(ALL_NEW.map((n) => `'${n}'`).join('|'))
  const rules = /^ {2}c_pages CONSTANT jsonb := /
  check(`W6: the schema export differs in ${diff.removed.length} removed and ${diff.added.length} added lines (expected ${EXPECTED_LINES} each), all in the rule about field names and the two functions`,
    diff.removed.length === EXPECTED_LINES && diff.added.length === EXPECTED_LINES
      && diff.added.every((l) => named.test(l) || rules.test(l)) && diff.added.filter((l) => rules.test(l)).length === 1
      && diff.removed.every((l) => !named.test(l) && (/'(services|photos)'/.test(l) || rules.test(l))),
    JSON.stringify({ removed: diff.removed.map((l) => l.slice(0, 80)), added: diff.added.map((l) => l.slice(0, 80)) }))
  check('W6: the public read and the admin list are exactly as before', same(call('public.website_get_published()').data, published0)
    && same(call(`public.website_admin_list_documents(${lit(ADMIN)})`).data, list0))
  r = psql(w6)
  check('W6 a second time: refused by its preflight, nothing changed', r.status !== 0 && /W6 preflight failed: W6 is already applied/.test(r.err) && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 3. Rollback while nothing uses what only W6 allows ----
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before W6, byte for byte; no stored row changed; the W5 text is back', schemaExport() === schema0 && unchangedOutside() && twoFunctionsAre('w5'))
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /W6 rollback preflight failed: W6 is not applied/.test(r.err), r.err)
  const servicesW5 = getDocument('services').data
  const photosW5 = getDocument('photos').data
  check('after the rollback what only W6 allows is refused again', saveDraft(ADMIN, 'services', servicesW5.draft_revision, { ...servicesW5.draft_content, other_descriptions: Array(8).fill('') }).code === '22023'
    && saveDraft(ADMIN, 'photos', photosW5.draft_revision, { ...photosW5.draft_content, materials_group_1: [] }).code === '22023'
    && saveDraft(ADMIN, 'photos', photosW5.draft_revision, { ...photosW5.draft_content, services_other_more_1: [] }).code === '22023'
    && saveDraft(ADMIN, 'photos', photosW5.draft_revision, { ...photosW5.draft_content, services_more_1: pictures(EARLIER_WIDE + 1) }).code === '22023'
    && saveDraft(ADMIN, 'photos', photosW5.draft_revision, sized({ ...photosW5.draft_content, ...filled(FULLEST_EARLIER) }, 'photos', EARLIER_LIMIT + 1)).code === '22023')
  r = psql(w6)
  check('W6 again after the rollback: exit 0, the schema equals the schema after the first W6', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 4. The rollback's three reasons to refuse, one at a time ----
  const refuses = (counts, label) => {
    const dataNow = dataFingerprint()
    const out = psql(rollback)
    check(`rollback with ${label}: refused with the counts ${counts}, nothing changed`, rollbackCounts() === counts && out.status !== 0
      && out.err.includes(refusalText(counts)) && schemaExport() === schema1 && dataFingerprint() === dataNow && twoFunctionsAre('w6'), `${rollbackCounts()} :: ${out.err}`)
  }
  let photos = getDocument('photos').data
  const earlierBig = sized({ ...photos.draft_content, ...filled(FULLEST_EARLIER) }, 'photos', EARLIER_LIMIT + 1)
  check(`that content: refused by the W5 rules only for its size (the same lists at ${EARLIER_LIMIT} bytes they accept), accepted by the W6 rules`,
    validateWebsitePageContent('photos', earlierBig, W5_INPUTS.specs) === null && validateWebsitePageContent('photos', earlierBig, websitePageSpecs) !== null
      && validateWebsitePageContent('photos', sized({ ...photos.draft_content, ...filled(FULLEST_EARLIER) }, 'photos', EARLIER_LIMIT), W5_INPUTS.specs) !== null)
  let saved = saveDraft(ADMIN, 'photos', photos.draft_revision, earlierBig)
  check(`photos: ${EARLIER_LIMIT + 1} bytes, every list as W5 allows it, are saved now`, saved.ok, saved.message)
  refuses('0/0/1', 'one stored Photos version above the earlier size limit')
  photos = getDocument('photos').data
  // On the small content from before, so that only this one reason is added.
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, { ...photosW5.draft_content, services_more_1: pictures(EARLIER_WIDE + 1, 'Rehearsal: a ninth picture') })
  check(`photos: ${EARLIER_WIDE + 1} further pictures of a service (no new field) are saved now`, saved.ok, saved.message)
  refuses('0/1/1', 'a stored list of a service longer than W5 allows as well')

  // ---- 5. As the backend (service_role) ----
  for (const role of ['anon', 'authenticated']) {
    const refused = psql(`SET ROLE ${role};\nSELECT public.website_save_draft(${lit(ADMIN)}, 'services', 0, '{}'::jsonb, '{}'::text[], ${lit(uuid())});`)
    check(`${role} cannot call website_save_draft directly`, refused.status !== 0 && /permission denied/.test(refused.err), refused.err)
  }
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const t = psql(`SET ROLE ${role};\nSELECT braunwork_private.website_validate_content('services', '{}'::jsonb);`)
    check(`the validator cannot be called by ${role}`, t.status !== 0 && /permission denied/.test(t.err), t.err)
  }

  // Services: without the descriptions (what an older website sends), then with.
  let services = getDocument('services').data
  check('services: the stored document has no descriptions of the further services', !('other_descriptions' in services.draft_content))
  const servicesPlain = { ...structuredClone(services.draft_content), intro: 'Rehearsal introduction without descriptions.' }
  saved = saveDraft(ADMIN, 'services', services.draft_revision, servicesPlain)
  check('services: a draft WITHOUT the descriptions is still saved', saved.ok && saved.data.draft_revision === services.draft_revision + 1, saved.message)
  const descriptions = ['Rehearsal: interior design, from plan to finish.', '', '“Quotes”, ñ and an apostrophe\'s place.', '', 'd'.repeat(300), '', '', 'Last place']
  const servicesWith = { ...servicesPlain, other_descriptions: descriptions }
  saved = saveDraft(ADMIN, 'services', services.draft_revision + 1, servicesWith)
  check('services: a draft WITH eight descriptions (four empty, one of 300 characters) is saved', saved.ok, saved.message)
  services = getDocument('services').data
  check('services: stored exactly as sent', same(services.draft_content, servicesWith))
  let history = call(`public.website_list_versions(${lit(ADMIN)}, 'services', 20, NULL)`)
  check('services: history names the descriptions as changed', history.ok && same(history.data[0].changed_fields, SERVICES_NEW), JSON.stringify(history.data?.[0]?.changed_fields))
  check('services: the public read still shows the published Services (no descriptions while they are a draft)', same(call('public.website_get_published()').data.services, published0.services))
  check('services: staff without website access cannot save', saveDraft(STAFF, 'services', services.draft_revision, servicesPlain).code === '42501')
  check('services: staff cannot open a preview to publish', call(`public.website_open_preview(${lit(STAFF)}, 'services', ${services.draft_revision}, ${lit(uuid())})`).code === '42501')
  refuses('1/1/1', 'a stored description of a further service as well')

  let published = publishDraft('services', services.draft_revision)
  check('services: admin previews and publishes; the public read carries the descriptions', published.ok && same(call('public.website_get_published()').data.services, servicesWith), published.message)
  saved = saveDraft(ADMIN, 'services', services.draft_revision, { ...servicesWith, other_descriptions: Array(8).fill('') })
  check('services: eight empty descriptions are saved', saved.ok, saved.message)
  saved = saveDraft(ADMIN, 'services', services.draft_revision + 1, { ...servicesWith, other_descriptions: Array(8).fill(WIDEST.repeat(300)) })
  check('services: eight descriptions of 300 four-byte characters each are refused only for the size of the whole (8192 bytes)', saved.code === '22023'
    && jsonbTextLength({ ...servicesWith, other_descriptions: Array(8).fill(WIDEST.repeat(300)) }) > SERVICES_LIMIT)
  services = getDocument('services').data
  const servicesRefusals = [
    ['seven descriptions', descriptions.slice(0, 7)],
    ['nine descriptions', [...descriptions, '']],
    ['no description at all (an empty list)', []],
    ['a description of 301 characters', ['d'.repeat(301), ...descriptions.slice(1)]],
    ['a description of 301 four-byte characters', [WIDEST.repeat(301), ...descriptions.slice(1)]],
    ['a description on two lines', ['a\nb', ...descriptions.slice(1)]],
    ['a description with a tab', ['a\tb', ...descriptions.slice(1)]],
    ['a description with a leading space', [' x', ...descriptions.slice(1)]],
    ['a description with a trailing space', ['x ', ...descriptions.slice(1)]],
    ['a description of one space', [' ', ...descriptions.slice(1)]],
    ['a description with markup', ['a <b> c', ...descriptions.slice(1)]],
    ['a description with a control character', ['a\u0001b', ...descriptions.slice(1)]],
    ['a description with a C1 control character', ['a\u0085b', ...descriptions.slice(1)]],
    ['a description that is a number', [7, ...descriptions.slice(1)]],
    ['a description that is null', [null, ...descriptions.slice(1)]],
    ['a description that is an object', [{ text: 'x' }, ...descriptions.slice(1)]],
    ['a description that is a list', [['x'], ...descriptions.slice(1)]],
    ['the descriptions as one text', 'Interior design'],
    ['the descriptions as null', null],
    ['the descriptions as an object', { 1: 'x' }],
    ['a picture list of Photos under Services', null, { materials_group_1: [] }],
    ['an unknown field (a second list of descriptions)', null, { other_descriptions_2: [] }],
  ]
  for (const [label, given, patch] of servicesRefusals) {
    check(`services refused: ${label}`, saveDraft(ADMIN, 'services', services.draft_revision, patch ? { ...servicesWith, ...patch } : { ...servicesWith, other_descriptions: given }).code === '22023')
  }

  // Photos: without the new lists, then with them and the longer lists of a service.
  photos = getDocument('photos').data
  check('photos: the stored document has none of the new lists', PHOTOS_NEW.every((f) => !(f in photos.draft_content)))
  const photosPlain = without(structuredClone(photos.draft_content), PHOTOS_NEW)
  photosPlain.services_more_1 = pictures(3, 'Rehearsal: a kitchen picture')
  for (const s of photosPlain.home_slides) s.alt = 'Rehearsal description W6'
  for (const name of Object.keys(FULLEST_EARLIER)) for (const s of photosPlain[name] ?? []) s.alt = ''
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, photosPlain)
  check('photos: a draft WITHOUT the new lists is still saved', saved.ok && saved.data.draft_revision === photos.draft_revision + 1, saved.message)
  const photosWith = { ...photosPlain, services_more_2: pictures(WIDE, 'Rehearsal: a closet picture'), materials_group_1: pictures(6, 'Rehearsal: a group of finishes'),
    materials_group_6: [spot(PHOTO[2])], services_other_more_1: pictures(5, 'Rehearsal: a further service'), services_other_more_8: [spot(PHOTO[1], '', 'left')] }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision + 1, photosWith)
  check(`photos: a draft WITH ${WIDE} further pictures of a service, 6 and 1 pictures of two groups and 5 and 1 further pictures of two further services is saved`, saved.ok, saved.message)
  photos = getDocument('photos').data
  check('photos: stored exactly as sent', same(photos.draft_content, photosWith))
  history = call(`public.website_list_versions(${lit(ADMIN)}, 'photos', 20, NULL)`)
  const changed = ['services_more_2', 'materials_group_1', 'materials_group_6', 'services_other_more_1', 'services_other_more_8']
  check('photos: history names exactly the five changed lists', history.ok && same([...history.data[0].changed_fields].sort(), [...changed].sort()), JSON.stringify(history.data?.[0]?.changed_fields))
  check('photos: the public read still shows the published photos (none of the new lists while they are a draft)',
    same(call('public.website_get_published()').data.photos, published0.photos))
  check('photos: staff without website access cannot save', saveDraft(STAFF, 'photos', photos.draft_revision, photosPlain).code === '42501')
  published = publishDraft('photos', photos.draft_revision)
  check('photos: admin previews and publishes; the public read carries the new lists', published.ok && same(call('public.website_get_published()').data.photos, photosWith), published.message)
  check('every document other than Services and Photos is unchanged on the public read', same({ ...call('public.website_get_published()').data, services: null, photos: null }, { ...published0, services: null, photos: null }))

  const photosFull = { ...photosWith, ...filled(FULLEST) }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, photosFull)
  check(`photos: every list at its most (${Object.values(FULLEST).reduce((a, b) => a + b, 0)} entries in the lists): saved (${jsonbTextLength(photosFull)} bytes)`, saved.ok, saved.message)
  photos = getDocument('photos').data
  check('photos: stored exactly as sent', same(photos.draft_content, photosFull))
  const photoRefusals = [
    [`${WIDE + 1} further pictures of a service`, { services_more_1: pictures(WIDE + 1) }],
    [`${WIDE + 1} further pictures of the sixth service`, { services_more_6: pictures(WIDE + 1) }],
    ['seven pictures of a material group', { materials_group_3: pictures(7) }],
    ['six further pictures of a further service', { services_other_more_4: pictures(6) }],
    ['a group picture with an unknown framing', { materials_group_1: [spot(PHOTO[0], '', 'middle')] }],
    ['a group picture with a description of 161 characters', { materials_group_1: [spot(PHOTO[0], 'd'.repeat(161))] }],
    ['a group picture with a description of 161 four-byte characters', { materials_group_1: [spot(PHOTO[0], WIDEST.repeat(161))] }],
    ['a group picture with markup in its description', { materials_group_1: [spot(PHOTO[0], 'a <i> b')] }],
    ['a group picture without its framing', { materials_group_1: [{ image: PHOTO[0], alt: '' }] }],
    ['a group picture with an extra key', { materials_group_1: [{ ...spot(PHOTO[0]), caption: 'x' }] }],
    ['a group picture that is only an ID', { materials_group_1: [PHOTO[0]] }],
    ['a group picture with an upper-case ID', { materials_group_1: [spot(PHOTO[0].toUpperCase())] }],
    ['a group picture that is a file name', { materials_group_1: [spot('group.jpg')] }],
    ['a video entry in place of a further picture', { services_other_more_1: [video(VIDEO[0])] }],
    ['the group pictures as one entry, not a list', { materials_group_1: spot(PHOTO[0]) }],
    ['the group pictures as null', { materials_group_1: null }],
    ['a further picture list as a text', { services_other_more_1: 'x' }],
    ['a seventh material group', { materials_group_7: [] }],
    ['a group numbered 0', { materials_group_0: [] }],
    ['a ninth further service', { services_other_more_9: [] }],
    ['a further service numbered 0', { services_other_more_0: [] }],
    ['a seventh service', { services_more_7: [] }],
    ['the descriptions of the further services under Photos', { other_descriptions: Array(8).fill('') }],
  ]
  for (const [label, patch] of photoRefusals) check(`photos refused: ${label}`, saveDraft(ADMIN, 'photos', photos.draft_revision, { ...photosFull, ...patch }).code === '22023')

  // Other documents are untouched by W6.
  check('a new field under another document is refused', ['home', 'about', 'materials', 'process', 'reviews'].every((key) => {
    const doc = getDocument(key).data
    return ALL_NEW.every((field) => saveDraft(ADMIN, key, doc.draft_revision, { ...doc.draft_content, [field]: [] }).code === '22023')
  }))

  // The size limits, to the byte, with the new fields in.
  const servicesAt = sized(servicesWith, 'services', SERVICES_LIMIT)
  const servicesOver = sized(servicesWith, 'services', SERVICES_LIMIT + 1)
  check(`services refused: a content of ${SERVICES_LIMIT + 1} bytes with eight descriptions (one byte above the unchanged limit)`, saveDraft(ADMIN, 'services', services.draft_revision, servicesOver).code === '22023')
  saved = saveDraft(ADMIN, 'services', services.draft_revision, servicesAt)
  check(`services: a content of exactly ${SERVICES_LIMIT} bytes with eight descriptions is saved; the database counts the same bytes`, saved.ok
    && Number(value("SELECT max(octet_length(v.content::text)) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'services'")) === SERVICES_LIMIT, saved.message)
  const photosAt = sized(photosFull, 'photos', PHOTOS_LIMIT)
  const photosOver = sized(photosFull, 'photos', PHOTOS_LIMIT + 1)
  check(`photos refused: a content of ${PHOTOS_LIMIT + 1} bytes with every list at its most (one byte above the new limit)`, saveDraft(ADMIN, 'photos', photos.draft_revision, photosOver).code === '22023')
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, photosAt)
  check(`photos: a content of exactly ${PHOTOS_LIMIT} bytes with every list at its most is saved; the database counts the same bytes`, saved.ok
    && Number(value("SELECT max(octet_length(v.content::text)) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'photos'")) === PHOTOS_LIMIT, saved.message)

  // History: the first version (without the descriptions), restore and discard.
  services = getDocument('services').data
  history = call(`public.website_list_versions(${lit(ADMIN)}, 'services', 50, NULL)`)
  const seed = history.data.at(-1)
  const restored = call(`public.website_restore_version(${lit(ADMIN)}, 'services', ${lit(seed.version_id)}, ${services.draft_revision}, ${lit(uuid())})`)
  check('services: the first version (without descriptions) can still be restored as the draft', restored.ok && !('other_descriptions' in getDocument('services').data.draft_content), restored.message)
  const discarded = call(`public.website_discard_draft(${lit(ADMIN)}, 'services', ${services.draft_revision + 1}, ${lit(uuid())})`)
  check('services: discard puts the draft back to the published Services (with the descriptions)', discarded.ok && same(getDocument('services').data.draft_content, servicesWith), discarded.message)
  // Leave Photos published with the new lists in a plain form.
  photos = getDocument('photos').data
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, photosWith)
  published = saved.ok ? publishDraft('photos', photos.draft_revision + 1) : saved
  check('photos: the plain content with the new lists is saved and published again', saved.ok && published.ok && same(call('public.website_get_published()').data.photos, photosWith), saved.message ?? published.message)

  const materialsNow = getDocument('materials').data
  saved = saveDraft(ADMIN, 'materials', materialsNow.draft_revision, { ...materialsNow.draft_content, intro: 'Rehearsal materials introduction.' })
  check('Materials still works: draft saved; an unknown field is refused', saved.ok
    && saveDraft(ADMIN, 'materials', materialsNow.draft_revision + 1, { ...materialsNow.draft_content, group_photos: [] }).code === '22023', saved.message)
  const contactNow = getDocument('contact').data
  saved = saveDraft(ADMIN, 'contact', contactNow.draft_revision, { ...contactNow.draft_content, location: 'Rehearsal Town, Laguna' })
  check('Contact still works: draft saved; a bad phone number is refused', saved.ok
    && saveDraft(ADMIN, 'contact', contactNow.draft_revision + 1, { ...contactNow.draft_content, phone_e164: '0905' }).code === '22023', saved.message)
  check('an unknown document is refused', saveDraft(ADMIN, 'blog', 0, {}).code === '22023')
  check('guards are on: a direct change of a stored version as postgres is refused', psql("UPDATE braunwork_private.website_document_versions SET content = content WHERE doc_key = 'services';").status !== 0)
  check('the field-name rule is on: no stored version names a new field outside its document', Number(value(`SELECT count(*) FROM braunwork_private.website_document_versions AS v
    WHERE (v.doc_key <> 'services' AND v.changed_fields && ${arr(SERVICES_NEW)})
       OR (v.doc_key <> 'photos' AND v.changed_fields && ${arr(PHOTOS_NEW)})`)) === 0)

  // ---- 6. The database rules against the JavaScript rules ----
  const cases = buildCases({ servicesWith, photosWith })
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
  check('today\'s rules in JavaScript give the same answers as the frozen W6 rules on every case', cases.every((c) => jsAccepts(c) === (validateWebsitePageContent(c.key, c.content) !== null)),
    cases.filter((c) => jsAccepts(c) !== (validateWebsitePageContent(c.key, c.content) !== null)).slice(0, 5).map((c) => c.label).join(' | '))
  // The W5 rules: content they accepted is still accepted; what needs W6 they refused.
  const w5Accepts = (c) => validateWebsitePageContent(c.key, c.content, W5_INPUTS.specs) !== null
  const w5Accepted = cases.filter(w5Accepts)
  const stillValid = w5Accepted.filter((c) => !db.get(cases.indexOf(c))?.accepts)
  check(`everything the W5 rules accepted is still accepted (${w5Accepted.length} of the cases)`, stillValid.length === 0, stillValid.slice(0, 5).map((c) => c.label).join(' | '))
  const needsW6 = (c) => ALL_NEW.some((f) => f in c.content)
    || (c.key === 'photos' && (SERVICE_LISTS.some((f) => Array.isArray(c.content[f]) && c.content[f].length > EARLIER_WIDE) || jsonbTextLength(c.content) > EARLIER_LIMIT))
  const needW6 = cases.filter((c, i) => db.get(i)?.accepts && needsW6(c))
  check(`the W5 rules refuse every accepted case that needs W6 (${needW6.length} cases: a new field, a longer list of a service or more than ${EARLIER_LIMIT} bytes)`,
    needW6.length >= 50 && needW6.every((c) => !w5Accepts(c)), needW6.filter(w5Accepts).slice(0, 5).map((c) => c.label).join(' | '))
  check('the W5 rules and W6 agree on every case that does not need W6', cases.every((c, i) => needsW6(c) || w5Accepts(c) === db.get(i)?.accepts),
    cases.filter((c, i) => !needsW6(c) && w5Accepts(c) !== db.get(i)?.accepts).slice(0, 5).map((c) => c.label).join(' | '))
  // The size limits to the byte, and the sizes as the database counts them.
  const sizeCases = cases.map((c, i) => ({ ...c, i })).filter((c) => c.bytes !== undefined)
  check(`sizes: the database counts exactly the bytes JavaScript counts (${sizeCases.length} contents)`, sizeCases.length >= 14 && sizeCases.every((c) => db.get(c.i)?.bytes === c.bytes && jsonbTextLength(c.content) === c.bytes),
    sizeCases.filter((c) => db.get(c.i)?.bytes !== c.bytes).map((c) => `${c.label}: ${db.get(c.i)?.bytes}`).join(' | '))
  const limitOf = (key) => websitePageSpecs[key].maxBytes
  check(`sizes: Services up to ${SERVICES_LIMIT} bytes accepted and from ${SERVICES_LIMIT + 1} refused; Photos up to ${PHOTOS_LIMIT} and from ${PHOTOS_LIMIT + 1}`,
    sizeCases.every((c) => db.get(c.i)?.accepts === (c.bytes <= limitOf(c.key)))
      && ['services', 'photos'].every((key) => sizeCases.some((c) => c.key === key && c.bytes === limitOf(key)) && sizeCases.some((c) => c.key === key && c.bytes === limitOf(key) + 1)))

  // ---- 7. The rollback still refuses, with exact counts ----
  const schema2 = schemaExport()
  const data2 = dataFingerprint()
  check('schema did not change while W6 was used', schema2 === schema1)
  const counts = rollbackCounts()
  const [n, room, big] = counts.split('/').map(Number)
  r = psql(rollback)
  check(`rollback with everything used: refused (${n} versions use a new field, ${room} hold a longer list, ${big} are above the earlier limit), nothing changed`,
    r.status !== 0 && r.err.includes(refusalText(counts)) && n >= 6 && room >= 3 && big >= 2
      && schemaExport() === schema2 && dataFingerprint() === data2 && roleFingerprint() === roles0 && functionRights() === rights0, `${counts} :: ${r.err}`)
  r = psql(dryRun(rollback))
  check('rollback dry run with everything used: refused the same way', r.status !== 0 && r.err.includes(refusalText(counts)) && dataFingerprint() === data2, r.err)

  return { schemaBefore: sha256(schema0), schemaAfter: sha256(schema1), removed: diff.removed.length, added: diff.added.length }
}

// Valid Services and Photos documents and many single faults in the new
// fields, with and without them, and contents around the size limits.
// Texts never hold a NUL or a lone surrogate (the backend refuses those
// before the database is asked).
function buildCases({ servicesWith, photosWith }) {
  const cases = []
  const add = (label, key, content, bytes) => cases.push({ label, key, content, ...(bytes === undefined ? {} : { bytes }) })
  const texts = ['', ' ', 'x', ' x', 'x ', 'x\n', 'a\nb', 'a\tb', 'a<b', 'a>b', 'a\u007fb', 'a\u0085b', 'ñ', '\u{1F60D}', 'a\\b', 'a"b', "a'b", 'a\u0001b', '&amp;', '$$', '%s', '1', 'valle-verde', '../x']
  const ids = ['', PHOTO[0], VIDEO[0], PHOTO[0].toUpperCase(), `${PHOTO[0]}\n`, ` ${PHOTO[0]}`, PHOTO[0].slice(1), `${PHOTO[0]}0`, PHOTO[0].replaceAll('-', ''), 'x', 'photo.jpg', 'clip.mp4', '../../x',
    'https://example.com/a.jpg', true, [PHOTO[0]], { id: PHOTO[0] }]
  const validValue = (field) => (field === 'other_descriptions' ? ['A further service.', '', '', '', '', '', '', ''] : [spot(PHOTO[0], 'A')])
  // Every document as W2 seeded it: valid, and refused with an extra field;
  // each new field is valid in its own document only.
  for (const key of W2_INPUTS.pageKeys) {
    add(`${key}: as seeded`, key, W2_INPUTS.seed[key])
    add(`${key}: extra field`, key, { ...W2_INPUTS.seed[key], extra: 'x' })
    for (const field of ALL_NEW) add(`${key}: with ${field}`, key, { ...W2_INPUTS.seed[key], [field]: validValue(field) })
  }
  // Generic faults of a list of entries, and of one entry's fields.
  const listFaults = (prefix, key, bases, field, rule, item, filler) => {
    const [, minItems, maxItems, sub] = rule
    const set = (label, v) => { for (const [name, base] of bases) add(`${prefix}.${field} (${name}): ${label}`, key, { ...structuredClone(base), [field]: v }) }
    set('null', null); set('number', 5); set('true', true); set('object', {}); set('array of number', [1]); set('text', 'x'); set('list in a list', [[]])
    for (const count of [minItems - 1, minItems, minItems + 1, maxItems - 1, maxItems, maxItems + 1]) if (count >= 0) set(`${count} entries`, Array.from({ length: count }, () => structuredClone(item)))
    const first = (label, v) => set(`entry ${label}`, [v, ...Array.from({ length: Math.max(minItems, 2) - 1 }, filler)].slice(0, Math.max(1, Math.min(maxItems, 2))))
    first('is a string', 'x'); first('is null', null); first('is a list', [item]); first('is empty', {}); first('has an extra field', { ...item, extra: 'x' })
    for (const subField of Object.keys(sub)) first(`misses ${subField}`, without(item, [subField]))
    for (const [subField, subRule] of Object.entries(sub)) {
      first(`${subField} null`, { ...item, [subField]: null }); first(`${subField} number`, { ...item, [subField]: 5 })
      if (subRule[0] === 's') {
        for (const t of texts) first(`${subField} ${JSON.stringify(t)}`, { ...item, [subField]: t })
        for (const len of [subRule[1], subRule[2], subRule[2] + 1]) first(`${subField} length ${len}`, { ...item, [subField]: 'y'.repeat(len) })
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
  // Faults of a list of texts.
  const textListFaults = (prefix, key, bases, field, rule) => {
    const [, minItems, , , maxChars] = rule
    const set = (label, v) => { for (const [name, base] of bases) add(`${prefix}.${field} (${name}): ${label}`, key, { ...structuredClone(base), [field]: v }) }
    set('null', null); set('number', 5); set('true', true); set('object', {}); set('text', 'x'); set('list in a list', [[]])
    for (const count of [0, minItems - 1, minItems, minItems + 1]) if (count >= 0) set(`${count} empty items`, Array(count).fill(''))
    const first = (label, v) => set(`item ${label}`, [v, ...Array(minItems - 1).fill('')])
    for (const t of texts) first(JSON.stringify(t), t)
    for (const len of [1, maxChars, maxChars + 1]) first(`length ${len}`, 'y'.repeat(len))
    first(`${maxChars} wide characters`, WIDEST.repeat(maxChars))
    first(`${maxChars + 1} wide characters`, WIDEST.repeat(maxChars + 1))
    first('null', null); first('number', 5); first('true', true); first('object', {}); first('list', ['x'])
    set('every item filled', Array(minItems).fill('A further service, described.'))
    set('the last item filled', [...Array(minItems - 1).fill(''), 'The last one.'])
  }

  // Services.
  const servicesBare = structuredClone(W2_INPUTS.seed.services)
  const servicesFull = { ...servicesBare, other_descriptions: ['One.', '', 'Three.', '', '', '', '', 'Eight.'] }
  add('services: eight descriptions', 'services', servicesFull)
  add('services: eight empty descriptions', 'services', { ...servicesBare, other_descriptions: Array(8).fill('') })
  add('services: the published content of this rehearsal', 'services', servicesWith)
  add('services: the published content without the descriptions', 'services', without(servicesWith, SERVICES_NEW))
  textListFaults('services', 'services', [['bare', servicesBare], ['with all', servicesFull]], 'other_descriptions', websitePageSpecs.services.fields.other_descriptions)
  for (const field of ['other_description', 'other_descriptions_2', 'descriptions', ...PHOTOS_NEW.slice(0, 2)]) add(`services: unknown field ${field}`, 'services', { ...servicesFull, [field]: [] })

  // Photos.
  const photosBare = structuredClone(W2_INPUTS.seed.photos)
  const photosAll = { ...photosBare, services_more_1: pictures(WIDE, 'A further picture'), materials_group_1: pictures(3, 'A group'), materials_group_6: [spot(PHOTO[2])],
    services_other_more_1: pictures(2, 'A further service'), services_other_more_8: [spot(PHOTO[1], '', 'left')], about_team_more: [spot(PHOTO[1], 'The team', 'top')],
    process_video: [video(VIDEO[0], 'Process', 'On site')] }
  add('photos: every kind of new list', 'photos', photosAll)
  add('photos: every new list empty', 'photos', { ...photosAll, ...Object.fromEntries(PHOTOS_NEW.map((f) => [f, []])) })
  add('photos: without the W6 lists', 'photos', without(photosAll, PHOTOS_NEW))
  add(`photos: without the W6 lists, ${EARLIER_WIDE} pictures of a service`, 'photos', { ...without(photosAll, PHOTOS_NEW), services_more_1: pictures(EARLIER_WIDE) })
  add('photos: the published content of this rehearsal', 'photos', photosWith)
  add('photos: the published content without the W6 lists', 'photos', without(photosWith, PHOTOS_NEW))
  add('photos: as seeded, with only a group list', 'photos', { ...photosBare, materials_group_4: pictures(6) })
  add('photos: as seeded, with only a further list', 'photos', { ...photosBare, services_other_more_5: pictures(5) })
  add('photos: the same picture in a group and as a further picture', 'photos', { ...photosAll, materials_group_2: [spot(PHOTO[0])], services_other_more_2: [spot(PHOTO[0])] })
  for (const field of PHOTOS_NEW) {
    add(`photos: without ${field} only`, 'photos', without({ ...photosAll, [field]: [] }, [field]))
    add(`photos: with ${field} only, full`, 'photos', { ...photosBare, [field]: pictures(photoRule(field)[2]) })
    add(`photos: with ${field} only, one too many`, 'photos', { ...photosBare, [field]: pictures(photoRule(field)[2] + 1) })
  }
  for (const field of SERVICE_LISTS) {
    for (const count of [EARLIER_WIDE, EARLIER_WIDE + 1, WIDE - 1, WIDE, WIDE + 1]) add(`photos: ${field} with ${count} pictures`, 'photos', { ...photosBare, [field]: pictures(count) })
  }
  const bases = [['bare', photosBare], ['with all', photosAll]]
  listFaults('photos', 'photos', bases, 'materials_group_1', photoRule('materials_group_1'), spot(PHOTO[0], 'A', 'left'), unused)
  listFaults('photos', 'photos', bases, 'services_other_more_8', photoRule('services_other_more_8'), spot(PHOTO[0], 'A', 'right'), unused)
  listFaults('photos', 'photos', bases, 'services_more_3', photoRule('services_more_3'), spot(PHOTO[0], 'A', 'bottom'), unused)
  add('photos: a video entry in a group list', 'photos', { ...photosAll, materials_group_1: [video(VIDEO[0])] })
  for (const field of [...SERVICES_NEW, 'materials_group_7', 'materials_group_0', 'materials_group', 'services_other_more_9', 'services_other_more_0', 'services_more_7', 'services_other_more']) {
    add(`photos: unknown field ${field}`, 'photos', { ...photosAll, [field]: [] })
  }
  for (const field of ['materials_group_1', 'group_photos']) add(`materials: field ${field}`, 'materials', { ...W2_INPUTS.seed.materials, [field]: [] })

  // Around the size limits, to the byte.
  for (const bytes of [4000, SERVICES_LIMIT - 1, SERVICES_LIMIT, SERVICES_LIMIT + 1, 9000]) add(`services size: exactly ${bytes} bytes, eight descriptions`, 'services', sized(servicesFull, 'services', bytes), bytes)
  add(`services size: exactly ${SERVICES_LIMIT + 1} bytes, no descriptions`, 'services', sized(servicesBare, 'services', SERVICES_LIMIT + 1), SERVICES_LIMIT + 1)
  const photosEarlier = { ...without(photosAll, PHOTOS_NEW), ...filled(FULLEST_EARLIER) }
  for (const bytes of [EARLIER_LIMIT - 1, EARLIER_LIMIT, EARLIER_LIMIT + 1]) add(`photos size: exactly ${bytes} bytes, every list as W5 allows it`, 'photos', sized(photosEarlier, 'photos', bytes), bytes)
  const photosLarge = { ...photosAll, ...filled(FULLEST) }
  for (const bytes of [EARLIER_LIMIT + 1, 50000, PHOTOS_LIMIT - 2, PHOTOS_LIMIT - 1, PHOTOS_LIMIT, PHOTOS_LIMIT + 1, PHOTOS_LIMIT + 2, 70000]) add(`photos size: exactly ${bytes} bytes, every list at its most`, 'photos', sized(photosLarge, 'photos', bytes), bytes)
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
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before W6 ${summary.schemaBefore.slice(0, 12)}, after W6 ${summary.schemaAfter.slice(0, 12)} (${summary.removed} lines replaced by ${summary.added})` : ''}`)
process.exitCode = failed.length ? 1 : 0
