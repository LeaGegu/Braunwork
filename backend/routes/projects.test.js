import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createProjectsRouter } from './projects.js';
import { WebsitePhotoError } from '../services/websitePhotos.js';
import { WebsiteVideoError } from '../services/websiteVideos.js';

// The Projects routes with a stand-in store (no database). The real store
// and the database rules are checked against a real PostgreSQL through
// PostgREST by tools/projects-sql/stack-check-p1.mjs.

const adminId = '00000000-0000-4000-8000-000000000001';
const staffId = '00000000-0000-4000-8000-000000000002';
const projectId = '10000000-0000-4000-8000-000000000001';
const photoId = '20000000-0000-4000-8000-000000000001';
const filmId = '30000000-0000-4000-8000-000000000001';
const mp4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(40, 1)]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9]);
const token = 'valid-token';
const updatedAt = '2026-12-14T03:00:00.123456+00:00';
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(20)]);

function project(overrides = {}) {
  return {
    id: projectId,
    name: 'Sample house',
    project_type: 'renovation',
    location: '',
    status: 'planning',
    start_date: '2026-12-01',
    expected_completion_date: null,
    actual_completion_date: null,
    description: '',
    internal_notes: '',
    created_at: updatedAt,
    updated_at: updatedAt,
    photos: [],
    ...overrides,
  };
}

function createStore(results = {}) {
  const calls = [];
  const defaults = {
    ownAccess: { data: { canManageProjects: false }, error: null },
    list: { data: { items: [], total: 0, page: 1, page_size: 20 }, error: null },
    summary: { data: { total: 0, planning: 0, ongoing: 0, on_hold: 0, completed: 0, cancelled: 0 }, error: null },
    get: { data: project(), error: null },
    create: { data: project(), error: null },
    update: { data: project({ name: 'Changed' }), error: null },
    photoCount: { data: 0, error: null },
    hasPhoto: { data: true, error: null },
    addPhoto: { data: { id: photoId, width: 800, height: 600, bytes: 10, created_at: updatedAt }, error: null },
    removePhoto: { data: true, error: null },
    website: { data: { draft: null, published: null }, error: null },
    saveWebsiteDraft: { data: { content: {}, updated_at: updatedAt }, error: null },
    publishWebsite: { data: { slug: 'sample-house', content: {}, published_at: updatedAt }, error: null },
    unpublishWebsite: { data: true, error: null },
    publishedCopies: { data: [], error: null },
    publishedOf: { data: [], error: null },
    websiteOrder: { data: { slugs: [], updated_at: updatedAt }, error: null },
    saveWebsiteOrder: { data: { slugs: [], updated_at: updatedAt }, error: null },
    filmCount: { data: 0, error: null },
    film: { data: { id: filmId, width: 1080, height: 608, seconds: 64, bytes: 60, created_at: updatedAt }, error: null },
    addFilm: { data: { id: filmId, width: 1080, height: 608, seconds: 64, bytes: 60, created_at: updatedAt }, error: null },
  };
  const store = {};
  for (const method of Object.keys(defaults)) {
    store[method] = async (client, ...args) => {
      assert.equal(client.token, token, 'every database call uses the caller\'s own client');
      calls.push({ method, args });
      const given = results[method] ?? defaults[method];
      // A function answers from what is asked.
      const result = typeof given === 'function' ? given(client, ...args) : given;
      // A list of results: one per call, the last one repeats.
      return Array.isArray(result)
        ? result[Math.min(calls.filter((call) => call.method === method).length, result.length) - 1]
        : result;
    };
  }
  return { store, calls };
}

function createPhotoStore({ saveError, data = webp } = {}) {
  const calls = [];
  return {
    calls,
    async save(bytes) {
      calls.push(['save', bytes.length]);
      if (saveError) throw saveError;
      return { id: photoId, width: 800, height: 600, bytes: 10 };
    },
    async read(id) {
      calls.push(['read', id]);
      return data;
    },
    async remove(id) {
      calls.push(['remove', id]);
    },
  };
}

function createFilmStore({ saveError, seconds = 63.6 } = {}) {
  const calls = [];
  return {
    calls,
    async save(bytes) {
      calls.push(['save', bytes.length]);
      if (saveError) throw saveError;
      return { id: filmId, width: 1080, height: 608, seconds, bytes: 60 };
    },
    async read(id) {
      calls.push(['read', id]);
      return mp4;
    },
    async readPoster(id) {
      calls.push(['readPoster', id]);
      return jpeg;
    },
    async remove(id) {
      calls.push(['remove', id]);
    },
  };
}

async function withServer({ enabled = true, portfolio = false, role = 'admin', canManageProjects = false, storeResults = {}, photoStore = createPhotoStore(), filmStore = createFilmStore(), active = true, run }) {
  const published = [];
  const { store, calls } = createStore({ ownAccess: { data: { canManageProjects }, error: null }, ...storeResults });
  const logs = [];
  const app = express();
  const userId = role === 'admin' ? adminId : staffId;
  app.locals.supabase = {
    auth: {
      async getUser(received) {
        return received === token
          ? { data: { user: { id: userId } }, error: null }
          : { data: { user: null }, error: { message: 'bad token' } };
      },
    },
  };
  app.locals.createAuthenticatedSupabaseClient = (received) => ({
    token: received,
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return {
            data: active ? { id: userId, full_name: 'User', role, can_manage_inquiries: false, is_active: true } : null,
            error: null,
          };
        },
      };
    },
  });
  app.use('/api/admin/projects', createProjectsRouter({
    enabled,
    store,
    photoStore,
    filmStore,
    portfolioEnabled: portfolio,
    onPublishedChange: () => published.push('changed'),
    logger: { error: (...args) => logs.push(args) },
  }));
  app.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
      return res.status(400).json({ success: false, message: 'Bad body.' });
    }
    return next(error);
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await run(`http://127.0.0.1:${server.address().port}/api/admin/projects`, { calls, logs, photoStore, filmStore, published });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

