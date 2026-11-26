# Braunwork Builders Corporation — Project Overview

## Purpose and vision

Braunwork is intended to be a connected public company website and private
business management platform for Braunwork Builders Corporation. The public
site introduces the company, its services, and its work, and gives prospective
customers a way to make contact. The private platform gives authorized staff a
shared place to receive and manage inquiries, communicate with customers, and
coordinate the work that may become a published project.

The long-term business flow is:

**Website or email inquiry → inquiry handling → customer relationship →
project management → approved project published on the website → analytics
and reporting.**

The public and private systems should support that flow without creating
separate, conflicting copies of customer or project information. The website
is the public-facing channel; the admin workspace is the operational tool for
staff.

## Public website

The intended public site is organized around these sections:

- **Home** — introduce Braunwork and direct visitors to key content and contact.
- **About** — describe the company and its approach.
- **Services** — explain construction, modular cabinetry, renovation, and
  interior fit-out offerings.
- **Process** — set expectations for how projects proceed.
- **Projects** — present selected, approved Braunwork work.
- **Reviews** — present customer feedback that has been approved for
  publication.
- **Contact** — provide contact information and an inquiry form.

The selected visual direction is a warm, premium architectural style using
taupe, muted brown, ivory, and charcoal. It is inspired by the supplied
“Exceptional Service” reference. That reference is a visual direction only:
do not copy its tagline or imply its content belongs to Braunwork.

Temporary stock photography can be used during development. It must not be
identified, captioned, or otherwise presented as an actual Braunwork project.
Only verified, approved project imagery and information should be published as
Braunwork work.

## Private business platform

The admin workspace is intended for a small team of individual staff accounts
with two roles, `admin` and `staff`. It is the private operational side of the
same business process. Access must be authenticated, and the backend—not just
the interface—must enforce authorization and permissions.

The operational platform is expected to grow to support:

- Managing staff accounts and inquiry permissions.
- Reviewing, assigning, tracking, and following up on inquiries.
- Keeping internal notes separate from customer-facing communication.
- Coordinating customer relationships and project delivery.
- Managing approved project information for website publication.
- Viewing operational analytics and reports.

These are product goals, not a claim that every module is already implemented.
See [PROJECT_STATUS.md](PROJECT_STATUS.md) for verified implementation state.

## End-to-end business workflow

1. **Inquiry arrives.** A prospective customer submits the public contact form
   or emails the shared mailbox. The form sends validated inquiry data, with a
   submission ID so retries never create duplicates, through the backend into
   Supabase, which also queues a customer confirmation email for a background
   worker (this requires Migration A on the shared database, which is not yet
   applied). Admins can list the connected Gmail inbox and import a message
   into an inquiry manually; automatic mailbox synchronization is still
   planned.
2. **Inquiry is handled.** Staff with inquiry-management access review the
   request, update its status, assign an owner, schedule a follow-up, add
   private internal notes, and reply to the customer through Gmail. Notes must
   never be sent to a customer.
3. **Customer relationship is maintained.** The intended customer-management
   module will carry relevant customer context beyond an individual inquiry.
   The detailed customer lifecycle and data model still need confirmation.
4. **Work is coordinated.** The intended project-management module will track
   work that proceeds from customer conversations. The project data model and
   delivery workflow still need definition.
5. **Approved work is published.** The future content-management capability
   should publish selected project information to the public Projects section
   from the same project data, rather than maintain a duplicate project record.
6. **Results are measured.** The intended dashboard and reporting capability
   will help the company understand inquiry handling and business activity.
   The initial dashboard currently reports inquiry counts; the broader
   analytics scope remains planned.

## How the two systems fit together

The React public site is the discovery and inquiry-intake surface. Its contact
form calls the Express API, which validates submissions and uses Supabase to
persist them. The private React admin routes sign in through the backend's
Supabase-backed authentication API and use backend APIs for staff, inquiry,
and Gmail operations (connection, inbox import, replies). Supabase provides
the current database and authentication foundation.

Over time, communication, customer, project, content, and reporting features
should connect these surfaces into one operating workflow. A public project
listing should be based on approved shared project data, and customer
communication should stay linked to its inquiry/customer context. Gmail
messages and replies are already linked to their inquiry; the customer,
project and content connections are planned, not yet available end to end.

## Technical orientation

- **Frontend:** React, React Router, Tailwind CSS, Vite, and DOMPurify (for
  displaying email HTML safely).
- **Backend:** Node.js and Express, with `googleapis` for Gmail.
- **Data and authentication:** Supabase.
- **Current code locations:** public UI in `src/`, admin UI in `src/admin/`,
  backend routes and services in `backend/`, manual SQL scripts in
  `backend/sql/`, local-only database tests in `backend/test-db/`, and a
  local-only Supabase test database in `supabase/`.
- Database SQL scripts are not automatically run by the application. Confirm
  which scripts have been applied to a given Supabase environment before
  relying on it. New SQL is validated on the local test database first and
  applied to the shared database only by the project owner.

## Product and engineering principles

- Preserve clear separation between public information, staff-only data, and
  customer-facing communication.
- Enforce authentication, authorization, and permissions on the backend.
- Keep internal notes private and readable, including long notes.
- Avoid duplicate customer and project records across modules.
- Treat unverified content and temporary images as development placeholders,
  not company facts or portfolio evidence.
- Do not commit or push changes without explicit permission.
