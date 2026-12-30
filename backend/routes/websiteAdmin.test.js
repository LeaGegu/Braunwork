import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createWebsiteAdminRouter } from './websiteAdmin.js';

const adminId = '00000000-0000-4000-8000-000000000001';
const staffId = '00000000-0000-4000-8000-000000000002';
const otherId = '00000000-0000-4000-8000-000000000009';
const versionId = '00000000-0000-4000-8000-0000000000aa';
const token = 'valid-token';
const previewToken = 'p'.repeat(43);
const contact = {
  email: 'braunwork.hcorp@gmail.com',
  instagram_handle: 'braunwork.h',
  location: 'Dasmariñas City, Cavite, Philippines',
  phone_e164: '+639054528100',
};

const storeMethods = [
  'listDocuments', 'getDocument', 'listVersions', 'getVersion', 'saveDraft',
  'restoreVersion', 'discardDraft', 'openPreview', 'publish', 'lookupCreators',
];
const defaultResults = {
  listDocuments: { data: [], error: null },
  getDocument: { data: { doc_key: 'footer' }, error: null },
  listVersions: { data: [], error: null },
  getVersion: { data: { version_id: versionId, created_by: null }, error: null },
  lookupCreators: { data: [], error: null },
};

function createStore(results = {}) {
  const calls = [];
  const store = {};
  for (const method of storeMethods) {
    store[method] = async (args) => {
      calls.push({ method, args });
      return results[method] ?? defaultResults[method] ?? { data: { ok: true }, error: null };
    };
  }
  return { store, calls };
}

