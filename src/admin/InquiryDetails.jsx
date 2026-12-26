import { useEffect, useId, useMemo, useState } from 'react'
import DOMPurify from 'dompurify'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import Icon from '../components/Icon.jsx'
import InquiryCustomerCard from './InquiryCustomerCard.jsx'
import InquiryStateBadge from './InquiryStateBadge.jsx'
import {
  htmlToText,
  isPlainHtml,
  subjectWorthShowing,
  trimQuotedHtml,
  trimQuotedText,
} from './emailQuotes.js'
import {
  describeConfirmation,
  describeDelivery,
  downloadInquiryAttachment,
  formatInquiryDateTime,
  formatInquiryStatus,
  importGmailMessage,
  inquiryStateOf,
  inquiryStates,
  inquiryStatusForState,
  isGmailOAuthCallbackMessage,
  loadGmailConnection,
  loadGmailMessages,
  sendInquiryReply,
  startGmailOAuth,
  submitInternalNote,
  updateInquiryAssignment,
  updateInquiryFollowUp,
  updateInquiryStatus,
} from './inquiryList.js'

// The subject of the automatic confirmation (backend
// inquiryConfirmationWorker.js). A reply to it says nothing new by its
// subject, so the page does not repeat it.
const confirmationSubject =
  'We received your inquiry | Braunwork Builders Corporation'

function formatLocalDateTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return localDate.toISOString().slice(0, 16)
}

function createRequestId() {
  const bytes = window.crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const value = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
  return [
    value.slice(0, 8),
    value.slice(8, 12),
    value.slice(12, 16),
    value.slice(16, 20),
    value.slice(20),
  ].join('-')
}

function formatActivityTitle(type) {
  const labels = {
    status_changed: 'Status changed',
    assignment_changed: 'Assignment changed',
    follow_up_created: 'Follow-up scheduled',
    follow_up_updated: 'Follow-up updated',
    follow_up_removed: 'Follow-up removed',
  }
  return labels[type] ?? formatInquiryStatus(type)
}

function formatActivityValue(activity, value, assignees) {
  if (value === null || value === undefined) return 'None'
  if (activity.activity_type === 'status_changed') {
    return formatInquiryStatus(value)
  }
  if (activity.activity_type === 'assignment_changed') {
    if (!value) return 'Unassigned'
    return assignees.find((assignee) => assignee.id === value)?.full_name ??
      'Staff member'
  }
  if (typeof value === 'object') {
    const date = value.follow_up_at
      ? formatInquiryDateTime(value.follow_up_at)
      : 'No date'
    return `${date}${value.follow_up_note ? ` · ${value.follow_up_note}` : ''}`
  }
  return String(value)
}

function CollapsibleSection({
  children,
  count,
  defaultExpanded = false,
  emphasized = false,
  icon,
  title,
}) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded)
  const contentId = useId()

  return (
    <section className={`adm-card adm-sect ${emphasized ? 'is-em' : ''}`}>
      <h2 className="adm-sect-h">
        <button
          aria-controls={contentId}
          aria-expanded={isExpanded}
          className="adm-sect-toggle"
          onClick={() => setIsExpanded((expanded) => !expanded)}
          type="button"
        >
          <span className="t">
            {icon && <Icon name={icon} />}
            {title}
          </span>
          <span className="rt">
            {count !== undefined && <span>{count}</span>}
            <span aria-hidden="true" className="adm-tgl">{isExpanded ? '−' : '+'}</span>
          </span>
        </button>
      </h2>
      <div className="adm-sect-b" hidden={!isExpanded} id={contentId}>
        {children}
      </div>
    </section>
  )
}

const emailPurifyConfig = {
  ALLOW_DATA_ATTR: false,
  FORBID_ATTR: ['action', 'formaction', 'srcdoc', 'srcset'],
  FORBID_TAGS: [
    'audio',
    'base',
    'button',
    'embed',
    'form',
    'iframe',
    'input',
    'link',
    'math',
    'meta',
    'object',
    'option',
    'select',
    'source',
    'svg',
    'textarea',
    'video',
  ],
}

function sanitizeEmailHtml(value) {
  try {
    return DOMPurify.sanitize(value, emailPurifyConfig)
  } catch {
    return ''
  }
}

// How one version of an email is shown: as text when it is only text (no
// pictures or layout), otherwise as sanitized HTML in the sandboxed frame.
function emailView(html, root) {
  if (root && isPlainHtml(root)) {
    const text = htmlToText(root)
    if (text) return { text }
  }
  const remoteImages = root
    ? [...root.querySelectorAll('img')].some((image) =>
        !/^data:/i.test(image.getAttribute('src') ?? ''))
    : /<img\b/i.test(html)
  return { html, remoteImages }
}

// Reads a received email and works out the part the sender wrote this time.
// The stored email is never changed. The sanitized HTML is read in an inert
// document (nothing in it loads or runs). When the quoted part cannot be told
// apart for certain, the whole email is shown.
function readEmail(message) {
  const htmlBody = typeof message.html_body === 'string'
    ? message.html_body.replace(/<!--[\s\S]*?-->/g, '')
    : ''
  const sanitized = htmlBody ? sanitizeEmailHtml(htmlBody) : ''
  if (!sanitized.trim()) {
    const body = typeof message.body === 'string' ? message.body : ''
    const short = trimQuotedText(body)
    return {
      htmlFailed: Boolean(htmlBody),
      full: { text: body },
      short: short.trimmed ? { text: short.text } : null,
    }
  }

  let root
  try {
    root = new DOMParser()
      .parseFromString(`<!doctype html><body>${sanitized}</body>`, 'text/html')
      .body
  } catch {
    root = null
  }
  const full = emailView(sanitized, root)
  if (!root) return { htmlFailed: false, full, short: null }

  const copy = root.cloneNode(true)
  let short = null
  if (trimQuotedHtml(copy)) {
    const trimmedHtml = sanitizeEmailHtml(copy.innerHTML)
    if (trimmedHtml.trim()) short = emailView(trimmedHtml, copy)
  }
  return { htmlFailed: false, full, short }
}

