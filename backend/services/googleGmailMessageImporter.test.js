import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGoogleGmailMessageImporter,
  decodeBase64Url,
} from './googleGmailMessageImporter.js';

const gmailMessageId = 'gmail_message-123';
const gmailThreadId = 'gmail_thread-456';
const refreshToken = 'test-refresh-token-must-not-leak';
const mailboxEmail = 'braunwork@example.com';
const receivedAtMilliseconds = Date.parse('2026-11-20T05:30:00.000Z');

function encoded(value) {
  return Buffer.from(value).toString('base64url');
}

function pngBytes() {
  const bytes = Buffer.alloc(45);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    .copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(0, 33);
  bytes.write('IEND', 37, 'ascii');
  Buffer.from([0xae, 0x42, 0x60, 0x82]).copy(bytes, 41);
  return bytes;
}

function baseHeaders(overrides = []) {
  const overriddenNames = new Set(
    overrides.map((header) => header.name.toLowerCase()),
  );
  return [
    { name: 'From', value: 'Customer Example <Customer@example.com>' },
    { name: 'To', value: 'Braunwork <braunwork@example.com>' },
    { name: 'Subject', value: 'A project question' },
    { name: 'Message-ID', value: '<rfc-message@example.com>' },
    { name: 'In-Reply-To', value: '<prior-message@example.com>' },
    { name: 'References', value: '<first@example.com> <prior-message@example.com>' },
  ].filter((header) => !overriddenNames.has(header.name.toLowerCase())).concat(
    ...overrides,
  );
}

function makeMessage({
  headers = baseHeaders(),
  parts = [{
    mimeType: 'text/plain',
    body: { data: encoded('A customer message.') },
  }],
  internalDate = String(receivedAtMilliseconds),
  id = gmailMessageId,
  threadId = gmailThreadId,
} = {}) {
  return {
    id,
    threadId,
    internalDate,
    payload: {
      mimeType: parts.length > 1 ? 'multipart/mixed' : parts[0].mimeType,
      headers,
      parts,
    },
  };
}

function makeContext({
  message = makeMessage(),
  attachmentResponses = {},
  messageList = { messages: [] },
  metadataMessages = {},
  connection = {
    mailbox_email: mailboxEmail,
    secret_reference: 'stored-reference',
    secret_version: 'stored-version',
  },
  connectionError,
  tokenError,
  gmailMessageError,
  gmailAttachmentError,
  gmailListError,
  gmailSendError,
  gmailSendResponse = {
    id: 'gmail_sent_123',
    threadId: gmailThreadId,
  },
} = {}) {
  const calls = {
    connectionGet: 0,
    tokenStoreCreate: 0,
    tokenGet: [],
    credentials: [],
    messageGet: [],
    messageList: [],
    attachmentGet: [],
    messageSend: [],
    messageSendOptions: [],
  };
  const oauthClient = {
    setCredentials(credentials) {
      calls.credentials.push(credentials);
    },
  };
  const gmail = {
    users: {
      messages: {
        async get(arguments_) {
          calls.messageGet.push(arguments_);
          if (gmailMessageError) throw gmailMessageError;
          return {
            data: metadataMessages[arguments_.id] ?? message,
          };
        },
        async list(arguments_) {
          calls.messageList.push(arguments_);
          if (gmailListError) throw gmailListError;
          return { data: messageList };
        },
        async send(arguments_, options) {
          calls.messageSend.push(arguments_);
          if (options !== undefined) calls.messageSendOptions.push(options);
          if (gmailSendError) throw gmailSendError;
          return { data: gmailSendResponse };
        },
        attachments: {
          async get(arguments_) {
            calls.attachmentGet.push(arguments_);
            if (gmailAttachmentError) throw gmailAttachmentError;
            return {
              data: {
                data: attachmentResponses[arguments_.id],
              },
            };
          },
        },
      },
    },
  };
  const importer = createGoogleGmailMessageImporter({
    connectionStore: {
      async get() {
        calls.connectionGet += 1;
        if (connectionError) throw connectionError;
        return connection;
      },
    },
    createTokenStore: async () => {
      calls.tokenStoreCreate += 1;
      return {
        async get(reference, version) {
          calls.tokenGet.push({ reference, version });
          if (tokenError) throw tokenError;
          return refreshToken;
        },
      };
    },
    oauthConfig: { clientId: 'test-client-id' },
    oauthClientFactory: () => oauthClient,
    gmailClientFactory: (client) => {
      assert.equal(client, oauthClient);
      return gmail;
    },
  });

  return { importer, calls };
}

