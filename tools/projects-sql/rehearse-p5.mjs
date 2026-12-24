// Rehearses the project film script (P5: the table public.project_videos
// and the optional "video" field of a project's public side) and its
// rollback in a THROWAWAY container.
//
//   node tools/projects-sql/rehearse-p5.mjs
//
// Needs the running container bw-rehearsal-db with the Build Journey switch
// and descriptions (P4) applied and P5 not: as the shared-stage runner's
// rehearsal leaves it after P29. It refuses any other container and never
// opens a network connection: every statement goes through `docker exec
// bw-rehearsal-db psql`. Fake data only. Never the local Supabase stack,
// never the shared database.
//
// Steps: two fake projects with photos, a draft and a published copy (so
// that "existing rows untouched" means something) -> before P5 a draft with
// a film is refused -> P5 dry run (nothing may change) -> P5 (the function
// text and the new table, nothing else) -> a second run is refused -> the
// new table: owner, row-level security, columns, rules, link, index,
// policies and rights exactly as designed; who may record a film and who
// may not; no change or removal through the API -> what people can and
// cannot save: films compared with the rules of
// shared/projectWebsiteSpec.js and with the stored films, publishing, the
// published copy -> rollback refused while a film is stored or recorded ->
// rollback gives the schema before P5, byte for byte -> P5 again ->
// rollback. Leaves P5 NOT applied and one fake published project without a
// film, so that the runner's rehearsal
// (tools/shared-db/apply.mjs --rehearsal --auto-go --from=P30) can follow.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateProjectWebsite } from '../../shared/projectWebsiteSpec.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const P4_FILE = 'backend/sql/p4_project_journey_notes.sql'
const P5_FILE = 'backend/sql/p5_project_films.sql'
const P5_ROLLBACK_FILE = 'backend/sql/p5_project_films_rollback.sql'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const EDITOR = '22222222-2222-4222-8222-222222222222' // staff; a project editor here (except where said)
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
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=p5rehearsal'])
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
// Every table but the film table: columns, grants, row-level security,
// triggers (not the link's internal ones), policies, constraints.
const tableShapes = () => value(`SELECT md5(string_agg(concat_ws('/', c.oid::regclass, c.relacl, c.relrowsecurity, c.relforcerowsecurity,
  (SELECT string_agg(a.attname || ':' || a.atttypid::regtype || coalesce(a.attacl::text, ''), ',' ORDER BY a.attnum) FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT string_agg(t.tgname || '>' || t.tgfoid::regprocedure || t.tgenabled::text, ',' ORDER BY t.tgname) FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal),
  (SELECT string_agg(p.polname || '=' || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '=' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') || p.polroles::text, ',' ORDER BY p.polname) FROM pg_policy AS p WHERE p.polrelid = c.oid),
  (SELECT string_agg(k.conname || '=' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint AS k WHERE k.conrelid = c.oid)),
  E'\\n' ORDER BY c.oid)) FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('public', 'braunwork_private') AND c.relkind = 'r' AND c.oid IS DISTINCT FROM to_regclass('public.project_videos')`)
