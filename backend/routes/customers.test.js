import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createCustomersRouter } from './customers.js';

// The Customers routes with a stand-in store (no database). The database
// rules themselves are rehearsed against a real PostgreSQL by
// tools/customers-sql/rehearse-c1.mjs.

const adminId = '00000000-0000-4000-8000-000000000001';
const staffId = '00000000-0000-4000-8000-000000000002';
const customerId = '30000000-0000-4000-8000-000000000001';
const otherCustomer = '30000000-0000-4000-8000-000000000002';
const inquiryId = '40000000-0000-4000-8000-000000000001';
const projectId = '10000000-0000-4000-8000-000000000001';
const contactId = '50000000-0000-4000-8000-000000000001';
const token = 'valid-token';
const updatedAt = '2026-12-16T03:00:00.123456+00:00';

function customer(overrides = {}) {
  return {
    id: customerId, name: 'Ana Santos', company: '', location: 'Imus', notes: '', archived: false, archived_at: null,
    created_at: updatedAt, updated_at: updatedAt,
    contacts: [{ id: contactId, kind: 'email', value: 'ana@example.test', label: '', created_at: updatedAt, updated_at: updatedAt }],
    ...overrides,
  };
}

function createStore(results = {}) {
  const calls = [];
  const defaults = {
    ownProjectAccess: { data: false, error: null },
    list: { data: { items: [customer()], total: 1, page: 1, page_size: 20 }, error: null },
    summary: { data: { active: 1, archived: 0, total: 1 }, error: null },
    get: { data: customer(), error: null },
    related: { data: { inquiries: [], projects: [], activity: [] }, error: null },
    create: { data: customerId, error: null },
    update: { data: customer({ name: 'Changed' }), error: null },
    addContact: { data: { id: contactId, kind: 'phone', value: '0917 123 4567', label: '' }, error: null },
    getContact: { data: { id: contactId, kind: 'email', value: 'ana@example.test', label: '' }, error: null },
    updateContact: { data: { id: contactId, kind: 'email', value: 'new@example.test', label: 'Work' }, error: null },
    removeContact: { data: true, error: null },
    inquiry: { data: { id: inquiryId, name: 'Ana', email: 'ANA@example.test', phone: '0917 123 4567', subject: 'Kitchen', customer_id: null }, error: null },
    matches: { data: [{ ...customer(), matched_by: ['email'] }], error: null },
    linkInquiry: { data: true, error: null },
    projectsFromInquiry: { data: [], error: null },
    createProjectFromInquiry: { data: projectId, error: null },
    projectLink: { data: null, error: null },
    projectExists: { data: { id: projectId, name: 'House' }, error: null },
    setProjectLink: { data: true, error: null },
    pick: { data: [customer()], error: null },
  };
  const store = {};
  for (const method of Object.keys(defaults)) {
    store[method] = async (client, ...args) => {
      assert.equal(client.token, token, 'every database call uses the caller\'s own client');
      calls.push({ method, args });
      const result = results[method] ?? defaults[method];
      return Array.isArray(result) ? result[Math.min(calls.filter((c) => c.method === method).length, result.length) - 1] : result;
    };
  }
  return { store, calls };
}

