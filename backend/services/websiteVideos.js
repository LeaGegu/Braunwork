import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isWebsitePhotoId } from './websitePhotos.js';

// Website videos: the short background video of the Home section (the
// Photos document of the Website CMS names it by ID, in `home_video`).
// The same cleaning and storage serve the films of projects
// (services/projectFilms.js), with limits of their own.
//
// Every upload is encoded again with ffmpeg before it is stored, so only
// the moving picture survives: no sound, no location or camera details, no
// chapters or subtitles; at most 1600 pixels wide. A still picture of the
// first moment is stored with it. The one exception is a video review
// (W7, 2026-12-28: a client speaking on camera), which keeps its sound,
// encoded again like the picture: see WEBSITE_REVIEW_VIDEO. Files live in a PRIVATE Storage bucket;
// the public website gets a video only through the backend, and only while
// the published Photos document names it (routes/websitePublic.js).
//
// ffmpeg and ffprobe are programs on the computer that runs the backend
// (FFMPEG_PATH and FFPROBE_PATH, or found on the PATH). Without them an
// upload answers VIDEO_TOOL_MISSING; everything else keeps working.

export const WEBSITE_VIDEO_BUCKET = 'website-videos';
export const WEBSITE_VIDEO_MAX_UPLOAD_BYTES = 60 * 1024 * 1024;
export const WEBSITE_VIDEO_UPLOAD_TYPES = Object.freeze(['video/mp4', 'video/quicktime']);
export const WEBSITE_VIDEO_STORED_TYPE = 'video/mp4';
export const WEBSITE_VIDEO_POSTER_TYPE = 'image/jpeg';
// A background video is a short loop.
export const WEBSITE_VIDEO_MAX_SECONDS = 45;
export const WEBSITE_VIDEO_MIN_SECONDS = 2;
export const WEBSITE_VIDEO_MAX_WIDTH = 1600;
export const WEBSITE_VIDEO_MIN_WIDTH = 640;
export const WEBSITE_VIDEO_MAX_STORED_BYTES = 12 * 1024 * 1024;
// A video review of the Reviews section: the sound stays (the review is
// what the person says), it may run longer than a background loop, an
// upright one stays within 1280 pixels of height, and its still picture is
// taken two seconds in (people rarely face the camera in the first frame).
// The route picks this profile itself; nothing of it comes from a request.
export const WEBSITE_REVIEW_VIDEO = Object.freeze({
  keepSound: true,
  maxSeconds: 90,
  maxHeight: 1280,
  posterAt: 2,
});
// A year's recap video of the "Year in review" page (W8, 2026-12-30): no
// sound (such a recap usually carries music made for social media), it may
// run up to two minutes, an upright one stays within 1280 pixels of height,
// and its still picture is taken four seconds in (a recap opens on a logo
// card). The route picks this profile itself, like the one above.
export const WEBSITE_RECAP_VIDEO = Object.freeze({
  maxSeconds: 120,
  maxHeight: 1280,
  posterAt: 4,
});
const MAX_POSTER_BYTES = 1024 * 1024;
const PROBE_TIMEOUT_MS = 20 * 1000;
const ENCODE_TIMEOUT_MS = 4 * 60 * 1000;

export class WebsiteVideoError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'WebsiteVideoError';
    this.code = code;
  }
}

export const isWebsiteVideoId = isWebsitePhotoId;

// MP4 and MOV files start with a box whose name is "ftyp" (judged by the
// bytes only, never by a file name or by what the browser says).
export function looksLikeMp4(bytes) {
  return Buffer.isBuffer(bytes) && bytes.length >= 12 && bytes.subarray(4, 8).toString('latin1') === 'ftyp';
}