async function withServer({
  enabled = true,
  role = 'admin',
  userId = role === 'admin' ? adminId : staffId,
  canManageWebsite = false,
  accessResult,
  storeResults,
  photoStore,
  routerOptions = {},
  run,
}) {
  const { store, calls } = createStore(storeResults);
  const logs = [];
  const logger = { error: (...args) => logs.push(args) };
  const authCalls = [];
  const app = express();
  app.locals.supabase = {
    auth: {
      async getUser(receivedToken) {
        authCalls.push('getUser');
        return receivedToken === token
          ? { data: { user: { id: userId } }, error: null }
          : { data: { user: null }, error: { message: 'bad token' } };
      },
    },
  };
  app.locals.createAuthenticatedSupabaseClient = (receivedToken) => {
    assert.equal(receivedToken, token);
    return {
      from(table) {
        assert.equal(table, 'staff_profiles');
        let fields;
        const filters = [];
        return {
          select(selected) {
            fields = selected;
            return this;
          },
          eq(field, value) {
            filters.push([field, value]);
            return this;
          },
          async maybeSingle() {
            if (fields === 'can_manage_website') {
              authCalls.push('websiteAccess');
              assert.deepEqual(filters, [['id', userId]]);
              return accessResult ?? {
                data: { can_manage_website: canManageWebsite },
                error: null,
              };
            }
            authCalls.push('profile');
            return {
              data: {
                id: userId, full_name: 'User', role, can_manage_inquiries: false, is_active: true,
              },
              error: null,
            };
          },
        };
      },
    };
  };
  app.use('/api/admin/website', createWebsiteAdminRouter({ enabled, store: enabled ? store : undefined, photoStore, logger, ...routerOptions }));
  app.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
      return res.status(400).json({ success: false, message: 'Bad body.' });
    }
    return next(error);
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  try {
    return await run(`http://127.0.0.1:${port}/api/admin/website`, { calls, logs, authCalls });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

const auth = { Authorization: `Bearer ${token}` };

function send(url, method, body) {
  return fetch(url, {
    method,
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('switched off: every route answers 503 without authentication or database calls', async () => {
  await withServer({
    enabled: false,
    run: async (url, { calls, authCalls }) => {
      for (const [path, method] of [['/access', 'GET'], ['/documents', 'GET'], ['/documents/contact/draft', 'PUT']]) {
        const response = await fetch(`${url}${path}`, { method, headers: auth });
        assert.equal(response.status, 503);
        assert.equal((await response.json()).code, 'WEBSITE_CMS_DISABLED');
      }
      assert.deepEqual(calls, []);
      assert.deepEqual(authCalls, []);
    },
  });
});

test('requires a valid session', async () => {
  await withServer({
    run: async (url, { calls }) => {
      assert.equal((await fetch(`${url}/documents`)).status, 401);
      assert.equal((await fetch(`${url}/documents`, { headers: { Authorization: 'Bearer wrong' } })).status, 401);
      assert.deepEqual(calls, []);
    },
  });
});

test('responses are never cached', async () => {
  await withServer({
    run: async (url) => {
      const response = await fetch(`${url}/documents`, { headers: auth });
      assert.equal(response.headers.get('cache-control'), 'no-store');
    },
  });
});

test('access endpoint reports what the signed-in user may do', async () => {
  const cases = [
    [{ role: 'admin' }, { is_admin: true, can_edit: true }],
    [{ role: 'staff', canManageWebsite: true }, { is_admin: false, can_edit: true }],
    [{ role: 'staff', canManageWebsite: false }, { is_admin: false, can_edit: false }],
  ];
  for (const [options, expected] of cases) {
    await withServer({
      ...options,
      run: async (url) => {
        const response = await fetch(`${url}/access`, { headers: auth });
        assert.equal(response.status, 200);
        assert.deepEqual((await response.json()).data, expected);
      },
    });
  }
});

test('a failed website-access lookup fails closed with 503 and a code-only log', async () => {
  await withServer({
    role: 'staff',
    accessResult: { data: null, error: { code: '42703', message: 'column does not exist' } },
    run: async (url, { calls, logs }) => {
      const response = await fetch(`${url}/documents`, { headers: auth });
      assert.equal(response.status, 503);
      assert.deepEqual(calls, []);
      assert.deepEqual(logs, [['Website access lookup failed.', { code: '42703' }]]);
    },
  });
});

test('staff without website access are refused before any database call', async () => {
  await withServer({
    role: 'staff',
    canManageWebsite: false,
    run: async (url, { calls }) => {
      assert.equal((await fetch(`${url}/documents`, { headers: auth })).status, 403);
      assert.equal((await send(`${url}/documents/contact/draft`, 'PUT', {
        expected_revision: 0, content: contact,
      })).status, 403);
      assert.deepEqual(calls, []);
    },
  });
});

test('staff with website access can read, save and discard, with themselves as actor', async () => {
  await withServer({
    role: 'staff',
    canManageWebsite: true,
    run: async (url, { calls }) => {
      assert.equal((await fetch(`${url}/documents`, { headers: auth })).status, 200);
      assert.equal((await fetch(`${url}/documents/footer`, { headers: auth })).status, 200);
      assert.equal((await fetch(`${url}/documents/footer/versions?limit=5&before=${versionId}`, { headers: auth })).status, 200);
      assert.equal((await fetch(`${url}/versions/${versionId}`, { headers: auth })).status, 200);
      assert.equal((await send(`${url}/documents/contact/draft`, 'PUT', {
        expected_revision: 2, content: contact,
      })).status, 200);
      assert.equal((await send(`${url}/documents/contact/discard`, 'POST', { expected_revision: 3 })).status, 200);

      assert.deepEqual(calls, [
        { method: 'listDocuments', args: { actorId: staffId } },
        { method: 'getDocument', args: { actorId: staffId, docKey: 'footer' } },
        { method: 'listVersions', args: { actorId: staffId, docKey: 'footer', limit: 5, before: versionId } },
        { method: 'getVersion', args: { actorId: staffId, versionId } },
        {
          method: 'saveDraft',
          args: { actorId: staffId, docKey: 'contact', expectedRevision: 2, content: contact, confirmFields: [] },
        },
        { method: 'discardDraft', args: { actorId: staffId, docKey: 'contact', expectedRevision: 3 } },
      ]);
    },
  });
});

test('staff with website access cannot confirm fields, restore, preview or publish', async () => {
  await withServer({
    role: 'staff',
    canManageWebsite: true,
    run: async (url, { calls }) => {
      const confirm = await send(`${url}/documents/contact/draft`, 'PUT', {
        expected_revision: 0, content: contact, confirm_fields: ['email'],
      });
      assert.equal(confirm.status, 403);
      assert.equal((await confirm.json()).message, 'Only an admin can confirm fields.');
      assert.equal((await send(`${url}/documents/contact/restore`, 'POST', {
        expected_revision: 0, version_id: versionId,
      })).status, 403);
      assert.equal((await send(`${url}/documents/contact/preview`, 'POST', { expected_revision: 0 })).status, 403);
      assert.equal((await send(`${url}/documents/contact/publish`, 'POST', { preview_token: previewToken })).status, 403);
      assert.deepEqual(calls, []);
    },
  });
});

test('admins can confirm, restore, preview and publish', async () => {
  const preview = {
    doc_key: 'contact', preview_token: previewToken, expires_at: '2026-12-01T00:30:00+00:00',
    version_id: versionId, draft_revision: 4,
  };
  await withServer({
    storeResults: { openPreview: { data: preview, error: null } },
    run: async (url, { calls, logs }) => {
      assert.equal((await send(`${url}/documents/contact/draft`, 'PUT', {
        expected_revision: 0, content: contact, confirm_fields: ['phone_e164', 'email'],
      })).status, 200);
      assert.equal((await send(`${url}/documents/contact/restore`, 'POST', {
        expected_revision: 1, version_id: versionId,
      })).status, 200);
      const previewResponse = await send(`${url}/documents/contact/preview`, 'POST', { expected_revision: 4 });
      assert.equal(previewResponse.status, 200);
      assert.deepEqual((await previewResponse.json()).data, preview);
      assert.equal((await send(`${url}/documents/contact/publish`, 'POST', { preview_token: previewToken })).status, 200);

      assert.deepEqual(calls.map((call) => call.method), ['saveDraft', 'restoreVersion', 'openPreview', 'publish']);
      assert.deepEqual(calls[0].args.confirmFields, ['email', 'phone_e164']);
      assert.deepEqual(calls[1].args, {
        actorId: adminId, docKey: 'contact', sourceVersionId: versionId, expectedRevision: 1,
      });
      assert.deepEqual(calls[3].args, { actorId: adminId, docKey: 'contact', previewToken });
      assert.deepEqual(logs, []);
    },
  });
});

test('ignores client-supplied actors and refuses client-supplied request IDs', async () => {
  await withServer({
    run: async (url, { calls }) => {
      assert.equal((await send(`${url}/documents/contact/draft`, 'PUT', {
        expected_revision: 0, content: contact, request_id: versionId,
      })).status, 400);
      assert.equal((await send(`${url}/documents/contact/discard`, 'POST', {
        expected_revision: 0, actor_id: otherId,
      })).status, 400);
      assert.equal((await send(`${url}/documents/contact/publish`, 'POST', {
        preview_token: previewToken, request_id: versionId,
      })).status, 400);
      assert.deepEqual(calls, []);
    },
  });
});

test('rejects invalid input before calling the database', async () => {
  await withServer({
    run: async (url, { calls }) => {
      const badRequests = [
        [`${url}/documents/contact/draft`, 'PUT', { expected_revision: -1, content: contact }],
        [`${url}/documents/contact/draft`, 'PUT', { expected_revision: '0', content: contact }],
        [`${url}/documents/contact/draft`, 'PUT', { expected_revision: 0, content: { ...contact, email: 'bad' } }],
        [`${url}/documents/footer/draft`, 'PUT', { expected_revision: 0, content: contact }],
        [`${url}/documents/contact/draft`, 'PUT', { expected_revision: 0, content: contact, confirm_fields: ['email', 'email'] }],
        [`${url}/documents/contact/draft`, 'PUT', { expected_revision: 0, content: contact, confirm_fields: ['company_name'] }],
        [`${url}/documents/contact/discard`, 'POST', {}],
        [`${url}/documents/contact/restore`, 'POST', { expected_revision: 0, version_id: 'not-a-uuid' }],
        [`${url}/documents/contact/preview`, 'POST', { expected_revision: null }],
        [`${url}/documents/contact/publish`, 'POST', { preview_token: 'short' }],
        [`${url}/documents/contact/publish`, 'POST', { preview_token: `${'a'.repeat(42)}=` }],
      ];
      for (const [target, method, body] of badRequests) {
        const response = await send(target, method, body);
        assert.equal(response.status, 400, `${method} ${target} ${JSON.stringify(body)}`);
      }
      for (const query of ['limit=0', 'limit=51', 'limit=abc', 'before=nope', 'other=1']) {
        assert.equal((await fetch(`${url}/documents/contact/versions?${query}`, { headers: auth })).status, 400, query);
      }
      assert.equal((await fetch(`${url}/versions/not-a-uuid`, { headers: auth })).status, 400);
      assert.equal((await fetch(`${url}/documents/blog`, { headers: auth })).status, 404);
      assert.equal((await send(`${url}/documents/blog/draft`, 'PUT', { expected_revision: 0, content: contact })).status, 404);
      assert.deepEqual(calls, []);
    },
  });
});

test('maps database refusals to safe responses without logging expected ones', async () => {
  const cases = [
    [{ code: 'BW409', message: 'Changed meanwhile.' }, 409],
    [{ code: 'BW410', message: 'Preview invalid.' }, 410],
    [{ code: '42501', message: 'Not allowed.' }, 403],
    [{ code: '22023', message: 'Nothing to save.' }, 400],
    [{ code: '22023', message: 'Version not found.' }, 404],
  ];
  for (const [error, status] of cases) {
    await withServer({
      storeResults: { saveDraft: { data: null, error } },
      run: async (url, { logs }) => {
        const response = await send(`${url}/documents/contact/draft`, 'PUT', { expected_revision: 0, content: contact });
        assert.equal(response.status, status, error.code);
        assert.deepEqual(logs, []);
      },
    });
  }
});

test('internal database errors return a generic 503 and log the code only', async () => {
  await withServer({
    storeResults: { getDocument: { data: null, error: { code: 'BWAUD', message: 'Website operation incomplete.' } } },
    run: async (url, { logs }) => {
      const response = await fetch(`${url}/documents/contact`, { headers: auth });
      assert.equal(response.status, 503);
      const body = await response.json();
      assert.equal(body.message, 'Unable to complete the website action right now.');
      assert.doesNotMatch(JSON.stringify(body), /incomplete/);
      assert.deepEqual(logs, [['Website document read failed.', { code: 'BWAUD' }]]);
    },
  });
});

test('an unknown outcome on a change tells the user to reload, and nothing is retried', async () => {
  await withServer({
    storeResults: { publish: { data: null, error: { code: '', message: '' } } },
    run: async (url, { calls, logs }) => {
      const response = await send(`${url}/documents/contact/publish`, 'POST', { preview_token: previewToken });
      assert.equal(response.status, 503);
      assert.match((await response.json()).message, /unknown\. Reload/);
      assert.equal(calls.length, 1);
      assert.deepEqual(logs, [['Website publish failed.', { code: 'unknown' }]]);
      assert.doesNotMatch(JSON.stringify(logs), new RegExp(previewToken));
    },
  });
});

test('an invalid successful result is treated as a failure', async () => {
  await withServer({
    storeResults: { listDocuments: { data: 'unexpected', error: null } },
    run: async (url) => {
      assert.equal((await fetch(`${url}/documents`, { headers: auth })).status, 503);
    },
  });
});

// ---- D8-1: version creators (BE-D8-1 to BE-D8-7, BE-D8-13) ----

const creatorAdmin = '00000000-0000-4000-8000-0000000000c1';
const creatorStaff = '00000000-0000-4000-8000-0000000000c2';
const creatorGone = '00000000-0000-4000-8000-0000000000c3';

function versionItem(id, createdBy, extra = {}) {
  return {
    version_id: id,
    source: createdBy === null ? 'seed' : 'draft',
    restored_from: null,
    created_by: createdBy,
    created_at: '2026-11-30T00:00:00+00:00',
    changed_fields: [],
    confirmed_fields: [],
    unconfirmed_fields: ['email'],
    is_draft: false,
    is_published: false,
    ...extra,
  };
}

function historyFor(viewerId) {
  return [
    versionItem('00000000-0000-4000-8000-0000000000d1', null),
    versionItem('00000000-0000-4000-8000-0000000000d2', viewerId),
    versionItem('00000000-0000-4000-8000-0000000000d3', creatorAdmin),
    versionItem('00000000-0000-4000-8000-0000000000d4', creatorStaff),
    versionItem('00000000-0000-4000-8000-0000000000d5', creatorGone, { unexpected_field: 'x' }),
  ];
}

function lookupRows(viewerId, viewerRole) {
  return {
    data: [
      { id: creatorStaff, full_name: 'Sam Staff', role: 'staff' },
      { id: viewerId, full_name: 'Viewer Name', role: viewerRole },
      { id: creatorAdmin, full_name: 'Ana Admin', role: 'admin' },
    ],
    error: null,
  };
}

const listKeys = [
  'changed_fields', 'confirmed_fields', 'created_at', 'created_by_label', 'is_draft',
  'is_published', 'restored_from', 'source', 'unconfirmed_fields', 'version_id',
];

test('BE-D8-1: admins see creator names, creator IDs and labels', async () => {
  await withServer({
    storeResults: {
      listVersions: { data: historyFor(adminId), error: null },
      lookupCreators: lookupRows(adminId, 'admin'),
    },
    run: async (url, { calls, logs }) => {
      const response = await fetch(`${url}/documents/contact/versions`, { headers: auth });
      assert.equal(response.status, 200);
      const items = (await response.json()).data;
      assert.deepEqual(
        items.map(({ created_by: id, created_by_name: name, created_by_label: label }) => [id, name, label]),
        [
          [null, null, 'Initial content'],
          [adminId, 'Viewer Name', 'You'],
          [creatorAdmin, 'Ana Admin', 'Admin'],
          [creatorStaff, 'Sam Staff', 'Staff'],
          [creatorGone, null, 'Former team member'],
        ],
      );
      for (const item of items) {
        assert.deepEqual(Object.keys(item).sort(), [...listKeys, 'created_by', 'created_by_name'].sort());
      }
      const lookup = calls.find((call) => call.method === 'lookupCreators');
      assert.deepEqual(lookup.args, {
        ids: [adminId, creatorAdmin, creatorStaff, creatorGone].sort(),
        includeNames: true,
      });
      assert.deepEqual(logs, []);
    },
  });
});

test('BE-D8-2 and BE-D8-13: staff see labels only, and their lookup asks for id and role only', async () => {
  await withServer({
    role: 'staff',
    canManageWebsite: true,
    storeResults: {
      listVersions: { data: historyFor(staffId), error: null },
      lookupCreators: lookupRows(staffId, 'staff'),
    },
    run: async (url, { calls }) => {
      const items = (await (await fetch(`${url}/documents/contact/versions`, { headers: auth })).json()).data;
      assert.deepEqual(items.map((item) => item.created_by_label), [
        'Initial content', 'You', 'Admin', 'Staff', 'Former team member',
      ]);
      for (const item of items) {
        assert.deepEqual(Object.keys(item).sort(), listKeys);
      }
      const body = JSON.stringify(items);
      assert.doesNotMatch(body, /Sam Staff|Ana Admin|Viewer Name/);
      assert.doesNotMatch(body, new RegExp(`${creatorAdmin}|${creatorStaff}|${creatorGone}|${staffId}`));
      assert.equal(calls.find((call) => call.method === 'lookupCreators').args.includeNames, false);
    },
  });
});

test('BE-D8-2: a single version (R-5) follows the same rules in both views', async () => {
  const detail = {
    ...versionItem(versionId, creatorAdmin),
    doc_key: 'contact',
    content: { email: 'a@b.co' },
    internal: 'never',
  };
  for (const [role, expectedKeys] of [
    ['admin', [...listKeys, 'doc_key', 'content', 'created_by', 'created_by_name']],
    ['staff', [...listKeys, 'doc_key', 'content']],
  ]) {
    await withServer({
      role,
      canManageWebsite: true,
      storeResults: {
        getVersion: { data: detail, error: null },
        lookupCreators: { data: [{ id: creatorAdmin, full_name: 'Ana Admin', role: 'admin' }], error: null },
      },
      run: async (url) => {
        const data = (await (await fetch(`${url}/versions/${versionId}`, { headers: auth })).json()).data;
        assert.deepEqual(Object.keys(data).sort(), expectedKeys.sort(), role);
        assert.equal(data.created_by_label, 'Admin');
        assert.equal(data.internal, undefined);
      },
    });
  }
});

test('BE-D8-3: made-up query parameters are refused and made-up headers are ignored', async () => {
  await withServer({
    role: 'staff',
    canManageWebsite: true,
    storeResults: {
      listVersions: { data: historyFor(staffId), error: null },
      lookupCreators: lookupRows(staffId, 'staff'),
    },
    run: async (url, { calls }) => {
      for (const query of ['view=admin', 'role=admin', 'names=1']) {
        assert.equal((await fetch(`${url}/documents/contact/versions?${query}`, { headers: auth })).status, 400);
      }
      assert.deepEqual(calls, []);
      const response = await fetch(`${url}/documents/contact/versions`, {
        headers: { ...auth, 'X-Role': 'admin', 'X-User-Role': 'admin', 'X-Admin': 'true', 'X-Staff-Id': adminId },
      });
      assert.equal(response.status, 200);
      for (const item of (await response.json()).data) {
        assert.deepEqual(Object.keys(item).sort(), listKeys);
      }
    },
  });
});

test('BE-D8-4: unexpected database fields appear in neither view', async () => {
  for (const role of ['admin', 'staff']) {
    const viewer = role === 'admin' ? adminId : staffId;
    await withServer({
      role,
      canManageWebsite: true,
      storeResults: {
        listVersions: { data: historyFor(viewer), error: null },
        lookupCreators: lookupRows(viewer, role),
      },
      run: async (url) => {
        const body = await (await fetch(`${url}/documents/contact/versions`, { headers: auth })).text();
        assert.doesNotMatch(body, /unexpected_field/);
      },
    });
  }
});

// Route authorization, not the D8-1 serializer: CMS access needs role 'admin',
// or role 'staff' with can_manage_website (the same rule as the database read
// functions). The serializer rule for such roles is tested in
// services/websiteCreatorLabels.test.js (BE-D8-5).
test('route access: roles other than exactly admin or staff get no CMS access', async () => {
  // null = role missing (undefined would pick the harness default, 'admin').
  for (const role of ['ADMIN', 'super_admin', null]) {
    await withServer({
      role,
      userId: staffId,
      canManageWebsite: true,
      storeResults: { listVersions: { data: historyFor(staffId), error: null } },
      run: async (url, { calls }) => {
        // Such a profile has no website access at all (fails closed).
        assert.equal((await fetch(`${url}/documents/contact/versions`, { headers: auth })).status, 403);
        assert.deepEqual(calls, []);
      },
    });
  }
});

test('BE-D8-6: document responses have exact key sets with no actor fields', async () => {
  await withServer({
    storeResults: {
      listDocuments: {
        data: [{
          doc_key: 'contact', draft_revision: 1, draft_differs: true, draft_unconfirmed_count: 4,
          published_unconfirmed_count: 4, published_generation: 0, draft_updated_at: null,
          published_at: null, draft_updated_by: adminId, published_by: adminId,
        }],
        error: null,
      },
      getDocument: {
        data: {
          doc_key: 'contact', draft_revision: 1, draft_version_id: versionId, draft_content: contact,
          unconfirmed_fields: ['email'], published_version_id: versionId, published_content: contact,
          published_generation: 0, draft_differs: false, draft_updated_by: adminId,
        },
        error: null,
      },
    },
    run: async (url) => {
      const list = (await (await fetch(`${url}/documents`, { headers: auth })).json()).data;
      assert.deepEqual(Object.keys(list[0]).sort(), [
        'doc_key', 'draft_differs', 'draft_revision', 'draft_unconfirmed_count', 'draft_updated_at',
        'published_at', 'published_generation', 'published_unconfirmed_count',
      ]);
      const detail = (await (await fetch(`${url}/documents/contact`, { headers: auth })).json()).data;
      assert.deepEqual(Object.keys(detail).sort(), [
        'doc_key', 'draft_content', 'draft_differs', 'draft_revision', 'draft_version_id',
        'published_content', 'published_generation', 'published_version_id', 'unconfirmed_fields',
      ]);
    },
  });
});

test('BE-D8-7: a failed creator lookup keeps the page working and logs a fixed code only', async () => {
  for (const role of ['admin', 'staff']) {
    const viewer = role === 'admin' ? adminId : staffId;
    await withServer({
      role,
      canManageWebsite: true,
      storeResults: {
        listVersions: { data: historyFor(viewer), error: null },
        lookupCreators: { data: null, error: { code: 'timeout' } },
      },
      run: async (url, { logs }) => {
        const response = await fetch(`${url}/documents/contact/versions`, { headers: auth });
        assert.equal(response.status, 200);
        const items = (await response.json()).data;
        assert.deepEqual(items.map((item) => item.created_by_label), [
          'Initial content', 'You', 'Team member', 'Team member', 'Team member',
        ]);
        if (role === 'admin') {
          assert.ok(items.every((item) => item.created_by_name === null));
        }
        assert.deepEqual(logs, [['Website version creator lookup.', { code: 'W1_CREATOR_LOOKUP_FAILED' }]]);
      },
    });
  }
});

// ---- Photos ----

const photoId = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b';
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(40, 1)]);
const jpegBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);

function createPhotoStore({ saveError, readError, stored = { [photoId]: webp } } = {}) {
  const photoCalls = [];
  return {
    photoCalls,
    photoStore: {
      async save(bytes) {
        photoCalls.push(['save', bytes.length]);
        if (saveError) throw saveError;
        return { id: photoId, width: 1200, height: 800, bytes: 4321 };
      },
      async read(id) {
        photoCalls.push(['read', id]);
        if (readError) throw readError;
        return stored[id] ?? null;
      },
    },
  };
}
const photoError = async (code) => new (await import('../services/websitePhotos.js')).WebsitePhotoError(code, 'x');
const upload = (url, body, type = 'image/jpeg', headers = auth) => fetch(`${url}/photos`, {
  method: 'POST', headers: { ...headers, 'Content-Type': type }, body,
});
const emptySpots = (count) => Array.from({ length: count }, () => ({ image: '', alt: '', focus: 'center' }));
const photosContent = () => ({
  home_slides: emptySpots(4), home_cards: emptySpots(3), about: emptySpots(4), services: emptySpots(6),
  materials: emptySpots(6), process: emptySpots(1), reviews: emptySpots(1), contact: emptySpots(1),
});

test('photo upload: the file is handed to the photo store and its ID returned', async () => {
  const { photoStore, photoCalls } = createPhotoStore();
  await withServer({
    photoStore,
    run: async (url, { calls }) => {
      const response = await upload(url, jpegBytes);
      assert.equal(response.status, 201);
      assert.deepEqual(await response.json(), { success: true, data: { id: photoId, width: 1200, height: 800, bytes: 4321 } });
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(photoCalls, [['save', jpegBytes.length]]);
      assert.deepEqual(calls, []); // no database call
    },
  });
});

test('photo upload: needs a login and website access; staff with access may upload', async () => {
  const { photoStore, photoCalls } = createPhotoStore();
  await withServer({
    photoStore,
    run: async (url) => {
      assert.equal((await upload(url, jpegBytes, 'image/jpeg', {})).status, 401);
      assert.equal((await upload(url, jpegBytes, 'image/jpeg', { Authorization: 'Bearer wrong' })).status, 401);
    },
  });
  await withServer({
    photoStore, role: 'staff', canManageWebsite: false,
    run: async (url) => {
      assert.equal((await upload(url, jpegBytes)).status, 403);
      assert.equal((await fetch(`${url}/photos/${photoId}`, { headers: auth })).status, 403);
    },
  });
  assert.deepEqual(photoCalls, []);
  await withServer({
    photoStore, role: 'staff', canManageWebsite: true,
    run: async (url) => {
      assert.equal((await upload(url, jpegBytes)).status, 201);
    },
  });
  assert.deepEqual(photoCalls, [['save', jpegBytes.length]]);
});

test('photo upload: other file types, empty bodies and oversized files never reach the photo store', async () => {
  const { photoStore, photoCalls } = createPhotoStore();
  await withServer({
    photoStore,
    run: async (url) => {
      for (const type of ['image/gif', 'image/svg+xml', 'application/pdf', 'text/html', 'application/json', 'application/octet-stream']) {
        const response = await upload(url, jpegBytes, type);
        assert.equal(response.status, 415, type);
        assert.match((await response.json()).message, /JPEG, PNG or WebP/);
      }
      assert.equal((await upload(url, Buffer.alloc(0))).status, 415);
      const tooLarge = await upload(url, Buffer.alloc(15 * 1024 * 1024 + 1, 1));
      assert.equal(tooLarge.status, 400);
    },
  });
  assert.deepEqual(photoCalls, []);
});

test('photo upload: what the photo store refuses is explained; storage trouble is a 503 with a code-only log', async () => {
  for (const [code, pattern] of [['PHOTO_INVALID', /could not be read as a photo/], ['PHOTO_TOO_SMALL', /too small/], ['PHOTO_TOO_LARGE', /too large/]]) {
    const { photoStore } = createPhotoStore({ saveError: await photoError(code) });
    await withServer({
      photoStore,
      run: async (url, { logs }) => {
        const response = await upload(url, jpegBytes);
        assert.equal(response.status, 400, code);
        assert.match((await response.json()).message, pattern);
        assert.deepEqual(logs, []);
      },
    });
  }
  for (const saveError of [await photoError('PHOTO_STORAGE'), await photoError('PHOTO_BUCKET_PUBLIC'), new Error('secret detail')]) {
    const { photoStore } = createPhotoStore({ saveError });
    await withServer({
      photoStore,
      run: async (url, { logs }) => {
        const response = await upload(url, jpegBytes);
        assert.equal(response.status, 503);
        const body = await response.json();
        assert.equal(body.message, 'Photo storage is unavailable right now. Please try again.');
        assert.equal(JSON.stringify(logs).includes('secret detail'), false);
        assert.equal(logs.length, 1);
      },
    });
  }
});

test('photo upload: limited per signed-in user', async () => {
  const { photoStore } = createPhotoStore();
  await withServer({
    photoStore, routerOptions: { photoUploadMax: 2 },
    run: async (url) => {
      assert.equal((await upload(url, jpegBytes)).status, 201);
      assert.equal((await upload(url, jpegBytes)).status, 201);
      const third = await upload(url, jpegBytes);
      assert.equal(third.status, 429);
      assert.match((await third.json()).message, /Too many uploads/);
    },
  });
});

test('photo read: editors get an uploaded photo as WebP; unknown or malformed IDs give 404', async () => {
  const { photoStore, photoCalls } = createPhotoStore();
  await withServer({
    photoStore,
    run: async (url) => {
      const response = await fetch(`${url}/photos/${photoId}`, { headers: auth });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/webp');
      assert.equal(response.headers.get('cache-control'), 'private, max-age=3600');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), webp);
      assert.equal((await fetch(`${url}/photos/5e0f3c1a-7b2d-4e6f-8a9b-0c1d2e3f4a5b`, { headers: auth })).status, 404);
      for (const bad of ['x', photoId.toUpperCase(), `${photoId}.webp`, '..%2F..%2Fsecret']) {
        assert.equal((await fetch(`${url}/photos/${bad}`, { headers: auth })).status, 404, bad);
      }
      assert.equal((await fetch(`${url}/photos/${photoId}`)).status, 401);
    },
  });
  assert.deepEqual(photoCalls.map((call) => call[0]), ['read', 'read']);
  const failing = createPhotoStore({ readError: await photoError('PHOTO_STORAGE') });
  await withServer({
    photoStore: failing.photoStore,
    run: async (url) => {
      assert.equal((await fetch(`${url}/photos/${photoId}`, { headers: auth })).status, 503);
    },
  });
});

