import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';
import { google } from 'googleapis';
import { DELIVERY_REFERENCE_PATTERN } from './gmailDeliveryReference.js';

const MAX_ATTACHMENT_COUNT = 10;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const MAX_HTML_BODY_BYTES = 5 * 1024 * 1024;
const MAX_MIME_DEPTH = 20;
const MAX_MIME_PARTS = 500;
const gmailIdPattern = /^[A-Za-z0-9_-]{1,255}$/;
const emailPattern =
  /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;
const emailSearchPattern =
  /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+/gi;

export class GoogleGmailMessageImporterError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GoogleGmailMessageImporterError';
    this.code = code;
  }
}

function importerError(code, message) {
  return new GoogleGmailMessageImporterError(code, message);
}

function decodeBase64Url(value, code = 'INVALID_MESSAGE') {
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z0-9_-]*(?:={0,2})$/.test(value)
  ) {
    throw importerError(code, 'Gmail returned malformed encoded content.');
  }

  const unpadded = value.replace(/=+$/, '');
  const padding = value.length - unpadded.length;
  const expectedPadding = (4 - (unpadded.length % 4)) % 4;
  if (
    unpadded.length % 4 === 1 ||
    (padding > 0 && (value.length % 4 !== 0 || padding !== expectedPadding))
  ) {
    throw importerError(code, 'Gmail returned malformed encoded content.');
  }

  const bytes = Buffer.from(unpadded, 'base64url');
  if (bytes.toString('base64url') !== unpadded) {
    throw importerError(code, 'Gmail returned malformed encoded content.');
  }
  return bytes;
}

function decodeStandardBase64(value) {
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z0-9+/]*(?:={0,2})$/.test(value)
  ) {
    throw importerError('INVALID_MESSAGE', 'Gmail returned a malformed header.');
  }

  const unpadded = value.replace(/=+$/, '');
  const padding = value.length - unpadded.length;
  const expectedPadding = (4 - (unpadded.length % 4)) % 4;
  if (
    unpadded.length % 4 === 1 ||
    (padding > 0 && (value.length % 4 !== 0 || padding !== expectedPadding))
  ) {
    throw importerError('INVALID_MESSAGE', 'Gmail returned a malformed header.');
  }

  const bytes = Buffer.from(unpadded, 'base64');
  if (bytes.toString('base64').replace(/=+$/, '') !== unpadded) {
    throw importerError('INVALID_MESSAGE', 'Gmail returned a malformed header.');
  }
  return bytes;
}

function decodeQuotedPrintableWord(value) {
  const bytes = [];
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (character === '_') {
      bytes.push(0x20);
    } else if (character === '=') {
      const pair = value.slice(index + 1, index + 3);
      if (!/^[0-9a-f]{2}$/i.test(pair)) {
        throw importerError('INVALID_MESSAGE', 'Gmail returned a malformed header.');
      }
      bytes.push(Number.parseInt(pair, 16));
      index += 2;
    } else {
      const codePoint = value.charCodeAt(index);
      if (codePoint > 0x7f) {
        throw importerError('INVALID_MESSAGE', 'Gmail returned a malformed header.');
      }
      bytes.push(codePoint);
    }
  }
  return Buffer.from(bytes);
}

function decodeHeader(value) {
  if (typeof value !== 'string') {
    return '';
  }

  const unfolded = value.replace(/\r?\n[ \t]+/g, ' ');
  const withoutEncodedWordWhitespace =
    unfolded.replace(/(\?=)[ \t]+(?==\?)/g, '$1');

  return withoutEncodedWordWhitespace.replace(
    /=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,
    (encodedWord, charset, encoding, content) => {
      let bytes;
      try {
        bytes = encoding.toLowerCase() === 'b'
          ? decodeStandardBase64(content)
          : decodeQuotedPrintableWord(content);
        return new TextDecoder(charset, { fatal: true }).decode(bytes);
      } catch {
        throw importerError('INVALID_MESSAGE', 'Gmail returned a malformed header.');
      }
    },
  );
}

