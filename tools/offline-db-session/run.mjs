// Local database session (unattended). See
// .claude/skills/offline-db-session/SKILL.md for the full procedure.
//
// Two protection modes; exactly one must be given:
//   --online   Two-layer protection (verified 2026-12-09): (1) the two
//              permanent Windows Firewall Block rules (group "Braunwork local
//              Supabase", inbound, TCP+UDP 54321-54327, all profiles, every
//              remote address) and (2) Docker Desktop "Port binding
//              behavior" = Localhost only. Both are checked before anything
//              starts, and the actual listener addresses must be 127.0.0.1 or
//              ::1 only. The PC stays online.
//   --offline  Fallback (method approved 2026-12-08): waits until the PC is
//              offline (Airplane mode on, Wi-Fi off) before starting.
//
// Sequence: protection check (online) or isolation wait (offline, up to 45
// min) -> Docker Desktop -> cached-image check -> start local Supabase with
// the cached CLI 2.122.1 -> listener address/owner checks -> P-A, P-B and the
// read-only MG-2 preflight queries -> [W1 session or rebuild] -> stop Supabase -> report.
// Protection is re-checked while Supabase may be running, and Supabase is
// stopped if anything fails: online = a Block rule missing, disabled or
// changed, a firewall profile off, the Docker setting not Localhost only, or
// any listener on 54321-54327 (or any Docker-owned listener) beyond
// 127.0.0.1/::1; offline = the network comes back. Two checkers do this:
//   - a separate watchdog process (this file with --watchdog), started before
//     `supabase start`. Its own loop is never blocked by this process, so it
//     keeps checking while long synchronous steps run here (psql in mg2.mjs,
//     P-A). A new check starts 1 s after the previous one ends; one online
//     check took about 4-6 s on this PC (measured 2026-12-09), so checks start
//     roughly every 5-7 s and detection can take that long. On a failed
//     check or an unexpected error in its own code it runs `supabase stop`
//     itself and writes watchdog-tripped.json. It is started without
//     `detached`, so libuv puts it into this process's job object
//     (KILL_ON_JOB_CLOSE): when this session process ends for any reason,
//     Windows ends the watchdog too. Its "session process ended" branch is
//     therefore effectively unreachable (static finding, 2026-12-11, not
//     observed): after a session crash nothing stops Supabase automatically
//     (consistent with P1 and D-1: VOID, REBUILD-REQUIRED, manual
//     intervention may be needed; automatic crash recovery is not claimed).
//   - an in-process guard (guardLoop.mjs): one check at a time, started 5 s
//     after the previous one started, or at once when that one took longer.
//     Its PowerShell queries run asynchronously, so they no longer block this
//     process's event loop (until 2026-12-11 they ran synchronously and
//     starved it, which made the R0 of that day VOID; see guardLoop.mjs). It
//     cannot run while this process is blocked in a synchronous step. It
//     also stops Supabase if the watchdog has tripped or died, or if its
//     heartbeat is stale (older than 15 s), unreadable or not its own.
// Limit: if the watchdog process is killed outright (forced termination,
// Node crash) or hangs, none of its code runs, so it stops nothing and writes
// no record. The in-process guard notices (exit or stale heartbeat) only once
// this process's event loop is free again, so during a long synchronous step
// nothing reacts at once; the firewall Block rules remain the independent
// protection meanwhile.
// Trip coordination (B1, G3 remediation 2026-12-09; tripGate.mjs): every
// watchdog trip first creates watchdog-trip-committed (exclusive), then
// writes watchdog-tripped.json, then handles a registered W1 step process
// (active-step.json), and only then claims the stop. The session checks that
// marker on every isRunning() call (fresh file check) and before every W1
// step start, AFTER writing its own intent record, so a step can neither
// start after a committed trip nor be missed by the watchdog. Seeing the marker triggers the same one-shot guard failure
// as the 5 s guard (terminate the session's step processes, verify, stop).
// Stop and cleanup: `supabase stop` is never run by both processes at once.
// Whoever first creates supabase-stop.json owns the attempt and records its
// result there; the other waits for that result (at most 330 s, longer than
// the owner's own 300 s stop timeout) and runs one fallback stop only if the
// owner did not confirm exit 0. The guard acts once: on its first failure it
// stops checking, records one blocker and requests the stop. At the end the
// session asks its watchdog to exit, terminates it if it does not (a kill
// on the handle Node holds for it; no taskkill), and reports BLOCKED unless
// its exit is confirmed.
// Arguments are checked first (sessionArgProblems in w1tests.mjs): an unknown
// or repeated flag, more than one output folder, or an unsafe combination
// starts nothing and reports BLOCKED. Without exactly one of --online /
// --offline it starts nothing and reports BLOCKED. Without a session flag it
// runs the read-only preflight only. Session flags (each online only, each
// its own session, each needing its own approval):
//   --w1-tests     Session 3: the MG-2 sequence (mg2.mjs) with the explicit,
//                  SHA-256-pinned W1 test plan (W1_TEST_PLAN) run through
//                  mg2's afterRollbackDryRun hook while W1 is applied; step 4
//                  (reviewed W1 rollback, E3 = E0) and the verified rebuild
//                  (rebuild.mjs; D-5) end it. D4 = D0 is not claimed (C3).
//   --w1-fixtures  Session 4 (G3 round 2, 2026-12-10): the same sequence with
//                  W1_FIXTURE_PLAN (harness gate, faultFixtures.w1db.js:
//                  W-T1-j, W-T1-i-0 control, W-T1-i-1, W-T1-i-2; then
//                  checkerFixtures.w1db.js, 2026-12-11).
//   --w1-publish   Session 5 (2026-12-11): the same sequence with
//                  W1_PUBLISH_PLAN (harness gate, then publish.w1db.js as a
//                  stack step through w1stack.mjs: one end-to-end publish
//                  through the real routes, D-2).
//   --rebuild      only the verified rebuild; the only session allowed while
//                  the REBUILD-REQUIRED marker exists.
//   --r0           R0, the first verification rebuild (G3 round 2): refused
//                  while REBUILD-REQUIRED exists; writes it as planned before
//                  `db reset`; passes only if a fresh rebuild from committed
//                  files equals the reviewed baseline manifest.
// --mg2 is retired (G3 round 2): --w1-tests runs the whole MG-2 sequence
// and stays the authorized (separately approved, online-only) test route;
// --offline is used only for the read-only preflight.
// Two routes without a protection mode: --check-protection (read-only
// report) and --resolve-session (G3 round 2: deals with a SESSION-IN-
// PROGRESS marker left by a session that did not finish; read-only checks,
// never starts, stops or terminates anything; its own approval).
// Baseline (G3 round 2): there is no trust on first use any more. Every
// comparison (a W1 session's E0, every rebuild) is against the reviewed
// baseline manifest in baselineManifest.mjs, which no run ever writes.
// Without status REVIEWED, every W1 session, --rebuild and --r0 is refused
// before anything starts. It is REVIEWED since 2026-12-11, so --r0 and
// --rebuild now pass this gate (each still with its own approval and the
// marker rules); W1 sessions also need its R0 record (recorded 2026-12-11
// after the passing R0). .out/BASELINE-REFERENCE.json is no longer read or
// written.
// Fail-safe model (D-1/C1/C2/C4, approved 2026-12-10; sessionGuards.mjs):
//   - before anything starts: an unfinished earlier session
//     (.out/SESSION-IN-PROGRESS) blocks everything except --check-protection
//     and --resolve-session; the REBUILD-REQUIRED marker
//     (.out/REBUILD-REQUIRED) blocks every session except --rebuild; leftover
//     or unidentifiable processes block (never terminated here; ambiguous
//     ones fail closed), re-checked right before supabase start and right
//     before the first SQL statement; a Supabase stack that is already
//     running blocks;
//   - every session then creates SESSION-IN-PROGRESS exclusively, before the
//     CLI check, Docker Desktop, the watchdog or supabase start, and records
//     its phase before each step (stack-start, database-change); it is
//     removed only at the session's completed end (final report written
//     atomically, watchdog exit confirmed, no container or listener left),
//     by moving it into the run folder. Killed, crashed or interrupted
//     sessions leave it, so a double hard kill can never look like "no
//     session was active"; such a run is VOID;
//   - W1 sessions write REBUILD-REQUIRED as planned after E0 and before their
//     first SQL statement (R0 before `db reset`); only a passing verified
//     rebuild clears it (renamed, kept as evidence);
//   - any abnormal outcome once Supabase may have started (watchdog trip,
//     guard failure, SAFETY blocker, unconfirmed step exit, MG-2 failure or
//     timeout, failed cleanup or rebuild, any blocker) writes the marker
//     atomically BEFORE the stop, and the result is VOID (never PASS). No
//     cleanup or restoration is claimed afterwards, and no automatic
//     recovery: a verified rebuild (and possibly manual work) is needed.
// NEVER done here: Migration A outside the verified rebuild, the Migration A
// database tests, pending.w1db.js, anything on the shared project. Any
// further task needs the user's explicit approval and its own addition.
// Never prints keys: the CLI's standard output is discarded.
//
// Usage (from the repository root, started in the background):
//   node tools/offline-db-session/run.mjs --online|--offline [outDir]   (read-only preflight)
//   node tools/offline-db-session/run.mjs --online --w1-tests|--w1-fixtures|--w1-publish|--rebuild|--r0 [outDir]
//   node tools/offline-db-session/run.mjs --check-protection
//   node tools/offline-db-session/run.mjs --resolve-session [outDir]
// Default outDir: tools/offline-db-session/.out/<timestamp> (git-ignored);
// read progress.txt and report.json there afterwards.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { StepError, prepareMg2, runMg2 } from './mg2.mjs';
import { makeDbTools, runRebuild } from './rebuild.mjs';
import { baselineGate, compareWithManifest } from './baselineManifest.mjs';
import { CANDIDATE_NAMES, SESSION_MARKER_FILE, advanceSessionMarker, atomicWriteJson, clearRebuildMarker, completeSessionMarker,
  createSessionMarker, leftoverPreflight, markerPreflight, parseProcessList, readRebuildMarker, readSessionMarker, rebuildMarkerPresent,
  resolveDecision, sessionMarkerPreflight, sessionMarkerPresent, sessionResult, writeRebuildMarker } from './sessionGuards.mjs';
import { cliHashProblems, resolvePaths, verifyCli } from './localPaths.mjs';
import { commitTrip, runWatchdogTrip, settleStepRecord, tripCommitted } from './tripGate.mjs';
import { createGuardLoop, runPowerShell } from './guardLoop.mjs';
import { W1_FIXTURE_PLAN, W1_PUBLISH_PLAN, W1_TEST_PLAN, killRecordedStep, prepareW1Tests, readStepRecord, runW1Tests, runtimeProblem, sessionArgProblems,
  terminateActiveSteps } from './w1tests.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const ARGS = process.argv.slice(2);
