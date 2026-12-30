# CLAUDE.md — Braunwork Builders Corporation

Guidance for Claude Code working in this repository. Read this first, then
`PROJECT_STATUS.md`. The code, tests, and SQL files are the source of truth;
the `PROJECT_*.md` docs can lag behind.

## Who you are working with

- The user is **not a professional developer**. Explain simply and briefly:
  what changed, which files, which tests ran, whether they passed, and whether
  anything needs approval. Give one clear next step.
- ChatGPT acts as planner / architecture and security reviewer. Expect plans
  and reviews to come from there; implement and verify here.
- Be efficient: combine related safe work, skip repeat audits. Keep the
  security, SQL, and verification checkpoints.

## Project purpose

Two connected parts sharing one Express backend and one Supabase database:

1. **Public website** — premium architecture/interior/construction company
   site: Home, About, Services, Process, Projects, Reviews, Contact, plus the
   public inquiry form.
2. **Private admin platform** — staff auth, staff management, inquiry
   management, Gmail communication, and (planned) customers, projects, CMS,
   dashboard, settings/audit logs.

## Scope — original roadmap only

Phases: 1 Public website · 2 Backend/DB/Auth · 3 Staff · 4 Inquiries ·
5 Gmail · 6 Customers · 7 Projects · 8 CMS · 9 Dashboard · 10 Settings/Audit
· 11 Testing/Security/Launch. See `PROJECT_ROADMAP.md`.

**Execution order since 2026-12-12 (owner):** one Admin page at a time,
finished before the next starts, one completion report per page: Website
Management → Projects → Project Website tab and Portfolio → Customers →
Dashboard → Staff/Settings/Audit → production readiness. Routine technical
decisions are yours; do the work instead of long plans. Shared-database
changes still need the owner's approval each time.

Do **not** add payroll, accounting, procurement, inventory, construction ERP,
complex scheduling, internal chat, mobile apps, unnecessary AI features, or
complex approval workflows. Mention useful extras as optional future ideas
only; never implement without approval. Customers and Projects stay small and
practical. CMS is form-based, not a page builder. Projects and CMS must share
one project record.

## Tech stack (do not migrate without approval)

- Frontend: React 19, React Router 7, Tailwind CSS 4 (`@tailwindcss/vite`),
  Vite 8, DOMPurify, `qrcode-generator` (website QR code; `jsqr` in tests
  only). Root `package.json`.
- Backend: Node.js + Express 5 (ESM), `@supabase/supabase-js`, `googleapis`,
  `express-rate-limit`, `sharp` (website photo uploads).
  `backend/package.json`.
- Data: Supabase Postgres, Auth, private Storage. Google OAuth 2.0 + Gmail API.

## Layout

