import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createStaffRouter } from './staff.js';

// W1 additions to the staff route: the website-access switch and the
// can_manage_website column in the staff list (only while W1 is on).

const adminId = '00000000-0000-4000-8000-000000000001';
const staffId = '00000000-0000-4000-8000-000000000002';
const token = 'valid-token';

async function withServer({
  role = 'admin',
  websiteCmsEnabled = true,
  storeResult = { data: { staff_id: staffId, can_manage_website: true }, error: null },
  run,
}) {
  const storeCalls = [];
  const selects = [];
  const logs = [];
  const websiteStore = {
    async setStaffWebsiteAccess(args) {
      storeCalls.push(args);
      return storeResult;
    },
  };
  const supabaseAdmin = {
    from() {
      return {
        select(fields) {
          selects.push(fields);
          return { async order() { return { data: [], error: null }; } };
        },
      };
    },
  };
  const app = express();
  app.locals.supabase = {
    auth: {
      async getUser() {
        return { data: { user: { id: adminId } }, error: null };
      },
    },
  };
  app.locals.createAuthenticatedSupabaseClient = () => ({
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return {
            data: { id: adminId, full_name: 'Admin', role, can_manage_inquiries: true, is_active: true },
            error: null,
          };
        },
      };
    },
  });
  app.use('/api/admin/staff', createStaffRouter({
    supabaseAdmin,
    inviteRedirectTo: 'https://example.test/admin/invite',
    logger: { error: (...args) => logs.push(args) },
    websiteCmsEnabled,
    websiteStore: websiteCmsEnabled ? websiteStore : undefined,
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  try {
    return await run(`http://127.0.0.1:${port}/api/admin/staff`, { storeCalls, selects, logs });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function put(url, body) {
  return fetch(url, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('switched off: the staff list does not select the W1 column and the switch answers 503', async () => {
  await withServer({
    websiteCmsEnabled: false,
    run: async (url, { storeCalls, selects }) => {
      await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      assert.deepEqual(selects, ['id, full_name, role, can_manage_inquiries, is_active, created_at']);
      const response = await put(`${url}/${staffId}/website-access`, { enabled: true });
      assert.equal(response.status, 503);
      assert.equal((await response.json()).code, 'WEBSITE_CMS_DISABLED');
      assert.deepEqual(storeCalls, []);
    },
  });
});

test('switched on: the staff list includes can_manage_website', async () => {
  await withServer({
    run: async (url, { selects }) => {
      await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      assert.deepEqual(selects, ['id, full_name, role, can_manage_inquiries, is_active, created_at, can_manage_website']);
    },
  });
});

test('an admin can grant website access; the actor comes from the session', async () => {
  await withServer({
    run: async (url, { storeCalls }) => {
      const response = await put(`${url}/${staffId}/website-access`, { enabled: true });
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).data, { staff_id: staffId, can_manage_website: true });
      assert.deepEqual(storeCalls, [{ actorId: adminId, targetStaffId: staffId, enabled: true }]);
    },
  });
});

test('staff cannot use the switch', async () => {
  await withServer({
    role: 'staff',
    run: async (url, { storeCalls }) => {
      assert.equal((await put(`${url}/${staffId}/website-access`, { enabled: true })).status, 403);
      assert.deepEqual(storeCalls, []);
    },
  });
});

test('rejects invalid input, extra fields and self-changes before the database', async () => {
  await withServer({
    run: async (url, { storeCalls }) => {
      assert.equal((await put(`${url}/not-a-uuid/website-access`, { enabled: true })).status, 400);
      assert.equal((await put(`${url}/${staffId}/website-access`, { enabled: 'yes' })).status, 400);
      assert.equal((await put(`${url}/${staffId}/website-access`, {})).status, 400);
      assert.equal((await put(`${url}/${staffId}/website-access`, {
        enabled: true, request_id: staffId,
      })).status, 400);
      assert.equal((await put(`${url}/${adminId}/website-access`, { enabled: false })).status, 409);
      assert.deepEqual(storeCalls, []);
    },
  });
});

test('passes on the database rules as safe messages', async () => {
  const cases = [
    [{ code: '22023', message: 'Target must be active.' }, 400, 'Target must be active.'],
    [{ code: '22023', message: 'Nothing to change.' }, 400, 'Nothing to change.'],
    [{ code: '22023', message: 'Target must be an existing staff member.' }, 400, 'Target must be an existing staff member.'],
    [{ code: '42501', message: 'Not allowed.' }, 403, 'You do not have permission for this website action.'],
  ];
  for (const [error, status, message] of cases) {
    await withServer({
      storeResult: { data: null, error },
      run: async (url, { logs }) => {
        const response = await put(`${url}/${staffId}/website-access`, { enabled: true });
        assert.equal(response.status, status);
        assert.equal((await response.json()).message, message);
        assert.deepEqual(logs, []);
      },
    });
  }
});

test('an unknown outcome asks for a reload and logs a code only', async () => {
  await withServer({
    storeResult: { data: null, error: { code: '', message: '' } },
    run: async (url, { logs }) => {
      const response = await put(`${url}/${staffId}/website-access`, { enabled: false });
      assert.equal(response.status, 503);
      assert.match((await response.json()).message, /unknown\. Reload the staff list/);
      assert.deepEqual(logs, [['Staff website access update failed.', { code: 'unknown' }]]);
    },
  });
});

test('requires a website store when switched on', () => {
  assert.throws(() => createStaffRouter({ supabaseAdmin: {}, websiteCmsEnabled: true }));
});
