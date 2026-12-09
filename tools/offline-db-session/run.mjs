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
// read-only MG-2 preflight queries -> [MG-2] -> stop Supabase -> report.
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
//     check, an unexpected error in its own code, or if this process
//     disappears, it runs `supabase stop` itself and writes
//     watchdog-tripped.json.
//   - an in-process guard (every 5 s, only while this process's event loop is
//     free); it also stops Supabase if the watchdog has tripped or died, or
//     if its heartbeat is stale (older than 15 s), unreadable or not its own.
// Limit: if the watchdog process is killed outright (forced termination,
// Node crash) or hangs, none of its code runs, so it stops nothing and writes
// no record. The in-process guard notices (exit or stale heartbeat) only once
// this process's event loop is free again, so during a long synchronous step
// nothing reacts at once; the firewall Block rules remain the independent
// protection meanwhile.
// Stop and cleanup: `supabase stop` is never run by both processes at once.
// Whoever first creates supabase-stop.json owns the attempt and records its
// result there; the other waits for that result (at most 330 s, longer than
// the owner's own 300 s stop timeout) and runs one fallback stop only if the
// owner did not confirm exit 0. The guard acts once: on its first failure it
// stops checking, records one blocker and requests the stop. At the end the
// session asks its watchdog to exit, terminates it (that PID only, with its
// child processes) if it does not, and reports BLOCKED unless its exit is
// confirmed.
// Arguments are checked first (sessionArgProblems in w1tests.mjs): an unknown
// or repeated flag, more than one output folder, or an unsafe combination
// starts nothing and reports BLOCKED. Without exactly one of --online /
// --offline it starts nothing and reports BLOCKED. Without --mg2 or
// --w1-tests it runs the read-only preflight only. With --mg2 it then runs
// the W1 local migration session in mg2.mjs (approved by the owner on
// 2026-12-08: dry run, local apply, rollback dry run, local rollback apply).
// With --w1-tests (online only; never together with --mg2; added 2026-12-09)
// it runs the same MG-2 sequence and, through mg2's afterRollbackDryRun hook,
// the explicit, SHA-256-pinned W1 test plan in w1tests.mjs while W1 is
// applied; step 4 (reviewed W1 rollback, E3 = E0, D4 = D0) is the cleanup.
// NEVER done here: db reset, Migration A, the Migration A database tests,
// pending.w1db.js, anything on the shared project. Any further task needs the
// user's explicit approval and its own addition. Never prints keys: the CLI's
// standard output is discarded.
//
// Usage (from the repository root, started in the background):
//   node tools/offline-db-session/run.mjs --online|--offline [--mg2] [outDir]
//   node tools/offline-db-session/run.mjs --online --w1-tests [outDir]
// Default outDir: tools/offline-db-session/.out/<timestamp> (git-ignored);
// read progress.txt and report.json there afterwards.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepareMg2, runMg2 } from './mg2.mjs';
import { cliHashProblems, resolvePaths, verifyCli } from './localPaths.mjs';
import { prepareW1Tests, runW1Tests, sessionArgProblems } from './w1tests.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const ARGS = process.argv.slice(2);
// Checked before anything else in every mode (fails closed).
const ARG_PROBLEMS = sessionArgProblems(ARGS);
const MG2 = ARGS.includes('--mg2');
const W1_TESTS = ARGS.includes('--w1-tests');
// Run tag for the W1 test processes (application_name w1-test-<tag>-<role>).
const W1_RUN_TAG = randomUUID().slice(0, 8);
const ONLINE = ARGS.includes('--online');
const OFFLINE = ARGS.includes('--offline');
const WATCHDOG = ARGS.includes('--watchdog');
const RUN_ID_ARG = ARGS.find((a) => a.startsWith('--run-id='))?.slice('--run-id='.length);
const OUT_ARG = ARGS.find((a) => !a.startsWith('--'));
const OUT = path.resolve(OUT_ARG ?? path.join(HERE, '.out', `${new Date().toISOString().replace(/[:.]/g, '-')}${MG2 ? '-mg2' : W1_TESTS ? '-w1tests' : ''}`));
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
  mode: MG2 ? 'preflight + MG-2' : W1_TESTS ? 'preflight + W1 tests (MG-2 sequence, tests before the rollback)' : 'preflight only',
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

