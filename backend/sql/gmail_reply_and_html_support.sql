-- If message_type is an enum, first run and commit
-- gmail_reply_outbound_enum.sql. This migration deliberately does not use a
-- newly added enum value in the transaction that creates it.
BEGIN;

SELECT pg_advisory_xact_lock(1296192840, 1196444243);

DO $preflight$
DECLARE
  v_messages oid := to_regclass('public.inquiry_messages');
  v_inquiries oid := to_regclass('public.inquiries');
  v_profiles oid := to_regclass('public.staff_profiles');
  v_message_type_oid oid;
  v_message_type_kind "char";
  v_message_id_attnum smallint;
  v_message_inquiry_id_attnum smallint;
  v_gmail_message_id_attnum smallint;
  v_attachments oid := to_regclass('public.inquiry_attachments');
  v_has_gmail_message_unique_index boolean;
  v_has_message_pair_unique_index boolean;
  v_missing_attachment_constraint text;
  v_constraint record;
BEGIN
  IF v_messages IS NULL
    OR v_inquiries IS NULL
    OR v_profiles IS NULL
    OR v_attachments IS NULL
  THEN
    RAISE EXCEPTION
      'Required inquiry, staff, and Gmail attachment tables are missing';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (
      VALUES
        (v_profiles, 'id'::text, 'uuid'::regtype),
        (v_profiles, 'is_active'::text, 'boolean'::regtype),
        (v_profiles, 'can_manage_inquiries'::text, 'boolean'::regtype),
        (v_inquiries, 'id'::text, 'uuid'::regtype)
    ) AS expected(relation_oid, column_name, type_oid)
    LEFT JOIN pg_attribute AS attribute
      ON attribute.attrelid = expected.relation_oid
     AND attribute.attname::text = expected.column_name
     AND attribute.attnum > 0
     AND NOT attribute.attisdropped
    WHERE attribute.attnum IS NULL
       OR attribute.atttypid <> expected.type_oid
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_attribute AS attribute
    JOIN pg_type AS type ON type.oid = attribute.atttypid
    WHERE attribute.attrelid = v_profiles
      AND attribute.attname = 'role'
      AND attribute.attnum > 0
      AND NOT attribute.attisdropped
      AND (
        type.typtype = 'e'
        OR attribute.atttypid IN (
          'text'::regtype,
          'character varying'::regtype
        )
      )
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_attribute AS attribute
    WHERE attribute.attrelid = v_inquiries
      AND attribute.attname = 'email'
      AND attribute.attnum > 0
      AND NOT attribute.attisdropped
      AND attribute.atttypid IN (
        'text'::regtype,
        'character varying'::regtype
      )
  ) THEN
    RAISE EXCEPTION
      'staff_profiles or inquiries columns do not match the Gmail reply permission and target checks';
  END IF;

  SELECT attribute.atttypid, type.typtype
  INTO v_message_type_oid, v_message_type_kind
  FROM pg_attribute AS attribute
  JOIN pg_type AS type ON type.oid = attribute.atttypid
  WHERE attribute.attrelid = v_messages
    AND attribute.attname = 'message_type'
    AND attribute.attnum > 0
    AND NOT attribute.attisdropped;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'inquiry_messages.message_type is missing';
  END IF;

  IF v_message_type_kind = 'e' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_enum
      WHERE enumtypid = v_message_type_oid
        AND enumlabel = 'outbound'
    ) THEN
      RAISE EXCEPTION
        'Run and commit gmail_reply_outbound_enum.sql before this migration';
    END IF;
  ELSIF v_message_type_oid IN (
    'text'::regtype,
    'character varying'::regtype
  ) THEN
    NULL;
  ELSE
    RAISE EXCEPTION
      'inquiry_messages.message_type must be text or an enum';
  END IF;

  FOR v_constraint IN
    SELECT pg_get_constraintdef(constraint_row.oid) AS definition
    FROM pg_constraint AS constraint_row
    WHERE constraint_row.conrelid = v_messages
      AND constraint_row.contype = 'c'
      AND pg_get_constraintdef(constraint_row.oid) ILIKE '%message_type%'
  LOOP
    IF v_constraint.definition NOT ILIKE '%outbound%' THEN
      RAISE EXCEPTION
        'A message_type check constraint must be reviewed to permit outbound messages';
    END IF;
  END LOOP;

  IF to_regclass('public.gmail_reply_attempts') IS NOT NULL THEN
    RAISE EXCEPTION
      'gmail_reply_attempts already exists; inspect it before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc AS procedure
    JOIN pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
    WHERE namespace.nspname = 'public'
      AND procedure.proname IN (
        'save_inbound_gmail_html_body',
        'reserve_gmail_reply',
        'complete_gmail_reply',
        'set_gmail_reply_outcome'
      )
  ) THEN
    RAISE EXCEPTION
      'A Gmail HTML or reply function already exists; inspect it before applying this migration';
  END IF;

  SELECT attnum
  INTO v_gmail_message_id_attnum
  FROM pg_attribute
  WHERE attrelid = v_messages
    AND attname = 'gmail_message_id'
    AND attnum > 0
    AND NOT attisdropped;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'inquiry_messages.gmail_message_id is missing';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_index AS index_row
    WHERE index_row.indrelid = v_messages
      AND index_row.indisunique
      AND index_row.indisvalid
      AND index_row.indisready
      AND index_row.indnkeyatts = 1
      AND index_row.indkey[0] = v_gmail_message_id_attnum
      AND index_row.indpred IS NULL
      AND index_row.indexprs IS NULL
  )
  INTO v_has_gmail_message_unique_index;

  IF NOT v_has_gmail_message_unique_index THEN
    RAISE EXCEPTION
      'The applied Gmail import migration unique index on gmail_message_id is required';
  END IF;

  SELECT attnum INTO v_message_id_attnum
  FROM pg_attribute
  WHERE attrelid = v_messages
    AND attname = 'id'
    AND attnum > 0
    AND NOT attisdropped;

  SELECT attnum INTO v_message_inquiry_id_attnum
  FROM pg_attribute
  WHERE attrelid = v_messages
    AND attname = 'inquiry_id'
    AND attnum > 0
    AND NOT attisdropped;

  SELECT EXISTS (
    SELECT 1
    FROM pg_index AS index_row
    WHERE index_row.indrelid = v_messages
      AND index_row.indisunique
      AND index_row.indisvalid
      AND index_row.indisready
      AND index_row.indnkeyatts = 2
      AND index_row.indkey[0] = v_message_id_attnum
      AND index_row.indkey[1] = v_message_inquiry_id_attnum
      AND index_row.indpred IS NULL
      AND index_row.indexprs IS NULL
  )
  INTO v_has_message_pair_unique_index;

  IF NOT v_has_message_pair_unique_index THEN
    RAISE EXCEPTION
      'The applied Gmail import message/inquiry unique key is required';
  END IF;

  SELECT required.constraint_name
  INTO v_missing_attachment_constraint
  FROM unnest(ARRAY[
    'inquiry_attachments_inquiry_fk',
    'inquiry_attachments_message_inquiry_fk',
    'inquiry_attachments_size_check',
    'inquiry_attachments_file_name_check',
    'inquiry_attachments_mime_type_check',
    'inquiry_attachments_bucket_check',
    'inquiry_attachments_path_check',
    'inquiry_attachments_message_attachment_key',
    'inquiry_attachments_bucket_path_key'
  ]::text[]) AS required(constraint_name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_constraint AS constraint_row
    WHERE constraint_row.conrelid = v_attachments
      AND constraint_row.conname = required.constraint_name
      AND constraint_row.convalidated
  )
  LIMIT 1;

  IF v_missing_attachment_constraint IS NOT NULL THEN
    RAISE EXCEPTION
      'The applied Gmail import attachment constraint % is missing or unvalidated',
      v_missing_attachment_constraint;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = v_attachments
      AND conname = 'inquiry_attachments_message_attachment_key'
      AND contype = 'u'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = v_attachments
      AND conname = 'inquiry_attachments_bucket_path_key'
      AND contype = 'u'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = v_attachments
      AND conname = 'inquiry_attachments_message_inquiry_fk'
      AND contype = 'f'
  ) THEN
    RAISE EXCEPTION
      'The applied Gmail import attachment constraints are missing or changed';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_index AS index_row
    WHERE index_row.indexrelid =
      to_regclass('public.inquiry_attachments_inquiry_id_idx')
      AND index_row.indisvalid
      AND index_row.indisready
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_index AS index_row
    WHERE index_row.indexrelid =
      to_regclass('public.inquiry_attachments_message_id_idx')
      AND index_row.indisvalid
      AND index_row.indisready
  ) THEN
    RAISE EXCEPTION
      'The applied Gmail import attachment indexes are missing or invalid';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_class AS relation
    WHERE relation.oid = v_attachments
      AND relation.relrowsecurity IS TRUE
      AND relation.relowner = 'postgres'::regrole
  ) OR NOT has_table_privilege(
    'authenticated',
    v_attachments,
    'SELECT'
  ) OR has_table_privilege(
    'authenticated',
    v_attachments,
    'INSERT'
  ) OR has_table_privilege(
    'authenticated',
    v_attachments,
    'UPDATE'
  ) OR has_table_privilege(
    'authenticated',
    v_attachments,
    'DELETE'
  ) OR has_table_privilege(
    'anon',
    v_attachments,
    'SELECT'
  ) OR has_table_privilege(
    'anon',
    v_attachments,
    'INSERT'
  ) OR has_table_privilege(
    'anon',
    v_attachments,
    'UPDATE'
  ) OR has_table_privilege(
    'anon',
    v_attachments,
    'DELETE'
  ) OR has_table_privilege(
    'service_role',
    v_attachments,
    'SELECT'
  ) OR has_table_privilege(
    'service_role',
    v_attachments,
    'INSERT'
  ) OR has_table_privilege(
    'service_role',
    v_attachments,
    'UPDATE'
  ) OR has_table_privilege(
    'service_role',
    v_attachments,
    'DELETE'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_policies AS policy
    WHERE policy.schemaname = 'public'
      AND policy.tablename = 'inquiry_attachments'
      AND policy.policyname =
        'Inquiry managers can view inquiry attachments'
      AND policy.cmd = 'SELECT'
      AND policy.roles @> ARRAY['authenticated']::name[]
      AND policy.qual ILIKE '%auth.uid%'
      AND policy.qual ILIKE '%is_active%'
      AND policy.qual ILIKE '%can_manage_inquiries%'
  ) THEN
    RAISE EXCEPTION
      'The applied Gmail import attachment RLS policy or privileges changed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_attribute
    WHERE attrelid = v_messages
      AND attname = 'html_body'
      AND attnum > 0
      AND NOT attisdropped
      AND atttypid NOT IN ('text'::regtype, 'character varying'::regtype)
  ) THEN
    RAISE EXCEPTION 'Existing inquiry_messages.html_body has an unexpected type';
  END IF;
