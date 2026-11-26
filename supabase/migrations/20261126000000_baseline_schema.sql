


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "braunwork_private";


ALTER SCHEMA "braunwork_private" OWNER TO "postgres";


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE OR REPLACE FUNCTION "braunwork_private"."sync_inquiry_assignee_directory"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.inquiry_assignee_directory
    WHERE id = OLD.id;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.id IS DISTINCT FROM NEW.id THEN
      DELETE FROM public.inquiry_assignee_directory
      WHERE id = OLD.id;
    END IF;
  END IF;

  IF NEW.is_active IS TRUE THEN
    INSERT INTO public.inquiry_assignee_directory (id, full_name)
    VALUES (NEW.id, NEW.full_name)
    ON CONFLICT (id)
    DO UPDATE SET full_name = EXCLUDED.full_name;
  ELSE
    DELETE FROM public.inquiry_assignee_directory
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "braunwork_private"."sync_inquiry_assignee_directory"() OWNER TO "braunwork_assignee_sync";


CREATE OR REPLACE FUNCTION "public"."admin_assign_inquiry"("p_inquiry_id" "uuid", "p_assigned_to" "uuid", "p_expected_assigned_to" "uuid") RETURNS TABLE("id" "uuid", "assigned_to" "uuid", "updated_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$
DECLARE
  actor_id uuid := auth.uid();
  current_assignee uuid;
BEGIN
  -- Verify the caller is an active inquiry manager
  IF actor_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.staff_profiles AS caller
    WHERE caller.id = actor_id
      AND caller.is_active IS TRUE
      AND (
        caller.role = 'admin'
        OR (
          caller.role = 'staff'
          AND caller.can_manage_inquiries IS TRUE
        )
      )
  ) THEN
    RAISE EXCEPTION 'Inquiry management access is required'
      USING ERRCODE = '42501';
  END IF;

  -- Lock the inquiry to prevent concurrent assignment changes
  SELECT inquiry.assigned_to
  INTO current_assignee
  FROM public.inquiries AS inquiry
  WHERE inquiry.id = p_inquiry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inquiry not found'
      USING ERRCODE = 'P0002';
  END IF;

  -- Verify the assignment has not changed since it was loaded
  IF current_assignee IS DISTINCT FROM p_expected_assigned_to THEN
    RAISE EXCEPTION 'Inquiry assignment changed'
      USING ERRCODE = 'BW002';
  END IF;

  -- Verify the selected staff member is active
  IF p_assigned_to IS NOT NULL THEN
    PERFORM 1
    FROM public.staff_profiles AS assignee
    WHERE assignee.id = p_assigned_to
      AND assignee.is_active IS TRUE
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Assignee must be an active staff member'
        USING ERRCODE = 'BW003';
    END IF;
  END IF;

  -- Update assignment and timestamp
  RETURN QUERY
  UPDATE public.inquiries AS inquiry
  SET assigned_to = p_assigned_to,
      updated_at = pg_catalog.now()
  WHERE inquiry.id = p_inquiry_id
  RETURNING inquiry.id, inquiry.assigned_to, inquiry.updated_at;
END
$$;


ALTER FUNCTION "public"."admin_assign_inquiry"("p_inquiry_id" "uuid", "p_assigned_to" "uuid", "p_expected_assigned_to" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_update_inquiry_follow_up"("p_inquiry_id" "uuid", "p_follow_up_at" timestamp with time zone, "p_follow_up_note" "text") RETURNS TABLE("id" "uuid", "follow_up_at" timestamp with time zone, "follow_up_note" "text", "updated_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$
DECLARE
  actor_id uuid := auth.uid();
  updated_row public.inquiries%ROWTYPE;
BEGIN
  IF actor_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.staff_profiles AS caller
    WHERE caller.id = actor_id
      AND caller.is_active IS TRUE
      AND (
        caller.role = 'admin'
        OR (
          caller.role = 'staff'
          AND caller.can_manage_inquiries IS TRUE
        )
      )
  ) THEN
    RAISE EXCEPTION 'Inquiry management access is required'
      USING ERRCODE = '42501';
  END IF;

  IF (p_follow_up_at IS NULL AND p_follow_up_note IS NOT NULL)
    OR (
      p_follow_up_at IS NOT NULL
      AND (
        p_follow_up_note IS NULL
        OR pg_catalog.length(pg_catalog.btrim(p_follow_up_note)) = 0
        OR pg_catalog.length(pg_catalog.btrim(p_follow_up_note)) > 500
      )
    ) THEN
    RAISE EXCEPTION 'A valid follow-up date and note are required'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.inquiries AS inquiry
  SET follow_up_at = p_follow_up_at,
      follow_up_note = CASE
        WHEN p_follow_up_note IS NULL THEN NULL
        ELSE pg_catalog.btrim(p_follow_up_note)
      END,
      updated_at = pg_catalog.now()
  WHERE inquiry.id = p_inquiry_id
  RETURNING inquiry.* INTO updated_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inquiry not found'
      USING ERRCODE = 'P0002';
  END IF;

  RETURN QUERY
  SELECT
    updated_row.id,
    updated_row.follow_up_at,
    updated_row.follow_up_note,
    updated_row.updated_at;
