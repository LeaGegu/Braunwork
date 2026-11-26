BEGIN;

-- Serialize applications of this migration and fail on unexpected live state.
SELECT pg_advisory_xact_lock(1296192840, 1196444242);

DO $preflight$
DECLARE
  v_messages oid := to_regclass('public.inquiry_messages');
  v_inquiries oid := to_regclass('public.inquiries');
  v_staff_profiles oid := to_regclass('public.staff_profiles');
  v_storage_buckets oid := to_regclass('storage.buckets');
  v_id_attnum smallint;
  v_inquiry_id_attnum smallint;
  v_id_type oid;
  v_inquiry_id_type oid;
  v_sender_id_type oid;
  v_sender_id_attnum smallint;
  v_gmail_id_attnum smallint;
  v_id_not_null boolean;
  v_inquiry_id_not_null boolean;
  v_sender_id_not_null boolean;
  v_id_default text;
  v_has_gmail_unique_index boolean;
  v_has_message_inquiry_unique_index boolean;
  v_messages_owner text;
  v_current_is_superuser boolean;
  v_postgres_bypass_rls boolean;
  v_relation_count integer;
BEGIN
  IF v_messages IS NULL OR v_inquiries IS NULL OR v_staff_profiles IS NULL THEN
    RAISE EXCEPTION 'Required inquiry or staff table is missing';
  END IF;

  IF v_storage_buckets IS NULL THEN
    RAISE EXCEPTION 'storage.buckets is missing';
  END IF;

  IF to_regclass('public.inquiry_attachments') IS NOT NULL THEN
    RAISE EXCEPTION
      'public.inquiry_attachments already exists; inspect it before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc AS p
    JOIN pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'import_inbound_gmail_message'
  ) THEN
    RAISE EXCEPTION
      'import_inbound_gmail_message already exists; inspect it before applying this migration';
  END IF;

  IF to_regclass('public.inquiry_attachments_inquiry_id_idx') IS NOT NULL
    OR to_regclass('public.inquiry_attachments_message_id_idx') IS NOT NULL
  THEN
    RAISE EXCEPTION
      'An attachment index name is already in use; inspect it before applying this migration';
  END IF;

  SELECT attnum, atttypid, attnotnull
  INTO v_id_attnum, v_id_type, v_id_not_null
  FROM pg_attribute
  WHERE attrelid = v_messages
    AND attname = 'id'
    AND attnum > 0
    AND NOT attisdropped;

  IF NOT FOUND
    OR v_id_type <> 'uuid'::regtype
    OR v_id_not_null IS NOT TRUE
  THEN
    RAISE EXCEPTION 'inquiry_messages.id must remain UUID NOT NULL';
  END IF;

  SELECT pg_get_expr(adbin, adrelid)
  INTO v_id_default
  FROM pg_attrdef
  WHERE adrelid = v_messages
    AND adnum = v_id_attnum;

  IF NOT FOUND OR v_id_default NOT ILIKE '%gen_random_uuid%' THEN
    RAISE EXCEPTION
      'inquiry_messages.id must retain its gen_random_uuid() default';
  END IF;

  SELECT attnum, atttypid, attnotnull
  INTO v_inquiry_id_attnum, v_inquiry_id_type, v_inquiry_id_not_null
  FROM pg_attribute
  WHERE attrelid = v_messages
    AND attname = 'inquiry_id'
    AND attnum > 0
    AND NOT attisdropped;

  IF NOT FOUND
    OR v_inquiry_id_type <> 'uuid'::regtype
    OR v_inquiry_id_not_null IS NOT TRUE
  THEN
    RAISE EXCEPTION 'inquiry_messages.inquiry_id must remain UUID NOT NULL';
  END IF;

  SELECT attnum, atttypid, attnotnull
  INTO v_sender_id_attnum, v_sender_id_type, v_sender_id_not_null
  FROM pg_attribute
  WHERE attrelid = v_messages
    AND attname = 'sender_id'
    AND attnum > 0
    AND NOT attisdropped;

  IF NOT FOUND
    OR v_sender_id_type <> 'uuid'::regtype
    OR v_sender_id_not_null IS TRUE
  THEN
    RAISE EXCEPTION
      'inquiry_messages.sender_id must remain nullable UUID for external senders';
  END IF;

  SELECT attnum
  INTO v_gmail_id_attnum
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
    FROM pg_index AS i
    WHERE i.indrelid = v_messages
      AND i.indisunique
      AND i.indisvalid
      AND i.indisready
      AND i.indnkeyatts = 1
      AND i.indkey[0] = v_gmail_id_attnum
      AND i.indpred IS NULL
      AND i.indexprs IS NULL
  )
  INTO v_has_gmail_unique_index;

  IF NOT v_has_gmail_unique_index THEN
    RAISE EXCEPTION
      'A valid, non-partial unique index on inquiry_messages.gmail_message_id is required';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(ARRAY[
      'body',
      'sender_email',
      'recipient_email',
      'gmail_message_id',
      'gmail_thread_id'
    ]::text[]) AS required(column_name)
    LEFT JOIN pg_attribute AS a
      ON a.attrelid = v_messages
     AND a.attname::text = required.column_name
     AND a.attnum > 0
     AND NOT a.attisdropped
    WHERE a.attnum IS NULL
       OR a.atttypid NOT IN (
         'text'::regtype,
         'character varying'::regtype
       )
  ) THEN
    RAISE EXCEPTION
      'Existing message body, address, and Gmail ID columns must be text-compatible';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_attribute
    WHERE attrelid = v_messages
      AND attname = 'subject'
      AND attnum > 0
      AND NOT attisdropped
      AND atttypid NOT IN (
        'text'::regtype,
        'character varying'::regtype
      )
  ) THEN
    RAISE EXCEPTION 'Existing inquiry_messages.subject has an unexpected type';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_attribute
    WHERE attrelid = v_messages
      AND attname = 'received_at'
      AND attnum > 0
      AND NOT attisdropped
      AND atttypid <> 'timestamp with time zone'::regtype
  ) THEN
    RAISE EXCEPTION 'Existing inquiry_messages.received_at has an unexpected type';
  END IF;

  SELECT pg_get_userbyid(c.relowner)
  INTO v_messages_owner
  FROM pg_class AS c
  WHERE c.oid = v_messages;

  IF v_messages_owner <> 'postgres' THEN
    RAISE EXCEPTION
      'inquiry_messages owner differs from the verified postgres owner';
  END IF;

  SELECT count(*)::integer
  INTO v_relation_count
  FROM pg_class AS c
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('inquiries', 'inquiry_messages', 'staff_profiles');

  IF v_relation_count <> 3 OR EXISTS (
    SELECT 1
    FROM pg_class AS c
    JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('inquiries', 'inquiry_messages', 'staff_profiles')
      AND (
        pg_get_userbyid(c.relowner) <> 'postgres'
        OR c.relrowsecurity IS NOT TRUE
        OR c.relforcerowsecurity IS TRUE
      )
  ) THEN
    RAISE EXCEPTION
      'Inquiry/staff table ownership or RLS differs from the verified configuration';
  END IF;

  SELECT rolbypassrls
  INTO v_postgres_bypass_rls
  FROM pg_roles
  WHERE rolname = 'postgres';

  IF NOT FOUND OR v_postgres_bypass_rls IS NOT TRUE THEN
    RAISE EXCEPTION 'postgres must retain its verified BYPASSRLS attribute';
  END IF;

  SELECT rolsuper
  INTO v_current_is_superuser
  FROM pg_roles
  WHERE rolname = current_user;

  IF current_user <> 'postgres'
    AND NOT COALESCE(v_current_is_superuser, false)
    AND NOT pg_has_role(current_user, 'postgres', 'SET')
  THEN
    RAISE EXCEPTION
      'Migration role must be able to SET ROLE postgres for ownership and RLS-safe DDL';
  END IF;

  IF NOT has_schema_privilege(current_user, 'public', 'USAGE')
    OR NOT has_schema_privilege(current_user, 'public', 'CREATE')
  THEN
    RAISE EXCEPTION
      'Executing migration role requires USAGE and CREATE on schema public';
  END IF;

  IF NOT has_schema_privilege('postgres', 'public', 'USAGE')
    OR NOT has_schema_privilege('postgres', 'public', 'CREATE')
  THEN
    RAISE EXCEPTION
      'postgres requires USAGE and CREATE on schema public';
  END IF;

  IF NOT has_schema_privilege(current_user, 'storage', 'USAGE')
    OR NOT has_table_privilege(current_user, v_storage_buckets, 'INSERT')
    OR NOT has_table_privilege(current_user, v_storage_buckets, 'SELECT')
  THEN
    RAISE EXCEPTION
      'Executing migration role requires Storage schema USAGE and bucket INSERT/SELECT privileges';
  END IF;

  IF NOT has_schema_privilege('postgres', 'storage', 'USAGE')
    OR NOT has_table_privilege('postgres', v_storage_buckets, 'INSERT')
    OR NOT has_table_privilege('postgres', v_storage_buckets, 'SELECT')
  THEN
    RAISE EXCEPTION
      'postgres requires Storage schema USAGE and bucket INSERT/SELECT privileges';
  END IF;

  IF NOT has_table_privilege('postgres', v_messages, 'SELECT')
    OR NOT has_table_privilege('postgres', v_messages, 'INSERT')
    OR NOT has_table_privilege('postgres', v_inquiries, 'SELECT')
    OR NOT has_table_privilege('postgres', v_staff_profiles, 'SELECT')
  THEN
    RAISE EXCEPTION 'postgres lacks required inquiry import privileges';
  END IF;

  IF has_table_privilege('authenticated', v_messages, 'INSERT')
    OR has_table_privilege('service_role', v_messages, 'INSERT')
  THEN
    RAISE EXCEPTION
      'Direct inquiry_messages INSERT privileges changed; refusing to proceed';
  END IF;

  IF NOT has_schema_privilege('authenticated', 'public', 'USAGE')
    OR NOT has_table_privilege('authenticated', v_staff_profiles, 'SELECT')
  THEN
    RAISE EXCEPTION
      'Authenticated staff profile access differs from the verified configuration';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies AS p
    WHERE p.schemaname = 'public'
      AND p.tablename = 'staff_profiles'
      AND p.permissive = 'PERMISSIVE'
      AND p.cmd IN ('SELECT', 'ALL')
      AND p.roles @> ARRAY['authenticated']::name[]
      AND p.qual ILIKE '%auth.uid%'
      AND p.qual ILIKE '%is_active%'
  ) THEN
    RAISE EXCEPTION
      'Expected active-self SELECT policy on staff_profiles was not found';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_index AS i
    WHERE i.indrelid = v_messages
      AND i.indisunique
      AND i.indisvalid
      AND i.indisready
      AND i.indnkeyatts = 2
      AND i.indkey[0] = v_id_attnum
      AND i.indkey[1] = v_inquiry_id_attnum
      AND i.indpred IS NULL
      AND i.indexprs IS NULL
  )
  INTO v_has_message_inquiry_unique_index;

  IF NOT v_has_message_inquiry_unique_index
    AND EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conrelid = v_messages
        AND conname = 'inquiry_messages_id_inquiry_id_import_key'
    )
  THEN
    RAISE EXCEPTION
      'Constraint name inquiry_messages_id_inquiry_id_import_key is already in use';
  END IF;
