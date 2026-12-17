// Received email (EMAIL_PROVIDER=resend): an email that arrives at a reply
// address reply+<code>@<reply domain> is fetched from Resend by its ID and
// handed to the database (record_inbound_email), which decides:
//   attached  the code is known, the sender is the inquiry's email or an
//             email contact of its linked customer, and SPF or DKIM passed
//   held      anything else; only administrators see it and decide
// Each Resend email ID is stored once, so the webhook and the regular check
// can both deliver the same email safely.
//
// Attachments of an attached email are downloaded (Resend's links expire
// after an hour, so each download asks for a fresh link), checked on their
// content, and stored in the private bucket. Same limits as the Gmail
// import: at most 10, 20 MB each, 25 MB together, JPEG/PNG/WebP/PDF/plain
// text only. Anything else is left out (still listed for administrators).
//
// Never logged: addresses, subjects, bodies, file names, the reply code.
import { createHash } from 'node:crypto';
import { addressList, findReplyCode, replyCodeHash } from './replyCodes.js';
import { cleanHeaderText } from './resendMessages.js';
import { detectSupportedMimeType } from './googleGmailMessageImporter.js';

export const ATTACHMENT_BUCKET = 'inquiry-attachments';
const MAX_ATTACHMENTS = 10;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
const MAX_LISTED_ATTACHMENTS = 20;
const MAX_TEXT_CHARS = 200_000;
const MAX_HTML_CHARS = 1_000_000;
const PROVIDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RFC_ID_PATTERN = /^<[^<>\s[\]]+>$/;
const ERROR_CODE_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
};

export class ResendInboundError extends Error {
  constructor(code) {
    super('The received email could not be processed.');
    this.name = 'ResendInboundError';
    this.code = code;
  }
}

function safeCode(error, fallback) {
  return typeof error?.code === 'string' && ERROR_CODE_PATTERN.test(error.code)
    ? error.code
    : fallback;
}

export function headerValue(headers, name) {
  const want = name.toLowerCase();
  if (Array.isArray(headers)) {
    for (const entry of headers) {
      if (typeof entry?.name === 'string' && entry.name.toLowerCase() === want) {
        return typeof entry.value === 'string' ? entry.value : null;
      }
    }
    return null;
  }
  if (!headers || typeof headers !== 'object') {
    return null;
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === want) {
      if (Array.isArray(value)) {
        return value.filter((v) => typeof v === 'string').join(' ');
      }
      return typeof value === 'string' ? value : null;
    }
  }
  return null;
}

function authResult(value) {
  const raw = value && typeof value === 'object' ? value.result ?? value.status : value;
  const result = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return /^[a-z_]{1,20}$/.test(result) ? result : null;
}

// From an "Authentication-Results" header when Resend gives no
// authentication object: "spf=pass …; dkim=pass …; dmarc=pass …".
function authFromHeader(headerText, method) {
  if (typeof headerText !== 'string') {
    return null;
  }
  const match = headerText.toLowerCase().match(new RegExp(`(?:^|[;\\s])${method}=([a-z_]{1,20})`));
  return match ? match[1] : null;
}

export function readAuthentication(detail) {
  const object = detail?.authentication && typeof detail.authentication === 'object'
    ? detail.authentication
    : {};
  const header = headerValue(detail?.headers, 'authentication-results');
  return {
    spf: authResult(object.spf) ?? authFromHeader(header, 'spf'),
    dkim: authResult(object.dkim) ?? authFromHeader(header, 'dkim'),
    dmarc: authResult(object.dmarc) ?? authFromHeader(header, 'dmarc'),
  };
}

function cleanBody(value, max) {
  if (typeof value !== 'string') {
    return null;
  }
  // Remove NUL (PostgreSQL text cannot hold it).
  const cleaned = value.split(String.fromCharCode(0)).join('');
  return cleaned.length <= max ? cleaned : null;
}

function truncateText(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const cleaned = value.split(String.fromCharCode(0)).join('');
  return cleaned.length <= MAX_TEXT_CHARS
    ? cleaned
    : `${cleaned.slice(0, MAX_TEXT_CHARS - 40)}\n\n[Message shortened: it was too long.]`;
}

function cleanRfcId(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length >= 3 && trimmed.length <= 998 && RFC_ID_PATTERN.test(trimmed)
    ? trimmed
    : null;
}

function cleanReferences(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const ids = (value.match(/<[^<>\s]+>/g) ?? []).filter((id) => RFC_ID_PATTERN.test(id)).slice(-50);
  while (ids.join(' ').length > 4096 && ids.length > 0) {
    ids.shift();
  }
  return ids.length > 0 ? ids.join(' ') : null;
}

