# Braunwork Builders Corporation — Project Status

**Snapshot date:** 2026-11-18 (the "Public inquiry idempotency and
confirmation queue" section was added 2026-11-26 and the "Design refresh"
section 2026-11-27). **Updated 2026-11-30:** Git checkpoint, Gmail
implementation status, validation record and next steps were re-checked
against the repository; the W1 section was added. **Updated 2026-12-09:** the
W1 local MG-2 verification was recorded (W1 section, Next steps); later the
same day, "Planned, not implemented" and "Next steps" were aligned with the
approved roadmap, the Git checkpoint was re-verified, and W1 Session 2
(57/57) was recorded; the W1 STACK step was then written (G2, not yet run),
reviewed at G3 (not approved) and revised (G2 remediation, no database).
Later on 2026-12-09 the consolidated G3 review (DO NOT APPROVE) was followed
by a consolidated G3 remediation pass (code and documentation only, no
database or service); in the same pass the Git checkpoint, validation
record, W1 status, planned placeholders and Projects description were
reconciled with the repository. **Updated 2026-12-10:** the final G3 review
(NOT APPROVED, blockers P1/P2/P3), the owner's decisions D-1 to D-5 (fail-safe
model) and their harness-only implementation C1–C4 (no database, Docker or
Supabase used; not yet run) were recorded in the W1 section, the Git
checkpoint, the validation record and the next steps. **Updated
2026-12-11:** the W1 local runs of the day (R0, Sessions 3–5), the
pre-existing `admin_update_staff_profile` defect found by AR-6 and its
proposed fix, and the next steps were recorded. Later the same day: the
owner's approval of that fix, Step 1 (the fix in the local baseline, R0
again, the Session 3 runs), the shared-stage runner, the Git checkpoint
and the validation record. **Updated 2026-12-12:** the shared-database
stage (Migration A found already applied there; the last-admin fix and W1
applied; every check passed), the Git checkpoint, the validation record
and the next steps were recorded; later that night, the owner's approval
of the residual-risk register, the code checks on the final commit, the
verified push, and W1 recorded as accepted (EX-2 confirmed by the owner);
later that day, W1 switched on in the owner's backend settings and the
public side checked through the real backend. **Updated 2026-12-13:** the
new execution order (one Admin page at a time, Website Management first),
the Website Management work beyond W1 (page text, reviews, photos, QR
code; database stage W2 proposed, not applied on the shared database) and
the W1 reconciliation were recorded in their own section before "Next
steps". **Updated 2026-12-13, late evening:** the owner approved W2 and
it was applied on the shared database (23:42 PHT, every phase as
expected; see that section); the owner's real-use test is next.
Anything not independently verified is marked UNVERIFIED.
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
- **Planned modules (as of 2026-11-27):** `/admin/customers`,
  `/admin/projects`, `/admin/website` and `/admin/settings` rendered
  `src/admin/PlannedModule.jsx` (content in `src/admin/plannedModules.js`).
  Each is labelled "Planned · Coming soon" and "nothing on this page works
  today", and shows the intended purpose, open questions and an illustrative
  layout sketch. They have no data, no API calls and no backend. **Current
  (checked in `src/main.jsx` on 2026-12-09):** only `/admin/customers`,
  `/admin/projects` and `/admin/settings` are still placeholders;
  `/admin/website` is the W1 Website page (`WebsiteManagement.jsx`, since
  2026-12-02; see the W1 section). *(Since 2026-12-14 `/admin/projects`
  and since 2026-12-16 `/admin/customers` are
  real pages; only `/admin/settings` is still a placeholder.)*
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

**Shared database (corrected 2026-12-12): Migration A is applied there.**
The read-only preflight of the shared stage found it already in place on
2026-12-12 (see "Website Management CMS (W1)", the shared database stage
entry); who applied
it and when is UNVERIFIED. The text below is the record of 2026-11-26 and
2026-11-27, when it was not approved and existed only on the local Docker
test database.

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
- **Shared database: Migration A was still NOT APPROVED and NOT APPLIED at
  that time.** *(Corrected 2026-12-12: it is applied there; see the top of
  this section.)*
- **Deployment order:** the backend requires Migration A. Never run it
  against a database without Migration A, or public submissions will fail
  (503). The shared database has it (checked 2026-12-12).

## Git and working-tree checkpoint

**Verified 2026-12-12, 02:23 PHT (after the push, with a fetch and
`git ls-remote`):** branch `arvin`; local `HEAD` and `origin/arvin` on
GitHub both at `36016865d320df30d59d43192a6308a17f050adb` (`3601686`, the
documentation commit that records the shared stage); 0 ahead, 0 behind;
working tree clean apart from git-ignored report folders. Before the
push the remote was at `c8464e6` (fetched), and the 15 local commits went
up as a fast-forward. The commit that records the owner's approval of the
residual-risk register was made after this check and is pushed the same
way; for the state after it, use `git fetch` and `git status -sb`.

**Earlier that night: re-checked 2026-12-12 (about 02:20 PHT), locally only, no fetch before
this commit:** branch `arvin`. Local commits since `c8464e6`: the ten
listed in the next paragraph, then `80a834a` (the runner's one-attempt
sign-in rule recorded), `444b777` (runner: a progress note with stage
names only), `aede811` (runner: a refused connection text is explained
and asked for again), `06ddb8a` (runner: the pooler text with the
password in it is accepted, screen cleared) and the documentation commit
that records the shared stage. **The hold on the push is released:** the
last-admin fix is live on the shared database since 2026-12-12 (W1
section, the shared database stage entry). The push to `origin/arvin`
follows this commit
under the owner's authorization of 2026-12-11; this file cannot record
its own push, so check with `git fetch` and `git status -sb`. The working
tree is clean apart from git-ignored report folders.

**Earlier: re-checked 2026-12-11 (evening), locally only, no fetch:** branch
`arvin`. Local commits since `c8464e6`, none pushed: `bc50f49` (fail-safe
harness, G3 round 2, reviewed baseline manifest), `136b4fd` (handle-only
step termination), `7cc9348` (non-blocking guard, R0, Session 4/5 tests),
`fd2fc0a` (Sessions 3–5 recorded, proposed last-admin fix), `7f1c610`
(the fix in the local rebuild, shared-stage runner), `636f812` (the
runner compares every stage with the local states), `98308e4` (R0 with
the fix recorded; false "output held" stop fixed), `e9a75b5` (runner:
backup copy, checks after every step), `17a92aa` (Step 1 recorded),
`e2aa00e` (runner: one sign-in attempt only; its questions in one
function), and the documentation commit that records this checkpoint.
The local tracking ref `origin/arvin` still
points to `c8464e6`; **the remote on GitHub was not re-checked:
UNVERIFIED.** **The push is held back on purpose:** these commits describe
the last-administrator weakness, which is still live on the shared
database, and the repository is public; push after the fix is applied
there. *(Released on 2026-12-12, see above.)* The working tree is clean
apart from git-ignored report folders.

**Earlier: re-checked 2026-12-09 (consolidated G3 remediation), locally only, no
fetch:** branch `arvin`; `HEAD` is `c8464e6` (`test(w1): add Step D tests
and record Session 2 pass`), after `01aff2e` (`docs: update pushed Git
checkpoint`). The local remote-tracking ref `origin/arvin` also points to
`c8464e6` (0 ahead, 0 behind), as of the last fetch or push (2026-12-09,
about 18:48 PHT). **The remote state on GitHub was not re-checked in this
pass: UNVERIFIED.** The working tree has uncommitted changes (the STACK step
files, the G3 remediation and these documents); nothing was staged,
committed or pushed. **2026-12-10:** still uncommitted, now also the
fail-safe implementation (`rebuild.mjs`, `sessionGuards.mjs` and their
tests; changes to `run.mjs`, `mg2.mjs`, `tripGate.mjs`, `w1tests.mjs`,
`w1stack.mjs` and their tests), the archived Revision 9
(`docs/w1-archive/`) and these documents; HEAD unchanged (`c8464e6`);
nothing staged, committed or pushed.

Earlier record (verified 2026-12-09, after the push):

- **Branch:** `arvin`.
- **Latest pushed commit at that time:**
  `3f6b090a20145ee28b8661ef3daab564099003bd`
  (`docs: record W1 Session 1 pass on the corrected migration`). Local
  `arvin` and `origin/arvin` pointed to the same commit (checked locally and
  on GitHub with `git ls-remote`): 0 commits ahead, 0 behind. The working
  tree was clean after that push.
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
- The Projects section shows a labelled layout preview with sample photos
  ("not Braunwork projects", titles "to be supplied"; checked in
  `src/pages/Projects.jsx` on 2026-12-09); there is no populated Braunwork
  project portfolio in `src/data/projects.js`.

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
- **Dashboard:** *(Updated 2026-12-16:)* the planned items are built
  (follow-ups, customer and project counts, recent inquiries and
  projects; roadmap Phase 9); see "Dashboard (roadmap Phase 9)".
- **Inquiry conversation:** The detail view shows inbound, outbound and
  internal-note messages. Internal notes use
  `POST /api/admin/inquiries/:inquiryId/messages`; customer replies use the
  replies route. Messages enter an inquiry only by manual import; there is no
  automatic synchronization.

## Planned, not implemented

No implementation was found for the following roadmap areas:

- *(Updated 2026-12-16:)* Customer Management, simple scope (roadmap
  Phase 6), is now built (committed, not pushed) and its database stage is on
  the shared database; switched on since 2026-12-16 (18:03 PHT, real-use
  test passed); see "Customers (Migration 1)".
- Projects (roadmap Phase 7): the internal part is built since
  2026-12-14 (see "Projects (internal project management)"; on the
  shared database and switched on since 2026-12-14). Each project's
  Website tab and the public Portfolio followed on 2026-12-15 (one
  shared project record), the customer link with Customers on
  2026-12-16 (switched on that evening). Still not built: a customer filter in the
  project list.
- Website Management: the Portfolio was built on 2026-12-15 (see
  "Project Website tab and public Portfolio"). Page Content, Website Photos, Reviews and the website QR code
  are built since 2026-12-13 (see "Website Management beyond W1"); their
  database stage (W2) is on the shared database since 2026-12-13.
- *(Updated 2026-12-16:)* Dashboard improvements (roadmap Phase 9) are
  now built; see "Dashboard (roadmap Phase 9)".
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

**Latest: 2026-12-12, on the `arvin` working tree:** the shared-stage
runner's unit tests (`node --test tools/shared-db/`) **16/16** (after
`06ddb8a`, and again with the documentation commit); `npm run lint`
passed; `git diff --check` clean; SQL hashes unchanged (W1 `114ea0a9…`,
rollback `7166d932…`, Migration A `4e2b0fee…`, last-admin fix
`25e98ee1…`). On `80a834a` (2026-12-11, late evening) and again on the
final commit `3601686` (2026-12-12, about 02:45 PHT, for acceptance
criterion 3): backend tests **310/310**, frontend and shared tests
**121/121**, `npm run lint` and `npm run build` passed. After the
confirm tick boxes were removed from the Website page (2026-12-12, about
21:45 PHT): frontend and shared tests **119/119**, lint, build and the
headless browser checks (15/15, 36/36, 21/21) passed; backend tests not
re-run (no backend change). The runner's
questions were exercised again on an
emulated Windows console (11 scenarios with made-up input, no
connection), and its `--from=P3` path was rehearsed on a throwaway
container that copied the shared starting point (Migration A applied,
fake rows): every phase as expected. **Shared database (2026-12-12,
02:02–02:07 PHT): every phase passed** (W1 section, the shared database
stage entry). No local database session ran that night.

**Previous: 2026-12-11 (evening), on the `arvin` working tree:** the session
module's whole suite (`node --test tools/offline-db-session/`, nothing
skipped, including the process-starting tests) **204/204** after the
step-runner fix; the shared-stage runner's unit tests
(`node --test tools/shared-db/`) **15/15** (after `e2aa00e`);
`npx eslint tools/shared-db tools/offline-db-session` clean;
`git diff --check` clean; SQL hashes unchanged (W1 `114ea0a9…`, rollback
`7166d932…`, Migration A `4e2b0fee…`, last-admin fix `25e98ee1…`).
Local database (through the protected session only): R0 with the fix
PASS; four rebuilds PASS (plus the one inside Session 3); Session 3 three
times VOID, then **PASS 63/63** (see the W1 section). The shared-stage
runner was rehearsed on a throwaway container
(pinned PostgreSQL image, internal Docker network, fake rows; never the
shared database): all eight phases as expected. Build, backend and
frontend/shared tests were not re-run: no backend, frontend or shared
file changed since they last passed.

**Previous: 2026-12-11 (final full run; work of 2026-12-10/11), G3 consolidated remediation round 2, on the `arvin`
working tree with its uncommitted changes (no database, Docker, Supabase,
R0, `--rebuild` or other service; no process-starting tests; nothing
created in `tools/offline-db-session/.out/`):** session unit tests run per
file with `node --test --test-isolation=none`: `baselineManifest` 6/6
(new), `d3` 11/11 (new), `localPaths` 12/12, `rebuild` 13/13,
`sessionGuards` 17/17 (marker, manifest, C2 and wiring tests rewritten or
added), `tripGate` 7/7, `w1tests` 29/29 and `w1stack` 31/31 (together
126/126). **Not run and unverified:** the 25 process-starting tests (7 in
`w1tests.test.mjs`, 18 in `w1stack.test.mjs`, excluded by name pattern).
`npx eslint tools/offline-db-session backend/test-db/w1` and
`npm run lint` passed; `node --check` passed on every
`tools/offline-db-session/*.mjs`; `git diff --check` clean; SQL hashes
(W1 `114ea0a9…`, rollback `7166d932…`, Migration A `4e2b0fee…`) and the
`stack.w1db.js` / `stackHelpers.js` pins unchanged; `pending.w1db.js`
still 187 TODOs; no `BASELINE-REFERENCE.json`. Build, backend and
frontend/shared tests not re-run (only the harness, the W1 test folder and
documents changed).

**Previous: 2026-12-10, G3 follow-up (fail-safe blockers), on the `arvin`
working tree with its uncommitted changes (no database, Docker, Supabase or
other service; no process-starting tests; nothing created in
`tools/offline-db-session/.out/`):** session unit tests run per file with
`node --test --test-isolation=none`: `tripGate` 7/7, `localPaths` 12/12,
`sessionGuards` 13/13 (C2 cases and wiring tests rewritten or added),
`rebuild` 13/13, `w1tests` 29/29 and `w1stack` 31/31 (together
105/105). **Not run:** the same 25 process-starting tests as below (7 in
`w1tests.test.mjs`, 18 in `w1stack.test.mjs`, excluded by name pattern).
`npm run lint` and `npx eslint tools/offline-db-session` passed;
`node --check` passed on `run.mjs`, `sessionGuards.mjs`, `rebuild.mjs`,
`mg2.mjs`, `w1tests.mjs`, `w1stack.mjs` and `tripGate.mjs`; SQL hashes
(W1 `114ea0a9…`, rollback `7166d932…`, Migration A `4e2b0fee…`) and the
`stack.w1db.js` / `stackHelpers.js` pins unchanged; `git diff --check`
clean. Build, backend and frontend/shared tests not re-run (only
`tools/offline-db-session/` and documents changed).

**Previous: 2026-12-10, fail-safe implementation C1–C4, on the `arvin`
working tree with its uncommitted changes (no database, Docker, Supabase or
other service; no process-starting tests):** session unit tests run per file
with `node --test --test-isolation=none`: `tripGate` 7/7, `localPaths`
12/12, `sessionGuards` 11/11 (new), `rebuild` 13/13 (new), `w1tests` 29/29
and `w1stack` 31/31 (together 103/103). **Not run** (they start child
processes, local servers or sockets, which this pass did not allow): 7
tests in `w1tests.test.mjs` and 18 in `w1stack.test.mjs`, excluded by name
pattern; they last passed on 2026-12-09 as part of 111/111, before these
changes. `npx eslint tools/offline-db-session backend/test-db/w1`,
`npm run lint` and `npm run build` passed; `node --check` passed on every
`tools/offline-db-session/*.mjs`; SQL hashes and the `stack.w1db.js` /
`stackHelpers.js` pins unchanged; `git diff --check` clean. Backend
(310/310) and frontend/shared (121/121) tests were not re-run: no backend,
frontend or shared file changed since 2026-12-09.

**Previous: 2026-12-09, consolidated G3 remediation, on the `arvin` working
tree with its uncommitted changes (no database, no Docker or Supabase, no
Gmail, no other service):** session unit tests
(`node --test tools/offline-db-session/`) 111/111; backend tests
(`cd backend && npm test`, mocked; Node's default discovery finds no
`test-db` file) 310/310; frontend/shared tests (`node --test src shared`)
121/121; `npm run lint` and `npm run build` passed (the lint covers
`tools/` and `backend/test-db/`); `node --check` passed on `run.mjs`,
`tripGate.mjs`, `w1tests.mjs`, `w1stack.mjs`, `stack.w1db.js` and
`stackHelpers.js`; all 21 file pins and the 5 package versions valid; SQL
hashes unchanged; `git diff --check` clean for tracked files, and the six
new untracked files were scanned separately (no trailing whitespace, LF).
The tests used only in-process loopback (127.0.0.1) test servers and
short-lived child Node processes. The local database tests were not run
(no database was used).

Earlier record, run on 2026-11-30 on the `arvin` worktree (no database, no
Supabase, no Gmail):

- **Frontend/shared tests** (`node --test src shared`): 82/82 passed.
- **Backend tests** (`cd backend && npm test`, mocked): 242/242 passed after
  the Gmail reconnect safety fix (`db035a2`, which added 8 tests; 234/234
  before it). (The earlier 247 count dropped when the obsolete confirmation
  code and its tests were removed on 2026-11-27.)
- **Lint** and **build**: passed. **`git diff --check`**: passed for the
  committed Gmail changes.

The local database tests (`npm run test:db`) were not run on 2026-11-30; the
last recorded result is 23/23 (Migration A section). The W1 local database
results are in the W1 section (Session 1 and Session 2, 2026-12-09). These
results are not evidence of production deployment or live-service
verification.

## Website Management CMS (W1) — status (started 2026-11-30, updated 2026-12-12)

- **2026-12-12, about 21:45 PHT: the "Confirm" tick boxes and the "not
  yet confirmed" notices are removed from the Website page (owner's
  decision).** The owner opened `/admin/website` while signed in, with
  their own backend and website running, quoted the Footer notice ("Not
  yet confirmed by the company: Services list. Tick “Confirm” next to a
  value once the company has confirmed it.") and wrote: "i think you do
  not need to add this tick boxes on the footer and contact form". That
  is also the first time the signed-in page was seen working through
  the real backend on the shared database (it loads; saving, preview,
  restore and publish were not reported).
  - *Changed (frontend only):* `WebsiteManagement.jsx` no longer shows
    the notice, the "Unconfirmed" tags, the admin tick boxes, the
    "saved as unconfirmed" hint or the warning before publishing; the
    publish dialog now says "Visitors see the new content as soon as you
    publish." The helpers `confirmableFields`, `hasSomethingToSave` and
    `publishWarning` and their two tests were removed; the page no
    longer sends `confirm_fields`.
  - *Not changed:* the database (it still keeps `unconfirmed_fields`;
    every changed value stays "unconfirmed" there, unseen), the backend
    (it still accepts `confirm_fields` from admins), the SQL files and
    their hashes. Which values the company has confirmed is now tracked
    outside the system.
  - *Checks:* frontend and shared tests 119/119 (121 minus the two
    removed tests), `npm run lint`, `npm run build`, and the headless
    browser checks against the fake API (public 15/15, website 36/36
    with the five confirmation checks rewritten to expect nothing shown,
    staff 21/21). Backend tests were not re-run (no backend change). Not
    looked at in the real page by Claude Code (no login); the owner's
    running website picks the change up on reload.
- **2026-12-12: W1 is switched on in the owner's backend settings, and
  its public side works through the real backend.**
  - *03:09 PHT, the switch.* The owner was given the four manual steps
    and answered "no worriees, do it yourself please". Claude Code set
    `WEBSITE_CMS_ENABLED=true` in `backend/.env` with a small program
    that prints only counts and yes/no answers: the setting was absent;
    three lines were added at the end (two comment lines and the
    setting); the 13 other settings and every earlier byte are unchanged;
    no copy of the file was made. Claude Code saw nothing of the file.
    The file is git-ignored, so the change is not in the repository.
  - *20:37 PHT, first check through the real backend* (the owner had
    paused the work in between). Claude Code started the backend from
    the owner's settings for about 15 seconds and stopped it again. For
    that run the confirmation worker was forced off, checked before the
    start, so the queued confirmation e-mail could not be sent. Results:
    the start-up line "Website CMS is on."; `GET /api/website/content`
    answers 200 with Contact (4 fields) and Footer (2 fields), equal to
    the website's built-in content, with `Cache-Control: public,
    max-age=60`; the website's own loader (`loadSiteContent`) accepts
    that answer as published content; the admin website routes answer
    401 without a login instead of 503 `WEBSITE_CMS_DISABLED`.
    Afterwards nothing was listening on port 5000. Published content
    exists only where W1 is applied, so the owner's settings point at
    the shared database (concluded from the answer; the settings were
    not read).
  - *Not checked:* the signed-in `/admin/website` page; saving, preview,
    restore and publish through the real backend; the staff
    website-access switch in Staff Management; the public pages in a
    browser. The admin parts need a login; the owner's first look is the
    next step.
  - *Side findings.* `GET /api/supabase/health` answers 503: it reads
    `staff_profiles` as `anon`, which has no SELECT grant on the hardened
    database (the error code was not read). Older than W1, unchanged, and
    nothing calls that route. The settings loader reported 13 of the 14
    settings as newly loaded while the worker override was set, which
    suggests the owner's settings contain
    `CONFIRMATION_MESSAGE_ID_DOMAIN` (UNVERIFIED); a normal start would
    then start the confirmation worker (see the note on the queued
    confirmation job in the shared database stage entry below).
  - *For local runs:* a backend run against the local database (no W1)
    now needs `WEBSITE_CMS_ENABLED=false` in the shell.
- **2026-12-12, about 02:50 PHT: W1 is recorded as accepted.** EX-2 was
  the last open item: asked whether the dashboard's "Exposed schemas" box
  lists only `public` and `graphql_public`, the owner answered "yup".
  Recorded as the owner's confirmation; Claude Code did not see the page,
  and the box's exact text was not reported (`PROJECT_DECISIONS.md`, "W1
  accepted"). Basis: E1 40 of 40, TX-4 and the end-to-end publish (local
  database, 2026-12-11); the residual-risk register approved by the
  owner; the code checks on `3601686`; the shared database stage passed
  (Migration A present, the last-admin fix and W1 applied, MG-1 and MG-6
  passed, 2026-12-12); E2 is 4 of 4 with EX-2 as just described. **Not
  part of the acceptance:** none of the 143 residual-risk IDs was run;
  W1 is still switched off and has never been used through the real
  backend and website on the shared database; several judgement calls
  are not reviewed by G3. The content W1 published on the shared database
  equals the website's built-in Contact and Footer content (compared on
  2026-12-12), so switching W1 on changes nothing visitors see until
  someone publishes a change. *(Switched on later that day; see the
  entry above.)*
- **2026-12-12, about 02:40 PHT: the owner approved the residual-risk
  register.** Asked whether the 143 untested W1 checks may stay documented
  as untested risks with none counted as passed, the owner answered "okay
  go please" (`PROJECT_DECISIONS.md`). With that the acceptance criteria
  of D-2 are met: E1 40 of 40, TX-4 and the end-to-end publish passed
  (local database, 2026-12-11); the register is approved; backend tests
  310/310, frontend and shared tests 121/121, lint and build passed on the
  final commit `3601686`; the SQL hashes are unchanged. None of the 143
  IDs was run or is counted as passed. **Still open before W1 is recorded
  as accepted: EX-2** (the owner's look at "Exposed schemas" in the
  Supabase dashboard), as the owner was told when asked. *(Confirmed by
  the owner minutes later; see the entry above.)*
  `WEBSITE_CMS_ENABLED` remains the owner's switch.
- **2026-12-12, 02:02–02:07 PHT (2026-12-11 18:02–18:07 UTC): the shared
  database stage — PASS. The last-admin fix and W1 are applied on the
  shared database; Migration A was already there. The local database was
  not used.**
  - *How it ran:* `tools/shared-db/apply.mjs` in a console window on the
    owner's PC, opened by Claude Code at the owner's request; the owner
    pasted the Session pooler text. Claude Code never saw the password or
    that window, only the results files, which do not contain it. Each
    change ran in one transaction with its own preflight and post-checks,
    after a dry run; Claude Code read every phase's results before
    allowing the next phase. The charger was connected during the change
    phases.
  - *First run (about 01:56 PHT), read-only:* the checks found
    **Migration A already applied** (its 2 tables and 5 functions, the
    `id` INSERT grant, one submission record and one confirmation job),
    which the records did not say. That run was ended before any change.
    The path that starts at the fix (`--from=P3`) was then rehearsed on a
    throwaway container copying this starting point, and a second run was
    started.
  - *Second run:*

    | Phase | Finished (PHT) | Result |
    |---|---|---|
    | P0 read-only checks, backup copy | 02:02:08 | same as the first run; backup copy saved (11 tables) |
    | P3 fix, dry run | 02:03:06 | both fix notices, ROLLBACK, exit 0; structure export identical |
    | P4 fix applied, then checks | 02:04:07 | COMMIT, exit 0; function body `4234e7ed…41ccb`; checks: no problems |
    | P5 MG-1 and MG-6 (W1 dry run) | 02:05:32 | MG-1 refused (exit 3); dry run ROLLBACK, exit 0, 13.3 s; exports identical |
    | P6 W1 applied | 02:06:52 | COMMIT, exit 0, 13.2 s; post-checks: no errors |
    | P7 checks after W1 | 02:07:33 | no problems; "all phases done" |
  - *Preflight:* PostgreSQL 17.11; the admin function was the exact
    faulty version the fix expects (`fdfc9310…c0988`); no application
    connection (only idle platform services), no waiting lock, no long or
    prepared transaction; the newest inquiry dated from 2026-11-28 and no
    sign-in session had been used in the last 24 hours.
  - *The fix:* the structure export before and after differs only in the
    two variable names; the roles export is unchanged. Checks inside one
    transaction that was rolled back: a public inquiry is saved and its
    duplicate recognized (one inquiry, one submission record, one pending
    confirmation job); a staff update that keeps the role works; demoting
    and deactivating the last active admin are both refused with
    **BW001**; `anon` cannot call the submit function. Staff rows and row
    counts were unchanged afterwards.
  - *W1:* MG-1 (the migration's preflight refuses when a
    `braunwork_website_*` role already exists; probe inside the dry-run
    copy, never committed) and MG-6 (the dry run ends in ROLLBACK, exports
    identical) passed first. After the COMMIT: three NOLOGIN roles; 5
    tables with RLS enabled and forced; 32 functions, of which the 11 API
    functions can be executed by `service_role` only; 2 documents, 2
    versions and 4 events seeded; no USAGE on `braunwork_private` for
    `anon` or `authenticated`; the 4 new `staff_profiles` columns and the
    guard triggers. All equal to the rehearsal. Checks afterwards (rolled
    back): `website_get_published()`
    returns contact and footer; the admin document list returns 2;
    inquiries and BW001 as before; the only errors are the two expected
    refusals for `anon`.
  - *Compared with the local tests:* shared schema hashes
    `3e46f6ab…c43b2` (with Migration A), `62d7b0c6…d36a3` (with the fix),
    `3065c326…01571` (with W1); locally the same stages are `e00f431a…`,
    `7b9e4879…`, `bd8f48e9…`. At every stage the two exports differ in
    exactly two lines: how two older CHECK constraints
    (`gmail_reply_attempts_subject_check`,
    `inquiry_attachments_file_name_check`) are printed, with nested
    brackets on shared (and in the baseline file) and flattened in the
    local replay. Same meaning; judged harmless by Claude Code, **not
    reviewed by G3**.
  - *E2 status:* MG-1 and MG-6 passed on the shared database; TX-4 passed
    locally (Session 3). **EX-2 is open** (the dashboard's "Exposed
    schemas" must list only `public` and `graphql_public`; the database
    holds no such setting to read, so the owner checks it by eye).
    *(Confirmed by the owner later that night; see the first entry of
    this section.)*
  - *Not done or unverified:* EX-2; the Supabase Backups page (the
    runner's own backup copy was saved instead); who applied Migration A
    on the shared database and when; the status of the one confirmation
    job found there *(read on 2026-12-16: already sent on 2026-11-28; see
    "Queued confirmation email checked" in the Settings section)*.
    `WEBSITE_CMS_ENABLED`
    was not changed (the owner sets it) and no backend was run against
    the shared database.
  - *Evidence (git-ignored, on the owner's PC):*
    `tools/shared-db/.out/2026-12-11T18-01-22-133Z-shared/` (the run) and
    `tools/shared-db/.out/2026-12-11T17-56-19-952Z-shared/` (the first,
    read-only run). Each holds `P0_backup.dump`, a copy of real company
    data: never read, share or commit it.
  - *Runner changes that night* (`444b777`, `aede811`, `06ddb8a`; unit
    tests 16/16): a progress note with stage names only; a refused
    connection text is explained and asked for again (at most five
    times); the pooler text with the password already in it is accepted
    (the screen is cleared right after the paste, no input history,
    nothing saved). Decisions: `PROJECT_DECISIONS.md`. Full record:
    `backend/test-db/w1/README.md`, "Shared database stage".
  - **W1 is not accepted yet:** the owner's approval of the residual-risk
    register (143 IDs, none counted as passed) and EX-2 remain. *(Later
    that night the owner approved the register and confirmed EX-2, and
    W1 was recorded as accepted; see the two entries above.)*
- **2026-12-11, afternoon and evening: Step 1 (the last-admin fix in the
  local baseline) and the shared-stage runner. Local database only; the
  shared database was not touched.**
  - The owner approved the fix for the local baseline and, in principle,
    for the shared database in the order Migration A, the fix, W1, after
    read-only preflight checks there (`PROJECT_DECISIONS.md`).
  - The verified rebuild now applies the fix after Migration A (pinned
    file); the baseline manifest is Revision 1 (schema hash
    `7b9e4879…cd709d`, derived). **R0 with the fix: PASS** (05:29 UTC,
    recorded in the manifest by Claude Code, not reviewed by G3).
  - **Session 3 after the fix: PASS, 63/63** (14:19 UTC, the fourth
    attempt): harness, inventory, probes, 57 database tests and all 6
    stack tests passed, **AR-6 included** (demoting and deactivating the
    only active admin are refused with BW001); rollback, E3 = E0, verified
    rebuild, no marker, Supabase stopped. Three earlier attempts ended
    **VOID** and are not counted (D-1): a Windows shutdown during the run;
    a false safety stop in the step runner (fixed); a protection check
    that could not complete on an overloaded PC. All 63 tests had passed
    in the two of them that reached the tests.
  - **Acceptance (D-2) after this run:** E1 **40 of 40**; TX-4 passed;
    the end-to-end publish passed (Session 5). Still open before W1 is
    accepted: the owner's approval of the residual-risk register (143
    IDs, none counted as passed) and the shared stage. **W1 is not
    accepted yet.** *(The shared stage passed on 2026-12-12; see the
    entry above.)*
  - A real defect in the session harness was found and fixed on the way
    (a false "output still open" safety stop; commit `98308e4`; the rule
    itself is unchanged), and `--resolve-session` was used for the first
    time (a run cut off by a Windows shutdown). Session-module suite
    **204/204**, nothing skipped.
  - **Shared-stage runner** (`tools/shared-db/apply.mjs`, commits
    `7f1c610`, `636f812`, `e9a75b5`, `e2aa00e`): started by the owner,
    who types the database password at a hidden prompt; read-only checks
    and an optional backup copy first; for each of the three pinned
    files a dry run and then the real run; functional checks after every
    committed change (rolled back); it waits for Claude Code's review
    between phases. A failed first sign-in ends the run with no second
    attempt (Supabase blocks an address after repeated wrong passwords).
    Unit tests 15/15; the three questions were exercised on an emulated
    Windows console (made-up input, no connection: paste, a repeated
    question, Backspace, special characters, Ctrl+C, an empty password;
    the password is never shown); **rehearsed on a throwaway container**
    (every stage equals the locally tested state; a wrong password gives
    one attempt and a clear message). **Not yet run against the shared
    database** at that time *(run on 2026-12-12; see the entry above)*.
  - Details: `backend/test-db/w1/README.md`, "Runs on 2026-12-11" and
    "Step 1".
- **2026-12-11, local database runs (full execution authorization; the
  shared database was not touched):**
  - The first R0 was VOID: the in-process guard's synchronous PowerShell
    checks starved the session's event loop. Fixed (same checks, now
    asynchronous, `tools/offline-db-session/guardLoop.mjs`); session-module
    suite 200/200, nothing skipped. Then the verified rebuild passed and
    **R0 passed** (recorded in `baselineManifest.mjs` by Claude Code, not
    reviewed by G3). Commit `7cc9348`.
  - **Session 3** (`--w1-tests`): **TESTS FAILED, 62 of 63 passed.** All 57
    database tests, STACK-0, STACK-1 (W-T1-a, W-C-b, TX-4), STACK-2, RE-8
    and STACK-A1 passed. **AR-6 failed because of a pre-existing defect** in
    `admin_update_staff_profile` (live on the shared database, not caused by
    W1): its variable `current_role` is a reserved SQL keyword inside
    expressions, so the last-administrator check never runs and the last
    active admin can be demoted or deactivated (proven in a throwaway
    PostgreSQL 17.11 container). Fix proposed, tested in a throwaway
    container, **not approved and not applied anywhere** (that morning;
    approved the same afternoon, see the entry above):
    `backend/sql/fix_admin_update_staff_profile_last_admin.sql`; the
    readable source `backend/sql/admin_update_staff_profile.sql` carries the
    same rename. The quiet check also recorded one extra idle PostgREST
    connection; since 2026-12-11 that count is evidence only (decision in
    `PROJECT_DECISIONS.md`; busy, transaction, lock and prepared-transaction
    checks unchanged).
  - **Session 4** (`--w1-fixtures`): **PASS, 18/18** (W-T1-j, W-T1-i-0/1/2,
    CK-4, CK-6 for all six change functions, W-C-c, W-C-d, W-C-e).
  - **Session 5** (`--w1-publish`, the D-2 end-to-end publish): **PASS,
    13/13**.
  - Every run ended with the W1 rollback (E3 = E0), a passing verified
    rebuild, Supabase stopped and no marker left; none was VOID.
  - Acceptance (D-2) as of that morning: E1 39 of 40 passed, AR-6 failed
    (needs the fix and a Session 3 re-run); TX-4 passed; the end-to-end
    publish passed. **W1 is not accepted.** Details:
    `backend/test-db/w1/README.md`, "Runs on 2026-12-11" and "Session 3
    findings". *(That evening AR-6 passed after the fix: see the entry
    above.)*
- **2026-12-11 (full execution authorization by the owner):** the step
  termination no longer uses `taskkill /T`: only the registered step process
  is terminated, always through a process handle; its children end with its
  libuv job and a read-only check reports any survivor as SAFETY (VOID,
  REBUILD-REQUIRED). The watchdog ends with the session process (static
  finding; no automatic action after a session crash, consistent with D-1).
  The session-module test suite ran with nothing skipped: **160/160** (incl.
  the 25 previously excluded process tests and 2 new ones). Details:
  `backend/test-db/w1/README.md`, "Termination design".
- **Design:** the W1 design for Contact and Footer content (Option A,
  Revisions 7 to 8.7) was accepted by the user and the security reviewer as
  the design baseline on 2026-11-30. The design text was exchanged in the
  review conversation; it is not stored in this repository.
- **Implementation:** draft SQL only. `backend/sql/w1_website_cms.sql`
  (migration) and `backend/sql/w1_website_cms_rollback.sql` (reference-only
  rollback) keep their original PROPOSED / NOT APPROVED / NOT APPLIED / NOT
  TESTED headers (the files are unchanged). Since then, the migration and the
  rollback have been tested on the local database during MG-2 (2026-12-09,
  see below). The migration was applied to the shared database on
  2026-12-12 (the shared database stage entry of this section); the
  rollback has never been run there.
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
  browser check against a fake API passed 36/36. *(2026-12-12: the
  unconfirmed markers, the confirmation tick boxes and the warning were
  removed from the page at the owner's request; see the W1 section.)*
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
  W1 data (rebuild afterwards). Until 2026-12-09 only syntax and lint were
  checked; since then they run only through the protected `--w1-tests`
  session (Session 1 and Session 2 below), never with `npm run test:db:w1`.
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
- **STACK step (G2 of the full-stack plan, written 2026-12-09, NOT YET RUN):**
  first G3 review (2026-12-09) **not approved** (6 must-fix items); G2
  remediation done the same day without any database. The consolidated G3
  review that followed was also **DO NOT APPROVE** (B1, B2, C1–C4 and minor
  items); the consolidated remediation was done the same day without any
  database or service (details: `backend/test-db/w1/README.md`, "G3
  remediation (consolidated)"). **Awaiting a new G3 review; G3 is not
  approved, Session 3 is not authorized.**
  - `backend/test-db/w1/stack.w1db.js` (5 tests: STACK-0 preflight, AR-6
    (body code BW001 and unchanged data; HTTP status recorded only),
    STACK-1 for W-T1-a, W-C-b and TX-4, STACK-2 error calibration, RE-8 =
    only the real `POST /api/admin/staff` route with local GoTrue and
    PostgREST; plus STACK-A1, ancillary and not an acceptance item: the
    Mailpit e-mail and the upsert conflict path) and `stackHelpers.js`; the
    session side is `tools/offline-db-session/w1stack.mjs`, run as the last
    plan step.
  - Safety: local CLI keys read in memory only and passed to the test over
    IPC (exact message shape, channel closed on every path); all test output
    scanned and redacted, including 16-character pieces of a key; every
    request through a guarded fetch (127.0.0.1 only, exact allow-list,
    header and `apikey` checks, no redirects, closed for good after one
    refusal); a socket audit refuses other destinations, DNS and UDP;
    PostgREST and GoTrue must both be identified and quiet afterwards; the
    session alone removes this run's Auth rows (exact ownership, verified in
    the transaction; since the consolidated remediation only users proven
    to be this run's own are deleted, and an Auth user reported by the test
    but not proven its own is a blocker) and requires every catalog-listed
    `auth` table to equal its snapshot; before every Supabase stop (session
    or watchdog) a running test step process is terminated, graceful then
    forced, both time-limited, and the stop is meant to start only after its
    exit is verified. **Approved by the user (G3 follow-up, 2026-12-09):**
    the order terminate → verify exit → stop, bounded graceful and forced
    termination, and an unverified exit is a SAFETY blocker with no cleanup
    or restoration claimed. **Awaiting explicit user confirmation (not
    approved):** the exact time limits (5 s graceful, 10 s forced, 30 s
    held pipes, 10 s wait for a starting step), whether Supabase is still
    stopped after an unverified exit (the code does stop it), which process
    owns the stop, and IPC instead of the fd 3 channel. Anything unproven is
    a blocker.
  - Trip coordination (consolidated remediation, B1): the watchdog first
    records a trip commitment, then looks at the active-step record; the
    session first records its intent (step start or Auth cleanup), then
    checks for a commitment. A step or cleanup therefore cannot start after
    a trip is committed, and a step registered at the same moment is still
    found and terminated (or the run is a SAFETY blocker). Neither side
    reacts instantly; tested with real files and simulated timing only. The
    MG-2 psql steps are outside this protocol (they still fail closed).
  - Session runner change (all plan steps): a step now finishes on its exit
    plus closed output pipes, and is never killed by PID after its exit
    (with Node 26 on Windows the `close` event did not fire after the
    session closed the IPC channel). Consolidated remediation: a short
    retry when the active-step record is briefly locked (C4); a SAFETY
    blocker if a process started by a step keeps its output open after the
    step exits (C2; could not be reproduced on this PC, tested with a
    simulated process only, nothing is killed by PID); DNS queries and
    Worker threads refused in the test process and every socket's peer
    checked (C3; child processes and native code are not covered); the
    test's Express server listens on a random port 20000–49151, never in
    the guarded 54321–54327 range; skipped tests are reported as skipped.
  - Checks without a database (2026-12-09, after the consolidated
    remediation): session unit tests 111/111 (incl. the real pinned
    supabase-js/auth-js clients and the real staff route through the guard
    against a fake Kong), backend tests 310/310, frontend/shared tests
    121/121, lint and build passed, `node --check` passed, all pins and the
    5 package versions valid (new pins for `stack.w1db.js` and
    `stackHelpers.js` only), SQL hashes unchanged (`114ea0a9…`,
    `7166d932…`), `git diff --check` clean. Earlier record after the G2
    remediation: 86/86.
  - Expected Session 3: 63 tests (57 + 5 + STACK-A1), only if all six run as
    written; after a pass E1 would be 31 of 40 and E2 1 of 4. Open points to
    verify on the first run: `backend/test-db/w1/README.md`, "STACK step".
- **Final G3 review and fail-safe model (2026-12-10):**
  - Final G3 review (ChatGPT, after the 8-part evidence package): **NOT
    APPROVED**. Blockers P1 (watchdog survival after the session process
    dies), P2 (containment of the test process tree), P3 (database
    quiescence); Auth cleanup findings (could interrupt its own COMMIT,
    deleted mixed audit entries, R5 cascade event, no connect/close
    timeout). A P1/P2 Windows experiment plan reached Revision 9; it was
    never accepted or run.
  - W1 consolidated safety review (Claude, 2026-12-10) proposed fail-safe
    recovery instead; the owner approved **D-1 to D-5** the same day (see
    `PROJECT_DECISIONS.md`): VOID + permanent REBUILD-REQUIRED marker, no
    claimed recovery (D-1); acceptance = 40 E1 + TX-4 + one end-to-end
    publish test, 143 IDs in a residual-risk register (D-2); W-T1-h via the
    W-T1-i fixtures + W-T1-j + TX coverage (D-3); IPC, 5/10/30/10 s, stop
    ownership, unconfirmed exit = VOID (D-4); verified rebuild ends
    Sessions 3 and 4 (D-5). Revision 9 is shelved, not deleted
    (`docs/w1-archive/p1-p2-experiment-plan-revision-9.md`).
  - Implemented the same day, harness only, without any database, Docker or
    Supabase (**not yet run**): C1 marker
    `tools/offline-db-session/.out/REBUILD-REQUIRED` (atomic, before any
    stop; blocks every session except `run.mjs --online --rebuild`; cleared
    only by a passing verified rebuild, kept as evidence); C2 leftover-process
    preflight (session/watchdog, `*.w1db.js`, `docker exec` psql into the
    local DB container; unreadable = blocked; never terminates); C3 the STACK
    Auth cleanup and snapshot removed (Auth rows are read-only evidence; the
    session ends with rollback, E3 = E0, then the verified rebuild in
    `rebuild.mjs`: Migration A pin, `db reset`, P-B, Migration A,
    schema/roles = baseline, seed profile = fresh seed, no W1 objects; D4 = D0
    no longer claimed); C4 VOID result, atomic trip record. This supersedes,
    in the STACK item above, the Auth cleanup/snapshot description and the
    items listed as awaiting confirmation (now D-4). Tests: see the
    validation record.
  - **Awaiting a new G3 review; G3 not approved; Sessions 3, 4 and 5 not
    authorized.** Session 4's fixture tests (8 E1, W-T1-i fixtures, W-T1-j)
    are not written; Session 5's end-to-end publish procedure is not
    designed. The seed-profile expectation and the first rebuild are
    unverified until the first run. Details:
    `backend/test-db/w1/README.md`, "Final G3 verdict, fail-safe model and
    acceptance".
  - **G3 follow-up (2026-12-10, code and documents only; not run):**
    implemented: `--rebuild` checks its baseline reference before anything
    starts (before, it started Supabase first); the planned marker is
    written by `--mg2` and `--w1-tests` right after E0 and before the
    first SQL statement (before, plain `--mg2` wrote none, so a double
    hard kill during its SQL left no marker, contrary to D-1); a Supabase
    container already running blocks before start; the leftover-process
    check (C2) also covers the W1 scripts, Migration A local tests, the
    Supabase CLI and host `psql`, treats other forms naming the session
    tool or the database tests as ambiguous (blocking), and runs again right
    before `supabase start` and right before the first SQL statement.
    **Not resolved (blocker):** the baseline bootstrap. The reference is
    still recorded on first use; the candidate E0 hashes are verifiable
    from four reports but cover only two schemas and the roles and all come
    from the same hand-maintained database. Proposed (not written): pinned
    expected hashes, no trust on first use, and an "R0" verification
    rebuild from committed files before Session 3. Needs the owner's and
    G3's decision. Remaining limitation: a double hard kill before the
    planned marker (database only read) leaves no marker; such a run has
    no result and must be read as VOID. Details:
    `backend/test-db/w1/README.md`, "Baseline bootstrap" and "Double
    hard kill". *(Both resolved in code by round 2, below.)*
  - **G3 consolidated remediation, round 2 (2026-12-10, code and documents
    only; NOT RUN; awaiting G3 review):** trust on first use removed; the
    reviewed baseline manifest (`baselineManifest.mjs`) is the only
    trusted baseline; since 2026-12-11 it is REVIEWED (values approved by
    G3, activated with the review record, values unchanged; the
    `authenticator` → `service_role` check is evidence only in `--r0`
    and `--rebuild`), so `--r0` and `--rebuild` pass the manifest gate,
    while every SQL session refuses to start until R0 passes and is
    recorded. New SESSION-IN-PROGRESS marker (before anything can start;
    preflight → stack-start → database-change; cleared only at a completed
    end) and `--resolve-session` route (read-only; never terminates or
    stops anything). `--mg2` retired. C2 tightened (host `pg_dump`,
    `pg_dumpall`, `pg_restore`; any other `docker exec`; docker commands
    naming `supabase_db` or 54322; `server.js`), plus a record of the
    client backends right before the first SQL statement. D-3 written and
    pinned (`faultFixtures.w1db.js`, `fixtureSource.js`; W-T1-j, W-T1-i-0
    control, W-T1-i-1, W-T1-i-2; Session 4 plan `--w1-fixtures`); CK-4,
    CK-6 and W-C-c..e not written. Session 5 designed (README), not
    written. Details: `backend/test-db/w1/README.md`, "G3 consolidated
    remediation, round 2".
- **Not yet verified against a real database** *(updated 2026-12-12)*:
  W1's signed-in admin pages (edit, preview, restore, publish, staff
  website access) through the real backend on the shared database. The
  public content route and the 401 answers of the admin routes were
  checked on 2026-12-12 after W1 was switched on (W1 section, the entry
  "W1 is switched on"); the other checks there ran inside the database.
  EX-2 was confirmed by the owner's own look on 2026-12-12 and was not
  seen by Claude Code. The rest of the shared database stage ran and
  passed on 2026-12-12 (Migration A found applied; the last-admin fix,
  MG-1, MG-6 and W1; the shared database stage entry of this section).
  AR-6 passed locally with the fix on 2026-12-11
  (Session 3, 14:19 UTC), and BW001 was checked on the shared database on
  2026-12-12. The 13 E1 checks outstanding before 2026-12-11, TX-4, the
  end-to-end publish and the verified rebuild ran on the local database on
  2026-12-11 (all passed; AR-6 after the fix). The other 143 register IDs
  are residual risks under D-2, not acceptance items; the owner approved
  the register on 2026-12-12, and W1 was recorded as accepted that night
  (first entry of this section).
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
- **Prerequisites:** Migration A on the shared database before W1 (met:
  both are there since 2026-12-12); company confirmation of the Contact
  and Footer values (still open).

## Website Management beyond W1 — status (2026-12-13)

**In one sentence:** page text, reviews, photos and the website QR code
are built and tested on this PC, and the database part (W2) is **applied
on the shared database since 2026-12-13, 23:42 PHT** (approved by the
owner that evening). **The real-use test behind a login passed on
2026-12-14** (Footer correction, a text edit, a photo upload to real
Supabase Storage, the privacy checks; see "Real-use verification").

### W1 reconciled against its acceptance criteria

- The agreed criteria (D-2) are met and recorded: E1 40 of 40, TX-4, the
  end-to-end publish, the approved residual-risk register (143 IDs, none
  counted as passed), E2 4 of 4, applied on the shared database, switched
  on. No authorized W1 database work is left.
- **Real use (found 2026-12-13, 22:10 PHT):** the published Footer on the
  shared database no longer equals the built-in content: its company name
  reads "Brownwork Builders Corporation" (built-in: "Braunwork Builders
  Corporation"). Only a save, preview and publish through the real
  backend can produce that, so those three work there; who did it and
  when was not looked up (Claude Code read the public route only). **The
  public footer shows that name until someone publishes a correction**;
  the owner has to say whether it was a test. Restore and the staff
  website-access switch are still unused there, as far as known.
  How it was found: Claude Code started the real backend with the new
  code for a few seconds (spare port, confirmation worker forced off,
  public read-only routes only): start-up "Website CMS is on.";
  `GET /api/website/content` 200 with contact and footer; the website's
  loader takes those two from the database and its built-in content for
  the page text, reviews and photos (W2 was not there yet at that time);
  `GET /api/website/photos/<unknown id>` 404; the admin website routes
  and the photo upload answer 401 without a login.
- Still open and the company's: confirmation of the Contact and Footer
  values.

### What was built

- **Page text and Reviews** (`e7e78a4`): tabs Home, About, Services,
  Materials, Process and Reviews on `/admin/website`, with the same
  draft → preview → publish → history flow as Contact and Footer. The
  preview shows the real public section. Reviews can be added, edited,
  hidden, reordered and removed. One rules file
  (`shared/websiteContentSpec.js`) drives the forms, the backend checks
  and the database rules; the built-in text (`src/data/sitePageContent.js`)
  is what the site shows when nothing is published.
- **Website Photos** (`b816ba7`): a Photos tab with the 26 fixed photo
  spots (Home 4 large + 3 cards, About 4, Services 6, Materials 6,
  Process 1, Reviews 1, Contact 1). A spot keeps its labelled sample
  photo until an uploaded photo is published for it. Uploads: JPEG, PNG
  or WebP up to 15 MB, at least 300 px; every file is re-encoded with
  `sharp` (upright, at most 2400 px, WebP), which removes camera and
  location details. Files go to a **private** Storage bucket
  (`website-photos`) that the backend creates on the first upload.
  The public route `GET /api/website/photos/:id` hands out a photo only
  while the published Photos content names it; drafts and previews load
  photos through the signed-in admin route. Code:
  `backend/services/websitePhotos.js`, `src/data/sitePhotoSpots.js`,
  `src/data/sitePhotoRules.js`, `src/components/useSitePhotos.js`.
- **Website QR code** (`4cddf98`): button in the Website page header;
  PNG and SVG download; made in the browser, no database.
- **Portfolio:** prepared only (roadmap 8.2; `PROJECT_DECISIONS.md`).

### Database stage W2 (applied on the shared database, 2026-12-13)

- `backend/sql/w2_website_pages.sql` (SHA-256 `87b9562f…e58379`, 1338
  lines, final `COMMIT` on line 1338) and
  `backend/sql/w2_website_pages_rollback.sql` (`df04bc62…646b4`). Both are
  **generated** by `node tools/website-sql/build-w2.mjs` from the pinned
  W1 file, the rules file and the built-in text; never edit them by hand.
- What it does: adds seven documents (home, about, services, materials,
  process, reviews, photos) to the W1 engine, each published with the
  site's built-in content; replaces 9 W1 functions with the same text and
  a longer document list; adds one helper function for the rules
  (`braunwork_private.website_validate_fields`). No new table, no new
  role, no grant to `anon` or `authenticated`; Contact and Footer are not
  touched. Preflight refuses any database that is not exactly "W1
  applied, W2 not applied".
- Shared-stage tool: phases P8 (dry run) and P9 (apply and checks),
  started with `node tools/shared-db/apply.mjs --from=P8`
  (`caad462`, re-pinned in `b816ba7`).
- On a database without W2 (the local baseline) the backend and the page
  work as before: the Website page lists only the documents the database
  has, and the public site shows its built-in text and sample photos.
- **Since it is applied on the shared database, the two files are final**
  (like the W1 files): no regeneration, no edit; a later change of the
  rules or of the seeded text needs a new, separately reviewed and
  approved migration. A further run of the stage tool needs the owner's
  new approval.

### Shared stage for W2 — 2026-12-13, 23:38–23:43 PHT (15:38–15:43 UTC): PASS

- *Approval:* the owner, 2026-12-13 (`PROJECT_DECISIONS.md`, "W2
  approved for the shared database"), with nine conditions (full
  preflight and dry run first; verify state and backup; right project;
  the tested tool; verify afterwards; no reset, wipe, truncate or
  delete; private bucket; no automatic deletion of replaced photos; stop
  on any difference or failed check).
- *How it ran:* `node tools/shared-db/apply.mjs --from=P8` in a console
  window on the owner's PC, opened by Claude Code; the owner pasted the
  Session pooler text and asked for the backup copy. Claude Code never
  saw that window or the password, only the results files, and allowed
  each phase after reading the one before.
- *P0, read-only (23:38–23:39):* connected as `postgres`, PostgreSQL
  17.11. **Right database:** the structure and roles exports are
  byte-identical to the ones this database had after W1 on 2026-12-12
  (`3065c326…01571`, roles `2616c78e…c558`), the staff fingerprint is
  the same, 3 inquiries as then. W1 present (3 roles, 5 tables, 32
  functions), W2 absent. The website tables showed the use since then
  (6 requests, 4 versions, 2 preview grants, 14 security events; the
  Footer at draft revision 2, published twice). No waiting locks, no
  long transactions. **Backup copy saved:** 16 tables, 320 KB
  (`P0_backup.dump` in the run's folder: real company data, never read,
  shared or committed).
- *P8, dry run (23:40):* 0 errors, ended in `ROLLBACK`, 14.8 s;
  afterwards the exports and every row count were identical to P0. This
  also settled the open question: **Supabase's hosted setup accepts
  W2's `CREATE OR REPLACE` under the W1 owner roles.**
- *P9, apply (23:42):* 0 errors, ended in `COMMIT`, 4.8 s. Seen from
  outside right before and after: 9 documents (the 7 new ones at
  revision 0, each published, one version each); **Contact and Footer
  rows unchanged** (same revisions, generations and version counts);
  33 website functions = 23 unchanged, 9 replaced (owner and grants of
  each unchanged), 1 new (`braunwork_private.website_validate_fields`:
  owner `postgres`, not SECURITY DEFINER, executable by the editor role
  only; not by `anon`, `authenticated`, `service_role` or the other two
  owner roles); the three owner roles cannot create objects in
  `public`; guard triggers unchanged; all six document-name rules list
  9 names; the 11 API functions still for `service_role` only; RLS
  enabled and forced on the 5 tables; `anon` and `authenticated` have
  no access to the private schema.
- *Existing data:* only three row counts changed, all W2's own
  (`website_documents` 2 → 9, `website_document_versions` 4 → 11,
  `website_security_events` 14 → 28). Inquiries (3), messages, staff
  (fingerprint identical; 1 active admin, 1 active staff), Gmail
  tables, Migration A objects and the last-admin fix are unchanged.
- *Functional checks after the change (level 4, everything rolled
  back):* an inquiry submit and its duplicate work; staff counts
  restored; `website_get_published()` returns all nine documents;
  `anon` is refused both functions, as expected.
- *Structure export after W2:* `67b4f9e4…13f3d4`. It differs from the
  rehearsed local one (`fdfedd5f…04f66`) in exactly the two known
  lines (print form of two older CHECK constraints; same meaning,
  judged harmless by Claude Code as before, not G3-reviewed).
- *Through the real backend afterwards (about 23:50 PHT; started by
  Claude Code for a few seconds each time, spare port, confirmation
  worker forced off, public read-only routes):* start-up "Website CMS
  is on."; `GET /api/website/content` 200 with nine documents; the
  website's loader takes all nine from the database; the seven new ones
  and Contact equal the built-in content, the Footer differs only in
  `company_name` (the edit found earlier that day);
  `GET /api/website/photos/<unknown id>` 404; the admin website routes
  and the photo upload answer 401 without a login.
  **Observed:** in 3 of 4 short runs the very first request after
  start-up took 10.8 s and answered 503 (the first connection to
  Supabase from this PC timed out; error code `unknown`); every
  following request answered in under a second. The website then shows
  its built-in content for that one page view. Not seen in the three
  runs earlier that evening. **Cause (measured about 23:55 PHT): the
  PC's internet connection that night, not the code and not W2.** Plain
  TCP connections from this PC to the API host's two IPv4 addresses
  timed out about half the time, and so did connections to Cloudflare's
  own addresses (Supabase's API is behind Cloudflare), while GitHub and
  Google connected every time. It was not limited to the first request:
  2 of 8 requests spaced 6 s apart failed the same way. Node waits 10 s
  for such a connection before giving up; reads are not retried by the
  backend. A change (save, publish, upload) that hits this reports an
  unknown outcome: reload and look before repeating it.
- Docker Desktop was started for the run and stopped afterwards; nothing
  else on the PC was changed. Results folder:
  `tools/shared-db/.out/2026-12-13T15-38-36-680Z-shared/` (git-ignored).

### Real-use verification on the live system — 2026-12-14, about 10:55–11:25 PHT: PASS

- *How:* the owner authorized Claude Code to do the test itself through
  an authenticated browser session, without access to the owner's login.
  Claude Code opened a separate Edge window with a temporary profile;
  the owner signed in there; Claude Code drove that window (clicks and
  typing on the page; it read only what the page shows, never the
  password field or the session). The owner's backend and website ran
  in the two windows opened the night before (new code, owner's
  settings, confirmation worker off for that run). Afterwards: signed
  out, window closed, temporary profile deleted.
- *The signed-in Website page:* all nine tabs load through the real
  backend. Every tab opened untouched asks nothing, has "Save draft"
  off and no "Changed" tag (the fix of `83048c5`, now seen on the real
  page).
- *Footer correction (owner's instruction):* company name changed to
  "Braunwork Builders Corporation" → **Save draft** (the public route
  still returned the old name) → **Preview draft** (the corrected name
  in the preview) → **Publish** → the public route and the public page
  show the corrected name; Contact and the service labels unchanged.
- *Text edit:* Home, "Small script line", "Since 2019" → "Since 2019 ·
  check" → save (not public) → preview (shown) → publish (public route
  at once; the public page follows within a minute, because browsers
  keep that route for 60 s) → the original put back the same way. Done
  twice; the public page showed the test text and then the original.
- *Photo, first contact with real Supabase Storage:* a generated test
  picture (1600×1200 JPEG) uploaded to the first Home photo spot. The
  backend created the bucket `website-photos` and stored the picture
  (the code continues only if the service reports the bucket as not
  public). Saved as a draft: the public route named no photo and the
  draft photo's own address answered **404** without a login. Preview:
  the picture shown from private storage. Published: `200`,
  `image/webp`, 1600×1200, 15.6 KB, no EXIF or XMP, `nosniff`; the
  public page showed it with its description; the same photo through
  the admin route without a login **401**; a made-up photo ID 404.
- *Clean-up:* the spot switched back to the sample photo and published:
  the public route names no uploaded photo and the test picture answers
  **404** again. Public content afterwards: Footer with the corrected
  name, everything else equal to the built-in content. Left behind on
  purpose: the test file `cbdf6385-225d-4590-baa6-f6b61cc0f6bf.webp` in
  the private bucket (files are never deleted automatically; the owner
  can remove it in the Supabase dashboard) and the history entries of
  these edits (Footer, Home, Photos).
- *Not done:* Claude Code's own direct look at the bucket's settings
  and storage policies with the service key (blocked by the safety
  system; the owner can look in the dashboard: the bucket must not be
  marked Public); whether the uploaded picture carries no "Sample"
  label on the live public page (covered by the fake-API browser checks
  only); restore, discard and the staff website-access switch on the
  shared database; anything as a non-admin staff member.
- The connection to Supabase was still unreliable that morning (1 of 5
  test requests failed beforehand); every step of the test went through
  on its first try.

### Tests performed (this PC only; throwaway containers with fake data)

- Backend `npm test` 334/334; frontend, shared and tool unit tests
  171/171; lint; build.
- Browser checks against the fake API (`npm run check:browser`): public
  15/15, Website page 99/99 (every tab, photo upload → preview → publish
  → public page, QR downloads scanned with a QR reader, phone width),
  Staff Management 21/21.
- `tools/website-sql/rehearse-w2.mjs` 63/63 on a throwaway PostgreSQL
  17.11 container: dry run, apply, the database rules equal the
  JavaScript rules on 3649 cases, save/preview/publish as the real API
  role, rollback back to the exact W1 schema.
- `tools/website-sql/stack-check-w2.mjs` 33/33: the real backend code
  (supabase-js → PostgREST → PostgreSQL) incl. the photo path with the
  real photo service; the photo files went to an in-memory stand-in.
- Shared-stage tool rehearsals: full run P0–P9 from the baseline (every
  export equals the tested state; after W2 `fdfedd5f…04f66`),
  `--from=P8 --backup` on a database that already had W1, and a second
  `--from=P8` (refused by the preflight, nothing changed).
- **On a database that was in real use** (because the shared database
  now is one): `tools/website-sql/prior-use.mjs` first edits, previews,
  publishes, restores and discards Contact and Footer and changes a staff
  member's website access; then `rehearse-w2.mjs` 63/63 and the stage
  tool `--from=P8 --backup` (every phase as expected). The published
  Footer and the Contact draft were exactly as before afterwards.
- The rendered public page is identical before and after the photo
  change while nothing is published (CMS off and on, 1440 and 390 px).

### Not verified

- **Storage settings seen directly.** Upload, read, "not found" and the
  private bucket work against real Supabase Storage since 2026-12-14
  (see "Real-use verification"); the bucket's settings and storage
  policies were not read directly (the owner can look in the dashboard).
- Behind a real login, still unused on the shared database: restore,
  discard, the staff website-access switch, and the page as a non-admin
  staff member.

### Limits to know

- Old photo files are never deleted automatically (a replaced photo stays
  in private storage; nobody can reach it publicly).
- The photo description is required by the form for visible photos, not
  by the database.
- "Mentions" and the photos of the Projects section are not editable.
- No malware scanning of uploads (they are re-encoded as pictures, which
  drops anything that is not picture data).

## Projects (internal project management) — status (2026-12-14)

Built and tested on this PC. **Its database script is on the shared
database since 2026-12-14, 21:09 PHT** (approved by the owner; see
"Shared stage for Projects"). **Switched on in the owner's
`backend/.env` since 2026-12-14, 21:16 PHT, and the real-use test on the
live system passed that evening** (see "Switched on and real-use test").
Decisions:
`PROJECT_DECISIONS.md`, "Projects: decisions of 2026-12-14".

### What was built

- **Page** `/admin/projects` (sidebar: Project Management), for every
  signed-in active staff member: overview with counts (total, Planning,
  Ongoing, On Hold, Completed, Cancelled); list with search by name,
  filters by status and type, sorting (recently updated, newest, oldest,
  name, start date) and paging, all done by the server on stored data;
  create and edit form; details view; status change with a confirmation;
  internal notes; photos (several at once, large view, removal with a
  confirmation); empty, loading and error states; phone width.
- **Fields:** name, type (seven fixed types in `shared/projectSpec.js`),
  location, description, start date, expected completion, actual
  completion, status, internal notes, photos. Checks in the form, in the
  backend and again in the database (lengths, real dates, expected and
  actual completion not before the start).
- **No customer link yet:** there is no Customers system to link to
  (roadmap Phase 6). The column and the customer filter come with that
  page.
- **No deletion of projects** (status Cancelled instead). Photos can be
  removed.
- **Who may do what:** administrators everything; staff with project
  access create and edit projects and add or remove photos; every other
  active staff member can only look; signed-out, inactive and non-staff
  accounts get nothing. Administrators give and remove project access in
  Staff Management (not for themselves, not needed for administrators).
- **Backend:** `/api/admin/projects` (`/access`, `/summary`, list, create,
  details, edit, photo upload, photo read, photo removal) and
  `PUT /api/admin/staff/:userId/projects-access`. Switch
  `PROJECTS_ENABLED` (exactly `true`; anything else = off: 503
  `PROJECTS_DISABLED`, and no Projects table is touched). Every Projects
  database call is made with the signed-in person's own token, so the
  database's own rules decide; the service-role key has no rights on the
  Projects tables. Two people editing the same project: the second save
  is refused (409) and a reload is offered.
- **Database script** `backend/sql/p1_projects.sql` (SHA-256
  `b570d16ca98d64697caf40b71c7e41a201f87d64c2985ce8c35e6ba40bf5ea4a`,
  final `COMMIT` on line 395) and `p1_projects_rollback.sql`
  (`108bb4d2…7dbe8e3`): three new tables in `public` (`projects`,
  `project_photos`, `project_editors`), row security enabled and forced
  on all three, nine row rules for signed-in staff only, four small
  trigger functions in `braunwork_private` (stamps, the 60-photo limit),
  narrow column grants. **It only adds things:** no existing table,
  function, rule, grant or row is changed (`staff_profiles` gets no new
  column). `anon`, `service_role` and `braunwork_function_owner` get
  nothing.
- **Photos:** the same cleaning as website photos (JPEG/PNG/WebP, 15 MB,
  re-encoded to WebP without camera or location details, at least 300 px
  wide and high, 60 per project) in a private bucket of their own,
  `project-photos`, which the backend creates private on the first
  upload. A photo is served only through the signed-in route and only
  when the database lets that person see its row. There is **no public
  route** for projects or project photos.
- **Stage tool:** `tools/shared-db/apply.mjs` has two more phases, P10
  (readiness check and dry run) and P11 (apply, then checks of
  inquiries, staff, website and projects, all rolled back; then a
  line-by-line comparison that only new lines were added to the
  structure).

### Tests performed (this PC only; throwaway containers with fake data)

- Backend `npm test`: 356/356. `node --test src shared tools/website-sql
  tools/shared-db`: 200/200. Lint clean. Build OK. `git diff --check`
  clean.
- Browser checks against the fake API (`npm run check:browser`): public
  15/15, Website 108/108, Staff 21/21, **Projects 66/66** (create, edit,
  status, dates, notes, photos, search, filters, sorting, paging,
  conflict, persistence after reload, staff with access, view-only
  staff, 401 without a login, switched off, phone width).
- **Database rehearsal** (`node tools/projects-sql/rehearse-p1.mjs`, real
  PostgreSQL 17.11 with the shared structure): 59/59. Dry run changes
  nothing; apply only adds lines; every existing row unchanged; a second
  run is refused; `anon` and `service_role` are refused; nobody can forge
  IDs, creator or timestamps; view-only staff cannot write; inactive and
  non-staff accounts see nothing; only administrators change the editor
  list; the 60-photo limit; the existing staff, website and inquiry
  functions still work; the rollback is refused while any project
  exists and restores the structure byte for byte on empty tables; the
  W2 and W1 rollbacks still pass with Projects in place.
- **Real backend code against a real database**
  (`node tools/projects-sql/stack-check-p1.mjs`: the real routes and
  store through supabase-js and PostgREST into that PostgreSQL): 51/51,
  including direct database-API attempts by a view-only, an editor, a
  stranger, an inactive account, `anon` and the service role, refused
  file types and sizes, and search with `%` and `_`. Stand-ins there:
  the login check (a token signature check instead of Supabase Auth) and
  the file store (memory instead of Supabase Storage).
- Website check with Projects applied
  (`node tools/website-sql/stack-check-w2.mjs`): 33/33.
- **Stage tool rehearsal** (`--rehearsal --auto-go`): `--from=P8` (W2 and
  Projects in one run) and `--from=P10 --backup` on a database with
  website history: every phase as expected; structure after Projects
  `5f2ca1b1…803bd7` (pinned as `afterProjects`); a second `--from=P10`
  is stopped by the readiness check.

### Shared stage for Projects — 2026-12-14, 21:05–21:11 PHT (13:05–13:11 UTC): PASS

Approved by the owner on 2026-12-14 (asked "Do you approve running the
Projects database script … on the shared database through the stage
tool, starting at phase P10 with a backup first?", the owner answered
"okay can u open again"). Run with
`node tools/shared-db/apply.mjs --from=P10` in a console window the owner
typed into; Claude Code never read that window. Results folder:
`tools/shared-db/.out/2026-12-14T13-05-09-283Z-shared/` (git-ignored; it
holds `P0_backup.dump`, real company data: never read, share or delete).

- **P0 (21:05):** the same database as after W2 (structure and roles
  exports identical to `67b4f9e4…13f3d4` / `2616c78e…c558`); no waiting
  locks, no long transactions; backup copy saved (16 tables, 337 KB).
- **P10 (21:07):** readiness as expected (nothing of Projects there;
  `auth.uid()` reads the request claims; staff can read their own
  profile); dry run 0 errors, ended in `ROLLBACK`, exports unchanged.
- **P11 (21:09):** `COMMIT`, 0 errors. Seen from outside: 3 tables with
  row security enabled and forced, 9 rules for signed-in staff only, the
  grants as designed, 4 trigger functions, no public function, nothing
  for `anon` or the service role. Existing checks (inquiry submit and its
  duplicate, staff update, BW001 on demoting and deactivating the last
  administrator, the website read path) as expected, rolled back.
  Projects checks with the real administrator and the real staff member
  (IDs never printed), rolled back: administrator creates, edits and
  adds a photo row; staff member sees but cannot change; access given;
  with access the staff member creates; exactly the six expected
  refusals. Tables empty afterwards (0 projects, 0 photos, 0 editors).
- **Nothing existing changed:** the structure export gained 543 lines
  and lost or changed none; every existing table has the same row count
  as before; staff still 1 active administrator and 1 active staff.
- Shared structure export after Projects: `ec7b0688…8f46e422`; it
  differs from the local `5f2ca1b1…803bd7` in the same two known lines
  (how two older CHECK constraints are printed).
- **Still off at that moment:** `PROJECTS_ENABLED` was not set yet
  (switched on a few minutes later, see below).

### Switched on and real-use test on the live system — 2026-12-14, 21:16–22:57 PHT: PASS

- **Switched on (21:16 PHT):** the owner asked for it ("do it urself
  please" to "set PROJECTS_ENABLED=true … and then run the real-use
  test"). Claude Code added the one line `PROJECTS_ENABLED=true` to the
  owner's `backend/.env` with a program that shows nothing of the file
  (14 settings before, 15 after, the others unchanged). The owner's own
  backend (`node --watch`, started by the owner) restarted itself after
  its start file was touched; `/api/admin/projects/access` without a
  login then answered 401 instead of 503.
- **Test:** done by Claude Code in a separate Edge window the owner
  signed in to (Claude Code never saw the password or the session; the
  tab was never reloaded), through the owner's backend and the real
  Supabase database, login and Storage. 31 checks, all passed:
  - the page is on; 0 projects at the start;
  - an empty form and a completion date before the start are refused;
  - a project is created, shown with its details and staff-only notes,
    edited, and its status changed (with a question first);
  - two test pictures uploaded to real Storage (both answered 201) and
    shown from memory; a PDF is named and never sent;
  - without a login the pictures, the project, the list and the counts
    answer 401, and the public website photo route does not know the
    pictures (404);
  - a picture opens large; counts, search, status and type filters and
    sorting answer from the stored data;
  - after leaving the page and coming back everything is read from the
    server again; Staff Management shows the project access control
    (not clicked);
  - both pictures removed again; the project marked Cancelled.
- **Two interruptions, neither a defect of the stored data:** the first
  run stopped at "pictures shown" because the test window was covered by
  another window (a picture is fetched only when its tile is on screen;
  a covered window reports nothing as on screen); once the window was on
  screen, both requests met the backend during a restart (502 from the
  website dev server) and the page showed "Could not load · Try again";
  "Try again" loaded both (200, 800×600).
- **Left on the live system:** one project, "Test project (rename me)",
  status Cancelled, no photos (projects cannot be deleted; the owner can
  rename and reuse it). No staff member was given project access.
  *(Found on 2026-12-15 with status **Planning**, last changed
  2026-12-14 at 23:04:02 PHT, after the test had ended and its window
  was closed; see "Pre-activation review" in the next section.
  It was left as found. Since the 2026-12-15 test it also has one empty
  website draft; see "Real-use verification of the project website
  side".)*
- **Not done:** giving or removing project access for the real staff
  member through the page (it changes a colleague's rights; the
  database-level check of the stage covered it, rolled back); a
  non-admin staff member signed in on the live system; the bucket
  `project-photos` and its settings read directly (the backend creates
  it private and refuses a public one; the owner can look in the
  dashboard); a build served as the production site (the test used the
  dev website server).

### Not done, not verified

- The points listed under "Not done" in the real-use test above.
- Customer filter in the project list (not built). The customer link
  came with Customers on 2026-12-16 (switched on that evening; see "Customers
  (Migration 1)"). The Project Website tab and the Portfolio were built
  on 2026-12-15 (next section).

### Limits to know

- The 60-photo limit is a practical limit: two uploads at the very same
  moment could end at 61.
- Uploads are re-encoded as pictures but not malware-scanned; the upload
  rate limit is in memory, per backend instance.
- The rollback refuses to run while any project or photo exists (it can
  never delete real project data); it removes the list of staff with
  project access.
- If a photo's row is removed but the file removal fails, the file stays
  in the private bucket (unreachable, never public).

## Project Website tab and public Portfolio — status (2026-12-15)

Built and tested on this PC. **Its database script is on the shared
database since 2026-12-15, 10:48 PHT** (approved by the owner; see
"Shared stage for the project website side" below). **A controlled
real-use test on the live system passed on 2026-12-15 (13:00–13:58 PHT,
with limitations; see "Real-use verification of the project website
side" below)**: the feature was switched on for 21 minutes, one labelled
test entry was public for 4 minutes and then unpublished. **The feature
is switched on for normal use since 2026-12-15, 15:01 PHT** (approved by
the owner; see "Switched on" below): every project page has a Website
tab now. **The first real project, "Valle Verde Residence", is
published since 2026-12-15, 15:46 PHT** (the owner's request; "First
real Portfolio draft prepared" and "First real project published"
below), so the public Projects section shows it instead of "Portfolio
coming soon". Production deployment is the owner's separate decision.
Decisions:
`PROJECT_DECISIONS.md`, "Project Website tab and Portfolio: decisions of
2026-12-15".

### What was built

- **Website tab on each project** (`/admin/projects/<id>`, tabs Project |
  Website): public title, category, general location, year completed,
  public description; a photo chooser over the project's own photos
  (tick "show on the website", choose the cover; up to 30); **Save
  draft**, **Preview** (the public project page exactly as a visitor
  would get it, with the chosen photos) and **Discard changes**; a status
  box that says Not published / Draft · not published / Published /
  Published · changes not published yet, with the public address and a
  link once published; for administrators **Publish**, **Publish
  changes** and **Unpublish**, each with a question first; a "leave
  without saving?" question; a reload offer when someone else changed the
  details in the meantime. Staff without project access see everything
  read-only; staff with project access prepare drafts and see
  "Administrators publish."
- **Photos tab side:** a photo that is on the website shows the tag "On
  the website" instead of the Remove button.
- **Public Portfolio:** the Projects section of the home page shows the
  published projects (cover, category, title, location and year, a short
  summary, "View project"; category buttons when there are at least two
  categories) and keeps the sample layout with "Portfolio coming soon"
  while nothing is published or the feature is off. **Project pages** at
  `/portfolio/<address>`: title, facts, cover, description, photo
  gallery with a large view, "All projects" back link, contact box;
  loading, not-found and could-not-load states; phone width. The top
  menu works from a project page.
- **Backend:** `GET/PUT /api/admin/projects/:id/website` (draft),
  `POST …/website/publish`, `POST …/website/unpublish` (administrators),
  and the public `GET /api/website/projects`, `/projects/:slug` and
  `/project-photos/:photoId`. Switch `PORTFOLIO_ENABLED` (exactly
  `true`, and Projects on). The staff routes use the signed-in person's
  own token; the public routes read only the published copies.
- **Database script** `backend/sql/p2_project_website.sql` (SHA-256
  `c2cb2645eda938170462fb0ee1b22155f8ec20e84a8d84a1a0acc63a23f4cfa1`,
  final `COMMIT` on line 418) and `p2_project_website_rollback.sql`
  (`c8507424…26f12e`): two new tables in `public` (`project_website` =
  the draft, `project_published` = the published copy), row security
  enabled and forced on both, eight row rules, three small trigger
  functions in `braunwork_private`, narrow column grants. **It only adds
  things**, with one addition to an existing table: a trigger on
  `project_photos` that refuses to remove a photo while a published
  project shows it. No existing column, row, function, rule or grant is
  changed. `anon` and `braunwork_function_owner` get nothing; the
  service role may read three columns of the published copies.
- **Photos:** nothing new in Storage. The files stay in the private
  bucket `project-photos`; the backend serves one to a visitor only
  while a published project names it.
- **Stage tool:** `tools/shared-db/apply.mjs` has two more phases, P12
  (readiness check and dry run) and P13 (apply, a look from outside, the
  existing checks and the new checks, all rolled back; line-by-line
  comparison that only new lines were added).

### Tests performed (this PC only; throwaway containers with fake data)

Automated, 2026-12-15 (about 09:00–09:40 PHT):

- Backend `npm test`: 375/375. `node --test src shared tools/website-sql
  tools/shared-db`: 227/227. Lint clean. Build OK. `git diff --check`
  clean.
- Browser checks against the fake API (`npm run check:browser`): public
  15/15, Website 108/108, Staff 21/21, Projects 66/66, **Portfolio
  76/76** (draft, reload, preview, photo choice, publish, the project
  appearing publicly, its page and photos, a draft saved while the old
  version stays public, publish changes, unpublish, an editor, a
  view-only staff member, direct addresses, switched off, an older
  backend, phone width, the position of the buttons).
- **Database rehearsal** (`node tools/projects-sql/rehearse-p2.mjs`, real
  PostgreSQL 17.11 with the shared structure, on top of today's
  `rehearse-w2` 63/63 and `rehearse-p1` 59/59): **70/70**. Dry run
  changes nothing; apply only adds lines; every existing row unchanged;
  a second run is refused; `anon` gets nothing; the service role reads
  three columns of published projects and nothing else; 24 wrong shapes
  of the details are refused; only the saved draft can be published,
  only by an administrator, only with a title, cover and own photos; the
  published copy stays while the draft or the internal project changes;
  the photo guard; unpublishing keeps the project, draft and photos; the
  rollback is refused while any draft exists and restores the structure
  byte for byte on empty tables; the Projects rollback cannot run while
  this is in place; the W2 rollback still passes.
- **Real backend code against a real database**
  (`node tools/projects-sql/stack-check-p2.mjs`: the real routes and
  both stores through supabase-js and PostgREST): **47/47**, including a
  visitor before and after every step, nothing internal in any public
  answer, photos (chosen 200, not chosen 404, 304 for a browser that has
  it), direct database-API attempts without a token, with the service
  key and with a viewer's, an editor's and an administrator's own token,
  and the switch off. Stand-ins there: the login check (a token
  signature check instead of Supabase Auth) and the file store (memory
  instead of Supabase Storage).
- **Stage tool rehearsal** (`--rehearsal --auto-go --from=P12 --backup`
  on a database with one existing project): every phase as expected;
  structure after `e5bd1f88…413013` (pinned as `afterProjectWebsite`);
  a second `--from=P12` is stopped by the readiness check; a run where
  no staff member is without project access also passes.
- The two test failures met on the way were wrong expectations in the
  new tests (field order in a database answer, a refusal arriving one
  step earlier, a mis-predicted address), not defects; the database
  script ran unchanged from its first execution.

### Shared database: dry run only (P12), 2026-12-15, 10:36–10:38 PHT: PASS

The owner approved **P12 only** (read-only checks, backup, dry run; no
P13, no setting change, nothing published). Run:
`node tools/shared-db/apply.mjs --from=P12` in a console window the owner
typed into; Claude Code created `GO-P12` after reading P0 and `STOP`
after P12 (the run ended "stopped before P13"). Results folder:
`tools/shared-db/.out/2026-12-15T02-36-20-002Z-shared/` (git-ignored).

- **P0 (read-only):** connected as `postgres`, PostgreSQL 17.11, no
  errors, no waiting locks, no long transactions. Structure and roles
  exports identical to the ones after the Projects stage
  (`ec7b0688…8f46e422`, roles `2616c78e…c31c558`). Row counts as after
  that stage, except `public.projects` 0 → 1 (the test project).
- **Backup copy:** saved before anything else, `P0_backup.dump`, 19
  tables, 368,706 bytes (real company data; never read, share or commit).
- **P12 readiness:** as expected: the three Projects tables are there,
  nothing of the website side is, `project_photos` has exactly its two
  triggers, `auth.uid()` reads the request claims.
- **P12 dry run:** the pinned script (`c2cb2645…23f4cfa1`) with its last
  line as `ROLLBACK`: exit 0, 0 errors, 0 notices, last statement
  `ROLLBACK`, 4.5 s in all. Its own post-checks (tables, forced row
  security, 8 policies, grants, triggers) ran on the real database and
  passed before the rollback.
- **Afterwards:** structure and roles exports byte-identical to P0; every
  row count as at P0; nothing of the website side on the database.
- **Not done in that run:** P13 (the real apply) and its checks; the
  owner approved them separately afterwards (next section).

### Shared stage for the project website side, 2026-12-15, 10:46–10:49 PHT: PASS

The owner approved **P13** after reviewing the P12 results, with
conditions: fresh P0 checks and a new backup first; the same reviewed
file (fingerprint `c2cb2645…23f4cfa1`, checked again before the run and
by the tool's own pin); only this migration; `PORTFOLIO_ENABLED` stays
off; nothing published, no permanent test records; no change to existing
company records, staff accounts, permissions or unrelated objects; stop
on anything unexpected, no repair and no rollback without reporting
first. Run: `node tools/shared-db/apply.mjs --from=P12` in a console
window the owner typed into (P0, then P12 again, then P13; Claude Code
read each phase's results before creating `GO-P12` and `GO-P13`).
Results folder: `tools/shared-db/.out/2026-12-15T02-46-22-636Z-shared/`
(git-ignored).

- **P0 (read-only):** as in the first run: no errors, no waiting locks,
  exports `ec7b0688…8f46e422` / roles `2616c78e…c31c558`, row counts
  unchanged. **New backup copy:** `P0_backup.dump`, 19 tables, 368,706
  bytes (real company data; never read, share or commit).
- **P12 again:** readiness as expected; dry run exit 0, 0 errors,
  `ROLLBACK`; exports byte-identical afterwards.
- **P13 apply (10:48 PHT):** exit 0, 0 errors, 0 notices, last statement
  `COMMIT`, 4.5 s in all. The script's own post-checks passed.
- **Seen from outside afterwards:** `project_website` and
  `project_published` exist, owned by `postgres`, row security enabled
  and forced, both empty; 8 policies (7 for `authenticated`, 1 read rule
  for `service_role`); grants as designed (`authenticated`: read both,
  insert `project_id`/`content` and update `content` on the draft;
  read, delete, insert `project_id`/`slug`/`content` and update
  `content` on the published copy; `service_role`: read `slug`,
  `content`, `published_at` of the published copy and nothing else;
  `anon`, `braunwork_function_owner` and PUBLIC: nothing); 3 trigger
  functions (not SECURITY DEFINER, empty search path, not callable by
  the API roles); triggers: one on each new table and the photo guard on
  `project_photos` next to its two existing ones; no realtime
  publication. Every other table and function unchanged (fingerprints
  of 19 tables and 54 functions identical before and after); the W1 and
  W2 snapshots identical before and after.
- **Existing checks (level 4, all rolled back):** inquiry submit
  "created", its repeat "duplicate"; an ordinary staff update works;
  BW001 on demoting and on deactivating the last active administrator;
  the published website content is returned; the two expected refusals
  (`anon` may not call the two internal functions).
- **New checks (one transaction, rolled back):** with the real
  administrator and a real staff member without project access, on two
  temporary projects: draft saved and stamped with the caller; publish
  stamped with the caller; a draft edit leaves the published copy
  unchanged; a photo shown on the website cannot be removed (`BWPUB`),
  another photo can; the staff member reads but can neither save nor
  publish nor unpublish; a stranger and `anon` see nothing; the service
  role reads one published copy with exactly the seven fields and is
  refused on the draft and on `projects`; unpublish removes only the
  published copy (draft, photo and project kept). 11 refusals, exactly
  the 11 expected. Nothing kept: both new tables hold 0 rows afterwards,
  and `projects`, `project_photos` and `project_editors` hold what they
  held before (1, 0, 0).
- **Structure comparison:** the export after is the export before plus
  412 new lines; no existing line changed or was removed (7,107 →
  7,519 lines). Roles export byte-identical. New structure fingerprint
  `ea73a756ab8262e9d4d097ba3fd802ade17b7e96b2abf7697c510cdf1fed07f2`;
  it differs from the locally rehearsed `e5bd1f88…413013` in exactly the
  two known lines (how two older CHECK constraints are printed), compared
  line by line with the rehearsal's export.
- **Data:** every row count of every existing table as at P0.
- **Still off:** `PORTFOLIO_ENABLED` was not set; checked on the owner's
  running backend right after the stage: `GET /api/website/projects`
  answers `data: null`, a project address and a photo address answer
  404. Nothing was published; no draft exists.
- Both SQL files are final now (never edit; a change needs a new
  reviewed migration). The rollback has never run on the shared
  database.

### Real-use verification of the project website side, 2026-12-15, 13:00–13:58 PHT: PASS with limitations

Asked for by the owner as a controlled test (temporary switch-on, one
temporary test entry, everything restored afterwards). Done by Claude
Code against the owner's running backend and website, the shared
database, real Supabase Auth and real Supabase Storage, in a separate
Edge window the owner signed in to (administrator; Claude Code never saw
the password or the session). The only project in the system, "Test
project (rename me)", was used; no real project exists yet, none was
touched or published. No defect was found and no code was changed.

- **Timeline (PHT):** 13:33:11 switch on (one line added to
  `backend/.env` by a no-display program, backend worker restarted);
  13:35 three labelled test pictures uploaded; 13:41:30 first draft
  saved; **13:42:52 published; 13:46:57 unpublished**; 13:48 draft
  emptied and the three pictures removed; **13:54:19 switch off** (the
  added line removed; the file is byte-identical to the one before the
  test, proven by its fingerprint); then signed out with the page's own
  button and the test window closed.
- **Before switching on:** public list `data: null`, project and photo
  addresses 404, admin routes 401 without a login, 503
  `PORTFOLIO_DISABLED` for the signed-in administrator, no Website tab,
  public site with "Portfolio coming soon" and no project links.
- **Storage and privacy (real bucket `project-photos`):** uploads
  stored (201 ×3) and shown to the signed-in administrator; the staff
  photo route answers 401 without a login; the public photo route
  answers 404 for all three while nothing is published. 36 anonymous
  requests straight to Supabase Storage (public address, plain object,
  "authenticated" address, resized-picture address, signed-link request,
  file information, each with and without the public key; list files,
  read bucket settings, list buckets, delete): none returned a file, and
  a real file answers exactly like one that does not exist. Repeated
  while the entry was published: the same. The backend's own check read
  the bucket as private at its first upload after the restart (it
  refuses a public one).
- **Website tab (administrator):** loads as "Not published" with the
  project's name and type only (nothing internal prefilled); the three
  pictures offered, none chosen; Publish unavailable until a draft with
  title and cover is saved; unsaved changes are announced; Save draft
  stores exactly the seven public fields; the draft survives leaving
  and returning; a second edit is saved; Discard returns to the saved
  draft; Preview shows the entered text and only the chosen pictures,
  at desktop width and at 390 px without sideways scrolling; a saved
  draft is not public (list empty, pictures 404).
- **Publish:** the question names the number of chosen photos; Cancel
  leaves it unpublished; after Publish the status reads "Published"
  with the address
  `/portfolio/test-only-verification-entry-not-a-real-project`.
- **Public website while published:** the list has exactly one entry
  and the detail answer has exactly the public fields; no internal
  description, location, date, note, status, internal ID or third
  picture anywhere in an answer or on a page; the two chosen pictures
  are served as WebP without camera details, the third answers 404; the
  Projects section shows the entry (title, category, location, year,
  cover, "View project") instead of the sample layout; the project page
  shows title, facts, description and both pictures, the large view
  opens, moves and closes, "All projects" and the browser's Back work;
  phone width without sideways scrolling; no failed requests, no
  console errors.
- **Boundaries while published:** an edit of the internal project
  (name, location, description) changed nothing public and nothing in
  the draft (then restored); a changed draft left the public version as
  it was, status "Published · changes not published yet"; "Publish
  changes" replaced the public version at once under the same address;
  a picture that is on the website has no Remove button, and a direct
  removal request is refused (409 `PHOTO_ON_WEBSITE`); a picture taken
  off the website answers 404 at once.
- **Unpublish:** asks first; Cancel leaves it published; afterwards the
  list is empty, the address answers 404 ("Project not found" on the
  site) and all pictures 404; the project, its draft and its pictures
  are kept. **The 5-minute limit, observed:** the one browser that had
  fetched a picture seconds before still showed its own copy; 313 s
  after the unpublish it asked the server again and got 404.
- **Other areas with the feature on and again with it off:** Projects
  (list, search, status and type filters, the five sort orders, an
  unknown one refused, status counts, details with description and
  staff-only notes), `/admin/website` (nine tabs), `/admin/staff`,
  `/admin/inquiries` (3 inquiries), staff list (2 people, 1 active
  administrator, unchanged), public content (nine documents, Footer
  name correct), the public inquiry route refusing an empty form (400,
  nothing stored), nine internal routes 401 without a login, a made-up
  token 401, the public home page without failed requests.
- **After the test:** public list `data: null`; the former address and
  all three former pictures 404; 503 `PORTFOLIO_DISABLED` for the
  signed-in administrator; no Website tab; the test project equals its
  record from before the test in every field (name, type, location,
  status, the three dates, description, internal notes, no photos; only
  "last updated" moved to 13:45 PHT); still exactly one project.
- **Left behind, with the owner's agreement given before the first
  save:** one website draft for the test project, emptied (no title, no
  text, no photos). The application cannot delete a draft (by design;
  nobody has that right through the API), and an empty draft cannot be
  published. The published-copies table is empty. The owner can remove
  that one row in the Supabase SQL editor if they want it gone; nothing
  depends on it.
- **The three test files are gone from the private bucket:** reported
  by the application at the time (the removal requests succeeded and
  the addresses answer 404 for the administrator and publicly), and
  confirmed by the owner's look into the bucket at 14:25 PHT (empty).
- **Wrong expectations of the test scripts, not defects (fixed and run
  again):** the search parameter is `q`; the list filters on submit;
  two "nothing internal" checks matched the test's own wording or the
  site's own sentence "Planning something similar?"; the Website tab
  appears after the Projects page is opened again (it asks for the
  switch once per visit); pictures load only while the test window is
  really visible.

### Pre-activation review, 2026-12-15 (about 14:10–14:40 PHT)

Asked for by the owner before deciding on activation. Nothing was
enabled, published, deleted or changed; no SQL was run.

- **The three test photo files are gone: seen by the owner,
  2026-12-15, 14:25 PHT** (screenshot of Storage → `project-photos`,
  shown to Claude Code: the bucket is empty, "Drop your files here").
  So the two test files of 2026-12-14 are gone too. What follows is why
  that look was needed. The
  application answered 200 to each removal, the photo rows are gone and
  the addresses answer 404. But the removal route answers 200 even when
  deleting the file fails (it only logs the code `PHOTO_STORAGE`;
  `backend/routes/projects.js`), so its answer does not prove the files
  are gone. Claude Code did not list the bucket (that needs the service
  key). The bucket must be empty while no project has a photo. The test
  files were `eb344444-aa01-4e1b-b0f2-459d4cee7601.webp`,
  `40426260-d1f9-4599-83a3-0b6722853702.webp` and
  `bf00324c-8efd-4d43-8400-e80f63209831.webp`.
- **The empty website draft:** last read through the application at
  13:48 PHT: project `60eec840-4272-4fd1-82a8-3c3b9ecc3976` (the test
  project; the draft's key is the project's own ID), content with all
  seven fields empty, not published. Since 13:54 the feature is off, so
  the application can neither read nor change it; it was not read again.
  The database refuses to delete a draft while a published copy of it
  exists.
- **Why the test project is "Planning" and not "Cancelled":** the test
  of 2026-12-14 ended at 22:56:48 PHT with "status: Cancelled" checked
  on the page (20/20), and its window was closed at 22:57:08. The
  project's last change before 2026-12-15 was at 23:04:02 PHT, 34
  seconds before the owner's next message, which asked whether the test
  project could appear on the public website. So the status was changed
  by a signed-in administrator after the test (only an administrator
  could: no staff member has project access, and there is one active
  administrator account), not by the test and not by the application on
  its own (nothing changes a status except a save from the page). Who
  exactly cannot be read any more: the table keeps only the last
  editor, and that was overwritten by the test of 2026-12-15; there is
  no audit log yet (roadmap Phase 10). The earlier note "status
  Cancelled" was correct when written.
- **Staff permission evidence (no staff sign-in on the live system
  yet):** the stage's database checks with the real staff member
  (10:48 PHT, rolled back: reads, cannot save, publish or unpublish);
  the real routes against a real PostgreSQL with a viewer's, an
  editor's, a deactivated person's and a stranger's token
  (`stack-check-p2`, 47/47); the browser checks with an editor and a
  view-only staff member against the fake API (76/76); the route order
  in the code (the permission check runs before the request body is
  read). **A real sign-in check is prepared, not run:** read-only looks
  plus requests that must be refused and could change nothing even if
  they were not (empty bodies, a photo ID that does not exist, the
  blank draft that cannot be published). Part 1 works with the feature
  off (Projects view-only); part 2 (the Website tab read-only; save,
  publish, unpublish refused) needs the feature on. The staff member
  signs in themselves at this PC; nobody's rights are changed.
  **Deferred by the owner on 2026-12-15 (not failed):** "The existing
  database-level checks and automated tests provide sufficient evidence
  for this stage." The existing staff member was not available to sign
  in, and a test staff account could not be created that day (next
  point but one). To be done once invitations work.
- **Code and tests re-checked:** backend 375/375 (376/376 after the
  log improvement below); frontend, shared and tools 227/227; lint
  clean; build OK; no code of this feature changed since `b4a4993`.
- **Staff invitations do not work on the live system (found
  2026-12-15, 14:34–14:40 PHT).** The owner asked for a test staff
  account ("Test Staff (verification)", `braunworktesting@gmail.com`,
  role Staff, no inquiry permission) so that the staff sign-in check
  could run. Sent from Staff Management in the test window with the
  owner signed in as administrator: three attempts, each answered "Unable
  to send the staff invitation right now." **No account was created**;
  the two existing people are unchanged. Cause as far as it can be
  seen from here: Supabase's sign-in service answers the invitation
  with a server error (HTTP 500, after about 3 s; the request is valid
  and arrives), which is what it does when it cannot send the email.
  **Cause, from the owner's screenshots of the dashboard (2026-12-15,
  afternoon):** custom SMTP is switched on and set to the email service
  Resend (`smtp.resend.com`, port 465) with the sender
  `onboarding@resend.dev`. That is Resend's shared test sender: with it
  Resend delivers only to the email address of the Resend account's own
  owner and rejects every other recipient, so an invitation to any
  other address fails (Claude Code's reading of the settings; Resend's
  own log was not seen). Lasting fix, the owner's choice: a sender on a
  domain the company owns, verified in Resend, or another sending
  account (for example a Gmail account with an app password); the
  secret is entered by the owner. **Until that is fixed no new staff
  member can be invited** (except at the Resend account's own address),
  so it is a launch item. *(Fixed on 2026-12-17 with a verified
  company sender; see "Staff invitations work again" in the Settings
  section.)* Small fix made on the way: the backend's log
  line for a failed staff action now also carries the HTTP status and
  the error's type (it said only `code: 'unknown'`), never the message;
  backend tests 376/376. The owner's backend had stopped during this
  (most likely Ctrl+C in its terminal while copying the log lines);
  for the last attempt Claude Code ran the backend itself for about a
  minute (feature off, confirmation emails off for that run) and
  stopped it again.

### Switched on, 2026-12-15, 15:01 PHT

Approved by the owner after the activation-readiness report, with
conditions: only this setting; publish nothing; leave the empty test
draft alone; no change to project records, staff permissions or
database structures; restart the backend only if required; verify and
report. No production deployment and no real project published: those
are separate decisions.

- **The setting:** `PORTFOLIO_ENABLED=true`, one line added to the
  owner's `backend/.env` at 15:01:42 PHT by a no-display program (the
  file had been byte-identical to its state before the day's test; 15
  settings before, 16 after, the other 15 unchanged). The owner's
  backend runs in watch mode; its worker restarted and answered with
  the feature on within seconds. Nothing in the repository changed.
- **Public side, without a login (11 checks, all passed):** the list
  answers `data: []` (enabled, nothing published); three guessed
  project addresses 404; the three former test pictures and an unknown
  photo ID 404; ten internal routes 401, a made-up token 401; public
  content nine documents with the correct Footer name; the home page
  shows the sample layout with "Portfolio coming soon", no project
  entry and no project link, all sections, no failed requests; a
  project address shows "Project not found".
- **Signed in as administrator (the owner signed in to the separate
  test window; 19 checks, all passed; looks only, no save, no
  publish):** the page is told the website side is on; Projects list,
  search, filters, the five sort orders, status counts and details as
  before; the project page has the tabs Project and Website; the
  Website tab loads as "Draft · not published" with the empty draft
  (last saved 13:48 PHT), Publish unavailable, "Add a public title.
  Choose at least one photo for the website."; `/admin/website`,
  `/admin/staff` and `/admin/inquiries` load; staff list unchanged (2
  people, 1 active administrator, nobody with project access); 3
  inquiries; the empty draft and the test project byte for byte as
  before (same "last saved" and "last updated"); no request other than
  reads; public list still empty at the end. Signed out with the
  page's button, test window closed.
- **Not part of this step:** any staff sign-in (deferred, see above);
  a production build or hosting; anything published.

### First real Portfolio draft prepared, 2026-12-15, 15:36–15:40 PHT (not published)

The owner gave the company profile (2026, a 107-page PDF made of
pictures; not in the repository) as the source "for now" and approved
the proposed candidate, photos and text before anything was created.

- **Candidate:** the residence in Valle Verde, Pasig City (profile
  pages 26 to 29): the project with the most photos, no outside
  designer credited on its pages, no people in the chosen photos.
  Runner-up: the residence at Two Roxas Triangle, Makati City (pages 15
  to 17). Many other projects in the profile are marked as
  collaborations with a design studio and would need that studio's
  agreement first.
- **Internal record (Projects):** one new project, named as in the
  profile, type Modular Cabinetry, status Completed, location "Valle
  Verde, Pasig City", no dates (the profile gives none); the open
  questions are written in its internal notes. Created through the
  page's own signed-in client (HTTP 201).
- **Photos:** nine cut-outs from the profile pages, uploaded through
  the page's upload field (537 to 1,068 px on the long side; each
  profile page is one flattened picture, so nothing larger exists
  there). They are in the private bucket `project-photos`. Seven are
  chosen for the website, the main kitchen view as cover; two stay
  internal (one shows household items, one a person reflected in a
  glass door). A security-camera screen at the edge of one photo was
  cut off.
- **Website draft (saved 15:38:56 PHT, "Draft · not published"):**
  title "Valle Verde Residence" (the client's family name is not in the
  public text), category Modular Cabinetry, location "Valle Verde,
  Pasig City", year empty, a three-paragraph description of what the
  photos show (no materials, brands, dates or scope claims).
- **Preview (looked at, desktop and 390 px phone width):** title,
  category, location, the three paragraphs, the cover and the six other
  chosen photos, all loaded; the two held-back photos absent; nothing
  internal; no sideways overflow.
- **Checks (35, 34 passed):** the one failure was the check itself (it
  looked for photo IDs in the preview's HTML, which shows the photos
  from page memory); the screenshots show the right seven photos.
  Without a login: public list `data: []`, the project address 404, all
  nine photos 401 on the admin route and 404 on the public route. The
  test project and its empty draft are unchanged; no publish request
  was made. Signed out with the page's button, test window closed.
- **Open before publishing (the owner's decision):** whether Braunwork
  may show these photos publicly (who took them, the client's
  agreement); the completion year; the exact scope and materials;
  better photo files (the originals instead of cut-outs).
- **Side finding:** page 4 of the profile spells the company
  "Brownwork Builders Corporation" (the spelling corrected in the
  website Footer on 2026-12-14).

### First real project published, 2026-12-15, 15:46 PHT

The owner looked at the draft ("all is good!") and asked for it:
"publish Valle Verde Residence". Done by Claude Code in the separate
test window the owner signed in to, with the page's own Publish button.

- **Before:** the saved draft was byte for byte the one of 15:38:56 PHT
  and nothing was published. The page asked first ("Publish this
  project on the website? … 7 chosen photos …").
- **Published at 15:46:17 PHT** (one publish request, HTTP 200). The
  tab reads "Published" and shows the address
  `/portfolio/valle-verde-residence`.
- **Without a login (16 checks in this step, all passed):** the public
  list holds exactly this one project; its address answers with the
  approved text and the seven chosen photos; the seven photos are
  served as WebP without camera details (383 KB together); the two
  held-back photos answer 404; the internal routes answer 401; no
  other project address exists; nothing internal is in any public
  answer (no client name, notes, status, dates or internal ID); the
  rest of the website content is unaffected. The internal project
  record, the test project and its empty draft are unchanged.
- **The public website in a browser tab without a login (10 checks, 9
  passed; screenshots looked at):** the Projects section shows the
  project (cover, category, title, location, the start of the text,
  "View project") instead of the sample layout and "Portfolio coming
  soon"; the project page shows title, category, location, the three
  paragraphs and the seven photos, no year; the large photo view opens,
  steps and closes; no sideways overflow at desktop or 390 px phone
  width; "All projects" leads back to the section; no failed requests.
  The one failure was the check itself (it compared the title's
  letter case; the page shows the title in capitals by design).
- **What "published" means today:** the project is public on every
  website that runs against the shared database. That is this PC's
  development site only; nothing is deployed to the internet yet.
- **Still open (the owner knows; not blocking):** the client's
  agreement to show the photos; the completion year; the exact scope
  and materials; better photo files (the cover is 1,066 px wide and is
  enlarged a little on large screens).
- **To take it off again:** Projects, the project, Website tab,
  Unpublish (administrators only; nothing is deleted).

### Not done, not verified

- **Staff sign-ins on the live system (deferred by the owner on
  2026-12-15, not failed):** a staff member with project
  access (none exists; nobody's rights were changed to make one), the
  staff member without project access (that login was not used) and a
  signed-in person who is not staff (no such account; none created).
  Covered only by the database-level checks of the stage with the real
  administrator and the real staff member (10:48 PHT, rolled back) and
  by the automated checks on this PC.
- **The Storage buckets in the Supabase dashboard: seen by the owner,
  2026-12-15, 14:04 PHT** (screenshot of Storage → Files → Buckets,
  shown to Claude Code): three buckets, `project-photos`,
  `website-photos` and `inquiry-attachments`; **none carries the
  "Public" label and each has 0 policies** (so no visitor and no
  signed-in person can reach a file directly; only the backend's
  service key can); `project-photos` and `website-photos` with a 6 MB
  file limit and `image/webp` only, exactly as the backend creates
  them; `inquiry-attachments` 20 MB with its list of file types. This
  agrees with the 36 anonymous requests of the test. The inside of
  `project-photos` was seen at 14:25 PHT: empty. Direct access to Storage with a
  staff member's own login token was not tried (with 0 policies it has
  no right there).
- Publishing again after an unpublish (new address) on the live system;
  a full browser reload of the signed-in page (it signs out; leaving
  and returning was used instead); the backend's console output (the
  owner's own window; only the answers were observed, none was a server
  error); a second inquiry submission and the last-administrator
  protection (both would leave permanent records or touch administrator
  access; last checked by the stage at 10:48 PHT, rolled back).
- A build served as the production site (the test used the dev website
  server).

### Limits to know

- No version history and no restore for a project's website side; no
  manual display order (newest year first).
- A photo taken off the website can stay in a visitor's own browser for
  up to 5 minutes, the list and a project page up to 60 seconds. With
  more than one backend instance, another instance could serve the old
  list for up to 15 seconds.
- The public address is fixed while a project stays published (also when
  its title changes); unpublishing and publishing again makes a new one
  from the title, so an old link can stop working.
- Public pages are rendered in the browser (no server-side page per
  project), so link previews in chat apps show the site's general title.
- The rollback refuses to run while any draft or published project
  exists, and has to run before a Projects rollback.

## Home hero video — 2026-12-15 (about 15:55–16:15 PHT)

The owner asked for the video "Kickoff Day Highlights_For Checking"
(their Downloads folder; 2 min 35 s, 222 MB, with sound) in place of the
sample photos in the Home hero.

- **What was built:** a 14-second silent loop (1600×900, 4.1 MB, 14 calm
  shots with soft fades, seamless restart) and its still picture in
  `src/assets/video/`; `src/data/siteHeroVideo.js`;
  `src/components/useHeroVideo.js`; the video layer and a small card
  ("Kickoff day highlights · Silent video" with a Pause/Play button;
  the words "Silent video" were removed later that day, see the next
  section) in `src/pages/Home.jsx`; two icons; styles. The cutting script is
  `tools/hero-video/build-loop.mjs`. The full video is not in the
  repository.
- **Behaviour:** starts by itself, muted, loops; stops while the hero is
  off screen; visitors who asked their device for less motion get the
  still picture and a Play button; visitors who asked to save data, and
  any case where the file cannot be loaded, get the four large photos
  with their "Sample photo" label and Previous/Next as before. On tablet
  and phone widths the video keeps to the upper part of the hero. The
  Website Management preview still shows the four photos (they are what
  is edited there). Home text is unchanged.
- **Checked on this PC:** lint; build; unit tests 227/227; browser
  checks against the fake API 286/286 (15 + 108 + 21 + 66 + 76,
  unchanged tests); on the development site in a headless browser 16/16
  (plays, silent, loops, pause and play, off screen, 1440/1280/1024/390
  wide without sideways scrolling, less-motion case) and 2/2 for "the
  file cannot be loaded"; screenshots looked at.
- **Not checked:** a real phone; Safari and Firefox; a production build
  on a real host (the file is 4 MB; a slow connection shows the still
  picture first).
- **For the owner to confirm:** the video shows a kickoff day in an
  existing unit and the start of removal work, not finished Braunwork
  work (its caption says only that); staff and workers are recognisable
  (their agreement); the source is marked "For Checking"; the shirts and
  the source video's end card read "Brownwork Builders Corporation"
  (the end card is not in the loop; the shirts are, small).

## Website editing by section, Home video upload and core values — 2026-12-15 (about 16:20–17:20 PHT)

The owner's requests after seeing the video and the admin page: the
video must be editable in Website Management; photos and video belong
in each section's tab, not in a separate Photos tab; no "Silent video"
text on the public website; the core values as "C.A.R.E. as our CORE"
with the supplied texts, each with one text for the internal team and
one for external stakeholders behind two minimal buttons. **Nothing of
this is committed, on the shared database, in the real Storage or
published.** Decisions: `PROJECT_DECISIONS.md`, "Website editing by
section, Home video and core values: decisions of 2026-12-15".

### What was built

- **Public site:** the hero card shows only a caption (if one is
  entered) and the Pause/Play button. The About section shows the four
  values C, A, R, E with the owner's texts word for word
  (`src/components/CoreValues.jsx`): large letter, name, two small text
  buttons ("Internal team" / "External stakeholders"), the internal
  text first. A published uploaded video is used for the hero; until
  one exists the clip built into the code plays; without any video the
  four photos show.
- **Website Management:** one tab per section; a "Text / Photos" switch
  in every tab that has photo spots (Home: "Photos & video"); no Photos
  tab. Home → "Photos & video" has the video spot (upload, replace,
  remove, description, optional caption, a small player). About has the
  core values list (name and two texts per value, up to six). Because
  all photo spots are still one document, the preview and the publish
  dialog name the other sections whose photo changes go live with it.
- **Backend:** `backend/services/websiteVideos.js` (cleaning with
  `ffmpeg`, private bucket `website-videos`, delivery in parts) and the
  routes `POST /api/admin/website/videos`,
  `GET /api/admin/website/videos/:id` (+ `/poster`), and the public
  `GET /api/website/videos/:id` (+ `/poster`), which serve a video only
  while the published Photos document names it.
- **Rules:** four optional fields in `shared/websiteContentSpec.js`
  (`about.core_values_label`, `core_values_title`, `core_values`;
  `photos.home_video`). Stored content without them stays valid.
- **Database update W3 (proposed at that time; approved and applied
  that evening, see "Shared stage for W3" below):**
  `backend/sql/w3_website_later_fields.sql` (804 lines, SHA-256
  `03343fb3…a531432`) and its rollback (672 lines, `94a080f1…7d0d104`),
  generated by `tools/website-sql/build-w3.mjs`. It widens the rule
  about field names, replaces the validator and `website_save_draft`,
  and changes no stored row. Runner phases P14 and P15 in
  `tools/shared-db/apply.mjs`, with a new read-only snapshot
  (`sql/w3_snapshot.sql`).
- **W2 kept final:** the W2 generator now reads the frozen
  `tools/website-sql/w2-inputs.json`; both W2 files are still
  byte-identical (`build-w2.mjs --check`), and the W2 rehearsal tools
  compare with the frozen seed.

### Tests performed (this PC only; throwaway containers with fake data)

- Backend unit tests 397/397 (21 new: the video service incl. a real
  `ffmpeg` run on a 3-second test clip, the upload and delivery routes).
- Frontend, shared and tool tests 243/243; lint; build;
  `git diff --check`.
- Browser checks against the fake API: 319/319
  (15 + 141 + 21 + 66 + 76), with the Website suite rewritten for the section tabs,
  the video and the core values, and a fourth fake API that behaves
  like a database without W3.
- On the owner's development site (headless browser, 16:32 PHT): 6/6
  (hero card without "Silent video"; four values with two buttons each;
  desktop and phone width; no sideways scrolling; no console errors).
- **Rehearsals, about 16:55–17:10 PHT** (container `bw-rehearsal-db`,
  the pinned PostgreSQL image, no published port; removed afterwards
  with its network): W2 63/63, W2 stack check 33/33, Projects 59/59,
  project website side 70/70 (all unchanged tools, now on the frozen W2
  inputs); **runner `--rehearsal --auto-go --from=P14 --backup`: P0,
  P14, P15 as expected** (start state equals `afterProjectWebsite`
  `e5bd1f88…413013`; dry run 0 errors, `ROLLBACK`, exports identical;
  `COMMIT`; seen from outside as expected; functional checks level 5 as
  expected, nothing kept; 11 schema lines replaced by 19; structure
  after `b1269d0b…68a69895`); a second run is refused by the readiness
  check; the W3 rollback put the container back to exactly
  `e5bd1f88…`; **`rehearse-w3.mjs` 65/65** (dry run; apply; second run
  refused; rollback dry run and rollback, schema byte-identical to
  before; apply again; saves without and with the new fields, preview,
  publish, restore, discard, permissions, 18 refusals; the database
  rules equal the JavaScript rules on generated cases; everything the
  W2 rules accepted is still accepted; the rollback refuses once a new
  field is stored and changes nothing); **`stack-check-w3.mjs` 26/26**
  (real content store and public routes through PostgREST; a real video
  cleaned by `ffmpeg`, not served before it is published, served whole
  and in byte ranges after, its still picture too, gone when taken out).
- One rehearsal run showed 9 failures that were the rehearsal's own
  mistake (it sent the About introduction as one text; it is a list of
  paragraphs). Corrected in the rehearsal, container rebuilt, 65/65.

### Not done, not verified

- *(State at 17:20 PHT; W3 was applied at 18:35 PHT, see "Shared stage
  for W3" below.)* W3 was not on the shared database, so the owner's
  backend (which runs this working tree against the shared database)
  refused a changed core value or an uploaded video; the page showed a
  plain hint. Public pages were unaffected.
- No video was uploaded to the real Storage; the bucket
  `website-videos` does not exist there yet.
- Not checked: the signed-in page through the real backend; a real
  phone; Safari and Firefox; a production host (`ffmpeg` must be
  installed there for video uploads).
- *(State at 17:20 PHT.)* Nothing was committed. The clip built into
  the code (`src/assets/video/`) showed staff recognisably; it was
  removed that evening, before the commit, once the uploaded video was
  published (see below).

### Limits to know

- One Photos document for all sections: a publish from one tab's photos
  part also publishes the other sections' photo changes (shown before
  publishing); the photo history is shared.
- One video at a time is processed (a second upload meanwhile is
  refused); a 14-second clip took about 7 seconds on this PC.
- Replaced or removed video files stay in the private bucket (never
  deleted), like photos. Uploads are re-encoded, not malware-scanned.
- A video that was taken out can stay in a visitor's browser for up to
  a day (it never changes under its address); the page itself stops
  naming it within about a minute.
- The W3 rollback is possible only until the first save of a new field.

### Shared stage for W3, 2026-12-15, 18:33–18:36 PHT: PASS

The owner approved the W3 update for the shared database ("approve",
about 17:21 PHT, after the complete SQL and its explanation). Run:
`node tools/shared-db/apply.mjs --from=P14` in a console window Claude
Code opened and only the owner typed into (connection text, backup
answer; Claude Code never read that window). Docker Desktop was
started for the run and stopped after it.

- **First start, 17:23 PHT: stopped in P0, nothing read, nothing
  changed.** The first read-only step got no answer from the Session
  pooler (three addresses, each timed out). Checked without signing
  in: the address accepted connections but stayed silent, from this PC
  and from Docker alike, on both pooler ports (3 answers in about 50
  tries between 17:25 and 17:38 PHT); the owner's backend reached the
  project normally through the API; Supabase's status page showed no
  incident. Cause not established (the line or Supabase's side). At
  18:33 PHT the address answered 6 of 6 tries.
- **Second start, 18:33:33–18:35:59 PHT: every phase as expected.**
  - **P0:** same database as after the project website stage
    (structure export `ea73a756…1fed07f2`, roles export
    `2616c78e…dc31c558`); Migration A, the fix, W1 as before; no
    waiting locks; backup copy saved (21 tables, 393,528 bytes).
  - **P14:** readiness without a problem (the rule lists none of the
    four new names; the two functions have their W2 text; no stored
    version uses a new field; the published About and Photos pass the
    rules); dry run 0 errors, ended in `ROLLBACK` (2.0 s); exports and
    the snapshot afterwards identical to before.
  - **P15:** `COMMIT` (2.1 s, 0 errors). Seen from outside: the rule
    lists the four new names; exactly the two functions have new text
    (the generated W3 text), with owner, grants and settings as
    before; the other 55 functions, the 21 tables, the 29 role
    memberships, the rights on both schemas and every row of the five
    website tables (9 documents, 21 versions, 36 requests, 12
    previews, 78 events) are unchanged; the nine published documents
    are unchanged; the new rules accept a core-values list and a Home
    video and still refuse a wrong core value and an unknown field.
    Functional checks, rolled back: an inquiry and its duplicate,
    a staff update, BW001 on demoting and on deactivating the last
    administrator, the nine published documents. Every row count as
    before. The structure export changed in 11 lines replaced by 19,
    as rehearsed; the roles export is unchanged.
- Shared structure export after W3:
  `c0643c05a91ad7a0119656caf8a3eda4acb075ac98ee8893f4ed289ae20c6e34`
  (differs from the rehearsed local `b1269d0b…68a69895` in the same two
  known lines about how two older CHECK constraints are printed).
- **Through the owner's running backend right after (18:36 PHT):**
  `GET /api/website/content` 200 with nine documents (none has a new
  field stored, so visitors see no change); the Portfolio list 200; an
  unknown video ID 404; the admin website route 401 without a login;
  the development site 200.
- Both W3 files are final now (applied exactly as pinned). Results
  folders `tools/shared-db/.out/2026-12-15T09-23-03-472Z-shared`
  (the stopped start) and `…T10-33-33-122Z-shared` (git-ignored; the
  second holds a backup copy of real data: never read, share, commit
  or delete it).
- **Not done:** no core value saved, no video uploaded (the bucket
  `website-videos` still does not exist on the real Storage), nothing
  published with a new field; the signed-in page was not used.

### Home video and core values published through the page, 2026-12-15, 18:41–18:47 PHT: PASS

The owner asked for it ("yes plase" to: upload the kickoff video
through Website Management, publish it together with the C.A.R.E.
core values, then remove the built-in clip and commit and push without
the clip file). Done by Claude Code in a separate Edge window with its
own empty profile; the owner signed in there themselves; signed out
with "Log out" and the window closed at 18:47 PHT. Before the first
change no document had unpublished changes (About, Reviews and Photos
had been published by the owner that afternoon).

- **Video (Home → "Photos & video"):** the 14-second loop (4.1 MB) was
  accepted and cleaned by the real backend in 10 seconds (1600×900,
  13.9 s, no sound, 3,830,921 bytes; still picture 76 KB); this created
  the private bucket `website-videos` on the real Storage. Saving was
  blocked until the video had a description; draft saved (Photos
  revision 4); the public content named no video and the draft video
  answered 404 without a login. Preview: the real Home section with
  the video, the caption "Kickoff day highlights", no "Silent video"
  text. **Published at 18:42:54 PHT** with the page's own button and
  dialog. Afterwards: public content names the video; the video
  answers 200 `video/mp4` (and 206 for a part), its still picture 200;
  an unknown ID 404; every other document and every photo spot
  unchanged. 23 checks, all passed, no failed request, no console
  error.
- **Defect found and fixed (18:44 PHT):** on the public page the
  uploaded video stayed paused on its first frame. The page first
  started the clip built into the code, then the published content
  arrived and the same video element got the uploaded file, which
  nothing started. `src/components/useHeroVideo.js` now starts the
  video again when its file changes. Checked with the tab in front:
  the picture moves (4.2 s → 6.2 s), desktop and phone width. The
  browser checks got one check for it (142 in the Website suite).
- **Core values (About):** the page showed the four values with the
  owner's two texts each. One value was changed and saved (the first
  save of a new field on the live system), then set back and saved, so
  the stored list equals the owner's text value by value (About
  revision 3; two "Core values" entries in the history). Preview:
  C.A.R.E. with the team text first. **Published at 18:45:04 PHT.**
  Afterwards: public content holds exactly the four values; every
  other About text and every other document unchanged; no document
  has unpublished changes. The label and title of the block are still
  the built-in ones (never changed, so not stored). 14 checks, all
  passed (one first failed on my own comparison, which depended on
  the order of the fields; compared value by value it passes).
- **Clip removed from the code:** `src/data/siteHeroVideo.js` is
  `null`, `src/assets/video/` is gone; the two files were moved to the
  owner's Downloads folder ("Braunwork hero video loop (kickoff
  day)"). Checked afterwards: the public page plays the uploaded video
  by itself at desktop and phone width; the admin spot shows "Your
  video" with "Replace video" and "Remove video".
- **Tests on the final code:** backend 397/397; frontend, shared and
  tools 243/243; lint clean; build and browser checks 320/320
  (15 + 142 + 21 + 66 + 76); `git diff --check` clean.
- **Not verified:** replacing or removing the published video;
  restore and discard with the new fields; a non-admin staff member;
  the bucket `website-videos` in the dashboard (the backend creates it
  private; not looked at); a real phone, Safari, Firefox.
- **Content still to confirm (owner knows):** the clip comes from a
  file marked "For Checking" and shows staff and workers
  recognisably; "public" is this PC's development site, nothing is
  deployed.

## Website Management reorganised for easier finding (audit Step 1) — 2026-12-15 (about 19:30–20:45 PHT)

The owner asked for an audit of Website Management ("it feels
overwhelming") and of why Projects and Website Management are separate,
then approved "Step 1": a reorganisation of the admin page only. **No
backend, database, SQL, stored content or permission changed; nothing
was published or unpublished.** Every field keeps its name, rules and
place in the stored content.

### What was built

- **Overview first.** `/admin/website` now opens on an Overview tab:
  every section in the order visitors see it (Projects in its place),
  one line on where it sits, its parts as buttons, the "Unpublished
  draft" / "Unpublished photo changes" tags, and one plain line on what
  is fixed in the website's code and cannot be edited here (menu,
  Projects texts, Contact heading and form, Footer tagline and links,
  small link words). The homepage hero heading is two clicks away:
  Overview → "Hero — top of the page" → field "Big heading".
- **Each section in named parts, one open at a time**, in page order
  (Home: Hero — top of the page / Large photos behind the hero / Three
  cards under the hero; About: Heading, introduction and story / Two
  photos and the badge / Vision and Mission / Core values (C.A.R.E.) /
  Team; and so on). Each part says where it sits; a closed part shows
  "Changed" or "Needs correcting"; the error line names the parts.
  The parts are defined in `src/admin/websiteSections.js` (names and
  notes only), checked by `src/admin/websiteSections.test.js` (every
  field and photo spot in exactly one part; every outline target exists
  in the public pages).
- **Photos beside their text.** Service tiles, Home cards, the large
  photos and the swatches show their own photo per entry; other parts
  show their photos small (About photos, Vision card, team photo, the
  video). "Change photo" opens the section's photos part at that photo.
  The photos part is grouped by the same parts. Photos are still one
  document underneath and still publish together (the page says so).
- **"How it looks" beside the form:** the real public section, drawn
  from what is typed (not saved, not public), with the open part
  outlined. It works for staff too, who cannot open the publish
  preview. The publish preview is unchanged and still required.
- **Clearer field names and notes:** e.g. "Big heading" (was
  "Headline"), "Section heading", "Small numbered label"; "Vertical
  side text" says it shows only on wide screens; the large photos part
  says visitors do not see them while a background video is set;
  location, year and service names say where else they are typed; the
  About motto says the Footer's identical tagline is fixed in code.
  Old version-history entries now read with the new names.
- **Projects tab** in Website Management: explains the two sides of a
  project and leads to Project Management. On the project page the
  tabs are now "Project · internal" and "Website · public", with one
  line explaining them. The shared project record and its privacy
  split are unchanged.

### Tests performed (this PC only, fake API)

- Frontend, shared and tools 249/249 (6 new); backend 397/397; lint
  clean; `git diff --check` clean.
- Browser checks 351/351 (15 + 173 + 21 + 66 + 76; the Website suite
  grew from 142 to 173: Overview, parts, live picture, "Change photo",
  Projects tab, video note, staff live picture, phone width). One run
  stopped early on a check that looked at photos before they had
  loaded; that check now waits for them, and three later runs passed
  completely. Screenshots of the Overview, Home parts with the live
  picture and the phone view were looked at.

### Not done, not verified

- Not looked at on the live system (the owner's running site picks the
  change up by itself; nothing there was opened by me).
- Step 2 (a website column in the project list and a project list in
  the Projects tab) needs a small backend read; Step 3 (making the
  fixed texts editable) needs a new migration. Neither was started.
- On a phone the live picture is small; it draws the public section at
  desktop width.

## Website Management made visual first — 2026-12-15 (about 20:50–22:10 PHT); committed as `f1b5d91`

The owner approved the visual-first proposal ("Overview → Section → One
item") on top of Step 1, which was first committed locally as
`88135e9` as a restore point (not pushed). This work was committed
afterwards as `f1b5d91` on `arvin` (not pushed). **No backend, database, SQL, stored content, permission,
publishing rule or public page changed; nothing was published or
unpublished.**

### What was built

- **Overview:** one card per section, each a small picture of the real
  public section as it is on the website, with "Published" or "Draft
  changes", its photo count and how many still show a sample or
  nothing ("26 photos to replace" across the site today). The Projects
  card shows the published projects and leads to Project Management.
  One line names what is fixed in the code.
- **A section:** its parts as cards in page order: text parts drawn
  like the website (heading, accent, buttons, short lines), lists as
  picture cards (cards, tiles, large photos, swatches, reviews, core
  values), photo spots and the video as pictures tagged "Your photo",
  "Sample" or "Empty". Pointing at a card outlines its place in the live
  picture beside it. Changed and wrong values are marked on the cards.
- **One item:** a text part, one entry with its own photo, or one photo
  spot, with Previous / Next through a list, character and line
  counters, short notes only where a value is typed in two places or
  must follow a format, and the live picture zoomed to that place. A
  photo is shown large with its real size; a video plays with its size
  and length. On a phone an Edit / Preview switch shows the form or
  the picture.
- **Saving, text and photos apart:** one "Save draft" saves the
  section's text first, then the photos, and reports each part
  ("Contact text saved", "Photos not saved. …"). A part that fails keeps
  its edits, so the next Save sends only that part; the saved part is
  never sent twice. A part with an unknown result or a conflict must be
  reloaded before it can be saved again ("Reload text" / "Reload
  photos"); nothing is resent by itself.
- **Preview & publish (administrators):** one row per saved draft. The
  Photos row is marked "All sections" and says "The photos of every
  section go live together: …"; its preview shows every section whose
  photos change, its only button is "Publish all photos", and the
  question names the sections that go live. Staff see "An administrator
  publishes."
- **History** per part (the section's text, or "Photos · all
  sections"), with View, Restore as draft (administrators) and Discard
  draft; discarding the photos says every section goes back.
- Files: `src/admin/WebsiteManagement.jsx` (rewritten),
  `src/admin/WebsiteVisual.jsx` (live picture, photo and video editors,
  one field), `src/admin/websiteMedia.js` (photo and video loading,
  moved out of the page), `src/admin/websiteSections.js` (short part
  names, where each entry and photo sits on the public page),
  `src/styles/admin.css` (`adm-wv-` classes; unused Step 1 rules
  removed). The photo focus choice is a dropdown again (it was a plain
  text box in the first draft of the item view; found by the checks).

### Tests performed (this PC only, fake API)

- Frontend, shared and tools 255/255 (`websiteSections.test.js` grew
  from 6 to 12 tests: every place the live picture and the Overview
  point at exists in the public pages); backend 397/397; lint clean;
  build passes; `git diff --check` clean.
- Browser checks 381/381 (15 + 203 + 21 + 66 + 76; the Website suite
  rewritten: 203 checks).
  New: a save where the text fails and the photos are saved (each
  reported, only the photos stored, the second save sends only the
  text), an unknown result that blocks saving until reload, the Photos
  row and question naming every section that goes live, and the
  Overview counts. The fake API gained `/__test/fail-next-save`,
  `/__test/draft-count` and `?key=` on `/__test/bump`.
- Screenshots looked at: Overview at 1440, 768 and 390 px wide; Home at
  1440 and 768; one item at 1440 and 390 (with the Edit / Preview
  switch); the publish screen with the photos of two sections.

### Not done, not verified

- Not looked at on the live system. Committed as `f1b5d91`, not pushed.
- The live picture follows the window's width: on a tablet or phone it
  shows that width's layout of the public site, small. A separate
  "phone preview" was left out because the public styles react to the
  window, not to the frame.
- Restore, discard and a non-admin staff member are still unused on the
  live system (as before).

## Customers (Migration 1) — status (2026-12-16); database stage applied on the shared database; SWITCHED ON (18:03 PHT); real-use test on the live system PASSED

Customer Management (roadmap Phase 6) is built and tested; the code is
committed on `arvin` (not pushed). Its database stage, Migration 1,
was applied on the shared database on 2026-12-16 at the owner's
approval. **Since 2026-12-16 (about 18:03 PHT) Customers is switched
on:** the owner approved it ("approve, switch Customers on and run the
test"), and Claude Code added `CUSTOMERS_ENABLED=true` to the owner's
`backend/.env` in the no-display way. The real-use test passed the same
evening (see "Switched on and real-use test" below).

### What was built

- **SQL:** `backend/sql/c1_customers.sql` (SHA-256
  `c969c57b28b56d33066e6e02f9b3dc3cde50c62a470e9242108f66b8c67cc2d4`,
  final `COMMIT` on line 745) and `c1_customers_rollback.sql`
  (`22e8e0a58f65926a28c7e200bd7d4464c4c7f6728eb8b24fa4b6667c88fb3d1c`).
  It adds the tables `public.customers`, `public.customer_contacts`,
  `public.project_customer_links` and `public.customer_activity` (the
  history, written only by triggers), seven trigger functions in
  `braunwork_private` (exactly the two history writers are SECURITY
  DEFINER, with an empty search path and no EXECUTE right for anyone),
  two functions for `authenticated`
  (`customers_create`, `customers_create_project_from_inquiry`; not
  SECURITY DEFINER), seven triggers, 12 policies, and one optional
  column `public.inquiries.customer_id` (empty for every existing
  inquiry). RLS is enabled on all four tables and forced on three; the
  history table is enabled but not forced on purpose (its trigger
  writers must insert; every other role is bound by the policy and has
  no write right). Nothing for `anon`, `service_role` or
  `braunwork_function_owner`. The header of both files still reads
  "PROPOSED / NOT APPROVED"; the files are pinned, so that text stays
  (see `backend/sql/c1_customers_NOTES.md`; this section is the record
  of the approval and the application).
- **Backend:** `backend/routes/customers.js`,
  `backend/services/customerStore.js` (every call with the signed-in
  person's own token), the switch in `backend/server.js`.
- **Frontend:** `/admin/customers/:customerId?`
  (`CustomerManagement.jsx`, `CustomerDetails.jsx`, `CustomerForm.jsx`)
  and customer cards on an inquiry and a project
  (`InquiryCustomerCard.jsx`, `ProjectCustomerCard.jsx`); rules in
  `shared/customerSpec.js`.
- **Runner phases P16/P17** in `tools/shared-db/apply.mjs`
  (`--from=P16`). The runner sends the pinned file unchanged with two
  read-only blocks added in the same transaction: one after `BEGIN`
  reads the values that must not change, one before `COMMIT`
  (`tools/shared-db/sql/customers_gate.sql`) compares every table,
  column, constraint, RLS and forced RLS, policy, right, function,
  EXECUTE right and trigger with the designed values and raises an
  error on any difference, so `COMMIT` is never reached. The two sent
  scripts are pinned (dry
  `208c25aacc0fcd8955001d4e7a7fd1a3eae3068171bb7d91ada9a5700d6b0371`,
  apply `b428f084ff8f5d18b11824c72ac1d3643a2935dcd67835be3c77b14c5d5a8f21`).
  After the `COMMIT` the checks from outside run as a second layer; if
  one fails, P17 stops and writes `P17_RECOVERY.txt` (nothing is undone
  automatically). P16 runs the existing level-5 checks before its dry
  run, so a fault unrelated to Customers stops before any change.

### Tests performed before the stage (this PC only; throwaway containers with fake data)

- Backend 414/414; frontend, shared and tools 287/287; runner unit
  tests 36/36; browser checks 443/443 (15 + 203 + 21 + 66 + 76 + 62);
  lint, build and `git diff --check` clean. After the final review
  (about 17:30 PHT): 414/414; 289/289; runner 37/37; browser checks 451/451
  (15 + 203 + 21 + 66 + 76 + 70); lint, build, `git diff --check`
  clean; both C1 files still match their pins.
- Rehearsal `rehearse-c1` 87/87; stack check `stack-check-c1` 38/38;
  pre-commit check rehearsal `gate-check-c1` 38/38 (37 deliberate
  mismatches, each refused before `COMMIT` with nothing kept, plus a
  control and a final-state check).
- Runner rehearsals: P1→P17 on fresh containers (every stage equals the
  locally tested state); a second run refused; a mismatch stopped
  before `COMMIT` ("NOT committed"); a fault after the `COMMIT` stopped
  the run with the recovery report ("IS COMMITTED", nothing undone).

### Shared stage for Customers, 2026-12-16, 16:48:43–16:56:11 PHT: PASS

The owner approved the run ("approve, start P16/P17") and, after a
pause before P17, approved P17 separately, accepting that inquiries
and admin requests could wait about 4–5 seconds during the change.
Run: `node tools/shared-db/apply.mjs --from=P16` in a console window
Claude Code opened and only the owner typed into (Claude Code never
read that window).

- **P0 (16:48:43–16:49:09 PHT), read-only:** the same database as
  after W3 (structure export
  `c0643c05a91ad7a0119656caf8a3eda4acb075ac98ee8893f4ed289ae20c6e34`
  and roles export `2616c78e…dc31c558`, both identical to the exports
  after W3 on 2026-12-15); backup copy saved (21 tables, 397,290
  bytes).
- **P16 (to 16:50:07 PHT):** readiness without a problem; the existing
  checks at level 5 passed and were rolled back (the two "permission
  denied" refusals are the designed ones, as on 2026-12-15); dry run
  exit 0, the check inside the transaction passed ("C1 pre-commit
  check passed"), ended in `ROLLBACK` (6.5 s); every stored row and
  both exports identical afterwards.
- **Pause:** the dry run took 6.5 s on the shared database (0.8 s on
  the throwaway databases; each statement is a round trip over the
  pooler), so `inquiries` could be locked about 4–5 s during P17
  instead of the estimated second. Claude Code stopped before P17 and
  asked; the owner approved.
- **P17 (16:54:56–16:56:11 PHT):**
  - **Commit:** the script ran with 0 errors and ended in `COMMIT`
    (exit 0, 6.5 s); the check inside the transaction passed just
    before it. Recorded: `committed: yes`. No inquiry arrived during
    the change (3 inquiries before and after).
  - **Checks from outside, after the `COMMIT`:** the Customers
    structure as designed (4 tables with RLS, forced on 3; 12
    policies; the rights; 9 functions with their EXECUTE rights; 7
    triggers; the new inquiry column, optional and empty); the
    existing checks at level 5 (an inquiry and its duplicate, a staff
    update, BW001 on demoting and on deactivating the last
    administrator, the published website documents), rolled back; the
    Customers checks with the real administrator and staff member,
    rolled back: an administrator created a customer with two contacts,
    linked it to an inquiry and to a project, archived and restored it;
    a staff member without inquiry rights and a signed-in account that
    is not staff saw nothing and could not create; without a sign-in
    (`anon`) and with the service role the customer tables and
    functions were refused; the service role still reads only the
    public fields of the published project. The error messages in this step are the
    designed refusals (a duplicate contact, linking an archived
    customer, writes and reads without the right). Problems found:
    none.
  - **Existing data:** all 21 existing tables have the same row counts
    and the same content fingerprints before the change, after it and
    after the checks (inquiries, staff, projects and their photos, the
    published project, website documents and versions, Gmail tables,
    the confirmation job). Every Customers table has 0 rows afterwards.
  - **Structure:** the export only gained lines (952 added, 0 changed
    or removed); every added statement belongs to Customers, including
    the new `customer_id` column, index, foreign key and two triggers
    on `inquiries`. The roles export is unchanged.
  - **Recovery status:** none needed. The run ended "all phases done";
    no `P17_RECOVERY.txt` was written and nothing was undone.
- Shared structure export after Customers:
  `ceb51c2414264f31348bd58bc6301a3100a5be5f88342d47364b93874b94b6ab`
  (differs from the rehearsed local `3cc420b9…05b2d139`; expected to be
  the same two known lines as at every earlier stage, not compared
  line by line because no local export was kept).
- **Through the owner's running backend right after (about 16:57
  PHT):** `GET /api/admin/customers` 503 `CUSTOMERS_DISABLED`; the
  website content and the Portfolio list 200; the admin projects route
  401 without a login.
- Both C1 files are final now (applied exactly as pinned): never edit
  them; a later change needs a new, separately approved migration. A
  second run is refused by the readiness check. The rollback has never
  run there. Results folder
  `tools/shared-db/.out/2026-12-16T08-48-43-252Z-shared` (git-ignored;
  it holds a backup copy of real data: never read, share, commit or
  delete it).

### Final review before commit (2026-12-16, about 17:30 PHT; this PC only, no database)

An independent read of the Customers code (routes, store, SQL rights,
pages) found no high-severity problem: own token only, no rights for
`anon`, `service_role` or the function owner, project-only staff get
nothing, nothing is linked automatically, the inquiry's own details are
never changed, H2 kept. Fixed in the app (no SQL, no backend change):

- **No blind second create after an unknown result.** When "Create
  customer", "Create and link" or "Create project from inquiry" gets no
  readable answer (network, 5xx other than "switched off"), the form says
  the record may have been saved and keeps its button off; Cancel shows
  the current state (`isUnknownOutcome` in `src/admin/customers.js`).
- **Edit after a conflict:** on "Someone else changed this customer" the
  edit form closes and the stored details are shown again, so this
  form's older values are never sent over the other person's; Cancel
  reloads too.
- **Contact errors on the right row** (empty rows are not sent, so the
  numbering differed) and the server's contact errors are now shown.
- Tests: 1 unit test and 8 browser checks added (fake API with a "saved
  but answer lost" switch and a "changed by someone else" switch).

Remaining, documented, not fixed:

- Needs a new migration (owner's approval): a customer archived at the
  same moment as someone links it can end up archived and linked (the
  checks do not lock the row); "Create project from inquiry" links the
  inquiry's customer as stored at that moment, not necessarily the one
  on screen if someone changed it in between.
- App, small: search treats `*` like other text; lists stop at 200
  matches without saying so; a phone searched without its leading 0
  may not match; contact edits are last-writer-wins and do not change
  the customer's "updated" time; an archived customer's contacts can
  still be edited on its page.
- The same unknown-result gap exists in the older Projects form
  (`ProjectForm.jsx`, "New project"): not changed in this round.
- `npm audit`: DOMPurify below 3.5.0 has a high advisory for
  `SAFE_FOR_TEMPLATES`, which this project does not use; an upgrade is
  recommended as its own small change. Backend: 0 advisories.
- The Gmail "Check inbox" list shows the whole connected inbox (any
  sender); it conflicts with the owner's email principle of 2026-12-16
  and should not be used on the live system. Whether a mailbox is
  connected to the backend that serves the live system was not checked
  in this review; do not connect one there.

Activation steps and the real-use test plan (with clearly labelled test
records, no cleanup without approval): `docs/customers-activation-and-testing.md`.

### Switched on and real-use test, 2026-12-16, 18:03–18:10 PHT: PASS

Plan: `docs/customers-activation-and-testing.md`. Done by Claude Code
in a separate Edge window the owner signed in to (Claude Code never saw
the password or the session); every request went through the page's
own sign-in.

- **Switch (about 18:03 PHT):** `CUSTOMERS_ENABLED=true` added to the
  owner's `backend/.env` by a small program that appended that one
  line, read the file back and showed none of it (the other 16
  settings unchanged); the backend's watch mode restarted. Right after:
  `GET /api/admin/customers/access` answers 401 without a login (no
  longer 503); the public website content and the Portfolio list are
  byte-for-byte the same as before.
- **Before:** projects 2 (Planning 1, Completed 1), inquiries 3 (New 2,
  In progress 1), customers 0.
- **Steps 1–4:** the menu shows Customer Management; the list opens
  (Active 0 / Archived 0 / All 0). One clearly labelled test customer
  was created, "TEST Customer – activation check 2026-12-16" (company
  "Test record – not a customer", notes say it is not a real customer;
  email `activation-test@example.com`, phone `+1 202 555 0100`, both
  fake). Found by name and by email; a phone added; a contact label and
  the company edited. The same email again was refused (409, "This
  customer already has this contact."; the fake API used in the browser
  checks says "that contact", a wording difference only).
- **Steps 5–7, on the inquiry "testing" (chosen by the owner):** the
  customer card showed and nothing was linked automatically; linked to
  the test customer with no contact box ticked, then unlinked. The
  inquiry's own name, email, phone, subject, category, status, message,
  assignment and follow-up were identical before, during and after.
- **Step 8, on "Test project (rename me)" (chosen by the owner):**
  linked to the test customer through the project's Customer card, then
  the link removed. The project's own details were identical before,
  during and after.
- **History:** the test customer's history shows the four actions
  (inquiry linked, inquiry unlinked, project linked, project unlinked),
  each with the administrator's name.
- **Steps 9–10:** archived; the page then says it cannot be linked;
  the search on the inquiry card and on the project card did not offer
  it ("No active customer matches."); two direct requests to the
  backend that went around the page were refused (409
  `CUSTOMER_ARCHIVED`, nothing linked); unarchived and archived again.
  **Final state: the test customer is archived**, with no inquiry or
  project linked (list: Active 0, Archived 1, All 1).
- **After:** the public website content and the Portfolio list
  unchanged (same fingerprints as before the switch); projects and
  inquiries summaries identical to before. No failed request or
  browser console error except the expected refusals (the duplicate
  email and the two archived-link attempts) and one 400 from a wrong
  filter value in Claude Code's own read, not a page request.
- Signed out with the page's "Log out", the test window closed, its
  temporary browser profile deleted.
- **Left on the live system (permanent; the app cannot delete
  customers):** the archived test customer, its two fake contacts and
  its four history rows. Nothing else changed.

### Not done, not verified

- No real customer exists yet.
- Not used live: "Create customer from inquiry" and "Create project
  from inquiry" (they create permanent records; left out of the test on
  purpose).
- No staff member with inquiry rights exists on the shared database,
  so that path was not checked with a real person there.
- The Customers code and the runner phases are committed on `arvin`, not pushed.

## Dashboard (roadmap Phase 9) — 2026-12-16; built and tested on this PC; look-only check on the live system PASSED (18:29 PHT); committed on `arvin` (not pushed)

The owner approved the plan ("approve, start the Dashboard"). No
database change, no new setting or switch.

- **What it shows** (`/admin`, `src/admin/AdminDashboard.jsx`, page
  logic in `src/admin/dashboard.js`):
  - Follow-ups in three groups: overdue, due today, next 7 days (open
    inquiries only: New, In progress, Waiting). Each group shows its
    count and its first 5 items, oldest first, each linking to the
    inquiry, with "and N more" pointing to Inquiry Management.
  - The inquiry counts by status (as before).
  - Active projects (Planning + Ongoing + On hold), completed projects
    (Cancelled counts as neither), and active customers with the
    archived number beside it; each links to its page.
  - The 5 newest inquiries and the 5 most recently updated projects.
  - A Refresh button. The old "Planned modules" box and workspace card
    are removed.
- **Who sees what:** follow-ups, inquiries and customers only for
  administrators and staff with inquiry-management access (the existing
  backend rules decide; the page does not even ask otherwise). Everyone
  active sees the projects. Staff without inquiry rights see a short
  note instead. A switched-off feature (Projects, Customers) is simply
  not shown. Each part loads on its own: one that fails shows its own
  message and "Try again"; the others stay.
- **New backend route:** `GET /api/admin/inquiries/follow-ups?day_start=&day_end=`
  (inquiry managers only, the person's own token, read only). The page
  sends its own local day; the backend checks it strictly (exactly
  those two values, times with a zone, 22–26 hours long, near the
  server's time) and answers the three groups with exact counts and at
  most 5 items each (name, subject, status, follow-up time and note).
- **Tests (2026-12-16):** backend 419/419 (5 new for the route);
  frontend, shared and tools 297/297 (8 new for the page logic); lint
  and build passed; `git diff --check` clean; browser checks 488/488
  (15 + 203 + 21 + 66 + 76 + 70 + **37 new Dashboard checks**: counts,
  grouping, "and 2 more", links, a failing part with "Try again",
  staff with and without inquiry rights, Projects and Customers
  switched off, phone width; screenshots looked at). The fake API
  gained a follow-ups route and two test helpers.
- **Lint fix on the way:** Edge had put JavaScript files into the
  git-ignored browser-check profile folders, and `npm run lint`
  failed on them (6746 errors, none in project code).
  `eslint.config.js` now ignores `tools/browser-checks/.edge-profile-*/`.
- **Look-only check on the live system (2026-12-16, 18:29 PHT): PASS,
  14/14.** In a separate Edge window the owner signed in to; Claude
  Code only read the page and pressed Refresh, then signed out, closed
  the window and deleted its profile. Every Dashboard request answered
  200, including the new follow-ups route through the owner's running
  backend; no page errors; the numbers equal the server's own counts
  (inquiries 3: New 2, In progress 1; projects 2: active 1 (Planning),
  completed 1; customers: 0 active, 1 archived; no follow-ups set);
  3 recent inquiries and 2 recent projects; no sideways scrolling at the
  window's width or at phone width. Nothing was created or changed.
- **Not verified live:** follow-ups with real items (none are set on
  the live system); a staff member without inquiry rights signed in
  there (none exists to try).

## Settings: Team, Activity, System (roadmap Step 6) — 2026-12-16; built and tested on this PC; the A1 SQL applied on the shared database (21:42 PHT); reading switched on (21:59 PHT); committed on `arvin` (not pushed)

The owner approved the design and the local work (Option B for customer
names, 2026-12-16), then confirmed that internal project names are kept
out of the history too (IDs only, the current name shown) and approved
the local commit on `arvin` (not pushed). **Not approved:** applying A1 or its rollback on the
shared database, Supabase settings, server or production settings,
`ACTIVITY_ENABLED=true` on the live server, deployment, pushing.
Decisions: `PROJECT_DECISIONS.md`, "Settings, Activity history (A1)".

- **Page** `/admin/settings/:tab?` (administrators only): **Team** is
  the former Staff Management, moved in unchanged (`/admin/staff` opens
  it; the sidebar shows Settings instead of Staff Management);
  **Activity** lists who did what, newest first, 50 at a time with
  "Load more" and a search; **System** shows, read only, the last staff
  invitation attempt since the backend started (or "No attempt yet"),
  the Gmail mailbox and the inquiry confirmations as a separate
  "Customer email" section, whether the video tools can be started, and
  the switches. Nothing there says "Working" or "Connected".
- **Backend:** `backend/routes/settings.js` (`/api/admin/settings/activity`
  with the admin's own token, `/system` from memory),
  `backend/services/systemStatus.js`; staff writes now go through
  `createSupabaseAdminClient({ actorId: req.user.id })`, which names the
  signed-in administrator in the header `x-braunwork-actor`; the
  switch `ACTIVITY_ENABLED` (exactly `"true"`) only decides whether
  the history can be read.
- **SQL (throwaway containers only):** `backend/sql/a1_activity_log.sql`
  (Option B; SHA-256 `4eac60d6…0352012e3`, 682 lines) and its rollback
  (`3a0c8ac2…2dbf9035`, 73 lines, unchanged by Option B). Customers
  and internal project names are stored as IDs only; the list shows the
  current names; three CHECK rules refuse names.
- **The owner's running backend picked up the new code** (it runs in
  watch mode): checked read only at about 20:00 PHT, the public content
  route answers 200 and the new Settings routes 401 without a login. It
  now sends the actor header on staff changes; the shared database
  ignores it while A1 is not installed. Reading the history there would
  answer `ACTIVITY_DISABLED` (the switch is not set).
- **Tests (2026-12-16, this PC only):** backend 442/442 (23 new:
  actor from the verified session only, fake administrator IDs in the
  body, query string and browser headers ignored or refused, the
  invitation status, the Settings routes and the switch); frontend,
  shared and tools 314/314 (17 new); `npm run lint` and the build
  passed; `git diff --check` clean; browser checks 517/517 (15 + 203
  + 21 + 66 + 76 + 70 + 37 + **29 new Settings checks**; screenshots
  looked at). Rehearsal chain on a fresh throwaway container:
  W2 63/63, P1 59/59, P2 70/70, W3 65/65, C1 87/87, **A1 84/84**
  (Option B: no customer, company or internal project name stored; the
  list and search use the current name; the database refuses names), and
  the **API stack check 19/19** (real PostgREST; its last 5 checks run
  the backend's real staff route: a browser naming another real
  administrator is ignored). Containers removed afterwards.
- **Not verified:** the history read through the real backend and the
  Activity tab on the live system (done 2026-12-16 after the switch, see
  "Reading switched on" below); that Supabase's hosted API gateway passes the actor header on to the
  database (proven only through a bare PostgREST v16.6; if it does not,
  staff changes would be recorded as "Server (unidentified)") *(both
  seen working on the live system on 2026-12-17, see "Staff invitations
  work again")*; a real staff invitation result in the System tab
  *(seen 2026-12-17, same entry)*; the Settings page signed
  in on the live system.
- **Runner phases P18/P19 written and rehearsed (2026-12-16, about
  20:25–20:40 PHT; throwaway containers only, the shared database not
  touched):** `tools/shared-db/apply.mjs` now applies A1 like
  Customers: readiness (every earlier stage there, Customers exactly,
  nothing of A1, what A1's own preflight needs), the existing checks
  (rolled back), a dry run with a check inside the transaction
  (`sql/activity_gate.sql`, `sql/activity_snapshot.sql`), then
  COMMIT, a look from outside, the existing checks and the new A1
  checks (`sql/verify_activity.sql`, rolled back); on any failure a
  recovery report that undoes nothing. Results:
  - the check inside the transaction (`tools/activity-sql/gate-check-a1.mjs`):
    36 of 36 as expected (35 different mismatches each refused before
    the COMMIT with exactly the expected keys named, plus the
    unchanged script passing; exports identical afterwards);
  - runner from P18 on a container in use (prior website use, one
    archived fake customer): first run found one fault in the new
    checks file itself (it looked for names in the staff records too,
    which keep staff names on purpose); fixed, A1 undone in that
    container with its rollback (structure back exactly to the
    Customers state), second run: **every phase as expected**; dry run
    0.8 s, change 0.7 s; 0 records right after the COMMIT; every
    existing table's rows unchanged; the structure export only gained
    lines (602);
  - a third start was refused by the readiness check (A1 already there);
  - a fresh container from the bare baseline through all 19 phases:
    every stage equal to its tested state, A1 included
    (`6cd2dc2c…2b98da20`, the same as the run from P18);
  - found afterwards by review: `staff_profiles.full_name` may be
    empty, and the A1 checks renamed (and put back) the oldest active
    administrator; with an empty name they would have failed AFTER the
    COMMIT. Now the checks use an active administrator with a name, and
    the readiness check (before any change) stops if there is none. A
    third fresh container with an OLDER active administrator without a
    name, an archived fake customer with two contacts and two fake
    projects: all 19 phases equal to the tested states; A1 undone there
    with its rollback (structure back to the Customers state exactly);
    the check inside the transaction again 36 of 36; the runner from
    P18 again every phase as expected (dry run 0.9 s, change 0.9 s);
  - on the live system the change needs short locks on six busy tables
    (5-second limit): at a busy moment the dry run or the change fails
    and nothing is kept; start it at a quiet time;
  - unit tests `node --test tools/shared-db/` 44/44; frontend, shared
    and tools 321/321; `npm run lint` and `git diff --check` clean.
  Containers removed afterwards. Not rehearsed: a database with no
  staff member (the checks then expect one refusal fewer; unit-tested
  only).
- **Shared stage for A1, 2026-12-16, 20:55–21:43 PHT: PASS.** The
  owner approved the stage ("I approve installing Activity History (A1)
  on the shared database using P18/P19") and, after reading the P18
  results, P19 separately ("I approve P19, go ahead"). Run:
  `node tools/shared-db/apply.mjs --from=P18` in console windows
  Claude Code opened and only the owner typed into (connection text,
  password, backup answer; Claude Code never read them).
  - **Three starts stopped before any change** because this PC's
    internet name lookups failed on and off (the router's and, less
    often, the public resolvers'): attempt 1 (20:55) the backup copy;
    attempt 2 (21:17) the structure export; attempt 3 (21:20) P18's
    first readiness read. Each stopped by itself; nothing was changed.
    Runner changes on the way (unit tests 45/45, lint clean): P0 stops
    if the "before" snapshot cannot be read; the export and backup
    tools' messages are kept in the results folder; on a real run the
    pooler address is looked up once at the start (public resolvers
    and the PC's own, retried) and handed to every container
    (`--add-host`), so a lost lookup cannot stop a later step.
  - **Attempt 4.** P0 (21:25): same database as after Customers
    (structure `ceb51c24…4b94b6ab`, roles `2616c78e…dc31c558`), quiet
    (no waiting locks, no long transactions, last sign-in activity
    18:38 PHT), backup copy saved (25 tables, 443,283 bytes).
    P18 (21:26): readiness without a problem; the level-5 checks as
    expected and rolled back (the two "permission denied" are the
    designed refusals); dry run: the check inside the transaction
    passed, `ROLLBACK`, 4.7 s; exports, all 25 tables' rows and
    contents identical afterwards. P19 (21:41–21:43): the check inside
    the transaction passed, `COMMIT` (exit 0, 4.7 s; `committed: yes`);
    judged from outside without a problem; all 25 existing tables
    identical in rows and content; the level-5 checks and the A1
    checks passed and were rolled back (exactly the 10 expected
    refusals); 0 activity records afterwards; the structure export
    only gained lines (602 added, 0 removed); roles unchanged; **no
    recovery report, nothing undone**.
  - Shared structure after A1:
    `67304a56c8463f19cf916a8db64986b24d7ef71788c8793e9d0cb64571ffb962`;
    compared line by line with the rehearsed `6cd2dc2c…2b98da20`: only
    the two known lines about how two older CHECK constraints are
    printed differ.
  - Through the owner's running backend right after (21:44 PHT): the
    public content and Portfolio routes 200 (one published project;
    the very first request failed on the connection, the next ones
    passed), the Settings activity route and the customers route 401
    without a login.
  - From that moment the database records every covered staff,
    project-access, project, Portfolio, customer and contact change.
    Reading it stays off: `ACTIVITY_ENABLED` is not set (the owner's
    separate decision). Both A1 files are final now (never edit them);
    the rollback has never run there. A second run is refused by the
    readiness check. Results folder
    `tools/shared-db/.out/2026-12-16T13-25-13-224Z-shared` (git-ignored;
    it holds a backup copy of real data: never read, share, commit or
    delete it).
- **Reading switched on, 2026-12-16, 21:59 PHT.** Approved by the
  owner after a review (code, rights, page; backend 442/442, frontend
  and shared 262/262, browser checks 517/517) and on condition that the
  browser checks passed with one small page fix first: "Load more" now
  keeps each entry once when the list moved down while it was open
  (`appendActivityPage` in `src/admin/activityText.js`, one unit test;
  not committed yet). `ACTIVITY_ENABLED=true` appended to the owner's
  `backend/.env` by a no-display program (17 settings before, 18 after,
  every earlier byte unchanged); the backend's watch mode was restarted
  by touching `server.js` (content unchanged). No SQL, no other setting.
  - *Without a login, before and after:* the public content, the
    Portfolio list and the published project page answer 200 with
    byte-identical bodies; the Settings, Customers and Projects routes
    answer 401 without a login and with a made-up token.
  - *Signed in (separate Edge window the owner signed in to; reads
    only):* Settings → Activity loads (200) with 15 entries, newest
    first, no "Load more" (fewer than 50): 14 website publishes and 1
    inquiry status change, all from before A1 (W1's and the inquiries'
    own records); 0 A1 records yet; no "(record not found)", no
    "Server (unidentified)"; every "Open" link points to an admin page; a
    search without a match says so, a search finds entries, "Clear"
    restores the list; System shows "Activity history (reading) =
    Switched on"; every request 200, no page errors; 15/15 checks. The
    final "Log out" click did not reach the login page within 2.5 s
    (not confirmed); the window was closed and its temporary profile
    deleted.
  - *Seen on the way (not changed):* the System tab says a Gmail mailbox
    is linked to the owner's backend and inquiry confirmations are
    switched on there (checked the same night; next entry).
  - *Still not verified live:* the administrator's name on a staff
    change (the `x-braunwork-actor` header through Supabase's hosted
    gateway; no staff change was made) *(seen working on 2026-12-17,
    see "Staff invitations work again" below)*; a staff member being
    refused (no staff login was used; covered by the checks of the
    stage and the automated tests).
- **Queued confirmation email checked, 2026-12-16, 22:07 PHT: already
  sent on 2026-11-28, nothing pending.** Asked for by the owner after
  the note above; read-only (no send, resend, change or delete; no
  Gmail, SMTP or environment setting touched; no SQL).
  - *How:* a separate Edge window the owner signed in to; for 5 seconds
    the page's own client made GET requests only (the inquiry list, each
    inquiry's details with its "Customer confirmation email" status from
    `get_inquiry_confirmation_status`, the Gmail link status, Settings →
    System); 0 other requests. Names, addresses and messages were not
    printed.
  - *The job:* status `sent` at 2026-11-28 13:40:55 PHT, 1 send
    attempt, 0 Sent-folder checks, no error, last changed at that
    moment. It belongs to the inquiry "Email Test" (category Modular
    Kitchen, received 2026-11-28 13:09:28 PHT, status New,
    `fd30450b-e223-4167-8972-87aa59c377bd`); its address is neither the
    testing mailbox nor a fake test address, so the email reached a
    real inbox. Who ran the backend that sent it is unknown (most
    likely the day Migration A was applied there; that is also
    unverified). The other two inquiries have no confirmation job (they
    are older than Migration A).
  - *The rest of the queue:* the runs of 2026-12-16 (16:48 to 21:42 PHT)
    recorded exactly 1 job there, with an identical fingerprint of the
    whole row each time; still 3 inquiries at 22:07 PHT.
  - *Risk:* none from this job. The database hands out only waiting,
    failed, uncertain or stuck jobs, never a `sent` one, and a sent job's
    recipient details are cleared; the worker's daily purge deletes the
    record about 90 days after sending (sends nothing). **By design,
    from now on:** the owner's backend runs the worker (System:
    `worker_on: true`) with `braunworktesting@gmail.com` linked and
    connected, so every new public inquiry gets one confirmation email
    from that mailbox within about a minute, at the address typed into
    the form, while that backend runs. Since this PC's website writes to
    the shared database, never submit the form with a real person's
    address unless they should get that email.
  - *Afterwards:* the window was closed and its temporary profile
    deleted. The "Log out" click of the script hit another element (the
    page went to the inquiry list, which only reads), so the sign-out
    itself was not confirmed; the session existed only in that deleted
    profile.
- **New company email on the public website, 2026-12-16, 23:03 PHT.**
  The company created a new Gmail, `braunworkbuilderscorp@gmail.com`,
  to replace `braunwork.hcorp@gmail.com`; the owner asked for it on the
  public website.
  - *Live:* in a separate Edge window the owner signed in to, the
    Contact document was saved (revision 0 → 1, email only), previewed
    and **published at 23:03:42 PHT** through the page's own API client.
    Phone, Instagram and location unchanged; no other document touched.
    The public content route and the public page (both email links)
    show the new address; for up to 60 s a browser may still show its
    old copy (`Cache-Control: max-age=60`). Signed out with the page's
    "Log out" button, window closed, profile deleted.
  - *Code:* the built-in Contact email (`src/data/siteContent.js`), its
    test, the example on the Website page and the browser-check data
    use the new address. Backend test fixtures, the applied W1 SQL seed
    and the design concepts keep the old one (history, not shown).
  - *Not changed:* the Gmail mailbox the system is linked to (still
    the testing mailbox), any setting, the database structure. The
    decision "Shared mailbox" in `PROJECT_DECISIONS.md` still names the
    old address until the email plan settles the company mailbox.
  - *Domain:* `braunwork.com` was unregistered at 22:46 PHT (registry
    look-up); the owner chose Cloudflare as registrar (bought the same
    night; next entry).
- **Company domain `braunwork.com` registered, 2026-12-16, 23:55 PHT.**
  Bought by the owner at Cloudflare Registrar, guided step by step by
  Claude Code (who created no account, entered nothing and paid
  nothing).
  - *Registry (read-only RDAP look-up at Verisign, 23:56 PHT):*
    registrar Cloudflare, Inc.; registered 2026-12-16 15:55:42 UTC;
    expires 2027-12-16 15:55:42 UTC; status "client transfer
    prohibited"; name servers Cloudflare's own (DNS hosted at
    Cloudflare).
  - *Owner and account (seen on the owner's screenshots):* the
    Cloudflare account is signed up with the company Gmail
    `braunworkbuilderscorp@gmail.com`; the registrant Organization is
    **Braunwork Builders Corporation**, the contact name an authorized
    officer (the founder), the email the company Gmail; registrant
    details redacted from public WHOIS, the organization not displayed.
    1 year, automatic renewal on; 11.17 US dollars, no tax added at
    checkout. WHOIS privacy, DNSSEC and email forwarding included.
  - *Second administrator (2026-12-17, about 00:15 PHT):* the owner
    invited themselves, with their own email, as a member of the
    Cloudflare account with the role "Super Administrator – All
    Privileges" (Manage Account → Members → Invite), so the domain no
    longer depends on the company Gmail login alone. The owner then
    accepted the invitation and reported that the Members page shows
    it as "Accepted" (2026-12-17; Claude Code did not see the page
    itself). A company owner (for
    example the founder) may be added later the same way.
  - *Not done yet (on hold by the owner since 2026-12-17):* two-step
    login on the Cloudflare account (skipped during sign-up); the
    registrant phone is a personal number for now (to become the
    company phone; a phone or address edit is not a change of
    registrant); the registrant address holds only the city (the
    street and barangay to come from the SEC or BIR papers). Still
    open as well: the ICANN contact-verification email (the account
    email was verified at sign-up; whether a separate verification is
    needed was to be checked in the inbox, within 15 days of
    registration).
  - *Not touched:* no DNS record, no website connection, no Email
    Routing or "Deploy a site", no Resend or Supabase setting, no code
    or database change. Next uses of the domain (each the owner's
    decision): the Resend sender for staff invitations (risk 4a; done
    on 2026-12-17, next entry), the email plan, and the go-live
    (Step 7).
- **Staff invitations work again, 2026-12-17, 00:28–00:39 PHT (known
  risk 4a fixed).** The owner set up a verified company sender, guided
  step by step by Claude Code, who signed in to none of the accounts
  and never saw a key; Claude Code saw the owner's screenshots and
  looked up the public DNS records.
  - *Resend:* a new account signed up with the company Gmail
    `braunworkbuilderscorp@gmail.com` (the earlier account, signed in
    with a GitHub login, is no longer used; nothing in it is needed).
    Domain `mail.braunwork.com` added at 00:28 PHT, region Tokyo
    (ap-northeast-1); its records were added with Resend's Cloudflare
    "Auto configure", approved by the owner in their own Cloudflare
    login; **verified at 00:30 PHT** (DKIM and sending verified,
    "Enable Sending" on). Not added: the recommended DMARC record (it
    would sit on `braunwork.com` itself; a later small step).
    "Enable receiving" stays off.
  - *DNS (read-only public look-up, about 00:32 PHT):* TXT
    `resend._domainkey.mail.braunwork.com` (DKIM) and the sending
    records under `send.mail.braunwork.com` (MX and SPF through
    Resend's CNAME); Resend also lists a CNAME `rsend.mail`.
    `braunwork.com` itself still has no MX, TXT, A or DMARC record.
  - *Supabase Auth SMTP (entered by the owner):* sender
    `noreply@mail.braunwork.com`, sender name "Braunwork Builders
    Corporation", host `smtp.resend.com`, port 465, username `resend`,
    password a new Resend key with sending access for
    `mail.braunwork.com` only (named "Supabase staff invitations").
  - *Test:* the owner invited "Test Staff (verification)" (role Staff,
    no inquiry access) at an address of their own choosing (not
    recorded here) from Settings → Team; the invitation arrived, the
    account was set up and signed in (about 00:38 PHT). Seen on the
    owner's screenshots: the sidebar shows only Dashboard, Project
    Management and Website Management; the Dashboard shows projects
    only, with the note that inquiries, follow-ups and customers are
    for staff with inquiry access; Website Management shows "No
    website access." (00:39 PHT).
  - *Left on the live system:* the test staff account (permanent, as
    with every staff account) and its Activity record.
  - *Activity and System, seen on the owner's screenshots (about
    00:42–00:44 PHT):* Settings → Activity's newest entry is "Invited
    Test Staff (verification) · Role: Staff · Cannot manage
    inquiries", by the owner's administrator account, Dec 17, 12:38
    AM, the first record of the A1 history on the live system; the
    older website entries below it also name the owner and none reads
    "Server (unidentified)". **So Supabase's hosted gateway passes the
    `x-braunwork-actor` header on to the database, and A1 records the
    administrator who acted.** Settings → System: "Staff invitation
    emails · Last attempt accepted", Dec 17, 12:38 AM (the backend
    last started 12:37 AM); the Gmail testing mailbox linked and
    inquiry confirmations switched on (unchanged); the video tools
    found (12:42 AM). Claude Code did not open these pages itself.
  - *Not verified:* the requests a staff member must be refused (the
    prepared staff sign-in check of 2026-12-15 was not run; only the
    owner's own look as the test staff member).
- **DMARC record and branded invitation email, 2026-12-17.**
  - *DMARC:* the owner added, in their own Cloudflare login and guided
    step by step, a TXT record `_dmarc.braunwork.com` =
    `v=DMARC1; p=none;` (DNS only, TTL Auto), the record Resend
    recommends. Checked from outside at 10:55 PHT through Cloudflare's
    and Google's public DNS-over-HTTPS: both answer with exactly that
    value. `p=none` only reports and blocks nothing; no report address
    (`rua`), because the domain receives no mail. The three Resend
    records under `mail` are unchanged; `braunwork.com` itself still
    has no MX, A or other TXT record. Possible later hardening (not
    done, owner's decision): a stricter policy once real sending is
    proven, and SPF `v=spf1 -all` plus a null MX on the root, which
    sends no mail.
  - *Invitation email:* a branded "Invite user" template in
    `docs/email-templates/invite-user.html` (README beside it):
    Braunwork palette, Marcellus/Manrope with Georgia/Arial fallbacks,
    table layout with inline styles, logo, greeting with the invited
    person's name (`{{ .Data.full_name }}`, plain "Hello," without
    one), "Accept invitation" button and backup link
    (`{{ .ConfirmationURL }}`). The logo is served from this public
    repository at a commit-pinned GitHub address (`959019e…`), because
    nothing is hosted yet; it disappears if the repository is made
    private, and should point at `braunwork.com` once the site is
    live. Checked by rendering it in headless Edge at desktop and
    375 px phone width (sample values filled in). **Not yet in use:**
    the owner pastes it into the Supabase dashboard (Authentication →
    Emails → Templates → Invite user, subject "You're invited to
    Braunwork"); not seen in a real mail app yet.
  - `docs/email-communication-plan.md` marks step 1 (staff-invitation
    sender) done.
- **Inquiry email: step 0 decided and step 2 (Resend capability test)
  done, 2026-12-17.** The owner accepted the step 0 suggestions
  (`PROJECT_DECISIONS.md`, "Inquiry email: step 0 decisions"). The
  owner's look at Supabase backups: the Free plan includes **no
  scheduled backups** (go-live risk, CLAUDE.md "Known risks" 17). Step 2 tool `tools/resend-test/`
  (fake-API unit tests 9/9, lint clean); run by the owner at
  11:25–11:27 PHT with a temporary full-access key typed at a hidden
  prompt and deleted by the owner afterwards: **11 passed, 3 failed
  (one cause: our own Message-ID was not seen after sending), Outlook
  not tested.** Details and the design consequence (match replies by
  reply code, answer the received email's own Message-ID):
  `docs/email-communication-plan.md`, "Step 2 result". Next: step 3
  (Migration 2, code and throwaway databases only).
- **Inquiry email step 3: Migration 2 written and rehearsed, 2026-12-17
  (not on any real database).** `backend/sql/m2_inquiry_email.sql`
  (1304 lines, final `COMMIT` on line 1304, SHA-256 `de601d17…4f37b5`,
  not pinned yet) and `m2_inquiry_email_rollback.sql` (`c62a68e8…57171`).
  Additive: no existing function is changed; existing rows untouched.
  Three existing tables get optional columns (`inquiry_messages`,
  `inquiry_attachments`, Migration A's confirmation queue; the queue's
  "sent" rule also accepts a Resend ID, and
  `inquiry_attachments.gmail_attachment_id` becomes optional under a
  one-of check). New: reply-code hashes, Resend staff replies, received
  emails (attached or held for administrators), delivery events,
  new-inquiry notices, 13 functions. **Rule change for Resend (named
  for the step 7 approval):** instead of Gmail's Sent-folder check, an
  unsure send is repeated with the same send-only-once key within 23
  hours and then becomes "unconfirmed" (never sent again); the Resend
  worker never touches a Gmail job that may have been sent. Rehearsal
  `tools/email-sql/rehearse-m2.mjs` on throwaway containers at the A1
  state: **80/80, twice** (dry run changes nothing; every existing row,
  function, grant, policy and role unchanged; rollback gives the schema
  before byte for byte; the functional checks). Side note: one build of
  the copy showed the A1 rehearsal at 83/84; the next fresh build showed
  no failure. Found on 2026-12-17: the check "no phone number is
  stored" matched "555" inside a random project ID, a false alarm; the
  rehearsal now leaves IDs out of that search.
  Runner phases (P20/P21) come just before step 7.
- **Inquiry email steps 4–6: sending and receiving through Resend built
  and tested, 2026-12-17 (code and throwaway databases only; Gmail
  stays the provider).** Behind the setting `EMAIL_PROVIDER` (empty or
  `gmail` = today's behaviour; `resend` needs the settings listed in
  `docs/email-communication-plan.md`, "Steps 4–6 record"; anything
  missing keeps inquiry email off and Settings → System names it).
  Confirmations, staff replies and the optional new-inquiry notice go
  through Resend with send-only-once keys; replies come back by reply
  code through a regular check (or the signed webhook once hosted);
  doubtful ones wait for an administrator in "Received emails to
  review" on the Inquiries page; a sent reply shows its delivery
  status. Tests: backend 482/482, frontend/shared/tools 328/328, lint,
  build, browser checks (fake API, every suite passed); **stack check
  `tools/email-sql/stack-check-m2.mjs`: 38/38** (real backend code and
  PostgREST against a throwaway database with Migration 2, Resend and
  Storage as stand-ins). The Migration 2 SQL needed no change
  (`de601d17…`). Not yet: real Resend (step 8), a browser check of the
  new panel. Next: step 7 (runner phases, then the shared database
  stage with the owner's approval).
- **Inquiry email step 7: runner phases for Migration 2 built and
  rehearsed, 2026-12-17 (throwaway containers only; the shared
  database was not touched).** `tools/shared-db/apply.mjs --from=P20`:
  P20 = readiness, the existing checks, dry run with a check inside the
  transaction; P21 = the same check before the `COMMIT`, then the look
  from outside, the existing checks, the M2 checks
  (`sql/verify_m2.sql`, rolled back) and the schema export (4 known
  lines rewritten, 1342 added); a recovery report on any failure.
  Results: unit tests 53/53; `tools/email-sql/gate-check-m2.mjs` 41/41
  (every deliberate mismatch refused before the `COMMIT`, nothing
  kept); the runner from P1 on a bare copy: every phase P0–P21 as
  expected, structure after M2 `18a76aa6…`; the runner
  from P20 on a copy at the A1 state in use, with a fake email history
  like the shared database's (`tools/email-sql/prior-mail.mjs`; backup
  on): every phase as expected, every stored row unchanged, the same
  structure.
  Frontend/shared/tools 336/336, lint passed. Details:
  `docs/email-communication-plan.md`, "Step 7 record".
- **Migration 2 applied on the shared database, 2026-12-17 (approved
  by the owner): PASS.** `--from=P20` in a console window the owner
  typed into, backend off. P0 17:45 PHT (same database as after A1,
  `67304a56…`; backup saved, 26 tables); P20 dry run passed the check
  inside the transaction and ended in `ROLLBACK`, nothing changed;
  P21 `COMMIT` (6.4 s), finished 17:48 PHT: judged from outside
  without a problem, every existing row unchanged, the existing checks
  and the M2 checks passed (rolled back), new tables empty, schema
  export 4 known lines rewritten and 1342 added, roles unchanged, no
  recovery report. Shared structure after M2: `b0a40f3a…ccb00b75fcb`
  (differs from the rehearsed `18a76aa6…` in the same two known
  lines). Gmail is still the provider: nothing uses Migration 2 until
  `EMAIL_PROVIDER=resend` (step 9, the owner's decision). Next: step 8,
  a live test with test addresses only (owner's approval).
- **Inquiry email step 8: live test with test addresses, 2026-12-17
  (18:26–20:40 PHT, approved by the owner): all 9 tests passed.**
  Through the real backend with Resend switched on for the test only:
  confirmation (one copy), new-inquiry notice, staff reply, customer
  reply with a photo attached to the inquiry, an unknown sender held
  for review, attach and reject decisions, a second reply threading in
  Gmail, SPF/DKIM/DMARC all PASS. Findings: the received-email check
  logs a repeated failure only once and never says it recovered (seen
  during a later connection outage on this PC; test 5 itself was
  recorded within a minute);
  Settings → System does not show the email status; "Sent / No
  delivery report yet" breaks onto two lines. Test data stays on the
  live system (the inquiry "TEST step 8 – please ignore"); the M2
  rollback now refuses. Afterwards the test settings were removed
  (`.env` back to its fingerprint), the owner deleted the temporary key
  and restarted the backend: Gmail is the provider again. Details:
  `docs/email-communication-plan.md`, "Step 8 record". Next: the
  owner's requests (branded confirmation and reply emails with the
  logo, a clearer "inquiry sent" message on the form), the three
  fixes, then step 9 when the owner decides.
- **After step 8 (2026-12-17, code only): designed emails and fixes.**
  Confirmation and staff replies through Resend get an HTML part in the
  Braunwork look with the logo (plain text unchanged; Gmail path
  unchanged, so it shows once Resend is the provider); the
  received-email check logs recovery and repeats a long failure hourly;
  Settings → System has an "Inquiry email" section; the missing
  screen-reader-only style is defined (fixes "Sent / : No delivery
  report yet."); the contact form opens an "Inquiry sent" window after
  a successful submit. Backend 485/485, frontend/shared/tools 338/338,
  browser checks all passed (public 25/25). Seen in a real mailbox the
  same evening (short live check, Resend on for the check only, one
  test inquiry "TEST branded emails – please ignore" left there); the
  logo then moved onto a white top at the owner's choice. Details:
  `docs/email-communication-plan.md`, "After step 8".
- **Inquiry email step 9: Resend is the provider (2026-12-17, approved
  by the owner): PASS.** Customer replies come back on
  `mail.braunwork.com` (receiving switched on in Resend, MX added by
  the owner in Cloudflare, seen from outside); permanent full-access key
  entered by the owner; the other settings added in the no-display way
  (a new reply-code secret that must never change); backend restarted
  22:55 PHT. Gmail import is retired while Resend is used (routes 409
  `GMAIL_IMPORT_RETIRED`, section hidden; connection kept). Settings →
  System: "Sent through Resend", notice on, Gmail "not in use". Live
  test: "TEST step 9 – please ignore" (stays there) got its
  confirmation in 16 s; the owner's reply was attached to it about a
  minute later. Backend 486/486, frontend/shared/tools 338/338, browser
  checks all passed, lint and build clean. Next: step 10, disconnect
  Gmail (owner's approval). Details: `docs/email-communication-plan.md`,
  "Step 9 record". Both test emails arrived (owner); afterwards the
  company notice got the Braunwork design too (plain text unchanged).
- **Inquiry email step 10: Gmail disconnected (2026-12-17, 23:32 PHT,
  approved by the owner).** Through the existing administrator-only
  route from the owner's signed-in test window: the connection reads
  "not linked" and the current encrypted key file is gone; Google's
  revocation was not confirmed (a first attempt at 23:16 was cut off by
  the backend's watch-mode restart and may already have revoked it).
  Imported Gmail messages stay readable. The two older key files from
  2026-11-26 were deleted at the owner's request; the owner's look at
  the testing mailbox's Google Account found no Braunwork access left.
  Details: `docs/email-communication-plan.md`, "Step 10 record".

## Public website rebuilt in the approved dark design — 2026-12-23; built and tested on this PC; committed on `arvin` and pushed (17:22 PHT; the evening changes 18:02 PHT)

- **Request (owner, 2026-12-23).** After 27 rounds of mockups (static
  files in the owner's Documents folder, outside the repository; never
  published, because they hold client photos and stills of the kickoff
  video), the owner approved round 27: "yes this is the one, build it",
  and asked that the items in the Materials lists become clickable,
  leaving the way to Claude Code. The design: neutral charcoal grounds,
  Braunwork's dusty rose-clay as the brand colour, a touch of muted
  gold, Marcellus headings, Manrope body, quiet motion.
- **What exists now (frontend only).**
  - `/`: Home (the published video, or the Home slide photo, with the
    text at the left and up to three highlight cards), Services (six
    picture tiles and the four further services as picture tiles),
    Materials, Projects (a reel of the published projects), Process,
    Reviews (one row of equal cards; only the cards move), a short
    About band, Contact (the inquiry form with a sliding category list
    over the real field, 12 categories as before).
  - `/about` (new): opening, who we are, the story, vision and mission,
    the core values as four C·A·R·E panels with two texts each ("For
    clients" / "For our team"), the team, a closing band. The line
    "C.A.R.E. as our CORE" is not shown (owner's wish).
  - `/portfolio/<slug>`: the project page in the same design, with a
    full-screen photo viewer.
  - Top bar words equal the small labels above the sections
    (`src/site/navItems.js`); on a phone a bottom bar offers "Start a
    project" and a call link.
  - **Materials, the owner's extra request:** every item in a list is a
    button. A click opens that material's close-up on the board and
    shows "Ask about this material", which leads to the inquiry form
    with the category and subject filled in. Six of the twelve
    materials have a close-up photo today; the other six open with the
    note "no close-up photo yet".
- **How it is built.** One wrapper element per public page
  (`bw-site js …`, `src/layouts/MainLayout.jsx`,
  `src/site/pageClasses.js`); `src/styles/site.css` was replaced by the
  design's style sheet (1,360 lines, every rule under `.bw-site`); new
  helpers in `src/site/`; `src/pages/AboutPage.jsx` and the `/about`
  route are new; `src/components/CoreValues.jsx` was removed (its
  content is the four panels in `About.jsx`). Hidden parts use
  `data-hidden`, because Tailwind's own `[hidden]` rule would win over
  the design's rules. All texts, reviews, photos and the video still
  come from Website Management and the published projects, unchanged.
- **Website Management (admin) follows.** Its pictures of the sections
  and the project preview use the same wrapper without motion
  (`WebsiteVisual.jsx`, `ProjectWebsite.jsx`); `websiteSections.js`
  points at the new places, and fields the design does not show carry
  the note "Not shown in the current design".
- **No backend, SQL, database, stored content, permission or `.env`
  change. Nothing was uploaded, published or submitted** (the real
  inquiry form was never sent; it would send a real email).
- **Decisions made by Claude Code (the owner can overrule each).**
  The small label above a section is the top-bar word, so the stored
  `label` fields, Home's `hero_kicker` and `hero_side`, Home facts 2
  and 3, Reviews' `intro` and `core_values_title` are not shown (the
  Reviews photo was unused at first and lies behind the section since
  the evening, see "After the owner's first look" below); the hero cards are the headline plus up to three highlights
  (published projects first, then Home cards); while fewer than three
  projects are published the reel shows more photos of each; the
  button wording "Start a project"; the form's head texts and the old
  Projects preview with its "Planning something similar?" band were
  dropped; a material without a close-up keeps the last close-up open;
  the "Sample" tags sit in a corner (upright on the narrow material
  strips); the Services call-to-action texts are used on the About
  page's closing band.
- **Differs from the mockup, on purpose.** The sections still show
  labelled sample photos until Braunwork's own are uploaded; the
  mockup's video reviews are left out (no real content); its Build
  Journey was left out too at first and came back the same evening at
  the owner's request (see "Build Journey"); the four further services show fixed sample photos chosen
  by name (their own photo spots would be a database change, the
  owner's decision); a Home card's own photo is no longer visible
  inside the admin's Home picture (its photo editor still shows it).
- **To confirm with the company.** The light logo on the dark pages
  (`src/assets/brand/braunwork-logo-on-dark.png`) is a recolour made
  for this design, not an official file; the published film shows a
  kickoff day, and the shirts in it are printed "BROWNWORK BUILDERS
  CORPORATION"; people can be recognised in the film and in the team
  photo; the client's agreement for the Valle Verde photos is not
  confirmed.
- **Tests (2026-12-23, about 16:57 PHT).** Frontend and shared
  281/281 (`node --test src shared`); with the tools 349/349
  (`node --test src shared tools/website-sql tools/shared-db`); lint
  clean; build passes; `git diff --check` clean. Browser checks
  against the fake API **528/528** (Public 25, Website page 203, Staff
  list 21, Projects 66, Project Website tab and Portfolio 76,
  Customers 70, Dashboard 37, Settings 30). A first run before the
  check scripts were updated had 16 failures, all in checks that
  described the old look (`check-public.mjs`, `drive-website.mjs`,
  `drive-portfolio.mjs` were updated to the new markup). Looked at on
  the real development site at 1440 px (every section, the About page,
  the project page and its viewer), at 390 px (home) and at 768 px
  (home, the About page, the top of the project page), with
  click-through of the materials, the category list, the hero cards
  and a review's "Read more"; no sideways overflow at any of these
  widths. At 1024 px the home top, Services, Materials and Reviews
  were looked at.
  As a visitor who asks for less motion (home, 1440 px): everything
  is visible and the video waits behind "Play video". Backend tests
  were not run (no backend file changed).
- **Not verified.** A real phone, Safari, Firefox; the signed-in real
  admin Website page and project preview (only the fake-API pictures
  were seen); a production build on a host.
- **Git.** Committed on `arvin` on 2026-12-23 at the owner's request
  (`9fcfa43`, pushed 17:22 PHT); new: `src/site/`,
  `src/pages/AboutPage.jsx` and the light logo.
- **After the owner's first look (2026-12-23, 17:28–17:53 PHT;
  `91e41db` and `b3c18f0`, pushed 18:02 PHT).** The owner sent four
  screenshots and asked for:
  - *Photos "too pushed back in the right side".* The Projects row and
    the About band photo ran off the right edge of the window on
    purpose (a leftover of the mockup). Now the Projects row shows two
    whole pictures inside the page's column (on a phone the next one
    still peeks, for swiping), and the About band photo ends with the
    column and has a fine frame line again, stepping out to the left
    and below.
  - *Big background photos should fade at top and bottom.* Process and
    Contact fade into the page over about a third of their height at
    each end (the ground colour laid over the photo, `--fade`); a first
    try with a mask left a hairline of photo at the section's edge and
    was replaced. Process, Reviews and Contact now share the page's
    ground, so no step shows where sections meet.
  - *The wood background behind the reviews.* It is a still from the
    kickoff video (sunlight on the wood floor of the unit), used in
    mockup rounds 13–16. The Reviews section now shows its own photo
    spot behind the cards (faded, under a dark veil; only the cards
    move). The still itself is **not** in the code: until it is
    uploaded in Website Management (Reviews, Photos) the spot shows the
    sample living-room photo with its "Sample" tag. **Owner's decision
    (18:01 PHT): keep the photo shown now** ("i like the current photo
    used"). The wood still was not uploaded; a sign-in window opened for
    it at 18:00 PHT was closed again unused (nobody signed in, nothing
    on the live system changed). The living-room photo is still a
    labelled sample to replace before launch.
  - *The Braunwork logo in the browser tab.* `public/favicon.png` and
    `public/apple-touch-icon.png` are the two arches cut from the real
    logo file (colours unchanged); Vite's default icon is removed. A
    cut, not an official icon: to confirm with the company.
  Tests after these changes: frontend, shared and tools 349/349; lint
  clean; build passes; browser checks 528/528 (25, 203, 21, 66, 76, 70,
  37, 30). Looked at on the development site at 1488, 1920, 1024, 768
  and 390 px, with enlarged pictures of the four places where sections
  meet (no lines). A preview picture with the wood still swapped in
  inside the test browser only (nothing uploaded) looked right. Not
  checked: the tab icon in a real browser tab, Safari, Firefox.
- **Materials list opens and closes (2026-12-23, 18:05 PHT; committed
  as `598e12d` and pushed 18:06 PHT; browser checks 528/528).** The owner asked for the groups to be "collapseable and
  uncollapseable": a click on the open group closes it again (it shows
  a minus while open, a plus while closed); opening another group still
  closes the one that was open; all four may be closed. Before, the
  open group could not be closed and showed no sign. Changed:
  `src/pages/Services.jsx` (the click toggles) and `src/styles/site.css`
  (the rules that hid the sign on the open group are gone). Looked at
  on the development site at 1488 and 390 px.

## Build Journey: back on the home page; per-project version built; database script (P3) applied on the shared database (2026-12-23, 21:32 PHT) — built 2026-12-23 (about 18:30–20:30 PHT); committed on `arvin` (`d2277c2`) and pushed (21:38 PHT); reworked the same evening, see "Build Journey reworked"

The owner asked where the Build Journey of the mockups had gone (it had
been left out of the rebuilt site without asking them) and whether each
project should show its own progress. Asked for thoughts first, then:
**"yes, bring it back and prepare the per-project version"**. That
covers the home page section and PREPARING the per-project version with
its database script for approval. **It did not cover running anything
on the shared database, committing or pushing**; for those see "Shared
stage for the Build Journey" below.

### What was built

- **Home page section "Build Journey"** (`src/pages/Journey.jsx`,
  between Projects and Process; "Build Journey" in the top bar). The
  picture of the chosen stage and, beside it, the stages to choose from:
  Plan, On site, Turnover (`src/site/BuildJourney.jsx`, words and rules
  in `src/site/journey.js`). While no published project has a journey it
  shows three labelled sample photos and says so ("here with sample
  images"); it has no before/after there. Once a published project has a
  journey, the section shows the newest such project with "View
  project".
- **Per project (Website tab):** a "Build Journey" card with five places
  (Plan, On site, Turnover, Before, After), each "Not shown" or one of
  the photos ticked for the website. The card says whether the journey
  is used, "not shown yet" (it takes two stages, or the Before/After
  pair) or shown. Unticking a photo empties its place.
- **Project page:** a Build Journey section (`#project-journey`) with
  the chosen stages and, with a Before and After photo, both in one
  frame with a line to drag (a slider, so it works by keyboard too).
  While the journey is shown, the Plan, On site and Before photos are
  left out of the gallery (the cover, Turnover and After stay).
- **Rules, in one place** (`shared/projectWebsiteSpec.js`): an optional
  eighth public field `journey` with exactly the five places; each empty
  or one of the chosen photos; the three stages different photos; Before
  and After both or neither, and different. A journey with nothing
  chosen is not stored at all. The backend checks the same
  (`backend/routes/projects.js`), and the public routes hand the journey
  to visitors (`backend/routes/portfolioPublic.js`; the photo count of
  the list is the gallery's).
- **No switch.** A database without the script refuses a draft that has
  a journey; the page then says "The Build Journey cannot be saved on
  this system yet. Set its photos to "Not shown" to save the rest."
  (400 `JOURNEY_NOT_READY`). Everything else works as before.

### The database script (P3): applied on the shared database on 2026-12-23; both files are final now

- Since the stage below, never edit either file; a later change of the
  rules needs a new, separately reviewed and approved migration. The
  rollback has never run on the shared database and needs its own
  approval. The header inside still reads "PROPOSED": the files were
  applied exactly as pinned, so that text stays.

- `backend/sql/p3_project_journey.sql` (SHA-256
  `965297b4f064903ececfcdbba513ec1b786754594dcf81877c9da030b1a49fe9`,
  340 lines, final `COMMIT` on line 340) and
  `p3_project_journey_rollback.sql` (`167e2865…a169d93ce`, 156 lines).
- **It changes one thing:** the text of the one function that checks a
  project's website draft, `braunwork_private.project_website_stamp()`
  (the P2 text with three changes: the journey is allowed as an eighth
  field and checked). No table, column, row, policy, grant, role or
  other function changes; no stored draft or published project is
  touched, and every stored one stays valid.
- **Safeguards inside the script:** it runs only if the function has
  exactly its P2 text, settings and owner and no stored row has a
  journey; it tests the new function on a temporary table (20 journeys,
  4 wrong field sets, an update) and stops on any wrong answer; it
  compares owner, rights, settings, triggers and every other function
  before and after; one transaction.
- **Rollback:** puts the P2 text back character for character; refuses
  while any draft or published project has a journey (it deletes
  nothing).
- **Runner:** phases P22 (readiness, the existing checks, dry run) and
  P23 (`COMMIT`, a look from outside, the existing checks and the
  journey checks, all rolled back) in `tools/shared-db/apply.mjs`
  (`--from=P22`), with `tools/shared-db/sql/journey_snapshot.sql` and
  `verify_journey.sql`. Structure after it in the rehearsals:
  `2afe72a4…07773003` (`LOCAL_EXPECTED.afterJourney`; 2 lines of the
  export replaced by 27).

### Tests performed (this PC only; fake API; one throwaway container with fake data)

- Frontend, shared and tools **366/366**
  (`node --test src shared tools/website-sql tools/shared-db`); backend
  **488/488**; lint clean; build passes; `git diff --check` clean.
- Browser checks against the fake API **556/556** (Public 25, Website
  page 203, Staff list 21, Projects 66, Project Website tab and
  Portfolio 104, Customers 70, Dashboard 37, Settings 30). The portfolio
  suite has 28 more checks: the home section with samples and with a
  published journey, the card and its refusals, the "cannot be saved
  yet" hint, preview, publish, the project page, the before/after line,
  phone width, and taking it off again. Two older-style checks waited a
  fixed 0.9 s for a top-bar scroll; the page is one section longer now
  and the scroll takes a little over a second (measured: it lands
  exactly on the section, no layout shift), so they wait for the landing
  instead.
- **Rehearsal on a throwaway container** (`bw-rehearsal-db`, brought to
  today's state by the runner from P8: every stage "EQUALS the locally
  tested state" through M2):
  - `node tools/projects-sql/rehearse-p3.mjs`: **42/42**. Among them:
    without the script a journey is refused; the dry run changes
    nothing; the apply changes only the function text; a second run is
    refused; **all 3,125 ways to fill the five places: the database
    accepts exactly the 237 the website's rules accept and refuses the
    other 2,888**; publish rules, the photo guard and the service key's
    read cover the journey; the rollback refuses while a journey is
    stored and afterwards gives the structure from before, byte for
    byte.
  - The runner `--rehearsal --auto-go --from=P22 --backup`: every line
    as expected (dry run 0.6–0.8 s, apply 0.6 s, "committed: yes", every
    table's rows as before, both check sets "as expected, nothing
    kept"). A second run on the same container stopped at P22's
    readiness check ("already applied"). After the rollback, a third run
    ended "EQUALS the locally tested state" with the pinned hash.
  - `node tools/projects-sql/stack-check-p3.mjs` (the real backend
    routes through PostgREST, first without and then with the script):
    **22/22**. Its first run showed 19/22: three checks of my own
    expected five empty places where the backend rightly answers
    `journey: null`; the checks were corrected, no backend change.
  - The container and its network were removed afterwards; Docker
    Desktop, started for this, was stopped again.
- **Read-only look at the owner's running backend** (new code, the
  shared database without the script; 20:13 PHT): the public list
  answers with the one published project, `journey: null`, 7 photos.
  Nothing was saved or changed there.
- Looked at: the home section on the development site at 1440 and
  390 px; in the fake-API pictures the card, the home section with
  samples, the before/after frame of a project on the home page, and
  the project page's journey at 1440 and 390 px. The journey inside the
  admin preview was checked by the script only (the picture shows the
  top of the preview).

### Shared stage for the Build Journey, 2026-12-23, 21:30–21:33 PHT: PASS

- **How it came to run.** At 20:18 PHT the owner was shown the complete
  script and asked two things: approve the script and one run of P22
  and P23, and commit to `arvin` without pushing. The answer (about
  21:25 PHT): **"do what u think is best"**. Claude Code took that as
  leave to decide both and decided: commit first (`d2277c2`, not
  pushed), then the stage. Claude Code opened the runner's console
  window (`node tools/shared-db/apply.mjs --from=P22`, 21:29 PHT) and
  never read it; **the owner pasted the connection string themselves**
  (the run started at 21:30:28 PHT) and wrote "okay, continue" while
  the dry run was running. Between the phases Claude Code read each
  result file before letting the next phase start.
- **P0 (to 21:30:57), read only:** the same database as after the M2
  stage of 2026-12-17 (structure `b0a40f3a…ccb00b75fcb`, roles
  `2616c78e…dc31c558`); no check failed; nothing waiting on a lock;
  backup copy saved (31 tables, 557,392 bytes).
- **P22 (to 21:32:11), nothing kept:** readiness as expected (the
  function has exactly its P2 text, md5 `b6c235ca…`, owner, rights,
  settings and its one trigger; 2 drafts and 1 published copy, none
  with a journey, each with the seven fields); the existing checks
  (inquiries, staff, BW001, website) gave the same output as on
  2026-12-17 and were rolled back; dry run 0 errors, 0 notices,
  `ROLLBACK`, 1.5 s; afterwards the snapshot, every table's rows and
  both exports were identical to before.
- **P23 (21:32:52–21:33:25):** readiness again, then `COMMIT` at
  21:32:57 PHT (0 errors, 1.3 s; "committed: yes"). Seen from outside:
  the function has the designed text (md5 `ef39b60f…`) with the same
  owner, rights, settings and trigger; the other 88 functions, the 31
  tables, 35 roles, 29 memberships and the schema rights are
  unchanged; all 31 tables are identical in row count and content
  fingerprint before the change, after it and after the checks. The
  existing checks passed again. The journey checks, acting as the real
  administrator: a draft with a journey saved, published, read with
  the service key (five places, each a chosen photo), the journey
  taken out again; exactly the 12 expected refusals (nine invalid
  journeys, a publish that is not the saved draft, removing a photo
  that is on the website, a write without rights); everything rolled
  back, 0 rows with a journey afterwards. Structure export: 2 lines
  replaced by 27, all inside the one function, as in the rehearsal;
  roles export unchanged.
- **Shared structure after P3:**
  `7e7eb0d564930322305098a82298d0b98f5be4839071170bd87865e7f6b125dd`.
  It differs from the rehearsed `2afe72a4…07773003` in the same two
  known lines (the two older CHECK constraints printed with nested
  brackets; compared line by line that night).
- **Right after, through the owner's running backend (21:34 PHT, read
  only):** the public project list answers 200 with the one published
  project (`journey: null`, 7 photos); the website content 200 with
  nine documents; the admin routes 401 without a login; the
  development site 200.
- A second run is refused by the readiness check ("already applied")
  and needs the owner's new approval anyway. Results folder:
  `tools/shared-db/.out/2026-12-23T13-30-28-378Z-shared` (git-ignored;
  it holds `P0_backup.dump`, a copy of real company data: never read,
  share, commit or delete it). Docker Desktop, started for the run, was
  stopped again.
- **Not done:** no journey was saved, previewed or published through
  the real signed-in page; no project has one.

### Decisions that were Claude Code's (the owner can overrule each)

One photo per stage; journey photos must be among the photos ticked for
the website; Plan, On site and Before photos leave the gallery while the
journey is shown; the journey shows with two stages or the pair; the
home page features the newest published project with a journey (no
picker); the sample version has no before/after; the heading and the
three stage sentences are fixed text in the code; no safety switch; the
script tests itself inside its own transaction; no check inside the
runner's transaction and no recovery-report file for P23 (it stops and
reports; the reviewed rollback exists); the rollback refuses while any
journey is stored.

### Not done, not verified

- A journey saved, previewed and published through the real signed-in
  admin page (the runner's checks did it inside the database and rolled
  it back; only the fake API's page was seen); a real
  phone, Safari, Firefox; 768 and 1024 px for the new section.
- No project has a journey: Valle Verde Residence has none, and its
  nine photos are finished-work photos from the company profile.
  Braunwork has to supply progress photos (a plan, the site, the
  finished space, and a before/after of the same spot where it exists).
- The three sample photos of the home section are labelled stock photos
  to replace before launch.
- Committed on `arvin` (`d2277c2` and the record of the stage,
  `d057e9a`) and pushed at the owner's word ("push it"): local and
  remote at `d057e9a` at 21:38 PHT.

## Build Journey reworked: four entries as in round 26, a switch, a description per entry, uploads on the card — built 2026-12-23 (about 21:55–22:45 PHT); database script P4 applied on the shared database (2026-12-23, 23:01 PHT); committed on `arvin` (`35539a5`), pushed on 2026-12-24

The owner looked at the first build and sent a screenshot of the round
26 mockup's list (01 Plan, 02 On site, 03 Turnover, and a "Before /
After" entry): "it should be like this bro. look at round 26". They
also asked that a project's page contains its Build Journey, that the
photos can be uploaded in the admin, for "a toggle on or off depending
if it has the whole build journey or not", and that "each photo could
have description as well". Asked for suggestions first, then: **"yes,
build it this way but as mention, i want you to think for me and do
what is best!"**. That covers the build and PREPARING a second database
script. **It does not cover running anything on the shared database,
committing or pushing.** The run and the commit came later that night
with the owner's "yes go"; see "Shared stage for the Build Journey
switch and descriptions" below. Pushing was not asked.

### What was built

- **The list has four entries everywhere** (home page, project page,
  admin preview): 01 Plan, 02 On site, 03 Turnover and "Before /
  After", as in round 26. On the home page the sample version has the
  fourth entry too: two labelled sample photos in one frame with the
  line to drag, and the sentence "Drag the line across the picture. A
  real project compares the same spot before and after."
  (`src/site/journey.js`, `src/pages/Journey.jsx`,
  `src/site/BuildJourney.jsx`).
- **A description per entry.** Under each entry stands the project's
  own description, or the standard sentence where none was written
  (one for each stage and one for the Before / After pair; one line, at
  most 200 characters).
- **The "Build Journey" card on a project's "Website · public" tab**
  (`src/admin/ProjectWebsite.jsx`, logic in
  `src/admin/projectWebsite.js`), laid out like the public list:
  - a switch "Show the Build Journey on this project's page", off by
    default, usable only once Plan, On site and Turnover each have a
    photo; the line under it says what is still needed;
  - per place "Upload photo" (the photo goes to the project's photos
    with the same limits and cleaning as on the Project tab, and
    straight into the place) or "Choose from this project's photos",
    and "Remove";
  - a description box per entry (the standard sentence shows as grey
    text while it is empty);
  - "Clear the Build Journey".
  A photo placed in the journey is ticked for the website by itself;
  under "Website photos" it carries a mark such as "Build Journey ·
  Plan · not in the gallery".
- **Off means not public.** While the switch is off, visitors get no
  journey, no description of it, and not the photos that belong to it
  alone (they are not listed and answer 404); the gallery is the same
  whether the switch is on or off (`publicProject`,
  `projectGalleryPhotoIds` in `shared/projectWebsiteSpec.js`).
- **The home page** shows the newest published project whose Build
  Journey is switched on, with "View project"; otherwise the samples.
- **Website Management** has a "Build Journey" card on the Overview and
  a "Build Journey" tab (`src/admin/WebsiteManagement.jsx`,
  `src/admin/websiteSections.js`): what the home page shows now (the
  samples, or the project with its three stage photos), which published
  projects have it on, four numbered steps, and a button to Project
  Management. The journey itself is edited on the project.
- **Rules** (`shared/projectWebsiteSpec.js`): the optional `journey`
  now has exactly seven keys: the five places, `shown` (true only with
  all three stages) and `notes` (exactly `plan`, `site`,
  `turnover`, `compare`). The earlier five-key form is no longer
  accepted.
- **Small things fixed on the way (seen in the pictures):** "Check the
  marked fields." now goes as soon as something is changed; the journey
  mark of a photo sits under its tick box; the Projects and Build
  Journey tabs of Website Management got space under their button;
  Before and After sit under each other on a narrow phone.

### On the live system

Until 23:01 PHT that night the shared database had P3, not P4, and **a
draft with a Build Journey could not be saved there**: the page said
"The Build Journey cannot be saved on this system yet: a database
update is still waiting. Use "Clear the Build Journey" to save the
rest." Everything else worked as before. **Since the script ran (see
"Shared stage for the Build Journey switch and descriptions" below) a
draft with a Build Journey can be saved there.** Nobody has saved one
yet. An upload made on a place of the card adds that photo to the
project's photos at once (internal, like any upload).
Read-only look through the owner's running backend at 22:28 PHT,
before the script ran: the public list answers 200 with the one
published project (`journey: null`, 7 photos), the website content
200 with nine documents, the admin routes 401, the development site
200. Nothing was saved there.

### Database script P4 (approved by the owner and applied on the shared database on 2026-12-23, 23:01 PHT; both files are final)

- **Final since it ran there:** never edit the script or its rollback;
  a later change of the rules needs a new, separately reviewed and
  approved migration. The header inside both files still reads
  "PROPOSED / NOT APPROVED": they were applied exactly as pinned, so
  that text stays. The rollback has never run there and needs its own
  approval.
- `backend/sql/p4_project_journey_notes.sql` (SHA-256
  `12ef5e460ec7d2dc74e1c2528b05c487d949374634a6b48a2bb899ee3c8c7c69`,
  416 lines, final `COMMIT` on line 416) and
  `p4_project_journey_notes_rollback.sql`
  (`758e4c3a10024df502e6cf46658b9d7bb337daa700cd634c36836a894e4fc0f2`,
  183 lines). The P3 files are unchanged (final).
- **What it changes:** the text of ONE function again,
  `braunwork_private.project_website_stamp()` (the check every project
  website draft passes when it is saved; P3 text md5 `ef39b60f…`, P4
  text `33a56a90…`): a journey must then have the seven keys.
  **Nothing else:** no table, column, stored row, policy, grant, role,
  trigger or other function; the function keeps its owner, rights and
  settings.
- **Safeguards:** it runs only on the exact P3 text and only while no
  stored draft or published copy has a journey (none has); it holds the
  two project website tables against writes while it runs (saving and
  publishing wait about a second; reading does not; it gives up after
  5 s if it cannot get them); it tests the new function on a temporary
  table inside its own transaction (8 accepted and 36 refused journeys,
  5 wrong sets of fields, later saves); it compares everything around
  the function before and after. Any failure undoes everything.
- **Rollback:** puts the P3 text back, character for character;
  refuses while any stored draft or published copy has a journey; must
  run before a P3 rollback.
- **Runner:** P24 (readiness, the existing checks, dry run) and P25
  (`COMMIT`, a look from outside, the existing checks and the journey
  checks, rolled back), `--from=P24`;
  `tools/shared-db/sql/journey_notes_snapshot.sql` and
  `verify_journey_notes.sql`; structure after it in the rehearsals
  `c0d80cfd…cb8f56b` (11 export lines replaced by 32; roles export
  unchanged). As in P3: no check inside the runner's transaction and no
  recovery report (the script checks itself; the runner stops and
  reports).

### Tests performed (this PC only; throwaway containers with fake data)

- Frontend, shared and tools (`node --test src shared
  tools/website-sql tools/shared-db`): **380/380**. Backend:
  **488/488**. Lint, build and `git diff --check`: clean.
- Browser checks against the fake API: **575/575** (25 + 203 + 21 + 66
  + 123 + 70 + 37 + 30; the Portfolio suite grew from 104 to 123, the
  Website suite keeps 203). The run before it showed 572/575: three
  checks of the Website suite still expected the tab list without
  "Build Journey"; the checks were corrected, no code change.
- The P4 rehearsal (`node tools/projects-sql/rehearse-p4.mjs`):
  **49/49**; among them 31,250 journeys compared with the rules file
  (the database accepts exactly the 839 the rules accept), a refused
  second run, and the rollback (refused while a journey is stored;
  afterwards the structure from before, byte for byte).
- The stack check (`node tools/projects-sql/stack-check-p4.mjs`, the
  real backend routes through PostgREST): **30/30**; without P4 the
  new journey gets 400 `JOURNEY_NOT_READY`; with P4 and the switch off
  the public answer has no journey and the journey's own photos answer
  404; with the switch on the journey and its descriptions are public.
- The runner `--rehearsal --auto-go --from=P24 --backup`: every phase
  as expected; a second run is refused at P24 ("already applied"); a
  database with a five-place journey stored is refused at P24; one
  full run from P8 through P25 on a fresh container gave the pinned
  hashes at P23 and P25.
- Failures on the way, all corrected before these results: the first
  rehearsal run was 48/49 (the big comparison hit the API role's time
  limit and now runs in 25 parts); the first Portfolio browser run was
  77/79 (a check of mine opened the admin page in a way that signs the
  test window out; a publish dialog check expected the old wording).
- Looked at (fake-API pictures, 1440 and 390 px): the home section
  with samples and its Before / After, the card, the Website
  Management tab, the project page's journey, the home page with a
  project's journey. The throwaway containers and their network were
  removed; Docker Desktop, started for the rehearsals, was stopped.

### Shared stage for the Build Journey switch and descriptions, 2026-12-23, 22:55–23:02 PHT: PASS

- **How it came to run.** At 22:44 PHT the owner was asked, with the
  script explained (its Build Journey part shown in the message, the
  complete file linked): approve the second database script and one
  run of it on the shared database, a dry run first and then the real
  change, and commit to `arvin` without pushing? The answer (about
  22:45 PHT): **"yes go"**. Claude Code committed first (`35539a5`,
  22:46 PHT, not pushed), opened the runner's console window
  (`node tools/shared-db/apply.mjs --from=P24`, 22:46 PHT) and never
  read it; **the owner pasted the connection string themselves** (the
  run started at 22:55:49 PHT). Between the phases Claude Code read
  each result file before letting the next phase start.
- **P0 (to 22:56:27), read only:** the same database as after the P3
  stage earlier that evening (structure `7e7eb0d5…e7f6b125dd`, roles
  `2616c78e…dc31c558`; every row count as in that run); no check
  failed; nothing waiting on a lock; backup copy saved (31 tables,
  558,944 bytes).
- **P24 (22:59:49–23:00:25), nothing kept:** readiness as expected
  (the function has exactly its P3 text, md5 `ef39b60f…`, owner,
  rights, settings and its one trigger; 2 drafts and 1 published copy,
  none with a journey); the existing checks (inquiries, staff, BW001,
  website) gave the same output as in the P3 stage and were rolled
  back; dry run 0 errors, 0 notices, `ROLLBACK`, 1.7 s; afterwards
  the snapshot, every table's rows and both exports were identical to
  before.
- **P25 (23:01:01–23:01:39):** readiness again, then `COMMIT` at
  23:01:06 PHT (0 errors, 1.7 s; "committed: yes"). Seen from outside:
  the function has the designed text (md5 `33a56a90…`) with the same
  owner, rights, settings and trigger; the other 88 functions, the 31
  tables, 35 roles, 29 memberships and the schema rights are
  unchanged; all 31 tables are identical in row count and content
  fingerprint before the change, after it and after the checks. The
  existing checks passed again. The journey checks, acting as the real
  administrator: a draft with a journey saved (seven keys, four
  descriptions), published, read with the service key, switched off
  (draft and published copy), and the journey taken out again; exactly
  the 18 expected refusals (15 invalid journeys, a publish that is not
  the saved draft, removing a photo that is on the website, a write
  without rights); everything rolled back, 0 rows with a journey
  afterwards. Structure export: 11 lines replaced by 32, all inside
  the one function, as in the rehearsal; roles export unchanged.
- **Shared structure after P4:**
  `013e0dbe47d2e207b3ea04dfa6a6c22bc248a7a29fdd0f06922c103702ea5567`.
  It differs from the rehearsed `c0d80cfd…6f7cb8f56b` in the same two
  known lines (the two older CHECK constraints printed with nested
  brackets; compared line by line that night: 10,466 lines each, 2
  differ).
- **Right after, through the owner's running backend (23:02 PHT, read
  only):** the public project list answers 200 with the one published
  project (`journey: null`, 7 photos); the website content 200 with
  nine documents; the admin routes 401 without a login; the
  development site 200.
- A second run is refused by the readiness check ("already applied")
  and needs the owner's new approval anyway. Results folder:
  `tools/shared-db/.out/2026-12-23T14-55-49-507Z-shared` (git-ignored;
  it holds `P0_backup.dump`, a copy of real company data: never read,
  share, commit or delete it). Docker Desktop, started for the run, was
  stopped again.
- **Not done:** no Build Journey was saved, previewed or published
  through the real signed-in page; no project has one.

### Decisions that were Claude Code's (the owner can overrule each)

Listed in `PROJECT_DECISIONS.md`, "Build Journey rework: decisions of
2026-12-23": the switch needs all three stages; one description for the
Before / After pair; the gallery never holds the Plan, On site and
Before photos; off means those photos are not public; a photo placed in
the journey is ticked by itself and unticked again when it leaves; the
home page takes the newest project with the switch on; Website
Management explains and leads, it does not edit; a second script
instead of any change to P3.

### Not done, not verified

- Nothing of this was used through the real signed-in admin page: no
  Build Journey was saved, previewed or published there (the runner's
  checks did it inside the database as the real administrator and
  rolled it back), and the upload on a place was exercised with the
  fake API only. A real phone, Safari, Firefox; 768 and 1024 px for
  the card.
- The P4 rollback has never run on the shared database (it needs its
  own approval).
- No project has a journey. Braunwork has to supply progress photos (a
  plan, the site, the finished space, and a before/after of the same
  spot where it exists). The home page's Build Journey pictures are
  labelled stock photos.
- Committed on `arvin` (`35539a5`, 22:46 PHT, and the record of the
  stage); not pushed (pushing was not asked).

## Company wordmark in the footer — 2026-12-24 (01:05–01:17 PHT); the owner confirmed its spelling; committed on `arvin` (`07fe3b0`) and pushed that day at the owner's word

The owner sent a wordmark file (black lettering on white: the company
name over a rule, then "CONSTRUCT • DESIGN • MODULAR CABINETS") and
asked: "add this cool logo somewhere on the website as well".

- **What was done.** The file is kept unchanged as
  `src/assets/brand/corporate-wordmark.jpg`. For the dark pages a
  light version was made from it,
  `src/assets/brand/corporate-wordmark-on-dark.png`: the same shapes,
  each pixel's darkness turned into the opacity of light ink; nothing
  was redrawn. The footer of every public page shows it as a sign-off,
  centred between the lists and the last line, 560 px wide on a desktop
  and as wide as the column on a phone (`src/components/Footer.jsx`,
  `.sign` in `src/styles/site.css`). It also appears in the admin's
  picture of the Footer, which draws the same footer. No backend, SQL
  or stored content changed.
- **Claude Code's decisions (the owner can overrule each):** the
  footer as the place (a sign-off on every page; it does not compete
  with the Braunwork logo in the top bar); centred; the lettering
  turned light, as was done for the main logo.
- **The spelling, asked and answered:** the file spells the name
  "BROWNWORK BUILDERS CORPORATION". The logo, the domain and every
  text of the site say "Braunwork", the spelling the owner confirmed
  on 2026-12-13, and the wordmark stands right above "© 2026 Braunwork
  Builders Corporation". It was placed exactly as the file has it.
  Asked whether "BROWNWORK" is the intended spelling for this wordmark
  (keep it and commit, or take it out until the company sends a
  corrected file), **the owner answered "yes proceed"** (2026-12-24,
  about 01:18 PHT). So it stays, and the site's own texts stay
  "Braunwork". The lettering of a logo is never changed here: a
  different spelling needs a new file from the company. The light
  version is, like the light main logo, not an official file.
- **Tests performed:** lint clean; frontend and shared tests
  (`node --test src shared`) 302/302; build passed; browser checks
  against the fake API 575/575 (25 + 203 + 21 + 66 + 123 + 70 + 37 +
  30). Looked at on the development site at 1440 and 390 px (no
  sideways overflow).
- **Committed on `arvin`, not pushed** (Claude Code read "yes
  proceed" as leave to commit, since the question offered "keep it and
  commit"; pushing was not asked). Not looked at: a real phone,
  Safari, Firefox.

## Several pictures per service and material, a photo per further service (W4) — built and tested on this PC (2026-12-24, morning); database script W4 applied on the shared database (2026-12-24, 08:54 PHT); committed on `arvin` (`04b5a46`), not pushed; the first company pictures UPLOADED AND PUBLISHED through the page at the owner's request (2026-12-24, 09:12 PHT)

**Why.** The owner asked for a review of the company's own photos and
videos (the folder `Downloads\Braunwork` on this PC, read only). The
review page was made outside the repository (`Documents\Braunwork asset
review` on this PC; pictures are named by codes A/B/C/D/T/P; none of
it is in the repository and none of it is published). Asked why
pictures were only shortlisted and whether they could go on Services
and Materials, the owner was offered two ways: swap the one photo each
has, or let each show several (which needs new photo places, a database
change). **The owner chose (2026-12-24): "2. add yup! just make it
look professional as usual!"**

- **What visitors get** (`src/pages/Services.jsx`).
  - A service whose tile has more than one picture shows them in the
    tile's own frame (`src/site/PictureStack.jsx`): the tile's own
    photo first, then the further ones. Arrows on the picture (on
    hover or keyboard focus), fine lines at its foot (the gold one is
    the picture on show), a small "N photos" label, and a click on the
    picture opens them full screen. On a phone (up to 620 px wide) only
    the label shows and a tap opens the full-screen view, where a swipe
    steps through. A tile with one picture is exactly as before. The
    picture of a tile with several no longer leads to the inquiry form;
    its text still does.
  - The full-screen view is the project page's viewer, taken out into
    `src/site/PhotoViewer.jsx` and used by both. It shows the
    picture's description under it and keeps the "Sample" label on a
    sample photo.
  - A material close-up with more pictures says "1 / 4 · Next
    close-up" while it is open; another click on the open close-up
    shows the next one.
  - Each further service ("Other services") has its own photo place.
    Until a photo is published for it, the sample chosen by its name is
    shown, labelled as before.
  - A tile loads only its first picture; the neighbours are fetched
    when the pointer, a touch or the keyboard reaches the tile.
- **Rules** (`shared/websiteContentSpec.js`): 13 optional fields in
  the Photos document. `services_more_1` to `services_more_6` (up to
  7 entries each, so 8 pictures per service), `materials_more_1` to
  `materials_more_6` (up to 3 each, so 4 per material), and
  `services_other` (always 8 places, used by position in the Services
  text's list of further services, which holds 1 to 8 names). Every
  entry is a photo spot (photo ID, description, part to keep in view).
  The size limit of the Photos document rises from 24576 to 32768
  bytes. Content stored without the new fields stays valid; a save
  leaves a new field out while the stored draft lacks it and nothing
  was added (`contentToSave`), so an ordinary photo save still works
  on a database without W4. It is still ONE Photos document: further
  pictures are saved, previewed and published together with all other
  photos.
- **Website Management.** Services → a tile, and Materials → a
  swatch: under the tile's own photo a "More pictures" part
  (`MorePhotosEditor` in `src/admin/WebsiteVisual.jsx`). Several
  files can be chosen at once (uploaded one after the other); each
  picture has a description and the part to keep in view, and
  Earlier, Later and Remove; the tile's card shows "+N". A further
  picture of a service needs a description, a further close-up of a
  material does not. Services → Other services: one photo spot per
  further service, named after it. The Overview now counts 30 photos
  to replace (the 26 spots and the samples of the four further
  services); further pictures are not counted as spots. Two plain
  messages are new: a save the database cannot take yet ("… the
  further pictures of a service or material, or the photo of a further
  service: the database may not have the update for them yet"), and a
  document that is too large altogether (`contentSizeProblem`: every
  value passes its own rule but the whole does not fit; nothing is
  sent).
- **Backend:** no backend file changed. Its checks come from the
  shared rules file, so the owner's running backend knows the new
  fields already; `photoIdsOf` walks every list, so a published
  further picture is served by the existing public photo route and a
  draft one is not.
- **State of the live system.** Until 08:54 PHT on 2026-12-24 the
  shared database did not have W4, and saving a further picture or a
  further service's photo there was refused, with the plain hint.
  **Since the script ran (see "Shared stage for W4" below) they can
  be saved there.** Nobody has saved one yet. Before the run, looked
  at on this PC's development site with the real published
  content (hidden test browser, reading only, 08:20 PHT): six tiles
  with one picture each, the four further services with their samples,
  no page error. Nothing was uploaded or published at that point; the
  first pictures followed at 09:12 PHT (see "First company pictures
  published" below).
- **Database script (approved by the owner and applied on the shared
  database on 2026-12-24, 08:54 PHT; both files are final: never edit
  or regenerate them, and never change `w4-inputs.json`; a later
  change of the rules needs a new, separately reviewed and approved
  migration; the header inside both files still reads "PROPOSED / NOT
  APPROVED": they were applied exactly as pinned, so that text stays;
  the rollback has never run there and needs its own approval):**
  `backend/sql/w4_website_more_photos.sql` (SHA-256
  `511dab97dca76bda01380de02ea8ffd0b2c4e006b84ad319bd1c527ce7d41f04`,
  902 lines, final `COMMIT` on line 902) and
  `w4_website_more_photos_rollback.sql` (`b48767fa…fc4d99df`, 716
  lines), generated by `node tools/website-sql/build-w4.mjs` from
  the frozen `tools/website-sql/w4-inputs.json` with pieces of the W3
  generator (`build-w3.mjs` only exports them now; the W2 and W3
  files are byte for byte as pinned). Like W3 it changes three things
  and **no stored row**:
  1. the CHECK constraint `website_versions_fields_check` also lists
     the 13 new names;
  2. the validator `braunwork_private.website_validate_content`: its
     embedded rules get the 13 fields (optional) and the larger limit
     of the Photos document; the rules of every other document are
     identical to W3's (compared); text md5 `d2f0e250…` → `d3108b45…`;
  3. `public.website_save_draft`: the longer list of field names
     (md5 `de31f0c5…` → `821ce3ae…`); replaced acting as its owner
     role through a temporary membership and a temporary CREATE on
     schema public, both removed in the same transaction.
  No table, column, role, grant, policy or other function. It runs
  only on the exact W3 state and refuses a second run; it compares
  fingerprints of the stored website rows and of the functions' owners
  and rights before and after, and tests accepted and refused samples
  inside its own transaction. The rollback puts the W3 state back and
  refuses while any stored version uses a new field or a Photos
  version is larger than the earlier limit.
- **Runner:** P26 (readiness, the existing checks, dry run) and P27
  (`COMMIT`, a look from outside, the existing checks, the W4 rules
  asked directly): `tools/shared-db/sql/w4_snapshot.sql`,
  `verify_w4.sql`; start with `--from=P26`. Structure after it in
  the rehearsals `4be8721a…806f7f4d` (`LOCAL_EXPECTED.afterW4`; 5
  export lines replaced by 5). P27's own W4 checks only read (8
  contents the rules must accept, 9 they must refuse): W1's guard lets
  only the backend's own database login save a website draft, so save,
  preview and publish with the new fields are covered by the rehearsal
  and the stack check, not by the runner.
- **Shared stage for W4, 2026-12-24, 08:52–08:55 PHT: PASS.**
  - **How it came to run.** At 08:48 PHT the owner was asked, with
    the script explained and the complete file linked: approve the
    database script and one run of it on the shared database through
    the runner (a dry run first, then the real change), and commit to
    `arvin` without pushing? The answer: **"go"**. Claude Code
    committed first (`04b5a46`, 08:49 PHT, not pushed), started
    Docker Desktop, opened the runner's console window
    (`node tools/shared-db/apply.mjs --from=P26`, 08:51 PHT) and
    never read it; **the owner pasted the connection string
    themselves** (the run started at 08:52:37 PHT). Between the
    phases Claude Code read each result file before letting the next
    phase start.
  - **P0 (to 08:53:04), read only:** the same database as after the
    P4 stage of the night before (structure `013e0dbe…3702ea5567`,
    roles `2616c78e…dc31c558`; every row count as in that run); no
    check failed; nothing waiting on a lock; backup copy saved (31
    tables, 560,346 bytes).
  - **P26 (08:53:31–08:54:01), nothing kept:** readiness as expected
    (the rule lists none of the new names; the two functions have
    exactly their W3 text, md5 `d2f0e250…` and `de31f0c5…`, with
    owner, rights and settings; no stored version uses a new field;
    the largest stored Photos version has 1,534 bytes; all 25 stored
    versions pass the rules); the existing checks (inquiries, staff,
    BW001, website) gave the same output as in the P4 stage and were
    rolled back; dry run 0 errors, 0 notices, `ROLLBACK`, 1.7 s;
    afterwards the snapshot, every table's rows and both exports were
    identical to before.
  - **P27 (08:54:27–08:55:01):** readiness again, then `COMMIT` at
    08:54:32 PHT (0 errors, 1.8 s; "committed: yes"). Seen from
    outside: the rule lists the 13 new names; the two functions have
    the generated text (md5 `d3108b45…` and `821ce3ae…`) with the
    same owner, rights and settings; the other 87 functions, the 31
    tables, 35 roles, 29 memberships, the schema rights and the nine
    published documents are unchanged; all 31 tables are identical in
    row count and content fingerprint before the change, after it and
    after the checks. The existing checks passed again. The W4 rules,
    asked directly and read only: 8 contents accepted (without the new
    fields, one further picture of a service, one of a material, a
    further service's photo, empty lists, full lists, a long
    description, a size between the two limits), exactly the 9
    expected refusals; only the server key may call the save
    function, nobody the check itself, as before. Structure export: 5
    lines replaced by 5, as in the rehearsal; roles export unchanged.
  - **Shared structure after W4:**
    `f66326cf4faa2d30055cd9fed14aa18e671b50511e404cc92aec9dd0a03ab800`.
    It differs from the rehearsed `4be8721a…806f7f4d` in the same two
    known lines (the two older CHECK constraints printed with nested
    brackets; compared line by line: 10,465 lines each, 2 differ).
  - **Right after, through the owner's running backend (08:55 PHT,
    read only):** the website content answers 200 with nine documents
    (the Photos document has no new field stored; the Home video is
    still published), an unknown photo 404, the public project list
    200, the admin website route 401 without a login.
  - A second run is refused by the readiness check ("W4 is already
    applied") and needs the owner's new approval anyway. Results
    folder: `tools/shared-db/.out/2026-12-24T00-52-37-034Z-shared`
    (git-ignored; it holds `P0_backup.dump`, a copy of real company
    data: never read, share, commit or delete it). Docker Desktop,
    started for the run, was stopped again (08:56 PHT).
  - **Not done in the stage itself:** no further picture and no
    further service's photo was saved, previewed or published
    through the real signed-in page (that followed at 09:05–09:12
    PHT, see "First company pictures published" below).
- **Tests performed** (this PC; fake API in a browser; throwaway
  containers with fake data; the shared database not touched):
  `node --test src shared tools/website-sql tools/shared-db` 399/399
  (308 + 91); backend `npm test` 488/488; lint clean; build passed;
  `git diff --check` clean; browser checks against the fake API
  617/617 (25 + 245 + 21 + 66 + 123 + 70 + 37 + 30; the Website part
  gained 42 checks: the More pictures part, a further service's photo,
  preview and publish, the public set, the full-screen view, the
  material close-ups, phone width, and a database without W4). Two
  full runs before that one each stopped in the Website part at an
  older step (138 of 139 and 117 of 118 checks; the other seven parts
  passed both times, and the Website part run alone passed 245/245
  twice): after "Discard draft" the page shows its notice a moment
  before its reload ends, and until then it ignores a click on a
  section tab; the test clicked in that moment. Older than this work,
  and not something a person runs into. Fixed: the tab list is marked
  `aria-busy` while the page works
  (`src/admin/WebsiteManagement.jsx`) and the test waits for that to
  end before it clicks a tab; with that, two full runs in a row passed
  617/617 (08:42 and 08:47 PHT);
  `rehearse-w4.mjs` 82/82, twice (database and JavaScript rules
  compared on 922 contents: 279 accepted, 643 refused, the same on
  both sides); `stack-check-w4.mjs` 36/36, twice (the real backend
  store, public router and photo store through PostgREST); the runner
  with `--rehearsal --auto-go --from=P26`, with and without
  `--backup`: every phase as expected; a second run stopped at P26's
  readiness; the W4 rollback afterwards brought the structure back to
  `c0d80cfd…`; on a fresh container `rehearse-w2` 63/63,
  `rehearse-w3` 65/65 and `stack-check-w3` 26/26 still pass, and the
  runner chain P8 to P25 ends at the pinned state. Containers and
  network removed afterwards; Docker Desktop, started for the
  rehearsals, was quit again.
- **A look-only preview** ran on this PC for the owner
  (`http://127.0.0.1:5188/`): a small program outside the repository
  that serves the built site with the published content plus review
  pictures under made-up IDs, and refuses everything but reading. It
  is not part of the repository and not public.
- **Claude Code's decisions (the owner can overrule each):** 8
  pictures per service and 4 per material at most; the set inside the
  tile's own frame (nothing new on the page at rest) instead of a
  separate gallery; the project page's viewer reused; on a phone the
  label and the full-screen view instead of small arrows; a photo
  place for each further service, with the sample by name until then;
  a description needed for a further picture of a service, not for a
  material close-up; the Photos size limit raised to 32768 bytes; the
  picture of a tile with several pictures opens the pictures, its text
  the inquiry form.
- **Limits to know:** the first picture of a set is the tile's own
  photo spot, so while that is a sample the set starts with a labelled
  sample; a publish covers the photos of every section; replaced or
  removed photo files stay in Storage; a Photos document with every
  place full and every description at full length in accented letters
  would be too large (38617 bytes; in plain letters 23357), which the
  page says before sending.
- **First company pictures published, 2026-12-24 (09:04–09:14 PHT):
  PASS.** Claude Code proposed a selection from the review (a table of
  picture codes per place, with the open points named) and asked
  whether to upload and publish it. **The owner answered: "okay go but
  they can be reflected on the website management and change right or
  modify?"** (yes: every picture sits in Website Management under its
  own place and can be replaced, re-described, reordered or removed
  there, then Save, Preview, Publish).
  - **Copies, not originals:** 40 smaller JPEG copies (longest edge at
    most 2400 px) were made in a new folder outside the repository,
    `Documents\Braunwork website uploads\2026-12-24` on this PC; the
    company's folder was only read. Two vanity pictures were trimmed
    at the right edge on the copies (Claude Code's decision: the edge
    showed a toilet). Nothing of it is in the repository.
  - **How:** a separate Edge window with a throwaway profile; the
    owner signed in themselves (09:04 PHT); Claude Code clicked. The
    signed-in tab was never reloaded; the owner's own browsers,
    backend and website were not touched or restarted.
  - **Uploaded and saved as a draft (09:05:52–09:07:45 PHT), a save
    after each place, every one "Photos saved":** the six service
    tiles with 8, 3, 3, 3, 4 and 4 pictures (the tile's own photo and
    its further pictures, each with a description); the further
    services Interior Design, Renovation and Interior Fit-out with one
    picture each ("2D & 3D Design Layout and Visualization" keeps its
    labelled sample: no fitting picture exists); the six material
    close-ups with 3, 2, 2, 2, 2 and 2 pictures. 41 uploads from the
    40 copies (one countertop picture serves Countertops and Quartz).
    The backend turned each into WebP without camera or location
    details, as for every upload. Until the publish the public
    content was unchanged (compared).
  - **Preview (09:11 PHT):** Preview & publish listed one row,
    "Photos" ("The photos of every section go live together:
    Services, Materials."); the preview was looked at on screenshots:
    every tile with its own picture and the fine lines of its set,
    the three further services with their pictures, the fourth with
    its sample label, the materials board with "1 / 3 · Next
    close-up"; ten of ten pictures loaded.
  - **Published at 09:12:07 PHT** with the page's "Publish all
    photos" button; its question named "Goes live: Services,
    Materials." and nothing else; the page answered "Photos
    published: Services, Materials."
  - **Checked right after, without a login:** the other eight
    documents and every other photo field (Home slides and cards, the
    Home video, About, Process, Reviews, Contact) are byte for byte as
    before; the Photos document now has the 13 W4 fields; every place
    holds the planned picture and description; all 42 pictures the
    published Photos document names (the 41 new ones and the one
    About photo that was there before) answer 200 as WebP without
    camera details (8.5 MB together). The development site as a
    visitor sees it (hidden test browser, reading only, desktop and
    phone width): six sets ("8 photos", "3 photos", …), no sample
    label on any service tile or material close-up, three further
    services with their own picture and one sample, the full-screen
    view opens on a set (8 thumbnails, the description as caption), a
    close-up steps on a click, no sideways overflow, no page error.
    The Overview of Website Management says "Everything is published"
    and "14 photos to replace" (29 before).
  - **Afterwards:** signed out, the test window closed through its
    own control port, its throwaway profile deleted; the look-only
    preview on port 5188 stopped (no longer needed).
  - **Claude Code's decisions (the owner can overrule each in Website
    Management):** which picture leads each set and their order; every
    description (plain words for what the picture shows, no shop or
    client names); the part kept in view on five pictures; the two
    trimmed copies; one picture used in two places; publishing right
    after the preview looked as intended.
  - **Open, said to the owner before the "go" and again after:** the
    pictures show clients' homes and shops, and the clients'
    agreement is not confirmed (the four pictures on "Official /
    Store Installations" most clearly); the Renovation and Interior
    Fit-out pictures show team members, one also a client's
    belongings; the material close-ups were matched to the material
    names by eye, so the company should confirm each; "Public" means
    this PC's development site (nothing is deployed).
  - **Left on the live system:** the published pictures and their 41
    files in the private bucket `website-photos`. The sample photos
    they replaced are still in the code and in the page's history.
- **Not verified:** replacing, reordering or removing a further
  picture on the live system; restore and discard with the new
  fields; a non-admin staff member; a real phone, Safari, Firefox; the
  look with reduced motion; a screen reader.
- **Rule from here:** never remove, replace, reorder or re-describe
  the published pictures without the owner asking. A push was not
  asked.

## Services full-screen view fixed; Home video replaced; three commercial projects saved as drafts — 2026-12-24 (afternoon); the Home video PUBLISHED at the owner's request (15:21 PHT); the three projects saved as drafts, then PUBLISHED at the owner's request (18:54–18:55 PHT, see "Three commercial projects published"); the code change committed in `46cab0f`

The owner's brief of the afternoon ("Asset Integration, Services
Gallery Improvement & Three Commercial Projects") asked for: a review
of a new folder with three shop projects, the two video assignments
(a company reel as the Home background, the kickoff footage behind
Process), a fix for service photos that "appear cropped" when
clicked, and the Projects, Services and Website Management side of
it, with a stop before any database change and no unapproved project
content published. Decisions:
[PROJECT_DECISIONS.md](PROJECT_DECISIONS.md), "Asset integration:
decisions of 2026-12-24 (afternoon)".

### Service photos cut off full screen: cause and fix

- **Cause (measured, not guessed):** in the full-screen view
  (`src/site/PhotoViewer.jsx`, shared by the Services sets and the
  project page) the picture sat in a grid row that sized itself to
  its content, so the picture's "at most the frame's height" had
  nothing to measure against. A wide picture fitted by its width; a
  tall or square one kept its full height, ran past the frame and was
  cut at the bottom, worst on a laptop-height window.
- **Fix (`src/styles/site.css` only):** the view's picture row takes
  the height that is left (`minmax(0, 1fr)`), the frame stretches to
  it, and the picture is laid inside it whole (`object-fit: contain`,
  never stretched, never cropped). On a low window (under 760 px
  high) the bars, the caption and the row of small pictures take less
  room so the picture itself stays large. No component changed; the
  caption still comes from the same entry as the picture, so the two
  cannot drift apart.
- **Checked:** a look-only measurement of every picture of the six
  service sets (25 pictures) full screen at 1707×860, 1366×650,
  1280×600 and 390×844: each picture lies whole inside its frame,
  keeps its own proportions, and its caption is the description of
  that picture; two screenshots looked at (laptop, phone). `npm run
  lint` exit 0; `node --test src shared tools/website-sql
  tools/shared-db` 399/399; `npm run check:browser` 617/617 (25 +
  245 + 21 + 66 + 123 + 70 + 37 + 30), no problems.
- **Not verified:** the project page's full-screen view was not
  measured again on its own (same component, same rules; its browser
  checks pass); a real phone, Safari, Firefox.

### Review of the three shop projects (recommendations, outside the repository)

- The new folder holds 9 progress pictures and 4 videos; the
  professional pictures of the three shops were already among the
  company's 2025 and 2026 folders. Claude Code's review page (which
  pictures belong to which project, the proposed cover and order, the
  videos and their usable parts, what not to publish, with the
  original file names and folders) is a local page beside the earlier
  asset review, outside this public repository, and is not published.
- **Found:** all 9 progress pictures show the matcha shop being
  built, so that project can carry a Build Journey; neither of the
  other two has footage that clearly supports a before/after or a
  journey, so none was forced. One video shows a board with a
  person's name: that part is not to be used.
- The three business names, their captions and locations are the
  owner's. Until the projects are published they are not written in
  this public repository ("a pilates studio, a matcha shop, a café").

### Home video replaced and published — 2026-12-24, 15:21 PHT

- **Asked by the owner** (the afternoon brief; then "all good" to the
  question naming the action). Done in a separate Edge window the
  owner signed in to; the signed-in tab was never reloaded.
- **The clip:** a 12.6-second silent cut from the company's reel of
  the second day on a site (five parts, rooms only, nobody in view);
  one shot is trimmed at its right edge, where a removed fixture
  stood. Made with `ffmpeg` into a new folder outside the
  repository; the company's file is untouched.
- **Rehearsed first on the fake API** (upload, save, preview,
  publish), then on the live system: uploaded in Home → "Photos &
  video" (the backend cleaned it to 1600×900, 13 s), description
  "Empty rooms with tall windows on the second day of a renovation",
  caption "On site, day two", "Photos saved"; the public content was
  unchanged by the draft; the preview showed it muted and looping.
- **Published at 15:21:56 PHT** with "Publish all photos" (its
  question named "Goes live: Home." and nothing else).
- **Checked right after, without a login:** the other eight documents
  and every other photo field are unchanged; the new video answers in
  parts as `video/mp4` (1.6 MB) and its still picture 200; the
  earlier kickoff clip and its still picture answer 404. As a visitor
  on the development site (hidden test browser, 1440×900 and
  390×844): the hero plays the new clip muted and looping with its
  caption, the hero text stays readable, no sideways overflow, no
  page error. The photos remain the fallback.
- **Left in private Storage:** the earlier kickoff clip and one first
  upload of this cut (before the edge was trimmed; never published).
  Replaced files are never deleted.
- **Rule:** never remove or replace the published video without the
  owner asking.

### Three commercial projects saved as drafts — 2026-12-24, 15:23–15:24 PHT (nothing published)

- **Asked by the owner** (same question, "all good just make the
  [studio picture] with the logo be the cover photo"). Created through
  the Projects page in the same signed-in window, after a full
  rehearsal of one of them on the fake API.
- **What exists now:** three more project records with their pictures
  (2400 px copies of the company's files, uploaded one at a time; 8,
  11 and 9 pictures), each with a saved Website draft: public title,
  category, general location, a short text built from the owner's
  caption (emoji left out, wording kept), the chosen pictures and the
  cover (for the studio the picture with its logo, as the owner
  asked). The matcha shop's draft also has a Build Journey (Plan, On
  site, Turnover from its progress pictures, a description each, the
  switch on); two of its progress pictures are uploaded but not on
  the website draft. Each page answered "Draft saved. Nothing is
  public yet." and shows "Draft · not published"; the three previews
  were looked at.
- **Checked:** after each, the public project list still holds only
  the one project published on 2026-12-15. The window was then signed
  out and closed and its throwaway profile deleted.
- **Internal details:** status Completed, no dates (none are
  confirmed), no customer link; the year is empty.
- **Rule:** the three drafts are published only when the owner asks.
  (The owner asked that evening; see "Three commercial projects
  published".)

### Claude Code's decisions (the owner can overrule each)

- Which parts of the reel make the Home clip, the trimmed edge, the
  caption and the description.
- The cover and order of each project's pictures (the studio's cover
  as the owner asked), the wording that joins the owner's caption
  with the location, and leaving emoji out of website text.
- A Build Journey only for the project whose pictures show it.
- Status Completed without dates for all three; the public text of
  the studio keeps the owner's "Opening soon".
- The business names stay out of this repository until the projects
  are published.

### Open, said to the owner

- The clients' agreement to show their shops; the year and scope of
  each project; whether "Opening soon" is still right when the studio
  is published; the collaborator's credit as the owner supplied it.
- One work-in-progress video was matched to the café by eye.

### Not done (each needs a database change the owner has to approve first)

- **Process:** the kickoff clip is cut (7.9 s, only shots of the team
  in the black uniform) but not on the website: only Home has a place
  for a video.
- **Home cards 2 to 4 chosen in Website Management**, **several team
  pictures on About**, **project videos played on a click** and **a
  caption per project picture**.

## Highlights of the first screen, a video behind Process, more team pictures (W5) — built and tested on this PC (2026-12-24, afternoon and evening); database script W5 applied on the shared database (2026-12-24, 17:56 PHT); committed on `arvin` (`eb919ad`), not pushed; the Process video PUBLISHED through the page at the owner's request (2026-12-24, 18:05 PHT)

**Why.** The owner's requests of that afternoon: the kickoff footage
behind Process (the asset brief: "Process background only"), "on the
website management there should be an option where u can choose the
2,3,4 that u can feature and they can only feature what is inside", and
a place for the staff pictures ("we do not need to mention their name
and position and sentences about them"). Asked to go on, the owner
answered "just approve and do what u think is best" (2026-12-24): that
covered building it; **it does not cover running the script on the
shared database, uploading anything or publishing**.

- **What visitors get.**
  - **Home, highlights 2 to 4** (`src/pages/Home.jsx`,
    `heroHighlights` in `src/site/siteLogic.js`): the places after the
    big heading show the highlights chosen in Website Management first
    (a published project or a service tile), then the newest published
    projects, then the service tiles in order, never one twice. A
    chosen project that is no longer published, or a tile that is gone,
    is skipped and the place is filled. A service highlight shows the
    tile's first picture, name and text and "See the service →", which
    scrolls to that tile. The three old Home cards (their texts and
    photos) are no longer shown; they stay in the stored documents.
    While a highlight is on screen the large photo's caption in the
    corner is hidden (it read like the highlight's name); its "Sample
    photo" label stays.
  - **Process:** a published video plays behind the section, muted,
    looping, only while on screen, held for visitors who ask for less
    motion and with "Save-Data"; a caption and a Pause button sit at the
    top right, just below the fixed top bar, ending on the page column
    (moved there on 2026-12-24 after the first live look, see "Process
    video published through the page"). Without a video, or if it
    cannot play, the section photo shows as before.
  - **About, the team frame:** the team photo and up to 7 further
    pictures in one frame (the same picture set as a service tile;
    opens full screen). With one picture it is as before.
- **Rules** (`shared/websiteContentSpec.js`), all optional: `home.highlights`
  (0 to 3 entries `{ kind: 'project' | 'service', ref }`; a project by
  its public address, a service tile by its place 1 to 6),
  `photos.process_video` (one video spot, like `home_video`) and
  `photos.about_team_more` (0 to 7 photo spots). No size limit changes
  (the fullest Photos document is 25381 of 32768 bytes). Content stored
  without them stays valid; a save leaves a new field out while the
  stored draft lacks it and nothing was chosen (`contentToSave`).
- **Website Management.** Home → "Highlights" replaces "Cards": Add,
  then a list of only what the website has (published projects and the
  service tiles; a taken one is greyed out; a pick that is no longer on
  the website is named so). Process → the opening part has a video
  spot beside the photo. About → Team: "More pictures" under the team
  photo (several files at once; each needs a description; the help
  asks for no names or positions). The Overview counts 27 photos to
  replace now (the three card photos are no longer shown). A save the
  database refuses names only the later fields it changes
  (`laterFieldsRefusal`, e.g. "You changed the highlights of the first
  screen: the database may not have that update yet.").
- **Backend:** no backend file changed; `photoIdsOf` and `videoIdsOf`
  walk every list, so a published Process video or team picture is
  served by the existing public routes and a draft one is not.
- **On the live system:** until 17:56 PHT on 2026-12-24 the shared
  database did not have W5, and a highlight, a Process video or a team
  picture was refused there with that plain message. **Since the script
  ran (see "Shared stage for W5" below) they can be saved there.**
  The Process video is published since 18:05 PHT (see "Process video
  published through the page" below); no highlight and no team
  picture has been saved. Before the run, looked at
  on this PC's development site with the real published content
  (hidden test browser, look only, about 17:15 PHT, 1440 and 390 px):
  highlights Valle Verde Residence, Modular Kitchen, Closet, each with
  its published picture; the Home video plays; Process shows its
  photo; no page error, no sideways scrolling.
- **Database script (approved by the owner and applied on the shared
  database on 2026-12-24, 17:56 PHT; both files are final: never edit
  or regenerate them, and never change `w5-inputs.json`; a later change
  of the rules needs a new, separately reviewed and approved migration;
  the header inside both files still reads "PROPOSED / NOT APPROVED":
  they were applied exactly as pinned, so that text stays; the rollback
  has never run there and needs its own approval):** `backend/sql/w5_website_highlights_video_team.sql`
  (SHA-256 `1defec52abcf51bd415a1312ae470d012e7d4a35030a8986fa03bdb2f722871d`,
  963 lines, final `COMMIT` on line 963) and
  `w5_website_highlights_video_team_rollback.sql` (`ee9a8a71…6fe7`,
  717 lines), generated by `node tools/website-sql/build-w5.mjs` from
  `tools/website-sql/w5-inputs.json` and pieces of the W3 generator
  (`build-w2/3/4/5.mjs --check`: every file up to date; the W2, W3 and
  W4 files byte for byte as pinned). Like W4 it changes three things
  and **no stored row**: the CHECK constraint
  `website_versions_fields_check` (3 more names), the validator
  `braunwork_private.website_validate_content` (the three optional
  fields; every other rule as in W4; md5 `d3108b45…` → `b2a3c7e5…`)
  and `public.website_save_draft` (the longer Home and Photos field
  lists; `821ce3ae…` → `b0467049…`; replaced acting as its owner role
  through a temporary membership and a temporary CREATE on schema
  public, both removed in the same transaction). No table, column,
  role, grant, policy or other function. It runs only on the exact W4
  state and refuses a second run. The rollback puts the W4 state back
  and refuses while any stored version uses a new field.
- **Runner:** P28 (readiness, the existing checks, dry run) and P29
  (`COMMIT`, a look from outside, the existing checks, the W5 rules
  asked read-only: 13 accepted, 15 refused), `--from=P28`;
  `tools/shared-db/sql/w5_snapshot.sql`, `verify_w5.sql`; structure
  after it in the rehearsals `51ed2302…a80931`
  (`LOCAL_EXPECTED.afterW5`; 9 export lines replaced by 9).
  `build-w4.test.mjs` and `rehearse-w4.mjs` now check against the
  frozen W4 rules.

### Tests performed (this PC only; fake API; throwaway containers with fake data)

- Frontend, shared and tools: 415/415. Backend: 488/488 (no backend
  file changed). Lint, build and `git diff --check` clean.
- Browser checks: 648/648 (Website 276): highlights
  picker (only what the website has, an empty pick blocks saving),
  preview and publish of a chosen highlight, the public hero card and
  "See the service", the caption hidden beside a highlight; the
  Process video uploaded, saved, previewed, published, served and
  playing; two team pictures as a set; on an older database each new
  field refused with its plain message and kept in the form.
- `rehearse-w5.mjs` 103/103 (dry run, apply, second run refused,
  rollback to a byte-equal structure, rollback refused once a new
  field is stored; database rules equal the JavaScript rules on 580
  cases); `stack-check-w5.mjs` 65/65 (real backend code through
  PostgREST, real `sharp` and `ffmpeg`: draft video, poster and team
  pictures 404, published 200, byte ranges 206); the runner
  `--rehearsal --auto-go --from=P28 --backup` and a full chain from
  P8 to P29: every phase as expected, `afterW5` the same on two
  containers. Containers and network removed. Not rerun against a
  database: `rehearse-w4.mjs` after its change (database-free run and
  lint only).

### Shared stage for W5, 2026-12-24, 17:54–17:57 PHT: PASS

`node tools/shared-db/apply.mjs --from=P28` in a console window the
owner typed into. Asked with the script explained, the owner answered
"okay, continue" and pasted the connection string themselves.

- **P0:** the same database as after the W4 stage (structure
  `f66326cf…d0a03ab800`, roles unchanged); backup saved (31 tables);
  nothing waiting or locked. Row counts differ from the morning only by
  the day's own work (project drafts, website publishing).
- **P28:** readiness and the existing checks as expected (the two
  expected refusals of the morning); dry run 0 errors, `ROLLBACK`
  (2.2 s); the W5 snapshot, the structure export and every row count
  unchanged afterwards.
- **P29:** `COMMIT` at about 17:56:29 PHT (2.1 s). Only the field-name
  rule (the three new names) and the text of the two functions changed
  (md5 `b2a3c7e5…`, `b0467049…`; owner and rights as before); every
  other function, table, role, membership, schema right, the nine
  published documents and all 31 tables' rows unchanged. The existing
  checks passed and were rolled back; the W5 rules asked read-only: 13
  accepted, exactly the 15 expected refusals, the rights as designed
  (only the service role saves). 9 export lines replaced by 9; roles
  export unchanged. Shared structure after W5:
  `6ca24ac9…3e1f90a15e` (differs from the rehearsed `51ed2302…` in the
  same two known lines, compared line by line).
- **Right after, through the owner's running backend (look only):** the
  content route answers with the nine documents, no new field stored
  yet; an unknown photo and video 404; the admin routes 401.
- A second run is refused by the readiness check and needs the owner's
  new approval anyway.

### Process video published through the page, 2026-12-24, 18:04–18:05 PHT: PASS

The owner asked: "yes, upload the Process clip and publish it". Done by
Claude Code in a separate Edge window (its own temporary private
profile) that the owner signed in to; Claude Code never saw the password
or the session, and signed out and closed the window afterwards
(18:06 PHT).

- **Uploaded** in Process → the opening part → Background video: the
  7.9-second cut of the kickoff footage with only the team in the black
  uniform (arriving at a unit, measuring the rooms, taking out an old
  door; no readable name), from `Documents\Braunwork website
  uploads\2026-12-24 videos` on this PC, outside the repository. The
  backend cleaned it in about 12 s to 1600 × 900, 8 s, no sound
  (1.9 MB). Description "The team in black uniforms arriving at a unit,
  measuring the rooms and taking out an old door", caption "Kickoff
  day". Saved as a draft (18:04:47); the public content unchanged by
  the draft.
- **Previewed:** the Photos row named only Process; the preview played
  the clip behind the section, muted and looping, with "Kickoff day"
  and "Pause video".
- **Published at 18:05:03 PHT** with "Publish all photos"; the question
  said "Goes live: Process." (the script would have cancelled on any
  other answer). Afterwards the eight other documents and every other
  photo field are unchanged; only `process_video` changed. Without a
  login the video answers 206 `video/mp4` in parts and its still
  picture 200.
- **The public page** (hidden test browser, look only, 1440 and 390
  px): the clip plays behind Process, muted and looping, no sample
  label, no page error, no sideways scrolling.
- **Found and fixed:** the caption and Pause button sat 21 px below
  the section's top. A visitor who clicks "Process" in the menu lands
  with that top under the fixed top bar (85 px, 65 px from 900 px
  down), so the button was hidden there. It now sits just below the
  bar (101 px and 77 px from the section's top) and ends on the page
  column (`src/styles/site.css`, W5 rules). Measured at 1440, 1180,
  1024, 901, 900, 768 and 390 px: below the bar, on the column's right
  edge, over no text. After the move: build and browser checks 648/648 (public 25, Website 276, staff 21, projects 66, portfolio 123, customers 70, dashboard 37, settings 30). Committed in `8398636` and pushed.

### Decisions that were Claude Code's (the owner can overrule each)

- The Process video's description and caption ("Kickoff day"); neither
  names a person or a position.
- The caption and Pause button of the Process video sit just below the
  fixed top bar, on the page column.
- A highlight names a published project by its public address and a
  service tile by its place; the website fills empty or stale places
  itself, so the first screen never shows a hole.
- The three old Home cards are retired (kept in storage, not shown)
  instead of becoming a fourth kind of highlight.
- The large photo's caption is hidden beside a highlight.
- Team pictures need a description; no names or positions.
- A link between projects and service tiles is left for later: no
  project besides Valle Verde is published, and the tiles match the
  project categories only in part.
- Project videos played on a click and a caption per project picture
  are a later, separate script (P5).

### Not done, not verified

- Choosing highlights: a live change, only when the owner asks.
  (The team pictures were published at the owner's request at 19:35
  PHT; see "Team pictures published".)
- A real phone, Safari, Firefox.

### Three commercial projects published, 2026-12-24, 18:54–18:55 PHT: PASS

The owner asked: "i just wanna see and publish the 3 new projects
urself". Done by Claude Code in a separate Edge window (its own
temporary private profile) that the owner signed in to; Claude Code
never saw the password or the session, and signed out and closed the
window afterwards (18:55 PHT).

- **Before:** each project's Website tab read "Draft · not published"
  with nothing left to do; the drafts were unchanged since 15:23–15:24
  PHT (the studio's cover is the picture with its logo sign, as the
  owner asked).
- **Published** with the tab's Publish button, one after another:
  "Joie" at 18:54:42 (`/portfolio/joie`, 9 gallery photos), "Matcha
  Mama" at 18:54:56 (`/portfolio/matcha-mama`, 7 gallery photos and
  its Build Journey) and "Azure Form Pilates Studio" at 18:55:11
  (`/portfolio/azure-form-pilates-studio`, 8 gallery photos). Each
  question said how many gallery photos go public; each page answered
  "Published. The project is on the public website now."
- **Checked without a login:** each public address answers 200 and
  every photo it names 200; the public list holds the four published
  projects (the three, then Valle Verde Residence).
- **The public pages** (hidden test browser, look only, 1440 and 390
  px): the first screen's places 2 to 4 show the three projects (no
  highlight is chosen, so the newest published projects fill them);
  the Projects section shows all four; the home Build Journey shows
  Matcha Mama with its three descriptions and "View project" instead
  of the samples; the three project pages (studio 12, Matcha Mama 17,
  Joie 13 images, the page's own included) show no broken picture, no
  sideways scrolling, no page error and no internal text.
- **No code, database script or setting changed.** "Public" means
  this PC's development site (nothing is deployed).

Decision that was Claude Code's (the owner can overrule it): the order
of publishing (Joie, Matcha Mama, then the studio), which makes the
studio the newest and so the first of the three on the home page.

Still open, known to the owner: the clients' agreement to show their
shops; the year and scope of each project; whether "Opening soon" in
the studio's text is still right.

### Team pictures published, 2026-12-24, 19:28–19:36 PHT: PASS

The owner first asked why not every team picture in the company's
folder can be used (the frame holds 1 + 7; most show readable name
stickers, some a board with other names; many are near repeats), then
"yes, blur the name stickers and show me", then "yes, publish your
suggested team pictures and replace the current one". Done by Claude
Code in a separate Edge window (its own temporary private profile)
that the owner signed in to; Claude Code never saw the password or the
session, and signed out and closed the window afterwards (19:36 PHT).

- **The pictures:** the stickers were not blurred in the end (a blur
  left grey patches) but retouched away on copies: each sticker
  filled with the shirt fabric beside it; the welcome board in the
  group photo (another company's and the venue's names) made blank.
  Checked at full size, no name readable. Originals untouched in
  `Downloads\Braunwork`; the copies in `Documents\Braunwork website
  uploads\2026-12-24 team` (the versions with names in a subfolder
  marked not for the website), outside the repository.
- **Before:** Preview & publish said "Nothing to publish: the saved
  drafts match the website." (no one else's photo change waiting).
- **About → Team → Team photo:** the earlier picture (description
  "Team Building"; readable name stickers and the welcome board)
  replaced with the retouched group photo, 2048 × 1365, description
  "The team at the team-building day". More pictures, in this order:
  the team lifting a teammate during a cheer; a team member taking out
  an old door frame on site; part of the team together; a team member
  chiselling along a wall on site; teammates together; teammates
  laughing; the Braunwork logo on a team uniform on site. Saved as a
  draft (19:35:30 PHT, "Photos saved"); the public content unchanged
  by the draft. A first try at the further pictures failed on a wrong
  file path in Claude Code's script ("This file is empty.", nothing
  sent, nothing saved); fixed and redone.
- **Previewed:** the Photos row named only About; the preview showed
  the new group photo with "8 photos".
- **Published at 19:35:58 PHT** with "Publish all photos"; the
  question said "Goes live: About." (the script would have cancelled
  on any other answer). Afterwards the eight other documents and the
  other About spots are unchanged; only `about` (its team spot) and
  `about_team_more` changed. Without a login all 8 pictures answer 200
  `image/webp`; the earlier picture answers 404. Its file stays in the
  private bucket (replaced files are never deleted).
- **The public About page** (hidden test browser, look only, 1440 and
  390 px): "Meet the Team" shows the new group photo with "8
  photos", no sample label, no sideways scrolling, no page error.
- **No code, database script or setting changed.** "Public" means
  this PC's development site (nothing is deployed).

Decisions that were Claude Code's (the owner can overrule each): the
retouch instead of a blur; which group photo leads; the order
(team-building and on-site pictures taking turns); every description
(none names a person or a position); leaving out four prepared
pictures (two close-ups of single teammates and two more group
pictures) because only 7 further pictures fit.

### Matcha Mama's Build Journey renewed; stages renamed "Bare shell" and "Build-out", 2026-12-24, 20:06–20:45 PHT: PASS

The owner asked: "find better build journey for the matcha mama, it
should be like the bare bones construction picture not the people, it
should be the building and add a before and after, take a look at the
video i sent on the folder, u can cut it and and maybe change the terms
instead of plan and site, to make sure it fits what is going on, give
me suggestion first". Claude Code showed a suggestion on a local page
outside the repository (20:06 PHT); the owner answered "yes, go ahead
and prepare it for preview", and after the preview "yes, publish it
and commit to arvin and push".

- **Code (the names only):** the first two stages are called "Bare
  shell" and "Build-out" instead of "Plan" and "On site", on the
  public site (`journeyStageText` in `src/site/journey.js`, with new
  standard sentences: "The empty space, before anything is built." and
  "Walls, floors, lights and fittings going in on site.") and on the
  Website tab's card (`journeyRows` in `src/admin/projectWebsite.js`,
  texts in `ProjectWebsite.jsx` and `WebsiteManagement.jsx`); the
  refusal text in `shared/projectWebsiteSpec.js`; the tests and
  `tools/browser-checks/drive-portfolio.mjs` follow. The stored keys
  stay `plan` and `site`: **no database change**, no SQL file
  touched (none carries a stage name). The home page's samples use
  the new names too.
- **Tests (this PC):** frontend, shared and tools 415/415; backend
  488/488; lint clean; browser checks all passed (648: 25 + 276 + 21
  + 66 + 123 + 70 + 37 + 30; a first run found two old "Plan" texts
  in the Portfolio driver, fixed, then the full run passed).
- **Pictures:** the company's Matcha Mama film (67 s, in the
  company's folder, read only) shows the same back wall bare (0:08,
  red laser lines on the boards) and finished (0:46, menu board,
  shelves, counter); the two frames line up. Frames saved at full
  size (1080 × 608) and the bare-ceiling photo copied, all into
  `Documents\Braunwork website uploads\2026-12-24 projects\matcha\journey`,
  outside the repository; originals untouched.
- **Draft (20:41 PHT,** in a separate Edge window the owner signed in
  to; Claude Code never saw the password or the session): Bare shell
  = the bare ceiling, uploaded on the card; Build-out = the project's
  fit-out photo with nobody in view (photo 11); Turnover = the shop
  front (photo 1, also the cover); Before and After = the two film
  frames, uploaded on the card (first live use of the card's upload).
  Descriptions: "Bare ceiling boards, patched and wired, before any
  finish goes on." / "Tiles, pendant lights and the arched shelf in
  place; the counter is arriving." / "The finished shop front at
  Greenhills Promenade." / "The back wall: laser lines on bare boards,
  then the menu board, shelves and counter." The two earlier stage
  pictures (people at work) were unticked by the page itself, so they
  left the website draft; they stay in the project's photos. Draft
  saved 20:41:55 PHT; the public answer was unchanged by it. The
  preview (stages and the Before / After slider) was looked at by
  Claude Code and left open for the owner.
- **Published at 20:43 PHT** with "Publish changes" (question:
  "The public page is replaced with the saved draft."). Afterwards
  the public answer has the new journey (switch on, the four
  descriptions); all 11 of its photos answer 200 without a login; the
  two earlier stage pictures answer 404.
- **Public pages** (hidden test browser, look only, 1440 and 390 px):
  `/portfolio/matcha-mama` and the home Build Journey show "Bare
  shell, Build-out, Turnover, Before / After" with the new pictures,
  no sample label, no sideways scrolling, no page error. Signed out
  and the window closed at 20:45 PHT.
- "Public" means this PC's development site (nothing is deployed).

Decisions that were Claude Code's (the owner approved the suggestion
and can overrule each): the two names; which photo goes where; the
two film frames (8.5 s and 46.0 s, chosen because they line up; a
sharper frame at 7.9 s belongs to the previous shot); every
description. Known trade-offs, said to the owner: the film frames are
softer than the photos at full screen; the After frame also appears
in the gallery (an After photo always does); playing the film itself
on the page needs the later database step for project videos (P5).
Open: the client's agreement to show the shop (as for the other
published projects).

### Matcha Mama's Build Journey: the bare corner with the worker retouched out, and a same-corner Before / After, 2026-12-24, 20:55–21:22 PHT: PASS

After the 20:43 publish the owner wrote: "wait S05: bare corner, lines
up with S01, but a worker is in it i think this is a better since it
matches the before and after really well they had the same angle, bro
just remove the worker on it if u can manipulate it, this is better
than the bare and before u use"; after the preview: "yes, publish it
and commit to arvin and push".

- **Checked first:** the rules allow one picture as both a stage and
  Before (only the three stages must differ, and Before from After).
  Neither the finished photos nor the 67-second film show that corner
  from the same spot, so the fit-out photo (S01) is the only "after".
- **The picture:** the original of S05 (1215 × 810) was found among
  the company's files by comparing them with the review copy (SSIM
  0.978; the others 0.15–0.30) and copied, untouched, into
  `Documents\Braunwork website uploads\2026-12-24 projects\matcha\journey\s05-work`
  as `S05-original-WITH-WORKER-not-for-the-website.jpg`. On a copy,
  the worker, his tools, the pencil marks and his shadow were filled
  in with LaMa (an inpainting model, Apache-2.0, run on this PC in a
  scratch folder; nothing was sent anywhere); the scaffold rail in
  front of him was put back from the original and a faint orange
  tint on it neutralised. Looked at at 200 % and full size.
- **Lined up:** the cleaned S05 moved onto S01 with an affine fit on
  four hand-picked points (the tile wall's two top corners, the
  electrical panel's corners; all within 2 px; an automatic fit had
  locked onto the wrong tile columns), then both cropped to the
  shared area at 3:2 (1136 × 757): `bare-shell-and-before-S05-retouched.jpg`
  and `after-S01-same-corner.jpg`.
- **Draft (21:10–21:11 PHT,** in a separate Edge window the owner
  signed in to; Claude Code never saw the password or the session):
  Bare shell = the cleaned picture, uploaded on the card (photo 15);
  Before = the same photo 15, chosen in the picker; After = the
  matching crop, uploaded on the card (photo 16); Build-out = S01 and
  Turnover = the shop front, unchanged. The previous Bare shell and
  Before left the website draft by themselves; the previous After
  (a film frame) was unticked by hand. Descriptions: "Bare boards and
  scaffolding in the corner, before any finish goes on." / "Pendant
  lights, the arched shelf and the menu board in place; the counter
  is arriving." / "The finished shop front at Greenhills Promenade."
  (unchanged) / "The same corner from the same spot: bare boards
  first, then the lights, shelf and menu board." Draft saved 21:11:04
  PHT; the public answer was unchanged by it; the preview (stages and
  the slider) looked at by Claude Code and left open for the owner.
- **Published at 21:21 PHT** with "Publish changes". Afterwards the
  public answer has the new journey; its 10 photos answer 200 without
  a login; the ceiling picture and both film frames answer 404 (their
  files stay in the project's photos).
- **Public pages** (hidden test browser, look only, 1440 and 390 px):
  `/portfolio/matcha-mama` and the home Build Journey show the four
  entries with the new pictures and texts, no sample label, no
  sideways scrolling, no page error. Signed out and the window closed
  at 21:22 PHT.
- **No code, database script or setting changed.** "Public" means
  this PC's development site (nothing is deployed).

Decisions that were Claude Code's (the owner can overrule each): the
retouch method and how much was removed (the shadow and pencil marks
too); the alignment and the 3:2 crop of both pictures; the new
Bare shell, Build-out and Before / After descriptions (the tiles were
already up in the bare picture, so Build-out no longer names them);
unticking the film's After frame so it does not stay in the gallery.

### Matcha Mama's Build Journey: After is now the Turnover photo, 2026-12-24, 21:57–22:00 PHT: PASS

The owner wrote: "bro the after image for the matcha mama should be
the turnover". Claude Code said beforehand what it would do, including
pressing "Publish changes" after the preview.

- **Change (21:57 PHT,** in a separate Edge window the owner signed in
  to; Claude Code never saw the password or the session): After = the
  shop front (photo 1, also Turnover and the cover), chosen in the
  picker; the matching crop of S01 (photo 16) unticked so it leaves
  the gallery; the Before / After description "From bare boards and
  scaffolding to the finished shop." Bare shell, Build-out, Turnover,
  Before and the other three descriptions unchanged. A first run of
  the script stopped on its own check before any change (the Turnover
  picture had not loaded yet); it was made to wait and run again.
- **Draft saved, then the preview looked at:** Before = the retouched
  bare corner, After = the finished shop, the new description shown;
  the public answer was unchanged by the draft.
- **Published at 21:57:48 PHT** with "Publish changes". Afterwards the
  public answer has `after` = the shop front and the new description;
  the 9 photos it names answer 200 without a login; the S01 crop
  answers 404 (its file stays in the project's photos).
- **Public pages** (hidden test browser, look only, 1440 and 390 px):
  `/portfolio/matcha-mama` and the home Build Journey show the four
  entries with the new description, no sample label, no sideways
  scrolling, no page error. Signed out and the window closed at about
  21:59 PHT.
- **No code, database script or setting changed.** "Public" means
  this PC's development site (nothing is deployed).

Decisions that were Claude Code's (the owner can overrule each): the
new Before / After description; unticking the S01 crop from the
gallery. Trade-off the owner chose: the slider now wipes between two
different views (the bare corner and the shop front), not one spot.

## Project films (P5): "Watch the film" on a project's page — built and tested on this PC (2026-12-24, night); database script P5 applied on the shared database (2026-12-25, about 01:23 PHT); the films of Joie, Azure Form Pilates Studio and Matcha Mama PUBLISHED at the owner's request (2026-12-25, 02:39–02:40 PHT); committed on `arvin` (`6b6b2b2`) and pushed (02:46 PHT); the pale Close bar in the admin Preview fixed (about 03:00 PHT)

The owner asked where the company's project videos should go and then
"yes, build the Watch the film for the projects", for the three
published commercial projects only ("just do the video for the 3
products"; the Mall of Asia condo is left out for now). Decisions:
`PROJECT_DECISIONS.md`, "Project films (P5): decisions of
2026-12-24/25".

### What was built

- **Rules** (`shared/projectWebsiteSpec.js`): an optional ninth public
  field `video` = exactly `{ id, seconds }` (a lowercase uuid; whole
  seconds 1 to 600); absent when there is no film.
- **Admin** (`src/admin/ProjectWebsite.jsx`, `projectWebsite.js`,
  `projects.js`, `projectsApi.js`, the new `useProjectFilmUrls.js`,
  `src/styles/admin.css`): a "Film" card on a project's Website tab
  with "Upload film" (the upload is cleaned at once and becomes the
  draft's film), "Upload another film" and "Remove from the website";
  the card shows the film's first picture and its length; the Preview
  plays it. Saving and publishing work as before.
- **Public** (`src/components/PortfolioProjectView.jsx`,
  `src/pages/PortfolioProject.jsx`, `src/data/portfolio.js`, the new
  `src/site/FilmViewer.jsx`, `src/styles/site.css`): the film is the
  first tile after the cover ("Watch the film" and its length); a
  click opens it full screen, without sound; it plays only once opened
  and stops when closed; an upright film stays upright and whole. The
  public project list does not carry films.
- **Backend** (the new `backend/services/projectFilms.js`;
  `websiteVideos.js` takes its limits as options and can remove a
  file; `projectStore.js`, `routes/projects.js`,
  `routes/portfolioPublic.js`, `portfolioStore.js`, `server.js`):
  upload `POST /api/admin/projects/:projectId/films` (administrators
  and project editors; cleaned with `ffmpeg`: no sound, H.264, at most
  1600 px wide and tall, a still picture; up to 120 s, 100 MB per
  upload, 40 MB stored, 10 films per project), the card's and the
  preview's `GET …/films/:filmId` and `…/poster` (signed-in staff),
  and the public `GET /api/website/project-videos/:id` and `…/poster`
  (byte ranges), only while a published copy names the film. The
  files live in the private bucket `project-videos`, created private
  by the backend on the first upload. Every database call uses the
  signed-in person's own token. On a database without P5 the backend
  answers 400 `FILM_NOT_READY` with a plain message.
- **Fixed on the way:** `filmCount` used a count-only request, which
  supabase-js reports as "0, no error" when the table does not exist
  (PostgREST's bodiless 404 is read as "no content"); on a database
  without P5 an upload then answered 503 instead of `FILM_NOT_READY`.
  It now reads the ids. Found by the stack check.
- **Database script P5** (`backend/sql/p5_project_films.sql`, SHA-256
  `4bd4250e0f9eb96bda8907959bd312e86d6cdb2009bb11f051fca061c8e338e0`,
  final `COMMIT` on line 638; rollback
  `p5_project_films_rollback.sql`, `4df3b46e…cbda9`): a new table
  `public.project_videos` (RLS enabled and forced; two policies for
  `authenticated`: active staff see, administrators and project
  editors add; SELECT and INSERT on six columns for `authenticated`
  only; nothing for `anon`, `service_role` or
  `braunwork_function_owner`; no change or removal for anyone) and the
  text of `braunwork_private.project_website_stamp()` (md5
  `33a56a90…` → `7909b7ea…`: a draft's film must be one of the
  project's own, with the same length). No stored row changes. The
  rollback works only while no film was uploaded.
- **Runner** (`tools/shared-db/apply.mjs`): phases P30 and P31
  (`--from=P30`), `tools/shared-db/sql/films_snapshot.sql` and
  `verify_films.sql`; `LOCAL_EXPECTED.afterFilms` `7bd54f97…6cdda7a`.
- **Tools:** `tools/projects-sql/rehearse-p5.mjs`,
  `tools/projects-sql/stack-check-p5.mjs`,
  `shared/projectFilmSql.test.js`; browser checks with a synthetic
  upright test film (`tools/browser-checks/fixtures/sample-video-upright.mp4`
  and its picture).

### Tests performed (this PC only; fake API; throwaway containers with fake data)

- Backend: 497/497. Frontend, shared and tools
  (`node --test src shared tools/website-sql tools/shared-db`):
  428/428, including the runner's own tests (78/78) and the SQL-rules
  comparison (4/4). Lint, build and `git diff --check` clean.
- Browser checks: 669/669 (Portfolio 144), including upload, save,
  preview, publish and removal of a film, and an upright film whole
  and upright at 1440 and 390 px.
- `rehearse-p5.mjs` 56/56; `stack-check-p5.mjs` 37/37 (real routes,
  store and `ffmpeg` through PostgREST); the runner
  `--rehearsal --auto-go --from=P30`, twice (once with `--backup`),
  every phase as expected, the structure after it `7bd54f97…` both
  times. Container, network and password file removed.

### Shared stage for P5, 2026-12-25, 00:28–01:24 PHT: PASS

`node tools/shared-db/apply.mjs --from=P30` in a console window the
owner typed into. The owner answered "yes, open the window and run the
film database change" and pasted the connection string themselves.

- **P0 (00:28):** the same database as after the W5 stage (structure
  `6ca24ac9…3e1f90a15e`, roles `2616c78e…` unchanged); backup saved.
  The runner then waited until 01:21 PHT for the go, because Claude
  Code noticed the finished P0 only when the owner asked "what now".
- **P30 (01:22):** readiness as expected (the P4 function text, no
  film table, 5 drafts and 4 published copies, none with a film); the
  existing checks passed; dry run 0 errors, `ROLLBACK` (2.5 s); the
  snapshot, the structure export and every row unchanged.
- **P31:** `COMMIT` at about 01:23 PHT (2.3 s). Only the new table and
  the one function's text changed (md5 `7909b7ea…`); every other
  object and all rows unchanged (5 drafts, 4 published, 0 films). The
  existing checks passed; the film checks with the real administrator
  and staff member passed (exactly the 15 expected refusals); both
  rolled back. 2 export lines replaced by 156; roles export unchanged.
  Shared structure after P5: `1db0ea74…265226d8` (differs from the
  rehearsed `7bd54f97…` in the same two known lines, compared line by
  line).
- **Right after, through the owner's running backend (look only):**
  the public content route and the project list answer as before; an
  unknown film answers 404; the admin routes 401.

### Films uploaded and published, 2026-12-25, 02:27–02:41 PHT: PASS

- **Cuts** (copies; the company's videos in `Downloads\Braunwork`
  untouched; in `Documents\Braunwork website uploads\2026-12-25 films`,
  outside the repository, sound removed; a local review page in
  `Documents\Braunwork asset review\films.html`): Matcha Mama 1:05
  wide (the company's own film from the bare site to the finished
  shop, only the logo card cut; the team in uniform shows, no name
  readable); Joie 0:21 upright (only the logo card cut; no people);
  Azure Form Pilates Studio 0:16 upright (only the building and the
  empty studio).
- **Uploaded and saved as drafts** (the owner's "yes, open the window
  and upload the 3 films as drafts"; in a separate Edge window the
  owner signed in to at 02:27 PHT; Claude Code never saw the password
  or the session): Joie 02:27–02:28 (cleaned in 13 s), Azure Form
  02:28 (10 s), Matcha Mama 02:28–02:29 (20 s). The first upload
  created the private bucket `project-videos` on the real Storage.
  After each save the public answer was unchanged (no film). Each
  Preview: the tile, then the film playing whole and without sound.
- **Published** (the owner's "yes, publish the 3 films and commit to
  arvin") with "Publish changes": Joie 02:39:46, Azure Form 02:39:59,
  Matcha Mama 02:40:07 PHT. Afterwards each public answer has the
  film and is otherwise unchanged; the film answers 206 in parts and
  its picture 200 without a login; the public list never mentions a
  film and keeps its earlier order (Matcha Mama, Azure Form, Joie,
  Valle Verde).
- **Public pages** (hidden test browser, look only, 1440 and 390 px):
  each of the three pages shows "Watch the film" and its length; the
  film opens, plays, stays inside the screen (upright ones upright)
  and closes; no broken picture, no sideways scrolling, nothing
  internal, no page error. Signed out and the window closed at 02:41
  PHT.
- "Public" means this PC's development site (nothing is deployed).

### Decisions that were Claude Code's (the owner can overrule each)

The cuts; the order of publishing; leaving Matcha Mama's tile picture
as the film's first frame (the bare site, a little dark next to the
photos).

### Not done, not verified

- In the admin Preview only, the film viewer's top bar was light and
  its Close button pale (the public page's is dark and clear). **Fixed
  on 2026-12-25 (about 03:00 PHT, at the owner's request):** the
  preview's own bar rule (`.adm-ps-preview .bar` in
  `src/styles/admin.css`) also reached the bar of the film and photo
  viewers inside the preview; it is now `.adm-ps-preview > .bar`. A
  new browser check measures the "Close" contrast in both viewers in
  the preview: with the old rule it failed (1.1 : 1, light on light),
  with the fix all browser checks pass (671/671; Portfolio 146). No
  backend, database or public-page change.
- Not verified: a staff member with project access uploading a film;
  replacing or removing a published film on the live system; a real
  phone, Safari, Firefox; a production host with `ffmpeg`.
- The clients' agreement to show the films is not confirmed (as for
  their photos). The Mall of Asia condo is parked.

## One-line place names in the first screen's strip; About and Contact pictures replaced — 2026-12-25 (early morning); the two pictures PUBLISHED through the page at the owner's request (03:48 PHT); the code change not committed yet

- **The owner's request (screenshot of the strip under the first
  screen):** "fix 2 and 3 no matter how long the text it should be one
  line so it is easy for the eyes. also about braunwork background
  replace the sample image with our actual project and also on the
  contact replace the background with our service photos".
- **Strip (code, this PC):** a card's number and a project's place
  stay on one line. `StripNumber` in `src/pages/Home.jsx` shows the
  longest form of the place that fits: the whole place, else its last
  parts (`placeNames` in `src/site/siteLogic.js`: "Bonifacio High
  Street, BGC, Taguig City" → "BGC, Taguig City" → "Taguig City");
  hidden copies of each form measure what fits, and a line that is
  still too long ends in "…" (`src/styles/site.css`, `.s1 .hero .chp
  .n`, letter spacing .12em instead of .16em there). The whole place
  is on the card itself and in the tooltip. Seen in a hidden test
  browser: at 1440 px "02 · Greenhills Promenade, San Juan City", "03
  · BGC, Taguig City", "04 · BGC, Taguig City"; at 1280 px "02 · San
  Juan City"; at 390 px only the number (as before); every label one
  line, nothing wider than the window. Tests: frontend, shared and
  tools 320/320 (new test for `placeNames`); lint clean; browser
  checks 671/671 (25 + 276 + 21 + 66 + 146 + 70 + 37 + 30).
- **Pictures (Claude Code's choices, shown to the owner as previews on
  the real pages first; the owner answered "yes, open the window and
  publish both pictures"):**
  - About → "Main photo" (the picture at the top of the About page,
    the labelled sample house front until then): Joie's arched mirrors
    in the fluted walnut wall (picture code C042), on a copy trimmed
    to 4:5 so the shop's menu board at the right edge is gone (the
    shop's wall lettering still shows faintly, reversed, in one
    mirror); description "Arched mirrors set into a fluted walnut
    wall, lit by globe lights"; part to keep in view: top (so a phone
    keeps the arches).
  - Contact → "Background photo" (the labelled sample dark kitchen
    until then): the arched kitchen of the Modular Kitchen set, seen
    from the end of the island (B046; not B042, which is the tile's
    own picture and would show twice on the page); no description
    (decorative, as before).
  - Upload copies in `Documents\Braunwork website uploads\2026-12-25
    about-contact` on this PC, outside the repository; the company's
    folder was only read.
- **How:** a separate Edge window with a throwaway profile; the owner
  signed in themselves (03:47 PHT); Claude Code clicked. Preview &
  publish listed nothing before the change. Uploaded and saved as a
  draft (03:47:47–03:47:59 PHT, "Photos saved" after each); the public
  content unchanged by the draft (compared); the preview looked at
  (About and Contact); **published at 03:48:41 PHT** with "Publish all
  photos" after its question named "Goes live: About, Contact." and
  nothing else. Signed out, window closed 03:48:56 PHT.
- **Checked right after, without a login:** the other eight documents
  unchanged; of the photo fields only `about` and `contact` changed,
  and in `about` only the first place; both new pictures answer 200 as
  WebP; the public About page and Contact section (1440 and 390 px)
  show them, without the "Sample" label, no page errors. The replaced
  sample photos are built into the code and stay there as the
  fallback.
- **Open:** the client's agreement for the Joie picture, as for its
  other published photos. "Public" means this PC's development site.
  The About page's second photo (the first core value panel) and the
  Vision background are still labelled samples or project photos.
- **Admin pages (code, this PC; the owner's "change any sample photos
  on the admin page as well"):** the sign-in page and the Dashboard's
  welcome card showed two built-in samples (the house front and the
  dark kitchen), which are exactly the samples of two website photo
  places. They now show what the website shows there
  (`src/admin/PublishedPicture.jsx`): the sign-in page the About
  page's top picture, the Dashboard the Contact background, each the
  photo published through Website Management, else the labelled
  sample; nothing appears until the website's content has answered, so
  the sample does not flash up first. No company picture is in the
  code. Seen on the live sign-in page (hidden test browser): the
  arched-mirror picture, no "Sample" label. The Dashboard was not seen
  live (it needs a sign-in); the browser checks cover it against the
  fake API (new check: the picture loads and is labelled only while it
  is a sample). Tests: frontend and shared 320/320, lint clean,
  browser checks 672/672 (Dashboard 38).

## Valle Verde's photos replaced by the originals; the first screen's highlights pinned — 2026-12-25 (afternoon); PUBLISHED through the page at the owner's request (Home 14:01:55, Valle Verde 14:02:31 PHT)

- **Found first:** while matching the company profile (2026, the PDF)
  with the company's photo folders (a review page outside the
  repository, `Documents\Braunwork asset review\project-matches.html`;
  it names clients and is never published), the original files of
  every picture on Valle Verde's four profile pages turned up in the
  2024 folders 8 and 9 (1280 px, the full frame; the published
  pictures were 537 to 1066 px cut-outs from the PDF). The owner:
  "yes, swap the Valle Verde photos for the originals".
- **How:** a separate Edge window with a throwaway profile; the owner
  signed in themselves; Claude Code clicked. The seven originals that
  match the seven website pictures were copied unchanged into
  `Documents\Braunwork website uploads\2026-12-25 valle-verde` (the
  company's folder only read) and uploaded to the project one at a
  time in the website's order (13:54 PHT, photos 10 to 16); on the
  Website tab photos 1 to 7 unticked and 10 to 16 ticked, so the order
  and the cover (the same kitchen view) stay as they were; draft saved
  13:55 PHT; preview looked at.
- **The order of the projects:** none of the published projects has a
  year, so the public list is ordered by the time of publishing, and
  "Publish changes" cannot be used on a project whose draft equals its
  published copy (so the other three could not simply be published
  again). Publishing Valle Verde would have put it into the first
  screen's strip and pushed Joie out. The owner chose: "publish Valle
  Verde and pin the three as highlights, joie should still be the the
  first screen highlights".
- **Highlights:** Website Management → Home → Highlights: Matcha Mama,
  Azure Form Pilates Studio, Joie (in that order). Preview & publish
  listed nothing before the change; draft saved 14:01:23 PHT; preview
  looked at; **Home published at 14:01:55 PHT**. Without a login
  afterwards: only `home.highlights` changed.
- **Valle Verde published at 14:02:31 PHT** ("Publish changes").
  Without a login afterwards: the seven new pictures answer 200 (1280
  px, one 1280 × 960 and one 960 × 1280); the seven cut-outs answer
  404 (they stay in the project's internal photos); title, category,
  location, text and every other field unchanged; the public list now
  starts with Valle Verde (shown as "Featured project" in the Projects
  section), then Matcha Mama, Azure Form, Joie. In a hidden test
  browser at 1440 and 390 px: the first screen's places 2 to 4 still
  read Matcha Mama, Azure Form Pilates Studio, Joie; the project page
  shows the new pictures; no page errors, nothing wider than the
  window. Signed out and the window closed afterwards.
- **Open:** the client's agreement to show the photos, the year and
  the scope (unchanged). The originals are the size the company's
  files have (1280 px, looks like phone-shared copies); camera
  originals, if the company has them, would be sharper still.
  "Public" means this PC's development site.

## Two residences published: North Susana and Shangri-La Place — 2026-12-25 (afternoon); PUBLISHED through the page at the owner's request (14:12:27 and 14:12:37 PHT)

- **Why:** after the matching of the company profile with the
  company's photo folders (the review page outside the repository),
  the owner asked to publish two residences as projects, naming them
  by their clients' family names as the profile does; those names
  stay in the internal records only, never in public text or in this
  repository.
- **Where everything comes from:** the photos are the company's own
  files from the 2024 folders 12 (North Susana) and 14 (Shangri-La
  Place), copied unchanged into
  `Documents\Braunwork website uploads\2026-12-25 projects\north-susana`
  and `...\shangri-la-place` (the company's folder only read). The
  places, the kind of work and the studios credited (Studio Mara,
  Hurray Design) come from the profile pages.
- **How:** in the separate Edge window the owner had signed in to
  (Claude Code clicked): New project → internal record (Modular
  Cabinetry, Completed, no dates, the location, the source in the
  internal notes) → the photos uploaded one at a time → Website tab:
  public title, category, general location, description, every photo
  ticked, the first one as cover → draft saved (14:10–14:11 PHT) →
  preview looked at → "Publish": Shangri-La Place at 14:12:27, North
  Susana at 14:12:37 PHT, so North Susana leads the list.
- **Claude Code's choices:** titles by place instead of family names
  ("North Susana Residence", "Shangri-La Place Residence"); which
  photos, their order and the covers; the descriptions (only what the
  photos show, plus the profile's place and studio); category Modular
  Cabinetry; the general locations "North Susana, Quezon City" and
  "Mandaluyong City". B042 (already a Services picture) left out;
  B046 (the Contact background) kept as North Susana's fifth photo;
  B055 and B061 are also service pictures.
- **Checked without a login afterwards:** the public list reads
  North Susana, Shangri-La Place, Valle Verde, Matcha Mama, Azure Form
  Pilates Studio, Joie; both project answers 200 with only the public
  fields, the cover is the first photo, the year empty; no family
  name, source note, picture code or internal word in any public
  answer; all 14 photos 200, WebP, no camera details (North Susana 5 ×
  2400 × 1600; Shangri-La Place 8 × 1800 × 2400 and one 960 × 1280);
  the highlights unchanged. In a hidden test browser at 1440 and 390
  px: the first screen's places 2 to 4 still Matcha Mama, Azure Form,
  Joie; the Projects section lists the six in that order with North
  Susana as "Featured project"; both project pages load, nothing wider
  than the window, no broken picture, no page errors. Signed out and
  the window closed afterwards (14:15 PHT).
- **Open:** the clients' agreement to show their homes, the year.
  The photos are the size of the company's files. "Public" means this
  PC's development site.

## 48 more matched projects published — 2026-12-25 (afternoon); PUBLISHED through the page at the owner's request (14:57–15:04 PHT)

- **Why:** the owner asked "publish the other matched projects from
  the review page" (the local matching review of the company profile
  and the photo folders). Claude Code first proposed holding four
  projects whose only photo is small; the owner answered "add the 4
  held projects too".
- **What:** every other matched project that has photos: 39 homes,
  the two Viro Homes exhibit units at Worldbex 2026, two White Coat
  Manila fit-outs, an office pantry, an office, two shops and an
  exhibition booth; 48 project records (Completed, no dates) with 167
  photos, each with a published Website copy. The 16 projects of the
  profile with no photos in the folders stay out.
- **Photos:** the company's own files (the company's folder only
  read). Copies in
  `Documents\Braunwork website uploads\2026-12-25 projects\<address>`:
  114 copied unchanged, 48 made smaller or saved as plain JPEG (at
  most 2400 px, the backend's own limit) and five trimmed: a person at
  the right edge of one kitchen photo, and the printed label strip on
  the four office photos. Left out: near-duplicate
  shots, photos showing personal belongings (a safe, a child's artwork,
  awards, a messy desk), photos with people (setup crew and visitors at
  the booth, workers in one house), a photo dominated by a painting,
  and every photo the review page marked "please confirm".
- **Titles and text (Claude Code's choices):** titles by place or
  property ("Three Salcedo Place Residence", "The Dune House"), by the
  work where two projects share a place ("Casa Milan Kitchen", "Casa
  Milan Walk-in Closet", "Capitol Commons Media Wall"), and businesses
  by the names the profile uses ("Orient Star, Mitsukoshi BGC", "PCMC
  Studio Office"). No client's family name anywhere public; homes of
  publicly known clients get only the city as location, and one of
  them does not credit its design studio. Descriptions say only what
  the photos show, plus the profile's place and studio credits (Green
  IDEAS, Hurray Design). Category Modular Cabinetry for homes and the
  exhibit units, Office / Store Installation for the rest. No year,
  so the order stays the publishing order.
- **How:** a separate Edge window the owner signed in to; Claude Code
  drove it with scripts that searched for each exact internal name
  before creating (no project created twice), uploaded one photo at a
  time under the backend's upload limit (120 per 10 minutes), saved
  every draft (14:40–14:56 PHT) and then published from the weakest to
  the strongest (14:57:41–15:04:21 PHT), so the strongest leads. One
  publishing start stopped before anything happened (the Website tab
  had not loaded yet); fixed with a wait and started again.
- **Checked without a login afterwards:** the public list has 54
  projects in exactly the planned order: the 48 (led by "Three Salcedo
  Place Residence", the "Featured project"), then North Susana,
  Shangri-La Place, Valle Verde, Matcha Mama, Azure Form, Joie; each of
  the 48 answers 200 with only the public fields, the planned title,
  text, location and category, the cover first, no year, no journey,
  no film; all 167 photos answer 200 as WebP without camera details
  (long edge 863 to 2400 px, median 1600); no client name word from
  the profile (38 checked), picture code, source note or internal word
  in any of the 54 project answers or the list; the highlights
  unchanged (Matcha Mama, Azure Form, Joie). In a hidden test browser
  at 1440 and 390 px: the first screen's places 2 to 4 unchanged; the
  Projects row lists the 54 in that order; three project pages load
  with nothing wider than the window, no broken picture, no page
  errors. Signed out and the window closed (15:06 PHT).
- **Worth knowing:** the Projects row now holds 54 projects, so the
  three shops and the three residences published earlier sit at its
  end (the first screen still shows the shops). Fourteen projects have
  a single photo and 43 of the 167 photos are about 1000 px on their
  long side (mostly 2023), so those look softer on a large screen. Real years from the company would let the
  site order the projects by year.
- **Open:** the clients' agreement (homes, shops, offices, the exhibit
  units), the years. "Public" means this PC's development site.

## Services, Materials and the team on pages of their own — built and tested on this PC (2026-12-25, evening); 12 of the recommended photos PUBLISHED at the owner's request (19:02 PHT); committed and pushed (`d4790c5`, 19:11 PHT)

The owner's brief "Services & Materials Redesign, 81 Unmatched Photos &
Meet the Team Storytelling" (2026-12-25): a click on a service or a
material should open its own presentation instead of a collection of
pictures; Meet the Team becomes a story of its own; one consistent way to
show photos; review the 81 unmatched company photos; explain any database
change separately first. Decisions are in `PROJECT_DECISIONS.md` only
where the owner made one; the choices below are Claude Code's.

**The layout below was replaced the same night** at the owner's request
(level rows instead of photos left and right in turn, one frame for the
home tiles): see "Services, Materials and the team made clean and
level". The rest of this section still holds.

### What was built (code only)

- **A page per service** (`/services/<name>`, `src/pages/ServicePage.jsx`):
  the number, the title, the description, "Request a consultation" (the
  inquiry form with the service filled in), the count and the first
  picture in its own shape; then the further pictures laid out by shape
  (a wide one on a row of its own, upright and square ones in pairs,
  left and right in turn; `sheetLayout`), each with its number and its
  description as the caption; the materials; up to six published
  projects whose public text mentions the service (`relatedProjects`,
  topic words per service; Official / Store by the category Commercial
  Installation); the next service with the list of all six; the closing
  band; the full-screen view.
- **A page per material group** (`/materials/<name>`,
  `src/pages/MaterialPage.jsx`): a chapter for each material with
  close-ups (the close-up and its further pictures, sides in turn), the
  materials without photos as a short list, each with "Ask about this
  material"; the other groups; the full-screen view. A close-up without a
  description of its own (one is not required) is described by its
  material's name.
- **The team's page** (`/about/team`, `src/pages/TeamPage.jsx`): the
  team's label, title and text, the team photo, the further team pictures
  with their descriptions, the four core values (the "For our team"
  texts), a way back to About. No names, positions or new sentences: only
  text already in Website Management.
- **Home page:** each service tile shows its first picture in a frame of
  its shape (wide 4:3, square 1:1, upright 4:5 as before), "N photos"
  when there are more, and "See the service →"; the frame with arrows
  (`src/site/PictureStack.jsx`) is removed. The tile under a shorter one
  moves up into the room it leaves (`tilePulls`, three and two columns),
  so no hole opens under a wide photo. An open material group ends
  with "See all <group> →". **Fixed:** choosing a material without a
  close-up left the previous material's close-up open on the board under
  the new name; now no close-up stays open. **About page:** the team part
  shows the team photo and "Meet the team →" with the count.
- **Big titles** are made small enough for their longest word to fit
  whole ("Entertainment" broke in two before; `longestWord`).
- **Footer:** a service name that matches one of the six services leads
  to that service's page (any other name to the Services section).
- **Shared pieces:** `src/site/detailPages.js` (addresses, shapes, the
  layout of a sheet, related projects, title size; with tests; its first
  lines are the photo rules), `useDetailContent.js`, `DetailParts.jsx`,
  `ClosingBand.jsx` (moved out of the About page),
  `src/components/siteContentReadyContext.js` (the site's content has
  finished loading, so a page never says "not found" while the built-in
  content is still shown). "Request a consultation" and "Ask about this
  material" also work from these pages: the choice waits up to 60 s for
  the home page's form.
- **Photo rules:** a page of its own never crops a photo; it is made
  smaller only to stay within about the window's height; full screen
  shows the whole photo; the description is the caption; a tile on the
  home page crops gently within a frame of the photo's shape.
- **Admin:** only help texts changed (the tile, the further pictures of a
  service, of a material and of the team, the consultation link). The
  admin's pictures of the sections show the new tiles and team part.
- No backend file, SQL, stored content, permission, setting or published
  picture changed. It works with the Photos document as it is (W5).

### Image-click findings

The full-screen view itself was right (each picture with its own
description). What was wrong: wide photos were cut to an upright frame on
the tiles; the wrong close-up stayed open (fixed above); close-ups had no
caption or full-screen view (the material pages have both now); the four
further services cannot be opened (they have one photo and no
description: needs the database change below).

### The 81 unmatched photos (review)

Review page outside the repository:
`Documents\Braunwork asset review\unmatched-81\index.html`. 28
recommended (12 fit places that exist today, 3 after the company confirms
the material, 13 need the database change), 3 already on the website, 50
left out (people, personal belongings, clutter, unfinished work, near
duplicates, too small).

### Tests performed (this PC only; fake API in a browser; the owner's dev site read without a login)

- Frontend, shared and tools: `node --test src shared tools/website-sql tools/shared-db`
  438/438 (new: 9 tests in `src/site/detailPages.test.js`; the admin
  test now also looks in `src/site` for the public class names).
- `npm run lint` clean; `npm run build` passed; `git diff --check` clean.
- `npm run check:browser` (fake API): 684/684, all 8 suites (Public
  Contact and Footer 25, Website 288, Staff 21, Projects 66, Portfolio
  146, Customers 70, Dashboard 38, Settings 30). The Website suite's old
  checks of the picture frame were replaced by checks of the tile, the
  service's page (order, captions, sample label, no cropping, full
  screen), the material group's page, the team's page, "Request a
  consultation" and "Ask about this material" (the form gets the choice,
  once; never sent), at 1440 and 390 px. A first run had 5 wrong
  expectations in the new checks (the test data has no team photo; one
  check read an old help text), corrected; no page defect.
- The owner's running dev site, public pages only, no login, nothing
  saved: the home page, About and the 11 new pages at 1440, 1024, 820
  and 390 px: 46 photos per width, every photo in its own shape, every
  caption its photo's description, no sideways scrolling, no script
  errors. The 46 photo–caption pairs were looked at one by one on
  contact sheets: no wrong pair (one photo, the white top from the
  corner, is on the Countertops page and under Quartz with two different
  descriptions; the material names were matched by eye on 2026-12-24 and
  still need the company's confirmation). The home tiles: 60 px between
  tiles in every column at 1440 (three columns) and 960 (two).
- Backend tests not run: no backend file changed.

### 12 photos published (2026-12-25, 19:00–19:06 PHT, at the owner's request)

The owner answered "yes, upload and publish the 12 photos" (the 12 that
fit places that exist today). Done in a separate Edge window the owner
signed in to (Claude Code never saw the password or the session):

- Upload copies (re-encoded JPEG, same size as the originals, which are
  at most 1500 px; the originals in `Downloads\Braunwork` were only
  read and are unchanged) in `Documents\Braunwork website
  uploads\2026-12-25 services`, outside the repository.
- Before: Preview & publish said "Nothing to publish: the saved drafts
  match the website", so the publish carried nothing else.
- Services → each tile → "More pictures", added AFTER the pictures each
  service already had (their order and descriptions unchanged), a draft
  saved after each service (19:01–19:02): Closet A127, B037, A150, A151,
  A096 (now 8 pictures, the most a service holds); Vanity B035 (4);
  Entertainment Cabinet B070 (4); Countertops A108, A111, A072 (7);
  Official / Store Installations B071, C040 (6). Order and descriptions
  as on the review page, except A072, described as "Island with its top
  folding down to the floor" (the photo shows one end only). No
  description names a client, a shop or a person.
- Preview: the tiles showed 8, 8, 4, 4, 7 and 6 photos; the Photos row
  said "Goes live: Services." **Published at 19:02:45 PHT** ("Photos
  published: Services.").
- Checked without a login right after: every other document and every
  other photo field unchanged; in the five lists the earlier pictures
  unchanged and in order, the 12 new ones after them with the planned
  descriptions; all 12 answer 200 as WebP without camera details. The
  five service pages at 1440 and 390 px: 29 pictures each width, every
  one in its own shape, every caption its picture's description, no
  sideways scrolling, no script errors; the Closet page looked at by eye.
  The window was signed out and closed (19:06).
- Open: the clients' agreement (homes and offices, as for the other
  company pictures); "Public" means this PC's development site.

### Not done, not verified

- The other 16 recommended photos are not uploaded: 3 wait for the
  company to name the material (A005, A059, A104), 13 need the database
  change (more picture places, hardware pictures, pages for the further
  services): built and tested on this PC that night as W6 (next
  section); its script is on the shared database since 20:39 PHT,
  and 12 of the 13 are published since 21:34 PHT (A046 held back; see
  "12 photos published in the new places").
- Not seen on a real phone, Safari or Firefox; the pages render in the
  browser (no link previews per page).
- Committed and pushed: `d4790c5` (19:11 PHT).

## More places for the website's own pictures and words (W6) — built and tested on this PC (2026-12-25, night); SQL applied on the shared database (2026-12-25, about 20:39 PHT); committed and pushed (`068008d`, 20:45 PHT); 12 photos PUBLISHED in the new places at the owner's request (21:34 PHT)

The owner answered "yes, build and test the database change on this
PC" to the proposal for the 13 waiting photos (more picture places per
service, pictures of a material group such as the hardware, pages for
the further services). That covers building and testing on this PC,
with throwaway containers only. The run on the shared database came
with the owner's separate "yes, open the window and run the database
change" (see "Shared stage for W6" below). The choices below are
Claude Code's.

### What was built

- **Rules** (`shared/websiteContentSpec.js`; every new field is
  optional, so stored content without them stays valid):
  - `photos.services_more_1..6`: 0 to 15 further pictures (16 per
    service; were 7, so 8);
  - `services.other_descriptions`: one short description per further
    service, by its place in the list of further services (exactly 8
    places, one line each, up to 300 characters, empty allowed);
  - `photos.materials_group_1..6`: 0 to 6 pictures of a material group
    as a whole, by the group's place (for example hinges and drawer
    systems for Hardware & Accessories);
  - `photos.services_other_more_1..8`: 0 to 5 further pictures of a
    further service, after its own photo;
  - the Photos document's size limit 65536 bytes (was 32768); the
    Services limit stays 8192.
  New exports: `websiteGroupPhotos`, `websiteGroupPhotosField`,
  `websiteOtherServiceMore`, `websiteOtherServiceMoreField`,
  `websiteOtherDescriptionMax`.
- **Website Management:** Services → Tiles: "More pictures 0 / 15";
  Services → Other services → a further service: a "Description" box
  and "More pictures" (up to 5) under its photo; Materials → Material
  groups → a group: "Pictures" (up to 6, counted from 1). Every such
  picture needs a description. Removing or moving a further service or
  a group moves its description and pictures with it. On a database
  without W6, a save that uses the new places is refused with a plain
  message naming them (`laterFieldsRefusal`); other saves work.
- **Public website:** a further service with a description or further
  pictures gets a page of its own at `/services/<name>`, numbered after
  the six (07 to 10) and listed after them in the services list on every
  service page; the footer's name for it leads there. One with neither
  keeps "Request a consultation", and its address says "Service not
  found" (`furtherSlugs`, `furtherHasPage` in `src/site/detailPages.js`;
  `useFurtherServices`, `useServicePages` in
  `src/site/useDetailContent.js`). On the home row a further service
  with a page shows "See the service →" and, with more than one picture,
  "N photos". A material group's page shows the group's own pictures
  first, numbered from 1, then the close-ups numbered after them; the
  count line adds "· N photographs"; one full-screen view for all.
  The pictures are spaced and divided like a chapter (`.dm-ps` in
  `src/styles/site.css`).
- **Database script (approved by the owner and applied on the shared
  database on 2026-12-25, so both files are final now: never edit or
  regenerate them, and never change `w6-inputs.json`; the rollback has
  never run there and needs its own approval; the header inside still
  reads "PROPOSED / NOT APPROVED": they were applied exactly as pinned,
  so that text stays):** `backend/sql/w6_website_more_places.sql` (SHA-256
  `917af934e0b35ae006331943c367ed3616968cd28ae2cb02667ccf01a65924c4`,
  1040 lines, final `COMMIT` on line 1040) and its rollback
  `w6_website_more_places_rollback.sql` (`c6ba0650…7215a`, 767 lines),
  generated by `node tools/website-sql/build-w6.mjs` from
  `tools/website-sql/w6-inputs.json` (with `rules-widening.mjs`). Like
  W4 and W5 it changes three things and no stored row: the CHECK
  constraint `website_versions_fields_check` (the new field names), the
  validator `braunwork_private.website_validate_content` (md5
  `b2a3c7e5…` → `d5e39a4b…`) and `public.website_save_draft` (the longer
  field lists; md5 `b0467049…` → `d5c1306b…`; replaced acting as its
  owner role through a temporary membership and a temporary CREATE on
  schema public, both removed in the same transaction). No table,
  column, row, role, grant, policy or other function. It runs only on
  the exact W5 state and refuses a second run. The rollback puts the W5
  state back and refuses while any stored version uses a new field,
  holds more than 7 further pictures for a service, or is above the
  earlier Photos limit. The applied W2–W5 files stay byte for byte as
  pinned (`build-w2.mjs` to `build-w5.mjs --check`);
  `build-w4.test.mjs` and `build-w5.test.mjs` now accept rules that
  are the same or wider.
- **Runner:** P32 (readiness, the existing checks, dry run) and P33
  (`COMMIT`, a look from outside, the existing checks, the W6 rules
  asked read-only: 15 contents accepted, exactly 15 refused),
  `--from=P32`; `tools/shared-db/sql/w6_snapshot.sql`, `verify_w6.sql`;
  structure after it in the rehearsals `1bb1d88d…bea61706`
  (`LOCAL_EXPECTED.afterW6`; 9 export lines replaced by 9).

### Tests performed (this PC only; fake API; throwaway containers with fake data)

- A throwaway container brought from the baseline through P8 to P31
  with the runner (every phase as expected, every structure equal to
  the locally tested state), then:
- `node tools/website-sql/stack-check-w6.mjs before` (the W5 state):
  30/30. The real backend code through PostgREST keeps working, and
  the website's refusal message names the new places.
- `node tools/website-sql/rehearse-w6.mjs`: 120/120. Dry run, apply,
  second run refused, rollback (structure back byte for byte), second
  rollback refused, apply again; each of the rollback's three refusals
  step by step; only the backend's own login may save; 22 refused
  Services contents and 23 refused Photos contents; the size limits to
  the byte (Services 8192 accepted, 8193 refused; Photos 65536 and
  65537); restore and discard; the database's rules equal the
  JavaScript rules on 839 contents (304 accepted, 535 refused), and the
  W5 rules refuse all 261 contents that need W6.
- `node tools/website-sql/stack-check-w6.mjs after`: 65/65 (pictures
  uploaded, saved, published and served; a draft one not served).
- The runner with `--rehearsal --auto-go --from=P32`: a measuring run,
  the W6 rollback in the container, then a clean run with `--backup`:
  P0 equal to the project films state (so the rollback restored it), P32
  and P33 every check as expected, 9 lines replaced by 9, structure
  equal to the locally tested state. Containers and network removed
  afterwards.
- Frontend, shared and tools 457/457; backend 497/497; lint, build
  and `git diff --check` clean.
- Browser checks, in the end 722/722 (Website 326, public 25, staff
  21, projects 66, portfolio 146, customers 70, dashboard 38, settings
  30). The way there, run by run:
  - full run: every other suite passed; Website 310/318. All 8
    failures were in the new checks, from 3 mistakes in them (a text
    document published without opening its preview first, and from
    a tab that does not offer it; the wording of a group's card; a
    selector that also caught the list of material groups) and the
    failures that followed from those;
  - Website alone: 318/319 (a fourth mistake: inside the admin
    preview the link reads "/#contact", as it should); then 319/319;
  - looking at the screenshots found one real flaw: a group's first
    picture touched the line under the page's opening. Fixed in
    `src/styles/site.css` (`.dm-ps`, spaced and divided like a
    chapter); 7 checks added for it and for a group without
    close-ups (Hardware & Accessories); after a fresh build Website
    326/326.
  The new Website checks cover the three new editors; the
  descriptions and pictures saved, previewed and published; a further
  service's page at 1440 and 390 px; one with only a description; one
  with neither; the footer link; a group's pictures before the
  close-ups; a group without close-ups.

### Shared stage for W6, 2026-12-25, 20:35–20:40 PHT: PASS

`node tools/shared-db/apply.mjs --from=P32` in a console window the
owner typed into. Asked with the script explained, the owner answered
"yes, open the window and run the database change" and pasted the
connection string themselves (Claude Code never saw it, and closed the
finished window by its own process number at the end).

- **P0 (20:35 PHT):** the same database as after the P5 stage
  (structure `1db0ea74…265226d8`, roles unchanged); backup saved (32
  tables); nothing waiting or locked, no transaction older than 60 s.
  Row counts as the day's work left them (55 projects, 54 published,
  3 films, 9 website documents).
- **P32 (20:38 PHT):** readiness as expected (W5 there exactly, nothing
  of W6; no stored version uses a new field, more room or the larger
  limit; all 52 stored versions pass the rules); the existing checks as
  expected (the same two expected refusals as in the W4, W5 and P5
  runs); dry run 0 errors, `ROLLBACK` (2.2 s); the W6 snapshot, every
  stored row and the structure and roles exports unchanged afterwards.
- **P33:** `COMMIT` at about 20:39:22 PHT (2.2 s; "committed: yes").
  Only the field-name rule (the new names) and the text of the two
  functions changed (md5 `d5e39a4b…` and `d5c1306b…`, the rehearsed
  ones; owner and rights as before); every other function, table,
  role, membership, schema right, the nine published documents and
  every stored row unchanged. The existing checks passed and were
  rolled back; the W6 rules asked read-only: 15 accepted, exactly the
  15 expected refusals, the size checks as designed, the rights as
  designed (only the service role saves); nothing stored. 9 export
  lines replaced by 9; roles export unchanged. Shared structure after
  W6: `5c4b2a01…2ee84c58` (differs from the rehearsed `1bb1d88d…` in
  the same two known lines, compared line by line). The run ended
  "all phases done" at 20:39:52 PHT, without a recovery report.
- **Right after, through the owner's running backend (look only,
  20:40 PHT):** the content route answers 200 with the nine documents,
  no new field stored yet, the fullest service list holds 7, Photos
  8719 bytes; the admin website routes answer 401; the project list
  200; the development site answers on localhost.
- A second run is refused by the readiness check and needs the owner's
  new approval anyway.

### 12 photos published in the new places (2026-12-25, 21:16–21:37 PHT, at the owner's request)

The owner answered "yes, open the window and upload the 13 photos",
and, after the drafts and the preview, "yes, publish the 12 photos".
Done in a separate Edge window the owner signed in to (Claude Code
never saw the password or the session):

- **Held back: A046** (a white kitchen). On a full-size look it shows a
  handbag on the island, household things on the counters (rice
  cooker, coffee machine, kitchen roll) and a dark blurry shape in the
  window that may be a reflection of a person. The owner was told; it
  goes up only if they still want it.
- Upload copies (JPEG at the originals' size, the two phone photos
  turned upright; A080 trimmed by 6 px a side to remove a thin frame;
  the originals in `Downloads\Braunwork` were only read and are
  unchanged) in `Documents\Braunwork website uploads\2026-12-25
  services-more`, outside the repository.
- Before: Website Management said "Everything is published", so the
  publish carried nothing else.
- Added after the pictures already there (their order and descriptions
  unchanged), a draft saved after each place (21:19): Services → Tiles
  → Modular Kitchen A036, A063, A077, A152, B075, C049 (now 14
  pictures); Closet A079, A082 (10); Services → Other services →
  Interior Fit-out, "More pictures": C046, A080 (3 with its photo);
  Materials → Material groups → Hardware & Accessories, "Pictures":
  A049, B015. Descriptions as on the review page, except C049,
  "Compact wood-grain kitchenette beside the door" (the photo does not
  show that it is the front door). The study wall A080 went under
  Interior Fit-out: Claude Code's choice (the review page left it
  open; it can be moved). No description names a client, a shop or a
  person. No description of a further service was written or stored.
- Preview: the tiles showed 14 and 10 photos, Interior Fit-out "3
  photos" with "See the service"; the Photos row said the photos of
  "Services, Materials" go live together. **Published at 21:34:32
  PHT** ("Photos published: Services, Materials.").
- Checked without a login right after: every other document and every
  other photo field unchanged; the only field names added are
  `services_other_more_3` and `materials_group_4`; in the four lists
  the earlier pictures unchanged and in order, the 12 new ones after
  them with the planned descriptions; all 12 answer 200 as WebP
  without camera details. In a fresh browser at 1440 and 390 px:
  `/services/interior-fit-out` (its own page now, "09", 3
  photographs, no description), `/services/modular-kitchen` (14),
  `/services/closet` (10), `/materials/hardware-and-accessories` ("3
  options · 2 photographs", the two pictures before the options) and
  the home row (Interior Fit-out "3 photos", "See the service"; the
  other three further services unchanged): no broken picture, no
  sideways scrolling, no script errors; the Interior Fit-out and
  Hardware pages looked at by eye. The window was signed out and
  closed (21:37).
- So W6's new places are now used through the real signed-in page on
  the live system: saved, previewed, published and served.
- Open: the clients' agreement (as for the other company pictures);
  Interior Fit-out's page has no description (only the owner's or the
  company's words go there); "Public" means this PC's development
  site.

### Not done, not verified

- A046 is held back (see above); 3 more photos wait for the company's
  material names (A005, A059, A104).
- No further service has a description yet; Interior Design, Renovation
  and "2D & 3D Design Layout and Visualization" keep "Request a
  consultation".
- Not seen on a real phone, Safari or Firefox.
- Committed and pushed: `068008d` (20:45 PHT); the record of the
  publish above: `69655a3` (21:39 PHT).

## Services, Materials and the team made clean and level (2026-12-25, night) — built and tested on this PC; committed and pushed

The owner, after looking at the pages of their own: "bro, i think the
services and meet the team layout is not good at all, i understand what
you are trying to do u want to be creative but i think its too simple
and the picture going on different places does not work for me, it
should be clean professional and premium looking". After looking at the
rebuilt pages on this PC's development site: "yes, update the notes and
commit to arvin and push it". The choices below are Claude Code's
(`PROJECT_DECISIONS.md`, same title).

### What changed (code only)

- **Service pages** (`src/pages/ServicePage.jsx`): the number, title,
  words and "Request a consultation" on the left (columns 1–5), the
  first photo on the right (columns 7–12) in the same upright frame
  (4:5) for every service, framed on its part to keep in view. The
  further photos follow in **level rows that fill the column**
  (`PhotoSheet` in `src/site/DetailParts.jsx`; `photoRows` and
  `rowRule` in `src/site/detailPages.js`): in their order, each
  whole, the photos of a row at one height, chosen together so the rows
  stay close to one height (about three photos of ordinary shape per row
  on a wide screen, two on a tablet). A row that would be higher than
  720 px or the window is made narrower instead of cropping; a photo
  that would be a sliver beside another stands alone; on a phone mostly
  one per row, two of a kind side by side. The sheet is laid out once
  every photo's shape is known (`usePhotoRatios`, `useWidth` in
  `src/site/useDetailContent.js`), so nothing moves afterwards.
- **Next service:** its number, name and count beside its photo in a
  4:5 frame (no dark strip with words over a cropped photo); the list of
  all services under it, each with a small picture.
- **Meet the Team** (`src/pages/TeamPage.jsx`): the group photo across
  the column (at most about the window's height), the further team
  pictures in the same level rows.
- **Material pages** (`src/pages/MaterialPage.jsx`): each chapter with
  its words on the left (sticky) and its photos in level rows from
  column 7, the same line as the opening's list and the list of groups;
  materials without photos as full-width lines; the group's own
  pictures in level rows across the column. The list of groups has a
  small picture per group (a sample photo shows its number instead: too
  small for its Sample label).
- **Home page** (`src/pages/Services.jsx`): the six service tiles in
  one upright frame (4:5) in level rows. Removed: the frames in the
  photo's shape, the tiles moved up into each other's room
  (`tilePulls`) and round 27's stepped middle column (76 px).
- Removed helpers: `tilePulls`, `sheetLayout`, `photoShape`,
  `usePhotoShapes`. Styles in `src/styles/site.css` (the part of the
  pages of their own and the home tiles).
- No backend file, SQL, stored content, permission, setting or published
  picture changed.

### Tests (this PC)

- Frontend, shared and tools 456/456 (the old layout's three tests
  replaced by two for the rows and the row rule); lint; build; browser
  checks 722/722 (Website 326), twice. The photo check of the browser
  checks now also asks that the photos of a row are level; a photo in a
  row must show its whole shape (only a service's opening photo, and the
  team's group photo at the window's height, may be trimmed).
- Looked at as a visitor in a separate headless browser on the owner's
  running development site (no login), with screenshots while scrolling
  at 1440, 1920, 768 and 390 px: Modular Kitchen, Closet, Vanity,
  Official / Store Installations, Interior Fit-out, System Door Fronts,
  Hardware & Accessories, Meet the Team and the home Services tiles; no
  sideways scrolling, no broken picture, no script error, no photo in a
  row cropped (measured: each picture's box against its own shape). The
  admin Website page's picture of the Services section shows the level
  tiles too.

### Not done, not verified

- Not seen on a real phone, Safari or Firefox.

## A service's page shows only that service; the next service and the picture cards made premium (2026-12-25/26, night) — built and tested on this PC; committed and pushed

The owner, with two screenshots of the parts after the photos: "you can
improve this designs because theres a lot of empty space, it looks
hollow, u do not need to fill all the spaces but it should not feel
empty as well and also when a service is clicked remove the materials
and projects because it will be overwhelming, just stick to what is
cliekd, and for the 2 photos i sent, make it look premium … maybe draft
3 designs for each with different formats." Round 28 of the local
mockups (three drafts each, `Documents\Braunwork website mockups\r28.html`,
never published) followed; the owner chose: "the look inside and the
Picture cards / but make both much more better than it is. no need to
show me just use this but improve it make it more visible, appealing to
the eye and much more premium". The details below are Claude Code's
choices (`PROJECT_DECISIONS.md`, same title). No reference sites were
looked at for this round.

### What changed (code only)

- **A service's page** (`src/pages/ServicePage.jsx`): no materials and
  no projects any more; after the photos only the next service, the
  other services and the closing band. Removed: `relatedProjects` and
  `projectTopics` (`src/site/detailPages.js`), the materials list and
  the projects part.
- **Next service ("a look inside"):** on the alternate ground, its
  label "Next service", its number in outline figures (as on each
  service's opening), its name (sized so its longest word fits), its
  words and "See the service →" on the left (columns 1–4); on the right
  a level row of two or three of its first photos, each whole in its
  own shape, the row ending with the column and at most 520 px or the
  window high. Which: `lookPick` in `src/site/detailPages.js` (of the
  first six, always the first, then each later one in order that keeps
  the row at least 0.36 × its width high, up to three; if none does, the
  first two; one photo only when the service has one or two would be a
  thin strip). "+N photos" on the last; the photos lead to the service
  too. On the live content every service shows two or three. On a phone the words come first and the photos are a
  sideways row at one height that starts in the column and runs to the
  screen's edge.
- **Picture cards** (`PictureCards` and `CardsSection` in
  `src/site/DetailParts.jsx`, `cardColumns` in `detailPages.js`):
  "More services" with the Services intro on the right, then one card
  per other service (the page itself left out): its first photo in a
  4:5 frame, its name, and a fine line with its number (gold), its
  count and an arrow, level in every card. Pointing at a card brings
  the photo a little closer, turns the line rose and lets the
  service's own words rise over the photo (only with a mouse).
  Columns (`cardColumns`): three for up to three cards, four for four,
  three for five or six (so the six other services are two rows of
  three, about 413 px wide at 1440), else two even rows; three per row
  on a tablet; a sideways row on a phone. Replaced: the list of all services with
  small pictures (`ServiceIndex`, `IndexThumb`).
- **A material group's page** (`src/pages/MaterialPage.jsx`): "More
  materials" as the same cards (count of options; the names of its
  options over the photo on hover). A group without a photo shows its
  outline number and the names of its options in the frame. Replaced:
  `MaterialIndex`.
- Styles: `src/styles/site.css` (`.dp-nx`, `.dp-hd`, `.dp-cards`;
  the old `.dp-ix`, `.dp-nx .nx`, `.dp-all` and `.dp-pj` rules
  removed). The card's count is `.cn`: `.ct` is the Contact
  section's class.
- No backend file, SQL, stored content, permission, setting or published
  picture changed.

### Tests (this PC)

- Frontend, shared and tools 456/456 (two new tests: `lookPick` and
  `cardColumns`; the related-projects tests removed); lint; build;
  browser checks 729/729 (Website 333).
- Browser checks: new checks for the next service (number, name, link,
  photos whole, level, inside the column; after the last further
  service the first again), the picture cards (every service but the
  page itself, numbered, 4:5 frames, level lines, inside the column),
  the words over a card when pointed at, the material cards, and both
  parts at 390 px (sideways rows that start in the column, no sideways
  scrolling of the page); the band must show at least two photos
  whenever the service has two; the check that a service's page has no
  materials or projects now also refuses links to material pages.
- Looked at as a visitor in a separate headless browser on the owner's
  running development site (no login): at 1440 px the band on all seven
  service pages, the cards on Modular Kitchen and System Door Fronts and
  the words over a card; at 1024 px Modular Kitchen's cards; at 390 px
  Modular Kitchen (Interior Fit-out and System Door Fronts measured
  only). No sideways scrolling, no broken picture, no photo cropped in
  the band (measured), a window resize keeps the band's photos.

### Not done, not verified

- Not seen on a real phone, Safari or Firefox.

## The full-screen view's fixed frame (2026-12-26) — built and tested on this PC; committed and pushed

The owner asked: "for the services when an image is clicked is there no
way the sizes will all be the same?". Claude Code answered that the photos
would have to be cropped for that, and recommended one fixed, visible
frame with each photo whole inside it. The owner: "yes, build the fixed
frame so nothing is cropped but make sure it is not too small or not too
big, show me how big it is first". Shown a sheet of the sizes, the owner
answered "yes, keep this size, commit to arvin and push it". The details
are Claude Code's choices (`PROJECT_DECISIONS.md`, same title).

### What changed (code only)

- `src/site/PhotoViewer.jsx`: the photo and its "Sample" label sit in a
  frame (`.mt19`) inside the room left for the photo (`.fr19`); a click
  on the frame's ground closes the view, like one on the dark room.
- `src/styles/site.css` ("One fixed frame"): `.fr19` is a size
  container. The frame is 4:3 where that room is wider than tall and 4:5
  where it is taller (a phone or tablet held upright), as large as the
  room allows, at most 1200 × 900 (upright 720 × 900). The same size for
  every photo of a view. The photo lies whole in its own shape inside a
  margin of the frame's lighter ground (`--mat`: 20 px, 10 px on a
  phone), so the frame shows with a wide photo too; never enlarged past
  its own size. Below 520 px of height (a phone on its side) the row of
  small photos goes (arrows, keys and a swipe still step through), the
  arrows sit beside the frame and the caption takes one line. On a phone
  the caption has room for three lines, so a longer description never
  makes the frame smaller. The low-screen layout now starts at 800 px of
  height (was 760), so a 1366 × 768 screen gets it too.
- Measured on the published content (65 service and material photos:
  32 upright, 10 about square, 23 wide). Frame sizes: 869 × 652 at
  1440 × 900, 779 × 584 at 1366 × 768, 1109 × 832 at 1920 × 1080,
  1200 × 900 at 2560 × 1440, 390 × 488 on a 390 × 844 phone, 331 × 414
  at 360 × 640, 274 × 342 at 320 × 568, 389 × 291 on a phone on its side
  (844 × 390; it was 224 × 168 before). A project page's frame is a
  little taller (915 × 686 at 1440 × 900): it has no caption line.
- It is the same view on the service, material, team and project pages,
  so all of them got the frame. The film player has none.
- No backend file, SQL, stored content, permission, setting or published
  picture changed.

### Tests (this PC)

- Frontend, shared and tools 456/456; lint; build; browser checks
  734/734 (Website 337, Portfolio 147).
- New browser checks: on a service's page every photo full screen in one
  4:3 frame of the same size, each whole in its own shape inside it,
  never enlarged, the frame inside the screen; the "Sample" label inside
  the frame; a click on the frame's ground closes the view; at 390 px one
  upright 4:5 frame; on a project page both photos in one frame of the
  same size.
- Looked at as a visitor in a separate headless browser on the owner's
  running development site (no login): every photo of all seven service
  pages at 320 × 568 and 360 × 640, Closet and Modular Kitchen at
  1440 × 900, 1920 × 1080, 1366 × 768, 2560 × 1440, 390 × 844,
  375 × 667, 844 × 390 and 932 × 430, a project page and the team page
  at 1440 × 900: one frame size per page, every photo whole, none
  enlarged, a click on the ground closes. No live photo in a full-screen
  view is a labelled sample any more, so the label was checked with the
  fake API only.

### Not done, not verified

- Not seen on a real phone, Safari or Firefox.

## Admin pages made calm and dark; sign-in errors and slow confirmations fixed; replies shown without the quoted emails (2026-12-26) — built and tested on this PC; committed and pushed (`435b0a7`); live email check passed that night

The owner's brief of 2026-12-26 (night): errors before the admin sign-in
works; confirmation emails that arrive late; staff replies that do not
reach the customer; each email in an inquiry repeating the whole earlier
conversation; fewer statuses and follow-up boxes; a cleaner Dashboard;
the Dashboard, Inquiry Management, Project Management, Customer
Management and the sign-in page redesigned like the public website;
Website Management and Settings NOT to be touched. Asked about the shared
frame, the owner chose "Yes, restyle the frame (Recommended)": the
sidebar and background around every admin page are restyled, the content
of Website Management and Settings is not. Details of the choices:
`PROJECT_DECISIONS.md`, same title.

### Sign-in errors: what was found

- `POST /api/auth/login` answered every Supabase failure with 401
  "Invalid email or password", also when Supabase could not be reached
  (a network failure, status 0) or answered with a server error (5xx).
- `requireAuth` answered a failed token check with 401 also when the
  check itself could not reach Supabase; the page then cleared the
  sign-in and said the session had expired. `/api/auth/refresh` did the
  same for status 0.
- Proven in the code: an unreachable Supabase was reported as a wrong
  password or an expired session. The best explanation of the owner's
  "about two errors, then it works", not seen live: this PC's connection
  to Cloudflare (which Supabase is behind) drops connections now and then
  (measured 2026-12-13), most often on the first requests after the
  window opens. The one sign-in watched that night showed no error.
- Fixed: `backend/middleware/authServiceFailure.js` (new) tells "Supabase
  could not be reached" from "refused"; login, the token check and
  refresh try once more after 300 ms (only within 5 s of the start) and
  then answer 503 "Authentication service is temporarily unavailable." /
  "Sign-in could not be checked right now. Please try again." instead of
  401. A wrong password and a refused token are still 401, as before;
  429 is passed on. `src/auth/authClient.js` keeps the sign-in on a 503
  (it is not a refusal) and says so plainly. No check was removed or
  weakened.

### Confirmation emails and staff replies: what was found

- The live provider is **Resend** (Settings → System: "Sent through:
  Resend"), not Gmail (step 9 of 2026-12-17). Nothing about the provider,
  its settings or keys was changed.
- Confirmations: the database queues the email with the inquiry; the
  Resend sender ran every 60 s, so the hand-over to Resend took 16–56 s
  after a submission (read on the live system, read only). Now the sender
  is woken right after a saved inquiry (`wake()` in
  `backend/services/resendOutboundWorker.js`, called from
  `backend/routes/publicInquiries.js` after the answer; no double runs; a
  failed wake only logs a code). Delivery after the hand-over is Resend's
  and the customer's mail provider's.
- Staff replies: the code sends them and records them only after Resend
  accepted them; earlier staff replies on the live system were handed to
  Resend and recorded (read only). No code fault was found. Likely causes to
  check with a real inbox: the customer's spam folder; the first staff
  reply starts a new conversation in the customer's mail program (it is
  not threaded under the confirmation); a reply sent from the company
  Gmail to the notice email instead of from the inquiry page; an answer
  from a different address than the inquiry's, which is held for review.
- Not changed: the provider, `EMAIL_REPLY_CODE_SECRET`, the reply
  addresses, the matching of received emails to inquiries, any stored
  email.

### Replies shown without the quoted emails

- `src/admin/emailQuotes.js` (new): for a received email the inquiry page
  shows only what the sender newly wrote, with "Show full email" (and
  back) under it. Plain text: an "On … wrote:" line, ">" lines at the end,
  an Outlook header block. HTML (read in an inert copy): Gmail's quote,
  Apple Mail's and Proton's quotes, Outlook's reply header. When in doubt
  the whole email is shown: a forward, an answer written between quoted
  lines (also when the email ends with a quote, in plain text and inside
  Gmail's quote box: both found by the new browser check and fixed that
  night), anything after the quote. Yahoo and Thunderbird quotes are
  never trimmed (their layout always counts as "in doubt"). The stored
  email is never changed; the email frame keeps its sandbox and blocked
  images. A "Re:" subject that only repeats the inquiry's is not shown.
- Limit: Outlook's reply header starts a quote that runs to the end, so
  an answer typed inside an Outlook quote is seen only with "Show full
  email". Tested: plain text by unit tests, Gmail's HTML in the browser
  check (fake emails); Apple Mail, Proton and Outlook HTML only by
  reading the code, not with real emails.

### Statuses and reminders

- Old: five statuses everywhere (New, In Progress, Waiting, Resolved,
  Archived), a status and a sort dropdown on the list, the list opening
  on every inquiry; the Dashboard with six inquiry counters and three
  follow-up boxes (Overdue, Due today, Next 7 days), each saying
  "Nothing …" when empty.
- New, display only (no stored value, table or rule changed): three
  states. New = new; In progress = in_progress and waiting; Closed =
  resolved and archived (`inquiryStates` in `src/admin/inquiryList.js`,
  the badge `InquiryStateBadge.jsx`). The list opens on Open (new, in
  progress, waiting) with Closed and All beside it, each with its count;
  the backend list accepts `status=open` and `status=closed` besides the
  five stored values. On an inquiry the state is three buttons; picking
  In progress saves `in_progress`, Closed saves `resolved`, New saves
  `new`; picking the state it is already in saves nothing, so a stored
  Waiting or Archived stays until someone picks another state. The
  reminder (date and note) stays on each inquiry, unchanged.
- The shared `StatusBadge` and `formatInquiryStatus` (also used by
  Website Management, Staff and Settings) are unchanged.

### Dashboard

- "Needs attention": new inquiries to start, received emails to review
  (administrators, Resend only), and the reminders due (overdue and
  today together, oldest first, at most 5, "and N more"); "Coming up ·
  next 7 days" only when there is one; one quiet line when nothing needs
  attention. Then four figures (Open inquiries with the total, Active
  projects with Planning/Ongoing/On hold, Completed, Customers with the
  archived ones), then the latest inquiries and the recently updated
  projects. Who sees what, the failure and "Try again" behaviour and the
  backend calls are as before.

### The look

- `src/styles/admin-dark.css` (new, after `admin.css`): a rule for an
  existing admin class starts with `.adm-app.is-dark` (or
  `.adm-login.is-dark`, `.adm-center.is-dark`); only the sidebar frame and
  the classes that only the new pages render are written without it. `usesDarkLook(pathname)` in
  `src/admin/dashboardNavigation.js` gives `is-dark` to `/admin`,
  `/admin/inquiries…`, `/admin/projects…` and `/admin/customers…` only;
  the colour tokens are switched on the content area of those pages only.
  The public website's charcoal grounds, rose-clay, a touch of gold for
  labels and lines, Marcellus headings, Manrope; hairlines instead of
  cards and shadows, square corners, underlined tabs instead of tiles.
- The sidebar (every admin page): flat charcoal, the light logo, a
  rose-clay line on the open page, gold group labels; the "Admin
  workspace" line and the drawn plan lines are gone. On a phone the top
  bar keeps its size; a short page no longer stretches it.
- Words taken away: the page descriptions, the footers, helper captions
  ("Linked by staff …", "One project, two sides …"), the sign-in page's
  two sub-sentences, the duplicate Status (Projects) and Show (Customers)
  dropdowns (the tabs do the same), the search buttons (Enter searches;
  a hidden button stays for screen readers), "Clear" shown only when
  something is filtered.
- The sign-in page and the loading screen: dark, as the public site.
- Looked at in screenshots at 1440, about 1024 and 390 px, including
  screens no check saves (a held received email, an inquiry's note, file
  and history, the archive confirmation, the new-customer form; faked in
  a scratch browser session only). Fixes from that: below 1280 px the
  Dashboard's two recent lists stack (project names were cut short at
  1024); a customer match's button drops under the name in a narrow side
  column (an email address broke before its last letter); the envelope
  of "Received emails to review" sits beside its heading like the other
  headings; the new-customer page has the same page heading and filled
  button as the new-project page (the form's own small heading stays on
  the inquiry card and in "Edit customer").

### Website Management and Settings

- No file of either was changed (`git diff`: no Website, Settings, Staff,
  `admin.css` or `site.css` file).
- Checked in a headless browser on the fake API: none of the 372
  selectors of `admin-dark.css` matches anything inside the content area
  of the 11 Website Management tabs or the 3 Settings tabs, at 1440 and
  390 px (28 views; run again after the last style change). Screenshots of the same 28 views before and after:
  18 identical; the rest differ only where pictures and fonts are drawn
  at different moments (a moving strip, a logo finishing loading, text
  smoothing), and one phone view sits 29 px higher because the top bar no
  longer stretches.

### Tests (this PC)

- Frontend, shared and tools (`node --test src shared tools/website-sql
  tools/shared-db`): 474/474.
- Backend: 515/515, run in a byte-identical copy of `backend/` outside
  the repository (the owner's backend restarts on any file activity in
  `backend/`).
- Lint: no errors. Build: passed. `git diff --check`: clean.
- Browser checks, one full run (`npm run check:browser`): Public 25/25,
  Staff 21/21, Projects 66/66, Portfolio 147/147, Customers 70/70,
  Inquiry Management 39/39 (new), Dashboard 44/44, Settings 30/30;
  Website Management 237 passed, then its script stopped at a step of the
  public service page added on 2026-12-26 (it reopens the full-screen
  view right after Escape closed it, and the view had not opened within
  6 s). Run alone straight after: Website Management 337/337. The same
  stop happened in one earlier full run that night and not in another;
  no admin file is involved (a timing weakness of that check, to make
  sturdier later).
- After the full run, following the last small fixes (build again,
  lint clean): Customer Management 70/70 and Inquiry Management 39/39
  run alone; the selector check above again with no match.
- Looked at: screenshots of the four pages and the sign-in page at 1440,
  about 1024 and 390 px (see "The look").

### Live email check (2026-12-26, about 23:45–23:59 PHT)

Done by Claude Code at the owner's request ("can u just do it yourself
please") in a separate Edge window the owner signed in to; read only,
except one test inquiry and one staff reply to Resend's test address.

- Every staff reply on the live system shows "Sent – No delivery report
  yet". Settings → System says why: delivery reports are "Not set up"
  (Resend needs a public address to send them to; that comes with
  hosting). So the inquiry page only knows that Resend accepted a reply,
  never whether it arrived.
- The owner's own test of 2026-12-23 ("How much"): staff reply at 18:36
  PHT, the owner's answer from Gmail 48 s later, attached to the same
  inquiry. Asked to look, the owner found that reply in the Gmail
  **Inbox, not Spam** (search `in:anywhere
  from:inquiries@mail.braunwork.com`).
- That answer's quote box is empty (Gmail sent an empty `gmail_quote`;
  the plain text an empty `>` line), so "Show full email" shows the same
  words. Not a fault: the button appears when there is nothing more to
  show (a small cosmetic point, not changed).
- A new test inquiry through the public form, to Resend's test address
  `delivered@resend.dev` (no real inbox): submitted 23:52:53 PHT, the
  thank-you window after 0.4 s, the confirmation handed to Resend **1.5 s**
  later (16–56 s before `wake()`). One staff reply at 23:57:44 PHT:
  "Reply sent." after 2.2 s. The test inquiry "TEST inbox check 26 Dec –
  please ignore" is set to Closed; the company Gmail got its notice. The
  test window was signed out and closed, its profile deleted.
- Conclusion: confirmations go out at once and a staff reply reaches a
  Gmail inbox. The customer who said a reply never came is not explained
  by the code; most likely their spam folder or a different address.
  Delivery reports would show it once the site is hosted.

### Not done, not verified

- Pushed to `origin/arvin` (`435b0a7`). On the live system only the
  inquiry pages were used (the email check above). The owner's running
  backend restarted with the backend changes; one sign-in the owner did
  that night in a separate window showed no error.
- Resend's delivery reports (need a public address, with hosting); an
  answer from a real inbox to a new test inquiry; threading in other mail
  programs (Outlook, Yahoo).
- Not seen on a real phone, Safari or Firefox.

## Admin look lightened to "soft charcoal" (2026-12-27) — built and tested on this PC; committed and pushed (`4a54a89`); one step lighter the same night (committed and pushed too)

The owner found the dark admin "too dark". Two lighter looks were shown
side by side on ten screens (fake data only, nothing changed): A, the
same look on a clearly lighter grey, and B, light pages with the dark
sidebar (Claude Code's recommendation). The owner chose A: "i like the
soft charcoal".

- **What changed:** only `src/styles/admin-dark.css`. Its colours are now
  roles (`--x-bg`, `--x-ink`, `--x-muted`, `--x-clay`, `--x-gold` and so
  on) set in one palette block at the start of part 2, so the look is
  changed there and nowhere else. The values: page ground `#2a2928` (was
  `#121110`), fields `#31302e`, the sidebar `#1b1a19` (was `#0e0d0c`, on
  every admin page: the frame the owner approved restyling), text a step
  lighter to keep it readable. Every text colour is at least 4.5:1 on the
  ground and on a field (the faintest grey of the near-black look was
  4.2). Text over photos (the Dashboard's welcome picture, the sign-in
  picture), the photo and film viewers and the Preview bar keep their
  colours. Layout, wording and behaviour are unchanged.
- **Checked:** the token version with the old values drew the old look
  pixel for pixel on the ten screens (apart from letter edges on the
  welcome photo, which vary between runs); the built site with the new
  values draws the chosen preview pixel for pixel, apart from photos,
  which vary between runs. Website Management and Settings: none of the
  373 rules of the file reaches their content (28 views). Frontend,
  shared and tools 474/474; lint clean; build ok; browser checks
  779/779 (all nine suites; Website 337).
- **One step lighter (2026-12-27, about 00:40 PHT):** after the commit
  the owner asked "make it a little lighter". Every ground was lifted by
  the same small step (page ground `#343332`, fields `#3b3a38`, sidebar
  `#242322`, its picture circle `#2e2b29`); the two faintest greys were
  lifted with them (`#b9b1a7`, `#b0a89e`) so every text colour stays at
  least 4.5:1 on the ground and on a field (the faintest: 5.37 and 4.84).
  Nothing else changed. Checked: screenshots of the ten screens on the
  fake API looked at; lint clean; build ok; browser checks 779/779 in the end
  (the full run: eight suites passed, the Website suite stopped after
  237/237 on its known flaky reopen-after-Escape step on the public
  side; run alone right after: 337/337).
- **Not done:** not looked at on a real phone, Safari or Firefox. The
  comparison page stays outside the repository (Claude Code's scratch
  folder).

## All projects page and the order of the projects on the website (P6) — built and tested on this PC (2026-12-27, evening); database script P6 applied on the shared database (2026-12-27, about 20:12 PHT); committed and pushed that night (about 22:00 PHT); the "Website order" page replaced by a star beside each project the same night (see the next section)

After a look at the public website (the owner asked for Claude Code's
thoughts; nine points, of which no page showed all 54 projects and
nobody could choose their order), the owner answered "yes, build the all
projects page and the project order" and asked "but is this 3 an admin
feature". Answer given: the all-projects page is public, the order is an
administrator's tool. The approval asked for was "on this PC only,
nothing published or pushed". The commit and the push came with the
owner's "yes, commit to arvin and push it" that night (about 22:00
PHT). The run on the shared database came with the owner's separate approval the
same evening (see "Shared stage for the project order" below).

- **All projects page (public, no database change):** `/portfolio`
  (`src/pages/PortfolioIndex.jsx`, route in `src/main.jsx`): every
  published project as a picture card in the order the public list has,
  with the category choices of the home page's Projects section and a
  count; the first 18 cards at once, then "Show N more" a group of 18 at
  a time (`projectsStep`, `projectsShown` in `src/site/siteLogic.js`).
  The home section has "See all projects →" once more than two projects
  are published (`src/pages/Projects.jsx`). It reads the same public
  list as the home page, so it needs nothing from the database. Styles:
  the `pf-` rules in `src/styles/site.css`. Because the owner's
  development site serves the working folder, this page is already
  visible on this PC (`http://localhost:5173/portfolio`); nothing is
  deployed.
- **The order (administrators only; REPLACED the same night by the star
  beside each project, see "Featured projects: a star beside each
  project …" below; this entry is the record of what was built first):**
  Project Management had a
  "Website order" button (only for an administrator while the website
  side is on); it opens `/admin/projects/website-order`
  (`src/admin/ProjectWebsiteOrder.jsx`, logic in
  `src/admin/projectOrder.js`): "Shown first" (the placed projects with
  Earlier, Later and Remove) and "Everything else" (the other published
  projects, newest first, with a search and "Show first"). Nothing
  reaches the website before "Save order"; "Undo changes" puts the page
  back. The placed projects lead the home Projects section and the
  all-projects page in that order (the first one is the "Featured
  project"); every other published project follows newest first, as
  today. An empty order is today's order. The highlights of the first
  screen (Website Management → Home) are separate and unchanged.
- **Rules** (`shared/projectOrderSpec.js`, one file for the page, the
  backend and the database script): a list of public addresses, at most
  200, each shaped like a public address (at most 80 characters), none
  twice; only projects that are on the website can be placed. A stored
  address that no longer names a published project is skipped (nothing
  breaks when a placed project is unpublished).
- **Backend (the two `website-order` routes were replaced the same
  night by `PUT /api/admin/projects/:projectId/featured`, see below;
  the public list's part is unchanged):** `GET` and `PUT /api/admin/projects/website-order`
  (`backend/routes/projects.js`; administrators only: 403 otherwise, 401
  without a login, 503 `PORTFOLIO_DISABLED` while the website side is
  off; the body is exactly `{ expected_updated_at, slugs }`); the store
  calls use the signed-in person's own token (`projectStore.js`:
  `websiteOrder`, `saveWebsiteOrder`), like every Projects call. A save
  made from an older state answers 409 `ORDER_CHANGED` (two people at
  once: the second one reloads); a project that is no longer on the
  website also answers 409 `ORDER_CHANGED`; a malformed list 400. The
  public list (`backend/services/portfolioStore.js`) reads the order
  with the service role (the list column only) and applies it; a read
  of the order that fails never fails the list (the order last read is
  used); a save clears the 15 s memory, so visitors see the new order at
  once. **No new switch:** it needs `PROJECTS_ENABLED` and
  `PORTFOLIO_ENABLED`, like the Website tab.
- **On a database without P6 (the shared database until the stage
  below, and the local baseline):** the public list stays newest first, the "Website order"
  view loads and says "Not ready yet.", and a save answers 400
  `ORDER_NOT_READY` with a plain message. Nothing breaks. Checked
  against the owner's running backend after the code change: the public
  projects route answers 200 with the 54 projects in today's order; the
  order route answers 401 without a login.
- **Database script (approved by the owner and applied on the shared
  database on 2026-12-27, so both files are final now: never edit
  them; the rollback has never run there and needs its own approval;
  the header inside still reads "PROPOSED / NOT APPROVED": they were
  applied exactly as pinned, so that text stays):** `backend/sql/p6_project_order.sql` (SHA-256
  `ce8f4b82ed17d0716f17ab0cb90d3a756a06fd6b43f84b995f3532b9cbca03e9`,
  556 lines, final `COMMIT` on line 556) and
  `backend/sql/p6_project_order_rollback.sql` (SHA-256
  `ee0675f66b9b5eb7241423826eb32e28260d5c82fe5b90db976db9c3ef6aa044`,
  112 lines). It only adds:
  - one table `public.project_website_order` with exactly ONE row (key
    `id boolean`, always true; `slugs text[]`; `updated_by`;
    `updated_at`), seeded with an empty list; row-level security enabled
    and forced; three policies that copy the rules of the published
    copies (active staff read; the public website's service role reads;
    administrators change); rights: signed-in people read the row and
    change only the list column, the service role reads only the list
    column; nothing for `anon` or `braunwork_function_owner`; nobody can
    add or remove a row;
  - one trigger function `braunwork_private.project_order_stamp()`
    (SECURITY INVOKER, empty search path, no EXECUTE right for anyone;
    text md5 `746e059766c48f78d6c9e10be4f982f5`): it stamps who saved
    and when from the database (never from the request), refuses a
    malformed list (23514) and a list naming a project that is not on
    the website (its own signal `BWORD`).
  No existing table, row, function, policy, grant or role is changed. It
  refuses to start unless the project website side is there and nothing
  of P6 exists, tests its own function on a temporary table inside its
  transaction, and compares everything around the new objects before
  and after. The rollback removes the table and the function, and
  refuses while an order is stored (save an empty order first); a P2
  rollback would need it first. The Activity history (A1) does not
  record order changes (the row itself says who saved last; proven by a
  rehearsal check).
- **Runner:** phases P34 (readiness,
  the existing checks, dry run) and P35 (`COMMIT`, a look from outside,
  the existing checks and the order checks, rolled back), `--from=P34`;
  `tools/shared-db/sql/order_snapshot.sql`, `verify_order.sql` (17
  expected refusals); pins `CHANGES.order` and
  `LOCAL_EXPECTED.afterOrder`
  (`b20fdc0833ebf0805ba57a2776f5a71c4afae6a3f550e70173af51517b5671af`;
  0 export lines replaced by 132).
- **Rehearsals (throwaway containers with fake data, 2026-12-27, about
  19:00–19:55 PHT; container and network removed afterwards):**
  - the chain to today's state (`setup-rehearsal.sh`, `auth-uid.sql`,
    `prior-use.mjs`, the runner `--from=P8` through P33): every phase
    as expected;
  - `node tools/projects-sql/rehearse-p6.mjs`: **first run 18 of 46**
    (mistakes in the new checks themselves, see "Lessons"; the script
    was not at fault), then **47 of 47**, and 47 of 47 again at the end
    (afterwards one unused assignment was removed from the tool for
    lint; no behaviour changed, not run again);
  - `node tools/projects-sql/stack-check-p6.mjs` (the real backend
    routes and stores through PostgREST, first without and then with
    the script): **34 of 34**;
  - the runner `--rehearsal --auto-go --from=P34`: every phase as
    expected; a second run stops at P34's readiness check, as designed;
    again with `--backup` after the pins were set: "EQUALS the locally
    tested state"; and `--from=P32` (W6 and the order in one run, so
    P34 compares with the export P33 took): every phase as expected.
- **Tests (2026-12-27):** frontend, shared and tools 500/500 (with
  `shared/projectOrderSpec.test.js`, `shared/projectOrderSql.test.js`,
  `src/admin/projectOrder.test.js`; runner unit tests 88/88); backend
  527/527; lint clean; build ok; browser checks 831/831 (all ten suites in one run; Website 337, the new order suite 52);
  `git diff --check` clean.
- **Lessons:**
  - Through the API roles Supabase's safe-update rule refuses an
    `UPDATE` or `DELETE` without a `WHERE` part before anything else
    (SQLSTATE 21000). The backend's save names its row, so it is not
    affected; test SQL for a one-row table must say `WHERE id`, or
    every refusal it expects turns into that one. This, and two wrong
    expected strings in the new checks (`t` not `true`; `1/true` not
    `1/t`), were the 18 of 46.
  - In the order view the search icon sat outside its field at first
    (the wrapper lacked `position: relative`); a browser check that
    clicks by script does not notice, so the driver measures where the
    icon is.
- **Not done / open:** no order is saved, so
  the website keeps today's order; the order view and a save were not
  used through the real signed-in page; not looked at on a real phone,
  Safari or Firefox. The other points of the
  website review (first-screen picture, reviews, numbers, contact
  details, wording, questions and answers, link previews) are not
  started.

### Shared stage for the project order — 2026-12-27, 20:09–20:13 PHT: PASS

Asked with the script explained and the test results shown, the owner
answered "yes, open the window and run the database change". Claude Code
opened the console window (20:08 PHT) with
`node tools/shared-db/apply.mjs --from=P34`; the owner pasted the
connection string themselves; Claude Code never read that window, only
the result files the runner writes, and released each phase after
reading the one before.

- **P0 (done 20:10 PHT), read only:** the same database as after the W6
  stage (structure `5c4b2a017cb2e42f…2ee84c58`, roles
  `2616c78e…31c558`, both identical to that run's exports); no waiting
  locks, no long transactions; backup copy saved (32 tables, 641 KB;
  never read, never shared).
- **P34 (done 20:11 PHT):** readiness as expected (no order table, no
  order function, 54 published projects, each with an address the order
  can hold; the service role reads three columns of the published
  copies); the existing checks (inquiries, staff, BW001, website)
  passed and were rolled back; dry run 0 errors, ended in `ROLLBACK`
  (2.6 s); the snapshot, every stored row and both exports identical to
  before.
- **P35 (done 20:12:25 PHT):** readiness again, then `COMMIT` at about
  20:11:49 PHT (0 errors, 2.4 s; `committed: yes`). Seen from outside:
  the function has the text of the file (md5 `746e0597…`), owner
  `postgres`, SECURITY INVOKER, empty search path, no right for an API
  role, used by the one trigger; the table exactly as designed (owner,
  row-level security enabled and forced, four columns, two rules, one
  index, the trigger, three policies equal to their counterparts on the
  published copies, the narrow rights, nothing for PUBLIC or another
  role); exactly one row with an empty list; every other function (89),
  every other table (32), roles, memberships and schema rights
  unchanged; 54 published projects as before; all 32 existing tables'
  rows identical before and after. The existing checks passed and were
  rolled back. The order checks with the real administrator and staff
  member passed with exactly the 17 expected refusals and were rolled
  back (the order row and every table as before them). Schema export:
  0 lines replaced by 132, as in the rehearsal; roles export unchanged.
  Shared structure after P6:
  `d9072cf3e97cd935e3696e9d3aaa57b3db19186fc4396ff2abf3028f14f6c997`;
  it differs from the rehearsed `b20fdc08…5671af` in the same two
  known lines (how two older CHECK rules are printed), compared line by
  line. No recovery was needed; nothing was undone.
- **Through the owner's running backend right after (20:13 PHT, public
  routes only):** the projects list answers 200 with the 54 projects in
  the same order as before (first "Three Salcedo Place Residence", the
  last six as before); a project page and the website content answer
  200; the order routes answer 401 without a login. (The very first
  request of that check was cut off once and worked on the retry; this
  PC's connection, not the change.)
- **Not checked:** the "Website order" view and a save through the real
  signed-in page (they need a login). No order was saved by anyone, so
  visitors see exactly what they saw before.
- A second run is refused by the readiness check and needs the owner's
  new approval anyway. The rollback has never run there.

## Featured projects: a star beside each project replaces the "Website order" page; a shorter status row (2026-12-27, night) — built and tested on this PC; six projects FEATURED through the page at the owner's request (23:15 PHT); committed and pushed (about 23:20 PHT)

After a look at the "Website order" page of that evening the owner wrote:
"it loads, i can see the website order, u decide the project order. also
check the picture in the project management, we do not need a lot of
status for this just keep the most relevant one, there is a lot here.
also regarding the website order is there an easier way we can do this?
because what if theres a thousand publish project? we have to manually
click those one by one. maybe instead of using website order maybe just
remove the website order and just add a feature project on the side of
each project lets say you can feature 3 projects or 4 and that will show
up in first and others just follow u know what i mean but tell me what u
think first". Claude Code agreed (a star is found by searching, so it
works the same with 54 or a thousand projects), proposed at most six
featured projects and six to feature, and the owner answered "yes, build
the feature star and feature those six and remove the website order, we
only want it a star beside each project".

- **The star (administrators):** in Project Management every project
  that is on the website has a star before its row
  (`ProjectStar` in `src/admin/ProjectManagement.jsx`; the rules in
  `src/admin/projects.js`: `projectStar`, `listHasStars`, `starProblem`,
  `listAfterStar`, `starSavedText`; the `star` drawing in
  `src/components/Icon.jsx`; styles `.adm-p-star`, `.adm-p-item.has-star`,
  `.adm-p-starnote` in `src/styles/admin-dark.css`). One click features
  the project, another takes the star off; it is saved at once (no Save
  button) and one line under the filters says what happened ("“…” is
  featured on the website (2 of 6)."). The star is a button of its own
  before the row, never a button inside the row's button. A project that
  is not on the website has no star; a list without any such project has
  no star column. Staff who are not administrators see a featured
  project's star as a mark they cannot click.
- **What visitors get:** the featured projects first on the home
  Projects section and on `/portfolio`, in the order they were starred
  (the first one is the "Featured project"); every other published
  project follows newest first, as before. To move a project to another
  place, take its star off and give it again (it then comes last of the
  featured). At most 6 are featured (`projectFeaturedLimit` in
  `shared/projectOrderSpec.js`; a seventh star is refused with "6
  projects are featured already. Take the star off one of them first.").
  The first-screen highlights (Website Management → Home) stay separate.
- **"Featured" above the list (Claude Code's addition):** while at least
  one project is featured, the row above the list has "Featured N"; it
  lists only the featured projects, in their order on the website. The
  count follows the list each time the list is loaded.
- **The "Website order" page is gone:** its button, the address
  `/admin/projects/website-order` (now read as an unknown project), the
  files `src/admin/ProjectWebsiteOrder.jsx`, `src/admin/projectOrder.js`
  and its test, the `.adm-po-*` styles, the two `website-order` routes
  and the browser suite `drive-order.mjs` were removed.
- **No new database change.** The stars are stored in the one-row table
  the P6 script added that evening (`public.project_website_order`: the
  list of the featured projects' public addresses, in the order they
  were starred). The P6 files, the runner and the database are
  untouched; the database's own rules (who may change the row, only
  projects that are on the website, who saved and when) are the same.
  The limit of six is the application's (the table allows 200).
- **Backend** (`backend/routes/projects.js`, `backend/services/projectStore.js`;
  every call with the signed-in person's own token):
  `PUT /api/admin/projects/:projectId/featured`, body exactly
  `{ "featured": true | false }`, answers `{ featured, place, count,
  limit }`. Administrators only (403), 401 without a login, 503
  `PORTFOLIO_DISABLED` while the website side is off, 400
  `ORDER_NOT_READY` on a database without P6, 409 `NOT_ON_WEBSITE`, 409
  `FEATURED_FULL`, 409 `FEATURED_CHANGED` when someone else saved in
  between (the page then shows the list again), 400 for any other body.
  It reads the stored list, drops addresses that no longer name a
  published project, adds or removes the one project and saves with the
  date it read; a star that changes nothing writes nothing. The Projects
  list carries `on_website`, `featured_place` and `featured: { count,
  limit }` (`featured: null` and no stars where nothing can be featured:
  website side off, a database without P6, or a failed read of the
  website state, which never fails the list); `?featured=1` lists only
  the featured projects. The summary carries a `featured` count. The
  public list (`portfolioStore`) is unchanged: it already put the stored
  addresses first.
- **Shorter status row (the owner: "just keep the most relevant one"):**
  the row above the list is now All projects · Active · Completed
  (Active = Planning + Ongoing + On Hold); Cancelled appears only while a
  cancelled project exists, and Featured only while a project is
  featured. Display and filter only (`projectSummaryTiles`,
  `projectActiveStatuses`, `projectActiveFilter`, `isProjectStatusFilter`
  in `shared/projectSpec.js` and `src/admin/projects.js`; the list filter
  `status=active`): a project still has one of the five statuses, and
  the form, the status badge and the status change are as before. No
  stored value changed.
- **Tests (2026-12-27, night):** frontend, shared and tools 504/504;
  backend 530/530; lint clean; build ok; `git diff --check` clean.
  Browser checks, three full runs: after the status row nine suites
  passed and the Website suite stopped at 237 checks on a driver error
  (the full-screen photo view of a service page was not found once; it
  did not happen again); with the new star suite
  (`tools/browser-checks/drive-featured.mjs`, in place of
  `drive-order.mjs`) nine suites passed (Website 337/337) and the star
  suite 49 of 53: two mistaken checks, and two that showed the
  "Featured" count could fall behind the list (fixed: the count follows
  the list); then 834/834 in one run of all ten suites (Website 337, the star suite 54). The real backend routes against a throwaway
  PostgreSQL (`node tools/projects-sql/stack-check-p6.mjs`, rewritten
  for the star: first without and then with P6): **41 of 41** on its first run (container and network removed afterwards).
- **Lessons:** the fake list shows two rows a page, so a check that
  needs a project with a star beside one without first makes both the
  last changed (`/__test/projects-touch`). A sidebar click on the page
  one is already on loads nothing again: a check that changes the fake
  database behind the page must click a filter to see it.
- **Committed and pushed** at the owner's "yes, commit to arvin and push
  it" (about 23:20 PHT), after the six were featured.
- **Not done / open:** taking a star off was not done on the live
  system; a staff member
  who is not an administrator was not signed in on the live system; not
  looked at on a real phone, Safari or Firefox; a star is not recorded
  in the Activity history (the row itself says who saved last).

### Six projects featured — 2026-12-27, 23:14–23:16 PHT: PASS

Done by Claude Code at the owner's request ("feature those six"), in a
separate Edge window the owner signed in to (Claude Code never saw the
password or the session; the tab was never reloaded; no file in
`backend/` was touched meanwhile). The owner's backend and development
site were already running the new code (the Projects page showed All
projects 55 · Active 1 · Completed 54 and a star beside each project on
the website, none on).

- **Which, in this order:** Alabang Residence, Valle Verde Residence,
  The Grove Residence, Shangri-La Place Residence, Tivoli Royale
  Residence, Central Azucarera de Bais Office Pantry. The order and two
  changes to the first proposal were Claude Code's (Alabang leads
  because its cover fills the row's 4:3 frame whole; Tivoli Royale
  stands in place of Silang Residence, whose cover is a plain utility
  corner); the owner was told before signing in and did not object.
- **How:** for each project the list was searched, the project opened
  and its public title read on the Website tab, then its star clicked
  (23:14:32 to 23:15:42 PHT); the page answered "… is featured on the
  website now (n of n)" each time, and the public list, read without a
  login after every star, had the project at its place. One project's
  internal name does not hold the words of its public title, so the
  search found nothing; it was found in the whole list by its location
  and confirmed by its public title.
- **Checked afterwards without a login:** 54 projects as before; the six
  first in that order; the other 48 in exactly their earlier order
  ("Three Salcedo Place Residence" is seventh now); every project's
  public details identical to before; the six project pages answer 200;
  the first-screen highlights are still Matcha Mama, Azure Form Pilates
  Studio and Joie; a star sent without a login answers 401.
- **On the page:** "Featured 6" appeared above the list and lists the
  six with places 1 to 6; a seventh star was refused with "6 projects
  are featured already. Take the star off one of them first." and
  nothing changed. The home Projects section and `/portfolio` were
  looked at (1440 px): "Alabang Residence" is the "Featured project".
- **A slip on the way:** the first run of the helper stopped before any
  star because it looked for a "Back to projects" button; the project
  page's way back is "All projects". Nothing had been clicked.
- Afterwards: signed out through the page, the window closed, its
  temporary profile deleted. "Public" means this PC's development site
  (nothing is deployed). Never give or take a star without the owner
  asking.

## Reviews section: a real project photo behind the reviews and a new order (2026-12-28) — PUBLISHED through the page at the owner's request (18:45 PHT); no code changed

Point 4 of the public-site review of 2026-12-27 ("the reviews section is
the weakest part"). The owner: "go for 4 please for now", then, after a
look at the proposals, "yes, use the living room and publish the new
order".

- **Before:** the background was the stock living room marked
  "Sample"; the four reviews stood in the order they were entered, with
  "Sooo good!✨" among the first three cards.
- **Proposals (pictures only, nothing changed):** a local page outside
  the repository,
  `Documents\Braunwork asset review\reviews-section\index.html`: the
  section as it was and with four backgrounds from published projects
  (A the living room of Two Roxas Triangle Residence, B the dark kitchen
  of Ayala Alabang Kitchen, C the kitchen of Three Salcedo Place
  Residence, D the office pantry of Central Azucarera de Bais), each on a
  computer screen and on a phone, made in a headless browser that
  changed the page in its own memory only. Claude Code recommended A;
  the owner chose it.
- **Published (in a separate Edge window the owner signed in to; Claude
  Code never saw the password or the session; the tab was never
  reloaded; no file in `backend/` was touched meanwhile):** nothing was
  waiting to be published beforehand. Reviews → Reviews: review 2 moved
  to the front and review 4 to second place with the page's "Earlier"
  button, so the order is now "I'm so happy with the FEEL, MOOD, and
  TONE…", "Seeing all the details finally come together…", "I saw your
  work…", "Sooo good!✨"; the notable mention stays last. Section photo:
  the company's file of that living room (1500 × 1500, the upload copy
  in `Documents\Braunwork website uploads\2026-12-28 reviews`, the
  original untouched), description "A living room with a sofa, a media
  wall and sheer curtains" (the page requires one for this spot; the
  public page shows the photo as decoration), part to keep in view:
  centre. Saved as drafts (the public website unchanged), both previews
  looked at, then **"Reviews text" published at 18:45:27 PHT and
  "Photos" at 18:45:36 PHT** ("Goes live: Reviews.").
- **Checked afterwards without a login:** only `reviews.reviews` and
  `photos.reviews` differ from before; the four reviews are word for
  word the same, only reordered; every other document is unchanged; the
  new photo answers 200 as WebP. The public section looked at on a
  computer screen (1440 px) and a phone (390 px): the living room behind
  the cards, no "Sample" label, the three longer reviews first, nothing
  wider than the screen. The earlier sample photo is a file of the code
  and is still the fallback when no photo is published.
- **A slip on the way:** the first save was refused by the page because
  this photo spot needs a description; nothing had been saved. The
  description was added and the save passed.
- **Left as they are:** no review is reworded (two spell the name
  "brownworks" and "brownwork": the clients' own words); full client
  names still show (whether each client agreed is the company's to
  confirm); "Sooo good!✨" is kept, last of the four.
- Afterwards: signed out through the page, the window closed, its
  temporary profile deleted. "Public" means this PC's development site
  (nothing is deployed). **Never remove or replace this photo, and never
  reorder, hide, add or reword a review, without the owner asking.**
- **Still open from that review:** the first screen (1), real numbers
  (5), the Contact section (6), wording (7), questions and answers (8),
  link previews (9, with going live).

## Video reviews (W7): clients speaking on camera, first in the Reviews row (2026-12-28, evening) — built and tested on this PC; database script W7 applied on the shared database (about 21:50 PHT); two video reviews PUBLISHED through the page at the owner's request (21:55 PHT); committed and pushed that night

The owner added two review videos and four stills to the company
folder (`Downloads\Braunwork`, read only) and asked: "add those 2 video
review just cut unrelevant stuff from the video so only retain the
important ones", and to look for pictures of Alex Gonzaga's home.

### The two videos and the pictures

- **The studio video (Sam Pinto Semerad; she says her own name in
  it):** cut to 19.3 s, upright 720 × 1280, with its sound: her
  introduction and her whole review. The passage about her vision for
  the studio and all event and guest footage are left out; where the
  original showed guests over her voice, empty-studio shots of the
  same video are shown. Every spoken word of the kept parts is there
  (checked by transcribing the cut again).
- **The home video (Alex Gonzaga, by the owner's word):** 28.7 s,
  1080 × 606, kept whole: all of it is the review.
- Upload copies: `Documents\Braunwork website uploads\2026-12-28
  video-reviews`, outside the repository. The originals are untouched.
- **Pictures:** no picture in the company folders could be tied to
  Alex Gonzaga's home. The four new stills are frames of the home
  tour (two with overlay text, one showing the speaker). A few folder
  pictures look alike but belong to another residence. Nothing was
  used.

### What was built

- **Public (`src/pages/Testimonials.jsx`, `src/site/FilmViewer.jsx`,
  `src/site/siteLogic.js`, `src/styles/site.css`):** the video reviews
  are the first cards of the Reviews row, level with the written
  ones: the video's still picture, a play mark, an optional line said
  in the video, the name and one line under it (the line from Website
  Management, or "Video review" when there is none; both together were
  cut on a phone, so since the same night the line stands alone).
  Nothing plays or loads in the row. A click opens the full-screen player the project films
  use, here with the sound on; the video is shown whole, upright or
  wide; closing stops it.
- **Website Management (`src/admin/WebsiteVisual.jsx`,
  `WebsiteManagement.jsx`, `websiteManagement.js`,
  `websiteSections.js`, `websiteMedia.js`, `websiteManagementApi.js`,
  `src/styles/admin.css`):** Reviews has a "Video reviews" part before
  the written reviews: up to 6, each an uploaded video with a name, an
  optional line under the name and an optional line said in the
  video; Earlier, Later, Remove. Only this part was added; nothing
  else of Website Management changed.
- **Rules (`shared/websiteContentSpec.js`):** one optional field of
  the Photos document, `reviews_videos`. No size limit changed.
- **Backend (`backend/routes/websiteAdmin.js`,
  `backend/services/websiteVideos.js`):** an upload with
  `?kind=review` keeps its sound (AAC), up to 90 s, at most 1280 px
  tall, the still picture taken 2 s in; any other `kind` is refused.
  Serving needed no change.
- **Database script W7** (`backend/sql/w7_website_review_videos.sql`
  and its rollback, generated by `tools/website-sql/build-w7.mjs` from
  `w7-inputs.json`; runner phases P36/P37): the rule about field names
  and the text of two functions, as in W4 to W6; no stored row, table,
  role or right.

### A flaw found by the browser checks and fixed

When the published content arrived after the built-in one, the browser
kept the row resting on the first written review, so the video cards
could start out of view to the left (on the public page and in the
admin's live picture). The row is now a new element whenever the video
reviews change, and three checks watch that it starts at the first
video review (public page, phone width, live picture).

Two mistakes in the new checks themselves were corrected: the "upright
video" check now clicks like a visitor (a pressed mouse button), so the
video really starts with its sound before it is measured; and one
older step of the Website suite failed in two of four runs while the
PC was busy (a click sent in the same moment the full-screen view
closed), so it now waits a moment and checks that the view opened.

### Tests (2026-12-28, this PC)

- Frontend and shared: 381/381. Tools: 140/140. Backend: 534/534.
- Lint, build, `git diff --check`: clean. The generators' `--check`
  for W2 to W7: every file up to date (W2 to W6 byte for byte as
  applied).
- Browser checks, all ten suites in one run: 860/860 (public 25,
  Website 363, staff 21, projects 67, Portfolio 147, featured 54,
  customers 70, inquiries 39, dashboard 44, settings 30).
- In throwaway containers (run by a helper agent; Claude Code read
  the runner logs and checked the pins, and did not run them again):
  stack check before 23/23, rehearsal 106/106 (database rules =
  JavaScript rules on 698 contents), stack check after 53/53, three
  runner rehearsals (applied as expected twice; a second run on an
  applied database refused at readiness).

### Shared stage for W7 — 2026-12-28, 21:48–21:51 PHT (13:48–13:51 UTC): PASS

`node tools/shared-db/apply.mjs --from=P36` in a console window the
owner typed into. Asked with the script explained, the owner answered
"yes, open the window and run the database change" and pasted the
connection string themselves. Results folder:
`tools/shared-db/.out/2026-12-28T13-48-43-252Z-shared` (git-ignored;
never read or share its `P0_backup.dump`).

- **P0:** same database as after the project order stage
  (`d9072cf3…f6c997`); no waiting locks; backup saved (33 tables).
- **P36:** readiness as expected (W6 there exactly, nothing of W7, no
  stored version uses the new field; all 58 stored versions pass the
  new rules); the existing checks passed and were rolled back; dry run
  0 errors, `ROLLBACK` (2.2 s); export byte-identical afterwards.
- **P37:** `COMMIT` about 21:50 PHT (2.1 s). The rule lists
  `reviews_videos`; the two functions have their W7 text (md5
  `060d62ee…`, `09e9b7c9…`), owner and rights as before. Every other
  function (88), table (33), role, membership and right, the nine
  published documents and all 33 tables' rows are unchanged. The
  existing checks passed and were rolled back. The W7 rules asked read
  only: 8 contents accepted, exactly the 16 expected refusals. 5
  export lines replaced by 5; roles export unchanged.
- Shared structure after W7: `2e34b285…ae79b87a`; it differs from the
  rehearsed `f3dab489…2e58dde0` in the same two known lines (how two
  older CHECK constraints are printed), compared line by line.
- Through the owner's running backend right after: the public content
  route answers with the nine documents (no new field stored), the
  admin routes 401.
- Docker Desktop was not running; Claude Code started it for the run
  and stopped it afterwards. No Supabase container came up.

### Published through the page — 2026-12-28, 21:53–21:56 PHT: PASS

The owner: "yes, open the window and upload and publish the 2 videos";
in a separate Edge window the owner signed in to.

- Nothing else was waiting to be published.
- Uploaded in Reviews → Video reviews: Sam's cut (cleaned by the
  backend to 720 × 1280, 19.3 s, 2.2 MB) and Alex's video (1080 × 606,
  28.7 s, 2.5 MB); both stored files have picture and sound.
- Words: "Sam Pinto Semerad", quote "It came out perfect."; "Alex
  Gonzaga", quote "Sobrang good din sila, sobrang bait ng owner" (the
  company's own wording of her review, already on the site as a
  notable mention). No line under either name.
- Saved as a draft at 21:54 PHT (the public content was unchanged by
  it), previewed, then "Publish all photos" at **21:55:21 PHT**
  ("Goes live: Reviews.").
- Afterwards, without a login: only `photos.reviews_videos` changed;
  every other document and photo field is as before; both videos
  answer 200 whole and in parts (H.264 with AAC sound), their stills
  200.
- On the public page (a second tab, no login): the row is "1–3 of 7"
  and starts with the two video cards; after a click each plays with
  its sound, whole (the upright one upright), and closing stops it.
- The first try of the upload script stopped early on the "Required."
  note under the still-empty name box, which it took for an upload
  error. Nothing was uploaded twice: the page's state was read first,
  then the script went on from there.
- The window was signed out and closed.

### Mention hidden and the studio's name added — 2026-12-28, 22:25–22:27 PHT: PASS

The owner: "yes, hide the mention and add the studio name". In a
separate Edge window the owner signed in to.

- Before: nothing was waiting to be published.
- Reviews → Mentions → the mention by Alex Gonzaga: "Hide this mention
  on the website" ticked (her words stay in storage; her video review
  says the same). Reviews → Video reviews → Sam Pinto Semerad: line
  under the name "Azure Form Pilates Studio" (she names the studio in
  her own video; the published project carries that title). Saved as
  drafts at 22:25:14 PHT; the website was unchanged by the drafts.
- Both previewed, then published, each on its expected question:
  Reviews text at 22:26:54 PHT, Photos at 22:27:04 PHT ("Goes live:
  Reviews.").
- Afterwards, without a login: only the second mention's `hidden`
  (false → true) and the first video review's `detail` ("" → "Azure
  Form Pilates Studio") changed; every other document, field, review
  and video is as before. The public row has 6 cards ("1–3 of 6"): the
  two video reviews and the four written reviews, no mention.
- Found on the way: "Azure Form Pilates Studio · Video review" was cut
  with "…" wherever a card is narrower than 335 px (a phone, a window
  of about 1000 to 1100 px). Fixed in `src/pages/Testimonials.jsx`:
  the line under the name is the line from Website Management alone,
  or "Video review" when there is none. Checked on the real page at
  1440, 1100, 1024, 390 and 360 px: whole everywhere, the two video
  pictures level. Checks: frontend and shared 381/381, lint, build,
  Website browser suite 363/363.
- The window was signed out and closed.

### A video reviewer's home and the Reviews background — looked at 2026-12-28

The owner asked whether the home of one of the video reviewers is on
the Projects page, and whether the Reviews background shows the same
cabinet as that review.

- The Reviews background of that evening was a different room: the
  living room of Two Roxas Triangle Residence, a dark grey wall with
  a dark cabinet lit from below. The video shows cream walls and
  cabinets with cane fronts in wood frames with brass handles.
- One published project shows the same door style, floating units and
  floor as the video; the owner then confirmed it is that home. No
  photo of the project (nor any folder photo) shows the room of the
  video. Which project it is, is not written in this public
  repository.
- Nothing was renamed, relinked or republished. A side-by-side
  picture for the owner is outside the repository (the
  `reviews-section` folder of `Documents\Braunwork asset review`).

### Reviews background replaced — 2026-12-28, 23:26 PHT: PASS

The owner asked for a proposal, got three (the kitchen, the
living-room wall unit with open shelves, the vanity of Alabang
Residence, each shown behind the real section on a laptop and a phone
in a private preview page outside the repository, with the wall unit
recommended) and answered "yes, use the living-room shelves and
publish it". In a separate Edge window the owner signed in to.

- The photo is the project's fourth photo (the company's file,
  unchanged, 1024 × 1024 px; copy `reviews-A155.jpg` in
  `Documents\Braunwork website uploads\2026-12-28 reviews`). Told
  to the owner before the choice: it is smaller than the 1500 px
  photo before it, so a little softer behind the dark veil.
- Before: nothing was waiting to be published. Reviews → Reviews →
  Section photo: uploaded (23:26:06), description "A living room wall
  unit with open shelves, plants and books", part to keep in view
  centre; saved as a draft at 23:26:12 PHT; the website unchanged by
  the draft. Previewed, then published at 23:26:54 PHT on the
  expected question ("Goes live: Reviews.").
- Afterwards, without a login: only `photos.reviews` changed; every
  other document and photo field is as before; the new photo answers
  200 (WebP); the earlier one answers 404 on the website photo route
  (its file stays in the private bucket; the same picture is still
  that project's own photo on its page).
- The public section looked at 1440, 1100, 1024, 390 and 360 px: six
  cards, the new photo behind them, nothing cut, no sideways overflow.
- The first run of the publish step stopped before anything was
  published (the preview was already open, so there was no "Preview"
  button to press); the second run published.
- The window was signed out and closed.

### Not verified

A real phone, Safari (sound after a tap) and Firefox; replacing,
reordering or removing a video review on the live system; a non-admin
staff member; a production host (does it have `ffmpeg`?).

### Open

- The four new stills of the home tour are unused.

Committed on `arvin` and pushed at the owner's request ("yes, commit
to arvin and push it") the same night (`1b613d0`). The hidden
mention, the studio line and the one-line fix came after that push
(`3eea6a0`, pushed), the new Reviews background after that.

## Before and After folder: six Build Journey drafts (2026-12-29) — two on published projects and four new projects, saved through the page and then all six PUBLISHED at the owner's request (02:53–02:55 PHT); no code or database change

**The request.** The owner added a folder "Before and After" to the
company folder on this PC (five numbered folders: six promotional
videos and four photos) and asked for pictures taken from them in
Projects and the Build Journey: watch every video first, compare with
the published projects second, add only what is missing, never upload
the videos themselves, no duplicate project or photo, no invented
name or detail, and "Do not publish or deploy anything."

**What was looked at.** All six videos from start to end (one frame a
second, then finer frames around the useful moments); all 54
published projects with their 214 photos (fetched without a login);
the company's own photo folders for originals of the same rooms. Five
videos are 720 px, one is 1080 px, and all carry text, frames or a
logo over the picture, so a video frame is used only where no photo
exists.

**Per folder.**

| Folder | Source | Project | Result |
| --- | --- | --- | --- |
| 1 | 1 video (0:37), 4 photos | "Mandaluyong Residence" (certain: the video's finished shot is the published photo) | Draft saved: Build Journey only. Three of the folder's installation photos added; the published photo reused. No video frame used. |
| 2, 0:31–0:54 | 1 video (1:00) | "White Coat Manila, Makati" (certain: both published photos appear in the video) | Draft saved: Build Journey and one more gallery picture. Three frames added (0:34, 0:42, 0:52); the published rail-wall photo reused. |
| 2, 0:00–0:29 and 5, video 1 | 2 videos | A tailoring shop in Makati City; not on the website (the published "Suit It Up, Molito" is a different shop) | New project "Suit It Up, Makati", draft: 5 pictures from the videos, Build Journey. |
| 3 | 1 video (0:42) | A main kitchen in Mandaluyong City; not on the website (a different room from Mandaluyong Residence) | New project "Mandaluyong Main Kitchen", draft: 2 of the company's own photos and 3 video frames, Build Journey. |
| 4 | 1 video (0:40) | A home in Antipolo, Rizal; not on the website | New project "Antipolo Residence", draft: 4 pictures from the video, Build Journey. |
| 5, video 2 | 1 video (0:41) | A home in Quezon City; not on the website | New project "Quezon City Media Cabinet and Vanity", draft: 4 pictures from the video, Build Journey. |

**The two drafts (2026-12-29, 01:38–01:46 PHT; the owner's "yes, open
the window and save both as drafts"; a separate Edge window the owner
signed in to, signed out and closed afterwards).**

- **Mandaluyong Residence, draft saved 01:41:06 PHT.** Bare shell =
  the cabinet carcasses in place (folder photo, the logo strip at its
  lower edge cut off, 1080 × 870); Build-out = the appliances being
  fitted (1080 × 870); Turnover and After = the published photo
  (1500 px, unchanged, not uploaded again); Before = the wide
  installation photo (1080 × 900). Descriptions: "Cabinet carcasses in
  place, before doors and fronts.", "Appliances being fitted into the
  base units.", the standard Turnover sentence, "The same kitchen
  during installation and finished." The gallery stays the one
  published photo. The folder's fourth photo (a title card) is not
  used.
- **White Coat Manila, Makati, draft saved 01:45:32 PHT.** Bare shell
  and Before = the bare steel wall (video 0:34; a faint overlay letter
  removed, 892 × 908 after enlarging: the softest picture of the set);
  Build-out = the published rail-wall photo (it moves from the gallery
  into the journey, as every Build-out photo does); Turnover and After
  = the stocked racks (0:52, 1328 × 1328); one more gallery picture,
  the shelves and counter in use (0:42, 992 × 1360). Descriptions:
  "The bare wall before the display racks.", "Display rails installed
  along the wall.", the standard Turnover sentence, "The same wall
  before the racks and with the shop stocked." The cover stays the
  published counter photo.
- **Checked:** each Preview at desktop width and at a 390 px phone
  width (four entries, every picture loads, the Before / After line
  works, no sideways overflow; screenshots looked at); both pages show
  "Published · changes not published yet"; without a login both
  project pages are byte for byte what they were, the list still has
  the same 54 projects in the same order, and only Matcha Mama has a
  journey; the ten source files are unchanged.
- **Not done on purpose:** no publish, no video upload, no code, SQL
  or setting. No tests were run (no code
  changed).

**The four new projects (2026-12-29, 02:04–02:09 PHT; the owner's
"yes, make the four new projects as drafts"; a separate Edge window
the owner signed in to, signed out and closed afterwards).** Each is a
new project record (Completed, no dates, the internal name equal to
the public title, no client name) with its pictures uploaded one by
one and a Website draft saved with "Save draft"; Publish was never
pressed. Frames of the 720 px videos were enlarged to twice their size
on copies (the 1080 px video's frames are at their own size); the
first picture of each is the cover, the Turnover and the After; the
standard Turnover sentence is kept.

- **"Suit It Up, Makati"** (Office / Store Installation, Makati City;
  draft saved 02:04:40 PHT). 1 the display wall with the suit racks
  (folder 2 video, 0:24; cover, Turnover, After); 2 the counter (0:18,
  the word "After" over the picture removed); 3 the fitting rooms
  (0:28); 4 the curved walls in bare boards (folder 5 video 1, 0:13;
  Bare shell and Before); 5 the lit shelves and base cabinets
  installed (folder 2 video, 0:12; Build-out). Gallery: 1 to 3.
- **"Mandaluyong Main Kitchen"** (Modular Cabinetry, Mandaluyong City;
  draft saved 02:05:44 PHT). 1 the corner with the sink (the company's
  own photo, 1500 px, unchanged; cover, Turnover, After); 2 the range
  side (video 0:25, the word "After" removed); 3 the drawers (the
  company's own photo, unchanged); 4 the kitchen with its old cabinets
  (0:06; Bare shell and Before; 540 × 670, the softest picture of the
  four sets, and it shows the household's dishes on the counter); 5
  the new cabinets going in (0:13; Build-out). The third company photo
  of this kitchen (a refrigerator with personal magnets) is not used.
- **"Antipolo Residence"** (Modular Cabinetry, Antipolo, Rizal; draft
  saved 02:06:45 PHT, one description reworded and saved again at
  02:09:12). 1 the entertainment-room wall unit (video 0:14; cover,
  Turnover, After); 2 the TV cabinet of the master bedroom (0:24); 3
  the bare wall (0:05; Bare shell and Before); 4 the first cabinet
  carcass (0:09; Build-out; 792 × 440, small and soft, the only
  installation moment without a worker in view).
- **"Quezon City Media Cabinet and Vanity"** (Modular Cabinetry,
  Quezon City; draft saved 02:07:42 PHT). 1 the media cabinet (folder
  5 video 2, 0:10; cover, Turnover, After); 2 a bathroom vanity
  (0:24); 3 the living-room wall taped out for the cabinet (0:06; Bare
  shell and Before); 4 a bathroom mirror cabinet being fitted (0:20;
  Build-out).
- **Left out on purpose:** every frame with workers in view, a vanity
  with toiletries, a cabinet detail that shows a safe, collage and
  title frames.
- **Checked:** each Preview at desktop width and at a 390 px phone
  width (four entries, every picture loads, no sideways overflow;
  the desktop screenshots looked at); each page shows "Draft · not
  published"; without a login the list is the same 54 projects in the
  same order after every save, none of the four new addresses
  answers (404), the two earlier drafts' pages are unchanged and only
  Matcha Mama has a journey; the ten source files are unchanged; the
  test window signed out and closed.
- **Known limits:** the Build Journey frame is wide, so an upright
  picture shows its middle band there (whole in the gallery and full
  screen); most pictures are video frames, softer than photos.

**All six published (2026-12-29, 02:53–02:55 PHT; the owner's "yes,
open the window and publish all six drafts"; a separate Edge window
the owner signed in to after one refused sign-in attempt, signed out
and closed afterwards).** With the page's own Publish or Publish
changes button and its question, one project at a time, each a
cleanly saved draft with the Build Journey on:

| Order | Project | Published (PHT) | Button |
| --- | --- | --- | --- |
| 1 | Quezon City Media Cabinet and Vanity | 02:53:55 | Publish |
| 2 | Antipolo Residence | 02:54:10 | Publish |
| 3 | Mandaluyong Main Kitchen | 02:54:22 | Publish |
| 4 | White Coat Manila, Makati | 02:54:36 | Publish changes |
| 5 | Suit It Up, Makati | 02:54:49 | Publish |
| 6 | Mandaluyong Residence | 02:55:03 | Publish changes |

- **The order was chosen** (Claude Code, told to the owner first): the
  newest published project with a journey is the one the home page
  shows, so Mandaluyong Residence (photos, not video frames) went
  last; behind the six starred projects the list now reads
  Mandaluyong Residence, Suit It Up, Makati, White Coat Manila,
  Makati, Mandaluyong Main Kitchen, Antipolo Residence, Quezon City
  Media Cabinet and Vanity, then every other project in the same
  order as before (compared without a login).
- **What visitors get (checked without a login):** 58 published
  projects (54 before); each of the six pages answers with its
  journey switched on and every picture it names answers 200; seven
  projects have a Build Journey (the six and Matcha Mama).
- **Looked at in a headless browser without a login, 1440 × 900 and a
  390 × 844 phone:** the home page's Build Journey section shows
  Mandaluyong Residence with "View project" (no sample pictures); the
  six project pages each load with four journey entries, the Before /
  After line and no broken picture or sideways overflow; the
  all-projects page says "58 projects" and starts with the six
  starred ones. Screenshots looked at.
- **Not done:** no rename, no star given or taken, no highlight
  changed, no video uploaded, no code, SQL or setting. No tests were
  run (no code changed).

**Open for the owner.** (1) The four new names were placeholders and
are live now ("Suit It Up, Makati" names a client's business). (2) As
for every published picture: the clients' agreement. (3) Two soft
pictures: the Mandaluyong Main Kitchen's "before" (it also shows the
household's dishes) and Antipolo's installation frame.

**Files outside the repository.** Upload copies:
`Documents\Braunwork website uploads\2026-12-29 before-after`.
Review page: `Documents\Braunwork asset review\before-after\index.html`.

## Before and After projects: two unpublished, three improved (2026-12-29, 11:08–11:13 PHT)

At the owner's request after a look at the six published pages ("they
are all so low quality"). No code, SQL or setting changed; everything
went through the signed-in page in a separate Edge window the owner
signed in to.

- **Search first:** all 439 pictures of the company's photo folders
  were compared again. They hold one finished photo of the Mandaluyong
  kitchen and two of White Coat Makati (all already on the pages) and
  none of the suit shop, the Antipolo home or the Quezon City cabinets.
- **Better pictures from the same videos:** the videos are 720 px wide
  at a low bit rate, but each shot is a still photo with a slow zoom.
  Every frame of a shot (57 to 204 frames) was lined up to one frame
  and averaged on a double-size grid, then lightly sharpened. Real
  detail only; nothing is generated. Parts under a label, caption or
  logo card were left out of every cut.
- **Unpublished (drafts, photos and journeys kept):** "Quezon City
  Media Cabinet and Vanity" 11:08:59 and "Antipolo Residence" 11:09:12
  PHT. Both addresses answer 404; the public list went 58 → 56.
- **Suit It Up, Makati (Publish changes 11:10:41 PHT):** Before / After
  is the same corner in bare boards and finished (same crop of two
  shots; checked half and half); stages: bare corner, lit shelves and
  cabinets installed, finished corner; cover = the finished corner;
  gallery 3 photos (finished corner, counter and display, fitting
  rooms). The five earlier pictures are unticked.
- **White Coat Manila, Makati (11:12:06 PHT):** Before = a trimmed copy
  of the company's own sharp photo of the empty rails; After = the
  stocked wall from the video, straightened onto that photo with 15
  hand-read points on the wall (the rails coincide); stages: bare
  wall, rails installed, stocked; gallery 5 photos (the two original
  company photos, stocked racks, shelves and counter, counter). The
  three earlier frames are unticked.
- **Mandaluyong Residence (11:12:46 PHT):** one more gallery photo, the
  sink and island from its video (the owner's "add the sink photo");
  journey and text unchanged. Published last on purpose, so the home
  page's Build Journey still shows it.
- **Checked without a login:** 56 projects; after the six starred:
  Mandaluyong Residence, White Coat Manila, Makati, Suit It Up,
  Makati, Mandaluyong Main Kitchen; every picture the three pages name
  answers 200 (5, 7 and 5); the three pages and the home section
  looked at on 1440 and 390 px: four journey entries each, no broken
  picture, no sideways overflow.
- **Kept:** the source folder is untouched (10 files, last changed
  2026-12-28); nothing was deleted; the earlier frames stay in each
  project's internal photos.
- **Open:** the clients' agreement; the pictures are still video
  stills, so the company's original photos would be better if they
  exist; the two unpublished drafts wait for the owner.

## New videos and the White Plains folder: twelve drafts (2026-12-29, 13:53–14:08 PHT) — saved through the page; nine of them published that afternoon (see the next section); no code or database change

The owner added five videos and the folder "Project Location White
Plains Quezon City" to the company folder and asked, under the rules
of the Before and After brief: match them with the published projects,
add pictures and same-angle Build Journeys, make projects where nothing
matches, add each video as the project's film, add yesterday's videos
to yesterday's projects, and show the picks first. Two review rounds
(the page is outside the repository); after the first the owner
answered four questions (White Plains is a Matcha Mama branch; the
Bicol kitchen is a different home from Camarines Sur Residence;
Greenfields stays a draft; the short Pomona film) and asked for every
picture to be AI-sharpened. Then: "yes, open the window and save all as
drafts".

**How the pictures were made.** Video stills as on the morning (all
frames of a shot lined up and averaged on a double-size grid), then
every picked picture through Real-ESRGAN x4plus running on this PC's
graphics chip (no picture left the computer). Before / After pairs were
lined up by hand-read landmarks: North Susana's taped-out wall onto one
of its published photos (12 points); Orient Star's bare wall, which the
video shows in two halves, joined onto the published photo's view;
White Plains' counter under construction onto the finished photo (8
points). The films are the company's videos without sound, logo cards
and shots of household things, enlarged only.

**Saved (a separate Edge window the owner signed in to; "Save draft"
only):**

| Project | State after | What the draft adds |
| --- | --- | --- |
| North Susana Residence | Published · changes not published yet | Build Journey (4 new pictures, the cover as Turnover), film 0:41 |
| Orient Star, Mitsukoshi BGC | Published · changes not published yet | Build Journey (3 new pictures), film 0:13 |
| Pomona Booth, MAFBEX | Published · changes not published yet | 2 gallery photos, film 0:40 |
| Mandaluyong Residence | Published · changes not published yet | film 0:15 |
| Mandaluyong Main Kitchen | Published · changes not published yet | film 0:32 |
| Suit It Up, Makati | Published · changes not published yet | film 0:30 |
| White Coat Manila, Makati | Published · changes not published yet | film 0:24 |
| Matcha Mama, White Plains (new) | Draft · not published | 7 pictures, Build Journey with Before / After |
| Bicol Kitchen, Camarines Sur (new) | Draft · not published | 6 pictures, three stages, film 0:29 |
| Greenfields Country Club Homes Residence (new) | Draft · not published | 4 progress pictures, film 0:13 |
| Antipolo Residence | Draft · not published | film 0:37 |
| Quezon City Media Cabinet and Vanity | Draft · not published | film 0:31 |

**Checked.** After every save the public list was read without a
login: 56 projects, same order. The seven published projects' public
pages were byte for byte as before. The three new addresses and the two
older drafts answer 404. Each draft's Preview was opened at desktop and
at phone width: titles, "Watch the film" with its length, the Build
Journey entries and pictures, no sideways overflow. The home page's
Build Journey is still Mandaluyong Residence. The window was signed out
and closed. Nothing in `Downloads\Braunwork` was changed.

**Found on the way.** After ten film uploads in five minutes (13:53–13:58
PHT) the eleventh was refused four times with the page's general
message (13:58–14:03) and was accepted at 14:08, with the same file:
most likely the backend's upload limit (not looked up). No code was
changed.

**Not done / open.** Nothing is published. No tests were run (no code
changed). The clients' agreement; the three new titles (Claude Code's
suggestions); the internal status of Greenfields ("Ongoing", read from
the video); a real phone, Safari, Firefox.

## New videos and the White Plains folder: nine projects published (2026-12-29, 14:25–14:27 PHT)

The owner: "yes, open the window and publish all except greenfields".
Asked whether "all" includes Antipolo Residence and Quezon City Media
Cabinet and Vanity (unpublished that morning for their picture quality;
only a film was added since), the owner chose "Keep them as drafts".
Done in a separate Edge window the owner signed in to; the order was
told to the owner before the sign-in.

| # | Project | Button | Published (PHT) | Visitors get |
| --- | --- | --- | --- | --- |
| 1 | Pomona Booth, MAFBEX | Publish changes | 14:25:59 | 4 photos, film 0:40 |
| 2 | Orient Star, Mitsukoshi BGC | Publish changes | 14:26:12 | 4 photos, Build Journey, film 0:13 |
| 3 | White Coat Manila, Makati | Publish changes | 14:26:23 | 7 photos, Build Journey, film 0:24 |
| 4 | Suit It Up, Makati | Publish changes | 14:26:39 | 5 photos, Build Journey, film 0:30 |
| 5 | Mandaluyong Main Kitchen | Publish changes | 14:26:44 | 5 photos, Build Journey, film 0:32 |
| 6 | Bicol Kitchen, Camarines Sur | Publish | 14:26:51 | 6 photos, Build Journey (three stages), film 0:29 |
| 7 | North Susana Residence | Publish changes | 14:26:57 | 9 photos, Build Journey, film 0:41 |
| 8 | Matcha Mama, White Plains | Publish | 14:27:03 | 7 photos, Build Journey, no film |
| 9 | Mandaluyong Residence | Publish changes | 14:27:12 | 5 photos, Build Journey, film 0:15 |

(The photo counts include the Build Journey's own pictures; the
galleries show fewer.)

**Checked without a login.** After each publish: every picture the
public copy names answers 200, the film answers in parts (206) and its
still picture 200. Afterwards: 58 published projects; the six starred,
then Mandaluyong Residence, Matcha Mama, White Plains, North Susana
Residence, Bicol Kitchen, Camarines Sur, Mandaluyong Main Kitchen, Suit
It Up, Makati, White Coat Manila, Makati, Orient Star, Mitsukoshi BGC,
Pomona Booth, MAFBEX, then the others as before; all 58 project pages
answer; 9 have a Build Journey and 11 a film; the three drafts
(Greenfields, Antipolo, Quezon City) answer 404; the home page's Build
Journey reads "Mandaluyong Residence". Five of the public pages were
opened in a headless browser at 1440 and 390 px: every picture loaded,
the film tile and the Build Journey are there, no sideways overflow.
The window was signed out and closed.

**Open.** The clients' agreement; the two new titles are Claude Code's
suggestions and went live as they were; a real phone, Safari, Firefox.
No tests were run (no code changed).

## Sharper pictures, new film openings and the film inside the cover (2026-12-29, 15:17–16:20 PHT)

**What the owner asked.** With two screenshots (White Coat's
stocked-racks photo; the Pomona film tile showing a blank golden-brown
picture): that photo "should be the cover for white coat"; "the 4
publish projects we did yesterday, can u ai sharpen them? its a little
blurry"; the still picture of each film "should be the finished
product"; and whether the film should be the project's cover instead,
playing with the mouse over it and pausing on a click ("let me know
first"). A review page was opened at 15:17 PHT (outside the
repository): three covers to try the idea on (a wide, a square and an
upright film), the old and new film stills, and the 22 pictures as
they were and sharpened. The owner asked how it affects Website
Management (it does not: films are edited on the project) and what
happens without a film (the plain cover, as before), then: "yes, open
the window and build the film cover".

**Why the film tiles were blank.** A film's still picture is its first
frame, and the films cut earlier that day started on the source
video's fade-in. That was Claude Code's mistake. Each new cut opens
with 1.5 seconds of the project's finished photo, cropped to the
film's own shape, and dissolves over half a second into the company's
film from its first clear moment.

**Changed on the live system (15:28–15:44 PHT, in a separate Edge
window the owner signed in to).** Drafts were saved first and looked
at in the Preview, then "Publish changes":

| Project | Published (PHT) | What changed |
| --- | --- | --- |
| Pomona Booth, MAFBEX | 15:36:53 | film opening |
| Orient Star, Mitsukoshi BGC | 15:37:11 | film opening |
| White Coat Manila, Makati | 15:37:20 | cover = the stocked racks; 7 sharpened photos; film opening |
| Suit It Up, Makati | 15:37:32 | 5 sharpened photos; film opening |
| Mandaluyong Main Kitchen | 15:37:38 | 5 sharpened photos; film opening |
| Bicol Kitchen, Camarines Sur | 15:37:44 | film opening |
| North Susana Residence | 15:37:50 | film opening |
| Mandaluyong Residence | 15:37:59 | 5 sharpened photos; film opening |

The sharpened pictures took the places of the earlier ones (cover,
Build Journey places, gallery); every description is unchanged. The
earlier pictures stay in each project's internal photos, unticked.
Checked as a visitor after each publish: every picture answers 200,
the film in parts (206) and its still 200, the earlier photos and
films 404, the text identical, 58 projects. The eight new stills were
fetched and looked at: each shows the finished work.

**The Projects list.** A project without a saved change cannot be
published again, so Matcha Mama, White Plains (no change) is now the
ninth of that day's nine instead of the second: the six starred, then
Mandaluyong Residence, North Susana Residence, Bicol Kitchen,
Camarines Sur, Mandaluyong Main Kitchen, Suit It Up, Makati, White
Coat Manila, Makati, Orient Star, Mitsukoshi BGC, Pomona Booth, MAFBEX,
Matcha Mama, White Plains, then the others. The owner was told before
the publish. The home page's Build Journey is still Mandaluyong
Residence.

**Saved as drafts, not published.** New film openings on Matcha Mama
(1:06, saved 15:38:42) and Azure Form Pilates Studio (0:17, 15:39:24):
publishing them would move both up the list, so they wait for the
owner's word; visitors still get their earlier films. Also saved into
the three unpublished drafts: Greenfields (0:14), Antipolo Residence
(0:38), Quezon City Media Cabinet and Vanity (0:32). Joie's film
already opens on the finished shop front and was left alone. The
window was signed out and closed at about 15:44 PHT.

**The film inside the cover (code; built after the window was
closed).** `src/site/CoverFilm.jsx` (new),
`src/components/PortfolioProjectView.jsx`, `src/site/siteLogic.js`
(`filmFillsCover`, with tests), `src/styles/site.css`, the Film card's
sentence in `src/admin/ProjectWebsite.jsx`, and the film checks of
`tools/browser-checks/drive-portfolio.mjs`. How it behaves: `CLAUDE.md`,
"Sharper pictures, film openings and the film in the cover". No
backend, SQL, stored content or permission changed.

**Tried on the real public pages as a visitor (headless Edge, no
login):** North Susana Residence (wide film: fills the cover), White
Coat Manila, Makati (square) and Mandaluyong Residence (upright; both
shown whole over the darkened photo), at 1440 px: no film element
before the mouse comes; playing within a second; a click pauses,
another plays on; mouse away returns to the photo; "Full screen" opens
the dark room, which plays without sound. At 390 px with touch: the
mark reads "Watch the film", a tap opens the film full screen, no
sideways overflow. Three Salcedo Place Residence (no film): the cover
opens the photos as before.

**Tests.** Frontend, shared and tools 522/522; backend not run (no
backend file changed); browser checks 867/867 in one run (Portfolio
154); lint and build pass. The first full run had one failure of 866
(Portfolio 152 of 153), a real flaw: after Escape closed the
full-screen film, the cover started the film again by itself because
the mouse still rested on it. Fixed in `CoverFilm.jsx` (a short quiet
moment after the view closes) and covered by two checks.

**Where things are (outside the repository).** The sharpened pictures:
`Documents\Braunwork website uploads\2026-12-29 sharpened`; the film
cuts: `Documents\Braunwork website uploads\2026-12-29 films\v2`; the
review page: `Documents\Braunwork asset review\film-cover`.

**Matcha Mama and Azure Form published (16:32 PHT).** Asked whether
to publish the two waiting openings, the owner said yes. Before
opening the window Claude Code checked where the two would land and
corrected its own earlier statement ("just after yesterday's
projects"): a published change goes to the very front of the projects
without a star, so both would move from places 56 and 57 to 7 and 8,
and Matcha Mama, having a Build Journey, would replace Mandaluyong
Residence on the home page. With that explained in simple terms, the
owner chose: "publish both, because azure and matcha mama is the most
beautiful projects of braunwork". In a separate Edge window the owner
signed in to: "Publish changes" for Azure Form Pilates Studio at
16:32:07 and Matcha Mama at 16:32:22 PHT (Matcha Mama last, so it
leads; Claude Code's choice, told to the owner first). Checked as a
visitor: both keep their photos (8 and 9) and text, the new films
answer in parts (17 s and 66 s) with stills that show the finished
shop and studio, the earlier films answer 404, 58 projects. The list
after the six starred: Matcha Mama, Azure Form Pilates Studio,
Mandaluyong Residence, North Susana Residence, and on as before. The
home page (opened in a headless browser): the Build Journey reads
"Matcha Mama" with "View project"; the first screen still shows
Matcha Mama, Azure Form and Joie. The window was signed out and
closed.

**Open.** The clients' agreement; a real phone, Safari,
Firefox. The code was committed and pushed at the owner's request
(`f00c2df`, about 16:18 PHT).

## Third round of new folders: nine drafts; Build Journeys with two stages or a Before / After alone (P7) (2026-12-29, about 17:10–21:10 PHT) — drafts saved through the page (19:17–19:20 PHT), nothing published; the rule built and tested on this PC; its database script P7 applied on the shared database (about 20:30 PHT); committed and pushed (`e95743e`, about 20:41 PHT); Irunin West's Before / After saved as a draft (21:08 PHT); nine drafts published at the owner's request (21:28–21:30 PHT)

**What the owner asked.** New project folders were added to the
company folder (read only). "Same thing": match the videos with the
projects on the website, add pictures, the film and a Build Journey,
always enlarge the videos with AI and sharpen the blurry pictures,
and use the notepads for the descriptions. After the picks page
(`Documents\Braunwork asset review\round3\index.html`, outside the
repository) and two rounds of answers: "yes, open the window and save
as drafts, build the rule".

**What was saved (drafts only).** In a separate Edge window the owner
signed in to, 19:17–19:20 PHT:

| Project | Saved in its draft |
| --- | --- |
| West Gallery Place Residence | 1 more photo (the living room), a description edit |
| Avida Verge Residence | 2 more photos, one more sentence |
| Alabang Residence | one more sentence |
| Irunin West Residence | 3 more photos, one sentence, a film (0:30) |
| Central Azucarera de Bais Office Pantry | a film (0:29) |
| Silang Residence | a film (0:21) |
| Viro Homes Kaia Unit, Worldbex 2026 | a film (0:14) |
| Viro Homes Sydney Unit, Worldbex 2026 | a film (0:14) |
| NEW: Bagong Pag-asa, Quezon City | 5 photos, a film (0:26), a first website draft |

Before the saves a look-only pass found all eight projects and their
drafts clean. After every save the public page and the public list
were read without a login: unchanged, 58 projects in the same order.
A second pass read back every tick, film and description: as planned.
The window was signed out and closed at 19:21 PHT. Six films went up
in two minutes (the limit is ten in ten minutes).

**How the pictures and films were made.** The films are cuts of the
company's videos (14 to 30 s, each opening on the finished work, no
sound), enlarged frame by frame with Real-ESRGAN's compact model on
this PC. Pictures from video were stacked from every frame of their
shot on a double-size grid and then AI-sharpened; nothing is added or
removed. Exhibit visitors' faces are not in the cuts.

**Answers from the owner.** The two notepads were empty ("no need").
The title stays "Irunin West". What Bagong Pag-asa is, is not known
yet (type and title are placeholders). Names of well-known clients on
their projects: "they are ok since all of this is posted on the
instagram account already"; one such sentence is in a draft, two are
held for a confirmation each (a business's ownership, a name's
spelling).

**Held.** West Gallery Place's Build Journey (no usable bare-room
picture). Irunin West's Before / After: prepared on this PC (the
"From this" shot with its caption filled from the three frames that
show the bare photo before the caption is typed in; a matching crop
of the finished kitchen), not uploaded; it needs the rule below on
the shared database.

**The "2 or 3" rule.** The owner asked whether three stages are
really needed. Built: a Build Journey can be switched on with a
Before and After photo, or with two of the three stages. A project's
page shows the places that have a photo; a Before / After alone
stands at full width under "Before and after.". The home page takes
only a journey with all three stages, so it does not change. The
card on the Website tab says under its switch what visitors will see.
Files: `shared/projectWebsiteSpec.js`, `src/admin/projectWebsite.js`,
`src/admin/ProjectWebsite.jsx`, `src/site/journey.js`,
`src/components/PortfolioProjectView.jsx`, their tests, and
`tools/browser-checks/drive-portfolio.mjs`. Website Management was
not touched (one sentence there now says a little too much: the home
page needs all three stages).

**The database part (P7).**
`backend/sql/p7_project_journey_two.sql` and its rollback replace the
text of the one function that checks a saved draft; one condition
changes. No table, row, right or role changes and every stored
journey stays valid. Runner phases P38/P39 were added
(`tools/shared-db/apply.mjs`, `sql/journey_two_snapshot.sql`,
`sql/verify_journey_two.sql`), with a rehearsal and a stack check
(`tools/projects-sql/rehearse-p7.mjs`, `stack-check-p7.mjs`).

**Shared stage for P7, 2026-12-29, 20:28–20:31 PHT: PASS.** Shown the
change and asked, the owner answered "yes, open the window and run
the database change" and pasted the connection string into the
runner's window themselves (`node tools/shared-db/apply.mjs
--from=P38`; Claude Code never saw that window).

- **P0 (20:28):** the same database as after the video reviews stage
  (structure `2e34b285…ae79b87a`), no errors, backup copy saved (33
  tables), nothing waiting on locks.
- **P38 (20:29):** readiness as expected (the function has its P5
  text; 63 drafts, 58 published copies, 33 films; 11 drafts and 9
  published copies have a journey, none of a kind the rollback would
  refuse); the existing checks passed; dry run 0 errors, `ROLLBACK`
  (1.5 s); every snapshot and export identical before and after.
- **P39 (20:30):** `COMMIT` at about 20:30:02 PHT (1.6 s). From
  outside: the function has the P7 text (md5 `43762c13…`), its owner,
  rights and settings as before; every other function, table, role,
  membership and right, and the rows of all 33 tables, unchanged. The
  existing checks (inquiries, staff, BW001, website) and the journey
  checks with the real administrator and staff member passed and
  were rolled back: a Before / After alone, one stage with the pair
  and two stages are stored switched on, and the two-stage one is
  published and read by the public side; exactly the 14 expected
  refusals. 3 export lines replaced by 5; roles export
  unchanged; no recovery report.
- Shared structure after P7: `45e042ce…2834e0608`. It differs from
  the rehearsed `9c92409c…f0bd9de2fb` in the same two known lines
  (how two older CHECK constraints are printed), compared line by
  line.
- Through the owner's running backend right after: the public list
  answers with the same 58 projects in the same order; the admin
  routes answer 401 without a login.
- Docker Desktop was started for the run and stopped after it; the
  runner's window is closed. A second run is refused by the readiness
  check and needs the owner's new approval anyway.

**Checks and results.**

- Frontend, shared and tools unit tests: 534/534 (frontend and
  shared 389, tools 145). First run after the rule change: 7 failed,
  all tests that held the old rule; updated.
- Backend: 534/534 (first run 533: one test held the old rule).
- Browser checks: 881/881 in one run (all ten suites; Portfolio 168, was 154). The Portfolio suite's first run had
  one failure, a mistake in a new check (it measured while the
  section was still sliding in).
- Lint and build: pass.
- Rehearsal on a throwaway container (helper agent; Claude Code read
  the logs and checked the pins): 50/50, twice; the database accepts
  exactly the 1,397 of 31,250 journeys that the shared rules accept;
  stack check 29/29; the runner through P39 every phase as expected,
  structure after it `9c92409c…f0bd9de2fb` (3 export lines replaced
  by 5), a second run refused at the readiness check, the run with a
  backup the same. Two of the helper's new unit tests failed on their
  first run (its own mistakes, corrected).
- Docker Desktop was started for the rehearsal and stopped after it;
  the container and network are removed. The shared database, the
  local Supabase stack and `.env` were not touched.

**Irunin West's Before / After saved as a draft (21:07–21:08 PHT).**
At the owner's word ("then open the window"), in a separate Edge
window the owner signed in to: a look-only pass found the draft as
expected (4 pictures, a film, the Build Journey empty and its switch
off); then the Before and the After were uploaded on the Build
Journey card (photos 5 and 6), the Before / After sentence was typed
in, the switch turned on, and the draft saved at 21:08:09 PHT ("Draft
saved"). The line under the switch read: "On. Visitors see Before /
After on the project's page once this draft is published. Not on the
home page: that takes all three stages". The Preview shows the pair
at full width under "Before and after.". Without a login afterwards:
the public page is unchanged (1 photo, no journey, no film) and the
list has the same 58 projects in the same order. Signed out, window
closed. The After is a matching crop of a photo already in the
draft, so it shows once more in the draft's gallery.

**Two more name lines and one sentence in Website Management
(21:15–21:22 PHT).** The owner confirmed that Sam Pinto Semerad owns
Azure Form Pilates Studio and the spelling of one residence client's
name (Claude Code had asked: the company's folder spells it
differently), and said "yes do all three". In a separate Edge window the
owner signed in to: "The studio of Sam Pinto Semerad." was added to
Azure Form Pilates Studio's description (draft saved 21:20:55 PHT;
that project now shows "Published · changes not published yet") and
"The home of Joyce Pring." to Silang Residence's (draft saved
21:21:03 PHT). After each save the public page and the list of 58
projects were unchanged without a login. Signed out, window closed.
In the code, the Build Journey information card of Website Management
now says the home page shows "the newest published project that has
it switched on with all three stages" (and the same in its line about
sample images); a picture of the real card was taken for the owner
(look only). Website browser suite after it: 363/363. What Bagong
Pag-asa is, the owner does not know yet.

**Nine drafts published (21:28–21:30 PHT).** The owner: "yes, open
the window and publish all the drafts". Before the sign-in Claude
Code told the owner the order, where every project lands (checked
against the live list, not estimated), that Matcha Mama moves from
7th to 14th, that the home page's Build Journey stays Matcha Mama's,
that three names go public, and that Bagong Pag-asa would be held
back. The owner then signed in. "Publish changes", each followed by a
read of the visitor's answer without a login:

| Time (PHT) | Project | Live now | Place |
| --- | --- | --- | --- |
| 21:28:34 | Alabang Residence | the name line | 1 (starred) |
| 21:28:56 | Central Azucarera de Bais Office Pantry | film 0:29 | 6 (starred) |
| 21:29:05 | Viro Homes Sydney Unit, Worldbex 2026 | film 0:14 | 26 → 13 |
| 21:29:14 | Viro Homes Kaia Unit, Worldbex 2026 | film 0:14 | 19 → 12 |
| 21:29:28 | Avida Verge Residence | 6 → 8 photos, one sentence | 30 → 11 |
| 21:29:42 | West Gallery Place Residence | 1 → 2 photos, new description | 45 → 10 |
| 21:29:54 | Silang Residence | film 0:21, the name line | 21 → 9 |
| 21:30:02 | Irunin West Residence | 1 → 6 photos, film 0:30, a Before / After | 33 → 8 |
| 21:30:11 | Azure Form Pilates Studio | the name line | 8 → 7 |

For each: title, place, type, year, cover and the earlier photos
unchanged; every picture answers 200; every film answers in parts and
has its still. Afterwards, without a login: 58 projects; the list
after the six starred is Azure Form Pilates Studio, Irunin West
Residence, Silang Residence, West Gallery Place Residence, Avida
Verge Residence, Viro Homes Kaia Unit, Viro Homes Sydney Unit, Matcha
Mama (14th), then the others as before; the home page's Build Journey
is Matcha Mama's (worked out with the site's own function and seen on
the page); the first-screen highlights are unchanged; 16 published
projects have a film and 10 a Build Journey. Irunin West's public
page was looked at as a visitor at 1440 and 390 px: the Before /
After stands alone under "Before and after.", the film mark is on the
cover, no broken picture, nothing wider than the screen. Signed out,
window closed (21:30 PHT).

**Not published.** "Bagong Pag-asa, Quezon City" (Claude Code's
decision although the owner said "all": what it is, is not known, so
its public type would be a guess, and it shows a bare site only) and
the three older drafts (Greenfields Country Club Homes Residence,
Antipolo Residence, Quezon City Media Cabinet and Vanity). Their
addresses answer 404.

**Open.** Whether to publish Bagong Pag-asa (the owner's word); what
it is; the clients' agreement; a real phone, Safari, Firefox.

## Next steps

- **2026-12-28:** the Reviews section has a real project photo behind
  it and the reviews in a new order, published through the page at the
  owner's request (18:45 PHT); no code changed (see "Reviews section: a
  real project photo behind the reviews and a new order").

- **2026-12-27 (late night):** the "Website order" page is replaced by a
  star beside each project (at most six featured, shown first on the
  website) and the status row above the Projects list is shorter (see
  "Featured projects: a star beside each project …"). Built and tested
  on this PC; the six approved projects are featured since 23:15 PHT;
  committed and pushed at the owner's word (about 23:20 PHT).

- **2026-12-27 (night):** the all-projects page (`/portfolio`) and the
  order of the projects on the website are built, tested on this PC,
  committed and pushed; the order's script P6 is on the shared database
  since about 20:12 PHT (see "All projects page and the order of the
  projects on the website (P6)"). No order is saved. Next, only when the
  owner asks: a look at the "Website order" view through the signed-in
  page, and saving an order (it changes the live website).

- **2026-12-27:** the admin look is lightened to "soft charcoal" at the
  owner's choice (see that section; committed and pushed, `4a54a89`),
  then one step lighter at the owner's request (committed and pushed
  the same night).

- **2026-12-26 (night):** the admin pages made calm and dark, the
  sign-in error handling and the quicker confirmations are built, tested
  on this PC, committed and pushed (`435b0a7`). The live email check
  passed (see "Live email check"): a confirmation reaches Resend 1.5 s
  after a submission, and the owner's test reply was in their Gmail Inbox.
  Still open: Resend's delivery reports (with hosting); a customer who
  says a reply never came should check their spam folder.

- **2026-12-26:** the full-screen view has one fixed frame at the
  owner's request (see "The full-screen view's fixed frame"); committed
  and pushed. Next, only when the owner asks: A046, a description for
  Interior Fit-out.

- **2026-12-25 (night):** the pages of their own (services, materials,
  the team) and the home Services tiles are made clean and level at the
  owner's request (see "Services, Materials and the team made clean and
  level"); committed and pushed. Next, only when the owner asks: A046, a
  description for Interior Fit-out.

- **2026-12-25 (night):** W6, more places for the website's own
  pictures and words, is built and tested on this PC (see "More places
  for the website's own pictures and words (W6)"); its script is on
  the shared database since about 20:39 PHT (P32/P33, every phase as
  expected, the owner's "yes, open the window and run the database
  change"); committed and pushed (`068008d`). 12 photos are published
  in the new places since 21:34 PHT at the owner's request (A046 held
  back); the record committed and pushed (`69655a3`). Next, only when
  the owner asks: A046, a description for Interior Fit-out.
- **2026-12-25 (night):** project films ("Watch the film") are built,
  the database script P5 is on the shared database since about 01:23
  PHT, and the films of Joie, Azure Form Pilates Studio and Matcha
  Mama are published since 02:40 PHT at the owner's request (see
  "Project films (P5)"); committed and pushed (`6b6b2b2`). The pale
  Close bar in the admin Preview is fixed (see "Project films (P5)",
  "Not done, not verified"). Next, only when the owner asks: the condo
  project (parked), a caption per project picture.
- **2026-12-24 (evening):** the highlights of the first screen, a
  video behind Process and more team pictures are built and tested on
  this PC (see "Highlights of the first screen, a video behind
  Process, more team pictures (W5)"); committed on `arvin`
  (`eb919ad`, not pushed); the script W5 is on the shared database
  since 17:56 PHT. The Process video is published since 18:05 PHT at
  the owner's request; its caption and Pause button were moved below
  the top bar (committed and pushed, `8398636`). The three commercial
  projects are published since 18:55 PHT at the owner's request (see
  "Three commercial projects published"). The team picture was
  replaced and 7 further team pictures published at 19:35 PHT at the
  owner's request (see "Team pictures published"). Matcha Mama's
  Build Journey was renewed and its first two stages renamed "Bare
  shell" and "Build-out" (published 20:43 PHT at the owner's request;
  see "Matcha Mama's Build Journey renewed"), then changed again to
  the bare corner with a worker retouched out and a same-corner
  Before / After (published 21:21 PHT; see "Matcha Mama's Build
  Journey: the bare corner"), and its After set to the Turnover photo
  (published 21:57 PHT; see "Matcha Mama's Build Journey: After is now
  the Turnover photo"). Next, only when the
  owner asks: highlights if the automatic choice should change.
- **2026-12-24 (afternoon):** the full-screen view of the service
  pictures is fixed (not committed yet), the Home video is the cut
  from the company's day-two reel (published 15:21 PHT at the owner's
  request) and three commercial projects are saved as unpublished
  drafts (see "Services full-screen view fixed; Home video replaced;
  three commercial projects saved as drafts"). Next: the owner's look
  at the three previews and their word to publish (given that
  evening; published 18:54–18:55 PHT); then the parts
  that need a database change (a video behind Process, the Home cards
  chosen in Website Management, team pictures on About, project
  videos), each explained and approved before it runs.
- **2026-12-24:** several pictures per service and material are built
  and tested on this PC, committed on `arvin` (`04b5a46`, not
  pushed), and the database script W4 is on the shared database since
  08:54 PHT (see "Several pictures per service and material"). The
  first company pictures were uploaded and published through the page
  at 09:12 PHT at the owner's request (Services, three further
  services, Materials). Next, the owner's: the clients' agreement for
  the pictures of their homes and shops, the company's confirmation of
  the material names, a picture for "2D & 3D Design Layout and
  Visualization", and the photos of the other sections (14 sample
  photos are left).
- **2026-12-23:** the public website was rebuilt in the design the
  owner approved (see "Public website rebuilt in the approved dark
  design"; committed and pushed that day) and the Build Journey came
  back that evening (see "Build Journey"; its database script is on the
  shared database since 21:32 PHT; committed and pushed). After the
  owner's look it was reworked the same night (see "Build Journey
  reworked": four entries as in round 26, a switch, a description per
  entry, uploads on the card; committed and, with the footer wordmark,
  pushed on 2026-12-24 at the owner's word: local and remote at
  `07fe3b0`, checked 2026-12-24, 08:27 PHT). Its
  second database script (P4) is on the shared database since 23:01
  PHT that night, so a Build Journey can be saved on the live system.
  Next: the owner's look at the Build Journey card on a project
  through the real signed-in page.
  Braunwork's own photos, progress photos for a project's journey and
  an official light logo are still needed.
- **Execution order since 2026-12-12 (owner):** one Admin page at a time;
  Website Management first, then Projects, the Project Website tab and
  Portfolio, Customers, Dashboard, Staff/Settings/Audit, production
  readiness (roadmap, "Development sequence"). **Current next steps
  (2026-12-14):** Website Management is verified on the live system
  (W2 applied 2026-12-13, real-use test 2026-12-14); Projects is built
  and tested on this PC, and its database stage is on the shared
  database (2026-12-14, 21:09 PHT), switched on and verified by a
  real-use test the same evening. **2026-12-15:** the Project Website
  tab and the public Portfolio are built and tested on this PC, and its
  database script is on the shared database (2026-12-15, 10:48 PHT);
  the controlled real-use test with live publishing passed the same
  day (13:00–13:58 PHT), and the feature was switched on for normal
  use at 15:01 PHT with nothing published; a first real Portfolio
  draft ("Valle Verde Residence") was prepared at 15:38 PHT from the
  company profile and published at 15:46 PHT at the owner's request;
  next: the owner's decision on a working email sender for staff
  invitations, more Portfolio projects as the owner asks, then
  Customers. **Later on 2026-12-15:** Website Management was reworked
  at the owner's request (photos and video inside each section's tab,
  a Home video upload, core values with two texts); built and tested on
  this PC only; the small database update W3 was approved and applied
  on the shared database that evening (18:35 PHT), and the Home video
  and the core values were published through the page at the owner's
  request (18:43 and 18:45 PHT; the clip built into the code is
  removed); next: the owner's decision on a working email sender for
  staff invitations, more Portfolio projects as the owner asks, then
  Customers. **2026-12-16:** Customer Management built and tested on
  this PC (committed, not pushed); its database stage, Migration 1, applied on
  the shared database (P17 `COMMIT` 16:55 PHT, every check passed, no
  recovery needed); switched on at 18:03 PHT at the owner's approval
  and the real-use test passed (18:03–18:10 PHT). Then the Dashboard
  was built and tested on this PC, and a look-only check on the live
  system passed (18:29 PHT; see "Dashboard (roadmap Phase 9)"). Next in
  the approved order: Staff Management, Settings and Audit review. *(Before that, 2026-12-13:)* (1) done: W2 approved and
  applied on the shared database; (2) done 2026-12-14: the first real edit on
  `/admin/website` (change a text, save, preview, publish; upload one
  photo), which is also the first real use of W1's write paths and of
  Supabase Storage; (3) the completion report for Website Management;
  (4) Projects.
- *(Older order, superseded 2026-12-12:)* Development order (approved
  2026-12-09): W1 test preparation and the approved W1 testing and database
  work → Projects → Project Website tab and Portfolio → Customer Management →
  Page Content CMS → Website Photos → Reviews & Mentions → Dashboard
  improvements → Production readiness.
- Local database sessions run through the `offline-db-session` skill
  (verified 2026-12-09), each with its own approval; check free RAM before
  each session. **Current next steps (2026-12-12, W1 switched on):**
  (1) the owner's first save, preview and publish on `/admin/website`
  (the page itself opened for them on 2026-12-12; the tick boxes they
  did not want are gone after a reload); (2) the company's confirmation
  of the Contact and
  Footer values; (3) then the roadmap's next objective, Projects
  (internal). *Done on 2026-12-12:* the owner's approval of the
  residual-risk register (143 IDs); EX-2 (confirmed by the owner); the
  switch (`WEBSITE_CMS_ENABLED=true` in the owner's `backend/.env`, set
  by Claude Code at the owner's request; public side checked through the
  real backend).
  *(Older list, superseded 2026-12-12:)* Current next W1 steps
  (2026-12-11, evening; Session 3 passed 63/63 that evening): (1) the
  shared stage, started by the owner
  with `node tools/shared-db/apply.mjs` (read-only checks and a backup
  copy, then Migration A, the last-admin fix and W1, each after a dry run,
  with functional checks after every step), plus EX-2 in the dashboard;
  (2) the push to `origin/arvin`, once the fix is live on the shared
  database; (3) `WEBSITE_CMS_ENABLED=true` in the backend environment, set
  by the owner, only after W1 is applied there; (4) the owner's approval
  of the residual-risk register. Local sessions need a calm PC (charger
  in, heavy programs closed, no shutdown during the run).
  *(Older list, superseded the same day:)* Current next W1 steps (2026-12-11, after Sessions 3–5):
  the owner's decision on the `admin_update_staff_profile` fix (approve it
  for the local baseline and the shared database, or waive AR-6, which
  changes D-2); if approved: the rebuild applies the fix after Migration A
  with the derived manifest hash, R0 again, Session 3 again (expected
  63/63); then the shared stage, run by the user (read-only checks,
  Migration A, the fix, the W1 migration dry run MG-6 and apply, EX-2 in
  the dashboard, MG-1); the owner's approval of the residual-risk register.
  *(Older list, superseded 2026-12-11:)* Current next W1 steps (G3 round 2, 2026-12-10; each
  needs approval): G3 review of round 2; review of the proposed baseline
  manifest values and the reviewed change that fills them in; the 25
  process-starting unit tests; R0 and its review record; Session 3; writing
  CK-4, CK-6, W-C-c..e, then Session 4 (`--w1-fixtures`); writing Session
  5, then Session 5; the owner's approval of the residual-risk register.
  *(Older list, superseded:)* Next W1 steps (each needs approval; updated 2026-12-10, D-1
  to D-5 approved; G3 follow-up the same day): the owner's and G3's
  decision on the baseline bootstrap (pinned baseline, no trust on first
  use, R0 verification rebuild), its code and review, and R0; a new G3
  review of the fail-safe implementation (C1–C4 and the follow-up) and
  documentation; then Session 3 (STACK, ends with the verified rebuild);
  writing and reviewing the Session 4 fixture tests (8 E1, the W-T1-i fault
  fixtures, W-T1-j), then Session 4; designing and running the Session 5
  end-to-end publish test; then the owner's approval of the residual-risk
  register (D-2). After W1 acceptance the next objective is Projects
  (internal), following the approved roadmap. *(Superseded 2026-12-10: the
  new G3 review of the consolidated remediation of the STACK step, the open
  user decisions listed in the STACK item above, then Session 3 (STACK), and dedicated fixture
  sessions for the 13 outstanding E1 checks.)*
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
    (2026-12-09) passed 57/57. Next, each with its own approval: the new
    G3 review of the consolidated remediation of the STACK step, Session 3
    (STACK) and
    dedicated fixture sessions. A Session 1 or
    Session 2 pass is **not** W1 acceptance.
- Migration A on the shared database: done (found applied there on
  2026-12-12; see the Migration A section).
- Remaining Gmail work: automatic synchronization (Pub/Sub), the production
  Secret Manager token provider, the production Message-ID domain, and a live
  test of the staff-reply delivery check. (Customer Management was started
  on 2026-12-16 at the owner's decision, independently of this email work;
  see `PROJECT_DECISIONS.md`, "Customers: decisions of 2026-12-16".)

## Verification limits

Repository inspection cannot establish whether the public site is deployed,
whether Supabase SQL scripts have been applied to a particular environment,
whether live credentials/configuration point to the confirmed mailbox, whether
Harley and Arvin already have provisioned admin accounts, or whether any
production services are operating. These items remain unverified.

## Year in review and a team event (W8) — status (2026-12-30, morning)

**In short:** built and tested on this PC as a preview, at the owner's
"do it". The database script W8 is on the shared database since
2026-12-30, about 08:26 PHT (the owner's separate approval; see
"Shared stage for W8" below). The Year in review page was made
richer that morning (see the last part of this section). Committed
and pushed that morning at the owner's request. Nothing was uploaded
or published.

### What the owner asked

On 2026-12-30 the owner asked whether a new-year recap is good for
the public website and where it should go, with the company's three
year-end captions (2023, 2024, 2025), and whether all pictures of the
team-building day should go up, with the company's caption for that
day. Claude Code recommended a page of its own reached from About
(not a switch inside Projects), silent recap films, and a chapter on
the team's page that shows twelve pictures first. The owner: the
recap videos are in the company folder "New Year Recap"; "editable in
website management"; "raise the limit because i think the picturrs on
the meet the teama folder all represents good trust build". Asked
whether to build it on this PC as a preview, the owner answered "do
it".

### What was built

- **Public:** the page `/about/year-in-review`; a band on the About
  page and a small link on the all-projects page that lead to it
  (both only while a year is published); a "Team event" chapter on
  `/about/team` with the first twelve pictures and "Show all N
  photographs". Files: `src/pages/YearInReview.jsx` (new),
  `src/pages/About.jsx`, `src/pages/PortfolioIndex.jsx`,
  `src/pages/TeamPage.jsx`, `src/main.jsx`, `src/site/siteLogic.js`,
  `src/site/detailPages.js`, `src/site/DetailParts.jsx`,
  `src/styles/site.css`.
- **Website Management:** About → "Team event" and About → "Year in
  review" (`src/admin/websiteSections.js`,
  `src/admin/websiteManagement.js`, `src/admin/WebsiteManagement.jsx`,
  `src/admin/WebsiteVisual.jsx`, `src/admin/websiteManagementApi.js`).
  Existing admin styles are reused; `admin.css` is unchanged.
- **Rules:** four optional fields and the larger Photos limit in
  `shared/websiteContentSpec.js`; built-in empty values in
  `src/data/sitePageContent.js`.
- **Backend:** the recap profile (`?kind=recap`: no sound, up to
  120 s) in `backend/services/websiteVideos.js` and
  `backend/routes/websiteAdmin.js`.
- **Database script (not applied):**
  `backend/sql/w8_website_years_team_event.sql` and its rollback,
  generated by `tools/website-sql/build-w8.mjs`; runner phases
  P40/P41 in `tools/shared-db/apply.mjs` with
  `tools/shared-db/sql/w8_snapshot.sql` and `verify_w8.sql`;
  `tools/website-sql/rehearse-w8.mjs` and `stack-check-w8.mjs`.

### Checks (all on this PC)

- Frontend and shared: 394 of 394. Tools: 158 of 158 (website-sql
  55, shared-db 103). Backend: 536 of 536. Lint and build pass;
  `git diff --check` clean.
- Browser checks against the fake API: 915 of 915 in one run (all ten
  suites); then two more checks were added and the Website suite
  alone passed 399 of 399 (363 before, 36 new: the two new parts in Website
  Management, saving and publishing them, the Year in review page,
  the About band, the team chapter on a wide screen and a phone, the link on the
  all-projects page).
  Earlier runs of that morning failed on mistakes in the new checks
  (347 of 348 twice, 394 of 396) and one real flaw, fixed: arriving
  from the About band at a year further down landed short, because a
  film frame above takes its shape when its still picture loads; the
  page now settles the arrival again.
- Database, on throwaway containers with fake data (run by a helper
  agent; Claude Code checked the pinned fingerprints, that every
  applied script is byte for byte unchanged, and reran the unit
  tests): stack check before 35 of 35; rehearsal 194 of 194 (the
  database's rules and the JavaScript rules compared on 1367
  contents); stack check after 85 of 85; the runner from P8 and from
  P40, with and without a backup, every phase as expected; a second
  run refused. Structure after W8 `03ac7598…dfdbe5`, 9 export lines
  replaced by 9. Docker Desktop was started for it and stopped after.
- The three real recap films, made silent on copies, were put
  through the backend's own cleaning on this PC without any upload:
  all accepted (24.5 s, 43.8 s and 66.7 s; 1.3, 2.9 and 4.5 MB
  stored), each still picture is the year's title card.
- A local preview on this PC (the built site with the built-in
  content plus the three years and 68 team pictures from local
  copies; a small program in the session's temporary folder, not
  part of the repository) was looked at with a headless browser at
  1440 and 390 px: the three chapters, a film opened full screen
  (silent, playing), the About band, the team chapter and its
  full-screen view.

### Prepared outside the repository

- `Documents\Braunwork website uploads\2026-12-30 year-recaps`: the
  three silent copies (2024 with its black bars trimmed and the
  first 2 s of the logo card cut; Claude Code's decision, so that
  its still picture is "Thank you! 2024").
- `Documents\Braunwork asset review\team-building-2026`: a pick page
  of all 95 pictures with Claude Code's suggestion (keep 68: fourteen
  near repeats, the place alone once, eight weak ones, one with a
  covered face and three with the person filming in front left out;
  the best twelve first) and notes on pictures to check (a readable
  slide on a screen, someone not in the team shirt, the person
  filming in view). The owner changes it with a click and pastes the
  result into the chat.

### Open, for the owner

- The uploads and the publish: each on the owner's word (the
  database change is done, see below).
- The wording of the three year messages and of the event's lines;
  whether the partner firm is named; which pictures stay; whether
  the 2025 recap keeps its collage of the Christmas party (many
  people, possibly guests).
- The name stickers are blanked on copies after the pick (a first
  automatic try found only about half of them: each picture needs a
  look).
- The four team-building pictures already published under "More
  pictures" of the team: stay there, or move into the chapter.

### Limits

- Nothing was tried on the live system. A real phone, Safari and
  Firefox were not checked.
- The rules accept any four characters as a year; the forms and the
  public page accept only four digits (19xx, 20xx).
- 95 pictures cannot be uploaded in one go: 60 photo uploads in 10
  minutes per person.

### Shared stage for W8 (2026-12-30, 08:24–08:27 PHT): PASS

Asked with the script explained (what changes, what it touches,
rights, existing data, security), the owner answered "yes, open the
window and run the database change". Claude Code started Docker
Desktop, opened a console window with
`node tools/shared-db/apply.mjs --from=P40`, and the owner pasted the
connection string themselves; Claude Code never read that window.

- **P0 (08:24):** the same database as after the P7 stage (structure
  `45e042ce…2834e0608`, roles unchanged); backup copy saved (33
  tables); nobody waiting on a lock.
- **P40 (08:25):** readiness as expected (the W7 text of both
  functions, none of the four new names in the rule, no stored
  version uses a new field); the existing checks (inquiries, staff,
  BW001, website) passed and were rolled back; dry run 0 errors,
  `ROLLBACK`, 2.3 s; every function, table, right and stored row
  identical before and after.
- **P41 (08:26):** `COMMIT`, 0 errors, 2.3 s. Looked at from outside:
  the rule lists the four new names; the two functions have the
  generated text (md5 `bc3372c0…` and `ca3206c4…`), owner, rights and
  settings as before; every other function (88), table (33), role
  and membership, the nine published documents and all rows
  unchanged. The existing checks passed and were rolled back. The W8
  rules asked read-only: 18 contents accepted and exactly the 27
  expected refusals, as in the rehearsal. 9 export lines replaced by
  9; the roles export is unchanged.
- **Structure after W8:** `9a08991c…6a6d871f7`. It differs from the
  rehearsed `03ac7598…dfdbe5` in the same two known lines (how two
  older CHECK constraints are printed), compared line by line.
- The owner's backend was not running, so the public routes were not
  asked through it this time.
- Docker Desktop was stopped after the run. A second run is refused
  by the readiness check and needs the owner's new approval anyway.
- Both W8 files are final from now on, like the earlier applied
  scripts.

### Year in review made richer; picture 14 in the first twelve (2026-12-30, about 09:00 PHT)

The owner, after the first preview: "add 14 on the first 12 also
improve the design of the year in review make it more professional,
add motion graphic, and stuff it is too simple". Code only, on this
PC: the page (`src/pages/YearInReview.jsx`), its styles in
`src/styles/site.css`, `filmClock` in `src/site/siteLogic.js` and the
browser checks. No rule, backend, SQL, stored content or Website
Management file changed. Nothing uploaded or published.

- **The opening:** the years stand on one line that draws itself,
  each with the still picture of its recap, whole, a dot on the line,
  the year and a small label ("Recap film", or "Message" for a year
  without a film); a click goes to that chapter. On a phone the line
  can be pushed sideways.
- **A bar under the top bar** (wide screens) comes down once a
  chapter is reached: "Year in review", the years with the one in
  view marked, and its place ("01 / 03").
- **A chapter:** its place with a fine line, the year's digits rising
  one after another, a gold line that draws, the message coming in
  line by line, a link to the next chapter ("Before that: 2024", the
  last one "Back to 2025"); behind it the year once more as a large
  outline at the chapter's lower edge, drifting with the scrolling.
- **The recap plays inside its frame, without sound, while most of
  the frame is on screen,** and stops when it leaves, with "Pause"
  under the frame, and while a recap is open full screen. Under the
  frame: the year, Pause / Play, a fine line of progress and the
  time. A click on the frame opens the recap full screen as before.
  The player is added only shortly before a frame comes into view. A
  fine gold line stands behind the frame, up and to its left.
- **For a visitor who asks for less motion or to save data:** the
  still picture with a play mark, nothing moves, nothing plays by
  itself.
- **Picture 14** (the speaker at the laptop) is the fourth of the
  first twelve in the pick page and the preview; the picture of the
  place alone moved to thirteenth (Claude Code's choice of place).
- **Tests:** frontend and shared 395 of 395; lint and build pass;
  `git diff --check` clean. Browser checks, Website suite alone: 408
  of 408 in the end (16 checks of the Year in review page, 9 of them
  new: the line of years, the chapters' places and links, the recap
  playing in view, the bar, Pause and Play, stopping behind the
  full-screen view and at the next chapter, no bar on the phone).
  Runs before that: 356 of 357 with the run cut short (two mistakes
  in the new checks: a wrong expected value and a stray bracket);
  then 407 of 408 twice, each time the older check "Process plays
  the published video", which looked once after 1.2 s whether the
  background video was already playing (its button already said
  "Pause video"); that check now waits up to 6 s more for the video
  to start, and passed. Before the commit all ten suites ran in one
  go: 926 of 926 (Website 408); tools 158 of 158 and backend 536 of
  536 as before.
- **Looked at** through the local preview with a headless browser at
  1440 x 900, 1366 x 768 and 390 x 844, and once with "less motion"
  switched on: each recap plays only while its chapter is on screen,
  the bar follows, an arrival at `#y2023` lands on that chapter, no
  sideways overflow.
- **Not verified:** a real phone, Safari (does a silent video start
  by itself there?), Firefox; the live system.
