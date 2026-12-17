// Held received emails (administrators; EMAIL_PROVIDER=resend only).
// GET  /api/admin/received-emails
// POST /api/admin/received-emails/:id/decision
//
// A held email is one that arrived at a reply address but could not be
// trusted automatically: an unknown reply code, a sender who is not the
// inquiry's email or a contact of its customer, or a sender that could not
// be verified (SPF and DKIM both failed). Its text is shown as plain text.

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const holdReasonText = {
  unknown_code: 'Sent to a reply address that belongs to no inquiry.',
  unknown_sender: "The sender is not the inquiry's email address or a contact of its customer.",
  unverified_sender: 'The sender could not be verified (the email failed SPF and DKIM).',
}

function text(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function normalizeEmail(row) {
  if (!row || typeof row !== 'object' || !uuidPattern.test(String(row.id))) {
    return null
  }
  return {
    id: row.id,
    receivedAt: typeof row.received_at === 'string' ? row.received_at : null,
    senderEmail: text(row.sender_email, 320),
    subject: text(row.subject, 998),
    textBody: text(row.text_body, 200000),
    holdReason: Object.hasOwn(holdReasonText, row.hold_reason) ? row.hold_reason : null,
    inquiryId: uuidPattern.test(String(row.inquiry_id)) ? row.inquiry_id : null,
    auth: {
      spf: text(row.spf, 20) || null,
      dkim: text(row.dkim, 20) || null,
      dmarc: text(row.dmarc, 20) || null,
    },
    attachments: (Array.isArray(row.attachments) ? row.attachments : []).slice(0, 20).map((a) => ({
      filename: text(a?.filename, 255),
      size: Number.isSafeInteger(a?.size) ? a.size : null,
    })),
  }
}

// Returns { enabled: false } when received emails are not handled (Gmail is
// the provider), otherwise { enabled: true, emails }.
export async function loadHeldEmails(request) {
  let response
  try {
    response = await request('/api/admin/received-emails')
  } catch {
    throw new Error('Unable to load received emails right now.')
  }
  if (response.status === 503) {
    let payload
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
    if (payload?.code === 'EMAIL_RESEND_OFF') {
      return { enabled: false, emails: [] }
    }
    throw new Error('Unable to load received emails right now.')
  }
  if (response.status === 401) {
    throw new Error('Your session has expired. Please sign in again.')
  }
  // 403: not an administrator; 404: a backend without this route.
  if (response.status === 403 || response.status === 404) {
    return { enabled: false, emails: [] }
  }
  if (!response.ok) {
    throw new Error('Unable to load received emails right now.')
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The received emails could not be read.')
  }
  if (payload?.success !== true || !Array.isArray(payload.emails)) {
    throw new Error('The received emails could not be read.')
  }
  return { enabled: true, emails: payload.emails.map(normalizeEmail).filter(Boolean) }
}

export async function decideHeldEmail(request, inboundId, { decision, inquiryId = null }) {
  if (
    !uuidPattern.test(String(inboundId)) ||
    (decision !== 'attach' && decision !== 'reject') ||
    (inquiryId !== null && (decision !== 'attach' || !uuidPattern.test(String(inquiryId))))
  ) {
    throw new Error('The decision is invalid.')
  }
  let response
  try {
    response = await request(`/api/admin/received-emails/${encodeURIComponent(inboundId)}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(inquiryId ? { decision, inquiry_id: inquiryId } : { decision }),
    })
  } catch {
    throw new Error('The decision may not have been saved. Reload the list before trying again.')
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok) {
    if (response.status === 401) throw new Error('Your session has expired. Please sign in again.')
    if (response.status === 409) throw new Error('This email was already decided. Reload the list.')
    if (response.status === 404) throw new Error('This received email no longer exists. Reload the list.')
    if (response.status === 400) {
      throw new Error(decision === 'attach' ? 'Choose the inquiry to attach it to.' : 'The decision is invalid.')
    }
    throw new Error('The decision could not be saved right now.')
  }
  if (payload?.success !== true) {
    throw new Error('The decision could not be confirmed. Reload the list.')
  }
  const attachments = payload.attachments && typeof payload.attachments === 'object'
    ? {
        stored: Number.isSafeInteger(payload.attachments.stored) ? payload.attachments.stored : 0,
        skipped: Number.isSafeInteger(payload.attachments.skipped) ? payload.attachments.skipped : 0,
        pending: Number.isSafeInteger(payload.attachments.pending) ? payload.attachments.pending : 0,
      }
    : { stored: 0, skipped: 0, pending: 0 }
  return { decision, attachments }
}
