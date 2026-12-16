import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import { useAuth } from '../auth/useAuth.js'
import { customerLimits } from '../../shared/customerSpec.js'
import AdminLayout from './AdminLayout.jsx'
import { PageHeader } from './AdminUi.jsx'
import CustomerDetails from './CustomerDetails.jsx'
import CustomerForm from './CustomerForm.jsx'
import { createCustomer, loadCustomers, loadCustomersAccess, loadCustomerSummary } from './customersApi.js'
import {
  customerFilterOptions,
  describeCustomerError,
  describeCustomerListEmpty,
  initialCustomerFilters,
  primaryContacts,
} from './customers.js'
import { formatProjectTimestamp, pageCount } from './projects.js'

const footer = <p className="adm-foot">Braunwork Builders Corporation · Customer Management</p>

// Customer Management: the list (search, Active/Archived/All), a new
// customer, and one customer's profile. Only administrators and staff who
// manage inquiries see customers; the server and the database check every
// request again.
function CustomerManagement() {
  const { request } = useAuth()
  const navigate = useNavigate()
  const { customerId } = useParams()
  const [access, setAccess] = useState(null)
  const [accessError, setAccessError] = useState('')
  const [filters, setFilters] = useState(initialCustomerFilters)
  const [searchInput, setSearchInput] = useState('')
  const [page, setPage] = useState(1)
  const [list, setList] = useState({ items: [], total: 0, page_size: 20 })
  const [isLoading, setIsLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [summary, setSummary] = useState(null)
  const [createdNotice, setCreatedNotice] = useState(null) // { id, text }
  const listRequest = useRef(0)

  const checkAccess = useCallback(async () => {
    setAccessError('')
    try {
      setAccess(await loadCustomersAccess(request))
    } catch (error) {
      setAccessError(describeCustomerError(error, 'Unable to check customer access. Please try again.'))
    }
  }, [request])

  useEffect(() => {
    const timer = setTimeout(checkAccess, 0)
    return () => clearTimeout(timer)
  }, [checkAccess])

  const loadList = useCallback(async () => {
    const mine = listRequest.current + 1
    listRequest.current = mine
    setIsLoading(true)
    setListError('')
    try {
      const data = await loadCustomers(request, { ...filters, page })
      if (listRequest.current === mine) setList(data)
    } catch (error) {
      if (listRequest.current === mine) setListError(describeCustomerError(error, 'Unable to load customers. Please try again.'))
    } finally {
      if (listRequest.current === mine) setIsLoading(false)
    }
  }, [request, filters, page])

  const loadSummary = useCallback(async () => {
    try {
      setSummary(await loadCustomerSummary(request))
    } catch {
      setSummary(null)
    }
  }, [request])

  const ready = access?.enabled === true && access.canManage
  const showingList = ready && !customerId

  useEffect(() => {
    if (!showingList) return undefined
    const timer = setTimeout(loadList, 0)
    return () => clearTimeout(timer)
  }, [showingList, loadList])

  useEffect(() => {
    if (!showingList) return undefined
    const timer = setTimeout(loadSummary, 0)
    return () => clearTimeout(timer)
  }, [showingList, loadSummary])

  const applyFilters = (next) => {
    setIsLoading(true)
    setPage(1)
    setFilters(next)
  }

  const changePage = (next) => {
    setIsLoading(true)
    setPage(next)
  }

  const backToList = () => {
    setCreatedNotice(null)
    navigate('/admin/customers')
  }

  const shell = (children) => <AdminLayout>{children}</AdminLayout>

  if (accessError) {
    return shell(
      <>
        <PageHeader crumb="Customer Management" title="Customers" />
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{accessError}</span>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={checkAccess} type="button">Try again</button>
        </div>
        {footer}
      </>,
    )
  }

  if (!access) {
    return shell(
      <>
        <PageHeader crumb="Customer Management" title="Customers" />
        <p className="adm-empty" role="status" style={{ borderTop: 0 }}>Loading…</p>
      </>,
    )
  }

  if (!access.enabled) {
    return shell(
      <>
        <PageHeader crumb="Customer Management" title="Customers" />
        <p className="adm-notice">
          <Icon name="info" />
          <span><b>Customer management is not switched on yet.</b> It becomes available once the administrator has set it up.</span>
        </p>
        {footer}
      </>,
    )
  }

  if (!access.canManage) {
    return shell(
      <>
        <PageHeader crumb="Customer Management" title="Customers" />
        <p className="adm-notice">
          <Icon name="lock" />
          <span><b>No customer access.</b> Customers are shown to administrators and to staff who manage inquiries. Ask an administrator if you need it.</span>
        </p>
        {footer}
      </>,
    )
  }

  if (customerId === 'new') {
    return shell(
      <>
        <button className="adm-back" onClick={backToList} type="button"><Icon name="arrowLeft" />All customers</button>
        <CustomerForm
          onCancel={backToList}
          onSubmit={async (customer, contacts) => {
            const saved = await createCustomer(request, customer, contacts)
            setCreatedNotice({ id: saved.id, text: 'Customer created.' })
            navigate(`/admin/customers/${encodeURIComponent(saved.id)}`, { replace: true })
          }}
          submitLabel="Create customer"
          title="New customer"
        />
        {footer}
      </>,
    )
  }

  if (customerId) {
    return shell(
      <CustomerDetails
        access={access}
        customerId={customerId}
        initialNotice={createdNotice?.id === customerId ? createdNotice.text : ''}
        key={customerId}
        onBack={backToList}
        request={request}
      />,
    )
  }

  const totalPages = pageCount(list.total, list.page_size)
  const empty = describeCustomerListEmpty(filters)
  const countText = `${list.total} ${list.total === 1 ? 'customer' : 'customers'}`
  const tiles = [
    { key: 'active', label: 'Active', count: summary?.active },
    { key: 'archived', label: 'Archived', count: summary?.archived },
    { key: 'all', label: 'All', count: summary?.total },
  ]

  return shell(
    <>
      <PageHeader
        actions={(
          <button className="adm-btn adm-btn-bronze" onClick={() => navigate('/admin/customers/new')} type="button">
            <Icon name="plus" />
            New customer
          </button>
        )}
        crumb="Customer Management"
        description="The people and companies Braunwork works with: their contacts, private notes, inquiries and projects. Internal only."
        title="Customers"
      />

      <section aria-label="Customers by state" className="adm-stats adm-cu-stats">
        {tiles.map((tile) => (
          <button
            aria-pressed={filters.filter === tile.key}
            className={`adm-card adm-stat adm-p-stat ${tile.key === 'all' ? 'is-total' : ''}`}
            key={tile.key}
            onClick={() => applyFilters({ ...filters, filter: tile.key })}
            type="button"
          >
            <span className="k">{tile.label}</span>
            <b>{tile.count ?? '–'}</b>
          </button>
        ))}
      </section>

      <section aria-label="Customer list and search">
        <form className="adm-cu-filters" onSubmit={(event) => { event.preventDefault(); applyFilters({ ...filters, search: searchInput.trim() }) }}>
          <label>
            <span className="adm-label">Search</span>
            <input
              className="adm-input"
              maxLength={customerLimits.search}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Name, company, location, email or phone"
              value={searchInput}
            />
          </label>
          <label>
            <span className="adm-label">Show</span>
            <select className="adm-select" onChange={(event) => applyFilters({ ...filters, filter: event.target.value })} value={filters.filter}>
              {customerFilterOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <button className="adm-btn adm-btn-dark" type="submit"><Icon name="search" />Search</button>
          <button className="adm-btn adm-btn-text" onClick={() => { setSearchInput(''); applyFilters(initialCustomerFilters) }} type="button">Clear</button>
        </form>

        <div aria-busy={isLoading} className="adm-card adm-list">
          <div aria-hidden="true" className="adm-cu-row-head">
            <span>Customer</span>
            <span>Contacts</span>
            <span>Location</span>
            <span>Last updated</span>
            <span />
          </div>
          {listError ? (
            <div className="adm-empty" role="alert">
              <p style={{ margin: 0, color: 'var(--brown)' }}>{listError}</p>
              <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={loadList} style={{ marginTop: '14px' }} type="button">Try again</button>
            </div>
          ) : isLoading ? (
            <p className="adm-empty" role="status">Loading customers…</p>
          ) : list.items.length === 0 ? (
            <div className="adm-empty">
              <b>{empty.title}</b>
              <p style={{ margin: '6px 0 0' }}>{empty.text}</p>
            </div>
          ) : (
            <ul>
              {list.items.map((customer) => (
                <li key={customer.id}>
                  <button className="adm-cu-row" onClick={() => navigate(`/admin/customers/${encodeURIComponent(customer.id)}`)} type="button">
                    <span className="nm">
                      <b>{customer.name}</b>
                      <small>
                        {customer.company || 'No company'}
                        {customer.archived && <span className="adm-tag is-warn">Archived</span>}
                      </small>
                    </span>
                    <span className="ct">
                      {primaryContacts(customer).map((value) => <small key={value}>{value}</small>)}
                      {primaryContacts(customer).length === 0 && <small className="adm-p-unset">No contacts</small>}
                    </span>
                    <span className="lo">{customer.location || <span className="adm-p-unset">Not set</span>}</span>
                    <span className="dt">{formatProjectTimestamp(customer.updated_at)}</span>
                    <Icon className="chev" name="chevron" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="adm-pager">
            <span aria-live="polite">
              {isLoading ? 'Loading…' : countText}
              {!isLoading && totalPages > 0 && <> · Page {page} of {totalPages}</>}
            </span>
            <div className="b">
              <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={isLoading || page <= 1} onClick={() => changePage(Math.max(1, page - 1))} type="button">Previous</button>
              <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={isLoading || page >= totalPages} onClick={() => changePage(page + 1)} type="button">Next</button>
            </div>
          </div>
        </div>
      </section>
      {footer}
    </>,
  )
}

export default CustomerManagement
