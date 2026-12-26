const defaultPageSize = 20
export const inquiryStatuses = [
  'new',
  'in_progress',
  'waiting',
  'resolved',
  'archived',
]
export const inquirySummaryFields = [
  'new',
  'in_progress',
  'waiting',
  'resolved',
  'archived',
]
// The page shows three states over the five stored values; nothing stored
// changes. New = new; In progress = in_progress or waiting; Closed =
// resolved or archived. Choosing a state writes new, in_progress or
// resolved. The Open and Closed views of the list ask the backend for the
// status groups open (new, in_progress, waiting) and closed.
export const inquiryStates = [
  { key: 'new', label: 'New', write: 'new', statuses: ['new'] },
  {
    key: 'in_progress',
    label: 'In progress',
    write: 'in_progress',
    statuses: ['in_progress', 'waiting'],
  },
  {
    key: 'closed',
    label: 'Closed',
    write: 'resolved',
    statuses: ['resolved', 'archived'],
  },
]

export const inquiryListViews = [
  { key: 'open', label: 'Open' },
  { key: 'closed', label: 'Closed' },
  { key: '', label: 'All' },
]

export function inquiryStateOf(status) {
  return inquiryStates.find((state) => state.statuses.includes(status)) ?? null
}

export function inquiryStateLabel(status) {
  return inquiryStateOf(status)?.label ?? 'Unknown'
}

// The stored value to write when staff choose a state; null when the
// inquiry is already in that state (nothing to save).
export function inquiryStatusForState(currentStatus, stateKey) {
  const state = inquiryStates.find((item) => item.key === stateKey)
  if (!state) return null
  if (state.statuses.includes(currentStatus)) return null
  return state.write
}

const inquiryIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const gmailMessageIdPattern = /^[A-Za-z0-9_-]{1,255}$/

export class InquiryReplyError extends Error {
  constructor(message, outcomeUnknown = false) {
    super(message)
    this.name = 'InquiryReplyError'
    this.outcomeUnknown = outcomeUnknown
  }
}

function isValidPagination(pagination) {
  return Number.isSafeInteger(pagination?.page) &&
    pagination.page >= 1 &&
    Number.isSafeInteger(pagination.limit) &&
    pagination.limit >= 1 &&
    Number.isSafeInteger(pagination.total) &&
    pagination.total >= 0 &&
    Number.isSafeInteger(pagination.totalPages) &&
    pagination.totalPages >= 0
}

export async function loadInquiryPage(
  request,
  page = 1,
  limit = defaultPageSize,
  filters = {},
) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) })
  for (const field of [
    'search',
    'status',
    'category',
    'assigned_to',
    'sort',
  ]) {
    if (typeof filters[field] === 'string' && filters[field] !== '') {
      query.set(field, filters[field])
    }
  }
  const response = await request(`/api/admin/inquiries?${query}`)

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('You do not have permission to view inquiries.')
    }
    throw new Error('Unable to load inquiries right now. Please try again.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The inquiry response could not be read. Please try again.')
  }

  if (
    payload?.success !== true ||
    !Array.isArray(payload.data) ||
    !isValidPagination(payload.pagination)
  ) {
    throw new Error('The inquiry response could not be read. Please try again.')
  }

  return { inquiries: payload.data, pagination: payload.pagination }
}

export async function loadInquirySummary(request) {
  const response = await request('/api/admin/inquiries/summary')
  if (!response.ok) {
    throw new Error('Unable to load inquiry statistics right now.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The inquiry statistics response could not be read.')
  }
  const summary = payload?.data
  if (
    payload?.success !== true ||
    !summary ||
    !['total', ...inquirySummaryFields].every((field) =>
      Number.isSafeInteger(summary[field]) && summary[field] >= 0
    )
  ) {
    throw new Error('The inquiry statistics response could not be read.')
  }

  return summary
}