// Checked before anything else in every mode (fails closed).
const ARG_PROBLEMS = sessionArgProblems(ARGS);
// --mg2 is retired (G3 round 2, 2026-12-10; refused by sessionArgProblems).
const W1_TESTS = ARGS.includes('--w1-tests');
const W1_FIXTURES = ARGS.includes('--w1-fixtures');
const W1_PUBLISH = ARGS.includes('--w1-publish');
// The W1 SQL sessions: the MG-2 sequence with a W1 plan (Session 3, 4 or 5).
const W1_SESSION = W1_TESTS || W1_FIXTURES || W1_PUBLISH;
const W1_PLAN = W1_FIXTURES ? W1_FIXTURE_PLAN : W1_PUBLISH ? W1_PUBLISH_PLAN : W1_TEST_PLAN;
const REBUILD = ARGS.includes('--rebuild');
// R0: the first verification rebuild against the reviewed manifest (G3
// round 2); like --rebuild, but refused while REBUILD-REQUIRED exists.
const R0 = ARGS.includes('--r0');
const REBUILD_ROUTE = REBUILD || R0;
const RESOLVE = ARGS.includes('--resolve-session');
// Identity of this session in the SESSION-IN-PROGRESS marker.
const SESSION_RUN_ID = randomUUID();
let sessionMarkerCreated = false;
// Run tag for the W1 test processes (application_name w1-test-<tag>-<role>).
const W1_RUN_TAG = randomUUID().slice(0, 8);
const ONLINE = ARGS.includes('--online');
const OFFLINE = ARGS.includes('--offline');
const WATCHDOG = ARGS.includes('--watchdog');
const RUN_ID_ARG = ARGS.find((a) => a.startsWith('--run-id='))?.slice('--run-id='.length);
const OUT_ARG = ARGS.find((a) => !a.startsWith('--'));
const OUT = path.resolve(OUT_ARG ?? path.join(HERE, '.out', `${new Date().toISOString().replace(/[:.]/g, '-')}${W1_TESTS ? '-w1tests' : W1_FIXTURES ? '-w1fixtures' : W1_PUBLISH ? '-w1publish' : REBUILD ? '-rebuild' : R0 ? '-r0' : RESOLVE ? '-resolve' : ''}`));
fs.mkdirSync(OUT, { recursive: true });
// Machine paths from LOCALAPPDATA/APPDATA (full local paths only) and the
// pinned CLI; see localPaths.mjs. Missing or invalid: BLOCKED, nothing runs.
const MACHINE = resolvePaths();
const PATHS = MACHINE.paths ?? {};
const DOCKER = PATHS.docker;
const DOCKER_DESKTOP = PATHS.dockerDesktop;
const SUPABASE = PATHS.supabase;
const PORTS = [54321, 54322, 54323, 54324, 54327];
const REQUIRED_IMAGES = [
  'ghcr.io/supabase/postgres:17.11.0.006',
  'supabase/gotrue:v2.197.0',
  'supabase/realtime:v2.147.1',
  'ghcr.io/supabase/storage-api:v1.84.19',
  'ghcr.io/supabase/postgres-meta:v0.100.0',
  'ghcr.io/supabase/studio:2026.10.19-sha-b375769',
  'ghcr.io/supabase/logflare:1.50.15',
  'public.ecr.aws/supabase/vector:0.58.0-alpine',
  'public.ecr.aws/supabase/kong:2.8.1',
  'public.ecr.aws/supabase/postgrest:v16.5',
  'public.ecr.aws/supabase/mailpit:v1.31.3',
  'ghcr.io/supabase/edge-runtime:v1.77.8',
];
const IMGPROXY = /(^|\/)imgproxy:v3\.26\.0$/;

// Online protection (layer 1: firewall rules; layer 2: Docker setting; plus
// the actual listener addresses).
const FW_GROUP = 'Braunwork local Supabase';
const LOOPBACK = ['127.0.0.1', '::1'];
const DOCKER_OWNERS = ['com.docker.backend', 'wslrelay'];
const DOCKER_SETTINGS = PATHS.dockerSettings; // never a relative fallback