export function cleanFileName(value, mimeType, index) {
  const base = (typeof value === 'string' ? value : '').replace(/\\/g, '/').split('/').pop();
  const safe = [...base]
    .map((character) => {
      const code = character.codePointAt(0);
      return code <= 0x1f || code === 0x7f ? '_' : character;
    })
    .join('')
    .trim()
    .replace(/^\.+/, '');
  if (!EXTENSIONS[mimeType]) {
    return [...safe].slice(0, 250).join('').trim() || `attachment-${index + 1}`;
  }
  const dot = safe.lastIndexOf('.');
  const stem = ([...(dot > 0 ? safe.slice(0, dot) : safe)].slice(0, 200).join('').trim()) ||
    `attachment-${index + 1}`;
  return `${stem}.${EXTENSIONS[mimeType]}`;
}

export function storageKeyFor(providerEmailId, attachmentId) {
  return createHash('sha256').update(providerEmailId).update('\0').update(attachmentId).digest('hex');
}

// What the database keeps about attachments of a received email: IDs,
// names, types and sizes only (shown to administrators for held email).
export function listAttachments(detail) {
  const list = Array.isArray(detail?.attachments) ? detail.attachments : [];
  return list
    .filter((a) => PROVIDER_ID_PATTERN.test(String(a?.id)))
    .slice(0, MAX_LISTED_ATTACHMENTS)
    .map((a, index) => ({
      id: a.id,
      filename: cleanFileName(a.filename ?? a.name, null, index).slice(0, 255),
      content_type: typeof a.content_type === 'string' ? a.content_type.slice(0, 100).toLowerCase() : null,
      size: Number.isSafeInteger(a.size) && a.size >= 0 ? a.size : null,
    }));
}