function looksLikeJpeg(bytes) {
  return Buffer.isBuffer(bytes) && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

// Runs one program without a shell. Resolves to { code, stdout }; rejects
// with VIDEO_TOOL_MISSING when the program is not there, VIDEO_INVALID
// when it ran too long.
function run(program, args, { timeoutMs, spawnProcess = spawn }) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnProcess(program, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      reject(new WebsiteVideoError('VIDEO_TOOL_MISSING', 'The video tool is not available.'));
      return;
    }
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (action) => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(timer);
      action();
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(() => reject(new WebsiteVideoError('VIDEO_INVALID', 'The video took too long to process.')));
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size <= 256 * 1024) {
        chunks.push(chunk);
      }
    });
    child.on('error', (error) => finish(() => reject(error?.code === 'ENOENT'
      ? new WebsiteVideoError('VIDEO_TOOL_MISSING', 'The video tool is not available.')
      : new WebsiteVideoError('VIDEO_INVALID', 'The video could not be processed.'))));
    child.on('close', (code) => finish(() => resolve({ code, stdout: Buffer.concat(chunks).toString('utf8') })));
  });
}

// The input is always read as an MP4/MOV file from a local file: no other
// format, no playlists, no network.
const inputArgs = (file) => ['-protocol_whitelist', 'file', '-f', 'mov', '-i', file];

