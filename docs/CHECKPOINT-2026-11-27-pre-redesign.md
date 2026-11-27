# TEMPORARY RECOVERY CHECKPOINT — before design exploration (2026-11-27)

> **This is a recovery point, not a new implementation milestone.** It records
> the verified state of the project immediately before the Braunwork redesign
> exploration started, so that work can return to exactly this state if
> needed. Nothing was implemented, reverted or cleaned up to create it.
> This file is not committed.

## 1. Exact restore point

| Item | Value |
| --- | --- |
| Branch | `arvin` |
| Checkpoint commit | **`ec540a3`** — "Remove obsolete Gmail confirmation implementation" |
| Relation to remote | 5 commits **ahead** of `origin/arvin` (none pushed) |
| Working tree at checkpoint | **Clean** (no modified or untracked files before this checkpoint file was written) |
| Checkpoint written | 2026-11-27 11:34 (local time) |

Commits since the last pushed point (`9e23b9f`), newest first:

| Commit | Content |
| --- | --- |
| `ec540a3` | Remove obsolete Gmail confirmation implementation (legacy service/store/tests/SQL deleted; unused importer Message-ID lookup removed; docs updated) |
| `25fe768` | Update Braunwork project documentation (`PROJECT_DECISIONS.md`, `PROJECT_OVERVIEW.md`, `PROJECT_ROADMAP.md`) |
| `2e396ac` | Integrate Gmail communication and Migration A application support (30 files: Gmail importer/import/reply services, delivery-reference helper, confirmation queue store + worker, routes, server wiring, admin UI, Contact form, 3 applied Gmail SQL files, `dompurify`) |
| `bc455a9` | Keep reviewed SQL byte-identical: `.gitattributes` (`supabase/migrations/*.sql`, `backend/sql/*.sql` → `-text`) and the byte-exact baseline |
| `356dff5` | Migration A SQL, local Supabase test DB setup (`supabase/`), local DB tests (`backend/test-db/`), validation docs |

Byte-exact files at the checkpoint (MD5):
- `backend/sql/public_inquiry_idempotency.sql` (Migration A) — `4bb2c8ab77d53732a016a5b8a43dd7e8`
- `supabase/migrations/20261126000000_baseline_schema.sql` — `01b19afc2cd94b880e462542a1e93c8e`
  (identical to the reviewed shared-DB export of 2026-11-25 and 2026-11-27)

## 2. How to refer back to or restore this state

Everything in git at this checkpoint is in commit `ec540a3`.

- **See what changed since the checkpoint:** `git diff ec540a3` (and
  `git log ec540a3..HEAD` once new commits exist).
- **Look at a file as it was:** `git show ec540a3:path/to/file`.
- **Restore all tracked files to the checkpoint** (this overwrites later,
  uncommitted edits to tracked files — only with explicit approval):
  `git restore --source=ec540a3 --staged --worktree -- .`
- **Recommended (needs approval, not done yet):** give the commit a
  permanent name so it is easy to find: `git tag pre-redesign-2026-11-27 ec540a3`.
- **Backup:** the five commits exist only on this computer. Pushing `arvin`
  would back them up, but first confirm the hosting does not deploy
  automatically from `arvin` (the code needs Migration A applied first).
  An offline alternative is a git bundle file (also needs approval).

**Not stored in git — back up separately if needed (never paste their
contents anywhere):**
- `backend/.env` (local secrets; now also contains
  `CONFIRMATION_MESSAGE_ID_DOMAIN=braunwork.invalid`)
- `backend/.google-oauth-secrets/` (3 encrypted local refresh-token files)
- `supabase/.temp/postgres-version` (pins local PostgreSQL `17.11.0.006`)
- `supabase/.review/` (reviewed shared-DB exports: 2026-11-25,
  `2026-11-27/`, `2026-11-27-after-dryrun/`, plus `readonly_preflight_checks.sql`)
- The local Docker database contents (see section 6)

## 3. Verified results at the checkpoint

| Check | Result |
| --- | --- |
| Backend tests (`cd backend && npm test`) | **234/234 pass** (247 before the legacy cleanup removed 13 obsolete tests) |
| Frontend/shared tests (`node --test src shared`) | **80/80 pass** |
| Local DB tests (`npm run test:db`, local Supabase only) | **23/23 pass** |
| Lint (`npm run lint`) | Clean |
| Build (`npm run build`) | Succeeds |
| Whitespace (`git diff --check`) | Clean |
| Migration A local dry run, local apply | Passed (preflight, self-test, exact post-checks incl. RLS policy text) |
| Real Gmail confirmation test (local Supabase, testing mailbox) | Passed: exactly one email to `braunworktesting@gmail.com`; `BWC` reference found in Gmail Sent on the first search; job `sent` with correct Gmail IDs |
| Shared DB read-only checks + dry run (run by the owner, 2026-11-27) | Exports byte-identical to 2026-11-25; 19/19 preflight checks as expected; dry run exit 0, ended in `ROLLBACK`; exports and checks unchanged afterwards; test inquiry count 0 |

## 4. Features that must be preserved

