-- Shared database stage: the rules for the further pictures of services
-- and materials (W4), asked directly (written 2026-12-24). READ ONLY: one
-- transaction that hands variations of the published Photos document to
-- the content check and ends in ROLLBACK. Nothing is stored and nothing
-- could be: the transaction is read only. (A real save cannot be tried
-- from here: W1's guard accepts a website write only from the backend's
-- own database login. The throwaway rehearsals save, preview and publish.)
-- Output: "key|json" lines with yes/no answers only: never a text or an
-- ID. The published content never leaves the database: the variations are
-- built there; the psql variables hold made-up values only. Some
-- statements are EXPECTED to be refused; the runner compares the exact
-- errors (judgeW4Verify in apply.mjs). An error in one check is reported
-- (standard error) and the next check still runs (ON_ERROR_ROLLBACK).
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

-- The 13 fields W4 adds to the Photos document; and per field: the fewest
-- and the most entries the rules allow, and how many entries the fields
-- before it hold when every list is full (68 in all).
\set vw_names 'ARRAY[''services_more_1'', ''services_more_2'', ''services_more_3'', ''services_more_4'', ''services_more_5'', ''services_more_6'', ''materials_more_1'', ''materials_more_2'', ''materials_more_3'', ''materials_more_4'', ''materials_more_5'', ''materials_more_6'', ''services_other'']::text[]'
\set vw_lists '(VALUES (''services_more_1'', 0, 7, 0), (''services_more_2'', 0, 7, 7), (''services_more_3'', 0, 7, 14), (''services_more_4'', 0, 7, 21), (''services_more_5'', 0, 7, 28), (''services_more_6'', 0, 7, 35), (''materials_more_1'', 0, 3, 42), (''materials_more_2'', 0, 3, 45), (''materials_more_3'', 0, 3, 48), (''materials_more_4'', 0, 3, 51), (''materials_more_5'', 0, 3, 54), (''materials_more_6'', 0, 3, 57), (''services_other'', 8, 8, 60)) AS f(name, least_n, most_n, before_n)'

SELECT 'vw_read_only', jsonb_build_object('read_only', current_setting('transaction_read_only') = 'on');

-- Made-up values: one further picture (an ID that belongs to no photo), an
-- unused place, and lists of them.
SELECT '{"image": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "alt": "A further picture", "focus": "center"}' AS vw_spot,
       '{"image": "", "alt": "", "focus": "center"}' AS vw_unused \gset
SELECT (SELECT jsonb_agg(:'vw_spot'::jsonb) FROM generate_series(1, 8))::text AS vw_eight,
       (SELECT jsonb_agg(:'vw_spot'::jsonb) FROM generate_series(1, 4))::text AS vw_four,
       (SELECT jsonb_agg(:'vw_unused'::jsonb) FROM generate_series(1, 7))::text AS vw_seven_places,
       (SELECT jsonb_agg(:'vw_unused'::jsonb) FROM generate_series(1, 9))::text AS vw_nine_places,
       (SELECT jsonb_agg(CASE WHEN i = 3 THEN :'vw_spot'::jsonb ELSE :'vw_unused'::jsonb END ORDER BY i) FROM generate_series(1, 8) AS i)::text AS vw_one_of_eight,
       jsonb_set(:'vw_spot'::jsonb, '{alt}', to_jsonb(repeat(chr(8364), 160)))::text AS vw_long_spot \gset
-- Every new field at once: with the fewest entries, full, full without
-- descriptions, and full with descriptions of 160 three-byte characters
-- (each description is allowed; together they pass the size limit).
SELECT (SELECT jsonb_object_agg(f.name, (SELECT coalesce(jsonb_agg(:'vw_unused'::jsonb), '[]'::jsonb) FROM generate_series(1, f.least_n))) FROM :vw_lists)::text AS vw_p_empty,
       (SELECT jsonb_object_agg(f.name, (SELECT jsonb_agg(:'vw_spot'::jsonb) FROM generate_series(1, f.most_n))) FROM :vw_lists)::text AS vw_p_full,
       (SELECT jsonb_object_agg(f.name, (SELECT jsonb_agg(jsonb_set(:'vw_spot'::jsonb, '{alt}', '""'::jsonb)) FROM generate_series(1, f.most_n))) FROM :vw_lists)::text AS vw_p_blank,
       (SELECT jsonb_object_agg(f.name, (SELECT jsonb_agg(:'vw_long_spot'::jsonb) FROM generate_series(1, f.most_n))) FROM :vw_lists)::text AS vw_p_over,
       (SELECT sum(f.most_n) FROM :vw_lists) AS vw_entries \gset
