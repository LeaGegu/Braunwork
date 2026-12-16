import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { ACTIVITY_PAGE_SIZE, createSettingsRouter, isActivityEnabled } from './settings.js';
import { createSystemStatus } from '../services/systemStatus.js';

const adminId = '00000000-0000-4000-8000-0000000000a1';
const staffId = '00000000-0000-4000-8000-000000000002';
const token = 'valid-token';

const entry = (n) => ({
  occurred_at: `2026-12-16T10:00:${String(n % 60).padStart(2, '0')}Z`, entry_key: `a${n}`, actor_name: 'Admin User',
  action: 'customer_updated', target_type: 'customer', target_id: '00000000-0000-4000-8000-00000000c001',
  target_label: 'Current Customer Name', changes: { name: 'changed' },
});

async function withServer({ role = 'admin', signedIn = adminId, rpcResult = { data: [], error: null }, options = {}, run }) {
  const rpcs = [];
  const app = express();
  app.locals.supabase = { auth: { getUser: async (t) => (t === token ? { data: { user: { id: signedIn } }, error: null } : { data: { user: null }, error: { code: 'bad' } }) } };
  app.locals.createAuthenticatedSupabaseClient = (receivedToken) => {
    assert.equal(receivedToken, token);
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: { id: signedIn, role, is_active: true }, error: null }) };
    return {
      from: () => chain,
      async rpc(name, args) {
        rpcs.push({ name, args });
        return typeof rpcResult === 'function' ? rpcResult(args) : rpcResult;
      },
    };
  };
  app.use('/api/admin/settings', createSettingsRouter({ logger: { error() {} }, ...options }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await run(`http://127.0.0.1:${server.address().port}/api/admin/settings`, { rpcs });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
const auth = { Authorization: `Bearer ${token}` };

test('the switch is on only for exactly "true"', () => {
  assert.equal(isActivityEnabled('true'), true);
  for (const value of [undefined, '', 'TRUE', 'True', '1', 'yes', ' true', 'true ']) assert.equal(isActivityEnabled(value), false);
});

test('activity: switched off answers 503 ACTIVITY_DISABLED and calls no database function', async () => {
  await withServer({
    options: { activityEnabled: false },
    run: async (url, { rpcs }) => {
      const response = await fetch(`${url}/activity`, { headers: auth });
      assert.equal(response.status, 503);
      assert.equal((await response.json()).code, 'ACTIVITY_DISABLED');
      assert.deepEqual(rpcs, []);
    },
  });
});

test('activity and system: no sign-in 401, non-administrator 403, even with a fake administrator header', async () => {
  await withServer({
    options: { activityEnabled: true },
    run: async (url, { rpcs }) => {
      assert.equal((await fetch(`${url}/activity`)).status, 401);
      assert.equal((await fetch(`${url}/system`)).status, 401);
      assert.deepEqual(rpcs, []);
    },
  });
  await withServer({
    role: 'staff',
    signedIn: staffId,
    options: { activityEnabled: true },
    run: async (url, { rpcs }) => {
      const fake = { ...auth, 'x-braunwork-actor': adminId, 'x-user-id': adminId };
      assert.equal((await fetch(`${url}/activity?q=x`, { headers: fake })).status, 403);
      assert.equal((await fetch(`${url}/system`, { headers: fake })).status, 403);
      assert.deepEqual(rpcs, []);
    },
  });
});

test('activity: reads one page with the administrator\'s own token and says whether there is more', async () => {
  await withServer({
    options: { activityEnabled: true },
    rpcResult: { data: Array.from({ length: ACTIVITY_PAGE_SIZE + 1 }, (_, i) => entry(i)), error: null },
    run: async (url, { rpcs }) => {
      const response = await fetch(`${url}/activity?q=%20current%20customer%20&offset=50`, { headers: auth });
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.data.entries.length, ACTIVITY_PAGE_SIZE);
      assert.equal(body.data.has_more, true);
      assert.equal(body.data.entries[0].target_label, 'Current Customer Name');
      assert.deepEqual(rpcs, [{ name: 'activity_list', args: { p_search: 'current customer', p_limit: ACTIVITY_PAGE_SIZE + 1, p_offset: 50 } }]);
    },
  });
  await withServer({
    options: { activityEnabled: true },
    rpcResult: { data: [entry(1)], error: null },
    run: async (url, { rpcs }) => {
      const body = await (await fetch(`${url}/activity`, { headers: auth })).json();
      assert.equal(body.data.has_more, false);
      assert.deepEqual(rpcs[0].args, { p_search: null, p_limit: ACTIVITY_PAGE_SIZE + 1, p_offset: 0 });
    },
  });
});

test('activity: invalid search or paging is refused before the database', async () => {
  await withServer({
    options: { activityEnabled: true },
    run: async (url, { rpcs }) => {
      for (const query of [`q=${'x'.repeat(101)}`, 'offset=-1', 'offset=1.5', 'offset=100001', 'offset=01', 'limit=500', 'q=a&q=b', 'q=%07']) {
        assert.equal((await fetch(`${url}/activity?${query}`, { headers: auth })).status, 400, query);
      }
      assert.deepEqual(rpcs, []);
    },
  });
});

test('activity: database refusals and a database without A1', async () => {
  for (const [error, status, code] of [
    [{ code: '42501', message: 'x' }, 403, undefined],
    [{ code: 'PGRST202', message: 'x' }, 503, 'ACTIVITY_NOT_INSTALLED'],
    [{ code: '42883', message: 'x' }, 503, 'ACTIVITY_NOT_INSTALLED'],
    [{ code: 'XX000', message: 'x' }, 503, undefined],
  ]) {
    await withServer({
      options: { activityEnabled: true },
      rpcResult: { data: null, error },
      run: async (url) => {
        const response = await fetch(`${url}/activity`, { headers: auth });
        assert.equal(response.status, status, error.code);
        assert.equal((await response.json()).code, code);
      },
    });
  }
});

test('activity: a malformed answer is not passed on', async () => {
  await withServer({
    options: { activityEnabled: true },
    rpcResult: { data: [{ entry_key: 'a1' }], error: null },
    run: async (url) => {
      assert.equal((await fetch(`${url}/activity`, { headers: auth })).status, 503);
    },
  });
});

test('system: switches, the last invitation attempt, the video tools; works with the activity switch off', async () => {
  const status = createSystemStatus();
  await withServer({
    options: {
      activityEnabled: false,
      features: { website: true, projects: true, portfolio: false, customers: true, confirmationWorker: false },
      systemStatus: status,
      checkVideoTools: async () => ({ available: true, checked_at: '2026-12-16T10:00:00.000Z' }),
    },
    run: async (url, { rpcs }) => {
      let body = await (await fetch(`${url}/system`, { headers: auth })).json();
      assert.deepEqual(body.data.features, { website: true, projects: true, portfolio: false, customers: true, activity: false });
      assert.equal(body.data.staff_invitations.last_attempt, null);
      assert.equal(body.data.backend_started_at, status.startedAt);
      assert.deepEqual(body.data.video_tools, { available: true, checked_at: '2026-12-16T10:00:00.000Z' });
      assert.deepEqual(body.data.inquiry_confirmations, { worker_on: false });
      status.recordInvitation('failed');
      body = await (await fetch(`${url}/system`, { headers: auth })).json();
      assert.equal(body.data.staff_invitations.last_attempt.outcome, 'failed');
      assert.deepEqual(rpcs, []);
    },
  });
});

test('system: a failing video check is reported as unknown, not as an error', async () => {
  await withServer({
    options: { checkVideoTools: async () => { throw new Error('boom'); } },
    run: async (url) => {
      const response = await fetch(`${url}/system`, { headers: auth });
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).data.video_tools, { available: null, checked_at: null });
    },
  });
});
