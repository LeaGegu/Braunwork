import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createProjectFilmStore,
  PROJECT_FILM_BUCKET,
  PROJECT_FILM_MAX_SECONDS,
  PROJECT_FILM_MAX_STORED_BYTES,
  PROJECT_FILM_MAX_UPLOAD_BYTES,
  projectFilmLimits,
} from './projectFilms.js';
import { processWebsiteVideo, WEBSITE_VIDEO_BUCKET, WebsiteVideoError } from './websiteVideos.js';

// Project films: the Home video's cleaning and storage with limits of their
// own (services/websiteVideos.js is tested in websiteVideos.test.js).

const idA = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b';
const mp4 = (fill = 1, size = 600) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(size, fill)]);
const jpeg = (fill = 2) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(80, fill)]);
const codeOf = async (promise) => {
  try { await promise; } catch (error) { assert.ok(error instanceof WebsiteVideoError, String(error)); return error.code; }
  return 'no error';
};

function fakeTools(script) {
  const calls = [];
  const spawnProcess = (program, args, options) => {
    calls.push({ program, args, options });
    const step = script[calls.length - 1] ?? { code: 1 };
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.kill = () => {};
    setImmediate(() => {
      if (step.write) fs.writeFileSync(args.at(-1), step.write);
      if (step.stdout) child.stdout.emit('data', Buffer.from(step.stdout));
      child.emit('close', step.code ?? 0);
    });
    return child;
  };
  return { calls, spawnProcess };
}
const facts = (width, height, duration) => JSON.stringify({ streams: [{ width, height }], format: { duration: String(duration) } });

test('the limits of a project film: two minutes, 100 MB in, 40 MB stored, upright kept within 1600 pixels', () => {
  assert.equal(PROJECT_FILM_BUCKET, 'project-videos');
  assert.notEqual(PROJECT_FILM_BUCKET, WEBSITE_VIDEO_BUCKET);
  assert.equal(PROJECT_FILM_MAX_SECONDS, 120);
  assert.equal(PROJECT_FILM_MAX_UPLOAD_BYTES, 100 * 1024 * 1024);
  assert.equal(PROJECT_FILM_MAX_STORED_BYTES, 40 * 1024 * 1024);
  assert.deepEqual(Object.keys(projectFilmLimits), ['maxSeconds', 'maxUploadBytes', 'maxStoredBytes', 'maxHeight', 'encodeTimeoutMs']);
});

