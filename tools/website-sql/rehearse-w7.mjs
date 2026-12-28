// Rehearses the W7 migration and its rollback in a THROWAWAY container.
//
//   node tools/website-sql/rehearse-w7.mjs
//
// Needs the running container bw-rehearsal-db (the pinned PostgreSQL image
// on an internal Docker network, no published port) with W6 applied and W7
// not. The documented way to get there: setup-rehearsal.sh, optionally
// prior-use.mjs, tools/projects-sql/auth-uid.sql as supabase_admin, then the
// shared-stage runner with --rehearsal --from=P8 up to P35 (the project
// order), stopped before P36; or the runner through P37 followed by the W7
// rollback in the throwaway container (possible while no stored version
// uses the new field). This file refuses any other container and never
// opens a network connection: every statement goes through
// `docker exec bw-rehearsal-db psql`. Never the local Supabase stack, never
// the shared database.
//
// Steps: W7 dry run (nothing may change) -> W7 (no stored row changes; the
// schema differs only in the rule about field names and two functions) ->
// W7 a second time is refused -> rollback dry run -> rollback (schema and
// data equal the state before W7) -> the rollback a second time is refused
// -> W7 again -> checks as service_role (Photos without the new field still
// saves; the video reviews of the Reviews section are saved, previewed and
// published; refusals; permissions; the unchanged size limit, to the byte)
// -> the rollback's one reason to refuse (a stored version that uses the
// new field) -> the database rules against the JavaScript rules on
// generated cases -> the rollback still refuses, with the exact count, and
// changes nothing. Leaves W7 applied.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { jsonbTextLength, validateWebsitePageContent, websitePageSpecs as liveSpecs } from '../../shared/websiteContentSpec.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'
import { W6_INPUTS } from './build-w6.mjs'
import { W7_FILE, W7_INPUTS, W7_ROLLBACK_FILE, addedFields, build, functionTextMd5 } from './build-w7.mjs'

// W7 as generated: its documents and rules (frozen in w7-inputs.json).
const websitePageKeys = W7_INPUTS.pageKeys
const websitePageSpecs = W7_INPUTS.specs

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'
const PHOTO = ['3a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', '4b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e', '5c3d4e5f-6a7b-4c8d-ae9f-1a2b3c4d5e6f']
const VIDEO = ['6d4e5f6a-7b8c-4d9e-8f0a-2b3c4d5e6f7a', '7e5f6a7b-8c9d-4e0f-9a1b-3c4d5e6f7a8b']
const PHOTOS_NEW = addedFields.photos
const FIELD = 'reviews_videos'
const RULE = websitePageSpecs.photos.fields[FIELD]
const MOST = RULE[2]
const PHOTOS_LIMIT = websitePageSpecs.photos.maxBytes
// The newest field W6 added: there on a database with W6.
const LAST_OF_W6 = W6_INPUTS.specs.photos.optional.at(-1)
// The lists of photo spots Photos already had (W4 to W6).
const EARLIER_LISTS = W6_INPUTS.specs.photos.optional.filter((name) => W6_INPUTS.specs.photos.fields[name][0] === 'o' && !['home_video', 'process_video'].includes(name))
// 3 lists of field names in the rule for the Photos document, the
// validator's rules line, the field list of Photos in website_save_draft.
const EXPECTED_LINES = 3 + 1 + 1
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
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=w7rehearsal'])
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
// The text of every function except the two W7 replaces.
const otherFunctionText = () => value(`SELECT md5(string_agg(p.oid::regprocedure || '|' || md5(p.prosrc), E'\\n' ORDER BY p.oid::regprocedure::text))
  FROM pg_proc AS p WHERE p.pronamespace IN ('public'::regnamespace, 'braunwork_private'::regnamespace)
   AND p.oid NOT IN ('braunwork_private.website_validate_content(text, jsonb)'::regprocedure, 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'::regprocedure)`)
// md5 of the text of the two functions W7 replaces, as the catalog holds it.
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
// The rollback's own count, asked the same way it asks it.
const arr = (names) => `ARRAY[${names.map(lit).join(', ')}]::text[]`
const uses = (doc, names) => `(v.doc_key = ${lit(doc)} AND (v.content ?| ${names} OR v.changed_fields && ${names} OR v.unconfirmed_fields && ${names} OR v.confirmed_fields && ${names}))`
const rollbackCount = () => value(`SELECT count(*) FROM braunwork_private.website_document_versions AS v WHERE ${uses('photos', arr(PHOTOS_NEW))}`)
const refusalText = (n) => `W7 rollback refused: ${n} stored version(s) use the new field. Nothing was changed.`

