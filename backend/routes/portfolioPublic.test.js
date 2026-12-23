import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { publicProject } from '../../shared/projectWebsiteSpec.js';
import { WebsitePhotoError } from '../services/websitePhotos.js';
import { createPortfolioPublicRouter } from './portfolioPublic.js';

// The public Portfolio routes with a stand-in store (no database). What the
// store may read at all is the database's business (grants), checked
// against a real PostgreSQL by tools/projects-sql/stack-check-p2.mjs.

const photoA = '20000000-0000-4000-8000-00000000000a';
const photoB = '20000000-0000-4000-8000-00000000000b';
const photoC = '20000000-0000-4000-8000-00000000000c';
const photoD = '20000000-0000-4000-8000-00000000000d';
// A photo that only a switched-off Build Journey uses.
const photoE = '20000000-0000-4000-8000-00000000000e';
const noNotes = { plan: '', site: '', turnover: '', compare: '' };
const gardenJourney = {
  plan: photoC, site: photoD, turnover: photoB, before: null, after: null, shown: true,
  notes: { ...noNotes, site: 'Tiles going in.' },
};
const privatePhoto = '20000000-0000-4000-8000-0000000000ff';
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(20)]);
const longText = `${'A calm kitchen in walnut and stone. '.repeat(12)}End.`;

function publishedSet() {
  const projects = [
    publicProject('hillside-kitchen', {
      title: 'Hillside kitchen',
      description: longText,
      category: 'renovation',
      location: 'Quezon City',
      year: 2026,
      cover_photo_id: photoA,
      photo_ids: [photoA, photoB],
    }, '2026-12-15T01:00:00+00:00'),
    // A project with a Build Journey that is switched on: its plan and
    // site photos are shown there, not in the gallery.
    publicProject('garden-house', {
      title: 'Garden house',
      description: 'From plan to turnover.',
      category: 'renovation',
      location: 'Pasig City',
      year: 2025,
      cover_photo_id: photoA,
      photo_ids: [photoA, photoB, photoC, photoD],
      journey: gardenJourney,
    }, '2026-12-16T01:00:00+00:00'),
    // A project whose Build Journey is prepared but switched off: nothing
    // of it is public, and neither is the photo only the journey uses.
    publicProject('quiet-house', {
      title: 'Quiet house',
      description: 'Not telling yet.',
      category: 'renovation',
      location: 'Pasig City',
      year: 2025,
      cover_photo_id: photoA,
      photo_ids: [photoA, photoB, photoE],
      journey: {
        plan: photoE, site: null, turnover: photoB, before: null, after: null, shown: false,
        notes: { ...noNotes, plan: 'A description that is not public.' },
      },
    }, '2026-12-17T01:00:00+00:00'),
  ];
  return {
    projects,
    bySlug: new Map(projects.map((project) => [project.slug, project])),
    photoIds: new Set(projects.flatMap((project) => project.photo_ids)),
    skipped: 0,
  };
}

