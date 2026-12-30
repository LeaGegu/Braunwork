import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import test from 'node:test';
import {
  WEBSITE_RECAP_VIDEO, WEBSITE_REVIEW_VIDEO, WEBSITE_VIDEO_BUCKET, WEBSITE_VIDEO_MAX_SECONDS, WEBSITE_VIDEO_MAX_UPLOAD_BYTES, WebsiteVideoError,
  createWebsiteVideoStore, isWebsiteVideoId, looksLikeMp4, processWebsiteVideo, sendMediaBytes, videoIdsOf,
} from './websiteVideos.js';

const idA = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b';
const idB = '5e0f3c1a-7b2d-4e6f-8a9b-0c1d2e3f4a5b';
const mp4 = (fill = 1, size = 600) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(size, fill)]);
const jpeg = (fill = 2) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(80, fill)]);
const sample = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'tools', 'browser-checks', 'fixtures', 'sample-video.mp4');
const codeOf = async (promise) => {
  try { await promise; } catch (error) { assert.ok(error instanceof WebsiteVideoError, String(error)); return error.code; }
  return 'no error';
};

// A stand-in for the two programs: answers each call from a script.
// Each entry: { code, stdout, write: { file name in the temp folder: bytes } }.
function fakeTools(script) {
  const calls = [];
  const spawnProcess = (program, args, options) => {
    calls.push({ program, args, options });
    const step = script[calls.length - 1] ?? { code: 1 };
    if (step.throws) throw new Error('spawn failed');
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.kill = () => {};
    setImmediate(() => {
      if (step.error) { child.emit('error', Object.assign(new Error('x'), { code: step.error })); return; }
      const out = args.at(-1);
      if (step.write) fs.writeFileSync(out, step.write);
      if (step.stdout) child.stdout.emit('data', Buffer.from(step.stdout));
      child.emit('close', step.code ?? 0);
    });
    return child;
  };
  return { calls, spawnProcess };
}
const facts = (width, height, duration) => JSON.stringify({ streams: [{ width, height }], format: { duration: String(duration) } });
const tempFolders = (root) => fs.readdirSync(root).filter((name) => name.startsWith('bw-video-'));

test('a video is judged by its bytes: MP4 and MOV files start with an ftyp box', () => {
  assert.equal(looksLikeMp4(mp4()), true);
  assert.equal(looksLikeMp4(Buffer.from('<html>ftyp</html>')), false);
  assert.equal(looksLikeMp4(Buffer.from('....ftyp')), false); // too short
  assert.equal(looksLikeMp4('....ftypisom....'), false);
  assert.equal(looksLikeMp4(jpeg()), false);
  assert.equal(isWebsiteVideoId(idA), true);
  for (const bad of ['', 'clip.mp4', idA.toUpperCase(), `${idA}0`, '../x', null, 5]) assert.equal(isWebsiteVideoId(bad), false, String(bad));
});

