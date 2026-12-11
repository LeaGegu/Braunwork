// Unit tests of guardLoop.mjs (the in-process guard of run.mjs without
// blocking the session's event loop; finding of 2026-12-11) and of its
// wiring in run.mjs. No database, Docker or Supabase. The runCommand /
// runPowerShell tests start child processes (node, PowerShell).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_OUTPUT_CHARS, createGuardLoop, runCommand, runPowerShell } from './guardLoop.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flush = () => new Promise((r) => setImmediate(r));

// Manual timers and clock: fire() runs the earliest pending timer and moves
// the clock to its due time.
function fakeTimers() {
  let t = 0;
  const pending = [];
  return {
    pending,
    now: () => t,
    advance: (ms) => { t += ms; },
    timers: {
      setTimeout: (fn, ms) => { const h = { fn, ms, at: t + ms }; pending.push(h); return h; },
      clearTimeout: (h) => { const i = pending.indexOf(h); if (i >= 0) pending.splice(i, 1); },
    },
    fire() {
      pending.sort((a, b) => a.at - b.at);
      const h = pending.shift();
      if (!h) return false;
      t = Math.max(t, h.at);
      h.fn();
      return true;
    },
  };
}

// ---- createGuardLoop ----

test('guard loop: first check 5 s after start; the next 5 s after the previous one STARTED, at once after a check longer than 5 s', async () => {
  const ft = fakeTimers();
  const durations = [1000, 7000, 2000];
  const starts = [];
  let n = 0;
  const loop = createGuardLoop({ intervalMs: 5000, timers: ft.timers, now: ft.now,
    check: async () => { starts.push(ft.now()); ft.advance(durations[n++] ?? 0); } });
  loop.start();
  assert.equal(loop.active, true);
  assert.deepEqual(ft.pending.map((h) => h.ms), [5000]);
  ft.fire(); await flush();
  assert.deepEqual(starts, [5000]);
  assert.deepEqual(ft.pending.map((h) => h.ms), [4000], 'a 1 s check: the next starts 5 s after its start');
  ft.fire(); await flush();
  assert.deepEqual(starts, [5000, 10000]);
  assert.deepEqual(ft.pending.map((h) => h.ms), [0], 'a 7 s check: the next starts at once');
  ft.fire(); await flush();
  assert.deepEqual(starts, [5000, 10000, 17000]);
  assert.equal(loop.checks, 3);
  loop.halt();
  assert.equal(ft.pending.length, 0);
  assert.equal(loop.active, false);
});

test('guard loop: one check at a time; stop() waits for the running check and nothing starts afterwards', async () => {
  const ft = fakeTimers();
  let release = null;
  let count = 0;
  const loop = createGuardLoop({ intervalMs: 5000, timers: ft.timers, now: ft.now,
    check: () => { count += 1; return new Promise((r) => { release = r; }); } });
  loop.start();
  ft.fire(); await flush();
  assert.equal(count, 1);
  assert.equal(loop.checking, true);
  assert.equal(ft.pending.length, 0, 'no further check is scheduled while one runs');
  let stopped = false;
  const s = loop.stop().then(() => { stopped = true; });
  await flush(); await flush();
  assert.equal(stopped, false, 'stop() waits for the running check');
  release();
  await s;
  assert.equal(stopped, true);
  assert.equal(loop.checking, false);
  assert.equal(ft.pending.length, 0, 'nothing is scheduled after stop()');
  assert.equal(loop.active, false);
  assert.equal(count, 1);
});

test('guard loop: halt() from inside a check (as guardFail does) ends the loop after that check', async () => {
  const ft = fakeTimers();
  let loop = null;
  let count = 0;
  loop = createGuardLoop({ intervalMs: 5000, timers: ft.timers, now: ft.now, check: async () => { count += 1; loop.halt(); } });
  loop.start();
  ft.fire(); await flush();
  assert.equal(count, 1);
  assert.equal(ft.pending.length, 0);
  assert.equal(loop.active, false);
  await loop.stop();
});

