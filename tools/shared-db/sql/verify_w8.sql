-- Shared database stage: the rules for the years in review and the team
-- event on the team's page (W8: two more fields in the About document, two
-- more lists and a larger size limit in the Photos document), asked
-- directly (written 2026-12-30). READ ONLY: one transaction that hands
-- variations of the published About, Photos and Reviews documents to the
-- content check and ends in ROLLBACK. Nothing is stored and nothing could
-- be: the transaction is read only. (A real save cannot be tried from here:
-- W1's guard accepts a website write only from the backend's own database
-- login. The throwaway rehearsals save, preview and publish.) Output:
-- "key|json" lines with yes/no answers only: never a text or an ID. The
-- published content never leaves the database: the variations are built
-- there; the psql variables hold made-up values and two counts only. Some
-- statements are EXPECTED to be refused; the runner compares the exact
-- errors (judgeW8Verify in apply.mjs). An error in one check is reported
-- (standard error) and the next check still runs (ON_ERROR_ROLLBACK).
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';

-- The names W8 adds, per document; and every list of photo spots of the
-- Photos document that may be left out since before W8, with the most
-- entries the rules allow (199 in all).
\set v8_about_names 'ARRAY[''team_event_title'', ''team_event_text'']::text[]'
\set v8_photo_names 'ARRAY[''about_team_event'', ''year_recaps'']::text[]'
\set v8_lists '(VALUES (''services_more_1'', 15), (''services_more_2'', 15), (''services_more_3'', 15), (''services_more_4'', 15), (''services_more_5'', 15), (''services_more_6'', 15), (''materials_more_1'', 3), (''materials_more_2'', 3), (''materials_more_3'', 3), (''materials_more_4'', 3), (''materials_more_5'', 3), (''materials_more_6'', 3), (''services_other'', 8), (''about_team_more'', 7), (''materials_group_1'', 6), (''materials_group_2'', 6), (''materials_group_3'', 6), (''materials_group_4'', 6), (''materials_group_5'', 6), (''materials_group_6'', 6), (''services_other_more_1'', 5), (''services_other_more_2'', 5), (''services_other_more_3'', 5), (''services_other_more_4'', 5), (''services_other_more_5'', 5), (''services_other_more_6'', 5), (''services_other_more_7'', 5), (''services_other_more_8'', 5)) AS f(name, most_n)'

SELECT 'v8_read_only', jsonb_build_object('read_only', current_setting('transaction_read_only') = 'on');

-- Made-up values: a year in review (an ID that belongs to no video), a
-- picture, a video behind a section, and lists of them.
SELECT '{"year": "2025", "text": "A sample message for the year.", "video": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b"}' AS v8_year,
       '{"image": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "alt": "A sample picture", "focus": "center"}' AS v8_spot,
       '{"image": "", "alt": "", "focus": "center"}' AS v8_blank_spot,
       '{"video": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b", "alt": "A sample video", "caption": "On site"}' AS v8_video_spot \gset
SELECT (SELECT jsonb_agg(:'v8_spot'::jsonb) FROM generate_series(1, 100))::text AS v8_hundred,
       (SELECT jsonb_agg(:'v8_spot'::jsonb) FROM generate_series(1, 101))::text AS v8_hundred_one,
       (SELECT jsonb_agg(:'v8_year'::jsonb) FROM generate_series(1, 12))::text AS v8_twelve,
       (SELECT jsonb_agg(:'v8_year'::jsonb) FROM generate_series(1, 13))::text AS v8_thirteen,
       jsonb_set(:'v8_spot'::jsonb, '{alt}', to_jsonb(repeat(chr(8364), 160)))::text AS v8_long_spot,
       jsonb_set(:'v8_year'::jsonb, '{text}', to_jsonb(repeat(chr(8364), 600)))::text AS v8_long_year \gset
-- Above the new size limit (98304 bytes) whatever is published: every list
-- of photo spots that may be left out, full, with descriptions of 160
-- three-byte characters, the hundred team event pictures described the
-- same way and the twelve years with a message of 600 such characters
-- (each text is allowed; together they pass the limit).
SELECT ((SELECT jsonb_object_agg(f.name, (SELECT jsonb_agg(:'v8_long_spot'::jsonb) FROM generate_series(1, f.most_n))) FROM :v8_lists)
         || jsonb_build_object('about_team_event', (SELECT jsonb_agg(:'v8_long_spot'::jsonb) FROM generate_series(1, 100)),
                               'year_recaps', (SELECT jsonb_agg(:'v8_long_year'::jsonb) FROM generate_series(1, 12))))::text AS v8_p_over \gset
