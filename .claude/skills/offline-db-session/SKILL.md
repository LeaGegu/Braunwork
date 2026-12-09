---
name: offline-db-session
description: Run the local Supabase database safely — online with the verified two-layer protection (Windows Firewall Block rules + Docker "Localhost only"), or offline (Airplane mode) as the fallback. Use whenever an approved task needs the local database on 127.0.0.1:54322 (W1 MG-2 dry run or apply, W1 database tests, Migration A local tests, inventory/probes), or when the user says "offline session", "airplane mode run", "local DB session" or "run the local DB check". Never use it for the shared Supabase project.
---

# Local database session (online two-layer protection, offline fallback)

## Why this exists

The local Supabase stack (CLI 2.122.1) can publish its ports (54321–54327)
beyond localhost, and the CLI has no bind-address setting (see `CLAUDE.md`,
"Local port exposure"). The stack therefore only runs behind protection:

- **Online mode (default, verified 2026-12-09):** two independent layers.
  1. **Windows Firewall:** two permanent inbound **Block** rules, group
     `Braunwork local Supabase`, TCP and UDP, ports 54321-54327, profile Any,
     every remote address (IPv4 and IPv6). Block rules win over Allow rules.
  2. **Docker Desktop:** Settings → Resources → Network → **Port binding
     behavior = Localhost only** (`PortBindingBehavior =
     local-only-port-binding` in `%APPDATA%\Docker\settings-store.json`).
  The setting is never trusted on its own: every run checks the **actual
  listener addresses** (127.0.0.1 / ::1 only).
- **Offline mode (fallback, method of 2026-12-08):** the PC is disconnected
  (Airplane mode on, Wi-Fi off) for the whole session.

`tools/offline-db-session/run.mjs` does the work unattended, stops Supabase
and writes a report. While Supabase may be running, two checkers re-check the
protection and stop Supabase if anything fails:
- a **separate watchdog process** (`run.mjs --watchdog`, started before
  `supabase start`). Supabase only starts after **this** watchdog reports a
  passing first check: its heartbeat must carry this run's random ID, the
  watchdog's PID and the session's PID, be written after launch and be at
  most 15 s old; older heartbeat/trip files in a reused folder are moved
  aside (`*.stale-<time>`). Anything else fails closed. It keeps checking
  while long synchronous steps run (psql in `mg2.mjs`, P-A), starting a new
  check 1 s after the previous one ends (one online check took about
  4–6 s on this PC, measured 2026-12-09, so roughly every 5–7 s).
  It also tries to stop Supabase if the session process disappears or its
  own code hits an unexpected error, and records the trip in
  `watchdog-tripped.json`.
- the **in-process guard** (every 5 s, but only while the session's event loop
  is free). It also stops Supabase if the watchdog tripped or exited, or if
  the watchdog's heartbeat is stale (older than 15 s), unreadable or not its
  own; the session is then BLOCKED.
Neither is instant: detection can take about 5–7 s, then `supabase stop`
takes its own time (about 5 s with nothing running, in the 2026-12-09 test).
Layer 1 (the firewall) protects throughout.

**Limit:** if the watchdog process itself is killed outright (forced
termination, Node crash) or hangs, none of its code runs: it stops nothing
and writes no record. The session cannot see that (an exit or a stale
heartbeat) while its event loop is blocked by a synchronous command; the
in-process guard only notices once the event loop is free again. So during a
long synchronous step (psql, P-A) nothing reacts at once and automatic
stopping is not guaranteed in that window. The firewall Block rules remain
the independent protection during that time.