async function withServer({ enabled = true, projects = true, role = 'admin', inquiries = false, projectEditor = false, storeResults = {}, run }) {
  const { store, calls } = createStore({ ownProjectAccess: { data: projectEditor, error: null }, ...storeResults });
  const logs = [];
  const app = express();
  const userId = role === 'admin' ? adminId : staffId;
  app.locals.supabase = {
    auth: {
      async getUser(received) {
        return received === token ? { data: { user: { id: userId } }, error: null } : { data: { user: null }, error: { message: 'bad token' } };
      },
    },
  };
  app.locals.createAuthenticatedSupabaseClient = (received) => ({
    token: received,
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return { data: { id: userId, full_name: 'User', role, can_manage_inquiries: inquiries, is_active: true }, error: null };
        },
      };
    },
  });
  app.use('/api/admin/customers', createCustomersRouter({ enabled, projectsEnabled: projects, store, logger: { error: (...args) => logs.push(args) } }));
  app.use((error, req, res, next) => (error.type === 'entity.parse.failed' ? res.status(400).json({ success: false }) : next(error)));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await run(`http://127.0.0.1:${server.address().port}/api/admin/customers`, { calls, logs });
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const auth = { authorization: `Bearer ${token}` };
const send = (url, method, body) => fetch(url, { method, headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const get = (url) => fetch(url, { headers: auth });

test('switched off: every route answers 503 CUSTOMERS_DISABLED and touches nothing', async () => {
  await withServer({ enabled: false, run: async (base, { calls }) => {
    for (const path of ['/access', '/', `/${customerId}`, `/inquiry/${inquiryId}`, `/project/${projectId}`]) {
      const response = await get(`${base}${path}`);
      assert.equal(response.status, 503);
      assert.equal((await response.json()).code, 'CUSTOMERS_DISABLED');
    }
    assert.equal(calls.length, 0);
  } });
});

test('without a login: 401', async () => {
  await withServer({ run: async (base) => {
    assert.equal((await fetch(`${base}/`)).status, 401);
    assert.equal((await fetch(`${base}/access`)).status, 401);
  } });
});

test('access: administrators and staff who manage inquiries may manage customers; project-only staff may not', async () => {
  const cases = [
    [{ role: 'admin' }, { can_manage: true, can_edit_projects: true, projects: true }],
    [{ role: 'staff', inquiries: true }, { can_manage: true, can_edit_projects: false, projects: true }],
    [{ role: 'staff', inquiries: true, projectEditor: true }, { can_manage: true, can_edit_projects: true, projects: true }],
    [{ role: 'staff', inquiries: false, projectEditor: true }, { can_manage: false, can_edit_projects: false, projects: true }],
    [{ role: 'staff', inquiries: false }, { can_manage: false, can_edit_projects: false, projects: true }],
    [{ role: 'admin', projects: false }, { can_manage: true, can_edit_projects: false, projects: false }],
  ];
  for (const [options, expected] of cases) {
    await withServer({ ...options, run: async (base) => {
      const response = await get(`${base}/access`);
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).data, expected, JSON.stringify(options));
    } });
  }
});

test('project-only staff and staff without inquiry access: every customer route answers 403 and reads nothing', async () => {
  for (const options of [{ role: 'staff', inquiries: false, projectEditor: true }, { role: 'staff', inquiries: false }]) {
    await withServer({ ...options, run: async (base, { calls }) => {
      const requests = [
        get(`${base}/`), get(`${base}/summary`), get(`${base}/${customerId}`), get(`${base}/pick?q=ana`),
        get(`${base}/inquiry/${inquiryId}`), get(`${base}/project/${projectId}`),
        send(`${base}/`, 'POST', { customer: { name: 'X' } }),
        send(`${base}/${customerId}`, 'PATCH', { expected_updated_at: updatedAt, changes: { name: 'X' } }),
        send(`${base}/${customerId}/contacts`, 'POST', { kind: 'email', value: 'x@example.test' }),
        send(`${base}/inquiry/${inquiryId}/customer`, 'PUT', { customer_id: customerId, expected_customer_id: null }),
        send(`${base}/inquiry/${inquiryId}/project`, 'POST', { project: { name: 'X', project_type: 'other' }, link_customer: false }),
        send(`${base}/project/${projectId}`, 'PUT', { customer_id: customerId, source_inquiry_id: null, expected_updated_at: null }),
      ];
      for (const response of await Promise.all(requests)) assert.equal(response.status, 403);
      assert.deepEqual(calls.map((c) => c.method).filter((m) => m !== 'ownProjectAccess'), []);
    } });
  }
});

test('list: filters are checked; a valid search goes to the store', async () => {
  await withServer({ role: 'staff', inquiries: true, run: async (base, { calls }) => {
    for (const bad of ['?filter=deleted', '?page=0', '?page=x', `?q=${'x'.repeat(101)}`, '?q=a%0Ab', '?other=1']) {
      assert.equal((await get(`${base}/${bad}`)).status, 400, bad);
    }
    const response = await get(`${base}/?q=%20Ana%20&filter=all&page=2`);
    assert.equal(response.status, 200);
    assert.deepEqual(calls.at(-1), { method: 'list', args: [{ search: 'Ana', filter: 'all', page: 2 }] });
  } });
});