test('decodes base64url content and rejects malformed encodings', () => {
  assert.deepEqual(decodeBase64Url('-_8'), Buffer.from([0xfb, 0xff]));
  assert.deepEqual(decodeBase64Url('SGVsbG8='), Buffer.from('Hello'));
  assert.throws(
    () => decodeBase64Url('ab$cd'),
    { code: 'INVALID_MESSAGE' },
  );
  assert.throws(
    () => decodeBase64Url('a==='),
    { code: 'INVALID_MESSAGE' },
  );
});

test('fetches full message content and prefers nested plain text over HTML', async () => {
  const context = makeContext({
    message: makeMessage({
      headers: baseHeaders([
        {
          name: 'Subject',
          value: '=?UTF-8?B?UHJvamVjdCBDYWbDqQ==?=',
        },
      ]),
      parts: [{
        mimeType: 'multipart/alternative',
        parts: [
          { mimeType: 'text/html', body: { data: encoded('<b>Untrusted</b>') } },
          { mimeType: 'text/plain', body: { data: encoded('Plain text wins.') } },
        ],
      }],
    }),
  });

  const result = await context.importer.fetchMessage(gmailMessageId);

  assert.deepEqual(context.calls.messageGet, [{
    userId: 'me',
    id: gmailMessageId,
    format: 'full',
  }]);
  assert.deepEqual(context.calls.tokenGet, [{
    reference: 'stored-reference',
    version: 'stored-version',
  }]);
  assert.deepEqual(context.calls.credentials, [{
    refresh_token: refreshToken,
  }]);
  assert.equal(result.gmailMessageId, gmailMessageId);
  assert.equal(result.gmailThreadId, gmailThreadId);
  assert.equal(result.senderEmail, 'customer@example.com');
  assert.equal(result.recipientEmail, 'braunwork@example.com');
  assert.equal(result.subject, 'Project Café');
  assert.equal(result.rfcMessageId, '<rfc-message@example.com>');
  assert.equal(result.inReplyTo, '<prior-message@example.com>');
  assert.equal(
    result.references,
    '<first@example.com> <prior-message@example.com>',
  );
  assert.equal(result.body, 'Plain text wins.');
  assert.equal(result.htmlBody, '<b>Untrusted</b>');
  assert.equal(result.bodyFormat, 'text/plain');
  assert.equal(result.receivedAt, '2026-11-20T05:30:00.000Z');
  assert.deepEqual(result.attachments, []);
  assert.equal(JSON.stringify(result).includes(refreshToken), false);
});

test('returns HTML-only content as untrusted text data without rendering it', async () => {
  const context = makeContext({
    message: makeMessage({
      parts: [{
        mimeType: 'text/html',
        body: {
          data: encoded(
            '<p>Hello <b>team</b>.</p><script>do not execute</script>',
          ),
        },
      }],
    }),
  });

  const result = await context.importer.fetchMessage(gmailMessageId);
  assert.equal(result.body, 'Hello team.');
  assert.equal(
    result.htmlBody,
    '<p>Hello <b>team</b>.</p><script>do not execute</script>',
  );
  assert.equal(result.bodyFormat, 'text/plain');
});

