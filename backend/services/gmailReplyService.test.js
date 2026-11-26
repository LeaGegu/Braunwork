import assert from 'node:assert/strict';
import test from 'node:test';
import { createGmailReplyService } from './gmailReplyService.js';

const inquiryId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';
const requestId = '00000000-0000-4000-8000-000000000003';
const replyToMessageId = '00000000-0000-4000-8000-000000000004';
const inquiry = {
  id: inquiryId,
  email: 'customer@example.com',
  subject: 'A project question',
};
const replyToMessage = {
  id: replyToMessageId,
  message_type: 'inbound',
  sender_id: null,
  sender_email: 'customer@example.com',
  subject: 'A project question',
  gmail_message_id: 'gmail_message_123',
  gmail_thread_id: 'gmail_thread_456',
};
const rfcMessageId = `<${requestId}@test.local>`;

function createContext({
  reserveRow = {
    request_status: 'sending',
    is_new: true,
    rfc_message_id: rfcMessageId,
    sent_gmail_message_id: null,
    sent_gmail_thread_id: null,
    outbound_message_id: null,
  },
  sentMessage = {
    gmailMessageId: 'gmail_sent_123',
    gmailThreadId: 'gmail_thread_456',
  },
  sendError,
  outcomeError,
  candidates = [],
  searchError,
  context = {
    gmailMessageId: replyToMessage.gmail_message_id,
    gmailThreadId: replyToMessage.gmail_thread_id,
    senderEmail: replyToMessage.sender_email,
    subject: replyToMessage.subject,
    inReplyTo: '<original@example.com>',
    references: '<first@example.com> <original@example.com>',
  },
} = {}) {
  const calls = [];
  const logs = [];
  const importer = {
    async getConnectedMailbox() {
      return 'braunwork@example.com';
    },
    async getReplyContext(messageId) {
      calls.push({ method: 'getReplyContext', messageId });
      return context;
    },
    async sendMessage(arguments_) {
      calls.push({ method: 'sendMessage', arguments_ });
      if (sendError) {
        throw sendError;
      }
      return sentMessage;
    },
    async findSentMessagesByReference(value) {
      calls.push({ method: 'findSentMessagesByReference', value });
      if (searchError) {
        throw searchError;
      }
      return typeof candidates === 'function' ? candidates() : candidates;
    },
  };
  const authenticatedSupabase = {
    async rpc(name, args) {
      calls.push({ method: 'rpc', client: 'authenticated', name, args });
      if (name === 'reserve_gmail_reply') {
        return { data: [reserveRow], error: null };
      }
      return {
        data: null,
        error: { code: '42501', message: 'Backend-only RPC was called with user credentials.' },
      };
    },
  };
  const outcomeSupabase = {
    async rpc(name, args) {
      calls.push({ method: 'rpc', client: 'backend', name, args });
      if (name === 'complete_gmail_reply') {
        return { data: '00000000-0000-4000-8000-000000000005', error: null };
      }
      if (name === 'set_gmail_reply_outcome' && outcomeError) {
        return { data: null, error: outcomeError };
      }
      return { data: null, error: null };
    },
  };
  const service = createGmailReplyService({
    messageImporter: importer,
    outcomeSupabase,
    messageIdDomain: 'test.local',
    logger: {
      error(message, details) {
        logs.push({ message, details });
      },
    },
  });
  return { service, calls, logs, authenticatedSupabase, outcomeSupabase };
}

const replyReference = `BWR${requestId.replaceAll('-', '')}`;
const uncertainRow = {
  request_status: 'uncertain',
  is_new: false,
  rfc_message_id: rfcMessageId,
  sent_gmail_message_id: null,
  sent_gmail_thread_id: null,
  outbound_message_id: null,
};
// A Sent-folder copy as described by findSentMessagesByReference. Gmail
// replaced our Message-ID, which the lookup no longer depends on.
function sentCopy(overrides = {}) {
  return {
    gmailMessageId: 'gmail_sent_123',
    gmailThreadId: 'gmail_thread_456',
    recipients: ['customer@example.com'],
    subject: 'Re: A project question',
    containsReference: true,
    internalDate: '1700000000000',
    ...overrides,
  };
}

