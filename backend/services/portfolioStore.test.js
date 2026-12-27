import assert from 'node:assert/strict';
import test from 'node:test';
import { createPortfolioStore } from './portfolioStore.js';

const photoA = '20000000-0000-4000-8000-00000000000a';
const photoB = '20000000-0000-4000-8000-00000000000b';
const photoC = '20000000-0000-4000-8000-00000000000c';

function row(slug, overrides = {}, publishedAt = '2026-12-15T01:00:00+00:00') {
  return {
    slug,
    content: {
      title: `Project ${slug}`,
      description: '',
      category: '',
      location: '',
      year: null,
      cover_photo_id: photoA,
      photo_ids: [photoA],
      ...overrides,
    },
    published_at: publishedAt,
  };
}

// The database before p6_project_order.sql: no order table.
const noOrderTable = { data: null, error: { code: 'PGRST205', message: 'Could not find the table' } };

// results: what the reads of the published copies answer, one after the
// other; orderResults: the same for the reads of the order.
function fakeClient(results, orderResults = [noOrderTable]) {
  const calls = [];
  const orderCalls = [];
  let index = 0;
  let orderIndex = 0;
  return {
    calls,
    orderCalls,
    from(table) {
      return {
        async select(columns) {
          if (table === 'project_website_order') {
            orderCalls.push([table, columns]);
            const result = orderResults[Math.min(orderIndex, orderResults.length - 1)];
            orderIndex += 1;
            if (result instanceof Error) throw result;
            return result;
          }
          calls.push([table, columns]);
          const result = results[Math.min(index, results.length - 1)];
          index += 1;
          if (result instanceof Error) throw result;
          return result;
        },
      };
    },
  };
}

test('reads only the published copies, and only their public columns', async () => {
  const client = fakeClient([{ data: [row('one')], error: null }]);
  const { data, error } = await createPortfolioStore(client).published();
  assert.equal(error, null);
  assert.deepEqual(client.calls, [['project_published', 'slug, content, published_at']]);
  assert.deepEqual(data.projects.map((project) => project.slug), ['one']);
  assert.equal(data.bySlug.get('one').title, 'Project one');
  assert.deepEqual([...data.photoIds], [photoA]);
  assert.equal(data.skipped, 0);
});

test('newest work first; the photo list holds every published photo and nothing else', async () => {
  const client = fakeClient([{
    data: [
      row('old', { year: 2019 }),
      row('no-year-early', {}, '2026-01-01T00:00:00+00:00'),
      row('new', { year: 2026, photo_ids: [photoA, photoB] }),
      row('no-year-late', { cover_photo_id: photoC, photo_ids: [photoC] }, '2026-06-01T00:00:00+00:00'),
    ],
    error: null,
  }]);
  const { data } = await createPortfolioStore(client).published();
  assert.deepEqual(data.projects.map((project) => project.slug), ['new', 'old', 'no-year-late', 'no-year-early']);
  assert.deepEqual([...data.photoIds].sort(), [photoA, photoB, photoC]);
});

test('a stored copy that is not what it should be is left out and counted', async () => {
  const client = fakeClient([{
    data: [
      row('good'),
      row('Bad Slug'),
      row('no-title', { title: '' }),
      row('no-cover', { cover_photo_id: null }),
      { slug: 'extra-field', content: { ...row('x').content, internal_notes: 'secret' }, published_at: null },
      { slug: 'no-content', content: null, published_at: null },
    ],
    error: null,
  }]);
  const { data } = await createPortfolioStore(client).published();
  assert.deepEqual(data.projects.map((project) => project.slug), ['good']);
  assert.equal(data.skipped, 5);
  assert.equal(JSON.stringify(data.projects).includes('secret'), false);
});

test('kept in memory for a short time; clear() and time both end that', async () => {
  let time = 1000;
  const client = fakeClient([
    { data: [row('one')], error: null },
    { data: [], error: null },
    { data: [row('two')], error: null },
  ]);
  const store = createPortfolioStore(client, { ttlMs: 15000, now: () => time });
  assert.equal((await store.published()).data.projects.length, 1);
  time += 14999;
  assert.equal((await store.published()).data.projects.length, 1);
  assert.equal(client.calls.length, 1);
  // After a publish or unpublish through this backend.
  store.clear();
  assert.equal((await store.published()).data.projects.length, 0);
  assert.equal(client.calls.length, 2);
  time += 15000;
  assert.deepEqual((await store.published()).data.projects.map((project) => project.slug), ['two']);
  assert.equal(client.calls.length, 3);
});

