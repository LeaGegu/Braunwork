-- Shared database stage: the rules for the highlights of the first screen,
-- the video behind Process and the further team pictures (W5), asked
-- directly (written 2026-12-24). READ ONLY: one transaction that hands
-- variations of the published Home and Photos documents to the content
-- check and ends in ROLLBACK. Nothing is stored and nothing could be: the
-- transaction is read only. (A real save cannot be tried from here: W1's
-- guard accepts a website write only from the backend's own database login.
-- The throwaway rehearsals save, preview and publish.) Output: "key|json"
-- lines with yes/no answers only: never a text or an ID. The published
-- content never leaves the database: the variations are built there; the
-- psql variables hold made-up values only. Some statements are EXPECTED to
-- be refused; the runner compares the exact errors (judgeW5Verify in
-- apply.mjs). An error in one check is reported (standard error) and the
-- next check still runs (ON_ERROR_ROLLBACK).
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

-- The two fields W5 adds to the Photos document (Home gets one more,
-- highlights); and every list of photo spots of the Photos document that
-- may be left out, with the most entries the rules allow (75 in all).
\set v5_names 'ARRAY[''process_video'', ''about_team_more'']::text[]'
\set v5_lists '(VALUES (''services_more_1'', 7), (''services_more_2'', 7), (''services_more_3'', 7), (''services_more_4'', 7), (''services_more_5'', 7), (''services_more_6'', 7), (''materials_more_1'', 3), (''materials_more_2'', 3), (''materials_more_3'', 3), (''materials_more_4'', 3), (''materials_more_5'', 3), (''materials_more_6'', 3), (''services_other'', 8), (''about_team_more'', 7)) AS f(name, most_n)'

SELECT 'v5_read_only', jsonb_build_object('read_only', current_setting('transaction_read_only') = 'on');

-- Made-up values: a team picture (an ID that belongs to no photo), an
-- unused place, a video behind Process (an ID that belongs to no video),
-- no video, and three highlights (a project address and two service tiles).
SELECT '{"image": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "alt": "A team picture", "focus": "center"}' AS v5_spot,
       '{"image": "", "alt": "", "focus": "center"}' AS v5_unused,
       '{"video": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "alt": "A process video", "caption": "On site"}' AS v5_video,
       '{"video": "", "alt": "", "caption": ""}' AS v5_no_video,
       '[{"kind": "project", "ref": "sample-project"}, {"kind": "service", "ref": "1"}, {"kind": "service", "ref": "6"}]' AS v5_three \gset
SELECT (SELECT jsonb_agg(:'v5_spot'::jsonb) FROM generate_series(1, 7))::text AS v5_team_full,
       (SELECT jsonb_agg(:'v5_spot'::jsonb) FROM generate_series(1, 8))::text AS v5_team_eight,
       (:'v5_three'::jsonb || '[{"kind": "project", "ref": "another-project"}]'::jsonb)::text AS v5_four,
       jsonb_set(:'v5_spot'::jsonb, '{alt}', to_jsonb(repeat(chr(8364), 160)))::text AS v5_long_spot \gset
-- Every list of photo spots that may be left out, full, with descriptions
-- of 160 three-byte characters, and the Process video with the longest
-- description and caption (each text is allowed; together they pass the
-- size limit of 32768 bytes).
SELECT ((SELECT jsonb_object_agg(f.name, (SELECT jsonb_agg(:'v5_long_spot'::jsonb) FROM generate_series(1, f.most_n))) FROM :v5_lists)
         || jsonb_build_object('process_video', jsonb_build_array(jsonb_build_object('video', '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b',
              'alt', repeat(chr(8364), 160), 'caption', repeat(chr(8364), 60)))))::text AS v5_p_over \gset

-- One question to the rules: the published Home (or Photos) document
-- without the new fields, with the given fields added. The line appears
-- only if the rules ACCEPT the content; a refusal is an error and leaves
-- the line out.
PREPARE v5_home(text, jsonb) AS
  SELECT $1, jsonb_build_object('ok', braunwork_private.website_validate_content('home', (v.content - 'highlights') || $2) IS NOT NULL)
    FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
   WHERE d.doc_key = 'home';
PREPARE v5_photos(text, jsonb) AS
  SELECT $1, jsonb_build_object('ok', braunwork_private.website_validate_content('photos', (v.content - :v5_names) || $2) IS NOT NULL)
    FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
   WHERE d.doc_key = 'photos';

