// Fail-safe session guards (D-1, D-4, D-5 approved by the owner 2026-12-10;
// C1, C2, C4 of the consolidated W1 safety review). Written 2026-12-10
// without any database, Docker or Supabase; NOT YET RUN in a session.
// Imported by run.mjs (session and watchdog) and rebuild.mjs, and by the
// database-free unit tests in sessionGuards.test.mjs. Nothing here starts a
// process, touches Docker or Supabase, or connects to a database; the one
// process listing (listOwnedCandidates) is injected by run.mjs.
//
// C1 - the REBUILD-REQUIRED marker (tools/offline-db-session/.out/
// REBUILD-REQUIRED, outside every per-run folder, never moved aside by a
// session):
//   - written atomically (temporary file + rename) BEFORE any Supabase stop
//     that follows an abnormal outcome (watchdog trip, guard failure, SAFETY
//     blocker, unconfirmed step exit, MG-2 failure or timeout, failed
//     cleanup, any blocker after Supabase started), and as "planned" by
//     --w1-tests / --w1-fixtures after E0 and before their first SQL
//     statement, and by --r0 before its db reset;
//   - read fail-closed: any error other than "no such file" counts as
//     present;
//   - blocks every ordinary session in its preflight; only the explicitly
//     authorized rebuild route (run.mjs --online --rebuild) may run;
//     --check-protection (read-only) and --resolve-session stay allowed;
//     --r0 is refused while it exists (use --rebuild);
//   - stays after a failed or uncertain rebuild; it is cleared only by
//     clearRebuildMarker() after every rebuild check passed (it is renamed to
//     REBUILD-REQUIRED.cleared-<time>.json and kept as evidence, never
//     deleted).
// No automatic recovery is claimed: a marker means a verified rebuild (and
// possibly manual intervention) is needed before the next ordinary session.
//
// C2 - leftover processes from an earlier session: checked before anything
// starts and again (run.mjs) right before supabase start and right before
// the first SQL statement. Never terminates anything; ambiguous identity
// fails closed (see classifyLeftoverProcesses).
//
// C4 - the session result: VOID (an abnormal outcome while the local
// database was in play; never PASS), BLOCKED, TESTS FAILED or PASS.
//
// SESSION-IN-PROGRESS marker (G3 round 2, 2026-12-10; NOT YET RUN):
// .out/SESSION-IN-PROGRESS, created exclusively (temporary file + link, so a
// second session fails with EEXIST) after the preflights and before anything
// can start a stack; phases preflight -> stack-start (before supabase start)
// -> database-change (before the first SQL statement / db reset), forward
// only and only by the run that created it. Cleared only at the completed
// end (report written atomically, watchdog exit confirmed, Supabase stopped
// or never started) by moving it to the run folder as evidence. If a run is
// killed, the marker stays: every session refuses to start until
// run.mjs --resolve-session (its own approval, read-only checks, never
// terminates anything) has decided; see resolveDecision.
//
// The trusted baseline lives only in reviewed code (baselineManifest.mjs);
// no session records or modifies it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// Fixed locations (not inside a per-run folder; the stale-file move in
// run.mjs only touches its own per-run files, never these).
export const STATE_DIR = path.join(HERE, '.out');
export const MARKER_FILE = path.join(STATE_DIR, 'REBUILD-REQUIRED');

// ---- Atomic JSON write (C1, C4) ----

