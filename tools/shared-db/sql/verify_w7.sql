-- Shared database stage: the rules for the video reviews of the Reviews
-- section (W7: one more list in the Photos document), asked directly
-- (written 2026-12-28). READ ONLY: one transaction that hands variations of
-- the published Photos and Reviews documents to the content check and ends
-- in ROLLBACK. Nothing is stored and nothing could be: the transaction is
-- read only. (A real save cannot be tried from here: W1's guard accepts a
-- website write only from the backend's own database login. The throwaway
-- rehearsals save, preview and publish.) Output: "key|json" lines with
-- yes/no answers only: never a text or an ID. The published content never
-- leaves the database: the variations are built there; the psql variables
-- hold made-up values only. Some statements are EXPECTED to be refused; the
-- runner compares the exact errors (judgeW7Verify in apply.mjs). An error
-- in one check is reported (standard error) and the next check still runs
-- (ON_ERROR_ROLLBACK).
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

-- The one list W7 adds to the Photos document; and every list of photo
-- spots of the Photos document that may be left out, with the most entries
-- the rules allow (199 in all).
\set v7_names 'ARRAY[''reviews_videos'']::text[]'
\set v7_lists '(VALUES (''services_more_1'', 15), (''services_more_2'', 15), (''services_more_3'', 15), (''services_more_4'', 15), (''services_more_5'', 15), (''services_more_6'', 15), (''materials_more_1'', 3), (''materials_more_2'', 3), (''materials_more_3'', 3), (''materials_more_4'', 3), (''materials_more_5'', 3), (''materials_more_6'', 3), (''services_other'', 8), (''about_team_more'', 7), (''materials_group_1'', 6), (''materials_group_2'', 6), (''materials_group_3'', 6), (''materials_group_4'', 6), (''materials_group_5'', 6), (''materials_group_6'', 6), (''services_other_more_1'', 5), (''services_other_more_2'', 5), (''services_other_more_3'', 5), (''services_other_more_4'', 5), (''services_other_more_5'', 5), (''services_other_more_6'', 5), (''services_other_more_7'', 5), (''services_other_more_8'', 5)) AS f(name, most_n)'

SELECT 'v7_read_only', jsonb_build_object('read_only', current_setting('transaction_read_only') = 'on');

-- Made-up values: a video review (an ID that belongs to no video), lists of
-- it, one with every text at its longest (80, 80 and 240 characters), a video
-- behind a section and a picture.
SELECT '{"video": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "name": "A sample client", "detail": "A sample project", "quote": "A sample line said in the video."}' AS v7_review,
       '{"video": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "alt": "A sample video", "caption": "On site"}' AS v7_video_spot,
       '{"image": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "alt": "A further picture", "focus": "center"}' AS v7_spot \gset
SELECT (SELECT jsonb_agg(:'v7_review'::jsonb) FROM generate_series(1, 6))::text AS v7_six,
       (SELECT jsonb_agg(:'v7_review'::jsonb) FROM generate_series(1, 7))::text AS v7_seven,
       jsonb_build_object('video', '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b', 'name', repeat(chr(8364), 80), 'detail', repeat(chr(8364), 80), 'quote', repeat(chr(8364), 240))::text AS v7_longest,
       jsonb_set(:'v7_spot'::jsonb, '{alt}', to_jsonb(repeat(chr(8364), 160)))::text AS v7_long_spot \gset
SELECT (SELECT jsonb_agg(:'v7_longest'::jsonb) FROM generate_series(1, 6))::text AS v7_six_longest \gset
-- Every list of photo spots that may be left out, full, with descriptions
-- of 160 three-byte characters, and the six video reviews with every text
-- at its longest (each text is allowed; together they pass the size limit
-- of 65536 bytes).
SELECT ((SELECT jsonb_object_agg(f.name, (SELECT jsonb_agg(:'v7_long_spot'::jsonb) FROM generate_series(1, f.most_n))) FROM :v7_lists)
         || jsonb_build_object('reviews_videos', :'v7_six_longest'::jsonb))::text AS v7_p_over \gset

-- One question to the rules: the published Photos document without the new
-- field, with the given fields added. The line appears only if the rules
-- ACCEPT the content; a refusal is an error and leaves the line out.
PREPARE v7_photos(text, jsonb) AS
  SELECT $1, jsonb_build_object('ok', braunwork_private.website_validate_content('photos', (v.content - :v7_names) || $2) IS NOT NULL)
    FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
   WHERE d.doc_key = 'photos';