export async function loadInquiryAssignees(request) {
  const response = await request('/api/admin/inquiries/assignees')
  if (!response.ok) {
    throw new Error('Unable to load eligible assignees right now.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The assignee response could not be read.')
  }
  if (
    payload?.success !== true ||
    !Array.isArray(payload.data) ||
    payload.data.some((assignee) =>
      typeof assignee.id !== 'string' ||
      typeof assignee.full_name !== 'string'
    )
  ) {
    throw new Error('The assignee response could not be read.')
  }

  return payload.data
}

export async function loadInquiryDetails(request, inquiryId) {
  if (typeof inquiryId !== 'string' || !inquiryIdPattern.test(inquiryId)) {
    throw new Error('This inquiry link is invalid. Return to the list and try again.')
  }

  const response = await request(
    `/api/admin/inquiries/${encodeURIComponent(inquiryId)}`,
  )

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('You do not have permission to view this inquiry.')
    }
    if (response.status === 404) {
      throw new Error('This inquiry could not be found.')
    }
    throw new Error('Unable to load this inquiry right now. Please try again.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The inquiry response could not be read. Please try again.')
  }

  if (
    payload?.success !== true ||
    !payload.inquiry ||
    payload.inquiry.id !== inquiryId ||
    !Array.isArray(payload.messages) ||
    (payload.activities !== undefined && !Array.isArray(payload.activities))
  ) {
    throw new Error('The inquiry response could not be read. Please try again.')
  }

  return {
    inquiry: payload.inquiry,
    messages: payload.messages,
    activities: payload.activities ?? [],
    confirmation: normalizeConfirmation(payload.confirmation),
    emailProvider: payload.email_provider === 'resend' ? 'resend' : 'gmail',
  }
}

const confirmationStatuses = new Set([
  'pending', 'sending', 'failed', 'uncertain',
  'sent', 'cancelled', 'expired', 'rejected', 'unconfirmed',
])
const deliveryReferencePattern = /^BWC[0-9a-f]{32}$/

// Customer confirmation-email status shown to staff (no recipient data).
export function normalizeConfirmation(value) {
  if (!value || typeof value !== 'object' || !confirmationStatuses.has(value.status)) {
    return null
  }
  return {
    status: value.status,
    errorCode: typeof value.errorCode === 'string' ? value.errorCode : null,
    sentAt: typeof value.sentAt === 'string' ? value.sentAt : null,
    reference: typeof value.reference === 'string' && deliveryReferencePattern.test(value.reference)
      ? value.reference
      : null,
  }
}

export function describeConfirmation(confirmation, emailProvider = 'gmail') {
  if (!confirmation) {
    return { label: 'No confirmation email recorded', detail: '' }
  }
  if (emailProvider === 'resend') {
    switch (confirmation.status) {
      case 'failed':
        return { label: 'Retrying', detail: 'The email service refused the last attempt; it will be retried.' }
      case 'uncertain':
        return {
          label: 'Being confirmed',
          detail: 'The last attempt gave no clear answer. It is repeated with the same send-only-once key, so the customer never gets it twice.',
        }
      case 'unconfirmed':
        return {
          label: 'Not confirmed',
          detail: 'Delivery could not be confirmed within 23 hours. It will not be sent again; ask the customer if needed.',
        }
      case 'rejected':
        return { label: 'Not sent', detail: 'The email service refused the email repeatedly.' }
      default:
        break
    }
  }
  const reference = confirmation.reference ? ` (reference ${confirmation.reference})` : ''
  switch (confirmation.status) {
    case 'pending':
      return { label: 'Queued', detail: 'Waiting to be sent.' }
    case 'sending':
      return { label: 'Sending', detail: 'Being processed now.' }
    case 'failed':
      return { label: 'Retrying', detail: 'Gmail rejected the last attempt; it will be retried.' }
    case 'uncertain':
      return {
        label: 'Checking the Gmail Sent folder',
        detail: `Delivery is being verified${reference}. It will not be sent again.`,
      }
    case 'sent':
      return confirmation.errorCode === 'DUPLICATE_SENT'
        ? { label: 'Sent', detail: `Gmail shows more than one copy was sent${reference}.` }
        : { label: 'Sent', detail: '' }
    case 'unconfirmed':
      return {
        label: 'Not confirmed',
        detail: `Delivery could not be verified. Search the Gmail Sent folder for${reference || ' the reference'} before contacting the customer. It will not be sent again automatically.`,
      }
    case 'cancelled':
      return { label: 'Cancelled', detail: 'The inquiry was deleted before the email was sent.' }
    case 'expired':
      return confirmation.errorCode === 'UNCONFIRMED'
        ? { label: 'Expired', detail: `Not confirmed within 30 days${reference}.` }
        : { label: 'Expired', detail: 'Not sent within 30 days.' }
    case 'rejected':
      return { label: 'Not sent', detail: 'Gmail rejected the email repeatedly.' }
    default:
      return { label: 'Unknown', detail: '' }
  }
}

