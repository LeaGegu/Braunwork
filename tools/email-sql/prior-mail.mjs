// Gives the THROWAWAY rehearsal database the email history of a database
// that has been in real use before Migration 2 arrives:
//
//   (the chain up to tools/activity-sql/rehearse-a1.mjs)
//   node tools/email-sql/prior-mail.mjs
//
// The shared database has received, sent and internal-note messages, Gmail
// attachments, a staff reply sent through Gmail and finished confirmation
// jobs (one `sent` since 2026-11-28). Migration 2 changes the three tables
// that hold them (new optional columns, a replaced rule, new rules), and the
// runner compares their stored rows before and after it without the new
// columns, so both must be rehearsed on rows like these, not only on empty
// tables. Fake data only, written directly as the database owner (the shape
// the Gmail importer, the reply service and the worker leave behind).
// Refuses any container but bw-rehearsal-db (pinned image, internal
// network, no published port). Never the local Supabase stack, never the
// shared database.
import { spawnSync } from 'node:child_process'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'

function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', windowsHide: true })
  return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const psql = (sql) => docker(['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], sql)

const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
const [name, running, image, bindings, networks] = inspect.out.split('|')
if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
    || !['{}', 'null'].includes(bindings) || networks?.trim() !== 'bw-rehearsal-net') {
  throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
}

// One transaction: everything or nothing. Every value is made up.
const sql = String.raw`
\set ON_ERROR_STOP on
BEGIN;
DO $prior$
DECLARE
  v_inquiry uuid;
  v_in uuid := gen_random_uuid();
  v_out uuid := gen_random_uuid();
  v_jobs uuid[];
  v_hex text := encode(sha256(convert_to('prior-mail', 'UTF8')), 'hex');
BEGIN
  IF to_regclass('public.inbound_emails') IS NOT NULL THEN RAISE EXCEPTION 'Migration 2 is already applied here'; END IF;
  IF EXISTS (SELECT 1 FROM public.inquiry_messages) THEN RAISE EXCEPTION 'this copy already has messages (run once)'; END IF;
  SELECT id INTO STRICT v_inquiry FROM public.inquiries ORDER BY created_at, id LIMIT 1;
  -- A received email (Gmail import), its attachment, a staff reply sent through Gmail, an internal note.
  INSERT INTO public.inquiry_messages (id, inquiry_id, message_type, body, sender_email, recipient_email, gmail_message_id, gmail_thread_id, subject, received_at, html_body)
  VALUES (v_in, v_inquiry, 'inbound', 'Fake received email (rehearsal).', 'customer@example.test', 'mailbox@example.test', 'priorIn1', 'priorThread1', 'Fake subject', now() - interval '3 days', '<p>Fake</p>');
  INSERT INTO public.inquiry_attachments (inquiry_id, message_id, gmail_attachment_id, file_name, mime_type, size_bytes, storage_path)
  VALUES (v_inquiry, v_in, 'priorAttachment1', 'fake-plan.pdf', 'application/pdf', 2048, v_inquiry::text || '/priorIn1/' || v_hex);
  INSERT INTO public.inquiry_messages (id, inquiry_id, sender_id, message_type, body, sender_email, recipient_email, gmail_message_id, gmail_thread_id, subject)
  VALUES (v_out, v_inquiry, '${ADMIN}', 'outbound', 'Fake staff reply (rehearsal).', 'mailbox@example.test', 'customer@example.test', 'priorOut1', 'priorThread1', 'Re: Fake subject');
  INSERT INTO public.inquiry_messages (inquiry_id, sender_id, message_type, body)
  VALUES (v_inquiry, '${ADMIN}', 'internal_note', 'Fake internal note (rehearsal).');
  INSERT INTO public.gmail_reply_attempts (request_id, inquiry_id, requested_by, reply_to_message_id, payload_hash, rfc_message_id, sender_email, recipient_email,
      subject, body, requested_thread_id, in_reply_to, status, sent_gmail_message_id, sent_gmail_thread_id, outbound_message_id, sent_at)
  VALUES (gen_random_uuid(), v_inquiry, '${ADMIN}', v_in, v_hex, '<' || gen_random_uuid() || '@braunwork.invalid>', 'mailbox@example.test', 'customer@example.test',
      'Re: Fake subject', 'Fake staff reply (rehearsal).', 'priorThread1', '<fake-in@example.test>', 'sent', 'priorOut1', 'priorThread1', v_out, now() - interval '2 days');
  -- Confirmation jobs as the worker leaves them: one sent, one uncertain, one unconfirmed (the rest stay pending).
  SELECT array_agg(submission_id ORDER BY created_at, submission_id) INTO v_jobs FROM braunwork_private.inquiry_confirmation_emails WHERE status = 'pending';
  IF coalesce(array_length(v_jobs, 1), 0) < 3 THEN RAISE EXCEPTION 'this copy needs at least three pending confirmation jobs'; END IF;
  UPDATE braunwork_private.inquiry_confirmation_emails
     SET status = 'sent', recipient_name = NULL, recipient_email = NULL, send_attempts = 1, rfc_message_id = '<' || gen_random_uuid() || '@braunwork.invalid>',
         gmail_message_id = 'priorConfirm1', gmail_thread_id = 'priorConfirmThread1', sent_at = now() - interval '5 days'
   WHERE submission_id = v_jobs[1];
  UPDATE braunwork_private.inquiry_confirmation_emails
     SET status = 'uncertain', send_attempts = 1, uncertain_since = now() - interval '1 hour', rfc_message_id = '<' || gen_random_uuid() || '@braunwork.invalid>'
   WHERE submission_id = v_jobs[2];
  UPDATE braunwork_private.inquiry_confirmation_emails
     SET status = 'unconfirmed', recipient_name = NULL, recipient_email = NULL, send_attempts = 1, sent_checks = 3,
         uncertain_since = now() - interval '2 hours', rfc_message_id = '<' || gen_random_uuid() || '@braunwork.invalid>'
   WHERE submission_id = v_jobs[3];
END
$prior$;
COMMIT;
SELECT (SELECT count(*) FROM public.inquiry_messages) || ' messages, ' || (SELECT count(*) FROM public.inquiry_attachments) || ' attachment(s), '
    || (SELECT count(*) FROM public.gmail_reply_attempts) || ' Gmail reply attempt(s), jobs: '
    || (SELECT string_agg(status || ' ' || n, ', ' ORDER BY status) FROM (SELECT status, count(*) AS n FROM braunwork_private.inquiry_confirmation_emails GROUP BY status) AS s);
`
const r = psql(sql)
if (r.status !== 0) throw new Error(`prior mail history not written: ${r.err.split('\n')[0]}`)
console.log(`prior mail history written (fake): ${r.out.split('\n').at(-1)}`)
