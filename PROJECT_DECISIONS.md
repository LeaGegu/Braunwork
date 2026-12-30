# Braunwork Builders Corporation — Project Decisions

This document separates project-owner-confirmed decisions from proposals and
open questions. An agreed product direction does not mean the corresponding
feature has been implemented; current implementation evidence is tracked in
[PROJECT_STATUS.md](PROJECT_STATUS.md).

## Confirmed decisions

The following items are confirmed project direction:

| Area | Confirmed decision |
| --- | --- |
| Technology | Use React, Tailwind CSS, Node.js, Express, and Supabase. |
| Staff roles | There are only two staff roles: `admin` and `staff`. |
| Team size | Plan for approximately 5–10 individual staff accounts. The approved roadmap (2026-12-09) expects about 1–3 people to actively manage the website and admin platform; these are different measures (accounts versus active managers), not conflicting figures. |
| Administration | Admins manage staff and permissions. |
| Authorization | Staff permissions must be enforced by the backend, not only hidden in the UI. |
| Administrator safety | Protect the last active admin and prevent an admin from demoting or deactivating themself. |
| Initial administrators | Harley and Arvin are intended individual administrators. Whether their accounts are already provisioned is unverified. |
| Internal notes | Inquiry internal notes are private to the team and must never be sent to customers. |
| Note readability | Long internal notes must remain readable. |
| Shared mailbox | Use `braunwork.hcorp@gmail.com` as the shared Gmail mailbox. |
| Gmail conversation behavior | Replies must synchronize with Gmail Sent and preserve Gmail thread context. |
| Duplicate and retry behavior | Prevent duplicate messages and support retries in message synchronization. |
| Production token storage | Production Google refresh tokens must be stored using Google Secret Manager. |
| Automatic email synchronization | Pub/Sub was deferred during OAuth foundation work but remains part of the intended automatic email synchronization. |
| Project/CMS data | Project Management and CMS must share project data rather than maintain duplicate project records. Approved 2026-12-09: Work → Projects holds the internal project information; each project's Website tab holds its public portfolio content and publishing; Website → Portfolio manages public visibility and order. |
| Roadmap scope | Approved 2026-12-09 ([PROJECT_ROADMAP.md](PROJECT_ROADMAP.md)): build the simplest practical system. About 1–3 people are expected to manage the website and admin platform. No enterprise CRM, no construction ERP, no News and Announcements module. |
| Admin structure | Approved 2026-12-09: Overview (Dashboard); Work (Inquiry Management, Customer Management, Projects); Website (Website Management); Administration (Staff Management, and Settings only once it is needed). |
| Customer Management scope | Approved 2026-12-09: name, company (optional), phone, email, address (optional), creation date, and a single private internal notes field. Add manually or from an inquiry; connect inquiries to an existing customer with a warning for possible duplicates; view the customer's inquiries and projects; edit; search; archive. Inquiry records are preserved. Not included: advanced CRM, sales pipelines, lead scoring, automated follow-ups, automatic merging. |
| Projects scope | Approved 2026-12-09: name, type, location, status (Planning, Ongoing, On Hold, Completed, Cancelled), optional customer, start/expected/actual completion dates, description, internal notes, private project photos, search and filter, related inquiries and the connected customer's information, plus the Website tab. Not included: task management, employee assignments, Gantt charts, complex scheduling, milestone tracking. |
| Website Management scope | Approved 2026-12-09: form-based modules for Contact & Footer (W1), Portfolio, Page Content (existing text of Home, About, Mission, Vision, Values, Services, Materials and Process), Website Photos (existing fixed photo spots) and Reviews & Mentions. Developer-managed, never CMS-editable: website design and layout, navigation and menu structure, inquiry form fields and structure. |
| Website publishing permissions | Approved 2026-12-09, for all Website Management modules: administrators can edit, preview, publish and restore; staff with Website access can prepare drafts but cannot publish or restore. |
| Dashboard scope | Approved 2026-12-09: existing inquiry counts by status, upcoming, due and overdue follow-ups, total customers, active and completed projects, recent inquiries and recent projects. No advanced analytics until there is a demonstrated need. |
| Development order | Approved 2026-12-09: follow the "Development sequence" in [PROJECT_ROADMAP.md](PROJECT_ROADMAP.md). |
| Public inquiry retries | A retried website submission (same submission ID) must never create a duplicate inquiry. Responses: created/duplicate → success; inquiry deleted → 410; same ID with different content → 409; rejected input → 400; anything else → 503 (the browser keeps its ID so a retry stays safe). |
| Customer confirmation emails | Confirmations are queued with the inquiry and sent by a background worker; saving an inquiry never depends on Gmail. An uncertain send is never resent automatically; retries happen only when Gmail confirms nothing was sent. Unverifiable sends end as `unconfirmed` for staff review. |
| Delivery verification | Gmail may replace the Message-ID, so outgoing confirmations and staff replies end with `Reference: BWC…`/`BWR…`; the Sent folder is searched for it and a copy only counts with the right recipient, subject (and thread for replies). Several verified copies → `sent` + `DUPLICATE_SENT`. |
| Shared database changes | SQL is applied to the shared database only by the project owner, after review, a read-only preflight and a dry run. |
| W1 staff metadata visibility | Accepted for W1 (2026-11-30): signed-in staff may read the new website-access columns of their own `staff_profiles` row through the existing SELECT grant. W1 does not change that grant. |
| W1 API error mapping | Accepted (2026-11-30): database `22023` → 400 (safe known messages shown as is), except "Version not found." / "Document not found." → 404; `42501` → 403; `BW409` → 409 (changed meanwhile); `BW410` → 410 (preview no longer valid); any other code → 503 with a generic message. A failure without a database code during a change is an unknown outcome: 503 asking the user to reload; never retried. An unknown document key in the URL → 404. Logs carry codes only. |
| W1 public content cache | Accepted (2026-11-30): `GET /api/website/content` is cached by browsers for 60 seconds (`Cache-Control: public, max-age=60`); errors and the switched-off response are not cached. |
| W1 public rate limit | Accepted (2026-11-30): 60 requests per minute per client address on the public content endpoint (in-memory, per instance, like the other limiters). |
| W1 G5b staff identity guard | Approved 2026-12-09 after the TX-1 finding of Session 1 and a read-only SQL review: G5b (`staff_website_identity_guard`) stays SECURITY INVOKER but has no typed DECLARE and calls `PERFORM braunwork_private.website_require_registration(...)`, so a staff update that leaves website access alone never needs schema rights in `braunwork_private`. No grant changes; direct website-access changes stay refused. Regression test G5B-1 added outside the 187-ID register. Migration SHA-256 `114ea0a9…016da7b`; not yet verified on a database. |
| W1 W-RA-c guard-set column exception (Option A) | Approved 2026-12-09 during Step D: `service_role` keeps its pre-existing whole-table INSERT and UPDATE on `public.staff_profiles` (baseline; the backend's staff writes use it). These grants also cover the W1 guard-set column `website_access_changed_txid`, and PostgreSQL cannot revoke one column from a table-level grant. W1 does not change these grants or backend staff writes. The protection is G5a, which refuses any direct change of the guard-managed values (42501). W-RA-c lists this as the only exception to "columns set by guards are granted to nobody": it reports the privilege as present and separately checks that G5a refuses the change through `service_role`. No SQL change; not yet verified on a database. |
| W1 D-1 recovery model (fail safe) | Approved by the owner 2026-12-10 (W1 consolidated safety review, after the final G3 review of 2026-12-10 was NOT APPROVED with blockers P1/P2/P3). For local database sessions: any abnormal run is VOID; a permanent `REBUILD-REQUIRED` marker blocks every later ordinary session; nothing is claimed as cleaned up or restored after an abnormal or uncertain outcome; a verified rebuild is required before another session; manual intervention may be needed. Automatic crash recovery is not guaranteed or claimed. Replaces the requirement to prove automatic recovery through the P1/P2 Windows process experiments (Revision 9 of that plan is shelved, not deleted). Implemented as C1–C4 (harness only, 2026-12-10, not yet run; awaiting a new G3 review). |
| W1 D-2 acceptance scope | Approved 2026-12-10: W1 is accepted locally after all 40 E1 checks, TX-4 and one end-to-end publish test pass. The other 143 register IDs (98 Important, 45 Optional) go into a residual-risk register (`backend/test-db/w1/README.md`); none is silently marked as passed. The register itself still needs the owner's approval as part of acceptance. MG-1, MG-6 and EX-2 (E2) stay required for the shared-database stage. **Status 2026-12-12:** the register is approved by the owner; MG-1 and MG-6 passed on the shared database; EX-2 was confirmed by the owner; W1 is recorded as accepted (see "W1 accepted" below). |
| W1 D-3 W-T1-h | Approved 2026-12-10: the full lock-witness proof is replaced by the two W-T1-i fault fixtures, W-T1-j (source inspection of the six change functions for `EXCEPTION`) and the existing TX coverage. The lock-witness proof moves to the Important residual group. The fixtures and W-T1-j were written on 2026-12-10 (G3 round 2: `faultFixtures.w1db.js`, Session 4 plan `--w1-fixtures`); not yet run. |
| W1 D-4 harness design | Approved 2026-12-10 (checked against the source the same day): keys over the Node IPC channel instead of fd 3; time limits 5 s graceful / 10 s forced termination, 30 s held output pipes, 10 s starting wait; the first process to claim the stop owns it and the other side runs one fallback stop; an unconfirmed process exit means VOID and REBUILD-REQUIRED (Supabase is still stopped). No further process experiments. |
| W1 D-5 rebuild | Approved 2026-12-10: the verified rebuild (`db reset` → Migration A → schema/roles = baseline, seed profile = fresh seed, P-B markers, no W1 objects) is the standard end of Sessions 3 and 4. The `REBUILD-REQUIRED` marker is removed only after every check passes. Each session still needs its own runtime approval. |
| W1 full execution authorization | Given by the owner 2026-12-11: complete W1 end-to-end without routine approvals: the process tests, the termination design, R0, rebuilds, Sessions 3–5, Docker/local Supabase, SQL and migrations, the W1 changes on the shared Supabase project, commits and pushes on `arvin`. Supersedes the earlier "each separately" approval holds. Limits kept: no destructive operation on shared data (stop and explain first), D-1 to D-5 unchanged, no `taskkill /T`, honest reporting. |
| W1 step termination (replaces `taskkill /T`) | Designed 2026-12-11 (static source review) and implemented under the full execution authorization the same day: only the registered step process is terminated, always through a process handle (session: Node's own; watchdog: a handle opened before the identity check); its non-detached children end with its libuv job; a read-only check after every abnormal end reports survivors as SAFETY (VOID, REBUILD-REQUIRED), never terminating them; `spawnedAt` added to the step record; W1 sessions require Node v26.13.0 with libuv 1.52.1. Known limits stated in `backend/test-db/w1/README.md` (detached children, non-Node children, incomplete check; the watchdog ends with the session process, so no automatic action after a session crash, consistent with D-1). Tested: session-module suite 160/160 with nothing skipped. |
| W1 in-process guard (asynchronous) | Implemented under the full execution authorization on 2026-12-11 after the first R0 of that day was VOID: the session's 5 s guard ran its PowerShell checks synchronously and starved the session's event loop (a database connection after `db reset` exceeded PostgreSQL's 60 s authentication timeout). Same checks, same order, same one-shot failure and stop; now asynchronous (`tools/offline-db-session/guardLoop.mjs`), one check at a time, started 5 s after the previous one started (at once if it took longer). The watchdog is unchanged. Tested: session-module suite 200/200, nothing skipped. |
| WSL2 CPU limit | Approved by the owner 2026-12-11: `%USERPROFILE%\.wslconfig` with `[wsl2] processors=8`, so the local Supabase containers cannot take every CPU from Windows and the session's checkers. |
| W1 quiet check: connection counts | Decided by Claude Code under the full execution authorization on 2026-12-11 (not reviewed by G3), after Session 3: after a stack step, PostgREST or GoTrue connection counts still above S0 are evidence only (logged on their own line and stored as `aboveS0`), no longer a finding. Unchanged: the 90 s wait, the safety stop for any busy connection, open transaction, granted lock or prepared transaction, positive identification and the "cannot be told apart" blocker. Reason: every counted connection is already identified, idle, outside a transaction and without a lock; Sessions 3 and 5 both showed one extra idle PostgREST pool connection (2 against 1). This was a change to a G3-reviewed rule, made deliberately and recorded here; details and the remaining snapshot limitation in `backend/test-db/w1/README.md`, "Quiet check: connection counts". |
| W1 Website menu | Accepted (2026-12-02): the Website Management menu item is visible to all signed-in staff. It is navigation only; the page checks website access with the server, and the backend and database authorize every operation. |
| Phone display format | Accepted (W1 design): one shared formatter shows the phone everywhere on the public site as `+63 905 452 8100` (stored as `+639054528100`), subject to company confirmation. |
| Git workflow | Continue work on the existing `arvin` branch. |
| Repository operations | Do not commit or push without explicit permission. |

## Proposals and decisions still needing confirmation

The following details are not settled by the confirmed decisions above. Do not
silently convert them into requirements or assume they are already implemented.

- How possible duplicate customers are detected for the duplicate warning.
  (Customer fields and scope are decided; automatic merging is not
  included.)
- Whether Projects needs a manual progress percentage or document uploads,
  and how a project's related inquiries are linked. (Statuses and scope are
  decided; milestones, task ownership and scheduling are not included.)
- *(Answered 2026-12-12/13, see "Website Management: decisions of
  2026-12-12/13" below:)* how published photos are delivered publicly
  while storage stays private, and how the Footer service labels and the
  Services section relate.
- Detailed access rules for Customers and Projects. Access to Gmail,
  settings and audit features also needs definition.
- The Gmail synchronization architecture details: Pub/Sub subscription and
  callback design, initial/recovery synchronization, deduplication keys,
  retry/backoff policy, and handling of message edits/deletions.
- The operational scope of Google Secret Manager integration, including
  service identity and rotation/recovery procedures.
- Advanced analytics is not planned. Any future reporting needs its metrics,
  audiences and data retention rules defined first.
- Audit event coverage, access, and retention requirements.
- Production hosting, deployment, backup, disaster-recovery, and monitoring
  choices, including whether any host deploys automatically from `arvin`.
- Approval and timing of applying Migration A
  (`backend/sql/public_inquiry_idempotency.sql`) to the shared database, and
  later Migrations B/C.
- Whether to launch with customer confirmation emails switched off until the
  Secret Manager provider and the Google OAuth consent/verification are ready.
- The production `CONFIRMATION_MESSAGE_ID_DOMAIN` value (low impact, since
  Gmail replaces the Message-ID).
- Final approval of public copy, customer reviews, project images, and
  project claims. Development stock imagery must not be portrayed as Braunwork
  work.
- **W1 G3 round 2 (2026-12-10; implemented in the harness without any
  database, NOT RUN; awaiting G3 review, not approved):**
  - *Baseline manifest instead of trust on first use.* The trusted baseline
    lives only in reviewed code (`tools/offline-db-session/baselineManifest.mjs`);
    no run ever records or changes it; a mismatch always fails closed. The
    values (schema `e00f431a…711365`, roles `61288d6e…eada118`, the
    committed input hashes, postgres image `17.11.0.006`; evidence in
    `backend/test-db/w1/README.md`) were approved by G3 on 2026-12-11,
    together with the evidence-only `E_BEFORE_R0` behaviour, and written
    into the code the same day; the manifest was then activated (status
    `REVIEWED` and the review record, values unchanged) on 2026-12-11.
    G3's final clarification (2026-12-11), applied after inspection: the
    `authenticator` → `service_role` check proves a W1 path, not the
    destructive target (P-A/P-B do that), so it is evidence only in `--r0`
    and `--rebuild`; every other route is unchanged.
  - *R0.* A separately approved first verified rebuild (`run.mjs --online
    --r0`) checks the manifest against what the committed files produce;
    a reviewer records a passing R0 in the manifest, and W1 sessions need
    that record. **R0 passed on 2026-12-11** (`.out/2026-12-11T03-04-29-443Z-r0`);
    the record was added after the report was read step by step, by Claude
    Code under the full execution authorization, **not reviewed by G3**.
  - *SESSION-IN-PROGRESS marker.* Every database session leaves a durable
    marker until its completed end; a killed run is handled only by the
    separately approved `--resolve-session` route, which never terminates
    or stops anything (manual recovery if something still runs).
  - *`--mg2` retired.* `--w1-tests` covers its whole sequence and remains
    the authorized database test route (with `--w1-fixtures`), each run
    separately approved, online only. Consequence: the offline (Airplane
    mode) fallback is used only for the read-only preflight.
  - *Session 5 design* (end-to-end publish through the real HTTP routes,
    then the W1 rollback and the verified rebuild): written and pinned on
    2026-12-11 (`backend/test-db/w1/publish.w1db.js`, `run.mjs --online
    --w1-publish`); **run and passed on the local database 2026-12-11
    (13/13)**.
- **Pre-existing defect in `admin_update_staff_profile` (found 2026-12-11 by
  the W1 test AR-6 in Session 3; fix proposed that morning and approved by
  the owner the same day, see the next entry):** the last-administrator
  check never runs, because the
  function's variable `current_role` is a reserved SQL keyword inside
  expressions (it means the role running the function, `postgres`). The
  last active admin can therefore be demoted or deactivated and BW001 is
  never raised. The backend's self-demotion and self-deactivation checks
  still apply. Proven in a throwaway PostgreSQL 17.11 container; the shared
  database has the same function (baseline lines 206–283). Proposed fix:
  `backend/sql/fix_admin_update_staff_profile_last_admin.sql` (only the two
  variables renamed; preflight, post-checks; tested in a throwaway
  container: behaviour fixed, owner/grants/settings unchanged, a second run
  and an unknown body change nothing). Not applied anywhere. Decision
  needed: (1) approve the fix for the local baseline (the rebuild applies it
  after Migration A; the manifest's expected schema hash becomes the
  derived `7b9e4879…cd709d`, which R0 must confirm) and for the shared
  database (order: Migration A, this fix, W1; run by the user), or (2) waive
  AR-6, which would change D-2. Until one of these, W1 is not accepted.
- **Last-admin fix approved; shared stage authorized (owner, 2026-12-11):**
  the owner chose option (1) of the entry above. The fix goes into the
  local baseline ("Step 1": the verified rebuild applies it after Migration
  A; baseline manifest Revision 1 with the derived hash `7b9e4879…cd709d`;
  R0 again; Session 3 again) and, in principle, onto the shared database in
  the exact order Migration A, the fix, the W1 migration ("Steps 2–4"),
  with no routine approval between those steps. The owner's conditions for
  the shared database: read-only preflight checks first (is a deployed
  backend or an active application using the database; the migration
  state, with Migration A not applied yet; the admin function still the
  exact faulty version the fix expects; connectivity, open transactions,
  locks and the available backup arrangements; the exact W1 migration and
  its expected effects); never assume that nobody is using the application;
  use the tested scripts and keep their transactional safeguards; never
  reset, wipe or truncate shared company data; inspect the actual result
  after each operation before continuing; verify inquiry handling,
  administrator permissions and W1 functionality; stop only if a genuine
  unexpected risk or failure makes continuing unsafe; keep local and shared
  results separate in the report.
  *How it is carried out:* `tools/shared-db/apply.mjs`, started by the
  owner in their own terminal. The owner pastes the Session pooler string
  and types the database password at a hidden prompt; the password stays
  in that process's memory (never on disk, never shown to Claude Code).
  Eight phases (P0 read-only checks and an optional backup copy; a dry run
  and then the real run for each of the three reviewed, SHA-256-pinned
  files; MG-1; functional checks after every committed change, all rolled
  back). After each phase the runner waits until Claude Code has read the
  results and allowed the next phase. Rehearsed on a throwaway container
  (2026-12-11): every stage equals the locally tested state. *(Carried
  out on 2026-12-12; see "Shared stage carried out" below for what was
  done differently.)*
- **Results of a VOID run are evidence, not acceptance (Claude Code under
  the owner's full execution authorization, 2026-12-11; not reviewed by
  G3):** D-1 makes every abnormal or uncertain run VOID. Tests that passed
  inside such a run are recorded as evidence but are not counted for D-2,
  also when the abnormal event came after the tests (Session 3 runs of
  2026-12-11 at 05:33 and 14:00 UTC: all 63 tests had passed in both). An
  acceptance item counts only from a run that ended normally; for AR-6
  that is the Session 3 run of 2026-12-11, 14:19 UTC (PASS, 63/63).
- **Step runner: `close` of the step process means its output is closed
  (Claude Code under the owner's full execution authorization, 2026-12-11;
  not reviewed by G3):** Node emits a child process's `close` from inside
  the last output stream's own `close`, before the runner's stream
  listeners have run; the runner then reported "output still open after
  the exit" for a step that had ended normally (Session 3 at 13:44 UTC:
  VOID). The handler now records both streams as closed at that moment.
  Unchanged: output still open 30 s after the exit, or an exit without
  `close`, is a SAFETY stop (VOID, REBUILD-REQUIRED). Evidence: a
  regression test that failed before the change; the real runner showed 1
  false stop in 30 runs before and 0 in 260 after.
  `tools/offline-db-session/w1tests.mjs` (`runStepProcess`).
- **W1 CK-4 reading (2026-12-11, for G3; used by `checkerFixtures.w1db.js`):**
  CK-4 asks for an extra W1 write after a valid change in the same
  transaction to end in the checker's `BWAUD`. In the migration as written,
  the guards refuse every such extra write before the checker can see it
  (`42501` from G2; recorded as evidence). The test therefore reaches the
  checker only with G2 disabled inside the doomed transaction (DDL, rolled
  back with it; afterwards all 22 W1 triggers are checked to be
  `ENABLE ALWAYS` again) and passes on `BWAUD` at the end of that statement.
  G3 may decide that the guard refusal alone satisfies CK-4.
- **Shared stage carried out; decisions taken on the way (Claude Code,
  under the owner's approval of 2026-12-11 and their requests of
  2026-12-12; not reviewed by G3):** the stage ran on the shared database
  on 2026-12-12, 02:02–02:07 PHT, and passed (`PROJECT_STATUS.md`, W1
  section, the shared database stage entry).
  1. *Migration A was already on the shared database.* The read-only
     preflight found it applied, although the approval and the records
     assumed "not applied yet". It was not run again: an applied migration
     is never rerun, its structure there equals the locally tested one
     (point 2), and the checks of public inquiries passed there. The run
     continued at the fix (`--from=P3`), after that path had been
     rehearsed on a throwaway container. Who applied Migration A and when
     is UNVERIFIED.
  2. *Two lines differ between the shared and the local structure export
     at every stage:* the print form of two older CHECK constraints
     (nested brackets on shared and in the baseline file, flattened after
     the local replay). Same meaning; accepted as harmless. The runner's
     comparison with the local hashes is information only, never a stop
     condition; the stop conditions are each file's own preflight and
     post-checks, the before/after exports and the functional checks.
  3. *Who starts the program.* The owner asked Claude Code to start it for
     them. Claude Code opened the console window on the owner's desktop
     and the owner pasted the connection text; Claude Code read only the
     results files and the stage-name note, never that window. This
     replaced "started only by the owner" for that night. A further run
     needs the owner's new approval.
  4. *Connection text with the password in it.* After five refused pastes
     the runner was changed to accept the Session pooler text with the
     password in place of `[YOUR-PASSWORD]`: the screen is cleared right
     after the paste, the reader keeps no history, the password is used
     in memory only and written nowhere. The hidden question stays for
     the text without a password. Accepted trade-off: the password is
     visible on the owner's own screen for the moment of the paste. (In
     the refused attempts before this change, the pasted text stayed
     visible in that window until the window was closed; it was not
     written to any file.)
  5. *One sign-in attempt, and a refused text is explained.* A failed
     first sign-in ends the run with no second attempt, because Supabase
     blocks an address after repeated wrong passwords. A text that is not
     a Session pooler string is refused with a fixed reason (never the
     text itself) and asked for again, at most five times.
  6. *Still open after the stage:* EX-2 (the owner, in the dashboard); the
     owner's approval of the residual-risk register; `WEBSITE_CMS_ENABLED`
     (set by the owner).
- **Residual-risk register approved (owner, 2026-12-12, about 02:40
  PHT):** after the final report Claude Code asked: "Do you approve the
  residual-risk register, meaning the 143 untested W1 checks stay
  documented as untested risks with none counted as passed? With that
  approval and a clean dashboard check, I will record W1 as accepted."
  The owner answered: "okay go please". This is recorded as approval of
  the register (Claude Code's reading of that answer). Meaning: the 98
  Important and 45 Optional checks of `pending.w1db.js` stay untested and
  documented as residual risks (`backend/test-db/w1/README.md`,
  "Residual-risk register"); none is counted as passed. With this the D-2
  acceptance criteria are met (E1 40 of 40, TX-4, the end-to-end publish,
  the approved register, the code checks on the final commit). **W1 is
  recorded as accepted only after EX-2**, the owner's look at "Exposed
  schemas" in the dashboard, as stated in the question.
- **W1 accepted (recorded 2026-12-12, about 02:50 PHT):** Claude Code
  opened the dashboard's Data API settings page in the owner's browser
  and asked them to report what the "Exposed schemas" box lists ("It
  should be only `public` and `graphql_public`"). The owner answered:
  "yup". This is recorded as EX-2 confirmed by the owner's own look
  (Claude Code's reading of that answer; Claude Code did not see the
  page, and the box's exact text was not reported). With it everything
  the owner was told is in place, and W1 (Contact and Footer) is recorded
  as accepted: E1 40 of 40, TX-4 and the end-to-end publish on the local
  database (2026-12-11); the residual-risk register approved (above); the
  code checks on `3601686`; on the shared database Migration A present,
  the last-admin fix and W1 applied, MG-1, MG-6 and the functional checks
  passed (2026-12-12); EX-2 as just described.
  *What the acceptance does not mean:* none of the 143 residual-risk IDs
  was run or counts as passed; W1 is still switched off
  (`WEBSITE_CMS_ENABLED` is the owner's switch) and has not been used
  through the real backend and website on the shared database; the
  judgement calls marked "not reviewed by G3" (Migration A not rerun, the
  two-line export difference, the R0 record and others) remain
  unreviewed; the company's confirmation of the Contact and Footer values
  is still open.
- **W1 switched on; `backend/.env` changed by Claude Code at the owner's
  request (2026-12-12, 03:09 PHT):** Claude Code had given the owner
  four manual steps (open `backend/.env`, set
  `WEBSITE_CMS_ENABLED=true`, restart the backend, open
  `/admin/website`). The owner answered: "no worriees, do it yourself
  please". Claude Code read that as a request to set this one setting
  itself, and did so with a small program that added the setting,
  checked that nothing else in the file changed, and printed only counts
  and yes/no answers. *The rule this changes:* until then the records
  said "Claude Code never edits `.env`". It now reads: Claude Code never
  reads or prints `.env`; it changes a setting there only when the owner
  asks for that named setting, and only in this no-display way. Secrets
  (keys, passwords, tokens) stay the owner's to enter. *Consequence for
  local work:* a backend run against the local database (no W1) needs
  `WEBSITE_CMS_ENABLED=false` in the shell. The check through the real
  backend that followed (20:37 PHT, after the owner paused and resumed
  the work) and what it did not cover are in `PROJECT_STATUS.md` (W1
  section).
- **No "Confirm" tick boxes on the Website page (owner, 2026-12-12,
  about 21:40 PHT):** looking at the Footer section of `/admin/website`
  the owner quoted its notice ("Not yet confirmed by the company:
  Services list. Tick “Confirm” next to a value once the company has
  confirmed it.") and wrote: "i think you do not need to add this tick
  boxes on the footer and contact form". Claude Code's reading: the
  whole confirmation display goes from both sections (the notice, the
  "Unconfirmed" tags, the tick boxes and the warning before publishing),
  because a notice with no way to clear it would make no sense. This
  changes the accepted W1 design in the page only. The database contract
  is untouched: it still records every changed value as unconfirmed and
  still lets an admin confirm values; the page no longer shows or uses
  that. Consequence: the system no longer shows which Contact and Footer
  values the company has confirmed; that is tracked outside it (the
  company's confirmation is still an open item).

## Website Management: decisions of 2026-12-12/13

**Execution order (owner, 2026-12-12).** One master execution per Admin
page; a page is finished before the next one starts: Website Management →
Projects → Project Website tab and Portfolio → Customers → Dashboard →
Staff/Settings/Audit → production readiness. Routine technical decisions
are Claude Code's to make; changes to the shared database still need the
owner's approval each time (Claude Code's reading of "authorized
shared-database testing" together with the standing SQL rule).

**Made by Claude Code under that instruction; the owner can change any of
them:**

- **One engine for everything.** Page text, reviews and photos are more
  documents in the W1 engine (same draft, preview, publish, history,
  conflict handling and permissions), not new tables or a second system.
- **One rules file.** `shared/websiteContentSpec.js` is the only place
  that says which fields exist and how long they may be; the forms, the
  backend and the database rules are derived from it, and the W2 SQL is
  generated, so the three cannot drift apart unnoticed.
- **Footer service labels and Services tiles stay separate lists.** The
  footer uses short labels, the Services section titles with
  descriptions; the footer's database rules are already live. Whoever
  renames a service edits both tabs.
- **Photo spots are fixed by the layout** (26 spots). The CMS replaces
  photos; it does not add, remove or move spots (form-based, not a page
  builder).
- **Photo files:** private bucket created by the backend (no storage
  SQL); every upload re-encoded (no camera or location details); the
  backend hands out a photo only while the published Photos content
  names it. Storage is never public.
- **An uploaded photo loses the "Sample photo" label.** The upload form
  reminds staff to use only photos Braunwork may use; the system cannot
  check that.
- **A description is required for visible photos** (in the form), and
  optional for background spots.
- **Old photo files are kept.** Nothing deletes a replaced photo; a
  clean-up tool can come later if storage ever matters.
- **Projects section stays as it is** ("Portfolio coming soon" and its
  labelled sample layout) until Projects exists.
- **QR code:** made in the browser from the site's own address, which
  staff can correct; no setting in the database; available to everyone
  who can open the Website page.
- **"Mentions"** have no place in the current layout, so only reviews
  are editable.

### W2 approved for the shared database (owner, 2026-12-13)

The owner approved applying `backend/sql/w2_website_pages.sql` to the
shared database through the stage tool, and the backend creating the
private `website-photos` storage bucket on the first upload. Conditions:
(1) complete preflight and dry run before anything is applied; (2) verify
the actual database state and the backup first; (3) confirm the right
shared project; (4) the tested stage tool and its safeguards; (5) verify
the result and that Contact, Footer, staff access, inquiries and other
existing data are intact; (6) no reset, wipe, truncate or delete of
company data; (7) the photo bucket stays private, with correct
authentication, storage policies and public-access restrictions; (8)
replaced photo files are not deleted automatically; (9) stop on any
difference from the expected baseline or any failed check, never bypass.
"No additional routine approval is needed" for W2 under these conditions.
The approval covers this one file and this one stage; it was used on
2026-12-13, 23:38–23:43 PHT (`PROJECT_STATUS.md`, "Shared stage for
W2"). A further run of the stage tool needs a new approval.

*How "the right project" was confirmed (Claude Code's method):* the
read-only phase compared the database with what the stage tool had
recorded for it on 2026-12-12: structure and roles exports identical
byte for byte, same staff fingerprint, same inquiry count. Afterwards the
real backend, which uses the owner's own settings, showed the nine
documents, so the database that was changed is the one the application
uses. The owner chose the project in the Supabase dashboard when copying
the connection text.

*The live Footer name.* The owner confirmed the same day that the
correct company name is "Braunwork Builders Corporation" and that the
"Brownwork" spelling on the live footer is to be corrected through the
Footer editor, separately from W2. Claude Code does not change it; the
owner publishes the correction.

### Real-use test done by Claude Code (owner, 2026-12-14)

The owner authorized Claude Code to do the remaining Website Management
real-use verification itself: use an already authenticated browser
session if available, correct the Footer company name, make one safe
text edit (draft, preview, publish), upload one test photo to real
storage, check public and private behaviour, and clean up its own test
content where that does not risk company data; without assuming access
to the owner's login, without bypassing authentication, exposing
credentials or weakening security.

*How it was done (Claude Code's choice):* a separate Edge window with a
temporary profile, in which the owner signed in themselves; Claude Code
drove that window and never read the password or the session, and did
not take the login from the owner's own browser. Results:
`PROJECT_STATUS.md`, "Real-use verification". The test picture file
stays in the private bucket (no automatic deletion, as decided for W2).

### Portfolio: prepared architecture (not built)

*(Built on 2026-12-15; see "Project Website tab and Portfolio: decisions
of 2026-12-15" below for what was decided differently: two small tables
instead of a switch, no manual order yet.)*

The Portfolio will use the same project records as internal Projects; no
separate project list exists or will be created for the website.

- **Record:** one `projects` table (Projects page). The project's
  **Website tab** holds its public side: public title, category, short
  description, location text (optional), photos, and a "show on the
  website" switch. Customer names and internal notes are never part of
  it.
- **Photos:** the existing photo service (`createWebsitePhotoStore`:
  clean, re-encode, private storage) with a bucket of its own for project
  photos. The public route serves a project photo only while a published
  project names it, the same rule as for website photos.
- **Publishing:** an admin publishes a project's website side (staff with
  the right access prepare it), the same split as in Website Management.
- **Website → Portfolio** then only chooses which published projects are
  shown and in what order (one more document in the website engine that
  lists project IDs, or an order column on the project; decided when
  Projects is built).
- **Public site:** one more read route (`GET /api/website/projects`),
  feeding the existing Projects section, which keeps "Portfolio coming
  soon" while nothing is published. `src/data/projects.js` stays empty
  and is removed then.

## Projects: decisions of 2026-12-14

Made by Claude Code while building the Projects page under the owner's
Projects brief of 2026-12-14 ("make ordinary implementation decisions
independently"). None is G3-reviewed; the owner can change any of them.

- **One project record.** `public.projects` is the record the Project
  Website tab and the Portfolio will use later. No second project list
  exists or will be created.
- **Small and practical.** No tasks, schedules, progress percentage,
  document uploads or assignments (the brief excludes them; this also
  settles the roadmap's two open questions).
- **No customer link yet.** There is no Customers system to link to; the
  column and the customer filter come with the Customers page.
- **No deletion of projects.** A project that is not going ahead gets the
  status Cancelled. Photos can be removed.
- **Permissions without a new role.** Administrators: everything. Staff
  with project access: create and edit, add and remove photos. Every
  other active staff member: view only. Anyone else: nothing.
- **Project access lives in a table of its own** (`project_editors`),
  not in a new column on `staff_profiles`. Reason: W1's identity guard
  must list every `staff_profiles` column, and the W1 rollback checks
  that table's exact column list; a new column would have meant changing
  reviewed W1 objects. With the table, the Projects script only adds
  things.
- **The database decides, not only the backend.** Row security is
  enabled and forced on the three tables; the backend makes every
  Projects call with the signed-in person's own token; the service-role
  key has no rights there. A mistake in the backend cannot give more
  than the database allows.
- **Types** are a fixed list in `shared/projectSpec.js`; the database
  checks only the form of the key, so a type can be added later without
  a database change.
- **Photos are private.** The same cleaning as website photos, a bucket
  of their own (`project-photos`), no public route. Showing a project on
  the website later needs the Website tab with its own public fields and
  its own approval step; internal notes never go there.
- **Switch:** `PROJECTS_ENABLED`, exactly `true`, off everywhere until
  the script is on that database.
- **Shared database:** the script needs the owner's approval; it then
  runs only through `tools/shared-db/apply.mjs --from=P10` (backup,
  readiness check, dry run, apply, checks).

### Projects approved for the shared database (owner, 2026-12-14)

Asked whether to run `backend/sql/p1_projects.sql` on the shared
database through the stage tool, starting at phase P10 with a backup
first, the owner answered "okay can u open again" (the console window).
The stage ran on 2026-12-14, 21:05–21:11 PHT, every phase as expected
(`PROJECT_STATUS.md`, "Shared stage for Projects"). The approval covered
that one run. Both SQL files are final now. Switching Projects on
(`PROJECTS_ENABLED`) is a separate step the owner asks for.

### Projects switched on; real-use test by Claude Code (owner, 2026-12-14)

Asked "Do you want me to set PROJECTS_ENABLED=true in your backend
settings file and then run the real-use test of the Projects page with
you signed in?", the owner answered "do it urself please". Claude Code
set that one setting (no-display program) and ran the test in a separate
Edge window the owner signed in to. The test leaves one project behind
("Test project (rename me)", Cancelled; found as Planning on
2026-12-15), announced before the sign-in,
because projects cannot be deleted. Claude Code's own choice: the real
staff member's project access was not switched through the page.

## Project Website tab and Portfolio: decisions of 2026-12-15

Made by Claude Code while building the Website tab of a project and the
public Portfolio under the owner's brief of 2026-12-15 ("make sensible
technical decisions, and proceed with implementation"). None is
G3-reviewed; the owner can change any of them.

- **One project record, and a public side of its own.** The internal
  project (`public.projects`) stays internal. What visitors may see is
  held next to it, per project, in two small tables: the **draft**
  (`project_website`) and the **published copy** (`project_published`).
  Both hang on the project's own ID; there is no second project list and
  no copied project. Why not more columns on `projects`: an edit of the
  internal project could then change what is public, and a draft could
  not differ from the published version.
- **Private by default.** A project has no website details until someone
  starts them. Nothing is public until an administrator publishes.
  Unpublishing deletes the published copy and nothing else (the project,
  its draft, its photos and their files stay).
- **Only seven public fields:** title, description, category, general
  location, year, cover photo, chosen photos. A new draft starts with the
  project's name as title, its type as category and the year of its
  actual completion. The internal description, location and notes are
  **not** copied: they may hold a street address or remarks meant for
  staff, so the public text is written on purpose.
- **Draft and published copy are separate.** Saving a draft never changes
  the public version; an edit of the internal project neither. "Publish
  changes" replaces the published copy with the saved draft in one
  database change (all or nothing); a failed publish leaves the public
  version as it was.
- **Who may do what:** every active staff member can look; administrators
  and staff with project access save drafts; **only administrators
  publish and unpublish** (the same split as in Website Management). The
  database repeats this; the backend uses the signed-in person's own
  token, as for Projects.
- **The database only lets the saved draft be published**, and only with
  a title, a cover photo and photos that belong to this project.
- **Photos stay in the private bucket `project-photos`.** No bucket is
  made public and no file is copied. The backend hands a photo to a
  visitor only while a published project names it; the staff route for
  the same photo keeps its own sign-in rule. A photo that is on the
  website cannot be removed from the project until it is taken off the
  website (the database refuses), so the website never points at a
  missing picture; taking a photo off the website never deletes it.
- **The public website reads through the backend only**, with the service
  key, which may read three columns of the published copies (address,
  content, date) and nothing else of the project tables. Without a
  sign-in the database gives nothing at all.
- **Public address:** `/portfolio/<words-from-the-title>`, made at the
  first publication, with `-2`, `-3`… if taken. It does not change
  while the project stays published, even if the title changes; after an
  unpublish, a new publication makes it from the title of that moment.
  No internal ID appears in an address or in what a visitor receives.
- **No version history and no restore for a project's website side**
  (Website Management has them; here one draft and one published copy
  were judged enough). The database records who last saved and who
  published, and when.
- **No manual display order yet.** The Portfolio shows the newest year
  first, then the most recently published. A manual order and a
  "Website → Portfolio" page can be added later without changing the
  tables' meaning (an optional future idea, not built).
- **Freshness:** the backend keeps the list of published projects in
  memory for 15 seconds and drops it on every publish or unpublish, so a
  change is public at once on this backend. Browsers may keep the list
  and a project page for 60 seconds and a photo for 5 minutes, after
  which they ask again; an unpublished photo can therefore linger in a
  visitor's own browser for up to 5 minutes, never longer.
- **Switch:** `PORTFOLIO_ENABLED`, exactly `true` and only with
  Projects on. Off: the public site keeps its "Portfolio coming soon"
  section, the Website tab is not shown, a published project's address
  and photos answer 404.
- **Public Projects section:** it shows the built-in sample layout with
  "Portfolio coming soon" while nothing is published, and the published
  projects as soon as there is one. Category buttons appear only when
  there are at least two categories.
- **Shared database:** the script needs the owner's approval; it then
  runs only through `tools/shared-db/apply.mjs --from=P12` (backup,
  readiness check, dry run, apply, checks).
- **Owner's approvals of 2026-12-15, in three steps:** (1) after the
  completion report, the owner asked for the complete SQL and its
  rollback and a review against seven points before deciding (given the
  same morning; nothing applied). (2) **P12 only** approved: read-only
  checks, backup, dry run; no P13, no setting change, nothing published
  (run 10:36–10:38 PHT, passed, ended with a `STOP` file). (3) **P13**
  approved after the owner reviewed those results, with conditions:
  fresh P0 checks and a new backup; the same file (`c2cb2645…23f4cfa1`);
  only this migration; `PORTFOLIO_ENABLED` stays off; nothing published
  and no permanent test records; no change to existing records, staff
  accounts, permissions or unrelated objects; stop on anything
  unexpected, no repair and no rollback without reporting first (run
  10:46–10:49 PHT, passed; `PROJECT_STATUS.md`, "Shared stage for the
  project website side").
- **Not approved yet (owner, 2026-12-15, at the P13 approval):** enabling
  the feature and live publishing tests. "That will require a separate
  review." *(The test was authorized later that day, next point;
  enabling for normal use is still not approved.)*
- **Controlled real-use test authorized (owner, 2026-12-15, afternoon):**
  the owner's brief allowed Claude Code to switch `PORTFOLIO_ENABLED` on
  temporarily "strictly for the controlled verification", to reuse the
  dedicated test project, to upload test photos to the private bucket
  and to save drafts, preview, publish and unpublish a temporary test
  entry, and required at the end: nothing published, the switch off,
  test data restored, no real project published, no staff rights
  changed for the test, no migration, no broad deletion. Done
  13:00–13:58 PHT; result and limitations in `PROJECT_STATUS.md`,
  "Real-use verification of the project website side".
- **One empty draft stays (owner, 2026-12-15):** asked before the first
  save "May I save a Website draft on 'Test project (rename me)' for
  the verification?", with the note that the application cannot delete
  a saved draft, so one emptied draft row would remain unless the owner
  deletes that single row themselves in the Supabase SQL editor, the
  owner answered "Yes, save it". Claude Code does not delete it by SQL.
- **Claude Code's own choices in that test:** the staff sign-in checks
  were reported as not tested instead of changing anyone's rights or
  creating accounts; no second inquiry was submitted and the
  last-administrator protection was not exercised live (both leave
  permanent records or touch administrator access); the test project's
  status was left as found (Planning).
- **Live staff sign-in check deferred (owner, 2026-12-15):** "We are
  skipping the live staff sign-in test for now. The existing
  database-level checks and automated tests provide sufficient evidence
  for this stage. Record live staff sign-in verification as deferred,
  not failed." Before that the owner had asked for a test staff account
  (`braunworktesting@gmail.com`); the invitation could not be sent
  because the email sender set up in Supabase is Resend's test sender
  (`PROJECT_STATUS.md`, "Pre-activation review"). The owner first chose
  the testing Gmail account as an interim sender, then decided to leave
  the email settings unchanged for now; nothing was changed in Supabase
  or Google. Open launch item: a working sender for staff invitations
  (a company domain verified in Resend, or a Gmail account with an app
  password in the meantime).
- **Activation approved (owner, 2026-12-15, about 15:00 PHT):**
  "Approved. Set `PORTFOLIO_ENABLED=true` in the backend settings
  file.", with conditions: change only this setting; publish no
  project; do not modify or delete the remaining empty test draft; no
  change to project records, staff permissions or database structures;
  restart the backend only if required; verify the Website tab and the
  existing Projects functionality, that the public Portfolio stays
  empty with "Portfolio coming soon", and that no project or photo
  became public; report the setting, the results and the Git status.
  "Do not proceed with production deployment or publish any real
  project. Those will be separate decisions." Done 15:01 PHT
  (`PROJECT_STATUS.md`, "Switched on").
- **First real Portfolio draft (owner, 2026-12-15, about 15:30 PHT):**
  the company profile (2026) is the source of project content and
  photos "for now"; missing details stay empty or are marked, never
  invented; photos are cut-outs of its pages until better files exist.
  The owner approved ("i approve") the proposed candidate (the
  residence in Valle Verde, Pasig City), the seven photos, the text and
  the public title "Valle Verde Residence" (Claude Code's
  recommendation: no client family name in public text without the
  client's agreement). Draft only; publishing stays the owner's
  decision (`PROJECT_STATUS.md`, "First real Portfolio draft
  prepared").
- **First publication (owner, 2026-12-15, about 15:44 PHT):** after
  looking at the draft ("all is good!") the owner asked "publish
  Valle Verde Residence". Published at 15:46 PHT. Claude Code had
  pointed out twice that the client's agreement to show the photos is
  not confirmed; the owner decided to publish. Unpublishing it or
  changing its public text or photos needs the owner's request.
- **Still the owner's decisions:** publishing any further project,
  production deployment, and whether to delete the empty test draft
  row. Until the owner asks, nothing more is published.

## Website editing by section, Home video and core values: decisions of 2026-12-15

The owner's requests (2026-12-15, about 16:20 PHT, after seeing the Home
video and the Photos tab): the video must be editable in Website
Management; photos and video belong with the section they are shown in,
not in a separate Photos tab; the words "Silent video" are not needed on
the public website; the core values become "C.A.R.E. as our CORE" with
the supplied texts, each value with one text for the internal team and
one for external stakeholders, behind two minimal buttons. How it was
built is Claude Code's; none of it is G3-reviewed; the owner can change
any of it.

- **Photos and video sit in their section's tab.** Website Management
  has one tab per section (Home, About, Services, Materials, Process,
  Reviews, Contact, Footer). A tab with photo spots has a "Text / Photos"
  switch (Home: "Photos & video"). There is no Photos tab any more.
- **Still one Photos document underneath.** All photo spots and the
  video are stored, previewed and published together, as before (W2).
  Splitting them per section would need a larger database change and a
  move of the published data. The page therefore says, before a publish,
  which other sections' photo changes go live with it.
- **The Home video is an upload, not a file in the code.** MP4 or MOV, up
  to 60 MB, 2 to 45 seconds, at least 640 pixels wide. The backend
  re-encodes every upload with `ffmpeg` (H.264, at most 1600 pixels wide
  and 30 frames a second, **sound, subtitles, location and camera
  details removed**) and keeps the first frame as a still picture. The
  files go to a PRIVATE bucket `website-videos`; the public site gets a
  video only through the backend and only while the published Photos
  document names it. One video is processed at a time. A server without
  `ffmpeg` answers video uploads with a plain message; photos are not
  affected.
- **Without an uploaded video the Home photos show**, as before the
  video. No video is built into the code (`src/data/siteHeroVideo.js`
  is `null`): the interim clip of 2026-12-15 was removed once the
  uploaded one was published, and was never committed.
- **No "Silent video" wording.** The hero card shows the caption (if one
  is entered) and a Pause/Play button; without a caption only the button.
- **Core values: two texts per value.** Up to six values, each with a
  name, a text for the internal team and a text for external
  stakeholders; the first letter of the name is shown large. The public
  page shows the internal text first and switches with two small text
  buttons ("Internal team" / "External stakeholders"). The owner's texts
  are entered word for word. The older simple values stay stored and
  show only if the new list is emptied.
- **The new fields are optional in the rules (W3).** Content stored
  before them stays valid as it is, so the database update changes no
  stored row and the website keeps working before and after it: a
  missing field is filled with the built-in value, and a save leaves a
  new field out while nobody has changed it. On a database without W3
  a changed core value or an uploaded video cannot be saved (the page
  says so in plain words); everything else saves as before.
- **W3 is a new migration, not a change of W2** (W2 is applied and
  final): `backend/sql/w3_website_later_fields.sql`, generated like W2,
  rehearsed on throwaway containers.
- **W3 approved for the shared database (owner, 2026-12-15, about
  17:21 PHT: "approve", after the complete SQL and its explanation)
  and applied there at 18:35 PHT** through `tools/shared-db/apply.mjs
  --from=P14` (backup, read-only checks, dry run, then the real run;
  every phase as expected). Both files are final since then; a further
  run needs the owner's new approval.
- **Owner, 2026-12-15 (about 18:40 PHT, "yes plase"):** upload the
  kickoff video through Website Management and publish it together
  with the C.A.R.E. core values; then remove the built-in clip and
  commit and push the work **without the clip file**. Done that
  evening (published 18:43 and 18:45 PHT). The clip shows staff and
  workers recognisably and comes from a file marked "For Checking":
  the company's and their agreement stays the owner's to confirm.
- **A video belongs in Website Management, not in the code**, so
  people's pictures stay out of the public repository.
- **Still the owner's decisions:** any further video or change of the
  published one; production deployment.

## Customers: decisions of 2026-12-16

The owner's decisions are quoted or named; the rest are Claude Code's
implementation choices under the owner's briefs, not G3-reviewed, and
the owner can change any of them.

- **Architecture (owner, approved in principle, 2026-12-16):** a
  separate Customer Management section; a contacts list per customer
  (several emails and phones); the same email may belong to several
  customers; **no automatic merging or linking**, staff confirm every
  inquiry link; customer access follows the existing "manage
  inquiries" permission; optional customer links on inquiries and
  projects and an optional originating inquiry on projects; creating a
  project from an inquiry; all existing records and functionality
  preserved. The inquiry's own contact details are never overwritten
  by a link. "Proceed with Customer Management first, independently of
  the email provider" (this lifts the earlier Phase 5 gate).
- **Project links in a table of their own** (`project_customer_links`),
  not columns on `projects` (Claude Code): every active staff member
  can read every column of `projects` (P1), so a customer ID there
  would be visible to staff without customer access.
- **No new column on `staff_profiles`** (owner's brief; same reason as
  for Projects: W1's identity guard lists every column).
- **H2 accepted (owner):** "Keep the block on deleting an inquiry that
  has an associated project. Archiving should remain the appropriate
  way to remove it from the active workflow."
- **Wiring stays in place, switched off (owner):** "Leave the Customer
  Management wiring in place on the running development site, with
  `CUSTOMERS_ENABLED` remaining disabled."
- **Checks inside the transaction (owner):** every critical structure,
  permission and RLS expectation is checked before `COMMIT`, a mismatch
  aborts; the checks from outside after `COMMIT` stay as a second
  layer; if one fails, the runner stops, leaves Customers off and
  writes a recovery report, with no automatic destructive rollback.
  The person-by-person checks stay outside the transaction to keep it
  short ("I prefer keeping the transaction shorter").
- **Migration 1 approved for the shared database (owner, 2026-12-16):**
  "approve, start P16/P17"; after P16 showed that inquiries could wait
  about 4–5 seconds during the change, P17 was approved separately
  ("I accept the estimated 4–5 second temporary wait"). Applied at
  16:55 PHT, every check passed (`PROJECT_STATUS.md`, "Customers
  (Migration 1)"). Both SQL files are final.
- **Still the owner's decisions:** switching Customers on and its
  real-use test (`docs/customers-activation-and-testing.md`), any
  staff member's rights for a live staff check, and the commits.

## Inquiry email: direction of 2026-12-16

- **Principle (owner):** "Braunwork owns the complete communication
  history of inquiries that originate through the Braunwork public
  website. External inquiries and unrelated company emails remain
  outside the system." The system must not become a general company
  inbox: no import or sync of unrelated Gmail messages, no tracking of
  conversations that began outside Braunwork.
- **Not decided yet (owner):** the provider (Resend recommended in the
  architecture validation of 2026-12-16, Postmark as fallback), its
  plan, the domain and DNS, the sender, retention and privacy. No
  account, DNS or email setting may be changed, no real customer email
  sent, and Gmail not disabled before the replacement is built and
  verified. Plan: `docs/email-communication-plan.md`.

## Inquiry email: step 0 decisions of 2026-12-17

Accepted by the owner ("yes, accept suggestions 1 to 4"), as proposed
by Claude Code that day:

- **Provider and domain:** Resend, on the company's own Resend account
  (signed up with the company Gmail) and the company domain
  `braunwork.com` (registered 2026-12-16; sending subdomain
  `mail.braunwork.com` verified 2026-12-17).
- **1. Sender:** "Braunwork Builders Corporation"
  `<inquiries@mail.braunwork.com>`. Customer replies go to a separate
  reply address on its own subdomain (`reply.braunwork.com`, planned;
  its DNS records are a later step the owner adds), so the company's
  normal mail is untouched.
- **2. New-inquiry notice:** sent to `braunworkbuilderscorp@gmail.com`.
- **3. Resend plan:** Free while building and testing; the paid plan
  (about USD 20 a month) only before go-live, decided by the owner then.
- **4. Privacy and retention:** customer emails pass through Resend (a
  US company): accepted. Messages that staff hold and then reject are
  deleted after 30 days. (The plan's default, not part of the four
  suggestions: a conversation is kept as long as its inquiry.)
- **Supabase backups (owner's look, 2026-12-17, screenshot):** Database
  → Backups says "Free Plan does not include project backups. Upgrade
  to the Pro Plan for up to 7 days of scheduled backups." So the
  shared database has **no scheduled backups** today; the only copies
  are the shared-stage runner's own backups. Recorded as a go-live risk
  (CLAUDE.md, "Known risks" 17); upgrading is the owner's decision,
  nothing was changed.
- Unchanged: no real customer email is sent, Gmail is not disconnected
  and no further DNS or account setting is changed before the
  replacement is built and verified (plan steps 2–10, each approval
  boundary as listed there).

## Implementation observations (not new product decisions)

These statements describe the inspected code and do not replace the confirmed
decisions:

- The frontend and backend currently use the confirmed stack.
- Code currently recognizes `admin`, `staff`, and a separate
  `can_manage_inquiries` permission. Inquiry permission enforcement and
  administrator safeguards are implemented in application/database code.
- The public contact section and footer display the shared mailbox address.
- Gmail OAuth configuration reads its allowed mailbox from runtime
  configuration. Development uses the testing mailbox
  `braunworktesting@gmail.com`; connection to the confirmed shared mailbox
  has not been done (no access yet).
- The backend has OAuth connection/status/disconnect, an admin Gmail inbox
  list with manual import of messages (and attachments) into inquiries, staff
  replies with Gmail thread headers and request-ID idempotency, and the
  customer confirmation queue worker. Automatic Pub/Sub synchronization is
  not implemented.
- The production server refuses to create the local development token
  provider in production because a Google Secret Manager provider is
  required. That production provider is not implemented yet.
- Shared database state (from read-only structure exports on 2026-11-25 and
  2026-11-27): `gmail_reply_outbound_enum.sql`,
  `gmail_reply_and_html_support.sql` and `gmail_inbound_import_attachments.sql`
  are applied; `public_inquiry_idempotency.sql` (Migration A) is not applied.
  The never-applied legacy `gmail_inquiry_confirmation.sql` and its unused
  code were deleted on 2026-11-27. *(State on 2026-12-12, from the shared
  stage's read-only checks and exports: Migration A, the last-admin fix
  and the W1 migration are applied there.)*
- The current checked-out branch is `arvin`; the latest verified Git checkpoint
  is recorded in [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Settings, Activity history (A1): decisions of 2026-12-16

- **Settings page (owner):** one admin page, `/admin/settings`, with
  three tabs: **Team** (the former Staff Management, moved in unchanged:
  invitations, activate/deactivate, Admin/Staff, inquiry, website and
  project access, the self and last-administrator protections),
  **Activity** (read only) and **System** (read only). `/admin/staff`
  keeps working and opens the Team tab. Not included: export, advanced
  filters, changeable settings.
- **Activity scope (owner):** staff invitations and changes (name, role,
  active, inquiry, project and website access), projects (created,
  edited, status, published, website changes, unpublished), customers
  (created, edited, contacts, archived, restored), website publishing,
  inquiry status changes. Projects keep their statuses (Cancelled is
  enough; no archive). Website pages keep the existing publishing (no
  unpublish feature).
- **Customer names, Option B (owner, 2026-12-16):** the history stores
  only the customer's permanent ID and shows the customer's CURRENT name
  when it is read. Old or new customer names and company names are
  never stored (not in the changes, the label or any other field); a
  change of name or company is recorded only as "changed". Contacts:
  only the kind (email or phone) and added/changed/removed, never the
  address or number. The database refuses anything else (three CHECK
  rules in `backend/sql/a1_activity_log.sql`).
- **Project names (owner, confirmed 2026-12-16):** the owner
  said to keep project names as snapshots "unless there is a specific
  privacy or security reason not to". There is one: an internal project
  name can carry a client's family name, and the first real project is
  named that way ("named as in the profile", `PROJECT_STATUS.md`). So
  internal project names are handled like customer names (ID stored,
  current name shown, a rename recorded as "changed"). The public title
  and public address of a published project are public and are kept as
  before/after values. Proposed by Claude Code for that reason; the
  owner then approved it: "I approve keeping internal project names out
  of Activity History. Store project IDs only, and use the current
  project name when displaying activity where available."
- **Staff names (owner):** kept as they were at that moment.
- **Who acted (owner):** always from the verified Supabase session on
  the backend (`req.user.id`), never from the browser (body, query
  string or headers). For staff changes, which use the server key, the
  backend names the administrator in its own header; the database
  believes it only for a server-key request and only for an active
  administrator, otherwise "Server (unidentified)". Work done straight in
  the database is "Database (direct)".
- **`ACTIVITY_ENABLED` (owner):** must be exactly `"true"` for the
  history to be read; off hides the Activity tab's content and calls no
  A1 function. Team and System keep working. The switch never stops the
  recording: once A1 is on a database, its triggers record every action
  whatever the switch says. The backend stays compatible with a database
  without A1.
- **System tab (owner):** read only. Staff invitation emails: the last
  attempt since the backend started, its result and time, or an honest
  "no attempt yet"; kept in memory only (a restart clears it; no new
  table). Nothing says "Working" or "Connected" because of an older
  success. Customer email (Gmail) is a separate section and is not shown
  as working because a mailbox is linked.
- **Not approved (owner, 2026-12-16):** applying A1 or its rollback on
  the shared database, Supabase settings, server or production settings,
  `ACTIVITY_ENABLED=true` on the live server, deployment, pushing.
  Each needs the owner's separate approval. Status:
  [PROJECT_STATUS.md](PROJECT_STATUS.md), "Settings: Team, Activity,
  System".

## Build Journey: decisions of 2026-12-23

- **Bring it back (owner):** the Build Journey of the mockups had been
  left out of the rebuilt public website without asking the owner. They
  asked for thoughts first and then decided: "yes, bring it back and
  prepare the per-project version". The home page section is back; the
  per-project version is built; its database script is prepared for
  the owner's approval.
- **Asked on 2026-12-23 (20:18 PHT), with the complete script shown:**
  approve the script and one run of P22/P23 on the shared database, and
  commit to `arvin` without pushing? The owner answered (about 21:25
  PHT): "do what u think is best". Claude Code took that as leave to
  decide both and decided: commit to `arvin` (no push), then the stage
  through the runner in a console window the owner types into (the
  owner's own paste of the connection string is the go-ahead for the
  run; without it nothing reaches the shared database). Pushing was not
  asked.
- **Outcome (2026-12-23, 21:30–21:33 PHT):** the owner pasted the
  connection string themselves and wrote "okay, continue" during the
  dry run; P0, P22 and P23 passed, `COMMIT` at 21:32:57 PHT. Both
  script files are final now; the rollback needs its own approval.
- **Each project shows its own progress (owner's idea, agreed):** staff
  choose the photos on the project's Website tab; the home page shows
  one project's journey and leads to it.
- **Before/After only where it exists (owner, mockup phase):** the
  frame with the line appears only for a project with both photos; the
  sample version has none.
- **Claude Code's decisions, open to the owner's change:** one photo
  per stage; journey photos must be among the photos ticked for the
  website; the Plan, On site and Before photos leave the gallery while
  the journey is shown; the journey shows with two stages or the pair;
  the home page features the newest published project with a journey
  (no picker); the heading and the three stage sentences are fixed
  text; no safety switch (a database without the script refuses a
  journey with a plain hint); the script tests itself inside its own
  transaction; the rollback refuses while any journey is stored.
  Status: [PROJECT_STATUS.md](PROJECT_STATUS.md), "Build Journey".

## Build Journey rework: decisions of 2026-12-23 (late evening)

- **Owner's feedback on the first build** (with a screenshot of the
  round 26 mockup's list: 01 Plan, 02 On site, 03 Turnover, and a
  "Before / After" entry): "it should be like this bro. look at round
  26"; a project's page should contain its Build Journey; the photos
  should be uploadable in the admin; "it can be a toggle on or off
  depending if it has the whole build journey or not"; "each photo
  could have description as well not just the whole thing". They asked
  for suggestions first.
- **Owner's decision (after the suggestion):** "yes, build it this way
  but as mention, i want you to think for me and do what is best! so
  always think outside the box when doing anything for this website".
  It covers: the round 26 look with four entries (also for the home
  page's samples); one "Build Journey" card on each project's
  "Website · public" tab with a switch, an upload or a choice per
  place, and a description per entry; a shortcut in Website Management;
  and PREPARING a second database script for approval. **It does not
  cover** running anything on the shared database, committing or
  pushing.
- **Asked on 2026-12-23 (22:44 PHT)**, with the script explained, its
  Build Journey part shown in the message and the complete file
  linked: approve the second database script and one run of it on the
  shared database (a dry run first, then the real change), and commit
  to `arvin` without pushing? **The owner answered (about 22:45 PHT):
  "yes go".** The run goes through the runner in a console window the
  owner types into (P24, then P25); pushing was not asked.
- **Outcome (2026-12-23, 22:55–23:02 PHT): the stage passed.** The
  work was committed first (`35539a5`, 22:46 PHT, not pushed). The
  owner pasted the connection string themselves; P0 (read only, backup
  copy saved) and the dry run P24 were as expected, and the real
  change P25 committed at 23:01:06 PHT: only the text of the one
  function differs, every row of all 31 tables is unchanged, every
  check passed. **Both P4 files are final from that moment** (never
  edit them; a later change needs a new, separately reviewed and
  approved migration; the rollback has never run there and needs its
  own approval). Claude Code's own decisions during the run: to let
  the dry run start after reading the P0 result, and the real change
  after reading the dry run's result. Record:
  [PROJECT_STATUS.md](PROJECT_STATUS.md), "Shared stage for the Build
  Journey switch and descriptions".
- **Standing wish (owner, 2026-12-23):** think for them and do what is
  best. Applied as: choose the best option, add improvements that
  clearly serve the goal, compare with the approved mockups before
  building, and say in a line or two what was chosen and why. Every
  built-in gate stays (shared-database runs only in the console window
  the owner types into; pushing needs their word; live content changes
  only when they ask; no invented company claims).
- **Two earlier points are replaced by this:**
  - "The sample version has no before/after" (mockup phase: "before
    and after should only be applicable if there is any"). The owner
    now wants the round 26 list, so the home page's sample version has
    the fourth entry too: two labelled sample photos in one frame,
    with a sentence that does not call them the same spot ("A real
    project compares the same spot before and after."). For a real
    project the rule stays: a Before / After only where both photos
    exist.
  - "The journey shows with two stages or the pair" is replaced by the
    switch.
- **Claude Code's decisions, open to the owner's change:**
  - The switch can be on only while Plan, On site and Turnover each
    have a photo (the owner's "whole build journey"); Before / After
    stays optional.
  - Descriptions: one for each stage and ONE for the Before / After
    pair (the two photos are one entry in the list), one line, at most
    200 characters; an empty one shows the standard sentence.
  - The Plan, On site and Before photos are never in the gallery,
    whether the switch is on or off, so switching never reshuffles the
    gallery. While the switch is off, those photos are not public at
    all (not listed, not served), and neither is any description.
  - Choosing or uploading a photo for a place ticks it for the website;
    taking it out of a place that is "Build Journey only" unticks it
    again (unless another place uses it or it is the cover); unticking
    a photo empties its place; the switch goes off when a stage loses
    its photo; the cover is never picked from the journey's own photos
    by itself.
  - "Upload photo" on a place adds the photo to the project's photos
    at once (the same limits and cleaning as on the Project tab; it is
    internal until published); its place in the journey is part of the
    draft and is saved with "Save draft".
  - The home page shows the newest published project whose Build
    Journey is switched on (no picker).
  - Website Management gets a "Build Journey" card and tab that say
    what the home page shows now and lead to Project Management. The
    journey itself is edited on the project (one project record, no
    second place to keep it).
  - A second database script (P4) instead of any change to P3, which
    is final. The journey is stored as seven keys (the five places,
    `shown`, `notes`); the earlier five-key shape is no longer
    accepted (no stored row has one, and the script refuses to run
    otherwise).
  - No safety switch: on a database without P4, a save with a Build
    Journey is refused with a plain hint, and "Clear the Build
    Journey" lets the rest be saved. (The shared database has P4 since
    2026-12-23, 23:01 PHT.)
  Status: [PROJECT_STATUS.md](PROJECT_STATUS.md), "Build Journey
  reworked".

## Company wordmark in the footer: decision of 2026-12-24

- **Owner's request:** with a wordmark file (the company name over a
  rule, then "CONSTRUCT • DESIGN • MODULAR CABINETS"): "add this cool
  logo somewhere on the website as well".
- **Owner's decision on the spelling:** the file spells the name
  "BROWNWORK BUILDERS CORPORATION"; the logo, the domain and the site's
  texts say "Braunwork" (confirmed by the owner on 2026-12-13). Asked
  whether "BROWNWORK" is the intended spelling for this wordmark, the
  owner answered **"yes proceed"** (2026-12-24, about 01:18 PHT). The
  wordmark stays exactly as the file has it; the site's own texts stay
  "Braunwork".
- **Claude Code's decisions, open to the owner's change:** the footer
  of every public page as the place, as a centred sign-off between the
  lists and the last line; the lettering turned light for the dark
  ground (same shapes, nothing redrawn; not an official file, like the
  light main logo); "yes proceed" read as leave to commit to `arvin`
  without pushing.
  Status: [PROJECT_STATUS.md](PROJECT_STATUS.md), "Company wordmark in
  the footer".

## Several pictures per service and material: decisions of 2026-12-24

- **Background:** the owner asked for a review of the company's own
  photos and videos (a folder on this PC, read only) with
  recommendations first: "Do not assume that every image should be
  published. Present your recommendations first so I can review and
  approve the selections." The Portfolio selection stays with the
  owner. The review page is outside the repository and stays local;
  company pictures are never copied into this public repository.
- **Owner's decision (2026-12-24):** asked whether the shortlisted
  pictures could go on Services and Materials, the owner was offered
  "swap" (one photo each, as today) or "add" (several pictures each,
  which needs new photo places and so a database change with its own
  approval). Answer: **"2. add yup! just make it look professional as
  usual!"** It covers building the feature on this PC and PREPARING a
  database script for approval. **It does not cover** running anything
  on the shared database, uploading or publishing any picture,
  committing or pushing.
- **Asked on 2026-12-24** (with the script explained and the complete
  file linked): approve the database script W4 and one run of it on
  the shared database through the runner, a dry run first and then the
  real change, and a commit to `arvin` without a push? **The owner
  answered "go" (2026-12-24, about 08:49 PHT).** That covers this one
  script, one run of it and the commit; not a push, and not uploading
  or publishing any picture. **The run: 2026-12-24, 08:52–08:55 PHT,
  every phase as expected** (`COMMIT` 08:54:32 PHT; the owner pasted
  the connection string themselves; details in `PROJECT_STATUS.md`,
  "Shared stage for W4"). The files in `backend/sql/w4_*.sql` and
  `tools/website-sql/w4-inputs.json` are final now, like the earlier
  ones.
- **Asked on 2026-12-24** (with a table of the proposed pictures per
  place and the open points: clients' homes and shops, two pictures
  with team members, material names matched by eye, one further
  service left on its sample): approve this selection for upload and
  publishing on the website, as it is or with changes? **The owner
  answered "okay go but they can be reflected on the website
  management and change right or modify?" (2026-12-24, in the
  morning, after the W4 run).** That covers uploading this selection and publishing the
  Photos document once; the answer to the question is yes (each
  picture can be replaced, re-described, reordered or removed in
  Website Management). **Done 2026-12-24, published 09:12:07 PHT**
  (details in `PROJECT_STATUS.md`, "First company pictures
  published"). Not covered: any later change of these pictures, a
  commit of the record, a push.
- **Still the owner's, each on its own word:** any change of the
  published pictures; the clients' agreement for pictures taken in
  their homes and shops; the names of the materials shown; every
  further upload and publish (they change the live website).
- **Claude Code's decisions, open to the owner's change:**
  - Up to 8 pictures per service and 4 per material: enough for
    variety, few enough to load quickly and to keep the tile calm.
  - The pictures share the tile's own frame (arrows, fine lines, a
    count, full screen on a click) instead of a new gallery section:
    the page looks the same at rest and nothing is added that does
    nothing.
  - The full-screen view of the project page is reused, so the site
    has one such view.
  - On a phone the tile shows the count and opens the full-screen
    view, where a swipe works, instead of small arrows on a small
    picture.
  - Each further service gets its own photo place (eight places,
    because the list holds up to eight names), with the sample chosen
    by its name until a photo is published.
  - A further picture of a service needs a description (it is content
    and appears as the caption full screen); a further close-up of a
    material does not (decoration, like the first close-up).
  - The size limit of the Photos document rises to 32768 bytes; the
    page says so plainly if a document is still too large.
  - Still one Photos document: no way to publish one section's or one
    tile's pictures alone (unchanged rule of 2026-12-15).
  - A new plain message before sending when a document is too large
    altogether.
  Status: [PROJECT_STATUS.md](PROJECT_STATUS.md), "Several pictures
  per service and material".

## Asset integration: decisions of 2026-12-24 (afternoon)

- **The owner's brief:** three shop projects from a new folder, a
  company reel as the Home background video, the kickoff footage
  behind Process ("Do not confuse these two assignments"), a real fix
  for service photos that looked cropped when clicked, Services as
  selected photographs and Projects as the complete stories, a simple
  Website Management, and: "Before making any shared database, SQL,
  migration, security, environment, production, or destructive
  changes, stop and explain the proposed change. Wait for my explicit
  approval." and "Do not publish unapproved project content."
- **Approved by the owner on 2026-12-24** (to one question naming two
  actions on the live system; answer: "all good just make the [studio
  picture] with the logo be the cover photo"): replacing and publishing the
  Home video with the cut from the day-two reel and the caption "On
  site, day two"; creating the three projects with their pictures as
  unpublished drafts. Both done that afternoon (15:21 and 15:23–15:24
  PHT).
- **Not approved, so not done:** publishing any of the three
  projects; any database change.
- **Staff pictures (owner, 2026-12-24):** the staff agree to appear;
  no names, positions or sentences about them. Claude Code's
  proposal, which the owner let stand: no new page; the About page's
  team frame holds several pictures, chosen in Website Management →
  About. It needs a database change and is not built.
- **Claude Code's decisions, open to the owner's change:**
  - The service pictures full screen are always shown whole (never
    cropped, never stretched); the fix is in the style sheet alone.
  - The Home clip is rooms only (nobody in view), 12.6 seconds, one
    shot trimmed at its edge.
  - The kickoff footage does not become a project or a gallery (the
    brief); its cut for Process holds only shots of the team in the
    black uniform, and leaves out two shots of men working without
    gloves or eye protection.
  - A Build Journey only where the pictures show one (the matcha
    shop); no before/after was forced on any project.
  - Emoji stay out of website text; the owner's captions keep their
    wording.
  - The three business names stay out of this public repository until
    the projects are published.
  Status: [PROJECT_STATUS.md](PROJECT_STATUS.md), "Services
  full-screen view fixed; Home video replaced; three commercial
  projects saved as drafts".

## Highlights of the first screen, a video behind Process, more team pictures (W5): decisions of 2026-12-24 (evening)

- **Owner's requests (2026-12-24, afternoon):** the kickoff footage
  behind Process; "on the website management there should be an
  option where u can choose the 2,3,4 that u can feature and they can
  only feature what is inside"; the staff pictures without names,
  positions or sentences about them. On the plan (one script for the
  three, project videos and captions later), the owner answered "just
  approve and do what u think is best". That covers building; the run
  on the shared database, uploads and publishing each still need the
  owner's word.
- **Claude Code's decisions (the owner can overrule each):**
  - Highlights are optional entries in the Home document: a published
    project by its public address, a service tile by its place 1 to
    6. The website skips a pick that is no longer there and fills the
    places with the newest published projects and then the tiles, so
    the first screen never has a hole.
  - The three old Home cards are retired: kept in the stored
    documents, no longer shown or edited.
  - Beside a highlight the large photo's caption is hidden; its
    "Sample photo" label stays.
  - The Process video works like the Home video (muted, looping, only
    on screen, the photo as fallback).
  - The team frame holds the team photo and up to 7 further pictures;
    each needs a description; no names or positions.
  - A link between projects and service tiles waits until more
    projects are published.
  - Project videos played on a click and a caption per project picture
    are a later, separate script (P5).
- **Script W5** (`backend/sql/w5_website_highlights_video_team.sql`,
  SHA-256 `1defec52…2871d`): built like W4. Asked with the script
  explained, the owner answered "okay, continue" and pasted the
  connection string in the runner window themselves; applied on the
  shared database on 2026-12-24 (`COMMIT` about 17:56:29 PHT), every
  phase as expected.

## Process video published: decisions of 2026-12-24 (evening)

- **Owner:** "yes, upload the Process clip and publish it". Uploaded,
  previewed and published through Website Management (Process →
  Background video) at 18:05:03 PHT; only the Process video changed.
- **Claude Code's decisions (the owner can overrule each):** the
  description ("The team in black uniforms arriving at a unit,
  measuring the rooms and taking out an old door") and the caption
  ("Kickoff day"), naming no person or position; the caption and Pause
  button moved just below the fixed top bar and onto the page column,
  because a visitor who clicks "Process" in the menu could not see
  them.

## Three commercial projects published: decisions of 2026-12-24 (evening)

- **Owner:** "i just wanna see and publish the 3 new projects urself".
  Published through each project's Website tab: "Joie" (18:54:42),
  "Matcha Mama" with its Build Journey (18:54:56) and "Azure Form
  Pilates Studio" (18:55:11 PHT); the drafts as saved that afternoon,
  unchanged.
- **Claude Code's decisions (the owner can overrule each):** the order
  of publishing, so the studio (with the owner's chosen cover, its
  logo sign) is the newest and leads the three on the home page; the
  home page's places 2 to 4 stay automatic (no highlight chosen).
- **Not decided here:** the clients' agreement, the year and scope of
  each project, "Opening soon" in the studio's text.

## Team pictures published: decisions of 2026-12-24 (evening)

- **Owner:** "yes, blur the name stickers and show me", then "yes,
  publish your suggested team pictures and replace the current one".
  Published through Website Management (About → Team) at 19:35:58 PHT:
  the team picture replaced and 7 further pictures added; only About's
  photos changed.
- **Claude Code's decisions (the owner can overrule each):** the name
  stickers retouched away (filled with the shirt fabric beside them)
  instead of blurred, because a blur left visible grey patches; the
  welcome board in the group photo made blank (it named another
  company and the venue); which picture leads; the order, team-building
  and on-site pictures taking turns; every description, naming no
  person or position; four prepared pictures left out because only 7
  further pictures fit.
- **Rule kept:** no picture of the team with a readable name goes on
  the website; the originals stay untouched in the company's folder.

## Matcha Mama's Build Journey and the stage names: decisions of 2026-12-24 (evening)

- **Owner:** the Build Journey should show the building, not people,
  with a before and after cut from the company's film, and other
  names than "Plan" and "On site"; "give me suggestion first". After
  the suggestion: "yes, go ahead and prepare it for preview"; after
  the preview: "yes, publish it and commit to arvin and push".
  Published at 20:43 PHT.
- **Names (site-wide):** "Bare shell" and "Build-out" (then Turnover
  and Before / After as before). Only the shown words changed; the
  stored keys stay `plan` and `site`, so no database change.
- **Claude Code's decisions (the owner can overrule each):** the two
  names and their standard sentences; Bare shell = the bare ceiling,
  Build-out = the fit-out photo with nobody in view, Turnover = the
  shop front (the cover); Before / After = the film frames at 8.5 s and
  46.0 s (they line up; full-size 1080-pixel frames, softer than the
  photos at full screen); the four descriptions. Rejected: pictures
  with workers or a person at the edge, and two dark film frames.
- **Rule kept:** the earlier stage pictures stay in the project's
  internal photos; nothing was deleted.
- **Changed again (owner, same evening):** "S05 … lines up with S01
  … just remove the worker on it if u can manipulate it, this is
  better than the bare and before u use", then "yes, publish it and
  commit to arvin and push". Published at 21:21 PHT: Bare shell and
  Before = S05 with the worker retouched out; Build-out = S01; After
  = a matching crop of S01; Turnover unchanged.
- **Claude Code's decisions (the owner can overrule each):** removing
  the worker with an inpainting model run on this PC (nothing sent
  anywhere), his shadow and pencil marks included, the scaffold rail
  kept from the original; aligning S05 to S01 on four hand-picked
  points and cropping both to 3:2; the new descriptions; unticking the
  film's After frame from the gallery.
- **Rule Claude Code followed (the owner can change it):** a retouch only removes a person, a name or clutter that
  is not part of the work; it never adds or changes the work itself.
  The copy with the worker stays marked "not for the website".
- **After = Turnover (owner, same evening):** "bro the after image for
  the matcha mama should be the turnover". Published at 21:57 PHT:
  After = the shop front (the Turnover photo and cover); Before stays
  the retouched bare corner. The slider now wipes from the bare corner
  to the finished shop, two different views, as the owner chose.
- **Claude Code's decisions (the owner can overrule each):** the
  Before / After description "From bare boards and scaffolding to the
  finished shop." (the "same corner from the same spot" sentence is no
  longer true); unticking the matching crop of S01 so it does not stay
  in the gallery (its file stays in the project's photos); publishing
  right after the preview, as told to the owner beforehand.

## Project films (P5): decisions of 2026-12-24/25

- **Owner:** asked where the company's project videos should go; after
  Claude Code's recommendation (a "Watch the film" tile inside each
  project, not a separate video page): "yes, build the Watch the film
  for the projects". A further condo video (Mall of Asia) was looked
  at for a Build Journey; then: "i think it is completely different
  how about we leave out the condo at mall of asia for now an d just
  do the video for the 3 products". So the condo is parked (nothing
  of it on the website) and films were made for Joie, Azure Form
  Pilates Studio and Matcha Mama only.
- **Owner, the database change:** "yes, open the window and run the
  film database change" (P30 and P31, applied at about 01:23 PHT on
  2026-12-25). **Uploads:** "yes, open the window and upload the 3
  films as drafts". **Publish:** "yes, publish the 3 films and commit
  to arvin" (published 02:39–02:40 PHT; committed on `arvin`, not
  pushed).
- **Claude Code's decisions (the owner can overrule each):**
  - one film per project, as the first tile after the cover, played
    only when a visitor opens it, always without sound; an upright
    film stays upright in the viewer; the public project list does not
    mention films;
  - the limits (up to 2 minutes, 100 MB per upload, 40 MB once
    cleaned, 10 uploaded films per project) and the private bucket
    `project-videos`; a replaced or removed film stays in the
    project's films (nothing is deleted), like photos;
  - the cuts: Matcha Mama the company's whole build film without its
    logo card (the team in uniform shows, no name readable); Joie the
    whole film without its logo card; Azure Form only the building and
    the empty studio (left out: the client and guests, a board naming
    a person, the mall sign, the logo card), so its film is 16 s of a
    61 s video;
  - the order of publishing (Joie, Azure Form, Matcha Mama), so the
    public project list kept its earlier order: publishing moves a
    project to the front;
  - Matcha Mama's tile picture left as the film's first frame (the
    bare site), because it honestly shows where the build started.
- **Not decided here:** the clients' agreement to show the films (as
  for their photos); a caption per project picture (not built); the
  condo project.

## More places for the website's own pictures and words (W6): decisions of 2026-12-25 (night)

- **Owner:** "yes, build and test the database change on this PC"
  (after Claude Code's plan: only the rules change, no stored content,
  tables or permissions; tested on throwaway copies first; a run on
  the real database needs its own approval and the owner's console
  window). Not decided: running it on the shared database, uploading
  the 13 waiting photos, committing.
- **Claude Code's decisions (the owner can overrule each):**
  - 16 pictures per service (15 further), up to 6 pictures of a
    material group as a whole, up to 5 further pictures of a further
    service, one description of up to 300 characters per further
    service; the Photos size limit doubled to 65536 bytes so every
    list can be full at once;
  - a further service gets a page of its own only once it has a
    description or further pictures (an empty page helps nobody); its
    number follows the six; the footer links to it only then;
  - a material group's own pictures come first on its page, numbered
    from 1, and each needs a description (it is the caption);
  - the earlier generator tests for W4 and W5 accept rules that are
    the same or wider, since W6 widens them; the applied W2 to W5
    files themselves are unchanged.
- **Owner, 2026-12-25 (evening):** "yes, open the window and
  run the database change" (asked: open the console window and run the
  dry run and then the real database change for the new picture and
  description places on the shared database). Run P0, P32 and P33 at
  20:35–20:40 PHT, `COMMIT` about 20:39:22 PHT, every phase as
  expected (`PROJECT_STATUS.md`, "Shared stage for W6"). Claude Code
  gave the go for P33 itself after reading a clean dry run, as the
  approval covered both steps; the W6 files are final from now on. Not
  decided: uploading the 13 waiting photos, committing.
- **Owner, 2026-12-25 (night):** "yes, open the window and upload the
  13 photos", and after the drafts and the preview, "yes, publish the
  12 photos" (asked: publish these 12 photos to the live website now,
  with the study wall under Interior Fit-out). Published at 21:34:32
  PHT (`PROJECT_STATUS.md`, "12 photos published in the new places").
  Claude Code's decisions on the way, each told to the owner before the
  publish: A046 held back (a handbag and household things on the
  counters, a possible reflection of a person in the window); the
  study wall A080 under Interior Fit-out (the review page left it
  open); C049 described as "beside the door" (the photo does not show
  it is the front door); no description written for Interior Fit-out
  (only the owner's or the company's words). Not decided: A046, a
  description for Interior Fit-out, committing this record.

## Services, Materials and the team made clean and level: decisions of 2026-12-25 (night)

- **Owner:** "bro, i think the services and meet the team layout is not
  good at all, i understand what you are trying to do u want to be
  creative but i think its too simple and the picture going on
  different places does not work for me, it should be clean
  professional and premium looking". After looking at the rebuilt
  pages: "yes, update the notes and commit to arvin and push it". This
  replaces the "asymmetrical image arrangements" of the brief of
  2026-12-25 for these pages; the rest of that brief stands (distinct
  from the Projects page, no crop that damages a photo's composition,
  each caption with its own photo, nothing invented).
- **Claude Code's decisions (the owner can overrule each):**
  - the further photos in level rows that fill the column, in their
    order, each whole, one height per row; a row that would be too high
    is made narrower instead of cropping; a photo that would be a sliver
    beside another stands alone; on a phone mostly one per row;
  - every service's first photo in the same upright frame (4:5),
    trimmed at its edges around its part to keep in view (full screen
    shows it whole); the team's group photo across the column;
  - a material's chapter on the same line as the lists (column 7);
    materials without photos as full-width lines;
  - the next service beside its photo in a 4:5 frame instead of a wide
    dark strip;
  - small pictures in the lists of services and material groups (a
    sample photo shows its number instead: too small for its Sample
    label);
  - the six home tiles in one 4:5 frame in level rows, which also
    removes round 27's stepped middle column (told to the owner before
    the approval; it can come back if wanted).

## A service's page shows only that service; the next service and the picture cards: decisions of 2026-12-25/26 (night)

- **Owner:** "when a service is clicked remove the materials and projects
  because it will be overwhelming, just stick to what is cliekd", and for
  the two parts after the photos "make it look premium … maybe draft 3
  designs for each". After the local round 28: "the look inside and the
  Picture cards / but make both much more better than it is. no need to
  show me just use this but improve it make it more visible, appealing
  to the eye and much more premium".
- **Claude Code's decisions (the owner can overrule each):**
  - the next service with its number in outline figures, as on each
    service's opening, and two or three of its first photos, large: a
    photo that would make the row low (below 0.36 × its width) is
    passed over for a later one of the first six (`lookPick`); one
    photo only when the service has one;
  - every photo there whole in its own shape, the row ending with the
    column; on a phone a sideways row that may peek past the edge;
  - the picture cards with a fine line carrying the number, the count
    and an arrow, level in every card; the service's words over the
    photo only when pointed at (little text at rest);
  - the same cards for the other material groups on a material group's
    page (the round-28 choice applied there too, for one look); a group
    without a photo shows its number and the names of its options
    instead of an empty frame;
  - cards large enough to see: three to a row for five or six cards
    (the six other services as two rows of three, about 413 px wide at
    1440, instead of six small ones in one row), four for four; three
    per row on a tablet.

## The full-screen view's fixed frame: decisions of 2026-12-26

- **Owner:** "yes, build the fixed frame so nothing is cropped but make
  sure it is not too small or not too big, show me how big it is first";
  after the sheet of sizes: "yes, keep this size, commit to arvin and
  push it".
- **Claude Code's decisions (the owner can overrule each):**
  - one frame shape per screen, from the shapes of the published photos
    (half of them upright): 4:3 where the room is wider than tall (the
    shape of the small photos under it and of the project tiles), 4:5
    where it is taller, so upright photos stay large on a phone;
  - as large as the room allows, at most 1200 × 900 (upright 720 × 900),
    so a very large screen keeps a calm margin;
  - a margin of the frame's lighter ground on every side (20 px, 10 px on
    a phone), so the frame is visible with a wide photo too; a photo is
    never enlarged past its own size;
  - the frame on every full-screen photo view (services, materials, the
    team, projects), so they match; the film player keeps its own;
  - on a phone on its side the row of small photos goes, so the frame
    gets most of the height; the caption on a phone has room for three
    lines, so the frame never changes size between photos.

## Admin pages made calm and dark: decisions of 2026-12-26

The owner's brief asked for the routine choices to be made without asking
("Do not ask me to decide every small design detail"); these are Claude
Code's, except where the owner is quoted.

- **The frame (owner):** asked whether the shared sidebar and background
  may change on every admin page, the owner chose "Yes, restyle the frame
  (Recommended)". The content of Website Management and Settings stays
  as it was; only the frame around it changed.
- **Three states, display only:** New, In progress (in_progress and
  waiting), Closed (resolved and archived). The backend already treats
  Waiting like In progress (reminders count it as open) and Archived like
  Resolved; no email, permission or other rule tells them apart (only the
  database's list of allowed values names them), so showing them apart
  only added things to look at. No stored value changes: picking the current state saves
  nothing; In progress saves `in_progress`, Closed saves `resolved`.
  Merging the stored values (a database change) was not proposed; it
  would need the owner's approval and gains nothing on screen.
- **The list opens on Open:** closed inquiries are one click away
  (Closed, All). The sort dropdown was removed (newest first is what the
  list is for; the backend still accepts the sort parameter).
- **Reminders kept:** the reminder on an inquiry is how staff are told to
  act; the Dashboard shows the ones due (overdue and today together) and
  what is coming up only when there is something. The three always-shown
  boxes and the six counters were removed; the counts live beside Open,
  Closed and All in Inquiry Management.
- **Quoted emails:** hidden only when recognised for certain; when in
  doubt the whole email is shown; the full email is always one click
  away; the stored email is never changed. Accepted limit: an Outlook
  reply header counts as the start of a quote that runs to the end
  (that is how Outlook writes replies), so an answer typed inside an
  Outlook quote needs "Show full email".
- **Sign-in failures:** an unreachable Supabase is reported as such (503)
  after one quick retry; a refusal stays 401. Nothing about who may sign
  in changed.
- **Confirmation timing:** the sender is woken right after a saved
  inquiry instead of waiting for its next minute. The provider, keys,
  reply addresses and matching stay as they were (no approval asked for,
  none needed).
- **Not done (optional ideas, not built):** threading the first staff
  reply under the confirmation email in the customer's mail program; a
  notice to staff when a customer answers.

## Admin look lightened: decisions of 2026-12-27

- **The look (owner):** the owner found the dark admin "too dark". Shown
  two lighter options side by side (A: the same look on a lighter
  neutral grey; B: light pages with the dark sidebar, which Claude Code
  recommended), the owner chose A: "i like the soft charcoal".
- **How (Claude Code):** the colours became roles in one palette block,
  so a later change of the look is one place; the sidebar was lifted with
  the pages (`#1b1a19`) so the frame does not stand out as a black bar;
  text colours were lifted so each stays at least 4.5:1; text over photos
  and the viewers keep their colours. Grounds stay neutral grey, not
  brown (the owner's standing wish).
- **One step lighter (owner, the same night):** after seeing it, the
  owner asked "make it a little lighter". Claude Code lifted every ground
  by the same small step (page ground `#343332`, sidebar `#242322`) and
  the two faintest greys with them, so the look keeps its order and every
  text colour stays at least 4.5:1.

## All projects page and project order (P6): decisions of 2026-12-27

- **What to build (owner):** "yes, build the all projects page and the
  project order", on this PC only ("nothing published or pushed" was
  the wording of the approval question). The shared-database run, a
  commit and a push each needed the owner's own word (both given that
  evening, see below).
- **Where the order lives (Claude Code):** in Project Management
  ("Website order"), not in Website Management: the owner's brief of
  2026-12-26 says not to change Website Management, and the order is
  about projects (one project record). Administrators only, like
  publishing.
- **What the order means (Claude Code):** the placed projects come
  first, in the order given; every other published project follows
  newest first, as today; an empty order is today's order. So a newly
  published project never needs placing, and nothing has to be kept up
  to date by hand. The first-screen highlights stay a separate choice.
- **How it is stored (Claude Code):** ONE row in a small table of its
  own (a list of public addresses), not a number on every project: one
  save is one row, two people saving at once are caught by the row's
  date (the second gets "reload"), and no project row is touched. Who
  saved and when is stamped by the database. A project that is not on
  the website cannot be placed; one that is unpublished later is simply
  skipped.
- **No new switch (Claude Code):** it belongs to the website side
  (`PORTFOLIO_ENABLED`). A database without the script keeps today's
  order and the view says "Not ready yet.".
- **Not in the Activity history (Claude Code):** an order change is not
  recorded there (A1's script is final and lists its tables); the row
  itself says who saved last. A record of every change would need a new
  approved migration.
- **The all-projects page (Claude Code):** address `/portfolio` (the
  project pages already live under it); 18 cards at once and "Show N
  more", so 54 projects never arrive as one wall of pictures; the same
  category choices as the home section; real projects only, never a
  sample. The crumb leads back to the home page's Projects section.
- **Shared database run (owner, 2026-12-27, about 20:05 PHT):** shown
  the script, what it adds, who may do what and the test results (with
  the 18 of 46 of the first rehearsal explained), the owner answered
  "yes, open the window and run the database change". That covered the
  one run of P34 and P35; it passed (`COMMIT` about 20:12 PHT). The
  two SQL files are final from then on. A commit and a push were asked
  separately; the owner answered "yes, commit to arvin and push it"
  (about 21:55 PHT), and both were done.

## Featured projects (the star) and the shorter status row: decisions of 2026-12-27 (night)

- **A star instead of the order page (owner):** after seeing the
  "Website order" page the owner asked for something easier ("what if
  theres a thousand publish project? we have to manually click those one
  by one … just add a feature project on the side of each project …
  that will show up in first and others just follow"), asked for Claude
  Code's view first, and then decided: "yes, build the feature star and
  feature those six and remove the website order, we only want it a star
  beside each project".
- **How many (Claude Code, agreed by the owner's answer):** at most six
  featured projects. The owner had said "3 projects or 4"; six fills the
  first three screens of the home Projects row (two pictures at a time)
  and one row of the all-projects page. The limit is one number in
  `shared/projectOrderSpec.js`.
- **Their order (Claude Code):** the order in which they were starred.
  No arrows and no numbers to type, as the owner wants only a star; to
  move one, take its star off and give it again.
- **No new database change (Claude Code):** the stars are kept in the
  one-row table the P6 script added that evening, as the list it already
  holds. So nothing was run on the shared database for the star, the P6
  files stay as applied, and the public list needed no change.
- **Saved at once (Claude Code):** a click on a star is the save, with
  one line that says what happened; a save that someone else got in the
  way of is refused and the list shown again, never retried by itself.
- **"Featured" in the row above the list (Claude Code's addition):**
  with a thousand projects the featured ones must be findable in one
  click; the button shows only while something is featured.
- **Shorter status row (owner: "we do not need a lot of status for this
  just keep the most relevant one"):** All projects, Active, Completed;
  Cancelled only while a cancelled project exists. Claude Code kept the
  five stored statuses (changing stored values is a database change and
  was not asked): only the row above the list and its filter changed.
- **Which six and in which order (owner: "u decide the project order";
  Claude Code's choices):** Alabang Residence, Valle Verde Residence, The Grove Residence,
  Shangri-La Place Residence, Tivoli Royale Residence and Central
  Azucarera de Bais Office Pantry, in that order: two kitchens, a dining
  room with a library wall, a living room, a walk-in closet and an
  office pantry, each a project with several photos. Proposed first
  with Shangri-La Place leading and Silang Residence fifth; after a
  look at the covers Claude Code led with Alabang (its cover fills the
  row's 4:3 frame whole, Shangri-La's is upright and gets trimmed
  there) and put Tivoli Royale in place of Silang (Silang's cover is a
  plain utility corner), and told the owner so. A star is one click to
  take off again.
- **Commit and push (owner):** asked after the six were featured, the
  owner answered "yes, commit to arvin and push it" (about 23:20 PHT);
  both were done.

## Reviews section: decisions of 2026-12-28

- **Which point (owner):** of the seven open points of the public-site
  review, "go for 4 please for now" (the reviews section).
- **Background (owner, from four proposals; A was Claude Code's
  recommendation):** "yes, use the living room": the living room of
  Two Roxas Triangle Residence. A home like the homes the reviews are
  about, calm and dark so every review reads cleanly, and not a kitchen
  because Contact already shows one.
- **Order (proposed by Claude Code, approved by the owner: "publish the
  new order"):** the three longer reviews first, "Sooo good!✨" kept and
  moved last, the notable mention last as before.
- **Not changed (Claude Code's choices, told to the owner):** no review
  is reworded, also where a client spells the name differently; hiding
  a review and the showing of full client names stay the owner's and
  the company's decisions.
- **The photo's description (Claude Code):** "A living room with a sofa,
  a media wall and sheer curtains"; it names no client or place.
## Video reviews (W7): decisions of 2026-12-28

- **The request (owner):** "add those 2 video review just cut
  unrelevant stuff from the video so only retain the important ones";
  the two reviewers were named by the owner.
- **Which video is whose (Claude Code):** the studio speaker says her
  own name; the home video is Alex Gonzaga's by the owner's word.
  Nobody was identified from a face.
- **The cuts (Claude Code):** Sam's keeps her introduction and her
  whole review, without the passage about her vision and without any
  event or guest footage; Alex's is kept whole. No spoken word inside
  a kept part was removed.
- **Where they go (Claude Code, following the approved round-27 card
  style):** the first cards of the Reviews row; nothing plays in the
  row; a click opens the video full screen with its sound. Sam first.
- **How they are stored (Claude Code):** in the Photos document, as
  `reviews_videos`, up to 6; a review upload keeps its sound, up to 90
  seconds. That needed a rule-widening database change (W7), built
  like W4 to W6.
- **Website Management (owner's request needed it):** one new part in
  the Reviews tab; nothing else there was touched.
- **Database run (owner):** asked with the script explained, "yes,
  open the window and run the database change"; the owner pasted the
  connection string themselves.
- **Upload and publish (owner):** "yes, open the window and upload and
  publish the 2 videos", with the words Claude Code proposed: the
  names, no line under them, and the quotes "It came out perfect."
  and "Sobrang good din sila, sobrang bait ng owner".
- **Hidden mention and studio line (owner, later that night):** "yes,
  hide the mention and add the studio name"; done through the page.
  The line is "Azure Form Pilates Studio" (Claude Code: the name she
  says in her own video, as the published project is titled).
- **The line under a video review's name (Claude Code):** the line
  alone, or "Video review" when there is none; "<line> · Video
  review" was cut on a phone.
- **A video reviewer's home (owner):** the owner said which published
  project is the home of one of the video reviewers. Not written in
  this public repository (Claude Code); nothing was renamed or
  relinked.
- **Reviews background (owner, 23:26 PHT):** from three proposals of
  the Alabang Residence photos (kitchen, living-room wall unit,
  vanity) the owner chose "the living-room shelves", Claude Code's
  recommendation (calm, reads as a home, the text stays readable);
  published through the page. Smaller than the photo before it (1024
  px against 1500), said before the choice.
- **Left to the owner:** the four unused stills.
- **Commit and push (owner):** asked after the two videos were
  published, the owner answered "yes, commit to arvin and push it";
  both were done.

## Before and After folder: decisions of 2026-12-29

- **Owner:** the videos are source material only and never go on the
  website; pictures from them go into Projects and the Build Journey;
  nothing is published ("Do not publish or deploy anything."). Then,
  after the proposals: "yes, open the window and save both as drafts".
- **Claude Code's choices, told to the owner on the review page before
  the sign-in:** which folder belongs to which published project (two
  certain matches, four sets left unmatched instead of guessed);
  photos before video frames (Mandaluyong Residence uses no frame at
  all); which frames (people, personal belongings, overlay text and
  logos avoided; the timestamps are in the status file); reusing the
  published photos instead of uploading them again; the wording of
  the six descriptions (only what the pictures show); cutting a logo
  strip off two photos and removing one faint overlay letter from a
  frame, each on a copy.
- **Owner, after asking whether the videos matched nothing:** "yes,
  make the four new projects as drafts".
- **Claude Code's choices for the four new drafts, told to the owner
  before the sign-in:** the four names (place names in the style of
  the published titles and the videos' own words; "Suit It Up,
  Makati" follows the published "Suit It Up, Molito" and names a
  client's business, which is the owner's call before publishing);
  type, category and place of each; which frames, their order, the
  cover and the wording; the company's own two photos of the
  Mandaluyong kitchen instead of video frames; leaving out every
  frame with workers, personal things or a safe; replacing two weak
  frames before uploading.
- **Owner, after the drafts were committed:** "yes, open the window
  and publish all six drafts".
- **Claude Code's choice, told to the owner before the sign-in:** the
  publishing order, so that Mandaluyong Residence (photos, the
  sharpest journey) is the newest and becomes the home page's Build
  Journey in place of Matcha Mama, and the six sit behind the starred
  projects in a chosen order. The four placeholder names went live as
  they were.
- **Left to the owner:** the four names (a rename changes nothing of
  the address unless the project is unpublished and published
  again); the clients' agreement.
- **Owner, later that morning:** "they are all so low quality";
  "maybe just unpublish and draft quezon city and antipolo for now the
  others look okay"; better same-angle pictures for White Coat and
  Suit It Up; then "yes, open the window again and add the sink
  photo" (Mandaluyong Residence). Done 11:08–11:13 PHT.
- **Claude Code's choices, told to the owner:** pictures built from
  all frames of a shot instead of one frame (nothing generated);
  White Coat's Before is a trimmed second copy of the company's rail
  photo, so that Before and After match; the earlier frames stay as
  unticked internal photos; Mandaluyong Residence published last so
  the home page's Build Journey stays the one made of photos.
## New videos and the White Plains folder: decisions of 2026-12-29

- **Owner:** "same rules" as the Before and After brief, with one
  change: the videos themselves go on the projects as films. Show the
  picks first. After round 1: White Plains is a Matcha Mama branch; the
  Bicol kitchen is a different home from Camarines Sur Residence;
  Greenfields stays a draft; the short Pomona film; "all photos upscale
  it so use ai to make the quality better". Then "yes, open the window
  and save all as drafts" (13:53–14:08 PHT). Nothing published.
- **Claude Code's choices, told to the owner:** the three new titles
  ("Matcha Mama, White Plains", "Bicol Kitchen, Camarines Sur",
  "Greenfields Country Club Homes Residence"); which shots became
  pictures and stages; the AI model and that it runs only on this PC;
  North Susana's Before / After from the taped-out wall to a published
  photo; the After copies that repeat in two galleries; no Before /
  After for Bicol (no two shots of one view); what was cut from each
  film; Greenfields' internal status "Ongoing".
- **Owner, the same afternoon:** "yes, open the window and publish all except
  greenfields"; asked about the two drafts unpublished that morning:
  "Keep them as drafts". Nine published 14:25–14:27 PHT.
- **Claude Code's choice, told to the owner before the sign-in:** the
  publishing order, with Mandaluyong Residence last so that the home
  page's Build Journey stays the one the owner had approved.

## Film in the cover, sharper pictures and film openings: decisions of 2026-12-29 (afternoon)

- **Owner:** White Coat's stocked-racks photo is its cover; the four
  projects published the day before get AI-sharpened pictures; a
  film's still picture "should be the finished product"; and, after a
  review page and the answers to two questions, "yes, open the window
  and build the film cover": the film plays inside the project's
  cover with the mouse over it and pauses on a click.
- **Claude Code's recommendation, accepted by the owner:** the cover
  stays the photo at rest (a film as a permanent cover would start
  every page on a moving, often darker picture, and would load a film
  for every visitor); the film is loaded only when the visitor asks.
- **Claude Code's choices:** each film opens on the project's finished
  photo and dissolves into the company's film (the company's videos
  are edited pieces without a clean full-frame finished moment); Azure
  Form's opening is its studio photo; Joie's film is left alone; a
  film fills the cover only when at most 12% of it would be trimmed,
  otherwise it is shown whole over the darkened photo; "Full screen"
  appears while the film plays; on a phone a tap opens the film full
  screen; no play on hover for visitors who ask for less motion; the
  separate "Watch the film" tile is removed; the publishing order,
  with Mandaluyong Residence last.
- **Told to the owner before the publish:** Matcha Mama, White Plains
  moves from second to ninth of that day's nine (it had no change to
  publish), and publishing Matcha Mama and Azure Form would move those
  two up the list, so their new openings stay drafts until the owner
  says so.
- **Owner, about 16:30 PHT:** asked to publish the two waiting film
  openings, then, once the real effect was explained (both go to the
  front of the projects without a star, and the home page's Build
  Journey becomes Matcha Mama's): "publish both, because azure and
  matcha mama is the most beautiful projects of braunwork". Claude
  Code's choice: Azure Form first, Matcha Mama last, so Matcha Mama
  leads.
- **Rule from this (Claude Code's own):** before any publish, say
  exactly where the project lands in the list and whether the home
  page's Build Journey changes; check it, do not estimate.

## Third round of new folders and the "2 or 3" Build Journey rule: decisions of 2026-12-29 (evening)

- **Owner:** the new folders are handled like the earlier ones ("same
  thing … you already know what to do"), with the videos always
  enlarged by AI and blurry pictures sharpened. Everything is saved as
  drafts first: "yes, open the window and save as drafts, build the
  rule". Nothing is published without the owner's word.
- **Owner:** the title stays "Irunin West"; the empty notepads need
  nothing; what Bagong Pag-asa is, is open.
- **Owner, on names of well-known clients on their projects:** "they
  are ok since all of this is posted on the instagram account
  already". Claude Code's handling: one sentence in the description,
  titles by place, locations at city level; a line goes in only with
  a confirmed spelling and confirmed facts, so two lines were held
  until the owner confirmed them that evening (the studio's owner:
  "yes"; the spelling of the name).
- **Owner, on the Build Journey:** "is it really relevant to add 3
  or just 2 is fine? or an option to do 2 or 3", then "build the
  rule". Claude Code's design: a journey shows with a Before / After
  or with two of the three stages; a project's page shows what there
  is; **the home page's Build Journey still needs all three stages**,
  so the home page stays as it is and a thin journey never becomes
  the site's showpiece; the card on the Website tab says so in one
  line instead of adding a setting.
- **Database:** the rule needs one condition of one function changed
  (P7). Built and rehearsed on this PC first; shown the change, the
  owner approved the run ("yes, open the window and run the database
  change") and it was applied on 2026-12-29 at about 20:30 PHT.
- **Website Management:** left untouched at first (the owner's
  standing rule); its sentence about the home page's Build Journey
  was reported to the owner, who then approved correcting it ("yes do
  all three").
- **Owner (about 21:25 PHT):** "yes, open the window and publish all
  the drafts". Claude Code's choices, told before the sign-in: the
  order (Azure Form Pilates Studio last, so it leads the projects
  without a star); and **Bagong Pag-asa held back** although the
  owner said "all", because its public type would be a guess and it
  shows a bare site only (the owner's own reason for keeping
  Greenfields a draft); it is published at one word from the owner.
- **Name lines in the notes:** they are written in this public
  repository only once they are published on the website.
- **Claude Code's own:** the caption burnt into a video shot is
  removed only with real pixels from frames of the same shot that do
  not have it; never by generating the missing part.

## Year in review and a team event (W8): decisions of 2026-12-30

- **Owner:** a year-in-review on the public website with the
  company's year-end messages of 2023, 2024 and 2025 and their recap
  videos; the texts and videos "editable in website management".
- **Owner, on the team-building pictures:** "raise the limit because
  i think the picturrs on the meet the teama folder all represents
  good trust build."
- **Owner, on building it:** "do it", in answer to: build on this PC
  as a preview the Year in review page with its editor in Website
  Management, silent recap films, and the Team Building 2026 chapter
  with room for all 95 pictures. Not asked: the shared-database run,
  uploads, a publish, a commit.
- **Claude Code's recommendations, accepted with that answer:** a
  page of its own reached from About and from the all-projects page,
  not a switch inside Projects (the Projects page stays about
  projects); one chapter per year, the newest first; the recap films
  without sound (their sound is most likely music the company does
  not own) and only after a click; the team event as a chapter of
  the team's page that shows twelve pictures and opens the rest with
  a button, so the page stays calm with a hundred pictures.
- **Claude Code's own choices (told to the owner):** the limits (100
  event pictures, 12 years, a message of up to 600 characters, a
  recap of up to 2 minutes); the still picture of a recap taken 4 s
  in; a large set of pictures shown three to a row with numbers
  only; the first 2 s of the 2024 logo card cut on the copy; the
  suggested twelve and the 27 pictures suggested to leave out.
- **Still the owner's:** every wording, whether the partner firm is
  named, which pictures stay, the 2025 party collage, the database
  run, every upload and the publish.
- **Owner, on the database run (2026-12-30, after the preview and
  the script were explained):** "yes, open the window and run the
  database change". Done the same morning (P40/P41, `COMMIT` about
  08:26 PHT); uploads and a publish were not asked.
- **Owner, after the first preview (2026-12-30):** "add 14 on the
  first 12 also improve the design of the year in review make it
  more professional, add motion graphic, and stuff it is too
  simple". Picture 14 of the team-building day is in the first
  twelve (fourth; the place and moving the picture of the place
  alone to thirteenth were Claude Code's choices). The Year in
  review page was made richer, in code only.
- **Claude Code's choices for that redesign (told to the owner):**
  the recaps now play inside their frames, without sound, while on
  screen (this replaces "only after a click"; a click still opens
  one full screen; never for a visitor who asks for less motion or
  to save data); the years on one drawn line in the opening, each
  with its recap's still picture; a slim bar that names the year in
  view instead of a side rail (it also fits a 1366 px screen); the
  year as a large outline at the chapter's lower edge; a fine gold
  line behind the frame instead of corner marks inside it (those
  vanished on the pale title cards). No gradient, no new colour, no
  invented text beyond the small labels "Recap film", "Message",
  "Before that: <year>", "Back to <year>", "Pause", "Play", "Full
  screen", "Without sound".
- **Owner, on the commit (2026-12-30, after the second preview):**
  "yes, commit to arvin and push it". Covers the W8 work, the
  redesign and these notes. Uploads and a publish are still not
  asked.