const leftovers = () => value("SELECT count(*) FROM pg_class WHERE relname IN ('p3_selftest', 'p4_selftest', 'p5_selftest')")
const filmTable = () => value("SELECT to_regclass('public.project_videos') IS NOT NULL")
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
  const p5 = read(P5_FILE)
  const rollback = read(P5_ROLLBACK_FILE)
  const p4 = read(P4_FILE)
  if (p5.includes('\r') || rollback.includes('\r')) throw new Error('the P5 files must have LF line endings')
  const p4Text = crypto.createHash('md5').update(bodyOf(p4)).digest('hex')
  const p5Text = crypto.createHash('md5').update(bodyOf(p5)).digest('hex')
  check('the files: the rollback holds the P4 function text character for character; P5 holds a different text', bodyOf(rollback) !== '' && bodyOf(rollback) === bodyOf(p4) && bodyOf(p5) !== '' && p5Text !== p4Text)

  const start = value(`SELECT concat_ws('/', to_regclass('public.project_website') IS NOT NULL AND to_regclass('public.project_published') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE (id = ${lit(ADMIN)} AND role = 'admin' AND is_active) OR (id = ${lit(EDITOR)} AND role = 'staff' AND is_active)),
    pg_get_functiondef('auth.uid()'::regprocedure) LIKE '%request.jwt.claims%')`)
  if (start !== 't/2/t') throw new Error(`the container must have the project website side and the two fake staff rows (found ${start}); create a fresh one`)
  if (stampText() !== p4Text || filmTable() !== 'f') throw new Error('the container is not at the P4 state (P4 not applied, or P5 applied already?); bring it to the P4 state or create a fresh container')

  // Fake projects, photos, draft and published copy, made the way the
  // application makes them. (Throwaway container only: the website tables
  // and the project tables are emptied first.)
  const emptiedFirst = psql(`DELETE FROM public.project_published;\nDELETE FROM public.project_website;
    DO $$ BEGIN IF to_regclass('public.project_customer_links') IS NOT NULL THEN EXECUTE 'DELETE FROM public.project_customer_links'; END IF; END $$;
    DELETE FROM public.project_photos;\nDELETE FROM public.projects;\nDELETE FROM public.project_editors;`)
  if (emptiedFirst.status !== 0) throw new Error(`could not empty the project tables of the throwaway database: ${emptiedFirst.err}`)
  const make = (who, sql) => { const r = as(who, sql); if (!r.ok) throw new Error(`fixture failed: ${tell(r)}`); return r.out }
  const shop = make(ADMIN, `INSERT INTO public.projects (name, project_type, location, description, internal_notes, status)
    VALUES ('Rehearsal shop', 'commercial_installation', 'Unit 5, Rehearsal Mall', 'Internal description.', 'Staff only note.', 'completed') RETURNING id;`)
  const other = make(ADMIN, `INSERT INTO public.projects (name, project_type, internal_notes) VALUES ('Rehearsal other', 'other', '') RETURNING id;`)
  make(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(EDITOR)});`)
  const photos = Array.from({ length: 4 }, () => crypto.randomUUID())
  for (const id of photos) make(EDITOR, `INSERT INTO public.project_photos (id, project_id, width, height, bytes) VALUES (${lit(id)}, ${lit(shop)}, 1600, 1200, 245000);`)
  const [a, b, c, d] = photos

  const content = (changes = {}) => ({ title: 'A shop in the mall', description: 'A small shop.', category: 'commercial_installation', location: 'Pasig City', year: 2026,
    cover_photo_id: a, photo_ids: [a, b, c, d], ...changes })
  const journey = { plan: b, site: c, turnover: a, before: b, after: a, shown: true, notes: { plan: '', site: '', turnover: '', compare: 'From bare to finished.' } }
  const json = (x) => `${lit(typeof x === 'string' ? x : JSON.stringify(x))}::jsonb`
  const saveDraft = (who, x) => as(who, `UPDATE public.project_website SET content = ${json(x)} WHERE project_id = ${lit(shop)} RETURNING updated_by;`)
  const republish = (who, x) => as(who, `UPDATE public.project_published SET content = ${json(x)} WHERE project_id = ${lit(shop)} RETURNING slug;`)
  const draftOf = () => JSON.parse(value(`SELECT content::text FROM public.project_website WHERE project_id = ${lit(shop)}`))
  const publishedOf = () => JSON.parse(value(`SELECT content::text FROM public.project_published WHERE project_id = ${lit(shop)}`))
  const canon = (x) => JSON.stringify(x, (key, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([k1], [k2]) => (k1 < k2 ? -1 : 1))) : v))
  const same = (x, y) => canon(x) === canon(y)

  make(EDITOR, `INSERT INTO public.project_website (project_id, content) VALUES (${lit(shop)}, ${json(content({ journey }))});`)
  make(ADMIN, `INSERT INTO public.project_published (project_id, slug, content) VALUES (${lit(shop)}, 'a-shop-in-the-mall', ${json(content({ journey }))});`)

  const tables0 = tableList()
  const schema0 = schemaExport()
  const roles0 = roleFingerprint()
  const settings0 = stampSettings()
  const others0 = otherFunctions()
  const shapes0 = tableShapes()
  check('before P5: the draft check has its P4 text; no API role may call it; exactly the one draft trigger uses it; no film table',
    /^postgres\|\{postgres=X\/postgres\}\|\{"search_path=\\"\\""\}\|f\|v\|trigger\|\d+\|f\|f\|f\|project_website:project_website_stamp$/.test(settings0) && filmTable() === 'f', settings0)

  // ---- 0. Before P5 (the database as it is after P4) ----
  const someFilm = { id: crypto.randomUUID(), seconds: 64 }
  const early = saveDraft(EDITOR, content({ journey, video: someFilm }))
  check('before P5: a draft with a film is refused (23514, which the backend turns into a plain hint); the draft stays', refused(early, '23514', /website details of the project are invalid/)
    && same(draftOf(), content({ journey })), tell(early))
  const data1 = dataFingerprint(tables0)

  // ---- 1. Dry run ----
  let r = psql(dryRun(p5))
  check('P5 dry run: exit 0 (preflight, change, self-test and post-checks passed)', r.status === 0, r.err)
  check('P5 dry run: schema, every stored row, the roles and the function text unchanged; no film table; no temporary table left',
    schemaExport() === schema0 && dataFingerprint(tables0) === data1 && roleFingerprint() === roles0 && tableList().join() === tables0.join() && stampText() === p4Text
    && filmTable() === 'f' && leftovers() === '0')

  // ---- 2. Apply ----
  r = psql(p5)
  check('P5: exit 0', r.status === 0, r.err)
  const schema1 = schemaExport()
  const diff = lineDiff(schema0, schema1)
  const p4Lines = new Set(bodyOf(p4).split('\n'))
  const p5Lines = new Set(bodyOf(p5).split('\n'))
  check('P5: the function has the P5 text of the file', stampText() === p5Text)
  // The lines an export of the film table alone holds (its table, rules,
  // link, index, policies, rights, comment).
  const filmDump = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-t', 'public.project_videos', '--restrict-key=p5rehearsal'])
  const filmLines = new Set(filmDump.out.split('\n'))
  const strayAdded = diff.added.filter((l) => !p5Lines.has(l) && !filmLines.has(l))
  check(`P5: the schema lost only lines of the old function text (${diff.removed.length}) and gained only lines of the new function text or of the film table (${diff.added.length})`,
    filmDump.status === 0 && diff.removed.length > 0 && diff.removed.every((l) => p4Lines.has(l)) && strayAdded.length === 0,
    JSON.stringify({ removed: diff.removed.filter((l) => !p4Lines.has(l)), strayAdded }).slice(0, 700))
  check('P5: owner, rights and settings of the function unchanged; still used by the one draft trigger only', stampSettings() === settings0, stampSettings())
  check('P5: no function added or removed; every other function unchanged (text, owner, rights, settings)', otherFunctions() === others0)
  check('P5: every other table keeps its columns, grants, policies, row-level security, triggers and constraints; exactly one table added',
    tableShapes() === shapes0 && [...tableList()].sort().join() === [...tables0, 'public.project_videos'].sort().join(), tableList().join())
  check('P5: roles, role memberships and schema grants unchanged', roleFingerprint() === roles0)
  check('P5: every stored row of every earlier table unchanged; the film table is empty', dataFingerprint(tables0) === data1 && value('SELECT count(*) FROM public.project_videos') === '0')
  check('P5: no temporary table left', leftovers() === '0')
  r = psql(p5)
  check('P5 a second time: refused by its preflight, nothing changed', r.status !== 0 && /P5 preflight failed: public\.project_videos exists already/.test(r.err) && schemaExport() === schema1 && dataFingerprint(tables0) === data1, r.err)

  // ---- 3. The film table ----
  const table = value(`SELECT concat_ws(' # ', pg_get_userbyid(c.relowner), c.relrowsecurity, c.relforcerowsecurity,
    (SELECT string_agg(concat_ws(' ', a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, coalesce(pg_get_expr(d.adbin, d.adrelid), '-')), ', ' ORDER BY a.attnum)
       FROM pg_attribute AS a LEFT JOIN pg_attrdef AS d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conname || ' ' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname) FROM pg_constraint AS k WHERE k.conrelid = c.oid),
    (SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid)) FROM pg_index AS i WHERE i.indrelid = c.oid),
    (SELECT count(*) FROM pg_trigger AS t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal))
    FROM pg_class AS c WHERE c.oid = 'public.project_videos'::regclass`)
  check('the film table: owned by postgres, row-level security enabled and forced; the designed columns, rules, link and indexes; no trigger',
    table === ['postgres', 't', 't',
      'id uuid t -, project_id uuid t -, width integer t -, height integer t -, seconds integer t -, bytes integer t -, created_by uuid f auth.uid(), created_at timestamp with time zone t now()',
      'project_videos_pkey PRIMARY KEY (id) | project_videos_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE RESTRICT | project_videos_size_check CHECK ((((width >= 1) AND (width <= 4000)) AND ((height >= 1) AND (height <= 4000)) AND ((seconds >= 1) AND (seconds <= 600)) AND ((bytes >= 1) AND (bytes <= 41943040))))',
      'CREATE INDEX project_videos_project_idx ON public.project_videos USING btree (project_id, created_at) | CREATE UNIQUE INDEX project_videos_pkey ON public.project_videos USING btree (id)',
      '0'].join(' # '), table)
  const policies = value(`SELECT string_agg(concat_ws(':', p.polname, p.polcmd, p.polpermissive, (SELECT string_agg(rolname, ',') FROM pg_roles WHERE oid = ANY (p.polroles)),
    EXISTS (SELECT 1 FROM pg_policy AS ph WHERE ph.polrelid = 'public.project_photos'::regclass AND ph.polcmd = p.polcmd
      AND pg_get_expr(ph.polqual, ph.polrelid) IS NOT DISTINCT FROM pg_get_expr(p.polqual, p.polrelid)
      AND pg_get_expr(ph.polwithcheck, ph.polrelid) IS NOT DISTINCT FROM pg_get_expr(p.polwithcheck, p.polrelid))), ' | ' ORDER BY p.polname)
    FROM pg_policy AS p WHERE p.polrelid = 'public.project_videos'::regclass`)
  check('the film table: two policies for authenticated, each with the very rule of its counterpart on the photo list',
    policies === 'Active staff can view project films:r:t:authenticated:t | Project managers can add project films:a:t:authenticated:t', policies)
  const rights = value(`SELECT string_agg(r.rolname || '=' || concat_ws(';',
      (SELECT string_agg(x, ',' ORDER BY x) FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS x WHERE has_table_privilege(r.oid, 'public.project_videos', x)),
      (SELECT string_agg(a.attname || ':' || concat_ws('', CASE WHEN has_column_privilege(r.oid, a.attrelid, a.attnum, 'SELECT') THEN 's' END,
         CASE WHEN has_column_privilege(r.oid, a.attrelid, a.attnum, 'INSERT') THEN 'i' END, CASE WHEN has_column_privilege(r.oid, a.attrelid, a.attnum, 'UPDATE') THEN 'u' END), ',' ORDER BY a.attnum)
         FROM pg_attribute AS a WHERE a.attrelid = 'public.project_videos'::regclass AND a.attnum > 0 AND NOT a.attisdropped)), ' | ' ORDER BY r.rolname)
    FROM pg_roles AS r WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'braunwork_function_owner')`)
  check('the film table: anon, service_role and braunwork_function_owner have no right at all; authenticated reads every column and adds only the six',
    rights === ['anon=id:,project_id:,width:,height:,seconds:,bytes:,created_by:,created_at:', 'authenticated=SELECT;id:si,project_id:si,width:si,height:si,seconds:si,bytes:si,created_by:s,created_at:s',
      'braunwork_function_owner=id:,project_id:,width:,height:,seconds:,bytes:,created_by:,created_at:', 'service_role=id:,project_id:,width:,height:,seconds:,bytes:,created_by:,created_at:'].join(' | '), rights)

  // Who may record a film (the backend records one after it has cleaned
  // and stored the file).
  const films = { short: crypto.randomUUID(), main: crypto.randomUUID(), longest: crypto.randomUUID(), foreign: crypto.randomUUID() }
  const addFilm = (who, id, project, seconds, extra = '') => as(who, `INSERT INTO public.project_videos (id, project_id, width, height, seconds, bytes${extra ? ', created_by' : ''})
    VALUES (${lit(id)}, ${lit(project)}, 1600, 900, ${seconds}, 3800000${extra ? `, ${lit(extra)}` : ''}) RETURNING created_by;`)
  const byEditor = addFilm(EDITOR, films.main, shop, 64)
  const byAdmin = addFilm(ADMIN, films.foreign, other, 64)
  check('a project editor and an administrator record films; created_by is the caller', byEditor.ok && byEditor.out === EDITOR && byAdmin.ok && byAdmin.out === ADMIN, `${tell(byEditor)} ${tell(byAdmin)}`)
  check('the film lengths 1 and 600 seconds are recorded', addFilm(ADMIN, films.short, shop, 1).ok && addFilm(ADMIN, films.longest, shop, 600).ok)
  const wrongRows = {
    'a length of 0': addFilm(ADMIN, crypto.randomUUID(), shop, 0), 'a length of 601': addFilm(ADMIN, crypto.randomUUID(), shop, 601),
    'a width of 0': as(ADMIN, `INSERT INTO public.project_videos (id, project_id, width, height, seconds, bytes) VALUES (gen_random_uuid(), ${lit(shop)}, 0, 900, 30, 1000);`),
    'a height of 4001': as(ADMIN, `INSERT INTO public.project_videos (id, project_id, width, height, seconds, bytes) VALUES (gen_random_uuid(), ${lit(shop)}, 1600, 4001, 30, 1000);`),
    'a file one byte above 40 MB': as(ADMIN, `INSERT INTO public.project_videos (id, project_id, width, height, seconds, bytes) VALUES (gen_random_uuid(), ${lit(shop)}, 1600, 900, 30, 41943041);`),
  }
  check('the size check refuses each wrong film row (23514)', Object.values(wrongRows).every((x) => refused(x, '23514', /project_videos_size_check/)),
    Object.entries(wrongRows).map(([label, x]) => `${label}: ${tell(x)}`).join(' ; '))
  check('a film of a project that does not exist is refused by the link (23503)', refused(addFilm(ADMIN, crypto.randomUUID(), crypto.randomUUID(), 30), '23503'))
  check('the same film id twice is refused (23505)', refused(addFilm(ADMIN, films.main, shop, 64), '23505'))
  check('created_by cannot be chosen by the caller (42501, no right on that column)', refused(addFilm(ADMIN, crypto.randomUUID(), shop, 30, EDITOR), '42501', /permission denied/))
  check('a film row cannot be changed or removed through the API, not even by an administrator (42501)',
    refused(as(ADMIN, `UPDATE public.project_videos SET seconds = 65 WHERE id = ${lit(films.main)};`), '42501', /permission denied for table project_videos/)
    && refused(as(ADMIN, `DELETE FROM public.project_videos WHERE id = ${lit(films.main)};`), '42501', /permission denied for table project_videos/)
    && refused(as(EDITOR, `DELETE FROM public.project_videos WHERE id = ${lit(films.main)};`), '42501', /permission denied for table project_videos/))
  // The same staff member without project access.
  psql(`DELETE FROM public.project_editors WHERE staff_id = ${lit(EDITOR)};`)
  const plain = addFilm(EDITOR, crypto.randomUUID(), shop, 30)
  const plainRead = as(EDITOR, 'SELECT count(*) FROM public.project_videos;')
  check('a staff member without project access sees the films but cannot record one (row-level security)', refused(plain, '42501', /row-level security policy for table "project_videos"/)
    && plainRead.ok && plainRead.out === '4', `${tell(plain)} ${tell(plainRead)}`)
  make(ADMIN, `INSERT INTO public.project_editors (staff_id) VALUES (${lit(EDITOR)});`)
  const stranger = crypto.randomUUID()
  const strangerRead = as(stranger, 'SELECT count(*) FROM public.project_videos;')
  check('a signed-in account that is not staff sees no film and cannot record one', strangerRead.ok && strangerRead.out === '0' && refused(addFilm(stranger, crypto.randomUUID(), shop, 30), '42501'), tell(strangerRead))
  check('without a sign-in (anon) and with the service key the film table is closed (42501)',
    ['anon', 'service_role'].every((who) => refused(as(who, 'SELECT count(*) FROM public.project_videos;'), '42501', /permission denied for table project_videos/)))
  check('the film table is in no Realtime publication', value("SELECT count(*) FROM pg_publication_tables WHERE schemaname = 'public' AND tablename = 'project_videos'") === '0')
  const removeProject = psql(`BEGIN;\nDELETE FROM public.projects WHERE id = ${lit(other)};\nROLLBACK;`)
  check('a project with a recorded film (and nothing else) cannot be removed even by the database owner (the link refuses: ON DELETE RESTRICT)', removeProject.status !== 0 && /project_videos_project_id_fkey/.test(removeProject.err), removeProject.err)

  // ---- 4. What can be saved ----
  check('the stored draft and published copy (with a journey, no film) are still valid: saving and publishing them again works',
    saveDraft(EDITOR, content({ journey })).ok && republish(ADMIN, content({ journey })).ok && same(draftOf(), content({ journey })) && same(publishedOf(), content({ journey })))
  const good = {
    'the film of the project, its length': { id: films.main, seconds: 64 },
    'a film of 1 second': { id: films.short, seconds: 1 },
    'a film of 600 seconds': { id: films.longest, seconds: 600 },
  }
  const goodAnswers = Object.entries(good).flatMap(([label, video]) => [false, true].map((withJourney) => {
    const x = content({ ...(withJourney ? { journey } : {}), video })
    const answer = saveDraft(EDITOR, x)
    return [`${label}${withJourney ? ', with the Build Journey' : ''}`, answer, answer.ok && same(draftOf(), x)]
  }))
  check(`rules: ${goodAnswers.length} drafts with a film are accepted and stored exactly as sent (by a project editor)`, goodAnswers.every(([, answer, stored]) => answer.ok && answer.out === EDITOR && stored),
    goodAnswers.filter(([, answer, stored]) => !answer.ok || !stored).map(([label, answer]) => `${label}: ${tell(answer)}`).join(' ; '))
  const kept = content({ journey, video: good['the film of the project, its length'] })
  saveDraft(EDITOR, kept)

  // Every film id x every length: the database accepts exactly what the
  // shared rules accept AND names a film of this project with its stored
  // length. A statement tries them (each in its own sub-transaction) and
  // reports a string of 1 (accepted) and 0 (refused).
  const stored = { [films.short]: 1, [films.main]: 64, [films.longest]: 600 }
  const ids = [films.main, films.short, films.longest, films.foreign, crypto.randomUUID(), films.main.toUpperCase(), 'film.mp4', '', 5, null, true, [films.main], { id: films.main }]
  const lengths = [1, 64, 600, 0, 601, -64, 65, 64.5, 599.9, 1e3, '64', '', null, false, [64], { s: 64 }]
  const shapes = []
  for (const id of ids) for (const seconds of lengths) shapes.push({ id, seconds })
  const extra = [{ id: films.main }, { seconds: 64 }, {}, { id: films.main, seconds: 64, title: 'x' }, { id: films.main, seconds: 64, poster: films.main }, { ID: films.main, seconds: 64 }]
  const videos = [...shapes, ...extra, null, [], [films.main, 64], films.main, 64, true]
  const rulesAccept = (video) => { const sent = content({ journey, video }); const { value: v, errors } = validateProjectWebsite(sent); return Object.keys(errors).length === 0 && same(v, sent) }
  const expectedOf = (video) => rulesAccept(video) && Object.hasOwn(stored, video.id) && stored[video.id] === video.seconds
  const expected = videos.map((video) => (expectedOf(video) ? '1' : '0')).join('')
  const tried = as(EDITOR, `DO $try$
    DECLARE f jsonb; verdicts text := ''; base jsonb := ${json(content({ journey }))};
    BEGIN
      FOR f IN SELECT x FROM jsonb_array_elements(${json(videos)}) WITH ORDINALITY AS v(x, i) ORDER BY i LOOP
        BEGIN
          UPDATE public.project_website SET content = base || jsonb_build_object('video', f) WHERE project_id = ${lit(shop)};
          verdicts := verdicts || '1';
        EXCEPTION WHEN check_violation THEN verdicts := verdicts || '0';
        END;
      END LOOP;
      UPDATE public.project_website SET content = ${json(kept)} WHERE project_id = ${lit(shop)};
      RAISE NOTICE 'verdicts=%', verdicts;
    END $try$;`)
  const verdicts = /verdicts=([01]+)/.exec(tried.notices ?? '')?.[1] ?? ''
  const accepted = [...expected].filter((x) => x === '1').length
  const firstDifference = [...verdicts].findIndex((x, i) => x !== expected[i])
  check(`rules: all ${videos.length} films (${ids.length} ids x ${lengths.length} lengths, ${extra.length} other shapes, 6 things that are no film): the database accepts exactly the ${accepted} that the shared rules accept and that name a film of this project with its stored length`,
    tried.ok && verdicts === expected && accepted === 3, tried.ok ? `first difference at ${firstDifference}: ${JSON.stringify(videos[firstDifference])}` : tell(tried))
  const rulesOnly = videos.filter((video) => rulesAccept(video) && !expectedOf(video))
  check(`rules: ${rulesOnly.length} well-formed films are refused only because the database knows the project's films (another project's film, an unknown id, another length)`,
    rulesOnly.length > 0 && rulesOnly.every((video) => !Object.hasOwn(stored, video.id) || stored[video.id] !== video.seconds), JSON.stringify(rulesOnly).slice(0, 300))
  const fields = {
    'a tenth field next to the film and the journey': { ...kept, internal_notes: 'x' },
    'a field missing next to the film': (() => { const x = { ...kept }; delete x.location; return x })(),
  }
  check('rules: the earlier rules still hold with a film', Object.values(fields).every((x) => refused(saveDraft(ADMIN, x), '23514')))
  check('rules: nothing was saved by the refused attempts', same(draftOf(), kept))

  // ---- 5. Publishing ----
  check('the published copy did not change while the draft got its film', same(publishedOf(), content({ journey })))
  check('administrator: the draft with another film or without its film is not the saved draft and cannot be published (BWPDR)',
    refused(republish(ADMIN, { ...kept, video: good['a film of 1 second'] }), 'BWPDR') && refused(republish(ADMIN, content({ journey })), 'BWPDR') && same(publishedOf(), content({ journey })))
  check('project editor: cannot publish the film (the published copy stays)', republish(EDITOR, kept).out === '' && same(publishedOf(), content({ journey })))
  const live = republish(ADMIN, kept)
  check('administrator: publishes the saved draft with its film; the published copy holds the seven fields, the journey and the film, nothing else',
    live.ok && live.out === 'a-shop-in-the-mall' && same(publishedOf(), kept)
    && Object.keys(publishedOf()).sort().join() === 'category,cover_photo_id,description,journey,location,photo_ids,title,video,year', tell(live))
  const publicRead = as('service_role', "SELECT concat_ws('|', slug, content #>> '{video,id}', content #>> '{video,seconds}', published_at IS NOT NULL) FROM public.project_published;")
  check('the service key (the public website, through the backend): reads the film with the published copy, and still not the film table, drafts or projects',
    publicRead.ok && publicRead.out === `a-shop-in-the-mall|${films.main}|64|t`
    && ['project_videos', 'project_website', 'projects', 'project_photos'].every((t) => refused(as('service_role', `SELECT count(*) FROM public.${t};`), '42501', /permission denied/)), tell(publicRead))
  const firstPublish = as(ADMIN, `INSERT INTO public.project_published (project_id, slug, content) VALUES (${lit(other)}, 'rehearsal-other', ${json(content({ video: { id: films.foreign, seconds: 64 } }))});`)
  check('a first publish of another project with a film that is not its saved draft is refused (BWPDR)', refused(firstPublish, 'BWPDR'), tell(firstPublish))
  check('the draft check still cannot be called by hand through the API', ['anon', 'service_role', ADMIN].every((who) => refused(as(who, 'SELECT braunwork_private.project_website_stamp();'), '42501')))
  check('the schema did not change while films were recorded, saved and published', schemaExport() === schema1)

  // ---- 6. Rollback ----
  const tables1 = tableList()
  const withFilm = dataFingerprint(tables1)
  r = psql(dryRun(rollback))
  const refusedDry = r.status !== 0 && /P5 rollback refused: films have been uploaded/.test(r.err)
  r = psql(rollback)
  check('rollback while films are recorded and stored: refused (also as a dry run); schema and every row unchanged', refusedDry && r.status !== 0 && /P5 rollback refused: films have been uploaded/.test(r.err)
    && schemaExport() === schema1 && dataFingerprint(tables1) === withFilm && stampText() === p5Text, r.err)
  // Taken off the website the ordinary way; the film rows stay (nobody can
  // remove one through the API). Only here, in a throwaway container, does
  // the database owner remove them, to reach the rollback's second rule.
  const withoutFilm = content({ journey })
  const off = saveDraft(EDITOR, withoutFilm).ok && republish(ADMIN, withoutFilm).ok
  check('the film is taken off the website the ordinary way (save without it, publish); the film rows stay', off && same(draftOf(), withoutFilm) && same(publishedOf(), withoutFilm)
    && value('SELECT count(*) FROM public.project_videos') === '4')
  r = psql(rollback)
  check('rollback while film rows are still recorded: refused', r.status !== 0 && /P5 rollback refused: films have been uploaded/.test(r.err) && stampText() === p5Text, r.err)
  saveDraft(EDITOR, kept)
  psql('DELETE FROM public.project_videos WHERE id NOT IN (SELECT (content #>> \'{video,id}\')::uuid FROM public.project_website WHERE content ? \'video\');')
  r = psql(rollback)
  check('rollback while a draft still has a film (and so its film row): refused', r.status !== 0 && /P5 rollback refused: (films have been uploaded|a stored draft or published copy has a film)/.test(r.err) && stampText() === p5Text, r.err)
  saveDraft(EDITOR, withoutFilm)
  psql('DELETE FROM public.project_videos;')
  const dataBeforeRollback = dataFingerprint(tables0)
  r = psql(dryRun(rollback))
  check('rollback dry run: exit 0, nothing changed', r.status === 0 && schemaExport() === schema1 && dataFingerprint(tables0) === dataBeforeRollback && stampText() === p5Text && filmTable() === 't', r.err)
  r = psql(rollback)
  check('rollback: exit 0', r.status === 0, r.err)
  check('rollback: the schema equals the schema before P5, byte for byte; the function has its P4 text, owner, rights and settings; the film table is gone',
    schemaExport() === schema0 && stampText() === p4Text && stampSettings() === settings0 && filmTable() === 'f')
  check('rollback: roles, every other function, every table and every stored row unchanged', roleFingerprint() === roles0 && otherFunctions() === others0 && tableShapes() === shapes0
    && tableList().join() === tables0.join() && dataFingerprint(tables0) === dataBeforeRollback)
  r = psql(rollback)
  check('rollback a second time: refused by its preflight', r.status !== 0 && /P5 rollback refused: P5 is not applied here/.test(r.err), r.err)
  check('after the rollback the database is at P4 again: a draft with a film is refused (23514), the draft with its journey is saved as before',
    refused(saveDraft(EDITOR, kept), '23514') && saveDraft(EDITOR, withoutFilm).ok && same(draftOf(), withoutFilm))

  // ---- 7. P5 again, and back ----
  r = psql(p5)
  check('P5 again after the rollback: exit 0; the schema equals the schema after the first P5', r.status === 0 && schemaExport() === schema1 && stampText() === p5Text, r.err)
  r = psql(rollback)
  check('left for the runner rehearsal: P5 rolled back, one published project without a film', r.status === 0 && schemaExport() === schema0
    && value(`SELECT concat_ws('/', (SELECT count(*) FROM public.project_website), (SELECT count(*) FROM public.project_published),
      (SELECT count(*) FROM public.project_website WHERE content ? 'video') + (SELECT count(*) FROM public.project_published WHERE content ? 'video'))`) === '1/1/0', r.err)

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
console.log(`\n${results.length - failed.length}/${results.length} passed${summary ? `; schema before P5 ${summary.schemaBefore.slice(0, 12)}, after P5 ${summary.schemaAfter.slice(0, 12)}; ${summary.removed} line(s) gone, ${summary.added} new` : ''}`)
process.exitCode = failed.length ? 1 : 0
