-- Run and commit this prerequisite before gmail_reply_and_html_support.sql.
-- PostgreSQL 12+ permits adding an enum value in a transaction, but the new
-- value cannot be used until that transaction commits.
BEGIN;

SELECT pg_advisory_xact_lock(1296192840, 1196444243);

DO $preflight$
DECLARE
  v_messages oid := to_regclass('public.inquiry_messages');
  v_message_type_oid oid;
  v_message_type_kind "char";
  v_constraint record;
BEGIN
  IF current_setting('server_version_num')::integer < 120000 THEN
    RAISE EXCEPTION
      'This migration requires PostgreSQL 12 or later for transactional enum changes';
  END IF;

  IF v_messages IS NULL THEN
    RAISE EXCEPTION 'public.inquiry_messages is missing';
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

  IF v_message_type_kind <> 'e'
    AND v_message_type_oid NOT IN (
      'text'::regtype,
      'character varying'::regtype
    )
  THEN
    RAISE EXCEPTION
      'inquiry_messages.message_type must be text, varchar, or an enum';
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
        'A message_type check constraint must permit outbound before proceeding';
    END IF;
  END LOOP;
END;
$preflight$;

SET LOCAL ROLE postgres;

DO $ensure_outbound_message_type$
DECLARE
  v_message_type_oid oid;
  v_message_type_kind "char";
  v_type_schema name;
  v_type_name name;
BEGIN
  SELECT attribute.atttypid, type.typtype, namespace.nspname, type.typname
  INTO
    v_message_type_oid,
    v_message_type_kind,
    v_type_schema,
    v_type_name
  FROM pg_attribute AS attribute
  JOIN pg_type AS type ON type.oid = attribute.atttypid
  JOIN pg_namespace AS namespace ON namespace.oid = type.typnamespace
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
    EXECUTE format(
      'ALTER TYPE %I.%I ADD VALUE %L',
      v_type_schema,
      v_type_name,
      'outbound'
    );
  END IF;
END;
$ensure_outbound_message_type$;

COMMIT;