test('create: the customer and its contacts are checked; duplicates in the list are refused', async () => {
  await withServer({ run: async (base, { calls }) => {
    assert.equal((await send(`${base}/`, 'POST', { customer: { name: '' } })).status, 400);
    assert.equal((await send(`${base}/`, 'POST', { customer: { name: 'Ana', extra: 1 } })).status, 400);
    assert.equal((await send(`${base}/`, 'POST', { customer: { name: 'Ana' }, contacts: [{ kind: 'email', value: 'no-at' }] })).status, 400);
    assert.equal((await send(`${base}/`, 'POST', { customer: { name: 'Ana' }, contacts: [{ kind: 'phone', value: '0917 123 4567' }, { kind: 'phone', value: '+63 917 123 4567' }] })).status, 400);
    assert.equal(calls.filter((c) => c.method === 'create').length, 0);
    const response = await send(`${base}/`, 'POST', { customer: { name: ' Ana Santos ', location: 'Imus' }, contacts: [{ kind: 'email', value: 'ana@example.test', label: 'Personal' }] });
    assert.equal(response.status, 201);
    const create = calls.find((c) => c.method === 'create');
    assert.deepEqual(create.args, [{ name: 'Ana Santos', company: '', location: 'Imus', notes: '' }, [{ kind: 'email', value: 'ana@example.test', label: 'Personal' }], null]);
  } });
});

test('database refusals become plain answers', async () => {
  const cases = [['42501', 403], ['23514', 400], ['23505', 409], ['BWC20', 400], ['BWC01', 409], ['BWC02', 409], ['BWC04', 404], ['XX000', 503]];
  for (const [code, status] of cases) {
    await withServer({ storeResults: { addContact: { data: null, error: { code } } }, run: async (base, { logs }) => {
      const response = await send(`${base}/${customerId}/contacts`, 'POST', { kind: 'phone', value: '0917 123 4567' });
      assert.equal(response.status, status, code);
      assert.equal(logs.length, status === 503 ? 1 : 0);
      if (logs.length) assert.deepEqual(logs[0][1], { code });
    } });
  }
});

test('edit: needs the time of the version on screen; someone else\'s change is a conflict; archive is a true/false', async () => {
  await withServer({ run: async (base, { calls }) => {
    assert.equal((await send(`${base}/${customerId}`, 'PATCH', { changes: { name: 'X' } })).status, 400);
    assert.equal((await send(`${base}/${customerId}`, 'PATCH', { expected_updated_at: updatedAt, changes: { archived: 'yes' } })).status, 400);
    assert.equal((await send(`${base}/${customerId}`, 'PATCH', { expected_updated_at: updatedAt, changes: { created_by: adminId } })).status, 400);
    const stale = await send(`${base}/${customerId}`, 'PATCH', { expected_updated_at: '2026-12-16T02:00:00Z', changes: { name: 'X' } });
    assert.equal(stale.status, 409);
    const ok = await send(`${base}/${customerId}`, 'PATCH', { expected_updated_at: updatedAt, changes: { archived: true, notes: 'Line 1\nLine 2' } });
    assert.equal(ok.status, 200);
    assert.deepEqual(calls.find((c) => c.method === 'update').args, [customerId, updatedAt, { notes: 'Line 1\nLine 2', archived: true }]);
  } });
});

test('contacts: the kind never changes on an edit; removing a missing contact is 404', async () => {
  await withServer({ storeResults: { removeContact: { data: false, error: null } }, run: async (base, { calls }) => {
    const edited = await send(`${base}/${customerId}/contacts/${contactId}`, 'PATCH', { value: 'new@example.test', label: 'Work' });
    assert.equal(edited.status, 200);
    assert.deepEqual(calls.find((c) => c.method === 'updateContact').args, [customerId, contactId, { value: 'new@example.test', label: 'Work' }]);
    assert.equal((await send(`${base}/${customerId}/contacts/${contactId}`, 'PATCH', { kind: 'phone' })).status, 400);
    assert.equal((await send(`${base}/${customerId}/contacts/${contactId}`, 'PATCH', { value: '0917 123 4567' })).status, 400, 'a phone number is not an email');
    assert.equal((await fetch(`${base}/${customerId}/contacts/${contactId}`, { method: 'DELETE', headers: auth })).status, 404);
  } });
});