// Isolation: no adapter up except WAN Miniports (no addresses) and vEthernet
// (Docker/WSL internal); no address outside loopback / link-local / vEthernet;
// no connected network profile; hotspot service not running.
function isolation() {
  const r = ps(`
    $up = Get-NetAdapter | Where-Object Status -eq 'Up' | Select-Object Name, InterfaceDescription, ifIndex;
    $upIdx = @($up | ForEach-Object { $_.ifIndex });
    # Only addresses on adapters that are Up: Windows keeps a disconnected
    # adapter's old address listed, but such an adapter cannot communicate.
    $ips = Get-NetIPAddress -ErrorAction SilentlyContinue | Where-Object { $upIdx -contains $_.InterfaceIndex } | Select-Object InterfaceAlias, IPAddress;
    $prof = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue | Select-Object Name, InterfaceAlias);
    $hs = (Get-Service icssvc -ErrorAction SilentlyContinue).Status.ToString();
    [pscustomobject]@{ up = @($up); ips = @($ips); profiles = $prof; hotspot = $hs } | ConvertTo-Json -Depth 4 -Compress`);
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
function firewallCheck() {
  const r = ps(`
    $rules = @(Get-NetFirewallRule -Group '${FW_GROUP}' -PolicyStore ActiveStore -ErrorAction SilentlyContinue | ForEach-Object {
      $p = $_ | Get-NetFirewallPortFilter; $a = $_ | Get-NetFirewallAddressFilter
      $ap = $_ | Get-NetFirewallApplicationFilter; $i = $_ | Get-NetFirewallInterfaceTypeFilter
      [pscustomobject]@{ enabled = "$($_.Enabled)"; direction = "$($_.Direction)"; action = "$($_.Action)"; profile = "$($_.Profile)";
        protocol = "$($p.Protocol)"; localPort = "$($p.LocalPort)"; remotePort = "$($p.RemotePort)"; localAddress = "$($a.LocalAddress)";
        remoteAddress = "$($a.RemoteAddress)"; program = "$($ap.Program)"; interfaceType = "$($i.InterfaceType)"; status = "$($_.PrimaryStatus)" } });
    $override = @(Get-NetFirewallRule -Direction Inbound -Action Allow -PolicyStore ActiveStore -ErrorAction SilentlyContinue | Where-Object OverrideBlockRules).Count;
    $profiles = @(Get-NetFirewallProfile -PolicyStore ActiveStore | ForEach-Object { [pscustomobject]@{ name = $_.Name; enabled = "$($_.Enabled)" } });
    [pscustomobject]@{ rules = $rules; override = $override; profiles = $profiles } | ConvertTo-Json -Depth 4 -Compress`);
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
function listenerCheck(requireAll) {
  const r = ps(`
    $ids = @(Get-Process -Name com.docker.backend, wslrelay -ErrorAction SilentlyContinue | ForEach-Object Id);
    $name = { param($id) (Get-Process -Id $id -ErrorAction SilentlyContinue).ProcessName };
    Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
      Where-Object { ($ids -contains $_.OwningProcess) -or ($_.LocalPort -ge 54321 -and $_.LocalPort -le 54327) } |
      ForEach-Object { 'tcp|{0}|{1}|{2}' -f $_.LocalPort, $_.LocalAddress, (& $name $_.OwningProcess) };
    Get-NetUDPEndpoint -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -ge 54321 -and $_.LocalPort -le 54327 } |
      ForEach-Object { 'udp|{0}|{1}|{2}' -f $_.LocalPort, $_.LocalAddress, (& $name $_.OwningProcess) };
    exit 0`);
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

// The protection that must hold before and while Supabase runs.
function protection() {
  if (OFFLINE) return isolation();
  const reasons = [];
  const fw = firewallCheck();
  reasons.push(...fw.reasons);
  const ds = dockerSettingCheck();
  if (!ds.ok) reasons.push(`Docker port binding behavior is ${ds.value}, not Localhost only`);
  const ls = listenerCheck(false);
  reasons.push(...ls.reasons);
  return { ok: reasons.length === 0, reasons, up: [] };
}

const docker = (args, timeout = 60000) => {
  const r = spawnSync(DOCKER, args, { encoding: 'utf8', timeout, windowsHide: true });
  return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
};

let supabaseStarted = false;
let stopRequested = null;
let guardTimer = null;
// Watchdog (separate process): files it shares with this process.
const WD_BEAT = path.join(OUT, 'watchdog-heartbeat.json');
const WD_TRIP = path.join(OUT, 'watchdog-tripped.json');
const WD_STOP = path.join(OUT, 'supabase-stop.json');
const WD_END = path.join(OUT, 'watchdog-end-requested');
let watchdog = null;
let watchdogExited = false;
let watchdogExitCode = null;
let watchdogRunId = null;
let watchdogLaunchedAt = 0;
function startWatchdog() {
  // Records from an earlier run in a reused folder are moved aside (kept as
  // evidence) so they can never be read as this run's. A failure here throws
  // and the session ends BLOCKED before Supabase starts.
  for (const f of [WD_BEAT, `${WD_BEAT}.tmp`, WD_TRIP, WD_STOP, WD_END]) {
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
    if (fs.existsSync(WD_TRIP)) return { ok: false, why: 'watchdog tripped (see watchdog-tripped.json)' };
    const b = readHeartbeat();
    if (b) {
      const problem = heartbeatProblem(b, thisWatchdog());
      return problem ? { ok: false, why: problem } : { ok: true, why: `pid ${watchdog.pid}, run ${watchdogRunId}` };
    }
    await sleep(500);
  }
  return { ok: false, why: 'no valid heartbeat within 60 s' };
}
// In-process guard: every 5 s while this process's event loop is free (it
// cannot run during synchronous steps; the watchdog covers those). Stops
// Supabase if the protection fails here, if the watchdog tripped or died, or
// if its heartbeat is stale, unreadable or not this watchdog's. Limit: while
// this process is blocked in a synchronous command it cannot see a stale
// heartbeat (e.g. a hung watchdog); the firewall is the protection then.
// One-shot: the first failure ends the guard (no further checks, one log
// line, one blocker) and requests the single coordinated stop.
let guardFailed = false;
function guardFail(step, detail, blocker, reason) {
  if (guardFailed) return;
  guardFailed = true;
  clearInterval(guardTimer);
  guardTimer = null;
  log(step, false, detail);
  report.blockers.push(`${blocker}; Supabase stop requested (see the "supabase stop" step)`);
  stopSupabase(reason);
}
function startGuard() {
  guardTimer = setInterval(() => {
    if (!supabaseStarted || guardFailed || stopRequested) return;
    if (fs.existsSync(WD_TRIP) || watchdogExited) {
      guardFail('watchdog tripped or stopped while Supabase may be running', fs.existsSync(WD_TRIP) ? 'see watchdog-tripped.json' : 'watchdog process exited',
        'watchdog tripped or stopped while Supabase was running', 'watchdog tripped or stopped');
      return;
    }
    const hb = heartbeatProblem(readHeartbeat(), thisWatchdog());
    if (hb) {
      guardFail('watchdog heartbeat not valid while Supabase may be running', hb, `watchdog heartbeat not valid (${hb})`, 'watchdog heartbeat not valid');
      return;
    }
    const i = protection();
    if (!i.ok) {
      guardFail(`${ONLINE ? 'protection' : 'isolation'} lost while Supabase may be running`, i.reasons,
        ONLINE ? `protection failed while Supabase was running (${i.reasons.join('; ')})` : 'network came back while Supabase was running',
        ONLINE ? 'protection failed' : 'isolation lost');
    }
  }, 5000);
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
// Trip: claim the stop first (so the session, seeing the trip record, waits
// instead of stopping too), record, stop (or wait for a stop the session
// already started), then record what is left. Each part is guarded so one
// failure cannot skip the stop attempt.
async function watchdogTrip(reasons) {
  const sessionPid = process.ppid;
  const claim = claimStop('watchdog');
  const trip = { at: new Date().toISOString(), runId: RUN_ID_ARG, watchdogPid: process.pid, sessionPid, reasons, phase: 'stopping' };
  const save = () => { try { fs.writeFileSync(WD_TRIP, JSON.stringify(trip, null, 2)); } catch { /* keep going */ } };
  save();
  wdNote(`FAIL ${reasons.join('; ')} -> ${claim === 'taken' ? 'the session is already stopping Supabase; waiting for its result' : 'stopping Supabase'}`);
  try {
    trip.stop = await coordinatedStop('watchdog', reasons.join('; '), () => isAlive(sessionPid), claim);
  } catch (e) {
    trip.stop = { ...runStop('watchdog (after error)', e.message, false), claim };
  }
  try { trip.listenersAfterStop = listeners(); } catch (e) { trip.listenersAfterStop = `query failed: ${e.message}`; }
  try { trip.containersAfterStop = docker(['ps', '--filter', 'name=supabase_', '-q']).out || 'none'; } catch (e) { trip.containersAfterStop = `query failed: ${e.message}`; }
  trip.phase = 'done';
  save();
  wdNote(`supabase stop by ${trip.stop.by} exit ${trip.stop.exit ?? 'n/a'}${trip.stop.error ? ` (${trip.stop.error})` : ''}; listeners left ${Array.isArray(trip.listenersAfterStop) ? trip.listenersAfterStop.length : trip.listenersAfterStop}; containers ${trip.containersAfterStop}`);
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
// finish, within STOP_WAIT_MS), then terminate it if needed: kill(), then
// taskkill /PID <its pid> /T /F (that process and its own child processes
// only). Until its 'exit' event Node holds its process handle, so the PID
// cannot belong to another process. Exit is confirmed only by that event.
const WD_END_WAIT_MS = 20000;
const WD_KILL_WAIT_MS = 5000;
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
  try { watchdog.kill(); } catch { /* taskkill below */ }
  if (await waitForWatchdogExit(WD_KILL_WAIT_MS)) return { ok: true, how: 'terminated (kill)', pid };
  const tk = spawnSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'],
    { encoding: 'utf8', timeout: 30000, windowsHide: true });
  if (await waitForWatchdogExit(WD_KILL_WAIT_MS)) return { ok: true, how: 'terminated (taskkill)', pid };
  return { ok: false, how: 'exit not confirmed after request, kill and taskkill', pid, taskkillExit: tk.status };
}

// Final steps (also after an error): one coordinated stop if Supabase may be
// running or this run's watchdog started a stop, verification, then the
// watchdog is ended and its exit confirmed before the result is written.
async function finishSession() {
  if (guardTimer) clearInterval(guardTimer);
  guardTimer = null;
  if (supabaseStarted || stopRequested || (watchdogRunId && fs.existsSync(WD_STOP))) await stopSupabase('end of session');
  if (report.steps.some((s) => s.step === 'supabase start')) {
    const left = listeners();
    const cont = docker(['ps', '--filter', 'name=supabase_', '-q']).out;
    log('after stop: no listeners, no containers', left.length === 0 && !cont, { listeners: left, containers: cont || 'none' });
    if (left.length || cont) {
      report.blockers.push(ONLINE
        ? 'stack still running after stop - stop it before anything else'
        : 'stack still running after stop - do NOT turn Airplane mode off');
    }
  }
  const wdEnd = await endWatchdog();
  if (watchdog) log('watchdog process ended', wdEnd.ok, wdEnd);
  if (!wdEnd.ok) report.blockers.push(`watchdog exit not confirmed (pid ${wdEnd.pid}); it may still be running - see the "watchdog process ended" step`);
  // Read after the watchdog has ended, so a late trip is not missed. Only
  // this run's watchdog can have written WD_TRIP (older files were moved
  // aside when it started).
  if (watchdogRunId && fs.existsSync(WD_TRIP)) {
    let trip;
    try { trip = JSON.parse(fs.readFileSync(WD_TRIP, 'utf8')); } catch { trip = 'unreadable'; }
    log('watchdog trip record', false, trip);
    const msg = 'watchdog tripped: protection failed while Supabase may have been running (see watchdog-tripped.json)';
    if (!report.blockers.includes(msg)) report.blockers.push(msg);
  }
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
  // MG-2 and W1 tests: SQL hashes (P1) and the dry-run copies, checked while still online.
  let mg2Files = null;
  if (MG2 || W1_TESTS) {
    try {
      mg2Files = prepareMg2(REPO, OUT);
      log('P1 SQL hashes and dry-run copies', true, { migration: mg2Files.migration.sha256.slice(0, 16), rollback: mg2Files.rollback.sha256.slice(0, 16) });
    } catch (e) {
      log('P1 SQL hashes and dry-run copies', false, e.message); report.blockers.push(e.message); return;
    }
  }
  // W1 tests only: the explicit plan and the SHA-256 pins of every test file.
  if (W1_TESTS) {
    try {
      const plan = prepareW1Tests(REPO);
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
  supabaseStarted = true;
  startGuard();
  const errLog = path.join(OUT, 'supabase-start-stderr.txt');
  const start = await new Promise((resolve) => {
    const child = spawn(SUPABASE, ['start'], { cwd: REPO, stdio: ['ignore', 'ignore', fs.openSync(errLog, 'w')], windowsHide: true });
    const guard = setInterval(() => {
      const i = protection();
      if (!i.ok) { clearInterval(guard); log(`${protLabel} during start`, false, i.reasons); child.kill(); }
    }, 15000);
    const timer = setTimeout(() => { child.kill(); }, 15 * 60 * 1000);
    child.on('exit', (code) => { clearInterval(guard); clearTimeout(timer); resolve(code); });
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
    log('MG-2 preflight (read-only)', failed.length === 0, failed.length ? { failed } : 'all checks pass');
    if (failed.length) report.blockers.push(`MG-2 preflight: ${failed.join('; ')}`);
  } finally {
    await db.end();
  }
  // Authenticator path (needed by the W1 tests): login, SET ROLE, same server.
  try {
    const c = await h.api();
    const r = (await c.query("SELECT session_user, current_setting('role') AS role")).rows[0];
    await c.end();
    log('authenticator -> service_role path', r.session_user === 'authenticator' && r.role === 'service_role', r);
  } catch (e) {
    log('authenticator -> service_role path', false, e.message);
    report.blockers.push(`authenticator path: ${e.message}`);
  }

  // 7. MG-2 (only with --mg2, and only if everything above passed).
  if (MG2) {
    if (report.blockers.length) { log('MG-2 not started', false, 'an earlier check failed'); return; }
    await runMg2({ h, out: OUT, log, report, docker: DOCKER, isRunning: () => supabaseStarted && !stopRequested,
      bootstrap: report.facts.bootstrap_superuser, files: mg2Files });
  }
  // 7b. W1 tests (only with --w1-tests, and only if everything above passed):
  // the MG-2 sequence with the explicit test plan before the rollback.
  if (W1_TESTS) {
    if (report.blockers.length) { log('W1 tests not started', false, 'an earlier check failed'); return; }
    const isRunning = () => supabaseStarted && !stopRequested;
    await runMg2({ h, out: OUT, log, report, docker: DOCKER, isRunning,
      bootstrap: report.facts.bootstrap_superuser, files: mg2Files,
      afterRollbackDryRun: ({ alive, readOnly }) => runW1Tests({
        repo: REPO, out: OUT, log, report, isRunning, alive, readOnly, runTag: W1_RUN_TAG }) });
    if (!report.blockers.length && !(report.w1Tests?.completed === true && report.mg2?.localDatabaseClean === true)) {
      report.blockers.push('W1 test session did not complete (tests and verified rollback cleanup)');
    }
  }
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
  const ok = MACHINE.ok && fw.ok && ds.ok && lc.ok;
  console.log(JSON.stringify({ ok, machinePaths: MACHINE.ok ? 'ok' : MACHINE.errors, firewall: fw, dockerPortBinding: ds, listeners: lc.listeners, listenerProblems: lc.reasons }, null, 2));
  // Remove only the auto-created output folder, and only if it is empty.
  if (!OUT_ARG) { try { fs.rmdirSync(OUT); } catch { /* not empty or already gone: keep it */ } }
  process.exit(ok ? 0 : 1);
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
  // W1 tests: failing tests are findings (cleanup verified), not a safety stop.
  report.result = report.blockers.length ? 'BLOCKED'
    : W1_TESTS && report.w1Tests?.failed?.length ? 'TESTS FAILED' : 'PASS';
  report.finished = new Date().toISOString();
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`RESULT ${report.result} (report: ${path.join(OUT, 'report.json')})`);
}