function sendOptions(context, target = replyToMessage) {
  return {
    authenticatedSupabase: context.authenticatedSupabase,
    inquiry,
    userId,
    requestId,
    replyToMessage: target,
    body: '  We received your message.  ',
  };
}

test('sends a Gmail reply with thread headers and persists only after confirmation', async () => {
  const context = createContext();
  const result = await context.service.sendReply(sendOptions(context));
  const sendCall = context.calls.find((call) => call.method === 'sendMessage');
  const rawMessage = Buffer.from(
    sendCall.arguments_.raw,
    'base64url',
  ).toString('utf8');

  assert.equal(result.messageId, '00000000-0000-4000-8000-000000000005');
  assert.equal(result.replayed, false);
  assert.equal(sendCall.arguments_.threadId, 'gmail_thread_456');
  assert.match(rawMessage, /To: customer@example\.com/);
  assert.match(rawMessage, /From: braunwork@example\.com/);
  assert.match(rawMessage, /In-Reply-To: <original@example\.com>/);
  assert.match(
    rawMessage,
    /References: <first@example\.com> <original@example\.com>/,
  );
  assert.match(
    rawMessage,
    new RegExp(`Message-ID: <${requestId}@test\\.local>`),
  );
  assert.ok(
    context.calls.findIndex((call) => call.name === 'complete_gmail_reply') >
      context.calls.findIndex((call) => call.method === 'sendMessage'),
  );
  assert.equal(context.calls.filter((call) => call.method === 'sendMessage').length, 1);
  const reserveCall = context.calls.find(
    (call) => call.name === 'reserve_gmail_reply',
  );
  assert.deepEqual(Object.keys(reserveCall.args).sort(), [
    'p_body',
    'p_in_reply_to',
    'p_inquiry_id',
    'p_payload_hash',
    'p_recipient_email',
    'p_references_header',
    'p_reply_to_message_id',
    'p_request_id',
    'p_requested_thread_id',
    'p_rfc_message_id',
    'p_sender_email',
    'p_subject',
  ]);
  const completeCall = context.calls.find(
    (call) => call.name === 'complete_gmail_reply',
  );
  assert.deepEqual(Object.keys(completeCall.args).sort(), [
    'p_actor_id',
    'p_gmail_message_id',
    'p_gmail_thread_id',
    'p_request_id',
    'p_sent_at',
  ]);
  assert.equal(reserveCall.client, 'authenticated');
  assert.equal(completeCall.client, 'backend');
  assert.equal(completeCall.args.p_actor_id, userId);
});

test('reconciles an earlier ambiguous send without sending a duplicate', async () => {
  const context = createContext({
    reserveRow: {
      request_status: 'uncertain',
      is_new: false,
      rfc_message_id: rfcMessageId,
      sent_gmail_message_id: null,
      sent_gmail_thread_id: null,
      outbound_message_id: null,
    },
    candidates: [sentCopy()],
  });

  const result = await context.service.sendReply(sendOptions(context));
  assert.equal(result.replayed, true);
  assert.equal(
    context.calls.filter((call) => call.method === 'sendMessage').length,
    0,
  );
  assert.equal(
    context.calls.filter((call) => call.name === 'complete_gmail_reply').length,
    1,
  );
});

