# W1 local database tests — Session 2 passed 2026-12-09 (57/57)

Written 2026-12-02 for the W1 Website CMS (`backend/sql/w1_website_cms.sql`).
**Run against the local database on 2026-12-09: Session 1 passed 46 of 47
on the earlier migration hash, then 48/48 on the corrected migration (see
"Session 1 and the TX-1 finding" below); Session 2 passed 57/57 with the
Step D tests (see "Step D" below). W1 is not accepted.** The tests run
only through the protected session
`node tools/offline-db-session/run.mjs --online --w1-tests` (each run needs
the owner's approval; see "Protected session" below).

## Rules

- Local Supabase database only (`127.0.0.1:54322`). `helpers.js` refuses any
  other target. Never run against the shared/hosted database.
- Needs Migration A **and** W1 applied locally. The tests stop with a clear
  message if either is missing.
- **Destructive to local W1 data.** W1 versions, events and the registry are
  append-only by design, so a run leaves rows behind and changes the local
  Contact/Footer drafts and published content. Cleanup for the tests in the
  `--w1-tests` plan (decided 2026-12-09; these tests use no fixtures and
  change no triggers): the session applies the reviewed W1 rollback and
  requires E3 = E0 and D4 = D0 (schema, roles and data back at the session's
  own baseline) and no fake `w1-test-…` logins left. `db reset` (then
  reapply Migration A) is a fallback only, with its own approval. **Fixture
  sessions are different:** tests that use fixtures or change triggers
  (W-T1-h, W-T1-i, CK-4, CK-6, W-C-c to W-C-e and the other fixture groups)
  keep the design's mandatory rebuild (`db reset` → Migration A → W1 →
  post-checks); the rollback cleanup does not replace it.
- One file at a time, through the session only. `npm run test:db:w1` still
  exists but globs every `*.w1db.js` file including `pending.w1db.js`; it is
  not the approved way to run these tests.
- W1 calls must use the `api()` connection: it logs in as `authenticator` and
  switches to `service_role`, the same path as PostgREST. The registration
  check refuses every other path, by design.
- If a check can't run or can't prove its requirement, stop and report.
  Don't weaken a test to make it pass.

## Protected session (`--w1-tests`, added 2026-12-09, first run in Session 1)

`tools/offline-db-session/w1tests.mjs`, started by
`node tools/offline-db-session/run.mjs --online --w1-tests`:

1. All existing session protections first: firewall Block rules and Docker
   "Localhost only" (online only; `--offline`, `--mg2` together, unknown or
   repeated flags are refused), watchdog start gate, in-process guard,
   listener checks, P-A, P-B, the read-only preflight (W1 must not be
   applied yet) and the `authenticator` → `service_role` check.
2. Before Docker starts: the reviewed SQL hashes (from `mg2.mjs`) and the
   SHA-256 pins of every plan file and every repository file they import
   (`PINNED_FILES` in `w1tests.mjs`). Pins are checked again right before the
   first step. Any change to these files needs a new review and new pins.
3. The MG-2 sequence (diagnostic dry run, dry run, apply = MG-5, V1–V5, D2
   rules, rollback dry run), then the **explicit plan**, in this order:
   `scripts/harness.mjs` (gate: FAIL = no other step runs) →
   `scripts/inventory.mjs` → `scripts/probes.mjs` (skipped if the inventory
   fails) → `catalog` → `content` → `transactions` → `operations` →
   `staffAndGuards` → `concurrency` → `paging` (`*.w1db.js`, one
   `node --test` process each, TAP output). Nothing is globbed;
   `pending.w1db.js` and the Migration A `*.localdb.js` tests can never run.
4. Each step is a child process with a cleaned environment (only PATH,
   PATHEXT, SystemRoot, SystemDrive, windir, ComSpec, TEMP, TMP and
   `W1_TEST_RUN`), so the helpers use their local-only defaults. Output:
   `<outDir>/w1tests/<step>.log` and the scripts' JSON files (git-ignored).
5. Then: no test sessions or open transactions (waits up to 90 s), a count
   of leftover fake logins, and step 4 of MG-2 (W1 rollback, E3 = E0,
   D4 = D0) as the cleanup.

