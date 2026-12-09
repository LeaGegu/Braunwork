import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebsiteContentStore } from './websiteContentStore.js';

const actorId = '00000000-0000-4000-8000-000000000001';
const targetId = '00000000-0000-4000-8000-000000000002';
const versionId = '00000000-0000-4000-8000-0000000000aa';

function createClient(result = { data: { ok: true }, error: null }) {
  const calls = [];
  return {
    calls,
    client: {
      async rpc(functionName, args) {
        calls.push({ functionName, args });
        if (result instanceof Error) {
          throw result;
        }
        return result;
      },
    },
  };
}

function sequentialIds() {
  let next = 0;
  return () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;
}

test('requires a client with rpc', () => {
  assert.throws(() => createWebsiteContentStore(undefined));
  assert.throws(() => createWebsiteContentStore({}));
});

test('read calls use the exact SQL function names and parameters', async () => {
  const { client, calls } = createClient();
  const store = createWebsiteContentStore(client);

  await store.getPublished();
  await store.listDocuments({ actorId });
  await store.getDocument({ actorId, docKey: 'contact' });
  await store.listVersions({ actorId, docKey: 'footer' });
  await store.listVersions({ actorId, docKey: 'footer', limit: 10, before: versionId });
  await store.getVersion({ actorId, versionId });

  assert.deepEqual(calls, [
    { functionName: 'website_get_published', args: {} },
    { functionName: 'website_admin_list_documents', args: { p_actor_id: actorId } },
    { functionName: 'website_admin_get_document', args: { p_actor_id: actorId, p_doc_key: 'contact' } },
    {
      functionName: 'website_list_versions',
      args: { p_actor_id: actorId, p_doc_key: 'footer', p_limit: null, p_before: null },
    },
    {
      functionName: 'website_list_versions',
      args: { p_actor_id: actorId, p_doc_key: 'footer', p_limit: 10, p_before: versionId },
    },
    { functionName: 'website_get_version', args: { p_actor_id: actorId, p_version_id: versionId } },
  ]);
});

test('changes use the exact SQL parameters and a fresh server-generated request ID each time', async () => {
  const { client, calls } = createClient();
  const store = createWebsiteContentStore(client, { createRequestId: sequentialIds() });
  const content = { company_name: 'B', service_labels: ['A'] };

  await store.saveDraft({
    actorId, docKey: 'footer', expectedRevision: 3, content, confirmFields: ['company_name'],
  });
  await store.restoreVersion({ actorId, docKey: 'footer', sourceVersionId: versionId, expectedRevision: 4 });
  await store.discardDraft({ actorId, docKey: 'footer', expectedRevision: 5 });
  await store.openPreview({ actorId, docKey: 'footer', expectedRevision: 6 });
  await store.publish({ actorId, docKey: 'footer', previewToken: 'T'.repeat(43) });
  await store.setStaffWebsiteAccess({ actorId, targetStaffId: targetId, enabled: true });

  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  assert.deepEqual(calls, [
    {
      functionName: 'website_save_draft',
      args: {
        p_actor_id: actorId, p_doc_key: 'footer', p_expected_revision: 3,
        p_content: content, p_confirm_fields: ['company_name'], p_request_id: id(1),
      },
    },
    {
      functionName: 'website_restore_version',
      args: {
        p_actor_id: actorId, p_doc_key: 'footer', p_source_version_id: versionId,
        p_expected_revision: 4, p_request_id: id(2),
      },
    },
    {
      functionName: 'website_discard_draft',
      args: { p_actor_id: actorId, p_doc_key: 'footer', p_expected_revision: 5, p_request_id: id(3) },
    },
    {
      functionName: 'website_open_preview',
      args: { p_actor_id: actorId, p_doc_key: 'footer', p_expected_revision: 6, p_request_id: id(4) },
    },
    {
      functionName: 'website_publish',
      args: { p_actor_id: actorId, p_doc_key: 'footer', p_preview_token: 'T'.repeat(43), p_request_id: id(5) },
    },
    {
      functionName: 'admin_set_staff_website_access',
      args: { p_actor_id: actorId, p_target_staff_id: targetId, p_enabled: true, p_request_id: id(6) },
    },
  ]);
});