test('lists inbox message previews without downloading attachment data', async () => {
  const firstId = 'gmail_message_first';
  const secondId = 'gmail_message_second';
  const context = makeContext({
    messageList: {
      messages: [{ id: firstId }, { id: secondId }],
      nextPageToken: 'next-page-token',
    },
    metadataMessages: {
      [firstId]: makeMessage({ id: firstId, threadId: 'thread-first' }),
      [secondId]: makeMessage({ id: secondId, threadId: 'thread-second' }),
    },
  });

  const result = await context.importer.listMessages({
    maxResults: 2,
    pageToken: 'next-page-token-input',
  });

  assert.deepEqual(context.calls.messageList, [{
    userId: 'me',
    labelIds: ['INBOX'],
    maxResults: 2,
    pageToken: 'next-page-token-input',
  }]);
  assert.deepEqual(
    context.calls.messageGet.map(({ format, metadataHeaders }) => ({
      format,
      metadataHeaders,
    })),
    [
      {
        format: 'metadata',
        metadataHeaders: [
          'From',
          'To',
          'Subject',
          'Message-ID',
          'In-Reply-To',
          'References',
        ],
      },
      {
        format: 'metadata',
        metadataHeaders: [
          'From',
          'To',
          'Subject',
          'Message-ID',
          'In-Reply-To',
          'References',
        ],
      },
    ],
  );
  assert.equal(result.messages.length, 2);
  assert.equal(result.messages[0].gmailMessageId, firstId);
  assert.equal(result.messages[0].senderEmail, 'customer@example.com');
  assert.equal(result.messages[1].gmailThreadId, 'thread-second');
  assert.equal(result.nextPageToken, 'next-page-token');
  assert.deepEqual(context.calls.attachmentGet, []);
});

test('recursively retrieves attachment bytes and generates a safe storage key', async () => {
  const bytes = pngBytes();
  const context = makeContext({
    message: makeMessage({
      parts: [{
        mimeType: 'multipart/mixed',
        parts: [
          { mimeType: 'text/plain', body: { data: encoded('See attached.') } },
          {
            mimeType: 'application/octet-stream',
            filename: '../../unsafe.html',
            body: {
              attachmentId: 'attachment-id-1',
              size: bytes.length,
            },
          },
        ],
      }],
    }),
    attachmentResponses: {
      'attachment-id-1': bytes.toString('base64url'),
    },
  });

  const result = await context.importer.fetchMessage(gmailMessageId);
  const [attachment] = result.attachments;

  assert.deepEqual(context.calls.attachmentGet, [{
    userId: 'me',
    messageId: gmailMessageId,
    id: 'attachment-id-1',
  }]);
  assert.equal(attachment.gmailAttachmentId, 'attachment-id-1');
  assert.equal(attachment.fileName, 'unsafe.png');
  assert.equal(attachment.mimeType, 'image/png');
  assert.equal(attachment.sizeBytes, bytes.length);
  assert.deepEqual(attachment.data, bytes);
  assert.match(attachment.storageKey, /^[0-9a-f]{64}$/);
  assert.equal(attachment.storageKey.includes('unsafe'), false);
});

test('uses the connected mailbox when the message has no To header', async () => {
  const context = makeContext({
    message: makeMessage({
      headers: baseHeaders().filter((header) => header.name !== 'To'),
    }),
  });
  const result = await context.importer.fetchMessage(gmailMessageId);
  assert.equal(result.recipientEmail, mailboxEmail);
});

test('rejects invalid IDs, malformed MIME parts, and mismatched message IDs', async () => {
  const invalidIdContext = makeContext();
  await assert.rejects(
    invalidIdContext.importer.fetchMessage('../message'),
    { code: 'INVALID_MESSAGE_ID' },
  );
  assert.equal(invalidIdContext.calls.connectionGet, 0);

  const malformedContext = makeContext({
    message: makeMessage({
      parts: [{
        mimeType: 'text/plain',
        headers: 'not-an-array',
        body: { data: encoded('text') },
      }],
    }),
  });
  await assert.rejects(
    malformedContext.importer.fetchMessage(gmailMessageId),
    { code: 'INVALID_MESSAGE' },
  );

  const mismatchedContext = makeContext({
    message: makeMessage({ id: 'different-message-id' }),
  });
  await assert.rejects(
    mismatchedContext.importer.fetchMessage(gmailMessageId),
    { code: 'INVALID_MESSAGE' },
  );
});