END
$$;


ALTER FUNCTION "public"."admin_update_inquiry_follow_up"("p_inquiry_id" "uuid", "p_follow_up_at" timestamp with time zone, "p_follow_up_note" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_update_staff_profile"("p_user_id" "uuid", "p_full_name" "text" DEFAULT NULL::"text", "p_role" "text" DEFAULT NULL::"text", "p_is_active" boolean DEFAULT NULL::boolean, "p_can_manage_inquiries" boolean DEFAULT NULL::boolean) RETURNS TABLE("id" "uuid", "full_name" "text", "role" "text", "can_manage_inquiries" boolean, "is_active" boolean, "created_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$
DECLARE
  current_role text;
  current_is_active boolean;
  next_role text;
  next_is_active boolean;
  active_admin_count bigint;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A staff user ID is required';
  END IF;

  IF p_role IS NOT NULL AND p_role NOT IN ('admin', 'staff') THEN
    RAISE EXCEPTION 'The staff role is invalid';
  END IF;

  IF p_full_name IS NULL
    AND p_role IS NULL
    AND p_is_active IS NULL
    AND p_can_manage_inquiries IS NULL THEN
    RAISE EXCEPTION 'At least one staff profile field is required';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(710249834, 1);

  SELECT profile.role, profile.is_active
  INTO current_role, current_is_active
  FROM public.staff_profiles AS profile
  WHERE profile.id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  next_role := COALESCE(p_role, current_role);
  next_is_active := COALESCE(p_is_active, current_is_active);

  IF current_role = 'admin'
    AND current_is_active IS TRUE
    AND (next_role <> 'admin' OR next_is_active IS NOT TRUE) THEN
    SELECT count(*)
    INTO active_admin_count
    FROM public.staff_profiles AS profile
    WHERE profile.role = 'admin'
      AND profile.is_active IS TRUE;

    IF active_admin_count <= 1 THEN
      RAISE EXCEPTION 'At least one active administrator must remain'
        USING ERRCODE = 'BW001';
    END IF;
  END IF;

  RETURN QUERY
  UPDATE public.staff_profiles AS profile
  SET full_name = COALESCE(p_full_name, profile.full_name),
      role = COALESCE(p_role, profile.role),
      is_active = COALESCE(p_is_active, profile.is_active),
      can_manage_inquiries = COALESCE(
        p_can_manage_inquiries,
        profile.can_manage_inquiries
      )
  WHERE profile.id = p_user_id
  RETURNING
    profile.id,
    profile.full_name,
    profile.role,
    profile.can_manage_inquiries,
    profile.is_active,
    profile.created_at;
END
$$;


ALTER FUNCTION "public"."admin_update_staff_profile"("p_user_id" "uuid", "p_full_name" "text", "p_role" "text", "p_is_active" boolean, "p_can_manage_inquiries" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."complete_gmail_reply"("p_actor_id" "uuid", "p_request_id" "uuid", "p_gmail_message_id" "text", "p_gmail_thread_id" "text", "p_sent_at" timestamp with time zone) RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public', 'auth'
    AS $_$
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
$_$;


ALTER FUNCTION "public"."complete_gmail_reply"("p_actor_id" "uuid", "p_request_id" "uuid", "p_gmail_message_id" "text", "p_gmail_thread_id" "text", "p_sent_at" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."import_inbound_gmail_message"("p_inquiry_id" "uuid", "p_gmail_message_id" "text", "p_gmail_thread_id" "text", "p_sender_email" "text", "p_recipient_email" "text", "p_subject" "text", "p_body" "text", "p_received_at" timestamp with time zone, "p_attachments" "jsonb" DEFAULT '[]'::"jsonb") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $_$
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
$_$;


ALTER FUNCTION "public"."import_inbound_gmail_message"("p_inquiry_id" "uuid", "p_gmail_message_id" "text", "p_gmail_thread_id" "text", "p_sender_email" "text", "p_recipient_email" "text", "p_subject" "text", "p_body" "text", "p_received_at" timestamp with time zone, "p_attachments" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."record_inquiry_activity"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$
DECLARE
  actor_id uuid := auth.uid();
  actor_display_name text;
BEGIN
  SELECT profile.full_name
  INTO actor_display_name
  FROM public.staff_profiles AS profile
  WHERE profile.id = actor_id;

  actor_display_name := COALESCE(actor_display_name, 'System');

  -- Record status changes
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.inquiry_activity (
      inquiry_id,
      actor_user_id,
      actor_name,
      activity_type,
      previous_value,
      new_value
    )
    VALUES (
      NEW.id,
      actor_id,
      actor_display_name,
      'status_changed',
      pg_catalog.to_jsonb(OLD.status),
      pg_catalog.to_jsonb(NEW.status)
    );
  END IF;

  -- Record assignment changes
  IF OLD.assigned_to IS DISTINCT FROM NEW.assigned_to THEN
    INSERT INTO public.inquiry_activity (
      inquiry_id,
      actor_user_id,
      actor_name,
      activity_type,
      previous_value,
      new_value
    )
    VALUES (
      NEW.id,
      actor_id,
      actor_display_name,
      'assignment_changed',
      pg_catalog.to_jsonb(OLD.assigned_to),
      pg_catalog.to_jsonb(NEW.assigned_to)
    );
  END IF;

  -- Record follow-up changes
  IF OLD.follow_up_at IS DISTINCT FROM NEW.follow_up_at
    OR OLD.follow_up_note IS DISTINCT FROM NEW.follow_up_note THEN

    INSERT INTO public.inquiry_activity (
      inquiry_id,
      actor_user_id,
      actor_name,
      activity_type,
      previous_value,
      new_value
    )
    VALUES (
      NEW.id,
      actor_id,
      actor_display_name,
      CASE
        WHEN OLD.follow_up_at IS NULL
          AND NEW.follow_up_at IS NOT NULL
          THEN 'follow_up_created'
        WHEN OLD.follow_up_at IS NOT NULL
          AND NEW.follow_up_at IS NULL
          THEN 'follow_up_removed'
        ELSE 'follow_up_updated'
      END,
      pg_catalog.jsonb_build_object(
        'follow_up_at', OLD.follow_up_at,
        'follow_up_note', OLD.follow_up_note
      ),
      pg_catalog.jsonb_build_object(
        'follow_up_at', NEW.follow_up_at,
        'follow_up_note', NEW.follow_up_note
      )
    );
  END IF;

  RETURN NEW;
END
$$;


ALTER FUNCTION "public"."record_inquiry_activity"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reserve_gmail_reply"("p_request_id" "uuid", "p_inquiry_id" "uuid", "p_reply_to_message_id" "uuid", "p_payload_hash" "text", "p_rfc_message_id" "text", "p_sender_email" "text", "p_recipient_email" "text", "p_subject" "text", "p_body" "text", "p_requested_thread_id" "text", "p_in_reply_to" "text", "p_references_header" "text") RETURNS TABLE("request_status" "text", "is_new" boolean, "rfc_message_id" "text", "sent_gmail_message_id" "text", "sent_gmail_thread_id" "text", "outbound_message_id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public', 'auth'
    AS $_$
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
$_$;


ALTER FUNCTION "public"."reserve_gmail_reply"("p_request_id" "uuid", "p_inquiry_id" "uuid", "p_reply_to_message_id" "uuid", "p_payload_hash" "text", "p_rfc_message_id" "text", "p_sender_email" "text", "p_recipient_email" "text", "p_subject" "text", "p_body" "text", "p_requested_thread_id" "text", "p_in_reply_to" "text", "p_references_header" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."rls_auto_enable"() RETURNS "event_trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog'
    AS $$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$$;


ALTER FUNCTION "public"."rls_auto_enable"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."save_inbound_gmail_html_body"("p_gmail_message_id" "text", "p_html_body" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public', 'auth'
    AS $_$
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
$_$;


ALTER FUNCTION "public"."save_inbound_gmail_html_body"("p_gmail_message_id" "text", "p_html_body" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_gmail_reply_outcome"("p_actor_id" "uuid", "p_request_id" "uuid", "p_outcome" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public', 'auth'
    AS $$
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
$$;


ALTER FUNCTION "public"."set_gmail_reply_outcome"("p_actor_id" "uuid", "p_request_id" "uuid", "p_outcome" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."submit_public_inquiry"("p_name" "text", "p_email" "text", "p_phone" "text", "p_category" "text", "p_subject" "text", "p_message" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'pg_temp'
    AS $$
BEGIN
    IF p_name IS NULL OR pg_catalog.btrim(p_name) = '' THEN
        RAISE EXCEPTION 'Name is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_email IS NULL OR pg_catalog.btrim(p_email) = '' THEN
        RAISE EXCEPTION 'Email is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_category IS NULL OR pg_catalog.btrim(p_category) = '' THEN
        RAISE EXCEPTION 'Category is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_subject IS NULL OR pg_catalog.btrim(p_subject) = '' THEN
        RAISE EXCEPTION 'Subject is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_message IS NULL OR pg_catalog.btrim(p_message) = '' THEN
        RAISE EXCEPTION 'Message is required'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.inquiries (
        name,
        email,
        phone,
        category,
        subject,
        message
    )
    VALUES (
        pg_catalog.btrim(p_name),
        pg_catalog.btrim(p_email),
        NULLIF(pg_catalog.btrim(p_phone), ''),
        pg_catalog.btrim(p_category),
        pg_catalog.btrim(p_subject),
        pg_catalog.btrim(p_message)
    );
END;
$$;


ALTER FUNCTION "public"."submit_public_inquiry"("p_name" "text", "p_email" "text", "p_phone" "text", "p_category" "text", "p_subject" "text", "p_message" "text") OWNER TO "braunwork_function_owner";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."gmail_reply_attempts" (
    "request_id" "uuid" NOT NULL,
    "inquiry_id" "uuid" NOT NULL,
    "requested_by" "uuid" NOT NULL,
    "reply_to_message_id" "uuid",
    "payload_hash" "text" NOT NULL,
    "rfc_message_id" "text" NOT NULL,
    "sender_email" "text" NOT NULL,
    "recipient_email" "text" NOT NULL,
    "subject" "text" NOT NULL,
    "body" "text" NOT NULL,
    "requested_thread_id" "text",
    "in_reply_to" "text",
    "references_header" "text",
    "status" "text" DEFAULT 'sending'::"text" NOT NULL,
    "sent_gmail_message_id" "text",
    "sent_gmail_thread_id" "text",
    "outbound_message_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "sent_at" timestamp with time zone,
    CONSTRAINT "gmail_reply_attempts_body_check" CHECK ((("length"("btrim"("body")) >= 1) AND ("length"("btrim"("body")) <= 10000))),
    CONSTRAINT "gmail_reply_attempts_email_check" CHECK ((("sender_email" ~* '^[^[:space:]<>@]+@[^[:space:]<>@]+$'::"text") AND ("recipient_email" ~* '^[^[:space:]<>@]+@[^[:space:]<>@]+$'::"text"))),
    CONSTRAINT "gmail_reply_attempts_payload_hash_check" CHECK (("payload_hash" ~ '^[0-9a-f]{64}$'::"text")),
    CONSTRAINT "gmail_reply_attempts_sent_state_check" CHECK (((("status" = 'sent'::"text") AND ("sent_gmail_message_id" IS NOT NULL) AND ("sent_gmail_thread_id" IS NOT NULL) AND ("outbound_message_id" IS NOT NULL) AND ("sent_at" IS NOT NULL)) OR (("status" <> 'sent'::"text") AND ("sent_gmail_message_id" IS NULL) AND ("sent_gmail_thread_id" IS NULL) AND ("outbound_message_id" IS NULL) AND ("sent_at" IS NULL)))),
    CONSTRAINT "gmail_reply_attempts_status_check" CHECK (("status" = ANY (ARRAY['sending'::"text", 'uncertain'::"text", 'failed'::"text", 'sent'::"text"]))),
    CONSTRAINT "gmail_reply_attempts_subject_check" CHECK (((("length"("btrim"("subject")) >= 1) AND ("length"("btrim"("subject")) <= 998)) AND ("subject" !~ '[[:cntrl:]]'::"text"))),
    CONSTRAINT "gmail_reply_attempts_thread_check" CHECK (((("requested_thread_id" IS NULL) AND ("in_reply_to" IS NULL) AND ("references_header" IS NULL)) OR (("requested_thread_id" ~ '^[A-Za-z0-9_-]{1,255}$'::"text") AND ("length"(COALESCE("in_reply_to", ''::"text")) <= 998) AND (COALESCE("in_reply_to", ''::"text") !~ '[[:cntrl:]]'::"text") AND (COALESCE("references_header", ''::"text") !~ '[[:cntrl:]]'::"text") AND ("length"(COALESCE("references_header", ''::"text")) <= 4096))))
);


ALTER TABLE "public"."gmail_reply_attempts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."google_mailbox_connections" (
    "connection_key" "text" DEFAULT 'shared'::"text" NOT NULL,
    "mailbox_email" "text" NOT NULL,
    "secret_reference" "text" NOT NULL,
    "secret_version" "text" NOT NULL,
    "scopes" "text"[] NOT NULL,
    "connected_by" "uuid" NOT NULL,
    "connected_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "google_mailbox_connection_email_normalized" CHECK ((("length"("mailbox_email") <= 254) AND ("mailbox_email" = "lower"("btrim"("mailbox_email"))))),
    CONSTRAINT "google_mailbox_connection_scopes_nonempty" CHECK (("cardinality"("scopes") > 0)),
    CONSTRAINT "google_mailbox_connection_secret_reference_nonempty" CHECK (("length"("btrim"("secret_reference")) > 0)),
    CONSTRAINT "google_mailbox_connection_secret_version_nonempty" CHECK (("length"("btrim"("secret_version")) > 0)),
    CONSTRAINT "google_mailbox_connection_singleton" CHECK (("connection_key" = 'shared'::"text"))
);


ALTER TABLE "public"."google_mailbox_connections" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."google_oauth_state_transactions" (
    "state_hash" "text" NOT NULL,
    "admin_user_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "consumed_at" timestamp with time zone,
    CONSTRAINT "google_oauth_state_consumed_after_creation" CHECK ((("consumed_at" IS NULL) OR ("consumed_at" >= "created_at"))),
    CONSTRAINT "google_oauth_state_expiration_after_creation" CHECK (("expires_at" > "created_at")),
    CONSTRAINT "google_oauth_state_hash_format" CHECK (("state_hash" ~ '^[0-9a-f]{64}$'::"text"))
);


ALTER TABLE "public"."google_oauth_state_transactions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."inquiries" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "email" "text" NOT NULL,
    "phone" "text",
    "category" "text" NOT NULL,
    "subject" "text" NOT NULL,
    "message" "text" NOT NULL,
    "status" "text" DEFAULT 'new'::"text" NOT NULL,
    "assigned_to" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "follow_up_at" timestamp with time zone,
    "follow_up_note" "text",
    CONSTRAINT "inquiries_status_check" CHECK (("status" = ANY (ARRAY['new'::"text", 'in_progress'::"text", 'waiting'::"text", 'resolved'::"text", 'archived'::"text"])))
);


ALTER TABLE "public"."inquiries" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."inquiry_activity" (
    "id" bigint NOT NULL,
    "inquiry_id" "uuid" NOT NULL,
    "actor_user_id" "uuid",
    "actor_name" "text",
    "activity_type" "text" NOT NULL,
    "previous_value" "jsonb",
    "new_value" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "inquiry_activity_activity_type_check" CHECK (("activity_type" = ANY (ARRAY['status_changed'::"text", 'assignment_changed'::"text", 'follow_up_created'::"text", 'follow_up_updated'::"text", 'follow_up_removed'::"text"])))
);


ALTER TABLE "public"."inquiry_activity" OWNER TO "postgres";


ALTER TABLE "public"."inquiry_activity" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."inquiry_activity_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."inquiry_assignee_directory" (
    "id" "uuid" NOT NULL,
    "full_name" "text"
);

ALTER TABLE ONLY "public"."inquiry_assignee_directory" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."inquiry_assignee_directory" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."inquiry_attachments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "inquiry_id" "uuid" NOT NULL,
    "message_id" "uuid" NOT NULL,
    "gmail_attachment_id" "text" NOT NULL,
    "file_name" "text" NOT NULL,
    "mime_type" "text" NOT NULL,
    "size_bytes" bigint NOT NULL,
    "bucket_id" "text" DEFAULT 'inquiry-attachments'::"text" NOT NULL,
    "storage_path" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "inquiry_attachments_bucket_check" CHECK (("bucket_id" = 'inquiry-attachments'::"text")),
    CONSTRAINT "inquiry_attachments_file_name_check" CHECK (((("length"("btrim"("file_name")) >= 1) AND ("length"("btrim"("file_name")) <= 255)) AND ("file_name" !~ '[[:cntrl:]]'::"text"))),
    CONSTRAINT "inquiry_attachments_mime_type_check" CHECK (("mime_type" = ANY (ARRAY['image/jpeg'::"text", 'image/png'::"text", 'image/webp'::"text", 'application/pdf'::"text", 'text/plain'::"text", 'text/csv'::"text", 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'::"text", 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'::"text", 'application/vnd.openxmlformats-officedocument.presentationml.presentation'::"text"]))),
    CONSTRAINT "inquiry_attachments_path_check" CHECK (("storage_path" ~ (('^'::"text" || ("inquiry_id")::"text") || '/[A-Za-z0-9_-]+/[0-9a-f]{64}$'::"text"))),
    CONSTRAINT "inquiry_attachments_size_check" CHECK ((("size_bytes" > 0) AND ("size_bytes" <= 20971520)))
);


ALTER TABLE "public"."inquiry_attachments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."inquiry_messages" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "inquiry_id" "uuid" NOT NULL,
    "sender_id" "uuid",
    "message_type" "text" NOT NULL,
    "body" "text" NOT NULL,
    "sender_email" "text",
    "recipient_email" "text",
    "gmail_message_id" "text",
    "gmail_thread_id" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "subject" "text",
    "received_at" timestamp with time zone,
    "html_body" "text",
    CONSTRAINT "inquiry_messages_message_type_check" CHECK (("message_type" = ANY (ARRAY['inbound'::"text", 'outbound'::"text", 'internal_note'::"text"])))
);


ALTER TABLE "public"."inquiry_messages" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."staff_profiles" (
    "id" "uuid" NOT NULL,
    "full_name" "text",
    "role" "text" DEFAULT 'staff'::"text" NOT NULL,
    "can_manage_inquiries" boolean DEFAULT false NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "staff_profiles_role_check" CHECK (("role" = ANY (ARRAY['admin'::"text", 'staff'::"text"])))
);


ALTER TABLE "public"."staff_profiles" OWNER TO "postgres";


ALTER TABLE ONLY "public"."gmail_reply_attempts"
    ADD CONSTRAINT "gmail_reply_attempts_pkey" PRIMARY KEY ("request_id");



ALTER TABLE ONLY "public"."gmail_reply_attempts"
    ADD CONSTRAINT "gmail_reply_attempts_rfc_message_id_key" UNIQUE ("rfc_message_id");



ALTER TABLE ONLY "public"."gmail_reply_attempts"
    ADD CONSTRAINT "gmail_reply_attempts_sent_gmail_message_id_key" UNIQUE ("sent_gmail_message_id");



ALTER TABLE ONLY "public"."google_mailbox_connections"
    ADD CONSTRAINT "google_mailbox_connections_pkey" PRIMARY KEY ("connection_key");



ALTER TABLE ONLY "public"."google_oauth_state_transactions"
    ADD CONSTRAINT "google_oauth_state_transactions_pkey" PRIMARY KEY ("state_hash");



ALTER TABLE ONLY "public"."inquiries"
    ADD CONSTRAINT "inquiries_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."inquiry_activity"
    ADD CONSTRAINT "inquiry_activity_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."inquiry_assignee_directory"
    ADD CONSTRAINT "inquiry_assignee_directory_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."inquiry_attachments"
    ADD CONSTRAINT "inquiry_attachments_bucket_path_key" UNIQUE ("bucket_id", "storage_path");



ALTER TABLE ONLY "public"."inquiry_attachments"
    ADD CONSTRAINT "inquiry_attachments_message_attachment_key" UNIQUE ("message_id", "gmail_attachment_id");



ALTER TABLE ONLY "public"."inquiry_attachments"
    ADD CONSTRAINT "inquiry_attachments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."inquiry_messages"
    ADD CONSTRAINT "inquiry_messages_gmail_message_id_key" UNIQUE ("gmail_message_id");



ALTER TABLE ONLY "public"."inquiry_messages"
    ADD CONSTRAINT "inquiry_messages_id_inquiry_id_import_key" UNIQUE ("id", "inquiry_id");



ALTER TABLE ONLY "public"."inquiry_messages"
    ADD CONSTRAINT "inquiry_messages_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."staff_profiles"
    ADD CONSTRAINT "staff_profiles_pkey" PRIMARY KEY ("id");



CREATE UNIQUE INDEX "gmail_reply_attempts_one_pending_per_inquiry_idx" ON "public"."gmail_reply_attempts" USING "btree" ("inquiry_id") WHERE ("status" = ANY (ARRAY['sending'::"text", 'uncertain'::"text"]));



CREATE INDEX "google_oauth_state_admin_created_idx" ON "public"."google_oauth_state_transactions" USING "btree" ("admin_user_id", "created_at" DESC);



CREATE INDEX "google_oauth_state_expiration_idx" ON "public"."google_oauth_state_transactions" USING "btree" ("expires_at") WHERE ("consumed_at" IS NULL);



CREATE INDEX "inquiries_assigned_to_idx" ON "public"."inquiries" USING "btree" ("assigned_to");



CREATE INDEX "inquiries_follow_up_at_idx" ON "public"."inquiries" USING "btree" ("follow_up_at") WHERE ("follow_up_at" IS NOT NULL);



CREATE INDEX "inquiries_status_idx" ON "public"."inquiries" USING "btree" ("status");



CREATE INDEX "inquiry_activity_inquiry_created_idx" ON "public"."inquiry_activity" USING "btree" ("inquiry_id", "created_at", "id");



CREATE INDEX "inquiry_attachments_inquiry_id_idx" ON "public"."inquiry_attachments" USING "btree" ("inquiry_id");



CREATE INDEX "inquiry_attachments_message_id_idx" ON "public"."inquiry_attachments" USING "btree" ("message_id");



CREATE INDEX "inquiry_messages_gmail_thread_id_idx" ON "public"."inquiry_messages" USING "btree" ("gmail_thread_id");



CREATE INDEX "inquiry_messages_inquiry_id_idx" ON "public"."inquiry_messages" USING "btree" ("inquiry_id");



CREATE OR REPLACE TRIGGER "record_inquiry_activity" AFTER UPDATE OF "status", "assigned_to", "follow_up_at", "follow_up_note" ON "public"."inquiries" FOR EACH ROW EXECUTE FUNCTION "public"."record_inquiry_activity"();



CREATE OR REPLACE TRIGGER "sync_inquiry_assignee_directory" AFTER INSERT OR DELETE OR UPDATE OF "id", "full_name", "is_active" ON "public"."staff_profiles" FOR EACH ROW EXECUTE FUNCTION "braunwork_private"."sync_inquiry_assignee_directory"();



ALTER TABLE ONLY "public"."gmail_reply_attempts"
    ADD CONSTRAINT "gmail_reply_attempts_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."gmail_reply_attempts"
    ADD CONSTRAINT "gmail_reply_attempts_outbound_message_id_fkey" FOREIGN KEY ("outbound_message_id") REFERENCES "public"."inquiry_messages"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."gmail_reply_attempts"
    ADD CONSTRAINT "gmail_reply_attempts_reply_to_message_id_fkey" FOREIGN KEY ("reply_to_message_id") REFERENCES "public"."inquiry_messages"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."gmail_reply_attempts"
    ADD CONSTRAINT "gmail_reply_attempts_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "public"."staff_profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."google_mailbox_connections"
    ADD CONSTRAINT "google_mailbox_connections_connected_by_fkey" FOREIGN KEY ("connected_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."google_oauth_state_transactions"
    ADD CONSTRAINT "google_oauth_state_transactions_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."inquiries"
    ADD CONSTRAINT "inquiries_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."inquiry_activity"
    ADD CONSTRAINT "inquiry_activity_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "public"."staff_profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."inquiry_activity"
    ADD CONSTRAINT "inquiry_activity_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."inquiry_attachments"
    ADD CONSTRAINT "inquiry_attachments_inquiry_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."inquiry_attachments"
    ADD CONSTRAINT "inquiry_attachments_message_inquiry_fk" FOREIGN KEY ("message_id", "inquiry_id") REFERENCES "public"."inquiry_messages"("id", "inquiry_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."inquiry_messages"
    ADD CONSTRAINT "inquiry_messages_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."inquiry_messages"
    ADD CONSTRAINT "inquiry_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."staff_profiles"
    ADD CONSTRAINT "staff_profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



CREATE POLICY "Authenticated users can read their own active staff profile" ON "public"."staff_profiles" FOR SELECT TO "authenticated" USING ((("id" = "auth"."uid"()) AND ("is_active" = true)));



CREATE POLICY "Function owner can submit public inquiries" ON "public"."inquiries" FOR INSERT TO "braunwork_function_owner" WITH CHECK (true);



CREATE POLICY "Inquiry managers can add internal notes" ON "public"."inquiry_messages" FOR INSERT TO "authenticated" WITH CHECK ((("message_type" = 'internal_note'::"text") AND ("sender_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."staff_profiles" "sp"
  WHERE (("sp"."id" = "auth"."uid"()) AND ("sp"."is_active" = true) AND (("sp"."role" = 'admin'::"text") OR ("sp"."can_manage_inquiries" = true)))))));



CREATE POLICY "Inquiry managers can update inquiries" ON "public"."inquiries" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."staff_profiles" "sp"
  WHERE (("sp"."id" = "auth"."uid"()) AND ("sp"."is_active" = true) AND (("sp"."role" = 'admin'::"text") OR ("sp"."can_manage_inquiries" = true)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."staff_profiles" "sp"
  WHERE (("sp"."id" = "auth"."uid"()) AND ("sp"."is_active" = true) AND (("sp"."role" = 'admin'::"text") OR ("sp"."can_manage_inquiries" = true))))));



CREATE POLICY "Inquiry managers can view inquiries" ON "public"."inquiries" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."staff_profiles" "sp"
  WHERE (("sp"."id" = "auth"."uid"()) AND ("sp"."is_active" = true) AND (("sp"."role" = 'admin'::"text") OR ("sp"."can_manage_inquiries" = true))))));



CREATE POLICY "Inquiry managers can view inquiry attachments" ON "public"."inquiry_attachments" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."staff_profiles" "caller"
  WHERE (("caller"."id" = "auth"."uid"()) AND ("caller"."is_active" IS TRUE) AND (("caller"."role" = 'admin'::"text") OR (("caller"."role" = 'staff'::"text") AND ("caller"."can_manage_inquiries" IS TRUE)))))));



