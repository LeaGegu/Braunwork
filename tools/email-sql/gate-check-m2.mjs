// Proves, in a THROWAWAY container, that the check the shared-database
// runner puts inside the M2 transaction (tools/shared-db/apply.mjs,
// composeM2; tools/shared-db/sql/m2_gate.sql) refuses every kind of
// mismatch BEFORE the COMMIT, and that nothing is kept.
//
//   node tools/email-sql/gate-check-m2.mjs
//
// Needs the running container bw-rehearsal-db in the state of the shared
// database after the activity history (its schema export must equal
// LOCAL_EXPECTED.afterActivity; nothing of M2). It refuses any other
// container and never opens a network connection: every statement goes
// through `docker exec bw-rehearsal-db psql`. Fake data only. Never the
// local Supabase stack, never the shared database.
//
// How (as tools/activity-sql/gate-check-a1.mjs): the runner's own apply
// script (the pinned file, unchanged, with the check added) is taken as it
// is, and ONE deliberate mismatch is inserted right before the check,
// inside the same transaction. For each case:
//   - psql must stop with exactly one error, the check's own ("M2 pre-commit
//     check failed: ..."), so the mismatch itself was accepted by the
//     database and only the check refused it;
//   - the keys the check names must be exactly the expected ones;
//   - there is no COMMIT, and afterwards M2 is not there and the schema and
//     roles exports are byte-identical to the start.
// A control run (the unchanged script, as a dry run) must pass the check.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CUSTOMER_COMPOSE_MARKS, LOCAL_EXPECTED, M2_COMPOSED, M2_GATE_ERROR, M2_GATE_NOTICE, composeM2 } from '../shared-db/apply.mjs'

const CONTAINER = 'bw-rehearsal-db'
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
const keysNamed = (message) => [...new Set(message.slice(message.indexOf(M2_GATE_ERROR) + M2_GATE_ERROR.length)
  .split('; ').map((p) => /^\s*(m_\w+)/.exec(p)?.[1] ?? `?${p.trim().slice(0, 40)}`))].sort()