async function withServer({ enabled = true, result, photoStore, run }) {
  const calls = { store: 0, photo: [] };
  const logs = [];
  const store = {
    async published() {
      calls.store += 1;
      return result ?? { data: publishedSet(), error: null };
    },
  };
  const photos = photoStore === undefined
    ? { async read(id) { calls.photo.push(id); return webp; } }
    : photoStore;
  const app = express();
  app.use('/api/website', createPortfolioPublicRouter({
    enabled, store, photoStore: photos, logger: { error: (...args) => logs.push(args) },
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await run(`http://127.0.0.1:${server.address().port}/api/website`, { calls, logs });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test('switched off: no list, no project, no photo, and the database is not asked', async () => {
  await withServer({
    enabled: false,
    run: async (url, { calls }) => {
      const list = await fetch(`${url}/projects`);
      assert.equal(list.status, 200);
      assert.deepEqual(await list.json(), { success: true, data: null });
      assert.equal(list.headers.get('cache-control'), 'no-store');
      assert.equal((await fetch(`${url}/projects/hillside-kitchen`)).status, 404);
      assert.equal((await fetch(`${url}/project-photos/${photoA}`)).status, 404);
      assert.deepEqual(calls, { store: 0, photo: [] });
    },
  });
  assert.throws(() => createPortfolioPublicRouter({ enabled: true }));
});

test('the list holds the public fields of each published project, nothing else', async () => {
  await withServer({
    run: async (url) => {
      const response = await fetch(`${url}/projects`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'public, max-age=60');
      const { data } = await response.json();
      assert.equal(data.length, 3);
      assert.deepEqual(Object.keys(data[0]), [
        'slug', 'title', 'category', 'category_label', 'location', 'year', 'summary', 'cover_photo_id', 'photo_count',
        'journey',
      ]);
      assert.equal(data[0].slug, 'hillside-kitchen');
      assert.equal(data[0].photo_count, 2);
      assert.equal(data[0].journey, null);
      // The Build Journey of a project comes with its card, descriptions
      // included; its plan and site photos are not counted as gallery photos.
      assert.equal(data[1].slug, 'garden-house');
      assert.deepEqual(data[1].journey, gardenJourney);
      assert.equal(data[1].photo_count, 2);
      // Switched off: no journey in the card, and nothing of it in the answer.
      assert.equal(data[2].slug, 'quiet-house');
      assert.equal(data[2].journey, null);
      assert.equal(data[2].photo_count, 2);
      assert.equal(JSON.stringify(data).includes('not public'), false);
      assert.equal(JSON.stringify(data).includes(photoE), false);
      assert.ok([...data[0].summary].length <= 221 && data[0].summary.endsWith('…'), data[0].summary);
    },
  });
});

test('one project: by its public address only', async () => {
  await withServer({
    run: async (url) => {
      const response = await fetch(`${url}/projects/hillside-kitchen`);
      assert.equal(response.status, 200);
      const { data } = await response.json();
      assert.deepEqual(Object.keys(data), [
        'slug', 'title', 'category', 'category_label', 'location', 'year', 'description', 'cover_photo_id', 'photo_ids',
        'journey',
      ]);
      assert.equal(data.description, longText);
      assert.deepEqual(data.photo_ids, [photoA, photoB]);
      assert.equal(data.journey, null);
      const garden = (await (await fetch(`${url}/projects/garden-house`)).json()).data;
      assert.deepEqual(garden.photo_ids, [photoA, photoB, photoC, photoD]);
      assert.deepEqual(garden.journey, gardenJourney);
      // A journey photo is a published photo like the others.
      assert.equal((await fetch(`${url}/project-photos/${photoC}`)).status, 200);
      assert.equal((await fetch(`${url}/project-photos/${photoD}`)).status, 200);
      // A journey that is switched off: the project page gets the gallery
      // only, and the photo the journey alone uses is not served.
      const quietResponse = await fetch(`${url}/projects/quiet-house`);
      const quiet = (await quietResponse.json()).data;
      assert.deepEqual(quiet.photo_ids, [photoA, photoB]);
      assert.equal(quiet.journey, null);
      assert.equal(JSON.stringify(quiet).includes('not public'), false);
      assert.equal((await fetch(`${url}/project-photos/${photoE}`)).status, 404);
      for (const guess of [
        'not-published', 'Hillside-Kitchen', '10000000-0000-4000-8000-000000000001', '..%2F..%2Fadmin',
        'hillside-kitchen%00', 'a'.repeat(81),
      ]) {
        const missing = await fetch(`${url}/projects/${guess}`);
        assert.equal(missing.status, 404, guess);
        assert.equal(missing.headers.get('cache-control'), 'no-store');
        assert.deepEqual(await missing.json(), { success: false, message: 'Project not found.' });
      }
    },
  });
});

test('a photo is served only while a published project names it', async () => {
  await withServer({
    run: async (url, { calls }) => {
      const response = await fetch(`${url}/project-photos/${photoB}`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/webp');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(response.headers.get('cache-control'), 'public, max-age=300, must-revalidate');
      assert.equal(response.headers.get('etag'), `"${photoB}"`);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), webp);
      assert.deepEqual(calls.photo, [photoB]);
      // A browser that already has it: "still published", without the file.
      const again = await fetch(`${url}/project-photos/${photoB}`, { headers: { 'If-None-Match': `"${photoB}"` } });
      assert.equal(again.status, 304);
      assert.equal((await again.arrayBuffer()).byteLength, 0);
      assert.deepEqual(calls.photo, [photoB]);
      // The same question for a photo that is not (or no longer) published.
      const stale = await fetch(`${url}/project-photos/${privatePhoto}`, { headers: { 'If-None-Match': `"${privatePhoto}"` } });
      assert.equal(stale.status, 404);
      // Any other project photo: refused before the storage is asked.
      for (const guess of [privatePhoto, 'not-a-photo', `${photoA}.webp`, photoA.toUpperCase(), `..%2F${photoA}`]) {
        const refused = await fetch(`${url}/project-photos/${guess}`);
        assert.equal(refused.status, 404, guess);
        assert.equal(refused.headers.get('cache-control'), 'no-store');
      }
      assert.deepEqual(calls.photo, [photoB]);
    },
  });
  // Named, but the file is gone.
  await withServer({
    photoStore: { async read() { return null; } },
    run: async (url) => {
      assert.equal((await fetch(`${url}/project-photos/${photoA}`)).status, 404);
    },
  });
  await withServer({
    photoStore: null,
    run: async (url) => {
      assert.equal((await fetch(`${url}/project-photos/${photoA}`)).status, 404);
    },
  });
});

test('failures are a safe 503 with a code-only log line', async () => {
  await withServer({
    result: { data: null, error: { code: '42501' } },
    run: async (url, { logs }) => {
      for (const path of ['/projects', '/projects/hillside-kitchen', `/project-photos/${photoA}`]) {
        const response = await fetch(`${url}${path}`);
        assert.equal(response.status, 503, path);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const body = await response.json();
        assert.equal(body.success, false);
        assert.equal(JSON.stringify(body).includes('42501'), false);
      }
      assert.deepEqual(logs[0], ['Portfolio read failed.', { code: '42501' }]);
    },
  });
  await withServer({
    photoStore: { async read() { throw new WebsitePhotoError('PHOTO_STORAGE_UNAVAILABLE'); } },
    run: async (url, { logs }) => {
      assert.equal((await fetch(`${url}/project-photos/${photoA}`)).status, 503);
      assert.deepEqual(logs, [['Portfolio photo read failed.', { code: 'PHOTO_STORAGE_UNAVAILABLE' }]]);
    },
  });
  await withServer({
    result: { data: { ...publishedSet(), skipped: 2 }, error: null },
    run: async (url, { logs }) => {
      assert.equal((await fetch(`${url}/projects`)).status, 200);
      assert.deepEqual(logs, [['Portfolio read skipped an invalid published project.', { code: 'PORTFOLIO_CONTENT_INVALID' }]]);
    },
  });
});
