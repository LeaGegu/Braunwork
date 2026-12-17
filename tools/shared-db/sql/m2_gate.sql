-- M2 pre-commit check (written 2026-12-17). NOT run on its own: the runner
-- (tools/shared-db/apply.mjs, composeM2) puts it INSIDE the transaction of
-- backend/sql/m2_inquiry_email.sql, right before that file's final COMMIT
-- line, after reading the values of sql/m2_snapshot.sql twice in the same
-- transaction: right after BEGIN, before anything changed
-- ("m2gate_before.*"), and right here, after everything changed
-- ("m2gate_after.*"); the runner also sets its expected values
-- ("m2gate_expect.*", the same ones its look from outside uses after the
-- COMMIT). Any value that is not as designed, or anything that must stay
-- as it was and changed, raises an error: psql stops (ON_ERROR_STOP), the
-- COMMIT line is never reached and the database undoes the whole
-- transaction. It only reads; its message names keys and shows counts,
-- names and hashes, never a stored value.
--
-- The three tables M2 changes are compared with their own state at BEGIN:
-- each must be exactly "before + the designed changes" (m_altered_delta):
-- columns added or changed as designed and no other column touched; the
-- listed rules removed, the designed rules and unique keys added (one rule
-- replaced under its old name), every other rule as before; the designed
-- indexes added, every other index as before; owner, rights, row-level
-- security, policies and triggers exactly as before.
DO $m2gate$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_key text;
  v_table text;
  v_before jsonb;
  v_after jsonb;
  v_expect jsonb;
  v_b jsonb;
  v_a jsonb;
  v_d jsonb;
  v_drop text;
  v_constraints jsonb;
BEGIN
  -- What the change adds: exactly as designed (the new tables still empty).
  FOREACH v_key IN ARRAY ARRAY['m_tables', 'm_rows', 'm_policies', 'm_grants', 'm_public_grants', 'm_functions', 'm_triggers',
                               'm_checks', 'm_realtime', 'm_structure', 'm_acl', 'm_new_values'] LOOP
    v_after := nullif(current_setting('m2gate_after.' || v_key, true), '')::jsonb;
    v_expect := nullif(current_setting('m2gate_expect.' || v_key, true), '')::jsonb;
    IF v_after IS NULL OR v_expect IS NULL OR v_after IS DISTINCT FROM v_expect THEN
      v_problems := v_problems || format('%s is not as designed: %s', v_key, left(coalesce(v_after::text, 'not readable'), 240));
    END IF;
  END LOOP;
  -- What must stay as it was: the same as at the start of this transaction.
  FOREACH v_key IN ARRAY ARRAY['m_order', 'm_prereqs', 'm_other_tables', 'm_other_functions', 'm_other_relations', 'm_roles', 'm_schemas'] LOOP
    v_before := nullif(current_setting('m2gate_before.' || v_key, true), '')::jsonb;
    v_after := nullif(current_setting('m2gate_after.' || v_key, true), '')::jsonb;
    IF v_before IS NULL OR v_after IS NULL OR v_after IS DISTINCT FROM v_before THEN
      v_problems := v_problems || format('%s changed during the change', v_key);
    END IF;
  END LOOP;
  -- The three changed tables: before + exactly the designed changes.
  v_before := nullif(current_setting('m2gate_before.m_altered', true), '')::jsonb;
  v_after := nullif(current_setting('m2gate_after.m_altered', true), '')::jsonb;
  v_expect := nullif(current_setting('m2gate_expect.m_altered_delta', true), '')::jsonb;
  IF v_before IS NULL OR v_after IS NULL OR v_expect IS NULL OR jsonb_typeof(v_expect) <> 'object'
     OR jsonb_typeof(v_before) <> 'object' OR jsonb_typeof(v_after) <> 'object' THEN
    v_problems := v_problems || 'm_altered could not be read';
  ELSE
    FOR v_table IN SELECT jsonb_object_keys(v_expect) LOOP
      v_b := v_before -> v_table;
      v_a := v_after -> v_table;
      v_d := v_expect -> v_table;
      IF v_b IS NULL OR v_a IS NULL THEN
        v_problems := v_problems || format('m_altered: %s could not be read', v_table);
        CONTINUE;
      END IF;
      IF (v_a -> 'columns') IS DISTINCT FROM ((v_b -> 'columns') || (v_d -> 'columns')) THEN
        v_problems := v_problems || format('m_altered: the columns of %s are not the ones before plus the designed ones', v_table);
      END IF;
      v_constraints := v_b -> 'constraints';
      FOR v_drop IN SELECT jsonb_array_elements_text(v_d -> 'constraints_drop') LOOP
        IF NOT (v_constraints ? v_drop) THEN
          v_problems := v_problems || format('m_altered: %s had no rule %s before the change', v_table, v_drop);
        END IF;
        v_constraints := v_constraints - v_drop;
      END LOOP;
      IF (v_a -> 'constraints') IS DISTINCT FROM (v_constraints || (v_d -> 'constraints')) THEN
        v_problems := v_problems || format('m_altered: the rules of %s are not the ones before with exactly the designed changes', v_table);
      END IF;
      IF (v_a -> 'indexes') IS DISTINCT FROM ((v_b -> 'indexes') || (v_d -> 'indexes')) THEN
        v_problems := v_problems || format('m_altered: the indexes of %s are not the ones before plus the designed ones', v_table);
      END IF;
      IF (v_a -> 'kept') IS DISTINCT FROM (v_b -> 'kept') OR (v_a -> 'kept') IS NULL THEN
        v_problems := v_problems || format('m_altered: the owner, rights, row-level security, policies or triggers of %s changed', v_table);
      END IF;
    END LOOP;
    IF (SELECT count(*) FROM jsonb_object_keys(v_after)) <> (SELECT count(*) FROM jsonb_object_keys(v_expect))
       OR (SELECT count(*) FROM jsonb_object_keys(v_before)) <> (SELECT count(*) FROM jsonb_object_keys(v_expect)) THEN
      v_problems := v_problems || 'm_altered: not exactly the three tables';
    END IF;
  END IF;
  IF cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'M2 pre-commit check failed: %', array_to_string(v_problems, '; ')
      USING HINT = 'Nothing was committed: the database undoes the whole transaction.';
  END IF;
  RAISE NOTICE 'M2 pre-commit check passed';
END
$m2gate$;
