// Backend access to the Migration 2 functions that run with the server key
// (service role). The functions decide everything themselves; this module
// only checks the shapes going in and coming out. Rows hold customer data
// (names, addresses, email text): never log them; errors carry codes only.
//
// The two functions for signed-in staff (reserve_email_reply and
// decide_held_inbound_email) are NOT here: they are called with the staff
// member's own token by the reply service and the held-email route.

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROVIDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;
const ERROR_CODE_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
const HASH_PATTERN = /^[0-9a-f]{64}$/;
const QUEUE_OUTCOMES = new Set(['sent', 'failed', 'uncertain', 'retry_later']);

export class ResendEmailStoreError extends Error {
  constructor(code) {
    super('The email records are unavailable.');
    this.name = 'ResendEmailStoreError';
    this.code = code;
  }
}

function storeError(error, fallback) {
  const code = typeof error?.code === 'string' && ERROR_CODE_PATTERN.test(error.code)
    ? error.code
    : fallback;
  return new ResendEmailStoreError(code);
}

function rows(data) {
  if (data === null || data === undefined) {
    return [];
  }
  return Array.isArray(data) ? data : [data];
}

function isUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function checkOutcome({ outcome, providerMessageId = null, errorCode = null }) {
  if (
    !QUEUE_OUTCOMES.has(outcome) ||
    (outcome === 'sent' && !PROVIDER_ID_PATTERN.test(String(providerMessageId))) ||
    (outcome !== 'sent' && providerMessageId !== null) ||
    (errorCode !== null && !ERROR_CODE_PATTERN.test(errorCode))
  ) {
    throw new ResendEmailStoreError('INVALID_OUTCOME');
  }
}

