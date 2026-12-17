// Rehearses the inquiry email script (M2) and its rollback in a THROWAWAY
// container.
//
//   node tools/email-sql/rehearse-m2.mjs
//
// Needs the running container bw-rehearsal-db in the state of the shared
// database after the Activity history (bash tools/website-sql/setup-rehearsal.sh,
// then rehearse-w2.mjs, rehearse-p1.mjs, rehearse-p2.mjs, rehearse-w3.mjs,
// tools/customers-sql/rehearse-c1.mjs and tools/activity-sql/rehearse-a1.mjs).
// It refuses any other container and never opens a network connection:
// every statement goes through `docker exec bw-rehearsal-db psql`. Fake
// data only. Never the local Supabase stack, never the shared database.
//
// Steps: dry run (nothing may change) -> applied as postgres (every
// existing row, function, grant and role unchanged) -> a second run is
// refused -> rollback on the unused state gives the schema before M2 byte
// for byte -> M2 again -> confirmations through Resend (incl. the 23-hour
// rule and Gmail jobs left alone) -> reply codes -> received emails
// (attached, held, decided, purged; who may read) -> attachments ->
// delivery events -> staff replies -> new-inquiry notices -> the rollback
// is refused once anything is used. Leaves M2 applied, with fake rows.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const M2_FILE = 'backend/sql/m2_inquiry_email.sql'
export const M2_ROLLBACK_FILE = 'backend/sql/m2_inquiry_email_rollback.sql'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const INQ = '22222222-2222-4222-8222-222222222222' // staff with inquiry access
const VIEWER = '44444444-4444-4444-8444-444444444444' // staff, no extra access
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 900) }) }
const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8').replaceAll('\r\n', '\n')
const uuid = () => crypto.randomUUID()
const hex64 = () => crypto.randomBytes(32).toString('hex')

function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true })
  return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
