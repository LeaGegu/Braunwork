// Rehearses the "two or three" Build Journey script (P7: a journey may be
// switched on with a before/after pair, or with at least two of its three
// stages) and its rollback in a THROWAWAY container.
//
//   node tools/projects-sql/rehearse-p7.mjs
//
// Needs the running container bw-rehearsal-db at the state after W7 (the
// project films, the project order and the video reviews applied; the
// draft check with its P5 text) and P7 not applied: as the shared-stage
// runner's rehearsal leaves it after P37. It refuses any other container
// and never opens a network connection: every statement goes through
// `docker exec bw-rehearsal-db psql`. Fake data only. Never the local
// Supabase stack, never the shared database.
//
// Steps: three fake projects with photos, a film, drafts and published
// copies that HAVE journeys (three stages switched on; partial ones
// switched off), so that "no stored row changed" means something -> before
// P7 a journey with two stages or the pair alone cannot be switched on ->
// P7 refuses while a stored journey is switched on without its three stages
// (put there past the draft check, as the superuser of the throwaway
// database) -> P7 dry run (nothing may change) -> P7 (the text of the one
// function, nothing else; every stored row as before) -> a second run is
// refused -> what people can and cannot save now, compared with the rules
// of shared/projectWebsiteSpec.js on 31,250 journeys -> publishing, the
// published copy, the photo guard -> rollback refused while a journey is
// switched on with fewer than three stages (draft or published copy) ->
// rollback gives the schema before P7, byte for byte, and keeps the stored
// journeys -> P7 again -> rollback. Leaves P7 NOT applied and the three
// fake projects with their journeys (three stages on; partial ones off),
// so that the runner's rehearsal
// (tools/shared-db/apply.mjs --rehearsal --auto-go --from=P38) can follow.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { projectJourneyKeys, projectJourneyNoteKeys, projectWebsiteLimits, validateProjectWebsite } from '../../shared/projectWebsiteSpec.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const P5_FILE = 'backend/sql/p5_project_films.sql'
const P7_FILE = 'backend/sql/p7_project_journey_two.sql'
const P7_ROLLBACK_FILE = 'backend/sql/p7_project_journey_two_rollback.sql'
const P5_TEXT = '7909b7ea81212b06fdc8e287d1a001b1'
const P7_TEXT = '43762c13c77cd540732afa04865b1c60'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const EDITOR = '22222222-2222-4222-8222-222222222222' // staff; a project editor here
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 700) }) }
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')
const md5 = (text) => crypto.createHash('md5').update(text).digest('hex')
const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8')

function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true })
  return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
