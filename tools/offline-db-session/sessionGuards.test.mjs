// Database-free unit tests for sessionGuards.mjs (C1 marker, C2 leftover
// processes, C4 result; G3 round 2: the SESSION-IN-PROGRESS marker and the
// --resolve-session decision). Written 2026-12-10. Nothing here starts a
// process, touches Docker or Supabase, or connects to a database: the marker
// files live in a throwaway temp folder, the process lists are fakes.
// Run: node --test tools/offline-db-session/sessionGuards.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CANDIDATE_NAMES, MARKER_FILE, SESSION_MARKER_FILE, SESSION_PHASES, STATE_DIR, advanceSessionMarker, atomicWriteJson,
  classifyLeftoverProcesses, clearRebuildMarker, completeSessionMarker, createSessionMarker, leftoverPreflight, markerPreflight,
  parseProcessList, readRebuildMarker, readSessionMarker, rebuildMarkerPresent, resolveDecision, sessionMarkerPreflight,
  sessionMarkerPresent, sessionResult, validSessionMarker, writeRebuildMarker,
} from './sessionGuards.mjs';

const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-guards-'));
  return { dir, marker: path.join(dir, '.out', 'REBUILD-REQUIRED'), sip: path.join(dir, '.out', 'SESSION-IN-PROGRESS'),
    rm: () => fs.rmSync(dir, { recursive: true, force: true }) };
};
const err = (code) => Object.assign(new Error(code), { code });

test('C1 locations: both markers are fixed files in .out, outside every per-run folder', () => {
  assert.equal(path.basename(STATE_DIR), '.out');
  assert.equal(path.basename(path.dirname(STATE_DIR)), 'offline-db-session');
  assert.equal(MARKER_FILE, path.join(STATE_DIR, 'REBUILD-REQUIRED'));
  assert.equal(SESSION_MARKER_FILE, path.join(STATE_DIR, 'SESSION-IN-PROGRESS'));
  // run.mjs moves aside only its own per-run files (heartbeat, trip, stop,
  // end, commit, step record), never these names.
  const run = fs.readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
  const stale = run.match(/for \(const f of \[(WD_BEAT[^\]]*)\]\)/);
  assert.ok(stale, 'the stale-file list was found');
  assert.ok(!/MARKER|REBUILD|BASELINE|SESSION/.test(stale[1]), stale[1]);
});

test('C1 marker: written atomically, extended (never shortened), read fail-closed, cleared only by renaming (kept as evidence)', () => {
  const t = tmp();
  try {
    assert.equal(rebuildMarkerPresent(t.marker), false);
    assert.equal(readRebuildMarker(t.marker), null);
    assert.equal(writeRebuildMarker({ at: 'T1', by: 'watchdog', kind: 'abnormal', reasons: ['protection failed'] }, t.marker), 'written');
    assert.equal(rebuildMarkerPresent(t.marker), true);
    writeRebuildMarker({ at: 'T2', by: 'session', kind: 'abnormal', reasons: ['SAFETY'] }, t.marker);
    const m = readRebuildMarker(t.marker);
    assert.equal(m.marker, 'REBUILD-REQUIRED');
    assert.equal(m.firstAt, 'T1');
    assert.deepEqual(m.entries.map((e) => e.at), ['T1', 'T2'], 'entries are appended, never replaced');
    assert.match(m.meaning, /No automatic recovery/);
    assert.deepEqual(fs.readdirSync(path.dirname(t.marker)), ['REBUILD-REQUIRED'], 'no temporary file is left');
    // An unreadable earlier marker is never treated as absent and is noted.
    fs.writeFileSync(t.marker, '{ torn');
    assert.equal(rebuildMarkerPresent(t.marker), true);
    assert.deepEqual(readRebuildMarker(t.marker), { unreadable: 'not JSON' });
    writeRebuildMarker({ at: 'T3', by: 'session', kind: 'abnormal', reasons: ['x'] }, t.marker);
    const n = readRebuildMarker(t.marker);
    assert.match(n.entries[0].note, /previous marker content was unreadable/);
    assert.equal(n.entries[1].at, 'T3');
    // Fail closed: any stat error other than "missing" counts as present.
    for (const code of ['EPERM', 'EACCES', 'EBUSY', 'EIO']) {
      assert.equal(rebuildMarkerPresent(t.marker, { statSync: () => { throw err(code); } }), true, code);
    }
    assert.equal(rebuildMarkerPresent(t.marker, { statSync: () => { throw err('ENOENT'); } }), false);
    // Clearing renames it; the evidence stays.
    const to = clearRebuildMarker(t.marker, fs, Date.UTC(2026, 11, 10, 1, 2, 3));
    assert.equal(rebuildMarkerPresent(t.marker), false);
    assert.equal(path.basename(to), 'REBUILD-REQUIRED.cleared-2026-12-10T01-02-03-000Z.json');
    assert.equal(JSON.parse(fs.readFileSync(to, 'utf8')).entries.length, 2);
  } finally { t.rm(); }
});

