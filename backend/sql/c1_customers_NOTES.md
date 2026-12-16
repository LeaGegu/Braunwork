# Notes on `c1_customers.sql` (Customers, Migration 1)

Written 2026-12-16, before the shared stage; updated the same day after
it. These notes correct the file's header without changing the file
itself: `c1_customers.sql` is pinned by its SHA-256
(`c969c57b28b56d33066e6e02f9b3dc3cde50c62a470e9242108f66b8c67cc2d4`, final
`COMMIT` on line 745) in `tools/shared-db/apply.mjs`, so its text stays
exactly as it was rehearsed and applied. The same goes for
`c1_customers_rollback.sql`
(`22e8e0a58f65926a28c7e200bd7d4464c4c7f6728eb8b24fa4b6667c88fb3d1c`).

## Status: APPLIED on the shared database (2026-12-16). Never run it again.

- **Applied on 2026-12-16** through `node tools/shared-db/apply.mjs
  --from=P16`, in a console window only the owner typed into. P17
  ended in `COMMIT` at about 16:55 PHT (08:55 UTC); every check before
  and after the `COMMIT` passed; no recovery report was needed and
  nothing was undone. Record: `PROJECT_STATUS.md`, "Customers
  (Migration 1)", and `CLAUDE.md`, "Customers (C1)".
- **Never run `c1_customers.sql` on the shared database again.** The
  runner's readiness check refuses a second run, and any later change
  needs a new, separately reviewed and approved migration. Both files
  are final: never edit or regenerate them.
- **The rollback has never run on the shared database.** Running it
  would need the owner's own approval; it refuses while any customer
  data exists.
- **Customers stays switched off** (`CUSTOMERS_ENABLED` is not
  `"true"`). Switching it on is the owner's separate decision.

## Approval history

1. 2026-12-16: the SQL, its rollback and the runner phases P16/P17 were
   written and rehearsed on throwaway databases only; the owner held
   back approval and asked for every critical check to run inside the
   transaction before `COMMIT` (added: the composed script below).
2. 2026-12-16: the owner reviewed the final report and approved the run
   ("approve, start P16/P17").
3. 2026-12-16, after P16: the dry run on the shared database took 6.5 s,
   so `inquiries` could wait about 4–5 s during the change. Claude Code
   paused before P17 and asked; the owner approved P17 separately,
   accepting that wait.

## Outdated in the header

Lines 2–4 of `c1_customers.sql` say:

> PROPOSED / NOT APPROVED: needs the owner's approval before it runs on the
> shared database (it would be new phases of tools/shared-db/apply.mjs, not
> written yet).

Both parts are outdated. The phases exist: **P16** (readiness check, the
existing checks, dry run) and **P17** (readiness check again, the
change, then the checks from outside) in `tools/shared-db/apply.mjs`.
The owner approved the migration and it was applied (see above). The
header text stays because the file is pinned.

## How the runner uses the file

The runner never sends the file alone. It sends the file **unchanged**, with
two read-only blocks added around it in the same transaction
(`composeCustomers` in `tools/shared-db/apply.mjs`):

1. right after `BEGIN` and the two `SET LOCAL` lines: the values that must
   not change are read (from `tools/shared-db/sql/customers_snapshot.sql`);
2. right before the final `COMMIT` line: every table, column, constraint,
   RLS and forced RLS, policy, right, function, EXECUTE right and trigger is
   compared with the designed values, and the objects, roles, schemas and
   inquiry rows that must not change with how they were at `BEGIN`
   (`tools/shared-db/sql/customers_gate.sql`). Any difference raises an
   error, so `COMMIT` is never reached and nothing is kept.

Remove the two blocks and what remains is this file, byte for byte (a unit
test checks this). The two scripts the runner sends are pinned too
(`CUSTOMERS_COMPOSED`). The checks from outside after the `COMMIT` remain as
a second layer. If one of them fails, P17 stops and writes
`P17_RECOVERY.txt`. Nothing is undone automatically.

Rehearsal of the check: `node tools/customers-sql/gate-check-c1.mjs`
(throwaway container only).
