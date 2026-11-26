import { createHash } from 'node:crypto';
import {
  REPLY_REFERENCE_PREFIX,
  deliveryReference,
  selectSentMatch,
  withReferenceFooter,
} from './gmailDeliveryReference.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN =
  /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;
const RFC_MESSAGE_ID_PATTERN = /^<[^<>\s@]+@[^<>\s@]+>$/;

export class GmailReplyServiceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GmailReplyServiceError';
    this.code = code;
  }
}

function replyError(code, message) {
  return new GmailReplyServiceError(code, message);
}

function normalizeRpcRow(data) {
  return Array.isArray(data) ? data[0] : data;
}

function encodeSubject(value) {
  const subject = value.replace(/[\r\n]/g, ' ').trim().slice(0, 900) ||
    'Your inquiry';
  if (/^[\x20-\x7e]*$/.test(subject)) {
    return subject;
  }

  const chunks = [];
  let chunk = '';
  for (const character of subject) {
    if (
      chunk &&
      Buffer.byteLength(`${chunk}${character}`, 'utf8') > 42
    ) {
      chunks.push(chunk);
      chunk = '';
    }
    chunk += character;
  }
  if (chunk) {
    chunks.push(chunk);
  }
  return chunks.map((value_) =>
    `=?UTF-8?B?${Buffer.from(value_, 'utf8').toString('base64')}?=`
  ).join(' ');
}

function foldHeader(name, value) {
  const words = value.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = `${name}:`;
  for (const word of words) {
    if (line.length + word.length + 1 > 78) {
      lines.push(line);
      line = ` ${word}`;
    } else {
      line += ` ${word}`;
    }
  }
  lines.push(line);
  return lines.join('\r\n');
}

function wrapBase64(value) {
  return value.match(/.{1,76}/g)?.join('\r\n') ?? '';
}

function normalizeRfcMessageIds(value) {
  if (typeof value !== 'string' || value.length > 4096) {
    return [];
  }
  const ids = value.match(/<[^<>\s@]+@[^<>\s@]+>/g) ?? [];
  const normalized = ids
    .filter((id) => id.length <= 255 && RFC_MESSAGE_ID_PATTERN.test(id))
    .slice(-50);
  while (normalized.join(' ').length > 4096) {
    normalized.shift();
  }
  return normalized;
}