test('processing with the film limits: a minute is fine, more than two minutes is refused; the cut and the size follow the limits', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-video-test-'));
  try {
    const tools = fakeTools([
      { stdout: facts(1080, 608, 64.04) },
      { write: mp4(7) },
      { write: jpeg(9) },
      { stdout: facts(1080, 608, 64.04) },
    ]);
    const result = await processWebsiteVideo(mp4(), { ...tools, ...projectFilmLimits, tempRoot: root });
    assert.equal(result.seconds, 64);
    const encode = tools.calls[1].args;
    assert.equal(encode[encode.indexOf('-t') + 1], '120');
    const filter = encode[encode.indexOf('-vf') + 1];
    assert.match(filter, /^scale=w='min\(1600,iw\)':h='min\(1600,ih\)':force_original_aspect_ratio=decrease:force_divisible_by=2/);
    for (const flag of ['-an', '-sn', '-dn', '-nostdin']) assert.ok(encode.includes(flag), flag);
    const tried = (script, bytes = mp4()) => codeOf(processWebsiteVideo(bytes, { ...fakeTools(script), ...projectFilmLimits, tempRoot: root }));
    assert.equal(await tried([{ stdout: facts(1080, 608, 121) }]), 'VIDEO_TOO_LONG');
    // Twelve megabytes would be too much for the Home video, not for a film.
    assert.equal(await tried([{ stdout: facts(1080, 608, 60) }, { write: mp4(1, 13 * 1024 * 1024) }, { write: jpeg() }, { stdout: facts(1080, 608, 60) }]), 'no error');
    assert.equal(await tried([{ stdout: facts(1080, 608, 60) }, { write: mp4(1, 40 * 1024 * 1024 + 1) }, { write: jpeg() }, { stdout: facts(1080, 608, 60) }]), 'VIDEO_TOO_LARGE');
    // The Home video keeps its own limits and its own filter.
    const home = fakeTools([{ stdout: facts(1920, 1080, 12) }, { write: mp4() }, { write: jpeg() }, { stdout: facts(1600, 900, 12) }]);
    await processWebsiteVideo(mp4(), { ...home, tempRoot: root });
    const homeEncode = home.calls[1].args;
    assert.equal(homeEncode[homeEncode.indexOf('-t') + 1], '45');
    assert.equal(homeEncode[homeEncode.indexOf('-vf') + 1], "scale='min(1600,iw)':-2:flags=lanczos,format=yuv420p");
    assert.equal(await codeOf(processWebsiteVideo(mp4(), { ...fakeTools([{ stdout: facts(1080, 608, 64) }]), tempRoot: root })), 'VIDEO_TOO_LONG');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

function fakeStorage({ failRemove = false } = {}) {
  const calls = [];
  const files = new Map();
  let current = null;
  return {
    calls,
    files,
    async getBucket(name) { calls.push(['getBucket', name]); return current ? { data: current, error: null } : { data: null, error: { status: 404, message: 'not found' } }; },
    async createBucket(name, options) { calls.push(['createBucket', name, options]); current = { name, ...options }; return { data: { name }, error: null }; },
    from(name) {
      return {
        async upload(file, data, options) { calls.push(['upload', name, file, options.contentType]); files.set(file, Buffer.from(data)); return { data: { path: file }, error: null }; },
        async download(file) { calls.push(['download', name, file]); return files.has(file) ? { data: new Blob([files.get(file)]), error: null } : { data: null, error: { status: 404 } }; },
        async remove(list) {
          calls.push(['remove', name, list]);
          if (failRemove) return { data: null, error: { status: 500, message: 'secret' } };
          for (const file of list) files.delete(file);
          return { data: [], error: null };
        },
      };
    },
  };
}

test('the film store: its own private bucket with the film size limit; the cleaning gets the film limits; a never-listed film can be taken away', async () => {
  const storage = fakeStorage();
  const seen = [];
  const store = createProjectFilmStore({
    storageClient: storage,
    newId: () => idA,
    process: async (bytes, limits) => { seen.push(limits); return { data: mp4(5), poster: jpeg(6), width: 1080, height: 608, seconds: 63.6 }; },
  });
  assert.deepEqual(await store.save(mp4()), { id: idA, width: 1080, height: 608, seconds: 63.6, bytes: mp4(5).length });
  assert.deepEqual(seen, [projectFilmLimits]);
  assert.deepEqual(storage.calls.find((c) => c[0] === 'createBucket'), ['createBucket', 'project-videos', {
    public: false, fileSizeLimit: 40 * 1024 * 1024, allowedMimeTypes: ['video/mp4', 'image/jpeg'],
  }]);
  assert.deepEqual([...storage.files.keys()].sort(), [`${idA}.jpg`, `${idA}.mp4`]);
  await store.remove(idA);
  assert.deepEqual(storage.calls.at(-1), ['remove', 'project-videos', [`${idA}.mp4`, `${idA}.jpg`]]);
  assert.deepEqual([...storage.files.keys()], []);
  // Gone from memory as well: a read asks Storage, which has nothing.
  assert.equal(await store.read(idA), null);
  // A malformed ID never reaches Storage.
  const before = storage.calls.length;
  await store.remove('../secret');
  assert.equal(storage.calls.length, before);
  // Storage trouble is VIDEO_STORAGE without details.
  const failing = createProjectFilmStore({ storageClient: fakeStorage({ failRemove: true }) });
  assert.equal(await codeOf(failing.remove(idA)), 'VIDEO_STORAGE');
});

const hasFfmpeg = ['ffmpeg', 'ffprobe'].every((tool) => spawnSync(tool, ['-version'], { windowsHide: true }).status === 0);
test('processing with the real ffmpeg: an upright film is kept within 1600 pixels of height, with its shape', { skip: hasFfmpeg ? false : 'ffmpeg is not installed here' }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-video-test-'));
  try {
    const source = path.join(root, 'upright.mp4');
    const made = spawnSync('ffmpeg', [
      '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=720x1800:rate=25:duration=2.4',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', source,
    ], { windowsHide: true });
    assert.equal(made.status, 0);
    const result = await processWebsiteVideo(fs.readFileSync(source), { ...projectFilmLimits, tempRoot: root });
    assert.deepEqual({ width: result.width, height: result.height }, { width: 640, height: 1600 });
    assert.ok(result.seconds >= 2 && result.seconds <= 3, String(result.seconds));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
