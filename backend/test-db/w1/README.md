# W1 local database tests — NOT YET RUN

Written 2026-12-02 for the W1 Website CMS (`backend/sql/w1_website_cms.sql`).
**Nothing in this folder has been executed.** The local database is on hold
until the owner decides how it may run (local port exposure, see `CLAUDE.md`).

## Rules

- Local Supabase database only (`127.0.0.1:54322`). `helpers.js` refuses any
  other target. Never run against the shared/hosted database.
- Needs Migration A **and** W1 applied locally. The tests stop with a clear
  message if either is missing.
- **Destructive to local W1 data.** W1 versions, events and the registry are
  append-only by design, so a run leaves rows behind and changes the local
  Contact/Footer drafts and published content. After every run, do the
  design's mandatory local rebuild: `db reset` → reapply Migration A → apply W1
  → MG-3 post-checks.
- One file at a time: `npm run test:db:w1` (separate from `npm run test:db`,
  which keeps running only the Migration A tests).
- W1 calls must use the `api()` connection: it logs in as `authenticator` and
  switches to `service_role`, the same path as PostgREST. The registration
  check refuses every other path, by design.
- If a check can't run or can't prove its requirement, stop and report.
  Don't weaken a test to make it pass.

## Order

1. `node backend/test-db/w1/scripts/harness.mjs` — preflight (P-A port
   owner before connecting, P-B local markers, W1 present, BYPASSRLS,
   monitoring rights, timeouts, no leftovers). FAIL = stop.
2. `node backend/test-db/w1/scripts/inventory.mjs inventory.json` — the
   R8.1 §2.2 inventory (W-T1-e/f/g). Then review it by hand.
3. `node backend/test-db/w1/scripts/probes.mjs inventory.json` — the R8.2
   §2.2 probe classes F, E, S with the R8.3 controls.
4. `cd backend && npm run test:db:w1`.
5. Mandatory local rebuild.

## Files

| File | Covers | Writes |
|---|---|---|
| `helpers.js` | Connections, fake staff, W1 calls, CS-1 consistency scan | — |
| `catalog.w1db.js` | FP-1/2/3/5, RA-2/3/4/5/8, CI-1, FK-1, RP-1, W-C-a, W-R-e/h, W-T1-d, W-RA-b, CT-1 | No |
| `content.w1db.js` | CT-2, plus backend rules = database rules | No |
| `transactions.w1db.js` | TX-1/2/3/5 (part)/6/7/10, SP-2, CK-9, W-T1-b | TX-3 only |
| `operations.w1db.js` | OK-1..OK-6, SV-6..9, RS-2, RS-4, DC-1, W-L-e, W-R-a/b/g/k, GL-1, W-RA-a (part), token hashing | Yes |
| `staffAndGuards.w1db.js` | AR-1..AR-5, AR-9, AD-5, FE-1, FE-9, EV-8, W-R-i, FK-5, RE-2/4/7 (database side) | Yes |
| `concurrency.w1db.js` | EV-3, S5 | Yes |
| `paging.w1db.js` | W-R-c, W-R-j | Yes |
| `pending.w1db.js` | Every other design test ID (187) as a TODO with its pass rule | No |
| `../localTarget.js` | P-A port owner, P-B local markers (shared with the Migration A helper) | No |
| `scripts/harness.mjs` | P-A, P-B, WK-0c, WM-0..WM-4, preflight | No |
| `scripts/inventorySpec.mjs` | The accepted R8.1 §2.1–2.2 inventory, allowlist and never-allowed list | — |
| `scripts/inventory.mjs` | W-T1-e, W-T1-f, W-T1-g, rule 4 | No |
| `scripts/probes.mjs` | R8.2 §2.2 classes F, E (parameters and literals), S; R8.3 controls; rules I-1..I-6 | Rolled back |

OK-*, SV-*, RS-*, DC-1, AR-1..3 and RE-* are tested here at database level
(the authenticator → service_role path). Their STACK runs (PostgREST over HTTP)
remain pending in `pending.w1db.js`.

## Still pending (in `pending.w1db.js`)

- **Fixture tests** that need deliberately broken helper functions or
  temporary owner-role membership (CK-2..CK-6, SV-1..SV-5, RS-1/3/5, DC-2/3,
  FE-2..FE-8, FK-2..FK-4, TX-8/9, W-C-c..W-C-f, W-RA-d, P-RA, MC-*).
- **Superuser tests** (`supabase_admin`, approved only for `track_functions`
  and replica mode): CK-8, RP-2..RP-8, W-C-h, MC-11.
- **Concurrency and witness runs**: LK-1..LK-14, S1..S4, S6..S8, W-L-a..h,
  WP-*, EV-4..EV-7.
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

## Assumptions to verify on the first run

- The local `authenticator` password is the CLI default (`postgres`);
  override with `TEST_DB_AUTHENTICATOR_URL` if not.
- `service_role` can run the plain `staff_profiles` writes that TX-1/TX-6
  use (the design states them as `service_role` writes).
- `postgres` can insert and delete fake `auth.users` rows (the seed does).
- P-A process names and P-B migration rows, as above.
- The candidate signatures in `scripts/inventorySpec.mjs` match PostgreSQL 17
  (the run records the actual ones and fails on any mismatch).
