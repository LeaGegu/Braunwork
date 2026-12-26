import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAuthServiceFailure,
  isDatabaseServiceFailure,
  withOneRetry,
} from './authServiceFailure.js';

test('only a failure to reach Supabase counts as a service failure', () => {
  assert.equal(isAuthServiceFailure({ name: 'AuthRetryableFetchError', status: 0 }), true);
  assert.equal(isAuthServiceFailure({ name: 'AuthRetryableFetchError', status: 503 }), true);
  assert.equal(isAuthServiceFailure({ status: 0 }), true);
  assert.equal(isAuthServiceFailure({ status: 500 }), true);
  assert.equal(isAuthServiceFailure({ status: 524 }), true);
  assert.equal(isAuthServiceFailure({ name: 'AuthApiError', status: 400 }), false);
  assert.equal(isAuthServiceFailure({ name: 'AuthApiError', status: 401 }), false);
  assert.equal(isAuthServiceFailure({ status: 429 }), false);
  assert.equal(isAuthServiceFailure({ message: 'no status' }), false);
  assert.equal(isAuthServiceFailure(null), false);
  assert.equal(isDatabaseServiceFailure({ error: { code: '' }, status: 0 }), true);
  assert.equal(isDatabaseServiceFailure({ error: { code: '42501' }, status: 403 }), false);
  assert.equal(isDatabaseServiceFailure({ error: null, status: 0 }), false);
});

test('a quick failure is tried once more, a slow one and a success are not', async () => {
  let clock = 0;
  const now = () => clock;
  const sleep = async () => {};
  let calls = 0;
  const quick = await withOneRetry(async () => { calls += 1; return calls === 1 ? 'fail' : 'ok'; }, (r) => r === 'fail', { now, sleep });
  assert.equal(quick, 'ok');
  assert.equal(calls, 2);

  calls = 0;
  const slow = await withOneRetry(async () => { calls += 1; clock += 10_000; return 'fail'; }, (r) => r === 'fail', { now, sleep });
  assert.equal(slow, 'fail');
  assert.equal(calls, 1);

  calls = 0;
  const twice = await withOneRetry(async () => { calls += 1; return 'fail'; }, (r) => r === 'fail', { now, sleep });
  assert.equal(twice, 'fail');
  assert.equal(calls, 2);

  calls = 0;
  await withOneRetry(async () => { calls += 1; return 'ok'; }, (r) => r === 'fail', { now, sleep });
  assert.equal(calls, 1);
});