test('guard loop: an error thrown by a check goes to onError and the loop goes on; a throwing onError does not break it', async () => {
  const ft = fakeTimers();
  const errors = [];
  let n = 0;
  const loop = createGuardLoop({ intervalMs: 5000, timers: ft.timers, now: ft.now,
    check: async () => { n += 1; throw new Error(`boom ${n}`); },
    onError: (e) => { errors.push(e.message); if (errors.length === 2) throw new Error('handler failed'); } });
  loop.start();
  ft.fire(); await flush();
  assert.deepEqual(errors, ['boom 1']);
  assert.equal(ft.pending.length, 1);
  ft.fire(); await flush();
  assert.deepEqual(errors, ['boom 1', 'boom 2']);
  assert.equal(ft.pending.length, 1, 'still scheduled after the handler threw');
  await loop.stop();
  // A synchronous throw inside the check function is handled the same way.
  const errs2 = [];
  const loop2 = createGuardLoop({ intervalMs: 5000, timers: ft.timers, now: ft.now,
    check: () => { throw new Error('sync'); }, onError: (e) => errs2.push(e.message) });
  loop2.start(); ft.fire(); await flush();
  assert.deepEqual(errs2, ['sync']);
  await loop2.stop();
});

test('guard loop: start() twice schedules once; start() after halt() while a check runs lets that check schedule the next', async () => {
  const ft = fakeTimers();
  let release = null;
  const loop = createGuardLoop({ intervalMs: 5000, timers: ft.timers, now: ft.now,
    check: () => new Promise((r) => { release = r; }) });
  loop.start(); loop.start();
  assert.equal(ft.pending.length, 1);
  ft.fire(); await flush();
  loop.halt();
  loop.start();
  assert.equal(ft.pending.length, 0, 'not scheduled twice while the check runs');
  release(); await flush(); await flush();
  assert.equal(ft.pending.length, 1, 'the finished check scheduled the next one');
  await loop.stop();
  assert.equal(ft.pending.length, 0);
});

test('guard loop: invalid arguments are refused', () => {
  assert.throws(() => createGuardLoop({ check: null }), /check must be a function/);
  assert.throws(() => createGuardLoop({ check: () => {}, intervalMs: 0 }), /intervalMs/);
  assert.throws(() => createGuardLoop({ check: () => {}, intervalMs: 2.5 }), /intervalMs/);
});

test('guard loop (real timers): an asynchronous check leaves the event loop free; a synchronous one (the guard before 2026-12-11) blocks it', async () => {
  // Asynchronous check (the new guard: it waits for a child process).
  const loop = createGuardLoop({ intervalMs: 10, check: () => new Promise((r) => setTimeout(r, 400)) });
  loop.start();
  await sleep(50);
  assert.equal(loop.checking, true, 'the check is running');
  let t0 = performance.now();
  await sleep(20);
  const lagAsync = performance.now() - t0 - 20;
  await loop.stop();
  assert.ok(lagAsync < 150, `a 20 ms timer ran ${Math.round(lagAsync)} ms late while the asynchronous check ran`);
  // Synchronous check of 400 ms (the old guard ran spawnSync): the same timer
  // waits for it.
  let loop2 = null;
  loop2 = createGuardLoop({ intervalMs: 10, check: () => { const end = Date.now() + 400; while (Date.now() < end) { /* busy */ } loop2.halt(); } });
  t0 = performance.now();
  loop2.start();
  await sleep(20);
  const lagSync = performance.now() - t0 - 20;
  await loop2.stop();
  assert.ok(lagSync >= 300, `with the synchronous check the 20 ms timer was only ${Math.round(lagSync)} ms late`);
});

// ---- runCommand / runPowerShell (these start child processes) ----

test('runCommand: exit status, standard output and error, trimmed (like spawnSync)', async () => {
  const r = await runCommand(process.execPath, ['-e', 'process.stdout.write(" out \\n"); process.stderr.write("err\\n"); process.exitCode = 3;']);
  assert.deepEqual(r, { status: 3, out: 'out', err: 'err' });
  const ok = await runCommand(process.execPath, ['-e', 'console.log(JSON.stringify({ a: 1 }))']);
  assert.equal(ok.status, 0);
  assert.deepEqual(JSON.parse(ok.out), { a: 1 });
});

