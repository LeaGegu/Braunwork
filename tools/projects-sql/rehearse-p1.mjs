// Rehearses the Projects migration (P1) and its rollback in a THROWAWAY
// container.
//
//   node tools/projects-sql/rehearse-p1.mjs
//
// Needs the running container bw-rehearsal-db in the state of the shared
// database before Projects: baseline, Migration A, the last-admin fix, W1
// and W2 (bash tools/website-sql/setup-rehearsal.sh, then
// node tools/website-sql/rehearse-w2.mjs). It refuses any other container
// and never opens a network connection: every statement goes through
// `docker exec bw-rehearsal-db psql`. Fake data only. Never the local
// Supabase stack, never the shared database.
//
// Steps: P1 dry run (nothing may change) -> P1 (only additions; existing
// rows untouched) -> a second run is refused -> what each kind of person
// can and cannot do, asked the way the API asks (login role authenticator,
// then anon / authenticated with a staff member's id / service_role) ->
// the existing staff and website functions still work -> rollback refused
// while projects exist -> rollback on empty tables gives the schema before
// P1, byte for byte -> P1 again -> the older W2 and W1 rollbacks still pass
// their own checks with P1 in place. Leaves P1 applied.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { projectLimits, projectStatuses } from '../../shared/projectSpec.js'

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const P1_FILE = 'backend/sql/p1_projects.sql'
export const P1_ROLLBACK_FILE = 'backend/sql/p1_projects_rollback.sql'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const EDITOR = '22222222-2222-4222-8222-222222222222' // staff; becomes a project editor
const VIEWER = '44444444-4444-4444-8444-444444444444' // staff without project access
const INACTIVE = '55555555-5555-4555-8555-555555555555' // deactivated staff
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 600) }) }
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

// Asks the way the API does: logged in as authenticator (inside the
// container, over its own loopback), with the caller's identity in the
// request settings, then the API role. `who` is 'anon', 'service_role' or a
// staff member's id (role authenticated). Every statement is its own
// transaction. Answers { ok, out } or { ok: false, code, message }.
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
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=p1rehearsal'])
  if (r.status !== 0) throw new Error(r.err)
  return r.out
}
const tableList = () => value(`SELECT string_agg(format('%I.%I', schemaname, tablename), ',' ORDER BY schemaname, tablename)
  FROM pg_catalog.pg_tables WHERE schemaname IN ('public', 'braunwork_private')`).split(',')
// Every row of the given tables, as one fingerprint.
const dataFingerprint = (tables) => value(`SELECT md5(concat_ws('|',\n${tables.map((t) =>
  `(SELECT md5(coalesce(string_agg(x::text, E'\\n' ORDER BY x::text), '')) FROM ${t} AS x)`).join(',\n')}))`)
const roleFingerprint = () => value(`SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s', r.rolname, m.rolname, g.rolname, am.admin_option, am.inherit_option, am.set_option), E'\\n'
  ORDER BY r.rolname, m.rolname, g.rolname), '')) || '/' || (SELECT string_agg(format('%s:%s', n.nspname, n.nspacl), ',' ORDER BY n.nspname) FROM pg_namespace AS n WHERE n.nspname IN ('public', 'braunwork_private'))
  || '/' || (SELECT md5(string_agg(format('%s|%s|%s|%s|%s', rolname, rolsuper, rolcanlogin, rolbypassrls, rolinherit), ',' ORDER BY rolname)) FROM pg_roles)
  FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member JOIN pg_roles AS g ON g.oid = am.grantor`)
