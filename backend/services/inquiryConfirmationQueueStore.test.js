import assert from 'node:assert/strict';
import test from 'node:test';
import { createInquiryConfirmationQueueStore } from './inquiryConfirmationQueueStore.js';

const SID = '00000000-0000-4000-8000-000000000001';
const TOKEN = '00000000-0000-4000-8000-0000000000aa';

function fakeClient(response) {
  const calls = [];
  return {
    calls,
    async rpc(name, args) {
      calls.push({ name, args });
      return typeof response === 'function' ? response(name, args) : response;
    },
  };
}

test('claim calls the approved function and maps its columns', async () => {
  const client = fakeClient({
    data: [{
      job_submission_id: SID,
      job_lease_token: TOKEN,
      job_action: 'send',
      job_rfc_message_id: `<${SID}@braunwork.test>`,
      job_recipient_name: 'Name',
      job_recipient_email: 'a@example.com',
    }],
    error: null,
  });
  const store = createInquiryConfirmationQueueStore(client);
  const jobs = await store.claim({ limit: 1, leaseSeconds: 120, messageIdDomain: 'braunwork.test' });
  assert.deepEqual(client.calls, [{
    name: 'claim_inquiry_confirmations',
    args: { p_limit: 1, p_lease_seconds: 120, p_message_id_domain: 'braunwork.test' },
  }]);
  assert.deepEqual(jobs, [{
    submissionId: SID,
    leaseToken: TOKEN,
    action: 'send',
    rfcMessageId: `<${SID}@braunwork.test>`,
    recipientName: 'Name',
    recipientEmail: 'a@example.com',
  }]);
});

test('claim errors expose only a safe code', async () => {
  const store = createInquiryConfirmationQueueStore(fakeClient({
    data: null, error: { code: '22023', message: 'details' },
  }));
  await assert.rejects(store.claim({ limit: 1, leaseSeconds: 120, messageIdDomain: 'x.y' }), (e) =>
    e.code === '22023' && !e.message.includes('details'));
  const odd = createInquiryConfirmationQueueStore(fakeClient({ data: { not: 'an array' }, error: null }));
  await assert.rejects(odd.claim({ limit: 1, leaseSeconds: 120, messageIdDomain: 'x.y' }), { code: 'INVALID_CLAIM_RESULT' });
});

test('complete passes the lease token and outcome and returns the boolean result', async () => {
  const client = fakeClient({ data: false, error: null });
  const store = createInquiryConfirmationQueueStore(client);
  assert.equal(await store.complete({
    submissionId: SID, leaseToken: TOKEN, outcome: 'sent',
    gmailMessageId: 'm1', gmailThreadId: 't1',
  }), false);
  assert.deepEqual(client.calls[0], {
    name: 'complete_inquiry_confirmation',
    args: {
      p_submission_id: SID, p_lease_token: TOKEN, p_outcome: 'sent',
      p_gmail_message_id: 'm1', p_gmail_thread_id: 't1', p_error_code: null,
    },
  });
});

test('complete rejects invalid input before calling the database', async () => {
  const client = fakeClient({ data: true, error: null });
  const store = createInquiryConfirmationQueueStore(client);
  for (const args of [
    { submissionId: 'x', leaseToken: TOKEN, outcome: 'sent' },
    { submissionId: SID, leaseToken: 'x', outcome: 'sent' },
    { submissionId: SID, leaseToken: TOKEN, outcome: 'resend' },
    { submissionId: SID, leaseToken: TOKEN, outcome: 'failed', errorCode: 'has space' },
  ]) {
    await assert.rejects(store.complete(args), { code: 'INVALID_COMPLETION' });
  }
  assert.equal(client.calls.length, 0);
  const bad = createInquiryConfirmationQueueStore(fakeClient({ data: 'yes', error: null }));
  await assert.rejects(bad.complete({ submissionId: SID, leaseToken: TOKEN, outcome: 'retry_later' }),
    { code: 'INVALID_COMPLETE_RESULT' });
});

test('purge calls the retention function', async () => {
  const client = fakeClient({ data: 3, error: null });
  const store = createInquiryConfirmationQueueStore(client);
  assert.equal(await store.purge(90), 3);
  assert.deepEqual(client.calls[0], {
    name: 'purge_public_inquiry_submissions', args: { p_retention_days: 90 },
  });
});

test('getStatus calls the staff-review function and returns no recipient data', async () => {
  const client = fakeClient({
    data: [{
      confirmation_submission_id: SID,
      confirmation_status: 'unconfirmed',
      confirmation_error_code: 'NOT_FOUND_IN_SENT',
      confirmation_send_attempts: 1,
      confirmation_sent_checks: 3,
      confirmation_sent_at: null,
      confirmation_updated_at: '2026-11-26T12:00:00Z',
    }],
    error: null,
  });
  const store = createInquiryConfirmationQueueStore(client);
  const inquiryId = '00000000-0000-4000-8000-0000000000bb';
  assert.deepEqual(await store.getStatus(inquiryId), {
    submissionId: SID, status: 'unconfirmed', errorCode: 'NOT_FOUND_IN_SENT',
    sendAttempts: 1, sentChecks: 3, sentAt: null, updatedAt: '2026-11-26T12:00:00Z',
  });
  assert.deepEqual(client.calls, [{
    name: 'get_inquiry_confirmation_status', args: { p_inquiry_id: inquiryId },
  }]);
});

test('getStatus: no job -> null; bad input, errors and odd results are rejected', async () => {
  const inquiryId = '00000000-0000-4000-8000-0000000000bb';
  assert.equal(await createInquiryConfirmationQueueStore(fakeClient({ data: [], error: null })).getStatus(inquiryId), null);
  const unused = fakeClient({ data: [], error: null });
  await assert.rejects(createInquiryConfirmationQueueStore(unused).getStatus('x'), { code: 'INVALID_INQUIRY_ID' });
  assert.equal(unused.calls.length, 0);
  await assert.rejects(createInquiryConfirmationQueueStore(fakeClient({ data: null, error: { code: '42501' } }))
    .getStatus(inquiryId), { code: '42501' });
  await assert.rejects(createInquiryConfirmationQueueStore(fakeClient({
    data: [{ confirmation_submission_id: SID, confirmation_status: 'sent' },
      { confirmation_submission_id: SID, confirmation_status: 'sent' }], error: null,
  })).getStatus(inquiryId), { code: 'INVALID_STATUS_RESULT' });
  await assert.rejects(createInquiryConfirmationQueueStore(fakeClient({
    data: [{ confirmation_submission_id: 'bad', confirmation_status: 'sent' }], error: null,
  })).getStatus(inquiryId), { code: 'INVALID_STATUS_RESULT' });
});
