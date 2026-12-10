// Database-free unit tests for tripGate.mjs (B1, G3 remediation 2026-12-09).
// Run: node --test tools/offline-db-session/tripGate.test.mjs
// Nothing here starts Docker or Supabase, a step process, or connects to a
// database: the record files are real files in a throwaway temp folder, and
// the watchdog's termination and stop are fakes. Interleavings are driven
// step by step (no timing).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { commitTrip, runWatchdogTrip, settleStepRecord, tripCommitted } from './tripGate.mjs';
import { readStepRecord, removeStepRecord, writeStepRecord } from './w1tests.mjs';

const SESSION = 4141;
const FILE = path.join(os.tmpdir(), 'x.w1db.js');
const noWait = { wait: () => {} };

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w1trip-'));
  return { dir, record: path.join(dir, 'active-step.json'), marker: path.join(dir, 'watchdog-trip-committed'),
    trip: path.join(dir, 'watchdog-tripped.json'), rm: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// The session's side of a step start, split into its ordered parts (the real
// runStepProcess does them in this order in one synchronous run).
function sessionStart(f) {
  const startedAt = Date.now();
  const ours = (r) => r.sessionPid === SESSION && r.stepId === 'catalog' && r.startedAt === startedAt;
  let refused = null;
  return {
    writeIntent: () => writeStepRecord(f.record, { phase: 'starting', sessionPid: SESSION, stepId: 'catalog', file: FILE, startedAt }),
    check: () => {
      if (tripCommitted([f.marker, f.trip])) { refused = 'trip'; removeStepRecord(f.record, ours, noWait); }
      return refused;
    },
    spawned: () => writeStepRecord(f.record, { phase: 'running', pid: 9999, sessionPid: SESSION, stepId: 'catalog', file: FILE, startedAt, spawnedAt: startedAt + 5 }),
    refused: () => refused,
  };
}

// The watchdog's settle step with a fake clock and a hook between polls, so
// the session can take its next action while the watchdog waits.
function watchdogSettle(f, { onPoll = () => {}, alive = () => true, waitMs = 10000 } = {}) {
  const killed = [];
  let now = 0;
  return {
    killed,
    run: () => settleStepRecord({
      readRecord: () => readStepRecord(f.record, noWait),
      kill: async (r) => { killed.push(r.pid); return { pid: r.pid, step: r.stepId, confirmed: true, how: 'forced' }; },
      sessionPid: SESSION, sessionAlive: alive, now: () => now, startingWaitMs: waitMs, pollMs: 100,
      sleep: async (ms) => { now += ms; onPoll(); },
    }),
  };
}

test('interleaving 1: session intent + check BEFORE the commit -> the session starts; the watchdog waits for "running" and terminates it', async () => {
  const f = folder();
  try {
    const s = sessionStart(f);
    s.writeIntent();
    assert.equal(s.check(), null, 'no trip yet: the session goes ahead');
    assert.equal(commitTrip(f.marker, {}), 'committed');
    let polls = 0;
    const w = watchdogSettle(f, { onPoll: () => { polls += 1; if (polls === 2) s.spawned(); } });
    const r = await w.run();
    assert.equal(r.kind, 'running');
    assert.deepEqual(w.killed, [9999], 'the step started concurrently with the trip did not escape termination');
    assert.equal(r.result.confirmed, true);
  } finally { f.rm(); }
});

test('interleaving 2: intent, then commit, then the session\'s check -> the session refuses and withdraws; the watchdog finds no step', async () => {
  const f = folder();
  try {
    const s = sessionStart(f);
    s.writeIntent();
    assert.equal(commitTrip(f.marker, {}), 'committed');
    assert.equal(s.check(), 'trip');
    const w = watchdogSettle(f);
    const r = await w.run();
    assert.equal(r.kind, 'none');
    assert.deepEqual(w.killed, []);
  } finally { f.rm(); }
});

test('interleaving 3: commit BEFORE the intent -> the session refuses; nothing is ever started', async () => {
  const f = folder();
  try {
    assert.equal(commitTrip(f.marker, {}), 'committed');
    const w = watchdogSettle(f);
    assert.equal((await w.run()).kind, 'none', 'nothing registered when the watchdog reads');
    const s = sessionStart(f);
    s.writeIntent();
    assert.equal(s.check(), 'trip');
    assert.equal(readStepRecord(f.record, noWait), null);
  } finally { f.rm(); }
});

test('interleaving 4: intent, commit, the watchdog reads "starting", THEN the session checks -> refused and withdrawn; the watchdog sees the withdrawal', async () => {
  const f = folder();
  try {
    const s = sessionStart(f);
    s.writeIntent();
    assert.equal(commitTrip(f.marker, {}), 'committed');
    let polls = 0;
    const w = watchdogSettle(f, { onPoll: () => { polls += 1; if (polls === 1) assert.equal(s.check(), 'trip'); } });
    const r = await w.run();
    assert.equal(r.kind, 'none');
    assert.deepEqual(w.killed, []);
  } finally { f.rm(); }
});

test('settle: a step still "starting" after the wait, or whose session ended, is SAFETY (nothing terminated); cleanup, foreign and invalid records', async () => {
  const f = folder();
  try {
    sessionStart(f).writeIntent();
    const stuck = await watchdogSettle(f, { waitMs: 1000 }).run();
    assert.equal(stuck.kind, 'starting-timeout');
    assert.equal(stuck.result.confirmed, false);
    assert.match(stuck.result.reason, /still starting after 1 s; its PID is unknown and nothing was terminated/);
    const gone = await watchdogSettle(f, { alive: () => false }).run();
    assert.equal(gone.kind, 'session-gone');
    assert.equal(gone.result.confirmed, false);
    // Session gone, but the running record appears on the last read: terminated.
    const s = sessionStart(f);
    s.writeIntent();
    let n = 0;
    const late = watchdogSettle(f, { alive: () => { n += 1; if (n === 1) s.spawned(); return false; } });
    assert.equal((await late.run()).kind, 'running');
    assert.deepEqual(late.killed, [9999]);
    // C3 (2026-12-10): the removed "cleanup" record can no longer be written,
    // and one left by an older harness reads as invalid (fail closed, nothing
    // terminated), never as "no record".
    assert.throws(() => writeStepRecord(f.record, { phase: 'cleanup', sessionPid: SESSION, stepId: 'stack', startedAt: 1 }));
    fs.writeFileSync(f.record, JSON.stringify({ phase: 'cleanup', sessionPid: SESSION, stepId: 'stack', startedAt: 1 }));
    const cw = watchdogSettle(f);
    const c = await cw.run();
    assert.deepEqual([c.kind, c.result.confirmed, cw.killed.length], ['invalid', false, 0]);
    // The same for an unknown phase handed over directly (defence in depth).
    const direct = await settleStepRecord({ readRecord: () => ({ phase: 'cleanup', sessionPid: SESSION, stepId: 'stack', startedAt: 1 }),
      kill: () => { throw new Error('must not be called'); }, sessionPid: SESSION, sessionAlive: () => true, sleep: async () => {}, now: () => 0 });
    assert.deepEqual([direct.kind, direct.result.confirmed], ['invalid', false]);
    writeStepRecord(f.record, { phase: 'running', pid: 9999, sessionPid: SESSION + 1, stepId: 'x', file: FILE, startedAt: 1, spawnedAt: 2 });
    const foreign = watchdogSettle(f);
    const fr = await foreign.run();
    assert.deepEqual([fr.kind, fr.result.confirmed, foreign.killed.length], ['invalid', false, 0]);
    fs.writeFileSync(f.record, '{ torn');
    const inv = await watchdogSettle(f).run();
    assert.deepEqual([inv.kind, inv.result.confirmed], ['invalid', false]);
  } finally { f.rm(); }
});

test('tripCommitted: either file counts; any error other than "missing" counts as committed (fail closed)', () => {
  const f = folder();
  try {
    assert.equal(tripCommitted([f.marker, f.trip]), false);
    fs.writeFileSync(f.trip, '{}');
    assert.equal(tripCommitted([f.marker, f.trip]), true);
    const broken = { statSync: () => { throw Object.assign(new Error('x'), { code: 'EPERM' }); } };
    assert.equal(tripCommitted([f.marker], broken), true);
    const cannot = { openSync: () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); } };
    assert.equal(commitTrip(f.marker, {}, cannot), 'error');
  } finally { f.rm(); }
});