const auth = { Authorization: `Bearer ${token}` };
const send = (url, method, body) => fetch(url, {
  method,
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const upload = (url, body = Buffer.from('photo'), type = 'image/jpeg') => fetch(url, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': type },
  body,
});
const methodsCalled = (calls) => calls.map((call) => call.method).filter((method) => method !== 'ownAccess');

test('switched off: every route answers 503 without touching the database', async () => {
  await withServer({
    enabled: false,
    run: async (url, { calls }) => {
      for (const [path, method] of [['', 'GET'], ['/access', 'GET'], [`/${projectId}`, 'PATCH'], [`/${projectId}/photos`, 'POST']]) {
        const response = await fetch(`${url}${path}`, { method, headers: auth });
        assert.equal(response.status, 503);
        assert.equal((await response.json()).code, 'PROJECTS_DISABLED');
      }
      assert.deepEqual(calls, []);
    },
  });
});

test('no sign-in, a bad token or an inactive account: nothing is answered', async () => {
  await withServer({
    run: async (url, { calls }) => {
      assert.equal((await fetch(url)).status, 401);
      assert.equal((await fetch(`${url}/${projectId}`, { headers: { Authorization: 'Bearer wrong' } })).status, 401);
      assert.equal((await fetch(`${url}/${projectId}/photos/${photoId}`)).status, 401);
      assert.deepEqual(calls, []);
    },
  });
  await withServer({
    active: false,
    run: async (url, { calls }) => {
      assert.equal((await fetch(url, { headers: auth })).status, 403);
      assert.deepEqual(calls, []);
    },
  });
});

test('access: admin and staff with the permission may edit; other staff may only view', async () => {
  const accessOf = async (options) => withServer({
    ...options,
    run: async (url) => (await (await fetch(`${url}/access`, { headers: auth })).json()).data,
  });
  assert.deepEqual(await accessOf({ role: 'admin' }), { is_admin: true, can_edit: true, website: false });
  assert.deepEqual(await accessOf({ role: 'staff', canManageProjects: true }), { is_admin: false, can_edit: true, website: false });
  assert.deepEqual(await accessOf({ role: 'staff' }), { is_admin: false, can_edit: false, website: false });
  assert.deepEqual(await accessOf({ role: 'staff', portfolio: true }), { is_admin: false, can_edit: false, website: true });
});

test('view-only staff can read, and every change is refused before the database', async () => {
  await withServer({
    role: 'staff',
    run: async (url, { calls, photoStore }) => {
      assert.equal((await fetch(url, { headers: auth })).status, 200);
      assert.equal((await fetch(`${url}/summary`, { headers: auth })).status, 200);
      assert.equal((await fetch(`${url}/${projectId}`, { headers: auth })).status, 200);
      assert.equal((await fetch(`${url}/${projectId}/photos/${photoId}`, { headers: auth })).status, 200);
      calls.length = 0;
      photoStore.calls.length = 0;
      assert.equal((await send(url, 'POST', { name: 'X', project_type: 'other' })).status, 403);
      assert.equal((await send(`${url}/${projectId}`, 'PATCH', { expected_updated_at: updatedAt, changes: { status: 'ongoing' } })).status, 403);
      assert.equal((await upload(`${url}/${projectId}/photos`)).status, 403);
      assert.equal((await fetch(`${url}/${projectId}/photos/${photoId}`, { method: 'DELETE', headers: auth })).status, 403);
      assert.deepEqual(methodsCalled(calls), []);
      assert.deepEqual(photoStore.calls, []);
    },
  });
});

test('list: filters are checked and passed on', async () => {
  await withServer({
    run: async (url, { calls }) => {
      const response = await fetch(`${url}?q=%20house%20&status=ongoing&type=renovation&sort=name&page=2`, { headers: auth });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(calls.at(-1), {
        method: 'list',
        args: [{ search: 'house', status: 'ongoing', type: 'renovation', sort: 'name', page: 2, ids: null }],
      });
      assert.equal((await fetch(`${url}?status=active`, { headers: auth })).status, 200);
      assert.equal(calls.at(-1).args[0].status, 'active');
      for (const bad of ['status=done', 'status=Active', 'type=castle', 'sort=random', 'page=0', 'page=abc', `q=${'x'.repeat(101)}`, 'extra=1', 'status=a&status=b']) {
        assert.equal((await fetch(`${url}?${bad}`, { headers: auth })).status, 400, bad);
      }
    },
  });
});

test('create: the details are checked and cleaned; nothing else can be set', async () => {
  await withServer({
    role: 'staff',
    canManageProjects: true,
    run: async (url, { calls }) => {
      const bad = await send(url, 'POST', { name: '  ', project_type: 'castle', start_date: '2026-02-30' });
      assert.equal(bad.status, 400);
      assert.deepEqual(Object.keys((await bad.json()).errors).sort(), ['name', 'project_type', 'start_date']);
      assert.equal((await send(url, 'POST', { name: 'X', project_type: 'other', created_by: adminId })).status, 400);
      assert.equal((await send(url, 'POST', { name: 'X', project_type: 'other', id: projectId })).status, 400);
      const late = await send(url, 'POST', { name: 'X', project_type: 'other', start_date: '2026-05-02', expected_completion_date: '2026-05-01' });
      assert.equal(late.status, 400);
      assert.deepEqual(methodsCalled(calls), []);

      const good = await send(url, 'POST', { name: '  New house ', project_type: 'renovation', start_date: '', internal_notes: 'line 1\r\nline 2' });
      assert.equal(good.status, 201);
      assert.deepEqual(calls.at(-1).args[0], {
        name: 'New house',
        project_type: 'renovation',
        location: '',
        status: 'planning',
        start_date: null,
        expected_completion_date: null,
        actual_completion_date: null,
        description: '',
        internal_notes: 'line 1\nline 2',
      });
    },
  });
});

test('create: a refusal by the database is a 403, never a success', async () => {
  await withServer({
    storeResults: { create: { data: null, error: { code: '42501' } } },
    run: async (url) => {
      assert.equal((await send(url, 'POST', { name: 'X', project_type: 'other' })).status, 403);
    },
  });
});

test('edit: needs the version the person saw; a change by someone else is a conflict', async () => {
  await withServer({
    run: async (url, { calls }) => {
      const target = `${url}/${projectId}`;
      assert.equal((await send(target, 'PATCH', { changes: { status: 'ongoing' } })).status, 400);
      assert.equal((await send(target, 'PATCH', { expected_updated_at: 'yesterday', changes: { status: 'ongoing' } })).status, 400);
      assert.equal((await send(target, 'PATCH', { expected_updated_at: updatedAt, changes: {} })).status, 400);
      assert.equal((await send(`${url}/not-a-project`, 'PATCH', { expected_updated_at: updatedAt, changes: { status: 'ongoing' } })).status, 404);

      const stale = await send(target, 'PATCH', { expected_updated_at: '2026-12-14T03:00:00.123455+00:00', changes: { status: 'ongoing' } });
      assert.equal(stale.status, 409);
      assert.equal((await stale.json()).code, 'PROJECT_CHANGED');
      assert.ok(!methodsCalled(calls).includes('update'));

      // The stored start date (2026-12-01) is used for the date rule.
      const early = await send(target, 'PATCH', { expected_updated_at: updatedAt, changes: { actual_completion_date: '2026-11-30' } });
      assert.equal(early.status, 400);
      assert.ok((await early.json()).errors.actual_completion_date);
      assert.equal((await send(target, 'PATCH', { expected_updated_at: updatedAt, changes: { updated_by: adminId } })).status, 400);

      // The same instant written another way is accepted.
      const good = await send(target, 'PATCH', { expected_updated_at: '2026-12-14T11:00:00.123456+08:00', changes: { status: 'completed', actual_completion_date: '2026-12-14' } });
      assert.equal(good.status, 200);
      assert.deepEqual(calls.at(-1), {
        method: 'update',
        args: [projectId, updatedAt, { status: 'completed', actual_completion_date: '2026-12-14' }],
      });
    },
  });
  await withServer({
    storeResults: { update: { data: null, error: null } },
    run: async (url) => {
      assert.equal((await send(`${url}/${projectId}`, 'PATCH', { expected_updated_at: updatedAt, changes: { status: 'ongoing' } })).status, 409);
    },
  });
  await withServer({
    storeResults: { get: { data: null, error: null } },
    run: async (url) => {
      assert.equal((await send(`${url}/${projectId}`, 'PATCH', { expected_updated_at: updatedAt, changes: { status: 'ongoing' } })).status, 404);
      assert.equal((await fetch(`${url}/${projectId}`, { headers: auth })).status, 404);
    },
  });
});

test('photo upload: only photos, only for an existing project, at most 60', async () => {
  await withServer({
    run: async (url, { calls, photoStore }) => {
      const target = `${url}/${projectId}/photos`;
      assert.equal((await upload(target, Buffer.from('x'), 'application/pdf')).status, 415);
      assert.equal((await upload(target, Buffer.from('x'), 'image/svg+xml')).status, 415);
      assert.deepEqual(photoStore.calls, []);
      const good = await upload(target);
      assert.equal(good.status, 201);
      assert.equal((await good.json()).data.id, photoId);
      assert.deepEqual(photoStore.calls, [['save', 5]]);
      assert.deepEqual(calls.at(-1), {
        method: 'addPhoto',
        args: [{ id: photoId, projectId, width: 800, height: 600, bytes: 10 }],
      });
    },
  });
  await withServer({
    storeResults: { photoCount: { data: 60, error: null } },
    run: async (url, { photoStore }) => {
      assert.equal((await upload(`${url}/${projectId}/photos`)).status, 409);
      assert.deepEqual(photoStore.calls, []);
    },
  });
  await withServer({
    storeResults: { get: { data: null, error: null } },
    run: async (url, { photoStore }) => {
      assert.equal((await upload(`${url}/${projectId}/photos`)).status, 404);
      assert.deepEqual(photoStore.calls, []);
    },
  });
  for (const code of ['PHOTO_INVALID', 'PHOTO_TOO_SMALL', 'PHOTO_TOO_LARGE']) {
    await withServer({
      photoStore: createPhotoStore({ saveError: new WebsitePhotoError(code, 'x') }),
      run: async (url, { calls }) => {
        assert.equal((await upload(`${url}/${projectId}/photos`)).status, 400, code);
        assert.ok(!methodsCalled(calls).includes('addPhoto'));
      },
    });
  }
  await withServer({
    photoStore: createPhotoStore({ saveError: new WebsitePhotoError('PHOTO_STORAGE', 'x') }),
    run: async (url) => {
      assert.equal((await upload(`${url}/${projectId}/photos`)).status, 503);
    },
  });
});

test('photo upload: when the database refuses the photo, the stored file is removed again', async () => {
  for (const [code, status] of [['42501', 403], ['BWP60', 409], ['23503', 404], ['XX000', 503]]) {
    await withServer({
      storeResults: { addPhoto: { data: null, error: { code } } },
      run: async (url, { photoStore }) => {
        assert.equal((await upload(`${url}/${projectId}/photos`)).status, status, code);
        assert.deepEqual(photoStore.calls, [['save', 5], ['remove', photoId]]);
      },
    });
  }
});

test('photo read: only a photo the database lists for this project is served', async () => {
  await withServer({
    role: 'staff',
    run: async (url, { calls }) => {
      const response = await fetch(`${url}/${projectId}/photos/${photoId}`, { headers: auth });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/webp');
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), webp);
      assert.deepEqual(calls.at(-1), { method: 'hasPhoto', args: [projectId, photoId] });
      assert.equal((await fetch(`${url}/${projectId}/photos/not-a-photo`, { headers: auth })).status, 404);
    },
  });
  await withServer({
    storeResults: { hasPhoto: { data: false, error: null } },
    run: async (url, { photoStore }) => {
      assert.equal((await fetch(`${url}/${projectId}/photos/${photoId}`, { headers: auth })).status, 404);
      assert.deepEqual(photoStore.calls, []);
    },
  });
});

