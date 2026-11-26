// Delivery references for outgoing Gmail messages.
//
// Gmail may replace the RFC Message-ID we set, so a sent message cannot be
// found reliably by Message-ID. Every outgoing confirmation or staff reply
// instead ends with a stable reference line, e.g. "Reference: BWC<32 hex>",
// which Gmail's Sent-folder search can find. Matches are only accepted after
// checking the body, recipients, subject and (for replies) the thread.

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GMAIL_ID_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;
export const DELIVERY_REFERENCE_PATTERN = /^BW[CR][0-9a-f]{32}$/;
export const CONFIRMATION_REFERENCE_PREFIX = 'BWC';
export const REPLY_REFERENCE_PREFIX = 'BWR';

// 'BWC' (customer confirmation) or 'BWR' (staff reply) + the UUID's 32 hex digits.
export function deliveryReference(prefix, id) {
  if (
    (prefix !== CONFIRMATION_REFERENCE_PREFIX && prefix !== REPLY_REFERENCE_PREFIX) ||
    typeof id !== 'string' ||
    !UUID_PATTERN.test(id)
  ) {
    throw new TypeError('A valid delivery reference prefix and identifier are required.');
  }
  return `${prefix}${id.toLowerCase().replaceAll('-', '')}`;
}

// The reference is always the final line of the body.
export function withReferenceFooter(body, reference) {
  if (typeof body !== 'string' || !DELIVERY_REFERENCE_PATTERN.test(reference)) {
    throw new TypeError('A message body and a valid delivery reference are required.');
  }
  return `${body.replace(/\s+$/, '')}\n\nReference: ${reference}`;
}

// Header folding when the email is built merges runs of whitespace, so both
// sides are compared with all whitespace collapsed to one space and trimmed.
// The comparison stays case-sensitive.
function normalizedSubject(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : null;
}

function normalizedRecipients(value) {
  if (!Array.isArray(value)) {
    return null;
  }
  return [...new Set(value
    .filter((address) => typeof address === 'string')
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean))];
}

// Decides whether Sent-folder candidates prove the message was sent.
// A candidate counts only if it contains the reference in its body, is
// addressed to exactly the expected recipient, has the expected subject,
// (for replies) is in the expected thread, and has valid Gmail IDs.
// Returns { result: 'found' | 'duplicate' | 'not_found', match, rejected }.
export function selectSentMatch(candidates, {
  recipientEmail,
  subject,
  threadId = null,
} = {}) {
  if (!Array.isArray(candidates) || typeof recipientEmail !== 'string' || typeof subject !== 'string') {
    throw new TypeError('Sent-folder candidates and the expected message details are required.');
  }
  const expectedRecipient = recipientEmail.trim().toLowerCase();
  const expectedSubject = normalizedSubject(subject);
  const verified = [];
  let rejected = 0;

  for (const candidate of candidates) {
    const recipients = normalizedRecipients(candidate?.recipients);
    const valid = candidate?.containsReference === true &&
      typeof candidate.gmailMessageId === 'string' &&
      GMAIL_ID_PATTERN.test(candidate.gmailMessageId) &&
      typeof candidate.gmailThreadId === 'string' &&
      GMAIL_ID_PATTERN.test(candidate.gmailThreadId) &&
      recipients !== null &&
      recipients.length === 1 &&
      recipients[0] === expectedRecipient &&
      normalizedSubject(candidate.subject) === expectedSubject &&
      (threadId === null || candidate.gmailThreadId === threadId);
    if (valid) {
      verified.push(candidate);
    } else {
      rejected += 1;
    }
  }

  if (verified.length === 0) {
    return { result: 'not_found', match: null, rejected };
  }
  const sortKey = (candidate) => {
    const value = Number(candidate.internalDate);
    return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
  };
  verified.sort((a, b) => sortKey(a) - sortKey(b) ||
    a.gmailMessageId.localeCompare(b.gmailMessageId));
  const earliest = verified[0];
  return {
    result: verified.length === 1 ? 'found' : 'duplicate',
    match: { gmailMessageId: earliest.gmailMessageId, gmailThreadId: earliest.gmailThreadId },
    rejected,
  };
}
