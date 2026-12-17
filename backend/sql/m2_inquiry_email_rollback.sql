-- M2 rollback: removes everything m2_inquiry_email.sql added and puts the
-- three changed tables back exactly as before.
-- Written 2026-12-17. PROPOSED / NOT APPROVED. Never run by the
-- application; on the shared database only with the owner's approval.
--
-- It REFUSES once anything was used: any row in the five new tables, any
-- provider value in inquiry_messages, inquiry_attachments or the
-- confirmation queue. Run it BEFORE the A1 rollback (and before any C1 or
-- Migration A rollback).

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF to_regclass('public.email_reply_attempts') IS NULL OR to_regclass('public.inbound_emails') IS NULL
     OR to_regclass('public.email_delivery_events') IS NULL
     OR to_regclass('braunwork_private.inquiry_reply_codes') IS NULL
     OR to_regclass('braunwork_private.inquiry_notices') IS NULL THEN
    RAISE EXCEPTION 'M2 rollback refused: M2 is not (fully) applied.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.email_reply_attempts) OR EXISTS (SELECT 1 FROM public.inbound_emails)
     OR EXISTS (SELECT 1 FROM public.email_delivery_events)
     OR EXISTS (SELECT 1 FROM braunwork_private.inquiry_reply_codes)
     OR EXISTS (SELECT 1 FROM braunwork_private.inquiry_notices) THEN
    RAISE EXCEPTION 'M2 rollback refused: the new tables are in use.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.inquiry_messages WHERE provider IS NOT NULL OR provider_message_id IS NOT NULL
                OR rfc_message_id IS NOT NULL OR references_header IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.inquiry_attachments WHERE provider_attachment_id IS NOT NULL
                   OR gmail_attachment_id IS NULL)
     OR EXISTS (SELECT 1 FROM braunwork_private.inquiry_confirmation_emails
                 WHERE provider IS NOT NULL OR provider_message_id IS NOT NULL) THEN
    RAISE EXCEPTION 'M2 rollback refused: provider values are in use.';
  END IF;
END
$pre$;

DROP FUNCTION public.register_inquiry_reply_code(uuid, text);
DROP FUNCTION public.reserve_email_reply(uuid, uuid, uuid, text, text, text, text, text, text, text);
DROP FUNCTION public.complete_email_reply(uuid, uuid, text, timestamptz);
DROP FUNCTION public.set_email_reply_outcome(uuid, uuid, text);
DROP FUNCTION public.record_inbound_email(text, timestamptz, text, text, text, text, text, text, text, text, text, text, jsonb);
DROP FUNCTION public.add_inbound_attachment(uuid, text, text, text, bigint, text);
DROP FUNCTION public.decide_held_inbound_email(uuid, text, uuid);
DROP FUNCTION public.purge_rejected_inbound_emails(integer);
DROP FUNCTION public.record_email_delivery_event(text, text, text, timestamptz);
DROP FUNCTION public.claim_inquiry_notices(integer, integer);
DROP FUNCTION public.complete_inquiry_notice(uuid, uuid, text, text, text);
DROP FUNCTION public.claim_inquiry_confirmations_resend(integer, integer, text);
DROP FUNCTION public.complete_inquiry_confirmation_resend(uuid, uuid, text, text, text);

DROP TABLE braunwork_private.inquiry_notices;
DROP TABLE public.email_delivery_events;
DROP TABLE public.inbound_emails;
DROP TABLE public.email_reply_attempts;
DROP TABLE braunwork_private.inquiry_reply_codes;

ALTER TABLE braunwork_private.inquiry_confirmation_emails
  DROP CONSTRAINT inquiry_confirmation_sent_state,
  ADD CONSTRAINT inquiry_confirmation_sent_state CHECK (
    (status = 'sent'
       AND gmail_message_id IS NOT NULL AND gmail_thread_id IS NOT NULL AND sent_at IS NOT NULL)
    OR
    (status <> 'sent'
       AND gmail_message_id IS NULL AND gmail_thread_id IS NULL AND sent_at IS NULL));
ALTER TABLE braunwork_private.inquiry_confirmation_emails
  DROP COLUMN provider_message_id,
  DROP COLUMN provider;

ALTER TABLE public.inquiry_attachments
  DROP CONSTRAINT inquiry_attachments_message_provider_attachment_key,
  DROP CONSTRAINT inquiry_attachments_source_check;
ALTER TABLE public.inquiry_attachments ALTER COLUMN gmail_attachment_id SET NOT NULL;
ALTER TABLE public.inquiry_attachments DROP COLUMN provider_attachment_id;

ALTER TABLE public.inquiry_messages
  DROP CONSTRAINT inquiry_messages_provider_message_key,
  DROP CONSTRAINT inquiry_messages_rfc_headers_check,
  DROP CONSTRAINT inquiry_messages_provider_check;
COMMENT ON COLUMN public.inquiry_messages.provider IS NULL;
ALTER TABLE public.inquiry_messages
  DROP COLUMN references_header,
  DROP COLUMN rfc_message_id,
  DROP COLUMN provider_message_id,
  DROP COLUMN provider;

COMMIT;   -- ROLLBACK; for a dry run
