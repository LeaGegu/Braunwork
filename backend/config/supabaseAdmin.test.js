// The server client for staff writes names the acting administrator in
// the x-braunwork-actor header, and only a real user ID is accepted.
// No network: fetch is replaced for the test, and the URL and key are made
// up here (set before the module loads, so nothing from .env is used).
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key-not-real';
const { ACTOR_HEADER, createSupabaseAdminClient } = await import('./supabaseAdmin.js');

async function headersOfOneCall(client) {
  const realFetch = globalThis.fetch;
  let seen = null;
  globalThis.fetch = async (url, options) => {
    seen = new Headers(options?.headers);
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    await client.rpc('any_function', {});
  } finally {
    globalThis.fetch = realFetch;
  }
  return seen;
}

test('with a verified user ID, every request names it (lower case) in the actor header', async () => {
  const headers = await headersOfOneCall(createSupabaseAdminClient({ actorId: 'AAAAAAAA-0000-4000-8000-000000000001' }));
  assert.equal(ACTOR_HEADER, 'x-braunwork-actor');
  assert.equal(headers.get(ACTOR_HEADER), 'aaaaaaaa-0000-4000-8000-000000000001');
});

test('without an actor, no actor header is sent', async () => {
  const headers = await headersOfOneCall(createSupabaseAdminClient());
  assert.equal(headers.get(ACTOR_HEADER), null);
});

test('anything that is not a user ID is refused', () => {
  for (const bad of ['', 'admin', 'not-a-uuid', '00000000-0000-4000-8000-00000000000', `00000000-0000-4000-8000-000000000001\r\nx: y`, 42, null, {}]) {
    assert.throws(() => createSupabaseAdminClient({ actorId: bad }), /verified user ID/);
  }
});
