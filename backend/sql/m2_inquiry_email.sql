-- M2: Inquiry email through Resend (Migration 2 of the email plan)
-- Written 2026-12-17. PROPOSED / NOT APPROVED: needs the owner's approval
-- before it runs on the shared database (new phases of
-- tools/shared-db/apply.mjs, not written yet). Never run by the
-- application. One transaction; a dry run changes the last line to
-- ROLLBACK. Plan: docs/email-communication-plan.md (step 3).
--
-- Principle: ADDITIVE. Gmail keeps working exactly as today until the
-- owner switches providers (plan step 9). No existing function is changed,
-- renamed or dropped; no existing row is updated; nothing is backfilled.
-- A row with no provider and Gmail IDs is a Gmail row, as before.
--
-- Changes to EXISTING objects (each one checked before and after)
--   E1. public.inquiry_messages: four new optional columns (provider,
--       provider_message_id, rfc_message_id, references_header), a check
--       that provider and provider_message_id come together, and a unique
--       key on (provider, provider_message_id). Every existing row keeps
--       NULL there. Grants and policies unchanged.
--   E2. public.inquiry_attachments: one new optional column
--       (provider_attachment_id); gmail_attachment_id becomes optional,
--       replaced by a check that exactly one of the two is set (true for
--       every existing row); a unique key on (message_id,
--       provider_attachment_id). Grants and policies unchanged.
--   E3. braunwork_private.inquiry_confirmation_emails (Migration A's
--       queue): two new optional columns (provider, provider_message_id,
--       unique) and its "sent" rule, inquiry_confirmation_sent_state,
--       replaced by one that also accepts a Resend ID instead of the two
--       Gmail IDs. Same name; every existing row passes it.
--       The Migration A functions are NOT changed: the Gmail worker keeps
--       using them exactly as before.
--
-- New objects
--   N1. braunwork_private.inquiry_reply_codes: the hash (SHA-256, hex) of
--       each reply code and its inquiry. The code itself is never stored
--       (the backend derives it from a secret setting and the inquiry ID).
--   N2. public.email_reply_attempts: staff replies sent through Resend
--       (the Gmail ones stay in public.gmail_reply_attempts). No rights
--       for anyone; used only through the functions below.
--   N3. public.inbound_emails: every email received at a reply address,
--       once (unique provider ID): attached to its inquiry, or HELD for an
--       administrator to attach or reject. Administrators may read it.
--   N4. public.email_delivery_events: Resend's delivery, bounce and
--       complaint events, once each (unique event ID). Inquiry managers
--       may read them.
--   N5. braunwork_private.inquiry_notices: the "new inquiry" notice to the
--       company, one per inquiry (a small queue like the confirmations).
--   N6. Functions (SECURITY DEFINER, empty search path, EXECUTE revoked
--       from PUBLIC):
--       for the backend's service key only:
--         register_inquiry_reply_code, complete_email_reply,
--         set_email_reply_outcome, record_inbound_email,
--         add_inbound_attachment, purge_rejected_inbound_emails,
--         record_email_delivery_event, claim_inquiry_notices,
--         complete_inquiry_notice,
--         claim_inquiry_confirmations_resend,
--         complete_inquiry_confirmation_resend
--       for signed-in staff (checked inside):
--         reserve_email_reply (inquiry managers),
--         decide_held_inbound_email (administrators)
--       The two confirmation functions belong to braunwork_function_owner,
--       like Migration A's (its queue admits only that role); this needs a
--       temporary membership, removed in the same transaction, exactly as
--       Migration A did it. All others belong to the role running this.
--
-- Rules the database enforces
--   - Resend keeps a send-only-once key for 24 hours. A send whose result
--     is unknown may be repeated with the same key only within 23 hours of
--     the first uncertainty; after that it becomes "unconfirmed" and is
--     never sent again (confirmations, staff replies and notices alike).
--     For Resend this replaces Gmail's "check the Sent folder" rule.
--   - A Gmail job that may already have been sent is never picked up by
--     the Resend worker (only jobs that Resend claimed, or that were never
--     sent, are taken).
--   - A received email is attached automatically only when its reply code
--     is known AND its sender is the inquiry's email address or an email
--     contact of the inquiry's customer AND SPF or DKIM passed. Everything
--     else is held. Held emails are visible to administrators only.
--   - Rejected held emails are deleted after 30 days (the purge refuses a
--     shorter time). Attached emails keep only their details; the text
--     lives on the inquiry like any other message.
--   - No raw webhook body is stored anywhere.
--
-- Rollback: m2_inquiry_email_rollback.sql; it refuses once any new row or
-- provider value exists. Order: it runs BEFORE the A1 rollback.

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- Preflight: the expected starting state, or nothing happens.
-- ---------------------------------------------------------------------------
DO $pre$
DECLARE
  v_table regclass;
