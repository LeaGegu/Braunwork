import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createInquiriesRouter } from './inquiries.js';

const user = { id: '00000000-0000-4000-8000-000000000001' };
const inquiryId = '00000000-0000-4000-8000-000000000002';
const inquiry = {
  id: inquiryId,
  name: 'Customer',
  email: 'customer@example.com',
  phone: null,
  category: 'General',
  subject: 'Project inquiry',
  message: 'Initial question',
  status: 'new',
  assigned_to: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

function createQuery(table, result, calls, state) {
  const filters = {};
  let assignmentFilter;
  let updateValues;
  const query = {
    select(fields, options) {
      calls.push({ table, method: 'select', fields, options });
      return this;
    },
    eq(field, value) {
      calls.push({ table, method: 'eq', field, value });
      filters[field] = value;
      return this;
    },
    is(field, value) {
      calls.push({ table, method: 'is', field, value });
      filters[field] = null;
      return this;
    },
    or(filters) {
      calls.push({ table, method: 'or', filters });
      assignmentFilter = filters;
      return this;
    },
    in(field, values) {
      calls.push({ table, method: 'in', field, values });
      return this;
    },
    lt(field, value) {
      calls.push({ table, method: 'lt', field, value });
      return this;
    },
    gte(field, value) {
      calls.push({ table, method: 'gte', field, value });
      return this;
    },
    order(field, options) {
      calls.push({ table, method: 'order', field, options });
      return this;
    },
    range(from, to) {
      calls.push({ table, method: 'range', from, to });
      return this;
    },
    update(values) {
      calls.push({ table, method: 'update', values });
      updateValues = values;
      return this;
    },
    insert(values) {
      calls.push({ table, method: 'insert', values });
      return this;
    },
    maybeSingle() {
      if (table === 'inquiries' && state?.inquiries) {
        const row = state.inquiries.find(
          (inquiryRow) => inquiryRow.id === filters.id,
        );
        const canUpdate = row && (
          !assignmentFilter ||
          (
            assignmentFilter ===
              `assigned_to.is.null,assigned_to.eq.${state.callerId}` &&
            (row.assigned_to === null || row.assigned_to === state.callerId)
          )
        );

        if (!canUpdate) {
          return Promise.resolve({ data: null, error: null });
        }

        Object.assign(row, updateValues);
        return Promise.resolve({ data: { ...row }, error: null });
      }

      return Promise.resolve(result);
    },
    single() {
      return Promise.resolve(result);
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return query;
}

async function withInquiryServer({
  profile = {
    role: 'admin',
    can_manage_inquiries: false,
    is_active: true,
  },
  userResult = { data: { user }, error: null },
  tableResults = {},
  state,
  clientError,
  rpcResult = { data: [inquiry], error: null },
  storageClient,
  replyService,
  confirmationStatusStore,
  run,
}) {
  const calls = [];
  const clientTokens = [];
  const app = express();
  app.locals.supabase = {
    auth: {
      async getUser(token) {
        clientTokens.push(token);
        return userResult;
      },
    },
  };
  app.locals.createAuthenticatedSupabaseClient = (token) => {
    clientTokens.push(token);
    if (clientError) {
      throw clientError;
    }
    return {
      from(table) {
        return createQuery(
          table,
          table === 'staff_profiles'
            ? { data: { id: user.id, ...profile }, error: null }
            : tableResults[table] ?? { data: [], error: null, count: 0 },
          calls,
          state,
        );
      },
      async rpc(name, args) {
        calls.push({ method: 'rpc', name, args });
        return typeof rpcResult === 'function'
          ? rpcResult(name, args)
          : rpcResult;
      },
    };
  };
  app.use('/api/admin/inquiries', createInquiriesRouter({
    logger: { error() {} },
    storageClient,
    replyService,
    confirmationStatusStore,
  }));
  app.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
      return res.status(400).json({
        success: false,
        message: 'Request body is invalid.',
      });
    }
    return next(error);
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  try {
    return await run(
      `http://127.0.0.1:${port}/api/admin/inquiries`,
      { calls, clientTokens },
    );
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function authHeaders() {
  return { Authorization: 'Bearer verified-access-token' };
}

function inquiryCalls(calls) {
  return calls.filter((call) => call.table !== 'staff_profiles');
}

function jsonOptions(method, body) {
  return {
    method,
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

test('requires a valid bearer token before inquiry access', async () => {
  await withInquiryServer({ run: async (url, { calls }) => {
    const response = await fetch(url);
    assert.equal(response.status, 401);
    assert.deepEqual(calls, []);
  } });
});

test('denies staff without inquiry permission and skips inquiry queries', async () => {
  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: false, is_active: true },
    run: async (url, { calls }) => {
      const response = await fetch(url, { headers: authHeaders() });
      assert.equal(response.status, 403);
      assert.deepEqual(inquiryCalls(calls), []);
    },
  });
});

test('lists inquiries with validated pagination using the caller JWT', async () => {
  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: true, is_active: true },
    tableResults: {
      inquiries: { data: [inquiry], error: null, count: 21 },
    },
    run: async (url, { calls, clientTokens }) => {
      const response = await fetch(`${url}?page=2&limit=10`, {
        headers: authHeaders(),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        success: true,
        data: [{ ...inquiry, assigned_to_name: null }],
        pagination: { page: 2, limit: 10, total: 21, totalPages: 3 },
      });
      assert.deepEqual(calls.find((call) => call.method === 'range'), {
        table: 'inquiries',
        method: 'range',
        from: 10,
        to: 19,
      });
      assert.ok(clientTokens.includes('verified-access-token'));
    },
  });
});