test('runCommand: a program that does not end is ended at the time-out (kill on its handle) and reported with status null', async () => {
  const spawned = [];
  const spawnFn = (...a) => { const c = spawn(...a); spawned.push(c); return c; };
  const t0 = Date.now();
  const r = await runCommand(process.execPath, ['-e', 'process.stdout.write("started"); setInterval(() => {}, 1000);'], { timeoutMs: 1500, spawnFn });
  assert.equal(r.status, null);
  assert.equal(r.timedOut, true);
  assert.ok(Date.now() - t0 < 10000);
  assert.equal(spawned.length, 1);
  const c = spawned[0];
  const exited = c.exitCode !== null || c.signalCode !== null
    || await new Promise((res) => { const t = setTimeout(() => res(false), 10000); c.once('exit', () => { clearTimeout(t); res(true); }); });
  assert.equal(exited, true, 'the program was ended');
});

test('runCommand: a program that cannot start gives status null and the error; it never rejects', async () => {
  const r = await runCommand(path.join(HERE, 'no-such-program-for-this-test.exe'), []);
  assert.equal(r.status, null);
  assert.equal(typeof r.error, 'string');
  const thrown = await runCommand('x', [], { spawnFn: () => { throw new Error('spawn refused'); } });
  assert.deepEqual(thrown, { status: null, out: '', err: '', error: 'spawn refused' });
});

test('runCommand: more output than spawnSync accepts (1 MiB) gives status null and ends the program', async () => {
  const spawned = [];
  const spawnFn = (...a) => { const c = spawn(...a); spawned.push(c); return c; };
  const r = await runCommand(process.execPath, ['-e', `const s = 'x'.repeat(65536); setInterval(() => process.stdout.write(s), 1);`], { spawnFn, timeoutMs: 20000 });
  assert.equal(r.status, null);
  assert.equal(r.error, 'output too large');
  assert.ok(MAX_OUTPUT_CHARS === 1024 * 1024);
  const c = spawned[0];
  const exited = c.exitCode !== null || c.signalCode !== null
    || await new Promise((res) => { const t = setTimeout(() => res(false), 10000); c.once('exit', () => { clearTimeout(t); res(true); }); });
  assert.equal(exited, true);
});