// Temporary file in the same folder, then rename (replaces the target in one
// step, so a reader sees the old or the new content, never a torn file).
// Retries a momentary Windows rename failure a few times; throws otherwise.
export function atomicWriteJson(file, value, fsi = fs) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fsi.writeFileSync(tmp, JSON.stringify(value, null, 2));
  let last;
  for (let i = 0; i < 5; i += 1) {
    try { fsi.renameSync(tmp, file); return; } catch (e) {
      last = e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  try { fsi.unlinkSync(tmp); } catch { /* leave it */ }
  throw last;
}

// ---- C1: the marker ----

// True if the marker exists. Fails closed: any error other than "no such
// file" counts as present.
export function rebuildMarkerPresent(file = MARKER_FILE, fsi = fs) {
  try { fsi.statSync(file); return true; } catch (e) { return e?.code !== 'ENOENT'; }
}

// The marker content, or { unreadable: reason } (still "present").
export function readRebuildMarker(file = MARKER_FILE, fsi = fs) {
  try { return JSON.parse(fsi.readFileSync(file, 'utf8')); } catch (e) {
    return e?.code === 'ENOENT' ? null : { unreadable: e?.code ?? 'not JSON' };
  }
}

// Writes (or extends) the marker atomically. entry: { at, by, runId?, out?,
// kind: 'abnormal' | 'planned', reasons: [...] }. An existing marker is never
// removed or shortened: its entries are kept and the new one is appended; an
// unreadable existing marker is recorded as such. Returns 'written' or
// throws (the caller records a SAFETY blocker and still stops).
export function writeRebuildMarker(entry, file = MARKER_FILE, fsi = fs) {
  fsi.mkdirSync(path.dirname(file), { recursive: true });
  const previous = readRebuildMarker(file, fsi);
  const entries = [];
  if (previous && Array.isArray(previous.entries)) entries.push(...previous.entries);
  else if (previous) entries.push({ note: 'the previous marker content was unreadable; it was replaced by this one', previous });
  entries.push(entry);
  atomicWriteJson(file, {
    marker: 'REBUILD-REQUIRED',
    meaning: 'A verified rebuild (run.mjs --online --rebuild, approved separately) is required before any other local database '
      + 'session. Manual intervention may be needed. No automatic recovery and no cleanup or restoration are claimed.',
    firstAt: previous?.firstAt ?? entry.at,
    entries,
  }, fsi);
  return 'written';
}

// Only after every rebuild check passed: the marker is renamed (kept as
// evidence), never deleted. Returns the new name.
export function clearRebuildMarker(file = MARKER_FILE, fsi = fs, now = Date.now()) {
  const to = `${file}.cleared-${new Date(now).toISOString().replace(/[:.]/g, '-')}.json`;
  fsi.renameSync(file, to);
  return to;
}

// The preflight decision for a session. mode: 'check-protection' | 'rebuild'
// | 'session'. Returns null (go on) or the blocker text.
export function markerPreflight(mode, present) {
  if (mode === 'check-protection' || mode === 'resolve') return null; // read-only, starts nothing
  if (mode === 'r0') {
    return present ? 'REBUILD-REQUIRED marker present: R0 is refused; the separately approved --rebuild route (same comparison with the reviewed manifest) applies' : null;
  }
  if (mode === 'rebuild') return present ? null : 'no REBUILD-REQUIRED marker: there is nothing to rebuild (the rebuild route runs only while the marker exists)';
  return present
    ? 'REBUILD-REQUIRED marker present (tools/offline-db-session/.out/REBUILD-REQUIRED): an earlier session ended abnormally or '
      + 'its verified rebuild has not passed yet; only the separately approved rebuild route (--online --rebuild) may run'
    : null;
}

// ---- Session-in-progress marker (G3 round 2, 2026-12-10) ----
//
// .out/SESSION-IN-PROGRESS: written by every session that can start the
// stack or change the database (everything except --check-protection and
// --resolve-session), BEFORE any such operation (before the CLI check,
// Docker Desktop or the watchdog start). Removed ONLY by the session's own
// completed end (final report written atomically, watchdog exit confirmed,
// no Supabase container or listener left if the stack was ever started),
// by moving it into the run folder (kept as evidence). A session that ends
// any other way (killed, crashed, power loss) leaves it, so the harness can
// never believe that no session was active. While it exists every session
// is refused; only the separately approved --resolve-session route deals
// with it (read-only checks, never terminates anything).
// Phases, each recorded atomically BEFORE its action: 'preflight' (created),
// 'stack-start' (right before `supabase start`), 'database-change' (right
// before the first SQL statement, or before `db reset` in --rebuild/--r0,
// together with the planned REBUILD-REQUIRED marker). A missing, unreadable
// or malformed marker counts as present and as the worst phase.
export const SESSION_MARKER_FILE = path.join(STATE_DIR, 'SESSION-IN-PROGRESS');
export const SESSION_PHASES = Object.freeze(['preflight', 'stack-start', 'database-change']);

export function validSessionMarker(v) {
  return v !== null && typeof v === 'object' && v.marker === 'SESSION-IN-PROGRESS'
    && typeof v.runId === 'string' && v.runId !== '' && Number.isInteger(v.pid) && typeof v.mode === 'string'
    && typeof v.out === 'string' && typeof v.startedAt === 'string' && SESSION_PHASES.includes(v.phase)
    && Array.isArray(v.phases) && v.phases.length > 0 && v.phases.at(-1)?.phase === v.phase;
}

// null (no marker), the marker, or { unreadable: reason } (still present).
export function readSessionMarker(file = SESSION_MARKER_FILE, fsi = fs) {
  let v;
  try { v = JSON.parse(fsi.readFileSync(file, 'utf8')); } catch (e) {
    return e?.code === 'ENOENT' ? null : { unreadable: e?.code ?? 'not JSON' };
  }
  return validSessionMarker(v) ? v : { unreadable: 'malformed', content: v };
}

// Fails closed like the REBUILD-REQUIRED check.
export function sessionMarkerPresent(file = SESSION_MARKER_FILE, fsi = fs) {
  try { fsi.statSync(file); return true; } catch (e) { return e?.code !== 'ENOENT'; }
}

// Creates the marker exclusively and complete: a temporary file is written
// first, then hard-linked into place (fails with EEXIST if a marker exists,
// so two sessions can never both own it), then the temporary file is
// removed. Throws on any failure (the caller starts nothing).
export function createSessionMarker({ runId, pid, mode, out, now = new Date() }, file = SESSION_MARKER_FILE, fsi = fs) {
  fsi.mkdirSync(path.dirname(file), { recursive: true });
  const at = now.toISOString();
  const value = { marker: 'SESSION-IN-PROGRESS', runId, pid, mode, out, startedAt: at, phase: 'preflight',
    phases: [{ phase: 'preflight', at }],
    meaning: 'A local database session is (or was) running. If no session is running, it ended abnormally: its result is VOID. '
      + 'Only the separately approved run.mjs --resolve-session route may deal with this file; nothing is terminated automatically.' };
  if (!validSessionMarker(value)) throw new Error('invalid session marker content');
  const tmp = `${file}.${pid}.${Date.now()}.tmp`;
  fsi.writeFileSync(tmp, JSON.stringify(value, null, 2));
  try {
    fsi.linkSync(tmp, file);
  } finally {
    try { fsi.unlinkSync(tmp); } catch { /* leave it */ }
  }
  return value;
}

// Records the next phase (atomically, before its action). The marker must be
// this run's and the phase must move forward. Throws otherwise.
export function advanceSessionMarker(runId, phase, file = SESSION_MARKER_FILE, fsi = fs, now = new Date()) {
  const cur = readSessionMarker(file, fsi);
  if (!cur || cur.unreadable) throw new Error(`session marker ${cur ? 'unreadable' : 'missing'}; phase ${phase} not recorded`);
  if (cur.runId !== runId) throw new Error(`session marker belongs to run ${cur.runId}, not ${runId}`);
  if (SESSION_PHASES.indexOf(phase) <= SESSION_PHASES.indexOf(cur.phase)) {
    if (phase === cur.phase) return cur;
    throw new Error(`session marker phase cannot go back from ${cur.phase} to ${phase}`);
  }
  const next = { ...cur, phase, phases: [...cur.phases, { phase, at: now.toISOString() }] };
  atomicWriteJson(file, next, fsi);
  return next;
}

// The completed end of a session. Clears (moves into destDir, kept as
// evidence) only if every condition holds and the marker is this run's.
// Returns { cleared: true, to } or { cleared: false, reason, safety }.
export function completeSessionMarker(runId, destDir, { reportWritten, watchdogConfirmed, stackStopped },
  file = SESSION_MARKER_FILE, fsi = fs) {
  const cur = readSessionMarker(file, fsi);
  if (!cur) return { cleared: false, safety: true, reason: 'the session marker is missing at the end of the session (removed or moved by something else)' };
  if (cur.unreadable) return { cleared: false, safety: true, reason: 'the session marker is unreadable at the end of the session; it stays' };
  if (cur.runId !== runId) return { cleared: false, safety: true, reason: `the session marker belongs to run ${cur.runId}; it stays` };
  const missing = [!reportWritten && 'final report not written', !watchdogConfirmed && 'watchdog exit not confirmed',
    !stackStopped && 'Supabase stop not verified (containers or listeners left)'].filter(Boolean);
  if (missing.length) return { cleared: false, safety: false, reason: `the session marker stays: ${missing.join('; ')}` };
  const to = path.join(destDir, 'SESSION-IN-PROGRESS.completed.json');
  fsi.renameSync(file, to);
  return { cleared: true, to };
}

// The preflight decision for the session marker. mode: 'check-protection' |
// 'resolve' | anything else (a session). Returns null (go on) or a blocker.
export function sessionMarkerPreflight(mode, present) {
  if (mode === 'check-protection') return null;
  if (mode === 'resolve') return present ? null : 'no SESSION-IN-PROGRESS marker: there is no interrupted session to resolve';
  return present
    ? 'SESSION-IN-PROGRESS marker present (tools/offline-db-session/.out/SESSION-IN-PROGRESS): an earlier session did not finish '
      + '(or is still running); its result is VOID. Nothing was started. Only the separately approved --resolve-session route may run'
    : null;
}

// The decision of the --resolve-session route (pure). observed: { marker
// (readSessionMarker result), leftovers ({ ok, blocker }), dockerOk,
// runningContainers ([names]), listeners ([...]) }. Never terminates or
// stops anything: if something still runs, it is a blocker and manual,
// separately approved recovery comes first.
export function resolveDecision({ marker, leftovers, dockerOk, runningContainers, listeners }) {
  const blockers = [];
  if (!marker) blockers.push('no SESSION-IN-PROGRESS marker');
  if (!leftovers?.ok) blockers.push(leftovers?.blocker ?? 'leftover-process check failed');
  if (!dockerOk) blockers.push('Docker is not running or cannot be queried; this route never starts Docker Desktop (fail closed)');
  if ((runningContainers ?? ['unknown']).length) blockers.push(`Supabase containers still running (${(runningContainers ?? ['unknown']).join(', ')}): stop them by hand with the owner's approval first`);
  if ((listeners ?? ['unknown']).length) blockers.push('something still listens on 54321-54327: stop it by hand with the owner\'s approval first');
  if (blockers.length) return { ok: false, blockers };
  const phase = marker.unreadable ? 'database-change' : marker.phase;
  const assumed = marker.unreadable ? `unknown (marker ${marker.unreadable}; worst case assumed)` : phase;
  return { ok: true, phase: assumed, writeRebuildRequired: SESSION_PHASES.indexOf(phase) >= 1,
    runId: marker.unreadable ? null : marker.runId, out: marker.unreadable ? null : marker.out };
}

// ---- C2: leftover processes ----

// Normalised for matching only (slashes, case): Windows paths are
// case-insensitive.
const norm = (s) => String(s).replace(/\\/g, '/').toLowerCase();
// The program names listed by run.mjs (Win32_Process, one read-only query).
// supabase.exe / supabase-go.exe added 2026-12-10 (G3 follow-up): a leftover
// `supabase start`, `stop` or `db reset` from a killed session must block.
// pg_dump.exe, pg_dumpall.exe and pg_restore.exe added in G3 round 2: any host
// PostgreSQL client may be connected to 127.0.0.1:54322.
export const CANDIDATE_NAMES = Object.freeze(['node.exe', 'docker.exe', 'psql.exe', 'supabase.exe', 'supabase-go.exe',
  'pg_dump.exe', 'pg_dumpall.exe', 'pg_restore.exe']);
const HOST_PG_CLIENTS = new Set(['psql.exe', 'pg_dump.exe', 'pg_dumpall.exe', 'pg_restore.exe']);
const CANDIDATES = new Set(CANDIDATE_NAMES);
const SESSION_FLAGS = /(^|\s)--(online|offline|watchdog|mg2|w1-tests|w1-fixtures|w1-publish|rebuild|r0|resolve-session|check-protection)(\s|=|$)/;

// processes: [{ pid, ppid, name, commandLine }] (commandLine null when it
// cannot be read). Two outcomes besides "unrelated", and both block (nothing
// is ever terminated):
// OWNED, exact forms only (never "any node"):
//   - node.exe running this harness's run.mjs (session or watchdog), by its
//     path ending in tools/offline-db-session/run.mjs;
//   - node.exe running a W1 test-plan file: backend/test-db/w1/*.w1db.js or
//     backend/test-db/w1/scripts/*.mjs (harness, inventory, probes; added
//     2026-12-10, they were missed before);
//   - node.exe running a Migration A local database test
//     (backend/test-db/*.localdb.js; same local database; added 2026-12-10);
//   - docker.exe exec into supabase_db_Braunwork running psql, pg_dump or
//     pg_dumpall (MG-2 / rebuild SQL steps).
// AMBIGUOUS (cannot be proven ours or unrelated; fail closed, never labelled
// "owned"):
//   - a candidate whose command line cannot be read;
//   - node.exe naming offline-db-session, test-db/, .w1db.js or .localdb.js
//     in another form (relative path, glob such as npm run test:db:w1, the
//     harness unit tests);
//   - node.exe running a bare run.mjs with one of this harness's flags
//     (a relative start from inside tools/offline-db-session);
//   - any other docker.exe exec (G3 round 2: also by container ID or any
//     other name, and any docker command line naming supabase_db or port
//     54322, e.g. a client container connecting to the local database);
//   - node.exe running server.js (the Braunwork backend, started with
//     'npm run dev' or 'npm start' in backend/; G3 round 2): with local keys
//     in its shell it could write through PostgREST, and its target cannot
//     be read from the command line;
//   - any Supabase CLI process (a start, stop or db reset may still run);
//   - any psql, pg_dump, pg_dumpall or pg_restore on the host (the harness
//     never starts one; it could be connected to 127.0.0.1:54322).
// NOT detectable this way (stated limitation): a client of any other name
// (a GUI database tool, another runtime) and any process that reaches
// PostgREST on 54321 with the well-known local keys from its environment.
// selfPids (this process, its parent, and on re-checks this run's watchdog)
// are never classified.
export function classifyLeftoverProcesses(processes, { selfPids = [] } = {}) {
  const owned = [];
  const ambiguous = [];
  for (const p of processes) {
    const name = String(p?.name ?? '').toLowerCase();
    if (!CANDIDATES.has(name) || selfPids.includes(p.pid)) continue;
    if (typeof p.commandLine !== 'string' || p.commandLine.trim() === '') {
      ambiguous.push({ pid: p.pid, name, why: 'command line not readable' });
      continue;
    }
    const cl = norm(p.commandLine);
    let kind = null;
    let why = null;
    if (name === 'node.exe') {
      if (/(^|[\s"'/])tools\/offline-db-session\/run\.mjs(["'\s]|$)/.test(cl)) kind = 'offline-db-session (run.mjs)';
      else if (/backend\/test-db\/w1\/[a-z0-9_-]+\.w1db\.js(["'\s]|$)/.test(cl)) kind = 'W1 database test file (*.w1db.js)';
      else if (/backend\/test-db\/w1\/scripts\/[a-z0-9_-]+\.mjs(["'\s]|$)/.test(cl)) kind = 'W1 test-plan script (backend/test-db/w1/scripts)';
      else if (/backend\/test-db\/[a-z0-9_-]+\.localdb\.js(["'\s]|$)/.test(cl)) kind = 'Migration A local database test (*.localdb.js)';
      else if (/offline-db-session|test-db\/|\.w1db\.js|\.localdb\.js/.test(cl)) why = 'names the session tool or the database tests in another form (relative path, glob or unit tests)';
      else if (/(^|[\s"'/])run\.mjs(["'\s]|$)/.test(cl) && SESSION_FLAGS.test(cl)) why = 'a run.mjs with this harness\'s flags, started by a relative path';
      else if (/(^|[\s"'/])server\.js(["'\s]|$)/.test(cl)) why = 'server.js (may be the Braunwork backend; its database target cannot be read from the command line)';
    } else if (name === 'docker.exe') {
      const isExec = /(^|\s)exec(\s|$)/.test(cl);
      if (isExec && /(^|\s)supabase_db_braunwork(\s|$)/.test(cl) && /(^|\s)(psql|pg_dump|pg_dumpall)(\s|$)/.test(cl)) {
        kind = 'docker exec into supabase_db_Braunwork (psql/pg_dump)';
      } else if (isExec) why = 'docker exec (another command or another container, possibly by ID)';
      else if (/supabase_db|54322/.test(cl)) why = 'docker command naming supabase_db or port 54322';
    } else if (HOST_PG_CLIENTS.has(name)) {
      why = `${name.replace(/\.exe$/, '')} on the host (never started by the harness; it may be connected to the local database)`;
    } else {
      why = 'Supabase CLI process (a start, stop or db reset may still be running)';
    }
    if (kind) owned.push({ pid: p.pid, ppid: p.ppid, name, kind });
    else if (why) ambiguous.push({ pid: p.pid, name, why });
  }
  return { owned, ambiguous, ok: owned.length === 0 && ambiguous.length === 0 };
}

// Parses the JSON printed by the PowerShell listing in run.mjs (one object or
// an array). Throws on anything else (the caller fails closed).
export function parseProcessList(text) {
  const t = String(text ?? '').trim();
  if (t === '') return [];
  const v = JSON.parse(t);
  const list = Array.isArray(v) ? v : [v];
  return list.map((x) => {
    if (x === null || typeof x !== 'object' || !Number.isInteger(x.ProcessId)) throw new Error('unexpected process list entry');
    return { pid: x.ProcessId, ppid: x.ParentProcessId ?? null, name: x.Name ?? '', commandLine: x.CommandLine ?? null };
  });
}

// One preflight result. list: () => process array (injected; may throw).
export function leftoverPreflight(list, selfPids) {
  let processes;
  try { processes = list(); } catch (e) {
    return { ok: false, blocker: `leftover-process check failed (${e?.message ?? 'unknown error'}); nothing was started or terminated` };
  }
  const c = classifyLeftoverProcesses(processes, { selfPids });
  if (c.ok) return { ok: true, detail: 'no leftover session, W1 test or docker exec psql process' };
  const parts = [
    ...c.owned.map((p) => `${p.kind} pid ${p.pid}`),
    ...c.ambiguous.map((p) => `${p.name} pid ${p.pid} (${p.why})`),
  ];
  return { ok: false, owned: c.owned, ambiguous: c.ambiguous,
    blocker: `leftover or unidentifiable process(es) from an earlier session: ${parts.join('; ')}. Nothing was terminated; `
      + 'check them by hand (they may still hold the local database) before any session' };
}

// ---- C4: the session result ----

// voided: an abnormal outcome while the local database was in play (VOID
// wins over everything; never PASS). blockers: count. testsFailed: boolean.
export function sessionResult({ voided, blockers, testsFailed }) {
  if (voided) return 'VOID';
  if (blockers > 0) return 'BLOCKED';
  if (testsFailed) return 'TESTS FAILED';
  return 'PASS';
}