function getHeaderValues(headers, targetName) {
  if (headers === undefined || headers === null) {
    return [];
  }
  if (!Array.isArray(headers)) {
    throw importerError('INVALID_MESSAGE', 'Gmail returned malformed MIME headers.');
  }

  const values = [];
  for (const header of headers) {
    if (
      !header ||
      typeof header.name !== 'string' ||
      typeof header.value !== 'string'
    ) {
      throw importerError('INVALID_MESSAGE', 'Gmail returned malformed MIME headers.');
    }
    if (header.name.toLowerCase() === targetName.toLowerCase()) {
      values.push(decodeHeader(header.value));
    }
  }
  return values;
}

function firstHeader(headers, name) {
  return getHeaderValues(headers, name)[0] ?? null;
}

function parseEmailAddresses(value) {
  if (!value) {
    return [];
  }
  return [...new Set(
    (value.match(emailSearchPattern) ?? [])
      .map((address) => address.toLowerCase())
      .filter((address) => emailPattern.test(address)),
  )];
}

function containsControlCharacter(value) {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint <= 0x1f || codePoint === 0x7f) {
      return true;
    }
  }
  return false;
}

function sanitizeFileName(value, index, mimeType) {
  const safeCharacters = Array.from(
    (typeof value === 'string' ? value : '')
      .replace(/\\/g, '/')
      .split('/')
      .pop(),
  )
    .map((character) => {
      const codePoint = character.codePointAt(0);
      return codePoint <= 0x1f || codePoint === 0x7f ? '_' : character;
    })
    .join('')
    .trim();
  const extension = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
    'text/plain': 'txt',
  }[mimeType];
  const normalizedName = safeCharacters.replace(/^\.+/, '');
  const lastDot = normalizedName.lastIndexOf('.');
  const stem = lastDot > 0
    ? normalizedName.slice(0, lastDot)
    : normalizedName;
  const safeStem = Array.from(stem).slice(0, 250).join('').trim() ||
    `attachment-${index + 1}`;
  return `${safeStem}.${extension}`;
}

function createStorageKey(messageId, attachmentId) {
  return createHash('sha256')
    .update(messageId)
    .update('\0')
    .update(attachmentId)
    .digest('hex');
}

function detectSupportedMimeType(bytes) {
  if (bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes.length >= 4 &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9) {
    return 'image/jpeg';
  }

  if (
    bytes.length >= 45 &&
    bytes.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ) &&
    bytes.readUInt32BE(8) === 13 &&
    bytes.toString('ascii', 12, 16) === 'IHDR' &&
    bytes.toString('ascii', bytes.length - 8, bytes.length - 4) === 'IEND'
  ) {
    return 'image/png';
  }

  if (
    bytes.length >= 20 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP' &&
    bytes.readUInt32LE(4) + 8 === bytes.length
  ) {
    return 'image/webp';
  }

  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 5) === '%PDF-' &&
    bytes.toString('ascii', Math.max(0, bytes.length - 1024))
      .trimEnd()
      .endsWith('%%EOF')
  ) {
    return 'application/pdf';
  }

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    for (const character of text) {
      const codePoint = character.codePointAt(0);
      if (
        codePoint <= 0x08 ||
        codePoint === 0x0b ||
        codePoint === 0x0c ||
        (codePoint >= 0x0e && codePoint <= 0x1f) ||
        codePoint === 0x7f
      ) {
        return null;
      }
    }
    return 'text/plain';
  } catch {
    return null;
  }
}

function isAttachmentPart(part, headers) {
  const fileName = typeof part.filename === 'string'
    ? part.filename.trim()
    : '';
  const attachmentId = part.body?.attachmentId;
  const disposition = firstHeader(headers, 'Content-Disposition');
  return fileName.length > 0 ||
    (typeof attachmentId === 'string' && attachmentId.length > 0) ||
    (typeof disposition === 'string' && /^\s*attachment\b/i.test(disposition));
}