const report = {
  started: new Date().toISOString(),
  protection: ONLINE && !OFFLINE ? 'online (firewall rules + Docker Localhost only)' : OFFLINE && !ONLINE ? 'offline (network isolation)' : 'not chosen',
  mode: W1_TESTS ? 'preflight + W1 tests (MG-2 sequence, tests before the rollback, verified rebuild)'
    : W1_FIXTURES ? 'preflight + W1 fault fixtures (Session 4: MG-2 sequence, fixtures before the rollback, verified rebuild)'
      : W1_PUBLISH ? 'preflight + W1 end-to-end publish (Session 5: MG-2 sequence, publish test before the rollback, verified rebuild)'
      : REBUILD ? 'preflight + verified rebuild (REBUILD-REQUIRED route)'
        : R0 ? 'preflight + R0 (first verification rebuild against the reviewed baseline manifest)'
          : RESOLVE ? 'resolve an interrupted session (read-only checks)' : 'preflight only',
  steps: [], result: 'RUNNING', blockers: [],
};
const log = (step, ok, detail) => {
  report.steps.push({ at: new Date().toISOString(), step, ok, detail });
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  fs.appendFileSync(path.join(OUT, 'progress.txt'), `${new Date().toISOString()} ${ok ? 'OK  ' : 'FAIL'} ${step}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (command, timeout = 30000) => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
    { encoding: 'utf8', timeout, windowsHide: true });
  return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
};

// Each check below is one PowerShell script plus the parsing of its result;
// the synchronous form (ps) serves the main flow, the watchdog and
// --check-protection, the asynchronous form (runPowerShell, guardLoop.mjs)
// the in-process guard. Both parse the same way.

// Isolation: no adapter up except WAN Miniports (no addresses) and vEthernet
// (Docker/WSL internal); no address outside loopback / link-local / vEthernet;
// no connected network profile; hotspot service not running.
const ISOLATION_PS = `
    $up = Get-NetAdapter | Where-Object Status -eq 'Up' | Select-Object Name, InterfaceDescription, ifIndex;
    $upIdx = @($up | ForEach-Object { $_.ifIndex });
    # Only addresses on adapters that are Up: Windows keeps a disconnected
    # adapter's old address listed, but such an adapter cannot communicate.
    $ips = Get-NetIPAddress -ErrorAction SilentlyContinue | Where-Object { $upIdx -contains $_.InterfaceIndex } | Select-Object InterfaceAlias, IPAddress;
    $prof = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue | Select-Object Name, InterfaceAlias);
    $hs = (Get-Service icssvc -ErrorAction SilentlyContinue).Status.ToString();
    [pscustomobject]@{ up = @($up); ips = @($ips); profiles = $prof; hotspot = $hs } | ConvertTo-Json -Depth 4 -Compress`;
const isolation = () => parseIsolation(ps(ISOLATION_PS));
function parseIsolation(r) {
  if (r.status !== 0 || !r.out) return { ok: false, reasons: ['isolation query failed'] };
  const d = JSON.parse(r.out);
  const reasons = [];
  for (const a of d.up ?? []) {
    const allowed = /^WAN Miniport/.test(a.InterfaceDescription ?? '') || /^vEthernet/.test(a.Name ?? '');
    if (!allowed) reasons.push(`adapter up: ${a.Name} (${a.InterfaceDescription})`);
  }
  for (const ip of d.ips ?? []) {
    const addr = String(ip.IPAddress);
    const local = addr === '127.0.0.1' || addr === '::1' || addr.startsWith('169.254.') || addr.toLowerCase().startsWith('fe80:');
    if (!local && !/^vEthernet/.test(ip.InterfaceAlias ?? '') && !/^Loopback/.test(ip.InterfaceAlias ?? '')) {
      reasons.push(`address: ${ip.InterfaceAlias} ${addr}`);
    }
  }
  for (const p of d.profiles ?? []) reasons.push(`connected network: ${p.Name} on ${p.InterfaceAlias}`);
  if (d.hotspot === 'Running') reasons.push('Mobile hotspot service running');
  return { ok: reasons.length === 0, reasons, up: (d.up ?? []).map((a) => a.Name) };
}

function listeners() {
  const r = ps(`foreach ($p in @(${PORTS.join(',')})) { Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue | ForEach-Object { '{0}|{1}|{2}' -f $p, $_.LocalAddress, (Get-Process -Id $_.OwningProcess).ProcessName } }; exit 0`);
  return r.out.split(/\r?\n/).filter(Boolean).map((l) => { const [port, address, name] = l.split('|'); return { port: Number(port), address, name }; });
}

// Layer 1: both permanent Block rules exactly as verified on 2026-12-09, no
// Allow rule that may override Block rules, and every firewall profile on.
const FIREWALL_PS = `
    $rules = @(Get-NetFirewallRule -Group '${FW_GROUP}' -PolicyStore ActiveStore -ErrorAction SilentlyContinue | ForEach-Object {
      $p = $_ | Get-NetFirewallPortFilter; $a = $_ | Get-NetFirewallAddressFilter
      $ap = $_ | Get-NetFirewallApplicationFilter; $i = $_ | Get-NetFirewallInterfaceTypeFilter
      [pscustomobject]@{ enabled = "$($_.Enabled)"; direction = "$($_.Direction)"; action = "$($_.Action)"; profile = "$($_.Profile)";
        protocol = "$($p.Protocol)"; localPort = "$($p.LocalPort)"; remotePort = "$($p.RemotePort)"; localAddress = "$($a.LocalAddress)";
        remoteAddress = "$($a.RemoteAddress)"; program = "$($ap.Program)"; interfaceType = "$($i.InterfaceType)"; status = "$($_.PrimaryStatus)" } });
    $override = @(Get-NetFirewallRule -Direction Inbound -Action Allow -PolicyStore ActiveStore -ErrorAction SilentlyContinue | Where-Object OverrideBlockRules).Count;
    $profiles = @(Get-NetFirewallProfile -PolicyStore ActiveStore | ForEach-Object { [pscustomobject]@{ name = $_.Name; enabled = "$($_.Enabled)" } });
    [pscustomobject]@{ rules = $rules; override = $override; profiles = $profiles } | ConvertTo-Json -Depth 4 -Compress`;
const firewallCheck = () => parseFirewall(ps(FIREWALL_PS));
function parseFirewall(r) {
  if (r.status !== 0 || !r.out) return { ok: false, reasons: ['firewall query failed'] };
  const d = JSON.parse(r.out);
  const rules = d.rules ?? [];
  const reasons = [];
  const protocols = rules.map((x) => x.protocol).sort();
  if (rules.length !== 2 || JSON.stringify(protocols) !== '["TCP","UDP"]') {
    reasons.push(`Block rules: expected 2 (TCP + UDP), found ${rules.length} (${protocols.join(', ') || 'none'})`);
  }
  const want = { enabled: 'True', direction: 'Inbound', action: 'Block', profile: 'Any', localPort: '54321-54327', remotePort: 'Any',
    localAddress: 'Any', remoteAddress: 'Any', program: 'Any', interfaceType: 'Any', status: 'OK' };
  for (const x of rules) {
    for (const [k, v] of Object.entries(want)) if (x[k] !== v) reasons.push(`${x.protocol} Block rule ${k} = ${x[k]} (expected ${v})`);
  }
  if (d.override !== 0) reasons.push(`${d.override} Allow rule(s) can override Block rules`);
  // Effective (ActiveStore) profiles: Domain, Private and Public must each be
  // reported and enabled; a missing profile counts as a failure.
  const profiles = Object.fromEntries((d.profiles ?? []).map((p) => [p.name, p.enabled]));
  for (const name of ['Domain', 'Private', 'Public']) {
    if (profiles[name] !== 'True') reasons.push(`firewall profile ${name} is ${profiles[name] === undefined ? 'not reported' : 'off'} (effective policy)`);
  }
  return { ok: reasons.length === 0, reasons, profiles };
}

// Layer 2: Docker Desktop "Port binding behavior" = Localhost only. The
// setting alone is not trusted: listenerCheck() checks the real addresses.
function dockerSettingCheck() {
  if (!DOCKER_SETTINGS) return { ok: false, value: `not checked (${MACHINE.errors.join('; ')})` };
  try {
    const v = JSON.parse(fs.readFileSync(DOCKER_SETTINGS, 'utf8')).PortBindingBehavior;
    return { ok: v === 'local-only-port-binding', value: v ?? 'not set (Open, the default)' };
  } catch (e) {
    return { ok: false, value: `unreadable (${e.message})` };
  }
}

// Actual listeners: every TCP listener and UDP endpoint on 54321-54327, and
// every TCP listener owned by Docker on any port, must be on 127.0.0.1 or ::1
// and owned by Docker. With requireAll, each port in PORTS must be listening
// (IPv4/IPv6 presence per port is recorded). The problems are also returned
// by kind (exposed / foreign / missing) for the offline evidence record.
const LISTENER_PS = `
    $ids = @(Get-Process -Name com.docker.backend, wslrelay -ErrorAction SilentlyContinue | ForEach-Object Id);
    $name = { param($id) (Get-Process -Id $id -ErrorAction SilentlyContinue).ProcessName };
    Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
      Where-Object { ($ids -contains $_.OwningProcess) -or ($_.LocalPort -ge 54321 -and $_.LocalPort -le 54327) } |
      ForEach-Object { 'tcp|{0}|{1}|{2}' -f $_.LocalPort, $_.LocalAddress, (& $name $_.OwningProcess) };
    Get-NetUDPEndpoint -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -ge 54321 -and $_.LocalPort -le 54327 } |
      ForEach-Object { 'udp|{0}|{1}|{2}' -f $_.LocalPort, $_.LocalAddress, (& $name $_.OwningProcess) };
    exit 0`;
const listenerCheck = (requireAll) => parseListeners(ps(LISTENER_PS), requireAll);
function parseListeners(r, requireAll) {
  if (r.status !== 0) return { ok: false, reasons: ['listener query failed'], queryFailed: true, exposed: [], foreign: [], missing: [], listeners: [], perPort: {} };
  const all = r.out.split(/\r?\n/).filter(Boolean).map((l) => {
    const [proto, port, address, name] = l.split('|');
    return { proto, port: Number(port), address, name };
  });
  const exposed = [];
  const foreign = [];
  const missing = [];
  for (const l of all) {
    if (!LOOPBACK.includes(l.address)) exposed.push(`${l.proto} ${l.port} listens on ${l.address} (${l.name}), not localhost only`);
    const inRange = l.port >= 54321 && l.port <= 54327;
    if (inRange && !DOCKER_OWNERS.includes(l.name)) foreign.push(`${l.proto} ${l.port} owned by ${l.name}, not Docker`);
  }
  const perPort = {};
  if (requireAll) {
    for (const p of PORTS) {
      const mine = all.filter((l) => l.proto === 'tcp' && l.port === p);
      perPort[p] = { ipv4: mine.some((l) => l.address === '127.0.0.1'), ipv6: mine.some((l) => l.address === '::1'),
        localhostOnly: mine.length > 0 && mine.every((l) => LOOPBACK.includes(l.address)), addresses: mine.map((l) => l.address) };
      if (mine.length === 0) missing.push(`port ${p} is not listening`);
    }
  }
  const reasons = [...exposed, ...foreign, ...missing];
  return { ok: reasons.length === 0, reasons, exposed, foreign, missing, listeners: all, perPort };
}

// The protection that must hold before and while Supabase runs (online:
// firewall, Docker setting, listeners, in this order; offline: isolation).
function combineProtection(fw, ds, ls) {
  const reasons = [...fw.reasons];
  if (!ds.ok) reasons.push(`Docker port binding behavior is ${ds.value}, not Localhost only`);
  reasons.push(...ls.reasons);
  return { ok: reasons.length === 0, reasons, up: [] };
}
function protection() {
  if (OFFLINE) return isolation();
  return combineProtection(firewallCheck(), dockerSettingCheck(), listenerCheck(false));
}
// The same checks for the in-process guard, without blocking this process's
// event loop (guardLoop.mjs; finding of 2026-12-11). A parse error throws, as
// in protection(); the guard treats it as a failed check.
async function protectionAsync() {
  if (OFFLINE) return parseIsolation(await runPowerShell(ISOLATION_PS));
  const fw = parseFirewall(await runPowerShell(FIREWALL_PS));
  const ds = dockerSettingCheck();
  const ls = parseListeners(await runPowerShell(LISTENER_PS), false);
  return combineProtection(fw, ds, ls);
}

const docker = (args, timeout = 60000) => {
  const r = spawnSync(DOCKER, args, { encoding: 'utf8', timeout, windowsHide: true });
  return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
};

// C2: candidate processes for the leftover check (names only; the
// classification is in sessionGuards.mjs). Read-only; nothing is terminated.
function listCandidateProcesses() {
  const filter = CANDIDATE_NAMES.map((n) => `Name='${n}'`).join(' OR ');
  const r = ps(`Get-CimInstance Win32_Process -Filter "${filter}" |
    Select-Object ProcessId, ParentProcessId, Name, CommandLine | ConvertTo-Json -Compress -Depth 2`);
  if (r.status !== 0) throw new Error(`process query failed (exit ${r.status})`);
  return parseProcessList(r.out);
}
// C2 re-check (G3 follow-up, 2026-12-10): the first check runs before
// anything starts; it is repeated right before `supabase start` and right
// before the first SQL statement, so a process started in between is still
// seen. This run's own watchdog is excluded. Returns a blocker text or null.
function leftoverRecheck(label) {
  const self = [process.pid, process.ppid, ...(watchdog?.pid ? [watchdog.pid] : [])];
  const r = leftoverPreflight(listCandidateProcesses, self);
  log(`leftover processes (${label}; none terminated)`, r.ok,
    r.ok ? r.detail : { owned: r.owned ?? [], ambiguous: r.ambiguous ?? [], problem: r.blocker });
  return r.ok ? null : r.blocker;
}

let supabaseStarted = false;
let supabaseEverStarted = false;
let stopRequested = null;
// D-1/C1: the REBUILD-REQUIRED marker for an abnormal outcome, written
// atomically BEFORE the stop (and again at the end if more blockers came
// up). Marks the session VOID. A failed write is a SAFETY blocker; the stop
// still runs.
let markedBlockers = -1;
function markAbnormal(why) {
  report.void = true;
  report.voidReasons ??= [];
  if (!report.voidReasons.includes(why)) report.voidReasons.push(why);
  if (markedBlockers === report.blockers.length) return;
  markedBlockers = report.blockers.length;
  try {
    writeRebuildMarker({ at: new Date().toISOString(), by: 'session', pid: process.pid, out: OUT, kind: 'abnormal',
      reasons: [why, ...report.blockers.slice(-8)] });
    log('REBUILD-REQUIRED marker written (abnormal outcome; result VOID)', true, why);
  } catch (e) {
    log('REBUILD-REQUIRED marker written (abnormal outcome; result VOID)', false, e.message);
    report.blockers.push(`SAFETY: the REBUILD-REQUIRED marker could not be written (${e.message}); do not start another session before a verified rebuild`);
  }
}
const sessionAbnormal = (reason) => reason !== 'end of session' || report.blockers.length > 0 || guardFailed
  || (watchdogRunId !== null && tripSeen());
// The running `supabase db reset` of the rebuild (terminated before a stop).
let resetChild = null;
// Watchdog (separate process): files it shares with this process.
const WD_BEAT = path.join(OUT, 'watchdog-heartbeat.json');
const WD_TRIP = path.join(OUT, 'watchdog-tripped.json');
const WD_STOP = path.join(OUT, 'supabase-stop.json');
const WD_END = path.join(OUT, 'watchdog-end-requested');
// The W1 test step record (written by w1tests.mjs: starting / running /
// cleanup) and the trip commit marker (B1, see tripGate.mjs).
const WD_STEP = path.join(OUT, 'active-step.json');
const WD_COMMIT = path.join(OUT, 'watchdog-trip-committed');
const tripSeen = () => tripCommitted([WD_COMMIT, WD_TRIP]);
let watchdog = null;
let watchdogExited = false;
let watchdogExitCode = null;
let watchdogRunId = null;
let watchdogLaunchedAt = 0;
function startWatchdog() {
  // Records from an earlier run in a reused folder are moved aside (kept as
  // evidence) so they can never be read as this run's, including a stale
  // step record or trip marker. A failure here throws and the session ends
  // BLOCKED before Supabase starts.
  for (const f of [WD_BEAT, `${WD_BEAT}.tmp`, WD_TRIP, WD_STOP, WD_END, WD_COMMIT, WD_STEP]) {
    if (fs.existsSync(f)) fs.renameSync(f, `${f}.stale-${Date.now()}`);
  }
  // Identity of this watchdog: a new random run ID, plus the PIDs checked below.
  watchdogRunId = randomUUID();
  watchdogLaunchedAt = Date.now();
  watchdog = spawn(process.execPath, [fileURLToPath(import.meta.url), '--watchdog', ONLINE ? '--online' : '--offline',
    `--run-id=${watchdogRunId}`, OUT], { stdio: 'ignore', windowsHide: true });
  watchdog.on('error', () => { watchdogExited = true; });
  watchdog.on('exit', (code) => { watchdogExited = true; watchdogExitCode = code; });
}
// A heartbeat older than this is stale (one watchdog cycle took about 5-7 s
// on this PC, measured 2026-12-09), e.g. from a watchdog that hangs.
const WD_MAX_AGE_MS = 15000;
// Returns null if the heartbeat belongs to THIS watchdog (same run ID, its
// PID, this session's PID), was written after launch, is at most 15 s old and
// reports a passing check; otherwise the reason. Used by the start gate and
// by the in-process guard. Exported only so it can be tested on its own.
export function heartbeatProblem(b, { runId, watchdogPid, sessionPid, launchedAt, now = Date.now() }) {
  if (!b || typeof b !== 'object') return 'heartbeat missing or unreadable';
  if (b.runId !== runId || b.watchdogPid !== watchdogPid || b.sessionPid !== sessionPid) {
    return `heartbeat belongs to another process (run ${b.runId}, watchdog ${b.watchdogPid}, session ${b.sessionPid})`;
  }
  const at = Date.parse(b.at);
  if (!Number.isFinite(at) || at < launchedAt || at > now + 5000) return `heartbeat time ${b.at} is invalid or older than this watchdog`;
  if (now - at > WD_MAX_AGE_MS) return `heartbeat is stale (${Math.round((now - at) / 1000)} s old, limit ${WD_MAX_AGE_MS / 1000} s)`;
  if (b.ok !== true || !Number.isInteger(b.checks) || b.checks < 1) return 'watchdog check did not pass';
  return null;
}
const readHeartbeat = () => { try { return JSON.parse(fs.readFileSync(WD_BEAT, 'utf8')); } catch { return null; } };
const thisWatchdog = () => ({ runId: watchdogRunId, watchdogPid: watchdog?.pid, sessionPid: process.pid, launchedAt: watchdogLaunchedAt });
// Supabase may only start once THIS watchdog reports a passing check with a
// fresh heartbeat. Fails closed: any heartbeat that heartbeatProblem()
// rejects stops at once; a missing or unreadable heartbeat counts as not
// ready, so the gate fails after 60 s.
async function waitForWatchdog(ms = 60000) {
  if (!Number.isInteger(watchdog?.pid)) return { ok: false, why: 'watchdog process did not start (no PID)' };
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (watchdogExited) return { ok: false, why: 'watchdog process exited' };
    if (tripSeen()) return { ok: false, why: 'watchdog tripped (see watchdog-tripped.json)' };
    const b = readHeartbeat();
    if (b) {
      const problem = heartbeatProblem(b, thisWatchdog());
      return problem ? { ok: false, why: problem } : { ok: true, why: `pid ${watchdog.pid}, run ${watchdogRunId}` };
    }
    await sleep(500);
  }
  return { ok: false, why: 'no valid heartbeat within 60 s' };
}
// In-process guard (guardLoop.mjs, 2026-12-11): one check at a time; a check
// starts 5 s after the previous one started, or at once when that one took
// longer. Its PowerShell queries run asynchronously, so this process's event
// loop (database connections, IPC, timers) stays free while they run; the
// guard still cannot run during synchronous steps (the watchdog covers
// those). Stops Supabase if the protection fails here, if the watchdog
// tripped or died, or if its heartbeat is stale, unreadable or not this
// watchdog's. Limit: while this process is blocked in a synchronous command
// it cannot see a stale heartbeat (e.g. a hung watchdog); the firewall is the
// protection then. One-shot: the first failure ends the guard (no further
// checks, one log line, one blocker) and requests the single coordinated
// stop. A check that started while Supabase may have been running always
// reports its result, also if a stop was requested meanwhile (fail closed);
// only after the guard has failed once are later results not reported again.
let guardFailed = false;
const guard = createGuardLoop({
  intervalMs: 5000,
  check: guardCheck,
  // A check that throws (e.g. unreadable PowerShell output) is a failed check.
  onError: (e) => guardFail(`${ONLINE ? 'protection' : 'isolation'} check error while Supabase may be running`, e.message,
    `in-process guard check failed (${e.message})`, ONLINE ? 'protection check error' : 'isolation check error'),
});
function guardFail(step, detail, blocker, reason) {
  if (guardFailed) return;
  guardFailed = true;
  guard.halt();
  log(step, false, detail);
  report.blockers.push(`${blocker}; Supabase stop requested (see the "supabase stop" step)`);
  stopSupabase(reason);
}
const tripFail = () => guardFail('watchdog tripped or stopped while Supabase may be running',
  tripSeen() ? 'trip committed (see watchdog-trip-committed and watchdog-tripped.json)' : 'watchdog process exited',
  'watchdog tripped or stopped while Supabase was running', 'watchdog tripped or stopped');
// The one isRunning() of this session, used by MG-2, the W1 step runner (also
// as the start gate, after the step's intent record is written) and the
// stack step's Auth cleanup. It reads the trip marker on every call (never
// cached); a committed trip starts the one-shot guard failure at once
// (terminate the session's step processes graceful then forced, verify each
// exit, then the coordinated stop), and the answer is false from then on.
function sessionRunning() {
  if (!supabaseStarted || stopRequested || guardFailed) return false;
  if (watchdogRunId && (tripSeen() || watchdogExited)) { tripFail(); return false; }
  return true;
}
async function guardCheck() {
  if (!supabaseStarted || guardFailed || stopRequested) return;
  if (tripSeen() || watchdogExited) {
    tripFail();
    return;
  }
  const hb = heartbeatProblem(readHeartbeat(), thisWatchdog());
  if (hb) {
    guardFail('watchdog heartbeat not valid while Supabase may be running', hb, `watchdog heartbeat not valid (${hb})`, 'watchdog heartbeat not valid');
    return;
  }
  const i = await protectionAsync();
  if (!i.ok) {
    guardFail(`${ONLINE ? 'protection' : 'isolation'} lost while Supabase may be running`, i.reasons,
      ONLINE ? `protection failed while Supabase was running (${i.reasons.join('; ')})` : 'network came back while Supabase was running',
      ONLINE ? 'protection failed' : 'isolation lost');
  }
}
function startGuard() {
  guard.start();
}

// `supabase stop` coordination, used by both processes (see the header).
// supabase-stop.json is created exclusively by the owner ("stopping") and
// replaced atomically with its result ("done") once its stop has ended.
const STOP_TIMEOUT_MS = 300000;
const STOP_WAIT_MS = STOP_TIMEOUT_MS + 30000;
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const readStop = () => { try { return JSON.parse(fs.readFileSync(WD_STOP, 'utf8')); } catch { return null; } };
// 'owner' (this process created the record), 'taken' (the other process did)
// or 'no-record' (it cannot be created: this process stops anyway, fail closed).
function claimStop(by) {
  let fd;
  try { fd = fs.openSync(WD_STOP, 'wx'); } catch (e) { return e.code === 'EEXIST' ? 'taken' : 'no-record'; }
  try {
    fs.writeSync(fd, JSON.stringify({ by, pid: process.pid, phase: 'stopping', startedAt: new Date().toISOString() }));
  } catch { /* still the owner; the other side waits for "done" */ } finally { fs.closeSync(fd); }
  return 'owner';
}
function runStop(by, reason, publish) {
  const res = { by, pid: process.pid, reason, startedAt: new Date().toISOString() };
  try {
    const r = spawnSync(SUPABASE, ['stop'], { cwd: REPO, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', timeout: STOP_TIMEOUT_MS, windowsHide: true });
    res.exit = r.status;
    if (r.error) res.error = r.error.message;
  } catch (e) { res.exit = null; res.error = e.message; }
  res.finishedAt = new Date().toISOString();
  res.phase = 'done';
  if (publish) {
    const tmp = `${WD_STOP}.${process.pid}.tmp`;
    for (let i = 0; i < 5; i += 1) {
      try { fs.writeFileSync(tmp, JSON.stringify(res)); fs.renameSync(tmp, WD_STOP); break; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); }
    }
  }
  return res;
}
// Runs the stop if this process owns it. Otherwise waits for the owner's
// result while the owner is alive (at most STOP_WAIT_MS) and runs one
// fallback stop only if the owner did not confirm exit 0.
async function coordinatedStop(by, reason, ownerAlive, claim = claimStop(by)) {
  if (claim !== 'taken') return { ...runStop(by, reason, claim === 'owner'), claim };
  const end = Date.now() + STOP_WAIT_MS;
  let other = readStop();
  while (other?.phase !== 'done' && ownerAlive() && Date.now() < end) { await sleep(500); other = readStop(); }
  if (other?.phase !== 'done') other = readStop();
  if (other?.phase === 'done' && other.exit === 0) return { ...other, claim, waitedBy: by };
  const why = other?.phase === 'done' ? `exit ${other.exit}` : ownerAlive() ? `no result within ${STOP_WAIT_MS / 1000} s` : 'owner ended without a result';
  return { ...runStop(`${by} (fallback)`, `${reason}; the other process's stop: ${why}`, false), claim, other };
}