test('does not resend an unresolved message and marks its outcome uncertain', async () => {
  const context = createContext({
    reserveRow: {
      request_status: 'sending',
      is_new: false,
      rfc_message_id: rfcMessageId,
      sent_gmail_message_id: null,
      sent_gmail_thread_id: null,
      outbound_message_id: null,
    },
  });

  await assert.rejects(
    context.service.sendReply(sendOptions(context)),
    { code: 'SEND_OUTCOME_UNKNOWN' },
  );
  assert.equal(
    context.calls.filter((call) => call.method === 'sendMessage').length,
    0,
  );
  assert.ok(context.calls.some(
    (call) =>
      call.name === 'set_gmail_reply_outcome' &&
      call.args.p_outcome === 'uncertain',
  ));
  assert.equal(
    context.calls.find((call) =>
      call.name === 'set_gmail_reply_outcome'
    ).client,
    'backend',
  );
});

test('does not reconcile an ambiguous reply to a different Gmail thread', async () => {
  const context = createContext({
    reserveRow: {
      request_status: 'uncertain',
      is_new: false,
      rfc_message_id: rfcMessageId,
      sent_gmail_message_id: null,
      sent_gmail_thread_id: null,
      outbound_message_id: null,
    },
    candidates: [sentCopy({ gmailThreadId: 'different_thread' })],
  });

  await assert.rejects(
    context.service.sendReply(sendOptions(context)),
    { code: 'SEND_OUTCOME_UNKNOWN' },
  );
  assert.equal(
    context.calls.filter((call) => call.method === 'sendMessage').length,
    0,
  );
  assert.equal(
    context.calls.filter((call) => call.name === 'complete_gmail_reply').length,
    0,
  );
});

test('keeps a confirmed Gmail thread mismatch in an unknown outcome state', async () => {
  const context = createContext({
    sentMessage: {
      gmailMessageId: 'gmail_sent_123',
      gmailThreadId: 'different_thread',
    },
  });

  await assert.rejects(
    context.service.sendReply(sendOptions(context)),
    { code: 'SEND_OUTCOME_UNKNOWN' },
  );
  assert.equal(
    context.calls.filter((call) => call.name === 'complete_gmail_reply').length,
    0,
  );
  assert.ok(context.calls.some(
    (call) =>
      call.name === 'set_gmail_reply_outcome' &&
      call.args.p_outcome === 'uncertain',
  ));
});

test('does not create a fresh reply when the inquiry has no valid email', async () => {
  const context = createContext();

  await assert.rejects(
    context.service.sendReply({
      ...sendOptions(context, null),
      inquiry: { ...inquiry, email: '  ' },
    }),
    { code: 'INVALID_REPLY_TARGET' },
  );
  assert.equal(
    context.calls.filter((call) => call.name === 'reserve_gmail_reply').length,
    0,
  );
  assert.equal(context.calls.filter((call) => call.method === 'sendMessage').length, 0);
});

test('records no outbound message after a definitive Gmail send failure', async () => {
  const secretError = new Error('Provider details and private token');
  secretError.status = 403;
  const context = createContext({ sendError: secretError });

  await assert.rejects(
    context.service.sendReply(sendOptions(context)),
    (error) => {
      assert.equal(error.code, 'GMAIL_SEND_FAILED');
      assert.doesNotMatch(error.message, /Provider|token|private/);
      return true;
    },
  );
  assert.equal(
    context.calls.filter((call) => call.name === 'complete_gmail_reply').length,
    0,
  );
  assert.ok(context.calls.some(
    (call) =>
      call.name === 'set_gmail_reply_outcome' &&
      call.args.p_outcome === 'failed',
  ));
  const outcomeCall = context.calls.find(
    (call) => call.name === 'set_gmail_reply_outcome',
  );
  assert.deepEqual(Object.keys(outcomeCall.args).sort(), [
    'p_actor_id',
    'p_outcome',
    'p_request_id',
  ]);
  assert.equal(outcomeCall.client, 'backend');
  assert.equal(outcomeCall.args.p_actor_id, userId);
  assert.deepEqual(context.logs, [{
    message: 'Gmail reply send was rejected.',
    details: { status: 403 },
  }]);
  assert.doesNotMatch(JSON.stringify(context.logs), /Provider details|private token/);
});

