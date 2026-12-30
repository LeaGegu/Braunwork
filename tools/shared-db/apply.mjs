// Shared database stage runner (written 2026-12-11 under the owner's
// approval of 2026-12-11: Migration A, then the last-admin fix, then W1, on
// the shared Supabase database, each after read-only checks and a dry run).
//
// Runs in a console window that only the OWNER types into:
//   node tools/shared-db/apply.mjs
// It asks for the Session pooler connection string as the Supabase
// dashboard shows it: either with [YOUR-PASSWORD] still in it, and then for
// the database password (hidden), or with the password already in it (the
// screen is cleared right after that paste). The password stays in this
// process's memory; it is handed to Docker as the environment variable
// PGPASSWORD (by name, never on a command line) and is never written to
// disk or printed.
//
// The stage ran on the shared database on 2026-12-12: Migration A was
// already there (--from=P3), the fix and W1 were applied. A further run
// needs the owner's new approval.
//
// W2 (added 2026-12-12; approved by the owner and run on the shared
// database on 2026-12-13, every phase as expected; a further run needs the
// owner's new approval and the preflight refuses it): phases P8 and P9 apply
// backend/sql/w2_website_pages.sql (the page documents of the Website
// CMS: page text, reviews and photos) the same way: dry run first, then COMMIT, then read-only and
// rolled-back checks. Start there with --from=P8 (Migration A, the fix and
// W1 are already on the shared database).
//
// Projects (added 2026-12-14; approved by the owner and run on the shared
// database the same day, every phase as expected; a further run needs the
// owner's new approval and the readiness check refuses it): phases P10 and
// P11 apply backend/sql/p1_projects.sql
// (three new tables for the internal Projects page; nothing existing is
// changed) the same way: read-only readiness check and dry run first, then
// COMMIT, then a look from outside, the existing checks (inquiries, staff,
// website) and the Projects checks, all rolled back. Start there with
// --from=P10.
//
// Project website side (added 2026-12-15; approved by the owner and run on
// the shared database the same day, every phase as expected; a further run
// needs the owner's new approval and the readiness check refuses it): phases
// P12 and P13 apply backend/sql/p2_project_website.sql (two new tables for the
// Website tab of a project and the public Portfolio, and one new trigger on
// the photo list; nothing else existing is changed) the same way: read-only
// readiness check and dry run first, then COMMIT, then a look from outside,
// the existing checks (inquiries, staff, website) and the checks of the
// website side, all rolled back. Start there with --from=P12.
//
// W3 (added 2026-12-15; approved by the owner and run on the shared
// database the same day, every phase as expected; a further run needs the
// owner's new approval and the readiness check refuses it): phases P14 and
// P15 apply
// backend/sql/w3_website_later_fields.sql (fields added to two website
// documents after W2: the Home video and the core values with two texts;
// it widens one rule and replaces the text of two functions; no stored row
// and nothing else is changed) the same way: read-only readiness check and
// dry run first, then COMMIT, then a look from outside and the existing
// checks (inquiries, staff, website), rolled back. Start there with
// --from=P14.
//
// Customers, Migration 1 (added 2026-12-16; approved by the owner and run
// on the shared database the same day, every phase as expected; a further
// run needs the owner's new approval and the readiness check refuses it): phases P16
// and P17 apply backend/sql/c1_customers.sql (four new tables for the
// admin's Customers page, one new optional column and two triggers on
// inquiries, nine functions; no existing row, column, function, policy or
// grant is changed) the same way: read-only readiness check (every earlier
// stage there, W3 exactly, nothing of Customers yet), the existing checks
// (inquiries, staff, website; rolled back, so a fault unrelated to Customers
// stops before any change) and dry run first (schema, structure and every
// stored row compared before and after), then
// a second readiness check, COMMIT, a look from outside, the existing
// checks (inquiries, staff, website) and the Customers checks, all rolled
// back. Start there with --from=P16.
// The pinned file never runs alone (added 2026-12-16 at the owner's
// request): composeCustomers() wraps it, unchanged, with a read-only check
// INSIDE its transaction (sql/customers_gate.sql, using the queries of
// sql/customers_snapshot.sql). Right before the COMMIT it compares every
// table, column, constraint, RLS and forced RLS, policy, right, function,
// EXECUTE right and trigger with the designed values, and the objects,
// roles, schemas and inquiry rows that must not change with how they were
// at BEGIN; any difference raises an error, so psql stops before the COMMIT
// and nothing is kept. The checks from outside after the COMMIT stay as a
// second layer; if one of them fails, P17 stops and writes
// P17_RECOVERY.txt. Nothing is ever undone automatically and no backend
// setting is changed (CUSTOMERS_ENABLED stays as it is: off).
//
// Activity history, A1 (added 2026-12-16; PREPARED ONLY: written and
// rehearsed on throwaway databases, NOT approved, never run on the shared
// database): phases P18 and P19 apply backend/sql/a1_activity_log.sql (one
// new table that only its own triggers write, ten functions, and ONE new
// AFTER trigger on each of six existing tables: staff_profiles,
// project_editors, projects, project_published, customers,
// customer_contacts; no existing row, column, function, policy or grant is
// changed) the same way as Customers: read-only readiness check (every
// earlier stage there, Customers exactly, nothing of A1 yet, and what A1's
// own preflight needs), the existing checks (rolled back) and a dry run
// with a check inside the transaction (composeActivity: sql/activity_gate.sql
// with the queries of sql/activity_snapshot.sql), then a second readiness
// check, COMMIT, a look from outside, the existing checks and the A1 checks
// (sql/verify_activity.sql), all rolled back. Start there with --from=P18.
// Recording starts at the COMMIT: from then on every staff, project and
// customer change writes a record, and the reviewed rollback refuses once
// one record exists. If a check after the COMMIT fails, P19 stops and writes
// P19_RECOVERY.txt; nothing is undone automatically and no backend setting
// is changed (ACTIVITY_ENABLED stays as it is: off).
//
// Inquiry email, M2 (added 2026-12-17; PREPARED ONLY: written and rehearsed
// on throwaway databases, NOT approved, never run on the shared database):
// phases P20 and P21 apply backend/sql/m2_inquiry_email.sql (five new
// tables, thirteen functions, and CHANGES to three existing tables:
// optional provider columns, new rules and unique keys on inquiry_messages,
// inquiry_attachments and Migration A's confirmation queue, whose "sent"
// rule is replaced under the same name; inquiry_attachments.
// gmail_attachment_id becomes optional; no existing row or function is
// changed) the same way as A1: read-only readiness check (every earlier
// stage there, W3, Customers and A1 exactly, nothing of M2 yet, the three
// tables in their state before M2), the existing checks (rolled back) and
// a dry run with a check inside the transaction (composeM2: sql/m2_gate.sql
// with the queries of sql/m2_snapshot.sql; the three changed tables must be
// exactly "their state at BEGIN + M2_ALTERED_DELTA"), then a second
// readiness check, COMMIT, a look from outside, the existing checks and the
// M2 checks (sql/verify_m2.sql), all rolled back. Start there with
// --from=P20. The three ALTER TABLE statements wait at most 5 s for their
// locks (the running backend uses those tables); a busy moment makes the
// file stop with nothing kept, and the run can simply be started again.
// If a check after the COMMIT fails, P21 stops and writes P21_RECOVERY.txt;
// nothing is undone automatically and no backend setting is changed
// (EMAIL_PROVIDER stays as it is: Gmail).
//
// Build Journey, P3 (added 2026-12-23; run on the shared database the same
// day, every phase as expected: the owner left the decision to Claude Code
// and pasted the connection string themselves; a further run needs the
// owner's new approval and the readiness check refuses it):
// phases P22 and P23 apply backend/sql/p3_project_journey.sql. It replaces
// the text of ONE function (the check of a project's website draft, which
// then also accepts the optional "journey" field) and nothing else: no
// table, column, row, policy, grant, role or other function. P22: readiness
// (sql/journey_snapshot.sql: the function has exactly its P2 text, owner
// and settings; no stored draft or published copy has a journey), the
// existing checks (rolled back) and a dry run (the file tests its new
// function on a temporary table inside its own transaction). P23: readiness
// again, COMMIT, a look from outside (only that function's text differs),
// the existing checks and the journey checks (sql/verify_journey.sql), all
// rolled back. Start there with --from=P22. If a check after the COMMIT
// fails, P23 stops and says so; nothing is undone automatically (the
// reviewed rollback backend/sql/p3_project_journey_rollback.sql puts the
// earlier text back and needs the owner's own approval).
//
// Build Journey switch and descriptions, P4 (added 2026-12-23; rehearsed
// on a throwaway container; approved by the owner and applied on the
// shared database that night, P24/P25): phases P24 and P25 apply
// backend/sql/p4_project_journey_notes.sql. It replaces the text of the
// SAME one function again (the journey then has seven fields: the five
// places, the switch "shown" and the four descriptions "notes") and
// nothing else: no table, column, row, policy, grant, role or other
// function. P24: readiness (sql/journey_notes_snapshot.sql: the function
// has exactly its P3 text, owner and settings; no stored draft or
// published copy has a journey, because a journey in the earlier form
// would no longer be valid), the existing checks (rolled back) and a dry
// run (the file tests its new function on a temporary table inside its own
// transaction). P25: readiness again, COMMIT, a look from outside (only
// that function's text differs), the existing checks and the journey
// checks (sql/verify_journey_notes.sql), all rolled back. Start there with
// --from=P24. If a check after the COMMIT fails, P25 stops and says so;
// nothing is undone automatically (the rollback
// backend/sql/p4_project_journey_notes_rollback.sql puts the P3 text back
// and needs the owner's own approval).
//
// W4, further pictures of services and materials (added 2026-12-24;
// approved by the owner and run on the shared database the same day, every
// phase as expected; a further run needs the owner's new approval and the
// readiness check refuses it): phases P26 and P27 apply
// backend/sql/w4_website_more_photos.sql (generated by
// tools/website-sql/build-w4.mjs). Like W3 it widens the rule about the
// field names of a stored version and replaces the text of two functions
// (the content check, which also gets the larger size limit of the Photos
// document, and website_save_draft); no table, column, row, policy, grant,
// role or other function. P26: readiness (sql/w4_snapshot.sql: W3 is there
// exactly, nothing of W4, no stored version uses a new field or is larger
// than the earlier limit, every stored version passes the rules), the
// existing checks (rolled back) and a dry run (the file tests its rules
// inside its own transaction). P27: readiness again, COMMIT, a look from
// outside (the rule lists the new names; only the text of the two functions
// differs), the existing checks (rolled back) and the rules for the further
// pictures asked directly (sql/verify_w4.sql, read only: the runner cannot
// save a website draft itself, W1's guard allows that only to the backend's
// own database login). Start there with --from=P26. If a check after the
// COMMIT fails, P27 stops and says so; nothing is undone automatically (the
// rollback backend/sql/w4_website_more_photos_rollback.sql puts the W3
// state back while no stored version uses a new field or is larger than
// the earlier limit, and needs the owner's own approval).
//
// W5, the highlights of the first screen, a video behind Process and
// further team pictures (added 2026-12-24; PREPARED ONLY: not approved, never
// run on the shared database; a run there needs the owner's approval):
// phases P28 and P29 apply backend/sql/w5_website_highlights_video_team.sql
// (generated by tools/website-sql/build-w5.mjs). Like W3 and W4 it widens
// the rule about the field names of a stored version and replaces the text
// of two functions (the content check and website_save_draft); no size
// limit, table, column, row, policy, grant, role or other function. P28:
// readiness (sql/w5_snapshot.sql: W4 is there exactly, nothing of W5, no
// stored version uses a new field, every stored version passes the rules),
// the existing checks (rolled back) and a dry run (the file tests its rules
// inside its own transaction). P29: readiness again, COMMIT, a look from
// outside (the rule lists the new names; only the text of the two functions
// differs), the existing checks (rolled back) and the rules for the new
// fields asked directly (sql/verify_w5.sql, read only). Start there with
// --from=P28. If a check after the COMMIT fails, P29 stops and says so;
// nothing is undone automatically (the rollback
// backend/sql/w5_website_highlights_video_team_rollback.sql puts the W4
// state back while no stored version uses a new field, and needs the
// owner's own approval).
//
// Project films, P5 (added 2026-12-24; PREPARED ONLY: rehearsed on a
// throwaway container, not approved, never run on the shared database; a
// run there needs the owner's approval): phases P30 and P31 apply
// backend/sql/p5_project_films.sql. It adds ONE table, public.project_videos
// (the record of each uploaded project film: its id, project, size and
// length; row-level security enabled and forced; two policies for signed-in
// people, the very rules of the photo list; signed-in people read it and add
// six columns; nothing for anon, service_role or braunwork_function_owner;
// no change or removal through the API; a link to public.projects that
// refuses to remove a project with a film), and replaces the text of the
// SAME one function as P3 and P4 once more (a project's public side may then
// name one of its films, with its stored length, in the optional "video"
// field). No existing table, column, row, policy, grant, role or other
// function changes. P30: readiness (sql/films_snapshot.sql: the function
// has exactly its P4 text, owner and settings; no film table yet; no stored
// draft or published copy has a film), the existing checks (rolled back)
// and a dry run (the file tests its new function and the new table inside
// its own transaction). P31: readiness again, COMMIT, a look from outside
// (only that function's text differs; the new table is exactly as designed
// and empty), the existing checks and the film checks
// (sql/verify_films.sql), all rolled back. Start there with --from=P30. If
// a check after the COMMIT fails, P31 stops and says so; nothing is undone
// automatically (the rollback backend/sql/p5_project_films_rollback.sql puts
// the P4 text back and removes the empty table; it refuses while any film is
// recorded or stored, and needs the owner's own approval).
//
// W6, more places for the website's own pictures and words (added
// 2026-12-25; PREPARED ONLY: rehearsed on throwaway containers, not
// approved, never run on the shared database; a run there needs the
// owner's approval): phases P32 and P33 apply
// backend/sql/w6_website_more_places.sql (generated by
// tools/website-sql/build-w6.mjs). Like W3 to W5 it widens the rule about
// the field names of a stored version and replaces the text of two
// functions (the content check and website_save_draft): a description per
// further service (Services); pictures of a material group, further
// pictures of a further service, room for 15 instead of 7 further pictures
// of a service and a size limit of 65536 instead of 32768 bytes (Photos).
// No table, column, row, policy, grant, role or other function. P32:
// readiness (sql/w6_snapshot.sql: W5 is there exactly, nothing of W6; no
// stored version uses a new field, the more room or the larger limit;
// every stored version passes the rules), the existing checks (rolled
// back) and a dry run (the file tests its rules inside its own
// transaction). P33: readiness again, COMMIT, a look from outside (the rule
// lists the new names; only the text of the two functions differs), the
// existing checks (rolled back) and the new rules asked directly
// (sql/verify_w6.sql, read only). Start there with --from=P32. If a check
// after the COMMIT fails, P33 stops and says so; nothing is undone
// automatically (the rollback backend/sql/w6_website_more_places_rollback.sql
// puts the W5 state back while no stored version uses a new field, the more
// room or the larger limit, and needs the owner's own approval).
//
// The order of the projects on the public website, P6 (added 2026-12-27;
// PREPARED ONLY: rehearsed on a throwaway container, not approved, never
// run on the shared database; a run there needs the owner's approval):
// phases P34 and P35 apply backend/sql/p6_project_order.sql. It adds ONE
// table, public.project_website_order, with exactly one row (the public
// addresses of the projects to show first, empty at the start: today's
// order), row-level security enabled and forced, three policies (active
// staff see it, the public website's own login reads it, administrators
// change it) and narrow rights (signed-in people read the row and change
// only the list; the service role reads only the list); and ONE trigger
// function, braunwork_private.project_order_stamp(), which stamps a save
// and refuses a list that is malformed or names a project that is not
// published. No existing table, row, function, policy, grant or role
// changes. P34: readiness (sql/order_snapshot.sql: nothing of P6 is there;
// every published project has an address the order can hold), the
// existing checks (rolled back) and a dry run (the file tests its new
// function inside its own transaction). P35: readiness again, COMMIT, a
// look from outside (the new table and function exactly as designed, one
// row with an empty list, nothing else changed), the existing checks and
// the order checks (sql/verify_order.sql), all rolled back. Start there
// with --from=P34. If a check after the COMMIT fails, P35 stops and says
// so; nothing is undone automatically (the rollback
// backend/sql/p6_project_order_rollback.sql removes the table and the
// function while the stored list is empty, and needs the owner's own
// approval).
//
// W7, the video reviews of the Reviews section (added 2026-12-28; PREPARED
// ONLY: rehearsed on a throwaway container, not approved, never run on the
// shared database; a run there needs the owner's approval): phases P36 and
// P37 apply backend/sql/w7_website_review_videos.sql (generated by
// tools/website-sql/build-w7.mjs). Like W3 to W6 it widens the rule about
// the field names of a stored version and replaces the text of two
// functions (the content check and website_save_draft): one more list in
// the Photos document, reviews_videos (up to six entries: an uploaded
// video, who speaks, a short line under the name, a line said in the
// video). No size limit changes and no list gets more room. No table,
// column, row, policy, grant, role or other function. P36: readiness
// (sql/w7_snapshot.sql: W6 is there exactly, nothing of W7; no stored
// version uses the new field; every stored version passes the rules), the
// existing checks (rolled back) and a dry run (the file tests its rules
// inside its own transaction). P37: readiness again, COMMIT, a look from
// outside (the rule lists the new name; only the text of the two functions
// differs), the existing checks (rolled back) and the new rules asked
// directly (sql/verify_w7.sql, read only). Start there with --from=P36. If
// a check after the COMMIT fails, P37 stops and says so; nothing is undone
// automatically (the rollback
// backend/sql/w7_website_review_videos_rollback.sql puts the W6 state back
// while no stored version uses the new field, and needs the owner's own
// approval).
//
// A Build Journey with two stages or the pair alone, P7 (added 2026-12-29;
// PREPARED ONLY: rehearsed on a throwaway container, not approved, never
// run on the shared database; a run there needs the owner's approval):
// phases P38 and P39 apply backend/sql/p7_project_journey_two.sql. It
// replaces the text of the SAME one function as P3, P4 and P5 (the check
// of a project's website draft) and nothing else: one condition changes,
// so that the switch "shown" of a journey may be on with a Before and
// After pair, or with a photo for at least two of its three stages
// (before: only with all three). No table, column, row, policy, grant,
// role or other function. P38: readiness
// (sql/journey_two_snapshot.sql: the function has exactly its P5 text,
// owner and settings; the film table, the project order and the two
// website functions with their W7 text are there; no stored journey is
// switched on with fewer than three stages; every stored draft and
// published copy has the fields the rules allow), the existing checks
// (rolled back) and a dry run (the file tests its new function on a
// temporary table inside its own transaction). P39: readiness again,
// COMMIT, a look from outside (only that function's text differs), the
// existing checks and the journey checks (sql/verify_journey_two.sql), all
// rolled back. Start there with --from=P38. If a check after the COMMIT
// fails, P39 stops and says so; nothing is undone automatically (the
// rollback backend/sql/p7_project_journey_two_rollback.sql puts the P5
// text back while no stored journey is switched on with fewer than three
// stages, and needs the owner's own approval).
//
// W8, the years in review and a team event on the team's page (added
// 2026-12-30; PREPARED ONLY: rehearsed on a throwaway container, not
// approved, never run on the shared database; a run there needs the
// owner's approval): phases P40 and P41 apply
// backend/sql/w8_website_years_team_event.sql (generated by
// tools/website-sql/build-w8.mjs). Like W3 to W7 it widens the rule about
// the field names of a stored version and replaces the text of two
// functions (the content check and website_save_draft): two more fields in
// the About document (team_event_title, team_event_text), two more lists
// in the Photos document (about_team_event, up to 100 pictures;
// year_recaps, up to 12 years, each with its message and an uploaded
// video) and a larger size limit for the Photos document (98304 bytes
// instead of 65536). No list of before gets more room. No table, column,
// row, policy, grant, role or other function. P40: readiness
// (sql/w8_snapshot.sql: W7 is there exactly, nothing of W8; no stored
// version uses a new field or the larger limit; every stored version
// passes the rules), the existing checks (rolled back) and a dry run (the
// file tests its rules inside its own transaction). P41: readiness again,
// COMMIT, a look from outside (the rule lists the new names; only the text
// of the two functions differs), the existing checks (rolled back) and the
// new rules asked directly (sql/verify_w8.sql, read only). Start there
// with --from=P40. If a check after the COMMIT fails, P41 stops and says
// so; nothing is undone automatically (the rollback
// backend/sql/w8_website_years_team_event_rollback.sql puts the W7 state
// back while no stored version uses a new field or the larger limit, and
// needs the owner's own approval).
//
// psql, pg_dump and pg_dumpall run in the pinned local image
// (docker run --rm, no published ports, --pull never). One phase at a time;
// after each phase the runner writes its results to
// tools/shared-db/.out/<run>/ (git-ignored) and WAITS until Claude Code has
// read them and created GO-<next phase> in that folder (or STOP to end).
//
// Safety: only the three reviewed, SHA-256-pinned files change anything, and
// each of them runs in one transaction with its own preflight and
// post-checks (all-or-nothing). Dry runs are exact copies with only the
// final COMMIT line changed to ROLLBACK. The read-only files run in
// BEGIN READ ONLY ... ROLLBACK; verify.sql (the functional checks) runs in
// one transaction that always ends in ROLLBACK, after every committed
// change: public inquiries after Migration A, also staff updates and the
// last-administrator rule after the fix, also the W1 read paths after W1.
// Nothing here resets, drops, truncates or deletes company data. Any
// unexpected result stops the runner before the next phase.
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { Resolver } from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { projectFields } from '../../shared/projectSpec.js';
import { websitePageKeys } from '../../shared/websiteContentSpec.js';
import { W2_FILE, W2_INPUTS, signatures as W2_SIGNATURES } from '../website-sql/build-w2.mjs';
import { W3_FILE, functionTextMd5 as w3FunctionTextMd5, laterFields as W3_LATER_FIELDS } from '../website-sql/build-w3.mjs';
import { W4_FILE, functionTextMd5 as w4FunctionTextMd5, moreFields as W4_MORE_FIELDS, raisedLimits as W4_RAISED_LIMITS } from '../website-sql/build-w4.mjs';
import { W5_FILE, addedFields as W5_ADDED_FIELDS, functionTextMd5 as w5FunctionTextMd5 } from '../website-sql/build-w5.mjs';
import {
  W6_FILE, addedFields as W6_ADDED_FIELDS, functionTextMd5 as w6FunctionTextMd5, raisedLimits as W6_RAISED_LIMITS, widenedLists as W6_WIDENED_LISTS,
} from '../website-sql/build-w6.mjs';
import { W7_FILE, addedFields as W7_ADDED_FIELDS, functionTextMd5 as w7FunctionTextMd5 } from '../website-sql/build-w7.mjs';
import { W8_FILE, addedFields as W8_ADDED_FIELDS, functionTextMd5 as w8FunctionTextMd5, raisedLimits as W8_RAISED_LIMITS } from '../website-sql/build-w8.mjs';
import { MIGRATION as W1 } from '../offline-db-session/mg2.mjs';
import { ADMIN_FIX, MIGRATION_A } from '../offline-db-session/rebuild.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..');
export const IMAGE = 'ghcr.io/supabase/postgres:17.11.0.006';
export const APP_NAME = 'braunwork-shared-runner';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// The changes, in the approved order (W2: applied on the shared database 2026-12-13, generated by
// tools/website-sql/build-w2.mjs and pinned here; a rebuilt file needs a
// new pin and a new review). commitLine/commitText: the one line a dry run
// changes to ROLLBACK.
export const CHANGES = Object.freeze({
  migration_a: Object.freeze({ file: MIGRATION_A.file, sha256: MIGRATION_A.sha256, commitLine: MIGRATION_A.commitLine, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  fix: Object.freeze({ file: ADMIN_FIX.file, sha256: ADMIN_FIX.sha256, commitLine: ADMIN_FIX.commitLine, commitText: 'COMMIT;', notices: ADMIN_FIX.notices }),
  w1: Object.freeze({ file: W1.file, sha256: W1.sha256, commitLine: W1.commitLine, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  w2: Object.freeze({ file: W2_FILE, sha256: '87b9562f876eca520e51d50cbc779a130417a3b0d9ca7a84938a7a49d6e58379', commitLine: 1338, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // Projects (written by hand; applied on the shared database 2026-12-14, final since then).
  projects: Object.freeze({ file: 'backend/sql/p1_projects.sql', sha256: 'b570d16ca98d64697caf40b71c7e41a201f87d64c2985ce8c35e6ba40bf5ea4a', commitLine: 395, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // The website side of projects (written by hand, 2026-12-15).
  projectWebsite: Object.freeze({ file: 'backend/sql/p2_project_website.sql', sha256: 'c2cb2645eda938170462fb0ee1b22155f8ec20e84a8d84a1a0acc63a23f4cfa1', commitLine: 418, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // W3: fields added to two website documents after W2 (generated by
  // tools/website-sql/build-w3.mjs, 2026-12-15, and pinned here).
  w3: Object.freeze({ file: W3_FILE, sha256: '03343fb380e1fcdfaf2eda9d27f45e3db21c66614798602ad841282d2a531432', commitLine: 804, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // Customers, Migration 1 (written by hand, 2026-12-16; the file rehearsed
  // on throwaway databases that day). PROPOSED: pending the owner's formal
  // approval; never run on the shared database. It never runs alone: the
  // runner adds its check inside the transaction (composeCustomers), whose
  // NOTICE every dry run and the apply must show.
  customers: Object.freeze({ file: 'backend/sql/c1_customers.sql', sha256: 'c969c57b28b56d33066e6e02f9b3dc3cde50c62a470e9242108f66b8c67cc2d4', commitLine: 745, commitText: 'COMMIT;   -- ROLLBACK; for a dry run',
    notices: Object.freeze(['C1 pre-commit check passed']) }),
  // Activity history, A1 (written by hand, 2026-12-16; committed in a9bdf27
  // and rehearsed on throwaway databases). PROPOSED: not approved; never
  // run on the shared database. It never runs alone either: the runner adds
  // its check inside the transaction (composeActivity).
  activity: Object.freeze({ file: 'backend/sql/a1_activity_log.sql', sha256: '4eac60d6f10840c1b6ef01fa44482e04191188cbfd6f14b7fcae31c0352012e3', commitLine: 682, commitText: 'COMMIT;   -- ROLLBACK; for a dry run',
    notices: Object.freeze(['A1 pre-commit check passed']) }),
  // Inquiry email, Migration 2 (written by hand, 2026-12-17; committed in
  // 7dcbd85 and rehearsed on throwaway databases). PROPOSED: not approved;
  // never run on the shared database. It never runs alone either: the
  // runner adds its check inside the transaction (composeM2).
  m2: Object.freeze({ file: 'backend/sql/m2_inquiry_email.sql', sha256: 'de601d17197a3b95c7ae162ce7ddd94902fa9fdc92d853ae12b25fa04d4f37b5', commitLine: 1304, commitText: 'COMMIT;   -- ROLLBACK; for a dry run',
    notices: Object.freeze(['M2 pre-commit check passed']) }),
  // The Build Journey of a project's public side, P3 (written by hand,
  // 2026-12-23, and rehearsed on throwaway databases). Applied on the
  // shared database on 2026-12-23 (P22/P23); final, never edit the file.
  journey: Object.freeze({ file: 'backend/sql/p3_project_journey.sql', sha256: '965297b4f064903ececfcdbba513ec1b786754594dcf81877c9da030b1a49fe9', commitLine: 340, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // The switch and the descriptions of the Build Journey, P4 (written by
  // hand, 2026-12-23, and rehearsed on a throwaway database). Applied on
  // the shared database on 2026-12-23 (P24/P25); final, never edit the file.
  journeyNotes: Object.freeze({ file: 'backend/sql/p4_project_journey_notes.sql', sha256: '12ef5e460ec7d2dc74e1c2528b05c487d949374634a6b48a2bb899ee3c8c7c69', commitLine: 416, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // W4: further pictures of services and materials in the Photos document
  // (generated by tools/website-sql/build-w4.mjs, 2026-12-24, pinned here
  // and rehearsed on a throwaway container). Applied on the shared
  // database on 2026-12-24 (P26/P27); final, never edit or regenerate it.
  w4: Object.freeze({ file: W4_FILE, sha256: '511dab97dca76bda01380de02ea8ffd0b2c4e006b84ad319bd1c527ce7d41f04', commitLine: 902, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // W5: the highlights of the first screen (Home), a video behind Process
  // and further team pictures (Photos) (generated by
  // tools/website-sql/build-w5.mjs, 2026-12-24, pinned here and rehearsed
  // on throwaway containers). PROPOSED: not approved; never run on the
  // shared database.
  w5: Object.freeze({ file: W5_FILE, sha256: '1defec52abcf51bd415a1312ae470d012e7d4a35030a8986fa03bdb2f722871d', commitLine: 963, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // A project's film, P5 (written by hand, 2026-12-24, and rehearsed on a
  // throwaway container). PROPOSED: not approved; never run on the shared
  // database.
  films: Object.freeze({ file: 'backend/sql/p5_project_films.sql', sha256: '4bd4250e0f9eb96bda8907959bd312e86d6cdb2009bb11f051fca061c8e338e0', commitLine: 638, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // W6: a description per further service (Services); pictures of a
  // material group, further pictures of a further service, room for 15
  // further pictures of a service and a larger size limit (Photos)
  // (generated by tools/website-sql/build-w6.mjs, 2026-12-25, pinned here
  // and rehearsed on throwaway containers). PROPOSED: not approved; never
  // run on the shared database.
  w6: Object.freeze({ file: W6_FILE, sha256: '917af934e0b35ae006331943c367ed3616968cd28ae2cb02667ccf01a65924c4', commitLine: 1040, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // The order of the projects on the public website, P6 (written by hand,
  // 2026-12-27, and rehearsed on a throwaway container). PROPOSED: not
  // approved; never run on the shared database.
  order: Object.freeze({ file: 'backend/sql/p6_project_order.sql', sha256: 'ce8f4b82ed17d0716f17ab0cb90d3a756a06fd6b43f84b995f3532b9cbca03e9', commitLine: 556, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // W7: the video reviews of the Reviews section, one more list in the
  // Photos document (generated by tools/website-sql/build-w7.mjs,
  // 2026-12-28, pinned here and rehearsed on a throwaway container).
  // PROPOSED: not approved; never run on the shared database.
  w7: Object.freeze({ file: W7_FILE, sha256: '80dfa8f2f305757934c446ca2a1582bd7905ae77eeb172881b464bd40718e3f4', commitLine: 979, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // A Build Journey with two stages or the pair alone, P7 (written by
  // hand, 2026-12-29, and rehearsed on a throwaway container). PROPOSED:
  // not approved; never run on the shared database.
  journeyTwo: Object.freeze({ file: 'backend/sql/p7_project_journey_two.sql', sha256: 'b7a42f3c0ba973952fb449245b4e014241b3b723b38539f7c93232b6b8d7032f', commitLine: 454, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
  // W8: the years in review and a team event on the team's page, two more
  // fields in the About document, two more lists and a larger size limit in
  // the Photos document (generated by tools/website-sql/build-w8.mjs,
  // 2026-12-30, pinned here and rehearsed on a throwaway container).
  // PROPOSED: not approved; never run on the shared database.
  w8: Object.freeze({ file: W8_FILE, sha256: 'cd552c3af4a5006ef6584d9b8d28a901706193aa6a10f05e8380d3ffb7c0a6d1', commitLine: 1070, commitText: 'COMMIT;   -- ROLLBACK; for a dry run' }),
});

// Activity history (A1): what the change adds, and nothing else. Expected
// values from the SQL file and, where the database words them (the rights
// lists, the structure hashes), from the throwaway rehearsals of 2026-12-16.
// Row-level security on, not forced, no policy: nobody reads or writes the
// table through the API; its writers and its one reader run as its owner.
export const ACTIVITY_TABLE_SECURITY = Object.freeze({ activity_log: Object.freeze({ owner: 'postgres', rls: true, forced: false }) });
const NO_ACCESS_A = Object.freeze({ table: [], columns: [], sequence: [] });
export const ACTIVITY_GRANTS = Object.freeze(Object.fromEntries(['anon', 'authenticated', 'braunwork_function_owner', 'service_role']
  .map((role) => [`${role} on activity_log`, NO_ACCESS_A])));
// The ten functions: the guard (the caller's rights), the actor lookup, the
// one writer, the six recorders and the read function run with their
// owner's rights; all with an empty search path; only signed-in people may
// call one of them, the read function (administrators only, checked inside).
const activityFunction = (definer, callable) => Object.freeze({ owner: 'postgres', security_definer: definer, search_path_empty: true,
  anon: false, authenticated: callable, service_role: false, braunwork_function_owner: false, public: false });
export const ACTIVITY_RECORDERS = Object.freeze({
  customer_contacts: 'activity_customer_contacts_record', customers: 'activity_customers_record', project_editors: 'activity_project_editors_record',
  project_published: 'activity_project_published_record', projects: 'activity_projects_record', staff_profiles: 'activity_staff_record',
});
export const ACTIVITY_FUNCTIONS = Object.freeze({
  'braunwork_private.activity_actor()': activityFunction(true, false),
  'braunwork_private.activity_add(text, text, text, text, jsonb)': activityFunction(true, false),
  'braunwork_private.activity_log_guard()': activityFunction(false, false),
  ...Object.fromEntries(Object.values(ACTIVITY_RECORDERS).map((f) => [`braunwork_private.${f}()`, activityFunction(true, false)])),
  'public.activity_list(text, integer, integer)': activityFunction(true, true),
});
// Every activity_* trigger: the two guards on the new table and one recorder per existing table.
export const ACTIVITY_TRIGGERS = Object.freeze(['activity_log:activity_log_guard_rows:O', 'activity_log:activity_log_guard_truncate:O',
  ...Object.entries(ACTIVITY_RECORDERS).map(([table, f]) => `${table}:${f}:O`)].sort());
// The rules of the new table (three of them keep customer and project names out, Option B).
export const ACTIVITY_CHECKS = Object.freeze(['activity_log_action_check', 'activity_log_actor_name_check', 'activity_log_changes_check',
  'activity_log_customer_changes_check', 'activity_log_label_names_check', 'activity_log_project_name_check', 'activity_log_target_check',
  'activity_log_target_id_check', 'activity_log_target_label_check'].map((c) => `${c}:true`));
// The built structure of the table (columns, defaults, rules, indexes,
// triggers), the text of the ten functions and the definitions of the eight
// triggers, as hashes from the rehearsal of 2026-12-16 (read with
// search_path = pg_catalog, like the Customers hashes).
export const ACTIVITY_STRUCTURE = Object.freeze({ table: '5244ea9c3f428aa3949698379078fa61', functions: 'dee7a008001046146e709d39a3d93287',
  triggers: '8125d89f3073d8dfb310e04351244dd9' });
// The exact rights lists, for EVERY role (the database's own wording, from
// the rehearsal): the owner only, plus signed-in people on the read function.
export const ACTIVITY_ACL = Object.freeze({
  tables: Object.freeze({ activity_log: '{postgres=arwdDxtm/postgres}', activity_log_id_seq: '{postgres=rwU/postgres}' }),
  columns: Object.freeze({}),
  functions: Object.freeze(Object.fromEntries(Object.entries(ACTIVITY_FUNCTIONS).map(([sig, f]) => [sig,
    f.authenticated ? '{postgres=X/postgres,authenticated=X/postgres}' : '{postgres=X/postgres}']))),
});

// Everything the change must ADD, exactly (the history still empty): the
// same expected values for the check inside the transaction and for the
// look from outside after the COMMIT (there, the number of records is
// evidence only: recording starts at the COMMIT).
export function activityExpected() {
  return JSON.parse(JSON.stringify({
    a_tables: ACTIVITY_TABLE_SECURITY,
    a_rows: { activity_log: 0 },
    a_policies: [],
    a_grants: ACTIVITY_GRANTS,
    a_public_grants: { count: 0 },
    a_functions: ACTIVITY_FUNCTIONS,
    a_triggers: ACTIVITY_TRIGGERS,
    a_checks: ACTIVITY_CHECKS,
    a_realtime: [],
    a_structure: ACTIVITY_STRUCTURE,
    a_acl: ACTIVITY_ACL,
  }));
}
// The check inside the transaction (sql/activity_gate.sql): which values
// must be exactly as designed, which must be the same as at the start of
// the transaction, and the six tables whose trigger lists must be the ones
// before plus exactly their recorder (a_table_triggers).
export const ACTIVITY_GATE_EXACT = Object.freeze(['a_tables', 'a_rows', 'a_policies', 'a_grants', 'a_public_grants', 'a_functions', 'a_triggers',
  'a_checks', 'a_realtime', 'a_structure', 'a_acl']);
export const ACTIVITY_GATE_UNCHANGED = Object.freeze(['a_order', 'a_prereqs', 'a_other_tables', 'a_other_functions', 'a_other_relations', 'a_roles', 'a_schemas']);
export const ACTIVITY_GATE_NOTICE = CHANGES.activity.notices[0];
export const ACTIVITY_GATE_ERROR = 'A1 pre-commit check failed:';

// Inquiry email (M2): what the change adds and changes, and nothing else.
// Expected values from the SQL file and, where the database words them
// (rights lists, rule texts, structure hashes), from the throwaway
// rehearsal of 2026-12-17 (sql/m2_snapshot.sql before and after the file).
export const M2_NEW_TABLES = Object.freeze(['braunwork_private.inquiry_notices', 'braunwork_private.inquiry_reply_codes',
  'public.email_delivery_events', 'public.email_reply_attempts', 'public.inbound_emails']);
export const M2_ALTERED_TABLES = Object.freeze(['braunwork_private.inquiry_confirmation_emails', 'public.inquiry_attachments', 'public.inquiry_messages']);
// Row-level security on and forced on all five; owned by the role running the file.
export const M2_TABLE_SECURITY = Object.freeze(Object.fromEntries(M2_NEW_TABLES.map((t) => [t, Object.freeze({ owner: 'postgres', rls: true, forced: true })])));
// Two read policies, both for signed-in people only (checked inside: administrators; inquiry managers).
export const M2_POLICIES = Object.freeze(['public.email_delivery_events:Inquiry managers can view delivery events:r:authenticated',
  'public.inbound_emails:Administrators can view received emails:r:authenticated']);
const M2_INBOUND_COLUMNS = Object.freeze(['attachments', 'code_known', 'created_at', 'decided_at', 'decided_by', 'dkim', 'dmarc', 'hold_reason',
  'html_body', 'id', 'inquiry_id', 'message_id', 'provider', 'provider_email_id', 'received_at', 'references_header', 'rfc_message_id',
  'sender_email', 'spf', 'status', 'subject', 'text_body']);
const M2_EVENT_COLUMNS = Object.freeze(['event_id', 'event_type', 'occurred_at', 'provider', 'provider_message_id', 'recorded_at']);
// No right for anyone, except reading (SELECT) the received emails and the
// delivery events for signed-in people (the policies decide which rows).
export const M2_GRANTS = Object.freeze(Object.fromEntries(['anon', 'authenticated', 'braunwork_function_owner', 'service_role'].flatMap((role) =>
  M2_NEW_TABLES.map((t) => {
    const read = role === 'authenticated' && (t === 'public.inbound_emails' || t === 'public.email_delivery_events');
    return [`${role} on ${t}`, Object.freeze({ table: read ? ['SELECT'] : [], columns: read ? (t === 'public.inbound_emails' ? M2_INBOUND_COLUMNS : M2_EVENT_COLUMNS) : [] })];
  }))));
// The thirteen functions: all with their owner's rights and an empty
// search path; eleven for the backend's service key only, two for
// signed-in staff (checked inside); the two confirmation functions belong
// to braunwork_function_owner (like Migration A's), the rest to postgres.
export const M2_SERVICE_FUNCTIONS = Object.freeze(['public.add_inbound_attachment(uuid, text, text, text, bigint, text)',
  'public.claim_inquiry_confirmations_resend(integer, integer, text)', 'public.claim_inquiry_notices(integer, integer)',
  'public.complete_email_reply(uuid, uuid, text, timestamp with time zone)', 'public.complete_inquiry_confirmation_resend(uuid, uuid, text, text, text)',
  'public.complete_inquiry_notice(uuid, uuid, text, text, text)', 'public.purge_rejected_inbound_emails(integer)',
  'public.record_email_delivery_event(text, text, text, timestamp with time zone)',
  'public.record_inbound_email(text, timestamp with time zone, text, text, text, text, text, text, text, text, text, text, jsonb)',
  'public.register_inquiry_reply_code(uuid, text)', 'public.set_email_reply_outcome(uuid, uuid, text)']);
export const M2_STAFF_FUNCTIONS = Object.freeze(['public.decide_held_inbound_email(uuid, text, uuid)',
  'public.reserve_email_reply(uuid, uuid, uuid, text, text, text, text, text, text, text)']);
const M2_OWNED_BY_FUNCTION_OWNER = Object.freeze(['public.claim_inquiry_confirmations_resend(integer, integer, text)',
  'public.complete_inquiry_confirmation_resend(uuid, uuid, text, text, text)']);
export const M2_FUNCTIONS = Object.freeze(Object.fromEntries([...M2_SERVICE_FUNCTIONS, ...M2_STAFF_FUNCTIONS].map((sig) => {
  const fo = M2_OWNED_BY_FUNCTION_OWNER.includes(sig);
  const staff = M2_STAFF_FUNCTIONS.includes(sig);
  return [sig, Object.freeze({ owner: fo ? 'braunwork_function_owner' : 'postgres', security_definer: true, search_path_empty: true,
    anon: false, authenticated: staff, service_role: !staff, braunwork_function_owner: fo, public: false })];
})));
// The rules (CHECK constraints) of the five tables, all validated.
export const M2_CHECKS = Object.freeze([
  ...['event_id_check', 'event_type_check', 'provider_check', 'provider_message_id_check'].map((c) => `email_delivery_events:email_delivery_events_${c}`),
  ...['body_check', 'email_check', 'headers_check', 'payload_hash_check', 'provider_message_id_check', 'sent_state_check', 'status_check', 'subject_check',
    'uncertain_check'].map((c) => `email_reply_attempts:email_reply_attempts_${c}`),
  ...['attachments_check', 'code_check', 'dkim_check', 'dmarc_check', 'hold_reason_check', 'html_body_check', 'provider_check', 'provider_email_id_check',
    'references_header_check', 'rfc_message_id_check', 'sender_email_check', 'spf_check', 'state_check', 'status_check', 'subject_check',
    'text_body_check'].map((c) => `inbound_emails:inbound_emails_${c}`),
  ...['claim_action_check', 'last_error_code_check', 'lease_state', 'provider_message_id_check', 'send_attempts_check', 'sent_state', 'status_check',
    'uncertain_state'].map((c) => `inquiry_notices:inquiry_notices_${c}`),
  'inquiry_reply_codes:inquiry_reply_codes_code_hash_check',
].map((c) => `${c}:true`));
// The built structure of the five tables and the text of the thirteen
// functions, as hashes from the rehearsal of 2026-12-17.
export const M2_STRUCTURE = Object.freeze({ tables: 'ef65f051a3859a930cdc9b776f89a319', functions: '1e014f8cb8877c9fa72e3acfd079ee37' });
// The exact rights lists (the database's own wording, from the rehearsal).
export const M2_ACL = Object.freeze({
  tables: Object.freeze(Object.fromEntries(M2_NEW_TABLES.map((t) => [t,
    t === 'public.inbound_emails' || t === 'public.email_delivery_events' ? '{postgres=arwdDxtm/postgres,authenticated=r/postgres}' : '{postgres=arwdDxtm/postgres}']))),
  columns: Object.freeze({}),
  functions: Object.freeze(Object.fromEntries(Object.entries(M2_FUNCTIONS).map(([sig, f]) => {
    const o = f.owner;
    return [sig.replace(/^public\./, ''), `{${o}=X/${o},${f.authenticated ? 'authenticated' : 'service_role'}=X/${o}}`];
  }))),
});
// The three CHANGED tables: exactly these changes to their state before
// (m_altered in sql/m2_snapshot.sql; the check is "before || delta").
// Columns: name -> "type|not null|default|comment md5" (gmail_attachment_id
// becomes optional; the comment on inquiry_messages.provider is the file's).
// constraints_drop: rules that must exist before and are removed; then the
// constraints listed are added (one of them replaces a dropped one under
// the same name). Rule texts as the database words them.
export const M2_ALTERED_DELTA = Object.freeze({
  'public.inquiry_messages': Object.freeze({
    columns: Object.freeze({ provider: 'text|false||124d898e4d4d730121be270ea1021628', provider_message_id: 'text|false||', rfc_message_id: 'text|false||', references_header: 'text|false||' }),
    constraints_drop: Object.freeze([]),
    constraints: Object.freeze({
      inquiry_messages_provider_check: "CHECK ((((provider IS NULL) AND (provider_message_id IS NULL)) OR ((provider = 'resend'::text) AND (provider_message_id ~ '^[A-Za-z0-9_-]{1,255}$'::text))))|true",
      inquiry_messages_rfc_headers_check: "CHECK ((((rfc_message_id IS NULL) OR (((char_length(rfc_message_id) >= 3) AND (char_length(rfc_message_id) <= 998)) AND (rfc_message_id ~ '^<[^<>[:space:][:cntrl:]]+>$'::text))) AND ((references_header IS NULL) OR ((char_length(references_header) <= 4096) AND (references_header !~ '[[:cntrl:]]'::text)))))|true",
      inquiry_messages_provider_message_key: 'UNIQUE (provider, provider_message_id)|true',
    }),
    indexes: Object.freeze({ inquiry_messages_provider_message_key: 'CREATE UNIQUE INDEX inquiry_messages_provider_message_key ON public.inquiry_messages USING btree (provider, provider_message_id)' }),
  }),
  'public.inquiry_attachments': Object.freeze({
    columns: Object.freeze({ gmail_attachment_id: 'text|false||', provider_attachment_id: 'text|false||' }),
    constraints_drop: Object.freeze([]),
    constraints: Object.freeze({
      inquiry_attachments_source_check: "CHECK (((num_nonnulls(gmail_attachment_id, provider_attachment_id) = 1) AND ((provider_attachment_id IS NULL) OR (provider_attachment_id ~ '^[A-Za-z0-9_-]{1,255}$'::text))))|true",
      inquiry_attachments_message_provider_attachment_key: 'UNIQUE (message_id, provider_attachment_id)|true',
    }),
    indexes: Object.freeze({ inquiry_attachments_message_provider_attachment_key: 'CREATE UNIQUE INDEX inquiry_attachments_message_provider_attachment_key ON public.inquiry_attachments USING btree (message_id, provider_attachment_id)' }),
  }),
  'braunwork_private.inquiry_confirmation_emails': Object.freeze({
    columns: Object.freeze({ provider: 'text|false||', provider_message_id: 'text|false||' }),
    constraints_drop: Object.freeze(['inquiry_confirmation_sent_state']),
    constraints: Object.freeze({
      inquiry_confirmation_sent_state: "CHECK ((((status = 'sent'::text) AND (sent_at IS NOT NULL) AND (((provider IS NULL) AND (gmail_message_id IS NOT NULL) AND (gmail_thread_id IS NOT NULL) AND (provider_message_id IS NULL)) OR ((provider = 'resend'::text) AND (provider_message_id IS NOT NULL) AND (gmail_message_id IS NULL) AND (gmail_thread_id IS NULL)))) OR ((status <> 'sent'::text) AND (gmail_message_id IS NULL) AND (gmail_thread_id IS NULL) AND (provider_message_id IS NULL) AND (sent_at IS NULL))))|true",
      inquiry_confirmation_emails_provider_check: "CHECK (((provider IS NULL) OR (provider = 'resend'::text)))|true",
      inquiry_confirmation_emails_provider_message_id_check: "CHECK ((provider_message_id ~ '^[A-Za-z0-9_-]{1,255}$'::text))|true",
      inquiry_confirmation_emails_provider_message_id_key: 'UNIQUE (provider_message_id)|true',
    }),
    indexes: Object.freeze({ inquiry_confirmation_emails_provider_message_id_key: 'CREATE UNIQUE INDEX inquiry_confirmation_emails_provider_message_id_key ON braunwork_private.inquiry_confirmation_emails USING btree (provider_message_id)' }),
  }),
});
// The new columns of the three tables (left out of the stored-row hashes).
export const M2_NEW_COLUMNS = Object.freeze(['provider', 'provider_message_id', 'rfc_message_id', 'references_header', 'provider_attachment_id']);

// Everything the change must ADD, exactly (the new tables still empty, no
// existing row with a value in a new column): the same expected values for
// the check inside the transaction and for the look from outside after the
// COMMIT (there, the row counts of the new tables are evidence only).
export function m2Expected() {
  return JSON.parse(JSON.stringify({
    m_tables: M2_TABLE_SECURITY,
    m_rows: Object.fromEntries(M2_NEW_TABLES.map((t) => [t, 0])),
    m_policies: M2_POLICIES,
    m_grants: M2_GRANTS,
    m_public_grants: { count: 0 },
    m_functions: M2_FUNCTIONS,
    m_triggers: [],
    m_checks: M2_CHECKS,
    m_realtime: [],
    m_structure: M2_STRUCTURE,
    m_acl: M2_ACL,
    m_new_values: Object.fromEntries(M2_ALTERED_TABLES.map((t) => [t, 0])),
    m_altered_delta: M2_ALTERED_DELTA,
  }));
}
// The check inside the transaction (sql/m2_gate.sql): which values must be
// exactly as designed, which must be the same as at the start of the
// transaction; m_altered is compared as "before || M2_ALTERED_DELTA".
export const M2_GATE_EXACT = Object.freeze(['m_tables', 'm_rows', 'm_policies', 'm_grants', 'm_public_grants', 'm_functions', 'm_triggers',
  'm_checks', 'm_realtime', 'm_structure', 'm_acl', 'm_new_values']);
export const M2_GATE_UNCHANGED = Object.freeze(['m_order', 'm_prereqs', 'm_other_tables', 'm_other_functions', 'm_other_relations', 'm_roles', 'm_schemas']);
export const M2_GATE_NOTICE = CHANGES.m2.notices[0];
export const M2_GATE_ERROR = 'M2 pre-commit check failed:';
// The m_altered state after the change, computed from the state before (the
// same rule the check inside the transaction applies). null if unreadable.
export function m2AlteredAfter(before, delta = M2_ALTERED_DELTA) {
  if (!isRecord(before)) return null;
  const out = {};
  for (const [table, d] of Object.entries(delta)) {
    const b = before[table];
    if (!isRecord(b) || !isRecord(b.columns) || !isRecord(b.constraints) || !isRecord(b.indexes)) return null;
    const constraints = { ...b.constraints };
    for (const name of d.constraints_drop) {
      if (!(name in constraints)) return null;
      delete constraints[name];
    }
    out[table] = { columns: { ...b.columns, ...d.columns }, constraints: { ...constraints, ...d.constraints }, indexes: { ...b.indexes, ...d.indexes }, kept: b.kept };
  }
  return Object.keys(before).length === Object.keys(delta).length ? out : null;
}

// Customers: what the change adds, and nothing else. Expected values from
// the SQL file and, where the database words them (the column's rights,
// the structure hashes), from the throwaway rehearsals of 2026-12-16.
export const CUSTOMER_TABLES = Object.freeze(['customer_activity', 'customer_contacts', 'customers', 'project_customer_links']);
// The history is enabled but not forced: its two writers run as its owner.
export const CUSTOMER_TABLE_SECURITY = Object.freeze(Object.fromEntries(CUSTOMER_TABLES.map((t) => [t,
  Object.freeze({ owner: 'postgres', rls: true, forced: t !== 'customer_activity' })])));
// [table, policy name, action (r read, a add, w change, d delete)]; all for the role authenticated only.
export const CUSTOMER_POLICIES = Object.freeze([
  ['customer_activity', 'Customer managers can view customer history', 'r'],
  ['customer_contacts', 'Customer managers can add contacts', 'a'],
  ['customer_contacts', 'Customer managers can remove contacts', 'd'],
  ['customer_contacts', 'Customer managers can update contacts', 'w'],
  ['customer_contacts', 'Customer managers can view contacts', 'r'],
  ['customers', 'Customer managers can create customers', 'a'],
  ['customers', 'Customer managers can update customers', 'w'],
  ['customers', 'Customer managers can view customers', 'r'],
  ['project_customer_links', 'Customer and project managers can add project links', 'a'],
  ['project_customer_links', 'Customer and project managers can change project links', 'w'],
  ['project_customer_links', 'Customer and project managers can remove project links', 'd'],
  ['project_customer_links', 'Customer managers can view project links', 'r'],
].map(Object.freeze));
const CUSTOMER_COLUMNS = Object.freeze({
  customers: ['archived', 'archived_at', 'company', 'created_at', 'created_by', 'id', 'location', 'name', 'notes', 'updated_at', 'updated_by'],
  customer_contacts: ['created_at', 'created_by', 'customer_id', 'id', 'kind', 'label', 'normalized', 'updated_at', 'value'],
  project_customer_links: ['created_at', 'created_by', 'customer_id', 'project_id', 'source_inquiry_id', 'updated_at', 'updated_by'],
  customer_activity: ['action', 'actor_name', 'actor_user_id', 'created_at', 'customer_id', 'id', 'inquiry_id', 'project_id'],
});
const NO_ACCESS_C = Object.freeze({ table: [], select_columns: [], insert_columns: [], update_columns: [] });
// What each API role may do with the four tables: signed-in people read
// every column (row-level security decides which rows) and fill in or
// change only the listed columns; nobody writes the history; anon, the
// service key and the public-inquiry role get nothing at all.
export const CUSTOMER_GRANTS = Object.freeze({
  ...Object.fromEntries(['anon', 'service_role', 'braunwork_function_owner'].flatMap((role) => CUSTOMER_TABLES.map((table) => [`${role} on ${table}`, NO_ACCESS_C]))),
  'authenticated on customers': { table: ['SELECT'], select_columns: CUSTOMER_COLUMNS.customers, insert_columns: ['company', 'location', 'name', 'notes'],
    update_columns: ['archived', 'company', 'location', 'name', 'notes'] },
  'authenticated on customer_contacts': { table: ['DELETE', 'SELECT'], select_columns: CUSTOMER_COLUMNS.customer_contacts, insert_columns: ['customer_id', 'kind', 'label', 'value'],
    update_columns: ['label', 'value'] },
  'authenticated on project_customer_links': { table: ['DELETE', 'SELECT'], select_columns: CUSTOMER_COLUMNS.project_customer_links,
    insert_columns: ['customer_id', 'project_id', 'source_inquiry_id'], update_columns: ['customer_id', 'source_inquiry_id'] },
  'authenticated on customer_activity': { table: ['SELECT'], select_columns: CUSTOMER_COLUMNS.customer_activity, insert_columns: [], update_columns: [] },
});
// The nine functions: seven trigger functions in the private schema (only
// the two history writers run with their owner's rights) and the two
// "several steps in one go" functions, callable by signed-in people only.
const customerFunction = (definer, callable) => Object.freeze({ owner: 'postgres', security_definer: definer, search_path_empty: true,
  anon: false, authenticated: callable, service_role: false, braunwork_function_owner: false, public: false });
export const CUSTOMER_FUNCTIONS = Object.freeze({
  'braunwork_private.customers_contact_limit()': customerFunction(false, false),
  'braunwork_private.customers_contact_stamp()': customerFunction(false, false),
  'braunwork_private.customers_inquiry_link_guard()': customerFunction(false, false),
  'braunwork_private.customers_log_inquiry_link()': customerFunction(true, false),
  'braunwork_private.customers_log_project_link()': customerFunction(true, false),
  'braunwork_private.customers_project_link_guard()': customerFunction(false, false),
  'braunwork_private.customers_stamp()': customerFunction(false, false),
  'public.customers_create(text, text, text, text, jsonb, uuid)': customerFunction(false, true),
  'public.customers_create_project_from_inquiry(uuid, text, text, text, text, boolean)': customerFunction(false, true),
});
export const CUSTOMER_INQUIRY_TRIGGERS = Object.freeze(['inquiries_customer_link_guard:O', 'inquiries_customer_link_log:O']);
export const CUSTOMER_TRIGGERS = Object.freeze(['customer_contacts:customer_contacts_limit:O', 'customer_contacts:customer_contacts_stamp:O', 'customers:customers_stamp:O',
  ...CUSTOMER_INQUIRY_TRIGGERS.map((t) => `inquiries:${t}`), 'project_customer_links:project_customer_links_guard:O', 'project_customer_links:project_customer_links_log:O']);
// The new column on inquiries, and who may read, fill in or change it.
// Signed-in people may read it (the inquiry's own policy decides which
// rows) and set or clear it; nobody fills it in when an inquiry is made;
// anon, the service key and the public-inquiry role have no right on it.
export const CUSTOMER_INQUIRY_COLUMN = Object.freeze({ exists: true, type: 'uuid', not_null: false, has_default: false,
  references: 'FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE RESTRICT' });
const noColumnRight = Object.freeze({ select: false, insert: false, update: false, references: false });
export const CUSTOMER_INQUIRY_COLUMN_RIGHTS = Object.freeze({
  anon: noColumnRight, service_role: noColumnRight, braunwork_function_owner: noColumnRight,
  authenticated: Object.freeze({ select: true, insert: false, update: true, references: false }),
});
// The built structure (columns, defaults, constraints, indexes, policy
// texts, triggers) of the four tables, the text of the nine functions and
// what the change adds to inquiries, as hashes from the rehearsal.
// (Read with search_path = pg_catalog, so every table is named with its
// schema and the hashes do not depend on the session's settings.)
export const CUSTOMER_STRUCTURE = Object.freeze({ tables: '8398923f48266e263d5207e92f259580', functions: 'becbf5aece96c2522631ccf3992de7f1',
  inquiry_additions: '6a185c642d65c4d36a28506af0d337e2' });
// The exact rights lists of what the change adds, for EVERY role (the
// database's own wording, from the rehearsal of 2026-12-16; the shared
// database has the same default rights, compared line by line in its
// structure export of 2026-12-15). Besides the owner, only signed-in people.
const ACL_R = '{postgres=arwdDxtm/postgres,authenticated=r/postgres}';
const ACL_RD = '{postgres=arwdDxtm/postgres,authenticated=rd/postgres}';
export const CUSTOMER_ACL = Object.freeze({
  tables: Object.freeze({ customers: ACL_R, customer_activity: ACL_R, customer_contacts: ACL_RD, project_customer_links: ACL_RD }),
  columns: Object.freeze({
    'customers.name': '{authenticated=aw/postgres}', 'customers.notes': '{authenticated=aw/postgres}', 'customers.company': '{authenticated=aw/postgres}',
    'customers.archived': '{authenticated=w/postgres}', 'customers.location': '{authenticated=aw/postgres}', 'inquiries.customer_id': '{authenticated=w/postgres}',
    'customer_contacts.kind': '{authenticated=a/postgres}', 'customer_contacts.label': '{authenticated=aw/postgres}', 'customer_contacts.value': '{authenticated=aw/postgres}',
    'customer_contacts.customer_id': '{authenticated=a/postgres}', 'project_customer_links.project_id': '{authenticated=a/postgres}',
    'project_customer_links.customer_id': '{authenticated=aw/postgres}', 'project_customer_links.source_inquiry_id': '{authenticated=aw/postgres}',
  }),
  functions: Object.freeze(Object.fromEntries(Object.entries(CUSTOMER_FUNCTIONS).map(([sig, f]) => [sig,
    f.authenticated ? '{postgres=X/postgres,authenticated=X/postgres}' : '{postgres=X/postgres}']))),
});

// Everything the change must ADD, exactly: the same expected values for the
// check inside the transaction (before the COMMIT) and for the look from
// outside after it.
export function customersExpected() {
  return JSON.parse(JSON.stringify({
    c_tables: CUSTOMER_TABLE_SECURITY,
    c_rows: { customers: 0, linked_inquiries: 0, customer_activity: 0, customer_contacts: 0, project_customer_links: 0 },
    c_inquiry_column: CUSTOMER_INQUIRY_COLUMN,
    c_inquiry_column_rights: CUSTOMER_INQUIRY_COLUMN_RIGHTS,
    c_policies: CUSTOMER_POLICIES.map(([table, name, cmd]) => ({ table, name, cmd, permissive: true, roles: ['authenticated'] })),
    c_grants: CUSTOMER_GRANTS,
    c_public_grants: { count: 0 },
    c_functions: CUSTOMER_FUNCTIONS,
    c_triggers: CUSTOMER_TRIGGERS,
    c_realtime: [],
    c_structure: CUSTOMER_STRUCTURE,
    c_acl: CUSTOMER_ACL,
  }));
}
// The check inside the transaction (sql/customers_gate.sql): which values
// must be exactly as designed, and which must be the same as at the start of
// the transaction (plus c_inquiry_triggers: the ones before and the two new).
export const CUSTOMER_GATE_EXACT = Object.freeze(['c_tables', 'c_rows', 'c_inquiry_column', 'c_inquiry_column_rights', 'c_policies', 'c_grants',
  'c_public_grants', 'c_functions', 'c_triggers', 'c_realtime', 'c_structure', 'c_acl']);
export const CUSTOMER_GATE_UNCHANGED = Object.freeze(['c_order', 'c_prereqs', 'c_inquiries', 'c_inquiry_rows', 'c_other_tables', 'c_other_functions',
  'c_elsewhere', 'c_roles', 'c_schemas']);
export const CUSTOMER_GATE_NOTICE = CHANGES.customers.notices[0];
export const CUSTOMER_GATE_ERROR = 'C1 pre-commit check failed:';

// W3: the two functions whose text it replaces, with the hash of their
// text before and after (from the generator), the field names it adds, and
// how many lines of the schema export it removes and adds (the rule about
// field names and the two functions; from the rehearsal of 2026-12-15).
export const W3_FUNCTION_MD5 = Object.freeze(w3FunctionTextMd5());
export const W3_FIELD_NAMES = Object.freeze(Object.values(W3_LATER_FIELDS).flat());
export const W3_SCHEMA_DIFF = Object.freeze({ removed: 11, added: 19 });

// Projects: what the change adds, and nothing else.
export const PROJECT_TABLES = Object.freeze(['project_editors', 'project_photos', 'projects']);
export const PROJECT_FUNCTIONS = Object.freeze(['projects_editor_stamp', 'projects_photo_limit', 'projects_photo_stamp', 'projects_stamp']);
export const PROJECT_TRIGGERS = Object.freeze(['project_editors:project_editors_stamp:O', 'project_photos:project_photos_limit:O',
  'project_photos:project_photos_stamp:O', 'projects:projects_stamp:O']);
// [table, policy name, action (r read, a add, w change, d delete)]; all for the role authenticated only.
export const PROJECT_POLICIES = Object.freeze([
  ['project_editors', 'Administrators can give project access', 'a'],
  ['project_editors', 'Administrators can remove project access', 'd'],
  ['project_editors', 'Own project access or administrators', 'r'],
  ['project_photos', 'Active staff can view project photos', 'r'],
  ['project_photos', 'Project managers can add project photos', 'a'],
  ['project_photos', 'Project managers can remove project photos', 'd'],
  ['projects', 'Active staff can view projects', 'r'],
  ['projects', 'Project managers can create projects', 'a'],
  ['projects', 'Project managers can update projects', 'w'],
].map(Object.freeze));
const NOTHING = Object.freeze({ table: [], insert_columns: [], update_columns: [], select_any_column: false });
// What each API role may do with each table (signed-in people: read; fill
// in or change only the listed columns; remove photos and access rows).
export const PROJECT_GRANTS = Object.freeze({
  ...Object.fromEntries(['anon', 'service_role', 'braunwork_function_owner'].flatMap((role) => PROJECT_TABLES.map((table) => [`${role} on ${table}`, NOTHING]))),
  'authenticated on projects': { table: ['SELECT'], insert_columns: [...projectFields].sort(), update_columns: [...projectFields].sort(), select_any_column: true },
  'authenticated on project_photos': { table: ['DELETE', 'SELECT'], insert_columns: ['bytes', 'height', 'id', 'project_id', 'width'], update_columns: [], select_any_column: true },
  'authenticated on project_editors': { table: ['DELETE', 'SELECT'], insert_columns: ['staff_id'], update_columns: [], select_any_column: true },
});

// The website side of projects: what the change adds, and nothing else.
export const PORTFOLIO_TABLES = Object.freeze(['project_published', 'project_website']);
export const PORTFOLIO_FUNCTIONS = Object.freeze(['project_website_photo_guard', 'project_website_publish', 'project_website_stamp']);
export const PORTFOLIO_PHOTO_TRIGGER = 'project_photos:project_photos_website_guard:O';
// The triggers on the two tables and ALL triggers on the photo list afterwards.
export const PORTFOLIO_TRIGGERS = Object.freeze([...PROJECT_TRIGGERS.filter((t) => t.startsWith('project_photos:')), PORTFOLIO_PHOTO_TRIGGER,
  'project_published:project_published_publish:O', 'project_website:project_website_stamp:O'].sort());
// [table, policy name, action, role]: signed-in people, except the one read
// rule for the backend's service key (the public website reads through it).
export const PORTFOLIO_POLICIES = Object.freeze([
  ['project_published', 'Active staff can view published projects', 'r', 'authenticated'],
  ['project_published', 'Administrators can publish project changes', 'w', 'authenticated'],
  ['project_published', 'Administrators can publish projects', 'a', 'authenticated'],
  ['project_published', 'Administrators can unpublish projects', 'd', 'authenticated'],
  ['project_published', 'The public website reads published projects', 'r', 'service_role'],
  ['project_website', 'Active staff can view project website drafts', 'r', 'authenticated'],
  ['project_website', 'Project managers can save project website drafts', 'w', 'authenticated'],
  ['project_website', 'Project managers can start project website drafts', 'a', 'authenticated'],
].map(Object.freeze));
const NO_ACCESS = Object.freeze({ table: [], select_columns: [], insert_columns: [], update_columns: [] });
// What each API role may do with the two tables. The service key reads
// three columns of the published copies and nothing else; without a
// sign-in (anon) there is nothing at all.
export const PORTFOLIO_GRANTS = Object.freeze({
  ...Object.fromEntries(['anon', 'braunwork_function_owner'].flatMap((role) => PORTFOLIO_TABLES.map((table) => [`${role} on ${table}`, NO_ACCESS]))),
  'service_role on project_website': NO_ACCESS,
  'service_role on project_published': { table: [], select_columns: ['content', 'published_at', 'slug'], insert_columns: [], update_columns: [] },
  'authenticated on project_website': { table: ['SELECT'], select_columns: ['content', 'created_at', 'created_by', 'project_id', 'updated_at', 'updated_by'],
    insert_columns: ['content', 'project_id'], update_columns: ['content'] },
  'authenticated on project_published': { table: ['DELETE', 'SELECT'], select_columns: ['content', 'project_id', 'published_at', 'published_by', 'slug'],
    insert_columns: ['content', 'project_id', 'slug'], update_columns: ['content'] },
});

// W2: the functions whose text the change replaces (owner and grants must
// stay as they are) and the one function it adds.
export const W2_HELPER = W2_SIGNATURES['braunwork_private.website_validate_fields'];
export const W2_REPLACED = Object.freeze(Object.values(W2_SIGNATURES).filter((s) => s !== W2_HELPER).sort());
export const W2_ALL_KEYS = Object.freeze(['contact', 'footer', ...websitePageKeys]);

// MG-1: one W1 object present before the W1 preflight (inside the same,
// never committed transaction) must make the preflight refuse.
export const MG1_PROBE = 'CREATE ROLE braunwork_website_editor NOLOGIN;  -- MG-1 probe (this transaction is never committed)';
export const MG1_EXPECTED = 'W1 preflight failed: a braunwork_website_* role already exists';

// Expected schema exports from the local tests (evidence; a mismatch pauses
// for review like every phase, it does not stop by itself).
export const LOCAL_EXPECTED = Object.freeze({
  // Before any change: the committed baseline (supabase/roles.sql and the
  // three migrations) replayed on the pinned image, exported with these
  // commands (both rehearsals of 2026-12-11 gave this value).
  before: 'dbe20c142fcab929bed0b9447d818effab0e21500117a06777189c7692109956',
  // After Migration A: the reviewed manifest value before Revision 1 (and
  // both rehearsals' export after Migration A).
  afterMigrationA: 'e00f431a4f4392a9a11bcf0630e5c7e2b64fcc89633d91e76f596ef8ca711365',
  // baselineManifest.mjs Revision 1 (Migration A + the fix on the baseline).
  afterFix: '7b9e48798e0f5b8f9ed3af2009342c8905c75c137042db41dca93869b3cd709d',
  // After W1 on top of that: the local Session 3 export after the W1 apply
  // (E2 of 2026-12-11T03-16-27-268Z-w1tests) with only the fix's renames
  // applied; the rehearsal of 2026-12-11 produced exactly this value.
  afterW1: 'bd8f48e92ec90fb848491ba1eb0fe6b1128d77311b664218e21f4376f215e692',
  // After W2 (with the Photos document) on top of that: the rehearsal of
  // 2026-12-13 (throwaway container, full run P1 to P9; its export after
  // W1 was the value above).
  afterW2: 'fdfedd5f1f89ab1055befc5dd41db32847ff22d82ff45cd3742f7852c2104f66',
  // After Projects on top of that: the rehearsal of 2026-12-14 (throwaway
  // container with W2, run from P10; its export before was the value above).
  afterProjects: '5f2ca1b1759b3501660799849c987e9c59f6b45ecc59fb713212e3ec6d803bd7',
  // After the project website side on top of that: the rehearsal of
  // 2026-12-15 (throwaway container with Projects, run from P12; its export
  // before was the value above).
  afterProjectWebsite: 'e5bd1f889159ebdcc1f0ca010f8e3cfa9933ef3bab0cd039fe1a915bbf413013',
  // After W3 on top of that: the rehearsal of 2026-12-15 (throwaway
  // container with the project website side, run from P14; its export
  // before was the value above).
  afterW3: 'b1269d0bb7a380fade7179099d1b6b33563b824decf90d3dfff2479368a69895',
  // After Customers (Migration 1) on top of that: the runner rehearsals of
  // 2026-12-16 (throwaway containers; one full run P1 to P17 from the bare
  // baseline, one run from P16 on a database in use; both exported the
  // value above before the change).
  afterCustomers: '3cc420b952b319a16a56f7655909a7c7e57b0f47450770761215192f05b2d139',
  // After the activity history (A1) on top of that: the runner rehearsals
  // of 2026-12-16 (throwaway containers; one run from P1 on a bare
  // baseline, one run from P18 on a database in use; both gave this value).
  afterActivity: '6cd2dc2c7573bc0cf65b621da6b6cc1f3865fce5101f084a68670eed2b98da20',
  // After the inquiry email change (M2) on top of that: the runner
  // rehearsals of 2026-12-17 (throwaway containers; one run from P1 on a
  // bare baseline, one run from P20 on a database in use).
  afterM2: '18a76aa6697c5bcdf9dbda9374deccddd4a7c3967d3da8a77812ce15bd674811',
  // After the Build Journey change (P3) on top of that: the runner
  // rehearsal of 2026-12-23 (throwaway container, from P22, on a database
  // with a stored draft and a published project).
  afterJourney: '2afe72a4840d9888502617783391e1e089811f3661257801657ac99d07773003',
  // After the switch and the descriptions of the Build Journey (P4) on top
  // of that: the runner rehearsal of 2026-12-23 (throwaway container, from
  // P24, on a database with a published project).
  afterJourneyNotes: 'c0d80cfd7a8fc4d44569927269fded090a4a5e25d2bb4c8ac5c37d6f7cb8f56b',
  // After W4 (further pictures of services and materials) on top of that:
  // the runner rehearsals of 2026-12-24 (throwaway container at the state
  // above with website history, from P26; with and without the backup).
  afterW4: '4be8721a23d7503571c48efafb11a6aef06f020e4f365160dca27b00806f7f4d',
  // After W5 (highlights, Process video, further team pictures) on top of
  // that: the runner rehearsals of 2026-12-24 (throwaway containers at the
  // state above with website history; one run from P28 with the backup,
  // one full run from P8).
  afterW5: '51ed2302f9e4dc5bdc235a3da268142e06e82917bed834292ada5a23c1a80931',
  // After the project films (P5): the runner rehearsal of 2026-12-24 (a
  // throwaway container at the W5 state above, from P30).
  afterFilms: '7bd54f97a24df6513a148e5f6d426c0ef64ab02d9376e32ad1be869574cdda7a',
  // After W6 (descriptions of further services, pictures of material groups
  // and further services, more room, larger Photos limit) on top of that:
  // the runner rehearsals of 2026-12-25 (a throwaway container at the
  // project films state above with website history, from P32).
  afterW6: '1bb1d88dcb5e37a95ad431f123c547133ba5ab751c848bc17013f923bea61706',
  // After the order of the projects (P6) on top of that: the runner
  // rehearsal of 2026-12-27 (a throwaway container at the W6 state above
  // with website history, from P34).
  afterOrder: 'b20fdc0833ebf0805ba57a2776f5a71c4afae6a3f550e70173af51517b5671af',
  // After W7 (the video reviews of the Reviews section) on top of that: the
  // runner rehearsals of 2026-12-28 (a throwaway container at the project
  // order state above with website history, from P36).
  afterW7: 'f3dab4897b0a3c1062d58d9524246abb8159658990adbc40951e2d6b2e58dde0',
  // After the Build Journey with two stages or the pair alone (P7) on top
  // of that: the runner rehearsals of 2026-12-29 (a throwaway container at
  // the W7 state above with website history, from P38).
  afterJourneyTwo: '9c92409c81efa27d3cc2bdb2990e3e90bf797d561293e329952721f0bd9de2fb',
  // After W8 (the years in review and a team event on the team's page) on
  // top of that: the runner rehearsals of 2026-12-30 (a throwaway container
  // at the state above with website history, from P40).
  afterW8: '03ac759853c8432c148b14584fad6c17ade551cd90f089237f27b6a924dfdbe5',
});
// M2 changes three existing tables, so the schema export after it is not
// "the one before plus new lines": a few existing lines are rewritten (a
// column that loses NOT NULL, a column that is no longer the last one and
// gains a comma, the replaced rule). Exactly these lines may disappear
// (each once); how many lines appear is known from the rehearsal.
export const M2_SCHEMA_DIFF = Object.freeze({
  removed: Object.freeze([
    // gains a comma: rules are added after it
    '    CONSTRAINT inquiry_attachments_size_check CHECK (((size_bytes > 0) AND (size_bytes <= 20971520)))',
    // replaced under the same name (the Resend case added)
    "    CONSTRAINT inquiry_confirmation_sent_state CHECK ((((status = 'sent'::text) AND (gmail_message_id IS NOT NULL) AND (gmail_thread_id IS NOT NULL) AND (sent_at IS NOT NULL)) OR ((status <> 'sent'::text) AND (gmail_message_id IS NULL) AND (gmail_thread_id IS NULL) AND (sent_at IS NULL)))),",
    // gains a comma: rules are added after it
    "    CONSTRAINT inquiry_messages_message_type_check CHECK ((message_type = ANY (ARRAY['inbound'::text, 'outbound'::text, 'internal_note'::text])))",
    // becomes optional (a received email's attachment has no Gmail ID)
    '    gmail_attachment_id text NOT NULL,',
  ]),
  added: 1342,
});

const exportArgs = Object.freeze({
  schema: ['pg_dump', '--schema-only', '-n', 'public', '-n', 'braunwork_private', '--restrict-key=w1dryrun'],
  roles: ['pg_dumpall', '--roles-only', '--no-role-passwords', '--restrict-key=w1dryrun'],
});

// The optional backup copy before the first change: these two schemas hold
// every table the three changes touch. Not included (the changes do not
// touch them): sign-in accounts (auth) and uploaded files (storage).
export const BACKUP_SCHEMAS = Object.freeze(['public', 'braunwork_private']);

// ---- Pure helpers (unit-tested) ----

// "schema.table" for every TABLE DATA entry of a pg_restore -l listing
// (lines like "4012; 0 16501 TABLE DATA public inquiries postgres").
export function tablesInToc(listing) {
  return listing.split(/\r?\n/).map((l) => l.match(/^\d+; \d+ \d+ TABLE DATA (\S+) (\S+) \S+$/)).filter(Boolean)
    .map((m) => `${m[1]}.${m[2]}`).sort();
}

export function pinProblems(repo = REPO, fsi = fs) {
  const problems = [];
  for (const [key, c] of Object.entries(CHANGES)) {
    let bytes;
    try { bytes = fsi.readFileSync(path.join(repo, c.file)); } catch { problems.push(`${key}: ${c.file} cannot be read`); continue; }
    if (sha256(bytes) !== c.sha256) problems.push(`${key}: ${c.file} is not the pinned file`);
    const lines = bytes.toString('utf8').split('\n').map((l) => l.replace(/\r$/, ''));
    if (lines[c.commitLine - 1] !== c.commitText) problems.push(`${key}: line ${c.commitLine} is not the final COMMIT line`);
  }
  return problems;
}

// An exact copy of the file with only the pinned COMMIT line changed to
// ROLLBACK (line endings kept). Throws if anything else would differ.
export function dryRunCopy(bytes, change) {
  const text = bytes.toString('utf8');
  const lines = text.split('\n');
  const i = change.commitLine - 1;
  const cr = lines[i].endsWith('\r') ? '\r' : '';
  if (lines[i].replace(/\r$/, '') !== change.commitText) throw new Error(`line ${change.commitLine} is not the final COMMIT line`);
  const copy = [...lines];
  copy[i] = `ROLLBACK;${cr}`;
  const changed = copy.filter((l, k) => l !== lines[k]).length;
  if (changed !== 1) throw new Error('the dry-run copy must differ in exactly one line');
  if (copy.slice(0, i + 1).some((l) => /^COMMIT\b/.test(l))) throw new Error('the dry-run copy still contains a COMMIT line');
  // After the final line: nothing, or exactly one /* ... */ block that psql
  // never runs (Migration A's reference-only Migrations B/C).
  const rest = copy.slice(i + 1).join('\n').trim();
  if (rest !== '' && !(rest.startsWith('/*') && rest.endsWith('*/') && rest.split('/*').length === 2 && rest.split('*/').length === 2)) {
    throw new Error('only one reference-only /* ... */ block may follow the final line');
  }
  return Buffer.from(copy.join('\n'), 'utf8');
}

// The W1 dry-run copy with the MG-1 probe inserted right before the
// preflight DO block (after BEGIN and the SET LOCAL lines).
export function mg1Copy(bytes) {
  const dry = dryRunCopy(bytes, CHANGES.w1).toString('utf8');
  const lines = dry.split('\n');
  const at = lines.findIndex((l) => l.replace(/\r$/, '') === 'DO $preflight$');
  const begin = lines.findIndex((l) => l.replace(/\r$/, '') === 'BEGIN;');
  if (at < 0 || begin < 0 || begin > at) throw new Error('W1: BEGIN; and DO $preflight$ not found in order');
  lines.splice(at, 0, MG1_PROBE);
  return Buffer.from(lines.join('\n'), 'utf8');
}

// Customers (Migration 1) never runs alone. The script psql gets is the
// pinned file, byte for byte, with two read-only parts added by this
// program, both INSIDE the file's one transaction:
//   1. right after BEGIN and the two SET LOCAL lines (before the file's own
//      preflight): the values of sql/customers_snapshot.sql that must not
//      change, read before anything changes;
//   2. right before the final COMMIT line (after the file's own post-checks):
//      the same values read again, the expected values of what the change
//      adds (customersExpected, the ones the look from outside uses after
//      the COMMIT), and the check sql/customers_gate.sql, which raises an
//      error on any difference, so that the COMMIT line is never reached.
// kind 'dry' ends with ROLLBACK instead of COMMIT (the only difference).
// Values are kept in transaction-local settings (set_config(..., true)):
// nothing is left in the session. Every value is read with
// search_path = pg_catalog (as the snapshot does), then the file's own
// search_path is put back.
export const CUSTOMER_COMPOSE_MARKS = Object.freeze({
  before: '-- ==== added by tools/shared-db/apply.mjs: values before the change (read only) ====',
  gate: '-- ==== added by tools/shared-db/apply.mjs: the check before the COMMIT (read only) ====',
  end: '-- ==== end of the part added by tools/shared-db/apply.mjs ====',
});
// The statements of sql/customers_snapshot.sql, by key: each one starts with
// "SELECT 'c_…'" and ends with the first line that ends with ";".
// (A1's snapshot uses "a_…" keys: prefix 'a'.)
export function snapshotStatements(text, prefix = 'c') {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out = {};
  const start = new RegExp(`^SELECT '(${prefix}_\\w+)',`);
  for (let i = 0; i < lines.length; i += 1) {
    const m = start.exec(lines[i]);
    if (!m) continue;
    const body = [];
    for (; i < lines.length; i += 1) {
      body.push(lines[i]);
      if (/;\s*$/.test(lines[i])) break;
    }
    if (m[1] in out) throw new Error(`snapshot key ${m[1]} appears twice`);
    out[m[1]] = body.join('\n').replace(/;\s*$/, '');
  }
  return out;
}
const sqlLiteral = (text) => `'${String(text).replaceAll("'", "''")}'`;
// The pinned file with the two read-only blocks (one way for Customers and
// for A1; tag names the transaction-local settings, e.g. c1gate / a1gate).
function composeGated(kind, { change, fileBytes, snapshotText, snapshotName, keyPrefix, gateText, tag, exact, unchanged, extra, expectKeys, expected }) {
  if (kind !== 'dry' && kind !== 'apply') throw new Error(`unknown kind ${kind}`);
  const c = change;
  if (sha256(fileBytes) !== c.sha256) throw new Error(`${c.file} is not the pinned file`);
  const lines = fileBytes.toString('utf8').split('\n');
  if (lines.some((l) => l.endsWith('\r'))) throw new Error(`${c.file} must have plain LF line endings`);
  const head = ["BEGIN;", "SET LOCAL lock_timeout = '5s';", "SET LOCAL statement_timeout = '60s';"];
  const at = lines.indexOf(head[0]);
  if (at < 0 || lines.indexOf(head[0], at + 1) >= 0 || lines[at + 1] !== head[1] || lines[at + 2] !== head[2]) throw new Error(`${c.file}: BEGIN and its two SET LOCAL lines not found once`);
  const commit = c.commitLine - 1;
  if (lines[commit] !== c.commitText || lines.slice(commit + 1).join('\n').trim() !== '') throw new Error(`${c.file}: line ${c.commitLine} is not the last statement`);
  const stmts = snapshotStatements(snapshotText, keyPrefix);
  const read = (prefix, keys) => keys.map((k) => {
    if (!stmts[k]) throw new Error(`${snapshotName} has no ${k}`);
    return `SELECT set_config('${prefix}.' || s.k, s.v::text, true) AS ${tag} FROM (\n${stmts[k]}\n) AS s(k, v) \\gset ${tag}_quiet_`;
  });
  const beforeKeys = [...unchanged, ...extra];
  const afterKeys = [...exact, ...unchanged, ...extra];
  const M = CUSTOMER_COMPOSE_MARKS;
  const before = [M.before,
    `SELECT set_config('${tag}.search_path', current_setting('search_path'), true) AS ${tag} \\gset ${tag}_quiet_`,
    'SET LOCAL search_path = pg_catalog;',
    ...read(`${tag}_before`, beforeKeys),
    `SELECT set_config('search_path', current_setting('${tag}.search_path'), true) AS ${tag} \\gset ${tag}_quiet_`,
    M.end];
  const gate = [M.gate,
    'SET LOCAL search_path = pg_catalog;',
    ...read(`${tag}_after`, afterKeys),
    ...expectKeys.map((k) => `SELECT set_config('${tag}_expect.${k}', ${sqlLiteral(JSON.stringify(expected[k]))}, true) AS ${tag} \\gset ${tag}_quiet_`),
    gateText.replace(/\r\n/g, '\n').trimEnd(),
    M.end];
  const out = [...lines.slice(0, at + 3), ...before, ...lines.slice(at + 3, commit), ...gate, kind === 'dry' ? 'ROLLBACK;' : lines[commit], ...lines.slice(commit + 1)];
  return Buffer.from(out.join('\n'), 'utf8');
}
export function composeCustomers(kind, {
  fileBytes = fs.readFileSync(path.join(REPO, CHANGES.customers.file)),
  snapshotText = fs.readFileSync(path.join(HERE, 'sql', 'customers_snapshot.sql'), 'utf8'),
  gateText = fs.readFileSync(path.join(HERE, 'sql', 'customers_gate.sql'), 'utf8'),
} = {}) {
  return composeGated(kind, { change: CHANGES.customers, fileBytes, snapshotText, snapshotName: 'customers_snapshot.sql', keyPrefix: 'c', gateText, tag: 'c1gate',
    exact: CUSTOMER_GATE_EXACT, unchanged: CUSTOMER_GATE_UNCHANGED, extra: ['c_inquiry_triggers'], expectKeys: CUSTOMER_GATE_EXACT, expected: customersExpected() });
}
// A1 the same way: its snapshot's "a_…" statements, its check, and as
// expected values everything it adds plus the recorder of each of the six
// tables (the check compares their trigger lists with the ones before).
export function composeActivity(kind, {
  fileBytes = fs.readFileSync(path.join(REPO, CHANGES.activity.file)),
  snapshotText = fs.readFileSync(path.join(HERE, 'sql', 'activity_snapshot.sql'), 'utf8'),
  gateText = fs.readFileSync(path.join(HERE, 'sql', 'activity_gate.sql'), 'utf8'),
} = {}) {
  const expected = { ...activityExpected(), a_table_triggers: Object.fromEntries(Object.entries(ACTIVITY_RECORDERS).map(([t, f]) => [t, `${f}:O`])) };
  return composeGated(kind, { change: CHANGES.activity, fileBytes, snapshotText, snapshotName: 'activity_snapshot.sql', keyPrefix: 'a', gateText, tag: 'a1gate',
    exact: ACTIVITY_GATE_EXACT, unchanged: ACTIVITY_GATE_UNCHANGED, extra: ['a_table_triggers'], expectKeys: [...ACTIVITY_GATE_EXACT, 'a_table_triggers'], expected });
}
// The two scripts psql gets for Customers, pinned: any change to the file,
// the snapshot, the check or the expected values needs a new pin here (and
// a new rehearsal).
export const CUSTOMERS_COMPOSED = Object.freeze({
  dry: '208c25aacc0fcd8955001d4e7a7fd1a3eae3068171bb7d91ada9a5700d6b0371',
  apply: 'b428f084ff8f5d18b11824c72ac1d3643a2935dcd67835be3c77b14c5d5a8f21',
});
export function customersComposeProblems(compose = composeCustomers, pins = CUSTOMERS_COMPOSED, name = 'customers') {
  const problems = [];
  for (const kind of ['dry', 'apply']) {
    try {
      const sha = sha256(compose(kind));
      if (sha !== pins[kind]) problems.push(`${name} ${kind}: the script with its check is not the pinned one (${sha.slice(0, 12)}…)`);
    } catch (e) { problems.push(`${name} ${kind}: ${e.message}`); }
  }
  return problems;
}
// The two scripts psql gets for A1, pinned the same way.
export const ACTIVITY_COMPOSED = Object.freeze({
  dry: '4b9391421e95433a615c9a09c6dfbc03dc52a8040917dc7d512091384b9a951e',
  apply: 'a130b78ae2ca55e17cad1882365e7b7b2a2730972b1776104009fad8586bd1ab',
});
export const activityComposeProblems = (compose = composeActivity) => customersComposeProblems(compose, ACTIVITY_COMPOSED, 'activity');

// M2 the same way: its snapshot's "m_…" statements and its check. The
// three changed tables (m_altered) are read before and after; the check
// compares them with "before || M2_ALTERED_DELTA" (m_altered_delta).
export function composeM2(kind, {
  fileBytes = fs.readFileSync(path.join(REPO, CHANGES.m2.file)),
  snapshotText = fs.readFileSync(path.join(HERE, 'sql', 'm2_snapshot.sql'), 'utf8'),
  gateText = fs.readFileSync(path.join(HERE, 'sql', 'm2_gate.sql'), 'utf8'),
} = {}) {
  return composeGated(kind, { change: CHANGES.m2, fileBytes, snapshotText, snapshotName: 'm2_snapshot.sql', keyPrefix: 'm', gateText, tag: 'm2gate',
    exact: M2_GATE_EXACT, unchanged: M2_GATE_UNCHANGED, extra: ['m_altered'], expectKeys: [...M2_GATE_EXACT, 'm_altered_delta'], expected: m2Expected() });
}
// The two scripts psql gets for M2, pinned the same way.
export const M2_COMPOSED = Object.freeze({
  dry: '5d6ffaae44f0943d8ea26fb042104052ee7744bf6961590bc221cdce5b5c2274',
  apply: '410813dd452048a940f061f8a2c717231f3b95c93eb47cb4122f7566b4fb04eb',
});
export const m2ComposeProblems = (compose = composeM2) => customersComposeProblems(compose, M2_COMPOSED, 'm2');

export const lastTag = (stdout) => stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1) ?? null;
export const noticesOf = (stderr) => stderr.split(/\r?\n/).map((l) => l.match(/NOTICE:\s+(.*)$/)?.[1]).filter(Boolean);
// pg_dump and psql report a failed connection as "pg_dump: error: …" (no
// ERROR: prefix): the last such line, shortened.
export const toolErrorLine = (stderr) => String(stderr).split(/\r?\n/).filter((l) => /\berror:/i.test(l)).at(-1)?.trim().slice(0, 300) ?? '';
export const errorsOf = (stderr) => stderr.split(/\r?\n/).map((l) => l.match(/(?:ERROR|FATAL):\s+(.*)$/)?.[1]).filter(Boolean);

// "key|json" lines from the read-only files.
export function parseKv(stdout) {
  const out = {};
  for (const line of stdout.split(/\r?\n/)) {
    const k = line.indexOf('|');
    if (k <= 0) continue;
    const key = line.slice(0, k);
    const raw = line.slice(k + 1);
    try { out[key] = JSON.parse(raw); } catch { out[key] = raw; }
  }
  return out;
}

// What a change run must show. kind: 'dry' | 'apply' | 'mg1'.
export function judgeChange(kind, change, r) {
  const problems = [];
  const errors = errorsOf(r.stderr);
  if (kind === 'mg1') {
    if (r.status !== 3) problems.push(`psql exit ${r.status}, expected 3 (stopped by the W1 preflight)`);
    if (!errors.some((e) => e.includes(MG1_EXPECTED))) problems.push('the W1 preflight did not report the present W1 role');
    if (/^COMMIT$/m.test(r.stdout)) problems.push('a COMMIT tag appeared');
    return problems;
  }
  const want = kind === 'dry' ? 'ROLLBACK' : 'COMMIT';
  if (r.status !== 0) problems.push(`psql exit ${r.status}`);
  if (errors.length) problems.push(`errors: ${errors.join(' | ').slice(0, 400)}`);
  const tag = lastTag(r.stdout);
  if (tag !== want) problems.push(`last command tag ${tag}, expected ${want}`);
  if (kind === 'dry' && /^COMMIT$/m.test(r.stdout)) problems.push('a COMMIT tag appeared in a dry run');
  for (const n of change.notices ?? []) if (!noticesOf(r.stderr).some((x) => x.startsWith(n))) problems.push(`NOTICE missing: ${n}`);
  return problems;
}

// What the functional checks (sql/verify.sql) must show. level: 1 after
// Migration A (public inquiries), 2 after the fix (plus staff updates and
// the last-administrator rule), 3 after W1 (plus the W1 read paths), 4 after
// W2 (the same checks; every document, and the page documents must be
// published with the text W2 seeded, pages), 5 after W3 (as 4, but the
// page documents only have to be there: by then the website is in real
// use and shows what its editors published).
// v: the result of the read-only run; before, after: the state snapshots
// taken before the first change and right after the checks.
export const VERIFY_BW001 = 'BW001 At least one active administrator must remain';
export const VERIFY_DENIED = Object.freeze({
  submit: 'permission denied for function submit_public_inquiry_idempotent',
  published: 'permission denied for function website_get_published',
});
export function judgeVerify(level, v, before, after, pages = W2_INPUTS.seed) {
  const problems = [];
  const val = v.values ?? {};
  const notices = (v.notices ?? []).filter((n) => n.startsWith('VERIFY '));
  const errors = v.errors ?? [];
  const is = (key, want) => {
    const got = val[key];
    const same = got !== null && typeof got === 'object' && Object.keys(got).length === Object.keys(want).length
      && Object.keys(want).every((k) => got[k] === want[k]);
    if (!same) problems.push(`${key}: ${JSON.stringify(got ?? null)}, expected ${JSON.stringify(want)}`);
  };
  if (v.status !== 0) problems.push(`psql exit ${v.status}`);
  if (val.verify_level?.level !== level) problems.push(`the checks ran at level ${val.verify_level?.level ?? 'unknown'}, expected ${level}`);

  // Level 1 and up: public inquiries (created once, then 'duplicate').
  is('verify_submit_first', { result: 'created', has_id: true });
  is('verify_submit_again', { result: 'duplicate', has_id: true });
  is('verify_submit_rows', { inquiries: 1, jobs: 1, job_status: 'pending', reservations: 1 });

  // Level 2 and up: staff updates and the last-administrator rule.
  if (level >= 2) {
    const n = Number(notices.map((x) => x.match(/^VERIFY active administrators: (\d+)$/)?.[1]).find(Boolean) ?? NaN);
    if (!Number.isInteger(n) || n < 1) {
      problems.push('the last-administrator rule was not exercised (no active administrator reported)');
    } else {
      const want = [`VERIFY active administrators: ${n}`, 'VERIFY staff update allowed (role kept): 1 row(s)',
        `VERIFY demotions allowed while another administrator remained: ${n - 1}`,
        `VERIFY BW001 result (demote): ${VERIFY_BW001}`, `VERIFY BW001 result (deactivate): ${VERIFY_BW001}`];
      for (const w of want) if (!notices.includes(w)) problems.push(`NOTICE missing: ${w}`);
      for (const x of notices) if (!want.includes(x)) problems.push(`unexpected NOTICE: ${x}`);
      if (after?.staff?.active_admins !== n) problems.push(`active administrators afterwards: ${after?.staff?.active_admins}, during the check: ${n}`);
    }
    is('verify_staff_restored', { active_admins: after?.staff?.active_admins, active_staff: after?.staff?.active_staff, inactive: after?.staff?.inactive });
  } else {
    if (notices.length) problems.push(`staff checks ran at level ${level}: ${notices.join(' | ')}`);
    if ('verify_staff_restored' in val) problems.push(`verify_staff_restored present at level ${level}`);
  }

  // Level 3: the W1 read paths (the two documents, published content).
  if (level >= 3) {
    const p = val.verify_w1_published;
    const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
    if (!(isObject(p) && isObject(p.contact) && isObject(p.footer))) problems.push('verify_w1_published: no contact and footer content');
    is('verify_w1_documents', { type: 'array', size: level >= 4 ? W2_ALL_KEYS.length : 2 });
    if (level >= 4) {
      const keys = isObject(p) ? Object.keys(p).sort() : [];
      if (!isDeepStrictEqual(keys, [...W2_ALL_KEYS].sort())) problems.push(`verify_w1_published: documents ${keys.join(', ') || 'none'}, expected the ${W2_ALL_KEYS.length} documents`);
      for (const key of websitePageKeys) {
        if (level >= 5) { if (!isObject(p?.[key])) problems.push(`verify_w1_published: no ${key} content`); continue; }
        if (!isDeepStrictEqual(p?.[key], JSON.parse(JSON.stringify(pages[key] ?? null)))) problems.push(`verify_w1_published: ${key} is not the website's built-in text`);
      }
    }
  } else {
    for (const k of ['verify_w1_published', 'verify_w1_documents']) if (k in val) problems.push(`${k} present at level ${level}`);
  }

  // anon must be refused: exactly these errors, each once, and no result.
  const wantErrors = level >= 3 ? [VERIFY_DENIED.submit, VERIFY_DENIED.published] : [VERIFY_DENIED.submit];
  for (const w of wantErrors) if (errors.filter((e) => e === w).length !== 1) problems.push(`expected exactly once: ${w}`);
  for (const e of errors) if (!wantErrors.includes(e)) problems.push(`unexpected error: ${e}`.slice(0, 300));
  for (const k of ['verify_anon_submit', 'verify_anon_published']) if (k in val) problems.push(`${k}: anon was allowed to call the function`);

  // Nothing was kept: staff data as before the first change, no test rows.
  if (!before?.staff_f1?.sha256 || after?.staff_f1?.sha256 !== before.staff_f1.sha256) problems.push('the staff_profiles data fingerprint differs from the one before the first change');
  if (!Number.isInteger(before?.usage_inquiries?.self_test_rows) || after?.usage_inquiries?.self_test_rows !== before.usage_inquiries.self_test_rows) problems.push('the number of test inquiries (example.test addresses) changed or could not be read');
  return problems;
}

// What the read-only snapshots around the W2 change must show. pre, post:
// { w1: values of sql/after_w1.sql, w2: values of sql/after_w2.sql } taken
// right before and right after the change. The change file checks itself
// before its COMMIT; this is a second look from outside.
export function judgeW2(pre, post) {
  const problems = [];
  const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  // Unchanged: roles, memberships, grants, table protection, triggers.
  for (const k of ['V1', 'V2', 'V5', 'w1_execute', 'migration_a_execute', 'private_schema_access', 'w1_tables_rls']) {
    if (post?.w1?.[k] === undefined || !isDeepStrictEqual(pre?.w1?.[k], post.w1[k])) problems.push(`${k} differs from the state before W2 (or could not be read)`);
  }
  for (const k of ['w2_triggers', 'w2_schema_create']) {
    if (post?.w2?.[k] === undefined || !isDeepStrictEqual(pre?.w2?.[k], post.w2[k])) problems.push(`${k} differs from the state before W2 (or could not be read)`);
  }
  if (isObject(post?.w2?.w2_schema_create) && Object.values(post.w2.w2_schema_create).some((x) => x !== false)) problems.push('an owner role may still create objects in schema public');
  // Functions: one new (the helper), the replaced ones with new text, every
  // other one untouched; owner and grants of all existing ones as before.
  const a = pre?.w2?.w2_functions;
  const b = post?.w2?.w2_functions;
  if (!isObject(a) || !isObject(b)) {
    problems.push('the function list could not be read');
  } else {
    const added = Object.keys(b).filter((s) => !(s in a));
    if (!isDeepStrictEqual(added, [W2_HELPER])) problems.push(`functions added: ${added.join(', ') || 'none'}, expected only ${W2_HELPER}`);
    for (const s of Object.keys(a)) {
      if (!(s in b)) { problems.push(`function missing afterwards: ${s}`); continue; }
      if (a[s].owner !== b[s].owner || a[s].acl !== b[s].acl) problems.push(`owner or grants changed: ${s}`);
      const replaced = W2_REPLACED.includes(s);
      if (replaced && a[s].md5 === b[s].md5) problems.push(`function text not replaced: ${s}`);
      if (!replaced && a[s].md5 !== b[s].md5) problems.push(`function text changed unexpectedly: ${s}`);
    }
    for (const s of W2_REPLACED) if (!(s in a)) problems.push(`function to replace was not there before: ${s}`);
  }
  const h = post?.w2?.w2_helper;
  const wantHelper = { exists: true, owner: 'postgres', security_definer: false, editor: true, publisher: false, access_admin: false, service_role: false, anon: false, authenticated: false };
  if (!isObject(h) || Object.keys(wantHelper).some((k) => h[k] !== wantHelper[k])) problems.push(`the helper function is not as designed: ${JSON.stringify(h ?? null)}`);
  if (pre?.w2?.w2_helper?.exists !== false) problems.push('the helper function existed before W2 (or could not be read)');
  // Documents: the two W1 documents untouched, the new ones as seeded.
  const docs = (x) => (Array.isArray(x) ? Object.fromEntries(x.map((d) => [d.doc_key, d])) : null);
  const d0 = docs(pre?.w2?.w2_documents);
  const d1 = docs(post?.w2?.w2_documents);
  if (!d0 || !d1) {
    problems.push('the document list could not be read');
  } else {
    if (!isDeepStrictEqual(Object.keys(d0).sort(), ['contact', 'footer'])) problems.push(`documents before W2: ${Object.keys(d0).sort().join(', ') || 'none'}`);
    if (!isDeepStrictEqual(Object.keys(d1).sort(), [...W2_ALL_KEYS].sort())) problems.push(`documents after W2: ${Object.keys(d1).sort().join(', ') || 'none'}`);
    for (const k of ['contact', 'footer']) if (!isDeepStrictEqual(d0[k], d1[k])) problems.push(`the ${k} document changed`);
    for (const k of websitePageKeys) {
      const want = { doc_key: k, draft_revision: 0, published_generation: 0, draft_is_published: true, versions: 1 };
      if (!isDeepStrictEqual(d1[k], want)) problems.push(`the ${k} document is not as seeded: ${JSON.stringify(d1[k] ?? null)}`);
    }
  }
  // The six rules that list documents: before, the five lists of allowed
  // documents name two and the rule about field names spells out only
  // "contact"; afterwards each of the six names every document.
  const lists = (x, want) => isObject(x) && isDeepStrictEqual(Object.values(x).sort(), want);
  if (!lists(pre?.w2?.w2_doc_lists, [1, 2, 2, 2, 2, 2])) problems.push(`document lists before W2 not as expected: ${JSON.stringify(pre?.w2?.w2_doc_lists ?? null)}`);
  if (!lists(post?.w2?.w2_doc_lists, Array(6).fill(W2_ALL_KEYS.length))) problems.push(`document lists after W2 not as expected: ${JSON.stringify(post?.w2?.w2_doc_lists ?? null)}`);
  return problems;
}

// True when `after` is `before` with lines added and nothing else: no
// existing line removed or changed (schema exports before and after a
// change that only adds objects).
export function onlyAdditions(before, after) {
  const old = String(before).split('\n');
  let i = 0;
  for (const line of String(after).split('\n')) if (i < old.length && line === old[i]) i += 1;
  return i === old.length;
}

const isRecord = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// Before the Projects change is even tried as a dry run: s is the result of
// sql/projects_snapshot.sql. Nothing of Projects may be there, and what its
// access rules rely on must be in place.
export function projectsReadiness(s) {
  const problems = [];
  if (!isRecord(s) || !isRecord(s.p_tables) || !isRecord(s.p_functions)) return ['the Projects snapshot could not be read'];
  if (Object.keys(s.p_tables).length) problems.push(`a project table already exists: ${Object.keys(s.p_tables).join(', ')}`);
  if (Object.keys(s.p_functions).length) problems.push(`a Projects function already exists: ${Object.keys(s.p_functions).join(', ')}`);
  if (s.p_auth_uid?.reads_request_claims !== true) problems.push('auth.uid() does not read request.jwt.claims: the access rules would recognise nobody');
  if (s.p_staff_can_read_own_profile?.table_select !== true) problems.push('signed-in people cannot read their own staff profile');
  if (!isRecord(s.p_can_act_as) || ['anon', 'authenticated', 'service_role'].some((r) => s.p_can_act_as[r] !== true)) problems.push('this session cannot act as the API roles, so the checks after the change could not run');
  if (!isRecord(s.p_staff_table) || !(s.p_staff_table.rows >= 1)) problems.push('the staff table could not be read');
  return problems;
}

// What the read-only snapshots around the Projects change must show. pre,
// post: { w1, w2, projects } (values of sql/after_w1.sql, sql/after_w2.sql
// and sql/projects_snapshot.sql) taken right before and right after it.
// The change file checks itself before its COMMIT; this is a second look
// from outside: the three tables exactly as designed, everything else as
// it was.
export function judgeProjects(pre, post) {
  const problems = [...projectsReadiness(pre?.projects).map((p) => `before the change: ${p}`)];
  const a = pre?.projects;
  const b = post?.projects;
  if (!isRecord(a) || !isRecord(b)) return [...problems, 'the Projects snapshot after the change could not be read'];
  // Unchanged: the staff table, every other table and function, the website.
  for (const k of ['p_staff_table', 'p_other_tables', 'p_other_functions', 'p_auth_uid', 'p_public_functions', 'p_published']) {
    if (b[k] === undefined || !isDeepStrictEqual(a[k], b[k])) problems.push(`${k} differs from the state before Projects (or could not be read)`);
  }
  for (const k of ['V1', 'V2', 'V5', 'w1_execute', 'migration_a_execute', 'private_schema_access', 'w1_tables_rls']) {
    if (post?.w1?.[k] === undefined || !isDeepStrictEqual(pre?.w1?.[k], post.w1[k])) problems.push(`${k} differs from the state before Projects (or could not be read)`);
  }
  for (const k of ['w2_functions', 'w2_helper', 'w2_schema_create', 'w2_triggers', 'w2_doc_lists']) {
    if (post?.w2?.[k] === undefined || !isDeepStrictEqual(pre?.w2?.[k], post.w2[k])) problems.push(`${k} differs from the state before Projects (or could not be read)`);
  }
  // Added: exactly the three tables, protected, empty.
  const wantTable = { owner: 'postgres', rls: true, forced: true };
  if (!isDeepStrictEqual(Object.keys(b.p_tables ?? {}).sort(), [...PROJECT_TABLES])) problems.push(`project tables: ${Object.keys(b.p_tables ?? {}).sort().join(', ') || 'none'}`);
  for (const t of PROJECT_TABLES) {
    if (!isDeepStrictEqual(b.p_tables?.[t], wantTable)) problems.push(`${t} is not owned by postgres with row-level security enabled and forced: ${JSON.stringify(b.p_tables?.[t] ?? null)}`);
    if (b.p_rows?.[t] !== 0) problems.push(`${t} is not empty: ${JSON.stringify(b.p_rows?.[t] ?? null)}`);
  }
  const policies = Array.isArray(b.p_policies) ? b.p_policies : [];
  const wantPolicies = PROJECT_POLICIES.map(([table, name, cmd]) => ({ table, name, cmd, permissive: true, roles: ['authenticated'] }));
  if (!isDeepStrictEqual(policies, wantPolicies)) problems.push(`the policies are not the ${wantPolicies.length} designed ones (each for signed-in people only): ${JSON.stringify(policies.map((p) => [p.table, p.name, p.cmd, p.roles]))}`.slice(0, 600));
  if (!isDeepStrictEqual(b.p_grants, PROJECT_GRANTS)) {
    const keys = [...new Set([...Object.keys(b.p_grants ?? {}), ...Object.keys(PROJECT_GRANTS)])].filter((k) => !isDeepStrictEqual(b.p_grants?.[k], PROJECT_GRANTS[k]));
    problems.push(`the grants are not as designed: ${keys.map((k) => `${k} ${JSON.stringify(b.p_grants?.[k] ?? null)}`).join('; ')}`.slice(0, 600));
  }
  if (b.p_public_grants?.count !== 0) problems.push('something on a project table is granted to everyone (PUBLIC)');
  const wantFunction = { owner: 'postgres', security_definer: false, search_path_empty: true, api_roles_may_call: false };
  if (!isDeepStrictEqual(Object.keys(b.p_functions ?? {}).sort(), [...PROJECT_FUNCTIONS])) problems.push(`Projects functions: ${Object.keys(b.p_functions ?? {}).sort().join(', ') || 'none'}`);
  for (const f of PROJECT_FUNCTIONS) if (!isDeepStrictEqual(b.p_functions?.[f], wantFunction)) problems.push(`${f} is not as designed: ${JSON.stringify(b.p_functions?.[f] ?? null)}`);
  if (b.p_public_functions?.count !== 0) problems.push('a Projects function exists in the public schema');
  if (!isDeepStrictEqual(b.p_triggers, [...PROJECT_TRIGGERS])) problems.push(`triggers: ${JSON.stringify(b.p_triggers ?? null)}`);
  if (!isDeepStrictEqual(b.p_published, [])) problems.push('a project table is sent to Realtime subscribers');
  return problems;
}

// What the Projects functional checks (sql/verify_projects.sql) must show.
// v: the result of that run; rowsAfter: p_rows of a snapshot taken after it
// (nothing may be kept).
export const PROJECTS_VERIFY_ERRORS = Object.freeze({
  denied: 'permission denied for table projects',
  rlsProjects: 'new row violates row-level security policy for table "projects"',
  rlsEditors: 'new row violates row-level security policy for table "project_editors"',
});
export function judgeProjectsVerify(v, rowsAfter) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  const people = val.vp_people;
  if (!isRecord(people) || people.admin !== true || typeof people.staff !== 'boolean') return [...problems, `no active administrator to check with: ${JSON.stringify(people ?? null)}`];
  const staff = people.staff;
  is('vp_admin_create', { rows: 1, status: 'planning', creator_is_caller: true });
  is('vp_admin_edit', { rows: 1, editor_is_caller: true, time_moved: true });
  is('vp_admin_photo', { rows: 1, adder_is_caller: true });
  if (staff) {
    is('vp_staff_read', { projects: 1, photos: 1, access_rows_seen: 0 });
    is('vp_staff_edit', { rows: 0 });
    is('vp_admin_grant', { rows: 1, giver_is_caller: true });
    is('vp_editor_create', { rows: 1, creator_is_caller: true, access_rows_seen: 1 });
  } else {
    for (const k of ['vp_staff_read', 'vp_staff_edit', 'vp_admin_grant', 'vp_editor_create']) if (k in val) problems.push(`${k} present although no staff member was found`);
  }
  is('vp_stranger_read', { projects: 0, photos: 0, access_rows_seen: 0 });
  is('vp_rows_inside', { projects: staff ? 2 : 1, photos: 1, editors: staff ? 1 : 0 });
  for (const k of ['vp_anon_read', 'vp_service_read']) if (k in val) problems.push(`${k}: the role was allowed to read projects`);
  // Exactly the expected refusals, nothing else.
  const E = PROJECTS_VERIFY_ERRORS;
  const want = staff ? [E.denied, E.rlsProjects, E.rlsEditors, E.rlsProjects, E.denied, E.denied] : [E.denied, E.rlsProjects, E.denied, E.denied];
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 700));
  for (const t of PROJECT_TABLES) if (rowsAfter?.[t] !== 0) problems.push(`${t} is not empty after the checks: ${JSON.stringify(rowsAfter?.[t] ?? null)}`);
  return problems;
}

// Before the project website change is even tried as a dry run: s is the
// result of sql/portfolio_snapshot.sql. Projects must be there, nothing of
// the website side yet, and the photo list must have exactly its two
// Projects triggers.
export function portfolioReadiness(s) {
  const problems = [];
  if (!isRecord(s) || !isRecord(s.w_tables) || !isRecord(s.w_functions)) return ['the snapshot of the project website side could not be read'];
  if (s.w_projects_there?.tables !== 3) problems.push('Projects is not applied here (its three protected tables were not found)');
  if (Object.keys(s.w_tables).length) problems.push(`a table of the website side already exists: ${Object.keys(s.w_tables).join(', ')}`);
  if (Object.keys(s.w_functions).length) problems.push(`a function of the website side already exists: ${Object.keys(s.w_functions).join(', ')}`);
  const photoTriggers = PROJECT_TRIGGERS.filter((t) => t.startsWith('project_photos:'));
  if (!isDeepStrictEqual(s.w_triggers, photoTriggers)) problems.push(`the photo list does not have exactly its two Projects triggers: ${JSON.stringify(s.w_triggers ?? null)}`);
  if (s.w_auth_uid?.reads_request_claims !== true) problems.push('auth.uid() does not read request.jwt.claims: the access rules would recognise nobody');
  if (!isRecord(s.w_can_act_as) || ['anon', 'authenticated', 'service_role'].some((r) => s.w_can_act_as[r] !== true)) problems.push('this session cannot act as the API roles, so the checks after the change could not run');
  return problems;
}

// What the read-only snapshots around the project website change must show.
// pre, post: { w1, w2, projects, portfolio } (values of sql/after_w1.sql,
// sql/after_w2.sql, sql/projects_snapshot.sql and sql/portfolio_snapshot.sql)
// taken right before and right after it. A second look from outside: the
// two tables exactly as designed, one more trigger on the photo list,
// everything else as it was. Row counts of the internal project tables are
// evidence only (people may be working).
export function judgePortfolio(pre, post) {
  const problems = [...portfolioReadiness(pre?.portfolio).map((p) => `before the change: ${p}`)];
  const a = pre?.portfolio;
  const b = post?.portfolio;
  if (!isRecord(a) || !isRecord(b)) return [...problems, 'the snapshot of the project website side after the change could not be read'];
  const unchanged = (before, after, keys) => {
    for (const k of keys) if (after?.[k] === undefined || !isDeepStrictEqual(before?.[k], after[k])) problems.push(`${k} differs from the state before the change (or could not be read)`);
  };
  // Unchanged: every other table (projects, photos, editors and staff among
  // them) and function, the Projects rules, the website.
  unchanged(a, b, ['w_other_tables', 'w_other_functions', 'w_public_functions', 'w_auth_uid']);
  unchanged(pre?.projects, post?.projects, ['p_tables', 'p_policies', 'p_grants', 'p_public_grants', 'p_functions', 'p_public_functions', 'p_published', 'p_staff_table', 'p_auth_uid']);
  unchanged(pre?.w1, post?.w1, ['V1', 'V2', 'V5', 'w1_execute', 'migration_a_execute', 'private_schema_access', 'w1_tables_rls']);
  unchanged(pre?.w2, post?.w2, ['w2_functions', 'w2_helper', 'w2_schema_create', 'w2_triggers', 'w2_doc_lists']);
  if (!isDeepStrictEqual(post?.projects?.p_triggers, [...PROJECT_TRIGGERS, PORTFOLIO_PHOTO_TRIGGER].sort())) problems.push(`the Projects triggers are not the four of Projects plus the photo guard: ${JSON.stringify(post?.projects?.p_triggers ?? null)}`);
  // Added: exactly the two tables, protected, empty.
  const wantTable = { owner: 'postgres', rls: true, forced: true };
  if (!isDeepStrictEqual(Object.keys(b.w_tables ?? {}).sort(), [...PORTFOLIO_TABLES])) problems.push(`tables of the website side: ${Object.keys(b.w_tables ?? {}).sort().join(', ') || 'none'}`);
  for (const t of PORTFOLIO_TABLES) {
    if (!isDeepStrictEqual(b.w_tables?.[t], wantTable)) problems.push(`${t} is not owned by postgres with row-level security enabled and forced: ${JSON.stringify(b.w_tables?.[t] ?? null)}`);
    if (b.w_rows?.[t] !== 0) problems.push(`${t} is not empty: ${JSON.stringify(b.w_rows?.[t] ?? null)}`);
  }
  const policies = Array.isArray(b.w_policies) ? b.w_policies : [];
  const wantPolicies = PORTFOLIO_POLICIES.map(([table, name, cmd, role]) => ({ table, name, cmd, permissive: true, roles: [role] }));
  if (!isDeepStrictEqual(policies, wantPolicies)) problems.push(`the policies are not the ${wantPolicies.length} designed ones: ${JSON.stringify(policies.map((p) => [p.table, p.name, p.cmd, p.roles]))}`.slice(0, 700));
  if (!isDeepStrictEqual(b.w_grants, PORTFOLIO_GRANTS)) {
    const keys = [...new Set([...Object.keys(b.w_grants ?? {}), ...Object.keys(PORTFOLIO_GRANTS)])].filter((k) => !isDeepStrictEqual(b.w_grants?.[k], PORTFOLIO_GRANTS[k]));
    problems.push(`the grants are not as designed: ${keys.map((k) => `${k} ${JSON.stringify(b.w_grants?.[k] ?? null)}`).join('; ')}`.slice(0, 700));
  }
  if (b.w_public_grants?.count !== 0) problems.push('something on a table of the website side is granted to everyone (PUBLIC)');
  const wantFunction = { owner: 'postgres', security_definer: false, search_path_empty: true, api_roles_may_call: false };
  if (!isDeepStrictEqual(Object.keys(b.w_functions ?? {}).sort(), [...PORTFOLIO_FUNCTIONS])) problems.push(`functions of the website side: ${Object.keys(b.w_functions ?? {}).sort().join(', ') || 'none'}`);
  for (const f of PORTFOLIO_FUNCTIONS) if (!isDeepStrictEqual(b.w_functions?.[f], wantFunction)) problems.push(`${f} is not as designed: ${JSON.stringify(b.w_functions?.[f] ?? null)}`);
  if (b.w_public_functions?.count !== 0) problems.push('a project function exists in the public schema');
  if (!isDeepStrictEqual(b.w_triggers, [...PORTFOLIO_TRIGGERS])) problems.push(`triggers: ${JSON.stringify(b.w_triggers ?? null)}`);
  if (!isDeepStrictEqual(b.w_realtime, [])) problems.push('a table of the website side is sent to Realtime subscribers');
  return problems;
}

// Lines of `before` that are not in `after` and the other way round, as
// counts (each line as often as it occurs).
export function lineDiff(before, after) {
  const count = (text) => { const m = new Map(); for (const l of String(text).split('\n')) m.set(l, (m.get(l) ?? 0) + 1); return m; };
  const a = count(before);
  const b = count(after);
  let removed = 0;
  let added = 0;
  for (const [l, n] of a) removed += Math.max(0, n - (b.get(l) ?? 0));
  for (const [l, n] of b) added += Math.max(0, n - (a.get(l) ?? 0));
  return { removed, added };
}

// Before the W3 change is even tried as a dry run: s is the result of
// sql/w3_snapshot.sql. W2 must be there exactly (the two functions W3
// replaces still have their W2 text), nothing of W3 yet, and no stored
// version may use one of the later fields.
const W3_ACCEPT_KEYS = Object.freeze(['w3_accepts_published_about', 'w3_accepts_published_photos', 'w3_accepts_core_values', 'w3_accepts_home_video']);
const W3_REFUSE_KEYS = Object.freeze(['w3_accepts_bad_core_value', 'w3_accepts_unknown_field']);
export function w3Readiness(s) {
  const problems = [];
  if (!isRecord(s) || !isRecord(s.w3_fields_rule) || !isRecord(s.w3_two_functions)) return ['the W3 snapshot could not be read'];
  if (s.w3_fields_rule.count !== 1 || s.w3_fields_rule.validated !== true) problems.push('the rule about field names is not there or not validated');
  const there = W3_FIELD_NAMES.filter((n) => s.w3_fields_rule[n] !== false);
  if (there.length) problems.push(`the rule about field names already lists: ${there.join(', ')} (W3 is applied, or the rule could not be read)`);
  if (!isDeepStrictEqual(Object.keys(s.w3_two_functions).sort(), Object.keys(W3_FUNCTION_MD5).sort())) problems.push(`the two functions W3 replaces were not found: ${Object.keys(s.w3_two_functions).join(', ') || 'none'}`);
  for (const [sig, md5] of Object.entries(W3_FUNCTION_MD5)) {
    if (s.w3_two_functions[sig] && s.w3_two_functions[sig].md5 !== md5.w2) problems.push(`${sig} does not have its W2 text`);
  }
  if (s.w3_uses?.versions !== 0) problems.push(`stored versions that use a later field: ${JSON.stringify(s.w3_uses ?? null)}`);
  for (const k of ['w3_accepts_published_about', 'w3_accepts_published_photos']) if (s[k]?.ok !== true) problems.push(`${k}: the rules do not accept what the website shows today`);
  for (const k of ['w3_accepts_core_values', 'w3_accepts_home_video', ...W3_REFUSE_KEYS]) if (k in s) problems.push(`${k}: accepted before W3`);
  if (!isRecord(s.w3_rows) || !isRecord(s.w3_published) || Object.keys(s.w3_published).length !== W2_ALL_KEYS.length) problems.push('the stored website rows could not be read, or not every document is published');
  return problems;
}

// What the read-only snapshots around the W3 change must show. pre, post:
// { w1, w2, w3, projects, portfolio } taken right before and right after
// it. A second look from outside: the rule about field names lists the new
// names, exactly two functions have new text (the generated W3 text) with
// owner, grants and settings as before, and everything else is as it was:
// every other function, every table, every stored website row, roles and
// memberships, Projects and its website side.
export function judgeW3(pre, post) {
  const problems = [...w3Readiness(pre?.w3).map((p) => `before the change: ${p}`)];
  const a = pre?.w3;
  const b = post?.w3;
  if (!isRecord(a) || !isRecord(b)) return [...problems, 'the W3 snapshot after the change could not be read'];
  const unchanged = (before, after, keys) => {
    for (const k of keys) if (after?.[k] === undefined || !isDeepStrictEqual(before?.[k], after[k])) problems.push(`${k} differs from the state before W3 (or could not be read)`);
  };
  unchanged(a, b, ['w3_other_functions', 'w3_tables', 'w3_memberships', 'w3_schema_rights', 'w3_rows', 'w3_published', 'w3_uses', 'w3_accepts_published_about', 'w3_accepts_published_photos']);
  unchanged(pre?.w1, post?.w1, ['V1', 'V2', 'V5', 'w1_execute', 'migration_a_execute', 'private_schema_access', 'w1_tables_rls']);
  unchanged(pre?.w2, post?.w2, ['w2_documents', 'w2_helper', 'w2_schema_create', 'w2_triggers', 'w2_doc_lists']);
  unchanged(pre?.projects, post?.projects, ['p_tables', 'p_rows', 'p_policies', 'p_grants', 'p_public_grants', 'p_functions', 'p_public_functions', 'p_triggers', 'p_published', 'p_staff_table', 'p_auth_uid']);
  unchanged(pre?.portfolio, post?.portfolio, ['w_tables', 'w_rows', 'w_policies', 'w_grants', 'w_public_grants', 'w_functions', 'w_public_functions', 'w_triggers', 'w_realtime', 'w_auth_uid']);
  if (isRecord(post?.w2?.w2_schema_create) && Object.values(post.w2.w2_schema_create).some((x) => x !== false)) problems.push('an owner role may still create objects in schema public');
  // The rule about field names: the same single, validated rule, now with the new names.
  if (b.w3_fields_rule?.count !== 1 || b.w3_fields_rule?.validated !== true) problems.push('the rule about field names is not there or not validated afterwards');
  const missing = W3_FIELD_NAMES.filter((n) => b.w3_fields_rule?.[n] !== true);
  if (missing.length) problems.push(`the rule about field names does not list: ${missing.join(', ')}`);
  // The two functions: the generated W3 text; owner, grants, settings as before.
  if (!isDeepStrictEqual(Object.keys(b.w3_two_functions ?? {}).sort(), Object.keys(W3_FUNCTION_MD5).sort())) problems.push('the two functions W3 replaces were not found afterwards');
  for (const [sig, md5] of Object.entries(W3_FUNCTION_MD5)) {
    const x = a.w3_two_functions?.[sig];
    const y = b.w3_two_functions?.[sig];
    if (!isRecord(x) || !isRecord(y)) continue;
    if (y.md5 !== md5.w3) problems.push(`${sig} does not have the generated W3 text`);
    if (x.owner !== y.owner || x.acl !== y.acl || x.security_definer !== y.security_definer || x.config !== y.config) problems.push(`owner, grants or settings changed: ${sig}`);
  }
  // Seen through the W2 snapshot too: no function added or removed, and
  // only those two have new text.
  const f0 = pre?.w2?.w2_functions;
  const f1 = post?.w2?.w2_functions;
  if (!isRecord(f0) || !isRecord(f1)) problems.push('the function list could not be read');
  else {
    if (!isDeepStrictEqual(Object.keys(f0).sort(), Object.keys(f1).sort())) problems.push('a website function was added or removed');
    for (const sig of Object.keys(f0)) {
      if (!f1[sig]) continue;
      if (f0[sig].owner !== f1[sig].owner || f0[sig].acl !== f1[sig].acl) problems.push(`owner or grants changed: ${sig}`);
      const replaced = sig in W3_FUNCTION_MD5;
      if (replaced && f0[sig].md5 === f1[sig].md5) problems.push(`function text not replaced: ${sig}`);
      if (!replaced && f0[sig].md5 !== f1[sig].md5) problems.push(`function text changed unexpectedly: ${sig}`);
    }
  }
  // The rules: the later fields are accepted now, faulty content is not.
  for (const k of W3_ACCEPT_KEYS) if (b[k]?.ok !== true) problems.push(`${k}: not accepted after W3`);
  for (const k of W3_REFUSE_KEYS) if (k in b) problems.push(`${k}: faulty content was accepted after W3`);
  return problems;
}

// What the functional checks of the website side (sql/verify_portfolio.sql)
// must show. v: the result of that run; rowsAfter: w_rows of a snapshot
// taken after it (nothing may be kept).
export const PORTFOLIO_VERIFY_ERRORS = Object.freeze({
  shape: 'The website details of the project are invalid.',
  notTheDraft: 'Only the saved draft of a project can be published.',
  photoOnWebsite: 'This photo is shown on the website.',
  deniedDrafts: 'permission denied for table project_website',
  deniedPublished: 'permission denied for table project_published',
  deniedProjects: 'permission denied for table projects',
  rlsPublished: 'new row violates row-level security policy for table "project_published"',
});
export function judgePortfolioVerify(v, rowsAfter) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  const people = val.vw_people;
  if (!isRecord(people) || people.admin !== true || typeof people.staff !== 'boolean') return [...problems, `no active administrator to check with: ${JSON.stringify(people ?? null)}`];
  const staff = people.staff;
  is('vw_admin_photos', { rows: 3, adder_is_caller: true });
  is('vw_admin_draft', { rows: 2, creator_is_caller: true });
  is('vw_admin_publish', { rows: 1, publisher_is_caller: true });
  is('vw_draft_edit', { rows: 1, editor_is_caller: true });
  is('vw_published_unchanged', { rows: 1, old_title: true, draft_differs: true });
  is('vw_other_photo_removed', { rows: 1 });
  if (staff) {
    is('vw_staff_read', { drafts: 2, published: 1 });
    is('vw_staff_save', { rows: 0 });
    is('vw_staff_unpublish', { rows: 0 });
  } else {
    for (const k of ['vw_staff_read', 'vw_staff_save', 'vw_staff_unpublish']) if (k in val) problems.push(`${k} present although no staff member was found`);
  }
  is('vw_stranger_read', { drafts: 0, published: 0 });
  is('vw_service_read', { rows: 1, seven_fields: true, dated: true });
  is('vw_admin_unpublish', { rows: 1, draft_kept: true, project_kept: true, photo_kept: true });
  is('vw_photo_removed_after', { rows: 1 });
  is('vw_rows_inside', { drafts: 2, published: 0 });
  for (const k of ['vw_anon_read', 'vw_anon_drafts', 'vw_service_ids', 'vw_service_drafts', 'vw_service_projects']) if (k in val) problems.push(`${k}: the role was allowed to read what it must not`);
  // Exactly the expected refusals, nothing else.
  const E = PORTFOLIO_VERIFY_ERRORS;
  const want = [E.shape, E.notTheDraft, E.photoOnWebsite, E.deniedDrafts, ...(staff ? [E.rlsPublished] : []),
    E.deniedPublished, E.deniedDrafts, E.deniedPublished, E.deniedDrafts, E.deniedProjects, E.deniedPublished];
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of PORTFOLIO_TABLES) if (rowsAfter?.[t] !== 0) problems.push(`${t} is not empty after the checks: ${JSON.stringify(rowsAfter?.[t] ?? null)}`);
  return problems;
}

// Before the Customers change is even tried as a dry run: s is the result
// of sql/customers_snapshot.sql, w3 of sql/w3_snapshot.sql. Every earlier
// stage must be there (W3 exactly: the rule about field names lists the
// later fields and the two functions have the generated W3 text), nothing
// of Customers yet, and what its rules rely on must be in place. The state
// after the change is "not ready" (a second run stops here).
export function customersReadiness(s, w3) {
  const problems = [];
  if (!isRecord(s) || !isRecord(s.c_tables) || !isRecord(s.c_functions) || !isRecord(s.c_order) || !isRecord(s.c_prereqs)) return ['the Customers snapshot could not be read'];
  const o = s.c_order;
  if (o.migration_a !== true) problems.push('migration order: Migration A is not applied here');
  if (o.w1 !== true) problems.push('migration order: W1 is not applied here');
  if (o.w2_documents !== W2_ALL_KEYS.length) problems.push(`migration order: W2 is not applied here (${JSON.stringify(o.w2_documents ?? null)} website documents, expected ${W2_ALL_KEYS.length})`);
  if (o.projects !== 3) problems.push('migration order: Projects is not applied here (its three protected tables were not found)');
  if (o.project_website !== 2) problems.push('migration order: the project website side is not applied here (its two protected tables were not found)');
  const rule = w3?.w3_fields_rule;
  const w3Missing = !isRecord(rule) || rule.count !== 1 || rule.validated !== true || W3_FIELD_NAMES.some((n) => rule[n] !== true)
    || Object.entries(W3_FUNCTION_MD5).some(([sig, md5]) => w3?.w3_two_functions?.[sig]?.md5 !== md5.w3);
  if (w3Missing) problems.push('migration order: W3 is not applied here exactly (the rule about field names or the two functions it replaces differ)');
  if (Object.keys(s.c_tables).length) problems.push(`a customer table already exists: ${Object.keys(s.c_tables).sort().join(', ')} (Customers is applied, or partly)`);
  if (Object.keys(s.c_functions).length) problems.push(`a customers_* function already exists: ${Object.keys(s.c_functions).sort().join(', ')}`);
  if (s.c_inquiry_column?.exists !== false) problems.push('inquiries already has a customer_id column (or it could not be read)');
  if (!isDeepStrictEqual(s.c_triggers, [])) problems.push(`a Customers trigger already exists: ${JSON.stringify(s.c_triggers ?? null)}`);
  if (!isRecord(s.c_rows) || CUSTOMER_TABLES.some((t) => s.c_rows[t] !== null) || s.c_rows.linked_inquiries !== null) problems.push(`customer rows or links can already be counted (expected no such tables or column yet): ${JSON.stringify(s.c_rows ?? null)}`);
  if (!isDeepStrictEqual(s.c_elsewhere, [])) problems.push(`a customer column exists elsewhere: ${JSON.stringify(s.c_elsewhere ?? null)}`);
  if (!isDeepStrictEqual(s.c_acl, { tables: {}, columns: {}, functions: {} })) problems.push(`a right on a Customers object already exists (or could not be read): ${JSON.stringify(s.c_acl ?? null).slice(0, 300)}`);
  for (const [k, field] of [['c_roles', 'memberships'], ['c_schemas', 'default_rights'], ['c_inquiry_rows', 'md5']]) if (typeof s[k]?.[field] !== 'string') problems.push(`${k} could not be read`);
  const p = s.c_prereqs;
  if (p.can_manage_inquiries !== true) problems.push('staff_profiles.can_manage_inquiries is missing: nobody could be given customer access');
  if (p.inquiries_owned_by_me !== true) problems.push('this session does not own public.inquiries: the change would be refused by its own preflight');
  if (p.staff_readable !== true) problems.push('signed-in people cannot read their own staff profile');
  if (p.auth_uid_reads_claims !== true) problems.push('auth.uid() does not read request.jwt.claims: the access rules would recognise nobody');
  if (p.can_act_as !== true) problems.push('this session cannot act as the API roles, so the checks after the change could not run');
  if (!isRecord(s.c_data) || Object.keys(s.c_data).length === 0) problems.push('the stored rows could not be read');
  for (const k of ['c_inquiries', 'c_other_tables', 'c_other_functions']) if (typeof s[k]?.md5 !== 'string') problems.push(`${k} could not be read`);
  return problems;
}

// The tables whose stored rows differ between two snapshots (counts and
// hashes only), and the other row counts and website rows that differ. An
// empty list: every stored row as before.
export function customersDataChanges(pre, post) {
  const changes = [];
  const a = pre?.customers?.c_data;
  const b = post?.customers?.c_data;
  if (!isRecord(a) || !isRecord(b)) return ['the stored rows could not be read'];
  for (const t of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!isDeepStrictEqual(a[t], b[t])) changes.push(`${t}: ${JSON.stringify(a[t] ?? null)} → ${JSON.stringify(b[t] ?? null)}`);
  }
  const more = [['w2', 'w2_documents'], ['w3', 'w3_rows'], ['w3', 'w3_uses'], ['projects', 'p_rows'], ['portfolio', 'w_rows'], ['portfolio', 'w_project_rows']];
  for (const [snap, k] of more) if (!isDeepStrictEqual(pre?.[snap]?.[k], post?.[snap]?.[k])) changes.push(`${k} differs`);
  return changes;
}

// What the read-only snapshots around the Customers change must show. pre,
// post: { w1, w2, w3, projects, portfolio, customers } taken right before
// and right after it. A second look from outside: the four tables, the
// column, the nine functions and the seven triggers exactly as designed,
// and everything else as it was. Fingerprints the change moves on purpose
// (every table, every function, the count of public functions whose name
// contains "project") are replaced by fingerprints that leave out only
// what the change adds (c_inquiries, c_other_tables, c_other_functions).
export function judgeCustomers(pre, post) {
  const problems = [...customersReadiness(pre?.customers, pre?.w3).map((p) => `before the change: ${p}`)];
  const a = pre?.customers;
  const b = post?.customers;
  if (!isRecord(a) || !isRecord(b)) return [...problems, 'the Customers snapshot after the change could not be read'];
  const unchanged = (before, after, keys) => {
    for (const k of keys) if (after?.[k] === undefined || !isDeepStrictEqual(before?.[k], after[k])) problems.push(`${k} differs from the state before Customers (or could not be read)`);
  };
  unchanged(a, b, ['c_order', 'c_prereqs', 'c_inquiries', 'c_other_tables', 'c_other_functions', 'c_elsewhere', 'c_roles', 'c_schemas']);
  unchanged(pre?.w1, post?.w1, ['V1', 'V2', 'V5', 'w1_execute', 'migration_a_execute', 'private_schema_access', 'w1_tables_rls']);
  unchanged(pre?.w2, post?.w2, ['w2_functions', 'w2_helper', 'w2_schema_create', 'w2_triggers', 'w2_doc_lists']);
  unchanged(pre?.w3, post?.w3, ['w3_fields_rule', 'w3_two_functions', 'w3_memberships', 'w3_schema_rights', 'w3_published']);
  unchanged(pre?.projects, post?.projects, ['p_tables', 'p_policies', 'p_grants', 'p_public_grants', 'p_functions', 'p_triggers', 'p_published', 'p_staff_table', 'p_auth_uid']);
  unchanged(pre?.portfolio, post?.portfolio, ['w_tables', 'w_policies', 'w_grants', 'w_public_grants', 'w_functions', 'w_triggers', 'w_realtime', 'w_auth_uid']);
  // customers_create_project_from_inquiry is the one new public function whose name contains "project".
  for (const [snap, k] of [['projects', 'p_public_functions'], ['portfolio', 'w_public_functions']]) {
    const x = pre?.[snap]?.[k]?.count;
    if (!Number.isInteger(x) || post?.[snap]?.[k]?.count !== x + 1) problems.push(`${k}: ${JSON.stringify(post?.[snap]?.[k] ?? null)}, expected one more than before (${JSON.stringify(x ?? null)})`);
  }
  // inquiries: the same, plus the column (judged below) and its two triggers.
  if (!Array.isArray(a.c_inquiry_triggers) || !isDeepStrictEqual(b.c_inquiry_triggers, [...a.c_inquiry_triggers, ...CUSTOMER_INQUIRY_TRIGGERS].sort())) {
    problems.push(`the triggers on inquiries are not the ones before plus the two of Customers: ${JSON.stringify(b.c_inquiry_triggers ?? null)}`);
  }
  const want = customersExpected();
  if (!isDeepStrictEqual(b.c_acl, want.c_acl)) problems.push(`the rights lists of the new objects are not as designed (a role other than the designed ones may have a right): ${JSON.stringify(b.c_acl ?? null)}`.slice(0, 900));
  if (!isDeepStrictEqual(b.c_inquiry_column, { ...CUSTOMER_INQUIRY_COLUMN })) problems.push(`inquiries.customer_id is not as designed: ${JSON.stringify(b.c_inquiry_column ?? null)}`);
  if (!isDeepStrictEqual(b.c_inquiry_column_rights, JSON.parse(JSON.stringify(CUSTOMER_INQUIRY_COLUMN_RIGHTS)))) problems.push(`the rights on inquiries.customer_id are not as designed: ${JSON.stringify(b.c_inquiry_column_rights ?? null)}`);
  // Added: exactly the four tables, protected, empty; no inquiry has a customer.
  if (!isDeepStrictEqual(Object.keys(b.c_tables ?? {}).sort(), [...CUSTOMER_TABLES])) problems.push(`customer tables: ${Object.keys(b.c_tables ?? {}).sort().join(', ') || 'none'}`);
  for (const t of CUSTOMER_TABLES) {
    if (!isDeepStrictEqual(b.c_tables?.[t], { ...CUSTOMER_TABLE_SECURITY[t] })) problems.push(`${t} does not have the designed owner and row-level security: ${JSON.stringify(b.c_tables?.[t] ?? null)}`);
    if (b.c_rows?.[t] !== 0) problems.push(`${t} is not empty: ${JSON.stringify(b.c_rows?.[t] ?? null)}`);
  }
  if (b.c_rows?.linked_inquiries !== 0) problems.push(`inquiries with a customer: ${JSON.stringify(b.c_rows?.linked_inquiries ?? null)}, expected 0`);
  const wantPolicies = CUSTOMER_POLICIES.map(([table, name, cmd]) => ({ table, name, cmd, permissive: true, roles: ['authenticated'] }));
  if (!isDeepStrictEqual(b.c_policies, wantPolicies)) problems.push(`the policies are not the ${wantPolicies.length} designed ones (each for signed-in people only): ${JSON.stringify((b.c_policies ?? []).map((p) => [p.table, p.name, p.cmd, p.roles]))}`.slice(0, 900));
  const wantGrants = JSON.parse(JSON.stringify(CUSTOMER_GRANTS));
  if (!isDeepStrictEqual(b.c_grants, wantGrants)) {
    const keys = [...new Set([...Object.keys(b.c_grants ?? {}), ...Object.keys(wantGrants)])].filter((k) => !isDeepStrictEqual(b.c_grants?.[k], wantGrants[k]));
    problems.push(`the grants are not as designed: ${keys.map((k) => `${k} ${JSON.stringify(b.c_grants?.[k] ?? null)}`).join('; ')}`.slice(0, 900));
  }
  if (b.c_public_grants?.count !== 0) problems.push('something on a customer table is granted to everyone (PUBLIC)');
  const wantFunctions = JSON.parse(JSON.stringify(CUSTOMER_FUNCTIONS));
  if (!isDeepStrictEqual(Object.keys(b.c_functions ?? {}).sort(), Object.keys(wantFunctions).sort())) problems.push(`customers_* functions: ${Object.keys(b.c_functions ?? {}).sort().join(', ') || 'none'}`);
  for (const f of Object.keys(wantFunctions)) if (!isDeepStrictEqual(b.c_functions?.[f], wantFunctions[f])) problems.push(`${f} is not as designed: ${JSON.stringify(b.c_functions?.[f] ?? null)}`);
  if (!isDeepStrictEqual(b.c_triggers, [...CUSTOMER_TRIGGERS])) problems.push(`triggers: ${JSON.stringify(b.c_triggers ?? null)}`);
  if (!isDeepStrictEqual(b.c_realtime, [])) problems.push('a customer table is sent to Realtime subscribers');
  for (const k of Object.keys(CUSTOMER_STRUCTURE)) {
    if (b.c_structure?.[k] !== CUSTOMER_STRUCTURE[k]) problems.push(`the built ${k.replace('_', ' ')} differ from the rehearsal (${String(b.c_structure?.[k] ?? 'unreadable').slice(0, 12)}…)`);
  }
  return problems;
}

// What the Customers functional checks (sql/verify_customers.sql) must
// show. v: the result of that run; rowsAfter: c_rows of a snapshot taken
// after it (nothing may be kept).
export const CUSTOMERS_VERIFY_ERRORS = Object.freeze({
  duplicate: 'duplicate key value violates unique constraint "customer_contacts_unique_per_customer"',
  archived: 'An archived customer cannot be linked.',
  deniedHistory: 'permission denied for table customer_activity',
  deniedCustomers: 'permission denied for table customers',
  rlsCustomers: 'new row violates row-level security policy for table "customers"',
  deniedCreate: 'permission denied for function customers_create',
});
export function judgeCustomersVerify(v, rowsAfter) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  const people = val.vc_people;
  if (!isRecord(people) || people.admin !== true || typeof people.inquiry_staff !== 'boolean' || typeof people.plain_staff !== 'boolean') {
    return [...problems, `no active administrator to check with: ${JSON.stringify(people ?? null)}`];
  }
  const inq = people.inquiry_staff;
  const plain = people.plain_staff;
  const none = { customers: 0, contacts: 0, project_links: 0, history: 0 };
  is('vc_inquiries', { made: true });
  is('vc_admin_create', { customer: 1, contacts: 2, phone_matching_form: true, inquiry_linked: 1, history: 1 });
  is('vc_admin_project', { links: 1, planning: 1, history: 1 });
  is('vc_admin_archive', { rows: 1, stamped: true });
  is('vc_admin_unarchive', { rows: 1, cleared: true });
  if (inq) {
    is('vc_inquiry_staff_read', { customer: 1, contacts: 2, project_links: 1, history: 2 });
    is('vc_inquiry_staff_link', { rows: 1 });
    is('vc_inquiry_staff_project_link', { rows: 0 });
  } else {
    for (const k of ['vc_inquiry_staff_read', 'vc_inquiry_staff_link', 'vc_inquiry_staff_project_link']) if (k in val) problems.push(`${k} present although no staff member with inquiry access was found`);
  }
  if (plain) {
    is('vc_plain_staff_read', none);
    is('vc_plain_staff_unlink', { rows: 0 });
  } else {
    for (const k of ['vc_plain_staff_read', 'vc_plain_staff_unlink']) if (k in val) problems.push(`${k} present although no staff member without access was found`);
  }
  is('vc_stranger_read', none);
  is('vc_service_published', { only_public_fields: true });
  is('vc_rows_inside', { customer: 1, contacts: 2, project_links: 1, history: inq ? 3 : 2, linked_inquiries: inq ? 2 : 1 });
  for (const k of ['vc_anon_read', 'vc_anon_create', 'vc_service_read', 'vc_service_history', 'vc_service_create']) if (k in val) problems.push(`${k}: the role was allowed to do what it must not`);
  // Exactly the expected refusals, nothing else.
  const E = CUSTOMERS_VERIFY_ERRORS;
  const want = [E.duplicate, E.archived, E.deniedHistory, E.deniedCustomers, ...(plain ? [E.rlsCustomers] : []), E.rlsCustomers,
    E.deniedCustomers, E.deniedCreate, E.deniedCustomers, E.deniedHistory, E.deniedCreate];
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of CUSTOMER_TABLES) if (rowsAfter?.[t] !== 0) problems.push(`${t} is not empty after the checks: ${JSON.stringify(rowsAfter?.[t] ?? null)}`);
  if (rowsAfter?.linked_inquiries !== 0) problems.push(`inquiries with a customer after the checks: ${JSON.stringify(rowsAfter?.linked_inquiries ?? null)}`);
  return problems;
}

// Whether the Customers change is on the database, from a customers
// snapshot read after the change was tried (and, if that cannot be read,
// from what psql printed): 'yes', 'no' or 'unknown'.
export function customersCommitted(snapshot, applyStep) {
  const tables = isRecord(snapshot?.c_tables) ? Object.keys(snapshot.c_tables).length : null;
  const column = snapshot?.c_inquiry_column?.exists;
  if (tables === CUSTOMER_TABLES.length && column === true) return 'yes';
  if (tables === 0 && column === false) return 'no';
  if (tables === null && applyStep?.exit === 0 && applyStep?.lastTag === 'COMMIT') return 'yes';
  return 'unknown';
}

// The report P17 writes (P17_RECOVERY.txt) whenever it stops after the
// change was started. It undoes nothing and changes no setting.
export function customersRecoveryReport({ when, committed, problems = [], rows = null }) {
  const L = [];
  L.push('CUSTOMERS (MIGRATION 1): RECOVERY REPORT');
  L.push(`Written ${when} by tools/shared-db/apply.mjs. Nothing was undone automatically, no setting was changed, and nothing else will run.`);
  L.push('');
  L.push('What happened');
  if (committed === 'yes') L.push('- The Customers change IS COMMITTED on this database. A check that runs after the COMMIT did not pass.');
  else if (committed === 'no') L.push('- The Customers change was NOT committed: the database undid the whole transaction, so the database is as it was before.');
  else L.push('- It is NOT KNOWN whether the Customers change was committed (the connection or this program failed at that moment).');
  L.push('- What did not pass:');
  for (const p of problems.length ? problems : ['(no details recorded)']) L.push(`    ${String(p).slice(0, 600)}`);
  L.push('');
  L.push('Current state');
  if (committed === 'yes') {
    L.push(isRecord(rows)
      ? `- Customer data stored: ${CUSTOMER_TABLES.map((t) => `${t} ${rows[t]}`).join(', ')}; inquiries linked to a customer: ${rows.linked_inquiries}.`
      : '- Customer data stored: could not be read.');
  }
  L.push('- The Customers page stays switched OFF. This program never changes backend settings; CUSTOMERS_ENABLED is off unless someone');
  L.push('  sets it to exactly "true" in backend/.env. Do not change it.');
  L.push('');
  L.push('What to do now');
  L.push('- Do not run this program again and do not change the database by hand. Send this report and this results folder to Claude Code.');
  if (committed === 'yes') {
    L.push('- The owner decides between these (none of them runs on its own):');
    L.push('  1. Leave the change in place, switched off, while the cause is found. The new tables can be reached only by signed-in');
    L.push('     staff with customer access (administrators and staff with "manage inquiries"), through their own login; the website does');
    L.push('     not use them while the switch is off.');
    L.push('  2. Undo it with the reviewed rollback, backend/sql/c1_customers_rollback.sql: it removes exactly what the change added and');
    L.push('     refuses on its own while any customer, contact, project link, history row or linked inquiry is stored. Only with the');
    L.push("     owner's separate approval, as a dry run first.");
    L.push('  3. A separately reviewed and approved correction, if the cause is in the change itself.');
  } else if (committed === 'no') {
    L.push('- Nothing needs undoing. Look at the cause with Claude Code before any new attempt (it needs the owner\'s approval again).');
  } else {
    L.push('- First find out, without changing anything: Claude Code reads this folder; a new start with --from=P16 only reads in its');
    L.push('  readiness check and stops there if Customers is on the database. Then decide as for a committed change.');
  }
  L.push('');
  L.push('Evidence in this folder: phase-P17.json, P17_customers_apply.log, the P17_*.out.txt and *.err.txt files and the exports.');
  return `${L.join('\n')}\n`;
}

// ---- Activity history (A1): P18/P19 ----

// W3 exactly: the rule about field names lists the later fields and the
// two functions have the generated W3 text.
const w3Exact = (w3) => {
  const rule = w3?.w3_fields_rule;
  return isRecord(rule) && rule.count === 1 && rule.validated === true && W3_FIELD_NAMES.every((n) => rule[n] === true)
    && Object.entries(W3_FUNCTION_MD5).every(([sig, md5]) => w3?.w3_two_functions?.[sig]?.md5 === md5.w3);
};
// Customers exactly as designed (the structure; its rows may be in use).
const CUSTOMER_EXACT_KEYS = Object.freeze(['c_tables', 'c_inquiry_column', 'c_inquiry_column_rights', 'c_policies', 'c_grants', 'c_public_grants',
  'c_functions', 'c_triggers', 'c_realtime', 'c_structure', 'c_acl']);

// Before A1 is even tried as a dry run: s is the result of
// sql/activity_snapshot.sql, cust of sql/customers_snapshot.sql, w3 of
// sql/w3_snapshot.sql. Every earlier stage must be there (W3 and Customers
// exactly), nothing of A1 yet, and what A1's own preflight requires must
// be in place. The state after the change is "not ready" (a second run
// stops here).
export function activityReadiness(s, cust, w3) {
  const problems = [];
  if (!isRecord(s) || !isRecord(s.a_order) || !isRecord(s.a_prereqs) || !isRecord(s.a_tables) || !isRecord(s.a_functions)) return ['the activity snapshot could not be read'];
  const o = s.a_order;
  if (o.migration_a !== true) problems.push('migration order: Migration A is not applied here');
  if (o.w1 !== true) problems.push('migration order: W1 is not applied here');
  if (o.w2_documents !== W2_ALL_KEYS.length) problems.push(`migration order: W2 is not applied here (${JSON.stringify(o.w2_documents ?? null)} website documents, expected ${W2_ALL_KEYS.length})`);
  if (o.projects !== 3) problems.push('migration order: Projects is not applied here (its three protected tables were not found)');
  if (o.project_website !== 2) problems.push('migration order: the project website side is not applied here (its two protected tables were not found)');
  if (o.customers !== CUSTOMER_TABLES.length || o.inquiry_customer_column !== true) problems.push('migration order: Customers is not applied here (its four tables or the inquiry column were not found)');
  if (!w3Exact(w3)) problems.push('migration order: W3 is not applied here exactly (the rule about field names or the two functions it replaces differ)');
  const want = customersExpected();
  const off = CUSTOMER_EXACT_KEYS.filter((k) => !isRecord(cust) || !isDeepStrictEqual(cust[k], want[k]));
  if (off.length) problems.push(`Customers is not exactly as designed here: ${off.join(', ')}`);
  if (Object.keys(s.a_tables).length) problems.push('public.activity_log already exists (A1 is applied, or partly)');
  if (s.a_rows?.activity_log !== null) problems.push(`activity records can already be counted: ${JSON.stringify(s.a_rows ?? null)}`);
  if (Object.keys(s.a_functions).length) problems.push(`an activity_* function already exists: ${Object.keys(s.a_functions).sort().join(', ')}`);
  if (!isDeepStrictEqual(s.a_triggers, [])) problems.push(`an activity_* trigger already exists: ${JSON.stringify(s.a_triggers ?? null)}`);
  if (!isDeepStrictEqual(s.a_checks, []) || !isDeepStrictEqual(s.a_policies, []) || !isDeepStrictEqual(s.a_grants, {})) problems.push('a rule, policy or right of the activity table already exists (or could not be read)');
  if (!isDeepStrictEqual(s.a_acl, { tables: {}, columns: {}, functions: {} })) problems.push(`a right on an A1 object already exists (or could not be read): ${JSON.stringify(s.a_acl ?? null).slice(0, 300)}`);
  const tt = s.a_table_triggers;
  if (!isRecord(tt) || !isDeepStrictEqual(Object.keys(tt).sort(), Object.keys(ACTIVITY_RECORDERS).sort()) || Object.values(tt).some((l) => !Array.isArray(l))) {
    problems.push('the trigger lists of the six tables could not be read');
  }
  const p = s.a_prereqs;
  if (p.owns_the_six !== true) problems.push('this session does not own all six tables that get a trigger: the change would be refused by its own preflight');
  if (p.bypassrls !== true) problems.push('this session may not bypass row-level security: the change would be refused by its own preflight');
  if (p.reads_sources !== true) problems.push('this session cannot read the website events, the inquiry history, customers or projects: the change would be refused by its own preflight');
  if (p.staff_readable !== true) problems.push('signed-in people cannot read their own staff profile');
  if (p.named_admin !== true) problems.push('there is no active administrator with a name: the A1 checks after the COMMIT need one');
  if (p.auth_uid_reads_claims !== true) problems.push('auth.uid() does not read request.jwt.claims: the history would recognise nobody');
  if (p.can_act_as !== true) problems.push('this session cannot act as the API roles, so the checks after the change could not run');
  if (!isRecord(s.a_data) || Object.keys(s.a_data).length === 0) problems.push('the stored rows could not be read');
  for (const k of ['a_other_tables', 'a_other_functions', 'a_other_relations']) if (typeof s[k]?.md5 !== 'string') problems.push(`${k} could not be read`);
  for (const [k, field] of [['a_roles', 'memberships'], ['a_schemas', 'default_rights']]) if (typeof s[k]?.[field] !== 'string') problems.push(`${k} could not be read`);
  return problems;
}

// The tables whose stored rows differ between two activity snapshots
// (counts and hashes only). An empty list: every stored row as before.
export function activityDataChanges(pre, post) {
  const changes = [];
  const a = pre?.activity?.a_data;
  const b = post?.activity?.a_data;
  if (!isRecord(a) || !isRecord(b)) return ['the stored rows could not be read'];
  for (const t of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!isDeepStrictEqual(a[t], b[t])) changes.push(`${t}: ${JSON.stringify(a[t] ?? null)} → ${JSON.stringify(b[t] ?? null)}`);
  }
  return changes;
}

// The trigger lists of the six tables afterwards: the ones before plus exactly their recorder.
export function activityTableTriggerProblems(before, after) {
  const problems = [];
  for (const [table, f] of Object.entries(ACTIVITY_RECORDERS)) {
    const a = before?.[table];
    const want = Array.isArray(a) ? [...a, `${f}:O`].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)) : null;
    if (!want || !isDeepStrictEqual(after?.[table], want)) problems.push(`the triggers of ${table} are not the ones before plus ${f}: ${JSON.stringify(after?.[table] ?? null)}`);
  }
  if (!isRecord(after) || Object.keys(after).length !== Object.keys(ACTIVITY_RECORDERS).length) problems.push('the trigger lists of the six tables could not be read afterwards');
  return problems;
}

// What the read-only snapshots around A1 must show. pre, post: { w1, w2,
// w3, customers, activity } taken right before and right after it. A
// second look from outside: the table, the ten functions and the eight
// triggers exactly as designed, one more trigger on each of the six
// tables, everything else as it was. The number of records afterwards is
// evidence only (recording starts at the COMMIT: a real staff action may
// already have written one).
export function judgeActivity(pre, post) {
  const problems = [...activityReadiness(pre?.activity, pre?.customers, pre?.w3).map((p) => `before the change: ${p}`)];
  const a = pre?.activity;
  const b = post?.activity;
  if (!isRecord(a) || !isRecord(b)) return [...problems, 'the activity snapshot after the change could not be read'];
  const unchanged = (before, after, keys) => {
    for (const k of keys) if (after?.[k] === undefined || !isDeepStrictEqual(before?.[k], after[k])) problems.push(`${k} differs from the state before A1 (or could not be read)`);
  };
  unchanged(a, b, ACTIVITY_GATE_UNCHANGED);
  unchanged(pre?.w1, post?.w1, ['V1', 'V2', 'V5', 'w1_execute', 'migration_a_execute', 'private_schema_access', 'w1_tables_rls']);
  unchanged(pre?.w2, post?.w2, ['w2_functions', 'w2_helper', 'w2_schema_create', 'w2_doc_lists']);
  unchanged(pre?.w3, post?.w3, ['w3_fields_rule', 'w3_two_functions', 'w3_memberships', 'w3_schema_rights']);
  // W2 counts the triggers of staff_profiles: exactly one more (the recorder).
  const t0 = pre?.w2?.w2_triggers;
  const t1 = post?.w2?.w2_triggers;
  const k = 'public.staff_profiles:O';
  if (!isRecord(t0) || !isRecord(t1) || !Number.isInteger(t0[k]) || !isDeepStrictEqual(t1, { ...t0, [k]: t0[k] + 1 })) problems.push(`w2_triggers: ${JSON.stringify(t1 ?? null)}, expected the ones before with one more on staff_profiles`);
  problems.push(...activityTableTriggerProblems(a.a_table_triggers, b.a_table_triggers));
  const want = activityExpected();
  for (const key of ACTIVITY_GATE_EXACT) {
    if (key === 'a_rows') continue;
    if (!isDeepStrictEqual(b[key], want[key])) problems.push(`${key} is not as designed: ${JSON.stringify(b[key] ?? null)}`.slice(0, 900));
  }
  if (!Number.isInteger(b.a_rows?.activity_log) || b.a_rows.activity_log < 0) problems.push(`the activity records could not be counted: ${JSON.stringify(b.a_rows ?? null)}`);
  return problems;
}

// What the A1 functional checks (sql/verify_activity.sql) must show. v:
// the result of that run; rowsBefore, rowsAfter: a_rows.activity_log right
// before and right after it (the checks keep nothing).
export const ACTIVITY_VERIFY_ERRORS = Object.freeze({
  paging: 'Invalid search or paging.',
  deniedTable: 'permission denied for table activity_log',
  deniedList: 'permission denied for function activity_list',
  triggersOnly: 'The activity history is written only by its triggers.',
  noChange: 'The activity history cannot be changed or deleted.',
  adminsOnly: 'Only active administrators can read the activity history.',
});
export function judgeActivityVerify(v, rowsBefore, rowsAfter) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  const people = val.va_people;
  if (!isRecord(people) || people.admin !== true || typeof people.staff !== 'boolean') return [...problems, `no active administrator to check with: ${JSON.stringify(people ?? null)}`];
  is('va_admin_project', { made: true, edited: 1 });
  is('va_admin_customer', { made: true, edited: 1 });
  is('va_admin_list', { project_created: 1, project_renamed: 1, project_status: 1, customer_created: 1, customer_renamed: 1, customer_archived: 1,
    current_names: true, actor_is_admin: true });
  is('va_admin_search', { project: 3, customer: 0 });
  is('va_server_rename', { rows: 1 });
  is('va_server_restore', { rows: 1 });
  is('va_direct', { rows: 1 });
  is('va_stored', { project: 4, customer: 3, staff: 2, no_labels: true, no_names: true, contacts_recorded: 0 });
  is('va_actors', { own_sign_in: true, header_admin: true, header_nobody: true, direct: true, staff_label_kept: true });
  is('va_name_back', { same: true });
  // Exactly the expected refusals, nothing else.
  const E = ACTIVITY_VERIFY_ERRORS;
  const wantErrors = [E.paging, E.deniedTable, E.deniedList, E.deniedTable, E.triggersOnly, E.noChange, E.noChange,
    ...(people.staff ? [E.adminsOnly] : []), E.adminsOnly, E.deniedList];
  if (!isDeepStrictEqual(v?.errors ?? [], wantErrors)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(wantErrors)}`.slice(0, 900));
  if (!Number.isInteger(rowsBefore) || rowsAfter !== rowsBefore) {
    problems.push(`activity records before the checks: ${JSON.stringify(rowsBefore ?? null)}, after them: ${JSON.stringify(rowsAfter ?? null)} (the checks keep nothing; if staff were working at that moment, the difference can be theirs: compare by hand)`);
  }
  return problems;
}

// Whether A1 is on the database, from an activity snapshot read after the
// change was tried (and, if that cannot be read, from what psql printed):
// 'yes', 'no' or 'unknown'.
export function activityCommitted(snapshot, applyStep) {
  const table = isRecord(snapshot?.a_tables) ? Object.keys(snapshot.a_tables).length : null;
  const triggers = Array.isArray(snapshot?.a_triggers) ? snapshot.a_triggers.length : null;
  if (table === 1 && triggers === ACTIVITY_TRIGGERS.length) return 'yes';
  if (table === 0 && triggers === 0) return 'no';
  if (table === null && applyStep?.exit === 0 && applyStep?.lastTag === 'COMMIT') return 'yes';
  return 'unknown';
}

// The report P19 writes (P19_RECOVERY.txt) whenever it stops after the
// change was started. It undoes nothing and changes no setting.
export function activityRecoveryReport({ when, committed, problems = [], records = null }) {
  const L = [];
  L.push('ACTIVITY HISTORY (A1): RECOVERY REPORT');
  L.push(`Written ${when} by tools/shared-db/apply.mjs. Nothing was undone automatically, no setting was changed, and nothing else will run.`);
  L.push('');
  L.push('What happened');
  if (committed === 'yes') L.push('- The A1 change IS COMMITTED on this database. A check that runs after the COMMIT did not pass.');
  else if (committed === 'no') L.push('- The A1 change was NOT committed: the database undid the whole transaction, so the database is as it was before.');
  else L.push('- It is NOT KNOWN whether the A1 change was committed (the connection or this program failed at that moment).');
  L.push('- What did not pass:');
  for (const p of problems.length ? problems : ['(no details recorded)']) L.push(`    ${String(p).slice(0, 600)}`);
  L.push('');
  L.push('Current state');
  if (committed === 'yes') {
    L.push(Number.isInteger(records) ? `- Activity records stored: ${records}.` : '- Activity records stored: could not be read.');
    L.push('- Recording has started: from the COMMIT on, every staff, project and customer change writes a record (in the same');
    L.push('  transaction as the change; if the record cannot be written, the change itself is refused).');
  }
  L.push('- The Activity tab stays switched OFF. This program never changes backend settings; ACTIVITY_ENABLED is off unless someone');
  L.push('  sets it in backend/.env. Do not change it.');
  L.push('');
  L.push('What to do now');
  L.push('- Do not run this program again and do not change the database by hand. Send this report and this results folder to Claude Code.');
  if (committed === 'yes') {
    L.push('- The owner decides between these (none of them runs on its own):');
    L.push('  1. Leave the change in place while the cause is found. The history can be read only by active administrators, through');
    L.push('     their own login, and only once ACTIVITY_ENABLED is switched on; nobody can write, change or delete it directly.');
    L.push('  2. Undo it with the reviewed rollback, backend/sql/a1_activity_log_rollback.sql. It refuses on its own as soon as ONE');
    L.push('     record exists, and records start with the first staff, project or customer change after the COMMIT, so this is');
    L.push('     possible only very soon. It must run BEFORE any W1, P1, P2 or C1 rollback. Only with the owner\'s separate approval,');
    L.push('     as a dry run first.');
    L.push('  3. A separately reviewed and approved correction, if the cause is in the change itself.');
  } else if (committed === 'no') {
    L.push('- Nothing needs undoing. Look at the cause with Claude Code before any new attempt (it needs the owner\'s approval again).');
  } else {
    L.push('- First find out, without changing anything: Claude Code reads this folder; a new start with --from=P18 only reads in its');
    L.push('  readiness check and stops there if A1 is on the database. Then decide as for a committed change.');
  }
  L.push('');
  L.push('Evidence in this folder: phase-P19.json, P19_activity_apply.log, the P19_*.out.txt and *.err.txt files and the exports.');
  return `${L.join('\n')}\n`;
}

// ---- Inquiry email (M2): P20/P21 ----

// A1 exactly as designed (the structure; its records may be in use).
const ACTIVITY_EXACT_KEYS = Object.freeze(ACTIVITY_GATE_EXACT.filter((k) => k !== 'a_rows'));

// Before M2 is even tried as a dry run: s is the result of
// sql/m2_snapshot.sql, act of sql/activity_snapshot.sql, cust of
// sql/customers_snapshot.sql, w3 of sql/w3_snapshot.sql. Every earlier
// stage must be there (W3, Customers and A1 exactly), nothing of M2 yet,
// the three tables it changes in their state before it, and what M2's own
// preflight requires in place. The state after the change is "not ready"
// (a second run stops here).
// Customers as it must be once A1 is there too: A1 adds one recorder
// trigger on customers and on customer_contacts, which also changes the
// built-structure hash of the four tables (measured in the rehearsal of
// 2026-12-17 after A1; nothing else of Customers changes).
export const CUSTOMER_STRUCTURE_AFTER_A1 = Object.freeze({ tables: 'f5a8b2c43c1e0b70f43f7e5dae12f359' });
export function customersExpectedAfterA1() {
  const want = customersExpected();
  const recorders = ['customers', 'customer_contacts'].map((t) => `${t}:${ACTIVITY_RECORDERS[t]}:O`);
  want.c_triggers = [...want.c_triggers, ...recorders].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  want.c_structure = { ...want.c_structure, ...CUSTOMER_STRUCTURE_AFTER_A1 };
  return want;
}
export function m2Readiness(s, act, cust, w3) {
  const problems = [];
  if (!isRecord(s) || !isRecord(s.m_order) || !isRecord(s.m_prereqs) || !isRecord(s.m_tables) || !isRecord(s.m_functions) || !isRecord(s.m_altered)) {
    return ['the M2 snapshot could not be read'];
  }
  const o = s.m_order;
  if (o.migration_a !== true) problems.push('migration order: Migration A is not applied here');
  if (o.w1 !== true) problems.push('migration order: W1 is not applied here');
  if (o.w2_documents !== W2_ALL_KEYS.length) problems.push(`migration order: W2 is not applied here (${JSON.stringify(o.w2_documents ?? null)} website documents, expected ${W2_ALL_KEYS.length})`);
  if (o.projects !== 3) problems.push('migration order: Projects is not applied here (its three protected tables were not found)');
  if (o.project_website !== 2) problems.push('migration order: the project website side is not applied here (its two protected tables were not found)');
  if (o.customers !== CUSTOMER_TABLES.length || o.inquiry_customer_column !== true) problems.push('migration order: Customers is not applied here (its four tables or the inquiry column were not found)');
  if (o.activity !== true || o.activity_triggers !== ACTIVITY_TRIGGERS.length) problems.push('migration order: the activity history (A1) is not applied here (its table or its eight triggers were not found)');
  if (!w3Exact(w3)) problems.push('migration order: W3 is not applied here exactly (the rule about field names or the two functions it replaces differ)');
  const wantC = customersExpectedAfterA1();
  const offC = CUSTOMER_EXACT_KEYS.filter((k) => !isRecord(cust) || !isDeepStrictEqual(cust[k], wantC[k]));
  if (offC.length) problems.push(`Customers is not exactly as designed here: ${offC.join(', ')}`);
  const wantA = activityExpected();
  const offA = ACTIVITY_EXACT_KEYS.filter((k) => !isRecord(act) || !isDeepStrictEqual(act[k], wantA[k]));
  if (offA.length) problems.push(`the activity history (A1) is not exactly as designed here: ${offA.join(', ')}`);
  // Nothing of M2 yet.
  if (Object.keys(s.m_tables).length) problems.push(`an M2 table already exists: ${Object.keys(s.m_tables).sort().join(', ')} (M2 is applied, or partly)`);
  if (!isRecord(s.m_rows) || M2_NEW_TABLES.some((t) => s.m_rows[t] !== null)) problems.push(`rows of the M2 tables can already be counted: ${JSON.stringify(s.m_rows ?? null)}`);
  if (Object.keys(s.m_functions).length) problems.push(`an M2 function already exists: ${Object.keys(s.m_functions).sort().join(', ')}`);
  if (!isDeepStrictEqual(s.m_triggers, []) || !isDeepStrictEqual(s.m_checks, []) || !isDeepStrictEqual(s.m_policies, []) || !isDeepStrictEqual(s.m_grants, {})) {
    problems.push('a trigger, rule, policy or right of an M2 table already exists (or could not be read)');
  }
  if (!isDeepStrictEqual(s.m_acl, { tables: {}, columns: {}, functions: {} })) problems.push(`a right on an M2 object already exists (or could not be read): ${JSON.stringify(s.m_acl ?? null).slice(0, 300)}`);
  if (!isRecord(s.m_new_values) || M2_ALTERED_TABLES.some((t) => s.m_new_values[t] !== null)) problems.push(`a new M2 column already exists: ${JSON.stringify(s.m_new_values ?? null)}`);
  // The three tables it changes: there, and in their state before M2.
  for (const [table, d] of Object.entries(M2_ALTERED_DELTA)) {
    const t = s.m_altered[table];
    if (!isRecord(t) || !isRecord(t.columns) || !isRecord(t.constraints) || !isRecord(t.indexes) || typeof t.kept !== 'string') {
      problems.push(`${table} could not be read`);
      continue;
    }
    const cols = Object.keys(d.columns).filter((c) => c in t.columns && c !== 'gmail_attachment_id');
    if (cols.length) problems.push(`${table} already has the column(s) ${cols.join(', ')}`);
    if ('gmail_attachment_id' in d.columns && !String(t.columns.gmail_attachment_id ?? '').startsWith('text|true|')) problems.push(`${table}.gmail_attachment_id is not a required text column`);
    const rules = Object.keys(d.constraints).filter((c) => c in t.constraints && !d.constraints_drop.includes(c));
    if (rules.length) problems.push(`${table} already has the rule(s) or key(s) ${rules.join(', ')}`);
    const missing = d.constraints_drop.filter((c) => !(c in t.constraints));
    if (missing.length) problems.push(`${table} does not have the rule(s) M2 replaces: ${missing.join(', ')}`);
    const idx = Object.keys(d.indexes).filter((i) => i in t.indexes);
    if (idx.length) problems.push(`${table} already has the index(es) ${idx.join(', ')}`);
  }
  if (Object.keys(s.m_altered).length !== M2_ALTERED_TABLES.length) problems.push('not exactly the three tables M2 changes were read');
  const p = s.m_prereqs;
  if (p.owns_the_three !== true) problems.push('this session does not own the three tables M2 changes: the change would be refused by its own preflight');
  if (p.bypassrls !== true) problems.push('this session may not bypass row-level security: the change would be refused by its own preflight');
  if (p.roles !== true) problems.push('braunwork_function_owner, service_role or authenticated is missing: the change would be refused by its own preflight');
  if (p.migration_a_functions !== true) problems.push('the Migration A confirmation functions are not as expected: the change would be refused by its own preflight');
  if (p.gmail_tables !== true) problems.push('the inquiry or Gmail reply tables are missing');
  if (p.staff_readable !== true) problems.push('signed-in people cannot read their own staff profile');
  if (p.active_admin !== true) problems.push('there is no active administrator: the M2 checks after the COMMIT need one');
  if (p.auth_uid_reads_claims !== true) problems.push('auth.uid() does not read request.jwt.claims: the staff functions would recognise nobody');
  if (p.can_act_as !== true) problems.push('this session cannot act as the API roles, so the checks after the change could not run');
  if (!isRecord(s.m_data) || Object.keys(s.m_data).length === 0) problems.push('the stored rows could not be read');
  for (const k of ['m_other_tables', 'm_other_functions', 'm_other_relations']) if (typeof s[k]?.md5 !== 'string') problems.push(`${k} could not be read`);
  for (const [k, field] of [['m_roles', 'memberships'], ['m_schemas', 'default_rights']]) if (typeof s[k]?.[field] !== 'string') problems.push(`${k} could not be read`);
  return problems;
}

// The tables whose stored rows differ between two M2 snapshots (counts and
// hashes only; the three changed tables without the new columns). An empty
// list: every stored row as before.
export function m2DataChanges(pre, post) {
  const changes = [];
  const a = pre?.m2?.m_data;
  const b = post?.m2?.m_data;
  if (!isRecord(a) || !isRecord(b)) return ['the stored rows could not be read'];
  for (const t of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!isDeepStrictEqual(a[t], b[t])) changes.push(`${t}: ${JSON.stringify(a[t] ?? null)} → ${JSON.stringify(b[t] ?? null)}`);
  }
  return changes;
}

// What the read-only snapshots around M2 must show. pre, post: { w1, w2,
// w3, customers, activity, m2 } taken right before and right after it. A
// second look from outside: the five tables and thirteen functions exactly
// as designed, the three changed tables exactly "before + the designed
// changes", everything else as it was. The row counts of the new tables
// afterwards are evidence only.
export function judgeM2(pre, post) {
  const problems = [...m2Readiness(pre?.m2, pre?.activity, pre?.customers, pre?.w3).map((p) => `before the change: ${p}`)];
  const a = pre?.m2;
  const b = post?.m2;
  if (!isRecord(a) || !isRecord(b)) return [...problems, 'the M2 snapshot after the change could not be read'];
  const unchanged = (before, after, keys, what) => {
    for (const k of keys) if (after?.[k] === undefined || !isDeepStrictEqual(before?.[k], after[k])) problems.push(`${what ? `${what} ` : ''}${k} differs from the state before M2 (or could not be read)`);
  };
  unchanged(a, b, M2_GATE_UNCHANGED);
  unchanged(pre?.w1, post?.w1, ['V1', 'V2', 'V5', 'w1_execute', 'migration_a_execute', 'private_schema_access', 'w1_tables_rls']);
  unchanged(pre?.w2, post?.w2, ['w2_functions', 'w2_helper', 'w2_schema_create', 'w2_doc_lists', 'w2_triggers']);
  unchanged(pre?.w3, post?.w3, ['w3_fields_rule', 'w3_two_functions', 'w3_memberships', 'w3_schema_rights']);
  unchanged(pre?.customers, post?.customers, CUSTOMER_EXACT_KEYS, 'Customers');
  unchanged(pre?.activity, post?.activity, [...ACTIVITY_EXACT_KEYS, 'a_table_triggers'], 'A1');
  const wantAltered = m2AlteredAfter(a.m_altered);
  if (!wantAltered || !isDeepStrictEqual(b.m_altered, wantAltered)) {
    const off = wantAltered && isRecord(b.m_altered) ? Object.keys(wantAltered).filter((t) => !isDeepStrictEqual(b.m_altered[t], wantAltered[t])) : ['(could not be read)'];
    problems.push(`the three changed tables are not "before + the designed changes": ${off.join(', ')}`);
  }
  const want = m2Expected();
  for (const key of M2_GATE_EXACT) {
    if (key === 'm_rows') continue;
    if (!isDeepStrictEqual(b[key], want[key])) problems.push(`${key} is not as designed: ${JSON.stringify(b[key] ?? null)}`.slice(0, 900));
  }
  if (!isRecord(b.m_rows) || M2_NEW_TABLES.some((t) => !Number.isInteger(b.m_rows[t]) || b.m_rows[t] < 0)) problems.push(`the rows of the new tables could not be counted: ${JSON.stringify(b.m_rows ?? null)}`);
  return problems;
}

// What the M2 functional checks (sql/verify_m2.sql) must show. v: the
// result of that run; rowsBefore, rowsAfter: m_rows right before and right
// after it (the checks keep nothing).
export const M2_VERIFY_ERRORS = Object.freeze({
  deniedRegister: 'permission denied for function register_inquiry_reply_code',
  adminsOnly: 'Administrator access is required',
  deniedInbound: 'permission denied for table inbound_emails',
  decided: 'This email was already decided',
  deniedReserve: 'permission denied for function reserve_email_reply',
});
export function judgeM2Verify(v, rowsBefore, rowsAfter) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  const people = val.vm_people;
  if (!isRecord(people) || people.admin !== true || typeof people.staff !== 'boolean') return [...problems, `no active administrator to check with: ${JSON.stringify(people ?? null)}`];
  is('vm_existing', { messages: 0, attachments: 0, jobs: 0 });
  is('vm_register', { done: true });
  is('vm_received', { attached: true, new: true, its_inquiry: true, held: true, held_without_inquiry: true, held_reason: 'unknown_code', message_resend: true });
  is('vm_admin_reads', { rows: 2 });
  if (people.staff) is('vm_staff_reads', { rows: 0 });
  else if (val.vm_staff_reads !== undefined) problems.push('vm_staff_reads appeared without a staff member');
  is('vm_reject', { no_message: true });
  is('vm_event', { first: true });
  is('vm_event_again', { second: false });
  is('vm_admin_events', { rows: 1 });
  is('vm_reserve', { status: 'sending', new: true });
  is('vm_stored', { inbound_messages: 1, outbound_messages: 1, attempt_sent: true, rejected: true });
  // Exactly the expected refusals, nothing else.
  const E = M2_VERIFY_ERRORS;
  const wantErrors = [E.deniedRegister, ...(people.staff ? [E.adminsOnly] : []), E.deniedInbound, E.decided, E.deniedReserve];
  if (!isDeepStrictEqual(v?.errors ?? [], wantErrors)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(wantErrors)}`.slice(0, 900));
  if (!isRecord(rowsBefore) || !isDeepStrictEqual(rowsAfter, rowsBefore)) {
    problems.push(`rows of the new tables before the checks: ${JSON.stringify(rowsBefore ?? null)}, after them: ${JSON.stringify(rowsAfter ?? null)} (the checks keep nothing)`);
  }
  return problems;
}

// The schema export after M2 compared with the one before: exactly the
// pinned lines may disappear (each once) and exactly the rehearsal's
// number of lines may appear.
export function m2SchemaDiffProblems(beforeText, afterText, expected = M2_SCHEMA_DIFF) {
  if (!beforeText || !afterText) return ['the schema exports before and after M2 could not be compared line by line'];
  const count = (text) => { const m = new Map(); for (const l of String(text).split('\n')) m.set(l, (m.get(l) ?? 0) + 1); return m; };
  const a = count(beforeText);
  const b = count(afterText);
  const removed = [];
  for (const [l, n] of a) for (let i = (b.get(l) ?? 0); i < n; i += 1) removed.push(l);
  let added = 0;
  for (const [l, n] of b) added += Math.max(0, n - (a.get(l) ?? 0));
  const problems = [];
  const want = [...expected.removed].sort();
  const got = [...removed].sort();
  if (!isDeepStrictEqual(got, want)) problems.push(`the schema export lost other lines than the designed ones: ${JSON.stringify(got).slice(0, 600)}`);
  if (added !== expected.added) problems.push(`the schema export gained ${added} lines, the rehearsal ${expected.added}`);
  return problems;
}

// Whether M2 is on the database, from an M2 snapshot read after the change
// was tried (and, if that cannot be read, from what psql printed):
// 'yes', 'no' or 'unknown'.
export function m2Committed(snapshot, applyStep) {
  const tables = isRecord(snapshot?.m_tables) ? Object.keys(snapshot.m_tables).length : null;
  const functions = isRecord(snapshot?.m_functions) ? Object.keys(snapshot.m_functions).length : null;
  if (tables === M2_NEW_TABLES.length && functions === Object.keys(M2_FUNCTIONS).length) return 'yes';
  if (tables === 0 && functions === 0) return 'no';
  if (tables === null && applyStep?.exit === 0 && applyStep?.lastTag === 'COMMIT') return 'yes';
  return 'unknown';
}

// The report P21 writes (P21_RECOVERY.txt) whenever it stops after the
// change was started. It undoes nothing and changes no setting.
export function m2RecoveryReport({ when, committed, problems = [], rows = null }) {
  const L = [];
  L.push('INQUIRY EMAIL (M2): RECOVERY REPORT');
  L.push(`Written ${when} by tools/shared-db/apply.mjs. Nothing was undone automatically, no setting was changed, and nothing else will run.`);
  L.push('');
  L.push('What happened');
  if (committed === 'yes') L.push('- The M2 change IS COMMITTED on this database. A check that runs after the COMMIT did not pass.');
  else if (committed === 'no') L.push('- The M2 change was NOT committed: the database undid the whole transaction, so the database is as it was before.');
  else L.push('- It is NOT KNOWN whether the M2 change was committed (the connection or this program failed at that moment).');
  L.push('- What did not pass:');
  for (const p of problems.length ? problems : ['(no details recorded)']) L.push(`    ${String(p).slice(0, 600)}`);
  L.push('');
  L.push('Current state');
  if (committed === 'yes') {
    L.push(isRecord(rows) ? `- Rows in the new tables: ${JSON.stringify(rows)}.` : '- Rows in the new tables: could not be read.');
    L.push('- Nothing uses the new tables, columns or functions yet: the backend sends and reads inquiry email through Gmail until');
    L.push('  EMAIL_PROVIDER=resend is set in backend/.env, and only the owner does that (plan step 9).');
  }
  L.push('- This program never changes backend settings. Do not set EMAIL_PROVIDER.');
  L.push('');
  L.push('What to do now');
  L.push('- Do not run this program again and do not change the database by hand. Send this report and this results folder to Claude Code.');
  if (committed === 'yes') {
    L.push('- The owner decides between these (none of them runs on its own):');
    L.push('  1. Leave the change in place while the cause is found. With Gmail still the provider, nothing writes to it.');
    L.push('  2. Undo it with the reviewed rollback, backend/sql/m2_inquiry_email_rollback.sql. It refuses on its own once any new row');
    L.push('     or provider value exists. It must run BEFORE any A1, C1, P2, P1 or W1 rollback. Only with the owner\'s separate approval,');
    L.push('     as a dry run first.');
    L.push('  3. A separately reviewed and approved correction, if the cause is in the change itself.');
  } else if (committed === 'no') {
    L.push('- Nothing needs undoing. Look at the cause with Claude Code before any new attempt (it needs the owner\'s approval again).');
  } else {
    L.push('- First find out, without changing anything: Claude Code reads this folder; a new start with --from=P20 only reads in its');
    L.push('  readiness check and stops there if M2 is on the database. Then decide as for a committed change.');
  }
  L.push('');
  L.push('Evidence in this folder: phase-P21.json, P21_m2_apply.log, the P21_*.out.txt and *.err.txt files and the exports.');
  return `${L.join('\n')}\n`;
}

// The first connection decides whether anything else is tried: a failed
// sign-in is never repeated by this program (Supabase blocks an address for
// a while after repeated wrong passwords). The text comes from psql and
// names at most the host and the user, never the password.
export function firstConnectionProblem(pre) {
  if (pre?.status === 0 && pre.values?.identity) return null;
  const detail = pre?.errors?.length ? pre.errors.join(' | ') : pre?.timeout ? `no answer (${pre.timeout})` : 'no details; see P0_preflight.err.txt';
  const signIn = /authentication|SASL|circuit breaker/i.test(detail);
  return `could not read the database (psql exit ${pre?.status}: ${detail})${signIn
    ? '. The database password was not accepted: do not try again several times in a row, tell Claude Code first' : ''}`;
}

// ---- Build Journey (P3): P22/P23 ----

// The one function P3 replaces, with the hash of its text before (P2) and
// after (P3), as the two SQL files hold them (a test recomputes both).
export const JOURNEY_FUNCTION = 'braunwork_private.project_website_stamp()';
export const JOURNEY_FUNCTION_MD5 = Object.freeze({ p2: 'b6c235ca6a28706e50ce28e691bc4312', p3: 'ef39b60f78dc82e67227ea31e186255c' });
// How many lines of the schema export the change removes and adds (lines of
// that function only; from the rehearsals of 2026-12-23).
export const JOURNEY_SCHEMA_DIFF = Object.freeze({ removed: 2, added: 27 });
// What a snapshot after the change must show exactly as before it.
const JOURNEY_UNCHANGED = Object.freeze(['j_other_functions', 'j_tables', 'j_roles', 'j_memberships', 'j_schema_rights', 'j_leftovers']);
const JOURNEY_FUNCTION_SETTINGS = Object.freeze(['owner', 'acl', 'config', 'security_definer', 'search_path_empty', 'volatility', 'returns', 'arguments', 'api_roles_may_call', 'triggers']);

// What must hold for the function whatever its text is: owned by postgres,
// the caller's rights, an empty search path, callable by no API role, and
// used by the one trigger on the drafts.
function journeyFunctionProblems(f) {
  if (!isRecord(f) || f.count !== 1) return ['the check of a project\'s website draft was not found (the project website side is not applied)'];
  const problems = [];
  if (f.owner !== 'postgres') problems.push(`the function is owned by ${f.owner}, not postgres`);
  if (f.security_definer !== false || f.search_path_empty !== true || f.volatility !== 'v' || f.returns !== 'trigger' || f.arguments !== 0) problems.push('the settings of the function are not the designed ones');
  if (f.api_roles_may_call !== false) problems.push('an API role may call the function directly');
  if (!isDeepStrictEqual(f.triggers, ['public.project_website:project_website_stamp:O'])) problems.push(`the function is not used by exactly the one draft trigger: ${JSON.stringify(f.triggers ?? null)}`);
  return problems;
}

// Before the change is even tried as a dry run: s is the result of
// sql/journey_snapshot.sql. The function must have exactly its P2 text, no
// stored draft or published copy may have a journey, and every stored one
// must have exactly the seven fields. The state after the change is "not
// ready" (a second run stops here).
export function journeyReadiness(s) {
  if (!isRecord(s) || !isRecord(s.j_function) || !isRecord(s.j_rows) || !isRecord(s.j_uses) || !isRecord(s.j_shapes)) return ['the Build Journey snapshot could not be read'];
  const problems = journeyFunctionProblems(s.j_function);
  if (s.j_function.md5 === JOURNEY_FUNCTION_MD5.p3) problems.push('the Build Journey is already applied (the function has its P3 text)');
  else if (s.j_function.count === 1 && s.j_function.md5 !== JOURNEY_FUNCTION_MD5.p2) problems.push('the function does not have its P2 text');
  if (s.j_uses.drafts !== 0 || s.j_uses.published !== 0) problems.push(`stored rows that already have a journey: ${JSON.stringify(s.j_uses)}`);
  if (!Number.isInteger(s.j_rows.drafts) || !Number.isInteger(s.j_rows.published) || s.j_shapes.drafts !== s.j_rows.drafts || s.j_shapes.published !== s.j_rows.published) {
    problems.push(`a stored draft or published copy does not have exactly the seven fields: ${JSON.stringify({ rows: s.j_rows, shapes: s.j_shapes })}`);
  }
  if (s.j_leftovers?.count !== 0) problems.push('a table named p3_selftest exists');
  for (const k of JOURNEY_UNCHANGED) if (s[k] === undefined) problems.push(`${k} could not be read`);
  if (!isRecord(s.j_data) || Object.keys(s.j_data).length === 0) problems.push('the stored rows could not be read');
  return problems;
}

// Evidence: the tables whose stored rows differ between two snapshots
// (counts and hashes only). The change itself writes no row; people may be
// working while it runs.
export function journeyDataChanges(pre, post) {
  const a = pre?.j_data;
  const b = post?.j_data;
  if (!isRecord(a) || !isRecord(b)) return ['the stored rows could not be read'];
  const changes = [];
  for (const t of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!isDeepStrictEqual(a[t], b[t])) changes.push(`${t}: ${JSON.stringify(a[t] ?? null)} → ${JSON.stringify(b[t] ?? null)}`);
  }
  return changes;
}

// Is the change on the database? Told by the text of the function alone.
export function journeyCommitted(s) {
  const md5 = s?.j_function?.md5;
  return md5 === JOURNEY_FUNCTION_MD5.p3 ? 'yes' : md5 === JOURNEY_FUNCTION_MD5.p2 ? 'no' : 'unknown';
}

// What the read-only snapshots around the change must show (pre, post: the
// results of sql/journey_snapshot.sql right before and right after it). A
// second look from outside: the function has the P3 text of the file with
// owner, rights, settings and trigger as before; every other function,
// every table, the roles and the schema rights are as they were; every
// stored draft and published copy still has the fields the rules allow.
// (The stored rows themselves are compared as evidence, journeyDataChanges.)
export function judgeJourney(pre, post) {
  const problems = journeyReadiness(pre).map((p) => `before the change: ${p}`);
  if (!isRecord(post) || !isRecord(post.j_function)) return [...problems, 'the Build Journey snapshot after the change could not be read'];
  problems.push(...journeyFunctionProblems(post.j_function));
  if (post.j_function.md5 !== JOURNEY_FUNCTION_MD5.p3) problems.push('the function does not have the P3 text of the file');
  for (const k of JOURNEY_FUNCTION_SETTINGS) if (!isDeepStrictEqual(pre?.j_function?.[k], post.j_function[k])) problems.push(`the function's ${k} changed`);
  for (const k of JOURNEY_UNCHANGED) if (post[k] === undefined || !isDeepStrictEqual(pre?.[k], post[k])) problems.push(`${k} differs from the state before the change (or could not be read)`);
  if (!isRecord(post.j_rows) || !isRecord(post.j_shapes) || post.j_shapes.drafts !== post.j_rows.drafts || post.j_shapes.published !== post.j_rows.published) {
    problems.push('a stored draft or published copy does not have the fields the rules allow (or could not be read)');
  }
  return problems;
}

// What the functional checks of the journey (sql/verify_journey.sql) must
// show. v: the result of that run; before, after: j_data of the snapshots
// taken right before and right after it (nothing may be kept: the four
// project tables hold as many rows as before).
export const JOURNEY_VERIFY_ERRORS = Object.freeze({
  shape: 'The website details of the project are invalid.',
  notTheDraft: 'Only the saved draft of a project can be published.',
  photoOnWebsite: 'This photo is shown on the website.',
  deniedDrafts: 'permission denied for table project_website',
});
export const JOURNEY_VERIFY_TABLES = Object.freeze(['public.project_photos', 'public.project_published', 'public.project_website', 'public.projects']);
export function judgeJourneyVerify(v, before, after) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  if (val.vj_people?.admin !== true) return [...problems, `no active administrator to check with: ${JSON.stringify(val.vj_people ?? null)}`];
  is('vj_photos', { rows: 5 });
  is('vj_plain_draft', { rows: 1, creator_is_caller: true, seven_fields: true });
  is('vj_journey_saved', { rows: 1, editor_is_caller: true, eight_fields: true, as_sent: true });
  is('vj_draft_kept', { rows: 1, journey_as_sent: true });
  is('vj_publish', { rows: 1, publisher_is_caller: true, journey_as_sent: true });
  is('vj_other_photo_removed', { rows: 1 });
  is('vj_service_read', { rows: 1, eight_fields: true, five_places: true, places_are_chosen_photos: true });
  is('vj_journey_removed', { rows: 1, seven_fields: true });
  is('vj_published_without', { rows: 1, seven_fields: true });
  is('vj_rows_inside', { own_drafts: 1, own_published: 1, own_with_journey: 0 });
  if ('vj_service_drafts' in val) problems.push('vj_service_drafts: the service key was allowed to read the drafts');
  // Exactly the expected refusals, nothing else: nine wrong journeys, a
  // publish that is not the saved draft, the photo guard, the closed drafts.
  const E = JOURNEY_VERIFY_ERRORS;
  const want = [...Array.from({ length: 9 }, () => E.shape), E.notTheDraft, E.photoOnWebsite, E.deniedDrafts];
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of JOURNEY_VERIFY_TABLES) {
    if (!Number.isInteger(before?.[t]?.rows) || before[t].rows !== after?.[t]?.rows) problems.push(`${t} does not hold as many rows as before the checks: ${JSON.stringify(before?.[t]?.rows ?? null)} → ${JSON.stringify(after?.[t]?.rows ?? null)}`);
  }
  return problems;
}

// ---- Build Journey switch and descriptions (P4): P24/P25 ----

// The same one function again (JOURNEY_FUNCTION), with the hash of its text
// before (P3) and after (P4), as the SQL files hold them (a test recomputes
// both).
export const JOURNEY_NOTES_FUNCTION_MD5 = Object.freeze({ p3: JOURNEY_FUNCTION_MD5.p3, p4: '33a56a9055996debe4a6d7df319e324a' });
// How many lines of the schema export the change removes and adds (lines of
// that function only; from the rehearsal of 2026-12-23).
export const JOURNEY_NOTES_SCHEMA_DIFF = Object.freeze({ removed: 11, added: 32 });

// Before the change is even tried as a dry run: s is the result of
// sql/journey_notes_snapshot.sql. The function must have exactly its P3
// text, and NO stored draft or published copy may have a journey: a journey
// in the earlier form (the five places only) would no longer be valid, and
// this change never rewrites a stored row. The state after the change is
// "not ready" (a second run stops here).
export function journeyNotesReadiness(s) {
  if (!isRecord(s) || !isRecord(s.j_function) || !isRecord(s.j_rows) || !isRecord(s.j_uses) || !isRecord(s.j_shapes)) return ['the Build Journey snapshot could not be read'];
  const problems = journeyFunctionProblems(s.j_function);
  const md5 = s.j_function.md5;
  if (md5 === JOURNEY_NOTES_FUNCTION_MD5.p4) problems.push('the switch and the descriptions of the Build Journey are already applied (the function has its P4 text)');
  else if (md5 === JOURNEY_FUNCTION_MD5.p2) problems.push('the Build Journey (P3) is not applied here (the function has its P2 text)');
  else if (s.j_function.count === 1 && md5 !== JOURNEY_NOTES_FUNCTION_MD5.p3) problems.push('the function does not have its P3 text');
  if (s.j_uses.drafts !== 0 || s.j_uses.published !== 0) {
    problems.push(`stored rows that have a journey in the earlier form (take it out on the project's Website tab first; it is chosen again afterwards): ${JSON.stringify(s.j_uses)}`);
  }
  if (!Number.isInteger(s.j_rows.drafts) || !Number.isInteger(s.j_rows.published) || s.j_shapes.drafts !== s.j_rows.drafts || s.j_shapes.published !== s.j_rows.published) {
    problems.push(`a stored draft or published copy does not have exactly the seven fields: ${JSON.stringify({ rows: s.j_rows, shapes: s.j_shapes })}`);
  }
  if (s.j_leftovers?.count !== 0) problems.push('a table named p3_selftest or p4_selftest exists');
  for (const k of JOURNEY_UNCHANGED) if (s[k] === undefined) problems.push(`${k} could not be read`);
  if (!isRecord(s.j_data) || Object.keys(s.j_data).length === 0) problems.push('the stored rows could not be read');
  return problems;
}

// Is the change on the database? Told by the text of the function alone.
export function journeyNotesCommitted(s) {
  const md5 = s?.j_function?.md5;
  return md5 === JOURNEY_NOTES_FUNCTION_MD5.p4 ? 'yes' : md5 === JOURNEY_NOTES_FUNCTION_MD5.p3 ? 'no' : 'unknown';
}

// What the read-only snapshots around the change must show (pre, post: the
// results of sql/journey_notes_snapshot.sql right before and right after
// it). A second look from outside: the function has the P4 text of the file
// with owner, rights, settings and trigger as before; every other function,
// every table, the roles and the schema rights are as they were; every
// stored draft and published copy still has the fields the rules allow.
// (That no journey in the earlier form was saved while the change ran is
// checked by the file itself, under its lock on the two tables. The stored
// rows themselves are compared as evidence, journeyDataChanges.)
export function judgeJourneyNotes(pre, post) {
  const problems = journeyNotesReadiness(pre).map((p) => `before the change: ${p}`);
  if (!isRecord(post) || !isRecord(post.j_function)) return [...problems, 'the Build Journey snapshot after the change could not be read'];
  problems.push(...journeyFunctionProblems(post.j_function));
  if (post.j_function.md5 !== JOURNEY_NOTES_FUNCTION_MD5.p4) problems.push('the function does not have the P4 text of the file');
  for (const k of JOURNEY_FUNCTION_SETTINGS) if (!isDeepStrictEqual(pre?.j_function?.[k], post.j_function[k])) problems.push(`the function's ${k} changed`);
  for (const k of JOURNEY_UNCHANGED) if (post[k] === undefined || !isDeepStrictEqual(pre?.[k], post[k])) problems.push(`${k} differs from the state before the change (or could not be read)`);
  if (!isRecord(post.j_rows) || !isRecord(post.j_shapes) || post.j_shapes.drafts !== post.j_rows.drafts || post.j_shapes.published !== post.j_rows.published) {
    problems.push('a stored draft or published copy does not have the fields the rules allow (or could not be read)');
  }
  return problems;
}

// What the functional checks of the switch and the descriptions
// (sql/verify_journey_notes.sql) must show. v: the result of that run;
// before, after: j_data of the snapshots taken right before and right after
// it (nothing may be kept: the four project tables hold as many rows as
// before). The refusals have the same four texts as in P3.
export const JOURNEY_NOTES_VERIFY_REFUSED_SHAPES = 15;
export function judgeJourneyNotesVerify(v, before, after) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  if (val.vj_people?.admin !== true) return [...problems, `no active administrator to check with: ${JSON.stringify(val.vj_people ?? null)}`];
  is('vj_photos', { rows: 5 });
  is('vj_plain_draft', { rows: 1, creator_is_caller: true, seven_fields: true });
  is('vj_journey_saved', { rows: 1, editor_is_caller: true, eight_fields: true, as_sent: true });
  is('vj_draft_kept', { rows: 1, journey_as_sent: true });
  is('vj_publish', { rows: 1, publisher_is_caller: true, journey_as_sent: true });
  is('vj_other_photo_removed', { rows: 1 });
  is('vj_service_read', { rows: 1, eight_fields: true, seven_keys: true, four_descriptions: true, switched_on: true, places_are_chosen_photos: true });
  is('vj_switched_off', { rows: 1, eight_fields: true, switched_off: true, rest_as_sent: true });
  is('vj_published_off', { rows: 1, switched_off: true });
  is('vj_journey_removed', { rows: 1, seven_fields: true });
  is('vj_published_without', { rows: 1, seven_fields: true });
  is('vj_rows_inside', { own_drafts: 1, own_published: 1, own_with_journey: 0 });
  if ('vj_service_drafts' in val) problems.push('vj_service_drafts: the service key was allowed to read the drafts');
  // Exactly the expected refusals, nothing else: fifteen wrong journeys
  // (the earlier form among them), a publish that is not the saved draft,
  // the photo guard, the closed drafts.
  const E = JOURNEY_VERIFY_ERRORS;
  const want = [...Array.from({ length: JOURNEY_NOTES_VERIFY_REFUSED_SHAPES }, () => E.shape), E.notTheDraft, E.photoOnWebsite, E.deniedDrafts];
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of JOURNEY_VERIFY_TABLES) {
    if (!Number.isInteger(before?.[t]?.rows) || before[t].rows !== after?.[t]?.rows) problems.push(`${t} does not hold as many rows as before the checks: ${JSON.stringify(before?.[t]?.rows ?? null)} → ${JSON.stringify(after?.[t]?.rows ?? null)}`);
  }
  return problems;
}

// ---- W4, further pictures of services and materials: P26/P27 ----

// The two functions W4 replaces, with the hash of their text before (the
// generated W3 text) and after (the generated W4 text); the 13 field names
// it adds to the Photos document; the size limit of that document before
// and after; and how many lines of the schema export it removes and adds
// (three lines of the rule about field names and one line in each of the
// two functions; from the rehearsals of 2026-12-24).
export const W4_FUNCTION_MD5 = Object.freeze(w4FunctionTextMd5());
export const W4_FIELD_NAMES = Object.freeze(Object.values(W4_MORE_FIELDS).flat());
export const W4_PHOTOS_LIMIT = Object.freeze({ ...W4_RAISED_LIMITS.photos });
export const W4_SCHEMA_DIFF = Object.freeze({ removed: 5, added: 5 });
// The five tables that hold the website's content and its history: W4
// writes no row in them, and neither do the checks after it.
export const W4_WEBSITE_TABLES = Object.freeze(['braunwork_private.website_document_versions', 'braunwork_private.website_documents',
  'braunwork_private.website_preview_grants', 'braunwork_private.website_requests', 'braunwork_private.website_security_events']);
// What a snapshot after the change must show exactly as before it.
const W4_UNCHANGED = Object.freeze(['w4_other_functions', 'w4_tables', 'w4_roles', 'w4_memberships', 'w4_schema_rights', 'w4_schema_create',
  'w4_published', 'w4_uses', 'w4_accepts_stored']);
const W4_FUNCTION_SETTINGS = Object.freeze(['owner', 'acl', 'security_definer', 'config', 'volatility']);

// Before the W4 change is even tried as a dry run: s is the result of
// sql/w4_snapshot.sql. W3 must be there exactly (the two functions W4
// replaces still have their W3 text), nothing of W4 yet, no stored version
// may use one of the new fields or be larger than the earlier size limit,
// and every stored version must pass the rules in place. The state after
// the change is "not ready" (a second run stops here).
export function w4Readiness(s) {
  if (!isRecord(s) || !isRecord(s.w4_fields_rule) || !isRecord(s.w4_two_functions)) return ['the W4 snapshot could not be read'];
  const problems = [];
  if (s.w4_fields_rule.count !== 1 || s.w4_fields_rule.validated !== true) problems.push('the rule about field names is not there or not validated');
  else if (s.w4_fields_rule.home_video !== true) problems.push('W3 is not applied here (the rule about field names does not list the field W3 added)');
  const there = W4_FIELD_NAMES.filter((n) => s.w4_fields_rule[n] !== false);
  if (there.length) problems.push(`the rule about field names already lists: ${there.join(', ')} (W4 is applied, or the rule could not be read)`);
  if (!isDeepStrictEqual(Object.keys(s.w4_two_functions).sort(), Object.keys(W4_FUNCTION_MD5).sort())) problems.push(`the two functions W4 replaces were not found: ${Object.keys(s.w4_two_functions).join(', ') || 'none'}`);
  for (const [sig, md5] of Object.entries(W4_FUNCTION_MD5)) {
    const f = s.w4_two_functions[sig];
    if (!isRecord(f)) continue;
    if (f.md5 === md5.w4) problems.push(`${sig} already has its W4 text`);
    else if (f.md5 !== md5.w3) problems.push(`${sig} does not have its W3 text`);
  }
  if (s.w4_uses?.versions !== 0 || s.w4_uses?.above_earlier_limit !== 0) problems.push(`stored versions that use a new field or are larger than the earlier limit: ${JSON.stringify(s.w4_uses ?? null)}`);
  if (s.w4_accepts_stored?.ok !== true || !Number.isInteger(s.w4_accepts_stored.versions) || s.w4_accepts_stored.versions < W2_ALL_KEYS.length) {
    problems.push(`not every stored version passes the rules in place: ${JSON.stringify(s.w4_accepts_stored ?? null)}`);
  }
  if (!isRecord(s.w4_published) || !isDeepStrictEqual(Object.keys(s.w4_published).sort(), [...W2_ALL_KEYS].sort())) problems.push('not every website document is published, or they could not be read');
  if (!isRecord(s.w4_schema_create) || Object.keys(s.w4_schema_create).length === 0 || Object.values(s.w4_schema_create).some((x) => x !== false)) {
    problems.push(`a website owner role may create objects in schema public (or the roles could not be read): ${JSON.stringify(s.w4_schema_create ?? null)}`);
  }
  for (const k of W4_UNCHANGED) if (s[k] === undefined) problems.push(`${k} could not be read`);
  if (!isRecord(s.w4_data) || W4_WEBSITE_TABLES.some((t) => !isRecord(s.w4_data[t]))) problems.push('the stored rows could not be read');
  return problems;
}

// Evidence: the tables whose stored rows differ between two snapshots
// (counts and hashes only). The change itself writes no row; people may be
// working while it runs.
export const w4DataChanges = (pre, post) => journeyDataChanges({ j_data: pre?.w4_data }, { j_data: post?.w4_data });

// Is the change on the database? Told by the text of the two functions.
export function w4Committed(s) {
  const md5s = Object.entries(W4_FUNCTION_MD5).map(([sig, md5]) => [s?.w4_two_functions?.[sig]?.md5, md5]);
  if (md5s.every(([have, md5]) => have === md5.w4)) return 'yes';
  if (md5s.every(([have, md5]) => have === md5.w3)) return 'no';
  return 'unknown';
}

// What the read-only snapshots around the W4 change must show (pre, post:
// the results of sql/w4_snapshot.sql right before and right after it). A
// second look from outside: the same single, validated rule about field
// names now lists the new names; exactly the two functions have new text
// (the generated W4 text) with owner, grants and settings as before; and
// everything else is as it was: every other function, every table, roles,
// memberships and schema rights, what the website shows, and every stored
// row of the five website tables. (The stored rows of the other tables are
// compared as evidence, w4DataChanges.)
export function judgeW4(pre, post) {
  const problems = w4Readiness(pre).map((p) => `before the change: ${p}`);
  if (!isRecord(post) || !isRecord(post.w4_fields_rule) || !isRecord(post.w4_two_functions)) return [...problems, 'the W4 snapshot after the change could not be read'];
  for (const k of W4_UNCHANGED) if (post[k] === undefined || !isDeepStrictEqual(pre?.[k], post[k])) problems.push(`${k} differs from the state before W4 (or could not be read)`);
  for (const t of W4_WEBSITE_TABLES) {
    if (!isRecord(post.w4_data?.[t]) || !isDeepStrictEqual(pre?.w4_data?.[t], post.w4_data[t])) problems.push(`the stored rows of ${t} differ from the state before W4 (or could not be read)`);
  }
  if (post.w4_fields_rule.count !== 1 || post.w4_fields_rule.validated !== true || post.w4_fields_rule.home_video !== true) problems.push('the rule about field names is not there, not validated or lost a name afterwards');
  const missing = W4_FIELD_NAMES.filter((n) => post.w4_fields_rule[n] !== true);
  if (missing.length) problems.push(`the rule about field names does not list: ${missing.join(', ')}`);
  if (!isDeepStrictEqual(Object.keys(post.w4_two_functions).sort(), Object.keys(W4_FUNCTION_MD5).sort())) problems.push('the two functions W4 replaces were not found afterwards');
  for (const [sig, md5] of Object.entries(W4_FUNCTION_MD5)) {
    const x = pre?.w4_two_functions?.[sig];
    const y = post.w4_two_functions[sig];
    if (!isRecord(x) || !isRecord(y)) continue;
    if (y.md5 !== md5.w4) problems.push(`${sig} does not have the generated W4 text`);
    if (W4_FUNCTION_SETTINGS.some((k) => !isDeepStrictEqual(x[k], y[k]))) problems.push(`owner, grants or settings changed: ${sig}`);
  }
  return problems;
}

// What the rules for the further pictures, asked directly
// (sql/verify_w4.sql, read only), must show. v: the result of that run;
// before, after: w4_data of the snapshots taken right before and right
// after the checks (nothing may be kept: the five website tables are
// exactly as they were).
export const W4_VERIFY_ACCEPTED = Object.freeze(['vw_without_new_fields', 'vw_one_service_picture', 'vw_one_material_picture', 'vw_further_service',
  'vw_lists_empty', 'vw_lists_full', 'vw_long_description', 'vw_between_limits']);
export const W4_VERIFY_REFUSED = Object.freeze(['vw_refused_eight_service_pictures', 'vw_refused_four_material_pictures', 'vw_refused_seven_places',
  'vw_refused_nine_places', 'vw_refused_wrong_key', 'vw_refused_not_a_photo', 'vw_refused_unknown_field', 'vw_refused_above_limit', 'vw_refused_other_document']);
export const W4_VERIFY_ERROR = 'Invalid content.';
export function judgeW4Verify(v, before, after) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  is('vw_read_only', { read_only: true });
  is('vw_published', { documents: W2_ALL_KEYS.length, ok: true });
  for (const k of W4_VERIFY_ACCEPTED) is(k, { ok: true });
  is('vw_sizes', { between_above_earlier_limit: true, between_within_new_limit: true, over_above_new_limit: true });
  is('vw_rights', { anon_check: false, authenticated_check: false, service_role_check: false, anon_save: false, authenticated_save: false, service_role_save: true });
  for (const k of Object.keys(val)) if (k.startsWith('vw_refused_')) problems.push(`${k}: faulty content was accepted`);
  // Exactly the expected refusals, nothing else: one per faulty content.
  const want = W4_VERIFY_REFUSED.map(() => W4_VERIFY_ERROR);
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of W4_WEBSITE_TABLES) {
    if (!isRecord(before?.[t]) || !isDeepStrictEqual(before[t], after?.[t])) problems.push(`${t} is not as it was before the checks: ${JSON.stringify(before?.[t] ?? null)} → ${JSON.stringify(after?.[t] ?? null)}`);
  }
  return problems;
}

// ---- W5, highlights, Process video and further team pictures: P28/P29 ----

// The two functions W5 replaces, with the hash of their text before (the
// generated W4 text) and after (the generated W5 text); the three field
// names it adds (Home: highlights; Photos: process_video, about_team_more);
// and how many lines of the schema export it removes and adds (lines of the
// rule about field names and one line per changed document in each of the
// two functions; from the rehearsals of 2026-12-24).
export const W5_FUNCTION_MD5 = Object.freeze(w5FunctionTextMd5());
export const W5_FIELD_NAMES = Object.freeze(Object.values(W5_ADDED_FIELDS).flat());
export const W5_SCHEMA_DIFF = Object.freeze({ removed: 9, added: 9 });
// The website tables: W5 writes no row in them, and neither do the checks
// after it (the same five as for W4).
export const W5_WEBSITE_TABLES = W4_WEBSITE_TABLES;
// What a snapshot after the change must show exactly as before it.
const W5_UNCHANGED = Object.freeze(['w5_other_functions', 'w5_tables', 'w5_roles', 'w5_memberships', 'w5_schema_rights', 'w5_schema_create',
  'w5_published', 'w5_uses', 'w5_accepts_stored']);

// Before the W5 change is even tried as a dry run: s is the result of
// sql/w5_snapshot.sql. W4 must be there exactly (every field W3 and W4
// added is in the rule about field names, and the two functions W5
// replaces still have their W4 text), nothing of W5 yet, no stored version
// may use one of the new fields, and every stored version must pass the
// rules in place. The state after the change is "not ready" (a second run
// stops here).
export function w5Readiness(s) {
  if (!isRecord(s) || !isRecord(s.w5_fields_rule) || !isRecord(s.w5_two_functions)) return ['the W5 snapshot could not be read'];
  const problems = [];
  if (s.w5_fields_rule.count !== 1 || s.w5_fields_rule.validated !== true) problems.push('the rule about field names is not there or not validated');
  else if (s.w5_fields_rule.earlier !== true) problems.push('W4 is not applied here (the rule about field names does not list every field W3 and W4 added)');
  const there = W5_FIELD_NAMES.filter((n) => s.w5_fields_rule[n] !== false);
  if (there.length) problems.push(`the rule about field names already lists: ${there.join(', ')} (W5 is applied, or the rule could not be read)`);
  if (!isDeepStrictEqual(Object.keys(s.w5_two_functions).sort(), Object.keys(W5_FUNCTION_MD5).sort())) problems.push(`the two functions W5 replaces were not found: ${Object.keys(s.w5_two_functions).join(', ') || 'none'}`);
  for (const [sig, md5] of Object.entries(W5_FUNCTION_MD5)) {
    const f = s.w5_two_functions[sig];
    if (!isRecord(f)) continue;
    if (f.md5 === md5.w5) problems.push(`${sig} already has its W5 text`);
    else if (f.md5 !== md5.w4) problems.push(`${sig} does not have its W4 text`);
  }
  if (s.w5_uses?.versions !== 0) problems.push(`stored versions that use a new field: ${JSON.stringify(s.w5_uses ?? null)}`);
  if (s.w5_accepts_stored?.ok !== true || !Number.isInteger(s.w5_accepts_stored.versions) || s.w5_accepts_stored.versions < W2_ALL_KEYS.length) {
    problems.push(`not every stored version passes the rules in place: ${JSON.stringify(s.w5_accepts_stored ?? null)}`);
  }
  if (!isRecord(s.w5_published) || !isDeepStrictEqual(Object.keys(s.w5_published).sort(), [...W2_ALL_KEYS].sort())) problems.push('not every website document is published, or they could not be read');
  if (!isRecord(s.w5_schema_create) || Object.keys(s.w5_schema_create).length === 0 || Object.values(s.w5_schema_create).some((x) => x !== false)) {
    problems.push(`a website owner role may create objects in schema public (or the roles could not be read): ${JSON.stringify(s.w5_schema_create ?? null)}`);
  }
  for (const k of W5_UNCHANGED) if (s[k] === undefined) problems.push(`${k} could not be read`);
  if (!isRecord(s.w5_data) || W5_WEBSITE_TABLES.some((t) => !isRecord(s.w5_data[t]))) problems.push('the stored rows could not be read');
  return problems;
}

// Evidence: the tables whose stored rows differ between two snapshots
// (counts and hashes only). The change itself writes no row; people may be
// working while it runs.
export const w5DataChanges = (pre, post) => journeyDataChanges({ j_data: pre?.w5_data }, { j_data: post?.w5_data });

// Is the change on the database? Told by the text of the two functions.
export function w5Committed(s) {
  const md5s = Object.entries(W5_FUNCTION_MD5).map(([sig, md5]) => [s?.w5_two_functions?.[sig]?.md5, md5]);
  if (md5s.every(([have, md5]) => have === md5.w5)) return 'yes';
  if (md5s.every(([have, md5]) => have === md5.w4)) return 'no';
  return 'unknown';
}

// What the read-only snapshots around the W5 change must show (pre, post:
// the results of sql/w5_snapshot.sql right before and right after it). A
// second look from outside: the same single, validated rule about field
// names now lists the new names (and still every earlier one); exactly the
// two functions have new text (the generated W5 text) with owner, grants
// and settings as before; and everything else is as it was: every other
// function, every table, roles, memberships and schema rights, what the
// website shows, and every stored row of the five website tables. (The
// stored rows of the other tables are compared as evidence, w5DataChanges.)
export function judgeW5(pre, post) {
  const problems = w5Readiness(pre).map((p) => `before the change: ${p}`);
  if (!isRecord(post) || !isRecord(post.w5_fields_rule) || !isRecord(post.w5_two_functions)) return [...problems, 'the W5 snapshot after the change could not be read'];
  for (const k of W5_UNCHANGED) if (post[k] === undefined || !isDeepStrictEqual(pre?.[k], post[k])) problems.push(`${k} differs from the state before W5 (or could not be read)`);
  for (const t of W5_WEBSITE_TABLES) {
    if (!isRecord(post.w5_data?.[t]) || !isDeepStrictEqual(pre?.w5_data?.[t], post.w5_data[t])) problems.push(`the stored rows of ${t} differ from the state before W5 (or could not be read)`);
  }
  if (post.w5_fields_rule.count !== 1 || post.w5_fields_rule.validated !== true || post.w5_fields_rule.earlier !== true) problems.push('the rule about field names is not there, not validated or lost a name afterwards');
  const missing = W5_FIELD_NAMES.filter((n) => post.w5_fields_rule[n] !== true);
  if (missing.length) problems.push(`the rule about field names does not list: ${missing.join(', ')}`);
  if (!isDeepStrictEqual(Object.keys(post.w5_two_functions).sort(), Object.keys(W5_FUNCTION_MD5).sort())) problems.push('the two functions W5 replaces were not found afterwards');
  for (const [sig, md5] of Object.entries(W5_FUNCTION_MD5)) {
    const x = pre?.w5_two_functions?.[sig];
    const y = post.w5_two_functions[sig];
    if (!isRecord(x) || !isRecord(y)) continue;
    if (y.md5 !== md5.w5) problems.push(`${sig} does not have the generated W5 text`);
    if (W4_FUNCTION_SETTINGS.some((k) => !isDeepStrictEqual(x[k], y[k]))) problems.push(`owner, grants or settings changed: ${sig}`);
  }
  return problems;
}

// What the rules for the new fields, asked directly (sql/verify_w5.sql,
// read only), must show. v: the result of that run; before, after: w5_data
// of the snapshots taken right before and right after the checks (nothing
// may be kept: the five website tables are exactly as they were).
export const W5_VERIFY_ACCEPTED = Object.freeze(['v5_home_without_highlights', 'v5_no_highlight', 'v5_one_highlight', 'v5_three_highlights', 'v5_long_address',
  'v5_photos_without_new_fields', 'v5_no_process_video', 'v5_process_video', 'v5_no_team_picture', 'v5_one_team_picture', 'v5_team_full', 'v5_long_description',
  'v5_both_new_fields']);
export const W5_VERIFY_REFUSED = Object.freeze(['v5_refused_four_highlights', 'v5_refused_unknown_kind', 'v5_refused_empty_address', 'v5_refused_long_address',
  'v5_refused_highlight_extra_key', 'v5_refused_process_video_in_home', 'v5_refused_no_process_entry', 'v5_refused_two_process_videos',
  'v5_refused_process_not_a_video', 'v5_refused_eight_team_pictures', 'v5_refused_team_not_a_photo', 'v5_refused_unknown_field',
  'v5_refused_highlights_in_photos', 'v5_refused_above_limit', 'v5_refused_team_in_about']);
export const W5_VERIFY_ERROR = 'Invalid content.';
export function judgeW5Verify(v, before, after) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  is('v5_read_only', { read_only: true });
  is('v5_published', { documents: W2_ALL_KEYS.length, ok: true });
  for (const k of W5_VERIFY_ACCEPTED) is(k, { ok: true });
  is('v5_sizes', { both_new_fields_within_limit: true, over_above_limit: true });
  is('v5_rights', { anon_check: false, authenticated_check: false, service_role_check: false, anon_save: false, authenticated_save: false, service_role_save: true });
  for (const k of Object.keys(val)) if (k.startsWith('v5_refused_')) problems.push(`${k}: faulty content was accepted`);
  // Exactly the expected refusals, nothing else: one per faulty content.
  const want = W5_VERIFY_REFUSED.map(() => W5_VERIFY_ERROR);
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of W5_WEBSITE_TABLES) {
    if (!isRecord(before?.[t]) || !isDeepStrictEqual(before[t], after?.[t])) problems.push(`${t} is not as it was before the checks: ${JSON.stringify(before?.[t] ?? null)} → ${JSON.stringify(after?.[t] ?? null)}`);
  }
  return problems;
}

// ---- Project films (P5): P30/P31 ----

// The one function P5 replaces once more (JOURNEY_FUNCTION), with the hash
// of its text before (P4) and after (P5), as the SQL files hold them (a
// test recomputes both). P5 also adds one table, public.project_videos.
export const FILMS_FUNCTION_MD5 = Object.freeze({ p4: JOURNEY_NOTES_FUNCTION_MD5.p4, p5: '7909b7ea81212b06fdc8e287d1a001b1' });
// How many lines of the schema export the change removes and adds (lines of
// that function, and the new table with its rules, policies and rights; from
// the runner rehearsal of 2026-12-24).
export const FILMS_SCHEMA_DIFF = Object.freeze({ removed: 2, added: 156 });
// The new table exactly as designed (sql/films_snapshot.sql, f_film_table;
// the deparsed texts from the rehearsal of 2026-12-24).
export const FILM_TABLE = Object.freeze({
  owner: 'postgres', photos_owner: 'postgres', rls: true, forced: true,
  columns: Object.freeze(['id uuid t -', 'project_id uuid t -', 'width integer t -', 'height integer t -', 'seconds integer t -', 'bytes integer t -',
    'created_by uuid f auth.uid()', 'created_at timestamp with time zone t now()']),
  constraints: Object.freeze(['project_videos_pkey PRIMARY KEY (id)', 'project_videos_project_id_fkey FOREIGN KEY',
    'project_videos_size_check CHECK ((((width >= 1) AND (width <= 4000)) AND ((height >= 1) AND (height <= 4000)) AND ((seconds >= 1) AND (seconds <= 600)) AND ((bytes >= 1) AND (bytes <= 41943040))))']),
  link: Object.freeze({ to: 'public.projects', on_delete: 'r', validated: true, columns: Object.freeze(['project_id']), to_columns: Object.freeze(['id']) }),
  indexes: Object.freeze(['CREATE INDEX project_videos_project_idx ON public.project_videos USING btree (project_id, created_at)',
    'CREATE UNIQUE INDEX project_videos_pkey ON public.project_videos USING btree (id)']),
  triggers: 0, comment: true, realtime: 0,
});
// Its two policies, for signed-in people only, each with the very rule of
// its counterpart on the photo list.
export const FILM_POLICIES = Object.freeze([
  Object.freeze({ name: 'Active staff can view project films', cmd: 'r', permissive: true, roles: Object.freeze(['authenticated']), has_using: true, has_check: false, same_as_photos: true }),
  Object.freeze({ name: 'Project managers can add project films', cmd: 'a', permissive: true, roles: Object.freeze(['authenticated']), has_using: false, has_check: true, same_as_photos: true }),
]);
// What each API role may do with it: signed-in people read it and add a
// film's six columns; nobody changes or removes a row through the API.
const NO_FILM_RIGHTS = Object.freeze({ table: Object.freeze([]), select_columns: Object.freeze([]), insert_columns: Object.freeze([]), update_columns: Object.freeze([]) });
export const FILM_GRANTS = Object.freeze({
  anon: NO_FILM_RIGHTS,
  authenticated: Object.freeze({ table: Object.freeze(['SELECT']),
    select_columns: Object.freeze(['id', 'project_id', 'width', 'height', 'seconds', 'bytes', 'created_by', 'created_at']),
    insert_columns: Object.freeze(['id', 'project_id', 'width', 'height', 'seconds', 'bytes']), update_columns: Object.freeze([]) }),
  braunwork_function_owner: NO_FILM_RIGHTS,
  service_role: NO_FILM_RIGHTS,
});
// What a snapshot after the change must show exactly as before it.
const FILMS_UNCHANGED = Object.freeze(['f_other_functions', 'f_other_tables', 'f_roles', 'f_memberships', 'f_schema_rights', 'f_leftovers']);
const FILM_TABLE_NAME = 'public.project_videos';

// Before the change is even tried as a dry run: s is the result of
// sql/films_snapshot.sql. The function must have exactly its P4 text, the
// film table must not exist yet, and no stored draft or published copy may
// have a film. The state after the change is "not ready" (a second run
// stops here).
export function filmsReadiness(s) {
  if (!isRecord(s) || !isRecord(s.f_function) || !isRecord(s.f_rows) || !isRecord(s.f_uses) || !isRecord(s.f_shapes)) return ['the project film snapshot could not be read'];
  const problems = journeyFunctionProblems(s.f_function);
  const md5 = s.f_function.md5;
  if (md5 === FILMS_FUNCTION_MD5.p5) problems.push('the project films are already applied (the function has its P5 text)');
  else if (md5 === JOURNEY_FUNCTION_MD5.p3) problems.push('the Build Journey switch and descriptions (P4) are not applied here (the function has its P3 text)');
  else if (md5 === JOURNEY_FUNCTION_MD5.p2) problems.push('the Build Journey (P3, P4) is not applied here (the function has its P2 text)');
  else if (s.f_function.count === 1 && md5 !== FILMS_FUNCTION_MD5.p4) problems.push('the function does not have its P4 text');
  if (s.f_film_table !== null) problems.push('the film table public.project_videos exists already');
  if (s.f_rows.films !== null) problems.push(`the film table can already be counted: ${JSON.stringify(s.f_rows.films)}`);
  if (s.f_uses.drafts !== 0 || s.f_uses.published !== 0) problems.push(`stored rows that already have a film: ${JSON.stringify(s.f_uses)}`);
  if (!Number.isInteger(s.f_rows.drafts) || !Number.isInteger(s.f_rows.published) || s.f_shapes.drafts !== s.f_rows.drafts || s.f_shapes.published !== s.f_rows.published) {
    problems.push(`a stored draft or published copy does not have the fields the rules allow: ${JSON.stringify({ rows: s.f_rows, shapes: s.f_shapes })}`);
  }
  if (s.f_leftovers?.count !== 0) problems.push('a table named p3_selftest, p4_selftest or p5_selftest exists');
  for (const k of FILMS_UNCHANGED) if (s[k] === undefined) problems.push(`${k} could not be read`);
  if (!isRecord(s.f_data) || Object.keys(s.f_data).length === 0) problems.push('the stored rows could not be read');
  return problems;
}

// Evidence: the tables whose stored rows differ between two snapshots
// (counts and hashes only). The change itself writes no row; the new film
// table appearing empty is the change, not a difference.
export function filmsDataChanges(pre, post) {
  const a = pre?.f_data;
  const b = post?.f_data;
  if (!isRecord(a) || !isRecord(b)) return ['the stored rows could not be read'];
  const changes = [];
  for (const t of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (t === FILM_TABLE_NAME && a[t] === undefined && b[t]?.rows === 0) continue;
    if (!isDeepStrictEqual(a[t], b[t])) changes.push(`${t}: ${JSON.stringify(a[t] ?? null)} → ${JSON.stringify(b[t] ?? null)}`);
  }
  return changes;
}

// Is the change on the database? The function text and the table agree.
export function filmsCommitted(s) {
  const md5 = s?.f_function?.md5;
  const table = s?.f_film_table;
  if (md5 === FILMS_FUNCTION_MD5.p5 && isRecord(table)) return 'yes';
  if (md5 === FILMS_FUNCTION_MD5.p4 && table === null) return 'no';
  return 'unknown';
}

// What the read-only snapshots around the change must show (pre, post: the
// results of sql/films_snapshot.sql right before and right after it). A
// second look from outside: the function has the P5 text of the file with
// owner, rights, settings and trigger as before; the new table is exactly
// as designed and empty; every other function, every other table, the
// roles and the schema rights are as they were; every stored draft and
// published copy still has the fields the rules allow, and none has a film.
// (The stored rows themselves are compared as evidence, filmsDataChanges.)
export function judgeFilms(pre, post) {
  const problems = filmsReadiness(pre).map((p) => `before the change: ${p}`);
  if (!isRecord(post) || !isRecord(post.f_function)) return [...problems, 'the project film snapshot after the change could not be read'];
  problems.push(...journeyFunctionProblems(post.f_function));
  if (post.f_function.md5 !== FILMS_FUNCTION_MD5.p5) problems.push('the function does not have the P5 text of the file');
  for (const k of JOURNEY_FUNCTION_SETTINGS) if (!isDeepStrictEqual(pre?.f_function?.[k], post.f_function[k])) problems.push(`the function's ${k} changed`);
  for (const k of FILMS_UNCHANGED) if (post[k] === undefined || !isDeepStrictEqual(pre?.[k], post[k])) problems.push(`${k} differs from the state before the change (or could not be read)`);
  const plain = (x) => JSON.parse(JSON.stringify(x));
  if (!isDeepStrictEqual(post.f_film_table, plain(FILM_TABLE))) problems.push(`the film table is not as designed: ${JSON.stringify(post.f_film_table ?? null)}`.slice(0, 900));
  if (!isDeepStrictEqual(post.f_film_policies, plain(FILM_POLICIES))) problems.push(`the policies of the film table are not as designed: ${JSON.stringify(post.f_film_policies ?? null)}`.slice(0, 900));
  if (!isDeepStrictEqual(post.f_film_grants, plain(FILM_GRANTS))) problems.push(`the rights on the film table are not as designed: ${JSON.stringify(post.f_film_grants ?? null)}`.slice(0, 900));
  if (!isDeepStrictEqual(post.f_film_acl, { public: 0, others: 0 })) problems.push(`the film table has rights for PUBLIC or another role: ${JSON.stringify(post.f_film_acl ?? null)}`);
  if (post.f_rows?.films !== 0) problems.push(`the film table is not empty: ${JSON.stringify(post.f_rows?.films ?? null)}`);
  if (post.f_uses?.drafts !== 0 || post.f_uses?.published !== 0) problems.push(`stored rows that have a film: ${JSON.stringify(post.f_uses ?? null)}`);
  if (!isRecord(post.f_rows) || !isRecord(post.f_shapes) || post.f_shapes.drafts !== post.f_rows.drafts || post.f_shapes.published !== post.f_rows.published) {
    problems.push('a stored draft or published copy does not have the fields the rules allow (or could not be read)');
  }
  return problems;
}

// What the functional checks of the films (sql/verify_films.sql) must show.
// v: the result of that run; before, after: f_data of the snapshots taken
// right before and right after it (nothing may be kept: the five project
// tables hold as many rows as before).
export const FILMS_VERIFY_ERRORS = Object.freeze({
  shape: JOURNEY_VERIFY_ERRORS.shape,
  deniedFilms: 'permission denied for table project_videos',
  rlsFilms: 'new row violates row-level security policy for table "project_videos"',
});
export const FILMS_VERIFY_REFUSED_SHAPES = 10;
export const FILMS_VERIFY_TABLES = Object.freeze([...JOURNEY_VERIFY_TABLES, FILM_TABLE_NAME]);
export function judgeFilmsVerify(v, before, after) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  const people = val.vf_people;
  if (!isRecord(people) || people.admin !== true || typeof people.staff !== 'boolean') return [...problems, `no active administrator to check with: ${JSON.stringify(people ?? null)}`];
  const staff = people.staff;
  is('vf_photos', { rows: 4 });
  is('vf_plain_draft', { rows: 1, creator_is_caller: true, seven_fields: true });
  is('vf_films_added', { rows: 2, adder_is_caller: true, dated: true });
  is('vf_film_saved', { rows: 1, editor_is_caller: true, eight_fields: true, as_sent: true });
  is('vf_draft_kept', { rows: 1, film_as_sent: true });
  is('vf_publish', { rows: 1, publisher_is_caller: true, film_as_sent: true });
  is('vf_service_read', { rows: 1, eight_fields: true, film_as_sent: true });
  if (staff) is('vf_staff_read', { films: 2 });
  else if ('vf_staff_read' in val) problems.push('vf_staff_read present although no staff member was found');
  is('vf_stranger_read', { films: 0 });
  is('vf_film_removed', { rows: 1, seven_fields: true });
  is('vf_published_without', { rows: 1, seven_fields: true });
  is('vf_rows_inside', { own_films: 2, own_drafts: 1, own_published: 1, own_with_film: 0 });
  for (const k of ['vf_service_films', 'vf_anon_films']) if (k in val) problems.push(`${k}: the role was allowed to read the film table`);
  // Exactly the expected refusals, nothing else: ten wrong films, no change
  // or removal of a film row, the closed table for the service key, a staff
  // member without project access, a visitor without a sign-in.
  const E = FILMS_VERIFY_ERRORS;
  const want = [...Array.from({ length: FILMS_VERIFY_REFUSED_SHAPES }, () => E.shape), E.deniedFilms, E.deniedFilms, E.deniedFilms, ...(staff ? [E.rlsFilms] : []), E.deniedFilms];
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of FILMS_VERIFY_TABLES) {
    if (!Number.isInteger(before?.[t]?.rows) || before[t].rows !== after?.[t]?.rows) problems.push(`${t} does not hold as many rows as before the checks: ${JSON.stringify(before?.[t]?.rows ?? null)} → ${JSON.stringify(after?.[t]?.rows ?? null)}`);
  }
  return problems;
}

// ---- W6, more places for the website's own pictures and words: P32/P33 ----

// The two functions W6 replaces, with the hash of their text before (the
// generated W5 text) and after (the generated W6 text); the fifteen field
// names it adds (Services: other_descriptions; Photos: materials_group_1 to
// 6 and services_other_more_1 to 8); the six lists that get room for 15
// entries instead of 7; the Photos limit it raises; and how many lines of
// the schema export it removes and adds (lines of the rule about field
// names, the line of the rules inside the content check and one line per
// changed document in website_save_draft; from the rehearsals of
// 2026-12-25).
export const W6_FUNCTION_MD5 = Object.freeze(w6FunctionTextMd5());
export const W6_FIELD_NAMES = Object.freeze(Object.values(W6_ADDED_FIELDS).flat());
export const W6_WIDENED = Object.freeze(W6_WIDENED_LISTS.map((l) => l.name));
export const W6_PHOTOS_LIMIT = Object.freeze({ ...W6_RAISED_LIMITS.photos });
export const W6_SCHEMA_DIFF = Object.freeze({ removed: 9, added: 9 });
// The website tables: W6 writes no row in them, and neither do the checks
// after it (the same five as for W4 and W5).
export const W6_WEBSITE_TABLES = W5_WEBSITE_TABLES;
// What a snapshot after the change must show exactly as before it.
const W6_UNCHANGED = Object.freeze(['w6_other_functions', 'w6_tables', 'w6_roles', 'w6_memberships', 'w6_schema_rights', 'w6_schema_create',
  'w6_published', 'w6_uses', 'w6_accepts_stored']);

// Before the W6 change is even tried as a dry run: s is the result of
// sql/w6_snapshot.sql. W5 must be there exactly (every field W3, W4 and W5
// added is in the rule about field names, and the two functions W6
// replaces still have their W5 text), nothing of W6 yet; no stored version
// may use one of the new fields, hold more than 7 further pictures of a
// service or be larger than the earlier Photos limit (the three things the
// W6 rollback refuses on); and every stored version must pass the rules in
// place. The state after the change is "not ready" (a second run stops
// here).
export function w6Readiness(s) {
  if (!isRecord(s) || !isRecord(s.w6_fields_rule) || !isRecord(s.w6_two_functions)) return ['the W6 snapshot could not be read'];
  const problems = [];
  if (s.w6_fields_rule.count !== 1 || s.w6_fields_rule.validated !== true) problems.push('the rule about field names is not there or not validated');
  else if (s.w6_fields_rule.earlier !== true) problems.push('W5 is not applied here (the rule about field names does not list every field W3, W4 and W5 added)');
  const there = W6_FIELD_NAMES.filter((n) => s.w6_fields_rule[n] !== false);
  if (there.length) problems.push(`the rule about field names already lists: ${there.join(', ')} (W6 is applied, or the rule could not be read)`);
  if (!isDeepStrictEqual(Object.keys(s.w6_two_functions).sort(), Object.keys(W6_FUNCTION_MD5).sort())) problems.push(`the two functions W6 replaces were not found: ${Object.keys(s.w6_two_functions).join(', ') || 'none'}`);
  for (const [sig, md5] of Object.entries(W6_FUNCTION_MD5)) {
    const f = s.w6_two_functions[sig];
    if (!isRecord(f)) continue;
    if (f.md5 === md5.w6) problems.push(`${sig} already has its W6 text`);
    else if (f.md5 !== md5.w5) problems.push(`${sig} does not have its W5 text`);
  }
  const uses = s.w6_uses;
  if (uses?.versions !== 0 || uses?.room !== 0 || uses?.big !== 0) problems.push(`stored versions that use a new field, the more room or the larger limit: ${JSON.stringify(uses ?? null)}`);
  if (s.w6_accepts_stored?.ok !== true || !Number.isInteger(s.w6_accepts_stored.versions) || s.w6_accepts_stored.versions < W2_ALL_KEYS.length) {
    problems.push(`not every stored version passes the rules in place: ${JSON.stringify(s.w6_accepts_stored ?? null)}`);
  }
  if (!isRecord(s.w6_published) || !isDeepStrictEqual(Object.keys(s.w6_published).sort(), [...W2_ALL_KEYS].sort())) problems.push('not every website document is published, or they could not be read');
  if (!isRecord(s.w6_schema_create) || Object.keys(s.w6_schema_create).length === 0 || Object.values(s.w6_schema_create).some((x) => x !== false)) {
    problems.push(`a website owner role may create objects in schema public (or the roles could not be read): ${JSON.stringify(s.w6_schema_create ?? null)}`);
  }
  for (const k of W6_UNCHANGED) if (s[k] === undefined) problems.push(`${k} could not be read`);
  if (!isRecord(s.w6_data) || W6_WEBSITE_TABLES.some((t) => !isRecord(s.w6_data[t]))) problems.push('the stored rows could not be read');
  return problems;
}

// Evidence: the tables whose stored rows differ between two snapshots
// (counts and hashes only). The change itself writes no row; people may be
// working while it runs.
export const w6DataChanges = (pre, post) => journeyDataChanges({ j_data: pre?.w6_data }, { j_data: post?.w6_data });

// Is the change on the database? Told by the text of the two functions.
export function w6Committed(s) {
  const md5s = Object.entries(W6_FUNCTION_MD5).map(([sig, md5]) => [s?.w6_two_functions?.[sig]?.md5, md5]);
  if (md5s.every(([have, md5]) => have === md5.w6)) return 'yes';
  if (md5s.every(([have, md5]) => have === md5.w5)) return 'no';
  return 'unknown';
}

// What the read-only snapshots around the W6 change must show (pre, post:
// the results of sql/w6_snapshot.sql right before and right after it). A
// second look from outside: the same single, validated rule about field
// names now lists the new names (and still every earlier one); exactly the
// two functions have new text (the generated W6 text) with owner, grants
// and settings as before; and everything else is as it was: every other
// function, every table, roles, memberships and schema rights, what the
// website shows, the stored versions' use of the new rules, and every
// stored row of the five website tables. (The stored rows of the other
// tables are compared as evidence, w6DataChanges.)
export function judgeW6(pre, post) {
  const problems = w6Readiness(pre).map((p) => `before the change: ${p}`);
  if (!isRecord(post) || !isRecord(post.w6_fields_rule) || !isRecord(post.w6_two_functions)) return [...problems, 'the W6 snapshot after the change could not be read'];
  for (const k of W6_UNCHANGED) if (post[k] === undefined || !isDeepStrictEqual(pre?.[k], post[k])) problems.push(`${k} differs from the state before W6 (or could not be read)`);
  for (const t of W6_WEBSITE_TABLES) {
    if (!isRecord(post.w6_data?.[t]) || !isDeepStrictEqual(pre?.w6_data?.[t], post.w6_data[t])) problems.push(`the stored rows of ${t} differ from the state before W6 (or could not be read)`);
  }
  if (post.w6_fields_rule.count !== 1 || post.w6_fields_rule.validated !== true || post.w6_fields_rule.earlier !== true) problems.push('the rule about field names is not there, not validated or lost a name afterwards');
  const missing = W6_FIELD_NAMES.filter((n) => post.w6_fields_rule[n] !== true);
  if (missing.length) problems.push(`the rule about field names does not list: ${missing.join(', ')}`);
  if (!isDeepStrictEqual(Object.keys(post.w6_two_functions).sort(), Object.keys(W6_FUNCTION_MD5).sort())) problems.push('the two functions W6 replaces were not found afterwards');
  for (const [sig, md5] of Object.entries(W6_FUNCTION_MD5)) {
    const x = pre?.w6_two_functions?.[sig];
    const y = post.w6_two_functions[sig];
    if (!isRecord(x) || !isRecord(y)) continue;
    if (y.md5 !== md5.w6) problems.push(`${sig} does not have the generated W6 text`);
    if (W4_FUNCTION_SETTINGS.some((k) => !isDeepStrictEqual(x[k], y[k]))) problems.push(`owner, grants or settings changed: ${sig}`);
  }
  return problems;
}

// What the new rules, asked directly (sql/verify_w6.sql, read only), must
// show. v: the result of that run; before, after: w6_data of the snapshots
// taken right before and right after the checks (nothing may be kept: the
// five website tables are exactly as they were).
export const W6_VERIFY_ACCEPTED = Object.freeze(['v6_services_without_descriptions', 'v6_no_description', 'v6_one_description', 'v6_all_descriptions',
  'v6_longest_description', 'v6_photos_without_new_fields', 'v6_no_group_picture', 'v6_group_full', 'v6_no_further_picture', 'v6_further_full',
  'v6_eight_service_pictures', 'v6_fifteen_service_pictures', 'v6_long_picture_description', 'v6_every_list_full', 'v6_between_limits']);
export const W6_VERIFY_REFUSED = Object.freeze(['v6_refused_seven_descriptions', 'v6_refused_nine_descriptions', 'v6_refused_long_description',
  'v6_refused_two_lines', 'v6_refused_padded_description', 'v6_refused_description_not_text', 'v6_refused_descriptions_in_photos',
  'v6_refused_seven_group_pictures', 'v6_refused_six_further_pictures', 'v6_refused_sixteen_service_pictures', 'v6_refused_group_not_a_photo',
  'v6_refused_unknown_group', 'v6_refused_unknown_further', 'v6_refused_above_limit', 'v6_refused_group_in_materials']);
export const W6_VERIFY_ERROR = 'Invalid content.';
export function judgeW6Verify(v, before, after) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  is('v6_read_only', { read_only: true });
  is('v6_published', { documents: W2_ALL_KEYS.length, ok: true });
  for (const k of W6_VERIFY_ACCEPTED) is(k, { ok: true });
  is('v6_sizes', { between_above_earlier_limit: true, between_within_new_limit: true, full_within_new_limit: true, over_above_new_limit: true });
  is('v6_rights', { anon_check: false, authenticated_check: false, service_role_check: false, anon_save: false, authenticated_save: false, service_role_save: true });
  for (const k of Object.keys(val)) if (k.startsWith('v6_refused_')) problems.push(`${k}: faulty content was accepted`);
  // Exactly the expected refusals, nothing else: one per faulty content.
  const want = W6_VERIFY_REFUSED.map(() => W6_VERIFY_ERROR);
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of W6_WEBSITE_TABLES) {
    if (!isRecord(before?.[t]) || !isDeepStrictEqual(before[t], after?.[t])) problems.push(`${t} is not as it was before the checks: ${JSON.stringify(before?.[t] ?? null)} → ${JSON.stringify(after?.[t] ?? null)}`);
  }
  return problems;
}

// ---- The order of the projects on the public website (P6): P34/P35 ----

// The one function P6 adds, with the hash of its text as the SQL file holds
// it (a test recomputes it), and what must hold for it.
export const ORDER_FUNCTION_MD5 = '746e059766c48f78d6c9e10be4f982f5';
export const ORDER_FUNCTION = Object.freeze({ count: 1, owner: 'postgres', acl_others: false, acl_set: true, security_definer: false, search_path_empty: true,
  volatility: 'v', returns: 'trigger', arguments: 0, api_roles_may_call: false,
  // BEFORE (2), each ROW (1), INSERT (4) and UPDATE (16): 23.
  triggers: Object.freeze(['public.project_website_order:project_website_order_stamp:O:23']), md5: ORDER_FUNCTION_MD5 });
// How many lines of the schema export the change removes and adds (the new
// function and the new table with its rules, policies and rights; from the
// runner rehearsal of 2026-12-27).
export const ORDER_SCHEMA_DIFF = Object.freeze({ removed: 0, added: 132 });
// The new table exactly as designed (sql/order_snapshot.sql, o_order_table;
// the deparsed texts from the rehearsal of 2026-12-27).
export const ORDER_TABLE = Object.freeze({
  owner: 'postgres', published_owner: 'postgres', rls: true, forced: true,
  columns: Object.freeze(['id boolean t true', "slugs text[] t '{}'::text[]", 'updated_by uuid f -', 'updated_at timestamp with time zone t now()']),
  constraints: Object.freeze(['project_website_order_one_row CHECK (id)', 'project_website_order_pkey PRIMARY KEY (id)']),
  links: 0,
  indexes: Object.freeze(['CREATE UNIQUE INDEX project_website_order_pkey ON public.project_website_order USING btree (id)']),
  triggers: Object.freeze(['project_website_order_stamp:braunwork_private.project_order_stamp():O:23']),
  comment: true, realtime: 0,
});
// Its three policies, each with the very rule (and roles) of its
// counterpart on the published copies.
export const ORDER_POLICIES = Object.freeze([
  Object.freeze({ name: 'Active staff can view the project order', cmd: 'r', permissive: true, roles: Object.freeze(['authenticated']), has_using: true, has_check: false, same_as_published: true }),
  Object.freeze({ name: 'Administrators can change the project order', cmd: 'w', permissive: true, roles: Object.freeze(['authenticated']), has_using: true, has_check: true, same_as_published: true }),
  Object.freeze({ name: 'The public website reads the project order', cmd: 'r', permissive: true, roles: Object.freeze(['service_role']), has_using: true, has_check: false, same_as_published: true }),
]);
// What each API role may do with it: signed-in people read the row and
// change only the list; the service role reads only the list; nobody adds
// or removes a row through the API.
const NO_ORDER_RIGHTS = Object.freeze({ table: Object.freeze([]), select_columns: Object.freeze([]), insert_columns: Object.freeze([]), update_columns: Object.freeze([]) });
export const ORDER_GRANTS = Object.freeze({
  anon: NO_ORDER_RIGHTS,
  authenticated: Object.freeze({ table: Object.freeze(['SELECT']), select_columns: Object.freeze(['id', 'slugs', 'updated_by', 'updated_at']),
    insert_columns: Object.freeze([]), update_columns: Object.freeze(['slugs']) }),
  braunwork_function_owner: NO_ORDER_RIGHTS,
  service_role: Object.freeze({ table: Object.freeze([]), select_columns: Object.freeze(['slugs']), insert_columns: Object.freeze([]), update_columns: Object.freeze([]) }),
});
// What the service role may do with the published copies, before and after
// (P2): read three columns, nothing else.
export const ORDER_PUBLISHED_SERVICE_COLUMNS = Object.freeze(['content', 'published_at', 'slug']);
// What a snapshot after the change must show exactly as before it.
const ORDER_UNCHANGED = Object.freeze(['o_other_functions', 'o_other_tables', 'o_roles', 'o_memberships', 'o_schema_rights', 'o_leftovers', 'o_published_service']);
const ORDER_TABLE_NAME = 'public.project_website_order';

const orderPublishedServiceProblems = (p) => (isRecord(p) && isDeepStrictEqual(p.table, []) && isDeepStrictEqual(p.change_columns, [])
  && Array.isArray(p.select_columns) && isDeepStrictEqual([...p.select_columns].sort(), [...ORDER_PUBLISHED_SERVICE_COLUMNS]) ? []
  : [`the service role's rights on the published copies are not the ones of the project website side: ${JSON.stringify(p ?? null)}`.slice(0, 400)]);

// Before the change is even tried as a dry run: s is the result of
// sql/order_snapshot.sql. The project website side must be there with its
// rights, nothing of P6 may exist yet, and every published project must
// have an address the order can hold. The state after the change is "not
// ready" (a second run stops here).
export function orderReadiness(s) {
  if (!isRecord(s) || !isRecord(s.o_function) || !isRecord(s.o_function_names) || !isRecord(s.o_rows)) return ['the project order snapshot could not be read'];
  const problems = [];
  if (s.o_function.count !== 0 || s.o_function_names.count !== 0) problems.push('the project order is already applied (a function project_order_stamp exists)');
  if (s.o_order_table !== null) problems.push('the order table public.project_website_order exists already');
  if (s.o_rows.order_rows !== null || s.o_rows.order_entries !== null) problems.push(`the order table can already be counted: ${JSON.stringify({ rows: s.o_rows.order_rows, entries: s.o_rows.order_entries })}`);
  if (!Number.isInteger(s.o_rows.published) || s.o_rows.published_placeable !== s.o_rows.published) {
    problems.push(`the published projects could not be counted, or one has an address the order cannot hold: ${JSON.stringify(s.o_rows)}`);
  }
  problems.push(...orderPublishedServiceProblems(s.o_published_service));
  if (s.o_leftovers?.count !== 0) problems.push('a table named p6_selftest exists');
  for (const k of ORDER_UNCHANGED) if (s[k] === undefined) problems.push(`${k} could not be read`);
  if (!isRecord(s.o_data) || Object.keys(s.o_data).length === 0) problems.push('the stored rows could not be read');
  return problems;
}

// Evidence: the tables whose stored rows differ between two snapshots
// (counts and hashes only). The change writes one row, the one of the new
// table; that table appearing with its one row is the change, not a
// difference.
export function orderDataChanges(pre, post) {
  const a = pre?.o_data;
  const b = post?.o_data;
  if (!isRecord(a) || !isRecord(b)) return ['the stored rows could not be read'];
  const changes = [];
  for (const t of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (t === ORDER_TABLE_NAME && a[t] === undefined && b[t]?.rows === 1) continue;
    if (!isDeepStrictEqual(a[t], b[t])) changes.push(`${t}: ${JSON.stringify(a[t] ?? null)} → ${JSON.stringify(b[t] ?? null)}`);
  }
  return changes;
}

// Is the change on the database? The function and the table agree.
export function orderCommitted(s) {
  const f = s?.o_function;
  const table = s?.o_order_table;
  if (f?.count === 1 && f.md5 === ORDER_FUNCTION_MD5 && isRecord(table)) return 'yes';
  if (f?.count === 0 && table === null) return 'no';
  return 'unknown';
}

// What the read-only snapshots around the change must show (pre, post: the
// results of sql/order_snapshot.sql right before and right after it). A
// second look from outside: the new function has the text of the file, the
// designed settings and its one trigger; the new table is exactly as
// designed and holds its one row with an empty list; every other function,
// every other table, the roles, the schema rights and the service role's
// rights on the published copies are as they were; as many projects are
// published as before. (The stored rows themselves are compared as
// evidence, orderDataChanges.)
export function judgeOrder(pre, post) {
  const problems = orderReadiness(pre).map((p) => `before the change: ${p}`);
  if (!isRecord(post) || !isRecord(post.o_function) || !isRecord(post.o_rows)) return [...problems, 'the project order snapshot after the change could not be read'];
  const plain = (x) => JSON.parse(JSON.stringify(x));
  if (!isDeepStrictEqual(post.o_function, plain(ORDER_FUNCTION))) problems.push(`the new function is not as designed: ${JSON.stringify(post.o_function)}`.slice(0, 900));
  if (post.o_function_names?.count !== 1) problems.push('there is not exactly one function named project_order_stamp');
  for (const k of ORDER_UNCHANGED) if (post[k] === undefined || !isDeepStrictEqual(pre?.[k], post[k])) problems.push(`${k} differs from the state before the change (or could not be read)`);
  if (!isDeepStrictEqual(post.o_order_table, plain(ORDER_TABLE))) problems.push(`the order table is not as designed: ${JSON.stringify(post.o_order_table ?? null)}`.slice(0, 900));
  if (!isDeepStrictEqual(post.o_order_policies, plain(ORDER_POLICIES))) problems.push(`the policies of the order table are not as designed: ${JSON.stringify(post.o_order_policies ?? null)}`.slice(0, 900));
  if (!isDeepStrictEqual(post.o_order_grants, plain(ORDER_GRANTS))) problems.push(`the rights on the order table are not as designed: ${JSON.stringify(post.o_order_grants ?? null)}`.slice(0, 900));
  if (!isDeepStrictEqual(post.o_order_acl, { public: 0, others: 0 })) problems.push(`the order table has rights for PUBLIC or another role: ${JSON.stringify(post.o_order_acl ?? null)}`);
  if (post.o_rows.order_rows !== 1 || post.o_rows.order_entries !== 0) problems.push(`the order table does not hold exactly its one row with an empty list: ${JSON.stringify({ rows: post.o_rows.order_rows ?? null, entries: post.o_rows.order_entries ?? null })}`);
  if (!Number.isInteger(post.o_rows.published) || post.o_rows.published !== pre?.o_rows?.published || post.o_rows.published_placeable !== post.o_rows.published) {
    problems.push(`the published projects are not counted as before the change: ${JSON.stringify(pre?.o_rows ?? null)} → ${JSON.stringify(post.o_rows)}`);
  }
  return problems;
}

// What the functional checks of the order (sql/verify_order.sql) must show.
// v: the result of that run; before, after: o_data of the snapshots taken
// right before and right after it (nothing may be kept: the project tables
// hold as many rows as before, and the order is exactly as it was).
export const ORDER_VERIFY_ERRORS = Object.freeze({
  shape: 'The order of the projects is invalid.',
  gone: 'A project in the order is not on the website.',
  denied: 'permission denied for table project_website_order',
});
export const ORDER_VERIFY_REFUSED_SHAPES = 7;
export const ORDER_VERIFY_TABLES = Object.freeze([...JOURNEY_VERIFY_TABLES]);
export function judgeOrderVerify(v, before, after) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  const people = val.vo_people;
  if (!isRecord(people) || people.admin !== true || typeof people.staff !== 'boolean') return [...problems, `no active administrator to check with: ${JSON.stringify(people ?? null)}`];
  const staff = people.staff;
  is('vo_admin_read', { rows: 1, as_stored: true, key: true });
  is('vo_photos', { rows: 2 });
  is('vo_drafts', { rows: 2 });
  is('vo_published', { rows: 2 });
  is('vo_saved', { rows: 1, as_sent: true, saver_is_caller: true, dated: true, key: true });
  is('vo_kept', { rows: 1, as_saved: true });
  is('vo_service_read', { rows: 1, as_saved: true });
  if (staff) {
    is('vo_staff_read', { rows: 1 });
    is('vo_staff_change', { rows: 0 });
  } else if ('vo_staff_read' in val || 'vo_staff_change' in val) problems.push('a staff check is present although no staff member was found');
  is('vo_stranger_read', { rows: 0 });
  is('vo_stranger_change', { rows: 0 });
  is('vo_unpublished', { rows: 1 });
  is('vo_stale', { rows: 1, still_named: true });
  is('vo_saved_without', { rows: 1, as_sent: true });
  is('vo_put_back', { rows: 1, as_stored: true });
  is('vo_rows_inside', { order_rows: 1, own_projects: 2, own_drafts: 2, own_published: 1 });
  for (const k of ['vo_service_who', 'vo_anon_read']) if (k in val) problems.push(`${k}: the role was allowed to read what is closed to it`);
  // Exactly the expected refusals, nothing else: seven malformed lists, a
  // project that is not published, no change of anything but the list and
  // no row added or removed (five), the service key reading who saved it
  // and changing the list (two), a visitor without a sign-in, and the list
  // that names a project taken off the website.
  const E = ORDER_VERIFY_ERRORS;
  const want = [...Array.from({ length: ORDER_VERIFY_REFUSED_SHAPES }, () => E.shape), E.gone, E.denied, E.denied, E.denied, E.denied, E.denied,
    E.denied, E.denied, E.denied, E.gone];
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of ORDER_VERIFY_TABLES) {
    if (!Number.isInteger(before?.[t]?.rows) || before[t].rows !== after?.[t]?.rows) problems.push(`${t} does not hold as many rows as before the checks: ${JSON.stringify(before?.[t]?.rows ?? null)} → ${JSON.stringify(after?.[t]?.rows ?? null)}`);
  }
  if (!isRecord(before?.[ORDER_TABLE_NAME]) || !isDeepStrictEqual(before[ORDER_TABLE_NAME], after?.[ORDER_TABLE_NAME])) {
    problems.push(`the order is not as it was before the checks: ${JSON.stringify(before?.[ORDER_TABLE_NAME] ?? null)} → ${JSON.stringify(after?.[ORDER_TABLE_NAME] ?? null)}`);
  }
  return problems;
}

// ---- W7, the video reviews of the Reviews section: P36/P37 ----

// The two functions W7 replaces, with the hash of their text before (the
// generated W6 text) and after (the generated W7 text); the one field name
// it adds (Photos: reviews_videos); and how many lines of the schema export
// it removes and adds (lines of the rule about field names, the line of
// the rules inside the content check and the Photos line of
// website_save_draft; from the rehearsals of 2026-12-28).
export const W7_FUNCTION_MD5 = Object.freeze(w7FunctionTextMd5());
export const W7_FIELD_NAMES = Object.freeze(Object.values(W7_ADDED_FIELDS).flat());
export const W7_SCHEMA_DIFF = Object.freeze({ removed: 5, added: 5 });
// The website tables: W7 writes no row in them, and neither do the checks
// after it (the same five as for W4 to W6).
export const W7_WEBSITE_TABLES = W6_WEBSITE_TABLES;
// What a snapshot after the change must show exactly as before it.
const W7_UNCHANGED = Object.freeze(['w7_other_functions', 'w7_tables', 'w7_roles', 'w7_memberships', 'w7_schema_rights', 'w7_schema_create',
  'w7_published', 'w7_uses', 'w7_accepts_stored']);

// Before the W7 change is even tried as a dry run: s is the result of
// sql/w7_snapshot.sql. W6 must be there exactly (every field W3 to W6
// added is in the rule about field names, and the two functions W7
// replaces still have their W6 text), nothing of W7 yet, no stored version
// may use the new field (the one thing the W7 rollback refuses on), and
// every stored version must pass the rules in place. The state after the
// change is "not ready" (a second run stops here).
export function w7Readiness(s) {
  if (!isRecord(s) || !isRecord(s.w7_fields_rule) || !isRecord(s.w7_two_functions)) return ['the W7 snapshot could not be read'];
  const problems = [];
  if (s.w7_fields_rule.count !== 1 || s.w7_fields_rule.validated !== true) problems.push('the rule about field names is not there or not validated');
  else if (s.w7_fields_rule.earlier !== true) problems.push('W6 is not applied here (the rule about field names does not list every field W3 to W6 added)');
  const there = W7_FIELD_NAMES.filter((n) => s.w7_fields_rule[n] !== false);
  if (there.length) problems.push(`the rule about field names already lists: ${there.join(', ')} (W7 is applied, or the rule could not be read)`);
  if (!isDeepStrictEqual(Object.keys(s.w7_two_functions).sort(), Object.keys(W7_FUNCTION_MD5).sort())) problems.push(`the two functions W7 replaces were not found: ${Object.keys(s.w7_two_functions).join(', ') || 'none'}`);
  for (const [sig, md5] of Object.entries(W7_FUNCTION_MD5)) {
    const f = s.w7_two_functions[sig];
    if (!isRecord(f)) continue;
    if (f.md5 === md5.w7) problems.push(`${sig} already has its W7 text`);
    else if (f.md5 !== md5.w6) problems.push(`${sig} does not have its W6 text`);
  }
  if (s.w7_uses?.versions !== 0) problems.push(`stored versions that use the new field: ${JSON.stringify(s.w7_uses ?? null)}`);
  if (s.w7_accepts_stored?.ok !== true || !Number.isInteger(s.w7_accepts_stored.versions) || s.w7_accepts_stored.versions < W2_ALL_KEYS.length) {
    problems.push(`not every stored version passes the rules in place: ${JSON.stringify(s.w7_accepts_stored ?? null)}`);
  }
  if (!isRecord(s.w7_published) || !isDeepStrictEqual(Object.keys(s.w7_published).sort(), [...W2_ALL_KEYS].sort())) problems.push('not every website document is published, or they could not be read');
  if (!isRecord(s.w7_schema_create) || Object.keys(s.w7_schema_create).length === 0 || Object.values(s.w7_schema_create).some((x) => x !== false)) {
    problems.push(`a website owner role may create objects in schema public (or the roles could not be read): ${JSON.stringify(s.w7_schema_create ?? null)}`);
  }
  for (const k of W7_UNCHANGED) if (s[k] === undefined) problems.push(`${k} could not be read`);
  if (!isRecord(s.w7_data) || W7_WEBSITE_TABLES.some((t) => !isRecord(s.w7_data[t]))) problems.push('the stored rows could not be read');
  return problems;
}

// Evidence: the tables whose stored rows differ between two snapshots
// (counts and hashes only). The change itself writes no row; people may be
// working while it runs.
export const w7DataChanges = (pre, post) => journeyDataChanges({ j_data: pre?.w7_data }, { j_data: post?.w7_data });

// Is the change on the database? Told by the text of the two functions.
export function w7Committed(s) {
  const md5s = Object.entries(W7_FUNCTION_MD5).map(([sig, md5]) => [s?.w7_two_functions?.[sig]?.md5, md5]);
  if (md5s.every(([have, md5]) => have === md5.w7)) return 'yes';
  if (md5s.every(([have, md5]) => have === md5.w6)) return 'no';
  return 'unknown';
}

// What the read-only snapshots around the W7 change must show (pre, post:
// the results of sql/w7_snapshot.sql right before and right after it). A
// second look from outside: the same single, validated rule about field
// names now lists the new name (and still every earlier one); exactly the
// two functions have new text (the generated W7 text) with owner, grants
// and settings as before; and everything else is as it was: every other
// function, every table, roles, memberships and schema rights, what the
// website shows, and every stored row of the five website tables. (The
// stored rows of the other tables are compared as evidence, w7DataChanges.)
export function judgeW7(pre, post) {
  const problems = w7Readiness(pre).map((p) => `before the change: ${p}`);
  if (!isRecord(post) || !isRecord(post.w7_fields_rule) || !isRecord(post.w7_two_functions)) return [...problems, 'the W7 snapshot after the change could not be read'];
  for (const k of W7_UNCHANGED) if (post[k] === undefined || !isDeepStrictEqual(pre?.[k], post[k])) problems.push(`${k} differs from the state before W7 (or could not be read)`);
  for (const t of W7_WEBSITE_TABLES) {
    if (!isRecord(post.w7_data?.[t]) || !isDeepStrictEqual(pre?.w7_data?.[t], post.w7_data[t])) problems.push(`the stored rows of ${t} differ from the state before W7 (or could not be read)`);
  }
  if (post.w7_fields_rule.count !== 1 || post.w7_fields_rule.validated !== true || post.w7_fields_rule.earlier !== true) problems.push('the rule about field names is not there, not validated or lost a name afterwards');
  const missing = W7_FIELD_NAMES.filter((n) => post.w7_fields_rule[n] !== true);
  if (missing.length) problems.push(`the rule about field names does not list: ${missing.join(', ')}`);
  if (!isDeepStrictEqual(Object.keys(post.w7_two_functions).sort(), Object.keys(W7_FUNCTION_MD5).sort())) problems.push('the two functions W7 replaces were not found afterwards');
  for (const [sig, md5] of Object.entries(W7_FUNCTION_MD5)) {
    const x = pre?.w7_two_functions?.[sig];
    const y = post.w7_two_functions[sig];
    if (!isRecord(x) || !isRecord(y)) continue;
    if (y.md5 !== md5.w7) problems.push(`${sig} does not have the generated W7 text`);
    if (W4_FUNCTION_SETTINGS.some((k) => !isDeepStrictEqual(x[k], y[k]))) problems.push(`owner, grants or settings changed: ${sig}`);
  }
  return problems;
}

// What the rules for the new field, asked directly (sql/verify_w7.sql,
// read only), must show. v: the result of that run; before, after: w7_data
// of the snapshots taken right before and right after the checks (nothing
// may be kept: the five website tables are exactly as they were).
export const W7_VERIFY_ACCEPTED = Object.freeze(['v7_photos_without_new_field', 'v7_no_review', 'v7_one_review', 'v7_name_only', 'v7_review_without_video',
  'v7_six_reviews', 'v7_longest_texts', 'v7_six_longest']);
export const W7_VERIFY_REFUSED = Object.freeze(['v7_refused_seven_reviews', 'v7_refused_no_name', 'v7_refused_long_name', 'v7_refused_long_detail',
  'v7_refused_long_quote', 'v7_refused_two_lines', 'v7_refused_padded_name', 'v7_refused_markup', 'v7_refused_not_a_video', 'v7_refused_key_missing',
  'v7_refused_extra_key', 'v7_refused_video_spot', 'v7_refused_not_a_list', 'v7_refused_unknown_field', 'v7_refused_above_limit',
  'v7_refused_videos_in_reviews']);
export const W7_VERIFY_ERROR = 'Invalid content.';
export function judgeW7Verify(v, before, after) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  is('v7_read_only', { read_only: true });
  is('v7_published', { documents: W2_ALL_KEYS.length, ok: true });
  for (const k of W7_VERIFY_ACCEPTED) is(k, { ok: true });
  is('v7_sizes', { six_longest_within_limit: true, over_above_limit: true });
  is('v7_rights', { anon_check: false, authenticated_check: false, service_role_check: false, anon_save: false, authenticated_save: false, service_role_save: true });
  for (const k of Object.keys(val)) if (k.startsWith('v7_refused_')) problems.push(`${k}: faulty content was accepted`);
  // Exactly the expected refusals, nothing else: one per faulty content.
  const want = W7_VERIFY_REFUSED.map(() => W7_VERIFY_ERROR);
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of W7_WEBSITE_TABLES) {
    if (!isRecord(before?.[t]) || !isDeepStrictEqual(before[t], after?.[t])) problems.push(`${t} is not as it was before the checks: ${JSON.stringify(before?.[t] ?? null)} → ${JSON.stringify(after?.[t] ?? null)}`);
  }
  return problems;
}

// ---- A Build Journey with two stages or the pair alone (P7): P38/P39 ----

// The one function once more (JOURNEY_FUNCTION), with the hash of its text
// before (P5) and after (P7), as the SQL files hold them (a test recomputes
// both). The way back is never run by this program (a test pins that file).
export const JOURNEY_TWO_FUNCTION_MD5 = Object.freeze({ p5: FILMS_FUNCTION_MD5.p5, p7: '43762c13c77cd540732afa04865b1c60' });
// How many lines of the schema export the change removes and adds (lines of
// that function only: the one condition and the two comment lines that
// describe it; from the rehearsal of 2026-12-29).
export const JOURNEY_TWO_SCHEMA_DIFF = Object.freeze({ removed: 3, added: 5 });
// What a snapshot after the change must show exactly as before it.
const JOURNEY_TWO_UNCHANGED = Object.freeze(['jt_other_functions', 'jt_tables', 'jt_roles', 'jt_memberships', 'jt_schema_rights', 'jt_earlier', 'jt_leftovers']);
// What the stages after the Build Journey scripts left behind and this
// change builds on (sql/journey_two_snapshot.sql, jt_earlier): the film
// table, the order table with its function, and the two website functions
// with their W7 text. That is the state after W7 (P37).
export const JOURNEY_TWO_EARLIER = Object.freeze({ film_table: true, order_table: true, order_function: ORDER_FUNCTION_MD5,
  website_functions: Object.freeze(Object.fromEntries(Object.entries(W7_FUNCTION_MD5).map(([sig, md5]) => [sig, md5.w7]))) });

// Before the change is even tried as a dry run: s is the result of
// sql/journey_two_snapshot.sql. The function must have exactly its P5
// text; what P5, P6 and W7 added must be there; no stored journey may be
// switched on with fewer than three stages (the rule before this change
// refuses such a journey, so one would mean the database is not in the
// state this change was written for); and every stored draft and published
// copy must have the fields the rules allow. Stored journeys are fine and
// stay valid: the change only allows more. The state after the change is
// "not ready" (a second run stops here).
export function journeyTwoReadiness(s) {
  if (!isRecord(s) || !isRecord(s.jt_function) || !isRecord(s.jt_rows) || !isRecord(s.jt_uses) || !isRecord(s.jt_shapes)) return ['the Build Journey snapshot could not be read'];
  const problems = journeyFunctionProblems(s.jt_function);
  const md5 = s.jt_function.md5;
  if (md5 === JOURNEY_TWO_FUNCTION_MD5.p7) problems.push('the Build Journey with two stages or the pair alone is already applied (the function has its P7 text)');
  else if (md5 === FILMS_FUNCTION_MD5.p4) problems.push('the project films (P5) are not applied here (the function has its P4 text)');
  else if (md5 === JOURNEY_FUNCTION_MD5.p3 || md5 === JOURNEY_FUNCTION_MD5.p2) problems.push('the Build Journey and film scripts (P3, P4, P5) are not all applied here');
  else if (s.jt_function.count === 1 && md5 !== JOURNEY_TWO_FUNCTION_MD5.p5) problems.push('the function does not have its P5 text');
  if (!isDeepStrictEqual(s.jt_earlier, JSON.parse(JSON.stringify(JOURNEY_TWO_EARLIER)))) {
    problems.push(`the database is not at the state after W7 (film table, project order, the two website functions with their W7 text): ${JSON.stringify(s.jt_earlier ?? null)}`.slice(0, 700));
  }
  if (s.jt_uses.loose_drafts !== 0 || s.jt_uses.loose_published !== 0) {
    problems.push(`stored journeys that are switched on with fewer than three stages: ${JSON.stringify(s.jt_uses)}`);
  }
  if (!Number.isInteger(s.jt_uses.drafts) || !Number.isInteger(s.jt_uses.published)) problems.push('the stored journeys could not be counted');
  if (!Number.isInteger(s.jt_rows.drafts) || !Number.isInteger(s.jt_rows.published) || !Number.isInteger(s.jt_rows.films)
      || s.jt_shapes.drafts !== s.jt_rows.drafts || s.jt_shapes.published !== s.jt_rows.published) {
    problems.push(`a stored draft or published copy does not have the fields the rules allow: ${JSON.stringify({ rows: s.jt_rows, shapes: s.jt_shapes })}`);
  }
  if (s.jt_leftovers?.count !== 0) problems.push('a table named p3_selftest, p4_selftest, p5_selftest or p7_selftest exists');
  for (const k of JOURNEY_TWO_UNCHANGED) if (s[k] === undefined) problems.push(`${k} could not be read`);
  if (!isRecord(s.jt_data) || Object.keys(s.jt_data).length === 0) problems.push('the stored rows could not be read');
  return problems;
}

// Evidence: the tables whose stored rows differ between two snapshots
// (counts and hashes only). The change itself writes no row; people may be
// working while it runs.
export function journeyTwoDataChanges(pre, post) {
  const a = pre?.jt_data;
  const b = post?.jt_data;
  if (!isRecord(a) || !isRecord(b)) return ['the stored rows could not be read'];
  const changes = [];
  for (const t of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!isDeepStrictEqual(a[t], b[t])) changes.push(`${t}: ${JSON.stringify(a[t] ?? null)} → ${JSON.stringify(b[t] ?? null)}`);
  }
  return changes;
}

// Is the change on the database? Told by the text of the function alone.
export function journeyTwoCommitted(s) {
  const md5 = s?.jt_function?.md5;
  return md5 === JOURNEY_TWO_FUNCTION_MD5.p7 ? 'yes' : md5 === JOURNEY_TWO_FUNCTION_MD5.p5 ? 'no' : 'unknown';
}

// What the read-only snapshots around the change must show (pre, post: the
// results of sql/journey_two_snapshot.sql right before and right after it).
// A second look from outside: the function has the P7 text of the file with
// owner, rights, settings and trigger as before; every other function,
// every table, the roles, the schema rights and what the earlier stages
// added are as they were; every stored draft and published copy still has
// the fields the rules allow, and as many of them have a journey as before.
// (A journey with two stages may be switched on from the moment of the
// COMMIT, so the count of such journeys afterwards is evidence, not a
// fault. The stored rows themselves are compared as evidence too,
// journeyTwoDataChanges.)
export function judgeJourneyTwo(pre, post) {
  const problems = journeyTwoReadiness(pre).map((p) => `before the change: ${p}`);
  if (!isRecord(post) || !isRecord(post.jt_function)) return [...problems, 'the Build Journey snapshot after the change could not be read'];
  problems.push(...journeyFunctionProblems(post.jt_function));
  if (post.jt_function.md5 !== JOURNEY_TWO_FUNCTION_MD5.p7) problems.push('the function does not have the P7 text of the file');
  for (const k of JOURNEY_FUNCTION_SETTINGS) if (!isDeepStrictEqual(pre?.jt_function?.[k], post.jt_function[k])) problems.push(`the function's ${k} changed`);
  for (const k of JOURNEY_TWO_UNCHANGED) if (post[k] === undefined || !isDeepStrictEqual(pre?.[k], post[k])) problems.push(`${k} differs from the state before the change (or could not be read)`);
  if (!isRecord(post.jt_rows) || !isRecord(post.jt_shapes) || post.jt_shapes.drafts !== post.jt_rows.drafts || post.jt_shapes.published !== post.jt_rows.published) {
    problems.push('a stored draft or published copy does not have the fields the rules allow (or could not be read)');
  }
  if (!isRecord(post.jt_uses) || !Number.isInteger(post.jt_uses.loose_drafts) || !Number.isInteger(post.jt_uses.loose_published)) problems.push('the stored journeys could not be counted after the change');
  return problems;
}

// What the functional checks of the new rule (sql/verify_journey_two.sql)
// must show. v: the result of that run; before, after: jt_data of the
// snapshots taken right before and right after it (nothing may be kept: the
// five project tables hold as many rows as before). The refusals have the
// same four texts as in P3. The staff member without project access is
// tried only where one exists.
export const JOURNEY_TWO_VERIFY_REFUSED_SHAPES = 11;
export function judgeJourneyTwoVerify(v, before, after) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  const people = val.vt_people;
  if (!isRecord(people) || people.admin !== true || typeof people.staff !== 'boolean') return [...problems, `no active administrator to check with: ${JSON.stringify(people ?? null)}`];
  is('vt_photos', { rows: 5 });
  is('vt_plain_draft', { rows: 1, creator_is_caller: true, seven_fields: true });
  // What may be shown: three stages (as before), the pair alone, one stage
  // and the pair, two stages.
  is('vt_three_stages', { rows: 1, as_sent: true });
  is('vt_pair_only', { rows: 1, as_sent: true });
  is('vt_stage_and_pair', { rows: 1, as_sent: true });
  is('vt_two_stages', { rows: 1, editor_is_caller: true, eight_fields: true, as_sent: true });
  is('vt_draft_kept', { rows: 1, journey_as_sent: true });
  is('vt_publish', { rows: 1, publisher_is_caller: true, journey_as_sent: true });
  is('vt_other_photo_removed', { rows: 1 });
  is('vt_service_read', { rows: 1, eight_fields: true, seven_keys: true, switched_on: true, two_stages: true, no_pair: true, places_are_chosen_photos: true });
  if (people.staff) {
    is('vt_staff_read', { drafts: 1 });
    is('vt_staff_save', { rows: 0 });
  } else for (const k of ['vt_staff_read', 'vt_staff_save']) if (k in val) problems.push(`${k} present although no staff member was found`);
  is('vt_switched_off', { rows: 1, eight_fields: true, switched_off: true, rest_as_sent: true });
  is('vt_published_off', { rows: 1, switched_off: true });
  is('vt_journey_removed', { rows: 1, seven_fields: true });
  is('vt_published_without', { rows: 1, seven_fields: true });
  is('vt_rows_inside', { own_drafts: 1, own_published: 1, own_with_journey: 0 });
  if ('vt_service_drafts' in val) problems.push('vt_service_drafts: the service key was allowed to read the drafts');
  // Exactly the expected refusals, nothing else: eleven wrong journeys (one
  // stage switched on and a description only switched on among them), a
  // publish that is not the saved draft, the photo guard, the closed drafts.
  const E = JOURNEY_VERIFY_ERRORS;
  const want = [...Array.from({ length: JOURNEY_TWO_VERIFY_REFUSED_SHAPES }, () => E.shape), E.notTheDraft, E.photoOnWebsite, E.deniedDrafts];
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of FILMS_VERIFY_TABLES) {
    if (!Number.isInteger(before?.[t]?.rows) || before[t].rows !== after?.[t]?.rows) problems.push(`${t} does not hold as many rows as before the checks: ${JSON.stringify(before?.[t]?.rows ?? null)} → ${JSON.stringify(after?.[t]?.rows ?? null)}`);
  }
  return problems;
}

// ---- W8, the years in review and a team event on the team's page: P40/P41 ----

// The two functions W8 replaces, with the hash of their text before (the
// generated W7 text) and after (the generated W8 text); the four field
// names it adds (About: team_event_title, team_event_text; Photos:
// about_team_event, year_recaps); the Photos limit it raises; and how many
// lines of the schema export it removes and adds (lines of the rule about
// field names, the line of the rules inside the content check and one line
// per changed document in website_save_draft; from the rehearsals of
// 2026-12-30).
export const W8_FUNCTION_MD5 = Object.freeze(w8FunctionTextMd5());
export const W8_FIELD_NAMES = Object.freeze(Object.values(W8_ADDED_FIELDS).flat());
export const W8_PHOTOS_LIMIT = Object.freeze({ ...W8_RAISED_LIMITS.photos });
export const W8_SCHEMA_DIFF = Object.freeze({ removed: 9, added: 9 });
// The website tables: W8 writes no row in them, and neither do the checks
// after it (the same five as for W4 to W7).
export const W8_WEBSITE_TABLES = W7_WEBSITE_TABLES;
// What a snapshot after the change must show exactly as before it.
const W8_UNCHANGED = Object.freeze(['w8_other_functions', 'w8_tables', 'w8_roles', 'w8_memberships', 'w8_schema_rights', 'w8_schema_create',
  'w8_published', 'w8_uses', 'w8_accepts_stored']);

// Before the W8 change is even tried as a dry run: s is the result of
// sql/w8_snapshot.sql. W7 must be there exactly (every field W3 to W7
// added is in the rule about field names, and the two functions W8
// replaces still have their W7 text), nothing of W8 yet; no stored version
// may use one of the new fields or be larger than the earlier Photos limit
// (the two things the W8 rollback refuses on); and every stored version
// must pass the rules in place. The state after the change is "not ready"
// (a second run stops here).
export function w8Readiness(s) {
  if (!isRecord(s) || !isRecord(s.w8_fields_rule) || !isRecord(s.w8_two_functions)) return ['the W8 snapshot could not be read'];
  const problems = [];
  if (s.w8_fields_rule.count !== 1 || s.w8_fields_rule.validated !== true) problems.push('the rule about field names is not there or not validated');
  else if (s.w8_fields_rule.earlier !== true) problems.push('W7 is not applied here (the rule about field names does not list every field W3 to W7 added)');
  const there = W8_FIELD_NAMES.filter((n) => s.w8_fields_rule[n] !== false);
  if (there.length) problems.push(`the rule about field names already lists: ${there.join(', ')} (W8 is applied, or the rule could not be read)`);
  if (!isDeepStrictEqual(Object.keys(s.w8_two_functions).sort(), Object.keys(W8_FUNCTION_MD5).sort())) problems.push(`the two functions W8 replaces were not found: ${Object.keys(s.w8_two_functions).join(', ') || 'none'}`);
  for (const [sig, md5] of Object.entries(W8_FUNCTION_MD5)) {
    const f = s.w8_two_functions[sig];
    if (!isRecord(f)) continue;
    if (f.md5 === md5.w8) problems.push(`${sig} already has its W8 text`);
    else if (f.md5 !== md5.w7) problems.push(`${sig} does not have its W7 text`);
  }
  const uses = s.w8_uses;
  if (uses?.versions !== 0 || uses?.big !== 0) problems.push(`stored versions that use a new field or the larger limit: ${JSON.stringify(uses ?? null)}`);
  if (s.w8_accepts_stored?.ok !== true || !Number.isInteger(s.w8_accepts_stored.versions) || s.w8_accepts_stored.versions < W2_ALL_KEYS.length) {
    problems.push(`not every stored version passes the rules in place: ${JSON.stringify(s.w8_accepts_stored ?? null)}`);
  }
  if (!isRecord(s.w8_published) || !isDeepStrictEqual(Object.keys(s.w8_published).sort(), [...W2_ALL_KEYS].sort())) problems.push('not every website document is published, or they could not be read');
  if (!isRecord(s.w8_schema_create) || Object.keys(s.w8_schema_create).length === 0 || Object.values(s.w8_schema_create).some((x) => x !== false)) {
    problems.push(`a website owner role may create objects in schema public (or the roles could not be read): ${JSON.stringify(s.w8_schema_create ?? null)}`);
  }
  for (const k of W8_UNCHANGED) if (s[k] === undefined) problems.push(`${k} could not be read`);
  if (!isRecord(s.w8_data) || W8_WEBSITE_TABLES.some((t) => !isRecord(s.w8_data[t]))) problems.push('the stored rows could not be read');
  return problems;
}

// Evidence: the tables whose stored rows differ between two snapshots
// (counts and hashes only). The change itself writes no row; people may be
// working while it runs.
export const w8DataChanges = (pre, post) => journeyDataChanges({ j_data: pre?.w8_data }, { j_data: post?.w8_data });

// Is the change on the database? Told by the text of the two functions.
export function w8Committed(s) {
  const md5s = Object.entries(W8_FUNCTION_MD5).map(([sig, md5]) => [s?.w8_two_functions?.[sig]?.md5, md5]);
  if (md5s.every(([have, md5]) => have === md5.w8)) return 'yes';
  if (md5s.every(([have, md5]) => have === md5.w7)) return 'no';
  return 'unknown';
}

// What the read-only snapshots around the W8 change must show (pre, post:
// the results of sql/w8_snapshot.sql right before and right after it). A
// second look from outside: the same single, validated rule about field
// names now lists the new names (and still every earlier one); exactly the
// two functions have new text (the generated W8 text) with owner, grants
// and settings as before; and everything else is as it was: every other
// function, every table, roles, memberships and schema rights, what the
// website shows, the stored versions' use of the new rules, and every
// stored row of the five website tables. (The stored rows of the other
// tables are compared as evidence, w8DataChanges.)
export function judgeW8(pre, post) {
  const problems = w8Readiness(pre).map((p) => `before the change: ${p}`);
  if (!isRecord(post) || !isRecord(post.w8_fields_rule) || !isRecord(post.w8_two_functions)) return [...problems, 'the W8 snapshot after the change could not be read'];
  for (const k of W8_UNCHANGED) if (post[k] === undefined || !isDeepStrictEqual(pre?.[k], post[k])) problems.push(`${k} differs from the state before W8 (or could not be read)`);
  for (const t of W8_WEBSITE_TABLES) {
    if (!isRecord(post.w8_data?.[t]) || !isDeepStrictEqual(pre?.w8_data?.[t], post.w8_data[t])) problems.push(`the stored rows of ${t} differ from the state before W8 (or could not be read)`);
  }
  if (post.w8_fields_rule.count !== 1 || post.w8_fields_rule.validated !== true || post.w8_fields_rule.earlier !== true) problems.push('the rule about field names is not there, not validated or lost a name afterwards');
  const missing = W8_FIELD_NAMES.filter((n) => post.w8_fields_rule[n] !== true);
  if (missing.length) problems.push(`the rule about field names does not list: ${missing.join(', ')}`);
  if (!isDeepStrictEqual(Object.keys(post.w8_two_functions).sort(), Object.keys(W8_FUNCTION_MD5).sort())) problems.push('the two functions W8 replaces were not found afterwards');
  for (const [sig, md5] of Object.entries(W8_FUNCTION_MD5)) {
    const x = pre?.w8_two_functions?.[sig];
    const y = post.w8_two_functions[sig];
    if (!isRecord(x) || !isRecord(y)) continue;
    if (y.md5 !== md5.w8) problems.push(`${sig} does not have the generated W8 text`);
    if (W4_FUNCTION_SETTINGS.some((k) => !isDeepStrictEqual(x[k], y[k]))) problems.push(`owner, grants or settings changed: ${sig}`);
  }
  return problems;
}

// What the new rules, asked directly (sql/verify_w8.sql, read only), must
// show. v: the result of that run; before, after: w8_data of the snapshots
// taken right before and right after the checks (nothing may be kept: the
// five website tables are exactly as they were).
export const W8_VERIFY_ACCEPTED = Object.freeze(['v8_about_without_new_fields', 'v8_no_event', 'v8_event_named', 'v8_event_title_only', 'v8_event_longest',
  'v8_photos_without_new_fields', 'v8_no_picture_no_year', 'v8_one_event_picture', 'v8_event_full', 'v8_one_year', 'v8_year_message_only',
  'v8_year_video_only', 'v8_year_several_lines', 'v8_twelve_years', 'v8_longest_message', 'v8_all_places_used', 'v8_between_limits']);
export const W8_VERIFY_REFUSED = Object.freeze(['v8_refused_long_title', 'v8_refused_long_event_text', 'v8_refused_title_two_lines',
  'v8_refused_padded_event_text', 'v8_refused_event_markup', 'v8_refused_title_not_text', 'v8_refused_event_pictures_in_about',
  'v8_refused_years_in_about', 'v8_refused_too_many_event_pictures', 'v8_refused_thirteen_years', 'v8_refused_short_year', 'v8_refused_long_year',
  'v8_refused_long_message', 'v8_refused_padded_message', 'v8_refused_message_markup', 'v8_refused_not_a_video', 'v8_refused_year_key_missing',
  'v8_refused_year_extra_key', 'v8_refused_spot_as_year', 'v8_refused_year_as_event_picture', 'v8_refused_video_spot_as_event_picture',
  'v8_refused_event_not_a_photo', 'v8_refused_years_not_a_list', 'v8_refused_unknown_field', 'v8_refused_above_limit', 'v8_refused_title_in_photos',
  'v8_refused_years_in_reviews']);
export const W8_VERIFY_ERROR = 'Invalid content.';
export function judgeW8Verify(v, before, after) {
  const problems = [];
  const val = v?.values ?? {};
  const is = (key, want) => { if (!isDeepStrictEqual(val[key], want)) problems.push(`${key}: ${JSON.stringify(val[key] ?? null)}, expected ${JSON.stringify(want)}`); };
  if (v?.status !== 0) problems.push(`psql exit ${v?.status}`);
  is('v8_read_only', { read_only: true });
  is('v8_published', { documents: W2_ALL_KEYS.length, ok: true });
  for (const k of W8_VERIFY_ACCEPTED) is(k, { ok: true });
  is('v8_sizes', { between_above_earlier_limit: true, between_within_new_limit: true, full_within_new_limit: true, over_above_new_limit: true });
  is('v8_rights', { anon_check: false, authenticated_check: false, service_role_check: false, anon_save: false, authenticated_save: false, service_role_save: true });
  for (const k of Object.keys(val)) if (k.startsWith('v8_refused_')) problems.push(`${k}: faulty content was accepted`);
  // Exactly the expected refusals, nothing else: one per faulty content.
  const want = W8_VERIFY_REFUSED.map(() => W8_VERIFY_ERROR);
  if (!isDeepStrictEqual(v?.errors ?? [], want)) problems.push(`refusals: ${JSON.stringify(v?.errors ?? [])}, expected ${JSON.stringify(want)}`.slice(0, 900));
  for (const t of W8_WEBSITE_TABLES) {
    if (!isRecord(before?.[t]) || !isDeepStrictEqual(before[t], after?.[t])) problems.push(`${t} is not as it was before the checks: ${JSON.stringify(before?.[t] ?? null)} → ${JSON.stringify(after?.[t] ?? null)}`);
  }
  return problems;
}

// ---- Process plumbing ----

export function makeRunner({ conn, out, spawn = spawnSync, log = console.log }) {
  const env = { ...process.env, PGHOST: conn.host, PGPORT: String(conn.port), PGUSER: conn.user, PGDATABASE: conn.database,
    PGSSLMODE: conn.sslmode, PGAPPNAME: APP_NAME, PGCONNECT_TIMEOUT: '20', PGPASSWORD: conn.password };
  const docker = (tool, args, input, timeout) => {
    // Real runs: the pooler address is looked up ONCE at the start (with
    // retries) and handed to every container, so a lost lookup in the middle
    // of a run cannot stop a step (2026-12-16: this PC's lookups failed on
    // and off, also through public resolvers). The host name itself stays
    // in PGHOST. Rehearsals keep Docker's own network names.
    const r = spawn('docker', ['run', '--rm', '-i', '--pull', 'never',
      ...(conn.network ? ['--network', conn.network] : ['--dns', '1.1.1.1', '--dns', '8.8.8.8']),
      ...(conn.address ? ['--add-host', `${conn.host}:${conn.address}`] : []),
      ...['PGHOST', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGSSLMODE', 'PGAPPNAME', 'PGCONNECT_TIMEOUT', 'PGPASSWORD'].flatMap((n) => ['-e', n]),
      '--entrypoint', tool, IMAGE, ...args], { input, env, timeout, windowsHide: true, maxBuffer: 512 * 1024 * 1024 });
    return { status: r.status, stdout: (r.stdout ?? Buffer.alloc(0)), stderr: (r.stderr ?? Buffer.alloc(0)).toString('utf8'), error: r.error?.message };
  };
  const save = (name, content) => fs.writeFileSync(path.join(out, name), content);
  return {
    // vars: psql variables for the file (-v name=value); the names and
    // values are fixed in this program, never typed in.
    readOnly(label, file, vars = {}) {
      // Our own check files: line endings normalised (Git may check them
      // out with CR LF on Windows; psql meta-commands must see plain LF).
      const input = Buffer.from(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), 'utf8');
      const r = docker('psql', ['-X', '-q', '-A', '-t', '-F', '|', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`])], input, 120000);
      const stdout = r.stdout.toString('utf8');
      save(`${label}.out.txt`, stdout);
      save(`${label}.err.txt`, r.stderr);
      return { status: r.status, values: parseKv(stdout), errors: errorsOf(r.stderr), notices: noticesOf(r.stderr), timeout: r.error };
    },
    change(label, input) {
      const r = docker('psql', ['-X', '-v', 'ON_ERROR_STOP=1'], input, 600000);
      const stdout = r.stdout.toString('utf8');
      save(`${label}.log`, `--- stdout\n${stdout}\n--- stderr\n${r.stderr}\n--- exit ${r.status}\n`);
      return { status: r.status, stdout, stderr: r.stderr, timeout: r.error };
    },
    // The saved schema export of an earlier exportE(label), as text.
    savedSchema(label) {
      try { return fs.readFileSync(path.join(out, `${label}_schema.sql`), 'utf8'); } catch { return null; }
    },
    exportE(label) {
      const result = {};
      for (const [kind, args] of Object.entries(exportArgs)) {
        const [tool, ...rest] = args;
        const r = docker(tool, rest, undefined, 300000);
        // The tool's own messages (never the password) for a failed export.
        save(`${label}_${kind}.err.txt`, r.stderr);
        if (r.status !== 0 || r.stdout.length === 0) {
          result[kind] = null;
          result[`${kind}Error`] = errorsOf(r.stderr).join(' | ').slice(0, 300) || toolErrorLine(r.stderr) || `exit ${r.status} ${r.error ?? ''}`;
          continue;
        }
        save(`${label}_${kind}.sql`, r.stdout);
        result[kind] = sha256(r.stdout);
      }
      log(`  export ${label}: schema ${result.schema?.slice(0, 16) ?? 'FAILED'}…, roles ${result.roles?.slice(0, 16) ?? 'not available'}…`);
      return result;
    },
    // A copy (structure and data) of the two project schemas in pg_dump's
    // custom format, saved in the git-ignored results folder. The content
    // is confidential company data: it is never printed, parsed or logged
    // here. Only the archive's table of contents is read back (object
    // names, no rows), which also proves the file is a readable archive.
    backup(label) {
      const r = docker('pg_dump', ['-Fc', ...BACKUP_SCHEMAS.flatMap((s) => ['-n', s])], undefined, 600000);
      save(`${label}.err.txt`, r.stderr);
      if (r.status !== 0 || r.stdout.length === 0) {
        return { ok: false, error: errorsOf(r.stderr).join(' | ').slice(0, 300) || toolErrorLine(r.stderr) || `pg_dump exit ${r.status} ${r.error ?? ''}`.trim() };
      }
      const file = `${label}.dump`;
      save(file, r.stdout);
      const toc = docker('pg_restore', ['-l'], r.stdout, 120000);
      const tables = toc.status === 0 ? tablesInToc(toc.stdout.toString('utf8')) : [];
      const ok = toc.status === 0 && tables.length > 0;
      return { ok, file, bytes: r.stdout.length, sha256: sha256(r.stdout), tables,
        ...(ok ? {} : { error: toc.status === 0 ? 'the archive lists no table data' : `the archive could not be read back (pg_restore exit ${toc.status})` }) };
    },
  };
}

// ---- Connection details ----

// The Session pooler string as the dashboard shows it (password placeholder
// still in it). Anything else is refused without echoing it.
const POOLER = /^postgres(?:ql)?:\/\/(postgres\.[a-z0-9]{20}):\[YOUR-PASSWORD\]@(aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com):5432\/postgres$/;
export function parsePoolerString(s) {
  const m = String(s ?? '').trim().match(POOLER);
  return m ? { user: m[1], host: m[2], port: 5432, database: 'postgres', sslmode: 'require' } : null;
}

// The same Session pooler text with the password already in the place of
// [YOUR-PASSWORD] (people follow Supabase's own hint and fill it in). The
// password is read as libpq reads a connection URI (percent-decoded; square
// brackets left around it are dropped). It is used for this run only and is
// never shown, stored or logged by this program.
const POOLER_FILLED = /^postgres(?:ql)?:\/\/(postgres\.[a-z0-9]{20}):(.+)@(aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com):5432\/postgres$/;
export function parseFilledPoolerString(s) {
  const t = String(s ?? '').trim();
  if (parsePoolerString(t)) return null;
  const m = t.match(POOLER_FILLED);
  if (!m) return null;
  let password = m[2];
  if (/^\[.+\]$/.test(password)) password = password.slice(1, -1);
  try { password = decodeURIComponent(password); } catch { /* not percent-encoded: taken as it is */ }
  password = cleanSecret(password);
  return password ? { user: m[1], host: m[3], port: 5432, database: 'postgres', sslmode: 'require', password } : null;
}

// Why a pasted text is not accepted: one of a few fixed sentences. The text
// itself is never repeated or stored (it may contain a password).
export function connectionTextProblem(s) {
  const t = String(s ?? '').trim();
  if (parsePoolerString(t) || parseFilledPoolerString(t)) return null;
  if (!t) return 'nothing was pasted';
  if (!/^postgres(?:ql)?:\/\//.test(t)) return 'that is not a connection text (it does not start with postgresql://)';
  if (/@db\.[a-z0-9]+\.supabase\.co:/.test(t)) return 'that is the "Direct connection" text; the "Session pooler" text is needed';
  if (/\.pooler\.supabase\.com:6543\//.test(t)) return 'that is the "Transaction pooler" text (port 6543); the "Session pooler" text (port 5432) is needed';
  if (/\.pooler\.supabase\.com:5432\/postgres\?/.test(t)) return 'the text has extra settings after /postgres; the plain "Session pooler" text is needed';
  if (/\.pooler\.supabase\.com:5432\/postgres$/.test(t) && !t.includes(':[YOUR-PASSWORD]@')) {
    return 'the text must still contain [YOUR-PASSWORD] exactly as Supabase shows it (the password is typed at a later question, never inside this text)';
  }
  const port = /:5432\/[^/]*$/.test(t) ? '5432' : /:6543\/[^/]*$/.test(t) ? '6543' : 'other';
  return `the text is not in the form Supabase shows for the "Session pooler" (placeholder ${t.includes('[YOUR-PASSWORD]') ? 'present' : 'missing'}, `
    + `pooler address ${/\.pooler\.supabase\.com/.test(t) ? 'present' : 'missing'}, port ${port})`;
}
export const MAX_TEXT_TRIES = 5;

// 'y'/'yes' → true, 'n'/'no' → false, anything else → null (asked again).
export function parseYesNo(answer) {
  const a = String(answer ?? '').trim().toLowerCase();
  return a === 'y' || a === 'yes' ? true : a === 'n' || a === 'no' ? false : null;
}

// What a terminal may add around a pasted secret: bracketed-paste markers
// and stray control characters. Everything printable is kept as typed.
export function cleanSecret(raw) {
  // eslint-disable-next-line no-control-regex
  return String(raw ?? '').replace(/\u001b\[20[01]~/g, '').replace(/[\u0000-\u001f\u007f]/g, '');
}

// One reader for all visible questions (closing and re-opening a reader on
// the same input can lose typed-ahead text).
function visiblePrompts() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, historySize: 0 });
  let closed = false;
  let pending = null;
  rl.on('close', () => { closed = true; if (pending) pending(new Error('input closed. Nothing was done.')); });
  return {
    ask: (question) => new Promise((resolve, reject) => {
      if (closed) { reject(new Error('input closed. Nothing was done.')); return; }
      pending = reject;
      rl.question(question, (a) => { pending = null; resolve(a); });
    }),
    close: () => { pending = null; rl.close(); },
  };
}
function askHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) { reject(new Error('the password prompt needs an interactive terminal')); return; }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const done = (fn) => { stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', onData); process.stdout.write('\n'); fn(); };
    function onData(chunk) {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') { done(() => resolve(value)); return; }
        if (c === '\u0003') { done(() => reject(new Error('cancelled'))); return; }
        if (c === '\u007f' || c === '\b') { value = value.slice(0, -1); continue; }
        value += c;
      }
    }
    stdin.on('data', onData);
  });
}

// A note about where a real start stands, for Claude Code to read instead
// of the screen: stage names and this program's own fixed messages only,
// never anything that was typed or pasted. Writing it never stops a run.
const START_NOTE = path.join(HERE, '.out', 'last-start.json');
export function noteStart(stage, extra = {}, file = START_NOTE) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, stage, ...extra })}\n`);
  } catch { /* a note only */ }
}

// Clears the window and what can be scrolled back to: a pasted text may
// contain a password and must not stay on the screen.
const CLEAR_SCREEN = '\u001b[2J\u001b[3J\u001b[H';

// The questions of a real run, in order: the connection string and the
// backup question (visible), then the password (hidden; not asked when the
// pasted text already contains it). Nothing is connected or changed here.
// A text that is not accepted is asked for again (with the reason), a few
// times. note() gets fixed stage names and the fixed reason sentences only.
export async function askConnection(say = console.log, note = () => {}, write = (t) => process.stdout.write(t)) {
  say('Shared database stage: reviewed, pinned changes only, each after read-only checks and a dry run.\n');
  say('Paste the "Session pooler" connection string from the Supabase dashboard');
  say('(as it is shown there, or with the database password already filled in).');
  // The two visible questions share one reader; the hidden one comes last.
  const visible = visiblePrompts();
  let parsed;
  let wantBackup;
  try {
    let refused = null;
    for (let tries = 1; !parsed; tries += 1) {
      note('waiting for the connection text', refused ? { tries, refused } : {});
      const text = await visible.ask('Connection string: ');
      write(CLEAR_SCREEN);
      refused = connectionTextProblem(text);
      if (!refused) { parsed = parsePoolerString(text) ?? parseFilledPoolerString(text); break; }
      if (tries >= MAX_TEXT_TRIES) throw new Error(`the connection text was not accepted ${tries} times (last reason: ${refused}). Nothing was done.`);
      say(`Not accepted: ${refused}.`);
      say('Nothing was done. Copy the "Session pooler" text again, paste it here and press Enter.');
    }
    say(`Connection text accepted${parsed.password ? ' (with the password that was in it; it is not saved anywhere)' : ''}.`);
    say('\nBackup copy (recommended): before any change, the project tables can be copied');
    say('into a file on this PC. It stays in a results folder of this project that Git ignores.');
    note('waiting for the backup answer');
    for (wantBackup = null; wantBackup === null;) {
      wantBackup = parseYesNo(await visible.ask('Save a backup copy first? Type y or n, then press Enter: '));
    }
  } finally { visible.close(); }
  say('');
  if (parsed.password) {
    note('questions answered');
    return { conn: parsed, wantBackup };
  }
  note('waiting for the password');
  const password = cleanSecret(await askHidden('Database password (nothing appears while you type or paste; then press Enter): '));
  if (!password) throw new Error('no password entered. Nothing was done.');
  note('questions answered');
  return { conn: { ...parsed, password }, wantBackup };
}

// The pooler's IPv4 address, looked up once for the whole run: public
// resolvers and the PC's own in turn, retried on failure. Only a plain
// IPv4 answer is accepted. Throws when nothing answers (nothing was done).
export async function lookupAddress(host, {
  tries = 20, pause = 1500,
  resolvers = [['1.1.1.1', '8.8.8.8'], ['8.8.8.8', '1.1.1.1'], null],
  resolve = async (h, servers) => { const r = new Resolver({ timeout: 3000, tries: 1 }); if (servers) r.setServers(servers); return r.resolve4(h); },
} = {}) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const found = (await resolve(host, resolvers[i % resolvers.length])).filter((a) => /^\d{1,3}(\.\d{1,3}){3}$/.test(a));
      if (found.length) return found[0];
    } catch { /* lost lookup: try again */ }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, pause));
  }
  throw new Error(`the address of ${host} could not be looked up (${tries} tries). Nothing was done; check the internet connection and start again.`);
}

// ---- Phases ----

export const PHASES = Object.freeze([
  { id: 'P0', title: 'Read-only checks and the "before" export' },
  { id: 'P1', title: 'Migration A dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P2', title: 'Migration A (COMMIT), then the inquiry checks (rolled back)' },
  { id: 'P3', title: 'Last-admin fix dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P4', title: 'Last-admin fix (COMMIT), then the inquiry and staff checks (rolled back)' },
  { id: 'P5', title: 'W1 checks: MG-1 (refuses when a W1 role exists) and MG-6 dry run (ROLLBACK)' },
  { id: 'P6', title: 'W1 (COMMIT)' },
  { id: 'P7', title: 'Functional checks: inquiries, staff, W1 (one transaction, always ROLLBACK)' },
  { id: 'P8', title: 'W2 (website page text) dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P9', title: 'W2 (COMMIT), then the checks: inquiries, staff, website (rolled back)' },
  { id: 'P10', title: 'Projects: readiness check and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P11', title: 'Projects (COMMIT), then the checks: inquiries, staff, website, projects (rolled back)' },
  { id: 'P12', title: 'Project website side: readiness check and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P13', title: 'Project website side (COMMIT), then the checks: inquiries, staff, website, project website side (rolled back)' },
  { id: 'P14', title: 'W3 (later website fields): readiness check and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P15', title: 'W3 (COMMIT), then the checks: inquiries, staff, website (rolled back)' },
  { id: 'P16', title: 'Customers (Migration 1): readiness check, the existing checks (rolled back), and dry run with the check inside the transaction (ends in ROLLBACK; nothing kept)' },
  { id: 'P17', title: 'Customers: the check inside the transaction, then COMMIT; then the checks from outside: inquiries, staff, website, customers (rolled back); a recovery report if any of them fails' },
  { id: 'P18', title: 'Activity history (A1): readiness check, the existing checks (rolled back), and dry run with the check inside the transaction (ends in ROLLBACK; nothing kept)' },
  { id: 'P19', title: 'Activity history: the check inside the transaction, then COMMIT (recording starts); then the checks from outside: inquiries, staff, website, activity history (rolled back); a recovery report if any of them fails' },
  { id: 'P20', title: 'Inquiry email (M2): readiness check, the existing checks (rolled back), and dry run with the check inside the transaction (ends in ROLLBACK; nothing kept)' },
  { id: 'P21', title: 'Inquiry email: the check inside the transaction, then COMMIT; then the checks from outside: inquiries, staff, website, inquiry email (rolled back); a recovery report if any of them fails' },
  { id: 'P22', title: 'Build Journey (P3): readiness check, the existing checks (rolled back), and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P23', title: 'Build Journey (COMMIT), then the checks from outside: inquiries, staff, website, Build Journey (rolled back)' },
  { id: 'P24', title: 'Build Journey switch and descriptions (P4): readiness check, the existing checks (rolled back), and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P25', title: 'Build Journey switch and descriptions (COMMIT), then the checks from outside: inquiries, staff, website, Build Journey (rolled back)' },
  { id: 'P26', title: 'W4 (further pictures of services and materials): readiness check, the existing checks (rolled back), and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P27', title: 'W4 (COMMIT), then the checks from outside: inquiries, staff, website (rolled back), and the rules for the further pictures (read only)' },
  { id: 'P28', title: 'W5 (highlights, Process video, further team pictures): readiness check, the existing checks (rolled back), and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P29', title: 'W5 (COMMIT), then the checks from outside: inquiries, staff, website (rolled back), and the rules for the new fields (read only)' },
  { id: 'P30', title: 'Project films (P5): readiness check, the existing checks (rolled back), and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P31', title: 'Project films (COMMIT), then the checks from outside: inquiries, staff, website, project films (rolled back)' },
  { id: 'P32', title: 'W6 (descriptions of further services, pictures of material groups and further services, more room, larger Photos limit): readiness check, the existing checks (rolled back), and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P33', title: 'W6 (COMMIT), then the checks from outside: inquiries, staff, website (rolled back), and the new rules (read only)' },
  { id: 'P34', title: 'The order of the projects on the public website (P6): readiness check, the existing checks (rolled back), and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P35', title: 'The order of the projects (COMMIT), then the checks from outside: inquiries, staff, website, the project order (rolled back)' },
  { id: 'P36', title: 'W7 (the video reviews of the Reviews section): readiness check, the existing checks (rolled back), and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P37', title: 'W7 (COMMIT), then the checks from outside: inquiries, staff, website (rolled back), and the rules for the new field (read only)' },
  { id: 'P38', title: 'A Build Journey with two stages or the pair alone (P7): readiness check, the existing checks (rolled back), and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P39', title: 'A Build Journey with two stages or the pair alone (COMMIT), then the checks from outside: inquiries, staff, website, the Build Journey (rolled back)' },
  { id: 'P40', title: 'W8 (the years in review and a team event on the team\'s page): readiness check, the existing checks (rolled back), and dry run (ends in ROLLBACK; nothing kept)' },
  { id: 'P41', title: 'W8 (COMMIT), then the checks from outside: inquiries, staff, website (rolled back), and the new rules (read only)' },
]);

// The record of a stopped phase: its data, then ok: false and the problems
// (in this order, so the phase's own "ok: true" cannot overwrite them; until
// 2026-12-16 a stopped phase's file said ok: true next to its problems).
export const stoppedRecord = (problems, data) => ({ ...data, ok: false, problems });

class Stop extends Error {}

async function main() {
  const argv = process.argv.slice(2);
  const rehearsal = argv.includes('--rehearsal');
  const autoGo = argv.includes('--auto-go');
  const from = (argv.find((a) => a.startsWith('--from=')) ?? '--from=P1').slice(7);
  if (autoGo && !rehearsal) throw new Error('--auto-go is only allowed with --rehearsal');
  if (!PHASES.some((p) => p.id === from) || from === 'P0') throw new Error(`--from must be one of P1..${PHASES.at(-1).id} (P0 always runs first)`);

  const pins = [...pinProblems(), ...customersComposeProblems(), ...activityComposeProblems(), ...m2ComposeProblems()];
  if (pins.length) throw new Error(`pinned files differ: ${pins.join('; ')}`);
  const img = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], { windowsHide: true });
  if (img.status !== 0) throw new Error(`the pinned image ${IMAGE} is not available locally (no download is allowed)`);

  let conn;
  let wantBackup;
  if (rehearsal) {
    conn = { host: process.env.BW_REHEARSAL_HOST, port: 5432, user: 'postgres', database: 'postgres', sslmode: 'disable',
      network: process.env.BW_REHEARSAL_NETWORK, password: process.env.BW_REHEARSAL_PASSWORD };
    if (!conn.host || !conn.network || !conn.password || !/^bw-rehearsal-/.test(conn.host) || !/^bw-rehearsal-/.test(conn.network)) {
      throw new Error('rehearsal needs BW_REHEARSAL_HOST, BW_REHEARSAL_NETWORK (both bw-rehearsal-*) and BW_REHEARSAL_PASSWORD');
    }
    wantBackup = argv.includes('--backup');
  } else {
    ({ conn, wantBackup } = await askConnection(console.log, noteStart));
    noteStart('looking up the database address');
    conn = { ...conn, address: await lookupAddress(conn.host) };
    console.log('Database address looked up; it is used for the whole run.');
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = path.join(HERE, '.out', `${stamp}-${rehearsal ? 'rehearsal' : 'shared'}`);
  fs.mkdirSync(out, { recursive: true });
  if (!rehearsal) noteStart('running', { folder: path.basename(out) });
  const status = { started: new Date().toISOString(), target: rehearsal ? 'rehearsal container' : 'shared database (Session pooler)', from, phases: {} };
  const writeStatus = () => fs.writeFileSync(path.join(out, 'status.json'), `${JSON.stringify(status, null, 2)}\n`);
  writeStatus();
  const say = (s) => console.log(s);
  say(`\nResults folder: ${path.relative(REPO, out)}`);
  const run = makeRunner({ conn, out, log: say });
  const sql = (f) => path.join(HERE, 'sql', f);
  const bytesOf = (key) => fs.readFileSync(path.join(REPO, CHANGES[key].file));
  const exports = {};
  const exportLabels = {};

  const waitFor = async (id) => {
    if (autoGo) return;
    status.waitingFor = id;
    writeStatus();
    say(`\nWaiting for Claude Code to review the results before ${id} (nothing is running; safe to wait).`);
    for (;;) {
      if (fs.existsSync(path.join(out, 'STOP'))) throw new Stop(`stopped before ${id} (STOP file)`);
      if (fs.existsSync(path.join(out, `GO-${id}`))) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    delete status.waitingFor;
  };
  const phaseResult = (id, data) => {
    status.phases[id] = { ...data, finished: new Date().toISOString() };
    fs.writeFileSync(path.join(out, `phase-${id}.json`), `${JSON.stringify(data, null, 2)}\n`);
    writeStatus();
  };
  const stopIf = (id, problems, data) => {
    if (problems.length) { phaseResult(id, stoppedRecord(problems, data)); throw new Stop(`${id} stopped: ${problems.join('; ')}`); }
  };
  const state = (label) => run.readOnly(label, sql('state.sql'));
  // The functional checks after a committed change (everything they do is
  // rolled back), then the state snapshot, judged against the state before
  // the first change.
  let stateBefore = null;
  const verify = (id, level, data) => {
    say(`  functional checks (level ${level}): running…`);
    const v = run.readOnly(`${id}_verify`, sql('verify.sql'), { verify_level: level });
    data.verify = v.values;
    data.verifyNotices = v.notices;
    data.verifyErrors = v.errors;
    data.state = state(`${id}_state`).values;
    data.verifyProblems = judgeVerify(level, v, stateBefore, data.state);
    say(`  functional checks (level ${level}): ${data.verifyProblems.length ? `PROBLEM: ${data.verifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
    return data.verifyProblems;
  };
  const change = (id, key, kind) => {
    const c = CHANGES[key];
    // Customers, A1 and M2 never run alone: always with their check inside the transaction.
    const input = key === 'customers' ? composeCustomers(kind) : key === 'activity' ? composeActivity(kind) : key === 'm2' ? composeM2(kind)
      : kind === 'apply' ? bytesOf(key) : kind === 'dry' ? dryRunCopy(bytesOf(key), c) : mg1Copy(bytesOf(key));
    say(`  ${key} ${kind}: running…`);
    // Wall time of the whole psql run (evidence: a W1 dry run holds the
    // staff_profiles lock about as long as the real apply will).
    const t0 = Date.now();
    const r = run.change(`${id}_${key}_${kind}`, input);
    const ms = Date.now() - t0;
    const problems = judgeChange(kind, c, r);
    say(`  ${key} ${kind}: ${problems.length ? `PROBLEM: ${problems.join('; ')}` : 'as expected'} (${(ms / 1000).toFixed(1)} s)`);
    return { problems, notices: noticesOf(r.stderr), errors: errorsOf(r.stderr), lastTag: lastTag(r.stdout), exit: r.status, ms };
  };
  const sameAs = (a, b) => a?.schema && a.schema === b?.schema && (a.roles ?? null) === (b?.roles ?? null);

  const order = PHASES.map((p) => p.id);
  const runs = (id) => order.indexOf(id) >= order.indexOf(from);
  // P17's own record, so a stop after the change was started always ends
  // with a recovery report (read only; nothing is undone automatically).
  const p17 = { started: false, done: false, data: null };
  const p19 = { started: false, done: false, data: null };
  const p21 = { started: false, done: false, data: null };
  try {
    // P0 always: read-only only.
    say(`\n${PHASES[0].id}: ${PHASES[0].title}`);
    const pre = run.readOnly('P0_preflight', sql('preflight.sql'));
    // A failed first connection ends the run here, before any second attempt.
    const noConnection = firstConnectionProblem(pre);
    if (noConnection) stopIf('P0', [noConnection], { preflight: pre.values, preflightErrors: pre.errors });
    const st0 = state('P0_state');
    stateBefore = st0.values;
    exports.E0 = run.exportE('E0');
    const p0 = [];
    if (pre.values.identity.current_user !== 'postgres') p0.push(`connected as ${pre.values.identity.current_user}, not postgres`);
    if (!exports.E0.schema) p0.push(`the schema export failed: ${exports.E0.schemaError}`);
    // Every later "nothing changed" judgement compares with this snapshot:
    // a failed read (e.g. the address could not be looked up) stops here.
    // (Not every error line: a rehearsal container has no auth.sessions.)
    if (st0.status !== 0 || Object.keys(st0.values).length === 0) p0.push('the state snapshot could not be read (connection or name lookup failed); nothing was changed');
    // The backup copy, if asked for, must exist before any change: a failed
    // backup stops here (only when nothing else has failed already).
    let backup = { requested: wantBackup === true };
    if (wantBackup && p0.length === 0) {
      say('  backup: copying the project tables…');
      backup = { requested: true, ...run.backup('P0_backup') };
      say(`  backup: ${backup.ok ? `saved (${backup.tables.length} tables, ${Math.ceil(backup.bytes / 1024)} KB)` : `FAILED: ${backup.error}`}`);
      if (!backup.ok) p0.push(`the backup copy failed: ${backup.error}`);
    }
    stopIf('P0', p0, { preflight: pre.values, state: st0.values, backup });
    const local0 = { expectedSchema: LOCAL_EXPECTED.before, matches: exports.E0.schema === LOCAL_EXPECTED.before,
      equalsLocalState: Object.entries(LOCAL_EXPECTED).find(([, hash]) => hash === exports.E0.schema)?.[0] ?? null };
    say(`  schema export ${local0.equalsLocalState ? `EQUALS the locally tested state "${local0.equalsLocalState}"` : 'equals none of the locally tested states'}`);
    phaseResult('P0', { ok: true, preflight: pre.values, preflightErrors: pre.errors, state: st0.values, stateErrors: st0.errors, export: exports.E0, localComparison: local0, backup });
    say('  P0 done (read-only).');

    for (const ph of PHASES.slice(1)) {
      if (!runs(ph.id)) continue;
      await waitFor(ph.id);
      say(`\n${ph.id}: ${ph.title}`);
      const data = { ok: true, steps: {} };
      if (ph.id === 'P1') {
        data.steps.dry = change('P1', 'migration_a', 'dry');
        stopIf('P1', data.steps.dry.problems, data);
        data.state = state('P1_state').values;
        data.export = exports.E0b = run.exportE('E0_after_migration_a_dry_run');
        stopIf('P1', sameAs(exports.E0b, exports.E0) ? [] : ['the export after the dry run differs from E0'], data);
      } else if (ph.id === 'P2') {
        data.steps.apply = change('P2', 'migration_a', 'apply');
        if (data.steps.apply.problems.length === 0) verify('P2', 1, data); else data.state = state('P2_state').values;
        data.export = exports.E1 = run.exportE('E1_after_migration_a');
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterMigrationA, matches: exports.E1.schema === LOCAL_EXPECTED.afterMigrationA };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (Migration A)`);
        stopIf('P2', [...data.steps.apply.problems, ...(data.verifyProblems ?? [])], data);
      } else if (ph.id === 'P3') {
        data.steps.dry = change('P3', 'fix', 'dry');
        stopIf('P3', data.steps.dry.problems, data);
        data.state = state('P3_state').values;
        data.export = exports.E1b = run.exportE('E1_after_fix_dry_run');
        if (exports.E1) stopIf('P3', sameAs(exports.E1b, exports.E1) ? [] : ['the export after the dry run differs from E1'], data);
      } else if (ph.id === 'P4') {
        data.steps.apply = change('P4', 'fix', 'apply');
        if (data.steps.apply.problems.length === 0) verify('P4', 2, data); else data.state = state('P4_state').values;
        data.export = exports.E2 = run.exportE('E2_after_fix');
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterFix, matches: exports.E2.schema === LOCAL_EXPECTED.afterFix };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (Migration A + fix)`);
        stopIf('P4', [...data.steps.apply.problems, ...(data.verifyProblems ?? [])], data);
      } else if (ph.id === 'P5') {
        data.steps.mg1 = change('P5', 'w1', 'mg1');
        stopIf('P5', data.steps.mg1.problems, data);
        data.steps.dry = change('P5', 'w1', 'dry');
        stopIf('P5', data.steps.dry.problems, data);
        data.state = state('P5_state').values;
        data.export = exports.E2b = run.exportE('E2_after_w1_dry_runs');
        if (exports.E2) stopIf('P5', sameAs(exports.E2b, exports.E2) ? [] : ['the export after the W1 dry runs differs from E2'], data);
      } else if (ph.id === 'P6') {
        data.steps.apply = change('P6', 'w1', 'apply');
        const after = run.readOnly('P6_after_w1', sql('after_w1.sql'));
        data.afterW1 = after.values;
        data.afterW1Errors = after.errors;
        data.state = state('P6_state').values;
        data.export = exports.E3 = run.exportE('E3_after_w1');
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterW1, matches: exports.E3.schema === LOCAL_EXPECTED.afterW1 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (Migration A + fix + W1)`);
        stopIf('P6', data.steps.apply.problems, data);
      } else if (ph.id === 'P7') {
        stopIf('P7', verify('P7', 3, data), data);
      } else if (ph.id === 'P8') {
        // The export to compare with: the one after W1 from this run, or,
        // when the run starts here, the one P0 has just taken.
        const base = exports.E3 ?? (from === 'P8' ? exports.E0 : null);
        data.steps.dry = change('P8', 'w2', 'dry');
        stopIf('P8', data.steps.dry.problems, data);
        data.state = state('P8_state').values;
        data.export = exports.E3b = run.exportE('E3_after_w2_dry_run');
        if (base) stopIf('P8', sameAs(exports.E3b, base) ? [] : ['the export after the W2 dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P9') {
        const snapshot = (label) => ({ w1: run.readOnly(`P9_${label}_w1`, sql('after_w1.sql')).values, w2: run.readOnly(`P9_${label}_w2`, sql('after_w2.sql')).values });
        data.before = snapshot('before');
        data.steps.apply = change('P9', 'w2', 'apply');
        data.after = snapshot('after');
        if (data.steps.apply.problems.length === 0) {
          data.w2Problems = judgeW2(data.before, data.after);
          say(`  W2 seen from outside: ${data.w2Problems.length ? `PROBLEM: ${data.w2Problems.join('; ')}` : 'as expected'}`);
          verify('P9', 4, data);
        } else data.state = state('P9_state').values;
        data.export = exports.E4 = run.exportE('E4_after_w2');
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterW2, matches: exports.E4.schema === LOCAL_EXPECTED.afterW2 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (Migration A + fix + W1 + W2)`);
        stopIf('P9', [...data.steps.apply.problems, ...(data.w2Problems ?? []), ...(data.verifyProblems ?? [])], data);
        exportLabels.beforeProjects = 'E4_after_w2';
      } else if (ph.id === 'P10') {
        // The export to compare with: the one after W2 from this run, or,
        // when the run starts here, the one P0 has just taken.
        const base = exports.E4 ?? (from === 'P10' ? exports.E0 : null);
        const ready = run.readOnly('P10_projects_snapshot', sql('projects_snapshot.sql'));
        data.projects = ready.values;
        data.readinessProblems = projectsReadiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (nothing of Projects there yet)'}`);
        stopIf('P10', data.readinessProblems, data);
        data.steps.dry = change('P10', 'projects', 'dry');
        stopIf('P10', data.steps.dry.problems, data);
        data.state = state('P10_state').values;
        data.export = exports.E4b = run.exportE('E4_after_projects_dry_run');
        if (base) stopIf('P10', sameAs(exports.E4b, base) ? [] : ['the export after the Projects dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P11') {
        const snapshot = (label) => ({ w1: run.readOnly(`P11_${label}_w1`, sql('after_w1.sql')).values, w2: run.readOnly(`P11_${label}_w2`, sql('after_w2.sql')).values,
          projects: run.readOnly(`P11_${label}_projects`, sql('projects_snapshot.sql')).values });
        data.before = snapshot('before');
        data.steps.apply = change('P11', 'projects', 'apply');
        data.after = snapshot('after');
        if (data.steps.apply.problems.length === 0) {
          data.projectsProblems = judgeProjects(data.before, data.after);
          say(`  Projects seen from outside: ${data.projectsProblems.length ? `PROBLEM: ${data.projectsProblems.join('; ')}` : 'as expected'}`);
          // The existing checks (inquiries, staff, website), unchanged.
          verify('P11', 4, data);
          say('  Projects checks: running…');
          const v = run.readOnly('P11_verify_projects', sql('verify_projects.sql'));
          data.verifyProjects = v.values;
          data.verifyProjectsErrors = v.errors;
          data.afterChecks = run.readOnly('P11_after_checks_projects', sql('projects_snapshot.sql')).values;
          data.projectsVerifyProblems = judgeProjectsVerify(v, data.afterChecks?.p_rows);
          say(`  Projects checks: ${data.projectsVerifyProblems.length ? `PROBLEM: ${data.projectsVerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P11_state').values;
        data.export = exports.E5 = run.exportE('E5_after_projects');
        // Line by line: the export after is the export before plus new lines.
        const beforeText = run.savedSchema(exportLabels.beforeProjects ?? (from === 'P10' || from === 'P11' ? 'E0' : ''));
        const afterText = run.savedSchema('E5_after_projects');
        data.schemaOnlyGained = beforeText && afterText ? beforeText !== afterText && onlyAdditions(beforeText, afterText) : null;
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaOnlyGained === true ? 'only new lines were added; no existing line changed' : data.schemaOnlyGained === false ? 'PROBLEM: an existing line changed or was removed' : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterProjects, matches: exports.E5.schema === LOCAL_EXPECTED.afterProjects };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + W2 + Projects)`);
        stopIf('P11', [...data.steps.apply.problems, ...(data.projectsProblems ?? []), ...(data.verifyProblems ?? []), ...(data.projectsVerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && data.schemaOnlyGained !== true ? ['the schema export after Projects is not the export before it plus new lines'] : [])], data);
        exportLabels.beforeProjectWebsite = 'E5_after_projects';
      } else if (ph.id === 'P12') {
        // The export to compare with: the one after Projects from this run,
        // or, when the run starts here, the one P0 has just taken.
        const base = exports.E5 ?? (from === 'P12' ? exports.E0 : null);
        const ready = run.readOnly('P12_portfolio_snapshot', sql('portfolio_snapshot.sql'));
        data.portfolio = ready.values;
        data.readinessProblems = portfolioReadiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (Projects is there, nothing of its website side yet)'}`);
        stopIf('P12', data.readinessProblems, data);
        data.steps.dry = change('P12', 'projectWebsite', 'dry');
        stopIf('P12', data.steps.dry.problems, data);
        data.state = state('P12_state').values;
        data.export = exports.E5b = run.exportE('E5_after_project_website_dry_run');
        if (base) stopIf('P12', sameAs(exports.E5b, base) ? [] : ['the export after the dry run of the project website side differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P13') {
        const snapshot = (label) => ({ w1: run.readOnly(`P13_${label}_w1`, sql('after_w1.sql')).values, w2: run.readOnly(`P13_${label}_w2`, sql('after_w2.sql')).values,
          projects: run.readOnly(`P13_${label}_projects`, sql('projects_snapshot.sql')).values, portfolio: run.readOnly(`P13_${label}_portfolio`, sql('portfolio_snapshot.sql')).values });
        data.before = snapshot('before');
        data.steps.apply = change('P13', 'projectWebsite', 'apply');
        data.after = snapshot('after');
        if (data.steps.apply.problems.length === 0) {
          data.portfolioProblems = judgePortfolio(data.before, data.after);
          say(`  project website side seen from outside: ${data.portfolioProblems.length ? `PROBLEM: ${data.portfolioProblems.join('; ')}` : 'as expected'}`);
          // The existing checks (inquiries, staff, website), unchanged.
          verify('P13', 4, data);
          say('  checks of the project website side: running…');
          const v = run.readOnly('P13_verify_portfolio', sql('verify_portfolio.sql'));
          data.verifyPortfolio = v.values;
          data.verifyPortfolioErrors = v.errors;
          data.afterChecks = run.readOnly('P13_after_checks_portfolio', sql('portfolio_snapshot.sql')).values;
          data.portfolioVerifyProblems = judgePortfolioVerify(v, data.afterChecks?.w_rows);
          // Evidence: the internal project tables hold as many rows as before the checks.
          data.projectRowsKept = isDeepStrictEqual(data.after?.portfolio?.w_project_rows, data.afterChecks?.w_project_rows);
          say(`  checks of the project website side: ${data.portfolioVerifyProblems.length ? `PROBLEM: ${data.portfolioVerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P13_state').values;
        data.export = exports.E6 = run.exportE('E6_after_project_website');
        // Line by line: the export after is the export before plus new lines.
        const beforeText = run.savedSchema(exportLabels.beforeProjectWebsite ?? (from === 'P12' || from === 'P13' ? 'E0' : ''));
        const afterText = run.savedSchema('E6_after_project_website');
        data.schemaOnlyGained = beforeText && afterText ? beforeText !== afterText && onlyAdditions(beforeText, afterText) : null;
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaOnlyGained === true ? 'only new lines were added; no existing line changed' : data.schemaOnlyGained === false ? 'PROBLEM: an existing line changed or was removed' : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterProjectWebsite, matches: exports.E6.schema === LOCAL_EXPECTED.afterProjectWebsite };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + Projects + project website side)`);
        stopIf('P13', [...data.steps.apply.problems, ...(data.portfolioProblems ?? []), ...(data.verifyProblems ?? []), ...(data.portfolioVerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && data.schemaOnlyGained !== true ? ['the schema export after the project website side is not the export before it plus new lines'] : [])], data);
        exportLabels.beforeW3 = 'E6_after_project_website';
      } else if (ph.id === 'P14') {
        // The export to compare with: the one after the project website
        // side from this run, or, when the run starts here, the one P0 has
        // just taken.
        const base = exports.E6 ?? (from === 'P14' ? exports.E0 : null);
        const ready = run.readOnly('P14_w3_snapshot', sql('w3_snapshot.sql'));
        data.w3 = ready.values;
        data.readinessProblems = w3Readiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (W2 is there exactly, nothing of W3 yet, no stored version uses a later field)'}`);
        stopIf('P14', data.readinessProblems, data);
        data.steps.dry = change('P14', 'w3', 'dry');
        stopIf('P14', data.steps.dry.problems, data);
        data.state = state('P14_state').values;
        data.w3After = run.readOnly('P14_w3_snapshot_after', sql('w3_snapshot.sql')).values;
        data.export = exports.E6b = run.exportE('E6_after_w3_dry_run');
        stopIf('P14', isDeepStrictEqual(data.w3After, data.w3) ? [] : ['the W3 snapshot after the dry run differs from the one before it'], data);
        if (base) stopIf('P14', sameAs(exports.E6b, base) ? [] : ['the export after the W3 dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P15') {
        const snapshot = (label) => ({ w1: run.readOnly(`P15_${label}_w1`, sql('after_w1.sql')).values, w2: run.readOnly(`P15_${label}_w2`, sql('after_w2.sql')).values,
          w3: run.readOnly(`P15_${label}_w3`, sql('w3_snapshot.sql')).values,
          projects: run.readOnly(`P15_${label}_projects`, sql('projects_snapshot.sql')).values, portfolio: run.readOnly(`P15_${label}_portfolio`, sql('portfolio_snapshot.sql')).values });
        data.before = snapshot('before');
        data.steps.apply = change('P15', 'w3', 'apply');
        data.after = snapshot('after');
        if (data.steps.apply.problems.length === 0) {
          data.w3Problems = judgeW3(data.before, data.after);
          say(`  W3 seen from outside: ${data.w3Problems.length ? `PROBLEM: ${data.w3Problems.join('; ')}` : 'as expected'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P15', 5, data);
          data.afterChecks = run.readOnly('P15_after_checks_w3', sql('w3_snapshot.sql')).values;
          data.rowsKept = isDeepStrictEqual(data.after?.w3?.w3_rows, data.afterChecks?.w3_rows);
        } else data.state = state('P15_state').values;
        data.export = exports.E7 = run.exportE('E7_after_w3');
        // Line by line: W3 replaces lines of the export (one rule, two
        // functions); how many it removes and adds is known from the rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeW3 ?? (from === 'P14' || from === 'P15' ? 'E0' : ''));
        const afterText = run.savedSchema('E7_after_w3');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...W3_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${W3_SCHEMA_DIFF.removed} and ${W3_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterW3, matches: exports.E7.schema === LOCAL_EXPECTED.afterW3 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + project website side + W3)`);
        stopIf('P15', [...data.steps.apply.problems, ...(data.w3Problems ?? []), ...(data.verifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after W3 does not differ from the export before it in the expected number of lines'] : [])], data);
        exportLabels.beforeCustomers = 'E7_after_w3';
      } else if (ph.id === 'P16') {
        // The export to compare with: the one after W3 from this run, or,
        // when the run starts here, the one P0 has just taken.
        const base = exports.E7 ?? (from === 'P16' ? exports.E0 : null);
        const ready = run.readOnly('P16_customers_snapshot', sql('customers_snapshot.sql'));
        const w3 = run.readOnly('P16_w3_snapshot', sql('w3_snapshot.sql'));
        data.customers = ready.values;
        data.customersErrors = ready.errors;
        data.readinessProblems = customersReadiness(ready.values, w3.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (every earlier stage is there, W3 exactly, nothing of Customers yet)'}`);
        stopIf('P16', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with Customers stops
        // here, before anything is changed, and not only after the COMMIT.
        verify('P16', 5, data);
        stopIf('P16', data.verifyProblems, data);
        data.steps.dry = change('P16', 'customers', 'dry');
        stopIf('P16', data.steps.dry.problems, data);
        data.state = state('P16_state').values;
        data.customersAfter = run.readOnly('P16_customers_snapshot_after', sql('customers_snapshot.sql')).values;
        data.export = exports.E7b = run.exportE('E7_after_customers_dry_run');
        // The dry run must leave everything as it was: structure, every
        // fingerprint and every stored row (per table, counts and hashes).
        data.dataChanges = customersDataChanges({ customers: data.customers }, { customers: data.customersAfter });
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P16', isDeepStrictEqual(data.customersAfter, data.customers) ? [] : ['the Customers snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P16', sameAs(exports.E7b, base) ? [] : ['the export after the Customers dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P17') {
        const snapshot = (label) => ({ w1: run.readOnly(`P17_${label}_w1`, sql('after_w1.sql')).values, w2: run.readOnly(`P17_${label}_w2`, sql('after_w2.sql')).values,
          w3: run.readOnly(`P17_${label}_w3`, sql('w3_snapshot.sql')).values,
          projects: run.readOnly(`P17_${label}_projects`, sql('projects_snapshot.sql')).values, portfolio: run.readOnly(`P17_${label}_portfolio`, sql('portfolio_snapshot.sql')).values,
          customers: run.readOnly(`P17_${label}_customers`, sql('customers_snapshot.sql')).values });
        data.before = snapshot('before');
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = customersReadiness(data.before.customers, data.before.w3);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P17', data.readinessProblems, data);
        // From here on, any stop or failure ends with a recovery report.
        p17.started = true;
        p17.data = data;
        data.steps.apply = change('P17', 'customers', 'apply');
        data.after = snapshot('after');
        data.committed = customersCommitted(data.after.customers, data.steps.apply);
        say(`  committed: ${data.committed}${data.steps.apply.problems.some((p) => p.includes(CUSTOMER_GATE_ERROR)) ? ' (the check inside the transaction refused it)' : ''}`);
        if (data.steps.apply.problems.length === 0) {
          data.customersProblems = judgeCustomers(data.before, data.after);
          say(`  Customers seen from outside: ${data.customersProblems.length ? `PROBLEM: ${data.customersProblems.join('; ')}` : 'as expected'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every existing table, per table, before and after.
          data.dataChanges = customersDataChanges(data.before, data.after);
          say(`  stored rows of the existing tables: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P17', 5, data);
          say('  Customers checks: running…');
          const v = run.readOnly('P17_verify_customers', sql('verify_customers.sql'));
          data.verifyCustomers = v.values;
          data.verifyCustomersErrors = v.errors;
          data.afterChecks = run.readOnly('P17_after_checks_customers', sql('customers_snapshot.sql')).values;
          data.customersVerifyProblems = judgeCustomersVerify(v, data.afterChecks?.c_rows);
          data.rowsKeptAfterChecks = isDeepStrictEqual(data.after?.customers?.c_data, data.afterChecks?.c_data);
          say(`  Customers checks: ${data.customersVerifyProblems.length ? `PROBLEM: ${data.customersVerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P17_state').values;
        data.export = exports.E8 = run.exportE('E8_after_customers');
        // Line by line: the export after is the export before plus new lines.
        const beforeText = run.savedSchema(exportLabels.beforeCustomers ?? (from === 'P16' || from === 'P17' ? 'E0' : ''));
        const afterText = run.savedSchema('E8_after_customers');
        data.schemaOnlyGained = beforeText && afterText ? beforeText !== afterText && onlyAdditions(beforeText, afterText) : null;
        if (beforeText && afterText) data.schemaDiff = lineDiff(beforeText, afterText);
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaOnlyGained === true ? `only new lines were added (${data.schemaDiff.added}); no existing line changed` : data.schemaOnlyGained === false ? 'PROBLEM: an existing line changed or was removed' : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterCustomers, matches: exports.E8.schema === LOCAL_EXPECTED.afterCustomers };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + W3 + Customers)`);
        stopIf('P17', [...data.steps.apply.problems, ...(data.customersProblems ?? []), ...(data.verifyProblems ?? []), ...(data.customersVerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && data.schemaOnlyGained !== true ? ['the schema export after Customers is not the export before it plus new lines'] : [])], data);
        p17.done = true;
        exportLabels.beforeActivity = 'E8_after_customers';
      } else if (ph.id === 'P18') {
        // The export to compare with: the one after Customers from this
        // run, or, when the run starts here, the one P0 has just taken.
        const base = exports.E8 ?? (from === 'P18' ? exports.E0 : null);
        const ready = run.readOnly('P18_activity_snapshot', sql('activity_snapshot.sql'));
        const cust = run.readOnly('P18_customers_snapshot', sql('customers_snapshot.sql'));
        const w3 = run.readOnly('P18_w3_snapshot', sql('w3_snapshot.sql'));
        data.activity = ready.values;
        data.activityErrors = ready.errors;
        data.readinessProblems = activityReadiness(ready.values, cust.values, w3.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (every earlier stage is there, W3 and Customers exactly, nothing of A1 yet)'}`);
        stopIf('P18', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with A1 stops here,
        // before anything is changed, and not only after the COMMIT.
        verify('P18', 5, data);
        stopIf('P18', data.verifyProblems, data);
        data.steps.dry = change('P18', 'activity', 'dry');
        stopIf('P18', data.steps.dry.problems, data);
        data.state = state('P18_state').values;
        data.activityAfter = run.readOnly('P18_activity_snapshot_after', sql('activity_snapshot.sql')).values;
        data.export = exports.E8b = run.exportE('E8_after_activity_dry_run');
        // The dry run must leave everything as it was: structure, every
        // fingerprint and every stored row (per table, counts and hashes).
        data.dataChanges = activityDataChanges({ activity: data.activity }, { activity: data.activityAfter });
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P18', isDeepStrictEqual(data.activityAfter, data.activity) ? [] : ['the activity snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P18', sameAs(exports.E8b, base) ? [] : ['the export after the A1 dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P19') {
        const snapshot = (label) => ({ w1: run.readOnly(`P19_${label}_w1`, sql('after_w1.sql')).values, w2: run.readOnly(`P19_${label}_w2`, sql('after_w2.sql')).values,
          w3: run.readOnly(`P19_${label}_w3`, sql('w3_snapshot.sql')).values, customers: run.readOnly(`P19_${label}_customers`, sql('customers_snapshot.sql')).values,
          activity: run.readOnly(`P19_${label}_activity`, sql('activity_snapshot.sql')).values });
        data.before = snapshot('before');
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = activityReadiness(data.before.activity, data.before.customers, data.before.w3);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P19', data.readinessProblems, data);
        // From here on, any stop or failure ends with a recovery report.
        p19.started = true;
        p19.data = data;
        data.steps.apply = change('P19', 'activity', 'apply');
        data.after = snapshot('after');
        data.committed = activityCommitted(data.after.activity, data.steps.apply);
        say(`  committed: ${data.committed}${data.steps.apply.problems.some((p) => p.includes(ACTIVITY_GATE_ERROR)) ? ' (the check inside the transaction refused it)' : ''}`);
        if (data.steps.apply.problems.length === 0) {
          data.activityProblems = judgeActivity(data.before, data.after);
          say(`  A1 seen from outside: ${data.activityProblems.length ? `PROBLEM: ${data.activityProblems.join('; ')}` : 'as expected'}`);
          say(`  activity records right after the COMMIT: ${data.after.activity?.a_rows?.activity_log ?? 'unreadable'} (evidence: recording has started)`);
          // Evidence (people may be working while this runs): the stored
          // rows of every existing table, per table, before and after.
          data.dataChanges = activityDataChanges(data.before, data.after);
          say(`  stored rows of the existing tables: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P19', 5, data);
          say('  A1 checks: running…');
          const rowsBefore = run.readOnly('P19_before_checks_activity', sql('activity_snapshot.sql')).values?.a_rows?.activity_log;
          const v = run.readOnly('P19_verify_activity', sql('verify_activity.sql'));
          data.verifyActivity = v.values;
          data.verifyActivityErrors = v.errors;
          data.afterChecks = run.readOnly('P19_after_checks_activity', sql('activity_snapshot.sql')).values;
          data.activityVerifyProblems = judgeActivityVerify(v, rowsBefore, data.afterChecks?.a_rows?.activity_log);
          say(`  A1 checks: ${data.activityVerifyProblems.length ? `PROBLEM: ${data.activityVerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P19_state').values;
        data.export = exports.E9 = run.exportE('E9_after_activity');
        // Line by line: the export after is the export before plus new lines.
        const beforeText = run.savedSchema(exportLabels.beforeActivity ?? (from === 'P18' || from === 'P19' ? 'E0' : ''));
        const afterText = run.savedSchema('E9_after_activity');
        data.schemaOnlyGained = beforeText && afterText ? beforeText !== afterText && onlyAdditions(beforeText, afterText) : null;
        if (beforeText && afterText) data.schemaDiff = lineDiff(beforeText, afterText);
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaOnlyGained === true ? `only new lines were added (${data.schemaDiff.added}); no existing line changed` : data.schemaOnlyGained === false ? 'PROBLEM: an existing line changed or was removed' : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterActivity, matches: exports.E9.schema === LOCAL_EXPECTED.afterActivity };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + Customers + A1)`);
        stopIf('P19', [...data.steps.apply.problems, ...(data.activityProblems ?? []), ...(data.verifyProblems ?? []), ...(data.activityVerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && data.schemaOnlyGained !== true ? ['the schema export after A1 is not the export before it plus new lines'] : [])], data);
        p19.done = true;
        exportLabels.beforeM2 = 'E9_after_activity';
      } else if (ph.id === 'P20') {
        // The export to compare with: the one after A1 from this run, or,
        // when the run starts here, the one P0 has just taken.
        const base = exports.E9 ?? (from === 'P20' ? exports.E0 : null);
        const ready = run.readOnly('P20_m2_snapshot', sql('m2_snapshot.sql'));
        const act = run.readOnly('P20_activity_snapshot', sql('activity_snapshot.sql'));
        const cust = run.readOnly('P20_customers_snapshot', sql('customers_snapshot.sql'));
        const w3 = run.readOnly('P20_w3_snapshot', sql('w3_snapshot.sql'));
        data.m2 = ready.values;
        data.m2Errors = ready.errors;
        data.readinessProblems = m2Readiness(ready.values, act.values, cust.values, w3.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (every earlier stage is there, W3, Customers and A1 exactly, nothing of M2 yet)'}`);
        stopIf('P20', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with M2 stops here,
        // before anything is changed, and not only after the COMMIT.
        verify('P20', 5, data);
        stopIf('P20', data.verifyProblems, data);
        data.steps.dry = change('P20', 'm2', 'dry');
        stopIf('P20', data.steps.dry.problems, data);
        data.state = state('P20_state').values;
        data.m2After = run.readOnly('P20_m2_snapshot_after', sql('m2_snapshot.sql')).values;
        data.export = exports.E9b = run.exportE('E9_after_m2_dry_run');
        // The dry run must leave everything as it was: structure, every
        // fingerprint and every stored row (per table, counts and hashes).
        data.dataChanges = m2DataChanges({ m2: data.m2 }, { m2: data.m2After });
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P20', isDeepStrictEqual(data.m2After, data.m2) ? [] : ['the M2 snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P20', sameAs(exports.E9b, base) ? [] : ['the export after the M2 dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P21') {
        const snapshot = (label) => ({ w1: run.readOnly(`P21_${label}_w1`, sql('after_w1.sql')).values, w2: run.readOnly(`P21_${label}_w2`, sql('after_w2.sql')).values,
          w3: run.readOnly(`P21_${label}_w3`, sql('w3_snapshot.sql')).values, customers: run.readOnly(`P21_${label}_customers`, sql('customers_snapshot.sql')).values,
          activity: run.readOnly(`P21_${label}_activity`, sql('activity_snapshot.sql')).values, m2: run.readOnly(`P21_${label}_m2`, sql('m2_snapshot.sql')).values });
        data.before = snapshot('before');
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = m2Readiness(data.before.m2, data.before.activity, data.before.customers, data.before.w3);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P21', data.readinessProblems, data);
        // From here on, any stop or failure ends with a recovery report.
        p21.started = true;
        p21.data = data;
        data.steps.apply = change('P21', 'm2', 'apply');
        data.after = snapshot('after');
        data.committed = m2Committed(data.after.m2, data.steps.apply);
        say(`  committed: ${data.committed}${data.steps.apply.problems.some((p) => p.includes(M2_GATE_ERROR)) ? ' (the check inside the transaction refused it)' : ''}`);
        if (data.steps.apply.problems.length === 0) {
          data.m2Problems = judgeM2(data.before, data.after);
          say(`  M2 seen from outside: ${data.m2Problems.length ? `PROBLEM: ${data.m2Problems.join('; ')}` : 'as expected'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every existing table, per table, before and after.
          data.dataChanges = m2DataChanges(data.before, data.after);
          say(`  stored rows of the existing tables: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P21', 5, data);
          say('  M2 checks: running…');
          const rowsBefore = run.readOnly('P21_before_checks_m2', sql('m2_snapshot.sql')).values?.m_rows;
          const v = run.readOnly('P21_verify_m2', sql('verify_m2.sql'));
          data.verifyM2 = v.values;
          data.verifyM2Errors = v.errors;
          data.afterChecks = run.readOnly('P21_after_checks_m2', sql('m2_snapshot.sql')).values;
          data.m2VerifyProblems = judgeM2Verify(v, rowsBefore, data.afterChecks?.m_rows);
          say(`  M2 checks: ${data.m2VerifyProblems.length ? `PROBLEM: ${data.m2VerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P21_state').values;
        data.export = exports.E10 = run.exportE('E10_after_m2');
        // Line by line: exactly the designed lines rewritten, the rest added.
        const beforeText = run.savedSchema(exportLabels.beforeM2 ?? (from === 'P20' || from === 'P21' ? 'E0' : ''));
        const afterText = run.savedSchema('E10_after_m2');
        if (beforeText && afterText) data.schemaDiff = lineDiff(beforeText, afterText);
        data.schemaDiffProblems = m2SchemaDiffProblems(beforeText, afterText);
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiffProblems.length ? `PROBLEM: ${data.schemaDiffProblems.join('; ')}` : `${data.schemaDiff.removed} line(s) rewritten as designed, ${data.schemaDiff.added} added, as in the rehearsal`}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterM2, matches: exports.E10.schema === LOCAL_EXPECTED.afterM2 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + A1 + M2)`);
        stopIf('P21', [...data.steps.apply.problems, ...(data.m2Problems ?? []), ...(data.verifyProblems ?? []), ...(data.m2VerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 ? data.schemaDiffProblems : [])], data);
        p21.done = true;
        exportLabels.beforeJourney = 'E10_after_m2';
      } else if (ph.id === 'P22') {
        // The export to compare with: the one after M2 from this run, or,
        // when the run starts here, the one P0 has just taken.
        const base = exports.E10 ?? (from === 'P22' ? exports.E0 : null);
        const ready = run.readOnly('P22_journey_snapshot', sql('journey_snapshot.sql'));
        data.journey = ready.values;
        data.journeyErrors = ready.errors;
        data.readinessProblems = journeyReadiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (the draft check has exactly its P2 text and settings; no stored draft or published copy has a journey; each has the seven fields)'}`);
        stopIf('P22', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with this change
        // stops here, before anything is tried.
        verify('P22', 5, data);
        stopIf('P22', data.verifyProblems, data);
        data.steps.dry = change('P22', 'journey', 'dry');
        stopIf('P22', data.steps.dry.problems, data);
        data.state = state('P22_state').values;
        data.journeyAfter = run.readOnly('P22_journey_snapshot_after', sql('journey_snapshot.sql')).values;
        data.export = exports.E10b = run.exportE('E10_after_journey_dry_run');
        // The dry run must leave everything as it was: the function text,
        // every fingerprint and every stored row (per table).
        data.dataChanges = journeyDataChanges(data.journey, data.journeyAfter);
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P22', isDeepStrictEqual(data.journeyAfter, data.journey) ? [] : ['the Build Journey snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P22', sameAs(exports.E10b, base) ? [] : ['the export after the Build Journey dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P23') {
        data.before = run.readOnly('P23_before_journey', sql('journey_snapshot.sql')).values;
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = journeyReadiness(data.before);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P23', data.readinessProblems, data);
        data.steps.apply = change('P23', 'journey', 'apply');
        data.after = run.readOnly('P23_after_journey', sql('journey_snapshot.sql')).values;
        data.committed = journeyCommitted(data.after);
        say(`  committed: ${data.committed}`);
        if (data.steps.apply.problems.length === 0) {
          data.journeyProblems = judgeJourney(data.before, data.after);
          say(`  Build Journey seen from outside: ${data.journeyProblems.length ? `PROBLEM: ${data.journeyProblems.join('; ')}` : 'as expected (only the text of the one function differs)'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every table, per table, before and after.
          data.dataChanges = journeyDataChanges(data.before, data.after);
          say(`  stored rows: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P23', 5, data);
          say('  Build Journey checks: running…');
          const v = run.readOnly('P23_verify_journey', sql('verify_journey.sql'));
          data.verifyJourney = v.values;
          data.verifyJourneyErrors = v.errors;
          data.afterChecks = run.readOnly('P23_after_checks_journey', sql('journey_snapshot.sql')).values;
          data.journeyVerifyProblems = judgeJourneyVerify(v, data.after?.j_data, data.afterChecks?.j_data);
          say(`  Build Journey checks: ${data.journeyVerifyProblems.length ? `PROBLEM: ${data.journeyVerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P23_state').values;
        data.export = exports.E11 = run.exportE('E11_after_journey');
        // Line by line: the change rewrites lines of one function; how many
        // it removes and adds is known from the rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeJourney ?? (from === 'P22' || from === 'P23' ? 'E0' : ''));
        const afterText = run.savedSchema('E11_after_journey');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...JOURNEY_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${JOURNEY_SCHEMA_DIFF.removed} and ${JOURNEY_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterJourney, matches: exports.E11.schema === LOCAL_EXPECTED.afterJourney };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + M2 + Build Journey)`);
        stopIf('P23', [...data.steps.apply.problems, ...(data.journeyProblems ?? []), ...(data.verifyProblems ?? []), ...(data.journeyVerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after the Build Journey change does not differ from the export before it in the expected number of lines'] : [])], data);
        exportLabels.beforeJourneyNotes = 'E11_after_journey';
      } else if (ph.id === 'P24') {
        // The export to compare with: the one after the Build Journey from
        // this run, or, when the run starts here, the one P0 has just taken.
        const base = exports.E11 ?? (from === 'P24' ? exports.E0 : null);
        const ready = run.readOnly('P24_journey_notes_snapshot', sql('journey_notes_snapshot.sql'));
        data.journeyNotes = ready.values;
        data.journeyNotesErrors = ready.errors;
        data.readinessProblems = journeyNotesReadiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (the draft check has exactly its P3 text and settings; no stored draft or published copy has a journey; each has the seven fields)'}`);
        stopIf('P24', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with this change
        // stops here, before anything is tried.
        verify('P24', 5, data);
        stopIf('P24', data.verifyProblems, data);
        data.steps.dry = change('P24', 'journeyNotes', 'dry');
        stopIf('P24', data.steps.dry.problems, data);
        data.state = state('P24_state').values;
        data.journeyNotesAfter = run.readOnly('P24_journey_notes_snapshot_after', sql('journey_notes_snapshot.sql')).values;
        data.export = exports.E11b = run.exportE('E11_after_journey_notes_dry_run');
        // The dry run must leave everything as it was: the function text,
        // every fingerprint and every stored row (per table).
        data.dataChanges = journeyDataChanges(data.journeyNotes, data.journeyNotesAfter);
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P24', isDeepStrictEqual(data.journeyNotesAfter, data.journeyNotes) ? [] : ['the Build Journey snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P24', sameAs(exports.E11b, base) ? [] : ['the export after the dry run of the Build Journey switch and descriptions differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P25') {
        data.before = run.readOnly('P25_before_journey_notes', sql('journey_notes_snapshot.sql')).values;
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = journeyNotesReadiness(data.before);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P25', data.readinessProblems, data);
        data.steps.apply = change('P25', 'journeyNotes', 'apply');
        data.after = run.readOnly('P25_after_journey_notes', sql('journey_notes_snapshot.sql')).values;
        data.committed = journeyNotesCommitted(data.after);
        say(`  committed: ${data.committed}`);
        if (data.steps.apply.problems.length === 0) {
          data.journeyNotesProblems = judgeJourneyNotes(data.before, data.after);
          say(`  the change seen from outside: ${data.journeyNotesProblems.length ? `PROBLEM: ${data.journeyNotesProblems.join('; ')}` : 'as expected (only the text of the one function differs)'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every table, per table, before and after.
          data.dataChanges = journeyDataChanges(data.before, data.after);
          say(`  stored rows: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P25', 5, data);
          say('  Build Journey checks (switch and descriptions): running…');
          const v = run.readOnly('P25_verify_journey_notes', sql('verify_journey_notes.sql'));
          data.verifyJourneyNotes = v.values;
          data.verifyJourneyNotesErrors = v.errors;
          data.afterChecks = run.readOnly('P25_after_checks_journey_notes', sql('journey_notes_snapshot.sql')).values;
          data.journeyNotesVerifyProblems = judgeJourneyNotesVerify(v, data.after?.j_data, data.afterChecks?.j_data);
          say(`  Build Journey checks (switch and descriptions): ${data.journeyNotesVerifyProblems.length ? `PROBLEM: ${data.journeyNotesVerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P25_state').values;
        data.export = exports.E12 = run.exportE('E12_after_journey_notes');
        // Line by line: the change rewrites lines of one function; how many
        // it removes and adds is known from the rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeJourneyNotes ?? (from === 'P24' || from === 'P25' ? 'E0' : ''));
        const afterText = run.savedSchema('E12_after_journey_notes');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...JOURNEY_NOTES_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${JOURNEY_NOTES_SCHEMA_DIFF.removed} and ${JOURNEY_NOTES_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterJourneyNotes, matches: exports.E12.schema === LOCAL_EXPECTED.afterJourneyNotes };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + Build Journey + its switch and descriptions)`);
        stopIf('P25', [...data.steps.apply.problems, ...(data.journeyNotesProblems ?? []), ...(data.verifyProblems ?? []), ...(data.journeyNotesVerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after the change of the Build Journey switch and descriptions does not differ from the export before it in the expected number of lines'] : [])], data);
        exportLabels.beforeW4 = 'E12_after_journey_notes';
      } else if (ph.id === 'P26') {
        // The export to compare with: the one after the Build Journey switch
        // and descriptions from this run, or, when the run starts here, the
        // one P0 has just taken.
        const base = exports.E12 ?? (from === 'P26' ? exports.E0 : null);
        const ready = run.readOnly('P26_w4_snapshot', sql('w4_snapshot.sql'));
        data.w4 = ready.values;
        data.w4Errors = ready.errors;
        data.readinessProblems = w4Readiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (W3 is there exactly, nothing of W4 yet; no stored version uses a new field or is larger than the earlier limit; every stored version passes the rules)'}`);
        stopIf('P26', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with this change
        // stops here, before anything is tried.
        verify('P26', 5, data);
        stopIf('P26', data.verifyProblems, data);
        data.steps.dry = change('P26', 'w4', 'dry');
        stopIf('P26', data.steps.dry.problems, data);
        data.state = state('P26_state').values;
        data.w4After = run.readOnly('P26_w4_snapshot_after', sql('w4_snapshot.sql')).values;
        data.export = exports.E12b = run.exportE('E12_after_w4_dry_run');
        // The dry run must leave everything as it was: the rule, the text of
        // the two functions, every fingerprint and every stored row (per
        // table).
        data.dataChanges = w4DataChanges(data.w4, data.w4After);
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P26', isDeepStrictEqual(data.w4After, data.w4) ? [] : ['the W4 snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P26', sameAs(exports.E12b, base) ? [] : ['the export after the W4 dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P27') {
        data.before = run.readOnly('P27_before_w4', sql('w4_snapshot.sql')).values;
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = w4Readiness(data.before);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P27', data.readinessProblems, data);
        data.steps.apply = change('P27', 'w4', 'apply');
        data.after = run.readOnly('P27_after_w4', sql('w4_snapshot.sql')).values;
        data.committed = w4Committed(data.after);
        say(`  committed: ${data.committed}`);
        if (data.steps.apply.problems.length === 0) {
          data.w4Problems = judgeW4(data.before, data.after);
          say(`  W4 seen from outside: ${data.w4Problems.length ? `PROBLEM: ${data.w4Problems.join('; ')}` : 'as expected (the rule about field names lists the new names; only the text of the two functions differs; no stored website row changed)'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every table, per table, before and after.
          data.dataChanges = w4DataChanges(data.before, data.after);
          say(`  stored rows: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P27', 5, data);
          say('  W4 checks (the rules for the further pictures, read only): running…');
          const v = run.readOnly('P27_verify_w4', sql('verify_w4.sql'));
          data.verifyW4 = v.values;
          data.verifyW4Errors = v.errors;
          data.afterChecks = run.readOnly('P27_after_checks_w4', sql('w4_snapshot.sql')).values;
          data.w4VerifyProblems = judgeW4Verify(v, data.after?.w4_data, data.afterChecks?.w4_data);
          say(`  W4 checks: ${data.w4VerifyProblems.length ? `PROBLEM: ${data.w4VerifyProblems.join('; ')}` : 'as expected, nothing stored'}`);
        } else data.state = state('P27_state').values;
        data.export = exports.E13 = run.exportE('E13_after_w4');
        // Line by line: W4 replaces lines of the export (one rule, one line
        // in each of two functions); how many is known from the rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeW4 ?? (from === 'P26' || from === 'P27' ? 'E0' : ''));
        const afterText = run.savedSchema('E13_after_w4');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...W4_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${W4_SCHEMA_DIFF.removed} and ${W4_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterW4, matches: exports.E13.schema === LOCAL_EXPECTED.afterW4 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + Build Journey switch and descriptions + W4)`);
        stopIf('P27', [...data.steps.apply.problems, ...(data.w4Problems ?? []), ...(data.verifyProblems ?? []), ...(data.w4VerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after W4 does not differ from the export before it in the expected number of lines'] : [])], data);
        exportLabels.beforeW5 = 'E13_after_w4';
      } else if (ph.id === 'P28') {
        // The export to compare with: the one after W4 from this run, or,
        // when the run starts here, the one P0 has just taken.
        const base = exports.E13 ?? (from === 'P28' ? exports.E0 : null);
        const ready = run.readOnly('P28_w5_snapshot', sql('w5_snapshot.sql'));
        data.w5 = ready.values;
        data.w5Errors = ready.errors;
        data.readinessProblems = w5Readiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (W4 is there exactly, nothing of W5 yet; no stored version uses a new field; every stored version passes the rules)'}`);
        stopIf('P28', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with this change
        // stops here, before anything is tried.
        verify('P28', 5, data);
        stopIf('P28', data.verifyProblems, data);
        data.steps.dry = change('P28', 'w5', 'dry');
        stopIf('P28', data.steps.dry.problems, data);
        data.state = state('P28_state').values;
        data.w5After = run.readOnly('P28_w5_snapshot_after', sql('w5_snapshot.sql')).values;
        data.export = exports.E13b = run.exportE('E13_after_w5_dry_run');
        // The dry run must leave everything as it was: the rule, the text of
        // the two functions, every fingerprint and every stored row (per
        // table).
        data.dataChanges = w5DataChanges(data.w5, data.w5After);
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P28', isDeepStrictEqual(data.w5After, data.w5) ? [] : ['the W5 snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P28', sameAs(exports.E13b, base) ? [] : ['the export after the W5 dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P29') {
        data.before = run.readOnly('P29_before_w5', sql('w5_snapshot.sql')).values;
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = w5Readiness(data.before);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P29', data.readinessProblems, data);
        data.steps.apply = change('P29', 'w5', 'apply');
        data.after = run.readOnly('P29_after_w5', sql('w5_snapshot.sql')).values;
        data.committed = w5Committed(data.after);
        say(`  committed: ${data.committed}`);
        if (data.steps.apply.problems.length === 0) {
          data.w5Problems = judgeW5(data.before, data.after);
          say(`  W5 seen from outside: ${data.w5Problems.length ? `PROBLEM: ${data.w5Problems.join('; ')}` : 'as expected (the rule about field names lists the new names; only the text of the two functions differs; no stored website row changed)'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every table, per table, before and after.
          data.dataChanges = w5DataChanges(data.before, data.after);
          say(`  stored rows: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P29', 5, data);
          say('  W5 checks (the rules for the highlights, the Process video and the team pictures, read only): running…');
          const v = run.readOnly('P29_verify_w5', sql('verify_w5.sql'));
          data.verifyW5 = v.values;
          data.verifyW5Errors = v.errors;
          data.afterChecks = run.readOnly('P29_after_checks_w5', sql('w5_snapshot.sql')).values;
          data.w5VerifyProblems = judgeW5Verify(v, data.after?.w5_data, data.afterChecks?.w5_data);
          say(`  W5 checks: ${data.w5VerifyProblems.length ? `PROBLEM: ${data.w5VerifyProblems.join('; ')}` : 'as expected, nothing stored'}`);
        } else data.state = state('P29_state').values;
        data.export = exports.E14 = run.exportE('E14_after_w5');
        // Line by line: W5 replaces lines of the export (lines of one rule,
        // lines in each of two functions); how many is known from the
        // rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeW5 ?? (from === 'P28' || from === 'P29' ? 'E0' : ''));
        const afterText = run.savedSchema('E14_after_w5');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...W5_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${W5_SCHEMA_DIFF.removed} and ${W5_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterW5, matches: exports.E14.schema === LOCAL_EXPECTED.afterW5 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + W4 + W5)`);
        stopIf('P29', [...data.steps.apply.problems, ...(data.w5Problems ?? []), ...(data.verifyProblems ?? []), ...(data.w5VerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after W5 does not differ from the export before it in the expected number of lines'] : [])], data);
        exportLabels.beforeFilms = 'E14_after_w5';
      } else if (ph.id === 'P30') {
        // The export to compare with: the one after W5 from this run, or,
        // when the run starts here, the one P0 has just taken.
        const base = exports.E14 ?? (from === 'P30' ? exports.E0 : null);
        const ready = run.readOnly('P30_films_snapshot', sql('films_snapshot.sql'));
        data.films = ready.values;
        data.filmsErrors = ready.errors;
        data.readinessProblems = filmsReadiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (the draft check has exactly its P4 text and settings; no film table yet; no stored draft or published copy has a film)'}`);
        stopIf('P30', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with this change
        // stops here, before anything is tried.
        verify('P30', 5, data);
        stopIf('P30', data.verifyProblems, data);
        data.steps.dry = change('P30', 'films', 'dry');
        stopIf('P30', data.steps.dry.problems, data);
        data.state = state('P30_state').values;
        data.filmsAfter = run.readOnly('P30_films_snapshot_after', sql('films_snapshot.sql')).values;
        data.export = exports.E14b = run.exportE('E14_after_films_dry_run');
        // The dry run must leave everything as it was: the function text,
        // no film table, every fingerprint and every stored row (per table).
        data.dataChanges = filmsDataChanges(data.films, data.filmsAfter);
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P30', isDeepStrictEqual(data.filmsAfter, data.films) ? [] : ['the project film snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P30', sameAs(exports.E14b, base) ? [] : ['the export after the dry run of the project films differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P31') {
        data.before = run.readOnly('P31_before_films', sql('films_snapshot.sql')).values;
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = filmsReadiness(data.before);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P31', data.readinessProblems, data);
        data.steps.apply = change('P31', 'films', 'apply');
        data.after = run.readOnly('P31_after_films', sql('films_snapshot.sql')).values;
        data.committed = filmsCommitted(data.after);
        say(`  committed: ${data.committed}`);
        if (data.steps.apply.problems.length === 0) {
          data.filmsProblems = judgeFilms(data.before, data.after);
          say(`  the change seen from outside: ${data.filmsProblems.length ? `PROBLEM: ${data.filmsProblems.join('; ')}` : 'as expected (the text of the one function differs; the film table is new, empty and exactly as designed; nothing else changed)'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every table, per table, before and after.
          data.dataChanges = filmsDataChanges(data.before, data.after);
          say(`  stored rows: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P31', 5, data);
          say('  project film checks: running…');
          const v = run.readOnly('P31_verify_films', sql('verify_films.sql'));
          data.verifyFilms = v.values;
          data.verifyFilmsErrors = v.errors;
          data.afterChecks = run.readOnly('P31_after_checks_films', sql('films_snapshot.sql')).values;
          data.filmsVerifyProblems = judgeFilmsVerify(v, data.after?.f_data, data.afterChecks?.f_data);
          say(`  project film checks: ${data.filmsVerifyProblems.length ? `PROBLEM: ${data.filmsVerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P31_state').values;
        data.export = exports.E15 = run.exportE('E15_after_films');
        // Line by line: the change rewrites lines of one function and adds
        // the lines of the new table; how many is known from the rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeFilms ?? (from === 'P30' || from === 'P31' ? 'E0' : ''));
        const afterText = run.savedSchema('E15_after_films');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...FILMS_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${FILMS_SCHEMA_DIFF.removed} and ${FILMS_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterFilms, matches: exports.E15.schema === LOCAL_EXPECTED.afterFilms };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + W5 + project films)`);
        stopIf('P31', [...data.steps.apply.problems, ...(data.filmsProblems ?? []), ...(data.verifyProblems ?? []), ...(data.filmsVerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after the project films does not differ from the export before it in the expected number of lines'] : [])], data);
        exportLabels.beforeW6 = 'E15_after_films';
      } else if (ph.id === 'P32') {
        // The export to compare with: the one after the project films from
        // this run, or, when the run starts here, the one P0 has just taken.
        const base = exports.E15 ?? (from === 'P32' ? exports.E0 : null);
        const ready = run.readOnly('P32_w6_snapshot', sql('w6_snapshot.sql'));
        data.w6 = ready.values;
        data.w6Errors = ready.errors;
        data.readinessProblems = w6Readiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (W5 is there exactly, nothing of W6 yet; no stored version uses a new field, the more room or the larger limit; every stored version passes the rules)'}`);
        stopIf('P32', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with this change
        // stops here, before anything is tried.
        verify('P32', 5, data);
        stopIf('P32', data.verifyProblems, data);
        data.steps.dry = change('P32', 'w6', 'dry');
        stopIf('P32', data.steps.dry.problems, data);
        data.state = state('P32_state').values;
        data.w6After = run.readOnly('P32_w6_snapshot_after', sql('w6_snapshot.sql')).values;
        data.export = exports.E15b = run.exportE('E15_after_w6_dry_run');
        // The dry run must leave everything as it was: the rule, the two
        // functions, every fingerprint and every stored row (per table).
        data.dataChanges = w6DataChanges(data.w6, data.w6After);
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P32', isDeepStrictEqual(data.w6After, data.w6) ? [] : ['the W6 snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P32', sameAs(exports.E15b, base) ? [] : ['the export after the W6 dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P33') {
        data.before = run.readOnly('P33_before_w6', sql('w6_snapshot.sql')).values;
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = w6Readiness(data.before);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P33', data.readinessProblems, data);
        data.steps.apply = change('P33', 'w6', 'apply');
        data.after = run.readOnly('P33_after_w6', sql('w6_snapshot.sql')).values;
        data.committed = w6Committed(data.after);
        say(`  committed: ${data.committed}`);
        if (data.steps.apply.problems.length === 0) {
          data.w6Problems = judgeW6(data.before, data.after);
          say(`  W6 seen from outside: ${data.w6Problems.length ? `PROBLEM: ${data.w6Problems.join('; ')}` : 'as expected (the rule about field names lists the new names; only the text of the two functions differs; no stored website row changed)'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every table, per table, before and after.
          data.dataChanges = w6DataChanges(data.before, data.after);
          say(`  stored rows: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P33', 5, data);
          say('  W6 checks (the new rules, read only): running…');
          const v = run.readOnly('P33_verify_w6', sql('verify_w6.sql'));
          data.verifyW6 = v.values;
          data.verifyW6Errors = v.errors;
          data.afterChecks = run.readOnly('P33_after_checks_w6', sql('w6_snapshot.sql')).values;
          data.w6VerifyProblems = judgeW6Verify(v, data.after?.w6_data, data.afterChecks?.w6_data);
          say(`  W6 checks: ${data.w6VerifyProblems.length ? `PROBLEM: ${data.w6VerifyProblems.join('; ')}` : 'as expected, nothing stored'}`);
        } else data.state = state('P33_state').values;
        data.export = exports.E16 = run.exportE('E16_after_w6');
        // Line by line: W6 replaces lines of the export (lines of one rule,
        // one line of the content check, two lines of website_save_draft);
        // how many is known from the rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeW6 ?? (from === 'P32' || from === 'P33' ? 'E0' : ''));
        const afterText = run.savedSchema('E16_after_w6');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...W6_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${W6_SCHEMA_DIFF.removed} and ${W6_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterW6, matches: exports.E16.schema === LOCAL_EXPECTED.afterW6 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + project films + W6)`);
        stopIf('P33', [...data.steps.apply.problems, ...(data.w6Problems ?? []), ...(data.verifyProblems ?? []), ...(data.w6VerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after W6 does not differ from the export before it in the expected number of lines'] : [])], data);
        exportLabels.beforeOrder = 'E16_after_w6';
      } else if (ph.id === 'P34') {
        // The export to compare with: the one after W6 from this run, or,
        // when the run starts here, the one P0 has just taken.
        const base = exports.E16 ?? (from === 'P34' ? exports.E0 : null);
        const ready = run.readOnly('P34_order_snapshot', sql('order_snapshot.sql'));
        data.order = ready.values;
        data.orderErrors = ready.errors;
        data.readinessProblems = orderReadiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (no order table and no order function yet; every published project has an address the order can hold; the service role reads three columns of the published copies)'}`);
        stopIf('P34', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with this change
        // stops here, before anything is tried.
        verify('P34', 5, data);
        stopIf('P34', data.verifyProblems, data);
        data.steps.dry = change('P34', 'order', 'dry');
        stopIf('P34', data.steps.dry.problems, data);
        data.state = state('P34_state').values;
        data.orderAfter = run.readOnly('P34_order_snapshot_after', sql('order_snapshot.sql')).values;
        data.export = exports.E16b = run.exportE('E16_after_order_dry_run');
        // The dry run must leave everything as it was: no order table, no
        // order function, every fingerprint and every stored row (per table).
        data.dataChanges = orderDataChanges(data.order, data.orderAfter);
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P34', isDeepStrictEqual(data.orderAfter, data.order) ? [] : ['the project order snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P34', sameAs(exports.E16b, base) ? [] : ['the export after the dry run of the project order differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P35') {
        data.before = run.readOnly('P35_before_order', sql('order_snapshot.sql')).values;
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = orderReadiness(data.before);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P35', data.readinessProblems, data);
        data.steps.apply = change('P35', 'order', 'apply');
        data.after = run.readOnly('P35_after_order', sql('order_snapshot.sql')).values;
        data.committed = orderCommitted(data.after);
        say(`  committed: ${data.committed}`);
        if (data.steps.apply.problems.length === 0) {
          data.orderProblems = judgeOrder(data.before, data.after);
          say(`  the change seen from outside: ${data.orderProblems.length ? `PROBLEM: ${data.orderProblems.join('; ')}` : 'as expected (the order table and its function are new and exactly as designed; one row with an empty list; nothing else changed)'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every table, per table, before and after.
          data.dataChanges = orderDataChanges(data.before, data.after);
          say(`  stored rows: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P35', 5, data);
          say('  project order checks: running…');
          const v = run.readOnly('P35_verify_order', sql('verify_order.sql'));
          data.verifyOrder = v.values;
          data.verifyOrderErrors = v.errors;
          data.afterChecks = run.readOnly('P35_after_checks_order', sql('order_snapshot.sql')).values;
          data.orderVerifyProblems = judgeOrderVerify(v, data.after?.o_data, data.afterChecks?.o_data);
          say(`  project order checks: ${data.orderVerifyProblems.length ? `PROBLEM: ${data.orderVerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P35_state').values;
        data.export = exports.E17 = run.exportE('E17_after_order');
        // Line by line: the change only adds lines to the export (the new
        // function and the new table with its rules, policies and rights);
        // how many is known from the rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeOrder ?? (from === 'P34' || from === 'P35' ? 'E0' : ''));
        const afterText = run.savedSchema('E17_after_order');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...ORDER_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${ORDER_SCHEMA_DIFF.removed} and ${ORDER_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterOrder, matches: exports.E17.schema === LOCAL_EXPECTED.afterOrder };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + W6 + the project order)`);
        stopIf('P35', [...data.steps.apply.problems, ...(data.orderProblems ?? []), ...(data.verifyProblems ?? []), ...(data.orderVerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after the project order does not differ from the export before it in the expected number of lines'] : [])], data);
        exportLabels.beforeW7 = 'E17_after_order';
      } else if (ph.id === 'P36') {
        // The export to compare with: the one after the project order from
        // this run, or, when the run starts here, the one P0 has just taken.
        const base = exports.E17 ?? (from === 'P36' ? exports.E0 : null);
        const ready = run.readOnly('P36_w7_snapshot', sql('w7_snapshot.sql'));
        data.w7 = ready.values;
        data.w7Errors = ready.errors;
        data.readinessProblems = w7Readiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (W6 is there exactly, nothing of W7 yet; no stored version uses the new field; every stored version passes the rules)'}`);
        stopIf('P36', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with this change
        // stops here, before anything is tried.
        verify('P36', 5, data);
        stopIf('P36', data.verifyProblems, data);
        data.steps.dry = change('P36', 'w7', 'dry');
        stopIf('P36', data.steps.dry.problems, data);
        data.state = state('P36_state').values;
        data.w7After = run.readOnly('P36_w7_snapshot_after', sql('w7_snapshot.sql')).values;
        data.export = exports.E17b = run.exportE('E17_after_w7_dry_run');
        // The dry run must leave everything as it was: the rule, the two
        // functions, every fingerprint and every stored row (per table).
        data.dataChanges = w7DataChanges(data.w7, data.w7After);
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P36', isDeepStrictEqual(data.w7After, data.w7) ? [] : ['the W7 snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P36', sameAs(exports.E17b, base) ? [] : ['the export after the W7 dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P37') {
        data.before = run.readOnly('P37_before_w7', sql('w7_snapshot.sql')).values;
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = w7Readiness(data.before);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P37', data.readinessProblems, data);
        data.steps.apply = change('P37', 'w7', 'apply');
        data.after = run.readOnly('P37_after_w7', sql('w7_snapshot.sql')).values;
        data.committed = w7Committed(data.after);
        say(`  committed: ${data.committed}`);
        if (data.steps.apply.problems.length === 0) {
          data.w7Problems = judgeW7(data.before, data.after);
          say(`  W7 seen from outside: ${data.w7Problems.length ? `PROBLEM: ${data.w7Problems.join('; ')}` : 'as expected (the rule about field names lists the new name; only the text of the two functions differs; no stored website row changed)'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every table, per table, before and after.
          data.dataChanges = w7DataChanges(data.before, data.after);
          say(`  stored rows: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P37', 5, data);
          say('  W7 checks (the rules for the new field, read only): running…');
          const v = run.readOnly('P37_verify_w7', sql('verify_w7.sql'));
          data.verifyW7 = v.values;
          data.verifyW7Errors = v.errors;
          data.afterChecks = run.readOnly('P37_after_checks_w7', sql('w7_snapshot.sql')).values;
          data.w7VerifyProblems = judgeW7Verify(v, data.after?.w7_data, data.afterChecks?.w7_data);
          say(`  W7 checks: ${data.w7VerifyProblems.length ? `PROBLEM: ${data.w7VerifyProblems.join('; ')}` : 'as expected, nothing stored'}`);
        } else data.state = state('P37_state').values;
        data.export = exports.E18 = run.exportE('E18_after_w7');
        // Line by line: W7 replaces lines of the export (lines of one rule,
        // one line of the content check, one line of website_save_draft);
        // how many is known from the rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeW7 ?? (from === 'P36' || from === 'P37' ? 'E0' : ''));
        const afterText = run.savedSchema('E18_after_w7');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...W7_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${W7_SCHEMA_DIFF.removed} and ${W7_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterW7, matches: exports.E18.schema === LOCAL_EXPECTED.afterW7 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + the project order + W7)`);
        stopIf('P37', [...data.steps.apply.problems, ...(data.w7Problems ?? []), ...(data.verifyProblems ?? []), ...(data.w7VerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after W7 does not differ from the export before it in the expected number of lines'] : [])], data);
        exportLabels.beforeJourneyTwo = 'E18_after_w7';
      } else if (ph.id === 'P38') {
        // The export to compare with: the one after W7 from this run, or,
        // when the run starts here, the one P0 has just taken.
        const base = exports.E18 ?? (from === 'P38' ? exports.E0 : null);
        const ready = run.readOnly('P38_journey_two_snapshot', sql('journey_two_snapshot.sql'));
        data.journeyTwo = ready.values;
        data.journeyTwoErrors = ready.errors;
        data.readinessProblems = journeyTwoReadiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (the draft check has exactly its P5 text and settings; the state after W7 is there; no stored journey is switched on with fewer than three stages; every draft and published copy has the fields the rules allow)'}`);
        stopIf('P38', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with this change
        // stops here, before anything is tried.
        verify('P38', 5, data);
        stopIf('P38', data.verifyProblems, data);
        data.steps.dry = change('P38', 'journeyTwo', 'dry');
        stopIf('P38', data.steps.dry.problems, data);
        data.state = state('P38_state').values;
        data.journeyTwoAfter = run.readOnly('P38_journey_two_snapshot_after', sql('journey_two_snapshot.sql')).values;
        data.export = exports.E18b = run.exportE('E18_after_journey_two_dry_run');
        // The dry run must leave everything as it was: the function text,
        // every fingerprint and every stored row (per table).
        data.dataChanges = journeyTwoDataChanges(data.journeyTwo, data.journeyTwoAfter);
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P38', isDeepStrictEqual(data.journeyTwoAfter, data.journeyTwo) ? [] : ['the Build Journey snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P38', sameAs(exports.E18b, base) ? [] : ['the export after the dry run of the Build Journey with two stages differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P39') {
        data.before = run.readOnly('P39_before_journey_two', sql('journey_two_snapshot.sql')).values;
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = journeyTwoReadiness(data.before);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P39', data.readinessProblems, data);
        data.steps.apply = change('P39', 'journeyTwo', 'apply');
        data.after = run.readOnly('P39_after_journey_two', sql('journey_two_snapshot.sql')).values;
        data.committed = journeyTwoCommitted(data.after);
        say(`  committed: ${data.committed}`);
        if (data.steps.apply.problems.length === 0) {
          data.journeyTwoProblems = judgeJourneyTwo(data.before, data.after);
          say(`  the change seen from outside: ${data.journeyTwoProblems.length ? `PROBLEM: ${data.journeyTwoProblems.join('; ')}` : 'as expected (only the text of the one function differs)'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every table, per table, before and after.
          data.dataChanges = journeyTwoDataChanges(data.before, data.after);
          say(`  stored rows: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P39', 5, data);
          say('  Build Journey checks (two stages or the pair alone): running…');
          const v = run.readOnly('P39_verify_journey_two', sql('verify_journey_two.sql'));
          data.verifyJourneyTwo = v.values;
          data.verifyJourneyTwoErrors = v.errors;
          data.afterChecks = run.readOnly('P39_after_checks_journey_two', sql('journey_two_snapshot.sql')).values;
          data.journeyTwoVerifyProblems = judgeJourneyTwoVerify(v, data.after?.jt_data, data.afterChecks?.jt_data);
          say(`  Build Journey checks (two stages or the pair alone): ${data.journeyTwoVerifyProblems.length ? `PROBLEM: ${data.journeyTwoVerifyProblems.join('; ')}` : 'as expected, nothing kept'}`);
        } else data.state = state('P39_state').values;
        data.export = exports.E19 = run.exportE('E19_after_journey_two');
        // Line by line: the change rewrites lines of one function; how many
        // it removes and adds is known from the rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeJourneyTwo ?? (from === 'P38' || from === 'P39' ? 'E0' : ''));
        const afterText = run.savedSchema('E19_after_journey_two');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...JOURNEY_TWO_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${JOURNEY_TWO_SCHEMA_DIFF.removed} and ${JOURNEY_TWO_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterJourneyTwo, matches: exports.E19.schema === LOCAL_EXPECTED.afterJourneyTwo };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + W7 + the Build Journey with two stages or the pair alone)`);
        stopIf('P39', [...data.steps.apply.problems, ...(data.journeyTwoProblems ?? []), ...(data.verifyProblems ?? []), ...(data.journeyTwoVerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after the change of the Build Journey with two stages does not differ from the export before it in the expected number of lines'] : [])], data);
        exportLabels.beforeW8 = 'E19_after_journey_two';
      } else if (ph.id === 'P40') {
        // The export to compare with: the one after the Build Journey change
        // from this run, or, when the run starts here, the one P0 has just
        // taken.
        const base = exports.E19 ?? (from === 'P40' ? exports.E0 : null);
        const ready = run.readOnly('P40_w8_snapshot', sql('w8_snapshot.sql'));
        data.w8 = ready.values;
        data.w8Errors = ready.errors;
        data.readinessProblems = w8Readiness(ready.values);
        say(`  readiness: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected (W7 is there exactly, nothing of W8 yet; no stored version uses a new field or the larger limit; every stored version passes the rules)'}`);
        stopIf('P40', data.readinessProblems, data);
        // The existing checks first (inquiries, staff, website; everything
        // rolled back): a fault that has nothing to do with this change
        // stops here, before anything is tried.
        verify('P40', 5, data);
        stopIf('P40', data.verifyProblems, data);
        data.steps.dry = change('P40', 'w8', 'dry');
        stopIf('P40', data.steps.dry.problems, data);
        data.state = state('P40_state').values;
        data.w8After = run.readOnly('P40_w8_snapshot_after', sql('w8_snapshot.sql')).values;
        data.export = exports.E19b = run.exportE('E19_after_w8_dry_run');
        // The dry run must leave everything as it was: the rule, the two
        // functions, every fingerprint and every stored row (per table).
        data.dataChanges = w8DataChanges(data.w8, data.w8After);
        say(`  stored rows after the dry run: ${data.dataChanges.length ? `PROBLEM: ${data.dataChanges.join('; ')}` : 'every table as before'}`);
        stopIf('P40', isDeepStrictEqual(data.w8After, data.w8) ? [] : ['the W8 snapshot after the dry run differs from the one before it (if people were working at that moment, start again later)'], data);
        if (base) stopIf('P40', sameAs(exports.E19b, base) ? [] : ['the export after the W8 dry run differs from the export before it'], data);
        else data.exportNotCompared = 'no export from before the dry run in this run';
      } else if (ph.id === 'P41') {
        data.before = run.readOnly('P41_before_w8', sql('w8_snapshot.sql')).values;
        // Readiness again, right before the COMMIT: nothing is applied a
        // second time or onto a database in an unexpected state.
        data.readinessProblems = w8Readiness(data.before);
        say(`  readiness right before the change: ${data.readinessProblems.length ? `PROBLEM: ${data.readinessProblems.join('; ')}` : 'as expected'}`);
        stopIf('P41', data.readinessProblems, data);
        data.steps.apply = change('P41', 'w8', 'apply');
        data.after = run.readOnly('P41_after_w8', sql('w8_snapshot.sql')).values;
        data.committed = w8Committed(data.after);
        say(`  committed: ${data.committed}`);
        if (data.steps.apply.problems.length === 0) {
          data.w8Problems = judgeW8(data.before, data.after);
          say(`  W8 seen from outside: ${data.w8Problems.length ? `PROBLEM: ${data.w8Problems.join('; ')}` : 'as expected (the rule about field names lists the new names; only the text of the two functions differs; no stored website row changed)'}`);
          // Evidence (people may be working while this runs): the stored
          // rows of every table, per table, before and after.
          data.dataChanges = w8DataChanges(data.before, data.after);
          say(`  stored rows: ${data.dataChanges.length ? `CHANGED, compare by hand (people may have been working): ${data.dataChanges.join('; ')}` : 'every table as before'}`);
          // The existing checks (inquiries, staff, website read paths).
          verify('P41', 5, data);
          say('  W8 checks (the new rules, read only): running…');
          const v = run.readOnly('P41_verify_w8', sql('verify_w8.sql'));
          data.verifyW8 = v.values;
          data.verifyW8Errors = v.errors;
          data.afterChecks = run.readOnly('P41_after_checks_w8', sql('w8_snapshot.sql')).values;
          data.w8VerifyProblems = judgeW8Verify(v, data.after?.w8_data, data.afterChecks?.w8_data);
          say(`  W8 checks: ${data.w8VerifyProblems.length ? `PROBLEM: ${data.w8VerifyProblems.join('; ')}` : 'as expected, nothing stored'}`);
        } else data.state = state('P41_state').values;
        data.export = exports.E20 = run.exportE('E20_after_w8');
        // Line by line: W8 replaces lines of the export (lines of one rule,
        // one line of the content check, two lines of website_save_draft);
        // how many is known from the rehearsal.
        const beforeText = run.savedSchema(exportLabels.beforeW8 ?? (from === 'P40' || from === 'P41' ? 'E0' : ''));
        const afterText = run.savedSchema('E20_after_w8');
        data.schemaDiff = beforeText && afterText ? lineDiff(beforeText, afterText) : null;
        const diffAsExpected = isDeepStrictEqual(data.schemaDiff, { ...W8_SCHEMA_DIFF });
        if (data.steps.apply.problems.length === 0) {
          say(`  schema export: ${data.schemaDiff ? `${data.schemaDiff.removed} line(s) replaced by ${data.schemaDiff.added}${diffAsExpected ? ', as in the rehearsal' : ` — PROBLEM: the rehearsal had ${W8_SCHEMA_DIFF.removed} and ${W8_SCHEMA_DIFF.added}`}` : 'could not be compared line by line'}`);
        }
        data.localComparison = { expectedSchema: LOCAL_EXPECTED.afterW8, matches: exports.E20.schema === LOCAL_EXPECTED.afterW8 };
        say(`  schema export ${data.localComparison.matches ? 'EQUALS' : 'DIFFERS FROM'} the locally tested state (… + the Build Journey with two stages or the pair alone + W8)`);
        stopIf('P41', [...data.steps.apply.problems, ...(data.w8Problems ?? []), ...(data.verifyProblems ?? []), ...(data.w8VerifyProblems ?? []),
          ...(data.steps.apply.problems.length === 0 && !diffAsExpected ? ['the schema export after W8 does not differ from the export before it in the expected number of lines'] : [])], data);
      }
      phaseResult(ph.id, data);
      say(`  ${ph.id} done.`);
    }
    status.finished = new Date().toISOString();
    status.result = 'all phases done';
    writeStatus();
    say('\nAll phases done. Claude Code will now read the final results.');
  } catch (e) {
    status.finished = new Date().toISOString();
    status.result = e instanceof Stop ? `STOPPED: ${e.message}` : `ERROR: ${e.message}`;
    // P17 stopped or failed after the change was started: a recovery report
    // (read only; nothing is undone, no setting is changed).
    if (p17.started && !p17.done) {
      let committed = p17.data?.committed ?? 'unknown';
      let rows = p17.data?.afterChecks?.c_rows ?? p17.data?.after?.customers?.c_rows ?? null;
      try {
        const now = run.readOnly('P17_recovery_customers', sql('customers_snapshot.sql')).values;
        const seen = customersCommitted(now, null);
        if (seen !== 'unknown') committed = seen;
        if (isRecord(now?.c_rows)) rows = now.c_rows;
      } catch { /* the report says what is known */ }
      const report = customersRecoveryReport({ when: new Date().toISOString(), committed, rows,
        problems: status.phases.P17?.ok === false && Array.isArray(status.phases.P17.problems) && status.phases.P17.problems.length ? status.phases.P17.problems : [status.result] });
      fs.writeFileSync(path.join(out, 'P17_RECOVERY.txt'), report);
      status.recovery = { file: 'P17_RECOVERY.txt', committed };
      say(`\n${report}`);
    }
    // The same for P19 (A1).
    if (p19.started && !p19.done) {
      let committed = p19.data?.committed ?? 'unknown';
      let records = p19.data?.afterChecks?.a_rows?.activity_log ?? p19.data?.after?.activity?.a_rows?.activity_log ?? null;
      try {
        const now = run.readOnly('P19_recovery_activity', sql('activity_snapshot.sql')).values;
        const seen = activityCommitted(now, null);
        if (seen !== 'unknown') committed = seen;
        if (Number.isInteger(now?.a_rows?.activity_log)) records = now.a_rows.activity_log;
      } catch { /* the report says what is known */ }
      const report = activityRecoveryReport({ when: new Date().toISOString(), committed, records,
        problems: status.phases.P19?.ok === false && Array.isArray(status.phases.P19.problems) && status.phases.P19.problems.length ? status.phases.P19.problems : [status.result] });
      fs.writeFileSync(path.join(out, 'P19_RECOVERY.txt'), report);
      status.recovery = { file: 'P19_RECOVERY.txt', committed };
      say(`\n${report}`);
    }
    // The same for P21 (M2).
    if (p21.started && !p21.done) {
      let committed = p21.data?.committed ?? 'unknown';
      let rows = p21.data?.afterChecks?.m_rows ?? p21.data?.after?.m2?.m_rows ?? null;
      try {
        const now = run.readOnly('P21_recovery_m2', sql('m2_snapshot.sql')).values;
        const seen = m2Committed(now, null);
        if (seen !== 'unknown') committed = seen;
        if (isRecord(now?.m_rows)) rows = now.m_rows;
      } catch { /* the report says what is known */ }
      const report = m2RecoveryReport({ when: new Date().toISOString(), committed, rows,
        problems: status.phases.P21?.ok === false && Array.isArray(status.phases.P21.problems) && status.phases.P21.problems.length ? status.phases.P21.problems : [status.result] });
      fs.writeFileSync(path.join(out, 'P21_RECOVERY.txt'), report);
      status.recovery = { file: 'P21_RECOVERY.txt', committed };
      say(`\n${report}`);
    }
    writeStatus();
    say(`\n${status.result}`);
    say('Nothing further was run. Claude Code will read the results.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`Not started: ${e.message}`);
    if (!process.argv.includes('--rehearsal')) noteStart('not started', { message: e.message });
    process.exitCode = 1;
  });
}