// Watchdog process body (run.mjs --watchdog --online|--offline <outDir>).
// Never writes report.json; writes the heartbeat, watchdog-tripped.json and
// "WDOG" lines in progress.txt. Exits 3 after a trip, 0 when the session asks
// it to end (watchdog-end-requested, written only at the end of the session).
const wdNote = (line) => {
  try { fs.appendFileSync(path.join(OUT, 'progress.txt'), `${new Date().toISOString()} WDOG ${line}\n`); } catch { /* keep going */ }
};
// Trip (order fixed in tripGate.mjs runWatchdogTrip; B1, G3 remediation
// 2026-12-09):
//   1. commit the trip (watchdog-trip-committed, exclusive): from here on the
//      session starts no new W1 step;
//   1b. write the REBUILD-REQUIRED marker (D-1/C1, before anything else);
//   2. write the preliminary watchdog-tripped.json (atomically, every trip);
//   3. read active-step.json (bounded retry, C4) and settle it: "running" ->
//      terminate that process (killRecordedStep: open a handle first, then
//      the identity check on that process, then close request and Kill() on
//      the same handle, exit verified on it; about 5 s + 10 s, at most 30 s;
//      that process only, no taskkill); "starting" -> wait up to 10 s for it to
//      become "running" (then terminate it) or be withdrawn; unreadable,
//      foreign, unknown phase (incl. the removed "cleanup") or still
//      starting -> SAFETY, nothing terminated;
//   4. claim the stop (or wait for the session's), 5. stop, 6. record what
//      is left.
// The approved G3 sequencing (2026-12-09) is kept: a registered step process
// is terminated and its exit verified before this process claims the stop.
// Approved by the owner (D-1/D-4, 2026-12-10): when the exit could NOT be
// verified (or the step was still starting), the stop still runs (stopping
// is the protective action); the result is a SAFETY blocker, VOID, the
// REBUILD-REQUIRED marker (written right after the commit, before the
// stop), and no cleanup or restoration is claimed. No database cleanup is
// ever attempted here. The trip record is written atomically (C4).
async function watchdogTrip(reasons) {
  const sessionPid = process.ppid;
  const save = (trip) => { try { atomicWriteJson(WD_TRIP, trip); } catch { /* keep going */ } };
  const trip = await runWatchdogTrip({
    reasons, runId: RUN_ID_ARG, watchdogPid: process.pid, sessionPid,
    nowIso: () => new Date().toISOString(),
    commit: (info) => commitTrip(WD_COMMIT, info),
    markRebuild: (info) => writeRebuildMarker({ ...info, by: 'watchdog', out: OUT, kind: 'abnormal' }),
    save,
    settle: () => settleStepRecord({ readRecord: () => readStepRecord(WD_STEP), kill: (r) => killRecordedStep(r),
      sessionPid, sessionAlive: () => isAlive(sessionPid), sleep, now: () => Date.now() }),
    claimStop: () => claimStop('watchdog'),
    stop: (claim) => coordinatedStop('watchdog', reasons.join('; '), () => isAlive(sessionPid), claim),
    stopAfterError: (e, claim) => ({ ...runStop('watchdog (after error)', e.message, false), claim }),
    afterStop: (t) => {
      try { t.listenersAfterStop = listeners(); } catch (e) { t.listenersAfterStop = `query failed: ${e.message}`; }
      try { t.containersAfterStop = docker(['ps', '--filter', 'name=supabase_', '-q']).out || 'none'; } catch (e) { t.containersAfterStop = `query failed: ${e.message}`; }
    },
    note: wdNote,
  });
  wdNote(`supabase stop by ${trip.stop?.by ?? '?'} exit ${trip.stop?.exit ?? 'n/a'}${trip.stop?.error ? ` (${trip.stop.error})` : ''}; listeners left ${Array.isArray(trip.listenersAfterStop) ? trip.listenersAfterStop.length : trip.listenersAfterStop}; containers ${trip.containersAfterStop}`);
  return 3;
}
async function watchdogMain() {
  const parent = process.ppid;
  wdNote(`watchdog started (pid ${process.pid}, session pid ${parent}, run ${RUN_ID_ARG}, ${ONLINE ? 'online' : 'offline'} checks)`);
  let checks = 0;
  for (;;) {
    if (fs.existsSync(WD_END)) { wdNote('the session asked the watchdog to end; exiting'); return 0; }
    let p;
    try {
      p = isAlive(parent) ? protection() : { ok: false, reasons: ['session process ended unexpectedly'] };
    } catch (e) {
      // Any unexpected error in a check counts as a failed check.
      p = { ok: false, reasons: [`watchdog check error: ${e.message}`] };
    }
    checks += 1;
    try {
      fs.writeFileSync(`${WD_BEAT}.tmp`, JSON.stringify({ at: new Date().toISOString(), runId: RUN_ID_ARG,
        watchdogPid: process.pid, sessionPid: parent, ok: p.ok, checks }));
      fs.renameSync(`${WD_BEAT}.tmp`, WD_BEAT);
    } catch { /* no heartbeat: the start gate then fails closed */ }
    if (!p.ok) return watchdogTrip(p.reasons);
    await sleep(1000);
  }
}
// Session side of the coordinated stop. Idempotent: the guard and the end of
// the session share one attempt (one "supabase stop" step in the report).
function stopSupabase(reason) {
  stopRequested ??= (async () => {
    // D-1/C1: an abnormal stop writes the marker first (before the stop).
    if (sessionAbnormal(reason)) markAbnormal(`stop requested: ${reason}`);
    // A running `supabase db reset` (rebuild) is ended first (best effort).
    if (resetChild && resetChild.exitCode === null) {
      try { resetChild.kill(); log('supabase db reset terminated before the stop', true, 'kill requested'); } catch { /* recorded by the rebuild */ }
    }
    // W1 test step processes end first (approved G3 sequencing): graceful
    // request, then a forced termination on Node's handle (that process
    // only; its non-detached children end with its job, and the step runner
    // reports any survivor), each exit verified (bounded, about 5 s + 10 s
    // per process) BEFORE the stop.
    // An unverified exit is a SAFETY blocker, VOID and REBUILD-REQUIRED; no
    // cleanup or restoration is claimed; the stop still runs afterwards
    // (approved by the owner, D-1/D-4, 2026-12-10).
    try {
      const ended = await terminateActiveSteps();
      const unverified = ended.filter((r) => !r.exited);
      if (ended.length) log('W1 test step processes terminated before the Supabase stop', unverified.length === 0, ended);
      for (const r of unverified) {
        report.blockers.push(`SAFETY: the exit of W1 test step process ${r.pid} (${r.step}) could not be verified before the Supabase stop; `
          + 'no cleanup or restoration is claimed (REBUILD-REQUIRED)');
      }
    } catch (e) {
      log('W1 test step processes terminated before the Supabase stop', false, e.message);
      report.blockers.push(`SAFETY: W1 test step processes could not be terminated before the stop (${e.message}); `
        + 'no cleanup or restoration is claimed (REBUILD-REQUIRED)');
    }
    // New SAFETY blockers from the termination: marker again, still before the stop.
    if (sessionAbnormal(reason)) markAbnormal(`stop requested: ${reason}`);
    let r;
    try {
      r = await coordinatedStop('session', reason, () => watchdog !== null && !watchdogExited);
    } catch (e) {
      r = { ...runStop('session (after error)', `${reason}; ${e.message}`, false), claim: 'error' };
    }
    log('supabase stop', r.exit === 0, r);
    report.supabaseStop = r;
    supabaseStarted = false;
    return r;
  })();
  return stopRequested;
}

