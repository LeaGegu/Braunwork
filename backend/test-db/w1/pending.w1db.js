// W1 local database tests still to implement or to run on another layer.
// NOT YET RUN. Generated 2026-12-02 from the accepted design's test tables
// (Revisions 7 to 8.7), keeping the later revision where an ID appears twice.
// Each entry is a node:test TODO, so a run lists every outstanding check and
// none is silently dropped. Layers: PG = local database, STACK = local full
// stack (PostgREST over HTTP), HOSTED = read-only checks run by the owner.
// "note" marks items already done in part elsewhere.
//
// Classification and coverage (W1 test preparation, 2026-12-09, approved
// Step A): see CLASSIFICATION and COVERAGE below the list. E1 = essential for
// the first local W1 verification, E2 = essential before W1 goes onto the
// shared database, I = important before production, O = optional. Every ID
// is classified exactly once (checked when this file loads). This file is a
// register only: it is never part of the --w1-tests session plan.
//
// Priority is not acceptance (recorded 2026-12-09): E1/E2/I/O set the order of
// work. The consolidated design's §9.3 "Mandatory checklist" lists whole test
// groups as mandatory regardless of these labels, and every O entry falls
// inside a listed group. Open: WP-2 is defined with WP-0/WP-1 (R8.6 §4.2) but
// §9.3 names only WP-0 and WP-1; its acceptance status needs clarification
// from the source design and is not decided here.
// The W-T1-h acceptance checklist (WK-0a, WK-0b, WC-1 to WC-3, WI-0, WI-1,
// WI-1h, WI-2 with E1-E9, WP-0) is kept separate from this register; see the
// W-T1-h entry and backend/test-db/w1/README.md. W-T1-j (no EXCEPTION
// handlers in the six change functions) is approved by D-3 (2026-12-10) as
// part of W-T1-h's replacement; it is not added to this 187-ID register (it
// stays beside the W-T1-h checklist) and is written in faultFixtures.w1db.js
// (G3 round 2, 2026-12-10; Session 4, --w1-fixtures; NOT YET RUN).
import { test } from 'node:test';

