import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createWebsitePublicRouter } from './websitePublic.js';

const contact = {
  email: 'braunwork.hcorp@gmail.com',
  instagram_handle: 'braunwork.h',
  location: 'Dasmariñas City, Cavite, Philippines',
  phone_e164: '+639054528100',
};
const footer = {
  company_name: 'Braunwork Builders Corporation',
  service_labels: ['Modular Kitchen', 'Closet'],
};

async function withServer({ enabled = true, result, rateLimitMax, run }) {
  const calls = [];
  const logs = [];
  const store = {
    async getPublished() {
      calls.push('getPublished');
      return result ?? { data: { contact, footer }, error: null };
    },
  };
  const app = express();
  app.use('/api/website', createWebsitePublicRouter({
    enabled,
    store: enabled ? store : undefined,
    logger: { error: (...args) => logs.push(args) },
    ...(rateLimitMax ? { rateLimitMax } : {}),
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  try {
    return await run(`http://127.0.0.1:${port}/api/website/content`, { calls, logs });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test('switched off: returns data null without any database call', async () => {
  await withServer({
    enabled: false,
    run: async (url, { calls }) => {
      const response = await fetch(url);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { success: true, data: null });
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(calls, []);
    },
  });
});

test('returns published Contact and Footer content with a short public cache', async () => {
  await withServer({
    run: async (url, { calls }) => {
      const response = await fetch(url);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { success: true, data: { contact, footer } });
      assert.equal(response.headers.get('cache-control'), 'public, max-age=60');
      assert.deepEqual(calls, ['getPublished']);
    },
  });
});

test('never passes through anything beyond the known published fields', async () => {
  await withServer({
    result: {
      data: { contact, footer, extra: { secret: true } },
      error: null,
    },
    run: async (url) => {
      const body = await (await fetch(url)).json();
      assert.deepEqual(Object.keys(body.data).sort(), ['contact', 'footer']);
    },
  });
});

test('content that fails the field rules is not served', async () => {
  for (const data of [
    { contact: { ...contact, unconfirmed_fields: ['email'] }, footer },
    { contact: { ...contact, location: '<b>x</b>' }, footer },
    { contact, footer: null },
    null,
  ]) {
    await withServer({
      result: { data, error: null },
      run: async (url, { logs }) => {
        const response = await fetch(url);
        assert.equal(response.status, 503);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.deepEqual(logs, [['Website published content read failed.', { code: 'WEBSITE_CONTENT_INVALID' }]]);
      },
    });
  }
});

test('a database error returns 503 and logs the code only', async () => {
  await withServer({
    result: { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } },
    run: async (url, { logs }) => {
      const response = await fetch(url);
      assert.equal(response.status, 503);
      assert.doesNotMatch(await response.text(), /Could not find/);
      assert.deepEqual(logs, [['Website published content read failed.', { code: 'PGRST202' }]]);
    },
  });
});

test('is rate limited', async () => {
  await withServer({
    rateLimitMax: 2,
    run: async (url, { calls }) => {
      assert.equal((await fetch(url)).status, 200);
      assert.equal((await fetch(url)).status, 200);
      assert.equal((await fetch(url)).status, 429);
      assert.equal(calls.length, 2);
    },
  });
});

test('requires a store when switched on', () => {
  assert.throws(() => createWebsitePublicRouter({ enabled: true }));
});