test('filters and sorts inquiries using the validated query parameters', async () => {
  await withInquiryServer({
    tableResults: {
      inquiries: { data: [], error: null, count: 0 },
    },
    run: async (url, { calls }) => {
      const response = await fetch(
        `${url}?search=Harley%2C%20Kitchen&status=waiting&category=Modular%20Kitchen&assigned_to=unassigned&sort=oldest`,
        { headers: authHeaders() },
      );
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        success: true,
        data: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
      });
      assert.ok(calls.some((call) =>
        call.method === 'or' &&
        call.filters === 'name.ilike."*Harley, Kitchen*",email.ilike."*Harley, Kitchen*",subject.ilike."*Harley, Kitchen*"'
      ));
      assert.ok(calls.some((call) =>
        call.method === 'eq' &&
        call.field === 'status' &&
        call.value === 'waiting'
      ));
      assert.ok(calls.some((call) =>
        call.method === 'eq' &&
        call.field === 'category' &&
        call.value === 'Modular Kitchen'
      ));
      assert.ok(calls.some((call) =>
        call.method === 'is' &&
        call.field === 'assigned_to' &&
        call.value === null
      ));
      assert.ok(calls.some((call) =>
        call.method === 'order' &&
        call.field === 'created_at' &&
        call.options.ascending === true
      ));
    },
  });
});

test('filters the list by the open and closed status groups', async () => {
  for (const [group, values] of [
    ['open', ['new', 'in_progress', 'waiting']],
    ['closed', ['resolved', 'archived']],
  ]) {
    await withInquiryServer({
      tableResults: {
        inquiries: { data: [], error: null, count: 0 },
      },
      run: async (url, { calls }) => {
        const response = await fetch(`${url}?status=${group}`, {
          headers: authHeaders(),
        });
        assert.equal(response.status, 200);
        assert.ok(calls.some((call) =>
          call.method === 'in' &&
          call.field === 'status' &&
          JSON.stringify(call.values) === JSON.stringify(values)
        ));
        assert.ok(!calls.some((call) =>
          call.method === 'eq' && call.field === 'status'
        ));
      },
    });
  }
});

test('refuses an unknown status or status group in the list query', async () => {
  for (const status of ['opened', 'all', 'OPEN', '']) {
    await withInquiryServer({
      tableResults: {
        inquiries: { data: [], error: null, count: 0 },
      },
      run: async (url, { calls }) => {
        const response = await fetch(
          `${url}?status=${encodeURIComponent(status)}`,
          { headers: authHeaders() },
        );
        assert.equal(response.status, 400);
        assert.ok(!calls.some((call) => call.table === 'inquiries'));
      },
    });
  }
});

test('returns exact summary counts for available inquiry statuses', async () => {
  await withInquiryServer({
    tableResults: {
      inquiries: { data: [], error: null, count: 0 },
    },
    run: async (url, { calls }) => {
      const response = await fetch(`${url}/summary`, {
        headers: authHeaders(),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        success: true,
        data: {
          total: 0,
          new: 0,
          in_progress: 0,
          waiting: 0,
          resolved: 0,
          archived: 0,
        },
      });
      assert.equal(
        calls.filter((call) =>
          call.method === 'select' &&
          call.options?.head === true
        ).length,
        6,
      );
    },
  });
});

function followUpDay(offsetHours = 0) {
  const start = new Date(Date.now() + offsetHours * 3600 * 1000);
  start.setUTCMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}

function followUpUrl(url, { start, end }) {
  return `${url}/follow-ups?day_start=${encodeURIComponent(start)}&day_end=${encodeURIComponent(end)}`;
}

test('returns follow-ups grouped as overdue, today and the next seven days', async () => {
  const day = followUpDay(-3);
  const row = {
    id: inquiryId,
    name: 'Customer',
    subject: 'Project inquiry',
    status: 'waiting',
    follow_up_at: day.start,
    follow_up_note: 'Call back',
  };
  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: true, is_active: true },
    tableResults: { inquiries: { data: [row], error: null, count: 7 } },
    run: async (url, { calls, clientTokens }) => {
      const response = await fetch(followUpUrl(url, day), { headers: authHeaders() });
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.deepEqual(body, {
        success: true,
        data: {
          overdue: { count: 7, items: [row] },
          today: { count: 7, items: [row] },
          upcoming: { count: 7, items: [row] },
          upcoming_days: 7,
        },
      });
      const own = inquiryCalls(calls);
      assert.equal(own.filter((call) => call.method === 'select').length, 3);
      assert.ok(own.filter((call) => call.method === 'select')
        .every((call) => call.fields === 'id, name, subject, status, follow_up_at, follow_up_note' && call.options?.count === 'exact'));
      assert.equal(own.filter((call) => call.method === 'in' && call.field === 'status' &&
        JSON.stringify(call.values) === '["new","in_progress","waiting"]').length, 3);
      const upcomingEnd = new Date(Date.parse(day.end) + 7 * 24 * 3600 * 1000).toISOString();
      assert.deepEqual(
        own.filter((call) => call.method === 'lt' || call.method === 'gte')
          .map(({ method, field, value }) => [method, field, value]),
        [
          ['lt', 'follow_up_at', day.start],
          ['gte', 'follow_up_at', day.start],
          ['lt', 'follow_up_at', day.end],
          ['gte', 'follow_up_at', day.end],
          ['lt', 'follow_up_at', upcomingEnd],
        ],
      );
      assert.ok(own.filter((call) => call.method === 'range')
        .every((call) => call.from === 0 && call.to === 4));
      assert.ok(own.some((call) => call.method === 'order' && call.field === 'follow_up_at' && call.options.ascending === true));
      assert.ok(clientTokens.includes('verified-access-token'));
    },
  });
});