// End of session: ask this session's watchdog to exit (it checks for
// watchdog-end-requested before each check; a stop it has started may
// finish, within STOP_WAIT_MS), then terminate it if needed: kill(), i.e.
// TerminateProcess on the handle Node holds for it (until its 'exit' event,
// so it cannot reach another process), and one 10 s wait (design of
// 2026-12-11; no taskkill). Its own child processes (e.g. a `supabase stop`
// it runs) are non-detached libuv children, so they end with its job; their
// Go child processes may not (covered by the after-stop checks and D-1).
// Exit is confirmed only by the 'exit' event.
const WD_END_WAIT_MS = 20000;
const WD_KILL_WAIT_MS = 10000;
async function waitForWatchdogExit(ms) {
  const end = Date.now() + ms;
  while (!watchdogExited && Date.now() < end) await sleep(250);
  return watchdogExited;
}
async function endWatchdog() {
  if (!watchdog) return { ok: true, how: 'never started' };
  const pid = watchdog.pid;
  if (watchdogExited) return { ok: true, how: 'had already exited', exitCode: watchdogExitCode, pid };
  try { fs.writeFileSync(WD_END, String(pid)); } catch { /* termination below */ }
  const t = Date.now();
  while (!watchdogExited) {
    const s = fs.existsSync(WD_STOP) ? readStop() : undefined;
    const stopping = s !== undefined && s?.phase !== 'done';
    if (Date.now() - t > (stopping ? STOP_WAIT_MS : WD_END_WAIT_MS)) break;
    await sleep(250);
  }
  if (watchdogExited) {
    const how = watchdogExitCode === 0 ? 'exited on request' : watchdogExitCode === 3 ? 'exited after its own trip' : `exited (code ${watchdogExitCode})`;
    return { ok: true, how, exitCode: watchdogExitCode, pid, ms: Date.now() - t };
  }
  try { watchdog.kill(); } catch { /* reported below if it does not exit */ }
  if (await waitForWatchdogExit(WD_KILL_WAIT_MS)) return { ok: true, how: 'terminated (kill on its handle)', pid };
  return { ok: false, how: 'exit not confirmed after the request and a kill on its handle', pid };
}

// Final steps (also after an error): one coordinated stop if Supabase may be
// running or this run's watchdog started a stop, verification, then the
// watchdog is ended and its exit confirmed before the result is written.
// What the SESSION-IN-PROGRESS marker's clearing depends on (G3 round 2).
const endState = { stackStopped: true, watchdogConfirmed: true };
async function finishSession() {
  // The guard: no new check starts; a check already running finishes first
  // and its result still counts (it started while Supabase may have been
  // running). Bounded by the PowerShell time-outs (guardLoop.mjs).
  await guard.stop();
  if (supabaseStarted || stopRequested || (watchdogRunId && fs.existsSync(WD_STOP))) await stopSupabase('end of session');
  if (supabaseEverStarted || report.steps.some((s) => s.step === 'supabase start')) {
    const left = listeners();
    const contR = docker(['ps', '--filter', 'name=supabase_', '-q']);
    const cont = contR.status === 0 ? contR.out : `docker ps failed (exit ${contR.status})`;
    // A failed query never counts as "nothing running" (G3 round 2).
    endState.stackStopped = left.length === 0 && contR.status === 0 && !contR.out;
    log('after stop: no listeners, no containers', endState.stackStopped, { listeners: left, containers: cont || 'none' });
    if (!endState.stackStopped) {
      report.blockers.push(ONLINE
        ? 'stack still running after stop - stop it before anything else'
        : 'stack still running after stop - do NOT turn Airplane mode off');
    }
  }
  const wdEnd = await endWatchdog();
  endState.watchdogConfirmed = !watchdog || wdEnd.ok === true;
  if (watchdog) log('watchdog process ended', wdEnd.ok, wdEnd);
  if (!wdEnd.ok) report.blockers.push(`watchdog exit not confirmed (pid ${wdEnd.pid}); it may still be running - see the "watchdog process ended" step`);
  // Read after the watchdog has ended, so a late trip is not missed. Only
  // this run's watchdog can have written WD_TRIP or WD_COMMIT (older files
  // were moved aside when it started).
  if (watchdogRunId && (fs.existsSync(WD_TRIP) || fs.existsSync(WD_COMMIT))) {
    let trip;
    try { trip = JSON.parse(fs.readFileSync(WD_TRIP, 'utf8')); } catch { trip = fs.existsSync(WD_TRIP) ? 'unreadable' : 'missing (only the commit marker exists)'; }
    log('watchdog trip record', false, trip);
    const msg = 'watchdog tripped: protection failed while Supabase may have been running (see watchdog-tripped.json)';
    if (!report.blockers.includes(msg)) report.blockers.push(msg);
    // A registered W1 test step process whose termination the watchdog could
    // not confirm is a safety failure of its own (no cleanup or baseline
    // restoration is claimed). Without a readable trip record nothing can
    // be confirmed either (fail closed).
    const sp = trip?.stepProcess;
    if (trip === null || typeof trip !== 'object' || (sp && typeof sp === 'object' && sp.confirmed !== true)) {
      report.blockers.push('SAFETY: the watchdog could not confirm that the W1 test step process ended; '
        + 'no cleanup or restoration is claimed (see watchdog-tripped.json)');
    }
    // C4: a trip is never a PASS. The watchdog wrote the marker before its
    // stop; if that failed (or the record is unreadable) the session writes it.
    report.void = true;
    if (typeof trip !== 'object' || trip === null || trip.rebuildMarker !== 'written') markAbnormal('watchdog trip (marker not confirmed by the watchdog)');
  }
  // Anything abnormal found after the stop (listeners left, watchdog exit not
  // confirmed, a late trip): the marker now (the stop has already run).
  if (supabaseEverStarted && (report.blockers.length > 0 || report.void === true)) markAbnormal('abnormal outcome found at the end of the session');
}