BEGIN
  IF to_regclass('public.inquiries') IS NULL OR to_regclass('public.inquiry_messages') IS NULL
     OR to_regclass('public.inquiry_attachments') IS NULL OR to_regclass('public.gmail_reply_attempts') IS NULL
     OR to_regclass('public.staff_profiles') IS NULL
     OR to_regclass('braunwork_private.inquiry_confirmation_emails') IS NULL
     OR to_regclass('public.customers') IS NULL OR to_regclass('public.customer_contacts') IS NULL
     OR to_regclass('public.activity_log') IS NULL THEN
    RAISE EXCEPTION 'M2 preflight failed: inquiries, Gmail tables, Migration A, Customers (C1) or Activity (A1) is missing.';
  END IF;
  IF to_regprocedure('public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text)') IS NULL
     OR to_regprocedure('public.claim_inquiry_confirmations(integer, integer, text)') IS NULL THEN
    RAISE EXCEPTION 'M2 preflight failed: the Migration A functions are not as expected.';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'M2 preflight failed: auth.uid() is missing.';
  END IF;
  IF to_regclass('public.email_reply_attempts') IS NOT NULL OR to_regclass('public.inbound_emails') IS NOT NULL
     OR to_regclass('public.email_delivery_events') IS NOT NULL
     OR to_regclass('braunwork_private.inquiry_reply_codes') IS NOT NULL
     OR to_regclass('braunwork_private.inquiry_notices') IS NOT NULL THEN
    RAISE EXCEPTION 'M2 preflight failed: M2 is already (partly) applied.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a
              WHERE a.attrelid IN ('public.inquiry_messages'::regclass, 'public.inquiry_attachments'::regclass,
                                   'braunwork_private.inquiry_confirmation_emails'::regclass)
                AND a.attname IN ('provider', 'provider_message_id', 'provider_attachment_id',
                                  'rfc_message_id', 'references_header')
                AND a.attrelid <> 'braunwork_private.inquiry_confirmation_emails'::regclass
                AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a
              WHERE a.attrelid = 'braunwork_private.inquiry_confirmation_emails'::regclass
                AND a.attname IN ('provider', 'provider_message_id') AND NOT a.attisdropped) THEN
    RAISE EXCEPTION 'M2 preflight failed: a provider column already exists.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a
                  WHERE a.attrelid = 'public.inquiry_attachments'::regclass
                    AND a.attname = 'gmail_attachment_id' AND a.attnotnull AND NOT a.attisdropped) THEN
    RAISE EXCEPTION 'M2 preflight failed: inquiry_attachments.gmail_attachment_id is not as expected.';
  END IF;
  IF (SELECT pg_catalog.pg_get_constraintdef(c.oid) FROM pg_catalog.pg_constraint AS c
       WHERE c.conrelid = 'braunwork_private.inquiry_confirmation_emails'::regclass
         AND c.conname = 'inquiry_confirmation_sent_state') IS NULL THEN
    RAISE EXCEPTION 'M2 preflight failed: the confirmation queue''s sent rule is missing.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public'
                AND p.proname IN ('register_inquiry_reply_code', 'reserve_email_reply', 'complete_email_reply',
                                  'set_email_reply_outcome', 'record_inbound_email', 'add_inbound_attachment',
                                  'decide_held_inbound_email', 'purge_rejected_inbound_emails',
                                  'record_email_delivery_event', 'claim_inquiry_notices', 'complete_inquiry_notice',
                                  'claim_inquiry_confirmations_resend', 'complete_inquiry_confirmation_resend')) THEN
    RAISE EXCEPTION 'M2 preflight failed: an M2 function already exists.';
  END IF;
  -- Columns and constraints can only be changed by each table's owner.
  FOREACH v_table IN ARRAY ARRAY['public.inquiry_messages'::regclass, 'public.inquiry_attachments'::regclass,
                                 'braunwork_private.inquiry_confirmation_emails'::regclass] LOOP
    IF (SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = v_table)
       <> (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user) THEN
      RAISE EXCEPTION 'M2 preflight failed: run this as the owner of %.', v_table;
    END IF;
  END LOOP;
  IF NOT (SELECT r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'M2 preflight failed: this role cannot read the tables the functions use.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'braunwork_function_owner')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    RAISE EXCEPTION 'M2 preflight failed: an expected role is missing.';
  END IF;
END
$pre$;

-- ===========================================================================
-- E1. inquiry_messages: provider columns (all optional, empty for old rows)
-- ===========================================================================
ALTER TABLE public.inquiry_messages
  ADD COLUMN provider            text,
  ADD COLUMN provider_message_id text,
  ADD COLUMN rfc_message_id      text,
  ADD COLUMN references_header   text,
  ADD CONSTRAINT inquiry_messages_provider_check CHECK (
    (provider IS NULL AND provider_message_id IS NULL)
    OR (provider = 'resend' AND provider_message_id ~ '^[A-Za-z0-9_-]{1,255}$')),
  ADD CONSTRAINT inquiry_messages_rfc_headers_check CHECK (
    (rfc_message_id IS NULL OR (char_length(rfc_message_id) BETWEEN 3 AND 998
                                AND rfc_message_id ~ '^<[^<>[:space:][:cntrl:]]+>$'))
    AND (references_header IS NULL OR (char_length(references_header) <= 4096
                                       AND references_header !~ '[[:cntrl:]]'))),
  ADD CONSTRAINT inquiry_messages_provider_message_key UNIQUE (provider, provider_message_id);

COMMENT ON COLUMN public.inquiry_messages.provider IS
  'M2: ''resend'' for messages sent or received through Resend; NULL for Gmail messages and internal notes.';

-- ===========================================================================
-- E2. inquiry_attachments: a provider attachment ID next to the Gmail one
-- ===========================================================================
ALTER TABLE public.inquiry_attachments
  ADD COLUMN provider_attachment_id text,
  ADD CONSTRAINT inquiry_attachments_source_check CHECK (
    pg_catalog.num_nonnulls(gmail_attachment_id, provider_attachment_id) = 1
    AND (provider_attachment_id IS NULL OR provider_attachment_id ~ '^[A-Za-z0-9_-]{1,255}$')),
  ADD CONSTRAINT inquiry_attachments_message_provider_attachment_key UNIQUE (message_id, provider_attachment_id);
ALTER TABLE public.inquiry_attachments ALTER COLUMN gmail_attachment_id DROP NOT NULL;

-- ===========================================================================
-- E3. The confirmation queue: a Resend ID may stand in for the Gmail IDs
-- ===========================================================================
ALTER TABLE braunwork_private.inquiry_confirmation_emails
  ADD COLUMN provider            text CHECK (provider IS NULL OR provider = 'resend'),
  ADD COLUMN provider_message_id text UNIQUE CHECK (provider_message_id ~ '^[A-Za-z0-9_-]{1,255}$');
ALTER TABLE braunwork_private.inquiry_confirmation_emails
  DROP CONSTRAINT inquiry_confirmation_sent_state,
  ADD CONSTRAINT inquiry_confirmation_sent_state CHECK (
    (status = 'sent' AND sent_at IS NOT NULL AND (
       (provider IS NULL AND gmail_message_id IS NOT NULL AND gmail_thread_id IS NOT NULL
        AND provider_message_id IS NULL)
       OR (provider = 'resend' AND provider_message_id IS NOT NULL
           AND gmail_message_id IS NULL AND gmail_thread_id IS NULL)))
    OR
    (status <> 'sent'
       AND gmail_message_id IS NULL AND gmail_thread_id IS NULL
       AND provider_message_id IS NULL AND sent_at IS NULL));

-- ===========================================================================
-- N1. Reply codes (hash only)
-- ===========================================================================
CREATE TABLE braunwork_private.inquiry_reply_codes (
  code_hash  text PRIMARY KEY CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  inquiry_id uuid NOT NULL REFERENCES public.inquiries (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inquiry_reply_codes_inquiry_idx ON braunwork_private.inquiry_reply_codes (inquiry_id);
ALTER TABLE braunwork_private.inquiry_reply_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.inquiry_reply_codes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON braunwork_private.inquiry_reply_codes FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE braunwork_private.inquiry_reply_codes IS
  'M2: SHA-256 (hex) of each reply code and its inquiry. The code itself is never stored. No rights for anyone.';

-- ===========================================================================
-- N2. Staff replies through Resend
-- ===========================================================================
CREATE TABLE public.email_reply_attempts (
  request_id          uuid PRIMARY KEY,
  inquiry_id          uuid NOT NULL REFERENCES public.inquiries (id) ON DELETE CASCADE,
  requested_by        uuid NOT NULL REFERENCES public.staff_profiles (id) ON DELETE RESTRICT,
  reply_to_message_id uuid REFERENCES public.inquiry_messages (id) ON DELETE RESTRICT,
  payload_hash        text NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  sender_email        text NOT NULL,
  recipient_email     text NOT NULL,
  subject             text NOT NULL,
  body                text NOT NULL,
  in_reply_to         text,
  references_header   text,
  status              text NOT NULL DEFAULT 'sending'
    CHECK (status IN ('sending', 'uncertain', 'failed', 'sent', 'unconfirmed')),
  uncertain_since     timestamptz,
  provider_message_id text UNIQUE CHECK (provider_message_id ~ '^[A-Za-z0-9_-]{1,255}$'),
  outbound_message_id uuid REFERENCES public.inquiry_messages (id) ON DELETE RESTRICT,
  sent_at             timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT email_reply_attempts_body_check CHECK (char_length(btrim(body)) BETWEEN 1 AND 10000),
  CONSTRAINT email_reply_attempts_subject_check CHECK (
    char_length(btrim(subject)) BETWEEN 1 AND 998 AND subject !~ '[[:cntrl:]]'),
  CONSTRAINT email_reply_attempts_email_check CHECK (
    sender_email ~* '^[^[:space:]<>@]+@[^[:space:]<>@]+$'
    AND recipient_email ~* '^[^[:space:]<>@]+@[^[:space:]<>@]+$'),
  CONSTRAINT email_reply_attempts_headers_check CHECK (
    (in_reply_to IS NULL OR (char_length(in_reply_to) BETWEEN 3 AND 998 AND in_reply_to ~ '^<[^<>[:space:][:cntrl:]]+>$'))
    AND (references_header IS NULL OR (char_length(references_header) <= 4096 AND references_header !~ '[[:cntrl:]]'))
    AND (in_reply_to IS NOT NULL OR references_header IS NULL)),
  CONSTRAINT email_reply_attempts_sent_state_check CHECK (
    (status = 'sent' AND provider_message_id IS NOT NULL AND outbound_message_id IS NOT NULL AND sent_at IS NOT NULL)
    OR (status <> 'sent' AND provider_message_id IS NULL AND outbound_message_id IS NULL AND sent_at IS NULL)),
  CONSTRAINT email_reply_attempts_uncertain_check CHECK (
    status NOT IN ('uncertain', 'unconfirmed') OR uncertain_since IS NOT NULL)
);
CREATE UNIQUE INDEX email_reply_attempts_one_pending_per_inquiry_idx
  ON public.email_reply_attempts (inquiry_id) WHERE status IN ('sending', 'uncertain');
CREATE INDEX email_reply_attempts_requested_by_idx ON public.email_reply_attempts (requested_by);
ALTER TABLE public.email_reply_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_reply_attempts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_reply_attempts FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE public.email_reply_attempts IS
  'M2: staff replies sent through Resend (request ID = send-only-once key). No rights for anyone; functions only.';

-- ===========================================================================
-- N3. Received email (attached or held)
-- ===========================================================================
CREATE TABLE public.inbound_emails (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider          text NOT NULL DEFAULT 'resend' CHECK (provider = 'resend'),
  provider_email_id text NOT NULL CHECK (provider_email_id ~ '^[A-Za-z0-9_-]{1,255}$'),
  received_at       timestamptz NOT NULL,
  sender_email      text NOT NULL CHECK (char_length(sender_email) <= 320 AND sender_email !~ '[[:space:][:cntrl:]<>]'),
  code_known        boolean NOT NULL,
  inquiry_id        uuid REFERENCES public.inquiries (id) ON DELETE CASCADE,
  subject           text NOT NULL DEFAULT '' CHECK (char_length(subject) <= 998 AND subject !~ '[[:cntrl:]]'),
  text_body         text CHECK (char_length(text_body) <= 200000),
  html_body         text CHECK (char_length(html_body) <= 1000000),
  rfc_message_id    text CHECK (rfc_message_id IS NULL OR (char_length(rfc_message_id) BETWEEN 3 AND 998
                                                           AND rfc_message_id ~ '^<[^<>[:space:][:cntrl:]]+>$')),
  references_header text CHECK (references_header IS NULL OR (char_length(references_header) <= 4096
                                                              AND references_header !~ '[[:cntrl:]]')),
  spf               text CHECK (spf IS NULL OR spf ~ '^[a-z_]{1,20}$'),
  dkim              text CHECK (dkim IS NULL OR dkim ~ '^[a-z_]{1,20}$'),
  dmarc             text CHECK (dmarc IS NULL OR dmarc ~ '^[a-z_]{1,20}$'),
  attachments       jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(attachments) = 'array'
                                                                AND jsonb_array_length(attachments) <= 20),
  status            text NOT NULL CHECK (status IN ('attached', 'held', 'rejected')),
  hold_reason       text CHECK (hold_reason IN ('unknown_code', 'unknown_sender', 'unverified_sender')),
  message_id        uuid REFERENCES public.inquiry_messages (id) ON DELETE SET NULL,
  decided_by        uuid REFERENCES public.staff_profiles (id) ON DELETE SET NULL,
  decided_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inbound_emails_provider_email_key UNIQUE (provider, provider_email_id),
  CONSTRAINT inbound_emails_code_check CHECK (code_known OR inquiry_id IS NULL OR status <> 'held'),
  CONSTRAINT inbound_emails_state_check CHECK (
    (status = 'attached' AND hold_reason IS NULL AND text_body IS NULL AND html_body IS NULL)
    OR (status = 'held' AND hold_reason IS NOT NULL AND decided_at IS NULL)
    OR (status = 'rejected' AND hold_reason IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE INDEX inbound_emails_held_idx ON public.inbound_emails (created_at) WHERE status = 'held';
CREATE INDEX inbound_emails_rejected_idx ON public.inbound_emails (decided_at) WHERE status = 'rejected';
CREATE INDEX inbound_emails_inquiry_idx ON public.inbound_emails (inquiry_id);
ALTER TABLE public.inbound_emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbound_emails FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.inbound_emails FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.inbound_emails TO authenticated;
CREATE POLICY "Administrators can view received emails" ON public.inbound_emails
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active IS TRUE AND sp.role::text = 'admin'));
COMMENT ON TABLE public.inbound_emails IS
  'M2: emails received at a reply address, once each. attached = on its inquiry (text kept there, not here); '
  'held = waits for an administrator; rejected = deleted after 30 days. Administrators read; functions write.';

-- ===========================================================================
-- N4. Delivery events
-- ===========================================================================
CREATE TABLE public.email_delivery_events (
  event_id            text PRIMARY KEY CHECK (event_id ~ '^[A-Za-z0-9_-]{1,255}$'),
  provider            text NOT NULL DEFAULT 'resend' CHECK (provider = 'resend'),
  provider_message_id text NOT NULL CHECK (provider_message_id ~ '^[A-Za-z0-9_-]{1,255}$'),
  event_type          text NOT NULL CHECK (event_type IN ('sent', 'delivered', 'delivery_delayed',
                                                          'bounced', 'complained', 'failed')),
  occurred_at         timestamptz NOT NULL,
  recorded_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_delivery_events_message_idx ON public.email_delivery_events (provider_message_id, occurred_at);
ALTER TABLE public.email_delivery_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_delivery_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_delivery_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.email_delivery_events TO authenticated;
CREATE POLICY "Inquiry managers can view delivery events" ON public.email_delivery_events
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active IS TRUE
                    AND (sp.role::text = 'admin' OR sp.can_manage_inquiries IS TRUE)));
COMMENT ON TABLE public.email_delivery_events IS
  'M2: Resend delivery events (signed webhook), once each. Inquiry managers read; functions write.';

-- ===========================================================================
-- N5. New-inquiry notices
-- ===========================================================================
CREATE TABLE braunwork_private.inquiry_notices (
  inquiry_id          uuid PRIMARY KEY REFERENCES public.inquiries (id) ON DELETE CASCADE,
  status              text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'uncertain', 'failed', 'sent', 'unconfirmed', 'rejected')),
  claim_action        text CHECK (claim_action IN ('send', 'resend')),
  lease_token         uuid,
  lease_expires_at    timestamptz,
  send_attempts       integer NOT NULL DEFAULT 0 CHECK (send_attempts >= 0),
  uncertain_since     timestamptz,
  next_attempt_at     timestamptz NOT NULL DEFAULT now(),
  provider_message_id text UNIQUE CHECK (provider_message_id ~ '^[A-Za-z0-9_-]{1,255}$'),
  sent_at             timestamptz,
  last_error_code     text CHECK (last_error_code ~ '^[A-Za-z0-9_-]{1,40}$'),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inquiry_notices_lease_state CHECK (
    (status = 'sending' AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL AND claim_action IS NOT NULL)
    OR (status <> 'sending' AND lease_token IS NULL AND lease_expires_at IS NULL AND claim_action IS NULL)),
  CONSTRAINT inquiry_notices_sent_state CHECK (
    (status = 'sent' AND provider_message_id IS NOT NULL AND sent_at IS NOT NULL)
    OR (status <> 'sent' AND provider_message_id IS NULL AND sent_at IS NULL)),
  CONSTRAINT inquiry_notices_uncertain_state CHECK (
    status NOT IN ('uncertain', 'unconfirmed') OR uncertain_since IS NOT NULL)
);
CREATE INDEX inquiry_notices_due_idx ON braunwork_private.inquiry_notices (next_attempt_at)
  WHERE status IN ('pending', 'failed', 'uncertain', 'sending');