test('C1/C4 atomic write: a failing rename is retried, then throws and removes its temporary file; the target is never torn', () => {
  const t = tmp();
  try {
    const file = path.join(t.dir, 'trip.json');
    atomicWriteJson(file, { a: 1 });
    let renames = 0;
    const flaky = { ...fs, renameSync: (a, b) => { renames += 1; if (renames < 3) throw err('EPERM'); return fs.renameSync(a, b); } };
    atomicWriteJson(file, { a: 2 }, flaky);
    assert.equal(renames, 3);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { a: 2 });
    const broken = { ...fs, renameSync: () => { throw err('EACCES'); } };
    assert.throws(() => atomicWriteJson(file, { a: 3 }, broken), /EACCES/);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { a: 2 }, 'the old content is intact');
    assert.deepEqual(fs.readdirSync(t.dir), ['trip.json'], 'the temporary file was removed');
  } finally { t.rm(); }
});

test('C1 preflight: the marker blocks every session except --rebuild; --rebuild needs it; --r0 refuses it; --check-protection and --resolve-session are never blocked', () => {
  assert.equal(markerPreflight('session', false), null);
  assert.equal(markerPreflight('r0', false), null);
  assert.match(markerPreflight('r0', true), /R0 is refused/);
  assert.equal(markerPreflight('resolve', true), null);
  assert.equal(markerPreflight('resolve', false), null);
  assert.match(markerPreflight('session', true), /REBUILD-REQUIRED marker present .* only the separately approved rebuild route/);
  assert.equal(markerPreflight('rebuild', true), null);
  assert.match(markerPreflight('rebuild', false), /nothing to rebuild/);
  assert.equal(markerPreflight('check-protection', true), null);
  assert.equal(markerPreflight('check-protection', false), null);
});

const sipValue = (over = {}) => ({ marker: 'SESSION-IN-PROGRESS', runId: 'run-a', pid: 7, mode: 'online w1-tests', out: '/o/a',
  startedAt: 'T0', phase: 'preflight', phases: [{ phase: 'preflight', at: 'T0' }], ...over });

test('session marker, normal completion: created exclusively (complete JSON, no temp file), advanced forward, cleared only after report, watchdog and stop', () => {
  const t = tmp();
  try {
    assert.deepEqual([...SESSION_PHASES], ['preflight', 'stack-start', 'database-change']);
    assert.equal(sessionMarkerPresent(t.sip), false);
    assert.equal(readSessionMarker(t.sip), null);
    const m = createSessionMarker({ runId: 'run-a', pid: 7, mode: 'online w1-tests', out: '/o/a', now: new Date(Date.UTC(2026, 11, 10)) }, t.sip);
    assert.equal(m.phase, 'preflight');
    assert.equal(sessionMarkerPresent(t.sip), true);
    assert.deepEqual(readSessionMarker(t.sip), m);
    assert.deepEqual(fs.readdirSync(path.dirname(t.sip)), ['SESSION-IN-PROGRESS'], 'no temporary file is left');
    assert.match(m.meaning, /VOID/);
    assert.match(m.meaning, /nothing is terminated automatically/);
    // Forward only; the same phase again is a no-op.
    assert.equal(advanceSessionMarker('run-a', 'stack-start', t.sip).phase, 'stack-start');
    assert.equal(advanceSessionMarker('run-a', 'stack-start', t.sip).phases.length, 2);
    assert.throws(() => advanceSessionMarker('run-a', 'preflight', t.sip), /cannot go back from stack-start to preflight/);
    assert.throws(() => advanceSessionMarker('run-a', 'finished', t.sip), /cannot go back|phase/);
    const d = advanceSessionMarker('run-a', 'database-change', t.sip);
    assert.deepEqual(d.phases.map((p) => p.phase), ['preflight', 'stack-start', 'database-change']);
    assert.ok(validSessionMarker(readSessionMarker(t.sip)));
    // Completion: every condition must hold; otherwise it stays (not a safety problem by itself).
    const dest = path.join(t.dir, 'run-a');
    fs.mkdirSync(dest);
    for (const [cond, re] of [
      [{ reportWritten: false, watchdogConfirmed: true, stackStopped: true }, /final report not written/],
      [{ reportWritten: true, watchdogConfirmed: false, stackStopped: true }, /watchdog exit not confirmed/],
      [{ reportWritten: true, watchdogConfirmed: true, stackStopped: false }, /Supabase stop not verified/],
    ]) {
      const c = completeSessionMarker('run-a', dest, cond, t.sip);
      assert.equal(c.cleared, false);
      assert.equal(c.safety, false);
      assert.match(c.reason, re);
      assert.equal(sessionMarkerPresent(t.sip), true, 'the marker stays');
    }
    const ok = completeSessionMarker('run-a', dest, { reportWritten: true, watchdogConfirmed: true, stackStopped: true }, t.sip);
    assert.deepEqual(ok, { cleared: true, to: path.join(dest, 'SESSION-IN-PROGRESS.completed.json') });
    assert.equal(sessionMarkerPresent(t.sip), false);
    assert.equal(JSON.parse(fs.readFileSync(ok.to, 'utf8')).phase, 'database-change', 'kept as evidence');
  } finally { t.rm(); }
});

