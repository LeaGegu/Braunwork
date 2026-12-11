// The in-process guard of run.mjs without blocking the session's event loop
// (2026-12-11).
//
// Finding (R0 of 2026-12-11, VOID, report 2026-12-11T02-34-03-507Z-r0): the
// guard ran its PowerShell checks synchronously (spawnSync; one online check
// took about 6 s that day) from a 5 s setInterval. Node schedules the next
// run of an interval from the START of the callback, so with a check longer
// than 5 s the next run was already due when the previous one returned: the
// session's event loop got about one turn every 6 s. Every database round
// trip of the session (and its IPC and timers) waited for such a turn; one
// connection right after `db reset` took longer than PostgreSQL's
// authentication_timeout (60 s) and the server closed it ("Connection
// terminated unexpectedly"). Earlier runs passed because a check then took
// under 5 s, which left the loop free for the rest of each interval.
//
// Now the same PowerShell queries run as child processes that the session
// waits for asynchronously (runPowerShell), one check at a time
// (createGuardLoop). A check starts 5 s after the previous one started, or
// at once when that one took longer, so checks run at least as often as
// before. What is checked, and what happens on a failure, is unchanged
// (run.mjs). The watchdog process (its own loop, nothing else to do) keeps
// its synchronous checks.
import { spawn } from 'node:child_process';

export const PS_TIMEOUT_MS = 30000;
// spawnSync's default maxBuffer, kept for parity with the synchronous ps().
export const MAX_OUTPUT_CHARS = 1024 * 1024;

// Runs one program without blocking. Resolves like spawnSync's result:
// { status, out, err } with the output trimmed; status null when the program
// could not start, ended by a signal, was ended at the time-out, or wrote
// more than MAX_OUTPUT_CHARS (then also { error } or { timedOut: true }).
// Never rejects. The time-out ends the wait in every case (also when the
// program has exited but its pipes stay open); the program itself is ended
// with kill() on Node's handle for it (TerminateProcess; that process only).
export function runCommand(exe, args, { timeoutMs = PS_TIMEOUT_MS, spawnFn = spawn } = {}) {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    let timer = null;
    let child = null;
    const finish = (status, extra = {}) => {
      if (done) return;
      done = true;
      if (timer !== null) clearTimeout(timer);
      resolve({ status, out: out.trim(), err: err.trim(), ...extra });
    };
    const end = () => { try { child?.kill(); } catch { /* already gone */ } };
    try {
      child = spawnFn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      finish(null, { error: e.message });
      return;
    }
    timer = setTimeout(() => {
      // The result is recorded first: the kill may emit 'close'.
      finish(null, { timedOut: true });
      end();
    }, timeoutMs);
    const collect = (which) => (d) => {
      if (which === 'out') out += d; else err += d;
      if (out.length + err.length > MAX_OUTPUT_CHARS) { finish(null, { error: 'output too large' }); end(); }
    };
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', collect('out'));
    child.stderr?.on('data', collect('err'));
    child.on('error', (e) => finish(null, { error: e.message }));
    child.on('close', (code, signal) => finish(signal ? null : code));
  });
}

// The same PowerShell call as run.mjs's synchronous ps().
export const runPowerShell = (command, options = {}) =>
  runCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], options);

// One check at a time. start() schedules the first check intervalMs later;
// each later check starts intervalMs after the previous one STARTED, or at
// once when that one took longer. halt(): no further check starts (a running
// one finishes and its result still counts). stop(): halt, then wait for a
// running check. Call halt(), never stop(), from inside a check (stop()
// would wait for itself). An error thrown by check() goes to onError; the
// loop then continues unless halted. Timers and the clock can be replaced
// for tests.
export function createGuardLoop({ intervalMs = 5000, check, onError = () => {}, timers = { setTimeout, clearTimeout }, now = Date.now }) {
  if (typeof check !== 'function') throw new Error('createGuardLoop: check must be a function');
  if (!Number.isInteger(intervalMs) || intervalMs < 1) throw new Error('createGuardLoop: intervalMs must be a positive integer');
  let halted = true;
  let timer = null;
  let running = null;
  let checks = 0;
  const schedule = (ms) => {
    if (timer !== null) timers.clearTimeout(timer);
    timer = timers.setTimeout(tick, ms);
  };
  function tick() {
    timer = null;
    if (halted || running) return;
    const startedAt = now();
    checks += 1;
    running = (async () => {
      try { await check(); } catch (e) { try { onError(e); } catch { /* the caller reports its own errors */ } }
    })().finally(() => {
      running = null;
      if (!halted) schedule(Math.max(0, intervalMs - (now() - startedAt)));
    });
  }
  const halt = () => {
    halted = true;
    if (timer !== null) { timers.clearTimeout(timer); timer = null; }
  };
  return {
    // A check still running from before a halt() schedules the next one itself.
    start() { if (!halted) return; halted = false; if (!running) schedule(intervalMs); },
    halt,
    async stop() { halt(); const r = running; if (r) await r; },
    get active() { return !halted; },
    get checking() { return running !== null; },
    get checks() { return checks; },
  };
}