export function createResendEmailStore(supabaseAdmin) {
  if (!supabaseAdmin || typeof supabaseAdmin.rpc !== 'function') {
    throw new TypeError('A backend Supabase client is required.');
  }

  async function rpc(name, params, fallback) {
    let result;
    try {
      result = await supabaseAdmin.rpc(name, params);
    } catch (error) {
      throw storeError(error, fallback);
    }
    if (result?.error) {
      throw storeError(result.error, fallback);
    }
    return result?.data;
  }

  async function registerReplyCode(inquiryId, codeHash) {
    if (!isUuid(inquiryId) || !HASH_PATTERN.test(String(codeHash))) {
      throw new ResendEmailStoreError('INVALID_REPLY_CODE');
    }
    await rpc('register_inquiry_reply_code', {
      p_inquiry_id: inquiryId,
      p_code_hash: codeHash,
    }, 'REPLY_CODE_FAILED');
  }

  // --- confirmation emails (Migration A queue, Resend path) ---------------
  async function claimConfirmations({ limit, leaseSeconds, messageIdDomain }) {
    const data = await rpc('claim_inquiry_confirmations_resend', {
      p_limit: limit,
      p_lease_seconds: leaseSeconds,
      p_message_id_domain: messageIdDomain,
    }, 'CLAIM_FAILED');
    return rows(data).map((row) => ({
      submissionId: row?.job_submission_id,
      leaseToken: row?.job_lease_token,
      action: row?.job_action,
      recipientName: row?.job_recipient_name,
      recipientEmail: row?.job_recipient_email,
      inquiryId: row?.job_inquiry_id,
    }));
  }

  async function completeConfirmation({
    submissionId, leaseToken, outcome, providerMessageId = null, errorCode = null,
  }) {
    if (!isUuid(submissionId) || !isUuid(leaseToken)) {
      throw new ResendEmailStoreError('INVALID_OUTCOME');
    }
    checkOutcome({ outcome, providerMessageId, errorCode });
    const data = await rpc('complete_inquiry_confirmation_resend', {
      p_submission_id: submissionId,
      p_lease_token: leaseToken,
      p_outcome: outcome,
      p_provider_message_id: providerMessageId,
      p_error_code: errorCode,
    }, 'COMPLETE_FAILED');
    if (typeof data !== 'boolean') {
      throw new ResendEmailStoreError('INVALID_COMPLETE_RESULT');
    }
    return data;
  }

  // --- new-inquiry notices ---------------------------------------------------
  async function claimNotices({ limit, leaseSeconds }) {
    const data = await rpc('claim_inquiry_notices', {
      p_limit: limit,
      p_lease_seconds: leaseSeconds,
    }, 'CLAIM_FAILED');
    return rows(data).map((row) => ({
      inquiryId: row?.notice_inquiry_id,
      leaseToken: row?.notice_lease_token,
      action: row?.notice_action,
      name: row?.inquiry_name,
      category: row?.inquiry_category,
      subject: row?.inquiry_subject,
      createdAt: row?.inquiry_created_at,
    }));
  }

  async function completeNotice({
    inquiryId, leaseToken, outcome, providerMessageId = null, errorCode = null,
  }) {
    if (!isUuid(inquiryId) || !isUuid(leaseToken)) {
      throw new ResendEmailStoreError('INVALID_OUTCOME');
    }
    checkOutcome({ outcome, providerMessageId, errorCode });
    const data = await rpc('complete_inquiry_notice', {
      p_inquiry_id: inquiryId,
      p_lease_token: leaseToken,
      p_outcome: outcome,
      p_provider_message_id: providerMessageId,
      p_error_code: errorCode,
    }, 'COMPLETE_FAILED');
    if (typeof data !== 'boolean') {
      throw new ResendEmailStoreError('INVALID_COMPLETE_RESULT');
    }
    return data;
  }

  // --- staff replies (after the staff member's own reservation) ------------
  async function completeReply({ actorId, requestId, providerMessageId, sentAt }) {
    if (!isUuid(actorId) || !isUuid(requestId) || !PROVIDER_ID_PATTERN.test(String(providerMessageId))) {
      throw new ResendEmailStoreError('INVALID_COMPLETION');
    }
    const data = await rpc('complete_email_reply', {
      p_actor_id: actorId,
      p_request_id: requestId,
      p_provider_message_id: providerMessageId,
      p_sent_at: sentAt,
    }, 'COMPLETE_FAILED');
    if (!isUuid(data)) {
      throw new ResendEmailStoreError('INVALID_COMPLETE_RESULT');
    }
    return data;
  }

  async function setReplyOutcome({ actorId, requestId, outcome }) {
    if (!isUuid(actorId) || !isUuid(requestId) || (outcome !== 'failed' && outcome !== 'uncertain')) {
      throw new ResendEmailStoreError('INVALID_OUTCOME');
    }
    const data = await rpc('set_email_reply_outcome', {
      p_actor_id: actorId,
      p_request_id: requestId,
      p_outcome: outcome,
    }, 'OUTCOME_FAILED');
    return typeof data === 'string' ? data : null;
  }

  // --- received email ----------------------------------------------------------
  async function recordInboundEmail(email) {
    const data = await rpc('record_inbound_email', {
      p_provider_email_id: email.providerEmailId,
      p_received_at: email.receivedAt,
      p_sender_email: email.senderEmail,
      p_code_hash: email.codeHash,
      p_subject: email.subject,
      p_text_body: email.textBody,
      p_html_body: email.htmlBody,
      p_rfc_message_id: email.rfcMessageId,
      p_references_header: email.referencesHeader,
      p_spf: email.spf,
      p_dkim: email.dkim,
      p_dmarc: email.dmarc,
      p_attachments: email.attachments,
    }, 'RECORD_FAILED');
    const row = rows(data)[0];
    if (
      !row ||
      !isUuid(row.inbound_id) ||
      !['attached', 'held', 'rejected'].includes(row.inbound_status) ||
      typeof row.is_new !== 'boolean'
    ) {
      throw new ResendEmailStoreError('INVALID_RECORD_RESULT');
    }
    return {
      inboundId: row.inbound_id,
      status: row.inbound_status,
      inquiryId: isUuid(row.inbound_inquiry_id) ? row.inbound_inquiry_id : null,
      messageId: isUuid(row.inbound_message_id) ? row.inbound_message_id : null,
      isNew: row.is_new,
    };
  }

  async function addInboundAttachment({
    messageId, providerAttachmentId, fileName, mimeType, sizeBytes, storageKey,
  }) {
    const data = await rpc('add_inbound_attachment', {
      p_message_id: messageId,
      p_provider_attachment_id: providerAttachmentId,
      p_file_name: fileName,
      p_mime_type: mimeType,
      p_size_bytes: sizeBytes,
      p_storage_key: storageKey,
    }, 'ATTACHMENT_FAILED');
    if (!isUuid(data)) {
      throw new ResendEmailStoreError('INVALID_ATTACHMENT_RESULT');
    }
    return data;
  }

  async function purgeRejectedInbound(retentionDays) {
    const data = await rpc('purge_rejected_inbound_emails', {
      p_retention_days: retentionDays,
    }, 'PURGE_FAILED');
    return Number.isSafeInteger(data) ? data : 0;
  }

  async function recordDeliveryEvent({ eventId, providerMessageId, eventType, occurredAt }) {
    const data = await rpc('record_email_delivery_event', {
      p_event_id: eventId,
      p_provider_message_id: providerMessageId,
      p_event_type: eventType,
      p_occurred_at: occurredAt,
    }, 'EVENT_FAILED');
    return data === true;
  }

  return Object.freeze({
    registerReplyCode,
    claimConfirmations,
    completeConfirmation,
    claimNotices,
    completeNotice,
    completeReply,
    setReplyOutcome,
    recordInboundEmail,
    addInboundAttachment,
    purgeRejectedInbound,
    recordDeliveryEvent,
  });
}
