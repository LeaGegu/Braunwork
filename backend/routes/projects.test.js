import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createProjectsRouter } from './projects.js';
import { WebsitePhotoError } from '../services/websitePhotos.js';

// The Projects routes with a stand-in store (no database). The real store
// and the database rules are checked against a real PostgreSQL through
// PostgREST by tools/projects-sql/stack-check-p1.mjs.

const adminId = '00000000-0000-4000-8000-000000000001';
const staffId = '00000000-0000-4000-8000-000000000002';
const projectId = '10000000-0000-4000-8000-000000000001';
const photoId = '20000000-0000-4000-8000-000000000001';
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
  };
  const store = {};
  for (const method of Object.keys(defaults)) {
    store[method] = async (client, ...args) => {
      assert.equal(client.token, token, 'every database call uses the caller\'s own client');
      calls.push({ method, args });
      return results[method] ?? defaults[method];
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

async function withServer({ enabled = true, role = 'admin', canManageProjects = false, storeResults = {}, photoStore = createPhotoStore(), active = true, run }) {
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
    enabled, store, photoStore, logger: { error: (...args) => logs.push(args) },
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
    return await run(`http://127.0.0.1:${server.address().port}/api/admin/projects`, { calls, logs, photoStore });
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
  assert.deepEqual(await accessOf({ role: 'admin' }), { is_admin: true, can_edit: true });
  assert.deepEqual(await accessOf({ role: 'staff', canManageProjects: true }), { is_admin: false, can_edit: true });
  assert.deepEqual(await accessOf({ role: 'staff' }), { is_admin: false, can_edit: false });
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
        args: [{ search: 'house', status: 'ongoing', type: 'renovation', sort: 'name', page: 2 }],
      });
      for (const bad of ['status=done', 'type=castle', 'sort=random', 'page=0', 'page=abc', `q=${'x'.repeat(101)}`, 'extra=1', 'status=a&status=b']) {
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