test('refuses follow-up windows that are not one plausible day near now', async () => {
  const day = followUpDay();
  const later = (iso, hours) => new Date(Date.parse(iso) + hours * 3600 * 1000).toISOString();
  await withInquiryServer({
    run: async (url, { calls }) => {
      const bad = [
        `${url}/follow-ups`,
        `${url}/follow-ups?day_start=${encodeURIComponent(day.start)}`,
        `${followUpUrl(url, day)}&status=new`,
        followUpUrl(url, { start: '2026-12-16', end: day.end }),
        followUpUrl(url, { start: day.start.replace('Z', ''), end: day.end }),
        followUpUrl(url, { start: 'not-a-date', end: day.end }),
        followUpUrl(url, { start: day.start, end: later(day.start, 30) }),
        followUpUrl(url, { start: day.start, end: later(day.start, 12) }),
        followUpUrl(url, { start: day.end, end: day.start }),
        followUpUrl(url, followUpDay(24 * 5)),
        followUpUrl(url, followUpDay(-24 * 5)),
      ];
      for (const address of bad) {
        const response = await fetch(address, { headers: authHeaders() });
        assert.equal(response.status, 400, address);
      }
      assert.deepEqual(inquiryCalls(calls), []);
    },
  });
});

test('accepts a follow-up day written with a time-zone offset', async () => {
  const start = new Date(Date.now());
  start.setUTCHours(16, 0, 0, 0); // midnight in UTC+8
  if (start.getTime() > Date.now()) start.setUTCDate(start.getUTCDate() - 1);
  const pad = (n) => String(n).padStart(2, '0');
  const local = new Date(start.getTime() + 8 * 3600 * 1000);
  const text = `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}T00:00:00+08:00`;
  const end = new Date(start.getTime() + 24 * 3600 * 1000).toISOString();
  await withInquiryServer({
    tableResults: { inquiries: { data: [], error: null, count: 0 } },
    run: async (url, { calls }) => {
      const response = await fetch(followUpUrl(url, { start: text, end }), { headers: authHeaders() });
      assert.equal(response.status, 200);
      assert.ok(inquiryCalls(calls).some((call) => call.method === 'lt' && call.value === start.toISOString()));
    },
  });
});

test('denies follow-ups to staff without inquiry permission', async () => {
  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: false, is_active: true },
    run: async (url, { calls }) => {
      const response = await fetch(followUpUrl(url, followUpDay()), { headers: authHeaders() });
      assert.equal(response.status, 403);
      assert.deepEqual(inquiryCalls(calls), []);
    },
  });
});

test('reports follow-up lookup failures without database details', async () => {
  await withInquiryServer({
    tableResults: { inquiries: { data: null, error: { code: '42501', message: 'secret detail' }, count: null } },
    run: async (url) => {
      const response = await fetch(followUpUrl(url, followUpDay()), { headers: authHeaders() });
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), {
        success: false,
        message: 'Unable to access inquiry data right now.',
      });
    },
  });
});

test('lists only caller-visible eligible assignee directory entries', async () => {
  const directory = [{ id: user.id, full_name: 'Staff Member' }];
  await withInquiryServer({
    tableResults: {
      inquiry_assignee_directory: { data: directory, error: null },
    },
    run: async (url, { calls }) => {
      const response = await fetch(`${url}/assignees`, {
        headers: authHeaders(),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { success: true, data: directory });
      assert.ok(calls.some((call) =>
        call.table === 'inquiry_assignee_directory' &&
        call.method === 'order' &&
        call.field === 'full_name'
      ));
    },
  });
});

test('lists assigned staff names using only the caller-visible ID/name directory', async () => {
  const assignedInquiry = {
    ...inquiry,
    assigned_to: user.id,
  };
  await withInquiryServer({
    tableResults: {
      inquiries: { data: [assignedInquiry], error: null, count: 1 },
      inquiry_assignee_directory: {
        data: [{ id: user.id, full_name: 'Verified Staff Name' }],
        error: null,
      },
    },
    run: async (url, { calls }) => {
      const response = await fetch(url, { headers: authHeaders() });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        success: true,
        data: [{ ...assignedInquiry, assigned_to_name: 'Verified Staff Name' }],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });
      assert.deepEqual(
        calls.find((call) => call.table === 'inquiry_assignee_directory' && call.method === 'select'),
        {
          table: 'inquiry_assignee_directory',
          method: 'select',
          fields: 'id, full_name',
          options: undefined,
        },
      );
      assert.deepEqual(
        calls.find((call) => call.table === 'inquiry_assignee_directory' && call.method === 'in'),
        {
          table: 'inquiry_assignee_directory',
          method: 'in',
          field: 'id',
          values: [user.id],
        },
      );
    },
  });
});

test('hides assignee-directory database failures', async () => {
  await withInquiryServer({
    tableResults: {
      inquiries: { data: [{ ...inquiry, assigned_to: user.id }], error: null, count: 1 },
      inquiry_assignee_directory: {
        data: null,
        error: { code: '42501', message: 'private database details' },
      },
    },
    run: async (url) => {
      const response = await fetch(url, { headers: authHeaders() });
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), {
        success: false,
        message: 'Unable to access inquiry data right now.',
      });
    },
  });
});