const RESERVE = 'public.reserve_email_reply(uuid, uuid, uuid, text, text, text, text, text, text, text)'
const RECORD = 'public.record_inbound_email(text, timestamp with time zone, text, text, text, text, text, text, text, text, text, text, jsonb)'
const CLAIM = 'public.claim_inquiry_confirmations_resend(integer, integer, text)'
const PURGE = 'public.purge_rejected_inbound_emails(integer)'
// One case per kind of expectation. `keys` is what the check must name,
// exactly. Some mismatches are seen by two or three checks, which is
// correct: a dropped rule also changes the built structure, a right also
// appears in the rights list.
export const CASES = [
  // The five new tables, their columns and rules.
  // (signed-in people may read every column of this table, so a new column also appears in their rights)
  ['an extra column on the received emails', 'ALTER TABLE public.inbound_emails ADD COLUMN gate_extra text;', ['m_grants', 'm_structure']],
  ['a rule of the received emails dropped', 'ALTER TABLE public.inbound_emails DROP CONSTRAINT inbound_emails_status_check;', ['m_checks', 'm_structure']],
  ['RLS switched off on the reply attempts', 'ALTER TABLE public.email_reply_attempts DISABLE ROW LEVEL SECURITY;', ['m_tables']],
  ['forced RLS removed from the notices', 'ALTER TABLE braunwork_private.inquiry_notices NO FORCE ROW LEVEL SECURITY;', ['m_tables']],
  ['an extra policy on the received emails', 'CREATE POLICY gate_extra ON public.inbound_emails FOR SELECT TO authenticated USING (true);', ['m_policies', 'm_structure']],
  ['a trigger on the delivery events', 'CREATE TRIGGER gate_extra BEFORE INSERT ON public.email_delivery_events FOR EACH ROW EXECUTE FUNCTION braunwork_private.projects_stamp();', ['m_structure', 'm_triggers']],
  // Rights on the new tables.
  ['visitors (anon) may read the received emails', 'GRANT SELECT ON public.inbound_emails TO anon;', ['m_acl', 'm_grants']],
  ['the API login role may read the reply attempts', 'GRANT SELECT ON public.email_reply_attempts TO authenticator;', ['m_acl']],
  ['signed-in people may write one column of the reply attempts', 'GRANT UPDATE (status) ON public.email_reply_attempts TO authenticated;', ['m_acl', 'm_grants']],
  // (they may already read every column of this table: only the rights list shows the new write right)
  ['signed-in people may write one column of the received emails', 'GRANT UPDATE (status) ON public.inbound_emails TO authenticated;', ['m_acl']],
  ['the server key may read the reply codes', 'GRANT SELECT ON braunwork_private.inquiry_reply_codes TO service_role;', ['m_acl', 'm_grants']],
  ['everyone (PUBLIC) may read the delivery events', 'GRANT SELECT ON public.email_delivery_events TO PUBLIC;', ['m_acl', 'm_grants', 'm_public_grants']],
  // Functions and who may run them.
  ['a staff function runs with the caller\'s rights', `ALTER FUNCTION ${RESERVE} SECURITY INVOKER;`, ['m_functions']],
  ['a function loses its empty search_path', `ALTER FUNCTION ${RECORD} RESET search_path;`, ['m_functions']],
  // (the role running the file takes the membership and the CREATE right it needs and gives them up again, as M2 itself does)
  ['a function changes owner', `GRANT braunwork_function_owner TO postgres;
GRANT CREATE ON SCHEMA public TO braunwork_function_owner;
ALTER FUNCTION ${PURGE} OWNER TO braunwork_function_owner;
REVOKE CREATE ON SCHEMA public FROM braunwork_function_owner;
REVOKE braunwork_function_owner FROM postgres;`, ['m_acl', 'm_functions']],
  ['a confirmation function runs with the caller\'s rights', `GRANT braunwork_function_owner TO postgres;
ALTER FUNCTION ${CLAIM} SECURITY INVOKER;
REVOKE braunwork_function_owner FROM postgres;`, ['m_functions']],
  ['a function body replaced', `DO $gate$ BEGIN
  EXECUTE regexp_replace(pg_get_functiondef('${PURGE}'::regprocedure), '\\mBEGIN\\M', E'BEGIN\\n  PERFORM 1;');
END $gate$;`, ['m_structure']],
  ['signed-in people may record received email', `GRANT EXECUTE ON FUNCTION ${RECORD} TO authenticated;`, ['m_acl', 'm_functions']],
  ['visitors may reserve a reply', `GRANT EXECUTE ON FUNCTION ${RESERVE} TO anon;`, ['m_acl', 'm_functions']],
  ['signed-in people may no longer reserve a reply', `REVOKE EXECUTE ON FUNCTION ${RESERVE} FROM authenticated;`, ['m_acl', 'm_functions']],
  ['an extra function in schema public', "CREATE FUNCTION public.gate_extra() RETURNS int LANGUAGE sql SET search_path = '' AS 'SELECT 1';", ['m_other_functions']],
  // Realtime and data.
  ['the received emails published (Realtime)', 'CREATE PUBLICATION bw_gate_test FOR TABLE public.inbound_emails;', ['m_realtime', 'm_schemas']],
  ['a received email stored at the COMMIT', `SET LOCAL ROLE service_role;
SELECT count(*) FROM public.record_inbound_email('gate-check-1', now(), 'stranger@example.test', encode(sha256(convert_to('gate', 'UTF8')), 'hex'),
  'Gate check', 'Gate check (rolled back).', NULL, NULL, NULL, 'pass', 'pass', 'pass', '[]'::jsonb);
RESET ROLE;`, ['m_rows']],
  ['an existing confirmation job given a provider', "UPDATE braunwork_private.inquiry_confirmation_emails SET provider = 'resend' WHERE ctid = (SELECT min(ctid) FROM braunwork_private.inquiry_confirmation_emails WHERE status = 'pending');", ['m_new_values']],
  // The three changed tables: before + exactly the designed changes.
  ['an extra column on the inquiry messages', 'ALTER TABLE public.inquiry_messages ADD COLUMN gate_extra text;', ['m_altered']],
  ['an extra rule on the attachments', 'ALTER TABLE public.inquiry_attachments ADD CONSTRAINT gate_extra CHECK (true);', ['m_altered']],
  ['a new rule of the confirmation jobs dropped', 'ALTER TABLE braunwork_private.inquiry_confirmation_emails DROP CONSTRAINT inquiry_confirmation_emails_provider_check;', ['m_altered']],
  ['an extra index on the inquiry messages', 'CREATE INDEX gate_extra ON public.inquiry_messages (provider);', ['m_altered']],
  ['visitors may read the inquiry messages', 'GRANT SELECT ON public.inquiry_messages TO anon;', ['m_altered']],
  ['a policy dropped from the attachments', `DO $gate$ DECLARE p text; BEGIN
  SELECT polname INTO p FROM pg_policy WHERE polrelid = 'public.inquiry_attachments'::regclass ORDER BY polname LIMIT 1;
  EXECUTE format('DROP POLICY %I ON public.inquiry_attachments', p);
END $gate$;`, ['m_altered']],
  ['a comment on the confirmation jobs changed', "COMMENT ON TABLE braunwork_private.inquiry_confirmation_emails IS 'gate';", ['m_altered']],
  // Everything that must stay as it was.
  ['a right on an existing table (projects) for visitors', 'GRANT SELECT ON public.projects TO anon;', ['m_other_tables']],
  ['an existing function changed', "ALTER FUNCTION braunwork_private.projects_photo_stamp() SET work_mem = '64kB';", ['m_other_functions']],
  ['a new view', 'CREATE VIEW public.gate_view AS SELECT 1 AS one;', ['m_other_relations']],
  ['signed-in people can no longer read staff profiles', 'REVOKE SELECT ON public.staff_profiles FROM authenticated;', ['m_other_tables', 'm_prereqs']],
  ['a new role', 'CREATE ROLE bw_gate_test NOLOGIN;', ['m_roles']],
  // (signed-in people would then also be able to run the server-only functions)
  ['a new role membership', 'GRANT service_role TO authenticated;', ['m_functions', 'm_roles']],
  ['visitors may create objects in schema public', 'GRANT CREATE ON SCHEMA public TO anon;', ['m_schemas']],
  ['new default rights for future tables', 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT ON TABLES TO anon;', ['m_schemas']],
]

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks?.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const start = exportsNow()
  if (start.schema !== LOCAL_EXPECTED.afterActivity || value("SELECT to_regclass('public.inbound_emails') IS NULL") !== 't') {
    throw new Error(`the container must be exactly at the activity-history state without M2 (schema ${start.schema.slice(0, 16)}…)`)
  }
  const jobs = value('SELECT count(*) FROM braunwork_private.inquiry_confirmation_emails')
  if (value("SELECT count(*) FROM braunwork_private.inquiry_confirmation_emails WHERE status = 'pending'") === '0') throw new Error('the container needs at least one pending fake confirmation job (the rehearsal chain makes some)')
  const apply = composeM2('apply').toString('utf8')
  const dry = composeM2('dry').toString('utf8')
  if (sha256(apply) !== M2_COMPOSED.apply || sha256(dry) !== M2_COMPOSED.dry) throw new Error('the composed scripts are not the pinned ones')
  console.log(`Composed scripts (pinned): apply ${M2_COMPOSED.apply.slice(0, 16)}…, dry ${M2_COMPOSED.dry.slice(0, 16)}…`)
  console.log(`Start: schema ${start.schema.slice(0, 16)}… (= after A1), roles ${start.roles.slice(0, 16)}…, ${jobs} fake confirmation jobs`)
  const lines = apply.split('\n')
  const at = lines.indexOf(CUSTOMER_COMPOSE_MARKS.gate)
  if (at < 0 || lines.indexOf(CUSTOMER_COMPOSE_MARKS.gate, at + 1) >= 0) throw new Error('the check mark is not there exactly once')

  const results = []
  const unchanged = () => {
    const now = exportsNow()
    const gone = value("SELECT to_regclass('public.inbound_emails') IS NULL") === 't'
    return { ok: gone && now.schema === start.schema && now.roles === start.roles, detail: `inbound_emails gone ${gone}, schema ${now.schema === start.schema ? 'same' : 'CHANGED'}, roles ${now.roles === start.roles ? 'same' : 'CHANGED'}` }
  }
  // Control: the unchanged script passes the check (dry run: ROLLBACK).
  {
    const r = run(dry)
    const errors = errorsOf(r.err)
    const after = unchanged()
    const ok = r.status === 0 && errors.length === 0 && r.err.includes(`NOTICE:  ${M2_GATE_NOTICE}`) && lastTag(r.out) === 'ROLLBACK' && after.ok
    results.push({ name: 'control: the unchanged script (dry run)', ok, detail: `exit ${r.status}, last ${lastTag(r.out)}, ${errors.length} error(s), ${after.detail}` })
  }
  for (const [label, sql, keys] of CASES) {
    const script = [...lines.slice(0, at), `-- ==== mismatch for the rehearsal: ${label} ====`, sql, ...lines.slice(at)].join('\n')
    const r = run(script)
    const errors = errorsOf(r.err)
    const only = errors.length === 1 && errors[0].startsWith(M2_GATE_ERROR)
    const named = only ? keysNamed(errors[0]) : []
    const committed = /^\s*COMMIT\s*$/m.test(r.out)
    const after = unchanged()
    const ok = r.status !== 0 && only && JSON.stringify(named) === JSON.stringify([...keys].sort()) && !committed && after.ok
    results.push({ name: label, ok, detail: `exit ${r.status}; ${only ? `refused, naming ${named.join(', ')}` : `errors: ${errors.join(' | ').slice(0, 400) || 'none'}`}`
      + `${JSON.stringify(named) === JSON.stringify([...keys].sort()) ? '' : ` (expected ${[...keys].sort().join(', ')})`}; COMMIT ${committed ? 'SEEN' : 'not reached'}; ${after.detail}` })
  }
  const end = exportsNow()
  const endJobs = value("SELECT count(*) FROM braunwork_private.inquiry_confirmation_emails")
  results.push({ name: 'afterwards: exactly the start state, every case undone by the database', ok: end.schema === start.schema && end.roles === start.roles && endJobs === jobs,
    detail: `schema ${end.schema.slice(0, 16)}…, roles ${end.roles.slice(0, 16)}…, ${endJobs} confirmation jobs` })

  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` — ${r.detail}` : ''}`)
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed} of ${results.length} as expected${failed ? `; ${failed} NOT` : ''}.`)
  process.exitCode = failed ? 1 : 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
