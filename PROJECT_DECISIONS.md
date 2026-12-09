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
| Team size | Plan for approximately 5–10 individual staff accounts. |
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
| Project/CMS data | Project Management and CMS must share project data rather than maintain duplicate project records. |
| Public inquiry retries | A retried website submission (same submission ID) must never create a duplicate inquiry. Responses: created/duplicate → success; inquiry deleted → 410; same ID with different content → 409; rejected input → 400; anything else → 503 (the browser keeps its ID so a retry stays safe). |
| Customer confirmation emails | Confirmations are queued with the inquiry and sent by a background worker; saving an inquiry never depends on Gmail. An uncertain send is never resent automatically; retries happen only when Gmail confirms nothing was sent. Unverifiable sends end as `unconfirmed` for staff review. |
| Delivery verification | Gmail may replace the Message-ID, so outgoing confirmations and staff replies end with `Reference: BWC…`/`BWR…`; the Sent folder is searched for it and a copy only counts with the right recipient, subject (and thread for replies). Several verified copies → `sent` + `DUPLICATE_SENT`. |
| Shared database changes | SQL is applied to the shared database only by the project owner, after review, a read-only preflight and a dry run. |
| W1 staff metadata visibility | Accepted for W1 (2026-11-30): signed-in staff may read the new website-access columns of their own `staff_profiles` row through the existing SELECT grant. W1 does not change that grant. |
| W1 API error mapping | Accepted (2026-11-30): database `22023` → 400 (safe known messages shown as is), except "Version not found." / "Document not found." → 404; `42501` → 403; `BW409` → 409 (changed meanwhile); `BW410` → 410 (preview no longer valid); any other code → 503 with a generic message. A failure without a database code during a change is an unknown outcome: 503 asking the user to reload; never retried. An unknown document key in the URL → 404. Logs carry codes only. |
| W1 public content cache | Accepted (2026-11-30): `GET /api/website/content` is cached by browsers for 60 seconds (`Cache-Control: public, max-age=60`); errors and the switched-off response are not cached. |
| W1 public rate limit | Accepted (2026-11-30): 60 requests per minute per client address on the public content endpoint (in-memory, per instance, like the other limiters). |
| W1 Website menu | Accepted (2026-12-02): the Website Management menu item is visible to all signed-in staff. It is navigation only; the page checks website access with the server, and the backend and database authorize every operation. |
| Phone display format | Accepted (W1 design): one shared formatter shows the phone everywhere on the public site as `+63 905 452 8100` (stored as `+639054528100`), subject to company confirmation. |
| Git workflow | Continue work on the existing `arvin` branch. |
| Repository operations | Do not commit or push without explicit permission. |

## Proposals and decisions still needing confirmation

The following details are not settled by the confirmed decisions above. Do not
silently convert them into requirements or assume they are already implemented.

- The detailed customer lifecycle, customer fields, identity matching, and
  duplicate-customer merge behavior.
- Project lifecycle states, required project fields, milestones, task
  ownership, scheduling, financial tracking, and completion rules.
- Who may create, review, approve, publish, unpublish, or edit public content;
  whether publication requires an approval step; and how revisions are
  handled.
- The exact staff permission matrix beyond the two roles and inquiry-management
  permission currently present in the code. In particular, access to Gmail,
  customer, project, analytics, settings, and audit features needs definition.
- The Gmail synchronization architecture details: Pub/Sub subscription and
  callback design, initial/recovery synchronization, deduplication keys,
  retry/backoff policy, and handling of message edits/deletions.
- The operational scope of Google Secret Manager integration, including
  service identity and rotation/recovery procedures.
- The analytics metrics, report audiences, and data retention rules.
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
  code were deleted on 2026-11-27.
- The current checked-out branch is `arvin`; the latest verified Git checkpoint
  is recorded in [PROJECT_STATUS.md](PROJECT_STATUS.md).