test('rejects invalid pagination and malformed inquiry IDs', async () => {
  await withInquiryServer({ run: async (url, { calls }) => {
    const invalidPage = await fetch(`${url}?page=0`, {
      headers: authHeaders(),
    });
    assert.equal(invalidPage.status, 400);

    const invalidId = await fetch(`${url}/not-a-uuid`, {
      headers: authHeaders(),
    });
    assert.equal(invalidId.status, 400);
    assert.deepEqual(inquiryCalls(calls), []);
  } });
});

test('retrieves an inquiry and its messages', async () => {
  const messages = [{
    id: '00000000-0000-4000-8000-000000000003',
    inquiry_id: inquiryId,
    sender_id: user.id,
    message_type: 'internal_note',
    body: 'Follow up with customer',
    sender_email: null,
    recipient_email: null,
    created_at: '2026-01-02T00:00:00.000Z',
  }];
  const activities = [{
    id: 1,
    inquiry_id: inquiryId,
    actor_user_id: user.id,
    actor_name: 'Staff Member',
    activity_type: 'status_changed',
    previous_value: 'new',
    new_value: 'in_progress',
    created_at: '2026-01-03T00:00:00.000Z',
  }];
  await withInquiryServer({
    tableResults: {
      inquiries: { data: inquiry, error: null },
      inquiry_messages: { data: messages, error: null },
      inquiry_activity: { data: activities, error: null },
    },
    run: async (url, { calls }) => {
      const response = await fetch(`${url}/${inquiryId}`, {
        headers: authHeaders(),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        success: true,
        inquiry,
        messages,
        activities,
      });
      assert.match(
        calls.find((call) =>
          call.table === 'inquiries' && call.method === 'select'
        ).fields,
        /assigned_to/,
      );
    },
  });
});

test('returns not found when RLS exposes no matching inquiry', async () => {
  await withInquiryServer({
    tableResults: {
      inquiries: { data: null, error: null },
    },
    run: async (url) => {
      const response = await fetch(`${url}/${inquiryId}`, {
        headers: authHeaders(),
      });
      assert.equal(response.status, 404);
    },
  });
});

test('admin can update status regardless of can_manage_inquiries', async () => {
  const updatedInquiry = { ...inquiry, status: 'waiting' };
  await withInquiryServer({
    tableResults: {
      inquiries: { data: updatedInquiry, error: null },
    },
    run: async (url, { calls }) => {
      const response = await fetch(
        `${url}/${inquiryId}/status`,
        jsonOptions('PATCH', { status: 'waiting' }),
      );
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        success: true,
        inquiry: updatedInquiry,
      });
      const update = calls.find((call) => call.method === 'update');
      assert.equal(update.values.status, 'waiting');
      assert.equal('role' in update.values, false);
    },
  });
});

test('creates, edits, and removes follow-ups through the authenticated RPC', async () => {
  const followUpAt = '2026-03-01T10:00:00.000Z';
  await withInquiryServer({
    rpcResult: (_name, args) => ({
      data: [{
        id: inquiryId,
        follow_up_at: args.p_follow_up_at,
        follow_up_note: args.p_follow_up_note,
        updated_at: '2026-01-02T00:00:00.000Z',
      }],
      error: null,
    }),
    run: async (url, { calls, clientTokens }) => {
      for (const [date, note, expectedNote] of [
        [followUpAt, ' Create reminder ', 'Create reminder'],
        ['2026-03-02T10:00:00.000Z', 'Edit reminder', 'Edit reminder'],
        [null, null, null],
      ]) {
        const response = await fetch(
          `${url}/${inquiryId}/follow-up`,
          jsonOptions('PATCH', {
            follow_up_at: date,
            follow_up_note: note,
          }),
        );
        assert.equal(response.status, 200);
        const body = await response.json();
        assert.equal(body.success, true);
        assert.equal(body.inquiry.follow_up_at, date);
        assert.equal(body.inquiry.follow_up_note, expectedNote);
      }

      const rpcCalls = calls.filter((call) =>
        call.method === 'rpc' &&
        call.name === 'admin_update_inquiry_follow_up'
      );
      assert.deepEqual(
        rpcCalls.map(({ args }) => args),
        [
          {
            p_inquiry_id: inquiryId,
            p_follow_up_at: followUpAt,
            p_follow_up_note: 'Create reminder',
          },
          {
            p_inquiry_id: inquiryId,
            p_follow_up_at: '2026-03-02T10:00:00.000Z',
            p_follow_up_note: 'Edit reminder',
          },
          {
            p_inquiry_id: inquiryId,
            p_follow_up_at: null,
            p_follow_up_note: null,
          },
        ],
      );
      assert.equal(calls.some((call) => call.method === 'update'), false);
      assert.ok(clientTokens.includes('verified-access-token'));
    },
  });
});

test('denies inactive or unauthorized staff before follow-up updates', async () => {
  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: false, is_active: true },
    run: async (url, { calls }) => {
      const response = await fetch(
        `${url}/${inquiryId}/follow-up`,
        jsonOptions('PATCH', {
          follow_up_at: '2026-03-01T10:00:00.000Z',
          follow_up_note: 'Call customer',
        }),
      );
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), {
        success: false,
        message: 'Inquiry management access is required.',
      });
      assert.equal(calls.some((call) => call.method === 'rpc'), false);
    },
  });
});