ALTER TABLE braunwork_private.inquiry_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE braunwork_private.inquiry_notices FORCE ROW LEVEL SECURITY;
REVOKE ALL ON braunwork_private.inquiry_notices FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE braunwork_private.inquiry_notices IS
  'M2: one "new inquiry" notice per inquiry, sent through Resend to the company address the backend is set to. '
  'Only inquiries younger than 24 hours are queued. No rights for anyone; functions only.';

-- ===========================================================================
-- N6. Functions
-- ===========================================================================

-- Shared rule: may a staff member (by ID) manage inquiries?
-- (Written out in each function, as in the Gmail functions, so each one can
-- be read on its own.)

-- --- register_inquiry_reply_code -------------------------------------------
CREATE FUNCTION public.register_inquiry_reply_code(p_inquiry_id uuid, p_code_hash text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_existing uuid;
BEGIN
  IF p_inquiry_id IS NULL OR p_code_hash IS NULL OR p_code_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid reply code.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inquiries AS i WHERE i.id = p_inquiry_id) THEN
    RAISE EXCEPTION 'Inquiry not found.' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO braunwork_private.inquiry_reply_codes (code_hash, inquiry_id)
  VALUES (p_code_hash, p_inquiry_id)
  ON CONFLICT (code_hash) DO NOTHING;
  SELECT c.inquiry_id INTO v_existing
  FROM braunwork_private.inquiry_reply_codes AS c WHERE c.code_hash = p_code_hash;
  IF v_existing IS DISTINCT FROM p_inquiry_id THEN
    RAISE EXCEPTION 'Reply code belongs to another inquiry.' USING ERRCODE = '23505';
  END IF;
END;
$function$;

-- --- reserve_email_reply (signed-in inquiry managers) ----------------------
CREATE FUNCTION public.reserve_email_reply(
  p_request_id uuid, p_inquiry_id uuid, p_reply_to_message_id uuid, p_payload_hash text,
  p_sender_email text, p_recipient_email text, p_subject text, p_body text,
  p_in_reply_to text, p_references_header text)