// ---- Contents for the checks ----

const spot = (image, alt = '', focus = 'center') => ({ image, alt, focus })
const unused = () => spot('')
const video = (id, alt = '', caption = '') => ({ video: id, alt, caption })
const review = (id, name = 'A sample client', detail = '', quote = '') => ({ video: id, name, detail, quote })
const photoRule = (name) => websitePageSpecs.photos.fields[name]
const pictures = (n, alt = '') => Array.from({ length: n }, (_, i) => spot(PHOTO[i % PHOTO.length], alt, i % 2 ? 'top' : 'center'))
const reviews = (n, name = 'A sample client') => Array.from({ length: n }, (_, i) => review(VIDEO[i % VIDEO.length], name, i % 2 ? 'A sample project' : '', i % 3 ? '' : 'A sample line said in the video.'))
// Every list of photo spots at its most, and six video reviews.
const FULLEST = { ...Object.fromEntries(EARLIER_LISTS.map((name) => [name, pictures(photoRule(name)[2])])), [FIELD]: reviews(MOST) }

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
  for (const file of [W7_FILE, W7_ROLLBACK_FILE]) {
    if (fs.readFileSync(path.join(REPO, file), 'utf8').replaceAll('\r\n', '\n') !== files[file]) throw new Error(`${file} is not the generated file`)
  }
  const w7 = files[W7_FILE]
  const rollback = files[W7_ROLLBACK_FILE]
  check('the rules W7 embeds are today\'s rules, field by field and limit by limit', websitePageKeys.every((key) => {
    const live = liveSpecs[key]
    return live.maxBytes === websitePageSpecs[key].maxBytes && same(live.fields, websitePageSpecs[key].fields) && same(live.optional ?? [], websitePageSpecs[key].optional)
  }) && same(Object.keys(liveSpecs), websitePageKeys))
  check(`W7 adds ${FIELD} to Photos (up to ${MOST} entries: a video, a name, a detail, a quote) and nothing else: every other rule and every size limit as in W6`,
    same(addedFields, { photos: [FIELD] }) && same(RULE, ['o', 0, 6, { video: ['i'], name: ['s', 1, 80], detail: ['s', 0, 80], quote: ['s', 0, 240] }])
      && websitePageKeys.every((key) => websitePageSpecs[key].maxBytes === W6_INPUTS.specs[key].maxBytes
        && same(without(websitePageSpecs[key].fields, key === 'photos' ? PHOTOS_NEW : []), W6_INPUTS.specs[key].fields))
      && same(websitePageSpecs.photos.optional, [...W6_INPUTS.specs.photos.optional, FIELD]))

  const like = (field) => `(SELECT pg_get_constraintdef(c.oid) LIKE '%''${field}''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text`
  const start = value(`SELECT ${[LAST_OF_W6, ...PHOTOS_NEW].map(like).join(" || '/' || ")}`)
  if (start !== ['true', ...PHOTOS_NEW.map(() => 'false')].join('/')) throw new Error(`the container must have W6 and not W7 (found ${start})`)
  check('starting point: the two functions carry the generated W6 text', twoFunctionsAre('w6'))

  const schema0 = schemaExport()
  const data0 = dataFingerprint()
  const roles0 = roleFingerprint()
  const rights0 = functionRights()
  const others0 = otherFunctionText()
  const versions0 = Number(value('SELECT count(*) FROM braunwork_private.website_document_versions'))
  const published0 = call('public.website_get_published()').data
  const list0 = call(`public.website_admin_list_documents(${lit(ADMIN)})`).data
  check(`starting point: a database with website history (${versions0} stored versions), none of them using the new field`, versions0 > 9 && rollbackCount() === '0', rollbackCount())
  const unchangedOutside = () => dataFingerprint() === data0 && roleFingerprint() === roles0 && functionRights() === rights0 && otherFunctionText() === others0

  // ---- 1. Dry run ----
  let r = psql(dryRun(w7))
  check('W7 dry run: exit 0', r.status === 0, r.err)
  check('W7 dry run: schema, every stored row, role memberships and function rights unchanged', schemaExport() === schema0 && unchangedOutside() && twoFunctionsAre('w6'))

  // ---- 2. Apply ----
  r = psql(w7)
  check('W7: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  check('W7: no stored row changed in any table; role memberships, schema grants, owner and grants of every function, and the text of every other function unchanged', unchangedOutside())
  check('W7: the two functions carry the generated W7 text', twoFunctionsAre('w7'))
  const diff = lineDiff(schema0, schema1)
  const named = new RegExp(PHOTOS_NEW.map((n) => `'${n}'`).join('|'))
  const rules = /^ {2}c_pages CONSTANT jsonb := /
  check(`W7: the schema export differs in ${diff.removed.length} removed and ${diff.added.length} added lines (expected ${EXPECTED_LINES} each), all in the rule about field names and the two functions`,
    diff.removed.length === EXPECTED_LINES && diff.added.length === EXPECTED_LINES
      && diff.added.every((l) => named.test(l) || rules.test(l)) && diff.added.filter((l) => rules.test(l)).length === 1
      && diff.removed.every((l) => !named.test(l) && (/'photos'/.test(l) || rules.test(l))),
    JSON.stringify({ removed: diff.removed.map((l) => l.slice(0, 80)), added: diff.added.map((l) => l.slice(0, 80)) }))
  check('W7: each added line is its removed line with the one new name (or the new rule) put in',
    diff.added.every((l) => (rules.test(l)
      ? diff.removed.some((old) => rules.test(old) && !old.includes('"reviews_videos"')) && l.includes('"reviews_videos"')
      : diff.removed.includes(l.replace(/,\s*'reviews_videos'(::text)?/, '')))),
    JSON.stringify(diff.added.map((l) => l.slice(-160))))
  check('W7: the public read and the admin list are exactly as before', same(call('public.website_get_published()').data, published0)
    && same(call(`public.website_admin_list_documents(${lit(ADMIN)})`).data, list0))
  r = psql(w7)
  check('W7 a second time: refused by its preflight, nothing changed', r.status !== 0 && /W7 preflight failed: W7 is already applied/.test(r.err) && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 3. Rollback while nothing uses the new field ----
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before W7, byte for byte; no stored row changed; the W6 text is back', schemaExport() === schema0 && unchangedOutside() && twoFunctionsAre('w6'))
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /W7 rollback preflight failed: W7 is not applied/.test(r.err), r.err)
  const photosW6 = getDocument('photos').data
  check('after the rollback the video reviews are refused again (a list with one, and an empty list)',
    saveDraft(ADMIN, 'photos', photosW6.draft_revision, { ...photosW6.draft_content, [FIELD]: [review(VIDEO[0])] }).code === '22023'
      && saveDraft(ADMIN, 'photos', photosW6.draft_revision, { ...photosW6.draft_content, [FIELD]: [] }).code === '22023')
  r = psql(w7)
  check('W7 again after the rollback: exit 0, the schema equals the schema after the first W7', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 4. As the backend (service_role) ----
  for (const role of ['anon', 'authenticated']) {
    const refused = psql(`SET ROLE ${role};\nSELECT public.website_save_draft(${lit(ADMIN)}, 'photos', 0, '{}'::jsonb, '{}'::text[], ${lit(uuid())});`)
    check(`${role} cannot call website_save_draft directly`, refused.status !== 0 && /permission denied/.test(refused.err), refused.err)
  }
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const t = psql(`SET ROLE ${role};\nSELECT braunwork_private.website_validate_content('photos', '{}'::jsonb);`)
    check(`the validator cannot be called by ${role}`, t.status !== 0 && /permission denied/.test(t.err), t.err)
  }

  // Photos: without the video reviews (what an older website sends), then with.
  let photos = getDocument('photos').data
  check('photos: the stored document has no video reviews', !(FIELD in photos.draft_content))
  const photosPlain = without(structuredClone(photos.draft_content), PHOTOS_NEW)
  for (const s of photosPlain.home_slides) s.alt = 'Rehearsal description W7'
  let saved = saveDraft(ADMIN, 'photos', photos.draft_revision, photosPlain)
  check('photos: a draft WITHOUT the video reviews is still saved', saved.ok && saved.data.draft_revision === photos.draft_revision + 1, saved.message)

  // The rollback's one reason to refuse: an empty list is already a use.
  const refuses = (count, label) => {
    const dataNow = dataFingerprint()
    const out = psql(rollback)
    check(`rollback with ${label}: refused with the count ${count}, nothing changed`, rollbackCount() === String(count) && out.status !== 0
      && out.err.includes(refusalText(count)) && schemaExport() === schema1 && dataFingerprint() === dataNow && twoFunctionsAre('w7'), `${rollbackCount()} :: ${out.err}`)
  }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision + 1, { ...photosPlain, [FIELD]: [] })
  check('photos: a draft with an EMPTY list of video reviews is saved', saved.ok, saved.message)
  refuses(1, 'one stored version that holds an empty list of video reviews')

  const twoReviews = [
    review(VIDEO[0], 'A sample client', 'A sample kitchen, “quotes”, ñ', 'It turned out the way we pictured it, and an apostrophe\'s place.'),
    review(VIDEO[1], 'N'.repeat(80), 'D'.repeat(80), 'Q'.repeat(240)),
  ]
  const photosWith = { ...photosPlain, [FIELD]: twoReviews }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision + 2, photosWith)
  check('photos: a draft WITH two video reviews (one with every text at its longest) is saved', saved.ok, saved.message)
  photos = getDocument('photos').data
  check('photos: stored exactly as sent', same(photos.draft_content, photosWith))
  let history = call(`public.website_list_versions(${lit(ADMIN)}, 'photos', 20, NULL)`)
  check('photos: history names the video reviews as changed, and nothing else', history.ok && same(history.data[0].changed_fields, PHOTOS_NEW), JSON.stringify(history.data?.[0]?.changed_fields))
  check('photos: the public read still shows the published photos (no video reviews while they are a draft)', same(call('public.website_get_published()').data.photos, published0.photos))
  check('photos: staff without website access cannot save', saveDraft(STAFF, 'photos', photos.draft_revision, photosPlain).code === '42501')
  check('photos: staff cannot open a preview to publish', call(`public.website_open_preview(${lit(STAFF)}, 'photos', ${photos.draft_revision}, ${lit(uuid())})`).code === '42501')
  check('photos: a save from an outdated page is refused as changed meanwhile', saveDraft(ADMIN, 'photos', photos.draft_revision - 1, photosPlain).code === 'BW409')
  refuses(2, 'a stored version with two video reviews as well')

  let published = publishDraft('photos', photos.draft_revision)
  check('photos: admin previews and publishes; the public read carries the video reviews', published.ok && same(call('public.website_get_published()').data.photos, photosWith), published.message)
  check('every document other than Photos is unchanged on the public read', same({ ...call('public.website_get_published()').data, photos: null }, { ...published0, photos: null }))

  const accepted = [
    ['no video review (an empty list)', []],
    ['one with a name only (no detail, no quote)', [review(VIDEO[0], 'A sample client')]],
    ['one without its video yet (a name only)', [review('', 'A sample client')]],
    [`${MOST} video reviews`, reviews(MOST)],
    ['the same video twice', [review(VIDEO[0], 'One'), review(VIDEO[0], 'Two')]],
    ['a name of 80 four-byte characters, a detail of 80 and a quote of 240', [review(VIDEO[0], WIDEST.repeat(80), WIDEST.repeat(80), WIDEST.repeat(240))]],
  ]
  let revision = photos.draft_revision
  for (const [label, given] of accepted) {
    const content = { ...photosWith, [FIELD]: given }
    saved = saveDraft(ADMIN, 'photos', revision, content)
    check(`photos saved: ${label}; stored exactly as sent`, saved.ok && same(getDocument('photos').data.draft_content, content), saved.message)
    if (saved.ok) revision = saved.data.draft_revision
  }
  const one = review(VIDEO[0], 'A sample client', 'A sample project', 'A sample line.')
  const photoRefusals = [
    [`${MOST + 1} video reviews`, reviews(MOST + 1)],
    ['a review without a name', [{ ...one, name: '' }]],
    ['a name of 81 characters', [{ ...one, name: 'n'.repeat(81) }]],
    ['a name of 81 four-byte characters', [{ ...one, name: WIDEST.repeat(81) }]],
    ['a detail of 81 characters', [{ ...one, detail: 'd'.repeat(81) }]],
    ['a quote of 241 characters', [{ ...one, quote: 'q'.repeat(241) }]],
    ['a quote of 241 four-byte characters', [{ ...one, quote: WIDEST.repeat(241) }]],
    ['a quote on two lines', [{ ...one, quote: 'a\nb' }]],
    ['a quote with a tab', [{ ...one, quote: 'a\tb' }]],
    ['a name with a leading space', [{ ...one, name: ' x' }]],
    ['a name with a trailing space', [{ ...one, name: 'x ' }]],
    ['a name of one space', [{ ...one, name: ' ' }]],
    ['a name with markup', [{ ...one, name: 'a <b> c' }]],
    ['a quote with markup', [{ ...one, quote: '<i>good</i>' }]],
    ['a detail with a control character', [{ ...one, detail: 'a\u0001b' }]],
    ['a detail with a C1 control character', [{ ...one, detail: 'a\u0085b' }]],
    ['a name that is a number', [{ ...one, name: 7 }]],
    ['a quote that is null', [{ ...one, quote: null }]],
    ['a video that is a file name', [{ ...one, video: 'review.mp4' }]],
    ['a video with an upper-case ID', [{ ...one, video: VIDEO[0].toUpperCase() }]],
    ['a video that is a web address', [{ ...one, video: 'https://example.com/review.mp4' }]],
    ['a video that is null', [{ ...one, video: null }]],
    ['a review without its video key', [without(one, ['video'])]],
    ['a review without its quote key', [without(one, ['quote'])]],
    ['a review with an extra key', [{ ...one, caption: 'x' }]],
    ['a review with a rating', [{ ...one, stars: 5 }]],
    ['a background video entry (video, alt, caption) in place of a review', [video(VIDEO[0], 'A', 'B')]],
    ['a photo spot in place of a review', [spot(PHOTO[0])]],
    ['a review that is only an ID', [VIDEO[0]]],
    ['a review that is null', [null]],
    ['a review that is a list', [[one]]],
    ['the video reviews as one entry, not a list', one],
    ['the video reviews as null', null],
    ['the video reviews as a text', 'x'],
  ]
  for (const [label, given] of photoRefusals) check(`photos refused: ${label}`, saveDraft(ADMIN, 'photos', revision, { ...photosWith, [FIELD]: given }).code === '22023')
  for (const field of ['reviews_videos_2', 'review_videos', 'reviews_video', 'videos', 'reviews_photos']) {
    check(`photos refused: an unknown field ${field}`, saveDraft(ADMIN, 'photos', revision, { ...photosWith, [field]: [] }).code === '22023')
  }

  // Other documents are untouched by W7 (the Reviews text among them).
  check('the video reviews under another document are refused (Reviews, Home, About, Services, Materials, Process)', ['reviews', 'home', 'about', 'services', 'materials', 'process'].every((key) => {
    const doc = getDocument(key).data
    return saveDraft(ADMIN, key, doc.draft_revision, { ...doc.draft_content, [FIELD]: [] }).code === '22023'
      && saveDraft(ADMIN, key, doc.draft_revision, { ...doc.draft_content, [FIELD]: [one] }).code === '22023'
  }))
  const reviewsNow = getDocument('reviews').data
  saved = saveDraft(ADMIN, 'reviews', reviewsNow.draft_revision, { ...reviewsNow.draft_content, heading: 'Rehearsal reviews heading W7' })
  check('Reviews (the written reviews) still works: draft saved; an unknown field is refused', saved.ok
    && saveDraft(ADMIN, 'reviews', reviewsNow.draft_revision + 1, { ...reviewsNow.draft_content, videos: [] }).code === '22023', saved.message)

  // The size limit (unchanged), to the byte, with six video reviews in.
  const photosFull = { ...photosWith, ...structuredClone(FULLEST) }
  saved = saveDraft(ADMIN, 'photos', revision, photosFull)
  check(`photos: every list at its most and ${MOST} video reviews: saved (${jsonbTextLength(photosFull)} bytes)`, saved.ok && same(getDocument('photos').data.draft_content, photosFull), saved.message)
  if (saved.ok) revision = saved.data.draft_revision
  const photosAt = sized(photosFull, 'photos', PHOTOS_LIMIT)
  const photosOver = sized(photosFull, 'photos', PHOTOS_LIMIT + 1)
  check(`photos refused: a content of ${PHOTOS_LIMIT + 1} bytes with every list at its most (one byte above the unchanged limit)`, saveDraft(ADMIN, 'photos', revision, photosOver).code === '22023')
  saved = saveDraft(ADMIN, 'photos', revision, photosAt)
  check(`photos: a content of exactly ${PHOTOS_LIMIT} bytes with every list at its most is saved; the database counts the same bytes`, saved.ok
    && Number(value("SELECT max(octet_length(v.content::text)) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'photos'")) === PHOTOS_LIMIT, saved.message)

  // History: the first version (without the video reviews), restore and discard.
  photos = getDocument('photos').data
  history = call(`public.website_list_versions(${lit(ADMIN)}, 'photos', 50, NULL)`)
  const seed = history.data.at(-1)
  const restored = call(`public.website_restore_version(${lit(ADMIN)}, 'photos', ${lit(seed.version_id)}, ${photos.draft_revision}, ${lit(uuid())})`)
  check('photos: the oldest listed version (without video reviews) can still be restored as the draft', restored.ok && !(FIELD in getDocument('photos').data.draft_content), restored.message)
  const discarded = call(`public.website_discard_draft(${lit(ADMIN)}, 'photos', ${photos.draft_revision + 1}, ${lit(uuid())})`)
  check('photos: discard puts the draft back to the published Photos (with the two video reviews)', discarded.ok && same(getDocument('photos').data.draft_content, photosWith), discarded.message)

  const contactNow = getDocument('contact').data
  saved = saveDraft(ADMIN, 'contact', contactNow.draft_revision, { ...contactNow.draft_content, location: 'Rehearsal Town, Laguna' })
  check('Contact still works: draft saved; a bad phone number is refused', saved.ok
    && saveDraft(ADMIN, 'contact', contactNow.draft_revision + 1, { ...contactNow.draft_content, phone_e164: '0905' }).code === '22023', saved.message)
  check('an unknown document is refused', saveDraft(ADMIN, 'blog', 0, {}).code === '22023')
  check('guards are on: a direct change of a stored version as postgres is refused', psql("UPDATE braunwork_private.website_document_versions SET content = content WHERE doc_key = 'photos';").status !== 0)
  check('the field-name rule is on: no stored version names the new field outside Photos', Number(value(`SELECT count(*) FROM braunwork_private.website_document_versions AS v
    WHERE v.doc_key <> 'photos' AND v.changed_fields && ${arr(PHOTOS_NEW)}`)) === 0)

  // ---- 5. The database rules against the JavaScript rules ----
  const cases = buildCases({ photosWith })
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
  const acceptedCases = cases.filter((c, i) => db.get(i)?.accepts).length
  check(`database rules = JavaScript rules on ${cases.length} cases (${acceptedCases} accepted, ${cases.length - acceptedCases} refused)`,
    db.size === cases.length && differ.length === 0 && acceptedCases >= 40 && cases.length - acceptedCases >= 150, differ.slice(0, 5).map((c) => c.label).join(' | '))
  check('today\'s rules in JavaScript give the same answers as the frozen W7 rules on every case', cases.every((c) => jsAccepts(c) === (validateWebsitePageContent(c.key, c.content) !== null)),
    cases.filter((c) => jsAccepts(c) !== (validateWebsitePageContent(c.key, c.content) !== null)).slice(0, 5).map((c) => c.label).join(' | '))
  // The W6 rules: content they accepted is still accepted; what needs W7 they refused.
  const w6Accepts = (c) => validateWebsitePageContent(c.key, c.content, W6_INPUTS.specs) !== null
  const w6Accepted = cases.filter(w6Accepts)
  const stillValid = w6Accepted.filter((c) => !db.get(cases.indexOf(c))?.accepts)
  check(`everything the W6 rules accepted is still accepted (${w6Accepted.length} of the cases)`, w6Accepted.length >= 15 && stillValid.length === 0, stillValid.slice(0, 5).map((c) => c.label).join(' | '))
  const needsW7 = (c) => PHOTOS_NEW.some((f) => f in c.content)
  const needW7 = cases.filter((c, i) => db.get(i)?.accepts && needsW7(c))
  check(`the W6 rules refuse every accepted case that needs W7 (${needW7.length} cases with the video reviews)`,
    needW7.length >= 20 && needW7.every((c) => !w6Accepts(c)), needW7.filter(w6Accepts).slice(0, 5).map((c) => c.label).join(' | '))
  check('the W6 rules and W7 agree on every case that does not need W7', cases.every((c, i) => needsW7(c) || w6Accepts(c) === db.get(i)?.accepts),
    cases.filter((c, i) => !needsW7(c) && w6Accepts(c) !== db.get(i)?.accepts).slice(0, 5).map((c) => c.label).join(' | '))
  // The size limit to the byte, and the sizes as the database counts them.
  const sizeCases = cases.map((c, i) => ({ ...c, i })).filter((c) => c.bytes !== undefined)
  check(`sizes: the database counts exactly the bytes JavaScript counts (${sizeCases.length} contents)`, sizeCases.length >= 8 && sizeCases.every((c) => db.get(c.i)?.bytes === c.bytes && jsonbTextLength(c.content) === c.bytes),
    sizeCases.filter((c) => db.get(c.i)?.bytes !== c.bytes).map((c) => `${c.label}: ${db.get(c.i)?.bytes}`).join(' | '))
  check(`sizes: Photos up to ${PHOTOS_LIMIT} bytes accepted and from ${PHOTOS_LIMIT + 1} refused, with and without the video reviews`,
    sizeCases.every((c) => db.get(c.i)?.accepts === (c.bytes <= PHOTOS_LIMIT))
      && [true, false].every((withReviews) => [PHOTOS_LIMIT, PHOTOS_LIMIT + 1].every((bytes) => sizeCases.some((c) => c.bytes === bytes && (FIELD in c.content) === withReviews))))

  // ---- 6. The rollback still refuses, with the exact count ----
  const schema2 = schemaExport()
  const data2 = dataFingerprint()
  check('schema did not change while W7 was used', schema2 === schema1)
  const count = Number(rollbackCount())
  r = psql(rollback)
  check(`rollback with everything used: refused (${count} stored versions use the new field), nothing changed`,
    r.status !== 0 && r.err.includes(refusalText(count)) && count >= 9
      && schemaExport() === schema2 && dataFingerprint() === data2 && roleFingerprint() === roles0 && functionRights() === rights0 && twoFunctionsAre('w7'), `${count} :: ${r.err}`)
  r = psql(dryRun(rollback))
  check('rollback dry run with everything used: refused the same way', r.status !== 0 && r.err.includes(refusalText(count)) && dataFingerprint() === data2, r.err)
  r = psql(w7)
  check('W7 once more on the used database: refused by its preflight, nothing changed', r.status !== 0 && /W7 preflight failed: W7 is already applied/.test(r.err)
    && schemaExport() === schema2 && dataFingerprint() === data2, r.err)

  return { schemaBefore: sha256(schema0), schemaAfter: sha256(schema1), removed: diff.removed.length, added: diff.added.length }
}