test('handles follow-up RPC authorization, validation, and database failures safely', async (t) => {
  for (const [code, status, message] of [
    ['42501', 403, 'Inquiry management access is required.'],
    ['22023', 400, 'Provide a valid follow-up date and note, or clear both.'],
    ['XX000', 503, 'Unable to access inquiry data right now.'],
  ]) {
    await t.test(code, async () => {
      await withInquiryServer({
        rpcResult: {
          data: null,
          error: { code, message: 'private database detail' },
        },
        run: async (url, { calls }) => {
          const response = await fetch(
            `${url}/${inquiryId}/follow-up`,
            jsonOptions('PATCH', {
              follow_up_at: '2026-03-01T10:00:00.000Z',
              follow_up_note: 'Call customer',
            }),
          );
          assert.equal(response.status, status);
          const body = await response.text();
          assert.equal(body.includes('private database detail'), false);
          assert.deepEqual(JSON.parse(body), { success: false, message });
          assert.ok(calls.some((call) =>
            call.method === 'rpc' &&
            call.name === 'admin_update_inquiry_follow_up'
          ));
        },
      });
    });
  }
});

test('assigns inquiries to selected active staff with optimistic concurrency', async () => {
  const assigneeId = '00000000-0000-4000-8000-000000000099';
  const updatedInquiry = {
    id: inquiryId,
    assigned_to: assigneeId,
    updated_at: '2026-01-02T00:00:00.000Z',
  };
  await withInquiryServer({
    rpcResult: { data: [updatedInquiry], error: null },
    run: async (url, { calls, clientTokens }) => {
      const response = await fetch(
        `${url}/${inquiryId}/assignment`,
        jsonOptions('PATCH', {
          assigned_to: assigneeId,
          expected_assigned_to: null,
        }),
      );
      assert.equal(response.status, 200);
      const responseBody = await response.json();
      assert.deepEqual(responseBody, {
        success: true,
        inquiry: updatedInquiry,
      });
      assert.equal('email' in responseBody.inquiry, false);
      assert.deepEqual(calls.find((call) => call.method === 'rpc'), {
        method: 'rpc',
        name: 'admin_assign_inquiry',
        args: {
          p_inquiry_id: inquiryId,
          p_assigned_to: assigneeId,
          p_expected_assigned_to: null,
        },
      });
      assert.ok(clientTokens.includes('verified-access-token'));
    },
  });
});

test('denies staff without inquiry permission on assignment endpoint', async () => {
  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: false, is_active: true },
    run: async (url, { calls }) => {
      const response = await fetch(
        `${url}/${inquiryId}/assignment`,
        jsonOptions('PATCH', {
          assigned_to: user.id,
          expected_assigned_to: null,
        }),
      );
      assert.equal(response.status, 403);
      assert.deepEqual(inquiryCalls(calls), []);
    },
  });
});

test('requires a valid bearer token on the assignment endpoint', async () => {
  await withInquiryServer({ run: async (url, { calls }) => {
    const response = await fetch(`${url}/${inquiryId}/assignment`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assigned_to: user.id }),
    });
    assert.equal(response.status, 401);
    assert.deepEqual(inquiryCalls(calls), []);
  } });
});

test('rejects invalid assignment inquiry IDs and request bodies', async () => {
  await withInquiryServer({ run: async (url, { calls }) => {
    const invalidInquiryId = await fetch(
      `${url}/not-a-uuid/assignment`,
      jsonOptions('PATCH', {
        assigned_to: user.id,
        expected_assigned_to: null,
      }),
    );
    const missingAssignment = await fetch(
      `${url}/${inquiryId}/assignment`,
      jsonOptions('PATCH', {}),
    );
    const extraField = await fetch(
      `${url}/${inquiryId}/assignment`,
      jsonOptions('PATCH', {
        assigned_to: user.id,
        expected_assigned_to: null,
        status: 'resolved',
      }),
    );
    const invalidAssignedId = await fetch(
      `${url}/${inquiryId}/assignment`,
      jsonOptions('PATCH', {
        assigned_to: 'not-a-uuid',
        expected_assigned_to: null,
      }),
    );
    const invalidExpectedId = await fetch(
      `${url}/${inquiryId}/assignment`,
      jsonOptions('PATCH', {
        assigned_to: user.id,
        expected_assigned_to: 'not-a-uuid',
      }),
    );

    assert.equal(invalidInquiryId.status, 400);
    assert.equal(missingAssignment.status, 400);
    assert.equal(extraField.status, 400);
    assert.equal(invalidAssignedId.status, 400);
    assert.equal(invalidExpectedId.status, 400);
    assert.deepEqual(inquiryCalls(calls), []);
  } });
});

test('rejects assignment to an inactive staff profile', async () => {
  const assigneeId = '00000000-0000-4000-8000-000000000099';
  await withInquiryServer({
    rpcResult: {
      data: null,
      error: { code: 'BW003', message: 'inactive assignee' },
    },
    run: async (url, { calls }) => {
    const response = await fetch(
      `${url}/${inquiryId}/assignment`,
      jsonOptions('PATCH', {
        assigned_to: assigneeId,
        expected_assigned_to: null,
      }),
    );
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      success: false,
      message: 'Choose an active staff member for this assignment.',
    });
    assert.ok(calls.some((call) =>
      call.method === 'rpc' &&
      call.args.p_assigned_to === assigneeId
    ));
  } });
});