// One psql session as postgres (or as the superuser of the throwaway database).
const psql = (sql, user = 'postgres') => docker(['exec', '-i', CONTAINER, 'psql', '-U', user, '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], sql)
const value = (sql) => { const r = psql(sql); if (r.status !== 0) throw new Error(r.err.trim()); return r.out.trim() }
const lit = (text) => `'${String(text).replaceAll("'", "''")}'`
const dryRun = (text) => {
  const changed = text.replace(/\nCOMMIT; {3}-- ROLLBACK; for a dry run\n$/, '\nROLLBACK;\n')
  if (changed === text) throw new Error('the final COMMIT line was not found')
  return changed
}

// Asks the way the API does (see rehearse-p1.mjs): `who` is 'anon',
// 'service_role' or a person's id (role authenticated). Answers
// { ok, out, notices } or { ok: false, code, message }.
function as(who, sql) {
  const role = who === 'anon' || who === 'service_role' ? who : 'authenticated'
  const claims = JSON.stringify(role === 'authenticated' ? { sub: who, role } : { role })
  const r = docker(['exec', '-i', CONTAINER, 'psql', '-U', 'authenticator', '-h', '127.0.0.1', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
    `\\set VERBOSITY verbose\nSET request.jwt.claims = ${lit(claims)};\nSET ROLE ${role};\n${sql}`)
  if (r.status === 0) return { ok: true, out: r.out.trim(), notices: r.err }
  return { ok: false, code: /ERROR:\s+([0-9A-Z]{5}):/.exec(r.err)?.[1] ?? 'unknown', message: r.err.trim().split('\n')[0] }
}
const refused = (answer, code, pattern) => answer.ok === false && answer.code === code && (!pattern || pattern.test(answer.message))
const tell = (answer) => (answer.ok ? `accepted: ${answer.out.slice(0, 200)}` : `${answer.code} ${answer.message}`)

const schemaExport = () => {
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=p7rehearsal'])
  if (r.status !== 0) throw new Error(r.err)
  return r.out
}
const tableList = () => value(`SELECT string_agg(format('%I.%I', schemaname, tablename), ',' ORDER BY schemaname, tablename)
  FROM pg_catalog.pg_tables WHERE schemaname IN ('public', 'braunwork_private')`).split(',')
const dataFingerprint = (tables) => value(`SELECT md5(concat_ws('|',\n${tables.map((t) =>
  `(SELECT md5(coalesce(string_agg(x::text, E'\\n' ORDER BY x::text), '')) FROM ${t} AS x)`).join(',\n')}))`)
const roleFingerprint = () => value(`SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s', r.rolname, m.rolname, g.rolname, am.admin_option, am.inherit_option, am.set_option), E'\\n'
  ORDER BY r.rolname, m.rolname, g.rolname), '')) || '/' || (SELECT string_agg(format('%s:%s', n.nspname, n.nspacl), ',' ORDER BY n.nspname) FROM pg_namespace AS n WHERE n.nspname IN ('public', 'braunwork_private'))
  || '/' || (SELECT md5(string_agg(format('%s|%s|%s|%s|%s', rolname, rolsuper, rolcanlogin, rolbypassrls, rolinherit), ',' ORDER BY rolname)) FROM pg_roles)
  FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member JOIN pg_roles AS g ON g.oid = am.grantor`)
// The function itself: everything but its text; and its text.
const STAMP = "'braunwork_private.project_website_stamp()'::regprocedure"
const stampSettings = () => value(`SELECT concat_ws('|', proowner::regrole, proacl, proconfig, prosecdef, provolatile, prorettype::regtype, prolang,
  has_function_privilege('anon', oid, 'EXECUTE'), has_function_privilege('authenticated', oid, 'EXECUTE'), has_function_privilege('service_role', oid, 'EXECUTE'),
  (SELECT string_agg(tgrelid::regclass || ':' || tgname, ',') FROM pg_trigger WHERE tgfoid = p.oid)) FROM pg_proc AS p WHERE oid = ${STAMP}`)
const stampText = () => value(`SELECT md5(replace(prosrc, E'\\r', '')) FROM pg_proc WHERE oid = ${STAMP}`)
const otherFunctions = () => value(`SELECT count(*) || '/' || md5(string_agg(format('%s|%s|%s|%s|%s|%s', p.oid::regprocedure, p.proowner, p.proacl, p.proconfig, p.prosecdef, md5(p.prosrc)), E'\\n' ORDER BY p.oid))
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'braunwork_private') AND p.oid <> ${STAMP}`)
// Every table: columns, grants, row-level security, triggers (not the
// links' internal ones), policies, constraints.
const tableShapes = () => value(`SELECT md5(string_agg(concat_ws('/', c.oid::regclass, c.relacl, c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || a.atttypid::regtype || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum) FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT string_agg(t.tgname || '>' || t.tgfoid::regprocedure || t.tgenabled::text, ',' ORDER BY t.tgname) FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal),
  (SELECT string_agg(p.polname || '=' || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '=' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') || p.polroles::text, ',' ORDER BY p.polname) FROM pg_policy AS p WHERE p.polrelid = c.oid),
  (SELECT string_agg(k.conname || '=' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint AS k WHERE k.conrelid = c.oid)),
  E'\\n' ORDER BY c.oid)) FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r'`)
const leftovers = () => value("SELECT count(*) FROM pg_class WHERE relname IN ('p3_selftest', 'p4_selftest', 'p5_selftest', 'p7_selftest')")
// The stored journeys: drafts with one / published copies with one / drafts
// and published copies whose journey is switched on with fewer than three
// stages (which only P7 allows).
const LOOSE = (table) => `(SELECT count(*) FROM public.${table} AS w WHERE (w.content #> '{journey,shown}') = 'true'::jsonb
  AND (SELECT count(*) FROM (VALUES (w.content #>> '{journey,plan}'), (w.content #>> '{journey,site}'), (w.content #>> '{journey,turnover}')) AS s(id) WHERE s.id IS NOT NULL) < 3)`
const journeysStored = () => value(`SELECT concat_ws('/', (SELECT count(*) FROM public.project_website), (SELECT count(*) FROM public.project_published),
  (SELECT count(*) FROM public.project_website WHERE content ? 'journey'), (SELECT count(*) FROM public.project_published WHERE content ? 'journey'),
  ${LOOSE('project_website')}, ${LOOSE('project_published')})`)
// The lines two texts do not share (each line counted as often as it occurs).
const lineDiff = (before, after) => {
  const count = (text) => { const m = new Map(); for (const l of text.split('\n')) m.set(l, (m.get(l) ?? 0) + 1); return m }
  const a = count(before)
  const b = count(after)
  const removed = []
  const added = []
  for (const [l, n] of a) for (let i = 0; i < n - (b.get(l) ?? 0); i += 1) removed.push(l)
  for (const [l, n] of b) for (let i = 0; i < n - (a.get(l) ?? 0); i += 1) added.push(l)
  return { removed, added }
}
// The function text inside a script (what the database stores as its source).
const bodyOf = (script) => /\nAS \$\$(\n[\s\S]*?\nEND\n)\$\$;\n/.exec(script)?.[1] ?? ''

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const p7 = read(P7_FILE)
  const rollback = read(P7_ROLLBACK_FILE)
  const p5 = read(P5_FILE)
  if (p7.includes('\r') || rollback.includes('\r')) throw new Error('the P7 files must have LF line endings')
  check('the files: P5 holds the P5 function text, P7 the P7 text; the rollback holds the P5 text character for character',
    md5(bodyOf(p5)) === P5_TEXT && md5(bodyOf(p7)) === P7_TEXT && bodyOf(rollback) !== '' && bodyOf(rollback) === bodyOf(p5), `${md5(bodyOf(p5))} ${md5(bodyOf(p7))}`)

  const start = value(`SELECT concat_ws('/', to_regclass('public.project_website') IS NOT NULL AND to_regclass('public.project_published') IS NOT NULL,
    to_regclass('public.project_videos') IS NOT NULL, to_regclass('public.project_website_order') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE (id = ${lit(ADMIN)} AND role = 'admin' AND is_active) OR (id = ${lit(EDITOR)} AND role = 'staff' AND is_active)),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%')`)
  if (start !== 't/t/t/2/t') throw new Error(`the container must have the project website side, the films, the project order and the two fake staff rows (found ${start}); create a fresh one`)
  if (stampText() !== P5_TEXT) throw new Error('the draft check does not have its P5 text (P7 applied already, or the films not applied?); roll P7 back in the container or create a fresh one')

  // Fake projects, photos, a film, drafts and published copies, made the
  // way the application makes them. (Throwaway container only: the website
  // tables and the project tables are emptied first.)
  const emptiedFirst = psql(`DELETE FROM public.project_published;\nDELETE FROM public.project_website;
    DO $$ BEGIN IF to_regclass('public.project_customer_links') IS NOT NULL THEN EXECUTE 'DELETE FROM public.project_customer_links'; END IF; END $$;
    DELETE FROM public.project_videos;\nDELETE FROM public.project_photos;\nDELETE FROM public.projects;\nDELETE FROM public.project_editors;`)
  if (emptiedFirst.status !== 0) throw new Error(`could not empty the project tables of the throwaway database: ${emptiedFirst.err}`)
  const make = (who, sql) => { const r = as(who, sql); if (!r.ok) throw new Error(`fixture failed: ${tell(r)}`); return r.out }
  const house = make(ADMIN, `INSERT INTO public.projects (name, project_type, location, description, internal_notes, status)
    VALUES ('Rehearsal house', 'residential_construction', 'Lot 5, Private Street, Imus', 'Internal description.', 'Staff only note.', 'completed') RETURNING id;`)
  const shop = make(ADMIN, `INSERT INTO public.projects (name, project_type, location, description, internal_notes, status)
    VALUES ('Rehearsal shop', 'commercial_installation', 'Unit 5, Rehearsal Mall', 'Internal description.', 'Staff only note.', 'completed') RETURNING id;`)
  const other = make(ADMIN, `INSERT INTO public.projects (name, project_type, internal_notes) VALUES ('Rehearsal other', 'other', '') RETURNING id;`)
  make(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(EDITOR)});`)
  const addPhotos = (project, count) => {
    const ids = Array.from({ length: count }, () => crypto.randomUUID())
    for (const id of ids) make(EDITOR, `INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (${lit(id)}, ${lit(project)}, 1600, 1200, 245000);`)
    return ids
  }
  const [a, b, c, d, e, spare] = addPhotos(house, 6)
  const [p, q, s, t] = addPhotos(shop, 4)
  const [x1, x2] = addPhotos(other, 2)
  const stranger = crypto.randomUUID() // a photo id that is not chosen (and does not exist)
  const film = crypto.randomUUID()
  make(EDITOR, `INSERT INTO public.project_videos (id, project_id, width, height, seconds, bytes) VALUES (${lit(film)}, ${lit(house)}, 1600, 900, 64, 3800000);`)

  // The house: seven fields and its film (a journey is added per case).
  const content = (changes = {}) => ({ title: 'A house in Imus', description: 'Two storeys.', category: 'residential_construction', location: 'Imus, Cavite', year: 2026,
    cover_photo_id: a, photo_ids: [a, b, c, d, e], video: { id: film, seconds: 64 }, ...changes })
  const shopContent = (changes = {}) => ({ title: 'A shop in the mall', description: 'A small shop.', category: 'commercial_installation', location: 'Pasig City', year: null,
    cover_photo_id: p, photo_ids: [p, q, s, t], ...changes })
  const otherContent = { title: 'Something else', description: '', category: 'other', location: '', year: null, cover_photo_id: x1, photo_ids: [x1, x2] }
  const notes = (written = {}) => ({ plan: '', site: '', turnover: '', compare: '', ...written })
  const journey = (changes = {}) => ({ plan: null, site: null, turnover: null, before: null, after: null, shown: false, notes: notes(), ...changes })
  const json = (x) => `${lit(typeof x === 'string' ? x : JSON.stringify(x))}::jsonb`
  const saveDraft = (who, x, project = house) => as(who, `UPDATE public.project_website SET content = ${json(x)} WHERE project_id = ${lit(project)} RETURNING updated_by;`)
  const republish = (who, x, project = house) => as(who, `UPDATE public.project_published SET content = ${json(x)} WHERE project_id = ${lit(project)} RETURNING slug;`)
  const draftOf = (project = house) => JSON.parse(value(`SELECT content::text FROM public.project_website WHERE project_id = ${lit(project)}`))
  const publishedOf = (project = house) => JSON.parse(value(`SELECT content::text FROM public.project_published WHERE project_id = ${lit(project)}`))
  const canon = (x) => JSON.stringify(x, (key, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([k1], [k2]) => (k1 < k2 ? -1 : 1))) : v))
  const same = (x, y) => canon(x) === canon(y)

  // What is stored before P7: the house with all three stages and the pair,
  // switched on (draft and published copy, with its film); the shop's
  // published copy with the pair alone, switched off, and its draft with
  // two stages and a description, switched off; a third draft without a
  // journey.
  const threeOn = content({ journey: journey({ plan: a, site: b, turnover: c, before: d, after: e, shown: true,
    notes: notes({ plan: 'Drawings and permits.', site: 'Structure and roofing.', turnover: 'Keys handed over.', compare: 'The same corner, a year apart.' }) }) })
  const pairOff = shopContent({ journey: journey({ before: q, after: p }) })
  const twoOff = shopContent({ journey: journey({ plan: q, site: s, notes: notes({ site: 'Photos to follow.' }) }) })
  make(EDITOR, `INSERT INTO public.project_website (project_id, content) VALUES (${lit(house)}, ${json(threeOn)});`)
  make(ADMIN, `INSERT INTO public.project_published (project_id, slug, content) VALUES (${lit(house)}, 'a-house-in-imus', ${json(threeOn)});`)
  make(EDITOR, `INSERT INTO public.project_website (project_id, content) VALUES (${lit(shop)}, ${json(pairOff)});`)
  make(ADMIN, `INSERT INTO public.project_published (project_id, slug, content) VALUES (${lit(shop)}, 'a-shop-in-the-mall', ${json(pairOff)});`)
  const shopDraft = saveDraft(EDITOR, twoOff, shop)
  if (!shopDraft.ok) throw new Error(`fixture failed: ${tell(shopDraft)}`)
  make(EDITOR, `INSERT INTO public.project_website (project_id, content) VALUES (${lit(other)}, ${json(otherContent)});`)

  const tables0 = tableList()
  const schema0 = schemaExport()
  const roles0 = roleFingerprint()
  const settings0 = stampSettings()
  const others0 = otherFunctions()
  const shapes0 = tableShapes()
  check('before P7: the draft check has its P5 text; no API role may call it; exactly the one draft trigger uses it',
    /^postgres\|\{postgres=X\/postgres\}\|\{"search_path=\\"\\""\}\|f\|v\|trigger\|\d+\|f\|f\|f\|project_website:project_website_stamp$/.test(settings0) && stampText() === P5_TEXT, settings0)
  check('before P7: stored are 3 drafts and 2 published copies; 2 drafts and 2 published copies have a journey (three stages switched on; partial ones switched off); none is switched on with fewer than three stages',
    journeysStored() === '3/2/2/2/0/0', journeysStored())

  // ---- 0. Before P7 (the database as it is after W7) ----
  const twoStagesOn = content({ journey: journey({ plan: a, site: b, shown: true }) })
  const pairAloneOn = content({ journey: journey({ before: d, after: e, shown: true }) })
  const earlyTwo = saveDraft(EDITOR, twoStagesOn)
  const earlyPair = saveDraft(EDITOR, pairAloneOn)
  check('before P7: a journey with two stages, or with the pair alone, cannot be switched on (23514, which the backend turns into a plain hint); the draft stays',
    refused(earlyTwo, '23514', /website details of the project are invalid/) && refused(earlyPair, '23514', /website details of the project are invalid/) && same(draftOf(), threeOn), `${tell(earlyTwo)} ${tell(earlyPair)}`)
  const data1 = dataFingerprint(tables0)

  // A journey that the P5 text does not allow, put past the draft check as
  // the superuser of the throwaway database (nobody can store one through
  // the API): P7 must refuse to run, and nothing may change.
  const past = (shown) => psql(`SET session_replication_role = replica;
    UPDATE public.project_website SET content = jsonb_set(content, '{journey,shown}', '${shown}'::jsonb) WHERE project_id = ${lit(shop)};`, 'supabase_admin')
  const forced = past('true')
  let r = psql(dryRun(p7))
  const refusedDry = forced.status === 0 && journeysStored() === '3/2/2/2/1/0' && r.status !== 0 && /P7 preflight failed: a stored journey is switched on without its three stages/.test(r.err)
  r = psql(p7)
  const refusedReal = r.status !== 0 && /P7 preflight failed: a stored journey is switched on without its three stages/.test(r.err) && stampText() === P5_TEXT && schemaExport() === schema0
  const forcedBack = past('false')
  check('before P7: while a stored journey is switched on without its three stages (put there past the draft check), P7 refuses to run, also as a dry run, and changes nothing; with that journey as before, every stored row is as before',
    refusedDry && refusedReal && forcedBack.status === 0 && journeysStored() === '3/2/2/2/0/0' && dataFingerprint(tables0) === data1 && same(draftOf(shop), twoOff), `${forced.err} ${r.err} ${forcedBack.err}`)

  // ---- 1. Dry run ----
  r = psql(dryRun(p7))
  check('P7 dry run: exit 0 (preflight, change, self-test and post-checks passed)', r.status === 0, r.err)
  check('P7 dry run: schema, every stored row, the roles and the function text unchanged; no temporary table left',
    schemaExport() === schema0 && dataFingerprint(tables0) === data1 && roleFingerprint() === roles0 && tableList().join() === tables0.join() && stampText() === P5_TEXT && leftovers() === '0')

  // ---- 2. Apply ----
  r = psql(p7)
  check('P7: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  const diff = lineDiff(schema0, schema1)
  const p5Lines = new Set(bodyOf(p5).split('\n'))
  const p7Lines = new Set(bodyOf(p7).split('\n'))
  check('P7: the function has the P7 text of the file', stampText() === P7_TEXT)
  check(`P7: the schema differs only inside that one function (${diff.removed.length} line(s) gone, ${diff.added.length} new; each a line of the old or of the new function text; 3 and 5 expected)`,
    schema1 !== schema0 && diff.removed.length === 3 && diff.added.length === 5
    && diff.removed.every((l) => p5Lines.has(l) && !p7Lines.has(l)) && diff.added.every((l) => p7Lines.has(l) && !p5Lines.has(l)), JSON.stringify(diff).slice(0, 600))
  check('P7: owner, rights and settings of the function unchanged; still used by the one draft trigger only', stampSettings() === settings0, stampSettings())
  check('P7: no function added or removed; every other function unchanged (text, owner, rights, settings)', otherFunctions() === others0)
  check('P7: every table keeps its columns, grants, policies, row-level security, triggers and rules; no table added', tableShapes() === shapes0 && tableList().join() === tables0.join())
  check('P7: roles, role memberships and schema grants unchanged', roleFingerprint() === roles0)
  check('P7: every stored row of every table unchanged (the drafts and published copies with their journeys, projects, photos, the film, staff, inquiries, website, customers, activity)',
    dataFingerprint(tables0) === data1 && same(draftOf(), threeOn) && same(publishedOf(), threeOn) && same(draftOf(shop), twoOff) && same(publishedOf(shop), pairOff) && same(draftOf(other), otherContent)
    && journeysStored() === '3/2/2/2/0/0', journeysStored())
  check('P7: no temporary table left', leftovers() === '0')
  r = psql(p7)
  const again = r.status !== 0 && /P7 preflight failed: the rule is already applied/.test(r.err)
  r = psql(dryRun(p7))
  check('P7 a second time: refused by its preflight (also as a dry run), nothing changed', again && r.status !== 0 && /P7 preflight failed: the rule is already applied/.test(r.err)
    && schemaExport() === schema1 && dataFingerprint(tables0) === data1, r.err)

  // ---- 3. What can be saved ----
  check('the stored drafts and published copies are still valid: saving and publishing each of them again as it is works',
    saveDraft(EDITOR, threeOn).ok && republish(ADMIN, threeOn).ok && saveDraft(EDITOR, pairOff, shop).ok && republish(ADMIN, pairOff, shop).ok && saveDraft(EDITOR, twoOff, shop).ok
    && saveDraft(EDITOR, otherContent, other).ok && same(draftOf(), threeOn) && same(publishedOf(), threeOn) && same(draftOf(shop), twoOff) && same(publishedOf(shop), pairOff))
  const longest = 'x'.repeat(projectWebsiteLimits.journeyNote)
  const good = {
    // What P7 allows.
    'two stages (bare shell and build-out), switched on': journey({ plan: a, site: b, shown: true }),
    'two stages (bare shell and turnover), switched on': journey({ plan: a, turnover: c, shown: true }),
    'two stages (build-out and turnover), switched on, with descriptions': journey({ site: b, turnover: c, shown: true, notes: notes({ site: 'Structure and roofing.', turnover: 'Keys handed over.' }) }),
    'the pair alone, switched on': journey({ before: d, after: e, shown: true }),
    'the pair alone, switched on, with its description': journey({ before: d, after: e, shown: true, notes: notes({ compare: 'The same corner, a year apart.' }) }),
    'one stage and the pair, switched on': journey({ turnover: c, before: d, after: e, shown: true }),
    'one stage and the pair, switched on; after is also that stage': journey({ turnover: c, before: d, after: c, shown: true }),
    'two stages and the pair, switched on': journey({ plan: a, turnover: c, before: d, after: e, shown: true }),
    'two stages, switched on, with a description of the stage that has no photo': journey({ plan: a, site: b, shown: true, notes: notes({ turnover: 'To follow.' }) }),
    // What was allowed before and still is.
    'three stages, switched on, no pair, no description': journey({ plan: a, site: b, turnover: c, shown: true }),
    'five places, switched on, four descriptions': threeOn.journey,
    'three stages, switched off': journey({ plan: a, site: b, turnover: c }),
    'two stages, switched off': journey({ plan: b, turnover: a }),
    'one stage, switched off': journey({ site: e }),
    'the pair only, switched off': journey({ before: d, after: e }),
    'a description only, no photo yet, switched off': journey({ notes: notes({ site: 'Photos to follow.' }) }),
    'descriptions of exactly the longest length, two stages switched on': journey({ plan: a, site: b, shown: true, notes: notes({ plan: longest, compare: longest }) }),
  }
  const goodAnswers = Object.entries(good).map(([label, j]) => { const x = content({ journey: j }); const answer = saveDraft(EDITOR, x); return [label, answer, answer.ok && same(draftOf(), x)] })
  check(`rules: ${goodAnswers.length} journeys are accepted and stored exactly as sent (by a project editor, next to the film)`, goodAnswers.every(([, answer, stored]) => answer.ok && answer.out === EDITOR && stored),
    goodAnswers.filter(([, answer, stored]) => !answer.ok || !stored).map(([label, answer]) => `${label}: ${tell(answer)}`).join(' ; '))
  check('rules: the shared rules accept each of them as sent too', Object.values(good).every((j) => { const { value: v, errors } = validateProjectWebsite(content({ journey: j })); return Object.keys(errors).length === 0 && same(v.journey, j) }),
    Object.entries(good).filter(([, j]) => { const { value: v, errors } = validateProjectWebsite(content({ journey: j })); return !(Object.keys(errors).length === 0 && same(v.journey, j)) }).map(([label]) => label).join(' ; '))
  const withoutFilm = (() => { const x = content({ journey: good['the pair alone, switched on'] }); delete x.video; return x })()
  const noFilm = saveDraft(EDITOR, withoutFilm)
  check('rules: the same without a film (eight fields) is accepted too', noFilm.ok && same(draftOf(), withoutFilm) && Object.keys(draftOf()).length === 8, tell(noFilm))
  const kept = twoStagesOn
  saveDraft(EDITOR, kept)
  const on = (changes = {}) => journey({ plan: a, site: b, shown: true, ...changes })
  const drop = (x, key) => { const copy = { ...x }; delete copy[key]; return copy }
  const bad = {
    // The switch: what P7 still does not allow.
    'one stage (bare shell), switched on': journey({ plan: a, shown: true }), 'one stage (build-out), switched on': journey({ site: b, shown: true }),
    'one stage (turnover), switched on': journey({ turnover: c, shown: true }),
    'one stage and its description, switched on': journey({ turnover: c, shown: true, notes: notes({ turnover: 'Keys handed over.' }) }),
    'a description only, switched on': journey({ shown: true, notes: notes({ plan: 'Soon.' }) }), 'four descriptions only, switched on': journey({ shown: true, notes: notes({ plan: 'a', site: 'b', turnover: 'c', compare: 'd' }) }),
    'nothing in it, switched on': journey({ shown: true }), 'nothing in it': journey(),
    'one stage and a before without an after, switched on': journey({ plan: a, before: d, shown: true }), 'a before alone, switched on': journey({ before: d, shown: true }),
    'an after alone, switched on': journey({ after: e, shown: true }), 'the same photo before and after, switched on': journey({ before: d, after: d, shown: true }),
    'two stages with the same photo, switched on': journey({ plan: a, site: a, shown: true }), 'two stages, one photo not chosen, switched on': journey({ plan: a, site: spare, shown: true }),
    'two stages, one photo that does not exist, switched on': journey({ plan: a, turnover: stranger, shown: true }), 'the pair with a photo not chosen, switched on': journey({ before: d, after: spare, shown: true }),
    // The form, as before.
    'the earlier form (the five places only), two stages': { plan: a, site: b, turnover: null, before: null, after: null },
    'the switch missing': drop(on(), 'shown'), 'the descriptions missing': drop(on(), 'notes'), 'a place missing': drop(on(), 'after'),
    'an eighth key': { ...on(), extra: null }, 'a wrong place name': { ...drop(on(), 'turnover'), handover: c },
    'a list instead of the journey': [a, b], 'a text instead of the journey': a, 'null as the journey': null, 'a number as the journey': 5,
    'the switch as the text "true"': on({ shown: 'true' }), 'the switch as the number 1': on({ shown: 1 }), 'the switch as null': on({ shown: null }), 'the switch as a list': on({ shown: [true] }),
    // The descriptions, as before.
    'the descriptions as a list': on({ notes: ['a', 'b', 'c', 'd'] }), 'the descriptions as null': on({ notes: null }),
    'a description missing': on({ notes: drop(notes(), 'compare') }), 'a fifth description': on({ notes: { ...notes(), after: '' } }),
    'a number as a description': on({ notes: notes({ plan: 5 }) }), 'a description one character too long': on({ notes: notes({ plan: `${longest}x` }) }),
    'a description with a space in front': on({ notes: notes({ plan: ' Drawings.' }) }), 'a description with a line break': on({ notes: notes({ plan: 'one\ntwo' }) }),
    // The places, as before.
    'something that is not a photo id': on({ turnover: 'turnover.webp' }), 'an id in capital letters': on({ turnover: c.toUpperCase() }), 'a list as a place': on({ turnover: [c] }),
    'the same photo for bare shell and turnover': on({ turnover: a }), 'before without after': on({ before: d }), 'after without before': on({ after: d }),
  }
  const badAnswers = Object.entries(bad).map(([label, j]) => [label, saveDraft(EDITOR, content({ journey: j }))])
  check(`rules: ${badAnswers.length} wrong journeys are each refused (23514), one stage switched on and a description only switched on among them`, badAnswers.every(([, answer]) => refused(answer, '23514')),
    badAnswers.filter(([, answer]) => !refused(answer, '23514')).map(([label, answer]) => `${label}: ${tell(answer)}`).join(' ; '))
  check('rules: the shared rules take none of them as sent either', Object.entries(bad).every(([, j]) => { const { value: v, errors } = validateProjectWebsite(content({ journey: j })); return Object.keys(errors).length > 0 || v.journey === undefined || !same(v.journey, j) }),
    Object.entries(bad).filter(([, j]) => { const { value: v, errors } = validateProjectWebsite(content({ journey: j })); return Object.keys(errors).length === 0 && v.journey !== undefined && same(v.journey, j) }).map(([label]) => label).join(' ; '))
  const oldRules = {
    'a tenth field next to a journey and a film': { ...kept, internal_notes: 'x' }, 'a missing field next to a journey': drop(kept, 'location'), 'a list instead of fields': '[]', 'nothing': 'null',
    'a journey photo taken out of the chosen photos': { ...kept, photo_ids: [a, c, d, e] }, 'a cover that is not chosen': { ...kept, cover_photo_id: spare }, 'a padded title': { ...kept, title: ' padded ' },
    'a film that is not the project\'s own': { ...kept, video: { id: crypto.randomUUID(), seconds: 64 } }, 'the film with another length': { ...kept, video: { id: film, seconds: 65 } },
  }
  const oldAnswers = Object.entries(oldRules).map(([label, x]) => [label, saveDraft(ADMIN, x)])
  check(`rules: the earlier rules still hold next to a journey with two stages (${oldAnswers.length} wrong shapes, each 23514)`, oldAnswers.every(([, answer]) => refused(answer, '23514')),
    oldAnswers.filter(([, answer]) => !refused(answer, '23514')).map(([label, answer]) => `${label}: ${tell(answer)}`).join(' ; '))
  check('rules: nothing was saved by the refused attempts', same(draftOf(), kept))

  // Every way to fill the five places with nothing, one of three chosen
  // photos or a photo that is not chosen; the switch off and on; five sets
  // of descriptions (none, one, the longest allowed, one character too
  // long, one with a space in front): the database decides as the shared
  // rules do. "Accepted" by the rules means: no error, and what would be
  // stored is exactly what was sent. A statement tries a part of them
  // (each in its own sub-transaction) and reports a string of 1 (accepted)
  // and 0 (refused).
  const options = [null, a, b, c, spare]
  const fills = []
  for (let n = 0; n < options.length ** projectJourneyKeys.length; n += 1) {
    let rest = n
    fills.push(Object.fromEntries(projectJourneyKeys.map((key) => { const pick = options[rest % options.length]; rest = Math.floor(rest / options.length); return [key, pick] })))
  }
  const switches = [false, true]
  const noteSets = [notes(), notes({ site: 'Structure and roofing.' }), notes({ plan: longest, compare: longest }), notes({ turnover: `${longest}x` }), notes({ compare: ' The same corner.' })]
  if (noteSets.some((set) => Object.keys(set).join() !== projectJourneyNoteKeys.join())) throw new Error('the sets of descriptions do not have the four names of the rules')
  const rulesAccept = (j) => { const { value: v, errors } = validateProjectWebsite(content({ journey: j })); return Object.keys(errors).length === 0 && v.journey !== undefined && same(v.journey, j) }
  let expected = ''
  let expectedOn = 0
  for (const fill of fills) for (const shown of switches) for (const set of noteSets) { const yes = rulesAccept({ ...fill, shown, notes: set }); expected += yes ? '1' : '0'; if (yes && shown) expectedOn += 1 }
  // In parts of 125 ways to fill the places, so that the API role's own
  // statement time limit stays as it is.
  const PART = 125
  let verdicts = ''
  let failedPart = null
  for (let at = 0; at < fills.length && !failedPart; at += PART) {
    const part = as(ADMIN, `DO $try$
      DECLARE j jsonb; verdicts text := ''; base jsonb := ${json(content())};
      BEGIN
        FOR j IN SELECT f.x || jsonb_build_object('shown', s.x, 'notes', n.x)
                   FROM jsonb_array_elements(${json(fills.slice(at, at + PART))}) WITH ORDINALITY AS f(x, i)
                  CROSS JOIN jsonb_array_elements(${json(switches)}) WITH ORDINALITY AS s(x, i)
                  CROSS JOIN jsonb_array_elements(${json(noteSets)}) WITH ORDINALITY AS n(x, i)
                  ORDER BY f.i, s.i, n.i LOOP
          BEGIN
            UPDATE public.project_website SET content = base || jsonb_build_object('journey', j) WHERE project_id = ${lit(house)};
            verdicts := verdicts || '1';
          EXCEPTION WHEN check_violation THEN verdicts := verdicts || '0';
          END;
        END LOOP;
        UPDATE public.project_website SET content = ${json(kept)} WHERE project_id = ${lit(house)};
        RAISE NOTICE 'verdicts=%', verdicts;
      END $try$;`)
    if (part.ok) verdicts += /verdicts=([01]+)/.exec(part.notices ?? '')?.[1] ?? ''
    else failedPart = part
  }
  const accepted = [...expected].filter((x) => x === '1').length
  const firstDifference = [...verdicts].findIndex((x, i) => x !== expected[i])
  check(`rules: all ${expected.length} journeys (${fills.length} ways to fill the five places x the switch off and on x ${noteSets.length} sets of descriptions): the database accepts exactly the ${accepted} the shared rules accept (${expectedOn} of them switched on) and refuses the other ${expected.length - accepted}`,
    !failedPart && verdicts.length === expected.length && verdicts === expected && accepted > 0 && accepted < expected.length && expectedOn > 0,
    failedPart ? tell(failedPart) : `${verdicts.length} verdicts; first difference at ${firstDifference}`)
  check('rules: the draft is as before that comparison', same(draftOf(), kept))

  // Publishing.
  check('the published copy did not change while the draft got its journey with two stages', same(publishedOf(), threeOn))
  const switchedOff = { ...kept, journey: { ...kept.journey, shown: false } }
  const thirdStage = { ...kept, journey: { ...kept.journey, turnover: c } }
  check('administrator: the draft with the switch the other way, with a third stage or with the pair instead is not the saved draft and cannot be published (BWPDR)',
    refused(republish(ADMIN, switchedOff), 'BWPDR') && refused(republish(ADMIN, thirdStage), 'BWPDR') && refused(republish(ADMIN, pairAloneOn), 'BWPDR') && same(publishedOf(), threeOn), tell(republish(ADMIN, switchedOff)))
  check('project editor: cannot publish the journey (the published copy stays)', republish(EDITOR, kept).out === '' && same(publishedOf(), threeOn))
  const live = republish(ADMIN, kept)
  check('administrator: publishes the saved draft with its two stages switched on; the published copy holds the seven fields, the journey and the film, nothing else',
    live.ok && live.out === 'a-house-in-imus' && same(publishedOf(), kept) && Object.keys(publishedOf()).sort().join() === 'category,cover_photo_id,description,journey,location,photo_ids,title,video,year'
    && Object.keys(publishedOf().journey).sort().join() === 'after,before,notes,plan,shown,site,turnover', tell(live))
  const publicRead = as('service_role', `SELECT concat_ws('|', slug, content -> 'journey' ->> 'plan', content -> 'journey' ->> 'site', coalesce(content -> 'journey' ->> 'turnover', 'none'),
    coalesce(content -> 'journey' ->> 'before', 'none'), coalesce(content -> 'journey' ->> 'after', 'none'), content -> 'journey' ->> 'shown', published_at IS NOT NULL)
    FROM public.project_published WHERE slug = 'a-house-in-imus';`)
  check('the service key (the public website, through the backend): reads the journey with its two stages, switched on, in the published copy',
    publicRead.ok && publicRead.out === `a-house-in-imus|${a}|${b}|none|none|none|true|t`, tell(publicRead))
  check('the service key still cannot read drafts, projects, photos or films; no token (anon) still reads nothing', ['project_website', 'projects', 'project_photos', 'project_videos'].every((tb) => refused(as('service_role', `SELECT count(*) FROM public.${tb};`), '42501', /permission denied/))
    && ['project_website', 'project_published'].every((tb) => refused(as('anon', `SELECT count(*) FROM public.${tb};`), '42501', /permission denied/)))
  const removePhoto = (who, id) => as(who, `DELETE FROM public.project_photos WHERE id = ${lit(id)} RETURNING id;`)
  check('a photo that stands in the published journey cannot be removed from the project (BWPUB, the existing photo guard); a photo that is not on the website can',
    refused(removePhoto(EDITOR, b), 'BWPUB') && refused(removePhoto(ADMIN, a), 'BWPUB') && removePhoto(EDITOR, spare).out === spare, tell(removePhoto(EDITOR, b)))
  const pairSaved = saveDraft(EDITOR, pairAloneOn)
  const pairLive = republish(ADMIN, pairAloneOn)
  check('the pair alone, switched on, is saved and published the same way', pairSaved.ok && pairLive.ok && same(draftOf(), pairAloneOn) && same(publishedOf(), pairAloneOn), `${tell(pairSaved)} ${tell(pairLive)}`)
  const backToTwo = saveDraft(EDITOR, kept).ok && republish(ADMIN, kept).ok
  check('and the two stages again: draft and published copy as before', backToTwo && same(draftOf(), kept) && same(publishedOf(), kept))
  check('the draft check still cannot be called by hand through the API', ['anon', 'service_role', ADMIN].every((who) => refused(as(who, 'SELECT braunwork_private.project_website_stamp();'), '42501')))
  check('the schema did not change while journeys were saved and published', schemaExport() === schema1)

  // ---- 4. Rollback ----
  const tables1 = tableList()
  const withTwo = dataFingerprint(tables1)
  r = psql(dryRun(rollback))
  const refusedBoth = r.status !== 0 && /P7 rollback refused: 1 website draft\(s\) and 1 published project\(s\) have a Build Journey switched on with fewer than three stages/.test(r.err)
  r = psql(rollback)
  check('rollback while a journey with two stages is switched on (draft and published copy): refused (also as a dry run); schema and every row unchanged',
    refusedBoth && r.status !== 0 && /P7 rollback refused: 1 website draft\(s\) and 1 published project\(s\)/.test(r.err) && schemaExport() === schema1 && dataFingerprint(tables1) === withTwo && stampText() === P7_TEXT, r.err)
  saveDraft(EDITOR, threeOn)
  r = psql(rollback)
  check('rollback while only the published copy still has two stages switched on: refused', r.status !== 0 && /P7 rollback refused: 0 website draft\(s\) and 1 published project\(s\)/.test(r.err) && stampText() === P7_TEXT, r.err)
  const completed = republish(ADMIN, threeOn)
  const shopPairOn = shopContent({ journey: journey({ before: q, after: p, shown: true }) })
  const shopSaved = saveDraft(EDITOR, shopPairOn, shop)
  r = psql(rollback)
  check('rollback while only a draft has the pair alone switched on: refused', completed.ok && shopSaved.ok && r.status !== 0 && /P7 rollback refused: 1 website draft\(s\) and 0 published project\(s\)/.test(r.err) && stampText() === P7_TEXT,
    `${tell(completed)} ${tell(shopSaved)} ${r.err}`)
  const shopBack = saveDraft(EDITOR, twoOff, shop)
  check('those journeys are completed or switched off the ordinary way (save, publish): stored again are three stages switched on and partial ones switched off',
    shopBack.ok && same(draftOf(), threeOn) && same(publishedOf(), threeOn) && same(draftOf(shop), twoOff) && same(publishedOf(shop), pairOff) && journeysStored() === '3/2/2/2/0/0', journeysStored())
  const dataBeforeRollback = dataFingerprint(tables1)
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && dataFingerprint(tables1) === dataBeforeRollback && stampText() === P7_TEXT, r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before P7, byte for byte; the function has its P5 text, owner, rights and settings', schemaExport() === schema0 && stampText() === P5_TEXT && stampSettings() === settings0)
  check('rollback: roles, every other function, every table and every stored row unchanged (the stored journeys stay)', roleFingerprint() === roles0 && otherFunctions() === others0 && tableShapes() === shapes0
    && dataFingerprint(tables1) === dataBeforeRollback && journeysStored() === '3/2/2/2/0/0')
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /P7 rollback refused: the rule is not applied here/.test(r.err), r.err)
  const afterTwo = saveDraft(EDITOR, twoStagesOn)
  const afterPair = saveDraft(EDITOR, pairAloneOn)
  const afterThree = saveDraft(EDITOR, threeOn)
  check('after the rollback the database is at the earlier rule again: two stages or the pair alone cannot be switched on (23514); three stages switched on and partial ones switched off are saved as before',
    refused(afterTwo, '23514') && refused(afterPair, '23514') && afterThree.ok && same(draftOf(), threeOn) && saveDraft(EDITOR, twoOff, shop).ok && same(draftOf(shop), twoOff), `${tell(afterTwo)} ${tell(afterPair)} ${tell(afterThree)}`)

  // ---- 5. P7 again, and back ----
  r = psql(p7)
  check('P7 again after the rollback: exit 0; the schema equals the schema after the first P7', r.status === 0 && schemaExport() === schema1 && stampText() === P7_TEXT, r.err)
  r = psql(rollback)
  check('left for the runner rehearsal: P7 rolled back; 3 drafts and 2 published copies, 2 and 2 of them with a journey (three stages switched on; partial ones switched off), 1 film',
    r.status === 0 && schemaExport() === schema0 && stampText() === P5_TEXT && journeysStored() === '3/2/2/2/0/0' && value('SELECT count(*) FROM public.project_videos') === '1' && leftovers() === '0', `${r.err} ${journeysStored()}`)

  return { schemaBefore: sha256(schema0), schemaAfter: sha256(schema1), removed: diff.removed.length, added: diff.added.length }
}

let summary
try {
  summary = main()
} catch (error) {
  check('rehearsal ran to the end', false, error.stack ?? error.message)
}
const failed = results.filter((x) => !x.ok)
console.log(results.map((x) => `${x.ok ? 'PASS' : 'FAIL'} ${x.name}${x.ok ? '' : ` :: ${x.detail}`}`).join('\n'))
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before P7 ${summary.schemaBefore.slice(0, 12)}, after P7 ${summary.schemaAfter.slice(0, 12)}; ${summary.removed} line(s) gone, ${summary.added} new` : ''}`)
process.exitCode = failed.length ? 1 : 0