test('photos without a photo store (not configured): upload and read answer 503', async () => {
  await withServer({
    run: async (url) => {
      assert.equal((await upload(url, jpegBytes)).status, 503);
      assert.equal((await fetch(`${url}/photos/${photoId}`, { headers: auth })).status, 503);
    },
  });
});

test('Photos draft: saved when every named photo exists; refused when one does not; never saved when storage cannot be asked', async () => {
  const content = photosContent();
  content.home_slides[1] = { image: photoId, alt: 'Kitchen with a stone island', focus: 'top' };
  const body = { expected_revision: 0, content };
  const good = createPhotoStore();
  await withServer({
    photoStore: good.photoStore,
    run: async (url, { calls }) => {
      const response = await send(`${url}/documents/photos/draft`, 'PUT', body);
      assert.equal(response.status, 200);
      assert.deepEqual(calls.map((call) => call.method), ['saveDraft']);
      assert.deepEqual(calls[0].args.content.home_slides[1], content.home_slides[1]);
      assert.deepEqual(good.photoCalls, [['read', photoId]]);
      // No uploaded photo at all: nothing to look up.
      assert.equal((await send(`${url}/documents/photos/draft`, 'PUT', { expected_revision: 1, content: photosContent() })).status, 200);
      assert.equal(good.photoCalls.length, 1);
    },
  });
  const missing = createPhotoStore({ stored: {} });
  await withServer({
    photoStore: missing.photoStore,
    run: async (url, { calls }) => {
      const response = await send(`${url}/documents/photos/draft`, 'PUT', body);
      assert.equal(response.status, 400);
      assert.match((await response.json()).message, /could not be found/);
      assert.deepEqual(calls, []);
    },
  });
  const failing = createPhotoStore({ readError: await photoError('PHOTO_STORAGE') });
  await withServer({
    photoStore: failing.photoStore,
    run: async (url, { calls }) => {
      assert.equal((await send(`${url}/documents/photos/draft`, 'PUT', body)).status, 503);
      assert.deepEqual(calls, []);
    },
  });
  // Without a photo store a draft that names a photo cannot be saved either.
  await withServer({
    run: async (url, { calls }) => {
      assert.equal((await send(`${url}/documents/photos/draft`, 'PUT', body)).status, 400);
      assert.deepEqual(calls, []);
    },
  });
  // A file name or web address is not a photo ID: refused before any lookup.
  await withServer({
    photoStore: good.photoStore,
    run: async (url, { calls }) => {
      for (const image of ['kitchen.jpg', 'https://example.com/a.jpg', photoId.toUpperCase()]) {
        const bad = photosContent();
        bad.about[0].image = image;
        const response = await send(`${url}/documents/photos/draft`, 'PUT', { expected_revision: 0, content: bad });
        assert.equal(response.status, 400, image);
      }
      assert.deepEqual(calls, []);
    },
  });
});