-- A Photos content between the limit before W4 (24576 bytes) and the new
-- one (32768): every list full, and as many descriptions of 160 two-byte
-- characters (320 bytes each) as it takes to pass the earlier limit. Only
-- that number leaves the database.
SELECT least(:vw_entries, greatest(0, ceil((24577 - octet_length(((v.content - :vw_names) || :'vw_p_blank'::jsonb)::text)) / 320.0)::integer)) AS vw_wide
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'photos' \gset
SELECT (SELECT jsonb_object_agg(f.name, (SELECT jsonb_agg(jsonb_set(:'vw_spot'::jsonb, '{alt}', to_jsonb(CASE WHEN f.before_n + i <= :vw_wide THEN repeat(chr(233), 160) ELSE '' END)) ORDER BY i)
         FROM generate_series(1, f.most_n) AS i)) FROM :vw_lists)::text AS vw_p_between \gset

-- One question to the rules: the published Photos document without the
-- new fields, with the given fields added. The line appears only if the
-- rules ACCEPT the content; a refusal is an error and leaves the line out.
PREPARE vw_photos(text, jsonb) AS
  SELECT $1, jsonb_build_object('ok', braunwork_private.website_validate_content('photos', (v.content - :vw_names) || $2) IS NOT NULL)
    FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
   WHERE d.doc_key = 'photos';

-- 1. What must be accepted.
SELECT 'vw_published', jsonb_build_object('documents', count(*), 'ok', coalesce(bool_and(braunwork_private.website_validate_content(d.doc_key, v.content) IS NOT NULL), false))
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id;
EXECUTE vw_photos('vw_without_new_fields', '{}'::jsonb);
EXECUTE vw_photos('vw_one_service_picture', jsonb_build_object('services_more_1', jsonb_build_array(:'vw_spot'::jsonb)));
EXECUTE vw_photos('vw_one_material_picture', jsonb_build_object('materials_more_6', jsonb_build_array(:'vw_spot'::jsonb)));
EXECUTE vw_photos('vw_further_service', jsonb_build_object('services_other', :'vw_one_of_eight'::jsonb));
EXECUTE vw_photos('vw_lists_empty', :'vw_p_empty'::jsonb);
EXECUTE vw_photos('vw_lists_full', :'vw_p_full'::jsonb);
EXECUTE vw_photos('vw_long_description', jsonb_build_object('services_more_3', jsonb_build_array(:'vw_long_spot'::jsonb)));
EXECUTE vw_photos('vw_between_limits', :'vw_p_between'::jsonb);
SELECT 'vw_sizes', jsonb_build_object(
    'between_above_earlier_limit', octet_length(((v.content - :vw_names) || :'vw_p_between'::jsonb)::text) > 24576,
    'between_within_new_limit', octet_length(((v.content - :vw_names) || :'vw_p_between'::jsonb)::text) <= 32768,
    'over_above_new_limit', octet_length(((v.content - :vw_names) || :'vw_p_over'::jsonb)::text) > 32768)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'photos';

-- 2. What must be refused (each one is an error; no line may appear).
EXECUTE vw_photos('vw_refused_eight_service_pictures', jsonb_build_object('services_more_1', :'vw_eight'::jsonb));
EXECUTE vw_photos('vw_refused_four_material_pictures', jsonb_build_object('materials_more_1', :'vw_four'::jsonb));
EXECUTE vw_photos('vw_refused_seven_places', jsonb_build_object('services_other', :'vw_seven_places'::jsonb));
EXECUTE vw_photos('vw_refused_nine_places', jsonb_build_object('services_other', :'vw_nine_places'::jsonb));
EXECUTE vw_photos('vw_refused_wrong_key', '{"services_more_2": [{"image": "", "alt": "", "position": "center"}]}'::jsonb);
EXECUTE vw_photos('vw_refused_not_a_photo', '{"materials_more_2": [{"image": "picture.jpg", "alt": "", "focus": "center"}]}'::jsonb);
EXECUTE vw_photos('vw_refused_unknown_field', '{"services_more_7": []}'::jsonb);
EXECUTE vw_photos('vw_refused_above_limit', :'vw_p_over'::jsonb);
SELECT 'vw_refused_other_document', jsonb_build_object('ok', braunwork_private.website_validate_content('services', v.content || '{"services_more_1": []}'::jsonb) IS NOT NULL)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'services';

-- 3. Who may call the two functions W4 replaced: the content check nobody
--    through the API; saving a draft only the backend's service key.
SELECT 'vw_rights', jsonb_build_object(
  'anon_check', has_schema_privilege('anon', 'braunwork_private', 'USAGE') AND has_function_privilege('anon', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'authenticated_check', has_schema_privilege('authenticated', 'braunwork_private', 'USAGE') AND has_function_privilege('authenticated', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'service_role_check', has_schema_privilege('service_role', 'braunwork_private', 'USAGE') AND has_function_privilege('service_role', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'anon_save', has_function_privilege('anon', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'),
  'authenticated_save', has_function_privilege('authenticated', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'),
  'service_role_save', has_function_privilege('service_role', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'));

ROLLBACK;
