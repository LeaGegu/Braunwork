# Braunwork Builders Corporation — Development Roadmap

This roadmap is the intended sequence of product development. A phase's
description states its target outcome; it does not mean that functionality is
already complete. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for the current
codebase assessment and [PROJECT_DECISIONS.md](PROJECT_DECISIONS.md) for
confirmed decisions and open questions.

Last updated: 2026-12-16 (Customers built, its database stage applied
on the shared database, switched on with a passing real-use test; the
email direction for website
inquiries recorded in Phase 5). Before that 2026-12-13 (new
execution order: one Admin page at a time, Website Management first).

## Current priorities

- Improve Braunwork's online presence through the public website and social
  media.
- Give the company a simple admin platform to manage its website content.
- Give the company a practical way to track its daily work: inquiries,
  customers and projects.

Only about 1–3 people are expected to manage the website and admin platform.
Braunwork does not need an enterprise CRM or a construction ERP: build the
simplest practical system that meets the real needs, and keep later
expansion possible without building it now.

## Admin structure

| Group | Items |
| --- | --- |
| Overview | Dashboard |
| Work | Inquiry Management · Customer Management · Projects |
| Website | Website Management: Contact & Footer · Portfolio · Reviews & Mentions · Website Photos · Page Content |
| Administration | Staff Management (and Settings, only once it is needed) |

- **One project record.** Work → Projects holds each project. Its **Website
  tab** holds the project's public portfolio content and publishing. Website →
  Portfolio manages which published projects are visible and in what order.
  There are never duplicate project records.
- Access rules: Projects decided 2026-12-14; Customers decided
  2026-12-16 (administrators and staff who manage inquiries).

## 1. Public website

**Purpose:** Establish Braunwork's public presence and provide a clear path for
prospective customers to make contact.

**Functionality:** Home, About, Services, Materials, Process, Projects,
Reviews, and Contact sections; responsive layouts; brand-consistent
presentation; contact details; and a validated inquiry form. Use approved
company content and real Braunwork project material for portfolio claims.
Temporary stock images may be used during development only when they are not
represented as company work.

**Developer-managed (never editable through the CMS):**

- Website design and layout.
- Navigation and menu structure.
- Inquiry form fields and structure.

Content inside the existing sections becomes editable through Website
Management (Phase 8) without changing the design.

**Dependencies:** Approved brand direction, accurate company/service/contact
information, and verified project and review content before those items are
presented as factual.

**Expected completion:** The public site is usable on supported devices,
content is reviewed, inquiries submit reliably, and no placeholder imagery or
copy is mistaken for actual Braunwork work.

## 2. Backend, database, authentication

**Purpose:** Provide the secure application foundation for public submissions
and private staff workflows.

**Functionality:** Express APIs, Supabase database and authentication
integration, environment-specific configuration, input validation, database
access policies, migrations/setup scripts, and health checks. Keep deployment
configuration and secret handling out of source control. SQL is validated on
a local-only Supabase test database (built from a reviewed structure export of
the shared database) before the project owner applies it to the shared
database.

**Dependencies:** The data needs of the website and the chosen Supabase
environment, including an explicit review and application of the required SQL
scripts.

**Expected completion:** Required APIs and data access work in the intended
environments, authorization boundaries are verified, and the database setup
process is documented and repeatable.

## 3. Staff Management

**Purpose:** Let administrators provision and maintain the small staff team
and its permissions.

**Functionality:** Staff invitations, active/inactive status, the `admin` and
`staff` roles, inquiry-management permission, website access (W1), and safe
profile updates. Protect the last active administrator and prevent
self-demotion or self-deactivation.

**Dependencies:** Phase 2 authentication, staff profiles, and database-side
permission and last-administrator protections.

**Expected completion:** Administrators can manage intended staff accounts;
unauthorized staff cannot access administrative actions; and last-admin and
self-change protections are enforced and tested.

## 4. Inquiry Management (Work)

**Purpose:** Give staff a reliable workflow from initial customer request
through follow-up and resolution.

**Functionality:** Inquiry search, filtering, sorting, pagination, status
tracking, assignment, follow-up scheduling, activity history, customer
conversation display, and private internal notes. Notes must remain
staff-only, never be sent to customers, and remain readable when long. Later,
an inquiry can be connected to a customer (Phase 6); the original inquiry
record is always preserved.

