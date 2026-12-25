-- Shared database stage: the rules W6 brings (a description per further
-- service, pictures of a material group, further pictures of a further
-- service, room for 15 further pictures of a service, the Photos limit of
-- 65536 bytes), asked directly (written 2026-12-25). READ ONLY: one
-- transaction that hands variations of the published Services, Materials
-- and Photos documents to the content check and ends in ROLLBACK. Nothing
-- is stored and nothing could be: the transaction is read only. (A real
-- save cannot be tried from here: W1's guard accepts a website write only
-- from the backend's own database login. The throwaway rehearsals save,
-- preview and publish.) Output: "key|json" lines with yes/no answers only:
-- never a text or an ID. The published content never leaves the database:
-- the variations are built there; the psql variables hold made-up values
-- only. Some statements are EXPECTED to be refused; the runner compares the
-- exact errors (judgeW6Verify in apply.mjs). An error in one check is
-- reported (standard error) and the next check still runs
-- (ON_ERROR_ROLLBACK).
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

-- The fourteen lists W6 adds to the Photos document (Services gets one more
-- field, other_descriptions); and every list of photo spots of the Photos
-- document that may be left out, with the most entries the W6 rules allow
-- and how many entries the lists before it hold when every list is full
-- (199 in all).
\set v6_names 'ARRAY[''materials_group_1'', ''materials_group_2'', ''materials_group_3'', ''materials_group_4'', ''materials_group_5'', ''materials_group_6'', ''services_other_more_1'', ''services_other_more_2'', ''services_other_more_3'', ''services_other_more_4'', ''services_other_more_5'', ''services_other_more_6'', ''services_other_more_7'', ''services_other_more_8'']::text[]'
\set v6_lists '(VALUES (''services_more_1'', 15, 0), (''services_more_2'', 15, 15), (''services_more_3'', 15, 30), (''services_more_4'', 15, 45), (''services_more_5'', 15, 60), (''services_more_6'', 15, 75), (''materials_more_1'', 3, 90), (''materials_more_2'', 3, 93), (''materials_more_3'', 3, 96), (''materials_more_4'', 3, 99), (''materials_more_5'', 3, 102), (''materials_more_6'', 3, 105), (''services_other'', 8, 108), (''about_team_more'', 7, 116), (''materials_group_1'', 6, 123), (''materials_group_2'', 6, 129), (''materials_group_3'', 6, 135), (''materials_group_4'', 6, 141), (''materials_group_5'', 6, 147), (''materials_group_6'', 6, 153), (''services_other_more_1'', 5, 159), (''services_other_more_2'', 5, 164), (''services_other_more_3'', 5, 169), (''services_other_more_4'', 5, 174), (''services_other_more_5'', 5, 179), (''services_other_more_6'', 5, 184), (''services_other_more_7'', 5, 189), (''services_other_more_8'', 5, 194)) AS f(name, most_n, before_n)'

SELECT 'v6_read_only', jsonb_build_object('read_only', current_setting('transaction_read_only') = 'on');

-- Made-up values: a picture (an ID that belongs to no photo) and lists of
-- it; descriptions of the further services (none, one, all eight, one of
-- the longest allowed).
SELECT '{"image": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "alt": "A further picture", "focus": "center"}' AS v6_spot \gset
SELECT (SELECT jsonb_agg(:'v6_spot'::jsonb) FROM generate_series(1, 5))::text AS v6_five,
       (SELECT jsonb_agg(:'v6_spot'::jsonb) FROM generate_series(1, 6))::text AS v6_six,
       (SELECT jsonb_agg(:'v6_spot'::jsonb) FROM generate_series(1, 7))::text AS v6_seven,
       (SELECT jsonb_agg(:'v6_spot'::jsonb) FROM generate_series(1, 8))::text AS v6_eight,
       (SELECT jsonb_agg(:'v6_spot'::jsonb) FROM generate_series(1, 15))::text AS v6_fifteen,
       (SELECT jsonb_agg(:'v6_spot'::jsonb) FROM generate_series(1, 16))::text AS v6_sixteen,
       jsonb_set(:'v6_spot'::jsonb, '{alt}', to_jsonb(repeat(chr(8364), 160)))::text AS v6_long_spot,
       (SELECT jsonb_agg(''::text) FROM generate_series(1, 8))::text AS v6_d_none,
       (SELECT jsonb_agg(''::text) FROM generate_series(1, 7))::text AS v6_d_seven,
       (SELECT jsonb_agg(''::text) FROM generate_series(1, 9))::text AS v6_d_nine,
       (SELECT jsonb_agg(CASE WHEN i = 2 THEN 'Interior design from the first sketch to the finished room' ELSE '' END ORDER BY i) FROM generate_series(1, 8) AS i)::text AS v6_d_one,
       (SELECT jsonb_agg(repeat('d', 200)) FROM generate_series(1, 8))::text AS v6_d_all,
       (SELECT jsonb_agg(CASE WHEN i = 1 THEN repeat(chr(8364), 300) ELSE '' END ORDER BY i) FROM generate_series(1, 8) AS i)::text AS v6_d_long,
       (SELECT jsonb_agg(CASE WHEN i = 1 THEN repeat('d', 301) ELSE '' END ORDER BY i) FROM generate_series(1, 8) AS i)::text AS v6_d_too_long,
       (SELECT jsonb_agg(CASE WHEN i = 1 THEN E'Two\nlines' ELSE '' END ORDER BY i) FROM generate_series(1, 8) AS i)::text AS v6_d_two_lines,
       (SELECT jsonb_agg(CASE WHEN i = 1 THEN ' Padded' ELSE '' END ORDER BY i) FROM generate_series(1, 8) AS i)::text AS v6_d_padded,
       (SELECT jsonb_agg(CASE WHEN i = 1 THEN '1'::jsonb ELSE '""'::jsonb END ORDER BY i) FROM generate_series(1, 8) AS i)::text AS v6_d_number \gset