test('photo removal: off the project first, then the file', async () => {
  await withServer({
    run: async (url, { calls, photoStore }) => {
      const response = await fetch(`${url}/${projectId}/photos/${photoId}`, { method: 'DELETE', headers: auth });
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1), { method: 'removePhoto', args: [projectId, photoId] });
      assert.deepEqual(photoStore.calls, [['remove', photoId]]);
    },
  });
  await withServer({
    storeResults: { removePhoto: { data: false, error: null } },
    run: async (url, { photoStore }) => {
      assert.equal((await fetch(`${url}/${projectId}/photos/${photoId}`, { method: 'DELETE', headers: auth })).status, 404);
      assert.deepEqual(photoStore.calls, []);
    },
  });
  await withServer({
    storeResults: { removePhoto: { data: null, error: { code: '42501' } } },
    run: async (url, { photoStore }) => {
      assert.equal((await fetch(`${url}/${projectId}/photos/${photoId}`, { method: 'DELETE', headers: auth })).status, 403);
      assert.deepEqual(photoStore.calls, []);
    },
  });
});

test('a database failure is a safe 503 with a code-only log line', async () => {
  await withServer({
    storeResults: { list: { data: null, error: { code: 'PGRST205' } } },
    run: async (url, { logs }) => {
      const response = await fetch(url, { headers: auth });
      assert.equal(response.status, 503);
      assert.deepEqual(logs, [['Projects list failed.', { code: 'PGRST205' }]]);
    },
  });
});

// ---- The public side of a project (Website tab) ----

const photoB = '20000000-0000-4000-8000-000000000002';
const draftAt = '2026-12-15T02:00:00.654321+00:00';
const websiteContent = (overrides = {}) => ({
  title: 'Sample house',
  description: 'A public description.',
  category: 'renovation',
  location: 'Quezon City',
  year: 2026,
  cover_photo_id: photoId,
  photo_ids: [photoId],
  ...overrides,
});
const withPhotos = { data: project({ photos: [{ id: photoId }, { id: photoB }] }), error: null };
const draftOf = (content = websiteContent()) => ({ content, updated_at: draftAt });
const siteOf = (draft, published = null) => ({ data: { draft, published }, error: null });
const writes = (calls) => calls.map((call) => call.method)
  .filter((method) => ['saveWebsiteDraft', 'publishWebsite', 'unpublishWebsite'].includes(method));

test('website side switched off: its routes answer 503 and touch nothing', async () => {
  await withServer({
    run: async (url, { calls, published }) => {
      for (const [path, method] of [['/website', 'GET'], ['/website', 'PUT'], ['/website/publish', 'POST'], ['/website/unpublish', 'POST']]) {
        const response = await send(`${url}/${projectId}${path}`, method, method === 'GET' ? undefined : {});
        assert.equal(response.status, 503, `${method} ${path}`);
        assert.equal((await response.json()).code, 'PORTFOLIO_DISABLED');
      }
      assert.deepEqual(methodsCalled(calls), []);
      assert.deepEqual(published, []);
    },
  });
});

