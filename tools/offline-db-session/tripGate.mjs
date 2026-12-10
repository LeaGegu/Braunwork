// Watchdog/session trip coordination (G3 remediation B1, 2026-12-09; NOT YET
// RUN against a database). Imported by run.mjs (both processes) and by the
// database-free unit tests in tripGate.test.mjs. Nothing here starts a
// process, touches Docker or Supabase, or connects to a database.
//
// The race it closes: a watchdog trip used to become visible to the session
// only through watchdog-tripped.json, which the watchdog wrote only when a
// step record existed, and only through the session's 5 s guard. A new W1
// step or the Auth cleanup could therefore start after the watchdog had
// decided to stop, and a step registered while the watchdog was reading the
// record could be missed.
//
// The protocol (each side writes its own flag FIRST, THEN reads the other's):
//   - watchdog: commitTrip() creates watchdog-trip-committed exclusively,
//     THEN reads active-step.json (settleStepRecord);
//   - session: writes its intent to active-step.json (phase "starting" for a
//     step), THEN checks tripCommitted() (a fresh file check on every call,
//     never cached).
// The stack step's Auth cleanup and its "cleanup" record were removed on
// 2026-12-10 (C3, approved D-1/D-5): the verified rebuild replaces them. A
// "cleanup" record left by an older harness now reads as invalid (SAFETY,
// nothing terminated), never as "no record".
// D-1 (approved 2026-12-10): every trip writes the REBUILD-REQUIRED marker
// (sessionGuards.mjs) right after the commit, BEFORE the step handling and
// the stop; a trip is never a PASS (the session result is VOID).
// Whatever the interleaving, at least one side sees the other: either the
// session sees the commit and does not start (it withdraws its intent), or
// the watchdog sees the intent and handles it (waits for "starting" to turn
// into "running", then terminates that process with identity check and
// verified exit before it claims the stop). A "running" record is never
// missed, because the session writes it only after its own "starting"
// intent, which already precedes its trip check.
//
// Not covered by this protocol (stated, not hidden): MG-2's synchronous psql
// steps do not write records. A trip during such a step still fails closed:
// the stop ends the connection, the step raises a StepError, MG-2 marks the
// local database as not clean and no rollback or restoration is claimed.
import fs from 'node:fs';

// How long the watchdog waits for a "starting" record to become "running"
// (or be withdrawn) before it records SAFETY and stops anyway. The session
// writes intent, check, spawn and running record in one synchronous run, so
// the normal gap is the time of one process spawn. Approved by the owner
// (D-4, 2026-12-10): this bound adds up to 10 s before the stop in that
// rare case.
export const STARTING_WAIT_MS = 10000;
export const STARTING_POLL_MS = 100;

// Watchdog side, step 1 of every trip: exclusive creation of the commit
// marker. 'committed' (this call created it), 'already' (it existed), or
// 'error' (it could not be created; the trip record written next is then the
// only signal, and tripCommitted() also checks that file).
export function commitTrip(file, info, fsi = fs) {
  let fd;
  try { fd = fsi.openSync(file, 'wx'); } catch (e) { return e?.code === 'EEXIST' ? 'already' : 'error'; }
  try { fsi.writeSync(fd, JSON.stringify(info)); } catch { /* the marker exists: committed */ } finally {
    try { fsi.closeSync(fd); } catch { /* already closed */ }
  }
  return 'committed';
}

// Session side: true if any of the files exists. Fails closed: any error
// other than "no such file" counts as a committed trip.
export function tripCommitted(files, fsi = fs) {
  for (const f of files) {
    try { fsi.statSync(f); return true; } catch (e) { if (e?.code !== 'ENOENT') return true; }
  }
  return false;
}

