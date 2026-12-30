// Rehearses the W8 migration and its rollback in a THROWAWAY container.
//
//   node tools/website-sql/rehearse-w8.mjs
//
// Needs the running container bw-rehearsal-db (the pinned PostgreSQL image
// on an internal Docker network, no published port) with W7 applied and W8
// not. The documented way to get there: setup-rehearsal.sh, optionally
// prior-use.mjs, tools/projects-sql/auth-uid.sql as supabase_admin, then the
// shared-stage runner with --rehearsal --from=P8 up to P39 (Build Journeys
// with two stages), stopped before P40; or the runner through P41 followed
// by the W8 rollback in the throwaway container (possible while no stored
// version uses a new field or is above the earlier size limit). This file
// refuses any other container and never opens a network connection: every
// statement goes through `docker exec bw-rehearsal-db psql`. Never the
// local Supabase stack, never the shared database.
//
// Steps: W8 dry run (nothing may change) -> W8 (no stored row changes; the
// schema differs only in the rule about field names and two functions) ->
// W8 a second time is refused -> rollback dry run -> rollback (schema and
// data equal the state before W8) -> the rollback a second time is refused
// -> W8 again -> the rollback's two reasons to refuse, one at a time (a
// Photos version above the earlier size limit; a version that uses a new
// field, an empty list included) -> checks as service_role (About and
// Photos without the new fields still save; the team event and the years
// in review are saved, previewed and published; refusals; permissions; the
// size limits, to the byte) -> the database rules against the JavaScript
// rules on generated cases -> the rollback still refuses, with exact
// counts, and changes nothing. Leaves W8 applied.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { jsonbTextLength, validateWebsitePageContent, websitePageSpecs as liveSpecs } from '../../shared/websiteContentSpec.js'
import { REPO, W2_INPUTS } from './build-w2.mjs'
import { W7_INPUTS } from './build-w7.mjs'
import { W8_FILE, W8_INPUTS, W8_ROLLBACK_FILE, addedFields, build, functionTextMd5, raisedLimits } from './build-w8.mjs'

// W8 as generated: its documents and rules (frozen in w8-inputs.json).
const websitePageKeys = W8_INPUTS.pageKeys
const websitePageSpecs = W8_INPUTS.specs

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'
const PHOTO = ['3a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', '4b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e', '5c3d4e5f-6a7b-4c8d-ae9f-1a2b3c4d5e6f']
const VIDEO = ['6d4e5f6a-7b8c-4d9e-8f0a-2b3c4d5e6f7a', '7e5f6a7b-8c9d-4e0f-9a1b-3c4d5e6f7a8b']
const ABOUT_NEW = addedFields.about
const PHOTOS_NEW = addedFields.photos
const ALL_NEW = [...ABOUT_NEW, ...PHOTOS_NEW]
const TITLE = 'team_event_title'
const TEXT = 'team_event_text'
const EVENT = 'about_team_event'
const YEARS = 'year_recaps'
const TITLE_RULE = websitePageSpecs.about.fields[TITLE]
const TEXT_RULE = websitePageSpecs.about.fields[TEXT]
const EVENT_RULE = websitePageSpecs.photos.fields[EVENT]
const YEARS_RULE = websitePageSpecs.photos.fields[YEARS]
const EVENT_MOST = EVENT_RULE[2]
const YEARS_MOST = YEARS_RULE[2]
const MESSAGE_MOST = YEARS_RULE[3].text[2]
const ABOUT_LIMIT = websitePageSpecs.about.maxBytes
const PHOTOS_LIMIT = raisedLimits.photos.after
const EARLIER_LIMIT = raisedLimits.photos.before
// The newest field W7 added: there on a database with W7.
const LAST_OF_W7 = W7_INPUTS.specs.photos.optional.at(-1)
// The lists of photo spots Photos already had (W4 to W6), and the video
// reviews (W7).
const EARLIER_LISTS = W7_INPUTS.specs.photos.optional.filter((name) => W7_INPUTS.specs.photos.fields[name][0] === 'o' && !['home_video', 'process_video', LAST_OF_W7].includes(name))
const REVIEWS_MOST = W7_INPUTS.specs.photos.fields[LAST_OF_W7][2]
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
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=w8rehearsal'])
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
// The text of every function except the two W8 replaces.
const otherFunctionText = () => value(`SELECT md5(string_agg(p.oid::regprocedure || '|' || md5(p.prosrc), E'\\n' ORDER BY p.oid::regprocedure::text))
  FROM pg_proc AS p WHERE p.pronamespace IN ('public'::regnamespace, 'braunwork_private'::regnamespace)
   AND p.oid NOT IN ('braunwork_private.website_validate_content(text, jsonb)'::regprocedure, 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'::regprocedure)`)
// md5 of the text of the two functions W8 replaces, as the catalog holds it.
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
// The rollback's own two counts, asked the same way it asks them.
const arr = (names) => `ARRAY[${names.map(lit).join(', ')}]::text[]`
const uses = (doc, names) => `(v.doc_key = ${lit(doc)} AND (v.content ?| ${names} OR v.changed_fields && ${names} OR v.unconfirmed_fields && ${names} OR v.confirmed_fields && ${names}))`
const rollbackCounts = () => value(`SELECT
  (SELECT count(*) FROM braunwork_private.website_document_versions AS v WHERE ${uses('about', arr(ABOUT_NEW))} OR ${uses('photos', arr(PHOTOS_NEW))}) || '/' ||
  (SELECT count(*) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'photos' AND octet_length(v.content::text) > ${EARLIER_LIMIT})`)
const refusalText = (counts) => {
  const [n, big] = counts.split('/')
  return `W8 rollback refused: ${n} stored version(s) use a new field, ${big} are larger than the earlier size limit. Nothing was changed.`
}

// ---- Contents for the checks ----

const spot = (image, alt = '', focus = 'center') => ({ image, alt, focus })
const unused = () => spot('')
const video = (id, alt = '', caption = '') => ({ video: id, alt, caption })
const review = (id, name = 'A sample client', detail = '', quote = '') => ({ video: id, name, detail, quote })
const recap = (year, text = '', id = '') => ({ year, text, video: id })
const photoRule = (name) => websitePageSpecs.photos.fields[name]
const pictures = (n, alt = '') => Array.from({ length: n }, (_, i) => spot(PHOTO[i % PHOTO.length], alt, i % 2 ? 'top' : 'center'))
const reviews = (n) => Array.from({ length: n }, (_, i) => review(VIDEO[i % VIDEO.length], 'A sample client', i % 2 ? 'A sample project' : '', i % 3 ? '' : 'A sample line said in the video.'))
const years = (n, text = 'A sample message for the year.\nThank you.') => Array.from({ length: n }, (_, i) => recap(String(2026 - i), i % 3 === 2 ? '' : text, i % 2 ? '' : VIDEO[i % VIDEO.length]))
// Every list W7 allows at its most, and every list W8 allows at its most.
const FULLEST_EARLIER = { ...Object.fromEntries(EARLIER_LISTS.map((name) => [name, pictures(W7_INPUTS.specs.photos.fields[name][2])])), [LAST_OF_W7]: reviews(REVIEWS_MOST) }
const FULLEST = { ...FULLEST_EARLIER, [EVENT]: pictures(EVENT_MOST), [YEARS]: years(YEARS_MOST) }
const entriesOf = (lists) => Object.values(lists).reduce((sum, list) => sum + list.length, 0)