Public website (`/`, sections rendered together by `src/App.jsx`): Home,
About, Services, Process, Projects (portfolio "coming soon"), Reviews
(`Testimonials.jsx`), Contact. (`src/pages/Products.jsx` exists but is not
rendered.)
- Contact form: client validation; sends a `submission_id`; idempotent
  submission (`submit_public_inquiry_idempotent`); responses 201
  created/duplicate, 410 inquiry deleted, 409 ID reused with different
  content, 400 rejected input, 503 retry (keeps the same ID). No inquiry IDs
  or database errors are shown to visitors.

Admin platform (`/admin/login`, `/admin/invite`, `/admin`,
`/admin/inquiries/:inquiryId?`, `/admin/staff`):
- Staff auth via the backend `/api/auth`; roles `admin`/`staff` plus
  `can_manage_inquiries`; last-admin and self-demotion protections.
- Dashboard with inquiry counts by status.
- Inquiry list: search, status/category/assignee filters, sorting,
  pagination.
- Inquiry details: customer info (name, email, phone, category, received),
  status update, assignment, follow-up scheduling, activity history,
  confirmation-email status line (incl. `unconfirmed` guidance), private
  internal notes (separate from email, line breaks kept, long notes
  expand/collapse).
- Gmail (admin): OAuth connect/status/disconnect, inbox list, manual import
  into an inquiry, attachments in private Storage (download through the
  authenticated route only), staff replies with thread headers and
  request-ID idempotency, "Check delivery status" (never resends), email HTML
  sanitized with DOMPurify in a sandboxed iframe with remote content blocked.
- Confirmation-email worker rules (see `CLAUDE.md` → Gmail rules): never
  resend uncertain sends; `BWC`/`BWR` body references; logs carry codes only.

## 5. Database, migration and deployment restrictions

- **Shared database:** Migration A (`backend/sql/public_inquiry_idempotency.sql`)
  is **NOT APPROVED and NOT APPLIED**. Only the owner applies shared-DB SQL,
  after explicit approval. Never apply SQL to the shared DB from Claude Code;
  never run `supabase link` or `supabase db push`.
- Migrations B/C, the emergency rollback and monitoring are reference-only
  (inside a `/* … */` block). Never run them yet.
- The committed backend calls Migration A functions: **do not run or deploy
  it against the shared DB until Migration A is applied there** (public
  submissions would return 503).
- Do not push `arvin` until it is confirmed that hosting does not deploy
  automatically from it.
- No commit, push, merge, branch switch or discard without explicit
  permission. Never read or paste `.env` contents; never log secrets or
  customer data.

## 6. Local-only state (not in git)

- Local Supabase (Docker, PostgreSQL 17.11, CLI 2.122.1 pinned) has
  Migration A applied manually, the fake seed data, one local test inquiry
  `[LOCAL TEST 2]` with a `sent` confirmation job, and a local Gmail
  connection to `braunworktesting@gmail.com` (metadata in the local DB,
  encrypted token file locally). A `db reset` removes Migration A, the test
  data and the local Gmail connection.
- Do not use "Disconnect" for the local Gmail connection: it revokes the
  Google token and could affect the connection used elsewhere.

## 7. Pending tasks and known issues

Decisions / next steps:
1. Migration A approval and application on the shared DB (owner applies;
   then verify with `supabase/.review/2026-11-27/readonly_preflight_checks.sql`, row 17).
2. Deploy order: apply Migration A first, then deploy the updated backend
   (with `CONFIRMATION_MESSAGE_ID_DOMAIN` set).
3. Confirm hosting auto-deploy behaviour before pushing; optionally tag the checkpoint.
4. Production email: Google Secret Manager token provider (not implemented)
   or launch with confirmation emails off; Google OAuth consent screen
   publishing/verification status (unknown; Testing mode expires tokens after 7 days).
5. Live test of the staff-reply delivery check (`BWR` reference) — needs
   approval to send one email.
6. Production Message-ID domain (low impact).

Known issues (see `CLAUDE.md`): older uncertain staff replies without a
reference need manual checking; worker logs `NOT_CONNECTED` every run when no
mailbox is connected; company "new inquiry" notification not implemented;
no attachment malware scanning; in-memory rate limiters; public content and
reviews not yet verified with the company; no real project photos; Pub/Sub
automatic Gmail sync not implemented.

## 8. Context for the redesign that follows

- Official logo supplied by the owner (1280×720 JPG on white; artwork
  732×248 px; arches `#BCA090`, wordmark near-black, tagline
  "kitchen . closet . vanity").
- Current brand placements to replace later: text-only "Braunwork" in
  `src/components/Navbar.jsx`, `src/components/Footer.jsx`, the admin
  sidebars in `src/admin/AdminDashboard.jsx`, `InquiryManagement.jsx`,
  `StaffManagement.jsx`, and `src/admin/AdminLogin.jsx`; the favicon
  `public/favicon.svg` is still Vite's default placeholder.
- Design concepts are exploration only (`docs/design-concepts/`); no
  application code, backend, API, database, SQL or authentication changes.