test('maps assignment RPC conflicts, forbidden results, and missing inquiries safely', async (t) => {
  const assignmentBody = {
    assigned_to: user.id,
    expected_assigned_to: null,
  };
  for (const [code, status, message] of [
    ['BW002', 409, 'The inquiry assignment changed. Refresh and try again.'],
    ['BW003', 400, 'Choose an active staff member for this assignment.'],
    ['P0002', 404, 'Inquiry not found.'],
    ['42501', 403, 'Inquiry management access is required.'],
  ]) {
    await t.test(code, async () => {
      await withInquiryServer({
        rpcResult: { data: null, error: { code, message: 'private detail' } },
        run: async (url, { calls }) => {
          const response = await fetch(
            `${url}/${inquiryId}/assignment`,
            jsonOptions('PATCH', assignmentBody),
          );
          assert.equal(response.status, status);
          assert.deepEqual(await response.json(), {
            success: false,
            message,
          });
          assert.ok(calls.some((call) => call.method === 'rpc'));
        },
      });
    });
  }
});

test('returns not found when assignment RPC returns no inquiry', async () => {
  await withInquiryServer({
    rpcResult: { data: [], error: null },
    run: async (url) => {
      const response = await fetch(
        `${url}/${inquiryId}/assignment`,
        jsonOptions('PATCH', {
          assigned_to: user.id,
          expected_assigned_to: null,
        }),
      );
      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), {
        success: false,
        message: 'Inquiry not found.',
      });
    },
  });
});

test('hides assignment database failures', async () => {
  await withInquiryServer({
    rpcResult: {
      data: null,
      error: { code: 'XX000', message: 'private assignment database error' },
    },
    run: async (url) => {
      const response = await fetch(
        `${url}/${inquiryId}/assignment`,
        jsonOptions('PATCH', {
          assigned_to: user.id,
          expected_assigned_to: null,
        }),
      );
      assert.equal(response.status, 503);
      const body = await response.text();
      assert.equal(body.includes('private assignment database error'), false);
      assert.deepEqual(JSON.parse(body), {
        success: false,
        message: 'Unable to access inquiry data right now.',
      });
    },
  });
});

test('rejects unsupported statuses and user-supplied update fields', async () => {
  await withInquiryServer({ run: async (url, { calls }) => {
    const invalidStatus = await fetch(
      `${url}/${inquiryId}/status`,
      jsonOptions('PATCH', { status: 'closed' }),
    );
    const extraField = await fetch(
      `${url}/${inquiryId}/status`,
      jsonOptions('PATCH', { status: 'resolved', assigned_to: user.id }),
    );
    assert.equal(invalidStatus.status, 400);
    assert.equal(extraField.status, 400);
    assert.deepEqual(inquiryCalls(calls), []);
  } });
});

test('creates only an internal note and derives its sender from auth', async () => {
  const note = {
    id: '00000000-0000-4000-8000-000000000004',
    inquiry_id: inquiryId,
    sender_id: user.id,
    message_type: 'internal_note',
    body: 'Internal follow-up',
    created_at: '2026-01-02T00:00:00.000Z',
  };
  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: true, is_active: true },
    tableResults: {
      inquiry_messages: { data: note, error: null },
    },
    run: async (url, { calls }) => {
      const response = await fetch(
        `${url}/${inquiryId}/messages`,
        jsonOptions('POST', { body: ' Internal follow-up ' }),
      );
      assert.equal(response.status, 201);
      assert.deepEqual(await response.json(), {
        success: true,
        message: note,
      });
      assert.deepEqual(calls.find((call) => call.method === 'insert').values, {
        inquiry_id: inquiryId,
        sender_id: user.id,
        message_type: 'internal_note',
        body: 'Internal follow-up',
      });
    },
  });
});

test('rejects arbitrary message fields and empty internal notes', async () => {
  await withInquiryServer({ run: async (url, { calls }) => {
    const forgedMessage = await fetch(
      `${url}/${inquiryId}/messages`,
      jsonOptions('POST', {
        body: 'Not an internal note',
        sender_id: user.id,
        message_type: 'outbound',
      }),
    );
    const emptyNote = await fetch(
      `${url}/${inquiryId}/messages`,
      jsonOptions('POST', { body: '  ' }),
    );
    assert.equal(forgedMessage.status, 400);
    assert.equal(emptyNote.status, 400);
    assert.deepEqual(inquiryCalls(calls), []);
  } });
});

test('hides database errors and returns a safe service-unavailable response', async () => {
  await withInquiryServer({
    tableResults: {
      inquiries: {
        data: null,
        error: { code: '42501', message: 'private database details' },
        count: null,
      },
    },
    run: async (url) => {
      const response = await fetch(url, { headers: authHeaders() });
      assert.equal(response.status, 503);
      const text = await response.text();
      assert.equal(text.includes('private database details'), false);
      assert.deepEqual(JSON.parse(text), {
        success: false,
        message: 'Unable to access inquiry data right now.',
      });
    },
  });
});

test('hides database errors from status updates and internal-note inserts', async () => {
  for (const scenario of [
    {
      endpoint: `${inquiryId}/status`,
      method: 'PATCH',
      body: { status: 'resolved' },
      table: 'inquiries',
    },
    {
      endpoint: `${inquiryId}/messages`,
      method: 'POST',
      body: { body: 'Private note' },
      table: 'inquiry_messages',
    },
  ]) {
    await withInquiryServer({
      tableResults: {
        [scenario.table]: {
          data: null,
          error: { code: '42501', message: 'private database details' },
        },
      },
      run: async (url) => {
        const response = await fetch(
          `${url}/${scenario.endpoint}`,
          jsonOptions(scenario.method, scenario.body),
        );
        assert.equal(response.status, 503);
        assert.equal(
          (await response.text()).includes('private database details'),
          false,
        );
      },
    });
  }
});