test('rejects attachment count, per-file, and declared aggregate size limits', async () => {
  const tooManyContext = makeContext({
    message: makeMessage({
      parts: Array.from({ length: 11 }, (_, index) => ({
        mimeType: 'application/octet-stream',
        filename: `file-${index}.txt`,
        body: { attachmentId: `attachment-${index}`, size: 1 },
      })),
    }),
  });
  await assert.rejects(
    tooManyContext.importer.fetchMessage(gmailMessageId),
    { code: 'TOO_MANY_ATTACHMENTS' },
  );
  assert.equal(tooManyContext.calls.attachmentGet.length, 0);

  const tooLargeContext = makeContext({
    message: makeMessage({
      parts: [{
        mimeType: 'application/octet-stream',
        filename: 'large.txt',
        body: {
          attachmentId: 'too-large',
          size: 20 * 1024 * 1024 + 1,
        },
      }],
    }),
  });
  await assert.rejects(
    tooLargeContext.importer.fetchMessage(gmailMessageId),
    { code: 'ATTACHMENT_TOO_LARGE' },
  );
  assert.equal(tooLargeContext.calls.attachmentGet.length, 0);

  const oversizedBytes = Buffer.alloc(20 * 1024 * 1024 + 1, 0x61);
  const actualSizeContext = makeContext({
    message: makeMessage({
      parts: [{
        mimeType: 'application/octet-stream',
        filename: 'large.txt',
        body: { attachmentId: 'actual-too-large' },
      }],
    }),
    attachmentResponses: {
      'actual-too-large': oversizedBytes.toString('base64url'),
    },
  });
  await assert.rejects(
    actualSizeContext.importer.fetchMessage(gmailMessageId),
    { code: 'ATTACHMENT_TOO_LARGE' },
  );

  const aggregateContext = makeContext({
    message: makeMessage({
      parts: Array.from({ length: 2 }, (_, index) => ({
        mimeType: 'application/octet-stream',
        filename: `file-${index}.txt`,
        body: {
          attachmentId: `attachment-${index}`,
          size: 13 * 1024 * 1024,
        },
      })),
    }),
  });
  await assert.rejects(
    aggregateContext.importer.fetchMessage(gmailMessageId),
    { code: 'ATTACHMENTS_TOO_LARGE' },
  );
  assert.equal(aggregateContext.calls.attachmentGet.length, 0);
});

test('enforces total size using downloaded byte lengths', async () => {
  const attachmentBytes = Buffer.alloc(13 * 1024 * 1024, 0x61);
  const encodedBytes = attachmentBytes.toString('base64url');
  const context = makeContext({
    message: makeMessage({
      parts: [0, 1].map((index) => ({
        mimeType: 'application/octet-stream',
        filename: `file-${index}.txt`,
        body: { attachmentId: `attachment-${index}` },
      })),
    }),
    attachmentResponses: {
      'attachment-0': encodedBytes,
      'attachment-1': encodedBytes,
    },
  });

  await assert.rejects(
    context.importer.fetchMessage(gmailMessageId),
    { code: 'ATTACHMENTS_TOO_LARGE' },
  );
  assert.equal(context.calls.attachmentGet.length, 2);
});

