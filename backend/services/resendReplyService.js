// Staff replies through Resend (EMAIL_PROVIDER=resend). Same contract as the
// Gmail reply service (sendReply → { messageId, replayed }), so the route and
// the page's "Check delivery status" work unchanged:
//
// 1. The reply is reserved with the staff member's OWN token
//    (reserve_email_reply checks inquiry rights, the target and the
//    recipient). The request ID is the send-only-once key.
// 2. Only a fresh reservation ("sending", is_new) is sent, with
//    Idempotency-Key reply/<request ID> and a payload built only from the
//    reserved values. A repeat of an unsure or refused attempt with the same
//    request ID is turned back into a fresh reservation by the database and
//    sent with the same key, so Resend returns the first result instead of
//    sending again. After 23 hours the database ends it as "unconfirmed".
// 3. A confirmed send is recorded with the server key (complete_email_reply,
//    actor = the verified session's user ID, never the request body).
import { createHash } from 'node:crypto';
import { classifyResendFailure } from './resendClient.js';
import {
  buildReferences,
  buildReplyEmail,
  idempotencyKeys,
  replySubject,
} from './resendMessages.js';
import { replyCodeFor, replyCodeHash } from './replyCodes.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN =
  /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;

// Columns the route reads for the message being answered (Migration 2).
export const RESEND_REPLY_TARGET_FIELDS =
  'id, inquiry_id, sender_id, message_type, sender_email, subject, rfc_message_id, references_header';

const UNKNOWN_MESSAGE =
  'The reply delivery status could not be confirmed. Use Check delivery status before starting another reply.';

export class ResendReplyServiceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ResendReplyServiceError';
    this.code = code;
  }
}

function replyError(code, message) {
  return new ResendReplyServiceError(code, message);
}

