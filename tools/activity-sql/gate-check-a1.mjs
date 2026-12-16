// Proves, in a THROWAWAY container, that the check the shared-database
// runner puts inside the A1 transaction (tools/shared-db/apply.mjs,
// composeActivity; tools/shared-db/sql/activity_gate.sql) refuses every
// kind of mismatch BEFORE the COMMIT, and that nothing is kept.
//
//   node tools/activity-sql/gate-check-a1.mjs
//
// Needs the running container bw-rehearsal-db in the state of the shared
// database after Customers (its schema export must equal
// LOCAL_EXPECTED.afterCustomers; nothing of A1). It refuses any other
// container and never opens a network connection: every statement goes
// through `docker exec bw-rehearsal-db psql`. Fake data only. Never the
// local Supabase stack, never the shared database.
//
// How (as tools/customers-sql/gate-check-c1.mjs): the runner's own apply
// script (the pinned file, unchanged, with the check added) is taken as it
// is, and ONE deliberate mismatch is inserted right before the check,
// inside the same transaction. For each case:
//   - psql must stop with exactly one error, the check's own ("A1 pre-commit
//     check failed: ..."), so the mismatch itself was accepted by the
//     database and only the check refused it;
//   - the keys the check names must be exactly the expected ones;
//   - there is no COMMIT, and afterwards A1 is not there and the schema and
//     roles exports are byte-identical to the start.
// A control run (the unchanged script, as a dry run) must pass the check.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ACTIVITY_COMPOSED, ACTIVITY_GATE_ERROR, ACTIVITY_GATE_NOTICE, CUSTOMER_COMPOSE_MARKS, LOCAL_EXPECTED, composeActivity } from '../shared-db/apply.mjs'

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
const keysNamed = (message) => [...new Set(message.slice(message.indexOf(ACTIVITY_GATE_ERROR) + ACTIVITY_GATE_ERROR.length)
  .split('; ').map((p) => /^\s*(a_\w+)/.exec(p)?.[1] ?? `?${p.trim().slice(0, 40)}`))].sort()

