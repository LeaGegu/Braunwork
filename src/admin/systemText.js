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

// gmail: { connected, mailboxEmail } or { error }; workerOn: boolean.
export function customerEmailRows(gmail, workerOn) {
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
  const worker = workerOn === true
    ? { state: 'on', status: 'Switched on', text: 'This backend sends queued inquiry confirmations in the background (only while a mailbox is linked).' }
    : { state: 'off', status: 'Switched off', text: 'This backend does not send inquiry confirmations: its setup is incomplete. Confirmations wait in the queue (up to 30 days).' }
  return { mailbox, worker }
}
