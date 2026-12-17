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
| 4 | Sending behind a switch (provider choice in settings; Gmail stays the default): confirmations, staff replies, the new-inquiry notice | **Built 2026-12-17** (commit `9fe2105`; see "Steps 4–6 record") |
| 5 | Receiving: webhook, regular check, reply codes, held review page, delivery status | **Built 2026-12-17** |
| 6 | Tests: mocks, fake-API browser checks, real backend against a throwaway database with a fake provider | **Passed 2026-12-17** (stack check 38/38; the M2 SQL needed no change) |
| 7 | Shared database stage for Migration 2 | **Done 2026-12-17** (approved by the owner; P0 17:45, P20 17:46, P21 finished 17:48 PHT; every phase as expected; see "Step 7 record") |
| 8 | Live test with test addresses only, through the real backend | **Passed 2026-12-17** (approved by the owner; 18:26–20:40 PHT; all 9 tests passed, findings below; Gmail is the provider again; see "Step 8 record") |
| 9 | Switch confirmations and replies to Resend; retire the Gmail inbox listing and import (hidden, data kept) | **Done 2026-12-17** (approved by the owner; Resend is the provider since 22:55 PHT; replies come back on `mail.braunwork.com`; short live test passed; see "Step 9 record") |
| 10 | Disconnect Gmail only after step 9 is verified; Gmail tables and messages stay readable | **Done 2026-12-17** (approved by the owner; disconnected 23:32 PHT; Google's side not confirmed; see "Step 10 record") |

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

## Steps 4–6 record (2026-12-17, code and throwaway databases only)

Nothing here touched the shared database, Resend, Gmail or `.env`.
Gmail stays the provider until the owner switches (step 9).

**Settings (backend `.env`, entered by the owner, never by Claude Code):**

| Setting | Meaning |
|---|---|
| `EMAIL_PROVIDER` | empty or `gmail` (default, today's behaviour) or `resend`; any other value switches inquiry email OFF (fail closed) |
| `RESEND_API_KEY` | a Resend key; sending needs "sending access", the regular check of received mail needs "full access" |
| `EMAIL_FROM_ADDRESS` / `EMAIL_FROM_NAME` | the company sender (name defaults to "Braunwork Builders Corporation") |
| `EMAIL_REPLY_DOMAIN` | the receiving domain for `reply+<code>@…` addresses |
| `EMAIL_REPLY_CODE_SECRET` | 32–512 random characters; makes the reply codes; never change it once in use (old codes would stop matching) |
| `EMAIL_NOTICE_ADDRESS` | optional; where the "new inquiry" notice goes (off when empty) |
| `RESEND_WEBHOOK_SECRET` | optional (`whsec_…`); the webhook answers 404 without it |
| `EMAIL_RECEIVE_INTERVAL_MS` | optional; the regular check of received mail (default 5 minutes, at least 30 s) |

With `resend` and a missing or wrong value the backend starts, logs
"Inquiry email is OFF: <codes>", sends nothing and shows the codes in
Settings → System. The Gmail worker and the Resend worker never run
together.

**What was built:** `backend/services/` `emailSettings.js`,
`replyCodes.js`, `resendClient.js`, `resendMessages.js`,
`resendEmailStore.js`, `resendOutboundWorker.js` (confirmations and
notices), `resendReplyService.js` (staff replies),
`resendInboundService.js` and `resendInboundPoller.js` (received
mail); `backend/routes/resendWebhooks.js`
(`/api/webhooks/resend`, signed) and `receivedEmails.js`
(`/api/admin/received-emails`, administrators); changes in
`routes/inquiries.js`, `routes/settings.js`, `server.js`; on the
page: delivery status under a sent reply, a reply to a received email,
the administrators' "Received emails to review" panel on Inquiries, and
the email settings in Settings → System.

**Rules kept in code:** every send has a fixed body and a
send-only-once key (`confirmation/<submission>`, `notice/<inquiry>`,
`reply/<request>`); an unsure result (timeout, network, 408, 409, 5xx)
is "uncertain" and only ever repeated with the same key; 401/403/429
wait and try later; other refusals are "failed". The reply code is
registered (hash only) before every send. Received mail is matched by
reply code; a sender who is not the inquiry's email or a contact of its
customer, an unknown code, or failed SPF and DKIM is held for an
administrator. Attachments: the import limits (10, 20 MB each, 25 MB
total, type checked from the content), private Storage. The
notice holds the name, category, subject and time only.

**Tests:** backend 482/482 (40 of them new); frontend, shared and tools
328/328; lint and build pass; browser checks with the fake API all
pass (Gmail mode; the new panel and badges have no browser check yet).
**Stack check** `tools/email-sql/stack-check-m2.mjs` (real backend code
→ real PostgREST → a throwaway database with M2; Resend and Storage as
stand-ins in memory; every other address refused): **38/38**, covering
confirmations (sent, an unsure send repeated gives one email, a refusal
tried again), the notice, staff replies through the real route (sent,
replay, unsure then "Check delivery status", staff without rights
refused), received mail through the regular check (attached with its
attachment, held for an unknown sender and an unknown code, nothing
stored twice), a reply to a received email (In-Reply-To = its
Message-ID), the signed webhook (delivery event, received email, wrong
signature refused) and the held-email decisions (staff refused, attach,
reject, deciding twice refused). Build the throwaway chain first
(`rehearse-m2.mjs` header), remove the container and network after.

**Known limitations:**
- Old Gmail-imported messages have no stored Message-ID, so a Resend
  reply to them does not thread.
- Gmail confirmation jobs still "uncertain" at the switch are left
  alone by the Resend worker and expire after 30 days.
- If Resend keeps an error answer for a key, a "try later" send may
  keep failing until the key expires (24 h): a delay, never a
  duplicate. Check at step 8.
- The webhook needs a public HTTPS address; until hosting exists the
  regular check (full-access key) is the way mail arrives.
- Seen with real Resend in step 8 (2026-12-17): sending, receiving,
  holding, decisions, threading and SPF/DKIM/DMARC. The signed webhook
  and delivery events are still not seen (no public address yet).

## Step 7 record (2026-12-17, runner and throwaway databases only)

The shared-database runner `tools/shared-db/apply.mjs` has two new
phases for Migration 2 (`--from=P20`), built like the Customers and A1
phases. Nothing has run on the shared database.

- **P20:** read-only readiness (every earlier stage there, W3,
  Customers and A1 exactly, nothing of M2 yet, the three tables M2
  changes in their state before it), the existing checks (rolled
  back), then a dry run of the pinned file with a check inside the
  transaction (ends in `ROLLBACK`; exports and stored rows must be
  unchanged).
- **P21:** readiness again, then the file with the same check right
  before its `COMMIT`; afterwards a look from outside (five new tables,
  thirteen functions, two read policies, the three changed tables
  exactly "before + the designed changes", everything else and every
  stored row as before), the existing checks, the M2 checks
  (`tools/shared-db/sql/verify_m2.sql`: one fake inquiry and two fake
  received emails, rolled back; it never claims real confirmation jobs
  or notices), and the schema export (exactly 4 known lines rewritten,
  1342 added). Any failure after the start writes `P21_RECOVERY.txt`;
  nothing is undone automatically and no setting is changed.
- New files: `tools/shared-db/sql/m2_snapshot.sql` (read only),
  `m2_gate.sql` (the check inside the transaction),
  `verify_m2.sql`; `tools/email-sql/gate-check-m2.mjs` (proves the
  check refuses each kind of mismatch before the `COMMIT`);
  `tools/email-sql/prior-mail.mjs` (fake email history for the copy).
- Pins: the file `de601d17…` (unchanged since step 3); the composed
  scripts dry `5d6ffaae…`, apply `410813dd…`; structure after M2
  `18a76aa6…` (`LOCAL_EXPECTED.afterM2`).
- Results (throwaway containers, fake data): unit tests 53/53
  (`node --test tools/shared-db/`); the check inside the transaction
  41/41 (a control dry run plus 40 deliberate mismatches, each refused
  before the `COMMIT` with exactly the expected keys, nothing kept);
  the runner from P1 on a bare copy of the shared structure: every
  phase P0–P21 as expected, structure after M2 `18a76aa6…`;
  and the runner from P20 on a
  copy at the A1 state in use (fake data, backup copy on): every phase
  as expected, the same structure after M2. The A1 rehearsal on that
  copy: 84/84. The last P20 run and the 41/41 were on a copy that
  also had an email history like the shared database's
  (`tools/email-sql/prior-mail.mjs`: received, sent and internal-note
  messages, a Gmail attachment, a Gmail reply, and sent, uncertain and
  unconfirmed confirmation jobs): the new rules accepted those rows and
  every stored row was unchanged after the change.
- Found on the way: after A1, the Customers tables carry A1's two
  recorder triggers, so the M2 readiness expects Customers "plus the
  A1 recorders" (structure hash measured after A1). The two older rule
  lines that print differently on the shared database are not among
  the 4 lines M2 rewrites, so the line check holds there.
- **Lock risk on the live run:** the three `ALTER TABLE` statements
  wait at most 5 s for the inquiry tables. If the backend is busy
  with them at that moment, the change stops before anything is kept
  and can simply be started again. Recommended: the owner stops their
  backend for the few minutes of the run and nobody uses the admin
  pages, so the confirmation worker cannot hold those tables.
- After a successful live run nothing uses Migration 2 until
  `EMAIL_PROVIDER=resend` is set (step 9, owner's decision).

**Shared stage, 2026-12-17: PASS** (`node tools/shared-db/apply.mjs
--from=P20` in a console window the owner typed into; the owner's
backend was off throughout). P0 (17:45 PHT): the same database as
after A1 (`67304a56…4571ffb962`), nothing waiting or locked, backup
copy saved (26 tables). P20: readiness and the existing checks as
expected; dry run passed the check inside the transaction, `ROLLBACK`
(6.9 s); exports and every stored row unchanged. P21: readiness again,
the check passed, `COMMIT` (6.4 s); judged from outside without a
problem; every existing table's rows unchanged (the three changed
tables compared without the new columns); the existing checks and the
M2 checks (the five expected refusals) passed and were rolled back;
the five new tables empty afterwards; the schema export lost exactly
the 4 known lines and gained 1342; roles unchanged; no recovery
report. Shared structure after M2: `b0a40f3a…ccb00b75fcb` (differs
from the rehearsed `18a76aa6…` in the same two known lines). A second
run is refused by the readiness check. Nothing uses Migration 2 until
`EMAIL_PROVIDER=resend` is set (step 9).

## Step 8 record (2026-12-17, live system, test addresses only)

Approved by the owner ("yes, approve step 8"). For the test only, Claude
Code appended six settings to the owner's `backend/.env` in the
no-display way (`EMAIL_PROVIDER=resend`, the sender
`inquiries@mail.braunwork.com`, the reply domain (Resend's own
`…resend.app` receiving address), the notice address (the company
Gmail), a 60 s receive interval and a generated reply-code secret); the
owner added a temporary full-access Resend key `step8-test` themselves.
The owner submitted the public form and read the mailboxes; Claude Code
drove the admin pages in a separate Edge window the owner signed in to.

| # | Test | Result |
|---|---|---|
| 1 | Settings → System (backend): provider `resend`, ready, no problems, notice on, webhook off | Pass (the page does not show this part yet, see findings) |
| 2 | Public form (18:33 PHT) → exactly one confirmation in the test inbox; the inquiry shows "Sent" | Pass |
| 3 | New-inquiry notice in the company Gmail | Pass |
| 4 | Staff reply from the inquiry page (18:36) → 200, "Reply sent.", one copy received | Pass |
| 5 | Customer reply with a photo (18:52) → added to the inquiry with its attachment | Pass (recorded 18:53:41, within the 60 s check; it only looked late because the test window was paused, see findings) |
| 6 | Email from a second, unknown address to the same reply address (20:06) → held, "sender is not the inquiry's email"; SPF, DKIM, DMARC pass | Pass |
| 7 | Decisions: the held email attached to its inquiry; the two step 2 capability-test emails (held as "belongs to no inquiry", picked up by the 3-day look-back) rejected | Pass. "Deciding twice refused" was not tried live (unit and rehearsal tests cover it) |
| 8 | Second staff reply, answering the customer's reply → same Gmail conversation | Pass |
| 9 | Gmail "Show original" on that reply: SPF, DKIM, DMARC | Pass (all PASS) |

**Findings:**
- **The received-email check can stay quiet during an outage.** Later
  that evening the terminal showed this PC's connection failing for a
  while (`CLAIM_FAILED` again and again for the database, one
  `RESEND_NETWORK` for Resend); the check logs a list failure only once
  per code and never says when it works again. (Test 5 itself was not
  affected: recorded within a minute of arriving.) To fix: also log
  when it recovers, and a failure that goes on once an hour.
  Connections tested fine afterwards (12 of 12 to Resend and to
  supabase.com). The first email for test 6 never reached Resend (not
  in its received list); the second one arrived and was held at once.
- **Settings → System** does not show the inquiry email status the
  backend sends (and still shows only the Gmail sections). To fix.
- On a sent reply, "Sent" and ": No delivery report yet." break onto two
  lines. To fix. "No delivery report yet" stays until the webhook has a
  public address.
- The confirmation, notice and replies are plain text. The owner asked
  for branded emails with the logo (confirmation and replies) and a
  clearer "inquiry sent" message on the contact form.
- A hidden or minimised test window is paused by Edge: no requests, the
  sign-in is not renewed, pages stay on "Loading…". Keep it on screen.

**Left on the live system (test data):** the inquiry "TEST step 8 –
please ignore" (`e5fa05be-…`) with its confirmation and notice jobs, two
staff replies, the customer's reply and its photo (private bucket
`inquiry-attachments`), and the second sender's email attached to it;
the two rejected capability-test emails (`inbound_emails`, status
rejected; the 30-day purge runs only while Resend is the provider).
With these rows the Migration 2 rollback now refuses (the owner was
told before the test).

**Afterwards (by 20:40 PHT):** the six test settings were removed in
the no-display way and `.env` matched its fingerprint from before the
test; the owner deleted the Resend key `step8-test`, removed its line
and restarted the backend (20:40). Without the settings the provider is
Gmail again (the switch defaults to `gmail`); the System page was not
looked at afterwards (the test window had signed out). Step 9 (switch
for real) stays the owner's decision.

## After step 8: designed emails and fixes (2026-12-17, code only)

At the owner's request, with no database or settings change:
- **Designed emails (Resend only):** the confirmation and every staff
  reply now carry an HTML part in the Braunwork look (logo, ivory and
  bronze, dark name band), built by `backend/services/emailLayout.js`
  next to the unchanged plain text. Everything a person typed is
  escaped; the output has no dates or random parts (a repeated send
  stays byte-identical). The logo is the commit-pinned file in the
  public repository, as in the invitation template (if the repository
  is made private, the word "Braunwork" shows instead). The Gmail path
  stays plain text: its delivery check relies on the plain body, and it
  is retired at step 9, so the new look appears once Resend is the
  provider. The company notice stays plain (optional later). Note: an
  email that is still "unsure" from before this change and is repeated
  after it would be refused by Resend as a changed request; with
  Resend not in use nothing is affected.
- **Received-email check:** says "Received email check is working
  again." after a failure, and repeats a failure that goes on once an
  hour.
- **Settings → System:** a new "Inquiry email" section (Gmail, Resend,
  or setup incomplete in plain words, the new-inquiry notice, delivery
  reports); the Gmail section says "not in use" while Resend handles
  inquiry email.
- **"Sent / : No delivery report yet."** The screen-reader-only style
  was never defined, so that text (and two hidden labels) showed on
  screen. Defined in `src/styles/admin.css`.
- **Contact form:** after a successful submit an "Inquiry sent" window
  opens over the page, thanks the visitor by first name and names the
  address the team will answer; "Done" closes it. It promises no
  confirmation email (saving never depends on email).

Tests: backend 485/485 (with the new email and poller tests); frontend,
shared and tools 338/338 (System 8/8); browser checks all suites
passed (public 25/25 with the new contact-form checks, Settings 30/30).
**Short live check of the designed emails (2026-12-17, about
21:55–22:20 PHT, approved by the owner):** Resend on for the check only
(five test settings added and removed in the no-display way; no
new-inquiry notice; a temporary sending-only key `branded-test` the
owner created and removes). The owner sent one test inquiry ("TEST
branded emails – please ignore", stays on the live system); the page
showed the confirmation as Sent; one staff reply was sent from the
page. Both arrived designed in the test inbox. The owner found the logo
hard to see on the ivory card; of two options (dark band with a white
panel, or white top), the owner chose **the white top**: the logo
larger on pure white above a bronze line, for the confirmation and the
replies. Picture previews checked at desktop and phone width; the
changed design itself was not sent again.

## Step 9 record (2026-12-17, live system, test address only)

Approved by the owner ("go step 9", then "go A yup" for receiving on
the sending subdomain).

- **Receiving on `mail.braunwork.com`, not `reply.braunwork.com`**
  (a change from the design table above, chosen by the owner, option
  A): the Free plan's one domain both sends and receives. The owner
  switched on "Enable receiving" for `mail.braunwork.com` in Resend
  (region Tokyo) and added its MX record in Cloudflare (`mail` →
  `receive-apne1.forge.rmta.net`, priority 10); seen from outside
  (1.1.1.1 and 8.8.8.8) right after. `braunwork.com` itself and its
  other records are unchanged; the sending records under
  `send.mail.braunwork.com` stay. Every address at
  `mail.braunwork.com` now arrives at Resend: one without a valid
  reply code is held for review (`unknown_code`), never attached.
- **Settings:** the owner created a permanent **full-access** Resend
  key (suggested name `braunwork-backend`, not checked; full access is
  needed to read received replies while there is no public webhook
  address, and the working receiving check shows it has it) and entered it in
  `backend/.env` themselves. Claude Code added, in the no-display
  way: `EMAIL_PROVIDER=resend`, the sender
  `inquiries@mail.braunwork.com`, the reply domain
  `mail.braunwork.com`, the new-inquiry notice to the company Gmail
  address, a 60-second receiving check, and a newly generated
  `EMAIL_REPLY_CODE_SECRET` (never shown; **never change it**: every
  reply address already sent would stop matching). No webhook secret
  (no public address yet). The owner restarted the backend (22:55 PHT).
- **Gmail import retired in Resend mode (code):** the Gmail message
  list and import routes answer 409 `GMAIL_IMPORT_RETIRED` while
  Resend handles inquiry email, and the inquiry page hides "Import from
  Gmail". The Gmail connection routes stay (step 10 disconnects);
  messages imported earlier stay readable.
- **Settings → System (22:56 PHT, test window the owner signed in
  to):** Inquiry email "Sent through: Resend", new-inquiry notice
  switched on, delivery reports "Not set up" (expected without a public
  address), Gmail "not in use".
- **Short live test:** the owner submitted "TEST step 9 – please
  ignore" (22:57:51 PHT) with their own test address; the confirmation
  was sent at 22:58:07 (one attempt, status `sent`); the owner
  replied from the test inbox; Resend received the reply at 22:58:46
  and the backend attached it to that inquiry at 22:59:07 (inbound,
  sender equal to the inquiry's address, the reply text present,
  nothing held). The test inquiry stays on the live system.
- **Checks on the code:** backend 486/486; frontend, shared and tools
  338/338; every browser-check suite passed; lint, build and
  whitespace clean.
- **Risks kept:** the full-access key sits in `backend/.env` on this
  PC (it can also change the Resend account's domains; a hosted server
  needs its own secret store); the Free plan allows 100 emails a day
  and 3,000 a month, and received spam counts too; no delivery reports
  until the backend has a public address and a webhook secret.
- **Afterwards (owner):** both test emails arrived (the designed
  confirmation in the test inbox, the notice at the company address);
  the owner asked for the notice in the Braunwork look too. Done the
  same night: the notice now has a designed part (logo on white, "A new
  inquiry arrived", a From / Category / Subject / Received table) next
  to its unchanged plain text; still no customer address, phone or
  message in it. Pictures checked at desktop and phone width; backend
  487/487, lint clean. A notice that was still "unsure" from before
  this change and is repeated after it would be refused by Resend as a
  changed request (the only notice since the switch had already
  arrived).

## Step 10 record (2026-12-17, live system)

Approved by the owner ("yup go ahead"). The application has no
Disconnect button, so the backend's existing administrator-only route
(`DELETE /api/admin/gmail/connection`) was called from the test
window the owner signed in to, with the owner's own session. It asks
Google to revoke the stored key, deletes the encrypted key file on this
PC, then removes the "mailbox linked" record.

- **First attempt, 23:16:04 PHT: cut off, nothing changed locally.**
  The backend's watch mode (`node --watch`) restarted it in the same
  second, so the request ended with a connection reset. Gmail stayed
  linked and the key file stayed. Whether Google received the
  revocation is unknown. The owner's terminal showed only
  "Restarting 'server.js'" (no crash). Most likely cause: on this PC
  the watch mode restarts on any file activity in `backend/` (deleting
  a stray folder there at 23:25 restarted it too), and reading the key
  file, unread since Dec 7, updated its "last opened" time. Windows
  updates that time at most about once an hour, so the retry got past
  it.
- **Between the attempts (about 23:25–23:31):** a stop meant for the
  backend stopped the website's dev server instead, and a second
  backend copy was started; it could not take port 5000 and did
  nothing. The owner stopped the extra copy and restarted the website;
  one backend and the website were running again at 23:31.
- **Second attempt, 23:32:04 PHT: disconnected.** The backend did not
  restart during it. Answer: 502 "The connection was removed locally,
  but Google revocation could not be confirmed." (the documented answer
  when Google refuses the revocation, which is expected if the first
  attempt already revoked the key). Afterwards: the connection reads
  `connected: false`; the Dec 7 key file is gone; Settings → System
  still "Sent through Resend", ready, notice on.
- **Kept:** every Gmail message imported earlier stays on its inquiry;
  the Gmail tables are unchanged; the Gmail code stays (switching
  `EMAIL_PROVIDER` back to `gmail` would need a new connection).
- **Older key files:** two encrypted key files from 2026-11-26
  (earlier connections; the route deletes only the current one) were
  deleted at the owner's request the same night; the folder
  `backend/.google-oauth-secrets/` is empty.
- **Google's side (owner's look, same night):** the testing mailbox's
  Google Account, "Third-party apps & services", lists nothing related
  to Braunwork, so Google no longer gives the system access to that
  mailbox (most likely cancelled by the first attempt at 23:16).

## What this plan does not do

No general inbox, no sync of unrelated mail, no conversations that
began outside Braunwork, no automatic linking to customers (a reply
joins its inquiry; the inquiry's customer link stays a staff decision),
no account, DNS or email setting changed without the owner.
