import { useCallback, useEffect, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { formatInquiryDateTime, loadInquiryPage } from './inquiryList.js'
import { decideHeldEmail, holdReasonText, loadHeldEmails } from './receivedEmailsApi.js'

// Held received emails, for administrators, on the Inquiries list. Shows
// nothing unless the backend sends inquiry email through Resend. The email
// text is shown as plain text only (never as HTML).
function ReceivedEmailsPanel({ request }) {
  const [state, setState] = useState({ loading: true, enabled: false, emails: [], error: '' })
  const [busyId, setBusyId] = useState('')
  const [confirmRejectId, setConfirmRejectId] = useState('')
  const [chosen, setChosen] = useState({})
  const [inquiries, setInquiries] = useState(null)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')

  const load = useCallback(async () => {
    try {
      const result = await loadHeldEmails(request)
      setState({ loading: false, enabled: result.enabled, emails: result.emails, error: '' })
      if (result.enabled && result.emails.some((email) => !email.inquiryId)) {
        loadInquiryPage(request, 1, 50, { sort: 'newest' })
          .then((page) => setInquiries(page.inquiries))
          .catch(() => setInquiries([]))
      }
    } catch (error) {
      setState({ loading: false, enabled: true, emails: [], error: error.message })
    }
  }, [request])

  useEffect(() => {
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [load])

  // Nothing waiting and nothing to report: no box at all.
  if (
    state.loading ||
    !state.enabled ||
    (state.emails.length === 0 && !state.error && !notice && !actionError)
  ) {
    return null
  }

  const decide = async (email, decision) => {
    setBusyId(email.id)
    setActionError('')
    setNotice('')
    try {
      const inquiryId = decision === 'attach' && !email.inquiryId ? chosen[email.id] || null : null
      const result = await decideHeldEmail(request, email.id, { decision, inquiryId })
      if (decision === 'reject') {
        setNotice('Email rejected. It will be deleted after 30 days.')
      } else {
        const { stored, skipped, pending } = result.attachments
        const parts = ['Email attached to the inquiry.']
        if (stored) parts.push(`${stored} attachment${stored === 1 ? '' : 's'} saved.`)
        if (skipped) parts.push(`${skipped} attachment${skipped === 1 ? ' was' : 's were'} left out (type or size not allowed).`)
        if (pending) parts.push(`${pending} attachment${pending === 1 ? '' : 's'} could not be saved yet.`)
        setNotice(parts.join(' '))
      }
      setConfirmRejectId('')
      await load()
    } catch (error) {
      setActionError(error.message)
    } finally {
      setBusyId('')
    }
  }

  return (
    <section aria-labelledby="held-emails-heading" className="adm-card adm-held">
      <div className="adm-card-h">
        <h2 id="held-emails-heading">
          <Icon name="mail" /> Received emails to review
        </h2>
        <small>
          {state.emails.length === 0
            ? 'Nothing waiting.'
            : `${state.emails.length} waiting`}
        </small>
      </div>
      <div className="adm-held-body">
        <p className="adm-help">
          Emails from an unknown or unverified sender wait here. Attach each
          to its inquiry, or reject it.
        </p>
        {state.error && <p className="adm-alert is-error" role="alert">{state.error}</p>}
        {actionError && <p className="adm-alert is-error" role="alert">{actionError}</p>}
        {notice && <p className="adm-alert is-info" role="status">{notice}</p>}
        {state.emails.length > 0 && (
          <ol className="adm-held-list">
            {state.emails.map((email) => (
              <li key={email.id}>
                <div className="r1">
                  <b>{email.subject || '(No subject)'}</b>
                  <time dateTime={email.receivedAt ?? undefined}>{formatInquiryDateTime(email.receivedAt)}</time>
                </div>
                <small className="from">From {email.senderEmail}</small>
                <p className="why">{holdReasonText[email.holdReason] ?? 'Held for review.'}</p>
                <small className="auth">
                  Checks: SPF {email.auth.spf ?? 'unknown'} · DKIM {email.auth.dkim ?? 'unknown'} · DMARC {email.auth.dmarc ?? 'unknown'}
                </small>
                {email.attachments.length > 0 && (
                  <small className="atts">
                    <Icon name="clip" /> {email.attachments.map((a) => a.filename || 'attachment').join(', ')}
                  </small>
                )}
                <details>
                  <summary>Show the email text</summary>
                  <p className="adm-body">{email.textBody || '(This email has no plain-text part.)'}</p>
                </details>
                <div className="acts">
                  {email.inquiryId ? (
                    <button
                      className="adm-btn adm-btn-dark adm-btn-sm"
                      disabled={busyId !== ''}
                      onClick={() => decide(email, 'attach')}
                      type="button"
                    >
                      Attach to its inquiry
                    </button>
                  ) : (
                    <>
                      <label className="sr-only" htmlFor={`held-target-${email.id}`}>Inquiry to attach it to</label>
                      <select
                        className="adm-select"
                        disabled={busyId !== '' || inquiries === null}
                        id={`held-target-${email.id}`}
                        onChange={(event) => setChosen((current) => ({ ...current, [email.id]: event.target.value }))}
                        value={chosen[email.id] ?? ''}
                      >
                        <option value="">{inquiries === null ? 'Loading inquiries…' : 'Choose an inquiry…'}</option>
                        {(inquiries ?? []).map((inquiry) => (
                          <option key={inquiry.id} value={inquiry.id}>
                            {(inquiry.name || 'Inquiry')} · {inquiry.subject || '(no subject)'}
                          </option>
                        ))}
                      </select>
                      <button
                        className="adm-btn adm-btn-dark adm-btn-sm"
                        disabled={busyId !== '' || !chosen[email.id]}
                        onClick={() => decide(email, 'attach')}
                        type="button"
                      >
                        Attach
                      </button>
                    </>
                  )}
                  {confirmRejectId === email.id ? (
                    <>
                      <button
                        className="adm-btn adm-btn-soft adm-btn-sm"
                        disabled={busyId !== ''}
                        onClick={() => decide(email, 'reject')}
                        type="button"
                      >
                        Yes, reject
                      </button>
                      <button
                        className="adm-btn adm-btn-soft adm-btn-sm"
                        disabled={busyId !== ''}
                        onClick={() => setConfirmRejectId('')}
                        type="button"
                      >
                        Keep
                      </button>
                    </>
                  ) : (
                    <button
                      className="adm-btn adm-btn-soft adm-btn-sm"
                      disabled={busyId !== ''}
                      onClick={() => setConfirmRejectId(email.id)}
                      type="button"
                    >
                      Reject
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}

export default ReceivedEmailsPanel
