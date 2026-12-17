// Settings → System: the backend's own status in plain words. Pure
// functions (tested in systemText.test.js). Read only, and honest: a
// status is shown as known only when the backend has actually seen it.
// Nothing here says "Working" or "Connected" on the strength of an older
// success; staff invitation email and customer email (Gmail) are kept
// apart.
import { formatActivityTime } from './activityText.js'

const at = (value) => formatActivityTime(value) || 'an unknown time'

// state: 'ok' | 'problem' | 'unknown' | 'off' | 'on'
export function invitationRow(lastAttempt, startedAt) {
  const since = startedAt ? ` (${at(startedAt)})` : ''
  if (!lastAttempt) {
    return {
      state: 'unknown',
      status: 'No attempt yet',
      text: `No staff invitation has been sent since the backend last started${since}. Whether invitation emails go out is not known until one is tried.`,
    }
  }
  if (lastAttempt.outcome === 'sent') {
    return {
      state: 'ok',
      status: 'Last attempt accepted',
      text: `Last attempt ${at(lastAttempt.at)}: the sign-in service (Supabase Auth) accepted the invitation. This does not prove that the email arrived.`,
    }
  }
  if (lastAttempt.outcome === 'already_exists') {
    return {
      state: 'unknown',
      status: 'Last attempt refused',
      text: `Last attempt ${at(lastAttempt.at)}: an account already exists for that email address, so no invitation was sent.`,
    }
  }
  return {
    state: 'problem',
    status: 'Last attempt failed',
    text: `Last attempt ${at(lastAttempt.at)}: the invitation could not be sent. The email sender set up in Supabase may need attention.`,
  }
}

export const featureNames = Object.freeze([
  ['website', 'Website management'],
  ['projects', 'Projects'],
  ['portfolio', 'Project website pages (Portfolio)'],
  ['customers', 'Customers'],
  ['activity', 'Activity history (reading)'],
])

export function featureRows(features = {}) {
  return featureNames.map(([key, name]) => ({
    key,
    name,
    state: features[key] === true ? 'on' : 'off',
    status: features[key] === true ? 'Switched on' : 'Switched off',
  }))
}

export function videoRow(videoTools) {
  if (videoTools?.available === true) {
    return { state: 'ok', status: 'Tools found', text: `The video tools (ffmpeg and ffprobe) could be started on this server when last checked (${at(videoTools.checked_at)}).` }
  }
  if (videoTools?.available === false) {
    return { state: 'problem', status: 'Tools missing', text: 'The video tools (ffmpeg and ffprobe) could not be started on this server. Home video uploads will be refused; everything else works.' }
  }
  return { state: 'unknown', status: 'Not checked', text: 'Whether the video tools are on this server could not be checked.' }
}

// Which service sends inquiry email (from the backend's inquiry_email:
// { provider, ready, problems, notice_on, webhook_on }; settings are
// named by code only, never with a value).
export const emailProblemText = Object.freeze({
  EMAIL_PROVIDER_INVALID: 'the email provider setting has an unknown value',
  RESEND_API_KEY_MISSING: 'the Resend key is missing',
  EMAIL_FROM_ADDRESS_INVALID: 'the sender address is missing or not valid',
  EMAIL_FROM_NAME_INVALID: 'the sender name is not valid',
  EMAIL_REPLY_DOMAIN_INVALID: 'the reply domain is missing or not valid',
  EMAIL_REPLY_CODE_SECRET_MISSING: 'the reply-code secret is missing or too short',
  EMAIL_NOTICE_ADDRESS_INVALID: 'the new-inquiry notice address is not valid',
  RESEND_WEBHOOK_SECRET_INVALID: 'the webhook secret is not valid',
})

export function isResendEmail(inquiryEmail) {
  return inquiryEmail?.provider === 'resend' && inquiryEmail.ready === true
}

export function inquiryEmailRows(inquiryEmail) {
  const provider = inquiryEmail?.provider
  if (!inquiryEmail || provider === 'gmail') {
    return {
      service: { state: 'on', status: 'Gmail', text: 'Inquiry confirmations and staff replies go through the linked Gmail mailbox (see "Customer email (Gmail)" below). The company email service (Resend) is not in use.' },
    }
  }
  if (!isResendEmail(inquiryEmail)) {
    const problems = (Array.isArray(inquiryEmail.problems) ? inquiryEmail.problems : [])
      .map((code) => emailProblemText[code] ?? 'a setting is not valid')
    const list = problems.length > 0 ? ` Missing or wrong: ${[...new Set(problems)].join('; ')}.` : ''
    return {
      service: { state: 'problem', status: 'Off: setup incomplete', text: `No inquiry email is sent or received: the email settings on the server are incomplete.${list} Inquiries are still saved; confirmations wait in the queue.` },
    }
  }
  return {
    service: { state: 'on', status: 'Resend', text: 'Confirmations and staff replies are sent from the Braunwork company address, and customers\' answers come back to their inquiry. This does not prove that each email arrived; check the inquiry pages.' },
    notice: inquiryEmail.notice_on === true
      ? { state: 'on', status: 'Switched on', text: 'The company receives a short email for each new inquiry (name, category and subject only).' }
      : { state: 'off', status: 'Switched off', text: 'No email is sent to the company for new inquiries; check the Inquiries page.' },
    reports: inquiryEmail.webhook_on === true
      ? { state: 'on', status: 'Switched on', text: 'Delivery reports (delivered, bounced) are received for sent emails.' }
      : { state: 'off', status: 'Not set up', text: 'Sent replies show "No delivery report yet" until the server has a public address for delivery reports. Customer answers are still picked up every few minutes.' },
  }
}

// gmail: { connected, mailboxEmail } or { error }; workerOn: boolean;
// resendInUse: the company email service handles inquiry email instead.
export function customerEmailRows(gmail, workerOn, resendInUse = false) {
  let mailbox
  if (!gmail || gmail.error) {
    mailbox = { state: 'unknown', status: 'Not checked', text: 'The Gmail connection could not be checked right now.' }
  } else if (gmail.connected) {
    mailbox = {
      state: 'on',
      status: 'Mailbox linked',
      text: `A Gmail mailbox is linked (${gmail.mailboxEmail}). Being linked does not show that customer emails are delivered; check the inquiry pages for each email's result.`,
    }
  } else {
    mailbox = { state: 'off', status: 'No mailbox linked', text: 'No Gmail mailbox is linked. Customer emails (inquiry confirmations and replies) cannot be sent.' }
  }
  if (resendInUse) {
    return {
      mailbox: { ...mailbox, text: `${mailbox.text} Not used for inquiry email while the company email service (Resend) is in use; its earlier messages stay readable.` },
      worker: { state: 'off', status: 'Not in use', text: 'Confirmations are sent by the company email service (Resend) instead.' },
    }
  }
  const worker = workerOn === true
    ? { state: 'on', status: 'Switched on', text: 'This backend sends queued inquiry confirmations in the background (only while a mailbox is linked).' }
    : { state: 'off', status: 'Switched off', text: 'This backend does not send inquiry confirmations: its setup is incomplete. Confirmations wait in the queue (up to 30 days).' }
  return { mailbox, worker }
}