-- Every list of photo spots that may be left out, at once: full with short
-- descriptions, full without descriptions, and full with descriptions of
-- 160 three-byte characters (each description is allowed; together they
-- pass the new size limit).
SELECT (SELECT jsonb_object_agg(f.name, (SELECT jsonb_agg(:'v6_spot'::jsonb) FROM generate_series(1, f.most_n))) FROM :v6_lists)::text AS v6_p_full,
       (SELECT jsonb_object_agg(f.name, (SELECT jsonb_agg(jsonb_set(:'v6_spot'::jsonb, '{alt}', '""'::jsonb)) FROM generate_series(1, f.most_n))) FROM :v6_lists)::text AS v6_p_blank,
       (SELECT jsonb_object_agg(f.name, (SELECT jsonb_agg(:'v6_long_spot'::jsonb) FROM generate_series(1, f.most_n))) FROM :v6_lists)::text AS v6_p_over,
       (SELECT sum(f.most_n) FROM :v6_lists) AS v6_entries \gset
-- A Photos content between the limit before W6 (32768 bytes) and the new
-- one (65536): every list full, and as many descriptions of 160 two-byte
-- characters (320 bytes each) as it takes to pass the earlier limit. Only
-- that number leaves the database.
SELECT least(:v6_entries, greatest(0, ceil((32769 - octet_length(((v.content - :v6_names) || :'v6_p_blank'::jsonb)::text)) / 320.0)::integer)) AS v6_wide
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'photos' \gset
SELECT (SELECT jsonb_object_agg(f.name, (SELECT jsonb_agg(jsonb_set(:'v6_spot'::jsonb, '{alt}', to_jsonb(CASE WHEN f.before_n + i <= :v6_wide THEN repeat(chr(233), 160) ELSE '' END)) ORDER BY i)
         FROM generate_series(1, f.most_n) AS i)) FROM :v6_lists)::text AS v6_p_between \gset

-- One question to the rules: the published Services (or Photos) document
-- without the new fields, with the given fields added. The line appears
-- only if the rules ACCEPT the content; a refusal is an error and leaves
-- the line out.
PREPARE v6_services(text, jsonb) AS
  SELECT $1, jsonb_build_object('ok', braunwork_private.website_validate_content('services', (v.content - 'other_descriptions') || $2) IS NOT NULL)
    FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
   WHERE d.doc_key = 'services';
PREPARE v6_photos(text, jsonb) AS
  SELECT $1, jsonb_build_object('ok', braunwork_private.website_validate_content('photos', (v.content - :v6_names) || $2) IS NOT NULL)
    FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
   WHERE d.doc_key = 'photos';