test('website read: every active staff member sees the draft and the published copy', async () => {
  const published = { slug: 'sample-house', content: websiteContent(), published_at: updatedAt };
  await withServer({
    portfolio: true,
    role: 'staff',
    storeResults: { website: siteOf(draftOf(), published) },
    run: async (url, { calls }) => {
      const response = await fetch(`${url}/${projectId}/website`, { headers: auth });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual((await response.json()).data, { draft: draftOf(), published });
      assert.deepEqual(methodsCalled(calls).sort(), ['get', 'website']);
      assert.equal((await fetch(`${url}/not-an-id/website`, { headers: auth })).status, 404);
      assert.equal((await fetch(`${url}/${projectId}/website`)).status, 401);
    },
  });
  await withServer({
    portfolio: true,
    storeResults: { get: { data: null, error: null } },
    run: async (url) => {
      assert.equal((await fetch(`${url}/${projectId}/website`, { headers: auth })).status, 404);
    },
  });
});

test('draft save: only project editors, and nothing public changes', async () => {
  await withServer({
    portfolio: true,
    role: 'staff',
    run: async (url, { calls }) => {
      const response = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: websiteContent() });
      assert.equal(response.status, 403);
      assert.deepEqual(methodsCalled(calls), []);
    },
  });
  await withServer({
    portfolio: true,
    role: 'staff',
    canManageProjects: true,
    storeResults: { get: withPhotos, saveWebsiteDraft: { data: draftOf(), error: null } },
    run: async (url, { calls, published }) => {
      const response = await send(`${url}/${projectId}/website`, 'PUT', {
        expected_updated_at: null,
        content: websiteContent({ title: '  Sample house  ' }),
      });
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).data, { draft: draftOf(), published: null });
      // First save: no earlier draft time; the cleaned content is stored.
      assert.deepEqual(calls.at(-1), { method: 'saveWebsiteDraft', args: [projectId, null, websiteContent()] });
      assert.deepEqual(writes(calls), ['saveWebsiteDraft']);
      assert.deepEqual(published, [], 'saving a draft is not a publication');
    },
  });
});

test('draft save: refused bodies, foreign photos and a draft someone else changed', async () => {
  await withServer({
    portfolio: true,
    storeResults: { get: withPhotos, website: siteOf(draftOf()) },
    run: async (url, { calls }) => {
      const put = (body) => send(`${url}/${projectId}/website`, 'PUT', body);
      for (const body of [
        [], {}, { content: websiteContent() }, { expected_updated_at: 'yesterday', content: websiteContent() },
        { expected_updated_at: null, content: websiteContent(), slug: 'chosen-by-me' },
      ]) {
        assert.equal((await put(body)).status, 400, JSON.stringify(body));
      }
      const invalid = await put({ expected_updated_at: draftAt, content: websiteContent({ year: 1500 }) });
      assert.equal(invalid.status, 400);
      assert.deepEqual(Object.keys((await invalid.json()).errors), ['year']);
      const extra = await put({ expected_updated_at: draftAt, content: { ...websiteContent(), internal_notes: 'x' } });
      assert.equal(extra.status, 400);
      // A photo of another project (or none at all) cannot be chosen.
      const foreign = '20000000-0000-4000-8000-0000000000ff';
      const other = await put({ expected_updated_at: draftAt, content: websiteContent({ photo_ids: [foreign], cover_photo_id: foreign }) });
      assert.equal(other.status, 400);
      assert.deepEqual(Object.keys((await other.json()).errors), ['photo_ids']);
      // The draft on the server is newer than, or different from, the one edited.
      for (const expected of [null, updatedAt]) {
        const conflict = await put({ expected_updated_at: expected, content: websiteContent() });
        assert.equal(conflict.status, 409);
        assert.equal((await conflict.json()).code, 'WEBSITE_CHANGED');
      }
      assert.deepEqual(writes(calls), []);
      const saved = await put({ expected_updated_at: draftAt, content: websiteContent() });
      assert.equal(saved.status, 200);
      assert.deepEqual(calls.at(-1), { method: 'saveWebsiteDraft', args: [projectId, draftAt, websiteContent()] });
    },
  });
  // No draft yet, but the page believes there is one.
  await withServer({
    portfolio: true,
    storeResults: { get: withPhotos },
    run: async (url, { calls }) => {
      const response = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: draftAt, content: websiteContent() });
      assert.equal(response.status, 409);
      assert.deepEqual(writes(calls), []);
    },
  });
  // The database is the last word: lost race, refused, invalid.
  for (const [result, status] of [
    [{ data: null, error: null }, 409],
    [{ data: null, error: { code: '42501' } }, 403],
    [{ data: null, error: { code: '23514' } }, 400],
    [{ data: null, error: { code: 'XX000' } }, 503],
  ]) {
    await withServer({
      portfolio: true,
      storeResults: { get: withPhotos, saveWebsiteDraft: result },
      run: async (url) => {
        const response = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: websiteContent() });
        assert.equal(response.status, status);
      },
    });
  }
});

test('save draft: the Build Journey is stored with the draft; an empty one is not stored', async () => {
  const noNotes = { plan: '', site: '', turnover: '', compare: '' };
  const none = { plan: null, site: null, turnover: null, before: null, after: null, shown: false, notes: noNotes };
  const journey = { ...none, plan: photoB, turnover: photoId, notes: { ...noNotes, plan: 'Drawn with the family.' } };
  const two = websiteContent({ photo_ids: [photoId, photoB] });
  await withServer({
    portfolio: true,
    storeResults: { get: withPhotos, saveWebsiteDraft: { data: draftOf(), error: null } },
    run: async (url, { calls }) => {
      const saved = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: { ...two, journey } });
      assert.equal(saved.status, 200);
      assert.deepEqual(calls.at(-1), { method: 'saveWebsiteDraft', args: [projectId, null, { ...two, journey }] });
      // Nothing chosen: the seven fields are stored, as before the journey existed.
      const empty = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: { ...two, journey: none } });
      assert.equal(empty.status, 200);
      assert.deepEqual(calls.at(-1), { method: 'saveWebsiteDraft', args: [projectId, null, two] });
      // A description is stored trimmed; the earlier shape (the five places alone) is refused.
      const typed = await send(`${url}/${projectId}/website`, 'PUT', {
        expected_updated_at: null,
        content: { ...two, journey: { ...journey, notes: { ...noNotes, plan: '  Drawn with the family.  ' } } },
      });
      assert.equal(typed.status, 200);
      assert.deepEqual(calls.at(-1), { method: 'saveWebsiteDraft', args: [projectId, null, { ...two, journey }] });
      // Switched on with two of the three stages, or with a Before and After pair alone: stored.
      for (const shown of [{ ...journey, shown: true }, { ...none, before: photoB, after: photoId, shown: true }]) {
        const on = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: { ...two, journey: shown } });
        assert.equal(on.status, 200, JSON.stringify(shown));
        assert.deepEqual(calls.at(-1), { method: 'saveWebsiteDraft', args: [projectId, null, { ...two, journey: shown }] });
      }
      const stored = writes(calls).length;
      for (const bad of [
        { plan: photoB, site: null, turnover: photoId, before: null, after: null },
        // Switched on with one stage only, and with half a pair.
        { ...journey, turnover: null, shown: true },
        { ...journey, turnover: null, before: photoId, shown: true },
        { ...journey, notes: { ...noNotes, site: 'x'.repeat(201) } },
      ]) {
        const response = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: { ...two, journey: bad } });
        assert.equal(response.status, 400, JSON.stringify(bad));
        assert.ok((await response.json()).errors.journey);
      }
      assert.equal(writes(calls).length, stored);
      // A journey photo must be one of the chosen photos.
      const before = writes(calls).length;
      const refused = await send(`${url}/${projectId}/website`, 'PUT', {
        expected_updated_at: null,
        content: { ...websiteContent(), journey },
      });
      assert.equal(refused.status, 400);
      assert.ok((await refused.json()).errors.journey);
      assert.equal(writes(calls).length, before);
    },
  });
  // A database that does not have the field yet refuses it: a plain hint.
  await withServer({
    portfolio: true,
    storeResults: { get: withPhotos, saveWebsiteDraft: { data: null, error: { code: '23514' } } },
    run: async (url) => {
      const response = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: { ...two, journey } });
      assert.equal(response.status, 400);
      const body = await response.json();
      assert.equal(body.code, 'JOURNEY_NOT_READY');
      assert.match(body.message, /Build Journey/);
    },
  });
});