CREATE POLICY "Inquiry managers can view messages" ON "public"."inquiry_messages" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."staff_profiles" "sp"
  WHERE (("sp"."id" = "auth"."uid"()) AND ("sp"."is_active" = true) AND (("sp"."role" = 'admin'::"text") OR ("sp"."can_manage_inquiries" = true))))));



ALTER TABLE "public"."gmail_reply_attempts" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."google_mailbox_connections" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."google_oauth_state_transactions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."inquiries" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."inquiry_activity" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "inquiry_activity_read_access" ON "public"."inquiry_activity" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."staff_profiles" "caller"
  WHERE (("caller"."id" = "auth"."uid"()) AND ("caller"."is_active" IS TRUE) AND (("caller"."role" = 'admin'::"text") OR (("caller"."role" = 'staff'::"text") AND ("caller"."can_manage_inquiries" IS TRUE)))))));



ALTER TABLE "public"."inquiry_assignee_directory" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "inquiry_assignee_directory_manager_read_access" ON "public"."inquiry_assignee_directory" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."staff_profiles" "caller"
  WHERE (("caller"."id" = "auth"."uid"()) AND ("caller"."is_active" IS TRUE) AND (("caller"."role" = 'admin'::"text") OR (("caller"."role" = 'staff'::"text") AND ("caller"."can_manage_inquiries" IS TRUE)))))));