// Watchdog side, step 2: what is registered in active-step.json, settled.
// d: { readRecord() -> null | { invalid } | record, kill(record) -> result,
//      sessionPid, sessionAlive(), sleep(ms), now(), startingWaitMs, pollMs }.
// Returns { kind, result }: kind 'none' | 'invalid' | 'running'
// | 'starting-timeout' | 'session-gone'. result.confirmed is true only when
// no step process can be left running.
export async function settleStepRecord(d) {
  const waitMs = d.startingWaitMs ?? STARTING_WAIT_MS;
  const pollMs = d.pollMs ?? STARTING_POLL_MS;
  const end = d.now() + waitMs;
  let r = d.readRecord();
  let lastChance = false;
  for (;;) {
    if (r === null) return { kind: 'none', result: null };
    if (r.invalid) {
      return { kind: 'invalid', result: { confirmed: false, reason: 'the step process record is unreadable or malformed; nothing was terminated' } };
    }
    if (r.sessionPid !== d.sessionPid) {
      return { kind: 'invalid', result: { confirmed: false, reason: 'the step process record belongs to another session; nothing was terminated' } };
    }
    if (r.phase === 'running') {
      let res;
      try { res = await d.kill(r); } catch (e) {
        res = { pid: r.pid, step: r.stepId, confirmed: false, reason: `termination failed: ${e?.message ?? 'unknown error'}` };
      }
      return { kind: 'running', result: res };
    }
    if (r.phase !== 'starting') {
      // C3 (2026-12-10): "cleanup" (the removed Auth cleanup) or any other
      // phase is unknown here: fail closed, nothing is terminated.
      return { kind: 'invalid', result: { confirmed: false,
        reason: `the step process record has an unknown phase (${String(r.phase).slice(0, 20)}); nothing was terminated` } };
    }
    // phase 'starting'
    if (lastChance) {
      return { kind: 'session-gone', result: { step: r.stepId, confirmed: false,
        reason: 'the session ended while a step process was starting; its PID is unknown and nothing was terminated' } };
    }
    if (!d.sessionAlive()) lastChance = true;
    else if (d.now() >= end) {
      return { kind: 'starting-timeout', result: { step: r.stepId, confirmed: false,
        reason: `the step process was still starting after ${Math.round(waitMs / 1000)} s; its PID is unknown and nothing was terminated` } };
    } else await d.sleep(pollMs);
    let next = d.readRecord();
    // A withdrawn intent reads as "no record"; it is confirmed by a second read.
    if (next === null) { await d.sleep(pollMs); next = d.readRecord(); }
    r = next;
  }
}

// Watchdog side, the whole trip in a fixed order (the injected functions are
// the real ones in run.mjs and fakes in the unit tests):
//   1. commit the trip (commit marker), 2. write the REBUILD-REQUIRED
//   marker (D-1/C1, approved 2026-12-10), 3. write the preliminary trip
//   record (atomically, on every trip), 4. settle the step record
//   (terminate and verify a running step process), 5. claim the stop,
//   6. stop (or wait for the session's stop), 7. record what is left. Each
//   part is guarded so one failure cannot skip the stop attempt; a failed
//   marker write is recorded (trip.rebuildMarker) and never delays the stop.
// d: { reasons, runId, watchdogPid, sessionPid, nowIso(), commit(info),
//      markRebuild(info), save(trip), settle(), claimStop(), stop(claim),
//      stopAfterError(err, claim), afterStop(trip), note(line) }.
export async function runWatchdogTrip(d) {
  const trip = { at: d.nowIso(), runId: d.runId, watchdogPid: d.watchdogPid, sessionPid: d.sessionPid, reasons: d.reasons,
    commit: null, rebuildMarker: null, phase: 'committing', stepProcess: 'none registered', result: 'VOID' };
  try {
    trip.commit = d.commit({ at: trip.at, runId: d.runId, watchdogPid: d.watchdogPid, sessionPid: d.sessionPid });
  } catch { trip.commit = 'error'; }
  try {
    trip.rebuildMarker = d.markRebuild({ at: trip.at, runId: d.runId, watchdogPid: d.watchdogPid, sessionPid: d.sessionPid, reasons: d.reasons });
  } catch (e) {
    trip.rebuildMarker = `error: ${e?.message ?? 'unknown error'}`;
    d.note(`SAFETY the REBUILD-REQUIRED marker could not be written (${trip.rebuildMarker}); stopping anyway`);
  }
  trip.phase = 'terminating-step';
  d.save(trip);
  let s;
  try { s = await d.settle(); } catch (e) {
    s = { kind: 'error', result: { confirmed: false, reason: `the step record check failed: ${e?.message ?? 'unknown error'}` } };
  }
  trip.stepRecord = s.kind;
  if (s.result) {
    trip.stepProcess = s.result;
    const r = s.result;
    d.note(`${r.confirmed ? 'OK' : 'SAFETY'} W1 test step process ${r.pid ?? '?'} (${r.step ?? '?'}): `
      + `${r.confirmed ? 'exit confirmed' : 'exit NOT confirmed'}${r.reason ? ` (${r.reason})` : ''}`);
  }
  // Only now (after the step process is handled) is the stop claimed.
  let claim;
  try { claim = d.claimStop(); } catch { claim = 'no-record'; }
  trip.phase = 'stopping';
  d.save(trip);
  d.note(`FAIL ${d.reasons.join('; ')} -> ${claim === 'taken' ? 'the session is already stopping Supabase; waiting for its result' : 'stopping Supabase'}`);
  try { trip.stop = await d.stop(claim); } catch (e) { trip.stop = d.stopAfterError(e, claim); }
  try { await d.afterStop(trip); } catch { /* recorded as far as it got */ }
  trip.phase = 'done';
  d.save(trip);
  return trip;
}