function inspectMimeParts(payload) {
  const plainTextParts = [];
  const htmlParts = [];
  const attachmentParts = [];
  let partCount = 0;

  function visit(part, depth) {
    if (
      !part ||
      typeof part !== 'object' ||
      Array.isArray(part) ||
      depth > MAX_MIME_DEPTH
    ) {
      throw importerError('INVALID_MESSAGE', 'Gmail returned malformed MIME content.');
    }

    partCount += 1;
    if (partCount > MAX_MIME_PARTS) {
      throw importerError('INVALID_MESSAGE', 'Gmail message has too many MIME parts.');
    }

    const headers = part.headers ?? [];
    if (
      part.body !== undefined &&
      (!part.body || typeof part.body !== 'object' || Array.isArray(part.body))
    ) {
      throw importerError('INVALID_MESSAGE', 'Gmail returned malformed MIME content.');
    }
    if (
      part.body?.attachmentId !== undefined &&
      part.body.attachmentId !== null &&
      (typeof part.body.attachmentId !== 'string' ||
        part.body.attachmentId.trim() === '')
    ) {
      throw importerError('INVALID_MESSAGE', 'Gmail returned malformed MIME content.');
    }
    if (isAttachmentPart(part, headers)) {
      attachmentParts.push({
        attachmentId: part.body?.attachmentId ?? null,
        data: part.body?.data ?? null,
        declaredSize: part.body?.size,
        fileName: part.filename,
      });
      return;
    }

    if (
      part.mimeType !== undefined &&
      typeof part.mimeType !== 'string'
    ) {
      throw importerError('INVALID_MESSAGE', 'Gmail returned malformed MIME content.');
    }

    const mimeType = (part.mimeType ?? '').split(';', 1)[0].trim().toLowerCase();
    if (part.body?.data !== undefined) {
      if (typeof part.body.data !== 'string') {
        throw importerError('INVALID_MESSAGE', 'Gmail returned malformed MIME content.');
      }
      const bytes = decodeBase64Url(part.body.data);
      let text;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        throw importerError('INVALID_MESSAGE', 'Gmail returned malformed text content.');
      }
      if (mimeType === 'text/plain') {
        plainTextParts.push(text);
      } else if (mimeType === 'text/html') {
        htmlParts.push(text);
      }
    }

    if (part.parts !== undefined) {
      if (!Array.isArray(part.parts)) {
        throw importerError('INVALID_MESSAGE', 'Gmail returned malformed MIME content.');
      }
      for (const child of part.parts) {
        visit(child, depth + 1);
      }
    }
  }

  visit(payload, 0);
  return { plainTextParts, htmlParts, attachmentParts };
}

function getReceivedAt(internalDate) {
  if (
    (typeof internalDate !== 'string' && typeof internalDate !== 'number') ||
    String(internalDate).trim() === ''
  ) {
    throw importerError('INVALID_MESSAGE', 'Gmail message timestamp is missing.');
  }
  const milliseconds = Number(internalDate);
  if (
    !Number.isSafeInteger(milliseconds) ||
    milliseconds < 0 ||
    !Number.isFinite(new Date(milliseconds).getTime())
  ) {
    throw importerError('INVALID_MESSAGE', 'Gmail message timestamp is invalid.');
  }
  return new Date(milliseconds).toISOString();
}

function getRfcMessageIds(value) {
  if (typeof value !== 'string' || containsControlCharacter(value)) {
    return [];
  }
  return (value.match(/<[^<>\s@]+@[^<>\s@]+>/g) ?? [])
    .filter((messageId) => messageId.length <= 255);
}

function getMessageMetadata(message, expectedMessageId, mailboxEmail) {
  if (
    !message ||
    typeof message !== 'object' ||
    message.id !== expectedMessageId ||
    typeof message.threadId !== 'string' ||
    message.threadId.trim() === ''
  ) {
    throw importerError('INVALID_MESSAGE', 'Gmail returned an invalid message.');
  }

  const headers = message.payload?.headers;
  const senderAddresses = parseEmailAddresses(firstHeader(headers, 'From'));
  if (senderAddresses.length !== 1) {
    throw importerError(
      'INVALID_MESSAGE',
      'Gmail message does not have one unambiguous sender.',
    );
  }

  const toHeader = getHeaderValues(headers, 'To').join(', ');
  const recipientAddresses = parseEmailAddresses(toHeader);
  const fallbackMailbox = typeof mailboxEmail === 'string'
    ? mailboxEmail.trim().toLowerCase()
    : '';
  const recipientEmail = recipientAddresses.length > 0
    ? recipientAddresses.join(', ')
    : emailPattern.test(fallbackMailbox)
      ? fallbackMailbox
      : '';
  if (!recipientEmail) {
    throw importerError(
      'INVALID_MESSAGE',
      'Gmail message does not have a usable recipient.',
    );
  }

  return {
    gmailMessageId: message.id,
    gmailThreadId: message.threadId,
    senderEmail: senderAddresses[0],
    recipientEmail,
    subject: firstHeader(headers, 'Subject'),
    rfcMessageId: firstHeader(headers, 'Message-ID'),
    inReplyTo: firstHeader(headers, 'In-Reply-To'),
    references: getHeaderValues(headers, 'References').join(' '),
    receivedAt: getReceivedAt(message.internalDate),
  };
}