test('session marker, abnormal termination: a run that never completes leaves the marker; every session is refused; only --resolve-session may run', () => {
  const t = tmp();
  try {
    createSessionMarker({ runId: 'run-a', pid: 7, mode: 'online w1-tests', out: '/o/a' }, t.sip);
    advanceSessionMarker('run-a', 'stack-start', t.sip);
    // (the process is killed here: nothing else runs)
    assert.equal(sessionMarkerPresent(t.sip), true);
    assert.match(sessionMarkerPreflight('session', true), /SESSION-IN-PROGRESS marker present .* VOID\. Nothing was started\. Only the separately approved --resolve-session route/);
    assert.equal(sessionMarkerPreflight('session', false), null);
    assert.equal(sessionMarkerPreflight('check-protection', true), null);
    assert.equal(sessionMarkerPreflight('resolve', true), null);
    assert.match(sessionMarkerPreflight('resolve', false), /no interrupted session to resolve/);
    // A new session can never take it over: creation is exclusive.
    assert.throws(() => createSessionMarker({ runId: 'run-b', pid: 8, mode: 'online w1-tests', out: '/o/b' }, t.sip), (e) => e.code === 'EEXIST');
    assert.equal(readSessionMarker(t.sip).runId, 'run-a', 'the existing marker is unchanged');
    assert.deepEqual(fs.readdirSync(path.dirname(t.sip)), ['SESSION-IN-PROGRESS'], 'the losing temporary file was removed');
  } finally { t.rm(); }
});

test('session marker, missing or malformed data: read fail-closed; never treated as absent; never advanced or cleared', () => {
  const t = tmp();
  try {
    fs.mkdirSync(path.dirname(t.sip), { recursive: true });
    for (const [content, why] of [['{ torn', 'not JSON'], ['{}', 'malformed'], [JSON.stringify(sipValue({ phase: 'finished' })), 'malformed'],
      [JSON.stringify(sipValue({ phases: [] })), 'malformed'], [JSON.stringify(sipValue({ runId: '' })), 'malformed'],
      [JSON.stringify(sipValue({ phase: 'stack-start' })), 'malformed'], ['null', 'malformed']]) {
      fs.writeFileSync(t.sip, content);
      assert.equal(sessionMarkerPresent(t.sip), true, content);
      assert.equal(readSessionMarker(t.sip).unreadable, why, content);
      assert.throws(() => advanceSessionMarker('run-a', 'database-change', t.sip), /unreadable/);
      const c = completeSessionMarker('run-a', t.dir, { reportWritten: true, watchdogConfirmed: true, stackStopped: true }, t.sip);
      assert.deepEqual([c.cleared, c.safety], [false, true]);
      assert.equal(fs.readFileSync(t.sip, 'utf8'), content, 'never rewritten');
    }
    // Any stat/read error other than "missing" counts as present.
    for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
      assert.equal(sessionMarkerPresent(t.sip, { statSync: () => { throw err(code); } }), true, code);
      assert.deepEqual(readSessionMarker(t.sip, { readFileSync: () => { throw err(code); } }), { unreadable: code });
    }
    fs.rmSync(t.sip);
    // Missing at the end of a run that created it: a SAFETY problem, never "cleared".
    const gone = completeSessionMarker('run-a', t.dir, { reportWritten: true, watchdogConfirmed: true, stackStopped: true }, t.sip);
    assert.deepEqual([gone.cleared, gone.safety], [false, true]);
    assert.match(gone.reason, /missing at the end/);
    assert.throws(() => advanceSessionMarker('run-a', 'stack-start', t.sip), /missing/);
  } finally { t.rm(); }
});