test('publish: administrators only; a project editor cannot publish', async () => {
  for (const options of [{ role: 'staff' }, { role: 'staff', canManageProjects: true }]) {
    await withServer({
      ...options,
      portfolio: true,
      storeResults: { get: withPhotos, website: siteOf(draftOf()) },
      run: async (url, { calls, published }) => {
        const base = `${url}/${projectId}/website`;
        assert.equal((await send(`${base}/publish`, 'POST', { expected_updated_at: draftAt })).status, 403);
        assert.equal((await send(`${base}/unpublish`, 'POST', undefined)).status, 403);
        assert.deepEqual(methodsCalled(calls), []);
        assert.deepEqual(published, []);
      },
    });
  }
});

test('publish: the saved draft goes public under an address made from its title', async () => {
  const publishedRow = { slug: 'sample-house', content: websiteContent(), published_at: updatedAt };
  await withServer({
    portfolio: true,
    storeResults: {
      get: withPhotos,
      website: siteOf(draftOf()),
      publishWebsite: { data: publishedRow, error: null },
    },
    run: async (url, { calls, published }) => {
      const response = await send(`${url}/${projectId}/website/publish`, 'POST', { expected_updated_at: draftAt });
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).data, { draft: draftOf(), published: publishedRow });
      assert.deepEqual(calls.at(-1), { method: 'publishWebsite', args: [projectId, 'sample-house', websiteContent()] });
      assert.deepEqual(published, ['changed']);
    },
  });
  // The address is taken: a number is added.
  await withServer({
    portfolio: true,
    storeResults: {
      get: withPhotos,
      website: siteOf(draftOf()),
      publishWebsite: [
        { data: null, error: { code: '23505' } },
        { data: null, error: { code: '23505' } },
        { data: { ...publishedRow, slug: 'sample-house-3' }, error: null },
      ],
    },
    run: async (url, { calls }) => {
      const response = await send(`${url}/${projectId}/website/publish`, 'POST', { expected_updated_at: draftAt });
      assert.equal(response.status, 200);
      assert.deepEqual(
        calls.filter((call) => call.method === 'publishWebsite').map((call) => call.args[1]),
        ['sample-house', 'sample-house-2', 'sample-house-3'],
      );
    },
  });
  // Already public: the copy is replaced and keeps its address.
  await withServer({
    portfolio: true,
    storeResults: {
      get: withPhotos,
      website: siteOf(draftOf(websiteContent({ title: 'A new title' })), publishedRow),
    },
    run: async (url, { calls, published }) => {
      const response = await send(`${url}/${projectId}/website/publish`, 'POST', { expected_updated_at: draftAt });
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1), {
        method: 'publishWebsite',
        args: [projectId, null, websiteContent({ title: 'A new title' })],
      });
      assert.deepEqual(published, ['changed']);
    },
  });
});

test('publish: refused when nothing is saved, when it is not ready, or when the draft changed', async () => {
  const attempt = async (storeResults, body = { expected_updated_at: draftAt }) => withServer({
    portfolio: true,
    storeResults: { get: withPhotos, ...storeResults },
    run: async (url, { calls, published }) => {
      const response = await send(`${url}/${projectId}/website/publish`, 'POST', body);
      return { status: response.status, body: await response.json(), wrote: writes(calls), published };
    },
  });
  for (const body of [{}, { expected_updated_at: null }, { expected_updated_at: draftAt, slug: 'mine' }, { expected_updated_at: draftAt, content: websiteContent() }]) {
    const bad = await attempt({ website: siteOf(draftOf()) }, body);
    assert.equal(bad.status, 400, JSON.stringify(body));
    assert.deepEqual(bad.wrote, []);
  }
  const noDraft = await attempt({});
  assert.equal(noDraft.status, 400);
  assert.deepEqual(noDraft.wrote, []);

  const stale = await attempt({ website: siteOf(draftOf()) }, { expected_updated_at: updatedAt });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'WEBSITE_CHANGED');
  assert.deepEqual(stale.wrote, []);

  for (const [content, field] of [
    [websiteContent({ title: '' }), 'title'],
    [websiteContent({ photo_ids: [], cover_photo_id: null }), 'photo_ids'],
    // A chosen photo that is no longer part of the project.
    [websiteContent({ photo_ids: ['20000000-0000-4000-8000-0000000000ff'], cover_photo_id: '20000000-0000-4000-8000-0000000000ff' }), 'photo_ids'],
  ]) {
    const notReady = await attempt({ website: siteOf(draftOf(content)) });
    assert.equal(notReady.status, 400, field);
    assert.equal(notReady.body.code, 'WEBSITE_NOT_READY');
    assert.ok(notReady.body.errors[field], field);
    assert.deepEqual(notReady.wrote, []);
    assert.deepEqual(notReady.published, []);
  }

  // What the database can still refuse. Nothing is announced as published.
  for (const [error, status, code] of [
    [{ code: 'BWPDR' }, 409, 'WEBSITE_CHANGED'],
    [{ code: 'BWPRQ' }, 400, 'WEBSITE_NOT_READY'],
    [{ code: '42501' }, 403, undefined],
    [{ code: 'XX000' }, 503, undefined],
  ]) {
    const refused = await attempt({ website: siteOf(draftOf()), publishWebsite: { data: null, error } });
    assert.equal(refused.status, status, error.code);
    assert.equal(refused.body.code, code, error.code);
    assert.deepEqual(refused.published, [], error.code);
  }
  // Eight addresses taken: it stops, and nothing is public.
  const taken = await attempt({ website: siteOf(draftOf()), publishWebsite: { data: null, error: { code: '23505' } } });
  assert.equal(taken.status, 409);
  assert.equal(taken.wrote.length, 8);
  assert.deepEqual(taken.published, []);
});

