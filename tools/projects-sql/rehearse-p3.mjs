// Rehearses the Build Journey script (P3: the optional "journey" field of a
// project's public side) and its rollback in a THROWAWAY container.
//
//   node tools/projects-sql/rehearse-p3.mjs
//
// Needs the running container bw-rehearsal-db with the project website side
// (P2) applied and P3 not: either as rehearse-p2.mjs leaves it, or in a
// later state (the shared-stage runner's rehearsal up to the inquiry email
// stage). It refuses any other container and never opens a network
// connection: every statement goes through `docker exec bw-rehearsal-db
// psql`. Fake data only. Never the local Supabase stack, never the shared
// database.
//
// Steps: one fake project with photos, a draft and a published copy (so
// that "existing rows untouched" means something) -> before P3 a journey is
// refused -> P3 dry run (nothing may change) -> P3 (only the text of one
// function changes) -> a second run is refused -> what people can and
// cannot save, asked the way the API asks: accepted journeys, refused ones,
// all 3,125 ways to fill the five places compared with the rules of
// shared/projectWebsiteSpec.js, publishing, the published copy, the photo
// guard -> rollback refused while a journey is stored -> rollback after the
// journey is taken out gives the schema before P3, byte for byte -> P3
// again -> rollback. Leaves P3 NOT applied and one fake published project
// without a journey, so that the runner's rehearsal
// (tools/shared-db/apply.mjs --rehearsal --auto-go --from=P22) can follow.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { projectJourneyKeys, validateProjectWebsite } from '../../shared/projectWebsiteSpec.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const P3_FILE = 'backend/sql/p3_project_journey.sql'
const P3_ROLLBACK_FILE = 'backend/sql/p3_project_journey_rollback.sql'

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
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=p3rehearsal'])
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
  const p3 = read(P3_FILE)
  const rollback = read(P3_ROLLBACK_FILE)
  const p2 = read('backend/sql/p2_project_website.sql')
  if (p3.includes('\r') || rollback.includes('\r')) throw new Error('the P3 files must have LF line endings')
  const p2Text = crypto.createHash('md5').update(bodyOf(p2)).digest('hex')
  const p3Text = crypto.createHash('md5').update(bodyOf(p3)).digest('hex')
  check('the files: the rollback holds the P2 function text character for character; P3 holds a different text', bodyOf(rollback) !== '' && bodyOf(rollback) === bodyOf(p2) && bodyOf(p3) !== '' && p3Text !== p2Text)

  const start = value(`SELECT concat_ws('/', to_regclass('public.project_website') IS NOT NULL AND to_regclass('public.project_published') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE (id = ${lit(ADMIN)} AND role = 'admin' AND is_active) OR (id = ${lit(EDITOR)} AND role = 'staff' AND is_active)),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%')`)
  if (start !== 't/2/t') throw new Error(`the container must have the project website side and the two fake staff rows (found ${start}); create a fresh one`)
  if (stampText() !== p2Text) throw new Error('the draft check of the container does not have its P2 text (P3 applied already?); roll P3 back or create a fresh container')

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
  const journey = (places = {}) => ({ plan: null, site: null, turnover: null, before: null, after: null, ...places })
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
  const data0 = dataFingerprint(tables0)
  const roles0 = roleFingerprint()
  const settings0 = stampSettings()
  const others0 = otherFunctions()
  const shapes0 = tableShapes()
  check('before P3: the draft check has its P2 text; no API role may call it; exactly the one draft trigger uses it',
    /^postgres\|\{postgres=X\/postgres\}\|\{"search_path=\\"\\""\}\|f\|v\|trigger\|\d+\|f\|f\|f\|project_website:project_website_stamp$/.test(settings0), settings0)

  // ---- 0. Before P3 ----
  const early = saveDraft(EDITOR, content({ journey: journey({ plan: a, site: b }) }))
  check('before P3: a draft with a journey is refused (23514, the message the backend turns into a plain hint); the draft stays', refused(early, '23514', /website details of the project are invalid/) && same(draftOf(), content()), tell(early))

  // ---- 1. Dry run ----
  let r = psql(dryRun(p3))
  check('P3 dry run: exit 0 (preflight, change, self-test and post-checks passed)', r.status === 0, r.err)
  check('P3 dry run: schema, every stored row, the roles and the function text unchanged; no temporary table left',
    schemaExport() === schema0 && dataFingerprint(tables0) === data0 && roleFingerprint() === roles0 && tableList().join() === tables0.join() && stampText() === p2Text
    && value("SELECT count(*) FROM pg_class WHERE relname = 'p3_selftest'") === '0')

  // ---- 2. Apply ----
  r = psql(p3)
  check('P3: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  const diff = lineDiff(schema0, schema1)
  const p2Lines = new Set(bodyOf(p2).split('\n'))
  const p3Lines = new Set(bodyOf(p3).split('\n'))
  check('P3: the function has the P3 text of the file', stampText() === p3Text)
  check(`P3: the schema differs only inside that one function (${diff.removed.length} line(s) gone, ${diff.added.length} new; each a line of the old or of the new function text)`,
    schema1 !== schema0 && diff.removed.length > 0 && diff.added.length > diff.removed.length
    && diff.removed.every((l) => p2Lines.has(l)) && diff.added.every((l) => p3Lines.has(l)), JSON.stringify(diff).slice(0, 600))
  check('P3: owner, rights and settings of the function unchanged; still used by the one draft trigger only', stampSettings() === settings0, stampSettings())
  check('P3: no function added or removed; every other function unchanged (text, owner, rights, settings)', otherFunctions() === others0)
  check('P3: every table keeps its columns, grants, policies, row-level security and triggers; no table added', tableShapes() === shapes0 && tableList().join() === tables0.join())
  check('P3: roles, role memberships and schema grants unchanged', roleFingerprint() === roles0)
  check('P3: every stored row of every table unchanged (the draft, the published copy, projects, photos, staff, inquiries, website, customers)', dataFingerprint(tables0) === data0)
  check('P3: no temporary table left', value("SELECT count(*) FROM pg_class WHERE relname = 'p3_selftest'") === '0')
  r = psql(p3)
  check('P3 a second time: refused by its preflight, nothing changed', r.status !== 0 && /P3 preflight failed: the Build Journey is already applied/.test(r.err) && schemaExport() === schema1 && dataFingerprint(tables0) === data0, r.err)

  // ---- 3. What can be saved ----
  check('the stored draft and published copy (seven fields, no journey) are still valid: saving and publishing them again works',
    saveDraft(EDITOR, content()).ok && republish(ADMIN, content()).ok && same(draftOf(), content()) && same(publishedOf(), content()))
  const good = {
    'all five places': journey({ plan: a, site: b, turnover: c, before: d, after: e }),
    'three stages, no pair': journey({ plan: a, site: b, turnover: c }),
    'two stages': journey({ plan: b, turnover: a }),
    'one stage': journey({ site: e }),
    'the pair only': journey({ before: d, after: e }),
    'after is also the turnover photo, before is also the plan': journey({ plan: a, turnover: c, before: a, after: c }),
  }
  const goodAnswers = Object.entries(good).map(([label, j]) => { const x = content({ journey: j }); const answer = saveDraft(EDITOR, x); return [label, answer, answer.ok && same(draftOf(), x)] })
  check(`rules: ${goodAnswers.length} journeys are accepted and stored exactly as sent (by a project editor)`, goodAnswers.every(([, answer, stored]) => answer.ok && answer.out === EDITOR && stored),
    goodAnswers.filter(([, answer, stored]) => !answer.ok || !stored).map(([label, answer]) => `${label}: ${tell(answer)}`).join(' ; '))
  const kept = content({ journey: journey({ plan: a, site: b, turnover: c, before: d, after: e }) })
  saveDraft(EDITOR, kept)
  const without = (key) => { const j = journey({ plan: a }); delete j[key]; return j }
  const bad = {
    'nothing chosen': journey(), 'a place missing': without('after'), 'a sixth place': { ...journey({ plan: a }), extra: null }, 'a wrong place name': { ...without('turnover'), handover: null },
    'a photo that is not among the chosen photos': journey({ plan: spare }), 'a photo that does not exist': journey({ site: stranger }), 'something that is not a photo id': journey({ plan: 'plan.webp' }),
    'an id in capital letters': journey({ plan: a.toUpperCase() }), 'a number': journey({ plan: 1 }), 'true': journey({ plan: true }), 'a list': journey({ plan: [a] }), 'fields': journey({ plan: { id: a } }),
    'the same photo for two stages': journey({ plan: a, site: a }), 'the same photo for plan and turnover': journey({ plan: b, turnover: b }),
    'before without after': journey({ plan: a, site: b, before: d }), 'after without before': journey({ plan: a, site: b, after: d }), 'the same photo before and after': journey({ before: d, after: d }),
    'a list instead of the places': [a, b], 'a text instead of the places': a, 'null as the journey': null, 'a number as the journey': 5,
  }
  const badAnswers = Object.entries(bad).map(([label, j]) => [label, saveDraft(EDITOR, content({ journey: j }))])
  check(`rules: ${badAnswers.length} wrong journeys are each refused (23514)`, badAnswers.every(([, answer]) => refused(answer, '23514')),
    badAnswers.filter(([, answer]) => !refused(answer, '23514')).map(([label, answer]) => `${label}: ${tell(answer)}`).join(' ; '))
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
  // photos or a photo that is not chosen: the database decides as the
  // shared rules do. One statement tries them all (each in its own
  // sub-transaction) and reports a string of 1 (accepted) and 0 (refused).
  const options = [null, a, b, c, spare]
  const combos = []
  for (let n = 0; n < options.length ** projectJourneyKeys.length; n += 1) {
    let rest = n
    combos.push(Object.fromEntries(projectJourneyKeys.map((key) => { const pick = options[rest % options.length]; rest = Math.floor(rest / options.length); return [key, pick] })))
  }
  const expected = combos.map((j) => { const { value: v, errors } = validateProjectWebsite(content({ journey: j })); return Object.keys(errors).length === 0 && v.journey !== undefined ? '1' : '0' }).join('')
  const all = as(ADMIN, `DO $try$
    DECLARE j jsonb; verdicts text := ''; base jsonb := ${json(content())};
    BEGIN
      FOR j IN SELECT x FROM jsonb_array_elements(${json(combos)}) AS t(x) LOOP
        BEGIN
          UPDATE public.project_website SET content = base || jsonb_build_object('journey', j) WHERE project_id = ${lit(house)};
          verdicts := verdicts || '1';
        EXCEPTION WHEN check_violation THEN verdicts := verdicts || '0';
        END;
      END LOOP;
      UPDATE public.project_website SET content = ${json(kept)} WHERE project_id = ${lit(house)};
      RAISE NOTICE 'verdicts=%', verdicts;
    END $try$;`)
  const verdicts = /verdicts=([01]+)/.exec(all.notices ?? '')?.[1] ?? ''
  const accepted = [...expected].filter((x) => x === '1').length
  check(`rules: all ${combos.length} ways to fill the five places: the database accepts exactly the ${accepted} the shared rules accept and refuses the other ${combos.length - accepted}`,
    all.ok && verdicts.length === combos.length && verdicts === expected && accepted > 0 && accepted < combos.length,
    all.ok ? `first difference at ${[...verdicts].findIndex((x, i) => x !== expected[i])}: ${JSON.stringify(combos[[...verdicts].findIndex((x, i) => x !== expected[i])])}` : tell(all))
  check('rules: the draft is as before that comparison', same(draftOf(), kept))

  // Publishing.
  check('the published copy did not change while the draft got its journey', same(publishedOf(), content()))
  const noJourney = { ...kept }
  delete noJourney.journey
  check('administrator: the draft without its journey, or with another journey, is not the saved draft and cannot be published (BWPDR)',
    refused(republish(ADMIN, noJourney), 'BWPDR') && refused(republish(ADMIN, content({ journey: journey({ plan: a, site: b }) })), 'BWPDR') && same(publishedOf(), content()), tell(republish(ADMIN, noJourney)))
  check('project editor: cannot publish the journey (the published copy stays)', republish(EDITOR, kept).out === '' && same(publishedOf(), content()))
  const live = republish(ADMIN, kept)
  check('administrator: publishes the saved draft with its journey; the published copy holds the seven fields and the journey, nothing else',
    live.ok && live.out === 'a-house-in-imus' && same(publishedOf(), kept) && Object.keys(publishedOf()).sort().join() === 'category,cover_photo_id,description,journey,location,photo_ids,title,year', tell(live))
  const publicRead = as('service_role', `SELECT concat_ws('|', slug, content -> 'journey' ->> 'plan', content -> 'journey' ->> 'after', published_at IS NOT NULL) FROM public.project_published;`)
  check('the service key (the public website, through the backend): reads the journey with the published copy', publicRead.ok && publicRead.out === `a-house-in-imus|${a}|${e}|t`, tell(publicRead))
  check('the service key still cannot read drafts, projects or photos; no token (anon) still reads nothing', ['project_website', 'projects', 'project_photos'].every((t) => refused(as('service_role', `SELECT count(*) FROM public.${t};`), '42501', /permission denied/))
    && ['project_website', 'project_published'].every((t) => refused(as('anon', `SELECT count(*) FROM public.${t};`), '42501', /permission denied/)))
  const removePhoto = (who, id) => as(who, `DELETE FROM public.project_photos WHERE id = ${lit(id)} RETURNING id;`)
  check('a photo that stands in the published journey cannot be removed from the project (BWPUB, the existing photo guard); a photo that is not on the website can',
    refused(removePhoto(EDITOR, d), 'BWPUB') && refused(removePhoto(ADMIN, b), 'BWPUB') && removePhoto(EDITOR, spare).out === spare, tell(removePhoto(EDITOR, d)))
  check('the draft check still cannot be called by hand through the API', ['anon', 'service_role', ADMIN].every((who) => refused(as(who, 'SELECT braunwork_private.project_website_stamp();'), '42501')))
  check('the schema did not change while journeys were saved and published', schemaExport() === schema1)

  // ---- 4. Rollback ----
  const tables1 = tableList()
  const withJourney = dataFingerprint(tables1)
  r = psql(dryRun(rollback))
  const refusedDry = r.status !== 0 && /P3 rollback refused: 1 website draft\(s\) and 1 published project\(s\) have a Build Journey/.test(r.err)
  r = psql(rollback)
  check('rollback while a journey is stored: refused (also as a dry run); schema and every row unchanged', refusedDry && r.status !== 0 && /P3 rollback refused: 1 website draft\(s\) and 1 published project\(s\)/.test(r.err)
    && schemaExport() === schema1 && dataFingerprint(tables1) === withJourney && stampText() === p3Text, r.err)
  saveDraft(EDITOR, noJourney)
  r = psql(rollback)
  check('rollback while only the published copy still has the journey: refused', r.status !== 0 && /P3 rollback refused: 0 website draft\(s\) and 1 published project\(s\)/.test(r.err) && stampText() === p3Text, r.err)
  const takenOut = republish(ADMIN, noJourney)
  check('the journey is taken out again the ordinary way (save without it, publish): the published copy has its seven fields', takenOut.ok && same(publishedOf(), noJourney) && Object.keys(publishedOf()).length === 7, tell(takenOut))
  const dataBeforeRollback = dataFingerprint(tables1)
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && dataFingerprint(tables1) === dataBeforeRollback && stampText() === p3Text, r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before P3, byte for byte; the function has its P2 text, owner, rights and settings', schemaExport() === schema0 && stampText() === p2Text && stampSettings() === settings0)
  check('rollback: roles, every other function, every table and every stored row unchanged', roleFingerprint() === roles0 && otherFunctions() === others0 && tableShapes() === shapes0 && dataFingerprint(tables1) === dataBeforeRollback)
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /P3 rollback refused: the Build Journey is not applied here/.test(r.err), r.err)
  check('after the rollback a journey is refused again (23514) and the seven fields are saved as before', refused(saveDraft(EDITOR, kept), '23514') && saveDraft(EDITOR, noJourney).ok)

  // ---- 5. P3 again, and back ----
  r = psql(p3)
  check('P3 again after the rollback: exit 0; the schema equals the schema after the first P3', r.status === 0 && schemaExport() === schema1 && stampText() === p3Text, r.err)
  r = psql(rollback)
  check('left for the runner rehearsal: P3 rolled back, one published project without a journey', r.status === 0 && schemaExport() === schema0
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
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before P3 ${summary.schemaBefore.slice(0, 12)}, after P3 ${summary.schemaAfter.slice(0, 12)}; ${summary.removed} line(s) gone, ${summary.added} new` : ''}`)
process.exitCode = failed.length ? 1 : 0
