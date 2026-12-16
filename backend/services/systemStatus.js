// Settings → System: what the backend itself knows, kept in memory only.
// Nothing here is stored in the database; a restart of the backend starts
// it afresh (the System tab says so). Read only: no setting can be changed
// through it.
import { spawn } from 'node:child_process';

const INVITATION_OUTCOMES = new Set(['sent', 'failed', 'already_exists']);
const VIDEO_CHECK_TIMEOUT_MS = 5_000;
const VIDEO_CHECK_CACHE_MS = 5 * 60 * 1000;

// The last staff invitation attempt since the backend started. "sent"
// means Supabase Auth accepted the invitation; whether the email arrived
// is not known to the backend.
export function createSystemStatus({ now = () => new Date() } = {}) {
  const startedAt = now().toISOString();
  let lastInvitation = null;
  return {
    startedAt,
    recordInvitation(outcome) {
      if (!INVITATION_OUTCOMES.has(outcome)) {
        throw new Error('Unknown invitation outcome.');
      }
      lastInvitation = { outcome, at: now().toISOString() };
    },
    lastInvitation() {
      return lastInvitation ? { ...lastInvitation } : null;
    },
  };
}

// Runs "<program> -version" without a shell and answers whether it ran.
function runsVersion(program, spawnProcess) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnProcess(program, ['-version'], { windowsHide: true, stdio: 'ignore' });
    } catch {
      resolve(false);
      return;
    }
    let done = false;
    const finish = (value) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(value);
      }
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // already gone
      }
      finish(false);
    }, VIDEO_CHECK_TIMEOUT_MS);
    child.on('error', () => finish(false));
    child.on('close', (code) => finish(code === 0));
  });
}

// Whether ffmpeg and ffprobe (needed for Home video uploads) can be
// started on this computer. Checked at most every 5 minutes.
export function createVideoToolCheck({
  ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg',
  ffprobePath = process.env.FFPROBE_PATH || 'ffprobe',
  spawnProcess = spawn,
  now = () => Date.now(),
} = {}) {
  let cached = null;
  let pending = null;
  return async function check() {
    if (cached && now() - cached.time < VIDEO_CHECK_CACHE_MS) {
      return cached.result;
    }
    if (!pending) {
      pending = Promise.all([runsVersion(ffmpegPath, spawnProcess), runsVersion(ffprobePath, spawnProcess)])
        .then(([ffmpeg, ffprobe]) => {
          const result = { available: ffmpeg && ffprobe, checked_at: new Date(now()).toISOString() };
          cached = { time: now(), result };
          return result;
        })
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  };
}
