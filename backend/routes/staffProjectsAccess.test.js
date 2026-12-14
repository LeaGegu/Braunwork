import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createStaffRouter } from './staff.js';

// Projects additions to the staff route: the project-access switch and
// can_manage_projects in the staff list (only while Projects is on). Who
// may edit projects is a table of its own (project_editors), read and
// changed with the administrator's OWN token, never the service role.

const adminId = '00000000-0000-4000-8000-000000000001';
const staffId = '00000000-0000-4000-8000-000000000002';
const otherId = '00000000-0000-4000-8000-000000000003';
const token = 'valid-token';

async function withServer({
  role = 'admin',
  projectsEnabled = true,
  editors = [],
  editorsError = null,
  targetExists = true,
  writeError = null,
  run,
}) {
  const calls = { adminTables: [], adminSelects: [], ownTokens: [], writes: [] };
  const staffRows = [
    { id: adminId, full_name: 'Admin', role: 'admin', can_manage_inquiries: true, is_active: true, created_at: '2026-01-01T00:00:00Z' },
    { id: staffId, full_name: 'Staff', role: 'staff', can_manage_inquiries: false, is_active: true, created_at: '2026-01-02T00:00:00Z' },
    { id: otherId, full_name: 'Other', role: 'staff', can_manage_inquiries: false, is_active: true, created_at: '2026-01-03T00:00:00Z' },
  ];
  // The service-role client: the staff table only, never project_editors.
  const supabaseAdmin = {
    from(table) {
      calls.adminTables.push(table);
      assert.equal(table, 'staff_profiles');
      return {
        select(fields) {
          calls.adminSelects.push(fields);
          return {
            async order() { return { data: staffRows, error: null }; },
            eq() { return this; },
            async maybeSingle() { return { data: targetExists ? { id: staffId } : null, error: null }; },
          };
        },
        update() { throw new Error('the staff table must not be updated for project access'); },
      };
    },
  };
  const app = express();
  app.locals.supabase = {
    auth: { async getUser() { return { data: { user: { id: adminId } }, error: null }; } },
  };
  // The signed-in person's own client.
  app.locals.createAuthenticatedSupabaseClient = (accessToken) => ({
    from(table) {
      if (table === 'staff_profiles') {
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
      }
      assert.equal(table, 'project_editors');
      calls.ownTokens.push(accessToken);
      return {
        async select(fields) {
          assert.equal(fields, 'staff_id');
          return editorsError
            ? { data: null, error: editorsError }
            : { data: editors.map((id) => ({ staff_id: id })), error: null };
        },
        async insert(values) {
          calls.writes.push(['insert', values]);
          return { error: writeError };
        },
        delete() {
          return {
            async eq(field, value) {
              calls.writes.push(['delete', field, value]);
              return { error: writeError };
            },
          };
        },
      };
    },
  });
  app.use('/api/admin/staff', createStaffRouter({
    supabaseAdmin,
    inviteRedirectTo: 'https://example.test/admin/invite',
    logger: { error() {} },
    projectsEnabled,
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await run(`http://127.0.0.1:${server.address().port}/api/admin/staff`, calls);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

const get = (url) => fetch(url, { headers: { Authorization: `Bearer ${token}` } });
const put = (url, body) => fetch(url, {
  method: 'PUT',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

test('switched off: the staff list carries no project access and the switch answers 503', async () => {
  await withServer({
    projectsEnabled: false,
    editors: [staffId],
    run: async (url, calls) => {
      const list = await (await get(url)).json();
      assert.equal(list.data.length, 3);
      assert.ok(list.data.every((member) => !Object.hasOwn(member, 'can_manage_projects')));
      const response = await put(`${url}/${staffId}/projects-access`, { enabled: true });
      assert.equal(response.status, 503);
      assert.equal((await response.json()).code, 'PROJECTS_DISABLED');
      assert.deepEqual(calls.ownTokens, []);
      assert.deepEqual(calls.writes, []);
    },
  });
});

test('switched on: the staff list marks the project editors, read with the administrator\'s own token', async () => {
  await withServer({
    editors: [staffId],
    run: async (url, calls) => {
      const list = await (await get(url)).json();
      assert.deepEqual(
        list.data.map((member) => [member.id, member.can_manage_projects]),
        [[adminId, false], [staffId, true], [otherId, false]],
      );
      assert.deepEqual(calls.adminSelects, ['id, full_name, role, can_manage_inquiries, is_active, created_at']);
      assert.deepEqual(calls.ownTokens, [token]);
    },
  });
});

test('switched on, but the editors cannot be read: the staff list still loads, without project access', async () => {
  await withServer({
    editorsError: { code: 'PGRST205' },
    run: async (url) => {
      const response = await get(url);
      assert.equal(response.status, 200);
      const list = await response.json();
      assert.equal(list.data.length, 3);
      assert.ok(list.data.every((member) => !Object.hasOwn(member, 'can_manage_projects')));
    },
  });
});

test('an admin can give and take project access; only the editors table is written, with their own token', async () => {
  await withServer({
    run: async (url, calls) => {
      const on = await put(`${url}/${staffId}/projects-access`, { enabled: true });
      assert.equal(on.status, 200);
      assert.deepEqual((await on.json()).data, { staff_id: staffId, can_manage_projects: true });
      const off = await put(`${url}/${staffId}/projects-access`, { enabled: false });
      assert.equal(off.status, 200);
      assert.deepEqual((await off.json()).data, { staff_id: staffId, can_manage_projects: false });
      assert.deepEqual(calls.writes, [
        ['insert', { staff_id: staffId }],
        ['delete', 'staff_id', staffId],
      ]);
      assert.deepEqual(calls.ownTokens, [token, token]);
      assert.ok(calls.adminTables.every((table) => table === 'staff_profiles'));
    },
  });
});

test('giving access to someone who already has it is not an error', async () => {
  await withServer({
    writeError: { code: '23505' },
    run: async (url) => {
      const response = await put(`${url}/${staffId}/projects-access`, { enabled: true });
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).data, { staff_id: staffId, can_manage_projects: true });
    },
  });
});

test('staff cannot use the switch', async () => {
  await withServer({
    role: 'staff',
    run: async (url, calls) => {
      assert.equal((await put(`${url}/${staffId}/projects-access`, { enabled: true })).status, 403);
      assert.deepEqual(calls.writes, []);
    },
  });
});

test('rejects invalid input, extra fields and self-changes before the database', async () => {
  await withServer({
    run: async (url, calls) => {
      assert.equal((await put(`${url}/not-a-uuid/projects-access`, { enabled: true })).status, 400);
      assert.equal((await put(`${url}/${staffId}/projects-access`, { enabled: 'yes' })).status, 400);
      assert.equal((await put(`${url}/${staffId}/projects-access`, {})).status, 400);
      assert.equal((await put(`${url}/${staffId}/projects-access`, { enabled: true, role: 'admin' })).status, 400);
      assert.equal((await put(`${url}/${adminId}/projects-access`, { enabled: true })).status, 409);
      assert.deepEqual(calls.writes, []);
    },
  });
});

test('an unknown staff member is a 404; a database refusal a 403; another failure a 503', async () => {
  await withServer({
    targetExists: false,
    run: async (url, calls) => {
      assert.equal((await put(`${url}/${staffId}/projects-access`, { enabled: true })).status, 404);
      assert.deepEqual(calls.writes, []);
    },
  });
  await withServer({
    writeError: { code: '23503' },
    run: async (url) => {
      assert.equal((await put(`${url}/${staffId}/projects-access`, { enabled: true })).status, 404);
    },
  });
  await withServer({
    writeError: { code: '42501' },
    run: async (url) => {
      assert.equal((await put(`${url}/${staffId}/projects-access`, { enabled: true })).status, 403);
    },
  });
  await withServer({
    writeError: { code: '57014' },
    run: async (url) => {
      assert.equal((await put(`${url}/${staffId}/projects-access`, { enabled: false })).status, 503);
    },
  });
});
