# W1 local database tests — R0 with the last-admin fix passed 2026-12-11; Session 3 passed 63/63 with the fix (2026-12-11, 14:19 UTC); Sessions 4 and 5 passed 2026-12-11; shared database stage passed 2026-12-12; W1 recorded as accepted 2026-12-12

**Current status (2026-12-12): W1 is recorded as accepted.** E1 40 of 40,
TX-4 and the end-to-end publish passed on the local database; the owner
approved the residual-risk register (143 IDs, none run, none counted as
passed); the shared database stage passed and EX-2 was confirmed by the
owner. W1 was switched on in the owner's `backend/.env` on 2026-12-12
(03:09 PHT, by Claude Code at the owner's request). Through the real
backend the public content route and the 401 answers of the admin routes
were checked that day (20:37 PHT); the signed-in admin pages have not
been used there yet (`PROJECT_STATUS.md`, W1 section). The paragraphs
below are the dated history, oldest first; where they differ, the later
one is right.

Written 2026-12-02 for the W1 Website CMS (`backend/sql/w1_website_cms.sql`).
**Run against the local database on 2026-12-09: Session 1 passed 46 of 47
on the earlier migration hash, then 48/48 on the corrected migration (see
"Session 1 and the TX-1 finding" below); Session 2 passed 57/57 with the
Step D tests (see "Step D" below). W1 is not accepted.** The STACK step
(5 tests over local PostgREST and GoTrue plus 1 ancillary test) was written
on 2026-12-09, revised after the G3 review and again after the consolidated
G3 review (G3 not approved; awaiting a new G3 review), and has **not run
yet** (see
"STACK step" below). The tests run
only through the protected session
`node tools/offline-db-session/run.mjs --online --w1-tests` (each run needs
the owner's approval; see "Protected session" below).

**Update 2026-12-10:** the final G3 review was **NOT APPROVED**; the owner
then approved the fail-safe model **D-1 to D-5**, and the consolidated
harness changes C1–C4 were implemented without any database, Docker or
Supabase (see the next section). Nothing new has run against the local
stack. **W1 is not accepted.**

**Update 2026-12-10, G3 round 2:** the reviewed baseline manifest replaces
trust on first use, a SESSION-IN-PROGRESS marker and the
`--resolve-session` / `--r0` routes were added, `--mg2` was retired, C2
was tightened, the D-3 tests were written and pinned (Session 4 plan), and
Session 5 was designed. All without any database; nothing ran. See the
next section; it supersedes older text where they differ.

**Update 2026-12-11:** the owner's full execution authorization (W1
end-to-end, 2026-12-11) covers the process tests, R0, the rebuilds and
Sessions 3–5. The `taskkill /T` termination was replaced (next section) and
the session module's whole test suite ran with nothing skipped: **160/160**.
The first R0 of the day was VOID (event-loop starvation by the in-process
guard; fixed, see "In-process guard made asynchronous"); after the fix the
whole suite passed **200/200** (nothing skipped), the verified rebuild
passed and **R0 passed** (recorded in the manifest). See "Runs on
2026-12-11".

**Update 2026-12-11, Sessions 3 and 4:** Session 3 (`--w1-tests`) ended
**TESTS FAILED, 62 of 63 tests passed**: the 57 database tests, STACK-0,
STACK-1 (W-T1-a, W-C-b, TX-4), STACK-2, RE-8 and STACK-A1 passed; **AR-6
failed because of a pre-existing defect** in `admin_update_staff_profile`
(the last-administrator rule never runs; not caused by W1), and the quiet
check recorded one extra idle PostgREST connection. Cleanup was correct
(rollback, E3 = E0, verified rebuild; not VOID). Session 4
(`--w1-fixtures`) **passed 18/18** and Session 5 (`--w1-publish`, the
end-to-end publish) **passed 13/13**. See "Session 3 findings" and "Runs on
2026-12-11". The proposed fix
(`backend/sql/fix_admin_update_staff_profile_last_admin.sql`) changes a
live function outside W1 and is **not approved and not applied** anywhere.
**W1 is not accepted** (D-2 needs all 40 E1 checks, AR-6 included).
*(Superseded the same afternoon: the owner approved the fix; next
paragraph.)*

**Update 2026-12-11, afternoon and evening (Step 1):** the owner approved
the fix for the local baseline and, in principle, for the shared database
(order: Migration A, the fix, W1). The verified rebuild now applies the fix
after Migration A (baseline manifest Revision 1, schema hash `7b9e4879…`)
and **R0 passed with it**. Session 3 was then started four times. Three
runs ended **VOID** for reasons outside the tests (a Windows shutdown; a
false safety stop in the step runner, which was fixed; a protection check
that could not complete on an overloaded PC); under D-1 they are not
counted, although all 63 tests had passed in the two that reached the
tests. **The fourth run (14:19 UTC) passed 63/63, AR-6 included, and ended
normally** (rollback, E3 = E0, verified rebuild, no marker). **E1 is now
40 of 40**; TX-4 and the end-to-end publish had passed already. See
"Step 1" below. The shared database was not touched. **W1 is not accepted
yet:** the residual-risk register still needs the owner's approval, and
the shared stage is still to come.

**Update 2026-12-12 (shared database stage):** the stage ran on the shared
database at 02:02–02:07 PHT (2026-12-11 18:02–18:07 UTC) and **passed**.
Migration A was found already applied there; the last-admin fix and W1
were applied; MG-1 and MG-6 passed there; the functional checks after
each change passed. See the next section. The local database was not
used. **W1 is not accepted yet:** the residual-risk register still needs
the owner's approval, and EX-2 (the dashboard's exposed schemas) is open.

**Update 2026-12-12, later that night (register approved):** the owner
approved the residual-risk register (143 IDs, none run, none counted as
passed). The acceptance criteria of D-2 are met with that (see
"Acceptance criteria (D-2)" for the status of each). **W1 is recorded as
accepted once EX-2 is clean**; that dashboard check by the owner is the
only item still open.

**Update 2026-12-12, about 02:50 PHT (W1 recorded as accepted):** the
owner confirmed EX-2 (asked whether the dashboard's "Exposed schemas" box
lists only `public` and `graphql_public`, they answered "yup"; Claude Code
did not see the page). **W1 is recorded as accepted.** That does not
change any test result: the 143 residual-risk IDs were never run, and W1
is still switched off on the shared database and has not been used there
through the real backend and website.

**Update 2026-12-12, later that day (no database test was run for
this):** W1 was switched on in the owner's backend settings (03:09 PHT).
A short run of the real backend at 20:37 PHT, with the confirmation
worker forced off, showed "Website CMS is on.", the published Contact and
Footer from `GET /api/website/content` (equal to the built-in content),
and 401 instead of 503 from the admin website routes without a login.
The signed-in admin pages were not used. None of this changes a test
result or the residual-risk register.

## Shared database stage (2026-12-12): PASS

Everything in this section is about the **shared** database. Nothing here
is a local result, and no local session ran that night. Times are PHT
(UTC+8); the run's files carry UTC times of 2026-12-11.

**Tool and safeguards.** `tools/shared-db/apply.mjs` (unit tests 16/16).
psql, pg_dump and pg_dumpall ran in the pinned image
`ghcr.io/supabase/postgres:17.11.0.006` (`docker run --rm`, no published
ports, `--pull never`, TLS required), through the Session pooler. Only
the reviewed, SHA-256-pinned files can change anything (last-admin fix
`25e98ee1…`, W1 `114ea0a9…016da7b`; Migration A `4e2b0fee…` was not run,
see below); each runs in one transaction with its own preflight and
post-checks; every dry run is the same file with only the final `COMMIT`
changed to `ROLLBACK`. The read-only files run in `BEGIN READ ONLY …
ROLLBACK`; the functional checks (`verify.sql`) run in one transaction
that always ends in `ROLLBACK`. After each phase the runner waited until
Claude Code had read the phase's results and created `GO-<next phase>`.
The program ran in a console window on the owner's PC that Claude Code
opened at the owner's request; the owner pasted the Session pooler text
there. Claude Code never saw the database password or that window.

**First run (about 01:56 PHT), read-only.** P0 only. Finding: **Migration
A was already applied** (both private tables, all five functions, the
permanent `INSERT (id)` grant; one submission record and one confirmation
job). The records said it was not applied; who applied it and when is
UNVERIFIED (most likely 2026-11-27 or 2026-11-28, between the recorded
dry run and the newest inquiry). The run was ended with a `STOP` file
before any change, because it could only have continued through the
Migration A phases. Before the second run, the path that starts at the
fix (`--from=P3`) was rehearsed on a throwaway container that copied this
starting point (pinned image, internal Docker network, Migration A
applied, fake rows): every phase as expected, the stage hashes equal the
local ones.

**Second run (`--from=P3`).**

| Phase | Finished | Result |
|---|---|---|
| P0 read-only checks; backup copy | 02:02:08 | as in the first run; `pg_dump` copy of 11 tables saved |
| P3 last-admin fix, dry run | 02:03:06 | notices "preflight passed: the known faulty version was found" and "post-checks passed: only the two variable names changed"; `ROLLBACK`; exit 0; 6.5 s; schema and roles exports byte-identical to P0 |
| P4 fix applied; level 2 checks | 02:04:07 | same two notices; `COMMIT`; exit 0; 6.6 s; function body SHA-256 `4234e7ed…41ccb`; checks: no problems |
| P5 MG-1; MG-6 (W1 dry run) | 02:05:32 | MG-1: "W1 preflight failed: a braunwork_website_* role already exists", exit 3; dry run: `ROLLBACK`, exit 0, 13.3 s; exports byte-identical before and after |
| P6 W1 applied; post-checks | 02:06:52 | `COMMIT`; exit 0; 13.2 s; no post-check errors |
| P7 level 3 checks | 02:07:33 | no problems; result "all phases done" |

**What the owner's five preflight conditions showed (P0).**
1. *Is the application in use?* No application connection (only idle
   platform services), no waiting lock, no transaction older than 60 s,
   no prepared transaction. The newest inquiry dated from 2026-11-28; no
   sign-in session had been used in the last 24 hours. The stage was
   still run as if somebody could arrive at any moment: each change in
   one transaction with its own lock timeout (10 s for the fix, 5 s for
   W1), and checks after every change.
2. *Migration state.* Migration A applied (above); the W1 objects absent
   (no W1 role, table, function or `staff_profiles` column).
3. *The admin function.* Body SHA-256 `fdfc9310…c0988`: exactly the
   faulty version the fix expects; owner, SECURITY DEFINER, `search_path`
   and grants as in the baseline.
4. *Connectivity and recovery.* PostgreSQL 17.11, role `postgres` (not a
   superuser; BYPASSRLS present, as the W1 preflight requires);
   `archive_mode` on. The runner saved its own backup copy before the
   first change. The Supabase Backups page was **not** looked at.
5. *The W1 migration and its effects.* The pinned file; its dry run on
   the shared database took 13.3 s and changed nothing (MG-6).

**The last-admin fix.** Before/after structure diff on the shared
database: only the two variable names (`current_role` →
`v_current_role`, `current_is_active` → `v_current_is_active`); roles
export unchanged. Level 2 checks, rolled back: a public inquiry is saved
and its duplicate recognized (one inquiry, one submission record, one
`pending` confirmation job); a staff update that keeps the role changes
one row; with one active admin, demoting it and deactivating it are both
refused with `BW001 At least one active administrator must remain`;
`anon` is refused for the submit function (the one expected error). The
staff fingerprint and all row counts were the same afterwards; no test
row remained.

**W1.** MG-1: a `braunwork_website_editor` role is created inside the
dry-run copy's own transaction, the migration's preflight refuses, and
the transaction is never committed. MG-6: the unchanged dry run ends in
`ROLLBACK` with byte-identical exports. After the real run, the
post-checks equal the rehearsal's in every value: three NOLOGIN roles,
each granted to `postgres` with the admin option only (no INHERIT, no
SET; grantor `supabase_admin`, the V1 assumption of MG-2); five tables in
`braunwork_private` owned by `postgres` with RLS enabled and forced; 32
functions (21 owned by `postgres`, 8, 2 and 1 by the three W1 roles), of
which the 11 API functions can be executed by `service_role` only, not by
`anon` or `authenticated`; 2 documents, 2 versions and 4 events; no USAGE
on `braunwork_private` for `anon` or `authenticated`; the four new
`staff_profiles` columns and the guard triggers. Level 3 checks, rolled
back: the level 2 checks again;
`website_get_published()` returns `contact` and `footer`;
`website_admin_list_documents` returns 2 documents; the only errors are
the two expected refusals for `anon`. The staff fingerprint equals the
one from before the first change; no waiting locks.

One hosted difference was noted and has no effect: the shared database
has an event trigger that enables RLS on new tables automatically (not
present in the rehearsal image). W1 enables and forces RLS on its five
tables itself, and the post-checks confirm the result.

**Structure compared with the local tests** (harness export format:
`pg_dump --schema-only` of `public` and `braunwork_private`;
`pg_dumpall --roles-only --no-role-passwords`):

| Stage | Shared schema export | Local schema export |
|---|---|---|
| With Migration A | `3e46f6ab7231be9c…c3c43b2` | `e00f431a…a711365` |
| With the fix | `62d7b0c6ec619f1a…e83d36a3` | `7b9e4879…cd709d` |
| With W1 | `3065c3267dea12b5…2b901571` | `bd8f48e9…15e692` |