test('inquiry card: the linked customer, suggestions from all contacts, and what of the inquiry is missing', async () => {
  await withServer({ role: 'staff', inquiries: true, storeResults: {
    inquiry: { data: { id: inquiryId, name: 'Ana', email: 'ANA@example.test', phone: '0917 123 4567', subject: 'Kitchen', customer_id: customerId }, error: null },
    matches: { data: [{ ...customer(), matched_by: ['email'] }, { ...customer({ id: otherCustomer, name: 'Ben' }), matched_by: ['email', 'phone'] }], error: null },
  }, run: async (base, { calls }) => {
    const response = await get(`${base}/inquiry/${inquiryId}`);
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(data.customer.id, customerId);
    assert.deepEqual(data.missing, { email: false, phone: true }, 'the email is already there in other letters; the phone is not');
    assert.deepEqual(data.suggestions.map((s) => s.id), [otherCustomer], 'the linked customer is not suggested again');
    assert.equal(data.can_edit_projects, false);
    assert.deepEqual(calls.find((c) => c.method === 'matches').args, [{ email: 'ANA@example.test', phone: '0917 123 4567' }]);
    assert.equal(calls.some((c) => c.method === 'linkInquiry'), false, 'looking never links');
  } });
});

test('inquiry link: only with the expected current customer; contacts from the inquiry only when asked', async () => {
  await withServer({ run: async (base, { calls }) => {
    assert.equal((await send(`${base}/inquiry/${inquiryId}/customer`, 'PUT', { customer_id: customerId })).status, 400, 'expected value missing');
    assert.equal((await send(`${base}/inquiry/${inquiryId}/customer`, 'PUT', { customer_id: null, expected_customer_id: customerId, add_email: true })).status, 400);
    assert.equal((await send(`${base}/inquiry/${inquiryId}/customer`, 'PUT', { customer_id: customerId, expected_customer_id: customerId })).status, 400);
    const plain = await send(`${base}/inquiry/${inquiryId}/customer`, 'PUT', { customer_id: customerId, expected_customer_id: null });
    assert.equal(plain.status, 200);
    assert.equal(calls.filter((c) => c.method === 'addContact').length, 0);
    const withContacts = await send(`${base}/inquiry/${inquiryId}/customer`, 'PUT', { customer_id: customerId, expected_customer_id: null, add_email: true, add_phone: true });
    assert.deepEqual((await withContacts.json()).data.contacts_added, ['email', 'phone']);
    assert.deepEqual(calls.filter((c) => c.method === 'addContact').map((c) => c.args[1]), [
      { kind: 'email', value: 'ANA@example.test', label: 'From inquiry' }, { kind: 'phone', value: '0917 123 4567', label: 'From inquiry' }]);
  } });
  await withServer({ storeResults: { linkInquiry: { data: false, error: null } }, run: async (base) => {
    const response = await send(`${base}/inquiry/${inquiryId}/customer`, 'PUT', { customer_id: null, expected_customer_id: customerId });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, 'LINK_CHANGED');
  } });
  await withServer({ storeResults: { linkInquiry: { data: null, error: { code: 'BWC01' } } }, run: async (base) => {
    const response = await send(`${base}/inquiry/${inquiryId}/customer`, 'PUT', { customer_id: customerId, expected_customer_id: null });
    assert.equal((await response.json()).code, 'CUSTOMER_ARCHIVED');
  } });
});

test('a contact from the inquiry that already exists is not an error; a failed one keeps the link and is reported', async () => {
  await withServer({ storeResults: { addContact: [{ data: null, error: { code: '23505' } }, { data: null, error: { code: 'BWC20' } }] }, run: async (base) => {
    const response = await send(`${base}/inquiry/${inquiryId}/customer`, 'PUT', { customer_id: customerId, expected_customer_id: null, add_email: true, add_phone: true });
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.deepEqual(data.contacts_added, []);
    assert.equal(data.problems.length, 1);
  } });
});

test('customer from an inquiry: created and linked in one call to the store', async () => {
  await withServer({ role: 'staff', inquiries: true, run: async (base, { calls }) => {
    const response = await send(`${base}/inquiry/${inquiryId}/customer`, 'POST', { customer: { name: 'Ana' }, contacts: [{ kind: 'email', value: 'ana@example.test' }] });
    assert.equal(response.status, 201);
    assert.equal(calls.find((c) => c.method === 'create').args[2], inquiryId);
  } });
});

