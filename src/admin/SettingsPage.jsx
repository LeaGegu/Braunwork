import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/useAuth.js'
import AdminLayout from './AdminLayout.jsx'
import { PageHeader } from './AdminUi.jsx'
import StaffManagement from './StaffManagement.jsx'
import { activityLink, appendActivityPage, describeActivity, formatActivityTime } from './activityText.js'
import { loadGmailConnection } from './inquiryList.js'
import { loadActivity, loadSystemStatus } from './settingsApi.js'
import { customerEmailRows, featureRows, inquiryEmailRows, invitationRow, isResendEmail, videoRow } from './systemText.js'

// Settings (administrators only): Team (the staff accounts, unchanged from
// the former Staff Management page), Activity (who did what; read only)
// and System (what the backend knows about itself; read only).
const tabs = [
  { key: 'team', label: 'Team' },
  { key: 'activity', label: 'Activity' },
  { key: 'system', label: 'System' },
]

function ActivityTab() {
  const { request } = useAuth()
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const [entries, setEntries] = useState([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const generation = useRef(0)

  const load = useCallback(async (offset) => {
    const mine = ++generation.current
    setLoading(true)
    setError(null)
    try {
      const page = await loadActivity(request, { search, offset })
      if (mine !== generation.current) return
      setEntries((current) => (offset === 0 ? page.entries : appendActivityPage(current, page.entries)))
      setHasMore(page.has_more === true)
    } catch (failure) {
      if (mine !== generation.current) return
      setError({ code: failure.code, message: failure.message })
      if (offset === 0) setEntries([])
    } finally {
      if (mine === generation.current) setLoading(false)
    }
  }, [request, search])

  useEffect(() => {
    const timer = setTimeout(() => load(0), 0)
    return () => clearTimeout(timer)
  }, [load])

  if (error?.code === 'ACTIVITY_DISABLED') {
    return (
      <div className="adm-alert is-info" role="status">
        <b>Reading the activity history is switched off on this server.</b> This switch only hides the history here: it
        never stops the database from recording actions once the history is installed.
      </div>
    )
  }
  if (error?.code === 'ACTIVITY_NOT_INSTALLED') {
    return (
      <div className="adm-alert is-info" role="status">
        <b>The activity history is not installed on this database yet.</b> Nothing is recorded until it is.
      </div>
    )
  }

  return (
    <section aria-labelledby="activity-heading" className="adm-card adm-set-card">
      <div className="adm-set-head">
        <div>
          <h2 id="activity-heading">Activity</h2>
          <p className="adm-help">Who did what, newest first. Customers and projects are shown with their current name. Records cannot be changed or deleted.</p>
        </div>
        <form className="adm-set-search" onSubmit={(event) => { event.preventDefault(); setSearch(draft.trim()) }} role="search">
          <label className="adm-sr" htmlFor="activity-search">Search the activity history</label>
          <input className="adm-input" id="activity-search" maxLength={100} onChange={(event) => setDraft(event.target.value)}
            placeholder="Search by name, person or action" type="search" value={draft} />
          <button className="adm-btn adm-btn-soft" type="submit">Search</button>
          {search && <button className="adm-btn adm-btn-soft" onClick={() => { setDraft(''); setSearch('') }} type="button">Clear</button>}
        </form>
      </div>
      {error && (
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{error.message}</span>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => load(entries.length)} type="button">Try again</button>
        </div>
      )}
      {!loading && !error && entries.length === 0 && (
        <p className="adm-empty"><b>{search ? 'Nothing matches this search.' : 'Nothing has been recorded yet.'}</b></p>
      )}
      {entries.length > 0 && (
        <ol className="adm-set-list">
          {entries.map((entry) => {
            const said = describeActivity(entry)
            const link = activityLink(entry)
            return (
              <li className="adm-set-entry" key={entry.entry_key}>
                <span className="adm-tag is-plan">{said.kind}</span>
                <div>
                  <p className="what">{said.title}</p>
                  {said.details.length > 0 && <ul className="details">{said.details.map((line) => <li key={line}>{line}</li>)}</ul>}
                  <p className="who">{entry.actor_name} · <time dateTime={entry.occurred_at}>{formatActivityTime(entry.occurred_at)}</time></p>
                </div>
                {link && <Link className="adm-link" to={link}>Open</Link>}
              </li>
            )
          })}
        </ol>
      )}
      {loading && <p className="adm-help" role="status">Loading…</p>}
      {!loading && hasMore && (
        <button className="adm-btn adm-btn-soft adm-set-more" onClick={() => load(entries.length)} type="button">Load more</button>
      )}
    </section>
  )
}

function StatusLine({ name, row }) {
  return (
    <li className="adm-set-row" data-state={row.state}>
      <div>
        <p className="name">{name}</p>
        {row.text && <p className="adm-help">{row.text}</p>}
      </div>
      <span className="adm-set-state">{row.status}</span>
    </li>
  )
}

function SystemTab() {
  const { request } = useAuth()
  const [status, setStatus] = useState(null)
  const [gmail, setGmail] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const [system, mailbox] = await Promise.allSettled([loadSystemStatus(request), loadGmailConnection(request)])
    if (system.status === 'fulfilled') setStatus(system.value)
    else setError(system.reason?.message || 'Unable to load the system status.')
    setGmail(mailbox.status === 'fulfilled' ? mailbox.value : { error: true })
    setLoading(false)
  }, [request])

  useEffect(() => {
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [load])

  const resendInUse = isResendEmail(status?.inquiry_email)
  const email = status ? customerEmailRows(gmail, status.inquiry_confirmations?.worker_on, resendInUse) : null
  const inquiryEmail = status ? inquiryEmailRows(status.inquiry_email) : null
  return (
    <>
      {error && (
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{error}</span>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={load} type="button">Try again</button>
        </div>
      )}
      {loading && !status && <p className="adm-help" role="status">Loading…</p>}
      {status && (
        <>
          <p className="adm-help adm-set-intro">
            Read only. This is what the backend knows since it last started
            ({formatActivityTime(status.backend_started_at) || 'unknown'}); a restart clears it.{' '}
            <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={loading} onClick={load} type="button">Check again</button>
          </p>
          <section aria-labelledby="system-staff-email" className="adm-card adm-set-card">
            <h2 id="system-staff-email">Staff invitation emails</h2>
            <ul className="adm-set-rows">
              <StatusLine name="Last invitation" row={invitationRow(status.staff_invitations?.last_attempt, status.backend_started_at)} />
            </ul>
          </section>
          <section aria-labelledby="system-inquiry-email" className="adm-card adm-set-card">
            <h2 id="system-inquiry-email">Inquiry email</h2>
            <p className="adm-help">Which service sends inquiry confirmations and staff replies. Set on the server; it cannot be changed here.</p>
            <ul className="adm-set-rows">
              <StatusLine name="Sent through" row={inquiryEmail.service} />
              {inquiryEmail.notice && <StatusLine name="New-inquiry notice" row={inquiryEmail.notice} />}
              {inquiryEmail.reports && <StatusLine name="Delivery reports" row={inquiryEmail.reports} />}
            </ul>
          </section>
          <section aria-labelledby="system-customer-email" className="adm-card adm-set-card">
            <h2 id="system-customer-email">Customer email (Gmail){resendInUse ? ': not in use' : ''}</h2>
            <p className="adm-help">Separate from staff invitations. A linked mailbox does not prove that customer emails are delivered.</p>
            <ul className="adm-set-rows">
              <StatusLine name="Gmail mailbox" row={email.mailbox} />
              <StatusLine name="Inquiry confirmations" row={email.worker} />
            </ul>
          </section>
          <section aria-labelledby="system-video" className="adm-card adm-set-card">
            <h2 id="system-video">Home video uploads</h2>
            <ul className="adm-set-rows">
              <StatusLine name="Video tools on the server" row={videoRow(status.video_tools)} />
            </ul>
          </section>
          <section aria-labelledby="system-switches" className="adm-card adm-set-card">
            <h2 id="system-switches">Switches</h2>
            <p className="adm-help">Set on the server by whoever runs it; they cannot be changed here.</p>
            <ul className="adm-set-rows">
              {featureRows(status.features).map((row) => <StatusLine key={row.key} name={row.name} row={row} />)}
            </ul>
          </section>
        </>
      )}
    </>
  )
}

function SettingsPage() {
  const { staffProfile } = useAuth()
  const { tab = 'team' } = useParams()
  if (staffProfile.role !== 'admin') {
    return <Navigate replace to="/admin" />
  }
  if (!tabs.some((item) => item.key === tab)) {
    return <Navigate replace to="/admin/settings/team" />
  }
  return (
    <AdminLayout>
      <PageHeader crumb="Administration" description="Staff accounts, the activity history and the system status." title="Settings" />
      <nav aria-label="Settings sections" className="adm-w-tabs">
        {tabs.map((item) => (
          <Link aria-current={item.key === tab ? 'page' : undefined} className={`adm-w-tab ${item.key === tab ? 'is-active' : ''}`}
            key={item.key} to={`/admin/settings/${item.key}`}>
            {item.label}
          </Link>
        ))}
      </nav>
      {tab === 'team' && <StaffManagement embedded />}
      {tab === 'activity' && <ActivityTab />}
      {tab === 'system' && <SystemTab />}
      <p className="adm-foot">Braunwork Builders Corporation · Admin workspace</p>
    </AdminLayout>
  )
}

export default SettingsPage
