# Braunwork Builders Corporation — Project Status

**Snapshot date:** 2026-11-18 (the "Public inquiry idempotency and
confirmation queue" section was added 2026-11-26 and the "Design refresh"
section 2026-11-27; other sections were not re-inspected then)
**Status basis:** Repository inspection on the current `arvin` worktree. This
document distinguishes code present in the repository from runtime or
production state that could not be verified.

## Design refresh: Contemporary Luxury — Warm & Premium — 2026-11-27

Implemented and verified locally; **not committed, not deployed**. Frontend
only: no backend, database, SQL, or API changes.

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

- **Branch:** `arvin`.
- **Latest verified commit:** `9e23b9f` — `WIP: checkpoint staff, inquiry, and Gmail integration`.
- **Working tree:** The inspection found uncommitted modifications to
  `backend/routes/gmailOAuth.js` and `backend/routes/gmailOAuth.test.js` from
  the Gmail disconnect work. This documentation task does not commit or push
  them.
- Do not treat the commit message as a release or production deployment.

## Implemented

### Public website and inquiry intake

- The React application renders Home, About, Services, Process, Projects,
  Reviews, and Contact sections.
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

### Gmail OAuth foundation and disconnect behavior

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
- OAuth functionality is backend foundation only. No React Gmail connection
  control or complete Gmail message/reply synchronization workflow was found
  during this inspection.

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
- **Gmail integration:** OAuth connection/status/disconnect foundations exist,
  but there is no verified mailbox connection in the target environment,
  production Secret Manager provider, Gmail ingestion/sending UI, Pub/Sub
  subscription, or automatic message sync.
- **Dashboard:** Inquiry status counts exist; customer/project analytics and
  business reporting do not.
- **Inquiry conversation:** The detail view can read message rows and includes
  an internal-note path. The current backend write route creates internal
  notes only; outbound customer replies and Gmail thread synchronization are
  not implemented.

## Planned, not implemented

No implementation was found for the following roadmap areas:

- Customer Management as a distinct customer relationship module.
- Project Management and a shared project record used by the CMS.
- CMS workflows for editing, approving, and publishing project content.
- Full Gmail email synchronization, customer reply sending, Gmail Sent
  synchronization, Gmail threading, duplicate prevention, retry processing,
  and the intended Pub/Sub flow.
- Expanded Dashboard and Analytics beyond inquiry counts.
- Settings, audit logs, and broader system administration.
- Production integration with Google Secret Manager and verified production
  launch/deployment operations.

See [PROJECT_ROADMAP.md](PROJECT_ROADMAP.md) for phase goals and dependencies.

## Gmail disconnect note

The current disconnect order is **credential retrieval/revocation first,
local credential deletion second, metadata removal last**. This prevents
database metadata from being deleted before local cleanup succeeds.

If metadata removal fails after the encrypted credential was deleted, metadata
remains but refers to a missing token file. A retry can delete idempotently and
remove the metadata, but Google revocation can no longer be confirmed during
that retry, so it may return HTTP 502 even though local cleanup succeeds.

## Validation record

The latest validation results available from the preceding Copilot coding task
were reported as:

- **Focused Gmail OAuth tests:** 20/20 passed.
- **Full backend test suite:** 135/135 passed.
- **`git diff --check`:** passed.

These are **Copilot-reported results**, not tests independently rerun during
this documentation task. They are not evidence of production deployment or
live-service verification.

## Next task — Phase 5: Gmail Integration and Communication

The Gmail OAuth connection, status, and disconnect foundations are
implemented, but the full Gmail communication workflow is not. Continue Phase
5 one task at a time, reviewing the existing implementation before each
change. Do not begin Customer Management until Phase 5 is sufficiently
complete or its remaining work is explicitly deferred.

Remaining Gmail work:

- Implement incoming Gmail message synchronization and associate messages
  with the correct inquiry and customer context.
- Implement authorized customer replies from Braunwork.
- Synchronize outgoing replies with Gmail Sent and preserve Gmail thread IDs.
- Add duplicate prevention and retry handling.
- Implement automatic synchronization using Google Pub/Sub.
- Prepare the production Google Secret Manager token provider.

## Verification limits

Repository inspection cannot establish whether the public site is deployed,
whether Supabase SQL scripts have been applied to a particular environment,
whether live credentials/configuration point to the confirmed mailbox, whether
Harley and Arvin already have provisioned admin accounts, or whether any
production services are operating. These items remain unverified.