test('the default request ID is a random UUID, different per call', async () => {
  const { client, calls } = createClient();
  const store = createWebsiteContentStore(client);
  await store.discardDraft({ actorId, docKey: 'contact', expectedRevision: 1 });
  await store.discardDraft({ actorId, docKey: 'contact', expectedRevision: 1 });
  const [first, second] = calls.map((call) => call.args.p_request_id);
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(first, second);
});

test('passes database errors through and never returns data with an error', async () => {
  const { client } = createClient({ data: { leaked: true }, error: { code: 'BW409', message: 'Changed meanwhile.' } });
  const store = createWebsiteContentStore(client);
  assert.deepEqual(
    await store.discardDraft({ actorId, docKey: 'contact', expectedRevision: 1 }),
    { data: null, error: { code: 'BW409', message: 'Changed meanwhile.' } },
  );
});

test('a thrown client error becomes an error without a code (unknown outcome)', async () => {
  const { client } = createClient(new Error('socket hang up'));
  const store = createWebsiteContentStore(client);
  assert.deepEqual(
    await store.publish({ actorId, docKey: 'contact', previewToken: 'T'.repeat(43) }),
    { data: null, error: { code: '', message: '' } },
  );
});

// D8-1 creator lookup (BE-D8-13 at the store level).
function createLookupClient(respond) {
  const queries = [];
  return {
    queries,
    client: {
      async rpc() {
        throw new Error('rpc must not be used for the creator lookup');
      },
      from(table) {
        const query = { table };
        queries.push(query);
        return {
          select(columns) {
            query.columns = columns;
            return this;
          },
          in(column, values) {
            query.in = [column, values];
            return this;
          },
          abortSignal(signal) {
            query.signal = signal;
            return respond(signal);
          },
        };
      },
    },
  };
}

test('creator lookup: staff view asks for id and role only; admin view adds full_name', async () => {
  const rows = [{ id: targetId, role: 'staff' }];
  const { client, queries } = createLookupClient(async () => ({ data: rows, error: null }));
  const store = createWebsiteContentStore(client);

  assert.deepEqual(await store.lookupCreators({ ids: [targetId], includeNames: false }), { data: rows, error: null });
  await store.lookupCreators({ ids: [actorId, targetId], includeNames: true });

  assert.deepEqual(queries.map(({ table, columns, in: filter }) => ({ table, columns, filter })), [
    { table: 'staff_profiles', columns: 'id, role', filter: ['id', [targetId]] },
    { table: 'staff_profiles', columns: 'id, full_name, role', filter: ['id', [actorId, targetId]] },
  ]);
});

test('creator lookup: errors, thrown errors and timeouts become errors', async () => {
  const failing = createLookupClient(async () => ({ data: [{ id: targetId }], error: { code: 'PGRST000' } }));
  assert.deepEqual(
    await createWebsiteContentStore(failing.client).lookupCreators({ ids: [targetId], includeNames: true }),
    { data: null, error: { code: 'PGRST000' } },
  );

  const throwing = createLookupClient(async () => {
    throw new Error('network');
  });
  assert.deepEqual(
    await createWebsiteContentStore(throwing.client).lookupCreators({ ids: [targetId], includeNames: false }),
    { data: null, error: { code: '' } },
  );

  const hanging = createLookupClient((signal) => new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve({ data: null, error: { code: '20', message: 'AbortError' } }));
  }));
  const store = createWebsiteContentStore(hanging.client, { creatorLookupTimeoutMs: 20 });
  assert.deepEqual(
    await store.lookupCreators({ ids: [targetId], includeNames: false }),
    { data: null, error: { code: 'timeout' } },
  );
});