test('inquiry details include only attachment metadata and a protected download path', async () => {
  const message = {
    id: '00000000-0000-4000-8000-000000000003',
    inquiry_id: inquiryId,
    sender_id: null,
    message_type: 'inbound',
    body: 'Imported plain text.',
    sender_email: 'customer@example.com',
    recipient_email: 'braunwork@example.com',
    subject: 'Email subject',
    gmail_message_id: 'gmail_message_123',
    gmail_thread_id: 'gmail_thread_456',
    received_at: '2026-01-03T00:00:00.000Z',
    created_at: '2026-01-03T00:00:00.000Z',
  };
  const attachment = {
    id: '00000000-0000-4000-8000-000000000004',
    inquiry_id: inquiryId,
    message_id: message.id,
    gmail_attachment_id: 'gmail-attachment-1',
    file_name: 'drawing.png',
    mime_type: 'image/png',
    size_bytes: 4,
  };
  await withInquiryServer({
    tableResults: {
      inquiries: { data: inquiry, error: null },
      inquiry_messages: { data: [message], error: null },
      inquiry_attachments: { data: [attachment], error: null },
      inquiry_activity: { data: [], error: null },
    },
    run: async (url, { calls }) => {
      const response = await fetch(`${url}/${inquiryId}`, {
        headers: authHeaders(),
      });
      assert.equal(response.status, 200);
      const payload = await response.json();
      assert.equal(payload.messages[0].subject, 'Email subject');
      assert.equal(payload.messages[0].received_at, message.received_at);
      assert.deepEqual(payload.messages[0].attachments, [{
        id: attachment.id,
        gmail_attachment_id: attachment.gmail_attachment_id,
        file_name: attachment.file_name,
        mime_type: attachment.mime_type,
        size_bytes: attachment.size_bytes,
        download_url:
          `/api/admin/inquiries/${inquiryId}/attachments/${attachment.id}`,
      }]);
      assert.doesNotMatch(JSON.stringify(payload), /storage_path|bucket_id/);
      assert.ok(calls.some((call) =>
        call.table === 'inquiry_attachments' &&
        call.method === 'select' &&
        call.fields.includes('file_name')
      ));
    },
  });
});

test('attachment downloads require inquiry access and stream private object bytes', async () => {
  const attachmentId = '00000000-0000-4000-8000-000000000004';
  const bytes = Buffer.from([1, 2, 3, 4]);
  const attachment = {
    id: attachmentId,
    inquiry_id: inquiryId,
    message_id: '00000000-0000-4000-8000-000000000003',
    gmail_attachment_id: 'gmail-attachment-1',
    file_name: 'project drawing.png',
    mime_type: 'image/png',
    size_bytes: bytes.length,
    bucket_id: 'inquiry-attachments',
    storage_path:
      `${inquiryId}/gmail_message_123/${'a'.repeat(64)}`,
  };
  let downloadedPath;
  const storageClient = {
    from(bucketName) {
      assert.equal(bucketName, 'inquiry-attachments');
      return {
        async download(path) {
          downloadedPath = path;
          return { data: bytes, error: null };
        },
      };
    },
  };

  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: true, is_active: true },
    tableResults: {
      inquiry_attachments: { data: attachment, error: null },
    },
    storageClient,
    run: async (url) => {
      const response = await fetch(
        `${url}/${inquiryId}/attachments/${attachmentId}`,
        { headers: authHeaders() },
      );
      assert.equal(response.status, 200);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
      assert.equal(downloadedPath, attachment.storage_path);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.match(
        response.headers.get('content-disposition'),
        /filename\*=UTF-8''project%20drawing.png/,
      );
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
    },
  });

  let storageCalls = 0;
  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: false, is_active: true },
    tableResults: {
      inquiry_attachments: { data: attachment, error: null },
    },
    storageClient: {
      from() {
        storageCalls += 1;
        return { async download() { return { data: bytes, error: null }; } };
      },
    },
    run: async (url) => {
      const response = await fetch(
        `${url}/${inquiryId}/attachments/${attachmentId}`,
        { headers: authHeaders() },
      );
      assert.equal(response.status, 403);
      assert.equal(storageCalls, 0);
    },
  });
});

test('allows an active inquiry manager to request a reply with the caller JWT', async () => {
  const requestId = '00000000-0000-4000-8000-000000000003';
  const sentMessageId = '00000000-0000-4000-8000-000000000004';
  let replyArguments;
  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: true, is_active: true },
    tableResults: {
      inquiries: { data: inquiry, error: null },
    },
    replyService: {
      async sendReply(arguments_) {
        replyArguments = arguments_;
        return { messageId: sentMessageId, replayed: false };
      },
    },
    run: async (url, { clientTokens }) => {
      const response = await fetch(
        `${url}/${inquiryId}/replies`,
        jsonOptions('POST', {
          body: 'A customer-facing response.',
          request_id: requestId,
        }),
      );

      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        success: true,
        messageId: sentMessageId,
        replayed: false,
      });
      assert.equal(replyArguments.inquiry.id, inquiryId);
      assert.equal(replyArguments.userId, user.id);
      assert.equal(replyArguments.requestId, requestId);
      assert.equal(replyArguments.replyToMessage, null);
      assert.equal(replyArguments.body, 'A customer-facing response.');
      assert.ok(clientTokens.includes('verified-access-token'));
      assert.ok(replyArguments.authenticatedSupabase);
    },
  });
});