test('session marker, conflicting markers: another run\'s marker is never advanced or cleared; REBUILD-REQUIRED is independent', () => {
  const t = tmp();
  try {
    createSessionMarker({ runId: 'run-a', pid: 7, mode: 'online w1-tests', out: '/o/a' }, t.sip);
    assert.throws(() => advanceSessionMarker('run-b', 'stack-start', t.sip), /belongs to run run-a, not run-b/);
    const c = completeSessionMarker('run-b', t.dir, { reportWritten: true, watchdogConfirmed: true, stackStopped: true }, t.sip);
    assert.deepEqual([c.cleared, c.safety], [false, true]);
    assert.match(c.reason, /belongs to run run-a/);
    assert.equal(readSessionMarker(t.sip).phase, 'preflight', 'unchanged');
    // Both markers at once: each blocks ordinary sessions on its own; clearing
    // the session marker never clears REBUILD-REQUIRED (and vice versa).
    writeRebuildMarker({ at: 'T', by: 'session', kind: 'planned', reasons: ['x'] }, t.marker);
    assert.ok(markerPreflight('session', rebuildMarkerPresent(t.marker)));
    assert.ok(sessionMarkerPreflight('session', sessionMarkerPresent(t.sip)));
    completeSessionMarker('run-a', t.dir, { reportWritten: true, watchdogConfirmed: true, stackStopped: true }, t.sip);
    assert.equal(sessionMarkerPresent(t.sip), false);
    assert.equal(rebuildMarkerPresent(t.marker), true, 'REBUILD-REQUIRED stays until a verified rebuild');
    clearRebuildMarker(t.marker);
    assert.equal(sessionMarkerPresent(t.sip), false);
  } finally { t.rm(); }
});

test('--resolve-session decision: blocks while anything may run (never terminates); REBUILD-REQUIRED from stack-start on; unreadable = worst case', () => {
  const clean = { leftovers: { ok: true }, dockerOk: true, runningContainers: [], listeners: [] };
  const at = (phase) => sipValue({ phase, phases: [{ phase, at: 'T' }] });
  assert.deepEqual(resolveDecision({ ...clean, marker: at('preflight') }),
    { ok: true, phase: 'preflight', writeRebuildRequired: false, runId: 'run-a', out: '/o/a' });
  assert.equal(resolveDecision({ ...clean, marker: at('stack-start') }).writeRebuildRequired, true);
  assert.equal(resolveDecision({ ...clean, marker: at('database-change') }).writeRebuildRequired, true);
  const u = resolveDecision({ ...clean, marker: { unreadable: 'not JSON' } });
  assert.deepEqual([u.ok, u.writeRebuildRequired, u.runId, u.out], [true, true, null, null]);
  assert.match(u.phase, /unknown .* worst case assumed/);
  // Anything still running or unknown blocks.
  const blocked = (o) => resolveDecision({ ...clean, marker: at('stack-start'), ...o });
  assert.match(blocked({ marker: null }).blockers.join(), /no SESSION-IN-PROGRESS marker/);
  assert.match(blocked({ leftovers: { ok: false, blocker: 'node pid 9' } }).blockers.join(), /node pid 9/);
  assert.match(blocked({ dockerOk: false }).blockers.join(), /never starts Docker Desktop/);
  assert.match(blocked({ runningContainers: ['supabase_db_Braunwork'] }).blockers.join(), /supabase_db_Braunwork.*by hand/);
  assert.match(blocked({ runningContainers: null }).blockers.join(), /\(unknown\)/);
  assert.match(blocked({ listeners: [{ port: 54322 }] }).blockers.join(), /listens on 54321-54327/);
  assert.match(blocked({ listeners: null }).blockers.join(), /listens on 54321-54327/);
  for (const o of [{ marker: null }, { dockerOk: false }, { runningContainers: null }, { listeners: null }]) assert.equal(blocked(o).ok, false);
});

const P = (pid, name, commandLine, ppid = 1) => ({ pid, ppid, name, commandLine });

