import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import PlanLines from '../components/PlanLines.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { useAuth } from '../auth/useAuth.js'
import { sitePhotos } from '../data/sitePhotos.js'
import AdminLayout from './AdminLayout.jsx'
import { PageHeader, StatusBadge } from './AdminUi.jsx'
import { getFirstName } from './adminFormat.js'
import { getDashboardNavigation } from './dashboardNavigation.js'
import { loadInquirySummary } from './inquiryList.js'
import { plannedModules } from './plannedModules.js'

const summaryItems = [
  { key: 'total', label: 'Total inquiries', hint: 'Current accessible inquiries' },
  { key: 'new', label: 'New', hint: 'Not yet started' },
  { key: 'in_progress', label: 'In progress', hint: 'Being handled' },
  { key: 'waiting', label: 'Waiting', hint: 'Waiting on the customer' },
  { key: 'resolved', label: 'Resolved', hint: 'Completed' },
  { key: 'archived', label: 'Archived', hint: 'Closed records' },
]

function getGreeting(date) {
  const hour = date.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function AdminDashboard() {
  const { user, staffProfile, request } = useAuth()
  const [now] = useState(() => new Date())
  const [summary, setSummary] = useState(null)
  const [isLoadingSummary, setIsLoadingSummary] = useState(true)
  const [summaryError, setSummaryError] = useState('')

  const displayName = staffProfile.full_name?.trim() || user.email
  const canManageInquiries = staffProfile.role === 'admin' ||
    staffProfile.can_manage_inquiries === true
  const visiblePlannedRoutes = new Set(
    getDashboardNavigation(
      staffProfile.role,
      '/admin',
      staffProfile.can_manage_inquiries,
    )
      .filter((item) => item.planned)
      .map((item) => item.to),
  )
  const plannedList = Object.values(plannedModules)
    .filter((item) => visiblePlannedRoutes.has(item.path))

  const loadSummary = useCallback(async () => {
    if (!canManageInquiries) {
      setIsLoadingSummary(false)
      return
    }

    setIsLoadingSummary(true)
    setSummaryError('')
    try {
      setSummary(await loadInquirySummary(request))
    } catch (error) {
      setSummaryError(error.message)
    } finally {
      setIsLoadingSummary(false)
    }
  }, [canManageInquiries, request])

  useEffect(() => {
    const timer = setTimeout(loadSummary, 0)
    return () => clearTimeout(timer)
  }, [loadSummary])

  const todayLabel = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now)

  return (
    <AdminLayout>
      <PageHeader
        actions={canManageInquiries && (
          <button
            className="adm-btn adm-btn-soft adm-btn-sm"
            disabled={isLoadingSummary}
            onClick={loadSummary}
            type="button"
          >
            <Icon name="refresh" />
            {isLoadingSummary ? 'Refreshing…' : 'Refresh statistics'}
          </button>
        )}
        crumb="Overview"
        description="A clear view of your inquiry workspace."
        title="Dashboard"
      />

      <section className="adm-welcome" aria-label="Welcome">
        <PlanLines />
        <div className="w-copy">
          <p className="adm-crumb">{todayLabel}</p>
          <h2>{getGreeting(now)}, {getFirstName(displayName) || 'there'}</h2>
          <p>
            {canManageInquiries
              ? 'Search, filter, assign, and follow up on customer inquiries.'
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

      <section aria-labelledby="overview-heading">
        <div className="adm-sec-h">
          <h2 id="overview-heading">Inquiry overview</h2>
        </div>
        {!canManageInquiries ? (
          <p className="adm-alert is-info">
            Inquiry statistics are available to administrators and staff with inquiry-management access.
          </p>
        ) : summaryError ? (
          <div className="adm-alert is-error adm-alert-row" role="alert">
            <span>{summaryError}</span>
            <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={loadSummary} type="button">
              Try again
            </button>
          </div>
        ) : (
          <div aria-busy={isLoadingSummary} className="adm-stats">
            {summaryItems.map((item) => (
              <article
                key={item.key}
                className={`adm-card adm-stat ${item.key === 'total' ? 'is-total' : ''}`}
              >
                {item.key === 'total'
                  ? <span className="k">{item.label}</span>
                  : <StatusBadge status={item.key} />}
                <b>{isLoadingSummary ? '—' : summary?.[item.key] ?? '—'}</b>
                <small>{item.hint}</small>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="adm-bgrid">
        <section className="adm-card adm-ws-card">
          <div>
            <p className="adm-crumb">Inquiry workspace</p>
            <h2>Inquiry Management</h2>
            <p>
              Search, filter, assign, and follow up on customer inquiries.
              Gmail replies, attachments and internal notes are on each
              inquiry’s page.
            </p>
          </div>
          {canManageInquiries && (
            <Link className="adm-btn adm-btn-dark" style={{ alignSelf: 'flex-start' }} to="/admin/inquiries">
              Open Inquiry Management
              <Icon name="arrow" />
            </Link>
          )}
        </section>
        {plannedList.length > 0 && (
          <section className="adm-card">
            <div className="adm-card-h">
              <h2>Planned modules</h2>
              <span className="adm-tag is-plan">Planned</span>
            </div>
            <ul className="adm-next">
              {plannedList.map((item) => (
                <li key={item.path}>
                  <Link to={item.path}>
                    <Icon name={item.icon} />
                    {item.title}
                    <span className="ph">Planned · roadmap phase {item.phase}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <p className="adm-foot">Braunwork Builders Corporation · Admin workspace</p>
    </AdminLayout>
  )
}

export default AdminDashboard