function EmailFrame({ html, title }) {
  const srcDoc = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; font-src data:; style-src \'unsafe-inline\'; object-src \'none\'; form-action \'none\'; base-uri \'none\'; connect-src \'none\'; script-src \'none\'; frame-src \'none\'">',
    '<style>html{color-scheme:light}body{margin:12px;max-width:100%;overflow-wrap:anywhere;font-family:Arial,sans-serif}img{max-width:100%;height:auto}table{max-width:100%;border-collapse:collapse}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style>',
    `</head><body>${html}</body></html>`,
  ].join('')

  return (
    <iframe
      className="adm-frame"
      loading="lazy"
      referrerPolicy="no-referrer"
      sandbox="allow-popups"
      srcDoc={srcDoc}
      title={title}
    />
  )
}

// A received email: by default only what the sender newly wrote, with the
// full email (quoted earlier emails included) one click away.
function EmailBody({ message, title }) {
  const email = useMemo(() => readEmail(message), [message])
  const [showFull, setShowFull] = useState(false)
  const view = showFull || !email.short ? email.full : email.short

  return (
    <div className="adm-email">
      {email.htmlFailed && (
        <p className="adm-fnote">
          The formatted email view is unavailable; showing plain text.
        </p>
      )}
      {view.text !== undefined
        ? <p className="adm-body">{view.text}</p>
        : <EmailFrame html={view.html} title={title} />}
      {view.remoteImages && (
        <p className="adm-fnote">Remote images are blocked for privacy.</p>
      )}
      {email.short && (
        <button
          aria-expanded={showFull}
          className="adm-quoted"
          onClick={() => setShowFull((value) => !value)}
          type="button"
        >
          {showFull ? 'Show only the new message' : 'Show full email'}
        </button>
      )}
    </div>
  )
}

function waitForGmailOAuthResult(popup, callbackOrigin) {
  return new Promise((resolve) => {
    let settled = false
    let closePoll
    let timeout
    const finish = (result) => {
      if (settled) return
      settled = true
      window.removeEventListener('message', handleMessage)
      window.clearInterval(closePoll)
      window.clearTimeout(timeout)
      resolve(result)
    }
    const handleMessage = (event) => {
      if (isGmailOAuthCallbackMessage(event, popup, callbackOrigin)) {
        finish({ success: event.data.success })
      }
    }

    window.addEventListener('message', handleMessage)
    closePoll = window.setInterval(() => {
      if (popup.closed) finish({ closed: true })
    }, 300)
    timeout = window.setTimeout(() => finish({ timedOut: true }), 5 * 60 * 1000)
  })
}

function getMessageAuthor(
  message,
  assignees,
  currentUserId,
  isInternalNote,
  currentUserName,
  inquiry = null,
) {
  if (message.sender_id === currentUserId) {
    return currentUserName || 'You'
  }

  const staffName = assignees.find(
    (assignee) => assignee.id === message.sender_id,
  )?.full_name
  if (staffName) return staffName
  // A customer email from the address on the inquiry: show the customer's
  // name instead of the address.
  if (
    inquiry &&
    message.message_type === 'inbound' &&
    typeof message.sender_email === 'string' &&
    typeof inquiry.email === 'string' &&
    message.sender_email.trim().toLowerCase() ===
      inquiry.email.trim().toLowerCase()
  ) {
    return inquiry.name || message.sender_email
  }
  return message.sender_email ??
    (isInternalNote ? 'Staff member' : 'Customer')
}

function InternalNoteEntry({ message, author }) {
  const [isExpanded, setIsExpanded] = useState(false)
  const bodyId = useId()
  const isLong = message.body.length > 500 ||
    message.body.split(/\r?\n/).length > 6

  return (
    <li className="adm-note">
      <div className="adm-mh">
        <b>{author}</b>
        <time dateTime={message.created_at}>
          {formatInquiryDateTime(message.created_at)}
        </time>
      </div>
      <p
        className={`adm-body ${isLong && !isExpanded ? 'is-clamped' : ''}`}
        id={bodyId}
      >
        {message.body}
      </p>
      {isLong && (
        <button
          aria-controls={bodyId}
          aria-expanded={isExpanded}
          className="adm-link"
          onClick={() => setIsExpanded((expanded) => !expanded)}
          style={{ marginTop: '6px' }}
          type="button"
        >
          {isExpanded ? 'Show less' : 'See more'}
        </button>
      )}
    </li>
  )
}