**Dependencies:** Phases 2 and 3; inquiry schema and database access policies;
staff/assignee directory and any required database functions.

**Expected completion:** Authorized staff can consistently triage and manage
inquiries with activity visibility, safe updates, and clear separation between
internal notes and external messages.

## 5. Gmail Integration and Communication

**Purpose:** Connect the shared mailbox to the inquiry workflow so staff can
handle customer correspondence without losing Gmail's source-of-truth
conversation history.

**Functionality:** Connect the shared mailbox, ingest and send customer
messages, synchronize replies with Gmail Sent, preserve Gmail thread context,
prevent duplicate messages, and support retryable processing. Send customer
inquiry confirmation emails from a durable queue, and verify uncertain sends
in Gmail Sent by a reference line instead of resending them. Automatic
synchronization is intended to use Google Pub/Sub; Pub/Sub was deferred during
OAuth foundation work, not removed from the product direction. Production
refresh-token storage must use Google Secret Manager.

**Dependencies:** Phases 2 and 4; approved Google OAuth setup and mailbox
access; production Secret Manager integration; and a confirmed synchronization
and retry design.

**Direction since 2026-12-16 (owner's principle):** Braunwork owns the
complete communication history of inquiries that originate through the
public website; external inquiries and unrelated company email stay
outside the system. No general inbox, no import or sync of unrelated
mail. The Gmail-based design above is to be replaced by a transactional
email provider with automatic reply handling; the provider (Resend
recommended, Postmark as fallback), the domain, DNS and sender are not
decided yet. Plan: `docs/email-communication-plan.md`. Gmail stays until
the replacement is built and verified.

**Expected completion:** Customer email is associated with the right inquiry
and thread, sent/replied messages are reflected in Gmail Sent, retries do not
create duplicates, and secrets are stored using the approved production
provider.

## 6. Customer Management (Work) — simple scope

**Purpose:** Keep customer information organized and connected to the
customer's inquiries and projects, without duplicate customer records.

**Functionality:**

- Customer details: name, company (optional), phone, email, address
  (optional), and creation date.
- A single private internal notes field in the customer record (staff-only,
  never public).
- Add a customer manually or create one from an inquiry; connect inquiries to
  an existing customer. Warn when a matching customer may already exist, so
  duplicates are avoided.
- View the customer's inquiries and projects from the customer profile.
- Edit customer details; search; archive old customers.
- The original inquiry records are preserved; connecting an inquiry never
  rewrites it.

**Not included:** advanced CRM features, sales pipelines, lead scoring,
automated follow-ups, automatic merging of customers, and unnecessary
customer fields.

**Dependencies:** Phases 2 and 4. *(Earlier decision: do not begin
Customer Management until Phase 5 is sufficiently complete or its
remaining work is explicitly deferred. Lifted by the owner on
2026-12-16: "proceed with Customer Management first, independently of
the email provider".)*

**As built (2026-12-16):** a contacts list per customer (several emails
and phones, each with an optional label; the same email or phone may
belong to several customers); matching suggestions against all
contacts, confirmed by staff; links from inquiries and from projects
(with the project's originating inquiry) in a table of their own;
access for administrators and staff who manage inquiries. See
PROJECT_STATUS.md, "Customers (Migration 1)".

**Expected completion:** Staff can find a customer and see the related
inquiries and projects in one place, without disconnected duplicate records.

## 7. Projects (Work)

**Purpose:** Track Braunwork's construction and installation projects, and
use the same record for the public portfolio.

**Status (2026-12-14):** the internal part below is built (page,
backend, database script; see `PROJECT_STATUS.md`); its database script
is on the shared database and switched on since 2026-12-14 (real-use
test passed). **Customer link (2026-12-16):** built with Customers
(Phase 6): a project's Customer card shows its customer and the inquiry
it came from, and the customer's page lists their inquiries and
projects; on the shared database and switched on with Customers since
2026-12-16 (real-use test passed). Not built: a customer filter in the project
list. **Website tab and public Portfolio (2026-12-15):** built and
tested on this PC (draft, preview, admin-only publish and unpublish,
chosen photos only, public Portfolio section and project pages); its
database script (`backend/sql/p2_project_website.sql`) is **on the
shared database since 2026-12-15** (approved by the owner); a controlled
real-use test on the live system passed the same day (one test entry
published and unpublished again; staff sign-ins deferred); the feature
is switched on since 2026-12-15 (`PORTFOLIO_ENABLED`, owner's approval)
and the first real project ("Valle Verde Residence", from the company profile) is published since 2026-12-15, 15:46 PHT, so the public Projects section shows it instead of "Portfolio coming soon". Not built: a manual display order (the
Portfolio shows the newest year first) and a separate Website → Portfolio
page (not needed without a manual order).

**Functionality (internal project information):**

- Project name, type, location, and status: Planning, Ongoing, On Hold,
  Completed, Cancelled.
- Optional link to a customer (past projects may have none).
- Start, expected completion and actual completion dates.
- Project description and internal notes.
- Project photos, private by default: upload, view and remove them.
- Create and edit projects and update their status.
- Search and filter projects.
- View the project's related inquiries and the connected customer's
  information.

**Website tab (on each project):** the project's public portfolio content
and publishing, kept separate from the internal fields so internal
information can never appear on the website by accident:

- Show on the website: on/off.
- Public title, public description, scope, general location (for example the
  city) and completion date — the details the current portfolio layout shows.
- Photos chosen for the website, and a cover photo.
- Publishing: the public site shows only published, approved content.
  Unpublished projects stay private.

**Not included now:** task management, employee assignments, Gantt charts,
complex scheduling, and milestone tracking. Detailed tracking can be added
later inside Projects without changing the Website tab.

**Settled 2026-12-14 (owner's Projects brief):** no progress percentage
and no project document uploads.

**Dependencies:** Phase 2; Phase 6 for the customer link (optional, so
Projects can be built first); Phase 8 publishing rules and public photo
delivery for the Website tab.

**Expected completion:** Staff can track projects through their status, and
approved projects appear in the public portfolio from the same record.

## 8. Website Management (CMS)

**Purpose:** Let Braunwork's administrators manage the content of the actual
public website themselves, without developer code changes for routine
updates, while keeping the existing design intact.

The CMS is form-based (not a page builder) and covers only content that
exists on the public website. Website design and layout, navigation and menu
structure, and inquiry form fields and structure remain developer-managed
(see Phase 1). No News and Announcements module.

### 8.1 Contact & Footer (W1 foundation)

Contact details (email, phone, Instagram handle, location) and Footer content
(company name, service labels), with drafts, preview, publishing and version
history.

- Backend and frontend are implemented and tested with mocks. The local
  migration and rollback passed MG-2 (2026-12-09).
- Local database testing is done (2026-12-11: all 40 essential checks,
  TX-4 and the end-to-end publish passed), and W1 was applied to the
  shared database on 2026-12-12, after Migration A and the last-admin fix
  (see PROJECT_STATUS.md).
- The owner approved the residual-risk register and confirmed the EX-2
  dashboard check on 2026-12-12; W1 is recorded as accepted. It was
  switched on in the owner's backend settings the same day
  (`WEBSITE_CMS_ENABLED=true`). The signed-in admin pages were used on
  the live system on 2026-12-14 (save, preview and publish of a Footer
  correction and a text edit; restore, discard and staff website access
  still unused there). The company's confirmation of the Contact and Footer values
  is still open. At the owner's request (2026-12-12) the Website page no
  longer shows "not yet confirmed" markers or "Confirm" tick boxes.
- The 187 design checks are classified (40 essential, 4 before the shared
  database, 98 important, 45 optional); the 143 important and optional
  ones are documented as residual risks, none counted as passed.
- `WEBSITE_CMS_ENABLED` stays off on any database where W1 is not applied.

### 8.2 Portfolio

- Website → Portfolio manages which published projects are visible and their
  order.
- The content comes from each project's Website tab (Phase 7); there is no
  separate portfolio record.
- When nothing is published, the site keeps its "Portfolio coming soon"
  state.
- **Built (2026-12-15) through each project's Website tab (Phase 7).**
  The public Projects section and the project pages show the published
  projects; on the shared database and switched on since 2026-12-15
  (`PORTFOLIO_ENABLED`); one real project ("Valle Verde Residence") is
  published since 2026-12-15. Website Management has a Projects tab that
  explains this and leads to Project Management. **Not built:** a
  separate Website → Portfolio page and a manual display order (the
  Portfolio shows the newest year first). *(Until 2026-12-15 this was
  "prepared, not built"; the plan is in PROJECT_DECISIONS.md,
  "Portfolio: prepared architecture".)*

### 8.3 Page Content

Form-based editing of the text in the existing sections:

- Home: hero text, the featured service cards, and the existing section
  headings, descriptions and other existing text.
- About: story, Mission, Vision and Values.
- Services: service descriptions.
- Materials: materials information.
- Process: process steps.

Each form edits the fields the existing layout already has. Adding new
sections or changing the layout stays developer-managed.

**Built (2026-12-12/13); its database stage (W2) is on the shared
database since 2026-12-13; real-use test passed 2026-12-14.** Tabs Home,
About, Services, Materials and Process on the Website page, each with
draft, preview through the real public section, publish and history.
Since 2026-12-15 (W3, also on the shared database) About also holds the
C.A.R.E. core values with two texts each, and the page opens on an
Overview with each section's parts shown as pictures. The text rules live in one file (`shared/websiteContentSpec.js`)
that the forms, the backend and the generated database rules all use.

### 8.4 Website Photos

- Replace the images in the existing fixed photo spots of the website, with
  descriptive alt text.
- Sample stock photos keep their "Sample photo" label until replaced with
  approved Braunwork photos.

**Built (2026-12-13); its database stage (W2) is on the shared database
since 2026-12-13; real-use test with real Storage passed 2026-12-14.**
The 26 fixed photo spots of the site (Home, About, Services, Materials,
Process, Reviews, Contact); since 2026-12-15 they are edited inside each
section's own tab (there is no separate Photos tab any more), but they
are still one Photos document and are published together. Since
2026-12-15 (W3) the Home hero also takes an uploaded video, published
that day at the owner's request. A spot keeps its
labelled sample photo until an uploaded photo is published for it; an
uploaded photo needs a description (background spots may leave it empty)
and can say which part must stay in view. Uploads are JPEG, PNG or WebP up
to 15 MB; every file is re-encoded (camera and location details removed)
and kept in private storage. The photos of the Projects section are not
part of it (see 8.2).

### 8.5 Reviews & Mentions

- A simple content feature: add, edit, hide and reorder client reviews and
  notable mentions (reviewer name and quote).
- Only real, approved reviews are shown; nothing is invented.

**Built (2026-12-12); its database stage (W2) is on the shared database
since 2026-12-13.** A Reviews tab: add, edit, hide, reorder and remove reviews
(name and quote), with the section heading and introduction. "Mentions"
have no place in the current layout, so there is nothing to edit for them
yet.

### 8.6 Website QR code

**Built (2026-12-13), no database.** The "Website QR code" button on the
Website page shows the QR code that opens the public website and downloads
it as PNG or SVG for printed material. The address can be corrected by
hand; a test address is pointed out.

### Rules for all Website Management modules

- Permissions: administrators can edit, preview, publish and restore. Staff
  with Website access can prepare drafts but cannot publish or restore.
- Public content must be approved; stock or generated images are never
  presented as Braunwork work, and no company claims are invented.
- Photos stay in private storage until published; location data is removed
  from photos before they become public. Public delivery (decided
  2026-12-13): the backend hands out a photo only while the published
  Photos content names it; the storage itself is never public.
- Customer names, customer details and internal notes are never public unless
  the customer has agreed.
- The backend and database enforce every permission.
- The Footer service labels (W1) and the Services tiles stay two separate
  lists (decided 2026-12-12): the footer shows short labels, the Services
  section shows titles with descriptions, and the database stage for the
  footer is already live. Whoever renames a service edits both tabs.

**Dependencies:** Phase 7's shared project record (Portfolio); Phase 1's
public content requirements; W1 (8.1) applied before the other modules go to
the shared database.

**Expected completion:** Authorized users can update and publish the
approved content of the existing website sections, with unapproved or
placeholder material kept off the public site.

## 9. Dashboard

**Purpose:** Give a simple overview of the business.

**Functionality:** Existing inquiry counts by status, upcoming, due and
overdue follow-ups, total customers, active and completed projects, recent
inquiries, and recent projects. Avoid advanced analytics until there is a
demonstrated need.

**Dependencies:** Phases 4, 6 and 7.

**Expected completion:** Authorized users see accurate counts and recent
items, without exposing information beyond their permissions.

**Status (2026-12-16):** built and tested; see PROJECT_STATUS.md,
"Dashboard (roadmap Phase 9)".

## 10. Settings, Audit Logs and System Administration

**Purpose:** Controlled administration and accountability as the platform
grows.

**Status:** Not in the current development sequence. Staff settings live in
Staff Management and the Gmail connection in Inquiry Management. Define the
needed settings, recorded actions, audit access and retention before building
anything here.

**Dependencies:** Phases 2 and 3, established authorization boundaries, and
stable business modules whose actions need administration or auditing.

**Expected completion:** Authorized administrators can safely manage agreed
system settings, and relevant administrative/business changes have an
accessible, protected audit trail.

## 11. Testing, Security and Production Readiness

**Purpose:** Validate the integrated product and operate it safely for real
customers and staff.

**Functionality:** Unit/integration/end-to-end checks for critical flows,
authorization and privacy review, Gmail sync/retry validation, production
secrets and configuration, database setup verification, deployment and
recovery procedures, monitoring, and launch readiness. Known items include:

- Migration A, the last-admin fix and W1 on the shared database: done
  (2026-12-12, see PROJECT_STATUS.md).
- Google Secret Manager provider for Gmail tokens; Google OAuth consent and
  verification.
- Attachment malware scanning.
- The company notification email for new inquiries.
- Shared (not in-memory) rate limiting where needed.
- Replacing sample photos and verifying all public content with the company.
- Hosting, deployment, backups and monitoring.

**Dependencies:** The production-ready portions of all preceding phases,
approved operational requirements, and access to the intended deployment and
Supabase/Google environments.

**Expected completion:** Launch criteria are met and independently verified;
production data, tokens, communications, and customer information have
appropriate operational and security protections. A passing test suite alone
does not establish production readiness.

## Development sequence

Phases 1–5 are implemented (see PROJECT_STATUS.md for their remaining work).

**Execution order since 2026-12-12 (owner's decision):** one Admin page at a
time, each finished before the next one starts, with one completion report
per page.

| Step | Admin page | State |
| --- | --- | --- |
| 1 | Website Management: Contact & Footer, Page Content, Website Photos, Reviews, website QR code | W1 accepted and switched on (2026-12-12). Page Content, Reviews, Photos and the QR code: built, their database stage (W2) on the shared database since 2026-12-13, real-use test passed 2026-12-14 |
| 2 | Projects (Phase 7, internal) | Built; on the shared database and switched on since 2026-12-14; real-use test passed that evening |
| 3 | Project Website tab and public Portfolio (7 + 8.2) | Built; on the shared database since 2026-12-15; controlled real-use test passed 2026-12-15 (staff sign-ins deferred); switched on 2026-12-15; first real project published 2026-12-15 at the owner's request; further projects as the owner asks |
| 4 | Customers (Phase 6) | **Done** (2026-12-16): built and tested; database stage (Migration 1) on the shared database; switched on at 18:03 PHT; real-use test on the live system passed (18:03–18:10 PHT, one archived test customer left); no real customer entered yet |
| 5 | Overview / Dashboard improvements (Phase 9) | Built and tested (2026-12-16): follow-ups, project and customer counts, recent inquiries and projects; no database change; look-only check on the live system passed (18:29 PHT); committed on `arvin`, not pushed |
| 6 | Staff Management, Settings and Audit review (Phases 3 and 10) | Not started |
| 7 | Production readiness, security and deployment (Phase 11) | Not started |

Every database change follows the existing process: complete SQL shown and
reviewed, tested on the local database, and applied to the shared database
only by the owner after approval. Migration A goes to the shared database
before W1.

## Not included

- News and Announcements.
- Advanced CRM: sales pipelines, lead scoring, automated follow-ups,
  automatic customer merging.
- Construction ERP features: task management, employee assignments, Gantt
  charts, complex scheduling, milestone tracking, payroll, accounting,
  procurement, inventory.
- Advanced analytics.

## Open questions (confirm before implementation)

- Answered 2026-12-14/16: access rules for Projects (2026-12-14) and
  Customers (2026-12-16, administrators and staff who manage
  inquiries).
- Answered 2026-12-14: no manual progress percentage or document
  uploads in Projects.
- Answered 2026-12-16: a project records its customer and its
  originating inquiry (both optional), visible only to staff with
  customer access.
- Answered 2026-12-13: published photos are handed out by the backend
  while storage stays private (8.4, "Rules for all Website Management
  modules").
- Answered 2026-12-12: the Footer service labels and the Services tiles
  stay separate lists (same section).
