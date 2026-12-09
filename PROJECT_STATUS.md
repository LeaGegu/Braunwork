# Braunwork Builders Corporation — Project Status

**Snapshot date:** 2026-11-18 (the "Public inquiry idempotency and
confirmation queue" section was added 2026-11-26 and the "Design refresh"
section 2026-11-27). **Updated 2026-11-30:** Git checkpoint, Gmail
implementation status, validation record and next steps were re-checked
against the repository; the W1 section was added. **Updated 2026-12-09:** the
W1 local MG-2 verification was recorded (W1 section, Next steps); later the
same day, "Planned, not implemented" and "Next steps" were aligned with the
approved roadmap, the Git checkpoint was re-verified, and W1 Session 2
(57/57) was recorded.
**Status basis:** Repository inspection on the current `arvin` worktree. This
document distinguishes code present in the repository from runtime or
production state that could not be verified.

## Design refresh: Contemporary Luxury — Warm & Premium — 2026-11-27

Implemented and verified locally; committed as `959019e` and pushed to
`origin/arvin`; **not deployed**. Frontend only: no backend, database, SQL,
or API changes.

- **Direction:** approved by the user on 2026-11-27. The previews and the
  earlier A/B/C concepts are kept in `docs/design-concepts/`; the
  pre-redesign checkpoint is `docs/CHECKPOINT-2026-11-27-pre-redesign.md`.
- **Design system:** palette tokens in `src/index.css` (ivory, stone,
  charcoal, bronze; the legacy token names are remapped), site styles in
  `src/styles/site.css` (`bw-` classes), admin styles in
  `src/styles/admin.css` (`adm-` classes). Fonts: Marcellus (headings),
  Manrope (body), Pinyon Script (one accent), loaded from Google Fonts in
  `index.html`.
- **Public website:** Navbar, Home, About, Services and Materials, Process,
  Projects, Reviews, Contact, Footer and the 404 page are restyled. Company
  copy, reviews and contact details are unchanged. The contact form's logic,
  validation, field names and API call are unchanged.
- **Photos:** 16 free Unsplash photos in `src/assets/photos/` (IDs in its
  README), registered in `src/data/sitePhotos.js` with `sample: true`; every
  use shows a "Sample photo" label. They are not Braunwork work and must be
  replaced before launch. The logo is a transparent-background copy of the
  official logo (`src/assets/brand/`), not redrawn or recoloured.