Results: **PASS** (all steps passed, cleanup verified), **TESTS FAILED**
(failing tests are findings; cleanup verified), **BLOCKED** (a safety or
cleanup problem). A safety stop (Supabase stopped, guard or watchdog trip,
sessions left before the rollback) never triggers a rollback or reset:
evidence only, and the owner decides the next step.

The inventory (`inventory.json`) still needs the manual review the design
requires; the session saves it for that.

## Catalog test corrections (2026-12-09, before the first run)

Migration A, a prerequisite, creates its two tables in `braunwork_private`
too. Two catalog tests counted schema-wide and would have failed:

- **CI-1 / W-C-a:** two unrelated `DEFERRABLE INITIALLY DEFERRED` foreign
  keys (`public_inquiry_submissions_inquiry_fk`,
  `inquiry_confirmation_emails_inquiry_fk`). Now: (A) deferrable
  constraints on, or pointing at, the 5 W1 tables and `staff_profiles` are
  exactly the 4 `website_operation_complete` triggers (same per-row
  assertions); (B) nothing else in any schema has that name; (C) the checker
  function is attached to exactly those 4 triggers. W1 only ever uses the
  named `SET CONSTRAINTS braunwork_private.website_operation_complete`, never
  `ALL`, so other deferrable objects cannot interact with it.
- **FK-1:** three more foreign keys in `braunwork_private`. Now: the
  foreign keys of the 5 W1 tables are exactly the 13 designed ones (same
  per-row assertions), and no other table has a foreign key into a W1 table.

## Manual order (reference only; use the session)

1. `scripts/harness.mjs`, 2. `scripts/inventory.mjs inventory.json` (then
review it by hand), 3. `scripts/probes.mjs inventory.json`, 4. the test
files, 5. cleanup — exactly what the session does.

## Files

| File | Covers | Writes |
|---|---|---|
| `helpers.js` | Connections, fake staff, W1 calls, CS-1 consistency scan | — |
| `catalog.w1db.js` | FP-1/2/3/5, RA-2/3/4/5/8, CI-1, FK-1, RP-1, W-C-a, W-R-e/h, W-T1-d, W-RA-b, CT-1; Step D: W-RA-c / RA-1, RA-6, RA-9 | No |
| `content.w1db.js` | CT-2, plus backend rules = database rules | No |
| `transactions.w1db.js` | TX-1/2/3/5 (part)/6/7/10, SP-2, CK-9, W-T1-b; Step D: W-T1-c cases 1 and 3 | TX-3 only |
| `operations.w1db.js` | OK-1..OK-6, SV-6..9, RS-2, RS-4, DC-1, W-L-e, W-R-a/b/g/k, GL-1, W-RA-a (part), token hashing | Yes |
| `staffAndGuards.w1db.js` | AR-1..AR-5, AR-9, AD-5, FE-1, FE-9, EV-8, W-R-i, FK-5, RE-2/4/7 (database side); G5B-1 (regression test, outside the 187-ID register); Step D: AR-7 | Yes |
| `concurrency.w1db.js` | EV-3, S5; Step D: W-L-b, W-L-d / LK-2 (both runs), LK-5 (both orders), S1 (both orders) | Yes |
| `paging.w1db.js` | W-R-c, W-R-j | Yes |
| `pending.w1db.js` | Every other design test ID (187) as a TODO with its pass rule, plus its classification (E1/E2/I/O) and coverage notes (2026-12-09). Register only, never in the session plan | No |
| `../localTarget.js` | P-A port owner, P-B local markers (shared with the Migration A helper) | No |
| `scripts/harness.mjs` | P-A, P-B, WK-0c, WM-0..WM-4, preflight | No |
| `scripts/inventorySpec.mjs` | The accepted R8.1 §2.1–2.2 inventory, allowlist and never-allowed list | — |
| `scripts/inventory.mjs` | W-T1-e, W-T1-f, W-T1-g, rule 4 | No |
| `scripts/probes.mjs` | R8.2 §2.2 classes F, E (parameters and literals), S; R8.3 controls; rules I-1..I-6 | Rolled back |