test('C2 leftovers: exact harness forms are owned (session/watchdog, W1 test files and scripts, Migration A local tests, docker exec psql/pg_dump)', () => {
  const list = [
    P(10, 'node.exe', '"C:\\Program Files\\nodejs\\node.exe" tools/offline-db-session/run.mjs --online --w1-tests'),
    P(11, 'node.exe', 'C:\\Program Files\\nodejs\\node.exe C:\\Users\\x\\Braunwork\\tools\\offline-db-session\\run.mjs --watchdog --online --run-id=1 C:\\o'),
    P(12, 'node.exe', 'node.exe --test --test-reporter=tap C:\\Users\\x\\Braunwork\\backend\\test-db\\w1\\catalog.w1db.js'),
    P(13, 'docker.exe', 'docker.exe exec -i -e PGCLIENTENCODING=UTF8 supabase_db_Braunwork psql -U postgres -d postgres -X -v ON_ERROR_STOP=1'),
    P(14, 'docker.exe', 'docker.exe exec supabase_db_Braunwork pg_dumpall -U postgres --roles-only'),
    P(15, 'node.exe', 'node.exe C:\\Users\\x\\Braunwork\\backend\\test-db\\w1\\scripts\\harness.mjs'),
    P(16, 'node.exe', 'node.exe --test backend/test-db/publicInquiry.localdb.js'),
    P(17, 'docker.exe', 'docker.exe exec supabase_db_Braunwork pg_dump -U postgres -d postgres --schema-only'),
  ];
  const c = classifyLeftoverProcesses(list, { selfPids: [] });
  assert.deepEqual(c.owned.map((o) => o.pid), [10, 11, 12, 13, 14, 15, 16, 17]);
  assert.deepEqual(c.ambiguous, []);
  assert.equal(c.ok, false);
  assert.match(c.owned[0].kind, /offline-db-session/);
  assert.match(c.owned[2].kind, /w1db/);
  assert.match(c.owned[3].kind, /docker exec/);
  assert.match(c.owned[5].kind, /scripts/);
  assert.match(c.owned[6].kind, /localdb/);
});

test('C2 leftovers: other forms that may touch the local database are ambiguous (blocking, never "owned"); unrelated processes are ignored', () => {
  const list = [
    // Ambiguous (fail closed):
    P(21, 'node.exe', 'node.exe --test tools/offline-db-session/'),
    P(22, 'node.exe', 'node.exe C:\\other\\my-tools\\offline-db-session\\run.mjs'),
    P(23, 'node.exe', 'node.exe tools/offline-db-session/run.mjs.bak'),
    P(24, 'node.exe', 'node.exe backend/test-db/w1/helpers.js'),
    P(25, 'node.exe', 'node.exe --test backend/test-db/w1/*.w1db.js'),
    P(26, 'node.exe', 'node.exe run.mjs --online --w1-tests'),
    P(27, 'docker.exe', 'docker.exe exec supabase_db_Braunwork ls'),
    P(28, 'psql.exe', 'psql.exe -h 127.0.0.1 -p 54322 -U postgres'),
    P(29, 'supabase.exe', 'supabase.exe start'),
    P(30, 'supabase-go.exe', 'supabase-go.exe db reset'),
    P(31, 'node.exe', 'node.exe --test test-db/catalog.w1db.js'),
    // G3 round 2 additions (ambiguous):
    P(32, 'docker.exe', 'docker.exe exec supabase_rest_Braunwork psql'),
    P(33, 'docker.exe', 'docker.exe exec -i 3f2a9c1b7e44 psql -U postgres'),
    P(34, 'docker.exe', 'docker.exe run --rm --network host postgres:17 psql -h 127.0.0.1 -p 54322'),
    P(35, 'docker.exe', 'docker.exe logs -f supabase_db_Braunwork'),
    P(36, 'pg_dump.exe', 'pg_dump.exe -h 127.0.0.1 -p 54322 -U postgres'),
    P(37, 'pg_dumpall.exe', 'pg_dumpall.exe --roles-only'),
    P(38, 'pg_restore.exe', 'pg_restore.exe -d postgres x.dump'),
    P(39, 'node.exe', 'node.exe C:\\Users\\x\\Braunwork\\backend\\server.js'),
    P(47, 'node.exe', 'node.exe run.mjs --online --w1-fixtures'),
    P(48, 'node.exe', 'node.exe run.mjs --resolve-session'),
    P(49, 'node.exe', 'node.exe run.mjs --online --r0'),
    // Unrelated (ignored):
    P(40, 'node.exe', 'node.exe c:\\Users\\x\\.vscode\\extensions\\anthropic.claude-code\\cli.js'),
    P(41, 'docker.exe', 'docker.exe images --format {{.Repository}}'),
    P(42, 'docker.exe', 'docker.exe ps --filter name=supabase_'),
    P(43, 'node.exe', 'node.exe some/other/run.mjs --verbose'),
    P(44, 'node.exe', 'node.exe vite.js --port 5173'),
    P(45, 'bash.exe', null),
    P(46, 'powershell.exe', ''),
  ];
  const c = classifyLeftoverProcesses(list, { selfPids: [] });
  assert.deepEqual(c.owned, []);
  assert.deepEqual(c.ambiguous.map((a) => a.pid), [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 47, 48, 49]);
  const why = Object.fromEntries(c.ambiguous.map((a) => [a.pid, a.why]));
  assert.match(why[26], /relative path/);
  assert.match(why[27], /another command/);
  assert.match(why[28], /psql on the host/);
  assert.match(why[29], /Supabase CLI/);
  assert.match(why[32], /another container/);
  assert.match(why[33], /possibly by ID/);
  assert.match(why[34], /naming supabase_db or port 54322/);
  assert.match(why[35], /naming supabase_db/);
  assert.match(why[36], /pg_dump on the host/);
  assert.match(why[37], /pg_dumpall on the host/);
  assert.match(why[38], /pg_restore on the host/);
  assert.match(why[39], /server\.js/);
  for (const pid of [47, 48, 49]) assert.match(why[pid], /relative path/);
  assert.equal(c.ok, false);
  // The same list without the ambiguous entries is clean.
  assert.equal(classifyLeftoverProcesses(list.filter((p) => p.pid >= 40 && p.pid <= 46), { selfPids: [] }).ok, true);
});