// True when `after` is `before` with lines added and nothing else: no
// existing line removed or changed.
const onlyAdditions = (before, after) => {
  const old = before.split('\n')
  let i = 0
  for (const line of after.split('\n')) if (i < old.length && line === old[i]) i += 1
  return i === old.length
}

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const p1 = read(P1_FILE)
  const rollback = read(P1_ROLLBACK_FILE)
  const start = value(`SELECT (to_regprocedure('braunwork_private.website_validate_fields(jsonb, jsonb)') IS NOT NULL)::text || '/' ||
    (to_regclass('public.projects') IS NOT NULL OR to_regclass('public.project_editors') IS NOT NULL)::text`)
  if (start !== 'true/false') throw new Error(`the container must have W2 and not Projects (found ${start}); create a fresh one`)

  // Two more fake staff members: one without project access, one deactivated.
  const added = psql(`INSERT INTO auth.users (id, aud, role, email, created_at, updated_at) VALUES
    (${lit(VIEWER)}, 'authenticated', 'authenticated', 'rehearsal-viewer@example.test', now(), now()),
    (${lit(INACTIVE)}, 'authenticated', 'authenticated', 'rehearsal-inactive@example.test', now(), now()) ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.staff_profiles (id, full_name, role, can_manage_inquiries, is_active) VALUES
    (${lit(VIEWER)}, 'Rehearsal Viewer', 'staff', false, true),
    (${lit(INACTIVE)}, 'Rehearsal Inactive', 'staff', false, false) ON CONFLICT (id) DO NOTHING;`, { user: 'supabase_admin' })
  if (added.status !== 0) throw new Error(`could not add the fake staff members: ${added.err}`)
  // A real Supabase project's auth.uid() (see auth-uid.sql for why).
  const uid = psql(read('tools/projects-sql/auth-uid.sql'), { user: 'supabase_admin' })
  if (uid.status !== 0) throw new Error(`could not install the current auth.uid(): ${uid.err}`)
  const known = as(ADMIN, 'SELECT auth.uid();')
  if (!known.ok || known.out !== ADMIN) throw new Error(`the signed-in person is not recognised in this container: ${tell(known)}`)

  const staffTable = () => value(`SELECT concat_ws('/',
    (SELECT string_agg(attname || ':' || atttypid::regtype, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = 'public.staff_profiles'::regclass AND attnum > 0 AND NOT attisdropped),
    (SELECT string_agg(tgname, ',' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.staff_profiles'::regclass AND NOT tgisinternal),
    (SELECT string_agg(polname, ',' ORDER BY polname) FROM pg_policy WHERE polrelid = 'public.staff_profiles'::regclass),
    (SELECT relacl::text FROM pg_class WHERE oid = 'public.staff_profiles'::regclass))`)
  const staffTable0 = staffTable()
  const tables0 = tableList()
  const schema0 = schemaExport()
  const data0 = dataFingerprint(tables0)
  const roles0 = roleFingerprint()

  // ---- 1. Dry run ----
  let r = psql(dryRun(p1))
  check('P1 dry run: exit 0', r.status === 0, r.err)
  check('P1 dry run: schema, every stored row and the roles unchanged', schemaExport() === schema0 && dataFingerprint(tables0) === data0 && roleFingerprint() === roles0 && tableList().join() === tables0.join())

  // ---- 2. Apply ----
  r = psql(p1)
  check('P1: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  const tables1 = tableList()
  check('P1: roles, role memberships and schema grants unchanged', roleFingerprint() === roles0)
  check('P1: every stored row of every existing table unchanged', dataFingerprint(tables0) === data0)
  check('P1: the schema only gained lines; no existing line was removed or changed', schema1 !== schema0 && onlyAdditions(schema0, schema1))
  check('P1: exactly three new tables, all empty', tables1.filter((t) => !tables0.includes(t)).join() === 'public.project_editors,public.project_photos,public.projects'
    && value('SELECT (SELECT count(*) FROM public.projects) + (SELECT count(*) FROM public.project_photos) + (SELECT count(*) FROM public.project_editors)') === '0')
  check('P1: the staff table has the same columns, triggers, policies and grants as before', staffTable() === staffTable0 && staffTable0.includes('can_manage_website'), staffTable())
  check('P1: no new function in the public schema (nothing new is callable through the API)', value(`SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE '%project%'`) === '0')
  r = psql(p1)
  check('P1 a second time: refused by its preflight, nothing changed', r.status !== 0 && /P1 preflight failed: Projects is already applied/.test(r.err) && schemaExport() === schema1 && dataFingerprint(tables0) === data0, r.err)

  // ---- 3. Who can do what ----
  const count = (who, table = 'projects') => as(who, `SELECT count(*) FROM public.${table};`)
  for (const who of ['anon', 'service_role']) {
    check(`${who}: cannot read projects, photos or the editor list`, ['projects', 'project_photos', 'project_editors'].every((t) => refused(count(who, t), '42501', /permission denied/)), tell(count(who)))
    check(`${who}: cannot create a project`, refused(as(who, "INSERT INTO public.projects (name, project_type) VALUES ('Nope', 'other');"), '42501', /permission denied/))
  }

  // An administrator creates a project.
  const made = as(ADMIN, `INSERT INTO public.projects (name, project_type, location, description, internal_notes, start_date, expected_completion_date)
    VALUES ('Rehearsal house', 'residential_construction', 'Imus, Cavite', E'Line one.\\nLine two.', 'Staff only note.', '2026-01-10', '2026-06-30')
    RETURNING concat_ws('|', id, status, created_by, updated_by, created_at = updated_at, description, internal_notes);`)
  const [projectId, ...madeRest] = made.ok ? made.out.split('|') : []
  check('admin: creates a project; status Planning, who and when filled in by the database', made.ok && madeRest.join('|') === `planning|${ADMIN}|${ADMIN}|t|Line one.\nLine two.|Staff only note.`, tell(made))
  check('admin: cannot choose the id, the creator or the timestamps', [
    `INSERT INTO public.projects (id, name, project_type) VALUES (gen_random_uuid(), 'X', 'other');`,
    `INSERT INTO public.projects (name, project_type, created_by) VALUES ('X', 'other', ${lit(VIEWER)});`,
    `INSERT INTO public.projects (name, project_type, updated_at) VALUES ('X', 'other', now());`,
    `UPDATE public.projects SET created_by = ${lit(VIEWER)} WHERE id = ${lit(projectId)};`,
    `UPDATE public.projects SET updated_at = now() WHERE id = ${lit(projectId)};`,
    `UPDATE public.projects SET id = gen_random_uuid() WHERE id = ${lit(projectId)};`,
  ].every((sql) => refused(as(ADMIN, sql), '42501', /permission denied/)))

  // The fixed rules of a project.
  const bad = (set) => as(ADMIN, `UPDATE public.projects SET ${set} WHERE id = ${lit(projectId)};`)
  check('rules: an unknown status, a blank or too long name, a control character, a bad type and wrong date order are refused (23514)', [
    "status = 'archived'", "name = ''", "name = ' padded '", `name = repeat('x', ${projectLimits.name + 1})`, "name = E'two\\nlines'", "name = E'bell\\x07'",
    "project_type = 'Bad Type'", `location = repeat('x', ${projectLimits.location + 1})`, `description = repeat('x', ${projectLimits.description + 1})`,
    `internal_notes = repeat('x', ${projectLimits.internalNotes + 1})`, "description = E'bell\\x07'",
    "expected_completion_date = '2026-01-09'", "actual_completion_date = '2026-01-09'",
  ].every((set) => refused(bad(set), '23514')), [
    "status = 'archived'", "name = ''", "name = E'two\\nlines'", "project_type = 'Bad Type'", "expected_completion_date = '2026-01-09'",
  ].map((set) => `${set}: ${tell(bad(set))}`).join(' ; '))
  check('rules: the longest allowed texts, every status and a same-day completion are accepted', [
    `name = repeat('x', ${projectLimits.name})`, `description = repeat('ñ', ${projectLimits.description})`, `internal_notes = repeat('x', ${projectLimits.internalNotes})`,
    ...projectStatuses.map((status) => `status = ${lit(status)}`), "actual_completion_date = '2026-01-10'", "actual_completion_date = NULL, start_date = NULL",
    "name = 'Rehearsal house', description = E'Line one.\\nLine two.', internal_notes = 'Staff only note.', status = 'planning', start_date = '2026-01-10'",
  ].every((set) => bad(set).ok))
  check('rules: an invalid date is refused', refused(bad("start_date = '2026-02-30'"), '22008'), tell(bad("start_date = '2026-02-30'")))

  // Staff without project access: read only.
  const seen = as(VIEWER, `SELECT concat_ws('|', name, internal_notes) FROM public.projects WHERE id = ${lit(projectId)};`)
  check('staff without project access: can read the project, including the internal notes', seen.ok && seen.out === 'Rehearsal house|Staff only note.', tell(seen))
  check('staff without project access: cannot create a project (refused by row-level security)', refused(as(VIEWER, "INSERT INTO public.projects (name, project_type) VALUES ('Nope', 'other');"), '42501', /row-level security/))
  const viewerEdit = as(VIEWER, `UPDATE public.projects SET name = 'Changed by viewer' WHERE id = ${lit(projectId)} RETURNING id;`)
  check('staff without project access: an edit changes nothing', viewerEdit.ok && viewerEdit.out === '' && value(`SELECT name FROM public.projects WHERE id = ${lit(projectId)}`) === 'Rehearsal house', tell(viewerEdit))
  check('staff without project access: cannot give themselves access', refused(as(VIEWER, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(VIEWER)});`), '42501', /row-level security/))
  check('nobody can delete or empty the project table through the API', [ADMIN, VIEWER].every((who) => refused(as(who, `DELETE FROM public.projects WHERE id = ${lit(projectId)};`), '42501', /permission denied/))
    && refused(as(ADMIN, 'TRUNCATE public.projects CASCADE;'), '42501', /permission denied/))

  // A signed-in account that is not staff, and a deactivated staff member.
  const stranger = crypto.randomUUID()
  for (const [label, who] of [['a signed-in account without a staff profile', stranger], ['a deactivated staff member', INACTIVE]]) {
    const c = count(who)
    const p = count(who, 'project_photos')
    check(`${label}: sees no project and no photo, and cannot create one`, c.ok && c.out === '0' && p.ok && p.out === '0'
      && refused(as(who, "INSERT INTO public.projects (name, project_type) VALUES ('Nope', 'other');"), '42501', /row-level security/), tell(c))
  }

  // An administrator gives project access.
  const granted = as(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(EDITOR)}) RETURNING concat_ws('|', staff_id, granted_by);`)
  check('admin: gives a staff member project access; who gave it is recorded by the database', granted.ok && granted.out === `${EDITOR}|${ADMIN}`, tell(granted))
  check('admin: cannot record someone else as the giver', refused(as(ADMIN, `INSERT INTO public.project_editors (staff_id, granted_by) VALUES (${lit(VIEWER)}, ${lit(VIEWER)});`), '42501', /permission denied/))
  check('admin: cannot give access to an id that is not a staff member', refused(as(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(stranger)});`), '23503'))
  check('admin: giving it twice is a duplicate (23505), which the backend treats as done', refused(as(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(EDITOR)});`), '23505'))
  check('the editor list: an administrator sees it, the editor sees only their own row, other staff see nothing',
    count(ADMIN, 'project_editors').out === '1' && count(EDITOR, 'project_editors').out === '1' && count(VIEWER, 'project_editors').out === '0' && count(INACTIVE, 'project_editors').out === '0')
  check('a project editor cannot give access to others or remove their own row as a way around the administrator', refused(as(EDITOR, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(VIEWER)});`), '42501', /row-level security/)
    && as(EDITOR, `DELETE FROM public.project_editors WHERE staff_id = ${lit(EDITOR)} RETURNING staff_id;`).out === '' && count(ADMIN, 'project_editors').out === '1')

  // The project editor.
  const own = as(EDITOR, "INSERT INTO public.projects (name, project_type) VALUES ('Editor cabinet job', 'modular_cabinetry') RETURNING concat_ws('|', id, created_by);")
  const editorProject = own.ok ? own.out.split('|')[0] : ''
  check('project editor: creates a project of their own', own.ok && own.out.endsWith(`|${EDITOR}`), tell(own))
  const edited = as(EDITOR, `UPDATE public.projects SET status = 'ongoing', location = 'Bacoor, Cavite' WHERE id = ${lit(projectId)}
    RETURNING concat_ws('|', status, location, created_by, updated_by, updated_at > created_at);`)
  check("project editor: edits the administrator's project; creator kept, editor and time recorded", edited.ok && edited.out === `ongoing|Bacoor, Cavite|${ADMIN}|${EDITOR}|t`, tell(edited))
  check('project editor: cannot delete a project', refused(as(EDITOR, `DELETE FROM public.projects WHERE id = ${lit(editorProject)};`), '42501', /permission denied/))

  // Photos (the list; the files are in Storage, which this container does not have).
  const photo = crypto.randomUUID()
  const addPhoto = (who, id, project) => as(who, `INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (${lit(id)}, ${lit(project)}, 1600, 1200, 245000) RETURNING concat_ws('|', id, created_by);`)
  const first = addPhoto(EDITOR, photo, projectId)
  check('project editor: adds a photo to a project; who added it is recorded', first.ok && first.out === `${photo}|${EDITOR}`, tell(first))
  check('staff without project access: sees the photo, cannot add one, and a removal changes nothing', count(VIEWER, 'project_photos').out === '1'
    && refused(addPhoto(VIEWER, crypto.randomUUID(), projectId), '42501', /row-level security/)
    && as(VIEWER, `DELETE FROM public.project_photos WHERE id = ${lit(photo)} RETURNING id;`).out === '' && count(ADMIN, 'project_photos').out === '1')
  check('photos: a photo for a project that does not exist is refused (23503); a photo cannot be changed or moved to another project', refused(addPhoto(ADMIN, crypto.randomUUID(), crypto.randomUUID()), '23503')
    && refused(as(ADMIN, `UPDATE public.project_photos SET project_id = ${lit(editorProject)} WHERE id = ${lit(photo)};`), '42501', /permission denied/))
  check('photos: impossible sizes are refused (23514)', refused(as(ADMIN, `INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (gen_random_uuid(), ${lit(projectId)}, 0, 10, 10);`), '23514'))
  const fill = as(ADMIN, `INSERT INTO public.project_photos (id, project_id, width, height, bytes) SELECT gen_random_uuid(), ${lit(projectId)}, 800, 600, 1000 FROM generate_series(1, ${projectLimits.photosPerProject - 1});`)
  const over = addPhoto(ADMIN, crypto.randomUUID(), projectId)
  const bulk = as(ADMIN, `INSERT INTO public.project_photos (id, project_id, width, height, bytes) SELECT gen_random_uuid(), ${lit(editorProject)}, 800, 600, 1000 FROM generate_series(1, ${projectLimits.photosPerProject + 1});`)
  check(`photos: a project holds ${projectLimits.photosPerProject}; one more is refused (BWP60), also inside one large insert`, fill.ok && refused(over, 'BWP60') && refused(bulk, 'BWP60')
    && value(`SELECT count(*) FROM public.project_photos WHERE project_id = ${lit(projectId)}`) === String(projectLimits.photosPerProject)
    && value(`SELECT count(*) FROM public.project_photos WHERE project_id = ${lit(editorProject)}`) === '0', `${tell(fill)} ; ${tell(over)} ; ${tell(bulk)}`)
  const removed = as(EDITOR, `DELETE FROM public.project_photos WHERE id = ${lit(photo)} RETURNING id;`)
  check('project editor: removes a photo from a project', removed.ok && removed.out === photo, tell(removed))

  // ---- 4. The existing functions and project access over time ----
  const service = (expression) => as('service_role', `SELECT ${expression};`)
  const off = service(`count(*) FROM public.admin_update_staff_profile(p_user_id => ${lit(EDITOR)}, p_full_name => NULL, p_role => NULL, p_is_active => false, p_can_manage_inquiries => NULL)`)
  check('existing staff function still works: deactivating the editor; they then see no project and cannot create one', off.ok && off.out === '1' && count(EDITOR).out === '0'
    && refused(as(EDITOR, "INSERT INTO public.projects (name, project_type) VALUES ('Nope', 'other');"), '42501', /row-level security/), tell(off))
  const on = service(`count(*) FROM public.admin_update_staff_profile(p_user_id => ${lit(EDITOR)}, p_full_name => NULL, p_role => NULL, p_is_active => true, p_can_manage_inquiries => NULL)`)
  check('reactivated: the editor can edit again (project access is kept across a deactivation)', on.ok && as(EDITOR, `UPDATE public.projects SET location = 'Imus, Cavite' WHERE id = ${lit(projectId)} RETURNING id;`).out === projectId, tell(on))
  const web = service(`public.admin_set_staff_website_access(${lit(ADMIN)}, ${lit(EDITOR)}, true, ${lit(crypto.randomUUID())})`)
  const webOff = service(`public.admin_set_staff_website_access(${lit(ADMIN)}, ${lit(EDITOR)}, false, ${lit(crypto.randomUUID())})`)
  check('existing website-access function still works (give and remove); project access is not affected by it', web.ok && webOff.ok && count(ADMIN, 'project_editors').out === '1', `${tell(web)} ; ${tell(webOff)}`)
  const published = service('(SELECT count(*) FROM jsonb_object_keys(public.website_get_published()))')
  check('existing public website read still returns its nine documents', published.ok && published.out === '9', tell(published))
  const cascade = psql(`BEGIN;\nDELETE FROM public.staff_profiles WHERE id = ${lit(EDITOR)};\nSELECT count(*) FROM public.project_editors;\nROLLBACK;`, { user: 'supabase_admin' })
  check('deleting a staff account would remove its project access with it (tried inside a transaction that was undone)', cascade.status === 0 && cascade.out.trim() === '0' && count(ADMIN, 'project_editors').out === '1', cascade.err || cascade.out)
  const revoked = as(ADMIN, `DELETE FROM public.project_editors WHERE staff_id = ${lit(EDITOR)} RETURNING staff_id;`)
  check('admin: removes project access; the former editor can still read but no longer edit', revoked.ok && revoked.out === EDITOR && count(EDITOR).out === '2'
    && as(EDITOR, `UPDATE public.projects SET location = 'Elsewhere' WHERE id = ${lit(projectId)} RETURNING id;`).out === ''
    && refused(as(EDITOR, "INSERT INTO public.projects (name, project_type) VALUES ('Nope', 'other');"), '42501', /row-level security/), tell(revoked))
  check('the schema did not change while Projects was used', schemaExport() === schema1)

  // ---- 5. Rollback ----
  const withRows = dataFingerprint(tables1)
  r = psql(dryRun(rollback))
  const refusedDry = r.status !== 0 && /P1 rollback refused: 2 project\(s\) and 59 photo\(s\) are stored/.test(r.err)
  r = psql(rollback)
  check('rollback while projects exist: refused (also as a dry run); schema and every row unchanged', refusedDry && r.status !== 0 && /P1 rollback refused: 2 project\(s\)/.test(r.err)
    && schemaExport() === schema1 && dataFingerprint(tables1) === withRows, r.err)
  // Only here, in the throwaway container: empty the project tables as the
  // database owner so that the rollback itself can be rehearsed. One editor
  // row stays, to show that the rollback takes the access list with it.
  const emptied = psql(`DELETE FROM public.project_photos;\nDELETE FROM public.projects;\nSET request.jwt.claims = ${lit(JSON.stringify({ sub: ADMIN }))};\nINSERT INTO public.project_editors (staff_id) VALUES (${lit(VIEWER)});`)
  check('rehearsal only: project tables emptied as the database owner', emptied.status === 0, emptied.err)
  const dataBeforeRollback = dataFingerprint(tables0)
  const schemaBeforeRollback = schemaExport()
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schemaBeforeRollback && dataFingerprint(tables0) === dataBeforeRollback && tableList().join() === tables1.join(), r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before P1, byte for byte', schemaExport() === schema0)
  check('rollback: roles unchanged; no stored row of any other table changed', roleFingerprint() === roles0 && dataFingerprint(tables0) === dataBeforeRollback && tableList().join() === tables0.join())
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /P1 rollback refused: Projects is not applied here/.test(r.err), r.err)

  // ---- 6. P1 again, and the older rollbacks with P1 in place ----
  r = psql(p1)
  check('P1 again after the rollback: exit 0; the schema equals the schema after the first P1', r.status === 0 && schemaExport() === schema1, r.err)
  const w2 = read('backend/sql/w2_website_pages.sql')
  const w2Rollback = read('backend/sql/w2_website_pages_rollback.sql')
  const w1Rollback = read('backend/sql/w1_website_cms_rollback.sql')
  r = psql(dryRun(w2Rollback))
  check('with Projects in place: the W2 rollback still passes as a dry run (nothing changed)', r.status === 0 && schemaExport() === schema1, r.err)
  r = psql(w2Rollback)
  const w1Dry = psql(dryRun(w1Rollback))
  const w2Again = psql(w2)
  check('with Projects in place: W2 rollback, then the W1 rollback as a dry run (its own checks of the staff table pass), then W2 again', r.status === 0 && w1Dry.status === 0 && w2Again.status === 0,
    r.err || w1Dry.err || w2Again.err)
  check('afterwards the schema is again the schema with W2 and Projects; the project tables are untouched', schemaExport() === schema1
    && value('SELECT (SELECT count(*) FROM public.projects) + (SELECT count(*) FROM public.project_photos) + (SELECT count(*) FROM public.project_editors)') === '0')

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
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before P1 ${summary.schemaBefore.slice(0, 12)}, after P1 ${summary.schemaAfter.slice(0, 12)}` : ''}`)
process.exitCode = failed.length ? 1 : 0