// Returns the cleaned video: { data, poster, width, height, seconds }.
// Throws WebsiteVideoError (VIDEO_INVALID, VIDEO_TOO_LONG, VIDEO_TOO_SHORT,
// VIDEO_TOO_SMALL, VIDEO_TOO_LARGE, VIDEO_TOOL_MISSING).
// The limits default to the Home video's; maxHeight (none by default) also
// keeps an upright video within that height. keepSound keeps the first
// sound track (encoded again as AAC; a video without sound stays silent);
// posterAt is the moment of the still picture, in seconds.
export async function processWebsiteVideo(bytes, {
  ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg',
  ffprobePath = process.env.FFPROBE_PATH || 'ffprobe',
  spawnProcess = spawn,
  tempRoot = os.tmpdir(),
  maxSeconds = WEBSITE_VIDEO_MAX_SECONDS,
  maxUploadBytes = WEBSITE_VIDEO_MAX_UPLOAD_BYTES,
  maxStoredBytes = WEBSITE_VIDEO_MAX_STORED_BYTES,
  maxHeight = null,
  keepSound = false,
  posterAt = 0,
  encodeTimeoutMs = ENCODE_TIMEOUT_MS,
} = {}) {
  if (!looksLikeMp4(bytes)) {
    throw new WebsiteVideoError('VIDEO_INVALID', 'The file is not an MP4 or MOV video.');
  }
  if (bytes.length > maxUploadBytes) {
    throw new WebsiteVideoError('VIDEO_TOO_LARGE', 'The video file is too large.');
  }
  const folder = await fs.mkdtemp(path.join(tempRoot, 'bw-video-'));
  const source = path.join(folder, 'in.mp4');
  const output = path.join(folder, 'out.mp4');
  const still = path.join(folder, 'poster.jpg');
  try {
    await fs.writeFile(source, bytes);

    const probe = await run(ffprobePath, [
      '-v', 'error', ...inputArgs(source),
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height:format=duration',
      '-of', 'json',
    ], { timeoutMs: PROBE_TIMEOUT_MS, spawnProcess });
    let facts = null;
    try {
      facts = probe.code === 0 ? JSON.parse(probe.stdout) : null;
    } catch {
      facts = null;
    }
    const stream = facts?.streams?.[0];
    const seconds = Number(facts?.format?.duration);
    if (!stream || !Number.isInteger(stream.width) || !Number.isInteger(stream.height) || !Number.isFinite(seconds)) {
      throw new WebsiteVideoError('VIDEO_INVALID', 'The file could not be read as a video.');
    }
    if (seconds > maxSeconds + 0.5) {
      throw new WebsiteVideoError('VIDEO_TOO_LONG', 'The video is too long.');
    }
    if (seconds < WEBSITE_VIDEO_MIN_SECONDS) {
      throw new WebsiteVideoError('VIDEO_TOO_SHORT', 'The video is too short.');
    }
    if (stream.width < WEBSITE_VIDEO_MIN_WIDTH) {
      throw new WebsiteVideoError('VIDEO_TOO_SMALL', 'The video is too small.');
    }

    const encoded = await run(ffmpegPath, [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
      ...inputArgs(source),
      '-map', '0:v:0',
      ...(keepSound === true ? ['-map', '0:a:0?'] : ['-an']),
      '-sn', '-dn',
      '-map_metadata', '-1', '-map_chapters', '-1',
      '-vf', maxHeight
        ? `scale=w='min(${WEBSITE_VIDEO_MAX_WIDTH},iw)':h='min(${maxHeight},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,format=yuv420p`
        : `scale='min(${WEBSITE_VIDEO_MAX_WIDTH},iw)':-2:flags=lanczos,format=yuv420p`,
      '-fpsmax', '30',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '26', '-profile:v', 'high',
      ...(keepSound === true ? ['-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000'] : []),
      '-t', String(maxSeconds),
      '-movflags', '+faststart', '-f', 'mp4', output,
    ], { timeoutMs: encodeTimeoutMs, spawnProcess });
    if (encoded.code !== 0) {
      throw new WebsiteVideoError('VIDEO_INVALID', 'The file could not be read as a video.');
    }
    // The still picture: the first moment, or posterAt seconds in (never
    // past the last second of a short video).
    const stillAt = Number.isFinite(posterAt) && posterAt > 0 ? Math.max(0, Math.min(posterAt, seconds - 1)) : 0;
    const pictured = await run(ffmpegPath, [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
      ...(stillAt > 0 ? ['-ss', String(stillAt)] : []),
      ...inputArgs(output),
      '-frames:v', '1', '-q:v', '4', '-map_metadata', '-1', '-f', 'image2', still,
    ], { timeoutMs: PROBE_TIMEOUT_MS, spawnProcess });
    if (pictured.code !== 0) {
      throw new WebsiteVideoError('VIDEO_INVALID', 'The file could not be read as a video.');
    }

    const checked = await run(ffprobePath, [
      '-v', 'error', ...inputArgs(output),
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height:format=duration',
      '-of', 'json',
    ], { timeoutMs: PROBE_TIMEOUT_MS, spawnProcess });
    let result = null;
    try {
      result = checked.code === 0 ? JSON.parse(checked.stdout) : null;
    } catch {
      result = null;
    }
    const data = await fs.readFile(output);
    const poster = await fs.readFile(still);
    if (!result?.streams?.[0] || !looksLikeMp4(data) || !looksLikeJpeg(poster) || poster.length > MAX_POSTER_BYTES) {
      throw new WebsiteVideoError('VIDEO_INVALID', 'The file could not be read as a video.');
    }
    if (data.length > maxStoredBytes) {
      throw new WebsiteVideoError('VIDEO_TOO_LARGE', 'The video is too large after processing.');
    }
    return {
      data,
      poster,
      width: result.streams[0].width,
      height: result.streams[0].height,
      seconds: Math.round(Number(result.format?.duration) * 10) / 10,
    };
  } catch (error) {
    if (error instanceof WebsiteVideoError) {
      throw error;
    }
    throw new WebsiteVideoError('VIDEO_INVALID', 'The file could not be read as a video.');
  } finally {
    await fs.rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

async function toBuffer(object) {
  if (Buffer.isBuffer(object)) {
    return object;
  }
  if (object instanceof Uint8Array) {
    return Buffer.from(object);
  }
  if (object && typeof object.arrayBuffer === 'function') {
    return Buffer.from(await object.arrayBuffer());
  }
  return null;
}

function isNotFound(error) {
  const status = Number(error?.status ?? error?.statusCode);
  const text = `${error?.message ?? ''} ${error?.error ?? ''}`;
  return status === 404 || /not found/i.test(text);
}

function isAlreadyExists(error) {
  const status = Number(error?.status ?? error?.statusCode);
  const text = `${error?.message ?? ''} ${error?.error ?? ''}`;
  return status === 409 || /already exists|duplicate/i.test(text);
}

const storageError = () => new WebsiteVideoError('VIDEO_STORAGE', 'Video storage is unavailable.');

// storageClient: the service-role Storage client (supabaseAdmin.storage).
// The few files last served are kept in memory, because a browser asks
// for a video in several pieces. limits: handed to the cleaning
// (processWebsiteVideo); limits.maxStoredBytes is also the size limit of
// the bucket.
export function createWebsiteVideoStore({
  storageClient,
  bucket = WEBSITE_VIDEO_BUCKET,
  cacheBytes = 48 * 1024 * 1024,
  newId = () => crypto.randomUUID(),
  process: processVideo = processWebsiteVideo,
  limits = {},
} = {}) {
  if (!storageClient) {
    throw new Error('A storage client is required.');
  }
  let bucketReady = null;
  let busy = false;
  const cache = new Map(); // file name -> Buffer, least recently used first
  let cached = 0;

  // The bucket must exist and must be private. It is created (private,
  // MP4 and JPEG only) the first time it is needed; a public one is refused.
  async function ensureBucket() {
    const found = await storageClient.getBucket(bucket);
    if (found.data) {
      if (found.data.public !== false) {
        throw new WebsiteVideoError('VIDEO_BUCKET_PUBLIC', 'The video storage is not private.');
      }
      return;
    }
    if (found.error && !isNotFound(found.error)) {
      throw storageError();
    }
    const created = await storageClient.createBucket(bucket, {
      public: false,
      fileSizeLimit: limits.maxStoredBytes ?? WEBSITE_VIDEO_MAX_STORED_BYTES,
      allowedMimeTypes: [WEBSITE_VIDEO_STORED_TYPE, WEBSITE_VIDEO_POSTER_TYPE],
    });
    if (created.error && !isAlreadyExists(created.error)) {
      throw storageError();
    }
    const again = await storageClient.getBucket(bucket);
    if (!again.data || again.data.public !== false) {
      throw again.data
        ? new WebsiteVideoError('VIDEO_BUCKET_PUBLIC', 'The video storage is not private.')
        : storageError();
    }
  }
  function bucketIsReady() {
    if (!bucketReady) {
      bucketReady = ensureBucket().catch((error) => {
        bucketReady = null; // try again next time
        throw error;
      });
    }
    return bucketReady;
  }

  function remember(name, data) {
    if (data.length > cacheBytes) {
      return;
    }
    if (cache.has(name)) {
      cached -= cache.get(name).length;
      cache.delete(name);
    }
    cache.set(name, data);
    cached += data.length;
    for (const [oldest, bytes] of cache) {
      if (cached <= cacheBytes) {
        break;
      }
      cache.delete(oldest);
      cached -= bytes.length;
    }
  }

  async function put(name, data, contentType) {
    let result;
    try {
      result = await storageClient.from(bucket).upload(name, data, { contentType, upsert: false, cacheControl: '3600' });
    } catch {
      throw storageError();
    }
    if (result?.error) {
      throw storageError();
    }
  }

  async function get(name, isExpected) {
    const hit = cache.get(name);
    if (hit) {
      cache.delete(name);
      cache.set(name, hit); // most recently used
      return hit;
    }
    let result;
    try {
      result = await storageClient.from(bucket).download(name);
    } catch {
      throw storageError();
    }
    if (result?.error || !result?.data) {
      if (isNotFound(result?.error)) {
        return null;
      }
      throw storageError();
    }
    const data = await toBuffer(result.data);
    // Only what this service stored is ever sent on.
    if (!data || !isExpected(data)) {
      throw storageError();
    }
    remember(name, data);
    return data;
  }

  return {
    // Cleans and stores one upload. Returns { id, width, height, seconds,
    // bytes }. One video is processed at a time (VIDEO_BUSY otherwise).
    // profile: fixed settings of one kind of video chosen by the caller's
    // own code (WEBSITE_REVIEW_VIDEO, WEBSITE_RECAP_VIDEO), laid over the store's limits; what
    // may be stored stays within the store's own size limit.
    async save(bytes, profile = {}) {
      if (busy) {
        throw new WebsiteVideoError('VIDEO_BUSY', 'Another video is being processed.');
      }
      busy = true;
      try {
        const video = await processVideo(bytes, {
          ...limits,
          ...profile,
          ...(limits.maxStoredBytes ? { maxStoredBytes: limits.maxStoredBytes } : {}),
        });
        await bucketIsReady();
        const id = newId();
        if (!isWebsiteVideoId(id)) {
          throw storageError();
        }
        // The picture first: a video is only ever served with its picture.
        await put(`${id}.jpg`, video.poster, WEBSITE_VIDEO_POSTER_TYPE);
        await put(`${id}.mp4`, video.data, WEBSITE_VIDEO_STORED_TYPE);
        remember(`${id}.jpg`, video.poster);
        remember(`${id}.mp4`, video.data);
        return { id, width: video.width, height: video.height, seconds: video.seconds, bytes: video.data.length };
      } finally {
        busy = false;
      }
    },

    // The stored video (or its still picture), or null when there is none
    // with this ID. Throws WebsiteVideoError('VIDEO_STORAGE') when Storage
    // cannot be reached.
    async read(id) {
      return isWebsiteVideoId(id) ? get(`${id}.mp4`, looksLikeMp4) : null;
    },
    async readPoster(id) {
      return isWebsiteVideoId(id) ? get(`${id}.jpg`, looksLikeJpeg) : null;
    },

    // Takes a stored video and its still picture away (only for one that
    // was never listed anywhere). Throws WebsiteVideoError('VIDEO_STORAGE').
    async remove(id) {
      if (!isWebsiteVideoId(id)) {
        return;
      }
      for (const name of [`${id}.mp4`, `${id}.jpg`]) {
        if (cache.has(name)) {
          cached -= cache.get(name).length;
          cache.delete(name);
        }
      }
      let result;
      try {
        result = await storageClient.from(bucket).remove([`${id}.mp4`, `${id}.jpg`]);
      } catch {
        throw storageError();
      }
      if (result?.error) {
        throw storageError();
      }
    },
  };
}

// The IDs of the uploaded videos a Photos document names.
export function videoIdsOf(photosContent) {
  const ids = new Set();
  if (photosContent && typeof photosContent === 'object') {
    for (const spots of Object.values(photosContent)) {
      if (!Array.isArray(spots)) {
        continue;
      }
      for (const spot of spots) {
        if (isWebsiteVideoId(spot?.video)) {
          ids.add(spot.video);
        }
      }
    }
  }
  return ids;
}

// Sends stored bytes, whole or the one part a browser asked for (video
// players ask for parts with a Range header).
export function sendMediaBytes(req, res, data, { contentType, cacheControl }) {
  res.set({
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  });
  const range = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
  if (!range) {
    res.set('Content-Length', String(data.length));
    return res.status(200).send(data);
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  let start = null;
  let end = null;
  if (match && (match[1] !== '' || match[2] !== '')) {
    if (match[1] === '') {
      // The last N bytes.
      const count = Number(match[2]);
      start = Math.max(0, data.length - count);
      end = data.length - 1;
      if (count === 0) {
        start = null;
      }
    } else {
      start = Number(match[1]);
      end = match[2] === '' ? data.length - 1 : Math.min(Number(match[2]), data.length - 1);
    }
  }
  if (start === null || !Number.isSafeInteger(start) || start >= data.length || end < start) {
    res.set('Content-Range', `bytes */${data.length}`);
    return res.status(416).end();
  }
  res.set({
    'Content-Range': `bytes ${start}-${end}/${data.length}`,
    'Content-Length': String(end - start + 1),
  });
  return res.status(206).send(data.subarray(start, end + 1));
}
