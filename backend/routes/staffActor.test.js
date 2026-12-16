// Activity history (A1): the acting administrator of a staff change comes
// ONLY from the verified session (req.user.id). An administrator ID that
// the browser puts into the body, the query string or its own headers is
// never used.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createStaffRouter } from './staff.js';
import { createSystemStatus } from '../services/systemStatus.js';

const adminId = '00000000-0000-4000-8000-0000000000a1';
const fakeAdminId = '00000000-0000-4000-8000-0000000000f0';
const staffId = '00000000-0000-4000-8000-000000000002';
const invitedId = '00000000-0000-4000-8000-000000000003';
const token = 'valid-token';
const profile = { id: staffId, full_name: 'Staff User', role: 'staff', can_manage_inquiries: false, is_active: true, created_at: '2026-01-01T00:00:00.000Z' };

// A fake server client; every write it receives is noted with the actor
// the router asked for.
function fakeServerClient(actor, calls, { inviteResult, inviteThrows } = {}) {
  return {
    auth: {
      admin: {
        async inviteUserByEmail(email) {
          calls.push({ actor, kind: 'invite', email });
          if (inviteThrows) throw new Error('network');
          return inviteResult ?? { data: { user: { id: invitedId } }, error: null };
        },
        async deleteUser() {
          calls.push({ actor, kind: 'delete' });
          return { error: null };
        },
      },
    },
    from(table) {
      assert.equal(table, 'staff_profiles');
      return {
        select() {
          calls.push({ actor, kind: 'list' });
          return { order: async () => ({ data: [profile], error: null }) };
        },
        upsert(values) {
          calls.push({ actor, kind: 'upsert', values });
          return { select: () => ({ single: async () => ({ data: { ...profile, ...values }, error: null }) }) };
        },
      };
    },
    async rpc(name, args) {
      calls.push({ actor, kind: 'rpc', name, args });
      return { data: [profile], error: null };
    },
  };
}