export function createResendInboundService({
  settings,
  store,
  resend,
  storageClient,
  logger = console,
} = {}) {
  if (
    settings?.provider !== 'resend' ||
    settings.ready !== true ||
    !store ||
    typeof store.recordInboundEmail !== 'function' ||
    typeof store.addInboundAttachment !== 'function' ||
    !resend ||
    typeof resend.getReceivedEmail !== 'function' ||
    typeof resend.getReceivedAttachment !== 'function' ||
    typeof resend.downloadAttachment !== 'function' ||
    !storageClient ||
    typeof storageClient.from !== 'function'
  ) {
    throw new TypeError('Resend inbound service dependencies are required.');
  }

  function logProblem(stage, code) {
    logger.error('Received email problem.', { stage, code });
  }

  async function storeObject(bucket, path, bytes, mimeType) {
    const result = await bucket.upload(path, bytes, { contentType: mimeType, upsert: false });
    if (!result?.error) {
      return;
    }
    const status = Number(result.error.statusCode ?? result.error.status);
    if (status !== 409 && result.error.error !== 'Duplicate') {
      throw new ResendInboundError('STORAGE_UPLOAD_FAILED');
    }
    // Already there from an earlier try: accept it only with the same bytes.
    const existing = await bucket.download(path);
    const data = existing?.data;
    const existingBytes = data && typeof data.arrayBuffer === 'function'
      ? Buffer.from(await data.arrayBuffer())
      : Buffer.isBuffer(data) ? data : null;
    if (existing?.error || !existingBytes || !existingBytes.equals(bytes)) {
      throw new ResendInboundError('STORAGE_CONFLICT');
    }
  }

  // Downloads and stores the attachments of an attached message. Safe to
  // repeat: each attachment is stored and recorded once.
  // Returns { stored, skipped, pending } counts.
  async function storeAttachments({ providerEmailId, inquiryId, messageId, attachments }) {
    const counts = { stored: 0, skipped: 0, pending: 0 };
    if (!Array.isArray(attachments) || attachments.length === 0) {
      return counts;
    }
    const bucket = storageClient.from(ATTACHMENT_BUCKET);
    let total = 0;
    let accepted = 0;
    for (const [index, attachment] of attachments.entries()) {
      if (
        accepted >= MAX_ATTACHMENTS ||
        (attachment.size !== null && attachment.size > MAX_ATTACHMENT_BYTES) ||
        (attachment.size !== null && total + attachment.size > MAX_TOTAL_BYTES)
      ) {
        counts.skipped += 1;
        continue;
      }
      try {
        const link = await resend.getReceivedAttachment(providerEmailId, attachment.id);
        const bytes = await resend.downloadAttachment(link?.download_url, {
          maxBytes: MAX_ATTACHMENT_BYTES,
        });
        const mimeType = detectSupportedMimeType(bytes);
        if (!mimeType || total + bytes.length > MAX_TOTAL_BYTES) {
          counts.skipped += 1;
          continue;
        }
        const storageKey = storageKeyFor(providerEmailId, attachment.id);
        await storeObject(bucket, `${inquiryId}/${providerEmailId}/${storageKey}`, bytes, mimeType);
        await store.addInboundAttachment({
          messageId,
          providerAttachmentId: attachment.id,
          fileName: cleanFileName(attachment.filename, mimeType, index),
          mimeType,
          sizeBytes: bytes.length,
          storageKey,
        });
        total += bytes.length;
        accepted += 1;
        counts.stored += 1;
      } catch (error) {
        if (error?.code === 'DOWNLOAD_TOO_LARGE') {
          counts.skipped += 1;
          continue;
        }
        logProblem('attachment', safeCode(error, 'ATTACHMENT_FAILED'));
        counts.pending += 1;
      }
    }
    return counts;
  }

  // Reads one received email from Resend and records it.
  // Returns { result: 'ignored' } for email not sent to the reply domain.
  async function processReceivedEmail(providerEmailId) {
    if (!PROVIDER_ID_PATTERN.test(String(providerEmailId))) {
      throw new ResendInboundError('INVALID_EMAIL_ID');
    }
    let detail;
    try {
      detail = await resend.getReceivedEmail(providerEmailId);
    } catch (error) {
      throw new ResendInboundError(safeCode(error, 'RESEND_READ_FAILED'));
    }
    if (!detail || typeof detail !== 'object') {
      throw new ResendInboundError('RESEND_INVALID_RESPONSE');
    }
    const recipients = [
      ...addressList(detail.to),
      ...addressList(detail.cc),
      ...addressList(detail.received_for),
    ];
    const { ours, code } = findReplyCode(recipients, settings.replyDomain);
    if (!ours) {
      return { result: 'ignored' };
    }
    const sender = addressList(detail.from)[0] ?? null;
    const receivedAt = new Date(detail.created_at ?? detail.received_at);
    if (!sender || Number.isNaN(receivedAt.getTime())) {
      throw new ResendInboundError('RESEND_INVALID_EMAIL');
    }
    const auth = readAuthentication(detail);
    const attachments = listAttachments(detail);
    const recorded = await store.recordInboundEmail({
      providerEmailId,
      receivedAt: receivedAt.toISOString(),
      senderEmail: sender,
      codeHash: code ? replyCodeHash(code) : null,
      subject: cleanHeaderText(detail.subject, ''),
      textBody: truncateText(detail.text),
      htmlBody: cleanBody(detail.html, MAX_HTML_CHARS),
      rfcMessageId: cleanRfcId(headerValue(detail.headers, 'message-id') ?? detail.message_id),
      referencesHeader: cleanReferences(headerValue(detail.headers, 'references')),
      spf: auth.spf,
      dkim: auth.dkim,
      dmarc: auth.dmarc,
      attachments,
    });
    let counts = { stored: 0, skipped: 0, pending: 0 };
    if (recorded.status === 'attached' && recorded.messageId && recorded.inquiryId) {
      counts = await storeAttachments({
        providerEmailId,
        inquiryId: recorded.inquiryId,
        messageId: recorded.messageId,
        attachments,
      });
    }
    return {
      result: recorded.status,
      isNew: recorded.isNew,
      inboundId: recorded.inboundId,
      attachments: counts,
    };
  }

  // After an administrator attached a held email: store its attachments.
  async function storeAttachmentsForDecision({ providerEmailId, inquiryId, messageId, attachments }) {
    if (
      !PROVIDER_ID_PATTERN.test(String(providerEmailId)) ||
      !UUID_PATTERN.test(String(inquiryId)) ||
      !UUID_PATTERN.test(String(messageId))
    ) {
      throw new ResendInboundError('INVALID_DECISION_RESULT');
    }
    const list = (Array.isArray(attachments) ? attachments : [])
      .filter((a) => PROVIDER_ID_PATTERN.test(String(a?.id)))
      .map((a) => ({
        id: a.id,
        filename: typeof a.filename === 'string' ? a.filename : '',
        size: Number.isSafeInteger(a.size) ? a.size : null,
      }));
    return storeAttachments({ providerEmailId, inquiryId, messageId, attachments: list });
  }

  return Object.freeze({ processReceivedEmail, storeAttachmentsForDecision });
}