test('watchdog trip order: commit -> REBUILD-REQUIRED marker -> preliminary trip record -> step handled -> stop claimed -> stop; a failing part never skips the stop', async () => {
  const order = [];
  const saved = [];
  const base = {
    reasons: ['protection failed'], runId: 'r', watchdogPid: 2, sessionPid: SESSION, nowIso: () => 't',
    commit: () => { order.push('commit'); return 'committed'; },
    markRebuild: () => { order.push('marker'); return 'written'; },
    save: (t) => { order.push(`save:${t.phase}`); saved.push(JSON.parse(JSON.stringify(t))); },
    settle: async () => { order.push('settle'); return { kind: 'running', result: { pid: 9, step: 'catalog', confirmed: true, how: 'forced' } }; },
    claimStop: () => { order.push('claim'); return 'owner'; },
    stop: async () => { order.push('stop'); return { by: 'watchdog', exit: 0 }; },
    stopAfterError: () => { order.push('stop-after-error'); return { by: 'watchdog (after error)', exit: 0 }; },
    afterStop: () => { order.push('after'); },
    note: () => {},
  };
  const trip = await runWatchdogTrip(base);
  assert.deepEqual(order, ['commit', 'marker', 'save:terminating-step', 'settle', 'claim', 'save:stopping', 'stop', 'after', 'save:done']);
  assert.equal(saved[0].commit, 'committed', 'the preliminary record exists on every trip, before the step is handled');
  assert.equal(saved[0].rebuildMarker, 'written', 'the marker is written before the first trip record and before the stop');
  assert.equal(trip.result, 'VOID', 'a trip is never a PASS');
  assert.equal(trip.stepProcess.confirmed, true);
  // No step registered: still committed, marked and recorded before the stop.
  order.length = 0;
  await runWatchdogTrip({ ...base, settle: async () => { order.push('settle'); return { kind: 'none', result: null }; } });
  assert.deepEqual(order.slice(0, 4), ['commit', 'marker', 'save:terminating-step', 'settle']);
  // Failures in commit, marker, settle and stop: the stop is still attempted,
  // and the failed marker write is recorded.
  order.length = 0;
  const notes = [];
  const bad = await runWatchdogTrip({ ...base, commit: () => { throw new Error('x'); }, markRebuild: () => { throw new Error('disk full'); },
    settle: async () => { throw new Error('boom'); }, stop: async () => { throw new Error('stop failed'); }, note: (l) => notes.push(l) });
  assert.equal(bad.commit, 'error');
  assert.match(bad.rebuildMarker, /^error: disk full/);
  assert.ok(notes.some((l) => /SAFETY the REBUILD-REQUIRED marker could not be written/.test(l)));
  assert.equal(bad.stepProcess.confirmed, false);
  assert.ok(order.includes('stop-after-error'));
  assert.equal(bad.phase, 'done');
  assert.equal(bad.result, 'VOID');
});
