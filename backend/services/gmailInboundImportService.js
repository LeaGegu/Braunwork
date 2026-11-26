const BUCKET_NAME = 'inquiry-attachments';
const MAX_ATTACHMENT_COUNT = 10;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const MAX_HTML_BODY_BYTES = 5 * 1024 * 1024;
const INQUIRY_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;
const STORAGE_KEY_PATTERN = /^[0-9a-f]{64}$/;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/plain',
]);
const DEFINITE_RPC_FAILURE_CODES = new Set([
  '22023',
  '23505',
  '42501',
  'P0002',
]);

export class GmailInboundImportServiceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GmailInboundImportServiceError';
    this.code = code;
  }
}

function importError(code, message) {
  return new GmailInboundImportServiceError(code, message);
}

function isStorageConflict(error) {
  return Number(error?.statusCode ?? error?.status) === 409 ||
    error?.error === 'Duplicate';
}

function toBuffer(data) {
  if (Buffer.isBuffer(data)) {
    return data;
  }
  if (data instanceof Uint8Array) {
    return Buffer.from(data);
  }
  return null;
}

async function downloadedObjectToBuffer(data) {
  if (Buffer.isBuffer(data) || data instanceof Uint8Array) {
    return Buffer.from(data);
  }
  if (data && typeof data.arrayBuffer === 'function') {
    return Buffer.from(await data.arrayBuffer());
  }
  return null;
}

function dateMatches(left, right) {
  const leftTime = typeof left === 'string' ? Date.parse(left) : NaN;
  const rightTime = typeof right === 'string' ? Date.parse(right) : NaN;
  return Number.isFinite(leftTime) && leftTime === rightTime;
}

function validateImport({ inquiryId, message, authenticatedSupabase }) {
  if (
    typeof inquiryId !== 'string' ||
    !INQUIRY_ID_PATTERN.test(inquiryId) ||
    !authenticatedSupabase ||
    typeof authenticatedSupabase.rpc !== 'function' ||
    typeof authenticatedSupabase.from !== 'function'
  ) {
    throw importError('INVALID_IMPORT', 'The Gmail import request is invalid.');
  }

  if (
    !message ||
    typeof message.gmailMessageId !== 'string' ||
    !MESSAGE_ID_PATTERN.test(message.gmailMessageId) ||
    typeof message.gmailThreadId !== 'string' ||
    message.gmailThreadId.trim() === '' ||
    typeof message.senderEmail !== 'string' ||
    typeof message.recipientEmail !== 'string' ||
    typeof message.body !== 'string' ||
    (message.htmlBody !== null &&
      message.htmlBody !== undefined &&
      typeof message.htmlBody !== 'string') ||
    typeof message.receivedAt !== 'string' ||
    !Number.isFinite(Date.parse(message.receivedAt)) ||
    (message.subject !== null && typeof message.subject !== 'string') ||
    !Array.isArray(message.attachments)
  ) {
    throw importError('INVALID_IMPORT', 'The Gmail message data is invalid.');
  }
  if (
    typeof message.htmlBody === 'string' &&
    Buffer.byteLength(message.htmlBody, 'utf8') > MAX_HTML_BODY_BYTES
  ) {
    throw importError('INVALID_IMPORT', 'The Gmail message data is invalid.');
  }

  if (
    message.attachments.length > MAX_ATTACHMENT_COUNT ||
    new Set(message.attachments.map((attachment) =>
      attachment?.gmailAttachmentId
    )).size !== message.attachments.length
  ) {
    throw importError(
      'INVALID_ATTACHMENTS',
      'Gmail message attachments are invalid.',
    );
  }

  let totalBytes = 0;
  for (const attachment of message.attachments) {
    const bytes = toBuffer(attachment?.data);
    if (
      !bytes ||
      typeof attachment.gmailAttachmentId !== 'string' ||
      attachment.gmailAttachmentId.trim() === '' ||
      typeof attachment.fileName !== 'string' ||
      attachment.fileName.trim() === '' ||
      typeof attachment.mimeType !== 'string' ||
      !ALLOWED_MIME_TYPES.has(attachment.mimeType) ||
      !Number.isSafeInteger(attachment.sizeBytes) ||
      attachment.sizeBytes <= 0 ||
      attachment.sizeBytes > MAX_ATTACHMENT_BYTES ||
      bytes.length !== attachment.sizeBytes ||
      typeof attachment.storageKey !== 'string' ||
      !STORAGE_KEY_PATTERN.test(attachment.storageKey)
    ) {
      throw importError(
        'INVALID_ATTACHMENTS',
        'Gmail message attachments are invalid.',
      );
    }
    totalBytes += bytes.length;
  }
  if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
    throw importError(
      'INVALID_ATTACHMENTS',
      'Gmail message attachments exceed the permitted total size.',
    );
  }
}