-- A Photos content between the limit before W8 (65536 bytes) and the new
-- one (98304): the hundred team event pictures and the twelve years, and
-- as many messages of 600 three-byte characters (1800 bytes each) and then
-- descriptions of 160 three-byte characters (480 bytes each) as it takes
-- to pass the earlier limit. Only those two numbers leave the database.
SELECT least(12, greatest(0, ceil((65537 - octet_length(((v.content - :v8_photo_names)
           || jsonb_build_object('about_team_event', (SELECT jsonb_agg(:'v8_blank_spot'::jsonb || '{"image": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b"}'::jsonb) FROM generate_series(1, 100)),
                                 'year_recaps', (SELECT jsonb_agg(:'v8_year'::jsonb || '{"text": ""}'::jsonb) FROM generate_series(1, 12))))::text)) / 1800.0)::integer)) AS v8_wide_years
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'photos' \gset
SELECT least(100, greatest(0, ceil((65537 - :v8_wide_years * 1800 - octet_length(((v.content - :v8_photo_names)
           || jsonb_build_object('about_team_event', (SELECT jsonb_agg(:'v8_blank_spot'::jsonb || '{"image": "0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b"}'::jsonb) FROM generate_series(1, 100)),
                                 'year_recaps', (SELECT jsonb_agg(:'v8_year'::jsonb || '{"text": ""}'::jsonb) FROM generate_series(1, 12))))::text)) / 480.0)::integer)) AS v8_wide_spots
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'photos' \gset
SELECT jsonb_build_object(
         'about_team_event', (SELECT jsonb_agg(jsonb_set(:'v8_spot'::jsonb, '{alt}', to_jsonb(CASE WHEN i <= :v8_wide_spots THEN repeat(chr(8364), 160) ELSE '' END)) ORDER BY i)
                                FROM generate_series(1, 100) AS i),
         'year_recaps', (SELECT jsonb_agg(jsonb_set(:'v8_year'::jsonb, '{text}', to_jsonb(CASE WHEN i <= :v8_wide_years THEN repeat(chr(8364), 600) ELSE '' END)) ORDER BY i)
                           FROM generate_series(1, 12) AS i))::text AS v8_p_between \gset

-- One question to the rules: the published About (or Photos) document
-- without the new fields, with the given fields added. The line appears
-- only if the rules ACCEPT the content; a refusal is an error and leaves
-- the line out.
PREPARE v8_about(text, jsonb) AS
  SELECT $1, jsonb_build_object('ok', braunwork_private.website_validate_content('about', (v.content - :v8_about_names) || $2) IS NOT NULL)
    FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
   WHERE d.doc_key = 'about';
PREPARE v8_photos(text, jsonb) AS
  SELECT $1, jsonb_build_object('ok', braunwork_private.website_validate_content('photos', (v.content - :v8_photo_names) || $2) IS NOT NULL)
    FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
   WHERE d.doc_key = 'photos';