const deliveryLabels = {
  sent: { label: 'Accepted', detail: 'The email service accepted it; no delivery report yet.' },
  delivered: { label: 'Delivered', detail: "The customer's mail server accepted it." },
  delivery_delayed: { label: 'Delayed', detail: 'Delivery is delayed; the email service keeps trying.' },
  bounced: { label: 'Bounced', detail: 'Not delivered: the address refused it. Check the email address.' },
  complained: { label: 'Marked as spam', detail: 'The customer marked this email as spam.' },
  failed: { label: 'Failed', detail: 'The email service could not deliver it.' },
}

// Delivery status of a reply sent through Resend (from signed webhook
// events). Returns null for messages that have no delivery status at all.
export function describeDelivery(message) {
  if (!message || !Object.prototype.hasOwnProperty.call(message, 'delivery')) {
    return null
  }
  const delivery = message.delivery
  if (!delivery || typeof delivery !== 'object' || !deliveryLabels[delivery.status]) {
    return { status: 'unknown', label: 'Sent', detail: 'No delivery report yet.' }
  }
  return { status: delivery.status, ...deliveryLabels[delivery.status] }
}

function getGmailOAuthCallbackOrigin(authorizationUrl) {
  let url
  try {
    url = new URL(authorizationUrl)
  } catch {
    throw new Error('The Google authorization response could not be verified.')
  }

  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'accounts.google.com' ||
    !['/o/oauth2/v2/auth', '/o/oauth2/auth'].includes(url.pathname) ||
    url.username ||
    url.password
  ) {
    throw new Error('The Google authorization response could not be verified.')
  }

  const redirectUri = url.searchParams.get('redirect_uri')
  let callbackUrl
  try {
    callbackUrl = new URL(redirectUri)
  } catch {
    throw new Error('The Google authorization response could not be verified.')
  }

  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(
    callbackUrl.hostname,
  )
  if (
    !(
      callbackUrl.protocol === 'https:' ||
      callbackUrl.protocol === 'http:' && isLoopback
    ) ||
    callbackUrl.username ||
    callbackUrl.password ||
    callbackUrl.pathname !== '/api/gmail/oauth/callback' ||
    callbackUrl.search ||
    callbackUrl.hash
  ) {
    throw new Error('The Google authorization response could not be verified.')
  }

  return callbackUrl.origin
}

export async function loadGmailConnection(request) {
  let response
  try {
    response = await request('/api/admin/gmail/connection')
  } catch {
    throw new Error('Unable to check the Gmail connection right now.')
  }
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('Only administrators can manage the Gmail connection.')
    }
    throw new Error('Unable to check the Gmail connection right now.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The Gmail connection response could not be read.')
  }
  if (payload?.connected === false) {
    return { connected: false, mailboxEmail: null }
  }
  if (
    payload?.connected !== true ||
    typeof payload.mailboxEmail !== 'string' ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.mailboxEmail)
  ) {
    throw new Error('The Gmail connection response could not be read.')
  }
  return { connected: true, mailboxEmail: payload.mailboxEmail }
}

