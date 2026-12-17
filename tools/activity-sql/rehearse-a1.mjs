// Rehearses the activity history script (A1) and its rollback in a
// THROWAWAY container.
//
//   node tools/activity-sql/rehearse-a1.mjs
//
// Needs the running container bw-rehearsal-db in the state of the shared
// database after Customers (bash tools/website-sql/setup-rehearsal.sh, then
// rehearse-w2.mjs, rehearse-p1.mjs, rehearse-p2.mjs, rehearse-w3.mjs and
// tools/customers-sql/rehearse-c1.mjs). It refuses any other container and
// never opens a network connection: every statement goes through
// `docker exec bw-rehearsal-db psql`. Fake data only. Never the local
// Supabase stack, never the shared database.
//
// Steps: A1 dry run (nothing may change) -> A1 applied as postgres like
// the shared runner (only additions; every existing row unchanged) -> a
// second run is refused -> rollback on the empty table gives the schema
// before A1 byte for byte -> A1 again -> every recorded action, asked the
// way the API asks (own token; the server key with and without the actor
// header; direct database work) -> nothing sensitive is stored (Option B:
// no customer, company or internal project name, old or new; the list
// shows the current name; the database refuses names) -> a failed
// history write stops the action itself -> who may read (administrators
// only) and that nobody can write, change or delete -> search and paging
// -> the rollback is refused once records exist. Leaves A1 applied, with
// fake records.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const A1_FILE = 'backend/sql/a1_activity_log.sql'
export const A1_ROLLBACK_FILE = 'backend/sql/a1_activity_log_rollback.sql'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const INQ = '22222222-2222-4222-8222-222222222222' // staff with inquiry access
const VIEWER = '44444444-4444-4444-8444-444444444444' // staff, no extra access
const INACTIVE = '55555555-5555-4555-8555-555555555555' // deactivated staff
const NEWBIE = '88888888-8888-4888-8888-888888888888' // invited during the rehearsal
// Option B: customers and projects are renamed to names that share no word
// with the first ones, so a search can tell the old name from the current.
const CUSTOMER_NAME = 'A1 Customer'
const CUSTOMER_NEW_NAME = 'Zeta Client Holdings'
const PROJECT_NEW_NAME = 'Kappa House Works'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 900) }) }
const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8').replaceAll('\r\n', '\n')

