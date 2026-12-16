// Proves, in a THROWAWAY container, that the check the shared-database
// runner puts inside the Customers transaction (tools/shared-db/apply.mjs,
// composeCustomers; tools/shared-db/sql/customers_gate.sql) refuses every
// kind of mismatch BEFORE the COMMIT, and that nothing is kept.
//
//   node tools/customers-sql/gate-check-c1.mjs
//
// Needs the running container bw-rehearsal-db in the state of the shared
// database after W3 (its schema export must equal LOCAL_EXPECTED.afterW3;
// nothing of Customers). It refuses any other container and never opens a
// network connection: every statement goes through
// `docker exec bw-rehearsal-db psql`. Fake data only. Never the local
// Supabase stack, never the shared database.
//
// How: the runner's own apply script (the pinned file, unchanged, with the
// check added) is taken as it is, and ONE deliberate mismatch is inserted
// right before the check, inside the same transaction. For each case:
//   - psql must stop with exactly one error, the check's own ("C1 pre-commit
//     check failed: ..."), so the mismatch itself was accepted by the
//     database and only the check refused it;
//   - the keys the check names must be exactly the expected ones;
//   - there is no COMMIT, and afterwards Customers is not there and the
//     schema and roles exports are byte-identical to the start.
// A control run (the unchanged script, as a dry run) must pass the check.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CUSTOMER_COMPOSE_MARKS, CUSTOMER_GATE_ERROR, CUSTOMER_GATE_NOTICE, CUSTOMERS_COMPOSED, LOCAL_EXPECTED, composeCustomers } from '../shared-db/apply.mjs'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')

function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true })
  return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