RETURNS TABLE (request_status text, is_new boolean, sent_provider_message_id text, sent_outbound_message_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_inquiry_email text;
  v_target public.inquiry_messages%ROWTYPE;
  v_attempt public.email_reply_attempts%ROWTYPE;
  v_new boolean;
BEGIN
  IF v_actor IS NULL OR NOT EXISTS (
       SELECT 1 FROM public.staff_profiles AS sp
        WHERE sp.id = v_actor AND sp.is_active IS TRUE
          AND (sp.role::text = 'admin' OR (sp.role::text = 'staff' AND sp.can_manage_inquiries IS TRUE))) THEN
    RAISE EXCEPTION 'Inquiry management access is required' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL OR p_inquiry_id IS NULL
     OR p_payload_hash IS NULL OR p_payload_hash !~ '^[0-9a-f]{64}$'
     OR p_sender_email IS NULL OR p_sender_email !~* '^[^[:space:]<>@]+@[^[:space:]<>@]+$'
     OR p_recipient_email IS NULL OR p_recipient_email !~* '^[^[:space:]<>@]+@[^[:space:]<>@]+$'
     OR p_subject IS NULL OR char_length(btrim(p_subject)) NOT BETWEEN 1 AND 998 OR p_subject ~ '[[:cntrl:]]'
     OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 10000
     OR (p_in_reply_to IS NULL AND p_references_header IS NOT NULL) THEN
    RAISE EXCEPTION 'Reply data is invalid' USING ERRCODE = '22023';
  END IF;

  SELECT i.email INTO v_inquiry_email FROM public.inquiries AS i WHERE i.id = p_inquiry_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inquiry not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_reply_to_message_id IS NULL THEN
    IF v_inquiry_email IS NULL OR lower(p_recipient_email) <> lower(v_inquiry_email)
       OR p_in_reply_to IS NOT NULL THEN
      RAISE EXCEPTION 'A new email must go to the inquiry email address' USING ERRCODE = '22023';
    END IF;
  ELSE
    SELECT m.* INTO v_target FROM public.inquiry_messages AS m
     WHERE m.id = p_reply_to_message_id AND m.inquiry_id = p_inquiry_id
       AND m.message_type = 'inbound' AND m.sender_id IS NULL
     FOR UPDATE;
    IF NOT FOUND OR lower(COALESCE(v_target.sender_email, '')) <> lower(p_recipient_email)
       OR p_in_reply_to IS DISTINCT FROM v_target.rfc_message_id THEN
      RAISE EXCEPTION 'Reply target is invalid' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- One pending reply per inquiry, across Gmail and Resend.
  IF EXISTS (SELECT 1 FROM public.gmail_reply_attempts AS g
              WHERE g.inquiry_id = p_inquiry_id AND g.status IN ('sending', 'uncertain')) THEN
    RAISE EXCEPTION 'Another reply to this inquiry is still being sent' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.email_reply_attempts (
    request_id, inquiry_id, requested_by, reply_to_message_id, payload_hash, sender_email,
    recipient_email, subject, body, in_reply_to, references_header)
  VALUES (p_request_id, p_inquiry_id, v_actor, p_reply_to_message_id, p_payload_hash, lower(p_sender_email),
          lower(p_recipient_email), p_subject, p_body, p_in_reply_to, p_references_header)
  ON CONFLICT (request_id) DO NOTHING;
  v_new := FOUND;

  SELECT a.* INTO v_attempt FROM public.email_reply_attempts AS a WHERE a.request_id = p_request_id FOR UPDATE;
  IF NOT FOUND
     OR v_attempt.requested_by IS DISTINCT FROM v_actor
     OR v_attempt.inquiry_id IS DISTINCT FROM p_inquiry_id
     OR v_attempt.reply_to_message_id IS DISTINCT FROM p_reply_to_message_id
     OR v_attempt.payload_hash IS DISTINCT FROM p_payload_hash
     OR v_attempt.sender_email IS DISTINCT FROM lower(p_sender_email)
     OR v_attempt.recipient_email IS DISTINCT FROM lower(p_recipient_email)
     OR v_attempt.subject IS DISTINCT FROM p_subject
     OR v_attempt.body IS DISTINCT FROM p_body
     OR v_attempt.in_reply_to IS DISTINCT FROM p_in_reply_to
     OR v_attempt.references_header IS DISTINCT FROM p_references_header THEN
    RAISE EXCEPTION 'Reply request conflicts with an existing attempt' USING ERRCODE = '23505';
  END IF;

  -- A send that never reported back is treated as uncertain after 15 minutes.
  IF v_attempt.status = 'sending' AND NOT v_new AND v_attempt.updated_at < now() - interval '15 minutes' THEN
    UPDATE public.email_reply_attempts AS a
       SET status = 'uncertain', uncertain_since = COALESCE(a.uncertain_since, a.updated_at), updated_at = now()
     WHERE a.request_id = p_request_id RETURNING a.* INTO v_attempt;
  END IF;
  -- Past the send-only-once window: never sent again.
  IF v_attempt.status IN ('uncertain', 'failed') AND v_attempt.uncertain_since IS NOT NULL
     AND v_attempt.uncertain_since <= now() - interval '23 hours' THEN
    UPDATE public.email_reply_attempts AS a
       SET status = 'unconfirmed', updated_at = now()
     WHERE a.request_id = p_request_id RETURNING a.* INTO v_attempt;
  ELSIF v_attempt.status IN ('failed', 'uncertain') THEN
    -- A repeat with the same request ID: the backend sends again with the
    -- same send-only-once key, so Resend returns the first result.
    UPDATE public.email_reply_attempts AS a
       SET status = 'sending', updated_at = now()
     WHERE a.request_id = p_request_id RETURNING a.* INTO v_attempt;
    v_new := true;
  END IF;

  RETURN QUERY SELECT v_attempt.status, v_new, v_attempt.provider_message_id, v_attempt.outbound_message_id;
END;
$function$;

-- --- complete_email_reply (backend after a confirmed send) -----------------
CREATE FUNCTION public.complete_email_reply(
  p_actor_id uuid, p_request_id uuid, p_provider_message_id text, p_sent_at timestamptz)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_attempt public.email_reply_attempts%ROWTYPE;
  v_message uuid;
  v_target_refs text;
BEGIN
  IF p_actor_id IS NULL OR p_request_id IS NULL OR p_sent_at IS NULL
     OR p_provider_message_id IS NULL OR p_provider_message_id !~ '^[A-Za-z0-9_-]{1,255}$' THEN
    RAISE EXCEPTION 'Reply confirmation is invalid' USING ERRCODE = '22023';
  END IF;
  SELECT a.* INTO v_attempt FROM public.email_reply_attempts AS a WHERE a.request_id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_attempt.requested_by IS DISTINCT FROM p_actor_id THEN
    RAISE EXCEPTION 'Reply attempt was not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_attempt.status = 'sent' THEN
    IF v_attempt.provider_message_id IS DISTINCT FROM p_provider_message_id THEN
      RAISE EXCEPTION 'Reply confirmation conflicts with stored data' USING ERRCODE = '23505';
    END IF;
    RETURN v_attempt.outbound_message_id;
  END IF;
  IF v_attempt.status NOT IN ('sending', 'uncertain') THEN
    RAISE EXCEPTION 'Reply cannot be completed' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.inquiry_messages (
    inquiry_id, sender_id, message_type, body, sender_email, recipient_email, subject,
    received_at, provider, provider_message_id, references_header)
  VALUES (v_attempt.inquiry_id, p_actor_id, 'outbound', v_attempt.body, v_attempt.sender_email,
          v_attempt.recipient_email, v_attempt.subject, p_sent_at, 'resend', p_provider_message_id,
          v_attempt.references_header)
  RETURNING id INTO v_message;

  UPDATE public.email_reply_attempts AS a
     SET status = 'sent', provider_message_id = p_provider_message_id, outbound_message_id = v_message,
         sent_at = p_sent_at, updated_at = now()
   WHERE a.request_id = p_request_id;
  RETURN v_message;
END;
$function$;

-- --- set_email_reply_outcome ------------------------------------------------
CREATE FUNCTION public.set_email_reply_outcome(p_actor_id uuid, p_request_id uuid, p_outcome text)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_attempt public.email_reply_attempts%ROWTYPE;
BEGIN
  IF p_actor_id IS NULL OR p_request_id IS NULL OR p_outcome IS NULL
     OR p_outcome NOT IN ('failed', 'uncertain') THEN
    RAISE EXCEPTION 'Reply outcome is invalid' USING ERRCODE = '22023';
  END IF;
  SELECT a.* INTO v_attempt FROM public.email_reply_attempts AS a WHERE a.request_id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_attempt.requested_by IS DISTINCT FROM p_actor_id THEN
    RAISE EXCEPTION 'Reply attempt was not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_attempt.status = 'sending' THEN
    UPDATE public.email_reply_attempts AS a
       SET status = p_outcome,
           -- failed = Resend refused it (nothing sent); uncertain = unknown.
           uncertain_since = CASE WHEN p_outcome = 'uncertain' THEN COALESCE(a.uncertain_since, now())
                                  ELSE a.uncertain_since END,
           updated_at = now()
     WHERE a.request_id = p_request_id RETURNING a.* INTO v_attempt;
  END IF;
  RETURN v_attempt.status;
END;
$function$;

-- --- record_inbound_email ---------------------------------------------------
CREATE FUNCTION public.record_inbound_email(
  p_provider_email_id text, p_received_at timestamptz, p_sender_email text, p_code_hash text,
  p_subject text, p_text_body text, p_html_body text, p_rfc_message_id text, p_references_header text,
  p_spf text, p_dkim text, p_dmarc text, p_attachments jsonb DEFAULT '[]'::jsonb)
RETURNS TABLE (inbound_id uuid, inbound_status text, inbound_inquiry_id uuid, inbound_message_id uuid, is_new boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_row public.inbound_emails%ROWTYPE;
  v_inquiry public.inquiries%ROWTYPE;
  v_code_known boolean := false;
  v_sender text := lower(btrim(COALESCE(p_sender_email, '')));
  v_reason text;
  v_message uuid;
BEGIN
  IF p_provider_email_id IS NULL OR p_provider_email_id !~ '^[A-Za-z0-9_-]{1,255}$'
     OR p_received_at IS NULL OR v_sender = ''
     OR (p_code_hash IS NOT NULL AND p_code_hash !~ '^[0-9a-f]{64}$')
     OR p_attachments IS NULL OR jsonb_typeof(p_attachments) <> 'array' THEN
    RAISE EXCEPTION 'Received email data is invalid' USING ERRCODE = '22023';
  END IF;

  -- Once only: a repeated webhook or the regular check changes nothing.
  SELECT e.* INTO v_row FROM public.inbound_emails AS e
   WHERE e.provider = 'resend' AND e.provider_email_id = p_provider_email_id;
  IF FOUND THEN
    RETURN QUERY SELECT v_row.id, v_row.status, v_row.inquiry_id, v_row.message_id, false;
    RETURN;
  END IF;

  IF p_code_hash IS NOT NULL THEN
    SELECT i.* INTO v_inquiry FROM braunwork_private.inquiry_reply_codes AS c
      JOIN public.inquiries AS i ON i.id = c.inquiry_id
     WHERE c.code_hash = p_code_hash;
    v_code_known := FOUND;
  END IF;

  IF NOT v_code_known THEN
    v_reason := 'unknown_code';
  ELSIF NOT (v_sender = lower(btrim(v_inquiry.email))
             OR (v_inquiry.customer_id IS NOT NULL AND EXISTS (
                   SELECT 1 FROM public.customer_contacts AS cc
                    WHERE cc.customer_id = v_inquiry.customer_id AND cc.kind = 'email'
                      AND cc.normalized = v_sender))) THEN
    v_reason := 'unknown_sender';
  ELSIF COALESCE(p_spf, '') <> 'pass' AND COALESCE(p_dkim, '') <> 'pass' THEN
    v_reason := 'unverified_sender';
  END IF;

  IF v_reason IS NULL THEN
    INSERT INTO public.inquiry_messages (
      inquiry_id, sender_id, message_type, body, sender_email, subject, received_at, html_body,
      provider, provider_message_id, rfc_message_id, references_header)
    VALUES (v_inquiry.id, NULL, 'inbound', COALESCE(p_text_body, ''), v_sender, COALESCE(p_subject, ''),
            p_received_at, p_html_body, 'resend', p_provider_email_id, p_rfc_message_id, p_references_header)
    RETURNING id INTO v_message;
  END IF;

  INSERT INTO public.inbound_emails (
    provider_email_id, received_at, sender_email, code_known, inquiry_id, subject, text_body, html_body,
    rfc_message_id, references_header, spf, dkim, dmarc, attachments, status, hold_reason, message_id)
  VALUES (p_provider_email_id, p_received_at, v_sender, v_code_known,
          CASE WHEN v_code_known THEN v_inquiry.id END, COALESCE(p_subject, ''),
          CASE WHEN v_reason IS NULL THEN NULL ELSE p_text_body END,
          CASE WHEN v_reason IS NULL THEN NULL ELSE p_html_body END,
          p_rfc_message_id, p_references_header, p_spf, p_dkim, p_dmarc, p_attachments,
          CASE WHEN v_reason IS NULL THEN 'attached' ELSE 'held' END, v_reason, v_message)
  RETURNING * INTO v_row;

  RETURN QUERY SELECT v_row.id, v_row.status, v_row.inquiry_id, v_row.message_id, true;
END;
$function$;

-- --- add_inbound_attachment -------------------------------------------------
CREATE FUNCTION public.add_inbound_attachment(
  p_message_id uuid, p_provider_attachment_id text, p_file_name text, p_mime_type text,
  p_size_bytes bigint, p_storage_key text)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_message public.inquiry_messages%ROWTYPE;
  v_id uuid;
BEGIN
  IF p_message_id IS NULL OR p_provider_attachment_id IS NULL
     OR p_storage_key IS NULL OR p_storage_key !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Attachment data is invalid' USING ERRCODE = '22023';
  END IF;
  SELECT m.* INTO v_message FROM public.inquiry_messages AS m
   WHERE m.id = p_message_id AND m.message_type = 'inbound' AND m.provider = 'resend';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT count(*) FROM public.inquiry_attachments AS a WHERE a.message_id = p_message_id) >= 10
     AND NOT EXISTS (SELECT 1 FROM public.inquiry_attachments AS a
                      WHERE a.message_id = p_message_id AND a.provider_attachment_id = p_provider_attachment_id) THEN
    RAISE EXCEPTION 'Too many attachments' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.inquiry_attachments (
    inquiry_id, message_id, provider_attachment_id, file_name, mime_type, size_bytes, storage_path)
  VALUES (v_message.inquiry_id, p_message_id, p_provider_attachment_id, p_file_name, p_mime_type, p_size_bytes,
          v_message.inquiry_id::text || '/' || v_message.provider_message_id || '/' || p_storage_key)
  ON CONFLICT (message_id, provider_attachment_id) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT a.id INTO v_id FROM public.inquiry_attachments AS a
     WHERE a.message_id = p_message_id AND a.provider_attachment_id = p_provider_attachment_id
       AND a.file_name = p_file_name AND a.mime_type = p_mime_type AND a.size_bytes = p_size_bytes
       AND a.storage_path = v_message.inquiry_id::text || '/' || v_message.provider_message_id || '/' || p_storage_key;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Attachment conflicts with stored data' USING ERRCODE = '23505';
    END IF;
  END IF;
  RETURN v_id;
END;
$function$;

-- --- decide_held_inbound_email (administrators) ----------------------------
CREATE FUNCTION public.decide_held_inbound_email(p_inbound_id uuid, p_decision text, p_inquiry_id uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_row public.inbound_emails%ROWTYPE;
  v_target uuid;
  v_message uuid;
BEGIN
  IF v_actor IS NULL OR NOT EXISTS (
       SELECT 1 FROM public.staff_profiles AS sp
        WHERE sp.id = v_actor AND sp.is_active IS TRUE AND sp.role::text = 'admin') THEN
    RAISE EXCEPTION 'Administrator access is required' USING ERRCODE = '42501';
  END IF;
  IF p_inbound_id IS NULL OR p_decision IS NULL OR p_decision NOT IN ('attach', 'reject')
     OR (p_decision = 'reject' AND p_inquiry_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Decision is invalid' USING ERRCODE = '22023';
  END IF;
  SELECT e.* INTO v_row FROM public.inbound_emails AS e WHERE e.id = p_inbound_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Received email not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_row.status <> 'held' THEN
    RAISE EXCEPTION 'This email was already decided' USING ERRCODE = '23505';
  END IF;

  IF p_decision = 'reject' THEN
    UPDATE public.inbound_emails AS e
       SET status = 'rejected', decided_by = v_actor, decided_at = now()
     WHERE e.id = p_inbound_id;
    RETURN NULL;
  END IF;

  v_target := COALESCE(p_inquiry_id, v_row.inquiry_id);
  IF v_target IS NULL OR NOT EXISTS (SELECT 1 FROM public.inquiries AS i WHERE i.id = v_target) THEN
    RAISE EXCEPTION 'Choose the inquiry to attach it to' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.inquiry_messages (
    inquiry_id, sender_id, message_type, body, sender_email, subject, received_at, html_body,
    provider, provider_message_id, rfc_message_id, references_header)
  VALUES (v_target, NULL, 'inbound', COALESCE(v_row.text_body, ''), v_row.sender_email, v_row.subject,
          v_row.received_at, v_row.html_body, 'resend', v_row.provider_email_id, v_row.rfc_message_id,
          v_row.references_header)
  RETURNING id INTO v_message;
  UPDATE public.inbound_emails AS e
     SET status = 'attached', hold_reason = NULL, text_body = NULL, html_body = NULL,
         inquiry_id = v_target, message_id = v_message, decided_by = v_actor, decided_at = now()
   WHERE e.id = p_inbound_id;
  RETURN v_message;
END;
$function$;

-- --- purge_rejected_inbound_emails ------------------------------------------
CREATE FUNCTION public.purge_rejected_inbound_emails(p_retention_days integer)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF p_retention_days IS NULL OR p_retention_days NOT BETWEEN 30 AND 3650 THEN
    RAISE EXCEPTION 'Retention must be 30 to 3650 days' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.inbound_emails AS e
   WHERE e.status = 'rejected' AND e.decided_at < now() - pg_catalog.make_interval(days => p_retention_days);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

-- --- record_email_delivery_event --------------------------------------------
CREATE FUNCTION public.record_email_delivery_event(
  p_event_id text, p_provider_message_id text, p_event_type text, p_occurred_at timestamptz)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF p_event_id IS NULL OR p_event_id !~ '^[A-Za-z0-9_-]{1,255}$'
     OR p_provider_message_id IS NULL OR p_provider_message_id !~ '^[A-Za-z0-9_-]{1,255}$'
     OR p_event_type IS NULL
     OR p_event_type NOT IN ('sent', 'delivered', 'delivery_delayed', 'bounced', 'complained', 'failed')
     OR p_occurred_at IS NULL THEN
    RAISE EXCEPTION 'Delivery event is invalid' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.email_delivery_events (event_id, provider_message_id, event_type, occurred_at)
  VALUES (p_event_id, p_provider_message_id, p_event_type, p_occurred_at)
  ON CONFLICT (event_id) DO NOTHING;
  RETURN FOUND;
END;
$function$;

-- --- claim_inquiry_notices --------------------------------------------------
CREATE FUNCTION public.claim_inquiry_notices(p_limit integer, p_lease_seconds integer)
RETURNS TABLE (notice_inquiry_id uuid, notice_lease_token uuid, notice_action text,
               inquiry_name text, inquiry_category text, inquiry_subject text, inquiry_created_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20
     OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 900 THEN
    RAISE EXCEPTION 'Invalid notice claim request.' USING ERRCODE = '22023';
  END IF;

  -- Queue new inquiries (younger than 24 hours; never older ones).
  INSERT INTO braunwork_private.inquiry_notices (inquiry_id)
  SELECT i.id FROM public.inquiries AS i
   WHERE i.created_at >= now() - interval '24 hours'
  ON CONFLICT (inquiry_id) DO NOTHING;

  -- Past the send-only-once window: never sent again.
  UPDATE braunwork_private.inquiry_notices AS n
     SET status = 'unconfirmed',
         uncertain_since = COALESCE(n.uncertain_since, n.lease_expires_at),
         claim_action = NULL, lease_token = NULL, lease_expires_at = NULL,
         last_error_code = 'IDEMPOTENCY_WINDOW_PASSED', updated_at = now()
   WHERE n.inquiry_id IN (
     SELECT x.inquiry_id FROM braunwork_private.inquiry_notices AS x
      WHERE COALESCE(x.uncertain_since, CASE WHEN x.status = 'sending' THEN x.lease_expires_at END)
              <= now() - interval '23 hours'
        AND (x.status IN ('uncertain', 'failed', 'pending')
             OR (x.status = 'sending' AND x.lease_expires_at < now()))
      FOR UPDATE SKIP LOCKED);

  RETURN QUERY
  WITH candidates AS (
    SELECT n.inquiry_id FROM braunwork_private.inquiry_notices AS n
     WHERE (n.status IN ('pending', 'failed', 'uncertain') AND n.next_attempt_at <= now())
        OR (n.status = 'sending' AND n.lease_expires_at < now())
     ORDER BY n.next_attempt_at
     LIMIT p_limit
     FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE braunwork_private.inquiry_notices AS n
       SET claim_action = CASE WHEN n.status IN ('pending', 'failed') AND n.uncertain_since IS NULL
                               THEN 'send' ELSE 'resend' END,
           uncertain_since = CASE WHEN n.status = 'sending' THEN COALESCE(n.uncertain_since, n.lease_expires_at)
                                  ELSE n.uncertain_since END,
           status = 'sending',
           lease_token = gen_random_uuid(),
           lease_expires_at = now() + pg_catalog.make_interval(secs => p_lease_seconds),
           updated_at = now()
      FROM candidates AS c
     WHERE n.inquiry_id = c.inquiry_id
    RETURNING n.inquiry_id, n.lease_token, n.claim_action
  )
  SELECT c.inquiry_id, c.lease_token, c.claim_action, i.name, i.category, i.subject, i.created_at
    FROM claimed AS c JOIN public.inquiries AS i ON i.id = c.inquiry_id;
END;
$function$;

-- --- complete_inquiry_notice ------------------------------------------------
CREATE FUNCTION public.complete_inquiry_notice(
  p_inquiry_id uuid, p_lease_token uuid, p_outcome text,
  p_provider_message_id text DEFAULT NULL, p_error_code text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_job braunwork_private.inquiry_notices%ROWTYPE;
  v_sends integer;
  v_status text;
BEGIN
  IF p_inquiry_id IS NULL OR p_lease_token IS NULL OR p_outcome IS NULL
     OR p_outcome NOT IN ('sent', 'failed', 'uncertain', 'retry_later')
     OR (p_outcome = 'sent' AND (p_provider_message_id IS NULL OR p_provider_message_id !~ '^[A-Za-z0-9_-]{1,255}$'))
     OR (p_outcome <> 'sent' AND p_provider_message_id IS NOT NULL)
     OR (p_error_code IS NOT NULL AND p_error_code !~ '^[A-Za-z0-9_-]{1,40}$') THEN
    RAISE EXCEPTION 'Invalid notice outcome.' USING ERRCODE = '22023';
  END IF;
  SELECT n.* INTO v_job FROM braunwork_private.inquiry_notices AS n
   WHERE n.inquiry_id = p_inquiry_id AND n.status = 'sending' AND n.lease_token = p_lease_token
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  v_sends := v_job.send_attempts + CASE WHEN p_outcome IN ('sent', 'failed', 'uncertain') THEN 1 ELSE 0 END;
  v_status := CASE
    WHEN p_outcome = 'sent' THEN 'sent'
    WHEN p_outcome = 'uncertain' THEN 'uncertain'
    WHEN p_outcome = 'failed' AND v_sends >= 5 THEN 'rejected'
    WHEN p_outcome = 'failed' THEN 'failed'
    WHEN v_job.uncertain_since IS NOT NULL THEN 'uncertain'
    ELSE 'pending' END;
  UPDATE braunwork_private.inquiry_notices AS n
     SET status = v_status,
         send_attempts = v_sends,
         uncertain_since = CASE WHEN p_outcome = 'uncertain' THEN COALESCE(n.uncertain_since, now())
                                ELSE n.uncertain_since END,
         next_attempt_at = now() + LEAST(interval '1 hour', interval '1 minute' * power(2, LEAST(v_sends, 6))),
         provider_message_id = p_provider_message_id,
         sent_at = CASE WHEN v_status = 'sent' THEN now() END,
         last_error_code = p_error_code,
         claim_action = NULL, lease_token = NULL, lease_expires_at = NULL,
         updated_at = now()
   WHERE n.inquiry_id = p_inquiry_id;
  RETURN true;
END;
$function$;

-- --- claim_inquiry_confirmations_resend (owner: braunwork_function_owner) ---
-- Like Migration A's claim, with three differences: it marks the job as a
-- Resend job; it takes an unsure job only if Resend handled it (a Gmail job
-- that may have been sent is left to the Gmail check); and an unsure job
-- older than 23 hours becomes "unconfirmed" instead of being sent again.
CREATE FUNCTION public.claim_inquiry_confirmations_resend(
  p_limit integer, p_lease_seconds integer, p_message_id_domain text)
RETURNS TABLE (job_submission_id uuid, job_lease_token uuid, job_action text, job_rfc_message_id text,
               job_recipient_name text, job_recipient_email text, job_inquiry_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20
     OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 900
     OR p_message_id_domain IS NULL
     OR pg_catalog.char_length(p_message_id_domain) NOT BETWEEN 3 AND 253
     OR pg_catalog.lower(p_message_id_domain)
        !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' THEN
    RAISE EXCEPTION 'Invalid confirmation claim request.' USING ERRCODE = '22023';
  END IF;

  -- Same clean-up as Migration A's claim: deleted inquiry, older than 30 days.
  UPDATE braunwork_private.inquiry_confirmation_emails AS j
     SET status = 'cancelled', recipient_name = NULL, recipient_email = NULL,
         claim_action = NULL, lease_token = NULL, lease_expires_at = NULL,
         last_error_code = 'INQUIRY_DELETED', updated_at = pg_catalog.now()
   WHERE j.submission_id IN (
     SELECT x.submission_id FROM braunwork_private.inquiry_confirmation_emails AS x
      WHERE x.inquiry_id IS NULL
        AND (x.status IN ('pending', 'failed', 'uncertain')
             OR (x.status = 'sending' AND x.lease_expires_at < pg_catalog.now()))
      FOR UPDATE SKIP LOCKED);
  UPDATE braunwork_private.inquiry_confirmation_emails AS j
     SET status = 'expired', recipient_name = NULL, recipient_email = NULL,
         claim_action = NULL, lease_token = NULL, lease_expires_at = NULL,
         last_error_code = CASE WHEN j.status IN ('uncertain', 'sending') OR j.uncertain_since IS NOT NULL
                                THEN 'UNCONFIRMED' ELSE 'NOT_SENT' END,
         updated_at = pg_catalog.now()
   WHERE j.submission_id IN (
     SELECT x.submission_id FROM braunwork_private.inquiry_confirmation_emails AS x
      WHERE x.created_at < pg_catalog.now() - interval '30 days'
        AND (x.status IN ('pending', 'failed', 'uncertain')
             OR (x.status = 'sending' AND x.lease_expires_at < pg_catalog.now()))
      FOR UPDATE SKIP LOCKED);

  -- Resend's send-only-once key lasts 24 hours: after 23 hours of
  -- uncertainty a Resend job is never sent again.
  UPDATE braunwork_private.inquiry_confirmation_emails AS j
     SET status = 'unconfirmed', recipient_name = NULL, recipient_email = NULL,
         uncertain_since = COALESCE(j.uncertain_since, j.lease_expires_at),
         claim_action = NULL, lease_token = NULL, lease_expires_at = NULL,
         last_error_code = 'IDEMPOTENCY_WINDOW_PASSED', updated_at = pg_catalog.now()
   WHERE j.submission_id IN (
     SELECT x.submission_id FROM braunwork_private.inquiry_confirmation_emails AS x
      WHERE x.provider = 'resend'
        AND COALESCE(x.uncertain_since, CASE WHEN x.status = 'sending' THEN x.lease_expires_at END)
              <= pg_catalog.now() - interval '23 hours'
        AND (x.status IN ('pending', 'failed', 'uncertain')
             OR (x.status = 'sending' AND x.lease_expires_at < pg_catalog.now()))
      FOR UPDATE SKIP LOCKED);

  RETURN QUERY
  WITH candidates AS (
    SELECT j.submission_id FROM braunwork_private.inquiry_confirmation_emails AS j
     WHERE j.inquiry_id IS NOT NULL
       AND j.created_at >= pg_catalog.now() - interval '30 days'
       AND (
         -- never sent by anyone, or refused by Resend: safe to send
         (j.status IN ('pending', 'failed') AND j.next_attempt_at <= pg_catalog.now()
            AND (j.uncertain_since IS NULL OR j.provider = 'resend'))
         -- unsure, but Resend handled it: repeat with the same key
         OR (j.status = 'uncertain' AND j.provider = 'resend' AND j.next_attempt_at <= pg_catalog.now())
         OR (j.status = 'sending' AND j.provider = 'resend' AND j.lease_expires_at < pg_catalog.now()))
     ORDER BY j.next_attempt_at
     LIMIT p_limit
     FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE braunwork_private.inquiry_confirmation_emails AS j
       SET provider = 'resend',
           claim_action = CASE WHEN j.status IN ('pending', 'failed') AND j.uncertain_since IS NULL
                               THEN 'send' ELSE 'reconcile' END,
           uncertain_since = CASE WHEN j.status = 'sending' THEN COALESCE(j.uncertain_since, j.lease_expires_at)
                                  ELSE j.uncertain_since END,
           status = 'sending',
           lease_token = pg_catalog.gen_random_uuid(),
           lease_expires_at = pg_catalog.now() + pg_catalog.make_interval(secs => p_lease_seconds),
           rfc_message_id = COALESCE(j.rfc_message_id,
             '<' || j.submission_id::text || '@' || pg_catalog.lower(p_message_id_domain) || '>'),
           updated_at = pg_catalog.now()
      FROM candidates AS c
     WHERE j.submission_id = c.submission_id
    RETURNING j.submission_id, j.lease_token, j.claim_action, j.rfc_message_id,
              j.recipient_name, j.recipient_email, j.inquiry_id
  )
  SELECT c.submission_id, c.lease_token, c.claim_action, c.rfc_message_id,
         c.recipient_name, c.recipient_email, c.inquiry_id
    FROM claimed AS c;
END;
$function$;

-- --- complete_inquiry_confirmation_resend (owner: braunwork_function_owner) -
CREATE FUNCTION public.complete_inquiry_confirmation_resend(
  p_submission_id uuid, p_lease_token uuid, p_outcome text,
  p_provider_message_id text DEFAULT NULL, p_error_code text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_job     braunwork_private.inquiry_confirmation_emails%ROWTYPE;
  v_sends   integer;
  v_retries integer;
  v_status  text;
BEGIN
  -- Outcomes: sent | failed (refused, nothing sent) | uncertain (unknown)
  --           retry_later (nothing sent, or Resend unreachable before sending)
  IF p_submission_id IS NULL OR p_lease_token IS NULL OR p_outcome IS NULL
     OR p_outcome NOT IN ('sent', 'failed', 'uncertain', 'retry_later')
     OR (p_outcome = 'sent' AND (p_provider_message_id IS NULL
                                 OR p_provider_message_id !~ '^[A-Za-z0-9_-]{1,255}$'))
     OR (p_outcome <> 'sent' AND p_provider_message_id IS NOT NULL)
     OR (p_error_code IS NOT NULL AND p_error_code !~ '^[A-Za-z0-9_-]{1,40}$') THEN
    RAISE EXCEPTION 'Invalid confirmation outcome.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_job FROM braunwork_private.inquiry_confirmation_emails AS j
   WHERE j.submission_id = p_submission_id AND j.status = 'sending'
     AND j.lease_token = p_lease_token AND j.provider = 'resend'
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_sends := v_job.send_attempts + CASE WHEN p_outcome IN ('sent', 'failed', 'uncertain') THEN 1 ELSE 0 END;
  v_retries := CASE WHEN p_outcome = 'retry_later' THEN v_job.retry_count + 1 ELSE 0 END;
  v_status := CASE
    WHEN p_outcome = 'sent' THEN 'sent'
    WHEN p_outcome = 'uncertain' THEN 'uncertain'
    WHEN p_outcome = 'failed' AND v_sends >= 5 THEN 'rejected'
    WHEN p_outcome = 'failed' THEN 'failed'
    WHEN v_job.claim_action = 'send' AND v_job.uncertain_since IS NULL THEN 'pending'
    ELSE 'uncertain' END;

  UPDATE braunwork_private.inquiry_confirmation_emails AS j
     SET status = v_status,
         recipient_name  = CASE WHEN v_status IN ('sent', 'rejected') THEN NULL ELSE j.recipient_name END,
         recipient_email = CASE WHEN v_status IN ('sent', 'rejected') THEN NULL ELSE j.recipient_email END,
         send_attempts = v_sends,
         retry_count = v_retries,
         uncertain_since = CASE WHEN p_outcome = 'uncertain' THEN COALESCE(j.uncertain_since, pg_catalog.now())
                                ELSE j.uncertain_since END,
         next_attempt_at = pg_catalog.now() + LEAST(interval '1 hour', interval '1 minute' * pg_catalog.power(
           2::double precision, LEAST(CASE WHEN p_outcome = 'failed' THEN v_sends ELSE v_retries END, 6)::double precision)),
         provider_message_id = p_provider_message_id,
         sent_at = CASE WHEN v_status = 'sent' THEN pg_catalog.now() END,
         last_error_code = p_error_code,
         claim_action = NULL, lease_token = NULL, lease_expires_at = NULL,
         updated_at = pg_catalog.now()
   WHERE j.submission_id = p_submission_id;
  RETURN true;
END;
$function$;

-- --- Rights -----------------------------------------------------------------
REVOKE ALL ON FUNCTION
  public.register_inquiry_reply_code(uuid, text),
  public.reserve_email_reply(uuid, uuid, uuid, text, text, text, text, text, text, text),
  public.complete_email_reply(uuid, uuid, text, timestamptz),
  public.set_email_reply_outcome(uuid, uuid, text),
  public.record_inbound_email(text, timestamptz, text, text, text, text, text, text, text, text, text, text, jsonb),
  public.add_inbound_attachment(uuid, text, text, text, bigint, text),
  public.decide_held_inbound_email(uuid, text, uuid),
  public.purge_rejected_inbound_emails(integer),
  public.record_email_delivery_event(text, text, text, timestamptz),
  public.claim_inquiry_notices(integer, integer),
  public.complete_inquiry_notice(uuid, uuid, text, text, text),
  public.claim_inquiry_confirmations_resend(integer, integer, text),
  public.complete_inquiry_confirmation_resend(uuid, uuid, text, text, text)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
  public.register_inquiry_reply_code(uuid, text),
  public.complete_email_reply(uuid, uuid, text, timestamptz),
  public.set_email_reply_outcome(uuid, uuid, text),
  public.record_inbound_email(text, timestamptz, text, text, text, text, text, text, text, text, text, text, jsonb),
  public.add_inbound_attachment(uuid, text, text, text, bigint, text),
  public.purge_rejected_inbound_emails(integer),
  public.record_email_delivery_event(text, text, text, timestamptz),
  public.claim_inquiry_notices(integer, integer),
  public.complete_inquiry_notice(uuid, uuid, text, text, text),
  public.claim_inquiry_confirmations_resend(integer, integer, text),
  public.complete_inquiry_confirmation_resend(uuid, uuid, text, text, text)
TO service_role;

GRANT EXECUTE ON FUNCTION
  public.reserve_email_reply(uuid, uuid, uuid, text, text, text, text, text, text, text),
  public.decide_held_inbound_email(uuid, text, uuid)
TO authenticated;

-- --- The two confirmation functions belong to braunwork_function_owner -----
-- Temporary access, removed below in the same transaction (as Migration A).
DO $temp_access$
DECLARE
  v_owner  oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me     oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_before text;
BEGIN
  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
    INTO v_before
    FROM pg_catalog.pg_auth_members AS m
   WHERE m.roleid = v_owner AND m.member = v_me;
  PERFORM pg_catalog.set_config('braunwork.m2_membership_before', v_before, true);

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
              WHERE m.roleid = v_owner AND m.member = v_me AND m.grantor = v_me) THEN
    RAISE EXCEPTION 'A membership granted by % already exists; not modifying it.', current_user;
  END IF;
  IF pg_catalog.pg_has_role(current_user, 'braunwork_function_owner', 'SET') THEN
    PERFORM pg_catalog.set_config('braunwork.m2_revoke_membership', 'off', true);
  ELSE
    EXECUTE pg_catalog.format('GRANT braunwork_function_owner TO %I WITH INHERIT FALSE, SET TRUE', current_user);
    PERFORM pg_catalog.set_config('braunwork.m2_revoke_membership', 'on', true);
  END IF;
  IF pg_catalog.has_schema_privilege('braunwork_function_owner', 'public', 'CREATE') THEN
    PERFORM pg_catalog.set_config('braunwork.m2_revoke_create', 'off', true);
  ELSE
    EXECUTE 'GRANT CREATE ON SCHEMA public TO braunwork_function_owner';
    PERFORM pg_catalog.set_config('braunwork.m2_revoke_create', 'on', true);
  END IF;
END
$temp_access$;

ALTER FUNCTION public.claim_inquiry_confirmations_resend(integer, integer, text)
  OWNER TO braunwork_function_owner;
ALTER FUNCTION public.complete_inquiry_confirmation_resend(uuid, uuid, text, text, text)
  OWNER TO braunwork_function_owner;

DO $temp_access_end$
DECLARE
  v_owner oid := 'braunwork_function_owner'::pg_catalog.regrole;
  v_me    oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_after text;
BEGIN
  IF pg_catalog.current_setting('braunwork.m2_revoke_create') = 'on' THEN
    EXECUTE 'REVOKE CREATE ON SCHEMA public FROM braunwork_function_owner';
  END IF;
  IF pg_catalog.current_setting('braunwork.m2_revoke_membership') = 'on' THEN
    EXECUTE pg_catalog.format('REVOKE braunwork_function_owner FROM %I GRANTED BY %I', current_user, current_user);
  END IF;
  SELECT COALESCE(pg_catalog.string_agg(
           pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
           ',' ORDER BY m.grantor), '')
    INTO v_after
    FROM pg_catalog.pg_auth_members AS m
   WHERE m.roleid = v_owner AND m.member = v_me;
  IF v_after IS DISTINCT FROM pg_catalog.current_setting('braunwork.m2_membership_before') THEN
    RAISE EXCEPTION 'Membership of % in braunwork_function_owner changed; aborting.', current_user;
  END IF;
END
$temp_access_end$;

-- ---------------------------------------------------------------------------
-- Post-checks: exactly as designed, or everything is undone.
-- ---------------------------------------------------------------------------
DO $post$
DECLARE
  v_fn text;
  v_role text;
  v_t regclass;
  v_any boolean;
  v_svc text[] := ARRAY[
    'public.register_inquiry_reply_code(uuid, text)',
    'public.complete_email_reply(uuid, uuid, text, timestamp with time zone)',
    'public.set_email_reply_outcome(uuid, uuid, text)',
    'public.record_inbound_email(text, timestamp with time zone, text, text, text, text, text, text, text, text, text, text, jsonb)',
    'public.add_inbound_attachment(uuid, text, text, text, bigint, text)',
    'public.purge_rejected_inbound_emails(integer)',
    'public.record_email_delivery_event(text, text, text, timestamp with time zone)',
    'public.claim_inquiry_notices(integer, integer)',
    'public.complete_inquiry_notice(uuid, uuid, text, text, text)',
    'public.claim_inquiry_confirmations_resend(integer, integer, text)',
    'public.complete_inquiry_confirmation_resend(uuid, uuid, text, text, text)'];
  v_auth text[] := ARRAY[
    'public.reserve_email_reply(uuid, uuid, uuid, text, text, text, text, text, text, text)',
    'public.decide_held_inbound_email(uuid, text, uuid)'];
BEGIN
  FOREACH v_fn IN ARRAY v_svc || v_auth LOOP
    IF to_regprocedure(v_fn) IS NULL THEN
      RAISE EXCEPTION 'M2 post-check failed: % is missing.', v_fn;
    END IF;
    IF NOT (SELECT p.prosecdef FROM pg_catalog.pg_proc AS p WHERE p.oid = to_regprocedure(v_fn))
       OR (SELECT p.proconfig FROM pg_catalog.pg_proc AS p WHERE p.oid = to_regprocedure(v_fn))
          IS DISTINCT FROM ARRAY['search_path=""'] THEN
      RAISE EXCEPTION 'M2 post-check failed: % is not SECURITY DEFINER with an empty search path.', v_fn;
    END IF;
    IF pg_catalog.has_function_privilege('anon', v_fn, 'EXECUTE')
       OR pg_catalog.has_function_privilege('public', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'M2 post-check failed: anon or PUBLIC may run %.', v_fn;
    END IF;
  END LOOP;
  FOREACH v_fn IN ARRAY v_svc LOOP
    IF NOT pg_catalog.has_function_privilege('service_role', v_fn, 'EXECUTE')
       OR pg_catalog.has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'M2 post-check failed: % is not for the service key only.', v_fn;
    END IF;
  END LOOP;
  FOREACH v_fn IN ARRAY v_auth LOOP
    IF NOT pg_catalog.has_function_privilege('authenticated', v_fn, 'EXECUTE')
       OR pg_catalog.has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'M2 post-check failed: % is not for signed-in staff only.', v_fn;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_catalog.pg_proc AS p
       WHERE p.oid IN (to_regprocedure('public.claim_inquiry_confirmations_resend(integer, integer, text)'),
                       to_regprocedure('public.complete_inquiry_confirmation_resend(uuid, uuid, text, text, text)'))
         AND p.proowner = 'braunwork_function_owner'::regrole) <> 2 THEN
    RAISE EXCEPTION 'M2 post-check failed: the confirmation functions do not belong to braunwork_function_owner.';
  END IF;
  IF pg_catalog.pg_has_role(current_user, 'braunwork_function_owner', 'SET')
     AND pg_catalog.current_setting('braunwork.m2_revoke_membership') = 'on' THEN
    RAISE EXCEPTION 'M2 post-check failed: the temporary membership is still there.';
  END IF;
  IF pg_catalog.has_schema_privilege('braunwork_function_owner', 'public', 'CREATE')
     AND pg_catalog.current_setting('braunwork.m2_revoke_create') = 'on' THEN
    RAISE EXCEPTION 'M2 post-check failed: the temporary CREATE right is still there.';
  END IF;

  FOREACH v_t IN ARRAY ARRAY['braunwork_private.inquiry_reply_codes'::regclass, 'public.email_reply_attempts'::regclass,
                             'public.inbound_emails'::regclass, 'public.email_delivery_events'::regclass,
                             'braunwork_private.inquiry_notices'::regclass] LOOP
    IF NOT (SELECT c.relrowsecurity AND c.relforcerowsecurity FROM pg_catalog.pg_class AS c WHERE c.oid = v_t) THEN
      RAISE EXCEPTION 'M2 post-check failed: row-level security is not on and forced on %.', v_t;
    END IF;
    FOREACH v_role IN ARRAY ARRAY['anon', 'service_role', 'braunwork_function_owner'] LOOP
      IF pg_catalog.has_table_privilege(v_role, v_t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION 'M2 post-check failed: % has a right on %.', v_role, v_t;
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables AS pt
                WHERE pt.schemaname || '.' || pt.tablename = v_t::text) THEN
      RAISE EXCEPTION 'M2 post-check failed: % is in a publication (realtime).', v_t;
    END IF;
    EXECUTE pg_catalog.format('SELECT EXISTS (SELECT 1 FROM %s)', v_t) INTO v_any;
    IF v_any THEN
      RAISE EXCEPTION 'M2 post-check failed: % is not empty.', v_t;
    END IF;
  END LOOP;
  IF pg_catalog.has_table_privilege('authenticated', 'braunwork_private.inquiry_reply_codes', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.email_reply_attempts', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'braunwork_private.inquiry_notices', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.inbound_emails', 'INSERT, UPDATE, DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.email_delivery_events', 'INSERT, UPDATE, DELETE')
     OR NOT pg_catalog.has_table_privilege('authenticated', 'public.inbound_emails', 'SELECT')
     OR NOT pg_catalog.has_table_privilege('authenticated', 'public.email_delivery_events', 'SELECT') THEN
    RAISE EXCEPTION 'M2 post-check failed: the rights of authenticated are not as designed.';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_policy AS p
       WHERE p.polrelid IN ('public.inbound_emails'::regclass, 'public.email_delivery_events'::regclass)) <> 2
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS p
                 WHERE p.polrelid IN ('braunwork_private.inquiry_reply_codes'::regclass,
                                      'public.email_reply_attempts'::regclass,
                                      'braunwork_private.inquiry_notices'::regclass)) THEN
    RAISE EXCEPTION 'M2 post-check failed: the policies are not exactly as designed.';
  END IF;

  -- Existing rows untouched: no provider values anywhere yet.
  IF EXISTS (SELECT 1 FROM public.inquiry_messages WHERE provider IS NOT NULL OR provider_message_id IS NOT NULL
                OR rfc_message_id IS NOT NULL OR references_header IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.inquiry_attachments WHERE provider_attachment_id IS NOT NULL
                   OR gmail_attachment_id IS NULL)
     OR EXISTS (SELECT 1 FROM braunwork_private.inquiry_confirmation_emails
                 WHERE provider IS NOT NULL OR provider_message_id IS NOT NULL) THEN
    RAISE EXCEPTION 'M2 post-check failed: an existing row has a provider value.';
  END IF;
END
$post$;

COMMIT;   -- ROLLBACK; for a dry run