export async function startGmailOAuth(request) {
  let response
  try {
    response = await request('/api/admin/gmail/oauth/start', {
      method: 'POST',
    })
  } catch {
    throw new Error('Unable to start Google authorization right now.')
  }
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('Only administrators can connect Gmail.')
    }
    throw new Error('Unable to start Google authorization right now.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The Google authorization response could not be read.')
  }
  if (typeof payload?.authorizationUrl !== 'string') {
    throw new Error('The Google authorization response could not be read.')
  }
  return {
    authorizationUrl: payload.authorizationUrl,
    callbackOrigin: getGmailOAuthCallbackOrigin(payload.authorizationUrl),
  }
}

export function isGmailOAuthCallbackMessage(event, popup, callbackOrigin) {
  return event?.source === popup &&
    event.origin === callbackOrigin &&
    event.data?.type === 'braunwork:gmail-oauth' &&
    typeof event.data.success === 'boolean'
}

export async function loadGmailMessages(request, pageToken = null) {
  if (
    pageToken !== null &&
    (typeof pageToken !== 'string' || pageToken.length === 0)
  ) {
    throw new Error('The Gmail message page is invalid.')
  }
  const query = new URLSearchParams({ maxResults: '25' })
  if (pageToken) query.set('pageToken', pageToken)

  let response
  try {
    response = await request(`/api/admin/gmail/messages?${query}`)
  } catch {
    throw new Error('Unable to retrieve Gmail messages right now.')
  }
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('Only administrators can retrieve Gmail messages.')
    }
    throw new Error('Unable to retrieve Gmail messages right now.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The Gmail message response could not be read.')
  }
  if (
    payload?.success !== true ||
    !Array.isArray(payload.messages) ||
    payload.messages.some((message) =>
      !message ||
      typeof message !== 'object' ||
      typeof message.gmailMessageId !== 'string' ||
      !gmailMessageIdPattern.test(message.gmailMessageId) ||
      typeof message.gmailThreadId !== 'string' ||
      typeof message.senderEmail !== 'string' ||
      typeof message.recipientEmail !== 'string' ||
      (message.subject !== null && typeof message.subject !== 'string') ||
      typeof message.receivedAt !== 'string' ||
      !Array.isArray(message.candidates) ||
      message.candidates.some((candidate) =>
        typeof candidate?.id !== 'string' ||
        !inquiryIdPattern.test(candidate.id) ||
        !Array.isArray(candidate.reasons) ||
        candidate.reasons.some((reason) =>
          !['gmail_thread', 'sender_email'].includes(reason)
        ) ||
        typeof candidate.ambiguous !== 'boolean'
      ) ||
      typeof message.ambiguous !== 'boolean' ||
      (
        message.importedToInquiryId !== null &&
        (
          typeof message.importedToInquiryId !== 'string' ||
          !inquiryIdPattern.test(message.importedToInquiryId)
        )
      )
    ) ||
    (
      payload.nextPageToken !== null &&
      typeof payload.nextPageToken !== 'string'
    )
  ) {
    throw new Error('The Gmail message response could not be read.')
  }
  return {
    messages: payload.messages,
    nextPageToken: payload.nextPageToken,
  }
}

export async function importGmailMessage(request, messageId, inquiryId) {
  if (
    typeof messageId !== 'string' ||
    !gmailMessageIdPattern.test(messageId) ||
    typeof inquiryId !== 'string' ||
    !inquiryIdPattern.test(inquiryId)
  ) {
    throw new Error('Select a valid inquiry for this Gmail message.')
  }

  let response
  try {
    response = await request(
      `/api/admin/gmail/messages/${encodeURIComponent(messageId)}/import`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inquiry_id: inquiryId }),
      },
    )
  } catch {
    throw new Error('Unable to import this Gmail message right now.')
  }
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('Only administrators can import Gmail messages.')
    }
    if (response.status === 404) {
      throw new Error('The selected inquiry could not be found.')
    }
    if (response.status === 409) {
      throw new Error('This Gmail message conflicts with existing imported data.')
    }
    throw new Error(
      'The import could not be confirmed. Refresh the inquiry before retrying.',
    )
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The Gmail import could not be confirmed.')
  }
  if (
    payload?.success !== true ||
    typeof payload.messageId !== 'string' ||
    typeof payload.replayed !== 'boolean'
  ) {
    throw new Error('The Gmail import could not be confirmed.')
  }
  return payload
}