OK-*, SV-*, RS-*, DC-1, AR-1..3 and RE-* are tested here at database level
(the authenticator → service_role path). Their STACK runs (PostgREST over HTTP)
remain pending in `pending.w1db.js`.

## Session 1 and the TX-1 finding (2026-12-09)

**Session 1** (`--online --w1-tests`, local database only, migration
`4b37c519…`): **TESTS FAILED, 46 of 47 tests passed**, no blockers. MG-2
sequence passed; harness gate, inventory and probes passed; catalog 14/14,
content 2/2, transactions 9/10, operations 10/10, staffAndGuards 7/7,
concurrency 2/2, paging 2/2; nothing skipped. Cleanup verified: 0 test
sessions, 0 fake logins, W1 rollback applied, E3 = E0 and D4 = D0. Two
earlier attempts that day were BLOCKED before any SQL, most likely because
the PC's RAM was 98% full; start a session only with enough free memory
(the passing run had about 5.5 GB). Report (git-ignored):
`tools/offline-db-session/.out/2026-12-09T09-16-59-072Z-w1tests/`.

**TX-1 finding:** TX-1's preparation step (a direct name-only `UPDATE` of
`staff_profiles` through service_role) failed with `42501 permission denied
for schema braunwork_private`, so its BWTXN check was **not** reached. G5b
(`staff_website_identity_guard`, SECURITY INVOKER) declared a variable of
type `braunwork_private.website_requests`; PL/pgSQL resolves that type with
the caller's rights when it first prepares the function in a database
session, and service_role has no USAGE on the schema. TX-6 (same UPDATE)
passed only because TX-5 had already prepared G5b as `postgres` on the same
connection. Fail closed, not a security weakness, but order-dependent.

**Correction (approved 2026-12-09, commit `5f29a39`):** G5b
has no typed DECLARE and uses `PERFORM
braunwork_private.website_require_registration(...)`. Still SECURITY INVOKER;
no grant changes; direct website-access changes are still refused (G5a and
the registration check). New migration SHA-256 `114ea0a9…016da7b` (final
`COMMIT` on line 2815); rollback unchanged. TX-1 is unchanged.

**G5B-1** (new regression test in `staffAndGuards.w1db.js`): on a new
service_role connection, a name-only staff update succeeds (no earlier
preparation of G5b), a direct `can_manage_website` change is refused with
`42501`, and the staff row is unchanged after the rollbacks. **Register
classification:** G5B-1 is a project regression test for a finding, not one
of the design's test IDs, so it is **not** added to `pending.w1db.js`; the
187-ID count and the E1 accounting are unchanged.

**Session 1 re-run on the corrected migration** (2026-12-09, local database
only, migration `114ea0a9f99702f749320d77992258bd39a8eb82d707d10f8c4f9e093016da7b`):
**PASS, 48/48 tests passed, 0 failed, 0 skipped**, no blockers. TX-1 (BWTXN
now reached), TX-6 and G5B-1 passed; transactions 10/10, staffAndGuards 8/8,
all other files as before; harness, inventory and probes passed. W1 rollback
applied, E3 = E0 and D4 = D0: the local database is back at its baseline
(Migration A, no W1); the shared database was not touched. Report
(git-ignored): `tools/offline-db-session/.out/2026-12-09T09-41-12-610Z-w1tests/`.
This is **not** W1 acceptance: the 24 outstanding E1 checks below and the
other acceptance requirements remain.

## Step D (written 2026-12-09; run and passed in Session 2, 2026-12-09)

Nine database tests for the 11 E1 IDs that had no test. No database was
used to write them; they ran for the first time in Session 2 (below) and
all passed. W-T1-j was not added (proposed, not approved).

| Test | File | E1 IDs |
|---|---|---|
| W-RA-c / RA-1: exact privilege matrix | `catalog.w1db.js` | W-RA-c, RA-1 |
| RA-6: exact policy text | `catalog.w1db.js` | RA-6 |
| RA-9: schema USAGE | `catalog.w1db.js` | RA-9 |
| W-T1-c cases 1 and 3 | `transactions.w1db.js` | W-T1-c |
| AR-7: existing sync trigger | `staffAndGuards.w1db.js` | AR-7 |
| W-L-b | `concurrency.w1db.js` | W-L-b |
| W-L-d / LK-2 (commit run and rollback run) | `concurrency.w1db.js` | W-L-d, LK-2 |
| LK-5 (both orders) | `concurrency.w1db.js` | LK-5 |
| S1 (both orders) | `concurrency.w1db.js` | S1 |