- **Projects section:** a labelled layout preview ("sample photos — not
  Braunwork projects", titles "to be supplied"); `src/data/projects.js` is
  still empty.
- **Admin:** shared shell `src/admin/AdminLayout.jsx` with a grouped sidebar
  (Overview: Dashboard, Inquiry Management · Business: Customer Management,
  Project Management · Administration: Staff Management, Website Management,
  Settings). Access rules are unchanged: Staff Management is admin-only;
  Inquiry Management needs the admin role or `can_manage_inquiries`. The
  dashboard, inquiry list and details, Staff Management, login, invitation
  and session screens are restyled; their state, API calls and handlers are
  unchanged (checked by diff against `HEAD`).
- **Planned modules:** `/admin/customers`, `/admin/projects`,
  `/admin/website` and `/admin/settings` render `src/admin/PlannedModule.jsx`
  (content in `src/admin/plannedModules.js`). Each is labelled "Planned ·
  Coming soon" and "nothing on this page works today", and shows the intended
  purpose, open questions and an illustrative layout sketch. They have no
  data, no API calls and no backend.
- **Verification (2026-11-27):** frontend/shared tests 82/82 (the navigation
  tests were updated for the seven grouped tabs), backend tests 234/234
  (unchanged), lint, build and `git diff --check` passed. The production build
  was checked in headless Edge at 1440, 1024, 820 and 390 px against a local
  mock API with fake data (no database, no Gmail): login and validation,
  dashboard, inquiry list and filters, inquiry details (status, assignment,
  internal note, reply, follow-up edit and removal dialog, Gmail inbox list,
  attachments, activity history, sandboxed email iframe), staff list and edit
  form, the four planned pages, the mobile menu, logout, and a staff account
  without inquiry permission (sees Dashboard plus the four planned tabs; is
  redirected away from Staff Management). No horizontal overflow at any
  tested width.
- **Not verified:** the redesigned admin against the real backend and
  Supabase (only the mock API); real phones and other browsers.
- **Open items:** approved Braunwork photography to replace the sample
  photos; real project content; a team photo; a square favicon (still the
  Vite default); an official SVG or transparent logo file; reviews still need
  company verification. `src/pages/Products.jsx`,
  `src/components/SectionHeader.jsx` and `src/App.css` are unused and can be
  removed later.

## Public inquiry idempotency and confirmation queue (Migration A) — 2026-11-26

**Shared database: Migration A is NOT APPROVED and NOT APPLIED.** It has
been applied only to the local Docker test database.

- **SQL:** `backend/sql/public_inquiry_idempotency.sql` (marked PROPOSED / NOT
  APPROVED / NOT APPLIED). Adds `submit_public_inquiry_idempotent`, the
  private tables `braunwork_private.public_inquiry_submissions` and
  `braunwork_private.inquiry_confirmation_emails`, and the queue functions
  `claim_inquiry_confirmations`, `complete_inquiry_confirmation` and
  `purge_public_inquiry_submissions` (all `service_role` only). Includes a
  preflight, a built-in self-test and exact post-checks. Migrations B and C,
  the emergency rollback and monitoring queries are reference-only in a
  comment block at the end of the file.
- **Local validation (PostgreSQL 17.11, local Supabase only):**
  - Full dry run (ending in ROLLBACK): preflight, self-tests and all
    post-checks passed, including the exact RLS policy comparisons; schema and
    data were unchanged afterwards. One preflight bug (sequence check
    evaluated on non-sequences) was found and fixed before this run.
  - Applied locally with COMMIT for testing (kept applied locally).
  - L6 database tests (`cd backend && npm run test:db`): **18/18 passed** —
    concurrent submissions, SKIP LOCKED claimers, claiming during
    cancellation/expiry, stale lease tokens, retry backoff and counters, five
    failures → rejected, uncertain delivery and Sent-folder reconciliation,
    3 checks over at least 1 hour, single resend with a stable Message-ID,
    30-day expiry, 90-day retention, deleted-inquiry cancellation.
- **Backend (L7), implemented:**
  - `POST /api/inquiries` calls `submit_public_inquiry_idempotent` with the
    browser's `submission_id`; retries no longer create duplicate inquiries.
    Responses: created/duplicate → 201; `inquiry_deleted` → 410; `BW409` →
    409; `22023` → 400; anything else → 503. No inquiry IDs or database
    errors are returned. The response no longer waits for Gmail.
  - `src/pages/Contact.jsx` shows the 400/409/410 messages and starts a new
    submission ID after them; it keeps the ID after 503/network errors.
  - Background worker `backend/services/inquiryConfirmationWorker.js` sends
    confirmation emails from the queue (details in `CLAUDE.md`).
  - Requires `CONFIRMATION_MESSAGE_ID_DOMAIN` (worker stays off without it).
- **Tests:** backend 218/218, frontend/shared 77/77, lint and build passed.
  Local end-to-end run (real backend pointed at local Supabase, all
  non-local network blocked, Gmail mocked): submission, duplicate, 409, 410,
  database records and queue creation, worker refusing to claim without a
  connected mailbox, claim/send/complete, uncertain → Sent-folder
  reconciliation without resend, and cleanup all passed.
- **Not yet done:** the production Message-ID domain; applying Migration A to
  the shared database; a live test of the staff-reply delivery check.
- **Legacy cleanup (2026-11-27):** the old, unused confirmation code
  (`gmailInquiryConfirmationService.js`, `gmailInquiryConfirmationStore.js`,
  their tests, the never-applied `backend/sql/gmail_inquiry_confirmation.sql`)
  and the importer's unused Message-ID lookup were deleted.
- **Delivery reconciliation update (2026-11-26):** a single real test email
  showed Gmail replaces the Message-ID we set, so Sent-folder lookups by
  Message-ID never match. Changes (implemented and validated locally):
  - Uncertain sends are never resent; after 3 real checks over at least
    1 hour they end as `unconfirmed` (shown to staff on the inquiry page).
    Retries only happen when Gmail shows nothing was sent (401/403/429,
    `invalid_grant`) or definitely rejected the send.
  - Every confirmation and staff reply ends with `Reference: BWC…`/`BWR…`;
    Sent-folder checks search for it and verify recipient, subject (and
    thread for replies). Several verified copies → `sent` + `DUPLICATE_SENT`.
  - New service-role-only `get_inquiry_confirmation_status(uuid)` for the
    inquiry detail page (no recipient data).
  - Re-validated after a local `db reset`: dry run, apply, DB tests 23/23,
    backend 245/245, frontend 80/80, lint and build passed.
- **Real Gmail confirmation test (2026-11-26), local Supabase only, passed:**
  - Exactly one confirmation email was sent, to `braunworktesting@gmail.com`
    (network guard allowed at most one send; no resend).
  - Gmail again replaced our Message-ID; the body's last line was
    `Reference: BWC<32 hex>` as designed.
  - The Gmail Sent search found the message by its BWC reference on the
    first attempt; recipient, subject and body-reference checks all passed.
  - The queue job completed as `sent` with the matching Gmail message/thread
    IDs; recipient data was cleared; logs contained no personal data.
- **Staff-reply subject fix (2026-11-27):** Sent-folder matching now compares
  subjects with whitespace collapsed and trimmed (header folding merges
  repeated spaces), still case-sensitive. Backend tests 247/247 after the
  new regression tests; DB 23/23, frontend 80/80, lint and build passed.
- **Shared database read-only checks and dry run (2026-11-27), run by the user:**
  - Fresh structure and role exports were byte-identical to 2026-11-25 (and to
    the local baseline); all 19 read-only preflight checks matched the
    expected state; all seven Migration A objects absent; `braunwork_private`
    not exposed in the Data API settings.
  - Dry run of the unchanged migration (only the final `COMMIT` replaced by
    `ROLLBACK`, in one `psql` session with `ON_ERROR_STOP`): exit code 0,
    reached `NOTIFY` then `ROLLBACK`. Afterwards the schema and role exports
    were identical to before, the self-test inquiry count was 0, and all 19
    preflight checks were unchanged.
- **Shared database: Migration A is still NOT APPROVED and NOT APPLIED.**
- **Deployment order:** the backend now requires Migration A. Do not run the
  updated backend against the shared database until Migration A has been
  reviewed, approved and applied there, or public submissions will fail
  (503).

## Git and working-tree checkpoint

Verified 2026-12-09, after the push:

- **Branch:** `arvin`.
- **Latest pushed commit:** `3f6b090a20145ee28b8661ef3daab564099003bd`
  (`docs: record W1 Session 1 pass on the corrected migration`). Local
  `arvin` and `origin/arvin` point to the same commit (checked locally and on
  GitHub with `git ls-remote`): 0 commits ahead, 0 behind. The working tree
  was clean after the push.
- **Pushed on 2026-12-09** (`origin/arvin` moved from `958471f` to
  `3f6b090`):
  - `be4a26e` — `test: add protected W1 test session` (Stage 0: W1 test
    preparation Step A and the W1 test accounting documentation).
  - `84d4c8a` — `docs: record Stage 0 commit in Git checkpoint`.
  - `5f29a39` — `fix(w1): make G5b independent of braunwork_private schema
    rights`.
  - `3f6b090` — `docs: record W1 Session 1 pass on the corrected migration`.
- **Pushed earlier:** before this push, `origin/arvin` was at `958471f`
  (`docs: align project docs with the approved roadmap`). Pushed after the
  checkpoint before that (`959019e`):
  - `cf7996e` — `Add Reconnect Gmail action to inquiry details`.
  - `db035a2` — `Preserve existing Gmail connection on failed reconnect`.
  - `beae35f`, `4cba519` — project status and documentation updates.
  - `1e056f1`, `7f10658`, `a017fa1`, `53c6ea8`, `5e8d624`, `f1ec350` — the
    W1 backend, W1 frontend and browser checks, W1 SQL drafts and local
    database tests, the offline database session tool (MG-2 version and
    portability fix), and the W1/MG-2 documentation.
  - `832dfb8` — `docs: update GitHub push status`.
  - `958471f` — `docs: align project docs with the approved roadmap`.
- A later commit that records this checkpoint is not included above; pushing
  it needs separate approval. Use `git status` and `git log` for the current
  state.
- Do not treat a commit message as a release or production deployment.

## Implemented

### Public website and inquiry intake

- The React application renders Home, About, Services, Materials, Process,
  Projects, Reviews, and Contact sections.
- The visual system uses ivory, warm neutrals, taupe, muted brown, and
  charcoal.
- Contact details and a client-side validated inquiry form are present.
- The form posts to the Express public inquiry endpoint. The backend validates
  the fields, rate-limits submissions, and submits them to a Supabase RPC.
- The Projects section currently shows a “coming soon” empty state; there is
  no populated Braunwork project portfolio in `src/data/projects.js`.

### Authentication and Staff Management

- Supabase-backed login, session refresh, logout, invitation completion, and
  active staff-profile checks are implemented.
- Protected admin routes exist for the dashboard, inquiries, and staff.
- Administrators can list staff, invite users, and edit profiles. The
  implemented roles are `admin` and `staff`; inquiry-management permission is
  represented separately.
- Backend authorization protects staff and inquiry endpoints. Self-demotion
  and self-deactivation are rejected in the staff route; the
  `admin_update_staff_profile` database function protects the last active
  administrator.

### Inquiry Management

- The admin inquiry workspace supports list/detail views, pagination,
  searching, status/category/assignee filtering, and sorting.
- Staff with the required permission can update status, assign inquiries,
  schedule/clear follow-ups, and review activity.
- Internal notes are stored as `internal_note` entries and submitted through
  a staff-only endpoint, separate from customer messages. The interface labels
  notes as private, preserves line breaks, wraps long text, and allows long
  notes to expand.
- The dashboard displays basic inquiry counts by status. This is not a
  complete analytics/reporting module.

### Gmail integration (connection, import, replies)

- Backend endpoints provide an admin-protected OAuth start flow, callback,
  connection status, and disconnect. The callback validates OAuth state,
  rechecks the initiating admin, and verifies the authorized mailbox against
  runtime configuration.
- The repository includes an encrypted local refresh-token provider for
  non-production use and a Supabase connection-metadata store. The local
  provider's delete operation treats a missing credential file (`ENOENT`) as
  already deleted, allowing cleanup retries.
- The current disconnect implementation attempts token retrieval and Google
  revocation first, attempts local credential deletion regardless of revocation
  success, and removes connection metadata only after local deletion succeeds.
  It reports HTTP 503 for local deletion or metadata-removal failure and HTTP
  502 when revocation cannot be confirmed after local cleanup.
- The inquiry detail page has Gmail controls: Connect Gmail, Check inbox and
  (since `cf7996e`) Reconnect Gmail. Reconnecting reuses the authorization
  flow; the backend replaces the stored connection only after the new
  authorization has been saved.
- Staff can list mailbox messages (`GET /api/admin/gmail/messages`) and import
  a selected message into an inquiry
  (`POST /api/admin/gmail/messages/:messageId/import`), with attachments in
  private Storage under the limits in `CLAUDE.md`.
- Staff replies are sent through `POST /api/admin/inquiries/:inquiryId/replies`
  with thread headers, request-ID idempotency and the Sent-folder delivery
  check (details in `CLAUDE.md`).
- Customer confirmation emails use the Migration A queue and worker (see the
  Migration A section); this requires Migration A on the target database.

## Partially implemented

- **Public content:** The requested section structure and visual palette are
  present, but project content is empty. The accuracy and approval of company
  copy, reviews, project photography, and production content have not been
  verified. Any temporary stock photography must not be presented as real
  Braunwork work.
- **Database setup:** Application routes and SQL setup/migration scripts are
  present. The repository README says inquiry-management scripts are applied
  manually; the actual migration state and permissions of a live Supabase
  environment cannot be verified from this checkout.
- **Gmail integration:** connection, manual import and staff replies are
  implemented (see above). Not done: a verified mailbox connection in the
  target environment, the production Secret Manager provider, the production
  Message-ID domain, a Pub/Sub subscription and automatic message sync, and a
  live test of the staff-reply delivery check.
- **Dashboard:** Inquiry status counts exist. The other planned items
  (follow-ups, customer and project counts, recent inquiries and projects;
  roadmap Phase 9) do not.
- **Inquiry conversation:** The detail view shows inbound, outbound and
  internal-note messages. Internal notes use
  `POST /api/admin/inquiries/:inquiryId/messages`; customer replies use the
  replies route. Messages enter an inquiry only by manual import; there is no
  automatic synchronization.

## Planned, not implemented

No implementation was found for the following roadmap areas:

- Customer Management, simple scope (roadmap Phase 6).
- Projects (Work → Projects, roadmap Phase 7), including each project's
  Website tab; one shared project record for internal tracking and the
  portfolio.
- Website Management modules beyond W1 (roadmap Phase 8): Portfolio, Page
  Content, Website Photos, and Reviews & Mentions.
- Dashboard improvements (roadmap Phase 9): follow-ups, customer and project
  counts, recent inquiries and projects.
- Automatic Gmail synchronization through the intended Pub/Sub flow (manual
  import, replies, threading and delivery checks already exist).
- Settings, audit logs, and broader system administration (roadmap Phase 10;
  not in the current development sequence).
- Production integration with Google Secret Manager and verified production
  launch/deployment operations.

See [PROJECT_ROADMAP.md](PROJECT_ROADMAP.md) for phase goals, dependencies
and the approved development sequence.

## Gmail disconnect note

The current disconnect order is **credential retrieval/revocation first,
local credential deletion second, metadata removal last**. This prevents
database metadata from being deleted before local cleanup succeeds.

If metadata removal fails after the encrypted credential was deleted, metadata
remains but refers to a missing token file. A retry can delete idempotently and
remove the metadata, but Google revocation can no longer be confirmed during
that retry, so it may return HTTP 502 even though local cleanup succeeds.

## Validation record

Run on 2026-11-30 on the `arvin` worktree (no database, no Supabase, no
Gmail):

- **Frontend/shared tests** (`node --test src shared`): 82/82 passed.
- **Backend tests** (`cd backend && npm test`, mocked): 242/242 passed after
  the Gmail reconnect safety fix (`db035a2`, which added 8 tests; 234/234
  before it). (The earlier 247 count dropped when the obsolete confirmation
  code and its tests were removed on 2026-11-27.)
- **Lint** and **build**: passed. **`git diff --check`**: passed for the
  committed Gmail changes.

The local database tests (`npm run test:db`) were not run on 2026-11-30; the
last recorded result is 23/23 (Migration A section). These results are not
evidence of production deployment or live-service verification.

## Website Management CMS (W1) — status 2026-11-30

- **Design:** the W1 design for Contact and Footer content (Option A,
  Revisions 7 to 8.7) was accepted by the user and the security reviewer as
  the design baseline on 2026-11-30. The design text was exchanged in the
  review conversation; it is not stored in this repository.
- **Implementation:** draft SQL only. `backend/sql/w1_website_cms.sql`
  (migration) and `backend/sql/w1_website_cms_rollback.sql` (reference-only
  rollback) keep their original PROPOSED / NOT APPROVED / NOT APPLIED / NOT
  TESTED headers (the files are unchanged). Since then, the migration and the
  rollback have been tested on the local database during MG-2 (2026-12-09,
  see below). They have not been applied to the shared database.
- **Backend (2026-11-30, mocked tests only, not run against any database):**
  `services/websiteCms.js` (rules mirroring the SQL checks, error mapping),
  `services/websiteContentStore.js` (the 11 W1 functions, server-generated
  request IDs), `routes/websiteAdmin.js` (`/api/admin/website`),
  `routes/websitePublic.js` (`GET /api/website/content`, published content
  only) and an admin-only `PUT /api/admin/staff/:userId/website-access`.
  Everything is behind `WEBSITE_CMS_ENABLED`, off unless exactly `"true"`;
  while off no W1 column or function is used. Version history follows D8-1
  (`services/websiteCreatorLabels.js`): staff see fixed creator labels only,
  admins also see names and IDs; document and version responses are
  allowlisted field by field. 68 new tests; backend suite 310/310.
- **Frontend Step 1 (2026-11-30, mock data only):** the public Contact
  section and Footer read published content through one loader
  (`src/data/siteContent.js`, `SiteContentProvider`) and keep the built-in
  content (the W1 seed values) when W1 is off or the request fails. Phone
  shown everywhere as `+63 905 452 8100` (accepted shared format); footer
  bottom line built from the Contact location; tagline and Home/About text
  static.
- **Frontend Step 2 (2026-12-02, mock data only):** `/admin/website` is now
  the Website page (`WebsiteManagement.jsx`, `websiteManagement.js`,
  `websiteManagementApi.js`): Contact/Footer forms, unconfirmed markers with
  admin-only confirmation, save/undo/discard, version history with D8-1
  labels (names for admins only), admin-only restore, preview through the
  real public Contact and Footer components (non-interactive), publish only
  from a preview with an unconfirmed-values warning, and clear conflict,
  expired-preview and unknown-outcome messages. Shows a notice when W1 is
  off or the user has no website access. Frontend tests 110/110; a headless
  browser check against a fake API passed 36/36.
- **Frontend Step 3 (2026-12-02, mock data only):** Staff Management shows
  each member's website access and lets admins give or remove it
  (`staffWebsiteAccess.js`, `setStaffWebsiteAccess` in
  `staffManagementApi.js`); not offered for administrators, inactive staff or
  yourself; removal asks first; unknown outcomes ask for a reload and are
  never retried; the list is reloaded after every change. Shown only when the
  server sends `can_manage_website` (W1 on); otherwise the page is unchanged.
  Frontend tests 121/121; browser check 21/21.
- **W1 database tests (written 2026-12-02; first run 2026-12-09, see
  Session 1 below):** `backend/test-db/w1/`
  with `npm run test:db:w1` (separate from `test:db`): catalog, content,
  transaction, operation, staff/guard, concurrency and paging tests, the
  harness, inventory and probe scripts, and the remaining 187 design test
  IDs as TODOs. They need Migration A and W1 applied locally and change local
  W1 data (rebuild afterwards). Syntax and lint checked only.
- **MG-2 local verification (2026-12-09, local database only, offline):**
  `node tools/offline-db-session/run.mjs --offline --mg2`; report in
  `tools/offline-db-session/.out/2026-12-08T18-19-26-172Z-mg2/` (git-ignored).
  Result **PASS**: 67 steps, 0 failed, 0 blockers.
  - Diagnostic dry run (final COMMIT changed to ROLLBACK, all errors listed):
    0 SQL errors. Migration dry run: E1 = E0, D1 = D0.
  - W1 migration applied locally (COMMIT, 0 errors). V1–V5 passed: V1 three
    W1 memberships of `postgres`, granted by `supabase_admin`, admin option
    only; V2 W1 owner roles have every attribute false; V3 function owners
    access_admin 1, editor 8, publisher 2, postgres 21; V4 seed rows
    2/2/4/0/0/0; V5 `postgres` BYPASSRLS true, CREATEROLE true, not superuser.
  - Rollback dry run (E2b = E2, D3 = D2), then rollback applied locally
    (COMMIT, 0 errors). E3 = E0 and D4 = D0: schema, roles and data are back
    at the baseline; W1 is not left applied on the local database.
  - Watchdog: 20 checks passed, no trip, exited on request (exit confirmed).
  - All five Supabase ports listened only on 127.0.0.1 and ::1 (Docker
    "Localhost only"). Supabase stopped afterwards (exit 0); no listeners,
    containers, or watchdog/session processes remained.
  - SQL file hashes unchanged (`4b37c519…`, `7166d932…`). Not run: the W1
    database tests; nothing on the shared database.
- **Session 1 (2026-12-09, local database only, online two-layer
  protection):** `node tools/offline-db-session/run.mjs --online --w1-tests`
  on migration `4b37c519…`; report in
  `tools/offline-db-session/.out/2026-12-09T09-16-59-072Z-w1tests/`
  (git-ignored). Result **TESTS FAILED: 46 of 47 tests passed**, no
  blockers.
  - Full MG-2 sequence passed (diagnostic dry run 0 errors, dry run, W1
    applied, V1–V5, rollback dry run). Harness gate, inventory and probes
    passed; catalog 14/14, content 2/2, transactions 9/10, operations 10/10,
    staffAndGuards 7/7, concurrency 2/2, paging 2/2. No step skipped.
  - Cleanup: test sessions closed, 0 fake logins left, W1 rollback applied,
    E3 = E0 and D4 = D0 (W1 not left applied). Supabase stopped; no
    listeners, containers or session processes left.
  - Two earlier attempts the same day were BLOCKED before any SQL (first
    connection cut off after 74 s; watchdog heartbeat 16 s old, limit 15 s).
    A read-only check found RAM 98% full with heavy paging; after a restart
    and closing heavy apps (about 5.5 GB free) the session ran normally.
    No protection was changed.
  - The 13 E1 checks that were written but not yet run all passed.
- **TX-1 finding and G5b correction (2026-12-09; implemented in `5f29a39`,
  verified locally by the re-run below):**
  - TX-1's preparation step, a direct name-only `UPDATE` of
    `public.staff_profiles` through service_role, failed with `42501
    permission denied for schema braunwork_private`; its BWTXN check was not
    reached. G5b (`staff_website_identity_guard`, SECURITY INVOKER) declared
    a variable of type `braunwork_private.website_requests`, which PL/pgSQL
    resolves with the caller's rights when it first prepares the function in
    a database session; service_role has no USAGE on that schema. TX-6 (same
    UPDATE) passed only because TX-5 had prepared G5b as `postgres` on the
    same connection.
  - Fail closed, not a security weakness, but order-dependent; it could also
    have made the staff-invitation upsert fail on its conflict path.
  - Correction (approved after a read-only SQL review): G5b has no typed
    DECLARE and calls `PERFORM braunwork_private.website_require_registration(...)`
    instead of assigning its unused result. Still SECURITY INVOKER; no grant
    changes; G5a and the registration check still refuse direct
    website-access changes. Rollback unchanged (`7166d932…`).
  - New migration SHA-256 `114ea0a9…016da7b`, final `COMMIT` on line 2815
    (pins in `mg2.mjs` and `w1tests.test.mjs` updated). New regression test
    G5B-1 in `staffAndGuards.w1db.js` (fresh service_role connection; outside
    the 187-ID register); its file pin updated in `w1tests.mjs`.
- **Session 1 re-run on the corrected migration (2026-12-09, local database
  only):** same command, migration `114ea0a9f99702f749320d77992258bd39a8eb82d707d10f8c4f9e093016da7b`;
  report in `tools/offline-db-session/.out/2026-12-09T09-41-12-610Z-w1tests/`
  (git-ignored). Result **PASS: 48/48 tests passed, 0 failed, 0 skipped**,
  no blockers.
  - TX-1 (BWTXN now reached), TX-6 and G5B-1 passed; transactions 10/10,
    staffAndGuards 8/8, all other files as before; harness, inventory and
    probes passed.
  - W1 applied and rolled back: E3 = E0 and D4 = D0 (same baseline as
    Session 1). The local database is back at its baseline (Migration A, no
    W1); the shared database was not touched. Supabase stopped; no
    listeners, containers or session processes left.
- **Session 2 (2026-12-09, 18:39–18:42 PHT, local database only, online
  two-layer protection):** same command, migration `114ea0a9…016da7b`;
  report in `tools/offline-db-session/.out/2026-12-09T10-39-04-851Z-w1tests/`
  (git-ignored). Result **PASS: 57/57 tests passed, 0 failed, 0 skipped**,
  no blockers.
  - Catalog 17/17, content 2/2, transactions 11/11, operations 10/10,
    staffAndGuards 9/9, concurrency 6/6, paging 2/2.
  - The 9 Step D tests passed, covering the 11 mapped E1 IDs (W-RA-c, RA-1,
    RA-6, RA-9, W-T1-c cases 1 and 3, AR-7, W-L-b, W-L-d, LK-2, LK-5, S1).
  - W-RA-c (Option A, see `PROJECT_DECISIONS.md`): the exact privilege
    matrix matched, including the one documented `service_role` exception;
    G5a refused all five direct-change attempts through `service_role`
    with `42501`, and the seed staff row was unchanged.
  - Safety checks before the start passed (both firewall Block rules,
    Docker "Localhost only", all five ports on 127.0.0.1 and ::1 only); the
    MG-2 steps, harness, inventory and probes passed.
  - W1 applied and rolled back: E3 = E0 and D4 = D0. The local database is
    back at its baseline (Migration A, no W1); the shared database was not
    touched. Supabase stopped; no listening ports or containers left; the
    watchdog exited normally.
- **Not yet verified against a real database:** the 13 outstanding E1
  checks (4 full stack, 8 fixture session, 1 blocked: W-T1-h), the
  remaining W1 test groups, the full-stack (PostgREST/Auth) path
  and the end-to-end publish to the public site. W1 is **not accepted**.
- **Static review of the two SQL drafts (accepted 2026-11-30):** no critical
  blockers; run only on the local database so far (MG-2, 2026-12-09).
  Findings recorded:
  - To verify in the first local dry run: the PostgreSQL 16 automatic
    membership a role's creator receives must be recorded as granted by the
    bootstrap superuser, with no INHERIT or SET option. If not, the migration
    (ownership-transfer step and post-check) and the rollback (step 4) stop
    and roll back safely, and would need correction before use.
    **Confirmed locally on 2026-12-09 (MG-2, V1).**
  - Accepted for W1 (no permission change): signed-in staff can read the new
    website-access columns of their own `staff_profiles` row through the
    existing table-wide SELECT grant to `authenticated`.
  - Minor, design unchanged: the post-check checks only PUBLIC execute rights
    on helper and trigger functions (other API roles are covered by planned
    test FP-5); `search_path = ''` lets session temporary objects precede
    `pg_catalog` for type names (only reachable with a direct database login,
    fails closed); a 5-second lock timeout can stop the migration on a busy
    `staff_profiles` table (safe to re-run).
  - Prerequisite checked by the migration: role `postgres` must have
    BYPASSRLS (preflight and post-check; never granted by the script).
    Present on the local database (MG-2, V5, 2026-12-09).
- **Local feasibility (2026-11-30, local database only):** PostgreSQL's plan
  trees can be read for PL/pgSQL statements (the method works; plans are
  cached per session, so each check needs a fresh session). plpgsql_check 2.8
  is preloaded and allowed but was not installed, so its coverage could not be
  verified. The remaining feasibility checks are paused (see the next item).
- **Blocker — local ports:** the local Supabase stack publishes ports 54321,
  54322, 54323, 54324 and 54327 on all network interfaces. The pinned Supabase
  CLI (v2.122.1) has no setting to bind them to localhost, and Docker's
  engine options `ip` and `default-network-opts` did not change this. The two
  Docker inbound firewall rules on the Public profile were set to Block. Keep
  the local stack stopped unless a session needs it. **Resolved for local
  sessions (2026-12-09):** sessions run only through the `offline-db-session`
  skill (online two-layer protection, or offline); in the offline MG-2 run all
  five ports listened only on 127.0.0.1 and ::1.
- **Prerequisites:** Migration A must be approved and applied on the shared
  database before W1 (each with its own approval); company confirmation of
  the Contact and Footer values.

## Next steps

- Development order (approved 2026-12-09, see the roadmap's "Development
  sequence"): W1 test preparation and the approved W1 testing and database
  work → Projects → Project Website tab and Portfolio → Customer Management →
  Page Content CMS → Website Photos → Reviews & Mentions → Dashboard
  improvements → Production readiness.
- Local database sessions run through the `offline-db-session` skill
  (verified 2026-12-09), each with its own approval; check free RAM before
  each session. Next W1 steps (each needs approval): STACK work and
  dedicated fixture sessions for the 13 outstanding E1 checks (see below).
- W1 test preparation (2026-12-09, no database used):
  - Review: the catalog tests CI-1 and FK-1 would both have failed on the
    first run, because Migration A, a prerequisite, also lives in
    `braunwork_private` (two unrelated deferrable foreign keys; three more
    foreign keys). The earlier review had found only CI-1.
  - W1 test register (`backend/test-db/w1/pending.w1db.js`, 187 IDs): each
    design check is classified once **by priority**: 40 E1 (first local
    verification), 4 E2 (before the shared database: MG-1, MG-6, EX-2,
    TX-4), 98 important, 45 optional. Priorities set the order of work, not
    what acceptance requires: the design's §9.3 "Mandatory checklist" lists
    the test groups as mandatory regardless of priority. Open: WP-2's
    acceptance status needs clarification from the source design (§9.3
    names only WP-0 and WP-1).
  - E1 status (updated 2026-12-09 after Session 2, one status per check):
    3 written and run (MG-2 to MG-4); 13 written and run in Session 1 (all
    passed, on the old and again on the corrected migration); 11 written in
    Step D (9 tests) and passed in Session 2 (RA-1 and LK-2 through W-RA-c
    and W-L-d);
    4 need the local full stack (W-T1-a, W-C-b, AR-6, RE-8; the same
    PostgREST calls also serve TX-4); 8 need a dedicated fixture session
    with a mandatory rebuild (W-T1-i, W-T1-i-1, W-T1-i-2, CK-4, CK-6, W-C-c
    to W-C-e); 1 blocked (W-T1-h: plpgsql_check and `supabase_admin`
    feasibility unverified). **27 of 40 covered, 13 outstanding.**
  - Separate from the register: the W-T1-h acceptance checklist (WK-0a,
    WK-0b, WC-1 to WC-3, WI-0, WI-1, WI-1h, WI-2 with E1–E9, WP-0), the
    conditions W-T1-h needs before it can pass. Proposed new register entry
    W-T1-j (no `EXCEPTION` handlers; E1; not yet approved; not added in
    Step D).
  - The W-T1-e, W-T1-h and W-T1-i texts were restored from the R8.1–R8.7
    design record.
  - Step A implemented (approved 2026-12-09; first run in Session 1):
    CI-1 and FK-1 scoped to the W1 tables with added safeguards;
    the protected `--w1-tests` session (`tools/offline-db-session/w1tests.mjs`;
    explicit SHA-256-pinned plan, cleaned child environment, cleanup by the
    reviewed W1 rollback with E3 = E0 and D4 = D0, `db reset` only as a
    separately approved fallback); stricter argument checks in `run.mjs`;
    an optional hook in `mg2.mjs` (plain `--mg2` unchanged). Database-free
    unit tests, lint and syntax checks passed.
  - Done: Stage 0 (`be4a26e`), Step B (Session 1: 46 of 47), Step C (TX-1
    finding → G5b correction and G5B-1, `5f29a39`), Session 1 re-run on the
    corrected migration (48/48), Step D written (2026-12-09, no database
    used; passed in Session 2): 9 tests covering the 11 E1 IDs W-RA-c, RA-1, RA-6,
    RA-9, W-T1-c (cases 1 and 3), AR-7, W-L-b, W-L-d, LK-2, LK-5 and S1,
    new pins for the 4 changed test files; W-T1-j not added. Database-free
    checks passed (syntax, lint, pins, session unit tests 31/31, register
    187 IDs). W-RA-c Option A approved 2026-12-09 (see
    `PROJECT_DECISIONS.md`): `service_role`'s pre-existing whole-table
    INSERT/UPDATE on `staff_profiles` is kept as the documented exception
    for the guard-set `website_access_changed_txid`; W-RA-c also checks
    that G5a refuses direct changes (no SQL change). Session 2
    (2026-12-09) passed 57/57. Next, each with its own approval: STACK
    work and dedicated fixture sessions. A Session 1 or
    Session 2 pass is **not** W1 acceptance.
- Migration A: review, approval and application on the shared database by
  the user.
- Remaining Gmail work: automatic synchronization (Pub/Sub), the production
  Secret Manager token provider, the production Message-ID domain, and a live
  test of the staff-reply delivery check. Do not begin Customer Management
  until Phase 5 is sufficiently complete or its remaining work is explicitly
  deferred.

## Verification limits

Repository inspection cannot establish whether the public site is deployed,
whether Supabase SQL scripts have been applied to a particular environment,
whether live credentials/configuration point to the confirmed mailbox, whether
Harley and Arvin already have provisioned admin accounts, or whether any
production services are operating. These items remain unverified.
