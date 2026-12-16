# Customers: activation readiness and real-use test plan

Written 2026-12-16, after Customers Migration 1 was applied on the shared
database (P17 `COMMIT` 16:55 PHT). For the owner and the reviewer.
Nothing here has been done yet: **switching Customers on and every step
below need the owner's approval first.** Status record:
`PROJECT_STATUS.md`, "Customers (Migration 1)".

## 1. Readiness

| Question | Answer | Basis |
|---|---|---|
| Can the running backend support Customers? | Yes, once switched on. The owner's backend on this PC (`node --watch server.js`, port 5000, against the shared database) already runs the Customers code and answers `CUSTOMERS_DISABLED`. Nothing is deployed anywhere else. | Read-only GETs, 2026-12-16 about 16:57 PHT |
| Which settings matter? | Only `CUSTOMERS_ENABLED`, exactly `true`. It uses the existing Supabase settings (the signed-in person's own token); no new secret, key or service. `PROJECTS_ENABLED=true` (already on) is needed for the project parts (project card, "Create project from inquiry"). | `backend/server.js`, `backend/routes/customers.js` |
| Does the shared database match Migration 1? | Yes as of 16:55 PHT on 2026-12-16: checked inside the transaction before `COMMIT` and again from outside after it (4 tables, 12 policies, rights, 9 functions, 7 triggers, the inquiry column). Not re-read since (a new read needs approval). | `tools/shared-db/.out/2026-12-16T08-48-43-252Z-shared/phase-P17.json` |
| Are routes, pages and permissions consistent? | Yes in the tests: mocks (backend, frontend), the fake-API browser checks (62 Customers checks), real backend code against a throwaway database (stack check 38/38), and the database checks on the shared database with the real administrator and staff member (rolled back). | Section "Tests" in the status record |
| Can the administrator path be tested safely? | Yes, with clearly marked test records (section 3). But **test records cannot be fully removed by the application** (customers are archived, never deleted; history rows stay), and once any customer exists **the Migration 1 rollback refuses to run**: from then on problems are fixed forward (switch off, new migration). | `backend/sql/c1_customers_rollback.sql` |

**Unverified while Customers is off:** the pages and routes against the
real database through the real backend; a real staff member with
inquiry rights (none exists on the shared database); a project-only
staff member (nobody has project access); any staff sign-in on the
live system (deferred by the owner on 2026-12-15; invitations fail, see
`CLAUDE.md`, "Known risks" 4a).

**Risks before activation:**
- Personal data: names, emails, phones and notes of real customers will
  be stored. There is no export or delete function, no audit log beyond
  the link history, and no retention rule yet.
- Test records are permanent (archived, marked TEST).
- Anyone with inquiry rights sees every customer (by design).
- Rate limits are in memory, per backend instance (known risk 7).
- The code is committed on `arvin` but not pushed: losing this PC
  would lose it.

## 2. Activation procedure (when approved)

1. Commit A (Customers) is committed locally first, so the code that
   runs is recorded. Not pushed unless the owner asks.
2. Before: read-only GETs of the public website content and the public
   Portfolio list, kept as fingerprints (no approval needed, public).
3. Claude Code sets `CUSTOMERS_ENABLED=true` in `backend/.env` with the
   no-display program (one line added, nothing else changed or shown).
   The backend's watch mode restarts; the start-up line must say
   "Customer Management is on."
4. Checks without a login: `GET /api/admin/customers/access` 401;
   public website content and Portfolio list unchanged.
5. The owner signs in in a separate Edge window Claude Code opens; Claude
   Code runs section 3 there and never reads the password.
6. **If anything fails:** stop, set the switch back off the same way
   (stored data stays and the pages hide it), report. No rollback, no
   SQL.

## 3. Real-use test plan (administrator)

**Test record marking:** name `TEST Customer – activation check
2026-12-DD`; company `Test record – not a customer`; notes `Created by
Claude Code for the activation check on 2026-12-DD. Not a real
customer. Archived after the check.`; contacts `activation-test@example.com`
(a reserved domain that never delivers) and `+1 202 555 0100` (a
reserved fictional number). The same date marks every step.

| # | Step | Expected |
|---|---|---|
| 1 | Customer Management opens | List, search, Active / Archived / All counts; no error |
| 2 | Create the test customer with the email | Saved; appears in the list and in search by name and by email |
| 3 | Add the phone, edit its label, edit the company | Each saved; history unchanged (history records links only) |
| 4 | Add the same email again | Refused: already a contact of this customer |
| 5 | Open an inquiry chosen by the owner (see "Inquiry for the test") | Customer card shows; no automatic link |
| 6 | "Find a customer" → test customer → "Confirm link" (no contact boxes ticked) | Linked; inquiry's own name, email and phone unchanged; history shows the link |
| 7 | "Unlink" | Unlinked; history shows it; inquiry unchanged |
| 8 | Project card on "Test project (rename me)" → choose the test customer → Save, then remove | Only with the owner's OK for that project; link and removal in history |
| 9 | Archive, then try to link the archived customer | Archive works; linking refused |
| 10 | Unarchive, then archive again (final state) | Both work |
| 11 | After: public website content and Portfolio fingerprints; inquiry and project counts on the admin pages | Unchanged |

**Not in the plan unless the owner asks:** "Create customer from
inquiry" and "Create project from inquiry" on a real inquiry (each
leaves a permanent record: a customer, or a project that can only be
set to Cancelled); sending any email.

**Inquiry for the test:** the shared database holds 3 inquiries. The
owner names one that is a test inquiry. If none is a test, a new one
can be submitted through the public form with `activation-test@example.com`
(it stays as a permanent inquiry; if no Gmail mailbox is connected,
which was not checked, its confirmation job waits unsent and expires
after 30 days; if one is connected, a confirmation is emailed to that
address, which is a reserved example domain and receives nothing):
only with the owner's OK.

**Staff paths:** the database checks of 2026-12-16 already showed, with
the real staff member (no inquiry rights) inside a rolled-back
transaction, that they see no customer, contact, link or history. A
live check needs that staff member to sign in themselves, and the
inquiry-staff and project-only paths need someone's rights changed:
each is the owner's decision; until then they stay "not verified live".

## 4. Clean-up

- Final state: the test customer archived, its contacts may stay or be
  removed (contacts can be removed in the app), no inquiry or project
  linked.
- The customer row and its history rows stay: the application cannot
  delete them. Removing them needs a separately reviewed SQL script and
  the owner's approval; the recommendation is to leave the archived
  TEST record.
- Nothing is cleaned up without the owner's approval.