- **Expected values.** The design's "6.5 matrix" and "Part 3.8 list" are
  not in the repository; the consolidated design names the reviewed SQL as
  the exact SQL. W-RA-c, RA-1, RA-6 and RA-9 therefore compare the database
  with the reviewed migration (and the baseline grants), not with an
  independent list. RA-6 compares PostgreSQL's deparsed policy text,
  predicted from the baseline dump's style: [VERIFY on first run];
  verified, the prediction matched (RA-6 passed in Session 2).
- **W-RA-c rule (Option A, approved 2026-12-09, `PROJECT_DECISIONS.md`):**
  `service_role` keeps its pre-existing whole-table INSERT and UPDATE on
  `staff_profiles` (baseline; the backend's staff writes use it). They also
  cover the guard-set `website_access_changed_txid`, and PostgreSQL cannot
  revoke one column from a table-level grant. W-RA-c therefore checks
  three things: (1) the exact privilege matrix, which includes this grant;
  (2) "columns set by guards are granted to nobody", meaning no INSERT or
  UPDATE (SELECT is part of the designed list, e.g. RA-3), with exactly
  this one exception, which must be present, not hidden; (3) privilege is
  not ability: through a `service_role` session, G5a must refuse (42501)
  direct changes of `website_access_changed_txid`, `can_manage_website`,
  `website_access_changed_by` and `website_access_request_id` on the seed
  staff member, and an INSERT that sets `website_access_changed_txid`; each
  attempt is rolled back and the seed row must be unchanged. The baseline
  `authenticated` SELECT also extends to the four new columns (RLS limits
  it to the user's own row); the test lists it as expected.
- **Lock tests.** One session holds its transaction open, the other is
  started, and the admin session confirms with `pg_blocking_pids` that it
  waits (and, where the pass rule names it, that it waits for a
  `staff_profiles` row) before the first one commits or rolls back. The API
  path has `lock_timeout` and `statement_timeout` of 8 s (WM-2, Session 1),
  so the wait must be seen within 5 s. Cleanup ends the holder first, so a
  failure never leaves a write running.
- **AR-7** compares the trigger and its function with the baseline (event
  types, columns, origin-only, owner, SECURITY DEFINER, `search_path`, and a
  SHA-256 of the body with carriage returns removed), then follows one fake
  staff member through insert, rename, website access grant (the directory
  row must not be rewritten), deactivation, reactivation and deletion.
- **Expected counts:** 57 tests: catalog 17, content 2, transactions 11,
  operations 10, staffAndGuards 9, concurrency 6, paging 2 (Session 2 ran
  exactly these).
- New SHA-256 pins for the four changed files in `w1tests.mjs`; every other
  pin, the SQL hashes and the plan are unchanged.

**Session 2** (2026-12-09, 18:39–18:42 PHT, `--online --w1-tests`, local
database only, migration `114ea0a9…016da7b`): **PASS, 57/57 tests passed,
0 failed, 0 skipped**, no blockers. Catalog 17/17, content 2/2,
transactions 11/11, operations 10/10, staffAndGuards 9/9, concurrency 6/6,
paging 2/2. The 9 Step D tests passed, so all 11 mapped E1 IDs are now
covered. W-RA-c (Option A): the exact privilege matrix matched, including
the one documented `service_role` exception, and G5a refused all five
direct-change attempts through `service_role` with 42501 (the seed staff
row was unchanged). Safety checks before the start passed (both firewall
Block rules, Docker "Localhost only", all five ports on 127.0.0.1 and ::1
only); the MG-2 steps, harness, inventory and probes passed. W1 rollback
applied, E3 = E0 and D4 = D0: the local database is back at its baseline
(Migration A, no W1). Supabase stopped; no listening ports or containers
left; the watchdog exited normally. The shared database was not touched.
Report (git-ignored):
`tools/offline-db-session/.out/2026-12-09T10-39-04-851Z-w1tests/`. This is
**not** W1 acceptance: 13 E1 checks (4 STACK, 8 fixture session, 1 blocked:
W-T1-h) and the other acceptance requirements remain.

## Still pending (in `pending.w1db.js`)

Classification (2026-12-09), **by priority**: 40 E1 (essential for the first
local verification), 4 E2 (essential before the shared database: MG-1,
MG-6, EX-2, TX-4), 98 Important, 45 Optional, 187 IDs in total.

**Priority is not acceptance.** The labels set the order of work. The
consolidated design's §9.3 "Mandatory checklist" lists whole test groups as
mandatory regardless of these labels, and every Optional entry falls inside a
listed group. **Open:** WP-2 is defined with WP-0/WP-1 (R8.6 §4.2), but §9.3
names only WP-0 and WP-1; its acceptance status needs clarification from the
source design and is not decided here.

**E1 status (updated 2026-12-09 after Session 2; one status per check; 27
of 40 covered, all run and passed; 13 outstanding):**

| Status | Checks | Count |
|---|---|---|
| Written and run | MG-2, MG-3, MG-4 (MG-2 local run) | 3 |
| Written and run in Session 1 (all passed on `4b37c519…` and again on `114ea0a9…`) | MG-5, WK-0c, WM-0..WM-4, W-T1-e/f/g, P-T1-d, FP-4, W-L-a | 13 |
| Written in Step D (9 tests), run and passed in Session 2 | W-RA-c, RA-1, RA-6, RA-9, W-T1-c (cases 1 and 3), AR-7, W-L-b, W-L-d, LK-2, LK-5, S1 | 11 |
| Requires STACK | W-T1-a, W-C-b, AR-6, RE-8 | 4 |
| Requires a dedicated fixture session with a mandatory rebuild | W-T1-i, W-T1-i-1, W-T1-i-2, CK-4, CK-6, W-C-c, W-C-d, W-C-e | 8 |
| Blocked by an unresolved prerequisite | W-T1-h (plpgsql_check and `supabase_admin` feasibility unverified; also needs STACK, the W-T1-i fixtures and the checklist below) | 1 |

- **Merged checks** take the status of their target: RA-1 is satisfied only
  when W-RA-c passes; LK-2 only when W-L-d (which now includes the LK-2
  rollback run) passes. Both passed in Session 2, so RA-1 and LK-2 are
  covered.
- **Step D** (written 2026-12-09; run and passed in Session 2, 2026-12-09):
  9 tests covering the 11 IDs above, see "Step D" above. It contains no
  STACK or fixture checks.
- **One set of PostgREST calls** (the six data-changing calls) serves W-T1-a,
  W-C-b (E1) and TX-4 (E2); each ID is counted under its own class.
- **Separate from the register:** the W-T1-h acceptance checklist (WK-0a,
  WK-0b, WC-1 to WC-3, WI-0, WI-1, WI-1h, WI-2 with E1–E9, WP-0), the
  conditions W-T1-h needs before it can pass. **Proposed, not approved:**
  W-T1-j (no `EXCEPTION` handlers) as a new E1 register entry; it was not
  added in Step D and is still not approved.
- A Session 1 or Session 2 pass is **not** W1 acceptance.

- **Fixture tests** that need deliberately broken helper functions or
  temporary owner-role membership (CK-2..CK-6, SV-1..SV-5, RS-1/3/5, DC-2/3,
  FE-2..FE-8, FK-2..FK-4, TX-8/9, W-C-c..W-C-f, W-RA-d, P-RA, MC-*).
- **Superuser tests** (`supabase_admin`, approved only for `track_functions`
  and replica mode): CK-8, RP-2..RP-8, W-C-h, MC-11.
- **Concurrency and witness runs**: LK-1..LK-14, S1..S4, S6..S8, W-L-a..h,
  WP-*, EV-4..EV-7 (W-L-b, W-L-d, LK-2, LK-5 and S1 were written in Step D and passed in
  Session 2;
  W-L-a is covered by FP-1).
- **STACK** (local PostgREST and Auth over HTTP): TX-4, OK/SV/RS/DC STACK runs,
  AD-1..AD-4, AD-6, AR-1..AR-8, RE-*, EX-1/3, CT-3, LOG-*, SP-1/4, W-R-d/f, W-T1-a.
- **HOSTED** (read-only, by the owner): EX-2, EX-4, EX-5, MG-6, H-T1-H1..H4.
- **Migration procedure** MG-1..MG-5: follow the accepted MG-2 checklist.
- **plpgsql_check / plan-tree inventory** (A1, B1, B2): plpgsql_check is
  approved in principle (Option A: install inside a transaction, then roll
  back) but not installed.

## Target protection

Both `helpers.js` files (W1 and Migration A) parse the connection URL into
explicit fields and give the client no connection string, because `pg` lets
`?host=` / `?port=` query parameters override the URL host. Query strings,
fragments, other protocols and any target but `127.0.0.1:54322` are refused.
Each `postgres` session must find the fake seed login `local-admin@example.test`
(from `supabase/seed.sql`), which the shared database never has. The W1
`authenticator` session can't read `auth.users`, so it must reach the same
server and database (server start time, database name, server port) that a
verified `postgres` session reached.

Two more checks in `../localTarget.js`, both fail closed:

- **P-A (port owner):** before the first connection, every listener on port
  54322 must belong to `com.docker.backend` or `wslrelay` (Docker Desktop's
  forwarders, observed 2026-11-30). An SSH tunnel, proxy or any other program
  there stops the run. Windows only; a query error stops the run.
- **P-B (local markers):** every `postgres` session must also find the two
  local-only helper migrations (`20261125235959`, `20261126000001`) in
  `supabase_migrations.schema_migrations`. They are never pushed to the
  shared database.

[VERIFY on first use] the exact process names and that `postgres` can read
`supabase_migrations.schema_migrations`; a mismatch stops the run.

**Residual risk, stated:** a remote connection now needs a program other than
Docker owning port 54322 (refused by P-A), the hosted password, and the seed
login plus the local-only migration rows existing remotely (refused by P-B).
None of these checks can prove the hardware location of the server; together
they make an accidental or casual misdirection fail.

## Rule T1 inventory (R8.1 §2, R8.2 §2.2, R8.3 §1)

`scripts/inventorySpec.mjs` holds the accepted inventory: R8.1 §2.2 entries
with their resolved functions (operators via `pg_operator.oprcode`), the W-T1-f
allowlist, and the never-allowed list. `scripts/inventory.mjs` checks:

- **W-T1-e:** every entry by exact signature; each operator's catalog function
  must match the design's name, otherwise FAIL for review (no assumption);
  volatility H6 `s`, `gen_random_uuid` `v`, everything else `i` or `s`.
- **W-T1-f:** in P0..P2 of the six functions, all of H6, and G0 up to its T1
  test: names only from the allowlist; no never-allowed function or
  statement; every operator token listed in the inventory.
- **W-T1-g:** no `DECLARE` initialisers. **Rule 4:** no column defaults on
  `website_requests`.

`scripts/probes.mjs` runs class F (every resolved function), class E (every
pre-registration expression, with parameters and with literals), class S (H6
with valid Contact, valid Footer and invalid content; P1 `SET CONSTRAINTS`)
and the R8.3 controls.

**W-T1-h and W-T1-i are not covered by these scripts** (text restored and
coverage corrected 2026-12-09; see the entries in `pending.w1db.js`). The
probes' C+1 and C+2 are positive controls of the probe method: a bare
transaction must get a transaction ID. W-T1-i-1 and W-T1-i-2 are different:
fixture copies of `website_save_draft` with that step at the start of P0,
which must end with exactly `BWTXN`. W-T1-h is the lock-witness proof
(R8.4 §1 as amended by R8.5–R8.7): witness controls WC-1 to WC-3, conditions
W1–W4, W6, W7 (W5 is supporting evidence only), proof links L1–L7. It needs
the witness harness, calibration (WK-0a/WK-0b), the inventory and runtime
controls WI-0 to WI-2 with E1–E9, the no-`EXCEPTION`-handler check W-T1-j,
the fixtures, and the mandatory rebuild after the fixture window. None of
these exists yet, and WK-0a/WK-0b, WC-1..3, WI-*, E1–E9, W-T1-j and WP-0 are
not in the 187-entry register.

**Not claimed / still unverified:**

- A text check and probes cannot prove how PostgreSQL plans each expression
  inside PL/pgSQL; the design keeps **manual review as the final authority**,
  and the plan-tree method (`debug_print_plan`, A1/B1/B2) needs a database.
- `array_agg_transfn` / `array_agg_finalfn` take an `internal` argument and
  can't be called from SQL; they run only inside the `array_agg` probe.
- **plpgsql_check** (approved in principle as Option A; not installed) can't be
  used now. Its README says `plpgsql_show_dependency_tb` lists functions,
  operators and relations; it doesn't mention casts or `LANGUAGE sql`
  functions, and covers whole functions, not the "before registration" part.

**Design notes (approved 2026-12-08):**

- **N1, R8.1 §2.2 erratum (no SQL change):** add row — *Inside H6 ·
  `octet_length(p_content::text) > 8192` (SQL line 556), `char_length(p_content
  ->> 'email') > 254` (line 574) · `int4gt(int4,int4)` · i.* It runs before
  registration (H6 is called in `website_save_draft` P0, line 1950, before the
  registry INSERT at line 1962) and was omitted from the original table. The
  inventory and probes include it.
- **N2: withdrawn.** The literal is the path operand in H6 line 601,
  `v_label #>> '{}'`: `#>>` takes `text[]`, so `'{}'` becomes `text[]` through
  `array_in`, as R8.1 §2.2 says. No discrepancy.
- **N3, PostgreSQL 17 naming differences** (from the `REL_17_STABLE` catalog
  source; wording only, no behaviour difference; the run still fails for
  review on any live difference):

  | Design text | PostgreSQL 17 catalog |
  |---|---|
  | `array_position(anyarray,anyelement)` | `array_position(anycompatiblearray, anycompatible)` (oid 3277) |
  | `textoctetlen` | `octet_length(text)` (oid 1374), internal source `textoctetlen` |
  | `textlen` | `char_length(text)` (oid 1381), internal source `textlen` |
  | `array_agg_transfn` / `array_agg_finalfn` | called as the aggregate `array_agg(anynonarray)` (oid 2335); the helpers (oids 2333/2334) take `internal` and can't be called directly |

  All operator functions match the design names exactly (`#>>` resolves to
  `jsonb_extract_path_text`).

## Never-allowed list (R8.1 §2.1 rule 3, confirmed 2026-12-02)

| Item | Source |
|---|---|
| `pg_current_xact_id`, `txid_current`, `nextval`, `setval` | Design (R8.1 §2.1 rule 3; `nextval`/`setval` kept by R8.3 §1.1) |
| Row-locking statements, data-changing statements, temporary-table creation | Design (R8.1 §2.1 rule 3) |
| Any user function not in the inventory | Design (R8.1 §2.1 rule 3), enforced by the allowlist |
| `pg_advisory_lock`, `pg_advisory_xact_lock`, `set_config`, `pg_notify`, `dblink`, `lo_import`, `lo_export` | **Additional safeguards** added for these scripts, not original design requirements (kept by the owner's decision) |

## Assumptions checked on the first run (Session 1, 2026-12-09)

- The local `authenticator` password is the CLI default (`postgres`);
  override with `TEST_DB_AUTHENTICATOR_URL` if not. **Held.**
- `service_role` can run the plain `staff_profiles` writes that TX-1/TX-6
  use (the design states them as `service_role` writes). **Did not hold on
  a fresh connection** (TX-1 finding above); **holds after the G5b
  correction** (TX-1, TX-6 and G5B-1 passed in the re-run).
- `postgres` can insert and delete fake `auth.users` rows (the seed does).
  **Held** (0 fake logins left).
- P-A process names and P-B migration rows, as above. **Held.**
- The candidate signatures in `scripts/inventorySpec.mjs` match PostgreSQL 17
  (the run records the actual ones and fails on any mismatch). **Held**
  (inventory passed).
