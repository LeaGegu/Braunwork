import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import PlanLines from '../components/PlanLines.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { useAuth } from '../auth/useAuth.js'
import { sitePhotos } from '../data/sitePhotos.js'
import { projectTypeLabel } from '../../shared/projectSpec.js'
import AdminLayout from './AdminLayout.jsx'
import { PageHeader, StatusBadge } from './AdminUi.jsx'
import ProjectStatusBadge from './ProjectStatusBadge.jsx'
import { getFirstName } from './adminFormat.js'
import { loadCustomersAccess, loadCustomerSummary } from './customersApi.js'
import {
  dashboardListSize,
  describeFollowUpTime,
  followUpGroups,
  loadFollowUps,
  loadRecentInquiries,
  moreLabel,
  pluralize,
  projectOverview,
} from './dashboard.js'
import { formatInquiryDate, loadInquirySummary } from './inquiryList.js'
import { formatProjectTimestamp } from './projects.js'
import { loadProjects, loadProjectsAccess, loadProjectSummary } from './projectsApi.js'

const summaryItems = [
  { key: 'total', label: 'Total inquiries', hint: 'Current accessible inquiries' },
  { key: 'new', label: 'New', hint: 'Not yet started' },
  { key: 'in_progress', label: 'In progress', hint: 'Being handled' },
  { key: 'waiting', label: 'Waiting', hint: 'Waiting on the customer' },
  { key: 'resolved', label: 'Resolved', hint: 'Completed' },
  { key: 'archived', label: 'Archived', hint: 'Closed records' },
]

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