async function main() {
  if (ARG_PROBLEMS.length) {
    report.blockers.push(...ARG_PROBLEMS.map((p) => `arguments: ${p}`));
    log('arguments', false, ARG_PROBLEMS);
    return;
  }
  if (ONLINE === OFFLINE) {
    report.blockers.push('choose exactly one protection mode: --online or --offline');
    log('protection mode', false, 'give exactly one of --online / --offline');
    return;
  }
  // G3 round 2: an unfinished earlier session (SESSION-IN-PROGRESS, read
  // fail-closed) blocks everything; only --resolve-session deals with it.
  const sipHere = sessionMarkerPresent();
  const sipProblem = sessionMarkerPreflight('session', sipHere);
  log('SESSION-IN-PROGRESS marker check', sipProblem === null, sipHere ? { present: true, marker: readSessionMarker() } : 'no marker');
  if (sipProblem) { report.blockers.push(sipProblem); return; }
  // C1: the REBUILD-REQUIRED marker (read fail-closed). Only --rebuild may
  // run while it exists; --rebuild runs only while it exists; R0 never.
  const markerHere = rebuildMarkerPresent();
  const markerProblem = markerPreflight(REBUILD ? 'rebuild' : R0 ? 'r0' : 'session', markerHere);
  const markerInfo = markerHere ? readRebuildMarker() : null;
  log('REBUILD-REQUIRED marker check', markerProblem === null, markerHere
    ? { present: true, firstAt: markerInfo?.firstAt ?? null, entries: Array.isArray(markerInfo?.entries) ? markerInfo.entries.length : 'unreadable' }
    : 'no marker');
  if (markerProblem) { report.blockers.push(markerProblem); return; }
  // C2: leftover processes from an earlier session (nothing is terminated).
  const leftovers = leftoverPreflight(listCandidateProcesses, [process.pid, process.ppid]);
  log('leftover processes from an earlier session (none terminated)', leftovers.ok,
    leftovers.ok ? leftovers.detail : { owned: leftovers.owned ?? [], ambiguous: leftovers.ambiguous ?? [], problem: leftovers.blocker });
  if (!leftovers.ok) { report.blockers.push(leftovers.blocker); return; }
  // G3 round 2: the reviewed baseline manifest (baselineManifest.mjs; no
  // trust on first use). W1 SQL sessions need it and a reviewed R0 record;
  // --rebuild and --r0 need it; the read-only preflight does not. Checked
  // before anything starts (manifest values, committed input files, the
  // migrations folder and the postgres-version file).
  const gate = baselineGate(W1_SESSION ? 'sql' : REBUILD ? 'rebuild' : R0 ? 'r0' : 'none', REPO);
  if (W1_SESSION || REBUILD_ROUTE) {
    log('reviewed baseline manifest (before anything starts)', gate.ok, gate.ok
      ? { schema: gate.expected.schema.slice(0, 16), roles: gate.expected.roles.slice(0, 16) } : gate.problems);
    if (!gate.ok) {
      report.blockers.push(`baseline manifest: ${gate.problems.join('; ')}; nothing was started${REBUILD ? '; the REBUILD-REQUIRED marker stays' : ''}`);
      return;
    }
  }
  report.baselineExpected = gate.expected;
  // Termination design (2026-12-11): the W1 step handling relies on the
  // process internals of the checked Node/libuv versions (runtimeProblem in
  // w1tests.mjs). Any other runtime: nothing is started.
  if (W1_SESSION) {
    const rt = runtimeProblem();
    log('Node and libuv versions (reviewed for the step termination)', rt === null, rt ?? `${process.version}, libuv ${process.versions.uv}`);
    if (rt) { report.blockers.push(`runtime: ${rt}; nothing was started`); return; }
  }
  // G3 round 2: the SESSION-IN-PROGRESS marker, created exclusively BEFORE
  // anything that can start the stack or touch the database (CLI check,
  // Docker Desktop, watchdog, supabase start). Removed only by this
  // session's completed end.
  try {
    createSessionMarker({ runId: SESSION_RUN_ID, pid: process.pid, mode: report.mode, out: OUT });
    sessionMarkerCreated = true;
    log('SESSION-IN-PROGRESS marker created (phase preflight)', true, { runId: SESSION_RUN_ID });
  } catch (e) {
    log('SESSION-IN-PROGRESS marker created (phase preflight)', false, e.message);
    report.blockers.push(`SESSION-IN-PROGRESS marker could not be created (${e.code === 'EEXIST' ? 'another session created it' : e.message}); nothing was started`);
    return;
  }
  // 0. Machine paths, files, and the pinned CLI (package, SHA-256 of both
  // executables, then --version). Nothing is run before this passes.
  if (!MACHINE.ok) {
    log('machine paths (LOCALAPPDATA, APPDATA)', false, MACHINE.errors);
    report.blockers.push(...MACHINE.errors);
    return;
  }
  const cli = verifyCli(PATHS, {
    runVersion: (exe) => spawnSync(exe, ['--version'], { encoding: 'utf8', timeout: 30000, windowsHide: true }).stdout,
  });
  log('cached CLI (package, SHA-256 pins, version)', cli.ok, cli.ok ? cli.version : cli.problems);
  if (!cli.ok) { report.blockers.push(...cli.problems.map((p) => `CLI: ${p}`)); return; }
  // W1 sessions: SQL hashes (P1) and the dry-run copies.
  let mg2Files = null;
  if (W1_SESSION) {
    try {
      mg2Files = prepareMg2(REPO, OUT);
      log('P1 SQL hashes and dry-run copies', true, { migration: mg2Files.migration.sha256.slice(0, 16), rollback: mg2Files.rollback.sha256.slice(0, 16) });
    } catch (e) {
      log('P1 SQL hashes and dry-run copies', false, e.message); report.blockers.push(e.message); return;
    }
  }
  // W1 sessions only: the explicit plan and the SHA-256 pins of every test file.
  if (W1_SESSION) {
    try {
      const plan = prepareW1Tests(REPO, W1_PLAN);
      log('W1 test plan and SHA-256 pins', true, plan);
    } catch (e) {
      log('W1 test plan and SHA-256 pins', false, e.message); report.blockers.push(e.message); return;
    }
  }

  // 1. Protection before anything starts.
  let iso;
  if (ONLINE) {
    // Online: both layers must already be in place (no waiting, no changes).
    const fw = firewallCheck();
    log('layer 1: firewall Block rules (TCP+UDP 54321-54327, all profiles)', fw.ok, fw.ok ? 'both rules present, enabled and as verified' : fw.reasons);
    const ds = dockerSettingCheck();
    log('layer 2: Docker port binding behavior', ds.ok, ds.value);
    if (!fw.ok) report.blockers.push(`firewall: ${fw.reasons.join('; ')}`);
    if (!ds.ok) report.blockers.push(`Docker port binding behavior is ${ds.value}, not Localhost only (use --offline as fallback)`);
    if (!fw.ok || !ds.ok) return;
    iso = protection();
    log('protection (before Docker)', iso.ok, iso.ok ? 'firewall + Docker setting + no exposed listeners' : iso.reasons);
    if (!iso.ok) { report.blockers.push(`protection before Docker: ${iso.reasons.join('; ')}`); return; }
  } else {
    // Offline fallback: wait for Airplane mode (isolation), up to 45 minutes;
    // then require it twice, 10 s apart. (Pop-ups don't reach the user's
    // screen from here, so the user follows a fixed offline window instead.)
    const deadline = Date.now() + 45 * 60 * 1000;
    for (;;) {
      iso = isolation();
      if (iso.ok) { await sleep(10000); iso = isolation(); if (iso.ok) break; }
      if (Date.now() > deadline) break;
      await sleep(5000);
    }
    log('network isolation (before Docker)', iso.ok, iso.ok ? `adapters up: ${iso.up.join(', ') || 'none'}` : iso.reasons);
    if (!iso.ok) { report.blockers.push('network isolation not achieved within 45 minutes'); return; }
  }
  const protLabel = ONLINE ? 'protection' : 'network isolation';
  const protDetail = (p) => (p.ok ? (ONLINE ? 'firewall + Docker setting + listeners OK' : `adapters up: ${p.up.join(', ') || 'none'}`) : p.reasons);

  // 2. Docker Desktop.
  if (docker(['info'], 30000).status !== 0) {
    spawn(DOCKER_DESKTOP, [], { detached: true, stdio: 'ignore' }).unref();
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) { await sleep(5000); ready = docker(['info'], 30000).status === 0; }
    log('Docker Desktop started', ready, ready ? 'docker info OK' : 'not ready after 5 minutes');
    if (!ready) { report.blockers.push('Docker Desktop did not become ready'); return; }
  } else {
    log('Docker Desktop started', true, 'already running');
  }
  iso = protection();
  log(`${protLabel} (after Docker)`, iso.ok, protDetail(iso));
  if (!iso.ok) { report.blockers.push(`${protLabel} failed after Docker start`); return; }
  const pre = docker(['ps', '-a', '--filter', 'name=supabase_', '--format', '{{.Names}} {{.Status}}']);
  log('Supabase containers before start', true, pre.out || 'none');
  // A stack that is still RUNNING (for example after both processes of an
  // earlier session were killed) is never reused or stopped here: blocker,
  // before anything starts (G3 follow-up, 2026-12-10). Fail closed if the
  // query fails.
  const running = docker(['ps', '--filter', 'name=supabase_', '--format', '{{.Names}}']);
  const runningOk = running.status === 0 && running.out === '';
  log('no Supabase container already running', runningOk, running.status === 0 ? (running.out || 'none') : `docker ps failed (exit ${running.status})`);
  if (!runningOk) {
    report.blockers.push(running.status === 0
      ? `Supabase containers already running before this session (${running.out.split(/\r?\n/).join(', ')}); an earlier session may have ended without its stop. Nothing was started or stopped; stop it by hand with approval and check for the REBUILD-REQUIRED marker`
      : `could not list running Supabase containers (exit ${running.status}); nothing was started`);
    return;
  }

  // 3. Cached images.
  const imgs = docker(['image', 'ls', '--format', '{{.Repository}}:{{.Tag}}']).out.split(/\r?\n/).filter(Boolean);
  const missing = REQUIRED_IMAGES.filter((i) => !imgs.includes(i));
  const imgproxy = imgs.filter((i) => IMGPROXY.test(i));
  // imgproxy is not required (approved 2026-12-08): it did not run on
  // 2026-11-30 and image transformation is not configured. If the CLI needs
  // it anyway, its download attempt fails offline and stops the session.
  log('cached images', missing.length === 0, { present: [...REQUIRED_IMAGES.filter((i) => imgs.includes(i)), ...imgproxy], missing });
  if (missing.length) { report.blockers.push(`missing images: ${missing.join(', ')}`); return; }

  // 4. Start Supabase (cached binary; standard output with keys discarded).
  // The executables are hashed again right before the start sequence.
  const changed = cliHashProblems(PATHS);
  log('cached CLI unchanged before start (SHA-256 pins)', changed.length === 0, changed.length ? changed : 'both match');
  if (changed.length) { report.blockers.push(...changed.map((p) => `CLI: ${p}`)); return; }
  iso = protection();
  if (!iso.ok) { log(`${protLabel} (before Supabase)`, false, iso.reasons); report.blockers.push(`${protLabel} failed before Supabase start`); return; }
  startWatchdog();
  const wd = await waitForWatchdog();
  log('watchdog running (separate process, first check passed)', wd.ok, wd.why);
  if (!wd.ok) { report.blockers.push(`watchdog start gate failed (${wd.why}); Supabase not started`); return; }
  const lateLeftover = leftoverRecheck('right before supabase start');
  if (lateLeftover) { report.blockers.push(`${lateLeftover}; Supabase not started`); return; }
  try {
    advanceSessionMarker(SESSION_RUN_ID, 'stack-start');
    log('SESSION-IN-PROGRESS marker: phase stack-start (before supabase start)', true, 'recorded');
  } catch (e) {
    log('SESSION-IN-PROGRESS marker: phase stack-start (before supabase start)', false, e.message);
    report.blockers.push(`SESSION-IN-PROGRESS marker phase not recorded (${e.message}); Supabase not started`);
    return;
  }
  supabaseStarted = true;
  supabaseEverStarted = true;
  startGuard();
  const errLog = path.join(OUT, 'supabase-start-stderr.txt');
  const start = await new Promise((resolve) => {
    const child = spawn(SUPABASE, ['start'], { cwd: REPO, stdio: ['ignore', 'ignore', fs.openSync(errLog, 'w')], windowsHide: true });
    // Start-phase check (ends `supabase start` itself on a failure; the
    // in-process guard runs as well). Synchronous: nothing in this process
    // needs its event loop while it only waits for the start to end.
    const startCheck = setInterval(() => {
      const i = protection();
      if (!i.ok) { clearInterval(startCheck); log(`${protLabel} during start`, false, i.reasons); child.kill(); }
    }, 15000);
    const timer = setTimeout(() => { child.kill(); }, 15 * 60 * 1000);
    child.on('exit', (code) => { clearInterval(startCheck); clearTimeout(timer); resolve(code); });
  });
  const stderr = fs.readFileSync(errLog, 'utf8');
  const downloadLines = stderr.split(/\r?\n/).filter((l) => /pull|download|no such host|dial tcp|registry|manifest/i.test(l));
  log('supabase start', start === 0, { exit: start, downloadAttempt: downloadLines.length > 0, downloadLines: downloadLines.slice(0, 10) });
  if (start !== 0) { report.blockers.push(`supabase start exit ${start}${downloadLines.length ? ' (download attempt)' : ''}`); return; }
  if (downloadLines.length) { report.blockers.push('download attempt seen during start'); return; }

  // 5. Bindings and owners.
  iso = protection();
  log(`${protLabel} (after Supabase start)`, iso.ok, protDetail(iso));
  if (!iso.ok) { report.blockers.push(`${protLabel} failed after start`); return; }
  if (ONLINE) {
    // Every required port must listen, and only on 127.0.0.1 / ::1.
    const lc = listenerCheck(true);
    report.listeners = lc.perPort;
    log('listener addresses 54321-54327 (localhost only, IPv4 + IPv6)', lc.ok, lc.ok ? lc.perPort : { problems: lc.reasons, listeners: lc.listeners });
    if (!lc.ok) { report.blockers.push(`listeners: ${lc.reasons.join('; ')}`); return; }
  } else {
    // Offline: owners must be Docker and every required port must listen
    // (blockers). The actual IPv4/IPv6 addresses per port are recorded as
    // evidence for the Docker "Localhost only" setting; a non-loopback address
    // is not a blocker here because the PC has no network.
    const lc = listenerCheck(true);
    const dockerSetting = dockerSettingCheck();
    report.listeners = lc.perPort;
    report.offlineLocalhostEvidence = {
      dockerPortBinding: dockerSetting.value,
      allPortsLocalhostOnly: !lc.queryFailed && lc.missing.length === 0 && lc.exposed.length === 0,
      nonLoopback: lc.exposed,
      perPort: lc.perPort,
    };
    log('listener addresses 54321-54327 (offline evidence, IPv4 + IPv6)', !lc.queryFailed,
      lc.queryFailed ? { problems: lc.reasons } : report.offlineLocalhostEvidence);
    const problems = lc.queryFailed ? lc.reasons : [...lc.foreign, ...lc.missing];
    log('listener owners and ports (offline)', problems.length === 0, problems.length ? { problems, listeners: lc.listeners } : 'all Docker-owned, all ports listening');
    if (problems.length) { report.blockers.push(`listeners: ${problems.join('; ')}`); return; }
  }
  log('containers', true, docker(['ps', '--format', '{{.Names}} | {{.Image}} | {{.Status}}']).out);

  // 6. P-A, P-B, read-only MG-2 preflight.
  const lt = await import(pathToFileURL(path.join(REPO, 'backend/test-db/localTarget.js')).href);
  const pa = lt.readPortOwners();
  log('P-A port owner', pa.ok, pa);
  if (!pa.ok) { report.blockers.push(`P-A: ${pa.reason}`); return; }
  const h = await import(pathToFileURL(path.join(REPO, 'backend/test-db/w1/helpers.js')).href);
  let db;
  try {
    db = await h.admin(); // P-A (cached) + P-B
    log('P-B local markers', true, 'seed login and local-only migrations found');
  } catch (e) {
    log('P-B local markers', false, e.message); report.blockers.push(`P-B: ${e.message}`); return;
  }
  const q = async (sql) => (await db.query(sql)).rows;
  try {
    await db.query('BEGIN READ ONLY');
    const facts = {};
    Object.assign(facts, (await q(`SELECT current_setting('server_version') AS server_version,
      current_setting('server_version_num')::int AS version_num, current_user,
      current_setting('createrole_self_grant') AS createrole_self_grant`))[0]);
    facts.postgres = (await q("SELECT rolsuper, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = 'postgres'"))[0];
    facts.bootstrap_superuser = (await q('SELECT rolname FROM pg_roles WHERE oid = 10'))[0].rolname;
    facts.schema_braunwork_private = (await q("SELECT to_regnamespace('braunwork_private') IS NOT NULL AS ok"))[0].ok;
    facts.api_roles_present = (await q(`SELECT count(*)::int AS n FROM pg_roles
      WHERE rolname IN ('anon','authenticated','service_role','authenticator')`))[0].n === 4;
    facts.w1_roles = (await q("SELECT count(*)::int AS n FROM pg_roles WHERE rolname LIKE 'braunwork\\_website\\_%'"))[0].n;
    facts.w1_tables = (await q(`SELECT count(*)::int AS n FROM unnest(ARRAY['website_requests','website_documents',
      'website_document_versions','website_preview_grants','website_security_events']) t
      WHERE to_regclass('braunwork_private.' || t) IS NOT NULL`))[0].n;
    facts.w1_functions = (await q(`SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE (n.nspname = 'public' AND (p.proname LIKE 'website\\_%' OR p.proname = 'admin_set_staff_website_access'))
         OR (n.nspname = 'braunwork_private' AND (p.proname LIKE 'website\\_%' OR p.proname LIKE 'staff\\_website\\_%'))`))[0].n;
    facts.migration_a = (await q(`SELECT
      to_regclass('braunwork_private.public_inquiry_submissions') IS NOT NULL AS submissions_table,
      to_regclass('braunwork_private.inquiry_confirmation_emails') IS NOT NULL AS confirmation_table,
      to_regprocedure('public.submit_public_inquiry_idempotent(uuid, text, text, text, text, text, text)') IS NOT NULL AS submit_fn,
      to_regprocedure('public.claim_inquiry_confirmations(integer, integer, text)') IS NOT NULL AS claim_fn,
      to_regprocedure('public.complete_inquiry_confirmation(uuid, uuid, text, text, text, text)') IS NOT NULL AS complete_fn,
      to_regprocedure('public.purge_public_inquiry_submissions(integer)') IS NOT NULL AS purge_fn,
      to_regprocedure('public.get_inquiry_confirmation_status(uuid)') IS NOT NULL AS status_fn`))[0];
    facts.staff_profiles = (await q(`SELECT pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity, c.relforcerowsecurity,
      (SELECT array_agg(attname::text ORDER BY attname) FROM pg_attribute WHERE attrelid = c.oid AND attnum > 0 AND NOT attisdropped) AS columns,
      (SELECT array_agg(tgname::text ORDER BY tgname) FROM pg_trigger WHERE tgrelid = c.oid AND NOT tgisinternal) AS triggers
      FROM pg_class c WHERE c.oid = 'public.staff_profiles'::regclass`))[0];
    facts.locks_on_staff_profiles = (await q(`SELECT count(*)::int AS n FROM pg_locks l
      WHERE l.locktype = 'relation' AND l.relation = 'public.staff_profiles'::regclass AND l.pid <> pg_backend_pid()`))[0].n;
    facts.idle_in_transaction = (await q(`SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE state LIKE 'idle in transaction%' AND pid <> pg_backend_pid()`))[0].n;
    await db.query('ROLLBACK');
    const ma = Object.values(facts.migration_a).every(Boolean);
    const checks = {
      'PostgreSQL 16 or newer': facts.version_num >= 160000,
      'runs as postgres': facts.current_user === 'postgres',
      'postgres not superuser': facts.postgres.rolsuper === false,
      'postgres has CREATEROLE': facts.postgres.rolcreaterole === true,
      'postgres has BYPASSRLS': facts.postgres.rolbypassrls === true,
      'createrole_self_grant empty': facts.createrole_self_grant === '',
      'schema braunwork_private present': facts.schema_braunwork_private,
      'API roles present': facts.api_roles_present,
      'no W1 roles yet': facts.w1_roles === 0,
      'no W1 tables yet': facts.w1_tables === 0,
      'no W1 functions yet': facts.w1_functions === 0,
      'staff_profiles owned by postgres': facts.staff_profiles.owner === 'postgres',
      'staff_profiles RLS on, not forced': facts.staff_profiles.relrowsecurity && !facts.staff_profiles.relforcerowsecurity,
      'staff_profiles columns = F1': JSON.stringify(facts.staff_profiles.columns) === JSON.stringify(['can_manage_inquiries', 'created_at', 'full_name', 'id', 'is_active', 'role']),
      'staff_profiles triggers = F8': JSON.stringify(facts.staff_profiles.triggers) === JSON.stringify(['sync_inquiry_assignee_directory']),
      'Migration A present (all 7 objects)': ma,
      'no locks on staff_profiles (L1)': facts.locks_on_staff_profiles === 0,
      'no idle-in-transaction sessions (L2)': facts.idle_in_transaction === 0,
    };
    report.facts = facts;
    report.mg2Preflight = checks;
    const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (REBUILD_ROUTE) {
      // The database is expected to be dirty here; recorded, not a blocker.
      report.stateBeforeRebuild = failed;
      log('state before the rebuild (read-only evidence; not a blocker in --rebuild)', true, failed.length ? { differsFromBaseline: failed } : 'baseline-like');
    } else {
      log('MG-2 preflight (read-only)', failed.length === 0, failed.length ? { failed } : 'all checks pass');
      if (failed.length) report.blockers.push(`MG-2 preflight: ${failed.join('; ')}`);
    }
  } finally {
    await db.end();
  }
  // Authenticator path: login as authenticator, same server as the
  // P-B-verified admin session, SET ROLE service_role. Needed by the W1 tests
  // only (W1 registration accepts no other path). It is NOT part of the
  // destructive-target protection: db reset (pinned CLI, local stack, no
  // --linked/--db-url), Migration A and the exports (docker exec into
  // CONTAINER) never use this connection, and P-A/P-B above already proved
  // the target. So in --r0 and --rebuild it is read-only evidence (G3,
  // 2026-12-11; a broken authenticator is a state a rebuild must be able to
  // repair). Every other route is unchanged: a failed connection blocks; a
  // wrong user or role is logged as a failed step.
  let authPath;
  try {
    const c = await h.api();
    const r = (await c.query("SELECT session_user, current_setting('role') AS role")).rows[0];
    await c.end();
    authPath = { ok: r.session_user === 'authenticator' && r.role === 'service_role', detail: r };
  } catch (e) {
    authPath = { ok: false, detail: e.message, error: true };
  }
  if (REBUILD_ROUTE) {
    report.authenticatorBeforeRebuild = authPath;
    log('authenticator -> service_role path (read-only evidence; not a blocker in --r0/--rebuild)', true, authPath);
  } else {
    log('authenticator -> service_role path', authPath.ok, authPath.detail);
    if (authPath.error) report.blockers.push(`authenticator path: ${authPath.detail}`);
  }

  // 7. Before any SQL statement of a W1 session (Session 3 or 4): the last
  // leftover check, E0 against the reviewed baseline manifest (never
  // recorded; G3 round 2), the client evidence, then the database-change
  // phase and the planned REBUILD-REQUIRED marker.
  const afterBaseline = async (E0) => {
    const late = leftoverRecheck('right before the first SQL statement');
    if (late) throw new StepError(`${late}; no SQL was run`);
    const r = compareWithManifest(E0);
    log('E0 = reviewed baseline manifest (before any SQL)', r.ok, r.how);
    if (!r.ok) throw new StepError(`baseline: E0 ${r.how}; no SQL was run`);
    // Record only (G3 round 2, C2 mitigation; never a pass/fail condition
    // until a first run shows the normal set): every client backend
    // connected right before the first SQL statement.
    try {
      const c = await h.admin();
      try {
        report.clientsBeforeFirstSql = (await c.query(`SELECT usename, application_name, client_addr::text, backend_type, state
          FROM pg_catalog.pg_stat_activity WHERE pid <> pg_backend_pid() AND backend_type = 'client backend'
          ORDER BY usename, application_name`)).rows;
      } finally { await c.end(); }
      log('client backends right before the first SQL statement (evidence only)', true, report.clientsBeforeFirstSql);
    } catch (e) {
      log('client backends right before the first SQL statement (evidence only)', true, `not recorded: ${e.message}`);
    }
    // D-1/C1: the planned marker, after E0 and before the first SQL
    // statement (nothing before this point writes to the database). The
    // session marker records the phase first.
    try {
      advanceSessionMarker(SESSION_RUN_ID, 'database-change');
      writeRebuildMarker({ at: new Date().toISOString(), by: 'session', pid: process.pid, out: OUT, kind: 'planned',
        reasons: [`${W1_FIXTURES ? '--w1-fixtures' : W1_PUBLISH ? '--w1-publish' : '--w1-tests'} session is about to run SQL; cleared only by a verified rebuild (D-1/D-5)`] });
      log('REBUILD-REQUIRED marker written (planned; cleared only by the verified rebuild)', true, 'after E0, before the first SQL statement');
    } catch (e) {
      log('REBUILD-REQUIRED marker written (planned; cleared only by the verified rebuild)', false, e.message);
      throw new StepError(`the database-change phase or the REBUILD-REQUIRED marker could not be recorded (${e.message}); no SQL was run`);
    }
  };
  const tools = makeDbTools({ docker: DOCKER, out: OUT, log, h, isRunning: sessionRunning });
  // Every rebuild (end of a W1 session, --rebuild, --r0) compares with the
  // reviewed baseline manifest, never with anything recorded at run time.
  const manifestBaseline = { ...report.baselineExpected, source: 'reviewed baseline manifest (baselineManifest.mjs)' };
  const rebuildWith = () => runRebuild({ repo: REPO, log, report, alive: tools.alive, readOnly: tools.readOnly,
    exportE: tools.exportE, runSqlFile: tools.runSqlFile, resetDb, baseline: manifestBaseline, clearMarker: () => clearRebuildMarker() });
  // 7c. The rebuild routes: --rebuild (only while the marker exists) and
  // --r0 (never while it exists; writes it as planned before the reset).
  if (REBUILD_ROUTE) {
    if (report.blockers.length) { log('rebuild not started', false, 'an earlier check failed'); return; }
    try {
      if (R0) {
        // Evidence only: the current database against the manifest before it
        // is replaced (the hand-maintained database of earlier sessions).
        const before = tools.exportE('E_BEFORE_R0');
        report.r0 = { before: compareWithManifest(before).how };
        log('R0: database before the reset vs the reviewed manifest (evidence only)', true, report.r0.before);
      }
      advanceSessionMarker(SESSION_RUN_ID, 'database-change');
      if (R0) {
        writeRebuildMarker({ at: new Date().toISOString(), by: 'session', pid: process.pid, out: OUT, kind: 'planned',
          reasons: ['R0 is about to reset the local database; cleared only if the rebuild equals the reviewed manifest'] });
        log('REBUILD-REQUIRED marker written (planned; R0 before db reset)', true, 'cleared only by a passing rebuild');
      }
      await rebuildWith();
      if (R0) {
        report.r0.passed = report.rebuild?.verified === true;
        log('R0 passed: a fresh rebuild from committed files equals the reviewed manifest (the R0 record in baselineManifest.mjs is filled in only after review)',
          report.r0.passed, report.rebuild?.verified === true ? 'verified' : 'not verified');
      }
    } catch (e) {
      log('rebuild stopped', false, e.message);
      report.blockers.push(`rebuild: ${e.message}`);
      if (!(e instanceof StepError)) throw e;
    }
    return;
  }
  // 7b. W1 sessions (--w1-tests = Session 3, --w1-fixtures = Session 4,
  // --w1-publish = Session 5; only if everything above passed): the MG-2
  // sequence with the explicit plan
  // before the rollback, then the verified rebuild against the manifest.
  if (W1_SESSION) {
    if (report.blockers.length) { log('W1 tests not started', false, 'an earlier check failed'); return; }
    const isRunning = sessionRunning;
    await runMg2({ h, out: OUT, log, report, docker: DOCKER, isRunning,
      bootstrap: report.facts.bootstrap_superuser, files: mg2Files, afterBaseline,
      afterRollbackDryRun: ({ alive, readOnly }) => runW1Tests({
        repo: REPO, out: OUT, log, report, isRunning, alive, readOnly, runTag: W1_RUN_TAG, plan: W1_PLAN,
        // Stack step only (w1stack.mjs): pinned CLI (local keys, in memory)
        // and Docker (container addresses); its database reads are read-only.
        supabase: SUPABASE, docker: DOCKER }),
      // D-5: the verified rebuild against the reviewed manifest (C3).
      afterRollback: () => rebuildWith() });
    if (!report.blockers.length && !(report.w1Tests?.completed === true && report.mg2?.localDatabaseClean === true
      && report.rebuild?.verified === true)) {
      report.blockers.push('W1 test session did not complete (tests, W1 rollback and verified rebuild)');
    }
  }
}


