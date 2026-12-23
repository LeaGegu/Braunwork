// Rehearses the second Build Journey script (P4: the switch "shown" and the
// four descriptions "notes" inside the optional "journey" field of a
// project's public side) and its rollback in a THROWAWAY container.
//
//   node tools/projects-sql/rehearse-p4.mjs
//
// Needs the running container bw-rehearsal-db with the Build Journey script
// (P3) applied and P4 not: as the shared-stage runner's rehearsal leaves it
// after P23. It refuses any other container and never opens a network
// connection: every statement goes through `docker exec bw-rehearsal-db
// psql`. Fake data only. Never the local Supabase stack, never the shared
// database.
//
// Steps: one fake project with photos, a draft and a published copy (so
// that "existing rows untouched" means something) -> before P4 the new form
// is refused and the earlier form (the five places only) is still saved;
// while such a journey is stored, P4 refuses to run -> P4 dry run (nothing
// may change) -> P4 (only the text of one function changes) -> a second run
// is refused -> what people can and cannot save, asked the way the API
// asks: accepted journeys, refused ones (the earlier form among them),
// 31,250 journeys (every way to fill the five places, the switch off and
// on, five sets of descriptions) compared with the rules of
// shared/projectWebsiteSpec.js, publishing, the published copy, the photo
// guard -> rollback refused while a journey is stored -> rollback after the
// journey is taken out gives the schema before P4, byte for byte -> P4
// again -> rollback. Leaves P4 NOT applied and one fake published project
// without a journey, so that the runner's rehearsal
// (tools/shared-db/apply.mjs --rehearsal --auto-go --from=P24) can follow.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { projectJourneyKeys, projectJourneyNoteKeys, projectWebsiteLimits, validateProjectWebsite } from '../../shared/projectWebsiteSpec.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const P3_FILE = 'backend/sql/p3_project_journey.sql'
const P4_FILE = 'backend/sql/p4_project_journey_notes.sql'
const P4_ROLLBACK_FILE = 'backend/sql/p4_project_journey_notes_rollback.sql'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const EDITOR = '22222222-2222-4222-8222-222222222222' // staff; a project editor here
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 700) }) }
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')
const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8')

function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true })
  return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