function InquiryDetails({
  activities = [],
  assignees = [],
  confirmation = null,
  emailProvider = 'gmail',
  inquiry,
  messages,
  currentUserId,
  currentUserName,
  isAdmin = false,
  onBack,
  onAssignmentUpdated,
  onFollowUpUpdated,
  onNoteAdded,
  onRefresh,
  onStatusUpdated,
  request,
}) {
  const confirmationView = describeConfirmation(confirmation, emailProvider)
  const [noteBody, setNoteBody] = useState('')
  const [isSubmittingNote, setIsSubmittingNote] = useState(false)
  const [noteError, setNoteError] = useState('')
  const [isSavingStatus, setIsSavingStatus] = useState(false)
  const [statusError, setStatusError] = useState('')
  const [selectedAssigneeId, setSelectedAssigneeId] = useState(
    inquiry.assigned_to ?? '',
  )
  const [isUpdatingAssignment, setIsUpdatingAssignment] = useState(false)
  const [assignmentError, setAssignmentError] = useState('')
  const [followUpAt, setFollowUpAt] = useState(
    formatLocalDateTime(inquiry.follow_up_at),
  )
  const [followUpNote, setFollowUpNote] = useState(inquiry.follow_up_note ?? '')
  const [isEditingFollowUp, setIsEditingFollowUp] = useState(false)
  const [isSavingFollowUp, setIsSavingFollowUp] = useState(false)
  const [followUpError, setFollowUpError] = useState('')
  const [followUpNotice, setFollowUpNotice] = useState('')
  const [isConfirmingFollowUpRemoval, setIsConfirmingFollowUpRemoval] =
    useState(false)
  const [gmailMessages, setGmailMessages] = useState([])
  const [gmailNextPageToken, setGmailNextPageToken] = useState(null)
  const [isLoadingGmail, setIsLoadingGmail] = useState(false)
  const [gmailError, setGmailError] = useState('')
  const [gmailConnection, setGmailConnection] = useState(null)
  const [isLoadingGmailConnection, setIsLoadingGmailConnection] =
    useState(isAdmin)
  const [isConnectingGmail, setIsConnectingGmail] = useState(false)
  const [gmailConnectionError, setGmailConnectionError] = useState('')
  const [gmailConnectionNotice, setGmailConnectionNotice] = useState('')
  const [importingGmailMessageId, setImportingGmailMessageId] = useState('')
  const [downloadingAttachmentId, setDownloadingAttachmentId] = useState('')
  const [attachmentError, setAttachmentError] = useState('')
  const [replyBody, setReplyBody] = useState('')
  const [replyRequestId, setReplyRequestId] = useState('')
  const [replyTargetTouched, setReplyTargetTouched] = useState(false)
  const [selectedReplyTargetId, setSelectedReplyTargetId] = useState('')
  const [isSubmittingReply, setIsSubmittingReply] = useState(false)
  const [replyOutcomeUnknown, setReplyOutcomeUnknown] = useState(false)
  const [replyError, setReplyError] = useState('')
  const [replyNotice, setReplyNotice] = useState('')

  // Step 9: while inquiry email goes through Resend, the Gmail import is
  // retired (hidden here, refused by the backend); imported messages stay.
  const gmailImportOn = isAdmin && emailProvider !== 'resend'

  useEffect(() => {
    if (!gmailImportOn) return undefined

    let active = true
    loadGmailConnection(request)
      .then((connection) => {
        if (active) setGmailConnection(connection)
      })
      .catch((error) => {
        if (active) setGmailConnectionError(error.message)
      })
      .finally(() => {
        if (active) setIsLoadingGmailConnection(false)
      })

    return () => {
      active = false
    }
  }, [gmailImportOn, request])

  const handleRefreshGmailConnection = async () => {
    if (isLoadingGmailConnection) return
    setIsLoadingGmailConnection(true)
    setGmailConnectionError('')
    try {
      setGmailConnection(await loadGmailConnection(request))
    } catch (error) {
      setGmailConnectionError(error.message)
    } finally {
      setIsLoadingGmailConnection(false)
    }
  }

  // Reconnecting reuses the same authorization flow. The backend keeps the
  // existing connection until the new authorization has been saved.
  const handleConnectGmail = async ({ reconnect = false } = {}) => {
    if (isConnectingGmail || isLoadingGmail) return
    const unchanged = reconnect
      ? ' The existing Gmail connection was not changed.'
      : ''
    const popup = window.open(
      'about:blank',
      'braunwork-google-oauth',
      'popup,width=520,height=700',
    )
    if (!popup) {
      setGmailConnectionError(
        `Allow pop-ups to ${reconnect ? 'reconnect' : 'connect'} Gmail, then try again.`,
      )
      return
    }

    setIsConnectingGmail(true)
    setGmailConnectionError('')
    setGmailConnectionNotice('')
    if (reconnect) setGmailError('')
    try {
      const { authorizationUrl, callbackOrigin } =
        await startGmailOAuth(request)
      const oauthResult = waitForGmailOAuthResult(popup, callbackOrigin)
      popup.location.replace(authorizationUrl)
      popup.focus()

      const result = await oauthResult
      if (result.closed) {
        setGmailConnectionError(
          `The Google authorization window closed before ${reconnect ? 'reconnecting' : 'connecting'} Gmail.${unchanged}`,
        )
        return
      }
      if (result.timedOut) {
        setGmailConnectionError(`Google authorization timed out. Please try again.${unchanged}`)
        return
      }
      if (!result.success) {
        setGmailConnectionError(
          reconnect
            ? `Google authorization was cancelled or could not be completed.${unchanged}`
            : 'Google authorization was cancelled or could not be completed. No Gmail connection was made.',
        )
        return
      }

      const connection = await loadGmailConnection(request)
      if (!connection.connected) {
        setGmailConnection(connection)
        setGmailConnectionError(
          'Google authorization completed, but Gmail is not connected. Please try again.',
        )
        return
      }
      setGmailConnection(connection)
      setGmailMessages([])
      setGmailNextPageToken(null)
      setGmailConnectionNotice(
        `${reconnect ? 'Reconnected' : 'Connected'} to ${connection.mailboxEmail}.`,
      )
    } catch (error) {
      setGmailConnectionError(`${error.message}${unchanged}`)
    } finally {
      if (!popup.closed) popup.close()
      setIsConnectingGmail(false)
    }
  }

  const handleLoadGmailMessages = async (pageToken = null) => {
    if (isLoadingGmail) return
    if (!gmailConnection?.connected) {
      setGmailError('Connect Gmail before checking the inbox.')
      return
    }
    setIsLoadingGmail(true)
    setGmailError('')
    try {
      const result = await loadGmailMessages(request, pageToken)
      setGmailMessages((currentMessages) =>
        pageToken
          ? [...currentMessages, ...result.messages]
          : result.messages
      )
      setGmailNextPageToken(result.nextPageToken)
    } catch (error) {
      setGmailError(error.message)
    } finally {
      setIsLoadingGmail(false)
    }
  }

  const handleImportGmailMessage = async (message) => {
    if (importingGmailMessageId) return
    setImportingGmailMessageId(message.gmailMessageId)
    setGmailError('')
    try {
      await importGmailMessage(request, message.gmailMessageId, inquiry.id)
      setGmailMessages((currentMessages) =>
        currentMessages.map((currentMessage) =>
          currentMessage.gmailMessageId === message.gmailMessageId
            ? { ...currentMessage, importedToInquiryId: inquiry.id }
            : currentMessage
        )
      )
      await onRefresh()
    } catch (error) {
      setGmailError(error.message)
    } finally {
      setImportingGmailMessageId('')
    }
  }

  const handleDownloadAttachment = async (attachment) => {
    if (downloadingAttachmentId) return
    setDownloadingAttachmentId(attachment.id)
    setAttachmentError('')
    try {
      const blob = await downloadInquiryAttachment(
        request,
        inquiry.id,
        attachment.id,
      )
      const objectUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = attachment.file_name
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    } catch (error) {
      setAttachmentError(error.message)
    } finally {
      setDownloadingAttachmentId('')
    }
  }

  const handleSubmitNote = async (event) => {
    event.preventDefault()
    if (isSubmittingNote || !noteBody.trim()) return

    setIsSubmittingNote(true)
    setNoteError('')
    try {
      await submitInternalNote(request, inquiry.id, noteBody)
      setNoteBody('')
      await onNoteAdded()
    } catch (error) {
      setNoteError(error.message)
    } finally {
      setIsSubmittingNote(false)
    }
  }

  const handleSubmitReply = async (event) => {
    event.preventDefault()
    if (
      isSubmittingReply ||
      !replyBody.trim() ||
      replyBody.trim().length > 10000
    ) {
      return
    }

    const requestId = replyRequestId || createRequestId()
    setReplyRequestId(requestId)
    setIsSubmittingReply(true)
    setReplyError('')
    setReplyNotice('')
    try {
      await sendInquiryReply(request, inquiry.id, {
        body: replyBody,
        requestId,
        replyToMessageId: replyToMessageId || null,
      })
      setReplyBody('')
      setReplyRequestId('')
      setReplyOutcomeUnknown(false)
      setReplyNotice('Reply sent.')
      await onRefresh()
    } catch (error) {
      setReplyOutcomeUnknown(error.outcomeUnknown === true)
      setReplyError(error.message)
    } finally {
      setIsSubmittingReply(false)
    }
  }

  // Three states on the page (New, In progress, Closed). Choosing the state
  // the inquiry is already in saves nothing, so Waiting and Archived stay as
  // stored until someone picks a different state.
  const handleChooseState = async (stateKey) => {
    const nextStatus = inquiryStatusForState(inquiry.status, stateKey)
    if (isSavingStatus || !nextStatus) return

    setIsSavingStatus(true)
    setStatusError('')
    try {
      const updatedInquiry = await updateInquiryStatus(
        request,
        inquiry.id,
        nextStatus,
      )
      onStatusUpdated(updatedInquiry)
    } catch (error) {
      setStatusError(error.message)
    } finally {
      setIsSavingStatus(false)
    }
  }

  const handleAssignment = async (event) => {
    event.preventDefault()
    const assignedTo = selectedAssigneeId || null
    const expectedAssignedTo = inquiry.assigned_to ?? null
    if (isUpdatingAssignment || assignedTo === expectedAssignedTo) return

    setIsUpdatingAssignment(true)
    setAssignmentError('')
    try {
      const updatedInquiry = await updateInquiryAssignment(
        request,
        inquiry.id,
        assignedTo,
        expectedAssignedTo,
      )
      await onAssignmentUpdated(updatedInquiry)
    } catch (error) {
      setAssignmentError(error.message)
    } finally {
      setIsUpdatingAssignment(false)
    }
  }

  const openFollowUpForm = () => {
    setFollowUpAt(formatLocalDateTime(inquiry.follow_up_at))
    setFollowUpNote(inquiry.follow_up_note ?? '')
    setFollowUpError('')
    setFollowUpNotice('')
    setIsEditingFollowUp(true)
  }

  const handleSaveFollowUp = async (event) => {
    event.preventDefault()
    if (isSavingFollowUp || !followUpAt || !followUpNote.trim()) return

    setIsSavingFollowUp(true)
    setFollowUpError('')
    setFollowUpNotice('')
    try {
      const updatedInquiry = await updateInquiryFollowUp(
        request,
        inquiry.id,
        new Date(followUpAt).toISOString(),
        followUpNote.trim(),
      )
      await onFollowUpUpdated(updatedInquiry)
      setIsEditingFollowUp(false)
      setFollowUpNotice('Follow-up saved.')
    } catch (error) {
      setFollowUpError(error.message)
    } finally {
      setIsSavingFollowUp(false)
    }
  }

  const handleClearFollowUp = async () => {
    if (isSavingFollowUp) return

    setIsSavingFollowUp(true)
    setFollowUpError('')
    setFollowUpNotice('')
    try {
      const updatedInquiry = await updateInquiryFollowUp(
        request,
        inquiry.id,
        null,
        null,
      )
      await onFollowUpUpdated(updatedInquiry)
      setFollowUpAt('')
      setFollowUpNote('')
      setIsEditingFollowUp(false)
      setIsConfirmingFollowUpRemoval(false)
      setFollowUpNotice('Follow-up removed.')
    } catch (error) {
      setFollowUpError(error.message)
    } finally {
      setIsSavingFollowUp(false)
    }
  }

  const openFollowUpRemovalConfirmation = () => {
    setFollowUpError('')
    setFollowUpNotice('')
    setIsConfirmingFollowUpRemoval(true)
  }

  const cancelFollowUpRemoval = () => {
    if (isSavingFollowUp) return
    setIsConfirmingFollowUpRemoval(false)
    setFollowUpError('')
  }

  const activeAssignee = assignees.find(
    (assignee) => assignee.id === inquiry.assigned_to,
  )
  const internalNotes = messages.filter(
    (message) => message.message_type === 'internal_note',
  )
  const conversationMessages = messages.filter(
    (message) => message.message_type !== 'internal_note',
  )
  // Customer emails a reply can answer: imported Gmail messages, and with
  // Resend every customer email on the inquiry (the backend checks again).
  const gmailReplyTargets = conversationMessages.filter(
    (message) =>
      message.message_type === 'inbound' &&
      (emailProvider === 'resend'
        ? message.sender_id == null && typeof message.sender_email === 'string'
        : typeof message.gmail_message_id === 'string' &&
          typeof message.gmail_thread_id === 'string'),
  )
  const latestGmailReplyTarget = [...gmailReplyTargets].reverse()[0]
  const replyToMessageId = replyTargetTouched
    ? selectedReplyTargetId
    : latestGmailReplyTarget?.id ?? ''
  const attachments = conversationMessages.flatMap((message) =>
    (message.attachments ?? []).map((attachment) => ({
      ...attachment,
      message,
    }))
  )
  const selectedReplyTarget = gmailReplyTargets.find(
    (message) => message.id === replyToMessageId,
  )

  const assigneeName = inquiry.assigned_to
    ? activeAssignee?.full_name ?? inquiry.assigned_to_name ?? 'Assigned'
    : 'Unassigned'
  const currentState = inquiryStateOf(inquiry.status)

  return (
    <section aria-labelledby="inquiry-details-heading" className="adm-inq">
      <button
        className="adm-back"
        onClick={onBack}
        type="button"
      >
        <Icon name="arrowLeft" />
        Inquiries
      </button>

      <header className="adm-ihead">
        <p className="nm">{inquiry.name}</p>
        <h1 id="inquiry-details-heading">{inquiry.subject}</h1>
        <div className="adm-meta">
          <InquiryStateBadge status={inquiry.status} />
          {inquiry.category && <span className="adm-cat">{inquiry.category}</span>}
          <span className="m">
            <time dateTime={inquiry.created_at}>
              {formatInquiryDateTime(inquiry.created_at)}
            </time>
          </span>
          <span className={`m ${inquiry.assigned_to ? '' : 'is-none'}`}>
            {assigneeName}
          </span>
        </div>
      </header>

      <div className="adm-dg">
        <div className="min-w-0">
          <section aria-labelledby="inquiry-conversation-heading" className="adm-conv">
            <h2 className="adm-conv-h" id="inquiry-conversation-heading">
              Conversation
              <small>{conversationMessages.length + 1}</small>
            </h2>
            <ol className="adm-msgs">
              <li className="adm-msg is-orig">
                <div className="adm-mh">
                  <b>{inquiry.name}</b>
                  <span className="ty">Website form</span>
                  <time dateTime={inquiry.created_at}>
                    {formatInquiryDateTime(inquiry.created_at)}
                  </time>
                </div>
                <p className="adm-body">{inquiry.message}</p>
              </li>
              {conversationMessages.map((message, index) => {
                const isOutbound = message.message_type === 'outbound'
                const author = getMessageAuthor(
                  message,
                  assignees,
                  currentUserId,
                  false,
                  currentUserName,
                  inquiry,
                )
                const messageDate = message.received_at ?? message.created_at
                const earlierSubjects = [
                  inquiry.subject,
                  confirmationSubject,
                  ...conversationMessages
                    .slice(0, index)
                    .map((earlier) => earlier.subject),
                ]
                const delivery = describeDelivery(message)
                return (
                  <li
                    className={`adm-msg ${isOutbound ? 'is-out' : ''}`}
                    key={message.id}
                  >
                    <div className="adm-mh">
                      <b>{author}</b>
                      {isOutbound && <span className="ty">Braunwork</span>}
                      <time dateTime={messageDate}>
                        {formatInquiryDateTime(messageDate)}
                      </time>
                    </div>
                    {subjectWorthShowing(message.subject, earlierSubjects) && (
                      <p className="subj">{message.subject}</p>
                    )}
                    {message.message_type === 'inbound'
                      ? (
                          <EmailBody
                            message={message}
                            title={`Email from ${author}`}
                          />
                        )
                      : <p className="adm-body">{message.body}</p>}
                    {delivery && (
                      <p className={`adm-dlv is-${delivery.status}`} title={delivery.detail}>
                        <Icon name="send" />
                        {delivery.label}
                        <span className="sr-only">: {delivery.detail}</span>
                      </p>
                    )}
                    {message.attachments?.length > 0 && (
                      <a className="adm-attn" href="#inquiry-attachments">
                        <Icon name="clip" />
                        {message.attachments.length}{' '}
                        {message.attachments.length === 1
                          ? 'attachment'
                          : 'attachments'}
                      </a>
                    )}
                  </li>
                )
              })}
            </ol>

            <form className="adm-reply" onSubmit={handleSubmitReply}>
              <label className="sr-only" htmlFor="inquiry-reply-body">
                Reply to the customer
              </label>
              <textarea
                className="adm-textarea"
                disabled={isSubmittingReply || replyOutcomeUnknown}
                id="inquiry-reply-body"
                maxLength={10000}
                onChange={(event) => {
                  setReplyBody(event.target.value)
                  setReplyRequestId('')
                  setReplyError('')
                }}
                placeholder={`Reply to ${inquiry.name}…`}
                value={replyBody}
              />
              <div className="adm-reply-to">
                <label htmlFor="inquiry-reply-target">Answering</label>
                <select
                  className="adm-select"
                  disabled={isSubmittingReply || replyOutcomeUnknown}
                  id="inquiry-reply-target"
                  onChange={(event) => {
                    setReplyTargetTouched(true)
                    setSelectedReplyTargetId(event.target.value)
                    setReplyRequestId('')
                    setReplyError('')
                  }}
                  value={replyToMessageId}
                >
                  <option value="">A new email</option>
                  {gmailReplyTargets.map((message) => (
                    <option key={message.id} value={message.id}>
                      Their email of{' '}
                      {formatInquiryDateTime(message.received_at ?? message.created_at)}
                    </option>
                  ))}
                </select>
              </div>
              <p className="adm-help">
                {emailProvider === 'resend'
                  ? `To ${selectedReplyTarget?.sender_email ?? inquiry.email}, from the company address. Their answer comes back here.`
                  : `To ${selectedReplyTarget?.sender_email ?? inquiry.email}, from the connected Braunwork Gmail account.`}
              </p>
              <div className="adm-ff">
                {replyError ? (
                  <p className="err" role="alert" style={{ margin: 0 }}>
                    {replyError}
                  </p>
                ) : replyNotice ? (
                  <p className="ok" role="status" style={{ margin: 0 }}>
                    {replyNotice}
                  </p>
                ) : (
                  <span>
                    {replyBody.length > 0 ? `${replyBody.length}/10000` : ''}
                  </span>
                )}
                <button
                  className="adm-btn adm-btn-dark adm-btn-sm"
                  disabled={
                    isSubmittingReply ||
                    !replyBody.trim() ||
                    replyBody.trim().length > 10000
                  }
                  type="submit"
                >
                  <Icon name="send" />
                  {isSubmittingReply
                    ? replyOutcomeUnknown
                      ? 'Checking delivery…'
                      : 'Sending…'
                    : replyOutcomeUnknown
                      ? 'Check delivery status'
                      : 'Send reply'}
                </button>
              </div>
            </form>

            {gmailImportOn && (
              <section
                aria-label="Gmail import"
                className="adm-gmail"
              >
                <div className="top">
                  <div>
                    <h3>
                      <Icon name="mail" />
                      Import from Gmail
                      <span className="adm-tag is-admin">Admins</span>
                    </h3>
                    <p>
                      Choose a message and explicitly confirm this inquiry before
                      importing. Email HTML is isolated and sanitized.
                    </p>
                    {gmailConnection?.connected && (
                      <p>
                        Connected mailbox: {gmailConnection.mailboxEmail}
                      </p>
                    )}
                  </div>
                  {isLoadingGmailConnection ? (
                    <p aria-live="polite">
                      Checking Gmail connection…
                    </p>
                  ) : gmailConnectionError ? (
                    <button
                      className="adm-btn adm-btn-soft adm-btn-sm"
                      disabled={isLoadingGmailConnection}
                      onClick={handleRefreshGmailConnection}
                      type="button"
                    >
                      Retry connection check
                    </button>
                  ) : gmailConnection?.connected ? (
                    <div className="adm-gmail-actions">
                      <button
                        className="adm-btn adm-btn-soft adm-btn-sm"
                        disabled={isLoadingGmail || isConnectingGmail}
                        onClick={() => handleLoadGmailMessages()}
                        type="button"
                      >
                        {isLoadingGmail ? 'Checking…' : 'Check inbox'}
                      </button>
                      <button
                        className="adm-btn adm-btn-soft adm-btn-sm"
                        disabled={isLoadingGmail || isConnectingGmail}
                        onClick={() => handleConnectGmail({ reconnect: true })}
                        title="Sign in to Google again if Gmail stopped working. The current connection stays until the new one succeeds."
                        type="button"
                      >
                        {isConnectingGmail ? 'Reconnecting…' : 'Reconnect Gmail'}
                      </button>
                    </div>
                  ) : (
                    <button
                      className="adm-btn adm-btn-soft adm-btn-sm"
                      disabled={isConnectingGmail}
                      onClick={() => handleConnectGmail()}
                      type="button"
                    >
                      {isConnectingGmail ? 'Connecting…' : 'Connect Gmail'}
                    </button>
                  )}
                </div>
                {gmailConnectionError && (
                  <p className="adm-alert is-error" role="alert">
                    {gmailConnectionError}
                  </p>
                )}
                {gmailConnectionNotice && (
                  <p className="adm-alert is-info" role="status">
                    {gmailConnectionNotice}
                  </p>
                )}
                {gmailError && (
                  <p className="adm-alert is-error" role="alert">
                    {gmailError}
                  </p>
                )}
                {gmailMessages.length > 0 && (
                  <ol className="adm-gm-list">
                    {gmailMessages.map((gmailMessage) => (
                      <li key={gmailMessage.gmailMessageId}>
                        <div className="r1">
                          <b>{gmailMessage.subject || '(No subject)'}</b>
                          <time>{formatInquiryDateTime(gmailMessage.receivedAt)}</time>
                        </div>
                        <small style={{ display: 'block', overflowWrap: 'anywhere' }}>
                          From {gmailMessage.senderEmail}
                        </small>
                        {gmailMessage.ambiguous && (
                          <p className="warn">
                            Multiple inquiries may match. Select the destination
                            explicitly; this suggestion will not assign the message.
                          </p>
                        )}
                        {gmailMessage.candidates.length > 0 && (
                          <ul className="cands">
                            {gmailMessage.candidates.map((candidate) => (
                              <li key={candidate.id}>
                                Possible match: {candidate.name || candidate.subject ||
                                  'Inquiry'} ({candidate.reasons.join(', ')})
                              </li>
                            ))}
                          </ul>
                        )}
                        {gmailMessage.importedToInquiryId ? (
                          <p className="adm-help">
                            Already imported to an inquiry.
                          </p>
                        ) : (
                          <button
                            className="adm-link"
                            disabled={Boolean(importingGmailMessageId)}
                            onClick={() => handleImportGmailMessage(gmailMessage)}
                            style={{ marginTop: '8px' }}
                            type="button"
                          >
                            {importingGmailMessageId === gmailMessage.gmailMessageId
                              ? 'Importing…'
                              : `Import into ${inquiry.subject || 'this inquiry'}`}
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
                {gmailNextPageToken && (
                  <button
                    className="adm-link"
                    disabled={isLoadingGmail}
                    onClick={() => handleLoadGmailMessages(gmailNextPageToken)}
                    style={{ marginTop: '12px' }}
                    type="button"
                  >
                    Load more messages
                  </button>
                )}
              </section>
            )}
          </section>

          <section aria-labelledby="inquiry-notes-heading" className="adm-notes-sect">
            <h2 className="adm-conv-h" id="inquiry-notes-heading">
              <Icon name="lock" />
              Internal notes
              <small>{internalNotes.length > 0 ? internalNotes.length : ''}</small>
            </h2>
            <p className="adm-private">
              Private to your team; never sent to the customer.
            </p>
            {internalNotes.length > 0 && (
              <ol className="adm-notes">
                {internalNotes.map((message) => (
                  <InternalNoteEntry
                    author={getMessageAuthor(
                      message,
                      assignees,
                      currentUserId,
                      true,
                      currentUserName,
                    )}
                    key={message.id}
                    message={message}
                  />
                ))}
              </ol>
            )}
            <form
              className="adm-add"
              onSubmit={handleSubmitNote}
            >
              <label className="sr-only" htmlFor="inquiry-internal-note">
                Add an internal note
              </label>
              <textarea
                className="adm-textarea is-short"
                disabled={isSubmittingNote}
                id="inquiry-internal-note"
                maxLength={10000}
                onChange={(event) => {
                  setNoteBody(event.target.value)
                  setNoteError('')
                }}
                placeholder="Add a note for the team…"
                value={noteBody}
              />
              {(noteBody.trim() || noteError) && (
                <div className="adm-ff">
                  {noteError ? (
                    <p className="err" role="alert" style={{ margin: 0 }}>
                      {noteError}
                    </p>
                  ) : (
                    <span>
                      {noteBody.length}/10000
                    </span>
                  )}
                  <button
                    className="adm-btn adm-btn-soft adm-btn-sm"
                    disabled={isSubmittingNote || !noteBody.trim()}
                    type="submit"
                  >
                    {isSubmittingNote ? 'Saving…' : 'Add note'}
                  </button>
                </div>
              )}
            </form>
          </section>

          {(attachments.length > 0 || attachmentError) && (
            <section
              aria-labelledby="inquiry-attachments-heading"
              className="adm-files-sect"
              id="inquiry-attachments"
            >
              <h2 className="adm-conv-h" id="inquiry-attachments-heading">
                <Icon name="clip" />
                Attachments
                <small>{attachments.length}</small>
              </h2>
              {attachmentError && (
                <p className="adm-alert is-error" role="alert" style={{ marginTop: 0, marginBottom: '12px' }}>
                  {attachmentError}
                </p>
              )}
              <ul className="adm-files">
                {attachments.map(({ message, ...attachment }) => (
                  <li key={attachment.id}>
                    <span className="fi"><Icon name="file" /></span>
                    <div className="txt">
                      <b>{attachment.file_name}</b>
                      <small>
                        {formatInquiryDateTime(
                          message.received_at ?? message.created_at,
                        )}
                      </small>
                    </div>
                    <button
                      className="adm-link"
                      disabled={Boolean(downloadingAttachmentId)}
                      onClick={() => handleDownloadAttachment(attachment)}
                      type="button"
                    >
                      {downloadingAttachmentId === attachment.id
                        ? 'Downloading…'
                        : 'Download'}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <CollapsibleSection count={activities.length} title="History">
            {activities.length === 0 ? (
              <p className="adm-help" style={{ marginTop: 0 }}>
                No status, assignment, or reminder changes yet.
              </p>
            ) : (
              <ol className="adm-acts">
                {activities.map((activity) => (
                  <li key={activity.id}>
                    <div className="r1">
                      <b>{formatActivityTitle(activity.activity_type)}</b>
                      <time dateTime={activity.created_at}>
                        {formatInquiryDateTime(activity.created_at)}
                      </time>
                    </div>
                    <p>
                      {activity.actor_name || 'System'} ·{' '}
                      {formatActivityValue(
                        activity,
                        activity.previous_value,
                        assignees,
                      )}{' '}
                      →{' '}
                      {formatActivityValue(
                        activity,
                        activity.new_value,
                        assignees,
                      )}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CollapsibleSection>
        </div>

        <aside className="adm-aside" aria-label="Inquiry actions">
          <div className="adm-side-block">
            <span className="adm-label" id="inquiry-state-label">Status</span>
            <div
              aria-labelledby="inquiry-state-label"
              className="adm-ist-pick"
              role="group"
            >
              {inquiryStates.map((state) => (
                <button
                  aria-pressed={currentState?.key === state.key}
                  data-inquiry-state={state.key}
                  disabled={isSavingStatus}
                  key={state.key}
                  onClick={() => handleChooseState(state.key)}
                  type="button"
                >
                  {state.label}
                </button>
              ))}
            </div>
            {statusError && (
              <p className="err" role="alert">
                {statusError}
              </p>
            )}
          </div>

          <form className="adm-side-block" onSubmit={handleAssignment}>
            <label className="adm-label" htmlFor="inquiry-assignee">
              Assigned to
            </label>
            <select
              className="adm-select"
              disabled={isUpdatingAssignment}
              id="inquiry-assignee"
              onChange={(event) => {
                setSelectedAssigneeId(event.target.value)
                setAssignmentError('')
              }}
              value={selectedAssigneeId}
            >
              <option value="">Unassigned</option>
              {inquiry.assigned_to && !activeAssignee && (
                <option value={inquiry.assigned_to}>
                  Current assignee unavailable
                </option>
              )}
              {assignees.map((assignee) => (
                <option key={assignee.id} value={assignee.id}>
                  {assignee.full_name}
                  {assignee.id === currentUserId ? ' (You)' : ''}
                </option>
              ))}
            </select>
            {(selectedAssigneeId || null) !==
              (inquiry.assigned_to ?? null) && (
              <button
                className="adm-btn adm-btn-soft adm-btn-sm"
                disabled={isUpdatingAssignment}
                type="submit"
              >
                {isUpdatingAssignment ? 'Saving…' : 'Save assignment'}
              </button>
            )}
            {assignmentError && (
              <div className="err" role="alert">
                <p style={{ margin: 0 }}>{assignmentError}</p>
                <button
                  className="adm-link"
                  onClick={onRefresh}
                  style={{ marginTop: '4px' }}
                  type="button"
                >
                  Refresh inquiry
                </button>
              </div>
            )}
          </form>

          <div className="adm-side-block adm-fup">
            <span className="adm-label">Reminder</span>
            {inquiry.follow_up_at && !isEditingFollowUp && (
              <div className="fu">
                <b>{formatInquiryDateTime(inquiry.follow_up_at)}</b>
                <p>{inquiry.follow_up_note}</p>
              </div>
            )}
            {!isEditingFollowUp && (
              <div className="b2">
                <button
                  className="adm-link"
                  onClick={openFollowUpForm}
                  type="button"
                >
                  {inquiry.follow_up_at ? 'Edit reminder' : 'Add reminder'}
                </button>
                {inquiry.follow_up_at && (
                  <button
                    className="adm-link is-quiet"
                    disabled={isSavingFollowUp}
                    onClick={openFollowUpRemovalConfirmation}
                    type="button"
                  >
                    Remove
                  </button>
                )}
              </div>
            )}

            {followUpNotice && (
              <p className="adm-alert is-success" role="status">
                {followUpNotice}
              </p>
            )}
            {followUpError &&
              !isEditingFollowUp &&
              !isConfirmingFollowUpRemoval && (
              <p className="adm-alert is-error" role="alert">
                {followUpError}
              </p>
            )}

            {isEditingFollowUp && (
              <form onSubmit={handleSaveFollowUp}>
                <label>
                  <span className="adm-label">Date and time</span>
                  <input
                    className="adm-input"
                    disabled={isSavingFollowUp}
                    onChange={(event) => setFollowUpAt(event.target.value)}
                    required
                    type="datetime-local"
                    value={followUpAt}
                  />
                </label>
                <label>
                  <span className="adm-label">Note</span>
                  <textarea
                    className="adm-textarea is-short"
                    disabled={isSavingFollowUp}
                    maxLength={500}
                    onChange={(event) => setFollowUpNote(event.target.value)}
                    placeholder="What to do then"
                    required
                    value={followUpNote}
                  />
                </label>
                {followUpError && (
                  <p className="adm-alert is-error" role="alert" style={{ marginTop: 0 }}>
                    {followUpError}
                  </p>
                )}
                <div className="b2" style={{ marginTop: 0 }}>
                  <button
                    className="adm-btn adm-btn-dark adm-btn-sm"
                    disabled={
                      isSavingFollowUp ||
                      !followUpAt ||
                      !followUpNote.trim() ||
                      followUpNote.trim().length > 500
                    }
                    type="submit"
                  >
                    {isSavingFollowUp ? 'Saving…' : 'Save reminder'}
                  </button>
                  <button
                    className="adm-btn adm-btn-text adm-btn-sm"
                    disabled={isSavingFollowUp}
                    onClick={() => {
                      setIsEditingFollowUp(false)
                      setFollowUpError('')
                    }}
                    type="button"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="adm-side-block">
            <span className="adm-label">Contact</span>
            <dl className="adm-kv">
              <div>
                <dt className="sr-only">Email</dt>
                <dd>
                  <a href={`mailto:${inquiry.email}`}>{inquiry.email}</a>
                </dd>
              </div>
              {inquiry.phone && (
                <div>
                  <dt className="sr-only">Phone</dt>
                  <dd>
                    <a href={`tel:${inquiry.phone}`}>{inquiry.phone}</a>
                  </dd>
                </div>
              )}
              <div>
                <dt>Confirmation email</dt>
                <dd>
                  {confirmationView.label}
                  {confirmationView.detail && (
                    <small>{confirmationView.detail}</small>
                  )}
                </dd>
              </div>
            </dl>
          </div>

          <InquiryCustomerCard inquiryId={inquiry.id} key={inquiry.id} request={request} />
        </aside>
      </div>
      <ConfirmationDialog
        cancelLabel="Keep reminder"
        confirmLabel="Remove reminder"
        description={`Remove the reminder for “${inquiry.subject}”?`}
        error={followUpError}
        isProcessing={isSavingFollowUp}
        onCancel={cancelFollowUpRemoval}
        onConfirm={handleClearFollowUp}
        open={isConfirmingFollowUpRemoval}
        processingLabel="Removing…"
        title="Remove the reminder?"
        warning="The date and note will be cleared. You can add a new reminder later."
      />
    </section>
  )
}

export default InquiryDetails