export async function downloadInquiryAttachment(
  request,
  inquiryId,
  attachmentId,
) {
  if (
    typeof inquiryId !== 'string' ||
    !inquiryIdPattern.test(inquiryId) ||
    typeof attachmentId !== 'string' ||
    !inquiryIdPattern.test(attachmentId)
  ) {
    throw new Error('This attachment link is invalid.')
  }

  let response
  try {
    response = await request(
      `/api/admin/inquiries/${encodeURIComponent(inquiryId)}` +
        `/attachments/${encodeURIComponent(attachmentId)}`,
    )
  } catch {
    throw new Error('Unable to download this attachment right now.')
  }
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('You do not have permission to access this attachment.')
    }
    if (response.status === 404) {
      throw new Error('This attachment could not be found.')
    }
    throw new Error('Unable to download this attachment right now.')
  }

  try {
    return await response.blob()
  } catch {
    throw new Error('The attachment could not be read.')
  }
}

export async function submitInternalNote(request, inquiryId, body) {
  if (typeof inquiryId !== 'string' || !inquiryIdPattern.test(inquiryId)) {
    throw new Error('This inquiry link is invalid. Return to the list and try again.')
  }
  if (typeof body !== 'string' || body.trim().length === 0) {
    throw new Error('Enter a note before submitting.')
  }
  if (body.trim().length > 10000) {
    throw new Error('Notes must be 10000 characters or fewer.')
  }

  let response
  try {
    response = await request(
      `/api/admin/inquiries/${encodeURIComponent(inquiryId)}/messages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: body.trim() }),
      },
    )
  } catch {
    throw new Error('Unable to add the internal note right now. Please try again.')
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('You do not have permission to add an internal note.')
    }
    if (response.status === 404) {
      throw new Error('This inquiry could not be found.')
    }
    if (response.status === 400) {
      throw new Error('The note could not be accepted. Check its length and try again.')
    }
    throw new Error('Unable to add the internal note right now. Please try again.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The note could not be confirmed. Please try again.')
  }

  if (
    payload?.success !== true ||
    payload.message?.message_type !== 'internal_note'
  ) {
    throw new Error('The note could not be confirmed. Please try again.')
  }

  return payload.message
}

export async function sendInquiryReply(
  request,
  inquiryId,
  { body, requestId, replyToMessageId = null } = {},
) {
  if (
    typeof inquiryId !== 'string' ||
    !inquiryIdPattern.test(inquiryId) ||
    typeof requestId !== 'string' ||
    !inquiryIdPattern.test(requestId) ||
    typeof body !== 'string' ||
    body.trim().length === 0 ||
    body.trim().length > 10000 ||
    (
      replyToMessageId !== null &&
      (
        typeof replyToMessageId !== 'string' ||
        !inquiryIdPattern.test(replyToMessageId)
      )
    )
  ) {
    throw new InquiryReplyError('The reply request is invalid.')
  }

  let response
  try {
    response = await request(
      `/api/admin/inquiries/${encodeURIComponent(inquiryId)}/replies`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          body: body.trim(),
          request_id: requestId,
          reply_to_message_id: replyToMessageId,
        }),
      },
    )
  } catch {
    throw new InquiryReplyError(
      'The reply delivery status could not be confirmed. Use Check delivery status before starting another reply.',
      true,
    )
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('You do not have permission to send inquiry replies.')
    }
    if (response.status === 404) {
      throw new Error('This inquiry or customer email could not be found.')
    }
    if (response.status === 400) {
      throw new Error('The reply request is invalid. Check the message and try again.')
    }
    if (response.status === 409) {
      throw new Error('This reply request conflicts with an earlier attempt.')
    }
    if (response.status === 502) {
      throw new Error('The email service could not send the reply. No outbound message was recorded.')
    }
    if (response.status === 503) {
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      const outcomeUnknown = payload?.outcomeUnknown === true
      // When nothing was sent, the backend says why (plain text, no data).
      const knownMessage = !outcomeUnknown &&
        typeof payload?.message === 'string' &&
        payload.message.length > 0 &&
        payload.message.length <= 300
        ? payload.message
        : null
      throw new InquiryReplyError(
        knownMessage ??
          'The reply delivery status could not be confirmed. Use Check delivery status before starting another reply.',
        outcomeUnknown,
      )
    }
    throw new InquiryReplyError('Unable to send the inquiry reply right now.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new InquiryReplyError(
      'The reply delivery status could not be confirmed. Use Check delivery status before starting another reply.',
      true,
    )
  }
  if (
    payload?.success !== true ||
    typeof payload.messageId !== 'string' ||
    !inquiryIdPattern.test(payload.messageId) ||
    typeof payload.replayed !== 'boolean'
  ) {
    throw new InquiryReplyError(
      'The reply delivery status could not be confirmed. Use Check delivery status before starting another reply.',
      true,
    )
  }
  return payload
}

export async function updateInquiryStatus(request, inquiryId, status) {
  if (typeof inquiryId !== 'string' || !inquiryIdPattern.test(inquiryId)) {
    throw new Error('This inquiry link is invalid. Return to the list and try again.')
  }
  if (!inquiryStatuses.includes(status)) {
    throw new Error('Select a valid inquiry status.')
  }

  let response
  try {
    response = await request(
      `/api/admin/inquiries/${encodeURIComponent(inquiryId)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      },
    )
  } catch {
    throw new Error('Unable to update the inquiry status right now. Please try again.')
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('You do not have permission to update this inquiry.')
    }
    if (response.status === 404) {
      throw new Error('This inquiry could not be found.')
    }
    if (response.status === 400) {
      throw new Error('The selected status could not be accepted.')
    }
    throw new Error('Unable to update the inquiry status right now. Please try again.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The status update could not be confirmed. Please try again.')
  }

  if (
    payload?.success !== true ||
    payload.inquiry?.id !== inquiryId ||
    payload.inquiry.status !== status
  ) {
    throw new Error('The status update could not be confirmed. Please try again.')
  }

  return payload.inquiry
}

