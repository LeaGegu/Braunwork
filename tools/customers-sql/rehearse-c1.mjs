// Rehearses the Customers script (C1: customers, contacts, inquiry links,
// project links) and its rollback in a THROWAWAY container.
//
//   node tools/customers-sql/rehearse-c1.mjs
//
// Needs the running container bw-rehearsal-db in the state of the shared
// database after W3 (bash tools/website-sql/setup-rehearsal.sh, then
// rehearse-w2.mjs, rehearse-p1.mjs, rehearse-p2.mjs, rehearse-w3.mjs). It
// refuses any other container and never opens a network connection: every
// statement goes through `docker exec bw-rehearsal-db psql`. Fake data
// only. Never the local Supabase stack, never the shared database.
//
// Steps: fake inquiries, a fake published project and two more fake staff
// members (so that "existing rows untouched" means something) -> C1 dry
// run (nothing may change) -> C1, applied as postgres like the shared
// runner (only additions; every existing row unchanged) -> a second run is
// refused -> what each kind of person can and cannot do, asked the way the
// API asks: administrator, staff with inquiry access, staff with project
// access only, staff with neither, deactivated staff, a signed-in account
// without a staff profile, no token, the service key -> customers,
// contacts, shared emails, matching, links, history, archive, the two
// combined functions -> the existing functions still work -> the published
// project holds nothing about customers -> rollback refused while customer
// data exists -> rollback on empty tables gives the schema before C1, byte
// for byte -> C1 again -> the Projects rollback is refused while C1 is in
// place. Leaves C1 applied with its tables empty.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { customerLimits, normalizeContact } from '../../shared/customerSpec.js'

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const C1_FILE = 'backend/sql/c1_customers.sql'
export const C1_ROLLBACK_FILE = 'backend/sql/c1_customers_rollback.sql'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const INQ = '22222222-2222-4222-8222-222222222222' // staff with inquiry access ("manage inquiries")
const VIEWER = '44444444-4444-4444-8444-444444444444' // staff with neither inquiry nor project access
const INACTIVE = '55555555-5555-4555-8555-555555555555' // deactivated staff
const PROJONLY = '66666666-6666-4666-8666-666666666666' // staff with project access only (a project editor)
const INACTIVE_INQ = '77777777-7777-4777-8777-777777777777' // deactivated staff who had inquiry access
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 900) }) }
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')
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
function as(who, sql) {
  const role = who === 'anon' || who === 'service_role' ? who : 'authenticated'
  const claims = JSON.stringify(role === 'authenticated' ? { sub: who, role } : { role })
  const r = docker(['exec', '-i', CONTAINER, 'psql', '-U', 'authenticator', '-h', '127.0.0.1', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
    `\\set VERBOSITY verbose\nSET request.jwt.claims = ${lit(claims)};\nSET ROLE ${role};\n${sql}`)
  if (r.status === 0) return { ok: true, out: r.out.trim() }
  return { ok: false, code: /ERROR:\s+([0-9A-Z]{5}):/.exec(r.err)?.[1] ?? 'unknown', message: r.err.trim().split('\n')[0] }
}
const refused = (answer, code, pattern) => answer.ok === false && answer.code === code && (!pattern || pattern.test(answer.message))
const tell = (answer) => (answer.ok ? `accepted: ${answer.out.slice(0, 300)}` : `${answer.code} ${answer.message}`)

const schemaExport = () => {
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=c1rehearsal'])
  if (r.status !== 0) throw new Error(r.err)
  return r.out
}
const tableList = () => value(`SELECT string_agg(format('%I.%I', schemaname, tablename), ',' ORDER BY schemaname, tablename)
  FROM pg_catalog.pg_tables WHERE schemaname IN ('public', 'braunwork_private')`).split(',')
// The columns of every table as they are now, so that later fingerprints
// look at exactly these columns (inquiries gains one column in C1).
const columnsOf = (tables) => Object.fromEntries(tables.map((t) => [t, value(`SELECT string_agg(quote_ident(attname), ',' ORDER BY attnum)
  FROM pg_attribute WHERE attrelid = ${lit(t)}::regclass AND attnum > 0 AND NOT attisdropped`)]))
const dataFingerprint = (columns) => value(`SELECT md5(concat_ws('|',\n${Object.entries(columns).map(([t, cols]) =>
  `(SELECT md5(coalesce(string_agg(x::text, E'\\n' ORDER BY x::text), '')) FROM (SELECT ${cols} FROM ${t}) AS x)`).join(',\n')}))`)
const roleFingerprint = () => value(`SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s', r.rolname, m.rolname, g.rolname, am.admin_option, am.inherit_option, am.set_option), E'\\n'
  ORDER BY r.rolname, m.rolname, g.rolname), '')) || '/' || (SELECT string_agg(format('%s:%s', n.nspname, n.nspacl), ',' ORDER BY n.nspname) FROM pg_namespace AS n WHERE n.nspname IN ('public', 'braunwork_private'))
  || '/' || (SELECT md5(string_agg(format('%s|%s|%s|%s|%s', rolname, rolsuper, rolcanlogin, rolbypassrls, rolinherit), ',' ORDER BY rolname)) FROM pg_roles)
  FROM pg_auth_members AS am JOIN pg_roles AS r ON r.oid = am.roleid JOIN pg_roles AS m ON m.oid = am.member JOIN pg_roles AS g ON g.oid = am.grantor`)
const onlyAdditions = (before, after) => {
  const old = before.split('\n')
  let i = 0
  for (const line of after.split('\n')) if (i < old.length && line === old[i]) i += 1
  return i === old.length
}
const tableShape = (table) => value(`SELECT concat_ws('/',
  (SELECT string_agg(attname || ':' || atttypid::regtype, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = ${lit(table)}::regclass AND attnum > 0 AND NOT attisdropped),
  (SELECT string_agg(tgname, ',' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = ${lit(table)}::regclass AND NOT tgisinternal),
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
  const c1 = read(C1_FILE)
  const rollback = read(C1_ROLLBACK_FILE)
  const start = value(`SELECT concat_ws('/', to_regclass('public.project_published') IS NOT NULL, to_regclass('public.customers') IS NOT NULL,
    (SELECT bool_or(prosrc LIKE '%core_values%') FROM pg_proc WHERE proname = 'website_save_draft'),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%')`)
  if (start !== 't/f/t/t') throw new Error(`the container must have P2 and W3 and not Customers (found ${start}); create a fresh one`)

  // ---- Fixtures (throwaway container only) ----
  const added = psql(`INSERT INTO auth.users (id, aud, role, email, created_at, updated_at) VALUES
    (${lit(PROJONLY)}, 'authenticated', 'authenticated', 'rehearsal-projects@example.test', now(), now()),
    (${lit(INACTIVE_INQ)}, 'authenticated', 'authenticated', 'rehearsal-inactive-inquiries@example.test', now(), now()) ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.staff_profiles (id, full_name, role, can_manage_inquiries, is_active) VALUES
    (${lit(PROJONLY)}, 'Rehearsal Projects Only', 'staff', false, true),
    (${lit(INACTIVE_INQ)}, 'Rehearsal Inactive Inquiries', 'staff', true, false) ON CONFLICT (id) DO NOTHING;`, { user: 'supabase_admin' })
  if (added.status !== 0) throw new Error(`could not add the fake staff members: ${added.err}`)
  const make = (who, sql) => { const r = as(who, sql); if (!r.ok) throw new Error(`fixture failed: ${tell(r)}`); return r.out }
  make(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(PROJONLY)}) ON CONFLICT DO NOTHING;`)
  const submit = (n, email, phone) => make('service_role', `SELECT submitted_inquiry_id FROM public.submit_public_inquiry_idempotent(gen_random_uuid(),
    ${lit(n)}, ${lit(email)}, ${phone === null ? 'NULL' : lit(phone)}, 'Residential Construction', 'Rehearsal inquiry', 'A fake message.');`)
  const inqA = submit('Ana Santos', 'ana@example.test', '0917 123 4567')
  const inqB = submit('Ana S.', 'ANA@Example.TEST', '+63 917-123-4567')
  const inqC = submit('Ben Cruz', 'ben@example.test', null)
  const house = make(ADMIN, `INSERT INTO public.projects (name, project_type, location, description, internal_notes, status)
    VALUES ('Rehearsal house C1', 'residential_construction', 'Lot 9, Private Street, Imus', 'Internal description.', 'Staff only note.', 'completed') RETURNING id;`)
  const photo = crypto.randomUUID()
  make(ADMIN, `INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (${lit(photo)}, ${lit(house)}, 1600, 1200, 245000);`)
  const site = { title: 'A house in Imus', description: 'Two storeys.', category: 'residential_construction', location: 'Imus, Cavite', year: 2026, cover_photo_id: photo, photo_ids: [photo] }
  make(ADMIN, `INSERT INTO public.project_website (project_id, content) VALUES (${lit(house)}, ${lit(JSON.stringify(site))}::jsonb);`)
  make(ADMIN, `INSERT INTO public.project_published (project_id, slug, content) VALUES (${lit(house)}, 'a-house-in-imus-c1', ${lit(JSON.stringify(site))}::jsonb);`)

  const unchangedTables = ['public.projects', 'public.project_photos', 'public.project_editors', 'public.project_website', 'public.project_published',
    'public.staff_profiles', 'public.inquiry_activity', 'public.inquiry_messages', 'public.inquiry_attachments']
  const shapes = () => unchangedTables.map(tableShape).join('\n')
  const shapes0 = shapes()
  const inquiryShape0 = tableShape('public.inquiries')
  const tables0 = tableList()
  const columns0 = columnsOf(tables0)
  const schema0 = schemaExport()
  const data0 = dataFingerprint(columns0)
  const roles0 = roleFingerprint()

  // ---- 1. Dry run ----
  let r = psql(dryRun(c1))
  check('C1 dry run: exit 0', r.status === 0, r.err)
  check('C1 dry run: schema, every stored row and the roles unchanged', schemaExport() === schema0 && dataFingerprint(columns0) === data0 && roleFingerprint() === roles0 && tableList().join() === tables0.join())

  // ---- 2. Apply (as postgres, the role the shared runner uses) ----
  r = psql(c1)
  check('C1 (applied as postgres): exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  const tables1 = tableList()
  check('C1: roles, role memberships and schema grants unchanged', roleFingerprint() === roles0)
  check('C1: every stored row of every existing table unchanged (inquiries, staff, projects, website, Gmail tables …), compared column by column', dataFingerprint(columns0) === data0)
  check('C1: the schema only gained lines; no existing line was removed or changed', schema1 !== schema0 && onlyAdditions(schema0, schema1))
  check('C1: exactly four new tables, all empty', tables1.filter((t) => !tables0.includes(t)).join() === 'public.customer_activity,public.customer_contacts,public.customers,public.project_customer_links'
    && value('SELECT (SELECT count(*) FROM public.customers) + (SELECT count(*) FROM public.customer_contacts) + (SELECT count(*) FROM public.project_customer_links) + (SELECT count(*) FROM public.customer_activity)') === '0')
  check('C1: projects, photos, editors, website tables, staff, inquiry history, messages and attachments keep their columns, triggers, policies and grants', shapes() === shapes0)
  const inquiryShape1 = tableShape('public.inquiries')
  check('C1: inquiries gained exactly one column (customer_id, empty for every inquiry), two triggers and one column grant; its policies are unchanged',
    inquiryShape1.split('/')[0] === `${inquiryShape0.split('/')[0]},customer_id:uuid`
    && inquiryShape1.split('/')[1] === [...inquiryShape0.split('/')[1].split(','), 'inquiries_customer_link_guard', 'inquiries_customer_link_log'].sort().join()
    && inquiryShape1.split('/')[2] === inquiryShape0.split('/')[2]
    && value('SELECT count(*) FROM public.inquiries WHERE customer_id IS NOT NULL') === '0', `${inquiryShape0}\n${inquiryShape1}`)
  check('C1: projects has no customer column (the link is a separate table)', value("SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.projects'::regclass AND attname LIKE '%customer%' AND NOT attisdropped") === '0'
    && value("SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.projects'::regclass AND attname LIKE '%inquiry%' AND NOT attisdropped") === '0')
  r = psql(c1)
  check('C1 a second time: refused by its preflight, nothing changed', r.status !== 0 && /C1 preflight failed: Customers is already applied/.test(r.err) && schemaExport() === schema1 && dataFingerprint(columns0) === data0, r.err)

  // ---- 3. Who can do what ----
  const count = (who, table, where = '') => as(who, `SELECT count(*) FROM public.${table} ${where};`)
  const createCustomer = (who, name, contacts = [], inquiry = null, extra = {}) => as(who, `SELECT public.customers_create(${lit(name)}, ${lit(extra.company ?? '')}, ${lit(extra.location ?? '')},
    ${lit(extra.notes ?? '')}, ${lit(JSON.stringify(contacts))}::jsonb, ${inquiry ? `${lit(inquiry)}::uuid` : 'NULL'});`)
  const insertCustomer = (who, name) => as(who, `INSERT INTO public.customers (name) VALUES (${lit(name)}) RETURNING id;`)
  const addContact = (who, customer, kind, v, label = '') => as(who, `INSERT INTO public.customer_contacts (customer_id, kind, value, label) VALUES (${lit(customer)}, ${lit(kind)}, ${lit(v)}, ${lit(label)}) RETURNING normalized;`)
  const linkInquiry = (who, inquiry, customer) => as(who, `UPDATE public.inquiries SET customer_id = ${customer ? lit(customer) : 'NULL'} WHERE id = ${lit(inquiry)} RETURNING id;`)
  const inquiryCustomer = (inquiry) => value(`SELECT coalesce(customer_id::text, '') FROM public.inquiries WHERE id = ${lit(inquiry)}`)
  const history = (customer) => value(`SELECT coalesce(string_agg(concat_ws(':', action, coalesce(inquiry_id, project_id), actor_name), ',' ORDER BY created_at, action), '') FROM public.customer_activity WHERE customer_id = ${lit(customer)}`)
  const others = [VIEWER, PROJONLY, INACTIVE, INACTIVE_INQ, crypto.randomUUID()]
  const customerTables = ['customers', 'customer_contacts', 'project_customer_links', 'customer_activity']

  check('no token (anon): no right on any customer table, on inquiries.customer_id or on the two functions (42501)',
    customerTables.every((t) => refused(count('anon', t), '42501', /permission denied/))
    && refused(as('anon', 'SELECT customer_id FROM public.inquiries;'), '42501', /permission denied/)
    && refused(createCustomer('anon', 'X'), '42501', /permission denied/)
    && refused(as('anon', `SELECT public.customers_create_project_from_inquiry(${lit(inqA)}, 'X', 'other', '', '', false);`), '42501', /permission denied/))
  check('the service key: no right on any customer table and cannot call the two functions (42501)',
    customerTables.every((t) => refused(count('service_role', t), '42501', /permission denied/))
    && refused(createCustomer('service_role', 'X'), '42501', /permission denied/)
    && refused(as('service_role', `UPDATE public.inquiries SET customer_id = NULL WHERE id = ${lit(inqA)};`), '42501', /permission denied/))
  check('the public inquiry role (braunwork_function_owner): no right on the customer tables or the new column', value(`SELECT bool_or(has_table_privilege('braunwork_function_owner', t, p))
    OR has_column_privilege('braunwork_function_owner', 'public.inquiries', 'customer_id', 'SELECT, INSERT, UPDATE')
    FROM unnest(ARRAY['public.customers','public.customer_contacts','public.project_customer_links','public.customer_activity']) AS t,
         unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS p`) === 'f')

  // Creating customers.
  const anaContacts = [{ kind: 'email', value: 'ana@example.test', label: 'Personal' }, { kind: 'phone', value: '0917 123 4567', label: '' }]
  const made = createCustomer(ADMIN, 'Ana Santos', anaContacts, inqA, { company: 'Santos Family', location: 'Imus, Cavite', notes: 'Prefers calls.\nAfter 5 pm.' })
  check('administrator: creates a customer with two contacts and links the inquiry it came from, in one go', made.ok && /^[0-9a-f-]{36}$/.test(made.out), tell(made))
  const ana = made.out
  check('the link is stored; the inquiry\'s own name, email and phone are unchanged', inquiryCustomer(inqA) === ana
    && value(`SELECT concat_ws('|', name, email, phone) FROM public.inquiries WHERE id = ${lit(inqA)}`) === 'Ana Santos|ana@example.test|0917 123 4567')
  check('the history records the link, with who did it', history(ana) === `inquiry_linked:${inqA}:Rehearsal Admin`, history(ana))
  check('who and when are set by the database', value(`SELECT concat_ws('|', created_by, updated_by, archived, archived_at IS NULL) FROM public.customers WHERE id = ${lit(ana)}`) === `${ADMIN}|${ADMIN}|f|t`)

  for (const who of others) {
    const label = who === VIEWER ? 'staff with neither access' : who === PROJONLY ? 'staff with project access only' : who === INACTIVE ? 'a deactivated staff member'
      : who === INACTIVE_INQ ? 'a deactivated staff member who had inquiry access' : 'a signed-in account without a staff profile'
    check(`${label}: sees no customer, contact, project link or history row; cannot create a customer (row-level security) or link an inquiry`,
      customerTables.every((t) => count(who, t).out === '0')
      && refused(insertCustomer(who, 'Nope'), '42501', /row-level security/)
      && refused(createCustomer(who, 'Nope'), '42501', /row-level security/)
      && refused(addContact(who, ana, 'email', 'x@example.test'), '42501', /row-level security/)
      && linkInquiry(who, inqB, ana).out === '' && inquiryCustomer(inqB) === ''
      && as(who, 'SELECT count(*) FROM public.inquiries WHERE customer_id IS NOT NULL;').out === '0',
    `${tell(insertCustomer(who, 'Nope'))} ; ${tell(count(who, 'customers'))}`)
  }
  check('staff with project access only: reads projects as before, and the project rows hold no customer or inquiry field',
    count(PROJONLY, 'projects').out === '1' && !/customer|inquir/.test(value(`SELECT string_agg(attname, ',') FROM pg_attribute WHERE attrelid = 'public.projects'::regclass AND attnum > 0`))
    && as(PROJONLY, `SELECT row_to_json(p)::text FROM public.projects AS p WHERE id = ${lit(house)};`).ok
    && !/customer/i.test(as(PROJONLY, `SELECT row_to_json(p)::text FROM public.projects AS p WHERE id = ${lit(house)};`).out))
  check('staff with project access only: cannot reach customers through a join from projects, a link row or the inquiry; a real and a made-up customer id get the same answer', as(PROJONLY, `SELECT count(*) FROM public.projects AS p
    LEFT JOIN public.project_customer_links AS l ON l.project_id = p.id LEFT JOIN public.customers AS c ON c.id = l.customer_id WHERE c.id IS NOT NULL;`).out === '0'
    // Refused before row-level security even looks: to them the customer does not exist (BWC04), whether or not it does.
    && ['42501', 'BWC04'].includes(as(PROJONLY, `INSERT INTO public.project_customer_links (project_id, customer_id) VALUES (${lit(house)}, ${lit(ana)});`).code)
    && refused(as(PROJONLY, `INSERT INTO public.project_customer_links (project_id, source_inquiry_id) VALUES (${lit(house)}, ${lit(inqA)});`), 'BWC05')
    && refused(as(PROJONLY, `INSERT INTO public.project_customer_links (project_id, customer_id) VALUES (${lit(house)}, ${lit(crypto.randomUUID())});`), 'BWC04')
    && refused(as(PROJONLY, `SELECT public.customers_create_project_from_inquiry(${lit(inqA)}, 'From inquiry', 'other', '', '', true);`), 'BWC05'),
  tell(as(PROJONLY, `INSERT INTO public.project_customer_links (project_id, customer_id) VALUES (${lit(house)}, ${lit(ana)});`)))
  check('nobody can give themselves customer access: a staff member cannot change their own or anyone\'s staff profile, nor call the staff function', [PROJONLY, VIEWER, INQ].every((who) =>
    refused(as(who, `UPDATE public.staff_profiles SET can_manage_inquiries = true WHERE id = ${lit(who)};`), '42501', /permission denied/)
    && refused(as(who, `SELECT count(*) FROM public.admin_update_staff_profile(p_user_id => ${lit(who)}, p_full_name => NULL, p_role => NULL, p_is_active => NULL, p_can_manage_inquiries => true);`), '42501')
    && refused(as(who, `INSERT INTO public.staff_profiles (id, full_name, role, can_manage_inquiries, is_active) VALUES (${lit(crypto.randomUUID())}, 'x', 'admin', true, true);`), '42501'))
    && value(`SELECT can_manage_inquiries FROM public.staff_profiles WHERE id = ${lit(PROJONLY)}`) === 'f')

  // Staff with inquiry access: contacts, shared emails, matching.
  const ben = insertCustomer(INQ, 'Ben Cruz')
  check('staff with inquiry access: creates a customer', ben.ok, tell(ben))
  const benId = ben.out
  const shared = addContact(INQ, benId, 'email', 'Ana@Example.test', 'Spouse')
  check('the same email address may belong to another customer (shared emails allowed); stored in its matching form', shared.ok && shared.out === 'ana@example.test', tell(shared))
  check('the same phone number may belong to another customer too', addContact(INQ, benId, 'phone', '+63 917 123 4567').out === '639171234567')
  check('within ONE customer the same email in other letters, or the same phone written differently, is a duplicate (23505)',
    refused(addContact(INQ, ana, 'email', 'ANA@EXAMPLE.TEST'), '23505') && refused(addContact(INQ, ana, 'phone', '+63 (917) 123-4567'), '23505')
    && refused(addContact(INQ, ana, 'phone', '9171234567'), '23505'), tell(addContact(INQ, ana, 'email', 'ANA@EXAMPLE.TEST')))
  const matches = as(INQ, `SELECT string_agg(DISTINCT customer_id::text, ',' ORDER BY customer_id::text) FROM public.customer_contacts
    WHERE (kind = 'email' AND normalized = ${lit(normalizeContact('email', 'ANA@Example.TEST'))}) OR (kind = 'phone' AND normalized = ${lit(normalizeContact('phone', '+63 917-123-4567'))});`)
  check('matching an inquiry against ALL contacts finds both customers who share the address and the number (suggestions only)', matches.ok && matches.out === [ana, benId].sort().join(), tell(matches))
  check('no automatic link: the second inquiry with the same email and phone stays without a customer', inquiryCustomer(inqB) === '')
  const fresh = make('service_role', `SELECT submitted_inquiry_id FROM public.submit_public_inquiry_idempotent(gen_random_uuid(), 'Ana Santos', 'ana@example.test', '09171234567', 'Renovation', 'Another', 'Again.');`)
  check('no automatic link: a NEW public inquiry from a known customer arrives without a customer', inquiryCustomer(fresh) === '' && history(ana).split(',').length === 1)

  const bad = {
    'an email without @': ['email', 'ana.example.test'], 'an email with a space': ['email', 'ana @example.test'], 'a padded email': ['email', ' ana@x.test'],
    'an email that is too long': ['email', `${'a'.repeat(customerLimits.emailLength)}@x.test`], 'a phone with letters': ['phone', '0917 ABC 4567'],
    'a phone with too few digits': ['phone', '12345'], 'a phone with too many digits': ['phone', '1234567890123456'], 'a line break in a phone': ['phone', '0917\n1234567'],
    'an unknown kind': ['fax', '0917 123 4567'],
  }
  const badAnswers = Object.entries(bad).map(([label, [kind, v]]) => [label, addContact(INQ, benId, kind, v)])
  check(`rules: ${badAnswers.length} wrong contacts are each refused (23514)`, badAnswers.every(([, a]) => refused(a, '23514')), badAnswers.filter(([, a]) => !refused(a, '23514')).map(([l, a]) => `${l}: ${tell(a)}`).join(' ; '))
  check('rules: a label that is too long, a padded name, a name that is too long, an empty name and notes with a control character are refused (23514)',
    refused(addContact(INQ, benId, 'email', 'ben@example.test', 'x'.repeat(customerLimits.label + 1)), '23514')
    && refused(insertCustomer(INQ, ' Padded'), '23514') && refused(insertCustomer(INQ, 'x'.repeat(customerLimits.name + 1)), '23514') && refused(insertCustomer(INQ, ''), '23514')
    && refused(as(INQ, `UPDATE public.customers SET notes = E'bell\\u0007' WHERE id = ${lit(benId)};`), '23514'))
  check('rules: the longest name and notes with line breaks are accepted', as(INQ, `UPDATE public.customers SET name = ${lit('x'.repeat(customerLimits.name))}, notes = E'Line one\\nLine two\\twith a tab' WHERE id = ${lit(benId)} RETURNING id;`).out === benId
    && as(INQ, `UPDATE public.customers SET name = 'Ben Cruz' WHERE id = ${lit(benId)} RETURNING id;`).out === benId)

  // The matching form in the database equals shared/customerSpec.js.
  const samples = [['email', 'Ana@Example.TEST'], ['email', 'josé.ñ@example.test'], ['phone', '0917 123 4567'], ['phone', '+63 917 123 4567'], ['phone', '917-123-4567'],
    ['phone', '(02) 8123 4567'], ['phone', '+1 (415) 555-0100'], ['phone', '0063 917 123 4567'], ['phone', '09171234567'], ['phone', '8123.4567']]
  const stored = samples.map(([kind, v], i) => [kind, v, addContact(ADMIN, make(ADMIN, `INSERT INTO public.customers (name) VALUES ('Parity check ${i + 1}') RETURNING id;`), kind, v)])
  const parity = make(ADMIN, `INSERT INTO public.customers (name) VALUES ('Contact limit check') RETURNING id;`)
  check('the matching form computed by the database equals the one computed by shared/customerSpec.js (10 samples)', stored.every(([kind, v, a]) => a.ok && a.out === normalizeContact(kind, v)),
    stored.filter(([kind, v, a]) => !(a.ok && a.out === normalizeContact(kind, v))).map(([kind, v, a]) => `${v}: db ${tell(a)} js ${normalizeContact(kind, v)}`).join(' ; '))
  const fill = as(ADMIN, `INSERT INTO public.customer_contacts (customer_id, kind, value) SELECT ${lit(parity)}, 'phone', '0918' || lpad(g::text, 7, '0') FROM generate_series(1, ${customerLimits.contactsPerCustomer}) AS g;`)
  const over = addContact(ADMIN, parity, 'email', 'one-more@example.test')
  const bulk = as(ADMIN, `INSERT INTO public.customer_contacts (customer_id, kind, value) SELECT ${lit(ben.out)}, 'email', 'bulk' || g || '@example.test' FROM generate_series(1, ${customerLimits.contactsPerCustomer + 1}) AS g;`)
  check(`a customer holds ${customerLimits.contactsPerCustomer} contacts; one more is refused (BWC20), also inside one large insert`, fill.ok && refused(over, 'BWC20') && refused(bulk, 'BWC20')
    && value(`SELECT count(*) FROM public.customer_contacts WHERE customer_id = ${lit(parity)}`) === String(customerLimits.contactsPerCustomer), `${tell(fill)} ; ${tell(over)} ; ${tell(bulk)}`)

  // Editing contacts and customers.
  const contactId = value(`SELECT id FROM public.customer_contacts WHERE customer_id = ${lit(benId)} AND kind = 'phone'`)
  const edited = as(INQ, `UPDATE public.customer_contacts SET value = '0918 765 4321', label = 'Office' WHERE id = ${lit(contactId)} RETURNING normalized;`)
  check('staff with inquiry access: edits a contact; its matching form follows', edited.ok && edited.out === '639187654321', tell(edited))
  check('a contact cannot be moved to another customer or change its kind; nobody chooses who created it (42501)',
    refused(as(INQ, `UPDATE public.customer_contacts SET customer_id = ${lit(ana)} WHERE id = ${lit(contactId)};`), '42501', /permission denied/)
    && refused(as(INQ, `UPDATE public.customer_contacts SET kind = 'email' WHERE id = ${lit(contactId)};`), '42501', /permission denied/)
    && refused(as(INQ, `INSERT INTO public.customer_contacts (customer_id, kind, value, created_by) VALUES (${lit(benId)}, 'email', 'b@x.test', ${lit(ADMIN)});`), '42501', /permission denied/))
  const removedContact = as(INQ, `DELETE FROM public.customer_contacts WHERE id = ${lit(contactId)} RETURNING id;`)
  check('staff with inquiry access: removes a contact', removedContact.ok && removedContact.out === contactId, tell(removedContact))
  check('nobody can delete a customer or empty the tables through the API (42501); nobody can write the history', [ADMIN, INQ].every((who) =>
    refused(as(who, `DELETE FROM public.customers WHERE id = ${lit(benId)};`), '42501', /permission denied/)
    && refused(as(who, 'TRUNCATE public.customer_contacts;'), '42501', /permission denied/)
    && refused(as(who, `INSERT INTO public.customer_activity (customer_id, action, inquiry_id, actor_name) VALUES (${lit(ana)}, 'inquiry_linked', ${lit(inqC)}, 'Forged');`), '42501', /permission denied/)
    && refused(as(who, `UPDATE public.customer_activity SET actor_name = 'Forged' WHERE id IS NOT NULL;`), '42501', /permission denied/)
    && refused(as(who, 'DELETE FROM public.customer_activity WHERE id IS NOT NULL;'), '42501', /permission denied/)))
  check('nobody chooses who created a customer, when, or when it was archived (42501)',
    refused(as(INQ, `INSERT INTO public.customers (name, created_by) VALUES ('x', ${lit(ADMIN)});`), '42501', /permission denied/)
    && refused(as(INQ, `UPDATE public.customers SET archived_at = now() WHERE id = ${lit(benId)};`), '42501', /permission denied/)
    && refused(as(INQ, `INSERT INTO public.customers (name, archived) VALUES ('x', true);`), '42501', /permission denied/))

  // Linking and unlinking inquiries.
  check('staff with inquiry access: links the second inquiry to the customer by hand', linkInquiry(INQ, inqB, ana).out === inqB && inquiryCustomer(inqB) === ana)
  check('… and moves it to another customer; the history shows the unlink and the link', linkInquiry(INQ, inqB, benId).out === inqB && inquiryCustomer(inqB) === benId
    && history(ana) === `inquiry_linked:${inqA}:Rehearsal Admin,inquiry_linked:${inqB}:Rehearsal Staff,inquiry_unlinked:${inqB}:Rehearsal Staff`
    && history(benId) === `inquiry_linked:${inqB}:Rehearsal Staff`, `${history(ana)} | ${history(benId)}`)
  check('… and unlinks it; the inquiry is unchanged otherwise', linkInquiry(INQ, inqB, null).out === inqB && inquiryCustomer(inqB) === ''
    && history(benId).endsWith(`inquiry_unlinked:${inqB}:Rehearsal Staff`) && value(`SELECT concat_ws('|', name, email, phone) FROM public.inquiries WHERE id = ${lit(inqB)}`) === 'Ana S.|ANA@Example.TEST|+63 917-123-4567')
  check('saving the same customer again writes no history row', linkInquiry(INQ, inqA, ana).out === inqA && history(ana).split(',').length === 3)
  check('a customer that does not exist cannot be linked (23503 or BWC04)', ['23503', 'BWC04'].includes(linkInquiry(INQ, inqC, crypto.randomUUID()).code))
  check('creating a customer for an inquiry that already has one is refused (BWC02) and stores nothing (no half-made customer)',
    refused(createCustomer(INQ, 'Second Ana', [{ kind: 'email', value: 'second@example.test' }], inqA), 'BWC02')
    && value("SELECT count(*) FROM public.customers WHERE name = 'Second Ana'") === '0' && value("SELECT count(*) FROM public.customer_contacts WHERE value = 'second@example.test'") === '0')
  check('a wrong contact in the list stores nothing either (one transaction)', refused(createCustomer(INQ, 'Third', [{ kind: 'email', value: 'ok@example.test' }, { kind: 'email', value: 'broken' }], inqC), '23514')
    && value("SELECT count(*) FROM public.customers WHERE name = 'Third'") === '0' && inquiryCustomer(inqC) === '')

  // Archive.
  const archived = as(INQ, `UPDATE public.customers SET archived = true WHERE id = ${lit(benId)} RETURNING archived_at IS NOT NULL;`)
  check('staff with inquiry access: archives a customer; the time is set by the database', archived.ok && archived.out === 't', tell(archived))
  check('an archived customer cannot be linked to an inquiry (BWC01); its existing data stays readable', refused(linkInquiry(INQ, inqC, benId), 'BWC01') && inquiryCustomer(inqC) === ''
    && count(INQ, 'customer_contacts', `WHERE customer_id = ${lit(benId)}`).out === '1')
  const back = as(INQ, `UPDATE public.customers SET archived = false WHERE id = ${lit(benId)} RETURNING archived_at IS NULL;`)
  check('unarchived: the archive time is cleared and linking works again', back.ok && back.out === 't' && linkInquiry(INQ, inqC, benId).out === inqC, tell(back))

  // Project links.
  const link = (who, project, customer, inquiry) => as(who, `INSERT INTO public.project_customer_links (project_id, customer_id, source_inquiry_id)
    VALUES (${lit(project)}, ${customer ? lit(customer) : 'NULL'}, ${inquiry ? lit(inquiry) : 'NULL'}) RETURNING concat_ws('|', created_by, customer_id, source_inquiry_id);`)
  check('staff with inquiry access but no project access: cannot link a project (row-level security), but can see links', refused(link(INQ, house, ana, inqA), '42501', /row-level security/))
  const linked = link(ADMIN, house, ana, inqA)
  check('administrator: links a project to a customer and to the inquiry it came from', linked.ok && linked.out === `${ADMIN}|${ana}|${inqA}` && count(INQ, 'project_customer_links').out === '1', tell(linked))
  check('the history records the project link', history(ana).endsWith(`project_linked:${house}:Rehearsal Admin`), history(ana))
  check('a project has at most one link row (23505); an empty link (no customer, no inquiry) is refused (23514); a project that does not exist is refused (23503)',
    refused(link(ADMIN, house, benId, null), '23505') && refused(as(ADMIN, `UPDATE public.project_customer_links SET customer_id = NULL, source_inquiry_id = NULL WHERE project_id = ${lit(house)};`), '23514')
    && refused(link(ADMIN, crypto.randomUUID(), ana, null), '23503'))
  make(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(INQ)}) ON CONFLICT DO NOTHING;`)
  const moved = as(INQ, `UPDATE public.project_customer_links SET customer_id = ${lit(benId)} WHERE project_id = ${lit(house)} RETURNING updated_by;`)
  check('staff with inquiry AND project access: changes the project\'s customer; the history shows unlink and link', moved.ok && moved.out === INQ
    && history(ana).endsWith(`project_unlinked:${house}:Rehearsal Staff`) && history(benId).endsWith(`project_linked:${house}:Rehearsal Staff`), `${tell(moved)} ${history(ana)}`)
  check('a link row cannot be moved to another project (42501)', refused(as(INQ, `UPDATE public.project_customer_links SET project_id = ${lit(crypto.randomUUID())} WHERE project_id = ${lit(house)};`), '42501', /permission denied/))
  as(INQ, `UPDATE public.customers SET archived = true WHERE id = ${lit(ana)};`)
  check('an archived customer cannot be linked to a project (BWC01)', refused(as(INQ, `UPDATE public.project_customer_links SET customer_id = ${lit(ana)} WHERE project_id = ${lit(house)};`), 'BWC01'))
  as(INQ, `UPDATE public.customers SET archived = false WHERE id = ${lit(ana)};`)

  // A project from an inquiry.
  const fromInquiry = as(INQ, `SELECT public.customers_create_project_from_inquiry(${lit(inqA)}, 'Ana kitchen', 'renovation', 'Imus, Cavite', 'From the inquiry.', true);`)
  const newProject = fromInquiry.out
  check('staff with inquiry and project access: creates a project from an inquiry; project, customer and originating inquiry are stored together', fromInquiry.ok
    && value(`SELECT concat_ws('|', p.name, p.status, l.customer_id, l.source_inquiry_id) FROM public.projects AS p JOIN public.project_customer_links AS l ON l.project_id = p.id WHERE p.id = ${lit(newProject)}`)
      === `Ana kitchen|planning|${ana}|${inqA}`, tell(fromInquiry))
  check('the new project appears in the customer\'s history', history(ana).endsWith(`project_linked:${newProject}:Rehearsal Staff`))
  check('without asking for the customer, only the originating inquiry is stored', (() => {
    const p = as(ADMIN, `SELECT public.customers_create_project_from_inquiry(${lit(inqC)}, 'Ben job', 'other', '', '', false);`)
    return p.ok && value(`SELECT concat_ws('|', coalesce(customer_id::text, '-'), source_inquiry_id) FROM public.project_customer_links WHERE project_id = ${lit(p.out)}`) === `-|${inqC}`
  })())
  const beforeFail = value('SELECT count(*) FROM public.projects')
  make(ADMIN, `DELETE FROM public.project_editors WHERE staff_id = ${lit(INQ)};`)
  check('staff with inquiry access only: cannot create a project from an inquiry (row-level security on projects); nothing is stored',
    refused(as(INQ, `SELECT public.customers_create_project_from_inquiry(${lit(inqA)}, 'No', 'other', '', '', true);`), '42501', /row-level security/) && value('SELECT count(*) FROM public.projects') === beforeFail)
  check('asking for the customer of an inquiry that has none is refused (BWC02) and stores no project', refused(as(ADMIN, `SELECT public.customers_create_project_from_inquiry(${lit(inqB)}, 'No', 'other', '', '', true);`), 'BWC02')
    && value('SELECT count(*) FROM public.projects') === beforeFail)
  check('a wrong project (unknown type) stores nothing (23514)', refused(as(ADMIN, `SELECT public.customers_create_project_from_inquiry(${lit(inqA)}, 'No', 'Bad Type', '', '', true);`), '23514')
    && value('SELECT count(*) FROM public.projects') === beforeFail)

  // Customer history as seen by each person.
  check('history: staff with inquiry access read it; project-only staff, staff with neither, deactivated staff and others see none',
    Number(count(INQ, 'customer_activity').out) > 5 && others.every((who) => count(who, 'customer_activity').out === '0'))

  // The public side.
  const published = value(`SELECT content::text FROM public.project_published WHERE project_id = ${lit(house)}`)
  check('the published project (Portfolio) holds only its seven website fields: no customer, no inquiry, no customer id or name',
    Object.keys(JSON.parse(published)).sort().join() === 'category,cover_photo_id,description,location,photo_ids,title,year'
    && ![ana, benId, inqA, 'Ana Santos', 'Ben Cruz', 'ana@example.test', '0917'].some((x) => published.includes(x)))
  check('the service key (the public website, through the backend) reads the published copy as before and nothing of the customers',
    as('service_role', 'SELECT count(*) FROM public.project_published;').out === '1'
    && customerTables.every((t) => refused(count('service_role', t), '42501')))

  // ---- 4. The existing functions, and access over time ----
  const service = (expression) => as('service_role', `SELECT ${expression};`)
  const status = as(INQ, `UPDATE public.inquiries SET status = 'in_progress', updated_at = now() WHERE id = ${lit(inqA)} RETURNING status;`)
  const assigned = as(ADMIN, `SELECT count(*) FROM public.admin_assign_inquiry(${lit(inqA)}, ${lit(INQ)}, NULL);`)
  check('existing inquiry work still works on a linked inquiry: status change and assignment, each recorded in the inquiry history as before',
    status.ok && status.out === 'in_progress' && assigned.ok
    && value(`SELECT string_agg(activity_type, ',' ORDER BY created_at) FROM public.inquiry_activity WHERE inquiry_id = ${lit(inqA)}`) === 'status_changed,assignment_changed'
    && inquiryCustomer(inqA) === ana, `${tell(status)} ; ${tell(assigned)}`)
  const submitted = service(`submission_result FROM public.submit_public_inquiry_idempotent(gen_random_uuid(), 'New Person', 'new@example.test', NULL, 'Other', 'Hello', 'Hi.')`)
  check('existing public inquiry function still works; the new inquiry has no customer', submitted.ok && submitted.out === 'created'
    && value("SELECT count(*) FROM public.inquiries WHERE email = 'new@example.test' AND customer_id IS NULL") === '1', tell(submitted))
  const off = service(`count(*) FROM public.admin_update_staff_profile(p_user_id => ${lit(INQ)}, p_full_name => NULL, p_role => NULL, p_is_active => false, p_can_manage_inquiries => NULL)`)
  check('existing staff function still works: a deactivated member loses customer access at once', off.ok && off.out === '1' && count(INQ, 'customers').out === '0', tell(off))
  const on = service(`count(*) FROM public.admin_update_staff_profile(p_user_id => ${lit(INQ)}, p_full_name => NULL, p_role => NULL, p_is_active => true, p_can_manage_inquiries => false)`)
  check('"manage inquiries" switched off by an administrator: the member sees no customer', on.ok && count(INQ, 'customers').out === '0' && count(INQ, 'inquiries').out === '0', tell(on))
  const back2 = service(`count(*) FROM public.admin_update_staff_profile(p_user_id => ${lit(INQ)}, p_full_name => NULL, p_role => NULL, p_is_active => NULL, p_can_manage_inquiries => true)`)
  check('switched on again: customer access is back (it follows "manage inquiries", nothing else)', back2.ok && Number(count(INQ, 'customers').out) >= 3, tell(back2))
  const docs = service('(SELECT count(*) FROM jsonb_object_keys(public.website_get_published()))')
  check('existing public website read still returns its nine documents', docs.ok && docs.out === '9', tell(docs))
  check('the trigger functions cannot be called by hand through the API', ['anon', 'service_role', ADMIN].every((who) => refused(as(who, 'SELECT braunwork_private.customers_stamp();'), '42501')))
  check('the schema did not change while Customers was used', schemaExport() === schema1)

  // ---- 5. Rollback ----
  const columns1 = columnsOf(tables1)
  const withRows = dataFingerprint(columns1)
  r = psql(dryRun(rollback))
  const refusedDry = r.status !== 0 && /C1 rollback refused: \d+ customer\(s\), \d+ contact\(s\), \d+ project link\(s\), \d+ history row\(s\) and \d+ linked inquiry\(ies\) are stored/.test(r.err)
  r = psql(rollback)
  check('rollback while customer data exists: refused (also as a dry run); schema and every row unchanged', refusedDry && r.status !== 0 && /C1 rollback refused: /.test(r.err)
    && schemaExport() === schema1 && dataFingerprint(columns1) === withRows, r.err)
  // Only here, in the throwaway container: empty the customer data as the
  // database owner so that the rollback itself can be rehearsed. (The
  // projects made from inquiries stay; they are ordinary projects.)
  const emptied = psql(`DELETE FROM public.project_customer_links;\nUPDATE public.inquiries SET customer_id = NULL WHERE customer_id IS NOT NULL;
DELETE FROM public.customer_activity;\nDELETE FROM public.customer_contacts;\nDELETE FROM public.customers;`)
  check('rehearsal only: the customer data emptied as the database owner', emptied.status === 0, emptied.err)
  const dataBeforeRollback = dataFingerprint(columns0)
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && dataFingerprint(columns0) === dataBeforeRollback && tableList().join() === tables1.join(), r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before C1, byte for byte (inquiries has its 13 columns and its old triggers again)', schemaExport() === schema0 && tableShape('public.inquiries') === inquiryShape0)
  check('rollback: roles unchanged; no stored row of any existing table changed', roleFingerprint() === roles0 && dataFingerprint(columns0) === dataBeforeRollback && tableList().join() === tables0.join())
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /C1 rollback refused: Customers is not \(completely\) applied here/.test(r.err), r.err)

  // ---- 6. C1 again, and the older rollbacks with C1 in place ----
  r = psql(c1)
  check('C1 again after the rollback: exit 0; the schema equals the schema after the first C1', r.status === 0 && schemaExport() === schema1, r.err)
  const p1Rollback = read('backend/sql/p1_projects_rollback.sql')
  r = psql(dryRun(p1Rollback))
  check('with Customers in place the Projects rollback is refused (it must come after the C1 rollback); nothing changed', r.status !== 0 && schemaExport() === schema1, r.err)
  check('afterwards: the four customer tables are empty and no inquiry has a customer', value(`SELECT (SELECT count(*) FROM public.customers) + (SELECT count(*) FROM public.customer_contacts)
    + (SELECT count(*) FROM public.project_customer_links) + (SELECT count(*) FROM public.customer_activity) + (SELECT count(*) FROM public.inquiries WHERE customer_id IS NOT NULL)`) === '0')

  return { schemaBefore: sha256(schema0), schemaAfter: sha256(schema1), linesAdded: schema1.split('\n').length - schema0.split('\n').length }
}

let summary
try {
  summary = main()
} catch (error) {
  check('rehearsal ran to the end', false, error.stack ?? error.message)
}
const failed = results.filter((x) => !x.ok)
console.log(results.map((x) => `${x.ok ? 'PASS' : 'FAIL'} ${x.name}${x.ok ? '' : ` :: ${x.detail}`}`).join('\n'))
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before C1 ${summary.schemaBefore.slice(0, 12)}, after C1 ${summary.schemaAfter.slice(0, 12)} (${summary.linesAdded} lines added)` : ''}`)
process.exitCode = failed.length ? 1 : 0
