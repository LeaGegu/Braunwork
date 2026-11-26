import { useEffect, useId, useState } from 'react'
import DOMPurify from 'dompurify'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import {
  describeConfirmation,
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
  title,
}) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded)
  const contentId = useId()

  return (
    <section
      className={`border-b border-[var(--line)] py-4 sm:py-5 ${
        emphasized ? 'border-l-4 border-l-[var(--taupe)] pl-4 sm:pl-5' : ''
      }`}
    >
      <h2>
        <button
          aria-controls={contentId}
          aria-expanded={isExpanded}
          className="flex min-h-10 w-full items-center justify-between gap-4 text-left"
          onClick={() => setIsExpanded((expanded) => !expanded)}
          type="button"
        >
          <span className="text-sm font-semibold">{title}</span>
          <span className="flex shrink-0 items-center gap-3 text-xs text-[var(--muted)]">
            {count !== undefined && <span>{count}</span>}
            <span aria-hidden="true">{isExpanded ? '−' : '+'}</span>
          </span>
        </button>
      </h2>
      <div className="pt-3" hidden={!isExpanded} id={contentId}>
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
          <p className="mt-2 text-xs text-[var(--muted)]">
            The formatted email view is unavailable; showing plain text.
          </p>
        )}
        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">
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
        className="mt-3 min-h-56 w-full rounded-lg border border-[var(--line)] bg-white"
        loading="lazy"
        referrerPolicy="no-referrer"
        sandbox="allow-popups"
        srcDoc={srcDoc}
        style={{ height: '28rem' }}
        title={`Email from ${message.sender_email || 'customer'}`}
      />
      <p className="mt-2 text-xs text-[var(--muted)]">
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
    <li className="rounded-xl border border-[var(--line)] border-l-4 border-l-[var(--taupe)] bg-[var(--panel)] p-4 sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-words text-sm font-semibold">{author}</span>
          <span className="rounded-full bg-[var(--panel-strong)] px-2.5 py-1 text-[0.68rem] font-medium text-[var(--brown)]">
            Internal note
          </span>
        </div>
        <time
          className="text-xs text-[var(--muted)] sm:text-right"
          dateTime={message.created_at}
        >
          {formatInquiryDateTime(message.created_at)}
        </time>
      </div>
      <p
        className={`mt-3 whitespace-pre-wrap text-sm leading-7 [overflow-wrap:anywhere] ${
          isLong && !isExpanded ? 'line-clamp-6' : ''
        }`}
        id={bodyId}
      >
        {message.body}
      </p>
      {isLong && (
        <button
          aria-controls={bodyId}
          aria-expanded={isExpanded}
          className="mt-2 text-sm font-medium text-[var(--brown)] underline underline-offset-4 hover:text-[var(--charcoal)]"
          onClick={() => setIsExpanded((expanded) => !expanded)}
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
  const confirmationView = describeConfirmation(confirmation)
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

  useEffect(() => {
    if (!isAdmin) return undefined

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
  }, [isAdmin, request])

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

  const handleConnectGmail = async () => {
    if (isConnectingGmail) return
    const popup = window.open(
      'about:blank',
      'braunwork-google-oauth',
      'popup,width=520,height=700',
    )
    if (!popup) {
      setGmailConnectionError('Allow pop-ups to connect Gmail, then try again.')
      return
    }

    setIsConnectingGmail(true)
    setGmailConnectionError('')
    setGmailConnectionNotice('')
    try {
      const { authorizationUrl, callbackOrigin } =
        await startGmailOAuth(request)
      const oauthResult = waitForGmailOAuthResult(popup, callbackOrigin)
      popup.location.replace(authorizationUrl)
      popup.focus()

      const result = await oauthResult
      if (result.closed) {
        setGmailConnectionError(
          'The Google authorization window closed before connecting Gmail.',
        )
        return
      }
      if (result.timedOut) {
        setGmailConnectionError('Google authorization timed out. Please try again.')
        return
      }
      if (!result.success) {
        setGmailConnectionError(
          'Google authorization was cancelled or could not be completed. No Gmail connection was made.',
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
      setGmailConnectionNotice(`Connected to ${connection.mailboxEmail}.`)
    } catch (error) {
      setGmailConnectionError(error.message)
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
  const gmailReplyTargets = conversationMessages.filter(
    (message) =>
      message.message_type === 'inbound' &&
      typeof message.gmail_message_id === 'string' &&
      typeof message.gmail_thread_id === 'string',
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

  return (
    <section aria-labelledby="inquiry-details-heading" className="mt-4">
      <button
        className="mb-5 inline-flex min-h-10 items-center text-sm font-medium text-[var(--brown)] hover:text-[var(--charcoal)]"
        onClick={onBack}
        type="button"
      >
        <span aria-hidden="true" className="mr-2">←</span>
        Back to inquiries
      </button>

      <div className="border-y border-[var(--line)] py-5 sm:py-6">
        <p className="text-sm text-[var(--muted)]">{inquiry.name}</p>
        <h1
          className="mt-1 break-words text-2xl font-semibold tracking-tight sm:text-3xl"
          id="inquiry-details-heading"
        >
          {inquiry.subject}
        </h1>
      </div>

      <div className="grid gap-8 py-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-10">
        <div className="min-w-0">
          <CollapsibleSection title="Customer Information">
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-[var(--muted)]">Customer</dt>
                <dd className="mt-1 break-words text-sm font-medium">
                  {inquiry.name}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--muted)]">Email</dt>
                <dd className="mt-1 break-all text-sm">
                  <a
                    className="underline decoration-[var(--taupe)] underline-offset-2"
                    href={`mailto:${inquiry.email}`}
                  >
                    {inquiry.email}
                  </a>
                </dd>
              </div>
              {inquiry.phone && (
                <div>
                  <dt className="text-xs text-[var(--muted)]">Phone</dt>
                  <dd className="mt-1 text-sm">
                    <a
                      className="underline decoration-[var(--taupe)] underline-offset-2"
                      href={`tel:${inquiry.phone}`}
                    >
                      {inquiry.phone}
                    </a>
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-[var(--muted)]">Category</dt>
                <dd className="mt-1 text-sm">{inquiry.category}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--muted)]">Received</dt>
                <dd className="mt-1 text-sm">
                  {formatInquiryDateTime(inquiry.created_at)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-[var(--muted)]">Customer confirmation email</dt>
                <dd className="mt-1 text-sm">
                  {confirmationView.label}
                  {confirmationView.detail && (
                    <span className="mt-1 block break-words text-xs text-[var(--muted)]">
                      {confirmationView.detail}
                    </span>
                  )}
                </dd>
              </div>
            </dl>
          </CollapsibleSection>

          <CollapsibleSection
            count={conversationMessages.length}
            defaultExpanded
            title="Customer Conversation"
          >
            <article className="border-b border-[var(--line)] pb-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold">Original inquiry</h3>
                <time
                  className="text-xs text-[var(--muted)]"
                  dateTime={inquiry.created_at}
                >
                  {formatInquiryDateTime(inquiry.created_at)}
                </time>
              </div>
              <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7">
                {inquiry.message}
              </p>
            </article>

            {conversationMessages.length === 0 ? (
              <p className="py-5 text-sm text-[var(--muted)]">
                No customer email messages have been imported yet.
              </p>
            ) : (
              <ol className="divide-y divide-[var(--line)]">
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
                    <li className="py-5" key={message.id}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-sm font-medium">{author}</span>
                          <span className="ml-2 text-xs text-[var(--muted)]">
                            {formatInquiryMessageType(message.message_type)}
                          </span>
                        </div>
                        <time
                          className="text-xs text-[var(--muted)]"
                          dateTime={messageDate}
                        >
                          {formatInquiryDateTime(messageDate)}
                        </time>
                      </div>
                      {message.subject && (
                        <p className="mt-2 break-words text-sm font-medium">
                          {message.subject}
                        </p>
                      )}
                      {message.message_type === 'inbound'
                        ? <SafeEmailBody message={message} />
                        : (
                          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">
                            {message.body}
                          </p>
                        )}
                      {message.attachments?.length > 0 && (
                        <p className="mt-2 text-xs text-[var(--muted)]">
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

            <form
              className="mt-5 border-t border-[var(--line)] pt-5"
              onSubmit={handleSubmitReply}
            >
              <h3 className="text-sm font-semibold">Reply to customer</h3>
              <label
                className="mt-3 block text-xs text-[var(--muted)]"
                htmlFor="inquiry-reply-target"
              >
                Reply to
              </label>
              <select
                className="mt-1 min-h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 text-sm"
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
              <p className="mt-2 break-words text-xs text-[var(--muted)]">
                To {selectedReplyTarget?.sender_email ?? inquiry.email} from the
                connected Braunwork Gmail account. Internal notes are never sent.
              </p>
              <label className="sr-only" htmlFor="inquiry-reply-body">
                Reply message
              </label>
              <textarea
                className="mt-3 min-h-32 w-full resize-y rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm leading-6 placeholder:text-[var(--muted)] [overflow-wrap:anywhere]"
                disabled={isSubmittingReply || replyOutcomeUnknown}
                id="inquiry-reply-body"
                maxLength={10000}
                onChange={(event) => {
                  setReplyBody(event.target.value)
                  setReplyRequestId('')
                  setReplyError('')
                }}
                placeholder="Write a customer-facing reply…"
                value={replyBody}
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                {replyError ? (
                  <p className="text-xs text-[var(--brown)]" role="alert">
                    {replyError}
                  </p>
                ) : replyNotice ? (
                  <p className="text-xs text-[var(--brown)]" role="status">
                    {replyNotice}
                  </p>
                ) : (
                  <span className="text-xs text-[var(--muted)]">
                    {replyBody.length}/10000
                  </span>
                )}
                <button
                  className="min-h-10 rounded-lg bg-[var(--charcoal)] px-4 text-xs font-medium text-white hover:bg-[var(--brown)] disabled:opacity-50"
                  disabled={
                    isSubmittingReply ||
                    !replyBody.trim() ||
                    replyBody.trim().length > 10000
                  }
                  type="submit"
                >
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
              <p className="mt-3 text-xs text-[var(--brown)]" role="alert">
                {attachmentError}
              </p>
            )}

            {isAdmin && (
              <section
                aria-label="Gmail import"
                className="mt-8 border-t border-[var(--line)] pt-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold">Import from Gmail</h3>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      Choose a message and explicitly confirm this inquiry before
                      importing. Email HTML is isolated and sanitized.
                    </p>
                    {gmailConnection?.connected && (
                      <p className="mt-2 break-all text-xs text-[var(--muted)]">
                        Connected mailbox: {gmailConnection.mailboxEmail}
                      </p>
                    )}
                  </div>
                  {isLoadingGmailConnection ? (
                    <p aria-live="polite" className="text-xs text-[var(--muted)]">
                      Checking Gmail connection…
                    </p>
                  ) : gmailConnectionError ? (
                    <button
                      className="min-h-9 border border-[var(--line)] px-3 text-xs font-medium disabled:opacity-60"
                      disabled={isLoadingGmailConnection}
                      onClick={handleRefreshGmailConnection}
                      type="button"
                    >
                      Retry connection check
                    </button>
                  ) : gmailConnection?.connected ? (
                    <button
                      className="min-h-9 border border-[var(--line)] px-3 text-xs font-medium disabled:opacity-60"
                      disabled={isLoadingGmail}
                      onClick={() => handleLoadGmailMessages()}
                      type="button"
                    >
                      {isLoadingGmail ? 'Checking…' : 'Check inbox'}
                    </button>
                  ) : (
                    <button
                      className="min-h-9 border border-[var(--line)] px-3 text-xs font-medium disabled:opacity-60"
                      disabled={isConnectingGmail}
                      onClick={handleConnectGmail}
                      type="button"
                    >
                      {isConnectingGmail ? 'Connecting…' : 'Connect Gmail'}
                    </button>
                  )}
                </div>
                {gmailConnectionError && (
                  <p className="mt-3 text-xs text-[var(--brown)]" role="alert">
                    {gmailConnectionError}
                  </p>
                )}
                {gmailConnectionNotice && (
                  <p className="mt-3 text-xs text-[var(--muted)]" role="status">
                    {gmailConnectionNotice}
                  </p>
                )}
                {gmailError && (
                  <p className="mt-3 text-xs text-[var(--brown)]" role="alert">
                    {gmailError}
                  </p>
                )}
                {gmailMessages.length > 0 && (
                  <ol className="mt-4 divide-y divide-[var(--line)]">
                    {gmailMessages.map((gmailMessage) => (
                      <li
                        className="py-4"
                        key={gmailMessage.gmailMessageId}
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="break-all text-sm font-medium">
                            {gmailMessage.subject || '(No subject)'}
                          </p>
                          <time className="text-xs text-[var(--muted)]">
                            {formatInquiryDateTime(gmailMessage.receivedAt)}
                          </time>
                        </div>
                        <p className="mt-1 break-all text-xs text-[var(--muted)]">
                          From {gmailMessage.senderEmail}
                        </p>
                        {gmailMessage.ambiguous && (
                          <p className="mt-2 text-xs text-[var(--brown)]">
                            Multiple inquiries may match. Select the destination
                            explicitly; this suggestion will not assign the message.
                          </p>
                        )}
                        {gmailMessage.candidates.length > 0 && (
                          <ul className="mt-2 space-y-1 text-xs text-[var(--muted)]">
                            {gmailMessage.candidates.map((candidate) => (
                              <li key={candidate.id}>
                                Possible match: {candidate.name || candidate.subject ||
                                  'Inquiry'} ({candidate.reasons.join(', ')})
                              </li>
                            ))}
                          </ul>
                        )}
                        {gmailMessage.importedToInquiryId ? (
                          <p className="mt-3 text-xs text-[var(--muted)]">
                            Already imported to an inquiry.
                          </p>
                        ) : (
                          <button
                            className="mt-3 text-xs font-medium text-[var(--brown)] underline underline-offset-2 disabled:opacity-60"
                            disabled={Boolean(importingGmailMessageId)}
                            onClick={() => handleImportGmailMessage(gmailMessage)}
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
                    className="mt-3 text-xs font-medium text-[var(--brown)] underline underline-offset-2 disabled:opacity-60"
                    disabled={isLoadingGmail}
                    onClick={() => handleLoadGmailMessages(gmailNextPageToken)}
                    type="button"
                  >
                    Load more messages
                  </button>
                )}
              </section>
            )}
          </CollapsibleSection>

          <CollapsibleSection
            count={inquiry.follow_up_at ? 1 : 0}
            title="Follow-ups"
          >
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
              <div>
                <h3 className="text-sm font-semibold">Scheduled follow-up</h3>
                {inquiry.follow_up_at ? (
                  <>
                    <p className="mt-2 text-sm">
                      {formatInquiryDateTime(inquiry.follow_up_at)}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--muted)] [overflow-wrap:anywhere]">
                      {inquiry.follow_up_note}
                    </p>
                  </>
                ) : (
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    No follow-up is scheduled.
                  </p>
                )}
              </div>
              {!isEditingFollowUp && (
                <div className="flex shrink-0 gap-2">
                  <button
                    className="min-h-10 border border-[var(--line)] px-3 text-xs font-medium hover:bg-[var(--bg-warm)]"
                    onClick={openFollowUpForm}
                    type="button"
                  >
                    {inquiry.follow_up_at ? 'Edit reminder' : 'Add reminder'}
                  </button>
                  {inquiry.follow_up_at && (
                    <button
                      className="min-h-10 px-2 text-xs text-[var(--muted)] hover:text-[var(--charcoal)] disabled:opacity-50"
                      disabled={isSavingFollowUp}
                      onClick={openFollowUpRemovalConfirmation}
                      type="button"
                    >
                      Remove
                    </button>
                  )}
                </div>
              )}
            </div>

            {followUpNotice && (
              <p className="mt-4 text-sm text-[var(--brown)]" role="status">
                {followUpNotice}
              </p>
            )}
            {followUpError &&
              !isEditingFollowUp &&
              !isConfirmingFollowUpRemoval && (
              <p className="mt-4 text-sm text-[var(--brown)]" role="alert">
                {followUpError}
              </p>
            )}

            {isEditingFollowUp && (
              <form className="mt-5 max-w-xl" onSubmit={handleSaveFollowUp}>
                <h3 className="text-sm font-semibold">
                  {inquiry.follow_up_at ? 'Edit reminder' : 'New reminder'}
                </h3>
                <label className="mt-4 block text-xs text-[var(--muted)]">
                  Date and time
                  <input
                    className="mt-1 min-h-11 w-full border border-[var(--line)] bg-[var(--panel)] px-3 text-sm text-[var(--charcoal)]"
                    disabled={isSavingFollowUp}
                    onChange={(event) => setFollowUpAt(event.target.value)}
                    required
                    type="datetime-local"
                    value={followUpAt}
                  />
                </label>
                <label className="mt-3 block text-xs text-[var(--muted)]">
                  Private reminder note
                  <textarea
                    className="mt-1 min-h-24 w-full border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--charcoal)]"
                    disabled={isSavingFollowUp}
                    maxLength={500}
                    onChange={(event) => setFollowUpNote(event.target.value)}
                    required
                    value={followUpNote}
                  />
                  <span className="mt-1 block text-right">
                    {followUpNote.length}/500
                  </span>
                </label>
                {followUpError && (
                  <p className="mt-3 text-sm text-[var(--brown)]" role="alert">
                    {followUpError}
                  </p>
                )}
                <div className="mt-4 flex gap-2">
                  <button
                    className="min-h-10 bg-[var(--charcoal)] px-4 text-xs font-medium text-white hover:bg-[var(--brown)] disabled:opacity-50"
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
                    className="min-h-10 px-3 text-xs text-[var(--muted)]"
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
          </CollapsibleSection>

          <CollapsibleSection count={activities.length} title="Activity History">
            {activities.length === 0 ? (
              <p className="py-3 text-sm text-[var(--muted)]">
                No status, assignment, or follow-up changes recorded.
              </p>
            ) : (
              <ol className="divide-y divide-[var(--line)]">
                {activities.map((activity) => (
                  <li className="py-4" key={activity.id}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-medium">
                        {formatActivityTitle(activity.activity_type)}
                      </p>
                      <time
                        className="text-xs text-[var(--muted)]"
                        dateTime={activity.created_at}
                      >
                        {formatInquiryDateTime(activity.created_at)}
                      </time>
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted)]">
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

          <CollapsibleSection
            count={internalNotes.length}
            emphasized
            title="Internal Notes"
          >
            <p className="text-xs text-[var(--muted)]">
              Private to your team; never sent to the customer.
            </p>
            {internalNotes.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--muted)]">
                No internal notes yet.
              </p>
            ) : (
              <ol className="mt-4 space-y-3">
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
              className="mt-5 border-t border-[var(--line)] pt-5"
              onSubmit={handleSubmitNote}
            >
              <label
                className="block text-sm font-medium"
                htmlFor="inquiry-internal-note"
              >
                Add an internal note
              </label>
              <textarea
                className="mt-3 min-h-24 w-full resize-y rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm leading-6 placeholder:text-[var(--muted)] [overflow-wrap:anywhere]"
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
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                {noteError ? (
                  <p className="text-xs text-[var(--brown)]" role="alert">
                    {noteError}
                  </p>
                ) : (
                  <span className="text-xs text-[var(--muted)]">
                    {noteBody.length}/10000
                  </span>
                )}
                <button
                  className="min-h-10 rounded-lg bg-[var(--charcoal)] px-4 text-xs font-medium text-white hover:bg-[var(--brown)] disabled:opacity-50"
                  disabled={isSubmittingNote || !noteBody.trim()}
                  type="submit"
                >
                  {isSubmittingNote ? 'Saving…' : 'Add note'}
                </button>
              </div>
            </form>
          </CollapsibleSection>

          <CollapsibleSection count={attachments.length} title="Attachments">
            {attachmentError && (
              <p className="mb-3 text-xs text-[var(--brown)]" role="alert">
                {attachmentError}
              </p>
            )}
            {attachments.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">
                No imported attachments.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--line)]">
                {attachments.map(({ message, ...attachment }) => (
                  <li
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                    key={attachment.id}
                  >
                    <div className="min-w-0">
                      <p className="break-all text-sm font-medium">
                        {attachment.file_name}
                      </p>
                      <p className="mt-1 text-xs text-[var(--muted)]">
                        {message.subject || message.sender_email || 'Customer email'}
                        {' · '}
                        {formatInquiryDateTime(
                          message.received_at ?? message.created_at,
                        )}
                      </p>
                    </div>
                    <button
                      className="min-h-9 shrink-0 text-xs font-medium text-[var(--brown)] underline underline-offset-2 disabled:opacity-60"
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
        </div>

        <aside className="border-t border-[var(--line)] pt-5 lg:border-l lg:border-t-0 lg:pl-7 lg:pt-0">
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
            Inquiry actions
          </h2>
          <div className="mt-4">
            <h3 className="text-xs text-[var(--muted)]">Status</h3>
            <form className="mt-2" onSubmit={handleSaveStatus}>
              <label className="sr-only" htmlFor="inquiry-status">Status</label>
              <select
                className="min-h-10 w-full border border-[var(--line)] bg-[var(--panel)] px-3 text-sm"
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
                  className="mt-2 min-h-10 w-full bg-[var(--charcoal)] px-3 text-xs font-medium text-white hover:bg-[var(--brown)] disabled:opacity-50"
                  disabled={isSavingStatus}
                  type="submit"
                >
                  {isSavingStatus ? 'Saving…' : 'Save status'}
                </button>
              )}
              {statusError && (
                <p className="mt-2 text-xs text-[var(--brown)]" role="alert">
                  {statusError}
                </p>
              )}
            </form>
          </div>

          <div className="mt-6 border-t border-[var(--line)] pt-5">
            <h3 className="text-xs text-[var(--muted)]">Assigned to</h3>
            <form className="mt-2" onSubmit={handleAssignment}>
              <label className="sr-only" htmlFor="inquiry-assignee">
                Assignee
              </label>
              <select
                className="min-h-10 w-full border border-[var(--line)] bg-[var(--panel)] px-3 text-sm"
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
                  className="mt-2 min-h-10 w-full border border-[var(--line)] px-3 text-xs font-medium hover:bg-[var(--bg-warm)] disabled:opacity-50"
                  disabled={isUpdatingAssignment}
                  type="submit"
                >
                  {isUpdatingAssignment ? 'Saving…' : 'Save assignment'}
                </button>
              )}
              {assignmentError && (
                <div className="mt-2 text-xs text-[var(--brown)]" role="alert">
                  <p>{assignmentError}</p>
                  <button
                    className="mt-1 underline"
                    onClick={onRefresh}
                    type="button"
                  >
                    Refresh inquiry
                  </button>
                </div>
              )}
            </form>
          </div>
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
