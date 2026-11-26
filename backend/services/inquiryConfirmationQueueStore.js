// Backend access to the durable confirmation-email queue (Migration A).
// All access goes through the approved SECURITY DEFINER functions, called with
// the service-role client; the queue tables themselves are not exposed.
//
// Claimed jobs contain customer contact data (recipient name and email).
// Never log them.

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OUTCOMES = new Set(['sent', 'failed', 'uncertain', 'retry_later', 'not_found']);
const ERROR_CODE_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

export class InquiryConfirmationQueueError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'InquiryConfirmationQueueError';
    this.code = code;
  }
}

function queueError(error, fallbackCode) {
  const code = typeof error?.code === 'string' && ERROR_CODE_PATTERN.test(error.code)
    ? error.code
    : fallbackCode;
  return new InquiryConfirmationQueueError(code, 'The confirmation queue is unavailable.');
}

export function createInquiryConfirmationQueueStore(supabaseAdmin) {
  if (!supabaseAdmin || typeof supabaseAdmin.rpc !== 'function') {
    throw new TypeError('A backend Supabase client is required.');
  }

  async function claim({ limit, leaseSeconds, messageIdDomain }) {
    const { data, error } = await supabaseAdmin.rpc('claim_inquiry_confirmations', {
      p_limit: limit,
      p_lease_seconds: leaseSeconds,
      p_message_id_domain: messageIdDomain,
    });
    if (error) {
      throw queueError(error, 'CLAIM_FAILED');
    }
    if (data === null || data === undefined) {
      return [];
    }
    if (!Array.isArray(data)) {
      throw new InquiryConfirmationQueueError('INVALID_CLAIM_RESULT', 'The confirmation queue is unavailable.');
    }
    return data.map((row) => ({
      submissionId: row?.job_submission_id,
      leaseToken: row?.job_lease_token,
      action: row?.job_action,
      rfcMessageId: row?.job_rfc_message_id,
      recipientName: row?.job_recipient_name,
      recipientEmail: row?.job_recipient_email,
    }));
  }

  // Returns true when the outcome was recorded, false when the lease was lost
  // or the job was already completed (nothing changed in the database).
  async function complete({
    submissionId,
    leaseToken,
    outcome,
    gmailMessageId = null,
    gmailThreadId = null,
    errorCode = null,
  }) {
    if (
      !UUID_PATTERN.test(String(submissionId)) ||
      !UUID_PATTERN.test(String(leaseToken)) ||
      !OUTCOMES.has(outcome) ||
      (errorCode !== null && !ERROR_CODE_PATTERN.test(errorCode))
    ) {
      throw new InquiryConfirmationQueueError('INVALID_COMPLETION', 'The confirmation outcome is invalid.');
    }
    const { data, error } = await supabaseAdmin.rpc('complete_inquiry_confirmation', {
      p_submission_id: submissionId,
      p_lease_token: leaseToken,
      p_outcome: outcome,
      p_gmail_message_id: gmailMessageId,
      p_gmail_thread_id: gmailThreadId,
      p_error_code: errorCode,
    });
    if (error) {
      throw queueError(error, 'COMPLETE_FAILED');
    }
    if (typeof data !== 'boolean') {
      throw new InquiryConfirmationQueueError('INVALID_COMPLETE_RESULT', 'The confirmation queue is unavailable.');
    }
    return data;
  }

  async function purge(retentionDays) {
    const { data, error } = await supabaseAdmin.rpc('purge_public_inquiry_submissions', {
      p_retention_days: retentionDays,
    });
    if (error) {
      throw queueError(error, 'PURGE_FAILED');
    }
    return Number.isSafeInteger(data) ? data : 0;
  }

  // Staff-review status for one inquiry (no recipient data). Returns null when
  // the inquiry has no confirmation job (for example, it was not submitted
  // through the public form).
  async function getStatus(inquiryId) {
    if (!UUID_PATTERN.test(String(inquiryId))) {
      throw new InquiryConfirmationQueueError('INVALID_INQUIRY_ID', 'The inquiry ID is invalid.');
    }
    const { data, error } = await supabaseAdmin.rpc('get_inquiry_confirmation_status', {
      p_inquiry_id: inquiryId,
    });
    if (error) {
      throw queueError(error, 'STATUS_FAILED');
    }
    const rows = Array.isArray(data) ? data : data ? [data] : [];
    if (rows.length > 1) {
      throw new InquiryConfirmationQueueError('INVALID_STATUS_RESULT', 'The confirmation queue is unavailable.');
    }
    const row = rows[0];
    if (!row) {
      return null;
    }
    if (!UUID_PATTERN.test(String(row.confirmation_submission_id)) ||
        typeof row.confirmation_status !== 'string') {
      throw new InquiryConfirmationQueueError('INVALID_STATUS_RESULT', 'The confirmation queue is unavailable.');
    }
    return {
      submissionId: row.confirmation_submission_id,
      status: row.confirmation_status,
      errorCode: row.confirmation_error_code ?? null,
      sendAttempts: row.confirmation_send_attempts ?? 0,
      sentChecks: row.confirmation_sent_checks ?? 0,
      sentAt: row.confirmation_sent_at ?? null,
      updatedAt: row.confirmation_updated_at ?? null,
    };
  }

  return Object.freeze({ claim, complete, purge, getStatus });
}