END;
$preflight$;

-- DDL below runs as the verified postgres owner. The migration role was
-- separately checked above for its own required privileges.
SET LOCAL ROLE postgres;

DO $ensure_message_key$
DECLARE
  v_messages oid := 'public.inquiry_messages'::regclass;
  v_id_attnum smallint;
  v_inquiry_id_attnum smallint;
  v_has_message_inquiry_unique_index boolean;
BEGIN
  SELECT attnum INTO v_id_attnum
  FROM pg_attribute
  WHERE attrelid = v_messages
    AND attname = 'id'
    AND attnum > 0
    AND NOT attisdropped;

  SELECT attnum INTO v_inquiry_id_attnum
  FROM pg_attribute
  WHERE attrelid = v_messages
    AND attname = 'inquiry_id'
    AND attnum > 0
    AND NOT attisdropped;

  SELECT EXISTS (
    SELECT 1
    FROM pg_index AS i
    WHERE i.indrelid = v_messages
      AND i.indisunique
      AND i.indisvalid
      AND i.indisready
      AND i.indnkeyatts = 2
      AND i.indkey[0] = v_id_attnum
      AND i.indkey[1] = v_inquiry_id_attnum
      AND i.indpred IS NULL
      AND i.indexprs IS NULL
  )
  INTO v_has_message_inquiry_unique_index;

  IF NOT v_has_message_inquiry_unique_index THEN
    ALTER TABLE public.inquiry_messages
      ADD CONSTRAINT inquiry_messages_id_inquiry_id_import_key
      UNIQUE (id, inquiry_id);
  END IF;
