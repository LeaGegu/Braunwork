import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createWebsitePublicRouter } from './websitePublic.js';

const contact = {
  email: 'braunwork.hcorp@gmail.com',
  instagram_handle: 'braunwork.h',
  location: 'Dasmariñas City, Cavite, Philippines',
  phone_e164: '+639054528100',
};
const footer = {
  company_name: 'Braunwork Builders Corporation',
  service_labels: ['Modular Kitchen', 'Closet'],
};

async function withServer({ enabled = true, result, rateLimitMax, photoStore, options = {}, run }) {
  const calls = [];
  const logs = [];
  const store = {
    async getPublished() {
      calls.push('getPublished');
      const value = typeof result === 'function' ? result() : result;
      return value ?? { data: { contact, footer }, error: null };
    },
  };
  const app = express();
  app.use('/api/website', createWebsitePublicRouter({
    enabled,
    store: enabled ? store : undefined,
    logger: { error: (...args) => logs.push(args) },
    ...(rateLimitMax ? { rateLimitMax } : {}),
    photoStore,
    ...options,
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  try {
    return await run(`http://127.0.0.1:${port}/api/website/content`, { calls, logs });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test('switched off: returns data null without any database call', async () => {
  await withServer({
    enabled: false,
    run: async (url, { calls }) => {
      const response = await fetch(url);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { success: true, data: null });
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(calls, []);
    },
  });
});

test('returns published Contact and Footer content with a short public cache', async () => {
  await withServer({
    run: async (url, { calls }) => {
      const response = await fetch(url);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { success: true, data: { contact, footer } });
      assert.equal(response.headers.get('cache-control'), 'public, max-age=60');
      assert.deepEqual(calls, ['getPublished']);
    },
  });
});

test('never passes through anything beyond the known published fields', async () => {
  await withServer({
    result: {
      data: { contact, footer, extra: { secret: true } },
      error: null,
    },
    run: async (url) => {
      const body = await (await fetch(url)).json();
      assert.deepEqual(Object.keys(body.data).sort(), ['contact', 'footer']);
    },
  });
});

test('content that fails the field rules is not served', async () => {
  for (const data of [
    { contact: { ...contact, unconfirmed_fields: ['email'] }, footer },
    { contact: { ...contact, location: '<b>x</b>' }, footer },
    { contact, footer: null },
    null,
  ]) {
    await withServer({
      result: { data, error: null },
      run: async (url, { logs }) => {
        const response = await fetch(url);
        assert.equal(response.status, 503);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.deepEqual(logs, [['Website published content read failed.', { code: 'WEBSITE_CONTENT_INVALID' }]]);
      },
    });
  }
});

test('a database error returns 503 and logs the code only', async () => {
  await withServer({
    result: { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } },
    run: async (url, { logs }) => {
      const response = await fetch(url);
      assert.equal(response.status, 503);
      assert.doesNotMatch(await response.text(), /Could not find/);
      assert.deepEqual(logs, [['Website published content read failed.', { code: 'PGRST202' }]]);
    },
  });
});

test('is rate limited', async () => {
  await withServer({
    rateLimitMax: 2,
    run: async (url, { calls }) => {
      assert.equal((await fetch(url)).status, 200);
      assert.equal((await fetch(url)).status, 200);
      assert.equal((await fetch(url)).status, 429);
      assert.equal(calls.length, 2);
    },
  });
});

test('requires a store when switched on', () => {
  assert.throws(() => createWebsitePublicRouter({ enabled: true }));
});

// ---- Photos ----

const photoA = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b';
const photoB = '5e0f3c1a-7b2d-4e6f-8a9b-0c1d2e3f4a5b';
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(40, 1)]);
const emptySpots = (count) => Array.from({ length: count }, () => ({ image: '', alt: '', focus: 'center' }));
const photosWith = (id) => {
  const photos = {
    home_slides: emptySpots(4), home_cards: emptySpots(3), about: emptySpots(4), services: emptySpots(6),
    materials: emptySpots(6), process: emptySpots(1), reviews: emptySpots(1), contact: emptySpots(1),
  };
  if (id) photos.services[2] = { image: id, alt: 'Floating vanity in walnut', focus: 'left' };
  return photos;
};
function createPhotoStore(stored = { [photoA]: webp, [photoB]: webp }) {
  const reads = [];
  return { reads, photoStore: { async read(id) { reads.push(id); if (stored[id] === 'fail') throw new Error('storage detail'); return stored[id] ?? null; } } };
}
const photoUrl = (contentUrl, id) => contentUrl.replace(/content$/, `photos/${id}`);

test('photos: only a photo the published Photos document names is served', async () => {
  const { photoStore, reads } = createPhotoStore();
  await withServer({
    photoStore,
    result: { data: { contact, footer, photos: photosWith(photoA) }, error: null },
    run: async (url, { calls }) => {
      const response = await fetch(photoUrl(url, photoA));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/webp');
      assert.equal(response.headers.get('cache-control'), 'public, max-age=86400');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), webp);
      // Uploaded, but not published: as if it did not exist.
      const hidden = await fetch(photoUrl(url, photoB));
      assert.equal(hidden.status, 404);
      assert.equal(hidden.headers.get('cache-control'), 'no-store');
      assert.deepEqual(reads, [photoA]);
      // The published list is read once for both requests.
      assert.deepEqual(calls, ['getPublished']);
      // The content route carries the photo spot too.
      const content = await (await fetch(url)).json();
      assert.deepEqual(content.data.photos.services[2], { image: photoA, alt: 'Floating vanity in walnut', focus: 'left' });
    },
  });
});