END;
$preflight$;

SET LOCAL ROLE postgres;

DO $verify_outbound_message_type$
DECLARE
  v_message_type_oid oid;
  v_message_type_kind "char";
BEGIN
  SELECT attribute.atttypid, type.typtype
  INTO v_message_type_oid, v_message_type_kind
  FROM pg_attribute AS attribute
  JOIN pg_type AS type ON type.oid = attribute.atttypid
  WHERE attribute.attrelid = 'public.inquiry_messages'::regclass
    AND attribute.attname = 'message_type'
    AND attribute.attnum > 0
    AND NOT attribute.attisdropped;

  IF v_message_type_kind = 'e' AND NOT EXISTS (
    SELECT 1
    FROM pg_enum
    WHERE enumtypid = v_message_type_oid
      AND enumlabel = 'outbound'
  ) THEN
    RAISE EXCEPTION
      'The outbound enum value was not committed before this migration';
  END IF;
END;
$verify_outbound_message_type$;

ALTER TABLE public.inquiry_messages
  ADD COLUMN IF NOT EXISTS html_body text;

CREATE TABLE public.gmail_reply_attempts (
  request_id uuid PRIMARY KEY,
  inquiry_id uuid NOT NULL
    REFERENCES public.inquiries(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL
    REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  reply_to_message_id uuid
    REFERENCES public.inquiry_messages(id) ON DELETE RESTRICT,
  payload_hash text NOT NULL
    CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  rfc_message_id text NOT NULL UNIQUE,
  sender_email text NOT NULL,
  recipient_email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  requested_thread_id text,
  in_reply_to text,
  references_header text,
  status text NOT NULL DEFAULT 'sending'
    CHECK (status IN ('sending', 'uncertain', 'failed', 'sent')),
  sent_gmail_message_id text UNIQUE,
  sent_gmail_thread_id text,
  outbound_message_id uuid
    REFERENCES public.inquiry_messages(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,

  CONSTRAINT gmail_reply_attempts_body_check
    CHECK (length(btrim(body)) BETWEEN 1 AND 10000),
  CONSTRAINT gmail_reply_attempts_subject_check
    CHECK (
      length(btrim(subject)) BETWEEN 1 AND 998
      AND subject !~ '[[:cntrl:]]'
    ),
  CONSTRAINT gmail_reply_attempts_email_check
    CHECK (
      sender_email ~* '^[^[:space:]<>@]+@[^[:space:]<>@]+$'
      AND recipient_email ~* '^[^[:space:]<>@]+@[^[:space:]<>@]+$'
    ),
  CONSTRAINT gmail_reply_attempts_thread_check
    CHECK (
      (requested_thread_id IS NULL
        AND in_reply_to IS NULL
        AND references_header IS NULL)
      OR (
        requested_thread_id ~ '^[A-Za-z0-9_-]{1,255}$'
        AND length(COALESCE(in_reply_to, '')) <= 998
        AND COALESCE(in_reply_to, '') !~ '[[:cntrl:]]'
        AND COALESCE(references_header, '') !~ '[[:cntrl:]]'
        AND length(COALESCE(references_header, '')) <= 4096
      )
    ),
  CONSTRAINT gmail_reply_attempts_sent_state_check
    CHECK (
      (status = 'sent'
        AND sent_gmail_message_id IS NOT NULL
        AND sent_gmail_thread_id IS NOT NULL
        AND outbound_message_id IS NOT NULL
        AND sent_at IS NOT NULL)
      OR (status <> 'sent'
        AND sent_gmail_message_id IS NULL
        AND sent_gmail_thread_id IS NULL
        AND outbound_message_id IS NULL
        AND sent_at IS NULL)
    )
);

CREATE UNIQUE INDEX gmail_reply_attempts_one_pending_per_inquiry_idx
  ON public.gmail_reply_attempts (inquiry_id)
  WHERE status IN ('sending', 'uncertain');

ALTER TABLE public.gmail_reply_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gmail_reply_attempts
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.save_inbound_gmail_html_body(
  p_gmail_message_id text,
  p_html_body text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_message_id uuid;
  v_existing_html_body text;
BEGIN
  IF v_actor_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.staff_profiles AS caller
    WHERE caller.id = v_actor_id
      AND caller.is_active IS TRUE
      AND caller.role::text = 'admin'
  ) THEN
    RAISE EXCEPTION 'Active administrator access is required'
      USING ERRCODE = '42501';
  END IF;

  IF p_gmail_message_id IS NULL
    OR p_gmail_message_id !~ '^[A-Za-z0-9_-]{1,255}$'
    OR p_html_body IS NULL
    OR octet_length(p_html_body) > 5242880
  THEN
    RAISE EXCEPTION 'Inbound Gmail HTML is invalid'
      USING ERRCODE = '22023';
  END IF;

  SELECT message.id, message.html_body
  INTO v_message_id, v_existing_html_body
  FROM public.inquiry_messages AS message
  WHERE message.gmail_message_id = p_gmail_message_id
    AND message.message_type::text = 'inbound'
    AND message.sender_id IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Imported Gmail message was not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_existing_html_body IS NOT NULL
    AND v_existing_html_body IS DISTINCT FROM p_html_body
  THEN
    RAISE EXCEPTION 'Imported Gmail HTML conflicts with stored content'
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.inquiry_messages
  SET html_body = p_html_body
  WHERE id = v_message_id
    AND html_body IS NULL;

  RETURN v_message_id;
END
$function$;

CREATE FUNCTION public.reserve_gmail_reply(
  p_request_id uuid,
  p_inquiry_id uuid,
  p_reply_to_message_id uuid,
  p_payload_hash text,
  p_rfc_message_id text,
  p_sender_email text,
  p_recipient_email text,
  p_subject text,
  p_body text,
  p_requested_thread_id text,
  p_in_reply_to text,
  p_references_header text
)
RETURNS TABLE (
  request_status text,
  is_new boolean,
  rfc_message_id text,
  sent_gmail_message_id text,
  sent_gmail_thread_id text,
  outbound_message_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_inquiry_email text;
  v_reply_sender_email text;
  v_reply_thread_id text;
  v_inserted boolean;
  v_attempt public.gmail_reply_attempts%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.staff_profiles AS caller
    WHERE caller.id = v_actor_id
      AND caller.is_active IS TRUE
      AND (
        caller.role::text = 'admin'
        OR (
          caller.role::text = 'staff'
          AND caller.can_manage_inquiries IS TRUE
        )
      )
  ) THEN
    RAISE EXCEPTION 'Inquiry management access is required'
      USING ERRCODE = '42501';
  END IF;

  IF p_request_id IS NULL
    OR p_inquiry_id IS NULL
    OR p_payload_hash IS NULL
    OR p_payload_hash !~ '^[0-9a-f]{64}$'
    OR p_rfc_message_id IS NULL
    OR p_rfc_message_id !~ '^<[0-9a-f-]{36}@[A-Za-z0-9.-]{1,253}>$'
    OR p_sender_email IS NULL
    OR p_recipient_email IS NULL
    OR p_subject IS NULL
    OR p_body IS NULL
    OR length(btrim(p_body)) NOT BETWEEN 1 AND 10000
    OR length(btrim(p_subject)) NOT BETWEEN 1 AND 998
    OR p_subject ~ '[[:cntrl:]]'
    OR p_sender_email !~* '^[^[:space:]<>@]+@[^[:space:]<>@]+$'
    OR p_recipient_email !~* '^[^[:space:]<>@]+@[^[:space:]<>@]+$'
  THEN
    RAISE EXCEPTION 'Gmail reply data is invalid'
      USING ERRCODE = '22023';
  END IF;

  SELECT inquiry.email
  INTO v_inquiry_email
  FROM public.inquiries AS inquiry
  WHERE inquiry.id = p_inquiry_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inquiry not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF p_reply_to_message_id IS NULL THEN
    IF v_inquiry_email IS NULL
      OR btrim(v_inquiry_email) = ''
      OR lower(p_recipient_email) <> lower(v_inquiry_email)
      OR p_requested_thread_id IS NOT NULL
      OR p_in_reply_to IS NOT NULL
      OR p_references_header IS NOT NULL
    THEN
      RAISE EXCEPTION 'A non-Gmail reply must target the inquiry email'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    SELECT message.sender_email, message.gmail_thread_id
    INTO v_reply_sender_email, v_reply_thread_id
    FROM public.inquiry_messages AS message
    WHERE message.id = p_reply_to_message_id
      AND message.inquiry_id = p_inquiry_id
      AND message.message_type::text = 'inbound'
      AND message.sender_id IS NULL
      AND message.gmail_message_id IS NOT NULL
    FOR UPDATE;

    IF NOT FOUND
      OR lower(v_reply_sender_email) <> lower(p_recipient_email)
      OR v_reply_thread_id IS NULL
      OR v_reply_thread_id IS DISTINCT FROM p_requested_thread_id
      OR p_in_reply_to ~ '[[:cntrl:]]'
      OR COALESCE(p_references_header, '') ~ '[[:cntrl:]]'
      OR length(COALESCE(p_references_header, '')) > 4096
    THEN
      RAISE EXCEPTION 'Gmail reply target is invalid'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.gmail_reply_attempts (
    request_id,
    inquiry_id,
    requested_by,
    reply_to_message_id,
    payload_hash,
    rfc_message_id,
    sender_email,
    recipient_email,
    subject,
    body,
    requested_thread_id,
    in_reply_to,
    references_header
  )
  VALUES (
    p_request_id,
    p_inquiry_id,
    v_actor_id,
    p_reply_to_message_id,
    p_payload_hash,
    p_rfc_message_id,
    lower(p_sender_email),
    lower(p_recipient_email),
    p_subject,
    p_body,
    p_requested_thread_id,
    p_in_reply_to,
    p_references_header
  )
  ON CONFLICT (request_id) DO NOTHING;
  v_inserted := FOUND;

  SELECT attempt.*
  INTO v_attempt
  FROM public.gmail_reply_attempts AS attempt
  WHERE attempt.request_id = p_request_id
  FOR UPDATE;

  IF NOT FOUND
    OR v_attempt.requested_by IS DISTINCT FROM v_actor_id
    OR v_attempt.inquiry_id IS DISTINCT FROM p_inquiry_id
    OR v_attempt.reply_to_message_id IS DISTINCT FROM p_reply_to_message_id
    OR v_attempt.payload_hash IS DISTINCT FROM p_payload_hash
    OR v_attempt.rfc_message_id IS DISTINCT FROM p_rfc_message_id
    OR v_attempt.sender_email IS DISTINCT FROM lower(p_sender_email)
    OR v_attempt.recipient_email IS DISTINCT FROM lower(p_recipient_email)
    OR v_attempt.subject IS DISTINCT FROM p_subject
    OR v_attempt.body IS DISTINCT FROM p_body
    OR v_attempt.requested_thread_id IS DISTINCT FROM p_requested_thread_id
    OR v_attempt.in_reply_to IS DISTINCT FROM p_in_reply_to
    OR v_attempt.references_header IS DISTINCT FROM p_references_header
  THEN
    RAISE EXCEPTION 'Gmail reply request conflicts with an existing attempt'
      USING ERRCODE = '23505';
  END IF;

  IF v_attempt.status = 'failed' THEN
    UPDATE public.gmail_reply_attempts AS attempt
    SET status = 'sending',
        updated_at = now()
    WHERE attempt.request_id = p_request_id
    RETURNING attempt.* INTO v_attempt;
    v_inserted := true;
  END IF;

  RETURN QUERY
  SELECT
    v_attempt.status,
    v_inserted,
    v_attempt.rfc_message_id,
    v_attempt.sent_gmail_message_id,
    v_attempt.sent_gmail_thread_id,
    v_attempt.outbound_message_id;
END
$function$;

CREATE FUNCTION public.complete_gmail_reply(
  p_actor_id uuid,
  p_request_id uuid,
  p_gmail_message_id text,
  p_gmail_thread_id text,
  p_sent_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor_id uuid := p_actor_id;
  v_attempt public.gmail_reply_attempts%ROWTYPE;
  v_message_id uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
    OR v_actor_id IS NULL
    OR NOT EXISTS (
    SELECT 1
    FROM public.staff_profiles AS caller
    WHERE caller.id = v_actor_id
      AND caller.is_active IS TRUE
      AND (
        caller.role::text = 'admin'
        OR (
          caller.role::text = 'staff'
          AND caller.can_manage_inquiries IS TRUE
        )
      )
  ) THEN
    RAISE EXCEPTION 'Inquiry management access is required'
      USING ERRCODE = '42501';
  END IF;

  IF p_request_id IS NULL
    OR p_gmail_message_id IS NULL
    OR p_gmail_message_id !~ '^[A-Za-z0-9_-]{1,255}$'
    OR p_gmail_thread_id IS NULL
    OR p_gmail_thread_id !~ '^[A-Za-z0-9_-]{1,255}$'
    OR p_sent_at IS NULL
  THEN
    RAISE EXCEPTION 'Gmail reply confirmation is invalid'
      USING ERRCODE = '22023';
  END IF;

  SELECT attempt.*
  INTO v_attempt
  FROM public.gmail_reply_attempts AS attempt
  WHERE attempt.request_id = p_request_id
  FOR UPDATE;

  IF NOT FOUND OR v_attempt.requested_by IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Gmail reply attempt was not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_attempt.requested_thread_id IS NOT NULL
    AND p_gmail_thread_id IS DISTINCT FROM v_attempt.requested_thread_id
  THEN
    RAISE EXCEPTION 'Gmail reply thread does not match the requested thread'
      USING ERRCODE = '23505';
  END IF;

  IF v_attempt.status = 'sent' THEN
    IF v_attempt.sent_gmail_message_id IS DISTINCT FROM p_gmail_message_id
      OR v_attempt.sent_gmail_thread_id IS DISTINCT FROM p_gmail_thread_id
    THEN
      RAISE EXCEPTION 'Gmail reply confirmation conflicts with stored data'
        USING ERRCODE = '23505';
    END IF;
    RETURN v_attempt.outbound_message_id;
  END IF;

  IF v_attempt.status NOT IN ('sending', 'uncertain') THEN
    RAISE EXCEPTION 'Gmail reply cannot be completed'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.inquiry_messages (
    inquiry_id,
    sender_id,
    message_type,
    body,
    sender_email,
    recipient_email,
    subject,
    gmail_message_id,
    gmail_thread_id,
    received_at
  )
  VALUES (
    v_attempt.inquiry_id,
    v_actor_id,
    'outbound',
    v_attempt.body,
    v_attempt.sender_email,
    v_attempt.recipient_email,
    v_attempt.subject,
    p_gmail_message_id,
    p_gmail_thread_id,
    p_sent_at
  )
  ON CONFLICT (gmail_message_id) DO NOTHING
  RETURNING id INTO v_message_id;

  IF v_message_id IS NULL THEN
    SELECT message.id
    INTO v_message_id
    FROM public.inquiry_messages AS message
    WHERE message.gmail_message_id = p_gmail_message_id
      AND message.gmail_message_id IS NOT DISTINCT FROM p_gmail_message_id
      AND message.inquiry_id = v_attempt.inquiry_id
      AND message.sender_id = v_actor_id
      AND message.message_type::text = 'outbound'
      AND message.sender_email IS NOT DISTINCT FROM v_attempt.sender_email
      AND message.recipient_email IS NOT DISTINCT FROM v_attempt.recipient_email
      AND message.subject IS NOT DISTINCT FROM v_attempt.subject
      AND message.body = v_attempt.body
      AND message.gmail_thread_id IS NOT DISTINCT FROM p_gmail_thread_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Sent Gmail message conflicts with existing data'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  UPDATE public.gmail_reply_attempts AS attempt
  SET status = 'sent',
      sent_gmail_message_id = p_gmail_message_id,
      sent_gmail_thread_id = p_gmail_thread_id,
      outbound_message_id = v_message_id,
      sent_at = p_sent_at,
      updated_at = now()
  WHERE attempt.request_id = p_request_id;

  RETURN v_message_id;
END
$function$;

CREATE FUNCTION public.set_gmail_reply_outcome(
  p_actor_id uuid,
  p_request_id uuid,
  p_outcome text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor_id uuid := p_actor_id;
  v_attempt public.gmail_reply_attempts%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
    OR v_actor_id IS NULL
    OR NOT EXISTS (
    SELECT 1
    FROM public.staff_profiles AS caller
    WHERE caller.id = v_actor_id
      AND caller.is_active IS TRUE
      AND (
        caller.role::text = 'admin'
        OR (
          caller.role::text = 'staff'
          AND caller.can_manage_inquiries IS TRUE
        )
      )
  ) THEN
    RAISE EXCEPTION 'Inquiry management access is required'
      USING ERRCODE = '42501';
  END IF;

  IF p_outcome IS NULL
    OR p_outcome NOT IN ('failed', 'uncertain')
  THEN
    RAISE EXCEPTION 'Gmail reply outcome is invalid'
      USING ERRCODE = '22023';
  END IF;

  SELECT attempt.*
  INTO v_attempt
  FROM public.gmail_reply_attempts AS attempt
  WHERE attempt.request_id = p_request_id
  FOR UPDATE;

  IF NOT FOUND OR v_attempt.requested_by IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Gmail reply attempt was not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_attempt.status IN ('sending', 'uncertain') THEN
    IF p_outcome = 'failed' AND v_attempt.status <> 'sending' THEN
      RAISE EXCEPTION
        'An uncertain Gmail reply cannot be reset without confirmed non-delivery'
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.gmail_reply_attempts AS attempt
    SET status = p_outcome,
        updated_at = now()
    WHERE attempt.request_id = p_request_id;
  END IF;
END
$function$;

REVOKE ALL ON FUNCTION public.save_inbound_gmail_html_body(text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.reserve_gmail_reply(
  uuid, uuid, uuid, text, text, text, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.complete_gmail_reply(
  uuid, uuid, text, text, timestamptz
) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.set_gmail_reply_outcome(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.save_inbound_gmail_html_body(text, text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_gmail_reply(
  uuid, uuid, uuid, text, text, text, text, text, text, text, text, text
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_gmail_reply(
  uuid, uuid, text, text, timestamptz
) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_gmail_reply_outcome(uuid, uuid, text)
  TO service_role;

ALTER FUNCTION public.save_inbound_gmail_html_body(text, text) OWNER TO postgres;
ALTER FUNCTION public.reserve_gmail_reply(
  uuid, uuid, uuid, text, text, text, text, text, text, text, text, text
) OWNER TO postgres;
ALTER FUNCTION public.complete_gmail_reply(
  uuid, uuid, text, text, timestamptz
) OWNER TO postgres;
ALTER FUNCTION public.set_gmail_reply_outcome(uuid, uuid, text) OWNER TO postgres;

COMMIT;
