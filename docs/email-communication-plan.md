# Inquiry email communication: readiness and implementation plan

Written 2026-12-16 for the owner and the reviewer. **A plan only:**
nothing here is built, no account, domain, DNS or email setting was
touched, and no email was sent. Provider facts come from the official
Resend and Postmark documentation as read on 2026-12-16 (sources listed
in the architecture validation report of that day); they must be
re-checked in the capability test (step 2) before building.

## Principle (owner, 2026-12-16)

> Braunwork owns the complete communication history of inquiries that
> originate through the Braunwork public website. External inquiries
> and unrelated company emails remain outside the system.

The flow: the visitor submits the form → Braunwork stores the inquiry →
sends a confirmation → the customer's reply appears in the original
inquiry automatically → staff reply from Braunwork → the customer gets
a normal email → further replies return to the same inquiry, connected
to the inquiry and its customer. Braunwork is **not** a general
inbox: no import or sync of unrelated mail, no tracking of
conversations that began outside Braunwork. Inquiries (requests and
their conversation), Customers (profiles, contacts, links) and Projects
(jobs) stay separate and linked.

## Where it stands today (read from the code)

- **Gmail-based, development only.** OAuth connection of one allowed
  mailbox (`GOOGLE_ALLOWED_MAILBOX`), refresh token encrypted in a local
  file; `server.js` refuses that token store in production (no Secret
  Manager provider), so **Gmail cannot run in production today.**
- **Confirmations:** the public form saves the inquiry and a queued
  job in one transaction (Migration A); a worker sends through Gmail
  and, when unsure, only searches Gmail Sent for the `BWC…` reference,
  never resends. Whether a mailbox is connected to the backend that
  serves the live system was not checked; without one, jobs wait (the
  one job from late November, status not read, would then expire about
  2026-12-28 without being sent; leave it).
- **Staff replies:** sent through Gmail with a request ID reserved
  first (never twice), Gmail thread ID and `In-Reply-To`/`References`;
  "Check delivery status" searches Gmail Sent for the `BWR…` reference.
- **Customer replies are manual:** an administrator presses "Check
  inbox", which lists **the whole Gmail inbox** (any sender, 25 per
  page) with match suggestions, and imports one message into the
  inquiry. This conflicts with the principle above; it is harmless
  only while no mailbox is connected (not checked on the live system).
  **Recommendation: do not connect Gmail on the live system**; the
  listing is retired in step 9, not changed now (Gmail stays until its
  replacement is verified).
- **Reusable as is:** the queue and its "unsure means check, never
  resend" rule, the request-ID reservation, the reference lines,
  the attachment checks (10 files, 20 MB each, 25 MB total, allowlist by
  file content), the private `inquiry-attachments` bucket and its
  signed-in download route, DOMPurify plus the sandboxed frame without
  remote images.
- **Gmail-specific (to be replaced):** OAuth, token and connection
  stores, the Gmail send and Sent-folder search, Gmail thread IDs,
  `gmail_*` columns and their format checks (the confirmation queue's
  "sent" state requires Gmail IDs), RPC names, and "Gmail" wording.
- **Staff invitations** use Supabase Auth's own SMTP. Since 2026-12-17
  it sends through the company's Resend account from the verified
  subdomain `mail.braunwork.com` (`noreply@mail.braunwork.com`), and
  invitations work (known risk 4a fixed). A branded "Invite user"
  template is in `docs/email-templates/` (pasted into the dashboard by
  the owner). The root domain `braunwork.com` sends and receives no
  mail.

## Recommended design (provider: Resend, accepted by the owner 2026-12-17)