test('rejects unsupported actual bytes, missing attachment data, and Gmail API errors safely', async () => {
  const invalidContentContext = makeContext({
    message: makeMessage({
      parts: [{
        mimeType: 'image/png',
        filename: 'looks-like-image.png',
        body: { data: encoded(Buffer.from([0x00, 0xff, 0x01])) },
      }],
    }),
  });
  await assert.rejects(
    invalidContentContext.importer.fetchMessage(gmailMessageId),
    { code: 'UNSUPPORTED_ATTACHMENT_TYPE' },
  );

  const missingDataContext = makeContext({
    message: makeMessage({
      parts: [{
        mimeType: 'application/pdf',
        filename: 'missing.pdf',
        body: { attachmentId: 'missing-data' },
      }],
    }),
  });
  await assert.rejects(
    missingDataContext.importer.fetchMessage(gmailMessageId),
    (error) => {
      assert.equal(error.code, 'ATTACHMENT_DATA_MISSING');
      assert.doesNotMatch(error.message, /token|Sensitive/);
      return true;
    },
  );

  const attachmentApiErrorContext = makeContext({
    message: makeMessage({
      parts: [{
        mimeType: 'application/pdf',
        filename: 'failure.pdf',
        body: { attachmentId: 'attachment-error' },
      }],
    }),
    gmailAttachmentError:
      new Error(`Sensitive attachment error ${refreshToken}`),
  });
  await assert.rejects(
    attachmentApiErrorContext.importer.fetchMessage(gmailMessageId),
    (error) => {
      assert.equal(error.code, 'ATTACHMENT_FETCH_FAILED');
      assert.doesNotMatch(error.message, /Sensitive|test-refresh-token/);
      return true;
    },
  );

  const apiErrorContext = makeContext({
    gmailMessageError: new Error(`Sensitive provider detail ${refreshToken}`),
  });
  await assert.rejects(
    apiErrorContext.importer.fetchMessage(gmailMessageId),
    (error) => {
      assert.equal(error.code, 'MESSAGE_FETCH_FAILED');
      assert.doesNotMatch(error.message, /Sensitive|test-refresh-token/);
      return true;
    },
  );
});

test('does not expose token-store errors or accept unavailable credentials', async () => {
  const context = makeContext({
    tokenError: new Error(`Sensitive token error ${refreshToken}`),
  });

  await assert.rejects(
    context.importer.fetchMessage(gmailMessageId),
    (error) => {
      assert.equal(error.code, 'TOKEN_UNAVAILABLE');
      assert.doesNotMatch(error.message, /Sensitive|test-refresh-token/);
      return true;
    },
  );
  assert.deepEqual(context.calls.messageGet, []);
});

test('prepares replies from existing Gmail headers and sends using the same token store', async () => {
  const context = makeContext();
  const replyContext = await context.importer.getReplyContext(gmailMessageId);
  assert.deepEqual(replyContext, {
    gmailMessageId,
    gmailThreadId,
    senderEmail: 'customer@example.com',
    subject: 'A project question',
    inReplyTo: '<rfc-message@example.com>',
    references:
      '<first@example.com> <prior-message@example.com> <rfc-message@example.com>',
  });
  assert.equal(
    await context.importer.getConnectedMailbox(),
    mailboxEmail,
  );

  const sent = await context.importer.sendMessage({
    raw: Buffer.from('safe raw message').toString('base64url'),
    threadId: gmailThreadId,
  });
  assert.deepEqual(sent, {
    gmailMessageId: 'gmail_sent_123',
    gmailThreadId,
    senderEmail: mailboxEmail,
  });
  assert.deepEqual(context.calls.messageSend, [{
    userId: 'me',
    requestBody: {
      raw: Buffer.from('safe raw message').toString('base64url'),
      threadId: gmailThreadId,
    },
  }]);
  assert.equal(context.calls.credentials.length, 3);
});