// Every place where text goes in one content, by the rules of its document:
// every text field, every item of a list of texts, every text inside the
// entries of a list (one line or several).
const isText = (rule) => rule[0] === 's' || rule[0] === 't'
function textSlots(content, spec) {
  const slots = []
  for (const [field, r] of Object.entries(spec.fields)) {
    if (!(field in content)) continue
    if (isText(r)) slots.push({ min: r[1], max: r[2], set: (v) => { content[field] = v } })
    if (r[0] === 'l') content[field].forEach((_, i) => slots.push({ min: r[3], max: r[4], set: (v) => { content[field][i] = v } }))
    if (r[0] === 'o') {
      for (const entry of content[field]) {
        for (const [sub, sr] of Object.entries(r[3])) if (isText(sr)) slots.push({ min: sr[1], max: sr[2], set: (v) => { entry[sub] = v } })
      }
    }
  }
  return slots
}
// A content whose size in the database is exactly `bytes`: every text as
// short as its rule allows, then as many four-byte characters as fit, then
// plain letters to the byte. Every text stays within its rule, so only the
// size limit decides.
function sized(base, key, bytes, specs = websitePageSpecs) {
  const content = structuredClone(base)
  const slots = textSlots(content, specs[key])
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
  for (const file of [W8_FILE, W8_ROLLBACK_FILE]) {
    if (fs.readFileSync(path.join(REPO, file), 'utf8').replaceAll('\r\n', '\n') !== files[file]) throw new Error(`${file} is not the generated file`)
  }
  const w8 = files[W8_FILE]
  const rollback = files[W8_ROLLBACK_FILE]
  check('the rules W8 embeds are today\'s rules, field by field and limit by limit', websitePageKeys.every((key) => {
    const live = liveSpecs[key]
    return live.maxBytes === websitePageSpecs[key].maxBytes && same(live.fields, websitePageSpecs[key].fields) && same(live.optional ?? [], websitePageSpecs[key].optional)
  }) && same(Object.keys(liveSpecs), websitePageKeys))
  check(`W8 adds ${ABOUT_NEW.join(', ')} to About and ${PHOTOS_NEW.join(', ')} to Photos and raises only the Photos limit (${EARLIER_LIMIT} to ${PHOTOS_LIMIT}); every other rule as in W7`,
    same(addedFields, { about: [TITLE, TEXT], photos: [EVENT, YEARS] }) && same(TITLE_RULE, ['s', 0, 80]) && same(TEXT_RULE, ['t', 0, 500])
      && same(EVENT_RULE.slice(0, 3), ['o', 0, 100]) && same(EVENT_RULE[3], websitePageSpecs.photos.fields.about_team_more[3])
      && same(YEARS_RULE, ['o', 0, 12, { year: ['s', 4, 4], text: ['t', 0, 600], video: ['i'] }])
      && same(raisedLimits, { photos: { before: 65536, after: 98304 } })
      && websitePageKeys.every((key) => (key === 'photos' || websitePageSpecs[key].maxBytes === W7_INPUTS.specs[key].maxBytes)
        && same(without(websitePageSpecs[key].fields, addedFields[key] ?? []), W7_INPUTS.specs[key].fields)
        && same(websitePageSpecs[key].optional ?? [], [...(W7_INPUTS.specs[key].optional ?? []), ...(addedFields[key] ?? [])])))

  const like = (field) => `(SELECT pg_get_constraintdef(c.oid) LIKE '%''${field}''%' FROM pg_constraint AS c WHERE c.conname = 'website_versions_fields_check')::text`
  const start = value(`SELECT ${[LAST_OF_W7, ...ALL_NEW].map(like).join(" || '/' || ")}`)
  if (start !== ['true', ...ALL_NEW.map(() => 'false')].join('/')) throw new Error(`the container must have W7 and not W8 (found ${start})`)
  check('starting point: the two functions carry the generated W7 text', twoFunctionsAre('w7'))

  const schema0 = schemaExport()
  const data0 = dataFingerprint()
  const roles0 = roleFingerprint()
  const rights0 = functionRights()
  const others0 = otherFunctionText()
  const versions0 = Number(value('SELECT count(*) FROM braunwork_private.website_document_versions'))
  const published0 = call('public.website_get_published()').data
  const list0 = call(`public.website_admin_list_documents(${lit(ADMIN)})`).data
  check(`starting point: a database with website history (${versions0} stored versions), none of them using what only W8 allows`, versions0 > 9 && rollbackCounts() === '0/0', rollbackCounts())
  const unchangedOutside = () => dataFingerprint() === data0 && roleFingerprint() === roles0 && functionRights() === rights0 && otherFunctionText() === others0

  // ---- 1. Dry run ----
  let r = psql(dryRun(w8))
  check('W8 dry run: exit 0', r.status === 0, r.err)
  check('W8 dry run: schema, every stored row, role memberships and function rights unchanged', schemaExport() === schema0 && unchangedOutside() && twoFunctionsAre('w7'))

  // ---- 2. Apply ----
  r = psql(w8)
  check('W8: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  check('W8: no stored row changed in any table; role memberships, schema grants, owner and grants of every function, and the text of every other function unchanged', unchangedOutside())
  check('W8: the two functions carry the generated W8 text', twoFunctionsAre('w8'))
  const diff = lineDiff(schema0, schema1)
  const named = new RegExp(ALL_NEW.map((n) => `'${n}'`).join('|'))
  const rules = /^ {2}c_pages CONSTANT jsonb := /
  check(`W8: the schema export differs in ${diff.removed.length} removed and ${diff.added.length} added lines (expected ${EXPECTED_LINES} each), all in the rule about field names and the two functions`,
    diff.removed.length === EXPECTED_LINES && diff.added.length === EXPECTED_LINES
      && diff.added.every((l) => named.test(l) || rules.test(l)) && diff.added.filter((l) => rules.test(l)).length === 1
      && diff.removed.every((l) => !named.test(l) && (/'(about|photos)'/.test(l) || rules.test(l))),
    JSON.stringify({ removed: diff.removed.map((l) => l.slice(0, 80)), added: diff.added.map((l) => l.slice(0, 80)) }))
  const newNames = new RegExp(`(?:,\\s*'(?:${ALL_NEW.join('|')})'(?:::text)?)+`, 'g')
  check('W8: each added line is its removed line with the new names (or the new rules) put in',
    diff.added.every((l) => (rules.test(l)
      ? diff.removed.some((old) => rules.test(old) && ALL_NEW.every((n) => !old.includes(`"${n}"`))) && ALL_NEW.every((n) => l.includes(`"${n}"`))
      : diff.removed.includes(l.replace(newNames, '')))),
    JSON.stringify(diff.added.map((l) => l.slice(-200))))
  check('W8: the public read and the admin list are exactly as before', same(call('public.website_get_published()').data, published0)
    && same(call(`public.website_admin_list_documents(${lit(ADMIN)})`).data, list0))
  r = psql(w8)
  check('W8 a second time: refused by its preflight, nothing changed', r.status !== 0 && /W8 preflight failed: W8 is already applied/.test(r.err) && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 3. Rollback while nothing uses what only W8 allows ----
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before W8, byte for byte; no stored row changed; the W7 text is back', schemaExport() === schema0 && unchangedOutside() && twoFunctionsAre('w7'))
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /W8 rollback preflight failed: W8 is not applied/.test(r.err), r.err)
  const aboutW7 = getDocument('about').data
  const photosW7 = getDocument('photos').data
  const earlierBase = { ...photosW7.draft_content, ...structuredClone(FULLEST_EARLIER) }
  check('after the rollback what only W8 allows is refused again (the team event, its pictures, the years, and a Photos content above the earlier size limit)',
    saveDraft(ADMIN, 'about', aboutW7.draft_revision, { ...aboutW7.draft_content, [TITLE]: '', [TEXT]: '' }).code === '22023'
      && saveDraft(ADMIN, 'about', aboutW7.draft_revision, { ...aboutW7.draft_content, [TITLE]: 'A sample team day' }).code === '22023'
      && saveDraft(ADMIN, 'photos', photosW7.draft_revision, { ...photosW7.draft_content, [EVENT]: [] }).code === '22023'
      && saveDraft(ADMIN, 'photos', photosW7.draft_revision, { ...photosW7.draft_content, [YEARS]: [recap('2025', 'A sample message.', VIDEO[0])] }).code === '22023'
      && saveDraft(ADMIN, 'photos', photosW7.draft_revision, sized(earlierBase, 'photos', EARLIER_LIMIT + 1, W7_INPUTS.specs)).code === '22023')
  r = psql(w8)
  check('W8 again after the rollback: exit 0, the schema equals the schema after the first W8', r.status === 0 && schemaExport() === schema1 && unchangedOutside(), r.err)

  // ---- 4. The rollback's two reasons to refuse, one at a time ----
  const refuses = (counts, label) => {
    const dataNow = dataFingerprint()
    const out = psql(rollback)
    check(`rollback with ${label}: refused with the counts ${counts}, nothing changed`, rollbackCounts() === counts && out.status !== 0
      && out.err.includes(refusalText(counts)) && schemaExport() === schema1 && dataFingerprint() === dataNow && twoFunctionsAre('w8'), `${rollbackCounts()} :: ${out.err}`)
  }
  let photos = getDocument('photos').data
  const earlierBig = sized(earlierBase, 'photos', EARLIER_LIMIT + 1, W7_INPUTS.specs)
  check(`a Photos content of ${EARLIER_LIMIT + 1} bytes with no new field: refused by the W7 rules only for its size (the same lists at ${EARLIER_LIMIT} bytes they accept), accepted by the W8 rules`,
    validateWebsitePageContent('photos', earlierBig, W7_INPUTS.specs) === null && validateWebsitePageContent('photos', earlierBig, websitePageSpecs) !== null
      && validateWebsitePageContent('photos', sized(earlierBase, 'photos', EARLIER_LIMIT, W7_INPUTS.specs), W7_INPUTS.specs) !== null)
  let saved = saveDraft(ADMIN, 'photos', photos.draft_revision, earlierBig)
  check(`photos: ${EARLIER_LIMIT + 1} bytes, every list as W7 allows it and no new field, are saved now`, saved.ok, saved.message)
  refuses('0/1', 'one stored Photos version above the earlier size limit')

  // About: without the team event (what an older website sends), then with.
  let about = getDocument('about').data
  check('about: the stored document has no team event', ABOUT_NEW.every((f) => !(f in about.draft_content)))
  const aboutPlain = { ...structuredClone(about.draft_content), heading: 'Rehearsal heading W8' }
  saved = saveDraft(ADMIN, 'about', about.draft_revision, aboutPlain)
  check('about: a draft WITHOUT the team event is still saved', saved.ok && saved.data.draft_revision === about.draft_revision + 1, saved.message)
  refuses('0/1', 'an About version without the team event as well (no new reason)')
  const aboutWith = { ...aboutPlain, [TITLE]: 'Team Building 2026', [TEXT]: 'A day together, with “quotes”, ñ and an apostrophe\'s place.\n\nThank you, team.' }
  saved = saveDraft(ADMIN, 'about', about.draft_revision + 1, aboutWith)
  check('about: a draft WITH a team event (a title, a text of three lines, one of them empty) is saved', saved.ok, saved.message)
  about = getDocument('about').data
  check('about: stored exactly as sent (the line breaks too)', same(about.draft_content, aboutWith) && about.draft_content[TEXT].split('\n').length === 3)
  let history = call(`public.website_list_versions(${lit(ADMIN)}, 'about', 20, NULL)`)
  check('about: history names the title and the text of the team event as changed, and nothing else', history.ok && same([...history.data[0].changed_fields].sort(), [...ABOUT_NEW].sort()), JSON.stringify(history.data?.[0]?.changed_fields))
  check('about: the public read still shows the published About (no team event while it is a draft)', same(call('public.website_get_published()').data.about, published0.about))
  check('about: staff without website access cannot save', saveDraft(STAFF, 'about', about.draft_revision, aboutPlain).code === '42501')
  check('about: staff cannot open a preview to publish', call(`public.website_open_preview(${lit(STAFF)}, 'about', ${about.draft_revision}, ${lit(uuid())})`).code === '42501')
  check('about: a save from an outdated page is refused as changed meanwhile', saveDraft(ADMIN, 'about', about.draft_revision - 1, aboutPlain).code === 'BW409')
  refuses('1/1', 'a stored About version with a team event as well')

  // Photos: without the new lists, with them empty, then with them filled.
  const photosPlain = structuredClone(photosW7.draft_content)
  for (const s of photosPlain.home_slides) s.alt = 'Rehearsal description W8'
  photos = getDocument('photos').data
  check('photos: the stored document has none of the new lists', PHOTOS_NEW.every((f) => !(f in photos.draft_content)) && PHOTOS_NEW.every((f) => !(f in photosPlain)))
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision, photosPlain)
  check('photos: a draft WITHOUT the new lists is still saved', saved.ok && saved.data.draft_revision === photos.draft_revision + 1, saved.message)
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision + 1, { ...photosPlain, [EVENT]: [], [YEARS]: [] })
  check('photos: a draft with both new lists EMPTY is saved', saved.ok, saved.message)
  refuses('2/1', 'a stored Photos version that holds the two new lists empty as well (an empty list is already a use)')
  const threeYears = [
    recap('2025', 'A year of new kitchens, with “quotes”, ñ and an apostrophe\'s place.\n\nThank you for building with us.', VIDEO[0]),
    recap('2024', '', VIDEO[1]),
    recap('2023', 'A message only: the video comes later.', ''),
  ]
  const photosWith = { ...photosPlain, [EVENT]: pictures(3, 'Rehearsal: the team at a long table'), [YEARS]: threeYears }
  saved = saveDraft(ADMIN, 'photos', photos.draft_revision + 2, photosWith)
  check('photos: a draft WITH three pictures of the team event and three years (a message and a video, a video only, a message only) is saved', saved.ok, saved.message)
  photos = getDocument('photos').data
  check('photos: stored exactly as sent (the line breaks of a message too)', same(photos.draft_content, photosWith) && photos.draft_content[YEARS][0].text.split('\n').length === 3)
  history = call(`public.website_list_versions(${lit(ADMIN)}, 'photos', 20, NULL)`)
  check('photos: history names exactly the two new lists as changed', history.ok && same([...history.data[0].changed_fields].sort(), [...PHOTOS_NEW].sort()), JSON.stringify(history.data?.[0]?.changed_fields))
  check('photos: the public read still shows the published photos (none of the new lists while they are a draft)', same(call('public.website_get_published()').data.photos, published0.photos))
  check('photos: staff without website access cannot save', saveDraft(STAFF, 'photos', photos.draft_revision, photosPlain).code === '42501')
  check('photos: staff cannot open a preview to publish', call(`public.website_open_preview(${lit(STAFF)}, 'photos', ${photos.draft_revision}, ${lit(uuid())})`).code === '42501')
  check('photos: a save from an outdated page is refused as changed meanwhile', saveDraft(ADMIN, 'photos', photos.draft_revision - 1, photosPlain).code === 'BW409')
  refuses('3/1', 'a stored Photos version with team event pictures and years as well')

  // ---- 5. As the backend (service_role) ----
  for (const role of ['anon', 'authenticated']) {
    const refused = psql(`SET ROLE ${role};\nSELECT public.website_save_draft(${lit(ADMIN)}, 'about', 0, '{}'::jsonb, '{}'::text[], ${lit(uuid())});`)
    check(`${role} cannot call website_save_draft directly`, refused.status !== 0 && /permission denied/.test(refused.err), refused.err)
  }
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const t = psql(`SET ROLE ${role};\nSELECT braunwork_private.website_validate_content('about', '{}'::jsonb);`)
    check(`the validator cannot be called by ${role}`, t.status !== 0 && /permission denied/.test(t.err), t.err)
  }

  let published = publishDraft('about', about.draft_revision)
  check('about: admin previews and publishes; the public read carries the team event', published.ok && same(call('public.website_get_published()').data.about, aboutWith), published.message)
  published = publishDraft('photos', photos.draft_revision)
  check('photos: admin previews and publishes; the public read carries the pictures of the team event and the years', published.ok && same(call('public.website_get_published()').data.photos, photosWith), published.message)
  check('every document other than About and Photos is unchanged on the public read', same({ ...call('public.website_get_published()').data, about: null, photos: null }, { ...published0, about: null, photos: null }))

  // Refused by the database AND by the JavaScript rules; saved by both.
  const jsRefuses = (key, content) => validateWebsitePageContent(key, content, websitePageSpecs) === null
  const refusedBoth = (key, revision, content) => saveDraft(ADMIN, key, revision, content).code === '22023' && jsRefuses(key, content)

  const aboutAccepted = [
    ['a title and no text', { [TITLE]: 'A sample team day', [TEXT]: '' }],
    ['a text and no title', { [TITLE]: '', [TEXT]: 'A few lines about the day.' }],
    ['no team event (both empty)', { [TITLE]: '', [TEXT]: '' }],
    ['a title of 80 four-byte characters and a text of 500', { [TITLE]: WIDEST.repeat(80), [TEXT]: WIDEST.repeat(500) }],
    ['a text of five lines with empty lines between them', { [TITLE]: 'A sample team day', [TEXT]: 'One.\n\nTwo.\n\n\nThree.' }],
    ['a text whose lines begin and end with spaces inside it', { [TITLE]: 'A sample team day', [TEXT]: 'One. \n Two.' }],
    ['only the title (the text left out)', { [TITLE]: 'A sample team day' }, [TEXT]],
  ]
  let revision = about.draft_revision
  for (const [label, patch, leftOut = []] of aboutAccepted) {
    const content = without({ ...aboutWith, ...patch }, leftOut)
    saved = saveDraft(ADMIN, 'about', revision, content)
    check(`about saved: ${label}; stored exactly as sent`, saved.ok && same(getDocument('about').data.draft_content, content) && !jsRefuses('about', content), saved.message)
    if (saved.ok) revision = saved.data.draft_revision
  }
  const aboutRefusals = [
    ['a title of 81 characters', { [TITLE]: 't'.repeat(81) }],
    ['a title of 81 four-byte characters', { [TITLE]: WIDEST.repeat(81) }],
    ['a title on two lines', { [TITLE]: 'Team\nBuilding' }],
    ['a title with a tab', { [TITLE]: 'a\tb' }],
    ['a title with a leading space', { [TITLE]: ' x' }],
    ['a title with a trailing space', { [TITLE]: 'x ' }],
    ['a title of one space', { [TITLE]: ' ' }],
    ['a title with markup', { [TITLE]: 'a <b> c' }],
    ['a title with a control character', { [TITLE]: 'a\u0001b' }],
    ['a title that is a number', { [TITLE]: 2026 }],
    ['a title that is null', { [TITLE]: null }],
    ['a title that is a list', { [TITLE]: ['Team Building 2026'] }],
    ['a text of 501 characters', { [TEXT]: 'x'.repeat(501) }],
    ['a text of 501 four-byte characters', { [TEXT]: WIDEST.repeat(501) }],
    ['a text of 500 characters and one line break more', { [TEXT]: `${'x'.repeat(250)}\n${'x'.repeat(250)}` }],
    ['a text with a tab', { [TEXT]: 'a\tb' }],
    ['a text with a carriage return before its line break', { [TEXT]: 'a\r\nb' }],
    ['a text that begins with a line break', { [TEXT]: '\nx' }],
    ['a text that ends with a line break', { [TEXT]: 'x\n' }],
    ['a text with a leading space', { [TEXT]: ' x' }],
    ['a text with a trailing space', { [TEXT]: 'x ' }],
    ['a text of one line break', { [TEXT]: '\n' }],
    ['a text with markup', { [TEXT]: 'A day <b>together</b>.' }],
    ['a text with a control character', { [TEXT]: 'a\u0001b' }],
    ['a text with a C1 control character', { [TEXT]: 'a\u0085b' }],
    ['a text that is a number', { [TEXT]: 7 }],
    ['a text that is null', { [TEXT]: null }],
    ['a text that is a list of lines', { [TEXT]: ['One.', 'Two.'] }],
    ['an unknown field team_event', { team_event: 'x' }],
    ['an unknown field team_event_photos', { team_event_photos: [] }],
    ['an unknown field team_event_title_2', { team_event_title_2: '' }],
    ['the pictures of the team event under About', { [EVENT]: [] }],
    ['the years in review under About', { [YEARS]: [] }],
  ]
  for (const [label, patch] of aboutRefusals) check(`about refused: ${label}`, refusedBoth('about', revision, { ...aboutWith, ...patch }))

  const photosAccepted = [
    ['no team event picture and no year (two empty lists)', { [EVENT]: [], [YEARS]: [] }],
    [`${EVENT_MOST} pictures of the team event`, { [EVENT]: pictures(EVENT_MOST, 'The team') }],
    [`${YEARS_MOST} years`, { [YEARS]: years(YEARS_MOST) }],
    ['a year with neither a message nor a video', { [YEARS]: [recap('2022')] }],
    ['the same year twice (no rule forbids it)', { [YEARS]: [recap('2025', 'One.', VIDEO[0]), recap('2025', 'Two.', VIDEO[1])] }],
    ['the same video for two years', { [YEARS]: [recap('2025', '', VIDEO[0]), recap('2024', '', VIDEO[0])] }],
    [`a message of ${MESSAGE_MOST} four-byte characters`, { [YEARS]: [recap('2025', WIDEST.repeat(MESSAGE_MOST), VIDEO[0])] }],
    ['a message of several paragraphs', { [YEARS]: [recap('2025', 'One.\n\nTwo.\n\n\nThree.', VIDEO[0])] }],
    ['a team event picture without a description, framed at its top', { [EVENT]: [spot(PHOTO[0], '', 'top')] }],
    ['only the years (the pictures of the team event left out)', { [YEARS]: threeYears }, [EVENT]],
    ['only the pictures of the team event (the years left out)', { [EVENT]: pictures(2, 'The team') }, [YEARS]],
  ]
  revision = photos.draft_revision
  for (const [label, patch, leftOut = []] of photosAccepted) {
    const content = without({ ...photosWith, ...patch }, leftOut)
    saved = saveDraft(ADMIN, 'photos', revision, content)
    check(`photos saved: ${label}; stored exactly as sent`, saved.ok && same(getDocument('photos').data.draft_content, content) && !jsRefuses('photos', content), saved.message)
    if (saved.ok) revision = saved.data.draft_revision
  }
  const oneYear = recap('2025', 'A sample message.', VIDEO[0])
  const onePicture = spot(PHOTO[0], 'The team at a table', 'center')
  const photoRefusals = [
    [`${EVENT_MOST + 1} pictures of the team event`, { [EVENT]: pictures(EVENT_MOST + 1) }],
    ['a team event picture with an unknown framing', { [EVENT]: [{ ...onePicture, focus: 'middle' }] }],
    ['a team event picture with a description of 161 characters', { [EVENT]: [{ ...onePicture, alt: 'd'.repeat(161) }] }],
    ['a team event picture with a description of 161 four-byte characters', { [EVENT]: [{ ...onePicture, alt: WIDEST.repeat(161) }] }],
    ['a team event picture with a description on two lines', { [EVENT]: [{ ...onePicture, alt: 'a\nb' }] }],
    ['a team event picture with markup in its description', { [EVENT]: [{ ...onePicture, alt: 'a <i> b' }] }],
    ['a team event picture without its framing', { [EVENT]: [without(onePicture, ['focus'])] }],
    ['a team event picture with an extra key', { [EVENT]: [{ ...onePicture, caption: 'x' }] }],
    ['a team event picture that is only an ID', { [EVENT]: [PHOTO[0]] }],
    ['a team event picture with an upper-case ID', { [EVENT]: [{ ...onePicture, image: PHOTO[0].toUpperCase() }] }],
    ['a team event picture that is a file name', { [EVENT]: [{ ...onePicture, image: 'team.jpg' }] }],
    ['a background video entry in place of a team event picture', { [EVENT]: [video(VIDEO[0])] }],
    ['a year in place of a team event picture', { [EVENT]: [oneYear] }],
    ['the team event pictures as one entry, not a list', { [EVENT]: onePicture }],
    ['the team event pictures as null', { [EVENT]: null }],
    ['the team event pictures as a text', { [EVENT]: 'x' }],
    [`${YEARS_MOST + 1} years`, { [YEARS]: years(YEARS_MOST + 1) }],
    ['a year of three characters', { [YEARS]: [{ ...oneYear, year: '202' }] }],
    ['a year of five characters', { [YEARS]: [{ ...oneYear, year: '20255' }] }],
    ['an empty year', { [YEARS]: [{ ...oneYear, year: '' }] }],
    ['a year with a leading space', { [YEARS]: [{ ...oneYear, year: ' 202' }] }],
    ['a year with a trailing space', { [YEARS]: [{ ...oneYear, year: '202 ' }] }],
    ['a year on two lines', { [YEARS]: [{ ...oneYear, year: '20\n5' }] }],
    ['a year that is a number', { [YEARS]: [{ ...oneYear, year: 2025 }] }],
    ['a year that is null', { [YEARS]: [{ ...oneYear, year: null }] }],
    [`a message of ${MESSAGE_MOST + 1} characters`, { [YEARS]: [{ ...oneYear, text: 'm'.repeat(MESSAGE_MOST + 1) }] }],
    [`a message of ${MESSAGE_MOST + 1} four-byte characters`, { [YEARS]: [{ ...oneYear, text: WIDEST.repeat(MESSAGE_MOST + 1) }] }],
    ['a message with a tab', { [YEARS]: [{ ...oneYear, text: 'a\tb' }] }],
    ['a message with a carriage return', { [YEARS]: [{ ...oneYear, text: 'a\r\nb' }] }],
    ['a message that begins with a line break', { [YEARS]: [{ ...oneYear, text: '\nx' }] }],
    ['a message that ends with a line break', { [YEARS]: [{ ...oneYear, text: 'x\n' }] }],
    ['a message with a leading space', { [YEARS]: [{ ...oneYear, text: ' x' }] }],
    ['a message with a trailing space', { [YEARS]: [{ ...oneYear, text: 'x ' }] }],
    ['a message with markup', { [YEARS]: [{ ...oneYear, text: '<b>Thank you</b>' }] }],
    ['a message with a control character', { [YEARS]: [{ ...oneYear, text: 'a\u0001b' }] }],
    ['a message that is null', { [YEARS]: [{ ...oneYear, text: null }] }],
    ['a message that is a list of lines', { [YEARS]: [{ ...oneYear, text: ['One.', 'Two.'] }] }],
    ['a video that is a file name', { [YEARS]: [{ ...oneYear, video: 'recap-2025.mp4' }] }],
    ['a video with an upper-case ID', { [YEARS]: [{ ...oneYear, video: VIDEO[0].toUpperCase() }] }],
    ['a video that is a web address', { [YEARS]: [{ ...oneYear, video: 'https://example.com/recap.mp4' }] }],
    ['a video that is null', { [YEARS]: [{ ...oneYear, video: null }] }],
    ['a year without its year key', { [YEARS]: [without(oneYear, ['year'])] }],
    ['a year without its text key', { [YEARS]: [without(oneYear, ['text'])] }],
    ['a year without its video key', { [YEARS]: [without(oneYear, ['video'])] }],
    ['a year with an extra key', { [YEARS]: [{ ...oneYear, caption: 'x' }] }],
    ['a year with a title', { [YEARS]: [{ ...oneYear, title: 'Year in review' }] }],
    ['a background video entry in place of a year', { [YEARS]: [video(VIDEO[0], 'A', 'B')] }],
    ['a video review in place of a year', { [YEARS]: [review(VIDEO[0])] }],
    ['a photo spot in place of a year', { [YEARS]: [onePicture] }],
    ['a year that is only its four digits', { [YEARS]: ['2025'] }],
    ['a year that is null', { [YEARS]: [null] }],
    ['a year that is a list', { [YEARS]: [[oneYear]] }],
    ['the years as one entry, not a list', { [YEARS]: oneYear }],
    ['the years as null', { [YEARS]: null }],
    ['the years as a text', { [YEARS]: '2025' }],
    ['an unknown field year_recaps_2', { year_recaps_2: [] }],
    ['an unknown field year_recap', { year_recap: [] }],
    ['an unknown field years', { years: [] }],
    ['an unknown field about_team_event_2', { about_team_event_2: [] }],
    ['an unknown field about_team_events', { about_team_events: [] }],
    ['the title of the team event under Photos', { [TITLE]: '' }],
    ['the text of the team event under Photos', { [TEXT]: 'A day together.' }],
  ]
  for (const [label, patch] of photoRefusals) check(`photos refused: ${label}`, refusedBoth('photos', revision, { ...photosWith, ...patch }))

  // Other documents are untouched by W8.
  const validValue = (field) => (field === TITLE ? 'A sample team day' : field === TEXT ? 'A day together.' : field === EVENT ? [onePicture] : [oneYear])
  const emptyValue = (field) => (ABOUT_NEW.includes(field) ? '' : [])
  check('a new field under another document is refused, filled and empty (Home, Services, Materials, Process, Reviews)', ['home', 'services', 'materials', 'process', 'reviews'].every((key) => {
    const doc = getDocument(key).data
    return ALL_NEW.every((field) => saveDraft(ADMIN, key, doc.draft_revision, { ...doc.draft_content, [field]: validValue(field) }).code === '22023'
      && saveDraft(ADMIN, key, doc.draft_revision, { ...doc.draft_content, [field]: emptyValue(field) }).code === '22023')
  }))
  const reviewsNow = getDocument('reviews').data
  saved = saveDraft(ADMIN, 'reviews', reviewsNow.draft_revision, { ...reviewsNow.draft_content, heading: 'Rehearsal reviews heading W8' })
  check('Reviews (whose size limit is the earlier Photos limit) still works: draft saved; an unknown field is refused', saved.ok
    && saveDraft(ADMIN, 'reviews', reviewsNow.draft_revision + 1, { ...reviewsNow.draft_content, years: [] }).code === '22023', saved.message)

  // The size limits, to the byte, with the new fields in.
  about = getDocument('about').data
  const aboutAt = sized(aboutWith, 'about', ABOUT_LIMIT)
  const aboutOver = sized(aboutWith, 'about', ABOUT_LIMIT + 1)
  check(`about refused: a content of ${ABOUT_LIMIT + 1} bytes with a team event (one byte above the unchanged limit)`, refusedBoth('about', about.draft_revision, aboutOver))
  saved = saveDraft(ADMIN, 'about', about.draft_revision, aboutAt)
  check(`about: a content of exactly ${ABOUT_LIMIT} bytes with a team event is saved; the database counts the same bytes`, saved.ok
    && Number(value("SELECT max(octet_length(v.content::text)) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'about'")) === ABOUT_LIMIT, saved.message)
  const photosFull = { ...photosWith, ...structuredClone(FULLEST) }
  saved = saveDraft(ADMIN, 'photos', revision, photosFull)
  check(`photos: every list at its most (${entriesOf(FULLEST)} entries in the lists, ${EVENT_MOST} team event pictures and ${YEARS_MOST} years among them): saved (${jsonbTextLength(photosFull)} bytes)`,
    saved.ok && same(getDocument('photos').data.draft_content, photosFull), saved.message)
  if (saved.ok) revision = saved.data.draft_revision
  const photosAt = sized(photosFull, 'photos', PHOTOS_LIMIT)
  const photosOver = sized(photosFull, 'photos', PHOTOS_LIMIT + 1)
  check(`photos refused: a content of ${PHOTOS_LIMIT + 1} bytes with every list at its most (one byte above the new limit)`, refusedBoth('photos', revision, photosOver))
  saved = saveDraft(ADMIN, 'photos', revision, photosAt)
  check(`photos: a content of exactly ${PHOTOS_LIMIT} bytes with every list at its most is saved; the database counts the same bytes`, saved.ok
    && Number(value("SELECT max(octet_length(v.content::text)) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key = 'photos'")) === PHOTOS_LIMIT, saved.message)

  // History: the first version (without the new fields), restore and discard.
  for (const [key, fields, publishedNow] of [['about', ABOUT_NEW, aboutWith], ['photos', PHOTOS_NEW, photosWith]]) {
    const doc = getDocument(key).data
    history = call(`public.website_list_versions(${lit(ADMIN)}, ${lit(key)}, 50, NULL)`)
    const oldest = history.data.at(-1)
    const restored = call(`public.website_restore_version(${lit(ADMIN)}, ${lit(key)}, ${lit(oldest.version_id)}, ${doc.draft_revision}, ${lit(uuid())})`)
    check(`${key}: the oldest listed version (without the new fields) can still be restored as the draft`, restored.ok && fields.every((f) => !(f in getDocument(key).data.draft_content)), restored.message)
    const discarded = call(`public.website_discard_draft(${lit(ADMIN)}, ${lit(key)}, ${doc.draft_revision + 1}, ${lit(uuid())})`)
    check(`${key}: discard puts the draft back to the published content (with the new fields)`, discarded.ok && same(getDocument(key).data.draft_content, publishedNow), discarded.message)
  }

  const contactNow = getDocument('contact').data
  saved = saveDraft(ADMIN, 'contact', contactNow.draft_revision, { ...contactNow.draft_content, location: 'Rehearsal Town, Laguna' })
  check('Contact still works: draft saved; a bad phone number is refused', saved.ok
    && saveDraft(ADMIN, 'contact', contactNow.draft_revision + 1, { ...contactNow.draft_content, phone_e164: '0905' }).code === '22023', saved.message)
  check('an unknown document is refused', saveDraft(ADMIN, 'blog', 0, {}).code === '22023')
  check('guards are on: a direct change of a stored version as postgres is refused', psql("UPDATE braunwork_private.website_document_versions SET content = content WHERE doc_key = 'about';").status !== 0)
  check('the field-name rule is on: no stored version names a new field outside its document', Number(value(`SELECT count(*) FROM braunwork_private.website_document_versions AS v
    WHERE (v.doc_key <> 'about' AND v.changed_fields && ${arr(ABOUT_NEW)})
       OR (v.doc_key <> 'photos' AND v.changed_fields && ${arr(PHOTOS_NEW)})`)) === 0)

  // ---- 6. The database rules against the JavaScript rules ----
  const cases = buildCases({ aboutWith, photosWith })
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
    db.size === cases.length && differ.length === 0 && acceptedCases >= 100 && cases.length - acceptedCases >= 300, differ.slice(0, 5).map((c) => c.label).join(' | '))
  check('today\'s rules in JavaScript give the same answers as the frozen W8 rules on every case', cases.every((c) => jsAccepts(c) === (validateWebsitePageContent(c.key, c.content) !== null)),
    cases.filter((c) => jsAccepts(c) !== (validateWebsitePageContent(c.key, c.content) !== null)).slice(0, 5).map((c) => c.label).join(' | '))
  // The W7 rules: content they accepted is still accepted; what needs W8 they refused.
  const w7Accepts = (c) => validateWebsitePageContent(c.key, c.content, W7_INPUTS.specs) !== null
  const w7Accepted = cases.filter(w7Accepts)
  const stillValid = w7Accepted.filter((c) => !db.get(cases.indexOf(c))?.accepts)
  check(`everything the W7 rules accepted is still accepted (${w7Accepted.length} of the cases)`, w7Accepted.length >= 40 && stillValid.length === 0, stillValid.slice(0, 5).map((c) => c.label).join(' | '))
  const needsW8 = (c) => ALL_NEW.some((f) => f in c.content) || (c.key === 'photos' && jsonbTextLength(c.content) > EARLIER_LIMIT)
  const needW8 = cases.filter((c, i) => db.get(i)?.accepts && needsW8(c))
  check(`the W7 rules refuse every accepted case that needs W8 (${needW8.length} cases: a new field or more than ${EARLIER_LIMIT} bytes of Photos)`,
    needW8.length >= 50 && needW8.every((c) => !w7Accepts(c)), needW8.filter(w7Accepts).slice(0, 5).map((c) => c.label).join(' | '))
  check('the W7 rules and W8 agree on every case that does not need W8', cases.every((c, i) => needsW8(c) || w7Accepts(c) === db.get(i)?.accepts),
    cases.filter((c, i) => !needsW8(c) && w7Accepts(c) !== db.get(i)?.accepts).slice(0, 5).map((c) => c.label).join(' | '))
  // The size limits to the byte, and the sizes as the database counts them.
  const sizeCases = cases.map((c, i) => ({ ...c, i })).filter((c) => c.bytes !== undefined)
  check(`sizes: the database counts exactly the bytes JavaScript counts (${sizeCases.length} contents)`, sizeCases.length >= 18 && sizeCases.every((c) => db.get(c.i)?.bytes === c.bytes && jsonbTextLength(c.content) === c.bytes),
    sizeCases.filter((c) => db.get(c.i)?.bytes !== c.bytes).map((c) => `${c.label}: ${db.get(c.i)?.bytes}`).join(' | '))
  const limitOf = (key) => websitePageSpecs[key].maxBytes
  check(`sizes: About up to ${ABOUT_LIMIT} bytes accepted and from ${ABOUT_LIMIT + 1} refused, with and without the team event; Photos up to ${PHOTOS_LIMIT} and from ${PHOTOS_LIMIT + 1}, with and without the new lists`,
    sizeCases.every((c) => db.get(c.i)?.accepts === (c.bytes <= limitOf(c.key)))
      && [['about', ABOUT_NEW], ['photos', PHOTOS_NEW]].every(([key, fields]) => [true, false].every((withNew) => [limitOf(key), limitOf(key) + 1].every((bytes) =>
        sizeCases.some((c) => c.key === key && c.bytes === bytes && fields.some((f) => f in c.content) === withNew)))))
  check(`sizes: Photos between ${EARLIER_LIMIT + 1} and ${PHOTOS_LIMIT} bytes is accepted now and was refused by the W7 rules, with and without the new lists`,
    [true, false].every((withNew) => sizeCases.some((c) => c.key === 'photos' && c.bytes > EARLIER_LIMIT && c.bytes <= PHOTOS_LIMIT
      && PHOTOS_NEW.some((f) => f in c.content) === withNew && db.get(c.i)?.accepts && !w7Accepts(c))))

  // ---- 7. The rollback still refuses, with exact counts ----
  const schema2 = schemaExport()
  const data2 = dataFingerprint()
  check('schema did not change while W8 was used', schema2 === schema1)
  const counts = rollbackCounts()
  const [n, big] = counts.split('/').map(Number)
  r = psql(rollback)
  check(`rollback with everything used: refused (${n} stored versions use a new field, ${big} are above the earlier size limit), nothing changed`,
    r.status !== 0 && r.err.includes(refusalText(counts)) && n >= 20 && big >= 2
      && schemaExport() === schema2 && dataFingerprint() === data2 && roleFingerprint() === roles0 && functionRights() === rights0 && twoFunctionsAre('w8'), `${counts} :: ${r.err}`)
  r = psql(dryRun(rollback))
  check('rollback dry run with everything used: refused the same way', r.status !== 0 && r.err.includes(refusalText(counts)) && dataFingerprint() === data2, r.err)
  r = psql(w8)
  check('W8 once more on the used database: refused by its preflight, nothing changed', r.status !== 0 && /W8 preflight failed: W8 is already applied/.test(r.err)
    && schemaExport() === schema2 && dataFingerprint() === data2, r.err)

  return { schemaBefore: sha256(schema0), schemaAfter: sha256(schema1), removed: diff.removed.length, added: diff.added.length }
}