Resend because it has **send-only-once keys** (`Idempotency-Key`,
24 h) and **signed webhooks** (Svix), both essential here; Postmark
stays the fallback (better inbound spam filtering, but no idempotency
keys and unsigned webhooks). Free plan for building, Pro for real use
(received spam counts against the Free plan's 100 emails a day).

| Topic | Design |
|---|---|
| Addresses | Send from a verified company domain (e.g. `inquiries@<domain>`); every customer-facing email has `Reply-To: reply+<code>@reply.<domain>` on a **subdomain** used only for replies (its MX points to Resend; the company's normal mail is untouched). |
| Reply code | 128 random bits per inquiry, stored only as a hash; the code decides the inquiry. An unknown or retired code is never attached anywhere; the message is held. |
| Sender check | The sender's address decides only *trust*: if it matches the inquiry's email or a contact of its linked customer, the reply is attached; otherwise it is **held for review** (staff attach or reject). SPF/DKIM/DMARC results are kept and shown. |
| Receiving | Two ways in: the signed webhook (fast path) and a check every few minutes that lists Resend's received emails (catches anything missed; works before hosting exists). Full content and attachments are fetched by API (the webhook holds only basics). |
| No duplicates | Each provider email ID can be stored once (unique in the database); a repeated webhook or an overlap with the regular check changes nothing. Messages are ordered by their own date. |
| Sending | Same reservation as today: the request ID is reserved in the database first and doubles as Resend's `Idempotency-Key`; a timeout is retried with the same key (Resend returns the original result, or 409 while still running); never a second email. |
| Threading | `In-Reply-To` and `References` from the message being answered, subject "Re: …" (worked in Gmail in step 2). **Do not rely on our own `Message-ID`:** in step 2 it was not seen on the arriving copy nor in the Gmail reply (Resend replaces it, or its API does not show it; not settled). A reply is matched by its reply code, never by Message-ID; the Message-ID to answer is taken from the received email itself. |
| Attachments | Today's limits and allowlist, checked on content; stored in the private bucket; Resend's download links expire after 1 hour, so a failed download is retried with a fresh link and the message shows "attachment pending" meanwhile. No malware scanning yet (known risk 6). |
| Delivery failures | Resend's delivery, bounce and complaint events (signed) update a small delivery status per outgoing message; a hard bounce is shown on the inquiry. |
| Webhook recovery | Resend retries a webhook 8 times over about 27.5 hours, then disables the endpoint; the regular check covers that (Resend keeps received email 30 days). |
| Webhook security | Signature checked on the raw body with Resend's library, timestamp tolerance, size limit, rate limit, no session cookie; the secret only in the backend's settings (entered by the owner). |
| Spam | Not filtered by Resend: held review plus simple rules (no valid code → held; repeated junk → dropped after review). |
| Retention | Resend keeps received email 30 days; Braunwork keeps a conversation as long as its inquiry; held-and-rejected messages deleted after 30 days (proposal; owner's decision); raw webhook bodies not stored. |
| Privacy | Customer emails pass through a US-based service; to be confirmed by the owner. |

**Database (a new "Migration 2", its own review and approval):**
provider-neutral columns next to the Gmail ones (existing rows stay
valid and readable), a reply-code table, a received-email table
(dedupe and held review), provider columns for the confirmation queue
and its "sent" rule. Migration A's public submit function stays
untouched where possible; any change to it is reviewed on its own.
Rollback refuses once any new message exists, as for Customers.

## Implementation sequence

| # | Step | Needs |
|---|---|---|
| 0 | Owner decisions: the domain and who can add DNS records; Resend account and plan; sender name and address; who gets the "new inquiry" notice; privacy and retention; a look at Supabase's backups page | **Decided 2026-12-17** (`PROJECT_DECISIONS.md`, "Inquiry email: step 0 decisions"); backups looked at: none on the Free plan (go-live risk) |
| 1 | Staff-invitation sender: Supabase Auth SMTP with the verified domain (a dashboard setting, no code); then the deferred live staff sign-in checks | **Done 2026-12-17** (sender verified, test invitation received, staff sign-in seen; the refusal requests are optional) |
| 2 | Capability test with the owner's Resend account and test data only (Resend's own `…resend.app` receiving address, no company DNS): email kept while the webhook is off, large attachments, threading in Gmail and Outlook, spam on the reply address | **Done 2026-12-17** (11 passed, 3 failed with one cause, Outlook not tested; see below) |
| 3 | Migration 2 written and rehearsed on throwaway databases; runner phases with checks inside the transaction | **SQL written and rehearsed 2026-12-17** (`backend/sql/m2_inquiry_email.sql` + rollback; `tools/email-sql/rehearse-m2.mjs` 80/80 on two fresh copies at the A1 state). Runner phases deferred to just before step 7, so steps 4–6 can still adjust the SQL before it is pinned |
| 4 | Sending behind a switch (provider choice in settings; Gmail stays the default): confirmations, staff replies, the new-inquiry notice | Code only |
| 5 | Receiving: webhook, regular check, reply codes, held review page, delivery status | Code only |
| 6 | Tests: mocks, fake-API browser checks, real backend against a throwaway database with a fake provider | Code only |
| 7 | Shared database stage for Migration 2 | Owner's approval |
| 8 | Live test with test addresses only, through the real backend | Owner's approval |
| 9 | Switch confirmations and replies to Resend; retire the Gmail inbox listing and import (hidden, data kept) | Owner's approval |
| 10 | Disconnect Gmail only after step 9 is verified; Gmail tables and messages stay readable | Owner's approval |

Step 2 tool (written 2026-12-17, run that day): `tools/resend-test/`
(`node tools/resend-test/run.mjs` in a console window only the owner
types into; fake-API unit tests with `node --test tools/resend-test/`).
It needs a temporary **full-access** Resend key (a sending-only key
cannot read received mail), created by the owner for this test only and
deleted right after; the key is typed at a hidden prompt and kept in
memory only. At most 8 emails are sent, only to the Resend receiving
address and the test addresses typed in; received emails also count
against the Free plan (100 a day, 3,000 a month, shared with staff
invitations). Results in `tools/resend-test/.out/` (git-ignored): IDs,
status codes, sizes and yes/no answers only.

**Step 2 result (2026-12-17, 11:25–11:27 PHT, run by the owner in a
console window Claude Code never read; 3 emails sent; temporary
full-access key deleted by the owner afterwards):** passed: a repeated
send with the same Idempotency-Key gave the same email and exactly one
copy arrived; received email is kept and listable with no webhook; the
first email reached the Gmail Inbox, not Spam; SPF, DKIM and DMARC
passed on the sent email and on the Gmail reply; the reply reached the
full `reply+<code>` address; its attachment (JPEG, 1.26 MB) downloaded
complete; a follow-up with In-Reply-To/References showed in the same
Gmail conversation (owner's look). Failed, one cause: our own
Message-ID was not seen on the arriving copy, so the Gmail reply's
In-Reply-To and References did not contain it (either Resend replaces
it or the API does not show it; the run kept no values, and the
re-run with the added diagnostics was skipped because the key was
already deleted). Not tested: Outlook (no address), large attachments
near the 20 MB limit, spam filtering of incoming junk. Results:
`tools/resend-test/.out/2026-12-17T03-05-36-139Z/` (git-ignored).

Hosting: a public HTTPS address is needed for the webhook; until then
the regular check works from this PC.

## What this plan does not do

No general inbox, no sync of unrelated mail, no conversations that
began outside Braunwork, no automatic linking to customers (a reply
joins its inquiry; the inquiry's customer link stays a staff decision),
no account, DNS or email setting changed without the owner.
