// Unit tests for the shared database stage runner (2026-12-11). No
// process, Docker or database: only the pinned SQL files are read.
// Run: node --test tools/shared-db/
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BACKUP_SCHEMAS, CHANGES, LOCAL_EXPECTED, MAX_TEXT_TRIES, MG1_EXPECTED, MG1_PROBE, PHASES, REPO, VERIFY_BW001, VERIFY_DENIED, cleanSecret,
  connectionTextProblem, dryRunCopy, errorsOf, parseFilledPoolerString,
  W2_ALL_KEYS, W2_HELPER, W2_REPLACED, firstConnectionProblem, judgeChange, judgeVerify, judgeW2, lastTag, makeRunner, mg1Copy, noteStart, noticesOf, parseKv, parsePoolerString, parseYesNo,
  pinProblems, tablesInToc,
  PROJECT_FUNCTIONS, PROJECT_GRANTS, PROJECT_POLICIES, PROJECT_TABLES, PROJECT_TRIGGERS, PROJECTS_VERIFY_ERRORS, judgeProjects, judgeProjectsVerify, onlyAdditions, projectsReadiness,
  W3_FIELD_NAMES, W3_FUNCTION_MD5, W3_SCHEMA_DIFF, judgeW3, lineDiff, w3Readiness,
  PORTFOLIO_FUNCTIONS, PORTFOLIO_GRANTS, PORTFOLIO_PHOTO_TRIGGER, PORTFOLIO_POLICIES, PORTFOLIO_TABLES, PORTFOLIO_TRIGGERS, PORTFOLIO_VERIFY_ERRORS, judgePortfolio, judgePortfolioVerify, portfolioReadiness,
  CUSTOMER_FUNCTIONS, CUSTOMER_GRANTS, CUSTOMER_INQUIRY_COLUMN, CUSTOMER_INQUIRY_COLUMN_RIGHTS, CUSTOMER_INQUIRY_TRIGGERS, CUSTOMER_POLICIES, CUSTOMER_STRUCTURE, CUSTOMER_TABLE_SECURITY,
  CUSTOMER_TABLES, CUSTOMER_TRIGGERS, CUSTOMERS_VERIFY_ERRORS, customersDataChanges, customersReadiness, judgeCustomers, judgeCustomersVerify,
  CUSTOMER_ACL, CUSTOMER_COMPOSE_MARKS, CUSTOMER_GATE_ERROR, CUSTOMER_GATE_EXACT, CUSTOMER_GATE_NOTICE, CUSTOMER_GATE_UNCHANGED, CUSTOMERS_COMPOSED,
  composeCustomers, customersCommitted, customersComposeProblems, customersExpected, customersRecoveryReport, snapshotStatements,
  ACTIVITY_ACL, ACTIVITY_CHECKS, ACTIVITY_COMPOSED, ACTIVITY_FUNCTIONS, ACTIVITY_GATE_ERROR, ACTIVITY_GATE_EXACT, ACTIVITY_GATE_NOTICE, ACTIVITY_GATE_UNCHANGED, ACTIVITY_GRANTS,
  ACTIVITY_RECORDERS, ACTIVITY_TABLE_SECURITY, ACTIVITY_TRIGGERS, ACTIVITY_VERIFY_ERRORS, activityCommitted, activityComposeProblems, activityDataChanges, activityExpected,
  activityReadiness, activityRecoveryReport, activityTableTriggerProblems, composeActivity, judgeActivity, judgeActivityVerify,
  M2_ACL, M2_ALTERED_DELTA, M2_ALTERED_TABLES, M2_COMPOSED, M2_FUNCTIONS, M2_GATE_ERROR, M2_GATE_EXACT, M2_GATE_NOTICE, M2_GATE_UNCHANGED, M2_GRANTS,
  M2_NEW_TABLES, M2_SCHEMA_DIFF, M2_VERIFY_ERRORS, composeM2, judgeM2, judgeM2Verify, m2AlteredAfter, m2Committed, m2ComposeProblems, m2DataChanges,
  m2Expected, m2Readiness, m2RecoveryReport, m2SchemaDiffProblems, customersExpectedAfterA1,
  JOURNEY_FUNCTION, JOURNEY_FUNCTION_MD5, JOURNEY_SCHEMA_DIFF, JOURNEY_VERIFY_ERRORS, JOURNEY_VERIFY_TABLES, journeyCommitted, journeyDataChanges, journeyReadiness,
  judgeJourney, judgeJourneyVerify,
  JOURNEY_NOTES_FUNCTION_MD5, JOURNEY_NOTES_SCHEMA_DIFF, JOURNEY_NOTES_VERIFY_REFUSED_SHAPES, journeyNotesCommitted, journeyNotesReadiness, judgeJourneyNotes, judgeJourneyNotesVerify,
  W4_FIELD_NAMES, W4_FUNCTION_MD5, W4_PHOTOS_LIMIT, W4_SCHEMA_DIFF, W4_VERIFY_ACCEPTED, W4_VERIFY_ERROR, W4_VERIFY_REFUSED, W4_WEBSITE_TABLES, judgeW4, judgeW4Verify,
  w4Committed, w4DataChanges, w4Readiness,
  W5_FIELD_NAMES, W5_FUNCTION_MD5, W5_SCHEMA_DIFF, W5_VERIFY_ACCEPTED, W5_VERIFY_ERROR, W5_VERIFY_REFUSED, W5_WEBSITE_TABLES, judgeW5, judgeW5Verify,
  w5Committed, w5DataChanges, w5Readiness,
  W6_FIELD_NAMES, W6_FUNCTION_MD5, W6_PHOTOS_LIMIT, W6_SCHEMA_DIFF, W6_VERIFY_ACCEPTED, W6_VERIFY_ERROR, W6_VERIFY_REFUSED, W6_WEBSITE_TABLES, W6_WIDENED,
  judgeW6, judgeW6Verify, w6Committed, w6DataChanges, w6Readiness,
  FILM_GRANTS, FILM_POLICIES, FILM_TABLE, FILMS_FUNCTION_MD5, FILMS_SCHEMA_DIFF, FILMS_VERIFY_ERRORS, FILMS_VERIFY_REFUSED_SHAPES, FILMS_VERIFY_TABLES,
  filmsCommitted, filmsDataChanges, filmsReadiness, judgeFilms, judgeFilmsVerify,
  ORDER_FUNCTION, ORDER_FUNCTION_MD5, ORDER_GRANTS, ORDER_POLICIES, ORDER_PUBLISHED_SERVICE_COLUMNS, ORDER_SCHEMA_DIFF, ORDER_TABLE, ORDER_VERIFY_ERRORS,
  ORDER_VERIFY_REFUSED_SHAPES, ORDER_VERIFY_TABLES, judgeOrder, judgeOrderVerify, orderCommitted, orderDataChanges, orderReadiness,
  W7_FIELD_NAMES, W7_FUNCTION_MD5, W7_SCHEMA_DIFF, W7_VERIFY_ACCEPTED, W7_VERIFY_ERROR, W7_VERIFY_REFUSED, W7_WEBSITE_TABLES,
  judgeW7, judgeW7Verify, w7Committed, w7DataChanges, w7Readiness,
  JOURNEY_TWO_EARLIER, JOURNEY_TWO_FUNCTION_MD5, JOURNEY_TWO_SCHEMA_DIFF, JOURNEY_TWO_VERIFY_REFUSED_SHAPES, journeyTwoCommitted, journeyTwoDataChanges,
  journeyTwoReadiness, judgeJourneyTwo, judgeJourneyTwoVerify,
  W8_FIELD_NAMES, W8_FUNCTION_MD5, W8_PHOTOS_LIMIT, W8_SCHEMA_DIFF, W8_VERIFY_ACCEPTED, W8_VERIFY_ERROR, W8_VERIFY_REFUSED, W8_WEBSITE_TABLES,
  judgeW8, judgeW8Verify, w8Committed, w8DataChanges, w8Readiness,
  stoppedRecord, lookupAddress, toolErrorLine,
} from './apply.mjs';

test('the database address is looked up once, with retries; only IPv4 is accepted', async () => {
  let calls = 0;
  const flaky = async () => { calls += 1; if (calls < 3) throw new Error('EAI_AGAIN'); return ['::1', '13.228.1.2']; };
  assert.equal(await lookupAddress('pooler.example', { resolve: flaky, pause: 0 }), '13.228.1.2');
  assert.equal(calls, 3);
  await assert.rejects(lookupAddress('pooler.example', { tries: 3, pause: 0, resolve: async () => { throw new Error('EAI_AGAIN'); } }), /could not be looked up \(3 tries\)\. Nothing was done/);
  await assert.rejects(lookupAddress('pooler.example', { tries: 2, pause: 0, resolve: async () => ['::1', 'not-an-address'] }), /could not be looked up/);
  assert.equal(toolErrorLine('pg_dump: error: connection to server failed: timeout\n'), 'pg_dump: error: connection to server failed: timeout');
  assert.equal(toolErrorLine(''), '');
});
import { createHash } from 'node:crypto';
import { projectFields } from '../../shared/projectSpec.js';
import { W2_INPUTS, build as buildW2 } from '../website-sql/build-w2.mjs';
import { build as buildW3 } from '../website-sql/build-w3.mjs';
import { W4_INPUTS, build as buildW4 } from '../website-sql/build-w4.mjs';
import { W5_INPUTS, build as buildW5 } from '../website-sql/build-w5.mjs';
import { W6_INPUTS, build as buildW6 } from '../website-sql/build-w6.mjs';
import { W7_INPUTS, build as buildW7 } from '../website-sql/build-w7.mjs';
import { W8_INPUTS, build as buildW8 } from '../website-sql/build-w8.mjs';

// What a database holds right after W2: the page text W2 seeded.
const builtInPageContent = W2_INPUTS.seed;

const bytes = (key) => fs.readFileSync(path.join(REPO, CHANGES[key].file));

test('pins: the files are the pinned ones, in order (Migration A, fix, W1, W2, Projects, the project website side, W3, Customers, A1, M2, the Build Journey, its switch and descriptions, W4, W5, the project films, W6, the project order, W7, the Build Journey with two stages or the pair alone, then W8)', () => {
  assert.deepEqual(pinProblems(), []);
  assert.deepEqual(Object.keys(CHANGES), ['migration_a', 'fix', 'w1', 'w2', 'projects', 'projectWebsite', 'w3', 'customers', 'activity', 'm2', 'journey', 'journeyNotes', 'w4', 'w5', 'films', 'w6', 'order', 'w7', 'journeyTwo', 'w8']);
  // W8 (the years in review and a team event on the team's page): the pinned file is exactly what its generator produces (proposed; not approved for the shared database).
  assert.equal(CHANGES.w8.file, 'backend/sql/w8_website_years_team_event.sql');
  assert.equal(CHANGES.w8.sha256, 'cd552c3af4a5006ef6584d9b8d28a901706193aa6a10f05e8380d3ffb7c0a6d1');
  assert.equal(CHANGES.w8.commitLine, 1070);
  assert.equal(bytes('w8').toString('utf8'), buildW8().files[CHANGES.w8.file]);
  assert.deepEqual([...W8_FIELD_NAMES], ['team_event_title', 'team_event_text', 'about_team_event', 'year_recaps']);
  assert.deepEqual({ ...W8_PHOTOS_LIMIT }, { before: 65536, after: 98304 });
  assert.deepEqual([...W8_WEBSITE_TABLES], [...W7_WEBSITE_TABLES]);
  // The two functions W8 replaces are the two W7 replaced; it starts from the text W7 gave them.
  assert.deepEqual(JSON.parse(JSON.stringify(W8_FUNCTION_MD5)), {
    'braunwork_private.website_validate_content(text, jsonb)': { w7: '060d62ee313d2b923725257a2feef32d', w8: 'bc3372c0173627714c22d3012acf2894' },
    'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)': { w7: '09e9b7c92e3343c9c0c19b8d3dac191b', w8: 'ca3206c401ed1783d5804b3b9bbbb4d8' },
  });
  for (const [sig, md5] of Object.entries(W8_FUNCTION_MD5)) assert.equal(md5.w7, W7_FUNCTION_MD5[sig].w7, sig);
  // Measured in the rehearsals of 2026-12-30: the rules line of the content
  // check, the About and the Photos list of website_save_draft and the rule
  // about field names (printed three times, two changed lines each).
  assert.deepEqual({ ...W8_SCHEMA_DIFF }, { removed: 9, added: 9 });
  assert.equal(LOCAL_EXPECTED.afterW8, '03ac759853c8432c148b14584fad6c17ade551cd90f089237f27b6a924dfdbe5');
  // A Build Journey with two stages or the pair alone (P7, written by hand; proposed, not approved for the shared database).
  assert.equal(CHANGES.journeyTwo.file, 'backend/sql/p7_project_journey_two.sql');
  assert.equal(CHANGES.journeyTwo.sha256, 'b7a42f3c0ba973952fb449245b4e014241b3b723b38539f7c93232b6b8d7032f');
  assert.equal(CHANGES.journeyTwo.commitLine, 454);
  assert.equal(LOCAL_EXPECTED.afterJourneyTwo, '9c92409c81efa27d3cc2bdb2990e3e90bf797d561293e329952721f0bd9de2fb');
  // Measured in the rehearsals of 2026-12-29: the one condition (one line became three) and the two comment lines that describe it.
  assert.deepEqual({ ...JOURNEY_TWO_SCHEMA_DIFF }, { removed: 3, added: 5 });
  // W7 (the video reviews of the Reviews section): the pinned file is exactly what its generator produces (proposed; not approved for the shared database).
  assert.equal(CHANGES.w7.file, 'backend/sql/w7_website_review_videos.sql');
  assert.equal(CHANGES.w7.sha256, '80dfa8f2f305757934c446ca2a1582bd7905ae77eeb172881b464bd40718e3f4');
  assert.equal(CHANGES.w7.commitLine, 979);
  assert.equal(bytes('w7').toString('utf8'), buildW7().files[CHANGES.w7.file]);
  assert.deepEqual([...W7_FIELD_NAMES], ['reviews_videos']);
  assert.deepEqual([...W7_WEBSITE_TABLES], [...W6_WEBSITE_TABLES]);
  // The two functions W7 replaces are the two W6 replaced; it starts from the text W6 gave them.
  assert.deepEqual(JSON.parse(JSON.stringify(W7_FUNCTION_MD5)), {
    'braunwork_private.website_validate_content(text, jsonb)': { w6: 'd5e39a4b549fdbed3f9781c30223edfd', w7: '060d62ee313d2b923725257a2feef32d' },
    'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)': { w6: 'd5c1306b7249a9dab101099264873e70', w7: '09e9b7c92e3343c9c0c19b8d3dac191b' },
  });
  for (const [sig, md5] of Object.entries(W7_FUNCTION_MD5)) assert.equal(md5.w6, W6_FUNCTION_MD5[sig].w6, sig);
  // Measured in the rehearsals of 2026-12-28: the rules line of the content
  // check, the Photos list of website_save_draft and the rule about field
  // names (printed three times, one changed line each).
  assert.deepEqual({ ...W7_SCHEMA_DIFF }, { removed: 5, added: 5 });
  assert.equal(LOCAL_EXPECTED.afterW7, 'f3dab4897b0a3c1062d58d9524246abb8159658990adbc40951e2d6b2e58dde0');
  // The order of the projects on the public website (P6, written by hand; proposed, not approved for the shared database).
  assert.equal(CHANGES.order.file, 'backend/sql/p6_project_order.sql');
  assert.equal(CHANGES.order.sha256, 'ce8f4b82ed17d0716f17ab0cb90d3a756a06fd6b43f84b995f3532b9cbca03e9');
  assert.equal(CHANGES.order.commitLine, 556);
  assert.equal(LOCAL_EXPECTED.afterOrder, 'b20fdc0833ebf0805ba57a2776f5a71c4afae6a3f550e70173af51517b5671af');
  // W6 (descriptions of further services, pictures of material groups and further services, more room, a larger Photos limit):
  // the pinned file is exactly what its generator produces (proposed; not approved for the shared database).
  assert.equal(CHANGES.w6.file, 'backend/sql/w6_website_more_places.sql');
  assert.equal(CHANGES.w6.sha256, '917af934e0b35ae006331943c367ed3616968cd28ae2cb02667ccf01a65924c4');
  assert.equal(CHANGES.w6.commitLine, 1040);
  assert.equal(bytes('w6').toString('utf8'), buildW6().files[CHANGES.w6.file]);
  assert.deepEqual({ ...W6_PHOTOS_LIMIT }, { before: 32768, after: 65536 });
  assert.deepEqual([...W6_WIDENED], ['services_more_1', 'services_more_2', 'services_more_3', 'services_more_4', 'services_more_5', 'services_more_6']);
  assert.deepEqual([...W6_FIELD_NAMES], ['other_descriptions', 'materials_group_1', 'materials_group_2', 'materials_group_3', 'materials_group_4', 'materials_group_5',
    'materials_group_6', 'services_other_more_1', 'services_other_more_2', 'services_other_more_3', 'services_other_more_4', 'services_other_more_5',
    'services_other_more_6', 'services_other_more_7', 'services_other_more_8']);
  assert.deepEqual([...W6_WEBSITE_TABLES], [...W5_WEBSITE_TABLES]);
  assert.deepEqual(JSON.parse(JSON.stringify(W6_FUNCTION_MD5)), {
    'braunwork_private.website_validate_content(text, jsonb)': { w5: 'b2a3c7e50b0ae4ee5cd87e9de08b7af0', w6: 'd5e39a4b549fdbed3f9781c30223edfd' },
    'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)': { w5: 'b04670493a96d4c17d26e6b4d4c67c14', w6: 'd5c1306b7249a9dab101099264873e70' },
  });
  for (const [sig, md5] of Object.entries(W6_FUNCTION_MD5)) assert.equal(md5.w5, W5_FUNCTION_MD5[sig].w5, sig);
  // Measured in the rehearsals of 2026-12-25: the rules line of the content
  // check, the two changed lists of website_save_draft and the rule about
  // field names (printed three times, two changed lines each).
  assert.deepEqual({ ...W6_SCHEMA_DIFF }, { removed: 9, added: 9 });
  assert.equal(LOCAL_EXPECTED.afterW6, '1bb1d88dcb5e37a95ad431f123c547133ba5ab751c848bc17013f923bea61706');
  // The project films (P5, written by hand; proposed, not approved for the shared database).
  assert.equal(CHANGES.films.sha256, '4bd4250e0f9eb96bda8907959bd312e86d6cdb2009bb11f051fca061c8e338e0');
  assert.equal(CHANGES.films.commitLine, 638);
  assert.equal(LOCAL_EXPECTED.afterFilms, '7bd54f97a24df6513a148e5f6d426c0ef64ab02d9376e32ad1be869574cdda7a');
  // W5 (highlights, Process video, further team pictures): the pinned file is exactly what its generator produces (proposed; not approved for the shared database).
  assert.equal(CHANGES.w5.file, 'backend/sql/w5_website_highlights_video_team.sql');
  assert.equal(CHANGES.w5.sha256, '1defec52abcf51bd415a1312ae470d012e7d4a35030a8986fa03bdb2f722871d');
  assert.equal(CHANGES.w5.commitLine, 963);
  assert.equal(bytes('w5').toString('utf8'), buildW5().files[CHANGES.w5.file]);
  assert.deepEqual({ ...W5_SCHEMA_DIFF }, { removed: 9, added: 9 });
  assert.deepEqual([...W5_FIELD_NAMES], ['highlights', 'process_video', 'about_team_more']);
  assert.deepEqual([...W5_WEBSITE_TABLES], [...W4_WEBSITE_TABLES]);
  // The two functions W5 replaces are the two W4 replaced; it starts from the text W4 gave them.
  assert.deepEqual(JSON.parse(JSON.stringify(W5_FUNCTION_MD5)), {
    'braunwork_private.website_validate_content(text, jsonb)': { w4: 'd3108b459f22e29b5caa0cce5f713d0a', w5: 'b2a3c7e50b0ae4ee5cd87e9de08b7af0' },
    'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)': { w4: '821ce3ae4a5793a3b03994a256f72665', w5: 'b04670493a96d4c17d26e6b4d4c67c14' },
  });
  for (const [sig, md5] of Object.entries(W5_FUNCTION_MD5)) assert.equal(md5.w4, W4_FUNCTION_MD5[sig].w4, sig);
  // W4 (further pictures of services and materials): the pinned file is exactly what its generator produces (proposed; not approved for the shared database).
  assert.equal(CHANGES.w4.file, 'backend/sql/w4_website_more_photos.sql');
  assert.equal(CHANGES.w4.sha256, '511dab97dca76bda01380de02ea8ffd0b2c4e006b84ad319bd1c527ce7d41f04');
  assert.equal(CHANGES.w4.commitLine, 902);
  assert.equal(bytes('w4').toString('utf8'), buildW4().files[CHANGES.w4.file]);
  assert.deepEqual({ ...W4_SCHEMA_DIFF }, { removed: 5, added: 5 });
  assert.deepEqual([...W4_FIELD_NAMES], ['services_more_1', 'services_more_2', 'services_more_3', 'services_more_4', 'services_more_5', 'services_more_6',
    'materials_more_1', 'materials_more_2', 'materials_more_3', 'materials_more_4', 'materials_more_5', 'materials_more_6', 'services_other']);
  assert.deepEqual({ ...W4_PHOTOS_LIMIT }, { before: 24576, after: 32768 });
  // The two functions W4 replaces are the two W3 replaced; it starts from the text W3 gave them.
  assert.deepEqual(JSON.parse(JSON.stringify(W4_FUNCTION_MD5)), {
    'braunwork_private.website_validate_content(text, jsonb)': { w3: 'd2f0e250c06f5d424008f929cca505aa', w4: 'd3108b459f22e29b5caa0cce5f713d0a' },
    'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)': { w3: 'de31f0c5ed3e8f4f40a64e70c836e05f', w4: '821ce3ae4a5793a3b03994a256f72665' },
  });
  for (const [sig, md5] of Object.entries(W4_FUNCTION_MD5)) assert.equal(md5.w3, W3_FUNCTION_MD5[sig].w3, sig);
  // Build Journey switch and descriptions (P4): the hand-written file that was rehearsed (proposed; not approved for the shared database).
  assert.equal(CHANGES.journeyNotes.file, 'backend/sql/p4_project_journey_notes.sql');
  assert.equal(CHANGES.journeyNotes.sha256, '12ef5e460ec7d2dc74e1c2528b05c487d949374634a6b48a2bb899ee3c8c7c69');
  assert.equal(CHANGES.journeyNotes.commitLine, 416);
  assert.deepEqual({ ...JOURNEY_NOTES_SCHEMA_DIFF }, { removed: 11, added: 32 });
  // Build Journey (P3): the hand-written file that was rehearsed (proposed; not approved for the shared database).
  assert.equal(CHANGES.journey.file, 'backend/sql/p3_project_journey.sql');
  assert.equal(CHANGES.journey.sha256, '965297b4f064903ececfcdbba513ec1b786754594dcf81877c9da030b1a49fe9');
  assert.equal(CHANGES.journey.commitLine, 340);
  assert.deepEqual({ ...JOURNEY_SCHEMA_DIFF }, { removed: 2, added: 27 });
  // M2 (inquiry email): the hand-written file that was reviewed and rehearsed (not approved for the shared database).
  assert.equal(CHANGES.m2.file, 'backend/sql/m2_inquiry_email.sql');
  assert.equal(CHANGES.m2.sha256, 'de601d17197a3b95c7ae162ce7ddd94902fa9fdc92d853ae12b25fa04d4f37b5');
  assert.equal(CHANGES.m2.commitLine, 1304);
  // A1 (activity history): the hand-written file that was reviewed and rehearsed (not approved for the shared database).
  assert.equal(CHANGES.activity.file, 'backend/sql/a1_activity_log.sql');
  assert.equal(CHANGES.activity.sha256, '4eac60d6f10840c1b6ef01fa44482e04191188cbfd6f14b7fcae31c0352012e3');
  assert.equal(CHANGES.activity.commitLine, 682);
  // Customers (Migration 1): the hand-written file that was rehearsed.
  assert.equal(CHANGES.customers.file, 'backend/sql/c1_customers.sql');
  assert.equal(CHANGES.customers.sha256, 'c969c57b28b56d33066e6e02f9b3dc3cde50c62a470e9242108f66b8c67cc2d4');
  assert.equal(CHANGES.customers.commitLine, 745);
  // W3: the pinned file is exactly what its generator produces.
  assert.equal(CHANGES.w3.file, 'backend/sql/w3_website_later_fields.sql');
  assert.equal(CHANGES.w3.sha256, '03343fb380e1fcdfaf2eda9d27f45e3db21c66614798602ad841282d2a531432');
  assert.equal(CHANGES.w3.commitLine, 804);
  assert.equal(bytes('w3').toString('utf8'), buildW3().files[CHANGES.w3.file]);
  assert.deepEqual({ ...W3_SCHEMA_DIFF }, { removed: 11, added: 19 });
  assert.deepEqual([...W3_FIELD_NAMES], ['core_values_label', 'core_values_title', 'core_values', 'home_video']);
  assert.equal(CHANGES.projectWebsite.file, 'backend/sql/p2_project_website.sql');
  assert.equal(CHANGES.projectWebsite.sha256, 'c2cb2645eda938170462fb0ee1b22155f8ec20e84a8d84a1a0acc63a23f4cfa1');
  assert.equal(CHANGES.projectWebsite.commitLine, 418);
  assert.equal(CHANGES.projects.file, 'backend/sql/p1_projects.sql');
  assert.equal(CHANGES.projects.sha256, 'b570d16ca98d64697caf40b71c7e41a201f87d64c2985ce8c35e6ba40bf5ea4a');
  assert.equal(CHANGES.migration_a.sha256, '4e2b0fee7223f4fdf97594e813e6076afce7afd6f1e34f51bc0fd7f2f28bdf36');
  assert.equal(CHANGES.fix.sha256, '25e98ee1b0dabb9cd8914cabecec2d9f336d5888bbbf0119abca2d91f8de55e9');
  assert.equal(CHANGES.w1.sha256, '114ea0a9f99702f749320d77992258bd39a8eb82d707d10f8c4f9e093016da7b');
  // W2: the pinned file is exactly what the generator produces from the
  // pinned W1 file, the shared rules and the website's built-in text.
  assert.equal(CHANGES.w2.file, 'backend/sql/w2_website_pages.sql');
  assert.equal(CHANGES.w2.sha256, '87b9562f876eca520e51d50cbc779a130417a3b0d9ca7a84938a7a49d6e58379');
  assert.equal(bytes('w2').toString('utf8'), buildW2().files[CHANGES.w2.file]);
  assert.deepEqual({ ...LOCAL_EXPECTED }, {
    before: 'dbe20c142fcab929bed0b9447d818effab0e21500117a06777189c7692109956',
    afterMigrationA: 'e00f431a4f4392a9a11bcf0630e5c7e2b64fcc89633d91e76f596ef8ca711365',
    afterFix: '7b9e48798e0f5b8f9ed3af2009342c8905c75c137042db41dca93869b3cd709d',
    afterW1: 'bd8f48e92ec90fb848491ba1eb0fe6b1128d77311b664218e21f4376f215e692',
    afterW2: 'fdfedd5f1f89ab1055befc5dd41db32847ff22d82ff45cd3742f7852c2104f66',
    afterProjects: '5f2ca1b1759b3501660799849c987e9c59f6b45ecc59fb713212e3ec6d803bd7',
    afterProjectWebsite: 'e5bd1f889159ebdcc1f0ca010f8e3cfa9933ef3bab0cd039fe1a915bbf413013',
    afterW3: 'b1269d0bb7a380fade7179099d1b6b33563b824decf90d3dfff2479368a69895',
    afterCustomers: '3cc420b952b319a16a56f7655909a7c7e57b0f47450770761215192f05b2d139',
    afterActivity: '6cd2dc2c7573bc0cf65b621da6b6cc1f3865fce5101f084a68670eed2b98da20',
    afterM2: '18a76aa6697c5bcdf9dbda9374deccddd4a7c3967d3da8a77812ce15bd674811',
    afterJourney: '2afe72a4840d9888502617783391e1e089811f3661257801657ac99d07773003',
    afterJourneyNotes: 'c0d80cfd7a8fc4d44569927269fded090a4a5e25d2bb4c8ac5c37d6f7cb8f56b',
    afterW4: '4be8721a23d7503571c48efafb11a6aef06f020e4f365160dca27b00806f7f4d',
    afterW5: '51ed2302f9e4dc5bdc235a3da268142e06e82917bed834292ada5a23c1a80931',
    afterFilms: '7bd54f97a24df6513a148e5f6d426c0ef64ab02d9376e32ad1be869574cdda7a',
    afterW6: '1bb1d88dcb5e37a95ad431f123c547133ba5ab751c848bc17013f923bea61706',
    afterOrder: 'b20fdc0833ebf0805ba57a2776f5a71c4afae6a3f550e70173af51517b5671af',
    afterW7: 'f3dab4897b0a3c1062d58d9524246abb8159658990adbc40951e2d6b2e58dde0',
    afterJourneyTwo: '9c92409c81efa27d3cc2bdb2990e3e90bf797d561293e329952721f0bd9de2fb',
    afterW8: '03ac759853c8432c148b14584fad6c17ade551cd90f089237f27b6a924dfdbe5',
  });
  const changed = { readFileSync: (p) => Buffer.concat([fs.readFileSync(p), Buffer.from(' ')]) };
  assert.equal(pinProblems(REPO, changed).length, 20);
});

test('dry runs: exact copies with only the final COMMIT line changed to ROLLBACK (line endings kept), no COMMIT left', () => {
  for (const key of Object.keys(CHANGES)) {
    const orig = bytes(key).toString('utf8').split('\n');
    const dry = dryRunCopy(bytes(key), CHANGES[key]).toString('utf8').split('\n');
    assert.equal(dry.length, orig.length, key);
    const diff = dry.map((l, i) => (l === orig[i] ? null : i)).filter((i) => i !== null);
    assert.deepEqual(diff, [CHANGES[key].commitLine - 1], key);
    assert.equal(dry[CHANGES[key].commitLine - 1].replace(/\r$/, ''), 'ROLLBACK;', key);
    // No COMMIT in the part psql runs (Migration A's trailing reference-only
    // block is one comment, never run).
    assert.equal(dry.slice(0, CHANGES[key].commitLine).filter((l) => /^COMMIT\b/.test(l)).length, 0, key);
  }
  const bad = Buffer.from(bytes('fix').toString('utf8').replace(/\nCOMMIT;\n$/, '\nSELECT 1;\n'));
  assert.throws(() => dryRunCopy(bad, CHANGES.fix), /not the final COMMIT line/);
  const tail = Buffer.concat([bytes('fix'), Buffer.from('SELECT 1;\n')]);
  assert.throws(() => dryRunCopy(tail, CHANGES.fix), /reference-only/);
  const second = Buffer.concat([bytes('migration_a'), Buffer.from('\n/* x */\n')]);
  assert.throws(() => dryRunCopy(second, CHANGES.migration_a), /reference-only/);
});

test('MG-1: the W1 dry-run copy with one W1 role created right before the preflight; still no COMMIT', () => {
  const orig = dryRunCopy(bytes('w1'), CHANGES.w1).toString('utf8').split('\n');
  const mg1 = mg1Copy(bytes('w1')).toString('utf8').split('\n');
  assert.equal(mg1.length, orig.length + 1);
  const at = mg1.indexOf(MG1_PROBE);
  assert.ok(at > 0);
  assert.equal(mg1[at + 1].replace(/\r$/, ''), 'DO $preflight$');
  assert.ok(mg1.slice(0, at).some((l) => l.replace(/\r$/, '') === 'BEGIN;'));
  assert.deepEqual([...mg1.slice(0, at), ...mg1.slice(at + 1)], orig);
  assert.equal(mg1.filter((l) => /^COMMIT\b/.test(l)).length, 0);
  // The probe creates a role the W1 preflight looks for.
  assert.match(MG1_PROBE, /^CREATE ROLE braunwork_website_editor NOLOGIN;/);
  assert.match(bytes('w1').toString('utf8'), /a braunwork_website_\* role already exists/);
});

test('output parsing: command tags, NOTICEs, errors and key|json lines', () => {
  assert.equal(lastTag('BEGIN\nSET\nCOMMIT\n\n'), 'COMMIT');
  assert.equal(lastTag(''), null);
  const err = 'psql:<stdin>:137: NOTICE:  BWFIX preflight passed: x\r\npsql:<stdin>:140: ERROR:  boom here\nFATAL:  password authentication failed\n';
  assert.deepEqual(noticesOf(err), ['BWFIX preflight passed: x']);
  assert.deepEqual(errorsOf(err), ['boom here', 'password authentication failed']);
  assert.deepEqual(parseKv('identity|{"current_user":"postgres"}\nraw|not json|x\n\nnoline\n'),
    { identity: { current_user: 'postgres' }, raw: 'not json|x' });
});

test('judging: dry run must end in ROLLBACK, apply in COMMIT, the fix must report both NOTICEs, MG-1 must be refused by the preflight', () => {
  const ok = (stdout, stderr = '', status = 0) => ({ stdout, stderr, status });
  assert.deepEqual(judgeChange('dry', CHANGES.migration_a, ok('BEGIN\nDO\nROLLBACK\n')), []);
  assert.deepEqual(judgeChange('apply', CHANGES.migration_a, ok('BEGIN\nDO\nCOMMIT\n')), []);
  assert.match(judgeChange('dry', CHANGES.migration_a, ok('BEGIN\nCOMMIT\nROLLBACK\n')).join(), /COMMIT tag appeared/);
  assert.match(judgeChange('apply', CHANGES.migration_a, ok('BEGIN\nROLLBACK\n')).join(), /expected COMMIT/);
  assert.match(judgeChange('apply', CHANGES.w1, ok('BEGIN\n', 'psql:<stdin>:9: ERROR:  W1 preflight failed: x\n', 3)).join(), /exit 3/);
  const both = 'NOTICE:  BWFIX preflight passed: found\nNOTICE:  BWFIX post-checks passed: ok\n';
  assert.deepEqual(judgeChange('apply', CHANGES.fix, ok('BEGIN\nCOMMIT\n', both)), []);
  assert.deepEqual(judgeChange('dry', CHANGES.fix, ok('BEGIN\nROLLBACK\n', both)), []);
  assert.match(judgeChange('apply', CHANGES.fix, ok('BEGIN\nCOMMIT\n', 'NOTICE:  BWFIX preflight passed: found\n')).join(), /NOTICE missing: BWFIX post-checks passed/);
  const refused = `psql:<stdin>:140: ERROR:  ${MG1_EXPECTED}\n`;
  assert.deepEqual(judgeChange('mg1', CHANGES.w1, ok('BEGIN\nSET\nCREATE ROLE\n', refused, 3)), []);
  assert.match(judgeChange('mg1', CHANGES.w1, ok('BEGIN\nROLLBACK\n', '', 0)).join(), /expected 3/);
  // Another preflight problem listed first means the environment differs: not accepted as MG-1.
  assert.match(judgeChange('mg1', CHANGES.w1, ok('BEGIN\n', 'ERROR:  W1 preflight failed: createrole_self_grant is not empty; a braunwork_website_* role already exists\n', 3)).join(),
    /did not report/);
});

test('connection: only the Session pooler string with the [YOUR-PASSWORD] placeholder is accepted', () => {
  const good = 'postgresql://postgres.abcdefghijklmnopqrst:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres';
  assert.deepEqual(parsePoolerString(` ${good} `), { user: 'postgres.abcdefghijklmnopqrst', host: 'aws-0-ap-southeast-1.pooler.supabase.com', port: 5432, database: 'postgres', sslmode: 'require' });
  assert.ok(parsePoolerString(good.replace('aws-0', 'aws-1')));
  for (const bad of [
    good.replace('[YOUR-PASSWORD]', 'secret123'), // a real password pasted in
    good.replace(':5432/', ':6543/'), // transaction pooler
    'postgresql://postgres:[YOUR-PASSWORD]@db.abcdefghijklmnopqrst.supabase.co:5432/postgres', // direct connection
    good.replace('pooler.supabase.com', 'pooler.example.com'),
    `${good}?sslmode=disable`,
    '',
  ]) assert.equal(parsePoolerString(bad), null, bad);
  // Each refusal gets a fixed reason; the pasted text is never repeated.
  assert.equal(connectionTextProblem(` ${good} `), null);
  // The same text with the password already filled in is accepted as well:
  // read as libpq reads a URI, brackets left around it dropped.
  const filled = (pw) => parseFilledPoolerString(good.replace('[YOUR-PASSWORD]', pw));
  assert.deepEqual(filled('secret123'), { user: 'postgres.abcdefghijklmnopqrst', host: 'aws-0-ap-southeast-1.pooler.supabase.com', port: 5432,
    database: 'postgres', sslmode: 'require', password: 'secret123' });
  assert.equal(filled('se:cr@et/1?23').password, 'se:cr@et/1?23');
  assert.equal(filled('p%40ss%3Aw%2Frd').password, 'p@ss:w/rd');
  assert.equal(filled('100%sure').password, '100%sure'); // not percent-encoded: taken as it is
  assert.equal(filled('[secret123]').password, 'secret123');
  assert.equal(parseFilledPoolerString(good), null); // the placeholder is not a password
  assert.equal(parseFilledPoolerString(good.replace('[YOUR-PASSWORD]', 'x').replace(':5432/', ':6543/')), null);
  assert.equal(parseFilledPoolerString('postgresql://postgres:secret123@db.abcdefghijklmnopqrst.supabase.co:5432/postgres'), null);
  assert.equal(connectionTextProblem(good.replace('[YOUR-PASSWORD]', 'secret123')), null);
  const reasons = [
    [good.replace('[YOUR-PASSWORD]', ''), /^the text must still contain \[YOUR-PASSWORD\] exactly as Supabase shows it/],
    [good.replace('[YOUR-PASSWORD]', 'secret123').replace(':5432/', ':6543/'), /^that is the "Transaction pooler" text \(port 6543\)/],
    [good.replace(':5432/', ':6543/'), /^that is the "Transaction pooler" text \(port 6543\)/],
    ['postgresql://postgres:[YOUR-PASSWORD]@db.abcdefghijklmnopqrst.supabase.co:5432/postgres', /^that is the "Direct connection" text/],
    [`${good}?sslmode=disable`, /^the text has extra settings after \/postgres/],
    [good.replace('pooler.supabase.com', 'pooler.example.com'),
      /^the text is not in the form Supabase shows for the "Session pooler" \(placeholder present, pooler address missing, port 5432\)$/],
    ['secret123', /^that is not a connection text/],
    ['', /^nothing was pasted$/],
    ['   ', /^nothing was pasted$/],
  ];
  for (const [text, expected] of reasons) {
    const reason = connectionTextProblem(text);
    assert.match(reason, expected, text);
    for (const piece of ['secret123', 'se:cr@et', 'abcdefghijklmnopqrst', 'ap-southeast-1']) assert.ok(!reason.includes(piece), `${piece} repeated`);
  }
  assert.equal(MAX_TEXT_TRIES, 5);
});

test('plumbing: docker gets the password only by name (-e PGPASSWORD), the pinned image, --pull never, no published ports', () => {
  const calls = [];
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-shared-test-'));
  try {
    const spawn = (cmd, args, opts) => { calls.push({ cmd, args, env: opts.env, input: opts.input }); return { status: 0, stdout: Buffer.from('k|{"a":1}\n'), stderr: Buffer.alloc(0) }; };
    const run = makeRunner({ conn: { host: 'h', port: 5432, user: 'u', database: 'postgres', sslmode: 'require', password: 'pw-secret' }, out, spawn, log: () => {} });
    const ro = run.readOnly('t', path.join(REPO, 'tools', 'shared-db', 'sql', 'state.sql'));
    assert.deepEqual(ro.values, { k: { a: 1 } });
    run.change('c', Buffer.from('BEGIN;\nROLLBACK;\n'));
    run.exportE('E');
    for (const c of calls) {
      assert.equal(c.cmd, 'docker');
      assert.deepEqual(c.args.slice(0, 5), ['run', '--rm', '-i', '--pull', 'never']);
      assert.ok(c.args.includes('ghcr.io/supabase/postgres:17.11.0.006'));
      assert.ok(!c.args.some((a) => a.includes('pw-secret')), 'the password is never an argument');
      assert.ok(!c.args.includes('-p') && !c.args.includes('--publish'));
      const i = c.args.indexOf('PGPASSWORD');
      assert.equal(c.args[i - 1], '-e');
      assert.equal(c.env.PGPASSWORD, 'pw-secret');
      assert.equal(c.env.PGAPPNAME, 'braunwork-shared-runner');
      assert.equal(c.env.PGSSLMODE, 'require');
    }
    assert.deepEqual(calls.map((c) => c.args[c.args.indexOf('--entrypoint') + 1]), ['psql', 'psql', 'pg_dump', 'pg_dumpall']);
    for (const f of fs.readdirSync(out)) assert.ok(!fs.readFileSync(path.join(out, f), 'utf8').includes('pw-secret'), f);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('backup copy: custom-format dump of the two project schemas, read back by its table of contents only; failures are reported, nothing is printed', () => {
  assert.deepEqual([...BACKUP_SCHEMAS], ['public', 'braunwork_private']);
  const listing = [
    ';', '; Archive created at 2026-12-11', ';     Format: CUSTOM', '',
    '233; 1259 16501 TABLE public inquiries postgres',
    '4012; 0 16501 TABLE DATA public inquiries postgres',
    '4013; 0 16520 TABLE DATA public staff_profiles postgres',
    '4014; 0 16600 TABLE DATA braunwork_private gmail_oauth_states postgres',
    '4100; 0 0 SEQUENCE SET public some_seq postgres',
  ].join('\r\n');
  assert.deepEqual(tablesInToc(listing), ['braunwork_private.gmail_oauth_states', 'public.inquiries', 'public.staff_profiles']);
  assert.deepEqual(tablesInToc(''), []);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-shared-test-'));
  try {
    const dump = Buffer.from([0x50, 0x47, 0x44, 0x4d, 0x50, 0x00, 0xff, 0x01]);
    const make = (replies) => {
      const calls = [];
      const spawn = (cmd, args, opts) => { calls.push({ args, input: opts.input, env: opts.env }); return replies[calls.length - 1]; };
      const run = makeRunner({ conn: { host: 'h', port: 5432, user: 'u', database: 'postgres', sslmode: 'require', password: 'pw-secret' }, out, spawn, log: () => {} });
      return { run, calls };
    };
    const good = make([{ status: 0, stdout: dump, stderr: Buffer.alloc(0) }, { status: 0, stdout: Buffer.from(listing), stderr: Buffer.alloc(0) }]);
    const b = good.run.backup('P0_backup');
    assert.equal(b.ok, true);
    assert.equal(b.file, 'P0_backup.dump');
    assert.equal(b.bytes, dump.length);
    assert.match(b.sha256, /^[0-9a-f]{64}$/);
    assert.equal(b.tables.length, 3);
    assert.ok(fs.readFileSync(path.join(out, 'P0_backup.dump')).equals(dump), 'saved byte for byte');
    const tool = (c) => c.args[c.args.indexOf('--entrypoint') + 1];
    const toolArgs = (c) => c.args.slice(c.args.indexOf('ghcr.io/supabase/postgres:17.11.0.006') + 1);
    assert.deepEqual(good.calls.map(tool), ['pg_dump', 'pg_restore']);
    assert.deepEqual(toolArgs(good.calls[0]), ['-Fc', '-n', 'public', '-n', 'braunwork_private']);
    assert.deepEqual(toolArgs(good.calls[1]), ['-l']);
    assert.ok(good.calls[1].input.equals(dump), 'the listing reads the saved archive, not the database');
    for (const c of good.calls) assert.ok(!c.args.some((a) => a.includes('pw-secret')));
    // pg_dump fails: reported, no file claimed.
    const failed = make([{ status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from('pg_dump: error: FATAL:  password authentication failed\n') }]);
    const f = failed.run.backup('X');
    assert.equal(f.ok, false);
    assert.match(f.error, /password authentication failed/);
    assert.equal(failed.calls.length, 1);
    // The archive cannot be read back, or lists no table data: not ok.
    const unreadable = make([{ status: 0, stdout: dump, stderr: Buffer.alloc(0) }, { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from('x') }]);
    assert.match(unreadable.run.backup('Y').error, /could not be read back/);
    const empty = make([{ status: 0, stdout: dump, stderr: Buffer.alloc(0) }, { status: 0, stdout: Buffer.from('; nothing\n'), stderr: Buffer.alloc(0) }]);
    assert.match(empty.run.backup('Z').error, /lists no table data/);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('prompts: yes/no answers and what a terminal may add around a pasted password', () => {
  for (const a of ['y', 'Y', ' yes ', 'YES']) assert.equal(parseYesNo(a), true, a);
  for (const a of ['n', 'N', 'no ', 'No']) assert.equal(parseYesNo(a), false, a);
  for (const a of ['', ' ', 'maybe', 'yy', undefined, null]) assert.equal(parseYesNo(a), null, String(a));
  assert.equal(cleanSecret('\u001b[200~S3cret pa$$ [x]~\u001b[201~'), 'S3cret pa$$ [x]~');
  assert.equal(cleanSecret('abc\u0000\u0007def\u007f'), 'abcdef');
  assert.equal(cleanSecret('plain-Password_123!'), 'plain-Password_123!');
  assert.equal(cleanSecret(undefined), '');
});

test('verify.sql: the staff check runs as service_role inside a savepoint that is rolled back, for any number of administrators', () => {
  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify.sql'), 'utf8').replace(/\r\n/g, '\n');
  const a = v.indexOf('SAVEPOINT verify_staff;');
  const b = v.indexOf('ROLLBACK TO SAVEPOINT verify_staff;');
  assert.ok(a > 0 && b > a);
  const block = v.slice(a, b);
  assert.match(block, /SET LOCAL ROLE service_role;\nDO \$verify_bw001\$/);
  assert.match(block, /\$verify_bw001\$;\nRESET ROLE;\n$/);
  // Four calls: keep the role, demote all but the last, demote the last, deactivate the last.
  assert.equal(block.split('public.admin_update_staff_profile(').length - 1, 4);
  assert.match(block, /admin_update_staff_profile\(v_ids\[1\], NULL, 'admin', NULL, NULL\)/);
  assert.match(block, /admin_update_staff_profile\(v_ids\[i\], NULL, 'staff', NULL, NULL\)/);
  assert.match(block, /admin_update_staff_profile\(v_ids\[v_n\], NULL, 'staff', NULL, NULL\)/);
  assert.match(block, /admin_update_staff_profile\(v_ids\[v_n\], NULL, NULL, false, NULL\)/);
  // Counts and codes only: no column that identifies a person is reported.
  assert.ok(!/RAISE NOTICE[^;]*\b(full_name|email|v_ids)\b/.test(block));
});

test('phases and SQL files: approved order; read-only files are READ ONLY and end in ROLLBACK; verify.sql has no COMMIT', () => {
  assert.deepEqual(PHASES.map((p) => p.id), ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10', 'P11', 'P12', 'P13', 'P14', 'P15', 'P16', 'P17', 'P18', 'P19', 'P20', 'P21', 'P22', 'P23', 'P24', 'P25', 'P26', 'P27', 'P28', 'P29', 'P30', 'P31', 'P32', 'P33', 'P34', 'P35', 'P36', 'P37', 'P38', 'P39', 'P40', 'P41']);
  // Customers: P16 runs the existing checks (rolled back) after its readiness
  // check and before its dry run, so a fault unrelated to Customers stops
  // there, before any change; P17 marks the change as started (for the
  // recovery report) only right before it.
  const runnerSource = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'apply.mjs'), 'utf8');
  const p16 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P16') {"), runnerSource.indexOf("} else if (ph.id === 'P17') {"));
  const order = ["stopIf('P16', data.readinessProblems, data);", "verify('P16', 5, data);", "stopIf('P16', data.verifyProblems, data);", "change('P16', 'customers', 'dry')"].map((s) => p16.indexOf(s));
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1])), JSON.stringify(order));
  const p17 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P17') {"), runnerSource.indexOf('phaseResult(ph.id, data);'));
  assert.ok(p17.indexOf("stopIf('P17', data.readinessProblems, data);") < p17.indexOf('p17.started = true;'));
  assert.ok(p17.indexOf('p17.started = true;') < p17.indexOf("change('P17', 'customers', 'apply')"));
  assert.ok(p17.lastIndexOf('p17.done = true;') > p17.lastIndexOf("stopIf('P17'"));
  // A1 the same way: P18 runs the existing checks before its dry run; P19 marks the change as started right before it.
  const p18 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P18') {"), runnerSource.indexOf("} else if (ph.id === 'P19') {"));
  const order18 = ["stopIf('P18', data.readinessProblems, data);", "verify('P18', 5, data);", "stopIf('P18', data.verifyProblems, data);", "change('P18', 'activity', 'dry')"].map((s) => p18.indexOf(s));
  assert.ok(order18.every((i, k) => i > 0 && (k === 0 || i > order18[k - 1])), JSON.stringify(order18));
  const p19 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P19') {"), runnerSource.indexOf('phaseResult(ph.id, data);'));
  assert.ok(p19.indexOf("stopIf('P19', data.readinessProblems, data);") > 0);
  assert.ok(p19.indexOf("stopIf('P19', data.readinessProblems, data);") < p19.indexOf('p19.started = true;'));
  assert.ok(p19.indexOf('p19.started = true;') < p19.indexOf("change('P19', 'activity', 'apply')"));
  assert.ok(p19.lastIndexOf('p19.done = true;') > p19.lastIndexOf("stopIf('P19'"));
  // M2 the same way: P20 runs the existing checks before its dry run; P21 marks the change as started right before it.
  const p20 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P20') {"), runnerSource.indexOf("} else if (ph.id === 'P21') {"));
  const order20 = ["stopIf('P20', data.readinessProblems, data);", "verify('P20', 5, data);", "stopIf('P20', data.verifyProblems, data);", "change('P20', 'm2', 'dry')"].map((s) => p20.indexOf(s));
  assert.ok(order20.every((i, k) => i > 0 && (k === 0 || i > order20[k - 1])), JSON.stringify(order20));
  const p21 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P21') {"), runnerSource.indexOf("} else if (ph.id === 'P22') {"));
  assert.ok(p21.indexOf("stopIf('P21', data.readinessProblems, data);") > 0);
  assert.ok(p21.indexOf("stopIf('P21', data.readinessProblems, data);") < p21.indexOf('p21.started = true;'));
  assert.ok(p21.indexOf('p21.started = true;') < p21.indexOf("change('P21', 'm2', 'apply')"));
  assert.ok(p21.lastIndexOf('p21.done = true;') > p21.lastIndexOf("stopIf('P21'"));
  // The Build Journey: P22 runs the readiness check, then the existing checks, then its dry run, and stops on any
  // difference afterwards; P23 checks readiness again right before the change and judges it from outside after it.
  const p22 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P22') {"), runnerSource.indexOf("} else if (ph.id === 'P23') {"));
  const order22 = ["stopIf('P22', data.readinessProblems, data);", "verify('P22', 5, data);", "stopIf('P22', data.verifyProblems, data);", "change('P22', 'journey', 'dry')",
    "stopIf('P22', data.steps.dry.problems, data);", "stopIf('P22', isDeepStrictEqual(data.journeyAfter, data.journey)"].map((x) => p22.indexOf(x));
  assert.ok(order22.every((i, k) => i > 0 && (k === 0 || i > order22[k - 1])), JSON.stringify(order22));
  assert.ok(!p22.includes("'apply'"));
  const p23 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P23') {"), runnerSource.indexOf("} else if (ph.id === 'P24') {"));
  const order23 = ["data.readinessProblems = journeyReadiness(data.before);", "stopIf('P23', data.readinessProblems, data);", "change('P23', 'journey', 'apply')",
    'judgeJourney(data.before, data.after)', "verify('P23', 5, data);", "sql('verify_journey.sql')", 'judgeJourneyVerify(v, data.after?.j_data, data.afterChecks?.j_data)',
    "stopIf('P23', [...data.steps.apply.problems, ...(data.journeyProblems ?? []), ...(data.verifyProblems ?? []), ...(data.journeyVerifyProblems ?? [])"].map((x) => p23.indexOf(x));
  assert.ok(order23.every((i, k) => i > 0 && (k === 0 || i > order23[k - 1])), JSON.stringify(order23));
  assert.equal(p23.split("change('P23'").length, 2);
  // Its switch and descriptions (P4) the same way: P24 never applies; P25 checks readiness again right before the one change.
  const p24 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P24') {"), runnerSource.indexOf("} else if (ph.id === 'P25') {"));
  const order24 = ["journeyNotesReadiness(ready.values)", "stopIf('P24', data.readinessProblems, data);", "verify('P24', 5, data);", "stopIf('P24', data.verifyProblems, data);", "change('P24', 'journeyNotes', 'dry')",
    "stopIf('P24', data.steps.dry.problems, data);", "stopIf('P24', isDeepStrictEqual(data.journeyNotesAfter, data.journeyNotes)"].map((x) => p24.indexOf(x));
  assert.ok(order24.every((i, k) => i > 0 && (k === 0 || i > order24[k - 1])), JSON.stringify(order24));
  assert.ok(!p24.includes("'apply'"));
  assert.equal(p24.split("sql('journey_notes_snapshot.sql')").length, 3);
  const p25 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P25') {"), runnerSource.indexOf("} else if (ph.id === 'P26') {"));
  const order25 = ["data.readinessProblems = journeyNotesReadiness(data.before);", "stopIf('P25', data.readinessProblems, data);", "change('P25', 'journeyNotes', 'apply')",
    'judgeJourneyNotes(data.before, data.after)', "verify('P25', 5, data);", "sql('verify_journey_notes.sql')", 'judgeJourneyNotesVerify(v, data.after?.j_data, data.afterChecks?.j_data)',
    "stopIf('P25', [...data.steps.apply.problems, ...(data.journeyNotesProblems ?? []), ...(data.verifyProblems ?? []), ...(data.journeyNotesVerifyProblems ?? [])"].map((x) => p25.indexOf(x));
  assert.ok(order25.every((i, k) => i > 0 && (k === 0 || i > order25[k - 1])), JSON.stringify(order25));
  assert.equal(p25.split("change('P25'").length, 2);
  assert.ok(!p25.includes("'dry'"));
  // The two files of the first Build Journey stage are used by P22/P23 only, and the other way round.
  assert.ok(!p24.includes("sql('journey_snapshot.sql')") && !p25.includes("sql('journey_snapshot.sql')") && !p25.includes("sql('verify_journey.sql')"));
  assert.ok(!p23.includes('journey_notes') && !p23.includes("'journeyNotes'"));
  // W4 the same way: P26 runs the readiness check, then the existing checks, then its dry run, and never applies;
  // P27 checks readiness again right before the one change, judges it from outside and asks the rules (read only).
  const p26 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P26') {"), runnerSource.indexOf("} else if (ph.id === 'P27') {"));
  const order26 = ['w4Readiness(ready.values)', "stopIf('P26', data.readinessProblems, data);", "verify('P26', 5, data);", "stopIf('P26', data.verifyProblems, data);", "change('P26', 'w4', 'dry')",
    "stopIf('P26', data.steps.dry.problems, data);", "stopIf('P26', isDeepStrictEqual(data.w4After, data.w4)", "stopIf('P26', sameAs(exports.E12b, base)"].map((x) => p26.indexOf(x));
  assert.ok(order26.every((i, k) => i > 0 && (k === 0 || i > order26[k - 1])), JSON.stringify(order26));
  assert.ok(!p26.includes("'apply'"));
  assert.equal(p26.split("sql('w4_snapshot.sql')").length, 3);
  const p27 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P27') {"), runnerSource.indexOf("} else if (ph.id === 'P28') {"));
  const order27 = ['data.readinessProblems = w4Readiness(data.before);', "stopIf('P27', data.readinessProblems, data);", "change('P27', 'w4', 'apply')",
    'judgeW4(data.before, data.after)', "verify('P27', 5, data);", "sql('verify_w4.sql')", 'judgeW4Verify(v, data.after?.w4_data, data.afterChecks?.w4_data)',
    "stopIf('P27', [...data.steps.apply.problems, ...(data.w4Problems ?? []), ...(data.verifyProblems ?? []), ...(data.w4VerifyProblems ?? [])"].map((x) => p27.indexOf(x));
  assert.ok(order27.every((i, k) => i > 0 && (k === 0 || i > order27[k - 1])), JSON.stringify(order27));
  assert.equal(p27.split("change('P27'").length, 2);
  assert.ok(!p27.includes("'dry'"));
  // The W4 files are used by P26/P27 only; the export P27 compares with is the one P25 took (or P0's when the run starts at W4).
  assert.equal(runnerSource.split("sql('w4_snapshot.sql')").length - 1, 5);
  assert.equal(runnerSource.split("sql('verify_w4.sql')").length - 1, 1);
  assert.ok(p25.includes("exportLabels.beforeW4 = 'E12_after_journey_notes';") && p27.includes("exportLabels.beforeW4 ?? (from === 'P26' || from === 'P27' ? 'E0' : '')"));
  // W5 the same way: P28 runs the readiness check, then the existing checks, then its dry run, and never applies;
  // P29 checks readiness again right before the one change, judges it from outside and asks the rules (read only).
  const p28 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P28') {"), runnerSource.indexOf("} else if (ph.id === 'P29') {"));
  const order28 = ['w5Readiness(ready.values)', "stopIf('P28', data.readinessProblems, data);", "verify('P28', 5, data);", "stopIf('P28', data.verifyProblems, data);", "change('P28', 'w5', 'dry')",
    "stopIf('P28', data.steps.dry.problems, data);", "stopIf('P28', isDeepStrictEqual(data.w5After, data.w5)", "stopIf('P28', sameAs(exports.E13b, base)"].map((x) => p28.indexOf(x));
  assert.ok(order28.every((i, k) => i > 0 && (k === 0 || i > order28[k - 1])), JSON.stringify(order28));
  assert.ok(!p28.includes("'apply'"));
  assert.equal(p28.split("sql('w5_snapshot.sql')").length, 3);
  assert.ok(p28.includes("const base = exports.E13 ?? (from === 'P28' ? exports.E0 : null);"));
  const p29 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P29') {"), runnerSource.indexOf("} else if (ph.id === 'P30') {"));
  const order29 = ['data.readinessProblems = w5Readiness(data.before);', "stopIf('P29', data.readinessProblems, data);", "change('P29', 'w5', 'apply')",
    'judgeW5(data.before, data.after)', "verify('P29', 5, data);", "sql('verify_w5.sql')", 'judgeW5Verify(v, data.after?.w5_data, data.afterChecks?.w5_data)',
    "stopIf('P29', [...data.steps.apply.problems, ...(data.w5Problems ?? []), ...(data.verifyProblems ?? []), ...(data.w5VerifyProblems ?? [])"].map((x) => p29.indexOf(x));
  assert.ok(order29.every((i, k) => i > 0 && (k === 0 || i > order29[k - 1])), JSON.stringify(order29));
  assert.equal(p29.split("change('P29'").length, 2);
  assert.ok(!p29.includes("'dry'"));
  // The W5 files are used by P28/P29 only; the export P29 compares with is the one P27 took (or P0's when the run starts at W5).
  assert.equal(runnerSource.split("sql('w5_snapshot.sql')").length - 1, 5);
  assert.equal(runnerSource.split("sql('verify_w5.sql')").length - 1, 1);
  assert.ok(p27.includes("exportLabels.beforeW5 = 'E13_after_w4';") && p29.includes("exportLabels.beforeW5 ?? (from === 'P28' || from === 'P29' ? 'E0' : '')"));
  assert.ok(!p27.includes("'w5'") && !p27.includes('w5_snapshot') && !p27.includes('verify_w5') && !p27.includes('judgeW5'));
  assert.ok(!p29.includes("'w4'") && !p29.includes('w4_snapshot') && !p29.includes('verify_w4'));
  // The project films the same way: P30 runs the readiness check, then the existing checks, then its dry run, and never applies;
  // P31 checks readiness again right before the one change, judges it from outside and runs the film checks (rolled back).
  const p30 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P30') {"), runnerSource.indexOf("} else if (ph.id === 'P31') {"));
  const order30 = ['filmsReadiness(ready.values)', "stopIf('P30', data.readinessProblems, data);", "verify('P30', 5, data);", "stopIf('P30', data.verifyProblems, data);", "change('P30', 'films', 'dry')",
    "stopIf('P30', data.steps.dry.problems, data);", "stopIf('P30', isDeepStrictEqual(data.filmsAfter, data.films)", "stopIf('P30', sameAs(exports.E14b, base)"].map((x) => p30.indexOf(x));
  assert.ok(order30.every((i, k) => i > 0 && (k === 0 || i > order30[k - 1])), JSON.stringify(order30));
  assert.ok(!p30.includes("'apply'"));
  assert.equal(p30.split("sql('films_snapshot.sql')").length, 3);
  assert.ok(p30.includes("const base = exports.E14 ?? (from === 'P30' ? exports.E0 : null);"));
  const p31 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P31') {"), runnerSource.indexOf("} else if (ph.id === 'P32') {"));
  const order31 = ['data.readinessProblems = filmsReadiness(data.before);', "stopIf('P31', data.readinessProblems, data);", "change('P31', 'films', 'apply')",
    'judgeFilms(data.before, data.after)', "verify('P31', 5, data);", "sql('verify_films.sql')", 'judgeFilmsVerify(v, data.after?.f_data, data.afterChecks?.f_data)',
    "stopIf('P31', [...data.steps.apply.problems, ...(data.filmsProblems ?? []), ...(data.verifyProblems ?? []), ...(data.filmsVerifyProblems ?? [])"].map((x) => p31.indexOf(x));
  assert.ok(order31.every((i, k) => i > 0 && (k === 0 || i > order31[k - 1])), JSON.stringify(order31));
  assert.equal(p31.split("change('P31'").length, 2);
  assert.ok(!p31.includes("'dry'"));
  assert.ok(p29.includes("exportLabels.beforeFilms = 'E14_after_w5';") && p31.includes("exportLabels.beforeFilms ?? (from === 'P30' || from === 'P31' ? 'E0' : '')"));
  assert.ok(!p29.includes("'films'") && !p29.includes('films_snapshot') && !p29.includes('verify_films') && !p29.includes('judgeFilms'));
  assert.ok(!p31.includes("'w5'") && !p31.includes('w5_snapshot') && !p31.includes('verify_w5'));
  // W6 the same way: P32 runs the readiness check, then the existing checks, then its dry run, and never applies;
  // P33 checks readiness again right before the one change, judges it from outside and asks the rules (read only).
  const p32 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P32') {"), runnerSource.indexOf("} else if (ph.id === 'P33') {"));
  const order32 = ['w6Readiness(ready.values)', "stopIf('P32', data.readinessProblems, data);", "verify('P32', 5, data);", "stopIf('P32', data.verifyProblems, data);", "change('P32', 'w6', 'dry')",
    "stopIf('P32', data.steps.dry.problems, data);", "stopIf('P32', isDeepStrictEqual(data.w6After, data.w6)", "stopIf('P32', sameAs(exports.E15b, base)"].map((x) => p32.indexOf(x));
  assert.ok(order32.every((i, k) => i > 0 && (k === 0 || i > order32[k - 1])), JSON.stringify(order32));
  assert.ok(!p32.includes("'apply'"));
  assert.equal(p32.split("sql('w6_snapshot.sql')").length, 3);
  assert.ok(p32.includes("const base = exports.E15 ?? (from === 'P32' ? exports.E0 : null);"));
  const p33 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P33') {"), runnerSource.indexOf("} else if (ph.id === 'P34') {"));
  const order33 = ['data.readinessProblems = w6Readiness(data.before);', "stopIf('P33', data.readinessProblems, data);", "change('P33', 'w6', 'apply')",
    'judgeW6(data.before, data.after)', "verify('P33', 5, data);", "sql('verify_w6.sql')", 'judgeW6Verify(v, data.after?.w6_data, data.afterChecks?.w6_data)',
    "stopIf('P33', [...data.steps.apply.problems, ...(data.w6Problems ?? []), ...(data.verifyProblems ?? []), ...(data.w6VerifyProblems ?? [])"].map((x) => p33.indexOf(x));
  assert.ok(order33.every((i, k) => i > 0 && (k === 0 || i > order33[k - 1])), JSON.stringify(order33));
  assert.equal(p33.split("change('P33'").length, 2);
  assert.ok(!p33.includes("'dry'"));
  // The W6 files are used by P32/P33 only; the export P33 compares with is the one P31 took (or P0's when the run starts at W6).
  assert.equal(runnerSource.split("sql('w6_snapshot.sql')").length - 1, 5);
  assert.equal(runnerSource.split("sql('verify_w6.sql')").length - 1, 1);
  assert.ok(p31.includes("exportLabels.beforeW6 = 'E15_after_films';") && p33.includes("exportLabels.beforeW6 ?? (from === 'P32' || from === 'P33' ? 'E0' : '')"));
  assert.ok(!p31.includes("'w6'") && !p31.includes('w6_snapshot') && !p31.includes('verify_w6') && !p31.includes('judgeW6'));
  assert.ok(!p33.includes("'w5'") && !p33.includes('w5_snapshot') && !p33.includes('verify_w5') && !p33.includes("'films'") && !p33.includes('films_snapshot'));
  // The project order the same way: P34 runs the readiness check, then the existing checks, then its dry run, and never applies;
  // P35 checks readiness again right before the one change, judges it from outside and runs the order checks (rolled back).
  const p34 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P34') {"), runnerSource.indexOf("} else if (ph.id === 'P35') {"));
  const order34 = ['orderReadiness(ready.values)', "stopIf('P34', data.readinessProblems, data);", "verify('P34', 5, data);", "stopIf('P34', data.verifyProblems, data);", "change('P34', 'order', 'dry')",
    "stopIf('P34', data.steps.dry.problems, data);", "stopIf('P34', isDeepStrictEqual(data.orderAfter, data.order)", "stopIf('P34', sameAs(exports.E16b, base)"].map((x) => p34.indexOf(x));
  assert.ok(order34.every((i, k) => i > 0 && (k === 0 || i > order34[k - 1])), JSON.stringify(order34));
  assert.ok(!p34.includes("'apply'"));
  assert.equal(p34.split("sql('order_snapshot.sql')").length, 3);
  assert.ok(p34.includes("const base = exports.E16 ?? (from === 'P34' ? exports.E0 : null);"));
  const p35 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P35') {"), runnerSource.indexOf("} else if (ph.id === 'P36') {"));
  const order35 = ['data.readinessProblems = orderReadiness(data.before);', "stopIf('P35', data.readinessProblems, data);", "change('P35', 'order', 'apply')",
    'judgeOrder(data.before, data.after)', "verify('P35', 5, data);", "sql('verify_order.sql')", 'judgeOrderVerify(v, data.after?.o_data, data.afterChecks?.o_data)',
    "stopIf('P35', [...data.steps.apply.problems, ...(data.orderProblems ?? []), ...(data.verifyProblems ?? []), ...(data.orderVerifyProblems ?? [])"].map((x) => p35.indexOf(x));
  assert.ok(order35.every((i, k) => i > 0 && (k === 0 || i > order35[k - 1])), JSON.stringify(order35));
  assert.equal(p35.split("change('P35'").length, 2);
  assert.ok(!p35.includes("'dry'"));
  assert.ok(p33.includes("exportLabels.beforeOrder = 'E16_after_w6';") && p35.includes("exportLabels.beforeOrder ?? (from === 'P34' || from === 'P35' ? 'E0' : '')"));
  assert.ok(!p33.includes("'order'") && !p33.includes('order_snapshot') && !p33.includes('verify_order') && !p33.includes('judgeOrder'));
  assert.ok(!p35.includes("'w6'") && !p35.includes('w6_snapshot') && !p35.includes('verify_w6') && !p35.includes("'films'") && !p35.includes('films_snapshot'));
  // W7 the same way: P36 runs the readiness check, then the existing checks, then its dry run, and never applies;
  // P37 checks readiness again right before the one change, judges it from outside and asks the rules (read only).
  const p36 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P36') {"), runnerSource.indexOf("} else if (ph.id === 'P37') {"));
  const order36 = ['w7Readiness(ready.values)', "stopIf('P36', data.readinessProblems, data);", "verify('P36', 5, data);", "stopIf('P36', data.verifyProblems, data);", "change('P36', 'w7', 'dry')",
    "stopIf('P36', data.steps.dry.problems, data);", "stopIf('P36', isDeepStrictEqual(data.w7After, data.w7)", "stopIf('P36', sameAs(exports.E17b, base)"].map((x) => p36.indexOf(x));
  assert.ok(order36.every((i, k) => i > 0 && (k === 0 || i > order36[k - 1])), JSON.stringify(order36));
  assert.ok(!p36.includes("'apply'"));
  assert.equal(p36.split("sql('w7_snapshot.sql')").length, 3);
  assert.ok(p36.includes("const base = exports.E17 ?? (from === 'P36' ? exports.E0 : null);"));
  const p37 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P37') {"), runnerSource.indexOf("} else if (ph.id === 'P38') {"));
  const order37 = ['data.readinessProblems = w7Readiness(data.before);', "stopIf('P37', data.readinessProblems, data);", "change('P37', 'w7', 'apply')",
    'judgeW7(data.before, data.after)', "verify('P37', 5, data);", "sql('verify_w7.sql')", 'judgeW7Verify(v, data.after?.w7_data, data.afterChecks?.w7_data)',
    "stopIf('P37', [...data.steps.apply.problems, ...(data.w7Problems ?? []), ...(data.verifyProblems ?? []), ...(data.w7VerifyProblems ?? [])"].map((x) => p37.indexOf(x));
  assert.ok(order37.every((i, k) => i > 0 && (k === 0 || i > order37[k - 1])), JSON.stringify(order37));
  assert.equal(p37.split("change('P37'").length, 2);
  assert.ok(!p37.includes("'dry'"));
  // The W7 files are used by P36/P37 only; the export P37 compares with is the one P35 took (or P0's when the run starts at W7).
  assert.equal(runnerSource.split("sql('w7_snapshot.sql')").length - 1, 5);
  assert.equal(runnerSource.split("sql('verify_w7.sql')").length - 1, 1);
  assert.ok(p35.includes("exportLabels.beforeW7 = 'E17_after_order';") && p37.includes("exportLabels.beforeW7 ?? (from === 'P36' || from === 'P37' ? 'E0' : '')"));
  assert.ok(!p35.includes("'w7'") && !p35.includes('w7_snapshot') && !p35.includes('verify_w7') && !p35.includes('judgeW7'));
  assert.ok(!p37.includes("'order'") && !p37.includes('order_snapshot') && !p37.includes('verify_order') && !p37.includes("'w6'") && !p37.includes('w6_snapshot') && !p37.includes('verify_w6'));
  // The Build Journey with two stages or the pair alone the same way: P38 runs the readiness check, then the existing checks, then its
  // dry run, and never applies; P39 checks readiness again right before the one change, judges it from outside and runs its checks.
  const p38 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P38') {"), runnerSource.indexOf("} else if (ph.id === 'P39') {"));
  const order38 = ['journeyTwoReadiness(ready.values)', "stopIf('P38', data.readinessProblems, data);", "verify('P38', 5, data);", "stopIf('P38', data.verifyProblems, data);", "change('P38', 'journeyTwo', 'dry')",
    "stopIf('P38', data.steps.dry.problems, data);", "stopIf('P38', isDeepStrictEqual(data.journeyTwoAfter, data.journeyTwo)", "stopIf('P38', sameAs(exports.E18b, base)"].map((x) => p38.indexOf(x));
  assert.ok(order38.every((i, k) => i > 0 && (k === 0 || i > order38[k - 1])), JSON.stringify(order38));
  assert.ok(!p38.includes("'apply'"));
  assert.equal(p38.split("sql('journey_two_snapshot.sql')").length, 3);
  assert.ok(p38.includes("const base = exports.E18 ?? (from === 'P38' ? exports.E0 : null);"));
  const p39 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P39') {"), runnerSource.indexOf("} else if (ph.id === 'P40') {"));
  const order39 = ['data.readinessProblems = journeyTwoReadiness(data.before);', "stopIf('P39', data.readinessProblems, data);", "change('P39', 'journeyTwo', 'apply')",
    'judgeJourneyTwo(data.before, data.after)', "verify('P39', 5, data);", "sql('verify_journey_two.sql')", 'judgeJourneyTwoVerify(v, data.after?.jt_data, data.afterChecks?.jt_data)',
    "stopIf('P39', [...data.steps.apply.problems, ...(data.journeyTwoProblems ?? []), ...(data.verifyProblems ?? []), ...(data.journeyTwoVerifyProblems ?? [])"].map((x) => p39.indexOf(x));
  assert.ok(order39.every((i, k) => i > 0 && (k === 0 || i > order39[k - 1])), JSON.stringify(order39));
  assert.equal(p39.split("change('P39'").length, 2);
  assert.ok(!p39.includes("'dry'"));
  // Its files are used by P38/P39 only; the export P39 compares with is the one P37 took (or P0's when the run starts here).
  assert.equal(runnerSource.split("sql('journey_two_snapshot.sql')").length - 1, 5);
  assert.equal(runnerSource.split("sql('verify_journey_two.sql')").length - 1, 1);
  assert.ok(p37.includes("exportLabels.beforeJourneyTwo = 'E18_after_w7';") && p39.includes("exportLabels.beforeJourneyTwo ?? (from === 'P38' || from === 'P39' ? 'E0' : '')"));
  assert.ok(!p37.includes("'journeyTwo'") && !p37.includes('journey_two_snapshot') && !p37.includes('verify_journey_two') && !p37.includes('judgeJourneyTwo'));
  assert.ok(!p39.includes("'w7'") && !p39.includes('w7_snapshot') && !p39.includes('verify_w7') && !p39.includes("'journeyNotes'") && !p39.includes('journey_notes_snapshot') && !p39.includes("'films'"));
  // W8 the same way: P40 runs the readiness check, then the existing checks, then its dry run, and never applies;
  // P41 checks readiness again right before the one change, judges it from outside and asks the rules (read only).
  const p40 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P40') {"), runnerSource.indexOf("} else if (ph.id === 'P41') {"));
  const order40 = ['w8Readiness(ready.values)', "stopIf('P40', data.readinessProblems, data);", "verify('P40', 5, data);", "stopIf('P40', data.verifyProblems, data);", "change('P40', 'w8', 'dry')",
    "stopIf('P40', data.steps.dry.problems, data);", "stopIf('P40', isDeepStrictEqual(data.w8After, data.w8)", "stopIf('P40', sameAs(exports.E19b, base)"].map((x) => p40.indexOf(x));
  assert.ok(order40.every((i, k) => i > 0 && (k === 0 || i > order40[k - 1])), JSON.stringify(order40));
  assert.ok(!p40.includes("'apply'"));
  assert.equal(p40.split("sql('w8_snapshot.sql')").length, 3);
  assert.ok(p40.includes("const base = exports.E19 ?? (from === 'P40' ? exports.E0 : null);"));
  const p41 = runnerSource.slice(runnerSource.indexOf("} else if (ph.id === 'P41') {"), runnerSource.indexOf('phaseResult(ph.id, data);'));
  const order41 = ['data.readinessProblems = w8Readiness(data.before);', "stopIf('P41', data.readinessProblems, data);", "change('P41', 'w8', 'apply')",
    'judgeW8(data.before, data.after)', "verify('P41', 5, data);", "sql('verify_w8.sql')", 'judgeW8Verify(v, data.after?.w8_data, data.afterChecks?.w8_data)',
    "stopIf('P41', [...data.steps.apply.problems, ...(data.w8Problems ?? []), ...(data.verifyProblems ?? []), ...(data.w8VerifyProblems ?? [])"].map((x) => p41.indexOf(x));
  assert.ok(order41.every((i, k) => i > 0 && (k === 0 || i > order41[k - 1])), JSON.stringify(order41));
  assert.equal(p41.split("change('P41'").length, 2);
  assert.ok(!p41.includes("'dry'"));
  // The W8 files are used by P40/P41 only; the export P41 compares with is the one P39 took (or P0's when the run starts at W8).
  assert.equal(runnerSource.split("sql('w8_snapshot.sql')").length - 1, 5);
  assert.equal(runnerSource.split("sql('verify_w8.sql')").length - 1, 1);
  assert.equal(runnerSource.split("'w8', '").length - 1, 2);
  assert.ok(p39.includes("exportLabels.beforeW8 = 'E19_after_journey_two';") && p41.includes("exportLabels.beforeW8 ?? (from === 'P40' || from === 'P41' ? 'E0' : '')"));
  assert.ok(!p39.includes("'w8'") && !p39.includes('w8_snapshot') && !p39.includes('verify_w8') && !p39.includes('judgeW8'));
  assert.ok(!p41.includes("'journeyTwo'") && !p41.includes('journey_two_snapshot') && !p41.includes('verify_journey_two') && !p41.includes("'w7'") && !p41.includes('w7_snapshot') && !p41.includes('verify_w7'));
  const dir = path.join(REPO, 'tools', 'shared-db', 'sql');
  for (const f of ['preflight.sql', 'state.sql', 'after_w1.sql', 'after_w2.sql', 'projects_snapshot.sql', 'portfolio_snapshot.sql', 'w3_snapshot.sql', 'customers_snapshot.sql', 'activity_snapshot.sql', 'm2_snapshot.sql', 'journey_snapshot.sql', 'journey_notes_snapshot.sql', 'w4_snapshot.sql', 'verify_w4.sql', 'w5_snapshot.sql', 'verify_w5.sql', 'films_snapshot.sql', 'w6_snapshot.sql', 'verify_w6.sql', 'order_snapshot.sql', 'w7_snapshot.sql', 'verify_w7.sql', 'journey_two_snapshot.sql', 'w8_snapshot.sql', 'verify_w8.sql']) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    const code = s.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
    assert.match(code, /^BEGIN READ ONLY;$/m, f);
    assert.match(code.trim(), /ROLLBACK;$/, f);
    assert.ok(!/\b(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER|CREATE|GRANT|REVOKE|COMMIT)\b/i.test(code.replace(/'[^']*'/g, "''")), f);
  }
  const v = fs.readFileSync(path.join(dir, 'verify.sql'), 'utf8');
  const vcode = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.match(vcode, /^BEGIN;$/m);
  assert.match(vcode.trim(), /ROLLBACK;$/);
  assert.ok(!/\bCOMMIT\b/i.test(vcode));
  assert.ok(!/\b(TRUNCATE|DROP|ALTER|GRANT|REVOKE|DELETE)\b/i.test(vcode.replace(/'[^']*'/g, "''")));
  // The checks of Projects and of its website side: one transaction that
  // is always rolled back; they work only on rows they make themselves.
  for (const f of ['verify_projects.sql', 'verify_portfolio.sql', 'verify_customers.sql', 'verify_activity.sql', 'verify_journey.sql', 'verify_journey_notes.sql', 'verify_films.sql', 'verify_order.sql', 'verify_journey_two.sql']) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    const code = text.split('\n').filter((l) => !/^\s*--/.test(l)).map((l) => l.replace(/\s+-- EXPECTED error.*$/, '')).join('\n');
    assert.match(code, /^BEGIN;$/m, f);
    assert.match(code.trim(), /ROLLBACK;$/, f);
    assert.equal(code.match(/^(BEGIN|ROLLBACK|COMMIT)\b.*$/gm).join(), 'BEGIN;,ROLLBACK;', f);
    assert.ok(!/\b(TRUNCATE|DROP|ALTER|GRANT|REVOKE|COMMIT)\b/i.test(code.replace(/'[^']*'/g, "''")), f);
    // Every change names its own rows: no UPDATE or DELETE without a WHERE.
    for (const statement of code.split(';')) if (/\b(UPDATE|DELETE FROM)\b/.test(statement.replace(/'[^']*'/g, "''"))) assert.match(statement, /\bWHERE\b/, `${f}: ${statement.trim().slice(0, 80)}`);
  }
});

test('verify.sql levels: inquiries always; staff checks from level 2; website checks from level 3 (level 4 = after W2, same statements); everything without a level', () => {
  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify.sql'), 'utf8').replace(/\r\n/g, '\n');
  const code = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  // Default: everything; the flags come from the level; the level is reported.
  assert.match(code, /\\if :\{\?verify_level\}\n\\else\n {2}\\set verify_level 3\n\\endif\n/);
  assert.match(code, /SELECT :verify_level >= 2 AS verify_staff_checks, :verify_level >= 3 AS verify_w1_checks \\gset\nBEGIN;\n/);
  assert.match(code, /SELECT 'verify_level', jsonb_build_object\('level', :verify_level\);/);
  // Which lines are inside which \if block.
  const inside = { always: [], staff: [], w1: [] };
  let where = 'always';
  let seenBegin = false;
  for (const line of code.split('\n')) {
    if (line === 'BEGIN;') { seenBegin = true; continue; }
    if (!seenBegin) continue;
    if (line === '\\if :verify_staff_checks') { assert.equal(where, 'always'); where = 'staff'; continue; }
    if (line === '\\if :verify_w1_checks') { assert.equal(where, 'always'); where = 'w1'; continue; }
    if (line === '\\endif') { assert.notEqual(where, 'always'); where = 'always'; continue; }
    assert.ok(!/^\\(if|else|elif)/.test(line), line);
    inside[where].push(line);
  }
  assert.equal(where, 'always');
  const text = (k) => inside[k].join('\n');
  assert.match(text('always'), /'verify_submit_first'/);
  assert.match(text('always'), /'verify_submit_again'/);
  assert.match(text('always'), /'verify_submit_rows'/);
  assert.match(text('always'), /SET LOCAL ROLE anon;\nSELECT 'verify_anon_submit'/);
  assert.match(text('always').trim(), /ROLLBACK;$/);
  assert.ok(!/admin_update_staff_profile|website_/.test(text('always')));
  assert.match(text('staff'), /^SAVEPOINT verify_staff;\n/);
  assert.match(text('staff'), /ROLLBACK TO SAVEPOINT verify_staff;\nSELECT 'verify_staff_restored'/);
  assert.ok(!/website_/.test(text('staff')));
  assert.match(text('w1'), /public\.website_get_published\(\)/);
  assert.match(text('w1'), /public\.website_admin_list_documents\(/);
  assert.match(text('w1'), /SET LOCAL ROLE anon;\nSELECT 'verify_anon_published'/);
  // Every role change is undone before the next section.
  for (const k of ['always', 'staff', 'w1']) assert.equal(text(k).split('SET LOCAL ROLE ').length - 1, text(k).split('RESET ROLE;').length - 1, k);
});

test('verify levels: the runner hands the level to psql as a variable; other read-only files get none', () => {
  const calls = [];
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-shared-test-'));
  try {
    const spawn = (cmd, args) => { calls.push(args); return { status: 0, stdout: Buffer.from(''), stderr: Buffer.alloc(0) }; };
    const run = makeRunner({ conn: { host: 'h', port: 5432, user: 'u', database: 'postgres', sslmode: 'require', password: 'pw' }, out, spawn, log: () => {} });
    const file = path.join(REPO, 'tools', 'shared-db', 'sql', 'verify.sql');
    run.readOnly('a', file, { verify_level: 2 });
    run.readOnly('b', file);
    const tail = (args) => args.slice(args.indexOf('ghcr.io/supabase/postgres:17.11.0.006') + 1);
    assert.deepEqual(tail(calls[0]), ['-X', '-q', '-A', '-t', '-F', '|', '-v', 'verify_level=2']);
    assert.deepEqual(tail(calls[1]), ['-X', '-q', '-A', '-t', '-F', '|']);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('judging the functional checks: exact results per level; anything missing, extra or kept is a problem', () => {
  const f1 = { rows: 3, sha256: 'a'.repeat(64) };
  const before = { staff_f1: f1, usage_inquiries: { self_test_rows: 0 }, staff: { active_admins: 2, active_staff: 1, inactive: 0 } };
  const after = () => structuredClone(before);
  const submit = { verify_submit_first: { result: 'created', has_id: true }, verify_submit_again: { result: 'duplicate', has_id: true },
    verify_submit_rows: { inquiries: 1, jobs: 1, job_status: 'pending', reservations: 1 } };
  const staffNotices = (n) => [`VERIFY active administrators: ${n}`, 'VERIFY staff update allowed (role kept): 1 row(s)',
    `VERIFY demotions allowed while another administrator remained: ${n - 1}`,
    `VERIFY BW001 result (demote): ${VERIFY_BW001}`, `VERIFY BW001 result (deactivate): ${VERIFY_BW001}`];
  const good = (level) => {
    const values = { verify_level: { level }, ...structuredClone(submit) };
    if (level >= 2) values.verify_staff_restored = { active_admins: 2, active_staff: 1, inactive: 0 };
    if (level >= 3) { values.verify_w1_published = { contact: { email: 'x' }, footer: { company_name: 'y' } }; values.verify_w1_documents = { type: 'array', size: 2 }; }
    if (level >= 4) { Object.assign(values.verify_w1_published, JSON.parse(JSON.stringify(builtInPageContent))); values.verify_w1_documents.size = 9; }
    return { status: 0, values, notices: level >= 2 ? staffNotices(2) : [],
      errors: level >= 3 ? [VERIFY_DENIED.submit, VERIFY_DENIED.published] : [VERIFY_DENIED.submit] };
  };
  for (const level of [1, 2, 3, 4]) assert.deepEqual(judgeVerify(level, good(level), before, after()), [], `level ${level}`);
  // Level 5 (after W3, a website in real use): the nine documents must be
  // there; what their editors published is not compared with the seed.
  const inUse = good(4);
  inUse.values.verify_level = { level: 5 };
  inUse.values.verify_w1_published.home = { ...inUse.values.verify_w1_published.home, hero_title: 'Edited by the company' };
  inUse.values.verify_w1_published.about = { ...inUse.values.verify_w1_published.about, core_values: [] };
  assert.deepEqual(judgeVerify(5, inUse, before, after()), []);
  assert.match(judgeVerify(4, { ...inUse, values: { ...inUse.values, verify_level: { level: 4 } } }, before, after()).join(), /home is not the website's built-in text/);
  const gone = structuredClone(inUse);
  delete gone.values.verify_w1_published.photos;
  assert.match(judgeVerify(5, gone, before, after()).join(), /documents .*expected the 9 documents.*no photos content/);
  // Other NOTICEs (not ours) are ignored; one administrator is fine too.
  const one = good(2);
  one.notices = ['some other notice', ...staffNotices(1)];
  one.values.verify_staff_restored = { active_admins: 1, active_staff: 2, inactive: 0 };
  assert.deepEqual(judgeVerify(2, one, before, { ...after(), staff: { active_admins: 1, active_staff: 2, inactive: 0 } }), []);

  const bad = (level, change, match, b = before, a = after()) => {
    const v = good(level);
    change(v, a);
    const problems = judgeVerify(level, v, b, a);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad(1, (v) => { v.status = 3; }, /psql exit 3/);
  bad(1, (v) => { v.values.verify_level.level = 3; }, /ran at level 3, expected 1/);
  bad(1, (v) => { delete v.values.verify_level; }, /level unknown/);
  bad(1, (v) => { v.values.verify_submit_first.result = 'duplicate'; }, /verify_submit_first/);
  bad(1, (v) => { delete v.values.verify_submit_again; }, /verify_submit_again: null/);
  bad(1, (v) => { v.values.verify_submit_rows.jobs = 2; }, /verify_submit_rows/);
  bad(1, (v) => { v.values.verify_submit_rows.extra = 1; }, /verify_submit_rows/);
  bad(1, (v) => { v.errors = []; }, /expected exactly once: permission denied for function submit_public_inquiry_idempotent/);
  bad(1, (v) => { v.errors.push(VERIFY_DENIED.submit); }, /expected exactly once/);
  bad(1, (v) => { v.errors.push('relation "x" does not exist'); }, /unexpected error: relation/);
  bad(1, (v) => { v.values.verify_anon_submit = { result: 'created' }; }, /anon was allowed/);
  bad(1, (v) => { v.notices = staffNotices(2); }, /staff checks ran at level 1/);
  bad(1, (v) => { v.values.verify_staff_restored = {}; }, /verify_staff_restored present at level 1/);
  bad(1, (v) => { v.values.verify_w1_published = {}; }, /verify_w1_published present at level 1/);
  bad(1, (v, a) => { a.staff_f1.sha256 = 'b'.repeat(64); }, /fingerprint differs/);
  bad(1, (v, a) => { a.usage_inquiries.self_test_rows = 1; }, /test inquiries/);
  bad(1, () => {}, /fingerprint differs/, {});
  bad(2, (v) => { v.notices = []; }, /not exercised/);
  bad(2, (v) => { v.notices = ['VERIFY BW001 not exercised: no active administrator']; }, /not exercised/);
  bad(2, (v) => { v.notices[3] = 'VERIFY BW001 FAILED (demote): the last active administrator could be demoted (rolled back)'; }, /NOTICE missing: VERIFY BW001 result \(demote\)/);
  bad(2, (v) => { v.notices[3] = 'VERIFY BW001 FAILED (demote): the last active administrator could be demoted (rolled back)'; }, /unexpected NOTICE: VERIFY BW001 FAILED/);
  bad(2, (v) => { v.notices[4] = 'VERIFY BW001 result (deactivate): 42501 permission denied'; }, /NOTICE missing: VERIFY BW001 result \(deactivate\)/);
  bad(2, (v) => { v.notices[1] = 'VERIFY staff update allowed (role kept): 0 row(s)'; }, /NOTICE missing: VERIFY staff update allowed/);
  bad(2, (v) => { v.notices[2] = 'VERIFY demotions allowed while another administrator remained: 0'; }, /NOTICE missing: VERIFY demotions allowed/);
  bad(2, (v) => { v.values.verify_staff_restored.active_admins = 1; }, /verify_staff_restored/);
  bad(2, (v, a) => { a.staff.active_admins = 1; }, /active administrators afterwards: 1, during the check: 2/);
  bad(2, (v) => { v.errors.push(VERIFY_DENIED.published); }, /unexpected error: permission denied for function website_get_published/);
  bad(2, (v) => { v.values.verify_w1_documents = { type: 'array', size: 2 }; }, /verify_w1_documents present at level 2/);
  bad(3, (v) => { delete v.values.verify_w1_published.footer; }, /no contact and footer content/);
  bad(3, (v) => { v.values.verify_w1_published = null; }, /no contact and footer content/);
  bad(3, (v) => { v.values.verify_w1_documents.size = 0; }, /verify_w1_documents/);
  bad(3, (v) => { v.errors = [VERIFY_DENIED.submit]; }, /expected exactly once: permission denied for function website_get_published/);
  bad(3, (v) => { v.values.verify_anon_published = {}; }, /verify_anon_published: anon was allowed/);
  // Level 4 (after W2): nine documents; the page documents carry the
  // website's built-in text, whatever order the database returns keys in.
  bad(3, (v) => { v.values.verify_w1_documents.size = 9; }, /verify_w1_documents/);
  bad(4, (v) => { v.values.verify_w1_documents.size = 2; }, /verify_w1_documents/);
  bad(4, (v) => { delete v.values.verify_w1_published.reviews; }, /expected the 9 documents/);
  bad(4, (v) => { delete v.values.verify_w1_published.reviews; }, /reviews is not the website's built-in text/);
  bad(4, (v) => { v.values.verify_w1_published.extra = {}; }, /expected the 9 documents/);
  bad(4, (v) => { v.values.verify_w1_published.home.hero_title += '.'; }, /home is not the website's built-in text/);
  bad(4, (v) => { v.values.verify_w1_published.reviews.reviews.pop(); }, /reviews is not the website's built-in text/);
  bad(4, (v) => { delete v.values.verify_w1_published.contact; }, /no contact and footer content/);
  bad(4, (v) => { v.errors = [VERIFY_DENIED.submit]; }, /expected exactly once: permission denied for function website_get_published/);
  const reordered = good(4);
  reordered.values.verify_w1_published.home = Object.fromEntries(Object.entries(reordered.values.verify_w1_published.home).reverse());
  assert.deepEqual(judgeVerify(4, reordered, before, after()), []);
});

test('judging W2 from outside: only the listed functions change, one is added, documents seeded, everything else as before', () => {
  assert.equal(W2_HELPER, 'braunwork_private.website_validate_fields(jsonb, jsonb)');
  assert.equal(W2_REPLACED.length, 9);
  assert.ok(W2_REPLACED.includes('public.website_get_published()') && W2_REPLACED.includes('braunwork_private.website_validate_content(text, jsonb)'));
  assert.deepEqual([...W2_ALL_KEYS], ['contact', 'footer', 'home', 'about', 'services', 'materials', 'process', 'reviews', 'photos']);
  const fn = (owner, md5) => ({ owner, acl: `{${owner}=X/${owner}}`, md5 });
  const other = 'public.website_get_version(uuid, uuid)';
  const w1 = { V1: [{ role: 'a' }], V2: [{ role: 'a' }], V5: { bypassrls: true }, w1_execute: { x: { anon: false } }, migration_a_execute: { y: { anon: false } },
    private_schema_access: { anon_usage: false }, w1_tables_rls: [{ table: 't', rls: true }] };
  const seeded = (k) => ({ doc_key: k, draft_revision: 0, published_generation: 0, draft_is_published: true, versions: 1 });
  const noCreate = { braunwork_website_editor: false, braunwork_website_publisher: false, braunwork_website_access_admin: false };
  const pre = () => ({ w1: structuredClone(w1), w2: {
    w2_documents: [{ ...seeded('contact'), draft_revision: 3, versions: 4, draft_is_published: false }, seeded('footer')],
    w2_functions: Object.fromEntries([...W2_REPLACED.map((s) => [s, fn('o', 'old')]), [other, fn('o', 'same')]]),
    w2_helper: { exists: false, owner: null, security_definer: null, editor: null, publisher: null, access_admin: null, service_role: null, anon: null, authenticated: null },
    w2_schema_create: { ...noCreate }, w2_triggers: { 'public.staff_profiles:A': 5 },
    w2_doc_lists: { a: 2, b: 2, c: 2, d: 2, e: 2, fields: 1 } } });
  const post = () => {
    const p = pre();
    p.w2.w2_documents.push(...W2_ALL_KEYS.slice(2).map(seeded));
    for (const s of W2_REPLACED) p.w2.w2_functions[s].md5 = 'new';
    p.w2.w2_functions[W2_HELPER] = fn('postgres', 'helper');
    p.w2.w2_helper = { exists: true, owner: 'postgres', security_definer: false, editor: true, publisher: false, access_admin: false, service_role: false, anon: false, authenticated: false };
    p.w2.w2_doc_lists = { a: 9, b: 9, c: 9, d: 9, e: 9, fields: 9 };
    return p;
  };
  assert.deepEqual(judgeW2(pre(), post()), []);
  const bad = (change, match) => {
    const a = pre();
    const b = post();
    change(b, a);
    const problems = judgeW2(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.w1.V1.push({ role: 'new member' }); }, /V1 differs/);
  bad((b) => { delete b.w1.w1_execute; }, /w1_execute differs/);
  bad((b) => { b.w1.w1_tables_rls[0].rls = false; }, /w1_tables_rls differs/);
  bad((b) => { b.w2.w2_triggers['public.staff_profiles:A'] = 4; }, /w2_triggers differs/);
  bad((b) => { b.w2.w2_schema_create.braunwork_website_editor = true; }, /w2_schema_create differs/);
  bad((b, a) => { b.w2.w2_schema_create.braunwork_website_editor = true; a.w2.w2_schema_create.braunwork_website_editor = true; }, /may still create objects/);
  bad((b) => { b.w2.w2_functions['public.extra()'] = fn('o', 'x'); }, /functions added: .*public\.extra\(\)/);
  bad((b) => { delete b.w2.w2_functions[W2_HELPER]; }, /functions added: none/);
  bad((b) => { delete b.w2.w2_functions[other]; }, /function missing afterwards/);
  bad((b) => { b.w2.w2_functions[other].md5 = 'changed'; }, /function text changed unexpectedly/);
  bad((b) => { b.w2.w2_functions[W2_REPLACED[0]].md5 = 'old'; }, /function text not replaced/);
  bad((b) => { b.w2.w2_functions[W2_REPLACED[0]].owner = 'postgres'; }, /owner or grants changed/);
  bad((b) => { b.w2.w2_functions[W2_REPLACED[1]].acl = '{=X/o}'; }, /owner or grants changed/);
  bad((b, a) => { delete a.w2.w2_functions[W2_REPLACED[2]]; }, /was not there before/);
  bad((b) => { b.w2.w2_functions = null; }, /function list could not be read/);
  bad((b) => { b.w2.w2_helper.service_role = true; }, /helper function is not as designed/);
  bad((b) => { b.w2.w2_helper.security_definer = true; }, /helper function is not as designed/);
  bad((b, a) => { a.w2.w2_helper.exists = true; }, /existed before W2/);
  bad((b) => { b.w2.w2_documents[0].draft_revision = 4; }, /the contact document changed/);
  bad((b) => { b.w2.w2_documents.pop(); }, /documents after W2/);
  bad((b) => { b.w2.w2_documents.at(-1).versions = 2; }, /photos document is not as seeded/);
  bad((b, a) => { a.w2.w2_documents.pop(); }, /documents before W2: contact/);
  bad((b) => { b.w2.w2_documents = undefined; }, /document list could not be read/);
  bad((b) => { b.w2.w2_doc_lists.fields = 7; }, /document lists after W2/);
  bad((b, a) => { a.w2.w2_doc_lists.fields = 2; }, /document lists before W2/);
  assert.ok(judgeW2(undefined, undefined).length > 5);
});

test('judging W3 from outside: the field-name rule lists the new names, two functions get the generated text, everything else as before', () => {
  const sigs = Object.keys(W3_FUNCTION_MD5);
  assert.deepEqual(sigs.sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)']);
  const other = 'public.website_publish(uuid, text, text, uuid)';
  const two = (which) => Object.fromEntries(sigs.map((s) => [s, { owner: s.startsWith('public.') ? 'braunwork_website_editor' : 'postgres', acl: '{x=X/x}', security_definer: s.startsWith('public.'), config: '{search_path=""}', md5: W3_FUNCTION_MD5[s][which] }]));
  const listed = (which) => ({ ...Object.fromEntries(sigs.map((s) => [s, { owner: 'o', acl: '{o=X/o}', md5: W3_FUNCTION_MD5[s][which] }])), [other]: { owner: 'o', acl: '{o=X/o}', md5: 'same' } });
  const rule = (on) => ({ count: 1, validated: true, ...Object.fromEntries(W3_FIELD_NAMES.map((n) => [n, on])) });
  const hash = (n) => ({ count: n, md5: String(n).repeat(32).slice(0, 32) });
  const docs = ['contact', 'footer', 'home', 'about', 'services', 'materials', 'process', 'reviews', 'photos'];
  const pre = () => ({
    w1: { V1: [1], V2: [2], V5: { bypassrls: true }, w1_execute: { a: 1 }, migration_a_execute: { b: 1 }, private_schema_access: { c: false }, w1_tables_rls: [{ t: 1 }] },
    w2: { w2_documents: docs.map((k) => ({ doc_key: k, draft_revision: 1, versions: 2 })), w2_functions: listed('w2'), w2_helper: { exists: true }, w2_schema_create: { braunwork_website_editor: false }, w2_triggers: { t: 5 }, w2_doc_lists: { a: 9 } },
    w3: { w3_fields_rule: rule(false), w3_two_functions: two('w2'), w3_other_functions: hash(40), w3_tables: hash(21), w3_memberships: hash(12), w3_schema_rights: { public: '{}', braunwork_private: '{}' },
      w3_rows: { versions: hash(30), documents: hash(9) }, w3_published: Object.fromEntries(docs.map((k) => [k, 'h'])), w3_uses: { versions: 0 },
      w3_accepts_published_about: { ok: true }, w3_accepts_published_photos: { ok: true } },
    projects: { p_tables: { projects: {} }, p_rows: { projects: 2 }, p_policies: [1], p_grants: { g: 1 }, p_public_grants: { count: 0 }, p_functions: { f: 1 }, p_public_functions: { count: 0 }, p_triggers: ['t'], p_published: [], p_staff_table: { rows: 3 }, p_auth_uid: { reads_request_claims: true } },
    portfolio: { w_tables: { project_website: {} }, w_rows: { project_website: 2 }, w_policies: [1], w_grants: { g: 1 }, w_public_grants: { count: 0 }, w_functions: { f: 1 }, w_public_functions: { count: 0 }, w_triggers: ['t'], w_realtime: [], w_auth_uid: { reads_request_claims: true } },
  });
  const post = () => {
    const p = pre();
    p.w3.w3_fields_rule = rule(true);
    p.w3.w3_two_functions = two('w3');
    p.w2.w2_functions = listed('w3');
    p.w3.w3_accepts_core_values = { ok: true };
    p.w3.w3_accepts_home_video = { ok: true };
    return p;
  };
  assert.deepEqual(w3Readiness(pre().w3), []);
  assert.deepEqual(judgeW3(pre(), post()), []);
  // Readiness: W3 already there, W2 text not exact, a later field in use.
  assert.match(w3Readiness(post().w3).join(), /already lists: core_values_label, core_values_title, core_values, home_video.*does not have its W2 text.*accepted before W3/);
  assert.match(w3Readiness({ ...pre().w3, w3_uses: { versions: 2 } }).join(), /stored versions that use a later field/);
  assert.match(w3Readiness({ ...pre().w3, w3_accepts_published_about: undefined }).join(), /do not accept what the website shows today/);
  assert.match(w3Readiness({ ...pre().w3, w3_fields_rule: { count: 0, validated: null } }).join(), /not there or not validated/);
  assert.deepEqual(w3Readiness(undefined), ['the W3 snapshot could not be read']);
  const bad = (change, match) => {
    const a = pre();
    const b = post();
    change(b, a);
    const problems = judgeW3(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.w3.w3_rows.versions.md5 = 'x'; }, /w3_rows differs/);
  bad((b) => { b.w3.w3_published.about = 'other'; }, /w3_published differs/);
  bad((b) => { b.w3.w3_other_functions.md5 = 'x'; }, /w3_other_functions differs/);
  bad((b) => { b.w3.w3_tables.md5 = 'x'; }, /w3_tables differs/);
  bad((b) => { b.w3.w3_memberships.count = 13; }, /w3_memberships differs/);
  bad((b) => { b.w3.w3_schema_rights.public = '{editor=C/postgres}'; }, /w3_schema_rights differs/);
  bad((b) => { b.w3.w3_uses.versions = 1; }, /w3_uses differs/);
  bad((b) => { b.w2.w2_schema_create.braunwork_website_editor = true; }, /w2_schema_create differs/);
  bad((b, a) => { a.w2.w2_schema_create.braunwork_website_editor = true; b.w2.w2_schema_create.braunwork_website_editor = true; }, /may still create objects/);
  bad((b) => { b.w2.w2_documents[3].versions = 3; }, /w2_documents differs/);
  bad((b) => { b.w1.V1.push(9); }, /V1 differs/);
  bad((b) => { b.projects.p_grants.g = 2; }, /p_grants differs/);
  bad((b) => { b.portfolio.w_policies.push(2); }, /w_policies differs/);
  bad((b) => { b.w3.w3_fields_rule.home_video = false; }, /does not list: home_video/);
  bad((b) => { b.w3.w3_fields_rule.validated = false; }, /not validated afterwards/);
  bad((b) => { b.w3.w3_two_functions[sigs[0]].md5 = W3_FUNCTION_MD5[sigs[0]].w2; }, /does not have the generated W3 text/);
  bad((b) => { b.w3.w3_two_functions[sigs[1]].owner = 'postgres'; }, /owner, grants or settings changed/);
  bad((b) => { b.w3.w3_two_functions[sigs[1]].acl = '{=X/x}'; }, /owner, grants or settings changed/);
  bad((b) => { b.w3.w3_two_functions[sigs[0]].config = ''; }, /owner, grants or settings changed/);
  bad((b) => { delete b.w3.w3_two_functions[sigs[0]]; }, /were not found afterwards/);
  bad((b) => { b.w2.w2_functions[other].md5 = 'changed'; }, /function text changed unexpectedly/);
  bad((b) => { b.w2.w2_functions[sigs[0]].md5 = W3_FUNCTION_MD5[sigs[0]].w2; }, /function text not replaced/);
  bad((b) => { b.w2.w2_functions['public.extra()'] = { owner: 'o', acl: '', md5: 'x' }; }, /added or removed/);
  bad((b) => { b.w2.w2_functions[other].acl = '{=X/o}'; }, /owner or grants changed/);
  bad((b) => { delete b.w3.w3_accepts_home_video; }, /w3_accepts_home_video: not accepted after W3/);
  bad((b) => { b.w3.w3_accepts_bad_core_value = { ok: true }; }, /faulty content was accepted/);
  bad((b) => { b.w3.w3_accepts_unknown_field = { ok: true }; }, /faulty content was accepted/);
  bad((b, a) => { a.w3.w3_fields_rule.core_values = true; }, /before the change: .*already lists: core_values/);
  assert.ok(judgeW3(undefined, undefined).length >= 1);
});

test('line differences between two schema exports are counted line by line', () => {
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nb\nc'), { removed: 0, added: 0 });
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nx\ny\nc'), { removed: 1, added: 2 });
  assert.deepEqual(lineDiff('a\na\nb', 'a\nb\nb'), { removed: 1, added: 1 });
  assert.deepEqual(lineDiff('', 'a'), { removed: 1, added: 1 });
});

test('first connection: a failed sign-in stops the run before any second attempt', () => {
  const ok = { status: 0, values: { identity: { current_user: 'postgres' } }, errors: [] };
  assert.equal(firstConnectionProblem(ok), null);
  const wrong = firstConnectionProblem({ status: 2, values: {}, errors: ['password authentication failed for user "postgres"'] });
  assert.match(wrong, /^could not read the database \(psql exit 2: password authentication failed for user "postgres"\)\. /);
  assert.match(wrong, /do not try again several times in a row, tell Claude Code first$/);
  for (const text of ['SASL authentication failed', 'Circuit breaker open: Too many authentication errors']) {
    assert.match(firstConnectionProblem({ status: 2, values: {}, errors: [text] }), /tell Claude Code first$/);
  }
  // Not a sign-in problem: no such advice.
  assert.equal(firstConnectionProblem({ status: 2, values: {}, errors: ['Tenant or user not found'] }),
    'could not read the database (psql exit 2: Tenant or user not found)');
  assert.equal(firstConnectionProblem({ status: null, values: {}, errors: [], timeout: 'spawnSync docker ETIMEDOUT' }),
    'could not read the database (psql exit null: no answer (spawnSync docker ETIMEDOUT))');
  assert.equal(firstConnectionProblem({ status: 2, values: {}, errors: [] }),
    'could not read the database (psql exit 2: no details; see P0_preflight.err.txt)');
  // Connected, but nothing could be read: a stop as well.
  assert.match(firstConnectionProblem({ status: 0, values: {}, errors: [] }), /^could not read the database \(psql exit 0: /);
  // In the program the stop comes before the second connection is opened.
  const src = fs.readFileSync(path.join(REPO, 'tools/shared-db/apply.mjs'), 'utf8');
  const order = ["run.readOnly('P0_preflight'", "stopIf('P0', [noConnection]", "state('P0_state')", "run.exportE('E0')"].map((t) => src.indexOf(t));
  assert.ok(order.every((at) => at > 0));
  assert.deepEqual([...order].sort((x, y) => x - y), order);
});

test('start note: stage names and fixed messages only; a failed write never stops anything', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-note-'));
  try {
    const file = path.join(dir, 'sub', 'last-start.json');
    noteStart('waiting for the password', {}, file);
    const note = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(Object.keys(note), ['at', 'pid', 'stage']);
    assert.equal(note.stage, 'waiting for the password');
    assert.equal(note.pid, process.pid);
    noteStart('not started', { message: 'no password entered. Nothing was done.' }, file);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).message, 'no password entered. Nothing was done.');
    // A path that cannot be written (a file where a folder is needed): no error.
    assert.doesNotThrow(() => noteStart('running', {}, path.join(file, 'below-a-file', 'x.json')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  // In the questions, every note is a fixed text; the only variable parts
  // are a count and the fixed reason sentence of connectionTextProblem.
  const src = fs.readFileSync(path.join(REPO, 'tools/shared-db/apply.mjs'), 'utf8');
  const ask = src.slice(src.indexOf('export async function askConnection'), src.indexOf('// ---- Phases ----'));
  const notes = ask.match(/\bnote\([^)]*\)/g);
  assert.deepEqual(notes, ["note('waiting for the connection text', refused ? { tries, refused } : {})", "note('waiting for the backup answer')",
    "note('questions answered')", "note('waiting for the password')", "note('questions answered')"]);
  assert.match(ask, /refused = connectionTextProblem\(text\);/);
  // The pasted text is cleared from the screen before anything else is shown,
  // and the reader keeps no history of answers.
  assert.match(ask, /const text = await visible\.ask\('Connection string: '\);\n\s+write\(CLEAR_SCREEN\);/);
  assert.match(src, /readline\.createInterface\(\{ input: process\.stdin, output: process\.stdout, historySize: 0 \}\)/);
  assert.equal(ask.match(/\brefused = /g).length, 2); // the initial null and that one assignment
  // Outside the questions: the results folder's name, or this program's own message.
  assert.deepEqual(src.match(/\bnoteStart\('[^']+'[^;]*\)(?=;)/g), ["noteStart('looking up the database address')",
    "noteStart('running', { folder: path.basename(out) })",
    "noteStart('not started', { message: e.message })"]);
});

// ---- Projects (phases P10 and P11) ----

test('Projects SQL: one transaction that only adds; the checks file changes nothing and names nobody', () => {
  const sqlText = bytes('projects').toString('utf8');
  const code = sqlText.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.equal(code.split('\n').filter((l) => /^BEGIN;$/.test(l)).length, 1);
  assert.equal(code.split('\n').filter((l) => /^COMMIT\b/.test(l)).length, 1);
  // Nothing existing is altered, dropped or regranted: the only ALTER
  // statements switch row-level security on for the three new tables.
  const alters = code.split('\n').filter((l) => /^\s*ALTER\b/.test(l));
  assert.deepEqual(alters.map((l) => l.replace(/ (ENABLE|FORCE) ROW LEVEL SECURITY;$/, '')).filter((l, i, all) => all.indexOf(l) === i).sort(),
    PROJECT_TABLES.map((t) => `ALTER TABLE public.${t}`).sort());
  assert.equal(alters.length, 6);
  // (Text inside quotes, such as the messages of the script's own checks, is left out.)
  assert.ok(!/\b(DROP|TRUNCATE|DELETE FROM|UPDATE public|INSERT INTO|CREATE OR REPLACE|SECURITY DEFINER|OWNER TO|CREATE ROLE)\b/.test(code.replace(/'[^']*'/g, "''")));
  assert.ok(!/staff_profiles\s+(ADD|DROP|ALTER)/.test(code));
  // Grants go to signed-in people only; everything else is revoked.
  const grants = code.split('\n').filter((l) => /^GRANT\b/.test(l) || /^\s+ON TABLE public\.\w+ TO /.test(l)).join('\n');
  assert.ok(!/TO (anon|service_role|PUBLIC|braunwork_\w+)/.test(grants));
  assert.equal([...code.matchAll(/^CREATE POLICY /gm)].length, PROJECT_POLICIES.length);
  for (const [table, name] of PROJECT_POLICIES) assert.ok(code.includes(`CREATE POLICY "${name}" ON public.${table}\n`), name);
  assert.equal([...code.matchAll(/^ {2}FOR (SELECT|INSERT|UPDATE|DELETE) TO authenticated$/gm)].length, PROJECT_POLICIES.length);
  for (const f of PROJECT_FUNCTIONS) assert.ok(code.includes(`CREATE FUNCTION braunwork_private.${f}()\nRETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''`), f);
  // The rollback: refuses while project records exist and drops only what P1 added.
  const rollback = fs.readFileSync(path.join(REPO, 'backend', 'sql', 'p1_projects_rollback.sql'), 'utf8');
  const rcode = rollback.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.match(rcode, /IF v_projects > 0 OR v_photos > 0 THEN\n\s+RAISE EXCEPTION 'P1 rollback refused/);
  assert.deepEqual([...rcode.matchAll(/^DROP (TABLE|FUNCTION) (\S+?)(\(\))?;$/gm)].map((m) => m[2]).sort(),
    [...PROJECT_TABLES.map((t) => `public.${t}`), ...PROJECT_FUNCTIONS.map((f) => `braunwork_private.${f}`)].sort());
  assert.ok(!/\b(CASCADE|TRUNCATE|DELETE FROM|staff_profiles\s+DROP)\b/.test(rcode));

  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify_projects.sql'), 'utf8').replace(/\r\n/g, '\n');
  const vcode = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.match(vcode, /^BEGIN;$/m);
  assert.match(vcode.trim(), /ROLLBACK;$/);
  assert.ok(!/\bCOMMIT\b/i.test(vcode));
  assert.ok(!/\b(TRUNCATE|DROP|ALTER|GRANT|REVOKE|CREATE)\b/i.test(vcode.replace(/'[^']*'/g, "''")));
  assert.equal(vcode.split('SET LOCAL ROLE ').length - 1, vcode.split('RESET ROLE;').length - 1);
  assert.equal([...v.matchAll(/-- EXPECTED error \d:/g)].length, 6);
  // The staff IDs stay in psql variables: every statement that handles one
  // either stores its result quietly or prints counts and yes/no only.
  for (const line of vcode.split('\n').filter((l) => l.includes('set_config('))) assert.match(line, / \\gset vp_quiet_$/, line);
  assert.ok(!/SELECT[^;]*'vp_\w+'[^;]*:'vp_(admin|staff|stranger)'/.test(vcode.replace(/WHERE id = :'vp_project'/g, '')));
  for (const key of [...vcode.matchAll(/^SELECT 'vp_(\w+)', (.*)$/gm)]) assert.match(key[2], /^jsonb_build_object\(/, key[1]);
});

test('schema exports: "only lines added" is true for pure additions and false for any change or removal', () => {
  const before = 'a\nb\nc\n';
  assert.equal(onlyAdditions(before, 'a\nx\nb\nc\ny\n'), true);
  assert.equal(onlyAdditions(before, before), true);
  assert.equal(onlyAdditions(before, 'a\nc\n'), false);
  assert.equal(onlyAdditions(before, 'a\nB\nc\n'), false);
  assert.equal(onlyAdditions(before, 'b\na\nc\n'), false);
  assert.equal(onlyAdditions('a\na\n', 'a\n'), false);
});

const projectsBefore = () => ({
  p_tables: {}, p_rows: { projects: null, project_photos: null, project_editors: null }, p_policies: [], p_grants: {}, p_public_grants: { count: 0 }, p_functions: {},
  p_public_functions: { count: 0 }, p_triggers: [], p_published: [],
  p_staff_table: { columns: 'id:uuid,role:text', triggers: 't:A', policies: 'p', grants_md5: 'g', rls: true, forced: false, rows: 2 },
  p_other_tables: { count: 16, md5: 'tables' }, p_other_functions: { count: 50, md5: 'functions' },
  p_auth_uid: { reads_request_claims: true }, p_can_act_as: { anon: true, authenticated: true, service_role: true }, p_staff_can_read_own_profile: { table_select: true },
});
const projectsAfter = () => ({
  ...projectsBefore(),
  p_tables: Object.fromEntries(PROJECT_TABLES.map((t) => [t, { owner: 'postgres', rls: true, forced: true }])),
  p_rows: { projects: 0, project_photos: 0, project_editors: 0 },
  p_policies: PROJECT_POLICIES.map(([table, name, cmd]) => ({ table, name, cmd, permissive: true, roles: ['authenticated'] })),
  p_grants: JSON.parse(JSON.stringify(PROJECT_GRANTS)),
  p_functions: Object.fromEntries(PROJECT_FUNCTIONS.map((f) => [f, { owner: 'postgres', security_definer: false, search_path_empty: true, api_roles_may_call: false }])),
  p_triggers: [...PROJECT_TRIGGERS],
});

test('Projects readiness: nothing of Projects there yet, and what its access rules rely on is in place', () => {
  assert.deepEqual(projectsReadiness(projectsBefore()), []);
  const bad = (change, match) => { const s = projectsBefore(); change(s); assert.ok(projectsReadiness(s).some((p) => match.test(p)), String(match)); };
  bad((s) => { s.p_tables.projects = { owner: 'postgres', rls: true, forced: true }; }, /a project table already exists: projects/);
  bad((s) => { s.p_functions.projects_stamp = {}; }, /a Projects function already exists/);
  bad((s) => { s.p_auth_uid.reads_request_claims = false; }, /recognise nobody/);
  bad((s) => { delete s.p_auth_uid; }, /recognise nobody/);
  bad((s) => { s.p_staff_can_read_own_profile.table_select = false; }, /cannot read their own staff profile/);
  bad((s) => { s.p_can_act_as.authenticated = false; }, /cannot act as the API roles/);
  bad((s) => { s.p_staff_table.rows = 0; }, /staff table could not be read/);
  assert.deepEqual(projectsReadiness(undefined), ['the Projects snapshot could not be read']);
  assert.deepEqual(projectsReadiness({}), ['the Projects snapshot could not be read']);
});

test('judging Projects from outside: exactly three protected, empty tables with the designed rules; everything else as before', () => {
  assert.equal(PROJECT_POLICIES.length, 9);
  assert.deepEqual(PROJECT_GRANTS['authenticated on projects'].insert_columns, [...projectFields].sort());
  assert.equal(Object.keys(PROJECT_GRANTS).length, 12);
  const w1 = { V1: [{ role: 'a' }], V2: [{ role: 'a' }], V5: { bypassrls: true }, w1_execute: { x: { anon: false } }, migration_a_execute: { y: { anon: false } },
    private_schema_access: { anon_usage: false }, w1_tables_rls: [{ table: 't', rls: true }] };
  const w2 = { w2_functions: { f: { owner: 'o', acl: '', md5: 'm' } }, w2_helper: { exists: true }, w2_schema_create: { r: false }, w2_triggers: { 'public.staff_profiles:A': 5 },
    w2_doc_lists: { a: 9 }, w2_documents: [{ doc_key: 'contact', draft_revision: 1 }] };
  const pre = () => ({ w1: structuredClone(w1), w2: structuredClone(w2), projects: projectsBefore() });
  const post = () => ({ w1: structuredClone(w1), w2: structuredClone(w2), projects: projectsAfter() });
  assert.deepEqual(judgeProjects(pre(), post()), []);
  // A website draft saved by someone in the same minute is not a problem.
  const busy = post();
  busy.w2.w2_documents[0].draft_revision = 2;
  assert.deepEqual(judgeProjects(pre(), busy), []);
  const bad = (change, match) => {
    const a = pre();
    const b = post();
    change(b, a);
    const problems = judgeProjects(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.projects.p_staff_table.columns += ',can_manage_projects:boolean'; }, /p_staff_table differs/);
  bad((b) => { b.projects.p_staff_table.grants_md5 = 'other'; }, /p_staff_table differs/);
  bad((b) => { b.projects.p_other_tables.md5 = 'changed'; }, /p_other_tables differs/);
  bad((b) => { b.projects.p_other_functions.count = 51; }, /p_other_functions differs/);
  bad((b) => { delete b.projects.p_other_functions; }, /p_other_functions differs/);
  bad((b) => { b.w1.V1.push({ role: 'new member' }); }, /V1 differs/);
  bad((b) => { b.w1.w1_tables_rls[0].rls = false; }, /w1_tables_rls differs/);
  bad((b) => { b.w2.w2_functions.f.md5 = 'x'; }, /w2_functions differs/);
  bad((b) => { b.w2.w2_triggers['public.staff_profiles:A'] = 6; }, /w2_triggers differs/);
  bad((b, a) => { a.projects.p_tables.projects = { owner: 'postgres', rls: true, forced: true }; }, /before the change: a project table already exists/);
  bad((b) => { delete b.projects.p_tables.project_editors; }, /project tables: project_photos, projects/);
  bad((b) => { b.projects.p_tables.extra = { owner: 'postgres', rls: true, forced: true }; }, /project tables: /);
  bad((b) => { b.projects.p_tables.projects.forced = false; }, /projects is not owned by postgres with row-level security enabled and forced/);
  bad((b) => { b.projects.p_tables.project_photos.rls = false; }, /project_photos is not owned/);
  bad((b) => { b.projects.p_rows.projects = 1; }, /projects is not empty/);
  bad((b) => { b.projects.p_policies.pop(); }, /policies are not the 9 designed ones/);
  bad((b) => { b.projects.p_policies[0].roles = ['anon', 'authenticated']; }, /policies are not the 9 designed ones/);
  bad((b) => { b.projects.p_policies[0].roles = ['PUBLIC']; }, /policies are not the 9 designed ones/);
  bad((b) => { b.projects.p_policies[6].cmd = '*'; }, /policies are not the 9 designed ones/);
  bad((b) => { b.projects.p_grants['anon on projects'].table = ['SELECT']; }, /grants are not as designed: anon on projects/);
  bad((b) => { b.projects.p_grants['service_role on project_photos'].select_any_column = true; }, /grants are not as designed: service_role on project_photos/);
  bad((b) => { b.projects.p_grants['authenticated on projects'].table.push('DELETE'); }, /grants are not as designed: authenticated on projects/);
  bad((b) => { b.projects.p_grants['authenticated on projects'].update_columns.push('created_by'); }, /grants are not as designed: authenticated on projects/);
  bad((b) => { b.projects.p_grants['authenticated on project_editors'].insert_columns.push('granted_by'); }, /grants are not as designed: authenticated on project_editors/);
  bad((b) => { b.projects.p_public_grants.count = 1; }, /granted to everyone/);
  bad((b) => { b.projects.p_functions.projects_stamp.security_definer = true; }, /projects_stamp is not as designed/);
  bad((b) => { b.projects.p_functions.projects_photo_limit.api_roles_may_call = true; }, /projects_photo_limit is not as designed/);
  bad((b) => { b.projects.p_functions.projects_extra = {}; }, /Projects functions: /);
  bad((b, a) => { b.projects.p_public_functions.count = 1; a.projects.p_public_functions.count = 1; }, /exists in the public schema/);
  bad((b) => { b.projects.p_triggers.pop(); }, /triggers: /);
  bad((b) => { b.projects.p_published = ['supabase_realtime:projects']; }, /Realtime/);
  assert.ok(judgeProjects(undefined, undefined).length >= 2);
});

test('judging the Projects checks: exact answers and exactly the expected refusals, with and without a staff member; nothing kept', () => {
  const E = PROJECTS_VERIFY_ERRORS;
  const rows = () => ({ projects: 0, project_photos: 0, project_editors: 0 });
  const withStaff = () => ({ status: 0, values: {
    vp_people: { admin: true, staff: true },
    vp_admin_create: { rows: 1, status: 'planning', creator_is_caller: true }, vp_admin_edit: { rows: 1, time_moved: true, editor_is_caller: true },
    vp_admin_photo: { rows: 1, adder_is_caller: true }, vp_staff_read: { photos: 1, projects: 1, access_rows_seen: 0 }, vp_staff_edit: { rows: 0 },
    vp_admin_grant: { rows: 1, giver_is_caller: true }, vp_editor_create: { rows: 1, access_rows_seen: 1, creator_is_caller: true },
    vp_stranger_read: { photos: 0, projects: 0, access_rows_seen: 0 }, vp_rows_inside: { photos: 1, editors: 1, projects: 2 } },
  errors: [E.denied, E.rlsProjects, E.rlsEditors, E.rlsProjects, E.denied, E.denied] });
  const adminOnly = () => {
    const v = withStaff();
    v.values.vp_people.staff = false;
    for (const k of ['vp_staff_read', 'vp_staff_edit', 'vp_admin_grant', 'vp_editor_create']) delete v.values[k];
    v.values.vp_rows_inside = { projects: 1, photos: 1, editors: 0 };
    v.errors = [E.denied, E.rlsProjects, E.denied, E.denied];
    return v;
  };
  assert.deepEqual(judgeProjectsVerify(withStaff(), rows()), []);
  assert.deepEqual(judgeProjectsVerify(adminOnly(), rows()), []);
  const bad = (make, change, match, after = rows()) => {
    const v = make();
    change(v, after);
    const problems = judgeProjectsVerify(v, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad(withStaff, (v) => { v.status = 3; }, /psql exit 3/);
  bad(withStaff, (v) => { v.values.vp_people.admin = false; }, /no active administrator/);
  bad(withStaff, (v) => { delete v.values.vp_people; }, /no active administrator/);
  bad(withStaff, (v) => { v.values.vp_admin_create.creator_is_caller = false; }, /vp_admin_create/);
  bad(withStaff, (v) => { delete v.values.vp_admin_create; }, /vp_admin_create/);
  bad(withStaff, (v) => { v.values.vp_admin_edit.time_moved = false; }, /vp_admin_edit/);
  bad(withStaff, (v) => { v.values.vp_admin_photo.rows = 0; }, /vp_admin_photo/);
  bad(withStaff, (v) => { v.values.vp_staff_read.projects = 0; }, /vp_staff_read/);
  bad(withStaff, (v) => { v.values.vp_staff_read.access_rows_seen = 1; }, /vp_staff_read/);
  bad(withStaff, (v) => { v.values.vp_staff_edit.rows = 1; }, /vp_staff_edit/);
  bad(withStaff, (v) => { v.values.vp_admin_grant.giver_is_caller = false; }, /vp_admin_grant/);
  bad(withStaff, (v) => { delete v.values.vp_editor_create; }, /vp_editor_create/);
  bad(withStaff, (v) => { v.values.vp_stranger_read.projects = 2; }, /vp_stranger_read/);
  bad(withStaff, (v) => { v.values.vp_rows_inside.projects = 3; }, /vp_rows_inside/);
  bad(withStaff, (v) => { v.values.vp_anon_read = { projects: 2 }; }, /vp_anon_read: the role was allowed/);
  bad(withStaff, (v) => { v.values.vp_service_read = { projects: 2 }; }, /vp_service_read: the role was allowed/);
  bad(withStaff, (v) => { v.errors.pop(); }, /refusals: /);
  bad(withStaff, (v) => { v.errors.push('relation "public.projects" does not exist'); }, /refusals: /);
  bad(withStaff, (v) => { v.errors[1] = E.denied; }, /refusals: /);
  bad(withStaff, (v) => { v.errors = []; }, /refusals: /);
  bad(withStaff, (v, after) => { after.projects = 1; }, /projects is not empty after the checks/);
  bad(withStaff, (v, after) => { delete after.project_editors; }, /project_editors is not empty after the checks/);
  bad(adminOnly, (v) => { v.values.vp_staff_edit = { rows: 0 }; }, /present although no staff member/);
  bad(adminOnly, (v) => { v.errors = withStaff().errors; }, /refusals: /);
  assert.ok(judgeProjectsVerify(undefined, undefined).length >= 2);
});

const portfolioBefore = () => ({
  w_tables: {}, w_rows: { project_website: null, project_published: null }, w_policies: [], w_grants: {}, w_public_grants: { count: 0 }, w_functions: {},
  w_public_functions: { count: 0 }, w_triggers: PROJECT_TRIGGERS.filter((t) => t.startsWith('project_photos:')), w_realtime: [],
  w_other_tables: { count: 19, md5: 'tables' }, w_other_functions: { count: 54, md5: 'functions' }, w_project_rows: { projects: 1, project_photos: 0, project_editors: 0 },
  w_projects_there: { tables: 3 }, w_auth_uid: { reads_request_claims: true }, w_can_act_as: { anon: true, authenticated: true, service_role: true },
});
const portfolioAfter = () => ({
  ...portfolioBefore(),
  w_tables: Object.fromEntries(PORTFOLIO_TABLES.map((t) => [t, { owner: 'postgres', rls: true, forced: true }])),
  w_rows: { project_website: 0, project_published: 0 },
  w_policies: PORTFOLIO_POLICIES.map(([table, name, cmd, role]) => ({ table, name, cmd, permissive: true, roles: [role] })),
  w_grants: JSON.parse(JSON.stringify(PORTFOLIO_GRANTS)),
  w_functions: Object.fromEntries(PORTFOLIO_FUNCTIONS.map((f) => [f, { owner: 'postgres', security_definer: false, search_path_empty: true, api_roles_may_call: false }])),
  w_triggers: [...PORTFOLIO_TRIGGERS],
});

test('project website side, readiness: Projects is there, nothing of the website side yet, the photo list has its two triggers', () => {
  assert.deepEqual(portfolioReadiness(portfolioBefore()), []);
  const bad = (change, match) => { const s = portfolioBefore(); change(s); assert.ok(portfolioReadiness(s).some((p) => match.test(p)), String(match)); };
  bad((s) => { s.w_projects_there.tables = 2; }, /Projects is not applied here/);
  bad((s) => { delete s.w_projects_there; }, /Projects is not applied here/);
  bad((s) => { s.w_tables.project_website = { owner: 'postgres', rls: true, forced: true }; }, /a table of the website side already exists: project_website/);
  bad((s) => { s.w_functions.project_website_stamp = {}; }, /a function of the website side already exists/);
  bad((s) => { s.w_triggers.push(PORTFOLIO_PHOTO_TRIGGER); }, /photo list does not have exactly its two Projects triggers/);
  bad((s) => { s.w_triggers.pop(); }, /photo list does not have exactly its two Projects triggers/);
  bad((s) => { s.w_auth_uid.reads_request_claims = false; }, /recognise nobody/);
  bad((s) => { s.w_can_act_as.service_role = false; }, /cannot act as the API roles/);
  assert.deepEqual(portfolioReadiness(undefined), ['the snapshot of the project website side could not be read']);
  assert.deepEqual(portfolioReadiness({}), ['the snapshot of the project website side could not be read']);
  // The state after the change is itself "not ready": a second run stops here.
  assert.ok(portfolioReadiness(portfolioAfter()).length >= 3);
});

test('judging the project website side from outside: two protected, empty tables with the designed rules, one more photo trigger; everything else as before', () => {
  assert.equal(PORTFOLIO_POLICIES.length, 8);
  assert.equal(PORTFOLIO_POLICIES.filter(([, , , role]) => role !== 'authenticated').map(([table, , cmd, role]) => `${table}:${cmd}:${role}`).join(), 'project_published:r:service_role');
  assert.equal(Object.keys(PORTFOLIO_GRANTS).length, 8);
  assert.deepEqual(PORTFOLIO_GRANTS['service_role on project_published'], { table: [], select_columns: ['content', 'published_at', 'slug'], insert_columns: [], update_columns: [] });
  for (const key of ['anon on project_website', 'anon on project_published', 'service_role on project_website', 'braunwork_function_owner on project_published']) {
    assert.deepEqual(PORTFOLIO_GRANTS[key], { table: [], select_columns: [], insert_columns: [], update_columns: [] }, key);
  }
  assert.deepEqual(PORTFOLIO_TRIGGERS, ['project_photos:project_photos_limit:O', 'project_photos:project_photos_stamp:O', 'project_photos:project_photos_website_guard:O',
    'project_published:project_published_publish:O', 'project_website:project_website_stamp:O']);
  const w1 = { V1: [{ role: 'a' }], V2: [{ role: 'a' }], V5: { bypassrls: true }, w1_execute: { x: { anon: false } }, migration_a_execute: { y: { anon: false } },
    private_schema_access: { anon_usage: false }, w1_tables_rls: [{ table: 't', rls: true }] };
  const w2 = { w2_functions: { f: { owner: 'o', acl: '', md5: 'm' } }, w2_helper: { exists: true }, w2_schema_create: { r: false }, w2_triggers: { 'public.staff_profiles:A': 5 },
    w2_doc_lists: { a: 9 }, w2_documents: [{ doc_key: 'contact', draft_revision: 1 }] };
  // Projects as it is on a database in use: one project, other tables and functions counted with the new ones afterwards.
  const projects = (after) => ({ ...projectsAfter(), p_rows: { projects: 1, project_photos: 0, project_editors: 0 },
    p_other_tables: { count: after ? 18 : 16, md5: after ? 'more' : 'tables' }, p_other_functions: { count: after ? 53 : 50, md5: after ? 'more' : 'functions' },
    p_triggers: after ? [...PROJECT_TRIGGERS, PORTFOLIO_PHOTO_TRIGGER].sort() : [...PROJECT_TRIGGERS] });
  const pre = () => ({ w1: structuredClone(w1), w2: structuredClone(w2), projects: projects(false), portfolio: portfolioBefore() });
  const post = () => ({ w1: structuredClone(w1), w2: structuredClone(w2), projects: projects(true), portfolio: portfolioAfter() });
  assert.deepEqual(judgePortfolio(pre(), post()), []);
  // Someone adding a project or a photo, or saving a website page, in the same minute is not a problem.
  const busy = post();
  busy.projects.p_rows.projects = 2;
  busy.portfolio.w_project_rows = { projects: 2, project_photos: 3, project_editors: 1 };
  busy.w2.w2_documents[0].draft_revision = 2;
  assert.deepEqual(judgePortfolio(pre(), busy), []);
  const bad = (change, match) => {
    const a = pre();
    const b = post();
    change(b, a);
    const problems = judgePortfolio(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.portfolio.w_other_tables.md5 = 'changed'; }, /w_other_tables differs/);
  bad((b) => { b.portfolio.w_other_functions.count = 55; }, /w_other_functions differs/);
  bad((b) => { delete b.portfolio.w_other_functions; }, /w_other_functions differs/);
  bad((b) => { b.projects.p_staff_table.columns += ',extra:boolean'; }, /p_staff_table differs/);
  bad((b) => { b.projects.p_grants['service_role on projects'].select_any_column = true; }, /p_grants differs/);
  bad((b) => { b.projects.p_grants['anon on project_photos'].table = ['SELECT']; }, /p_grants differs/);
  bad((b) => { b.projects.p_policies.pop(); }, /p_policies differs/);
  bad((b) => { b.projects.p_tables.projects.forced = false; }, /p_tables differs/);
  bad((b) => { b.projects.p_functions.projects_stamp.security_definer = true; }, /p_functions differs/);
  bad((b) => { b.projects.p_triggers.pop(); }, /Projects triggers are not the four of Projects plus the photo guard/);
  bad((b) => { b.projects.p_triggers = [...PROJECT_TRIGGERS]; }, /Projects triggers are not/);
  bad((b) => { b.w1.w1_tables_rls[0].rls = false; }, /w1_tables_rls differs/);
  bad((b) => { b.w2.w2_functions.f.md5 = 'x'; }, /w2_functions differs/);
  bad((b, a) => { a.portfolio.w_tables.project_published = { owner: 'postgres', rls: true, forced: true }; }, /before the change: a table of the website side already exists/);
  bad((b) => { delete b.portfolio.w_tables.project_published; }, /tables of the website side: project_website/);
  bad((b) => { b.portfolio.w_tables.extra = { owner: 'postgres', rls: true, forced: true }; }, /tables of the website side: /);
  bad((b) => { b.portfolio.w_tables.project_published.forced = false; }, /project_published is not owned by postgres with row-level security enabled and forced/);
  bad((b) => { b.portfolio.w_tables.project_website.owner = 'supabase_admin'; }, /project_website is not owned/);
  bad((b) => { b.portfolio.w_rows.project_published = 1; }, /project_published is not empty/);
  bad((b) => { b.portfolio.w_policies.pop(); }, /policies are not the 8 designed ones/);
  bad((b) => { b.portfolio.w_policies[4].roles = ['anon']; }, /policies are not the 8 designed ones/);
  bad((b) => { b.portfolio.w_policies[4].roles = ['PUBLIC']; }, /policies are not the 8 designed ones/);
  bad((b) => { b.portfolio.w_policies[0].roles = ['anon', 'authenticated']; }, /policies are not the 8 designed ones/);
  bad((b) => { b.portfolio.w_policies[1].cmd = '*'; }, /policies are not the 8 designed ones/);
  bad((b) => { b.portfolio.w_grants['anon on project_published'].select_columns = ['slug']; }, /grants are not as designed: anon on project_published/);
  bad((b) => { b.portfolio.w_grants['anon on project_published'].table = ['SELECT']; }, /grants are not as designed: anon on project_published/);
  bad((b) => { b.portfolio.w_grants['service_role on project_published'].select_columns.push('project_id'); }, /grants are not as designed: service_role on project_published/);
  bad((b) => { b.portfolio.w_grants['service_role on project_published'].table = ['DELETE']; }, /grants are not as designed: service_role on project_published/);
  bad((b) => { b.portfolio.w_grants['service_role on project_website'].select_columns = ['content']; }, /grants are not as designed: service_role on project_website/);
  bad((b) => { b.portfolio.w_grants['authenticated on project_website'].table.push('DELETE'); }, /grants are not as designed: authenticated on project_website/);
  bad((b) => { b.portfolio.w_grants['authenticated on project_website'].update_columns.push('updated_by'); }, /grants are not as designed: authenticated on project_website/);
  bad((b) => { b.portfolio.w_grants['authenticated on project_published'].update_columns.push('slug'); }, /grants are not as designed: authenticated on project_published/);
  bad((b) => { b.portfolio.w_grants['authenticated on project_published'].insert_columns.push('published_by'); }, /grants are not as designed: authenticated on project_published/);
  bad((b) => { b.portfolio.w_public_grants.count = 1; }, /granted to everyone/);
  bad((b) => { b.portfolio.w_functions.project_website_publish.security_definer = true; }, /project_website_publish is not as designed/);
  bad((b) => { b.portfolio.w_functions.project_website_stamp.api_roles_may_call = true; }, /project_website_stamp is not as designed/);
  bad((b) => { b.portfolio.w_functions.project_website_extra = {}; }, /functions of the website side: /);
  bad((b, a) => { b.portfolio.w_public_functions.count = 1; a.portfolio.w_public_functions.count = 1; }, /exists in the public schema/);
  bad((b) => { b.portfolio.w_triggers.pop(); }, /triggers: /);
  bad((b) => { b.portfolio.w_triggers.push('project_photos:other:O'); }, /triggers: /);
  bad((b) => { b.portfolio.w_realtime = ['supabase_realtime:project_published']; }, /Realtime/);
  assert.ok(judgePortfolio(undefined, undefined).length >= 2);
});

test('judging the checks of the project website side: exact answers and exactly the expected refusals, with and without a staff member; nothing kept', () => {
  const E = PORTFOLIO_VERIFY_ERRORS;
  const rows = () => ({ project_website: 0, project_published: 0 });
  const withStaff = () => ({ status: 0, values: {
    vw_people: { admin: true, staff: true },
    vw_admin_photos: { rows: 3, adder_is_caller: true }, vw_admin_draft: { rows: 2, creator_is_caller: true }, vw_admin_publish: { rows: 1, publisher_is_caller: true },
    vw_draft_edit: { rows: 1, editor_is_caller: true }, vw_published_unchanged: { rows: 1, old_title: true, draft_differs: true }, vw_other_photo_removed: { rows: 1 },
    vw_staff_read: { drafts: 2, published: 1 }, vw_staff_save: { rows: 0 }, vw_staff_unpublish: { rows: 0 }, vw_stranger_read: { drafts: 0, published: 0 },
    vw_service_read: { rows: 1, seven_fields: true, dated: true }, vw_admin_unpublish: { rows: 1, draft_kept: true, project_kept: true, photo_kept: true },
    vw_photo_removed_after: { rows: 1 }, vw_rows_inside: { drafts: 2, published: 0 } },
  errors: [E.shape, E.notTheDraft, E.photoOnWebsite, E.deniedDrafts, E.rlsPublished, E.deniedPublished, E.deniedDrafts, E.deniedPublished, E.deniedDrafts, E.deniedProjects, E.deniedPublished] });
  const adminOnly = () => {
    const v = withStaff();
    v.values.vw_people.staff = false;
    for (const k of ['vw_staff_read', 'vw_staff_save', 'vw_staff_unpublish']) delete v.values[k];
    v.errors = v.errors.filter((e) => e !== E.rlsPublished);
    return v;
  };
  assert.deepEqual(judgePortfolioVerify(withStaff(), rows()), []);
  assert.deepEqual(judgePortfolioVerify(adminOnly(), rows()), []);
  const bad = (make, change, match, after = rows()) => {
    const v = make();
    change(v, after);
    const problems = judgePortfolioVerify(v, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad(withStaff, (v) => { v.status = 3; }, /psql exit 3/);
  bad(withStaff, (v) => { v.values.vw_people.admin = false; }, /no active administrator/);
  bad(withStaff, (v) => { delete v.values.vw_people; }, /no active administrator/);
  bad(withStaff, (v) => { v.values.vw_admin_photos.rows = 2; }, /vw_admin_photos/);
  bad(withStaff, (v) => { v.values.vw_admin_draft.creator_is_caller = false; }, /vw_admin_draft/);
  bad(withStaff, (v) => { delete v.values.vw_admin_publish; }, /vw_admin_publish/);
  bad(withStaff, (v) => { v.values.vw_admin_publish.publisher_is_caller = false; }, /vw_admin_publish/);
  bad(withStaff, (v) => { v.values.vw_published_unchanged.old_title = false; }, /vw_published_unchanged/);
  bad(withStaff, (v) => { v.values.vw_published_unchanged.draft_differs = false; }, /vw_published_unchanged/);
  bad(withStaff, (v) => { v.values.vw_other_photo_removed.rows = 0; }, /vw_other_photo_removed/);
  bad(withStaff, (v) => { v.values.vw_staff_read.published = 0; }, /vw_staff_read/);
  bad(withStaff, (v) => { v.values.vw_staff_save.rows = 1; }, /vw_staff_save/);
  bad(withStaff, (v) => { v.values.vw_staff_unpublish.rows = 1; }, /vw_staff_unpublish/);
  bad(withStaff, (v) => { v.values.vw_stranger_read.published = 1; }, /vw_stranger_read/);
  bad(withStaff, (v) => { v.values.vw_stranger_read.drafts = 2; }, /vw_stranger_read/);
  bad(withStaff, (v) => { v.values.vw_service_read.rows = 0; }, /vw_service_read/);
  bad(withStaff, (v) => { v.values.vw_service_read.seven_fields = false; }, /vw_service_read/);
  bad(withStaff, (v) => { v.values.vw_admin_unpublish.draft_kept = false; }, /vw_admin_unpublish/);
  bad(withStaff, (v) => { v.values.vw_admin_unpublish.project_kept = false; }, /vw_admin_unpublish/);
  bad(withStaff, (v) => { v.values.vw_photo_removed_after.rows = 0; }, /vw_photo_removed_after/);
  bad(withStaff, (v) => { v.values.vw_rows_inside.published = 1; }, /vw_rows_inside/);
  for (const k of ['vw_anon_read', 'vw_anon_drafts', 'vw_service_ids', 'vw_service_drafts', 'vw_service_projects']) {
    bad(withStaff, (v) => { v.values[k] = { rows: 1 }; }, new RegExp(`${k}: the role was allowed`));
  }
  bad(withStaff, (v) => { v.errors.pop(); }, /refusals: /);
  bad(withStaff, (v) => { v.errors.push('relation "public.project_published" does not exist'); }, /refusals: /);
  bad(withStaff, (v) => { v.errors[2] = E.deniedDrafts; }, /refusals: /);
  bad(withStaff, (v) => { v.errors = []; }, /refusals: /);
  bad(withStaff, (v, after) => { after.project_published = 1; }, /project_published is not empty after the checks/);
  bad(withStaff, (v, after) => { delete after.project_website; }, /project_website is not empty after the checks/);
  bad(adminOnly, (v) => { v.values.vw_staff_save = { rows: 0 }; }, /present although no staff member/);
  bad(adminOnly, (v) => { v.errors = withStaff().errors; }, /refusals: /);
  assert.ok(judgePortfolioVerify(undefined, undefined).length >= 2);
});

test('project website SQL: one transaction that only adds; one new trigger on the photo list; the service key reads three columns; the checks file changes nothing and names nobody', () => {
  const sqlText = bytes('projectWebsite').toString('utf8');
  assert.ok(!sqlText.includes('\r'));
  const code = sqlText.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.equal(code.split('\n').filter((l) => /^BEGIN;$/.test(l)).length, 1);
  assert.equal(code.split('\n').filter((l) => /^COMMIT\b/.test(l)).length, 1);
  // Nothing existing is altered, dropped or regranted: the only ALTER
  // statements switch row-level security on for the two new tables.
  const alters = code.split('\n').filter((l) => /^\s*ALTER\b/.test(l));
  assert.deepEqual(alters.map((l) => l.replace(/ (ENABLE|FORCE) ROW LEVEL SECURITY;$/, '')).filter((l, i, all) => all.indexOf(l) === i).sort(),
    PORTFOLIO_TABLES.map((t) => `ALTER TABLE public.${t}`).sort());
  assert.equal(alters.length, 4);
  const plain = code.replace(/'[^']*'/g, "''");
  assert.ok(!/\b(DROP|TRUNCATE|DELETE FROM|UPDATE public|INSERT INTO|CREATE OR REPLACE|SECURITY DEFINER|OWNER TO|CREATE ROLE|CREATE INDEX)\b/.test(plain));
  assert.ok(!/(staff_profiles|projects|project_photos|project_editors)\s+(ADD|DROP|ALTER)/.test(code));
  // The only existing table that gets anything: one trigger on the photo list.
  assert.deepEqual([...code.matchAll(/^CREATE TRIGGER (\w+) (BEFORE [A-Z ]+?) ON public\.(\w+)$/gm)].map((m) => `${m[3]}:${m[1]}:${m[2]}`).sort(),
    ['project_photos:project_photos_website_guard:BEFORE DELETE', 'project_published:project_published_publish:BEFORE INSERT OR UPDATE', 'project_website:project_website_stamp:BEFORE INSERT OR UPDATE']);
  assert.deepEqual([...code.matchAll(/^CREATE TABLE public\.(\w+) \($/gm)].map((m) => m[1]).sort(), [...PORTFOLIO_TABLES]);
  // Grants: signed-in people, and the service key for three columns of the published copies. Nothing for anon.
  const grants = code.split('\n').filter((l) => /^GRANT\b/.test(l));
  assert.equal(grants.length, 7);
  assert.deepEqual(grants.filter((l) => !/ TO authenticated;$/.test(l)), ['GRANT SELECT (slug, content, published_at) ON TABLE public.project_published TO service_role;']);
  assert.ok(!/TO (anon|PUBLIC|braunwork_\w+)/.test(grants.join('\n')));
  assert.equal([...code.matchAll(/^CREATE POLICY /gm)].length, PORTFOLIO_POLICIES.length);
  for (const [table, name, cmd, role] of PORTFOLIO_POLICIES) {
    const action = { r: 'SELECT', a: 'INSERT', w: 'UPDATE', d: 'DELETE' }[cmd];
    assert.ok(code.includes(`CREATE POLICY "${name}" ON public.${table}\n  FOR ${action} TO ${role}\n`), name);
  }
  // Publishing and unpublishing are for administrators only.
  for (const name of ['Administrators can publish projects', 'Administrators can publish project changes', 'Administrators can unpublish projects']) {
    const policy = code.slice(code.indexOf(`CREATE POLICY "${name}"`)).split(';')[0];
    assert.match(policy, /sp\.id = auth\.uid\(\) AND sp\.is_active = true AND sp\.role = 'admin'/, name);
    assert.ok(!policy.includes('project_editors'), name);
  }
  for (const fn of PORTFOLIO_FUNCTIONS) assert.ok(code.includes(`CREATE FUNCTION braunwork_private.${fn}()\nRETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''`), fn);
  // The rollback: refuses while drafts or published projects exist and drops only what the change added.
  const rollback = fs.readFileSync(path.join(REPO, 'backend', 'sql', 'p2_project_website_rollback.sql'), 'utf8');
  const rcode = rollback.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.match(rcode, /IF v_drafts > 0 OR v_published > 0 THEN\n\s+RAISE EXCEPTION 'P2 rollback refused/);
  assert.deepEqual([...rcode.matchAll(/^DROP (TABLE|FUNCTION) (\S+?)(\(\))?;$/gm)].map((m) => m[2]).sort(),
    [...PORTFOLIO_TABLES.map((t) => `public.${t}`), ...PORTFOLIO_FUNCTIONS.map((fn) => `braunwork_private.${fn}`)].sort());
  assert.deepEqual([...rcode.matchAll(/^DROP TRIGGER (\w+) ON (\S+);$/gm)].map((m) => `${m[2]}:${m[1]}`), ['public.project_photos:project_photos_website_guard']);
  assert.ok(!/\b(CASCADE|TRUNCATE|DELETE FROM)\b/.test(rcode));

  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify_portfolio.sql'), 'utf8').replace(/\r\n/g, '\n');
  const vcode = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.equal(vcode.split('SET LOCAL ROLE ').length - 1, vcode.split('RESET ROLE;').length - 1);
  assert.deepEqual([...v.matchAll(/-- EXPECTED error (\d+):/g)].map((m) => Number(m[1])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal(Object.keys(PORTFOLIO_VERIFY_ERRORS).length, 7);
  // The IDs stay in psql variables: every statement that handles a person's
  // ID stores its result quietly; printed lines carry counts and yes/no only.
  for (const line of vcode.split('\n').filter((l) => l.includes('set_config('))) assert.match(line, / \\gset vw_quiet_$/, line);
  for (const line of vcode.split('\n').filter((l) => /^SELECT 'vw_\w+'/.test(l))) assert.match(line, /^SELECT 'vw_\w+', jsonb_build_object\(/, line);
  assert.ok(!/RETURNING[^;]*\)\s*\nSELECT 'vw_\w+', jsonb_build_object\([^;]*\b(min|max|string_agg|array_agg)\(/.test(vcode));
  // It works only on the two projects it makes itself.
  assert.equal([...vcode.matchAll(/INSERT INTO public\.projects /g)].length, 1);
  assert.ok(!/UPDATE public\.projects\b/.test(vcode));
});

// ---- Customers (Migration 1): P16/P17 ----

// What sql/w3_snapshot.sql shows on a database with W3 exactly.
const w3Exact = () => ({
  w3_fields_rule: { count: 1, validated: true, ...Object.fromEntries(W3_FIELD_NAMES.map((n) => [n, true])) },
  w3_two_functions: Object.fromEntries(Object.entries(W3_FUNCTION_MD5).map(([sig, m]) => [sig, { md5: m.w3 }])),
  w3_memberships: [], w3_schema_rights: { r: false }, w3_published: { photos: 'p' }, w3_rows: { versions: 7 }, w3_uses: { new_fields: 1 },
});
// sql/customers_snapshot.sql before the change, as read in the rehearsal of 2026-12-16 (hashes shortened).
const customersBefore = () => ({
  c_order: { w1: true, projects: 3, migration_a: true, w2_documents: W2_ALL_KEYS.length, project_website: 2 },
  c_prereqs: { can_act_as: true, staff_readable: true, can_manage_inquiries: true, auth_uid_reads_claims: true, inquiries_owned_by_me: true },
  c_tables: {},
  c_rows: { customers: null, linked_inquiries: null, customer_activity: null, customer_contacts: null, project_customer_links: null },
  c_inquiry_column: { type: null, exists: false, not_null: null, references: null, has_default: null },
  c_inquiry_column_rights: {},
  c_inquiry_triggers: ['record_inquiry_activity:O'],
  c_policies: [], c_grants: {}, c_public_grants: { count: 0 }, c_functions: {}, c_triggers: [], c_realtime: [],
  c_structure: { tables: 'd41d8cd9', functions: 'd41d8cd9', inquiry_additions: 'd41d8cd9' },
  c_elsewhere: [],
  c_inquiries: { md5: 'inquiries' }, c_other_tables: { md5: 'tables', count: 20 }, c_other_functions: { md5: 'functions', count: 57 },
  c_acl: { tables: {}, columns: {}, functions: {} },
  c_roles: { roles: '4fde618b', memberships: 'ec1017e0' },
  c_schemas: { schemas: '2bd428f3', publications: '6034bd9d', default_rights: '36d3f6cd' },
  c_inquiry_rows: { md5: 'rows', rows: 3 },
  c_data: { 'public.inquiries': { md5: 'a', rows: 3 }, 'public.projects': { md5: 'b', rows: 2 } },
});
const customersAfter = () => ({
  ...customersBefore(),
  c_tables: JSON.parse(JSON.stringify(CUSTOMER_TABLE_SECURITY)),
  c_rows: { customers: 0, linked_inquiries: 0, customer_activity: 0, customer_contacts: 0, project_customer_links: 0 },
  c_inquiry_column: { ...CUSTOMER_INQUIRY_COLUMN },
  c_inquiry_column_rights: JSON.parse(JSON.stringify(CUSTOMER_INQUIRY_COLUMN_RIGHTS)),
  c_inquiry_triggers: ['record_inquiry_activity:O', ...CUSTOMER_INQUIRY_TRIGGERS].sort(),
  c_policies: CUSTOMER_POLICIES.map(([table, name, cmd]) => ({ table, name, cmd, permissive: true, roles: ['authenticated'] })),
  c_grants: JSON.parse(JSON.stringify(CUSTOMER_GRANTS)),
  c_functions: JSON.parse(JSON.stringify(CUSTOMER_FUNCTIONS)),
  c_triggers: [...CUSTOMER_TRIGGERS],
  c_structure: { ...CUSTOMER_STRUCTURE },
  c_acl: JSON.parse(JSON.stringify(CUSTOMER_ACL)),
});
// The other snapshots, as far as Customers looks at them.
const customersOthers = (after) => ({
  w1: { V1: [{ role: 'a' }], V2: [{ role: 'a' }], V5: { bypassrls: true }, w1_execute: { x: { anon: false } }, migration_a_execute: { y: { anon: false } },
    private_schema_access: { anon_usage: false }, w1_tables_rls: [{ table: 't', rls: true }] },
  w2: { w2_functions: { f: { md5: 'm' } }, w2_helper: { exists: true }, w2_schema_create: { r: false }, w2_triggers: { 'public.staff_profiles:A': 5 },
    w2_doc_lists: { a: 9 }, w2_documents: [{ doc_key: 'contact', draft_revision: 1 }] },
  w3: w3Exact(),
  projects: { p_tables: { projects: { forced: true } }, p_policies: [{ name: 'p' }], p_grants: { g: {} }, p_public_grants: { count: 0 }, p_functions: { projects_stamp: {} },
    p_triggers: [...PROJECT_TRIGGERS], p_published: { count: 1 }, p_staff_table: { columns: 'id:uuid' }, p_auth_uid: { reads_request_claims: true },
    p_public_functions: { count: after ? 3 : 2 }, p_rows: { projects: 1 } },
  portfolio: { w_tables: { project_website: {} }, w_policies: [{ name: 'w' }], w_grants: { g: {} }, w_public_grants: { count: 0 }, w_functions: { f: {} },
    w_triggers: [...PORTFOLIO_TRIGGERS], w_realtime: [], w_auth_uid: { reads_request_claims: true }, w_public_functions: { count: after ? 3 : 2 },
    w_rows: { project_published: 1 }, w_project_rows: { projects: 1 } },
});
const customersPre = () => ({ ...customersOthers(false), customers: customersBefore() });
const customersPost = () => ({ ...customersOthers(true), customers: customersAfter() });

test('Customers readiness: every earlier stage there (W3 exactly), nothing of Customers yet, what its rules rely on in place; a second run stops here', () => {
  assert.deepEqual(customersReadiness(customersBefore(), w3Exact()), []);
  const bad = (change, match, changeW3 = () => {}) => {
    const s = customersBefore();
    const w3 = w3Exact();
    change(s);
    changeW3(w3);
    const problems = customersReadiness(s, w3);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  // Migration order.
  bad((s) => { s.c_order.migration_a = false; }, /Migration A is not applied/);
  bad((s) => { s.c_order.w1 = false; }, /W1 is not applied/);
  bad((s) => { s.c_order.w2_documents = 2; }, /W2 is not applied/);
  bad((s) => { s.c_order.projects = 0; }, /Projects is not applied/);
  bad((s) => { s.c_order.project_website = 1; }, /project website side is not applied/);
  bad(() => {}, /W3 is not applied here exactly/, (w3) => { w3.w3_fields_rule.home_video = false; });
  bad(() => {}, /W3 is not applied here exactly/, (w3) => { w3.w3_fields_rule.count = 2; });
  bad(() => {}, /W3 is not applied here exactly/, (w3) => { const sig = Object.keys(w3.w3_two_functions)[0]; w3.w3_two_functions[sig].md5 = W3_FUNCTION_MD5[sig].w2; });
  assert.ok(customersReadiness(customersBefore(), undefined).some((p) => /W3 is not applied/.test(p)));
  // Anything of Customers already there (applied, partly applied, or a stray object).
  bad((s) => { s.c_tables.customers = { owner: 'postgres', rls: true, forced: true }; }, /a customer table already exists: customers/);
  bad((s) => { s.c_functions['braunwork_private.customers_stray()'] = {}; }, /a customers_\* function already exists: braunwork_private\.customers_stray\(\)/);
  bad((s) => { s.c_inquiry_column.exists = true; }, /inquiries already has a customer_id column/);
  bad((s) => { delete s.c_inquiry_column; }, /inquiries already has a customer_id column/);
  bad((s) => { s.c_triggers = ['inquiries:inquiries_customer_link_guard:O']; }, /a Customers trigger already exists/);
  bad((s) => { s.c_rows.customers = 0; }, /customer rows or links can already be counted/);
  bad((s) => { s.c_rows.linked_inquiries = 0; }, /customer rows or links can already be counted/);
  bad((s) => { s.c_elsewhere = ['public.projects.customer_id']; }, /a customer column exists elsewhere/);
  // What the change and its checks rely on.
  bad((s) => { s.c_prereqs.can_manage_inquiries = false; }, /can_manage_inquiries is missing/);
  bad((s) => { s.c_prereqs.inquiries_owned_by_me = false; }, /does not own public\.inquiries/);
  bad((s) => { s.c_prereqs.staff_readable = false; }, /cannot read their own staff profile/);
  bad((s) => { s.c_prereqs.auth_uid_reads_claims = false; }, /recognise nobody/);
  bad((s) => { s.c_prereqs.can_act_as = false; }, /cannot act as the API roles/);
  bad((s) => { s.c_data = {}; }, /stored rows could not be read/);
  bad((s) => { delete s.c_other_functions; }, /c_other_functions could not be read/);
  bad((s) => { s.c_acl.tables.customers = '{postgres=arwdDxtm/postgres}'; }, /a right on a Customers object already exists/);
  bad((s) => { delete s.c_acl; }, /a right on a Customers object already exists \(or could not be read\)/);
  bad((s) => { delete s.c_roles; }, /c_roles could not be read/);
  bad((s) => { s.c_schemas.default_rights = null; }, /c_schemas could not be read/);
  bad((s) => { delete s.c_inquiry_rows; }, /c_inquiry_rows could not be read/);
  assert.deepEqual(customersReadiness(undefined, w3Exact()), ['the Customers snapshot could not be read']);
  assert.deepEqual(customersReadiness({}, w3Exact()), ['the Customers snapshot could not be read']);
  // The state after the change is itself "not ready": a second run stops here.
  const second = customersReadiness(customersAfter(), w3Exact());
  for (const match of [/customer table already exists/, /customers_\* function already exists/, /customer_id column/, /Customers trigger already exists/, /can already be counted/]) {
    assert.ok(second.some((p) => match.test(p)), String(match));
  }
});

test('Customers: stored rows compared table by table (counts and hashes only)', () => {
  assert.deepEqual(customersDataChanges(customersPre(), customersPre()), []);
  const post = customersPre();
  post.customers.c_data['public.inquiries'].md5 = 'changed';
  assert.deepEqual(customersDataChanges(customersPre(), post), ['public.inquiries: {"md5":"a","rows":3} → {"md5":"changed","rows":3}']);
  const gone = customersPre();
  delete gone.customers.c_data['public.projects'];
  assert.match(customersDataChanges(customersPre(), gone)[0], /^public\.projects: .* → null$/);
  const website = customersPre();
  website.w2.w2_documents[0].draft_revision = 2;
  website.portfolio.w_rows.project_published = 2;
  assert.deepEqual(customersDataChanges(customersPre(), website), ['w2_documents differs', 'w_rows differs']);
  assert.deepEqual(customersDataChanges(undefined, customersPre()), ['the stored rows could not be read']);
});

test('judging Customers from outside: four protected, empty tables, one column and two triggers on inquiries, nine functions, all as designed; everything else as before', () => {
  assert.equal(CUSTOMER_POLICIES.length, 12);
  assert.deepEqual([...CUSTOMER_TABLES], ['customer_activity', 'customer_contacts', 'customers', 'project_customer_links']);
  assert.deepEqual(Object.entries(CUSTOMER_TABLE_SECURITY).filter(([, s]) => !s.forced).map(([t]) => t), ['customer_activity']);
  assert.equal(Object.keys(CUSTOMER_GRANTS).length, 16);
  for (const role of ['anon', 'service_role', 'braunwork_function_owner']) for (const t of CUSTOMER_TABLES) {
    assert.deepEqual(CUSTOMER_GRANTS[`${role} on ${t}`], { table: [], select_columns: [], insert_columns: [], update_columns: [] }, `${role} on ${t}`);
  }
  // Nobody writes the history; nobody sets who made or changed a row.
  assert.deepEqual(CUSTOMER_GRANTS['authenticated on customer_activity'].table, ['SELECT']);
  for (const [key, g] of Object.entries(CUSTOMER_GRANTS)) {
    assert.ok(!g.table.some((p) => ['INSERT', 'UPDATE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'].includes(p)), key);
    for (const c of [...g.insert_columns, ...g.update_columns]) assert.ok(!/^(id|created_|updated_|archived_at|normalized)/.test(c), `${key}: ${c}`);
  }
  assert.deepEqual(Object.entries(CUSTOMER_FUNCTIONS).filter(([, f]) => f.security_definer).map(([sig]) => sig),
    ['braunwork_private.customers_log_inquiry_link()', 'braunwork_private.customers_log_project_link()']);
  assert.deepEqual(Object.entries(CUSTOMER_FUNCTIONS).filter(([, f]) => f.authenticated).map(([sig]) => sig.replace(/\(.*$/, '')),
    ['public.customers_create', 'public.customers_create_project_from_inquiry']);
  for (const f of Object.values(CUSTOMER_FUNCTIONS)) assert.ok(!f.anon && !f.service_role && !f.braunwork_function_owner && !f.public && f.search_path_empty);
  assert.deepEqual({ ...CUSTOMER_INQUIRY_COLUMN_RIGHTS.authenticated }, { select: true, insert: false, update: true, references: false });

  assert.deepEqual(judgeCustomers(customersPre(), customersPost()), []);
  // Someone saving a website page or adding a project in the same minute is not a problem.
  const busy = customersPost();
  busy.w2.w2_documents[0].draft_revision = 2;
  busy.projects.p_rows.projects = 2;
  assert.deepEqual(judgeCustomers(customersPre(), busy), []);
  const bad = (change, match) => {
    const a = customersPre();
    const b = customersPost();
    change(b, a);
    const problems = judgeCustomers(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  // Everything else as before.
  bad((b) => { b.customers.c_inquiries.md5 = 'changed'; }, /c_inquiries differs/);
  bad((b) => { b.customers.c_other_tables.count = 21; }, /c_other_tables differs/);
  bad((b) => { b.customers.c_other_functions.md5 = 'changed'; }, /c_other_functions differs/);
  bad((b) => { delete b.customers.c_other_functions; }, /c_other_functions differs/);
  bad((b) => { b.customers.c_order.projects = 2; }, /c_order differs/);
  bad((b) => { b.w1.w1_tables_rls[0].rls = false; }, /w1_tables_rls differs/);
  bad((b) => { b.w2.w2_functions.f.md5 = 'x'; }, /w2_functions differs/);
  bad((b) => { b.w3.w3_two_functions = {}; }, /w3_two_functions differs/);
  bad((b) => { b.w3.w3_published.photos = 'other'; }, /w3_published differs/);
  bad((b) => { b.projects.p_policies.pop(); }, /p_policies differs/);
  bad((b) => { b.projects.p_staff_table.columns += ',customer_access:boolean'; }, /p_staff_table differs/);
  bad((b) => { b.portfolio.w_grants.extra = {}; }, /w_grants differs/);
  bad((b) => { b.portfolio.w_triggers.pop(); }, /w_triggers differs/);
  bad((b) => { b.projects.p_public_functions.count = 2; }, /p_public_functions: .*expected one more than before/);
  bad((b) => { b.portfolio.w_public_functions.count = 4; }, /w_public_functions: .*expected one more than before/);
  bad((b) => { b.customers.c_inquiry_triggers.push('inquiries_extra:O'); }, /triggers on inquiries are not the ones before plus the two/);
  bad((b) => { b.customers.c_inquiry_triggers = ['record_inquiry_activity:O']; }, /triggers on inquiries are not the ones before plus the two/);
  // The column on inquiries and who may use it.
  bad((b) => { b.customers.c_inquiry_column.not_null = true; }, /inquiries\.customer_id is not as designed/);
  bad((b) => { b.customers.c_inquiry_column.references = 'FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE CASCADE'; }, /inquiries\.customer_id is not as designed/);
  bad((b) => { b.customers.c_inquiry_column_rights.anon.select = true; }, /rights on inquiries\.customer_id/);
  bad((b) => { b.customers.c_inquiry_column_rights.service_role.update = true; }, /rights on inquiries\.customer_id/);
  bad((b) => { b.customers.c_inquiry_column_rights.braunwork_function_owner.insert = true; }, /rights on inquiries\.customer_id/);
  bad((b) => { b.customers.c_inquiry_column_rights.authenticated.insert = true; }, /rights on inquiries\.customer_id/);
  // The four tables.
  bad((b) => { delete b.customers.c_tables.customer_activity; }, /customer tables: /);
  bad((b) => { b.customers.c_tables.customers.forced = false; }, /customers does not have the designed owner and row-level security/);
  bad((b) => { b.customers.c_tables.customer_contacts.rls = false; }, /customer_contacts does not have the designed/);
  bad((b) => { b.customers.c_tables.customer_activity.owner = 'supabase_admin'; }, /customer_activity does not have the designed/);
  bad((b) => { b.customers.c_rows.customers = 1; }, /customers is not empty/);
  bad((b) => { b.customers.c_rows.linked_inquiries = 1; }, /inquiries with a customer: 1/);
  // Policies, grants, functions, triggers, Realtime, the built structure.
  bad((b) => { b.customers.c_policies.pop(); }, /policies are not the 12 designed ones/);
  bad((b) => { b.customers.c_policies[0].roles = ['anon']; }, /policies are not the 12 designed ones/);
  bad((b) => { b.customers.c_policies[0].roles = ['PUBLIC']; }, /policies are not the 12 designed ones/);
  bad((b) => { b.customers.c_policies[3].cmd = '*'; }, /policies are not the 12 designed ones/);
  bad((b) => { b.customers.c_policies[5].permissive = false; }, /policies are not the 12 designed ones/);
  bad((b) => { b.customers.c_grants['anon on customers'].select_columns = ['name']; }, /grants are not as designed: anon on customers/);
  bad((b) => { b.customers.c_grants['service_role on customer_activity'].table = ['SELECT']; }, /grants are not as designed: service_role on customer_activity/);
  bad((b) => { b.customers.c_grants['authenticated on customer_activity'].insert_columns = ['action']; }, /grants are not as designed: authenticated on customer_activity/);
  bad((b) => { b.customers.c_grants['authenticated on customers'].update_columns.push('created_by'); }, /grants are not as designed: authenticated on customers/);
  bad((b) => { b.customers.c_grants['authenticated on customers'].table.push('DELETE'); }, /grants are not as designed: authenticated on customers/);
  bad((b) => { b.customers.c_grants['authenticated on customer_contacts'].insert_columns.push('normalized'); }, /grants are not as designed: authenticated on customer_contacts/);
  bad((b) => { b.customers.c_public_grants.count = 1; }, /granted to everyone/);
  bad((b) => { b.customers.c_functions['braunwork_private.customers_stamp()'].security_definer = true; }, /customers_stamp\(\) is not as designed/);
  bad((b) => { b.customers.c_functions['braunwork_private.customers_log_inquiry_link()'].authenticated = true; }, /customers_log_inquiry_link\(\) is not as designed/);
  bad((b) => { b.customers.c_functions['public.customers_create(text, text, text, text, jsonb, uuid)'].anon = true; }, /customers_create\(text.*is not as designed/);
  bad((b) => { b.customers.c_functions['public.customers_create(text, text, text, text, jsonb, uuid)'].service_role = true; }, /customers_create\(text.*is not as designed/);
  bad((b) => { b.customers.c_functions['public.customers_create(text, text, text, text, jsonb, uuid)'].search_path_empty = false; }, /is not as designed/);
  bad((b) => { b.customers.c_functions['braunwork_private.customers_extra()'] = {}; }, /customers_\* functions: /);
  bad((b) => { b.customers.c_triggers.pop(); }, /^triggers: /);
  bad((b) => { b.customers.c_realtime = ['supabase_realtime:customers']; }, /Realtime/);
  bad((b) => { b.customers.c_structure.tables = 'different'; }, /built tables differ from the rehearsal/);
  bad((b) => { b.customers.c_structure.functions = 'different'; }, /built functions differ from the rehearsal/);
  bad((b) => { b.customers.c_structure.inquiry_additions = 'different'; }, /built inquiry additions differ from the rehearsal/);
  // The rights lists themselves (a right for a role the other checks do not name, e.g. authenticator).
  bad((b) => { b.customers.c_acl.tables.customers = '{postgres=arwdDxtm/postgres,authenticated=r/postgres,authenticator=r/postgres}'; }, /rights lists of the new objects are not as designed/);
  bad((b) => { b.customers.c_acl.functions['braunwork_private.customers_stamp()'] = '{postgres=X/postgres,authenticator=X/postgres}'; }, /rights lists of the new objects/);
  bad((b) => { delete b.customers.c_acl.columns['inquiries.customer_id']; }, /rights lists of the new objects/);
  bad((b) => { b.customers.c_roles.memberships = 'changed'; }, /c_roles differs/);
  bad((b) => { b.customers.c_schemas.default_rights = 'changed'; }, /c_schemas differs/);
  bad((b, a) => { a.customers.c_tables.customers = { owner: 'postgres', rls: true, forced: true }; }, /before the change: a customer table already exists/);
  bad((b, a) => { a.w3.w3_fields_rule.count = 0; }, /before the change: migration order: W3/);
  assert.ok(judgeCustomers(undefined, undefined).length >= 2);
});

test('Customers check inside the transaction: the pinned file unchanged, read-only blocks added after BEGIN and right before the COMMIT, pinned', () => {
  const M = CUSTOMER_COMPOSE_MARKS;
  const file = bytes('customers').toString('utf8');
  const snap = fs.readFileSync(path.join(REPO, 'tools/shared-db/sql/customers_snapshot.sql'), 'utf8');
  const gate = fs.readFileSync(path.join(REPO, 'tools/shared-db/sql/customers_gate.sql'), 'utf8');
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  // Pinned: the runner refuses to start with any other script.
  assert.deepEqual(customersComposeProblems(), []);
  const apply = composeCustomers('apply').toString('utf8');
  const dry = composeCustomers('dry').toString('utf8');
  assert.equal(sha(Buffer.from(apply)), CUSTOMERS_COMPOSED.apply);
  assert.equal(sha(Buffer.from(dry)), CUSTOMERS_COMPOSED.dry);
  // The marks: one "before" block, one check block, two ends.
  const count = (t, s) => t.split('\n').filter((l) => l === s).length;
  assert.deepEqual([count(apply, M.before), count(apply, M.gate), count(apply, M.end)], [1, 1, 2]);
  // Without the two added blocks, the apply script IS the pinned file, byte for byte.
  const strip = (t) => {
    const out = [];
    let skip = false;
    for (const l of t.split('\n')) {
      if (l === M.before || l === M.gate) { skip = true; continue; }
      if (skip) { if (l === M.end) skip = false; continue; }
      out.push(l);
    }
    return out.join('\n');
  };
  assert.equal(strip(apply), file);
  assert.equal(sha(Buffer.from(strip(apply))), CHANGES.customers.sha256);
  // Where they sit: the "before" block right after BEGIN and its two SET LOCAL lines; the check right before the COMMIT line.
  const A = apply.split('\n');
  const D = dry.split('\n');
  const begin = A.indexOf('BEGIN;');
  assert.equal(A[begin + 3], M.before);
  const commitAt = A.indexOf(CHANGES.customers.commitText);
  assert.equal(A[commitAt - 1], M.end);
  assert.ok(A.indexOf(M.gate) > A.indexOf("NOTIFY pgrst, 'reload schema';"));
  // The dry run differs in that one line only, and has no COMMIT at all.
  assert.equal(A.length, D.length);
  assert.deepEqual(A.map((l, i) => (l === D[i] ? null : i)).filter((i) => i !== null), [commitAt]);
  assert.equal(D[commitAt], 'ROLLBACK;');
  assert.ok(!D.some((l) => /^\s*COMMIT\b/i.test(l)));
  // The added blocks only read: each statement is a transaction-local set_config, a search_path for this transaction, or the check.
  const added = [];
  let inBlock = false;
  for (const l of A) {
    if (l === M.before || l === M.gate) { inBlock = true; continue; }
    if (l === M.end) { inBlock = false; continue; }
    if (inBlock) added.push(l);
  }
  const addedText = added.join('\n');
  const gateBody = gate.replace(/\r\n/g, '\n').trimEnd();
  assert.ok(addedText.includes(gateBody));
  const statements = addedText.replace(gateBody, 'DO $c1gate$ (the check)').split(/(?<=\\gset c1gate_quiet_|;)\n/).map((s) => s.trim()).filter(Boolean);
  for (const s of statements) assert.match(s, /^(SELECT set_config\(|SET LOCAL search_path = pg_catalog;|DO \$c1gate\$ \(the check\))/, s.slice(0, 120));
  // Every value is transaction-local (set_config(..., true)): nothing stays in the session.
  assert.equal((addedText.match(/set_config\(/g) ?? []).length, (addedText.match(/, true\) AS c1gate( FROM \(| \\gset c1gate_quiet_)/g) ?? []).length);
  const gateCode = gate.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.doesNotMatch(gateCode.replace(/'[^']*'/g, "''"), /\b(INSERT|UPDATE|DELETE|ALTER|GRANT|REVOKE|CREATE|DROP|TRUNCATE|COMMIT|ROLLBACK|set_config|EXECUTE|PERFORM)\b/i);
  assert.match(gateCode, new RegExp(`RAISE EXCEPTION '${CUSTOMER_GATE_ERROR} %'`));
  assert.match(gateCode, new RegExp(`RAISE NOTICE '${CUSTOMER_GATE_NOTICE}'`));
  // The check's key lists are the runner's; the expected values in the script are the ones the look from outside uses.
  const lists = [...gate.matchAll(/FOREACH v_key IN ARRAY ARRAY\[([^\]]+)\]/g)].map((m) => [...m[1].matchAll(/'(c_\w+)'/g)].map((x) => x[1]));
  assert.deepEqual(lists, [[...CUSTOMER_GATE_EXACT], [...CUSTOMER_GATE_UNCHANGED]]);
  const expected = customersExpected();
  assert.deepEqual(Object.keys(expected).sort(), [...CUSTOMER_GATE_EXACT].sort());
  for (const k of CUSTOMER_GATE_EXACT) {
    const re = new RegExp(`^SELECT set_config\\('c1gate_expect\\.${k}', '(.*)', true\\) AS c1gate`);
    const line = A.find((l) => re.test(l));
    assert.ok(line, k);
    assert.deepEqual(JSON.parse(re.exec(line)[1].replaceAll("''", "'")), expected[k], k);
  }
  // Every key the check reads is a statement of the snapshot file, used word for word.
  const stmts = snapshotStatements(snap);
  for (const k of [...CUSTOMER_GATE_EXACT, ...CUSTOMER_GATE_UNCHANGED, 'c_inquiry_triggers']) {
    assert.ok(stmts[k], k);
    assert.ok(apply.includes(`FROM (\n${stmts[k]}\n) AS s(k, v)`), k);
  }
  assert.equal(apply.split(`FROM (\n${stmts.c_acl}\n)`).length - 1, 1, 'c_acl only after the change');
  assert.equal(apply.split(`FROM (\n${stmts.c_roles}\n)`).length - 1, 2, 'c_roles before and after');
  assert.ok(!apply.includes(stmts.c_data), 'the row hashes of every table are not part of the transaction');
  // Anything changed means another pin (and a new rehearsal); the file itself must be the pinned one.
  assert.throws(() => composeCustomers('apply', { fileBytes: Buffer.from(`${file}\n`) }), /not the pinned file/);
  assert.throws(() => composeCustomers('other'), /unknown kind/);
  assert.throws(() => composeCustomers('apply', { snapshotText: snap.replace(/^SELECT 'c_acl',/m, "SELECT 'c_aclx',") }), /has no c_acl/);
  assert.equal(customersComposeProblems((k) => composeCustomers(k, { gateText: gate.replace('check passed', 'check ok') })).length, 2);
  assert.equal(customersComposeProblems(() => { throw new Error('boom'); }).length, 2);
  // judging: the check's NOTICE is required, and its error stops the run before the COMMIT.
  const ok = (stdout, stderr = '', status = 0) => ({ stdout, stderr, status });
  const passed = `psql:<stdin>:1100: NOTICE:  ${CUSTOMER_GATE_NOTICE}\n`;
  assert.deepEqual(judgeChange('apply', CHANGES.customers, ok('BEGIN\nDO\nCOMMIT\n', passed)), []);
  assert.deepEqual(judgeChange('dry', CHANGES.customers, ok('BEGIN\nDO\nROLLBACK\n', passed)), []);
  assert.match(judgeChange('apply', CHANGES.customers, ok('BEGIN\nDO\nCOMMIT\n')).join(), /NOTICE missing: C1 pre-commit check passed/);
  const refused = judgeChange('apply', CHANGES.customers, ok('BEGIN\nDO\n', `psql:<stdin>:1101: ERROR:  ${CUSTOMER_GATE_ERROR} c_acl is not as designed: {}\n`, 3));
  assert.ok(refused.some((p) => p.includes(CUSTOMER_GATE_ERROR)), JSON.stringify(refused));
});

test('Customers after the COMMIT: whether the change is there, and the recovery report (nothing undone, the switch stays off)', () => {
  assert.equal(customersCommitted(customersAfter(), null), 'yes');
  assert.equal(customersCommitted(customersBefore(), { exit: 0, lastTag: 'COMMIT' }), 'no');
  assert.equal(customersCommitted(undefined, { exit: 0, lastTag: 'COMMIT' }), 'yes');
  assert.equal(customersCommitted(undefined, { exit: 3, lastTag: null }), 'unknown');
  assert.equal(customersCommitted(undefined, null), 'unknown');
  const half = customersAfter();
  half.c_inquiry_column.exists = false;
  assert.equal(customersCommitted(half, null), 'unknown');

  const rows = { customers: 0, customer_activity: 0, customer_contacts: 0, project_customer_links: 0, linked_inquiries: 0 };
  const yes = customersRecoveryReport({ when: 'T', committed: 'yes', rows, problems: ['refusals: x'] });
  assert.match(yes, /IS COMMITTED/);
  assert.match(yes, /refusals: x/);
  assert.match(yes, /customers 0, customer_contacts 0|customer_activity 0/);
  assert.match(yes, /stays switched OFF/);
  assert.match(yes, /CUSTOMERS_ENABLED/);
  assert.match(yes, /Nothing was undone automatically/);
  assert.match(yes, /c1_customers_rollback\.sql/);
  assert.match(yes, /separate approval, as a dry run first/);
  const no = customersRecoveryReport({ when: 'T', committed: 'no', problems: [`${CUSTOMER_GATE_ERROR} c_acl is not as designed`] });
  assert.match(no, /NOT committed/);
  assert.match(no, /Nothing needs undoing/);
  assert.doesNotMatch(no, /c1_customers_rollback/);
  const unknown = customersRecoveryReport({ when: 'T', committed: 'unknown' });
  assert.match(unknown, /NOT KNOWN/);
  assert.match(unknown, /--from=P16/);
  assert.match(unknown, /\(no details recorded\)/);
  // The report never tells anyone to switch the page on, and never runs anything itself.
  for (const r of [yes, no, unknown]) assert.doesNotMatch(r, /=\s*true|set it to true/i);
});

test('the runner never touches backend settings and never runs a rollback by itself', () => {
  const src = fs.readFileSync(path.join(REPO, 'tools/shared-db/apply.mjs'), 'utf8');
  const lines = src.split('\n');
  const prose = (l) => /^\s*\/\//.test(l) || /^\s*L\.push\(/.test(l);
  // backend/.env and any rollback file are named only in comments and in the recovery report's text.
  for (const [i, l] of lines.entries()) {
    if (/\.env\b|_rollback\b|CUSTOMERS_ENABLED|ACTIVITY_ENABLED/.test(l.replace(/process\.env/g, ''))) assert.ok(prose(l), `line ${i + 1}: ${l.trim().slice(0, 120)}`);
  }
  assert.ok(Object.values(CHANGES).every((c) => !/rollback/i.test(c.file)));
  // Every file it writes goes into its own results folder (or its start note under tools/shared-db/.out).
  const writes = lines.filter((l) => /\b(writeFileSync|appendFileSync|renameSync|unlinkSync|rmSync|copyFileSync)\(/.test(l) && !prose(l));
  assert.ok(writes.length >= 5);
  for (const l of writes) assert.match(l, /writeFileSync\((path\.join\(out, |file, )/, l.trim());
  assert.match(src, /const START_NOTE = path\.join\(HERE, '\.out', 'last-start\.json'\);\nexport function noteStart\(stage, extra = \{\}, file = START_NOTE\)/);
});

test('judging the Customers checks: exact answers and exactly the expected refusals, with and without staff members; nothing kept', () => {
  const E = CUSTOMERS_VERIFY_ERRORS;
  const rows = () => ({ customers: 0, customer_activity: 0, customer_contacts: 0, project_customer_links: 0, linked_inquiries: 0 });
  const none = { customers: 0, contacts: 0, project_links: 0, history: 0 };
  // As in the rehearsal of 2026-12-16 with both kinds of staff member.
  const both = () => ({ status: 0, values: {
    vc_people: { admin: true, plain_staff: true, inquiry_staff: true }, vc_inquiries: { made: true },
    vc_admin_create: { history: 1, contacts: 2, customer: 1, inquiry_linked: 1, phone_matching_form: true },
    vc_admin_project: { links: 1, history: 1, planning: 1 }, vc_admin_archive: { rows: 1, stamped: true }, vc_admin_unarchive: { rows: 1, cleared: true },
    vc_inquiry_staff_read: { history: 2, contacts: 2, customer: 1, project_links: 1 }, vc_inquiry_staff_link: { rows: 1 }, vc_inquiry_staff_project_link: { rows: 0 },
    vc_plain_staff_read: { ...none }, vc_plain_staff_unlink: { rows: 0 }, vc_stranger_read: { ...none },
    vc_service_published: { only_public_fields: true }, vc_rows_inside: { history: 3, contacts: 2, customer: 1, project_links: 1, linked_inquiries: 2 } },
  errors: [E.duplicate, E.archived, E.deniedHistory, E.deniedCustomers, E.rlsCustomers, E.rlsCustomers, E.deniedCustomers, E.deniedCreate, E.deniedCustomers, E.deniedHistory, E.deniedCreate] });
  const adminOnly = () => {
    const v = both();
    v.values.vc_people = { admin: true, plain_staff: false, inquiry_staff: false };
    for (const k of ['vc_inquiry_staff_read', 'vc_inquiry_staff_link', 'vc_inquiry_staff_project_link', 'vc_plain_staff_read', 'vc_plain_staff_unlink']) delete v.values[k];
    v.values.vc_rows_inside = { history: 2, contacts: 2, customer: 1, project_links: 1, linked_inquiries: 1 };
    v.errors.splice(4, 1);
    return v;
  };
  const inquiryStaffOnly = () => {
    const v = both();
    v.values.vc_people.plain_staff = false;
    for (const k of ['vc_plain_staff_read', 'vc_plain_staff_unlink']) delete v.values[k];
    v.errors.splice(4, 1);
    return v;
  };
  const plainStaffOnly = () => {
    const v = both();
    v.values.vc_people.inquiry_staff = false;
    for (const k of ['vc_inquiry_staff_read', 'vc_inquiry_staff_link', 'vc_inquiry_staff_project_link']) delete v.values[k];
    v.values.vc_rows_inside = { history: 2, contacts: 2, customer: 1, project_links: 1, linked_inquiries: 1 };
    return v;
  };
  // The eleven numbered refusals of verify_customers.sql (one fewer without a staff member who has no access).
  // All four combinations ran on throwaway databases on 2026-12-16 with exactly these results.
  assert.equal(both().errors.length, 11);
  assert.deepEqual(judgeCustomersVerify(both(), rows()), []);
  assert.deepEqual(judgeCustomersVerify(adminOnly(), rows()), []);
  assert.deepEqual(judgeCustomersVerify(inquiryStaffOnly(), rows()), []);
  assert.deepEqual(judgeCustomersVerify(plainStaffOnly(), rows()), []);
  assert.equal(plainStaffOnly().errors.length, 11);
  assert.ok(judgeCustomersVerify({ ...plainStaffOnly(), errors: inquiryStaffOnly().errors }, rows()).some((p) => /refusals: /.test(p)));
  assert.ok(judgeCustomersVerify(plainStaffOnly(), rows()).length === 0 && judgeCustomersVerify({ ...plainStaffOnly(), values: { ...plainStaffOnly().values, vc_rows_inside: both().values.vc_rows_inside } }, rows()).length > 0);
  const bad = (make, change, match, after = rows()) => {
    const v = make();
    change(v, after);
    const problems = judgeCustomersVerify(v, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad(both, (v) => { v.status = 3; }, /psql exit 3/);
  bad(both, (v) => { v.values.vc_people.admin = false; }, /no active administrator/);
  bad(both, (v) => { delete v.values.vc_people; }, /no active administrator/);
  bad(both, (v) => { delete v.values.vc_people.plain_staff; }, /no active administrator/);
  bad(both, (v) => { v.values.vc_inquiries.made = false; }, /vc_inquiries/);
  bad(both, (v) => { v.values.vc_admin_create.phone_matching_form = false; }, /vc_admin_create/);
  bad(both, (v) => { v.values.vc_admin_create.history = 0; }, /vc_admin_create/);
  bad(both, (v) => { v.values.vc_admin_project.links = 0; }, /vc_admin_project/);
  bad(both, (v) => { v.values.vc_admin_archive.stamped = false; }, /vc_admin_archive/);
  bad(both, (v) => { v.values.vc_admin_unarchive.cleared = false; }, /vc_admin_unarchive/);
  bad(both, (v) => { v.values.vc_inquiry_staff_read.history = 0; }, /vc_inquiry_staff_read/);
  bad(both, (v) => { v.values.vc_inquiry_staff_link.rows = 0; }, /vc_inquiry_staff_link/);
  bad(both, (v) => { v.values.vc_inquiry_staff_project_link.rows = 1; }, /vc_inquiry_staff_project_link/);
  bad(both, (v) => { v.values.vc_plain_staff_read.customers = 1; }, /vc_plain_staff_read/);
  bad(both, (v) => { v.values.vc_plain_staff_unlink.rows = 1; }, /vc_plain_staff_unlink/);
  bad(both, (v) => { v.values.vc_stranger_read.history = 1; }, /vc_stranger_read/);
  bad(both, (v) => { v.values.vc_service_published.only_public_fields = false; }, /vc_service_published/);
  bad(both, (v) => { v.values.vc_rows_inside.linked_inquiries = 1; }, /vc_rows_inside/);
  for (const k of ['vc_anon_read', 'vc_anon_create', 'vc_service_read', 'vc_service_history', 'vc_service_create']) {
    bad(both, (v) => { v.values[k] = { rows: 1 }; }, new RegExp(`${k}: the role was allowed`));
  }
  bad(both, (v) => { v.errors.pop(); }, /refusals: /);
  bad(both, (v) => { v.errors.push('relation "public.customers" does not exist'); }, /refusals: /);
  bad(both, (v) => { v.errors[1] = E.duplicate; }, /refusals: /);
  bad(both, (v) => { v.errors = []; }, /refusals: /);
  bad(both, (v, after) => { after.customers = 1; }, /customers is not empty after the checks/);
  bad(both, (v, after) => { delete after.customer_activity; }, /customer_activity is not empty after the checks/);
  bad(both, (v, after) => { after.linked_inquiries = 1; }, /inquiries with a customer after the checks/);
  bad(adminOnly, (v) => { v.values.vc_inquiry_staff_link = { rows: 1 }; }, /present although no staff member with inquiry access/);
  bad(adminOnly, (v) => { v.values.vc_plain_staff_unlink = { rows: 0 }; }, /present although no staff member without access/);
  bad(adminOnly, (v) => { v.errors = both().errors; }, /refusals: /);
  bad(adminOnly, (v) => { v.values.vc_rows_inside.history = 3; }, /vc_rows_inside/);
  assert.ok(judgeCustomersVerify(undefined, undefined).length >= 2);
});

test('Customers SQL: one transaction; on existing tables only the column, its index, two triggers and one column right on inquiries; the rollback refuses while data exists; the checks file changes only what it made', () => {
  const sqlText = bytes('customers').toString('utf8');
  assert.ok(!sqlText.includes('\r'));
  const code = sqlText.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.equal(code.split('\n').filter((l) => /^BEGIN;$/.test(l)).length, 1);
  assert.equal(code.split('\n').filter((l) => /^COMMIT\b/.test(l)).length, 1);
  assert.equal(sqlText.split('\n')[CHANGES.customers.commitLine - 1], CHANGES.customers.commitText);
  const plain = code.replace(/'[^']*'/g, "''");
  assert.ok(!/\b(DROP|TRUNCATE|DELETE FROM|CREATE OR REPLACE|OWNER TO|CREATE ROLE|ALTER ROLE|ALTER DEFAULT PRIVILEGES|CASCADE)\b/.test(plain));
  // Existing tables: inquiries gets the column (and its index, two triggers, one column right); nothing else is altered.
  const alters = code.split('\n').filter((l) => /^\s*ALTER\b/.test(l));
  assert.deepEqual(alters.filter((l) => !/ (ENABLE|FORCE) ROW LEVEL SECURITY;$/.test(l)), ['ALTER TABLE public.inquiries']);
  assert.match(code, /^ALTER TABLE public\.inquiries\n {2}ADD COLUMN customer_id uuid REFERENCES public\.customers \(id\) ON DELETE RESTRICT;$/m);
  assert.deepEqual(alters.filter((l) => / ENABLE ROW LEVEL SECURITY;$/.test(l)).map((l) => l.split(' ')[2]).sort(), CUSTOMER_TABLES.map((t) => `public.${t}`));
  assert.deepEqual(alters.filter((l) => / FORCE ROW LEVEL SECURITY;$/.test(l)).map((l) => l.split(' ')[2]).sort(),
    CUSTOMER_TABLES.filter((t) => CUSTOMER_TABLE_SECURITY[t].forced).map((t) => `public.${t}`));
  assert.deepEqual([...code.matchAll(/^CREATE TABLE public\.(\w+) \($/gm)].map((m) => m[1]).sort(), [...CUSTOMER_TABLES]);
  assert.deepEqual([...code.matchAll(/^CREATE INDEX (\w+) ON public\.(\w+)/gm)].filter((m) => !CUSTOMER_TABLES.includes(m[2])).map((m) => `${m[2]}:${m[1]}`), ['inquiries:inquiries_customer_id_idx']);
  assert.deepEqual([...code.matchAll(/^CREATE TRIGGER (\w+) (?:BEFORE|AFTER) [A-Za-z_ ]+? ON public\.(\w+)$/gm)].map((m) => `${m[2]}:${m[1]}:O`).sort(), [...CUSTOMER_TRIGGERS]);
  // Grants: signed-in people only; on an existing table only UPDATE of the new column.
  const grants = code.split('\n').filter((l) => /^GRANT\b/.test(l));
  assert.ok(grants.every((l) => / TO authenticated;$/.test(l)), grants.join('\n'));
  assert.deepEqual(grants.filter((l) => !/ON (TABLE public\.(customers|customer_contacts|project_customer_links|customer_activity) |FUNCTION public\.customers_)/.test(l)),
    ['GRANT UPDATE (customer_id) ON TABLE public.inquiries TO authenticated;']);
  assert.deepEqual(grants.filter((l) => l.includes('customer_activity')), ['GRANT SELECT ON TABLE public.customer_activity TO authenticated;']);
  // Policies: twelve, each for signed-in people.
  assert.equal([...code.matchAll(/^CREATE POLICY /gm)].length, CUSTOMER_POLICIES.length);
  for (const [table, name, cmd] of CUSTOMER_POLICIES) {
    const action = { r: 'SELECT', a: 'INSERT', w: 'UPDATE', d: 'DELETE' }[cmd];
    assert.ok(code.includes(`CREATE POLICY "${name}" ON public.${table}\n  FOR ${action} TO authenticated\n`), name);
  }
  // Functions: nine, each with an empty search path; exactly the two history writers run with their owner's rights.
  const fns = [...code.matchAll(/^CREATE FUNCTION (\w+\.\w+)\(/gm)].map((m) => m[1]).sort();
  assert.deepEqual(fns, Object.keys(CUSTOMER_FUNCTIONS).map((s) => s.replace(/\(.*$/, '')).sort());
  assert.equal([...plain.matchAll(/\bSECURITY DEFINER\b/g)].length, 2);
  for (const fn of fns) assert.match(code.slice(code.indexOf(`CREATE FUNCTION ${fn}(`)).split(/\nAS \$/)[0], /SET search_path = ''/, fn);
  // The rollback: refuses while anything is stored, drops only what the change added, no CASCADE.
  const rollback = fs.readFileSync(path.join(REPO, 'backend', 'sql', 'c1_customers_rollback.sql'), 'utf8');
  const rcode = rollback.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.match(rcode, /RAISE EXCEPTION 'C1 rollback refused: % customer\(s\)/);
  assert.match(rcode, /RAISE EXCEPTION 'C1 rollback refused: Customers is not \(completely\) applied here\.'/);
  assert.deepEqual([...rcode.matchAll(/^DROP (TABLE|FUNCTION) (\w+\.\w+)(\(.*\))?;$/gm)].map((m) => m[2]).sort(),
    [...CUSTOMER_TABLES.map((t) => `public.${t}`), ...Object.keys(CUSTOMER_FUNCTIONS).map((s) => s.replace(/\(.*$/, ''))].sort());
  assert.deepEqual([...rcode.matchAll(/^DROP TRIGGER (\w+) ON (\S+);$/gm)].map((m) => `${m[2]}:${m[1]}`).sort(),
    ['public.inquiries:inquiries_customer_link_guard', 'public.inquiries:inquiries_customer_link_log']);
  assert.deepEqual(rcode.split('\n').filter((l) => /^ALTER\b/.test(l)), ['ALTER TABLE public.inquiries DROP COLUMN customer_id;']);
  assert.ok(!/\b(CASCADE|TRUNCATE|DELETE FROM)\b/.test(rcode));

  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify_customers.sql'), 'utf8').replace(/\r\n/g, '\n');
  const vcode = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.equal(vcode.split('SET LOCAL ROLE ').length - 1, vcode.split('RESET ROLE;').length - 1);
  assert.deepEqual([...v.matchAll(/-- EXPECTED error (\d+):/g)].map((m) => Number(m[1])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal(Object.keys(CUSTOMERS_VERIFY_ERRORS).length, 6);
  // The IDs stay in psql variables; printed lines carry counts and yes/no only.
  for (const line of vcode.split('\n').filter((l) => l.includes('set_config('))) assert.match(line, / \\gset vc_quiet_$/, line);
  for (const line of vcode.split('\n').filter((l) => /^SELECT 'vc_\w+'/.test(l))) assert.match(line, /^SELECT 'vc_\w+', jsonb_build_object\(/, line);
  // It changes only rows it made itself: the two inquiries it submits, the customer and the project it creates.
  const updates = [...vcode.matchAll(/UPDATE public\.\w+ SET [^;]*? WHERE \w+ = :'(\w+)'/g)];
  assert.equal(updates.length, [...vcode.matchAll(/UPDATE public\./g)].length);
  for (const m of updates) assert.ok(['vc_customer', 'vc_inq1', 'vc_inq2', 'vc_project'].includes(m[1]), m[0]);
  assert.ok(!/INSERT INTO public\.(inquiries|projects|staff_profiles)\b/.test(vcode));
});

// ---- Activity history (A1): P18/P19 ----

// sql/activity_snapshot.sql before A1, as read in the rehearsal of 2026-12-16 (hashes shortened).
const activityBefore = () => ({
  a_order: { w1: true, projects: 3, customers: 4, migration_a: true, w2_documents: W2_ALL_KEYS.length, project_website: 2, inquiry_customer_column: true },
  a_prereqs: { bypassrls: true, can_act_as: true, named_admin: true, owns_the_six: true, reads_sources: true, staff_readable: true, auth_uid_reads_claims: true },
  a_tables: {}, a_rows: { activity_log: null }, a_policies: [], a_grants: {}, a_public_grants: { count: 0 }, a_functions: {}, a_triggers: [],
  a_table_triggers: { customer_contacts: ['customer_contacts_stamp:O'], customers: ['customers_stamp:O'], project_editors: ['project_editors_stamp:O'],
    project_published: ['project_website_published_stamp:O'], projects: ['projects_stamp:O'],
    staff_profiles: ['g5a_staff_website_guard:A', 'r4_staff_website_record:A', 'sync_inquiry_assignee_directory:O'] },
  a_checks: [], a_realtime: [],
  a_structure: { table: 'd41d8cd98f00b204e9800998ecf8427e', triggers: 'd41d8cd98f00b204e9800998ecf8427e', functions: 'd41d8cd98f00b204e9800998ecf8427e' },
  a_acl: { tables: {}, columns: {}, functions: {} },
  a_other_tables: { md5: '3db4b633', count: 25 }, a_other_functions: { md5: 'd1235e2b', count: 66 }, a_other_relations: { md5: '9d878d24', count: 2 },
  a_roles: { roles: '4fde618b', memberships: 'ec1017e0' },
  a_schemas: { schemas: '2bd428f3', publications: '6034bd9d', default_rights: '36d3f6cd' },
  a_data: { 'public.customers': { md5: 'c', rows: 1 }, 'public.projects': { md5: 'b', rows: 2 } },
});
const activityAfter = () => {
  const b = activityBefore();
  const tt = Object.fromEntries(Object.entries(b.a_table_triggers).map(([t, l]) => [t, [...l, `${ACTIVITY_RECORDERS[t]}:O`].sort()]));
  return { ...b, ...activityExpected(), a_table_triggers: tt };
};
const activityOthers = (after) => ({
  w1: customersOthers(false).w1,
  w2: { ...customersOthers(false).w2, w2_triggers: { 'public.staff_profiles:A': 5, 'public.staff_profiles:O': after ? 2 : 1, 'braunwork_private.website_requests:A': 3 } },
  w3: w3Exact(),
  customers: customersAfter(),
});
const activityPre = () => ({ ...activityOthers(false), activity: activityBefore() });
const activityPost = () => ({ ...activityOthers(true), activity: activityAfter() });

test('A1 readiness: every earlier stage there (W3 and Customers exactly), nothing of A1 yet, what its own preflight needs in place; a second run stops here', () => {
  assert.deepEqual(activityReadiness(activityBefore(), customersAfter(), w3Exact()), []);
  const bad = (change, match, changeCust = () => {}, changeW3 = () => {}) => {
    const s = activityBefore();
    const c = customersAfter();
    const w3 = w3Exact();
    change(s);
    changeCust(c);
    changeW3(w3);
    const problems = activityReadiness(s, c, w3);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.a_order.migration_a = false; }, /Migration A is not applied/);
  bad((s) => { s.a_order.w1 = false; }, /W1 is not applied/);
  bad((s) => { s.a_order.w2_documents = 2; }, /W2 is not applied/);
  bad((s) => { s.a_order.projects = 2; }, /Projects is not applied/);
  bad((s) => { s.a_order.project_website = 0; }, /project website side is not applied/);
  bad((s) => { s.a_order.customers = 3; }, /Customers is not applied/);
  bad((s) => { s.a_order.inquiry_customer_column = false; }, /Customers is not applied/);
  bad(() => {}, /W3 is not applied here exactly/, () => {}, (w3) => { w3.w3_fields_rule.count = 2; });
  bad(() => {}, /Customers is not exactly as designed here: c_policies/, (c) => { c.c_policies.pop(); });
  bad(() => {}, /Customers is not exactly as designed here: c_acl/, (c) => { c.c_acl.tables.customers = '{postgres=arwdDxtm/postgres,anon=r/postgres}'; });
  assert.ok(activityReadiness(activityBefore(), undefined, w3Exact()).some((p) => /Customers is not exactly as designed/.test(p)));
  // Anything of A1 already there.
  bad((s) => { s.a_tables.activity_log = { owner: 'postgres', rls: true, forced: false }; }, /activity_log already exists/);
  bad((s) => { s.a_rows.activity_log = 0; }, /can already be counted/);
  bad((s) => { s.a_functions['braunwork_private.activity_stray()'] = {}; }, /an activity_\* function already exists: braunwork_private\.activity_stray\(\)/);
  bad((s) => { s.a_triggers = ['customers:activity_customers_record:O']; }, /an activity_\* trigger already exists/);
  bad((s) => { s.a_checks = ['activity_log_target_check:true']; }, /a rule, policy or right of the activity table already exists/);
  bad((s) => { s.a_grants = { 'anon on activity_log': {} }; }, /a rule, policy or right/);
  bad((s) => { s.a_acl.functions['public.activity_list(text, integer, integer)'] = ''; }, /a right on an A1 object already exists/);
  bad((s) => { delete s.a_acl; }, /a right on an A1 object already exists \(or could not be read\)/);
  bad((s) => { delete s.a_table_triggers.customers; }, /trigger lists of the six tables could not be read/);
  bad((s) => { s.a_table_triggers.projects = null; }, /trigger lists of the six tables could not be read/);
  // What A1's own preflight and the checks after it rely on.
  bad((s) => { s.a_prereqs.owns_the_six = false; }, /does not own all six tables/);
  bad((s) => { s.a_prereqs.bypassrls = false; }, /may not bypass row-level security/);
  bad((s) => { s.a_prereqs.reads_sources = false; }, /cannot read the website events/);
  bad((s) => { s.a_prereqs.staff_readable = false; }, /cannot read their own staff profile/);
  bad((s) => { s.a_prereqs.named_admin = false; }, /no active administrator with a name/);
  bad((s) => { delete s.a_prereqs.named_admin; }, /no active administrator with a name/);
  bad((s) => { s.a_prereqs.auth_uid_reads_claims = false; }, /recognise nobody/);
  bad((s) => { s.a_prereqs.can_act_as = false; }, /cannot act as the API roles/);
  bad((s) => { s.a_data = {}; }, /stored rows could not be read/);
  bad((s) => { delete s.a_other_relations; }, /a_other_relations could not be read/);
  bad((s) => { delete s.a_roles; }, /a_roles could not be read/);
  bad((s) => { s.a_schemas.default_rights = null; }, /a_schemas could not be read/);
  assert.deepEqual(activityReadiness(undefined, customersAfter(), w3Exact()), ['the activity snapshot could not be read']);
  assert.deepEqual(activityReadiness({}, customersAfter(), w3Exact()), ['the activity snapshot could not be read']);
  // The state after the change is itself "not ready": a second run stops here (as the rehearsal showed).
  const second = activityReadiness(activityAfter(), customersAfter(), w3Exact());
  for (const match of [/activity_log already exists/, /can already be counted/, /activity_\* function already exists/, /activity_\* trigger already exists/, /A1 object already exists/]) {
    assert.ok(second.some((p) => match.test(p)), String(match));
  }
});

test('A1: stored rows compared table by table (counts and hashes only); trigger lists of the six tables: the ones before plus the recorder', () => {
  assert.deepEqual(activityDataChanges(activityPre(), activityPre()), []);
  const post = activityPre();
  post.activity.a_data['public.projects'].md5 = 'changed';
  assert.deepEqual(activityDataChanges(activityPre(), post), ['public.projects: {"md5":"b","rows":2} → {"md5":"changed","rows":2}']);
  assert.deepEqual(activityDataChanges(undefined, activityPre()), ['the stored rows could not be read']);
  const before = activityBefore().a_table_triggers;
  assert.deepEqual(activityTableTriggerProblems(before, activityAfter().a_table_triggers), []);
  assert.match(activityTableTriggerProblems(before, before).join(), /customer_contacts are not the ones before plus activity_customer_contacts_record/);
  const disabled = activityAfter().a_table_triggers;
  disabled.projects = disabled.projects.map((t) => t.replace('activity_projects_record:O', 'activity_projects_record:D'));
  assert.match(activityTableTriggerProblems(before, disabled).join(), /the triggers of projects/);
  const extra = activityAfter().a_table_triggers;
  extra.staff_profiles.push('gate_extra:O');
  assert.match(activityTableTriggerProblems(before, extra).join(), /the triggers of staff_profiles/);
  assert.ok(activityTableTriggerProblems(before, undefined).some((p) => /could not be read afterwards/.test(p)));
});

test('judging A1 from outside: one table without rights, ten functions, eight triggers, one more trigger on each of six tables, all as designed; everything else as before', () => {
  // As designed: nobody has any right on the table or its sequence; only signed-in people may run the read function.
  assert.deepEqual(Object.keys(ACTIVITY_GRANTS).sort(), ['anon on activity_log', 'authenticated on activity_log', 'braunwork_function_owner on activity_log', 'service_role on activity_log']);
  for (const g of Object.values(ACTIVITY_GRANTS)) assert.deepEqual(g, { table: [], columns: [], sequence: [] });
  assert.deepEqual({ ...ACTIVITY_TABLE_SECURITY.activity_log }, { owner: 'postgres', rls: true, forced: false });
  assert.equal(Object.keys(ACTIVITY_FUNCTIONS).length, 10);
  assert.deepEqual(Object.entries(ACTIVITY_FUNCTIONS).filter(([, f]) => !f.security_definer).map(([sig]) => sig), ['braunwork_private.activity_log_guard()']);
  assert.deepEqual(Object.entries(ACTIVITY_FUNCTIONS).filter(([, f]) => f.authenticated).map(([sig]) => sig), ['public.activity_list(text, integer, integer)']);
  for (const f of Object.values(ACTIVITY_FUNCTIONS)) assert.ok(!f.anon && !f.service_role && !f.braunwork_function_owner && !f.public && f.search_path_empty && f.owner === 'postgres');
  assert.equal(ACTIVITY_TRIGGERS.length, 8);
  assert.equal(ACTIVITY_CHECKS.length, 9);
  assert.deepEqual(Object.keys(ACTIVITY_RECORDERS).sort(), ['customer_contacts', 'customers', 'project_editors', 'project_published', 'projects', 'staff_profiles']);
  assert.deepEqual({ ...ACTIVITY_ACL.tables }, { activity_log: '{postgres=arwdDxtm/postgres}', activity_log_id_seq: '{postgres=rwU/postgres}' });
  assert.equal(ACTIVITY_ACL.functions['public.activity_list(text, integer, integer)'], '{postgres=X/postgres,authenticated=X/postgres}');

  assert.deepEqual(judgeActivity(activityPre(), activityPost()), []);
  // A real staff action right after the COMMIT writes a record: evidence, not a problem.
  const busy = activityPost();
  busy.activity.a_rows.activity_log = 2;
  assert.deepEqual(judgeActivity(activityPre(), busy), []);
  const bad = (change, match) => {
    const a = activityPre();
    const b = activityPost();
    change(b, a);
    const problems = judgeActivity(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  // Everything else as before.
  for (const k of ACTIVITY_GATE_UNCHANGED) bad((b) => { b.activity[k] = { changed: true }; }, new RegExp(`${k} differs`));
  bad((b) => { delete b.activity.a_other_tables; }, /a_other_tables differs/);
  bad((b) => { b.w1.V5 = { bypassrls: false }; }, /V5 differs/);
  bad((b) => { b.w2.w2_functions.f.md5 = 'x'; }, /w2_functions differs/);
  bad((b) => { b.w3.w3_two_functions = {}; }, /w3_two_functions differs/);
  bad((b) => { b.w2.w2_triggers['public.staff_profiles:O'] = 1; }, /w2_triggers: .*one more on staff_profiles/);
  bad((b) => { b.w2.w2_triggers['public.staff_profiles:A'] = 6; }, /w2_triggers: /);
  bad((b) => { b.activity.a_table_triggers.customers = ['customers_stamp:O']; }, /the triggers of customers are not the ones before plus activity_customers_record/);
  // What A1 adds.
  bad((b) => { b.activity.a_tables.activity_log.forced = true; }, /a_tables is not as designed/);
  bad((b) => { b.activity.a_policies = ['p']; }, /a_policies is not as designed/);
  bad((b) => { b.activity.a_grants['anon on activity_log'].table = ['SELECT']; }, /a_grants is not as designed/);
  bad((b) => { b.activity.a_grants['service_role on activity_log'].sequence = ['USAGE']; }, /a_grants is not as designed/);
  bad((b) => { b.activity.a_public_grants.count = 1; }, /a_public_grants is not as designed/);
  bad((b) => { b.activity.a_functions['public.activity_list(text, integer, integer)'].anon = true; }, /a_functions is not as designed/);
  bad((b) => { b.activity.a_functions['braunwork_private.activity_log_guard()'].security_definer = true; }, /a_functions is not as designed/);
  bad((b) => { b.activity.a_triggers.pop(); }, /a_triggers is not as designed/);
  bad((b) => { b.activity.a_checks.pop(); }, /a_checks is not as designed/);
  bad((b) => { b.activity.a_realtime = ['supabase_realtime']; }, /a_realtime is not as designed/);
  bad((b) => { b.activity.a_structure.functions = 'different'; }, /a_structure is not as designed/);
  bad((b) => { b.activity.a_acl.tables.activity_log = '{postgres=arwdDxtm/postgres,authenticator=r/postgres}'; }, /a_acl is not as designed/);
  bad((b) => { b.activity.a_rows = { activity_log: null }; }, /activity records could not be counted/);
  bad((b, a) => { a.activity.a_tables.activity_log = {}; }, /before the change: public\.activity_log already exists/);
  assert.ok(judgeActivity(undefined, undefined).length >= 2);
});

test('A1 check inside the transaction: the pinned file unchanged, read-only blocks added after BEGIN and right before the COMMIT, pinned', () => {
  const M = CUSTOMER_COMPOSE_MARKS;
  const file = bytes('activity').toString('utf8');
  const snap = fs.readFileSync(path.join(REPO, 'tools/shared-db/sql/activity_snapshot.sql'), 'utf8');
  const gate = fs.readFileSync(path.join(REPO, 'tools/shared-db/sql/activity_gate.sql'), 'utf8');
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  assert.deepEqual(activityComposeProblems(), []);
  const apply = composeActivity('apply').toString('utf8');
  const dry = composeActivity('dry').toString('utf8');
  assert.equal(sha(Buffer.from(apply)), ACTIVITY_COMPOSED.apply);
  assert.equal(sha(Buffer.from(dry)), ACTIVITY_COMPOSED.dry);
  const count = (t, s) => t.split('\n').filter((l) => l === s).length;
  assert.deepEqual([count(apply, M.before), count(apply, M.gate), count(apply, M.end)], [1, 1, 2]);
  const strip = (t) => {
    const out = [];
    let skip = false;
    for (const l of t.split('\n')) {
      if (l === M.before || l === M.gate) { skip = true; continue; }
      if (skip) { if (l === M.end) skip = false; continue; }
      out.push(l);
    }
    return out.join('\n');
  };
  assert.equal(strip(apply), file);
  assert.equal(sha(Buffer.from(strip(apply))), CHANGES.activity.sha256);
  const A = apply.split('\n');
  const D = dry.split('\n');
  assert.equal(A[A.indexOf('BEGIN;') + 3], M.before);
  const commitAt = A.indexOf(CHANGES.activity.commitText);
  assert.equal(A[commitAt - 1], M.end);
  assert.ok(A.indexOf(M.gate) > A.indexOf("NOTIFY pgrst, 'reload schema';"));
  assert.equal(A.length, D.length);
  assert.deepEqual(A.map((l, i) => (l === D[i] ? null : i)).filter((i) => i !== null), [commitAt]);
  assert.equal(D[commitAt], 'ROLLBACK;');
  assert.ok(!D.some((l) => /^\s*COMMIT\b/i.test(l)));
  // The added blocks only read.
  const added = [];
  let inBlock = false;
  for (const l of A) {
    if (l === M.before || l === M.gate) { inBlock = true; continue; }
    if (l === M.end) { inBlock = false; continue; }
    if (inBlock) added.push(l);
  }
  const addedText = added.join('\n');
  const gateBody = gate.replace(/\r\n/g, '\n').trimEnd();
  assert.ok(addedText.includes(gateBody));
  const statements = addedText.replace(gateBody, 'DO $a1gate$ (the check)').split(/(?<=\\gset a1gate_quiet_|;)\n/).map((s) => s.trim()).filter(Boolean);
  for (const s of statements) assert.match(s, /^(SELECT set_config\(|SET LOCAL search_path = pg_catalog;|DO \$a1gate\$ \(the check\))/, s.slice(0, 120));
  assert.equal((addedText.match(/set_config\(/g) ?? []).length, (addedText.match(/, true\) AS a1gate( FROM \(| \\gset a1gate_quiet_)/g) ?? []).length);
  const gateCode = gate.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.doesNotMatch(gateCode.replace(/'[^']*'/g, "''"), /\b(INSERT|UPDATE|DELETE|ALTER|GRANT|REVOKE|CREATE|DROP|TRUNCATE|COMMIT|ROLLBACK|set_config|EXECUTE|PERFORM)\b/i);
  assert.match(gateCode, new RegExp(`RAISE EXCEPTION '${ACTIVITY_GATE_ERROR} %'`));
  assert.match(gateCode, new RegExp(`RAISE NOTICE '${ACTIVITY_GATE_NOTICE}'`));
  // The check's key lists are the runner's; the expected values in the script are the ones the look from outside uses.
  const lists = [...gate.matchAll(/FOREACH v_key IN ARRAY ARRAY\[([^\]]+)\]/g)].map((m) => [...m[1].matchAll(/'(a_\w+)'/g)].map((x) => x[1]));
  assert.deepEqual(lists, [[...ACTIVITY_GATE_EXACT], [...ACTIVITY_GATE_UNCHANGED]]);
  const expected = { ...activityExpected(), a_table_triggers: Object.fromEntries(Object.entries(ACTIVITY_RECORDERS).map(([t, f]) => [t, `${f}:O`])) };
  assert.deepEqual(Object.keys(activityExpected()).sort(), [...ACTIVITY_GATE_EXACT].sort());
  for (const k of [...ACTIVITY_GATE_EXACT, 'a_table_triggers']) {
    const re = new RegExp(`^SELECT set_config\\('a1gate_expect\\.${k}', '(.*)', true\\) AS a1gate`);
    const line = A.find((l) => re.test(l));
    assert.ok(line, k);
    assert.deepEqual(JSON.parse(re.exec(line)[1].replaceAll("''", "'")), expected[k], k);
  }
  const stmts = snapshotStatements(snap, 'a');
  for (const k of [...ACTIVITY_GATE_EXACT, ...ACTIVITY_GATE_UNCHANGED, 'a_table_triggers']) {
    assert.ok(stmts[k], k);
    assert.ok(apply.includes(`FROM (\n${stmts[k]}\n) AS s(k, v)`), k);
  }
  assert.equal(apply.split(`FROM (\n${stmts.a_acl}\n)`).length - 1, 1, 'a_acl only after the change');
  assert.equal(apply.split(`FROM (\n${stmts.a_roles}\n)`).length - 1, 2, 'a_roles before and after');
  assert.equal(apply.split(`FROM (\n${stmts.a_table_triggers}\n)`).length - 1, 2, 'a_table_triggers before and after');
  assert.ok(!apply.includes(stmts.a_data), 'the row hashes of every table are not part of the transaction');
  assert.throws(() => composeActivity('apply', { fileBytes: Buffer.from(`${file}\n`) }), /not the pinned file/);
  assert.throws(() => composeActivity('other'), /unknown kind/);
  assert.throws(() => composeActivity('apply', { snapshotText: snap.replace(/^SELECT 'a_acl',/m, "SELECT 'a_aclx',") }), /has no a_acl/);
  assert.equal(activityComposeProblems((k) => composeActivity(k, { gateText: gate.replace('check passed', 'check ok') })).length, 2);
  // The Customers scripts did not change with the shared code.
  assert.deepEqual(customersComposeProblems(), []);
  // judging: the check's NOTICE is required, and its error stops the run before the COMMIT.
  const ok = (stdout, stderr = '', status = 0) => ({ stdout, stderr, status });
  const passed = `psql:<stdin>:900: NOTICE:  ${ACTIVITY_GATE_NOTICE}\n`;
  assert.deepEqual(judgeChange('apply', CHANGES.activity, ok('BEGIN\nDO\nCOMMIT\n', passed)), []);
  assert.deepEqual(judgeChange('dry', CHANGES.activity, ok('BEGIN\nDO\nROLLBACK\n', passed)), []);
  assert.match(judgeChange('apply', CHANGES.activity, ok('BEGIN\nDO\nCOMMIT\n')).join(), /NOTICE missing: A1 pre-commit check passed/);
  const refused = judgeChange('apply', CHANGES.activity, ok('BEGIN\nDO\n', `psql:<stdin>:901: ERROR:  ${ACTIVITY_GATE_ERROR} a_acl is not as designed: {}\n`, 3));
  assert.ok(refused.some((p) => p.includes(ACTIVITY_GATE_ERROR)), JSON.stringify(refused));
});

test('A1 after the COMMIT: whether the change is there, and the recovery report (nothing undone, the switch stays off)', () => {
  assert.equal(activityCommitted(activityAfter(), null), 'yes');
  assert.equal(activityCommitted(activityBefore(), { exit: 0, lastTag: 'COMMIT' }), 'no');
  assert.equal(activityCommitted(undefined, { exit: 0, lastTag: 'COMMIT' }), 'yes');
  assert.equal(activityCommitted(undefined, { exit: 3, lastTag: null }), 'unknown');
  const half = activityAfter();
  half.a_triggers = half.a_triggers.slice(1);
  assert.equal(activityCommitted(half, null), 'unknown');

  const yes = activityRecoveryReport({ when: 'T', committed: 'yes', records: 0, problems: ['va_stored: x'] });
  assert.match(yes, /IS COMMITTED/);
  assert.match(yes, /va_stored: x/);
  assert.match(yes, /Activity records stored: 0\./);
  assert.match(yes, /stays switched OFF/);
  assert.match(yes, /ACTIVITY_ENABLED/);
  assert.match(yes, /Nothing was undone automatically/);
  assert.match(yes, /a1_activity_log_rollback\.sql/);
  assert.match(yes, /BEFORE any W1, P1, P2 or C1 rollback/);
  assert.match(yes, /separate approval/);
  const no = activityRecoveryReport({ when: 'T', committed: 'no', problems: [`${ACTIVITY_GATE_ERROR} a_acl is not as designed`] });
  assert.match(no, /NOT committed/);
  assert.match(no, /Nothing needs undoing/);
  assert.doesNotMatch(no, /a1_activity_log_rollback/);
  const unknown = activityRecoveryReport({ when: 'T', committed: 'unknown' });
  assert.match(unknown, /NOT KNOWN/);
  assert.match(unknown, /--from=P18/);
  assert.match(unknown, /\(no details recorded\)/);
  for (const r of [yes, no, unknown]) assert.doesNotMatch(r, /=\s*true|set it to true/i);
});

test('judging the A1 checks: exact answers and exactly the expected refusals, with and without a staff member; nothing kept', () => {
  const E = ACTIVITY_VERIFY_ERRORS;
  // As in the rehearsal of 2026-12-16 (one administrator and one staff member).
  const withStaff = () => ({ status: 0, values: {
    va_people: { admin: true, staff: true }, va_admin_project: { made: true, edited: 1 }, va_admin_customer: { made: true, edited: 1 },
    va_admin_list: { current_names: true, actor_is_admin: true, project_status: 1, project_created: 1, project_renamed: 1, customer_created: 1, customer_renamed: 1, customer_archived: 1 },
    va_admin_search: { project: 3, customer: 0 }, va_server_rename: { rows: 1 }, va_server_restore: { rows: 1 }, va_direct: { rows: 1 },
    va_stored: { staff: 2, project: 4, customer: 3, no_names: true, no_labels: true, contacts_recorded: 0 },
    va_actors: { direct: true, own_sign_in: true, header_admin: true, header_nobody: true, staff_label_kept: true }, va_name_back: { same: true } },
  errors: [E.paging, E.deniedTable, E.deniedList, E.deniedTable, E.triggersOnly, E.noChange, E.noChange, E.adminsOnly, E.adminsOnly, E.deniedList] });
  const adminOnly = () => {
    const v = withStaff();
    v.values.va_people.staff = false;
    v.errors.splice(7, 1);
    return v;
  };
  assert.equal(withStaff().errors.length, 10);
  assert.deepEqual(judgeActivityVerify(withStaff(), 5, 5), []);
  assert.deepEqual(judgeActivityVerify(adminOnly(), 0, 0), []);
  assert.ok(judgeActivityVerify({ ...adminOnly(), errors: withStaff().errors }, 0, 0).some((p) => /refusals: /.test(p)));
  const bad = (make, change, match, before = 0, after = 0) => {
    const v = make();
    change(v);
    const problems = judgeActivityVerify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad(withStaff, (v) => { v.status = 3; }, /psql exit 3/);
  bad(withStaff, (v) => { v.values.va_people.admin = false; }, /no active administrator/);
  bad(withStaff, (v) => { delete v.values.va_people; }, /no active administrator/);
  bad(withStaff, (v) => { delete v.values.va_people.staff; }, /no active administrator/);
  // A name in a project or customer record (Option B), a label, a contact detail: refused.
  bad(withStaff, (v) => { v.values.va_stored.no_names = false; }, /va_stored/);
  bad(withStaff, (v) => { v.values.va_stored.no_labels = false; }, /va_stored/);
  bad(withStaff, (v) => { v.values.va_stored.contacts_recorded = 1; }, /va_stored/);
  bad(withStaff, (v) => { v.values.va_admin_list.current_names = false; }, /va_admin_list/);
  bad(withStaff, (v) => { v.values.va_admin_list.actor_is_admin = false; }, /va_admin_list/);
  bad(withStaff, (v) => { v.values.va_admin_search.customer = 1; }, /va_admin_search/);
  // Who acted: the own sign-in, the server header only for an active administrator, a direct change.
  bad(withStaff, (v) => { v.values.va_actors.header_nobody = false; }, /va_actors/);
  bad(withStaff, (v) => { v.values.va_actors.header_admin = false; }, /va_actors/);
  bad(withStaff, (v) => { v.values.va_actors.direct = false; }, /va_actors/);
  bad(withStaff, (v) => { v.values.va_name_back.same = false; }, /va_name_back/);
  bad(withStaff, (v) => { v.values.va_server_rename.rows = 0; }, /va_server_rename/);
  bad(withStaff, (v) => { v.errors.pop(); }, /refusals: /);
  bad(withStaff, (v) => { v.errors[4] = E.noChange; }, /refusals: /);
  bad(withStaff, (v) => { v.errors = []; }, /refusals: /);
  bad(withStaff, () => {}, /activity records before the checks: 0, after them: 1/, 0, 1);
  bad(withStaff, () => {}, /activity records before the checks: null/, null, null);
  assert.ok(judgeActivityVerify(undefined, undefined, undefined).length >= 2);
});

test('A1 SQL and its checks: one transaction; no right for anyone except running the read function; the rollback refuses once a record exists; the checks file names nobody', () => {
  const sqlText = bytes('activity').toString('utf8');
  assert.ok(!sqlText.includes('\r'));
  const lines = sqlText.split('\n');
  assert.equal(lines.filter((l) => l === 'BEGIN;').length, 1);
  assert.equal(lines[CHANGES.activity.commitLine - 1], CHANGES.activity.commitText);
  assert.equal(lines.filter((l) => /^COMMIT\b/.test(l)).length, 1);
  // The only GRANT: signed-in people may run the read function.
  assert.deepEqual(lines.filter((l) => /^GRANT\b/.test(l)), ['GRANT EXECUTE ON FUNCTION public.activity_list(text, integer, integer) TO authenticated;']);
  assert.match(sqlText, /^REVOKE ALL ON TABLE public\.activity_log FROM PUBLIC, anon, authenticated, service_role, braunwork_function_owner;$/m);
  assert.match(sqlText, /^REVOKE ALL ON SEQUENCE public\.activity_log_id_seq FROM PUBLIC, anon, authenticated, service_role, braunwork_function_owner;$/m);
  // On the six existing tables: exactly one new trigger each, nothing else.
  assert.deepEqual(lines.filter((l) => /^CREATE TRIGGER activity_\w+_record$/.test(l)).map((l) => l.replace('CREATE TRIGGER ', '')).sort(), Object.values(ACTIVITY_RECORDERS).sort());
  assert.ok(!/^ALTER TABLE public\.(staff_profiles|project_editors|projects|project_published|customers|customer_contacts)\b/m.test(sqlText));
  const rollback = fs.readFileSync(path.join(REPO, 'backend/sql/a1_activity_log_rollback.sql'), 'utf8');
  assert.match(rollback, /RAISE EXCEPTION 'A1 rollback refused: % activity record\(s\) are stored\. This script never deletes them\.'/);
  assert.ok(!/\bDELETE FROM\b|\bTRUNCATE\b/i.test(rollback.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n')));

  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify_activity.sql'), 'utf8').replace(/\r\n/g, '\n');
  const vcode = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.equal(vcode.split('SET LOCAL ROLE ').length - 1, vcode.split('RESET ROLE;').length - 1);
  assert.deepEqual([...v.matchAll(/-- EXPECTED error (\d+):/g)].map((m) => Number(m[1])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  // IDs and the administrator's name stay in psql variables; printed lines carry counts and yes/no only.
  for (const line of vcode.split('\n').filter((l) => l.includes('set_config('))) assert.match(line, / \\gset va_quiet_$/, line);
  for (const line of vcode.split('\n').filter((l) => /\bfull_name AS va_admin_name\b/.test(l))) assert.match(line, / \\gset$/, line);
  for (const line of vcode.split('\n').filter((l) => /^SELECT 'va_\w+'/.test(l))) assert.match(line, /^SELECT 'va_\w+', jsonb_build_object\(/, line);
  // It changes only rows it made itself, and the administrator's name, which it puts back.
  const updates = [...vcode.matchAll(/UPDATE public\.\w+ SET [^;]*? WHERE \w+ = :'(\w+)'/g)];
  assert.equal(updates.length, [...vcode.matchAll(/UPDATE public\./g)].length);
  for (const m of updates) assert.ok(['va_project', 'va_customer'].includes(m[1]), m[0]);
  assert.ok(!/INSERT INTO public\.(inquiries|staff_profiles|customers)\b/.test(vcode));
  assert.equal(Object.keys(ACTIVITY_VERIFY_ERRORS).length, 6);
});

// ---- Inquiry email (M2): P20/P21 ----

// sql/m2_snapshot.sql before M2 (shape as read in the rehearsal of 2026-12-17; the three changed tables shortened).
const m2Before = () => ({
  m_order: { w1: true, activity: true, projects: 3, customers: 4, migration_a: true, w2_documents: W2_ALL_KEYS.length, project_website: 2, activity_triggers: 8, inquiry_customer_column: true },
  m_prereqs: { roles: true, bypassrls: true, can_act_as: true, active_admin: true, gmail_tables: true, owns_the_three: true, staff_readable: true, auth_uid_reads_claims: true, migration_a_functions: true },
  m_tables: {}, m_rows: Object.fromEntries(M2_NEW_TABLES.map((t) => [t, null])), m_policies: [], m_grants: {}, m_public_grants: { count: 0 }, m_functions: {},
  m_triggers: [], m_checks: [], m_realtime: [],
  m_structure: { tables: 'd41d8cd98f00b204e9800998ecf8427e', functions: 'd41d8cd98f00b204e9800998ecf8427e' },
  m_acl: { tables: {}, columns: {}, functions: {} },
  m_new_values: Object.fromEntries(M2_ALTERED_TABLES.map((t) => [t, null])),
  m_altered: {
    'public.inquiry_messages': { columns: { id: 'uuid|true|gen_random_uuid()|', direction: 'text|true||' }, constraints: { inquiry_messages_pkey: 'PRIMARY KEY (id)|true' },
      indexes: { inquiry_messages_pkey: 'CREATE UNIQUE INDEX inquiry_messages_pkey ON public.inquiry_messages USING btree (id)' }, kept: 'k1' },
    'public.inquiry_attachments': { columns: { id: 'uuid|true|gen_random_uuid()|', gmail_attachment_id: 'text|true||' }, constraints: { inquiry_attachments_pkey: 'PRIMARY KEY (id)|true' },
      indexes: {}, kept: 'k2' },
    'braunwork_private.inquiry_confirmation_emails': { columns: { id: 'uuid|true||', status: 'text|true||' },
      constraints: { inquiry_confirmation_sent_state: 'CHECK (old)|true', inquiry_confirmation_emails_pkey: 'PRIMARY KEY (id)|true' }, indexes: {}, kept: 'k3' },
  },
  m_other_tables: { md5: '1a', count: 21 }, m_other_functions: { md5: '2b', count: 76 }, m_other_relations: { md5: '3c', count: 3 },
  m_roles: { roles: '4d', memberships: '5e' }, m_schemas: { schemas: '6f', publications: '70', default_rights: '81' },
  m_data: { 'public.inquiries': { md5: 'a', rows: 3 }, 'public.inquiry_messages': { md5: 'b', rows: 5 } },
});
// Customers as read once A1 is there (A1's recorders on two of its tables).
const customersAfterA1 = () => ({ ...customersAfter(), ...customersExpectedAfterA1() });
const m2After = () => {
  const b = m2Before();
  const want = m2Expected();
  delete want.m_altered_delta;
  return { ...b, ...want, m_altered: m2AlteredAfter(b.m_altered) };
};
const m2Pre = () => ({ ...activityOthers(true), customers: customersAfterA1(), activity: activityAfter(), m2: m2Before() });
const m2Post = () => ({ ...activityOthers(true), customers: customersAfterA1(), activity: activityAfter(), m2: m2After() });

test('M2 readiness: every earlier stage there (W3, Customers and A1 exactly), nothing of M2 yet, the three tables in their state before it; a second run stops here', () => {
  assert.deepEqual(m2Readiness(m2Before(), activityAfter(), customersAfterA1(), w3Exact()), []);
  const bad = (change, match, changeAct = () => {}) => {
    const s = m2Before();
    const act = activityAfter();
    change(s);
    changeAct(act);
    const problems = m2Readiness(s, act, customersAfterA1(), w3Exact());
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.m_order.migration_a = false; }, /Migration A is not applied/);
  bad((s) => { s.m_order.customers = 3; }, /Customers is not applied/);
  bad((s) => { s.m_order.activity = false; }, /activity history \(A1\) is not applied/);
  bad((s) => { s.m_order.activity_triggers = 7; }, /activity history \(A1\) is not applied/);
  bad(() => {}, /A1\) is not exactly as designed here: a_acl/, (a) => { a.a_acl.tables.activity_log = '{postgres=arwdDxtm/postgres,anon=r/postgres}'; });
  assert.ok(m2Readiness(m2Before(), activityAfter(), customersAfterA1(), { ...w3Exact(), w3_fields_rule: { count: 2 } }).some((p) => /W3 is not applied here exactly/.test(p)));
  assert.ok(m2Readiness(m2Before(), activityAfter(), undefined, w3Exact()).some((p) => /Customers is not exactly as designed/.test(p)));
  // Customers as before A1 (no recorders on its tables) is not the state M2 expects.
  assert.match(m2Readiness(m2Before(), activityAfter(), customersAfter(), w3Exact()).join(), /Customers is not exactly as designed here: c_triggers, c_structure/);
  // Anything of M2 already there.
  bad((s) => { s.m_tables['public.inbound_emails'] = {}; }, /an M2 table already exists: public\.inbound_emails/);
  bad((s) => { s.m_rows['public.inbound_emails'] = 0; }, /can already be counted/);
  bad((s) => { s.m_functions['public.reserve_email_reply(uuid)'] = {}; }, /an M2 function already exists/);
  bad((s) => { s.m_policies = ['p']; }, /a trigger, rule, policy or right of an M2 table already exists/);
  bad((s) => { s.m_acl.functions.x = ''; }, /a right on an M2 object already exists/);
  bad((s) => { s.m_new_values['public.inquiry_messages'] = 0; }, /a new M2 column already exists/);
  bad((s) => { s.m_altered['public.inquiry_messages'].columns.provider = 'text|false||'; }, /inquiry_messages already has the column\(s\) provider/);
  bad((s) => { s.m_altered['public.inquiry_attachments'].columns.gmail_attachment_id = 'text|false||'; }, /gmail_attachment_id is not a required text column/);
  bad((s) => { s.m_altered['public.inquiry_messages'].constraints.inquiry_messages_provider_check = 'CHECK (x)|true'; }, /already has the rule\(s\) or key\(s\) inquiry_messages_provider_check/);
  bad((s) => { delete s.m_altered['braunwork_private.inquiry_confirmation_emails'].constraints.inquiry_confirmation_sent_state; }, /does not have the rule\(s\) M2 replaces: inquiry_confirmation_sent_state/);
  bad((s) => { s.m_altered['public.inquiry_attachments'].indexes.inquiry_attachments_message_provider_attachment_key = 'x'; }, /already has the index\(es\)/);
  bad((s) => { delete s.m_altered['public.inquiry_messages']; }, /public\.inquiry_messages could not be read/);
  bad((s) => { s.m_altered['public.other'] = {}; }, /not exactly the three tables/);
  // What M2's own preflight and the checks after it rely on.
  bad((s) => { s.m_prereqs.owns_the_three = false; }, /does not own the three tables/);
  bad((s) => { s.m_prereqs.bypassrls = false; }, /may not bypass row-level security/);
  bad((s) => { s.m_prereqs.roles = false; }, /braunwork_function_owner, service_role or authenticated is missing/);
  bad((s) => { s.m_prereqs.migration_a_functions = false; }, /Migration A confirmation functions/);
  bad((s) => { s.m_prereqs.gmail_tables = false; }, /Gmail reply tables are missing/);
  bad((s) => { s.m_prereqs.active_admin = false; }, /no active administrator/);
  bad((s) => { s.m_prereqs.auth_uid_reads_claims = false; }, /recognise nobody/);
  bad((s) => { s.m_prereqs.can_act_as = false; }, /cannot act as the API roles/);
  bad((s) => { s.m_data = {}; }, /stored rows could not be read/);
  bad((s) => { delete s.m_other_functions; }, /m_other_functions could not be read/);
  bad((s) => { s.m_schemas.default_rights = null; }, /m_schemas could not be read/);
  assert.deepEqual(m2Readiness(undefined, activityAfter(), customersAfterA1(), w3Exact()), ['the M2 snapshot could not be read']);
  assert.deepEqual(m2Readiness({}, activityAfter(), customersAfterA1(), w3Exact()), ['the M2 snapshot could not be read']);
  // The state after the change is itself "not ready": a second run stops here.
  const second = m2Readiness(m2After(), activityAfter(), customersAfterA1(), w3Exact());
  for (const match of [/an M2 table already exists/, /can already be counted/, /an M2 function already exists/, /a new M2 column already exists/, /already has the column/, /already has the index/]) {
    assert.ok(second.some((p) => match.test(p)), String(match));
  }
});

test('M2: the three changed tables after it are exactly "before + the designed changes"; stored rows compared table by table', () => {
  const before = m2Before().m_altered;
  const after = m2AlteredAfter(before);
  assert.deepEqual(Object.keys(after).sort(), [...M2_ALTERED_TABLES].sort());
  // gmail_attachment_id becomes optional; the confirmation rule is replaced under the same name; nothing else of the table changes.
  assert.equal(after['public.inquiry_attachments'].columns.gmail_attachment_id, 'text|false||');
  assert.equal(after['braunwork_private.inquiry_confirmation_emails'].constraints.inquiry_confirmation_sent_state,
    M2_ALTERED_DELTA['braunwork_private.inquiry_confirmation_emails'].constraints.inquiry_confirmation_sent_state);
  assert.equal(after['public.inquiry_messages'].constraints.inquiry_messages_pkey, 'PRIMARY KEY (id)|true');
  for (const t of M2_ALTERED_TABLES) assert.equal(after[t].kept, before[t].kept);
  assert.deepEqual(Object.keys(after['public.inquiry_messages'].columns).sort(), ['direction', 'id', 'provider', 'provider_message_id', 'references_header', 'rfc_message_id']);
  assert.equal(m2AlteredAfter(undefined), null);
  const missingRule = m2Before().m_altered;
  delete missingRule['braunwork_private.inquiry_confirmation_emails'].constraints.inquiry_confirmation_sent_state;
  assert.equal(m2AlteredAfter(missingRule), null);
  assert.equal(m2AlteredAfter({ ...before, 'public.other': before['public.inquiry_messages'] }), null);
  assert.equal(m2AlteredAfter({ 'public.inquiry_messages': before['public.inquiry_messages'] }), null);
  // Stored rows: counts and hashes only.
  assert.deepEqual(m2DataChanges(m2Pre(), m2Pre()), []);
  const post = m2Pre();
  post.m2.m_data['public.inquiries'].rows = 4;
  assert.deepEqual(m2DataChanges(m2Pre(), post), ['public.inquiries: {"md5":"a","rows":3} → {"md5":"a","rows":4}']);
  assert.deepEqual(m2DataChanges(undefined, m2Pre()), ['the stored rows could not be read']);
});

test('judging M2 from outside: five tables, thirteen functions, two read policies, the three changed tables as designed; everything else as before', () => {
  // As designed: no right for anyone on the five tables, except reading two of them for signed-in people (the policies decide which rows).
  assert.equal(Object.keys(M2_GRANTS).length, 20);
  const readers = Object.entries(M2_GRANTS).filter(([, g]) => g.table.length || g.columns.length).map(([k, g]) => `${k}:${g.table.join()}`);
  assert.deepEqual(readers.sort(), ['authenticated on public.email_delivery_events:SELECT', 'authenticated on public.inbound_emails:SELECT']);
  assert.equal(Object.keys(M2_FUNCTIONS).length, 13);
  for (const f of Object.values(M2_FUNCTIONS)) assert.ok(f.security_definer && f.search_path_empty && !f.anon && !f.public && f.authenticated !== f.service_role);
  assert.deepEqual(Object.entries(M2_FUNCTIONS).filter(([, f]) => f.authenticated).map(([sig]) => sig.replace(/\(.*/, '')).sort(), ['public.decide_held_inbound_email', 'public.reserve_email_reply']);
  assert.deepEqual(Object.entries(M2_FUNCTIONS).filter(([, f]) => f.owner === 'braunwork_function_owner').map(([sig]) => sig.replace(/\(.*/, '')).sort(),
    ['public.claim_inquiry_confirmations_resend', 'public.complete_inquiry_confirmation_resend']);
  assert.equal(M2_ACL.functions['reserve_email_reply(uuid, uuid, uuid, text, text, text, text, text, text, text)'], '{postgres=X/postgres,authenticated=X/postgres}');
  assert.equal(M2_ACL.functions['claim_inquiry_confirmations_resend(integer, integer, text)'], '{braunwork_function_owner=X/braunwork_function_owner,service_role=X/braunwork_function_owner}');

  assert.deepEqual(judgeM2(m2Pre(), m2Post()), []);
  // A real email arriving right after the COMMIT is evidence, not a problem.
  const busy = m2Post();
  busy.m2.m_rows['public.inbound_emails'] = 1;
  assert.deepEqual(judgeM2(m2Pre(), busy), []);
  const bad = (change, match) => {
    const a = m2Pre();
    const b = m2Post();
    change(b, a);
    const problems = judgeM2(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  for (const k of M2_GATE_UNCHANGED) bad((b) => { b.m2[k] = { changed: true }; }, new RegExp(`${k} differs`));
  bad((b) => { b.w1.V5 = { bypassrls: false }; }, /V5 differs/);
  bad((b) => { b.w2.w2_triggers['public.staff_profiles:O'] = 9; }, /w2_triggers differs/);
  bad((b) => { b.w3.w3_two_functions = {}; }, /w3_two_functions differs/);
  bad((b) => { b.customers.c_policies = []; }, /Customers c_policies differs/);
  bad((b) => { b.activity.a_table_triggers.customers = []; }, /A1 a_table_triggers differs/);
  // The three changed tables: an extra column, a changed "kept" part, an extra rule or index, a dropped rule left in place.
  bad((b) => { b.m2.m_altered['public.inquiry_messages'].columns.extra = 'text|false||'; }, /not "before \+ the designed changes": public\.inquiry_messages/);
  bad((b) => { b.m2.m_altered['public.inquiry_attachments'].kept = 'other'; }, /public\.inquiry_attachments/);
  bad((b) => { b.m2.m_altered['braunwork_private.inquiry_confirmation_emails'].constraints.x = 'CHECK (true)|true'; }, /braunwork_private\.inquiry_confirmation_emails/);
  bad((b) => { b.m2.m_altered['public.inquiry_messages'].indexes.extra_idx = 'CREATE INDEX'; }, /public\.inquiry_messages/);
  bad((b) => { b.m2.m_altered['public.inquiry_messages'].constraints.inquiry_messages_provider_check = 'CHECK (other)|false'; }, /public\.inquiry_messages/);
  bad((b) => { delete b.m2.m_altered; }, /\(could not be read\)/);
  // What M2 adds.
  bad((b) => { b.m2.m_tables['public.inbound_emails'].forced = false; }, /m_tables is not as designed/);
  bad((b) => { b.m2.m_policies.pop(); }, /m_policies is not as designed/);
  bad((b) => { b.m2.m_grants['anon on public.inbound_emails'].table = ['SELECT']; }, /m_grants is not as designed/);
  bad((b) => { b.m2.m_functions['public.register_inquiry_reply_code(uuid, text)'].authenticated = true; }, /m_functions is not as designed/);
  bad((b) => { b.m2.m_triggers = ['t']; }, /m_triggers is not as designed/);
  bad((b) => { b.m2.m_checks.pop(); }, /m_checks is not as designed/);
  bad((b) => { b.m2.m_realtime = ['supabase_realtime']; }, /m_realtime is not as designed/);
  bad((b) => { b.m2.m_structure.functions = 'x'; }, /m_structure is not as designed/);
  bad((b) => { b.m2.m_acl.tables['public.inbound_emails'] = '{postgres=arwdDxtm/postgres,anon=r/postgres}'; }, /m_acl is not as designed/);
  bad((b) => { b.m2.m_new_values['public.inquiry_messages'] = 1; }, /m_new_values is not as designed/);
  bad((b) => { b.m2.m_rows = { 'public.inbound_emails': null }; }, /rows of the new tables could not be counted/);
  bad((b, a) => { a.m2.m_tables['public.inbound_emails'] = {}; }, /before the change: an M2 table already exists/);
  assert.ok(judgeM2(undefined, undefined).length >= 2);
});

test('M2 check inside the transaction: the pinned file unchanged, read-only blocks added after BEGIN and right before the COMMIT, pinned', () => {
  const M = CUSTOMER_COMPOSE_MARKS;
  const file = bytes('m2').toString('utf8');
  const snap = fs.readFileSync(path.join(REPO, 'tools/shared-db/sql/m2_snapshot.sql'), 'utf8');
  const gate = fs.readFileSync(path.join(REPO, 'tools/shared-db/sql/m2_gate.sql'), 'utf8');
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  assert.deepEqual(m2ComposeProblems(), []);
  const apply = composeM2('apply').toString('utf8');
  const dry = composeM2('dry').toString('utf8');
  assert.equal(sha(Buffer.from(apply)), M2_COMPOSED.apply);
  assert.equal(sha(Buffer.from(dry)), M2_COMPOSED.dry);
  const strip = (t) => {
    const out = [];
    let skip = false;
    for (const l of t.split('\n')) {
      if (l === M.before || l === M.gate) { skip = true; continue; }
      if (skip) { if (l === M.end) skip = false; continue; }
      out.push(l);
    }
    return out.join('\n');
  };
  assert.equal(strip(apply), file);
  const A = apply.split('\n');
  const D = dry.split('\n');
  assert.equal(A[A.indexOf('BEGIN;') + 3], M.before);
  const commitAt = A.indexOf(CHANGES.m2.commitText);
  assert.equal(A[commitAt - 1], M.end);
  assert.deepEqual(A.map((l, i) => (l === D[i] ? null : i)).filter((i) => i !== null), [commitAt]);
  assert.equal(D[commitAt], 'ROLLBACK;');
  assert.ok(!D.some((l) => /^\s*COMMIT\b/i.test(l)));
  // The check only reads, and its key lists are the runner's.
  const gateCode = gate.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.doesNotMatch(gateCode.replace(/'[^']*'/g, "''"), /\b(INSERT|UPDATE|DELETE|ALTER|GRANT|REVOKE|CREATE|DROP|TRUNCATE|COMMIT|ROLLBACK|set_config|EXECUTE|PERFORM)\b/i);
  assert.match(gateCode, new RegExp(`RAISE EXCEPTION '${M2_GATE_ERROR} %'`));
  assert.match(gateCode, new RegExp(`RAISE NOTICE '${M2_GATE_NOTICE}'`));
  const lists = [...gate.matchAll(/FOREACH v_key IN ARRAY ARRAY\[([^\]]+)\]/g)].map((m) => [...m[1].matchAll(/'(m_\w+)'/g)].map((x) => x[1]));
  assert.deepEqual(lists.slice(0, 2), [[...M2_GATE_EXACT], [...M2_GATE_UNCHANGED]]);
  const expected = m2Expected();
  for (const k of [...M2_GATE_EXACT, 'm_altered_delta']) {
    const re = new RegExp(`^SELECT set_config\\('m2gate_expect\\.${k}', '(.*)', true\\) AS m2gate`);
    const line = A.find((l) => re.test(l));
    assert.ok(line, k);
    assert.deepEqual(JSON.parse(re.exec(line)[1].replaceAll("''", "'")), expected[k], k);
  }
  const stmts = snapshotStatements(snap, 'm');
  for (const k of [...M2_GATE_EXACT, ...M2_GATE_UNCHANGED, 'm_altered']) assert.ok(apply.includes(`FROM (\n${stmts[k]}\n) AS s(k, v)`), k);
  assert.equal(apply.split(`FROM (\n${stmts.m_altered}\n)`).length - 1, 2, 'm_altered before and after');
  assert.ok(!apply.includes(stmts.m_data), 'the row hashes of every table are not part of the transaction');
  assert.throws(() => composeM2('apply', { fileBytes: Buffer.from(`${file}\n`) }), /not the pinned file/);
  assert.equal(m2ComposeProblems((k) => composeM2(k, { gateText: gate.replace('check passed', 'check ok') })).length, 2);
  // The earlier scripts did not change with the shared code.
  assert.deepEqual(customersComposeProblems(), []);
  assert.deepEqual(activityComposeProblems(), []);
  const ok = (stdout, stderr = '', status = 0) => ({ stdout, stderr, status });
  const passed = `psql:<stdin>:1400: NOTICE:  ${M2_GATE_NOTICE}\n`;
  assert.deepEqual(judgeChange('apply', CHANGES.m2, ok('BEGIN\nDO\nCOMMIT\n', passed)), []);
  assert.deepEqual(judgeChange('dry', CHANGES.m2, ok('BEGIN\nDO\nROLLBACK\n', passed)), []);
  assert.match(judgeChange('apply', CHANGES.m2, ok('BEGIN\nDO\nCOMMIT\n')).join(), /NOTICE missing: M2 pre-commit check passed/);
  const refused = judgeChange('apply', CHANGES.m2, ok('BEGIN\nDO\n', `psql:<stdin>:1401: ERROR:  ${M2_GATE_ERROR} m_acl is not as designed\n`, 3));
  assert.ok(refused.some((p) => p.includes(M2_GATE_ERROR)), JSON.stringify(refused));
});

test('M2 after the COMMIT: whether the change is there, and the recovery report (nothing undone, no setting changed)', () => {
  assert.equal(m2Committed(m2After(), null), 'yes');
  assert.equal(m2Committed(m2Before(), { exit: 0, lastTag: 'COMMIT' }), 'no');
  assert.equal(m2Committed(undefined, { exit: 0, lastTag: 'COMMIT' }), 'yes');
  assert.equal(m2Committed(undefined, { exit: 3, lastTag: null }), 'unknown');
  const half = m2After();
  delete half.m_tables['public.inbound_emails'];
  assert.equal(m2Committed(half, null), 'unknown');
  const yes = m2RecoveryReport({ when: 'T', committed: 'yes', rows: { 'public.inbound_emails': 0 }, problems: ['vm_stored: x'] });
  assert.match(yes, /IS COMMITTED/);
  assert.match(yes, /vm_stored: x/);
  assert.match(yes, /Rows in the new tables: \{"public\.inbound_emails":0\}/);
  assert.match(yes, /EMAIL_PROVIDER=resend/);
  assert.match(yes, /Do not set EMAIL_PROVIDER/);
  assert.match(yes, /Nothing was undone automatically/);
  assert.match(yes, /m2_inquiry_email_rollback\.sql/);
  assert.match(yes, /BEFORE any A1, C1, P2, P1 or W1 rollback/);
  assert.match(yes, /separate approval/);
  const no = m2RecoveryReport({ when: 'T', committed: 'no', problems: [`${M2_GATE_ERROR} m_acl`] });
  assert.match(no, /NOT committed/);
  assert.match(no, /Nothing needs undoing/);
  assert.doesNotMatch(no, /m2_inquiry_email_rollback/);
  const unknown = m2RecoveryReport({ when: 'T', committed: 'unknown' });
  assert.match(unknown, /NOT KNOWN/);
  assert.match(unknown, /--from=P20/);
  assert.match(unknown, /\(no details recorded\)/);
});

test('judging the M2 checks: exact answers and exactly the expected refusals, with and without a staff member; nothing kept', () => {
  const E = M2_VERIFY_ERRORS;
  const rows = () => Object.fromEntries(M2_NEW_TABLES.map((t) => [t, 0]));
  const withStaff = () => ({ status: 0, values: {
    vm_people: { admin: true, staff: true }, vm_existing: { messages: 0, attachments: 0, jobs: 0 }, vm_register: { done: true },
    vm_received: { attached: true, new: true, its_inquiry: true, held: true, held_without_inquiry: true, held_reason: 'unknown_code', message_resend: true },
    vm_admin_reads: { rows: 2 }, vm_staff_reads: { rows: 0 }, vm_reject: { no_message: true }, vm_event: { first: true }, vm_event_again: { second: false },
    vm_admin_events: { rows: 1 }, vm_reserve: { status: 'sending', new: true },
    vm_stored: { inbound_messages: 1, outbound_messages: 1, attempt_sent: true, rejected: true } },
  errors: [E.deniedRegister, E.adminsOnly, E.deniedInbound, E.decided, E.deniedReserve] });
  const adminOnly = () => {
    const v = withStaff();
    v.values.vm_people.staff = false;
    delete v.values.vm_staff_reads;
    v.errors.splice(1, 1);
    return v;
  };
  assert.deepEqual(judgeM2Verify(withStaff(), rows(), rows()), []);
  assert.deepEqual(judgeM2Verify(adminOnly(), rows(), rows()), []);
  const bad = (make, change, match, before = rows(), after = rows()) => {
    const v = make();
    change(v);
    const problems = judgeM2Verify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad(withStaff, (v) => { v.status = 3; }, /psql exit 3/);
  bad(withStaff, (v) => { v.values.vm_people.admin = false; }, /no active administrator/);
  bad(withStaff, (v) => { v.values.vm_existing.messages = 1; }, /vm_existing/);
  bad(withStaff, (v) => { v.values.vm_received.held_reason = 'other'; }, /vm_received/);
  bad(withStaff, (v) => { v.values.vm_staff_reads.rows = 2; }, /vm_staff_reads/);
  bad(adminOnly, (v) => { v.values.vm_staff_reads = { rows: 0 }; }, /vm_staff_reads appeared without a staff member/);
  bad(withStaff, (v) => { v.values.vm_event_again.second = true; }, /vm_event_again/);
  bad(withStaff, (v) => { v.values.vm_reserve.status = 'sent'; }, /vm_reserve/);
  bad(withStaff, (v) => { v.values.vm_stored.rejected = false; }, /vm_stored/);
  bad(withStaff, (v) => { v.errors.pop(); }, /refusals: /);
  bad(adminOnly, (v) => { v.errors = withStaff().errors; }, /refusals: /);
  bad(withStaff, () => {}, /before the checks: .*after them: .*keep nothing/, rows(), { ...rows(), 'public.inbound_emails': 1 });
  bad(withStaff, () => {}, /before the checks: null/, null, null);
  assert.ok(judgeM2Verify(undefined, undefined, undefined).length >= 2);
});

test('M2: the schema export after it lost exactly the pinned lines and gained the rehearsal\'s number of lines', () => {
  const expected = { removed: ['    gmail_attachment_id text NOT NULL,'], added: 3 };
  const before = 'a\n    gmail_attachment_id text NOT NULL,\nb\n';
  const after = 'a\n    gmail_attachment_id text,\nb\nc\nd\n';
  assert.deepEqual(m2SchemaDiffProblems(before, after, expected), []);
  assert.match(m2SchemaDiffProblems(before, `${after}e\n`, expected).join(), /gained 4 lines, the rehearsal 3/);
  assert.match(m2SchemaDiffProblems(before, after.replace('a\n', ''), { ...expected, added: 3 }).join(), /lost other lines than the designed ones/);
  // A line that appears twice must disappear twice to count twice.
  assert.match(m2SchemaDiffProblems(`${before}b\n`, after, expected).join(), /lost other lines/);
  assert.deepEqual(m2SchemaDiffProblems('', after), ['the schema exports before and after M2 could not be compared line by line']);
  assert.ok(Array.isArray(M2_SCHEMA_DIFF.removed) && Number.isInteger(M2_SCHEMA_DIFF.added));
});

test('M2 SQL and its checks: one transaction; the checks keep nothing and name nobody', () => {
  const sqlText = bytes('m2').toString('utf8');
  assert.ok(!sqlText.includes('\r'));
  const lines = sqlText.split('\n');
  assert.equal(lines.filter((l) => l === 'BEGIN;').length, 1);
  assert.equal(lines[CHANGES.m2.commitLine - 1], CHANGES.m2.commitText);
  assert.equal(lines.filter((l) => /^COMMIT\b/.test(l)).length, 1);
  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify_m2.sql'), 'utf8').replace(/\r\n/g, '\n');
  const vcode = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.match(vcode, /^BEGIN;$/m);
  assert.match(vcode.trim(), /ROLLBACK;$/);
  assert.ok(!/\bCOMMIT\b/i.test(vcode));
  assert.equal(vcode.split('SET LOCAL ROLE ').length - 1, vcode.split('RESET ROLE;').length - 1);
  assert.equal([...v.matchAll(/-- EXPECTED error/g)].length, Object.keys(M2_VERIFY_ERRORS).length);
  // No claim of real confirmation jobs or notices: the checks never take work from the running backend.
  assert.ok(!/\bclaim_inquiry_(confirmations_resend|notices)\b/.test(vcode));
  for (const line of vcode.split('\n').filter((l) => l.includes('set_config('))) assert.match(line, / \\gset vm_quiet_$/, line);
  for (const line of vcode.split('\n').filter((l) => /^SELECT 'vm_\w+'/.test(l))) assert.match(line, /^SELECT 'vm_\w+', jsonb_build_object\(/, line);
  assert.ok(!/INSERT INTO public\.(inquiries|staff_profiles|customers)\b/.test(vcode));
  assert.ok(!/\bUPDATE\b|\bDELETE\b/i.test(vcode.replace(/'[^']*'/g, "''")));
});

// ---- Build Journey (P3): P22/P23 ----

// sql/journey_snapshot.sql before the change (shape as read in the rehearsal of 2026-12-23; the long lists shortened).
const journeyBefore = () => ({
  j_function: { count: 1, owner: 'postgres', acl: '{postgres=X/postgres}', config: '{search_path=""}', security_definer: false, search_path_empty: true, volatility: 'v',
    returns: 'trigger', arguments: 0, api_roles_may_call: false, triggers: ['public.project_website:project_website_stamp:O'], md5: JOURNEY_FUNCTION_MD5.p2 },
  j_other_functions: { count: 2, md5: 'f' }, j_tables: { count: 31, md5: 't' }, j_roles: { md5: 'r' }, j_memberships: { md5: 'm' }, j_schema_rights: { md5: 's' },
  j_rows: { drafts: 2, published: 1 }, j_uses: { drafts: 0, published: 0 }, j_shapes: { drafts: 2, published: 1 }, j_leftovers: { count: 0 },
  j_data: { 'public.projects': { rows: 2, md5: 'a' }, 'public.project_website': { rows: 2, md5: 'b' }, 'public.project_published': { rows: 1, md5: 'c' },
    'public.project_photos': { rows: 9, md5: 'd' }, 'public.inquiries': { rows: 4, md5: 'e' } },
});
const journeyAfter = () => { const s = journeyBefore(); s.j_function.md5 = JOURNEY_FUNCTION_MD5.p3; return s; };

test('Build Journey readiness: the draft check has exactly its P2 text and settings, no stored row has a journey; a second run stops here', () => {
  assert.deepEqual(journeyReadiness(journeyBefore()), []);
  const bad = (change, match) => {
    const s = journeyBefore();
    change(s);
    const problems = journeyReadiness(s);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.j_function = { count: 0 }; }, /was not found \(the project website side is not applied\)/);
  bad((s) => { s.j_function.md5 = 'other'; }, /does not have its P2 text/);
  bad((s) => { s.j_function.owner = 'supabase_admin'; }, /owned by supabase_admin, not postgres/);
  bad((s) => { s.j_function.security_definer = true; }, /settings of the function/);
  bad((s) => { s.j_function.search_path_empty = false; }, /settings of the function/);
  bad((s) => { s.j_function.api_roles_may_call = true; }, /an API role may call the function directly/);
  bad((s) => { s.j_function.triggers.push('public.projects:other:O'); }, /not used by exactly the one draft trigger/);
  bad((s) => { s.j_function.triggers = ['public.project_website:project_website_stamp:D']; }, /not used by exactly the one draft trigger/);
  bad((s) => { s.j_uses.drafts = 1; }, /stored rows that already have a journey/);
  bad((s) => { s.j_uses.published = 1; }, /stored rows that already have a journey/);
  bad((s) => { s.j_shapes.drafts = 1; }, /does not have exactly the seven fields/);
  bad((s) => { s.j_rows.published = null; }, /does not have exactly the seven fields/);
  bad((s) => { s.j_leftovers.count = 1; }, /a table named p3_selftest exists/);
  bad((s) => { delete s.j_roles; }, /j_roles could not be read/);
  bad((s) => { s.j_data = {}; }, /the stored rows could not be read/);
  assert.deepEqual(journeyReadiness(undefined), ['the Build Journey snapshot could not be read']);
  assert.deepEqual(journeyReadiness({}), ['the Build Journey snapshot could not be read']);
  // After the change: a second run stops at the readiness check, and nothing else is reported.
  assert.deepEqual(journeyReadiness(journeyAfter()), ['the Build Journey is already applied (the function has its P3 text)']);
});

test('Build Journey: whether the change is there is told by the function text alone; stored rows compared table by table', () => {
  assert.equal(journeyCommitted(journeyBefore()), 'no');
  assert.equal(journeyCommitted(journeyAfter()), 'yes');
  assert.equal(journeyCommitted({ j_function: { md5: 'other' } }), 'unknown');
  assert.equal(journeyCommitted(undefined), 'unknown');
  assert.deepEqual(journeyDataChanges(journeyBefore(), journeyAfter()), []);
  const busy = journeyAfter();
  busy.j_data['public.inquiries'] = { rows: 5, md5: 'z' };
  delete busy.j_data['public.project_photos'];
  assert.deepEqual(journeyDataChanges(journeyBefore(), busy), [
    'public.inquiries: {"rows":4,"md5":"e"} → {"rows":5,"md5":"z"}', 'public.project_photos: {"rows":9,"md5":"d"} → null']);
  assert.deepEqual(journeyDataChanges(undefined, journeyAfter()), ['the stored rows could not be read']);
});

test('judging the Build Journey from outside: the one function has the P3 text with owner, rights, settings and trigger as before; everything else as before', () => {
  assert.deepEqual(judgeJourney(journeyBefore(), journeyAfter()), []);
  // People working while it runs: more rows are not a problem of the change (they are reported as evidence).
  const busy = journeyAfter();
  busy.j_rows = { drafts: 3, published: 1 };
  busy.j_shapes = { drafts: 3, published: 1 };
  busy.j_uses = { drafts: 1, published: 0 };
  busy.j_data['public.project_website'] = { rows: 3, md5: 'n' };
  assert.deepEqual(judgeJourney(journeyBefore(), busy), []);
  const bad = (change, match) => {
    const a = journeyBefore();
    const b = journeyAfter();
    change(b, a);
    const problems = judgeJourney(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.j_function.md5 = JOURNEY_FUNCTION_MD5.p2; }, /does not have the P3 text of the file/);
  bad((b) => { b.j_function.md5 = 'other'; }, /does not have the P3 text of the file/);
  bad((b) => { b.j_function.acl = '{postgres=X/postgres,anon=X/postgres}'; }, /the function's acl changed/);
  bad((b) => { b.j_function.config = null; }, /the function's config changed/);
  bad((b) => { b.j_function.owner = 'supabase_admin'; }, /owned by supabase_admin/);
  bad((b) => { b.j_function.security_definer = true; }, /the function's security_definer changed/);
  bad((b) => { b.j_function.triggers = []; }, /the function's triggers changed/);
  for (const k of ['j_other_functions', 'j_tables', 'j_roles', 'j_memberships', 'j_schema_rights', 'j_leftovers']) {
    bad((b) => { b[k] = { changed: true }; }, new RegExp(`${k} differs`));
    bad((b) => { delete b[k]; }, new RegExp(`${k} differs`));
  }
  bad((b) => { b.j_shapes.drafts = 1; }, /does not have the fields the rules allow/);
  bad((b, a) => { a.j_function.md5 = JOURNEY_FUNCTION_MD5.p3; }, /before the change: the Build Journey is already applied/);
  assert.ok(judgeJourney(journeyBefore(), undefined).some((p) => /after the change could not be read/.test(p)));
  assert.ok(judgeJourney(undefined, undefined).length >= 2);
});

test('judging the Build Journey checks: exact answers and exactly the twelve expected refusals; nothing kept', () => {
  const E = JOURNEY_VERIFY_ERRORS;
  const rows = () => Object.fromEntries(JOURNEY_VERIFY_TABLES.map((t, i) => [t, { rows: i, md5: 'x' }]));
  const good = () => ({ status: 0, values: {
    vj_people: { admin: true }, vj_photos: { rows: 5 }, vj_plain_draft: { rows: 1, creator_is_caller: true, seven_fields: true },
    vj_journey_saved: { rows: 1, editor_is_caller: true, eight_fields: true, as_sent: true }, vj_draft_kept: { rows: 1, journey_as_sent: true },
    vj_publish: { rows: 1, publisher_is_caller: true, journey_as_sent: true }, vj_other_photo_removed: { rows: 1 },
    vj_service_read: { rows: 1, eight_fields: true, five_places: true, places_are_chosen_photos: true }, vj_journey_removed: { rows: 1, seven_fields: true },
    vj_published_without: { rows: 1, seven_fields: true }, vj_rows_inside: { own_drafts: 1, own_published: 1, own_with_journey: 0 } },
  errors: [...Array.from({ length: 9 }, () => E.shape), E.notTheDraft, E.photoOnWebsite, E.deniedDrafts] });
  assert.equal(good().errors.length, 12);
  assert.deepEqual(judgeJourneyVerify(good(), rows(), rows()), []);
  const bad = (change, match, before = rows(), after = rows()) => {
    const v = good();
    change(v);
    const problems = judgeJourneyVerify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((v) => { v.status = 3; }, /psql exit 3/);
  bad((v) => { v.values.vj_people.admin = false; }, /no active administrator/);
  bad((v) => { v.values.vj_photos.rows = 4; }, /vj_photos/);
  bad((v) => { v.values.vj_plain_draft.seven_fields = false; }, /vj_plain_draft/);
  bad((v) => { v.values.vj_journey_saved.as_sent = false; }, /vj_journey_saved/);
  bad((v) => { delete v.values.vj_journey_saved; }, /vj_journey_saved: null/);
  bad((v) => { v.values.vj_draft_kept.journey_as_sent = false; }, /vj_draft_kept/);
  bad((v) => { v.values.vj_publish.rows = 0; }, /vj_publish/);
  bad((v) => { v.values.vj_other_photo_removed.rows = 0; }, /vj_other_photo_removed/);
  bad((v) => { v.values.vj_service_read.places_are_chosen_photos = false; }, /vj_service_read/);
  bad((v) => { v.values.vj_journey_removed.seven_fields = false; }, /vj_journey_removed/);
  bad((v) => { v.values.vj_published_without.rows = 0; }, /vj_published_without/);
  bad((v) => { v.values.vj_rows_inside.own_with_journey = 1; }, /vj_rows_inside/);
  bad((v) => { v.values.vj_service_drafts = { rows: 1 }; }, /the service key was allowed to read the drafts/);
  // A wrong journey that was accepted is one refusal fewer; any other error text is one too many.
  bad((v) => { v.errors.shift(); }, /refusals: /);
  bad((v) => { v.errors.pop(); }, /refusals: /);
  bad((v) => { v.errors.push('syntax error at or near "x"'); }, /refusals: /);
  bad((v) => { v.errors[9] = E.shape; }, /refusals: /);
  bad(() => {}, /public\.project_website does not hold as many rows as before the checks: 2 → 3/, rows(), { ...rows(), 'public.project_website': { rows: 3, md5: 'y' } });
  bad(() => {}, /does not hold as many rows as before the checks: null/, null, null);
  assert.ok(judgeJourneyVerify(undefined, undefined, undefined).length >= 2);
});

test('Build Journey SQL: one transaction that replaces one function; the pinned hashes are the texts in the files; the rollback holds the P2 text; the checks keep nothing and name nobody', () => {
  const md5 = (t) => createHash('md5').update(t).digest('hex');
  // The text of the function as PostgreSQL stores it: everything between the two $$ marks.
  const body = (text, statement) => {
    const at = text.indexOf(`${statement} braunwork_private.project_website_stamp()\n`);
    assert.ok(at > 0, statement);
    assert.equal(text.indexOf(`${statement} braunwork_private.project_website_stamp()\n`, at + 1), -1, statement);
    const open = text.indexOf('AS $$', at);
    const close = text.indexOf('\n$$;', open);
    assert.ok(open > at && close > open, statement);
    return text.slice(open + 'AS $$'.length, close + 1);
  };
  const sqlText = bytes('journey').toString('utf8');
  assert.ok(!sqlText.includes('\r'));
  assert.equal(JOURNEY_FUNCTION, 'braunwork_private.project_website_stamp()');
  const lines = sqlText.split('\n');
  assert.equal(lines.filter((l) => l === 'BEGIN;').length, 1);
  assert.equal(lines[CHANGES.journey.commitLine - 1], CHANGES.journey.commitText);
  assert.equal(lines.filter((l) => /^(COMMIT|ROLLBACK)\b/.test(l)).length, 1);
  const p2Body = body(bytes('projectWebsite').toString('utf8').replace(/\r\n/g, '\n'), 'CREATE FUNCTION');
  const p3Body = body(sqlText, 'CREATE OR REPLACE FUNCTION');
  assert.equal(md5(p2Body), JOURNEY_FUNCTION_MD5.p2);
  assert.equal(md5(p3Body), JOURNEY_FUNCTION_MD5.p3);
  // The script itself checks for the same two texts: the P2 text before (the P3 text there means "already applied"), the P3 text after.
  const uses = (text, hash) => text.split(`'${hash}'`).length - 1;
  assert.deepEqual([uses(sqlText, JOURNEY_FUNCTION_MD5.p2), uses(sqlText, JOURNEY_FUNCTION_MD5.p3)], [1, 2]);
  // Outside the function text and the self-test's temporary table, the script creates, alters, grants and drops nothing.
  assert.equal(sqlText.split(p3Body).length, 2);
  const code = sqlText.replace(p3Body, '').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.deepEqual(code.match(/\b(CREATE|DROP|ALTER|GRANT|REVOKE|TRUNCATE)\b[^\n]*/g).map((l) => l.replace(/\s+/g, ' ').trim()), [
    'CREATE OR REPLACE FUNCTION braunwork_private.project_website_stamp()',
    'CREATE TEMPORARY TABLE p3_selftest (',
    'DROP;', // the end of that statement: ") ON COMMIT DROP;"
    'CREATE TRIGGER p3_selftest_stamp BEFORE INSERT OR UPDATE ON pg_temp.p3_selftest',
    'DROP TABLE pg_temp.p3_selftest;',
  ]);
  assert.ok(!/\b(DELETE FROM|UPDATE|INSERT INTO) (public|braunwork_private|auth|storage)\./.test(code));
  // The rollback: one transaction, refuses while a journey is stored, and holds the P2 text character for character.
  const back = fs.readFileSync(path.join(REPO, 'backend', 'sql', 'p3_project_journey_rollback.sql'), 'utf8');
  assert.ok(!back.includes('\r'));
  assert.equal(createHash('sha256').update(back).digest('hex'), '167e2865487032a3c5926d1c6a7ab5173fc18721cc43fa28f2b9477a169d93ce');
  assert.equal(back.split('\n').filter((l) => l === 'BEGIN;').length, 1);
  assert.equal(back.split('\n').filter((l) => /^(COMMIT|ROLLBACK)\b/.test(l)).length, 1);
  assert.equal(body(back, 'CREATE OR REPLACE FUNCTION'), p2Body);
  assert.deepEqual([uses(back, JOURNEY_FUNCTION_MD5.p3), uses(back, JOURNEY_FUNCTION_MD5.p2)], [1, 2]);
  assert.match(back, /RAISE EXCEPTION 'P3 rollback refused: % website draft\(s\) and % published project\(s\) have a Build Journey\. This script never deletes them\.'/);
  const backCode = back.replace(p2Body, '').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.deepEqual(backCode.match(/\b(CREATE|DROP|ALTER|GRANT|REVOKE|TRUNCATE|DELETE|UPDATE|INSERT)\b[^\n]*/g).map((l) => l.replace(/\s+/g, ' ').trim()),
    ['CREATE OR REPLACE FUNCTION braunwork_private.project_website_stamp()']);
  // The checks: one transaction that is always rolled back, roles set back, every refusal marked.
  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify_journey.sql'), 'utf8').replace(/\r\n/g, '\n');
  const vcode = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.equal([...v.matchAll(/-- EXPECTED error/g)].length, 12);
  assert.equal(vcode.split('SET LOCAL ROLE ').length - 1, vcode.split('RESET ROLE;').length - 1);
  for (const line of vcode.split('\n').filter((l) => /^SELECT 'vj_\w+'/.test(l))) assert.match(line, /^SELECT 'vj_\w+', jsonb_build_object\(/, line);
  assert.ok(!/@(?!>)|\b[0-9a-f]{8}-[0-9a-f]{4}-/.test(vcode), 'no address and no fixed ID in the checks');
});

// ---- Build Journey switch and descriptions (P4): P24/P25 ----

// sql/journey_notes_snapshot.sql before the change: the state after P3 (the same shape as the P3 snapshot).
const journeyNotesBefore = () => journeyAfter();
const journeyNotesAfter = () => { const s = journeyNotesBefore(); s.j_function.md5 = JOURNEY_NOTES_FUNCTION_MD5.p4; return s; };

test('Build Journey switch and descriptions, readiness: the draft check has exactly its P3 text and settings, no stored row has a journey; a second run stops here', () => {
  assert.equal(JOURNEY_NOTES_FUNCTION_MD5.p3, JOURNEY_FUNCTION_MD5.p3);
  assert.notEqual(JOURNEY_NOTES_FUNCTION_MD5.p4, JOURNEY_FUNCTION_MD5.p3);
  assert.deepEqual(journeyNotesReadiness(journeyNotesBefore()), []);
  const bad = (change, match) => {
    const s = journeyNotesBefore();
    change(s);
    const problems = journeyNotesReadiness(s);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.j_function = { count: 0 }; }, /was not found \(the project website side is not applied\)/);
  bad((s) => { s.j_function.md5 = 'other'; }, /does not have its P3 text/);
  bad((s) => { s.j_function.owner = 'supabase_admin'; }, /owned by supabase_admin, not postgres/);
  bad((s) => { s.j_function.security_definer = true; }, /settings of the function/);
  bad((s) => { s.j_function.search_path_empty = false; }, /settings of the function/);
  bad((s) => { s.j_function.api_roles_may_call = true; }, /an API role may call the function directly/);
  bad((s) => { s.j_function.triggers.push('public.projects:other:O'); }, /not used by exactly the one draft trigger/);
  // A journey stored in the earlier form would no longer be valid: the change never starts then.
  bad((s) => { s.j_uses.drafts = 1; }, /stored rows that have a journey in the earlier form/);
  bad((s) => { s.j_uses.published = 1; }, /stored rows that have a journey in the earlier form/);
  bad((s) => { s.j_shapes.drafts = 1; }, /does not have exactly the seven fields/);
  bad((s) => { s.j_rows.published = null; }, /does not have exactly the seven fields/);
  bad((s) => { s.j_leftovers.count = 1; }, /a table named p3_selftest or p4_selftest exists/);
  bad((s) => { delete s.j_roles; }, /j_roles could not be read/);
  bad((s) => { s.j_data = {}; }, /the stored rows could not be read/);
  assert.deepEqual(journeyNotesReadiness(undefined), ['the Build Journey snapshot could not be read']);
  assert.deepEqual(journeyNotesReadiness({}), ['the Build Journey snapshot could not be read']);
  // A database without the first Build Journey script: said in so many words, and nothing else.
  assert.deepEqual(journeyNotesReadiness(journeyBefore()), ['the Build Journey (P3) is not applied here (the function has its P2 text)']);
  // After the change: a second run stops at the readiness check, and nothing else is reported.
  assert.deepEqual(journeyNotesReadiness(journeyNotesAfter()), ['the switch and the descriptions of the Build Journey are already applied (the function has its P4 text)']);
  // The readiness check of the first stage does not take the state after this one for its own "before" or "after".
  assert.deepEqual(journeyReadiness(journeyNotesAfter()), ['the function does not have its P2 text']);
});

test('Build Journey switch and descriptions: whether the change is there is told by the function text alone', () => {
  assert.equal(journeyNotesCommitted(journeyNotesBefore()), 'no');
  assert.equal(journeyNotesCommitted(journeyNotesAfter()), 'yes');
  assert.equal(journeyNotesCommitted(journeyBefore()), 'unknown');
  assert.equal(journeyNotesCommitted({ j_function: { md5: 'other' } }), 'unknown');
  assert.equal(journeyNotesCommitted(undefined), 'unknown');
  assert.deepEqual(journeyDataChanges(journeyNotesBefore(), journeyNotesAfter()), []);
});

test('judging the Build Journey switch and descriptions from outside: the one function has the P4 text with owner, rights, settings and trigger as before; everything else as before', () => {
  assert.deepEqual(judgeJourneyNotes(journeyNotesBefore(), journeyNotesAfter()), []);
  // People working while it runs: a journey saved in the new form right after the change is not a problem of the change.
  const busy = journeyNotesAfter();
  busy.j_rows = { drafts: 3, published: 1 };
  busy.j_shapes = { drafts: 3, published: 1 };
  busy.j_uses = { drafts: 1, published: 0 };
  busy.j_data['public.project_website'] = { rows: 3, md5: 'n' };
  assert.deepEqual(judgeJourneyNotes(journeyNotesBefore(), busy), []);
  const bad = (change, match) => {
    const a = journeyNotesBefore();
    const b = journeyNotesAfter();
    change(b, a);
    const problems = judgeJourneyNotes(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.j_function.md5 = JOURNEY_NOTES_FUNCTION_MD5.p3; }, /does not have the P4 text of the file/);
  bad((b) => { b.j_function.md5 = JOURNEY_FUNCTION_MD5.p2; }, /does not have the P4 text of the file/);
  bad((b) => { b.j_function.md5 = 'other'; }, /does not have the P4 text of the file/);
  bad((b) => { b.j_function.acl = '{postgres=X/postgres,anon=X/postgres}'; }, /the function's acl changed/);
  bad((b) => { b.j_function.config = null; }, /the function's config changed/);
  bad((b) => { b.j_function.owner = 'supabase_admin'; }, /owned by supabase_admin/);
  bad((b) => { b.j_function.security_definer = true; }, /the function's security_definer changed/);
  bad((b) => { b.j_function.triggers = []; }, /the function's triggers changed/);
  for (const k of ['j_other_functions', 'j_tables', 'j_roles', 'j_memberships', 'j_schema_rights', 'j_leftovers']) {
    bad((b) => { b[k] = { changed: true }; }, new RegExp(`${k} differs`));
    bad((b) => { delete b[k]; }, new RegExp(`${k} differs`));
  }
  bad((b) => { b.j_shapes.drafts = 1; }, /does not have the fields the rules allow/);
  bad((b, a) => { a.j_function.md5 = JOURNEY_NOTES_FUNCTION_MD5.p4; }, /before the change: the switch and the descriptions of the Build Journey are already applied/);
  bad((b, a) => { a.j_uses.published = 1; }, /before the change: stored rows that have a journey in the earlier form/);
  assert.ok(judgeJourneyNotes(journeyNotesBefore(), undefined).some((p) => /after the change could not be read/.test(p)));
  assert.ok(judgeJourneyNotes(undefined, undefined).length >= 2);
});

test('judging the checks of the Build Journey switch and descriptions: exact answers and exactly the eighteen expected refusals; nothing kept', () => {
  const E = JOURNEY_VERIFY_ERRORS;
  const rows = () => Object.fromEntries(JOURNEY_VERIFY_TABLES.map((t, i) => [t, { rows: i, md5: 'x' }]));
  const good = () => ({ status: 0, values: {
    vj_people: { admin: true }, vj_photos: { rows: 5 }, vj_plain_draft: { rows: 1, creator_is_caller: true, seven_fields: true },
    vj_journey_saved: { rows: 1, editor_is_caller: true, eight_fields: true, as_sent: true }, vj_draft_kept: { rows: 1, journey_as_sent: true },
    vj_publish: { rows: 1, publisher_is_caller: true, journey_as_sent: true }, vj_other_photo_removed: { rows: 1 },
    vj_service_read: { rows: 1, eight_fields: true, seven_keys: true, four_descriptions: true, switched_on: true, places_are_chosen_photos: true },
    vj_switched_off: { rows: 1, eight_fields: true, switched_off: true, rest_as_sent: true }, vj_published_off: { rows: 1, switched_off: true },
    vj_journey_removed: { rows: 1, seven_fields: true }, vj_published_without: { rows: 1, seven_fields: true },
    vj_rows_inside: { own_drafts: 1, own_published: 1, own_with_journey: 0 } },
  errors: [...Array.from({ length: JOURNEY_NOTES_VERIFY_REFUSED_SHAPES }, () => E.shape), E.notTheDraft, E.photoOnWebsite, E.deniedDrafts] });
  assert.equal(JOURNEY_NOTES_VERIFY_REFUSED_SHAPES, 15);
  assert.equal(good().errors.length, 18);
  assert.deepEqual(judgeJourneyNotesVerify(good(), rows(), rows()), []);
  const bad = (change, match, before = rows(), after = rows()) => {
    const v = good();
    change(v);
    const problems = judgeJourneyNotesVerify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((v) => { v.status = 3; }, /psql exit 3/);
  bad((v) => { v.values.vj_people.admin = false; }, /no active administrator/);
  bad((v) => { v.values.vj_photos.rows = 4; }, /vj_photos/);
  bad((v) => { v.values.vj_plain_draft.seven_fields = false; }, /vj_plain_draft/);
  bad((v) => { v.values.vj_journey_saved.as_sent = false; }, /vj_journey_saved/);
  bad((v) => { delete v.values.vj_journey_saved; }, /vj_journey_saved: null/);
  bad((v) => { v.values.vj_draft_kept.journey_as_sent = false; }, /vj_draft_kept/);
  bad((v) => { v.values.vj_publish.rows = 0; }, /vj_publish/);
  bad((v) => { v.values.vj_other_photo_removed.rows = 0; }, /vj_other_photo_removed/);
  bad((v) => { v.values.vj_service_read.places_are_chosen_photos = false; }, /vj_service_read/);
  bad((v) => { v.values.vj_service_read.seven_keys = false; }, /vj_service_read/);
  bad((v) => { v.values.vj_service_read.four_descriptions = false; }, /vj_service_read/);
  bad((v) => { v.values.vj_service_read.switched_on = false; }, /vj_service_read/);
  bad((v) => { v.values.vj_switched_off.rest_as_sent = false; }, /vj_switched_off/);
  bad((v) => { delete v.values.vj_switched_off; }, /vj_switched_off: null/);
  bad((v) => { v.values.vj_published_off.switched_off = false; }, /vj_published_off/);
  bad((v) => { v.values.vj_journey_removed.seven_fields = false; }, /vj_journey_removed/);
  bad((v) => { v.values.vj_published_without.rows = 0; }, /vj_published_without/);
  bad((v) => { v.values.vj_rows_inside.own_with_journey = 1; }, /vj_rows_inside/);
  bad((v) => { v.values.vj_service_drafts = { rows: 1 }; }, /the service key was allowed to read the drafts/);
  // A wrong journey that was accepted is one refusal fewer; any other error text is one too many.
  bad((v) => { v.errors.shift(); }, /refusals: /);
  bad((v) => { v.errors.pop(); }, /refusals: /);
  bad((v) => { v.errors.push('syntax error at or near "x"'); }, /refusals: /);
  bad((v) => { v.errors[15] = E.shape; }, /refusals: /);
  bad(() => {}, /public\.project_website does not hold as many rows as before the checks: 2 → 3/, rows(), { ...rows(), 'public.project_website': { rows: 3, md5: 'y' } });
  bad(() => {}, /does not hold as many rows as before the checks: null/, null, null);
  assert.ok(judgeJourneyNotesVerify(undefined, undefined, undefined).length >= 2);
  // The answers of the first stage's checks are not the answers of these (the public read has other questions; twelve refusals, not eighteen).
  const first = good();
  first.values.vj_service_read = { rows: 1, eight_fields: true, five_places: true, places_are_chosen_photos: true };
  first.errors = [...Array.from({ length: 9 }, () => E.shape), E.notTheDraft, E.photoOnWebsite, E.deniedDrafts];
  assert.ok(judgeJourneyNotesVerify(first, rows(), rows()).length >= 2);
});

test('Build Journey switch and descriptions, SQL: one transaction that replaces the one function; the pinned hashes are the texts in the files; the rollback holds the P3 text; the checks keep nothing and name nobody', () => {
  const md5 = (t) => createHash('md5').update(t).digest('hex');
  // The text of the function as PostgreSQL stores it: everything between the two $$ marks.
  const body = (text, statement) => {
    const at = text.indexOf(`${statement} braunwork_private.project_website_stamp()\n`);
    assert.ok(at > 0, statement);
    assert.equal(text.indexOf(`${statement} braunwork_private.project_website_stamp()\n`, at + 1), -1, statement);
    const open = text.indexOf('AS $$', at);
    const close = text.indexOf('\n$$;', open);
    assert.ok(open > at && close > open, statement);
    return text.slice(open + 'AS $$'.length, close + 1);
  };
  const sqlText = bytes('journeyNotes').toString('utf8');
  assert.ok(!sqlText.includes('\r'));
  assert.ok([...sqlText].every((ch) => ch.codePointAt(0) < 128), 'plain ASCII');
  const lines = sqlText.split('\n');
  assert.equal(lines.filter((l) => l === 'BEGIN;').length, 1);
  assert.equal(lines[CHANGES.journeyNotes.commitLine - 1], CHANGES.journeyNotes.commitText);
  assert.equal(lines.at(-2), CHANGES.journeyNotes.commitText);
  assert.equal(lines.at(-1), '');
  assert.equal(lines.filter((l) => /^(COMMIT|ROLLBACK)\b/.test(l)).length, 1);
  assert.match(sqlText, /^-- .*PROPOSED \/ NOT APPROVED/m);
  const p3Body = body(bytes('journey').toString('utf8'), 'CREATE OR REPLACE FUNCTION');
  const p4Body = body(sqlText, 'CREATE OR REPLACE FUNCTION');
  assert.equal(md5(p3Body), JOURNEY_NOTES_FUNCTION_MD5.p3);
  assert.equal(md5(p4Body), JOURNEY_NOTES_FUNCTION_MD5.p4);
  // The script itself checks for the same texts: the P3 text before (the P4 text there means "already applied", the P2 text "P3 is missing"), the P4 text after.
  const uses = (text, hash) => text.split(`'${hash}'`).length - 1;
  assert.deepEqual([uses(sqlText, JOURNEY_FUNCTION_MD5.p2), uses(sqlText, JOURNEY_NOTES_FUNCTION_MD5.p3), uses(sqlText, JOURNEY_NOTES_FUNCTION_MD5.p4)], [1, 1, 2]);
  // Outside the journey part (its comment and its rules), the function text is the P3 text line for line; one variable is declared in addition.
  const p3Lines = p3Body.split('\n');
  const p4Lines = p4Body.split('\n');
  const journeyStart = (list) => list.findIndex((l) => l.startsWith('  -- The Build Journey, when there is one:'));
  const journeyEnd = (list) => list.indexOf('  IF NOT COALESCE(v_ok, false) THEN');
  assert.ok(journeyStart(p3Lines) > 0 && journeyEnd(p3Lines) > journeyStart(p3Lines) && journeyStart(p4Lines) > 0 && journeyEnd(p4Lines) > journeyStart(p4Lines));
  assert.deepEqual(p4Lines.slice(0, journeyStart(p4Lines)).filter((l) => l !== '  n jsonb;'), p3Lines.slice(0, journeyStart(p3Lines)));
  assert.equal(p4Lines.slice(0, journeyStart(p4Lines)).filter((l) => l === '  n jsonb;').length, 1);
  assert.deepEqual(p4Lines.slice(journeyEnd(p4Lines)), p3Lines.slice(journeyEnd(p3Lines)));
  // Outside the function text and the self-test's temporary table, the script creates, alters, grants and drops nothing.
  assert.equal(sqlText.split(p4Body).length, 2);
  const code = sqlText.replace(p4Body, '').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.deepEqual(code.match(/\b(CREATE|DROP|ALTER|GRANT|REVOKE|TRUNCATE)\b[^\n]*/g).map((l) => l.replace(/\s+/g, ' ').trim()), [
    'CREATE OR REPLACE FUNCTION braunwork_private.project_website_stamp()',
    'CREATE TEMPORARY TABLE p4_selftest (',
    'DROP;', // the end of that statement: ") ON COMMIT DROP;"
    'CREATE TRIGGER p4_selftest_stamp BEFORE INSERT OR UPDATE ON pg_temp.p4_selftest',
    'DROP TABLE pg_temp.p4_selftest;',
  ]);
  assert.ok(!/\b(DELETE FROM|UPDATE|INSERT INTO) (public|braunwork_private|auth|storage)\./.test(code));
  // It waits at most 5 s for its one lock: writers of the two website tables are held off while it checks that no journey is stored
  // and replaces the function (readers are not), and it refuses while a stored row has a journey.
  assert.match(code, /^SET LOCAL lock_timeout = '5s';$/m);
  assert.deepEqual(code.match(/\bLOCK TABLE\b[^\n]*/g), ['LOCK TABLE public.project_website, public.project_published IN SHARE ROW EXCLUSIVE MODE;']);
  assert.match(sqlText, /RAISE EXCEPTION 'P4 preflight failed: a stored draft or published copy already has a journey\.'/);
  assert.ok(code.indexOf('LOCK TABLE') < code.indexOf('already has a journey') && code.indexOf('already has a journey') < code.indexOf('CREATE OR REPLACE FUNCTION'));
  // The rollback: one transaction, refuses while a journey is stored, and holds the P3 text character for character.
  const back = fs.readFileSync(path.join(REPO, 'backend', 'sql', 'p4_project_journey_notes_rollback.sql'), 'utf8');
  assert.ok(!back.includes('\r'));
  assert.equal(createHash('sha256').update(back).digest('hex'), '758e4c3a10024df502e6cf46658b9d7bb337daa700cd634c36836a894e4fc0f2');
  assert.equal(back.split('\n').filter((l) => l === 'BEGIN;').length, 1);
  assert.equal(back.split('\n').filter((l) => /^(COMMIT|ROLLBACK)\b/.test(l)).length, 1);
  assert.equal(back.split('\n').at(-2), 'COMMIT;   -- ROLLBACK; for a dry run');
  assert.equal(body(back, 'CREATE OR REPLACE FUNCTION'), p3Body);
  assert.deepEqual([uses(back, JOURNEY_NOTES_FUNCTION_MD5.p4), uses(back, JOURNEY_NOTES_FUNCTION_MD5.p3)], [1, 2]);
  assert.match(back, /RAISE EXCEPTION 'P4 rollback refused: % website draft\(s\) and % published project\(s\) have a Build Journey\. This script never deletes them\.'/);
  const backCode = back.replace(p3Body, '').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.deepEqual(backCode.match(/\b(CREATE|DROP|ALTER|GRANT|REVOKE|TRUNCATE|DELETE|UPDATE|INSERT)\b[^\n]*/g).map((l) => l.replace(/\s+/g, ' ').trim()),
    ['CREATE OR REPLACE FUNCTION braunwork_private.project_website_stamp()']);
  assert.deepEqual(backCode.match(/\bLOCK TABLE\b[^\n]*/g), ['LOCK TABLE public.project_website, public.project_published IN SHARE ROW EXCLUSIVE MODE;']);
  // The snapshot: the queries of the first stage's snapshot, word for word; only the leftovers also look for this change's temporary table.
  const statements = (name) => fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', name), 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.equal(statements('journey_notes_snapshot.sql').replace("c.relname IN ('p3_selftest', 'p4_selftest')", "c.relname = 'p3_selftest'"), statements('journey_snapshot.sql'));
  // The checks: one transaction that is always rolled back, roles set back, every refusal marked.
  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify_journey_notes.sql'), 'utf8').replace(/\r\n/g, '\n');
  const vcode = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.equal([...v.matchAll(/-- EXPECTED error/g)].length, 18);
  assert.deepEqual([...v.matchAll(/-- EXPECTED error (\d+):/g)].map((m) => Number(m[1])), Array.from({ length: 18 }, (_, i) => i + 1));
  assert.equal(vcode.split('SET LOCAL ROLE ').length - 1, vcode.split('RESET ROLE;').length - 1);
  for (const line of vcode.split('\n').filter((l) => /^SELECT 'vj_\w+'/.test(l))) assert.match(line, /^SELECT 'vj_\w+', jsonb_build_object\(/, line);
  assert.ok(!/@(?!>)|\b[0-9a-f]{8}-[0-9a-f]{4}-/.test(vcode), 'no address and no fixed ID in the checks');
});

// ---- W4, further pictures of services and materials: P26/P27 ----

const w4Sigs = Object.keys(W4_FUNCTION_MD5);
const w4Hash = (n) => ({ count: n, md5: String(n).repeat(32).slice(0, 32) });
// sql/w4_snapshot.sql before the change: W3 and every later stage, nothing of W4.
const w4Before = () => ({
  w4_fields_rule: { count: 1, validated: true, home_video: true, ...Object.fromEntries(W4_FIELD_NAMES.map((n) => [n, false])) },
  w4_two_functions: Object.fromEntries(w4Sigs.map((s) => [s, { owner: s.startsWith('public.') ? 'braunwork_website_editor' : 'postgres', acl: '{x=X/x}',
    security_definer: s.startsWith('public.'), config: '{"search_path=\\"\\""}', volatility: s.startsWith('public.') ? 'v' : 's', md5: W4_FUNCTION_MD5[s].w3 }])),
  w4_other_functions: w4Hash(87), w4_tables: w4Hash(31), w4_roles: w4Hash(34), w4_memberships: w4Hash(26),
  w4_schema_rights: { public: '{a=U/o}', braunwork_private: '{b=U/o}' },
  w4_schema_create: { braunwork_website_access_admin: false, braunwork_website_editor: false, braunwork_website_publisher: false },
  w4_published: Object.fromEntries(W2_ALL_KEYS.map((k) => [k, `h-${k}`])),
  w4_uses: { versions: 0, above_earlier_limit: 0, largest_bytes: 1282 },
  w4_accepts_stored: { versions: 14, ok: true },
  w4_data: { ...Object.fromEntries(W4_WEBSITE_TABLES.map((t, i) => [t, { rows: 9 + i, md5: `m${i}` }])), 'public.inquiries': { rows: 4, md5: 'q' } },
});
const w4After = () => {
  const s = w4Before();
  for (const n of W4_FIELD_NAMES) s.w4_fields_rule[n] = true;
  for (const sig of w4Sigs) s.w4_two_functions[sig].md5 = W4_FUNCTION_MD5[sig].w4;
  return s;
};

test('W4 readiness: W3 there exactly, nothing of W4 yet, no stored version uses a new field or is larger than the earlier limit, every stored version passes; a second run stops here', () => {
  assert.deepEqual(w4Sigs.sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)']);
  assert.equal(W4_WEBSITE_TABLES.length, 5);
  assert.deepEqual(w4Readiness(w4Before()), []);
  const bad = (change, match) => {
    const s = w4Before();
    change(s);
    const problems = w4Readiness(s);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.w4_fields_rule.count = 0; s.w4_fields_rule.validated = null; }, /not there or not validated/);
  bad((s) => { s.w4_fields_rule.validated = false; }, /not there or not validated/);
  bad((s) => { s.w4_fields_rule.home_video = false; }, /W3 is not applied here/);
  bad((s) => { s.w4_fields_rule.materials_more_4 = true; }, /already lists: materials_more_4 \(W4 is applied/);
  bad((s) => { delete s.w4_fields_rule.services_other; }, /already lists: services_other \(W4 is applied, or the rule could not be read\)/);
  bad((s) => { delete s.w4_two_functions[w4Sigs[0]]; }, /the two functions W4 replaces were not found/);
  bad((s) => { s.w4_two_functions[w4Sigs[0]].md5 = 'other'; }, /does not have its W3 text/);
  bad((s) => { s.w4_two_functions[w4Sigs[1]].md5 = W4_FUNCTION_MD5[w4Sigs[1]].w4; }, /already has its W4 text/);
  bad((s) => { s.w4_uses.versions = 1; }, /use a new field or are larger than the earlier limit: \{"versions":1/);
  bad((s) => { s.w4_uses.above_earlier_limit = 2; }, /use a new field or are larger than the earlier limit/);
  bad((s) => { delete s.w4_uses; }, /use a new field or are larger than the earlier limit: null/);
  // One stored version the rules refuse: the snapshot line is missing.
  bad((s) => { delete s.w4_accepts_stored; }, /not every stored version passes the rules in place: null/);
  bad((s) => { s.w4_accepts_stored.ok = false; }, /not every stored version passes/);
  bad((s) => { s.w4_accepts_stored.versions = 3; }, /not every stored version passes/);
  bad((s) => { delete s.w4_published.photos; }, /not every website document is published/);
  bad((s) => { s.w4_published.blog = 'h'; }, /not every website document is published/);
  bad((s) => { s.w4_schema_create.braunwork_website_editor = true; }, /may create objects in schema public/);
  bad((s) => { s.w4_schema_create = {}; }, /may create objects in schema public/);
  for (const k of ['w4_other_functions', 'w4_tables', 'w4_roles', 'w4_memberships', 'w4_schema_rights']) bad((s) => { delete s[k]; }, new RegExp(`${k} could not be read`));
  bad((s) => { delete s.w4_data[W4_WEBSITE_TABLES[2]]; }, /the stored rows could not be read/);
  bad((s) => { delete s.w4_data; }, /the stored rows could not be read/);
  assert.deepEqual(w4Readiness(undefined), ['the W4 snapshot could not be read']);
  assert.deepEqual(w4Readiness({}), ['the W4 snapshot could not be read']);
  // After the change: every new name is listed and both functions have the W4 text, so a second run stops here.
  const again = w4Readiness(w4After());
  assert.equal(again.length, 3);
  assert.match(again[0], /^the rule about field names already lists: services_more_1, services_more_2, .*, services_other \(W4 is applied/);
  assert.ok(again.slice(1).every((p) => / already has its W4 text$/.test(p)));
});

test('W4: whether the change is there is told by the text of the two functions; stored rows compared table by table', () => {
  assert.equal(w4Committed(w4Before()), 'no');
  assert.equal(w4Committed(w4After()), 'yes');
  const half = w4After();
  half.w4_two_functions[w4Sigs[0]].md5 = W4_FUNCTION_MD5[w4Sigs[0]].w3;
  assert.equal(w4Committed(half), 'unknown');
  const other = w4Before();
  other.w4_two_functions[w4Sigs[1]].md5 = 'other';
  assert.equal(w4Committed(other), 'unknown');
  assert.equal(w4Committed({}), 'unknown');
  assert.equal(w4Committed(undefined), 'unknown');
  assert.deepEqual(w4DataChanges(w4Before(), w4After()), []);
  const busy = w4After();
  busy.w4_data['public.inquiries'] = { rows: 5, md5: 'r' };
  assert.deepEqual(w4DataChanges(w4Before(), busy), ['public.inquiries: {"rows":4,"md5":"q"} → {"rows":5,"md5":"r"}']);
  assert.deepEqual(w4DataChanges(undefined, busy), ['the stored rows could not be read']);
});

test('judging W4 from outside: the field-name rule lists the new names, the two functions get the generated text with owner, grants and settings as before; everything else as before', () => {
  assert.deepEqual(judgeW4(w4Before(), w4After()), []);
  // Somebody working outside the website while the change ran: evidence (w4DataChanges), not a problem.
  const busy = w4After();
  busy.w4_data['public.inquiries'] = { rows: 5, md5: 'r' };
  assert.deepEqual(judgeW4(w4Before(), busy), []);
  const bad = (change, match) => {
    const a = w4Before();
    const b = w4After();
    change(b, a);
    const problems = judgeW4(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.w4_other_functions.md5 = 'x'; }, /w4_other_functions differs/);
  bad((b) => { b.w4_other_functions.count = 88; }, /w4_other_functions differs/);
  bad((b) => { b.w4_tables.md5 = 'x'; }, /w4_tables differs/);
  bad((b) => { b.w4_roles.count = 35; }, /w4_roles differs/);
  bad((b) => { b.w4_memberships.count = 27; }, /w4_memberships differs/);
  bad((b) => { b.w4_schema_rights.public = '{editor=UC/o}'; }, /w4_schema_rights differs/);
  bad((b) => { b.w4_schema_create.braunwork_website_editor = true; }, /w4_schema_create differs/);
  bad((b) => { b.w4_published.photos = 'other'; }, /w4_published differs/);
  bad((b) => { b.w4_uses.versions = 1; }, /w4_uses differs/);
  bad((b) => { b.w4_accepts_stored.versions = 15; }, /w4_accepts_stored differs/);
  bad((b) => { delete b.w4_accepts_stored; }, /w4_accepts_stored differs from the state before W4 \(or could not be read\)/);
  for (const t of W4_WEBSITE_TABLES) bad((b) => { b.w4_data[t].md5 = 'changed'; }, new RegExp(`the stored rows of ${t.replace('.', '\\.')} differ`));
  bad((b) => { b.w4_data[W4_WEBSITE_TABLES[0]].rows += 1; }, /the stored rows of braunwork_private\.website_document_versions differ/);
  bad((b) => { delete b.w4_data; }, /the stored rows of .* \(or could not be read\)/);
  bad((b) => { b.w4_fields_rule.materials_more_2 = false; }, /does not list: materials_more_2/);
  bad((b) => { b.w4_fields_rule.validated = false; }, /not there, not validated or lost a name afterwards/);
  bad((b) => { b.w4_fields_rule.home_video = false; }, /not there, not validated or lost a name afterwards/);
  bad((b) => { b.w4_two_functions[w4Sigs[0]].md5 = W4_FUNCTION_MD5[w4Sigs[0]].w3; }, /does not have the generated W4 text/);
  bad((b) => { b.w4_two_functions[w4Sigs[1]].md5 = 'other'; }, /does not have the generated W4 text/);
  bad((b) => { b.w4_two_functions[w4Sigs[1]].owner = 'postgres'; }, /owner, grants or settings changed/);
  bad((b) => { b.w4_two_functions[w4Sigs[1]].acl = '{=X/x}'; }, /owner, grants or settings changed/);
  bad((b) => { b.w4_two_functions[w4Sigs[1]].security_definer = false; }, /owner, grants or settings changed/);
  bad((b) => { b.w4_two_functions[w4Sigs[0]].config = ''; }, /owner, grants or settings changed/);
  bad((b) => { b.w4_two_functions[w4Sigs[0]].volatility = 'v'; }, /owner, grants or settings changed/);
  bad((b) => { delete b.w4_two_functions[w4Sigs[0]]; }, /were not found afterwards/);
  bad((b, a) => { a.w4_fields_rule.services_more_3 = true; }, /before the change: .*already lists: services_more_3/);
  bad((b, a) => { a.w4_uses.versions = 1; b.w4_uses.versions = 1; }, /before the change: stored versions that use a new field/);
  assert.ok(judgeW4(w4Before(), undefined).some((p) => /after the change could not be read/.test(p)));
  assert.ok(judgeW4(undefined, undefined).length >= 2);
  // The state before is not the state after: nothing was applied.
  assert.ok(judgeW4(w4Before(), w4Before()).length >= 3);
});

test('judging the W4 checks: exact answers and exactly the nine expected refusals; nothing stored', () => {
  const rows = () => w4Before().w4_data;
  const good = () => ({ status: 0, values: {
    vw_read_only: { read_only: true }, vw_published: { documents: 9, ok: true }, ...Object.fromEntries(W4_VERIFY_ACCEPTED.map((k) => [k, { ok: true }])),
    vw_sizes: { between_above_earlier_limit: true, between_within_new_limit: true, over_above_new_limit: true },
    vw_rights: { anon_check: false, authenticated_check: false, service_role_check: false, anon_save: false, authenticated_save: false, service_role_save: true } },
  errors: W4_VERIFY_REFUSED.map(() => W4_VERIFY_ERROR) });
  assert.equal(W4_VERIFY_ACCEPTED.length, 8);
  assert.equal(W4_VERIFY_REFUSED.length, 9);
  assert.equal(W4_VERIFY_ERROR, 'Invalid content.');
  assert.deepEqual(judgeW4Verify(good(), rows(), rows()), []);
  // The other tables may move while the checks run (people working); the five website tables may not.
  assert.deepEqual(judgeW4Verify(good(), rows(), { ...rows(), 'public.inquiries': { rows: 5, md5: 'r' } }), []);
  const bad = (change, match, before = rows(), after = rows()) => {
    const v = good();
    change(v);
    const problems = judgeW4Verify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((v) => { v.status = 3; }, /psql exit 3/);
  bad((v) => { v.values.vw_read_only.read_only = false; }, /vw_read_only/);
  bad((v) => { v.values.vw_published.documents = 8; }, /vw_published/);
  bad((v) => { delete v.values.vw_published; }, /vw_published: null/);
  for (const k of W4_VERIFY_ACCEPTED) bad((v) => { delete v.values[k]; }, new RegExp(`${k}: null, expected \\{"ok":true\\}`));
  bad((v) => { v.values.vw_between_limits.ok = false; }, /vw_between_limits/);
  bad((v) => { v.values.vw_sizes.between_above_earlier_limit = false; }, /vw_sizes/);
  bad((v) => { v.values.vw_sizes.between_within_new_limit = false; }, /vw_sizes/);
  bad((v) => { v.values.vw_sizes.over_above_new_limit = false; }, /vw_sizes/);
  bad((v) => { v.values.vw_rights.service_role_check = true; }, /vw_rights/);
  bad((v) => { v.values.vw_rights.anon_save = true; }, /vw_rights/);
  bad((v) => { v.values.vw_rights.service_role_save = false; }, /vw_rights/);
  // Faulty content that was accepted: its line appears and one refusal is missing.
  for (const k of W4_VERIFY_REFUSED) bad((v) => { v.values[k] = { ok: true }; v.errors.pop(); }, new RegExp(`${k}: faulty content was accepted`));
  bad((v) => { v.errors.pop(); }, /refusals: /);
  bad((v) => { v.errors.push('syntax error at or near "x"'); }, /refusals: /);
  bad((v) => { v.errors[4] = 'permission denied for schema braunwork_private'; }, /refusals: /);
  bad(() => {}, /braunwork_private\.website_document_versions is not as it was before the checks/, rows(), { ...rows(), 'braunwork_private.website_document_versions': { rows: 10, md5: 'y' } });
  bad(() => {}, /braunwork_private\.website_requests is not as it was before the checks/, rows(), { ...rows(), 'braunwork_private.website_requests': { rows: 12, md5: 'changed' } });
  bad(() => {}, /is not as it was before the checks: null → null/, null, null);
  assert.ok(judgeW4Verify(undefined, undefined, undefined).length >= 3);
});

test('W4 SQL files of the runner: read only; the field names, limits and questions in them are the ones of the generated script', () => {
  const read = (name) => fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', name), 'utf8').replace(/\r\n/g, '\n');
  const code = (text) => text.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  const rules = W4_INPUTS.specs.photos;
  assert.deepEqual([...W4_FIELD_NAMES], rules.optional.filter((n) => n !== 'home_video'));
  assert.equal(rules.maxBytes, W4_PHOTOS_LIMIT.after);
  // The snapshot: the rule is asked for the field W3 added and for every W4 name, once each; the count of
  // versions that use a new field names exactly these fields (in the content and in the list of changed fields).
  const snap = code(read('w4_snapshot.sql'));
  assert.deepEqual([...snap.matchAll(/'(\w+)', bool_and\(pg_get_constraintdef\(con\.oid\) LIKE '%''(\w+)''%'\)/g)].map((m) => [m[1], m[2]]),
    ['home_video', ...W4_FIELD_NAMES].map((n) => [n, n]));
  const lists = [...snap.matchAll(/ARRAY\[('services_more_1'[^\]]*)\]/g)].map((m) => m[1].split(',').map((x) => x.trim().replace(/^'|'$/g, '')));
  assert.deepEqual(lists, [[...W4_FIELD_NAMES], [...W4_FIELD_NAMES]]);
  assert.match(snap, new RegExp(`'above_earlier_limit', count\\(\\*\\) FILTER \\(WHERE octet_length\\(v\\.content::text\\) > ${W4_PHOTOS_LIMIT.before}\\)`));
  assert.deepEqual([...snap.matchAll(/^SELECT '(w4_\w+)'/gm)].map((m) => m[1]), ['w4_fields_rule', 'w4_two_functions', 'w4_other_functions', 'w4_tables', 'w4_roles', 'w4_memberships',
    'w4_schema_rights', 'w4_schema_create', 'w4_published', 'w4_uses', 'w4_accepts_stored', 'w4_data']);
  assert.ok(!/@(?!>)|\b[0-9a-f]{8}-[0-9a-f]{4}-/.test(snap), 'no address and no ID in the snapshot');
  // The checks: the same 13 names; per list the fewest and the most entries of the rules and the running total (68 entries when every list is full).
  const v = read('verify_w4.sql');
  const vcode = code(v);
  assert.match(vcode, /^BEGIN READ ONLY;$/m);
  assert.equal(vcode.match(/^(BEGIN|ROLLBACK|COMMIT)\b.*$/gm).join(), 'BEGIN READ ONLY;,ROLLBACK;');
  const names = /^\\set vw_names 'ARRAY\[(.*)\]::text\[\]'$/m.exec(vcode)[1].split(',').map((x) => x.trim().replaceAll("''", ''));
  assert.deepEqual(names, [...W4_FIELD_NAMES]);
  const tuples = [.../^\\set vw_lists '\(VALUES (.*)\) AS f\(name, least_n, most_n, before_n\)'$/m.exec(vcode)[1].matchAll(/\(''(\w+)'', (\d+), (\d+), (\d+)\)/g)]
    .map((m) => [m[1], Number(m[2]), Number(m[3]), Number(m[4])]);
  let total = 0;
  const expected = W4_FIELD_NAMES.map((n) => { const row = [n, rules.fields[n][1], rules.fields[n][2], total]; total += rules.fields[n][2]; return row; });
  assert.deepEqual(tuples, expected);
  assert.equal(total, 68);
  // The limits in the size questions are the earlier and the new limit of the Photos document.
  assert.equal(vcode.split(`> ${W4_PHOTOS_LIMIT.before}`).length - 1, 1);
  assert.equal(vcode.split(`<= ${W4_PHOTOS_LIMIT.after}`).length - 1, 1);
  assert.equal(vcode.split(`> ${W4_PHOTOS_LIMIT.after}`).length - 1, 1);
  assert.equal(vcode.split(`(${W4_PHOTOS_LIMIT.before + 1} - octet_length(`).length - 1, 1);
  // Its questions, in order: what must be accepted, then what must be refused; every answer is a yes or no.
  const asked = [...vcode.matchAll(/^(?:EXECUTE vw_photos\(|SELECT )'(vw_\w+)'/gm)].map((m) => m[1]);
  assert.deepEqual(asked, ['vw_read_only', 'vw_published', ...W4_VERIFY_ACCEPTED, 'vw_sizes', ...W4_VERIFY_REFUSED, 'vw_rights']);
  assert.equal(vcode.split('braunwork_private.website_validate_content(').length - 1, 6); // the one prepared question, the published documents, the other document; three times as a name in the rights
  assert.ok(!/\bSET (LOCAL )?ROLE\b/.test(vcode));
  // No address, and one made-up ID only (the one the W3 snapshot uses; it belongs to no photo).
  assert.ok(!/@(?!>)/.test(vcode));
  assert.deepEqual([...new Set(vcode.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}\b/g))], ['0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b']);
  assert.ok(read('w3_snapshot.sql').includes('0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'));
});

// ---- W5, highlights, Process video and further team pictures: P28/P29 ----

const w5Sigs = Object.keys(W5_FUNCTION_MD5);
const w5Hash = (n) => ({ count: n, md5: String(n).repeat(32).slice(0, 32) });
// sql/w5_snapshot.sql before the change: W4 and every earlier stage, nothing of W5.
const w5Before = () => ({
  w5_fields_rule: { count: 1, validated: true, earlier: true, ...Object.fromEntries(W5_FIELD_NAMES.map((n) => [n, false])) },
  w5_two_functions: Object.fromEntries(w5Sigs.map((s) => [s, { owner: s.startsWith('public.') ? 'braunwork_website_editor' : 'postgres', acl: '{x=X/x}',
    security_definer: s.startsWith('public.'), config: '{"search_path=\\"\\""}', volatility: s.startsWith('public.') ? 'v' : 's', md5: W5_FUNCTION_MD5[s].w4 }])),
  w5_other_functions: w5Hash(87), w5_tables: w5Hash(31), w5_roles: w5Hash(34), w5_memberships: w5Hash(26),
  w5_schema_rights: { public: '{a=U/o}', braunwork_private: '{b=U/o}' },
  w5_schema_create: { braunwork_website_access_admin: false, braunwork_website_editor: false, braunwork_website_publisher: false },
  w5_published: Object.fromEntries(W2_ALL_KEYS.map((k) => [k, `h-${k}`])),
  w5_uses: { versions: 0, home_largest_bytes: 1282, photos_largest_bytes: 9120 },
  w5_accepts_stored: { versions: 21, ok: true },
  w5_data: { ...Object.fromEntries(W5_WEBSITE_TABLES.map((t, i) => [t, { rows: 9 + i, md5: `m${i}` }])), 'public.inquiries': { rows: 4, md5: 'q' } },
});
const w5After = () => {
  const s = w5Before();
  for (const n of W5_FIELD_NAMES) s.w5_fields_rule[n] = true;
  for (const sig of w5Sigs) s.w5_two_functions[sig].md5 = W5_FUNCTION_MD5[sig].w5;
  return s;
};

test('W5 readiness: W4 there exactly, nothing of W5 yet, no stored version uses a new field, every stored version passes; a second run stops here', () => {
  assert.deepEqual(w5Sigs.sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)']);
  assert.deepEqual(w5Sigs, w4Sigs);
  assert.equal(W5_WEBSITE_TABLES.length, 5);
  assert.deepEqual(w5Readiness(w5Before()), []);
  const bad = (change, match) => {
    const s = w5Before();
    change(s);
    const problems = w5Readiness(s);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.w5_fields_rule.count = 0; s.w5_fields_rule.validated = null; }, /not there or not validated/);
  bad((s) => { s.w5_fields_rule.validated = false; }, /not there or not validated/);
  bad((s) => { s.w5_fields_rule.earlier = false; }, /W4 is not applied here/);
  bad((s) => { s.w5_fields_rule.earlier = null; }, /W4 is not applied here/);
  bad((s) => { s.w5_fields_rule.process_video = true; }, /already lists: process_video \(W5 is applied/);
  bad((s) => { delete s.w5_fields_rule.highlights; }, /already lists: highlights \(W5 is applied, or the rule could not be read\)/);
  bad((s) => { delete s.w5_two_functions[w5Sigs[0]]; }, /the two functions W5 replaces were not found/);
  bad((s) => { s.w5_two_functions[w5Sigs[0]].md5 = 'other'; }, /does not have its W4 text/);
  // The W3 text (W4 not applied) is not the W4 text either.
  bad((s) => { s.w5_two_functions[w5Sigs[0]].md5 = W4_FUNCTION_MD5[w5Sigs[0]].w3; }, /does not have its W4 text/);
  bad((s) => { s.w5_two_functions[w5Sigs[1]].md5 = W5_FUNCTION_MD5[w5Sigs[1]].w5; }, /already has its W5 text/);
  bad((s) => { s.w5_uses.versions = 1; }, /stored versions that use a new field: \{"versions":1/);
  bad((s) => { delete s.w5_uses; }, /stored versions that use a new field: null/);
  // One stored version the rules refuse: the snapshot line is missing.
  bad((s) => { delete s.w5_accepts_stored; }, /not every stored version passes the rules in place: null/);
  bad((s) => { s.w5_accepts_stored.ok = false; }, /not every stored version passes/);
  bad((s) => { s.w5_accepts_stored.versions = 3; }, /not every stored version passes/);
  bad((s) => { delete s.w5_published.home; }, /not every website document is published/);
  bad((s) => { s.w5_published.blog = 'h'; }, /not every website document is published/);
  bad((s) => { s.w5_schema_create.braunwork_website_editor = true; }, /may create objects in schema public/);
  bad((s) => { s.w5_schema_create = {}; }, /may create objects in schema public/);
  for (const k of ['w5_other_functions', 'w5_tables', 'w5_roles', 'w5_memberships', 'w5_schema_rights']) bad((s) => { delete s[k]; }, new RegExp(`${k} could not be read`));
  bad((s) => { delete s.w5_data[W5_WEBSITE_TABLES[2]]; }, /the stored rows could not be read/);
  bad((s) => { delete s.w5_data; }, /the stored rows could not be read/);
  assert.deepEqual(w5Readiness(undefined), ['the W5 snapshot could not be read']);
  assert.deepEqual(w5Readiness({}), ['the W5 snapshot could not be read']);
  // The size of the largest stored contents is evidence, not a condition (W5 changes no size limit).
  const large = w5Before();
  large.w5_uses.photos_largest_bytes = 32768;
  assert.deepEqual(w5Readiness(large), []);
  // After the change: every new name is listed and both functions have the W5 text, so a second run stops here.
  const again = w5Readiness(w5After());
  assert.equal(again.length, 3);
  assert.match(again[0], /^the rule about field names already lists: highlights, process_video, about_team_more \(W5 is applied/);
  assert.ok(again.slice(1).every((p) => / already has its W5 text$/.test(p)));
});

test('W5: whether the change is there is told by the text of the two functions; stored rows compared table by table', () => {
  assert.equal(w5Committed(w5Before()), 'no');
  assert.equal(w5Committed(w5After()), 'yes');
  const half = w5After();
  half.w5_two_functions[w5Sigs[0]].md5 = W5_FUNCTION_MD5[w5Sigs[0]].w4;
  assert.equal(w5Committed(half), 'unknown');
  const other = w5Before();
  other.w5_two_functions[w5Sigs[1]].md5 = 'other';
  assert.equal(w5Committed(other), 'unknown');
  assert.equal(w5Committed({}), 'unknown');
  assert.equal(w5Committed(undefined), 'unknown');
  assert.deepEqual(w5DataChanges(w5Before(), w5After()), []);
  const busy = w5After();
  busy.w5_data['public.inquiries'] = { rows: 5, md5: 'r' };
  assert.deepEqual(w5DataChanges(w5Before(), busy), ['public.inquiries: {"rows":4,"md5":"q"} → {"rows":5,"md5":"r"}']);
  assert.deepEqual(w5DataChanges(undefined, busy), ['the stored rows could not be read']);
});

test('judging W5 from outside: the field-name rule lists the new names, the two functions get the generated text with owner, grants and settings as before; everything else as before', () => {
  assert.deepEqual(judgeW5(w5Before(), w5After()), []);
  // Somebody working outside the website while the change ran: evidence (w5DataChanges), not a problem.
  const busy = w5After();
  busy.w5_data['public.inquiries'] = { rows: 5, md5: 'r' };
  assert.deepEqual(judgeW5(w5Before(), busy), []);
  const bad = (change, match) => {
    const a = w5Before();
    const b = w5After();
    change(b, a);
    const problems = judgeW5(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.w5_other_functions.md5 = 'x'; }, /w5_other_functions differs/);
  bad((b) => { b.w5_other_functions.count = 88; }, /w5_other_functions differs/);
  bad((b) => { b.w5_tables.md5 = 'x'; }, /w5_tables differs/);
  bad((b) => { b.w5_roles.count = 35; }, /w5_roles differs/);
  bad((b) => { b.w5_memberships.count = 27; }, /w5_memberships differs/);
  bad((b) => { b.w5_schema_rights.public = '{editor=UC/o}'; }, /w5_schema_rights differs/);
  bad((b) => { b.w5_schema_create.braunwork_website_editor = true; }, /w5_schema_create differs/);
  bad((b) => { b.w5_published.home = 'other'; }, /w5_published differs/);
  bad((b) => { b.w5_uses.versions = 1; }, /w5_uses differs/);
  bad((b) => { b.w5_uses.home_largest_bytes = 1300; }, /w5_uses differs/);
  bad((b) => { b.w5_accepts_stored.versions = 22; }, /w5_accepts_stored differs/);
  bad((b) => { delete b.w5_accepts_stored; }, /w5_accepts_stored differs from the state before W5 \(or could not be read\)/);
  for (const t of W5_WEBSITE_TABLES) bad((b) => { b.w5_data[t].md5 = 'changed'; }, new RegExp(`the stored rows of ${t.replace('.', '\\.')} differ`));
  bad((b) => { b.w5_data[W5_WEBSITE_TABLES[0]].rows += 1; }, /the stored rows of braunwork_private\.website_document_versions differ/);
  bad((b) => { delete b.w5_data; }, /the stored rows of .* \(or could not be read\)/);
  bad((b) => { b.w5_fields_rule.about_team_more = false; }, /does not list: about_team_more/);
  bad((b) => { b.w5_fields_rule.highlights = null; }, /does not list: highlights/);
  bad((b) => { b.w5_fields_rule.validated = false; }, /not there, not validated or lost a name afterwards/);
  bad((b) => { b.w5_fields_rule.earlier = false; }, /not there, not validated or lost a name afterwards/);
  bad((b) => { b.w5_two_functions[w5Sigs[0]].md5 = W5_FUNCTION_MD5[w5Sigs[0]].w4; }, /does not have the generated W5 text/);
  bad((b) => { b.w5_two_functions[w5Sigs[1]].md5 = 'other'; }, /does not have the generated W5 text/);
  bad((b) => { b.w5_two_functions[w5Sigs[1]].owner = 'postgres'; }, /owner, grants or settings changed/);
  bad((b) => { b.w5_two_functions[w5Sigs[1]].acl = '{=X/x}'; }, /owner, grants or settings changed/);
  bad((b) => { b.w5_two_functions[w5Sigs[1]].security_definer = false; }, /owner, grants or settings changed/);
  bad((b) => { b.w5_two_functions[w5Sigs[0]].config = ''; }, /owner, grants or settings changed/);
  bad((b) => { b.w5_two_functions[w5Sigs[0]].volatility = 'v'; }, /owner, grants or settings changed/);
  bad((b) => { delete b.w5_two_functions[w5Sigs[0]]; }, /were not found afterwards/);
  bad((b, a) => { a.w5_fields_rule.highlights = true; }, /before the change: .*already lists: highlights/);
  bad((b, a) => { a.w5_uses.versions = 1; b.w5_uses.versions = 1; }, /before the change: stored versions that use a new field/);
  assert.ok(judgeW5(w5Before(), undefined).some((p) => /after the change could not be read/.test(p)));
  assert.ok(judgeW5(undefined, undefined).length >= 2);
  // The state before is not the state after: nothing was applied.
  assert.ok(judgeW5(w5Before(), w5Before()).length >= 3);
});

test('judging the W5 checks: exact answers and exactly the fifteen expected refusals; nothing stored', () => {
  const rows = () => w5Before().w5_data;
  const good = () => ({ status: 0, values: {
    v5_read_only: { read_only: true }, v5_published: { documents: 9, ok: true }, ...Object.fromEntries(W5_VERIFY_ACCEPTED.map((k) => [k, { ok: true }])),
    v5_sizes: { both_new_fields_within_limit: true, over_above_limit: true },
    v5_rights: { anon_check: false, authenticated_check: false, service_role_check: false, anon_save: false, authenticated_save: false, service_role_save: true } },
  errors: W5_VERIFY_REFUSED.map(() => W5_VERIFY_ERROR) });
  assert.equal(W5_VERIFY_ACCEPTED.length, 13);
  assert.equal(W5_VERIFY_REFUSED.length, 15);
  assert.equal(W5_VERIFY_ERROR, 'Invalid content.');
  assert.deepEqual(judgeW5Verify(good(), rows(), rows()), []);
  // The other tables may move while the checks run (people working); the five website tables may not.
  assert.deepEqual(judgeW5Verify(good(), rows(), { ...rows(), 'public.inquiries': { rows: 5, md5: 'r' } }), []);
  const bad = (change, match, before = rows(), after = rows()) => {
    const v = good();
    change(v);
    const problems = judgeW5Verify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((v) => { v.status = 3; }, /psql exit 3/);
  bad((v) => { v.values.v5_read_only.read_only = false; }, /v5_read_only/);
  bad((v) => { v.values.v5_published.documents = 8; }, /v5_published/);
  bad((v) => { delete v.values.v5_published; }, /v5_published: null/);
  for (const k of W5_VERIFY_ACCEPTED) bad((v) => { delete v.values[k]; }, new RegExp(`${k}: null, expected \\{"ok":true\\}`));
  bad((v) => { v.values.v5_three_highlights.ok = false; }, /v5_three_highlights/);
  bad((v) => { v.values.v5_sizes.both_new_fields_within_limit = false; }, /v5_sizes/);
  bad((v) => { v.values.v5_sizes.over_above_limit = false; }, /v5_sizes/);
  bad((v) => { v.values.v5_rights.service_role_check = true; }, /v5_rights/);
  bad((v) => { v.values.v5_rights.authenticated_save = true; }, /v5_rights/);
  bad((v) => { v.values.v5_rights.service_role_save = false; }, /v5_rights/);
  // Faulty content that was accepted: its line appears and one refusal is missing.
  for (const k of W5_VERIFY_REFUSED) bad((v) => { v.values[k] = { ok: true }; v.errors.pop(); }, new RegExp(`${k}: faulty content was accepted`));
  bad((v) => { v.errors.pop(); }, /refusals: /);
  bad((v) => { v.errors.push('syntax error at or near "x"'); }, /refusals: /);
  bad((v) => { v.errors[4] = 'permission denied for schema braunwork_private'; }, /refusals: /);
  bad(() => {}, /braunwork_private\.website_document_versions is not as it was before the checks/, rows(), { ...rows(), 'braunwork_private.website_document_versions': { rows: 10, md5: 'y' } });
  bad(() => {}, /braunwork_private\.website_requests is not as it was before the checks/, rows(), { ...rows(), 'braunwork_private.website_requests': { rows: 12, md5: 'changed' } });
  bad(() => {}, /is not as it was before the checks: null → null/, null, null);
  assert.ok(judgeW5Verify(undefined, undefined, undefined).length >= 3);
});

test('W5 SQL files of the runner: read only; the field names, limits and questions in them are the ones of the generated script', () => {
  const read = (name) => fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', name), 'utf8').replace(/\r\n/g, '\n');
  const code = (text) => text.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  const photos = W5_INPUTS.specs.photos;
  const home = W5_INPUTS.specs.home;
  assert.deepEqual([...W5_FIELD_NAMES], [...home.optional, ...photos.optional.slice(W4_INPUTS.specs.photos.optional.length)]);
  assert.deepEqual(home.optional, ['highlights']);
  // No size limit changes.
  for (const key of W5_INPUTS.pageKeys) assert.equal(W5_INPUTS.specs[key].maxBytes, W4_INPUTS.specs[key].maxBytes, key);
  // The snapshot: the rule is asked for every field W3 and W4 added (all at once) and for every W5 name, once each;
  // the count of versions that use a new field names exactly these fields, per document, in the content and in the three lists of field names.
  const snap = code(read('w5_snapshot.sql'));
  assert.deepEqual([...snap.matchAll(/'(\w+)', bool_and\(pg_get_constraintdef\(con\.oid\) LIKE '%''(\w+)''%'\)/g)].map((m) => [m[1], m[2]]),
    W5_FIELD_NAMES.map((n) => [n, n]));
  const earlier = /unnest\(ARRAY\[([^\]]*)\]\) AS e\(name\)/.exec(snap)[1].split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
  assert.deepEqual(earlier, W4_INPUTS.pageKeys.flatMap((key) => W4_INPUTS.specs[key].optional));
  assert.equal(earlier.length, 17);
  const uses = /SELECT 'w5_uses'[\s\S]*?;\n/.exec(snap)[0];
  assert.equal(uses.split("ARRAY['highlights']").length - 1, 3);
  assert.equal(uses.split("v.content ? 'highlights'").length - 1, 1);
  assert.equal(uses.split("ARRAY['process_video', 'about_team_more']").length - 1, 4);
  assert.match(uses, /v\.doc_key = 'home' AND \(v\.content \? 'highlights'/);
  assert.match(uses, /v\.doc_key = 'photos' AND \(v\.content \?\| ARRAY\['process_video', 'about_team_more'\]/);
  assert.deepEqual([...snap.matchAll(/^SELECT '(w5_\w+)'/gm)].map((m) => m[1]), ['w5_fields_rule', 'w5_two_functions', 'w5_other_functions', 'w5_tables', 'w5_roles', 'w5_memberships',
    'w5_schema_rights', 'w5_schema_create', 'w5_published', 'w5_uses', 'w5_accepts_stored', 'w5_data']);
  assert.ok(!/@(?!>)|\b[0-9a-f]{8}-[0-9a-f]{4}-/.test(snap), 'no address and no ID in the snapshot');
  // Apart from its own keys, the snapshot asks the same questions as the W4 snapshot.
  const statements = (text) => code(text).split(';\n').filter((s) => /^\s*SELECT '(w[45])_(other_functions|tables|roles|memberships|schema_rights|schema_create|published|accepts_stored|data|two_functions)'/.test(s))
    .map((s) => s.replace(/'w[45]_/g, "'wN_").trim());
  assert.deepEqual(statements(read('w5_snapshot.sql')), statements(read('w4_snapshot.sql')));
  // The checks: the two Photos names; every list of photo spots that may be left out with its most entries (75 in all).
  const v = read('verify_w5.sql');
  const vcode = code(v);
  assert.match(vcode, /^BEGIN READ ONLY;$/m);
  assert.equal(vcode.match(/^(BEGIN|ROLLBACK|COMMIT)\b.*$/gm).join(), 'BEGIN READ ONLY;,ROLLBACK;');
  const names = /^\\set v5_names 'ARRAY\[(.*)\]::text\[\]'$/m.exec(vcode)[1].split(',').map((x) => x.trim().replaceAll("''", ''));
  assert.deepEqual(names, photos.optional.slice(W4_INPUTS.specs.photos.optional.length));
  const tuples = [.../^\\set v5_lists '\(VALUES (.*)\) AS f\(name, most_n\)'$/m.exec(vcode)[1].matchAll(/\(''(\w+)'', (\d+)\)/g)].map((m) => [m[1], Number(m[2])]);
  const spot = JSON.stringify(photos.fields.services[3]);
  const expected = photos.optional.filter((n) => JSON.stringify(photos.fields[n][3]) === spot).map((n) => [n, photos.fields[n][2]]);
  assert.deepEqual(tuples, expected);
  assert.equal(tuples.reduce((n, [, most]) => n + most, 0), 75);
  // The highlight rules the checks lean on: at most three, two kinds, an address of 1 to 80 characters.
  assert.deepEqual(home.fields.highlights, ['o', 0, 3, { kind: ['c', ['project', 'service']], ref: ['s', 1, 80] }]);
  assert.equal(vcode.split("repeat('r', 80)").length - 1, 1);
  assert.equal(vcode.split("repeat('r', 81)").length - 1, 1);
  assert.equal(vcode.split(`<= ${photos.maxBytes}`).length - 1, 1);
  assert.equal(vcode.split(`> ${photos.maxBytes}`).length - 1, 1);
  // Its questions, in order: what must be accepted, then what must be refused; every answer is a yes or no.
  const asked = [...vcode.matchAll(/^(?:EXECUTE v5_(?:home|photos)\(|SELECT )'(v5_\w+)'/gm)].map((m) => m[1]);
  assert.deepEqual(asked, ['v5_read_only', 'v5_published', ...W5_VERIFY_ACCEPTED, 'v5_sizes', ...W5_VERIFY_REFUSED, 'v5_rights']);
  assert.equal(vcode.split('braunwork_private.website_validate_content(').length - 1, 7); // the two prepared questions, the published documents, the About document; three times as a name in the rights
  assert.ok(!/\bSET (LOCAL )?ROLE\b/.test(vcode));
  // No address, and one made-up ID only (the one the W3 and W4 checks use; it belongs to no photo and no video).
  assert.ok(!/@(?!>)/.test(vcode));
  assert.deepEqual([...new Set(vcode.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}\b/g))], ['0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b']);
});

test('a stopped phase is recorded as not ok, with its problems', () => {
  assert.deepEqual(stoppedRecord(['p'], { ok: true, steps: {}, x: 1 }), { ok: false, steps: {}, x: 1, problems: ['p'] });
});

// ---- Project films (P5): P30/P31 ----

// sql/films_snapshot.sql before the change (shape as read in the runner rehearsal of 2026-12-24; the long lists shortened).
const filmsBefore = () => ({
  f_function: { count: 1, owner: 'postgres', acl: '{postgres=X/postgres}', config: '{search_path=""}', security_definer: false, search_path_empty: true, volatility: 'v',
    returns: 'trigger', arguments: 0, api_roles_may_call: false, triggers: ['public.project_website:project_website_stamp:O'], md5: FILMS_FUNCTION_MD5.p4 },
  f_other_functions: { count: 88, md5: 'f' }, f_other_tables: { count: 31, md5: 't' }, f_film_table: null, f_film_policies: [], f_film_grants: {}, f_film_acl: { others: 0, public: 0 },
  f_roles: { count: 34, md5: 'r' }, f_memberships: { count: 26, md5: 'm' }, f_schema_rights: { public: 's' },
  f_rows: { films: null, drafts: 2, published: 1 }, f_uses: { drafts: 0, published: 0 }, f_shapes: { drafts: 2, published: 1 }, f_leftovers: { count: 0 },
  f_data: { 'public.projects': { rows: 2, md5: 'a' }, 'public.project_website': { rows: 2, md5: 'b' }, 'public.project_published': { rows: 1, md5: 'c' },
    'public.project_photos': { rows: 9, md5: 'd' }, 'public.inquiries': { rows: 4, md5: 'e' } },
});
const filmsAfter = () => {
  const s = filmsBefore();
  const plain = (x) => JSON.parse(JSON.stringify(x));
  s.f_function.md5 = FILMS_FUNCTION_MD5.p5;
  s.f_film_table = plain(FILM_TABLE);
  s.f_film_policies = plain(FILM_POLICIES);
  s.f_film_grants = plain(FILM_GRANTS);
  s.f_rows.films = 0;
  s.f_data['public.project_videos'] = { rows: 0, md5: 'd41d8cd98f00b204e9800998ecf8427e' };
  return s;
};

test('project films, readiness: the draft check has exactly its P4 text and settings, no film table yet, no stored row has a film; a second run stops here', () => {
  assert.equal(FILMS_FUNCTION_MD5.p4, JOURNEY_NOTES_FUNCTION_MD5.p4);
  assert.notEqual(FILMS_FUNCTION_MD5.p5, FILMS_FUNCTION_MD5.p4);
  assert.deepEqual(filmsReadiness(filmsBefore()), []);
  const bad = (change, match) => {
    const s = filmsBefore();
    change(s);
    const problems = filmsReadiness(s);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.f_function = { count: 0 }; }, /was not found \(the project website side is not applied\)/);
  bad((s) => { s.f_function.md5 = 'other'; }, /does not have its P4 text/);
  bad((s) => { s.f_function.md5 = JOURNEY_FUNCTION_MD5.p3; }, /switch and descriptions \(P4\) are not applied here/);
  bad((s) => { s.f_function.md5 = JOURNEY_FUNCTION_MD5.p2; }, /the Build Journey \(P3, P4\) is not applied here/);
  bad((s) => { s.f_function.owner = 'supabase_admin'; }, /owned by supabase_admin, not postgres/);
  bad((s) => { s.f_function.security_definer = true; }, /settings of the function/);
  bad((s) => { s.f_function.api_roles_may_call = true; }, /an API role may call the function directly/);
  bad((s) => { s.f_function.triggers.push('public.projects:other:O'); }, /not used by exactly the one draft trigger/);
  // A film table of any shape already there (made by hand, or half of an earlier attempt): the change never starts.
  bad((s) => { s.f_film_table = { owner: 'postgres' }; }, /the film table public\.project_videos exists already/);
  bad((s) => { s.f_rows.films = 0; }, /the film table can already be counted/);
  bad((s) => { s.f_uses.drafts = 1; }, /stored rows that already have a film/);
  bad((s) => { s.f_uses.published = 1; }, /stored rows that already have a film/);
  bad((s) => { s.f_shapes.drafts = 1; }, /does not have the fields the rules allow/);
  bad((s) => { s.f_rows.published = null; }, /does not have the fields the rules allow/);
  bad((s) => { s.f_leftovers.count = 1; }, /p3_selftest, p4_selftest or p5_selftest exists/);
  bad((s) => { delete s.f_roles; }, /f_roles could not be read/);
  bad((s) => { s.f_data = {}; }, /the stored rows could not be read/);
  assert.deepEqual(filmsReadiness(undefined), ['the project film snapshot could not be read']);
  assert.deepEqual(filmsReadiness({}), ['the project film snapshot could not be read']);
  // After the change: a second run stops at the readiness check, with the reasons said in so many words.
  assert.deepEqual(filmsReadiness(filmsAfter()), ['the project films are already applied (the function has its P5 text)', 'the film table public.project_videos exists already',
    'the film table can already be counted: 0']);
});

test('project films: whether the change is there is told by the function text and the table together; stored rows compared table by table', () => {
  assert.equal(filmsCommitted(filmsBefore()), 'no');
  assert.equal(filmsCommitted(filmsAfter()), 'yes');
  const half = filmsAfter();
  half.f_film_table = null;
  assert.equal(filmsCommitted(half), 'unknown');
  const other = filmsBefore();
  other.f_film_table = { owner: 'postgres' };
  assert.equal(filmsCommitted(other), 'unknown');
  assert.equal(filmsCommitted({ f_function: { md5: 'other' }, f_film_table: null }), 'unknown');
  assert.equal(filmsCommitted(undefined), 'unknown');
  // The new, empty film table is the change itself, not a difference; a row in it, or any other change, is.
  assert.deepEqual(filmsDataChanges(filmsBefore(), filmsAfter()), []);
  const filled = filmsAfter();
  filled.f_data['public.project_videos'] = { rows: 1, md5: 'x' };
  assert.deepEqual(filmsDataChanges(filmsBefore(), filled), ['public.project_videos: null → {"rows":1,"md5":"x"}']);
  const busy = filmsAfter();
  busy.f_data['public.inquiries'] = { rows: 5, md5: 'e2' };
  assert.deepEqual(filmsDataChanges(filmsBefore(), busy), ['public.inquiries: {"rows":4,"md5":"e"} → {"rows":5,"md5":"e2"}']);
  assert.deepEqual(filmsDataChanges(undefined, filmsAfter()), ['the stored rows could not be read']);
});

test('judging the project films from outside: the one function has the P5 text with owner, rights, settings and trigger as before; the new table exactly as designed and empty; everything else as before', () => {
  assert.deepEqual(judgeFilms(filmsBefore(), filmsAfter()), []);
  assert.deepEqual({ ...FILMS_SCHEMA_DIFF }, { removed: 2, added: 156 });
  // People working while it runs: a draft saved right after the change (without a film) is not a problem of the change.
  const busy = filmsAfter();
  busy.f_rows = { films: 0, drafts: 3, published: 1 };
  busy.f_shapes = { drafts: 3, published: 1 };
  busy.f_data['public.project_website'] = { rows: 3, md5: 'n' };
  assert.deepEqual(judgeFilms(filmsBefore(), busy), []);
  const bad = (change, match) => {
    const a = filmsBefore();
    const b = filmsAfter();
    change(b, a);
    const problems = judgeFilms(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.f_function.md5 = FILMS_FUNCTION_MD5.p4; }, /does not have the P5 text of the file/);
  bad((b) => { b.f_function.md5 = 'other'; }, /does not have the P5 text of the file/);
  bad((b) => { b.f_function.acl = '{postgres=X/postgres,anon=X/postgres}'; }, /the function's acl changed/);
  bad((b) => { b.f_function.config = null; }, /the function's config changed/);
  bad((b) => { b.f_function.owner = 'supabase_admin'; }, /owned by supabase_admin/);
  bad((b) => { b.f_function.triggers = []; }, /the function's triggers changed/);
  for (const k of ['f_other_functions', 'f_other_tables', 'f_roles', 'f_memberships', 'f_schema_rights', 'f_leftovers']) {
    bad((b) => { b[k] = { changed: true }; }, new RegExp(`${k} differs`));
    bad((b) => { delete b[k]; }, new RegExp(`${k} differs`));
  }
  // The film table, its rules, policies and rights: exactly as designed, each part on its own.
  bad((b) => { b.f_film_table = null; }, /the film table is not as designed: null/);
  bad((b) => { b.f_film_table.forced = false; }, /the film table is not as designed/);
  bad((b) => { b.f_film_table.owner = 'supabase_admin'; }, /the film table is not as designed/);
  bad((b) => { b.f_film_table.columns.pop(); }, /the film table is not as designed/);
  bad((b) => { b.f_film_table.columns[6] = 'created_by uuid t auth.uid()'; }, /the film table is not as designed/);
  bad((b) => { b.f_film_table.constraints[2] = b.f_film_table.constraints[2].replace('41943040', '52428800'); }, /the film table is not as designed/);
  bad((b) => { b.f_film_table.link.on_delete = 'c'; }, /the film table is not as designed/);
  bad((b) => { b.f_film_table.indexes.pop(); }, /the film table is not as designed/);
  bad((b) => { b.f_film_table.triggers = 1; }, /the film table is not as designed/);
  bad((b) => { b.f_film_table.realtime = 1; }, /the film table is not as designed/);
  bad((b) => { b.f_film_policies.pop(); }, /the policies of the film table are not as designed/);
  bad((b) => { b.f_film_policies[1].same_as_photos = false; }, /the policies of the film table are not as designed/);
  bad((b) => { b.f_film_policies[0].roles = ['authenticated', 'anon']; }, /the policies of the film table are not as designed/);
  bad((b) => { b.f_film_grants.anon.table = ['SELECT']; }, /the rights on the film table are not as designed/);
  bad((b) => { b.f_film_grants.service_role.select_columns = ['id']; }, /the rights on the film table are not as designed/);
  bad((b) => { b.f_film_grants.authenticated.update_columns = ['seconds']; }, /the rights on the film table are not as designed/);
  bad((b) => { b.f_film_grants.authenticated.insert_columns.push('created_by'); }, /the rights on the film table are not as designed/);
  bad((b) => { b.f_film_acl.public = 1; }, /rights for PUBLIC or another role/);
  bad((b) => { b.f_rows.films = 1; }, /the film table is not empty/);
  bad((b) => { b.f_uses.published = 1; }, /stored rows that have a film/);
  bad((b) => { b.f_shapes.drafts = 1; }, /does not have the fields the rules allow/);
  bad((b, a) => { a.f_function.md5 = FILMS_FUNCTION_MD5.p5; }, /before the change: the project films are already applied/);
  bad((b, a) => { a.f_film_table = { owner: 'postgres' }; }, /before the change: the film table public\.project_videos exists already/);
  assert.ok(judgeFilms(filmsBefore(), undefined).some((p) => /after the change could not be read/.test(p)));
  assert.ok(judgeFilms(undefined, undefined).length >= 2);
});

test('judging the project film checks: exact answers and exactly the expected refusals, with or without a staff member who has no project access; nothing kept', () => {
  const E = FILMS_VERIFY_ERRORS;
  assert.equal(E.shape, JOURNEY_VERIFY_ERRORS.shape);
  assert.equal(FILMS_VERIFY_REFUSED_SHAPES, 10);
  assert.deepEqual([...FILMS_VERIFY_TABLES], [...JOURNEY_VERIFY_TABLES, 'public.project_videos']);
  const rows = () => Object.fromEntries(FILMS_VERIFY_TABLES.map((t, i) => [t, { rows: i, md5: 'x' }]));
  const good = (staff = true) => ({ status: 0, values: {
    vf_people: { admin: true, staff }, vf_photos: { rows: 4 }, vf_plain_draft: { rows: 1, creator_is_caller: true, seven_fields: true },
    vf_films_added: { rows: 2, adder_is_caller: true, dated: true }, vf_film_saved: { rows: 1, editor_is_caller: true, eight_fields: true, as_sent: true },
    vf_draft_kept: { rows: 1, film_as_sent: true }, vf_publish: { rows: 1, publisher_is_caller: true, film_as_sent: true },
    vf_service_read: { rows: 1, eight_fields: true, film_as_sent: true }, ...(staff ? { vf_staff_read: { films: 2 } } : {}), vf_stranger_read: { films: 0 },
    vf_film_removed: { rows: 1, seven_fields: true }, vf_published_without: { rows: 1, seven_fields: true },
    vf_rows_inside: { own_films: 2, own_drafts: 1, own_published: 1, own_with_film: 0 } },
  errors: [...Array.from({ length: FILMS_VERIFY_REFUSED_SHAPES }, () => E.shape), E.deniedFilms, E.deniedFilms, E.deniedFilms, ...(staff ? [E.rlsFilms] : []), E.deniedFilms] });
  // Both answers as the two runner rehearsals of 2026-12-24 gave them (with and without such a staff member).
  assert.equal(good(true).errors.length, 15);
  assert.equal(good(false).errors.length, 14);
  assert.deepEqual(judgeFilmsVerify(good(true), rows(), rows()), []);
  assert.deepEqual(judgeFilmsVerify(good(false), rows(), rows()), []);
  const bad = (change, match, before = rows(), after = rows(), staff = true) => {
    const v = good(staff);
    change(v);
    const problems = judgeFilmsVerify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((v) => { v.status = 3; }, /psql exit 3/);
  bad((v) => { v.values.vf_people.admin = false; }, /no active administrator/);
  bad((v) => { delete v.values.vf_people.staff; }, /no active administrator/);
  bad((v) => { v.values.vf_photos.rows = 3; }, /vf_photos/);
  bad((v) => { v.values.vf_plain_draft.seven_fields = false; }, /vf_plain_draft/);
  bad((v) => { v.values.vf_films_added.adder_is_caller = false; }, /vf_films_added/);
  bad((v) => { v.values.vf_films_added.dated = false; }, /vf_films_added/);
  bad((v) => { v.values.vf_film_saved.as_sent = false; }, /vf_film_saved/);
  bad((v) => { delete v.values.vf_film_saved; }, /vf_film_saved: null/);
  bad((v) => { v.values.vf_draft_kept.film_as_sent = false; }, /vf_draft_kept/);
  bad((v) => { v.values.vf_publish.rows = 0; }, /vf_publish/);
  bad((v) => { v.values.vf_service_read.film_as_sent = false; }, /vf_service_read/);
  bad((v) => { v.values.vf_staff_read.films = 0; }, /vf_staff_read/);
  bad((v) => { v.values.vf_staff_read = { films: 2 }; }, /vf_staff_read present although no staff member was found/, rows(), rows(), false);
  bad((v) => { v.values.vf_stranger_read.films = 2; }, /vf_stranger_read/);
  bad((v) => { v.values.vf_film_removed.seven_fields = false; }, /vf_film_removed/);
  bad((v) => { v.values.vf_published_without.rows = 0; }, /vf_published_without/);
  bad((v) => { v.values.vf_rows_inside.own_with_film = 1; }, /vf_rows_inside/);
  bad((v) => { v.values.vf_service_films = { films: 2 }; }, /vf_service_films: the role was allowed to read the film table/);
  bad((v) => { v.values.vf_anon_films = { films: 0 }; }, /vf_anon_films: the role was allowed to read the film table/);
  // A wrong film that was accepted, or a change of a film row that went through, is one refusal fewer; any other error text is one too many.
  bad((v) => { v.errors.shift(); }, /refusals: /);
  bad((v) => { v.errors.splice(10, 1); }, /refusals: /);
  bad((v) => { v.errors.push('syntax error at or near "x"'); }, /refusals: /);
  bad((v) => { v.errors[13] = E.deniedFilms; }, /refusals: /);
  // A staff member was found, but adding a film was not refused for them (or the other way round).
  bad((v) => { v.errors.splice(13, 1); }, /refusals: /);
  bad((v) => { v.errors.splice(13, 0, E.rlsFilms); }, /refusals: /, rows(), rows(), false);
  bad(() => {}, /public\.project_videos does not hold as many rows as before the checks: 4 → 6/, rows(), { ...rows(), 'public.project_videos': { rows: 6, md5: 'y' } });
  bad(() => {}, /does not hold as many rows as before the checks: null/, null, null);
  assert.ok(judgeFilmsVerify(undefined, undefined, undefined).length >= 2);
});

test('project films, SQL: the pinned hashes are the texts in the files; the script is one transaction that changes the one function and adds the one table; the rollback holds the P4 text; the runner files read only or roll back', () => {
  const md5 = (t) => createHash('md5').update(t).digest('hex');
  const body = (text) => {
    const at = text.indexOf('CREATE OR REPLACE FUNCTION braunwork_private.project_website_stamp()\n');
    assert.ok(at > 0);
    assert.equal(text.indexOf('CREATE OR REPLACE FUNCTION braunwork_private.project_website_stamp()\n', at + 1), -1);
    const open = text.indexOf('AS $$', at);
    const close = text.indexOf('\n$$;', open);
    assert.ok(open > at && close > open);
    return text.slice(open + 'AS $$'.length, close + 1);
  };
  const sqlText = bytes('films').toString('utf8');
  const rollback = fs.readFileSync(path.join(REPO, 'backend', 'sql', 'p5_project_films_rollback.sql'), 'utf8');
  for (const t of [sqlText, rollback]) {
    assert.ok(!t.includes('\r'));
    assert.ok([...t].every((ch) => ch.codePointAt(0) < 128), 'plain ASCII');
    assert.equal(t.split('\n').filter((l) => l === 'BEGIN;').length, 1);
    assert.equal(t.split('\n').filter((l) => /^(COMMIT|ROLLBACK)\b/.test(l)).length, 1);
    assert.match(t, /^-- .*PROPOSED \/ NOT APPROVED/m);
  }
  const lines = sqlText.split('\n');
  assert.equal(CHANGES.films.file, 'backend/sql/p5_project_films.sql');
  assert.equal(lines[CHANGES.films.commitLine - 1], CHANGES.films.commitText);
  assert.equal(md5(body(bytes('journeyNotes').toString('utf8'))), FILMS_FUNCTION_MD5.p4);
  assert.equal(md5(body(sqlText)), FILMS_FUNCTION_MD5.p5);
  assert.equal(md5(body(rollback)), FILMS_FUNCTION_MD5.p4);
  // The script checks for the same texts: the P4 text before (the P5 text there means "already applied"), the P5 text after.
  const uses = (text, hash) => text.split(`'${hash}'`).length - 1;
  assert.deepEqual([uses(sqlText, FILMS_FUNCTION_MD5.p4), uses(sqlText, FILMS_FUNCTION_MD5.p5)], [1, 2]);
  // Outside the function text it creates the one table (and its self-test's temporary rows), and drops nothing that existed before.
  const code = sqlText.replace(body(sqlText), '').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  const made = [...new Set((code.replace(/'[^']*'/g, "''").match(/\bCREATE (TABLE|INDEX|POLICY|UNIQUE INDEX)\b[^\n(]*/g) ?? []).map((l) => l.replace(/\s+/g, ' ').trim()))];
  assert.deepEqual(made, ['CREATE TABLE public.project_videos', 'CREATE INDEX project_videos_project_idx ON public.project_videos',
    'CREATE POLICY "Active staff can view project films" ON public.project_videos', 'CREATE POLICY "Project managers can add project films" ON public.project_videos']);
  // Its only DELETE empties its own temporary self-test table; nothing is truncated.
  assert.deepEqual(code.replace(/'[^']*'/g, "''").match(/\b(TRUNCATE|DELETE FROM)\b[^;]*/g), ['DELETE FROM pg_temp.p5_selftest']);
  assert.deepEqual(code.replace(/'[^']*'/g, "''").match(/\bDROP (TABLE|FUNCTION|POLICY|INDEX)\b[^;]*/g), ['DROP TABLE pg_temp.p5_selftest']);
  // The rollback removes the table only (refusing while any film is recorded or named), never a row.
  assert.ok(rollback.includes('DROP TABLE public.project_videos;'));
  assert.ok(!/\b(TRUNCATE|DELETE FROM)\b/.test(rollback.replace(/'[^']*'/g, "''")));
  // The runner's own files are used by P30/P31 only.
  const runnerSource = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'apply.mjs'), 'utf8');
  assert.equal(runnerSource.split("sql('films_snapshot.sql')").length - 1, 5);
  assert.equal(runnerSource.split("sql('verify_films.sql')").length - 1, 1);
  // The checks name nobody: no column that identifies a person is reported.
  const verify = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify_films.sql'), 'utf8');
  assert.ok(!/\b(full_name|email|phone)\b/.test(verify.split('\n').filter((l) => /jsonb_build_object|SELECT 'vf_/.test(l)).join('\n')));
});

// ---- The order of the projects on the public website (P6): P34/P35 ----

const orderHash = (n) => ({ count: n, md5: String(n).repeat(32).slice(0, 32) });
// sql/order_snapshot.sql before the change: the project website side, the films and W6, nothing of P6.
const orderBefore = () => ({
  o_function: { md5: null, count: 0, owner: null, acl_set: false, returns: null, triggers: [], arguments: null, acl_others: false, volatility: null, security_definer: null,
    search_path_empty: null, api_roles_may_call: null },
  o_function_names: { count: 0 },
  o_other_functions: orderHash(89), o_other_tables: orderHash(32),
  o_order_table: null, o_order_policies: [], o_order_grants: {}, o_order_acl: { others: 0, public: 0 },
  o_published_service: { table: [], change_columns: [], select_columns: ['slug', 'content', 'published_at'] },
  o_roles: orderHash(34), o_memberships: orderHash(26),
  o_schema_rights: { public: '{a=U/o}', braunwork_private: '{b=U/o}' },
  o_rows: { published: 3, order_rows: null, order_entries: null, published_placeable: 3 },
  o_leftovers: { count: 0 },
  o_data: { 'public.projects': { rows: 4, md5: 'a' }, 'public.project_photos': { rows: 4, md5: 'b' }, 'public.project_website': { rows: 4, md5: 'c' },
    'public.project_published': { rows: 3, md5: 'd' }, 'public.inquiries': { rows: 4, md5: 'e' } },
});
const orderAfter = () => {
  const s = orderBefore();
  s.o_function = JSON.parse(JSON.stringify(ORDER_FUNCTION));
  s.o_function_names = { count: 1 };
  s.o_order_table = JSON.parse(JSON.stringify(ORDER_TABLE));
  s.o_order_policies = JSON.parse(JSON.stringify(ORDER_POLICIES));
  s.o_order_grants = JSON.parse(JSON.stringify(ORDER_GRANTS));
  s.o_rows = { published: 3, order_rows: 1, order_entries: 0, published_placeable: 3 };
  s.o_data['public.project_website_order'] = { rows: 1, md5: 'o' };
  return s;
};

test('project order, readiness: the project website side is there with its rights, no order table and no order function yet, every published address can be held; a second run stops here', () => {
  assert.deepEqual(orderReadiness(orderBefore()), []);
  // No published project at all is a fine start too.
  const none = orderBefore();
  none.o_rows = { published: 0, order_rows: null, order_entries: null, published_placeable: 0 };
  assert.deepEqual(orderReadiness(none), []);
  const bad = (change, match) => {
    const s = orderBefore();
    change(s);
    const problems = orderReadiness(s);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.o_function.count = 1; }, /already applied \(a function project_order_stamp exists\)/);
  // A function of that name with other arguments, or in another shape: the change never starts.
  bad((s) => { s.o_function_names.count = 1; }, /already applied \(a function project_order_stamp exists\)/);
  // An order table of any shape already there (made by hand, or half of an earlier attempt).
  bad((s) => { s.o_order_table = { owner: 'postgres' }; }, /the order table public\.project_website_order exists already/);
  bad((s) => { s.o_rows.order_rows = 0; }, /the order table can already be counted/);
  bad((s) => { s.o_rows.order_entries = 0; }, /the order table can already be counted/);
  bad((s) => { s.o_rows.published = null; }, /could not be counted, or one has an address the order cannot hold/);
  bad((s) => { s.o_rows.published_placeable = 2; }, /could not be counted, or one has an address the order cannot hold/);
  // The service role's rights on the published copies: exactly the three columns of the project website side.
  bad((s) => { s.o_published_service.select_columns.push('project_id'); }, /rights on the published copies are not the ones of the project website side/);
  bad((s) => { s.o_published_service.select_columns.pop(); }, /rights on the published copies are not the ones of the project website side/);
  bad((s) => { s.o_published_service.table = ['SELECT']; }, /rights on the published copies are not the ones of the project website side/);
  bad((s) => { s.o_published_service.change_columns = ['slug']; }, /rights on the published copies are not the ones of the project website side/);
  bad((s) => { s.o_published_service = null; }, /rights on the published copies are not the ones of the project website side: null/);
  bad((s) => { s.o_leftovers.count = 1; }, /a table named p6_selftest exists/);
  for (const k of ['o_other_functions', 'o_other_tables', 'o_roles', 'o_memberships', 'o_schema_rights']) bad((s) => { delete s[k]; }, new RegExp(`${k} could not be read`));
  bad((s) => { s.o_data = {}; }, /the stored rows could not be read/);
  assert.deepEqual(orderReadiness(undefined), ['the project order snapshot could not be read']);
  assert.deepEqual(orderReadiness({}), ['the project order snapshot could not be read']);
  // The order the columns come in does not matter.
  const turned = orderBefore();
  turned.o_published_service.select_columns.reverse();
  assert.deepEqual(orderReadiness(turned), []);
  // After the change: a second run stops at the readiness check, with the reasons said in so many words.
  assert.deepEqual(orderReadiness(orderAfter()), ['the project order is already applied (a function project_order_stamp exists)',
    'the order table public.project_website_order exists already', 'the order table can already be counted: {"rows":1,"entries":0}']);
});

test('project order: whether the change is there is told by the function text and the table together; stored rows compared table by table', () => {
  assert.equal(orderCommitted(orderBefore()), 'no');
  assert.equal(orderCommitted(orderAfter()), 'yes');
  const half = orderAfter();
  half.o_order_table = null;
  assert.equal(orderCommitted(half), 'unknown');
  const other = orderBefore();
  other.o_order_table = { owner: 'postgres' };
  assert.equal(orderCommitted(other), 'unknown');
  const text = orderAfter();
  text.o_function.md5 = 'other';
  assert.equal(orderCommitted(text), 'unknown');
  assert.equal(orderCommitted(undefined), 'unknown');
  // The new table with its one row is the change itself, not a difference; a second row, or any other change, is.
  assert.deepEqual(orderDataChanges(orderBefore(), orderAfter()), []);
  const two = orderAfter();
  two.o_data['public.project_website_order'] = { rows: 2, md5: 'x' };
  assert.deepEqual(orderDataChanges(orderBefore(), two), ['public.project_website_order: null → {"rows":2,"md5":"x"}']);
  const busy = orderAfter();
  busy.o_data['public.inquiries'] = { rows: 5, md5: 'e2' };
  assert.deepEqual(orderDataChanges(orderBefore(), busy), ['public.inquiries: {"rows":4,"md5":"e"} → {"rows":5,"md5":"e2"}']);
  // After the change the order row is compared like any other: a saved order is a difference.
  const saved = orderAfter();
  saved.o_data['public.project_website_order'] = { rows: 1, md5: 'o2' };
  assert.deepEqual(orderDataChanges(orderAfter(), saved), ['public.project_website_order: {"rows":1,"md5":"o"} → {"rows":1,"md5":"o2"}']);
  assert.deepEqual(orderDataChanges(orderBefore(), orderBefore()), []);
  assert.deepEqual(orderDataChanges(undefined, orderAfter()), ['the stored rows could not be read']);
});

test('judging the project order from outside: the new function and the new table exactly as designed, one row with an empty list; everything else as before', () => {
  assert.deepEqual(judgeOrder(orderBefore(), orderAfter()), []);
  assert.deepEqual({ ...ORDER_SCHEMA_DIFF }, { removed: 0, added: 132 });
  assert.equal(ORDER_FUNCTION.md5, ORDER_FUNCTION_MD5);
  assert.deepEqual([...ORDER_PUBLISHED_SERVICE_COLUMNS], ['content', 'published_at', 'slug']);
  // People working while it runs: a draft saved right after the change is not a problem of the change.
  const busy = orderAfter();
  busy.o_data['public.project_website'] = { rows: 5, md5: 'n' };
  assert.deepEqual(judgeOrder(orderBefore(), busy), []);
  const bad = (change, match) => {
    const a = orderBefore();
    const b = orderAfter();
    change(b, a);
    const problems = judgeOrder(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  // The function: its text, owner, settings, rights and the one trigger that uses it.
  bad((b) => { b.o_function.md5 = 'other'; }, /the new function is not as designed/);
  bad((b) => { b.o_function.owner = 'supabase_admin'; }, /the new function is not as designed/);
  bad((b) => { b.o_function.security_definer = true; }, /the new function is not as designed/);
  bad((b) => { b.o_function.search_path_empty = false; }, /the new function is not as designed/);
  bad((b) => { b.o_function.api_roles_may_call = true; }, /the new function is not as designed/);
  bad((b) => { b.o_function.acl_others = true; }, /the new function is not as designed/);
  bad((b) => { b.o_function.acl_set = false; }, /the new function is not as designed/);
  bad((b) => { b.o_function.triggers.push('public.projects:other:O:23'); }, /the new function is not as designed/);
  bad((b) => { b.o_function.triggers = ['public.project_website_order:project_website_order_stamp:D:23']; }, /the new function is not as designed/);
  bad((b) => { b.o_function_names.count = 2; }, /not exactly one function named project_order_stamp/);
  for (const k of ['o_other_functions', 'o_other_tables', 'o_roles', 'o_memberships', 'o_schema_rights', 'o_leftovers', 'o_published_service']) {
    bad((b) => { b[k] = { changed: true }; }, new RegExp(`${k} differs`));
    bad((b) => { delete b[k]; }, new RegExp(`${k} differs`));
  }
  // The order table, its rules, policies and rights: exactly as designed, each part on its own.
  bad((b) => { b.o_order_table = null; }, /the order table is not as designed: null/);
  bad((b) => { b.o_order_table.forced = false; }, /the order table is not as designed/);
  bad((b) => { b.o_order_table.rls = false; }, /the order table is not as designed/);
  bad((b) => { b.o_order_table.owner = 'supabase_admin'; }, /the order table is not as designed/);
  bad((b) => { b.o_order_table.published_owner = 'supabase_admin'; }, /the order table is not as designed/);
  bad((b) => { b.o_order_table.columns.pop(); }, /the order table is not as designed/);
  bad((b) => { b.o_order_table.columns[2] = 'updated_by uuid t auth.uid()'; }, /the order table is not as designed/);
  bad((b) => { b.o_order_table.constraints.shift(); }, /the order table is not as designed/);
  bad((b) => { b.o_order_table.links = 1; }, /the order table is not as designed/);
  bad((b) => { b.o_order_table.indexes.push('CREATE INDEX x ON public.project_website_order USING btree (updated_at)'); }, /the order table is not as designed/);
  bad((b) => { b.o_order_table.triggers = []; }, /the order table is not as designed/);
  bad((b) => { b.o_order_table.realtime = 1; }, /the order table is not as designed/);
  bad((b) => { b.o_order_policies.pop(); }, /the policies of the order table are not as designed/);
  bad((b) => { b.o_order_policies[1].same_as_published = false; }, /the policies of the order table are not as designed/);
  bad((b) => { b.o_order_policies[0].roles = ['authenticated', 'anon']; }, /the policies of the order table are not as designed/);
  bad((b) => { b.o_order_policies[2].cmd = '*'; }, /the policies of the order table are not as designed/);
  bad((b) => { b.o_order_grants.anon.table = ['SELECT']; }, /the rights on the order table are not as designed/);
  bad((b) => { b.o_order_grants.service_role.select_columns = ['slugs', 'updated_by']; }, /the rights on the order table are not as designed/);
  bad((b) => { b.o_order_grants.service_role.update_columns = ['slugs']; }, /the rights on the order table are not as designed/);
  bad((b) => { b.o_order_grants.authenticated.update_columns = ['slugs', 'updated_by']; }, /the rights on the order table are not as designed/);
  bad((b) => { b.o_order_grants.authenticated.insert_columns = ['slugs']; }, /the rights on the order table are not as designed/);
  bad((b) => { b.o_order_grants.authenticated.table = ['SELECT', 'DELETE']; }, /the rights on the order table are not as designed/);
  bad((b) => { b.o_order_grants.braunwork_function_owner.select_columns = ['slugs']; }, /the rights on the order table are not as designed/);
  bad((b) => { b.o_order_acl.public = 1; }, /rights for PUBLIC or another role/);
  bad((b) => { b.o_order_acl.others = 1; }, /rights for PUBLIC or another role/);
  // Its one row, with an empty list.
  bad((b) => { b.o_rows.order_rows = 0; }, /does not hold exactly its one row with an empty list/);
  bad((b) => { b.o_rows.order_rows = 2; }, /does not hold exactly its one row with an empty list/);
  bad((b) => { b.o_rows.order_entries = 1; }, /does not hold exactly its one row with an empty list/);
  bad((b) => { b.o_rows.published = 2; b.o_rows.published_placeable = 2; }, /the published projects are not counted as before the change/);
  bad((b) => { b.o_rows.published_placeable = 2; }, /the published projects are not counted as before the change/);
  bad((b, a) => { a.o_function.count = 1; }, /before the change: the project order is already applied/);
  bad((b, a) => { a.o_order_table = { owner: 'postgres' }; }, /before the change: the order table public\.project_website_order exists already/);
  assert.ok(judgeOrder(orderBefore(), undefined).some((p) => /after the change could not be read/.test(p)));
  assert.ok(judgeOrder(undefined, undefined).length >= 2);
});

test('judging the project order checks: exact answers and exactly the expected refusals, with or without a staff member; nothing kept, the order as it was', () => {
  const E = ORDER_VERIFY_ERRORS;
  assert.equal(ORDER_VERIFY_REFUSED_SHAPES, 7);
  assert.deepEqual([...ORDER_VERIFY_TABLES], [...JOURNEY_VERIFY_TABLES]);
  const rows = () => ({ ...Object.fromEntries(ORDER_VERIFY_TABLES.map((t, i) => [t, { rows: i, md5: 'x' }])), 'public.project_website_order': { rows: 1, md5: 'o' } });
  const good = (staff = true) => ({ status: 0, values: {
    vo_people: { admin: true, staff }, vo_admin_read: { key: true, rows: 1, as_stored: true }, vo_photos: { rows: 2 }, vo_drafts: { rows: 2 }, vo_published: { rows: 2 },
    vo_saved: { key: true, rows: 1, dated: true, as_sent: true, saver_is_caller: true }, vo_kept: { rows: 1, as_saved: true }, vo_service_read: { rows: 1, as_saved: true },
    ...(staff ? { vo_staff_read: { rows: 1 }, vo_staff_change: { rows: 0 } } : {}), vo_stranger_read: { rows: 0 }, vo_stranger_change: { rows: 0 },
    vo_unpublished: { rows: 1 }, vo_stale: { rows: 1, still_named: true }, vo_saved_without: { rows: 1, as_sent: true }, vo_put_back: { rows: 1, as_stored: true },
    vo_rows_inside: { order_rows: 1, own_drafts: 2, own_projects: 2, own_published: 1 } },
  errors: [...Array.from({ length: ORDER_VERIFY_REFUSED_SHAPES }, () => E.shape), E.gone, ...Array.from({ length: 8 }, () => E.denied), E.gone] });
  // The answer as the runner rehearsal of 2026-12-27 gave it: 17 refusals, with a staff member or without one
  // (row-level security gives a staff member's change no row; it is not an error).
  assert.equal(good(true).errors.length, 17);
  assert.equal(good(false).errors.length, 17);
  assert.deepEqual(judgeOrderVerify(good(true), rows(), rows()), []);
  assert.deepEqual(judgeOrderVerify(good(false), rows(), rows()), []);
  const bad = (change, match, before = rows(), after = rows(), staff = true) => {
    const v = good(staff);
    change(v);
    const problems = judgeOrderVerify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((v) => { v.status = 3; }, /psql exit 3/);
  bad((v) => { v.values.vo_people.admin = false; }, /no active administrator/);
  bad((v) => { delete v.values.vo_people.staff; }, /no active administrator/);
  bad((v) => { v.values.vo_admin_read.as_stored = false; }, /vo_admin_read/);
  bad((v) => { v.values.vo_photos.rows = 1; }, /vo_photos/);
  bad((v) => { v.values.vo_drafts.rows = 1; }, /vo_drafts/);
  bad((v) => { v.values.vo_published.rows = 1; }, /vo_published/);
  bad((v) => { v.values.vo_saved.saver_is_caller = false; }, /vo_saved/);
  bad((v) => { v.values.vo_saved.dated = false; }, /vo_saved/);
  bad((v) => { v.values.vo_saved.key = false; }, /vo_saved/);
  bad((v) => { delete v.values.vo_saved; }, /vo_saved: null/);
  bad((v) => { v.values.vo_kept.as_saved = false; }, /vo_kept/);
  bad((v) => { v.values.vo_service_read.as_saved = false; }, /vo_service_read/);
  bad((v) => { v.values.vo_staff_read.rows = 0; }, /vo_staff_read/);
  // A staff member changed the order: the one thing only an administrator may do.
  bad((v) => { v.values.vo_staff_change.rows = 1; }, /vo_staff_change/);
  bad((v) => { v.values.vo_staff_read = { rows: 1 }; }, /a staff check is present although no staff member was found/, rows(), rows(), false);
  bad((v) => { v.values.vo_stranger_read.rows = 1; }, /vo_stranger_read/);
  bad((v) => { v.values.vo_stranger_change.rows = 1; }, /vo_stranger_change/);
  bad((v) => { v.values.vo_unpublished.rows = 0; }, /vo_unpublished/);
  bad((v) => { v.values.vo_stale.still_named = false; }, /vo_stale/);
  bad((v) => { v.values.vo_saved_without.as_sent = false; }, /vo_saved_without/);
  bad((v) => { v.values.vo_put_back.as_stored = false; }, /vo_put_back/);
  bad((v) => { v.values.vo_rows_inside.order_rows = 2; }, /vo_rows_inside/);
  bad((v) => { v.values.vo_service_who = { rows: 1 }; }, /vo_service_who: the role was allowed to read what is closed to it/);
  bad((v) => { v.values.vo_anon_read = { rows: 1 }; }, /vo_anon_read: the role was allowed to read what is closed to it/);
  // A wrong list that was accepted, or a closed change that went through, is one refusal fewer; any other error text is one too many.
  bad((v) => { v.errors.shift(); }, /refusals: /);
  bad((v) => { v.errors.splice(9, 1); }, /refusals: /);
  bad((v) => { v.errors.pop(); }, /refusals: /);
  bad((v) => { v.errors.push('syntax error at or near "x"'); }, /refusals: /);
  bad((v) => { v.errors[7] = E.shape; }, /refusals: /);
  bad((v) => { v.errors[16] = 'UPDATE requires a WHERE clause'; }, /refusals: /);
  // Nothing kept: the project tables hold as many rows as before, and the order is exactly as it was.
  bad(() => {}, /public\.projects does not hold as many rows as before the checks: 3 → 5/, rows(), { ...rows(), 'public.projects': { rows: 5, md5: 'y' } });
  bad(() => {}, /the order is not as it was before the checks: \{"rows":1,"md5":"o"\} → \{"rows":1,"md5":"changed"\}/, rows(), { ...rows(), 'public.project_website_order': { rows: 1, md5: 'changed' } });
  bad(() => {}, /does not hold as many rows as before the checks: null/, null, null);
  bad(() => {}, /the order is not as it was before the checks: null/, null, null);
  assert.ok(judgeOrderVerify(undefined, undefined, undefined).length >= 2);
});

test('project order, SQL: the pinned hash is the text in the file; the script is one transaction that adds the one function and the one table; the runner files read only or roll back', () => {
  const md5 = (t) => createHash('md5').update(t).digest('hex');
  const body = (text) => {
    const at = text.indexOf('CREATE FUNCTION braunwork_private.project_order_stamp()\n');
    assert.ok(at > 0);
    assert.equal(text.indexOf('CREATE FUNCTION braunwork_private.project_order_stamp()\n', at + 1), -1);
    const open = text.indexOf('AS $$', at);
    const close = text.indexOf('\n$$;', open);
    assert.ok(open > at && close > open);
    return text.slice(open + 'AS $$'.length, close + 1);
  };
  const sqlText = bytes('order').toString('utf8');
  const rollback = fs.readFileSync(path.join(REPO, 'backend', 'sql', 'p6_project_order_rollback.sql'), 'utf8');
  for (const t of [sqlText, rollback]) {
    assert.ok(!t.includes('\r'));
    assert.ok([...t].every((ch) => ch.codePointAt(0) < 128), 'plain ASCII');
    assert.equal(t.split('\n').filter((l) => l === 'BEGIN;').length, 1);
    assert.equal(t.split('\n').filter((l) => /^(COMMIT|ROLLBACK)\b/.test(l)).length, 1);
    assert.match(t, /^-- .*PROPOSED \/ NOT APPROVED/m);
  }
  const lines = sqlText.split('\n');
  assert.equal(CHANGES.order.file, 'backend/sql/p6_project_order.sql');
  assert.equal(lines[CHANGES.order.commitLine - 1], CHANGES.order.commitText);
  assert.equal(md5(body(sqlText)), ORDER_FUNCTION_MD5);
  // The script checks its own function for the same text afterwards; the rollback refuses any other text and defines no function.
  const uses = (text, hash) => text.split(`'${hash}'`).length - 1;
  assert.deepEqual([uses(sqlText, ORDER_FUNCTION_MD5), uses(rollback, ORDER_FUNCTION_MD5)], [1, 1]);
  assert.ok(!/\bCREATE\b/.test(rollback.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n').replace(/'[^']*'/g, "''")));
  // It never replaces a function: an existing one of that name stops it.
  assert.ok(!/CREATE OR REPLACE/.test(sqlText));
  // Outside the function text it creates the one table with its trigger and three policies (and its self-test's temporary table), and drops nothing that existed before.
  const code = sqlText.replace(body(sqlText), '').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  const made = [...new Set((code.replace(/'[^']*'/g, "''").match(/\bCREATE (TABLE|TEMPORARY TABLE|TRIGGER|INDEX|POLICY|UNIQUE INDEX)\b[^\n(]*/g) ?? []).map((l) => l.replace(/\s+/g, ' ').trim()))];
  assert.deepEqual(made, ['CREATE TEMPORARY TABLE p6_selftest', 'CREATE TRIGGER p6_selftest_stamp BEFORE INSERT OR UPDATE ON pg_temp.p6_selftest', 'CREATE TABLE public.project_website_order',
    'CREATE TRIGGER project_website_order_stamp BEFORE INSERT OR UPDATE ON public.project_website_order',
    'CREATE POLICY "Active staff can view the project order" ON public.project_website_order', 'CREATE POLICY "The public website reads the project order" ON public.project_website_order',
    'CREATE POLICY "Administrators can change the project order" ON public.project_website_order']);
  assert.equal(code.replace(/'[^']*'/g, "''").match(/\b(TRUNCATE|DELETE FROM)\b[^;]*/g), null);
  assert.deepEqual(code.replace(/'[^']*'/g, "''").match(/\bDROP (TABLE|FUNCTION|POLICY|INDEX|TRIGGER)\b[^;]*/g), ['DROP TABLE pg_temp.p6_selftest']);
  // Its only ALTER switches row-level security on for its own table; its only stored row is the one of its own table.
  assert.deepEqual(code.match(/^ALTER [^;]*;/gm), ['ALTER TABLE public.project_website_order ENABLE ROW LEVEL SECURITY;', 'ALTER TABLE public.project_website_order FORCE ROW LEVEL SECURITY;']);
  assert.deepEqual(code.match(/^INSERT INTO [^;]*;/gm), ["INSERT INTO public.project_website_order (id, slugs) VALUES (true, '{}');"]);
  // The rollback removes the table and the function only (refusing while an order is stored), never a row.
  assert.ok(rollback.includes('DROP TABLE public.project_website_order;') && rollback.includes('DROP FUNCTION braunwork_private.project_order_stamp();'));
  assert.ok(!/\b(TRUNCATE|DELETE FROM|UPDATE)\b/.test(rollback.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n').replace(/'[^']*'/g, "''")));
  // The runner's own files are used by P34/P35 only.
  const runnerSource = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'apply.mjs'), 'utf8');
  assert.equal(runnerSource.split("sql('order_snapshot.sql')").length - 1, 5);
  assert.equal(runnerSource.split("sql('verify_order.sql')").length - 1, 1);
  // The checks name nobody and no project: what they report (the lines that start an answer) holds no column that
  // identifies a person or a project's words; the only titles in the file are the ones of its own made-up drafts.
  const verify = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify_order.sql'), 'utf8');
  const answers = verify.split('\n').filter((l) => /^\s*SELECT 'vo_/.test(l));
  assert.ok(answers.length >= 15);
  assert.ok(!/\b(full_name|email|phone|title|name|slug)\b/.test(answers.map((l) => l.replace(/'[^']*'/g, "''").replace(/\bo\.slugs\b|\bslugs\b/g, 'list')).join('\n')));
  assert.deepEqual(verify.match(/'title', '[^']*'/g), ["'title', 'Shared verification O (rolled back)'", "'title', 'Shared verification O2 (rolled back)'"]);
  // Through the API roles Supabase refuses a change without a WHERE part before anything else (21000): every
  // change of the order in the checks names its row, so each refusal is the one that is meant.
  const statements = verify.split('\n').filter((l) => !/^\s*--/.test(l)).map((l) => l.replace(/\s+-- EXPECTED error.*$/, '')).join('\n').split(';');
  const changes = statements.filter((s) => /\b(UPDATE|DELETE FROM) public\.project_website_order\b/.test(s));
  assert.ok(changes.length >= 15, String(changes.length));
  for (const s of changes) assert.match(s, /\bWHERE id\b/, s.trim().slice(0, 100));
  // The refusals it expects are numbered 1 to 17 without a gap.
  const expected = verify.split('\n').filter((l) => /-- EXPECTED error/.test(l));
  assert.equal(expected.length, ORDER_VERIFY_REFUSED_SHAPES + 10);
});

// ---- W6, more places for the website's own pictures and words: P32/P33 ----

const w6Sigs = Object.keys(W6_FUNCTION_MD5);
const w6Hash = (n) => ({ count: n, md5: String(n).repeat(32).slice(0, 32) });
// sql/w6_snapshot.sql before the change: W5, the project films and every earlier stage, nothing of W6.
const w6Before = () => ({
  w6_fields_rule: { count: 1, validated: true, earlier: true, ...Object.fromEntries(W6_FIELD_NAMES.map((n) => [n, false])) },
  w6_two_functions: Object.fromEntries(w6Sigs.map((s) => [s, { owner: s.startsWith('public.') ? 'braunwork_website_editor' : 'postgres', acl: '{x=X/x}',
    security_definer: s.startsWith('public.'), config: '{"search_path=\\"\\""}', volatility: s.startsWith('public.') ? 'v' : 's', md5: W6_FUNCTION_MD5[s].w5 }])),
  w6_other_functions: w6Hash(88), w6_tables: w6Hash(32), w6_roles: w6Hash(34), w6_memberships: w6Hash(26),
  w6_schema_rights: { public: '{a=U/o}', braunwork_private: '{b=U/o}' },
  w6_schema_create: { braunwork_website_access_admin: false, braunwork_website_editor: false, braunwork_website_publisher: false },
  w6_published: Object.fromEntries(W2_ALL_KEYS.map((k) => [k, `h-${k}`])),
  w6_uses: { versions: 0, room: 0, big: 0, services_largest_bytes: 2911, photos_largest_bytes: 21480 },
  w6_accepts_stored: { versions: 31, ok: true },
  w6_data: { ...Object.fromEntries(W6_WEBSITE_TABLES.map((t, i) => [t, { rows: 9 + i, md5: `m${i}` }])), 'public.inquiries': { rows: 4, md5: 'q' } },
});
const w6After = () => {
  const s = w6Before();
  for (const n of W6_FIELD_NAMES) s.w6_fields_rule[n] = true;
  for (const sig of w6Sigs) s.w6_two_functions[sig].md5 = W6_FUNCTION_MD5[sig].w6;
  return s;
};

test('W6 readiness: W5 there exactly, nothing of W6 yet; no stored version uses a new field, the more room or the larger limit; a second run stops here', () => {
  assert.deepEqual(w6Sigs.sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)']);
  assert.deepEqual(w6Sigs, Object.keys(W5_FUNCTION_MD5).sort());
  assert.equal(W6_WEBSITE_TABLES.length, 5);
  assert.deepEqual(w6Readiness(w6Before()), []);
  const bad = (change, match) => {
    const s = w6Before();
    change(s);
    const problems = w6Readiness(s);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.w6_fields_rule.count = 0; s.w6_fields_rule.validated = null; }, /not there or not validated/);
  bad((s) => { s.w6_fields_rule.validated = false; }, /not there or not validated/);
  bad((s) => { s.w6_fields_rule.earlier = false; }, /W5 is not applied here/);
  bad((s) => { s.w6_fields_rule.earlier = null; }, /W5 is not applied here/);
  bad((s) => { s.w6_fields_rule.materials_group_4 = true; }, /already lists: materials_group_4 \(W6 is applied/);
  bad((s) => { delete s.w6_fields_rule.other_descriptions; }, /already lists: other_descriptions \(W6 is applied, or the rule could not be read\)/);
  bad((s) => { delete s.w6_two_functions[w6Sigs[0]]; }, /the two functions W6 replaces were not found/);
  bad((s) => { s.w6_two_functions[w6Sigs[0]].md5 = 'other'; }, /does not have its W5 text/);
  // The W4 text (W5 not applied) is not the W5 text either.
  bad((s) => { s.w6_two_functions[w6Sigs[0]].md5 = W5_FUNCTION_MD5[w6Sigs[0]].w4; }, /does not have its W5 text/);
  bad((s) => { s.w6_two_functions[w6Sigs[1]].md5 = W6_FUNCTION_MD5[w6Sigs[1]].w6; }, /already has its W6 text/);
  bad((s) => { s.w6_uses.versions = 1; }, /use a new field, the more room or the larger limit: \{"versions":1/);
  bad((s) => { s.w6_uses.room = 1; }, /use a new field, the more room or the larger limit: .*"room":1/);
  bad((s) => { s.w6_uses.big = 2; }, /use a new field, the more room or the larger limit: .*"big":2/);
  bad((s) => { delete s.w6_uses.room; }, /use a new field, the more room or the larger limit/);
  bad((s) => { delete s.w6_uses; }, /use a new field, the more room or the larger limit: null/);
  // One stored version the rules refuse: the snapshot line is missing.
  bad((s) => { delete s.w6_accepts_stored; }, /not every stored version passes the rules in place: null/);
  bad((s) => { s.w6_accepts_stored.ok = false; }, /not every stored version passes/);
  bad((s) => { s.w6_accepts_stored.versions = 3; }, /not every stored version passes/);
  bad((s) => { delete s.w6_published.services; }, /not every website document is published/);
  bad((s) => { s.w6_published.blog = 'h'; }, /not every website document is published/);
  bad((s) => { s.w6_schema_create.braunwork_website_editor = true; }, /may create objects in schema public/);
  bad((s) => { s.w6_schema_create = {}; }, /may create objects in schema public/);
  for (const k of ['w6_other_functions', 'w6_tables', 'w6_roles', 'w6_memberships', 'w6_schema_rights']) bad((s) => { delete s[k]; }, new RegExp(`${k} could not be read`));
  bad((s) => { delete s.w6_data[W6_WEBSITE_TABLES[2]]; }, /the stored rows could not be read/);
  bad((s) => { delete s.w6_data; }, /the stored rows could not be read/);
  assert.deepEqual(w6Readiness(undefined), ['the W6 snapshot could not be read']);
  assert.deepEqual(w6Readiness({}), ['the W6 snapshot could not be read']);
  // The size of the largest stored contents is evidence, not a condition.
  const large = w6Before();
  large.w6_uses.photos_largest_bytes = 32768;
  assert.deepEqual(w6Readiness(large), []);
  // After the change: every new name is listed and both functions have the W6 text, so a second run stops here.
  const again = w6Readiness(w6After());
  assert.equal(again.length, 3);
  assert.match(again[0], /^the rule about field names already lists: other_descriptions, materials_group_1, .*, services_other_more_8 \(W6 is applied/);
  assert.ok(again.slice(1).every((p) => / already has its W6 text$/.test(p)));
});

test('W6: whether the change is there is told by the text of the two functions; stored rows compared table by table', () => {
  assert.equal(w6Committed(w6Before()), 'no');
  assert.equal(w6Committed(w6After()), 'yes');
  const half = w6After();
  half.w6_two_functions[w6Sigs[0]].md5 = W6_FUNCTION_MD5[w6Sigs[0]].w5;
  assert.equal(w6Committed(half), 'unknown');
  const other = w6Before();
  other.w6_two_functions[w6Sigs[1]].md5 = 'other';
  assert.equal(w6Committed(other), 'unknown');
  assert.equal(w6Committed({}), 'unknown');
  assert.equal(w6Committed(undefined), 'unknown');
  assert.deepEqual(w6DataChanges(w6Before(), w6After()), []);
  const busy = w6After();
  busy.w6_data['public.inquiries'] = { rows: 5, md5: 'r' };
  assert.deepEqual(w6DataChanges(w6Before(), busy), ['public.inquiries: {"rows":4,"md5":"q"} → {"rows":5,"md5":"r"}']);
  assert.deepEqual(w6DataChanges(undefined, busy), ['the stored rows could not be read']);
});

test('judging W6 from outside: the field-name rule lists the new names, the two functions get the generated text with owner, grants and settings as before; everything else as before', () => {
  assert.deepEqual(judgeW6(w6Before(), w6After()), []);
  // Somebody working outside the website while the change ran: evidence (w6DataChanges), not a problem.
  const busy = w6After();
  busy.w6_data['public.inquiries'] = { rows: 5, md5: 'r' };
  assert.deepEqual(judgeW6(w6Before(), busy), []);
  const bad = (change, match) => {
    const a = w6Before();
    const b = w6After();
    change(b, a);
    const problems = judgeW6(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.w6_other_functions.md5 = 'x'; }, /w6_other_functions differs/);
  bad((b) => { b.w6_other_functions.count = 89; }, /w6_other_functions differs/);
  bad((b) => { b.w6_tables.md5 = 'x'; }, /w6_tables differs/);
  bad((b) => { b.w6_roles.count = 35; }, /w6_roles differs/);
  bad((b) => { b.w6_memberships.count = 27; }, /w6_memberships differs/);
  bad((b) => { b.w6_schema_rights.public = '{editor=UC/o}'; }, /w6_schema_rights differs/);
  bad((b) => { b.w6_schema_create.braunwork_website_editor = true; }, /w6_schema_create differs/);
  bad((b) => { b.w6_published.photos = 'other'; }, /w6_published differs/);
  bad((b) => { b.w6_uses.versions = 1; }, /w6_uses differs/);
  bad((b) => { b.w6_uses.big = 1; }, /w6_uses differs/);
  bad((b) => { b.w6_uses.services_largest_bytes = 3000; }, /w6_uses differs/);
  bad((b) => { b.w6_accepts_stored.versions = 32; }, /w6_accepts_stored differs/);
  bad((b) => { delete b.w6_accepts_stored; }, /w6_accepts_stored differs from the state before W6 \(or could not be read\)/);
  for (const t of W6_WEBSITE_TABLES) bad((b) => { b.w6_data[t].md5 = 'changed'; }, new RegExp(`the stored rows of ${t.replace('.', '\\.')} differ`));
  bad((b) => { b.w6_data[W6_WEBSITE_TABLES[0]].rows += 1; }, /the stored rows of braunwork_private\.website_document_versions differ/);
  bad((b) => { delete b.w6_data; }, /the stored rows of .* \(or could not be read\)/);
  bad((b) => { b.w6_fields_rule.services_other_more_8 = false; }, /does not list: services_other_more_8/);
  bad((b) => { b.w6_fields_rule.other_descriptions = null; }, /does not list: other_descriptions/);
  bad((b) => { b.w6_fields_rule.validated = false; }, /not there, not validated or lost a name afterwards/);
  bad((b) => { b.w6_fields_rule.earlier = false; }, /not there, not validated or lost a name afterwards/);
  bad((b) => { b.w6_two_functions[w6Sigs[0]].md5 = W6_FUNCTION_MD5[w6Sigs[0]].w5; }, /does not have the generated W6 text/);
  bad((b) => { b.w6_two_functions[w6Sigs[1]].md5 = 'other'; }, /does not have the generated W6 text/);
  bad((b) => { b.w6_two_functions[w6Sigs[1]].owner = 'postgres'; }, /owner, grants or settings changed/);
  bad((b) => { b.w6_two_functions[w6Sigs[1]].acl = '{=X/x}'; }, /owner, grants or settings changed/);
  bad((b) => { b.w6_two_functions[w6Sigs[1]].security_definer = false; }, /owner, grants or settings changed/);
  bad((b) => { b.w6_two_functions[w6Sigs[0]].config = ''; }, /owner, grants or settings changed/);
  bad((b) => { b.w6_two_functions[w6Sigs[0]].volatility = 'v'; }, /owner, grants or settings changed/);
  bad((b) => { delete b.w6_two_functions[w6Sigs[0]]; }, /were not found afterwards/);
  bad((b, a) => { a.w6_fields_rule.other_descriptions = true; }, /before the change: .*already lists: other_descriptions/);
  bad((b, a) => { a.w6_uses.room = 1; b.w6_uses.room = 1; }, /before the change: stored versions that use a new field, the more room or the larger limit/);
  assert.ok(judgeW6(w6Before(), undefined).some((p) => /after the change could not be read/.test(p)));
  assert.ok(judgeW6(undefined, undefined).length >= 2);
  // The state before is not the state after: nothing was applied.
  assert.ok(judgeW6(w6Before(), w6Before()).length >= 3);
});

test('judging the W6 checks: exact answers and exactly the fifteen expected refusals; nothing stored', () => {
  const rows = () => w6Before().w6_data;
  const good = () => ({ status: 0, values: {
    v6_read_only: { read_only: true }, v6_published: { documents: 9, ok: true }, ...Object.fromEntries(W6_VERIFY_ACCEPTED.map((k) => [k, { ok: true }])),
    v6_sizes: { between_above_earlier_limit: true, between_within_new_limit: true, full_within_new_limit: true, over_above_new_limit: true },
    v6_rights: { anon_check: false, authenticated_check: false, service_role_check: false, anon_save: false, authenticated_save: false, service_role_save: true } },
  errors: W6_VERIFY_REFUSED.map(() => W6_VERIFY_ERROR) });
  assert.equal(W6_VERIFY_ACCEPTED.length, 15);
  assert.equal(W6_VERIFY_REFUSED.length, 15);
  assert.equal(W6_VERIFY_ERROR, 'Invalid content.');
  assert.deepEqual(judgeW6Verify(good(), rows(), rows()), []);
  // The other tables may move while the checks run (people working); the five website tables may not.
  assert.deepEqual(judgeW6Verify(good(), rows(), { ...rows(), 'public.inquiries': { rows: 5, md5: 'r' } }), []);
  const bad = (change, match, before = rows(), after = rows()) => {
    const v = good();
    change(v);
    const problems = judgeW6Verify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((v) => { v.status = 3; }, /psql exit 3/);
  bad((v) => { v.values.v6_read_only.read_only = false; }, /v6_read_only/);
  bad((v) => { v.values.v6_published.documents = 8; }, /v6_published/);
  bad((v) => { delete v.values.v6_published; }, /v6_published: null/);
  for (const k of W6_VERIFY_ACCEPTED) bad((v) => { delete v.values[k]; }, new RegExp(`${k}: null, expected \\{"ok":true\\}`));
  bad((v) => { v.values.v6_fifteen_service_pictures.ok = false; }, /v6_fifteen_service_pictures/);
  for (const k of ['between_above_earlier_limit', 'between_within_new_limit', 'full_within_new_limit', 'over_above_new_limit']) bad((v) => { v.values.v6_sizes[k] = false; }, /v6_sizes/);
  bad((v) => { v.values.v6_rights.service_role_check = true; }, /v6_rights/);
  bad((v) => { v.values.v6_rights.authenticated_save = true; }, /v6_rights/);
  bad((v) => { v.values.v6_rights.service_role_save = false; }, /v6_rights/);
  // Faulty content that was accepted: its line appears and one refusal is missing.
  for (const k of W6_VERIFY_REFUSED) bad((v) => { v.values[k] = { ok: true }; v.errors.pop(); }, new RegExp(`${k}: faulty content was accepted`));
  bad((v) => { v.errors.pop(); }, /refusals: /);
  bad((v) => { v.errors.push('syntax error at or near "x"'); }, /refusals: /);
  bad((v) => { v.errors[4] = 'permission denied for schema braunwork_private'; }, /refusals: /);
  bad(() => {}, /braunwork_private\.website_document_versions is not as it was before the checks/, rows(), { ...rows(), 'braunwork_private.website_document_versions': { rows: 10, md5: 'y' } });
  bad(() => {}, /braunwork_private\.website_requests is not as it was before the checks/, rows(), { ...rows(), 'braunwork_private.website_requests': { rows: 12, md5: 'changed' } });
  bad(() => {}, /is not as it was before the checks: null → null/, null, null);
  assert.ok(judgeW6Verify(undefined, undefined, undefined).length >= 3);
});

test('W6 SQL files of the runner: read only; the field names, limits and questions in them are the ones of the generated script', () => {
  const read = (name) => fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', name), 'utf8').replace(/\r\n/g, '\n');
  const code = (text) => text.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  const photos = W6_INPUTS.specs.photos;
  const services = W6_INPUTS.specs.services;
  const newPhotoLists = photos.optional.slice(W5_INPUTS.specs.photos.optional.length);
  assert.deepEqual([...W6_FIELD_NAMES], [...services.optional, ...newPhotoLists]);
  assert.deepEqual(services.optional, ['other_descriptions']);
  assert.deepEqual(services.fields.other_descriptions, ['l', 8, 8, 0, 300]);
  assert.equal(newPhotoLists.length, 14);
  // The limits: Photos from W5's to W6's; every other document as in W5.
  for (const key of W6_INPUTS.pageKeys) assert.equal(W6_INPUTS.specs[key].maxBytes, key === 'photos' ? W6_PHOTOS_LIMIT.after : W5_INPUTS.specs[key].maxBytes, key);
  assert.equal(W5_INPUTS.specs.photos.maxBytes, W6_PHOTOS_LIMIT.before);
  for (const name of W6_WIDENED) assert.deepEqual([W5_INPUTS.specs.photos.fields[name][2], photos.fields[name][2]], [7, 15], name);
  // The snapshot: the rule is asked for every field W3, W4 and W5 added (all at once) and for every W6 name, once each.
  const snap = code(read('w6_snapshot.sql'));
  assert.deepEqual([...snap.matchAll(/'(\w+)', bool_and\(pg_get_constraintdef\(con\.oid\) LIKE '%''(\w+)''%'\)/g)].map((m) => [m[1], m[2]]),
    W6_FIELD_NAMES.map((n) => [n, n]));
  const earlier = /unnest\(ARRAY\[([^\]]*)\]\) AS e\(name\)/.exec(snap)[1].split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
  assert.deepEqual([...earlier].sort(), W5_INPUTS.pageKeys.flatMap((key) => W5_INPUTS.specs[key].optional).sort());
  assert.equal(earlier.length, 20);
  // The three things the W6 rollback refuses on, counted the way it counts them.
  const names = /^\\set w6_photo_names '\{(.*)\}'$/m.exec(snap)[1].split(',');
  assert.deepEqual(names, newPhotoLists);
  const uses = /SELECT 'w6_uses'[\s\S]*?;\n/.exec(snap)[0];
  assert.equal(uses.split("ARRAY['other_descriptions']").length - 1, 3);
  assert.equal(uses.split("v.content ? 'other_descriptions'").length - 1, 1);
  assert.equal(uses.split(":'w6_photo_names'::text[]").length - 1, 4);
  assert.match(uses, /v\.doc_key = 'services' AND \(v\.content \? 'other_descriptions'/);
  assert.match(uses, /v\.doc_key = 'photos' AND \(v\.content \?\| :'w6_photo_names'::text\[\]/);
  assert.ok(uses.includes(`unnest(ARRAY[${W6_WIDENED.map((n) => `'${n}'`).join(', ')}]) AS w(name)`));
  assert.ok(uses.includes(`THEN v.content -> w.name END) > ${W5_INPUTS.specs.photos.fields.services_more_1[2]}))`));
  assert.ok(uses.includes(`'big', count(*) FILTER (WHERE v.doc_key = 'photos' AND octet_length(v.content::text) > ${W6_PHOTOS_LIMIT.before})`));
  // ... the very conditions of the generated rollback.
  const rollback = buildW6().files['backend/sql/w6_website_more_places_rollback.sql'];
  assert.ok(rollback.includes(`> ${W5_INPUTS.specs.photos.fields.services_more_1[2]}));`));
  assert.ok(rollback.includes(`(v.doc_key = 'photos' AND pg_catalog.octet_length(v.content::text) > ${W6_PHOTOS_LIMIT.before})`));
  assert.ok(rollback.includes(`v.content ?| ARRAY[${newPhotoLists.map((n) => `'${n}'`).join(', ')}]::text[]`));
  assert.deepEqual([...snap.matchAll(/^SELECT '(w6_\w+)'/gm)].map((m) => m[1]), ['w6_fields_rule', 'w6_two_functions', 'w6_other_functions', 'w6_tables', 'w6_roles', 'w6_memberships',
    'w6_schema_rights', 'w6_schema_create', 'w6_published', 'w6_uses', 'w6_accepts_stored', 'w6_data']);
  assert.ok(!/@(?!>)|\b[0-9a-f]{8}-[0-9a-f]{4}-/.test(snap), 'no address and no ID in the snapshot');
  // Apart from its own keys, the snapshot asks the same questions as the W5 snapshot.
  const statements = (text) => code(text).split(';\n').filter((s) => /^\s*SELECT '(w[56])_(other_functions|tables|roles|memberships|schema_rights|schema_create|published|accepts_stored|data|two_functions)'/.test(s))
    .map((s) => s.replace(/'w[56]_/g, "'wN_").trim());
  assert.equal(statements(read('w6_snapshot.sql')).length, 10);
  assert.deepEqual(statements(read('w6_snapshot.sql')), statements(read('w5_snapshot.sql')));
  // The checks: the fourteen Photos names; every list of photo spots that may be left out with its most entries (199 in all).
  const vcode = code(read('verify_w6.sql'));
  assert.match(vcode, /^BEGIN READ ONLY;$/m);
  assert.equal(vcode.match(/^(BEGIN|ROLLBACK|COMMIT)\b.*$/gm).join(), 'BEGIN READ ONLY;,ROLLBACK;');
  const vnames = /^\\set v6_names 'ARRAY\[(.*)\]::text\[\]'$/m.exec(vcode)[1].split(',').map((x) => x.trim().replaceAll("''", ''));
  assert.deepEqual(vnames, newPhotoLists);
  const tuples = [.../^\\set v6_lists '\(VALUES (.*)\) AS f\(name, most_n, before_n\)'$/m.exec(vcode)[1].matchAll(/\(''(\w+)'', (\d+), (\d+)\)/g)]
    .map((m) => [m[1], Number(m[2]), Number(m[3])]);
  const spot = JSON.stringify(photos.fields.services[3]);
  let before = 0;
  const expected = photos.optional.filter((n) => JSON.stringify(photos.fields[n][3]) === spot).map((n) => { const t = [n, photos.fields[n][2], before]; before += photos.fields[n][2]; return t; });
  assert.deepEqual(tuples, expected);
  assert.equal(before, 199);
  // The description rules the checks lean on: eight places, each one line of at most 300 characters.
  assert.equal(vcode.split('repeat(chr(8364), 300)').length - 1, 1);
  assert.equal(vcode.split("repeat('d', 301)").length - 1, 1);
  assert.equal(vcode.split('generate_series(1, 8)').length - 1, 9);
  // The list rules: 6 pictures of a group, 5 further pictures of a further service, 15 further pictures of a service.
  assert.deepEqual([photos.fields.materials_group_1[2], photos.fields.services_other_more_1[2], photos.fields.services_more_1[2]], [6, 5, 15]);
  assert.match(vcode, /EXECUTE v6_photos\('v6_group_full', jsonb_build_object\('materials_group_6', :'v6_six'::jsonb\)\);/);
  assert.match(vcode, /EXECUTE v6_photos\('v6_further_full', jsonb_build_object\('services_other_more_8', :'v6_five'::jsonb\)\);/);
  assert.match(vcode, /EXECUTE v6_photos\('v6_refused_seven_group_pictures', jsonb_build_object\('materials_group_1', :'v6_seven'::jsonb\)\);/);
  assert.match(vcode, /EXECUTE v6_photos\('v6_refused_six_further_pictures', jsonb_build_object\('services_other_more_1', :'v6_six'::jsonb\)\);/);
  assert.match(vcode, /EXECUTE v6_photos\('v6_refused_sixteen_service_pictures', jsonb_build_object\('services_more_1', :'v6_sixteen'::jsonb\)\);/);
  // The size questions: the earlier and the new limit of the Photos document.
  assert.equal(vcode.split(`> ${W6_PHOTOS_LIMIT.before}`).length - 1, 1);
  assert.equal(vcode.split(`<= ${W6_PHOTOS_LIMIT.after}`).length - 1, 2);
  assert.equal(vcode.split(`> ${W6_PHOTOS_LIMIT.after}`).length - 1, 1);
  assert.equal(vcode.split(`(${W6_PHOTOS_LIMIT.before + 1} - octet_length(`).length - 1, 1);
  // Its questions, in order: what must be accepted, then what must be refused; every answer is a yes or no.
  const asked = [...vcode.matchAll(/^(?:EXECUTE v6_(?:services|photos)\(|SELECT )'(v6_\w+)'/gm)].map((m) => m[1]);
  assert.deepEqual(asked, ['v6_read_only', 'v6_published', ...W6_VERIFY_ACCEPTED, 'v6_sizes', ...W6_VERIFY_REFUSED, 'v6_rights']);
  assert.equal(vcode.split('braunwork_private.website_validate_content(').length - 1, 7); // the two prepared questions, the published documents, the Materials document; three times as a name in the rights
  assert.ok(!/\bSET (LOCAL )?ROLE\b/.test(vcode));
  // No address, and one made-up ID only (the one the earlier checks use; it belongs to no photo).
  assert.ok(!/@(?!>)/.test(vcode));
  assert.deepEqual([...new Set(vcode.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}\b/g))], ['0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b']);
});

// ---- W7, the video reviews of the Reviews section: P36/P37 ----

const w7Sigs = Object.keys(W7_FUNCTION_MD5);
const w7Hash = (n) => ({ count: n, md5: String(n).repeat(32).slice(0, 32) });
// sql/w7_snapshot.sql before the change: W6, the project order and every earlier stage, nothing of W7.
const w7Before = () => ({
  w7_fields_rule: { count: 1, validated: true, earlier: true, ...Object.fromEntries(W7_FIELD_NAMES.map((n) => [n, false])) },
  w7_two_functions: Object.fromEntries(w7Sigs.map((s) => [s, { owner: s.startsWith('public.') ? 'braunwork_website_editor' : 'postgres', acl: '{x=X/x}',
    security_definer: s.startsWith('public.'), config: '{"search_path=\\"\\""}', volatility: s.startsWith('public.') ? 'v' : 's', md5: W7_FUNCTION_MD5[s].w6 }])),
  w7_other_functions: w7Hash(89), w7_tables: w7Hash(33), w7_roles: w7Hash(34), w7_memberships: w7Hash(26),
  w7_schema_rights: { public: '{a=U/o}', braunwork_private: '{b=U/o}' },
  w7_schema_create: { braunwork_website_access_admin: false, braunwork_website_editor: false, braunwork_website_publisher: false },
  w7_published: Object.fromEntries(W2_ALL_KEYS.map((k) => [k, `h-${k}`])),
  w7_uses: { versions: 0, photos_largest_bytes: 30210 },
  w7_accepts_stored: { versions: 40, ok: true },
  w7_data: { ...Object.fromEntries(W7_WEBSITE_TABLES.map((t, i) => [t, { rows: 9 + i, md5: `m${i}` }])), 'public.inquiries': { rows: 4, md5: 'q' } },
});
const w7After = () => {
  const s = w7Before();
  for (const n of W7_FIELD_NAMES) s.w7_fields_rule[n] = true;
  for (const sig of w7Sigs) s.w7_two_functions[sig].md5 = W7_FUNCTION_MD5[sig].w7;
  return s;
};

test('W7 readiness: W6 there exactly, nothing of W7 yet; no stored version uses the new field; a second run stops here', () => {
  assert.deepEqual([...w7Sigs].sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)']);
  assert.deepEqual([...w7Sigs].sort(), Object.keys(W6_FUNCTION_MD5).sort());
  assert.equal(W7_WEBSITE_TABLES.length, 5);
  assert.deepEqual(w7Readiness(w7Before()), []);
  const bad = (change, match) => {
    const s = w7Before();
    change(s);
    const problems = w7Readiness(s);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.w7_fields_rule.count = 0; s.w7_fields_rule.validated = null; }, /not there or not validated/);
  bad((s) => { s.w7_fields_rule.validated = false; }, /not there or not validated/);
  bad((s) => { s.w7_fields_rule.earlier = false; }, /W6 is not applied here/);
  bad((s) => { s.w7_fields_rule.earlier = null; }, /W6 is not applied here/);
  bad((s) => { s.w7_fields_rule.reviews_videos = true; }, /already lists: reviews_videos \(W7 is applied/);
  bad((s) => { delete s.w7_fields_rule.reviews_videos; }, /already lists: reviews_videos \(W7 is applied, or the rule could not be read\)/);
  bad((s) => { delete s.w7_two_functions[w7Sigs[0]]; }, /the two functions W7 replaces were not found/);
  bad((s) => { s.w7_two_functions[w7Sigs[0]].md5 = 'other'; }, /does not have its W6 text/);
  // The W5 text (W6 not applied) is not the W6 text either.
  bad((s) => { s.w7_two_functions[w7Sigs[0]].md5 = W6_FUNCTION_MD5[w7Sigs[0]].w5; }, /does not have its W6 text/);
  bad((s) => { s.w7_two_functions[w7Sigs[1]].md5 = W7_FUNCTION_MD5[w7Sigs[1]].w7; }, /already has its W7 text/);
  bad((s) => { s.w7_uses.versions = 1; }, /stored versions that use the new field: \{"versions":1/);
  bad((s) => { delete s.w7_uses.versions; }, /stored versions that use the new field/);
  bad((s) => { delete s.w7_uses; }, /stored versions that use the new field: null/);
  bad((s) => { delete s.w7_accepts_stored; }, /not every stored version passes the rules in place: null/);
  bad((s) => { s.w7_accepts_stored.ok = false; }, /not every stored version passes/);
  bad((s) => { s.w7_accepts_stored.versions = 3; }, /not every stored version passes/);
  bad((s) => { delete s.w7_published.photos; }, /not every website document is published/);
  bad((s) => { s.w7_published.blog = 'h'; }, /not every website document is published/);
  bad((s) => { s.w7_schema_create.braunwork_website_editor = true; }, /may create objects in schema public/);
  bad((s) => { s.w7_schema_create = {}; }, /may create objects in schema public/);
  for (const k of ['w7_other_functions', 'w7_tables', 'w7_roles', 'w7_memberships', 'w7_schema_rights']) bad((s) => { delete s[k]; }, new RegExp(`${k} could not be read`));
  bad((s) => { delete s.w7_data[W7_WEBSITE_TABLES[2]]; }, /the stored rows could not be read/);
  bad((s) => { delete s.w7_data; }, /the stored rows could not be read/);
  assert.deepEqual(w7Readiness(undefined), ['the W7 snapshot could not be read']);
  assert.deepEqual(w7Readiness({}), ['the W7 snapshot could not be read']);
  // The size of the largest stored Photos content is evidence, not a condition.
  const large = w7Before();
  large.w7_uses.photos_largest_bytes = 65536;
  assert.deepEqual(w7Readiness(large), []);
  // After the change: the new name is listed and both functions have the W7 text, so a second run stops here.
  const again = w7Readiness(w7After());
  assert.equal(again.length, 3);
  assert.match(again[0], /^the rule about field names already lists: reviews_videos \(W7 is applied/);
  assert.ok(again.slice(1).every((p) => / already has its W7 text$/.test(p)));
});

test('W7: whether the change is there is told by the text of the two functions; stored rows compared table by table', () => {
  assert.equal(w7Committed(w7Before()), 'no');
  assert.equal(w7Committed(w7After()), 'yes');
  const half = w7After();
  half.w7_two_functions[w7Sigs[0]].md5 = W7_FUNCTION_MD5[w7Sigs[0]].w6;
  assert.equal(w7Committed(half), 'unknown');
  const other = w7Before();
  other.w7_two_functions[w7Sigs[1]].md5 = 'other';
  assert.equal(w7Committed(other), 'unknown');
  assert.equal(w7Committed({}), 'unknown');
  assert.equal(w7Committed(undefined), 'unknown');
  assert.deepEqual(w7DataChanges(w7Before(), w7After()), []);
  const busy = w7After();
  busy.w7_data['public.inquiries'] = { rows: 5, md5: 'r' };
  assert.deepEqual(w7DataChanges(w7Before(), busy), ['public.inquiries: {"rows":4,"md5":"q"} → {"rows":5,"md5":"r"}']);
  assert.deepEqual(w7DataChanges(undefined, busy), ['the stored rows could not be read']);
});

test('judging W7 from outside: the field-name rule lists the new name, the two functions get the generated text with owner, grants and settings as before; everything else as before', () => {
  assert.deepEqual(judgeW7(w7Before(), w7After()), []);
  // Somebody working outside the website while the change ran: evidence (w7DataChanges), not a problem.
  const busy = w7After();
  busy.w7_data['public.inquiries'] = { rows: 5, md5: 'r' };
  assert.deepEqual(judgeW7(w7Before(), busy), []);
  const bad = (change, match) => {
    const a = w7Before();
    const b = w7After();
    change(b, a);
    const problems = judgeW7(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.w7_other_functions.md5 = 'x'; }, /w7_other_functions differs/);
  bad((b) => { b.w7_other_functions.count = 90; }, /w7_other_functions differs/);
  bad((b) => { b.w7_tables.md5 = 'x'; }, /w7_tables differs/);
  bad((b) => { b.w7_roles.count = 35; }, /w7_roles differs/);
  bad((b) => { b.w7_memberships.count = 27; }, /w7_memberships differs/);
  bad((b) => { b.w7_schema_rights.public = '{editor=UC/o}'; }, /w7_schema_rights differs/);
  bad((b) => { b.w7_schema_create.braunwork_website_editor = true; }, /w7_schema_create differs/);
  bad((b) => { b.w7_published.photos = 'other'; }, /w7_published differs/);
  bad((b) => { b.w7_uses.versions = 1; }, /w7_uses differs/);
  bad((b) => { b.w7_uses.photos_largest_bytes = 31000; }, /w7_uses differs/);
  bad((b) => { b.w7_accepts_stored.versions = 41; }, /w7_accepts_stored differs/);
  bad((b) => { delete b.w7_accepts_stored; }, /w7_accepts_stored differs from the state before W7 \(or could not be read\)/);
  for (const t of W7_WEBSITE_TABLES) bad((b) => { b.w7_data[t].md5 = 'changed'; }, new RegExp(`the stored rows of ${t.replace('.', '\\.')} differ`));
  bad((b) => { b.w7_data[W7_WEBSITE_TABLES[0]].rows += 1; }, /the stored rows of braunwork_private\.website_document_versions differ/);
  bad((b) => { delete b.w7_data; }, /the stored rows of .* \(or could not be read\)/);
  bad((b) => { b.w7_fields_rule.reviews_videos = false; }, /does not list: reviews_videos/);
  bad((b) => { b.w7_fields_rule.reviews_videos = null; }, /does not list: reviews_videos/);
  bad((b) => { b.w7_fields_rule.validated = false; }, /not there, not validated or lost a name afterwards/);
  bad((b) => { b.w7_fields_rule.earlier = false; }, /not there, not validated or lost a name afterwards/);
  bad((b) => { b.w7_two_functions[w7Sigs[0]].md5 = W7_FUNCTION_MD5[w7Sigs[0]].w6; }, /does not have the generated W7 text/);
  bad((b) => { b.w7_two_functions[w7Sigs[1]].md5 = 'other'; }, /does not have the generated W7 text/);
  bad((b) => { b.w7_two_functions[w7Sigs[1]].owner = 'postgres'; }, /owner, grants or settings changed/);
  bad((b) => { b.w7_two_functions[w7Sigs[1]].acl = '{=X/x}'; }, /owner, grants or settings changed/);
  bad((b) => { b.w7_two_functions[w7Sigs[1]].security_definer = false; }, /owner, grants or settings changed/);
  bad((b) => { b.w7_two_functions[w7Sigs[0]].config = ''; }, /owner, grants or settings changed/);
  bad((b) => { b.w7_two_functions[w7Sigs[0]].volatility = 'v'; }, /owner, grants or settings changed/);
  bad((b) => { delete b.w7_two_functions[w7Sigs[0]]; }, /were not found afterwards/);
  bad((b, a) => { a.w7_fields_rule.reviews_videos = true; }, /before the change: .*already lists: reviews_videos/);
  bad((b, a) => { a.w7_uses.versions = 1; b.w7_uses.versions = 1; }, /before the change: stored versions that use the new field/);
  assert.ok(judgeW7(w7Before(), undefined).some((p) => /after the change could not be read/.test(p)));
  assert.ok(judgeW7(undefined, undefined).length >= 2);
  // Nothing happened (the state before, twice): the name is missing and both functions lack the W7 text.
  assert.ok(judgeW7(w7Before(), w7Before()).length >= 3);
});

test('judging the W7 checks: exact answers and exactly the sixteen expected refusals; nothing stored', () => {
  const rows = () => w7Before().w7_data;
  const good = () => ({ status: 0, values: {
    v7_read_only: { read_only: true }, v7_published: { documents: 9, ok: true }, ...Object.fromEntries(W7_VERIFY_ACCEPTED.map((k) => [k, { ok: true }])),
    v7_sizes: { six_longest_within_limit: true, over_above_limit: true },
    v7_rights: { anon_check: false, authenticated_check: false, service_role_check: false, anon_save: false, authenticated_save: false, service_role_save: true } },
  errors: W7_VERIFY_REFUSED.map(() => W7_VERIFY_ERROR) });
  assert.equal(W7_VERIFY_ACCEPTED.length, 8);
  assert.equal(W7_VERIFY_REFUSED.length, 16);
  assert.equal(W7_VERIFY_ERROR, 'Invalid content.');
  assert.deepEqual(judgeW7Verify(good(), rows(), rows()), []);
  // The other tables may move while the checks run (people working); the five website tables may not.
  assert.deepEqual(judgeW7Verify(good(), rows(), { ...rows(), 'public.inquiries': { rows: 5, md5: 'r' } }), []);
  const bad = (change, match, before = rows(), after = rows()) => {
    const v = good();
    change(v);
    const problems = judgeW7Verify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((v) => { v.status = 3; }, /psql exit 3/);
  bad((v) => { v.values.v7_read_only.read_only = false; }, /v7_read_only/);
  bad((v) => { v.values.v7_published.documents = 8; }, /v7_published/);
  bad((v) => { delete v.values.v7_published; }, /v7_published: null/);
  for (const k of W7_VERIFY_ACCEPTED) bad((v) => { delete v.values[k]; }, new RegExp(`${k}: null, expected \\{"ok":true\\}`));
  bad((v) => { v.values.v7_six_reviews.ok = false; }, /v7_six_reviews/);
  for (const k of ['six_longest_within_limit', 'over_above_limit']) bad((v) => { v.values.v7_sizes[k] = false; }, /v7_sizes/);
  bad((v) => { v.values.v7_rights.service_role_check = true; }, /v7_rights/);
  bad((v) => { v.values.v7_rights.authenticated_save = true; }, /v7_rights/);
  bad((v) => { v.values.v7_rights.service_role_save = false; }, /v7_rights/);
  // Faulty content that was accepted: its line appears and one refusal is missing.
  for (const k of W7_VERIFY_REFUSED) bad((v) => { v.values[k] = { ok: true }; v.errors.pop(); }, new RegExp(`${k}: faulty content was accepted`));
  bad((v) => { v.errors.pop(); }, /refusals: /);
  bad((v) => { v.errors.push('syntax error at or near "x"'); }, /refusals: /);
  bad((v) => { v.errors[4] = 'permission denied for schema braunwork_private'; }, /refusals: /);
  bad(() => {}, /braunwork_private\.website_document_versions is not as it was before the checks/, rows(), { ...rows(), 'braunwork_private.website_document_versions': { rows: 10, md5: 'y' } });
  bad(() => {}, /braunwork_private\.website_requests is not as it was before the checks/, rows(), { ...rows(), 'braunwork_private.website_requests': { rows: 12, md5: 'changed' } });
  bad(() => {}, /is not as it was before the checks: null → null/, null, null);
  assert.ok(judgeW7Verify(undefined, undefined, undefined).length >= 3);
});

test('W7 SQL files of the runner: read only; the field name, limits and questions in them are the ones of the generated script', () => {
  const read = (name) => fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', name), 'utf8').replace(/\r\n/g, '\n');
  const code = (text) => text.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  const photos = W7_INPUTS.specs.photos;
  const added = photos.optional.slice(W6_INPUTS.specs.photos.optional.length);
  assert.deepEqual([...W7_FIELD_NAMES], added);
  assert.deepEqual(added, ['reviews_videos']);
  assert.deepEqual(photos.fields.reviews_videos, ['o', 0, 6, { video: ['i'], name: ['s', 1, 80], detail: ['s', 0, 80], quote: ['s', 0, 240] }]);
  // No size limit changes, and no other document gets a field.
  for (const key of W7_INPUTS.pageKeys) {
    assert.equal(W7_INPUTS.specs[key].maxBytes, W6_INPUTS.specs[key].maxBytes, key);
    if (key !== 'photos') assert.deepEqual(W7_INPUTS.specs[key], W6_INPUTS.specs[key], key);
  }
  // The snapshot: the rule is asked for every field W3 to W6 added (all at once) and for the W7 name, once;
  // the count of versions that use the new field names exactly this field, in the content and in the three lists of field names.
  const snap = code(read('w7_snapshot.sql'));
  assert.deepEqual([...snap.matchAll(/'(\w+)', bool_and\(pg_get_constraintdef\(con\.oid\) LIKE '%''(\w+)''%'\)/g)].map((m) => [m[1], m[2]]),
    W7_FIELD_NAMES.map((n) => [n, n]));
  const earlier = /unnest\(ARRAY\[([^\]]*)\]\) AS e\(name\)/.exec(snap)[1].split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
  assert.deepEqual(earlier, W6_INPUTS.pageKeys.flatMap((key) => W6_INPUTS.specs[key].optional));
  assert.equal(earlier.length, 35);
  const uses = /SELECT 'w7_uses'[\s\S]*?;\n/.exec(snap)[0];
  assert.equal(uses.split("ARRAY['reviews_videos']").length - 1, 4);
  assert.match(uses, /v\.doc_key = 'photos' AND \(v\.content \?\| ARRAY\['reviews_videos'\] OR v\.changed_fields && ARRAY\['reviews_videos'\]\n\s+OR v\.unconfirmed_fields && ARRAY\['reviews_videos'\] OR v\.confirmed_fields && ARRAY\['reviews_videos'\]\)/);
  // ... the very condition of the generated rollback, which refuses on nothing else.
  const rollback = buildW7().files['backend/sql/w7_website_review_videos_rollback.sql'];
  assert.ok(rollback.includes("(v.doc_key = 'photos' AND (v.content ?| ARRAY['reviews_videos']::text[]\n          OR v.changed_fields && ARRAY['reviews_videos']::text[]\n          OR v.unconfirmed_fields && ARRAY['reviews_videos']::text[]\n          OR v.confirmed_fields && ARRAY['reviews_videos']::text[]))"));
  assert.ok(!/v_room|v_big/.test(rollback));
  assert.deepEqual([...snap.matchAll(/^SELECT '(w7_\w+)'/gm)].map((m) => m[1]), ['w7_fields_rule', 'w7_two_functions', 'w7_other_functions', 'w7_tables', 'w7_roles', 'w7_memberships',
    'w7_schema_rights', 'w7_schema_create', 'w7_published', 'w7_uses', 'w7_accepts_stored', 'w7_data']);
  assert.ok(!/@(?!>)|\b[0-9a-f]{8}-[0-9a-f]{4}-/.test(snap), 'no address and no ID in the snapshot');
  // Apart from its own keys, the snapshot asks the same questions as the W6 snapshot.
  const statements = (text) => code(text).split(';\n').filter((s) => /^\s*SELECT '(w[67])_(other_functions|tables|roles|memberships|schema_rights|schema_create|published|accepts_stored|data|two_functions)'/.test(s))
    .map((s) => s.replace(/'w[67]_/g, "'wN_").trim());
  assert.equal(statements(read('w7_snapshot.sql')).length, 10);
  assert.deepEqual(statements(read('w7_snapshot.sql')), statements(read('w6_snapshot.sql')));
  // The checks: the one Photos name; every list of photo spots that may be left out with its most entries (199 in all).
  const vcode = code(read('verify_w7.sql'));
  assert.match(vcode, /^BEGIN READ ONLY;$/m);
  assert.equal(vcode.match(/^(BEGIN|ROLLBACK|COMMIT)\b.*$/gm).join(), 'BEGIN READ ONLY;,ROLLBACK;');
  const vnames = /^\\set v7_names 'ARRAY\[(.*)\]::text\[\]'$/m.exec(vcode)[1].split(',').map((x) => x.trim().replaceAll("''", ''));
  assert.deepEqual(vnames, added);
  const tuples = [.../^\\set v7_lists '\(VALUES (.*)\) AS f\(name, most_n\)'$/m.exec(vcode)[1].matchAll(/\(''(\w+)'', (\d+)\)/g)].map((m) => [m[1], Number(m[2])]);
  const spot = JSON.stringify(photos.fields.services[3]);
  const expected = photos.optional.filter((n) => JSON.stringify(photos.fields[n][3]) === spot).map((n) => [n, photos.fields[n][2]]);
  assert.deepEqual(tuples, expected);
  assert.equal(tuples.reduce((n, [, most]) => n + most, 0), 199);
  // The rules the checks lean on: at most six reviews; a name of 1 to 80 characters, a line under it of up to 80, a quote of up to 240.
  assert.equal(vcode.split('generate_series(1, 6)').length - 1, 2);
  assert.equal(vcode.split('generate_series(1, 7)').length - 1, 1);
  assert.equal(vcode.split("'name', repeat(chr(8364), 80), 'detail', repeat(chr(8364), 80), 'quote', repeat(chr(8364), 240)").length - 1, 1);
  assert.equal(vcode.split("repeat('n', 81)").length - 1, 1);
  assert.equal(vcode.split("repeat('d', 81)").length - 1, 1);
  assert.equal(vcode.split("repeat('q', 241)").length - 1, 1);
  assert.equal(vcode.split(`<= ${photos.maxBytes}`).length - 1, 1);
  assert.equal(vcode.split(`> ${photos.maxBytes}`).length - 1, 1);
  assert.match(vcode, /EXECUTE v7_photos\('v7_six_reviews', jsonb_build_object\('reviews_videos', :'v7_six'::jsonb\)\);/);
  assert.match(vcode, /EXECUTE v7_photos\('v7_refused_seven_reviews', jsonb_build_object\('reviews_videos', :'v7_seven'::jsonb\)\);/);
  // Its questions, in order: what must be accepted, then what must be refused; every answer is a yes or no.
  const asked = [...vcode.matchAll(/^(?:EXECUTE v7_photos\(|SELECT )'(v7_\w+)'/gm)].map((m) => m[1]);
  assert.deepEqual(asked, ['v7_read_only', 'v7_published', ...W7_VERIFY_ACCEPTED, 'v7_sizes', ...W7_VERIFY_REFUSED, 'v7_rights']);
  assert.equal(vcode.split('braunwork_private.website_validate_content(').length - 1, 6); // the prepared question, the published documents, the Reviews document; three times as a name in the rights
  assert.ok(!/\bSET (LOCAL )?ROLE\b/.test(vcode));
  // No address, and one made-up ID only (the one the earlier checks use; it belongs to no photo and no video).
  assert.ok(!/@(?!>)/.test(vcode));
  assert.deepEqual([...new Set(vcode.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}\b/g))], ['0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b']);
});

// ---- A Build Journey with two stages or the pair alone (P7): P38/P39 ----

// sql/journey_two_snapshot.sql before the change: the state after W7, with stored journeys (each switched on with three stages, or off).
const journeyTwoBefore = () => ({
  jt_function: { count: 1, owner: 'postgres', acl: '{postgres=X/postgres}', config: '{search_path=""}', security_definer: false, search_path_empty: true, volatility: 'v',
    returns: 'trigger', arguments: 0, api_roles_may_call: false, triggers: ['public.project_website:project_website_stamp:O'], md5: JOURNEY_TWO_FUNCTION_MD5.p5 },
  jt_other_functions: { count: 90, md5: 'f' }, jt_tables: { count: 33, md5: 't' }, jt_roles: { count: 34, md5: 'r' }, jt_memberships: { count: 26, md5: 'm' }, jt_schema_rights: { public: 's' },
  jt_earlier: JSON.parse(JSON.stringify(JOURNEY_TWO_EARLIER)),
  jt_rows: { drafts: 4, published: 3, films: 2 }, jt_uses: { drafts: 2, published: 1, loose_drafts: 0, loose_published: 0 }, jt_shapes: { drafts: 4, published: 3 }, jt_leftovers: { count: 0 },
  jt_data: { 'public.projects': { rows: 4, md5: 'a' }, 'public.project_website': { rows: 4, md5: 'b' }, 'public.project_published': { rows: 3, md5: 'c' },
    'public.project_photos': { rows: 19, md5: 'd' }, 'public.project_videos': { rows: 2, md5: 'v' }, 'public.inquiries': { rows: 4, md5: 'e' } },
});
const journeyTwoAfter = () => { const s = journeyTwoBefore(); s.jt_function.md5 = JOURNEY_TWO_FUNCTION_MD5.p7; return s; };

test('Build Journey with two stages, readiness: the draft check has exactly its P5 text and settings, the state after W7 is there, no stored journey is switched on with fewer than three stages; a second run stops here', () => {
  assert.equal(JOURNEY_TWO_FUNCTION_MD5.p5, FILMS_FUNCTION_MD5.p5);
  assert.notEqual(JOURNEY_TWO_FUNCTION_MD5.p7, JOURNEY_TWO_FUNCTION_MD5.p5);
  // "The state after W7": the film table, the order table with its function, and the two website functions with their W7 text.
  assert.deepEqual(JSON.parse(JSON.stringify(JOURNEY_TWO_EARLIER)), { film_table: true, order_table: true, order_function: ORDER_FUNCTION_MD5,
    website_functions: { 'braunwork_private.website_validate_content(text, jsonb)': W7_FUNCTION_MD5['braunwork_private.website_validate_content(text, jsonb)'].w7,
      'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)': W7_FUNCTION_MD5['public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'].w7 } });
  assert.deepEqual(journeyTwoReadiness(journeyTwoBefore()), []);
  // Stored journeys are fine (the change only allows more), and so is a database without any.
  const none = journeyTwoBefore();
  none.jt_uses = { drafts: 0, published: 0, loose_drafts: 0, loose_published: 0 };
  none.jt_rows.films = 0;
  assert.deepEqual(journeyTwoReadiness(none), []);
  const bad = (change, match) => {
    const s = journeyTwoBefore();
    change(s);
    const problems = journeyTwoReadiness(s);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.jt_function = { count: 0 }; }, /was not found \(the project website side is not applied\)/);
  bad((s) => { s.jt_function.md5 = 'other'; }, /does not have its P5 text/);
  bad((s) => { s.jt_function.owner = 'supabase_admin'; }, /owned by supabase_admin, not postgres/);
  bad((s) => { s.jt_function.security_definer = true; }, /settings of the function/);
  bad((s) => { s.jt_function.search_path_empty = false; }, /settings of the function/);
  bad((s) => { s.jt_function.api_roles_may_call = true; }, /an API role may call the function directly/);
  bad((s) => { s.jt_function.triggers.push('public.projects:other:O'); }, /not used by exactly the one draft trigger/);
  // An earlier state of the database: said in so many words.
  bad((s) => { s.jt_function.md5 = FILMS_FUNCTION_MD5.p4; }, /the project films \(P5\) are not applied here/);
  bad((s) => { s.jt_function.md5 = JOURNEY_FUNCTION_MD5.p3; }, /the Build Journey and film scripts \(P3, P4, P5\) are not all applied here/);
  bad((s) => { s.jt_function.md5 = JOURNEY_FUNCTION_MD5.p2; }, /the Build Journey and film scripts \(P3, P4, P5\) are not all applied here/);
  // Not exactly the state after W7.
  bad((s) => { s.jt_earlier.film_table = false; }, /not at the state after W7/);
  bad((s) => { s.jt_earlier.order_table = false; }, /not at the state after W7/);
  bad((s) => { s.jt_earlier.order_function = null; }, /not at the state after W7/);
  bad((s) => { s.jt_earlier.website_functions['braunwork_private.website_validate_content(text, jsonb)'] = W7_FUNCTION_MD5['braunwork_private.website_validate_content(text, jsonb)'].w6; }, /not at the state after W7/);
  bad((s) => { s.jt_earlier.website_functions['public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)'] = 'other'; }, /not at the state after W7/);
  bad((s) => { delete s.jt_earlier.website_functions['public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)']; }, /not at the state after W7/);
  bad((s) => { s.jt_earlier.website_functions.extra = 'x'; }, /not at the state after W7/);
  bad((s) => { delete s.jt_earlier; }, /not at the state after W7/);
  // A journey switched on with fewer than three stages cannot be there before the change.
  bad((s) => { s.jt_uses.loose_drafts = 1; }, /switched on with fewer than three stages/);
  bad((s) => { s.jt_uses.loose_published = 1; }, /switched on with fewer than three stages/);
  bad((s) => { delete s.jt_uses.loose_drafts; }, /switched on with fewer than three stages/);
  bad((s) => { s.jt_uses.drafts = null; }, /the stored journeys could not be counted/);
  bad((s) => { s.jt_shapes.drafts = 1; }, /does not have the fields the rules allow/);
  bad((s) => { s.jt_rows.published = null; }, /does not have the fields the rules allow/);
  bad((s) => { s.jt_rows.films = null; }, /does not have the fields the rules allow/);
  bad((s) => { s.jt_leftovers.count = 1; }, /a table named p3_selftest, p4_selftest, p5_selftest or p7_selftest exists/);
  bad((s) => { delete s.jt_roles; }, /jt_roles could not be read/);
  bad((s) => { s.jt_data = {}; }, /the stored rows could not be read/);
  assert.deepEqual(journeyTwoReadiness(undefined), ['the Build Journey snapshot could not be read']);
  assert.deepEqual(journeyTwoReadiness({}), ['the Build Journey snapshot could not be read']);
  // After the change: a second run stops at the readiness check, and nothing else is reported.
  assert.deepEqual(journeyTwoReadiness(journeyTwoAfter()), ['the Build Journey with two stages or the pair alone is already applied (the function has its P7 text)']);
  // The snapshots of the earlier stages have other names: this check does not take one for its own.
  assert.deepEqual(journeyTwoReadiness(filmsAfter()), ['the Build Journey snapshot could not be read']);
});

test('Build Journey with two stages: whether the change is there is told by the function text alone', () => {
  assert.equal(journeyTwoCommitted(journeyTwoBefore()), 'no');
  assert.equal(journeyTwoCommitted(journeyTwoAfter()), 'yes');
  assert.equal(journeyTwoCommitted({ jt_function: { md5: FILMS_FUNCTION_MD5.p4 } }), 'unknown');
  assert.equal(journeyTwoCommitted({ jt_function: { md5: 'other' } }), 'unknown');
  assert.equal(journeyTwoCommitted(undefined), 'unknown');
  assert.deepEqual(journeyTwoDataChanges(journeyTwoBefore(), journeyTwoAfter()), []);
  const moved = journeyTwoAfter();
  moved.jt_data['public.project_website'] = { rows: 5, md5: 'n' };
  assert.deepEqual(journeyTwoDataChanges(journeyTwoBefore(), moved), ['public.project_website: {"rows":4,"md5":"b"} → {"rows":5,"md5":"n"}']);
  assert.deepEqual(journeyTwoDataChanges(undefined, moved), ['the stored rows could not be read']);
});

test('judging the Build Journey with two stages from outside: the one function has the P7 text with owner, rights, settings and trigger as before; everything else as before', () => {
  assert.deepEqual(judgeJourneyTwo(journeyTwoBefore(), journeyTwoAfter()), []);
  // People working while it runs: a journey with two stages switched on right after the change is not a problem of the change.
  const busy = journeyTwoAfter();
  busy.jt_rows = { drafts: 5, published: 3, films: 2 };
  busy.jt_shapes = { drafts: 5, published: 3 };
  busy.jt_uses = { drafts: 3, published: 1, loose_drafts: 1, loose_published: 0 };
  busy.jt_data['public.project_website'] = { rows: 5, md5: 'n' };
  assert.deepEqual(judgeJourneyTwo(journeyTwoBefore(), busy), []);
  const bad = (change, match) => {
    const a = journeyTwoBefore();
    const b = journeyTwoAfter();
    change(b, a);
    const problems = judgeJourneyTwo(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.jt_function.md5 = JOURNEY_TWO_FUNCTION_MD5.p5; }, /does not have the P7 text of the file/);
  bad((b) => { b.jt_function.md5 = FILMS_FUNCTION_MD5.p4; }, /does not have the P7 text of the file/);
  bad((b) => { b.jt_function.md5 = 'other'; }, /does not have the P7 text of the file/);
  bad((b) => { b.jt_function.acl = '{postgres=X/postgres,anon=X/postgres}'; }, /the function's acl changed/);
  bad((b) => { b.jt_function.config = null; }, /the function's config changed/);
  bad((b) => { b.jt_function.owner = 'supabase_admin'; }, /owned by supabase_admin/);
  bad((b) => { b.jt_function.security_definer = true; }, /the function's security_definer changed/);
  bad((b) => { b.jt_function.triggers = []; }, /the function's triggers changed/);
  for (const k of ['jt_other_functions', 'jt_tables', 'jt_roles', 'jt_memberships', 'jt_schema_rights', 'jt_earlier', 'jt_leftovers']) {
    bad((b) => { b[k] = { changed: true }; }, new RegExp(`${k} differs`));
    bad((b) => { delete b[k]; }, new RegExp(`${k} differs`));
  }
  bad((b) => { b.jt_shapes.drafts = 1; }, /does not have the fields the rules allow/);
  bad((b) => { delete b.jt_uses.loose_drafts; }, /could not be counted after the change/);
  bad((b, a) => { a.jt_function.md5 = JOURNEY_TWO_FUNCTION_MD5.p7; }, /before the change: the Build Journey with two stages or the pair alone is already applied/);
  bad((b, a) => { a.jt_uses.loose_published = 1; }, /before the change: stored journeys that are switched on with fewer than three stages/);
  assert.ok(judgeJourneyTwo(journeyTwoBefore(), undefined).some((p) => /after the change could not be read/.test(p)));
  assert.ok(judgeJourneyTwo(undefined, undefined).length >= 2);
});

test('judging the checks of the Build Journey with two stages: exact answers and exactly the fourteen expected refusals; with and without a staff member; nothing kept', () => {
  const E = JOURNEY_VERIFY_ERRORS;
  const rows = () => Object.fromEntries(FILMS_VERIFY_TABLES.map((t, i) => [t, { rows: i, md5: 'x' }]));
  const good = (staff = true) => ({ status: 0, values: {
    vt_people: { admin: true, staff }, vt_photos: { rows: 5 }, vt_plain_draft: { rows: 1, creator_is_caller: true, seven_fields: true },
    vt_three_stages: { rows: 1, as_sent: true }, vt_pair_only: { rows: 1, as_sent: true }, vt_stage_and_pair: { rows: 1, as_sent: true },
    vt_two_stages: { rows: 1, editor_is_caller: true, eight_fields: true, as_sent: true }, vt_draft_kept: { rows: 1, journey_as_sent: true },
    vt_publish: { rows: 1, publisher_is_caller: true, journey_as_sent: true }, vt_other_photo_removed: { rows: 1 },
    vt_service_read: { rows: 1, eight_fields: true, seven_keys: true, switched_on: true, two_stages: true, no_pair: true, places_are_chosen_photos: true },
    ...(staff ? { vt_staff_read: { drafts: 1 }, vt_staff_save: { rows: 0 } } : {}),
    vt_switched_off: { rows: 1, eight_fields: true, switched_off: true, rest_as_sent: true }, vt_published_off: { rows: 1, switched_off: true },
    vt_journey_removed: { rows: 1, seven_fields: true }, vt_published_without: { rows: 1, seven_fields: true },
    vt_rows_inside: { own_drafts: 1, own_published: 1, own_with_journey: 0 } },
  errors: [...Array.from({ length: JOURNEY_TWO_VERIFY_REFUSED_SHAPES }, () => E.shape), E.notTheDraft, E.photoOnWebsite, E.deniedDrafts] });
  assert.equal(JOURNEY_TWO_VERIFY_REFUSED_SHAPES, 11);
  assert.equal(good().errors.length, 14);
  assert.deepEqual(judgeJourneyTwoVerify(good(), rows(), rows()), []);
  assert.deepEqual(judgeJourneyTwoVerify(good(false), rows(), rows()), []);
  const bad = (change, match, before = rows(), after = rows(), staff = true) => {
    const v = good(staff);
    change(v);
    const problems = judgeJourneyTwoVerify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((v) => { v.status = 3; }, /psql exit 3/);
  bad((v) => { v.values.vt_people.admin = false; }, /no active administrator/);
  bad((v) => { delete v.values.vt_people.staff; }, /no active administrator/);
  bad((v) => { v.values.vt_photos.rows = 4; }, /vt_photos/);
  bad((v) => { v.values.vt_plain_draft.seven_fields = false; }, /vt_plain_draft/);
  // The four journeys that may be shown: each must have been accepted and stored as sent.
  bad((v) => { v.values.vt_three_stages.as_sent = false; }, /vt_three_stages/);
  bad((v) => { delete v.values.vt_pair_only; }, /vt_pair_only: null/);
  bad((v) => { v.values.vt_stage_and_pair.rows = 0; }, /vt_stage_and_pair/);
  bad((v) => { delete v.values.vt_two_stages; }, /vt_two_stages: null/);
  bad((v) => { v.values.vt_two_stages.as_sent = false; }, /vt_two_stages/);
  bad((v) => { v.values.vt_draft_kept.journey_as_sent = false; }, /vt_draft_kept/);
  bad((v) => { v.values.vt_publish.rows = 0; }, /vt_publish/);
  bad((v) => { v.values.vt_other_photo_removed.rows = 0; }, /vt_other_photo_removed/);
  bad((v) => { v.values.vt_service_read.two_stages = false; }, /vt_service_read/);
  bad((v) => { v.values.vt_service_read.no_pair = false; }, /vt_service_read/);
  bad((v) => { v.values.vt_service_read.switched_on = false; }, /vt_service_read/);
  bad((v) => { v.values.vt_service_read.places_are_chosen_photos = false; }, /vt_service_read/);
  // The staff member without project access: sees the draft, changes nothing.
  bad((v) => { v.values.vt_staff_read.drafts = 0; }, /vt_staff_read/);
  bad((v) => { v.values.vt_staff_save.rows = 1; }, /vt_staff_save/);
  bad((v) => { delete v.values.vt_staff_save; }, /vt_staff_save: null/);
  bad((v) => { v.values.vt_staff_save = { rows: 0 }; }, /vt_staff_save present although no staff member was found/, rows(), rows(), false);
  bad((v) => { v.values.vt_switched_off.rest_as_sent = false; }, /vt_switched_off/);
  bad((v) => { v.values.vt_published_off.switched_off = false; }, /vt_published_off/);
  bad((v) => { v.values.vt_journey_removed.seven_fields = false; }, /vt_journey_removed/);
  bad((v) => { v.values.vt_published_without.rows = 0; }, /vt_published_without/);
  bad((v) => { v.values.vt_rows_inside.own_with_journey = 1; }, /vt_rows_inside/);
  bad((v) => { v.values.vt_service_drafts = { rows: 1 }; }, /the service key was allowed to read the drafts/);
  // A wrong journey that was accepted (one stage switched on, say) is one refusal fewer; any other error text is one too many.
  bad((v) => { v.errors.shift(); }, /refusals: /);
  bad((v) => { v.errors.pop(); }, /refusals: /);
  bad((v) => { v.errors.push('syntax error at or near "x"'); }, /refusals: /);
  bad((v) => { v.errors[11] = E.shape; }, /refusals: /);
  bad(() => {}, /public\.project_website does not hold as many rows as before the checks: 2 → 3/, rows(), { ...rows(), 'public.project_website': { rows: 3, md5: 'y' } });
  bad(() => {}, /public\.project_videos does not hold as many rows as before the checks: 4 → 5/, rows(), { ...rows(), 'public.project_videos': { rows: 5, md5: 'y' } });
  bad(() => {}, /does not hold as many rows as before the checks: null/, null, null);
  assert.ok(judgeJourneyTwoVerify(undefined, undefined, undefined).length >= 1);
});

test('Build Journey with two stages, SQL: one transaction that replaces the one function; the pinned hashes are the texts in the files; one condition differs from the P5 text; the rollback holds the P5 text; the checks keep nothing and name nobody', () => {
  const md5 = (t) => createHash('md5').update(t).digest('hex');
  // The text of the function as PostgreSQL stores it: everything between the two $$ marks.
  const body = (text, statement) => {
    const at = text.indexOf(`${statement} braunwork_private.project_website_stamp()\n`);
    assert.ok(at > 0, statement);
    assert.equal(text.indexOf(`${statement} braunwork_private.project_website_stamp()\n`, at + 1), -1, statement);
    const open = text.indexOf('AS $$', at);
    const close = text.indexOf('\n$$;', open);
    assert.ok(open > at && close > open, statement);
    return text.slice(open + 'AS $$'.length, close + 1);
  };
  const sqlText = bytes('journeyTwo').toString('utf8');
  assert.ok(!sqlText.includes('\r'));
  assert.ok([...sqlText].every((ch) => ch.codePointAt(0) < 128), 'plain ASCII');
  const lines = sqlText.split('\n');
  assert.equal(lines.filter((l) => l === 'BEGIN;').length, 1);
  assert.equal(lines[CHANGES.journeyTwo.commitLine - 1], CHANGES.journeyTwo.commitText);
  assert.equal(lines.at(-2), CHANGES.journeyTwo.commitText);
  assert.equal(lines.at(-1), '');
  assert.equal(lines.filter((l) => /^(COMMIT|ROLLBACK)\b/.test(l)).length, 1);
  assert.match(sqlText, /^-- .*PROPOSED \/ NOT APPROVED/m);
  const p5Body = body(bytes('films').toString('utf8'), 'CREATE OR REPLACE FUNCTION');
  const p7Body = body(sqlText, 'CREATE OR REPLACE FUNCTION');
  assert.equal(md5(p5Body), JOURNEY_TWO_FUNCTION_MD5.p5);
  assert.equal(md5(p7Body), JOURNEY_TWO_FUNCTION_MD5.p7);
  // The script itself checks for the same texts: the P5 text before (the P7 text there means "already applied", an earlier text "not all applied"), the P7 text after.
  const uses = (text, hash) => text.split(`'${hash}'`).length - 1;
  assert.deepEqual([uses(sqlText, JOURNEY_FUNCTION_MD5.p2), uses(sqlText, JOURNEY_FUNCTION_MD5.p3), uses(sqlText, FILMS_FUNCTION_MD5.p4), uses(sqlText, JOURNEY_TWO_FUNCTION_MD5.p5),
    uses(sqlText, JOURNEY_TWO_FUNCTION_MD5.p7)], [1, 1, 1, 1, 2]);
  // The function text is the P5 text but for one condition and the two comment lines that describe it: which is what the schema export will show.
  const diff = lineDiff(p5Body, p7Body);
  assert.deepEqual(diff, { ...JOURNEY_TWO_SCHEMA_DIFF });
  const only = (a, b) => { const rest = [...b]; return a.filter((l) => { const i = rest.indexOf(l); if (i < 0) return true; rest.splice(i, 1); return false; }); };
  assert.deepEqual(only(p5Body.split('\n'), p7Body.split('\n')), [
    '  --   shown   the switch (true or false); on only while all three stages',
    '  --     have a photo',
    "             OR ((j ->> 'plan') IS NOT NULL AND (j ->> 'site') IS NOT NULL AND (j ->> 'turnover') IS NOT NULL));",
  ]);
  assert.deepEqual(only(p7Body.split('\n'), p5Body.split('\n')), [
    '  --   shown   the switch (true or false); on only with a before/after',
    '  --     pair, or with a photo for at least two of the three stages',
    "             OR ((j ->> 'before') IS NOT NULL AND (j ->> 'after') IS NOT NULL)",
    '             OR (SELECT pg_catalog.count(s.id) >= 2',
    "                   FROM (VALUES (j ->> 'plan'), (j ->> 'site'), (j ->> 'turnover')) AS s(id)));",
  ]);
  // Outside the function text and the self-test's temporary table, the script creates, alters, grants and drops nothing, and writes no stored row.
  assert.equal(sqlText.split(p7Body).length, 2);
  const code = sqlText.replace(p7Body, '').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.deepEqual(code.match(/\b(CREATE|DROP|ALTER|GRANT|REVOKE|TRUNCATE)\b[^\n]*/g).map((l) => l.replace(/\s+/g, ' ').trim()), [
    'CREATE OR REPLACE FUNCTION braunwork_private.project_website_stamp()',
    'CREATE TEMPORARY TABLE p7_selftest (',
    'DROP;', // the end of that statement: ") ON COMMIT DROP;"
    'CREATE TRIGGER p7_selftest_stamp BEFORE INSERT OR UPDATE ON pg_temp.p7_selftest',
    'DROP TABLE pg_temp.p7_selftest;',
  ]);
  const writes = code.split('\n').map((l) => l.trim()).filter((l) => /^(INSERT INTO|UPDATE|DELETE FROM)\b/.test(l));
  assert.equal(writes.length, 8);
  for (const l of writes) assert.match(l, /^(INSERT INTO|UPDATE) pg_temp\.p7_selftest /, l);
  assert.ok(!/\b(DELETE FROM|UPDATE|INSERT INTO) (public|braunwork_private|auth|storage)\./.test(code));
  // It waits at most 5 s for its one lock: writers of the two website tables are held off while it checks the stored journeys and
  // replaces the function (readers are not).
  assert.match(code, /^SET LOCAL lock_timeout = '5s';$/m);
  assert.deepEqual(code.match(/\bLOCK TABLE\b[^\n]*/g), ['LOCK TABLE public.project_website, public.project_published IN SHARE ROW EXCLUSIVE MODE;']);
  assert.match(sqlText, /RAISE EXCEPTION 'P7 preflight failed: the rule is already applied \(the function has its P7 text\)\.'/);
  assert.match(sqlText, /RAISE EXCEPTION 'P7 preflight failed: a stored journey is switched on without its three stages, which the P5 text does not allow\.'/);
  assert.ok(code.indexOf('LOCK TABLE') < code.indexOf('switched on without its three stages') && code.indexOf('switched on without its three stages') < code.indexOf('CREATE OR REPLACE FUNCTION'));
  // The rollback (never run by this program): the pinned file; one transaction; refuses while a journey is switched on with fewer than
  // three stages; holds the P5 text character for character.
  const back = fs.readFileSync(path.join(REPO, 'backend', 'sql', 'p7_project_journey_two_rollback.sql'), 'utf8');
  assert.ok(!back.includes('\r'));
  assert.equal(createHash('sha256').update(back).digest('hex'), '936a034a268174422cc92b9786dd90651be81299357429f2fd3af2485ae7f836');
  assert.equal(back.split('\n').filter((l) => l === 'BEGIN;').length, 1);
  assert.equal(back.split('\n').filter((l) => /^(COMMIT|ROLLBACK)\b/.test(l)).length, 1);
  assert.equal(back.split('\n').at(-2), 'COMMIT;   -- ROLLBACK; for a dry run');
  assert.equal(body(back, 'CREATE OR REPLACE FUNCTION'), p5Body);
  assert.deepEqual([uses(back, JOURNEY_TWO_FUNCTION_MD5.p7), uses(back, JOURNEY_TWO_FUNCTION_MD5.p5)], [1, 2]);
  assert.match(back, /RAISE EXCEPTION 'P7 rollback refused: % website draft\(s\) and % published project\(s\) have a Build Journey switched on with fewer than three stages\. This script never changes them\.'/);
  const backCode = back.replace(p5Body, '').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.deepEqual(backCode.match(/\b(CREATE|DROP|ALTER|GRANT|REVOKE|TRUNCATE|DELETE|UPDATE|INSERT)\b[^\n]*/g).map((l) => l.replace(/\s+/g, ' ').trim()),
    ['CREATE OR REPLACE FUNCTION braunwork_private.project_website_stamp()']);
  assert.deepEqual(backCode.match(/\bLOCK TABLE\b[^\n]*/g), ['LOCK TABLE public.project_website, public.project_published IN SHARE ROW EXCLUSIVE MODE;']);
  // The snapshot: the queries of the journey notes snapshot about the function, the other functions, the tables, the roles and the
  // stored rows, word for word (under this stage's names); its own queries count the journeys that only the new rule allows.
  const statements = (name) => fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', name), 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n')
    .split(/;\n+/).map((x) => x.trim()).filter(Boolean);
  const mine = statements('journey_two_snapshot.sql');
  const earlier = statements('journey_notes_snapshot.sql');
  const keyOf = (statement) => /^SELECT '(\w+)'/.exec(statement)?.[1] ?? null;
  assert.deepEqual(mine.map(keyOf).filter(Boolean), ['jt_function', 'jt_other_functions', 'jt_tables', 'jt_roles', 'jt_memberships', 'jt_schema_rights', 'jt_earlier', 'jt_rows', 'jt_uses',
    'jt_shapes', 'jt_leftovers', 'jt_data']);
  for (const key of ['function', 'other_functions', 'tables', 'roles', 'memberships', 'schema_rights', 'data']) {
    const theirs = earlier.find((x) => keyOf(x) === `j_${key}`);
    assert.ok(theirs, key);
    assert.equal(mine.find((x) => keyOf(x) === `jt_${key}`), theirs.replace(`SELECT 'j_${key}'`, `SELECT 'jt_${key}'`), key);
  }
  const uses_ = mine.find((x) => keyOf(x) === 'jt_uses');
  assert.equal(uses_.split("#> '{journey,shown}') = 'true'::jsonb").length - 1, 2);
  assert.equal(uses_.split(') < 3').length - 1, 2);
  assert.match(mine.find((x) => keyOf(x) === 'jt_leftovers'), /c\.relname IN \('p3_selftest', 'p4_selftest', 'p5_selftest', 'p7_selftest'\)$/);
  // The checks: one transaction that is always rolled back, roles set back, every refusal marked and numbered.
  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify_journey_two.sql'), 'utf8').replace(/\r\n/g, '\n');
  const vcode = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.ok([...v].every((ch) => ch.codePointAt(0) < 128), 'plain ASCII');
  assert.equal([...v.matchAll(/-- EXPECTED error/g)].length, 14);
  assert.deepEqual([...v.matchAll(/-- EXPECTED error (\d+):/g)].map((m) => Number(m[1])), Array.from({ length: 14 }, (_, i) => i + 1));
  assert.equal([...v.matchAll(/-- EXPECTED error (\d+): /g)].filter((m) => Number(m[1]) <= JOURNEY_TWO_VERIFY_REFUSED_SHAPES).length, JOURNEY_TWO_VERIFY_REFUSED_SHAPES);
  assert.match(v, /-- EXPECTED error 1: one stage, switched on$/m);
  assert.match(v, /-- EXPECTED error 2: a description only, switched on$/m);
  assert.equal(vcode.split('SET LOCAL ROLE ').length - 1, vcode.split('RESET ROLE;').length - 1);
  for (const line of vcode.split('\n').filter((l) => /^SELECT 'vt_\w+'/.test(l))) assert.match(line, /^SELECT 'vt_\w+', jsonb_build_object\(/, line);
  assert.ok(!/@(?!>)|\b[0-9a-f]{8}-[0-9a-f]{4}-/.test(vcode), 'no address and no fixed ID in the checks');
  // The staff member's part runs only where one exists, and holds no statement that is expected to fail.
  const staffPart = v.slice(v.indexOf('\\if :{?vt_staff}'), v.indexOf('\\endif'));
  assert.ok(staffPart.length > 0 && !staffPart.includes('-- EXPECTED error') && staffPart.includes("SELECT 'vt_staff_read'") && staffPart.includes("SELECT 'vt_staff_save'"));
});

// ---- W8, the years in review and a team event on the team's page: P40/P41 ----

const w8Sigs = Object.keys(W8_FUNCTION_MD5);
const w8Hash = (n) => ({ count: n, md5: String(n).repeat(32).slice(0, 32) });
// sql/w8_snapshot.sql before the change: W7, the Build Journey with two stages and every earlier stage, nothing of W8.
const w8Before = () => ({
  w8_fields_rule: { count: 1, validated: true, earlier: true, ...Object.fromEntries(W8_FIELD_NAMES.map((n) => [n, false])) },
  w8_two_functions: Object.fromEntries(w8Sigs.map((s) => [s, { owner: s.startsWith('public.') ? 'braunwork_website_editor' : 'postgres', acl: '{x=X/x}',
    security_definer: s.startsWith('public.'), config: '{"search_path=\\"\\""}', volatility: s.startsWith('public.') ? 'v' : 's', md5: W8_FUNCTION_MD5[s].w7 }])),
  w8_other_functions: w8Hash(89), w8_tables: w8Hash(33), w8_roles: w8Hash(34), w8_memberships: w8Hash(26),
  w8_schema_rights: { public: '{a=U/o}', braunwork_private: '{b=U/o}' },
  w8_schema_create: { braunwork_website_access_admin: false, braunwork_website_editor: false, braunwork_website_publisher: false },
  w8_published: Object.fromEntries(W2_ALL_KEYS.map((k) => [k, `h-${k}`])),
  w8_uses: { versions: 0, big: 0, about_largest_bytes: 5120, photos_largest_bytes: 30210 },
  w8_accepts_stored: { versions: 40, ok: true },
  w8_data: { ...Object.fromEntries(W8_WEBSITE_TABLES.map((t, i) => [t, { rows: 9 + i, md5: `m${i}` }])), 'public.inquiries': { rows: 4, md5: 'q' } },
});
const w8After = () => {
  const s = w8Before();
  for (const n of W8_FIELD_NAMES) s.w8_fields_rule[n] = true;
  for (const sig of w8Sigs) s.w8_two_functions[sig].md5 = W8_FUNCTION_MD5[sig].w8;
  return s;
};

test('W8 readiness: W7 there exactly, nothing of W8 yet; no stored version uses a new field or the larger limit; a second run stops here', () => {
  assert.deepEqual([...w8Sigs].sort(), ['braunwork_private.website_validate_content(text, jsonb)', 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)']);
  assert.deepEqual([...w8Sigs].sort(), Object.keys(W7_FUNCTION_MD5).sort());
  assert.equal(W8_WEBSITE_TABLES.length, 5);
  assert.deepEqual(w8Readiness(w8Before()), []);
  const bad = (change, match) => {
    const s = w8Before();
    change(s);
    const problems = w8Readiness(s);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((s) => { s.w8_fields_rule.count = 0; s.w8_fields_rule.validated = null; }, /not there or not validated/);
  bad((s) => { s.w8_fields_rule.validated = false; }, /not there or not validated/);
  bad((s) => { s.w8_fields_rule.earlier = false; }, /W7 is not applied here/);
  bad((s) => { s.w8_fields_rule.earlier = null; }, /W7 is not applied here/);
  for (const n of W8_FIELD_NAMES) {
    bad((s) => { s.w8_fields_rule[n] = true; }, new RegExp(`already lists: ${n} \\(W8 is applied`));
    bad((s) => { delete s.w8_fields_rule[n]; }, new RegExp(`already lists: ${n} \\(W8 is applied, or the rule could not be read\\)`));
  }
  bad((s) => { delete s.w8_two_functions[w8Sigs[0]]; }, /the two functions W8 replaces were not found/);
  bad((s) => { s.w8_two_functions[w8Sigs[0]].md5 = 'other'; }, /does not have its W7 text/);
  // The W6 text (W7 not applied) is not the W7 text either.
  bad((s) => { s.w8_two_functions[w8Sigs[0]].md5 = W7_FUNCTION_MD5[w8Sigs[0]].w6; }, /does not have its W7 text/);
  bad((s) => { s.w8_two_functions[w8Sigs[1]].md5 = W8_FUNCTION_MD5[w8Sigs[1]].w8; }, /already has its W8 text/);
  bad((s) => { s.w8_uses.versions = 1; }, /stored versions that use a new field or the larger limit: \{"versions":1/);
  bad((s) => { s.w8_uses.big = 2; }, /stored versions that use a new field or the larger limit: .*"big":2/);
  bad((s) => { delete s.w8_uses.versions; }, /stored versions that use a new field or the larger limit/);
  bad((s) => { delete s.w8_uses.big; }, /stored versions that use a new field or the larger limit/);
  bad((s) => { delete s.w8_uses; }, /stored versions that use a new field or the larger limit: null/);
  bad((s) => { delete s.w8_accepts_stored; }, /not every stored version passes the rules in place: null/);
  bad((s) => { s.w8_accepts_stored.ok = false; }, /not every stored version passes/);
  bad((s) => { s.w8_accepts_stored.versions = 3; }, /not every stored version passes/);
  bad((s) => { delete s.w8_published.photos; }, /not every website document is published/);
  bad((s) => { s.w8_published.blog = 'h'; }, /not every website document is published/);
  bad((s) => { s.w8_schema_create.braunwork_website_editor = true; }, /may create objects in schema public/);
  bad((s) => { s.w8_schema_create = {}; }, /may create objects in schema public/);
  for (const k of ['w8_other_functions', 'w8_tables', 'w8_roles', 'w8_memberships', 'w8_schema_rights']) bad((s) => { delete s[k]; }, new RegExp(`${k} could not be read`));
  bad((s) => { delete s.w8_data[W8_WEBSITE_TABLES[2]]; }, /the stored rows could not be read/);
  bad((s) => { delete s.w8_data; }, /the stored rows could not be read/);
  assert.deepEqual(w8Readiness(undefined), ['the W8 snapshot could not be read']);
  assert.deepEqual(w8Readiness({}), ['the W8 snapshot could not be read']);
  // The sizes of the largest stored About and Photos content are evidence, not a condition.
  const large = w8Before();
  large.w8_uses.photos_largest_bytes = 65536;
  large.w8_uses.about_largest_bytes = 16384;
  assert.deepEqual(w8Readiness(large), []);
  // After the change: the new names are listed and both functions have the W8 text, so a second run stops here.
  const again = w8Readiness(w8After());
  assert.equal(again.length, 3);
  assert.match(again[0], /^the rule about field names already lists: team_event_title, team_event_text, about_team_event, year_recaps \(W8 is applied/);
  assert.ok(again.slice(1).every((p) => / already has its W8 text$/.test(p)));
});

test('W8: whether the change is there is told by the text of the two functions; stored rows compared table by table', () => {
  assert.equal(w8Committed(w8Before()), 'no');
  assert.equal(w8Committed(w8After()), 'yes');
  const half = w8After();
  half.w8_two_functions[w8Sigs[0]].md5 = W8_FUNCTION_MD5[w8Sigs[0]].w7;
  assert.equal(w8Committed(half), 'unknown');
  const other = w8Before();
  other.w8_two_functions[w8Sigs[1]].md5 = 'other';
  assert.equal(w8Committed(other), 'unknown');
  assert.equal(w8Committed({}), 'unknown');
  assert.equal(w8Committed(undefined), 'unknown');
  assert.deepEqual(w8DataChanges(w8Before(), w8After()), []);
  const busy = w8After();
  busy.w8_data['public.inquiries'] = { rows: 5, md5: 'r' };
  assert.deepEqual(w8DataChanges(w8Before(), busy), ['public.inquiries: {"rows":4,"md5":"q"} → {"rows":5,"md5":"r"}']);
  assert.deepEqual(w8DataChanges(undefined, busy), ['the stored rows could not be read']);
});

test('judging W8 from outside: the field-name rule lists the new names, the two functions get the generated text with owner, grants and settings as before; everything else as before', () => {
  assert.deepEqual(judgeW8(w8Before(), w8After()), []);
  // Somebody working outside the website while the change ran: evidence (w8DataChanges), not a problem.
  const busy = w8After();
  busy.w8_data['public.inquiries'] = { rows: 5, md5: 'r' };
  assert.deepEqual(judgeW8(w8Before(), busy), []);
  const bad = (change, match) => {
    const a = w8Before();
    const b = w8After();
    change(b, a);
    const problems = judgeW8(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.w8_other_functions.md5 = 'x'; }, /w8_other_functions differs/);
  bad((b) => { b.w8_other_functions.count = 90; }, /w8_other_functions differs/);
  bad((b) => { b.w8_tables.md5 = 'x'; }, /w8_tables differs/);
  bad((b) => { b.w8_roles.count = 35; }, /w8_roles differs/);
  bad((b) => { b.w8_memberships.count = 27; }, /w8_memberships differs/);
  bad((b) => { b.w8_schema_rights.public = '{editor=UC/o}'; }, /w8_schema_rights differs/);
  bad((b) => { b.w8_schema_create.braunwork_website_editor = true; }, /w8_schema_create differs/);
  bad((b) => { b.w8_published.photos = 'other'; }, /w8_published differs/);
  bad((b) => { b.w8_published.about = 'other'; }, /w8_published differs/);
  bad((b) => { b.w8_uses.versions = 1; }, /w8_uses differs/);
  bad((b) => { b.w8_uses.big = 1; }, /w8_uses differs/);
  bad((b) => { b.w8_uses.photos_largest_bytes = 31000; }, /w8_uses differs/);
  bad((b) => { b.w8_accepts_stored.versions = 41; }, /w8_accepts_stored differs/);
  bad((b) => { delete b.w8_accepts_stored; }, /w8_accepts_stored differs from the state before W8 \(or could not be read\)/);
  for (const t of W8_WEBSITE_TABLES) bad((b) => { b.w8_data[t].md5 = 'changed'; }, new RegExp(`the stored rows of ${t.replace('.', '\\.')} differ`));
  bad((b) => { b.w8_data[W8_WEBSITE_TABLES[0]].rows += 1; }, /the stored rows of braunwork_private\.website_document_versions differ/);
  bad((b) => { delete b.w8_data; }, /the stored rows of .* \(or could not be read\)/);
  for (const n of W8_FIELD_NAMES) {
    bad((b) => { b.w8_fields_rule[n] = false; }, new RegExp(`does not list: ${n}`));
    bad((b) => { b.w8_fields_rule[n] = null; }, new RegExp(`does not list: ${n}`));
  }
  bad((b) => { b.w8_fields_rule.validated = false; }, /not there, not validated or lost a name afterwards/);
  bad((b) => { b.w8_fields_rule.earlier = false; }, /not there, not validated or lost a name afterwards/);
  bad((b) => { b.w8_two_functions[w8Sigs[0]].md5 = W8_FUNCTION_MD5[w8Sigs[0]].w7; }, /does not have the generated W8 text/);
  bad((b) => { b.w8_two_functions[w8Sigs[1]].md5 = 'other'; }, /does not have the generated W8 text/);
  bad((b) => { b.w8_two_functions[w8Sigs[1]].owner = 'postgres'; }, /owner, grants or settings changed/);
  bad((b) => { b.w8_two_functions[w8Sigs[1]].acl = '{=X/x}'; }, /owner, grants or settings changed/);
  bad((b) => { b.w8_two_functions[w8Sigs[1]].security_definer = false; }, /owner, grants or settings changed/);
  bad((b) => { b.w8_two_functions[w8Sigs[0]].config = ''; }, /owner, grants or settings changed/);
  bad((b) => { b.w8_two_functions[w8Sigs[0]].volatility = 'v'; }, /owner, grants or settings changed/);
  bad((b) => { delete b.w8_two_functions[w8Sigs[0]]; }, /were not found afterwards/);
  bad((b, a) => { a.w8_fields_rule.year_recaps = true; }, /before the change: .*already lists: year_recaps/);
  bad((b, a) => { a.w8_uses.versions = 1; b.w8_uses.versions = 1; }, /before the change: stored versions that use a new field or the larger limit/);
  bad((b, a) => { a.w8_uses.big = 1; b.w8_uses.big = 1; }, /before the change: stored versions that use a new field or the larger limit/);
  assert.ok(judgeW8(w8Before(), undefined).some((p) => /after the change could not be read/.test(p)));
  assert.ok(judgeW8(undefined, undefined).length >= 2);
  // Nothing happened (the state before, twice): the names are missing and both functions lack the W8 text.
  assert.ok(judgeW8(w8Before(), w8Before()).length >= 3);
});

test('judging the W8 checks: exact answers and exactly the twenty-seven expected refusals; nothing stored', () => {
  const rows = () => w8Before().w8_data;
  const good = () => ({ status: 0, values: {
    v8_read_only: { read_only: true }, v8_published: { documents: 9, ok: true }, ...Object.fromEntries(W8_VERIFY_ACCEPTED.map((k) => [k, { ok: true }])),
    v8_sizes: { between_above_earlier_limit: true, between_within_new_limit: true, full_within_new_limit: true, over_above_new_limit: true },
    v8_rights: { anon_check: false, authenticated_check: false, service_role_check: false, anon_save: false, authenticated_save: false, service_role_save: true } },
  errors: W8_VERIFY_REFUSED.map(() => W8_VERIFY_ERROR) });
  assert.equal(W8_VERIFY_ACCEPTED.length, 17);
  assert.equal(W8_VERIFY_REFUSED.length, 27);
  assert.equal(new Set([...W8_VERIFY_ACCEPTED, ...W8_VERIFY_REFUSED]).size, 44);
  assert.equal(W8_VERIFY_ERROR, 'Invalid content.');
  assert.deepEqual(judgeW8Verify(good(), rows(), rows()), []);
  // The other tables may move while the checks run (people working); the five website tables may not.
  assert.deepEqual(judgeW8Verify(good(), rows(), { ...rows(), 'public.inquiries': { rows: 5, md5: 'r' } }), []);
  const bad = (change, match, before = rows(), after = rows()) => {
    const v = good();
    change(v);
    const problems = judgeW8Verify(v, before, after);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((v) => { v.status = 3; }, /psql exit 3/);
  bad((v) => { v.values.v8_read_only.read_only = false; }, /v8_read_only/);
  bad((v) => { v.values.v8_published.documents = 8; }, /v8_published/);
  bad((v) => { delete v.values.v8_published; }, /v8_published: null/);
  for (const k of W8_VERIFY_ACCEPTED) bad((v) => { delete v.values[k]; }, new RegExp(`${k}: null, expected \\{"ok":true\\}`));
  bad((v) => { v.values.v8_twelve_years.ok = false; }, /v8_twelve_years/);
  for (const k of ['between_above_earlier_limit', 'between_within_new_limit', 'full_within_new_limit', 'over_above_new_limit']) bad((v) => { v.values.v8_sizes[k] = false; }, /v8_sizes/);
  bad((v) => { v.values.v8_rights.service_role_check = true; }, /v8_rights/);
  bad((v) => { v.values.v8_rights.authenticated_save = true; }, /v8_rights/);
  bad((v) => { v.values.v8_rights.service_role_save = false; }, /v8_rights/);
  // Faulty content that was accepted: its line appears and one refusal is missing.
  for (const k of W8_VERIFY_REFUSED) bad((v) => { v.values[k] = { ok: true }; v.errors.pop(); }, new RegExp(`${k}: faulty content was accepted`));
  bad((v) => { v.errors.pop(); }, /refusals: /);
  bad((v) => { v.errors.push('syntax error at or near "x"'); }, /refusals: /);
  bad((v) => { v.errors[4] = 'permission denied for schema braunwork_private'; }, /refusals: /);
  bad(() => {}, /braunwork_private\.website_document_versions is not as it was before the checks/, rows(), { ...rows(), 'braunwork_private.website_document_versions': { rows: 10, md5: 'y' } });
  bad(() => {}, /braunwork_private\.website_requests is not as it was before the checks/, rows(), { ...rows(), 'braunwork_private.website_requests': { rows: 12, md5: 'changed' } });
  bad(() => {}, /is not as it was before the checks: null → null/, null, null);
  assert.ok(judgeW8Verify(undefined, undefined, undefined).length >= 3);
});

test('W8 SQL files of the runner: read only; the field names, limits and questions in them are the ones of the generated script', () => {
  const read = (name) => fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', name), 'utf8').replace(/\r\n/g, '\n');
  const code = (text) => text.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  const about = W8_INPUTS.specs.about;
  const photos = W8_INPUTS.specs.photos;
  const addedAbout = about.optional.slice(W7_INPUTS.specs.about.optional.length);
  const addedPhotos = photos.optional.slice(W7_INPUTS.specs.photos.optional.length);
  assert.deepEqual([...W8_FIELD_NAMES], [...addedAbout, ...addedPhotos]);
  assert.deepEqual(addedAbout, ['team_event_title', 'team_event_text']);
  assert.deepEqual(addedPhotos, ['about_team_event', 'year_recaps']);
  assert.deepEqual(about.fields.team_event_title, ['s', 0, 80]);
  assert.deepEqual(about.fields.team_event_text, ['t', 0, 500]);
  assert.deepEqual(photos.fields.about_team_event, ['o', 0, 100, photos.fields.services[3]]);
  assert.deepEqual(photos.fields.year_recaps, ['o', 0, 12, { year: ['s', 4, 4], text: ['t', 0, 600], video: ['i'] }]);
  // Only the Photos limit changes, and no other document gets a field.
  for (const key of W8_INPUTS.pageKeys) {
    assert.equal(W8_INPUTS.specs[key].maxBytes, key === 'photos' ? W8_PHOTOS_LIMIT.after : W7_INPUTS.specs[key].maxBytes, key);
    if (key !== 'photos' && key !== 'about') assert.deepEqual(W8_INPUTS.specs[key], W7_INPUTS.specs[key], key);
  }
  assert.equal(W7_INPUTS.specs.photos.maxBytes, W8_PHOTOS_LIMIT.before);
  // The snapshot: the rule is asked for every field W3 to W7 added (all at once) and for each W8 name, once;
  // the count of versions that use a new field names exactly these fields, per document, in the content and in the three lists of field names.
  const snap = code(read('w8_snapshot.sql'));
  assert.deepEqual([...snap.matchAll(/'(\w+)', bool_and\(pg_get_constraintdef\(con\.oid\) LIKE '%''(\w+)''%'\)/g)].map((m) => [m[1], m[2]]),
    W8_FIELD_NAMES.map((n) => [n, n]));
  const earlier = /unnest\(ARRAY\[([^\]]*)\]\) AS e\(name\)/.exec(snap)[1].split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
  assert.deepEqual(earlier, W7_INPUTS.pageKeys.flatMap((key) => W7_INPUTS.specs[key].optional));
  assert.equal(earlier.length, 36);
  const namesOf = (text, name) => new RegExp(`^\\\\set ${name} 'ARRAY\\[(.*)\\]::text\\[\\]'$`, 'm').exec(text)[1].split(',').map((x) => x.trim().replaceAll("''", ''));
  assert.deepEqual(namesOf(snap, 'w8_about_names'), addedAbout);
  assert.deepEqual(namesOf(snap, 'w8_photo_names'), addedPhotos);
  const uses = /SELECT 'w8_uses'[\s\S]*?;\n/.exec(snap)[0];
  assert.equal(uses.split(':w8_about_names').length - 1, 4);
  assert.equal(uses.split(':w8_photo_names').length - 1, 4);
  assert.match(uses, /\(v\.doc_key = 'about' AND \(v\.content \?\| :w8_about_names OR v\.changed_fields && :w8_about_names\n\s+OR v\.unconfirmed_fields && :w8_about_names OR v\.confirmed_fields && :w8_about_names\)\)/);
  assert.match(uses, /OR \(v\.doc_key = 'photos' AND \(v\.content \?\| :w8_photo_names OR v\.changed_fields && :w8_photo_names\n\s+OR v\.unconfirmed_fields && :w8_photo_names OR v\.confirmed_fields && :w8_photo_names\)\)/);
  assert.ok(uses.includes(`'big', count(*) FILTER (WHERE v.doc_key = 'photos' AND octet_length(v.content::text) > ${W8_PHOTOS_LIMIT.before})`));
  // ... the very conditions of the generated rollback, which refuses on nothing else.
  const rollback = buildW8().files['backend/sql/w8_website_years_team_event_rollback.sql'];
  for (const [key, names] of [['about', addedAbout], ['photos', addedPhotos]]) {
    const list = `ARRAY[${names.map((n) => `'${n}'`).join(', ')}]::text[]`;
    assert.ok(rollback.includes(`(v.doc_key = '${key}' AND (v.content ?| ${list}\n          OR v.changed_fields && ${list}\n          OR v.unconfirmed_fields && ${list}\n          OR v.confirmed_fields && ${list}))`), key);
  }
  assert.ok(rollback.includes(`(v.doc_key = 'photos' AND pg_catalog.octet_length(v.content::text) > ${W8_PHOTOS_LIMIT.before})`));
  assert.ok(!/v_room/.test(rollback));
  assert.deepEqual([...snap.matchAll(/^SELECT '(w8_\w+)'/gm)].map((m) => m[1]), ['w8_fields_rule', 'w8_two_functions', 'w8_other_functions', 'w8_tables', 'w8_roles', 'w8_memberships',
    'w8_schema_rights', 'w8_schema_create', 'w8_published', 'w8_uses', 'w8_accepts_stored', 'w8_data']);
  assert.ok(!/@(?!>)|\b[0-9a-f]{8}-[0-9a-f]{4}-/.test(snap), 'no address and no ID in the snapshot');
  // Apart from its own keys, the snapshot asks the same questions as the W7 snapshot.
  const statements = (text) => code(text).split(';\n').filter((s) => /^\s*SELECT '(w[78])_(other_functions|tables|roles|memberships|schema_rights|schema_create|published|accepts_stored|data|two_functions)'/.test(s))
    .map((s) => s.replace(/'w[78]_/g, "'wN_").trim());
  assert.equal(statements(read('w8_snapshot.sql')).length, 10);
  assert.deepEqual(statements(read('w8_snapshot.sql')), statements(read('w7_snapshot.sql')));
  // The checks: the names per document; every list of photo spots that may be left out since before W8 with its most entries (199 in all).
  const vcode = code(read('verify_w8.sql'));
  assert.match(vcode, /^BEGIN READ ONLY;$/m);
  assert.equal(vcode.match(/^(BEGIN|ROLLBACK|COMMIT)\b.*$/gm).join(), 'BEGIN READ ONLY;,ROLLBACK;');
  assert.deepEqual(namesOf(vcode, 'v8_about_names'), addedAbout);
  assert.deepEqual(namesOf(vcode, 'v8_photo_names'), addedPhotos);
  const tuples = [.../^\\set v8_lists '\(VALUES (.*)\) AS f\(name, most_n\)'$/m.exec(vcode)[1].matchAll(/\(''(\w+)'', (\d+)\)/g)].map((m) => [m[1], Number(m[2])]);
  const spot = JSON.stringify(photos.fields.services[3]);
  const before = W7_INPUTS.specs.photos;
  const expected = before.optional.filter((n) => JSON.stringify(before.fields[n][3]) === spot).map((n) => [n, before.fields[n][2]]);
  assert.deepEqual(tuples, expected);
  assert.equal(tuples.reduce((n, [, most]) => n + most, 0), 199);
  // The rules the checks lean on: at most 100 team event pictures and 12 years; a name of up to 80 characters, a description of up
  // to 500, a year of exactly 4, a message of up to 600.
  assert.equal(vcode.split('generate_series(1, 100)').length - 1, 5);
  assert.equal(vcode.split('generate_series(1, 101)').length - 1, 1);
  assert.equal(vcode.split('generate_series(1, 12)').length - 1, 5);
  assert.equal(vcode.split('generate_series(1, 13)').length - 1, 1);
  assert.equal(vcode.split("'team_event_title', repeat('t', 80), 'team_event_text', repeat('x', 500)").length - 1, 1);
  assert.equal(vcode.split("repeat('t', 81)").length - 1, 1);
  assert.equal(vcode.split("repeat('x', 501)").length - 1, 1);
  assert.equal(vcode.split("repeat('m', 601)").length - 1, 1);
  assert.equal(vcode.split('repeat(chr(8364), 600)').length - 1, 2);
  assert.equal(vcode.split('"year": "202"').length - 1, 1);
  assert.equal(vcode.split('"year": "20255"').length - 1, 1);
  // The limits: one content between the earlier and the new one, one above the new one.
  assert.equal(vcode.split(`> ${W8_PHOTOS_LIMIT.before}`).length - 1, 1);
  assert.equal(vcode.split(`<= ${W8_PHOTOS_LIMIT.after}`).length - 1, 2);
  assert.equal(vcode.split(`> ${W8_PHOTOS_LIMIT.after}`).length - 1, 1);
  assert.equal(vcode.split(`(${W8_PHOTOS_LIMIT.before + 1} - `).length - 1, 2);
  assert.match(vcode, /EXECUTE v8_photos\('v8_event_full', jsonb_build_object\('about_team_event', :'v8_hundred'::jsonb\)\);/);
  assert.match(vcode, /EXECUTE v8_photos\('v8_refused_too_many_event_pictures', jsonb_build_object\('about_team_event', :'v8_hundred_one'::jsonb\)\);/);
  assert.match(vcode, /EXECUTE v8_photos\('v8_twelve_years', jsonb_build_object\('year_recaps', :'v8_twelve'::jsonb\)\);/);
  assert.match(vcode, /EXECUTE v8_photos\('v8_refused_thirteen_years', jsonb_build_object\('year_recaps', :'v8_thirteen'::jsonb\)\);/);
  // Its questions, in order: what must be accepted, then what must be refused; every answer is a yes or no.
  const asked = [...vcode.matchAll(/^(?:EXECUTE v8_(?:about|photos)\(|SELECT )'(v8_\w+)'/gm)].map((m) => m[1]);
  assert.deepEqual(asked, ['v8_read_only', 'v8_published', ...W8_VERIFY_ACCEPTED, 'v8_sizes', ...W8_VERIFY_REFUSED, 'v8_rights']);
  assert.equal(vcode.split('braunwork_private.website_validate_content(').length - 1, 7); // the two prepared questions, the published documents, the Reviews document; three times as a name in the rights
  assert.ok(!/\bSET (LOCAL )?ROLE\b/.test(vcode));
  // No address, and one made-up ID only (the one the earlier checks use; it belongs to no photo and no video).
  assert.ok(!/@(?!>)/.test(vcode));
  assert.deepEqual([...new Set(vcode.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}\b/g))], ['0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b']);
});