const pending = [
  {
    "id": "AD-1",
    "layer": "STACK",
    "method": "Delete the Auth user of a flagged staff member through the local Auth admin API",
    "pass": "Row gone; one deleted event linked to the last grant",
    "note": null
  },
  {
    "id": "AD-2",
    "layer": "PG, STACK",
    "method": "Record db_session_user and db_role_setting on the event. A rolled-back layer test captures pg_trigger_depth() and current_user inside G5-D and R5.",
    "pass": "Observed values documented (no expectation, because the design doesn't depend on them)",
    "note": null
  },
  {
    "id": "AD-3",
    "layer": "STACK",
    "method": "Delete a staff member without the flag",
    "pass": "No event",
    "note": null
  },
  {
    "id": "AD-4",
    "layer": "STACK",
    "method": "Delete a flagged staff member who has gmail_reply_attempts",
    "pass": "23503; row, flag and events unchanged",
    "note": null
  },
  {
    "id": "AD-6",
    "layer": "STACK",
    "method": "Delete a non-staff Auth user",
    "pass": "Unaffected",
    "note": null
  },
  {
    "id": "AD-7",
    "layer": "PG",
    "method": "A deletion inside a registered transaction",
    "pass": "42501",
    "note": null
  },
  {
    "id": "AR-1",
    "layer": "STACK",
    "method": "Role change through admin_update_staff_profile",
    "pass": "Reset; one event",
    "note": "database level done (via admin_update_staff_profile); STACK run pending"
  },
  {
    "id": "AR-2",
    "layer": "STACK",
    "method": "Deactivation",
    "pass": "Reset; one event",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "AR-3",
    "layer": "STACK",
    "method": "Role change and deactivation together",
    "pass": "Reason role_changed_and_deactivated",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "AR-6",
    "layer": "STACK",
    "method": "Last-admin rule",
    "pass": "BW001 unchanged",
    "note": null
  },
  {
    "id": "AR-7",
    "layer": "PG",
    "method": "The existing sync trigger",
    "pass": "Behaves as before",
    "note": null
  },
  {
    "id": "AR-8",
    "layer": "STACK",
    "method": "Columns returned by admin_update_staff_profile",
    "pass": "Unchanged",
    "note": null
  },
  {
    "id": "CK-1",
    "layer": "PG",
    "method": "Each data-changing call with (a) default mode, (b) ALL IMMEDIATE, (c) ALL DEFERRED, (d) the checker set IMMEDIATE before the call.",
    "pass": "The same rows and events in all four cases (compared with IDs and times normalised)",
    "note": null
  },
  {
    "id": "CK-2",
    "layer": "PG",
    "method": "A fixture leaves out P1 and P5 and writes an incomplete operation.",
    "pass": "BWAUD at the end of the first statement",
    "note": null
  },
  {
    "id": "CK-3",
    "layer": "PG",
    "method": "A fixture sets ALL DEFERRED, writes an incomplete operation, then commits.",
    "pass": "BWAUD at commit; nothing remains",
    "note": null
  },
  {
    "id": "CK-4",
    "layer": "PG",
    "method": "A valid call, then an extra W1 write by a fixture in the same transaction.",
    "pass": "BWAUD at the end of that statement",
    "note": null
  },
  {
    "id": "CK-5",
    "layer": "PG",
    "method": "Like CK-4, but the caller first sets DEFERRED; then COMMIT.",
    "pass": "BWAUD at commit",
    "note": null
  },
  {
    "id": "CK-6",
    "layer": "PG",
    "method": "A registration only (fixture), once for each of the 6 functions.",
    "pass": "BWAUD",
    "note": null
  },
  {
    "id": "CK-7",
    "layer": "PG",
    "method": "ALL IMMEDIATE after a valid call.",
    "pass": "No effect",
    "note": null
  },
  {
    "id": "CK-8",
    "layer": "PG",
    "method": "With track_functions = 'pl': one publish that revokes N grants.",
    "pass": "pg_stat_user_functions.calls for the checker increases by 1 + 1 + N + 1 = N + 3",
    "note": null
  },
  {
    "id": "CT-3",
    "layer": "STACK",
    "method": "Public API output",
    "pass": "Never contains unconfirmed_fields",
    "note": null
  },
  {
    "id": "DC-1",
    "layer": "STACK",
    "method": "Discard when the draft already equals the published version",
    "pass": "22023",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "DC-2",
    "layer": "PG",
    "method": "Discard plus a version insert",
    "pass": "42501 (G2: the registered function isn't save or restore)",
    "note": null
  },
  {
    "id": "DC-3",
    "layer": "PG",
    "method": "Draft set to a version that isn't published",
    "pass": "BWREF",
    "note": null
  },
  {
    "id": "EV-1",
    "layer": "STACK",
    "method": "Each operation's events",
    "pass": "Exactly the set listed in Part 2 (2.7)",
    "note": null
  },
  {
    "id": "EV-2",
    "layer": "PG",
    "method": "details compared with a rebuild from the row",
    "pass": "Equal",
    "note": null
  },
  {
    "id": "EV-4",
    "layer": "PG",
    "method": "A duplicate subject_seq (layer isolation)",
    "pass": "23505",
    "note": null
  },
  {
    "id": "EV-5",
    "layer": "PG",
    "method": "A rolled-back change",
    "pass": "Its number is reused by the next change",
    "note": null
  },
  {
    "id": "EV-6",
    "layer": "PG",
    "method": "Delete, then re-insert the same ID, then grant",
    "pass": "The grant gets an odd number",
    "note": null
  },
  {
    "id": "EV-7",
    "layer": "PG",
    "method": "20 random grant/revoke/reset cycles",
    "pass": "Parity always correct",
    "note": null
  },
  {
    "id": "EV-9",
    "layer": "PG",
    "method": "Two events for the same subject in one transaction",
    "pass": "23505",
    "note": null
  },
  {
    "id": "EX-1",
    "layer": "STACK",
    "method": "Exposed schemas",
    "pass": "braunwork_private not exposed",
    "note": null
  },
  {
    "id": "EX-2",
    "layer": "HOSTED",
    "method": "Dashboard → API → exposed schemas",
    "pass": "public, graphql_public only",
    "note": null
  },
  {
    "id": "EX-3",
    "layer": "STACK",
    "method": "OpenAPI function list",
    "pass": "Only the intended public functions",
    "note": null
  },
  {
    "id": "EX-4",
    "layer": "HOSTED",
    "method": "Key rotation and Network Restrictions (A9)",
    "pass": "Recorded",
    "note": null
  },
  {
    "id": "EX-5",
    "layer": "HOSTED, optional",
    "method": "SHOW supautils.privileged_role_allowed_configs (read-only)",
    "pass": "Recorded",
    "note": null
  },
  {
    "id": "FE-2",
    "layer": "PG",
    "method": "INSERT as service_role, or from an owner-role fixture",
    "pass": "permission denied",
    "note": null
  },
  {
    "id": "FE-3",
    "layer": "PG",
    "method": "Layer isolation: a fixture trigger owned by postgres inserts events with wrong details, actor, request, version or subject",
    "pass": "42501",
    "note": null
  },
  {
    "id": "FE-4",
    "layer": "PG",
    "method": "A reset event inside a registered transaction",
    "pass": "42501",
    "note": null
  },
  {
    "id": "FE-5",
    "layer": "PG",
    "method": "A reset event with the wrong reason, old_role, old_active or last_grant_request_id",
    "pass": "42501",
    "note": null
  },
  {
    "id": "FE-6",
    "layer": "PG",
    "method": "A deleted event for a row that still exists",
    "pass": "42501",
    "note": null
  },
  {
    "id": "FE-7",
    "layer": "PG",
    "method": "A subject_seq gap or duplicate",
    "pass": "42501 / 23505",
    "note": null
  },
  {
    "id": "FE-8",
    "layer": "PG",
    "method": "A parity violation (layer isolation with G4 disabled)",
    "pass": "23514",
    "note": null
  },
  {
    "id": "FK-2",
    "layer": "PG",
    "method": "Create FK-1, FK-3 or FK-6 without its (doc_key, id) UNIQUE (rolled back)",
    "pass": "Fails",
    "note": null
  },
  {
    "id": "FK-3",
    "layer": "PG",
    "method": "Guards disabled (rolled back): each CK-V, CK-D, CK-E, grant-group and registry CHECK broken",
    "pass": "23514",
    "note": null
  },
  {
    "id": "FK-4",
    "layer": "PG",
    "method": "Guards disabled (rolled back): each FK-1 to FK-13 broken, including MATCH FULL with half the pair NULL",
    "pass": "23503",
    "note": null
  },
  {
    "id": "FP-4",
    "layer": "PG",
    "method": "Normal writes while trigger functions have no EXECUTE grants",
    "pass": "All triggers fire",
    "note": null
  },
  {
    "id": "FP-6",
    "layer": "PG",
    "method": "An owner-role fixture calls H1",
    "pass": "Works; it only locks",
    "note": null
  },
  {
    "id": "LK-1",
    "layer": "PG",
    "method": "A fixture calls H1 in an open transaction; a second session runs UPDATE with NOWAIT on that row.",
    "pass": "The update fails while the transaction is open and succeeds after commit (the lock belongs to the caller's transaction)",
    "note": null
  },
  {
    "id": "LK-2",
    "layer": "PG",
    "method": "Session B deactivates the actor without committing; session A starts a save; then B commits (one run) or rolls back (another run).",
    "pass": "A waits. After B commits, A gets 42501. After B rolls back, A succeeds.",
    "note": null
  },
  {
    "id": "LK-3",
    "layer": "PG",
    "method": "A holds the actor's share lock; B runs admin_update_staff_profile deactivating the actor.",
    "pass": "B waits until A commits",
    "note": null
  },
  {
    "id": "LK-4",
    "layer": "PG",
    "method": "Role change, the same way as LK-3.",
    "pass": "B waits",
    "note": null
  },
  {
    "id": "LK-5",
    "layer": "PG",
    "method": "Revocation of E running at the same time as E's save, in both orders.",
    "pass": "Either the revocation waits, or the save gets 42501",
    "note": null
  },
  {
    "id": "LK-6",
    "layer": "PG",
    "method": "Deletion (postgres DELETE or Auth deletion) running at the same time as a call by that user, in both orders.",
    "pass": "The delete waits, or the call gets 42501",
    "note": null
  },
  {
    "id": "LK-7",
    "layer": "PG",
    "method": "A direct REST update of the actor running at the same time as a call.",
    "pass": "The update waits, or the call sees the new values",
    "note": null
  },
  {
    "id": "LK-8",
    "layer": "PG",
    "method": "NOWAIT probes for the lock order: actor before document before grants; registry before advisory lock before actor before target.",
    "pass": "The order matches 6.2",
    "note": null
  },
  {
    "id": "LK-9",
    "layer": "PG",
    "method": "60-second stress run mixing all 6 operations, admin_update_staff_profile and inquiry assignment.",
    "pass": "Zero 40P01; only expected error codes; CS-1 passes",
    "note": null
  },
  {
    "id": "LK-10",
    "layer": "PG",
    "method": "A multi-row REST staff update {A, E} at the same time as an access call by A on E.",
    "pass": "40P01 may occur; no data corruption; CS-1 passes",
    "note": null
  },
  {
    "id": "LK-11",
    "layer": "PG",
    "method": "A lock held for more than 8 seconds.",
    "pass": "Timeout; nothing written",
    "note": null
  },
  {
    "id": "LK-12",
    "layer": "PG",
    "method": "A REPEATABLE READ caller whose actor row changed after its snapshot.",
    "pass": "40001",
    "note": null
  },
  {
    "id": "LK-13",
    "layer": "PG",
    "method": "Two sessions use the same request ID at the same time.",
    "pass": "The second waits; it gets 23505 if the first commits, or proceeds if the first rolls back",
    "note": null
  },
  {
    "id": "LK-14",
    "layer": "STACK",
    "method": "The same token twice in parallel; two admins publishing the same document; publish vs save; publish vs preview; publish vs the publisher's own demotion (both orders).",
    "pass": "Exactly one publish succeeds; the others get BW410, BW409 or 42501 as appropriate; the last-admin rule holds",
    "note": null
  },
  {
    "id": "LOG-1",
    "layer": "STACK",
    "method": "Logs and tables",
    "pass": "No token fragments",
    "note": null
  },
  {
    "id": "LOG-2",
    "layer": "STACK",
    "method": "Backend logs",
    "pass": "Codes only",
    "note": null
  },
  {
    "id": "MC-1",
    "layer": "PG",
    "method": "Same-named constraint triggers on two tables. Run SET CONSTRAINTS w1mech.chk DEFERRED, then write to both tables.",
    "pass": "Neither fires at the end of the statements",
    "note": null
  },
  {
    "id": "MC-2",
    "layer": "PG",
    "method": "Deferred, then COMMIT.",
    "pass": "Both fire at commit (NOTICE output shown)",
    "note": null
  },
  {
    "id": "MC-3",
    "layer": "PG",
    "method": "Deferred, 5 row writes, then SET CONSTRAINTS … IMMEDIATE.",
    "pass": "5 checker runs during the command",
    "note": null
  },
  {
    "id": "MC-4",
    "layer": "PG",
    "method": "As MC-3.",
    "pass": "Every run reports the same full counts",
    "note": null
  },
  {
    "id": "MC-5",
    "layer": "PG",
    "method": "MC-4 under REPEATABLE READ. Then a STABLE copy of the checker.",
    "pass": "VOLATILE copy: full counts. STABLE copy: documented difference.",
    "note": null
  },
  {
    "id": "MC-6",
    "layer": "PG",
    "method": "ALL IMMEDIATE, then a named DEFERRED. Separately: ALL DEFERRED, then a named IMMEDIATE.",
    "pass": "Named DEFERRED: the check doesn't fire. Named IMMEDIATE: it fires.",
    "note": null
  },
  {
    "id": "MC-7",
    "layer": "PG",
    "method": "SET CONSTRAINTS called from a SECURITY DEFINER plpgsql function with search_path = ''.",
    "pass": "It works",
    "note": null
  },
  {
    "id": "MC-8",
    "layer": "PG",
    "method": "Deferred; SAVEPOINT; write; ROLLBACK TO; COMMIT.",
    "pass": "The rolled-back write's check never runs",
    "note": null
  },
  {
    "id": "MC-9",
    "layer": "PG",
    "method": "SAVEPOINT; SET CONSTRAINTS … IMMEDIATE; ROLLBACK TO.",
    "pass": "The mode is back to DEFERRED",
    "note": null
  },
  {
    "id": "MC-10",
    "layer": "PG",
    "method": "A checker that fails: once during SET IMMEDIATE, once at commit.",
    "pass": "The command fails and the mode is unchanged. The commit fails. Nothing persists.",
    "note": null
  },
  {
    "id": "MC-11",
    "layer": "PG",
    "method": "An ENABLE ALWAYS constraint trigger under session_replication_role = replica (local superuser).",
    "pass": "It fires",
    "note": null
  },
  {
    "id": "MC-12",
    "layer": "PG",
    "method": "Two AFTER triggers on one statement; the second fails.",
    "pass": "The first trigger's insert is rolled back too",
    "note": null
  },
  {
    "id": "MG-1",
    "layer": "PG",
    "method": "Preflight with one W1 object already present",
    "pass": "Preflight aborts",
    "note": null
  },
  {
    "id": "MG-2",
    "layer": "PG",
    "method": "Dry run (COMMIT replaced by ROLLBACK)",
    "pass": "Exports identical before and after",
    "note": null
  },
  {
    "id": "MG-3",
    "layer": "PG",
    "method": "Apply, then the post-checks",
    "pass": "All pass",
    "note": null
  },
  {
    "id": "MG-4",
    "layer": "PG",
    "method": "Rollback script",
    "pass": "Exports identical to before W1",
    "note": null
  },
  {
    "id": "MG-5",
    "layer": "PG",
    "method": "Apply again after the rollback",
    "pass": "Passes",
    "note": null
  },
  {
    "id": "MG-6",
    "layer": "HOSTED",
    "method": "Shared-database dry run (you, after approval)",
    "pass": "Ends in ROLLBACK; exports identical",
    "note": null
  },
  {
    "id": "OK-1",
    "layer": "STACK",
    "method": "Save as an admin, and as flagged staff.",
    "pass": "Exact version, draft and events, with matching request and actor",
    "note": "database level done (operations.w1db.js); the STACK (PostgREST over HTTP) run is pending"
  },
  {
    "id": "OK-2",
    "layer": "STACK",
    "method": "Discard.",
    "pass": "The draft equals the published version; one event",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "OK-3",
    "layer": "STACK",
    "method": "Restore.",
    "pass": "A version copied from the source, with source restore; two events",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "OK-4",
    "layer": "STACK",
    "method": "Preview: the admin's older open grant is revoked; another admin's grant is untouched.",
    "pass": "1 + M events; a token in the body only",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "OK-5",
    "layer": "STACK",
    "method": "Publish.",
    "pass": "The grant is used, the others are revoked, the published group changes; 2 + N events",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "OK-6",
    "layer": "STACK",
    "method": "Grant, then revoke, access for one staff member.",
    "pass": "Exact metadata; subject_seq 1, then 2",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "P-C-a",
    "layer": "PG",
    "method": "Two throwaway tables in a throwaway schema, each with a deferrable constraint trigger of the same name that raises an error. Run SET CONSTRAINTS s.name DEFERRED, write to both, then SET … IMMEDIATE.",
    "pass": "Neither fires at the end of its statement; the error is raised at IMMEDIATE.",
    "note": null
  },
  {
    "id": "P-L-a",
    "layer": "PG",
    "method": "A throwaway STABLE SQL function that contains FOR SHARE",
    "pass": "It errors. This documents why H1 must be VOLATILE.",
    "note": null
  },
  {
    "id": "P-RA-a",
    "layer": "PG",
    "method": "Throwaway table (a, c NOT NULL, d). A NOLOGIN probe role gets INSERT (a) and UPDATE (a) only. A BEFORE trigger sets c and d. As the probe role (temporary membership, rolled back): INSERT (a), UPDATE SET a, INSERT (a, c), UPDATE SET c",
    "pass": "The first two succeed with c and d set; the last two fail with 42501 before the trigger runs.",
    "note": null
  },
  {
    "id": "P-RA-b",
    "layer": "PG",
    "method": "The same table with a CHECK constraint on c that only the trigger's value satisfies",
    "pass": "Insert succeeds",
    "note": null
  },
  {
    "id": "P-T1-a",
    "layer": "PG",
    "method": "A throwaway table whose BEFORE INSERT trigger copies pg_current_xact_id_if_assigned() into a column. In a fresh transaction, run a two-row INSERT.",
    "pass": "Row 1 gets NULL; row 2 gets a non-NULL value.",
    "note": null
  },
  {
    "id": "P-T1-b",
    "layer": "PG",
    "method": "The same table with an earlier SELECT pg_current_xact_id(), with an earlier SELECT … FOR SHARE, and with an earlier write rolled back to a savepoint",
    "pass": "Non-NULL in all three cases",
    "note": null
  },
  {
    "id": "P-T1-c",
    "layer": "PG",
    "method": "The same probe with pg_current_xact_id() and with nextval on a throwaway sequence",
    "pass": "False. This records why the volatility label isn't enough.",
    "note": null
  },
  {
    "id": "P-T1-d",
    "layer": "PG",
    "method": "For every inventory entry, including H6 with valid and invalid content: BEGIN, call it with representative arguments (error cases inside a DO block that catches the exception), then SELECT pg_current_xact_id_if_assigned() IS NULL, then ROLLBACK",
    "pass": "True for every entry",
    "note": null
  },
  {
    "id": "RA-1",
    "layer": "PG",
    "method": "Catalog check: table and column privileges",
    "pass": "Exactly the 6.5 matrix",
    "note": null
  },
  {
    "id": "RA-6",
    "layer": "PG",
    "method": "Policy text from pg_policies",
    "pass": "Exact match",
    "note": null
  },
  {
    "id": "RA-7",
    "layer": "PG",
    "method": "As postgres",
    "pass": "Bypasses RLS (documented; no effect from FORCE)",
    "note": null
  },
  {
    "id": "RA-9",
    "layer": "PG",
    "method": "Schema USAGE",
    "pass": "As listed",
    "note": null
  },
  {
    "id": "RA-10",
    "layer": "PG",
    "method": "A guard-set column (for example created_txid) on a version written by the editor",
    "pass": "Written, even though the editor has no privilege on that column",
    "note": null
  },
  {
    "id": "RE-1",
    "layer": "STACK",
    "method": "PATCH {role} on flagged staff",
    "pass": "Reset; one event",
    "note": null
  },
  {
    "id": "RE-2",
    "layer": "STACK",
    "method": "PATCH {can_manage_website: true}",
    "pass": "42501",
    "note": "database guard done; the PostgREST PATCH run is pending"
  },
  {
    "id": "RE-3",
    "layer": "STACK",
    "method": "PATCH {role, can_manage_website: true}",
    "pass": "Reset; flag false",
    "note": null
  },
  {
    "id": "RE-4",
    "layer": "STACK",
    "method": "PATCH a metadata column",
    "pass": "42501",
    "note": "database guard done; PATCH run pending"
  },
  {
    "id": "RE-5",
    "layer": "STACK",
    "method": "PATCH matching 3 flagged rows",
    "pass": "3 events, one each",
    "note": null
  },
  {
    "id": "RE-6",
    "layer": "STACK",
    "method": "PATCH {is_active: false}, sent twice",
    "pass": "1 event",
    "note": null
  },
  {
    "id": "RE-7",
    "layer": "STACK",
    "method": "POST staff with the flag true",
    "pass": "42501",
    "note": "database guard done; the PostgREST POST run is pending"
  },
  {
    "id": "RE-8",
    "layer": "STACK",
    "method": "Normal staff POST (invite path)",
    "pass": "Works",
    "note": null
  },
  {
    "id": "RE-9",
    "layer": "STACK",
    "method": "REST access to private tables",
    "pass": "Not exposed",
    "note": null
  },
  {
    "id": "RE-10",
    "layer": "STACK",
    "method": "rpc/ call to a braunwork_private function",
    "pass": "Not found",
    "note": null
  },
  {
    "id": "RE-11",
    "layer": "STACK",
    "method": "anon or authenticated calling the W1 RPCs",
    "pass": "Permission denied",
    "note": null
  },
  {
    "id": "RP-2",
    "layer": "PG",
    "method": "Each data-changing call in replica mode. Uses a temporary local parameter privilege for authenticator, granted and revoked by the local superuser; role exports are compared before and after.",
    "pass": "BWREP; nothing written",
    "note": null
  },
  {
    "id": "RP-3",
    "layer": "PG",
    "method": "A fixture registers in origin mode, switches to replica, then tries every inconsistent reference (draft, published version, published grant, grant version, revoked_by_grant_id, restored_from, request/txid pair)",
    "pass": "BWREP each time",
    "note": null
  },
  {
    "id": "RP-4",
    "layer": "PG",
    "method": "The RP-3 cases in origin mode with FK-1 to FK-13 dropped (rolled back)",
    "pass": "BWREF each time",
    "note": null
  },
  {
    "id": "RP-5",
    "layer": "PG",
    "method": "The same cases with everything in place",
    "pass": "BWREF, not 23503",
    "note": null
  },
  {
    "id": "RP-6",
    "layer": "PG",
    "method": "Manifest failures with the foreign keys dropped",
    "pass": "Still BWAUD",
    "note": null
  },
  {
    "id": "RP-7",
    "layer": "PG",
    "method": "In replica mode: an automatic reset; an intentional flag change",
    "pass": "The reset works and writes its event; the intentional change gets BWREP",
    "note": null
  },
  {
    "id": "RP-8",
    "layer": "PG",
    "method": "DELETE or TRUNCATE of referenced rows in replica mode, by postgres and by the superuser",
    "pass": "Rejected",
    "note": null
  },
  {
    "id": "RS-1",
    "layer": "PG",
    "method": "Restore from the other document's version",
    "pass": "BWREF",
    "note": null
  },
  {
    "id": "RS-2",
    "layer": "STACK",
    "method": "Restore by flagged staff",
    "pass": "42501",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "RS-3",
    "layer": "PG",
    "method": "Restored content not copied exactly",
    "pass": "42501",
    "note": null
  },
  {
    "id": "RS-4",
    "layer": "STACK",
    "method": "Restoring a version identical to the current draft",
    "pass": "22023",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "RS-5",
    "layer": "PG",
    "method": "restored_from ≠ the registered source",
    "pass": "42501",
    "note": null
  },
  {
    "id": "S1",
    "layer": "PG",
    "method": "Grant, and a direct service_role deactivation",
    "pass": "Grant first: events 1 (grant), 2 (reset deactivated). Deactivation first: the grant gets 22023 and no event is written.",
    "note": null
  },
  {
    "id": "S2",
    "layer": "PG",
    "method": "Grant, and an admin_update_staff_profile change to admin",
    "pass": "Serialized by the advisory lock. Events 1, 2 (role_changed) or 22023.",
    "note": null
  },
  {
    "id": "S3",
    "layer": "PG",
    "method": "Revoke, and deactivation",
    "pass": "Revoke first: event 2 (revoke), no reset. Deactivation first: event 2 (reset), and the revoke gets 22023.",
    "note": null
  },
  {
    "id": "S4",
    "layer": "PG",
    "method": "Grant, and deletion of the fake auth.users row (cascade)",
    "pass": "Grant first: events 1, 2 (reset deleted, new_role and new_active null). Deletion first: the grant gets 22023.",
    "note": null
  },
  {
    "id": "S6",
    "layer": "PG",
    "method": "One statement deactivating 3 flagged staff, alongside a grant to a fourth",
    "pass": "Each staff member's own numbering is correct.",
    "note": null
  },
  {
    "id": "S7",
    "layer": "PG",
    "method": "Deactivation in REPEATABLE READ while a grant commits",
    "pass": "40001, and nothing is left from that transaction",
    "note": null
  },
  {
    "id": "S8",
    "layer": "PG",
    "method": "Random run: 500 operations, 3 sessions, 3 fake staff, every operation type",
    "pass": "I-1 to I-5 hold, and the number of registry rows equals the number of successful W1 calls. Each result type is counted and reported.",
    "note": null
  },
  {
    "id": "SP-1",
    "layer": "STACK",
    "method": "Each failed call",
    "pass": "Leaves no rows, events or registry entries",
    "note": null
  },
  {
    "id": "SP-3",
    "layer": "PG",
    "method": "Checker mode after rolling back to a savepoint, on the real objects",
    "pass": "Mode reverted",
    "note": null
  },
  {
    "id": "SP-4",
    "layer": "STACK",
    "method": "A PostgREST error",
    "pass": "Transaction rolled back",
    "note": null
  },
  {
    "id": "SV-1",
    "layer": "PG",
    "method": "Version inserted but the draft doesn't point to it",
    "pass": "BWAUD",
    "note": null
  },
  {
    "id": "SV-2",
    "layer": "PG",
    "method": "Draft points to a version from an earlier transaction",
    "pass": "BWREF (G1)",
    "note": null
  },
  {
    "id": "SV-3",
    "layer": "PG",
    "method": "Two versions inserted",
    "pass": "42501 (G2: the second ID ≠ the registered one)",
    "note": null
  },
  {
    "id": "SV-4",
    "layer": "PG",
    "method": "Version ID ≠ registered new_version_id",
    "pass": "42501",
    "note": null
  },
  {
    "id": "SV-5",
    "layer": "PG",
    "method": "Unsorted or duplicate field lists",
    "pass": "22023",
    "note": null
  },
  {
    "id": "SV-6",
    "layer": "STACK",
    "method": "Staff sends confirm fields",
    "pass": "42501",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "SV-7",
    "layer": "STACK",
    "method": "No-op save",
    "pass": "22023",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "SV-8",
    "layer": "STACK",
    "method": "Stale revision",
    "pass": "BW409",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "SV-9",
    "layer": "STACK",
    "method": "Staff without the flag; inactive actor",
    "pass": "42501",
    "note": "database level done; STACK run pending"
  },
  {
    "id": "TX-4",
    "layer": "STACK",
    "method": "Each of the 6 data-changing calls through PostgREST.",
    "pass": "Succeeds (PostgREST writes nothing beforehand)",
    "note": null
  },
  {
    "id": "TX-5",
    "layer": "PG",
    "method": "An earlier write of each kind, then a call: unrelated temporary table, staff INSERT, admin_update_staff_profile, a reset, a postgres staff DELETE.",
    "pass": "BWTXN each time",
    "note": "temporary table and admin_update_staff_profile done; staff INSERT, reset and postgres DELETE still to add"
  },
  {
    "id": "TX-8",
    "layer": "PG",
    "method": "Access-admin fixture: register, then (a) change full_name on the target, (b) change another row, (c) INSERT a staff row, (d) make a second flag change.",
    "pass": "42501 from G5a each time",
    "note": null
  },
  {
    "id": "TX-9",
    "layer": "PG",
    "method": "After a valid document call, in the same open transaction: (a) a service_role staff UPDATE, (b) admin_update_staff_profile, (c) a postgres DELETE, (d) a reset.",
    "pass": "42501 from G5a or G5-D. Nothing changed.",
    "note": null
  },
  {
    "id": "W-C-b",
    "layer": "PG",
    "method": "All six operations through the API path",
    "pass": "They succeed. This proves the checker didn't fire at the end of P2–P4: if it had, c_ver and the other counts would be incomplete and it would raise BWAUD.",
    "note": null
  },
  {
    "id": "W-C-c",
    "layer": "PG",
    "method": "Fixture A: P1, P2, then the W1 version insert only, then P5",
    "pass": "BWAUD raised from the function call; nothing remains.",
    "note": null
  },
  {
    "id": "W-C-d",
    "layer": "PG",
    "method": "Fixture B: like A, but without P5. Direct session: BEGIN; SELECT fixture_b(); COMMIT;",
    "pass": "The call returns, then COMMIT fails with BWAUD; nothing remains (C-B6).",
    "note": null
  },
  {
    "id": "W-C-e",
    "layer": "PG",
    "method": "Fixture C: P2 without P1",
    "pass": "BWAUD at the end of the registry INSERT (initially immediate).",
    "note": null
  },
  {
    "id": "W-C-f",
    "layer": "PG",
    "method": "Direct session: SET CONSTRAINTS ALL DEFERRED; then fixture A",
    "pass": "Still BWAUD at P5 (C-B11).",
    "note": null
  },
  {
    "id": "W-C-g",
    "layer": "PG",
    "method": "Temporarily disable r1_website_documents_record in its own committed DDL transaction (local only), call save through the API, then re-enable it",
    "pass": "BWAUD. A finally step re-enables the trigger and checks tgenabled = 'A'.",
    "note": null
  },
  {
    "id": "W-C-h",
    "layer": "PG",
    "method": "Direct session with session_replication_role = replica (local only, needs superuser) calling save",
    "pass": "BWREP, and the checkpoint triggers still fire (C-B10).",
    "note": null
  },
  {
    "id": "W-L-a",
    "layer": "PG",
    "method": "Catalog check against the §3.1 table (proowner, prosecdef, provolatile, proconfig)",
    "pass": "Exact match",
    "note": null
  },
  {
    "id": "W-L-b",
    "layer": "PG",
    "method": "Session A (identity): BEGIN; save as flagged staff S; no commit yet. Session B: UPDATE staff_profiles SET is_active = false WHERE id = S. Admin session: pg_blocking_pids(B) contains A. A commits.",
    "pass": "B is blocked until A commits, then completes with an access_auto_reset event.",
    "note": null
  },
  {
    "id": "W-L-c",
    "layer": "PG",
    "method": "Same as W-L-b, but B is admin_update_staff_profile demoting the actor",
    "pass": "B is blocked, then completes.",
    "note": null
  },
  {
    "id": "W-L-d",
    "layer": "PG",
    "method": "Reverse order: B deactivates S (not yet committed); A calls save and blocks in H1; B commits.",
    "pass": "A gets 42501, and nothing from A remains (L-B4).",
    "note": null
  },
  {
    "id": "W-L-f",
    "layer": "PG",
    "method": "B: BEGIN; UPDATE target SET role = 'admin' (flag false). A: access grant, which blocks on the target. B commits.",
    "pass": "A gets 22023 (L-B8).",
    "note": null
  },
  {
    "id": "W-L-g",
    "layer": "PG",
    "method": "Like W-L-d, but A runs in REPEATABLE READ",
    "pass": "40001, and nothing remains",
    "note": null
  },
  {
    "id": "W-L-h",
    "layer": "PG",
    "method": "Mixed concurrent run: 300 random operations over 3 sessions, using only W1 calls, admin_update_staff_profile and inquiry assignment, on fake data",
    "pass": "No 40P01 deadlock. Any deadlock is reported and investigated, not retried.",
    "note": null
  },
  {
    "id": "W-R-d",
    "layer": "PG",
    "method": "A throwaway STABLE function that tries an INSERT; and a W1 read called through PostgREST while pg_stat_activity / transaction_read_only is watched",
    "pass": "The INSERT errors; the PostgREST transaction is read-only.",
    "note": null
  },
  {
    "id": "W-R-f",
    "layer": "PG",
    "method": "Calling the read functions as anon or authenticated through PostgREST",
    "pass": "Permission denied",
    "note": null
  },
  {
    "id": "W-RA-a",
    "layer": "PG",
    "method": "After each real W1 operation, check every guard-set column: it isn't NULL, the txid values match the registry, content_sha256 matches H5 recalculated, and expires_at - created_at = 30 minutes",
    "pass": "All true",
    "note": "grant expiry and binding checked; every guard-set column after every operation still to add"
  },
  {
    "id": "W-RA-c",
    "layer": "PG",
    "method": "(C8-3) Exact privilege matrix from information_schema.column_privileges and role_table_grants for the five W1 tables and the four new staff_profiles columns, compared with the Part 3.8 list for all three owner roles, service_role, anon, authenticated and PUBLIC",
    "pass": "An exact match. Columns set by guards are granted to nobody.",
    "note": null
  },
  {
    "id": "W-RA-d",
    "layer": "PG",
    "method": "Owner role directly (temporary membership, rolled back): an INSERT into versions that names created_txid, and an UPDATE of documents that sets draft_changed_txid",
    "pass": "42501 (the privilege check happens before the guards)",
    "note": null
  },
  {
    "id": "W-T1-a",
    "layer": "PG",
    "method": "A save, restore, discard, preview, publish and access call through the API path",
    "pass": "All succeed. This proves the PostgREST path assigns no xid before G0.",
    "note": null
  },
  {
    "id": "W-T1-c",
    "layer": "PG",
    "method": "Direct identity session. BEGIN, then one of the following, then a W1 call: (1) SELECT pg_current_xact_id(); (2) CREATE TEMP TABLE; (3) SELECT … FOR UPDATE on a fake staff row; (4) a write rolled back to a savepoint; (5) another successful W1 call",
    "pass": "BWTXN in all 5 cases, with no rows left behind",
    "note": null
  },
  {
    "id": "W-T1-e",
    "layer": "PG",
    "method": "Catalog: look up every 'Resolves to' entry by exact signature ('…'::regprocedure) and record provolatile. Check that H6 has provolatile = 's' and every other entry has i, s, or (only gen_random_uuid) v.",
    "pass": "Exact, with the recorded values attached to the report",
    "note": "Text restored 2026-12-09 from R8.1 §2.3 (the design session record); R8.2 kept it unchanged as 'catalog volatility of every inventory entry'. The inventory is R8.1 §2.2 plus the approved N1 erratum row (int4gt)."
  },
  {
    "id": "W-T1-f",
    "layer": "PG",
    "method": "Text check on prosrc: in each of the six functions, the part before INSERT INTO braunwork_private.website_requests, and the whole of H6, may contain function names only from the inventory, and none from the never-allowed list. Manual review remains the final authority.",
    "pass": "No unknown or forbidden name",
    "note": null
  },
  {
    "id": "W-T1-g",
    "layer": "PG",
    "method": "Review rule: the six functions have no DECLARE initialisers",
    "pass": "Confirmed in review and by prosrc",
    "note": null
  },
  {
    "id": "W-T1-h",
    "layer": "PG",
    "method": "Lock-witness proof that G0 passed (R8.4 §1, which replaced R8.2 §2.3 and R8.3 §2; amended by R8.5 §1-§4, R8.6 §1, §3, §4 and R8.7 §3-§4). Before each call, a separate local witness session takes, and confirms it holds, a lock that conflicts only with the function's first P3 lock: FOR UPDATE on the actor's staff row, by primary key (save, restore, discard, preview, publish; their first P3 lock is H1's FOR SHARE on that row), or the transaction-level advisory lock (710249834, 1) (access). The call can wait there only after the P2 INSERT, and so G0, returned normally. Every R8.4 §1.3 variant runs under the witness, one call at a time, on the direct identity session (authenticator, then service_role) and on the API path (PostgREST with the local service-role key): save Contact, Footer, empty confirm list, non-empty confirm list (admin), flagged-staff actor -> success; save stale revision -> BW409; restore valid source -> success; restore missing source -> 22023; restore stale revision -> BW409; discard draft differs from published -> success; discard draft equals published -> 22023; discard stale revision -> BW409; preview valid -> success; preview stale revision -> BW409; publish valid token -> success; publish unknown well-formed token -> BW410; access grant, revoke -> success; access target already in the requested state -> 22023; access by a non-admin staff actor -> 42501.",
    "pass": "L1 and L3 are established (L1: nothing before the first P3 lock can lock or wait on the witness's resource, by the R8.5 §3 inventory and runtime control WI-2; L3: the six functions have no EXCEPTION handlers, check W-T1-j), and all of: W1 the witness lock is granted before the call starts; W2 within 5 s of the call starting, its backend waits on a lock (wait_event_type = 'Lock'); W3 pg_blocking_pids() for the call is exactly the witness; W4 the wait matches the WK-0 calibrated signature exactly (row witness: a wait on the witness's transaction ID, or on the tuple lock at its recorded relation, page and tuple; advisory witness: the calibrated key fields for (710249834, 1) and mode); W6 the call does not finish before the witness releases; W7 within 10 s of the release the call ends with exactly the expected outcome. Success: no error, exactly the expected keys and values, and after COMMIT exactly one registry row with this request ID, the expected rows and events, CS-1 clean. Expected error: exactly the listed SQLSTATE (messages not compared), no registry row with this request ID, all W1 row counts unchanged. W5 (the call holds RowExclusiveLock on website_requests) and a non-NULL backend_xid are recorded as supporting evidence only, never as a pass condition (R8.5 §2.1). Anything else fails: another SQLSTATE, a wrong shape, a timeout, finishing before the release. Valid only if the witness controls WC-1 to WC-3 pass.",
    "note": "Text restored 2026-12-09 from the design session record (R8.4-R8.7). Witness controls (R8.4 §1.5): WC-1 the witness with a known-good save variant blocks (W2-W6), then succeeds (W7); WC-2 the witness with fixtures W-T1-i-1 and W-T1-i-2 never blocks and ends with exactly BWTXN; WC-3 a witness on an unrelated staff row does not block the call. If any control fails, every W-T1-h result in that run is invalid. Also required, and NOT in this 187-entry register: calibration WK-0a and WK-0b (WK-0c is here), WI-0, the call-path inventory WI-1 (R8.5 §3.2 as replaced by R8.6 §2 and R8.7 §1-§2), WI-1h, WI-2 with fixture equivalence E1-E9, W-T1-j, WP-0. Also: preconditions WM-0 to WM-4, the fail-closed WT_* codes (R8.5 §4.2), cleanup C1-C6 after every variant (R8.5 §4.3; C2 as replaced by R8.6 §4) and WP-1 on the API path. The row witness runs no application INSERT, UPDATE, DELETE or DDL and holds exactly one row lock (R8.6 §3). Fixtures follow D8-2 and the integrity pattern, which ends with a mandatory rebuild (db reset -> Migration A -> W1 -> post-checks)."
  },
  {
    "id": "W-T1-i",
    "layer": "PG",
    "method": "Fault-injection control (R8.3 §1.3, which replaced the R8.2 nextval fixture): two local fixture copies of website_save_draft, owned by the editor role and created and removed under D8-2 and the R8.2 §3 integrity pattern. Each is identical to the real function except for one extra step at the very start of P0: W-T1-i-1 calls pg_current_xact_id(); W-T1-i-2 runs one INSERT into a throwaway table created earlier in its own committed transaction.",
    "pass": "Both W-T1-i-1 and W-T1-i-2 give SQLSTATE exactly BWTXN, with no rows remaining. Any other result means W-T1-h is unproven, and implementation isn't accepted.",
    "note": "Text restored 2026-12-09 from R8.3 §1.3. Under the lock witness the same fixtures are control WC-2 (R8.4 §1.5): never blocks, ends with exactly BWTXN. Not specified in the recovered design text: the fixture names, the exact call arguments, and how the fixtures' equivalence to the real function is verified (E1-E9 in R8.6 §1 is defined for the WI-2 fixtures, not for these)."
  },
  {
    "id": "W-T1-i-1",
    "layer": "PG",
    "method": "Fixture copy of website_save_draft (see W-T1-i) whose P0 starts with a call to pg_current_xact_id() (as C+1)",
    "pass": "SQLSTATE exactly BWTXN, with no rows remaining",
    "note": "Not the same as the probes.mjs positive control C+1, which runs pg_current_xact_id() in a bare transaction and expects an ID (R8.3 §1.2, R8.4 §2)."
  },
  {
    "id": "W-T1-i-2",
    "layer": "PG",
    "method": "Fixture copy of website_save_draft (see W-T1-i) whose P0 starts with one INSERT into the throwaway table (as C+2)",
    "pass": "SQLSTATE exactly BWTXN, with no rows remaining",
    "note": "Not the same as the probes.mjs positive control C+2, which runs the INSERT in a bare transaction and expects an ID (R8.3 §1.2, R8.4 §2)."
  },
  {
    "id": "WK-0c",
    "layer": "PG",
    "method": "Record server_version and the database image tag with the signatures",
    "pass": "If either differs in a later run, W4 fails until WK-0 is run again",
    "note": null
  },
  {
    "id": "WM-0",
    "layer": "PG",
    "method": "The monitoring session (the local admin) can see the other sessions' full pg_stat_activity rows (state and wait fields not hidden), can read pg_locks, and can call pg_blocking_pids(). This is confirmed against the witness session itself.",
    "pass": "FAIL WT_MONITOR_DENIED. The test is not run, and doesn't count as a pass.",
    "note": null
  },
  {
    "id": "WM-1",
    "layer": "PG",
    "method": "Every test connection sets application_name to a run-specific tag (w1-test-<run>-<role>)",
    "pass": "FAIL",
    "note": null
  },
  {
    "id": "WM-2",
    "layer": "PG",
    "method": "The call path's effective statement_timeout and lock_timeout are recorded, and the test time windows fit inside them",
    "pass": "FAIL WT_TIMEOUT_CONFIG. A timeout can't be allowed to mimic or hide a result.",
    "note": null
  },
  {
    "id": "WM-3",
    "layer": "PG",
    "method": "Backstops on the test sessions: idle_in_transaction_session_timeout (60 seconds) on the witness and direct sessions, so a crashed test can't hold a lock indefinitely",
    "pass": "FAIL",
    "note": null
  },
  {
    "id": "WM-4",
    "layer": "PG",
    "method": "No sessions or locks remain from an earlier run: no backend with a w1-test- tag, and no ungranted locks in the database",
    "pass": "Clean up (§4.3), then FAIL that run's start. The mandatory rebuild follows.",
    "note": null
  },
  {
    "id": "WP-1a",
    "layer": "PG",
    "method": "Before terminating, record the set S0 of PostgREST backend process IDs. They are identified by the signature calibrated in WP-0 (the login role authenticator and PostgREST's application_name for the pinned version) [VERIFY in WP-0].",
    "pass": "S0 is recorded and isn't empty",
    "note": null
  },
  {
    "id": "WP-1b",
    "layer": "PG",
    "method": "After C2c, confirm the terminated process ID is gone and holds no locks",
    "pass": "As C2c",
    "note": null
  },
  {
    "id": "WP-1c",
    "layer": "PG",
    "method": "Wait up to 30 seconds for a PostgREST backend whose process ID is not in S0 (the replacement, P-new)",
    "pass": "P-new exists",
    "note": null
  },
  {
    "id": "WP-1d",
    "layer": "PG",
    "method": "Send read-only readiness requests (website_get_published()) one at a time. After each, the monitoring session reads P-new's pg_stat_activity row.",
    "pass": "At least one request ran on P-new: P-new's query_start is later than the time that request was sent, its current or last statement names the readiness function (matched, never printed), and it is idle afterwards with no open transaction. Then three more requests succeed in a row.",
    "note": null
  },
  {
    "id": "WP-1e",
    "layer": "PG",
    "method": "No PostgREST backend is in a transaction or holding locks at the end",
    "pass": "Confirmed",
    "note": null
  },
  {
    "id": "WP-2",
    "layer": "PG",
    "method": "A request that fails during WP-1 recovery",
    "pass": "Recorded. It is never retried as a test result.",
    "note": null
  }
];