test('rejects invalid reply data and hides Gmail send errors', async () => {
  const invalidContext = makeContext();
  await assert.rejects(
    invalidContext.importer.sendMessage({
      raw: 'invalid raw message',
      threadId: '../thread',
    }),
    { code: 'INVALID_MESSAGE' },
  );
  assert.deepEqual(invalidContext.calls.messageSend, []);

  const failureContext = makeContext({
    gmailSendError: new Error(`Sensitive provider detail ${refreshToken}`),
  });
  await assert.rejects(
    failureContext.importer.sendMessage({
      raw: Buffer.from('safe raw message').toString('base64url'),
    }),
    (error) => {
      assert.equal(error.code, 'MESSAGE_SEND_FAILED');
      assert.doesNotMatch(error.message, /Sensitive|test-refresh-token/);
      return true;
    },
  );
});

test('passes an optional send timeout to the Gmail request and validates it', async () => {
  const raw = Buffer.from('safe raw message').toString('base64url');
  const context = makeContext();
  await context.importer.sendMessage({ raw, timeoutMs: 30_000 });
  assert.deepEqual(context.calls.messageSendOptions, [{ timeout: 30_000 }]);

  const noTimeout = makeContext();
  await noTimeout.importer.sendMessage({ raw });
  assert.deepEqual(noTimeout.calls.messageSendOptions, []);

  for (const timeoutMs of [0, 999, 120_001, 1.5, '30000']) {
    const invalid = makeContext();
    await assert.rejects(
      invalid.importer.sendMessage({ raw, timeoutMs }),
      { code: 'INVALID_MESSAGE' },
    );
    assert.deepEqual(invalid.calls.messageSend, []);
  }
});

test('flags an OAuth refresh failure (invalid_grant) so callers know nothing was sent', async () => {
  const refreshError = Object.assign(new Error('invalid_grant detail'), {
    response: { status: 400, data: { error: 'invalid_grant' } },
  });
  const context = makeContext({ gmailSendError: refreshError });
  await assert.rejects(
    context.importer.sendMessage({ raw: Buffer.from('safe raw message').toString('base64url') }),
    (error) => {
      assert.equal(error.code, 'MESSAGE_SEND_FAILED');
      assert.equal(error.status, 400);
      assert.equal(error.authFailed, true);
      assert.doesNotMatch(error.message, /invalid_grant detail/);
      return true;
    },
  );

  const otherError = Object.assign(new Error('bad request'), {
    response: { status: 400, data: { error: { message: 'Invalid To header' } } },
  });
  const other = makeContext({ gmailSendError: otherError });
  await assert.rejects(
    other.importer.sendMessage({ raw: Buffer.from('safe raw message').toString('base64url') }),
    (error) => error.status === 400 && error.authFailed === undefined,
  );
});

test('reconciles an accepted reply by its RFC Message-ID without returning message contents', async () => {
  const rfcMessageId = '<reply-request@example.com>';
  const context = makeContext({
    messageList: { messages: [{ id: 'gmail_sent_123' }] },
    metadataMessages: {
      gmail_sent_123: makeMessage({
        id: 'gmail_sent_123',
        threadId: 'gmail_thread_sent',
        headers: baseHeaders([
          { name: 'Message-ID', value: rfcMessageId },
        ]),
      }),
    },
  });

  const sent = await context.importer.findSentMessageByRfcMessageId(
    rfcMessageId,
  );
  assert.deepEqual(sent, {
    gmailMessageId: 'gmail_sent_123',
    gmailThreadId: 'gmail_thread_sent',
  });
  assert.deepEqual(context.calls.messageList, [{
    userId: 'me',
    labelIds: ['SENT'],
    q: 'rfc822msgid:reply-request@example.com',
    maxResults: 5,
  }]);
});

const reference = 'BWCf6788f08d47e4607816420c1aaae5095';
function sentCopy({ id, threadId = gmailThreadId, to = 'customer@example.com', subject = 'We received your inquiry',
  text = `Hello,\r\n\r\nReference: ${reference}`, html = null, internalDate = '1700000000000' } = {}) {
  const parts = [];
  if (text !== null) parts.push({ mimeType: 'text/plain', body: { data: encoded(text) } });
  if (html !== null) parts.push({ mimeType: 'text/html', body: { data: encoded(html) } });
  return makeMessage({
    id,
    threadId,
    internalDate,
    // Gmail's own Message-ID, not the one the backend set.
    headers: [
      { name: 'From', value: 'Braunwork <braunwork@example.com>' },
      { name: 'To', value: to },
      { name: 'Subject', value: subject },
      { name: 'Message-ID', value: '<CAF10O_x@mail.gmail.com>' },
    ],
    parts,
  });
}

