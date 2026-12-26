import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import {
  createPublicInquiriesRouter,
} from './publicInquiries.js';
import { createPublicInquirySubmitter } from '../config/supabaseAdmin.js';

const validInquiry = {
  submission_id: '00000000-0000-4000-8000-000000000009',
  name: '  Jane Customer ',
  email: '  JANE@example.com ',
  category: 'General',
  subject: '  Project question ',
  message: '  I would like to learn more. ',
};

const INQUIRY_ID = '11111111-1111-4111-8111-111111111111';
const createdResult = {
  data: [{ submitted_inquiry_id: INQUIRY_ID, submission_result: 'created' }],
  error: null,
};

async function withServer(options, run) {
  const app = express();
  app.use(
    '/api/inquiries',
    createPublicInquiriesRouter({
      logger: { error() {} },
      ...options,
    }),
  );
  app.use(express.json());
  app.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({
        success: false,
        message: 'Request body must be valid JSON.',
      });
    }
    if (error.type === 'entity.too.large') {
      return res.status(400).json({
        success: false,
        message: 'Request body exceeds the allowed size.',
      });
    }
    return next(error);
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  try {
    return await run(`http://127.0.0.1:${port}/api/inquiries`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function postJson(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('submits a normalized inquiry with its submission ID through the idempotent RPC', async () => {
  let rpcCall;
  const adminClient = {
    async rpc(functionName, args) {
      rpcCall = { functionName, args };
      return createdResult;
    },
  };
  const submitPublicInquiry = createPublicInquirySubmitter(adminClient);

  await withServer({ submitPublicInquiry }, async (url) => {
    const response = await postJson(url, {
      ...validInquiry,
      submission_id: validInquiry.submission_id.toUpperCase(),
      phone: '  +1 555 0100 ',
    });

    assert.equal(response.status, 201);
    const body = await response.json();
    assert.deepEqual(body, {
      success: true,
      message: 'Your inquiry has been submitted.',
    });
    // The inquiry ID is never returned to the browser.
    assert.equal(JSON.stringify(body).includes(INQUIRY_ID), false);
  });

  assert.deepEqual(rpcCall, {
    functionName: 'submit_public_inquiry_idempotent',
    args: {
      p_submission_id: validInquiry.submission_id,
      p_name: 'Jane Customer',
      p_email: 'jane@example.com',
      p_phone: '+1 555 0100',
      p_category: 'General',
      p_subject: 'Project question',
      p_message: 'I would like to learn more.',
    },
  });
});

test('a duplicate submission gets the same success response, without the inquiry ID', async () => {
  await withServer({
    submitPublicInquiry: async () => ({
      data: [{ submitted_inquiry_id: INQUIRY_ID, submission_result: 'duplicate' }],
      error: null,
    }),
  }, async (url) => {
    const response = await postJson(url, validInquiry);
    const body = await response.json();
    assert.equal(response.status, 201);
    assert.deepEqual(body, {
      success: true,
      message: 'Your inquiry has been submitted.',
    });
    assert.equal(JSON.stringify(body).includes(INQUIRY_ID), false);
  });
});

test('accepts a single-object result as well as a one-row array', async () => {
  await withServer({
    submitPublicInquiry: async () => ({
      data: { submitted_inquiry_id: INQUIRY_ID, submission_result: 'created' },
      error: null,
    }),
  }, async (url) => {
    assert.equal((await postJson(url, validInquiry)).status, 201);
  });
});

test('an inquiry that was deleted since the first submission returns 410', async () => {
  await withServer({
    submitPublicInquiry: async () => ({
      data: [{ submitted_inquiry_id: null, submission_result: 'inquiry_deleted' }],
      error: null,
    }),
  }, async (url) => {
    const response = await postJson(url, validInquiry);
    assert.equal(response.status, 410);
    assert.deepEqual(await response.json(), {
      success: false,
      message:
        'This inquiry was received earlier but is no longer open. Please submit a new inquiry if you still need help.',
    });
  });
});

test('maps database error codes to safe public responses', async () => {
  const cases = [
    ['BW409', 409, 'Please review your details and submit again.'],
    ['22023', 400, 'Please check your details and try again.'],
    ['40001', 503, 'Unable to submit your inquiry right now. Please try again later.'],
    ['XX000', 503, 'Unable to submit your inquiry right now. Please try again later.'],
    ['toString', 503, 'Unable to submit your inquiry right now. Please try again later.'],
  ];
  for (const [code, status, message] of cases) {
    const logs = [];
    await withServer({
      logger: { error: (...arguments_) => logs.push(arguments_) },
      submitPublicInquiry: async () => ({
        data: null,
        error: { code, message: 'sensitive database details', details: 'row data' },
      }),
    }, async (url) => {
      const response = await postJson(url, validInquiry);
      const body = await response.json();
      assert.equal(response.status, status, code);
      assert.deepEqual(body, { success: false, message }, code);
    });
    assert.doesNotMatch(JSON.stringify(logs), /sensitive database details|row data/);
  }
});

test('an unexpected or empty RPC result is treated as unavailable', async () => {
  const results = [
    { data: null, error: null },
    { data: [], error: null },
    { data: [{ submission_result: 'created' }, { submission_result: 'created' }], error: null },
    { data: [{ submitted_inquiry_id: INQUIRY_ID, submission_result: 'saved' }], error: null },
  ];
  for (const result of results) {
    await withServer({ submitPublicInquiry: async () => result }, async (url) => {
      const response = await postJson(url, validInquiry);
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), {
        success: false,
        message: 'Unable to submit your inquiry right now. Please try again later.',
      });
    });
  }
});

test('rejects missing required fields without calling Supabase', async () => {
  let called = false;
  await withServer({
    submitPublicInquiry: async () => {
      called = true;
      return { error: null };
    },
  }, async (url) => {
    const response = await postJson(url, { ...validInquiry, subject: ' ' });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).success, false);
  });
  assert.equal(called, false);
});