// Valid Photos documents and many single faults in the new field, with and
// without it, and contents around the size limit. Texts never hold a NUL
// or a lone surrogate (the backend refuses those before the database is
// asked).
function buildCases({ photosWith }) {
  const cases = []
  const add = (label, key, content, bytes) => cases.push({ label, key, content, ...(bytes === undefined ? {} : { bytes }) })
  const texts = ['', ' ', 'x', ' x', 'x ', 'x\n', 'a\nb', 'a\tb', 'a<b', 'a>b', 'a\u007fb', 'a\u0085b', 'ñ', '\u{1F60D}', 'a\\b', 'a"b', "a'b", 'a\u0001b', '&amp;', '$$', '%s', '1', 'valle-verde', '../x']
  const ids = ['', VIDEO[0], PHOTO[0], VIDEO[0].toUpperCase(), `${VIDEO[0]}\n`, ` ${VIDEO[0]}`, VIDEO[0].slice(1), `${VIDEO[0]}0`, VIDEO[0].replaceAll('-', ''), 'x', 'photo.jpg', 'clip.mp4', '../../x',
    'https://example.com/a.mp4', true, [VIDEO[0]], { id: VIDEO[0] }]
  // Every document as W2 seeded it: valid, and refused with an extra field;
  // the new field is valid in Photos only.
  for (const key of W2_INPUTS.pageKeys) {
    add(`${key}: as seeded`, key, W2_INPUTS.seed[key])
    add(`${key}: extra field`, key, { ...W2_INPUTS.seed[key], extra: 'x' })
    add(`${key}: with ${FIELD}`, key, { ...W2_INPUTS.seed[key], [FIELD]: [review(VIDEO[0], 'A')] })
    add(`${key}: with an empty ${FIELD}`, key, { ...W2_INPUTS.seed[key], [FIELD]: [] })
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

  const photosBare = structuredClone(W2_INPUTS.seed.photos)
  const photosAll = { ...photosBare, services_more_1: pictures(3, 'A further picture'), materials_group_1: pictures(2, 'A group'), about_team_more: [spot(PHOTO[1], 'The team', 'top')],
    process_video: [video(VIDEO[1], 'Process', 'On site')], [FIELD]: [review(VIDEO[0], 'A sample client', 'A sample project', 'A sample line said in the video.'), review(VIDEO[1], 'Another client')] }
  add('photos: two video reviews beside the earlier lists', 'photos', photosAll)
  add('photos: an empty list of video reviews', 'photos', { ...photosAll, [FIELD]: [] })
  add('photos: without the video reviews', 'photos', without(photosAll, PHOTOS_NEW))
  add('photos: the published content of this rehearsal', 'photos', photosWith)
  add('photos: the published content without the video reviews', 'photos', without(photosWith, PHOTOS_NEW))
  add('photos: as seeded, with only six video reviews', 'photos', { ...photosBare, [FIELD]: reviews(MOST) })
  add('photos: as seeded, with seven video reviews', 'photos', { ...photosBare, [FIELD]: reviews(MOST + 1) })
  add('photos: the same video as a review and behind Process', 'photos', { ...photosAll, [FIELD]: [review(VIDEO[1], 'A')] })
  add('photos: a review whose video is a photo ID (the same form of ID)', 'photos', { ...photosAll, [FIELD]: [review(PHOTO[0], 'A')] })
  add('photos: a review entry behind Process', 'photos', { ...photosAll, process_video: [review(VIDEO[0], 'A')] })
  add('photos: a review entry as the Home video', 'photos', { ...photosAll, home_video: [review(VIDEO[0], 'A')] })
  add('photos: a review entry in a list of photo spots', 'photos', { ...photosAll, about_team_more: [review(VIDEO[0], 'A')] })
  const bases = [['bare', photosBare], ['with all', photosAll]]
  listFaults('photos', 'photos', bases, FIELD, RULE, review(VIDEO[0], 'A sample client', 'A sample project', 'A sample line.'), () => review('', 'Another client'))
  // The earlier lists behave as before, with and without the new field.
  listFaults('photos', 'photos', bases, 'about_team_more', photoRule('about_team_more'), spot(PHOTO[0], 'A', 'left'), unused)
  listFaults('photos', 'photos', bases, 'process_video', photoRule('process_video'), video(VIDEO[0], 'A', 'B'), () => video(''))
  for (const field of ['reviews_videos_2', 'reviews_videos_1', 'review_videos', 'reviews_video', 'videos', 'reviews_photos']) {
    add(`photos: unknown field ${field}`, 'photos', { ...photosAll, [field]: [] })
  }
  for (const field of [FIELD, 'videos']) add(`reviews: field ${field}`, 'reviews', { ...W2_INPUTS.seed.reviews, [field]: [] })

  // Around the size limit, to the byte.
  const photosLarge = { ...photosAll, ...structuredClone(FULLEST) }
  for (const bytes of [40000, PHOTOS_LIMIT - 2, PHOTOS_LIMIT - 1, PHOTOS_LIMIT, PHOTOS_LIMIT + 1, PHOTOS_LIMIT + 2, 70000]) add(`photos size: exactly ${bytes} bytes, every list at its most, six video reviews`, 'photos', sized(photosLarge, 'photos', bytes), bytes)
  const photosEarlier = without(photosLarge, PHOTOS_NEW)
  for (const bytes of [PHOTOS_LIMIT - 1, PHOTOS_LIMIT, PHOTOS_LIMIT + 1]) add(`photos size: exactly ${bytes} bytes, every list as W6 allows it, no video reviews`, 'photos', sized(photosEarlier, 'photos', bytes), bytes)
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
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before W7 ${summary.schemaBefore.slice(0, 12)}, after W7 ${summary.schemaAfter.slice(0, 12)} (${summary.removed} lines replaced by ${summary.added})` : ''}`)
process.exitCode = failed.length ? 1 : 0