test('unpublish: an administrator takes the project off the website; nothing else is touched', async () => {
  await withServer({
    portfolio: true,
    run: async (url, { calls, published, photoStore }) => {
      const response = await send(`${url}/${projectId}/website/unpublish`, 'POST', undefined);
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).data, { published: null, was_published: true });
      assert.deepEqual(methodsCalled(calls), ['unpublishWebsite']);
      assert.deepEqual(calls.at(-1).args, [projectId]);
      assert.deepEqual(published, ['changed']);
      assert.deepEqual(photoStore.calls, [], 'no photo file is removed');
    },
  });
  for (const [error, status] of [[{ code: '42501' }, 403], [{ code: 'XX000' }, 503]]) {
    await withServer({
      portfolio: true,
      storeResults: { unpublishWebsite: { data: null, error } },
      run: async (url, { published }) => {
        assert.equal((await send(`${url}/${projectId}/website/unpublish`, 'POST', undefined)).status, status);
        assert.deepEqual(published, []);
      },
    });
  }
});

test('a photo that is on the website cannot be removed, and its file stays', async () => {
  await withServer({
    portfolio: true,
    storeResults: { removePhoto: { data: null, error: { code: 'BWPUB' } } },
    run: async (url, { photoStore }) => {
      const response = await fetch(`${url}/${projectId}/photos/${photoId}`, { method: 'DELETE', headers: auth });
      assert.equal(response.status, 409);
      const body = await response.json();
      assert.equal(body.code, 'PHOTO_ON_WEBSITE');
      assert.match(body.message, /shown on the website/);
      assert.deepEqual(photoStore.calls, []);
    },
  });
});

// ---- Films ----

const filmContent = (seconds = 64) => websiteContent({ video: { id: filmId, seconds } });
const uploadFilm = (url, body = mp4, type = 'video/mp4') => fetch(`${url}/${projectId}/films`, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': type },
  body,
});

test('film upload: project editors only, on the website side only, cleaned and listed with its length', async () => {
  // The website side switched off: nothing.
  await withServer({
    run: async (url, { calls, filmStore }) => {
      assert.equal((await uploadFilm(url)).status, 503);
      assert.deepEqual(methodsCalled(calls), []);
      assert.deepEqual(filmStore.calls, []);
    },
  });
  // View-only staff: refused before anything is read or stored.
  await withServer({
    portfolio: true,
    role: 'staff',
    run: async (url, { calls, filmStore }) => {
      assert.equal((await uploadFilm(url)).status, 403);
      assert.deepEqual(methodsCalled(calls), []);
      assert.deepEqual(filmStore.calls, []);
    },
  });
  await withServer({
    portfolio: true,
    role: 'staff',
    canManageProjects: true,
    run: async (url, { calls, filmStore }) => {
      // Not a video type, an empty body: refused before the store.
      assert.equal((await uploadFilm(url, Buffer.from('x'), 'image/jpeg')).status, 415);
      assert.equal((await uploadFilm(url, Buffer.alloc(0))).status, 415);
      assert.deepEqual(filmStore.calls, []);
      const response = await uploadFilm(url);
      assert.equal(response.status, 201);
      assert.equal((await response.json()).data.id, filmId);
      assert.deepEqual(filmStore.calls, [['save', mp4.length]]);
      // The length is kept in whole seconds.
      assert.deepEqual(calls.find((call) => call.method === 'addFilm').args, [{
        id: filmId, projectId, width: 1080, height: 608, seconds: 64, bytes: 60,
      }]);
    },
  });
});

test('film upload: limits, refusals and a database without the film list', async () => {
  // At most ten films per project.
  await withServer({
    portfolio: true,
    storeResults: { filmCount: { data: 10, error: null } },
    run: async (url, { filmStore }) => {
      assert.equal((await uploadFilm(url)).status, 409);
      assert.deepEqual(filmStore.calls, []);
    },
  });
  // A database without the script (no film list): a plain hint, nothing stored.
  for (const code of ['42P01', 'PGRST205']) {
    await withServer({
      portfolio: true,
      storeResults: { filmCount: { data: null, error: { code } } },
      run: async (url, { filmStore, logs }) => {
        const response = await uploadFilm(url);
        assert.equal(response.status, 400);
        assert.equal((await response.json()).code, 'FILM_NOT_READY');
        assert.deepEqual(filmStore.calls, []);
        assert.deepEqual(logs, []);
      },
    });
  }
  // No such project.
  await withServer({
    portfolio: true,
    storeResults: { get: { data: null, error: null } },
    run: async (url, { filmStore }) => {
      assert.equal((await uploadFilm(url)).status, 404);
      assert.deepEqual(filmStore.calls, []);
    },
  });
  // What the cleaning refuses, in plain words.
  for (const [code, status] of [['VIDEO_TOO_LONG', 400], ['VIDEO_INVALID', 400], ['VIDEO_BUSY', 409], ['VIDEO_TOOL_MISSING', 503], ['VIDEO_STORAGE', 503]]) {
    await withServer({
      portfolio: true,
      filmStore: createFilmStore({ saveError: new WebsiteVideoError(code, 'x') }),
      run: async (url, { calls }) => {
        const response = await uploadFilm(url);
        assert.equal(response.status, status, code);
        assert.equal(calls.some((call) => call.method === 'addFilm'), false);
      },
    });
  }
  // The database refuses the record: the stored file is taken away again.
  for (const [code, status] of [['42501', 403], ['23503', 404], ['XX000', 503], ['PGRST205', 400]]) {
    await withServer({
      portfolio: true,
      storeResults: { addFilm: { data: null, error: { code } } },
      run: async (url, { filmStore }) => {
        assert.equal((await uploadFilm(url)).status, status, code);
        assert.deepEqual(filmStore.calls, [['save', mp4.length], ['remove', filmId]]);
      },
    });
  }
  // No film storage at all.
  await withServer({
    portfolio: true,
    filmStore: null,
    run: async (url) => {
      assert.equal((await uploadFilm(url)).status, 503);
    },
  });
});

test('film read: only a film the database lists for this project, for signed-in staff', async () => {
  await withServer({
    portfolio: true,
    role: 'staff',
    run: async (url, { calls, filmStore }) => {
      const film = await fetch(`${url}/${projectId}/films/${filmId}`, { headers: auth });
      assert.equal(film.status, 200);
      assert.equal(film.headers.get('content-type'), 'video/mp4');
      assert.equal(film.headers.get('cache-control'), 'private, no-store');
      assert.deepEqual(Buffer.from(await film.arrayBuffer()), mp4);
      const poster = await fetch(`${url}/${projectId}/films/${filmId}/poster`, { headers: auth });
      assert.equal(poster.status, 200);
      assert.equal(poster.headers.get('content-type'), 'image/jpeg');
      assert.deepEqual(calls.filter((call) => call.method === 'film').map((call) => call.args), [[projectId, filmId], [projectId, filmId]]);
      assert.deepEqual(filmStore.calls, [['read', filmId], ['readPoster', filmId]]);
      assert.equal((await fetch(`${url}/${projectId}/films/not-a-film`, { headers: auth })).status, 404);
      assert.equal((await fetch(`${url}/${projectId}/films/${filmId}`)).status, 401);
    },
  });
  await withServer({
    portfolio: true,
    storeResults: { film: { data: null, error: null } },
    run: async (url, { filmStore }) => {
      assert.equal((await fetch(`${url}/${projectId}/films/${filmId}`, { headers: auth })).status, 404);
      assert.deepEqual(filmStore.calls, []);
    },
  });
});

