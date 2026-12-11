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
  It also stops Supabase if its own code hits an unexpected error, and
  records the trip in `watchdog-tripped.json`. **It cannot act after the
  session process dies** (static finding, 2026-12-11): it is started without
  `detached`, so it sits in the session's libuv job object and Windows ends
  it together with the session. After a session crash nothing stops
  Supabase automatically (consistent with P1 and D-1: VOID,
  REBUILD-REQUIRED, manual intervention may be needed).
- the **in-process guard** (`guardLoop.mjs`, since 2026-12-11): one check at
  a time, started 5 s after the previous one started (at once if that one
  took longer). Its PowerShell queries run **asynchronously**, so the
  session's event loop stays free for its database connections, IPC and
  timers; it still cannot run while the session is blocked in a synchronous
  step. It also stops Supabase if the watchdog tripped or exited, or if
  the watchdog's heartbeat is stale (older than 15 s), unreadable or not its
  own; the session is then VOID (before 2026-12-10: BLOCKED).
  `--check-protection` also runs this asynchronous form and needs it to pass.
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
  result there. When the watchdog trips it first commits the trip
  (`watchdog-trip-committed`, exclusive), then writes its trip record (on
  every trip), then terminates a registered W1 test step process (exit
  verified; a step still starting is waited for, at most 10 s), and only
  then claims the stop. A living session sees the commit at its next check
  (every 1 s while a step runs, before every step, at
  least every 5 s through the guard, only while its event loop is free;
  not instant) and then starts no new step or cleanup, terminates its own
  step processes and requests the stop; it may claim the stop first, and
  the watchdog then waits. Since 2026-12-10 (D-1/C1) the watchdog writes
  the REBUILD-REQUIRED marker right after committing the trip, and the
  session writes it before any abnormal stop, so it exists **before** the
  stop starts. The other process waits for that result (at most 330 s,
  longer than the owner's own 300 s stop timeout) and runs **one** fallback
  stop only if the owner did not confirm exit 0 (failed, ended without a
  result, or no result in time). This stop ownership rule was **approved by
  the owner as D-4 on 2026-12-10** (awaiting confirmation before that).
- The in-process guard acts once: on its first failure it stops checking,
  records one blocker and requests the stop; MG-2 treats Supabase as no
  longer running from that moment.
- At the end the session asks its watchdog to exit (file
  `watchdog-end-requested`, written only after the stop and the checks
  after it). If it does not exit within 20 s, or within the stop wait while
  it is still stopping Supabase, it is terminated: `kill()` on the handle
  Node holds for it (that process only; no taskkill since 2026-12-11), then
  one 10 s wait. Unless its exit is confirmed the session is VOID (before
  2026-12-10: BLOCKED).
- **Step processes (termination design, implemented 2026-12-11):** only the
  registered step process is ever terminated, always through a process
  handle (session: Node's own handle; watchdog: a handle its helper opens
  first, then checks identity on). No `taskkill /T` anywhere. The step's
  non-detached child processes end with its job; after any abnormal end a
  read-only check lists processes started under it that still run; any
  survivor, error or time-out is SAFETY (VOID, REBUILD-REQUIRED), and
  nothing is terminated. W1 sessions refuse any runtime other than Node
  v26.13.0 with libuv 1.52.1. Not covered: detached children, children of
  non-Node programs, failed job assignment; the check is not complete.
- Residual risk: if the watchdog is force-killed while its own
  `supabase stop` is running, that CLI process ends with the watchdog's
  job (libuv), but its own Go child processes may keep running, and the
  session's fallback stop may then overlap with them. Fail closed is
  preferred here: a second stop is safer than none.

## Fail-safe model (D-1 to D-5, approved by the owner 2026-12-10)

The final G3 review (2026-12-10) was NOT APPROVED (P1 watchdog survival,
P2 process containment, P3 database quiescence). The owner chose **fail
safe** instead of proving automatic recovery. Implemented 2026-12-10
without any database (not yet run; awaiting a new G3 review):

- **VOID:** any abnormal outcome after Supabase started (trip, SAFETY, any
  blocker, unconfirmed process exit, MG-2 failure or timeout, failed
  rollback or rebuild) is **VOID**, never PASS. Nothing is claimed as
  cleaned up or restored. Automatic crash recovery is **not** claimed.
  Results: PASS, TESTS FAILED, VOID, BLOCKED (stopped before Supabase
  started).
- **Marker** `tools/offline-db-session/.out/REBUILD-REQUIRED` (C1): written
  atomically before any stop; also written as "planned" by `--w1-tests`
  and `--w1-fixtures` right after E0 and before their first SQL statement,
  and by `--r0` before its `db reset`. While it exists the preflight
  refuses every session except the rebuild route. Never delete, rename or
  edit it on your own: report it to the user. Never move a marker aside
  without the owner's explicit written approval for that case.
- **SESSION-IN-PROGRESS marker** `tools/offline-db-session/.out/SESSION-IN-PROGRESS`
  (G3 round 2, 2026-12-10; not yet run): created before anything can start
  the stack, phases `preflight` → `stack-start` → `database-change`,
  cleared only at a completed end (report written, watchdog exit confirmed,
  Supabase stopped). If it is left (a killed run), every session is refused
  until `node tools/offline-db-session/run.mjs --resolve-session` (its
  **own approval**; read-only; never starts Docker, stops Supabase or
  terminates anything) has run. If something still runs, that route is
  BLOCKED and the user must stop it by hand first (separately approved).
  From `stack-start` on it writes REBUILD-REQUIRED. Never delete or move
  this marker yourself.
- **Baseline manifest** (`baselineManifest.mjs`, round 2): the only trusted
  baseline, in reviewed code. **REVIEWED** since 2026-12-11 (values
  approved by G3, activated on the owner's instruction), but its `r0`
  record is still empty, so today `--w1-tests` and `--w1-fixtures` stop
  before anything starts. `--r0` passes the manifest gate (it still needs
  its own approval and no markers); `--rebuild` also needs the
  REBUILD-REQUIRED marker. In `--r0`/`--rebuild` the `authenticator` →
  `service_role` check is evidence only. Never fill it in or change it yourself
  outside an approved, reviewed change; never copy a run's result into it.
  There is no `BASELINE-REFERENCE.json` any more (never create one).
- **Rebuild route:** `node tools/offline-db-session/run.mjs --online
  --rebuild` (online only; only while the marker exists; its **own
  approval**). Pinned `db reset` → P-B → Migration A → schema/roles =
  the reviewed manifest → seed profile = fresh seed → no W1 objects; only
  then is the marker renamed to `REBUILD-REQUIRED.cleared-<time>.json`.
  Any failure: the marker stays, manual intervention may be needed (tell
  the user exactly what failed).
- **R0:** `node tools/offline-db-session/run.mjs --online --r0` (its **own
  approval**; only with a reviewed manifest and no marker): the first
  verified rebuild, which checks the manifest itself. A reviewer records a
  passing R0 in the manifest; W1 sessions need that record.
- **Leftover processes** (C2): checked before anything starts, again right
  before `supabase start` and again right before the first SQL statement.
  The session refuses to run while node runs this harness's `run.mjs`, a
  W1 test file or script, or a Migration A `*.localdb.js` test; while
  `docker exec` into `supabase_db_Braunwork` runs anything; while any
  Supabase CLI process or host `psql` runs; while node names the session
  tool or the database tests in any other form (including the harness unit
  tests: don't run them during a session); while host `pg_dump`,
  `pg_dumpall` or `pg_restore` runs; while `docker exec` into any
  container (or by ID) runs, or a docker command names `supabase_db` or
  54322; while node runs `server.js` (the backend); or while such a program's
  command line cannot be read. A Supabase container that is already
  running also blocks (nothing is stopped). It never terminates anything.
  Don't terminate them yourself either: report the PIDs to the user.
- **Accepted limitations:** P1, P2, P3 above. A run killed outright leaves
  SESSION-IN-PROGRESS (and its `report.json` says `RUNNING`): read it as
  VOID; the resolve route handles it. The P1/P2 experiment plan (Revision 9) is
  shelved (`docs/w1-archive/`), not run.

## Never (no exceptions)

- Never touch the shared Supabase project: no `supabase link`, no `db push`,
  no hosted connection strings. Local target `127.0.0.1:54322` only.
- Never do more than the user approved **for this session**, in writing. The
  script without a session flag runs the read-only preflight only.
  `db reset`, Migration A, W1 apply, W1 rollback or any write each need
  explicit approval and code added for that session (see "Extending").
  `--w1-tests`, `--w1-fixtures`, `--rebuild`, `--r0` and
  `--resolve-session` each need their own approval for each run (all but
  `--resolve-session` run `db reset` as part of the verified rebuild).
- `--mg2` is **retired** (2026-12-10): `--w1-tests` runs the whole MG-2
  sequence. `--w1-tests` (and `--w1-fixtures`) remain the authorized
  database-changing test routes, each run separately approved; they run
  online only (two-layer protection). `--offline` is now used only for the
  read-only preflight.
- Unknown or repeated flags, more than one output folder, `--mg2`, two
  session flags together, a session flag with `--offline`, and
  `--resolve-session` with any other flag are refused by the script
  (BLOCKED, nothing starts).
- Never create, change, disable or remove firewall rules, change firewall
  logging, or change Docker settings without the user's explicit approval.
  Never add an Allow rule for ports 54321-54327.
- Never print keys: the CLI's standard output is discarded on purpose. Never
  read `.env`. Only exception (the `--w1-tests` `stack` step, written
  2026-12-09, revised after two G3 reviews, G3 not approved, not yet run):
  `w1stack.mjs` reads the local anon and service-role keys with `supabase
  status -o json`, accepts only local CLI keys, keeps them in memory,
  passes them to the test over IPC only (exact message shape, channel
  closed on every path; IPC instead of the planned fd 3: approved as D-4,
  2026-12-10) and redacts all test output, including any
  16-character piece of a key; they are never printed, logged or written.
  Approved (G3 follow-up, 2026-12-09): before any Supabase stop (by the
  session or by the watchdog), a running test step process is terminated
  (graceful, then forced, both time-limited) and its exit verified; only
  then does the stop start; an unverified exit is a SAFETY blocker (no
  cleanup or restoration is claimed). **Approved as D-4 (2026-12-10):**
  the bounds (5 s + 10 s per process, 30 s held pipes, 10 s for a step
  still starting), and that the stop still runs after an unverified exit
  (the session is then VOID and REBUILD-REQUIRED).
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
   running (no listeners on 54321–54327, no `supabase_*` containers), no
   marker in `.out`, and for a W1 session the W1 SQL hashes match.
3. **Start the script in the background** (Bash, `run_in_background: true`),
   from the repo root:
   `node tools/offline-db-session/run.mjs --online` (read-only preflight), or
   `node tools/offline-db-session/run.mjs --online --w1-tests` (the MG-2
   sequence plus the W1 database tests; see "W1 tests session" below), or
   `--online --w1-fixtures` (Session 4 plan) or `--online --r0`, each only
   when approved for that run.
   Or `node tools/offline-db-session/run.mjs --online --rebuild` (only
   while the REBUILD-REQUIRED marker exists; see "Fail-safe model"), only
   when approved.
   Output: `tools/offline-db-session/.out/<timestamp>/` (git-ignored).
4. **Tell the user** (plain words, PHT): the PC stays online; no action is
   needed; please don't change Docker or firewall settings or restart the PC
   until the report is in. No Airplane mode.
5. **When the script finishes**, read `progress.txt` and `report.json`.
   Confirm Supabase is stopped (no listeners on 54321–54327, no `supabase_*`
   containers). If anything still runs, stop it with the cached CLI first.
6. **Report in plain words:** PASS, TESTS FAILED, VOID or BLOCKED, whether
   the REBUILD-REQUIRED marker is present (`report.json`:
   `rebuildRequiredMarker`), what was checked (including the
   listener addresses per port, IPv4 and IPv6), any blocker and its cause,
   one next step. Times in PHT.

## Steps — offline mode (fallback)

1. Same scope confirmation and safety checks as online steps 1–2.
2. Start in the background: `node tools/offline-db-session/run.mjs --offline`
   (read-only preflight only; `--mg2` is retired). It waits up to 45
   minutes for the PC to go offline.
3. **Tell the user, in PHT (UTC+8), step by step** (Git Bash has no time-zone
   data: take `date -u` and add 8 hours by hand). Give the deadline (start +
   45 min) and the "safe to reconnect" time (go offline + 25 min):
   > 1. Open **Settings → Network & internet**.
   > 2. Turn **Airplane mode On**.
   > 3. Check that **Wi-Fi is Off** too (Windows can keep Wi-Fi on in
   >    Airplane mode). Turn **Mobile hotspot Off** if you see it.
   > 4. Stay offline for **25 minutes**. Don't send me a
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

Both modes, before anything starts (2026-12-10): a SESSION-IN-PROGRESS
marker (every route except `--check-protection` and `--resolve-session`);
the REBUILD-REQUIRED marker present (every session except `--rebuild`) or
absent (`--rebuild`);
a leftover or unidentifiable process (see "Leftover processes"), an
unreadable command line of such a program, or a failed process listing; a
Supabase container already running; for `--w1-tests`, `--w1-fixtures`,
`--rebuild` and `--r0`, a manifest that is not reviewed or committed
inputs that differ from it (W1 sessions also need the R0 record); for the
W1 sessions, an E0 that differs from the manifest or a leftover process
found right before the first SQL statement (no SQL runs).

The script reports BLOCKED (before Supabase started) or VOID (after). Fix
the cause (with approval); never skip a check.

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
- **Never run a periodic synchronous check in the session process**
  (2026-12-11, R0 VOID). The old guard ran its PowerShell checks with
  `spawnSync` from a 5 s `setInterval`; Node schedules the next run from the
  start of the callback, so once a check took longer than 5 s the session's
  event loop got about one turn per check. Every database round trip waited
  for such a turn; a connection after `db reset` exceeded PostgreSQL's 60 s
  `authentication_timeout` ("Connection terminated unexpectedly"). Earlier
  runs passed only because a check then took under 5 s. The guard is now
  asynchronous (`guardLoop.mjs`); keep it that way.
- **Check times vary a lot on this PC** (2026-12-11: one online protection
  check 5–7 s in sessions, once 14 s right after an idle period; Defender,
  background apps and battery power all play a part). The watchdog's
  heartbeat limit is 15 s, so a slow PC can VOID a session (2026-12-10:
  two VOID runs with RAM 98% full). Before a session: close heavy apps,
  keep the charger plugged in, and check the free memory.
- **Tell the owner before every session and wait for a calm PC**
  (2026-12-11, three VOID Session 3 runs). One run was cut off because the
  laptop was shut down in the middle of it; one because other heavy work
  (a video render) started during the final rebuild and a firewall query
  could not complete (the W1 rollback took 24 s instead of 0.3 s just
  before). Before starting: say that a session is starting and how long it
  takes; charger in; no shutdown, no sleep; about 4 GB of free memory; no
  render running; `--check-protection` in under about 12 s. If it is not
  calm, wait. Never close the owner's programs.
- **After a run that was cut off, Supabase comes back by itself.** The CLI
  creates its containers with the restart policy `unless-stopped`, so they
  start again when Docker Desktop starts (loopback only, behind both
  layers, but without a watchdog). Stop them with the pinned CLI
  (`supabase stop`) first, then `--resolve-session`, then `--rebuild`.
- **An outbound connection can sit on port 54321-54327** (the ports are in
  Windows' dynamic range). The checks look at listeners only, and Docker
  can still bind the loopback address (tested 2026-12-11), so this is not
  a blocker.
- **WSL2 CPU limit:** `%USERPROFILE%\.wslconfig` has `[wsl2] processors=8`
  (approved by the owner 2026-12-11) so the Supabase containers cannot take
  every CPU from Windows and the checkers.
- Cached CLI: `%LOCALAPPDATA%\npm-cache\_npx\<folder>\node_modules\@supabase\cli-windows-x64\bin\supabase.exe`,
  where `<folder>` is computed from `supabase@2.122.1` (the same on every PC). The script checks the
  package version, the SHA-256 of both executables and `--version` before using it; anything else is a blocker.
  Plain `npx supabase` would download a newer CLI and images.

## W1 tests session (`--w1-tests`, added 2026-12-09; Sessions 1 and 2 passed; STACK and the rebuild not yet run)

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
  `SUPABASE_*`, `NODE_OPTIONS`); killed at its time limit or once the
  session notices that Supabase is stopping (checked every 1 s). A step is
  never started after a committed watchdog trip (its intent record is
  written first, then the trip is checked). Output pipes that stay open
  30 s after a step's exit (a process it started may still run) are a
  SAFETY stop; that process is not terminated.
- Cleanup (since 2026-12-10, D-5/C3): wait (max 90 s) until no test
  sessions or open transactions remain, count leftover fake `w1-test-…`
  logins (evidence only), then step 4: the reviewed W1 rollback with
  E3 = E0 (D4 recorded, not claimed), then the verified rebuild against
  this session's E0. The STACK step deletes no Auth rows (C3). *(Sessions 1
  and 2 used rollback + E3 = E0 + D4 = D0 with `db reset` as a separately
  approved fallback.)*
- Result: PASS, TESTS FAILED (findings; rebuild verified), VOID or BLOCKED.
  A safety stop (Supabase stopped, trip, sessions left, or the pin re-check
  before the first step fails) is evidence only: no rollback, no reset; the
  marker stays; tell the user W1 may still be applied locally and that only
  the separately approved `--rebuild` route can run next.
- Tell the user it takes longer than MG-2 (tests run between apply and
  rollback). Report per step: pass/fail counts and the log file name.

## Extending for an approved task

Add the approved steps to `mg2.mjs` (or a new module run by `run.mjs` behind
its own flag) **after** the listener, P-A/P-B and preflight checks and
**before** the final stop, each as one logged step that fails closed (any
error → stop Supabase → VOID and REBUILD-REQUIRED). Keep the guard running. For SQL:

- Run files with `docker exec -i supabase_db_Braunwork psql -U postgres -d
  postgres -X -v ON_ERROR_STOP=1` (never as a CLI migration).
- Dry runs use a copy with the final `COMMIT` changed to `ROLLBACK`, in one
  `psql` session, and must end in `ROLLBACK`. The diagnostic dry run uses
  `ON_ERROR_ROLLBACK=on` and `ON_ERROR_STOP=0` to list every error at once.
- Take before/after exports and data fingerprints and compare them where the
  plan requires it (e.g. MG-2: E3 = E0, D4 = D0 after rollback).
- Destructive runs need a verified cleanup. Since 2026-12-10 (D-5) the
  `--w1-tests` sessions end with the W1 rollback (E3 = E0) and the
  verified rebuild (`rebuild.mjs`); D4 = D0 is no longer claimed there.
  Fixture sessions (tests that use fixtures or change triggers) keep the
  design's mandatory rebuild (`db reset` → Migration A → W1 →
  post-checks) and also end with the verified rebuild; each needs its own
  design and approval.

Lint, syntax-check and test after every change: `npx eslint tools/offline-db-session`,
`node --check tools/offline-db-session/run.mjs` and
`node --test tools/offline-db-session/` (no database or Supabase; some
tests start short-lived child Node processes and loopback test servers, so
run those only where that is allowed). Show the user and ChatGPT
the planned steps before the session.