END;
$ensure_message_key$;

ALTER TABLE public.inquiry_messages
  ADD COLUMN IF NOT EXISTS subject text,
  ADD COLUMN IF NOT EXISTS received_at timestamptz;

CREATE TABLE public.inquiry_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inquiry_id uuid NOT NULL,
  message_id uuid NOT NULL,
  gmail_attachment_id text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  bucket_id text NOT NULL DEFAULT 'inquiry-attachments',
  storage_path text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT inquiry_attachments_inquiry_fk
    FOREIGN KEY (inquiry_id)
    REFERENCES public.inquiries(id)
    ON DELETE CASCADE,

  CONSTRAINT inquiry_attachments_message_inquiry_fk
    FOREIGN KEY (message_id, inquiry_id)
    REFERENCES public.inquiry_messages(id, inquiry_id)
    ON DELETE CASCADE,

  CONSTRAINT inquiry_attachments_size_check
    CHECK (size_bytes > 0 AND size_bytes <= 20971520),

  CONSTRAINT inquiry_attachments_file_name_check
    CHECK (
      length(btrim(file_name)) BETWEEN 1 AND 255
      AND file_name !~ '[[:cntrl:]]'
    ),

  CONSTRAINT inquiry_attachments_mime_type_check
    CHECK (
      mime_type = ANY (ARRAY[
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/pdf',
        'text/plain',
        'text/csv',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      ]::text[])
    ),

  CONSTRAINT inquiry_attachments_bucket_check
    CHECK (bucket_id = 'inquiry-attachments'),

  CONSTRAINT inquiry_attachments_path_check
    CHECK (
      storage_path ~ (
        '^' || inquiry_id::text
        || '/[A-Za-z0-9_-]+/[0-9a-f]{64}$'
      )
    ),

  CONSTRAINT inquiry_attachments_message_attachment_key
    UNIQUE (message_id, gmail_attachment_id),

  CONSTRAINT inquiry_attachments_bucket_path_key
    UNIQUE (bucket_id, storage_path)
);