test('draft save with a film: only a film of this project, with its stored length', async () => {
  await withServer({
    portfolio: true,
    storeResults: { get: withPhotos },
    run: async (url, { calls }) => {
      const saved = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: filmContent() });
      assert.equal(saved.status, 200);
      assert.deepEqual(calls.at(-1), { method: 'saveWebsiteDraft', args: [projectId, null, filmContent()] });
      // A length that is not the stored one.
      const wrong = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: filmContent(65) });
      assert.equal(wrong.status, 400);
      assert.deepEqual(Object.keys((await wrong.json()).errors), ['video']);
    },
  });
  // A film of another project (or none at all).
  await withServer({
    portfolio: true,
    storeResults: { get: withPhotos, film: { data: null, error: null } },
    run: async (url, { calls }) => {
      const response = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: filmContent() });
      assert.equal(response.status, 400);
      assert.deepEqual(Object.keys((await response.json()).errors), ['video']);
      assert.equal(calls.some((call) => call.method === 'saveWebsiteDraft'), false);
    },
  });
  // A database without the film list: a plain hint; the rest can be saved.
  await withServer({
    portfolio: true,
    storeResults: { get: withPhotos, film: { data: null, error: { code: '42P01' } } },
    run: async (url, { calls }) => {
      const response = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: filmContent() });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, 'FILM_NOT_READY');
      assert.equal(calls.some((call) => call.method === 'saveWebsiteDraft'), false);
      const rest = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: websiteContent() });
      assert.equal(rest.status, 200);
    },
  });
  // A database whose draft check does not know films yet.
  await withServer({
    portfolio: true,
    storeResults: { get: withPhotos, saveWebsiteDraft: { data: null, error: { code: '23514' } } },
    run: async (url) => {
      const response = await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: filmContent() });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, 'FILM_NOT_READY');
    },
  });
  // Without a film, the film list is never asked.
  await withServer({
    portfolio: true,
    storeResults: { get: withPhotos },
    run: async (url, { calls }) => {
      assert.equal((await send(`${url}/${projectId}/website`, 'PUT', { expected_updated_at: null, content: websiteContent() })).status, 200);
      assert.equal(calls.some((call) => call.method === 'film'), false);
    },
  });
});

// --- Featured projects: the star beside a project ----------------------
// (the list public.project_website_order of p6_project_order.sql)

const otherId = '10000000-0000-4000-8000-000000000002';
const thirdId = '10000000-0000-4000-8000-000000000003';
const laterAt = '2026-12-27T01:00:00.654321+00:00';
const row = (id, slug) => ({ project_id: id, slug });
const item = (id, name) => ({ id, name, status: 'completed', photo_count: 1 });
// publishedOf is asked by addresses (the featured ones) and by project ids.
function publishedOfBy(rows) {
  return (client, { projectIds = null, slugs = null } = {}) => ({
    data: rows.filter((entry) => (projectIds ? projectIds.includes(entry.project_id) : slugs.includes(entry.slug))),
    error: null,
  });
}
// withServer hands out fixed results; these tests need answers that depend
// on what is asked, so the store method is replaced after it is built.
async function withFeatured({ rows = [], order = { slugs: [], updated_at: laterAt }, storeResults = {}, ...options }, run) {
  await withServer({
    portfolio: true,
    storeResults: { websiteOrder: { data: order, error: null }, publishedOf: publishedOfBy(rows), ...storeResults },
    ...options,
    run,
  });
}

test('featured: the list says who is on the website and who is featured, in the stored order', async () => {
  await withFeatured({
    rows: [row(projectId, 'house'), row(otherId, 'shop')],
    order: { slugs: ['shop', 'gone', 'house', 'shop'], updated_at: laterAt },
    storeResults: {
      list: { data: { items: [item(projectId, 'House'), item(otherId, 'Shop'), item(thirdId, 'Draft only')], total: 3, page: 1, page_size: 20 }, error: null },
    },
  }, async (url, { calls }) => {
    const { data } = await (await fetch(url, { headers: auth })).json();
    assert.deepEqual(data.items.map((entry) => [entry.name, entry.on_website, entry.featured_place]), [
      ['House', true, 2],
      ['Shop', true, 1],
      ['Draft only', false, null],
    ]);
    // "gone" is no longer on the website and "shop" counts once.
    assert.deepEqual(data.featured, { count: 2, limit: 6 });
    assert.equal(calls.find((call) => call.method === 'list').args[0].ids, null);

    const summary = await (await fetch(url + '/summary', { headers: auth })).json();
    assert.equal(summary.data.featured, 2);
    assert.equal(summary.data.total, 0);
  });
});

test('featured: ?featured=1 lists only the featured projects, in their order on the website', async () => {
  await withFeatured({
    rows: [row(projectId, 'house'), row(otherId, 'shop')],
    order: { slugs: ['shop', 'house'], updated_at: laterAt },
    storeResults: {
      list: { data: { items: [item(projectId, 'House'), item(otherId, 'Shop')], total: 2, page: 1, page_size: 20 }, error: null },
    },
  }, async (url, { calls }) => {
    const { data } = await (await fetch(url + '?featured=1&status=completed', { headers: auth })).json();
    assert.deepEqual(data.items.map((entry) => entry.name), ['Shop', 'House']);
    const asked = calls.find((call) => call.method === 'list').args[0];
    assert.deepEqual(asked.ids, [otherId, projectId]);
    assert.equal(asked.status, 'completed');
    assert.equal(Object.hasOwn(asked, 'featured'), false);
    for (const bad of ['featured=0', 'featured=true', 'featured=', 'featured=1&featured=1']) {
      assert.equal((await fetch(url + '?' + bad, { headers: auth })).status, 400, bad);
    }
  });
});

test('featured: where nothing can be featured the list has no stars and still works', async () => {
  // The website side is off: the order is never asked.
  await withServer({
    run: async (url, { calls }) => {
      const { data } = await (await fetch(url, { headers: auth })).json();
      assert.equal(data.featured, null);
      assert.equal((await (await fetch(url + '/summary', { headers: auth })).json()).data.featured, null);
      assert.equal((await (await fetch(url + '?featured=1', { headers: auth })).json()).data.total, 0);
      assert.equal(calls.some((call) => ['websiteOrder', 'publishedOf'].includes(call.method)), false);
    },
  });
  // A database without the order table.
  for (const code of ['42P01', 'PGRST205']) {
    await withFeatured({
      storeResults: {
        websiteOrder: { data: null, error: { code } },
        list: { data: { items: [item(projectId, 'House')], total: 1, page: 1, page_size: 20 }, error: null },
      },
    }, async (url, { logs }) => {
      const { data } = await (await fetch(url, { headers: auth })).json();
      assert.equal(data.featured, null);
      assert.equal(Object.hasOwn(data.items[0], 'on_website'), false);
      assert.equal(logs.length, 0);
    });
  }
  // The order cannot be read right now: the list is shown without stars,
  // the featured filter says so, and the log line holds a code only.
  await withFeatured({ storeResults: { websiteOrder: { data: null, error: { code: '57014' } } } }, async (url, { logs }) => {
    const response = await fetch(url, { headers: auth });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.featured, null);
    assert.equal((await fetch(url + '?featured=1', { headers: auth })).status, 503);
    assert.equal((await (await fetch(url + '/summary', { headers: auth })).json()).data.featured, null);
    assert.equal(logs.length, 3);
    assert.deepEqual(Object.keys(logs[0][1]), ['code']);
  });
});

