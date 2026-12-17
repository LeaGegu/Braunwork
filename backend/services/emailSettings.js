// Which email service the backend uses for inquiry email, and its settings.
//
// EMAIL_PROVIDER: "gmail" (the default, also when unset or empty) keeps
// today's behaviour exactly: the Gmail confirmation worker and Gmail replies.
// "resend" switches confirmations, staff replies, the new-inquiry notice and
// receiving replies to Resend; it needs Migration 2
// (backend/sql/m2_inquiry_email.sql) on the database. Any other value
// switches inquiry email off completely (no worker, replies answer 503), so
// a typo never sends through the wrong service.
//
// Resend settings (entered by the owner; never printed or logged):
//   RESEND_API_KEY           a full-access key (a sending-only key cannot
//                            read received mail)
//   EMAIL_FROM_ADDRESS       e.g. inquiries@mail.braunwork.com (verified domain)
//   EMAIL_FROM_NAME          optional, default "Braunwork Builders Corporation"
//   EMAIL_REPLY_DOMAIN       the reply subdomain, e.g. reply.braunwork.com
//   EMAIL_REPLY_CODE_SECRET  at least 32 characters; makes the reply codes.
//                            Never change it once emails went out: older
//                            reply addresses would stop matching.
//   EMAIL_NOTICE_ADDRESS     optional; where the "new inquiry" notice goes
//                            (no notice while it is empty)
//   RESEND_WEBHOOK_SECRET    optional, "whsec_…"; the webhook stays off while
//                            it is empty (the regular check still works)
//
// This module only reads and checks. The values stay in memory; describe()
// gives yes/no answers only.

export const DEFAULT_FROM_NAME = 'Braunwork Builders Corporation';

const EMAIL_PATTERN =
  /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;
const HOSTNAME_PATTERN =
  /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
const API_KEY_PATTERN = /^re_[A-Za-z0-9_-]{8,200}$/;
const WEBHOOK_SECRET_PATTERN = /^whsec_[A-Za-z0-9+/=]{16,200}$/;
// Letters, digits, spaces and a few marks; nothing that could break a header.
const FROM_NAME_PATTERN = /^[\p{L}\p{N} .,&'()-]{1,100}$/u;

function text(env, name) {
  const value = env?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

export function normalizeEmailAddress(value) {
  const address = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return address.length <= 254 && EMAIL_PATTERN.test(address) ? address : null;
}

export function normalizeHostname(value) {
  const host = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return host.length >= 3 && host.length <= 253 && HOSTNAME_PATTERN.test(host)
    ? host
    : null;
}

export function readEmailSettings(env = process.env) {
  const rawProvider = text(env, 'EMAIL_PROVIDER').toLowerCase();
  if (rawProvider === '' || rawProvider === 'gmail') {
    return Object.freeze({ provider: 'gmail', ready: true, problems: [] });
  }
  if (rawProvider !== 'resend') {
    return Object.freeze({
      provider: 'none',
      ready: false,
      problems: ['EMAIL_PROVIDER_INVALID'],
    });
  }

  const problems = [];
  const apiKey = text(env, 'RESEND_API_KEY');
  if (!API_KEY_PATTERN.test(apiKey)) {
    problems.push('RESEND_API_KEY_MISSING');
  }
  const fromAddress = normalizeEmailAddress(text(env, 'EMAIL_FROM_ADDRESS'));
  if (!fromAddress) {
    problems.push('EMAIL_FROM_ADDRESS_INVALID');
  }
  const rawFromName = text(env, 'EMAIL_FROM_NAME');
  const fromName = rawFromName === '' ? DEFAULT_FROM_NAME : rawFromName;
  if (!FROM_NAME_PATTERN.test(fromName)) {
    problems.push('EMAIL_FROM_NAME_INVALID');
  }
  const replyDomain = normalizeHostname(text(env, 'EMAIL_REPLY_DOMAIN'));
  if (!replyDomain) {
    problems.push('EMAIL_REPLY_DOMAIN_INVALID');
  }
  const replyCodeSecret = text(env, 'EMAIL_REPLY_CODE_SECRET');
  if (replyCodeSecret.length < 32 || replyCodeSecret.length > 512) {
    problems.push('EMAIL_REPLY_CODE_SECRET_MISSING');
  }
  const rawNotice = text(env, 'EMAIL_NOTICE_ADDRESS');
  const noticeAddress = rawNotice === '' ? null : normalizeEmailAddress(rawNotice);
  if (rawNotice !== '' && !noticeAddress) {
    problems.push('EMAIL_NOTICE_ADDRESS_INVALID');
  }
  const rawWebhookSecret = text(env, 'RESEND_WEBHOOK_SECRET');
  const webhookSecret = rawWebhookSecret === '' ? null : rawWebhookSecret;
  if (webhookSecret && !WEBHOOK_SECRET_PATTERN.test(webhookSecret)) {
    problems.push('RESEND_WEBHOOK_SECRET_INVALID');
  }
  // The confirmation queue stores a Message-ID for every job (Migration A);
  // Resend does not use it, but the claim needs a valid domain.
  const messageIdDomain =
    normalizeHostname(text(env, 'CONFIRMATION_MESSAGE_ID_DOMAIN')) ??
    (fromAddress ? normalizeHostname(fromAddress.split('@')[1]) : null);

  const settings = {
    provider: 'resend',
    ready: problems.length === 0,
    problems,
    apiKey,
    fromAddress,
    fromName,
    replyDomain,
    replyCodeSecret,
    noticeAddress,
    webhookSecret,
    messageIdDomain,
  };
  // Keep the secrets out of JSON.stringify and console output.
  for (const name of ['apiKey', 'replyCodeSecret', 'webhookSecret']) {
    Object.defineProperty(settings, name, { enumerable: false });
  }
  return Object.freeze(settings);
}

// Yes/no facts for Settings → System and the start-up log. No values.
export function describeEmailSettings(settings) {
  return {
    provider: settings?.provider ?? 'none',
    ready: settings?.ready === true,
    problems: Array.isArray(settings?.problems) ? [...settings.problems] : [],
    noticeOn: Boolean(settings?.provider === 'resend' && settings.noticeAddress),
    webhookOn: Boolean(settings?.provider === 'resend' && settings.webhookSecret),
  };
}

export function formatFromHeader(settings) {
  return `${settings.fromName} <${settings.fromAddress}>`;
}