// ---- The Home background video ----

const videoId = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
const mp4Bytes = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(300, 3)]);
const posterBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 4)]);
function createVideoStore({ saveError, readError, stored = { [videoId]: mp4Bytes }, posters = { [videoId]: posterBytes } } = {}) {
  const videoCalls = [];
  return {
    videoCalls,
    videoStore: {
      async save(bytes, profile) {
        videoCalls.push(profile === undefined ? ['save', bytes.length] : ['save', bytes.length, profile]);
        if (saveError) throw saveError;
        return { id: videoId, width: 1600, height: 900, seconds: 13.9, bytes: 3830921 };
      },
      async read(id) { videoCalls.push(['read', id]); if (readError) throw readError; return stored[id] ?? null; },
      async readPoster(id) { videoCalls.push(['poster', id]); if (readError) throw readError; return posters[id] ?? null; },
    },
  };
}
const videoError = async (code) => new (await import('../services/websiteVideos.js')).WebsiteVideoError(code, 'internal detail');
const uploadVideo = (url, body, type = 'video/mp4', headers = auth) => fetch(`${url}/videos`, {
  method: 'POST', headers: { ...headers, 'Content-Type': type }, body,
});
const photosWithVideo = (video) => ({ ...photosContent(), home_video: [{ video, alt: video ? 'Site visit' : '', caption: '' }] });