test('finds Sent copies by reference and describes them without returning content', async () => {
  const context = makeContext({
    messageList: { messages: [{ id: 'sent_a' }, { id: 'sent_b' }, { id: '../skip' }] },
    metadataMessages: {
      sent_a: sentCopy({ id: 'sent_a', to: 'Customer <Customer@Example.com>' }),
      sent_b: sentCopy({ id: 'sent_b', text: null, html: `<p>Hello</p><p>Reference: ${reference}</p>` }),
    },
  });
  const candidates = await context.importer.findSentMessagesByReference(reference);
  assert.deepEqual(context.calls.messageList, [{
    userId: 'me', labelIds: ['SENT'], q: `"${reference}"`, maxResults: 10,
  }]);
  assert.deepEqual(context.calls.messageGet.map((call) => [call.id, call.format]),
    [['sent_a', 'full'], ['sent_b', 'full']]);
  assert.deepEqual(candidates, [
    { gmailMessageId: 'sent_a', gmailThreadId, recipients: ['customer@example.com'],
      subject: 'We received your inquiry', containsReference: true, internalDate: '1700000000000' },
    { gmailMessageId: 'sent_b', gmailThreadId, recipients: ['customer@example.com'],
      subject: 'We received your inquiry', containsReference: true, internalDate: '1700000000000' },
  ]);
  assert.doesNotMatch(JSON.stringify(candidates), /Hello/);
});

test('a search hit whose body lacks the reference, or cannot be parsed, is not marked as containing it', async () => {
  const context = makeContext({
    messageList: { messages: [{ id: 'sent_a' }, { id: 'sent_b' }] },
    metadataMessages: {
      sent_a: sentCopy({ id: 'sent_a', text: 'Hello, no reference here.' }),
      sent_b: { ...sentCopy({ id: 'sent_b' }), payload: { headers: [], parts: 'not-an-array' } },
    },
  });
  const candidates = await context.importer.findSentMessagesByReference(reference);
  assert.deepEqual(candidates.map((c) => [c.gmailMessageId, c.containsReference]),
    [['sent_a', false], ['sent_b', false]]);
});

test('Sent-folder search and fetch failures throw, so they can never mean "not found"', async () => {
  const listFailure = makeContext({ gmailListError: new Error(`detail ${refreshToken}`) });
  await assert.rejects(listFailure.importer.findSentMessagesByReference(reference), (error) =>
    error.code === 'MESSAGE_SEARCH_FAILED' && !error.message.includes(refreshToken));
  const badList = makeContext({ messageList: { messages: 'nope' } });
  await assert.rejects(badList.importer.findSentMessagesByReference(reference), { code: 'MESSAGE_SEARCH_FAILED' });
  const fetchFailure = makeContext({
    messageList: { messages: [{ id: 'sent_a' }] },
    gmailMessageError: new Error('fetch failed'),
  });
  await assert.rejects(fetchFailure.importer.findSentMessagesByReference(reference), { code: 'MESSAGE_FETCH_FAILED' });
  const empty = makeContext({ messageList: {} });
  assert.deepEqual(await empty.importer.findSentMessagesByReference(reference), []);
});

test('rejects an invalid delivery reference before contacting Gmail', async () => {
  for (const bad of ['', 'BWC123', `BWX${reference.slice(3)}`, `${reference} OR in:inbox`, null]) {
    const context = makeContext();
    await assert.rejects(context.importer.findSentMessagesByReference(bad), { code: 'INVALID_MESSAGE' });
    assert.deepEqual(context.calls.messageList, []);
  }
});
