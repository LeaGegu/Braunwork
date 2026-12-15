// Rehearses the project website script (P2: Website tab and public
// Portfolio) and its rollback in a THROWAWAY container.
//
//   node tools/projects-sql/rehearse-p2.mjs
//
// Needs the running container bw-rehearsal-db in the state of the shared
// database after Projects (bash tools/website-sql/setup-rehearsal.sh, then
// node tools/website-sql/rehearse-w2.mjs, then
// node tools/projects-sql/rehearse-p1.mjs). It refuses any other container
// and never opens a network connection: every statement goes through
// `docker exec bw-rehearsal-db psql`. Fake data only. Never the local
// Supabase stack, never the shared database.
//
// Steps: two fake projects with photos (so that "existing rows untouched"
// means something) -> P2 dry run (nothing may change) -> P2 (only
// additions) -> a second run is refused -> what each kind of person can
// and cannot do, asked the way the API asks (login role authenticator, then
// anon / authenticated with a staff member's id / service_role): drafts,
// the shape rules, publishing, the published copy staying as it is while
// the draft changes, the photo guard, unpublishing -> the existing
// functions still work -> rollback refused while drafts exist -> rollback
// on empty tables gives the schema before P2, byte for byte -> P2 again ->
// the Projects rollback is refused while P2 is in place and passes after
// the P2 rollback -> the W2 rollback still passes. Leaves P2 applied, its
// tables and the project tables empty.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { projectWebsiteLimits } from '../../shared/projectWebsiteSpec.js'

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const P2_FILE = 'backend/sql/p2_project_website.sql'
export const P2_ROLLBACK_FILE = 'backend/sql/p2_project_website_rollback.sql'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const EDITOR = '22222222-2222-4222-8222-222222222222' // staff; a project editor here
const VIEWER = '44444444-4444-4444-8444-444444444444' // staff without project access
const INACTIVE = '55555555-5555-4555-8555-555555555555' // deactivated staff
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 700) }) }
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')
const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8').replaceAll('\r\n', '\n')

function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true })
  return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