- `src/pages/` public sections (rendered together on `/` by `src/App.jsx`
  in the order Home, Services, Materials, Projects, Build Journey
  (`Journey.jsx`, since 2026-12-23), Process, Reviews, a
  short About band, Contact; the About page itself is `/about`,
  `src/pages/AboutPage.jsx` around the default export of `About.jsx`;
  since 2026-12-25 a page per service `/services/<name>`
  (`ServicePage.jsx`), per material group `/materials/<name>`
  (`MaterialPage.jsx`) and the team's page `/about/team`
  (`TeamPage.jsx`), see "Services, Materials and the team on pages of
  their own");
  `src/site/` the public design's own helpers since 2026-12-23 (wrapper
  classes `pageClasses.js`, motion and "seen once" `motion.js` + `Fx.jsx`,
  `Heading.jsx`, `AskLink.jsx`, `SectionLink.jsx`, `navItems.js`,
  `useRow.js` for a sideways row, `CategoryList.jsx` the sliding inquiry
  category list, `siteLogic.js` the rules that need no browser, with
  tests; `BuildJourney.jsx`, `journey.js` and `ProjectPhoto.jsx` for
  the Build Journey, see "Build Journey (P3)"; since 2026-12-24
  `PhotoViewer.jsx`, the full-screen view shared with the project
  page, see "Website more pictures (W4)"; since 2026-12-25
  `CoverFilm.jsx` (since 2026-12-29: a project's film inside its
  cover, see "Sharper pictures, film openings and the film in the
  cover"),
  `FilmViewer.jsx`, a project's film full screen, see "Project films
  (P5)"; since 2026-12-25 evening the pages of their own:
  `detailPages.js` (addresses, the photo rows `photoRows` and
  `rowRule`, the next service's photos `lookPick`, the picture
  cards' columns `cardColumns`; with tests), `useDetailContent.js`,
  `DetailParts.jsx`, `ClosingBand.jsx`; `PictureStack.jsx` was removed);
  see "Public website design";
  `src/components/` Navbar, Footer, shared UI (`Icon`, `PlanLines`,
  `SampleTag`), and the W1 content provider (`SiteContentProvider.jsx`,
  `siteContentContext.js`, `useSiteContent.js`); `src/data/` static data
  (`projects.js` is empty; `sitePhotos.js` registers the sample photos;
  `siteContent.js` holds the built-in Contact/Footer content and the loader;
  `sitePageContent.js` the built-in page text, reviews and empty photo
  spots; `sitePhotoSpots.js` the 26 fixed photo spots with their sample
  photos; `sitePhotoRules.js` how a spot picks its photo, and since
  2026-12-24 the further pictures of a tile). Public sections
  read photos with `src/components/useSitePhotos.js`. Since 2026-12-15
  the public Home hero can show a short video instead of the four large
  photos: the one uploaded in Website Management (Home → "Photos &
  video") once it is published (`src/components/useHeroVideo.js`,
  `siteVideoUrlContext.js`). No video is built into the code
  (`src/data/siteHeroVideo.js` is `null`; a clip sat there for a few
  hours on 2026-12-15 and was never committed);
  `tools/hero-video/build-loop.mjs` cuts a short silent loop from a
  source video (needs `ffmpeg`; the source is not in the repository).
  The photos stay the fallback. The published clip
  (since 2026-12-24 a cut from the company's reel of the second day on
  a site: empty rooms, nobody in view) shows work about to start, not
  finished work: keep any caption to that. The
  core values (C.A.R.E., two texts each) are the four panels in
  `src/pages/About.jsx` (on the About page).
  See "Website later fields (W3)".
- `src/styles/` design system: `site.css` (the public website; every rule
  sits under the wrapper class `bw-site`, see "Public website design") and
  `admin.css` (`adm-` classes); the admin's palette tokens in
  `src/index.css`; since 2026-12-26 `admin-dark.css` (the dark look of
  the Dashboard, Inquiries, Projects, Customers, the sign-in page and the
  sidebar; see "Admin pages made calm and dark").
- `src/admin/` admin UI. Shared shell `AdminLayout.jsx` with the grouped
  sidebar from `dashboardNavigation.js`. Routes in `src/main.jsx`:
  `/admin/login`, `/admin/invite`, `/admin` (dashboard),
  `/admin/inquiries/:inquiryId?`, `/admin/staff` (since 2026-12-16 it
  opens Settings → Team), `/admin/website` (W1
  `WebsiteManagement.jsx`), `/admin/projects/:projectId?`
  (`ProjectManagement.jsx` with `ProjectDetails.jsx`, `ProjectForm.jsx`,
  `ProjectStatusBadge.jsx`; see "Projects (P1)"; the project's Website
  tab is `ProjectWebsite.jsx` + `projectWebsite.js`, see "Project Website
  tab and Portfolio (P2)"; since 2026-12-27 a star before each project
  of the list features it on the website (`ProjectStar` in
  `ProjectManagement.jsx`, rules in `projects.js`; the "Website order"
  page of that evening was removed the same night), and `/portfolio`
  is the all-projects page `src/pages/PortfolioIndex.jsx`, see "All
  projects page and project order (P6)"), the public project page `/portfolio/:slug`
  (`src/pages/PortfolioProject.jsx` with
  `src/components/PortfolioProjectView.jsx`, `usePortfolio.js` and
  `src/data/portfolio.js`), `/admin/customers/:customerId?`
  (`CustomerManagement.jsx` with `CustomerDetails.jsx`,
  `CustomerForm.jsx`, and the customer cards `InquiryCustomerCard.jsx`
  and `ProjectCustomerCard.jsx`; switched on 2026-12-16, see "Customers (C1)"),
  and `/admin/settings/:tab?` (`SettingsPage.jsx`: Team =
  `StaffManagement.jsx` embedded, Activity, System; see "Settings
  (Step 6)"; `PlannedModule.jsx` + `plannedModules.js` stay for future
  planned modules and list none). API client logic in
  `inquiryList.js`, `staffManagementApi.js`, `websiteManagementApi.js`,
  `projectsApi.js`, `customersApi.js`, `settingsApi.js`;
  page logic in `websiteManagement.js`, `websiteSections.js` (the
  Website page's parts per section, where they sit, their photos; names
  only, since 2026-12-15), `staffWebsiteAccess.js`,
  `projects.js`, `staffProjectsAccess.js`; the
  visual pieces of the Website page in `WebsiteVisual.jsx` (live
  picture, photo and video editors) and `websiteMedia.js`; the
  website QR code in `WebsiteQrCode.jsx` + `websiteQr.js` (browser only,
  loaded with the Website page).
- `src/auth/` Supabase session handling and protected-route policy.
- `shared/` code used by both sides (password policy;
  `websiteContentSpec.js`, the one rules file for the page text, reviews
  and photo spots: forms, backend checks and the generated W2 database
  rules all come from it; `projectSpec.js`, the rules for project
  fields, statuses, types, sorting and limits; `projectWebsiteSpec.js`,
  the rules for a project's public side: the seven public fields, the
  optional Build Journey, the optional film (P5), the publish
  requirements, the public address).
- `backend/server.js` wires routers and services.
- `backend/routes/`: `auth`, `staff` (`/api/admin/staff`), `inquiries`
  (`/api/admin/inquiries`: list, summary, assignees, detail, attachment
  download, status, assignment, follow-up, replies, internal-note messages),
  `publicInquiries` (`POST /api/inquiries`), `gmailOAuth` (OAuth start/
  callback, connection status/disconnect, Gmail message list, import),
  W1 `websiteAdmin` (`/api/admin/website`) and `websitePublic`
  (`GET /api/website/content`); `staff` also has the W1
  `PUT /api/admin/staff/:userId/website-access` and the P1
  `PUT /api/admin/staff/:userId/projects-access`; P1 `projects`
  (`/api/admin/projects`, with the P2 `/:projectId/website` routes);
  P2 `portfolioPublic` (`GET /api/website/projects`,
  `/projects/:slug`, `/project-photos/:photoId`).
- `backend/services/`: Gmail importer, inbound import + attachments, reply
  service, delivery-reference helper, customer confirmation queue store and
  worker (Migration A), OAuth state store, mailbox connection store,
  refresh-token store; W1 `websiteCms` (switch, content rules, error
  mapping), `websiteContentStore` (the 11 W1 functions, server request IDs,
  creator lookup), `websiteCreatorLabels` (D8-1 labels, field allowlists);
  `websitePhotos` (upload cleaning with `sharp`, the private
  `website-photos` bucket, which photos are public; also used for the
  private `project-photos` bucket); `websiteVideos` (the Home video:
  upload cleaning with `ffmpeg`, the private `website-videos` bucket,
  delivery in parts); P1 `projectStore` (every Projects
  database call, made with the signed-in person's own token; also the
  P2 draft, publish and unpublish calls); P2 `portfolioStore` (the
  public site's read of the published copies, with the service role,
  kept in memory for 15 s); P5 `projectFilms` (a project's films:
  upload cleaning through `websiteVideos`, the private
  `project-videos` bucket).
- `backend/sql/`: manual SQL scripts. **Never run by the app.**
- `supabase/`: local-only test database (config, roles, baseline + local
  helper migrations, fake seed). See "Local test database" below.
- `tools/`: `offline-db-session/` (the protected local database sessions;
  see the `offline-db-session` skill), `shared-db/` (the shared-database
  stage runner; it ran on 2026-12-12, for W2 on 2026-12-13, for
  Projects on 2026-12-14, for the project website side on
  2026-12-15, for W3 that evening, for Customers on 2026-12-16 and
  for the Activity history (A1) that night, for the inquiry email (M2)
  on 2026-12-17, for the Build Journey (P3) on 2026-12-23, for
  its switch and descriptions (P4) that night and for the website's
  further pictures (W4) on 2026-12-24 and for the highlights,
  Process video and team pictures (W5) that evening, and for the
  project films (P5) on 2026-12-25 and for W6, more places for the
  website's own pictures and words, that evening, and for the order
  of the projects (P6) on 2026-12-27, and for the video reviews (W7)
  on 2026-12-28, for the Build Journey rule (P7) on 2026-12-29 and
  for the years in review and the team event (W8) on 2026-12-30; a
  further run needs the owner's new approval, see "Commands"),
  `browser-checks/` (headless checks against a fake API),
  `website-sql/` (generators, rehearsals and stack checks for the W2,
  W3 and W4 SQL; throwaway containers only, see "Website pages (W2)",
  "Website later fields (W3)" and "Website more pictures (W4)"),
  `projects-sql/` (rehearsals and stack checks for the Projects SQL,
  the project website SQL and the Build Journey SQL; throwaway
  containers only, see "Projects (P1)", "Project Website tab and
  Portfolio (P2)" and "Build Journey (P3)").

## Commands

- Backend tests: `cd backend && npm test` (Node built-in test runner).
- Local DB tests: `cd backend && npm run test:db` (files in `backend/test-db/`,
  one at a time; refuse any database except `127.0.0.1:54322`; need the local
  stack running with Migration A applied). Both test helpers also fail closed
  unless the port-54322 listener belongs to Docker only (P-A) and the session
  finds the local seed login and local-only migration markers (P-B); see
  `backend/test-db/localTarget.js`.
- W1 local DB tests (first run 2026-12-09, Session 1; see "Website CMS
  (W1)"): only through the protected session
  `node tools/offline-db-session/run.mjs --online --w1-tests` (added
  2026-12-09; each run needs approval). It runs the MG-2 sequence and, while
  W1 is applied, an explicit SHA-256-pinned plan: `harness.mjs` (gate),
  `inventory.mjs`, `probes.mjs`, then 7 `*.w1db.js` files, then the
  `stack` step (`stack.w1db.js`, written 2026-12-09, first run 2026-12-11
  in Session 3; it reads the local CLI keys in memory, see "Website CMS
  (W1)"); never
  `pending.w1db.js` or the Migration A tests. Cleanup (since 2026-12-10,
  D-5): the reviewed W1 rollback (E3 = E0) and then the verified rebuild
  (`tools/offline-db-session/rebuild.mjs`); D4 = D0 is no longer claimed
  (Sessions 1 and 2 used rollback + E3 = E0 + D4 = D0). After any abnormal
  end the session is VOID and the marker
  `tools/offline-db-session/.out/REBUILD-REQUIRED` blocks every session
  except `run.mjs --online --rebuild` (its own approval). Since G3 round 2
  (2026-12-10, not yet run): `--mg2` is retired; `--w1-fixtures`
  (Session 4), `--r0` (first verified rebuild) and `--resolve-session`
  (a killed run's `.out/SESSION-IN-PROGRESS` marker) were added, each with
  its own approval. The baseline manifest (`baselineManifest.mjs`) is
  REVIEWED since 2026-12-11: `--r0` and `--rebuild` pass its gate (each
  still with its own approval and the marker rules); `--w1-tests`,
  `--w1-fixtures` and `--w1-publish` need a passing R0 recorded in it
  (recorded 2026-12-11, not G3-reviewed). Since the afternoon of
  2026-12-11 the rebuild also applies the last-admin fix after Migration A
  (pinned file; manifest Revision 1, schema hash `7b9e4879…`; its R0
  passed and is the one recorded). Before any local session: tell the
  owner it is starting; charger in; no shutdown or sleep; and wait for a
  calm PC (about 4 GB of free memory, no video render running,
  `--check-protection` under about 12 s). An overloaded PC makes a
  protection check fail and the run VOID. After a run that was cut off:
  start Docker Desktop, stop any Supabase containers that came back by
  themselves (pinned CLI, `supabase stop`), then `--resolve-session`, then
  `--rebuild`.
  Don't use `npm run test:db:w1` (it globs). Unit tests
  of the session module (no database): `node --test tools/offline-db-session/`
  (25 of them start child processes or sockets; run those only with approval).
  See `backend/test-db/w1/README.md`.
- Shared database stage (added and approved 2026-12-11; **done on
  2026-12-12**, see "SQL migrations"): `node tools/shared-db/apply.mjs`.
  The 2026-12-11 approval covered that one stage; **a further run needs
  the owner's new approval.** The program runs in a console window of its
  own that only the owner types into (on 2026-12-12 Claude Code opened
  that window at the owner's request and never read it). The owner pastes
  the Session pooler string, either with `[YOUR-PASSWORD]` still in it
  (the password is then typed at a hidden prompt) or with the password
  already in it (the screen is cleared right after the paste); never ask
  for that password and never read it or that window. Phases P0–P7:
  read-only checks and an optional backup copy; then Migration A, the
  last-admin fix and W1, each as a dry run first; functional checks
  (rolled back) after every committed change. `--from=P3` (P1 to P7)
  starts at a later phase when an earlier change is already on the
  database; P0 always runs. P8/P9 are W2 (done 2026-12-13); P10/P11 are
  Projects (`--from=P10`; done 2026-12-14); P12/P13 are the project
  website side (`--from=P12`; done 2026-12-15); P14/P15 are W3
  (`--from=P14`; done 2026-12-15, 18:35 PHT); P16/P17 are Customers
  Migration 1 (`--from=P16`; done 2026-12-16, `COMMIT` 16:55 PHT);
  P18/P19 are the Activity history A1 (`--from=P18`; done 2026-12-16,
  `COMMIT` 21:42 PHT); P20/P21 are the inquiry email Migration 2
  (`--from=P20`; done 2026-12-17, finished 17:48 PHT); P22/P23 are the
  Build Journey P3 (`--from=P22`; done 2026-12-23, `COMMIT` 21:32
  PHT); P24/P25 are the Build Journey switch and descriptions P4
  (`--from=P24`; done 2026-12-23, `COMMIT` 23:01 PHT); P26/P27 are
  the website's further pictures W4 (`--from=P26`; done 2026-12-24,
  `COMMIT` 08:54 PHT); P28/P29 are W5, the highlights, the Process
  video and the team pictures (`--from=P28`; done 2026-12-24,
  `COMMIT` 17:56 PHT); P30/P31 are the project films P5
  (`--from=P30`; done 2026-12-25, `COMMIT` about 01:23 PHT); P32/P33
  are W6, more places for the website's own pictures and words
  (`--from=P32`; done 2026-12-25, `COMMIT` about 20:39 PHT); P34/P35
  are the order of the projects on the website P6 (`--from=P34`; done
  2026-12-27, `COMMIT` about 20:12 PHT); P36/P37 are W7, the video
  reviews of the Reviews section (`--from=P36`; done 2026-12-28,
  `COMMIT` about 21:50 PHT); P38/P39 are P7, Build Journeys with two
  stages or a Before / After alone (`--from=P38`; done 2026-12-29,
  `COMMIT` about 20:30 PHT); P40/P41 are W8, the years in review
  and the team event (`--from=P40`; done 2026-12-30, `COMMIT` about
  08:26 PHT). On a real
  run the runner looks the pooler
  address up once at the start (public resolvers, retried) and hands it
  to every container (`--add-host`): this PC's name lookups failed on
  and off that night.
  Between phases it waits until Claude Code has
  read `tools/shared-db/.out/<run>/phase-P*.json` (git-ignored) and
  created `GO-<next phase>` there (a file named `STOP` ends it). Each
  `*-shared` results folder holds `P0_backup.dump`, a copy of real company
  data: never read, print, share or commit it, and do not delete the
  folders. Unit tests (no database): `node --test tools/shared-db/`.
  `--rehearsal` works only against a throwaway container named
  `bw-rehearsal-*`.
- Frontend/shared tests: `node --test src shared` (from repo root). With
  the W2 generator and the shared-stage tool:
  `node --test src shared tools/website-sql tools/shared-db`. Browser
  checks against the fake API: `npm run check:browser` (it builds
  first).
- Lint: `npm run lint`. Build: `npm run build`. Whitespace: `git diff --check`.
- Dev: `npm run dev` (frontend), `cd backend && npm run dev` (backend, port 5000).
- Local DB: `npx.cmd supabase@2.122.1 start | db reset | status | stop`
  (local only; see "Local test database").

## Roles and permissions

- Roles: `admin`, `staff` only (`super_admin` was removed by
  `migrate_remove_super_admin_role.sql`). Separate flag `can_manage_inquiries`.
- The handoff mentions "Super Admin" for Arvin and Harley; in code that means
  the `admin` role. Whether their accounts exist in the live DB is unverified.
- Backend enforces auth (`requireAuth`, `requireAdmin`) and inquiry permission.
  Staff route blocks self-demotion/self-deactivation; DB function
  `admin_update_staff_profile` protects the last active admin.
- Actor identity always comes from the verified session, never the request body.

## Inquiries and internal notes

- Message directions: `inbound`, `outbound`, `internal_note`.
- Internal notes are private: never send them to customers, never expose
  them through public APIs. Keep them visually separate from email; preserve
  line breaks, wrap long text, allow expand/collapse.

## Gmail rules

- Testing mailbox: `braunworktesting@gmail.com`. Intended company mailbox:
  `braunwork.hcorp@gmail.com` (no access yet; since 2026-12-16 the
  company uses the new `braunworkbuilderscorp@gmail.com`, published on
  the public Contact section that night; which mailbox the system links
  to is decided with the email plan). **Never hardcode a mailbox**;
  it comes from `GOOGLE_ALLOWED_MAILBOX`. The Gmail account is separate from
  admin logins.
- Refresh tokens: local AES-256-GCM encrypted provider for development only.
  `server.js` refuses to run the token store in production until a Google
  Secret Manager provider exists.
- Import limits: max 10 attachments, 20 MB per file, 25 MB total, MIME
  allowlist. Attachments live in private Supabase Storage, served only through
  the authenticated inquiry route. No malware scanning yet (launch risk).
- Replies: thread headers, idempotency via request ID, outbound row recorded
  only after confirmed send. On an uncertain result **never resend blindly** —
  reconcile with "Check delivery status", which reuses the same request ID.
- Email HTML: sanitize with DOMPurify, render in a sandboxed iframe, block
  remote images by default. Treat all email content as untrusted.
- Inquiry email through Resend (plan steps 4–6, built 2026-12-17;
  `docs/email-communication-plan.md`):
  `EMAIL_PROVIDER` empty or `gmail` keeps today's Gmail behaviour;
  `resend` switches confirmations, staff replies, the notice and
  received mail to the `resend*` services, and needs Migration 2
  (`backend/sql/m2_inquiry_email.sql`, SHA-256 `de601d17…`, final
  `COMMIT` on line 1304; **approved by the owner and applied on the
  shared database on 2026-12-17 (P20/P21, finished 17:48 PHT), so it
  and its rollback are final now: never edit them; the rollback has
  never run there and needs its own approval**; since the step 8 test
  data exists there, the rollback refuses anyway). **Step 8, the live
  test with test addresses (2026-12-17, 18:26–20:40 PHT): all 9 tests
  passed** (plan, "Step 8 record"); Resend was on only for the test,
  and the test settings and key are gone again. **Step 9 (2026-12-17,
  approved by the owner): Resend IS the provider since 22:55 PHT.** The
  owner entered a permanent full-access key in `backend/.env`; Claude
  Code added `EMAIL_PROVIDER=resend`, the sender
  `inquiries@mail.braunwork.com`, the reply domain
  `mail.braunwork.com` (it both sends and receives; its MX points to
  Resend), the notice to the company Gmail address, a 60 s receiving
  check and `EMAIL_REPLY_CODE_SECRET` (never shown; **never change
  it**: every reply address already sent would stop matching). Gmail
  import (list and import routes) answers 409 `GMAIL_IMPORT_RETIRED`
  in Resend mode and the inquiry page hides it; the Gmail connection
  stays until step 10 (owner's approval). Short live test passed
  (plan, "Step 9 record"). **Step 10 (2026-12-17, 23:32 PHT): Gmail
  disconnected** through the existing admin route (no Disconnect button
  exists); the route could not confirm Google's revocation, but the
  owner's look at the mailbox's Google Account found no Braunwork
  access left; the two older key files from 2026-11-26 were deleted too
  (plan, "Step 10 record"). Lesson: the owner's
  `node --watch` backend restarts on ANY file activity in `backend/`
  (even a file read that updates its last-opened time, or deleting a
  folder), so never create, delete or touch files there while a live
  action is running. For a backend run against the local
  database set `EMAIL_PROVIDER=gmail` in the shell, next to the other
  switches. Never set
  `EMAIL_PROVIDER=resend` on a database without M2 (the local baseline
  has none). Same
  safety rules as Gmail: fixed bodies, send-only-once keys, an unsure
  send only ever repeated with the same key. Stack check:
  `node tools/email-sql/stack-check-m2.mjs` on the rehearsal chain.
  Runner phases P20/P21 (step 7): snapshot, check inside the
  transaction and checks in `tools/shared-db/sql/m2_*.sql` and
  `verify_m2.sql`; on a container at the A1 state,
  `node tools/email-sql/prior-mail.mjs` adds a fake email history and
  `node tools/email-sql/gate-check-m2.mjs` proves the check refuses
  mismatches. A
  rehearsal from P1 on a bare container needs
  `tools/projects-sql/auth-uid.sql` installed first (as `supabase_admin`).
- Public inquiry flow: saving the inquiry must never depend on Gmail. Email
  failure must not undo the save or make the site report failure.
- Confirmation emails (Migration A design): the database queues a job in the
  same transaction as the inquiry; `backend/services/inquiryConfirmationWorker.js`
  sends it later. Rules: check Gmail connectivity before claiming; claim one
  job at a time with a 120 s lease; Gmail send timeout 30 s and never start a
  send without enough lease left; unknown send result → `uncertain` →
  Sent-folder checks only, **never resent**; after 3 real checks over at
  least 1 hour without a verified copy → `unconfirmed` (final, shown to staff
  on the inquiry detail page). Gmail replaces our Message-ID, so checks search
  the Sent folder for the body's last line `Reference: BWC<32 hex>` (staff
  replies: `BWR<32 hex>`) and accept only copies with that reference, the
  exact recipient and subject (and thread for replies); several verified copies
  → `sent` with `DUPLICATE_SENT`. A failed
  Sent-folder search is `retry_later`, never `not_found`; if completion
  returns false (lease lost), log a code and never resend; 401/403/429 and
  OAuth `invalid_grant` → `retry_later`; other 4xx → `failed` (5 → rejected);
  408/5xx/timeout/network → `uncertain`. Daily 90-day purge. Logs carry codes
  only. Requires `CONFIRMATION_MESSAGE_ID_DOMAIN` (multi-label hostname, same
  rule as the database; e.g. `braunwork.invalid` for development); without it
  the worker stays off and jobs wait. Optional
  `CONFIRMATION_WORKER_INTERVAL_MS` (default 60000).

## SQL migrations — approval required

Never apply SQL or execute against the database yourself. Before proposing a
migration, show the complete SQL and explain: what changes; affected tables/
functions/policies; grants and RLS; impact on existing data; security
concerns. Then wait for approval. Never rerun an applied migration without
checking DB state first.

**Approved for the shared DB on 2026-12-11 (owner):** Migration A, then the
last-admin fix (`backend/sql/fix_admin_update_staff_profile_last_admin.sql`),
then W1, in that order and only through `tools/shared-db/apply.mjs` (see
"Commands" and `PROJECT_DECISIONS.md`). Conditions:
read-only preflight first; never assume nobody is using the application;
the tested, pinned files with their transactional safeguards; no reset,
wipe or truncate of shared data; inspect the result after each step; stop
on any genuine unexpected risk. The approval covers these three files
only, and that stage is done:

**Shared stage, 2026-12-12, 02:02–02:07 PHT (2026-12-11 18:02–18:07 UTC):
PASS, every phase.** Details: `PROJECT_STATUS.md` (W1 section) and
`backend/test-db/w1/README.md`, "Shared database stage".
- **Migration A was found already applied** by the read-only preflight
  (its 2 tables and 5 functions, the `id` INSERT grant, one submission
  record and one confirmation job). The records said "not applied"; who
  applied it and when is UNVERIFIED (most likely 2026-11-27 or -28). It
  was not run again.
- **Last-admin fix applied** (02:04 PHT; dry run first). Checked
  afterwards, rolled back: BW001 on demoting and on deactivating the last
  active admin; an ordinary staff update, an inquiry submit and its
  duplicate work.
- **W1 applied** (02:06 PHT) after MG-1 (the preflight refuses, exit 3)
  and MG-6 (dry run, ROLLBACK, exports byte-identical). Post-checks as in
  the rehearsal: 3 NOLOGIN roles, 5 tables with RLS enabled and forced, 32
  functions (the 11 API functions for `service_role` only), 2 documents
  seeded. Checked afterwards, rolled back: `website_get_published()`
  returns contact and footer; inquiries and BW001 still as above.
- Shared schema hashes (harness export format): `3e46f6ab…c43b2` with
  Migration A, `62d7b0c6…d36a3` with the fix, `3065c326…01571` with W1.
  At every stage the shared export differs from the local one
  (`e00f431a…`, `7b9e4879…`, `bd8f48e9…`) in exactly two lines: how two
  older CHECK constraints are printed (nested brackets on shared and in
  the baseline file, flattened in the local replay). Same meaning; judged
  harmless by Claude Code, not G3-reviewed.
- **EX-2:** confirmed by the owner's own look on 2026-12-12 (asked whether
  the dashboard's "Exposed schemas" box lists only `public` and
  `graphql_public`, the owner answered "yup"; Claude Code did not see the
  page, and the database holds no such setting to read).
- **Open:** the Supabase Backups page was not looked at (the runner's own
  backup copy was saved). *(The one confirmation job was read on
  2026-12-16: already `sent` on 2026-11-28, see "Known risks" 1.)*
- The local baseline is unchanged: Migration A plus the fix, **no W1**
  (W1 is applied locally only inside test sessions).

Known state (verified from a structure-only export of the shared DB,
2026-11-25):
- Applied: `gmail_reply_outbound_enum.sql`, `gmail_reply_and_html_support.sql`,
  `gmail_inbound_import_attachments.sql` (its tables/functions exist).
- The old `gmail_inquiry_confirmation.sql` was never applied and was deleted
  on 2026-11-27, together with its unused service/store code.
- Shared DB is PostgreSQL 17.11. Its structure is captured in
  `supabase/migrations/20261126000000_baseline_schema.sql` (byte-identical to
  the reviewed export; roles in `supabase/roles.sql`). It can lag behind the
  shared DB if anything changes there; re-export before relying on it.
  Since 2026-12-12 at the latest the shared DB also has Migration A, the
  last-admin fix and W1, since 2026-12-13 W2, since 2026-12-14 the
  Projects tables (P1) and since 2026-12-15 the two project website
  tables (P2) and the W3 rule change, since 2026-12-16 the Customers
  tables and the `inquiries.customer_id` column (C1) and that night the
  Activity history (A1), and since 2026-12-17 the inquiry email
  Migration 2 (M2), since 2026-12-23 the Build Journey text of one
  function (P3, and P4 that night), and since 2026-12-24 the W4 and
  W5 rule changes, and since 2026-12-25 the project films table and
  function text (P5) and the W6 rule change, and since 2026-12-27 the
  project order table and its function (P6), and since 2026-12-28 the
  W7 rule change, and since 2026-12-29 the Build Journey text of that
  one function again (P7), and since 2026-12-30 the W8 rule change,
  none of which this
  file contains (the exports of those days are in the shared runs'
  results folders, git-ignored).
- Shared DB privileges are hardened: `postgres` default privileges in `public`
  grant nothing to anon/authenticated/service_role; each object has explicit
  narrow grants. `braunwork_function_owner` has column INSERT on `inquiries`
  (name, email, phone, category, subject, message) only — not `id`.

**Migration A** (`backend/sql/public_inquiry_idempotency.sql`: idempotent
public inquiries + durable confirmation queue) **is on the shared DB: the
preflight of 2026-12-12 found it already applied (see above; who applied
it and when is UNVERIFIED)**. Never run it there again. History (status as
of 2026-11-26, when it was not approved):
- Reviewed section by section; it includes a permanent `GRANT INSERT (id)` on
  `inquiries` and a temporary role membership (revoked in the same
  transaction) for the ownership transfer.
- Local only: full dry run passed (preflight, self-test, exact post-checks
  incl. RLS policy text); then applied locally and kept; DB tests 23/23.
- Migrations B/C, the emergency rollback and monitoring are reference-only
  inside a `/* … */` block at the end of the file; never run them yet.
- The backend (L7) already calls the Migration A functions, so it must not run
  against a database without Migration A (submissions would return 503). The
  shared DB has it (see above).
- 2026-11-26: one real test email showed Gmail replaces our Message-ID. The
  resend rule was removed, `unconfirmed` and the service-role-only
  `get_inquiry_confirmation_status(uuid)` were added, and lookups now use the
  body reference. Re-validated locally after `db reset`: dry run, apply,
  DB tests 23/23, backend 245/245, frontend 80/80, lint and build passed.
- 2026-11-26 real Gmail test (local Supabase only) **passed**: exactly one
  confirmation sent to `braunworktesting@gmail.com`; the BWC reference was
  found in Gmail Sent on the first search; recipient, subject and body
  reference checks passed; the job completed as `sent` with the correct
  Gmail IDs.
- 2026-11-27: subject matching now collapses/trims whitespace (case-sensitive);
  backend tests 247/247.
- 2026-11-27 shared DB (run by the user, read-only + dry run): exports
  byte-identical to 2026-11-25; 19/19 preflight checks as expected; dry run
  (final `COMMIT` → `ROLLBACK`, one `psql` session, `ON_ERROR_STOP`) exit 0,
  ended in `ROLLBACK`; afterwards exports identical, test inquiry count 0,
  19/19 checks unchanged. Migration A was still NOT APPROVED / NOT APPLIED
  that day.
- Still pending: a live test of the staff-reply delivery check, production
  Message-ID domain, the Gmail production setup (Secret Manager provider,
  OAuth consent/verification).

## Local test database (Docker + Supabase CLI) — local only

Verified setup (L1–L5): Docker Desktop + WSL2, Supabase CLI **2.122.1**
(pinned), local PostgreSQL **17.11** (image `17.11.0.006`, pinned via the
git-ignored `supabase/.temp/postgres-version`; recreate it if `.temp` is
deleted). Plain `npx supabase` pulls a newer CLI and newer images — always pin.
In PowerShell use `npx.cmd` (execution policy blocks `npx.ps1`).

- Start: `npx.cmd supabase@2.122.1 start`
- Rebuild local DB: `npx.cmd supabase@2.122.1 db reset` (applies
  `supabase/roles.sql`, then `supabase/migrations/`, then `supabase/seed.sql`)
- Status: `npx.cmd supabase@2.122.1 status`
- Stop: `npx.cmd supabase@2.122.1 stop`

Files: `supabase/migrations/20261125235959_local_only_baseline_prepare.sql`
and `supabase/migrations/20261126000001_local_only_baseline_finish.sql` exist only so the
baseline dump replays locally with the same privileges as the shared DB.
`supabase/seed.sql` holds fake data only (fake logins at the top of the file).
The local DB currently also has Migration A applied (manually with `psql`
inside the `supabase_db_Braunwork` container, never as a CLI migration). A
`db reset` removes it; reapply with
`docker exec -i supabase_db_Braunwork psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 < backend/sql/public_inquiry_idempotency.sql`.
To run the backend locally, set `SUPABASE_URL`, `SUPABASE_ANON_KEY` and
`SUPABASE_SERVICE_ROLE_KEY` to the local values in the shell (they take
priority over `.env`; never write them into `.env` or print them). Set
`WEBSITE_CMS_ENABLED=false` in the same shell: since 2026-12-12 `.env`
switches W1 on, and the local baseline has no W1.
`supabase/.review/` (git-ignored) holds the reviewed exports.

**WARNING:** The baseline and the local-only helper migrations must **never**
be pushed to or applied to the shared database — they would rewrite live
functions and privileges. **Never run `supabase link` or `supabase db push`
against the shared project.** Shared-DB SQL is applied manually by the user,
only after review and approval.

**Local port exposure (verified 2026-11-30):** the local stack publishes ports
54321, 54322, 54323, 54324 and 54327 on all network interfaces, not only
localhost. CLI 2.122.1 has no bind-address setting, and Docker's engine
options `ip` and `default-network-opts` (in `%USERPROFILE%\.docker\daemon.json`)
did not change this. The Docker inbound firewall rules on the Windows Public
profile are set to Block. Do not start the stack without the user's approval,
and stop it straight after the work that needs it. Never print the keys that
`supabase start` and `supabase status` output.
Local sessions run only through the `offline-db-session` skill (two-layer
protection online, or offline). In the offline MG-2 run of 2026-12-09, with
Docker "Localhost only" on, all five ports listened only on 127.0.0.1 and ::1.

## Website CMS (W1) — implemented with mocks; migration and rollback verified locally (2026-12-09); fail-safe model approved (2026-12-10); applied on the shared database, residual-risk register approved, recorded as accepted (2026-12-12); switched on in the owner's `backend/.env` (2026-12-12)

Contact and Footer content only (Option A, design Revisions 7–8.7 accepted
2026-11-30; decisions in `PROJECT_DECISIONS.md`). The design text itself is
not in the repository; the SQL drafts are the authoritative database contract.

- **SQL drafts:** `backend/sql/w1_website_cms.sql` (migration) and
  `backend/sql/w1_website_cms_rollback.sql`: the migration was **applied on
  the shared DB on 2026-12-12** (after the last-admin fix, through
  `tools/shared-db/apply.mjs`; see "SQL migrations"); the rollback has
  never run there and would need its own approval. Never edit them without
  a new review; never run either of them on the shared DB again without
  the owner's approval.
  Reviewed SHA-256: migration `114ea0a9…016da7b` (2026-12-09: approved G5b
  correction after the TX-1 finding of Session 1, final `COMMIT` now on line
  2815; previously `4b37c519…1664f60`, the 2026-12-08 REG-6 bracket fix,
  lines 520/525, and before that `6a529add…8ff47f`), rollback
  `7166d932…031b78` (unchanged). The corrected migration passed the local
  Session 1 re-run on 2026-12-09 (48/48, see below); the first MG-2 run and
  the first Session 1 run used `4b37c519…`.
- **Safety switch:** `WEBSITE_CMS_ENABLED` (backend env) must be exactly
  `"true"` to enable W1; anything else keeps it off. While off, no W1 column
  or function is touched: the public endpoint returns `data: null` (the site
  shows its built-in content), admin website routes answer 503
  `WEBSITE_CMS_DISABLED`, and Staff Management shows no website access. Keep
  it off on any database where W1 is not applied (the local baseline). The
  shared DB has W1 since 2026-12-12, and since 2026-12-12 (03:09 PHT) the
  owner's `backend/.env` has `WEBSITE_CMS_ENABLED=true`: Claude Code set
  that one setting at the owner's request ("do it yourself please") with
  a small program that added the line, changed nothing else and showed
  none of the file. Rule since then: Claude Code never reads or prints
  `.env`; it changes a setting there only when the owner asks for that
  named setting, and only in that no-display way; secrets stay the
  owner's to enter. For a backend run against the local database (no W1)
  set `WEBSITE_CMS_ENABLED=false` in the shell for that run (shell values
  win over `.env`); otherwise the backend asks for W1 objects that are
  not there.
- **Backend:** server-generated request IDs; the actor always comes from the
  verified session; strict input checks; the database repeats every
  permission and validation check. Changes are never retried; an unknown
  outcome tells the user to reload. Version history follows D8-1 (staff get
  fixed creator labels only; only role exactly `admin` gets names and IDs).
  Preview tokens appear only in request/response bodies, never in logs.
- **Frontend:** public Contact/Footer load published content and fall back to
  the built-in content; `/admin/website` (forms, admin-only
  restore/preview/publish, history, conflicts); the staff
  website-access switch in Staff Management (admin only). Since
  2026-12-12 (owner's decision) the page no longer shows the "not yet
  confirmed by the company" notices and tags or the admin "Confirm" tick
  boxes. The database still keeps `unconfirmed_fields` and the backend
  still accepts `confirm_fields`; the page simply does not show or send
  them. Do not bring them back without the owner asking.
- **Tests so far:** backend and frontend tests with mocks; headless browser
  checks against a fake API (`tools/browser-checks/`, `npm run check:browser`;
  fake API only, not the real backend or database). The W1 database tests in
  `backend/test-db/w1/` ran locally on 2026-12-09 (Session 1: 46 of 47 on
  the old migration hash, then 48/48 on the corrected one; Session 2: 57/57
  with the Step D tests; see below); 187
  design test IDs are listed there as TODOs, classified by
  priority on 2026-12-09 (40 E1 essential for the first local verification,
  4 E2 before the shared database, 98 important, 45 optional). Priority is
  not acceptance: the design's §9.3 lists the test groups as mandatory
  regardless of priority (WP-2's status needs clarification from the source
  design). E1 status (updated 2026-12-09 after Session 2): 27 of 40 covered
  (all run and passed: 3 by MG-2, 13 by Session 1, again on the corrected
  migration, 11 by the Step D tests in Session 2), 13 outstanding (4 need
  STACK, 8 need a dedicated fixture session with a mandatory rebuild, 1
  blocked: W-T1-h). Details in `backend/test-db/w1/README.md`. The W-T1-h
  acceptance checklist (WK-0a/b, WC-1..3, WI-0/1/1h/2, E1–E9, WP-0) is kept
  separate from the register; W-T1-j (proposed 2026-12-09) is approved by
  D-3 (2026-12-10) as part of W-T1-h's replacement, not written yet. The W-T1-e,
  W-T1-h and W-T1-i texts were restored from the R8.1–R8.7 design record.
- **W1 test preparation, Step A (2026-12-09, no database used):** two
  catalog tests would have failed on the first run because Migration A also
  lives in `braunwork_private`: CI-1 (two unrelated deferrable foreign keys)
  and FK-1 (three more foreign keys). Both are now scoped to the W1 tables,
  with added safeguards (name and checker-function checks; no foreign key
  into W1 tables). The protected `--w1-tests` session was added
  (`tools/offline-db-session/w1tests.mjs`); its database-free unit tests
  pass. First run against the local database in Session 1 (below).
- **MG-2 local run (2026-12-09, offline, local DB only): PASS**, 67 steps, 0
  failed, 0 blockers. Diagnostic dry run 0 SQL errors; W1 migration applied
  locally; V1–V5 passed (V1: the PostgreSQL membership assumption held,
  granted by `supabase_admin`, admin option only; V5: `postgres` has
  BYPASSRLS); rollback applied; E3 = E0 and D4 = D0, so schema, roles and data
  are back at the baseline (W1 is **not** left applied locally). Watchdog: 20
  checks passed, no trip, clean exit. Supabase stopped afterwards; no
  listeners, containers or session/watchdog processes left. Report:
  `tools/offline-db-session/.out/2026-12-08T18-19-26-172Z-mg2/` (git-ignored).
- **Session 1 (2026-12-09, `--online --w1-tests`, local DB only, migration
  `4b37c519…`): TESTS FAILED, 46 of 47 tests passed**; harness, inventory and
  probes passed; W1 applied, rollback applied, E3 = E0 and D4 = D0 (W1 not
  left applied). Two earlier attempts were BLOCKED before any SQL (P-B
  connection cut off; watchdog heartbeat 16 s old, limit 15 s), most likely
  because RAM was 98% full; the passing run started with about 5.5 GB free
  (close heavy apps first). Report:
  `tools/offline-db-session/.out/2026-12-09T09-16-59-072Z-w1tests/`.
- **TX-1 finding and G5b correction (2026-12-09, approved; verified locally
  by the Session 1 re-run):** TX-1's direct name-only `UPDATE` of `staff_profiles`
  through service_role failed with `42501 permission denied for schema
  braunwork_private`, so its BWTXN check was never reached. Cause: G5b
  (`staff_website_identity_guard`, SECURITY INVOKER) declared a variable of
  type `braunwork_private.website_requests`, which PL/pgSQL resolves with the
  caller's rights when it first prepares the function in a session; TX-6
  passed only because TX-5 had prepared G5b as `postgres` on the same
  connection. Fail closed, not a security weakness, but order-dependent; it
  could also affect the staff-invitation upsert's conflict path. Fix: no
  typed DECLARE, `PERFORM website_require_registration(...)` instead of the
  assignment; still SECURITY INVOKER, no grant changes, rollback unchanged.
  New regression test G5B-1 (fresh service_role connection) in
  `staffAndGuards.w1db.js`, outside the 187-ID register.
- **Session 1 re-run on the corrected migration (2026-12-09, local DB only,
  migration `114ea0a9…`): PASS, 48/48 tests passed, 0 failed, 0 skipped**,
  including TX-1 (BWTXN now reached), TX-6 and G5B-1; harness, inventory and
  probes passed. W1 applied, rollback applied, E3 = E0 and D4 = D0: the
  local database is back at its baseline (Migration A, no W1); the shared
  database was not touched. Report:
  `tools/offline-db-session/.out/2026-12-09T09-41-12-610Z-w1tests/`.
- **Step D (2026-12-09, written without a database; passed in Session 2):** 9 tests for the
  11 unwritten E1 IDs in `catalog`, `transactions`, `staffAndGuards` and
  `concurrency` (`*.w1db.js`), with new SHA-256 pins for those 4 files in
  `w1tests.mjs`; plan, other pins and SQL hashes unchanged; W-T1-j not
  added. W-RA-c Option A (approved 2026-12-09, `PROJECT_DECISIONS.md`):
  `service_role`'s pre-existing whole-table INSERT/UPDATE on
  `staff_profiles` (which also covers the guard-set
  `website_access_changed_txid`) is kept and listed as the only exception
  to "guard-set columns granted to nobody"; W-RA-c reports it as present and
  checks that G5a refuses direct changes through `service_role` (42501).
  No SQL change. See `backend/test-db/w1/README.md`, "Step D".
- **Session 2 (2026-12-09, `--online --w1-tests`, local DB only, migration
  `114ea0a9…`): PASS, 57/57 tests passed, 0 failed, 0 skipped** (catalog
  17/17, content 2/2, transactions 11/11, operations 10/10, staffAndGuards
  9/9, concurrency 6/6, paging 2/2). The 9 Step D tests passed, covering
  the 11 mapped E1 IDs; W-RA-c (Option A): G5a refused all five direct
  changes through `service_role` with 42501. Safety checks passed (both
  Block rules, Docker "Localhost only", ports on 127.0.0.1/::1 only); MG-2
  steps, harness, inventory and probes passed. W1 applied, rollback
  applied, E3 = E0 and D4 = D0: the local database is back at its baseline
  (Migration A, no W1). Supabase stopped, no listening ports or containers
  left, watchdog exited normally; the shared database was not touched.
  Report: `tools/offline-db-session/.out/2026-12-09T10-39-04-851Z-w1tests/`.
  Not W1 acceptance.
- **STACK step (G2, written 2026-12-09, NOT YET RUN):** first G3 review
  2026-12-09: **not approved** (6 must-fix items); G2 remediation done the
  same day without any database. The consolidated G3 review that followed:
  **DO NOT APPROVE** (B1 watchdog/session race, B2 approval wording, C1–C4,
  minor items); consolidated remediation done the same day without any
  database or service (README, "G3 remediation (consolidated)");
  **awaiting a new G3 review; G3 not approved; Session 3 not authorized.**
  `backend/test-db/w1/stack.w1db.js` (5 tests: STACK-0 preflight, AR-6 (body
  code BW001 and unchanged data; the HTTP status is only recorded), STACK-1
  = W-T1-a/W-C-b/TX-4, STACK-2 calibration, RE-8 = only the real
  `POST /api/admin/staff` route with local GoTrue; plus STACK-A1, ancillary,
  not an acceptance item: Mailpit e-mail and the upsert conflict path) and
  `stackHelpers.js`, run as the last plan step through
  `tools/offline-db-session/w1stack.mjs`. The session reads the local anon
  and service-role keys with `supabase status -o json` (pinned CLI; must be
  local HS256 CLI keys), keeps them in memory, hands them to the test over
  IPC only (exact message shape, channel closed on every path; IPC instead
  of the planned fd 3 channel: approved as D-4 on 2026-12-10) and redacts
  all test output (whole keys, 16-character pieces, anything key-like);
  every request goes through a guarded fetch (127.0.0.1 ports 54321/54324
  and the test's own port only; header names and `apikey` checked; closed
  for good after one refusal); a socket audit in the test process refuses
  other destinations, DNS lookups and queries, UDP and Worker threads and
  checks every socket's peer (not covered: child processes, native code).
  The test's Express server uses a random port 20000–49151. PostgREST and
  GoTrue must both be positively identified and quiet afterwards. Since
  2026-12-10 (C3) the session deletes no Auth rows and compares no Auth
  snapshot: it only reads this run's new Auth rows as evidence (an unproven
  row or a reported but unproven user is a blocker); the verified rebuild
  removes them. *(Until then the session removed this run's proven Auth
  rows and compared every `auth` table with a snapshot.)* A running test step process is terminated before every
  Supabase stop, by the session or the watchdog. **Approved (G3 follow-up,
  2026-12-09):** terminate → verify exit → stop, bounded graceful then
  forced termination, unverified exit = SAFETY blocker with no cleanup or
  restoration claimed. **Approved 2026-12-10 as D-4** (checked against the
  source): the time limits (5 s / 10 s / 30 s held pipes / 10 s starting
  wait), stopping Supabase after an unverified exit (now also VOID and
  REBUILD-REQUIRED), and stop ownership (first claimant; one fallback).
  Trip coordination (B1): the watchdog commits a trip before reading the
  active-step record; the session records its intent (step start; the
  Auth cleanup phase was removed by C3) before checking for a commitment, so nothing new starts after a
  trip and a step starting at that moment is still terminated (or SAFETY).
  Neither side reacts instantly; MG-2 psql steps are outside this protocol.
  The session runner finishes a step on exit plus closed pipes (Node
  26/Windows `close` issue), never kills by PID after the exit, and reports
  a SAFETY blocker if output stays open after the exit (not reproducible on
  this PC; simulated test only). New pins for `stack.w1db.js` and
  `stackHelpers.js` only; plan, SQL and other pins unchanged; database-free
  session unit tests 111/111 (after the G2 remediation: 86/86). Expected Session 3:
  63 tests (57 + 5 + STACK-A1), only if all six run as written; after a
  pass E1 would be 31 of 40, E2 1 of 4. Open points to verify and
  limitations: `backend/test-db/w1/README.md`, "STACK step".
- **Final G3 review (2026-12-10): NOT APPROVED.** Architectural blockers
  P1 (watchdog survival after the session process dies), P2 (containment of
  the test process tree), P3 (database quiescence), plus the Auth cleanup
  findings. The owner then approved **D-1 to D-5** (2026-12-10,
  `PROJECT_DECISIONS.md`): **D-1** fail safe (any abnormal run VOID;
  permanent `REBUILD-REQUIRED` marker; nothing claimed as cleaned or
  restored; verified rebuild before another session; manual intervention
  may be needed; automatic crash recovery **not** claimed; replaces the
  P1/P2 experiments); **D-2** acceptance = all 40 E1 + TX-4 + one end-to-end
  publish test, the other 143 IDs (98 Important + 45 Optional) in a
  residual-risk register, never silently passed; **D-3** W-T1-h replaced by
  the two W-T1-i fault fixtures + W-T1-j (EXCEPTION source check of the six
  change functions) + existing TX coverage, the lock-witness proof moves to
  the Important residual group; **D-4** IPC, 5/10/30/10 s, first stop
  claimant owns the stop with one fallback, unconfirmed exit = VOID +
  REBUILD-REQUIRED; **D-5** the verified rebuild ends Sessions 3 and 4.
  **Implemented 2026-12-10 without any database, Docker or Supabase
  (C1–C4, harness only; NOT YET RUN):** `sessionGuards.mjs` (marker
  written atomically before any stop, blocks ordinary sessions, cleared
  only by a passing rebuild and kept as evidence; leftover-process
  preflight that never terminates anything; VOID result), `rebuild.mjs`
  (Migration A pin → pinned `db reset` → P-B → Migration A → schema/roles =
  baseline → seed profile = fresh seed → no W1 objects), the
  `--rebuild` route (compares with
  `tools/offline-db-session/.out/BASELINE-REFERENCE.json`, recorded by the
  first `--mg2`/`--w1-tests` session), C3 in `w1stack.mjs`, atomic trip
  record with `result: VOID`. No new pins (`stack.w1db.js` and
  `stackHelpers.js` unchanged); SQL hashes unchanged. Database-free session
  unit tests 103/103 with the process-starting tests excluded (see
  `PROJECT_STATUS.md`). Revision 9 of the P1/P2 experiment plan is
  shelved, not deleted (`docs/w1-archive/`). **G3 follow-up (2026-12-10,
  code and documents only, not run; unit tests 105/105, 25 process tests
  excluded):** `--rebuild` checks its baseline reference before anything
  starts; `--mg2` and `--w1-tests` write the planned marker after E0,
  before their first SQL statement (so every `--mg2` now needs a
  `--rebuild`); a running Supabase stack blocks before start; C2 also
  covers W1 scripts, `*.localdb.js`, the Supabase CLI and host `psql`,
  treats other forms as ambiguous, and re-checks before `supabase start`
  and before the first SQL. **Open blocker:** the baseline bootstrap (the
  reference is still trust-on-first-use; proposed: pinned hashes, no TOFU,
  an R0 verification rebuild; needs the owner's and G3's decision). Do not
  create `.out/BASELINE-REFERENCE.json`. **Awaiting a new G3 review;
  G3 not approved; Sessions 3–5 not authorized.** Details:
  `backend/test-db/w1/README.md`, "Final G3 verdict, fail-safe model and
  acceptance". **G3 round 2 (2026-12-10, code and documents only, NOT
  RUN; database-free unit tests 126/126, 25 process tests excluded and
  unverified):** the baseline bootstrap is resolved in code: trust on first
  use is removed (no `BASELINE-REFERENCE.json` is read or written); the
  only trusted baseline is the reviewed manifest
  `tools/offline-db-session/baselineManifest.mjs`, **REVIEWED** since
  2026-12-11 (G3 approved the values and the evidence-only `E_BEFORE_R0`;
  activated with the review record the same day, values unchanged; in
  `--r0`/`--rebuild` the `authenticator` → `service_role` check is evidence
  only, because no destructive step uses it), so `--r0` and `--rebuild`
  pass the manifest gate, while every SQL session refuses to start until
  R0 passes and is recorded (README, "G3 consolidated remediation, round 2"). New `.out/SESSION-IN-PROGRESS` marker (created before
  anything can start; phases preflight → stack-start → database-change;
  cleared only at a completed end; a killed run is handled only by
  `--resolve-session`, which never terminates or stops anything).
  `--mg2` retired; `--w1-tests` stays the authorized, separately approved
  test route (online only; offline mode is now read-only preflight only). C2 now
  also flags host `pg_dump`/`pg_dumpall`/`pg_restore`, any other
  `docker exec`, docker commands naming `supabase_db` or 54322, and
  `server.js`. D-3 written and pinned: `faultFixtures.w1db.js` +
  `fixtureSource.js` (W-T1-j, W-T1-i-0/1/2, Session 4 plan
  `--w1-fixtures`); CK-4, CK-6, W-C-c..e still not written. Session 5
  (end-to-end publish) designed in the README, not written.
- **2026-12-11 local runs (full execution authorization; shared database
  not touched):** the in-process guard was made asynchronous after a VOID
  R0 (suite 200/200); rebuild PASS; **R0 PASS** (recorded, not
  G3-reviewed). **Session 3: TESTS FAILED, 62 of 63** (57 database tests,
  STACK-0, STACK-1 = W-T1-a/W-C-b/TX-4, STACK-2, RE-8, STACK-A1 passed;
  **AR-6 failed: pre-existing defect** in `admin_update_staff_profile`,
  see "Known risks" 11). **Session 4: PASS 18/18** (W-T1-j, W-T1-i-0/1/2,
  CK-4, CK-6, W-C-c..e). **Session 5 (end-to-end publish): PASS 13/13.**
  Each ended with rollback, E3 = E0, a passing verified rebuild and no
  marker; none VOID. Quiet-check connection counts are evidence only since
  2026-12-11 (`PROJECT_DECISIONS.md`). E1: 39 of 40 at that point. Reports:
  `tools/offline-db-session/.out/2026-12-11T03-*` (git-ignored).
- **2026-12-11 afternoon and evening, Step 1 (local only; shared database
  not touched):** the owner approved the last-admin fix; the rebuild
  applies it after Migration A (manifest Revision 1, `7b9e4879…`); **R0
  with the fix: PASS** (05:29 UTC). **Session 3 with the fix: PASS, 63/63**
  (14:19 UTC; AR-6 passed; rollback, E3 = E0, verified rebuild, no
  marker). Three earlier attempts that day ended VOID and are not counted
  (a Windows shutdown mid-run, resolved with `--resolve-session`; a false
  "output held" safety stop in `runStepProcess`, fixed in `98308e4`
  without changing the rule; a protection check that could not complete
  on an overloaded PC). **E1: 40 of 40; TX-4 and the end-to-end publish
  passed.** Session-module suite 204/204. Details:
  `backend/test-db/w1/README.md`, "Step 1".
- **Shared-stage runner (2026-12-11/12):** `tools/shared-db/apply.mjs` (see
  "Commands"); unit tests 16/16; a failed first sign-in ends the run with
  no second attempt (Supabase blocks an address after repeated wrong
  passwords); a refused connection text is explained and asked for again
  (at most 5 times); the text with the password in it is accepted too
  (screen cleared, no history, nothing saved); a progress note with stage
  names only (`tools/shared-db/.out/last-start.json`); its questions were
  exercised on an emulated Windows console (made-up input, no
  connection); rehearsed on throwaway containers (the full run: every
  stage equals the locally tested state, `e00f431a…` after Migration A,
  `7b9e4879…` after the fix, `bd8f48e9…` after W1; and the `--from=P3`
  path on a copy that already had Migration A).
- **Shared stage (2026-12-12, 02:02–02:07 PHT): PASS.** Migration A found
  already applied; the fix and W1 applied; MG-1 and MG-6 passed there; the
  functional checks after each change passed (see "SQL migrations"). E2:
  4 of 4 (MG-1 and MG-6 on shared, TX-4 locally, EX-2 by the owner's look
  in the dashboard).
- **Residual-risk register approved by the owner (2026-12-12):** the 143
  IDs stay untested and documented as risks, none counted as passed
  (`PROJECT_DECISIONS.md`). The D-2 criteria are met with that: E1 40 of
  40, TX-4, the end-to-end publish, the approved register, and the code
  checks on `3601686` (backend 310/310, frontend and shared 121/121, lint,
  build).
- **W1 is recorded as accepted (2026-12-12, about 02:50 PHT):** EX-2, the
  last open item, was confirmed by the owner (see "SQL migrations";
  `PROJECT_DECISIONS.md`, "W1 accepted"). **Not part of the acceptance:**
  the 143 residual-risk IDs (none run, none counted as passed); W1 in use
  through the real backend and website on the shared database (it was
  still switched off then); the judgement calls marked "not
  G3-reviewed". The content W1 published on the shared database equals
  the site's built-in content (compared 2026-12-12), so switching on
  changes nothing visitors see until someone publishes a change.
- **W1 switched on (2026-12-12):** `WEBSITE_CMS_ENABLED=true` is in the
  owner's `backend/.env` since 03:09 PHT (see "Safety switch"). First
  check through the real backend at 20:37 PHT (started by Claude Code
  from the owner's settings for about 15 s with the confirmation worker
  forced off for that run, then stopped): start-up line "Website CMS is
  on."; `GET /api/website/content` answers 200 with the published
  Contact and Footer, equal to the built-in content, and the website's
  own loader accepts it; the admin website routes answer 401 without a
  login (no longer 503 `WEBSITE_CMS_DISABLED`). **Not checked:** the
  signed-in `/admin/website` page, saving, preview, restore and publish
  through the real backend, and the staff website-access switch (all
  need a login). That evening the owner opened the signed-in page with
  their own backend and website running and quoted the Footer notice
  from it, so the page loads; saving, preview, restore, publish and the
  staff website-access switch are still unused there. Also open: the
  company's confirmation of the Contact and Footer values. Side finding,
  older than W1 and unchanged: `GET /api/supabase/health` answers 503
  because it reads `staff_profiles` as `anon`, which has no SELECT
  grant; nothing calls that route.

## Website pages (W2): page text, reviews, photos — built; applied on the shared database (2026-12-13, 23:42 PHT); real-use test on the live system passed (2026-12-14)

Details: `PROJECT_STATUS.md`, "Website Management beyond W1";
decisions: `PROJECT_DECISIONS.md`, "Website Management: decisions of
2026-12-12/13".

- **What exists:** tabs Home, About, Services, Materials, Process,
  Reviews and Photos on `/admin/website` (since 2026-12-15 the photo
  spots are shown inside each section's tab instead of a Photos tab;
  the Photos document is unchanged, see "Website later fields (W3)"),
  on the W1 engine (seven more
  documents; same draft, preview, publish, history, permissions). Photo
  uploads: `POST /api/admin/website/photos` (JPEG/PNG/WebP, 15 MB,
  re-encoded to WebP without camera or location details, private bucket
  `website-photos` created by the backend); public delivery
  `GET /api/website/photos/:id` only while the published Photos document
  names the photo. The website QR code needs no backend.
- **SQL:** `backend/sql/w2_website_pages.sql` (SHA-256
  `87b9562f876eca520e51d50cbc779a130417a3b0d9ca7a84938a7a49d6e58379`,
  final `COMMIT` on line 1338) and its rollback (`df04bc62…646b4`) are
  **generated**: change `shared/websiteContentSpec.js` or
  `src/data/sitePageContent.js`, run
  `node tools/website-sql/build-w2.mjs`, then update the pin, the commit
  line and `LOCAL_EXPECTED.afterW2` in `tools/shared-db/apply.mjs` (and
  its test) from a new rehearsal. Never edit the SQL by hand. **Approved
  by the owner and applied on the shared database on 2026-12-13, so both
  files are final now, like the W1 files:** do not regenerate or change
  them; a later change of the rules or of the seeded text needs a new,
  separately reviewed and approved migration (the generator steps above
  are how that migration would be built, not something to run on W2
  again). Never run either file on the shared DB again without the
  owner's approval; the rollback has never run there. The header inside both
  files still reads "PROPOSED / NOT APPROVED": they were applied exactly as
  pinned, so that text stays; this section is the record of the approval.
- **Shared stage, 2026-12-13, 23:38–23:43 PHT: PASS**
  (`node tools/shared-db/apply.mjs --from=P8` in a console window the
  owner typed into; details in `PROJECT_STATUS.md`, "Shared stage for
  W2"). P0: same database as on 2026-12-12 (exports identical to
  `3065c326…01571`), W1 there, W2 not; backup copy saved. P8 dry run: 0
  errors, `ROLLBACK`, nothing changed (Supabase's hosted setup accepts
  the function replacement). P9: `COMMIT`; 9 documents; Contact and
  Footer rows untouched; 9 functions replaced with unchanged owners and
  grants, 1 helper added (editor role only); inquiries, staff and every
  other table unchanged; functional checks passed. Shared structure
  export after W2: `67b4f9e4…13f3d4` (differs from the local
  `fdfedd5f…04f66` in the same two known lines). A second run is
  refused by the preflight and needs the owner's new approval anyway.
- **On a database without W2** (the local baseline) the Website page
  lists only the documents that database has, and the public site shows
  its built-in text and sample photos. Nothing breaks when the backend is
  newer than the database.
- **Rehearsals (throwaway containers, fake data, no published database
  port; need Docker Desktop, not the local Supabase stack):**
  `bash tools/website-sql/setup-rehearsal.sh` builds `bw-rehearsal-db`
  (baseline + Migration A + fix + W1; `--baseline` stops before
  Migration A), optionally `node tools/website-sql/prior-use.mjs` (gives
  it the history of a database in real use, which the shared database
  has), then `node tools/website-sql/rehearse-w2.mjs` (63 checks)
  and `node tools/website-sql/stack-check-w2.mjs` (33 checks, real backend
  code through PostgREST), and the runner with
  `--rehearsal --auto-go [--from=P8] [--backup]` and the env values
  `BW_REHEARSAL_HOST`, `BW_REHEARSAL_NETWORK`, `BW_REHEARSAL_PASSWORD`.
  Remove the container and the network `bw-rehearsal-net` when done.
- **Through the real backend after the stage (public routes only):**
  `GET /api/website/content` returns nine documents; the seven new ones
  and Contact equal the built-in content. Seen in 3 of 4 short runs: the
  very first request after start-up timed out (10.8 s, 503, the site
  then shows its built-in content once). Cause, measured that night:
  the PC's internet connection dropped about half of all connections to
  Cloudflare, which Supabase's API is behind (GitHub and Google were
  fine); later requests failed the same way now and then. Not the code,
  not W2. If the backend answers slowly or with 503 on this PC, check
  the connection first.
- **Real-use test on the live system, 2026-12-14 (about 11:00 PHT):
  PASS.** Done by Claude Code at the owner's request in a separate Edge
  window the owner signed in to (Claude Code never saw the password or
  the session). Footer corrected, a Home text edit and its reversal, one
  test picture uploaded to real Supabase Storage (bucket
  `website-photos` created private by the backend), each through save →
  preview → publish; the draft photo answered 404 publicly, the
  published one 200 as WebP without EXIF, and 404 again after the sample
  photo was published back. Details: `PROJECT_STATUS.md`, "Real-use
  verification". The test file `cbdf6385-….webp` stays in the private
  bucket. Way of working for such tests: the owner signs in themselves
  in a window Claude Code opens; never take a login from the owner's
  own browser, never reload that tab (the session lives in page memory).
- **Not verified:** restore, discard, the staff website-access switch
  and a non-admin staff member on the shared database. (The bucket was
  seen as private by the owner on 2026-12-15; see the P2 section.)
- **Found 2026-12-13 through the public route:** the Footer published on
  the shared database has the company name "Brownwork Builders
  Corporation" (so save, preview and publish work there; who and when
  not looked up). It stays on the public footer until someone publishes
  a correction; never change it yourself. The owner confirmed on
  2026-12-13 that "Braunwork Builders Corporation" is correct;
  **corrected and published on 2026-12-14** (by Claude Code on the
  owner's instruction, through the Footer tab). The rule stays: never
  change live content without the owner asking for that change.
- **Content rules:** an uploaded photo shows no "Sample photo" label, so
  only photos Braunwork may use go in; the Projects section and the
  Portfolio stay untouched until the Projects page exists (one project
  record, no duplicate).

## Website later fields (W3): Home video, core values, photos per section — built; SQL applied on the shared database (2026-12-15, 18:35 PHT); the Home video and the core values PUBLISHED through the page at the owner's request (18:43 and 18:45 PHT)

Details: `PROJECT_STATUS.md`, "Website editing by section, Home video
upload and core values"; decisions: `PROJECT_DECISIONS.md`, "Website
editing by section, Home video and core values: decisions of
2026-12-15".

- **What exists:** `/admin/website` has one tab per section (Home,
  About, Services, Materials, Process, Reviews, Contact, Footer); a tab
  with photo spots has a "Text / Photos" switch (Home: "Photos &
  video"). **There is no Photos tab any more**, but there is still ONE
  Photos document underneath: all photo spots and the video are saved,
  previewed and published together, and the page says which other
  sections a publish covers. Home → "Photos & video" takes a video
  upload for the hero. About has the core values with two texts each
  (internal team, external stakeholders); the public page shows them
  with two small buttons per value (since 2026-12-23 the four panels on
  the About page, in `src/pages/About.jsx`).
- **Video uploads:** `POST /api/admin/website/videos` (MP4/MOV, 60 MB,
  2–45 s, at least 640 px wide; one at a time). The backend re-encodes
  every upload with `ffmpeg` (no sound, subtitles, location or camera
  details; H.264, at most 1600 px wide) and keeps a still picture;
  private bucket `website-videos`, created private by the backend on the
  first upload (it does not exist yet). Public delivery
  `GET /api/website/videos/:id` and `/poster`, with byte ranges, only
  while the published Photos document names the video. **The server
  needs `ffmpeg` and `ffprobe`** (on this PC they are installed; set
  `FFMPEG_PATH`/`FFPROBE_PATH` otherwise); without them video uploads
  answer 503 with a plain message and nothing else is affected.
- **The new fields are optional:** `about.core_values_label`,
  `core_values_title`, `core_values`; `photos.home_video` (`optional` in
  `shared/websiteContentSpec.js`). Content stored without them is valid;
  readers fill them from the built-in content (`completePageContent`);
  a save leaves a new field out while the stored draft lacks it and its
  value is still the built-in one (`contentToSave`). So the newer
  backend and website work on a database without W3, and the older text
  stays valid with W3.
- **W3 is on the shared database since 2026-12-15 (18:35 PHT)**, so a
  changed core value and an uploaded video can be saved there. A
  database without W3 (the local baseline) refuses such a save (the
  page shows a plain hint); ordinary saves work there.
- **First real use, 2026-12-15, 18:41–18:47 PHT: PASS** (at the
  owner's request, in a separate Edge window the owner signed in to;
  details in `PROJECT_STATUS.md`, "Home video and core values
  published through the page"). The 14-second kickoff loop was
  uploaded in Home → "Photos & video" (cleaned by the backend in 10 s
  to 1600×900, 13.9 s, 3.8 MB; this created the private bucket
  `website-videos` on the real Storage), saved, previewed and
  **published at 18:42:54 PHT** with the caption "Kickoff day
  highlights"; the draft video answered 404 publicly before the
  publish and 200 (also in parts) after it. The four C.A.R.E. values
  were stored through the About tab (one edit and its reversal, so the
  stored text is the owner's, value by value) and **published at
  18:45:04 PHT**. Every other document, text and photo spot is
  unchanged. "Public" means this PC's development site (nothing is
  deployed). The clip built into the code was removed afterwards
  (`siteHeroVideo` is `null`; the two files were moved to the owner's
  Downloads folder, never committed). Found and fixed on the way:
  `useHeroVideo` did not start a video that replaced another one in
  the same element (the uploaded one arriving after the built-in
  clip), so it stayed paused on its first frame.
- **Replaced on 2026-12-24 (15:21 PHT) at the owner's request:** the
  published Home video is now a 13-second cut from the company's
  day-two reel, caption "On site, day two" (see "Asset integration").
  The kickoff loop is no longer published (its address answers 404;
  the file stays in the private bucket).
- **Never remove or replace the published video, and never change the
  published core values, without the owner asking.** Uploading or
  publishing another video changes the live website: only when the
  owner asks.
- **SQL:** `backend/sql/w3_website_later_fields.sql` (SHA-256
  `03343fb380e1fcdfaf2eda9d27f45e3db21c66614798602ad841282d2a531432`,
  final `COMMIT` on line 804) and its rollback (`94a080f1…7d0d104`),
  **generated** by `node tools/website-sql/build-w3.mjs` from
  `tools/website-sql/w3-inputs.json` (the rules of 2026-12-15) and the
  generated W2 functions. **Approved by the owner and applied on the
  shared database on 2026-12-15, so both files are final now, like the
  W1, W2, P1 and P2 files:** do not regenerate or change them, and
  never change `w3-inputs.json`; a later change of the rules needs a
  new, separately reviewed and approved migration. Never run either
  file on the shared DB again without the owner's approval; the
  rollback has never run there. The header inside both files still
  reads "PROPOSED / NOT APPROVED": they were applied exactly as
  pinned, so that text stays. W2's own inputs are frozen in `tools/website-sql/w2-inputs.json`
  (never change that file; the W2 files must stay byte-identical). It
  changes three things and **no stored row**: the CHECK constraint
  `website_versions_fields_check` (the new field names), the validator
  `braunwork_private.website_validate_content` (new embedded rules; an
  optional field may be missing) and `public.website_save_draft` (the
  longer list of field names; replaced acting as its owner role through
  a temporary membership and a temporary CREATE on schema public, both
  removed in the same transaction). No new table, function, role, grant
  or policy. The rollback puts the W2 state back and **refuses once any
  stored version uses a new field**.
- **Rehearsals (throwaway containers, fake data; need Docker Desktop):**
  the chain of "Website pages (W2)" (`setup-rehearsal.sh`,
  `rehearse-w2.mjs`), optionally the Projects and P2 rehearsals, then
  `node tools/website-sql/rehearse-w3.mjs` (65 checks; leaves W3
  applied and in use, so the rollback refuses afterwards: make a fresh
  container for another run), `node tools/website-sql/stack-check-w3.mjs`
  (26 checks, real backend code through PostgREST, real `ffmpeg`), and
  the runner with `--rehearsal --auto-go --from=P14 [--backup]` on a
  container that stops at the project website side (run it BEFORE
  `rehearse-w3.mjs`, or run the W3 rollback in the throwaway container
  first). Remove the container and network after.
- **Shared stage, 2026-12-15, 18:33–18:36 PHT: PASS**
  (`node tools/shared-db/apply.mjs --from=P14` in a console window the
  owner typed into; details in `PROJECT_STATUS.md`, "Shared stage for
  W3"). A first start at 17:23 PHT stopped in P0 before anything was
  read: for about an hour the Session pooler accepted connections but
  did not answer (from this PC and from Docker alike, while the
  project's API kept working); nothing was changed, and the second
  start passed. P0: same database as after the project website stage
  (`ea73a756…1fed07f2`), backup saved. P14: readiness (W2 there
  exactly, nothing of W3, no stored version uses a new field) and dry
  run; P15: `COMMIT`, a look from outside (two functions with the
  generated text, owner and grants as before; every other function,
  table, stored website row, role membership, Projects and its website
  side unchanged; 11 schema lines replaced by 19), then the existing
  checks at level 5 (inquiries, staff, BW001, the nine documents).
  All as expected: dry run 0 errors and `ROLLBACK`, exports
  byte-identical; `COMMIT` (2.1 s); every stored website row, every
  other function, every table, role membership and row count
  unchanged; the roles export unchanged. Shared structure export after
  W3: `c0643c05…ae20c6e34` (differs from the local
  `b1269d0b…68a69895` in the same two known lines). Through the
  owner's running backend right after: the public content route
  answers with the nine documents (none has a new field stored), an
  unknown video ID answers 404, the admin routes 401. A second run is
  refused by the readiness check and needs the owner's new approval
  anyway.
- **Tests (2026-12-15):** backend 397/397; frontend, shared and tools
  243/243; browser checks 320/320 (15 + 142 + 21 + 66 + 76, after the
  first real use; 319 before it);
  rehearsal 65/65; stack check 26/26; runner rehearsal every phase as
  expected (structure after: `b1269d0b…68a69895`). The W2, Projects and
  P2 rehearsals still pass with the frozen W2 inputs (63, 33, 59, 70).
- **Reorganised for easier finding (2026-12-15, audit Step 1, admin
  page only):** `/admin/website` opens on an Overview; each section is
  split into named parts (one open at a time) with photos beside their
  text, "Change photo", and a "How it looks" picture drawn from the
  form (not saved, not public; staff see it too); a Projects tab leads
  to Project Management; project tabs are "Project · internal" and
  "Website · public". No backend, SQL, stored content or permission
  changed. Browser checks 351/351 (Website suite 173). Steps 2 (a
  backend read for website state in the project list) and 3 (editable
  fixed texts, needs a migration) are not started and need the owner's
  approval. Details: `PROJECT_STATUS.md`, "Website Management
  reorganised for easier finding".
- **Visual first (2026-12-15, evening, admin page only; Step 1 is
  commit `88135e9`, this work commit `f1b5d91`):**
  Overview cards are pictures of the real sections; a section shows
  its parts as picture cards beside the live picture; one item opens
  at a time (`WebsiteManagement.jsx`, `WebsiteVisual.jsx`,
  `websiteMedia.js`). Save sends the section's text, then the photos,
  and reports each; a failed part keeps its edits and is the only one
  sent next time; an unknown result or conflict needs "Reload" first.
  The Photos row of Preview & publish says all sections' photos go
  live together and offers only "Publish all photos". Keep it that
  way: the Photos document cannot publish one section or one photo.
  No backend, SQL, stored content or permission changed. Browser
  checks: Website suite 203. Details: `PROJECT_STATUS.md`, "Website
  Management made visual first".
- **Not verified:** removing the published video (replacing it was
  done on 2026-12-24), restore
  and discard with the new fields, a non-admin staff member; the bucket
  `website-videos` was not looked at in the dashboard (the backend
  creates it private; a draft video answered 404 without a login); a
  real phone, Safari, Firefox; a production host (does it have
  `ffmpeg`?).
- **Content rules:** the core value texts are the owner's, word for
  word (two phrases read oddly: "as we believe that treating our work
  is an art form", "and respectful working culture"; change them only
  if the owner asks). The kickoff clip (published from 2026-12-15 to
  2026-12-24) shows staff and workers
  recognisably and comes from a file marked "For Checking": the owner
  asked for it on the website (2026-12-15); the company's and the
  people's agreement is not confirmed (the owner said on 2026-12-24
  that the staff agree to appear, without names or positions). Keep
  such a clip out of the
  public repository: a video belongs in Website Management, not in
  the code.

## Website more pictures (W4): several pictures per service and material, a photo per further service — built and tested on this PC (2026-12-24); SQL applied on the shared database (2026-12-24, 08:54 PHT); committed on `arvin` (`04b5a46`), not pushed; the first company pictures UPLOADED AND PUBLISHED through the page at the owner's request (2026-12-24, 09:12 PHT)

Details: `PROJECT_STATUS.md`, "Several pictures per service and
material, a photo per further service (W4)"; decisions:
`PROJECT_DECISIONS.md`, "Several pictures per service and material:
decisions of 2026-12-24".

- **Why:** after the review of the company's own photos (see "Company
  photos" below) the owner chose "2. add yup! just make it look
  professional as usual!" (2026-12-24): each service and material may
  show several pictures instead of one. That covers building it; it
  did NOT cover uploading or publishing any picture, nor the
  database run; the run and a commit without a push came with the
  owner's "go" the same morning.
- **What exists (public, `src/pages/Services.jsx`):** *(since
  2026-12-25 evening a tile shows one picture and "N photos" and leads
  to the service's own page, which shows them all; the frame below and
  `PictureStack.jsx` are gone: see "Services, Materials and the team on
  pages of their own")* a service tile
  with more than one picture shows them in its own frame
  (`src/site/PictureStack.jsx`: arrows, fine lines, an "N photos"
  label; a click opens them full screen; on a phone only the label and
  the full-screen view, with swipe). The full-screen view is
  `src/site/PhotoViewer.jsx`, shared with the project page; it keeps
  the "Sample" label on a sample photo. An open material close-up with
  more pictures says "1 / 4 · Next close-up" and steps on another
  click. Each further service has its own photo place and shows the
  sample chosen by its name (`furtherServicePhotoKey`) until a photo
  is published for it. A tile with one picture is exactly as before.
  The pictures come from `useMorePhotos`
  (`src/components/useSitePhotos.js`) and `resolveMorePhotos`
  (`src/data/sitePhotoRules.js`): the tile's own photo spot is always
  the first picture of its set.
- **Rules** (`shared/websiteContentSpec.js`): 13 optional fields in
  the Photos document: `services_more_1..6` (0 to 7 entries each: 8
  pictures per service), `materials_more_1..6` (0 to 3: 4 per
  material), `services_other` (exactly 8 places, used by position in
  the Services text's list of further services). Each entry is a photo
  spot. The Photos document's size limit is 32768 bytes (was 24576).
  Exports: `websiteMorePhotos`, `websiteMorePhotosField(section,
  index)`, `websiteOtherServiceSpots`. Stored content without the
  fields stays valid, and a save leaves a new field out while the
  stored draft lacks it and nothing was added (`contentToSave`).
  Further pictures are not "photo spots" of the layout: the fixed
  spots stay 26. It is still ONE Photos document: everything is saved,
  previewed and published together.
- **Website Management:** Services → a tile and Materials → a swatch
  have a "More pictures" part under the tile's own photo
  (`MorePhotosEditor` in `src/admin/WebsiteVisual.jsx`; several files
  at once, a description and the part to keep in view per picture,
  Earlier/Later/Remove; a further picture of a service needs a
  description, a further close-up does not). Services → Other
  services has one photo spot per further service, named after it.
  The Overview counts 30 photos to replace (26 spots and the four
  further services' samples). A content that is too large altogether
  is refused by the page before sending (`contentSizeProblem` in
  `src/admin/websiteManagement.js`).
- **Backend:** no backend file changed; it checks with the shared
  rules file and `photoIdsOf` walks every list, so a published
  further picture is served by the existing public photo route and a
  draft one is not.
- **No switch.** A database without W4 refuses a save that uses a new
  field (the page shows a plain hint); ordinary saves work.
  **The shared database has W4 since 2026-12-24 (08:54 PHT)**, so
  further pictures and a further service's photo can be saved on the
  live system; the local baseline does not have it.
- **SQL (approved by the owner and applied on the shared database on
  2026-12-24, so both files are final now, like the W3 files: never
  edit or regenerate them, and never change `w4-inputs.json`; the
  rollback has never run there and needs its own approval; the header
  inside still reads "PROPOSED / NOT APPROVED": they were applied
  exactly as pinned, so that text stays):**
  `backend/sql/w4_website_more_photos.sql` (SHA-256
  `511dab97dca76bda01380de02ea8ffd0b2c4e006b84ad319bd1c527ce7d41f04`,
  final `COMMIT` on line 902) and
  `w4_website_more_photos_rollback.sql` (`b48767fa…fc4d99df`),
  **generated** by `node tools/website-sql/build-w4.mjs` from
  `tools/website-sql/w4-inputs.json` and pieces the W3 generator
  exports (the W2 and W3 files stay byte for byte as pinned:
  `build-w2.mjs --check`, `build-w3.mjs --check`,
  `build-w4.mjs --check`). A later change of the rules in
  `shared/websiteContentSpec.js` makes `build-w4.test.mjs` fail on
  purpose: it needs a new, separately reviewed and approved migration,
  built the way W4 was built on W3 (frozen inputs of its own, new pins
  in `tools/shared-db/apply.mjs`, new rehearsals).
  Like W3 it changes three things and **no stored row**: the CHECK
  constraint `website_versions_fields_check` (13 more names), the
  validator `braunwork_private.website_validate_content` (the new
  optional fields and the larger Photos limit; every other document's
  rules as in W3; md5 `d2f0e250…` → `d3108b45…`) and
  `public.website_save_draft` (the longer field list; md5
  `de31f0c5…` → `821ce3ae…`; replaced acting as its owner role
  through a temporary membership and a temporary CREATE on schema
  public, both removed in the same transaction). No table, column,
  role, grant, policy or other function. It runs only on the exact W3
  state and refuses a second run. The rollback puts the W3 state back
  and refuses while any stored version uses a new field or a Photos
  version is above the earlier limit.
- **Runner:** P26
  (readiness, the existing checks, dry run) and P27 (`COMMIT`, a look
  from outside, the existing checks, the W4 rules asked read-only: 8
  contents accepted, exactly 9 refused), `--from=P26`;
  `tools/shared-db/sql/w4_snapshot.sql`, `verify_w4.sql`; structure
  after it in the rehearsals `4be8721a…806f7f4d`
  (`LOCAL_EXPECTED.afterW4`; 5 export lines replaced by 5). P27's
  own W4 checks only read: W1's guard lets only the backend's own
  database login save a website draft.
- **Shared stage, 2026-12-24, 08:52–08:55 PHT: PASS**
  (`node tools/shared-db/apply.mjs --from=P26` in a console window the
  owner typed into; details in `PROJECT_STATUS.md`, "Shared stage for
  W4"). Asked with the script explained, the owner answered "go" and
  pasted the connection string themselves. P0: same database as after
  the P4 stage (`013e0dbe…3702ea5567`), backup saved (31 tables).
  P26: readiness and the existing checks as expected; dry run 0
  errors, `ROLLBACK`, everything unchanged. P27: `COMMIT` at 08:54:32
  PHT (1.8 s); the rule lists the 13 new names and only the text of
  the two functions differs (md5 `d3108b45…`, `821ce3ae…`; owner and
  rights as before); every other function, table, role and membership,
  the nine published documents and all 31 tables' rows unchanged; the
  existing checks passed and were rolled back; the W4 rules asked
  read-only: 8 accepted, exactly the 9 expected refusals; 5 export
  lines replaced by 5; roles export unchanged. Shared structure after
  W4: `f66326cf…d0a03ab800` (differs from the rehearsed `4be8721a…`
  in the same two known lines, compared line by line). Through the
  owner's running backend right after: the content route answers with
  the nine documents (no new field stored), the admin routes 401. A
  second run is refused by the readiness check and needs the owner's
  new approval anyway.
- **Rehearsals (throwaway containers, fake data; need Docker
  Desktop):** bring `bw-rehearsal-db` to today's state
  (`setup-rehearsal.sh`, `tools/projects-sql/auth-uid.sql` as
  `supabase_admin`, optionally `prior-use.mjs`, the runner with
  `--rehearsal --auto-go --from=P8` through P25), then
  `node tools/website-sql/rehearse-w4.mjs` (82 checks; it compares
  the database's rules with the JavaScript rules on 922 contents),
  `node tools/website-sql/stack-check-w4.mjs` (36 checks, real
  backend code through PostgREST) and the runner with
  `--rehearsal --auto-go --from=P26 [--backup]`. Remove the container
  and network after.
- **Tests (2026-12-24):** frontend, shared and tools 399/399; backend
  488/488; browser checks 617/617 (Website 245); rehearsal
  82/82; stack check 36/36; runner rehearsal every phase as expected.
- **First company pictures, 2026-12-24 (09:04–09:14 PHT): PASS**
  (the owner's "okay go" to a proposed selection; in a separate Edge
  window the owner signed in to; details in `PROJECT_STATUS.md`,
  "First company pictures published"). Uploaded, saved, previewed and
  **published at 09:12:07 PHT**: the six service tiles with 8, 3, 3,
  3, 4 and 4 pictures, the further services Interior Design,
  Renovation and Interior Fit-out with one each ("2D & 3D Design
  Layout and Visualization" keeps its labelled sample), the six
  material close-ups with 3, 2, 2, 2, 2 and 2 pictures. Every other
  document and photo field is unchanged; all 42 pictures the
  published Photos document names answer 200 without a login; the
  Overview says "14 photos to replace" (29 before). The smaller
  copies that were uploaded are in `Documents\Braunwork website
  uploads\2026-12-24` on this PC, outside the repository. Which
  picture leads a set, the order and every description were Claude
  Code's choices. **Open:** the clients' agreement (homes and shops;
  the four store pictures most clearly), two pictures show team
  members, the material names were matched by eye and need the
  company's confirmation. "Public" means this PC's development site.
- **Not verified:** replacing, reordering or removing a further
  picture on the live system; restore and discard with the new
  fields; a non-admin staff member; a real phone, Safari, Firefox.
- **Company photos (2026-12-24):** the company's own photos and videos
  are in `Downloads\Braunwork` on this PC: READ ONLY, never change,
  move or delete anything there, and never copy any of it into this
  public repository. Claude Code's review page is outside the
  repository (`Documents\Braunwork asset review`; pictures are named
  by codes A/B/C/D/T/P) and is never published. The owner approves
  picture choices one by one and handles the Portfolio selection
  themselves; pictures of clients' shops need the clients' agreement;
  team members are named only from what the company supplies (never
  from name tags or ID cards in a picture). A picture goes on the
  website only through Website Management, on the owner's word, from a
  smaller copy made in a new folder (originals untouched).
- **Content rule:** uploading and publishing pictures changes the live
  website (and a publish covers the photos of every section): only
  when the owner asks. A set whose first picture is still a sample
  starts with a labelled sample. **Never remove, replace, reorder or
  re-describe the published company pictures without the owner
  asking.** A description on the website never names a shop or a
  client.

## Asset integration (2026-12-24, afternoon): the full-screen view of the service pictures fixed (not committed yet); the Home video REPLACED AND PUBLISHED at the owner's request (15:21 PHT); three commercial projects saved as drafts (15:23–15:24 PHT) and PUBLISHED at the owner's request (18:54–18:55 PHT)

Details: `PROJECT_STATUS.md`, "Services full-screen view fixed; Home
video replaced; three commercial projects saved as drafts";
decisions: `PROJECT_DECISIONS.md`, "Asset integration: decisions of
2026-12-24 (afternoon)".

- **The owner's brief of that afternoon** still counts for the work
  that follows from it: stop and explain before any shared database,
  SQL, migration, security, environment, production or destructive
  change, and wait for the owner's explicit approval; "Do not publish
  unapproved project content."; the kickoff video is for the Process
  background only and never becomes a project or a gallery; the
  day-two reel is for the Home background ("Do not confuse these two
  assignments"); no forced before/after.
- **Full-screen view** (`src/site/PhotoViewer.jsx`, styles at the
  end of the viewer rules in `src/styles/site.css`): a picture is
  always shown whole. The picture row of the view takes the height
  that is left (`minmax(0, 1fr)`) and the picture is laid into its
  frame with `object-fit: contain`. Do not go back to an auto-sized
  row: a tall picture then runs past the frame and is cut (that was
  the owner's "appear cropped"). **Since 2026-12-26 one fixed frame**
  (the owner: "build the fixed frame so nothing is cropped but make
  sure it is not too small or not too big", then "yes, keep this
  size"): `.mt19` inside `.fr19` (a size container) has the same size
  for every photo of a view, 4:3 where the room is wider than tall, 4:5
  where it is taller (a phone held upright), as large as the room
  allows, at most 1200 × 900 (upright 720 × 900); the photo lies whole
  inside a margin of the frame's lighter ground (`--mat`, 20 px, 10 px
  on a phone), never enlarged past its own size; a click on that
  ground closes the view; below 520 px of height the row of small
  photos goes. Sizes: 869 × 652 at 1440 × 900, 779 × 584 at
  1366 × 768, 1109 × 832 at 1920 × 1080, 390 × 488 on a 390 × 844
  phone (a project page's frame is a little taller: no caption line).
  Shared by the service, material, team and project pages; the film
  player has no frame. Never fill the frame by cropping.
- **Home video:** see "Website later fields (W3)". The upload copy and
  the cut for Process are in `Documents\Braunwork website
  uploads\2026-12-24 videos` on this PC, outside the repository.
  The Process cut (7.9 s, only shots of the team in the black
  uniform) is on the website behind Process since 18:05 PHT (W5).
- **Three commercial projects (a pilates studio, a matcha shop, a
  café):** real project records with pictures and a saved Website
  draft each, created through the page; **published at the owner's
  request on 2026-12-24** ("publish the 3 new projects urself"):
  "Joie" 18:54:42, "Matcha Mama" 18:54:56 (with its Build Journey,
  switch on) and "Azure Form Pilates Studio" 18:55:11 PHT, at
  `/portfolio/joie`, `/portfolio/matcha-mama` and
  `/portfolio/azure-form-pilates-studio`. Since then the first
  screen's places 2 to 4 show these three (since 2026-12-25 pinned
  as highlights, see W5)
  and the home Build Journey shows Matcha Mama instead of samples.
  Their upload copies are in
  `Documents\Braunwork website uploads\2026-12-24 projects`. The
  owner supplied the business names, captions and locations. Never
  unpublish, edit or remove these projects, their public text or
  photos without the owner asking.
- **Staff pictures (owner, 2026-12-24):** the staff agree to appear;
  no names, positions or sentences about them on the website.
- **About and Contact pictures (2026-12-25, 03:48 PHT, at the owner's
  request):** the top picture of the About page is Joie's arched
  mirrors (C042, trimmed on a copy; part to keep in view: top) and the
  Contact background is the Modular Kitchen set's kitchen seen from
  the end of the island (B046), both published through Website
  Management; copies in `Documents\Braunwork website
  uploads\2026-12-25 about-contact`. **Never remove or replace them
  without the owner asking.** The admin sign-in page and the
  Dashboard's welcome card show these two places
  (`src/admin/PublishedPicture.jsx`), so they change with them. Details: `PROJECT_STATUS.md`, "One-line
  place names in the first screen's strip; About and Contact pictures
  replaced".
- **Needs a database change:** a video behind Process, the Home
  cards 2 to 4 chosen in Website Management (only from what the site
  has) and several team pictures on About are built since that evening
  (see "Website highlights, Process video, team pictures (W5)"; its
  script is on the shared database since 17:56 PHT); project films
  played on a click are built since 2026-12-25 (see "Project films
  (P5)"); a caption per project picture is not built.

## Website highlights, Process video, team pictures (W5) — built and tested on this PC (2026-12-24, evening); SQL applied on the shared database (2026-12-24, 17:56 PHT); committed on `arvin` (`eb919ad`), not pushed; the Process video PUBLISHED through the page at the owner's request (18:05 PHT); the team picture REPLACED and 7 further team pictures PUBLISHED at the owner's request (19:35 PHT)

Details: `PROJECT_STATUS.md`, "Highlights of the first screen, a video
behind Process, more team pictures (W5)"; decisions:
`PROJECT_DECISIONS.md`, same title.

- **What exists:** Home → "Highlights" in Website Management (replaces
  the three Home cards, which are retired: kept in storage, not shown);
  the hero shows the chosen highlights first, then the newest published
  projects, then the service tiles (`heroHighlights` in
  `src/site/siteLogic.js`); a Process background video (Process → the
  opening part, like the Home video; `src/pages/Process.jsx`); up to 7
  further team pictures on About (About → Team, "More pictures";
  `Team` in `src/pages/About.jsx`). Beside a highlight the large
  photo's caption is hidden. The Overview counts 27 photos to replace.
- **Rules** (`shared/websiteContentSpec.js`, all optional):
  `home.highlights` (0–3 `{ kind: 'project' | 'service', ref }`),
  `photos.process_video` (one video spot), `photos.about_team_more`
  (0–7 photo spots). No size limit change. A refused save names the
  later fields it changes (`laterFieldsRefusal`).
- **The shared database has W5 since 2026-12-24 (17:56 PHT)**, so
  highlights, a Process video and team pictures can be saved on the
  live system; the local baseline does not have it (a
  save there is refused with a plain message; everything else saves).
- **SQL (approved by the owner and applied on the shared database on
  2026-12-24, so both files are final now, like the W4 files: never
  edit or regenerate them, and never change `w5-inputs.json`; the
  rollback has never run there and needs its own approval; the header
  inside still reads "PROPOSED / NOT APPROVED": they were applied
  exactly as pinned, so that text stays):**
  `backend/sql/w5_website_highlights_video_team.sql` (SHA-256
  `1defec52abcf51bd415a1312ae470d012e7d4a35030a8986fa03bdb2f722871d`,
  final `COMMIT` on line 963) and its rollback (`ee9a8a71…6fe7`),
  generated by `node tools/website-sql/build-w5.mjs` from
  `tools/website-sql/w5-inputs.json`. Same three objects as W4 (the
  CHECK constraint, the validator, `website_save_draft`), no stored
  row, no grant; runs only on the exact W4 state. Runner P28/P29
  (`--from=P28`); `LOCAL_EXPECTED.afterW5` `51ed2302…a80931`.
  Rehearsals: `rehearse-w5.mjs` (103 checks) and `stack-check-w5.mjs`
  (65 checks) on a `bw-rehearsal-db` brought to the W4 state.
- **Shared stage, 2026-12-24, 17:54–17:57 PHT: PASS**
  (`--from=P28` in a console window the owner typed into; asked with
  the script explained, the owner answered "okay, continue" and pasted
  the connection string). P0: same database as after W4
  (`f66326cf…`), backup saved; P28 dry run 0 errors, `ROLLBACK`; P29
  `COMMIT` about 17:56:29 PHT, only the rule and the two functions
  changed, every row and right unchanged, 13 accepted and the 15
  expected refusals. Shared structure after W5: `6ca24ac9…3e1f90a15e`
  (the same two known lines differ from the rehearsed `51ed2302…`).
  Details: `PROJECT_STATUS.md`, "Shared stage for W5".
- **Process video published, 2026-12-24, 18:04–18:05 PHT: PASS** (the
  owner's "yes, upload the Process clip and publish it"; in a separate
  Edge window the owner signed in to). The 7.9 s kickoff cut (only the
  team in the black uniform, no readable name) cleaned to 1600 × 900,
  caption "Kickoff day"; published at 18:05:03 PHT ("Goes live:
  Process."); only `process_video` changed; served without a login.
  Its caption and Pause button were then moved below the fixed top bar
  (they hid under it when a visitor clicks "Process"); details:
  `PROJECT_STATUS.md`, "Process video published through the page".
  **Never remove or replace it without the owner asking.**
- **Team pictures published, 2026-12-24, 19:28–19:36 PHT: PASS** (the
  owner's "yes, publish your suggested team pictures and replace the
  current one"; in a separate Edge window the owner signed in to).
  About → Team: the earlier team picture (readable name stickers and a
  welcome board) replaced by the same group photo with the stickers
  and the board retouched away on a copy, plus 7 further pictures
  (four from the team-building day, three on site; the four group
  pictures retouched the same way); published at 19:35:58 PHT ("Goes
  live: About."); only `about[3]` and `about_team_more` changed; all
  8 served without a login, the earlier picture answers 404 (its file
  stays in the private bucket: replaced files are never deleted). The
  originals stay in `Downloads\Braunwork`; the cleaned copies are in
  `Documents\Braunwork website uploads\2026-12-24 team`, outside the
  repository. Order and descriptions were Claude Code's choices; no
  description names a person or a position. **Never remove, replace,
  reorder or re-describe them without the owner asking**, and never
  upload a picture of the team with a readable name on it.
- **Highlights chosen, 2026-12-25 (Home published 14:01:55 PHT, the
  owner's "pin the three as highlights, joie should still be the the
  first screen highlights"):** Matcha Mama, Azure Form Pilates Studio
  and Joie, in that order, so the first screen stays as it was when
  Valle Verde was published again; only `home.highlights` changed
  (compared without a login). Never change them without the owner
  asking.
- **Content rules:** choosing highlights, uploading another Process
  video and uploading team pictures change the live website: only when
  the owner asks; team pictures one by one with the owner's approval; no
  names or positions of staff.

## Projects (P1): internal project management — built; SQL applied on the shared database (2026-12-14, 21:09 PHT); switched on in the owner's `backend/.env` (21:16 PHT); real-use test on the live system passed (2026-12-14)

Details: `PROJECT_STATUS.md`, "Projects (internal project management)";
decisions: `PROJECT_DECISIONS.md`, "Projects: decisions of 2026-12-14".

- **What exists:** `/admin/projects` (overview with status counts,
  since 2026-12-27 as All projects · Active · Completed, see "All
  projects page and project order (P6)"; list
  with search, status and type filters, sorting and paging done by the
  server; create/edit form; details; status change; internal notes;
  private photos) for every active staff member. Administrators do
  everything; staff with project access create and edit; other active
  staff only look. Administrators switch project access in Staff
  Management. No project deletion (status Cancelled). **No customer
  link in P1 itself:** the link is a separate table from Customers
  (C1), which is applied on the shared database and switched on since
  2026-12-16. Its public side (Website tab,
  Portfolio) is the next section; it uses the same `public.projects`
  record; its script is on the shared database since 2026-12-15, and
  it is switched on in the owner's `backend/.env` since 2026-12-15
  (15:01 PHT); one real project is published since 15:46 PHT.
- **Safety switch:** `PROJECTS_ENABLED` (backend env) must be exactly
  `"true"`; anything else keeps Projects off (503 `PROJECTS_DISABLED`,
  no Projects table touched, the page says it is not switched on). Keep
  it off on any database without P1 (the local baseline). The shared
  database has P1 since 2026-12-14, and since 2026-12-14 (21:16 PHT) the
  owner's `backend/.env` has `PROJECTS_ENABLED=true` (set by Claude Code
  at the owner's request, in the no-display way; the `.env` rule from W1
  applies). For a backend run against the local database (no P1) set
  `PROJECTS_ENABLED=false` in the shell for that run, next to
  `WEBSITE_CMS_ENABLED=false`.
- **SQL:** `backend/sql/p1_projects.sql` (SHA-256
  `b570d16ca98d64697caf40b71c7e41a201f87d64c2985ce8c35e6ba40bf5ea4a`,
  final `COMMIT` on line 395) and `p1_projects_rollback.sql`
  (`108bb4d2…7dbe8e3`). **Approved by the owner and applied on the
  shared database on 2026-12-14, so both files are final now, like the
  W1 and W2 files:** never edit them; a later change needs a new,
  separately reviewed and approved migration. Never run either file on
  the shared DB again without the owner's approval; the rollback has
  never run there. The header inside the files still reads "PROPOSED":
  they were applied exactly as pinned, so that text stays. It only adds: tables `public.projects`,
  `public.project_photos`, `public.project_editors` (RLS enabled and
  forced; nine policies, all for `authenticated`; narrow column grants;
  nothing for `anon`, `service_role` or `braunwork_function_owner`) and
  four SECURITY INVOKER trigger functions `braunwork_private.projects_*`.
  `staff_profiles` gets **no** new column on purpose: W1's guard G5a
  must list every column of that table and the W1 rollback checks its
  exact column list, so project access lives in `project_editors`.
- **Backend rule:** every Projects database call uses the signed-in
  person's own token (`createAuthenticatedSupabaseClient`), never the
  service-role client; the database repeats every permission. Only the
  photo files go through the service-role Storage client (private
  bucket `project-photos`, created private on the first upload). Do not
  move Projects calls to the service role; it has no rights there.
- **Rehearsals (throwaway containers, fake data; need Docker Desktop):**
  `bash tools/website-sql/setup-rehearsal.sh`, then
  `node tools/website-sql/rehearse-w2.mjs` (applies W2), then
  `node tools/projects-sql/rehearse-p1.mjs` (59 checks; installs the
  hosted form of `auth.uid()` from `auth-uid.sql`, which the bare image
  lacks; leaves P1 applied), `node tools/projects-sql/stack-check-p1.mjs`
  (51 checks, real routes and store through PostgREST; stand-ins for
  Supabase Auth and Storage), and the runner with
  `--rehearsal --auto-go --from=P10 [--backup]` (or `--from=P8` on a
  container that stops at W1). Remove the container and network after.
- **Shared stage, 2026-12-14, 21:05–21:11 PHT: PASS**
  (`node tools/shared-db/apply.mjs --from=P10` in a console window the
  owner typed into; details in `PROJECT_STATUS.md`, "Shared stage for
  Projects"). P0: same database as after W2 (exports identical to
  `67b4f9e4…13f3d4`), backup copy saved. P10: readiness as expected
  (nothing of Projects there, `auth.uid()` reads the request claims,
  staff can read their own profile); dry run 0 errors, `ROLLBACK`,
  nothing changed. P11: `COMMIT`; 3 tables with RLS forced, 9 policies,
  grants as designed; the existing checks (inquiries, staff, BW001,
  website) and the Projects checks with the real administrator and
  staff member passed and were rolled back; tables empty afterwards;
  the structure export only gained lines (543), every existing row
  count unchanged. Shared structure export after Projects:
  `ec7b0688…8f46e422` (differs from the local `5f2ca1b1…803bd7` in the
  same two known lines). A second run is refused by the readiness check
  and needs the owner's new approval anyway.
- **Real-use test on the live system, 2026-12-14 (21:27 and 22:56
  PHT): PASS**, 31 checks (details: `PROJECT_STATUS.md`, "Switched on
  and real-use test"). Done by Claude Code in a separate Edge window the
  owner signed in to: create, validation, details, edit, status, two
  pictures in real Supabase Storage, 401 without a login and 404 on the
  public photo route, search, filters, sorting, persistence, photo
  removal. It left one project on the live system: "Test project
  (rename me)", Cancelled, no photos (the owner can rename and reuse
  it; never remove it by SQL without the owner asking). On 2026-12-15
  it was found with status Planning (see the next section). Lesson for such
  tests: keep the test window on screen, because a picture is fetched
  only when its tile is visible, and a covered window shows "Loading…"
  for ever.
- **Not verified:** the project access switch for the real staff member
  through the page (not clicked on purpose); a non-admin staff member
  signed in on the live system. (The bucket `project-photos` was seen
  as private by the owner on 2026-12-15; see the next section.)

## Project Website tab and Portfolio (P2): the public side of a project — built; SQL applied on the shared database (2026-12-15, 10:48 PHT); controlled real-use test on the live system passed with limitations (2026-12-15, 13:00–13:58 PHT); SWITCHED ON in the owner's `backend/.env` (2026-12-15, 15:01 PHT); first real project ("Valle Verde Residence") PUBLISHED at the owner's request (2026-12-15, 15:46 PHT; its photos replaced by the originals on 2026-12-25, 14:02 PHT); two more residences PUBLISHED at the owner's request (2026-12-25, 14:12 PHT); 48 more matched projects PUBLISHED at the owner's request (2026-12-25, 14:57–15:04 PHT); production deployment is the owner's separate decision

Details: `PROJECT_STATUS.md`, "Project Website tab and public
Portfolio"; decisions: `PROJECT_DECISIONS.md`, "Project Website tab and
Portfolio: decisions of 2026-12-15".

- **What exists:** a **Website** tab on each project (public title,
  category, general location, year, description, chosen photos and
  cover; Save draft, Preview, Discard; for administrators Publish,
  Publish changes, Unpublish), the public Projects section fed by
  published projects, and project pages at `/portfolio/<slug>`.
  Private by default: nothing is public until an administrator
  publishes; a saved draft and an edit of the internal project never
  change the public version; unpublishing removes only the published
  copy.
- **One project record.** No second project list. The public side is
  two small tables on the project's ID: `public.project_website` (the
  draft) and `public.project_published` (the published copy, exists
  only while published). Seven public fields, and since P3 the optional
  Build Journey (see "Build Journey (P3)") and since P5 the optional
  film (see "Project films (P5)"), nothing else: the
  internal description, location, dates and notes are never copied.
- **Who may do what:** active staff look; administrators and project
  editors save drafts; **only administrators publish and unpublish**.
  The database repeats it and only lets the saved draft be published
  (title, cover and own photos required).
- **Photos:** the files stay in the PRIVATE bucket `project-photos`;
  never make that bucket public. `GET /api/website/project-photos/:id`
  serves a photo only while a published copy names it. A photo that is
  on the website cannot be removed from the project (database trigger,
  `BWPUB` → 409 `PHOTO_ON_WEBSITE`); take it off the website first.
- **Backend rule:** the Website-tab calls use the signed-in person's own
  token, like every Projects call. The public routes read ONLY
  `project_published` (columns `slug`, `content`, `published_at`) with
  the service-role client; that is the only right the service role has
  on any project table. Do not read `projects`, `project_photos` or
  `project_website` for the public site.
- **Safety switch:** `PORTFOLIO_ENABLED` (backend env) must be exactly
  `"true"` and Projects must be on; anything else keeps it off (the
  public list answers `data: null` and the site shows "Portfolio coming
  soon"; a project address and its photos answer 404; the Website-tab
  routes answer 503 `PORTFOLIO_DISABLED`; the tab is hidden). On
  2026-12-15 the owner first authorized one controlled test (on from
  13:33 to 13:54 PHT, the file put back byte for byte) and then
  approved the setting for normal use: **since 2026-12-15 (15:01:42
  PHT) the owner's `backend/.env` has `PORTFOLIO_ENABLED=true`** (set
  by Claude Code with the no-display program: one line added, the
  other 15 settings unchanged; the backend's watch mode restarted its
  worker). Checked right after (details: `PROJECT_STATUS.md`,
  "Switched on"): the public list answers `data: []`, the site still
  shows "Portfolio coming soon", every project and photo address 404,
  the Website tab appears, Projects and the other admin pages work,
  the empty test draft and the test project untouched. **Nothing was
  published then; since 15:46 PHT one project is (see "First real
  Portfolio project" below). Publishing any further project and
  production deployment are the owner's separate decisions: publish
  nothing more until the owner asks.** For a backend run against the local database (no P2) set
  `PORTFOLIO_ENABLED=false` in the shell for that run, next to
  `PROJECTS_ENABLED=false` and `WEBSITE_CMS_ENABLED=false`. The `.env`
  rule from W1 applies.
- **SQL:** `backend/sql/p2_project_website.sql` (SHA-256
  `c2cb2645eda938170462fb0ee1b22155f8ec20e84a8d84a1a0acc63a23f4cfa1`,
  final `COMMIT` on line 418) and `p2_project_website_rollback.sql`
  (`c8507424…26f12e`). **Approved by the owner and applied on the
  shared database on 2026-12-15, so both files are final now, like the
  W1, W2 and P1 files:** never edit them; a later change needs a new,
  separately reviewed and approved migration. Never run either file on
  the shared DB again without the owner's approval; the rollback has
  never run there. The header inside the files still reads "PROPOSED":
  they were applied exactly as pinned, so that text stays. It only adds: the two tables (RLS enabled and
  forced; eight policies, seven for `authenticated` and one read policy
  for `service_role`; narrow column grants; nothing for `anon` or
  `braunwork_function_owner`), three SECURITY INVOKER trigger functions
  `braunwork_private.project_website_*`, and one trigger on the
  existing `public.project_photos` (the photo guard). The rollback
  refuses while any draft or published project exists and must run
  before a P1 rollback.
- **Shared stage, 2026-12-15: PASS** (`node tools/shared-db/apply.mjs
  --from=P12` in a console window the owner typed into; details in
  `PROJECT_STATUS.md`, "Shared stage for the project website side").
  Two runs, each approved by the owner on its own. **10:36–10:38 PHT,
  P12 only:** P0 found the database as after the Projects stage
  (`ec7b0688…8f46e422`; one project row, the test project), backup
  saved, readiness as expected, dry run 0 errors and `ROLLBACK`,
  exports byte-identical; ended with a `STOP` file before P13.
  **10:46–10:49 PHT, P0 + P12 + P13:** the same again with a fresh
  backup, then `COMMIT` (4.5 s); 2 tables with RLS forced, 8 policies,
  grants as designed (service role: three columns of the published
  copies, nothing else), 3 trigger functions, the photo guard on
  `project_photos`; the existing checks (inquiries, staff, BW001,
  website) and the new checks with the real administrator and staff
  member passed and were rolled back; both new tables empty
  afterwards; every existing row count unchanged; the structure export
  only gained lines (412), the roles export is unchanged. Shared
  structure export after P2: `ea73a756…1fed07f2` (differs from the
  local `e5bd1f88…413013` in the same two known lines). A second run
  is refused by the readiness check and needs the owner's new approval
  anyway.
- **Rehearsals (throwaway containers, fake data; need Docker Desktop):**
  the chain of "Projects (P1)" up to `rehearse-p1.mjs`, then
  `node tools/projects-sql/rehearse-p2.mjs` (70 checks; leaves P2
  applied, tables empty), `node tools/projects-sql/stack-check-p2.mjs`
  (47 checks, real routes and stores through PostgREST; stand-ins for
  Supabase Auth and Storage), and the runner with
  `--rehearsal --auto-go --from=P12 [--backup]` on a container that
  stops at Projects (run the P2 rollback in the throwaway container
  first if `rehearse-p2` left it applied). Remove the container and
  network after.
- **Tests (2026-12-15):** backend 375/375; frontend, shared and tools
  227/227; browser checks incl. Portfolio 76/76; rehearsal 70/70; stack
  check 47/47; runner rehearsal every phase as expected (structure
  after: `e5bd1f88…413013`).
- **Real-use test on the live system, 2026-12-15 (13:00–13:58 PHT):
  PASS with limitations** (details: `PROJECT_STATUS.md`, "Real-use
  verification of the project website side"). Done by Claude Code in a
  separate Edge window the owner signed in to, on the test project
  only: three labelled test pictures in real Storage, draft, preview
  (desktop and phone width), publish (13:42:52), the public section and
  project page, "Publish changes", the photo guard (409
  `PHOTO_ON_WEBSITE`), unpublish (13:46:57), the 5-minute browser copy
  (gone after 313 s), other admin pages and public routes with the
  feature on and off. Nothing internal appeared in any public answer.
  36 anonymous requests straight to Supabase Storage returned no file.
  No defect found, no code changed. Afterwards: switch off, public list
  `data: null`, old address and pictures 404, the test project equal to
  its record from before (only "last updated" moved).
- **Left on the live system by that test (owner agreed beforehand):**
  one emptied website draft row for "Test project (rename me)". Nobody
  can delete a draft through the application; an empty draft cannot be
  published. Never remove it by SQL yourself; the owner may delete that
  one row in the Supabase SQL editor. The test project was found with
  status **Planning** (not Cancelled as recorded on 2026-12-14) and
  left so: the 2026-12-14 test ended at 22:56 PHT with Cancelled
  checked and its window closed; the change came at 23:04:02 PHT from
  a signed-in administrator, not from the test (no audit log to say
  more).
- **Photo removal answers 200 even if the file could not be deleted**
  (it logs `PHOTO_STORAGE`), so "removed" from the application is not
  proof for the file. For the three test files of 2026-12-15 the owner
  looked into the bucket (14:25 PHT, screenshot): `project-photos` was
  empty then, as it must be while no project has a photo (since 15:38
  PHT it holds the nine photos of the first real project).
- **First real Portfolio project (2026-12-15; draft 15:36–15:40 PHT,
  PUBLISHED 15:46 PHT at the owner's request):** the owner gave the company profile (2026; a PDF, not
  in the repository, never commit it or its cut-outs) as the source
  "for now" and approved candidate, photos and text first. One real
  project record now exists (the residence in Valle Verde, Pasig City;
  Completed, no dates) with nine photos cut from the profile pages;
  its Website draft is saved as "Valle Verde Residence" with seven
  photos; preview looked at on desktop and phone width. The client's
  family name is in the internal record only: keep it out of public
  text and out of this public repository. The owner then asked
  "publish Valle Verde Residence": published with the page's Publish
  button; public address `/portfolio/valle-verde-residence`; the
  public answers and the public pages (desktop and phone width) were
  checked and hold nothing internal; the two held-back photos answer
  404. "Public" means this PC's development site today (nothing is
  deployed). Still open, known to the owner: the client's agreement
  to show the photos, the year, the scope. Never
  unpublish it or change its public text or photos without the owner
  asking. Details: `PROJECT_STATUS.md`, "First real Portfolio draft
  prepared" and "First real project published".
  **Photos replaced by the originals (2026-12-25, published 14:02:31
  PHT, the owner's "yes, swap the Valle Verde photos for the
  originals"):** the company's own files of the same pictures (1280 px,
  the full frame) were found in its photo folders and uploaded to the
  project in the same order; the seven website photos and the cover
  are now those originals (text unchanged); the cut-outs stay in the
  project's internal photos and answer 404 publicly. Upload copies:
  `Documents\Braunwork website uploads\2026-12-25 valle-verde`.
  Publishing made it the newest project, so it led the Projects
  list ("Featured project") until the two residences below were
  published after it; the first screen kept Matcha Mama, Azure
  Form and Joie because they were pinned as highlights first (see
  "Website highlights, Process video, team pictures (W5)").
- **Two more residences (2026-12-25, PUBLISHED 14:12 PHT at the
  owner's request,** naming the two residences by their clients'
  family names): found by matching the company profile with the
  company's photo folders (2024 folders 12 and 14); the places and
  the design studios credited come from the profile. Two new project
  records (Modular Cabinetry, Completed, no dates; their internal
  names carry the clients' family names: keep those out of public
  text and out of this public repository), created through the page
  with the company's files unchanged (upload copies in
  `Documents\Braunwork website uploads\2026-12-25 projects`), each
  with a Website draft: "Shangri-La Place Residence" (Mandaluyong
  City, 9 photos, with Hurray Design) published 14:12:27 and "North
  Susana Residence" (North Susana, Quezon City, 5 photos, with Studio
  Mara) published 14:12:37 PHT, at
  `/portfolio/shangri-la-place-residence` and
  `/portfolio/north-susana-residence`. Titles, photo choice and
  order, covers and descriptions were Claude Code's choices. The
  public list then started with North Susana ("Featured project"), then
  Shangri-La Place, Valle Verde, Matcha Mama, Azure Form, Joie (since
  15:04 PHT the 48 projects below come first); the
  first screen is unchanged (pinned highlights). B046 (the Contact
  background) is also North Susana's fifth photo; B055 and B061 are
  also service pictures. Open: the clients' agreement, the year.
  Never unpublish, edit or remove them without the owner asking.
  Details: `PROJECT_STATUS.md`, "Two residences published".
- **48 more matched projects (2026-12-25, PUBLISHED 14:57–15:04 PHT
  at the owner's request,** "publish the other matched projects from
  the review page", then "add the 4 held projects too"): every other
  project of the matching review (homes, shops, offices, two exhibit
  units, a booth) that has photos, created through the page from the
  company's files (167 photos; upload copies in
  `Documents\Braunwork website uploads\2026-12-25 projects`; very
  large files made smaller, five copies trimmed: a person at an edge,
  a printed label strip). Public titles by place, property or business,
  never a client's family name (homes of publicly known clients get
  the city only); no year on any of them. Photos showing personal
  belongings, people, near-duplicates and every photo marked "please
  confirm" on the review page left out. Titles, photo choice and order,
  covers, descriptions and the publishing order were Claude Code's
  choices. The public list has 54 projects: the 48 first ("Three
  Salcedo Place Residence" is the "Featured project"), then the six
  earlier ones; the first screen is unchanged (pinned highlights).
  Fourteen of the 48 have one photo, and 43 of the photos are about
  1000 px. Open: the clients' agreement, the years. Never unpublish,
  edit or remove them without the owner asking. Details:
  `PROJECT_STATUS.md`, "48 more matched projects published".
- **The live staff sign-in check is deferred by the owner (2026-12-15),
  not failed** (`PROJECT_STATUS.md`, "Pre-activation review"): prepared,
  not run; the staff member signs in themselves; only looks and
  requests that must be refused; nobody's rights change. Do it once
  invitations work (risk 4a) and a test staff account exists.
- **Not verified:** any staff sign-in on the live system (no staff
  member has project access; nobody's rights were changed for the
  test; no non-staff account exists); Storage reached directly
  with a staff member's own token; publishing again after an
  unpublish; a production build.
- **Storage buckets seen by the owner in the dashboard (2026-12-15,
  14:04 PHT, screenshot):** `project-photos`, `website-photos` and
  `inquiry-attachments`; none marked "Public", 0 policies each; the two
  photo buckets 6 MB and `image/webp` only, as the backend creates
  them. Keep it so: never make a bucket public and never add a Storage
  policy without a reviewed reason.
- **Lessons for such tests:** after the switch changes, the Website tab
  appears or disappears only when the Projects page is opened again
  (it asks for the switch once per visit); a full reload signs the
  test window out, so leave the page and come back instead; a search
  for "nothing internal" on a public page must not include words the
  site itself uses ("Planning something similar?").
- **Content rule:** publishing a project changes the live public
  website. Never publish, unpublish or edit a real project's website
  details without the owner asking for that change; test content that
  is published for a check is unpublished again afterwards.
- **Layout lesson:** the admin class prefix for this tab is `adm-ps`.
  `adm-pw` belongs to the login password field
  (`.adm-pw button { position: absolute }`); a browser check that clicks
  by script does not notice displaced buttons, so the driver has a
  position check and screenshots are looked at.

## Build Journey (P3): home page section and a journey per project — built and tested on this PC (2026-12-23); SQL applied on the shared database (2026-12-23, 21:32 PHT); committed and pushed (`d057e9a`); the first journey published with Matcha Mama on 2026-12-24; REWORKED the same evening: read "Build Journey rework (P4)" below first

Details: `PROJECT_STATUS.md`, "Build Journey"; decisions:
`PROJECT_DECISIONS.md`, "Build Journey: decisions of 2026-12-23".

- **What exists:** the home page section `#journey` between Projects
  and Process (`src/pages/Journey.jsx`; "Build Journey" in the top
  bar): the picture of the chosen stage beside the stages Bare shell,
  Build-out, Turnover (named Plan and On site until 2026-12-24;
  `src/site/BuildJourney.jsx`; words and logic in
  `src/site/journey.js`). While no published project has a journey it
  shows three labelled sample photos and says "here with sample
  images" (no before/after there); once one has, it shows the newest
  such project with "View project". On a project's Website tab a
  "Build Journey" card has five places (Plan, On site, Turnover,
  Before, After), each "Not shown" or one of the ticked photos
  (`src/admin/ProjectWebsite.jsx`, `journeyPlaces` in
  `projectWebsite.js`). The project page shows it as
  `#project-journey` (`src/components/PortfolioProjectView.jsx`); a
  Before and After photo share one frame with a line to drag (a range
  input, so it works by keyboard).
- **Rules** (`shared/projectWebsiteSpec.js`): an optional eighth
  public field `journey` with exactly the keys `plan`, `site`,
  `turnover`, `before`, `after`; each `null` or one of `photo_ids`;
  the three stages different photos; Before and After both or neither,
  and different. A journey with nothing chosen is not stored (the field
  is absent). It is SHOWN with two stages or the pair
  (`projectJourneyShown`); while shown, the Plan, On site and Before
  photos leave the gallery (`projectGalleryPhotoIds`; the public
  list's `photo_count` is the gallery's). The public routes answer
  `journey: null` for a project without one.
- **No switch.** On a database without the script a draft with a
  journey is refused by the database (23514) and the backend answers
  400 `JOURNEY_NOT_READY` with a plain hint; everything else works as
  before. **The shared database has the script since 2026-12-23
  (21:32 PHT)**, so a journey can be saved on the live system; the
  local baseline does not have it.
- **SQL (applied on the shared database on 2026-12-23, so both files
  are final now, like the P2 files: never edit them; the rollback has
  never run there and needs its own approval; the header inside still
  reads "PROPOSED": they were applied exactly as pinned, so that text
  stays):**
  `backend/sql/p3_project_journey.sql` (SHA-256
  `965297b4f064903ececfcdbba513ec1b786754594dcf81877c9da030b1a49fe9`,
  final `COMMIT` on line 340) and `p3_project_journey_rollback.sql`
  (`167e2865…a169d93ce`). It replaces the text of ONE function,
  `braunwork_private.project_website_stamp()` (the draft check of P2,
  with the journey allowed and checked), and nothing else: no table,
  row, policy, grant or role. It runs only on the exact P2 text
  (md5 `b6c235ca…`; the P3 text is `ef39b60f…`), tests the new
  function on a temporary table inside its own transaction, and
  compares everything around the function before and after. The
  rollback puts the P2 text back and refuses while any draft or
  published project has a journey. A later change of the rules needs a new,
  separately reviewed and approved migration.
- **Runner:** P22 (readiness, the existing checks, dry run) and P23
  (`COMMIT`, a look from outside, the existing checks and the journey
  checks, rolled back): `tools/shared-db/sql/journey_snapshot.sql`,
  `verify_journey.sql`; structure after it in the rehearsals
  `2afe72a4…07773003` (`LOCAL_EXPECTED.afterJourney`; 2 export lines
  replaced by 27). No check inside the transaction and no recovery
  report for this stage (the script checks itself; the runner stops and
  reports).
- **Shared stage, 2026-12-23, 21:30–21:33 PHT: PASS**
  (`node tools/shared-db/apply.mjs --from=P22` in a console window the
  owner typed into; details in `PROJECT_STATUS.md`, "Shared stage for
  the Build Journey"). Asked for approval with the complete script
  shown, the owner answered "do what u think is best"; Claude Code
  decided to run it, and the owner pasted the connection string
  themselves. P0: same database as after the M2 stage
  (`b0a40f3a…ccb00b75fcb`), backup saved (31 tables). P22: readiness
  and the existing checks as expected; dry run 0 errors, `ROLLBACK`,
  everything unchanged. P23: `COMMIT` at 21:32:57 PHT (1.3 s); only
  the text of the one function differs (md5 `ef39b60f…`); every other
  function, table, role and membership and all 31 tables' rows
  unchanged; the existing checks and the journey checks (exactly the 12
  expected refusals) passed and were rolled back; 2 export lines
  replaced by 27; roles export unchanged. Shared structure after P3:
  `7e7eb0d5…e7f6b125dd` (differs from the rehearsed `2afe72a4…` in the
  same two known lines). A second run is refused by the readiness
  check and needs the owner's new approval anyway.
- **Not verified:** a real phone, Safari, Firefox. (Saving,
  previewing and publishing a journey through the real signed-in page
  were done on 2026-12-24; see "Build Journey rework (P4)".)
- **Rehearsals (throwaway containers, fake data; need Docker
  Desktop):** bring `bw-rehearsal-db` to today's state
  (`setup-rehearsal.sh`, `tools/projects-sql/auth-uid.sql` as
  `supabase_admin`, the runner with `--rehearsal --auto-go --from=P8`),
  then `node tools/projects-sql/rehearse-p3.mjs` (42 checks; leaves P3
  rolled back and one fake published project),
  `node tools/projects-sql/stack-check-p3.mjs` (22 checks: the real
  backend routes through PostgREST without and with the script; needs
  P3 not applied; empties the project tables) and the runner with
  `--rehearsal --auto-go --from=P22 [--backup]`. Remove the container
  and network after.
- **Content:** the stage sentences and the heading are fixed text in
  `src/site/journey.js` and `Journey.jsx`. The three home page photos
  are labelled samples, shown while no published project has a
  journey; since 2026-12-24 Matcha Mama's journey is shown instead
  (Valle Verde's photos are finished-work photos).
  Choosing and publishing a journey for a real project changes the
  live website: only when the owner asks.

## Build Journey rework (P4): four entries as in round 26, a switch, a description per entry, uploads on the card — built and tested on this PC (2026-12-23, late evening); SQL applied on the shared database (2026-12-23, 23:01 PHT); committed on `arvin` (`35539a5`) and pushed on 2026-12-24; the first Build Journey PUBLISHED with Matcha Mama (2026-12-24, 18:54 PHT); stages renamed "Bare shell" and "Build-out" and Matcha Mama's journey RENEWED with building-only pictures and a before/after at the owner's request (2026-12-24, 20:43 PHT; changed again to a retouched bare corner and a same-corner Before / After at 21:21 PHT; its After set to the Turnover photo at 21:57 PHT)

Details: `PROJECT_STATUS.md`, "Build Journey reworked"; decisions:
`PROJECT_DECISIONS.md`, "Build Journey rework: decisions of
2026-12-23". Where this section and "Build Journey (P3)" differ, this
one counts.

- **Why:** the owner's look at the first build ("it should be like
  this bro. look at round 26"; a toggle; uploads; a description per
  photo), then "yes, build it this way". Asked for the second
  script, one run of it and a commit without a push, the owner
  answered "yes go" (2026-12-23, about 22:45 PHT). A push was not
  asked.
- **What exists:** the public list has four entries (Bare shell,
  Build-out, Turnover, "Before / After"; the first two were "Plan" and
  "On site" until 2026-12-24, renamed at the owner's request in
  `journeyStageText` and `journeyRows`; the stored keys stay `plan`
  and `site`, so no database change), also for the home page's samples (two
  labelled sample photos, with their own sentence
  `journeyCompareText.sampleText`: never call samples "the same
  spot"). Each entry shows the project's own description or the
  standard sentence (`journeyText` in `src/site/journey.js`). The
  card on a project's Website tab (`src/admin/ProjectWebsite.jsx`;
  logic in `src/admin/projectWebsite.js`: `journeyRows`,
  `placeJourneyPhoto`, `setJourneyNote`, `setJourneyShown`,
  `clearJourney`, `journeyStatus`, `journeyUseOf`,
  `websiteFormPruned`) has the switch
  `#project-website-journey-shown`, per place an upload (its own
  file input `#project-website-journey-file-<place>`; the photo goes
  to the project's photos at once, like an upload on the Project tab)
  or a choice from the project's photos, a description box per entry
  and "Clear the Build Journey". Website Management has a "Build
  Journey" card and tab (`WebsiteJourneyInfo` in
  `WebsiteManagement.jsx`, `websiteProjectFedTabs` in
  `websiteSections.js`): information and a link only; the journey is
  edited on the project (one project record).
- **Rules now** (`shared/projectWebsiteSpec.js`; they replace the
  "Rules" of the P3 section): `journey` has exactly seven keys: the
  five places, `shown` (true or false; true only while plan, site and
  turnover each have a photo) and `notes` (exactly `plan`, `site`,
  `turnover`, `compare`; one line each, trimmed, at most 200
  characters). A journey with no place and no description is not
  stored. It is SHOWN only while `shown` is true
  (`projectJourneyShown`). The gallery is `photo_ids` without the
  Bare shell (`plan`), Build-out (`site`) and Before photos, whether the switch is on or off
  (`projectGalleryPhotoIds`). While it is off, `publicProject` hands
  visitors `journey: null` and the gallery photos only, so the
  journey's own photos answer 404. The earlier five-key form is refused
  by `validateProjectWebsite` (read as "off, no descriptions" by
  `projectJourneyOf`).
- **No switch.** On a database without P4 (the local baseline has
  neither P3 nor P4) a draft WITH a Build Journey is refused (23514)
  and the backend answers 400 `JOURNEY_NOT_READY` with a plain hint
  ("Clear the Build Journey" lets the rest be saved); everything else
  works. **The shared database has P4 since 2026-12-23 (23:01 PHT)**,
  so a Build Journey can be saved on the live system.
- **SQL (approved by the owner and applied on the shared database on
  2026-12-23, so both files are final now, like the P3 files: never
  edit them; the rollback has never run there and needs its own
  approval; the header inside still reads "PROPOSED / NOT APPROVED":
  they were applied exactly as pinned, so that text stays):**
  `backend/sql/p4_project_journey_notes.sql` (SHA-256
  `12ef5e460ec7d2dc74e1c2528b05c487d949374634a6b48a2bb899ee3c8c7c69`,
  final `COMMIT` on line 416) and
  `p4_project_journey_notes_rollback.sql` (`758e4c3a…894e4fc0f2`).
  It replaces the text of the same ONE function,
  `braunwork_private.project_website_stamp()` (P3 text md5
  `ef39b60f…`, P4 text `33a56a90…`), and nothing else. It runs only
  on the exact P3 text and **only while no stored draft or published
  copy has a journey** (the five-key form would become invalid and the
  script never rewrites a row); it holds the two project website
  tables against writes while it runs (5 s lock timeout), tests the new
  function on a temporary table inside its own transaction and
  compares everything around the function before and after. The
  rollback puts the P3 text back, refuses while any journey is stored
  and must run before a P3 rollback. A later change of the rules
  needs a new, separately reviewed and approved migration (with its
  own pins in `tools/shared-db/apply.mjs`, from a new rehearsal).
- **Runner:** P24 (readiness, the existing checks, dry run) and P25
  (`COMMIT`, a look from outside, the existing checks and the journey
  checks, rolled back): `tools/shared-db/sql/journey_notes_snapshot.sql`,
  `verify_journey_notes.sql`; structure after it in the rehearsals
  `c0d80cfd…6f7cb8f56b` (`LOCAL_EXPECTED.afterJourneyNotes`; 11
  export lines replaced by 32). No check inside the transaction and no
  recovery report for this stage, as in P3.
- **Shared stage, 2026-12-23, 22:55–23:02 PHT: PASS**
  (`node tools/shared-db/apply.mjs --from=P24` in a console window the
  owner typed into; details in `PROJECT_STATUS.md`, "Shared stage for
  the Build Journey switch and descriptions"). Asked with the script
  explained, the owner answered "yes go" and pasted the connection
  string themselves. P0: same database as after the P3 stage
  (`7e7eb0d5…e7f6b125dd`), backup saved (31 tables). P24: readiness
  and the existing checks as expected; dry run 0 errors, `ROLLBACK`,
  everything unchanged. P25: `COMMIT` at 23:01:06 PHT (1.7 s); only
  the text of the one function differs (md5 `33a56a90…`); every other
  function, table, role and membership and all 31 tables' rows
  unchanged; the existing checks and the journey checks (exactly the
  18 expected refusals) passed and were rolled back; 11 export lines
  replaced by 32; roles export unchanged. Shared structure after P4:
  `013e0dbe…3702ea5567` (differs from the rehearsed `c0d80cfd…` in
  the same two known lines, compared line by line). A second run is
  refused by the readiness check and needs the owner's new approval
  anyway.
- **Used on the live system (2026-12-24):** a Build Journey saved
  and previewed through the real signed-in page with Matcha Mama's
  draft (15:23–15:24 PHT) and published with it (18:54:56 PHT); the
  project page and the home section show it. **Renewed at the
  owner's request (20:41–20:43 PHT;** "it should be like the bare
  bones construction picture not the people, it should be the
  building and add a before and after"): Bare shell = a bare ceiling
  (uploaded on the card), Build-out = the fit-out with nobody in view,
  Turnover = the shop front (also the cover), Before / After = two
  frames of the same back wall from the company's own Matcha Mama
  film (0:08 and 0:46, 1080 px wide), uploaded on the card; four new
  descriptions; "Publish changes" at 20:43 PHT. The two earlier stage
  pictures (people at work) left the website by themselves and
  answer 404; they stay in the project's photos. Upload copies:
  `Documents\Braunwork website uploads\2026-12-24 projects\matcha\journey`.
  Details: `PROJECT_STATUS.md`, "Matcha Mama's Build Journey renewed".
  **Changed again at the owner's request (21:10–21:21 PHT;** "S05 …
  lines up with S01 … just remove the worker on it"): Bare shell AND
  Before = the progress photo of the bare corner with one worker
  retouched out on a copy (the wall behind him filled in by an
  inpainting tool run on this PC; the scaffold rail is the original),
  aligned to the fit-out photo of the same corner; Build-out = that
  fit-out photo; After = a crop of it matching the Before; Turnover
  unchanged. The ceiling picture and both film frames left the
  website (404). The copy with the worker is marked "not for the
  website" in the upload folder; never upload it. Details:
  `PROJECT_STATUS.md`, "Matcha Mama's Build Journey: the bare corner".
  **After changed at the owner's request (21:57 PHT;** "the after
  image for the matcha mama should be the turnover"): After = the
  shop front (the Turnover photo); Before stays the retouched bare
  corner; Before / After text "From bare boards and scaffolding to
  the finished shop."; the S01 crop left the website (404). Details:
  `PROJECT_STATUS.md`, "Matcha Mama's Build Journey: After is now the
  Turnover photo".
- **Not verified:** a real phone, Safari, Firefox.
- **Rehearsals (throwaway containers, fake data; need Docker
  Desktop):** bring `bw-rehearsal-db` to the P3 state (the chain of
  "Build Journey (P3)", the runner through P23), then
  `node tools/projects-sql/rehearse-p4.mjs` (49 checks),
  `node tools/projects-sql/stack-check-p4.mjs` (30 checks) and the
  runner with `--rehearsal --auto-go --from=P24 [--backup]`.
  `shared/projectJourneySql.test.js` compares the SQL files with the
  rules file. Remove the container and network after.
- **Tests (2026-12-23):** frontend, shared and tools 380/380; backend
  488/488; browser checks 575/575 (Portfolio 123, Website 203);
  rehearsal 49/49; stack check 30/30; runner rehearsal every phase as
  expected.
- **Browser-check lesson:** a full page load of an admin address signs
  the test window out; go there through the sidebar link.
- **Content:** the home page's Build Journey pictures are labelled
  samples while no published project has a journey; since 2026-12-24
  Matcha Mama's is shown. Choosing and publishing one for a real
  project changes the live website: only when the owner asks.

## Project films (P5): "Watch the film" on a project's page — built and tested on this PC (2026-12-24, night); SQL applied on the shared database (2026-12-25, about 01:23 PHT); the films of Joie, Azure Form Pilates Studio and Matcha Mama PUBLISHED at the owner's request (2026-12-25, 02:39–02:40 PHT); committed on `arvin` (`6b6b2b2`) and pushed (02:46 PHT); the pale Close bar in the admin Preview fixed (about 03:00 PHT)

Details: `PROJECT_STATUS.md`, "Project films (P5)"; decisions:
`PROJECT_DECISIONS.md`, "Project films (P5): decisions of
2026-12-24/25".

- **Why:** the owner asked where the company's project videos should
  go, then "yes, build the Watch the film for the projects", and
  "just do the video for the 3 products" (the three published
  commercial projects; the Mall of Asia condo is left out for now).
- **What exists:** a "Film" card on a project's Website tab
  (`src/admin/ProjectWebsite.jsx`: "Upload film", "Upload another
  film", "Remove from the website"; the card's picture and the preview
  through `src/admin/useProjectFilmUrls.js`). The public project page
  showed the film as the first tile after the cover ("Watch the film"
  and its length) until 2026-12-29; **since then the film is inside
  the cover itself** (see "Sharper pictures, film openings and the
  film in the cover"). Full screen it is
  `src/site/FilmViewer.jsx`: no sound, it plays
  only once opened and stops when closed, and an upright film stays
  upright and whole (`object-fit: contain`). The public project LIST
  never carries the film (only the project page does).
- **Rules** (`shared/projectWebsiteSpec.js`): an optional ninth public
  field `video`, exactly `{ id, seconds }` (a lowercase uuid; whole
  seconds 1 to 600); absent when there is no film. A film is public
  only once an administrator publishes a draft that has it (the
  publish rules are unchanged).
- **Backend:** `backend/services/projectFilms.js` cleans an upload
  with `ffmpeg` through `websiteVideos` (no sound, H.264, at most
  1600 px wide and tall, a still picture) and keeps it in the private
  bucket `project-videos` (MP4 and JPEG only, 40 MB), which the
  backend created private on the first upload (2026-12-25, 02:28 PHT).
  Limits: 120 s, 100 MB per upload, 40 MB stored, 10 films per
  project. Routes: `POST /api/admin/projects/:projectId/films`
  (administrators and project editors), `GET …/films/:filmId` and
  `…/poster` (signed-in staff: the card and the preview), and the
  public `GET /api/website/project-videos/:id` and `…/poster` (byte
  ranges), which answer only while a published copy names the film.
  Every database call uses the signed-in person's own token, as for
  Projects. No switch of its own: it needs `PROJECTS_ENABLED` and
  `PORTFOLIO_ENABLED`, like the Website tab. On a database without P5
  the backend answers 400 `FILM_NOT_READY` with a plain message.
- **Lesson:** a supabase-js count with `head: true` on a missing table
  returns no error (PostgREST's bodiless 404 is read as "no content"),
  so it cannot tell "no table" from "no rows"; `filmCount` reads the
  ids instead. Found by the stack check (it answered 503 instead of
  `FILM_NOT_READY`).
- **SQL (approved by the owner and applied on the shared database on
  2026-12-25, so both files are final now: never edit them; the
  rollback has never run there, needs its own approval and refuses
  since the first film was uploaded; the header inside still reads
  "PROPOSED / NOT APPROVED": they were applied exactly as pinned, so
  that text stays):** `backend/sql/p5_project_films.sql` (SHA-256
  `4bd4250e0f9eb96bda8907959bd312e86d6cdb2009bb11f051fca061c8e338e0`,
  final `COMMIT` on line 638) and `p5_project_films_rollback.sql`
  (`4df3b46e…cbda9`). It adds `public.project_videos` (RLS enabled
  and forced; two policies, both for `authenticated`: active staff
  see the films, administrators and project editors add them; SELECT
  and INSERT on six columns for `authenticated` only; nothing for
  `anon`, `service_role` or `braunwork_function_owner`; nobody may
  change or remove a row; a link to `projects` ON DELETE RESTRICT, an
  index, a CHECK on the sizes) and replaces the text of
  `braunwork_private.project_website_stamp()` (P4 md5 `33a56a90…`,
  P5 `7909b7ea…`; the film must be one of the project's own, with the
  same length). No stored row changed. `shared/projectFilmSql.test.js`
  compares the SQL with the rules file.
- **Runner:** P30 (readiness, the existing checks, dry run) and P31
  (`COMMIT`, a look from outside, the existing checks and the film
  checks, rolled back): `tools/shared-db/sql/films_snapshot.sql`,
  `verify_films.sql`; structure after it in the rehearsals
  `7bd54f97…6cdda7a` (`LOCAL_EXPECTED.afterFilms`; 2 export lines
  replaced by 156).
- **Shared stage, 2026-12-25, 00:28–01:24 PHT: PASS**
  (`node tools/shared-db/apply.mjs --from=P30` in a console window the
  owner typed into; the owner answered "yes, open the window and run
  the film database change" and pasted the connection string
  themselves). P0 (00:28): the same database as after W5
  (`6ca24ac9…3e1f90a15e`), backup saved. The runner then waited until
  01:21 PHT for Claude Code's go, because Claude Code noticed the
  finished P0 late (next time: start a background wait for the phase
  file right after opening the window). P30: readiness and the
  existing checks as expected; dry run 0 errors, `ROLLBACK` (2.5 s),
  everything unchanged. P31: `COMMIT` at about 01:23 PHT (2.3 s); only
  the new table and the one function's text changed; every other
  object and all rows unchanged (5 drafts, 4 published copies, 0
  films); the existing checks and the film checks (exactly the 15
  expected refusals) passed and were rolled back; 2 export lines
  replaced by 156; roles export unchanged. Shared structure after P5:
  `1db0ea74…265226d8` (differs from the rehearsed `7bd54f97…` in the
  same two known lines, compared line by line). Through the owner's
  running backend right after: the public routes answer as before, an
  unknown film answers 404, the admin routes 401. A second run is
  refused by the readiness check and needs the owner's new approval
  anyway.
- **Films uploaded and published, 2026-12-25: PASS** (the owner's
  "yes, open the window and upload the 3 films as drafts", then "yes,
  publish the 3 films and commit to arvin"; in a separate Edge window
  the owner signed in to). Cut copies of the company's videos (the
  originals in `Downloads\Braunwork` untouched) are in
  `Documents\Braunwork website uploads\2026-12-25 films`, outside the
  repository: Matcha Mama 1:05 wide (the company's own film from the
  bare site to the finished shop, only the logo card cut; the team in
  uniform, no readable name), Joie 0:21 upright (only the logo card
  cut; no people), Azure Form Pilates Studio 0:16 upright (only the
  building and the empty studio: no client, guests, name board, mall
  sign or logo card). Uploaded and saved as drafts 02:27–02:29 PHT,
  previews checked, then "Publish changes" at 02:39:46 (Joie),
  02:39:59 (Azure Form) and 02:40:07 (Matcha Mama) PHT, in that order
  so the public list keeps its earlier order (publishing moves a
  project to the front of the list). Visitors get each film without a
  login (in parts) and its still picture; the public pages checked at
  1440 and 390 px. **Never remove, replace or publish another film
  without the owner asking.**
- **Small things seen:** Matcha Mama's tile picture is the film's
  first frame (the bare site, a little dark). In the admin Preview the
  film and photo viewers' top bar was light with a pale "Close": the
  rule `.adm-ps-preview .bar` in `src/styles/admin.css` also hit
  their `.tb19.bar` (they sit inside the preview dialog). Fixed on
  2026-12-25 to `.adm-ps-preview > .bar`; `drive-portfolio.mjs`
  now measures the "Close" contrast in both viewers (it failed, 1.1,
  with the old rule). Keep admin rules for the preview off the public
  site's own class names.
- **Rehearsals (throwaway containers, fake data; need Docker
  Desktop):** bring `bw-rehearsal-db` to the W5 state, then
  `node tools/projects-sql/rehearse-p5.mjs` (56 checks),
  `node tools/projects-sql/stack-check-p5.mjs` (37 checks: the real
  routes, store and `ffmpeg` through PostgREST) and the runner with
  `--rehearsal --auto-go --from=P30 [--backup]`. Browser checks use a
  synthetic upright test film
  (`tools/browser-checks/fixtures/sample-video-upright.mp4`).
- **Not verified:** a staff member with project access uploading a
  film; replacing or removing a published film on the live system; a
  real phone, Safari, Firefox; a production host (does it have
  `ffmpeg`?).

## Customers (C1): Migration 1 — built and tested locally; committed on `arvin` 2026-12-16 (not pushed); SQL applied on the shared database (2026-12-16, 16:55 PHT); SWITCHED ON (2026-12-16, 18:03 PHT); real-use test on the live system passed (18:03–18:10 PHT)

Details: `PROJECT_STATUS.md`, "Customers (Migration 1)".

- **What exists:** `/admin/customers/:customerId?`
  (`CustomerManagement.jsx`, `CustomerDetails.jsx`, `CustomerForm.jsx`),
  customer cards on an inquiry and a project (`InquiryCustomerCard.jsx`,
  `ProjectCustomerCard.jsx`), `backend/routes/customers.js`,
  `backend/services/customerStore.js` (every call with the signed-in
  person's own token, like Projects), `shared/customerSpec.js`, runner
  phases P16/P17 and `tools/customers-sql/` (rehearsals).
- **Safety switch:** `CUSTOMERS_ENABLED` (backend env) must be exactly
  `"true"`; anything else keeps Customers off (routes 503
  `CUSTOMERS_DISABLED`, no customer table or column touched, the
  customer cards hidden). **It is ON since 2026-12-16 (about 18:03
  PHT):** the owner approved ("approve, switch Customers on and run the
  test") and Claude Code appended `CUSTOMERS_ENABLED=true` to the
  owner's `backend/.env` in the no-display way (the `.env` rule from W1
  applies). For a backend run against the local database (no C1) set
  `CUSTOMERS_ENABLED=false` in the shell for that run, next to the
  other three switches.
- **Real-use test on the live system, 2026-12-16 (18:03–18:10 PHT):
  PASS** (plan `docs/customers-activation-and-testing.md`; details in
  `PROJECT_STATUS.md`, "Switched on and real-use test"). In a separate
  Edge window the owner signed in to: create, search, contacts, a
  refused duplicate, link and unlink on the inquiry "testing" and on
  "Test project (rename me)" (their own details unchanged), history,
  archive (linking then refused, also by the backend: 409
  `CUSTOMER_ARCHIVED`), unarchive, archive again. **Left there for
  good:** the archived "TEST Customer – activation check 2026-12-16"
  with two fake contacts and four history rows; never remove it by
  SQL without the owner asking. Not used live: "Create customer from
  inquiry" and "Create project from inquiry".
- **SQL:** `backend/sql/c1_customers.sql` (SHA-256
  `c969c57b28b56d33066e6e02f9b3dc3cde50c62a470e9242108f66b8c67cc2d4`,
  final `COMMIT` on line 745) and `c1_customers_rollback.sql`
  (`22e8e0a5…c88fb3d1c`).
  **Approved by the owner and applied on the shared database on
  2026-12-16, so both files are final now, like the W1, W2, W3, P1 and
  P2 files:** never edit them; a later change needs a new, separately
  approved migration. Never run either file on the shared DB again
  without the owner's approval; the rollback has never run there. The
  header still reads "PROPOSED / NOT APPROVED" (pinned, so the text
  stays; `backend/sql/c1_customers_NOTES.md` explains it and predates
  the stage). It adds 4 tables (`customers`, `customer_contacts`,
  `project_customer_links`, `customer_activity`; RLS forced on the
  first three, enabled but not forced on the trigger-written history),
  12 policies, 9 functions (7 trigger functions in `braunwork_private`,
  of which exactly the two history writers are SECURITY DEFINER, with
  an empty search path and no EXECUTE right for anyone; 2 functions for
  `authenticated`, not SECURITY DEFINER), 7 triggers, and one
  optional column `inquiries.customer_id` (empty for every existing
  inquiry). Nothing for `anon`, `service_role` or
  `braunwork_function_owner`. The runner adds a read-only check inside
  the transaction before `COMMIT` (`tools/shared-db/sql/customers_gate.sql`);
  the composed scripts are pinned (`CUSTOMERS_COMPOSED`).
- **Shared stage, 2026-12-16, 16:48:43–16:56:11 PHT: PASS**
  (`node tools/shared-db/apply.mjs --from=P16` in a console window the
  owner typed into; P17 approved separately after a pause, because the
  dry run showed `inquiries` could wait about 4–5 s). P0: same database
  as after W3 (`c0643c05…ae20c6e34`), backup saved (21 tables). P16:
  readiness and level-5 checks as expected; dry run passed the
  pre-commit check, `ROLLBACK`, nothing changed. P17: `COMMIT` (0
  errors, 6.5 s; `committed: yes`), the pre-commit check passed; the
  checks from outside (structure, existing level-5 checks, Customers
  checks with the real administrator and staff member, all rolled
  back) found no problem; all 21 existing tables identical in row
  count and content fingerprint before and after; every Customers table
  empty; the structure export only gained lines (952); roles export
  unchanged; **no recovery report, nothing undone**. Shared structure
  export after Customers: `ceb51c24…4b94b6ab`. Through the owner's
  backend right after: customers 503 `CUSTOMERS_DISABLED`, website
  and Portfolio 200, admin routes 401. A second run is refused by the
  readiness check.
- **Not verified:** a staff member with inquiry rights on the shared
  database (none exists); the two "create from inquiry" actions live;
  the code is committed on `arvin`, not pushed.

## Dashboard (Phase 9) — built and tested (2026-12-16); look-only check on the live system passed (18:29 PHT); committed on `arvin`, not pushed

Details: `PROJECT_STATUS.md`, "Dashboard (roadmap Phase 9)".

- `/admin` (`src/admin/AdminDashboard.jsx`, logic in
  `src/admin/dashboard.js`; reworked 2026-12-26, see "Admin pages made
  calm and dark"): "Needs attention" (new inquiries to start, received
  emails to review for administrators, reminders due = overdue + today,
  5 shown with "and N more"; "Coming up · next 7 days" only when there
  is one; one quiet line when nothing is due), four figures (open
  inquiries with the total, active projects = Planning + Ongoing + On
  hold, completed projects, active customers with the archived ones),
  the 5 latest inquiries and the 5 recently updated projects. Read only,
  no charts, no database change.
- Inquiry and customer parts only for administrators and staff with
  inquiry rights (the backend decides; the page does not ask
  otherwise); projects for every active staff member; a switched-off
  feature is not shown; each part fails on its own with "Try again".
- Backend: `GET /api/admin/inquiries/follow-ups?day_start=&day_end=`
  (inquiry managers, own token; the page sends its local day, the
  backend checks it strictly). Browser checks:
  `tools/browser-checks/drive-dashboard.mjs`.
- `eslint.config.js` ignores `tools/browser-checks/.edge-profile-*/`
  (Edge writes JavaScript files into those git-ignored folders).

## Settings (Step 6): Team, Activity, System — built and tested on this PC (2026-12-16); the A1 SQL applied on the shared database (2026-12-16, 21:42 PHT); reading SWITCHED ON (2026-12-16, 21:59 PHT); committed on `arvin` (not pushed)

Details: `PROJECT_STATUS.md`, "Settings: Team, Activity, System";
decisions: `PROJECT_DECISIONS.md`, "Settings, Activity history (A1)".

- **Page:** `/admin/settings/:tab?` (administrators only;
  `SettingsPage.jsx`). Team is the former Staff Management, unchanged
  (`StaffManagement.jsx` with `embedded`); `/admin/staff` redirects
  to it; the sidebar has Settings instead of Staff Management. Activity
  (`activityText.js`) and System (`systemText.js`) are read only.
- **Backend:** `backend/routes/settings.js` at `/api/admin/settings`
  (`requireAuth` + `requireAdmin`): `GET /activity?q=&offset=` calls
  `public.activity_list` with the admin's OWN token (50 per page);
  `GET /system` answers from memory (`services/systemStatus.js`: the
  last staff invitation attempt since start, the video tools check, the
  switches; a restart clears it). Gmail status stays the existing
  `/api/admin/gmail/connection`, shown as its own section.
- **Who acted:** staff writes (invitation profile upsert,
  `admin_update_staff_profile`) use
  `createSupabaseAdminClient({ actorId: req.user.id })`, which adds the
  header `x-braunwork-actor`. The actor is ALWAYS `req.user.id` from
  the verified session; never take it from the body, query string or a
  browser header. The database trusts the header only with the server
  key and only for an active administrator. **Seen working on the live
  system on 2026-12-17:** the test staff invitation (00:38 PHT) is in
  Activity with the owner's administrator name, so Supabase's hosted
  gateway passes the header on; the System tab showed that attempt as
  accepted (owner's screenshots).
- **Switch:** `ACTIVITY_ENABLED` must be exactly `"true"` to READ the
  history (503 `ACTIVITY_DISABLED` otherwise; no A1 function called;
  a database without A1 answers 503 `ACTIVITY_NOT_INSTALLED`). It
  never stops the recording: once A1 is installed, its triggers record
  every action. **ON since 2026-12-16 (21:59 PHT):** the owner approved
  it and Claude Code appended `ACTIVITY_ENABLED=true` to the owner's
  `backend/.env` in the no-display way (the `.env` rule from W1
  applies); look-only check through the real backend passed (15/15).
  For a backend run against the local database set
  `ACTIVITY_ENABLED=false` in the shell, next to the other switches.
- **SQL (approved by the owner and applied on the shared database on
  2026-12-16, so both files are final now, like the C1 files: never
  edit them; the rollback has never run there and needs its own
  approval):** `backend/sql/a1_activity_log.sql` (Option B, SHA-256
  `4eac60d6f10840c1b6ef01fa44482e04191188cbfd6f14b7fcae31c0352012e3`,
  682 lines, final `COMMIT` on line 682) and
  `a1_activity_log_rollback.sql` (`3a0c8ac2…2dbf9035`, 73 lines;
  refuses once any record exists). Adds `public.activity_log`
  (append-only, no rights for anyone, RLS on, no policies), six AFTER
  triggers (staff_profiles, project_editors, projects,
  project_published, customers, customer_contacts) and
  `public.activity_list` (EXECUTE for `authenticated`; admins only
  inside). Reads W1's `website_security_events` and
  `inquiry_activity` instead of copying them. Customers and internal
  project names are stored as IDs only (Option B; CHECK rules refuse
  names). Its rollback must run BEFORE any W1, P1, P2 or C1 rollback.
  Runner phases P18/P19 (`--from=P18`), rehearsed on throwaway
  containers first: readiness, the existing checks, a dry run with a check
  inside the transaction (`sql/activity_gate.sql` with the queries of
  `sql/activity_snapshot.sql`; composed scripts pinned in
  `ACTIVITY_COMPOSED`), COMMIT, a look from outside, the A1 checks
  (`sql/verify_activity.sql`, rolled back), a recovery report on any
  failure. Structure after A1: `6cd2dc2c…2b98da20`
  (`LOCAL_EXPECTED.afterActivity`, two runs).
- **Shared stage, 2026-12-16, P0 21:25, P18 21:26, P19 21:41–21:43
  PHT: PASS** (`--from=P18` in a console window the owner typed into;
  three earlier starts stopped in P0 or at P18's readiness on failed
  name lookups, nothing changed). P0: same database as after Customers
  (`ceb51c24…4b94b6ab`), backup saved (25 tables). P18: readiness, the
  level-5 checks and the dry run as expected (gate passed, `ROLLBACK`,
  4.7 s, every export and row unchanged). P19: gate passed, `COMMIT`
  (4.7 s); judged from outside without a problem; all 25 tables'
  rows and contents unchanged; the level-5 checks and the A1 checks
  (exactly the 10 expected refusals) passed and were rolled back; 0
  activity records afterwards; the structure only gained 602 lines;
  roles unchanged; no recovery report. Shared structure after A1:
  `67304a56…4571ffb962` (differs from the rehearsed `6cd2dc2c…` in the
  same two known lines). From that moment the triggers record every
  covered action. A second run is refused by the readiness check.
- **Rehearsals (throwaway containers, fake data):** the chain of
  "Customers (C1)" up to `rehearse-c1.mjs`, then
  `node tools/activity-sql/rehearse-a1.mjs` and
  `node tools/activity-sql/stack-check-a1.mjs` (real PostgREST v16.6,
  cached image; its last part runs the backend's real staff route).
  The pre-commit check: `node tools/activity-sql/gate-check-a1.mjs`
  (36 cases on a container at the Customers state; every mismatch
  refused before the COMMIT, nothing kept). The runner:
  `--rehearsal --auto-go --from=P18 [--backup]` on a container at the
  Customers state.

## Services, Materials and the team on pages of their own — built and tested on this PC (2026-12-25, evening); 12 of the recommended photos PUBLISHED at the owner's request (19:02 PHT); committed and pushed (`d4790c5`, 19:11 PHT); layout made clean and level that night (committed and pushed); the next service and the picture cards built from round 28, materials and projects taken off a service's page (2026-12-26, committed and pushed); the full-screen view's fixed frame (2026-12-26, committed and pushed)

Details: `PROJECT_STATUS.md`, same title, and "Services, Materials and
the team made clean and level".

- **Layout (2026-12-25, night):** the owner found the first layout "too
  simple and the picture going on different places does not work for
  me" and approved the rebuilt pages ("yes, update the notes and commit
  to arvin and push it"). How they look now: "Public website design",
  "Several pictures". Code only: no backend, SQL, stored content,
  permission or published picture changed.
- **After the photos (2026-12-25/26, night):** the owner: "when a
  service is clicked remove the materials and projects because it will
  be overwhelming, just stick to what is cliekd", then chose round 28's
  "A look inside" and "Picture cards" ("make both much more better …
  more visible, appealing to the eye and much more premium"). How they
  look: "Public website design", "Several pictures". Code only, like
  the layout above.

- **What exists:** `/services/<name>` (`src/pages/ServicePage.jsx`),
  `/materials/<name>` (`MaterialPage.jsx`) and `/about/team`
  (`TeamPage.jsx`), routes in `src/main.jsx`; the home tiles, the
  materials list ("See all <group> →") and the About page's team part
  lead there; the footer's service names lead to their service's page
  when the name matches. Addresses come from the titles (`slugOf`,
  `slugsOf` in `src/site/detailPages.js`): renaming a service in
  Website Management changes its address.
- **Same content, no new fields:** everything comes from the Services,
  Materials, About and Photos documents as they are (W5). No backend,
  SQL, stored content or permission changed. A page says "Loading…"
  until the site's content has loaded (`SiteContentReadyContext`), then
  "not found" only for a name that does not exist.
- **Captions:** the photo's description is its caption (and its text
  for screen readers). A material close-up without a description is
  described by its material's name.
- **Inquiry links from these pages** ("Request a consultation", "Ask
  about this material") go to `/#contact`; the choice waits up to 60 s
  for the home page's form and is used once (`waitingPick` in
  `src/site/motion.js`).
- **Built since that night as W6, on the shared database since
  2026-12-25, about 20:39 PHT (see the next section):** more picture places per service, pictures of a
  material group (hardware), pages for the further services. Not
  built: specifications. Review page of the 81 outside the
  repository: `Documents\Braunwork asset review\unmatched-81\index.html`.
- **12 of the 28 recommended photos published (2026-12-25, 19:02:45
  PHT, the owner's "yes, upload and publish the 12 photos"):** added
  through Website Management after the existing further pictures of
  Closet (5, now 8: full), Vanity (1), Entertainment Cabinet (1),
  Countertops (3) and Official / Store Installations (2); nothing else
  changed. Upload copies in `Documents\Braunwork website
  uploads\2026-12-25 services`. Of the other 16, 12 went up in the
  W6 places at 21:34 PHT (see the next section), A046 is held back and
  3 wait for the company's material names. **Never
  remove, replace, reorder or re-describe them without the owner
  asking.**

## Website more places (W6): 16 pictures per service, a page per further service, pictures of a material group — built and tested on this PC (2026-12-25, night); SQL applied on the shared database (2026-12-25, about 20:39 PHT); committed and pushed (`068008d`); 12 photos PUBLISHED in the new places at the owner's request (21:34 PHT)

Details: `PROJECT_STATUS.md`, "More places for the website's own
pictures and words (W6)".

- **Why:** the 13 waiting photos of the Services & Materials brief. The
  owner answered "yes, build and test the database change on this PC":
  that covers building and testing with throwaway containers only. The
  run on the shared database came with the owner's separate "yes, open
  the window and run the database change" (see "Shared stage" below).
- **Rules** (`shared/websiteContentSpec.js`, all optional):
  `services_more_1..6` up to 15 entries (were 7);
  `services.other_descriptions` (exactly 8 places, by the place of each
  further service; one line, up to 300 characters, empty allowed);
  `photos.materials_group_1..6` (0–6 photo spots, a group's own
  pictures); `photos.services_other_more_1..8` (0–5, a further
  service's pictures after its photo); Photos size limit 65536 bytes
  (was 32768). It is still ONE Photos document.
- **Public:** a further service with a description or further pictures
  has `/services/<name>` (numbered after the six, listed after them;
  the footer's name links there); otherwise "Request a consultation" as
  before (`furtherHasPage`, `furtherSlugs` in
  `src/site/detailPages.js`; `useServicePages` in
  `src/site/useDetailContent.js`). A material group's page shows its
  own pictures first (numbered from 1), the close-ups after them.
- **Website Management:** a further service's item has "Description" and
  "More pictures"; a material group's item has "Pictures"; each picture
  needs a description. A database without W6 (the local baseline)
  refuses a save that uses them, with a plain message
  (`laterFieldsRefusal`); everything else saves. **The shared
  database has W6 since 2026-12-25 (about 20:39 PHT)**, so they can be
  saved on the live system.
- **SQL (approved by the owner and applied on the shared database on
  2026-12-25, so both files are final now, like the W5 files: never
  edit or regenerate them, and never change `w6-inputs.json`; the
  rollback has never run there and needs its own approval; the header
  inside still reads "PROPOSED / NOT APPROVED": they were applied
  exactly as pinned, so that text stays):**
  `backend/sql/w6_website_more_places.sql` (SHA-256
  `917af934e0b35ae006331943c367ed3616968cd28ae2cb02667ccf01a65924c4`,
  final `COMMIT` on line 1040) and its rollback (`c6ba0650…7215a`),
  generated by `node tools/website-sql/build-w6.mjs` from
  `tools/website-sql/w6-inputs.json`. Same three objects as W4 and W5
  (the CHECK constraint, the validator, `website_save_draft`), no stored
  row, no grant; runs only on the exact W5 state. The rollback refuses
  while a stored version uses a new field, holds more than 7 further
  pictures of a service, or is above 32768 bytes. A later change of
  the rules makes `build-w6.test.mjs` fail on purpose: it needs a new,
  separately reviewed and approved migration.
- **Runner:** P32/P33 (`--from=P32`); `tools/shared-db/sql/w6_snapshot.sql`,
  `verify_w6.sql`; `LOCAL_EXPECTED.afterW6` `1bb1d88d…bea61706` (9 export
  lines replaced by 9).
- **Shared stage, 2026-12-25, 20:35–20:40 PHT: PASS**
  (`--from=P32` in a console window the owner typed into; asked with
  the script explained, the owner answered "yes, open the window and
  run the database change" and pasted the connection string). P0: same
  database as after P5 (`1db0ea74…`), backup saved (32 tables); P32
  dry run 0 errors, `ROLLBACK`; P33 `COMMIT` about 20:39:22 PHT (2.2
  s), only the rule and the two functions changed (md5 `d5e39a4b…`,
  `d5c1306b…`), every row and right unchanged, 15 accepted and the 15
  expected refusals. Shared structure after W6: `5c4b2a01…2ee84c58`
  (the same two known lines differ from the rehearsed `1bb1d88d…`).
  Through the owner's backend right after: nine documents, no new
  field stored, admin routes 401. Details: `PROJECT_STATUS.md`,
  "Shared stage for W6".
- **Rehearsals (throwaway containers, fake data; need Docker
  Desktop):** bring `bw-rehearsal-db` to the project films state (the
  runner through P31), then `node tools/website-sql/stack-check-w6.mjs
  before` (30 checks), `node tools/website-sql/rehearse-w6.mjs` (120
  checks; leaves W6 applied), `node tools/website-sql/stack-check-w6.mjs
  after` (65 checks) and the runner with `--rehearsal --auto-go
  --from=P32 [--backup]` (run the W6 rollback in the container first).
  Remove the container and network after.
- **Tests (2026-12-25):** frontend, shared and tools 457/457; backend
  497/497; browser checks 722/722 in the end (Website 326; the first
  full run had 8 failures, all from mistakes in the new checks, and
  the screenshots showed one real spacing flaw, fixed in `.dm-ps`; see
  the status file); rehearsal 120/120; stack checks 30/30 and 65/65;
  runner rehearsal every phase as expected.
- **12 photos published in the new places (2026-12-25, 21:34:32 PHT,
  the owner's "yes, open the window and upload the 13 photos", then
  "yes, publish the 12 photos"; in a separate Edge window the owner
  signed in to):** Modular Kitchen +6 (now 14), Closet +2 (10),
  Interior Fit-out +2 in its "More pictures" (3 with its photo, so it
  has its own page `/services/interior-fit-out`, no description) and
  Hardware & Accessories 2 group pictures; only
  `services_more_1`, `services_more_2`, `services_other_more_3` and
  `materials_group_4` changed (checked without a login). A046 held
  back (a handbag, household things, a possible reflection of a
  person); the study wall under Interior Fit-out and the C049 caption
  were Claude Code's choices. Upload copies in `Documents\Braunwork
  website uploads\2026-12-25 services-more`. **Never remove,
  replace, reorder or re-describe them without the owner asking.**
  Details: `PROJECT_STATUS.md`, "12 photos published in the new
  places".
- **Content rule:** a photo goes into these places only when the owner
  asks; descriptions of further services are the owner's or the
  company's words, never invented claims.

## Admin pages made calm and dark (2026-12-26) — built and tested on this PC; committed and pushed (`435b0a7`); live email check passed that night; lightened to "soft charcoal" at the owner's choice (2026-12-27, `4a54a89`, pushed), one step lighter that night (pushed)

Details: `PROJECT_STATUS.md`, "Admin pages made calm and dark …";
decisions: `PROJECT_DECISIONS.md`, "Admin pages made calm and dark:
decisions of 2026-12-26".

- **Scope (owner's brief):** Dashboard, Inquiry Management, Project
  Management, Customer Management and the sign-in page only. **Never
  restyle or change the content of Website Management or Settings**
  without the owner asking; the owner approved restyling the shared frame
  (sidebar, background) around every admin page.
- **How it is built:** `src/styles/admin-dark.css` (imported after
  `admin.css`). A rule for an existing admin class starts with
  `.adm-app.is-dark` (or `.adm-login.is-dark`, `.adm-center.is-dark`);
  only the sidebar frame rules and the classes that only the new pages
  render (`adm-hello`, `adm-dash-*`, `adm-fig*`, `adm-ist`, `adm-quoted`,
  `adm-reply-to`, `adm-notes-sect`, `adm-files-sect`) are written
  without it. `usesDarkLook(pathname)` in `src/admin/dashboardNavigation.js`
  decides: `/admin`, `/admin/inquiries…`, `/admin/projects…`,
  `/admin/customers…`. The colour tokens are switched on
  `.adm-app.is-dark > .adm-main` only. **Since 2026-12-27 every colour
  is a role** (`--x-bg`, `--x-ink`, `--x-muted`, `--x-clay`, `--x-gold`,
  …) set in ONE palette block at the start of part 2 of the file: the
  owner's "soft charcoal", one step lighter at the owner's "a little
  lighter" (ground `#343332`, sidebar `#242322`; the near-black of
  2026-12-26 was "too dark"). Change the look there; keep
  every text role at least 4.5:1 on `--x-bg` and `--x-field`. Literal
  colours stay only for the sidebar frame, text over photos (`.adm-hello`
  and the sign-in picture reset the roles to their own values) and the
  dark photo, film and Preview viewers. A responsive layout rule of
  `admin.css` that a dark rule overrides must be repeated in the dark
  file's own media blocks (the dark rules win at every width). Before
  changing the frame rules, check that none reaches the content of a
  Website Management or Settings page.
- **Inquiry states, display only:** New; In progress = `in_progress` +
  `waiting`; Closed = `resolved` + `archived` (`inquiryStates`,
  `inquiryStatusForState` in `src/admin/inquiryList.js`;
  `InquiryStateBadge.jsx`). Picking the state an inquiry is already in
  saves nothing; In progress saves `in_progress`, Closed saves
  `resolved`. The list opens on Open; the backend list accepts
  `status=open|closed` besides the five stored values. **The shared
  `StatusBadge` and `formatInquiryStatus` stay as they are** (Website
  Management, Staff and Settings use them). Changing stored status
  values is a database change: owner's approval.
- **Received emails:** `src/admin/emailQuotes.js` shows only the new
  part of a received email, "Show full email" one click away; when in
  doubt the whole email (a forward, answers between quoted lines, also
  inside Gmail's quote box, anything after a quote; Yahoo and
  Thunderbird quotes are never trimmed). Limit: Outlook's reply header
  starts a quote that runs to the end, so an answer typed inside it is
  seen only with "Show full email". Display only: never change a stored
  email.
- **Sign-in:** `backend/middleware/authServiceFailure.js`: an
  unreachable Supabase (status 0 or 5xx) gets one retry after 300 ms and
  then 503; a refusal stays 401. Never map a service failure to 401
  again: the page then signs the person out ("about two errors before
  signing in" on this PC's unsteady connection).
- **Confirmations (Resend):** the sender is woken right after a saved
  inquiry (`wake()`), besides its 60 s round.
- **Live email check (2026-12-26, about 23:45–23:59 PHT):** a test
  inquiry to Resend's test address `delivered@resend.dev` had its
  confirmation handed to Resend 1.5 s after the submission; the owner's
  own test reply of 2026-12-23 was in their Gmail Inbox, not Spam.
  Resend's delivery reports are "Not set up" (they need a public
  address, so with hosting): until then every staff reply shows "Sent –
  No delivery report yet", which proves acceptance, not arrival. The test
  inquiry "TEST inbox check 26 Dec – please ignore" is Closed; leave it.
  Details: `PROJECT_STATUS.md`, "Live email check".
- **Browser checks:** `drive-dashboard.mjs` (rewritten),
  `drive-inquiries.mjs` (new: views, three states, quoted replies; port
  9349); the fake API (`mock-customers.mjs`) filters the list by
  status, search, category and assignee, saves a status, and has a
  sample email conversation on Dina Sample's inquiry (six entries: the
  form, a staff reply, a trimmed plain-text and a trimmed Gmail reply,
  and two replies with answers between quotes that stay whole).

## All projects page and project order (P6) — built and tested on this PC (2026-12-27, evening); SQL applied on the shared database (2026-12-27, about 20:12 PHT); committed and pushed that night (about 22:00 PHT); the "Website order" page REPLACED by a star beside each project the same night at the owner's request (built and tested on this PC; committed and pushed about 23:20 PHT); six projects FEATURED through the page at the owner's request (2026-12-27, 23:15 PHT)

Details: `PROJECT_STATUS.md`, "All projects page and the order of the
projects on the website (P6)" and "Featured projects: a star beside each
project …"; decisions: `PROJECT_DECISIONS.md`, "All projects page and
project order (P6): decisions of 2026-12-27" and "Featured projects (the
star) and the shorter status row".

- **Why:** the owner's "yes, build the all projects page and the project
  order" (2026-12-27), asked as "on this PC only, nothing published or
  pushed". The run on the shared database came with the owner's
  separate "yes, open the window and run the database change" that
  evening, and the commit and push with the owner's "yes, commit to
  arvin and push it" that night.
- **All projects page (public, no database change):** `/portfolio`
  (`src/pages/PortfolioIndex.jsx`): every published project as a card in
  the public list's order, the home section's category choices, 18 cards
  at once and "Show N more" (`projectsStep`, `projectsShown` in
  `src/site/siteLogic.js`); the home Projects section links to it ("See
  all projects →") once more than two projects are published. Real
  projects only, never a sample.
- **Featured projects, the star (administrators only; since
  2026-12-27, night):** the owner asked for it in place of the "Website
  order" page of that evening ("remove the website order … we only want
  it a star beside each project"; that page, its address
  `/admin/projects/website-order`, `ProjectWebsiteOrder.jsx`,
  `projectOrder.js` and the two `website-order` routes are gone). In
  Project Management every project that is on the website has a star
  before its row (`ProjectStar` in `src/admin/ProjectManagement.jsx`;
  rules in `src/admin/projects.js`: `projectStar`, `listHasStars`,
  `starProblem`, `listAfterStar`, `starSavedText`): one click features
  it or takes the star off, saved at once, with one line that says what
  happened. The featured projects come first on the home Projects
  section and on `/portfolio`, in the order they were starred; every
  other published project follows newest first. At most 6
  (`projectFeaturedLimit`; the table itself allows 200). To move one,
  take its star off and give it again. Other staff see a featured
  project's star as a mark; a project that is not on the website has
  none. "Featured N" in the row above the list (only while something
  is featured) lists the featured ones in their order. The star is a
  button of its own before the row, never inside the row's button. The
  first-screen highlights (W5) are separate. **A star changes the live
  website at once: only when the owner asks.**
- **Featured on the live system (2026-12-27, 23:14–23:16 PHT, the
  owner's "yes, build the feature star and feature those six"; in a
  separate Edge window the owner signed in to):** Alabang Residence,
  Valle Verde Residence, The Grove Residence, Shangri-La Place
  Residence, Tivoli Royale Residence, Central Azucarera de Bais Office
  Pantry, in that order (the order, Alabang leading and Tivoli Royale in
  place of the first proposed Silang Residence were Claude Code's
  choices, told to the owner before the sign-in). Before each click the
  project's public title was read on its Website tab; after each the
  public list was read without a login. Visitors get the six first
  ("Alabang Residence" is the "Featured project"), the other 48 in the
  same order as before; every project's public details and the
  first-screen highlights are unchanged. **Never give or take a star
  without the owner asking.** Lesson: the list's search looks at the
  internal name only, and that need not hold the public title's words
  (one project was found by its location instead).
- **Status row above the list (same night; the owner: "just keep the
  most relevant one"):** All projects · Active (Planning + Ongoing + On
  Hold) · Completed; Cancelled only while a cancelled project exists;
  Featured only while one is featured (`projectSummaryTiles`;
  `projectActiveStatuses`, `isProjectStatusFilter` in
  `shared/projectSpec.js`; list filter `status=active`). Display and
  filter only: a project still stores one of the five statuses, and the
  form, badge and status change are as before. Changing stored status
  values is a database change: owner's approval.
- **Rules** (`shared/projectOrderSpec.js`): at most 200 public
  addresses, each shaped like one (at most 80 characters), none twice;
  only projects on the website can be placed; a stored address that no
  longer names a published project is skipped. `featureProject` adds or
  removes one project (a new one last) and refuses a seventh.
- **Backend:** `PUT /api/admin/projects/:projectId/featured`
  (administrators; the person's own token; body exactly
  `{ featured: true | false }`; answers `{ featured, place, count,
  limit }`; 409 `NOT_ON_WEBSITE`, 409 `FEATURED_FULL`, 409
  `FEATURED_CHANGED` when someone else saved in between or the project
  left the website, after which the page shows the list again; 400
  `ORDER_NOT_READY` on a database without P6; a star that changes
  nothing writes nothing). `GET /api/admin/projects` carries
  `on_website`, `featured_place` and `featured: { count, limit }`
  (`featured: null` and no stars where nothing can be featured or the
  website state could not be read; `?featured=1` lists only the
  featured), the summary a `featured` count. The stars are stored in
  P6's one-row table as its list: **no new database change**, and the
  P6 files are untouched. `portfolioStore` reads
  the order with the service role (the list column only) and applies it;
  a failed read of the order never fails the public list; a save clears
  the 15 s memory. No switch of its own (`PROJECTS_ENABLED` and
  `PORTFOLIO_ENABLED`).
- **On a database without P6 (the local baseline):** the public list
  stays newest first, the Projects list has no stars, a star sent anyway
  is refused with a plain message. Nothing breaks. **The shared database
  has P6 since 2026-12-27 (about 20:12 PHT)**, so projects can be
  featured on the live system; six are since 23:15 PHT that night.
- **SQL (approved by the owner and applied on the shared database on
  2026-12-27, so both files are final now, like the P5 files: never
  edit them; the rollback has never run there and needs its own
  approval; the header inside still reads "PROPOSED / NOT APPROVED":
  they were applied exactly as pinned, so that text stays; a later
  change of the rules needs a new, separately reviewed and approved
  migration):**
  `backend/sql/p6_project_order.sql` (SHA-256
  `ce8f4b82ed17d0716f17ab0cb90d3a756a06fd6b43f84b995f3532b9cbca03e9`,
  final `COMMIT` on line 556) and `p6_project_order_rollback.sql`
  (`ee0675f6…6aa044`). It only adds: the one-row table
  `public.project_website_order` (RLS enabled and forced; three policies
  copying the rules of `project_published`; `authenticated` reads the
  row and updates only `slugs`; `service_role` reads only `slugs`;
  nothing for `anon` or `braunwork_function_owner`; no INSERT or DELETE
  for anyone) and the trigger function
  `braunwork_private.project_order_stamp()` (SECURITY INVOKER; md5
  `746e0597…`; it stamps who and when, refuses a malformed list with
  23514 and a project that is not on the website with `BWORD`). No
  existing object or row is changed. The rollback refuses while an order
  is stored and must run before a P2 rollback. The Activity history does
  not record order changes. `shared/projectOrderSql.test.js` compares
  the SQL with the rules file.
- **Runner:** P34 (readiness, the existing checks, dry run) and P35
  (`COMMIT`, a look from outside, the existing checks and the order
  checks, rolled back), `--from=P34`;
  `tools/shared-db/sql/order_snapshot.sql`, `verify_order.sql` (17
  expected refusals); `LOCAL_EXPECTED.afterOrder` `b20fdc08…5671af` (0
  export lines replaced by 132).
- **Shared stage, 2026-12-27, 20:09–20:13 PHT: PASS**
  (`--from=P34` in a console window the owner typed into; asked with
  the script explained, the owner answered "yes, open the window and run
  the database change" and pasted the connection string). P0: same
  database as after W6 (`5c4b2a01…2ee84c58`), backup saved (32
  tables); P34: readiness and the existing checks as expected, dry run 0
  errors, `ROLLBACK` (2.6 s), everything unchanged; P35: `COMMIT`
  about 20:11:49 PHT (2.4 s); the new function and table exactly as
  designed, one row with an empty list; every other function, table,
  role, membership and right and all 32 tables' rows unchanged (54
  published projects as before); the existing checks and the order
  checks (exactly the 17 expected refusals) passed and were rolled
  back; 0 export lines replaced by 132; roles export unchanged. Shared
  structure after P6: `d9072cf3…f6c997` (differs from the rehearsed
  `b20fdc08…` in the same two known lines, compared line by line).
  Through the owner's running backend right after: the public list
  answers with the 54 projects in the same order as before, the order
  routes 401 without a login. A second run is refused by the readiness
  check and needs the owner's new approval anyway. Details:
  `PROJECT_STATUS.md`, "Shared stage for the project order".
- **Rehearsals (throwaway containers, fake data; need Docker Desktop):**
  bring `bw-rehearsal-db` to the W6 state (the runner through P33), then
  `node tools/projects-sql/rehearse-p6.mjs` (47 checks; leaves P6 rolled
  back and three fake published projects),
  `node tools/projects-sql/stack-check-p6.mjs` (rewritten for the star
  that night, 41 checks; needs P6 not applied: after a runner
  rehearsal run the P6 rollback in the container first; empties the
  project tables) and the runner with
  `--rehearsal --auto-go --from=P34 [--backup]`. Remove the container
  and network after.
- **Tests (2026-12-27):** frontend, shared and tools 500/500; backend
  527/527; browser checks 831/831 (all ten suites in one run; Website 337, the new order suite 52) (`drive-order.mjs` is the tenth
  suite); rehearsal 47/47 (its first run: 18 of 46, mistakes in the new
  checks); stack check 34/34; runner rehearsals every phase as expected.
- **Lesson:** through the API roles Supabase refuses an `UPDATE` or
  `DELETE` without a `WHERE` part before anything else (SQLSTATE 21000,
  "UPDATE requires a WHERE clause"). The backend's save names its row;
  test SQL for a one-row table must say `WHERE id`.
- **Tests for the star (2026-12-27, night):** frontend, shared and
  tools 504/504; backend 530/530; browser checks 834/834 (all ten suites in one run; Website 337, the star suite 54)
  (`drive-featured.mjs` replaced `drive-order.mjs` as the tenth
  suite); stack check 41/41.
- **Not verified:** taking a star off on the live system (a seventh
  star was refused there as designed); a staff member who is not an
  administrator; a real phone, Safari, Firefox.

## Video reviews (W7): clients speaking on camera, first in the Reviews row — built and tested on this PC (2026-12-28, evening); SQL applied on the shared database (2026-12-28, about 21:50 PHT); the video reviews of Sam Pinto Semerad and Alex Gonzaga PUBLISHED through the page at the owner's request (21:55 PHT); committed and pushed that night

Details: `PROJECT_STATUS.md`, "Video reviews (W7)"; decisions:
`PROJECT_DECISIONS.md`, "Video reviews (W7): decisions of 2026-12-28".

- **Why:** the owner added two review videos and four stills to the
  company folder and asked: "add those 2 video review just cut
  unrelevant stuff from the video so only retain the important ones".
- **What exists (public, `src/pages/Testimonials.jsx`):** the video
  reviews are the first cards of the Reviews row, level with the
  written ones: a still picture of the video with a play mark, an
  optional line said in the video over it, the person's name and one
  line under it: the line from Website Management, or "Video review"
  when there is none (both together were cut on a phone)
  (`reviewVideosOf` in
  `src/site/siteLogic.js`). Nothing plays in the row and no video is
  loaded there; a click opens `src/site/FilmViewer.jsx` (`sound`,
  `kind`, `what`) full screen, whole (upright or wide), WITH its
  sound, and closing stops it. The row is a new element whenever the
  video reviews change (`key={videoKey}`): a browser keeps a snapping
  row at the card it rested on, and when the published content arrives
  after the built-in one the video cards would otherwise start out of
  view. Keep that key.
- **Rules** (`shared/websiteContentSpec.js`): one optional field in
  the Photos document, `photos.reviews_videos`: 0 to 6 entries
  (`websiteReviewVideos`), each `{ video, name (1–80), detail (0–80),
  quote (0–240) }`; an entry without a video is not saved or shown. No
  size limit changed (everything full is 58,579 of 65,536 bytes). It
  is still ONE Photos document: video reviews are saved, previewed and
  published with every section's photos ("Publish all photos").
- **Website Management:** Reviews → "Video reviews" (before the
  written reviews): "Add video review", then name, the line under the
  name, one line said in the video, Earlier / Later / Remove
  (`ReviewVideosEditor` and `ClipPicture` in
  `src/admin/WebsiteVisual.jsx`; the block kind `clips` in
  `src/admin/websiteSections.js`; `isClipList` in
  `src/admin/websiteManagement.js`). This was added at the owner's
  request; nothing else of Website Management was restyled.
- **Backend:** `POST /api/admin/website/videos?kind=review` (any other
  `kind` is refused with 400) saves with the fixed profile
  `WEBSITE_REVIEW_VIDEO` in `backend/services/websiteVideos.js`: the
  sound is KEPT (AAC, 2 channels, 48 kHz), up to 90 s, at most 1280 px
  tall, the still picture taken 2 s in; every other detail (location,
  camera, subtitles) is removed as for the background videos. Without
  `kind` an upload is a silent background video, as before. Served by
  the existing public `GET /api/website/videos/:id` and `/poster`,
  only while the published Photos document names the video.
- **The shared database has W7 since 2026-12-28 (about 21:50 PHT).** A
  database without it (the local baseline) refuses a save that has
  video reviews with a plain message; everything else saves.
- **SQL (approved by the owner and applied on the shared database on
  2026-12-28, so both files are final now, like the W6 files: never
  edit or regenerate them, and never change `w7-inputs.json`; the
  rollback has never run there, needs its own approval and refuses
  since the first video review was saved; the header inside still
  reads "PROPOSED / NOT APPROVED": they were applied exactly as
  pinned, so that text stays):**
  `backend/sql/w7_website_review_videos.sql` (SHA-256
  `80dfa8f2f305757934c446ca2a1582bd7905ae77eeb172881b464bd40718e3f4`,
  final `COMMIT` on line 979) and its rollback (`f228ff5d…13ccf234`),
  generated by `node tools/website-sql/build-w7.mjs` from
  `tools/website-sql/w7-inputs.json`. Same three objects as W4 to W6
  (the CHECK constraint, the validator md5 `d5e39a4b…` → `060d62ee…`,
  `website_save_draft` `d5c1306b…` → `09e9b7c9…`), no stored row, no
  grant; runs only on the exact W6 state. A later change of the rules
  makes `build-w7.test.mjs` fail on purpose: it needs a new,
  separately reviewed and approved migration.
- **Runner:** P36/P37 (`--from=P36`);
  `tools/shared-db/sql/w7_snapshot.sql`, `verify_w7.sql` (8 accepted,
  16 expected refusals); `LOCAL_EXPECTED.afterW7` `f3dab489…2e58dde0`
  (5 export lines replaced by 5).
- **Shared stage, 2026-12-28, 21:48–21:51 PHT: PASS** (`--from=P36`
  in a console window the owner typed into; asked with the script
  explained, the owner answered "yes, open the window and run the
  database change" and pasted the connection string). P0: same
  database as after P6 (`d9072cf3…f6c997`), backup saved (33 tables);
  P36 dry run 0 errors, `ROLLBACK` (2.2 s), everything unchanged; P37
  `COMMIT` about 21:50 PHT (2.1 s), only the rule and the two
  functions changed (owner and rights as before), every other
  function, table, role, right and all 33 tables' rows unchanged, the
  existing checks passed and were rolled back, 8 accepted and the 16
  expected refusals. Shared structure after W7: `2e34b285…ae79b87a`
  (the same two known lines differ from the rehearsed `f3dab489…`,
  compared line by line). Through the owner's backend right after:
  nine documents, no new field stored, admin routes 401. A second run
  is refused by the readiness check and needs the owner's new approval
  anyway. Docker Desktop was started for the run and stopped after it.
- **Rehearsals (throwaway containers, fake data; need Docker
  Desktop):** bring `bw-rehearsal-db` to the project order state (the
  runner through P35), then `node tools/website-sql/stack-check-w7.mjs
  before` (23 checks), `node tools/website-sql/rehearse-w7.mjs` (106
  checks; leaves W7 applied and used), `node
  tools/website-sql/stack-check-w7.mjs after` (53 checks) and the
  runner with `--rehearsal --auto-go --from=P36 [--backup]` on a
  container without W7. Remove the container and network after.
- **Tests (2026-12-28):** frontend and shared 381/381; tools 140/140;
  backend 534/534; browser checks 860/860 in one run (Website 363);
  rehearsal 106/106 and stack checks 23/23 and 53/53 (run by a helper
  agent; Claude Code read the runner logs and checked the pins).
- **Published, 2026-12-28 (21:53–21:56 PHT): PASS** (the owner's "yes,
  open the window and upload and publish the 2 videos"; in a separate
  Edge window the owner signed in to). Card 1 "Sam Pinto Semerad",
  quote "It came out perfect." (19 s, upright 720 × 1280); card 2
  "Alex Gonzaga", quote "Sobrang good din sila, sobrang bait ng owner"
  (29 s, 1080 × 606); no line under either name. Published at
  21:55:21 PHT ("Goes live: Reviews."); only `reviews_videos` changed
  (compared without a login); both videos answer 200 whole and in
  parts with picture and sound, their stills 200; on the public page
  the row starts with the two cards and each plays with its sound
  after a click. The cut copies are in `Documents\Braunwork website
  uploads\2026-12-28 video-reviews`, outside the repository; the
  originals in `Downloads\Braunwork` are untouched. Sam's cut keeps
  her introduction and her whole review (the event and guest footage
  replaced by empty-studio shots of the same video; every word of the
  kept parts intact); Alex's video is whole. **Never remove, replace,
  reorder or reword them without the owner asking.** "Public" means
  this PC's development site.
- **Changed at the owner's request, 2026-12-28 (22:25–22:27 PHT;**
  "yes, hide the mention and add the studio name"; in a separate Edge
  window the owner signed in to): the written "Notable mention" by
  Alex Gonzaga is hidden (Reviews text published 22:26:54 PHT; kept
  in storage, word for word) and Sam Pinto Semerad's card has the
  line "Azure Form Pilates Studio" (she names the studio in her own
  video; Photos published 22:27:04 PHT, "Goes live: Reviews.").
  Compared without a login: only the second mention's `hidden` and
  the first video review's `detail` changed. The row has 6 cards (2
  video, 4 written). **Never show the mention again or change the
  line without the owner asking.**
- **Content rules:** a video review goes up only when the owner asks
  and only with the agreement of the person in it; the quote over the
  picture is word for word from the video; a line under the name that
  names a client's business is the owner's call. The written "Notable
  mention" by Alex Gonzaga (the same words) is hidden since 2026-12-28
  at the owner's request.
- **Not verified:** a real phone, Safari (sound after a tap), Firefox;
  replacing, reordering or removing a video review on the live
  system; a non-admin staff member; a production host (`ffmpeg`).
- **A video reviewer's home (owner, 2026-12-28):** the owner said
  which published project is the home of one of the video reviewers.
  Which one is NOT written in this public repository (it is in Claude
  Code's private memory on this PC): never tie a reviewer's name to a
  project, a place or a project page in public text, in the code, in a
  commit or in these notes, unless the owner asks for that. The four
  new stills (two carry overlay text, one shows the speaker) are
  unused.

## Before and After folder (2026-12-29): Build Journeys from the company's videos — two drafts on published projects and four NEW projects saved through the page (01:41–02:09 PHT), then all six PUBLISHED at the owner's request (02:53–02:55 PHT); two of them UNPUBLISHED again and the pictures of three improved at the owner's request (11:08–11:13 PHT); no code or database change

Details: `PROJECT_STATUS.md`, "Before and After folder: six Build
Journey drafts"; decisions: `PROJECT_DECISIONS.md`, "Before and After
folder: decisions of 2026-12-29".

- **The owner's brief:** the folder `Downloads\Braunwork\Before and
  After` (five numbered folders, six videos and four photos; READ
  ONLY like the rest of that folder) is source material only: "I do
  NOT want the actual videos uploaded to the website." Pictures from
  it go into Projects and the Build Journey; no duplicate project, no
  duplicate photo, no invented name or detail; "Do not publish or
  deploy anything."
- **Matched and saved as drafts** (the owner's "yes, open the window
  and save both as drafts"; in a separate Edge window the owner signed
  in to): **"Mandaluyong Residence"** (three of the folder's own
  installation photos as Bare shell, Build-out and Before; the
  published photo reused as Turnover and After) and **"White Coat
  Manila, Makati"** (two video frames as Bare shell / Before and
  Turnover / After, the published rail-wall photo reused as
  Build-out, one more frame for the gallery). Both show "Published ·
  changes not published yet"; visitors still get the earlier pages
  (compared without a login, byte for byte).
- **Four new projects, drafts only** (the owner's "yes, make the
  four new projects as drafts"; the same way, 02:04–02:09 PHT): the
  four sets that match no published project became project records
  (Completed, no dates) with their pictures and a saved Website draft
  with a Build Journey each: **"Suit It Up, Makati"** (folders 2 and
  5; 5 pictures; a different shop from the published "Suit It Up,
  Molito"), **"Mandaluyong Main Kitchen"** (folder 3; 5 pictures, two
  of them the company's own photos; a different room from Mandaluyong
  Residence), **"Antipolo Residence"** (folder 4; 4 pictures) and
  **"Quezon City Media Cabinet and Vanity"** (folder 5; 4 pictures).
  Each shows "Draft · not published"; the public list still has the
  same 54 projects and none of the four addresses answers. **The four
  names are Claude Code's placeholders** (place names and the videos'
  own words; the owner gave none): the owner may rename them, and a
  public address comes from the title at the first publish.
- **All six PUBLISHED (the owner's "yes, open the window and publish
  all six drafts"; 2026-12-29, in a separate Edge window the owner
  signed in to):** "Quezon City Media Cabinet and Vanity" 02:53:55,
  "Antipolo Residence" 02:54:10, "Mandaluyong Main Kitchen" 02:54:22,
  "White Coat Manila, Makati" 02:54:36 (Publish changes), "Suit It
  Up, Makati" 02:54:49 and "Mandaluyong Residence" 02:55:03 PHT
  (Publish changes), in that order on purpose (Claude Code's choice,
  told to the owner first): the last one published leads. **58
  projects are published now.** The public list: the six starred
  projects, then Mandaluyong Residence, Suit It Up, Makati, White
  Coat Manila, Makati, Mandaluyong Main Kitchen, Antipolo Residence,
  Quezon City Media Cabinet and Vanity, then the others as before.
  **The home page's Build Journey shows Mandaluyong Residence** (the
  newest published project with a journey; its journey is made of
  photos, not video frames); Matcha Mama's journey stays on its own
  page. Seven published projects have a Build Journey. The four new
  public addresses: `/portfolio/suit-it-up-makati`,
  `/portfolio/mandaluyong-main-kitchen`,
  `/portfolio/antipolo-residence`,
  `/portfolio/quezon-city-media-cabinet-and-vanity`. The four new
  titles were Claude Code's placeholders and went live as they were
  (the owner was told before signing in). Open: the clients'
  agreement. **Never unpublish, rename, edit or remove these projects
  or their journeys without the owner asking**; publishing another
  project with a Build Journey changes the home page's section.
- **Changed the same morning at the owner's request ("they are all so
  low quality"; "maybe just unpublish and draft quezon city and
  antipolo for now"; "improve the selection of photos White Coat";
  "suit up same build journey sucks"; then "yes, open the window again
  and add the sink photo"; in a separate Edge window the owner signed
  in to):** "Quezon City Media Cabinet and Vanity" (11:08:59) and
  "Antipolo Residence" (11:09:12 PHT) are UNPUBLISHED: drafts with
  their photos and journeys kept, both addresses answer 404. **56
  projects are published now.** "Suit It Up, Makati" (Publish changes
  11:10:41): a same-corner Before / After (bare boards, finished),
  stages bare corner, fixtures installed, finished corner (also the
  cover), 3 gallery photos. "White Coat Manila, Makati" (11:12:06):
  Before = a trimmed copy of the company's own photo of the empty
  rails, After = the stocked wall straightened onto it; stages bare
  wall, rails installed, stocked; 5 gallery photos (the two original
  company photos and three new ones). "Mandaluyong Residence"
  (11:12:46): one more gallery photo (sink and island); its journey
  unchanged; published last on purpose, so it is still the home
  page's Build Journey. Public list after the six starred:
  Mandaluyong Residence, White Coat Manila, Makati, Suit It Up,
  Makati, Mandaluyong Main Kitchen, then the others. Five published
  projects have a Build Journey.
- **How the new pictures were made (Claude Code's method):** the
  videos are 720 px wide and show still photos with a slow zoom, so
  every frame of a shot (57 to 204) was lined up and averaged on a
  double-size grid. Real detail only; nothing generated. The earlier
  single frames stay in the projects' internal photos, unticked
  (nothing deleted). The company's photo folders (439 pictures) hold
  no better match: one finished photo of the Mandaluyong kitchen, two
  of White Coat Makati, none of the suit shop.
- **Never publish the two drafts again, and never change these
  pictures or journeys, without the owner asking.**
- **Where things are (outside the repository):** the upload copies in
  `Documents\Braunwork website uploads\2026-12-29 before-after`
  (the improved ones in its folder `improved`); the review pages in
  `Documents\Braunwork asset review\before-after` (`index.html` the
  first proposals, `improved.html` the improved pictures).

## New videos and the White Plains folder (2026-12-29, afternoon): twelve DRAFTS saved through the page (13:53–14:08 PHT), then nine of them PUBLISHED at the owner's request (14:25–14:27 PHT); no code or database change

Details: `PROJECT_STATUS.md`, "New videos and the White Plains folder:
twelve drafts"; decisions: `PROJECT_DECISIONS.md`, "New videos and
the White Plains folder: decisions of 2026-12-29".

- **The owner's brief** ("same rules" as the Before and After brief):
  five new videos and one photo folder in `Downloads\Braunwork` (READ
  ONLY). Match them with the published projects; add pictures and a
  same-angle Build Journey where they match; make a project where they
  do not; this time add the video itself as the project's film, and
  add yesterday's videos to yesterday's projects; show the picks first.
  After the first picks: "all photos upscale it so use ai to make the
  quality better". Then "yes, open the window and save all as drafts".
- **Saved as drafts on published projects** (each shows "Published ·
  changes not published yet"; visitors still get the earlier pages,
  compared without a login): **North Susana Residence** (a Build Journey:
  the taped-out wall, the installation, the cover as Turnover, and a
  Before / After of the same wall, whose After is a matching crop of a
  published photo; a 41 s film), **Orient Star, Mitsukoshi BGC** (a
  Build Journey whose Before is two video shots joined onto the
  published photo's view; a 13 s film), **Pomona Booth, MAFBEX** (two
  more gallery photos; the 40 s film the owner chose, the booth only),
  and films only on **Mandaluyong Residence** (15 s), **Mandaluyong Main
  Kitchen** (32 s), **Suit It Up, Makati** (30 s) and **White Coat
  Manila, Makati** (24 s).
- **Three new projects, drafts only:** **"Matcha Mama, White Plains"**
  (the owner confirmed it is a Matcha Mama branch; the title is Claude
  Code's suggestion; 7 pictures from the company's own photos, a Build
  Journey with a counter-aligned Before / After, no film), **"Bicol
  Kitchen, Camarines Sur"** (the owner: a different home from Camarines
  Sur Residence; placeholder title; 6 pictures, three stages, no Before
  / After, a 29 s film) and **"Greenfields Country Club Homes
  Residence"** (placeholder title; 4 progress pictures and a 13 s film;
  **the owner decided it stays a draft** until finished photos arrive;
  its internal status "Ongoing" was read from the video). Films were
  also saved into the two unpublished drafts **Antipolo Residence** and
  **Quezon City Media Cabinet and Vanity**, which stay drafts.
- **Nine PUBLISHED (the owner's "yes, open the window and publish all
  except greenfields"; asked whether that includes the two drafts
  unpublished that morning, the owner chose "Keep them as drafts"; in
  a separate Edge window the owner signed in to, 14:25:59–14:27:12
  PHT):** Pomona Booth, MAFBEX; Orient Star, Mitsukoshi BGC; White Coat
  Manila, Makati; Suit It Up, Makati; Mandaluyong Main Kitchen; Bicol
  Kitchen, Camarines Sur (new, `/portfolio/bicol-kitchen-camarines-sur`);
  North Susana Residence; Matcha Mama, White Plains (new,
  `/portfolio/matcha-mama-white-plains`); Mandaluyong Residence, in that
  order on purpose (Claude Code's choice, told to the owner before the
  sign-in): the last one published leads. **58 projects are published
  now**: the six starred, then these nine in the reverse of that order,
  then the others as before. Nine published projects have a Build
  Journey and eleven a film. **The home page's Build Journey is still
  Mandaluyong Residence.** Greenfields Country Club Homes Residence,
  Antipolo Residence and Quezon City Media Cabinet and Vanity stay
  drafts (their addresses answer 404). **Never unpublish, rename, edit
  or remove these projects, their journeys or films, and never publish
  the three drafts, without the owner asking.** Publishing moves a
  project to the front of the non-starred list, and the newest
  published project with a Build Journey becomes the home page's (tell
  the owner the order first).
- **AI sharpening (new, at the owner's request):** every picked picture
  went through Real-ESRGAN x4plus on this PC (no picture leaves the
  computer). It makes edges crisp and enlarges; nothing is added to or
  removed from a scene; very small printed text (bottle labels, a menu
  board) is the model's estimate. Films are enlarged only. Use it only
  when the owner asks, and never for anything but real company
  pictures.
- **Film uploads are rate-limited:** after ten films in five minutes
  (13:53–13:58 PHT) the eleventh was refused four times with the
  page's general "could not be uploaded" message (13:58–14:03) and was
  accepted at 14:08. The limit, looked up later that day: 10 films in
  10 minutes per person. Pace a batch of films.
- **Where things are (outside the repository):** the pictures in
  `Documents\Braunwork website uploads\2026-12-29 new-videos-ai`
  (the plain ones before the AI in `2026-12-29 new-videos`), the film
  cuts in `2026-12-29 films`, the review page in
  `Documents\Braunwork asset review\new-videos`.
- **Open:** the clients' agreement; the three new titles; the
  Mandaluyong Main Kitchen film still shows the old kitchen with
  household things and two workers from behind; the Orient Star film
  has the company's own two-second shot of installers (faces already
  blurred in the video); North Susana's and Orient Star's After copies
  show once more in their galleries.

## Sharper pictures, film openings and the film in the cover (2026-12-29, late afternoon): eight published projects changed through the page at the owner's request (published 15:36–15:38 PHT); the new film openings of Azure Form and Matcha Mama PUBLISHED at the owner's request (16:32 PHT), which made Matcha Mama's the home page's Build Journey; three further film drafts saved, NOT published; the film now plays inside a project's cover (code only, built and tested on this PC; committed and pushed as `f00c2df` at the owner's request, about 16:18 PHT)

Details: `PROJECT_STATUS.md`, "Sharper pictures, new film openings and
the film inside the cover"; decisions: `PROJECT_DECISIONS.md`, "Film
in the cover, sharper pictures and film openings: decisions of
2026-12-29".

- **The owner's request:** White Coat's stocked-racks photo "should be
  the cover"; "the 4 publish projects we did yesterday, can u ai
  sharpen them? its a little blurry"; the still picture of every film
  "should be the finished product" (the Pomona tile showed a blank
  golden-brown picture); and a question: should the film be the
  project's cover, playing with the mouse over it and pausing on a
  click ("let me know first"). After a review page and two short
  questions: "yes, open the window and build the film cover".
- **Why the film tiles were blank (Claude Code's mistake):** a film's
  still picture is its FIRST FRAME, and the eleven films cut that day
  started on the source video's fade-in. **Lesson: cut a film so that
  it opens on the finished work.** The new cuts open with 1.5 s of the
  project's finished photo (cropped to the film's shape) and a 0.5 s
  dissolve into the company's film from its first clear moment; no
  sound, nothing else changed.
- **Published ("Publish changes", in a separate Edge window the owner
  signed in to), in this order on purpose:** Pomona Booth, MAFBEX
  15:36:53; Orient Star, Mitsukoshi BGC 15:37:11; White Coat Manila,
  Makati 15:37:20; Suit It Up, Makati 15:37:32; Mandaluyong Main
  Kitchen 15:37:38; Bicol Kitchen, Camarines Sur 15:37:44; North
  Susana Residence 15:37:50; Mandaluyong Residence 15:37:59 PHT.
  **White Coat:** the cover is the stocked-racks photo (also Turnover
  and After); all 7 public photos are AI-sharpened versions. **Suit It
  Up, Makati, Mandaluyong Main Kitchen, Mandaluyong Residence:** all 5
  public photos each replaced by sharpened versions in the same
  places; text unchanged. **Pomona, Orient Star, Bicol Kitchen, North
  Susana:** only the film (new opening). The earlier pictures stay in
  each project's internal photos, unticked (nothing deleted); the
  earlier films and photos answer 404 publicly. 58 projects are
  published, 11 with a film, 9 with a Build Journey; the home page's
  Build Journey was still Mandaluyong Residence then (published last;
  since 16:32 PHT it is Matcha Mama's, see below).
- **The Projects list changed by one place:** a project without a
  saved change cannot be published again, so **Matcha Mama, White
  Plains is now the ninth of that day's nine** (it was second); the
  other eight keep their order. The owner was told before the publish.
- **Matcha Mama and Azure Form (drafts at 15:38–15:39, PUBLISHED at
  16:32 PHT):** new film openings on **Matcha Mama** (1:06) and
  **Azure Form Pilates Studio** (0:17; it opens on the studio photo,
  because the cover's sign does not fit an upright film) were first
  saved as drafts only. Claude Code had told the owner that publishing
  would put them "just after yesterday's projects": wrong, and
  corrected before anything was published (a published change goes to
  the very front, and the newest project with a Build Journey becomes
  the home page's). Told so, the owner chose "publish both, because
  azure and matcha mama is the most beautiful projects of braunwork".
  "Publish changes": Azure Form 16:32:07, Matcha Mama 16:32:22 PHT
  (that order was Claude Code's choice: Matcha Mama leads, as in the
  first-screen highlights); photos and text unchanged, the earlier
  films answer 404. **Since then the Projects list after the six
  starred starts Matcha Mama, Azure Form Pilates Studio, Mandaluyong
  Residence, …, and the home page's Build Journey is Matcha Mama's**
  (no longer Mandaluyong Residence's; the first screen's highlights
  are unchanged). Joie's film already opens on the finished shop
  front and was left alone. New openings were also saved into the
  three unpublished drafts (Greenfields, Antipolo Residence, Quezon
  City Media Cabinet and Vanity), which stay drafts.
- **AI sharpening** as in the section above (Real-ESRGAN on this PC, at
  the owner's request, real company pictures only, nothing added or
  removed; tiny printed text is the model's estimate): 22 pictures.
- **The film in the cover (owner-approved design; code only: no
  backend, SQL, stored content or permission changed):** a project
  with a film has NO separate "Watch the film" tile any more. Its
  cover stays the cover photo with a small mark, "Film 0:41"
  (`src/site/CoverFilm.jsx`, used by
  `src/components/PortfolioProjectView.jsx`; styles "A project's film
  inside its cover" in `src/styles/site.css`). With the mouse over the
  cover the film plays inside it, without sound; a click pauses it,
  another plays it on; the mouse away brings the photo back; "Full
  screen" (shown while it plays) opens the existing
  `src/site/FilmViewer.jsx`. On a phone (no mouse) the mark reads
  "Watch the film" and a tap opens the film full screen. Visitors who
  ask for less motion get no play on hover (a click still plays it).
  For 0.6 s after the full-screen view closes, a mouse that still
  rests on the cover does not start the film again (the browser
  reports it as newly arrived); away and back, or a click, plays it.
  **No film is loaded before the visitor asks for it.** A film of
  nearly the cover's shape (4:3) fills the cover; any other (wide,
  square, upright) is shown whole over the darkened photo, never
  cropped (`filmFillsCover` in `src/site/siteLogic.js`: at most 12%
  of the film may be trimmed). A project without a film keeps the
  plain cover that opens the photos. The cover photo of a project
  with a film opens full screen through "View all N photos" or any
  other photo. The admin Preview shows the same, and the Film card's
  sentence says where visitors see it.
- **Film uploads: at most 10 films in 10 minutes per person**
  (`filmUploadMax`, `filmUploadWindowMs` in
  `backend/routes/projects.js`; over it the upload answers 429 and the
  page shows its general message). Pace a batch of films.
- **Tests (2026-12-29):** frontend, shared and tools 522/522; backend
  not run (no backend file changed); browser checks 867/867 in one
  run (Portfolio 154); lint and build pass. The real public
  pages were tried as a visitor at 1440 and 390 px (a wide, a square
  and an upright film; a project without a film).
- **Where things are (outside the repository):** the 22 sharpened
  pictures in `Documents\Braunwork website uploads\2026-12-29
  sharpened`, the new film cuts in `2026-12-29 films\v2`, the review
  page in `Documents\Braunwork asset review\film-cover`.
- **Never change these pictures, covers or films, and never publish
  the three drafts, without the owner asking.** Before any publish,
  tell the owner where the project lands in the list (the very front
  of the projects without a star) and whether the home page's Build
  Journey changes.
- **Not verified:** a real phone, Safari, Firefox; a touch laptop
  (a device with both touch and a mouse counts as having a mouse).

## Third round of new folders, and Build Journeys with two stages or a Before / After alone (P7) (2026-12-29, evening): nine DRAFTS saved through the page (19:17–19:20 PHT), NOTHING published; the "2 or 3" rule built and tested on this PC; its SQL applied on the shared database (2026-12-29, about 20:30 PHT); committed and pushed (`e95743e`, about 20:41 PHT); Irunin West's Before / After saved as a DRAFT (21:08 PHT); nine drafts PUBLISHED at the owner's request (21:28–21:30 PHT), one new project kept as a draft

Details: `PROJECT_STATUS.md`, "Third round of new folders: nine drafts;
Build Journeys with two stages or a Before / After alone (P7)";
decisions: `PROJECT_DECISIONS.md`, "Third round of new folders and the
'2 or 3' Build Journey rule: decisions of 2026-12-29 (evening)".

- **The owner's request** (2026-12-29, about 17:08 PHT; "same rules"
  as the Before and After brief): new project folders in
  `Downloads\Braunwork` (READ ONLY); match the videos with the
  published projects, add pictures, the film and a Build Journey;
  "always upscale the video using ai and the pictures that is
  blurryy"; use the notepads as an add-on to the descriptions (both
  notepads were empty; the owner: "no need"). After the picks page:
  "yes, open the window and save as drafts, build the rule".
- **Saved as drafts on eight published projects** (each shows
  "Published · changes not published yet"; visitors still get the
  earlier pages and the same 58 projects in the same order, checked
  without a login after every save): West Gallery Place Residence (+1
  photo, a description edit), Avida Verge Residence (+2 photos, one
  more sentence), Alabang Residence (one more sentence), Irunin West Residence (+3 photos, one sentence, a 0:30
  film), Central Azucarera de Bais Office Pantry (a 0:29 film), Silang
  Residence (a 0:21 film), Viro Homes Kaia Unit, Worldbex 2026 and Viro
  Homes Sydney Unit, Worldbex 2026 (a 0:14 film each).
- **One new project, draft only:** "Bagong Pag-asa, Quezon City"
  (status Ongoing; 5 pictures of the bare site and a 0:26 film;
  "Draft · not published"). The owner does not know yet what it is:
  its type "commercial installation" and its title are Claude Code's
  placeholders (an internal note on the project says so).
- **Nine PUBLISHED (the owner's "yes, open the window and publish
  all the drafts"; 2026-12-29, 21:28–21:30 PHT; in a separate Edge
  window the owner signed in to; the plan, the order and every
  landing place were told to the owner before the sign-in):**
  "Publish changes" on Alabang Residence 21:28:34 (the name line),
  Central Azucarera de Bais Office Pantry 21:28:56 (film), Viro Homes
  Sydney Unit, Worldbex 2026 21:29:05 (film), Viro Homes Kaia Unit,
  Worldbex 2026 21:29:14 (film), Avida Verge Residence 21:29:28 (8
  photos), West Gallery Place Residence 21:29:42 (2 photos), Silang
  Residence 21:29:54 (film, the name line), Irunin West Residence
  21:30:02 (6 photos, film, the Before / After) and Azure Form
  Pilates Studio 21:30:11 PHT (the name line), in that order on
  purpose (Claude Code's choice: the last one published leads the
  projects without a star). After each one the visitor's answer was
  read without a login: as planned, every picture 200, every film in
  parts and its still. **58 projects are published; 16 have a film,
  10 a Build Journey.** The list after the six starred: Azure Form
  Pilates Studio, Irunin West Residence, Silang Residence, West
  Gallery Place Residence, Avida Verge Residence, Viro Homes Kaia
  Unit, Viro Homes Sydney Unit, then **Matcha Mama (7th before, 14th
  now**; it had no change to publish), then the others as before.
  **The home page's Build Journey is still Matcha Mama's** (Irunin
  West's is a Before / After alone, the first of the new kind on the
  public site: `/portfolio/irunin-west-residence` shows it under
  "Before and after."; looked at as a visitor at 1440 and 390 px).
  The first-screen highlights are unchanged.
- **NOT published, Claude Code's decision, told to the owner before
  the sign-in:** "Bagong Pag-asa, Quezon City" stays a draft although
  the owner said "all": nobody knows yet what it is, so its public
  type would be a guess, and it shows a bare site only (the owner's
  own reason for keeping Greenfields a draft). The three older drafts
  (Greenfields Country Club Homes Residence, Antipolo Residence,
  Quezon City Media Cabinet and Vanity) stay drafts as the owner
  decided. Their addresses answer 404.
- **Never unpublish, rename, edit or remove these projects, their
  films, the Before / After or the name lines, and never publish the
  four drafts, without the owner asking.** Before any publish, CHECK
  and tell the owner where each project lands and whether the home
  page's Build Journey changes.
- **Decided by the owner:** the title stays "Irunin West" (the
  company's file says "Iruhin West"). **Films:** every film of this
  round was enlarged frame by frame with an AI model on this PC
  (Real-ESRGAN's compact model; nothing leaves the computer; nothing
  added or removed), 14 to 30 s, each opening on the finished work.
  Pictures taken from video were stacked from every frame of their
  shot and AI-sharpened; pictures that were already sharp went up as
  they are.
- **Name lines (owner, 2026-12-29):** asked whether projects of
  well-known clients may carry their names, the owner answered "they
  are ok since all of this is posted on the instagram account
  already". Three such sentences were saved as drafts and are
  PUBLISHED since 21:28–21:30 PHT at the owner's request, each in
  its project's description: "The home of Alex Gonzaga." (Alabang
  Residence), "The home of Joyce Pring." (Silang Residence; the owner
  confirmed that spelling, the company's folder spells the name with
  an S) and "The studio of Sam Pinto Semerad." (Azure Form Pilates
  Studio; the owner confirmed she owns it). The wording and the place
  of each sentence were Claude Code's choices. Titles stay by place
  and locations at city level. A name line goes in only with facts
  and a spelling the owner confirmed, and is written in this public
  repository only once it is published on the website. Never add,
  change or remove one without the owner asking.
- **Held:** West Gallery Place's Build Journey (no usable bare-room
  picture).
- **Irunin West's Before / After, saved as a DRAFT (2026-12-29,
  21:08 PHT, the owner's "then open the window"; in a separate Edge
  window the owner signed in to):** two pictures uploaded on the
  Build Journey card, the sentence "The kitchen corner, from bare
  plastered walls to the finished cabinets.", the switch on (a pair
  alone: the first journey of the new kind on the live system). The
  draft has 6 pictures now; visitors still get the earlier page and
  the same 58 projects (checked without a login). The Preview shows
  it under "Before and after.". Not published: never publish it
  without the owner asking. The Before is the video's "From this" shot with the
  burnt-in caption filled from the three frames of the same shot
  that show the bare photo before the caption is typed in (real
  pixels, nothing generated), the After a matching crop of the
  finished-kitchen photo already in the draft (so that photo shows
  once more, as its crop, in the draft's gallery).
- **Where things are (outside the repository):** the upload copies in
  `Documents\Braunwork website uploads\2026-12-29 round3`, the review
  page in `Documents\Braunwork asset review\round3`.

**The "2 or 3" rule (P7).** The owner asked whether a Build Journey
really needs three stages "or an option to do 2 or 3", then: "build
the rule".

- **Rules now** (`shared/projectWebsiteSpec.js`; they replace the
  "true only while plan, site and turnover each have a photo" of the
  P4 section): `shown` may be true with a Before and After photo, or
  with a photo for at least two of Bare shell, Build-out and Turnover
  (`projectJourneyCanShow`, `projectJourneyMinStages`). A place
  without a photo is left out: `projectJourneyShown` hands out only
  the stages that have one (numbered in their order) and the pair.
  `projectJourneyComplete` = on with all three stages.
- **Public:** a project's page shows what there is; a Before / After
  alone stands at full width under "Before and after." with its own
  sentence (`journeyIntro` in `src/site/journey.js`). **The home
  page's Build Journey takes only a complete journey** (the newest
  published project that is on with all three stages:
  `featuredJourneyProject`), so it stays Matcha Mama's until such a
  project is published.
- **The card on a project's Website tab:** the switch can be turned
  on as soon as there is enough to show; one line under it says what
  visitors will see and whether the journey can be the home page's
  (`journeyStatus`, `journeyStatusLine` in
  `src/admin/projectWebsite.js`). Nothing else on the card changed.
- **Website Management:** only its Build Journey information card
  changed, at the owner's word ("yes do all three", 2026-12-29, about
  21:15 PHT): its two sentences now end "switched on with all three
  stages" (`WebsiteJourneyInfo` in `src/admin/WebsiteManagement.jsx`;
  staff-only text). Nothing else there was touched.
- **The shared database has P7 since 2026-12-29 (about 20:30 PHT)**,
  so such a journey can be saved on the live system. A database
  without it (the local baseline has none of P3 to P7) refuses a
  journey switched on with fewer than three stages (23514) and the
  backend answers 400 `JOURNEY_NOT_READY` with a plain message;
  everything else saves as before. No such journey is saved yet.
- **SQL (approved by the owner and applied on the shared database
  on 2026-12-29, so both files are final now, like the P5 files:
  never edit them; the rollback has never run there and needs its own
  approval; the header inside still reads "PROPOSED / NOT APPROVED":
  they were applied exactly as pinned, so that text stays; a later
  change of the rules needs a new, separately reviewed and approved
  migration):** `backend/sql/p7_project_journey_two.sql` (SHA-256
  `b7a42f3c0ba973952fb449245b4e014241b3b723b38539f7c93232b6b8d7032f`,
  final `COMMIT` on line 454) and
  `p7_project_journey_two_rollback.sql` (`936a034a…2485ae7f836`). It
  replaces the text of the same ONE function,
  `braunwork_private.project_website_stamp()` (P5 text md5
  `7909b7ea…`, P7 text `43762c13…`): exactly one condition and two
  comment lines differ. No table, row, policy, grant or role; still
  SECURITY INVOKER with an empty search path; every stored journey
  stays valid. It runs only on the exact P5 text, holds the two
  project website tables against writes while it runs, tests the new
  function on a temporary table inside its own transaction (34
  cases, 14 accepted) and compares everything around the function
  before and after. The rollback puts the P5 text back, refuses while
  a draft or published copy has a journey on with fewer than three
  stages, and must run before a P5 rollback.
  `shared/projectJourneyTwoSql.test.js` compares the SQL with the
  rules file.
- **Runner:** P38
  (readiness, the existing checks, dry run) and P39 (`COMMIT`, a look
  from outside, the existing checks and the journey checks, rolled
  back), `--from=P38`; `tools/shared-db/sql/journey_two_snapshot.sql`,
  `verify_journey_two.sql` (14 expected refusals);
  `LOCAL_EXPECTED.afterJourneyTwo` `9c92409c…f0bd9de2fb` (3 export
  lines replaced by 5).
- **Shared stage, 2026-12-29, 20:28–20:31 PHT: PASS** (`--from=P38`
  in a console window the owner typed into; asked with the script
  explained, the owner answered "yes, open the window and run the
  database change" and pasted the connection string). P0: same
  database as after W7 (`2e34b285…ae79b87a`), backup saved (33
  tables). P38: readiness as expected (the P5 text, 63 drafts, 58
  published copies, no journey that the rollback would refuse), the
  existing checks, dry run 0 errors, `ROLLBACK` (1.5 s), everything
  unchanged. P39: `COMMIT` at about 20:30:02 PHT (1.6 s); only the
  text of the one function differs (md5 `43762c13…`; owner, rights
  and settings as before); every other function, table, role,
  membership and right and all 33 tables' rows unchanged; the
  existing checks and the journey checks (exactly the 14 expected
  refusals) passed and were rolled back; 3 export lines replaced by
  5; roles export unchanged. Shared structure after P7:
  `45e042ce…2834e0608` (differs from the rehearsed `9c92409c…` in the
  same two known lines, compared line by line). Through the owner's
  running backend right after: the public list answers with the same
  58 projects in the same order, the admin routes 401. A second run
  is refused by the readiness check and needs the owner's new
  approval anyway. Docker Desktop was started for the run and stopped
  after it.
- **Rehearsals (throwaway containers, fake data; need Docker
  Desktop):** bring `bw-rehearsal-db` to the W7 state (the runner
  through P37), then `node tools/projects-sql/rehearse-p7.mjs` (50
  checks; it compares the database with the shared rules on 31,250
  journeys; leaves P7 rolled back), `node
  tools/projects-sql/stack-check-p7.mjs` (29 checks: the real routes
  and store through PostgREST, before and after P7) and the runner
  with `--rehearsal --auto-go --from=P38 [--backup]`. Remove the
  container and network after.
- **Tests (2026-12-29, evening):** frontend, shared and tools 534/534
  (frontend and shared 389, tools 145); backend 534/534; browser
  checks 881/881 in one run (all ten suites; Portfolio 168, was 154); lint and build pass; rehearsal 50/50, stack
  check 29/29 and every runner phase as expected (run by a helper
  agent; Claude Code read the run logs and checked the pins).
- **Not verified:** a two-stage journey on the live system (a Before
  / After alone is published);
  a real phone, Safari, Firefox.

## Year in review and a team event (W8): a page of the years with their recap films, and an event chapter on the team's page — built and tested on this PC (2026-12-30, morning) as a preview; SQL applied on the shared database (2026-12-30, about 08:26 PHT); the Year in review page made richer, with motion, that morning; committed and pushed that morning at the owner's request; nothing uploaded, nothing published

Details: `PROJECT_STATUS.md`, "Year in review and a team event (W8)";
decisions: `PROJECT_DECISIONS.md`, "Year in review and a team event
(W8): decisions of 2026-12-30".

- **Why:** the owner asked whether a new-year recap belongs on the
  public website and whether all pictures of the team-building day
  should go up, with the company's year-end captions (2023 to 2025)
  and the team-building caption. Decided with the owner: a page of
  its own (not a switch inside Projects), "editable in website
  management", and "raise the limit because i think the picturrs on
  the meet the teama folder all represents good trust build". Asked
  whether to build it on this PC as a preview, the owner answered
  "do it". That covers building and testing here and on throwaway
  containers only. The run on the shared database came with the
  owner's separate "yes, open the window and run the database
  change" (see "Shared stage" below). **No upload and no publish were
  asked.** The commit and the push came with the owner's "yes, commit
  to arvin and push it" that morning, after the redesign.
- **What exists (public):** `/about/year-in-review`
  (`src/pages/YearInReview.jsx`, route in `src/main.jsx`): one
  chapter per year, the newest first: the year in large type, the
  company's message, and the recap film in a frame of the film's own
  shape that plays full screen after a click (`FilmViewer`, kind
  "Recap", always without sound). A year without a film shows its
  message alone. Reached by a quiet band on the About page between
  the core values and the team (`YearsBand` in `src/pages/About.jsx`,
  class `bw-years-link`) and a small link on `/portfolio` ("Year in
  review →"); both show only while a year is published. The team's
  page `/about/team` has a chapter "Team event" (`TeamEvent` in
  `src/pages/TeamPage.jsx`, `#event`): its title and lines, the first
  twelve pictures (`teamEventFirst`), a button "Show all N
  photographs" for the rest, and its own full-screen view. A large
  set stands smaller (`denseRowRule` in `src/site/detailPages.js`:
  three landscape pictures to a row on a wide screen, two on a
  phone; numbers only under the pictures, the descriptions stay for
  screen readers and the full-screen view). Logic in
  `src/site/siteLogic.js` (`yearRecapsOf`, `yearSpan`, `teamEventOf`,
  `paragraphsOf`); addresses in `detailPages.js` (`yearsPath`,
  `yearAnchor`); styles at the end of `src/styles/site.css` ("Year in
  review and the team event").
- **Made richer the same morning** (the owner: "improve the design
  of the year in review make it more professional, add motion
  graphic, and stuff it is too simple"; code only: the page, its
  styles in `site.css` and its browser checks; no rule, backend, SQL
  or stored content changed, Website Management untouched). The
  opening shows the years on one drawn line, each with the still
  picture of its recap, whole (`.yr-nav`). A slim bar under the top
  bar names the year in view and its place ("01 / 03"; `.yr-bar`,
  wide screens only; it takes no room and sits at the measured
  height of the top bar, `--hdh`). A chapter's digits rise one after
  another, its lines draw, and the year stands once more as a large
  outline at the chapter's lower edge and drifts with the scrolling
  (`--p`, set per chapter by one scroll listener in the page).
  **The recap plays inside its frame, without sound, while most of
  the frame is on screen** (`RecapFrame`: the player is added only
  shortly before the frame comes into view; it stops when the frame
  leaves, with "Pause" under the frame, and while a recap is open
  full screen; a click on the frame still opens it full screen,
  whole). Under the frame: the year, Pause / Play, a fine line of
  progress and the time (`filmClock` in `siteLogic.js`). A fine gold
  line stands behind the frame, up and to its left, so nothing
  passes the column's end. A visitor who asks for less motion or to
  save data gets the still picture with a play mark and nothing
  that moves (every moving rule hangs on `.mo24`). Keep it so:
  nothing on this page plays with sound, and nothing plays by itself
  for those visitors. A recap's frame is at most 66% of the window's
  height, so a chapter fits a 1366 × 768 screen.
- **Rules** (`shared/websiteContentSpec.js`, all optional):
  `about.team_event_title` (one line, up to 80) and
  `about.team_event_text` (up to 500, several lines);
  `photos.about_team_event` (0 to 100 photo spots:
  `websiteTeamEventPhotos`); `photos.year_recaps` (0 to 12 entries:
  `websiteYearRecaps`, each `{ year (4 characters), text (0–600),
  video }`; the forms and the public page accept a year only as four
  digits, 19xx or 20xx, and each year once). The Photos document's
  size limit is 98304 bytes (was 65536). It is still ONE Photos
  document: the event's pictures and the years are saved, previewed
  and published with every section's photos.
- **Website Management (added at the owner's request; nothing else
  there was restyled and no admin style changed):** About → "Team
  event" (title, lines, and one card for its pictures: several files
  at once, a description and the part to keep in view per picture,
  Earlier / Later / Remove) and About → "Year in review" ("Add
  year", then year, message, "Upload recap video", Earlier / Later /
  Remove). `galleryBlock`, `yearsBlock` in
  `src/admin/websiteSections.js`; `isYearList`, `yearShape` in
  `src/admin/websiteManagement.js`; `GalleryPicture`,
  `YearRecapsEditor` in `src/admin/WebsiteVisual.jsx`.
- **Backend:** `POST /api/admin/website/videos?kind=recap` saves with
  the fixed profile `WEBSITE_RECAP_VIDEO` in
  `backend/services/websiteVideos.js`: WITHOUT sound, up to 120 s, at
  most 1280 px tall, the still picture taken 4 s in (a recap opens on
  a title card). `kind` may be `review` or `recap`; anything else is
  refused with 400. Served by the existing public video route only
  while the published Photos document names the video.
- **No switch.** A database without W8 (the local baseline) refuses
  a save that uses a new field, with a plain message
  (`laterFieldsRefusal`); everything else saves. **The shared
  database has W8 since 2026-12-30 (about 08:26 PHT)**, so a team
  event and years can be saved on the live system. The public parts
  show nothing until such content is published.
- **SQL (approved by the owner and applied on the shared database
  on 2026-12-30, so both files are final now, like the W7 files:
  never edit or regenerate them, and never change `w8-inputs.json`;
  the rollback has never run there and needs its own approval; the
  header inside still reads "PROPOSED / NOT APPROVED": they were
  applied exactly as pinned, so that text stays):**
  `backend/sql/w8_website_years_team_event.sql` (SHA-256
  `cd552c3af4a5006ef6584d9b8d28a901706193aa6a10f05e8380d3ffb7c0a6d1`,
  final `COMMIT` on line 1070) and its rollback (`5018e0f5…0b50427`),
  generated by `node tools/website-sql/build-w8.mjs` from
  `tools/website-sql/w8-inputs.json`. Same three objects as W4 to W7
  (the CHECK constraint `website_versions_fields_check`, the
  validator md5 `060d62ee…` → `bc3372c0…`, `website_save_draft`
  `09e9b7c9…` → `ca3206c4…`), no stored row, no table, no grant
  (the same temporary membership and CREATE right as W7, removed in
  the same transaction); it runs only on the exact W7 state. The
  rollback refuses while a stored version uses a new field or a
  Photos version is above 65536 bytes. A later change of the rules
  makes `build-w8.test.mjs` fail on purpose: it needs a new,
  separately reviewed and approved migration.
- **Runner:** P40/P41 (`--from=P40`);
  `tools/shared-db/sql/w8_snapshot.sql`, `verify_w8.sql` (18
  accepted, 27 expected refusals); `LOCAL_EXPECTED.afterW8`
  `03ac7598…dfdbe5` (9 export lines replaced by 9).
- **Shared stage, 2026-12-30, 08:24–08:27 PHT: PASS** (`--from=P40`
  in a console window the owner typed into; asked with the script
  explained, the owner answered "yes, open the window and run the
  database change" and pasted the connection string). P0: same
  database as after P7 (`45e042ce…2834e0608`), backup saved (33
  tables). P40: readiness and the existing checks as expected; dry
  run 0 errors, `ROLLBACK` (2.3 s), everything unchanged. P41:
  `COMMIT` at about 08:26 PHT (2.3 s); only the rule (the four new
  names) and the text of the two functions differ (md5 `bc3372c0…`,
  `ca3206c4…`; owner, rights and settings as before); every other
  function, table, role, membership and right, the nine published
  documents and all rows unchanged; the existing checks passed and
  were rolled back; the W8 rules asked read-only: 18 accepted and
  the 27 expected refusals, as in the rehearsal; 9 export lines
  replaced by 9; roles export unchanged. Shared structure after W8:
  `9a08991c…6a6d871f7` (differs from the rehearsed `03ac7598…` in
  the same two known lines, compared line by line). The owner's
  backend was not running, so nothing was asked through it. A second
  run is refused by the readiness check and needs the owner's new
  approval anyway. Docker Desktop was started for the run and
  stopped after it.
- **Rehearsals (throwaway containers, fake data; need Docker
  Desktop):** bring `bw-rehearsal-db` to the P7 state (the runner
  through P39), then `node tools/website-sql/stack-check-w8.mjs
  before` (35 checks), `node tools/website-sql/rehearse-w8.mjs` (194
  checks; leaves W8 applied and used), `node
  tools/website-sql/stack-check-w8.mjs after` (85 checks) and the
  runner with `--rehearsal --auto-go --from=P40 [--backup]` on a
  container without W8. Remove the container and network after.
- **Tests (2026-12-30):** frontend and shared 394/394; tools
  158/158; backend 536/536; browser checks 915/915 in one run (all ten suites; Website
  397), then two more checks for the all-projects link: Website
  399/399 alone; after the redesign of that morning frontend and
  shared 395/395, Website 408/408 alone, then all ten suites in one
  run 926/926; lint and build pass; rehearsal 194/194 and stack checks 35/35
  and 85/85 and every runner phase as expected (run by a helper
  agent; Claude Code checked the pins and reran the unit tests).
- **Prepared for the owner, outside the repository (nothing
  uploaded):** silent copies of the three recap videos in
  `Documents\Braunwork website uploads\2026-12-30 year-recaps` (2024:
  the black bars trimmed and the first 2 s of the logo card cut, so
  its still picture is its title card); all three pass the website's
  own cleaning (1.3, 2.9 and 4.5 MB). A pick page of the 95
  team-building pictures in `Documents\Braunwork asset
  review\team-building-2026` (Claude Code's suggestion: keep 68, the
  best twelve first; the owner decides; picture 14, the speaker at
  the laptop, is the fourth of the twelve at the owner's "add 14 on
  the first 12", the picture of the place alone moved to thirteenth).
- **Before anything goes up (content rules):** the owner's word, and
  the SQL on the shared database first. Nearly every team-building
  picture shows a readable name sticker: each is blanked on a copy
  before upload (never upload a team picture with a readable name).
  The day included people of a partner firm and partners: the owner
  decides whether they appear and whether the firm is named. The
  recap films go up without sound (their sound is most likely music
  the company does not own). The year messages and the event's lines
  are the company's words, shortened only with the owner's approval.
  Uploads of that many pictures are paced (60 photo uploads in 10
  minutes per person).
- **Not verified:** saving, previewing or publishing a team event
  or a year on the live system; the upload route with a real recap
  through the signed-in page; a real phone, Safari, Firefox; a
  production host (`ffmpeg`).

## Security requirements

Always validate input on the backend, enforce auth and permissions, keep
public and private APIs separate, keep Storage private, sanitize HTML, review
grants/RLS, and return safe error messages. Never expose the service-role key
in frontend code, trust frontend permissions or user-supplied actor IDs, make
attachments public, disable authorization to fix a bug, or read/paste `.env`
contents. Never log passwords, access/refresh tokens, OAuth secrets, full
email bodies, or confidential customer data (log error codes only).

## Public website design

Premium, photography-driven, dark. **Since 2026-12-23 the public website
is the owner's approved "round 27" design** ("yes this is the one, build
it"): neutral charcoal grounds, Braunwork's dusty rose-clay as the brand
colour, a touch of muted gold for the smallest things (labels, fine
lines), Marcellus headings, Manrope body. Details: `PROJECT_STATUS.md`,
"Public website rebuilt in the approved dark design". Since 2026-12-26 the
Dashboard, Inquiry Management, Project Management, Customer Management,
the sign-in page and the sidebar of every admin page use this dark look
too (see "Admin pages made calm and dark"); the content of Website
Management and Settings keeps the earlier warm ivory and bronze look
("Contemporary Luxury", approved 2026-11-27; previews and the A/B/C
concepts in `docs/design-concepts/`).
- The owner's standing wishes (2026-12-23): no gradients as decoration
  ("looks ai made"; a dark veil that keeps text readable over a photo is
  fine), no brown grounds and no orange-leaning clay, quiet motion, little
  text at rest, nothing that looks clickable and does nothing, no hollow
  space, the About page calm, and never the line "C.A.R.E. as our CORE".
  After the first look at the built site (same day): photos end with the
  page's column, never cut off at the right edge of the window (the
  Projects row shows two whole pictures; on a phone the next one may
  peek), and a big photo behind a section fades out at its top and bottom
  so it blends into the page.
- How it is built: every public page sits in one wrapper,
  `<div class="bw-site js …">` (`src/layouts/MainLayout.jsx`): `s1 q1 w1`
  home, `ab w1` the About page, `work` a project page; `js` switches the
  parts that wait to come in, `mo24` the motion (left out for visitors who
  ask for less motion). The admin's pictures of the sections use the same
  wrapper without `js` (`pictureClass()`), so nothing waits or moves
  there. `src/styles/site.css` hangs on these classes: its middle part came
  from the approved mockup's style sheets and is ordinary source now (read
  a class from the bottom up, later rules refine earlier ones); edit it
  like any other file.
- **A part is hidden with `data-hidden`, not `hidden`**: Tailwind's own
  `[hidden]` rule is `!important` inside a layer and beats every rule of
  `site.css`, and several parts must stay in the layout while hidden.
- The small label above a section is the word in the top bar
  (`src/site/navItems.js`), so the stored `label` fields, Home's
  `hero_kicker` and `hero_side`, Reviews' `intro` and
  `core_values_title` are not shown (Website Management says so beside
  each). The four further services show sample photos chosen by
  name (`furtherServicePhotoKey`) until a photo is published for them:
  since 2026-12-24 each has its own photo place in Website Management
  (Services → Other services), which the shared database accepts
  since W4 was applied that morning (see "Website more pictures
  (W4)").
- Several pictures (since 2026-12-24, the owner's "2. add yup! just
  make it look professional as usual!"; for services and the team
  changed by the owner's brief of 2026-12-25, "Services & Materials
  Redesign … Meet the Team Storytelling"): a service tile shows one
  picture and "N photos" and leads to the service's own page; the About
  page's team part leads to `/about/team`; a material close-up keeps its
  one frame on the home page (another click shows the next picture) and
  its group has a page too. **The pages of their own are clean, level
  and premium** (owner, 2026-12-25, night: the first layout, photos in
  their own shapes left and right in turn, "does not work for me, it
  should be clean professional and premium looking"; never bring that
  zig-zag back): the title and words on the left beside the first photo
  in a fixed upright frame (4:5, framed on its part to keep in view);
  the further photos in level rows that fill the column, in their order,
  each whole, the photos of a row at one height (`photoRows` and
  `rowRule` in `src/site/detailPages.js`; a row that would pass 720 px
  or the window's height is made narrower instead of cropping; a photo
  that would be a sliver beside another stands alone; on a phone mostly
  one per row); numbered captions under them; the team's group photo
  across the column; a material's chapter with its words on the left
  and its photos from column 7, like the lists. After the photos a
  service's page shows only that service (owner, 2026-12-25: no
  materials, no projects, "just stick to what is cliekd"): the next
  service (its outline number, name, words and "See the service")
  beside a level row of two or three of its first photos in their
  order, each whole and large (`lookPick`: a photo that would make the
  row low is passed over for a later one; one photo only when the
  service has one; "+N photos" on the last; on a phone a sideways row),
  then the other services as picture cards (`PictureCards` in
  `src/site/DetailParts.jsx`, `cardColumns`: three to a row for five
  or six cards, so each stays large; a 4:5 photo, the name, a fine line with the number and
  the count; on hover the service's words rise over the photo; on a
  phone a sideways row). A material group's page ends with the other
  groups as the same cards (a group without a photo shows its number
  and the names of its options in the frame). Not the Projects page's design. No
  gallery strip on the home page, no autoplay. Only a service's opening
  photo (and the team's group photo on a short window) is trimmed at its
  edges; full screen shows every photo whole, in one fixed frame
  (see "Asset integration", "Full-screen view"). The six home tiles share
  one upright frame (4:5) in level rows (no stepped middle column, no
  tile moved up into another's room).
- Build Journey (back since 2026-12-23, the owner's request; it had been
  left out of the rebuild without asking): see "Build Journey (P3)". It
  has no before/after while it shows samples (owner, mockup phase:
  "before and after should only be applicable if there is any").
- Materials: a group opens with a click and closes with the next one
  (owner, 2026-12-23: "collapseable and uncollapseable"; plus while
  closed, minus while open). Every item in a list is a button; it opens that material's
  close-up on the board when one exists and offers "Ask about this
  material" (the inquiry form with the material filled in).
- Big photos behind a section: Process, Reviews and Contact each show
  their photo spot from Website Management behind the content (Reviews
  since 2026-12-23: `.bw-backdrop` in `Testimonials.jsx`, under a dark
  veil; only the cards move). The fade is the page's ground colour laid
  over the photo (`--fade`, `.scene::before`), not a mask: a mask left a
  hairline of photo while the photo moves. These three sections share the
  page's ground (`--bg`) so nothing steps where they meet. The owner first
  liked the sunlit wood floor from the kickoff video behind the reviews,
  then decided (2026-12-23, 18:01 PHT) to keep the photo the spot shows
  now, the sample living room: nothing was uploaded. On 2026-12-28
  (18:45 PHT) the spot got the living room of Two Roxas Triangle
  Residence, chosen by the owner from four proposals and published
  through Website Management together with a new order of the four
  reviews (the three longer ones first, "Sooo good!✨" last; no review
  reworded). **Since 23:26 PHT that night the spot shows the
  living-room wall unit with open shelves of Alabang Residence**, the
  owner's choice from three proposals ("yes, use the living-room
  shelves and publish it"; the photo is 1024 px, a little softer
  behind the veil than the 1500 px one before it); upload copies in
  `Documents\Braunwork website uploads\2026-12-28 reviews`. **Never
  remove or replace it, and never
  reorder, hide, add or reword a review, without the owner asking.** Any
  other picture goes in through the Reviews photo spot, never into the
  code. Details: `PROJECT_STATUS.md`, "Reviews section: a real project
  photo behind the reviews and a new order".
- The tab icon (`public/favicon.png`, `public/apple-touch-icon.png`) is
  the two arches cut from the real logo file, colours unchanged; a cut,
  not an official icon, so it needs the company's approval too.
- The light logo on the dark pages
  (`src/assets/brand/braunwork-logo-on-dark.png`) is a recolour made for
  this design (same shape, lettering turned light), not an official file:
  it needs the company's approval or an official light logo. The original
  `braunwork-logo.png` is unchanged.
- The wordmark in the footer (since 2026-12-24, the owner's request:
  "add this cool logo somewhere on the website as well"; where it goes
  was Claude Code's choice): the owner's file is
  `src/assets/brand/corporate-wordmark.jpg` (black on white, kept
  unchanged); the footer shows `corporate-wordmark-on-dark.png`, the
  same shapes with the lettering turned light (each pixel's darkness
  became its opacity; nothing redrawn), as the sign-off of every page
  between the lists and the last line (`.sign` in
  `src/components/Footer.jsx`). **The file spells the name "BROWNWORK
  BUILDERS CORPORATION"**, while the logo, the domain and the rest of
  the site say "Braunwork" (the spelling the owner confirmed on
  2026-12-13). Asked whether that spelling is intended for this
  wordmark, the owner answered "yes proceed" (2026-12-24): it stays
  as the file has it, and the site's own texts stay "Braunwork". Never
  change the lettering of a logo: a different spelling needs a new
  file from the company.
- Type: editorial serif for selected headings, clean sans for body, strong
  hierarchy, nothing tiny.
- Layout: strong alignment, large imagery, varied sections (not identical
  card grids), subtle hover and transitions.
- Responsive for desktop, laptop, tablet, mobile; adapt layout rather than
  shrink it; no horizontal overflow. Admin must stay usable on small screens.
- Content honesty: never invent company claims, services, timelines, project
  names, reviews, ratings, or statistics. Never present stock or generated
  images as Braunwork work. Use the real logo; do not redesign it. Stock
  photos live in `src/assets/photos/`, are registered in
  `src/data/sitePhotos.js` with `sample: true`, and must always show
  `SampleTag`; replace them with approved Braunwork photos before launch.
- Design reference image: not in the repo. If needed, ask the user to put it
  in `docs/`.

## Git

Do not commit, push, merge, switch branches, or discard changes unless the
user explicitly asks. Work stays on branch `arvin`. Preserve unrelated
uncommitted changes.

## Definition of done

Run the relevant tests, lint, and build; review the actual diff; report
failures honestly. Update `PROJECT_STATUS.md` (and other docs if affected)
only for work that is implemented and verified.

## Known risks and open issues

1. **Duplicate inquiries on retry / confirmation retries:** fixed in code
   (Migration A + L7: idempotent submit, queued confirmations, background
   worker). Migration A is on the shared DB (found applied on 2026-12-12,
   see "SQL migrations"), so the updated backend can run against it. The
   one confirmation job there was read on 2026-12-16 (22:07 PHT, read-only,
   through the signed-in inquiry page): status `sent` on 2026-11-28 at
   13:40:55 PHT, 1 attempt, for the inquiry "Email Test" (`fd30450b-…`,
   received 13:09 PHT that day) to a real address. Final: the database
   never hands out a `sent` job again; the daily purge removes its record
   about 90 days after sending. Who ran the backend that sent it is
   unknown. Since 2026-12-16 the owner's backend runs the worker with the
   testing mailbox linked; since 2026-12-17 (22:55 PHT, step 9) it sends
   through Resend from `inquiries@mail.braunwork.com` instead, and the
   company Gmail address gets a notice. Every new public inquiry gets one
   automatic confirmation email within about a minute (by design): never
   submit the form with a real person's address unless they should get it.
2. Confirmation emails passed a real Gmail test (one email, reference found
   in Sent). The staff-reply delivery check is tested with mocks only; staff
   replies that were already `uncertain` before the reference line existed
   must be checked by hand.
3. The worker logs `mailbox NOT_CONNECTED` on every run while no mailbox is
   connected (codes only; just noise).
4. The company "new inquiry" notification email is not implemented.
4a. **Staff invitations failed on the live system (found 2026-12-15;
   FIXED 2026-12-17, about 00:36 PHT):** Supabase Auth now sends
   through a company Resend account (signed up with
   `braunworkbuilderscorp@gmail.com`; the older GitHub-login Resend
   account is no longer used) from `noreply@mail.braunwork.com`
   ("Braunwork Builders Corporation"); the domain `mail.braunwork.com`
   is verified in Resend, its DNS records added by Resend's Cloudflare
   "Auto configure" and approved by the owner in their own login (only
   under `mail.braunwork.com`; on `braunwork.com` itself only the
   DMARC TXT `_dmarc` = `v=DMARC1; p=none;`, added by the owner on
   2026-12-17 and checked from outside).
   The owner entered the new Resend key in Supabase's SMTP settings
   themselves. A test invitation ("Test Staff (verification)", role
   Staff, no inquiry access, an address of the owner's choosing)
   arrived, the account was set up and signed in; Activity names the
   owner as the inviter and System shows the attempt accepted. A
   branded "Invite user" template is in `docs/email-templates/` (the
   owner pastes it into the Supabase dashboard; its logo is a
   commit-pinned GitHub address until the site is hosted). Details:
   `PROJECT_STATUS.md`, "Staff invitations work again". Earlier
   record: `POST /api/admin/staff` answered 503 because Supabase Auth answered
   the invitation with HTTP 500 (it cannot send the email). No account
   is created. Cause (owner's dashboard screenshots, 2026-12-15):
   custom SMTP is on and uses Resend's shared test sender
   `onboarding@resend.dev`, which delivers only to the Resend account
   owner's own address. No new staff member can be invited at any
   other address until the sender is changed (a verified company
   domain in Resend, or another sending account); the owner decides
   and enters the secret. **Since 2026-12-16 (23:55 PHT) the company
   owns `braunwork.com`** (Cloudflare Registrar, registrant
   Organization Braunwork Builders Corporation, account on
   `braunworkbuilderscorp@gmail.com`, a second Super Administrator
   (the owner's own login) invited 2026-12-17, auto-renew on, DNS at
   Cloudflare, expires 2027-12-16; `PROJECT_STATUS.md`, "Company
   domain `braunwork.com` registered"), so the domain for a verified
   Resend sender exists (set up 2026-12-17, see above). Never change its
   DNS, Email Routing or registrant details yourself: the owner does
   that in their own Cloudflare login, guided step by step. The backend log line for a
   failed staff action carries `code`, and since 2026-12-15 also
   `status` and `type` (never the message). Do not copy from the
   backend's terminal with Ctrl+C: it stops the backend.
5. No Google Secret Manager provider → Gmail cannot run in production.
6. No attachment malware scanning.
7. Rate limiters are in-memory, per instance.
8. Public content (reviews, services copy) not yet verified with the company;
   the page sections still use labelled sample stock photos, except
   Services and Materials since 2026-12-24 (company pictures; the
   clients' agreement and the material names not confirmed) and the
   About page's top picture and the Contact background since
   2026-12-25 (a Joie picture and a service kitchen) and the Reviews
   background since 2026-12-28 (a published project's living room); the
   Portfolio has one real project since 2026-12-15 (since 2026-12-25
   the company's original photos, the client's agreement not confirmed);
   `src/data/projects.js` is empty. The Home video (since 2026-12-24
   a cut from the company's day-two reel: empty rooms, nobody in view;
   uploaded through Website Management, kept in private Storage, not
   in the repository) plays on this PC's development site only
   (nothing is deployed). The Process video (since 2026-12-24, 18:05
   PHT, a cut of the kickoff footage showing the team, who agree to
   appear) likewise. Three more projects are published since
   2026-12-24 (18:55 PHT), two more residences since 2026-12-25
   (14:12 PHT) and 48 more matched projects since that afternoon
   (15:04 PHT), each at the owner's request; the clients' agreement
   is not confirmed.
9. All commits up to `3f6b090` (Gmail work, Migration A support, redesign,
   Reconnect Gmail, W1, offline session tool, docs; the 2026-12-09 push
   moved `origin/arvin` from `958471f`, the roadmap documentation alignment,
   to `3f6b090` with `be4a26e`, `84d4c8a`, `5f29a39` and `3f6b090`) are
   pushed to `origin/arvin` (verified 2026-12-09: local and remote at
   `3f6b090a20145ee28b8661ef3daab564099003bd`, 0 ahead, 0 behind, working
   tree clean after the push). Later commits `01aff2e` and `c8464e6` (HEAD);
   the local tracking ref `origin/arvin` showed `c8464e6`, 0 ahead / 0
   behind, as of the last fetch or push (about 18:48 PHT, 2026-12-09); the
   remote itself was not re-checked (UNVERIFIED). Since then (2026-12-10
   to 2026-12-12) the W1 work was committed locally: `bc50f49`, `136b4fd`,
   `7cc9348`, `fd2fc0a`, `7f1c610`, `636f812`, `98308e4`, `e9a75b5`,
   `17a92aa`, `e2aa00e`, `80a834a`, `444b777`, `aede811`, `06ddb8a` and
   the documentation commit that records the shared stage. The push was
   held back on purpose until the last-admin fix (item 11) was applied on
   the shared database, because these commits describe that weakness and
   the repository is public. **The hold was released on 2026-12-12** (the
   fix is live there) and these 15 commits were pushed under the owner's
   authorization of 2026-12-11 (verified 2026-12-12, 02:23 PHT, with a
   fetch and `git ls-remote`: local and remote at
   `36016865d320df30d59d43192a6308a17f050adb`, 0 ahead, 0 behind). The
   commit that records the register approval came after that check; for
   the current state use `git fetch` and `git status -sb`.
10. **Website Management (W1):** backend and frontend are implemented and
    tested with mocks only (see "Website CMS (W1)"). On the local database
    the migration and rollback passed MG-2 (2026-12-09), and Session 1 ran
    the W1 database tests (46 of 47 on the old migration hash; 48/48 after
    the G5b correction; Session 2: 57/57 with the Step D tests). W1 was
    recorded as accepted on 2026-12-12: on 2026-12-11 Sessions 3–5 ran
    locally and, after the item 11
    fix went into the local baseline, Session 3 passed 63/63 (E1 40 of 40,
    TX-4 and the end-to-end publish passed); on 2026-12-12 the shared stage
    passed (Migration A was already there; the item 11 fix and W1 were
    applied; see "SQL migrations"), and the owner approved the
    residual-risk register and confirmed EX-2. W1 is switched on in the
    owner's `backend/.env` since 2026-12-12; through the real backend
    only the public content route and the 401 answers of the admin
    routes were checked (see "Website CMS (W1)"). Still a risk: the 143
    register IDs that were never run; and on the signed-in admin page,
    which the owner has opened through the real backend (it loads),
    saving, preview, restore, publish and staff website access have not
    been used on the shared database yet. Local
    database sessions run through the `offline-db-session` skill; a
    backend run against the local database needs
    `WEBSITE_CMS_ENABLED=false` in the shell.
12. **Website pages (W2), 2026-12-13:** page text, reviews, photos and
    the QR code are built and tested locally (mocks, fake API in a
    browser, throwaway database containers). The database stage (W2) is
    **on the shared database since 2026-12-13** (approved by the owner;
    every phase as expected) and the real-use test passed on 2026-12-14
    (edit, preview, publish, a photo in real Supabase Storage); restore,
    discard and staff access are still unused there; replaced photo files are never
    deleted; uploads are not malware-scanned (they are re-encoded as
    pictures). See "Website pages (W2)".
13. **Projects (P1), 2026-12-14:** built and tested locally (mocks, fake
    API in a browser, real backend code against a throwaway PostgreSQL).
    Its SQL is **on the shared database since 2026-12-14** (every phase
    as expected), it is switched on in the owner's `backend/.env`, and
    the real-use test passed that evening (one Cancelled test project is
    left there; found as Planning on 2026-12-15). Staff project access and a non-admin login are unused
    on the live system; no customer link; the 60-photo limit is a
    practical limit (simultaneous uploads could pass it by one); uploads
    are not malware-scanned. See "Projects (P1)".
14. **Project Website tab and Portfolio (P2), 2026-12-15:** built and
    tested locally (mocks, fake API in a browser, real backend code
    against a throwaway PostgreSQL). Its SQL is **on the shared
    database since 2026-12-15** (every phase as expected), and a
    controlled real-use test passed that day (one test entry published
    for four minutes, then unpublished); the feature is switched on
    since 2026-12-15, 15:01 PHT (owner's approval), and the first
    real project is published since 15:46 PHT at the owner's request
    (the client's agreement to show the photos, the year and the scope
    are still to confirm; since 2026-12-25 its photos are the
    company's originals instead of cut-outs from the profile). Two
    more residences are published since 2026-12-25 (14:12 PHT, at the
    owner's request; the clients' agreement and the year not confirmed
    either), and 48 more matched projects since 15:04 PHT that day (the
    same open points; 54 published projects in all). Not tested live:
    any staff sign-in (the buckets were seen as private by the owner).
    One emptied draft row of the test project stays. No version history
    and no manual order
    for the Portfolio; an unpublished photo can stay in a visitor's own
    browser for up to 5 minutes; a project's public address changes if
    it is unpublished and published again under a new title; public
    pages are rendered in the browser (no per-project link previews).
    See "Project Website tab and Portfolio (P2)".
15. **Website later fields (W3), 2026-12-15:** the section tabs, the
    Home video upload and the core values with two texts are built and
    tested locally (mocks, fake API in a browser, real backend code
    against a throwaway PostgreSQL, real `ffmpeg`). Its SQL is
    **on the shared database since 2026-12-15** (every phase as
    expected), and the first video and the core values were published
    through the page that evening; replacing or removing a published
    video, restore, discard and a non-admin staff member are unused
    there with the new fields. Video uploads need `ffmpeg` on the server (a production host
    may not have it); uploads are re-encoded, not malware-scanned;
    replaced video files are never deleted; one Photos document still
    carries the photos of every section (a publish from one tab covers
    the others' photo changes; the page says so). See "Website later
    fields (W3)".
16. **Customers (C1), 2026-12-16:** built and tested locally
    (committed on `arvin`, not pushed). Its SQL is **on the shared database since 2026-12-16**
    (every phase as expected, no recovery needed); switched on since
    18:03 PHT that day and the real-use test passed (one archived test
    customer stays). No real customer exists yet, and no staff member
    with inquiry rights exists there to check that path. See
    "Customers (C1)".
17. **No scheduled database backups (found 2026-12-17):** the shared
    Supabase project is on the Free plan, whose Backups page says it
    includes no project backups (Pro: up to 7 days of daily backups).
    The only copies are the shared-stage runner's `P0_backup.dump`
    files (never read or share them). Decide before go-live (owner):
    upgrade, or another backup routine. Nothing changed.
18. **Build Journey (P3), 2026-12-23:** built and tested on this PC
    (fake API in a browser, real backend code against a throwaway
    PostgreSQL). Its database script is **on the shared database since
    2026-12-23** (every phase as expected); a journey has not been saved
    through the real signed-in page yet. See "Build
    Journey (P3)". Reworked that night (a switch, a description per
    entry, uploads on the card): its second script P4 is **on the
    shared database since 2026-12-23 (23:01 PHT)** (every phase as
    expected); the first Build Journey (Matcha Mama) was saved
    through the real signed-in page and published on 2026-12-24 at
    the owner's request, and renewed that evening (20:43 PHT, then
    21:21 PHT) with building-only pictures and a before/after (one
    picture with a worker retouched out on a copy; since 21:57 PHT
    the After is the Turnover photo); the
    client's agreement is not confirmed. See "Build Journey rework
    (P4)".
19. **Website more pictures (W4), 2026-12-24:** several pictures per
    service and material and a photo per further service are built
    and tested on this PC (fake API in a browser, real backend code
    against a throwaway PostgreSQL). Its database script W4 is **on
    the shared database since 2026-12-24 (08:54 PHT)** (every phase as
    expected), and the first company pictures were uploaded and
    published through the real signed-in page that morning (09:12
    PHT, at the owner's request). The clients' agreement for the
    pictures of their homes and shops is not confirmed; two pictures
    show team members; the material names were matched by eye;
    replacing, reordering and removing a further picture are unused
    on the live system; uploads are re-encoded, not malware-scanned;
    replaced photo files are never deleted. See "Website more
    pictures (W4)".
20. **Website highlights, Process video, team pictures (W5),
    2026-12-24:** built and tested on this PC; its script is **on the
    shared database since 17:56 PHT** (every phase as expected).
    The Process video is published (18:05 PHT, at the owner's
    request); the team picture was replaced and 7 further team
    pictures published (19:35 PHT, at the owner's request; name
    stickers retouched away on copies); since 2026-12-25 Matcha
    Mama, Azure Form and Joie are pinned as highlights;
    further team pictures need the owner's one-by-one approval; uploads are
    re-encoded, not malware-scanned. See "Website highlights,
    Process video, team pictures (W5)".
21. **Project films (P5), 2026-12-25:** built and tested on this PC;
    its script is **on the shared database since about 01:23 PHT**
    (every phase as expected; its rollback refuses since the first
    film was uploaded). The films of Joie, Azure Form Pilates Studio
    and Matcha Mama are published (02:39–02:40 PHT, at the owner's
    request); the clients' agreement is not confirmed, as for their
    photos. A film is served by the backend in parts from private
    Storage (a production host needs `ffmpeg` for uploads); uploads
    are re-encoded, not malware-scanned; replaced or removed films are
    never deleted. See "Project films (P5)".
22. **Website more places (W6), 2026-12-25:** built and tested on this
    PC; its script is **on the shared database since about 20:39 PHT**
    (every phase as expected). 12 photos are published in the new
    places since 21:34 PHT at the owner's request (the clients'
    agreement not confirmed; no further service has a description);
    uploads are re-encoded, not malware-scanned; replaced photo files
    are never deleted. See "Website more places (W6)".
23. **All projects page and project order (P6), 2026-12-27:** built
    and tested on this PC, committed and pushed. The all-projects page needs
    no database change. The order's script is **on the shared database
    since 2026-12-27 (about 20:12 PHT)** (every phase as expected).
    That night the "Website order" page was replaced by a star beside
    each project (at most six featured, shown first; committed and
    pushed); six projects are featured since 23:15 PHT at the owner's
    request. A star is not recorded in the Activity history.
    See "All projects page and project order (P6)".
24. **Video reviews (W7), 2026-12-28:** built and tested on this PC;
    its script is **on the shared database since about 21:50 PHT**
    (every phase as expected; its rollback refuses since the first
    video review was saved). Two video reviews are published since
    21:55 PHT at the owner's request. A review video keeps its sound
    and shows a person who agreed to it (the owner's word); uploads
    are re-encoded, not malware-scanned; replaced or removed videos
    are never deleted; a production host needs `ffmpeg`. See "Video
    reviews (W7)".
25. **Build Journeys with two stages or a Before / After alone (P7),
    2026-12-29:** built and tested on this PC, committed and pushed. Its
    database script is **on the shared database since about 20:30
    PHT** (every phase as expected); one journey of the new kind (a
    Before / After alone, Irunin West Residence) is published since
    21:30 PHT. Nine drafts of that evening were published at the
    owner's request (21:28–21:30 PHT), three of them with a
    well-known client's name in the description (the owner's word
    that this is fine; the persons' own agreement is not confirmed by
    Claude Code); one new project stays a draft; the clients'
    agreement is not confirmed. See "Third
    round of new folders, and Build Journeys with two stages or a
    Before / After alone (P7)".
26. **Year in review and a team event (W8), 2026-12-30:** built and
    tested on this PC as a preview (fake API in a browser, real
    backend code against a throwaway PostgreSQL); committed and pushed. Its
    database script is **on the shared database since about 08:26
    PHT** (every phase as expected); nothing was uploaded or
    published, and saving through the real signed-in page is
    unused. The team-building pictures show readable name
    stickers and people of a partner firm: stickers are cleaned on
    copies first, and who appears is the owner's call. Recap films
    are stored without sound; uploads are re-encoded, not
    malware-scanned. See "Year in review and a team event (W8)".
11. **Last-administrator protection was broken in the database
    (pre-existing, found 2026-12-11 by AR-6; FIXED on the shared database
    on 2026-12-12):** `admin_update_staff_profile` (shared and local)
    declared a variable `current_role`, which inside SQL expressions means
    the keyword CURRENT_ROLE (`postgres` there), so BW001 was never raised
    and the last active admin could be demoted or deactivated; only the
    backend's self-demotion/self-deactivation checks protected it.
    Fix: `backend/sql/fix_admin_update_staff_profile_last_admin.sql`
    (renames the two variables; preflight and post-checks; tested in a
    throwaway container) — **approved by the owner on 2026-12-11; applied
    on the local baseline (the verified rebuild applies it; AR-6 passes)
    and on the shared database (2026-12-12, 02:04 PHT, through
    `tools/shared-db/apply.mjs`; BW001 is raised there again, checked
    right after the fix and again after W1).** The source
    `backend/sql/admin_update_staff_profile.sql` already has the rename;
    never re-run the old version.
