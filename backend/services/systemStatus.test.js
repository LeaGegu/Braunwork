import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createSystemStatus, createVideoToolCheck } from './systemStatus.js';

test('invitation status: nothing until an attempt, then the last outcome and its time', () => {
  let time = Date.parse('2026-12-16T10:00:00Z');
  const status = createSystemStatus({ now: () => new Date(time) });
  assert.equal(status.startedAt, '2026-12-16T10:00:00.000Z');
  assert.equal(status.lastInvitation(), null);
  time += 60_000;
  status.recordInvitation('sent');
  assert.deepEqual(status.lastInvitation(), { outcome: 'sent', at: '2026-12-16T10:01:00.000Z' });
  time += 60_000;
  status.recordInvitation('failed');
  assert.deepEqual(status.lastInvitation(), { outcome: 'failed', at: '2026-12-16T10:02:00.000Z' });
  assert.throws(() => status.recordInvitation('working'), /Unknown/);
});

function fakeSpawn(exitCodes, started) {
  return (program, args) => {
    started.push([program, ...args]);
    if (exitCodes[program] === 'missing') {
      const child = new EventEmitter();
      setImmediate(() => child.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' })));
      return child;
    }
    const child = new EventEmitter();
    child.kill = () => {};
    setImmediate(() => child.emit('close', exitCodes[program]));
    return child;
  };
}

test('video tools: available only when both programs start; checked again after 5 minutes', async () => {
  const started = [];
  let clock = 0;
  const check = createVideoToolCheck({ ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe', spawnProcess: fakeSpawn({ ffmpeg: 0, ffprobe: 0 }, started), now: () => clock });
  assert.equal((await check()).available, true);
  assert.equal((await check()).available, true);
  assert.equal(started.length, 2);
  assert.deepEqual(started[0], ['ffmpeg', '-version']);
  clock += 5 * 60 * 1000 + 1;
  await check();
  assert.equal(started.length, 4);
});

test('video tools: a missing or failing program means not available', async () => {
  for (const codes of [{ ffmpeg: 'missing', ffprobe: 0 }, { ffmpeg: 0, ffprobe: 1 }]) {
    const check = createVideoToolCheck({ ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe', spawnProcess: fakeSpawn(codes, []) });
    assert.equal((await check()).available, false);
  }
});