export async function updateInquiryAssignment(
  request,
  inquiryId,
  assignedTo,
  expectedAssignedTo,
) {
  if (typeof inquiryId !== 'string' || !inquiryIdPattern.test(inquiryId)) {
    throw new Error('This inquiry link is invalid. Return to the list and try again.')
  }
  if (
    (assignedTo !== null && (
      typeof assignedTo !== 'string' || !inquiryIdPattern.test(assignedTo)
    )) ||
    (expectedAssignedTo !== null && (
      typeof expectedAssignedTo !== 'string' ||
      !inquiryIdPattern.test(expectedAssignedTo)
    ))
  ) {
    throw new Error('The assignment could not be confirmed. Please try again.')
  }

  let response
  try {
    response = await request(
      `/api/admin/inquiries/${encodeURIComponent(inquiryId)}/assignment`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assigned_to: assignedTo,
          expected_assigned_to: expectedAssignedTo,
        }),
      },
    )
  } catch {
    throw new Error('Unable to update the assignment right now. Please try again.')
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('You do not have permission to update this assignment.')
    }
    if (response.status === 404) {
      throw new Error('This inquiry could not be found.')
    }
    if (response.status === 409) {
      throw new Error('The inquiry assignment changed. Refresh and try again.')
    }
    if (response.status === 400) {
      throw new Error('The assignment request could not be accepted.')
    }
    throw new Error('Unable to update the assignment right now. Please try again.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The assignment update could not be confirmed. Please try again.')
  }

  if (
    payload?.success !== true ||
    payload.inquiry?.id !== inquiryId ||
    payload.inquiry.assigned_to !== assignedTo
  ) {
    throw new Error('The assignment update could not be confirmed. Please try again.')
  }

  return payload.inquiry
}