test('a failed read is an error code, is not kept, and never throws', async () => {
  const client = fakeClient([
    { data: null, error: { code: '42501', message: 'permission denied for table project_published' } },
    new Error('network down'),
    { data: 'not a list', error: null },
    { data: null, error: { code: 'a code; with odd characters' } },
    { data: [row('one')], error: null },
  ]);
  const store = createPortfolioStore(client);
  assert.deepEqual(await store.published(), { data: null, error: { code: '42501' } });
  assert.deepEqual(await store.published(), { data: null, error: { code: 'unknown' } });
  assert.deepEqual(await store.published(), { data: null, error: { code: 'invalid_result' } });
  assert.deepEqual(await store.published(), { data: null, error: { code: 'unknown' } });
  assert.equal((await store.published()).data.projects.length, 1);
  assert.throws(() => createPortfolioStore(null));
});

// --- The order of the projects (p6_project_order.sql) -------------------

const early = '2026-01-01T00:00:00+00:00';
const middle = '2026-06-01T00:00:00+00:00';
const late = '2026-12-01T00:00:00+00:00';
const three = { data: [row('a', {}, early), row('b', {}, middle), row('c', {}, late)], error: null };
const slugsOf = (result) => result.data.projects.map((project) => project.slug);

test('the order is read with its one public column, and only that table besides the published copies', async () => {
  const client = fakeClient([three], [{ data: [{ slugs: [] }], error: null }]);
  await createPortfolioStore(client).published();
  assert.deepEqual(client.orderCalls, [['project_website_order', 'slugs']]);
  assert.deepEqual(client.calls, [['project_published', 'slug, content, published_at']]);
});

test('placed projects come first in their order; the others follow newest first', async () => {
  const client = fakeClient([three], [{ data: [{ slugs: ['a', 'gone', 'b'] }], error: null }]);
  const result = await createPortfolioStore(client).published();
  assert.deepEqual(slugsOf(result), ['a', 'b', 'c']);
  assert.equal(result.data.bySlug.size, 3);
});

test('no order table, an empty order and no order row all mean newest first', async () => {
  for (const answer of [noOrderTable, { data: null, error: { code: '42P01' } }, { data: [{ slugs: [] }], error: null }, { data: [], error: null }]) {
    const result = await createPortfolioStore(fakeClient([three], [answer])).published();
    assert.deepEqual(slugsOf(result), ['c', 'b', 'a']);
  }
});

test('a failed read of the order never fails the list: the order last read is used', async () => {
  let time = 0;
  const client = fakeClient([three], [
    { data: null, error: { code: '57014' } },
    { data: [{ slugs: ['a'] }], error: null },
    new Error('network down'),
    { data: [{ slugs: 'not a list' }], error: null },
    { data: null, error: { code: '42501' } },
    { data: [{ slugs: ['b', 7, null] }], error: null },
    noOrderTable,
  ]);
  const store = createPortfolioStore(client, { ttlMs: 10, now: () => time });
  const next = async () => {
    time += 10;
    return slugsOf(await store.published());
  };
  // Nothing was read yet: newest first.
  assert.deepEqual(await next(), ['c', 'b', 'a']);
  assert.deepEqual(await next(), ['a', 'c', 'b']);
  // Three failed reads keep the order of the last good one.
  assert.deepEqual(await next(), ['a', 'c', 'b']);
  assert.deepEqual(await next(), ['a', 'c', 'b']);
  assert.deepEqual(await next(), ['a', 'c', 'b']);
  assert.deepEqual(await next(), ['b', 'c', 'a']);
  assert.deepEqual(await next(), ['c', 'b', 'a']);
});

test('a failed read of the published copies is still an error, whatever the order answers', async () => {
  const client = fakeClient(
    [{ data: null, error: { code: '42501' } }],
    [{ data: [{ slugs: ['a'] }], error: null }],
  );
  assert.deepEqual(await createPortfolioStore(client).published(), { data: null, error: { code: '42501' } });
});