test('runPowerShell: runs PowerShell with the same arguments as the synchronous ps() in run.mjs', { skip: process.platform !== 'win32' && 'Windows only', timeout: 60000 }, async () => {
  const r = await runPowerShell("Write-Output 'guard'; exit 0");
  assert.equal(r.status, 0);
  assert.equal(r.out, 'guard');
  const f = await runPowerShell('exit 7');
  assert.equal(f.status, 7);
  const run = fs.readFileSync(path.join(HERE, 'run.mjs'), 'utf8');
  assert.match(run, /spawnSync\('powershell\.exe', \['-NoProfile', '-NonInteractive', '-Command', command\]/);
  const mod = fs.readFileSync(path.join(HERE, 'guardLoop.mjs'), 'utf8');
  assert.match(mod, /runCommand\('powershell\.exe', \['-NoProfile', '-NonInteractive', '-Command', command\], options\)/);
});

// ---- Wiring in run.mjs (source checks) ----

const RUN = fs.readFileSync(path.join(HERE, 'run.mjs'), 'utf8');
const body = (start, end) => {
  const i = RUN.indexOf(start);
  assert.ok(i >= 0, `run.mjs has ${start}`);
  const j = RUN.indexOf(end, i + start.length);
  assert.ok(j > i, `run.mjs has ${end} after ${start}`);
  return RUN.slice(i, j);
};

test('run.mjs: the in-process guard uses the asynchronous checks through createGuardLoop (5 s), with no synchronous protection() call and no setInterval', () => {
  assert.match(RUN, /import \{ createGuardLoop, runPowerShell \} from '\.\/guardLoop\.mjs';/);
  const loop = body('const guard = createGuardLoop({', '});');
  assert.match(loop, /intervalMs: 5000,/);
  assert.match(loop, /check: guardCheck,/);
  assert.match(loop, /onError: \(e\) => guardFail\(/);
  const check = body('async function guardCheck() {', '\nfunction startGuard() {');
  assert.match(check, /const i = await protectionAsync\(\);/);
  assert.doesNotMatch(check, /\bprotection\(\)/);
  // The same order as before: trip / watchdog exit, heartbeat, protection.
  const a = check.indexOf('tripSeen() || watchdogExited');
  const b = check.indexOf('heartbeatProblem(readHeartbeat(), thisWatchdog())');
  const c = check.indexOf('await protectionAsync()');
  assert.ok(a > 0 && a < b && b < c);
  assert.match(check, /^async function guardCheck\(\) \{\n {2}if \(!supabaseStarted \|\| guardFailed \|\| stopRequested\) return;/);
  const start = body('function startGuard() {', '\n}');
  assert.doesNotMatch(start, /setInterval/);
  assert.match(start, /guard\.start\(\);/);
  // The only setInterval left is the start-phase check around `supabase start`.
  assert.equal((RUN.match(/setInterval\(/g) ?? []).length, 1);
  assert.match(RUN, /const startCheck = setInterval\(\(\) => \{\n {6}const i = protection\(\);/);
  assert.doesNotMatch(RUN, /guardTimer/);
});

test('run.mjs: protectionAsync runs the same scripts and parsing as protection(), in the same order', () => {
  assert.match(RUN, /const isolation = \(\) => parseIsolation\(ps\(ISOLATION_PS\)\);/);
  assert.match(RUN, /const firewallCheck = \(\) => parseFirewall\(ps\(FIREWALL_PS\)\);/);
  assert.match(RUN, /const listenerCheck = \(requireAll\) => parseListeners\(ps\(LISTENER_PS\), requireAll\);/);
  const sync = body('function protection() {', '\n}');
  assert.match(sync, /if \(OFFLINE\) return isolation\(\);/);
  assert.match(sync, /return combineProtection\(firewallCheck\(\), dockerSettingCheck\(\), listenerCheck\(false\)\);/);
  const asyncBody = body('async function protectionAsync() {', '\n}');
  assert.match(asyncBody, /if \(OFFLINE\) return parseIsolation\(await runPowerShell\(ISOLATION_PS\)\);/);
  const f = asyncBody.indexOf('parseFirewall(await runPowerShell(FIREWALL_PS))');
  const d = asyncBody.indexOf('dockerSettingCheck()');
  const l = asyncBody.indexOf('parseListeners(await runPowerShell(LISTENER_PS), false)');
  assert.ok(f > 0 && f < d && d < l, 'firewall, Docker setting, listeners');
  assert.match(asyncBody, /return combineProtection\(fw, ds, ls\);/);
  // Each script exists once and is used only through these functions.
  for (const name of ['ISOLATION_PS', 'FIREWALL_PS', 'LISTENER_PS']) {
    assert.equal((RUN.match(new RegExp(`const ${name} = \``, 'g')) ?? []).length, 1);
    assert.equal((RUN.match(new RegExp(`\\b${name}\\b`, 'g')) ?? []).length, 3, `${name}: defined, used synchronously, used asynchronously`);
  }
});

test('run.mjs: guardFail halts the loop (one-shot); finishSession waits for a running check before any stop; the watchdog keeps its synchronous check', () => {
  const fail = body('function guardFail(step, detail, blocker, reason) {', '\n}');
  assert.match(fail, /if \(guardFailed\) return;\n {2}guardFailed = true;\n {2}guard\.halt\(\);/);
  assert.match(fail, /stopSupabase\(reason\);/);
  const fin = body('async function finishSession() {', '\nasync function main() {');
  const w = fin.indexOf('await guard.stop();');
  const s = fin.indexOf('stopSupabase(');
  assert.ok(w > 0 && w < s, 'the guard is stopped (and a running check awaited) before the stop');
  const wd = body('async function watchdogMain() {', '\n}');
  assert.match(wd, /p = isAlive\(parent\) \? protection\(\) :/);
});
