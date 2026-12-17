// The emails the backend sends through Resend, built ONLY from stored or
// fixed values (the queue row, the reply reservation, the settings and the
// reply code). A repeat after an unknown result must be byte-identical to
// the first attempt, otherwise Resend refuses the reused Idempotency-Key
// (409) instead of returning the first result. So: no dates, no random IDs,
// no "now" anywhere in a payload.
import { detailRows, emailColors, renderEmail, textToParagraphs } from './emailLayout.js';
import { formatFromHeader } from './emailSettings.js';
import { replyAddress } from './replyCodes.js';

export const CONFIRMATION_SUBJECT =
  'We received your inquiry | Braunwork Builders Corporation';

const MAX_SUBJECT = 900;
const RFC_ID_PATTERN = /^<[^<>\s[\]]+>$/;

export function cleanHeaderText(value, fallback = '') {
  if (typeof value !== 'string') {
    return fallback;
  }
  const cleaned = [...value]
    .map((character) => {
      const code = character.codePointAt(0);
      return code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? ' ' : character;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SUBJECT);
  return cleaned || fallback;
}

export function replySubject(value) {
  const subject = cleanHeaderText(value);
  if (!subject) {
    return 'Re: Your inquiry';
  }
  return /^re\s*:/i.test(subject) ? subject : `Re: ${subject}`;
}

// Idempotency keys, one per email, never reused for anything else.
export const idempotencyKeys = Object.freeze({
  confirmation: (submissionId) => `confirmation/${submissionId.toLowerCase()}`,
  notice: (inquiryId) => `notice/${inquiryId.toLowerCase()}`,
  reply: (requestId) => `reply/${requestId.toLowerCase()}`,
});

export function confirmationText(name) {
  return [
    `Hello ${cleanHeaderText(name, 'there')},`,
    '',
    'Thank you for contacting Braunwork Builders Corporation. We have successfully received your inquiry.',
    'Our team will review your message and follow up.',
    '',
    'If you would like to add something, simply reply to this email.',
    '',
    'Thank you,',
    'Braunwork Builders Corporation',
  ].join('\n');
}

// The designed version of the same words (the plain text stays the
// other part of the email).
export function confirmationHtml(name) {
  const greeting = `Hello ${cleanHeaderText(name, 'there')},`;
  return renderEmail({
    title: CONFIRMATION_SUBJECT,
    preheader: 'We have received your inquiry. Our team will review your message and follow up.',
    eyebrow: 'Inquiry received',
    heading: 'Thank you for reaching out',
    bodyHtml: textToParagraphs([
      greeting,
      'Thank you for contacting Braunwork Builders Corporation. We have successfully received your inquiry.',
      'Our team will review your message and follow up.',
    ].join('\n\n')),
    closingHtml: textToParagraphs(
      'If you would like to add something, simply reply to this email.\n\nThank you,\nBraunwork Builders Corporation',
      { color: emailColors.muted, size: 14, lineHeight: 23 },
    ),
    belowCard: 'You received this email because an inquiry was sent with this address through the Braunwork Builders Corporation website.',
  });
}

export function buildConfirmationEmail({ settings, recipientName, recipientEmail, replyCode }) {
  return {
    from: formatFromHeader(settings),
    to: [recipientEmail.toLowerCase()],
    subject: CONFIRMATION_SUBJECT,
    text: confirmationText(recipientName),
    html: confirmationHtml(recipientName),
    reply_to: replyAddress(replyCode, settings.replyDomain),
  };
}

// The company's "new inquiry" notice. No customer email address, phone or
// message text: only what staff need to know that something arrived.
// The stored inquiry time decides "Received", so a repeat stays identical.
function noticeDetails({ name, category, subject, createdAt }) {
  let received = '';
  const date = new Date(createdAt);
  if (!Number.isNaN(date.getTime())) {
    received = new Intl.DateTimeFormat('en-PH', {
      timeZone: 'Asia/Manila',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  }
  return [
    ['From', cleanHeaderText(name, '(no name)')],
    ['Category', cleanHeaderText(category, '(none)')],
    ['Subject', cleanHeaderText(subject, '(none)')],
    ...(received ? [['Received', `${received} (Philippine time)`]] : []),
  ];
}

const NOTICE_INTRO = 'A new inquiry arrived through the Braunwork website.';
const NOTICE_ACTION = 'Open the Braunwork admin page, Inquiries, to read and answer it.';

export function noticeText(notice) {
  return [
    NOTICE_INTRO,
    '',
    ...noticeDetails(notice).map(([label, value]) => `${label}: ${value}`),
    '',
    NOTICE_ACTION,
  ].join('\n');
}

// The designed version of the same notice (for the company's own inbox).
export function noticeHtml(notice) {
  return renderEmail({
    title: 'New inquiry',
    preheader: `${cleanHeaderText(notice.name, 'Someone')} sent an inquiry through the website.`,
    eyebrow: 'Website inquiry',
    heading: 'A new inquiry arrived',
    bodyHtml: detailRows(noticeDetails(notice)),
    closingHtml: textToParagraphs(NOTICE_ACTION, { color: emailColors.muted, size: 14, lineHeight: 23 }),
    belowCard: 'This notice goes to the Braunwork company address for every inquiry sent through the website. The customer\'s message is only on the admin page.',
  });
}

export function buildNoticeEmail({ settings, notice }) {
  return {
    from: formatFromHeader(settings),
    to: [settings.noticeAddress],
    subject: cleanHeaderText(`New inquiry: ${cleanHeaderText(notice.subject, 'website inquiry')}`),
    text: noticeText(notice),
    html: noticeHtml(notice),
  };
}

// A staff reply in the Braunwork design: the staff member's text exactly
// as written (escaped, line breaks kept), under the logo.
export function replyHtml(subject, body) {
  return renderEmail({
    title: cleanHeaderText(subject, 'Braunwork Builders Corporation'),
    preheader: '',
    logoWidth: 210,
    bodyHtml: textToParagraphs(body),
    closingHtml: textToParagraphs(
      'To continue the conversation, simply reply to this email.',
      { color: emailColors.muted, size: 13, lineHeight: 21 },
    ),
  });
}

// A staff reply. The stored reservation decides every field.
export function buildReplyEmail({
  settings,
  recipientEmail,
  subject,
  body,
  inReplyTo,
  referencesHeader,
  replyCode,
}) {
  const payload = {
    from: formatFromHeader(settings),
    to: [recipientEmail.toLowerCase()],
    subject,
    text: body,
    html: replyHtml(subject, body),
    reply_to: replyAddress(replyCode, settings.replyDomain),
  };
  if (inReplyTo) {
    payload.headers = { 'In-Reply-To': inReplyTo };
    if (referencesHeader) {
      payload.headers.References = referencesHeader;
    }
  }
  return payload;
}

// References for a reply: the earlier chain plus the message answered,
// at most 50 IDs and 4096 characters (the oldest are dropped first).
export function buildReferences(previousReferences, inReplyTo) {
  if (!inReplyTo) {
    return null;
  }
  const ids = typeof previousReferences === 'string' && previousReferences.length <= 4096
    ? (previousReferences.match(/<[^<>\s]+>/g) ?? []).filter((id) => RFC_ID_PATTERN.test(id))
    : [];
  const chain = [...ids.filter((id) => id !== inReplyTo), inReplyTo].slice(-50);
  while (chain.join(' ').length > 4096 && chain.length > 1) {
    chain.shift();
  }
  const value = chain.join(' ');
  return value.length <= 4096 ? value : null;
}