-- 1. What must be accepted.
SELECT 'v6_published', jsonb_build_object('documents', count(*), 'ok', coalesce(bool_and(braunwork_private.website_validate_content(d.doc_key, v.content) IS NOT NULL), false))
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id;
EXECUTE v6_services('v6_services_without_descriptions', '{}'::jsonb);
EXECUTE v6_services('v6_no_description', jsonb_build_object('other_descriptions', :'v6_d_none'::jsonb));
EXECUTE v6_services('v6_one_description', jsonb_build_object('other_descriptions', :'v6_d_one'::jsonb));
EXECUTE v6_services('v6_all_descriptions', jsonb_build_object('other_descriptions', :'v6_d_all'::jsonb));
EXECUTE v6_services('v6_longest_description', jsonb_build_object('other_descriptions', :'v6_d_long'::jsonb));
EXECUTE v6_photos('v6_photos_without_new_fields', '{}'::jsonb);
EXECUTE v6_photos('v6_no_group_picture', '{"materials_group_1": []}'::jsonb);
EXECUTE v6_photos('v6_group_full', jsonb_build_object('materials_group_6', :'v6_six'::jsonb));
EXECUTE v6_photos('v6_no_further_picture', '{"services_other_more_1": []}'::jsonb);
EXECUTE v6_photos('v6_further_full', jsonb_build_object('services_other_more_8', :'v6_five'::jsonb));
EXECUTE v6_photos('v6_eight_service_pictures', jsonb_build_object('services_more_1', :'v6_eight'::jsonb));
EXECUTE v6_photos('v6_fifteen_service_pictures', jsonb_build_object('services_more_6', :'v6_fifteen'::jsonb));
EXECUTE v6_photos('v6_long_picture_description', jsonb_build_object('materials_group_3', jsonb_build_array(:'v6_long_spot'::jsonb)));
EXECUTE v6_photos('v6_every_list_full', :'v6_p_full'::jsonb);
EXECUTE v6_photos('v6_between_limits', :'v6_p_between'::jsonb);
SELECT 'v6_sizes', jsonb_build_object(
    'between_above_earlier_limit', octet_length(((v.content - :v6_names) || :'v6_p_between'::jsonb)::text) > 32768,
    'between_within_new_limit', octet_length(((v.content - :v6_names) || :'v6_p_between'::jsonb)::text) <= 65536,
    'full_within_new_limit', octet_length(((v.content - :v6_names) || :'v6_p_full'::jsonb)::text) <= 65536,
    'over_above_new_limit', octet_length(((v.content - :v6_names) || :'v6_p_over'::jsonb)::text) > 65536)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'photos';

-- 2. What must be refused (each one is an error; no line may appear).
EXECUTE v6_services('v6_refused_seven_descriptions', jsonb_build_object('other_descriptions', :'v6_d_seven'::jsonb));
EXECUTE v6_services('v6_refused_nine_descriptions', jsonb_build_object('other_descriptions', :'v6_d_nine'::jsonb));
EXECUTE v6_services('v6_refused_long_description', jsonb_build_object('other_descriptions', :'v6_d_too_long'::jsonb));
EXECUTE v6_services('v6_refused_two_lines', jsonb_build_object('other_descriptions', :'v6_d_two_lines'::jsonb));
EXECUTE v6_services('v6_refused_padded_description', jsonb_build_object('other_descriptions', :'v6_d_padded'::jsonb));
EXECUTE v6_services('v6_refused_description_not_text', jsonb_build_object('other_descriptions', :'v6_d_number'::jsonb));
EXECUTE v6_photos('v6_refused_descriptions_in_photos', jsonb_build_object('other_descriptions', :'v6_d_none'::jsonb));
EXECUTE v6_photos('v6_refused_seven_group_pictures', jsonb_build_object('materials_group_1', :'v6_seven'::jsonb));
EXECUTE v6_photos('v6_refused_six_further_pictures', jsonb_build_object('services_other_more_1', :'v6_six'::jsonb));
EXECUTE v6_photos('v6_refused_sixteen_service_pictures', jsonb_build_object('services_more_1', :'v6_sixteen'::jsonb));
EXECUTE v6_photos('v6_refused_group_not_a_photo', '{"materials_group_2": [{"image": "picture.jpg", "alt": "", "focus": "center"}]}'::jsonb);
EXECUTE v6_photos('v6_refused_unknown_group', '{"materials_group_7": []}'::jsonb);
EXECUTE v6_photos('v6_refused_unknown_further', '{"services_other_more_9": []}'::jsonb);
EXECUTE v6_photos('v6_refused_above_limit', :'v6_p_over'::jsonb);
SELECT 'v6_refused_group_in_materials', jsonb_build_object('ok', braunwork_private.website_validate_content('materials', v.content || '{"materials_group_1": []}'::jsonb) IS NOT NULL)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'materials';

-- 3. Who may call the two functions W6 replaced: the content check nobody
--    through the API; saving a draft only the backend's service key.
SELECT 'v6_rights', jsonb_build_object(
  'anon_check', has_schema_privilege('anon', 'braunwork_private', 'USAGE') AND has_function_privilege('anon', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'authenticated_check', has_schema_privilege('authenticated', 'braunwork_private', 'USAGE') AND has_function_privilege('authenticated', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'service_role_check', has_schema_privilege('service_role', 'braunwork_private', 'USAGE') AND has_function_privilege('service_role', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'anon_save', has_function_privilege('anon', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'),
  'authenticated_save', has_function_privilege('authenticated', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'),
  'service_role_save', has_function_privilege('service_role', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'));

ROLLBACK;
