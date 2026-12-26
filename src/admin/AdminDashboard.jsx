import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import { useAuth } from '../auth/useAuth.js'
import { projectTypeLabel } from '../../shared/projectSpec.js'
import AdminLayout from './AdminLayout.jsx'
import InquiryStateBadge from './InquiryStateBadge.jsx'
import ProjectStatusBadge from './ProjectStatusBadge.jsx'
import PublishedPicture from './PublishedPicture.jsx'
import { getFirstName } from './adminFormat.js'
import { loadCustomersAccess, loadCustomerSummary } from './customersApi.js'
import {
  dashboardListSize,
  describeFollowUpTime,
  loadFollowUps,
  loadRecentInquiries,
  needsAttention,
  openInquiryCount,
  pluralize,
  projectOverview,
} from './dashboard.js'
import { formatInquiryDate, loadInquirySummary } from './inquiryList.js'
import { formatProjectTimestamp } from './projects.js'
import { loadProjects, loadProjectsAccess, loadProjectSummary } from './projectsApi.js'
import { loadHeldEmails } from './receivedEmailsApi.js'

// Each part of the page loads on its own: one that fails shows its own
// "Try again" and the others still show. "hidden" means the person may not
// see it, or the feature is switched off on the server.
const loading = { status: 'loading', value: null, error: '' }
const hidden = { status: 'hidden', value: null, error: '' }
const ready = (value) => ({ status: 'ready', value, error: '' })
const failed = (error, fallback) => ({ status: 'error', value: null, error: error?.message || fallback })