test('photos: publishing and unpublishing take effect once the short memory of the published list has run out', async () => {
  const { photoStore } = createPhotoStore();
  let published = photosWith(null);
  let clock = 1_000_000;
  await withServer({
    photoStore,
    options: { now: () => clock, publishedPhotosTtlMs: 15_000 },
    result: () => ({ data: { contact, footer, photos: published }, error: null }),
    run: async (url, { calls }) => {
      assert.equal((await fetch(photoUrl(url, photoA))).status, 404);
      published = photosWith(photoA);
      clock += 14_000;
      assert.equal((await fetch(photoUrl(url, photoA))).status, 404);
      clock += 2_000;
      assert.equal((await fetch(photoUrl(url, photoA))).status, 200);
      published = photosWith(null);
      clock += 16_000;
      assert.equal((await fetch(photoUrl(url, photoA))).status, 404);
      assert.equal(calls.length, 3);
    },
  });
});

test('photos: nothing is served without the Photos document, with invalid Photos content, when switched off or without a photo store', async () => {
  const { photoStore, reads } = createPhotoStore();
  await withServer({ photoStore, run: async (url) => { assert.equal((await fetch(photoUrl(url, photoA))).status, 404); } });
  const invalid = photosWith(photoA);
  invalid.home_slides.pop();
  await withServer({
    photoStore, result: { data: { contact, footer, photos: invalid }, error: null },
    run: async (url) => { assert.equal((await fetch(photoUrl(url, photoA))).status, 404); },
  });
  await withServer({
    enabled: false, photoStore,
    run: async (url, { calls }) => { assert.equal((await fetch(photoUrl(url, photoA))).status, 404); assert.deepEqual(calls, []); },
  });
  await withServer({
    result: { data: { contact, footer, photos: photosWith(photoA) }, error: null },
    run: async (url, { calls }) => { assert.equal((await fetch(photoUrl(url, photoA))).status, 404); assert.deepEqual(calls, []); },
  });
  assert.deepEqual(reads, []);
});

test('photos: malformed IDs are 404 without any lookup; database or storage trouble is a 503 with code-only logs', async () => {
  const { photoStore, reads } = createPhotoStore({ [photoA]: 'fail' });
  await withServer({
    photoStore, result: { data: { contact, footer, photos: photosWith(photoA) }, error: null },
    run: async (url, { calls, logs }) => {
      for (const bad of ['x', photoA.toUpperCase(), `${photoA}.webp`, '..%2Fcontent']) {
        assert.equal((await fetch(photoUrl(url, bad))).status, 404, bad);
      }
      assert.deepEqual(calls, []);
      const response = await fetch(photoUrl(url, photoA));
      assert.equal(response.status, 503);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(JSON.stringify(logs).includes('storage detail'), false);
      assert.deepEqual(reads, [photoA]);
    },
  });
  await withServer({
    photoStore, result: { data: null, error: { code: '57014', message: 'timeout detail' } },
    run: async (url, { logs }) => {
      assert.equal((await fetch(photoUrl(url, photoA))).status, 503);
      assert.equal(JSON.stringify(logs).includes('timeout detail'), false);
    },
  });
});

test('photos: their own, larger request limit; the content limit is unchanged', async () => {
  const { photoStore } = createPhotoStore();
  await withServer({
    photoStore, rateLimitMax: 2, options: { photoRateLimitMax: 3 },
    result: { data: { contact, footer, photos: photosWith(photoA) }, error: null },
    run: async (url) => {
      for (let i = 0; i < 3; i += 1) assert.equal((await fetch(photoUrl(url, photoA))).status, 200);
      assert.equal((await fetch(photoUrl(url, photoA))).status, 429);
      assert.equal((await fetch(url)).status, 200);
      assert.equal((await fetch(url)).status, 200);
      assert.equal((await fetch(url)).status, 429);
    },
  });
});

// ---- The Home background video ----

const videoA = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
const videoB = '9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d';
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(300, 3)]);
const poster = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 4)]);
const photosWithVideo = (id) => ({ ...photosWith(null), home_video: [{ video: id ?? '', alt: id ? 'Site visit' : '', caption: '' }] });
function createVideoStore(stored = { [videoA]: mp4, [videoB]: mp4 }) {
  const reads = [];
  return { reads, videoStore: {
    async read(id) { reads.push(['video', id]); if (stored[id] === 'fail') throw new Error('storage detail'); return stored[id] ?? null; },
    async readPoster(id) { reads.push(['poster', id]); return stored[id] ? poster : null; },
  } };
}
const videoUrl = (contentUrl, id) => contentUrl.replace(/content$/, `videos/${id}`);

