-- A1 pre-commit check (written 2026-12-16). NOT run on its own: the runner
-- (tools/shared-db/apply.mjs, composeActivity) puts it INSIDE the
-- transaction of backend/sql/a1_activity_log.sql, right before that file's
-- final COMMIT line, after reading the values of sql/activity_snapshot.sql
-- twice in the same transaction: right after BEGIN, before anything
-- changed ("a1gate_before.*"), and right here, after everything changed
-- ("a1gate_after.*"); the runner also sets its expected values
-- ("a1gate_expect.*", the same ones its look from outside uses after the
-- COMMIT). Any value that is not as designed, or anything that must stay
-- as it was and changed, raises an error: psql stops (ON_ERROR_STOP), the
-- COMMIT line is never reached and the database undoes the whole
-- transaction. It only reads; its message names keys and shows counts,
-- names and hashes, never a stored value.
DO $a1gate$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_key text;
  v_table text;
  v_before jsonb;
  v_after jsonb;
  v_expect jsonb;
BEGIN
  -- What the change adds: exactly as designed (the history still empty).
  FOREACH v_key IN ARRAY ARRAY['a_tables', 'a_rows', 'a_policies', 'a_grants', 'a_public_grants', 'a_functions', 'a_triggers',
                               'a_checks', 'a_realtime', 'a_structure', 'a_acl'] LOOP
    v_after := nullif(current_setting('a1gate_after.' || v_key, true), '')::jsonb;
    v_expect := nullif(current_setting('a1gate_expect.' || v_key, true), '')::jsonb;
    IF v_after IS NULL OR v_expect IS NULL OR v_after IS DISTINCT FROM v_expect THEN
      v_problems := v_problems || format('%s is not as designed: %s', v_key, left(coalesce(v_after::text, 'not readable'), 240));
    END IF;
  END LOOP;
  -- What must stay as it was: the same as at the start of this transaction.
  FOREACH v_key IN ARRAY ARRAY['a_order', 'a_prereqs', 'a_other_tables', 'a_other_functions', 'a_other_relations', 'a_roles', 'a_schemas'] LOOP
    v_before := nullif(current_setting('a1gate_before.' || v_key, true), '')::jsonb;
    v_after := nullif(current_setting('a1gate_after.' || v_key, true), '')::jsonb;
    IF v_before IS NULL OR v_after IS NULL OR v_after IS DISTINCT FROM v_before THEN
      v_problems := v_problems || format('%s changed during the change', v_key);
    END IF;
  END LOOP;
  -- The six tables: the triggers they had, plus exactly their one recorder.
  v_before := nullif(current_setting('a1gate_before.a_table_triggers', true), '')::jsonb;
  v_after := nullif(current_setting('a1gate_after.a_table_triggers', true), '')::jsonb;
  v_expect := nullif(current_setting('a1gate_expect.a_table_triggers', true), '')::jsonb;
  IF v_before IS NULL OR v_after IS NULL OR v_expect IS NULL OR jsonb_typeof(v_expect) <> 'object' THEN
    v_problems := v_problems || 'a_table_triggers could not be read';
  ELSE
    FOR v_table IN SELECT jsonb_object_keys(v_expect) LOOP
      IF (v_after -> v_table) IS DISTINCT FROM (SELECT coalesce(jsonb_agg(y.x ORDER BY y.x COLLATE "C"), '[]'::jsonb) FROM (
            SELECT jsonb_array_elements_text(v_before -> v_table) AS x UNION ALL SELECT v_expect ->> v_table) AS y) THEN
        v_problems := v_problems || format('a_table_triggers: %s does not have exactly its triggers before plus %s: %s', v_table, v_expect ->> v_table,
          left(coalesce((v_after -> v_table)::text, 'not readable'), 240));
      END IF;
    END LOOP;
    IF (SELECT count(*) FROM jsonb_object_keys(v_after)) <> (SELECT count(*) FROM jsonb_object_keys(v_expect)) THEN
      v_problems := v_problems || 'a_table_triggers: not exactly the six tables';
    END IF;
  END IF;
  IF cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'A1 pre-commit check failed: %', array_to_string(v_problems, '; ')
      USING HINT = 'Nothing was committed: the database undoes the whole transaction.';
  END IF;
  RAISE NOTICE 'A1 pre-commit check passed';
END
$a1gate$;