// One psql session as postgres.
const psql = (sql) => docker(['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], sql)
const value = (sql) => { const r = psql(sql); if (r.status !== 0) throw new Error(r.err.trim()); return r.out.trim() }
const lit = (text) => `'${String(text).replaceAll("'", "''")}'`
const dryRun = (text) => {
  const changed = text.replace(/\nCOMMIT; {3}-- ROLLBACK; for a dry run\n$/, '\nROLLBACK;\n')
  if (changed === text) throw new Error('the final COMMIT line was not found')
  return changed
}

// Asks the way the API does (see rehearse-p1.mjs): `who` is 'anon',
// 'service_role' or a staff member's id (role authenticated). Answers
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
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=p4rehearsal'])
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
const tableShapes = () => value(`SELECT md5(string_agg(concat_ws('/', c.oid::regclass, c.relacl, c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || a.atttypid::regtype || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum) FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT string_agg(t.tgname || '>' || t.tgfoid::regprocedure || t.tgenabled::text, ',' ORDER BY t.tgname) FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal),
  (SELECT string_agg(p.polname || '=' || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '=' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') || p.polroles::text, ',' ORDER BY p.polname) FROM pg_policy AS p WHERE p.polrelid = c.oid)),
  E'\\n' ORDER BY c.oid)) FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r'`)
const leftovers = () => value("SELECT count(*) FROM pg_class WHERE relname IN ('p3_selftest', 'p4_selftest')")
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
  const p4 = read(P4_FILE)
  const rollback = read(P4_ROLLBACK_FILE)
  const p3 = read(P3_FILE)
  if (p4.includes('\r') || rollback.includes('\r')) throw new Error('the P4 files must have LF line endings')
  const p3Text = crypto.createHash('md5').update(bodyOf(p3)).digest('hex')
  const p4Text = crypto.createHash('md5').update(bodyOf(p4)).digest('hex')
  check('the files: the rollback holds the P3 function text character for character; P4 holds a different text', bodyOf(rollback) !== '' && bodyOf(rollback) === bodyOf(p3) && bodyOf(p4) !== '' && p4Text !== p3Text)

  const start = value(`SELECT concat_ws('/', to_regclass('public.project_website') IS NOT NULL AND to_regclass('public.project_published') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE (id = ${lit(ADMIN)} AND role = 'admin' AND is_active) OR (id = ${lit(EDITOR)} AND role = 'staff' AND is_active)),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%')`)
  if (start !== 't/2/t') throw new Error(`the container must have the project website side and the two fake staff rows (found ${start}); create a fresh one`)
  if (stampText() !== p3Text) throw new Error('the draft check of the container does not have its P3 text (P3 not applied, or P4 applied already?); bring it to the P3 state or create a fresh container')

  // Fake project, photos, draft and published copy, made the way the
  // application makes them. (Throwaway container only: the website tables
  // and the project tables are emptied first.)
  const emptiedFirst = psql(`DELETE FROM public.project_published;\nDELETE FROM public.project_website;
    DO $$ BEGIN IF to_regclass('public.project_customer_links') IS NOT NULL THEN EXECUTE 'DELETE FROM public.project_customer_links'; END IF; END $$;
    DELETE FROM public.project_photos;\nDELETE FROM public.projects;\nDELETE FROM public.project_editors;`)
  if (emptiedFirst.status !== 0) throw new Error(`could not empty the project tables of the throwaway database: ${emptiedFirst.err}`)
  const make = (who, sql) => { const r = as(who, sql); if (!r.ok) throw new Error(`fixture failed: ${tell(r)}`); return r.out }
  const house = make(ADMIN, `INSERT INTO public.projects (name, project_type, location, description, internal_notes, status)
    VALUES ('Rehearsal house', 'residential_construction', 'Lot 5, Private Street, Imus', 'Internal description.', 'Staff only note.', 'completed') RETURNING id;`)
  make(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(EDITOR)});`)
  const photos = Array.from({ length: 6 }, () => crypto.randomUUID())
  for (const id of photos) make(EDITOR, `INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (${lit(id)}, ${lit(house)}, 1600, 1200, 245000);`)
  const [a, b, c, d, e, spare] = photos
  const stranger = crypto.randomUUID() // a photo id that is not chosen (and does not exist)

  const content = (changes = {}) => ({ title: 'A house in Imus', description: 'Two storeys.', category: 'residential_construction', location: 'Imus, Cavite', year: 2026,
    cover_photo_id: a, photo_ids: [a, b, c, d, e], ...changes })
  // The earlier form (P3): the five places and nothing else.
  const places = (chosen = {}) => ({ plan: null, site: null, turnover: null, before: null, after: null, ...chosen })
  // The new form: the five places, the switch and the four descriptions.
  const notes = (written = {}) => ({ plan: '', site: '', turnover: '', compare: '', ...written })
  const journey = (changes = {}) => ({ ...places(), shown: false, notes: notes(), ...changes })
  const json = (x) => `${lit(typeof x === 'string' ? x : JSON.stringify(x))}::jsonb`
  const saveDraft = (who, x) => as(who, `UPDATE public.project_website SET content = ${json(x)} WHERE project_id = ${lit(house)} RETURNING updated_by;`)
  const republish = (who, x) => as(who, `UPDATE public.project_published SET content = ${json(x)} WHERE project_id = ${lit(house)} RETURNING slug;`)
  const draftOf = () => JSON.parse(value(`SELECT content::text FROM public.project_website WHERE project_id = ${lit(house)}`))
  const publishedOf = () => JSON.parse(value(`SELECT content::text FROM public.project_published WHERE project_id = ${lit(house)}`))
  const canon = (x) => JSON.stringify(x, (key, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([k1], [k2]) => (k1 < k2 ? -1 : 1))) : v))
  const same = (x, y) => canon(x) === canon(y)

  make(EDITOR, `INSERT INTO public.project_website (project_id, content) VALUES (${lit(house)}, ${json(content())});`)
  make(ADMIN, `INSERT INTO public.project_published (project_id, slug, content) VALUES (${lit(house)}, 'a-house-in-imus', ${json(content())});`)

  const tables0 = tableList()
  const schema0 = schemaExport()
  const roles0 = roleFingerprint()
  const settings0 = stampSettings()
  const others0 = otherFunctions()
  const shapes0 = tableShapes()
  check('before P4: the draft check has its P3 text; no API role may call it; exactly the one draft trigger uses it',
    /^postgres\|\{postgres=X\/postgres\}\|\{"search_path=\\"\\""\}\|f\|v\|trigger\|\d+\|f\|f\|f\|project_website:project_website_stamp$/.test(settings0), settings0)

  // ---- 0. Before P4 (the database as it is after P3) ----
  const full = journey({ plan: a, site: b, turnover: c, before: d, after: e, shown: true, notes: notes({ plan: 'Drawings and permits.', compare: 'The same corner, a year apart.' }) })
  const early = saveDraft(EDITOR, content({ journey: full }))
  check('before P4: a draft with the switch and the descriptions is refused (23514, which the backend turns into a plain hint); the draft stays', refused(early, '23514', /website details of the project are invalid/) && same(draftOf(), content()), tell(early))
  const earlier = content({ journey: places({ plan: a, site: b }) })
  const earlySaved = saveDraft(EDITOR, earlier)
  const dataEarly = dataFingerprint(tables0)
  let r = psql(dryRun(p4))
  const refusedDraft = earlySaved.ok && same(draftOf(), earlier) && r.status !== 0 && /P4 preflight failed: a stored draft or published copy already has a journey/.test(r.err)
  r = psql(p4)
  check('before P4: a journey in the earlier form (the five places only) is still saved; while a draft has one, P4 refuses to run (also as a dry run) and changes nothing',
    refusedDraft && r.status !== 0 && /P4 preflight failed: a stored draft or published copy already has a journey/.test(r.err) && stampText() === p3Text && schemaExport() === schema0 && dataFingerprint(tables0) === dataEarly, `${tell(earlySaved)} ${r.err}`)
  const earlyLive = republish(ADMIN, earlier)
  saveDraft(EDITOR, content())
  r = psql(p4)
  check('before P4: while only a published copy has a journey in the earlier form, P4 refuses to run too', earlyLive.ok && same(publishedOf(), earlier) && same(draftOf(), content())
    && r.status !== 0 && /P4 preflight failed: a stored draft or published copy already has a journey/.test(r.err) && stampText() === p3Text, `${tell(earlyLive)} ${r.err}`)
  const earlyOut = republish(ADMIN, content())
  check('before P4: the earlier journey is taken out the ordinary way (save without it, publish); every stored row is as at the start', earlyOut.ok && same(publishedOf(), content())
    && value(`SELECT (SELECT count(*) FROM public.project_website WHERE content ? 'journey') + (SELECT count(*) FROM public.project_published WHERE content ? 'journey')`) === '0', tell(earlyOut))
  // The two saves moved "last updated"; the comparison starts from here.
  const data1 = dataFingerprint(tables0)

  // ---- 1. Dry run ----
  r = psql(dryRun(p4))
  check('P4 dry run: exit 0 (preflight, change, self-test and post-checks passed)', r.status === 0, r.err)
  check('P4 dry run: schema, every stored row, the roles and the function text unchanged; no temporary table left',
    schemaExport() === schema0 && dataFingerprint(tables0) === data1 && roleFingerprint() === roles0 && tableList().join() === tables0.join() && stampText() === p3Text && leftovers() === '0')

  // ---- 2. Apply ----
  r = psql(p4)
  check('P4: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  const diff = lineDiff(schema0, schema1)
  const p3Lines = new Set(bodyOf(p3).split('\n'))
  const p4Lines = new Set(bodyOf(p4).split('\n'))
  check('P4: the function has the P4 text of the file', stampText() === p4Text)
  check(`P4: the schema differs only inside that one function (${diff.removed.length} line(s) gone, ${diff.added.length} new; each a line of the old or of the new function text)`,
    schema1 !== schema0 && diff.removed.length > 0 && diff.added.length > diff.removed.length
    && diff.removed.every((l) => p3Lines.has(l)) && diff.added.every((l) => p4Lines.has(l)), JSON.stringify(diff).slice(0, 600))
  check('P4: owner, rights and settings of the function unchanged; still used by the one draft trigger only', stampSettings() === settings0, stampSettings())
  check('P4: no function added or removed; every other function unchanged (text, owner, rights, settings)', otherFunctions() === others0)
  check('P4: every table keeps its columns, grants, policies, row-level security and triggers; no table added', tableShapes() === shapes0 && tableList().join() === tables0.join())
  check('P4: roles, role memberships and schema grants unchanged', roleFingerprint() === roles0)
  check('P4: every stored row of every table unchanged (the draft, the published copy, projects, photos, staff, inquiries, website, customers)', dataFingerprint(tables0) === data1)
  check('P4: no temporary table left', leftovers() === '0')
  r = psql(p4)
  check('P4 a second time: refused by its preflight, nothing changed', r.status !== 0 && /P4 preflight failed: the switch and the descriptions are already applied/.test(r.err) && schemaExport() === schema1 && dataFingerprint(tables0) === data1, r.err)

  // ---- 3. What can be saved ----
  check('the stored draft and published copy (seven fields, no journey) are still valid: saving and publishing them again works',
    saveDraft(EDITOR, content()).ok && republish(ADMIN, content()).ok && same(draftOf(), content()) && same(publishedOf(), content()))
  const longest = 'x'.repeat(projectWebsiteLimits.journeyNote)
  const good = {
    'five places, switched on, four descriptions': journey({ plan: a, site: b, turnover: c, before: d, after: e, shown: true,
      notes: notes({ plan: 'Drawings and permits.', site: 'Structure and roofing.', turnover: 'Keys handed over.', compare: 'The same corner, a year apart.' }) }),
    'three stages, switched on, no pair, no description': journey({ plan: a, site: b, turnover: c, shown: true }),
    'three stages, switched off': journey({ plan: a, site: b, turnover: c }),
    'two stages, switched off': journey({ plan: b, turnover: a }),
    'one stage, switched off': journey({ site: e }),
    'the pair only, switched off': journey({ before: d, after: e }),
    'a description only, no photo yet': journey({ notes: notes({ site: 'Photos to follow.' }) }),
    'a description of the comparison although no pair is chosen': journey({ plan: a, notes: notes({ compare: 'Before and after to follow.' }) }),
    'after is also the turnover photo, before is also the plan, switched on': journey({ plan: a, site: b, turnover: c, before: a, after: c, shown: true }),
    'descriptions of exactly the longest length': journey({ plan: a, notes: notes({ plan: longest, compare: longest }) }),
    'a description with accents, a dash and a symbol outside the basic plane': journey({ plan: a, notes: notes({ plan: 'Dise\u00f1o \u2013 a\u00f1o 1 \u{1F3E0}' }) }),
    'a description of the longest length in symbols outside the basic plane': journey({ plan: a, notes: notes({ site: '\u{1F3E0}'.repeat(projectWebsiteLimits.journeyNote) }) }),
  }
  const goodAnswers = Object.entries(good).map(([label, j]) => { const x = content({ journey: j }); const answer = saveDraft(EDITOR, x); return [label, answer, answer.ok && same(draftOf(), x)] })
  check(`rules: ${goodAnswers.length} journeys are accepted and stored exactly as sent (by a project editor)`, goodAnswers.every(([, answer, stored]) => answer.ok && answer.out === EDITOR && stored),
    goodAnswers.filter(([, answer, stored]) => !answer.ok || !stored).map(([label, answer]) => `${label}: ${tell(answer)}`).join(' ; '))
  check('rules: the shared rules accept each of them as sent too', Object.values(good).every((j) => { const { value: v, errors } = validateProjectWebsite(content({ journey: j })); return Object.keys(errors).length === 0 && same(v.journey, j) }))
  const kept = content({ journey: good['five places, switched on, four descriptions'] })
  saveDraft(EDITOR, kept)
  const on = (changes = {}) => journey({ plan: a, site: b, turnover: c, shown: true, ...changes })
  const drop = (x, key) => { const copy = { ...x }; delete copy[key]; return copy }
  const bad = {
    // The form.
    'nothing in it': journey(), 'nothing in it, switched on': journey({ shown: true }),
    'the earlier form (the five places only)': places({ plan: a, site: b, turnover: c }), 'the earlier form with nothing chosen': places(),
    'the switch missing': drop(on(), 'shown'), 'the descriptions missing': drop(on(), 'notes'), 'a place missing': drop(on(), 'after'),
    'an eighth key': { ...on(), extra: null }, 'a wrong place name': { ...drop(on(), 'turnover'), handover: c },
    'a list instead of the journey': [a, b], 'a text instead of the journey': a, 'null as the journey': null, 'a number as the journey': 5,
    // The switch.
    'switched on with two stages': journey({ plan: a, site: b, shown: true }), 'switched on with the pair only': journey({ before: d, after: e, shown: true }),
    'switched on with descriptions only': journey({ shown: true, notes: notes({ plan: 'Soon.' }) }),
    'the switch as the text "true"': on({ shown: 'true' }), 'the switch as the number 1': on({ shown: 1 }), 'the switch as null': on({ shown: null }), 'the switch as a list': on({ shown: [true] }),
    // The descriptions.
    'the descriptions as a list': on({ notes: ['a', 'b', 'c', 'd'] }), 'the descriptions as a text': on({ notes: 'Drawings.' }), 'the descriptions as null': on({ notes: null }),
    'a description missing': on({ notes: drop(notes(), 'compare') }), 'a fifth description': on({ notes: { ...notes(), after: '' } }),
    'a wrong description name': on({ notes: { ...drop(notes(), 'compare'), before: '' } }),
    'a number as a description': on({ notes: notes({ plan: 5 }) }), 'null as a description': on({ notes: notes({ site: null }) }), 'a list as a description': on({ notes: notes({ turnover: ['x'] }) }),
    'a description one character too long': on({ notes: notes({ plan: `${longest}x` }) }),
    'a description one symbol too long (outside the basic plane)': on({ notes: notes({ compare: '\u{1F3E0}'.repeat(projectWebsiteLimits.journeyNote + 1) }) }),
    'a description with a space in front': on({ notes: notes({ plan: ' Drawings.' }) }), 'a description with a space at the end': on({ notes: notes({ compare: 'Drawings. ' }) }),
    'a description of spaces only': on({ notes: notes({ site: '   ' }) }),
    'a description with a line break': on({ notes: notes({ plan: 'one\ntwo' }) }), 'a description with a tab': on({ notes: notes({ turnover: 'one\ttwo' }) }),
    // The places (the rules of P3).
    'a photo that is not among the chosen photos': journey({ plan: spare }), 'a photo that does not exist': journey({ site: stranger }), 'something that is not a photo id': journey({ plan: 'plan.webp' }),
    'an id in capital letters': journey({ plan: a.toUpperCase() }), 'a number as a place': journey({ plan: 1 }), 'true as a place': journey({ plan: true }), 'a list as a place': journey({ plan: [a] }),
    'fields as a place': journey({ plan: { id: a } }),
    'the same photo for two stages': journey({ plan: a, site: a }), 'the same photo for plan and turnover': journey({ plan: b, turnover: b }),
    'before without after': journey({ plan: a, site: b, before: d }), 'after without before': journey({ plan: a, site: b, after: d }), 'the same photo before and after': journey({ before: d, after: d }),
  }
  const badAnswers = Object.entries(bad).map(([label, j]) => [label, saveDraft(EDITOR, content({ journey: j }))])
  check(`rules: ${badAnswers.length} wrong journeys are each refused (23514), the earlier form among them`, badAnswers.every(([, answer]) => refused(answer, '23514')),
    badAnswers.filter(([, answer]) => !refused(answer, '23514')).map(([label, answer]) => `${label}: ${tell(answer)}`).join(' ; '))
  check('rules: the shared rules take none of them as sent either', Object.entries(bad).every(([, j]) => { const { value: v, errors } = validateProjectWebsite(content({ journey: j })); return Object.keys(errors).length > 0 || v.journey === undefined || !same(v.journey, j) }),
    Object.entries(bad).filter(([, j]) => { const { value: v, errors } = validateProjectWebsite(content({ journey: j })); return Object.keys(errors).length === 0 && v.journey !== undefined && same(v.journey, j) }).map(([label]) => label).join(' ; '))
  const oldRules = {
    'an eighth field that is not the journey': { ...content(), internal_notes: 'x' }, 'a ninth field next to a journey': { ...kept, internal_notes: 'x' }, 'a missing field': (() => { const x = content(); delete x.location; return x })(),
    'a missing field next to a journey': (() => { const x = { ...kept }; delete x.location; return x })(), 'a list instead of fields': '[]', 'nothing': 'null',
    'a journey photo taken out of the chosen photos': { ...kept, photo_ids: [a, b, c, d] }, 'a cover that is not chosen': content({ cover_photo_id: spare }), 'a padded title': content({ title: ' padded ' }),
  }
  const oldAnswers = Object.entries(oldRules).map(([label, x]) => [label, saveDraft(ADMIN, x)])
  check(`rules: the earlier rules still hold, with and without a journey (${oldAnswers.length} wrong shapes, each 23514)`, oldAnswers.every(([, answer]) => refused(answer, '23514')),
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
  for (const fill of fills) for (const shown of switches) for (const set of noteSets) expected += rulesAccept({ ...fill, shown, notes: set }) ? '1' : '0'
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
  check(`rules: all ${expected.length} journeys (${fills.length} ways to fill the five places x the switch off and on x ${noteSets.length} sets of descriptions): the database accepts exactly the ${accepted} the shared rules accept and refuses the other ${expected.length - accepted}`,
    !failedPart && verdicts.length === expected.length && verdicts === expected && accepted > 0 && accepted < expected.length,
    failedPart ? tell(failedPart) : `${verdicts.length} verdicts; first difference at ${firstDifference}`)
  check('rules: the draft is as before that comparison', same(draftOf(), kept))

  // Publishing.
  check('the published copy did not change while the draft got its journey', same(publishedOf(), content()))
  const noJourney = { ...kept }
  delete noJourney.journey
  const switchedOff = { ...kept, journey: { ...kept.journey, shown: false } }
  const otherWords = { ...kept, journey: { ...kept.journey, notes: notes({ plan: 'Other words.' }) } }
  check('administrator: the draft without its journey, with the switch the other way or with other descriptions is not the saved draft and cannot be published (BWPDR)',
    refused(republish(ADMIN, noJourney), 'BWPDR') && refused(republish(ADMIN, switchedOff), 'BWPDR') && refused(republish(ADMIN, otherWords), 'BWPDR') && same(publishedOf(), content()), tell(republish(ADMIN, switchedOff)))
  check('project editor: cannot publish the journey (the published copy stays)', republish(EDITOR, kept).out === '' && same(publishedOf(), content()))
  const live = republish(ADMIN, kept)
  check('administrator: publishes the saved draft with its journey; the published copy holds the seven fields and the journey, nothing else',
    live.ok && live.out === 'a-house-in-imus' && same(publishedOf(), kept) && Object.keys(publishedOf()).sort().join() === 'category,cover_photo_id,description,journey,location,photo_ids,title,year'
    && Object.keys(publishedOf().journey).sort().join() === 'after,before,notes,plan,shown,site,turnover', tell(live))
  const publicRead = as('service_role', `SELECT concat_ws('|', slug, content -> 'journey' ->> 'plan', content -> 'journey' ->> 'after', content -> 'journey' ->> 'shown',
    content #>> '{journey,notes,plan}', content #>> '{journey,notes,compare}', published_at IS NOT NULL) FROM public.project_published;`)
  check('the service key (the public website, through the backend): reads the journey with its switch and descriptions in the published copy',
    publicRead.ok && publicRead.out === `a-house-in-imus|${a}|${e}|true|Drawings and permits.|The same corner, a year apart.|t`, tell(publicRead))
  check('the service key still cannot read drafts, projects or photos; no token (anon) still reads nothing', ['project_website', 'projects', 'project_photos'].every((t) => refused(as('service_role', `SELECT count(*) FROM public.${t};`), '42501', /permission denied/))
    && ['project_website', 'project_published'].every((t) => refused(as('anon', `SELECT count(*) FROM public.${t};`), '42501', /permission denied/)))
  const removePhoto = (who, id) => as(who, `DELETE FROM public.project_photos WHERE id = ${lit(id)} RETURNING id;`)
  check('a photo that stands in the published journey cannot be removed from the project (BWPUB, the existing photo guard); a photo that is not on the website can',
    refused(removePhoto(EDITOR, d), 'BWPUB') && refused(removePhoto(ADMIN, b), 'BWPUB') && removePhoto(EDITOR, spare).out === spare, tell(removePhoto(EDITOR, d)))
  const offSaved = saveDraft(EDITOR, switchedOff)
  const offLive = republish(ADMIN, switchedOff)
  check('switching the journey off (save, publish) keeps its photos and descriptions stored; the photo guard still holds them',
    offSaved.ok && offLive.ok && same(draftOf(), switchedOff) && same(publishedOf(), switchedOff) && publishedOf().journey.notes.plan === 'Drawings and permits.' && refused(removePhoto(ADMIN, b), 'BWPUB'), `${tell(offSaved)} ${tell(offLive)}`)
  const onAgain = saveDraft(EDITOR, kept).ok && republish(ADMIN, kept).ok
  check('and on again: draft and published copy as before', onAgain && same(draftOf(), kept) && same(publishedOf(), kept))
  check('the draft check still cannot be called by hand through the API', ['anon', 'service_role', ADMIN].every((who) => refused(as(who, 'SELECT braunwork_private.project_website_stamp();'), '42501')))
  check('the schema did not change while journeys were saved and published', schemaExport() === schema1)

  // ---- 4. Rollback ----
  const tables1 = tableList()
  const withJourney = dataFingerprint(tables1)
  r = psql(dryRun(rollback))
  const refusedDry = r.status !== 0 && /P4 rollback refused: 1 website draft\(s\) and 1 published project\(s\) have a Build Journey/.test(r.err)
  r = psql(rollback)
  check('rollback while a journey is stored: refused (also as a dry run); schema and every row unchanged', refusedDry && r.status !== 0 && /P4 rollback refused: 1 website draft\(s\) and 1 published project\(s\)/.test(r.err)
    && schemaExport() === schema1 && dataFingerprint(tables1) === withJourney && stampText() === p4Text, r.err)
  saveDraft(EDITOR, noJourney)
  r = psql(rollback)
  check('rollback while only the published copy still has the journey: refused', r.status !== 0 && /P4 rollback refused: 0 website draft\(s\) and 1 published project\(s\)/.test(r.err) && stampText() === p4Text, r.err)
  const takenOut = republish(ADMIN, noJourney)
  check('the journey is taken out again the ordinary way (save without it, publish): the published copy has its seven fields', takenOut.ok && same(publishedOf(), noJourney) && Object.keys(publishedOf()).length === 7, tell(takenOut))
  const dataBeforeRollback = dataFingerprint(tables1)
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && dataFingerprint(tables1) === dataBeforeRollback && stampText() === p4Text, r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before P4, byte for byte; the function has its P3 text, owner, rights and settings', schemaExport() === schema0 && stampText() === p3Text && stampSettings() === settings0)
  check('rollback: roles, every other function, every table and every stored row unchanged', roleFingerprint() === roles0 && otherFunctions() === others0 && tableShapes() === shapes0 && dataFingerprint(tables1) === dataBeforeRollback)
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /P4 rollback refused: the switch and the descriptions are not applied here/.test(r.err), r.err)
  const againEarlier = saveDraft(EDITOR, earlier)
  check('after the rollback the database is at P3 again: the new form is refused (23514), the earlier form is saved, and the seven fields are saved as before',
    refused(saveDraft(EDITOR, kept), '23514') && againEarlier.ok && same(draftOf(), earlier) && saveDraft(EDITOR, noJourney).ok && same(draftOf(), noJourney), tell(againEarlier))

  // ---- 5. P4 again, and back ----
  r = psql(p4)
  check('P4 again after the rollback: exit 0; the schema equals the schema after the first P4', r.status === 0 && schemaExport() === schema1 && stampText() === p4Text, r.err)
  r = psql(rollback)
  check('left for the runner rehearsal: P4 rolled back, one published project without a journey', r.status === 0 && schemaExport() === schema0
    && value(`SELECT concat_ws('/', (SELECT count(*) FROM public.project_website), (SELECT count(*) FROM public.project_published),
      (SELECT count(*) FROM public.project_website WHERE content ? 'journey') + (SELECT count(*) FROM public.project_published WHERE content ? 'journey'))`) === '1/1/0', r.err)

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
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before P4 ${summary.schemaBefore.slice(0, 12)}, after P4 ${summary.schemaAfter.slice(0, 12)}; ${summary.removed} line(s) gone, ${summary.added} new` : ''}`)
process.exitCode = failed.length ? 1 : 0