// Like the runner: no -q, so the command tags (COMMIT / ROLLBACK) are visible.
const run = (sql) => docker(['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1'], sql)
const value = (sql) => {
  const r = docker(['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], sql)
  if (r.status !== 0) throw new Error(r.err.trim())
  return r.out.trim()
}
// The same exports, with the same options, as the runner's exportE.
const exportsNow = () => {
  const schema = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=w1dryrun'])
  const roles = docker(['exec', CONTAINER, 'pg_dumpall', '-U', 'postgres', '--roles-only', '--no-role-passwords', '--restrict-key=w1dryrun'])
  if (schema.status !== 0 || roles.status !== 0) throw new Error(`export failed: ${schema.err}${roles.err}`)
  return { schema: sha256(schema.out), roles: sha256(roles.out) }
}
const errorsOf = (stderr) => stderr.split(/\r?\n/).filter((l) => /\bERROR:/.test(l)).map((l) => l.replace(/^.*?ERROR:\s+/, ''))
const lastTag = (stdout) => stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1) ?? null
// The keys the check names: every problem starts with its key.
const keysNamed = (message) => [...new Set(message.slice(message.indexOf(CUSTOMER_GATE_ERROR) + CUSTOMER_GATE_ERROR.length)
  .split('; ').map((p) => /^\s*(c_\w+)/.exec(p)?.[1] ?? `?${p.trim().slice(0, 40)}`))].sort()

const STAMP = 'braunwork_private.customers_stamp()'
const CREATE = 'public.customers_create(text, text, text, text, jsonb, uuid)'
const LOG = 'braunwork_private.customers_log_inquiry_link()'
const VIEW = '"Customer managers can view customers"'
// One case per kind of expectation. `keys` is what the check must name,
// exactly. Some mismatches are seen by two checks, which is correct: an
// extra column also appears in the column-rights list, a dropped trigger
// also changes the built structure, a new inquiry column also changes every
// inquiry row's fingerprint.
export const CASES = [
  // Tables, columns, constraints.
  ['an extra column on customers', 'ALTER TABLE public.customers ADD COLUMN gate_extra text;', ['c_grants', 'c_structure']],
  ['a CHECK constraint dropped', 'ALTER TABLE public.customers DROP CONSTRAINT customers_notes_check;', ['c_structure']],
  ['the inquiry link deletes inquiries with their customer (ON DELETE CASCADE)', `ALTER TABLE public.inquiries DROP CONSTRAINT inquiries_customer_id_fkey;
ALTER TABLE public.inquiries ADD CONSTRAINT inquiries_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers (id) ON DELETE CASCADE;`, ['c_inquiry_column', 'c_structure']],
  // Row-level security.
  ['RLS switched off on customers', 'ALTER TABLE public.customers DISABLE ROW LEVEL SECURITY;', ['c_tables']],
  ['forced RLS removed from customers', 'ALTER TABLE public.customers NO FORCE ROW LEVEL SECURITY;', ['c_tables']],
  ['forced RLS added to the history table', 'ALTER TABLE public.customer_activity FORCE ROW LEVEL SECURITY;', ['c_tables']],
  // Policies.
  ['a policy also for visitors (anon)', `ALTER POLICY ${VIEW} ON public.customers TO authenticated, anon;`, ['c_policies']],
  ['an extra policy', 'CREATE POLICY gate_extra ON public.customers FOR SELECT TO authenticated USING (true);', ['c_policies', 'c_structure']],
  ['a policy that lets every signed-in person read', `ALTER POLICY ${VIEW} ON public.customers USING (true);`, ['c_structure']],
  // Table and column rights.
  ['visitors (anon) may read customers', 'GRANT SELECT ON public.customers TO anon;', ['c_acl', 'c_grants']],
  ['the API login role may read customers', 'GRANT SELECT ON public.customers TO authenticator;', ['c_acl']],
  ['signed-in people may write the history', 'GRANT INSERT ON public.customer_activity TO authenticated;', ['c_acl', 'c_grants']],
  ['visitors may read inquiries.customer_id', 'GRANT SELECT (customer_id) ON public.inquiries TO anon;', ['c_acl', 'c_inquiry_column_rights']],
  ['everyone (PUBLIC) may read contacts', 'GRANT SELECT ON public.customer_contacts TO PUBLIC;', ['c_acl', 'c_grants', 'c_public_grants']],
  // Functions and who may run them.
  ['a trigger function runs as its owner (SECURITY DEFINER)', `ALTER FUNCTION ${STAMP} SECURITY DEFINER;`, ['c_functions']],
  ['a function loses its empty search_path', `ALTER FUNCTION ${STAMP} RESET search_path;`, ['c_functions']],
  ['a function body replaced', `DO $gate$ BEGIN
  EXECUTE regexp_replace(pg_get_functiondef('${STAMP}'::regprocedure), '\\mBEGIN\\M', E'BEGIN\\n  PERFORM 1;');
END $gate$;`, ['c_structure']],
  ['visitors may run customers_create', `GRANT EXECUTE ON FUNCTION ${CREATE} TO anon;`, ['c_acl', 'c_functions']],
  ['signed-in people may run a history function', `GRANT EXECUTE ON FUNCTION ${LOG} TO authenticated;`, ['c_acl', 'c_functions']],
  ['the API login role may run customers_create', `GRANT EXECUTE ON FUNCTION ${CREATE} TO authenticator;`, ['c_acl']],
  ['an extra customers_* function', "CREATE FUNCTION braunwork_private.customers_gate_extra() RETURNS int LANGUAGE sql SET search_path = '' AS 'SELECT 1';", ['c_acl', 'c_functions', 'c_structure']],
  // Triggers.
  ['a trigger dropped', 'DROP TRIGGER customers_stamp ON public.customers;', ['c_structure', 'c_triggers']],
  ['a trigger switched off', 'ALTER TABLE public.customers DISABLE TRIGGER customers_stamp;', ['c_triggers']],
  // Realtime and data.
  ['customers published to a publication (Realtime)', 'CREATE PUBLICATION bw_gate_test FOR TABLE public.customers;', ['c_realtime', 'c_schemas']],
  ['a customer row exists at the COMMIT', `SELECT set_config('request.jwt.claims', '{"sub":"${ADMIN}","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT public.customers_create('Fake gate customer', NULL, NULL, NULL, '[]'::jsonb, NULL) IS NOT NULL;
RESET ROLE;`, ['c_rows']],
  // Everything that must stay as it was.
  ['a right on an existing table (projects) for visitors', 'GRANT SELECT ON public.projects TO anon;', ['c_other_tables']],
  ['an existing function changed', "ALTER FUNCTION braunwork_private.projects_photo_stamp() SET work_mem = '64kB';", ['c_other_functions']],
  ['a second new column on inquiries', 'ALTER TABLE public.inquiries ADD COLUMN gate_extra text;', ['c_inquiries', 'c_inquiry_rows']],
  ['a third new trigger on inquiries', `CREATE TRIGGER gate_extra AFTER UPDATE ON public.inquiries FOR EACH ROW EXECUTE FUNCTION ${STAMP};`, ['c_inquiries', 'c_inquiry_triggers']],
  ['a stored inquiry changed', "UPDATE public.inquiries SET subject = subject || ' (changed)' WHERE id = (SELECT id FROM public.inquiries ORDER BY created_at, id LIMIT 1);", ['c_inquiry_rows']],
  ['a customer column on projects', 'ALTER TABLE public.projects ADD COLUMN customer_ref uuid;', ['c_elsewhere', 'c_other_tables']],
  ['signed-in people can no longer read staff profiles', 'REVOKE SELECT ON public.staff_profiles FROM authenticated;', ['c_other_tables', 'c_prereqs']],
  ['a new role', 'CREATE ROLE bw_gate_test NOLOGIN;', ['c_roles']],
  ['a new role membership', 'GRANT service_role TO authenticated;', ['c_roles']],
  ['visitors may create objects in schema public', 'GRANT CREATE ON SCHEMA public TO anon;', ['c_schemas']],
  ['new default rights for future tables', 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT ON TABLES TO anon;', ['c_schemas']],
]

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks?.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const start = exportsNow()
  if (start.schema !== LOCAL_EXPECTED.afterW3 || value("SELECT to_regclass('public.customers') IS NULL") !== 't') {
    throw new Error(`the container must be exactly at the W3 state without Customers (schema ${start.schema.slice(0, 16)}…)`)
  }
  const inquiries = value('SELECT count(*) FROM public.inquiries')
  const apply = composeCustomers('apply').toString('utf8')
  const dry = composeCustomers('dry').toString('utf8')
  if (sha256(apply) !== CUSTOMERS_COMPOSED.apply || sha256(dry) !== CUSTOMERS_COMPOSED.dry) throw new Error('the composed scripts are not the pinned ones')
  console.log(`Composed scripts (pinned): apply ${CUSTOMERS_COMPOSED.apply.slice(0, 16)}…, dry ${CUSTOMERS_COMPOSED.dry.slice(0, 16)}…`)
  console.log(`Start: schema ${start.schema.slice(0, 16)}… (= after W3), roles ${start.roles.slice(0, 16)}…, ${inquiries} fake inquiries`)
  const lines = apply.split('\n')
  const at = lines.indexOf(CUSTOMER_COMPOSE_MARKS.gate)
  if (at < 0 || lines.indexOf(CUSTOMER_COMPOSE_MARKS.gate, at + 1) >= 0) throw new Error('the check mark is not there exactly once')

  const results = []
  const unchanged = () => {
    const now = exportsNow()
    const gone = value("SELECT to_regclass('public.customers') IS NULL") === 't'
    return { ok: gone && now.schema === start.schema && now.roles === start.roles, detail: `customers gone ${gone}, schema ${now.schema === start.schema ? 'same' : 'CHANGED'}, roles ${now.roles === start.roles ? 'same' : 'CHANGED'}` }
  }
  // Control: the unchanged script passes the check (dry run: ROLLBACK).
  {
    const r = run(dry)
    const errors = errorsOf(r.err)
    const after = unchanged()
    const ok = r.status === 0 && errors.length === 0 && r.err.includes(`NOTICE:  ${CUSTOMER_GATE_NOTICE}`) && lastTag(r.out) === 'ROLLBACK' && after.ok
    results.push({ name: 'control: the unchanged script (dry run)', ok, detail: `exit ${r.status}, last ${lastTag(r.out)}, ${errors.length} error(s), ${after.detail}` })
  }
  for (const [label, sql, keys] of CASES) {
    const script = [...lines.slice(0, at), `-- ==== mismatch for the rehearsal: ${label} ====`, sql, ...lines.slice(at)].join('\n')
    const r = run(script)
    const errors = errorsOf(r.err)
    const only = errors.length === 1 && errors[0].startsWith(CUSTOMER_GATE_ERROR)
    const named = only ? keysNamed(errors[0]) : []
    const committed = /^\s*COMMIT\s*$/m.test(r.out)
    const after = unchanged()
    const ok = r.status !== 0 && only && JSON.stringify(named) === JSON.stringify([...keys].sort()) && !committed && after.ok
    results.push({ name: label, ok, detail: `exit ${r.status}; ${only ? `refused, naming ${named.join(', ')}` : `errors: ${errors.join(' | ').slice(0, 400) || 'none'}`}`
      + `${JSON.stringify(named) === JSON.stringify([...keys].sort()) ? '' : ` (expected ${[...keys].sort().join(', ')})`}; COMMIT ${committed ? 'SEEN' : 'not reached'}; ${after.detail}` })
  }
  const end = exportsNow()
  const endInquiries = value('SELECT count(*) FROM public.inquiries')
  results.push({ name: 'afterwards: exactly the start state, every case undone by the database', ok: end.schema === start.schema && end.roles === start.roles && endInquiries === inquiries,
    detail: `schema ${end.schema.slice(0, 16)}…, roles ${end.roles.slice(0, 16)}…, ${endInquiries} inquiries` })

  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` — ${r.detail}` : ''}`)
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed} of ${results.length} as expected${failed ? `; ${failed} NOT` : ''}.`)
  process.exitCode = failed ? 1 : 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