function expectedAttachments(inquiryId, message) {
  return message.attachments.map((attachment) => ({
    inquiryId,
    gmailAttachmentId: attachment.gmailAttachmentId,
    fileName: attachment.fileName,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    bucketId: BUCKET_NAME,
    storagePath:
      `${inquiryId}/${message.gmailMessageId}/${attachment.storageKey}`,
  }));
}

function messageMatches(existing, inquiryId, message) {
  return existing.inquiry_id === inquiryId &&
    existing.sender_id === null &&
    existing.message_type === 'inbound' &&
    existing.sender_email === message.senderEmail &&
    existing.recipient_email === message.recipientEmail &&
    existing.subject === message.subject &&
    existing.body === message.body &&
    existing.html_body === (message.htmlBody ?? null) &&
    existing.gmail_message_id === message.gmailMessageId &&
    existing.gmail_thread_id === message.gmailThreadId &&
    dateMatches(existing.received_at, message.receivedAt);
}

function attachmentSetsMatch(existingAttachments, expected) {
  if (!Array.isArray(existingAttachments) ||
    existingAttachments.length !== expected.length) {
    return false;
  }
  const existingById = new Map(
    existingAttachments.map((attachment) => [
      attachment.gmail_attachment_id,
      attachment,
    ]),
  );
  if (existingById.size !== existingAttachments.length) {
    return false;
  }
  return expected.every((attachment) => {
    const existing = existingById.get(attachment.gmailAttachmentId);
    return existing &&
      existing.inquiry_id === attachment.inquiryId &&
      existing.file_name === attachment.fileName &&
      existing.mime_type === attachment.mimeType &&
      existing.size_bytes === attachment.sizeBytes &&
      existing.bucket_id === attachment.bucketId &&
      existing.storage_path === attachment.storagePath;
  });
}