test('video upload: the file is handed to the video store and its ID returned; MOV files too', async () => {
  const { videoStore, videoCalls } = createVideoStore();
  await withServer({
    routerOptions: { videoStore },
    run: async (url, { calls }) => {
      const response = await uploadVideo(url, mp4Bytes);
      assert.equal(response.status, 201);
      assert.deepEqual(await response.json(), { success: true, data: { id: videoId, width: 1600, height: 900, seconds: 13.9, bytes: 3830921 } });
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal((await uploadVideo(url, mp4Bytes, 'video/quicktime')).status, 201);
      assert.deepEqual(videoCalls, [['save', mp4Bytes.length], ['save', mp4Bytes.length]]);
      assert.deepEqual(calls, []); // no database call
    },
  });
});

test('video upload: needs a login and website access; staff with access may upload', async () => {
  const { videoStore, videoCalls } = createVideoStore();
  await withServer({
    routerOptions: { videoStore },
    run: async (url) => {
      assert.equal((await uploadVideo(url, mp4Bytes, 'video/mp4', {})).status, 401);
      assert.equal((await uploadVideo(url, mp4Bytes, 'video/mp4', { Authorization: 'Bearer wrong' })).status, 401);
      assert.equal((await fetch(`${url}/videos/${videoId}`)).status, 401);
      assert.equal((await fetch(`${url}/videos/${videoId}/poster`)).status, 401);
    },
  });
  await withServer({
    routerOptions: { videoStore }, role: 'staff', canManageWebsite: false,
    run: async (url) => {
      assert.equal((await uploadVideo(url, mp4Bytes)).status, 403);
      assert.equal((await fetch(`${url}/videos/${videoId}`, { headers: auth })).status, 403);
      assert.equal((await fetch(`${url}/videos/${videoId}/poster`, { headers: auth })).status, 403);
    },
  });
  assert.deepEqual(videoCalls, []);
  await withServer({
    routerOptions: { videoStore }, role: 'staff', canManageWebsite: true,
    run: async (url) => { assert.equal((await uploadVideo(url, mp4Bytes)).status, 201); },
  });
  assert.deepEqual(videoCalls, [['save', mp4Bytes.length]]);
});