test('featured: switched off with the website side, for administrators only, never without a login', async () => {
  const target = (url) => url + '/' + projectId + '/featured';
  await withServer({
    run: async (url, { calls }) => {
      assert.equal((await send(target(url), 'PUT', { featured: true })).status, 503);
      assert.deepEqual(methodsCalled(calls), []);
    },
  });
  for (const canManageProjects of [false, true]) {
    await withFeatured({ rows: [row(projectId, 'house')], role: 'staff', canManageProjects }, async (url, { calls, published }) => {
      assert.equal((await send(target(url), 'PUT', { featured: true })).status, 403);
      assert.deepEqual(methodsCalled(calls), []);
      assert.deepEqual(published, []);
    });
  }
  await withFeatured({}, async (url, { calls }) => {
    assert.equal((await fetch(target(url), { method: 'PUT' })).status, 401);
    assert.equal((await send(url + '/not-a-project/featured', 'PUT', { featured: true })).status, 404);
    for (const body of [{}, { featured: 'yes' }, { featured: 1 }, { featured: true, place: 1 }, [true], { slug: 'house' }]) {
      assert.equal((await send(target(url), 'PUT', body)).status, 400, JSON.stringify(body));
    }
    assert.deepEqual(methodsCalled(calls), []);
  });
});

test('featured: a star puts the project after the featured ones and refreshes the public list', async () => {
  await withFeatured({
    rows: [row(projectId, 'house'), row(otherId, 'shop')],
    order: { slugs: ['shop', 'gone'], updated_at: laterAt },
  }, async (url, { calls, published }) => {
    const response = await send(url + '/' + projectId + '/featured', 'PUT', { featured: true });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, { featured: true, place: 2, count: 2, limit: 6 });
    // Saved against the version that was read, without the address that left the website.
    assert.deepEqual(calls.find((call) => call.method === 'saveWebsiteOrder').args, [laterAt, ['shop', 'house']]);
    assert.deepEqual(published, ['changed']);
  });
});

test('featured: taking the star off removes only that project', async () => {
  await withFeatured({
    rows: [row(projectId, 'house'), row(otherId, 'shop'), row(thirdId, 'cafe')],
    order: { slugs: ['shop', 'house', 'cafe'], updated_at: laterAt },
  }, async (url, { calls, published }) => {
    const response = await send(url + '/' + projectId + '/featured', 'PUT', { featured: false });
    assert.deepEqual((await response.json()).data, { featured: false, place: null, count: 2, limit: 6 });
    assert.deepEqual(calls.find((call) => call.method === 'saveWebsiteOrder').args, [laterAt, ['shop', 'cafe']]);
    assert.deepEqual(published, ['changed']);
  });
});

test('featured: asking for what already is saves nothing', async () => {
  await withFeatured({
    rows: [row(projectId, 'house'), row(otherId, 'shop')],
    order: { slugs: ['house'], updated_at: laterAt },
  }, async (url, { calls, published }) => {
    const on = await send(url + '/' + projectId + '/featured', 'PUT', { featured: true });
    assert.deepEqual((await on.json()).data, { featured: true, place: 1, count: 1, limit: 6 });
    const off = await send(url + '/' + otherId + '/featured', 'PUT', { featured: false });
    assert.deepEqual((await off.json()).data, { featured: false, place: null, count: 1, limit: 6 });
    assert.equal(calls.some((call) => call.method === 'saveWebsiteOrder'), false);
    assert.deepEqual(published, []);
  });
});

test('featured: a project that is not on the website, and a full set of featured projects, are refused', async () => {
  const six = ['a', 'b', 'c', 'd', 'e', 'f'];
  const rows = [row(projectId, 'house'), ...six.map((slug, index) => row('30000000-0000-4000-8000-00000000000' + index, slug))];
  await withFeatured({ rows, order: { slugs: six, updated_at: laterAt } }, async (url, { calls, published }) => {
    const full = await send(url + '/' + projectId + '/featured', 'PUT', { featured: true });
    assert.equal(full.status, 409);
    const body = await full.json();
    assert.equal(body.code, 'FEATURED_FULL');
    assert.match(body.message, /^6 projects are featured already/);
    const missing = await send(url + '/' + thirdId + '/featured', 'PUT', { featured: true });
    assert.equal(missing.status, 409);
    assert.equal((await missing.json()).code, 'NOT_ON_WEBSITE');
    // A star can still be taken off while the set is full.
    assert.equal((await send(url + '/' + rows[1].project_id + '/featured', 'PUT', { featured: false })).status, 200);
    assert.equal(calls.filter((call) => call.method === 'saveWebsiteOrder').length, 1);
    assert.deepEqual(published, ['changed']);
  });
});

test('featured: what the database answers', async () => {
  for (const [storeResults, status, code, logged] of [
    [{ saveWebsiteOrder: { data: null, error: null } }, 409, 'FEATURED_CHANGED', 0],
    [{ saveWebsiteOrder: { data: null, error: { code: 'BWORD' } } }, 409, 'FEATURED_CHANGED', 0],
    [{ saveWebsiteOrder: { data: null, error: { code: 'PGRST205' } } }, 400, 'ORDER_NOT_READY', 0],
    [{ saveWebsiteOrder: { data: null, error: { code: '42501' } } }, 403, undefined, 0],
    [{ saveWebsiteOrder: { data: null, error: { code: 'XX000' } } }, 503, undefined, 1],
    [{ websiteOrder: { data: null, error: { code: '42P01' } } }, 400, 'ORDER_NOT_READY', 0],
    [{ websiteOrder: { data: null, error: { code: '57014' } } }, 503, undefined, 1],
    [{ publishedOf: { data: null, error: { code: 'XX000' } } }, 503, undefined, 1],
  ]) {
    await withFeatured({ rows: [row(projectId, 'house')], storeResults }, async (url, { published, logs }) => {
      const response = await send(url + '/' + projectId + '/featured', 'PUT', { featured: true });
      assert.equal(response.status, status, JSON.stringify(storeResults));
      const body = await response.json();
      assert.equal(body.success, false);
      assert.equal(body.code, code);
      assert.deepEqual(published, [], 'nothing public changed');
      assert.equal(logs.length, logged);
      for (const line of logs) assert.deepEqual(Object.keys(line[1]), ['code']);
    });
  }
});

test('the Website order page is gone: its address is no longer a route of its own', async () => {
  await withFeatured({}, async (url, { calls }) => {
    // "website-order" is read as a project id, which it is not.
    assert.equal((await fetch(url + '/website-order', { headers: auth })).status, 404);
    assert.equal((await send(url + '/website-order', 'PUT', { expected_updated_at: updatedAt, slugs: [] })).status, 404);
    assert.deepEqual(methodsCalled(calls), []);
  });
});
