import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGmailInboundImportService,
} from './gmailInboundImportService.js';

const inquiryId = '00000000-0000-4000-8000-000000000001';
const messageId = '00000000-0000-4000-8000-000000000002';
const importedMessageId = '00000000-0000-4000-8000-000000000003';

function makeMessage(attachmentCount = 1) {
  return {
    gmailMessageId: 'gmail_message_123',
    gmailThreadId: 'gmail_thread_456',
    senderEmail: 'customer@example.com',
    recipientEmail: 'braunwork@example.com',
    subject: 'A project question',
    body: 'Plain text body.',
    htmlBody: null,
    receivedAt: '2026-11-20T05:30:00.000Z',
    attachments: Array.from({ length: attachmentCount }, (_, index) => ({
      gmailAttachmentId: `attachment-${index + 1}`,
      fileName: `attachment-${index + 1}.png`,
      mimeType: 'image/png',
      sizeBytes: 4,
      storageKey: String(index + 1).padStart(64, '0'),
      data: Buffer.from([1, 2, 3, 4]),
    })),
  };
}

function makeContext({
  rpcResult = { data: importedMessageId, error: null },
  rpcError,
  htmlRpcError,
  existingMessage = null,
  existingAttachments = [],
  uploadErrorAt,
} = {}) {
  const calls = {
    rpc: [],
    uploads: [],
    downloads: [],
    removes: [],
    queries: [],
    logs: [],
  };
  const objects = new Map();
  let currentMessage = existingMessage;
  let currentAttachments = existingAttachments;
  const logger = { error(...args) { calls.logs.push(args); } };
  const bucket = {
    async upload(path, bytes, options) {
      calls.uploads.push({ path, bytes: Buffer.from(bytes), options });
      if (calls.uploads.length === uploadErrorAt) {
        return { error: { statusCode: '500', message: 'Sensitive upload detail.' } };
      }
      if (objects.has(path)) {
        return { error: { statusCode: '409', message: 'Already exists.' } };
      }
      objects.set(path, Buffer.from(bytes));
      return { data: { path }, error: null };
    },
    async download(path) {
      calls.downloads.push(path);
      return objects.has(path)
        ? { data: Buffer.from(objects.get(path)), error: null }
        : { data: null, error: { statusCode: '404' } };
    },
    async remove(paths) {
      calls.removes.push([...paths]);
      for (const path of paths) objects.delete(path);
      return { data: paths.map((path) => ({ name: path })), error: null };
    },
  };

  const authenticatedSupabase = {
    async rpc(name, args) {
      calls.rpc.push({ name, args });
      if (name === 'save_inbound_gmail_html_body') {
        if (htmlRpcError) {
          return { data: null, error: htmlRpcError };
        }
        currentMessage = {
          ...currentMessage,
          html_body: args.p_html_body,
        };
        return { data: currentMessage.id, error: null };
      }
      const result = rpcError
        ? { data: null, error: rpcError }
        : rpcResult;
      if (!result?.error && typeof result?.data === 'string') {
        currentMessage = {
          id: result.data,
          inquiry_id: args.p_inquiry_id,
          sender_id: null,
          message_type: 'inbound',
          sender_email: args.p_sender_email,
          recipient_email: args.p_recipient_email,
          subject: args.p_subject,
          body: args.p_body,
          html_body: null,
          gmail_message_id: args.p_gmail_message_id,
          gmail_thread_id: args.p_gmail_thread_id,
          received_at: args.p_received_at,
        };
        currentAttachments = args.p_attachments.map((attachment) => ({
          inquiry_id: args.p_inquiry_id,
          gmail_attachment_id: attachment.gmail_attachment_id,
          file_name: attachment.file_name,
          mime_type: attachment.mime_type,
          size_bytes: attachment.size_bytes,
          bucket_id: 'inquiry-attachments',
          storage_path:
            `${args.p_inquiry_id}/${args.p_gmail_message_id}/${attachment.storage_key}`,
        }));
      }
      return result;
    },
    from(table) {
      const filters = {};
      let selectedFields = '';
      const query = {
        select(fields) {
          selectedFields = fields;
          return this;
        },
        eq(field, value) {
          filters[field] = value;
          return this;
        },
        in(field, values) {
          filters[field] = values;
          return this;
        },
        maybeSingle() {
          calls.queries.push({ table, fields: selectedFields, filters });
          return Promise.resolve({
            data: currentMessage,
            error: null,
          });
        },
        then(resolve, reject) {
          calls.queries.push({ table, fields: selectedFields, filters });
          return Promise.resolve({
            data: filters.storage_path
              ? currentAttachments.filter((row) =>
                filters.storage_path.includes(row.storage_path)
              )
              : currentAttachments,
            error: null,
          }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const service = createGmailInboundImportService({
    storageClient: { from: (name) => {
      assert.equal(name, 'inquiry-attachments');
      return bucket;
    } },
    logger,
  });
  return { service, calls, objects, authenticatedSupabase };
}

function existingMessageRow(message) {
  return {
    id: messageId,
    inquiry_id: inquiryId,
    sender_id: null,
    message_type: 'inbound',
    sender_email: message.senderEmail,
    recipient_email: message.recipientEmail,
    subject: message.subject,
    body: message.body,
    html_body: message.htmlBody ?? null,
    gmail_message_id: message.gmailMessageId,
    gmail_thread_id: message.gmailThreadId,
    received_at: message.receivedAt,
  };
}

function existingAttachmentRows(message) {
  return message.attachments.map((attachment) => ({
    inquiry_id: inquiryId,
    gmail_attachment_id: attachment.gmailAttachmentId,
    file_name: attachment.fileName,
    mime_type: attachment.mimeType,
    size_bytes: attachment.sizeBytes,
    bucket_id: 'inquiry-attachments',
    storage_path:
      `${inquiryId}/${message.gmailMessageId}/${attachment.storageKey}`,
  }));
}

test('uploads privately then calls the import RPC with the caller Supabase client', async () => {
  const message = makeMessage();
  const context = makeContext();

  const result = await context.service.importMessage({
    inquiryId,
    message,
    authenticatedSupabase: context.authenticatedSupabase,
  });

  assert.deepEqual(result, { messageId: importedMessageId, replayed: false });
  assert.equal(context.calls.uploads.length, 1);
  assert.equal(context.calls.uploads[0].options.upsert, false);
  assert.equal(context.calls.uploads[0].options.contentType, 'image/png');
  assert.equal(context.calls.rpc[0].name, 'import_inbound_gmail_message');
  assert.deepEqual(context.calls.rpc[0].args, {
    p_inquiry_id: inquiryId,
    p_gmail_message_id: message.gmailMessageId,
    p_gmail_thread_id: message.gmailThreadId,
    p_sender_email: message.senderEmail,
    p_recipient_email: message.recipientEmail,
    p_subject: message.subject,
    p_body: message.body,
    p_received_at: message.receivedAt,
    p_attachments: [{
      gmail_attachment_id: 'attachment-1',
      storage_key: message.attachments[0].storageKey,
      file_name: message.attachments[0].fileName,
      mime_type: message.attachments[0].mimeType,
      size_bytes: 4,
    }],
  });
  assert.equal(context.calls.rpc.length, 1);
});

test('preserves imported HTML through the admin-only HTML RPC', async () => {
  const message = {
    ...makeMessage(0),
    htmlBody: '<p>Hello <strong>customer</strong>.</p>',
  };
  const context = makeContext();

  const result = await context.service.importMessage({
    inquiryId,
    message,
    authenticatedSupabase: context.authenticatedSupabase,
  });

  assert.deepEqual(result, { messageId: importedMessageId, replayed: false });
  assert.deepEqual(context.calls.rpc.map(({ name }) => name), [
    'import_inbound_gmail_message',
    'save_inbound_gmail_html_body',
  ]);
  assert.deepEqual(context.calls.rpc[1], {
    name: 'save_inbound_gmail_html_body',
    args: {
      p_gmail_message_id: message.gmailMessageId,
      p_html_body: message.htmlBody,
    },
  });
  assert.equal(context.calls.removes.length, 0);
});

test('does not delete committed attachments when HTML persistence needs a retry', async () => {
  const message = {
    ...makeMessage(),
    htmlBody: '<p>Formatted content.</p>',
  };
  const context = makeContext({
    htmlRpcError: { code: 'XX000', message: 'Sensitive database error.' },
  });

  await assert.rejects(
    context.service.importMessage({
      inquiryId,
      message,
      authenticatedSupabase: context.authenticatedSupabase,
    }),
    { code: 'HTML_PERSIST_FAILED' },
  );
  assert.equal(context.calls.removes.length, 0);
  assert.equal(context.objects.size, 1);
});

test('retries reuse byte-identical objects and preserve RPC idempotency', async () => {
  const message = makeMessage();
  const context = makeContext();
  const arguments_ = {
    inquiryId,
    message,
    authenticatedSupabase: context.authenticatedSupabase,
  };

  await context.service.importMessage(arguments_);
  const retry = await context.service.importMessage(arguments_);

  assert.deepEqual(retry, { messageId: importedMessageId, replayed: true });
  assert.equal(context.calls.uploads.length, 2);
  assert.deepEqual(context.calls.downloads, [
    `${inquiryId}/${message.gmailMessageId}/${message.attachments[0].storageKey}`,
  ]);
  assert.deepEqual(context.calls.removes, []);
  assert.equal(context.calls.rpc.length, 2);
});

test('a partial upload failure removes only uploaded, unreferenced objects', async () => {
  const message = makeMessage(2);
  const context = makeContext({ uploadErrorAt: 2 });

  await assert.rejects(
    context.service.importMessage({
      inquiryId,
      message,
      authenticatedSupabase: context.authenticatedSupabase,
    }),
    { code: 'STORAGE_UPLOAD_FAILED' },
  );
  assert.equal(context.calls.rpc.length, 0);
  assert.equal(context.calls.removes.length, 1);
  assert.equal(context.calls.removes[0].length, 1);
  assert.equal(context.objects.size, 0);
});

test('a definitive RPC rejection cleans newly uploaded objects', async () => {
  const message = makeMessage();
  const context = makeContext({
    rpcError: { code: '22023', message: 'Sensitive database error.' },
  });

  await assert.rejects(
    context.service.importMessage({
      inquiryId,
      message,
      authenticatedSupabase: context.authenticatedSupabase,
    }),
    { code: 'IMPORT_REJECTED' },
  );
  assert.equal(context.calls.removes.length, 1);
  assert.equal(JSON.stringify(context.calls.logs).includes('Sensitive'), false);
});

test('an ambiguous RPC result preserves uploads unless an exact commit is verified', async () => {
  const message = makeMessage();
  const context = makeContext({
    rpcError: { message: 'Network failure with sensitive detail.' },
  });

  await assert.rejects(
    context.service.importMessage({
      inquiryId,
      message,
      authenticatedSupabase: context.authenticatedSupabase,
    }),
    { code: 'IMPORT_OUTCOME_UNKNOWN' },
  );
  assert.equal(context.calls.removes.length, 0);
  assert.equal(context.objects.size, 1);
  assert.equal(JSON.stringify(context.calls.logs).includes('sensitive'), false);
});

test('an ambiguous RPC result is accepted only after exact message and attachment verification', async () => {
  const message = makeMessage();
  const context = makeContext({
    rpcError: { message: 'Network failure.' },
    existingMessage: existingMessageRow(message),
    existingAttachments: existingAttachmentRows(message),
  });

  const result = await context.service.importMessage({
    inquiryId,
    message,
    authenticatedSupabase: context.authenticatedSupabase,
  });

  assert.deepEqual(result, { messageId, replayed: true });
  assert.equal(context.calls.removes.length, 0);
});

test('mismatched duplicate attachment metadata is not accepted as a retry', async () => {
  const message = makeMessage();
  const mismatchedAttachments = existingAttachmentRows(message).map((row) => ({
    ...row,
    file_name: 'different.png',
  }));
  const context = makeContext({
    rpcError: { code: '23505', message: 'Sensitive duplicate detail.' },
    existingMessage: existingMessageRow(message),
    existingAttachments: mismatchedAttachments,
  });

  await assert.rejects(
    context.service.importMessage({
      inquiryId,
      message,
      authenticatedSupabase: context.authenticatedSupabase,
    }),
    { code: 'IMPORT_CONFLICT' },
  );
  assert.equal(context.calls.removes.length, 0);
  assert.equal(context.objects.size, 1);
});

test('rejects invalid attachment bytes metadata before uploading or calling the RPC', async () => {
  const message = makeMessage();
  message.attachments[0].sizeBytes = 5;
  const context = makeContext();

  await assert.rejects(
    context.service.importMessage({
      inquiryId,
      message,
      authenticatedSupabase: context.authenticatedSupabase,
    }),
    { code: 'INVALID_ATTACHMENTS' },
  );
  assert.equal(context.calls.uploads.length, 0);
  assert.equal(context.calls.rpc.length, 0);
});