const LIST = 'public.activity_list(text, integer, integer)'
const ADD = 'braunwork_private.activity_add(text, text, text, text, jsonb)'
const ACTOR = 'braunwork_private.activity_actor()'
const GUARD = 'braunwork_private.activity_log_guard()'
// One case per kind of expectation. `keys` is what the check must name,
// exactly. Some mismatches are seen by two or three checks, which is
// correct: a dropped trigger also changes the built structure and the
// table's trigger list, a right also appears in the rights list.
export const CASES = [
  // The table, its columns and rules.
  ['an extra column on the history', 'ALTER TABLE public.activity_log ADD COLUMN gate_extra text;', ['a_structure']],
  ['the rule that keeps project names out dropped', 'ALTER TABLE public.activity_log DROP CONSTRAINT activity_log_project_name_check;', ['a_checks', 'a_structure']],
  // Row-level security.
  ['RLS switched off on the history', 'ALTER TABLE public.activity_log DISABLE ROW LEVEL SECURITY;', ['a_tables']],
  ['forced RLS added to the history', 'ALTER TABLE public.activity_log FORCE ROW LEVEL SECURITY;', ['a_tables']],
  ['a policy on the history', 'CREATE POLICY gate_extra ON public.activity_log FOR SELECT TO authenticated USING (true);', ['a_policies', 'a_structure']],
  // Rights on the table and its number sequence.
  ['visitors (anon) may read the history', 'GRANT SELECT ON public.activity_log TO anon;', ['a_acl', 'a_grants']],
  ['the API login role may read the history', 'GRANT SELECT ON public.activity_log TO authenticator;', ['a_acl']],
  ['signed-in people may write one column', 'GRANT INSERT (action) ON public.activity_log TO authenticated;', ['a_acl', 'a_grants']],
  ['the server key may use the number sequence', 'GRANT USAGE ON SEQUENCE public.activity_log_id_seq TO service_role;', ['a_acl', 'a_grants']],
  ['everyone (PUBLIC) may read the history', 'GRANT SELECT ON public.activity_log TO PUBLIC;', ['a_acl', 'a_grants', 'a_public_grants']],
  // Functions and who may run them.
  ['the read function runs with the caller\'s rights', `ALTER FUNCTION ${LIST} SECURITY INVOKER;`, ['a_functions']],
  ['the guard runs as its owner (SECURITY DEFINER)', `ALTER FUNCTION ${GUARD} SECURITY DEFINER;`, ['a_functions']],
  ['the writer loses its empty search_path', `ALTER FUNCTION ${ADD} RESET search_path;`, ['a_functions']],
  ['a function body replaced', `DO $gate$ BEGIN
  EXECUTE regexp_replace(pg_get_functiondef('${ACTOR}'::regprocedure), '\\mBEGIN\\M', E'BEGIN\\n  PERFORM 1;');
END $gate$;`, ['a_structure']],
  ['visitors may run the read function', `GRANT EXECUTE ON FUNCTION ${LIST} TO anon;`, ['a_acl', 'a_functions']],
  ['signed-in people may run the writer', `GRANT EXECUTE ON FUNCTION ${ADD} TO authenticated;`, ['a_acl', 'a_functions']],
  ['the API login role may run the read function', `GRANT EXECUTE ON FUNCTION ${LIST} TO authenticator;`, ['a_acl']],
  ['signed-in people may no longer run the read function', `REVOKE EXECUTE ON FUNCTION ${LIST} FROM authenticated;`, ['a_acl', 'a_functions']],
  ['an extra activity_* function', "CREATE FUNCTION braunwork_private.activity_gate_extra() RETURNS int LANGUAGE sql SET search_path = '' AS 'SELECT 1';", ['a_acl', 'a_functions', 'a_structure']],
  // Triggers.
  ['the recorder on customers dropped', 'DROP TRIGGER activity_customers_record ON public.customers;', ['a_structure', 'a_table_triggers', 'a_triggers']],
  ['the recorder on projects switched off', 'ALTER TABLE public.projects DISABLE TRIGGER activity_projects_record;', ['a_table_triggers', 'a_triggers']],
  ['a guard on the history dropped', 'DROP TRIGGER activity_log_guard_rows ON public.activity_log;', ['a_structure', 'a_triggers']],
  ['a second recorder on staff profiles under another name', 'CREATE TRIGGER gate_extra AFTER UPDATE ON public.staff_profiles FOR EACH ROW EXECUTE FUNCTION braunwork_private.activity_staff_record();', ['a_other_tables', 'a_table_triggers']],
  // Realtime and data.
  ['the history published to a publication (Realtime)', 'CREATE PUBLICATION bw_gate_test FOR TABLE public.activity_log;', ['a_realtime', 'a_schemas']],
  ['a record exists at the COMMIT', `SELECT set_config('request.jwt.claims', '{"sub":"${ADMIN}","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT public.customers_create('Fake gate customer', NULL, NULL, NULL, '[]'::jsonb, NULL) IS NOT NULL;
RESET ROLE;`, ['a_rows']],
  // Everything that must stay as it was.
  ['a right on an existing table (projects) for visitors', 'GRANT SELECT ON public.projects TO anon;', ['a_other_tables']],
  ['forced RLS removed from projects', 'ALTER TABLE public.projects NO FORCE ROW LEVEL SECURITY;', ['a_order', 'a_other_tables']],
  ['an existing function changed', "ALTER FUNCTION braunwork_private.projects_photo_stamp() SET work_mem = '64kB';", ['a_other_functions']],
  ['a new view', 'CREATE VIEW public.gate_view AS SELECT 1 AS one;', ['a_other_relations']],
  ['signed-in people can no longer read staff profiles', 'REVOKE SELECT ON public.staff_profiles FROM authenticated;', ['a_other_tables', 'a_prereqs']],
  ['a new role', 'CREATE ROLE bw_gate_test NOLOGIN;', ['a_roles']],
  ['a new role membership', 'GRANT service_role TO authenticated;', ['a_roles']],
  ['visitors may create objects in schema public', 'GRANT CREATE ON SCHEMA public TO anon;', ['a_schemas']],
  ['new default rights for future tables', 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT ON TABLES TO anon;', ['a_schemas']],
]

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks?.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const start = exportsNow()
  if (start.schema !== LOCAL_EXPECTED.afterCustomers || value("SELECT to_regclass('public.activity_log') IS NULL") !== 't') {
    throw new Error(`the container must be exactly at the Customers state without A1 (schema ${start.schema.slice(0, 16)}…)`)
  }
  const customers = value('SELECT count(*) FROM public.customers')
  const apply = composeActivity('apply').toString('utf8')
  const dry = composeActivity('dry').toString('utf8')
  if (sha256(apply) !== ACTIVITY_COMPOSED.apply || sha256(dry) !== ACTIVITY_COMPOSED.dry) throw new Error('the composed scripts are not the pinned ones')
  console.log(`Composed scripts (pinned): apply ${ACTIVITY_COMPOSED.apply.slice(0, 16)}…, dry ${ACTIVITY_COMPOSED.dry.slice(0, 16)}…`)
  console.log(`Start: schema ${start.schema.slice(0, 16)}… (= after Customers), roles ${start.roles.slice(0, 16)}…, ${customers} fake customers`)
  const lines = apply.split('\n')
  const at = lines.indexOf(CUSTOMER_COMPOSE_MARKS.gate)
  if (at < 0 || lines.indexOf(CUSTOMER_COMPOSE_MARKS.gate, at + 1) >= 0) throw new Error('the check mark is not there exactly once')

  const results = []
  const unchanged = () => {
    const now = exportsNow()
    const gone = value("SELECT to_regclass('public.activity_log') IS NULL") === 't'
    return { ok: gone && now.schema === start.schema && now.roles === start.roles, detail: `activity_log gone ${gone}, schema ${now.schema === start.schema ? 'same' : 'CHANGED'}, roles ${now.roles === start.roles ? 'same' : 'CHANGED'}` }
  }
  // Control: the unchanged script passes the check (dry run: ROLLBACK).
  {
    const r = run(dry)
    const errors = errorsOf(r.err)
    const after = unchanged()
    const ok = r.status === 0 && errors.length === 0 && r.err.includes(`NOTICE:  ${ACTIVITY_GATE_NOTICE}`) && lastTag(r.out) === 'ROLLBACK' && after.ok
    results.push({ name: 'control: the unchanged script (dry run)', ok, detail: `exit ${r.status}, last ${lastTag(r.out)}, ${errors.length} error(s), ${after.detail}` })
  }
  for (const [label, sql, keys] of CASES) {
    const script = [...lines.slice(0, at), `-- ==== mismatch for the rehearsal: ${label} ====`, sql, ...lines.slice(at)].join('\n')
    const r = run(script)
    const errors = errorsOf(r.err)
    const only = errors.length === 1 && errors[0].startsWith(ACTIVITY_GATE_ERROR)
    const named = only ? keysNamed(errors[0]) : []
    const committed = /^\s*COMMIT\s*$/m.test(r.out)
    const after = unchanged()
    const ok = r.status !== 0 && only && JSON.stringify(named) === JSON.stringify([...keys].sort()) && !committed && after.ok
    results.push({ name: label, ok, detail: `exit ${r.status}; ${only ? `refused, naming ${named.join(', ')}` : `errors: ${errors.join(' | ').slice(0, 400) || 'none'}`}`
      + `${JSON.stringify(named) === JSON.stringify([...keys].sort()) ? '' : ` (expected ${[...keys].sort().join(', ')})`}; COMMIT ${committed ? 'SEEN' : 'not reached'}; ${after.detail}` })
  }
  const end = exportsNow()
  const endCustomers = value('SELECT count(*) FROM public.customers')
  results.push({ name: 'afterwards: exactly the start state, every case undone by the database', ok: end.schema === start.schema && end.roles === start.roles && endCustomers === customers,
    detail: `schema ${end.schema.slice(0, 16)}…, roles ${end.roles.slice(0, 16)}…, ${endCustomers} customers` })

  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` — ${r.detail}` : ''}`)
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed} of ${results.length} as expected${failed ? `; ${failed} NOT` : ''}.`)
  process.exitCode = failed ? 1 : 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