The hashes differ, and the reason was checked line by line (with the fix:
the run's `E2_after_fix_schema.sql` against Session 3's `E0_schema.sql`;
with W1: `E3_after_w1_schema.sql` against Session 3's `E2_schema.sql`):
**exactly two lines differ at every stage**, the same two each time. They
are the CHECK constraints `gmail_reply_attempts_subject_check` and
`inquiry_attachments_file_name_check`, which the shared database prints
as `((a AND b) AND c)` (as the baseline file does, lines 1339 and 1453)
and the local replay prints as `(a AND b AND c)`. The meaning is the
same; nothing in Migration A, the fix or W1 touches them. Judged harmless
by Claude Code; **not reviewed by G3**. The runner's comparison with the
local hashes is information only (it reported "no match" at each stage
for this reason) and never a stop condition. Shared roles export:
`36207f56…4362f6` before W1, `2616c78e…31c558` after it; the difference
is the three W1 roles and their three memberships.

**E2 status after the stage:** MG-1 and MG-6 passed on the shared
database; TX-4 passed locally (Session 3). **EX-2 is open**: the
dashboard's "Exposed schemas" must list only `public` and
`graphql_public`. The database carries no such setting that could be
read, so the owner checks it by eye. *(Later that night the owner
confirmed it; see "Acceptance criteria (D-2)".)*

**Not done or unverified.** EX-2 at the time of the stage (confirmed by
the owner later that night; never seen by Claude Code). The Supabase
Backups page. Who applied
Migration A on the shared database and when. The status of the one
confirmation job found there: if it is still `pending`, the worker sends
it once a backend with Gmail connected and the Message-ID domain set
runs against the shared database (unsent jobs expire 30 days after they
were created). None of the 143 residual-risk IDs was run or is counted
as passed, including the hosted ones (EX-4, EX-5, H-T1-H1..H4).
`WEBSITE_CMS_ENABLED` was not changed and no backend was run against the
shared database.

**Evidence (git-ignored, on the owner's PC).**
`tools/shared-db/.out/2026-12-11T18-01-22-133Z-shared/` (the run: one
`phase-P*.json` per phase, the logs, five pairs of exports, the `GO-*`
files with the review notes) and
`tools/shared-db/.out/2026-12-11T17-56-19-952Z-shared/` (the first,
read-only run). Each folder holds `P0_backup.dump`, a copy of real
company data: never read, print, share or commit it.

**State afterwards.** Shared database: Migration A, the last-admin fix
and W1 applied; data unchanged apart from W1's own seeded rows (2
documents, 2 versions, 4 events). Local database: untouched, still at its
baseline (Migration A plus the fix, no W1), stack stopped, no marker.

## Runs on 2026-12-11 (local database only; the shared database was not touched)

| Run (UTC) | Report folder (`tools/offline-db-session/.out/`) | Result |
|---|---|---|
| R0, 02:34 | `2026-12-11T02-34-03-507Z-r0` | **VOID**: P-B after `db reset` failed ("Connection terminated unexpectedly"); cause and fix: "In-process guard made asynchronous". Supabase stopped cleanly; REBUILD-REQUIRED written |
| Rebuild, 03:00 | `2026-12-11T03-00-51-260Z-rebuild` | **PASS**: export = manifest, seed profile 14 tables, no W1 objects; marker cleared. P-B after the reset took 0.1 s (it had exceeded 60 s before the fix) |
| R0, 03:04 | `2026-12-11T03-04-29-443Z-r0` | **PASS**: 43 steps, all OK, no blocker. E_BEFORE_R0 = manifest (evidence); `db reset` exit 0, no download attempt; P-B before and after; Migration A (pinned, COMMIT); E_REBUILD = manifest (`e00f431a…`, `61288d6e…`); seed profile 14 tables; no W1 objects; planned marker written before the reset and cleared; clean stop; watchdog ended on request |
| Session 3, 03:16 | `2026-12-11T03-16-27-268Z-w1tests` | **TESTS FAILED, 62 of 63**: harness, inventory, probes; catalog 17/17, content 2/2, transactions 11/11, operations 10/10, staffAndGuards 9/9, concurrency 6/6, paging 2/2; stack 5 of 6: STACK-0, STACK-1 (W-T1-a, W-C-b, TX-4), STACK-2, RE-8, STACK-A1 passed, **AR-6 failed** (expected BW001, the call succeeded: pre-existing defect, see "Session 3 findings"). Quiet check: busy 0, prepared 0, both services identified; PostgREST 2 idle connections against 1 before the step (a finding under the rule of that day). Rollback, E3 = E0, verified rebuild PASS, marker cleared; not VOID; clean stop; watchdog ended on request |
| Session 4, 03:32 | `2026-12-11T03-32-41-365Z-w1fixtures` | **PASS, 18/18**: harness gate; `faultFixtures` 6/6 (W-T1-j; W-T1-i setup, equivalence, W-T1-i-0 control, W-T1-i-1, W-T1-i-2: exactly BWTXN, nothing left behind); `checkerFixtures` 12/12 (setup, equivalence, W-C-e, W-C-c, W-C-d, CK-6 for all six change functions, CK-4). Rollback, E3 = E0, verified rebuild PASS (export = manifest), marker cleared; every log line OK; clean stop; watchdog ended on request |
| Session 5, 03:41 | `2026-12-11T03-41-16-578Z-w1publish` | **PASS, 13/13** (the D-2 end-to-end publish): harness gate; `publish.w1db.js` PUB-0, P0–P11 all passed (real GoTrue sign-in, real staff and website routes, preview, publish, public content and the frontend loader, BW410 on reuse, restore to the seed, switch off → `data: null` and 503); network audit clean (79 requests, 0 refused, 0 unexpected, no DNS or UDP). Quiet check OK (busy 0, prepared 0, both services identified); PostgREST again 2 idle connections against 1, logged as evidence under the rule changed that morning. Rollback, E3 = E0, verified rebuild PASS, marker cleared; every log line OK; clean stop; watchdog ended on request |
| R0 with the fix (manifest Revision 1), 05:29 | `2026-12-11T05-29-05-449Z-r0` | **PASS**: 45 steps, all OK, no blocker. E_BEFORE_R0 schema `e00f431a…` (evidence only: the database still had Migration A without the fix); `db reset` exit 0, no download attempt; Migration A (pinned, COMMIT); the last-admin fix (pinned `25e98ee1…`, COMMIT, both BWFIX NOTICEs); E_REBUILD = manifest Revision 1 (`7b9e4879…`, `61288d6e…`); seed profile 14 tables; no W1 objects; marker cleared; clean stop; watchdog ended on request |
| Session 3, 05:33 | `2026-12-11T05-33-51-832Z-w1tests` | **VOID (interrupted)**: Windows was shut down at 05:37:32 UTC (13:37 PHT) while the session ran. Before that, harness, inventory, probes, 57/57 database tests and 6/6 stack results (AR-6 included) had passed; no quiet check, no rollback, no rebuild. Not counted |
| Resolve, 12:33 | `2026-12-11T12-33-25-031Z-resolve` | **RESOLVED** (`--resolve-session`, first real use): nothing running; `INTERRUPTED-VOID.json` written into the 05:33 folder; REBUILD-REQUIRED "abnormal" entry |
| Rebuild, 12:35 | `2026-12-11T12-35-09-786Z-rebuild` | **PASS**: 41 steps, all OK; export = manifest; seed profile 14 tables; no W1 objects; marker cleared |
| Session 3, 13:44 | `2026-12-11T13-44-03-389Z-w1tests` | **VOID (false safety stop)**: harness and inventory passed; the step "probes" ended normally, but the step runner reported "output still open after the exit" (a listener-order race, fixed the same evening). No test file had run. Clean stop; REBUILD-REQUIRED written |
| Rebuild, 13:56 | `2026-12-11T13-56-13-872Z-rebuild` | **PASS**: 41 steps, all OK; export = manifest; marker cleared |
| Session 3, 14:00 | `2026-12-11T14-00-01-465Z-w1tests` | **VOID (a protection check could not complete)**: harness, inventory, probes; 57/57 database tests; stack 6/6 (**AR-6 passed**); quiet check OK (PostgREST 2 idle connections against 1: evidence); rollback COMMIT; E3 = E0. Then, 7 s into the final rebuild's `db reset`, the in-process guard's firewall query failed on an overloaded PC; Supabase stopped (exit 0); REBUILD-REQUIRED written. Not counted |
| Rebuild, 14:11 | `2026-12-11T14-11-56-579Z-rebuild` | **PASS**: 41 steps, all OK; export = manifest (`7b9e4879…`, `61288d6e…`); seed profile 14 tables; no W1 objects; marker cleared; clean stop |
| Session 3, 14:19 | `2026-12-11T14-19-29-081Z-w1tests` | **PASS, 63/63** (the run that counts): 116 steps, all OK, no blocker, not VOID. Harness, inventory, probes; catalog 17/17, content 2/2, transactions 11/11, operations 10/10, staffAndGuards 9/9, concurrency 6/6, paging 2/2; stack 6/6: STACK-0, **AR-6** (demote, deactivate, both: BW001, nothing changed), STACK-1 (W-T1-a, W-C-b, TX-4), STACK-2, RE-8, STACK-A1 (ancillary). E0 = manifest (`7b9e4879…`); W1 applied (E2 `bd8f48e9…`); quiet check OK (busy 0, prepared 0, both services identified; PostgREST 2 idle connections against 1: evidence). Rollback COMMIT, E3 = E0; verified rebuild PASS (export = manifest, seed profile 14 tables, no W1 objects); marker cleared; clean stop; watchdog ended on request |

The R0 record in `baselineManifest.mjs` (`r0`) is written after the R0
report has been read step by step: first for the 03:04 R0, then for the
05:29 R0 with the fix, which replaced it when the manifest became
Revision 1. Both were recorded by Claude Code under the owner's full
execution authorization, **not reviewed by G3**. The W1 SQL sessions
(`--w1-tests`, `--w1-fixtures`, `--w1-publish`) pass the manifest gate
while such a record is present. The watchdog's checks averaged 11.4 s per
cycle during the 03:04 R0 (6.8 s during the morning's rebuild; heartbeat
limit 15 s). The laptop was on battery then (45% → 32%), so Sessions 3–5
waited for the charger.

## Step 1: the last-admin fix in the local baseline (2026-12-11, afternoon and evening)

**Owner's approval (2026-12-11):** the fix
(`backend/sql/fix_admin_update_staff_profile_last_admin.sql`) is approved
for the local baseline (Step 1) and, in principle, for the shared database
in the order Migration A, the fix, W1 (Steps 2–4), after read-only
preflight checks there (see `PROJECT_DECISIONS.md`). Everything in this
section is local; the shared database was not touched.

**What changed in the harness (commit `7f1c610`, then `98308e4`):**

- `rebuild.mjs` applies the fix right after Migration A. The file is pinned
  like Migration A (SHA-256 `25e98ee1…`); the step passes only with exit 0,
  last command tag COMMIT and the fix's own preflight and post-check
  NOTICEs.
- `baselineManifest.mjs`, Revision 1: the expected schema hash is now
  `7b9e4879…cd709d` (Migration A plus the fix), derived from the reviewed
  evidence dump with only that function's body changed, not copied from a
  run; the roles hash is unchanged (`61288d6e…`). R0 then had to match it
  independently, and did (table above, 05:29). The R0 record in the
  manifest (`r0`) was written by Claude Code after reading the report step
  by step, under the owner's full execution authorization; **not reviewed
  by G3**.

**Session 3 after the fix: four attempts on 2026-12-11; the fourth
passed.** In all three attempts that reached the tests, all 63 passed,
**AR-6 included** (the demotion and the deactivation of the only active
admin are refused with BW001, nothing changed). Under D-1 a VOID run is
not counted, whatever its tests showed; the fourth attempt ended normally
and is the one that counts.

1. *05:33 UTC, VOID (interrupted).* Windows was shut down (user sign-out,
   then a Fast Startup shutdown at 05:37:32 UTC = 13:37 PHT; Windows event
   log) while the session was between the stack tests and the rollback.
   All 57 database tests and the 6 stack results had passed. Lesson: before
   every local session the owner is told that it starts and asked not to
   shut down or sleep; the charger must be in.
2. *Recovery, first real use of `--resolve-session` (12:33 UTC).* After
   Docker Desktop was started, the Supabase containers came back by
   themselves: the CLI creates them with the restart policy
   `unless-stopped` (read with `docker inspect -f` on that one field; the
   edge runtime has `no`). They listened on 127.0.0.1 and ::1 only and ran
   for about a minute behind both protection layers but without a watchdog,
   until the pinned CLI stopped them (`supabase stop`, exit 0).
   `--resolve-session` then found nothing running: RESOLVED, the old run
   folder got `INTERRUPTED-VOID.json`, REBUILD-REQUIRED got an "abnormal"
   entry. The verified rebuild passed (12:35). **For manual recovery after
   an unclean end:** look for containers right after Docker Desktop has
   started and stop them with the pinned CLI before `--resolve-session`.
3. *13:44 UTC, VOID (false safety stop).* The step "probes" printed
   "PROBES: PASS" and exited 0, but the step runner reported "a process
   started by the step process kept its output open after the step process
   exited". Cause: Node emits the child process's `close` from inside the
   last output stream's own `close`, before the runner's stream listeners
   have run, so `finish()` saw "exited, output still open". The step starts
   no process. Reproduced with the real runner (1 of 30 quiet runs).
   **Fix (`98308e4`):** the `close` handler records both streams as closed
   (`close` on a child process already means "exited and all streams
   closed"). The rule is unchanged: output still open 30 s after the exit,
   or an exit without `close`, is still a SAFETY stop (VOID). New
   regression test with Node's own event order (it failed before the fix);
   the real runner then showed 0 false stops in 260 runs; suite 204/204.
   Decided by Claude Code under the authorization; **not reviewed by G3**.
4. *14:00 UTC, VOID (a protection check could not complete).* Harness,
   inventory, probes, 57/57 database tests, stack 6/6, quiet check, the W1
   rollback (COMMIT) and E3 = E0 all passed. Seven seconds into the final
   rebuild's `db reset`, the in-process guard's firewall query failed
   (PowerShell did not return a result). The PC was overloaded at that
   moment by other work on it (the W1 rollback had just taken 24 s against
   0.3 s in the morning; free memory 2.4 GB at the start). The session
   stopped Supabase (exit 0) and wrote REBUILD-REQUIRED, as designed: a
   check that cannot be completed counts as failed. Nothing in the harness
   was changed for this; the remedy is a calmer PC.

5. *14:19 UTC, PASS, 63/63.* Started only after the other work on the PC
   had finished (4.5 GB of free memory, protection check in 9 s). Details
   in the table above. **AR-6 is covered; E1 is 40 of 40.**

**State afterwards:** the local database is at the baseline (Migration A
plus the fix, no W1; the session's own verified rebuild passed), no marker
is set and Supabase is stopped.

## Session 3 findings (2026-12-11)

### AR-6: pre-existing defect in `admin_update_staff_profile`

- **What failed:** AR-6 calls `admin_update_staff_profile` through PostgREST
  to demote and to deactivate the only active admin and expects BW001 with
  nothing changed. The first call succeeded (no error, `actual: ~`); the
  test stopped there. The tests after it use their own users and passed.
- **Cause (proven):** the function declares a PL/pgSQL variable named
  `current_role`. `CURRENT_ROLE` is a reserved SQL keyword: `SELECT … INTO`
  fills the variable, but in SQL expressions the name means the keyword,
  i.e. the role running the function. The function is SECURITY DEFINER and
  owned by `postgres`, so `IF current_role = 'admin'` compares `'postgres'`
  and is never true; BW001 can never be raised.
- **Proof:** a throwaway PostgreSQL 17.11 container (the pinned image
  `17.11.0.006`, `--network none`, `initdb` in `/tmp`, Unix socket only; not
  the Supabase stack, not the shared database): a NOTICE showed the
  variable as `admin` and the expression `current_role` as `postgres`; the
  original function demoted the only active admin; a copy with only the two
  variables renamed raised BW001 ("At least one active administrator must
  remain") and the row stayed `admin`.
- **Where it comes from:** the function is in the shared database exactly
  like this (`supabase/migrations/20261126000000_baseline_schema.sql`,
  lines 206–283, byte-identical to the reviewed export) and in
  `backend/sql/admin_update_staff_profile.sql`. W1 does not change it.
- **Impact:** the database-level last-admin protection has never worked.
  Still in place: the backend refuses self-demotion and self-deactivation
  (`backend/routes/staff.js`). Not protected: two admins demoting each other,
  or any direct service-role call.
- **No other case:** no other function in the baseline, Migration A or the
  W1 SQL declares a variable or parameter named like a SQL value keyword
  (`current_role`, `current_user`, `session_user`, `user`, `system_user`,
  `current_date`, `current_time`, `current_timestamp`, `localtime`,
  `localtimestamp`, `current_catalog`, `current_schema`; searched 2026-12-11).
- **The test was not changed:** the register rule is "BW001 unchanged";
  reading it as "unchanged from a broken baseline" would hide a real fault.
- **The fix (approved by the owner on 2026-12-11; applied on the local
  baseline by the verified rebuild since then; applied on the shared
  database on 2026-12-12, 02:04 PHT, see "Shared database stage"):**
  `backend/sql/fix_admin_update_staff_profile_last_admin.sql` (SHA-256
  `25e98ee1…de55e9`). One transaction: preflight (runs as `postgres`;
  exactly one such function; body = the known faulty version, SHA-256
  `fdfc9310…c0988` with CR characters ignored; owner, SECURITY DEFINER,
  `search_path`, grants, arguments and result as in the baseline; if the fix
  is already there (`4234e7ed…41ccb`) it stops and changes nothing; reports
  the number of active admins, no names), then `CREATE OR REPLACE` with the
  same text except `current_role` → `v_current_role` and
  `current_is_active` → `v_current_is_active` (8 places on 7 lines; the
  body keeps its CR LF line endings, so the stored text differs only in the
  renames), then post-checks (same object, still one function, body = old
  body with only the renames, owner, grants and every other property
  unchanged). No GRANT, REVOKE, table, row, policy or role change. The
  readable source `backend/sql/admin_update_staff_profile.sql` has the same
  renames, so re-running it cannot bring the fault back.
- **Acceptance:** AR-6 is E1, so W1 cannot be accepted while the fault is
  there (D-2), unless the owner decides otherwise (that would change D-2).
  With the fix, AR-6 passed on 2026-12-11 in the Session 3 run of 14:19
  UTC, which ended normally (and before that in two runs that ended VOID
  and are not counted); see "Step 1".
- **Plan (carried out locally on 2026-12-11, see "Step 1"; the shared part
  is still to come):** the verified rebuild applies the fix right after
  Migration A (pinned like Migration A); the manifest's expected schema
  hash is derived from a reviewed evidence dump with only that function's
  body changed (the roles hash stays), never copied from an R0 export; R0
  must then match it independently; then Session 3 runs again. On the
  shared database: Migration A, then this fix, then W1, each run by the
  user. A test other than AR-6 that fails with BW001 after the fix relied on
  the fault and is a consequence of the fix, not a new problem.

### Quiet check: connection counts (decision 2026-12-11)

- **Rule until 2026-12-11:** after the stack step, PostgREST and GoTrue must
  hold no busy connection, open transaction, lock or prepared transaction
  (otherwise a safety stop: VOID, REBUILD-REQUIRED), and their connection
  counts must be back at or below S0 within 90 s (otherwise a finding,
  TESTS FAILED). "Open points" (STACK step) already said the count could be
  a false finding.
- **Session 3:** PostgREST kept 2 connections against 1 at S0 after the
  90 s wait. Both were `authenticator` from the PostgREST container
  (application `PostgREST 16.5`), idle, outside a transaction, without a
  lock; no prepared transaction; both services identified. The check before
  the rollback was clean, E3 = E0 and the verified rebuild passed.
- **Decision (Claude Code under the owner's full execution authorization;
  not reviewed by G3):** the counts are **evidence only**. The poll still
  waits up to 90 s for them to settle, and a count still above S0 is logged
  as its own OK line and stored as `aboveS0` in the step detail. Unchanged:
  busy, open transaction, granted lock and prepared transaction (safety
  stop), positive identification and "cannot be told apart" (blockers), the
  Auth evidence. Reason: every counted connection must already be
  identified and idle with no transaction or lock, so a higher count shows
  only that a connection pool kept an idle connection; it proves no
  activity, and the count rule never covered activity after the check
  anyway (see the residual-risk note below).
- **Residual risk (unchanged by the decision):** the quiet check is a
  snapshot. A service connection that is idle at the check can become
  active afterwards (for example PostgREST reloading its schema cache after
  the rollback's DDL). The rollback's own checks (E3 = E0) and the verified
  rebuild that ends every session are the protection against that, as
  before.
- **Code:** `tools/offline-db-session/w1stack.mjs` (`settledState`, the
  `aboveS0` evidence); tests in `w1stack.test.mjs` (51/51 on 2026-12-11,
  including a new test: idle extra connections are evidence; a busy or
  locked extra connection is still a safety stop; an extra connection with
  another role is still a blocker). Recorded in `PROJECT_DECISIONS.md`.

## Termination design (implemented and tested 2026-12-11)

Replaces every `taskkill /T` (process trees chosen by parent PID). Design
proposed 2026-12-11 after reading libuv v1.52.1 `src/win/process.c`, Node
v26.13.0 `child_process`/test runner, the .NET `Process` source and the
Microsoft pages; implementation authorized by the owner the same day.

| Place | Now |
|---|---|
| Session, before a stop (`terminateActiveSteps`) | `taskkill /PID <pid>` without `/T` and `/F` (at most 5 s, inside the 5 s grace), then `child.kill()` (TerminateProcess on Node's handle), 10 s |
| Session, time-out / safety stop / failed registration | `child.kill()` only |
| Watchdog helper (`killRecordedStep`) | opens a handle to the PID **first**, then checks that process (start time through the handle within `startedAt − 1 s` … `spawnedAt + 1 s`; Win32_Process row with the same start time, node.exe, session as parent, step file on the command line), then `CloseMainWindow()` (5 s), then `Kill()` on the same handle (10 s); exit verified with `WaitForExit` on that handle; start/exit times returned as evidence |
| End of session (`endWatchdog`) | `watchdog.kill()` on Node's handle, one 10 s wait (no taskkill) |
| The step's child processes | never terminated by the harness: non-detached ones end with the step's libuv job (KILL_ON_JOB_CLOSE); after every abnormal end a **read-only check** (`checkDescendants`) lists processes started under the step that still run (two lists 5 s apart; zero-thread processes count as ended); any survivor, error or time-out is SAFETY → VOID + REBUILD-REQUIRED |
| Runtime | W1 sessions refuse anything but Node v26.13.0 with libuv 1.52.1 |

New record field: `spawnedAt` in the "running" step record. A PID whose
process started after `spawnedAt + 1 s` is a reused PID (the step has
exited); one that started before `startedAt − 1 s` is not this record's
process (not confirmed, nothing terminated). This also fixes the old ±15 s
rule, which could call a slow spawn "exited".

**Static finding (not observed):** the watchdog is started without
`detached`, so it is in the session's job and ends with the session. Its
"session ended" branch is effectively unreachable; after a session crash
nothing stops Supabase automatically. Consistent with P1 and D-1; not
changed (making it detached would be a separate decision). SKILL.md and
the code comments were corrected.

**Not covered (stated, not hidden):** detached children; children of
non-Node programs (libuv's job allows silent breakaway); a child whose job
assignment failed; processes started through services. The read-only check
cannot link a survivor whose whole parent chain has ended; it is not
complete. Backstops: `pipesHeld` (inherited output only), the C2
leftover-process check of the next session, D-1. The graceful phase is in
practice a wait (hidden console processes have no window). `CloseMainWindow`
behaviour on other processes is UNCONFIRMED.

**Tests (2026-12-11, this PC, Node v26.13.0, libuv 1.52.1):**
`node --test --test-concurrency=1 tools/offline-db-session/` with nothing
skipped: **160 passed, 0 failed** (the 25 earlier excluded process tests,
2 new process tests, 133 unit tests). New process tests: a **non-detached
grandchild ended together with the step process** (job model confirmed;
nothing found by the check); a **detached grandchild survived**, the check
reported it after the second list (SAFETY) and the harness terminated
nothing (it ended on its own). Evidence run (throwaway processes): the
session's graceful request was refused, the forced kill ended the step
after 5.0 s, exit confirmed, the check found nothing (1 list); the
watchdog helper confirmed identity through its handle, `CloseMainWindow`
had no effect, `Kill()` ended the process (6.5 s in all), start time inside
the recorded window. Handle and Win32_Process start times agreed to the
millisecond.

## In-process guard made asynchronous (2026-12-11)

**Finding (R0 of 2026-12-11, VOID, `.out/2026-12-11T02-34-03-507Z-r0`):**
right after `db reset`, the P-B connection failed with "Connection
terminated unexpectedly". Cause: the session's in-process guard ran its
PowerShell checks with `spawnSync` from a 5 s `setInterval`. Node
schedules the next run of an interval from the start of the callback; one
online check took about 6–7 s that day, so the next run was already due
whenever one ended and the session's event loop got about one turn per
check. Every database round trip waited for such a turn (one connection
with its SCRAM handshake and the P-B queries took 74–84 s that day, about
5 s on 2026-12-09), and the handshake after the reset exceeded PostgreSQL's
`authentication_timeout` (60 s), so the server closed it. The same
starvation most likely explains the two "P-B connection cut off" attempts
of 2026-12-09 (RAM 98% full then). Not a protection failure: the watchdog
(separate process) was not affected, and the firewall, the Docker setting
and the listeners were checked throughout and passed.

**Fix** (`tools/offline-db-session/guardLoop.mjs`, `run.mjs`): the same
three PowerShell scripts and the same parsing, now run as child processes
the session waits for asynchronously (`runPowerShell`: 30 s time-out, kill
on Node's handle, 1 MiB output limit like `spawnSync`). One check at a
time (`createGuardLoop`): a check starts 5 s after the previous one
started, or at once if that one took longer, so checks run at least as
often as before. Same order (watchdog trip or exit, heartbeat,
protection), same one-shot failure and coordinated stop, same D-1 result
(VOID + REBUILD-REQUIRED). A check that started while Supabase may have been
running always reports its result, also after a stop request;
`finishSession` waits for a running check before the stop. A check error
(e.g. unreadable output) is a failed check (before: an uncaught exception).
Unchanged: the watchdog (its own synchronous loop) and the start-phase
check around `supabase start` (synchronous; nothing else needs the event
loop then). `--check-protection` now also runs the asynchronous form and
needs it to pass.

**Tests:** `guardLoop.test.mjs`, 15 tests. They cover the scheduling rules
(with fake timers) and a real-timer check: a 20 ms timer runs less than
150 ms late during an asynchronous check, and at least 300 ms late with a
400 ms synchronous one, as the old guard did. There are also 5 process
tests for `runCommand`/`runPowerShell` and 3 source checks of the wiring.
Read-only measurement on this PC (2026-12-11): the asynchronous and
synchronous forms gave identical output. The firewall script took
3.3–3.5 s (once 11–12 s, right after an idle period) and the listener
script 1.7–3.0 s. `--check-protection` passed with both forms.

## G3 consolidated remediation, round 2 (2026-12-10): implemented, NOT RUN

Everything in this section was written and unit-tested **without** any
database, Docker, Supabase, R0, `--rebuild`, process experiment or the 25
process-starting unit tests. Nothing was staged, committed or pushed. No
`BASELINE-REFERENCE.json` exists or is created anywhere. Where this section
and older text below disagree, this section is current (older text is kept
as history). **G3 has not approved it. W1 is not accepted.**

### 1. Baseline manifest (replaces trust on first use)

**Mechanism (implemented).** `tools/offline-db-session/baselineManifest.mjs`
holds the only trusted baseline. The trust-on-first-use code
(`BASELINE_REFERENCE_FILE`, `readBaselineReference`, `checkOrRecordBaseline`)
is removed; a unit test checks that no harness file reads or writes
`BASELINE-REFERENCE.json` and that the manifest module only reads files.
No session, rebuild or R0 ever writes or updates the manifest. Since
2026-12-11 the manifest is **REVIEWED**: G3 approved the values below and
the evidence-only `E_BEFORE_R0` behaviour, and the activation (status
`REVIEWED` plus the review record) was made on the owner's instruction the
same day, with the values unchanged. So `--r0` (and `--rebuild`, which also
needs the REBUILD-REQUIRED marker) now pass the manifest gate; every SQL
session (`--w1-tests`, `--w1-fixtures`) still stops before anything starts
until a passing R0 is reviewed and recorded in `r0`. Every manifest change
is a reviewed code change (G3 and the owner), never a runtime step.

Gates (`baselineGate`, before the CLI check, Docker Desktop or the watchdog):

| Mode | Needs |
|---|---|
| `--w1-tests`, `--w1-fixtures` | reviewed manifest, matching inputs, **and** a reviewed R0 record |
| `--rebuild`, `--r0` | reviewed manifest and matching inputs |
| read-only `--online`/`--offline`, `--check-protection`, `--resolve-session` | no manifest gate |

Then, at run time: a W1 session's E0 must equal `expected` (else no SQL);
every rebuild's export must equal `expected` (else the marker stays).

**The E0 evidence (inspected 2026-12-10, file hashing only).** The same
two hashes appear as E0 in five report folders under
`tools/offline-db-session/.out/`:
`2026-12-08T14-01-25-620Z-mg2` (a BLOCKED attempt; its E0 was still taken),
`2026-12-08T18-19-26-172Z-mg2` (MG-2 PASS),
`2026-12-09T09-16-59-072Z-w1tests` (Session 1),
`2026-12-09T09-41-12-610Z-w1tests` (Session 1 re-run) and
`2026-12-09T10-39-04-851Z-w1tests` (Session 2). In the four completed runs E3
equals E0 as well (the `E3_*.sql` dumps were re-hashed too). The dump files re-hash to the recorded values
(`E0_schema.sql` 115776 bytes, `E0_roles.sql` 6707 bytes; header PostgreSQL
17.11, `\restrict w1dryrun`).

- **What the hashes cover:** `pg_dump --schema-only -n public -n
  braunwork_private` (all objects, grants, RLS policies, comments of those
  two schemas) and `pg_dumpall --roles-only --no-role-passwords` (roles,
  attributes, memberships), both with `--restrict-key=w1dryrun` (exactly
  mg2's `E_EXPORT_ARGS`; the manifest asserts this).
- **What they exclude:** `auth`, `storage`, `extensions`, `realtime`,
  `graphql`, `vault` and the other image-owned schemas; extensions
  installed elsewhere; event triggers; publications; database-level
  settings; sequence values; role passwords; all data. These come from the
  Supabase images and CLI (pinned by tag/version, not by digest). The
  committed files create nothing there (checked 2026-12-10). Data is
  checked separately by the rebuild's seed profile.
- **Independence:** none. All five values come from one hand-maintained
  local database (Migration A applied by hand) through the same harness.
  They show it stayed the same, not that it equals what the committed
  files produce. That is what R0 must show.

**Manifest values (approved by G3 on 2026-12-11; in the code and activated,
status `REVIEWED` plus the review record, on 2026-12-11; `r0` still empty).**

| Field | Proposed value | Kind | Source |
|---|---|---|---|
| `expected.schema` | `e00f431a4f4392a9a11bcf0630e5c7e2b64fcc89633d91e76f596ef8ca711365` | dynamic | the five E0 exports above |
| `expected.roles` | `61288d6ef35f9cdd98f9030d03488c307e43ac0730b229bbb3ca24478eada118` | dynamic | the five E0 exports above |
| `supabase/config.toml` | `9cfe4bd6588c8d32344c44932b2e517e91cfa1f238757833facf57fc55bed950` | static, text (CRLF→LF) | working tree = HEAD (`git status` clean) |
| `supabase/roles.sql` | `6f1ab1b156cd238c697a92da9eeed6d366af65d56294e1ccc052e384823c75fe` | static, text | same |
| `supabase/seed.sql` | `29f3c9356c09b263d76fd8703cdb95faf292324b8a4d98e2642ca1c71834113a` | static, text | same |
| `…/20261125235959_local_only_baseline_prepare.sql` | `70d42731d082f6ad3a62ee211838814a066115d894e4dca14888e17e58579597` | static, bytes | same |
| `…/20261126000000_baseline_schema.sql` | `c16470b018798c1751fa91e5822da6a44f511c03620e61caf5b2145a5b53db85` | static, bytes | same; byte-identical to the reviewed shared-DB export |
| `…/20261126000001_local_only_baseline_finish.sql` | `26524935e21a3a077ee5e7a815fdf904e61563fa1be5804d53a627f5a829c265` | static, bytes | same |
| Migration A | refers to the existing pin `MIGRATION_A` (`4e2b0fee…bdf36`) | static, bytes | `rebuild.mjs` (one source of truth) |
| `supabase/migrations/` | exactly the three files above | static | folder listing |
| `machine.postgresVersion` | `17.11.0.006` | machine state (git-ignored `supabase/.temp/postgres-version`) | CLAUDE.md, current file |
| `exports` | `E_EXPORT_ARGS` | static | `mg2.mjs` |
| `r0` | empty until a passing R0 report is reviewed | review record | — |

The text files are LF in the working tree today; hashing them as text
keeps the pin stable if Git converts them. The `.sql` files are `-text` in
`.gitattributes`, so they are hashed as raw bytes.

**Verifiable from committed files (static, every preflight):** the seven
input hashes, the exact migration list, the export commands, the
postgres-version file. **Only a real rebuild can verify (dynamic):** that
`db reset` from those inputs plus Migration A really produces
`expected.schema`/`expected.roles`, the seed profile, and that no W1 object
exists. Not verified at all: the image contents behind the tags.

**R0 (designed and implemented as a route; NOT RUN; its own approval).**
`run.mjs --online --r0`, allowed only with a reviewed manifest, no
REBUILD-REQUIRED marker and no SESSION-IN-PROGRESS marker. In `--r0` and
`--rebuild` the `authenticator` → `service_role` check is read-only
evidence (`report.authenticatorBeforeRebuild`), not a blocker (G3,
2026-12-11): it proves only the path the W1 tests use. No destructive step
uses that connection (`db reset` runs through the pinned CLI against the
local stack, without `--linked`/`--db-url`; Migration A and the exports run
with `docker exec` in `supabase_db_Braunwork`), and P-A and P-B prove the
target before the reset (P-B again after it). After the rebuild, the roles
export compared with `expected.roles` covers the role's attributes and
memberships (not its password). Every other route is unchanged: a failed
connection blocks; a wrong user or role is logged as a failed step. Order: all
preflights → session marker → stack start → export the current database
as `E_BEFORE_R0` (evidence only: does the hand-maintained database match
the proposal?) → marker phase `database-change` → REBUILD-REQUIRED written
as *planned* → the verified rebuild (`db reset` → P-B → Migration A →
export = `expected` → seed profile → no W1 objects) → marker cleared only
if every check passed. Afterwards a reviewer reads the R0 report and, only
if it passed, fills in the `r0` record in a reviewed code change. A
mismatch fails closed: the marker stays, the dumps are kept for a reviewed
diff, and nothing is updated automatically; any new value needs a new
review. After a failed R0 only `--rebuild` may run (same comparison).

**How an incomplete or incorrect baseline is detected.**

| Problem | Detected by | Effect |
|---|---|---|
| Manifest not reviewed / value missing or malformed | `manifestProblems` at preflight | nothing starts |
| A committed input changed (seed, roles, config, migration, Migration A), an extra migration file, wrong postgres image version | `inputProblems` at preflight | nothing starts |
| Proposed hashes do not match what the committed files produce | R0's rebuild comparison | R0 fails, marker stays, reviewed diff needed |
| The hand-maintained local database differs from the manifest | `E_BEFORE_R0` (evidence) and every W1 session's E0 check | session stops before SQL |
| Harmless export noise (e.g. role-membership order or grantor) | R0 / rebuild comparison | fails closed; reviewed diff decides |
| A change inside image-owned schemas, extensions or settings | **not detected** (outside the manifest; stated limitation) | — |
| Wrong data that leaves the structure unchanged | the rebuild's seed profile (unverified expectation until R0) | rebuild fails closed |

### 2. SESSION-IN-PROGRESS marker

`tools/offline-db-session/.out/SESSION-IN-PROGRESS` (`sessionGuards.mjs`,
wired in `run.mjs`; implemented, unit-tested, NOT RUN). It answers "was a
session active?", which REBUILD-REQUIRED alone cannot: a session killed
before its first SQL statement used to leave no trace.

- **Created** exclusively (complete JSON in a temporary file, then a hard
  link into place, which fails with EEXIST if a marker exists) right after
  the read-only preflights (marker checks, leftover processes, manifest) and
  **before** the CLI check, Docker Desktop, the watchdog or
  `supabase start`. Two sessions can never both own it.
- **Phases** (forward only, only by the run that created it, each written
  atomically **before** its action): `preflight` → `stack-start` (before
  `supabase start`) → `database-change` (before the first SQL statement of
  a W1 session, together with the planned REBUILD-REQUIRED marker; before
  `db reset` in `--rebuild`/`--r0`).
- **Cleared** only at the completed end: the final report is first written
  atomically, the watchdog's exit is confirmed, and Supabase is stopped and
  verified (no listeners, no containers; a failed `docker ps` never counts
  as clean). Then it is moved into the run folder as
  `SESSION-IN-PROGRESS.completed.json` (kept as evidence). If any condition
  fails it stays. A marker that is missing, unreadable or another run's at
  the end is a SAFETY blocker (and VOID with REBUILD-REQUIRED if Supabase
  ever started).
- **Read fail-closed:** any error other than "no such file" counts as
  present; malformed content counts as present and, for recovery, as the
  worst phase (`database-change`).
- **An interrupted run is never PASS:** `report.json` is rewritten after
  every step with `result: "RUNNING"`; the real result is written only at
  the end, atomically, just before the marker is cleared. A kill in that
  last gap can leave a final result in `report.json` while the marker
  stays. Rule (invariant): **a PASS counts only if
  `SESSION-IN-PROGRESS.completed.json` is in the same run folder.** The
  resolve route also adds `INTERRUPTED-VOID.json` to the interrupted run's
  folder.

State transitions:

| From | Event | To |
|---|---|---|
| none | preflights pass | `preflight` (created) |
| `preflight` | before `supabase start` | `stack-start` |
| `stack-start` | before the first SQL / `db reset` | `database-change` (+ REBUILD-REQUIRED planned) |
| any | completed end, all conditions met | moved to `…completed.json` |
| any | killed / crashed / condition not met | stays |
| stays | `--resolve-session`, nothing running | moved to `…resolved.json`; REBUILD-REQUIRED written if phase ≥ `stack-start` or unreadable; `INTERRUPTED-VOID.json` in the old run folder |
| stays | `--resolve-session`, something still running or unknown | stays; BLOCKED; manual recovery with the owner's approval |

**`--resolve-session`** (its own approval; takes no other flag): read-only
`Win32_Process` listing, `docker info`/`docker ps`, listeners on
54321–54327. It never starts Docker Desktop, never stops Supabase and never
terminates anything. If Docker cannot be queried, a container or listener
is left, or a leftover/ambiguous process exists, it reports BLOCKED: the
owner stops things by hand first (separately approved). Why phase ≥
`stack-start` already needs a rebuild: `supabase start` itself may have
created or changed the database before the kill.

Precedence (all checked before anything starts):

| Situation | `--check-protection` | `--resolve-session` | `--rebuild` | `--r0` | `--w1-tests`/`--w1-fixtures`, read-only runs |
|---|---|---|---|---|---|
| no markers | runs | refused (nothing to resolve) | refused (nothing to rebuild) | allowed* | allowed* |
| SESSION-IN-PROGRESS only | runs, shows it | allowed | refused | refused | refused |
| REBUILD-REQUIRED only | runs, shows it | refused | allowed* | refused | refused |
| both | runs, shows both | allowed (resolve first) | refused | refused | refused |

\* subject to the manifest gate above. Resolving never clears
REBUILD-REQUIRED; only a passing rebuild does.

### 3. Double hard kill and `--mg2`

- **Covered window:** the session marker exists from before anything can
  start until the verified end, so a hard kill of both processes at any
  moment (including the gap before the first SQL statement, previously
  untracked) leaves it. In the `database-change` phase the planned
  REBUILD-REQUIRED is also written; the phase is recorded first, so a kill
  between the two still leads to REBUILD-REQUIRED through the resolve
  route. Before the marker exists, only read-only checks have run.
- **Not claimed:** automatic crash recovery. A killed run needs
  `--resolve-session` and then (from `stack-start` on) `--rebuild`, each
  separately approved, and possibly manual stopping of containers.
- **`--mg2` retired.** `--w1-tests` runs the complete MG-2 sequence
  (E0/D0, diagnostic and migration dry runs, apply + V1–V5, rollback dry
  run, rollback, E3 = E0) plus the tests and the verified rebuild, so `--mg2`
  had no remaining purpose. It is refused with a clear message, alone or
  combined. `--w1-tests` remains the authorized route for these tests (and
  `--w1-fixtures` for Session 4), each run separately approved; both run
  online only, with the two-layer protection. Consequence (recorded in
  `PROJECT_DECISIONS.md`): the offline (Airplane mode) fallback is now used
  only for the read-only preflight; no database-changing run uses it. `mg2.mjs` stays as the module the W1 sessions
  use.

### 4. C2 process preflight: review findings

Reviewed the three checks (before anything starts; after the watchdog gate
right before `supabase start`; right before the first SQL statement).
Gaps found and closed (all fail closed, nothing is ever terminated):
- host `pg_dump`, `pg_dumpall`, `pg_restore` were not listed (only `psql`):
  added to `CANDIDATE_NAMES`, classified ambiguous;
- `docker exec` into another container, or by container ID, was unrelated:
  now ambiguous; any other docker command naming `supabase_db` or port
  54322 (e.g. `docker run … psql -p 54322`, `docker logs`) is ambiguous;
- `node … server.js` (the Braunwork backend, which may hold local keys and
  write through PostgREST) was unrelated: now ambiguous;
- relative-path starts with the new flags (`--w1-fixtures`, `--r0`,
  `--resolve-session`) are now recognised.

Mitigation for the gap after the last check (record only, not pass/fail
until a first run shows the normal set): right before the first SQL
statement the session records every client backend in `pg_stat_activity`
(user, application name, address, state) in `report.clientsBeforeFirstSql`.

Limitations that cannot be removed with a process snapshot: a client of
any other program name (GUI database tools, other runtimes); anything that
reaches PostgREST on 54321 with the well-known local keys; a process that
starts after the last check (the session marker and the planned
REBUILD-REQUIRED make any such run VOID-safe, they do not prevent it).

### 5. D-3 implementation (written, pinned; run and passed in Session 4, 2026-12-11, 18/18)

- `backend/test-db/w1/fixtureSource.js` (pure helpers) and
  `backend/test-db/w1/faultFixtures.w1db.js` (Session 4 only), both pinned
  in `w1tests.mjs` (`1a2b1a35…c041b` and `9dfcefc4…6621`); new plan
  `W1_FIXTURE_PLAN` = harness gate + `faultFixtures`, run by
  `run.mjs --online --w1-fixtures` (MG-2 sequence → plan → W1 rollback →
  verified rebuild). No other pin, SQL hash or plan changed.
- **W-T1-j:** each of the six change functions' `prosrc` equals its body in
  the pinned migration file, and every `EXCEPTION` keyword outside comments,
  literals and dollar quotes is part of `RAISE EXCEPTION`. Database-free
  check on the file today: all 32 functions in the migration pass.
  W-T1-j is approved by D-3 but kept outside the 187-ID register.
- **Fixtures:** scratch schema `w1_fault_fixture` (throwaway table created
  and committed first), three copies of `website_save_draft` created with
  the real header, granted like the real one and moved to
  `braunwork_website_editor` with the migration's temporary-access
  technique (membership checked before and after). **Equivalence** is
  checked on the catalog before any call: body = real body plus exactly one
  line after `-- P0` (none for the control); language, SECURITY DEFINER,
  volatility, strict, leakproof, parallel, `proconfig`, argument names,
  modes and types, result type, owner and ACL equal the real function.
- **Expected outcomes:** W-T1-i-0 (known-good control, outside the
  register) succeeds with the real result keys and exactly one registry row
  `website_save_draft`; otherwise both fault results are invalid.
  W-T1-i-1 (`pg_current_xact_id()` first) and W-T1-i-2 (one INSERT into the
  throwaway table first) end with exactly `BWTXN`, no registry row for the
  request, W1 row counts and draft revision unchanged, throwaway table
  empty. Cleanup: `DROP SCHEMA … CASCADE`, then the editor owns exactly the
  migration's 8 functions and the membership is unchanged; a failed cleanup
  makes the W1 rollback fail → VOID + REBUILD-REQUIRED.
- **Written 2026-12-11 (full execution authorization; pinned; run and
  passed in Session 4, 12/12):** CK-4, CK-6, W-C-c, W-C-d (CK-3 merged), W-C-e (CK-2 merged) in
  `checkerFixtures.w1db.js` with the fixture builder `checkerFixtureSource.js`,
  run in the Session 4 plan after `faultFixtures.w1db.js`. Scratch schema
  `w1_checker_fixture` with copies of the six change functions, each with
  one cut, owned by the real owner role (the migration's temporary-access
  technique; membership checked before and after); a catalog equivalence
  check first (each fixture equals its real function except for its cut),
  and all results count only if it passed. Every call runs in an explicit
  transaction ending in ROLLBACK or a failed COMMIT (no W1 row written).
  Pass: `BWAUD` with the checker's own message ("Website operation
  incomplete or inconsistent."): W-C-e from the call (save without P1);
  W-C-c from the call (no document UPDATE); W-C-d at COMMIT (like W-C-c
  without P5); CK-6 for each of the six functions with P3 and P4 cut out.
  CK-4 (a valid save, then an extra version insert in the same
  transaction): the guards refuse that write first (`42501` from G2,
  recorded as evidence), so the checker is reached only with G2 disabled
  inside the doomed transaction (rolled back with it; all 22 W1 triggers
  are checked to be `ENABLE ALWAYS` again). This reading is recorded in
  `PROJECT_DECISIONS.md` for G3. Every case also checks: no registry row
  for its request, W1 row counts and the draft revision unchanged. Unit
  tests: `tools/offline-db-session/checkerFixtures.test.mjs`.

### 6. Session 5: end-to-end publish (written 2026-12-11; run and passed 2026-12-11, 13/13; see "Session 5 written" below for the code)

**Goal (D-2):** one end-to-end publish through the real HTTP routes:
`requireAuth` with a real local GoTrue session → `/api/admin/website`
router → `websiteContentStore` → PostgREST → W1 functions, then the public
`GET /api/website/content` and the frontend's own loader.

**Route (implemented 2026-12-11):** `run.mjs --online --w1-publish`, plan
`W1_PUBLISH_PLAN` = harness gate + one `stack` step
`backend/test-db/w1/publish.w1db.js`, run through the
existing `w1stack.mjs` (keys in memory over IPC, guarded fetch, socket
audit, random test port, redaction; no new key handling). Same session
frame: markers, MG-2 sequence, W1 rollback, verified rebuild.

**Session 5 written (2026-12-11, owner's full execution authorization):**

- `publish.w1db.js` (13 tests: PUB-0 preflight, P0–P10 = the end-to-end
  publish, P11 evidence; P11 always runs, every other test is skipped
  when its prerequisite did not pass, and a skip is never read as a pass).
  The users are `w1-test-<run>-stack-pub-a-…@example.test` and
  `…-pub-s-…@example.test` (the guard only admits this run's
  `w1-test-<run>-stack-` addresses; `@example.invalid` in the table below
  was the design wording). P10 uses the same app: the two website routers
  are mounted a second time with the switch off under `/disabled`. The
  frontend loader (`loadSiteContent`) runs through the guarded fetch in P7,
  P9 and P10. Tokens and passwords stay in memory; the only diagnostics are
  the port owners and the P11 evidence (statuses, request IDs, counts,
  events).
- Guard profile `publish` in `stackHelpers.js` (the `stack` profile is
  unchanged): exactly the Kong requests of the routes (requireAuth,
  loadWebsiteAccess, the store's six change functions with the next issued
  request ID and the two read functions) and of the test's setup, and the
  test app's own routes (Contact only, website access only for this run's
  users, `enabled: true` only; public calls with `Accept` only). No invite,
  user read or deletion, mail catcher or upsert.
- `w1stack.mjs`: `STEP_TESTS` holds the expected tests of each stack step
  (`stack`: the six of `stack.w1db.js`; `publish`: these 13); a stack step
  without an entry is a blocker and never starts. `w1tests.mjs`:
  `W1_PUBLISH_PLAN`, `W1_PLANS` (the only plans `runW1Tests` accepts),
  `--w1-publish`, new pins for `publish.w1db.js`, `websiteAdmin.js`,
  `websitePublic.js`, `websiteCreatorLabels.js`, a re-pin of
  `stackHelpers.js`, and `express-rate-limit` 8.7.4 as a checked package.
  `run.mjs` and `sessionGuards.mjs` (C2) know the new flag. The SQL hashes
  and every other pin are unchanged.
- Database-free tests: `tools/offline-db-session/publish.test.mjs` (plan,
  arguments, wiring, C2, the expected test list, the step with fake
  operations, the guard's publish profile allowed/refused lists, a replay
  of the whole P0–P10 request sequence through the real routers, clients,
  middleware, store and frontend loader against a fake Kong behind the
  guard, the file inventory and its import graph).

**Prerequisites:** G3 approval of this design and of its code and pins;
manifest reviewed and R0 passed and recorded; Sessions 3 and 4 PASS (they
prove the functions and the STACK path first); no markers;
`--check-protection` ok; about 5.5 GB RAM free; the owner's approval.

**Operations** (one test file, in order; a failed step skips the steps that
depend on it; no change is ever retried):

| # | Operation | Expected |
|---|---|---|
| P0 | Create fake admin A and staff S (local GoTrue admin API, `@example.invalid`, run tag), sign both in (tokens in memory only); mount the real staff, website-admin (`enabled: true`) and website-public routers in the test's Express app | 200s; S granted website access through the real `PUT /api/admin/staff/:id/website-access` |
| P1 | `GET /api/website/content` | 200; published seed Contact/Footer; snapshot kept |
| P2 | S: `GET …/documents/contact`, then `PUT …/documents/contact/draft` with a changed fake field | 200, revision +1; public read unchanged |
| P3 | S: `POST …/contact/preview` | 403 (admin only); nothing changed |
| P4 | A: `PUT …/contact/draft` with `confirm_fields` = the unconfirmed fields | 200; no unconfirmed fields |
| P5 | A: `POST …/contact/preview` | 200; 43-character token, `expires_at`; token never in output |
| P6 | A: `POST …/contact/publish` with the token | 200; published version = draft version; one registry row per request; events recorded |
| P7 | `GET /api/website/content`; frontend `normalizeSiteContent` on the body | 200, `Cache-Control: public, max-age=60`; Contact = the change, Footer unchanged; the loader yields the same values the Contact section and Footer render |
| P8 | A: publish again with the same token | 410 (BW410, as mapped in `websiteCms.js`; calibrated by STACK-2); nothing changed |
| P9 | A: restore the seed version, preview, publish | public content equals the P1 snapshot again |
| P10 | A second app with `enabled: false` | public `data: null` (site falls back to built-in content); admin route 503 `WEBSITE_CMS_DISABLED` |
| P11 | Evidence | statuses, request IDs, row counts before/after, event actions; redaction scan clean |

**Not in the minimum:** a real browser rendering against the real backend
(starts a browser and Vite; needs its own approval). The minimum uses the
frontend's loader function instead.

**Failure handling:** an assertion failure is TESTS FAILED (a finding); the
session still runs the W1 rollback and the verified rebuild. Any safety
event (guard or watchdog trip, redaction hit, socket-audit refusal,
unproven Auth row, unconfirmed step exit) is VOID with REBUILD-REQUIRED.

**Rollback and rebuild:** always the W1 rollback (E3 = E0) and the
verified rebuild (D-5); the Auth rows of A and S are evidence only and are
removed by the rebuild (C3).

**Evidence for acceptance:** `report.json` PASS **and**
`SESSION-IN-PROGRESS.completed.json` in the same run folder (this applies
to Sessions 3 and 4 and R0 as well); the publish step's TAP
output with P0–P11 passing; the evidence file; rebuild verified; stack
stopped; both markers cleared; backend/frontend tests, lint and build on
that commit.

### 7. Tests run on 2026-12-10/11 (database-free only; final full run 2026-12-11)

`node --test --test-isolation=none` per file, no child processes, servers,
sockets or services: `baselineManifest` 6/6 (new), `d3` 11/11 (new;
includes static checks that the editor role owns exactly 8 functions in the
pinned migration and that the run code has nothing specific to the Session
3 plan),
`localPaths` 12/12, `rebuild` 13/13, `sessionGuards` 17/17 (rewritten for
the marker, manifest and C2), `tripGate` 7/7, `w1tests` 29/29 and
`w1stack` 31/31 with the 25 process-starting tests excluded (7 in
`w1tests.test.mjs`, 18 in `w1stack.test.mjs`): **126 passed, 0 failed**.
The 25 excluded tests remain **unverified**. Also: `npx eslint
tools/offline-db-session backend/test-db/w1`, `npm run lint`, `node --check`
on every harness module, `git diff --check`: all clean. SQL hashes
unchanged (`114ea0a9…`, `7166d932…`, Migration A `4e2b0fee…`); the STACK
pins unchanged; `pending.w1db.js` still lists 187 TODOs.

### 8. Runtime approvals still required (each separately; none given)

*Superseded on 2026-12-11 by the owner's full execution authorization
(process tests, R0, rebuilds and Sessions 3–5 without routine approvals).
Status: 3 done (whole suite 200/200); 4 done (R0 PASS, recorded, not
G3-reviewed); 5 run (TESTS FAILED, AR-6); 6 run (PASS 18/18); 7 see the
"Runs on 2026-12-11" table; 2 done (G3 approved the manifest values,
activated with the review record of 2026-12-11); 1 is not recorded as a
separate G3 verdict. The list below is kept as written.*

1. A new **G3 review** of round 2 (this section and the code).
2. The manifest review: G3 and the owner confirm or reject the proposed
   values above; then a reviewed code change fills them in.
3. Permission to run the 25 process-starting unit tests.
4. **R0** (`run.mjs --online --r0`); then the review that records it.
5. **Session 3** (`--w1-tests`, expected 63/63).
6. **Session 4** (`--w1-fixtures`), after CK-4, CK-6, W-C-c..e are written
   and reviewed.
7. **Session 5**, after its code is written and reviewed.
8. `--resolve-session` and `--rebuild`, only if a run leaves a marker.
9. Before each: about 5.5 GB RAM free; `--check-protection` ok.


## Final G3 verdict, fail-safe model and acceptance (2026-12-10)

### G3 history

| Date | Review | Verdict |
|---|---|---|
| 2026-12-09 | G3 of the STACK step (G2) | NOT APPROVED (6 must-fix items) → G2 remediation |
| 2026-12-09 | Consolidated G3 | DO NOT APPROVE (B1, B2, C1–C4) → consolidated remediation |
| 2026-12-09 | G3 follow-up | Sequential termination approved (terminate → verify exit → stop) |
| 2026-12-10 | Final G3 (after the 8-part evidence package) | **NOT APPROVED.** Architectural blockers **P1** (watchdog survival after the session process dies), **P2** (containment of the test process tree; silent nested breakaway), **P3** (database quiescence, separate from P1/P2); plus the Auth cleanup findings (mixed audit entries, the R5 cascade event, no connect/close timeout, the watchdog not waiting for the cleanup `COMMIT`) |
| 2026-12-10 | W1 consolidated safety review (Claude) | Proposed replacing "prove automatic recovery" with "fail safe" (D-1 to D-5); this differs from the G3 reviewer's recommendation (run P1/P2 experiments first) |
| 2026-12-10 | Owner decision | **D-1 to D-5 approved** (`PROJECT_DECISIONS.md`) |

The consolidated implementation below **awaits a new G3 review**. G3 is not
approved; Sessions 3, 4 and 5 are not authorized.

### Approved decisions D-1 to D-5 (owner, 2026-12-10)

- **D-1 Recovery model: fail safe.** Any abnormal run is **VOID**. A
  permanent `REBUILD-REQUIRED` marker blocks every later ordinary session.
  After an abnormal or uncertain outcome nothing is claimed as cleaned up or
  restored. A verified rebuild is required before another session; manual
  intervention may be needed. **Automatic crash recovery is not guaranteed
  and not claimed.** This replaces the requirement to prove automatic
  recovery through the P1/P2 experiments.
- **D-2 Acceptance scope:** all 40 E1 checks + TX-4 + one end-to-end publish
  test. The other 143 register IDs (98 Important + 45 Optional) go into the
  residual-risk register below; none is silently marked as passed.
- **D-3 W-T1-h:** the full lock-witness proof is replaced by the two
  W-T1-i fault fixtures, W-T1-j (source inspection of the six change
  functions for `EXCEPTION`) and the existing TX coverage. The lock-witness
  proof moves to the Important residual group.
- **D-4 Confirmed (checked against the source on 2026-12-10):** keys over
  the Node IPC channel, not fd 3 (`w1stack.mjs`, `stackHelpers.js`); time
  limits 5 s graceful / 10 s forced (`TERMINATE_GRACE_MS`,
  `TERMINATE_FORCE_MS` in `w1tests.mjs`) / 30 s held pipes (`PIPE_WAIT_MS`)
  / 10 s starting wait (`STARTING_WAIT_MS` in `tripGate.mjs`); the first
  process to create `supabase-stop.json` owns the stop and the other side
  runs one fallback stop (`claimStop` / `coordinatedStop` in `run.mjs`); an
  unconfirmed process exit is a SAFETY blocker, the session is VOID and
  REBUILD-REQUIRED, and Supabase is still stopped. No process experiments
  were added to validate these.
- **D-5 Rebuild:** the verified rebuild is the standard end of Sessions 3
  and 4. The marker is removed only after every rebuild check passes.

### Recovery model as implemented (C1–C4)

**C1 — permanent marker** `tools/offline-db-session/.out/REBUILD-REQUIRED`
(`sessionGuards.mjs`; outside every per-run folder; never moved aside as a
stale file):
- written atomically (temporary file, then rename), always **before** the
  Supabase stop: by the watchdog right after it commits a trip (before it
  reads the step record or claims the stop); by the session before an
  abnormal stop and again after the step-process termination if new SAFETY
  blockers came up; at the end of the session whenever Supabase was started
  and there is any blocker (this covers MG-2 failures and timeouts, a failed
  rollback, a failed rebuild, unconfirmed exits and any other blocker);
- `--mg2` and `--w1-tests` write it as **planned** right after E0, the
  baseline-reference check and the last leftover-process check, before
  their first SQL statement (`afterBaseline` in `run.mjs`; moved there and
  extended to `--mg2` on 2026-12-10, G3 follow-up), so a hard kill of both
  processes at any moment the database can have been changed still leaves
  it. Consequence: every `--mg2` run now also needs an approved `--rebuild`
  afterwards (plain `--mg2` is superseded by `--w1-tests`; retiring it is
  proposed, not done);
- entries are only appended (`firstAt` is kept); an unreadable marker counts
  as present (fail closed); a failed write is a SAFETY blocker;
- while it exists, the preflight refuses every session except
  `run.mjs --online --rebuild`; `--rebuild` without the marker is refused
  too; `--check-protection` only shows it;
- it stays after a failed or uncertain rebuild; only a rebuild whose checks
  all pass "clears" it, by renaming it to
  `REBUILD-REQUIRED.cleared-<time>.json` (kept as evidence).

**C2 — leftover-process check** (`sessionGuards.mjs`, `run.mjs`; tightened
2026-12-10, G3 follow-up). Run three times: before Docker, images, the
watchdog or any start; again after the watchdog start gate, right before
`supabase start`; and again right before the first SQL statement (this
run's own watchdog excluded). One read-only `Get-CimInstance Win32_Process`
query lists `node.exe`, `docker.exe`, `psql.exe`, `supabase.exe` and
`supabase-go.exe` (`CANDIDATE_NAMES`). Two kinds of hit, both blockers:
- **owned** (exact forms only): node running
  `tools/offline-db-session/run.mjs` (session or watchdog), a
  `backend/test-db/w1/*.w1db.js` file, a `backend/test-db/w1/scripts/*.mjs`
  script (harness, inventory, probes; missed before) or a Migration A
  `backend/test-db/*.localdb.js` test; `docker exec` into
  `supabase_db_Braunwork` running `psql`, `pg_dump` or `pg_dumpall`;
- **ambiguous** (cannot be proven ours or unrelated; fail closed): a
  command line that cannot be read; node naming `offline-db-session`,
  `test-db/`, `.w1db.js` or `.localdb.js` in any other form (relative path,
  glob such as `npm run test:db:w1`, another folder's copy, `run.mjs.bak`,
  the harness unit tests); a bare `run.mjs` with this harness's flags (a
  relative start); `docker exec` into `supabase_db_Braunwork` with any
  other command; any Supabase CLI process (a start, stop or `db reset` may
  still run); any `psql` on the host. *(Before the follow-up these forms
  were treated as unrelated, which could let a real leftover pass.)*

A failed listing blocks. The session's own PID and its parent are
excluded. **Nothing is ever terminated**; the blocker names each process.
Also new: a Supabase container that is already **running** before the
session (for example after both processes of an earlier session were
killed) blocks before the watchdog starts (`docker ps`; a failed query
blocks too); nothing is started or stopped. Limits: each check is a
snapshot (a process started after the last check, while SQL runs, is not
seen; one can also start between the check and the next step); programs
outside the five names (for example a GUI database client or a host
`pg_dump.exe`) are not listed; over-strict blocks are possible (the
harness unit tests running at the same time, an elevated process whose
command line cannot be read). Static check (not run): during a normal run the harness
itself starts no listed program while a re-check runs (the watchdog
starts only PowerShell; `supabase stop` only after a trip; `supabase
start` has exited before the SQL re-check). That a finished `supabase
start` leaves no CLI process behind is unverified until the first run.

**C3 — STACK Auth cleanup removed** (`w1stack.mjs`): no Auth rows are
deleted and no Auth snapshot is compared. After the test the session only
reads (read-only) the new Auth users and audit entries as evidence; a new
row that cannot be proven to belong to this run is still a blocker. The
leftover fake `w1-test-…` logins are evidence only, removed by the
rebuild. A session with the STACK step ends:
1. reviewed W1 rollback (MG-2 step 4);
2. E3 = E0 and the schema restored (V1 and "no W1 roles" still checked);
   D4 is recorded as evidence only, **D4 = D0 is not claimed**;
3. verified rebuild (`rebuild.mjs`): Migration A file pin → pinned
   `supabase db reset` (exit 0, no download attempt, every port listening
   on 127.0.0.1/::1 only afterwards) → P-B markers (seed login, local-only
   migrations) → Migration A applied with `psql` (last tag `COMMIT`) →
4. schema + roles export (the same commands as E0) equal to this session's
   E0;
5. seed-data profile equal to a fresh seed (key lists of the seeded tables
   from `supabase/seed.sql` and the trigger-derived assignee directory;
   every other table in `public` and `braunwork_private` empty);
6. P-B markers (step 3, and again on every read-only connection);
7. no W1 objects (no `braunwork_website_*` role, membership, W1 table or
   function; `staff_profiles` columns = F1);

then the marker is cleared. Any failure is a blocker: the marker stays, the
session is VOID, nothing is retried.

**C4 — VOID reporting:** results are now **VOID** (any abnormal outcome
after Supabase started: trip, SAFETY, any blocker; never PASS), **BLOCKED**
(stopped before Supabase started), **TESTS FAILED** (failing tests,
everything else clean, rebuild verified) and **PASS**. The watchdog's trip
record (`watchdog-tripped.json`) is written atomically and carries
`result: "VOID"` and `rebuildMarker: "written"` (or the write error). The
removed cleanup phase is now an invalid step-record phase (nothing is
terminated for it).

**Standalone rebuild route** (`run.mjs --online --rebuild`, only while the
marker exists, needs its own approval): all the usual protections and
preflights; the database state before the rebuild is recorded as evidence,
not a blocker; then the same verified rebuild, compared with the recorded
baseline reference `tools/offline-db-session/.out/BASELINE-REFERENCE.json`
(schema and roles hashes plus the Migration A hash). That reference is
written by the first `--mg2` or `--w1-tests` session after its E0; every
later session's E0 must equal it before any SQL runs (trust on first use;
see "Baseline bootstrap" for why this is not enough and the proposed
replacement). **Without a valid reference the route stops in its
preflight, before Docker, the watchdog or Supabase start anything
(BLOCKED; the marker stays; manual intervention).** *(Before the G3
follow-up of 2026-12-10 it started Supabase first and then stopped as
VOID.)*

**What is not claimed:** automatic crash recovery; that the watchdog
survives the session's death (P1); that every process the tests start is
contained (P2); that the database is quiescent after an abnormal end (P3).
These are accepted limitations of a disposable local test database (fake
seed data, 127.0.0.1 only, firewall Block rules and Docker "Localhost only"
checked on every run). A watchdog trip before Supabase started still
writes the marker (over-strict, fail safe).

**Double hard kill** (the session and the watchdog both killed outright;
G3 follow-up, 2026-12-10). Before the follow-up, plain `--mg2` never wrote
a planned marker, so a double kill during its SQL left a possibly changed
database with **no marker**, contrary to D-1. Now:
- from the planned marker on (after E0, before the first SQL statement)
  the marker exists for `--mg2` and `--w1-tests`, so it covers every moment
  the database can have been changed; `--rebuild` already requires the
  marker and clears it only at the very end;
- **before** that point no marker is written. The database has only been
  read (P-B, preflight, the `authenticator` check, E0, D0). The stack may
  be left running: the next session now refuses that (running-container
  check, nothing stopped). The run has no `report.json`, or one without a
  result; **such a run must be read as VOID**. This is the remaining,
  stated limitation: D-1's "VOID" is then established by the missing
  report, not by a marker;
- P3 is unchanged: a `psql` or `db reset` inside the container may go on
  after its Windows client is killed; the marker already exists then;
- after a double kill with the stack still running, **every** route,
  `--rebuild` included, is refused by the running-container check:
  recovery always starts with a manual stop (`supabase stop` with the
  pinned CLI), approved by the owner, then `--rebuild` if the marker
  exists.

Why the marker is not written earlier (for example before `supabase
start`): then every preflight failure would leave a marker before any
baseline reference exists, which is the bootstrap deadlock below. Why not
later: the window before the first SQL statement would grow. **Option for
the owner and G3 (proposed, not built):** a separate "session in progress"
file written before anything starts and removed only after `report.json`
has a result; the next preflight refuses while a stale one exists and
labels that run VOID; clearing it is a manual, approved step (no rebuild
needed if no SQL ran). That would close the window without the deadlock.

**Baseline bootstrap (G3 follow-up, 2026-12-10; decision pending, not
implemented).** State on 2026-12-10: neither `BASELINE-REFERENCE.json` nor
`REBUILD-REQUIRED` exists (checked by listing only; not created).

*Trace.* The reference is written only by `checkOrRecordBaseline` in
`afterBaseline`, after a session's E0 (trust on first use). The marker can
come earlier: the watchdog writes it on any trip after it has started
(even before `supabase start`), and the session writes it at the end
whenever Supabase was started and there is any blocker (a failed
`supabase start`, a listener, P-A or P-B failure, the read-only preflight,
the `authenticator` check; the RAM-related start-gate and P-B failures of
two Session 1 attempts are examples). If the first session after this
change ends that way, the marker exists and no reference does: ordinary
sessions are refused by the marker, and `--rebuild` now stops in its
preflight before anything starts (BLOCKED, marker kept). *(Before the
follow-up it started Supabase, found no reference, and ended VOID with
another marker entry.)* Nothing automatic can get out of this state: it
is the D-1 "manual intervention" case.

*The candidate hashes.* schema `e00f431a4f4392a9a11bcf0630e5c7e2b64fcc89633d91e76f596ef8ca711365`,
roles `61288d6ef35f9cdd98f9030d03488c307e43ac0730b229bbb3ca24478eada118`.
- **Verifiable:** yes. They were E0 and E3 in the MG-2 run of 2026-12-08
  and in Sessions 1, 1 re-run and 2 of 2026-12-09; the dump files
  (`E0_schema.sql`, 115776 bytes; `E0_roles.sql`, 6707 bytes) are kept in
  those four report folders and re-hash to these values (file hashing
  only, 2026-12-10); the recorded export commands are the same as
  `E_EXPORT_ARGS` (`pg_dump --schema-only -n public -n braunwork_private`,
  `pg_dumpall --roles-only --no-role-passwords`, both with
  `--restrict-key=w1dryrun`).
- **Complete:** no. They cover the structure of `public` and
  `braunwork_private` and the roles (without passwords) only: not the
  `auth`, `storage` or other schemas, extensions installed elsewhere, event
  triggers, database settings or any data (data is checked separately by
  the rebuild's seed profile).
- **Independent:** no. All five values come from the same hand-maintained
  local database (Migration A applied by hand with `psql`) through the
  same harness. They show the database stayed the same across those runs,
  not that it equals what the committed files (baseline, local-only
  migrations, seed, Migration A) produce.

So copying them into the reference (the earlier "option (a)") would make
the rebuild trust one unverified source. **Proposed mechanism (needs the
owner's and G3's decision; not written):**
1. Pin the expected schema, roles and Migration A hashes in reviewed code,
   like the SQL pins, with their provenance (the four reports).
2. Remove trust on first use: sessions never write a reference; a
   session's E0 must equal the pin, otherwise it stops before any SQL.
3. Allow one `--rebuild` **without** a marker as a first verification run
   ("R0", its own approval, before Session 3): built only from committed
   files (`db reset` → Migration A), compared with the pin. It passes only
   if both sources agree. A mismatch fails closed: the marker is written
   (or stays), the dumps are kept for a reviewed diff, and any new pin
   needs a new review; nothing is updated automatically.
4. After that the separate reference file is not needed.

Risks: a harmless export difference (for example role-membership order or
grantor in `pg_dumpall`) or a real difference between the hand-applied
and the freshly applied Migration A makes R0 fail closed and needs a
reviewed diff; R0 runs `db reset` (the local database is disposable, fake
seed data). Tests: database-free tests for the pin format, "a session
never writes a reference", "E0 ≠ pin → no SQL", and the rebuild compared
with the pin and not with any file; then R0 itself as a runtime step.
Until decided: **do not run Session 3.** Writing the reference by hand or
moving a marker aside stays forbidden without the owner's explicit
written approval for that case.

### Acceptance criteria (D-2)

W1 is accepted locally only when all of these hold:
1. **Runs:** the reports of Sessions 3, 4 and 5 show PASS (no VOID, no
   blockers), the verified rebuild passed at the end of Sessions 3 and 4,
   and the stack was stopped afterwards (no listeners, no containers).
2. **Coverage:** all 40 E1 checks and TX-4 are covered, each with its run
   report (W-T1-h through its D-3 replacement); the end-to-end publish test
   passed; the residual-risk register below is approved by the owner.
3. **Code checks:** backend tests, frontend tests, lint and build pass on
   the final commit; SQL hashes still `114ea0a9…016da7b` and
   `7166d932…031b78`.
4. **Records:** the documents are updated and the work is committed (with
   the owner's approval).

**Status on 2026-12-12:** 1 met (Session 3 PASS 63/63 at 14:19 UTC on
2026-12-11, Session 4 PASS 18/18, Session 5 PASS 13/13; each ended with
its verified rebuild and a stopped stack). 2 met (E1 40 of 40, TX-4, the
end-to-end publish; the owner approved the register on 2026-12-12, see
`PROJECT_DECISIONS.md`). 3 met on the final commit `3601686` (backend
tests 310/310, frontend and shared tests 121/121, `npm run lint` and
`npm run build`; SQL hashes unchanged). 4 met (documents updated,
committed and pushed under the owner's authorization of 2026-12-11).
The shared-database stage that follows is done: EX-2 was confirmed by
the owner's own look in the dashboard on 2026-12-12 (their answer "yup"
to the question whether the box lists only `public` and
`graphql_public`; not seen by Claude Code). **W1 is recorded as accepted
on 2026-12-12** (`PROJECT_DECISIONS.md`, "W1 accepted").

Afterwards, unchanged: Migration A on the shared database by the owner,
then W1 with MG-1 and the hosted read-only checks (MG-6, EX-2), then
`WEBSITE_CMS_ENABLED`. Each step needs its own approval. MG-1, MG-6 and
EX-2 are E2 items for that shared-database stage, not local acceptance.
*(2026-12-12: the shared stage ran under the owner's approval of
2026-12-11. Migration A was already there; MG-1 and MG-6 passed; EX-2 was
confirmed by the owner later that night. See "Shared database stage".)*

### Residual-risk register (D-2; 143 IDs; approved by the owner on 2026-12-12)

**Approved by the owner on 2026-12-12 as a register of untested risks**
(`PROJECT_DECISIONS.md`). The approval changes no test result: none of
these IDs was run.

Not tested before local acceptance; **none counts as passed**. W1 stays off
(`WEBSITE_CMS_ENABLED`) until it is switched on deliberately. The IDs are
the 98 Important and 45 Optional entries of `pending.w1db.js` (the
authoritative list), grouped by what they would need:

| Group | Examples (see "Still pending") | Residual risk |
|---|---|---|
| Lock-witness proof (moved here by D-3) | W-T1-h witness setup, plpgsql_check coverage | Statement/branch coverage and the lock order are not measured; D-3 replaces them with the fault fixtures, W-T1-j and the TX tests |
| Further fixtures | CK-2..CK-6 (other than E1), SV-1..SV-5, RS-*, DC-2/3, FE-2..FE-8, FK-2..FK-4, TX-8/9, W-C-f, W-RA-d, P-RA, MC-* | Rare fault paths unproven |
| Superuser | CK-8, RP-2..RP-8, W-C-h, MC-11 | Replica-mode and statistics paths unproven |
| Concurrency and witness | LK-*, S2..S4, S6..S8, W-L-c, W-L-e..h, WP-*, EV-4..EV-7 | Some interleavings unproven (W-L-b, W-L-d, LK-2, LK-5, S1 passed) |
| Further full-stack | AD-*, AR-* (other than AR-6/7), RE-* (other than RE-8), EX-1/3, CT-3, LOG-*, SP-1/4, W-R-d/f | HTTP-level edge cases unproven |
| Hosted (owner, read-only) | EX-4, EX-5, H-T1-H1..H4 | Hosted differences unproven; the shared stage of 2026-12-12 ran its own checks only, not these |

Harness limitations (not register IDs): P1, P2, P3 above; MG-2's `psql`
steps outside the trip-record protocol; the rebuild's `db reset` child is
not in the active-step/trip protocol either (a watchdog stop can overlap a
running reset until the session's guard notices, about 5 s, and ends the
reset; the outcome is still VOID with the marker), and its `psql` and
export calls are synchronous like MG-2's; the unverified first-run items
listed under "STACK step"; the expected seed profile (checked against
`seed.sql`, the baseline triggers, Migration A's rolled-back self-test and
the local-only migrations, but not yet against a real rebuild); an export
after `db reset` that differs byte for byte from E0 without a meaningful
change (for example the order or grantor of role memberships in
`pg_dumpall`) fails the rebuild closed and needs manual review; any blocker
after Supabase started, even in a read-only `--online` run, now leaves the
marker and requires an approved `--rebuild` (over-strict, fail safe); the
baseline bootstrap above (decision pending); the double-hard-kill window
before the planned marker (above); the C2 snapshot limits (above).

### Revision 9 (P1/P2 Windows Process Experiment Plan): shelved

Revision 9 is **shelved, not deleted and not executed**: under D-1 the P1/P2
experiments are no longer required. It was never accepted (22 open reviewer
questions; its §12 states it cannot prove anything about the real harness
code, and P1/P2 results never resolve P3). The text is archived unchanged in
`docs/w1-archive/p1-p2-experiment-plan-revision-9.md`. The A1–A5 Job
Object redesign is likewise shelved.

### Runtime approvals still required (each separately; none given)

*Superseded by "G3 consolidated remediation, round 2", item 8 (kept as
history).*

1. A new **G3 review** of this consolidated implementation (C1–C4,
   `rebuild.mjs`, `sessionGuards.mjs`, documentation).
2. Permission to run the 25 session unit tests that start child processes,
   loopback servers or sockets (7 in `w1tests.test.mjs`, 18 in
   `w1stack.test.mjs`; not run on 2026-12-10, expected to pass, no
   reference to the removed code found by a static check).
3. The owner's and G3's decision on the baseline bootstrap ("Baseline
   bootstrap" above: pinned baseline, no trust on first use, an R0
   verification rebuild); then the code for it, its review, and R0 itself,
   all before Session 3. Not written.
4. **Session 3** (`run.mjs --online --w1-tests`): the 7 existing files plus
   STACK on migration `114ea0a9…`; expected 63/63; ends with rollback and
   the verified rebuild. Its E0 is checked against the baseline reference
   (current code: recorded as it if none exists yet; item 3 would replace
   that with the pin).
5. **Session 4** (fixture session): the 8 fixture E1 checks, the two W-T1-i
   fault fixtures and W-T1-j. **Not written yet**: the tests, their plan
   entry and pins need writing and a review first; ends with the verified
   rebuild.
6. **Session 5** (end-to-end publish with the real backend and frontend on
   the local stack: staff draft, admin preview and publish, public
   Contact/Footer show it, restore, flag off shows the built-in text):
   **procedure not designed yet**.
7. **`run.mjs --online --rebuild`**, only if a session leaves the marker
   (every `--mg2` and `--w1-tests` run that reaches SQL now does); without
   a baseline reference it stops before anything starts (item 3).
8. Before each: free about 5.5 GB of RAM; `--check-protection` ok.

## Rules

- Local Supabase database only (`127.0.0.1:54322`). `helpers.js` refuses any
  other target. Never run against the shared/hosted database.
- Needs Migration A **and** W1 applied locally. The tests stop with a clear
  message if either is missing.
- **Destructive to local W1 data.** W1 versions, events and the registry are
  append-only by design, so a run leaves rows behind and changes the local
  Contact/Footer drafts and published content. Cleanup for the tests in the
  `--w1-tests` plan: **since 2026-12-10 (D-5, C3)** the session applies the
  reviewed W1 rollback (E3 = E0, schema restored) and then the **verified
  rebuild** (`db reset` → Migration A → schema/roles export = E0, seed
  profile = fresh seed, P-B markers, no W1 objects); D4 = D0 is no longer
  claimed. *(2026-12-09 to 2026-12-10: rollback with E3 = E0 and D4 = D0,
  `db reset` only as a separately approved fallback; Sessions 1 and 2 ran
  that way.)* **Fixture sessions** (W-T1-i, CK-4, CK-6, W-C-c to W-C-e and
  the other fixture groups) keep the design's mandatory rebuild (`db reset`
  → Migration A → W1 → post-checks) and also end with the verified rebuild.
- One file at a time, through the session only. `npm run test:db:w1` still
  exists but globs every `*.w1db.js` file including `pending.w1db.js`; it is
  not the approved way to run these tests.
- W1 calls must use the `api()` connection: it logs in as `authenticator` and
  switches to `service_role`, the same path as PostgREST. The registration
  check refuses every other path, by design.
- If a check can't run or can't prove its requirement, stop and report.
  Don't weaken a test to make it pass.

## Protected session (`--w1-tests`, added 2026-12-09, first run in Session 1)

`tools/offline-db-session/w1tests.mjs`, started by
`node tools/offline-db-session/run.mjs --online --w1-tests`:

1. All existing session protections first: firewall Block rules and Docker
   "Localhost only" (online only; `--offline`, `--mg2` together, unknown or
   repeated flags are refused), watchdog start gate, in-process guard,
   listener checks, P-A, P-B, the read-only preflight (W1 must not be
   applied yet) and the `authenticator` → `service_role` check.
2. Before Docker starts: the reviewed SQL hashes (from `mg2.mjs`) and the
   SHA-256 pins of every plan file and every repository file they import
   (`PINNED_FILES` in `w1tests.mjs`). Pins are checked again right before the
   first step. Any change to these files needs a new review and new pins.
3. The MG-2 sequence (diagnostic dry run, dry run, apply = MG-5, V1–V5, D2
   rules, rollback dry run), then the **explicit plan**, in this order:
   `scripts/harness.mjs` (gate: FAIL = no other step runs) →
   `scripts/inventory.mjs` → `scripts/probes.mjs` (skipped if the inventory
   fails) → `catalog` → `content` → `transactions` → `operations` →
   `staffAndGuards` → `concurrency` → `paging` (`*.w1db.js`, one
   `node --test` process each, TAP output) → `stack` (written 2026-12-09,
   not yet run; always last; see "STACK step"). Nothing is globbed;
   `pending.w1db.js` and the Migration A `*.localdb.js` tests can never run.
4. Each step is a child process with a cleaned environment (only PATH,
   PATHEXT, SystemRoot, SystemDrive, windir, ComSpec, TEMP, TMP and
   `W1_TEST_RUN`), so the helpers use their local-only defaults. Output:
   `<outDir>/w1tests/<step>.log` and the scripts' JSON files (git-ignored).
5. Then: no test sessions or open transactions (waits up to 90 s), a count
   of leftover fake logins (evidence only since 2026-12-10), step 4 of MG-2
   (W1 rollback, E3 = E0; D4 recorded as evidence, not claimed) and the
   verified rebuild (see "Recovery model as implemented"). Before any of
   this (2026-12-10): the REBUILD-REQUIRED marker check and the
   leftover-process check (C1, C2); since the G3 follow-up also the
   running-container check, a second leftover check right before
   `supabase start` and a third right before the first SQL statement,
   where the planned marker is written (after E0 and the reference check).

Results (since 2026-12-10, C4): **PASS** (all steps passed, rebuild
verified), **TESTS FAILED** (failing tests are findings; rebuild verified),
**VOID** (any abnormal outcome after Supabase started: trip, SAFETY or any
blocker; the marker stays), **BLOCKED** (stopped before Supabase started).
A safety stop (Supabase stopped, guard or watchdog trip, sessions left
before the rollback) never triggers a rollback or reset: evidence only, the
marker stays, and only the separately approved `--rebuild` route may run
next. *(Before 2026-12-10 there was no VOID: such a run was BLOCKED.)*

The inventory (`inventory.json`) still needs the manual review the design
requires; the session saves it for that.

## Catalog test corrections (2026-12-09, before the first run)

Migration A, a prerequisite, creates its two tables in `braunwork_private`
too. Two catalog tests counted schema-wide and would have failed:

- **CI-1 / W-C-a:** two unrelated `DEFERRABLE INITIALLY DEFERRED` foreign
  keys (`public_inquiry_submissions_inquiry_fk`,
  `inquiry_confirmation_emails_inquiry_fk`). Now: (A) deferrable
  constraints on, or pointing at, the 5 W1 tables and `staff_profiles` are
  exactly the 4 `website_operation_complete` triggers (same per-row
  assertions); (B) nothing else in any schema has that name; (C) the checker
  function is attached to exactly those 4 triggers. W1 only ever uses the
  named `SET CONSTRAINTS braunwork_private.website_operation_complete`, never
  `ALL`, so other deferrable objects cannot interact with it.
- **FK-1:** three more foreign keys in `braunwork_private`. Now: the
  foreign keys of the 5 W1 tables are exactly the 13 designed ones (same
  per-row assertions), and no other table has a foreign key into a W1 table.

## Manual order (reference only; use the session)

1. `scripts/harness.mjs`, 2. `scripts/inventory.mjs inventory.json` (then
review it by hand), 3. `scripts/probes.mjs inventory.json`, 4. the test
files, 5. cleanup — exactly what the session does.

## Files

| File | Covers | Writes |
|---|---|---|
| `helpers.js` | Connections, fake staff, W1 calls, CS-1 consistency scan | — |
| `catalog.w1db.js` | FP-1/2/3/5, RA-2/3/4/5/8, CI-1, FK-1, RP-1, W-C-a, W-R-e/h, W-T1-d, W-RA-b, CT-1; Step D: W-RA-c / RA-1, RA-6, RA-9 | No |
| `content.w1db.js` | CT-2, plus backend rules = database rules | No |
| `transactions.w1db.js` | TX-1/2/3/5 (part)/6/7/10, SP-2, CK-9, W-T1-b; Step D: W-T1-c cases 1 and 3 | TX-3 only |
| `operations.w1db.js` | OK-1..OK-6, SV-6..9, RS-2, RS-4, DC-1, W-L-e, W-R-a/b/g/k, GL-1, W-RA-a (part), token hashing | Yes |
| `staffAndGuards.w1db.js` | AR-1..AR-5, AR-9, AD-5, FE-1, FE-9, EV-8, W-R-i, FK-5, RE-2/4/7 (database side); G5B-1 (regression test, outside the 187-ID register); Step D: AR-7 | Yes |
| `concurrency.w1db.js` | EV-3, S5; Step D: W-L-b, W-L-d / LK-2 (both runs), LK-5 (both orders), S1 (both orders) | Yes |
| `paging.w1db.js` | W-R-c, W-R-j | Yes |
| `stack.w1db.js` | Written 2026-12-09, revised after G3, **not yet run**: STACK-0 (preflight), AR-6, STACK-1 = W-T1-a, W-C-b, TX-4, STACK-2 (calibration), RE-8, STACK-A1 (ancillary, no ID); through local PostgREST and GoTrue | Yes (also Auth users; since 2026-12-10 removed by the verified rebuild, not by the session) |
| `stackHelpers.js` | STACK only: guarded fetch, request-ID ledger, socket audit, session message and channel, orphan watch, clients | — |
| `faultFixtures.w1db.js` | (2026-12-10, G3 round 2, **not yet run**; Session 4 plan only) W-T1-j, W-T1-i equivalence, W-T1-i-0 control, W-T1-i-1, W-T1-i-2 | Yes (scratch schema, dropped afterwards; one control save) |
| `fixtureSource.js` | Pure D-3 helpers (function bodies, EXCEPTION scanner, fixture builder); database-free tests in `tools/offline-db-session/d3.test.mjs` | — |
| `pending.w1db.js` | Every other design test ID (187) as a TODO with its pass rule, plus its classification (E1/E2/I/O) and coverage notes (2026-12-09). Register only, never in the session plan | No |
| `../localTarget.js` | P-A port owner, P-B local markers (shared with the Migration A helper) | No |
| `scripts/harness.mjs` | P-A, P-B, WK-0c, WM-0..WM-4, preflight | No |
| `scripts/inventorySpec.mjs` | The accepted R8.1 §2.1–2.2 inventory, allowlist and never-allowed list | — |
| `scripts/inventory.mjs` | W-T1-e, W-T1-f, W-T1-g, rule 4 | No |
| `scripts/probes.mjs` | R8.2 §2.2 classes F, E (parameters and literals), S; R8.3 controls; rules I-1..I-6 | Rolled back |
| `tools/offline-db-session/rebuild.mjs` | (2026-12-10, D-5) the verified rebuild: Migration A pin, `db reset` result, P-B, Migration A apply, schema/roles = baseline, seed profile, no W1 objects; database-free tests in `rebuild.test.mjs` | `db reset`, Migration A (local only) |
| `tools/offline-db-session/sessionGuards.mjs` | (2026-12-10, C1/C2/C4; round 2) the REBUILD-REQUIRED and SESSION-IN-PROGRESS markers, the resolve decision, the leftover-process check, the VOID result; tests in `sessionGuards.test.mjs` | Marker files only |
| `tools/offline-db-session/baselineManifest.mjs` | (2026-12-10, round 2) the reviewed baseline manifest (REVIEWED since 2026-12-11: values approved by G3, activated with the review record; `r0` recorded 2026-12-11 after the passing R0, not G3-reviewed) and its gates; tests in `baselineManifest.test.mjs` | Nothing (reads only) |

OK-*, SV-*, RS-*, DC-1, AR-1..3 and RE-* are tested here at database level
(the authenticator → service_role path). Their STACK runs (PostgREST over HTTP)
remain pending in `pending.w1db.js`.

## Session 1 and the TX-1 finding (2026-12-09)

**Session 1** (`--online --w1-tests`, local database only, migration
`4b37c519…`): **TESTS FAILED, 46 of 47 tests passed**, no blockers. MG-2
sequence passed; harness gate, inventory and probes passed; catalog 14/14,
content 2/2, transactions 9/10, operations 10/10, staffAndGuards 7/7,
concurrency 2/2, paging 2/2; nothing skipped. Cleanup verified: 0 test
sessions, 0 fake logins, W1 rollback applied, E3 = E0 and D4 = D0. Two
earlier attempts that day were BLOCKED before any SQL, most likely because
the PC's RAM was 98% full; start a session only with enough free memory
(the passing run had about 5.5 GB). Report (git-ignored):
`tools/offline-db-session/.out/2026-12-09T09-16-59-072Z-w1tests/`.

**TX-1 finding:** TX-1's preparation step (a direct name-only `UPDATE` of
`staff_profiles` through service_role) failed with `42501 permission denied
for schema braunwork_private`, so its BWTXN check was **not** reached. G5b
(`staff_website_identity_guard`, SECURITY INVOKER) declared a variable of
type `braunwork_private.website_requests`; PL/pgSQL resolves that type with
the caller's rights when it first prepares the function in a database
session, and service_role has no USAGE on the schema. TX-6 (same UPDATE)
passed only because TX-5 had already prepared G5b as `postgres` on the same
connection. Fail closed, not a security weakness, but order-dependent.

**Correction (approved 2026-12-09, commit `5f29a39`):** G5b
has no typed DECLARE and uses `PERFORM
braunwork_private.website_require_registration(...)`. Still SECURITY INVOKER;
no grant changes; direct website-access changes are still refused (G5a and
the registration check). New migration SHA-256 `114ea0a9…016da7b` (final
`COMMIT` on line 2815); rollback unchanged. TX-1 is unchanged.

**G5B-1** (new regression test in `staffAndGuards.w1db.js`): on a new
service_role connection, a name-only staff update succeeds (no earlier
preparation of G5b), a direct `can_manage_website` change is refused with
`42501`, and the staff row is unchanged after the rollbacks. **Register
classification:** G5B-1 is a project regression test for a finding, not one
of the design's test IDs, so it is **not** added to `pending.w1db.js`; the
187-ID count and the E1 accounting are unchanged.

**Session 1 re-run on the corrected migration** (2026-12-09, local database
only, migration `114ea0a9f99702f749320d77992258bd39a8eb82d707d10f8c4f9e093016da7b`):
**PASS, 48/48 tests passed, 0 failed, 0 skipped**, no blockers. TX-1 (BWTXN
now reached), TX-6 and G5B-1 passed; transactions 10/10, staffAndGuards 8/8,
all other files as before; harness, inventory and probes passed. W1 rollback
applied, E3 = E0 and D4 = D0: the local database is back at its baseline
(Migration A, no W1); the shared database was not touched. Report
(git-ignored): `tools/offline-db-session/.out/2026-12-09T09-41-12-610Z-w1tests/`.
This is **not** W1 acceptance: the 24 outstanding E1 checks below and the
other acceptance requirements remain.

## Step D (written 2026-12-09; run and passed in Session 2, 2026-12-09)

Nine database tests for the 11 E1 IDs that had no test. No database was
used to write them; they ran for the first time in Session 2 (below) and
all passed. W-T1-j was not added (proposed, not approved at the time;
approved since by D-3, 2026-12-10, not written yet).

| Test | File | E1 IDs |
|---|---|---|
| W-RA-c / RA-1: exact privilege matrix | `catalog.w1db.js` | W-RA-c, RA-1 |
| RA-6: exact policy text | `catalog.w1db.js` | RA-6 |
| RA-9: schema USAGE | `catalog.w1db.js` | RA-9 |
| W-T1-c cases 1 and 3 | `transactions.w1db.js` | W-T1-c |
| AR-7: existing sync trigger | `staffAndGuards.w1db.js` | AR-7 |
| W-L-b | `concurrency.w1db.js` | W-L-b |
| W-L-d / LK-2 (commit run and rollback run) | `concurrency.w1db.js` | W-L-d, LK-2 |
| LK-5 (both orders) | `concurrency.w1db.js` | LK-5 |
| S1 (both orders) | `concurrency.w1db.js` | S1 |

- **Expected values.** The design's "6.5 matrix" and "Part 3.8 list" are
  not in the repository; the consolidated design names the reviewed SQL as
  the exact SQL. W-RA-c, RA-1, RA-6 and RA-9 therefore compare the database
  with the reviewed migration (and the baseline grants), not with an
  independent list. RA-6 compares PostgreSQL's deparsed policy text,
  predicted from the baseline dump's style: [VERIFY on first run];
  verified, the prediction matched (RA-6 passed in Session 2).
- **W-RA-c rule (Option A, approved 2026-12-09, `PROJECT_DECISIONS.md`):**
  `service_role` keeps its pre-existing whole-table INSERT and UPDATE on
  `staff_profiles` (baseline; the backend's staff writes use it). They also
  cover the guard-set `website_access_changed_txid`, and PostgreSQL cannot
  revoke one column from a table-level grant. W-RA-c therefore checks
  three things: (1) the exact privilege matrix, which includes this grant;
  (2) "columns set by guards are granted to nobody", meaning no INSERT or
  UPDATE (SELECT is part of the designed list, e.g. RA-3), with exactly
  this one exception, which must be present, not hidden; (3) privilege is
  not ability: through a `service_role` session, G5a must refuse (42501)
  direct changes of `website_access_changed_txid`, `can_manage_website`,
  `website_access_changed_by` and `website_access_request_id` on the seed
  staff member, and an INSERT that sets `website_access_changed_txid`; each
  attempt is rolled back and the seed row must be unchanged. The baseline
  `authenticated` SELECT also extends to the four new columns (RLS limits
  it to the user's own row); the test lists it as expected.
- **Lock tests.** One session holds its transaction open, the other is
  started, and the admin session confirms with `pg_blocking_pids` that it
  waits (and, where the pass rule names it, that it waits for a
  `staff_profiles` row) before the first one commits or rolls back. The API
  path has `lock_timeout` and `statement_timeout` of 8 s (WM-2, Session 1),
  so the wait must be seen within 5 s. Cleanup ends the holder first, so a
  failure never leaves a write running.
- **AR-7** compares the trigger and its function with the baseline (event
  types, columns, origin-only, owner, SECURITY DEFINER, `search_path`, and a
  SHA-256 of the body with carriage returns removed), then follows one fake
  staff member through insert, rename, website access grant (the directory
  row must not be rewritten), deactivation, reactivation and deletion.
- **Expected counts:** 57 tests: catalog 17, content 2, transactions 11,
  operations 10, staffAndGuards 9, concurrency 6, paging 2 (Session 2 ran
  exactly these).
- New SHA-256 pins for the four changed files in `w1tests.mjs`; every other
  pin, the SQL hashes and the plan are unchanged.

**Session 2** (2026-12-09, 18:39–18:42 PHT, `--online --w1-tests`, local
database only, migration `114ea0a9…016da7b`): **PASS, 57/57 tests passed,
0 failed, 0 skipped**, no blockers. Catalog 17/17, content 2/2,
transactions 11/11, operations 10/10, staffAndGuards 9/9, concurrency 6/6,
paging 2/2. The 9 Step D tests passed, so all 11 mapped E1 IDs are now
covered. W-RA-c (Option A): the exact privilege matrix matched, including
the one documented `service_role` exception, and G5a refused all five
direct-change attempts through `service_role` with 42501 (the seed staff
row was unchanged). Safety checks before the start passed (both firewall
Block rules, Docker "Localhost only", all five ports on 127.0.0.1 and ::1
only); the MG-2 steps, harness, inventory and probes passed. W1 rollback
applied, E3 = E0 and D4 = D0: the local database is back at its baseline
(Migration A, no W1). Supabase stopped; no listening ports or containers
left; the watchdog exited normally. The shared database was not touched.
Report (git-ignored):
`tools/offline-db-session/.out/2026-12-09T10-39-04-851Z-w1tests/`. This is
**not** W1 acceptance: 13 E1 checks (4 STACK, 8 fixture session, 1 blocked:
W-T1-h) and the other acceptance requirements remain.

## STACK step (written 2026-12-09, G2; revised twice after G3 reviews; not yet run)

Plan revision 2 was approved at G1. The G2 implementation was reviewed at G3
(**not approved**, 6 must-fix items) and revised on 2026-12-09 (G2
remediation, without any database). The consolidated G3 review of that
revision (2026-12-09) was **DO NOT APPROVE** (blocking: B1 watchdog/session
race, B2 approval and documentation accuracy; plus C1–C4 and minor items).
A consolidated G3 remediation pass followed the same day, code and
documentation only, without any database or service (see "G3 remediation
(consolidated)" below). The **final G3 review (2026-12-10) was NOT
APPROVED** (P1/P2/P3); the owner then approved D-1 to D-5 and C1–C4 were
implemented (see "Final G3 verdict, fail-safe model and acceptance"); that
implementation **awaits a new G3 review. G3 is not approved.**
**Nothing here has run against the local stack.** The coverage notes in
`pending.w1db.js` are updated only after a passing run.

| Test (`stack.w1db.js`, in this order) | Register IDs | What it checks |
|---|---|---|
| STACK-0 | preflight, no ID | Docker owns ports 54321 and 54324; the PostgREST schema cache lists the six W1 change functions, `admin_update_staff_profile` and `staff_profiles`; a PostgREST read equals the same row read through the verified admin connection; a PostgREST connection (`authenticator`) is visible from its container address (observed names are recorded) |
| AR-6 | AR-6 (E1) | the register rule "BW001 unchanged" through PostgREST: three demote/deactivate attempts on the only active admin each answer body code BW001 with no row; the seed admin row and every W1 count are unchanged. The HTTP status is **recorded only, not asserted** (the backend maps errors by code, not by status) |
| STACK-1 | W-T1-a, W-C-b (E1), TX-4 (E2) | the six change calls (access grant, save, discard, restore, preview, publish) through PostgREST with the production `websiteContentStore` and supabase-js; each registry row shows `authenticator` / `service_role` / the owner role; exact events; CS-1 clean |
| STACK-2 | calibration, no ID | PGRST202, 22023, BW409, BW410 and 42501 through PostgREST, with predicted HTTP statuses (only here); failed calls leave no W1 rows |
| RE-8 | RE-8 (E1) | only the real `POST /api/admin/staff` route (`createStaffRouter` with the real `requireAuth`/`requireAdmin`, wired as in `server.js`) with local GoTrue and PostgREST: 201, the six profile fields, an invited Auth user, a normal profile, no W1 rows, no route error logged |
| STACK-A1 | **ancillary, not an acceptance item, counts for no ID** | after RE-8: exactly one invite e-mail in the local mail catcher (Mailpit, metadata only), and the same profile upsert again through PostgREST (the conflict path of the G5b finding) changes only the name. A failure here is STACK-A1's own result; RE-8's result stands on its own |

**Expected count for Session 3:** 63 tests (57 + the five STACK tests + the
ancillary STACK-A1), only if all six run as written. After a passing run,
E1 would be 31 of 40 (W-T1-a, W-C-b, AR-6, RE-8 added) and E2 1 of 4
(TX-4); STACK-A1 changes no count. The session maps each of the six test
results to its IDs (`STACK_TESTS` in `w1stack.mjs`) and reports a missing,
duplicate or unknown test as a finding.

**Protections** (all fail closed; every existing session protection is
unchanged):

- **Preparation** (session side, `tools/offline-db-session/w1stack.mjs`;
  any failure is a **blocker** and the test process is not started): the
  PostgREST and GoTrue container addresses; their database connections
  before the step (S0; every connection from those addresses must use its
  service's role: PostgREST `authenticator`, GoTrue `supabase_auth_admin`
  [VERIFY]); *(until 2026-12-10: a snapshot of every `auth` table; removed
  by C3)*; the IDs of every existing Auth user and audit
  entry; last, the local anon and service-role keys (`supabase status -o
  json`, pinned CLI), which must be local CLI keys (HS256 JWT, `iss`
  `supabase-demo`, right role).
- **Keys:** memory only. They go to the test over the Node IPC channel after
  the test sends exactly `{ type: 'ready' }`; never through the
  environment, the command line, files or logs. The test accepts only a
  message with exactly the five expected fields (two different local keys of
  the right roles, 1–8 distinct container IPv4 addresses per service, none
  shared, at most 16 KB); anything else, a closed channel, a failed send or
  no message within 20 s stops the test file, and the channel is closed on
  every path. A second message is counted, never used. On the session side,
  any other message, a second "ready" or a failed send is an IPC problem (a
  blocker), the channel is closed, and the channel is closed anyway 2 s
  after the message. All test output is held in memory, scanned for the
  keys, for any 16-character piece of a key's payload or signature, and for
  anything JWT-like or `sb_…`-like, and redacted before the log is written;
  any match is a blocker.
- **Network (test side, `stackHelpers.js`):**
  1. One guarded fetch for every request: only `http://127.0.0.1` on ports
     54321, 54324 and the test's own Express port; exact method, path,
     query keys and JSON body keys; allowed header names only; `apikey`
     must be one of the two session keys; Mailpit gets no headers and the
     Express route never a session key; W1 calls must carry the next
     request ID issued; redirects refused. **After the first refusal the
     guard stays closed:** every later request is refused too, so a
     postgrest-js GET retry can never turn a refusal into a success.
  2. The global `fetch` is replaced by a stub that always refuses.
  3. A socket audit records every outgoing TCP connection attempt made
     through `net.Socket#connect` (undici `fetch`, `http`, the `pg`
     client) with its destination **before any packet**, and refuses (never
     connects) anything but 127.0.0.1 on an allowed port; connected sockets
     are checked again by their real peer address, once per socket, through
     two entry points (the patched `connect`, which also covers sockets made
     with `new net.Socket()` as `pg` does, and the `net.client.socket`
     diagnostics channel). Refused and recorded: DNS lookups of anything but
     the literal 127.0.0.1; every DNS query and reverse lookup
     (`dns.resolve*`, `reverse`, `lookupService`, callback and promise
     forms, both `Resolver` classes); every UDP socket; every worker thread
     (a worker would not share these replacements). The `STACK-NETWORK` line
     reports refused requests, unexpected destinations (including refused
     DNS queries and workers), requests, connected sockets, connection
     attempts, DNS, UDP, late IPC messages and unsent request IDs. This is
     **not complete network isolation**; see limitation 9.
  Blockers: any refusal or unexpected destination, requests with no
  connection attempt or no connected socket (an audit that saw nothing is
  never "clean"), a late message, or a missing `STACK-NETWORK` line.
- **After the test:** PostgREST and GoTrue must hold no active connection,
  open transaction, granted lock or prepared transaction within 90 s. The
  check covers every connection from either container address **and** every
  connection using either service role from anywhere; otherwise a safety
  stop (evidence only, no rollback, no restoration claimed; VOID and
  REBUILD-REQUIRED). Both services must have been
  **positively identified** (a connection with the service's role from its
  container address, before, during or after the test); a missing
  identification is a blocker and is never read as "no activity". A service
  role from another address, or another role from a service address, is a
  blocker. A connection count above S0 is a finding. No schema-cache reload
  or `NOTIFY` is ever sent.
- **Auth rows after the test (since 2026-12-10, C3):** read-only evidence
  only. The new users and audit entries are counted; a new row that cannot
  be proven to belong to this run (same ownership rules as below), or a
  reported user ID that is not a proven user, is a blocker; a failed read
  is a blocker. Nothing is deleted and no Auth snapshot is compared: the
  verified rebuild removes the rows and checks `auth.users` and
  `auth.identities` against a fresh seed. The test file still never deletes
  Auth rows.
- *Superseded 2026-12-10 by C3 (kept as the record of the G3-reviewed
  design; the final G3 review found that it could interrupt its own
  `COMMIT`, deleted mixed audit entries and triggered the R5 cascade
  event):* **Auth cleanup by the session only** (the test file never deletes Auth
  rows; it works even if the test process died): in one transaction with
  lock and statement timeouts, the candidate rows are read `FOR UPDATE`; a
  user is removed only if it did not exist before **and** has this run's
  exact `w1-test-<run>-…@example.test` address; an audit entry only if it
  is new **and** a string value of its JSON payload **is** this run's
  address (full match, not a prefix) or the ID of a user proven above
  (C1, 2026-12-09: a user ID the test only **reported** is never enough;
  a reported ID that is not such a proven user is a blocker and makes
  nothing deletable). An unreadable payload, or anything new that cannot
  be proven to belong to this run, is never deleted and is a blocker. Trip
  coordination (B1): the cleanup is registered in `active-step.json`
  (phase `cleanup`) before the trip check; a committed watchdog trip means
  it does not start; the check is repeated right before the `COMMIT` (a
  trip then rolls it back) and after it (a trip then means its result is
  not claimed: a safety stop). Each delete is guarded again
  in SQL and must hit exactly the expected rows; then, inside the same
  transaction, the remaining new rows must be exactly the unowned ones;
  anything else rolls everything back. Deleting a test user removes its
  identities, sessions, tokens and staff profile by cascade. Then every
  `auth` table (same catalog list) must equal its snapshot (row count and
  content hash); otherwise a blocker. **Restoration is exact for rows
  only:** Auth sequences (for example `auth.refresh_tokens.id`) move forward
  and are not restored or compared. The reviewed W1 rollback (E3 = E0,
  D4 = D0) still runs after a blocker. Never: broad audit deletion,
  deletion by an approximate prefix, or `db reset`.
- **Termination.** *Approved by the user (G3 follow-up, 2026-12-09):*
  sequential termination: terminate the running test process, verify its
  exit, and only then stop Supabase; bounded graceful and forced
  termination; if the exit cannot be verified, a SAFETY blocker and no
  claimed cleanup or restoration. *(a) to (c) were awaiting confirmation
  until 2026-12-10; **confirmed by the owner as D-4 on 2026-12-10**
  (values checked against the source), with an unconfirmed exit now also
  VOID and REBUILD-REQUIRED (D-1):*
  (a) **the bounds:** session side 5 s graceful + 10 s forced per process;
  watchdog side the same phases inside a check limited to 30 s; the
  watchdog's wait of up to 10 s for a step that is still starting (new in
  the B1 fix); together they can delay a stop beyond the earlier
  behaviour;
  (b) **when the exit is NOT verified (or the step was still starting):**
  the code still runs the Supabase stop afterwards (treated as the
  protective action), with the SAFETY blocker;
  (c) **stop ownership:** whichever process first creates
  `supabase-stop.json` runs the stop; the other waits (at most 330 s) and
  runs one fallback stop only if the owner did not confirm exit 0.
  How it works (since 2026-12-11, see "Termination design" at the top):
  while a step runs it is recorded in `active-step.json`. Session side
  (`terminateActiveSteps`, before its own stop): graceful `taskkill /PID`
  without `/T` and `/F`, then `child.kill()` on Node's handle; the exit is
  verified by the `exit` event of the process the session started.
  Watchdog side (`killRecordedStep`, on every trip, before it claims the
  stop): a handle is opened first, then the identity is checked on that
  process, then `CloseMainWindow` and `Kill()` on the same handle with
  `WaitForExit`. *(Until 2026-12-11: `taskkill /T` and `/T /F`, and the
  identity check before the handle was opened.)*
- **Trip coordination (B1, consolidated G3 remediation, 2026-12-09):** the
  race the review found (a new step or the Auth cleanup could start after
  the watchdog had decided to stop, and a step registered during the
  watchdog's read could be missed) is closed by a fixed order on both sides
  (`tools/offline-db-session/tripGate.mjs`). The watchdog first creates
  `watchdog-trip-committed` (exclusive), then writes
  `watchdog-tripped.json` (now on **every** trip), then reads
  `active-step.json`, and only then claims the stop. The session writes its
  intent first (`starting` before a step's spawn; `cleanup` before the
  Auth cleanup until that was removed on 2026-12-10, C3; a `cleanup`
  record is now invalid), then checks the marker; if a trip is committed it does
  not start and withdraws the intent. Whatever the interleaving, one side
  sees the other: either the session does not start, or the watchdog finds
  the record, waits for `starting` to become `running` (at most 10 s, see
  (a)) and terminates that process before the stop. A record that stays
  `starting`, belongs to another session or cannot be read is SAFETY
  (nothing terminated). A stale record or marker from an earlier run in a
  reused folder is moved aside at the session start. **Timing (not
  instant):** the watchdog detects a failed check within one cycle (about
  5–7 s). After its commit, the session sees the trip at its next check:
  every 1 s while a step runs, before every step start and the cleanup,
  at every MG-2 `alive()` call, and at least every 5 s through the guard,
  but **only while its event loop is free**. During MG-2's synchronous
  `psql` steps (which do not use this record protocol) it sees nothing
  until the step returns; a trip then still fails closed (the stop ends the
  connection, the step fails, MG-2 marks the local database as not clean,
  and no rollback or restoration is claimed).
- **Pins:** `stack.w1db.js`, `stackHelpers.js` and the backend files the
  test runs (`websiteContentStore.js`, `routes/staff.js`,
  `requireAuth.js`, `requireAdmin.js`) are pinned (new pins only for the
  first two after the remediation); the installed versions of
  `@supabase/supabase-js`, `postgrest-js`, `auth-js` (2.119.0), `express`
  (5.3.0) and `pg` (8.23.1) are checked, and a nested copy is refused. The
  test never imports `server.js` or `backend/config/*` (they load
  `backend/.env`).

**Deviation from the approved plan revision 2 (approved by the owner as
part of D-4 on 2026-12-10; before that awaiting confirmation):** the keys go to the test over the Node IPC
channel, not over the fd 3 pipe the plan described. Reasons: simpler, and
checked by unit tests with real child processes. Node adds the channel
number (`NODE_CHANNEL_FD`, not a secret) to the child's environment. (The
user's G2 remediation request of 2026-12-09 said "Retain the accepted IPC
design"; the consolidated G3 review asks for an explicit confirmation, so
it is listed as pending.)

**Checked without a database (unit tests):** the real pinned supabase-js,
postgrest-js and auth-js clients and the real staff route (with the real
`requireAuth`/`requireAdmin`) send every planned request through the guard
with no refusal, against a fake Kong behind the guard (request shapes only,
not real answers); requests outside the list are refused before the
network; a postgrest-js GET retry passes as a new checked request, and a
refused GET stays refused through every retry; the session message and
channel error paths (fake channel and real child processes); partial-key
redaction; the socket audit (allowed connect, refused port and address
before any packet, DNS lookups and queries in every form, UDP, worker
threads, `fetch` sockets, `new net.Socket()` peer check, restore); the
catalog snapshot and the cleanup verification (including C1: audit entries
of a reported but unowned user are never deleted); every
blocker/finding/safety path with fakes; the watchdog's identity-checked
termination (Windows, real processes); the trip coordination (B1: the four
interleavings of intent/check and commit/read with real record files,
registration during a trip, the interval between steps, the cleanup gate,
a trip before and after the cleanup's `COMMIT`, the trip order); the
bounded record read (C4); held output pipes (C2, with a fake process);
the Express test port; skipped tests. **Not tested:** `run.mjs`'s own
orchestration end to end (it starts the stack on import), and the runner
changes on real plan steps (only on throwaway scripts).

**Session runner changes (affect every plan step, not only STACK):**
`runStepProcess` treats a step as finished once its exit is seen and both
output pipes have closed, and never terminates by PID after the exit was
seen (the PID could already belong to another process). Reason: with
Node 26 on Windows, the child-process `close` event did not fire after the
session closed the IPC channel itself (observed 2026-12-09 in a unit test),
so such a step would have waited for its timeout. [VERIFY on the first run
that all eleven steps still finish normally.] B1: the start intent and the
trip check come before the spawn (see "Trip coordination"). **C2:** if the
pipes stay open for 30 s after the exit (a process started by the step may
still hold them), the result is final with `pipesHeld`, a **SAFETY stop**
(never an ordinary timeout); that process is **not** terminated, because
its PID cannot be known safely after the step's exit. With Node 26 on this
PC (2026-12-09) the state could not be produced: a grandchild started with
inherited output, detached or not, did not keep the pipes open and was
gone within 200 ms of the step's exit (cause UNVERIFIED, most likely the
job object libuv uses on Windows); the response is tested with a fake
process only. A descendant started by other means (outside Node's `spawn`)
is not covered.

**Open points to verify on the first run, and limitations:**

1. The JSON field names of `supabase status -o json` in CLI 2.122.1
   (`ANON_KEY`, `SERVICE_ROLE_KEY`, `API_URL`) come from static inspection
   of the binary, not from a run. A mismatch stops the step before the test
   starts. STACK-0's OpenAPI request is the first runtime proof that Kong
   accepts these JWT keys as `apikey`.
2. The service roles (`authenticator` for PostgREST, `supabase_auth_admin`
   for GoTrue) are expected, not observed. If another local container
   connects with either role, preparation is blocked; if a service is never
   seen with its role from its address, the session is blocked.
3. GoTrue and PostgREST connection pools: if either keeps more idle
   connections than at S0 for longer than 90 s, the count check is a finding
   (TESTS FAILED), possibly a false one.
4. The PostgREST schema cache after the W1 apply is unverified. If it is
   stale, STACK-0 fails; a reload needs its own approval.
5. The predicted HTTP statuses in STACK-2 (PGRST202 404, 42501 403, the
   others 400) are predictions. A mismatch fails STACK-2 for review.
6. The Mailpit search path (`/api/v1/search`) and its response fields, the
   `auth.users.invited_at` column, and whether GoTrue accepts
   `http://127.0.0.1:3000/admin/invite` as the invite redirect (not
   asserted).
7. Whether `postgres` may read `auth.users`, `auth.identities`,
   `auth.audit_log_entries` and `storage.buckets` (Auth evidence and the
   rebuild's seed profile). If not, the step or the rebuild fails, the
   session is VOID and the marker stays. *(Until 2026-12-10 this item was
   about deleting audit rows and reading every `auth` table for the removed
   snapshot.)*
8. The D fingerprint does not cover `auth`; since 2026-12-10 the rebuild's
   seed profile checks `auth.users` and `auth.identities` by key, not by
   content, and does not compare sequences.
9. Socket audit scope (C3, investigated 2026-12-09): it covers this test
   process's JavaScript entry points only; it is **not complete network
   isolation**. Covered: `net.Socket#connect` (so `net`, `http`, `tls`,
   undici `fetch` and `pg`), the peer address of every connected client
   socket, `dns.lookup`, every `dns.resolve*` / `reverse` /
   `lookupService` (module, promises, both `Resolver` classes), `dgram`,
   and `worker_threads.Worker` (refused). **Not covered:** child processes
   it starts (only the fixed P-A port-owner commands of `localTarget.js`);
   native code or internal bindings that bypass these entry points;
   sockets opened before the audit starts; references to the original
   functions taken before the audit starts (for example a CommonJS
   `const { Worker } = require('node:worker_threads')`). It does **not**
   link sockets to individual requests (pooled connections are shared).
   The Windows firewall Block rules are **inbound only** and do not limit
   outgoing connections, so this audit is the only outgoing check.
10. A failure before the guard exists (no key message within 20 s, P-A, P-B,
    W1 not applied) leaves no `STACK-NETWORK` line, so the session is
    BLOCKED rather than TESTS FAILED (fail closed; the step log shows the
    cause).
11. The route's Supabase clients copy the options of
    `backend/config/supabase.js` and `supabaseAdmin.js` instead of importing
    them (those files load `backend/.env`).
12. Key strings stay in process memory until garbage-collected; all
    references are dropped after the run. Partial-key detection covers
    pieces of 16 characters or more of the payload or signature (the JWT
    header is the same for every local key and is not secret).
13. The `authenticator` role's 8-second statement and lock limits apply on
    the PostgREST path; the calls are short.
14. The orphan exit of the test process uses the session's PID; a reused
    PID can hide the session's end (the watchdog's own termination covers
    that case).
15. The test's own Express server listens on a random loopback port in
    20000–49151 (never port 0, which could pick a port in the guarded range
    54321–54327 and trip the watchdog as a foreign listener); only "port in
    use" is retried, at most 20 times.
16. A test whose prerequisite did not pass (STACK-2 without STACK-1,
    STACK-A1 without RE-8) is reported as SKIP; the session shows it as
    "skipped", never "passed", and the step fails (node:test exits 0 when
    the only problems are skips, so the summary counts decide).
17. Trip coordination limits: see "Trip coordination" (not instant; MG-2's
    `psql` steps do not use the record protocol; the watchdog's 10 s wait
    for a starting step is a pending decision).
18. Descendant processes holding the output pipes (C2): see "Session runner
    changes" (SAFETY stop, never terminated; not reproduced on this PC).

### G3 remediation (consolidated), 2026-12-09: code and documentation only

No database, Docker, Supabase or other service was used; Session 3 was not
run; G3 is **not approved**; nothing was staged, committed or pushed.

- **B1** trip coordination: new `tools/offline-db-session/tripGate.mjs`;
  `run.mjs` (one trip-aware `isRunning` for MG-2, the step runner and the
  cleanup; trip order; stale record and marker moved aside; unused
  `sessionGone` removed); `w1tests.mjs` (record phases `starting` /
  `running` / `cleanup`, start gate, cleanup registration); `w1stack.mjs`
  (cleanup gate, re-check before and after `COMMIT`).
- **B2** documentation: approvals corrected (see "Termination"; the pending
  items are listed there and under the IPC deviation); "reacts at once"
  removed.
- **C1** Auth ownership: only proven users' IDs make audit entries
  deletable; reported but unowned IDs are a blocker.
- **C4** `readStepRecord`: bounded retry (10 reads, 100 ms apart) for
  momentary sharing errors and torn reads; still unreadable is invalid
  (never "no record"); unknown errors and wrong records are invalid at once.
- **C3** socket audit: DNS queries, reverse lookups and worker threads
  refused; peer check for directly connected sockets; scope narrowed in
  the docs (limitation 9).
- **C2** held output pipes: `pipesHeld` SAFETY stop (see "Session runner
  changes").
- **Minor:** Express test port (limitation 15); skipped tests read as
  "skipped" and fail the step (limitation 16); stale records; evaluateStep
  reasons now list skipped/cancelled/todo counts.
- **Pins:** only `stack.w1db.js` (`6779d63d…1b05a67`) and `stackHelpers.js`
  (`494a1b24…087bdaf`) changed (both edited in this pass); plan, SQL hashes
  and every other pin unchanged.

## Still pending (in `pending.w1db.js`)

Classification (2026-12-09), **by priority**: 40 E1 (essential for the first
local verification), 4 E2 (essential before the shared database: MG-1,
MG-6, EX-2, TX-4), 98 Important, 45 Optional, 187 IDs in total.

**Priority is not acceptance.** The labels set the order of work. The
consolidated design's §9.3 "Mandatory checklist" lists whole test groups as
mandatory regardless of these labels, and every Optional entry falls inside a
listed group. **Open:** WP-2 is defined with WP-0/WP-1 (R8.6 §4.2), but §9.3
names only WP-0 and WP-1; its acceptance status needs clarification from the
source design and is not decided here.

**E1 status (updated 2026-12-11, evening, after the Session 3 run with the
last-admin fix; one status per check; 40 of 40 run and passed):**

| Status | Checks | Count |
|---|---|---|
| Written and run | MG-2, MG-3, MG-4 (MG-2 local run) | 3 |
| Written and run in Session 1 (all passed on `4b37c519…` and again on `114ea0a9…`) | MG-5, WK-0c, WM-0..WM-4, W-T1-e/f/g, P-T1-d, FP-4, W-L-a | 13 |
| Written in Step D (9 tests), run and passed in Session 2 | W-RA-c, RA-1, RA-6, RA-9, W-T1-c (cases 1 and 3), AR-7, W-L-b, W-L-d, LK-2, LK-5, S1 | 11 |
| STACK, run in Session 3 (2026-12-11, 03:16 UTC; that run ended TESTS FAILED because of AR-6 and the count finding) and passed again in the Session 3 run of 14:19 UTC (PASS, 63/63; the database tests of Sessions 1 and 2 passed again in both) | W-T1-a, W-C-b, RE-8 | 3 |
| STACK: failed in the Session 3 run of 03:16 UTC (pre-existing defect in `admin_update_staff_profile`, see "Session 3 findings"); **passed** in the Session 3 run of 14:19 UTC, after the fix went into the local baseline (see "Step 1") | AR-6 | 1 |
| Fixture session, run and passed in Session 4 (2026-12-11, 18/18) | W-T1-i, W-T1-i-1, W-T1-i-2, CK-4, CK-6, W-C-c, W-C-d, W-C-e | 8 |
| **Satisfied by the D-3 replacement** (2026-12-10): the two W-T1-i fault fixtures and W-T1-j (Session 4) plus the TX coverage (transactions 11/11 in Session 3) | W-T1-h (as originally specified: plpgsql_check and `supabase_admin` feasibility unverified; the lock-witness proof is now in the Important residual group) | 1 |

TX-4 (E2) passed in Session 3 (STACK-1), in the 03:16 run and again in the
14:19 run. The Session 3 run after the fix (14:19 UTC) passed all 63
tests and ended normally. Sessions 4 and 5 ran before the fix and were not
repeated: they do not call `admin_update_staff_profile` (checked again on
2026-12-11: no call in their test files; the publish test uses only the
website-access route), so the fix does not touch what they prove.

- **Merged checks** take the status of their target: RA-1 is satisfied only
  when W-RA-c passes; LK-2 only when W-L-d (which now includes the LK-2
  rollback run) passes. Both passed in Session 2, so RA-1 and LK-2 are
  covered.
- **Step D** (written 2026-12-09; run and passed in Session 2, 2026-12-09):
  9 tests covering the 11 IDs above, see "Step D" above. It contains no
  STACK or fixture checks.
- **One set of PostgREST calls** (the six data-changing calls) serves W-T1-a,
  W-C-b (E1) and TX-4 (E2); each ID is counted under its own class.
- **Separate from the register:** the W-T1-h acceptance checklist (WK-0a,
  WK-0b, WC-1 to WC-3, WI-0, WI-1, WI-1h, WI-2 with E1–E9, WP-0), the
  conditions W-T1-h needs before it can pass. W-T1-j (no `EXCEPTION`
  handlers) was proposed in 2026-12-09 and not added in Step D; **since D-3
  (2026-12-10) it is approved as part of W-T1-h's replacement** (source
  inspection of the six change functions). It is not yet written and not
  yet in the register; it is written with the Session 4 fixtures.
- A Session 1 or Session 2 pass is **not** W1 acceptance.

- **Fixture tests** that need deliberately broken helper functions or
  temporary owner-role membership (CK-2..CK-6, SV-1..SV-5, RS-1/3/5, DC-2/3,
  FE-2..FE-8, FK-2..FK-4, TX-8/9, W-C-c..W-C-f, W-RA-d, P-RA, MC-*).
- **Superuser tests** (`supabase_admin`, approved only for `track_functions`
  and replica mode): CK-8, RP-2..RP-8, W-C-h, MC-11.
- **Concurrency and witness runs**: LK-1..LK-14, S1..S4, S6..S8, W-L-a..h,
  WP-*, EV-4..EV-7 (W-L-b, W-L-d, LK-2, LK-5 and S1 were written in Step D and passed in
  Session 2;
  W-L-a is covered by FP-1).
- **STACK** (local PostgREST and Auth over HTTP): TX-4, OK/SV/RS/DC STACK runs,
  AD-1..AD-4, AD-6, AR-1..AR-8, RE-*, EX-1/3, CT-3, LOG-*, SP-1/4, W-R-d/f, W-T1-a.
- **HOSTED** (read-only, by the owner): EX-2, EX-4, EX-5, MG-6, H-T1-H1..H4.
- **Migration procedure** MG-1..MG-5: follow the accepted MG-2 checklist.
- **plpgsql_check / plan-tree inventory** (A1, B1, B2): plpgsql_check is
  approved in principle (Option A: install inside a transaction, then roll
  back) but not installed.

## Target protection

Both `helpers.js` files (W1 and Migration A) parse the connection URL into
explicit fields and give the client no connection string, because `pg` lets
`?host=` / `?port=` query parameters override the URL host. Query strings,
fragments, other protocols and any target but `127.0.0.1:54322` are refused.
Each `postgres` session must find the fake seed login `local-admin@example.test`
(from `supabase/seed.sql`), which the shared database never has. The W1
`authenticator` session can't read `auth.users`, so it must reach the same
server and database (server start time, database name, server port) that a
verified `postgres` session reached.

Two more checks in `../localTarget.js`, both fail closed:

- **P-A (port owner):** before the first connection, every listener on port
  54322 must belong to `com.docker.backend` or `wslrelay` (Docker Desktop's
  forwarders, observed 2026-11-30). An SSH tunnel, proxy or any other program
  there stops the run. Windows only; a query error stops the run.
- **P-B (local markers):** every `postgres` session must also find the two
  local-only helper migrations (`20261125235959`, `20261126000001`) in
  `supabase_migrations.schema_migrations`. They are never pushed to the
  shared database.

[VERIFY on first use] the exact process names and that `postgres` can read
`supabase_migrations.schema_migrations`; a mismatch stops the run.

**Residual risk, stated:** a remote connection now needs a program other than
Docker owning port 54322 (refused by P-A), the hosted password, and the seed
login plus the local-only migration rows existing remotely (refused by P-B).
None of these checks can prove the hardware location of the server; together
they make an accidental or casual misdirection fail.

## Rule T1 inventory (R8.1 §2, R8.2 §2.2, R8.3 §1)

`scripts/inventorySpec.mjs` holds the accepted inventory: R8.1 §2.2 entries
with their resolved functions (operators via `pg_operator.oprcode`), the W-T1-f
allowlist, and the never-allowed list. `scripts/inventory.mjs` checks:

- **W-T1-e:** every entry by exact signature; each operator's catalog function
  must match the design's name, otherwise FAIL for review (no assumption);
  volatility H6 `s`, `gen_random_uuid` `v`, everything else `i` or `s`.
- **W-T1-f:** in P0..P2 of the six functions, all of H6, and G0 up to its T1
  test: names only from the allowlist; no never-allowed function or
  statement; every operator token listed in the inventory.
- **W-T1-g:** no `DECLARE` initialisers. **Rule 4:** no column defaults on
  `website_requests`.

`scripts/probes.mjs` runs class F (every resolved function), class E (every
pre-registration expression, with parameters and with literals), class S (H6
with valid Contact, valid Footer and invalid content; P1 `SET CONSTRAINTS`)
and the R8.3 controls.

**W-T1-h and W-T1-i are not covered by these scripts** (text restored and
coverage corrected 2026-12-09; see the entries in `pending.w1db.js`). The
probes' C+1 and C+2 are positive controls of the probe method: a bare
transaction must get a transaction ID. W-T1-i-1 and W-T1-i-2 are different:
fixture copies of `website_save_draft` with that step at the start of P0,
which must end with exactly `BWTXN`. W-T1-h is the lock-witness proof
(R8.4 §1 as amended by R8.5–R8.7): witness controls WC-1 to WC-3, conditions
W1–W4, W6, W7 (W5 is supporting evidence only), proof links L1–L7. It needs
the witness harness, calibration (WK-0a/WK-0b), the inventory and runtime
controls WI-0 to WI-2 with E1–E9, the no-`EXCEPTION`-handler check W-T1-j,
the fixtures, and the mandatory rebuild after the fixture window. None of
these exists yet, and WK-0a/WK-0b, WC-1..3, WI-*, E1–E9, W-T1-j and WP-0 are
not in the 187-entry register. *(Since D-3, 2026-12-10: W-T1-h is satisfied
by the two W-T1-i fault fixtures, W-T1-j and the existing TX coverage; the
witness harness, calibration and runtime controls above are no longer
required for local acceptance and are in the Important residual group.)*

**Not claimed / still unverified:**

- A text check and probes cannot prove how PostgreSQL plans each expression
  inside PL/pgSQL; the design keeps **manual review as the final authority**,
  and the plan-tree method (`debug_print_plan`, A1/B1/B2) needs a database.
- `array_agg_transfn` / `array_agg_finalfn` take an `internal` argument and
  can't be called from SQL; they run only inside the `array_agg` probe.
- **plpgsql_check** (approved in principle as Option A; not installed) can't be
  used now. Its README says `plpgsql_show_dependency_tb` lists functions,
  operators and relations; it doesn't mention casts or `LANGUAGE sql`
  functions, and covers whole functions, not the "before registration" part.

**Design notes (approved 2026-12-08):**

- **N1, R8.1 §2.2 erratum (no SQL change):** add row — *Inside H6 ·
  `octet_length(p_content::text) > 8192` (SQL line 556), `char_length(p_content
  ->> 'email') > 254` (line 574) · `int4gt(int4,int4)` · i.* It runs before
  registration (H6 is called in `website_save_draft` P0, line 1950, before the
  registry INSERT at line 1962) and was omitted from the original table. The
  inventory and probes include it.
- **N2: withdrawn.** The literal is the path operand in H6 line 601,
  `v_label #>> '{}'`: `#>>` takes `text[]`, so `'{}'` becomes `text[]` through
  `array_in`, as R8.1 §2.2 says. No discrepancy.
- **N3, PostgreSQL 17 naming differences** (from the `REL_17_STABLE` catalog
  source; wording only, no behaviour difference; the run still fails for
  review on any live difference):

  | Design text | PostgreSQL 17 catalog |
  |---|---|
  | `array_position(anyarray,anyelement)` | `array_position(anycompatiblearray, anycompatible)` (oid 3277) |
  | `textoctetlen` | `octet_length(text)` (oid 1374), internal source `textoctetlen` |
  | `textlen` | `char_length(text)` (oid 1381), internal source `textlen` |
  | `array_agg_transfn` / `array_agg_finalfn` | called as the aggregate `array_agg(anynonarray)` (oid 2335); the helpers (oids 2333/2334) take `internal` and can't be called directly |

  All operator functions match the design names exactly (`#>>` resolves to
  `jsonb_extract_path_text`).

## Never-allowed list (R8.1 §2.1 rule 3, confirmed 2026-12-02)

| Item | Source |
|---|---|
| `pg_current_xact_id`, `txid_current`, `nextval`, `setval` | Design (R8.1 §2.1 rule 3; `nextval`/`setval` kept by R8.3 §1.1) |
| Row-locking statements, data-changing statements, temporary-table creation | Design (R8.1 §2.1 rule 3) |
| Any user function not in the inventory | Design (R8.1 §2.1 rule 3), enforced by the allowlist |
| `pg_advisory_lock`, `pg_advisory_xact_lock`, `set_config`, `pg_notify`, `dblink`, `lo_import`, `lo_export` | **Additional safeguards** added for these scripts, not original design requirements (kept by the owner's decision) |

## Assumptions checked on the first run (Session 1, 2026-12-09)

- The local `authenticator` password is the CLI default (`postgres`);
  override with `TEST_DB_AUTHENTICATOR_URL` if not. **Held.**
- `service_role` can run the plain `staff_profiles` writes that TX-1/TX-6
  use (the design states them as `service_role` writes). **Did not hold on
  a fresh connection** (TX-1 finding above); **holds after the G5b
  correction** (TX-1, TX-6 and G5B-1 passed in the re-run).
- `postgres` can insert and delete fake `auth.users` rows (the seed does).
  **Held** (0 fake logins left).
- P-A process names and P-B migration rows, as above. **Held.**
- The candidate signatures in `scripts/inventorySpec.mjs` match PostgreSQL 17
  (the run records the actual ones and fails on any mismatch). **Held**
  (inventory passed).