// Valid About and Photos documents and many single faults in the new
// fields, with and without them, and contents around the size limits.
// Texts never hold a NUL or a lone surrogate (the backend refuses those
// before the database is asked).
function buildCases({ aboutWith, photosWith }) {
  const cases = []
  const add = (label, key, content, bytes) => cases.push({ label, key, content, ...(bytes === undefined ? {} : { bytes }) })
  const texts = ['', ' ', 'x', ' x', 'x ', 'x\n', '\nx', '\n', 'a\nb', 'a\n\nb', 'a \n b', 'a\n\n\nb', 'a\r\nb', 'a\rb', 'a\tb', 'a<b', 'a>b', 'a\u007fb', 'a\u0085b', 'a\u2028b', 'ñ', '\u{1F60D}', 'a\\b', 'a"b', "a'b",
    'a\u0001b', '&amp;', '$$', '%s', '1', '2025', 'valle-verde', '../x']
  const ids = ['', VIDEO[0], PHOTO[0], VIDEO[0].toUpperCase(), `${VIDEO[0]}\n`, ` ${VIDEO[0]}`, VIDEO[0].slice(1), `${VIDEO[0]}0`, VIDEO[0].replaceAll('-', ''), 'x', 'photo.jpg', 'clip.mp4', '../../x',
    'https://example.com/a.mp4', true, [VIDEO[0]], { id: VIDEO[0] }]
  const validValue = (field) => (field === TITLE ? 'A sample team day' : field === TEXT ? 'A day together.\nThank you.' : field === EVENT ? [spot(PHOTO[0], 'A')] : [recap('2025', 'A', VIDEO[0])])
  const emptyValue = (field) => (ABOUT_NEW.includes(field) ? '' : [])
  // Every document as W2 seeded it: valid, and refused with an extra field;
  // each new field is valid in its own document only.
  for (const key of W2_INPUTS.pageKeys) {
    add(`${key}: as seeded`, key, W2_INPUTS.seed[key])
    add(`${key}: extra field`, key, { ...W2_INPUTS.seed[key], extra: 'x' })
    for (const field of ALL_NEW) {
      add(`${key}: with ${field}`, key, { ...W2_INPUTS.seed[key], [field]: validValue(field) })
      add(`${key}: with an empty ${field}`, key, { ...W2_INPUTS.seed[key], [field]: emptyValue(field) })
    }
  }
  // Faults of one text field (one line or several).
  const textFaults = (prefix, key, bases, field, rule) => {
    const set = (label, v) => { for (const [name, base] of bases) add(`${prefix}.${field} (${name}): ${label}`, key, { ...structuredClone(base), [field]: v }) }
    set('null', null); set('number', 5); set('true', true); set('object', {}); set('list', ['x']); set('list of lines', ['a', 'b'])
    for (const t of texts) set(JSON.stringify(t), t)
    for (const len of [rule[1], 1, rule[2] - 1, rule[2], rule[2] + 1]) set(`length ${len}`, 'y'.repeat(len))
    set(`${rule[2]} wide characters`, WIDEST.repeat(rule[2]))
    set(`${rule[2] + 1} wide characters`, WIDEST.repeat(rule[2] + 1))
    set(`${rule[2]} characters, a line break among them`, `${'y'.repeat(rule[2] - 2)}\ny`)
    set(`${rule[2] + 1} characters, a line break among them`, `${'y'.repeat(rule[2] - 1)}\ny`)
    for (const [name, base] of bases) add(`${prefix}.${field} (${name}): left out`, key, without(structuredClone(base), [field]))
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
      if (isText(subRule)) {
        for (const t of texts) first(`${subField} ${JSON.stringify(t)}`, { ...item, [subField]: t })
        for (const len of [subRule[1], subRule[2], subRule[2] + 1]) first(`${subField} length ${len}`, { ...item, [subField]: 'y'.repeat(len) })
        if (subRule[1] > 0) first(`${subField} length ${subRule[1] - 1}`, { ...item, [subField]: 'y'.repeat(subRule[1] - 1) })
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

  // About.
  const aboutBare = structuredClone(W2_INPUTS.seed.about)
  const aboutFull = { ...aboutBare, [TITLE]: 'A sample team day', [TEXT]: 'A first line about the day.\nA second line.' }
  add('about: a team event with a title and a text', 'about', aboutFull)
  add('about: an empty team event', 'about', { ...aboutBare, [TITLE]: '', [TEXT]: '' })
  add('about: the published content of this rehearsal', 'about', aboutWith)
  add('about: the published content without the team event', 'about', without(aboutWith, ABOUT_NEW))
  const aboutBases = [['bare', aboutBare], ['with all', aboutFull]]
  textFaults('about', 'about', aboutBases, TITLE, TITLE_RULE)
  textFaults('about', 'about', aboutBases, TEXT, TEXT_RULE)
  // An earlier one-line field of About behaves as before.
  textFaults('about', 'about', aboutBases, 'motto', websitePageSpecs.about.fields.motto)
  for (const field of ['team_event', 'team_event_photos', 'team_event_title_2', 'team_event_texts', ...PHOTOS_NEW]) add(`about: unknown field ${field}`, 'about', { ...aboutFull, [field]: [] })

  // Photos.
  const photosBare = structuredClone(W2_INPUTS.seed.photos)
  const photosAll = { ...photosBare, services_more_1: pictures(3, 'A further picture'), materials_group_1: pictures(2, 'A group'), about_team_more: [spot(PHOTO[1], 'The team', 'top')],
    process_video: [video(VIDEO[1], 'Process', 'On site')], [LAST_OF_W7]: [review(VIDEO[0], 'A sample client', 'A sample project', 'A sample line said in the video.')],
    [EVENT]: pictures(4, 'The team at a table'), [YEARS]: [recap('2025', 'A first line.\nA second line.', VIDEO[0]), recap('2024', '', VIDEO[1]), recap('2023', 'A message only.')] }
  add('photos: team event pictures and years beside the earlier lists', 'photos', photosAll)
  add('photos: both new lists empty', 'photos', { ...photosAll, [EVENT]: [], [YEARS]: [] })
  add('photos: without the W8 lists', 'photos', without(photosAll, PHOTOS_NEW))
  add('photos: the published content of this rehearsal', 'photos', photosWith)
  add('photos: the published content without the W8 lists', 'photos', without(photosWith, PHOTOS_NEW))
  for (const field of PHOTOS_NEW) {
    const most = photoRule(field)[2]
    const fill = (n) => (field === EVENT ? pictures(n) : years(n))
    add(`photos: without ${field} only`, 'photos', without(photosAll, [field]))
    add(`photos: as seeded, with ${field} only, full`, 'photos', { ...photosBare, [field]: fill(most) })
    add(`photos: as seeded, with ${field} only, one too many`, 'photos', { ...photosBare, [field]: fill(most + 1) })
  }
  add('photos: the same picture in the team event and among the further team pictures', 'photos', { ...photosAll, [EVENT]: [spot(PHOTO[1], 'The team')] })
  add('photos: the same video for a year and behind Process', 'photos', { ...photosAll, [YEARS]: [recap('2025', '', VIDEO[1])] })
  add('photos: a year whose video is a photo ID (the same form of ID)', 'photos', { ...photosAll, [YEARS]: [recap('2025', '', PHOTO[0])] })
  add('photos: a year entry behind Process', 'photos', { ...photosAll, process_video: [recap('2025', '', VIDEO[0])] })
  add('photos: a year entry as the Home video', 'photos', { ...photosAll, home_video: [recap('2025', '', VIDEO[0])] })
  add('photos: a year entry among the video reviews', 'photos', { ...photosAll, [LAST_OF_W7]: [recap('2025', '', VIDEO[0])] })
  add('photos: a year entry among the further team pictures', 'photos', { ...photosAll, about_team_more: [recap('2025', '', VIDEO[0])] })
  add('photos: a video review among the years', 'photos', { ...photosAll, [YEARS]: [review(VIDEO[0])] })
  add('photos: a video entry among the team event pictures', 'photos', { ...photosAll, [EVENT]: [video(VIDEO[0])] })
  const bases = [['bare', photosBare], ['with all', photosAll]]
  listFaults('photos', 'photos', bases, EVENT, EVENT_RULE, spot(PHOTO[0], 'A', 'left'), unused)
  listFaults('photos', 'photos', bases, YEARS, YEARS_RULE, recap('2025', 'A sample message.', VIDEO[0]), () => recap('2024'))
  // The earlier lists behave as before, with and without the new fields.
  listFaults('photos', 'photos', bases, 'about_team_more', photoRule('about_team_more'), spot(PHOTO[0], 'A', 'left'), unused)
  listFaults('photos', 'photos', bases, LAST_OF_W7, photoRule(LAST_OF_W7), review(VIDEO[0], 'A sample client', 'A sample project', 'A sample line.'), () => review('', 'Another client'))
  for (const field of ['year_recaps_2', 'year_recaps_1', 'year_recap', 'years', 'recaps', 'about_team_event_2', 'about_team_events', 'team_event', ...ABOUT_NEW]) {
    add(`photos: unknown field ${field}`, 'photos', { ...photosAll, [field]: [] })
  }
  for (const field of [YEARS, 'years']) add(`reviews: field ${field}`, 'reviews', { ...W2_INPUTS.seed.reviews, [field]: [] })

  // Around the size limits, to the byte.
  for (const bytes of [8000, ABOUT_LIMIT - 1, ABOUT_LIMIT, ABOUT_LIMIT + 1, 20000]) add(`about size: exactly ${bytes} bytes, with a team event`, 'about', sized(aboutFull, 'about', bytes), bytes)
  for (const bytes of [ABOUT_LIMIT, ABOUT_LIMIT + 1]) add(`about size: exactly ${bytes} bytes, no team event`, 'about', sized(aboutBare, 'about', bytes), bytes)
  const photosEarlier = { ...without(photosAll, PHOTOS_NEW), ...structuredClone(FULLEST_EARLIER) }
  for (const bytes of [EARLIER_LIMIT - 1, EARLIER_LIMIT, EARLIER_LIMIT + 1, 80000, PHOTOS_LIMIT, PHOTOS_LIMIT + 1]) {
    add(`photos size: exactly ${bytes} bytes, every list as W7 allows it, no new list`, 'photos', sized(photosEarlier, 'photos', bytes), bytes)
  }
  const photosLarge = { ...photosAll, ...structuredClone(FULLEST) }
  for (const bytes of [60000, EARLIER_LIMIT, EARLIER_LIMIT + 1, 80000, PHOTOS_LIMIT - 2, PHOTOS_LIMIT - 1, PHOTOS_LIMIT, PHOTOS_LIMIT + 1, PHOTOS_LIMIT + 2, 120000]) {
    add(`photos size: exactly ${bytes} bytes, every list at its most`, 'photos', sized(photosLarge, 'photos', bytes), bytes)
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
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before W8 ${summary.schemaBefore.slice(0, 12)}, after W8 ${summary.schemaAfter.slice(0, 12)} (${summary.removed} lines replaced by ${summary.added})` : ''}`)
process.exitCode = failed.length ? 1 : 0
