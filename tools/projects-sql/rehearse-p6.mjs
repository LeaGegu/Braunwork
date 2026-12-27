// Rehearses the project order script (P6: the table
// public.project_website_order, the order of the projects on the public
// website) and its rollback in a THROWAWAY container.
//
//   node tools/projects-sql/rehearse-p6.mjs
//
// Needs the running container bw-rehearsal-db with W6 applied and P6 not:
// as the shared-stage runner's rehearsal leaves it after P33. It refuses
// any other container and never opens a network connection: every
// statement goes through `docker exec bw-rehearsal-db psql`. Fake data
// only. Never the local Supabase stack, never the shared database.
//
// Steps: four fake projects with photos and drafts, three of them published
// (so that "existing rows untouched" means something) -> before P6 there
// is no order table (what the backend reads as "no order") -> P6 dry run
// (nothing may change) -> P6 (the new table and function, nothing else) ->
// a second run is refused -> the new table: owner, row-level security,
// columns, rules, trigger, policies and rights exactly as designed -> who
// may read and change the order and who may not; nothing but the list can
// be changed; never a second row -> lists compared with the rules of
// shared/projectOrderSpec.js -> a project taken off the website -> a save
// writes nothing to the Activity history -> rollback refused while an
// order is stored -> rollback gives the schema before P6, byte for byte ->
// P6 again -> rollback. Leaves P6 NOT applied and three fake published
// projects, so that the runner's rehearsal
// (tools/shared-db/apply.mjs --rehearsal --auto-go --from=P34) can follow.
//
// Good to know: through the API roles Supabase refuses an UPDATE or DELETE
// without a WHERE part before anything else (SQLSTATE 21000). Every change
// of the order here names its row (WHERE id), as the backend's save does,
// so that each refusal is the one that is meant; one check shows the rule.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { projectOrderLimits, validateProjectOrder } from '../../shared/projectOrderSpec.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const P6_FILE = 'backend/sql/p6_project_order.sql'
const P6_ROLLBACK_FILE = 'backend/sql/p6_project_order_rollback.sql'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const EDITOR = '22222222-2222-4222-8222-222222222222' // staff; a project editor here
const ADMIN_TWO = '33333333-3333-4333-8333-333333333333'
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
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=p6rehearsal'])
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
// The new function: everything but its text; and its text.
const STAMP = "to_regprocedure('braunwork_private.project_order_stamp()')"
const stampSettings = () => value(`SELECT concat_ws('|', proowner::regrole, proacl, proconfig, prosecdef, provolatile, prorettype::regtype,
  has_function_privilege('anon', oid, 'EXECUTE'), has_function_privilege('authenticated', oid, 'EXECUTE'), has_function_privilege('service_role', oid, 'EXECUTE'),
  (SELECT string_agg(tgrelid::regclass || ':' || tgname || ':' || tgtype || ':' || tgenabled::text, ',') FROM pg_trigger WHERE tgfoid = p.oid)) FROM pg_proc AS p WHERE oid = ${STAMP}`)
const stampText = () => value(`SELECT coalesce((SELECT md5(replace(prosrc, E'\\r', '')) FROM pg_proc WHERE oid = ${STAMP}), 'none')`)
const otherFunctions = () => value(`SELECT count(*) || '/' || md5(string_agg(format('%s|%s|%s|%s|%s|%s', p.oid::regprocedure, p.proowner, p.proacl, p.proconfig, p.prosecdef, md5(p.prosrc)), E'\\n' ORDER BY p.oid))
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'braunwork_private') AND p.oid IS DISTINCT FROM ${STAMP}`)
// Every table but the order table: columns, grants, row-level security,
// triggers, policies, constraints.
const tableShapes = () => value(`SELECT md5(string_agg(concat_ws('/', c.oid::regclass, c.relowner, c.relacl, c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || a.atttypid::regtype || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum) FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT string_agg(t.tgname || '>' || t.tgfoid::regprocedure || t.tgenabled::text, ',' ORDER BY t.tgname) FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal),
  (SELECT string_agg(p.polname || '=' || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '=' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') || p.polroles::text, ',' ORDER BY p.polname) FROM pg_policy AS p WHERE p.polrelid = c.oid),
  (SELECT string_agg(k.conname || '=' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint AS k WHERE k.conrelid = c.oid)),
  E'\\n' ORDER BY c.oid)) FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r' AND c.oid IS DISTINCT FROM to_regclass('public.project_website_order')`)