test('video: only the video the published Photos document names is served, whole or in parts, with its still picture', async () => {
  const { videoStore, reads } = createVideoStore();
  await withServer({
    options: { videoStore },
    result: { data: { contact, footer, photos: photosWithVideo(videoA) }, error: null },
    run: async (url) => {
      const whole = await fetch(videoUrl(url, videoA));
      assert.equal(whole.status, 200);
      assert.equal(whole.headers.get('content-type'), 'video/mp4');
      assert.equal(whole.headers.get('cache-control'), 'public, max-age=86400');
      assert.equal(whole.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(whole.headers.get('accept-ranges'), 'bytes');
      assert.ok(Buffer.from(await whole.arrayBuffer()).equals(mp4));
      const part = await fetch(videoUrl(url, videoA), { headers: { Range: 'bytes=0-99' } });
      assert.equal(part.status, 206);
      assert.equal(part.headers.get('content-range'), `bytes 0-99/${mp4.length}`);
      assert.ok(Buffer.from(await part.arrayBuffer()).equals(mp4.subarray(0, 100)));
      assert.equal((await fetch(videoUrl(url, videoA), { headers: { Range: `bytes=${mp4.length}-` } })).status, 416);
      const still = await fetch(`${videoUrl(url, videoA)}/poster`);
      assert.equal(still.status, 200);
      assert.equal(still.headers.get('content-type'), 'image/jpeg');
      assert.ok(Buffer.from(await still.arrayBuffer()).equals(poster));
      // Uploaded but not published: not served, and Storage is never asked.
      const hidden = await fetch(videoUrl(url, videoB));
      assert.equal(hidden.status, 404);
      assert.equal(hidden.headers.get('cache-control'), 'no-store');
      assert.equal((await fetch(`${videoUrl(url, videoB)}/poster`)).status, 404);
      for (const bad of ['not-an-id', `${videoA}.mp4`, videoA.toUpperCase()]) assert.equal((await fetch(videoUrl(url, bad))).status, 404, bad);
      assert.ok(reads.every(([, id]) => id === videoA));
      // The content route carries the video spot too.
      const content = await (await fetch(url)).json();
      assert.deepEqual(content.data.photos.home_video, [{ video: videoA, alt: 'Site visit', caption: '' }]);
    },
  });
});

test('video: publishing and taking it out take effect once the short memory of the published list has run out', async () => {
  const { videoStore } = createVideoStore();
  let published = photosWithVideo(null);
  let clock = 1_000_000;
  await withServer({
    options: { videoStore, now: () => clock, publishedPhotosTtlMs: 15_000 },
    result: () => ({ data: { contact, footer, photos: published }, error: null }),
    run: async (url) => {
      assert.equal((await fetch(videoUrl(url, videoA))).status, 404);
      published = photosWithVideo(videoA);
      clock += 14_000;
      assert.equal((await fetch(videoUrl(url, videoA))).status, 404);
      clock += 2_000;
      assert.equal((await fetch(videoUrl(url, videoA))).status, 200);
      published = photosWithVideo(null);
      clock += 16_000;
      assert.equal((await fetch(videoUrl(url, videoA))).status, 404);
      assert.equal((await fetch(`${videoUrl(url, videoA)}/poster`)).status, 404);
    },
  });
});

test('video: nothing is served for a Photos document without the video field, when switched off, without a video store, or when the list cannot be read', async () => {
  const { videoStore, reads } = createVideoStore();
  await withServer({
    options: { videoStore }, result: { data: { contact, footer, photos: photosWith(photoA) }, error: null },
    run: async (url) => { assert.equal((await fetch(videoUrl(url, videoA))).status, 404); },
  });
  await withServer({ options: { videoStore }, run: async (url) => { assert.equal((await fetch(videoUrl(url, videoA))).status, 404); } });
  await withServer({
    enabled: false, options: { videoStore },
    run: async (url, { calls }) => { assert.equal((await fetch(videoUrl(url, videoA))).status, 404); assert.deepEqual(calls, []); },
  });
  await withServer({
    result: { data: { contact, footer, photos: photosWithVideo(videoA) }, error: null },
    run: async (url) => { assert.equal((await fetch(videoUrl(url, videoA))).status, 404); },
  });
  assert.deepEqual(reads, []);
  await withServer({
    options: { videoStore }, result: { data: null, error: { code: 'XX000', message: 'database detail' } },
    run: async (url) => {
      const response = await fetch(videoUrl(url, videoA));
      assert.equal(response.status, 503);
      assert.equal(/detail/.test(await response.text()), false);
    },
  });
  const failing = createVideoStore({ [videoA]: 'fail' });
  await withServer({
    options: { videoStore: failing.videoStore }, result: { data: { contact, footer, photos: photosWithVideo(videoA) }, error: null },
    run: async (url, { logs }) => {
      const response = await fetch(videoUrl(url, videoA));
      assert.equal(response.status, 503);
      assert.equal(/detail/.test(await response.text()), false);
      assert.deepEqual(logs.at(-1), ['Website video read failed.', { code: 'unknown' }]);
    },
  });
});