function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true })
  return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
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
// Asks the database the way PostgREST does: the login role "authenticator",
// the request's claims and headers as settings, then the request's role.
function as(who, sql, { headers } = {}) {
  const role = who === 'anon' || who === 'service_role' ? who : 'authenticated'
  const claims = JSON.stringify(role === 'authenticated' ? { sub: who, role } : { role })
  const head = headers ? `SET request.headers = ${lit(JSON.stringify(headers))};\n` : ''
  const r = docker(['exec', '-i', CONTAINER, 'psql', '-U', 'authenticator', '-h', '127.0.0.1', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
    `\\set VERBOSITY verbose\nSET request.jwt.claims = ${lit(claims)};\n${head}SET ROLE ${role};\n${sql}`)
  if (r.status === 0) return { ok: true, out: r.out.trim() }
  return { ok: false, code: /ERROR:\s+([0-9A-Z]{5}):/.exec(r.err)?.[1] ?? 'unknown', message: r.err.trim().split('\n')[0] }
}
const refused = (answer, code, pattern) => answer.ok === false && answer.code === code && (!pattern || pattern.test(answer.message))
const tell = (answer) => (answer.ok ? `accepted: ${answer.out.slice(0, 300)}` : `${answer.code} ${answer.message}`)
const make = (who, sql, options) => { const r = as(who, sql, options); if (!r.ok) throw new Error(`step failed: ${tell(r)}`); return r.out }
const adminHeader = { 'x-braunwork-actor': ADMIN }

const schemaExport = () => {
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=a1rehearsal'])
  if (r.status !== 0) throw new Error(r.err)
  return r.out
}
const tableList = () => value(`SELECT string_agg(format('%I.%I', schemaname, tablename), ',' ORDER BY schemaname, tablename)
  FROM pg_catalog.pg_tables WHERE schemaname IN ('public', 'braunwork_private')`).split(',')
const columnsOf = (tables) => Object.fromEntries(tables.map((t) => [t, value(`SELECT string_agg(quote_ident(attname), ',' ORDER BY attnum)
  FROM pg_attribute WHERE attrelid = ${lit(t)}::regclass AND attnum > 0 AND NOT attisdropped`)]))
const dataFingerprint = (columns) => value(`SELECT md5(concat_ws('|',\n${Object.entries(columns).map(([t, cols]) =>
  `(SELECT md5(coalesce(string_agg(x::text, E'\\n' ORDER BY x::text), '')) FROM (SELECT ${cols} FROM ${t}) AS x)`).join(',\n')}))`)
const roleFingerprint = () => value(`SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s', r.rolname, m.rolname, am.admin_option, am.set_option), E'\\n'
  ORDER BY r.rolname, m.rolname), '')) || '/' || (SELECT md5(string_agg(format('%s|%s|%s|%s', rolname, rolsuper, rolcanlogin, rolbypassrls), ',' ORDER BY rolname)) FROM pg_roles)
  FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member`)
const onlyAdditions = (before, after) => {
  const old = before.split('\n')
  let i = 0
  for (const line of after.split('\n')) if (i < old.length && line === old[i]) i += 1
  return i === old.length
}
const logCount = () => Number(value('SELECT count(*) FROM public.activity_log;'))
// The newest n history rows, oldest first.
const newest = (n) => JSON.parse(value(`SELECT coalesce(json_agg(x ORDER BY x.id), '[]') FROM
  (SELECT id, actor_user_id, actor_name, action, target_type, target_id, target_label, changes FROM public.activity_log ORDER BY id DESC LIMIT ${n}) AS x;`))
const since = (count) => newest(Math.max(logCount() - count, 0))
const list = (who, search = null, limit = 100, offset = 0) =>
  as(who, `SELECT coalesce(json_agg(x), '[]') FROM public.activity_list(${search === null ? 'NULL' : lit(search)}, ${limit}, ${offset}) AS x;`)

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const a1 = read(A1_FILE)
  const rollback = read(A1_ROLLBACK_FILE)
  const start = value(`SELECT concat_ws('/', to_regclass('public.customers') IS NOT NULL, to_regclass('public.activity_log') IS NOT NULL,
    (SELECT count(*) FROM public.customers))`)
  if (start !== 't/f/0') throw new Error(`the container must have Customers (empty) and not A1 (found ${start}); create a fresh one`)

  // ---- Before ----
  const tables = tableList()
  const columns = columnsOf(tables)
  const schema0 = schemaExport()
  const data0 = dataFingerprint(columns)
  const roles0 = roleFingerprint()

  // ---- Dry run, apply, second run, rollback, apply again ----
  const dry = psql(dryRun(a1))
  check('A1 dry run ends without an error', dry.status === 0, dry.err)
  check('the dry run changes nothing (schema, data, roles)', schemaExport() === schema0 && dataFingerprint(columns) === data0 && roleFingerprint() === roles0)
  const applied = psql(a1)
  check('A1 applies as postgres', applied.status === 0, applied.err)
  const schema1 = schemaExport()
  check('A1 only adds to the schema export', onlyAdditions(schema0, schema1) && schema1 !== schema0)
  check('A1 leaves every existing row unchanged', dataFingerprint(columns) === data0)
  check('A1 leaves roles and memberships unchanged', roleFingerprint() === roles0)
  check('the new history is empty', logCount() === 0)
  const again = psql(a1)
  check('a second run is refused by the preflight', again.status !== 0 && /A1 preflight failed: A1 is already applied/.test(again.err), again.err)
  const back = psql(rollback)
  check('the rollback runs while the history is empty', back.status === 0, back.err)
  check('after the rollback the schema is the one before A1, byte for byte', schemaExport() === schema0)
  check('after the rollback every row is unchanged', dataFingerprint(columns) === data0)
  const reapplied = psql(a1)
  check('A1 applies again', reapplied.status === 0 && schemaExport() === schema1, reapplied.err)

  // ---- Projects (own token) ----
  let n = logCount()
  const project = make(ADMIN, `INSERT INTO public.projects (name, project_type, location, description, internal_notes)
    VALUES ('A1 rehearsal project', 'residential_construction', 'Lot 1, Rehearsal Street', 'Secret description text', 'Secret internal note text') RETURNING id;`)
  let rows = since(n)
  check('project created: one record with the administrator as actor, the project ID and NO name stored', rows.length === 1 && rows[0].action === 'project_created'
    && rows[0].actor_user_id === ADMIN && rows[0].actor_name === 'Rehearsal Admin' && rows[0].target_id === project
    && rows[0].target_label === '' && rows[0].changes.status === 'planning', JSON.stringify(rows))
  n = logCount()
  make(ADMIN, `UPDATE public.projects SET name = ${lit(PROJECT_NEW_NAME)}, description = 'Another secret description', internal_notes = 'Another secret note', location = 'Lot 2, Private Lane' WHERE id = ${lit(project)};`)
  rows = since(n)
  check('project renamed and updated: ONE record; name, location, description and notes only "changed"', rows.length === 1 && rows[0].action === 'project_updated'
    && rows[0].changes.name === 'changed' && rows[0].target_label === ''
    && rows[0].changes.location === 'changed' && rows[0].changes.description === 'changed' && rows[0].changes.internal_notes === 'changed', JSON.stringify(rows))
  n = logCount()
  make(ADMIN, `UPDATE public.projects SET status = 'ongoing' WHERE id = ${lit(project)};`)
  rows = since(n)
  check('project status changed: its own record with old and new status', rows.length === 1 && rows[0].action === 'project_status_changed'
    && rows[0].changes.status?.old === 'planning' && rows[0].changes.status?.new === 'ongoing', JSON.stringify(rows))
  n = logCount()
  make(ADMIN, `UPDATE public.projects SET name = name WHERE id = ${lit(project)};`)
  check('an update that changes nothing records nothing', logCount() === n)
  const denied = as(VIEWER, `INSERT INTO public.projects (name, project_type) VALUES ('Not allowed', 'renovation');`)
  check('a refused change records nothing (staff without project access)', denied.ok === false && logCount() === n, tell(denied))

  // ---- Project access (own token) ----
  n = logCount()
  make(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(VIEWER)});`)
  make(ADMIN, `DELETE FROM public.project_editors WHERE staff_id = ${lit(VIEWER)};`)
  rows = since(n)
  check('project access granted and removed: two records about the staff member', rows.length === 2
    && rows[0].action === 'staff_project_access_granted' && rows[1].action === 'staff_project_access_removed'
    && rows.every((r) => r.target_id === VIEWER && r.target_label === 'Rehearsal Viewer' && r.actor_user_id === ADMIN), JSON.stringify(rows))

  // ---- Portfolio: publish, publish changes, unpublish ----
  const photo = crypto.randomUUID()
  make(ADMIN, `INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (${lit(photo)}, ${lit(project)}, 1600, 1200, 245000);`)
  const slug = `a1-${project.slice(0, 8)}`
  const site = { title: 'A1 public title', description: 'Public text.', category: 'residential_construction', location: 'Imus, Cavite', year: 2026, cover_photo_id: photo, photo_ids: [photo] }
  make(ADMIN, `INSERT INTO public.project_website (project_id, content) VALUES (${lit(project)}, ${lit(JSON.stringify(site))}::jsonb);`)
  n = logCount()
  check('saving a website draft records nothing', logCount() === n)
  make(ADMIN, `INSERT INTO public.project_published (project_id, slug, content) VALUES (${lit(project)}, ${lit(slug)}, ${lit(JSON.stringify(site))}::jsonb);`)
  const site2 = { ...site, title: 'A1 public title two' }
  make(ADMIN, `UPDATE public.project_website SET content = ${lit(JSON.stringify(site2))}::jsonb WHERE project_id = ${lit(project)};`)
  make(ADMIN, `UPDATE public.project_published SET content = ${lit(JSON.stringify(site2))}::jsonb WHERE project_id = ${lit(project)};`)
  make(ADMIN, `DELETE FROM public.project_published WHERE project_id = ${lit(project)};`)
  rows = since(n)
  check('published, changes published, unpublished: three records with the public title and address', rows.length === 3
    && rows[0].action === 'project_published' && rows[0].changes.public_title === 'A1 public title' && rows[0].changes.address === slug
    && rows[1].action === 'project_website_updated' && rows[1].changes.public_title?.new === 'A1 public title two' && rows[1].changes.address === undefined
    && rows[2].action === 'project_unpublished' && rows.every((r) => r.target_id === project && r.target_label === ''), JSON.stringify(rows))

  // ---- Customers (own token, staff with inquiry access) ----
  n = logCount()
  make(INQ, `SELECT public.customers_create(${lit(CUSTOMER_NAME)}, 'A1 Company', 'Pasig', 'Secret customer note',
    ${lit(JSON.stringify([{ kind: 'email', value: 'a1-secret@example.test', label: '' }, { kind: 'phone', value: '0917 555 0101', label: '' }]))}::jsonb, NULL);`)
  const customer = value(`SELECT id FROM public.customers WHERE name = ${lit(CUSTOMER_NAME)};`)
  rows = since(n)
  check('customer created with two contacts: ONE record, the customer ID, no name (the contacts are part of it)', rows.length === 1 && rows[0].action === 'customer_created'
    && rows[0].actor_user_id === INQ && rows[0].actor_name === 'Rehearsal Staff' && rows[0].target_id === customer
    && rows[0].target_label === '' && JSON.stringify(rows[0].changes) === '{}', JSON.stringify(rows))
  n = logCount()
  make(INQ, `INSERT INTO public.customer_contacts (customer_id, kind, value) VALUES (${lit(customer)}, 'phone', '0918 777 0202');`)
  make(INQ, `UPDATE public.customer_contacts SET value = 'a1-other@example.test' WHERE customer_id = ${lit(customer)} AND kind = 'email';`)
  make(INQ, `DELETE FROM public.customer_contacts WHERE customer_id = ${lit(customer)} AND value = '0918 777 0202';`)
  rows = since(n)
  check('a contact added, changed, removed later: recorded by kind only', rows.length === 3 && rows.every((r) => r.action === 'customer_updated')
    && rows[0].changes.contact?.kind === 'phone' && rows[0].changes.contact?.change === 'added'
    && rows[1].changes.contact?.kind === 'email' && rows[1].changes.contact?.change === 'changed'
    && rows[2].changes.contact?.change === 'removed', JSON.stringify(rows))
  n = logCount()
  make(INQ, `UPDATE public.customers SET company = 'A1 Company Two', location = 'Lot 9, Private Lane', notes = 'Another secret customer note' WHERE id = ${lit(customer)};`)
  rows = since(n)
  check('customer company, location and notes changed: one record, all only "changed"', rows.length === 1 && rows[0].action === 'customer_updated'
    && JSON.stringify(rows[0].changes) === JSON.stringify({ notes: 'changed', company: 'changed', location: 'changed' }) && rows[0].target_label === '', JSON.stringify(rows))
  n = logCount()
  make(INQ, `UPDATE public.customers SET name = ${lit(CUSTOMER_NEW_NAME)} WHERE id = ${lit(customer)};`)
  rows = since(n)
  check('customer renamed: exactly ONE record, {"name": "changed"}, neither name stored', rows.length === 1 && rows[0].action === 'customer_updated'
    && JSON.stringify(rows[0].changes) === '{"name":"changed"}' && rows[0].target_id === customer && rows[0].target_label === '', JSON.stringify(rows))
  n = logCount()
  make(INQ, `UPDATE public.customers SET archived = true WHERE id = ${lit(customer)};`)
  make(INQ, `UPDATE public.customers SET archived = false WHERE id = ${lit(customer)};`)
  rows = since(n)
  check('customer archived and restored: two records about the same customer ID', rows.length === 2 && rows[0].action === 'customer_archived'
    && rows[1].action === 'customer_restored' && rows.every((x) => x.target_id === customer && x.target_label === ''), JSON.stringify(rows))
  n = logCount()
  make(INQ, `UPDATE public.customers SET company = 'A1 Company Three' WHERE id = ${lit(customer)};`, { headers: adminHeader })
  rows = since(n)
  check('a signed-in person cannot pose as someone else with the actor header', rows.length === 1 && rows[0].actor_user_id === INQ, JSON.stringify(rows))

  // ---- Staff (the server key, like the backend's staff routes) ----
  const updateStaff = (target, fields, headers) => as('service_role', `SELECT count(*) FROM public.admin_update_staff_profile(p_user_id => ${lit(target)},
    p_full_name => ${fields.name ? lit(fields.name) : 'NULL'}, p_role => ${fields.role ? lit(fields.role) : 'NULL'},
    p_is_active => ${fields.active === undefined ? 'NULL' : fields.active}, p_can_manage_inquiries => ${fields.inquiries === undefined ? 'NULL' : fields.inquiries});`, { headers })
  n = logCount()
  let r = updateStaff(VIEWER, { active: false }, adminHeader)
  rows = since(n)
  check('staff deactivated through the server key with the actor header: the administrator is the actor', r.ok && rows.length === 1
    && rows[0].action === 'staff_deactivated' && rows[0].actor_user_id === ADMIN && rows[0].actor_name === 'Rehearsal Admin'
    && rows[0].target_label === 'Rehearsal Viewer' && rows[0].changes.is_active?.old === true && rows[0].changes.is_active?.new === false, `${tell(r)} ${JSON.stringify(rows)}`)
  n = logCount()
  r = updateStaff(VIEWER, { active: true })
  rows = since(n)
  check('without the header the record still happens, as "Server (unidentified)"', r.ok && rows.length === 1 && rows[0].action === 'staff_activated'
    && rows[0].actor_user_id === null && rows[0].actor_name === 'Server (unidentified)', `${tell(r)} ${JSON.stringify(rows)}`)
  n = logCount()
  r = updateStaff(VIEWER, { inquiries: true }, { 'x-braunwork-actor': INQ })
  rows = since(n)
  check('a header naming a non-administrator is not believed', r.ok && rows.length === 1 && rows[0].action === 'staff_inquiry_access_granted'
    && rows[0].actor_user_id === null && rows[0].actor_name === 'Server (unidentified)', `${tell(r)} ${JSON.stringify(rows)}`)
  n = logCount()
  r = updateStaff(VIEWER, { inquiries: false }, { 'x-braunwork-actor': 'not-a-user-id' })
  rows = since(n)
  check('a malformed header is not believed', r.ok && rows.length === 1 && rows[0].action === 'staff_inquiry_access_removed' && rows[0].actor_user_id === null, `${tell(r)} ${JSON.stringify(rows)}`)
  n = logCount()
  r = updateStaff(VIEWER, { role: 'admin', name: 'Rehearsal Viewer Renamed' }, adminHeader)
  rows = since(n)
  check('name and role changed in one call: one record each, old and new values', r.ok && rows.length === 2
    && rows[0].action === 'staff_name_changed' && rows[0].changes.full_name?.new === 'Rehearsal Viewer Renamed'
    && rows[1].action === 'staff_role_changed' && rows[1].changes.role?.old === 'staff' && rows[1].changes.role?.new === 'admin', `${tell(r)} ${JSON.stringify(rows)}`)
  r = updateStaff(VIEWER, { role: 'staff', name: 'Rehearsal Viewer' }, adminHeader)
  check('the fake staff member is put back', r.ok, tell(r))
  // An invitation: Supabase Auth creates the account, then the backend adds the profile with the server key.
  const account = psql(`INSERT INTO auth.users (id, aud, role, email, created_at, updated_at) VALUES
    (${lit(NEWBIE)}, 'authenticated', 'authenticated', 'a1-newbie@example.test', now(), now());`, { user: 'supabase_admin' })
  if (account.status !== 0) throw new Error(`could not add the fake account: ${account.err}`)
  n = logCount()
  r = as('service_role', `INSERT INTO public.staff_profiles (id, full_name, role, can_manage_inquiries, is_active)
    VALUES (${lit(NEWBIE)}, 'A1 Invited Person', 'staff', false, true) ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name;`, { headers: adminHeader })
  rows = since(n)
  check('staff invited: recorded with the inviting administrator, the name, role and rights (no email)', r.ok && rows.length === 1
    && rows[0].action === 'staff_invited' && rows[0].actor_user_id === ADMIN && rows[0].target_id === NEWBIE
    && rows[0].target_label === 'A1 Invited Person' && rows[0].changes.role === 'staff' && rows[0].changes.can_manage_inquiries === false, `${tell(r)} ${JSON.stringify(rows)}`)
  n = logCount()
  const direct = psql(`UPDATE public.projects SET status = 'on_hold' WHERE id = ${lit(project)};`)
  rows = since(n)
  check('work done directly in the database is recorded as "Database (direct)"', direct.status === 0 && rows.length === 1
    && rows[0].actor_name === 'Database (direct)' && rows[0].actor_user_id === null, `${direct.err} ${JSON.stringify(rows)}`)

  // ---- A failed history write stops the action ----
  const before = value(`SELECT name FROM public.projects WHERE id = ${lit(project)};`)
  const blocked = docker(['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
    `\\set VERBOSITY verbose\nBEGIN;\nALTER TABLE public.activity_log ADD CONSTRAINT a1_rehearsal_block CHECK (false) NOT VALID;\n`
    + `SET LOCAL request.jwt.claims = ${lit(JSON.stringify({ sub: ADMIN, role: 'authenticated' }))};\nSET LOCAL ROLE authenticated;\n`
    + `UPDATE public.projects SET name = 'Must not be saved' WHERE id = ${lit(project)};\nCOMMIT;\n`)
  check('if the history cannot be written, the change itself is not saved', blocked.status !== 0 && /23514/.test(blocked.err)
    && value(`SELECT name FROM public.projects WHERE id = ${lit(project)};`) === before
    && value(`SELECT count(*) FROM pg_constraint WHERE conname = 'a1_rehearsal_block';`) === '0', blocked.err)

  // ---- Website (W1 records; read, not copied) ----
  const call = (expression) => as('service_role', `SELECT ${expression};`)
  const doc = JSON.parse(make('service_role', `SELECT public.website_admin_get_document(${lit(ADMIN)}, 'home');`))
  const home = { ...doc.draft_content, hero_title: 'A1 rehearsal headline' }
  n = logCount()
  r = call(`public.website_save_draft(${lit(ADMIN)}, 'home', ${doc.draft_revision}, ${lit(JSON.stringify(home))}::jsonb, '{}'::text[], ${lit(crypto.randomUUID())})`)
  const preview = r.ok ? JSON.parse(make('service_role', `SELECT public.website_open_preview(${lit(ADMIN)}, 'home', ${doc.draft_revision + 1}, ${lit(crypto.randomUUID())});`)) : null
  const published = preview ? call(`public.website_publish(${lit(ADMIN)}, 'home', ${lit(preview.preview_token)}, ${lit(crypto.randomUUID())})`) : r
  check('a website page is published through W1 (and adds no row to the new table)', published.ok && logCount() === n, tell(published))
  r = call(`public.admin_set_staff_website_access(${lit(ADMIN)}, ${lit(INQ)}, true, ${lit(crypto.randomUUID())})`)
  check('website access granted through W1', r.ok, tell(r))
  r = updateStaff(INQ, { active: false }, adminHeader)
  const r2 = updateStaff(INQ, { active: true }, adminHeader)
  check('deactivating removes website access automatically (W1); reactivated afterwards', r.ok && r2.ok, `${tell(r)} ${tell(r2)}`)

  // ---- Inquiries (existing history; read, not copied) ----
  const inquiry = value(`SELECT id FROM public.inquiries WHERE status = 'new' ORDER BY created_at LIMIT 1;`)
  n = logCount()
  make(ADMIN, `UPDATE public.inquiries SET status = 'in_progress' WHERE id = ${lit(inquiry)};`)
  check('an inquiry status change adds no row to the new table', logCount() === n)
  const submitted = as('service_role', `SELECT submitted_inquiry_id FROM public.submit_public_inquiry_idempotent(gen_random_uuid(),
    'A1 Visitor', 'a1-visitor@example.test', NULL, 'Renovation', 'A1 rehearsal inquiry', 'A fake message.');`)
  check('the public inquiry form still works and records nothing new', submitted.ok && logCount() === n, tell(submitted))

  // ---- Reading ----
  const all = list(ADMIN)
  const entries = all.ok ? JSON.parse(all.out) : []
  const actions = new Set(entries.map((e) => e.action))
  check('an administrator reads the merged history', all.ok && entries.length > 20, tell(all))
  check('newest first', entries.every((e, i) => i === 0 || new Date(entries[i - 1].occurred_at) >= new Date(e.occurred_at)))
  const site1 = entries.find((e) => e.action === 'website_published')
  check('website publishing appears, with the administrator and the page', site1?.actor_name === 'Rehearsal Admin' && site1?.target_type === 'website_page' && site1?.target_id === 'home', JSON.stringify(site1))
  const access = entries.find((e) => e.action === 'staff_website_access_granted')
  check('website access granted appears, about the right staff member', access?.target_id === INQ && access?.target_label === 'Rehearsal Staff'
    && access?.actor_name === 'Rehearsal Admin' && access?.changes?.website_access?.new === true, JSON.stringify(access))
  const auto = entries.find((e) => e.action === 'staff_website_access_auto_removed')
  check('the automatic website access removal appears as "System (automatic)"', auto?.actor_name === 'System (automatic)' && auto?.target_id === INQ, JSON.stringify(auto))
  const status = entries.find((e) => e.action === 'inquiry_status_changed' && e.target_id === inquiry)
  check('the inquiry status change appears with old and new status', status?.actor_name === 'Rehearsal Admin'
    && status?.changes?.status?.old === 'new' && status?.changes?.status?.new === 'in_progress', JSON.stringify(status))
  check('every kind of new record appears in the list', ['project_created', 'project_updated', 'project_status_changed', 'project_published',
    'project_website_updated', 'project_unpublished', 'customer_created', 'customer_updated', 'customer_archived', 'customer_restored',
    'staff_invited', 'staff_name_changed', 'staff_role_changed', 'staff_activated', 'staff_deactivated', 'staff_inquiry_access_granted',
    'staff_inquiry_access_removed', 'staff_project_access_granted', 'staff_project_access_removed'].every((a) => actions.has(a)),
    [...actions].join(','))
  // Option B: the list names customers and projects by their CURRENT name.
  const customerRows = Number(value(`SELECT count(*) FROM public.activity_log WHERE target_type = 'customer' AND target_id = ${lit(customer)};`))
  const customerEntries = entries.filter((e) => e.target_type === 'customer' && e.target_id === customer)
  check('every entry about the customer shows its CURRENT name (also those from before the rename)', customerRows === 9
    && customerEntries.length === customerRows && customerEntries.every((e) => e.target_label === CUSTOMER_NEW_NAME), `${customerRows} ${JSON.stringify(customerEntries)}`)
  const archivedEntry = entries.find((e) => e.action === 'customer_archived' && e.target_id === customer)
  const restoredEntry = entries.find((e) => e.action === 'customer_restored' && e.target_id === customer)
  check('archive and restore name the right customer', archivedEntry?.target_label === CUSTOMER_NEW_NAME && restoredEntry?.target_label === CUSTOMER_NEW_NAME,
    JSON.stringify([archivedEntry, restoredEntry]))
  const projectEntries = entries.filter((e) => e.target_type === 'project' && e.target_id === project)
  check('every entry about the project shows its CURRENT name', projectEntries.length >= 7 && projectEntries.every((e) => e.target_label === PROJECT_NEW_NAME), JSON.stringify(projectEntries))
  const renameEntries = entries.filter((e) => e.target_id === customer && e.changes?.name === 'changed')
  check('the rename shows as one entry, not as a second customer', renameEntries.length === 1
    && new Set(customerEntries.map((e) => e.target_id)).size === 1 && new Set(customerEntries.map((e) => e.target_label)).size === 1, JSON.stringify(renameEntries))
  const found = list(ADMIN, 'zeta client')
  const foundRows = found.ok ? JSON.parse(found.out) : []
  check('search by the customer\'s CURRENT name finds exactly that customer\'s entries', found.ok && foundRows.length === customerRows
    && foundRows.every((e) => e.target_id === customer && e.target_label === CUSTOMER_NEW_NAME), tell(found))
  const oldName = list(ADMIN, 'a1 customer')
  check('search by the customer\'s OLD name finds nothing (the old name is not stored)', oldName.ok && JSON.parse(oldName.out).length === 0, tell(oldName))
  const companyOld = list(ADMIN, 'a1 company')
  check('search by the old company name finds nothing', companyOld.ok && JSON.parse(companyOld.out).length === 0, tell(companyOld))
  const projectNow = list(ADMIN, 'kappa house')
  const projectOld = list(ADMIN, 'a1 rehearsal project')
  check('search by the project\'s current name finds it; by its old name finds nothing', projectNow.ok && projectOld.ok
    && JSON.parse(projectNow.out).length === projectEntries.length && JSON.parse(projectOld.out).length === 0, `${tell(projectNow)} ${tell(projectOld)}`)

  // The database itself refuses a customer or project name in the history
  // (probe trigger in a transaction that is rolled back; throwaway only).
  const probe = (label, args) => docker(['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
    `\\set VERBOSITY verbose\nBEGIN;\nCREATE TABLE public.a1_probe_${label} (x int);\n`
    + `CREATE FUNCTION public.a1_probe_${label}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM braunwork_private.activity_add(${args}); RETURN NULL; END $$;\n`
    + `CREATE TRIGGER a1_probe AFTER INSERT ON public.a1_probe_${label} FOR EACH ROW EXECUTE FUNCTION public.a1_probe_${label}();\n`
    + `INSERT INTO public.a1_probe_${label} VALUES (1);\nSELECT 'written';\nROLLBACK;\n`)
  const before2 = logCount()
  const control = probe('ok', `'customer_updated', 'customer', ${lit(customer)}, '', '{"name": "changed"}'::jsonb`)
  const withLabel = probe('label', `'customer_updated', 'customer', ${lit(customer)}, 'Some Customer Name', '{}'::jsonb`)
  const withName = probe('name', `'customer_updated', 'customer', ${lit(customer)}, '', '{"name": {"old": "Old Name", "new": "New Name"}}'::jsonb`)
  const withCompany = probe('company', `'customer_updated', 'customer', ${lit(customer)}, '', '{"company": "Some Company"}'::jsonb`)
  const withContact = probe('contact', `'customer_updated', 'customer', ${lit(customer)}, '', '{"contact": {"kind": "email", "change": "added", "value": "x@example.test"}}'::jsonb`)
  const projectName = probe('project', `'project_updated', 'project', ${lit(project)}, '', '{"name": {"old": "Old", "new": "New"}}'::jsonb`)
  const projectLabel = probe('plabel', `'project_updated', 'project', ${lit(project)}, 'Family Name Residence', '{}'::jsonb`)
  check('the probe works (a correct record is accepted inside the probe)', control.status === 0 && control.out.includes('written'), control.err)
  check('the database refuses a customer name as label, old/new names, a company value or a contact value (23514)',
    [withLabel, withName, withCompany, withContact].every((x) => x.status !== 0 && /23514/.test(x.err)),
    [withLabel, withName, withCompany, withContact].map((x) => x.err.trim().split('\n')[0]).join(' | '))
  check('the database refuses a project name as label or as old/new values (23514)', [projectName, projectLabel].every((x) => x.status !== 0 && /23514/.test(x.err)),
    [projectName, projectLabel].map((x) => x.err.trim().split('\n')[0]).join(' | '))
  check('the probes left nothing behind', logCount() === before2 && value(`SELECT count(*) FROM pg_class WHERE relname LIKE 'a1\\_probe\\_%';`) === '0')
  const byPerson = list(ADMIN, 'rehearsal staff')
  check('search by who acted', byPerson.ok && JSON.parse(byPerson.out).length > 0
    && JSON.parse(byPerson.out).every((e) => e.actor_name.toLowerCase().includes('rehearsal staff') || e.target_label.toLowerCase().includes('rehearsal staff')), tell(byPerson))
  const byWhat = list(ADMIN, 'unpublished')
  check('search by what happened', byWhat.ok && JSON.parse(byWhat.out).length === 1, tell(byWhat))
  const page1 = list(ADMIN, null, 5, 0)
  const page2 = list(ADMIN, null, 5, 5)
  const both = list(ADMIN, null, 10, 0)
  check('paging: two pages of five equal one page of ten', page1.ok && page2.ok && both.ok
    && JSON.stringify([...JSON.parse(page1.out), ...JSON.parse(page2.out)].map((e) => e.entry_key)) === JSON.stringify(JSON.parse(both.out).map((e) => e.entry_key)))
  check('a page size of 0 or 101 is refused', refused(list(ADMIN, null, 0), '22023') && refused(list(ADMIN, null, 101), '22023'))
  check('a search text longer than 100 characters is refused', refused(list(ADMIN, 'x'.repeat(101)), '22023'))

  // ---- Who may read, and that nobody can write, change or delete ----
  for (const [label, who] of [['staff with inquiry access', INQ], ['staff without extra access', VIEWER], ['deactivated staff', INACTIVE],
    ['a signed-in account without a staff profile', crypto.randomUUID()]]) {
    check(`${label} cannot read the history`, refused(list(who), '42501', /administrators/), tell(list(who)))
  }
  check('no sign-in (anon) cannot read the history', refused(list('anon'), '42501'))
  check('the server key cannot read the history', refused(list('service_role'), '42501'))
  for (const who of [ADMIN, 'anon', 'service_role']) {
    check(`${who === ADMIN ? 'an administrator' : who} cannot read the table directly`, refused(as(who, 'SELECT count(*) FROM public.activity_log;'), '42501'))
    check(`${who === ADMIN ? 'an administrator' : who} cannot add, change or delete records`,
      refused(as(who, `INSERT INTO public.activity_log (actor_name, action, target_type, target_id) VALUES ('x', 'customer_created', 'customer', 'x');`), '42501')
      && refused(as(who, `UPDATE public.activity_log SET actor_name = 'x' WHERE true;`), '42501')
      && refused(as(who, 'DELETE FROM public.activity_log WHERE true;'), '42501'))
    check(`${who === ADMIN ? 'an administrator' : who} cannot call the internal writer`,
      refused(as(who, `SELECT braunwork_private.activity_add('customer_created', 'customer', 'x', 'x', '{}'::jsonb);`), '42501'))
  }
  const count = logCount()
  const ownerUpdate = psql("UPDATE public.activity_log SET actor_name = 'changed' WHERE true;")
  const ownerDelete = psql('DELETE FROM public.activity_log WHERE true;')
  const ownerTruncate = psql('TRUNCATE public.activity_log;')
  const ownerInsert = psql(`INSERT INTO public.activity_log (actor_name, action, target_type, target_id) VALUES ('x', 'customer_created', 'customer', 'x');`)
  check('even the database owner cannot change, delete, empty or hand-write records', [ownerUpdate, ownerDelete, ownerTruncate, ownerInsert]
    .every((x) => x.status !== 0 && /activity history/.test(x.err)) && logCount() === count, [ownerUpdate, ownerDelete, ownerTruncate, ownerInsert].map((x) => x.err.trim()).join(' | '))

  // ---- Nothing sensitive stored ----
  const stored = value('SELECT coalesce(string_agg(t::text, E\'\\n\'), \'\') FROM public.activity_log AS t;')
  // Random IDs can contain digit runs such as 555: they are left out of the search for phone numbers.
  const storedText = stored.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
  const secrets = ['@', 'Lot 1', 'Lot 2', 'Lot 9', 'Rehearsal Street', 'Private Lane', 'Pasig', 'Secret description', 'secret description', 'Secret internal', 'secret note', 'Secret customer', 'secret customer', '0917', '555', '0918', '777']
  check('no email address, phone number, address, note or description text is stored', secrets.every((s) => !storedText.includes(s)),
    secrets.filter((s) => storedText.includes(s)).join(','))
  const names = [CUSTOMER_NAME, CUSTOMER_NEW_NAME, 'A1 Company', 'Zeta', 'A1 rehearsal project', PROJECT_NEW_NAME, 'Kappa']
  check('no customer name, company name or internal project name (old or new) is stored in any column', names.every((s) => !stored.includes(s)),
    names.filter((s) => stored.includes(s)).join(','))
  check('every stored customer and project row has an empty label', value(`SELECT count(*) FROM public.activity_log WHERE target_type IN ('customer', 'project') AND target_label <> '';`) === '0')

  // ---- Rollback refused once records exist ----
  const refusedRollback = psql(rollback)
  check('the rollback is refused while records exist, and nothing changes', refusedRollback.status !== 0
    && /A1 rollback refused: \d+ activity record/.test(refusedRollback.err) && logCount() === count && schemaExport() === schema1, refusedRollback.err)

  const passed = results.filter((x) => x.ok).length
  for (const x of results) console.log(`${x.ok ? 'PASS' : 'FAIL'}  ${x.name}${x.ok ? '' : `\n      ${x.detail}`}`)
  console.log(`\n${passed}/${results.length} passed; ${logCount()} fake records left in the throwaway container`)
  process.exitCode = passed === results.length ? 0 : 1
}

main()