-- 1. What must be accepted.
SELECT 'v8_published', jsonb_build_object('documents', count(*), 'ok', coalesce(bool_and(braunwork_private.website_validate_content(d.doc_key, v.content) IS NOT NULL), false))
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id;
EXECUTE v8_about('v8_about_without_new_fields', '{}'::jsonb);
EXECUTE v8_about('v8_no_event', '{"team_event_title": "", "team_event_text": ""}'::jsonb);
EXECUTE v8_about('v8_event_named', jsonb_build_object('team_event_title', 'A sample team day', 'team_event_text', E'A first line about the day.\nA second line.'));
EXECUTE v8_about('v8_event_title_only', '{"team_event_title": "A sample team day", "team_event_text": ""}'::jsonb);
EXECUTE v8_about('v8_event_longest', jsonb_build_object('team_event_title', repeat('t', 80), 'team_event_text', repeat('x', 500)));
EXECUTE v8_photos('v8_photos_without_new_fields', '{}'::jsonb);
EXECUTE v8_photos('v8_no_picture_no_year', '{"about_team_event": [], "year_recaps": []}'::jsonb);
EXECUTE v8_photos('v8_one_event_picture', jsonb_build_object('about_team_event', jsonb_build_array(:'v8_spot'::jsonb)));
EXECUTE v8_photos('v8_event_full', jsonb_build_object('about_team_event', :'v8_hundred'::jsonb));
EXECUTE v8_photos('v8_one_year', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb)));
EXECUTE v8_photos('v8_year_message_only', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb || '{"video": ""}'::jsonb)));
EXECUTE v8_photos('v8_year_video_only', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb || '{"text": ""}'::jsonb)));
EXECUTE v8_photos('v8_year_several_lines', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb || jsonb_build_object('text', E'A first line.\nA second line.\n\nA last line.'))));
EXECUTE v8_photos('v8_twelve_years', jsonb_build_object('year_recaps', :'v8_twelve'::jsonb));
EXECUTE v8_photos('v8_longest_message', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_long_year'::jsonb)));
EXECUTE v8_photos('v8_all_places_used', jsonb_build_object('about_team_event', :'v8_hundred'::jsonb, 'year_recaps', :'v8_twelve'::jsonb));
EXECUTE v8_photos('v8_between_limits', :'v8_p_between'::jsonb);
SELECT 'v8_sizes', jsonb_build_object(
    'between_above_earlier_limit', octet_length(((v.content - :v8_photo_names) || :'v8_p_between'::jsonb)::text) > 65536,
    'between_within_new_limit', octet_length(((v.content - :v8_photo_names) || :'v8_p_between'::jsonb)::text) <= 98304,
    'full_within_new_limit', octet_length(((v.content - :v8_photo_names) || jsonb_build_object('about_team_event', :'v8_hundred'::jsonb, 'year_recaps', :'v8_twelve'::jsonb))::text) <= 98304,
    'over_above_new_limit', octet_length(((v.content - :v8_photo_names) || :'v8_p_over'::jsonb)::text) > 98304)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'photos';

-- 2. What must be refused (each one is an error; no line may appear).
EXECUTE v8_about('v8_refused_long_title', jsonb_build_object('team_event_title', repeat('t', 81), 'team_event_text', ''));
EXECUTE v8_about('v8_refused_long_event_text', jsonb_build_object('team_event_title', 'A sample team day', 'team_event_text', repeat('x', 501)));
EXECUTE v8_about('v8_refused_title_two_lines', jsonb_build_object('team_event_title', E'Two\nlines', 'team_event_text', ''));
EXECUTE v8_about('v8_refused_padded_event_text', '{"team_event_title": "A sample team day", "team_event_text": "A day out "}'::jsonb);
EXECUTE v8_about('v8_refused_event_markup', '{"team_event_title": "A sample team day", "team_event_text": "a <b> tag"}'::jsonb);
EXECUTE v8_about('v8_refused_title_not_text', '{"team_event_title": 1, "team_event_text": ""}'::jsonb);
EXECUTE v8_about('v8_refused_event_pictures_in_about', '{"about_team_event": []}'::jsonb);
EXECUTE v8_about('v8_refused_years_in_about', '{"year_recaps": []}'::jsonb);
EXECUTE v8_photos('v8_refused_too_many_event_pictures', jsonb_build_object('about_team_event', :'v8_hundred_one'::jsonb));
EXECUTE v8_photos('v8_refused_thirteen_years', jsonb_build_object('year_recaps', :'v8_thirteen'::jsonb));
EXECUTE v8_photos('v8_refused_short_year', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb || '{"year": "202"}'::jsonb)));
EXECUTE v8_photos('v8_refused_long_year', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb || '{"year": "20255"}'::jsonb)));
EXECUTE v8_photos('v8_refused_long_message', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb || jsonb_build_object('text', repeat('m', 601)))));
EXECUTE v8_photos('v8_refused_padded_message', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb || '{"text": "Thank you "}'::jsonb)));
EXECUTE v8_photos('v8_refused_message_markup', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb || '{"text": "a <b> tag"}'::jsonb)));
EXECUTE v8_photos('v8_refused_not_a_video', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb || '{"video": "recap.mp4"}'::jsonb)));
EXECUTE v8_photos('v8_refused_year_key_missing', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb - 'text')));
EXECUTE v8_photos('v8_refused_year_extra_key', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_year'::jsonb || '{"caption": ""}'::jsonb)));
EXECUTE v8_photos('v8_refused_spot_as_year', jsonb_build_object('year_recaps', jsonb_build_array(:'v8_spot'::jsonb)));
EXECUTE v8_photos('v8_refused_year_as_event_picture', jsonb_build_object('about_team_event', jsonb_build_array(:'v8_year'::jsonb)));
EXECUTE v8_photos('v8_refused_video_spot_as_event_picture', jsonb_build_object('about_team_event', jsonb_build_array(:'v8_video_spot'::jsonb)));
EXECUTE v8_photos('v8_refused_event_not_a_photo', jsonb_build_object('about_team_event', jsonb_build_array(:'v8_spot'::jsonb || '{"image": "photo.jpg"}'::jsonb)));
EXECUTE v8_photos('v8_refused_years_not_a_list', jsonb_build_object('year_recaps', :'v8_year'::jsonb));
EXECUTE v8_photos('v8_refused_unknown_field', '{"year_recaps_2": []}'::jsonb);
EXECUTE v8_photos('v8_refused_above_limit', :'v8_p_over'::jsonb);
EXECUTE v8_photos('v8_refused_title_in_photos', '{"team_event_title": ""}'::jsonb);
SELECT 'v8_refused_years_in_reviews', jsonb_build_object('ok', braunwork_private.website_validate_content('reviews', v.content || '{"year_recaps": []}'::jsonb) IS NOT NULL)
  FROM braunwork_private.website_documents AS d JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
 WHERE d.doc_key = 'reviews';

-- 3. Who may call the two functions W8 replaced: the content check nobody
--    through the API; saving a draft only the backend's service key.
SELECT 'v8_rights', jsonb_build_object(
  'anon_check', has_schema_privilege('anon', 'braunwork_private', 'USAGE') AND has_function_privilege('anon', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'authenticated_check', has_schema_privilege('authenticated', 'braunwork_private', 'USAGE') AND has_function_privilege('authenticated', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'service_role_check', has_schema_privilege('service_role', 'braunwork_private', 'USAGE') AND has_function_privilege('service_role', 'braunwork_private.website_validate_content(text, jsonb)', 'EXECUTE'),
  'anon_save', has_function_privilege('anon', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'),
  'authenticated_save', has_function_privilege('authenticated', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'),
  'service_role_save', has_function_privilege('service_role', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)', 'EXECUTE'));

ROLLBACK;