-- 1. What must be accepted.
SELECT 'v5_published', jsonb_build_object('documents', count(*), 'ok', coalesce(bool_and(braunwork_private.website_validate_content(d.doc_key, v.content) IS NOT NULL), false))
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id;
EXECUTE v5_home('v5_home_without_highlights', '{}'::jsonb);
EXECUTE v5_home('v5_no_highlight', '{"highlights": []}'::jsonb);
EXECUTE v5_home('v5_one_highlight', '{"highlights": [{"kind": "project", "ref": "sample-project"}]}'::jsonb);
EXECUTE v5_home('v5_three_highlights', jsonb_build_object('highlights', :'v5_three'::jsonb));
EXECUTE v5_home('v5_long_address', jsonb_build_object('highlights', jsonb_build_array(jsonb_build_object('kind', 'service', 'ref', repeat('r', 80)))));
EXECUTE v5_photos('v5_photos_without_new_fields', '{}'::jsonb);
EXECUTE v5_photos('v5_no_process_video', jsonb_build_object('process_video', jsonb_build_array(:'v5_no_video'::jsonb)));
EXECUTE v5_photos('v5_process_video', jsonb_build_object('process_video', jsonb_build_array(:'v5_video'::jsonb)));
EXECUTE v5_photos('v5_no_team_picture', '{"about_team_more": []}'::jsonb);
EXECUTE v5_photos('v5_one_team_picture', jsonb_build_object('about_team_more', jsonb_build_array(:'v5_spot'::jsonb)));
EXECUTE v5_photos('v5_team_full', jsonb_build_object('about_team_more', :'v5_team_full'::jsonb));
EXECUTE v5_photos('v5_long_description', jsonb_build_object('about_team_more', jsonb_build_array(:'v5_long_spot'::jsonb)));
EXECUTE v5_photos('v5_both_new_fields', jsonb_build_object('process_video', jsonb_build_array(:'v5_video'::jsonb), 'about_team_more', :'v5_team_full'::jsonb));
SELECT 'v5_sizes', jsonb_build_object(
    'both_new_fields_within_limit', octet_length(((v.content - :v5_names) || jsonb_build_object('process_video', jsonb_build_array(:'v5_video'::jsonb), 'about_team_more', :'v5_team_full'::jsonb))::text) <= 32768,
    'over_above_limit', octet_length(((v.content - :v5_names) || :'v5_p_over'::jsonb)::text) > 32768)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'photos';

-- 2. What must be refused (each one is an error; no line may appear).
EXECUTE v5_home('v5_refused_four_highlights', jsonb_build_object('highlights', :'v5_four'::jsonb));
EXECUTE v5_home('v5_refused_unknown_kind', '{"highlights": [{"kind": "page", "ref": "about"}]}'::jsonb);
EXECUTE v5_home('v5_refused_empty_address', '{"highlights": [{"kind": "project", "ref": ""}]}'::jsonb);
EXECUTE v5_home('v5_refused_long_address', jsonb_build_object('highlights', jsonb_build_array(jsonb_build_object('kind', 'project', 'ref', repeat('r', 81)))));
EXECUTE v5_home('v5_refused_highlight_extra_key', '{"highlights": [{"kind": "project", "ref": "sample-project", "title": "x"}]}'::jsonb);
EXECUTE v5_home('v5_refused_process_video_in_home', jsonb_build_object('process_video', jsonb_build_array(:'v5_no_video'::jsonb)));
EXECUTE v5_photos('v5_refused_no_process_entry', '{"process_video": []}'::jsonb);
EXECUTE v5_photos('v5_refused_two_process_videos', jsonb_build_object('process_video', jsonb_build_array(:'v5_no_video'::jsonb, :'v5_no_video'::jsonb)));
EXECUTE v5_photos('v5_refused_process_not_a_video', '{"process_video": [{"video": "clip.mp4", "alt": "", "caption": ""}]}'::jsonb);
EXECUTE v5_photos('v5_refused_eight_team_pictures', jsonb_build_object('about_team_more', :'v5_team_eight'::jsonb));
EXECUTE v5_photos('v5_refused_team_not_a_photo', '{"about_team_more": [{"image": "picture.jpg", "alt": "", "focus": "center"}]}'::jsonb);
EXECUTE v5_photos('v5_refused_unknown_field', '{"process_more_1": []}'::jsonb);
EXECUTE v5_photos('v5_refused_highlights_in_photos', '{"highlights": []}'::jsonb);
EXECUTE v5_photos('v5_refused_above_limit', :'v5_p_over'::jsonb);
SELECT 'v5_refused_team_in_about', jsonb_build_object('ok', braunwork_private.website_validate_content('about', v.content || '{"about_team_more": []}'::jsonb) IS NOT NULL)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'about';

-- 3. Who may call the two functions W5 replaced: the content check nobody
--    through the API; saving a draft only the backend's service key.
SELECT 'v5_rights', jsonb_build_object(
  'anon_check', has_schema_privilege('anon', 'braunwork_private', 'USAGE') AND has_function_privilege('anon', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'authenticated_check', has_schema_privilege('authenticated', 'braunwork_private', 'USAGE') AND has_function_privilege('authenticated', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'service_role_check', has_schema_privilege('service_role', 'braunwork_private', 'USAGE') AND has_function_privilege('service_role', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'anon_save', has_function_privilege('anon', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'),
  'authenticated_save', has_function_privilege('authenticated', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'),
  'service_role_save', has_function_privilege('service_role', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'));

ROLLBACK;