export function createGmailInboundImportService({
  storageClient,
  logger = console,
} = {}) {
  if (!storageClient || typeof storageClient.from !== 'function') {
    throw new TypeError('A Supabase Storage client is required.');
  }

  const locks = new Map();

  async function withMessageLock(messageId, operation) {
    const previous = locks.get(messageId) ?? Promise.resolve();
    let release;
    const current = new Promise((resolve) => {
      release = resolve;
    });
    const queued = previous.then(() => current);
    locks.set(messageId, queued);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (locks.get(messageId) === queued) {
        locks.delete(messageId);
      }
    }
  }

  async function verifyCommittedImport(
    authenticatedSupabase,
    inquiryId,
    message,
    expected,
  ) {
    let messageResult;
    try {
      messageResult = await authenticatedSupabase
        .from('inquiry_messages')
        .select(
          'id, inquiry_id, sender_id, message_type, sender_email, recipient_email, subject, body, html_body, gmail_message_id, gmail_thread_id, received_at',
        )
        .eq('gmail_message_id', message.gmailMessageId)
        .maybeSingle();
    } catch {
      return { status: 'unknown' };
    }
    if (messageResult?.error) {
      return { status: 'unknown' };
    }
    const existing = messageResult?.data;
    if (!existing) {
      return { status: 'missing' };
    }
    if (!messageMatches(existing, inquiryId, message)) {
      return { status: 'different' };
    }

    let attachmentResult;
    try {
      attachmentResult = await authenticatedSupabase
        .from('inquiry_attachments')
        .select(
          'inquiry_id, gmail_attachment_id, file_name, mime_type, size_bytes, bucket_id, storage_path',
        )
        .eq('message_id', existing.id);
    } catch {
      return { status: 'unknown' };
    }
    if (attachmentResult?.error) {
      return { status: 'unknown' };
    }
    return attachmentSetsMatch(attachmentResult?.data, expected)
      ? { status: 'exact', messageId: existing.id }
      : { status: 'different' };
  }

  async function persistHtmlBody(
    authenticatedSupabase,
    message,
  ) {
    if (typeof message.htmlBody !== 'string') {
      return;
    }

    let rpcResult;
    try {
      rpcResult = await authenticatedSupabase.rpc(
        'save_inbound_gmail_html_body',
        {
          p_gmail_message_id: message.gmailMessageId,
          p_html_body: message.htmlBody,
        },
      );
    } catch {
      rpcResult = null;
    }
    if (!rpcResult || rpcResult.error) {
      let existingResult;
      try {
        existingResult = await authenticatedSupabase
          .from('inquiry_messages')
          .select('html_body')
          .eq('gmail_message_id', message.gmailMessageId)
          .maybeSingle();
      } catch {
        existingResult = null;
      }
      if (
        existingResult?.error ||
        existingResult?.data?.html_body !== message.htmlBody
      ) {
        throw importError(
          'HTML_PERSIST_FAILED',
          'The imported email formatting could not be confirmed. Retry the same message and inquiry.',
        );
      }
    } else if (typeof rpcResult.data !== 'string') {
      throw importError(
        'HTML_PERSIST_FAILED',
        'The imported email formatting could not be confirmed. Retry the same message and inquiry.',
      );
    }
  }

  async function cleanupUploadedPaths(
    authenticatedSupabase,
    bucket,
    uploadedPaths,
  ) {
    if (uploadedPaths.length === 0) {
      return true;
    }

    let referencedPaths;
    try {
      const { data, error } = await authenticatedSupabase
        .from('inquiry_attachments')
        .select('storage_path')
        .eq('bucket_id', BUCKET_NAME)
        .in('storage_path', uploadedPaths);
      if (error || !Array.isArray(data)) {
        throw new Error('Could not verify attachment references.');
      }
      referencedPaths = new Set(data.map((row) => row.storage_path));
    } catch {
      logger.error('Gmail attachment cleanup reference check failed.');
      return false;
    }

    const unreferencedPaths = uploadedPaths.filter((path) =>
      !referencedPaths.has(path)
    );
    if (unreferencedPaths.length === 0) {
      return true;
    }
    try {
      const { error } = await bucket.remove(unreferencedPaths);
      if (error) {
        throw new Error('Storage cleanup failed.');
      }
      return true;
    } catch {
      logger.error('Gmail attachment cleanup failed.');
      return false;
    }
  }

  async function verifyExistingObject(bucket, path, bytes) {
    let result;
    try {
      result = await bucket.download(path);
    } catch {
      throw importError(
        'STORAGE_CONFLICT',
        'An attachment storage conflict could not be verified.',
      );
    }
    if (result?.error || !result?.data) {
      throw importError(
        'STORAGE_CONFLICT',
        'An attachment storage conflict could not be verified.',
      );
    }
    let existingBytes;
    try {
      existingBytes = await downloadedObjectToBuffer(result.data);
    } catch {
      existingBytes = null;
    }
    if (!existingBytes || !existingBytes.equals(bytes)) {
      throw importError(
        'STORAGE_CONFLICT',
        'An attachment already exists with different content.',
      );
    }
  }

  async function uploadAttachments(message, inquiryId, bucket, uploadedPaths) {
    const metadata = expectedAttachments(inquiryId, message);
    for (const [index, attachment] of message.attachments.entries()) {
      const path = metadata[index].storagePath;
      const bytes = toBuffer(attachment.data);
      let result;
      try {
        result = await bucket.upload(path, bytes, {
          contentType: attachment.mimeType,
          upsert: false,
        });
      } catch {
        throw importError(
          'STORAGE_UPLOAD_FAILED',
          'Unable to store a Gmail attachment.',
        );
      }
      if (!result?.error) {
        uploadedPaths.push(path);
        continue;
      }
      if (isStorageConflict(result.error)) {
        await verifyExistingObject(bucket, path, bytes);
        continue;
      }
      throw importError(
        'STORAGE_UPLOAD_FAILED',
        'Unable to store a Gmail attachment.',
      );
    }
    return metadata;
  }

  async function importMessage({
    inquiryId,
    message,
    authenticatedSupabase,
  }) {
    validateImport({ inquiryId, message, authenticatedSupabase });
    return withMessageLock(message.gmailMessageId, async () => {
      const bucket = storageClient.from(BUCKET_NAME);
      if (
        !bucket ||
        typeof bucket.upload !== 'function' ||
        typeof bucket.download !== 'function' ||
        typeof bucket.remove !== 'function'
      ) {
        throw importError(
          'STORAGE_UNAVAILABLE',
          'Attachment storage is unavailable.',
        );
      }

      const expected = expectedAttachments(inquiryId, message);
      const existingImport = await verifyCommittedImport(
        authenticatedSupabase,
        inquiryId,
        message,
        expected,
      );
      const wasAlreadyImported = existingImport.status === 'exact';
      const uploadedPaths = [];
      try {
        await uploadAttachments(
          message,
          inquiryId,
          bucket,
          uploadedPaths,
        );
      } catch (error) {
        const cleaned = await cleanupUploadedPaths(
          authenticatedSupabase,
          bucket,
          uploadedPaths,
        );
        if (!cleaned) {
          throw importError(
            'CLEANUP_FAILED',
            'Unable to clean up temporary attachment uploads.',
          );
        }
        if (error instanceof GmailInboundImportServiceError) {
          throw error;
        }
        throw importError(
          'STORAGE_UPLOAD_FAILED',
          'Unable to store Gmail attachments.',
        );
      }

      const arguments_ = {
        p_inquiry_id: inquiryId,
        p_gmail_message_id: message.gmailMessageId,
        p_gmail_thread_id: message.gmailThreadId,
        p_sender_email: message.senderEmail,
        p_recipient_email: message.recipientEmail,
        p_subject: message.subject,
        p_body: message.body,
        p_received_at: message.receivedAt,
        p_attachments: message.attachments.map((attachment) => ({
          gmail_attachment_id: attachment.gmailAttachmentId,
          storage_key: attachment.storageKey,
          file_name: attachment.fileName,
          mime_type: attachment.mimeType,
          size_bytes: attachment.sizeBytes,
        })),
      };

      let rpcResult;
      let rpcThrew = false;
      try {
        rpcResult = await authenticatedSupabase.rpc(
          'import_inbound_gmail_message',
          arguments_,
        );
      } catch {
        rpcThrew = true;
      }

      if (!rpcThrew && !rpcResult?.error && typeof rpcResult?.data === 'string') {
        await persistHtmlBody(authenticatedSupabase, message);
        return {
          messageId: rpcResult.data,
          replayed: wasAlreadyImported,
        };
      }

      const verification = await verifyCommittedImport(
        authenticatedSupabase,
        inquiryId,
        message,
        expected,
      );
      if (verification.status === 'exact') {
        await persistHtmlBody(authenticatedSupabase, message);
        return { messageId: verification.messageId, replayed: true };
      }

      const errorCode = rpcResult?.error?.code;
      const isDefiniteFailure = !rpcThrew &&
        DEFINITE_RPC_FAILURE_CODES.has(errorCode);
      if (!isDefiniteFailure || verification.status === 'unknown') {
        throw importError(
          'IMPORT_OUTCOME_UNKNOWN',
          'Gmail import outcome could not be confirmed. Retry the same message and inquiry.',
        );
      }

      const cleaned = await cleanupUploadedPaths(
        authenticatedSupabase,
        bucket,
        uploadedPaths,
      );
      if (!cleaned) {
        throw importError(
          'CLEANUP_FAILED',
          'The import failed and temporary attachment cleanup is incomplete.',
        );
      }
      throw importError(
        errorCode === '23505' ? 'IMPORT_CONFLICT' : 'IMPORT_REJECTED',
        errorCode === '23505'
          ? 'Gmail message data conflicts with an existing import.'
          : 'Gmail message could not be imported.',
      );
    });
  }

  return Object.freeze({ importMessage });
}