test('logs only the HTTP status for an ambiguous Gmail send', async () => {
  const secretError = new Error('Provider details and private token');
  secretError.status = 503;
  const context = createContext({ sendError: secretError });

  await assert.rejects(
    context.service.sendReply(sendOptions(context)),
    { code: 'SEND_OUTCOME_UNKNOWN' },
  );
  assert.deepEqual(context.logs, [{
    message: 'Gmail reply delivery could not be confirmed.',
    details: { status: 503 },
  }]);
  assert.doesNotMatch(JSON.stringify(context.logs), /Provider details|private token/);
});

test('does not report a definite send failure if failed status was not recorded', async () => {
  const secretError = new Error('Provider details and private token');
  secretError.status = 403;
  const context = createContext({
    sendError: secretError,
    outcomeError: { code: '22023', message: 'Attempt is already uncertain.' },
  });

  await assert.rejects(
    context.service.sendReply(sendOptions(context)),
    { code: 'SEND_OUTCOME_UNKNOWN' },
  );
  assert.equal(
    context.calls.filter((call) => call.name === 'complete_gmail_reply').length,
    0,
  );
});

test('uses a fresh Gmail thread for a website inquiry without inventing RFC headers', async () => {
  const context = createContext();
  const result = await context.service.sendReply(
    sendOptions(context, null),
  );
  const sendCall = context.calls.find((call) => call.method === 'sendMessage');
  const rawMessage = Buffer.from(
    sendCall.arguments_.raw,
    'base64url',
  ).toString('utf8');

  assert.equal(result.replayed, false);
  assert.equal(sendCall.arguments_.threadId, null);
  assert.doesNotMatch(rawMessage, /In-Reply-To:|References:/);
  const reserve = context.calls.find(
    (call) => call.name === 'reserve_gmail_reply',
  );
  assert.equal(reserve.args.p_requested_thread_id, null);
  assert.equal(reserve.args.p_reply_to_message_id, null);
});

test('ends every sent reply with the stable reference line; stored body and hash do not include it', async () => {
  const context = createContext();
  await context.service.sendReply(sendOptions(context));
  const sendCall = context.calls.find((call) => call.method === 'sendMessage');
  const mime = Buffer.from(sendCall.arguments_.raw, 'base64url').toString('utf8');
  const encodedBody = mime.split('\r\n\r\n').slice(1).join('').replace(/\r\n/g, '');
  const body = Buffer.from(encodedBody, 'base64').toString('utf8');
  assert.ok(body.endsWith(`\r\n\r\nReference: ${replyReference}`));
  assert.ok(body.startsWith('We received your message.'));
  const reserve = context.calls.find((call) => call.name === 'reserve_gmail_reply');
  assert.equal(reserve.args.p_body, 'We received your message.');

  const again = createContext();
  await again.service.sendReply(sendOptions(again));
  assert.equal(
    again.calls.find((call) => call.name === 'reserve_gmail_reply').args.p_payload_hash,
    reserve.args.p_payload_hash,
  );
});

test('Check delivery status finds a reply by reference even when Gmail replaced the Message-ID', async () => {
  const context = createContext({ reserveRow: uncertainRow, candidates: [sentCopy()] });
  const result = await context.service.sendReply(sendOptions(context));
  assert.equal(result.replayed, true);
  assert.deepEqual(
    context.calls.filter((call) => call.method === 'findSentMessagesByReference').map((c) => c.value),
    [replyReference],
  );
  const complete = context.calls.find((call) => call.name === 'complete_gmail_reply');
  assert.equal(complete.args.p_gmail_message_id, 'gmail_sent_123');
  assert.equal(context.calls.filter((call) => call.method === 'sendMessage').length, 0);
});