// The rebuild's `supabase db reset` (pinned CLI, cached binary; standard
// output discarded, stderr kept for the download check). The CLI hashes are
// checked again first; afterwards every port must listen on localhost only.
const RESET_TIMEOUT_MS = 15 * 60 * 1000;
async function resetDb() {
  const changed = cliHashProblems(PATHS);
  if (changed.length) return { exit: null, problems: changed };
  const errLog = path.join(OUT, 'supabase-db-reset-stderr.txt');
  const exit = await new Promise((resolve) => {
    resetChild = spawn(SUPABASE, ['db', 'reset'], { cwd: REPO, stdio: ['ignore', 'ignore', fs.openSync(errLog, 'w')], windowsHide: true });
    const timer = setTimeout(() => { try { resetChild.kill(); } catch { /* exit below */ } }, RESET_TIMEOUT_MS);
    resetChild.on('error', () => { clearTimeout(timer); resolve(null); });
    resetChild.on('exit', (code) => { clearTimeout(timer); resolve(code); });
  });
  resetChild = null;
  const stderr = fs.readFileSync(errLog, 'utf8');
  const downloadLines = stderr.split(/\r?\n/).filter((l) => /pull|download|no such host|dial tcp|registry|manifest/i.test(l));
  const lc = ONLINE ? listenerCheck(true) : { ok: false, reasons: ['online only'] };
  return { exit, downloadAttempt: downloadLines.length > 0, downloadLines: downloadLines.slice(0, 10),
    listenersOk: lc.ok, listenerProblems: lc.ok ? undefined : lc.reasons };
}