function buildRawMessage({
  senderEmail,
  recipientEmail,
  subject,
  body,
  rfcMessageId,
  inReplyTo,
  references,
}) {
  if (
    !EMAIL_PATTERN.test(senderEmail) ||
    !EMAIL_PATTERN.test(recipientEmail) ||
    !RFC_MESSAGE_ID_PATTERN.test(rfcMessageId)
  ) {
    throw replyError('INVALID_REPLY', 'The reply message is invalid.');
  }

  const safeInReplyTo = inReplyTo &&
      RFC_MESSAGE_ID_PATTERN.test(inReplyTo)
    ? inReplyTo
    : null;
  const safeReferences = normalizeRfcMessageIds(references);
  const normalizedBody = body.replace(/\r\n?|\n/g, '\r\n');
  const headers = [
    `From: ${senderEmail}`,
    `To: ${recipientEmail}`,
    foldHeader('Subject', encodeSubject(subject)),
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${rfcMessageId}`,
    ...(safeInReplyTo ? [`In-Reply-To: ${safeInReplyTo}`] : []),
    ...(safeReferences.length > 0
      ? [foldHeader('References', safeReferences.join(' '))]
      : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ];
  const mimeMessage = [
    headers.join('\r\n'),
    '',
    wrapBase64(Buffer.from(normalizedBody, 'utf8').toString('base64')),
  ].join('\r\n');
  return Buffer.from(mimeMessage, 'utf8').toString('base64url');
}

function getReplySubject(value) {
  const subject = typeof value === 'string'
    ? [...value].map((character) => {
      const code = character.codePointAt(0)
      return code <= 0x1f || (code >= 0x7f && code <= 0x9f)
        ? ' '
        : character
    }).join('').trim().slice(0, 900)
    : '';
  if (!subject) {
    return 'Re: Your inquiry';
  }
  return /^re\s*:/i.test(subject) ? subject : `Re: ${subject}`;
}

function isDefiniteSendFailure(error) {
  const status = Number(error?.status);
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

function safeHttpStatus(error) {
  const status = Number(error?.status);
  return Number.isInteger(status) && status >= 400 && status <= 599
    ? status
    : null;
}

function databaseErrorCode(error) {
  return typeof error?.code === 'string' ? error.code : '';
}

export function createGmailReplyService({
  messageImporter,
  outcomeSupabase,
  messageIdDomain = 'braunwork.invalid',
  logger = console,
} = {}) {
  if (
    !outcomeSupabase ||
    typeof outcomeSupabase.rpc !== 'function' ||
    !messageImporter ||
    typeof messageImporter.getConnectedMailbox !== 'function' ||
    typeof messageImporter.getReplyContext !== 'function' ||
    typeof messageImporter.sendMessage !== 'function' ||
    typeof messageImporter.findSentMessagesByReference !== 'function'
  ) {
    throw new TypeError('A Gmail message importer with send support is required.');
  }
  if (
    typeof messageIdDomain !== 'string' ||
    !/^[A-Za-z0-9.-]{1,253}$/.test(messageIdDomain)
  ) {
    throw new TypeError('A valid reply Message-ID domain is required.');
  }

  async function setOutcome(requestId, actorId, outcome) {
    try {
      const { error } = await outcomeSupabase.rpc(
        'set_gmail_reply_outcome',
        {
          p_actor_id: actorId,
          p_request_id: requestId,
          p_outcome: outcome,
        },
      );
      if (error) {
        logger.error('Gmail reply outcome could not be recorded.');
        return false;
      }
      return true;
    } catch {
      logger.error('Gmail reply outcome could not be recorded.');
      return false;
    }
  }

  function throwUnknownOutcome(message) {
    logger.error('Gmail reply delivery could not be confirmed.');
    throw replyError('SEND_OUTCOME_UNKNOWN', message);
  }

  async function completeReply(
    requestId,
    actorId,
    sentMessage,
  ) {
    let result;
    try {
      result = await outcomeSupabase.rpc(
        'complete_gmail_reply',
        {
          p_actor_id: actorId,
          p_request_id: requestId,
          p_gmail_message_id: sentMessage.gmailMessageId,
          p_gmail_thread_id: sentMessage.gmailThreadId,
          p_sent_at: new Date().toISOString(),
        },
      );
    } catch {
      result = null;
    }
    if (result?.error || typeof result?.data !== 'string') {
      await setOutcome(requestId, actorId, 'uncertain');
      logger.error('Sent Gmail reply could not be recorded.');
      throw replyError(
        'SEND_OUTCOME_UNKNOWN',
        'Gmail accepted the reply, but its saved status could not be confirmed. Use Check delivery status before starting another reply.',
      );
    }
    return result.data;
  }

  async function sendReply({
    authenticatedSupabase,
    inquiry,
    userId,
    requestId,
    replyToMessage = null,
    body,
  } = {}) {
    if (
      !authenticatedSupabase ||
      typeof authenticatedSupabase.rpc !== 'function' ||
      !inquiry ||
      typeof inquiry.id !== 'string' ||
      !UUID_PATTERN.test(inquiry.id) ||
      typeof userId !== 'string' ||
      !UUID_PATTERN.test(userId) ||
      typeof requestId !== 'string' ||
      !UUID_PATTERN.test(requestId) ||
      typeof body !== 'string' ||
      body.trim().length === 0 ||
      body.trim().length > 10000
    ) {
      throw replyError('INVALID_REPLY', 'The reply request is invalid.');
    }

    let senderEmail;
    try {
      senderEmail = await messageImporter.getConnectedMailbox();
    } catch {
      throw replyError(
        'GMAIL_UNAVAILABLE',
        'The connected Gmail account is unavailable.',
      );
    }
    if (typeof senderEmail !== 'string' || !EMAIL_PATTERN.test(senderEmail)) {
      throw replyError(
        'GMAIL_UNAVAILABLE',
        'The connected Gmail account is unavailable.',
      );
    }

    let recipientEmail = inquiry.email;
    let threadId = null;
    let inReplyTo = null;
    let references = null;
    let subject = getReplySubject(inquiry.subject);

    if (replyToMessage) {
      if (
        replyToMessage.message_type !== 'inbound' ||
        replyToMessage.sender_id !== null ||
        typeof replyToMessage.gmail_message_id !== 'string' ||
        typeof replyToMessage.gmail_thread_id !== 'string' ||
        typeof replyToMessage.sender_email !== 'string'
      ) {
        throw replyError('INVALID_REPLY_TARGET', 'Select an imported customer email to reply to.');
      }
      let context;
      try {
        context = await messageImporter.getReplyContext(
          replyToMessage.gmail_message_id,
        );
      } catch {
        throw replyError(
          'GMAIL_UNAVAILABLE',
          'The original Gmail message could not be verified.',
        );
      }
      if (
        context.gmailThreadId !== replyToMessage.gmail_thread_id ||
        context.senderEmail.toLowerCase() !==
          replyToMessage.sender_email.toLowerCase()
      ) {
        throw replyError(
          'INVALID_REPLY_TARGET',
          'The original Gmail message no longer matches this inquiry.',
        );
      }
      recipientEmail = context.senderEmail;
      threadId = context.gmailThreadId;
      inReplyTo = context.inReplyTo;
      references = context.references || null;
      subject = getReplySubject(context.subject || replyToMessage.subject);
    }

    if (
      typeof recipientEmail !== 'string' ||
      !EMAIL_PATTERN.test(recipientEmail)
    ) {
      throw replyError('INVALID_REPLY_TARGET', 'The reply recipient is invalid.');
    }

    const rfcMessageId = `<${requestId.toLowerCase()}@${messageIdDomain}>`;
    const trimmedBody = body.trim();
    const payloadHash = createHash('sha256')
      .update(JSON.stringify({
        inquiryId: inquiry.id,
        userId,
        replyToMessageId: replyToMessage?.id ?? null,
        senderEmail: senderEmail.toLowerCase(),
        recipientEmail: recipientEmail.toLowerCase(),
        subject,
        body: trimmedBody,
        threadId,
        inReplyTo,
        references,
      }))
      .digest('hex');
    let reservation;
    try {
      reservation = await authenticatedSupabase.rpc(
        'reserve_gmail_reply',
        {
          p_request_id: requestId,
          p_inquiry_id: inquiry.id,
          p_reply_to_message_id: replyToMessage?.id ?? null,
          p_payload_hash: payloadHash,
          p_rfc_message_id: rfcMessageId,
          p_sender_email: senderEmail.toLowerCase(),
          p_recipient_email: recipientEmail.toLowerCase(),
          p_subject: subject,
          p_body: trimmedBody,
          p_requested_thread_id: threadId,
          p_in_reply_to: inReplyTo,
          p_references_header: references,
        },
      );
    } catch {
      reservation = null;
    }

    if (reservation?.error || !reservation) {
      const code = databaseErrorCode(reservation?.error);
      if (code === '42501') {
        throw replyError(
          'FORBIDDEN',
          'You do not have permission to send inquiry replies.',
        );
      }
      if (code === 'P0002') {
        throw replyError('NOT_FOUND', 'The inquiry or reply target was not found.');
      }
      if (code === '22023') {
        throw replyError('INVALID_REPLY', 'The reply request is invalid.');
      }
      if (code === '23505') {
        throw replyError(
          'REQUEST_CONFLICT',
          'This reply request conflicts with an earlier attempt.',
        );
      }
      logger.error('Gmail reply could not be reserved.');
      throw replyError(
        'DATABASE_UNAVAILABLE',
        'The reply could not be prepared right now.',
      );
    }

    const attempt = normalizeRpcRow(reservation.data);
    if (
      !attempt ||
      typeof attempt.request_status !== 'string' ||
      typeof attempt.rfc_message_id !== 'string'
    ) {
      logger.error('Gmail reply reservation response was invalid.');
      throw replyError(
        'DATABASE_UNAVAILABLE',
        'The reply could not be prepared right now.',
      );
    }

    if (attempt.request_status === 'sent') {
      if (typeof attempt.outbound_message_id !== 'string') {
        throw replyError(
          'SEND_OUTCOME_UNKNOWN',
          'The reply status could not be confirmed. Use Check delivery status before starting another reply.',
        );
      }
      return { messageId: attempt.outbound_message_id, replayed: true };
    }

    const reference = deliveryReference(REPLY_REFERENCE_PREFIX, requestId);

    // An earlier attempt may have been sent: only check the Sent folder, never
    // send again. Gmail may replace our Message-ID, so search for the reference
    // line and accept only a copy with the same recipient, subject and thread.
    if (
      attempt.request_status === 'uncertain' ||
      (attempt.request_status === 'sending' && attempt.is_new !== true)
    ) {
      let candidates;
      try {
        candidates = await messageImporter.findSentMessagesByReference(reference);
        if (!Array.isArray(candidates)) {
          throw new Error('Invalid search result.');
        }
      } catch {
        await setOutcome(requestId, userId, 'uncertain');
        throw replyError(
          'SEND_OUTCOME_UNKNOWN',
          'Gmail could not be checked right now. Use Check delivery status again before starting another reply.',
        );
      }
      const { result, match } = selectSentMatch(candidates, {
        recipientEmail: recipientEmail.toLowerCase(),
        subject,
        threadId,
      });
      if (result === 'not_found') {
        await setOutcome(requestId, userId, 'uncertain');
        throwUnknownOutcome(
          `Gmail has no verified sent copy of this reply yet (reference ${reference}). Check the Gmail Sent folder before sending another reply.`,
        );
      }
      if (result === 'duplicate') {
        logger.error('Gmail reply was found more than once in Sent.', { code: 'DUPLICATE_SENT' });
      }
      const messageId = await completeReply(
        requestId,
        userId,
        match,
      );
      return { messageId, replayed: true };
    }

    if (attempt.request_status !== 'sending' || attempt.is_new !== true) {
      throw replyError(
        'SEND_OUTCOME_UNKNOWN',
        'The reply delivery status could not be confirmed. Use Check delivery status before starting another reply.',
      );
    }

    let raw;
    try {
      raw = buildRawMessage({
        senderEmail: senderEmail.toLowerCase(),
        recipientEmail: recipientEmail.toLowerCase(),
        subject,
        // The stored body and payload hash stay without the reference line.
        body: withReferenceFooter(trimmedBody, reference),
        rfcMessageId: attempt.rfc_message_id,
        inReplyTo,
        references,
      });
    } catch {
      await setOutcome(requestId, userId, 'failed');
      throw replyError('INVALID_REPLY', 'The reply message is invalid.');
    }

    let sentMessage;
    try {
      sentMessage = await messageImporter.sendMessage({ raw, threadId });
    } catch (error) {
      const outcome = isDefiniteSendFailure(error) ? 'failed' : 'uncertain';
      if (outcome === 'failed') {
        logger.error('Gmail reply send was rejected.', {
          status: safeHttpStatus(error),
        });
        const recorded = await setOutcome(
          requestId,
          userId,
          outcome,
        );
        if (!recorded) {
          throwUnknownOutcome(
            'The reply delivery status could not be confirmed. Use Check delivery status before starting another reply.',
          );
        }
        throw replyError(
          'GMAIL_SEND_FAILED',
          'Gmail could not send the reply. No outbound message was recorded.',
        );
      }
      await setOutcome(requestId, userId, outcome);
      logger.error('Gmail reply delivery could not be confirmed.', {
        status: safeHttpStatus(error),
      });
      throw replyError(
        'SEND_OUTCOME_UNKNOWN',
        'The reply delivery status could not be confirmed. Use Check delivery status before starting another reply.',
      );
    }

    if (
      !sentMessage ||
      typeof sentMessage.gmailMessageId !== 'string' ||
      typeof sentMessage.gmailThreadId !== 'string'
    ) {
      await setOutcome(requestId, userId, 'uncertain');
      throw replyError(
        'SEND_OUTCOME_UNKNOWN',
        'The reply delivery status could not be confirmed. Use Check delivery status before starting another reply.',
      );
    }

    if (threadId && sentMessage.gmailThreadId !== threadId) {
      await setOutcome(requestId, userId, 'uncertain');
      throwUnknownOutcome(
        'Gmail accepted a reply, but its conversation could not be confirmed. Use Check delivery status before starting another reply.',
      );
    }

    const messageId = await completeReply(
      requestId,
      userId,
      sentMessage,
    );
    return { messageId, replayed: false };
  }

  return Object.freeze({ sendReply });
}

export {
  buildRawMessage,
  isDefiniteSendFailure,
  normalizeRfcMessageIds,
};