test('rejects an invalid email address', async () => {
  await withServer({
    submitPublicInquiry: async () => createdResult,
  }, async (url) => {
    const response = await postJson(url, {
      ...validInquiry,
      email: 'not-an-email',
    });
    assert.equal(response.status, 400);
  });
});

test('rejects a missing or malformed submission identifier', async () => {
  let called = false;
  await withServer({
    submitPublicInquiry: async () => {
      called = true;
      return { error: null };
    },
  }, async (url) => {
    const response = await postJson(url, {
      ...validInquiry,
      submission_id: 'not-a-uuid',
    });
    assert.equal(response.status, 400);
  });
  assert.equal(called, false);
});

test('rejects excessively long input', async () => {
  await withServer({
    submitPublicInquiry: async () => createdResult,
  }, async (url) => {
    const response = await postJson(url, {
      ...validInquiry,
      message: 'x'.repeat(5001),
    });
    assert.equal(response.status, 400);
  });
});

test('rejects database-controlled and unknown fields', async () => {
  await withServer({
    submitPublicInquiry: async () => createdResult,
  }, async (url) => {
    const response = await postJson(url, {
      ...validInquiry,
      status: 'resolved',
    });
    assert.equal(response.status, 400);
  });
});

test('rejects invalid JSON and non-object request bodies', async () => {
  await withServer({
    submitPublicInquiry: async () => createdResult,
  }, async (url) => {
    const malformed = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid',
    });
    assert.equal(malformed.status, 400);

    const arrayBody = await postJson(url, [validInquiry]);
    assert.equal(arrayBody.status, 400);
  });
});

test('rejects a request body that exceeds the JSON parser limit', async () => {
  await withServer({
    submitPublicInquiry: async () => createdResult,
  }, async (url) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'x'.repeat(110_000) }),
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      success: false,
      message: 'Request body exceeds the allowed size.',
    });
  });
});

test('returns 429 after the configured request limit', async () => {
  await withServer({
    submitPublicInquiry: async () => createdResult,
    rateLimitWindowMs: 60_000,
    rateLimitMax: 1,
  }, async (url) => {
    const first = await postJson(url, validInquiry);
    const second = await postJson(url, validInquiry);
    assert.equal(first.status, 201);
    assert.equal(second.status, 429);
  });
});

test('does not expose Supabase RPC errors', async () => {
  await withServer({
    submitPublicInquiry: async () => ({
      error: { message: 'sensitive database details' },
    }),
  }, async (url) => {
    const response = await postJson(url, validInquiry);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      success: false,
      message: 'Unable to submit your inquiry right now. Please try again later.',
    });
  });
});

test('does not expose a thrown RPC exception', async () => {
  await withServer({
    submitPublicInquiry: async () => {
      throw new Error('sensitive database exception details');
    },
  }, async (url) => {
    const response = await postJson(url, validInquiry);
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.deepEqual(body, {
      success: false,
      message: 'Unable to submit your inquiry right now. Please try again later.',
    });
    assert.equal(
      JSON.stringify(body).includes('sensitive database exception details'),
      false,
    );
  });
});

test('converts an empty optional phone value to null', async () => {
  let receivedArguments;
  await withServer({
    submitPublicInquiry: async (args) => {
      receivedArguments = args;
      return createdResult;
    },
  }, async (url) => {
    const response = await postJson(url, { ...validInquiry, phone: ' ' });
    assert.equal(response.status, 201);
  });
  assert.equal(receivedArguments.p_phone, null);
});

test('wakes the email worker after a saved inquiry, after the answer, and never fails the request', async () => {
  const adminClient = { async rpc() { return createdResult; } };
  const submitPublicInquiry = createPublicInquirySubmitter(adminClient);
  let wakes = 0;
  await withServer({ submitPublicInquiry, onInquirySaved: () => { wakes += 1; } }, async (url) => {
    const response = await postJson(url, validInquiry);
    assert.equal(response.status, 201);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(wakes, 1);
  });
  await withServer({ submitPublicInquiry, onInquirySaved: () => { throw new Error('private'); } }, async (url) => {
    const response = await postJson(url, validInquiry);
    assert.equal(response.status, 201);
    assert.equal((await response.text()).includes('private'), false);
  });
});

test('does not wake the email worker when nothing was saved', async () => {
  let wakes = 0;
  const failing = createPublicInquirySubmitter({ async rpc() { return { data: null, error: { code: 'XX000' } }; } });
  await withServer({ submitPublicInquiry: failing, onInquirySaved: () => { wakes += 1; } }, async (url) => {
    const response = await postJson(url, validInquiry);
    assert.equal(response.status, 503);
    const invalid = await postJson(url, { ...validInquiry, email: 'not-an-email' });
    assert.equal(invalid.status, 400);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(wakes, 0);
  });
});