function psql(sql, { user = 'postgres' } = {}) {
  return docker(['exec', '-i', CONTAINER, 'psql', '-U', user, '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], sql)
}
const value = (sql) => { const r = psql(sql); if (r.status !== 0) throw new Error(r.err.trim()); return r.out.trim() }
const lit = (text) => (text === null || text === undefined ? 'NULL' : `'${String(text).replaceAll("'", "''")}'`)
const dryRun = (text) => {
  const changed = text.replace(/\nCOMMIT; {3}-- ROLLBACK; for a dry run\n$/, '\nROLLBACK;\n')
  if (changed === text) throw new Error('the final COMMIT line was not found')
  return changed
}
// Asks the database the way PostgREST does.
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
const make = (who, sql) => { const r = as(who, sql); if (!r.ok) throw new Error(`step failed: ${tell(r)}`); return r.out }
const json = (who, sql) => JSON.parse(make(who, `SELECT coalesce(json_agg(x), '[]') FROM (${sql}) AS x;`))

const schemaExport = () => {
  const r = docker(['exec', CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=m2rehearsal'])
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
const NEW_FUNCTIONS = ['register_inquiry_reply_code', 'reserve_email_reply', 'complete_email_reply', 'set_email_reply_outcome',
  'record_inbound_email', 'add_inbound_attachment', 'decide_held_inbound_email', 'purge_rejected_inbound_emails',
  'record_email_delivery_event', 'claim_inquiry_notices', 'complete_inquiry_notice',
  'claim_inquiry_confirmations_resend', 'complete_inquiry_confirmation_resend']
// Every function that existed before: name, arguments, body, owner, rights.
const functionFingerprint = () => value(`SELECT md5(string_agg(format('%s.%s(%s)|%s|%s|%s|%s|%s', n.nspname, p.proname,
    pg_get_function_identity_arguments(p.oid), md5(p.prosrc), p.proowner::regrole, p.proacl, p.prosecdef, p.proconfig), E'\\n'
    ORDER BY n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)))
  FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'braunwork_private') AND NOT (p.proname = ANY (${lit(`{${NEW_FUNCTIONS.join(',')}}`)}::text[]))`)
// Rights and policies on the three changed tables (unchanged by design).
const tableRights = () => value(`SELECT md5(string_agg(format('%s|%s|%s', c.oid::regclass, c.relacl,
    (SELECT string_agg(pol.polname || ':' || pg_get_expr(pol.polqual, pol.polrelid), ';' ORDER BY pol.polname) FROM pg_policy AS pol WHERE pol.polrelid = c.oid)), E'\\n'
    ORDER BY c.oid::regclass::text))
  FROM pg_class AS c WHERE c.oid IN ('public.inquiry_messages'::regclass, 'public.inquiry_attachments'::regclass,
    'braunwork_private.inquiry_confirmation_emails'::regclass)`)
const migrationAExecute = () => value(`SELECT concat_ws('/',
  has_function_privilege('service_role', 'public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text)', 'EXECUTE'),
  has_function_privilege('authenticated', 'public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text)', 'EXECUTE'),
  has_function_privilege('anon', 'public.claim_inquiry_confirmations(integer, integer, text)', 'EXECUTE'),
  has_function_privilege('service_role', 'public.claim_inquiry_confirmations(integer, integer, text)', 'EXECUTE'))`)

function newInquiry(email, label) {
  const submission = uuid()
  make('service_role', `SELECT public.submit_public_inquiry_idempotent(${lit(submission)}, ${lit(`M2 ${label}`)}, ${lit(email)}, NULL,
    'Residential', ${lit(`M2 subject ${label}`)}, 'M2 rehearsal message');`)
  const inquiry = value(`SELECT inquiry_id FROM braunwork_private.public_inquiry_submissions WHERE submission_id = ${lit(submission)};`)
  return { submission, inquiry }
}
const job = (submission) => JSON.parse(value(`SELECT row_to_json(j) FROM (SELECT status, provider, provider_message_id, gmail_message_id,
  recipient_email IS NULL AS no_recipient, last_error_code, claim_action FROM braunwork_private.inquiry_confirmation_emails
  WHERE submission_id = ${lit(submission)}) AS j;`))
const claimResend = () => json('service_role', `SELECT * FROM public.claim_inquiry_confirmations_resend(20, 120, 'braunwork.invalid')`)
const due = (submission) => value(`UPDATE braunwork_private.inquiry_confirmation_emails SET next_attempt_at = now() WHERE submission_id = ${lit(submission)} RETURNING 1;`)

function main() {
  const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
  const [name, running, image, bindings, networks] = inspect.out.trim().split('|')
  if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
      || !['{}', 'null'].includes(bindings) || networks.trim() !== 'bw-rehearsal-net') {
    throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
  }
  const m2 = read(M2_FILE)
  const rollback = read(M2_ROLLBACK_FILE)
  const start = value(`SELECT concat_ws('/', to_regclass('public.activity_log') IS NOT NULL, to_regclass('public.inbound_emails') IS NOT NULL,
    (SELECT count(*) FROM public.staff_profiles WHERE id IN (${lit(ADMIN)}, ${lit(INQ)}, ${lit(VIEWER)})))`)
  if (start !== 't/f/3') throw new Error(`the container must have A1 and the three fake staff, and not M2 (found ${start}); create a fresh one`)

  // ---- Before ----
  const tables = tableList()
  const columns = columnsOf(tables)
  const schema0 = schemaExport()
  const data0 = dataFingerprint(columns)
  const roles0 = roleFingerprint()
  const functions0 = functionFingerprint()
  const rights0 = tableRights()
  const execA0 = migrationAExecute()

  // ---- Dry run, apply, second run, rollback, apply again ----
  const dry = psql(dryRun(m2))
  check('M2 dry run ends without an error', dry.status === 0, dry.err)
  check('the dry run changes nothing (schema, data, roles)', schemaExport() === schema0 && dataFingerprint(columns) === data0 && roleFingerprint() === roles0)
  const applied = psql(m2)
  check('M2 applies as postgres', applied.status === 0, applied.err)
  const schema1 = schemaExport()
  check('M2 changes the schema export', schema1 !== schema0)
  check('M2 leaves every existing row unchanged (all tables, all old columns)', dataFingerprint(columns) === data0)
  check('M2 leaves roles and memberships unchanged', roleFingerprint() === roles0)
  check('M2 leaves every existing function unchanged (body, owner, rights)', functionFingerprint() === functions0)
  check('M2 leaves the rights and policies of the three changed tables unchanged', tableRights() === rights0)
  check('the Migration A rights checked by the shared runner are unchanged', migrationAExecute() === execA0, `${execA0} -> ${migrationAExecute()}`)
  const again = psql(m2)
  check('a second run is refused by the preflight', again.status !== 0 && /M2 preflight failed: M2 is already/.test(again.err), again.err)
  const back = psql(rollback)
  check('the rollback runs while nothing is used', back.status === 0, back.err)
  const schemaBack = schemaExport()
  check('after the rollback the schema is the one before M2, byte for byte', schemaBack === schema0,
    schemaBack.split('\n').filter((l, i) => l !== schema0.split('\n')[i]).slice(0, 5).join(' || '))
  check('after the rollback every row is unchanged', dataFingerprint(columns) === data0)
  const reapplied = psql(m2)
  check('M2 applies again', reapplied.status === 0 && schemaExport() === schema1, reapplied.err)

  // ---- Who may run what ----
  check('signed-in staff cannot run a service function', refused(as(ADMIN, `SELECT * FROM public.claim_inquiry_confirmations_resend(1, 60, 'braunwork.invalid');`), '42501'))
  check('anon cannot run a staff function', refused(as('anon', `SELECT public.decide_held_inbound_email(${lit(uuid())}, 'reject');`), '42501'))
  check('the service key cannot run a staff function', refused(as('service_role', `SELECT public.decide_held_inbound_email(${lit(uuid())}, 'reject');`), '42501'))
  check('signed-in staff cannot read the reply attempts table', refused(as(ADMIN, 'SELECT count(*) FROM public.email_reply_attempts;'), '42501'))

  // ---- Confirmations through Resend ----
  const c1 = newInquiry('m2-customer@example.test', 'one')
  let claimed = claimResend()
  const mine = claimed.find((x) => x.job_submission_id === c1.submission)
  check('a new confirmation is claimed by the Resend worker as a first send, with its inquiry', mine?.job_action === 'send' && mine?.job_inquiry_id === c1.inquiry
    && job(c1.submission).provider === 'resend', JSON.stringify(mine))
  const gmailComplete = as('service_role', `SELECT public.complete_inquiry_confirmation(${lit(c1.submission)}, ${lit(mine?.job_lease_token)}, 'sent', 'gm1', 'th1', NULL);`)
  check('the Gmail completion cannot mark a Resend job as sent (database rule)', refused(gmailComplete, '23514'), tell(gmailComplete))
  check('a wrong lease changes nothing', as('service_role', `SELECT public.complete_inquiry_confirmation_resend(${lit(c1.submission)}, ${lit(uuid())}, 'sent', 'msg-c1', NULL);`).out === 'f')
  const sent = as('service_role', `SELECT public.complete_inquiry_confirmation_resend(${lit(c1.submission)}, ${lit(mine?.job_lease_token)}, 'sent', 'msg-c1', NULL);`)
  const j1 = job(c1.submission)
  check('a Resend send is recorded as sent with its Resend ID; the address is cleared', sent.out === 't' && j1.status === 'sent' && j1.provider_message_id === 'msg-c1'
    && j1.gmail_message_id === null && j1.no_recipient, `${tell(sent)} ${JSON.stringify(j1)}`)
  check('a sent ID without a Resend send is refused', refused(as('service_role', `SELECT public.complete_inquiry_confirmation_resend(${lit(c1.submission)}, ${lit(uuid())}, 'failed', 'msg-x', NULL);`), '22023'))

  const c2 = newInquiry('m2-second@example.test', 'two')
  claimed = claimResend()
  let mine2 = claimed.find((x) => x.job_submission_id === c2.submission)
  make('service_role', `SELECT public.complete_inquiry_confirmation_resend(${lit(c2.submission)}, ${lit(mine2?.job_lease_token)}, 'uncertain', NULL, 'TIMEOUT');`)
  due(c2.submission)
  claimed = claimResend()
  mine2 = claimed.find((x) => x.job_submission_id === c2.submission)
  check('an unsure Resend job is taken again as a repeat (same key), not a new send', mine2?.job_action === 'reconcile', JSON.stringify(mine2))
  make('service_role', `SELECT public.complete_inquiry_confirmation_resend(${lit(c2.submission)}, ${lit(mine2?.job_lease_token)}, 'retry_later', NULL, 'NETWORK');`)
  check('a repeat that could not run stays unsure', job(c2.submission).status === 'uncertain')
  value(`UPDATE braunwork_private.inquiry_confirmation_emails SET uncertain_since = now() - interval '24 hours', next_attempt_at = now()
    WHERE submission_id = ${lit(c2.submission)} RETURNING 1;`)
  claimed = claimResend()
  const j2 = job(c2.submission)
  check('after 23 hours of uncertainty the job is never sent again (unconfirmed)', !claimed.some((x) => x.job_submission_id === c2.submission)
    && j2.status === 'unconfirmed' && j2.last_error_code === 'IDEMPOTENCY_WINDOW_PASSED' && j2.no_recipient, JSON.stringify(j2))

  const c3 = newInquiry('m2-third@example.test', 'three')
  value(`UPDATE braunwork_private.inquiry_confirmation_emails SET status = 'uncertain', uncertain_since = now(), next_attempt_at = now(),
    rfc_message_id = '<' || submission_id::text || '@braunwork.invalid>' WHERE submission_id = ${lit(c3.submission)} RETURNING 1;`)
  claimed = claimResend()
  check('a Gmail job that may have been sent is left alone by the Resend worker', !claimed.some((x) => x.job_submission_id === c3.submission)
    && job(c3.submission).status === 'uncertain' && job(c3.submission).provider === null)
  const old = as('service_role', `SELECT count(*) FROM public.claim_inquiry_confirmations(20, 120, 'braunwork.invalid') WHERE job_submission_id = ${lit(c3.submission)};`)
  check('the Gmail worker still claims its own unsure job (Migration A unchanged)', old.ok && old.out === '1', tell(old))

  // ---- Reply codes ----
  const code1 = hex64()
  check('a reply code is registered (service key)', as('service_role', `SELECT public.register_inquiry_reply_code(${lit(c1.inquiry)}, ${lit(code1)});`).ok)
  check('registering it again changes nothing', as('service_role', `SELECT public.register_inquiry_reply_code(${lit(c1.inquiry)}, ${lit(code1)});`).ok
    && value(`SELECT count(*) FROM braunwork_private.inquiry_reply_codes WHERE code_hash = ${lit(code1)};`) === '1')
  check('the same code for another inquiry is refused', refused(as('service_role', `SELECT public.register_inquiry_reply_code(${lit(c2.inquiry)}, ${lit(code1)});`), '23505'))
  check('a code that is not a SHA-256 hex is refused', refused(as('service_role', `SELECT public.register_inquiry_reply_code(${lit(c1.inquiry)}, 'abc');`), '22023'))

  // ---- Received emails ----
  const record = (id, sender, code, { spf = 'pass', dkim = 'pass', text = 'Hello from the customer', rfc = null } = {}) =>
    json('service_role', `SELECT * FROM public.record_inbound_email(${lit(id)}, now(), ${lit(sender)}, ${lit(code)}, 'Re: M2 subject one',
      ${lit(text)}, '<p>Hello</p>', ${lit(rfc)}, NULL, ${lit(spf)}, ${lit(dkim)}, 'pass', '[]'::jsonb)`)[0]
  const r1 = record('rcv-1', 'M2-Customer@Example.test', code1, { rfc: '<r1@mail.example>' })
  const m1 = r1?.inbound_message_id
  const msg1 = m1 ? JSON.parse(value(`SELECT row_to_json(m) FROM (SELECT inquiry_id, message_type, body, sender_email, provider, provider_message_id, rfc_message_id
    FROM public.inquiry_messages WHERE id = ${lit(m1)}) AS m;`)) : null
  check('a reply with a known code from the inquiry\'s address (SPF/DKIM pass) is attached to its inquiry', r1?.inbound_status === 'attached' && r1?.is_new
    && msg1?.inquiry_id === c1.inquiry && msg1?.message_type === 'inbound' && msg1?.provider === 'resend' && msg1?.body === 'Hello from the customer'
    && msg1?.sender_email === 'm2-customer@example.test' && msg1?.rfc_message_id === '<r1@mail.example>', JSON.stringify({ r1, msg1 }))
  check('an attached email keeps no text in the received-email table', value(`SELECT text_body IS NULL AND html_body IS NULL FROM public.inbound_emails WHERE id = ${lit(r1?.inbound_id)};`) === 't')
  const r1b = record('rcv-1', 'M2-Customer@Example.test', code1)
  check('the same email again (webhook repeat) changes nothing', r1b?.is_new === false && r1b?.inbound_id === r1?.inbound_id
    && value(`SELECT count(*) FROM public.inquiry_messages WHERE provider_message_id = 'rcv-1';`) === '1')
  const r2 = record('rcv-2', 'stranger@example.test', hex64())
  check('an unknown code is held, with no inquiry', r2?.inbound_status === 'held' && r2?.inbound_inquiry_id === null
    && value(`SELECT hold_reason FROM public.inbound_emails WHERE id = ${lit(r2?.inbound_id)};`) === 'unknown_code', JSON.stringify(r2))
  const r3 = record('rcv-3', 'someone-else@example.test', code1)
  check('a known code from another address is held (unknown sender)', r3?.inbound_status === 'held' && r3?.inbound_inquiry_id === c1.inquiry
    && value(`SELECT hold_reason FROM public.inbound_emails WHERE id = ${lit(r3?.inbound_id)};`) === 'unknown_sender')
  const r4 = record('rcv-4', 'm2-customer@example.test', code1, { spf: 'fail', dkim: 'fail' })
  check('the right address without SPF or DKIM is held (unverified sender)', r4?.inbound_status === 'held'
    && value(`SELECT hold_reason FROM public.inbound_emails WHERE id = ${lit(r4?.inbound_id)};`) === 'unverified_sender')
  const r6 = record('rcv-6', 'm2-customer@example.test', null)
  check('an email without any code is held', r6?.inbound_status === 'held')

  const customer = make(ADMIN, `INSERT INTO public.customers (name) VALUES ('M2 rehearsal customer') RETURNING id;`)
  make(ADMIN, `INSERT INTO public.customer_contacts (customer_id, kind, value) VALUES (${lit(customer)}, 'email', 'Family@Example.test');`)
  make(ADMIN, `UPDATE public.inquiries SET customer_id = ${lit(customer)} WHERE id = ${lit(c1.inquiry)};`)
  const r5 = record('rcv-5', 'family@example.test', code1, { spf: 'none', dkim: 'pass' })
  check('a reply from an email contact of the inquiry\'s customer is attached', r5?.inbound_status === 'attached', JSON.stringify(r5))

  const seen = (who) => as(who, 'SELECT count(*) FROM public.inbound_emails;')
  check('administrators can read received emails', seen(ADMIN).out === '6', tell(seen(ADMIN)))
  check('staff with inquiry access see none (held emails are for administrators)', seen(INQ).out === '0', tell(seen(INQ)))
  check('other staff see none', seen(VIEWER).out === '0')
  check('anon cannot read them', refused(seen('anon'), '42501'))
  check('nobody can change a received email directly', refused(as(ADMIN, `UPDATE public.inbound_emails SET subject = 'x' WHERE true;`), '42501'))

  check('staff with inquiry access cannot decide a held email', refused(as(INQ, `SELECT public.decide_held_inbound_email(${lit(r3?.inbound_id)}, 'reject');`), '42501'))
  const rej = as(ADMIN, `SELECT public.decide_held_inbound_email(${lit(r3?.inbound_id)}, 'reject');`)
  check('an administrator rejects a held email', rej.ok && value(`SELECT status FROM public.inbound_emails WHERE id = ${lit(r3?.inbound_id)};`) === 'rejected', tell(rej))
  check('a decided email cannot be decided again', refused(as(ADMIN, `SELECT public.decide_held_inbound_email(${lit(r3?.inbound_id)}, 'attach');`), '23505'))
  check('attaching an unknown-code email needs an inquiry', refused(as(ADMIN, `SELECT public.decide_held_inbound_email(${lit(r2?.inbound_id)}, 'attach');`), '22023'))
  const att = as(ADMIN, `SELECT public.decide_held_inbound_email(${lit(r2?.inbound_id)}, 'attach', ${lit(c2.inquiry)});`)
  check('an administrator attaches a held email to a chosen inquiry; its text moves to the inquiry', att.ok
    && value(`SELECT concat_ws('/', e.status, e.text_body IS NULL, m.inquiry_id = ${lit(c2.inquiry)}, m.body)
      FROM public.inbound_emails AS e JOIN public.inquiry_messages AS m ON m.id = e.message_id WHERE e.id = ${lit(r2?.inbound_id)};`) === 'attached/t/t/Hello from the customer', tell(att))
  check('a purge shorter than 30 days is refused', refused(as('service_role', 'SELECT public.purge_rejected_inbound_emails(29);'), '22023'))
  value(`UPDATE public.inbound_emails SET decided_at = now() - interval '31 days' WHERE id = ${lit(r3?.inbound_id)} RETURNING 1;`)
  const purged = as('service_role', 'SELECT public.purge_rejected_inbound_emails(30);')
  check('rejected emails older than 30 days are deleted, nothing else', purged.out === '1' && value('SELECT count(*) FROM public.inbound_emails;') === '5', tell(purged))

  // ---- Attachments ----
  const key = hex64()
  const add = (attId, size = 1234) => as('service_role', `SELECT public.add_inbound_attachment(${lit(m1)}, ${lit(attId)}, 'photo.jpg', 'image/jpeg', ${size}, ${lit(key)});`)
  const a1 = add('att-1')
  check('an attachment is added to a received message, stored under the inquiry', a1.ok
    && value(`SELECT storage_path = ${lit(`${c1.inquiry}/rcv-1/${key}`)} AND gmail_attachment_id IS NULL FROM public.inquiry_attachments WHERE id = ${lit(a1.out)};`) === 't', tell(a1))
  check('adding it again returns the same attachment', add('att-1').out === a1.out)
  check('the same attachment ID with other details is refused', refused(add('att-1', 999), '23505'))
  const note = value(`SELECT id FROM public.inquiry_messages WHERE message_type <> 'inbound' OR provider IS NULL LIMIT 1;`)
  check('an attachment cannot be added to a Gmail message or a note', refused(as('service_role', `SELECT public.add_inbound_attachment(${lit(note || uuid())}, 'att-9', 'a.pdf', 'application/pdf', 10, ${lit(key)});`), 'P0002'))

  // ---- Delivery events ----
  const ev = () => as('service_role', `SELECT public.record_email_delivery_event('evt-1', 'msg-c1', 'delivered', now());`)
  check('a delivery event is recorded once', ev().out === 't' && ev().out === 'f')
  check('staff with inquiry access can read delivery events', as(INQ, 'SELECT count(*) FROM public.email_delivery_events;').out === '1')
  check('other staff cannot', as(VIEWER, 'SELECT count(*) FROM public.email_delivery_events;').out === '0')
  check('an unknown event type is refused', refused(as('service_role', `SELECT public.record_email_delivery_event('evt-2', 'msg-c1', 'opened', now());`), '22023'))

  // ---- Staff replies ----
  const req1 = uuid()
  const reserve = (who, req, inquiry, { target = null, to = 'm2-customer@example.test', inReplyTo = null, refs = null, body = 'Thank you for your message.' } = {}) =>
    as(who, `SELECT row_to_json(x) FROM public.reserve_email_reply(${lit(req)}, ${lit(inquiry)}, ${lit(target)}, ${lit(hex64().replace(/./g, '0'))},
      'inquiries@mail.braunwork.com', ${lit(to)}, 'Re: M2 subject one', ${lit(body)}, ${lit(inReplyTo)}, ${lit(refs)}) AS x;`)
  const s1 = reserve(INQ, req1, c1.inquiry)
  check('staff with inquiry access reserve a reply to the inquiry address', s1.ok && JSON.parse(s1.out).request_status === 'sending' && JSON.parse(s1.out).is_new, tell(s1))
  const s1b = reserve(INQ, req1, c1.inquiry)
  check('the same request again is not new (no second send)', s1b.ok && JSON.parse(s1b.out).is_new === false, tell(s1b))
  check('staff without inquiry access cannot reply', refused(reserve(VIEWER, uuid(), c1.inquiry), '42501'))
  check('a second reply while one is being sent is refused', refused(reserve(INQ, uuid(), c1.inquiry, { body: 'Another one' }), '23505'))
  check('a reply to another address than the inquiry\'s is refused', refused(reserve(INQ, uuid(), c2.inquiry, { to: 'other@example.test' }), '22023'))
  make('service_role', `SELECT public.set_email_reply_outcome(${lit(INQ)}, ${lit(req1)}, 'uncertain');`)
  const s1c = reserve(INQ, req1, c1.inquiry)
  check('an unsure reply may be repeated with the same request ID (same key)', s1c.ok && JSON.parse(s1c.out).request_status === 'sending' && JSON.parse(s1c.out).is_new, tell(s1c))
  const done = as('service_role', `SELECT public.complete_email_reply(${lit(INQ)}, ${lit(req1)}, 'prov-r1', now());`)
  check('a confirmed send adds the outbound message to the inquiry', done.ok
    && value(`SELECT concat_ws('/', message_type, provider, provider_message_id, sender_id) FROM public.inquiry_messages WHERE id = ${lit(done.out)};`) === `outbound/resend/prov-r1/${INQ}`, tell(done))
  check('confirming again returns the same message', as('service_role', `SELECT public.complete_email_reply(${lit(INQ)}, ${lit(req1)}, 'prov-r1', now());`).out === done.out)
  check('confirming with another Resend ID is refused', refused(as('service_role', `SELECT public.complete_email_reply(${lit(INQ)}, ${lit(req1)}, 'prov-other', now());`), '23505'))
  check('another staff member cannot confirm someone else\'s reply', refused(as('service_role', `SELECT public.complete_email_reply(${lit(ADMIN)}, ${lit(req1)}, 'prov-r1', now());`), 'P0002'))
  const s1d = reserve(INQ, req1, c1.inquiry)
  check('after sending, the request reports sent with its message', s1d.ok && JSON.parse(s1d.out).request_status === 'sent' && JSON.parse(s1d.out).sent_outbound_message_id === done.out, tell(s1d))

  check('a reply to a received email must answer its own Message-ID', refused(reserve(INQ, uuid(), c1.inquiry, { target: m1, inReplyTo: '<wrong@x.example>' }), '22023'))
  const req3 = uuid()
  const s3 = reserve(INQ, req3, c1.inquiry, { target: m1, inReplyTo: '<r1@mail.example>', refs: '<r1@mail.example>', body: 'Answering your reply.' })
  check('a reply to a received email with its Message-ID is reserved', s3.ok && JSON.parse(s3.out).request_status === 'sending', tell(s3))
  make('service_role', `SELECT public.set_email_reply_outcome(${lit(INQ)}, ${lit(req3)}, 'uncertain');`)
  value(`UPDATE public.email_reply_attempts SET uncertain_since = now() - interval '24 hours' WHERE request_id = ${lit(req3)} RETURNING 1;`)
  const s3b = reserve(INQ, req3, c1.inquiry, { target: m1, inReplyTo: '<r1@mail.example>', refs: '<r1@mail.example>', body: 'Answering your reply.' })
  check('after 23 hours of uncertainty a reply is never sent again (unconfirmed)', s3b.ok && JSON.parse(s3b.out).request_status === 'unconfirmed'
    && JSON.parse(s3b.out).is_new === false, tell(s3b))

  value(`INSERT INTO public.gmail_reply_attempts (request_id, inquiry_id, requested_by, payload_hash, rfc_message_id, sender_email, recipient_email, subject, body)
    VALUES (${lit(uuid())}, ${lit(c2.inquiry)}, ${lit(INQ)}, ${lit('0'.repeat(64))}, ${lit(`<${uuid()}@braunwork.invalid>`)}, 'a@b.example', 'm2-second@example.test', 'S', 'B') RETURNING 1;`)
  check('a Gmail reply still being sent blocks a Resend reply to the same inquiry', refused(reserve(INQ, uuid(), c2.inquiry, { to: 'm2-second@example.test' }), '23505', /still being sent/))
  value(`DELETE FROM public.gmail_reply_attempts WHERE inquiry_id = ${lit(c2.inquiry)} RETURNING 1;`)

  // ---- New-inquiry notices ----
  const c4 = newInquiry('m2-fourth@example.test', 'four')
  value(`UPDATE public.inquiries SET created_at = now() - interval '2 days' WHERE id = ${lit(c4.inquiry)} RETURNING 1;`)
  const notices = json('service_role', 'SELECT * FROM public.claim_inquiry_notices(20, 120)')
  const n1 = notices.find((x) => x.notice_inquiry_id === c1.inquiry)
  check('a new inquiry gets a notice with its name, category and subject only', n1?.notice_action === 'send' && n1?.inquiry_name === 'M2 one'
    && n1?.inquiry_subject === 'M2 subject one' && !('email' in (n1 ?? {})), JSON.stringify(n1))
  check('an inquiry older than 24 hours gets no notice', !notices.some((x) => x.notice_inquiry_id === c4.inquiry)
    && value(`SELECT count(*) FROM braunwork_private.inquiry_notices WHERE inquiry_id = ${lit(c4.inquiry)};`) === '0')
  check('a notice is recorded as sent', as('service_role', `SELECT public.complete_inquiry_notice(${lit(c1.inquiry)}, ${lit(n1?.notice_lease_token)}, 'sent', 'notice-1', NULL);`).out === 't'
    && value(`SELECT status FROM braunwork_private.inquiry_notices WHERE inquiry_id = ${lit(c1.inquiry)};`) === 'sent')
  const again2 = json('service_role', 'SELECT * FROM public.claim_inquiry_notices(20, 120)')
  check('a sent notice is never claimed again', !again2.some((x) => x.notice_inquiry_id === c1.inquiry))

  // ---- Rollback refused once used ----
  const schemaUsed = schemaExport()
  const refusedRollback = psql(rollback)
  check('the rollback is refused once M2 is in use, and nothing changes', refusedRollback.status !== 0 && /M2 rollback refused/.test(refusedRollback.err)
    && schemaExport() === schemaUsed, refusedRollback.err)

  const passed = results.filter((x) => x.ok).length
  for (const x of results) console.log(`${x.ok ? 'PASS' : 'FAIL'}  ${x.name}${x.ok ? '' : `\n      ${x.detail}`}`)
  console.log(`\n${passed}/${results.length} passed; M2 left applied with fake rows in the throwaway container`)
  process.exitCode = passed === results.length ? 0 : 1
}

main()