CREATE INDEX inquiry_attachments_inquiry_id_idx
  ON public.inquiry_attachments (inquiry_id);

CREATE INDEX inquiry_attachments_message_id_idx
  ON public.inquiry_attachments (message_id);

ALTER TABLE public.inquiry_attachments ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.inquiry_attachments
  FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.inquiry_attachments TO authenticated;

CREATE POLICY "Inquiry managers can view inquiry attachments"
ON public.inquiry_attachments
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.staff_profiles AS caller
    WHERE caller.id = auth.uid()
      AND caller.is_active IS TRUE
      AND (
        caller.role = 'admin'
        OR (
          caller.role = 'staff'
          AND caller.can_manage_inquiries IS TRUE
        )
      )
  )
);

-- Do not update an existing bucket. The settings check below aborts the
-- transaction if the existing bucket does not match the required configuration.
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'inquiry-attachments',
  'inquiry-attachments',
  false,
  20971520,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]::text[]
)
ON CONFLICT (id) DO NOTHING;

DO $bucket_check$
DECLARE
  v_bucket storage.buckets%ROWTYPE;
  v_expected_mime_types text[] := ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]::text[];
BEGIN
  SELECT *
  INTO v_bucket
  FROM storage.buckets
  WHERE id = 'inquiry-attachments'
  FOR UPDATE;

  IF NOT FOUND
    OR v_bucket.name IS DISTINCT FROM 'inquiry-attachments'
    OR v_bucket.public IS DISTINCT FROM false
    OR v_bucket.file_size_limit IS DISTINCT FROM 20971520
    OR v_bucket.allowed_mime_types IS DISTINCT FROM v_expected_mime_types
  THEN
    RAISE EXCEPTION
      'inquiry-attachments bucket is missing or has unexpected settings';
  END IF;
END;
$bucket_check$;

