# Braunwork Builders Corporation — Development Roadmap

This roadmap is the intended sequence of product development. A phase's
description states its target outcome; it does not mean that functionality is
already complete. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for the current
codebase assessment.

## 1. Public website

**Purpose:** Establish Braunwork's public presence and provide a clear path for
prospective customers to make contact.

**Functionality:** Home, About, Services, Process, Projects, Reviews, and
Contact sections; responsive layouts; brand-consistent presentation; contact
details; and a validated inquiry form. Use approved company content and real
Braunwork project material for portfolio claims. Temporary stock images may be
used during development only when they are not represented as company work.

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
`staff` roles, inquiry-management permission, and safe profile updates.
Protect the last active administrator and prevent self-demotion or
self-deactivation.

**Dependencies:** Phase 2 authentication, staff profiles, and database-side
permission and last-administrator protections.

**Expected completion:** Administrators can manage intended staff accounts;
unauthorized staff cannot access administrative actions; and last-admin and
self-change protections are enforced and tested.

## 4. Inquiry Management

**Purpose:** Give staff a reliable workflow from initial customer request
through follow-up and resolution.

**Functionality:** Inquiry search, filtering, sorting, pagination, status
tracking, assignment, follow-up scheduling, activity history, customer
conversation display, and private internal notes. Notes must remain
staff-only, never be sent to customers, and remain readable when long.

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

**Expected completion:** Customer email is associated with the right inquiry
and thread, sent/replied messages are reflected in Gmail Sent, retries do not
create duplicates, and secrets are stored using the approved production
provider.

## 6. Customer Management

**Purpose:** Maintain customer context across multiple inquiries and projects.

**Functionality:** A customer record and useful relationship history linked to
inquiries and projects. The exact fields, lifecycle, merge rules, and staff
workflow require confirmation before implementation.

**Dependencies:** Phases 2 and 4, plus relevant message/customer identity
linkage from Phase 5.

**Expected completion:** Staff can find a customer and understand the
associated inquiry and project history without maintaining disconnected
duplicate records.

## 7. Project Management

**Purpose:** Coordinate delivery work that results from customer engagements.

**Functionality:** A shared project record and the project status and
operational details the business confirms it needs. Specific milestones,
ownership, scheduling, costing, and other fields are not yet confirmed and
must not be assumed.

**Dependencies:** Phases 2 and 6, plus a confirmed project lifecycle and
operating workflow.

**Expected completion:** Staff can manage a project through its agreed business
lifecycle using the shared project record that will also support publication.

## 8. CMS / Website Content Management

**Purpose:** Allow approved public content to be maintained without creating a
second, conflicting project data store.

**Functionality:** Manage and review publishable content, especially approved
project descriptions and imagery, and control what is shown on the public
website. Project Management and CMS must share project data. The publication
roles, approval flow, and content model still need confirmation.

**Dependencies:** Phase 7's shared project model and Phase 1's public content
requirements.

**Expected completion:** Authorized users can publish and update approved
project content on the public site from the canonical project records, with
unapproved or placeholder material kept out of the public portfolio.

## 9. Dashboard and Analytics

**Purpose:** Help the business understand workload and operational outcomes.

**Functionality:** Expand beyond basic inquiry counts to agreed reporting
across inquiry handling, customer relationships, projects, and website
publishing. Define metrics, time ranges, and access rules before building
reports.

**Dependencies:** Reliable data from Phases 4, 6, 7, and 8, and agreement on
useful metrics.

**Expected completion:** Authorized users can view accurate, explainable
reports that support operational decisions without exposing information
beyond their permissions.

## 10. Settings, Audit Logs and System Administration

**Purpose:** Provide controlled administration and accountability as the
platform expands.

**Functionality:** Settings, system-level administration, and appropriately
scoped audit history for important changes. Define which actions are recorded,
who can see the records, and retention requirements before implementation.

**Dependencies:** Phases 2 and 3, established authorization boundaries, and
stable business modules whose actions need administration or auditing.

**Expected completion:** Authorized administrators can safely manage agreed
system settings, and relevant administrative/business changes have an
accessible, protected audit trail.

## 11. Testing, Security and Production Launch

**Purpose:** Validate the integrated product and operate it safely for real
customers and staff.

**Functionality:** Unit/integration/end-to-end checks for critical flows,
authorization and privacy review, Gmail sync/retry validation, production
secrets and configuration, database setup verification, deployment and
recovery procedures, monitoring, and launch readiness.

**Dependencies:** The production-ready portions of all preceding phases,
approved operational requirements, and access to the intended deployment and
Supabase/Google environments.

**Expected completion:** Launch criteria are met and independently verified;
production data, tokens, communications, and customer information have
appropriate operational and security protections. A passing test suite alone
does not establish production readiness.