**Stop and cleanup:**
- `supabase stop` never runs in both processes at once. Whichever process
  first creates `supabase-stop.json` owns the attempt and records its
  result there; when the watchdog trips it claims the stop before writing
  its trip record. The other process waits for that result (at most 330 s,
  longer than the owner's own 300 s stop timeout) and runs **one** fallback
  stop only if the owner did not confirm exit 0 (failed, ended without a
  result, or no result in time).
- The in-process guard acts once: on its first failure it stops checking,
  records one blocker and requests the stop; MG-2 treats Supabase as no
  longer running from that moment.
- At the end the session asks its watchdog to exit (file
  `watchdog-end-requested`, written only after the stop and the checks
  after it). If it does not exit within 20 s, or within the stop wait while
  it is still stopping Supabase, it is terminated: its PID only, plus its
  own child processes. The result is BLOCKED unless its exit is confirmed.
- Residual risk: if the watchdog is force-killed while its own
  `supabase stop` is running, that CLI process keeps running, and the
  session's fallback stop may then overlap with it. Fail closed is preferred
  here: a second stop is safer than none.

## Never (no exceptions)

- Never touch the shared Supabase project: no `supabase link`, no `db push`,
  no hosted connection strings. Local target `127.0.0.1:54322` only.
- Never do more than the user approved **for this session**, in writing. The
  script without `--mg2` or `--w1-tests` runs the read-only preflight only.
  `db reset`, Migration A, W1 apply, W1 rollback or any write each need
  explicit approval and code added for that session (see "Extending").
  `--mg2` and `--w1-tests` each need their own approval for each run.
- Unknown or repeated flags, more than one output folder, `--mg2` together
  with `--w1-tests`, and `--w1-tests` with `--offline` are refused by the
  script (BLOCKED, nothing starts).
- Never create, change, disable or remove firewall rules, change firewall
  logging, or change Docker settings without the user's explicit approval.
  Never add an Allow rule for ports 54321-54327.
- Never print keys: the CLI's standard output is discarded on purpose. Never
  read `.env`.
- Never commit or push.
- Never edit `backend/sql/w1_website_cms.sql` or `w1_website_cms_rollback.sql`
  without a new review (check their SHA-256 against `CLAUDE.md`; `mg2.mjs`
  refuses any other hash).

## Choose the mode

1. Run the read-only check (starts nothing, changes nothing):
   `node tools/offline-db-session/run.mjs --check-protection`
   It reports the two Block rules (all properties), any Allow rule that
   overrides Block rules, the firewall profiles, the Docker setting and the
   current listeners on 54321-54327 (plus any Docker-owned listener).
2. `"ok": true` → **online mode**. Anything else → **stop and tell the user**
   what failed, in plain words. Don't repair it yourself (repair needs
   approval, see "Repairing the protection"). Offer the offline fallback.
3. Use the offline fallback also when the user asks for it, or when a
   one-off proof needs the offline state.

## Steps — online mode

1. **Confirm the approved scope** in one line (what the session will do and
   what it will not).
2. **Check it's safe to start:** `--check-protection` is ok, Supabase is not
   running (no listeners on 54321–54327, no `supabase_*` containers), and for
   MG-2 the W1 SQL hashes match.
3. **Start the script in the background** (Bash, `run_in_background: true`),
   from the repo root:
   `node tools/offline-db-session/run.mjs --online` (read-only preflight), or
   `node tools/offline-db-session/run.mjs --online --mg2` (preflight + the W1
   MG-2 session in `mg2.mjs`: diagnostic dry run, migration dry run, local
   apply + V1–V5, rollback dry run, local rollback apply, E3 = E0 / D4 = D0).
   Use `--mg2` only when the user has approved that exact scope again. Or
   `node tools/offline-db-session/run.mjs --online --w1-tests` (the W1
   database tests; see "W1 tests session" below), only when approved.
   Output: `tools/offline-db-session/.out/<timestamp>/` (git-ignored).
4. **Tell the user** (plain words, PHT): the PC stays online; no action is
   needed; please don't change Docker or firewall settings or restart the PC
   until the report is in. No Airplane mode.
5. **When the script finishes**, read `progress.txt` and `report.json`.
   Confirm Supabase is stopped (no listeners on 54321–54327, no `supabase_*`
   containers). If anything still runs, stop it with the cached CLI first.