function getGreeting(date) {
  const hour = date.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function SectionError({ message, onRetry }) {
  return (
    <div className="adm-alert is-error adm-alert-row" role="alert">
      <span>{message}</span>
      <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={onRetry} type="button">Try again</button>
    </div>
  )
}

function ReminderList({ items, now }) {
  return (
    <ul className="adm-dash-list">
      {items.map((item) => (
        <li data-group={item.group} key={item.id}>
          <Link to={`/admin/inquiries/${encodeURIComponent(item.id)}`}>
            <span className="v">
              <b>{item.name}</b>
              <small>{item.subject}</small>
              {item.follow_up_note && <small className="note">{item.follow_up_note}</small>}
            </span>
            <small className="when">{describeFollowUpTime(item.follow_up_at, item.group, now)}</small>
          </Link>
        </li>
      ))}
    </ul>
  )
}

// What to act on now. Shown only when there is something; otherwise one
// quiet line.
function NeedsAttention({ summary, followUps, held, isAdmin, now, onRetry }) {
  const isLoading = summary.status === 'loading' || followUps.status === 'loading'
  const attention = needsAttention({
    summary: summary.value,
    followUps: followUps.value,
    heldCount: held.status === 'ready' ? held.value : 0,
  })
  const upcoming = (followUps.value?.upcoming?.items ?? [])
    .slice(0, dashboardListSize)
    .map((item) => ({ ...item, group: 'upcoming' }))
  const errors = [summary, followUps, isAdmin ? held : null]
    .filter((part) => part?.status === 'error')

  return (
    <section aria-busy={isLoading} aria-labelledby="attention-heading" className="adm-dash-attn">
      <h2 className="adm-dash-h" id="attention-heading">Needs attention</h2>
      {errors.map((part) => (
        <SectionError key={part.error} message={part.error} onRetry={onRetry} />
      ))}
      {isLoading ? <p className="adm-dash-none">Loading…</p> : !attention.any ? (
        errors.length === 0 && <p className="adm-dash-none" data-attention="none">Nothing needs attention. All caught up.</p>
      ) : (
        <div className="adm-dash-attn-b">
          {attention.newCount > 0 && (
            <Link className="adm-dash-flag" data-attention="new" to="/admin/inquiries">
              <b>{attention.newCount}</b>
              <span>{attention.newCount === 1 ? 'new inquiry' : 'new inquiries'} to start</span>
              <Icon name="arrow" />
            </Link>
          )}
          {attention.heldCount > 0 && (
            <Link className="adm-dash-flag" data-attention="held" to="/admin/inquiries">
              <b>{attention.heldCount}</b>
              <span>{attention.heldCount === 1 ? 'received email' : 'received emails'} to review</span>
              <Icon name="arrow" />
            </Link>
          )}
          {attention.dueCount > 0 && (
            <div className="adm-dash-due" data-attention="due">
              <p className="adm-label">
                {pluralize(attention.dueCount, 'reminder')} due
              </p>
              <ReminderList items={attention.due} now={now} />
              {attention.dueMore && <p className="adm-dash-more">{attention.dueMore}</p>}
            </div>
          )}
        </div>
      )}
      {!isLoading && upcoming.length > 0 && (
        <div className="adm-dash-due is-upcoming" data-attention="upcoming">
          <p className="adm-label">Coming up · next 7 days</p>
          <ReminderList items={upcoming} now={now} />
        </div>
      )}
    </section>
  )
}

function Figure({ label, value, sub, to, stat }) {
  return (
    <Link className="adm-fig" data-stat={stat} to={to}>
      <span className="k">{label}</span>
      <b>{value ?? '—'}</b>
      {sub && <small>{sub}</small>}
    </Link>
  )
}

function Figures({ summary, projects, customers, canManageInquiries, onRetry }) {
  const overview = projects.status === 'ready' ? projectOverview(projects.value.summary) : null
  const customerCounts = customers.status === 'ready' ? customers.value : null
  const showProjects = projects.status !== 'hidden' && projects.status !== 'error'
  const showCustomers = customers.status !== 'hidden' && customers.status !== 'error'
  if (!canManageInquiries && !showProjects && projects.status !== 'error') return null
  return (
    <section aria-labelledby="figures-heading" className="adm-dash-figs">
      <h2 className="sr-only" id="figures-heading">In numbers</h2>
      {projects.status === 'error' && <SectionError message={projects.error} onRetry={onRetry} />}
      {customers.status === 'error' && <SectionError message={customers.error} onRetry={onRetry} />}
      <div className="adm-figs">
        {canManageInquiries && summary.status !== 'error' && (
          <Figure
            label="Open inquiries"
            stat="open-inquiries"
            sub={summary.value ? `${summary.value.total} in all` : null}
            to="/admin/inquiries"
            value={summary.value ? openInquiryCount(summary.value) : null}
          />
        )}
        {showProjects && (
          <>
            <Figure
              label="Active projects"
              stat="active-projects"
              sub={overview ? `Planning ${overview.planning} · Ongoing ${overview.ongoing} · On hold ${overview.onHold}` : null}
              to="/admin/projects"
              value={overview?.active}
            />
            <Figure
              label="Completed"
              stat="completed-projects"
              sub={overview ? `${pluralize(overview.total, 'project')} in all` : null}
              to="/admin/projects"
              value={overview?.completed}
            />
          </>
        )}
        {showCustomers && (
          <Figure
            label="Customers"
            stat="customers"
            sub={customerCounts ? `${customerCounts.archived} archived` : null}
            to="/admin/customers"
            value={customerCounts?.active}
          />
        )}
      </div>
    </section>
  )
}

function RecentInquiries({ state, onRetry }) {
  return (
    <section aria-labelledby="recent-inquiries-heading" className="adm-dash-recent">
      <div className="adm-dash-rh">
        <h2 className="adm-dash-h" id="recent-inquiries-heading">Latest inquiries</h2>
        <Link className="adm-link" to="/admin/inquiries">All inquiries</Link>
      </div>
      {state.status === 'error' ? <SectionError message={state.error} onRetry={onRetry} />
        : state.status === 'loading' ? <p className="adm-dash-none">Loading…</p>
          : state.value.length === 0 ? <p className="adm-dash-none">No inquiries yet.</p> : (
            <ul className="adm-dash-list">
              {state.value.map((inquiry) => (
                <li key={inquiry.id}>
                  <Link to={`/admin/inquiries/${encodeURIComponent(inquiry.id)}`}>
                    <span className="v">
                      <b>{inquiry.name}</b>
                      <small>{inquiry.subject}</small>
                    </span>
                    <span className="r">
                      <InquiryStateBadge status={inquiry.status} />
                      <small className="when">{formatInquiryDate(inquiry.created_at)}</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
    </section>
  )
}

function RecentProjects({ state }) {
  return (
    <section aria-labelledby="recent-projects-heading" className="adm-dash-recent">
      <div className="adm-dash-rh">
        <h2 className="adm-dash-h" id="recent-projects-heading">Recently updated projects</h2>
        <Link className="adm-link" to="/admin/projects">All projects</Link>
      </div>
      {state.status === 'loading' ? <p className="adm-dash-none">Loading…</p>
          : state.value.recent.length === 0 ? <p className="adm-dash-none">No projects yet.</p> : (
            <ul className="adm-dash-list">
              {state.value.recent.map((project) => (
                <li key={project.id}>
                  <Link to={`/admin/projects/${encodeURIComponent(project.id)}`}>
                    <span className="v">
                      <b>{project.name}</b>
                      <small>{projectTypeLabel(project.project_type)}</small>
                    </span>
                    <span className="r">
                      <ProjectStatusBadge status={project.status} />
                      <small className="when">Updated {formatProjectTimestamp(project.updated_at)}</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
    </section>
  )
}

function AdminDashboard() {
  const { user, staffProfile, request } = useAuth()
  const [now, setNow] = useState(() => new Date())
  const isAdmin = staffProfile.role === 'admin'
  const canManageInquiries = isAdmin || staffProfile.can_manage_inquiries === true
  const inquiryStart = canManageInquiries ? loading : hidden
  const [summary, setSummary] = useState(inquiryStart)
  const [followUps, setFollowUps] = useState(inquiryStart)
  const [recentInquiries, setRecentInquiries] = useState(inquiryStart)
  const [held, setHeld] = useState(isAdmin ? loading : hidden)
  const [projects, setProjects] = useState(loading)
  const [customers, setCustomers] = useState(inquiryStart)
  const [isRefreshing, setIsRefreshing] = useState(true)
  const requestNumber = useRef(0)

  const displayName = staffProfile.full_name?.trim() || user.email

  const loadAll = useCallback(async () => {
    const mine = requestNumber.current + 1
    requestNumber.current = mine
    const current = () => requestNumber.current === mine
    const when = new Date()
    setNow(when)
    setIsRefreshing(true)

    const inquiryParts = canManageInquiries ? [
      loadInquirySummary(request).then(
        (value) => current() && setSummary(ready(value)),
        (error) => current() && setSummary(failed(error, 'Unable to load inquiry counts right now.')),
      ),
      loadFollowUps(request, when).then(
        (value) => current() && setFollowUps(ready(value)),
        (error) => current() && setFollowUps(failed(error, 'Unable to load reminders right now.')),
      ),
      loadRecentInquiries(request).then(
        (value) => current() && setRecentInquiries(ready(value)),
        (error) => current() && setRecentInquiries(failed(error, 'Unable to load recent inquiries right now.')),
      ),
      (async () => {
        try {
          const access = await loadCustomersAccess(request)
          if (!access.enabled || !access.canManage) {
            if (current()) setCustomers(hidden)
            return
          }
          const value = await loadCustomerSummary(request)
          if (current()) setCustomers(ready(value))
        } catch (error) {
          if (current()) setCustomers(failed(error, 'Unable to load customer counts right now.'))
        }
      })(),
    ] : []

    // Received emails waiting for an administrator's decision (Resend only).
    const heldPart = isAdmin
      ? loadHeldEmails(request).then(
          (result) => current() && setHeld(result.enabled
            ? ready(result.emails.length)
            : hidden),
          (error) => current() && setHeld(failed(error, 'Unable to check received emails right now.')),
        )
      : null

    const projectPart = (async () => {
      try {
        const access = await loadProjectsAccess(request)
        if (!access.enabled) {
          if (current()) setProjects(hidden)
          return
        }
        const [projectSummary, list] = await Promise.all([
          loadProjectSummary(request),
          loadProjects(request, { sort: 'recently_updated' }),
        ])
        if (current()) setProjects(ready({ summary: projectSummary, recent: list.items.slice(0, dashboardListSize) }))
      } catch (error) {
        if (current()) setProjects(failed(error, 'Unable to load projects right now.'))
      }
    })()

    await Promise.allSettled([...inquiryParts, heldPart, projectPart].filter(Boolean))
    if (current()) setIsRefreshing(false)
  }, [canManageInquiries, isAdmin, request])

  useEffect(() => {
    const timer = setTimeout(loadAll, 0)
    return () => clearTimeout(timer)
  }, [loadAll])

  const todayLabel = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now)

  // A projects failure is reported once, in the figures.
  const showRecentProjects = projects.status !== 'hidden' && projects.status !== 'error'

  return (
    <AdminLayout>
      <header className="adm-hello">
        <div className="pic" aria-hidden="true">
          {/* The background of the website's Contact section. */}
          <PublishedPicture decorative section="contact" />
        </div>
        <div className="copy">
          <p className="adm-crumb">{todayLabel}</p>
          <h1>{getGreeting(now)}, {getFirstName(displayName) || 'there'}</h1>
        </div>
        <button className="adm-btn adm-btn-text adm-btn-sm adm-hello-refresh" disabled={isRefreshing} onClick={loadAll} type="button">
          <Icon name="refresh" />
          {isRefreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      {canManageInquiries ? (
        <NeedsAttention
          followUps={followUps}
          held={held}
          isAdmin={isAdmin}
          now={now}
          onRetry={loadAll}
          summary={summary}
        />
      ) : (
        <p className="adm-dash-note">
          Inquiries and customers are shown to administrators and staff with inquiry access.
        </p>
      )}

      <Figures
        canManageInquiries={canManageInquiries}
        customers={customers}
        onRetry={loadAll}
        projects={projects}
        summary={summary}
      />

      {(canManageInquiries || showRecentProjects) && (
        <div className="adm-dash-recents">
          {canManageInquiries && <RecentInquiries onRetry={loadAll} state={recentInquiries} />}
          {showRecentProjects && <RecentProjects state={projects} />}
        </div>
      )}
    </AdminLayout>
  )
}

export default AdminDashboard