// Classification (2026-12-09). 40 E1 + 4 E2 + 98 I + 45 O = 187.
export const CLASSIFICATION = Object.freeze({
  E1: ['WK-0c', 'WM-0', 'WM-1', 'WM-2', 'WM-3', 'WM-4',
    'W-T1-e', 'W-T1-f', 'W-T1-g', 'W-T1-h', 'W-T1-i', 'W-T1-i-1', 'W-T1-i-2', 'P-T1-d',
    'FP-4', 'W-C-b', 'W-T1-a', 'W-L-a', 'MG-2', 'MG-3', 'MG-4', 'MG-5',
    'RA-1', 'W-RA-c', 'RA-6', 'RA-9', 'W-T1-c',
    'CK-4', 'CK-6', 'W-C-c', 'W-C-d', 'W-C-e',
    'AR-6', 'AR-7', 'RE-8', 'W-L-b', 'W-L-d', 'LK-2', 'LK-5', 'S1'],
  E2: ['MG-1', 'MG-6', 'EX-2', 'TX-4'],
  I: ['AD-1', 'AD-3', 'AD-4', 'AD-7', 'AR-1', 'AR-2', 'AR-3', 'AR-8', 'CK-1', 'CK-2', 'CK-3', 'CK-5', 'CT-3',
    'DC-1', 'DC-2', 'DC-3', 'EV-1', 'EV-2', 'EV-5', 'EV-9', 'EX-1', 'EX-3', 'EX-4',
    'FE-2', 'FE-3', 'FE-4', 'FE-5', 'FE-6', 'FE-7', 'FK-3',
    'LK-1', 'LK-3', 'LK-4', 'LK-6', 'LK-7', 'LK-8', 'LK-9', 'LK-11', 'LK-12', 'LK-13', 'LK-14',
    'LOG-1', 'LOG-2', 'OK-1', 'OK-2', 'OK-3', 'OK-4', 'OK-5', 'OK-6', 'RA-10',
    'RE-1', 'RE-2', 'RE-3', 'RE-4', 'RE-5', 'RE-7', 'RE-9', 'RE-10', 'RE-11',
    'RP-2', 'RP-4', 'RP-5', 'RP-7', 'RS-1', 'RS-2', 'RS-3', 'RS-4', 'RS-5',
    'S2', 'S3', 'S4', 'S6', 'S7', 'S8', 'SP-1',
    'SV-1', 'SV-2', 'SV-3', 'SV-4', 'SV-5', 'SV-6', 'SV-7', 'SV-8', 'SV-9',
    'TX-5', 'TX-8', 'TX-9', 'W-C-f', 'W-C-g', 'W-C-h',
    'W-L-c', 'W-L-f', 'W-L-g', 'W-L-h', 'W-R-d', 'W-R-f', 'W-RA-a', 'W-RA-d'],
  O: ['AD-2', 'AD-6', 'CK-7', 'CK-8', 'EV-4', 'EV-6', 'EV-7', 'EX-5', 'FE-8', 'FK-2', 'FK-4', 'FP-6', 'LK-10',
    'MC-1', 'MC-2', 'MC-3', 'MC-4', 'MC-5', 'MC-6', 'MC-7', 'MC-8', 'MC-9', 'MC-10', 'MC-11', 'MC-12',
    'P-C-a', 'P-L-a', 'P-RA-a', 'P-RA-b', 'P-T1-a', 'P-T1-b', 'P-T1-c', 'RA-7', 'RE-6',
    'RP-3', 'RP-6', 'RP-8', 'SP-3', 'SP-4', 'WP-1a', 'WP-1b', 'WP-1c', 'WP-1d', 'WP-1e', 'WP-2'],
});