test('video upload: other file types and empty bodies never reach the video store', async () => {
  const { videoStore, videoCalls } = createVideoStore();
  await withServer({
    routerOptions: { videoStore },
    run: async (url) => {
      for (const type of ['video/webm', 'video/x-matroska', 'image/jpeg', 'application/octet-stream', 'text/html', 'application/json']) {
        const response = await uploadVideo(url, mp4Bytes, type);
        assert.equal(response.status, 415, type);
        assert.match((await response.json()).message, /MP4 or MOV/);
      }
      assert.equal((await uploadVideo(url, Buffer.alloc(0))).status, 415);
    },
  });
  assert.deepEqual(videoCalls, []);
});

test('video upload: what the video store refuses is explained in plain words; other trouble is a 503 with a code-only log', async () => {
  for (const [code, pattern] of [['VIDEO_INVALID', /could not be read as a video/], ['VIDEO_TOO_LONG', /up to 45 seconds/], ['VIDEO_TOO_SHORT', /at least 2 seconds/],
    ['VIDEO_TOO_SMALL', /at least 640 pixels wide/], ['VIDEO_TOO_LARGE', /up to 60 MB/]]) {
    const { videoStore } = createVideoStore({ saveError: await videoError(code) });
    await withServer({
      routerOptions: { videoStore },
      run: async (url, { logs }) => {
        const response = await uploadVideo(url, mp4Bytes);
        assert.equal(response.status, 400, code);
        assert.match((await response.json()).message, pattern);
        assert.deepEqual(logs, []);
      },
    });
  }
  const busy = createVideoStore({ saveError: await videoError('VIDEO_BUSY') });
  await withServer({
    routerOptions: { videoStore: busy.videoStore },
    run: async (url) => {
      const response = await uploadVideo(url, mp4Bytes);
      assert.equal(response.status, 409);
      assert.match((await response.json()).message, /Another video is being processed/);
    },
  });
  const noTool = createVideoStore({ saveError: await videoError('VIDEO_TOOL_MISSING') });
  await withServer({
    routerOptions: { videoStore: noTool.videoStore },
    run: async (url, { logs }) => {
      const response = await uploadVideo(url, mp4Bytes);
      assert.equal(response.status, 503);
      assert.match((await response.json()).message, /ffmpeg is not installed/);
      assert.deepEqual(logs, [['Website video upload failed.', { code: 'VIDEO_TOOL_MISSING' }]]);
    },
  });
  for (const [saveError, code] of [[await videoError('VIDEO_STORAGE'), 'VIDEO_STORAGE'], [await videoError('VIDEO_BUCKET_PUBLIC'), 'VIDEO_BUCKET_PUBLIC'], [new Error('secret storage detail'), 'unknown']]) {
    const { videoStore } = createVideoStore({ saveError });
    await withServer({
      routerOptions: { videoStore },
      run: async (url, { logs }) => {
        const response = await uploadVideo(url, mp4Bytes);
        assert.equal(response.status, 503, code);
        const body = await response.json();
        assert.match(body.message, /unavailable right now/);
        assert.equal(/secret|detail/.test(JSON.stringify(body)), false);
        assert.deepEqual(logs, [['Website video upload failed.', { code }]]);
      },
    });
  }
  // Without a video store (not configured): a plain 503, nothing else.
  await withServer({
    run: async (url) => {
      assert.equal((await uploadVideo(url, mp4Bytes)).status, 503);
      assert.equal((await fetch(`${url}/videos/${videoId}`, { headers: auth })).status, 503);
    },
  });
});