const leftovers = () => value("SELECT count(*) FROM pg_class WHERE relname = 'p6_selftest'")
const orderTable = () => value("SELECT to_regclass('public.project_website_order') IS NOT NULL")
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
// A list of addresses as PostgreSQL text[] (null entries allowed).
const pgList = (list) => `ARRAY[${list.map((s) => (s === null ? 'NULL' : lit(s))).join(', ')}]::text[]`

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const p6 = read(P6_FILE)
  const rollback = read(P6_ROLLBACK_FILE)
  if (p6.includes('\r') || rollback.includes('\r')) throw new Error('the P6 files must have LF line endings')
  const p6Text = crypto.createHash('md5').update(bodyOf(p6)).digest('hex')
  check('the files: the script and its rollback both name the hash of the function text the script holds', bodyOf(p6) !== '' && p6.includes(`'${p6Text}'`) && rollback.includes(`'${p6Text}'`))

  const start = value(`SELECT concat_ws('/', to_regclass('public.project_website') IS NOT NULL AND to_regclass('public.project_published') IS NOT NULL,
    to_regclass('public.project_videos') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE (id IN (${lit(ADMIN)}, ${lit(ADMIN_TWO)}) AND role = 'admin' AND is_active) OR (id = ${lit(EDITOR)} AND role = 'staff' AND is_active)),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%')`)
  if (start !== 't/t/3/t') throw new Error(`the container must have the project website side, the films and the three fake staff rows (found ${start}); create a fresh one`)
  if (orderTable() !== 'f' || stampText() !== 'none') throw new Error('P6 is applied already in the container; run its rollback there or create a fresh container')

  // Fake projects, photos, drafts and published copies, made the way the
  // application makes them. (Throwaway container only: the project tables
  // are emptied first.)
  const emptiedFirst = psql(`DELETE FROM public.project_published;\nDELETE FROM public.project_website;
    DO $$ BEGIN IF to_regclass('public.project_customer_links') IS NOT NULL THEN EXECUTE 'DELETE FROM public.project_customer_links'; END IF; END $$;
    DELETE FROM public.project_videos;\nDELETE FROM public.project_photos;\nDELETE FROM public.projects;\nDELETE FROM public.project_editors;`)
  if (emptiedFirst.status !== 0) throw new Error(`could not empty the project tables of the throwaway database: ${emptiedFirst.err}`)
  const make = (who, sql) => { const r = as(who, sql); if (!r.ok) throw new Error(`fixture failed: ${tell(r)}`); return r.out }
  make(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(EDITOR)});`)
  const json = (x) => `${lit(JSON.stringify(x))}::jsonb`
  const projects = {}
  const contents = {}
  for (const [key, title] of [['shop', 'A shop in the mall'], ['home', 'A home by the river'], ['office', 'An office downtown'], ['draft', 'Only a draft']]) {
    const id = make(ADMIN, `INSERT INTO public.projects (name, project_type, internal_notes) VALUES (${lit(`Rehearsal ${key}`)}, 'other', 'Staff only note.') RETURNING id;`)
    const photo = crypto.randomUUID()
    make(EDITOR, `INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (${lit(photo)}, ${lit(id)}, 1600, 1200, 245000);`)
    contents[key] = { title, description: 'Fake.', category: 'other', location: 'Pasig City', year: 2026, cover_photo_id: photo, photo_ids: [photo] }
    make(EDITOR, `INSERT INTO public.project_website (project_id, content) VALUES (${lit(id)}, ${json(contents[key])});`)
    projects[key] = id
  }
  const SLUG = { shop: 'a-shop-in-the-mall', home: 'a-home-by-the-river', office: 'an-office-downtown', draft: 'only-a-draft' }
  const publish = (key) => as(ADMIN, `INSERT INTO public.project_published (project_id, slug, content) VALUES (${lit(projects[key])}, ${lit(SLUG[key])}, ${json(contents[key])}) RETURNING slug;`)
  for (const key of ['shop', 'home', 'office']) { const r = publish(key); if (!r.ok) throw new Error(`fixture failed: ${tell(r)}`) }

  const tables0 = tableList()
  const schema0 = schemaExport()
  const roles0 = roleFingerprint()
  const others0 = otherFunctions()
  const shapes0 = tableShapes()
  const data0 = dataFingerprint(tables0)
  const publishedRights = () => value(`SELECT concat_ws('/', has_table_privilege('service_role', 'public.project_published', 'SELECT'),
    (SELECT string_agg(a.attname, ',' ORDER BY a.attname) FROM pg_attribute AS a WHERE a.attrelid = 'public.project_published'::regclass AND a.attnum > 0 AND NOT a.attisdropped
       AND has_column_privilege('service_role', a.attrelid, a.attnum, 'SELECT')),
    has_any_column_privilege('service_role', 'public.project_published', 'INSERT, UPDATE'))`)
  check('before P6: three published projects and one draft; the service role reads three columns of the published copies and nothing else',
    value('SELECT (SELECT count(*) FROM public.project_published) || \'/\' || (SELECT count(*) FROM public.project_website)') === '3/4'
    && publishedRights() === 'f/content,published_at,slug/f', publishedRights())

  // ---- 0. Before P6 (the database as it is after W6) ----
  const early = as('service_role', 'SELECT slugs FROM public.project_website_order;')
  const earlySave = as(ADMIN, `UPDATE public.project_website_order SET slugs = ${pgList([SLUG.home])};`)
  check('before P6: there is no order table (42P01: the backend then shows the newest first and answers a save with a plain hint)',
    refused(early, '42P01') && refused(earlySave, '42P01'), `${tell(early)} / ${tell(earlySave)}`)

  // ---- 1. Dry run ----
  let r = psql(dryRun(p6))
  check('P6 dry run: exit 0 (preflight, self-test, change and post-checks passed)', r.status === 0, r.err)
  check('P6 dry run: schema, every stored row, the roles and every function unchanged; no order table, no order function; no temporary table left',
    schemaExport() === schema0 && dataFingerprint(tables0) === data0 && roleFingerprint() === roles0 && tableList().join() === tables0.join() && otherFunctions() === others0
    && orderTable() === 'f' && stampText() === 'none' && leftovers() === '0')

  // ---- 2. Apply ----
  r = psql(p6)
  check('P6: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  const diff = lineDiff(schema0, schema1)
  check('P6: the schema export only gained lines (nothing existing was rewritten)', diff.removed.length === 0 && diff.added.length > 0, `${diff.removed.length} gone: ${diff.removed.slice(0, 5).join(' // ')}`)
  check('P6: every existing table, every other function, the roles and every stored row of the existing tables unchanged; no temporary table left',
    tableShapes() === shapes0 && otherFunctions() === others0 && roleFingerprint() === roles0 && dataFingerprint(tables0) === data0 && leftovers() === '0'
    && tableList().join() === [...tables0, 'public.project_website_order'].sort().join(), `${tableList().join()}`)
  check('P6: the service role still reads three columns of the published copies and nothing else', publishedRights() === 'f/content,published_at,slug/f', publishedRights())
  r = psql(p6)
  check('P6 a second time: refused by its preflight; nothing changed', r.status !== 0 && /P6 preflight failed: public\.project_website_order exists already/.test(r.err) && schemaExport() === schema1, r.err)
  r = psql(dryRun(p6))
  check('P6 a second time as a dry run: refused the same way', r.status !== 0 && /P6 preflight failed: public\.project_website_order exists already/.test(r.err), r.err)

  // ---- 3. The new function and table, exactly as designed ----
  const settings = stampSettings()
  check('the new function: owned by postgres, rights for its owner only, an empty search path, the caller\'s rights, no API role may call it, used by exactly the one trigger (before insert or update, each row)',
    settings === 'postgres|{postgres=X/postgres}|{"search_path=\\"\\""}|f|v|trigger|f|f|f|project_website_order:project_website_order_stamp:23:O' && stampText() === p6Text, settings)
  const shape = value(`SELECT concat_ws(' // ', c.relowner::regrole, c.relrowsecurity, c.relforcerowsecurity,
    (SELECT string_agg(concat_ws(' ', a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, coalesce(pg_get_expr(d.adbin, d.adrelid), '-')), ', ' ORDER BY a.attnum)
       FROM pg_attribute AS a LEFT JOIN pg_attrdef AS d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conname || ' ' || pg_get_constraintdef(k.oid), ', ' ORDER BY k.conname) FROM pg_constraint AS k WHERE k.conrelid = c.oid),
    (SELECT string_agg(pg_get_indexdef(i.indexrelid), ', ') FROM pg_index AS i WHERE i.indrelid = c.oid),
    (SELECT count(*) FROM pg_publication_tables AS pt WHERE pt.schemaname = 'public' AND pt.tablename = 'project_website_order'),
    obj_description(c.oid, 'pg_class') IS NOT NULL)
    FROM pg_class AS c WHERE c.oid = 'public.project_website_order'::regclass`)
  check('the new table: owned by postgres, row-level security enabled and forced, four columns, the key and the one-row rule, no other index, not in Realtime, described',
    shape === "postgres // t // t // id boolean t true, slugs text[] t '{}'::text[], updated_by uuid f -, updated_at timestamp with time zone t now()"
      + ' // project_website_order_one_row CHECK (id), project_website_order_pkey PRIMARY KEY (id)'
      + ' // CREATE UNIQUE INDEX project_website_order_pkey ON public.project_website_order USING btree (id) // 0 // t', shape)
  const policies = value(`SELECT string_agg(concat_ws('|', p.polname, p.polcmd, p.polpermissive, (SELECT string_agg(r.rolname, ',' ORDER BY r.rolname) FROM pg_roles AS r WHERE r.oid = ANY (p.polroles)),
    (SELECT pp.polname FROM pg_policy AS pp WHERE pp.polrelid = 'public.project_published'::regclass AND pp.polcmd = p.polcmd AND pp.polroles = p.polroles
        AND pg_get_expr(pp.polqual, pp.polrelid) IS NOT DISTINCT FROM pg_get_expr(p.polqual, p.polrelid)
        AND pg_get_expr(pp.polwithcheck, pp.polrelid) IS NOT DISTINCT FROM pg_get_expr(p.polwithcheck, p.polrelid))), ' // ' ORDER BY p.polname)
    FROM pg_policy AS p WHERE p.polrelid = 'public.project_website_order'::regclass`)
  check('its three policies carry the very rules (and roles) of their counterparts on the published copies',
    policies === 'Active staff can view the project order|r|t|authenticated|Active staff can view published projects'
      + ' // Administrators can change the project order|w|t|authenticated|Administrators can publish project changes'
      + ' // The public website reads the project order|r|t|service_role|The public website reads published projects', policies)
  const rights = value(`SELECT string_agg(concat_ws(':', r.name,
    (SELECT coalesce(string_agg(p.priv, ',' ORDER BY p.priv), '-') FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
      WHERE has_table_privilege(r.name, 'public.project_website_order', p.priv)),
    (SELECT coalesce(string_agg(a.attname || '=' || concat_ws('', CASE WHEN has_column_privilege(r.name, a.attrelid, a.attnum, 'SELECT') THEN 'r' END,
        CASE WHEN has_column_privilege(r.name, a.attrelid, a.attnum, 'INSERT') THEN 'a' END, CASE WHEN has_column_privilege(r.name, a.attrelid, a.attnum, 'UPDATE') THEN 'w' END,
        CASE WHEN has_column_privilege(r.name, a.attrelid, a.attnum, 'REFERENCES') THEN 'x' END), ',' ORDER BY a.attnum), '-')
       FROM pg_attribute AS a WHERE a.attrelid = 'public.project_website_order'::regclass AND a.attnum > 0 AND NOT a.attisdropped)), ' // ' ORDER BY r.name)
    FROM (VALUES ('anon'), ('authenticated'), ('braunwork_function_owner'), ('service_role')) AS r(name)`)
  check('rights: signed-in people read the row and change only the list; the service role reads only the list; nothing for anon or braunwork_function_owner',
    rights === 'anon:-:id=,slugs=,updated_by=,updated_at= // authenticated:SELECT:id=r,slugs=rw,updated_by=r,updated_at=r'
      + ' // braunwork_function_owner:-:id=,slugs=,updated_by=,updated_at= // service_role:-:id=,slugs=r,updated_by=,updated_at=', rights)
  check('the table holds exactly its one row, with an empty list', value("SELECT count(*) || '/' || bool_and(id AND slugs = '{}'::text[]) FROM public.project_website_order") === '1/true')

  // ---- 4. Who may read and change the order ----
  const stored = () => JSON.parse(value('SELECT to_jsonb(slugs)::text FROM public.project_website_order'))
  const save = (who, list, extra = '') => as(who, `UPDATE public.project_website_order SET slugs = ${pgList(list)}${extra} WHERE id RETURNING to_jsonb(slugs)::text;`)
  const saved = (answer, list) => answer.ok && answer.out === JSON.stringify(list).replaceAll(',', ', ') && JSON.stringify(stored()) === JSON.stringify(list)
  const stranger = crypto.randomUUID()

  let a = as(ADMIN, "SELECT count(*) || '/' || bool_and(id AND slugs = '{}'::text[]) FROM public.project_website_order;")
  check('an administrator sees the one row', a.ok && a.out === '1/true', tell(a))
  const stampBefore = value('SELECT updated_at::text FROM public.project_website_order')
  a = save(ADMIN, [SLUG.office, SLUG.shop])
  check('an administrator saves an order: stored as sent', saved(a, [SLUG.office, SLUG.shop]), tell(a))
  check('the database notes who saved it and when (whatever the request says)',
    value(`SELECT concat_ws('/', updated_by = ${lit(ADMIN)}, updated_at > ${lit(stampBefore)}::timestamptz, id) FROM public.project_website_order`) === 't/t/t')
  a = save(ADMIN_TWO, [SLUG.home, SLUG.office, SLUG.shop])
  check('another administrator saves another order; the row names them',
    saved(a, [SLUG.home, SLUG.office, SLUG.shop]) && value(`SELECT updated_by = ${lit(ADMIN_TWO)} FROM public.project_website_order`) === 't', tell(a))
  // The backend's own way: only if nobody saved since the page was loaded.
  const stampNow = value("SELECT to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"+00:00\"') FROM public.project_website_order")
  a = as(ADMIN, `UPDATE public.project_website_order SET slugs = ${pgList([SLUG.shop])} WHERE id AND updated_at = ${lit(stampBefore)}::timestamptz RETURNING 1;`)
  const stale = a.ok && a.out === ''
  a = as(ADMIN, `UPDATE public.project_website_order SET slugs = ${pgList([SLUG.shop, SLUG.home])} WHERE id AND updated_at = ${lit(stampNow)}::timestamptz RETURNING 1;`)
  check('a save that names an older state of the order reaches no row; one that names the current state is stored', stale && a.ok && a.out === '1'
    && JSON.stringify(stored()) === JSON.stringify([SLUG.shop, SLUG.home]), tell(a))

  a = as(EDITOR, 'SELECT count(*) FROM public.project_website_order;')
  const editorTry = as(EDITOR, `UPDATE public.project_website_order SET slugs = '{}' WHERE id RETURNING 1;`)
  check('a staff member with project access sees the order and cannot change it (the change reaches no row)', a.ok && a.out === '1' && editorTry.ok && editorTry.out === ''
    && JSON.stringify(stored()) === JSON.stringify([SLUG.shop, SLUG.home]), `${tell(a)} / ${tell(editorTry)}`)
  a = as(stranger, 'SELECT count(*) FROM public.project_website_order;')
  const strangerTry = as(stranger, `UPDATE public.project_website_order SET slugs = '{}' WHERE id RETURNING 1;`)
  check('a signed-in account that is not staff sees no row and changes none', a.ok && a.out === '0' && strangerTry.ok && strangerTry.out === ''
    && JSON.stringify(stored()) === JSON.stringify([SLUG.shop, SLUG.home]), `${tell(a)} / ${tell(strangerTry)}`)
  const noWhere = [as(ADMIN, "UPDATE public.project_website_order SET slugs = '{}';"), as(ADMIN, 'DELETE FROM public.project_website_order;')]
  check('through the API a change without a WHERE part is refused before anything else (21000, Supabase\'s safe-update rule); the backend\'s save names the row',
    noWhere.every((t) => refused(t, '21000', /requires a WHERE clause/)), noWhere.map(tell).join(' / '))
  const anonTries = ['SELECT slugs FROM public.project_website_order;', "UPDATE public.project_website_order SET slugs = '{}' WHERE id;", 'DELETE FROM public.project_website_order WHERE id;',
    "INSERT INTO public.project_website_order (slugs) VALUES ('{}');"].map((sql) => as('anon', sql))
  check('without a sign-in (anon) the table is closed: no read, change, removal or new row (42501)', anonTries.every((t) => refused(t, '42501', /permission denied for table project_website_order/)),
    anonTries.map(tell).join(' / '))
  a = as('service_role', 'SELECT to_jsonb(slugs)::text FROM public.project_website_order;')
  check('the service role (the public website through the backend) reads the list', a.ok && a.out === JSON.stringify([SLUG.shop, SLUG.home]).replaceAll(',', ', '), tell(a))
  const serviceTries = ['SELECT * FROM public.project_website_order;', 'SELECT updated_by FROM public.project_website_order;', 'SELECT updated_at FROM public.project_website_order;',
    'SELECT id FROM public.project_website_order;', "UPDATE public.project_website_order SET slugs = '{}' WHERE id;", 'DELETE FROM public.project_website_order WHERE id;',
    "INSERT INTO public.project_website_order (slugs) VALUES ('{}');", 'TRUNCATE public.project_website_order;'].map((sql) => as('service_role', sql))
  check('the service role reads nothing else of the row and changes nothing (42501)', serviceTries.every((t) => refused(t, '42501', /permission denied for table project_website_order/)),
    serviceTries.map(tell).join(' / '))
  const adminTries = ['UPDATE public.project_website_order SET updated_by = NULL WHERE id;', 'UPDATE public.project_website_order SET updated_at = now() WHERE id;', 'UPDATE public.project_website_order SET id = false WHERE id;',
    `UPDATE public.project_website_order SET slugs = '{}', updated_by = ${lit(EDITOR)} WHERE id;`, "INSERT INTO public.project_website_order (slugs) VALUES ('{}');",
    "INSERT INTO public.project_website_order (id, slugs) VALUES (false, '{}');", 'DELETE FROM public.project_website_order WHERE id;', 'TRUNCATE public.project_website_order;'].map((sql) => as(ADMIN, sql))
  check('even an administrator changes nothing but the list and adds or removes no row (42501)', adminTries.every((t) => refused(t, '42501', /permission denied for table project_website_order/))
    && JSON.stringify(stored()) === JSON.stringify([SLUG.shop, SLUG.home]), adminTries.map(tell).join(' / '))
  const second = [psql("INSERT INTO public.project_website_order (id, slugs) VALUES (false, '{}');"), psql("INSERT INTO public.project_website_order (slugs) VALUES ('{}');")]
  const flipped = psql('UPDATE public.project_website_order SET id = false WHERE id;')
  check('there is never a second row, not even for the database owner (the key is always true: 23505); the key cannot be turned',
    second.every((x) => x.status !== 0 && /duplicate key value violates unique constraint "project_website_order_pkey"/.test(x.err)) && flipped.status === 0
    && value('SELECT count(*) || \'/\' || bool_and(id) FROM public.project_website_order') === '1/true', second.map((x) => x.err).join(' / '))

  // ---- 5. Which lists are accepted: the database against the shared rules ----
  const long80 = 'a'.repeat(projectOrderLimits.slug)
  const many = (n) => Array.from({ length: n }, (_, i) => `made-up-${i + 1}`)
  // [label, the list, what the database must say]. 'stored', 'invalid'
  // (23514) or 'not published' (BWORD).
  const cases = [
    ['an empty list', [], 'stored'],
    ['one published project', [SLUG.home], 'stored'],
    ['all three, in another order', [SLUG.office, SLUG.home, SLUG.shop], 'stored'],
    ['the same project twice', [SLUG.home, SLUG.home], 'invalid'],
    ['the same project twice among others', [SLUG.home, SLUG.shop, SLUG.home], 'invalid'],
    ['capitals', ['A-Home-By-The-River'], 'invalid'],
    ['a space', ['a home'], 'invalid'],
    ['an underscore', ['a_home'], 'invalid'],
    ['two hyphens in a row', ['a--home'], 'invalid'],
    ['a hyphen first', ['-a-home'], 'invalid'],
    ['a hyphen last', ['a-home-'], 'invalid'],
    ['an empty entry', [SLUG.home, ''], 'invalid'],
    ['a missing entry', [SLUG.home, null], 'invalid'],
    ['a line break after the address', [`${SLUG.home}\n`], 'invalid'],
    ['a space after the address', [`${SLUG.home} `], 'invalid'],
    ['a letter with an accent', ['caf\u00e9'], 'invalid'],
    [`an entry of ${projectOrderLimits.slug + 1} characters`, [`${long80}a`], 'invalid'],
    [`${projectOrderLimits.slugs + 1} entries`, many(projectOrderLimits.slugs + 1), 'invalid'],
    [`an entry of ${projectOrderLimits.slug} characters that names nothing`, [long80], 'not published'],
    [`${projectOrderLimits.slugs} entries that name nothing`, many(projectOrderLimits.slugs), 'not published'],
    ['a project that has only a draft', [SLUG.draft], 'not published'],
    ['a published project and one that is not', [SLUG.home, 'never-published'], 'not published'],
  ]
  save(ADMIN, [SLUG.shop])
  const wrong = []
  for (const [label, list, expected] of cases) {
    const before = stored()
    const answer = save(ADMIN, list)
    const got = answer.ok ? 'stored' : refused(answer, '23514', /The order of the projects is invalid/) ? 'invalid'
      : refused(answer, 'BWORD', /A project in the order is not on the website/) ? 'not published' : `other: ${tell(answer)}`
    // The shared rules know the shape only: which projects are published is
    // the database's knowledge.
    const shared = validateProjectOrder(list).ok ? 'well formed' : 'malformed'
    const agree = expected === 'invalid' ? shared === 'malformed' : shared === 'well formed'
    const kept = got === 'stored' ? JSON.stringify(stored()) === JSON.stringify(list) : JSON.stringify(stored()) === JSON.stringify(before)
    if (got !== expected || !agree || !kept) wrong.push(`${label}: database ${got}, expected ${expected}; shared rules ${shared}; ${kept ? '' : 'the stored list is not what it must be'}`)
  }
  check(`${cases.length} lists: the database stores exactly those the shared rules accept and that name published projects; a refused list leaves the stored one as it was`, wrong.length === 0, wrong.join(' // '))
  const oddShapes = [
    ['no list at all', 'UPDATE public.project_website_order SET slugs = NULL WHERE id;'],
    ['a list of lists', `UPDATE public.project_website_order SET slugs = ARRAY[ARRAY[${lit(SLUG.home)}], ARRAY[${lit(SLUG.shop)}]] WHERE id;`],
    ['a list that does not start at 1', `UPDATE public.project_website_order SET slugs = ('[0:1]={${SLUG.home},${SLUG.shop}}')::text[] WHERE id;`],
  ].map(([label, sql]) => [label, as(ADMIN, sql)])
  check('shapes a request through the API cannot even send are refused too (no list, a list of lists, a list that does not start at 1: 23514)',
    oddShapes.every(([, t]) => refused(t, '23514', /The order of the projects is invalid/)), oddShapes.map(([label, t]) => `${label}: ${tell(t)}`).join(' / '))

  // ---- 6. A project taken off the website; the Activity history ----
  save(ADMIN, [SLUG.office, SLUG.home])
  const activityBefore = value("SELECT CASE WHEN to_regclass('public.activity_log') IS NULL THEN 'none' ELSE (SELECT count(*)::text FROM public.activity_log) END")
  save(ADMIN, [SLUG.home, SLUG.office])
  save(ADMIN, [SLUG.office, SLUG.home])
  check('a save of the order writes nothing to the Activity history (the row itself says who saved it last)', activityBefore !== 'none'
    && value('SELECT count(*)::text FROM public.activity_log') === activityBefore, activityBefore)
  const unpublished = as(ADMIN, `DELETE FROM public.project_published WHERE project_id = ${lit(projects.home)} RETURNING slug;`)
  check('unpublishing a placed project works as before; the stored order still names it (the backend skips such a name)', unpublished.ok && unpublished.out === SLUG.home
    && JSON.stringify(stored()) === JSON.stringify([SLUG.office, SLUG.home]), tell(unpublished))
  a = save(ADMIN, [SLUG.office, SLUG.home])
  const without = save(ADMIN, [SLUG.office])
  check('saving a list that still names it is refused (BWORD: the page then asks to reload); the list without it is stored', refused(a, 'BWORD') && saved(without, [SLUG.office]), `${tell(a)} / ${tell(without)}`)
  const again = publish('home')
  a = save(ADMIN, [SLUG.home, SLUG.office])
  check('published again under the same address, it can be placed again', again.ok && saved(a, [SLUG.home, SLUG.office]), `${tell(again)} / ${tell(a)}`)
  const photoGuard = as(ADMIN, `DELETE FROM public.project_photos WHERE project_id = ${lit(projects.home)};`)
  check('the rest of the project website side works as before: a photo that is on the website cannot be removed (BWPUB)', refused(photoGuard, 'BWPUB'), tell(photoGuard))
  check('the schema did not change while orders were saved', schemaExport() === schema1)

  // ---- 7. Rollback ----
  const tables1 = tableList()
  const withOrder = dataFingerprint(tables1)
  r = psql(dryRun(rollback))
  const refusedDry = r.status !== 0 && /P6 rollback refused: an order of the projects is stored/.test(r.err)
  r = psql(rollback)
  check('rollback while an order is stored: refused (also as a dry run); schema and every row unchanged', refusedDry && r.status !== 0 && /P6 rollback refused: an order of the projects is stored/.test(r.err)
    && schemaExport() === schema1 && dataFingerprint(tables1) === withOrder && stampText() === p6Text, r.err)
  a = save(ADMIN, [])
  check('the order is emptied the ordinary way (an administrator saves an empty list)', saved(a, []), tell(a))
  const dataBeforeRollback = dataFingerprint(tables0)
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && dataFingerprint(tables0) === dataBeforeRollback && stampText() === p6Text && orderTable() === 't', r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before P6, byte for byte; the order table and its function are gone',
    schemaExport() === schema0 && stampText() === 'none' && orderTable() === 'f')
  check('rollback: roles, every other function, every table and every stored row unchanged', roleFingerprint() === roles0 && otherFunctions() === others0 && tableShapes() === shapes0
    && tableList().join() === tables0.join() && dataFingerprint(tables0) === dataBeforeRollback)
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /P6 rollback refused: P6 is not applied here/.test(r.err), r.err)
  check('after the rollback the database is as before P6: no order table (42P01), publishing and unpublishing work',
    refused(as('service_role', 'SELECT slugs FROM public.project_website_order;'), '42P01')
    && as(ADMIN, `DELETE FROM public.project_published WHERE project_id = ${lit(projects.office)} RETURNING slug;`).ok && publish('office').ok)

  // ---- 8. P6 again, and back ----
  r = psql(p6)
  check('P6 again after the rollback: exit 0; the schema equals the schema after the first P6; one row with an empty list', r.status === 0 && schemaExport() === schema1 && stampText() === p6Text
    && value("SELECT count(*) || '/' || bool_and(slugs = '{}'::text[]) FROM public.project_website_order") === '1/true', r.err)
  r = psql(rollback)
  check('left for the runner rehearsal: P6 rolled back, three published projects', r.status === 0 && schemaExport() === schema0
    && value('SELECT count(*) FROM public.project_published') === '3', r.err)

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
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before P6 ${summary.schemaBefore.slice(0, 12)}, after P6 ${summary.schemaAfter.slice(0, 12)}; ${summary.removed} line(s) gone, ${summary.added} new` : ''}`)
process.exitCode = failed.length ? 1 : 0