-- 1. What must be accepted.
SELECT 'v7_published', jsonb_build_object('documents', count(*), 'ok', coalesce(bool_and(braunwork_private.website_validate_content(d.doc_key, v.content) IS NOT NULL), false))
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id;
EXECUTE v7_photos('v7_photos_without_new_field', '{}'::jsonb);
EXECUTE v7_photos('v7_no_review', '{"reviews_videos": []}'::jsonb);
EXECUTE v7_photos('v7_one_review', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_review'::jsonb)));
EXECUTE v7_photos('v7_name_only', '{"reviews_videos": [{"video": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "name": "A sample client", "detail": "", "quote": ""}]}'::jsonb);
EXECUTE v7_photos('v7_review_without_video', '{"reviews_videos": [{"video": "", "name": "A sample client", "detail": "", "quote": ""}]}'::jsonb);
EXECUTE v7_photos('v7_six_reviews', jsonb_build_object('reviews_videos', :'v7_six'::jsonb));
EXECUTE v7_photos('v7_longest_texts', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_longest'::jsonb)));
EXECUTE v7_photos('v7_six_longest', jsonb_build_object('reviews_videos', :'v7_six_longest'::jsonb));
SELECT 'v7_sizes', jsonb_build_object(
    'six_longest_within_limit', octet_length(((v.content - :v7_names) || jsonb_build_object('reviews_videos', :'v7_six_longest'::jsonb))::text) <= 65536,
    'over_above_limit', octet_length(((v.content - :v7_names) || :'v7_p_over'::jsonb)::text) > 65536)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'photos';

-- 2. What must be refused (each one is an error; no line may appear).
EXECUTE v7_photos('v7_refused_seven_reviews', jsonb_build_object('reviews_videos', :'v7_seven'::jsonb));
EXECUTE v7_photos('v7_refused_no_name', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_review'::jsonb || '{"name": ""}'::jsonb)));
EXECUTE v7_photos('v7_refused_long_name', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_review'::jsonb || jsonb_build_object('name', repeat('n', 81)))));
EXECUTE v7_photos('v7_refused_long_detail', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_review'::jsonb || jsonb_build_object('detail', repeat('d', 81)))));
EXECUTE v7_photos('v7_refused_long_quote', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_review'::jsonb || jsonb_build_object('quote', repeat('q', 241)))));
EXECUTE v7_photos('v7_refused_two_lines', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_review'::jsonb || jsonb_build_object('quote', E'Two\nlines'))));
EXECUTE v7_photos('v7_refused_padded_name', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_review'::jsonb || '{"name": " Padded"}'::jsonb)));
EXECUTE v7_photos('v7_refused_markup', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_review'::jsonb || '{"quote": "a <b> tag"}'::jsonb)));
EXECUTE v7_photos('v7_refused_not_a_video', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_review'::jsonb || '{"video": "review.mp4"}'::jsonb)));
EXECUTE v7_photos('v7_refused_key_missing', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_review'::jsonb - 'detail')));
EXECUTE v7_photos('v7_refused_extra_key', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_review'::jsonb || '{"caption": ""}'::jsonb)));
EXECUTE v7_photos('v7_refused_video_spot', jsonb_build_object('reviews_videos', jsonb_build_array(:'v7_video_spot'::jsonb)));
EXECUTE v7_photos('v7_refused_not_a_list', jsonb_build_object('reviews_videos', :'v7_review'::jsonb));
EXECUTE v7_photos('v7_refused_unknown_field', '{"reviews_videos_2": []}'::jsonb);
EXECUTE v7_photos('v7_refused_above_limit', :'v7_p_over'::jsonb);
SELECT 'v7_refused_videos_in_reviews', jsonb_build_object('ok', braunwork_private.website_validate_content('reviews', v.content || '{"reviews_videos": []}'::jsonb) IS NOT NULL)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'reviews';

-- 3. Who may call the two functions W7 replaced: the content check nobody
--    through the API; saving a draft only the backend's service key.
SELECT 'v7_rights', jsonb_build_object(
  'anon_check', has_schema_privilege('anon', 'braunwork_private', 'USAGE') AND has_function_privilege('anon', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'authenticated_check', has_schema_privilege('authenticated', 'braunwork_private', 'USAGE') AND has_function_privilege('authenticated', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'service_role_check', has_schema_privilege('service_role', 'braunwork_private', 'USAGE') AND has_function_privilege('service_role', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'anon_save', has_function_privilege('anon', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'),
  'authenticated_save', has_function_privilege('authenticated', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'),
  'service_role_save', has_function_privilege('service_role', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'));

ROLLBACK;