test('processing: a file that is not a video never reaches the tools; no temporary folder is left', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-video-test-'));
  try {
    const tools = fakeTools([]);
    assert.equal(await codeOf(processWebsiteVideo(Buffer.from('plain text, not a video at all'), { ...tools, tempRoot: root })), 'VIDEO_INVALID');
    assert.equal(await codeOf(processWebsiteVideo('a string', { ...tools, tempRoot: root })), 'VIDEO_INVALID');
    assert.deepEqual(tools.calls, []);
    assert.deepEqual(tempFolders(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('processing: the tools run without a shell, read a local MP4/MOV file only, and drop sound, subtitles, data and details', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-video-test-'));
  try {
    const tools = fakeTools([
      { stdout: facts(1920, 1080, 12.04) },
      { write: mp4(7) },
      { write: jpeg(9) },
      { stdout: facts(1600, 900, 12.04) },
    ]);
    const result = await processWebsiteVideo(mp4(), { ...tools, ffmpegPath: 'FFMPEG', ffprobePath: 'FFPROBE', tempRoot: root });
    assert.deepEqual({ width: result.width, height: result.height, seconds: result.seconds }, { width: 1600, height: 900, seconds: 12 });
    assert.ok(result.data.equals(mp4(7)) && result.poster.equals(jpeg(9)));
    assert.deepEqual(tools.calls.map((c) => c.program), ['FFPROBE', 'FFMPEG', 'FFMPEG', 'FFPROBE']);
    for (const call of tools.calls) {
      assert.equal(call.options.shell, undefined);
      assert.deepEqual(call.options.stdio, ['ignore', 'pipe', 'ignore']);
      const at = call.args.indexOf('-i');
      assert.deepEqual(call.args.slice(at - 4, at), ['-protocol_whitelist', 'file', '-f', 'mov']);
      assert.ok(path.dirname(call.args[at + 1]).startsWith(root));
    }
    const encode = tools.calls[1].args;
    for (const flag of ['-an', '-sn', '-dn', '-nostdin']) assert.ok(encode.includes(flag), flag);
    assert.deepEqual(encode.slice(encode.indexOf('-map_metadata'), encode.indexOf('-map_metadata') + 4), ['-map_metadata', '-1', '-map_chapters', '-1']);
    assert.deepEqual(encode.slice(encode.indexOf('-map'), encode.indexOf('-map') + 2), ['-map', '0:v:0']);
    assert.equal(encode[encode.indexOf('-t') + 1], String(WEBSITE_VIDEO_MAX_SECONDS));
    assert.ok(encode.includes('+faststart') && encode.includes('libx264'));
    assert.deepEqual(tempFolders(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('processing: too long, too short, too small, unreadable and oversized videos are refused with their own codes', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-video-test-'));
  const tried = (script, bytes = mp4()) => codeOf(processWebsiteVideo(bytes, { ...fakeTools(script), tempRoot: root }));
  try {
    assert.equal(await tried([{ stdout: facts(1920, 1080, 46) }]), 'VIDEO_TOO_LONG');
    assert.equal(await tried([{ stdout: facts(1920, 1080, 1.5) }]), 'VIDEO_TOO_SHORT');
    assert.equal(await tried([{ stdout: facts(480, 270, 10) }]), 'VIDEO_TOO_SMALL');
    assert.equal(await tried([{ code: 1 }]), 'VIDEO_INVALID');
    assert.equal(await tried([{ stdout: 'not json' }]), 'VIDEO_INVALID');
    assert.equal(await tried([{ stdout: JSON.stringify({ streams: [], format: { duration: '5' } }) }]), 'VIDEO_INVALID');
    assert.equal(await tried([{ stdout: facts(1920, 1080, 10) }, { code: 1 }]), 'VIDEO_INVALID');
    // What comes out must be a video and a picture again.
    assert.equal(await tried([{ stdout: facts(1920, 1080, 10) }, { write: Buffer.from('not a video, whatever the tool said') }, { write: jpeg() }, { stdout: facts(1600, 900, 10) }]), 'VIDEO_INVALID');
    assert.equal(await tried([{ stdout: facts(1920, 1080, 10) }, { write: mp4() }, { write: Buffer.from('not a picture') }, { stdout: facts(1600, 900, 10) }]), 'VIDEO_INVALID');
    assert.equal(await tried([{ stdout: facts(1920, 1080, 10) }, { write: mp4(1, 12 * 1024 * 1024 + 1) }, { write: jpeg() }, { stdout: facts(1600, 900, 10) }]), 'VIDEO_TOO_LARGE');
    assert.equal(await tried([], Buffer.concat([mp4(), Buffer.alloc(WEBSITE_VIDEO_MAX_UPLOAD_BYTES)])), 'VIDEO_TOO_LARGE');
    // The programs are not installed.
    assert.equal(await tried([{ error: 'ENOENT' }]), 'VIDEO_TOOL_MISSING');
    assert.equal(await tried([{ throws: true }]), 'VIDEO_TOOL_MISSING');
    assert.equal(await tried([{ error: 'EACCES' }]), 'VIDEO_INVALID');
    assert.deepEqual(tempFolders(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

const hasFfmpeg = ['ffmpeg', 'ffprobe'].every((tool) => spawnSync(tool, ['-version'], { windowsHide: true }).status === 0);
test('processing with the real ffmpeg: a clip comes out as a clean, silent MP4 with a still picture', { skip: hasFfmpeg ? false : 'ffmpeg is not installed here' }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-video-test-'));
  try {
    const result = await processWebsiteVideo(fs.readFileSync(sample), { tempRoot: root });
    assert.equal(looksLikeMp4(result.data), true);
    assert.deepEqual([result.poster[0], result.poster[1]], [0xff, 0xd8]);
    assert.deepEqual({ width: result.width, height: result.height }, { width: 640, height: 360 });
    assert.ok(result.seconds >= 2 && result.seconds <= 4, String(result.seconds));
    const out = path.join(root, 'check.mp4');
    fs.writeFileSync(out, result.data);
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,pix_fmt:format_tags', '-of', 'json', out], { windowsHide: true, encoding: 'utf8' });
    const info = JSON.parse(probe.stdout);
    assert.deepEqual(info.streams.map((s) => [s.codec_type, s.codec_name, s.pix_fmt]), [['video', 'h264', 'yuv420p']]);
    for (const tag of Object.keys(info.format?.tags ?? {})) assert.match(tag, /^(major_brand|minor_version|compatible_brands|encoder)$/);
    fs.rmSync(out);
    assert.deepEqual(tempFolders(root), []);
    // A text file renamed to .mp4 and a file that only starts like one.
    assert.equal(await codeOf(processWebsiteVideo(Buffer.from('this is not a video'), { tempRoot: root })), 'VIDEO_INVALID');
    assert.equal(await codeOf(processWebsiteVideo(mp4(), { tempRoot: root })), 'VIDEO_INVALID');
    assert.deepEqual(tempFolders(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('processing a video review: the sound stays (encoded again), nothing else does, and the still picture is taken two seconds in', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-video-test-'));
  try {
    assert.deepEqual(WEBSITE_REVIEW_VIDEO, { keepSound: true, maxSeconds: 90, maxHeight: 1280, posterAt: 2 });
    const script = (seconds) => [{ stdout: facts(720, 1280, seconds) }, { write: mp4(7) }, { write: jpeg(9) }, { stdout: facts(720, 1280, seconds) }];
    const tools = fakeTools(script(61.4));
    await processWebsiteVideo(mp4(), { ...tools, tempRoot: root, ...WEBSITE_REVIEW_VIDEO });
    const encode = tools.calls[1].args;
    assert.equal(encode.includes('-an'), false);
    for (const flag of ['-sn', '-dn', '-nostdin']) assert.ok(encode.includes(flag), flag);
    const maps = encode.flatMap((arg, at) => (arg === '-map' ? [encode[at + 1]] : []));
    assert.deepEqual(maps, ['0:v:0', '0:a:0?']);
    assert.deepEqual(encode.slice(encode.indexOf('-c:a'), encode.indexOf('-c:a') + 8), ['-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000']);
    assert.deepEqual(encode.slice(encode.indexOf('-map_metadata'), encode.indexOf('-map_metadata') + 4), ['-map_metadata', '-1', '-map_chapters', '-1']);
    assert.equal(encode[encode.indexOf('-t') + 1], '90');
    assert.match(encode[encode.indexOf('-vf') + 1], /min\(1280,ih\)/);
    const still = tools.calls[2].args;
    assert.deepEqual(still.slice(still.indexOf('-ss'), still.indexOf('-ss') + 2), ['-ss', '2']);
    assert.ok(still.indexOf('-ss') < still.indexOf('-i'));
    // A very short one: never past its last second.
    const short = fakeTools(script(2.5));
    await processWebsiteVideo(mp4(), { ...short, tempRoot: root, ...WEBSITE_REVIEW_VIDEO });
    assert.equal(short.calls[2].args[short.calls[2].args.indexOf('-ss') + 1], '1.5');
    // Longer than a background loop is fine; longer than 90 seconds is not.
    assert.equal(await codeOf(processWebsiteVideo(mp4(), { ...fakeTools([{ stdout: facts(720, 1280, 91) }]), tempRoot: root, ...WEBSITE_REVIEW_VIDEO })), 'VIDEO_TOO_LONG');
    // A background video (no profile) is still silent, with its first moment as the picture.
    const plain = fakeTools(script(12));
    await processWebsiteVideo(mp4(), { ...plain, tempRoot: root });
    assert.ok(plain.calls[1].args.includes('-an') && !plain.calls[1].args.includes('-c:a') && !plain.calls[2].args.includes('-ss'));
    assert.deepEqual(tempFolders(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('processing a video review with the real ffmpeg: picture and sound come out encoded again, without details; a background video of the same file is silent', { skip: hasFfmpeg ? false : 'ffmpeg is not installed here' }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-video-test-'));
  try {
    // A made-up clip with a tone as its sound and a title in its details.
    const spoken = path.join(root, 'spoken.mp4');
    const made = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=24:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-metadata', 'title=Private title', '-metadata', 'location=+14.5995+120.9842/', '-shortest', spoken], { windowsHide: true });
    assert.equal(made.status, 0);
    const streamsOf = (data) => {
      const out = path.join(root, 'check.mp4');
      fs.writeFileSync(out, data);
      const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,channels,sample_rate:format_tags', '-of', 'json', out], { windowsHide: true, encoding: 'utf8' });
      fs.rmSync(out);
      return JSON.parse(probe.stdout);
    };
    const review = await processWebsiteVideo(fs.readFileSync(spoken), { tempRoot: root, ...WEBSITE_REVIEW_VIDEO });
    assert.deepEqual({ width: review.width, height: review.height }, { width: 720, height: 1280 });
    assert.deepEqual([review.poster[0], review.poster[1]], [0xff, 0xd8]);
    const info = streamsOf(review.data);
    assert.deepEqual(info.streams.map((s) => [s.codec_type, s.codec_name]), [['video', 'h264'], ['audio', 'aac']]);
    assert.deepEqual([info.streams[1].channels, info.streams[1].sample_rate], [2, '48000']);
    for (const tag of Object.keys(info.format?.tags ?? {})) assert.match(tag, /^(major_brand|minor_version|compatible_brands|encoder)$/);
    // The same file as a background video: no sound.
    const silent = await processWebsiteVideo(fs.readFileSync(spoken), { tempRoot: root });
    assert.deepEqual(streamsOf(silent.data).streams.map((s) => s.codec_type), ['video']);
    // A video review without any sound is accepted and stays silent.
    const quiet = await processWebsiteVideo(fs.readFileSync(sample), { tempRoot: root, ...WEBSITE_REVIEW_VIDEO });
    assert.deepEqual(streamsOf(quiet.data).streams.map((s) => s.codec_type), ['video']);
    fs.rmSync(spoken);
    assert.deepEqual(tempFolders(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// A stand-in for Supabase Storage.
function fakeStorage({ bucket = null, failUpload = false, failDownload = false, files = new Map() } = {}) {
  const calls = [];
  let current = bucket;
  const missing = { data: null, error: { status: 404, message: 'not found' } };
  return {
    calls,
    files,
    get bucket() { return current; },
    async getBucket(name) { calls.push(['getBucket', name]); return current ? { data: current, error: null } : missing; },
    async createBucket(name, options) { calls.push(['createBucket', name, options]); current = { name, ...options }; return { data: { name }, error: null }; },
    from(name) {
      return {
        async upload(file, data, options) {
          calls.push(['upload', name, file, options]);
          if (failUpload) return { data: null, error: { status: 500, message: 'secret storage detail' } };
          files.set(file, Buffer.from(data));
          return { data: { path: file }, error: null };
        },
        async download(file) {
          calls.push(['download', name, file]);
          if (failDownload) throw new Error('network detail');
          return files.has(file) ? { data: new Blob([files.get(file)]), error: null } : missing;
        },
      };
    },
  };
}
const cleaned = { data: mp4(5), poster: jpeg(6), width: 1600, height: 900, seconds: 13.9 };

test('store: an upload is cleaned, then stored with its still picture in a private bucket that only takes MP4 and JPEG', async () => {
  const storage = fakeStorage();
  const seen = [];
  const store = createWebsiteVideoStore({ storageClient: storage, newId: () => idA, process: async (bytes) => { seen.push(bytes.length); return cleaned; } });
  assert.deepEqual(await store.save(mp4()), { id: idA, width: 1600, height: 900, seconds: 13.9, bytes: cleaned.data.length });
  assert.deepEqual(seen, [mp4().length]);
  assert.deepEqual(storage.calls.filter((c) => c[0] === 'createBucket'), [['createBucket', WEBSITE_VIDEO_BUCKET, { public: false, fileSizeLimit: 12 * 1024 * 1024, allowedMimeTypes: ['video/mp4', 'image/jpeg'] }]]);
  // The picture first, then the video; never overwriting.
  assert.deepEqual(storage.calls.filter((c) => c[0] === 'upload'), [
    ['upload', WEBSITE_VIDEO_BUCKET, `${idA}.jpg`, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' }],
    ['upload', WEBSITE_VIDEO_BUCKET, `${idA}.mp4`, { contentType: 'video/mp4', upsert: false, cacheControl: '3600' }],
  ]);
  assert.ok(storage.files.get(`${idA}.mp4`).equals(cleaned.data) && storage.files.get(`${idA}.jpg`).equals(cleaned.poster));
  // What was just stored is served from memory (a browser asks in parts).
  assert.ok((await store.read(idA)).equals(cleaned.data) && (await store.readPoster(idA)).equals(cleaned.poster));
  assert.deepEqual(storage.calls.filter((c) => c[0] === 'download'), []);
});

test('store: reads come from Storage once, then from memory; unknown and malformed IDs give nothing', async () => {
  const storage = fakeStorage({ bucket: { name: WEBSITE_VIDEO_BUCKET, public: false }, files: new Map([[`${idA}.mp4`, mp4(3)], [`${idA}.jpg`, jpeg(4)]]) });
  const store = createWebsiteVideoStore({ storageClient: storage });
  assert.ok((await store.read(idA)).equals(mp4(3)));
  assert.ok((await store.read(idA)).equals(mp4(3)));
  assert.ok((await store.readPoster(idA)).equals(jpeg(4)));
  assert.deepEqual(storage.calls.filter((c) => c[0] === 'download').map((c) => c[2]), [`${idA}.mp4`, `${idA}.jpg`]);
  assert.equal(await store.read(idB), null);
  assert.equal(await store.readPoster(idB), null);
  const before = storage.calls.length;
  for (const bad of ['', 'clip', '../secret', `${idA}.mp4`, idA.toUpperCase(), null]) {
    assert.equal(await store.read(bad), null);
    assert.equal(await store.readPoster(bad), null);
  }
  assert.equal(storage.calls.length, before);
  // A small memory keeps only what fits.
  const tiny = createWebsiteVideoStore({ storageClient: storage, cacheBytes: 100 });
  await tiny.read(idA);
  await tiny.read(idA);
  assert.equal(storage.calls.filter((c) => c[0] === 'download' && c[2] === `${idA}.mp4`).length, 3);
});

test('store: a public bucket is refused; Storage trouble and unexpected files are VIDEO_STORAGE without details', async () => {
  const open = createWebsiteVideoStore({ storageClient: fakeStorage({ bucket: { name: WEBSITE_VIDEO_BUCKET, public: true } }), process: async () => cleaned });
  assert.equal(await codeOf(open.save(mp4())), 'VIDEO_BUCKET_PUBLIC');
  const failing = fakeStorage({ failUpload: true });
  const store = createWebsiteVideoStore({ storageClient: failing, process: async () => cleaned });
  try { await store.save(mp4()); assert.fail('expected an error'); } catch (error) {
    assert.equal(error.code, 'VIDEO_STORAGE');
    assert.equal(/secret|detail/.test(error.message), false);
  }
  assert.equal(await codeOf(createWebsiteVideoStore({ storageClient: fakeStorage({ bucket: { public: false }, failDownload: true }) }).read(idA)), 'VIDEO_STORAGE');
  // Something else under a video's name is never sent on.
  const wrong = fakeStorage({ bucket: { public: false }, files: new Map([[`${idA}.mp4`, Buffer.from('<html>not a video</html>')], [`${idA}.jpg`, mp4()]]) });
  const reader = createWebsiteVideoStore({ storageClient: wrong });
  assert.equal(await codeOf(reader.read(idA)), 'VIDEO_STORAGE');
  assert.equal(await codeOf(reader.readPoster(idA)), 'VIDEO_STORAGE');
  assert.throws(() => createWebsiteVideoStore({}), /storage client is required/);
});

test('processing a recap video: no sound, up to two minutes, upright within 1280 pixels, the still picture four seconds in', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-video-test-'));
  try {
    assert.deepEqual(WEBSITE_RECAP_VIDEO, { maxSeconds: 120, maxHeight: 1280, posterAt: 4 });
    const script = (seconds) => [{ stdout: facts(720, 900, seconds) }, { write: mp4(7) }, { write: jpeg(9) }, { stdout: facts(720, 900, seconds) }];
    const tools = fakeTools(script(66.8));
    await processWebsiteVideo(mp4(), { ...tools, tempRoot: root, ...WEBSITE_RECAP_VIDEO });
    const encode = tools.calls[1].args;
    assert.ok(encode.includes('-an') && !encode.includes('-c:a'));
    assert.deepEqual(encode.flatMap((arg, at) => (arg === '-map' ? [encode[at + 1]] : [])), ['0:v:0']);
    assert.equal(encode[encode.indexOf('-t') + 1], '120');
    assert.match(encode[encode.indexOf('-vf') + 1], /min\(1280,ih\)/);
    const still = tools.calls[2].args;
    assert.deepEqual(still.slice(still.indexOf('-ss'), still.indexOf('-ss') + 2), ['-ss', '4']);
    // Longer than a video review is fine; longer than two minutes is not.
    assert.equal(await codeOf(processWebsiteVideo(mp4(), { ...fakeTools([{ stdout: facts(720, 900, 121) }]), tempRoot: root, ...WEBSITE_RECAP_VIDEO })), 'VIDEO_TOO_LONG');
    assert.deepEqual(tempFolders(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('store: a profile (a video review) is laid over the store\u2019s limits, but never over its size limit', async () => {
  const seen = [];
  const process = async (bytes, options) => { seen.push(options); return cleaned; };
  const store = createWebsiteVideoStore({ storageClient: fakeStorage(), newId: () => idA, process });
  await store.save(mp4());
  await store.save(mp4(), WEBSITE_REVIEW_VIDEO);
  assert.deepEqual(seen, [{}, { ...WEBSITE_REVIEW_VIDEO }]);
  const limited = [];
  const films = createWebsiteVideoStore({
    storageClient: fakeStorage(), newId: () => idB, limits: { maxSeconds: 120, maxStoredBytes: 40 },
    process: async (bytes, options) => { limited.push(options); return cleaned; },
  });
  await films.save(mp4());
  await films.save(mp4(), { keepSound: true, maxSeconds: 90, maxStoredBytes: 999 });
  assert.deepEqual(limited, [{ maxSeconds: 120, maxStoredBytes: 40 }, { keepSound: true, maxSeconds: 90, maxStoredBytes: 40 }]);
});

test('store: one video at a time; what the cleaning refuses is passed on and nothing is stored', async () => {
  const storage = fakeStorage();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const store = createWebsiteVideoStore({ storageClient: storage, newId: () => idA, process: async () => { await gate; return cleaned; } });
  const first = store.save(mp4());
  assert.equal(await codeOf(store.save(mp4())), 'VIDEO_BUSY');
  release();
  assert.equal((await first).id, idA);
  // Free again afterwards, also after a refusal.
  const refusing = createWebsiteVideoStore({ storageClient: storage, process: async () => { throw new WebsiteVideoError('VIDEO_TOO_LONG', 'x'); } });
  const uploads = storage.calls.filter((c) => c[0] === 'upload').length;
  assert.equal(await codeOf(refusing.save(mp4())), 'VIDEO_TOO_LONG');
  assert.equal(await codeOf(refusing.save(mp4())), 'VIDEO_TOO_LONG');
  assert.equal(storage.calls.filter((c) => c[0] === 'upload').length, uploads);
  const badId = createWebsiteVideoStore({ storageClient: storage, newId: () => 'not-an-id', process: async () => cleaned });
  assert.equal(await codeOf(badId.save(mp4())), 'VIDEO_STORAGE');
});

test('the videos a Photos document names: uploaded IDs only', () => {
  const photos = {
    home_slides: [{ image: idB, alt: '', focus: 'center' }],
    home_video: [{ video: idA, alt: 'A', caption: '' }],
  };
  assert.deepEqual([...videoIdsOf(photos)], [idA]);
  assert.deepEqual([...videoIdsOf({ home_video: [{ video: '', alt: '', caption: '' }] })], []);
  assert.deepEqual([...videoIdsOf({ home_video: [{ video: 'clip.mp4' }, null, 'x'], other: 'text' })], []);
  for (const nothing of [null, undefined, 'x', 5, []]) assert.deepEqual([...videoIdsOf(nothing)], []);
});

test('sending: whole files, the part a player asks for, and a refusal for parts that do not exist', async () => {
  const data = Buffer.from(Array.from({ length: 100 }, (_, i) => i));
  const app = express();
  app.get('/v', (req, res) => sendMediaBytes(req, res, data, { contentType: 'video/mp4', cacheControl: 'private, max-age=3600' }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/v`;
  const ask = async (range) => {
    const response = await fetch(url, range === undefined ? {} : { headers: { Range: range } });
    return { status: response.status, range: response.headers.get('content-range'), length: response.headers.get('content-length'), body: Buffer.from(await response.arrayBuffer()), headers: response.headers };
  };
  try {
    const whole = await ask();
    assert.equal(whole.status, 200);
    assert.ok(whole.body.equals(data));
    assert.equal(whole.headers.get('content-type'), 'video/mp4');
    assert.equal(whole.headers.get('cache-control'), 'private, max-age=3600');
    assert.equal(whole.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(whole.headers.get('accept-ranges'), 'bytes');
    for (const [range, start, end] of [['bytes=0-9', 0, 9], ['bytes=10-', 10, 99], ['bytes=-5', 95, 99], ['bytes=90-500', 90, 99], ['bytes=0-0', 0, 0], ['bytes=-500', 0, 99], ['bytes=99-99', 99, 99]]) {
      const part = await ask(range);
      assert.equal(part.status, 206, range);
      assert.equal(part.range, `bytes ${start}-${end}/100`, range);
      assert.equal(part.length, String(end - start + 1), range);
      assert.ok(part.body.equals(data.subarray(start, end + 1)), range);
    }
    for (const range of ['bytes=100-', 'bytes=500-600', 'bytes=9-3', 'bytes=-0', 'bytes=-', 'bytes=a-b', 'items=0-5', 'bytes=0-1,5-6']) {
      const refused = await ask(range);
      assert.equal(refused.status, 416, range);
      assert.equal(refused.range, 'bytes */100', range);
      assert.equal(refused.body.length, 0, range);
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