export async function updateInquiryFollowUp(
  request,
  inquiryId,
  followUpAt,
  followUpNote,
) {
  if (typeof inquiryId !== 'string' || !inquiryIdPattern.test(inquiryId)) {
    throw new Error('This inquiry link is invalid. Return to the list and try again.')
  }
  const normalizedNote = typeof followUpNote === 'string'
    ? followUpNote.trim()
    : followUpNote
  if (
    (followUpAt !== null && (
      typeof followUpAt !== 'string' ||
      !Number.isFinite(Date.parse(followUpAt))
    )) ||
    (followUpAt === null && followUpNote !== null) ||
    (
      followUpNote !== null &&
      (
        typeof normalizedNote !== 'string' ||
        normalizedNote.length === 0 ||
        normalizedNote.length > 500
      )
    )
  ) {
    throw new Error('Enter a valid follow-up date and note.')
  }
  const requestedFollowUpTime = followUpAt === null
    ? null
    : Date.parse(followUpAt)

  let response
  try {
    response = await request(
      `/api/admin/inquiries/${encodeURIComponent(inquiryId)}/follow-up`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          follow_up_at: followUpAt,
          follow_up_note: normalizedNote,
        }),
      },
    )
  } catch {
    throw new Error('Unable to save follow-up details right now.')
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (response.status === 403) {
      throw new Error('You do not have permission to update this inquiry.')
    }
    if (response.status === 400) {
      throw new Error('Enter a valid follow-up date and note.')
    }
    if (response.status === 404) {
      throw new Error('This inquiry could not be found.')
    }
    throw new Error('Unable to save follow-up details right now.')
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The follow-up update could not be confirmed.')
  }
  const returnedFollowUpAt = payload?.inquiry?.follow_up_at
  const returnedFollowUpTime = typeof returnedFollowUpAt === 'string'
    ? Date.parse(returnedFollowUpAt)
    : Number.NaN
  const followUpDateMatches = followUpAt === null
    ? returnedFollowUpAt === null
    : Number.isFinite(requestedFollowUpTime) &&
      Number.isFinite(returnedFollowUpTime) &&
      returnedFollowUpTime === requestedFollowUpTime

  if (
    payload?.success !== true ||
    payload.inquiry?.id !== inquiryId ||
    !followUpDateMatches ||
    payload.inquiry.follow_up_note !== normalizedNote
  ) {
    throw new Error('The follow-up update could not be confirmed.')
  }

  return payload.inquiry
}

export function syncInquiryStatus(inquiries, updatedInquiry) {
  if (!Array.isArray(inquiries) || typeof updatedInquiry?.id !== 'string') {
    return inquiries
  }

  return inquiries.map((inquiry) =>
    inquiry.id === updatedInquiry.id
      ? { ...inquiry, status: updatedInquiry.status }
      : inquiry,
  )
}

export function syncInquiryAssignment(
  inquiries,
  updatedInquiry,
  assignedToName = updatedInquiry?.assigned_to_name ?? null,
) {
  if (!Array.isArray(inquiries) || typeof updatedInquiry?.id !== 'string') {
    return inquiries
  }

  return inquiries.map((inquiry) =>
    inquiry.id === updatedInquiry.id
      ? {
          ...inquiry,
          assigned_to: updatedInquiry.assigned_to,
          assigned_to_name: updatedInquiry.assigned_to
            ? assignedToName
            : null,
        }
      : inquiry,
  )
}

export function getInquiryAssigneeLabel(inquiry) {
  if (!inquiry.assigned_to) {
    return 'Unassigned'
  }

  const fullName = typeof inquiry.assigned_to_name === 'string'
    ? inquiry.assigned_to_name.trim()
    : ''
  return fullName || 'Staff member unavailable'
}

export function formatInquiryStatus(status) {
  if (typeof status !== 'string' || status.trim() === '') {
    return 'Unknown'
  }

  return status
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

export function formatInquiryMessageType(type) {
  if (type === 'internal_note') {
    return 'Internal note'
  }
  if (type === 'inbound') {
    return 'Inbound message'
  }
  if (type === 'outbound') {
    return 'Outbound message'
  }
  return formatInquiryStatus(type)
}

export function formatInquiryDate(value) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) {
    return 'Date unavailable'
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
  }).format(date)
}

export function formatInquiryDateTime(value) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) {
    return 'Date unavailable'
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}