6. **Report in plain words:** PASS/BLOCKED, what was checked (including the
   listener addresses per port, IPv4 and IPv6), any blocker and its cause,
   one next step. Times in PHT.

## Steps — offline mode (fallback)

1. Same scope confirmation and safety checks as online steps 1–2.
2. Start in the background: `node tools/offline-db-session/run.mjs --offline`
   (or `--offline --mg2`). It waits up to 45 minutes for the PC to go offline.
3. **Tell the user, in PHT (UTC+8), step by step** (Git Bash has no time-zone
   data: take `date -u` and add 8 hours by hand). Give the deadline (start +
   45 min) and the "safe to reconnect" time (go offline + 25 min; **30 min**
   with `--mg2`):
   > 1. Open **Settings → Network & internet**.
   > 2. Turn **Airplane mode On**.
   > 3. Check that **Wi-Fi is Off** too (Windows can keep Wi-Fi on in
   >    Airplane mode). Turn **Mobile hotspot Off** if you see it.
   > 4. Stay offline for **25 minutes** (30 with MG-2). Don't send me a
   >    message while offline (it can't reach me anyway).
   > 5. Afterwards, turn Airplane mode Off, reconnect Wi-Fi and type **done**.
   There are no pop-ups: messages from the script don't reach the user's
   screen. Don't promise any.
4. When the user says "done", continue with online steps 5–6.

## Stop conditions (built into the script; never weaken them)

Both modes: a missing cached image, any image download attempt, a port owner
other than Docker (`com.docker.backend`, `wslrelay`), P-A or P-B failing, any
preflight or MG-2 check failing.

Both modes, before anything runs: `LOCALAPPDATA` or `APPDATA` not set or not
a full local path (`C:\…`); the cached CLI folder not for `supabase@2.122.1`;
its package not `@supabase/cli-windows-x64` 2.122.1; the SHA-256 of
`supabase.exe` or `supabase-go.exe` not the pinned value (checked again just
before the start sequence); `--version` not reporting 2.122.1. The pins
match the official npm package (signature and provenance verified) and the
GitHub release archive; the files have no Windows code signature (see
`localPaths.mjs`).

Both modes: the watchdog start gate failing (no valid heartbeat from this
watchdog within 60 s, a heartbeat from another process, with an invalid
time or older than 15 s, or a failed first check; Supabase is then not
started); the watchdog tripping or exiting, or its heartbeat becoming stale
or unreadable, while Supabase may run; the session process ending while
Supabase runs (the watchdog stops it); the watchdog's exit not confirmed
at the end of the session.

Online mode, before start **and** repeatedly while Supabase may run (see
"Why this exists" for timing; Supabase is then stopped):
- either Block rule missing, disabled, or with any property different from
  the verified values (Inbound, Block, profile Any, TCP/UDP, 54321-54327,
  remote port/address Any, program Any, interface type Any, status OK);
- an inbound Allow rule that overrides Block rules; any of the effective
  (ActiveStore) Domain, Private or Public firewall profiles off or missing;
- Docker port binding behavior not `local-only-port-binding`;
- any TCP listener or UDP endpoint on 54321–54327, or any Docker-owned
  listener on any port, on an address other than 127.0.0.1 / ::1;
- after start: any of 54321, 54322, 54323, 54324, 54327 not listening.

Offline mode: any adapter up with an external address, or isolation lost
while Supabase runs; after start, any of the five ports not listening. The
actual IPv4/IPv6 listener addresses per port are recorded in `report.json`
(`offlineLocalhostEvidence`) as evidence for the Docker setting; a
non-loopback address is recorded, not a blocker, because the PC is offline.

The script reports BLOCKED. Fix the cause (with approval); never skip a check.

## Repairing the protection (only with explicit approval)

Run in an **administrator** PowerShell (the user clicks Yes on the Windows
prompt), then re-run `--check-protection`:

```powershell
$c = @{ Direction='Inbound'; Action='Block'; Profile='Any'; LocalPort='54321-54327';
        Group='Braunwork local Supabase'; Enabled='True' }
New-NetFirewallRule -DisplayName 'Braunwork local Supabase - block inbound TCP 54321-54327' -Protocol TCP @c
New-NetFirewallRule -DisplayName 'Braunwork local Supabase - block inbound UDP 54321-54327' -Protocol UDP @c
```

Docker: Docker Desktop → ⚙️ Settings → Resources → Network → Port binding
behavior → **Localhost only** → Apply & restart.
Undo (only if the user asks): `Remove-NetFirewallRule -Group 'Braunwork local Supabase'`;
Docker setting back to *Open (Default)*.

## Verification record (2026-12-09, a phone on the same Wi-Fi network)

- Rules read back exactly as above; no OverrideBlockRules; original firewall
  logging recorded (all Off) and restored afterwards.
- Control: a test page on TCP 54390 with a phone-only Allow rule was reachable
  from the phone (log ALLOW) — the phone test can see the PC.
- **Layer 1 alone (A1):** a test page bound to 0.0.0.0:54325 plus a
  phone-only Allow rule: the phone could not connect; the log showed 23 DROP
  lines from the phone, no ALLOW — the Block rule wins even over an Allow.
- **Layer 2 (B, C):** with "Localhost only", all five ports listened only on
  127.0.0.1 and ::1; localhost worked on IPv4 and IPv6; P-A and P-B passed;
  the phone could not reach any of the five ports (no log lines, no ALLOW).
- Temporary rules, test pages and test logging were all removed afterwards.

## Closed item: localhost-only proof offline (completed 2026-12-09)

Online, Docker already listened on localhost only **before** the setting was
changed (stage A2), so the before/after effect of the setting was not shown
online. In every earlier **offline** run, `com.docker.backend` listened on
`::`. **Completed** by the offline MG-2 run of 2026-12-09 (report
`.out/2026-12-08T18-19-26-172Z-mg2/`, `offlineLocalhostEvidence`): with the
setting on (`local-only-port-binding`), all five ports listened only on
127.0.0.1 and ::1 (IPv4 and IPv6), all Docker-owned; no non-loopback
address. Online safety never depended on it, because every
online run checks the real addresses, and it still does.

## Lessons learned (don't repeat these)

- **A disconnected adapter keeps its old IP.** Only count addresses on
  adapters whose status is Up (the script does this).
- **Airplane mode can leave Wi-Fi on.** Always ask for Wi-Fi Off explicitly.
- **Wi-Fi Direct** ("Local Area Connection* 2", the hotspot adapter) can be up;
  it's the hotspot adapter, so Mobile hotspot must be off.
- **No pop-ups reach the user.** Use fixed time windows.
- **imgproxy is not needed** (approved 2026-12-08).
- **Docker Desktop autostarts** with Windows; the script starts it if needed.
- **The user works in PHT**, and wants detailed step-by-step instructions for
  anything they do by hand.
- **The firewall log only shows a phone's attempt when something listens on
  the network address.** With localhost-only listeners the attempt is
  silently ignored and nothing is logged; that is not a failure.
- **Docker binding can differ between runs** (`::` in offline runs before
  the "Localhost only" setting; loopback only online and offline with it on,
  2026-12-09). Always check real addresses.
- **File names must not contain `:`** on Windows (it creates a hidden NTFS
  stream); `mg2.mjs` sanitizes its log names.
- Cached CLI: `%LOCALAPPDATA%\npm-cache\_npx\<folder>\node_modules\@supabase\cli-windows-x64\bin\supabase.exe`,
  where `<folder>` is computed from `supabase@2.122.1` (the same on every PC). The script checks the
  package version, the SHA-256 of both executables and `--version` before using it; anything else is a blocker.
  Plain `npx supabase` would download a newer CLI and images.

## W1 tests session (`--w1-tests`, added 2026-12-09, not yet run)

`node tools/offline-db-session/run.mjs --online --w1-tests`, online only.
Code: `w1tests.mjs` (unit tests: `w1tests.test.mjs`, no database).

- Same protections as every session (firewall + Docker check, watchdog start
  gate, guard, listeners, P-A, P-B, read-only preflight with W1 not yet
  applied, `authenticator` → `service_role` check).
- Before Docker starts: the reviewed W1 SQL hashes (pins exported by
  `mg2.mjs`) and the SHA-256 pins of every test file and every repository
  file they import (`PINNED_FILES`); re-checked before the first step. A
  mismatch is BLOCKED. Changing any pinned file needs a new review and pins.
- Runs the MG-2 sequence; between step 3 (rollback dry run) and step 4 (W1
  rollback apply) mg2's `afterRollbackDryRun` hook runs the explicit plan:
  `harness.mjs` (gate) → `inventory.mjs` → `probes.mjs` → `catalog`,
  `content`, `transactions`, `operations`, `staffAndGuards`, `concurrency`,
  `paging` (`*.w1db.js`). No globbing; `pending.w1db.js` and the Migration A
  `*.localdb.js` tests can never run.
- Each step is a separate, asynchronous child process (the guard keeps
  running) with a cleaned environment (no `TEST_DB_*`, `DATABASE_URL`, `PG*`,
  `SUPABASE_*`, `NODE_OPTIONS`); killed at its time limit or as soon as
  Supabase stops.
- Cleanup: wait (max 90 s) until no test sessions or open transactions
  remain, count leftover fake `w1-test-…` logins, then step 4: the reviewed
  W1 rollback with E3 = E0 and D4 = D0. `db reset` is never run; it is a
  fallback with its own approval.
- Result: PASS, TESTS FAILED (findings; cleanup verified) or BLOCKED. A
  safety stop (Supabase stopped, trip, sessions left, or the pin re-check
  before the first step fails) is evidence only: no rollback, no reset; tell
  the user W1 may still be applied locally.
- Tell the user it takes longer than MG-2 (tests run between apply and
  rollback). Report per step: pass/fail counts and the log file name.

## Extending for an approved task

Add the approved steps to `mg2.mjs` (or a new module run by `run.mjs` behind
its own flag) **after** the listener, P-A/P-B and preflight checks and
**before** the final stop, each as one logged step that fails closed (any
error → stop Supabase → BLOCKED). Keep the guard running. For SQL:

- Run files with `docker exec -i supabase_db_Braunwork psql -U postgres -d
  postgres -X -v ON_ERROR_STOP=1` (never as a CLI migration).
- Dry runs use a copy with the final `COMMIT` changed to `ROLLBACK`, in one
  `psql` session, and must end in `ROLLBACK`. The diagnostic dry run uses
  `ON_ERROR_ROLLBACK=on` and `ON_ERROR_STOP=0` to list every error at once.
- Take before/after exports and data fingerprints and compare them where the
  plan requires it (e.g. MG-2: E3 = E0, D4 = D0 after rollback).
- Destructive runs need a verified cleanup. For the tests in the
  `--w1-tests` plan (no fixtures, no trigger changes) this is built into
  `--w1-tests` (W1 rollback, E3 = E0, D4 = D0, decided 2026-12-09);
  `db reset` → reapply Migration A is a separately approved fallback only.
  Fixture sessions (tests that use fixtures or change triggers) keep the
  design's mandatory rebuild afterwards (`db reset` → Migration A → W1 →
  post-checks); each needs its own design and approval.

Lint, syntax-check and test after every change: `npx eslint tools/offline-db-session`,
`node --check tools/offline-db-session/run.mjs` and
`node --test tools/offline-db-session/` (starts nothing). Show the user and ChatGPT
the planned steps before the session.