function htmlToPlainText(value) {
  const withoutActiveContent = value
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(
      /<(script|style|iframe|object|embed|svg|math|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      ' ',
    )
    .replace(/<(?:br|hr)\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ');
  const decoded = withoutActiveContent.replace(
    /&(#(?:x[0-9a-f]+|[0-9]+)|amp|lt|gt|quot|apos|nbsp);/gi,
    (entity, value_) => {
      if (value_[0] !== '#') {
        const named = {
          amp: '&',
          lt: '<',
          gt: '>',
          quot: '"',
          apos: "'",
          nbsp: ' ',
        };
        return named[value_.toLowerCase()] ?? entity;
      }

      const codePoint = value_[1].toLowerCase() === 'x'
        ? Number.parseInt(value_.slice(2), 16)
        : Number.parseInt(value_.slice(1), 10);
      if (
        !Number.isInteger(codePoint) ||
        codePoint <= 0 ||
        codePoint > 0x10ffff ||
        (codePoint >= 0xd800 && codePoint <= 0xdfff)
      ) {
        return ' ';
      }
      return String.fromCodePoint(codePoint);
    },
  );
  return decoded
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,!?;:])/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function validateDeclaredAttachmentSize(part) {
  if (part.declaredSize === undefined || part.declaredSize === null) {
    return null;
  }
  if (
    typeof part.declaredSize !== 'number' &&
    (
      typeof part.declaredSize !== 'string' ||
      part.declaredSize.trim() === ''
    )
  ) {
    throw importerError('INVALID_ATTACHMENT', 'Gmail attachment size is invalid.');
  }
  const size = Number(part.declaredSize);
  if (!Number.isSafeInteger(size) || size < 0) {
    throw importerError('INVALID_ATTACHMENT', 'Gmail attachment size is invalid.');
  }
  if (size > MAX_ATTACHMENT_BYTES) {
    throw importerError('ATTACHMENT_TOO_LARGE', 'Gmail attachment exceeds the permitted size.');
  }
  return size;
}

function createOAuthClient(config) {
  return new google.auth.OAuth2(
    config.clientId,
    config.clientSecret,
    config.redirectUri,
  );
}

export function createGoogleGmailMessageImporter({
  connectionStore,
  createTokenStore,
  oauthConfig,
  oauthClientFactory = createOAuthClient,
  gmailClientFactory = (oauthClient) =>
    google.gmail({ version: 'v1', auth: oauthClient }),
} = {}) {
  if (!connectionStore || typeof connectionStore.get !== 'function') {
    throw new TypeError('A Google mailbox connection store is required.');
  }
  if (typeof createTokenStore !== 'function') {
    throw new TypeError('A Google refresh-token store factory is required.');
  }

  async function createAuthenticatedGmailClient() {
    let connection;
    try {
      connection = await connectionStore.get();
    } catch {
      throw importerError(
        'CONNECTION_UNAVAILABLE',
        'Unable to retrieve the connected Gmail mailbox.',
      );
    }
    if (!connection) {
      throw importerError('NOT_CONNECTED', 'No Gmail mailbox is connected.');
    }

    let refreshToken;
    try {
      const tokenStore = await createTokenStore();
      if (!tokenStore || typeof tokenStore.get !== 'function') {
        throw new Error('Invalid token store.');
      }
      refreshToken = await tokenStore.get(
        connection.secret_reference,
        connection.secret_version,
      );
    } catch {
      throw importerError(
        'TOKEN_UNAVAILABLE',
        'Unable to access the connected Gmail credentials.',
      );
    }
    if (typeof refreshToken !== 'string' || refreshToken.trim() === '') {
      throw importerError(
        'TOKEN_UNAVAILABLE',
        'Unable to access the connected Gmail credentials.',
      );
    }

    let gmail;
    try {
      const oauthClient = oauthClientFactory(oauthConfig);
      oauthClient.setCredentials({ refresh_token: refreshToken });
      gmail = gmailClientFactory(oauthClient);
    } catch {
      throw importerError(
        'GMAIL_CLIENT_UNAVAILABLE',
        'Unable to initialize the Gmail API client.',
      );
    }

    return { connection, gmail };
  }

  async function fetchAttachment(gmail, messageId, attachmentPart, index) {
    const declaredSize = validateDeclaredAttachmentSize(attachmentPart);
    if (
      attachmentPart.attachmentId !== null &&
      (
        attachmentPart.attachmentId.length > 1024 ||
        containsControlCharacter(attachmentPart.attachmentId)
      )
    ) {
      throw importerError(
        'INVALID_ATTACHMENT',
        'Gmail attachment identifier is invalid.',
      );
    }
    let encodedData = attachmentPart.data;

    if (attachmentPart.attachmentId) {
      let response;
      try {
        response = await gmail.users.messages.attachments.get({
          userId: 'me',
          messageId,
          id: attachmentPart.attachmentId,
        });
      } catch {
        throw importerError(
          'ATTACHMENT_FETCH_FAILED',
          'Unable to retrieve a Gmail attachment.',
        );
      }
      encodedData = response?.data?.data;
    }

    if (typeof encodedData !== 'string') {
      throw importerError(
        'ATTACHMENT_DATA_MISSING',
        'Gmail attachment data is missing.',
      );
    }

    const bytes = decodeBase64Url(encodedData, 'INVALID_ATTACHMENT');
    if (bytes.length === 0) {
      throw importerError(
        'INVALID_ATTACHMENT',
        'Gmail returned an empty attachment.',
      );
    }
    if (bytes.length > MAX_ATTACHMENT_BYTES) {
      throw importerError(
        'ATTACHMENT_TOO_LARGE',
        'Gmail attachment exceeds the permitted size.',
      );
    }
    if (declaredSize !== null && declaredSize !== bytes.length) {
      throw importerError(
        'INVALID_ATTACHMENT',
        'Gmail attachment size does not match its content.',
      );
    }

    const mimeType = detectSupportedMimeType(bytes);
    if (!mimeType) {
      throw importerError(
        'UNSUPPORTED_ATTACHMENT_TYPE',
        'Gmail attachment content has an unsupported file type.',
      );
    }

    return {
      gmailAttachmentId: attachmentPart.attachmentId ??
        `inline-${index + 1}`,
      fileName: sanitizeFileName(
        attachmentPart.fileName,
        index,
        mimeType,
      ),
      mimeType,
      sizeBytes: bytes.length,
      storageKey: createStorageKey(messageId, attachmentPart.attachmentId ??
        `inline-${index + 1}`),
      data: bytes,
    };
  }

  function validateMessageId(gmailMessageId) {
    if (typeof gmailMessageId !== 'string' || !gmailIdPattern.test(gmailMessageId)) {
      throw importerError('INVALID_MESSAGE_ID', 'Gmail message ID is invalid.');
    }
  }

  async function fetchGmailMessage(gmail, gmailMessageId, format, extra = {}) {
    let response;
    try {
      response = await gmail.users.messages.get({
        userId: 'me',
        id: gmailMessageId,
        format,
        ...extra,
      });
    } catch {
      throw importerError('MESSAGE_FETCH_FAILED', 'Unable to retrieve the Gmail message.');
    }
    return response?.data;
  }

  async function getConnectedMailbox() {
    const { connection } = await createAuthenticatedGmailClient();
    if (
      typeof connection.mailbox_email !== 'string' ||
      !emailPattern.test(connection.mailbox_email)
    ) {
      throw importerError(
        'CONNECTION_UNAVAILABLE',
        'The connected Gmail mailbox is invalid.',
      );
    }
    return connection.mailbox_email.toLowerCase();
  }

  async function getReplyContext(gmailMessageId) {
    validateMessageId(gmailMessageId);
    const { connection, gmail } = await createAuthenticatedGmailClient();
    const message = await fetchGmailMessage(gmail, gmailMessageId, 'metadata', {
      metadataHeaders: [
        'From',
        'To',
        'Subject',
        'Message-ID',
        'In-Reply-To',
        'References',
      ],
    });
    const metadata = getMessageMetadata(
      message,
      gmailMessageId,
      connection.mailbox_email,
    );
    const rfcMessageId = getRfcMessageIds(metadata.rfcMessageId)[0] ?? null;
    const priorReferences = getRfcMessageIds(metadata.references);
    if (rfcMessageId && !priorReferences.includes(rfcMessageId)) {
      priorReferences.push(rfcMessageId);
    }
    const inReplyTo = rfcMessageId ??
      getRfcMessageIds(metadata.inReplyTo).at(-1) ??
      null;
    while (
      priorReferences.slice(-50).join(' ').length > 4096 &&
      priorReferences.length > 0
    ) {
      priorReferences.shift();
    }
    return {
      gmailMessageId: metadata.gmailMessageId,
      gmailThreadId: metadata.gmailThreadId,
      senderEmail: metadata.senderEmail,
      subject: metadata.subject,
      inReplyTo,
      references: priorReferences.slice(-50).join(' '),
    };
  }

  // timeoutMs (optional): aborts the Gmail HTTP request after that many
  // milliseconds. A timed-out send may still have been delivered.
  async function sendMessage({ raw, threadId = null, timeoutMs = null } = {}) {
    if (
      typeof raw !== 'string' ||
      raw.length === 0 ||
      raw.length > 2 * 1024 * 1024 ||
      !/^[A-Za-z0-9_-]+$/.test(raw) ||
      (threadId !== null &&
        (
          typeof threadId !== 'string' ||
          threadId.length > 255 ||
          !gmailIdPattern.test(threadId)
        )) ||
      (timeoutMs !== null &&
        (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120_000))
    ) {
      throw importerError('INVALID_MESSAGE', 'The Gmail reply is invalid.');
    }

    const { connection, gmail } = await createAuthenticatedGmailClient();
    let response;
    try {
      const params = {
        userId: 'me',
        requestBody: {
          raw,
          ...(threadId ? { threadId } : {}),
        },
      };
      response = timeoutMs === null
        ? await gmail.users.messages.send(params)
        : await gmail.users.messages.send(params, { timeout: timeoutMs });
    } catch (error) {
      const failure = importerError(
        'MESSAGE_SEND_FAILED',
        'Gmail could not confirm the reply was sent.',
      );
      const status = Number(error?.response?.status ?? error?.code);
      if (Number.isInteger(status)) {
        failure.status = status;
      }
      // The OAuth access-token refresh failed, so the send request itself was
      // never made.
      if (error?.response?.data?.error === 'invalid_grant') {
        failure.authFailed = true;
      }
      throw failure;
    }

    const data = response?.data;
    if (
      !data ||
      typeof data.id !== 'string' ||
      !gmailIdPattern.test(data.id) ||
      typeof data.threadId !== 'string' ||
      !gmailIdPattern.test(data.threadId)
    ) {
      throw importerError(
        'MESSAGE_SEND_UNCONFIRMED',
        'Gmail could not confirm the reply was sent.',
      );
    }
    return {
      gmailMessageId: data.id,
      gmailThreadId: data.threadId,
      senderEmail: connection.mailbox_email.toLowerCase(),
    };
  }

  async function findSentMessageByRfcMessageId(rfcMessageId) {
    const messageIds = getRfcMessageIds(rfcMessageId);
    if (messageIds.length !== 1 || messageIds[0] !== rfcMessageId) {
      throw importerError('INVALID_MESSAGE', 'The Gmail reply identifier is invalid.');
    }
    const { gmail } = await createAuthenticatedGmailClient();
    let response;
    try {
      response = await gmail.users.messages.list({
        userId: 'me',
        labelIds: ['SENT'],
        q: `rfc822msgid:${rfcMessageId.slice(1, -1)}`,
        maxResults: 5,
      });
    } catch {
      throw importerError(
        'MESSAGE_SEARCH_FAILED',
        'Gmail could not confirm the reply status.',
      );
    }

    const items = response?.data?.messages ?? [];
    if (!Array.isArray(items)) {
      throw importerError(
        'MESSAGE_SEARCH_FAILED',
        'Gmail could not confirm the reply status.',
      );
    }
    for (const item of items) {
      if (!item || typeof item.id !== 'string' || !gmailIdPattern.test(item.id)) {
        continue;
      }
      const message = await fetchGmailMessage(gmail, item.id, 'metadata', {
        metadataHeaders: ['Message-ID'],
      });
      if (message?.id !== item.id || typeof message.threadId !== 'string') {
        continue;
      }
      const foundMessageId = getRfcMessageIds(
        firstHeader(message.payload?.headers, 'Message-ID'),
      )[0];
      if (
        foundMessageId === rfcMessageId &&
        gmailIdPattern.test(message.threadId)
      ) {
        return {
          gmailMessageId: item.id,
          gmailThreadId: message.threadId,
        };
      }
    }
    return null;
  }

  // Searches the Sent folder for a delivery reference (see
  // gmailDeliveryReference.js) and describes each result without returning
  // any message content: IDs, recipients, subject, internal date, and whether
  // the body really contains the reference. Throws MESSAGE_SEARCH_FAILED /
  // MESSAGE_FETCH_FAILED when Gmail cannot be searched; callers must treat
  // that as "could not check", never as "not found".
  async function findSentMessagesByReference(reference) {
    if (typeof reference !== 'string' || !DELIVERY_REFERENCE_PATTERN.test(reference)) {
      throw importerError('INVALID_MESSAGE', 'The delivery reference is invalid.');
    }
    const { gmail } = await createAuthenticatedGmailClient();
    let response;
    try {
      response = await gmail.users.messages.list({
        userId: 'me',
        labelIds: ['SENT'],
        q: `"${reference}"`,
        maxResults: 10,
      });
    } catch {
      throw importerError(
        'MESSAGE_SEARCH_FAILED',
        'Gmail could not confirm the message status.',
      );
    }

    const items = response?.data?.messages ?? [];
    if (!Array.isArray(items)) {
      throw importerError(
        'MESSAGE_SEARCH_FAILED',
        'Gmail could not confirm the message status.',
      );
    }

    const candidates = [];
    for (const item of items) {
      if (!item || typeof item.id !== 'string' || !gmailIdPattern.test(item.id)) {
        continue;
      }
      const message = await fetchGmailMessage(gmail, item.id, 'full');
      if (
        message?.id !== item.id ||
        typeof message.threadId !== 'string' ||
        !gmailIdPattern.test(message.threadId)
      ) {
        continue;
      }
      let recipients = [];
      let subject = null;
      let containsReference = false;
      try {
        const headers = message.payload?.headers;
        recipients = [...new Set(['To', 'Cc', 'Bcc'].flatMap((name) =>
          getHeaderValues(headers, name).flatMap(parseEmailAddresses)))];
        subject = firstHeader(headers, 'Subject');
        const mime = inspectMimeParts(message.payload);
        const text = [
          ...mime.plainTextParts,
          ...mime.htmlParts.map((html) => htmlToPlainText(html)),
        ].join('\n');
        containsReference = text.includes(reference);
      } catch {
        // A message that cannot be parsed never counts as a match
        // (containsReference stays false).
      }
      candidates.push({
        gmailMessageId: item.id,
        gmailThreadId: message.threadId,
        recipients,
        subject,
        containsReference,
        internalDate: message.internalDate ?? null,
      });
    }
    return candidates;
  }

  async function listMessages({ maxResults = 25, pageToken } = {}) {
    if (
      !Number.isSafeInteger(maxResults) ||
      maxResults < 1 ||
      maxResults > 25 ||
      (pageToken !== undefined &&
        (typeof pageToken !== 'string' ||
          pageToken.length === 0 ||
          pageToken.length > 4096 ||
          containsControlCharacter(pageToken)))
    ) {
      throw importerError('INVALID_LIST_OPTIONS', 'Gmail message list options are invalid.');
    }

    const { connection, gmail } = await createAuthenticatedGmailClient();
    let response;
    try {
      response = await gmail.users.messages.list({
        userId: 'me',
        labelIds: ['INBOX'],
        maxResults,
        ...(pageToken ? { pageToken } : {}),
      });
    } catch {
      throw importerError(
        'MESSAGE_LIST_FAILED',
        'Unable to retrieve Gmail messages.',
      );
    }

    const data = response?.data;
    if (!data || !Array.isArray(data.messages ?? [])) {
      throw importerError('INVALID_MESSAGE_LIST', 'Gmail returned an invalid message list.');
    }

    const previews = await Promise.all((data.messages ?? []).map(async (item) => {
      if (!item || typeof item.id !== 'string' || !gmailIdPattern.test(item.id)) {
        throw importerError(
          'INVALID_MESSAGE_LIST',
          'Gmail returned an invalid message list.',
        );
      }
      const message = await fetchGmailMessage(gmail, item.id, 'metadata', {
        metadataHeaders: [
          'From',
          'To',
          'Subject',
          'Message-ID',
          'In-Reply-To',
          'References',
        ],
      });
      const metadata = getMessageMetadata(
        message,
        item.id,
        connection.mailbox_email,
      );
      return {
        gmailMessageId: metadata.gmailMessageId,
        gmailThreadId: metadata.gmailThreadId,
        senderEmail: metadata.senderEmail,
        recipientEmail: metadata.recipientEmail,
        subject: metadata.subject,
        receivedAt: metadata.receivedAt,
      };
    }));

    return {
      messages: previews,
      nextPageToken: typeof data.nextPageToken === 'string'
        ? data.nextPageToken
        : null,
    };
  }

  async function fetchMessage(gmailMessageId) {
    validateMessageId(gmailMessageId);
    const { connection, gmail } = await createAuthenticatedGmailClient();
    const message = await fetchGmailMessage(gmail, gmailMessageId, 'full');
    const metadata = getMessageMetadata(
      message,
      gmailMessageId,
      connection.mailbox_email,
    );
    const mime = inspectMimeParts(message.payload);
    if (mime.attachmentParts.length > MAX_ATTACHMENT_COUNT) {
      throw importerError(
        'TOO_MANY_ATTACHMENTS',
        'Gmail message exceeds the attachment count limit.',
      );
    }
    const attachmentIds = mime.attachmentParts.map((part, index) =>
      part.attachmentId ?? `inline-${index + 1}`,
    );
    if (new Set(attachmentIds).size !== attachmentIds.length) {
      throw importerError(
        'INVALID_MESSAGE',
        'Gmail message contains duplicate attachment identifiers.',
      );
    }

    let declaredTotalBytes = 0;
    for (const part of mime.attachmentParts) {
      const size = validateDeclaredAttachmentSize(part);
      if (size !== null) {
        declaredTotalBytes += size;
      }
    }
    if (declaredTotalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      throw importerError(
        'ATTACHMENTS_TOO_LARGE',
        'Gmail message attachments exceed the aggregate size limit.',
      );
    }

    const attachments = [];
    let totalAttachmentBytes = 0;
    for (const [index, part] of mime.attachmentParts.entries()) {
      const attachment = await fetchAttachment(
        gmail,
        gmailMessageId,
        part,
        index,
      );
      totalAttachmentBytes += attachment.sizeBytes;
      if (totalAttachmentBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
        throw importerError(
          'ATTACHMENTS_TOO_LARGE',
          'Gmail message attachments exceed the aggregate size limit.',
        );
      }
      attachments.push(attachment);
    }

    const hasPlainText = mime.plainTextParts.length > 0;
    const plainText = mime.plainTextParts.join('\n\n');
    const htmlBody = mime.htmlParts.length > 0
      ? mime.htmlParts.join('\n\n')
      : null;
    if (
      htmlBody !== null &&
      Buffer.byteLength(htmlBody, 'utf8') > MAX_HTML_BODY_BYTES
    ) {
      throw importerError(
        'MESSAGE_TOO_LARGE',
        'Gmail message HTML exceeds the permitted size.',
      );
    }
    const body = hasPlainText
      ? plainText
      : htmlToPlainText(htmlBody ?? '');

    return {
      ...metadata,
      body,
      htmlBody,
      bodyFormat: 'text/plain',
      attachments,
    };
  }

  return Object.freeze({
    findSentMessageByRfcMessageId,
    findSentMessagesByReference,
    fetchMessage,
    getConnectedMailbox,
    getReplyContext,
    listMessages,
    sendMessage,
  });
}

export { decodeBase64Url, detectSupportedMimeType };