CREATE POLICY "inquiry_assignee_directory_read_access" ON "public"."inquiry_assignee_directory" FOR SELECT TO "authenticated" USING (((EXISTS ( SELECT 1
   FROM "public"."staff_profiles" "caller_profile"
  WHERE (("caller_profile"."id" = "auth"."uid"()) AND ("caller_profile"."is_active" IS TRUE) AND (("caller_profile"."role" = 'admin'::"text") OR (("caller_profile"."role" = 'staff'::"text") AND ("caller_profile"."can_manage_inquiries" IS TRUE)))))) AND (EXISTS ( SELECT 1
   FROM "public"."inquiries" "visible_inquiry"
  WHERE ("visible_inquiry"."assigned_to" = "inquiry_assignee_directory"."id")))));



CREATE POLICY "inquiry_assignee_directory_sync_access" ON "public"."inquiry_assignee_directory" TO "braunwork_assignee_sync" USING (true) WITH CHECK (true);



ALTER TABLE "public"."inquiry_attachments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."inquiry_messages" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."staff_profiles" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "braunwork_private" TO "braunwork_assignee_sync";



GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";
GRANT USAGE ON SCHEMA "public" TO "braunwork_assignee_sync";



REVOKE ALL ON FUNCTION "braunwork_private"."sync_inquiry_assignee_directory"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."admin_assign_inquiry"("p_inquiry_id" "uuid", "p_assigned_to" "uuid", "p_expected_assigned_to" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_assign_inquiry"("p_inquiry_id" "uuid", "p_assigned_to" "uuid", "p_expected_assigned_to" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_update_inquiry_follow_up"("p_inquiry_id" "uuid", "p_follow_up_at" timestamp with time zone, "p_follow_up_note" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_update_inquiry_follow_up"("p_inquiry_id" "uuid", "p_follow_up_at" timestamp with time zone, "p_follow_up_note" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_update_staff_profile"("p_user_id" "uuid", "p_full_name" "text", "p_role" "text", "p_is_active" boolean, "p_can_manage_inquiries" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_update_staff_profile"("p_user_id" "uuid", "p_full_name" "text", "p_role" "text", "p_is_active" boolean, "p_can_manage_inquiries" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."complete_gmail_reply"("p_actor_id" "uuid", "p_request_id" "uuid", "p_gmail_message_id" "text", "p_gmail_thread_id" "text", "p_sent_at" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."complete_gmail_reply"("p_actor_id" "uuid", "p_request_id" "uuid", "p_gmail_message_id" "text", "p_gmail_thread_id" "text", "p_sent_at" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."import_inbound_gmail_message"("p_inquiry_id" "uuid", "p_gmail_message_id" "text", "p_gmail_thread_id" "text", "p_sender_email" "text", "p_recipient_email" "text", "p_subject" "text", "p_body" "text", "p_received_at" timestamp with time zone, "p_attachments" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."import_inbound_gmail_message"("p_inquiry_id" "uuid", "p_gmail_message_id" "text", "p_gmail_thread_id" "text", "p_sender_email" "text", "p_recipient_email" "text", "p_subject" "text", "p_body" "text", "p_received_at" timestamp with time zone, "p_attachments" "jsonb") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."record_inquiry_activity"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."reserve_gmail_reply"("p_request_id" "uuid", "p_inquiry_id" "uuid", "p_reply_to_message_id" "uuid", "p_payload_hash" "text", "p_rfc_message_id" "text", "p_sender_email" "text", "p_recipient_email" "text", "p_subject" "text", "p_body" "text", "p_requested_thread_id" "text", "p_in_reply_to" "text", "p_references_header" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reserve_gmail_reply"("p_request_id" "uuid", "p_inquiry_id" "uuid", "p_reply_to_message_id" "uuid", "p_payload_hash" "text", "p_rfc_message_id" "text", "p_sender_email" "text", "p_recipient_email" "text", "p_subject" "text", "p_body" "text", "p_requested_thread_id" "text", "p_in_reply_to" "text", "p_references_header" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."save_inbound_gmail_html_body"("p_gmail_message_id" "text", "p_html_body" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_inbound_gmail_html_body"("p_gmail_message_id" "text", "p_html_body" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."set_gmail_reply_outcome"("p_actor_id" "uuid", "p_request_id" "uuid", "p_outcome" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_gmail_reply_outcome"("p_actor_id" "uuid", "p_request_id" "uuid", "p_outcome" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."submit_public_inquiry"("p_name" "text", "p_email" "text", "p_phone" "text", "p_category" "text", "p_subject" "text", "p_message" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."submit_public_inquiry"("p_name" "text", "p_email" "text", "p_phone" "text", "p_category" "text", "p_subject" "text", "p_message" "text") TO "service_role";



GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."google_mailbox_connections" TO "service_role";



GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."google_oauth_state_transactions" TO "service_role";



GRANT SELECT ON TABLE "public"."inquiries" TO "authenticated";



GRANT INSERT("name") ON TABLE "public"."inquiries" TO "braunwork_function_owner";



GRANT INSERT("email") ON TABLE "public"."inquiries" TO "braunwork_function_owner";



GRANT INSERT("phone") ON TABLE "public"."inquiries" TO "braunwork_function_owner";



GRANT INSERT("category") ON TABLE "public"."inquiries" TO "braunwork_function_owner";



GRANT INSERT("subject") ON TABLE "public"."inquiries" TO "braunwork_function_owner";



GRANT INSERT("message") ON TABLE "public"."inquiries" TO "braunwork_function_owner";



GRANT UPDATE("status") ON TABLE "public"."inquiries" TO "authenticated";



GRANT UPDATE("assigned_to") ON TABLE "public"."inquiries" TO "authenticated";



GRANT UPDATE("updated_at") ON TABLE "public"."inquiries" TO "authenticated";



GRANT SELECT ON TABLE "public"."inquiry_activity" TO "authenticated";



GRANT SELECT ON TABLE "public"."inquiry_assignee_directory" TO "authenticated";
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."inquiry_assignee_directory" TO "braunwork_assignee_sync";



GRANT SELECT ON TABLE "public"."inquiry_attachments" TO "authenticated";



GRANT SELECT ON TABLE "public"."inquiry_messages" TO "authenticated";



GRANT INSERT("inquiry_id") ON TABLE "public"."inquiry_messages" TO "authenticated";



GRANT INSERT("sender_id") ON TABLE "public"."inquiry_messages" TO "authenticated";



GRANT INSERT("message_type") ON TABLE "public"."inquiry_messages" TO "authenticated";



GRANT INSERT("body") ON TABLE "public"."inquiry_messages" TO "authenticated";



GRANT SELECT ON TABLE "public"."staff_profiles" TO "authenticated";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."staff_profiles" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";







