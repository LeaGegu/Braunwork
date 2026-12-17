import { useEffect, useId, useState } from 'react'
import DOMPurify from 'dompurify'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import Icon from '../components/Icon.jsx'
import { Avatar, StatusBadge } from './AdminUi.jsx'
import InquiryCustomerCard from './InquiryCustomerCard.jsx'
import {
  describeConfirmation,
  describeDelivery,
  downloadInquiryAttachment,
  formatInquiryDateTime,
  formatInquiryMessageType,
  formatInquiryStatus,
  importGmailMessage,
  inquiryStatuses,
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

function SafeEmailBody({ message }) {
  const htmlBody = typeof message.html_body === 'string'
    ? message.html_body.replace(/<!--[\s\S]*?-->/g, '')
    : ''
  let sanitizedHtml = ''
  if (htmlBody) {
    try {
      sanitizedHtml = DOMPurify.sanitize(htmlBody, {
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
      })
    } catch {
      sanitizedHtml = ''
    }
  }

  if (!sanitizedHtml.trim()) {
    return (
      <>
        {htmlBody && (
          <p className="adm-fnote">
            The formatted email view is unavailable; showing plain text.
          </p>
        )}
        <p className="adm-body">
          {message.body}
        </p>
      </>
    )
  }

  const srcDoc = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; font-src data:; style-src \'unsafe-inline\'; object-src \'none\'; form-action \'none\'; base-uri \'none\'; connect-src \'none\'; script-src \'none\'; frame-src \'none\'">',
    '<style>html{color-scheme:light}body{margin:12px;max-width:100%;overflow-wrap:anywhere;font-family:Arial,sans-serif}img{max-width:100%;height:auto}table{max-width:100%;border-collapse:collapse}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style>',
    `</head><body>${sanitizedHtml}</body></html>`,
  ].join('')

  return (
    <div>
      <iframe
        className="adm-frame"
        loading="lazy"
        referrerPolicy="no-referrer"
        sandbox="allow-popups"
        srcDoc={srcDoc}
        title={`Email from ${message.sender_email || 'customer'}`}
      />
      <p className="adm-fnote">
        Remote images are blocked for privacy.
      </p>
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
) {
  if (message.sender_id === currentUserId) {
    return currentUserName || 'You'
  }

  return assignees.find((assignee) => assignee.id === message.sender_id)
    ?.full_name ??
    message.sender_email ??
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
        <span className="adm-pill-n">
          Internal note
        </span>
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
  const [selectedStatus, setSelectedStatus] = useState(inquiry.status)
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

  const handleSaveStatus = async (event) => {
    event.preventDefault()
    if (isSavingStatus || selectedStatus === inquiry.status) return

    setIsSavingStatus(true)
    setStatusError('')
    try {
      const updatedInquiry = await updateInquiryStatus(
        request,
        inquiry.id,
        selectedStatus,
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

  return (
    <section aria-labelledby="inquiry-details-heading">
      <button
        className="adm-back"
        onClick={onBack}
        type="button"
      >
        <Icon name="arrowLeft" />
        Back to inquiries
      </button>

      <div className="adm-card adm-ihead">
        <Avatar name={inquiry.name} size="lg" tone="gold" />
        <div>
          <p className="nm">{inquiry.name}</p>
          <h1 id="inquiry-details-heading">{inquiry.subject}</h1>
          <div className="adm-meta">
            <StatusBadge status={inquiry.status} />
            {inquiry.category && <span className="adm-cat">{inquiry.category}</span>}
            <span className="m">
              <Icon name="calendar" />
              Received {formatInquiryDateTime(inquiry.created_at)}
            </span>
            <span className="m">
              <Icon name="staff" />
              {assigneeName}
            </span>
          </div>
        </div>
      </div>

      <div className="adm-dg">
        <div className="min-w-0">
          <CollapsibleSection
            count={conversationMessages.length}
            defaultExpanded
            icon="mail"
            title="Customer Conversation"
          >
            <article className="adm-orig">
              <div className="adm-mh">
                <b>Original inquiry</b>
                <time dateTime={inquiry.created_at}>
                  {formatInquiryDateTime(inquiry.created_at)}
                </time>
              </div>
              <p className="adm-body">{inquiry.message}</p>
            </article>

            {conversationMessages.length === 0 ? (
              <p className="adm-help" style={{ marginTop: '16px' }}>
                No customer email messages have been imported yet.
              </p>
            ) : (
              <ol className="adm-msgs">
                {conversationMessages.map((message) => {
                  const author = getMessageAuthor(
                    message,
                    assignees,
                    currentUserId,
                    false,
                    currentUserName,
                  )
                  const messageDate = message.received_at ?? message.created_at
                  return (
                    <li
                      className={`adm-msg ${message.message_type === 'outbound' ? 'is-out' : ''}`}
                      key={message.id}
                    >
                      <div className="adm-mh">
                        <Avatar
                          name={author}
                          size="sm"
                          tone={message.message_type === 'outbound' ? 'dark' : undefined}
                        />
                        <b>{author}</b>
                        <span className="ty">
                          {formatInquiryMessageType(message.message_type)}
                        </span>
                        <time dateTime={messageDate}>
                          {formatInquiryDateTime(messageDate)}
                        </time>
                      </div>
                      {message.subject && (
                        <p className="subj">{message.subject}</p>
                      )}
                      {message.message_type === 'inbound'
                        ? <SafeEmailBody message={message} />
                        : <p className="adm-body">{message.body}</p>}
                      {(() => {
                        const delivery = describeDelivery(message)
                        return delivery && (
                          <p className={`adm-dlv is-${delivery.status}`} title={delivery.detail}>
                            <Icon name="send" />
                            {delivery.label}
                            <span className="sr-only">: {delivery.detail}</span>
                          </p>
                        )
                      })()}
                      {message.attachments?.length > 0 && (
                        <p className="adm-attn">
                          <Icon name="clip" />
                          {message.attachments.length}{' '}
                          {message.attachments.length === 1
                            ? 'attachment'
                            : 'attachments'}{' '}
                          available in the Attachments section.
                        </p>
                      )}
                    </li>
                  )
                })}
              </ol>
            )}

            <form className="adm-reply" onSubmit={handleSubmitReply}>
              <h3><Icon name="send" />Reply to customer</h3>
              <label
                className="adm-label"
                htmlFor="inquiry-reply-target"
                style={{ marginTop: '14px' }}
              >
                Reply to
              </label>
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
                <option value="">Customer email (new conversation)</option>
                {gmailReplyTargets.map((message) => (
                  <option key={message.id} value={message.id}>
                    {message.subject || 'Imported customer email'} ·{' '}
                    {formatInquiryDateTime(message.received_at ?? message.created_at)}
                  </option>
                ))}
              </select>
              <p className="adm-help">
                {emailProvider === 'resend'
                  ? `To ${selectedReplyTarget?.sender_email ?? inquiry.email} from the Braunwork company address. The customer's answer comes back to this inquiry. Internal notes are never sent.`
                  : `To ${selectedReplyTarget?.sender_email ?? inquiry.email} from the connected Braunwork Gmail account. Internal notes are never sent.`}
              </p>
              <label className="sr-only" htmlFor="inquiry-reply-body">
                Reply message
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
                placeholder="Write a customer-facing reply…"
                style={{ marginTop: '10px', minHeight: '8rem' }}
                value={replyBody}
              />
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
                    {replyBody.length}/10000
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

            {attachmentError && (
              <p className="adm-alert is-error" role="alert">
                {attachmentError}
              </p>
            )}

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
          </CollapsibleSection>

          <CollapsibleSection
            count={internalNotes.length}
            defaultExpanded
            emphasized
            icon="lock"
            title="Internal Notes"
          >
            <p className="adm-private">
              Private to your team; never sent to the customer.
            </p>
            {internalNotes.length === 0 ? (
              <p className="adm-help" style={{ marginTop: '14px' }}>
                No internal notes yet.
              </p>
            ) : (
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
              <label htmlFor="inquiry-internal-note">
                Add an internal note
              </label>
              <textarea
                className="adm-textarea"
                disabled={isSubmittingNote}
                id="inquiry-internal-note"
                maxLength={10000}
                onChange={(event) => {
                  setNoteBody(event.target.value)
                  setNoteError('')
                }}
                placeholder="Write a note…"
                value={noteBody}
              />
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
                  className="adm-btn adm-btn-dark adm-btn-sm"
                  disabled={isSubmittingNote || !noteBody.trim()}
                  type="submit"
                >
                  <Icon name="plus" />
                  {isSubmittingNote ? 'Saving…' : 'Add note'}
                </button>
              </div>
            </form>
          </CollapsibleSection>

          <CollapsibleSection
            count={attachments.length}
            defaultExpanded={attachments.length > 0}
            icon="clip"
            title="Attachments"
          >
            {attachmentError && (
              <p className="adm-alert is-error" role="alert" style={{ marginTop: 0, marginBottom: '12px' }}>
                {attachmentError}
              </p>
            )}
            {attachments.length === 0 ? (
              <p className="adm-help" style={{ marginTop: 0 }}>
                No imported attachments.
              </p>
            ) : (
              <ul className="adm-files">
                {attachments.map(({ message, ...attachment }) => (
                  <li key={attachment.id}>
                    <span className="fi"><Icon name="file" /></span>
                    <div className="txt">
                      <b>{attachment.file_name}</b>
                      <small>
                        {message.subject || message.sender_email || 'Customer email'}
                        {' · '}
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
            )}
          </CollapsibleSection>

          <CollapsibleSection count={activities.length} icon="refresh" title="Activity History">
            {activities.length === 0 ? (
              <p className="adm-help" style={{ marginTop: 0 }}>
                No status, assignment, or follow-up changes recorded.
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
          <div className="adm-card">
            <h2>Inquiry actions</h2>
            <form onSubmit={handleSaveStatus}>
              <label className="adm-label" htmlFor="inquiry-status">Status</label>
              <select
                className="adm-select"
                disabled={isSavingStatus}
                id="inquiry-status"
                onChange={(event) => {
                  setSelectedStatus(event.target.value)
                  setStatusError('')
                }}
                value={selectedStatus}
              >
                {inquiryStatuses.map((status) => (
                  <option key={status} value={status}>
                    {formatInquiryStatus(status)}
                  </option>
                ))}
              </select>
              {selectedStatus !== inquiry.status && (
                <button
                  className="adm-btn adm-btn-dark adm-btn-sm"
                  disabled={isSavingStatus}
                  type="submit"
                >
                  {isSavingStatus ? 'Saving…' : 'Save status'}
                </button>
              )}
              {statusError && (
                <p className="err" role="alert">
                  {statusError}
                </p>
              )}
            </form>

            <div className="gap" />

            <form onSubmit={handleAssignment}>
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
          </div>

          <div className="adm-card adm-fup">
            <h2>
              Follow-ups
              <small>{inquiry.follow_up_at ? 1 : 0}</small>
            </h2>
            <span className="adm-label">Scheduled follow-up</span>
            {inquiry.follow_up_at ? (
              <>
                <b>{formatInquiryDateTime(inquiry.follow_up_at)}</b>
                <p>{inquiry.follow_up_note}</p>
              </>
            ) : (
              <p>No follow-up is scheduled.</p>
            )}
            {!isEditingFollowUp && (
              <div className="b2">
                <button
                  className="adm-btn adm-btn-soft adm-btn-sm"
                  onClick={openFollowUpForm}
                  type="button"
                >
                  {inquiry.follow_up_at ? 'Edit reminder' : 'Add reminder'}
                </button>
                {inquiry.follow_up_at && (
                  <button
                    className="adm-btn adm-btn-text adm-btn-sm"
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
                <h3 className="adm-label" style={{ margin: '4px 0 0' }}>
                  {inquiry.follow_up_at ? 'Edit reminder' : 'New reminder'}
                </h3>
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
                  <span className="adm-label">Private reminder note</span>
                  <textarea
                    className="adm-textarea"
                    disabled={isSavingFollowUp}
                    maxLength={500}
                    onChange={(event) => setFollowUpNote(event.target.value)}
                    required
                    value={followUpNote}
                  />
                </label>
                <span className="count">
                  {followUpNote.length}/500
                </span>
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

          <div className="adm-card">
            <h2>Customer Information</h2>
            <dl className="adm-kv">
              <div>
                <dt>Customer</dt>
                <dd>{inquiry.name}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>
                  <a href={`mailto:${inquiry.email}`}>{inquiry.email}</a>
                </dd>
              </div>
              {inquiry.phone && (
                <div>
                  <dt>Phone</dt>
                  <dd>
                    <a href={`tel:${inquiry.phone}`}>{inquiry.phone}</a>
                  </dd>
                </div>
              )}
              <div>
                <dt>Category</dt>
                <dd>{inquiry.category}</dd>
              </div>
              <div>
                <dt>Received</dt>
                <dd>{formatInquiryDateTime(inquiry.created_at)}</dd>
              </div>
              <div>
                <dt>Customer confirmation email</dt>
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
        cancelLabel="Keep follow-up"
        confirmLabel="Remove follow-up"
        description={`Remove the scheduled reminder for “${inquiry.subject}”?`}
        error={followUpError}
        isProcessing={isSavingFollowUp}
        onCancel={cancelFollowUpRemoval}
        onConfirm={handleClearFollowUp}
        open={isConfirmingFollowUpRemoval}
        processingLabel="Removing…"
        title="Remove scheduled follow-up?"
        warning="The scheduled date and private note will be cleared. You can add a new follow-up later."
      />
    </section>
  )
}

export default InquiryDetails