test('requires a selected inbound Gmail message to reply in an existing thread', async () => {
  const requestId = '00000000-0000-4000-8000-000000000003';
  const targetMessageId = '00000000-0000-4000-8000-000000000005';
  const target = {
    id: targetMessageId,
    inquiry_id: inquiryId,
    sender_id: null,
    message_type: 'inbound',
    body: 'Imported message',
    sender_email: 'customer@example.com',
    subject: 'Project inquiry',
    gmail_message_id: 'gmail_message_123',
    gmail_thread_id: 'gmail_thread_456',
  };
  let replyArguments;
  await withInquiryServer({
    tableResults: {
      inquiries: { data: inquiry, error: null },
      inquiry_messages: { data: target, error: null },
    },
    replyService: {
      async sendReply(arguments_) {
        replyArguments = arguments_;
        return {
          messageId: '00000000-0000-4000-8000-000000000006',
          replayed: false,
        };
      },
    },
    run: async (url, { calls }) => {
      const response = await fetch(
        `${url}/${inquiryId}/replies`,
        jsonOptions('POST', {
          body: 'Reply in the Gmail thread.',
          request_id: requestId,
          reply_to_message_id: targetMessageId,
        }),
      );
      assert.equal(response.status, 200);
      assert.equal(replyArguments.replyToMessage.id, targetMessageId);
      assert.equal(
        replyArguments.replyToMessage.gmail_thread_id,
        'gmail_thread_456',
      );
      assert.ok(calls.some(
        (call) =>
          call.table === 'inquiry_messages' &&
          call.method === 'eq' &&
          call.field === 'inquiry_id' &&
          call.value === inquiryId,
      ));
    },
  });
});

test('denies staff without inquiry permission from sending a reply', async () => {
  let sendAttempted = false;
  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: false, is_active: true },
    replyService: {
      async sendReply() {
        sendAttempted = true;
      },
    },
    run: async (url, { calls }) => {
      const response = await fetch(
        `${url}/${inquiryId}/replies`,
        jsonOptions('POST', {
          body: 'Reply',
          request_id: '00000000-0000-4000-8000-000000000003',
        }),
      );
      assert.equal(response.status, 403);
      assert.equal(sendAttempted, false);
      assert.deepEqual(inquiryCalls(calls), []);
    },
  });
});

test('inquiry details include the confirmation status (no recipient data) after the permission-checked read', async () => {
  const order = [];
  const submissionId = 'f6788f08-d47e-4607-8164-20c1aaae5095';
  await withInquiryServer({
    tableResults: {
      inquiries: { data: inquiry, error: null },
      inquiry_messages: { data: [], error: null },
      inquiry_activity: { data: [], error: null },
    },
    confirmationStatusStore: {
      async getStatus(id) {
        order.push(['status', id]);
        return {
          submissionId, status: 'unconfirmed', errorCode: 'NOT_FOUND_IN_SENT',
          sendAttempts: 1, sentChecks: 3, sentAt: null, updatedAt: '2026-11-26T12:00:00.000Z',
          recipientEmail: 'must-not-leak@example.com',
        };
      },
    },
    run: async (url, { calls }) => {
      const response = await fetch(`${url}/${inquiryId}`, { headers: authHeaders() });
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.deepEqual(body.confirmation, {
        status: 'unconfirmed', errorCode: 'NOT_FOUND_IN_SENT', sendAttempts: 1, sentChecks: 3,
        sentAt: null, updatedAt: '2026-11-26T12:00:00.000Z',
        reference: 'BWCf6788f08d47e4607816420c1aaae5095',
      });
      assert.doesNotMatch(JSON.stringify(body), /must-not-leak/);
      assert.ok(calls.some((call) => call.table === 'inquiries'));
    },
  });
  assert.deepEqual(order, [['status', inquiryId]]);
});

test('confirmation status is never looked up when the inquiry is not visible', async () => {
  let called = false;
  await withInquiryServer({
    tableResults: { inquiries: { data: null, error: null } },
    confirmationStatusStore: { async getStatus() { called = true; return null; } },
    run: async (url) => {
      const response = await fetch(`${url}/${inquiryId}`, { headers: authHeaders() });
      assert.equal(response.status, 404);
    },
  });
  await withInquiryServer({
    profile: { role: 'staff', can_manage_inquiries: false, is_active: true },
    confirmationStatusStore: { async getStatus() { called = true; return null; } },
    run: async (url) => {
      const response = await fetch(`${url}/${inquiryId}`, { headers: authHeaders() });
      assert.equal(response.status, 403);
    },
  });
  assert.equal(called, false);
});

test('a failed confirmation status lookup does not break the inquiry page', async () => {
  for (const getStatus of [async () => { throw Object.assign(new Error('x'), { code: 'PGRST301' }); },
    async () => null]) {
    await withInquiryServer({
      tableResults: {
        inquiries: { data: inquiry, error: null },
        inquiry_messages: { data: [], error: null },
        inquiry_activity: { data: [], error: null },
      },
      confirmationStatusStore: { getStatus },
      run: async (url) => {
        const response = await fetch(`${url}/${inquiryId}`, { headers: authHeaders() });
        assert.equal(response.status, 200);
        assert.equal((await response.json()).confirmation, null);
      },
    });
  }
});