async function withServer({ signedIn = adminId, role = 'admin', clientOptions, run }) {
  const calls = []
  const made = []
  const systemStatus = createSystemStatus()
  const app = express();
  app.locals.supabase = { auth: { getUser: async (t) => (t === token ? { data: { user: { id: signedIn } }, error: null } : { data: { user: null }, error: { code: 'bad' } }) } };
  app.locals.createAuthenticatedSupabaseClient = () => ({
    from() {
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: { id: signedIn, full_name: 'Signed In', role, can_manage_inquiries: true, is_active: true }, error: null }) };
      return chain;
    },
  });
  app.use('/api/admin/staff', createStaffRouter({
    supabaseAdmin: fakeServerClient('plain', calls, clientOptions),
    supabaseAdminFor: (actorId) => {
      made.push(actorId);
      return fakeServerClient(actorId, calls, clientOptions);
    },
    inviteRedirectTo: 'https://example.test/admin/invite',
    logger: { error() {} },
    systemStatus,
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await run(`http://127.0.0.1:${server.address().port}/api/admin/staff`, { calls, made, systemStatus });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

const browserFakes = {
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
  // A browser-controlled header with a fake administrator ID, in the very
  // name the database reads; and some look-alikes.
  'x-braunwork-actor': fakeAdminId,
  'x-actor-id': fakeAdminId,
  'x-user-id': fakeAdminId,
};

test('staff update: the actor is the verified session user, never the fake header or query string', async () => {
  await withServer({
    run: async (url, { calls, made }) => {
      const response = await fetch(`${url}/${staffId}?actor_id=${fakeAdminId}&x-braunwork-actor=${fakeAdminId}`, {
        method: 'PATCH', headers: browserFakes, body: JSON.stringify({ is_active: false }),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(made, [adminId]);
      const rpc = calls.find((c) => c.kind === 'rpc');
      assert.equal(rpc.actor, adminId);
      assert.equal(rpc.name, 'admin_update_staff_profile');
      assert.ok(!JSON.stringify(calls).includes(fakeAdminId));
    },
  });
});

test('staff update: an actor field in the body is refused before any database call', async () => {
  await withServer({
    run: async (url, { calls, made }) => {
      for (const field of ['actor_id', 'actorId', 'actor_user_id', 'x-braunwork-actor']) {
        const response = await fetch(`${url}/${staffId}`, {
          method: 'PATCH', headers: browserFakes, body: JSON.stringify({ is_active: false, [field]: fakeAdminId }),
        });
        assert.equal(response.status, 400, field);
      }
      assert.deepEqual(made, []);
      assert.deepEqual(calls, []);
    },
  });
});

test('staff invitation: the profile is written with the verified session user as actor; fake fields are ignored or refused', async () => {
  await withServer({
    run: async (url, { calls, made }) => {
      const body = { email: 'new.person@example.test', full_name: 'New Person', role: 'staff', can_manage_inquiries: false };
      let response = await fetch(`${url}?actor=${fakeAdminId}`, { method: 'POST', headers: browserFakes, body: JSON.stringify(body) });
      assert.equal(response.status, 201);
      assert.deepEqual(made, [adminId]);
      assert.equal(calls.find((c) => c.kind === 'upsert').actor, adminId);
      assert.equal(calls.find((c) => c.kind === 'invite').actor, 'plain');
      assert.ok(!JSON.stringify(calls).includes(fakeAdminId));
      response = await fetch(url, { method: 'POST', headers: browserFakes, body: JSON.stringify({ ...body, actor_id: fakeAdminId }) });
      assert.equal(response.status, 400);
      assert.equal(made.length, 1);
    },
  });
});

test('a different signed-in administrator is named as themselves', async () => {
  const otherAdmin = '00000000-0000-4000-8000-0000000000b2';
  await withServer({
    signedIn: otherAdmin,
    run: async (url, { made }) => {
      const response = await fetch(`${url}/${staffId}`, { method: 'PATCH', headers: { ...browserFakes, 'x-braunwork-actor': adminId }, body: JSON.stringify({ full_name: 'Renamed' }) });
      assert.equal(response.status, 200);
      assert.deepEqual(made, [otherAdmin]);
    },
  });
});

test('a non-administrator with a fake administrator header is refused before any database call', async () => {
  await withServer({
    signedIn: staffId,
    role: 'staff',
    run: async (url, { calls, made }) => {
      const response = await fetch(`${url}/${staffId}`, { method: 'PATCH', headers: { ...browserFakes, 'x-braunwork-actor': adminId }, body: JSON.stringify({ full_name: 'X' }) });
      assert.equal(response.status, 403);
      assert.deepEqual(made, []);
      assert.deepEqual(calls, []);
    },
  });
});

test('the staff list does not need an actor and uses the plain server client', async () => {
  await withServer({
    run: async (url, { calls, made }) => {
      const response = await fetch(url, { headers: browserFakes });
      assert.equal(response.status, 200);
      assert.deepEqual(made, []);
      assert.equal(calls[0].actor, 'plain');
    },
  });
});

test('invitation outcomes are noted for the System tab: sent, failed, already exists', async () => {
  const body = JSON.stringify({ email: 'new.person@example.test', full_name: 'New Person' });
  await withServer({
    run: async (url, { systemStatus }) => {
      assert.equal(systemStatus.lastInvitation(), null);
      assert.equal((await fetch(url, { method: 'POST', headers: browserFakes, body })).status, 201);
      assert.equal(systemStatus.lastInvitation().outcome, 'sent');
      assert.match(systemStatus.lastInvitation().at, /^\d{4}-\d{2}-\d{2}T/);
    },
  });
  await withServer({
    clientOptions: { inviteResult: { data: null, error: { status: 500, code: 'unexpected_failure' } } },
    run: async (url, { systemStatus }) => {
      assert.equal((await fetch(url, { method: 'POST', headers: browserFakes, body })).status, 503);
      assert.equal(systemStatus.lastInvitation().outcome, 'failed');
    },
  });
  await withServer({
    clientOptions: { inviteResult: { data: null, error: { status: 422, code: 'email_exists' } } },
    run: async (url, { systemStatus }) => {
      assert.equal((await fetch(url, { method: 'POST', headers: browserFakes, body })).status, 409);
      assert.equal(systemStatus.lastInvitation().outcome, 'already_exists');
    },
  });
  await withServer({
    clientOptions: { inviteThrows: true },
    run: async (url, { systemStatus }) => {
      assert.equal((await fetch(url, { method: 'POST', headers: browserFakes, body })).status, 503);
      assert.equal(systemStatus.lastInvitation().outcome, 'failed');
    },
  });
});

test('without the actor client (older wiring) staff writes still work through the plain server client', async () => {
  const calls = [];
  const app = express();
  app.locals.supabase = { auth: { getUser: async () => ({ data: { user: { id: adminId } }, error: null }) } };
  app.locals.createAuthenticatedSupabaseClient = () => {
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: { id: adminId, role: 'admin', is_active: true }, error: null }) };
    return { from: () => chain };
  };
  app.use('/api/admin/staff', createStaffRouter({ supabaseAdmin: fakeServerClient('plain', calls), logger: { error() {} } }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/staff/${staffId}`, {
      method: 'PATCH', headers: browserFakes, body: JSON.stringify({ full_name: 'Renamed' }),
    });
    assert.equal(response.status, 200);
    assert.equal(calls.find((c) => c.kind === 'rpc').actor, 'plain');
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