test('video upload: a video review (?kind=review) is stored with its sound, by the fixed review profile; any other kind is refused', async () => {
  const { videoStore, videoCalls } = createVideoStore();
  const send = (url, query) => fetch(`${url}/videos${query}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'video/mp4' }, body: mp4Bytes });
  await withServer({
    routerOptions: { videoStore },
    run: async (url, { calls }) => {
      const response = await send(url, '?kind=review');
      assert.equal(response.status, 201);
      assert.equal((await response.json()).data.id, videoId);
      // Nothing of the profile can be sent along.
      assert.equal((await send(url, '?kind=review&keepSound=false&maxSeconds=9999&maxStoredBytes=1')).status, 201);
      assert.deepEqual(videoCalls, [
        ['save', mp4Bytes.length, { keepSound: true, maxSeconds: 90, maxHeight: 1280, posterAt: 2 }],
        ['save', mp4Bytes.length, { keepSound: true, maxSeconds: 90, maxHeight: 1280, posterAt: 2 }],
      ]);
      for (const query of ['?kind=', '?kind=background', '?kind=REVIEW', '?kind=review&kind=review']) {
        const refused = await send(url, query);
        assert.equal(refused.status, 400, query);
        assert.match((await refused.json()).message, /Unknown kind of video/);
      }
      assert.equal(videoCalls.length, 2);
      assert.deepEqual(calls, []); // no database call
    },
  });
  for (const [code, pattern] of [['VIDEO_TOO_LONG', /up to 90 seconds/], ['VIDEO_TOO_LARGE', /shorter video review/], ['VIDEO_TOO_SMALL', /at least 640 pixels wide/]]) {
    const refusing = createVideoStore({ saveError: await videoError(code) });
    await withServer({
      routerOptions: { videoStore: refusing.videoStore },
      run: async (url) => {
        const response = await send(url, '?kind=review');
        assert.equal(response.status, 400, code);
        assert.match((await response.json()).message, pattern);
      },
    });
  }
});

test('video upload: a recap video (?kind=recap) is stored without sound, by the fixed recap profile', async () => {
  const { videoStore, videoCalls } = createVideoStore();
  const send = (url, query) => fetch(`${url}/videos${query}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'video/mp4' }, body: mp4Bytes });
  await withServer({
    routerOptions: { videoStore },
    run: async (url, { calls }) => {
      assert.equal((await send(url, '?kind=recap')).status, 201);
      // Nothing of the profile can be sent along.
      assert.equal((await send(url, '?kind=recap&keepSound=true&maxSeconds=9999')).status, 201);
      assert.deepEqual(videoCalls, [
        ['save', mp4Bytes.length, { maxSeconds: 120, maxHeight: 1280, posterAt: 4 }],
        ['save', mp4Bytes.length, { maxSeconds: 120, maxHeight: 1280, posterAt: 4 }],
      ]);
      for (const query of ['?kind=RECAP', '?kind=recap&kind=review', '?kind=toString', '?kind=__proto__']) {
        const refused = await send(url, query);
        assert.equal(refused.status, 400, query);
        assert.match((await refused.json()).message, /Unknown kind of video/);
      }
      assert.equal(videoCalls.length, 2);
      assert.deepEqual(calls, []); // no database call
    },
  });
  for (const [code, pattern] of [['VIDEO_TOO_LONG', /up to 2 minutes/], ['VIDEO_TOO_LARGE', /shorter recap video/], ['VIDEO_TOO_SMALL', /at least 640 pixels wide/]]) {
    const refusing = createVideoStore({ saveError: await videoError(code) });
    await withServer({
      routerOptions: { videoStore: refusing.videoStore },
      run: async (url) => {
        const response = await send(url, '?kind=recap');
        assert.equal(response.status, 400, code);
        assert.match((await response.json()).message, pattern);
      },
    });
  }
});