function FollowUps({ state, now, onRetry }) {
  return (
    <section aria-labelledby="followups-heading">
      <div className="adm-sec-h">
        <h2 id="followups-heading">Follow-ups</h2>
        <Link className="adm-link" to="/admin/inquiries">Open Inquiry Management</Link>
      </div>
      {state.status === 'error' ? <SectionError message={state.error} onRetry={onRetry} /> : (
        <div aria-busy={state.status === 'loading'} className="adm-dash-fu">
          {followUpGroups.map((group) => {
            const data = state.value?.[group.key]
            return (
              <article className={`adm-card adm-dash-fu-g is-${group.key}`} data-group={group.key} key={group.key}>
                <div className="adm-dash-fu-h">
                  <h3>{group.label}</h3>
                  <b>{data ? data.count : '—'}</b>
                </div>
                {!data ? <p className="adm-dash-none">Loading…</p> : data.items.length === 0 ? (
                  <p className="adm-dash-none">{group.empty}</p>
                ) : (
                  <ul className="adm-dash-list">
                    {data.items.map((item) => (
                      <li key={item.id}>
                        <Link to={`/admin/inquiries/${encodeURIComponent(item.id)}`}>
                          <span className="v">
                            <b>{item.name}</b>
                            <small>{item.subject}</small>
                            <small className="when">{describeFollowUpTime(item.follow_up_at, group.key, now)}</small>
                            {item.follow_up_note && <small className="note">{item.follow_up_note}</small>}
                          </span>
                          <StatusBadge status={item.status} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                {data && moreLabel(data.count, data.items.length) && (
                  <p className="adm-dash-more">{moreLabel(data.count, data.items.length)} · <Link to="/admin/inquiries">see Inquiry Management</Link></p>
                )}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

function InquiryOverview({ state, onRetry }) {
  return (
    <section aria-labelledby="overview-heading">
      <div className="adm-sec-h">
        <h2 id="overview-heading">Inquiry overview</h2>
      </div>
      {state.status === 'error' ? <SectionError message={state.error} onRetry={onRetry} /> : (
        <div aria-busy={state.status === 'loading'} className="adm-stats">
          {summaryItems.map((item) => (
            <article key={item.key} className={`adm-card adm-stat ${item.key === 'total' ? 'is-total' : ''}`}>
              {item.key === 'total' ? <span className="k">{item.label}</span> : <StatusBadge status={item.key} />}
              <b>{state.value?.[item.key] ?? '—'}</b>
              <small>{item.hint}</small>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

function Business({ projects, customers, onRetry }) {
  if (projects.status === 'hidden' && customers.status === 'hidden') return null
  const overview = projects.status === 'ready' ? projectOverview(projects.value.summary) : null
  const customerCounts = customers.status === 'ready' ? customers.value : null
  return (
    <section aria-labelledby="business-heading">
      <div className="adm-sec-h">
        <h2 id="business-heading">Projects and customers</h2>
      </div>
      {projects.status === 'error' && <SectionError message={projects.error} onRetry={onRetry} />}
      {customers.status === 'error' && <SectionError message={customers.error} onRetry={onRetry} />}
      <div className="adm-dash-biz">
        {projects.status !== 'hidden' && projects.status !== 'error' && (
          <>
            <Link className="adm-card adm-stat adm-dash-stat" data-stat="active-projects" to="/admin/projects">
              <span className="k">Active projects</span>
              <b>{overview ? overview.active : '—'}</b>
              <small>{overview ? `Planning ${overview.planning} · Ongoing ${overview.ongoing} · On hold ${overview.onHold}` : 'Planning, Ongoing and On hold'}</small>
            </Link>
            <Link className="adm-card adm-stat adm-dash-stat" data-stat="completed-projects" to="/admin/projects">
              <span className="k">Completed projects</span>
              <b>{overview ? overview.completed : '—'}</b>
              <small>{overview ? `${pluralize(overview.total, 'project')} in all` : 'Finished work'}</small>
            </Link>
          </>
        )}
        {customers.status !== 'hidden' && customers.status !== 'error' && (
          <Link className="adm-card adm-stat adm-dash-stat" data-stat="customers" to="/admin/customers">
            <span className="k">Customers</span>
            <b>{customerCounts ? customerCounts.active : '—'}</b>
            <small>{customerCounts ? `Active · ${customerCounts.archived} archived` : 'Active customers'}</small>
          </Link>
        )}
      </div>
    </section>
  )
}

function RecentInquiries({ state, onRetry }) {
  return (
    <section aria-labelledby="recent-inquiries-heading" className="adm-card adm-dash-recent">
      <div className="adm-card-h">
        <h2 id="recent-inquiries-heading">Recent inquiries</h2>
        <Link className="adm-link" to="/admin/inquiries">View all</Link>
      </div>
      {state.status === 'error' ? <div className="adm-dash-pad"><SectionError message={state.error} onRetry={onRetry} /></div>
        : state.status === 'loading' ? <p className="adm-dash-none adm-dash-pad">Loading…</p>
          : state.value.length === 0 ? <p className="adm-dash-none adm-dash-pad">No inquiries yet.</p> : (
            <ul className="adm-dash-list adm-dash-pad">
              {state.value.map((inquiry) => (
                <li key={inquiry.id}>
                  <Link to={`/admin/inquiries/${encodeURIComponent(inquiry.id)}`}>
                    <span className="v">
                      <b>{inquiry.name}</b>
                      <small>{inquiry.subject}</small>
                      <small className="when">{formatInquiryDate(inquiry.created_at)}</small>
                    </span>
                    <StatusBadge status={inquiry.status} />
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
    <section aria-labelledby="recent-projects-heading" className="adm-card adm-dash-recent">
      <div className="adm-card-h">
        <h2 id="recent-projects-heading">Recent projects</h2>
        <Link className="adm-link" to="/admin/projects">View all</Link>
      </div>
      {state.status === 'loading' ? <p className="adm-dash-none adm-dash-pad">Loading…</p>
          : state.value.recent.length === 0 ? <p className="adm-dash-none adm-dash-pad">No projects yet.</p> : (
            <ul className="adm-dash-list adm-dash-pad">
              {state.value.recent.map((project) => (
                <li key={project.id}>
                  <Link to={`/admin/projects/${encodeURIComponent(project.id)}`}>
                    <span className="v">
                      <b>{project.name}</b>
                      <small>{projectTypeLabel(project.project_type)}</small>
                      <small className="when">Updated {formatProjectTimestamp(project.updated_at)}</small>
                    </span>
                    <ProjectStatusBadge status={project.status} />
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
  const canManageInquiries = staffProfile.role === 'admin' || staffProfile.can_manage_inquiries === true
  const inquiryStart = canManageInquiries ? loading : hidden
  const [summary, setSummary] = useState(inquiryStart)
  const [followUps, setFollowUps] = useState(inquiryStart)
  const [recentInquiries, setRecentInquiries] = useState(inquiryStart)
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
        (error) => current() && setSummary(failed(error, 'Unable to load inquiry statistics right now.')),
      ),
      loadFollowUps(request, when).then(
        (value) => current() && setFollowUps(ready(value)),
        (error) => current() && setFollowUps(failed(error, 'Unable to load follow-ups right now.')),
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

    await Promise.allSettled([...inquiryParts, projectPart])
    if (current()) setIsRefreshing(false)
  }, [canManageInquiries, request])

  useEffect(() => {
    const timer = setTimeout(loadAll, 0)
    return () => clearTimeout(timer)
  }, [loadAll])

  const todayLabel = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now)

  // A projects failure is reported once, in "Projects and customers".
  const showRecentProjects = projects.status !== 'hidden' && projects.status !== 'error'

  return (
    <AdminLayout>
      <PageHeader
        actions={(
          <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={isRefreshing} onClick={loadAll} type="button">
            <Icon name="refresh" />
            {isRefreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        )}
        crumb="Overview"
        description={canManageInquiries
          ? 'Follow-ups, inquiries, projects and customers at a glance.'
          : 'Projects at a glance.'}
        title="Dashboard"
      />

      <section className="adm-welcome" aria-label="Welcome">
        <PlanLines />
        <div className="w-copy">
          <p className="adm-crumb">{todayLabel}</p>
          <h2>{getGreeting(now)}, {getFirstName(displayName) || 'there'}</h2>
          <p>
            {canManageInquiries
              ? 'Start with the follow-ups that are due, then the newest inquiries.'
              : 'Welcome to the Braunwork admin workspace.'}
          </p>
          {canManageInquiries && (
            <div className="w-acts">
              <Link className="adm-btn adm-btn-bronze" to="/admin/inquiries">
                Open Inquiry Management
                <Icon name="arrow" />
              </Link>
            </div>
          )}
        </div>
        <div className="w-pic">
          <img alt="" src={sitePhotos.kitchenDark.src} />
          <SampleTag photo={sitePhotos.kitchenDark} />
        </div>
      </section>

      {canManageInquiries ? (
        <>
          <FollowUps now={now} onRetry={loadAll} state={followUps} />
          <InquiryOverview onRetry={loadAll} state={summary} />
        </>
      ) : (
        <p className="adm-alert is-info">
          Inquiries, follow-ups and customers are shown to administrators and staff with inquiry-management access.
        </p>
      )}

      <Business customers={customers} onRetry={loadAll} projects={projects} />

      {(canManageInquiries || showRecentProjects) && (
        <div className="adm-bgrid adm-dash-recents">
          {canManageInquiries && <RecentInquiries onRetry={loadAll} state={recentInquiries} />}
          {showRecentProjects && <RecentProjects state={projects} />}
        </div>
      )}

      <p className="adm-foot">Braunwork Builders Corporation · Admin workspace</p>
    </AdminLayout>
  )
}

export default AdminDashboard
