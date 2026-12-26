import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Navigate,
  useNavigate,
  useParams,
} from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import { useAuth } from '../auth/useAuth.js'
import { inquiryCategories } from '../data/inquiryCategories.js'
import AdminLayout from './AdminLayout.jsx'
import { PageHeader } from './AdminUi.jsx'
import InquiryDetails from './InquiryDetails.jsx'
import InquiryStateBadge from './InquiryStateBadge.jsx'
import ReceivedEmailsPanel from './ReceivedEmailsPanel.jsx'
import {
  formatInquiryDate,
  getInquiryAssigneeLabel,
  inquiryListViews,
  loadInquiryAssignees,
  loadInquiryDetails,
  loadInquiryPage,
  loadInquirySummary,
  syncInquiryAssignment,
  syncInquiryStatus,
} from './inquiryList.js'

const pageSize = 20
// Open (new and in progress) first: the inquiries someone still has to act
// on. Newest first always (the backend's default order).
const initialFilters = {
  search: '',
  status: 'open',
  category: '',
  assigned_to: '',
}

function viewCount(summary, view) {
  if (!summary) return null
  if (view === 'open') return summary.new + summary.in_progress + summary.waiting
  if (view === 'closed') return summary.resolved + summary.archived
  return summary.total
}

function InquiryManagement() {
  const { user, staffProfile, request } = useAuth()
  const navigate = useNavigate()
  const { inquiryId } = useParams()
  const [inquiries, setInquiries] = useState([])
  const [pagination, setPagination] = useState({
    page: 1,
    limit: pageSize,
    total: 0,
    totalPages: 0,
  })
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState(initialFilters)
  const [searchInput, setSearchInput] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [assignees, setAssignees] = useState([])
  const [assigneesError, setAssigneesError] = useState('')
  const [selectedInquiry, setSelectedInquiry] = useState(null)
  const [messages, setMessages] = useState([])
  const [activities, setActivities] = useState([])
  const [confirmation, setConfirmation] = useState(null)
  const [emailProvider, setEmailProvider] = useState('gmail')
  const [summary, setSummary] = useState(null)
  const [isLoadingDetails, setIsLoadingDetails] = useState(false)
  const [detailsError, setDetailsError] = useState('')
  const listRequestId = useRef(0)
  const detailsRequestId = useRef(0)

  const canManageInquiries = staffProfile.role === 'admin' ||
    (staffProfile.role === 'staff' &&
      staffProfile.can_manage_inquiries === true)
  const displayName = staffProfile.full_name?.trim() || user.email

  const loadList = useCallback(async () => {
    if (inquiryId) return
    const requestId = ++listRequestId.current
    setIsLoading(true)
    setListError('')
    try {
      const [result, counts] = await Promise.all([
        loadInquiryPage(request, page, pageSize, filters),
        // The counts beside Open, Closed and All; the list works without them.
        loadInquirySummary(request).catch(() => null),
      ])
      if (requestId === listRequestId.current) {
        setInquiries(result.inquiries)
        setPagination(result.pagination)
        setSummary(counts)
      }
    } catch (error) {
      if (requestId === listRequestId.current) setListError(error.message)
    } finally {
      if (requestId === listRequestId.current) setIsLoading(false)
    }
  }, [filters, inquiryId, page, request])

  useEffect(() => {
    if (inquiryId) return undefined
    const timer = setTimeout(loadList, 0)
    return () => {
      clearTimeout(timer)
      listRequestId.current += 1
    }
  }, [inquiryId, loadList])

  const loadDetails = useCallback(async (id) => {
    const requestId = ++detailsRequestId.current
    setIsLoadingDetails(true)
    setDetailsError('')
    try {
      const result = await loadInquiryDetails(request, id)
      if (requestId === detailsRequestId.current) {
        setSelectedInquiry(result.inquiry)
        setMessages(result.messages)
        setActivities(result.activities)
        setConfirmation(result.confirmation)
        setEmailProvider(result.emailProvider)
      }
    } catch (error) {
      if (requestId === detailsRequestId.current) setDetailsError(error.message)
    } finally {
      if (requestId === detailsRequestId.current) setIsLoadingDetails(false)
    }
  }, [request])

  useEffect(() => {
    if (!inquiryId) return undefined
    const timer = setTimeout(() => loadDetails(inquiryId), 0)
    return () => {
      clearTimeout(timer)
      detailsRequestId.current += 1
    }
  }, [inquiryId, loadDetails])

  const refreshAssignees = useCallback(async () => {
    setAssigneesError('')
    try {
      setAssignees(await loadInquiryAssignees(request))
    } catch (error) {
      setAssigneesError(error.message)
    }
  }, [request])

  useEffect(() => {
    const timer = setTimeout(refreshAssignees, 0)
    return () => clearTimeout(timer)
  }, [refreshAssignees])

  if (!canManageInquiries) {
    return <Navigate replace to="/admin" />
  }

  const handleFilterChange = (field, value) => {
    setPage(1)
    setFilters((current) => ({ ...current, [field]: value }))
  }

  const handleSearch = (event) => {
    event.preventDefault()
    handleFilterChange('search', searchInput.trim())
  }

  const clearFilters = () => {
    setSearchInput('')
    setPage(1)
    setFilters(initialFilters)
  }

  const openInquiry = (id) => {
    setSelectedInquiry(null)
    setMessages([])
    setActivities([])
    setConfirmation(null)
    setDetailsError('')
    navigate(`/admin/inquiries/${encodeURIComponent(id)}`)
  }

  const closeDetails = () => {
    detailsRequestId.current += 1
    setSelectedInquiry(null)
    setMessages([])
    setActivities([])
    setConfirmation(null)
    setDetailsError('')
    setIsLoadingDetails(false)
    navigate('/admin/inquiries')
  }

  const handleStatusUpdated = (updatedInquiry) => {
    setInquiries((current) => syncInquiryStatus(current, updatedInquiry))
    setSelectedInquiry((current) => current
      ? { ...current, status: updatedInquiry.status }
      : current)
    // The list reloads (with its Open or Closed view) on the way back.
    loadDetails(updatedInquiry.id)
  }

  const handleAssignmentUpdated = async (updatedInquiry) => {
    const assignedToName = assignees.find(
      (assignee) => assignee.id === updatedInquiry.assigned_to,
    )?.full_name ?? null
    const updateWithName = { ...updatedInquiry, assigned_to_name: assignedToName }
    setInquiries((current) =>
      syncInquiryAssignment(current, updateWithName, assignedToName))
    setSelectedInquiry((current) => current
      ? { ...current, ...updateWithName }
      : current)
    await loadDetails(updatedInquiry.id)
  }

  const handleFollowUpUpdated = async (updatedInquiry) => {
    setInquiries((current) => current.map((inquiry) =>
      inquiry.id === updatedInquiry.id
        ? {
            ...inquiry,
            follow_up_at: updatedInquiry.follow_up_at,
            follow_up_note: updatedInquiry.follow_up_note,
          }
        : inquiry))
    setSelectedInquiry((current) => current
      ? {
          ...current,
          follow_up_at: updatedInquiry.follow_up_at,
          follow_up_note: updatedInquiry.follow_up_note,
        }
      : current)
    await loadDetails(updatedInquiry.id)
  }

  return (
    <AdminLayout>
      {inquiryId ? (
        <section aria-busy={isLoadingDetails}>
          {detailsError ? (
            <div className="adm-card" role="alert" style={{ padding: '28px' }}>
              <p className="adm-alert is-error" style={{ marginTop: 0 }}>{detailsError}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '16px' }}>
                <button
                  className="adm-btn adm-btn-dark adm-btn-sm"
                  onClick={() => loadDetails(inquiryId)}
                  type="button"
                >
                  Try again
                </button>
                <button
                  className="adm-btn adm-btn-soft adm-btn-sm"
                  onClick={closeDetails}
                  type="button"
                >
                  Back to inquiries
                </button>
              </div>
            </div>
          ) : !selectedInquiry || selectedInquiry.id !== inquiryId ? (
            <p className="adm-empty" role="status" style={{ borderTop: 0 }}>
              Loading inquiry…
            </p>
          ) : (
            <InquiryDetails
              activities={activities}
              assignees={assignees}
              confirmation={confirmation}
              currentUserId={user.id}
              currentUserName={displayName}
              emailProvider={emailProvider}
              inquiry={selectedInquiry}
              isAdmin={staffProfile.role === 'admin'}
              key={selectedInquiry.id}
              messages={messages}
              onAssignmentUpdated={handleAssignmentUpdated}
              onBack={closeDetails}
              onFollowUpUpdated={handleFollowUpUpdated}
              onNoteAdded={() => loadDetails(selectedInquiry.id)}
              onRefresh={() => loadDetails(selectedInquiry.id)}
              onStatusUpdated={handleStatusUpdated}
              request={request}
            />
          )}
        </section>
      ) : (
        <>
          <PageHeader crumb="Inquiry Management" title="Inquiries" />

          {staffProfile.role === 'admin' && <ReceivedEmailsPanel request={request} />}

          <section aria-label="Inquiry list and filters">
            <div aria-label="Which inquiries" className="adm-views" role="group">
              {inquiryListViews.map((view) => {
                const count = viewCount(summary, view.key)
                return (
                  <button
                    aria-pressed={filters.status === view.key}
                    className="adm-view"
                    key={view.key || 'all'}
                    onClick={() => handleFilterChange('status', view.key)}
                    type="button"
                  >
                    {view.label}
                    {count !== null && <small>{count}</small>}
                  </button>
                )
              })}
            </div>

            <form className="adm-filters" onSubmit={handleSearch}>
              <label className="adm-search">
                <span className="sr-only">Search</span>
                <Icon name="search" />
                <input
                  className="adm-input"
                  maxLength={100}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search name, email or subject"
                  type="search"
                  value={searchInput}
                />
              </label>
              <label>
                <span className="sr-only">Category</span>
                <select
                  className="adm-select"
                  onChange={(event) => handleFilterChange('category', event.target.value)}
                  value={filters.category}
                >
                  <option value="">All categories</option>
                  {inquiryCategories.map((category) => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">Assigned to</span>
                <select
                  className="adm-select"
                  onChange={(event) => handleFilterChange('assigned_to', event.target.value)}
                  value={filters.assigned_to}
                >
                  <option value="">Anyone</option>
                  <option value="unassigned">Unassigned</option>
                  {assignees.map((assignee) => (
                    <option key={assignee.id} value={assignee.id}>{assignee.full_name}</option>
                  ))}
                </select>
              </label>
              <button className="sr-only" type="submit">Search</button>
              {(filters.search || filters.category || filters.assigned_to) && (
                <button className="adm-btn adm-btn-text adm-btn-sm" onClick={clearFilters} type="button">
                  Clear
                </button>
              )}
            </form>

            {assigneesError && (
              <div className="adm-alert is-error adm-alert-row" role="alert">
                <span>{assigneesError}</span>
                <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={refreshAssignees} type="button">
                  Retry assignees
                </button>
              </div>
            )}

            <div className="adm-list">
              <div aria-hidden="true" className="adm-row-head">
                <span>Inquiry</span>
                <span>Category</span>
                <span>Status</span>
                <span>Assigned</span>
                <span>Received</span>
              </div>
              {listError ? (
                <div className="adm-empty" role="alert">
                  <p style={{ margin: 0 }}>{listError}</p>
                  <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={loadList} style={{ marginTop: '14px' }} type="button">
                    Try again
                  </button>
                </div>
              ) : isLoading ? (
                <p className="adm-empty" role="status">
                  Loading inquiries…
                </p>
              ) : inquiries.length === 0 ? (
                <div className="adm-empty">
                  <b>
                    {filters.search || filters.category || filters.assigned_to
                      ? 'No inquiries match.'
                      : filters.status === 'open'
                        ? 'Nothing open. All caught up.'
                        : 'No inquiries here yet.'}
                  </b>
                </div>
              ) : (
                <ul>
                  {inquiries.map((inquiry) => {
                    const assigneeLabel = getInquiryAssigneeLabel(inquiry)
                    return (
                      <li key={inquiry.id}>
                        <button
                          className={`adm-row ${inquiry.status === 'new' ? 'is-new' : ''}`}
                          onClick={() => openInquiry(inquiry.id)}
                          type="button"
                        >
                          <span className="who">
                            <b>{inquiry.name}</b>
                            <span className="sj">{inquiry.subject}</span>
                          </span>
                          <span className="cat">{inquiry.category}</span>
                          <span className="st"><InquiryStateBadge status={inquiry.status} /></span>
                          <span className={`asg ${inquiry.assigned_to ? '' : 'is-none'}`}>
                            {assigneeLabel}
                          </span>
                          <time className="rc" dateTime={inquiry.created_at}>
                            {formatInquiryDate(inquiry.created_at)}
                          </time>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}

              {pagination.totalPages > 1 && (
                <div className="adm-pager">
                  <span>
                    Page {pagination.page} of {pagination.totalPages}
                  </span>
                  <div className="b">
                    <button
                      className="adm-btn adm-btn-soft adm-btn-sm"
                      disabled={isLoading || page <= 1}
                      onClick={() => setPage((current) => Math.max(1, current - 1))}
                      type="button"
                    >
                      Previous
                    </button>
                    <button
                      className="adm-btn adm-btn-soft adm-btn-sm"
                      disabled={isLoading || page >= pagination.totalPages}
                      onClick={() => setPage((current) => current + 1)}
                      type="button"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </AdminLayout>
  )
}

export default InquiryManagement