test('C2 leftovers: the listing in run.mjs queries exactly CANDIDATE_NAMES; re-checks exclude this run\'s watchdog', () => {
  assert.deepEqual([...CANDIDATE_NAMES], ['node.exe', 'docker.exe', 'psql.exe', 'supabase.exe', 'supabase-go.exe',
    'pg_dump.exe', 'pg_dumpall.exe', 'pg_restore.exe']);
  assert.ok(Object.isFrozen(CANDIDATE_NAMES));
  const run = fs.readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
  assert.match(run, /const filter = CANDIDATE_NAMES\.map\(\(n\) => `Name='\$\{n\}'`\)\.join\(' OR '\);/);
  assert.ok(!/Name='node\.exe' OR/.test(run), 'no hand-written name list is left');
  assert.match(run, /const self = \[process\.pid, process\.ppid, \.\.\.\(watchdog\?\.pid \? \[watchdog\.pid\] : \[\]\)\];/);
  // Its own watchdog is skipped; another watchdog is not.
  const wd = P(50, 'node.exe', 'node.exe tools/offline-db-session/run.mjs --watchdog --online');
  assert.equal(classifyLeftoverProcesses([wd], { selfPids: [1, 2, 50] }).ok, true);
  assert.equal(classifyLeftoverProcesses([wd], { selfPids: [1, 2] }).ok, false);
});

test('C2 leftovers: unreadable command lines of node/docker/psql fail closed; this process and its parent are never classified', () => {
  const c = classifyLeftoverProcesses([
    P(1, 'node.exe', null), P(2, 'docker.exe', '   '), P(3, 'psql.exe', undefined), P(4, 'NODE.EXE', 'node.exe x.js'),
    P(5, 'node.exe', 'node.exe tools/offline-db-session/run.mjs --online'), P(6, 'node.exe', null),
  ], { selfPids: [5, 6] });
  assert.deepEqual(c.ambiguous.map((a) => [a.pid, a.name]), [[1, 'node.exe'], [2, 'docker.exe'], [3, 'psql.exe']]);
  assert.deepEqual(c.owned, []);
  assert.equal(c.ok, false);
  assert.equal(classifyLeftoverProcesses([], { selfPids: [] }).ok, true);
});

test('C2 preflight: a failing listing or any owned/ambiguous process is a blocker; nothing is ever terminated', () => {
  const failing = leftoverPreflight(() => { throw new Error('process query failed (exit 1)'); }, [1]);
  assert.equal(failing.ok, false);
  assert.match(failing.blocker, /leftover-process check failed \(process query failed \(exit 1\)\); nothing was started or terminated/);
  const found = leftoverPreflight(() => [P(9, 'node.exe', 'node tools/offline-db-session/run.mjs --online'), P(8, 'docker.exe', null)], [1]);
  assert.equal(found.ok, false);
  assert.match(found.blocker, /offline-db-session \(run\.mjs\) pid 9; docker\.exe pid 8 \(command line not readable\)\. Nothing was terminated/);
  assert.deepEqual(leftoverPreflight(() => [], [1]), { ok: true, detail: 'no leftover session, W1 test or docker exec psql process' });
  // The module has no way to terminate anything.
  const src = fs.readFileSync(new URL('./sessionGuards.mjs', import.meta.url), 'utf8');
  assert.ok(!/process\.kill|taskkill|Stop-Process|child_process/.test(src));
});

test('C2 process list: one object or an array from ConvertTo-Json; anything else throws (the caller fails closed)', () => {
  assert.deepEqual(parseProcessList(''), []);
  assert.deepEqual(parseProcessList('{"ProcessId":5,"ParentProcessId":4,"Name":"node.exe","CommandLine":null}'),
    [{ pid: 5, ppid: 4, name: 'node.exe', commandLine: null }]);
  assert.equal(parseProcessList('[{"ProcessId":5,"Name":"a"},{"ProcessId":6,"Name":"b","CommandLine":"x"}]').length, 2);
  assert.throws(() => parseProcessList('not json'));
  assert.throws(() => parseProcessList('[{"Name":"x"}]'), /unexpected process list entry/);
  assert.throws(() => parseProcessList('[null]'), /unexpected process list entry/);
});