test('Check delivery status never sends: not found, mismatches and search failures stay uncertain', async () => {
  const scenarios = [
    ['no copy (or not indexed yet)', { candidates: [] }],
    ['wrong recipient', { candidates: [sentCopy({ recipients: ['someone@example.com'] })] }],
    ['extra recipient', { candidates: [sentCopy({ recipients: ['customer@example.com', 'x@example.com'] })] }],
    ['wrong subject', { candidates: [sentCopy({ subject: 'Re: Something else' })] }],
    ['reference not in body', { candidates: [sentCopy({ containsReference: false })] }],
    ['wrong thread', { candidates: [sentCopy({ gmailThreadId: 'other_thread' })] }],
    ['search failed', { searchError: Object.assign(new Error('x'), { code: 'MESSAGE_SEARCH_FAILED' }) }],
    ['invalid search result', { candidates: null }],
  ];
  for (const [label, options] of scenarios) {
    const context = createContext({ reserveRow: uncertainRow, ...options });
    await assert.rejects(context.service.sendReply(sendOptions(context)), { code: 'SEND_OUTCOME_UNKNOWN' }, label);
    assert.equal(context.calls.filter((call) => call.method === 'sendMessage').length, 0, label);
    assert.equal(context.calls.filter((call) => call.name === 'complete_gmail_reply').length, 0, label);
    assert.ok(context.calls.some((call) => call.name === 'set_gmail_reply_outcome' &&
      call.args.p_outcome === 'uncertain'), label);
  }
});

test('a delayed Sent-folder index is found on a later check, without any send', async () => {
  let checks = 0;
  const candidates = () => (checks++ === 0 ? [] : [sentCopy()]);
  const first = createContext({ reserveRow: uncertainRow, candidates });
  await assert.rejects(first.service.sendReply(sendOptions(first)), { code: 'SEND_OUTCOME_UNKNOWN' });
  const second = createContext({ reserveRow: uncertainRow, candidates });
  const result = await second.service.sendReply(sendOptions(second));
  assert.equal(result.replayed, true);
  assert.equal([...first.calls, ...second.calls].filter((call) => call.method === 'sendMessage').length, 0);
});

test('duplicate verified copies complete with the earliest message and log a code only', async () => {
  const context = createContext({
    reserveRow: uncertainRow,
    candidates: [
      sentCopy({ gmailMessageId: 'later_copy', internalDate: '1700000005000' }),
      sentCopy({ gmailMessageId: 'earliest_copy', internalDate: '1700000001000' }),
    ],
  });
  await context.service.sendReply(sendOptions(context));
  const complete = context.calls.find((call) => call.name === 'complete_gmail_reply');
  assert.equal(complete.args.p_gmail_message_id, 'earliest_copy');
  assert.deepEqual(context.logs, [{
    message: 'Gmail reply was found more than once in Sent.',
    details: { code: 'DUPLICATE_SENT' },
  }]);
  assert.equal(context.calls.filter((call) => call.method === 'sendMessage').length, 0);
});

test('Check delivery status matches a reply whose original subject had double spaces or tabs', async () => {
  const context = createContext({
    reserveRow: uncertainRow,
    context: {
      gmailMessageId: replyToMessage.gmail_message_id,
      gmailThreadId: replyToMessage.gmail_thread_id,
      senderEmail: replyToMessage.sender_email,
      subject: 'A  project\tquestion  ',
      inReplyTo: '<original@example.com>',
      references: '<first@example.com> <original@example.com>',
    },
    // Gmail's Sent copy carries the folded subject, with whitespace merged.
    candidates: [sentCopy({ subject: 'Re: A project question' })],
  });
  const result = await context.service.sendReply(sendOptions(context));
  assert.equal(result.replayed, true);
  assert.equal(context.calls.filter((call) => call.name === 'complete_gmail_reply').length, 1);
  assert.equal(context.calls.filter((call) => call.method === 'sendMessage').length, 0);
});
