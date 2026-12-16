-- C1 pre-commit check (written 2026-12-16). NOT run on its own: the runner
-- (tools/shared-db/apply.mjs, composeCustomers) puts it INSIDE the
-- transaction of backend/sql/c1_customers.sql, right before that file's
-- final COMMIT line, after reading the values of sql/customers_snapshot.sql
-- twice in the same transaction: right after BEGIN, before anything
-- changed ("c1gate_before.*"), and right here, after everything changed
-- ("c1gate_after.*"); the runner also sets its expected values
-- ("c1gate_expect.*", the same ones its look from outside uses after the
-- COMMIT). Any value that is not as designed, or anything that must stay
-- as it was and changed, raises an error: psql stops (ON_ERROR_STOP), the
-- COMMIT line is never reached and the database undoes the whole
-- transaction. It only reads; its message names keys and shows counts,
-- names and hashes, never a stored value.
DO $c1gate$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_key text;
  v_before jsonb;
  v_after jsonb;
  v_expect jsonb;
BEGIN
  -- What the change adds: exactly as designed.
  FOREACH v_key IN ARRAY ARRAY['c_tables', 'c_rows', 'c_inquiry_column', 'c_inquiry_column_rights', 'c_policies', 'c_grants',
                               'c_public_grants', 'c_functions', 'c_triggers', 'c_realtime', 'c_structure', 'c_acl'] LOOP
    v_after := nullif(current_setting('c1gate_after.' || v_key, true), '')::jsonb;
    v_expect := nullif(current_setting('c1gate_expect.' || v_key, true), '')::jsonb;
    IF v_after IS NULL OR v_expect IS NULL OR v_after IS DISTINCT FROM v_expect THEN
      v_problems := v_problems || format('%s is not as designed: %s', v_key, left(coalesce(v_after::text, 'not readable'), 240));
    END IF;
  END LOOP;
  -- What must stay as it was: the same as at the start of this transaction.
  FOREACH v_key IN ARRAY ARRAY['c_order', 'c_prereqs', 'c_inquiries', 'c_inquiry_rows', 'c_other_tables', 'c_other_functions',
                               'c_elsewhere', 'c_roles', 'c_schemas'] LOOP
    v_before := nullif(current_setting('c1gate_before.' || v_key, true), '')::jsonb;
    v_after := nullif(current_setting('c1gate_after.' || v_key, true), '')::jsonb;
    IF v_before IS NULL OR v_after IS NULL OR v_after IS DISTINCT FROM v_before THEN
      v_problems := v_problems || format('%s changed during the change%s', v_key,
        CASE WHEN v_key = 'c_inquiry_rows' THEN ' (a new inquiry may have arrived at that moment, so start again later)' ELSE '' END);
    END IF;
  END LOOP;
  -- The triggers on inquiries: the ones it had, plus exactly the two of the change.
  v_before := nullif(current_setting('c1gate_before.c_inquiry_triggers', true), '')::jsonb;
  v_after := nullif(current_setting('c1gate_after.c_inquiry_triggers', true), '')::jsonb;
  v_expect := (SELECT coalesce(jsonb_agg(y.x ORDER BY y.x COLLATE "C"), '[]'::jsonb) FROM (
                 SELECT jsonb_array_elements_text(v_before) AS x
                 UNION ALL SELECT unnest(ARRAY['inquiries_customer_link_guard:O', 'inquiries_customer_link_log:O'])) AS y);
  IF v_before IS NULL OR v_after IS NULL OR v_after IS DISTINCT FROM v_expect THEN
    v_problems := v_problems || format('c_inquiry_triggers are not the ones before plus the two of the change: %s', left(coalesce(v_after::text, 'not readable'), 240));
  END IF;
  IF cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'C1 pre-commit check failed: %', array_to_string(v_problems, '; ')
      USING HINT = 'Nothing was committed: the database undoes the whole transaction.';
  END IF;
  RAISE NOTICE 'C1 pre-commit check passed';
END
$c1gate$;