test('C4 result: VOID wins over everything (never PASS after an abnormal outcome); then BLOCKED, TESTS FAILED, PASS', () => {
  assert.equal(sessionResult({ voided: true, blockers: 0, testsFailed: false }), 'VOID');
  assert.equal(sessionResult({ voided: true, blockers: 3, testsFailed: true }), 'VOID');
  assert.equal(sessionResult({ voided: false, blockers: 1, testsFailed: true }), 'BLOCKED');
  assert.equal(sessionResult({ voided: false, blockers: 0, testsFailed: true }), 'TESTS FAILED');
  assert.equal(sessionResult({ voided: false, blockers: 0, testsFailed: false }), 'PASS');
});

test('C4 wiring in run.mjs (static): the result comes from sessionResult; the trip record is written atomically; the marker is written before the stop', () => {
  const run = fs.readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
  assert.match(run, /report\.result = sessionResult\(\{ voided: report\.void === true/);
  assert.match(run, /const save = \(trip\) => \{ try \{ atomicWriteJson\(WD_TRIP, trip\); \}/);
  assert.match(run, /markRebuild: \(info\) => writeRebuildMarker\(/);
  const stop = run.slice(run.indexOf('function stopSupabase(reason)'), run.indexOf('// End of session: ask'));
  const mark = stop.indexOf('if (sessionAbnormal(reason)) markAbnormal(');
  const coordinated = stop.indexOf('coordinatedStop(');
  assert.ok(mark > 0 && coordinated > mark, 'markAbnormal comes before coordinatedStop in stopSupabase');
  assert.ok(stop.lastIndexOf('markAbnormal(') < coordinated, 'every marker write in stopSupabase precedes the stop');
  assert.ok(!/fs\.writeFileSync\(WD_TRIP/.test(run), 'no plain (non-atomic) trip record write is left');
  assert.ok(!/cleanupInterrupted|beginCleanup|cleanupAuth/.test(run), 'the removed Auth cleanup is not referenced');
  // The marker and leftover checks run before Docker, images, the watchdog
  // and any start.
  const main = run.slice(run.indexOf('async function main()'));
  const at = (s) => main.indexOf(s);
  assert.ok(at('REBUILD-REQUIRED marker check') > 0 && at('REBUILD-REQUIRED marker check') < at('leftover processes from an earlier session'));
  assert.ok(at('leftover processes from an earlier session') < at('cached CLI (package, SHA-256 pins, version)'));
  assert.ok(at('leftover processes from an earlier session') < at('startWatchdog()'));
  // G3 round 2 order before anything starts: session marker check, REBUILD
  // marker check, leftovers, reviewed manifest, then the session marker is
  // created; only then the CLI check, Docker Desktop and the watchdog.
  const order = ['SESSION-IN-PROGRESS marker check', 'REBUILD-REQUIRED marker check', 'leftover processes from an earlier session',
    'reviewed baseline manifest (before anything starts)', 'SESSION-IN-PROGRESS marker created (phase preflight)',
    'cached CLI (package, SHA-256 pins, version)', 'spawn(DOCKER_DESKTOP', 'startWatchdog()'];
  for (let i = 1; i < order.length; i += 1) assert.ok(at(order[i - 1]) > 0 && at(order[i - 1]) < at(order[i]), `${order[i - 1]} before ${order[i]}`);
  assert.match(main, /sessionMarkerPreflight\('session', sipHere\)/);
  assert.match(main, /baselineGate\(W1_SESSION \? 'sql' : REBUILD \? 'rebuild' : R0 \? 'r0' : 'none', REPO\)/);
  assert.match(main, /e\.code === 'EEXIST' \? 'another session created it'/);
  // A Supabase stack that is already running blocks before the watchdog and
  // the start; nothing is stopped.
  const runningCheck = at("docker(['ps', '--filter', 'name=supabase_', '--format', '{{.Names}}'])");
  assert.ok(runningCheck > 0 && runningCheck < at('startWatchdog()'));
  assert.ok(at("report.blockers.push(running.status === 0") > runningCheck);
  // The leftover re-check and the stack-start phase run after the watchdog
  // gate and before supabase start.
  const recheckStart = at("leftoverRecheck('right before supabase start')");
  const stackStart = at("advanceSessionMarker(SESSION_RUN_ID, 'stack-start')");
  assert.ok(recheckStart > at('const wd = await waitForWatchdog()') && stackStart > recheckStart);
  assert.ok(stackStart < at('supabaseEverStarted = true;') && at('supabaseEverStarted = true;') < at("spawn(SUPABASE, ['start']"));
  // afterBaseline (before the first SQL statement): re-check, E0 = reviewed
  // manifest (never recorded), client evidence, database-change phase, then
  // the planned REBUILD-REQUIRED marker.
  const ab = main.slice(at('const afterBaseline = async (E0) => {'), at('const tools = makeDbTools('));
  const seq = ["leftoverRecheck('right before the first SQL statement')", 'compareWithManifest(E0)', 'pg_catalog.pg_stat_activity',
    "advanceSessionMarker(SESSION_RUN_ID, 'database-change')", "kind: 'planned'"];
  for (let i = 1; i < seq.length; i += 1) assert.ok(ab.indexOf(seq[i - 1]) > 0 && ab.indexOf(seq[i - 1]) < ab.indexOf(seq[i]), `${seq[i - 1]} before ${seq[i]}`);
  assert.match(ab, /\$\{W1_FIXTURES \? '--w1-fixtures' : W1_PUBLISH \? '--w1-publish' : '--w1-tests'\} session is about to run SQL/);
  assert.match(ab, /throw new StepError\(`the database-change phase or the REBUILD-REQUIRED marker could not be recorded/);
  // The planned marker: afterBaseline and R0 (before its db reset) only.
  assert.equal(run.split("kind: 'planned'").length, 3);
  const rb = main.slice(at('// 7c. The rebuild routes'), at('// 7b. W1 sessions'));
  const r0Seq = ["tools.exportE('E_BEFORE_R0')", "advanceSessionMarker(SESSION_RUN_ID, 'database-change')", "kind: 'planned'", 'await rebuildWith();'];
  for (let i = 1; i < r0Seq.length; i += 1) assert.ok(rb.indexOf(r0Seq[i - 1]) > 0 && rb.indexOf(r0Seq[i - 1]) < rb.indexOf(r0Seq[i]), `${r0Seq[i - 1]} before ${r0Seq[i]}`);
  // Every rebuild compares with the reviewed manifest; nothing is recorded.
  assert.match(main, /const manifestBaseline = \{ \.\.\.report\.baselineExpected, source: 'reviewed baseline manifest \(baselineManifest\.mjs\)' \};/);
  assert.match(main, /baseline: manifestBaseline/);
  // --mg2 is retired: one SQL route (the W1 sessions) passes afterBaseline.
  assert.equal((main.match(/files: mg2Files, afterBaseline/g) ?? []).length, 1);
  assert.ok(!/\bMG2\b/.test(run.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')), 'no MG2 route flag left');
  // mg2.mjs calls afterBaseline after E0/D0 and before the diagnostic dry run (the first SQL).
  const mg2 = fs.readFileSync(new URL('./mg2.mjs', import.meta.url), 'utf8');
  const call = mg2.indexOf('if (afterBaseline) await afterBaseline(E0);');
  assert.ok(call > mg2.indexOf("const D0 = fingerprint('D0');") && call < mg2.indexOf('diagnosticRun(files.migration.dryRun)'));
  // End of session: the report is written atomically first; only then may
  // the session marker be cleared; a marker problem is a SAFETY blocker.
  const fin = run.slice(run.lastIndexOf('await finishSession();'));
  const written = fin.indexOf("atomicWriteJson(path.join(OUT, 'report.json'), report); reportWritten = true;");
  assert.ok(written > 0 && written < fin.indexOf('completeSessionMarker(SESSION_RUN_ID, OUT, { reportWritten, ...endState })'));
  assert.match(fin, /if \(c\.safety\) \{\s+report\.blockers\.push\(`SAFETY: \$\{c\.reason\}`\);/);
  assert.match(run, /endState\.stackStopped = left\.length === 0 && contR\.status === 0 && !contR\.out;/);
  // --resolve-session: read-only checks; never starts Docker Desktop, stops
  // Supabase or terminates anything.
  const resolve = run.slice(run.indexOf('if (RESOLVE) {'), run.indexOf('if (WATCHDOG) {', run.indexOf('if (RESOLVE) {')));
  assert.ok(resolve.length > 500);
  assert.ok(!/DOCKER_DESKTOP|stopSupabase|coordinatedStop|taskkill|process\.kill|Stop-Process|resetDb|'stop'|'start'/.test(resolve));
  assert.ok(resolve.indexOf('resolveDecision(') < resolve.indexOf('writeRebuildMarker('));
  assert.ok(resolve.indexOf('writeRebuildMarker(') < resolve.indexOf('fs.renameSync(SESSION_MARKER_FILE'));
  assert.match(resolve, /path\.resolve\(d\.out\)\.startsWith\(outRoot\)/);
});