// One psql session as postgres (or another database owner role).
function psql(sql, { user = 'postgres' } = {}) {
  return docker(['exec', '-i', CONTAINER, 'psql', '-U', user, '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], sql)
}
const value = (sql) => { const r = psql(sql); if (r.status !== 0) throw new Error(r.err.trim()); return r.out.trim() }
const lit = (text) => `'${String(text).replaceAll("'", "''")}'`
const dryRun = (text) => {
  const changed = text.replace(/\nCOMMIT; {3}-- ROLLBACK; for a dry run\n$/, '\nROLLBACK;\n')
  if (changed === text) throw new Error('the final COMMIT line was not found')
  return changed
}

// Asks the way the API does (see rehearse-p1.mjs): `who` is 'anon',
// 'service_role' or a staff member's id (role authenticated). Answers
// { ok, out } or { ok: false, code, message }.
function as(who, sql) {
  const role = who === 'anon' || who === 'service_role' ? who : 'authenticated'
  const claims = JSON.stringify(role === 'authenticated' ? { sub: who, role } : { role })
  const r = docker(['exec', '-i', CONTAINER, 'psql', '-U', 'authenticator', '-h', '127.0.0.1', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
    `\\set VERBOSITY verbose\nSET request.jwt.claims = ${lit(claims)};\nSET ROLE ${role};\n${sql}`)
  if (r.status === 0) return { ok: true, out: r.out.trim() }
  return { ok: false, code: /ERROR:\s+([0-9A-Z]{5}):/.exec(r.err)?.[1] ?? 'unknown', message: r.err.trim().split('\n')[0] }
}
const refused = (answer, code, pattern) => answer.ok === false && answer.code === code && (!pattern || pattern.test(answer.message))
const tell = (answer) => (answer.ok ? `accepted: ${answer.out.slice(0, 200)}` : `${answer.code} ${answer.message}`)

const schemaExport = () => {
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=p2rehearsal'])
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
// True when `after` is `before` with lines added and nothing else.
const onlyAdditions = (before, after) => {
  const old = before.split('\n')
  let i = 0
  for (const line of after.split('\n')) if (i < old.length && line === old[i]) i += 1
  return i === old.length
}
// Everything about one existing table that must not change.
const tableShape = (table, { triggers = true } = {}) => value(`SELECT concat_ws('/',
  (SELECT string_agg(attname || ':' || atttypid::regtype, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = ${lit(table)}::regclass AND attnum > 0 AND NOT attisdropped),
  ${triggers ? `(SELECT string_agg(tgname, ',' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = ${lit(table)}::regclass AND NOT tgisinternal),` : ''}
  (SELECT string_agg(polname || '=' || pg_get_expr(polqual, polrelid) || '=' || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ',' ORDER BY polname) FROM pg_policy WHERE polrelid = ${lit(table)}::regclass),
  (SELECT relacl::text || relrowsecurity || relforcerowsecurity FROM pg_class WHERE oid = ${lit(table)}::regclass),
  (SELECT string_agg(attname || attacl::text, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = ${lit(table)}::regclass AND attacl IS NOT NULL))`)

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const p2 = read(P2_FILE)
  const rollback = read(P2_ROLLBACK_FILE)
  const start = value(`SELECT concat_ws('/', to_regclass('public.projects') IS NOT NULL, to_regclass('public.project_website') IS NOT NULL OR to_regclass('public.project_published') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE id IN (${[ADMIN, EDITOR, VIEWER, INACTIVE].map(lit).join(', ')})),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%')`)
  if (start !== 't/f/4/t') throw new Error(`the container must have Projects (rehearse-p1.mjs) and not the project website side (found ${start}); create a fresh one`)

  // Fake projects and photos, made the way the application makes them.
  // (Throwaway container only: the project tables are emptied first.)
  const emptiedFirst = psql('DELETE FROM public.project_photos;\nDELETE FROM public.projects;\nDELETE FROM public.project_editors;')
  if (emptiedFirst.status !== 0) throw new Error(`could not empty the project tables of the throwaway database: ${emptiedFirst.err}`)
  const make = (who, sql) => { const r = as(who, sql); if (!r.ok) throw new Error(`fixture failed: ${tell(r)}`); return r.out }
  const house = make(ADMIN, `INSERT INTO public.projects (name, project_type, location, description, internal_notes, start_date, actual_completion_date, status)
    VALUES ('Rehearsal house', 'residential_construction', 'Lot 5, Private Street, Imus', 'Internal description.', 'Staff only note.', '2026-01-10', '2026-06-30', 'completed') RETURNING id;`)
  const other = make(ADMIN, "INSERT INTO public.projects (name, project_type) VALUES ('Other job', 'renovation') RETURNING id;")
  make(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(EDITOR)});`)
  const photos = Array.from({ length: 4 }, () => crypto.randomUUID())
  const otherPhoto = crypto.randomUUID()
  const addPhoto = (id, project) => make(EDITOR, `INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (${lit(id)}, ${lit(project)}, 1600, 1200, 245000);`)
  for (const id of photos) addPhoto(id, house)
  addPhoto(otherPhoto, other)

  const shapes = () => ['public.projects', 'public.project_editors', 'public.staff_profiles'].map((t) => tableShape(t)).join('\n')
    + '\n' + tableShape('public.project_photos', { triggers: false })
  const shapes0 = shapes()
  const tables0 = tableList()
  const schema0 = schemaExport()
  const data0 = dataFingerprint(tables0)
  const roles0 = roleFingerprint()
  const photoTriggers = () => value("SELECT string_agg(tgname, ',' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.project_photos'::regclass AND NOT tgisinternal")
  const photoTriggers0 = photoTriggers()

  // ---- 1. Dry run ----
  let r = psql(dryRun(p2))
  check('P2 dry run: exit 0', r.status === 0, r.err)
  check('P2 dry run: schema, every stored row and the roles unchanged', schemaExport() === schema0 && dataFingerprint(tables0) === data0 && roleFingerprint() === roles0 && tableList().join() === tables0.join())

  // ---- 2. Apply ----
  r = psql(p2)
  check('P2: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  const tables1 = tableList()
  check('P2: roles, role memberships and schema grants unchanged', roleFingerprint() === roles0)
  check('P2: every stored row of every existing table unchanged (projects, photos, staff, inquiries, website)', dataFingerprint(tables0) === data0)
  check('P2: the schema only gained lines; no existing line was removed or changed', schema1 !== schema0 && onlyAdditions(schema0, schema1))
  check('P2: exactly two new tables, both empty', tables1.filter((t) => !tables0.includes(t)).join() === 'public.project_published,public.project_website'
    && value('SELECT (SELECT count(*) FROM public.project_website) + (SELECT count(*) FROM public.project_published)') === '0')
  check('P2: the project, photo, editor and staff tables keep their columns, policies and grants; the staff, project and editor tables keep their triggers', shapes() === shapes0)
  check('P2: the photo table gained exactly one trigger (the website guard)', photoTriggers() === [...photoTriggers0.split(','), 'project_photos_website_guard'].sort().join(), photoTriggers())
  check('P2: no new function in the public schema (nothing new is callable through the API)', value(`SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE '%project%'`) === '0')
  r = psql(p2)
  check('P2 a second time: refused by its preflight, nothing changed', r.status !== 0 && /P2 preflight failed: the project website side is already applied/.test(r.err) && schemaExport() === schema1 && dataFingerprint(tables0) === data0, r.err)

  // ---- 3. Who can do what ----
  const content = (changes = {}) => ({ title: 'A house in Imus', description: 'Two storeys.\nBuilt for a family.', category: 'residential_construction', location: 'Imus, Cavite', year: 2026,
    cover_photo_id: photos[0], photo_ids: [photos[0], photos[1]], ...changes })
  const json = (c) => `${lit(typeof c === 'string' ? c : JSON.stringify(c))}::jsonb`
  const count = (who, table) => as(who, `SELECT count(*) FROM public.${table};`)
  const insertDraft = (who, project, c) => as(who, `INSERT INTO public.project_website (project_id, content) VALUES (${lit(project)}, ${json(c)})
    RETURNING concat_ws('|', created_by, updated_by, created_at = updated_at);`)
  const saveDraft = (who, project, c) => as(who, `UPDATE public.project_website SET content = ${json(c)} WHERE project_id = ${lit(project)}
    RETURNING concat_ws('|', created_by, updated_by, updated_at > created_at);`)
  const publish = (who, project, slug, c) => as(who, `INSERT INTO public.project_published (project_id, slug, content) VALUES (${lit(project)}, ${lit(slug)}, ${json(c)})
    RETURNING concat_ws('|', slug, published_by, published_at IS NOT NULL);`)
  const republish = (who, project, c) => as(who, `UPDATE public.project_published SET content = ${json(c)} WHERE project_id = ${lit(project)} RETURNING concat_ws('|', slug, published_by);`)
  const unpublish = (who, project) => as(who, `DELETE FROM public.project_published WHERE project_id = ${lit(project)} RETURNING slug;`)
  const draftOf = (project) => value(`SELECT content::text FROM public.project_website WHERE project_id = ${lit(project)}`)
  const publishedOf = (project) => value(`SELECT content::text FROM public.project_published WHERE project_id = ${lit(project)}`)
  const same = (text, c) => text !== '' && JSON.stringify(JSON.parse(text), Object.keys(c).sort()) === JSON.stringify(c, Object.keys(c).sort())

  check('no token (anon): cannot read or write drafts or published projects', ['project_website', 'project_published'].every((t) => refused(count('anon', t), '42501', /permission denied/))
    && refused(insertDraft('anon', house, content()), '42501', /permission denied/) && refused(publish('anon', house, 'x', content()), '42501', /permission denied/), tell(count('anon', 'project_published')))
  check('the service key: cannot read or write drafts, and still cannot read projects or photos', refused(count('service_role', 'project_website'), '42501', /permission denied/)
    && refused(insertDraft('service_role', house, content()), '42501', /permission denied/)
    && refused(count('service_role', 'projects'), '42501', /permission denied/) && refused(count('service_role', 'project_photos'), '42501', /permission denied/))

  // Drafts.
  check('staff without project access: cannot start a website draft (refused by row-level security)', refused(insertDraft(VIEWER, house, content()), '42501', /row-level security/), tell(insertDraft(VIEWER, house, content())))
  check('a deactivated staff member and a signed-in account without a staff profile: cannot start a draft', [INACTIVE, crypto.randomUUID()].every((who) => refused(insertDraft(who, house, content()), '42501', /row-level security/)))
  const started = insertDraft(EDITOR, house, content())
  check('project editor: starts the website draft of a project; who and when recorded by the database', started.ok && started.out === `${EDITOR}|${EDITOR}|t`, tell(started))
  check('the draft is stored exactly as sent', same(draftOf(house), content()), draftOf(house))
  check('a second draft for the same project is a duplicate (23505); a draft for a project that does not exist is refused (23503)',
    refused(insertDraft(ADMIN, house, content()), '23505') && refused(insertDraft(ADMIN, crypto.randomUUID(), content({ cover_photo_id: null, photo_ids: [] })), '23503'))
  check('nobody can choose who saved a draft or when, or move a draft to another project', [
    `INSERT INTO public.project_website (project_id, content, created_by) VALUES (${lit(other)}, ${json(content())}, ${lit(VIEWER)});`,
    `INSERT INTO public.project_website (project_id, content, updated_at) VALUES (${lit(other)}, ${json(content())}, now());`,
    `UPDATE public.project_website SET updated_by = ${lit(VIEWER)} WHERE project_id = ${lit(house)};`,
    `UPDATE public.project_website SET project_id = ${lit(other)} WHERE project_id = ${lit(house)};`,
  ].every((sql) => refused(as(ADMIN, sql), '42501', /permission denied/)))
  const saved = saveDraft(ADMIN, house, content({ title: 'A family house in Imus' }))
  check('administrator: saves the draft; creator kept, editor and time recorded', saved.ok && saved.out === `${EDITOR}|${ADMIN}|t` && same(draftOf(house), content({ title: 'A family house in Imus' })), tell(saved))
  const viewerSave = saveDraft(VIEWER, house, content({ title: 'Changed by viewer' }))
  const viewerRead = as(VIEWER, `SELECT content ->> 'title' FROM public.project_website WHERE project_id = ${lit(house)};`)
  check('staff without project access: can read the draft; a save changes nothing', viewerRead.ok && viewerRead.out === 'A family house in Imus' && viewerSave.ok && viewerSave.out === '', `${tell(viewerRead)} ; ${tell(viewerSave)}`)
  check('nobody can delete or empty the drafts through the API', [ADMIN, EDITOR].every((who) => refused(as(who, `DELETE FROM public.project_website WHERE project_id = ${lit(house)};`), '42501', /permission denied/))
    && refused(as(ADMIN, 'TRUNCATE public.project_website CASCADE;'), '42501', /permission denied/) && refused(as(ADMIN, 'TRUNCATE public.project_published;'), '42501', /permission denied/))

  // The shape rules.
  const L = projectWebsiteLimits
  const ids = (n) => Array.from({ length: n }, () => crypto.randomUUID())
  const without = (key) => { const c = content(); delete c[key]; return c }
  const badShapes = {
    'a missing field': without('location'), 'an extra field': { ...content(), internal_notes: 'x' }, 'a list instead of fields': '[]', 'nothing': 'null',
    'a number as title': content({ title: 5 }), 'a padded title': content({ title: ' padded ' }), 'a title that is too long': content({ title: 'x'.repeat(L.title + 1) }),
    'a line break in the title': content({ title: 'two\nlines' }), 'a description that is too long': content({ description: 'x'.repeat(L.description + 1) }),
    'a control character in the description': content({ description: 'bell\u0007' }), 'an unknown kind of category': content({ category: 'Bad Type' }),
    'a padded location': content({ location: 'Imus ' }), 'a location that is too long': content({ location: 'x'.repeat(L.location + 1) }),
    'a year before the range': content({ year: L.yearMin - 1 }), 'a year after the range': content({ year: L.yearMax + 1 }), 'a year as text': content({ year: '2026' }), 'half a year': content({ year: 2026.5 }),
    'a cover that is not an id': content({ cover_photo_id: 'cover.webp', photo_ids: ['cover.webp'] }), 'a cover that is not among the chosen photos': content({ cover_photo_id: photos[2] }),
    'an id in capital letters': content({ cover_photo_id: null, photo_ids: [photos[0].toUpperCase()] }), 'photos that are not a list': content({ cover_photo_id: null, photo_ids: photos[0] }),
    'too many photos': content({ cover_photo_id: null, photo_ids: ids(L.photos + 1) }), 'the same photo twice': content({ photo_ids: [photos[0], photos[0]] }),
    'a number among the photos': content({ cover_photo_id: null, photo_ids: [5] }),
  }
  const shapeAnswers = Object.entries(badShapes).map(([label, c]) => [label, saveDraft(ADMIN, house, c)])
  check(`rules: ${shapeAnswers.length} wrong shapes of the website details are each refused (23514)`, shapeAnswers.every(([, a]) => refused(a, '23514')),
    shapeAnswers.filter(([, a]) => !refused(a, '23514')).map(([label, a]) => `${label}: ${tell(a)}`).join(' ; '))
  check('rules: nothing was saved by the refused attempts', same(draftOf(house), content({ title: 'A family house in Imus' })))
  const goodShapes = [
    content({ title: 'x'.repeat(L.title), description: `${'ñ'.repeat(L.description - 2)}\n\t`, location: 'x'.repeat(L.location), year: L.yearMin }),
    content({ year: L.yearMax, cover_photo_id: null, photo_ids: ids(L.photos) }),
    content({ title: '', description: '', category: '', location: '', year: null, cover_photo_id: null, photo_ids: [] }),
  ]
  check('rules: the longest allowed texts, the first and last year, the most photos and an empty draft are accepted', goodShapes.every((c) => saveDraft(EDITOR, house, c).ok && same(draftOf(house), c)))

  // Publishing.
  const ready = content()
  saveDraft(EDITOR, house, ready)
  check('project editor: cannot publish (refused by row-level security); staff without project access neither', [EDITOR, VIEWER].every((who) => refused(publish(who, house, 'a-house-in-imus', ready), '42501', /row-level security/)), tell(publish(EDITOR, house, 'a-house-in-imus', ready)))
  // They cannot even see the draft, so the publish rule stops them first.
  check('a deactivated staff member and a non-staff account: cannot publish', [INACTIVE, crypto.randomUUID()].every((who) => refused(publish(who, house, 'a-house-in-imus', ready), 'BWPDR')) && count(ADMIN, 'project_published').out === '0', tell(publish(INACTIVE, house, 'a-house-in-imus', ready)))
  check('administrator: something other than the saved draft cannot be published (BWPDR)', refused(publish(ADMIN, house, 'a-house-in-imus', content({ title: 'Not the draft' })), 'BWPDR')
    && refused(publish(ADMIN, house, 'a-house-in-imus', { ...ready, internal_notes: 'Staff only note.' }), 'BWPDR'), tell(publish(ADMIN, house, 'a-house-in-imus', content({ title: 'Not the draft' }))))
  check('administrator: a project without a saved draft cannot be published (BWPDR)', refused(publish(ADMIN, other, 'other-job', ready), 'BWPDR'), tell(publish(ADMIN, other, 'other-job', ready)))
  const incomplete = {
    'no title': content({ title: '' }), 'no photo': content({ cover_photo_id: null, photo_ids: [] }), 'no cover': content({ cover_photo_id: null }),
    "another project's photo": content({ photo_ids: [photos[0], otherPhoto] }), 'a photo that does not exist': content({ photo_ids: [photos[0], crypto.randomUUID()] }),
  }
  const incompleteAnswers = Object.entries(incomplete).map(([label, c]) => [label, saveDraft(EDITOR, house, c).ok ? publish(ADMIN, house, 'a-house-in-imus', c) : { ok: true, out: 'draft not saved' }])
  check("administrator: a draft without a title, without photos, without a cover, with another project's photo or with a missing photo cannot be published (BWPRQ)",
    incompleteAnswers.every(([, a]) => refused(a, 'BWPRQ')) && count(ADMIN, 'project_published').out === '0', incompleteAnswers.map(([label, a]) => `${label}: ${tell(a)}`).join(' ; '))
  saveDraft(EDITOR, house, ready)
  check('administrator: an address that is not plain words with hyphens, or longer than allowed, is refused (23514)', ['Has Capitals', 'two--hyphens', '-leading', 'trailing-', 'under_score', '', 'x'.repeat(L.slug + 1)]
    .every((slug) => refused(publish(ADMIN, house, slug, ready), '23514')) && count(ADMIN, 'project_published').out === '0')
  check('administrator: cannot choose who published or when', refused(as(ADMIN, `INSERT INTO public.project_published (project_id, slug, content, published_by) VALUES (${lit(house)}, 'a-house-in-imus', ${json(ready)}, ${lit(VIEWER)});`), '42501', /permission denied/)
    && refused(as(ADMIN, `INSERT INTO public.project_published (project_id, slug, content, published_at) VALUES (${lit(house)}, 'a-house-in-imus', ${json(ready)}, '2020-01-01');`), '42501', /permission denied/))
  const live = publish(ADMIN, house, 'a-house-in-imus', ready)
  check('administrator: publishes the saved draft; address, who and when recorded', live.ok && live.out === `a-house-in-imus|${ADMIN}|t` && same(publishedOf(house), ready), tell(live))
  check('publishing the same project twice is a duplicate (23505)', refused(publish(ADMIN, house, 'another-address', ready), '23505'))
  insertDraft(EDITOR, other, content({ title: 'Other job', cover_photo_id: otherPhoto, photo_ids: [otherPhoto] }))
  check('two projects cannot share one address (23505)', refused(publish(ADMIN, other, 'a-house-in-imus', content({ title: 'Other job', cover_photo_id: otherPhoto, photo_ids: [otherPhoto] })), '23505'))

  // Who reads what.
  const publicRead = as('service_role', `SELECT concat_ws('|', slug, content ->> 'title', published_at IS NOT NULL) FROM public.project_published;`)
  check('the service key (the public website, through the backend): reads address, content and date of published projects', publicRead.ok && publicRead.out === 'a-house-in-imus|A house in Imus|t', tell(publicRead))
  check('the service key: cannot read the project id or who published, and cannot change, add or remove a published project', [
    'SELECT project_id FROM public.project_published;', 'SELECT published_by FROM public.project_published;', 'SELECT * FROM public.project_published;',
    `UPDATE public.project_published SET content = ${json(ready)} WHERE project_id = ${lit(house)};`, `DELETE FROM public.project_published WHERE slug = 'a-house-in-imus';`,
    `INSERT INTO public.project_published (project_id, slug, content) VALUES (${lit(other)}, 'x', ${json(ready)});`,
  ].every((sql) => refused(as('service_role', sql), '42501', /permission denied/)))
  check('the published copy holds only the seven website fields: no internal note, internal description, street address or date of the project',
    Object.keys(JSON.parse(publishedOf(house))).sort().join() === 'category,cover_photo_id,description,location,photo_ids,title,year'
    && !/Staff only note|Internal description|Private Street|2026-01-10|2026-06-30/.test(value('SELECT string_agg(p::text, \' \') FROM public.project_published AS p')))
  check('every active staff member can see what is published; a deactivated one and a non-staff account see nothing (drafts neither)',
    [ADMIN, EDITOR, VIEWER].every((who) => count(who, 'project_published').out === '1' && count(who, 'project_website').out === '2')
    && [INACTIVE, crypto.randomUUID()].every((who) => count(who, 'project_published').out === '0' && count(who, 'project_website').out === '0'))

  // The draft changes; the published copy does not.
  const next = content({ title: 'A house in Imus, finished', description: 'New text, not public yet.', cover_photo_id: photos[2], photo_ids: [photos[2], photos[0]] })
  saveDraft(EDITOR, house, next)
  check('the draft is edited after publication: the published copy stays exactly as it was', same(draftOf(house), next) && same(publishedOf(house), ready))
  check('an edit of the internal project changes neither the draft nor the published copy', as(EDITOR, `UPDATE public.projects SET name = 'Renamed internally', location = 'Elsewhere', description = 'Changed.' WHERE id = ${lit(house)} RETURNING id;`).out === house
    && same(draftOf(house), next) && same(publishedOf(house), ready))
  check('project editor: cannot publish the changes, change the published copy or unpublish', refused(publish(EDITOR, other, 'other-job', JSON.parse(draftOf(other))), '42501', /row-level security/)
    && republish(EDITOR, house, next).out === '' && unpublish(EDITOR, house).out === '' && unpublish(VIEWER, house).out === '' && same(publishedOf(house), ready))
  check('administrator: cannot change the address of a published project, or publish changes that are not the saved draft (BWPDR)',
    refused(as(ADMIN, `UPDATE public.project_published SET slug = 'new-address' WHERE project_id = ${lit(house)};`), '42501', /permission denied/)
    && refused(republish(ADMIN, house, content({ title: 'Not the draft' })), 'BWPDR') && same(publishedOf(house), ready))
  const firstTime = value(`SELECT published_at FROM public.project_published WHERE project_id = ${lit(house)}`)
  const again = republish(ADMIN, house, next)
  check('administrator: publishes the changes; same address, new content, new time', again.ok && again.out === `a-house-in-imus|${ADMIN}` && same(publishedOf(house), next)
    && value(`SELECT published_at > ${lit(firstTime)} FROM public.project_published WHERE project_id = ${lit(house)}`) === 't', tell(again))
  saveDraft(EDITOR, house, content({ title: '', cover_photo_id: photos[2], photo_ids: [photos[2], photos[0]] }))
  check('a draft that has lost its title cannot replace the published copy (BWPRQ); the published copy stays', refused(republish(ADMIN, house, JSON.parse(draftOf(house))), 'BWPRQ') && same(publishedOf(house), next))
  saveDraft(EDITOR, house, next)

  // Photos: the guard, and the internal originals.
  const removePhoto = (who, id) => as(who, `DELETE FROM public.project_photos WHERE id = ${lit(id)} RETURNING id;`)
  check('a photo that is shown on the website cannot be removed from the project, by an editor or an administrator (BWPUB)', refused(removePhoto(EDITOR, photos[2]), 'BWPUB') && refused(removePhoto(ADMIN, photos[0]), 'BWPUB')
    && value(`SELECT count(*) FROM public.project_photos WHERE project_id = ${lit(house)}`) === '4', tell(removePhoto(EDITOR, photos[2])))
  check('a photo that is not on the website can be removed as before', removePhoto(EDITOR, photos[3]).out === photos[3])
  check('a photo that is only chosen in a draft (project not published) can be removed; publishing that draft is then refused (BWPRQ)', removePhoto(EDITOR, otherPhoto).out === otherPhoto
    && refused(publish(ADMIN, other, 'other-job', JSON.parse(draftOf(other))), 'BWPRQ'), tell(publish(ADMIN, other, 'other-job', JSON.parse(draftOf(other)))))
  saveDraft(EDITOR, house, content({ title: 'A house in Imus, finished', cover_photo_id: photos[2], photo_ids: [photos[2]] }))
  check('taking a photo out of the DRAFT does not free it while the published copy still shows it', refused(removePhoto(EDITOR, photos[0]), 'BWPUB'))
  const fewer = republish(ADMIN, house, JSON.parse(draftOf(house)))
  check('once the change is published the photo is no longer public and can be removed; removing it from the website never deleted the internal photo itself',
    fewer.ok && value(`SELECT count(*) FROM public.project_photos WHERE id = ${lit(photos[0])}`) === '1' && removePhoto(EDITOR, photos[0]).out === photos[0], tell(fewer))

  // Unpublishing.
  const projectBefore = value(`SELECT p::text FROM public.projects AS p WHERE id = ${lit(house)}`)
  const gone = unpublish(ADMIN, house)
  check('administrator: unpublishes; the published copy is gone and the service key reads no project', gone.ok && gone.out === 'a-house-in-imus' && count('service_role', 'project_published').out === '0', tell(gone))
  check('unpublishing kept the draft, the internal project (unchanged) and its photos', same(draftOf(house), JSON.parse(draftOf(house))) && draftOf(house).includes('A house in Imus, finished')
    && value(`SELECT p::text FROM public.projects AS p WHERE id = ${lit(house)}`) === projectBefore && value(`SELECT count(*) FROM public.project_photos WHERE project_id = ${lit(house)}`) === '2')
  check('after unpublishing a photo can be removed again, and the project can be published again under an address', removePhoto(EDITOR, photos[1]).out === photos[1]
    && publish(ADMIN, house, 'a-house-in-imus-2', JSON.parse(draftOf(house))).ok && count('service_role', 'project_published').out === '1')

  // ---- 4. The existing functions, and access over time ----
  const service = (expression) => as('service_role', `SELECT ${expression};`)
  const off = service(`count(*) FROM public.admin_update_staff_profile(p_user_id => ${lit(EDITOR)}, p_full_name => NULL, p_role => NULL, p_is_active => false, p_can_manage_inquiries => NULL)`)
  check('existing staff function still works: a deactivated editor sees no draft and cannot save one', off.ok && off.out === '1' && count(EDITOR, 'project_website').out === '0'
    && saveDraft(EDITOR, house, content()).out === '', tell(off))
  const on = service(`count(*) FROM public.admin_update_staff_profile(p_user_id => ${lit(EDITOR)}, p_full_name => NULL, p_role => NULL, p_is_active => true, p_can_manage_inquiries => NULL)`)
  const revoked = as(ADMIN, `DELETE FROM public.project_editors WHERE staff_id = ${lit(EDITOR)} RETURNING staff_id;`)
  check('project access removed: the former editor can still read the draft but no longer save it', on.ok && revoked.ok && revoked.out === EDITOR && count(EDITOR, 'project_website').out === '2'
    && saveDraft(EDITOR, house, content()).out === '', `${tell(on)} ; ${tell(revoked)}`)
  const published = service('(SELECT count(*) FROM jsonb_object_keys(public.website_get_published()))')
  check('existing public website read still returns its nine documents', published.ok && published.out === '9', tell(published))
  check('the trigger functions cannot be called by hand through the API', ['anon', 'service_role', ADMIN].every((who) => refused(as(who, 'SELECT braunwork_private.project_website_stamp();'), '42501')))
  check('the schema did not change while the website side was used', schemaExport() === schema1)

  // ---- 5. Rollback ----
  const withRows = dataFingerprint(tables1)
  r = psql(dryRun(rollback))
  const refusedDry = r.status !== 0 && /P2 rollback refused: 2 website draft\(s\) and 1 published project\(s\) are stored/.test(r.err)
  r = psql(rollback)
  check('rollback while drafts exist: refused (also as a dry run); schema and every row unchanged', refusedDry && r.status !== 0 && /P2 rollback refused: 2 website draft\(s\)/.test(r.err)
    && schemaExport() === schema1 && dataFingerprint(tables1) === withRows, r.err)
  // Only here, in the throwaway container: empty the two tables as the
  // database owner so that the rollback itself can be rehearsed.
  const emptied = psql('DELETE FROM public.project_published;\nDELETE FROM public.project_website;')
  check('rehearsal only: the two website tables emptied as the database owner', emptied.status === 0, emptied.err)
  const dataBeforeRollback = dataFingerprint(tables0)
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && dataFingerprint(tables0) === dataBeforeRollback && tableList().join() === tables1.join(), r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before P2, byte for byte (the photo table has its two triggers again)', schemaExport() === schema0 && photoTriggers() === photoTriggers0)
  check('rollback: roles unchanged; no project, photo or other stored row changed', roleFingerprint() === roles0 && dataFingerprint(tables0) === dataBeforeRollback && tableList().join() === tables0.join())
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /P2 rollback refused: the project website side is not applied here/.test(r.err), r.err)

  // ---- 6. P2 again, and the older rollbacks with P2 in place ----
  r = psql(p2)
  check('P2 again after the rollback: exit 0; the schema equals the schema after the first P2', r.status === 0 && schemaExport() === schema1, r.err)
  const cleared = psql('DELETE FROM public.project_photos;\nDELETE FROM public.projects;\nDELETE FROM public.project_editors;')
  const p1Rollback = read('backend/sql/p1_projects_rollback.sql')
  r = psql(dryRun(p1Rollback))
  const r2 = psql(p1Rollback)
  check('with the website side in place the Projects rollback cannot run (also on empty tables); nothing changed', cleared.status === 0 && r.status !== 0 && r2.status !== 0 && /cannot drop table/.test(r2.err) && schemaExport() === schema1, `${cleared.err} ${r.err} ${r2.err}`)
  const order = [psql(rollback), psql(dryRun(p1Rollback)), psql(p2)]
  check('the right order works: P2 rollback, then the Projects rollback (as a dry run) passes; P2 again', order.every((x) => x.status === 0) && schemaExport() === schema1, order.map((x) => x.err).join(' '))
  r = psql(dryRun(read('backend/sql/w2_website_pages_rollback.sql')))
  check('with the website side in place: the W2 rollback still passes as a dry run (nothing changed)', r.status === 0 && schemaExport() === schema1, r.err)
  check('afterwards: the project tables and the two website tables are empty', value(`SELECT (SELECT count(*) FROM public.projects) + (SELECT count(*) FROM public.project_photos) + (SELECT count(*) FROM public.project_editors)
    + (SELECT count(*) FROM public.project_website) + (SELECT count(*) FROM public.project_published)`) === '0')

  return { schemaBefore: sha256(schema0), schemaAfter: sha256(schema1) }
}

let summary
try {
  summary = main()
} catch (error) {
  check('rehearsal ran to the end', false, error.stack ?? error.message)
}
const failed = results.filter((x) => !x.ok)
console.log(results.map((x) => `${x.ok ? 'PASS' : 'FAIL'} ${x.name}${x.ok ? '' : ` :: ${x.detail}`}`).join('\n'))
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before P2 ${summary.schemaBefore.slice(0, 12)}, after P2 ${summary.schemaAfter.slice(0, 12)}` : ''}`)
process.exitCode = failed.length ? 1 : 0