// Read-only: `--check-protection` only reports the online protection state
// (firewall rules, Docker setting, current listeners) and exits. It starts
// nothing and writes no report.
if (ARGS.includes('--check-protection')) {
  if (ARG_PROBLEMS.length) {
    console.log(JSON.stringify({ ok: false, argumentProblems: ARG_PROBLEMS }, null, 2));
    if (!OUT_ARG) { try { fs.rmdirSync(OUT); } catch { /* keep it */ } }
    process.exit(1);
  }
  const fw = firewallCheck();
  const ds = dockerSettingCheck();
  const lc = listenerCheck(false);
  // The in-process guard's asynchronous form of the same checks (2026-12-11),
  // so it is proven on this PC before a session: it must pass as well.
  let guardCheckResult;
  try { guardCheckResult = await protectionAsync(); } catch (e) { guardCheckResult = { ok: false, reasons: [`check error: ${e.message}`] }; }
  const ok = MACHINE.ok && fw.ok && ds.ok && lc.ok && guardCheckResult.ok;
  // The REBUILD-REQUIRED marker is shown (read-only); it does not change "ok".
  console.log(JSON.stringify({ ok, machinePaths: MACHINE.ok ? 'ok' : MACHINE.errors, firewall: fw, dockerPortBinding: ds, listeners: lc.listeners,
    listenerProblems: lc.reasons, inProcessGuardCheck: { ok: guardCheckResult.ok, reasons: guardCheckResult.reasons },
    rebuildRequiredMarker: rebuildMarkerPresent(), sessionInProgressMarker: sessionMarkerPresent() }, null, 2));
  // Remove only the auto-created output folder, and only if it is empty.
  if (!OUT_ARG) { try { fs.rmdirSync(OUT); } catch { /* not empty or already gone: keep it */ } }
  process.exit(ok ? 0 : 1);
}

// --resolve-session (G3 round 2, 2026-12-10; its own approval; NOT YET RUN):
// deals with a SESSION-IN-PROGRESS marker left by a session that did not
// finish. Read-only checks only (process list, `docker info`/`docker ps`,
// listeners); it never starts Docker Desktop, never stops Supabase and never
// terminates anything. If anything still runs, it reports BLOCKED and
// manual, separately approved recovery comes first. Otherwise: writes
// REBUILD-REQUIRED if the interrupted session had reached stack-start or
// later (or the marker is unreadable), writes INTERRUPTED-VOID.json into the
// interrupted run's folder (its report.json is not edited), and moves the
// marker into this run's folder (kept as evidence).
if (RESOLVE) {
  let resolved = false;
  try {
    if (ARG_PROBLEMS.length) {
      report.blockers.push(...ARG_PROBLEMS.map((p) => `arguments: ${p}`));
    } else if (!MACHINE.ok) {
      report.blockers.push(...MACHINE.errors);
    } else {
      const pre = sessionMarkerPreflight('resolve', sessionMarkerPresent());
      log('SESSION-IN-PROGRESS marker present', pre === null, pre ?? 'present');
      if (pre) report.blockers.push(pre);
      else {
        const marker = readSessionMarker();
        const leftovers = leftoverPreflight(listCandidateProcesses, [process.pid, process.ppid]);
        const info = docker(['info'], 30000);
        const ps = info.status === 0 ? docker(['ps', '--filter', 'name=supabase_', '--format', '{{.Names}}']) : null;
        const running = ps && ps.status === 0 ? ps.out.split(/\r?\n/).filter(Boolean) : null;
        const lc = listenerCheck(false);
        const busy = lc.queryFailed ? null : lc.listeners.filter((l) => l.port >= 54321 && l.port <= 54327);
        const d = resolveDecision({ marker, leftovers, dockerOk: info.status === 0 && ps?.status === 0, runningContainers: running, listeners: busy });
        log('interrupted session: nothing still running (read-only checks; nothing terminated or stopped)', d.ok,
          d.ok ? { phase: d.phase, runId: d.runId, out: d.out } : d.blockers);
        if (!d.ok) report.blockers.push(...d.blockers);
        else {
          if (d.writeRebuildRequired) {
            writeRebuildMarker({ at: new Date().toISOString(), by: 'resolve-session', pid: process.pid, out: OUT, kind: 'abnormal',
              reasons: [`interrupted session ${d.runId ?? 'unknown'} (phase ${d.phase}) resolved; its result is VOID`] });
            log('REBUILD-REQUIRED marker written (interrupted at stack-start or later)', true, d.phase);
          }
          const outRoot = path.join(HERE, '.out') + path.sep;
          if (d.out && path.resolve(d.out).startsWith(outRoot) && fs.existsSync(d.out)) {
            atomicWriteJson(path.join(d.out, 'INTERRUPTED-VOID.json'), { result: 'VOID', reason: 'the session did not finish (SESSION-IN-PROGRESS marker left)',
              phase: d.phase, resolvedAt: new Date().toISOString(), resolvedBy: OUT });
            log('VOID record written into the interrupted run folder (its report.json is not edited)', true, path.basename(d.out));
          }
          fs.renameSync(SESSION_MARKER_FILE, path.join(OUT, 'SESSION-IN-PROGRESS.resolved.json'));
          log('SESSION-IN-PROGRESS marker moved into this run folder (kept as evidence)', true, 'resolved');
          report.resolved = d;
          resolved = true;
        }
      }
    }
  } catch (e) {
    report.blockers.push(`resolve: ${e.message}`);
  }
  report.result = resolved && report.blockers.length === 0 ? 'RESOLVED' : 'BLOCKED';
  report.finished = new Date().toISOString();
  try { atomicWriteJson(path.join(OUT, 'report.json'), report); } catch { /* printed below */ }
  console.log(`RESULT ${report.result} (report: ${path.join(OUT, 'report.json')})`);
  process.exit(report.result === 'RESOLVED' ? 0 : 1);
}

// Watchdog process: runs only the protection loop (see watchdogMain).
// Any error that escapes the loop also leads to a stop attempt and a record.
if (WATCHDOG) {
  // Invalid machine paths: no heartbeat, so the start gate fails closed.
  if (ARG_PROBLEMS.length || ONLINE === OFFLINE || !OUT_ARG || !RUN_ID_ARG || !MACHINE.ok) process.exit(2);
  let code;
  try {
    code = await watchdogMain();
  } catch (e) {
    code = await watchdogTrip([`watchdog error: ${e.message}`]);
  }
  process.exit(code);
}

try {
  await main();
} catch (e) {
  log('unexpected error', false, e.message);
  report.blockers.push(`unexpected: ${e.message}`);
} finally {
  // The watchdog keeps checking until Supabase is stopped and verified.
  try {
    await finishSession();
  } catch (e) {
    log('cleanup error', false, e.message);
    report.blockers.push(`cleanup error: ${e.message}`);
  }
  // C4: VOID (abnormal outcome while the database was in play) wins over
  // everything; W1 tests: failing tests are findings, not a safety stop.
  const decide = () => {
    report.rebuildRequiredMarker = rebuildMarkerPresent();
    report.result = sessionResult({ voided: report.void === true, blockers: report.blockers.length,
      testsFailed: W1_SESSION && (report.w1Tests?.failed?.length ?? 0) > 0 });
    report.finished = new Date().toISOString();
  };
  decide();
  // G3 round 2: the final report is written atomically FIRST; only then may
  // the SESSION-IN-PROGRESS marker be cleared (moved into this run's folder).
  // If the process dies in between, the marker stays (safe side).
  report.sessionInProgressMarker = sessionMarkerCreated ? 'still present (being cleared)' : 'not created by this run';
  let reportWritten = false;
  try { atomicWriteJson(path.join(OUT, 'report.json'), report); reportWritten = true; } catch (e) { console.error(`report.json not written: ${e.message}`); }
  if (sessionMarkerCreated) {
    let c;
    try {
      c = completeSessionMarker(SESSION_RUN_ID, OUT, { reportWritten, ...endState });
    } catch (e) {
      c = { cleared: false, safety: true, reason: `the session marker could not be cleared (${e.message}); it stays` };
    }
    report.sessionInProgressMarker = c.cleared ? `cleared (moved to ${path.basename(c.to)})`
      : `kept: ${c.reason} (only the separately approved --resolve-session route may deal with it)`;
    if (c.safety) {
      report.blockers.push(`SAFETY: ${c.reason}`);
      if (supabaseEverStarted) markAbnormal('session marker problem at the end of the session');
      decide();
    }
    try { atomicWriteJson(path.join(OUT, 'report.json'), report); } catch (e) { console.error(`report.json not rewritten: ${e.message}`); }
  }
  console.log(`RESULT ${report.result} (report: ${path.join(OUT, 'report.json')})`);
}