// E1 status (updated 2026-12-09 after Session 2; one status per check):
// 27 covered, all run and passed (MG-2, MG-3, MG-4 in the MG-2 local run;
// MG-5, WK-0c, WM-0 to WM-4, W-T1-e, W-T1-f, W-T1-g, P-T1-d, FP-4, W-L-a in
// Session 1; W-RA-c, RA-1, RA-6, RA-9, W-T1-c, AR-7, W-L-b, W-L-d, LK-2,
// LK-5, S1, written in Step D as 9 tests, in Session 2); 13 outstanding:
// 4 require STACK
// (W-T1-a, W-C-b, AR-6, RE-8); 8 require a dedicated fixture session with a
// mandatory rebuild (W-T1-i, W-T1-i-1, W-T1-i-2, CK-4, CK-6, W-C-c, W-C-d,
// W-C-e); 1 blocked (W-T1-h). Written is not covered: an ID counts as covered
// only after its test has run and passed. G3 round 2 (2026-12-10): W-T1-i,
// W-T1-i-1 and W-T1-i-2 are now written (faultFixtures.w1db.js, Session 4),
// not run; counts unchanged. CK-4, CK-6 and W-C-c to W-C-e are not written.
//
// Where an ID is already covered, done, or merged (so nothing is tested twice).
export const COVERAGE = Object.freeze({
  'WK-0c': 'implemented in scripts/harness.mjs', 'WM-0': 'implemented in scripts/harness.mjs',
  'WM-1': 'implemented in scripts/harness.mjs', 'WM-2': 'implemented in scripts/harness.mjs',
  'WM-3': 'implemented in scripts/harness.mjs', 'WM-4': 'implemented in scripts/harness.mjs',
  'W-T1-e': 'implemented in scripts/inventory.mjs (signatures, operators via pg_operator.oprcode, provolatile recorded in inventory.json); stricter than the design for gen_random_uuid only: it requires v, the design also allows i or s',
  'W-T1-f': 'implemented in scripts/inventory.mjs', 'W-T1-g': 'implemented in scripts/inventory.mjs',
  'W-T1-h': 'NOT covered (corrected 2026-12-09): no script takes a witness lock or runs a W1 function under one; needs the witness harness, WK-0a/WK-0b calibration, WI-0 to WI-2 with E1-E9, W-T1-j, the W-T1-i fixtures and the mandatory rebuild',
  'W-T1-i': 'NOT covered: written 2026-12-10 in faultFixtures.w1db.js (Session 4, run.mjs --online --w1-fixtures, with the known-good control W-T1-i-0 and catalog equivalence checks), NOT YET RUN; ends with the verified rebuild (D-5)',
  'W-T1-i-1': 'NOT covered: written 2026-12-10 in faultFixtures.w1db.js (Session 4), NOT YET RUN. probes.mjs C+1 is only the probe-method positive control (bare transaction, expects an ID); it never runs a W1 function and never expects BWTXN',
  'W-T1-i-2': 'NOT covered: written 2026-12-10 in faultFixtures.w1db.js (Session 4), NOT YET RUN. probes.mjs C+2 is only the probe-method positive control (bare transaction, expects an ID); it never runs a W1 function and never expects BWTXN',
  'P-T1-d': 'implemented in scripts/probes.mjs (classes F, E, S)',
  'W-L-a': 'same check as FP-1 (catalog.w1db.js)',
  'W-C-b': 'requires STACK (decided 2026-12-09): the design requires the PostgREST API path; operations.w1db.js runs the six operations only on a direct authenticator -> service_role session. Same six PostgREST calls as W-T1-a and TX-4',
  'W-T1-a': 'partly covered (corrected 2026-12-09): operations.w1db.js runs all six operations on a direct authenticator -> service_role session; the design requires the PostgREST API path (it proves PostgREST assigns no ID before G0), which is a STACK run',
  'FP-4': 'covered by W-RA-b (catalog.w1db.js) plus the successful operations in operations.w1db.js',
  'MG-2': 'done in the MG-2 local run (2026-12-09)', 'MG-3': 'done in the MG-2 local run (2026-12-09)',
  'MG-4': 'done in the MG-2 local run (2026-12-09)',
  'MG-5': 'done by every --w1-tests session (W1 applied again after the MG-2 rollback)',
  'W-T1-c': 'cases 2, 4 and 5 covered by TX-5, TX-6 and TX-10 (transactions.w1db.js); cases 1 and 3 written in Step D (transactions.w1db.js), passed in Session 2 (2026-12-09)',
  'RA-1': 'merged into W-RA-c; written in Step D (catalog.w1db.js); satisfied: W-RA-c passed in Session 2 (2026-12-09)', 'RA-10': 'merged into W-RA-a',
  'LK-2': 'merged into W-L-d; written in Step D with both runs (concurrency.w1db.js); satisfied: W-L-d passed in Session 2 (2026-12-09)', 'LK-3': 'merged into W-L-b', 'LK-4': 'merged into W-L-c',
  'W-RA-c': 'written in Step D (catalog.w1db.js), passed in Session 2 (2026-12-09); Option A (approved 2026-12-09): service_role\'s pre-existing whole-table INSERT/UPDATE on staff_profiles, which covers the guard-set website_access_changed_txid, is the one documented exception; the test also checks that G5a refuses direct changes (all 5 attempts refused with 42501 in Session 2)',
  'RA-6': 'written in Step D (catalog.w1db.js), passed in Session 2 (2026-12-09); the predicted deparsed policy text matched',
  'RA-9': 'written in Step D (catalog.w1db.js), passed in Session 2 (2026-12-09)',
  'AR-7': 'written in Step D (staffAndGuards.w1db.js), passed in Session 2 (2026-12-09)',
  'W-L-b': 'written in Step D (concurrency.w1db.js), passed in Session 2 (2026-12-09)',
  'W-L-d': 'written in Step D with the LK-2 rollback run (concurrency.w1db.js), passed in Session 2 (2026-12-09)',
  'LK-5': 'written in Step D, both orders (concurrency.w1db.js), passed in Session 2 (2026-12-09)',
  'S1': 'written in Step D, both orders (concurrency.w1db.js), passed in Session 2 (2026-12-09)',
  'TX-4': 'requires STACK: the same six PostgREST calls as W-T1-a and W-C-b (one run, each ID counted under its own class)',
  'LK-12': 'merged into W-L-g', 'LK-9': 'one random concurrent run with W-L-h and S8',
  'S8': 'one random concurrent run with W-L-h and LK-9', 'S2': 'merged into W-L-f',
  'AD-7': 'merged into TX-9 (c)', 'FE-4': 'merged into TX-9 (d)', 'EV-4': 'covered by FE-7', 'FE-8': 'covered by FK-3',
  'CK-2': 'merged into W-C-e', 'CK-3': 'merged into W-C-d', 'EV-1': 'with the OK-1..OK-6 STACK run',
  'EV-7': 'subsumed by S8 / W-L-h and the CS-1 scan', 'FK-4': 'FK-1 already checks the exact foreign-key definitions',
  'P-C-a': 'same mechanism as MC-1',
  'RS-1': 'also add the API-level case to OK-3: a version of the other document gives 22023',
});

const classOf = new Map();
for (const [cls, ids] of Object.entries(CLASSIFICATION)) {
  for (const id of ids) {
    if (classOf.has(id)) throw new Error(`pending.w1db.js: ${id} is classified twice`);
    classOf.set(id, cls);
  }
}
const unclassified = pending.filter((p) => !classOf.has(p.id)).map((p) => p.id);
const unknown = [...classOf.keys()].filter((id) => !pending.some((p) => p.id === id));
if (unclassified.length || unknown.length || classOf.size !== pending.length) {
  throw new Error(`pending.w1db.js: classification mismatch (unclassified ${unclassified.join(',')}; unknown ${unknown.join(',')})`);
}

for (const item of pending) {
  const label = `${item.id} [${classOf.get(item.id)}] [${item.layer}] ${item.method}`.slice(0, 160);
  const coverage = COVERAGE[item.id] ? ` | ${COVERAGE[item.id]}` : '';
  test(label, { todo: `${item.note ?? `pass: ${item.pass}`}${coverage}` }, () => {});
}

export default pending;