export function createResendReplyService({
  settings,
  store,
  resend,
  logger = console,
  now = () => new Date(),
} = {}) {
  if (
    settings?.provider !== 'resend' ||
    settings.ready !== true ||
    !store ||
    typeof store.completeReply !== 'function' ||
    typeof store.setReplyOutcome !== 'function' ||
    typeof store.registerReplyCode !== 'function' ||
    !resend ||
    typeof resend.sendEmail !== 'function'
  ) {
    throw new TypeError('Resend reply service dependencies are required.');
  }

  async function setOutcome(actorId, requestId, outcome) {
    try {
      await store.setReplyOutcome({ actorId, requestId, outcome });
      return true;
    } catch {
      logger.error('Email reply outcome could not be recorded.');
      return false;
    }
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

    let recipientEmail = inquiry.email;
    let subject = replySubject(inquiry.subject);
    let inReplyTo = null;
    let referencesHeader = null;
    if (replyToMessage) {
      if (
        replyToMessage.message_type !== 'inbound' ||
        replyToMessage.sender_id !== null ||
        typeof replyToMessage.sender_email !== 'string'
      ) {
        throw replyError('INVALID_REPLY_TARGET', 'Select a customer email to reply to.');
      }
      recipientEmail = replyToMessage.sender_email;
      subject = replySubject(replyToMessage.subject || inquiry.subject);
      // The database insists that In-Reply-To equals the stored Message-ID of
      // the message answered (an older Gmail-imported message has none, so
      // that reply starts a new conversation in the customer's mailbox).
      inReplyTo = typeof replyToMessage.rfc_message_id === 'string'
        ? replyToMessage.rfc_message_id
        : null;
      referencesHeader = buildReferences(replyToMessage.references_header, inReplyTo);
    }
    if (typeof recipientEmail !== 'string' || !EMAIL_PATTERN.test(recipientEmail)) {
      throw replyError('INVALID_REPLY_TARGET', 'The reply recipient is invalid.');
    }
    recipientEmail = recipientEmail.toLowerCase();
    const senderEmail = settings.fromAddress;
    const trimmedBody = body.trim();
    const payloadHash = createHash('sha256')
      .update(JSON.stringify({
        provider: 'resend',
        inquiryId: inquiry.id,
        userId,
        replyToMessageId: replyToMessage?.id ?? null,
        senderEmail,
        recipientEmail,
        subject,
        body: trimmedBody,
        inReplyTo,
        referencesHeader,
      }))
      .digest('hex');

    let reservation;
    try {
      reservation = await authenticatedSupabase.rpc('reserve_email_reply', {
        p_request_id: requestId,
        p_inquiry_id: inquiry.id,
        p_reply_to_message_id: replyToMessage?.id ?? null,
        p_payload_hash: payloadHash,
        p_sender_email: senderEmail,
        p_recipient_email: recipientEmail,
        p_subject: subject,
        p_body: trimmedBody,
        p_in_reply_to: inReplyTo,
        p_references_header: referencesHeader,
      });
    } catch {
      reservation = null;
    }
    if (!reservation || reservation.error) {
      const code = typeof reservation?.error?.code === 'string' ? reservation.error.code : '';
      if (code === '42501') {
        throw replyError('FORBIDDEN', 'You do not have permission to send inquiry replies.');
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
          'Another reply to this inquiry is still being sent, or this request conflicts with an earlier one.',
        );
      }
      logger.error('Email reply could not be reserved.');
      throw replyError('DATABASE_UNAVAILABLE', 'The reply could not be prepared right now.');
    }

    const attempt = Array.isArray(reservation.data) ? reservation.data[0] : reservation.data;
    if (!attempt || typeof attempt.request_status !== 'string' || typeof attempt.is_new !== 'boolean') {
      logger.error('Email reply reservation response was invalid.');
      throw replyError('DATABASE_UNAVAILABLE', 'The reply could not be prepared right now.');
    }
    if (attempt.request_status === 'sent') {
      if (typeof attempt.sent_outbound_message_id !== 'string') {
        throw replyError('SEND_OUTCOME_UNKNOWN', UNKNOWN_MESSAGE);
      }
      return { messageId: attempt.sent_outbound_message_id, replayed: true };
    }
    if (attempt.request_status === 'unconfirmed') {
      throw replyError(
        'SEND_OUTCOME_UNKNOWN',
        'This reply could not be confirmed within 23 hours and will not be sent again. Ask the customer whether it arrived before writing a new reply.',
      );
    }
    if (attempt.request_status !== 'sending' || attempt.is_new !== true) {
      // Another request with this ID is sending right now.
      throw replyError(
        'SEND_OUTCOME_UNKNOWN',
        'This reply is still being sent. Use Check delivery status again in a few minutes.',
      );
    }

    let payload;
    try {
      const code = replyCodeFor(settings.replyCodeSecret, inquiry.id);
      await store.registerReplyCode(inquiry.id, replyCodeHash(code));
      payload = buildReplyEmail({
        settings,
        recipientEmail,
        subject,
        body: trimmedBody,
        inReplyTo,
        referencesHeader,
        replyCode: code,
      });
    } catch {
      // Nothing was sent.
      if (!(await setOutcome(userId, requestId, 'failed'))) {
        throw replyError('SEND_OUTCOME_UNKNOWN', UNKNOWN_MESSAGE);
      }
      throw replyError('EMAIL_UNAVAILABLE', 'The reply could not be prepared right now. Nothing was sent.');
    }

    let providerMessageId;
    try {
      providerMessageId = await resend.sendEmail(payload, {
        idempotencyKey: idempotencyKeys.reply(requestId),
      });
    } catch (error) {
      const { outcome, errorCode } = classifyResendFailure(error);
      if (outcome === 'uncertain') {
        await setOutcome(userId, requestId, 'uncertain');
        logger.error('Email reply delivery could not be confirmed.', { code: errorCode });
        throw replyError('SEND_OUTCOME_UNKNOWN', UNKNOWN_MESSAGE);
      }
      // retry_later and failed: Resend proved nothing was sent.
      logger.error('Email reply send was refused.', { code: errorCode });
      if (!(await setOutcome(userId, requestId, 'failed'))) {
        throw replyError('SEND_OUTCOME_UNKNOWN', UNKNOWN_MESSAGE);
      }
      throw replyError(
        'EMAIL_SEND_FAILED',
        'The email service could not send the reply. Nothing was sent; you can try again.',
      );
    }

    let messageId;
    try {
      messageId = await store.completeReply({
        actorId: userId,
        requestId,
        providerMessageId,
        sentAt: now().toISOString(),
      });
    } catch {
      await setOutcome(userId, requestId, 'uncertain');
      logger.error('Sent email reply could not be recorded.');
      throw replyError(
        'SEND_OUTCOME_UNKNOWN',
        'The email service accepted the reply, but its saved status could not be confirmed. Use Check delivery status before starting another reply.',
      );
    }
    return { messageId, replayed: false };
  }

  return Object.freeze({
    sendReply,
    provider: 'resend',
    replyTargetFields: RESEND_REPLY_TARGET_FIELDS,
  });
}