test('video upload: a person can only send so many in a short time', async () => {
  const { videoStore } = createVideoStore();
  await withServer({
    routerOptions: { videoStore, videoUploadMax: 2 },
    run: async (url) => {
      assert.equal((await uploadVideo(url, mp4Bytes)).status, 201);
      assert.equal((await uploadVideo(url, mp4Bytes)).status, 201);
      const third = await uploadVideo(url, mp4Bytes);
      assert.equal(third.status, 429);
      assert.match((await third.json()).message, /Too many uploads/);
    },
  });
});

test('video read: an uploaded video and its still picture for people who may edit the website, whole or in parts, never cached publicly', async () => {
  const { videoStore } = createVideoStore();
  await withServer({
    routerOptions: { videoStore },
    run: async (url) => {
      const whole = await fetch(`${url}/videos/${videoId}`, { headers: auth });
      assert.equal(whole.status, 200);
      assert.equal(whole.headers.get('content-type'), 'video/mp4');
      assert.equal(whole.headers.get('cache-control'), 'private, max-age=3600');
      assert.equal(whole.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(Buffer.from(await whole.arrayBuffer()).equals(mp4Bytes));
      const part = await fetch(`${url}/videos/${videoId}`, { headers: { ...auth, Range: 'bytes=12-111' } });
      assert.equal(part.status, 206);
      assert.equal(part.headers.get('content-range'), `bytes 12-111/${mp4Bytes.length}`);
      assert.ok(Buffer.from(await part.arrayBuffer()).equals(mp4Bytes.subarray(12, 112)));
      const poster = await fetch(`${url}/videos/${videoId}/poster`, { headers: auth });
      assert.equal(poster.status, 200);
      assert.equal(poster.headers.get('content-type'), 'image/jpeg');
      assert.ok(Buffer.from(await poster.arrayBuffer()).equals(posterBytes));
      assert.equal((await fetch(`${url}/videos/5e0f3c1a-7b2d-4e6f-8a9b-0c1d2e3f4a5b`, { headers: auth })).status, 404);
      for (const bad of ['not-an-id', `${videoId}.mp4`, videoId.toUpperCase()]) {
        assert.equal((await fetch(`${url}/videos/${bad}`, { headers: auth })).status, 404, bad);
        assert.equal((await fetch(`${url}/videos/${bad}/poster`, { headers: auth })).status, 404, bad);
      }
    },
  });
  const failing = createVideoStore({ readError: await videoError('VIDEO_STORAGE') });
  await withServer({
    routerOptions: { videoStore: failing.videoStore },
    run: async (url, { logs }) => {
      assert.equal((await fetch(`${url}/videos/${videoId}`, { headers: auth })).status, 503);
      assert.deepEqual(logs, [['Website video read failed.', { code: 'VIDEO_STORAGE' }]]);
    },
  });
});

test('photos draft: a video it names must have been uploaded here, with its still picture', async () => {
  const good = createPhotoStore();
  const video = createVideoStore();
  await withServer({
    photoStore: good.photoStore, routerOptions: { videoStore: video.videoStore },
    run: async (url, { calls }) => {
      const response = await send(`${url}/documents/photos/draft`, 'PUT', { expected_revision: 0, content: photosWithVideo(videoId) });
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1).args.content.home_video, [{ video: videoId, alt: 'Site visit', caption: '' }]);
      // No video in the spot: nothing to look up.
      assert.equal((await send(`${url}/documents/photos/draft`, 'PUT', { expected_revision: 1, content: photosWithVideo('') })).status, 200);
      // A document without the video field (as stored before it existed) is fine too.
      assert.equal((await send(`${url}/documents/photos/draft`, 'PUT', { expected_revision: 2, content: photosContent() })).status, 200);
    },
  });
  for (const stores of [createVideoStore({ stored: {} }), createVideoStore({ posters: {} })]) {
    await withServer({
      photoStore: good.photoStore, routerOptions: { videoStore: stores.videoStore },
      run: async (url, { calls }) => {
        const response = await send(`${url}/documents/photos/draft`, 'PUT', { expected_revision: 0, content: photosWithVideo(videoId) });
        assert.equal(response.status, 400);
        assert.match((await response.json()).message, /video in this draft could not be found/);
        assert.deepEqual(calls, []);
      },
    });
  }
  // Without a video store a draft cannot name a video.
  await withServer({
    photoStore: good.photoStore,
    run: async (url, { calls }) => {
      assert.equal((await send(`${url}/documents/photos/draft`, 'PUT', { expected_revision: 0, content: photosWithVideo(videoId) })).status, 400);
      assert.deepEqual(calls, []);
    },
  });
  const failing = createVideoStore({ readError: await videoError('VIDEO_STORAGE') });
  await withServer({
    photoStore: good.photoStore, routerOptions: { videoStore: failing.videoStore },
    run: async (url, { calls }) => {
      assert.equal((await send(`${url}/documents/photos/draft`, 'PUT', { expected_revision: 0, content: photosWithVideo(videoId) })).status, 503);
      assert.deepEqual(calls, []);
    },
  });
  // Values that are not an uploaded video's ID are refused before any lookup.
  await withServer({
    photoStore: good.photoStore, routerOptions: { videoStore: video.videoStore },
    run: async (url, { calls }) => {
      for (const bad of ['clip.mp4', 'https://example.com/a.mp4', videoId.toUpperCase()]) {
        assert.equal((await send(`${url}/documents/photos/draft`, 'PUT', { expected_revision: 0, content: photosWithVideo(bad) })).status, 400, bad);
      }
      const two = photosWithVideo(videoId);
      two.home_video.push(two.home_video[0]);
      assert.equal((await send(`${url}/documents/photos/draft`, 'PUT', { expected_revision: 0, content: two })).status, 400);
      assert.deepEqual(calls, []);
    },
  });
});