CREATE FUNCTION public.import_inbound_gmail_message(
  p_inquiry_id uuid,
  p_gmail_message_id text,
  p_gmail_thread_id text,
  p_sender_email text,
  p_recipient_email text,
  p_subject text,
  p_body text,
  p_received_at timestamptz,
  p_attachments jsonb DEFAULT '[]'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_message_id uuid;
  v_is_duplicate boolean := false;
  v_existing_inquiry_id uuid;
  v_existing_sender_id uuid;
  v_existing_message_type text;
  v_existing_sender_email text;
  v_existing_recipient_email text;
  v_existing_subject text;
  v_existing_body text;
  v_existing_thread_id text;
  v_existing_received_at timestamptz;
  v_attachments jsonb := COALESCE(p_attachments, '[]'::jsonb);
  v_attachment record;
  v_attachment_id uuid;
  v_existing_file_name text;
  v_existing_mime_type text;
  v_existing_size_bytes bigint;
  v_existing_bucket_id text;
  v_existing_storage_path text;
  v_expected_storage_path text;
  v_mime_type text;
  v_input_attachment_count bigint;
  v_distinct_attachment_count bigint;
  v_input_total_bytes numeric;
  v_existing_attachment_count bigint;
  v_existing_total_bytes numeric;
  v_attachment_set_mismatch boolean;
BEGIN
  IF v_actor_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.staff_profiles AS caller
    WHERE caller.id = v_actor_id
      AND caller.is_active IS TRUE
      AND caller.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Active administrator access is required'
      USING ERRCODE = '42501';
  END IF;

  IF p_inquiry_id IS NULL
    OR p_gmail_message_id IS NULL
    OR btrim(p_gmail_message_id) = ''
    OR length(p_gmail_message_id) > 255
    OR p_gmail_message_id !~ '^[A-Za-z0-9_-]+$'
    OR p_sender_email IS NULL
    OR btrim(p_sender_email) = ''
    OR p_recipient_email IS NULL
    OR btrim(p_recipient_email) = ''
    OR p_body IS NULL
    OR p_received_at IS NULL
  THEN
    RAISE EXCEPTION 'Required Gmail message information is invalid'
      USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(v_attachments) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Attachments must be supplied as an array'
      USING ERRCODE = '22023';
  END IF;

  SELECT
    count(*),
    count(DISTINCT item.gmail_attachment_id),
    COALESCE(sum(item.size_bytes), 0)
  INTO
    v_input_attachment_count,
    v_distinct_attachment_count,
    v_input_total_bytes
  FROM jsonb_to_recordset(v_attachments) AS item(
    gmail_attachment_id text,
    storage_key text,
    file_name text,
    mime_type text,
    size_bytes bigint
  );

  IF v_input_attachment_count > 10
    OR v_input_attachment_count <> v_distinct_attachment_count
  THEN
    RAISE EXCEPTION
      'A message may contain at most 10 attachments with unique IDs'
      USING ERRCODE = '22023';
  END IF;

  IF v_input_total_bytes > 26214400 THEN
    RAISE EXCEPTION
      'Attachments exceed the 25 MiB aggregate message limit'
      USING ERRCODE = '22023';
  END IF;

  FOR v_attachment IN
    SELECT *
    FROM jsonb_to_recordset(v_attachments) AS item(
      gmail_attachment_id text,
      storage_key text,
      file_name text,
      mime_type text,
      size_bytes bigint
    )
  LOOP
    v_mime_type := lower(btrim(v_attachment.mime_type));

    IF v_attachment.gmail_attachment_id IS NULL
      OR btrim(v_attachment.gmail_attachment_id) = ''
      OR length(v_attachment.gmail_attachment_id) > 1024
      OR v_attachment.gmail_attachment_id ~ '[[:cntrl:]]'
      OR v_attachment.storage_key IS NULL
      OR v_attachment.storage_key !~ '^[0-9a-f]{64}$'
      OR v_attachment.file_name IS NULL
      OR length(btrim(v_attachment.file_name)) NOT BETWEEN 1 AND 255
      OR v_attachment.file_name ~ '[[:cntrl:]]'
      OR v_mime_type IS NULL
      OR v_attachment.size_bytes IS NULL
    THEN
      RAISE EXCEPTION 'Invalid attachment metadata'
        USING ERRCODE = '22023';
    END IF;

    IF v_attachment.size_bytes <= 0
      OR v_attachment.size_bytes > 20971520
    THEN
      RAISE EXCEPTION 'Attachment exceeds the 20 MiB per-file limit'
        USING ERRCODE = '22023';
    END IF;

    IF NOT (v_mime_type = ANY (ARRAY[
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
      'text/plain',
      'text/csv',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    ]::text[])) THEN
      RAISE EXCEPTION 'Unsupported attachment file type'
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  PERFORM 1
  FROM public.inquiries
  WHERE id = p_inquiry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected inquiry does not exist'
      USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.inquiry_messages (
    inquiry_id,
    sender_id,
    message_type,
    body,
    sender_email,
    recipient_email,
    gmail_message_id,
    gmail_thread_id,
    subject,
    received_at
  )
  VALUES (
    p_inquiry_id,
    NULL,
    'inbound',
    p_body,
    p_sender_email,
    p_recipient_email,
    p_gmail_message_id,
    p_gmail_thread_id,
    p_subject,
    p_received_at
  )
  ON CONFLICT (gmail_message_id) DO NOTHING
  RETURNING id INTO v_message_id;

  IF v_message_id IS NULL THEN
    v_is_duplicate := true;

    SELECT
      message.id,
      message.inquiry_id,
      message.sender_id,
      message.message_type::text,
      message.sender_email::text,
      message.recipient_email::text,
      message.subject::text,
      message.body::text,
      message.gmail_thread_id::text,
      message.received_at
    INTO
      v_message_id,
      v_existing_inquiry_id,
      v_existing_sender_id,
      v_existing_message_type,
      v_existing_sender_email,
      v_existing_recipient_email,
      v_existing_subject,
      v_existing_body,
      v_existing_thread_id,
      v_existing_received_at
    FROM public.inquiry_messages AS message
    WHERE message.gmail_message_id = p_gmail_message_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Gmail message conflict could not be resolved'
        USING ERRCODE = '23505';
    END IF;

    IF v_existing_inquiry_id IS DISTINCT FROM p_inquiry_id
      OR v_existing_sender_id IS DISTINCT FROM NULL::uuid
      OR v_existing_message_type IS DISTINCT FROM 'inbound'
      OR v_existing_sender_email IS DISTINCT FROM p_sender_email
      OR v_existing_recipient_email IS DISTINCT FROM p_recipient_email
      OR v_existing_subject IS DISTINCT FROM p_subject
      OR v_existing_body IS DISTINCT FROM p_body
      OR v_existing_thread_id IS DISTINCT FROM p_gmail_thread_id
      OR v_existing_received_at IS DISTINCT FROM p_received_at
    THEN
      RAISE EXCEPTION
        'Gmail message ID already exists with different message data'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  SELECT
    count(*),
    COALESCE(sum(attachment.size_bytes), 0)
  INTO
    v_existing_attachment_count,
    v_existing_total_bytes
  FROM public.inquiry_attachments AS attachment
  WHERE attachment.message_id = v_message_id;

  IF v_existing_attachment_count > 10
    OR v_existing_total_bytes > 26214400
  THEN
    RAISE EXCEPTION
      'Existing attachments exceed the permitted count or aggregate size'
      USING ERRCODE = '22023';
  END IF;

  IF v_is_duplicate THEN
    WITH supplied AS (
      SELECT
        item.gmail_attachment_id,
        btrim(item.file_name) AS file_name,
        lower(btrim(item.mime_type)) AS mime_type,
        item.size_bytes,
        'inquiry-attachments'::text AS bucket_id,
        p_inquiry_id::text || '/'
          || p_gmail_message_id || '/'
          || item.storage_key AS storage_path
      FROM jsonb_to_recordset(v_attachments) AS item(
        gmail_attachment_id text,
        storage_key text,
        file_name text,
        mime_type text,
        size_bytes bigint
      )
    ),
    stored AS (
      SELECT
        attachment.gmail_attachment_id,
        attachment.file_name,
        attachment.mime_type,
        attachment.size_bytes,
        attachment.bucket_id,
        attachment.storage_path
      FROM public.inquiry_attachments AS attachment
      WHERE attachment.message_id = v_message_id
    )
    SELECT EXISTS (
      SELECT 1
      FROM supplied AS s
      FULL JOIN stored AS e
        ON e.gmail_attachment_id = s.gmail_attachment_id
      WHERE s.gmail_attachment_id IS NULL
        OR e.gmail_attachment_id IS NULL
        OR s.file_name IS DISTINCT FROM e.file_name
        OR s.mime_type IS DISTINCT FROM e.mime_type
        OR s.size_bytes IS DISTINCT FROM e.size_bytes
        OR s.bucket_id IS DISTINCT FROM e.bucket_id
        OR s.storage_path IS DISTINCT FROM e.storage_path
    )
    INTO v_attachment_set_mismatch;

    IF v_attachment_set_mismatch THEN
      RAISE EXCEPTION
        'Gmail message retry has a missing, extra, or mismatched attachment'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  FOR v_attachment IN
    SELECT *
    FROM jsonb_to_recordset(v_attachments) AS item(
      gmail_attachment_id text,
      storage_key text,
      file_name text,
      mime_type text,
      size_bytes bigint
    )
  LOOP
    v_expected_storage_path :=
      p_inquiry_id::text
      || '/'
      || p_gmail_message_id
      || '/'
      || v_attachment.storage_key;

    v_attachment_id := NULL;

    INSERT INTO public.inquiry_attachments (
      inquiry_id,
      message_id,
      gmail_attachment_id,
      file_name,
      mime_type,
      size_bytes,
      storage_path
    )
    VALUES (
      p_inquiry_id,
      v_message_id,
      v_attachment.gmail_attachment_id,
      btrim(v_attachment.file_name),
      lower(btrim(v_attachment.mime_type)),
      v_attachment.size_bytes,
      v_expected_storage_path
    )
    ON CONFLICT (message_id, gmail_attachment_id) DO NOTHING
    RETURNING id INTO v_attachment_id;

    IF v_attachment_id IS NULL THEN
      SELECT
        attachment.file_name,
        attachment.mime_type,
        attachment.size_bytes,
        attachment.bucket_id,
        attachment.storage_path
      INTO
        v_existing_file_name,
        v_existing_mime_type,
        v_existing_size_bytes,
        v_existing_bucket_id,
        v_existing_storage_path
      FROM public.inquiry_attachments AS attachment
      WHERE attachment.message_id = v_message_id
        AND attachment.gmail_attachment_id =
          v_attachment.gmail_attachment_id
      FOR UPDATE;

      IF NOT FOUND
        OR v_existing_file_name IS DISTINCT FROM btrim(v_attachment.file_name)
        OR v_existing_mime_type IS DISTINCT FROM lower(btrim(v_attachment.mime_type))
        OR v_existing_size_bytes IS DISTINCT FROM v_attachment.size_bytes
        OR v_existing_bucket_id IS DISTINCT FROM 'inquiry-attachments'
        OR v_existing_storage_path IS DISTINCT FROM v_expected_storage_path
      THEN
        RAISE EXCEPTION
          'Gmail attachment ID already exists with different metadata'
          USING ERRCODE = '23505';
      END IF;
    ELSE
      v_existing_attachment_count := v_existing_attachment_count + 1;
      v_existing_total_bytes :=
        v_existing_total_bytes + v_attachment.size_bytes;

      IF v_existing_attachment_count > 10 THEN
        RAISE EXCEPTION
          'A message may contain no more than 10 attachments'
          USING ERRCODE = '22023';
      END IF;

      IF v_existing_total_bytes > 26214400 THEN
        RAISE EXCEPTION
          'Attachments exceed the 25 MiB aggregate message limit'
          USING ERRCODE = '22023';
      END IF;
    END IF;
  END LOOP;

  RETURN v_message_id;
END;
$function$;

REVOKE ALL PRIVILEGES ON FUNCTION public.import_inbound_gmail_message(
  uuid, text, text, text, text, text, text, timestamptz, jsonb
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.import_inbound_gmail_message(
  uuid, text, text, text, text, text, text, timestamptz, jsonb
)
TO authenticated;

ALTER FUNCTION public.import_inbound_gmail_message(
  uuid, text, text, text, text, text, text, timestamptz, jsonb
) OWNER TO postgres;

ALTER TABLE public.inquiry_attachments OWNER TO postgres;

COMMIT;