test('project from an inquiry: needs project access; the project details are checked', async () => {
  const body = { project: { name: 'Kitchen', project_type: 'renovation', location: 'Imus', description: 'From the inquiry.' }, link_customer: true };
  await withServer({ role: 'staff', inquiries: true, projectEditor: false, run: async (base) => {
    assert.equal((await send(`${base}/inquiry/${inquiryId}/project`, 'POST', body)).status, 403);
  } });
  await withServer({ role: 'admin', projects: false, run: async (base) => {
    assert.equal((await send(`${base}/inquiry/${inquiryId}/project`, 'POST', body)).status, 503);
  } });
  await withServer({ role: 'staff', inquiries: true, projectEditor: true, run: async (base, { calls }) => {
    assert.equal((await send(`${base}/inquiry/${inquiryId}/project`, 'POST', { ...body, link_customer: 'yes' })).status, 400);
    assert.equal((await send(`${base}/inquiry/${inquiryId}/project`, 'POST', { ...body, project: { ...body.project, project_type: 'castle' } })).status, 400);
    const response = await send(`${base}/inquiry/${inquiryId}/project`, 'POST', body);
    assert.equal(response.status, 201);
    assert.deepEqual((await response.json()).data, { project_id: projectId });
    assert.deepEqual(calls.find((c) => c.method === 'createProjectFromInquiry').args, [inquiryId, body.project, true]);
  } });
});

test('project card: read with customer access; changing needs project access and the version on screen', async () => {
  const link = { project_id: projectId, customer_id: customerId, source_inquiry_id: null, updated_at: updatedAt, customers: { id: customerId, name: 'Ana', company: '', archived: false }, inquiries: null };
  await withServer({ role: 'staff', inquiries: true, storeResults: { projectLink: { data: link, error: null } }, run: async (base) => {
    const response = await get(`${base}/project/${projectId}`);
    assert.deepEqual((await response.json()).data, { customer: link.customers, source_inquiry: null, updated_at: updatedAt, can_edit: false });
    assert.equal((await send(`${base}/project/${projectId}`, 'PUT', { customer_id: null, source_inquiry_id: null, expected_updated_at: updatedAt })).status, 403);
  } });
  await withServer({ storeResults: { projectLink: { data: link, error: null } }, run: async (base, { calls }) => {
    assert.equal((await send(`${base}/project/${projectId}`, 'PUT', { customer_id: null, source_inquiry_id: null, expected_updated_at: null })).status, 409);
    assert.equal((await send(`${base}/project/${projectId}`, 'PUT', { customer_id: otherCustomer, source_inquiry_id: inquiryId, expected_updated_at: updatedAt })).status, 200);
    assert.deepEqual(calls.find((c) => c.method === 'setProjectLink').args, [projectId, link, { customer_id: otherCustomer, source_inquiry_id: inquiryId }]);
  } });
  await withServer({ storeResults: { projectExists: { data: null, error: null } }, run: async (base) => {
    assert.equal((await get(`${base}/project/${projectId}`)).status, 404);
  } });
});

test('ids in the address are checked before anything is read', async () => {
  await withServer({ run: async (base, { calls }) => {
    for (const path of ['/not-an-id', '/inquiry/x', '/project/x', `/${customerId}/contacts/x`]) {
      const response = path.includes('contacts') ? await fetch(`${base}${path}`, { method: 'DELETE', headers: auth }) : await get(`${base}${path}`);
      assert.equal(response.status, 404, path);
    }
    assert.deepEqual(calls.map((c) => c.method), []);
  } });
});

test('one customer: details, contacts, inquiries, projects and history together', async () => {
  await withServer({ storeResults: { related: { data: { inquiries: [{ id: inquiryId }], projects: [{ id: projectId }], activity: [{ action: 'inquiry_linked' }] }, error: null } }, run: async (base, { calls }) => {
    const { data } = await (await get(`${base}/${customerId}`)).json();
    assert.equal(data.name, 'Ana Santos');
    assert.equal(data.contacts.length, 1);
    assert.equal(data.inquiries.length, 1);
    assert.equal(data.projects.length, 1);
    assert.equal(data.activity.length, 1);
    assert.deepEqual(calls.find((c) => c.method === 'related').args, [customerId, { projects: true }]);
  } });
});
