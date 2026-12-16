import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import { customerLimits } from '../../shared/customerSpec.js'
import { loadCustomer, loadCustomersAccess, loadProjectCustomer, pickCustomers, saveProjectCustomer } from './customersApi.js'
import { describeCustomerError, primaryContacts } from './customers.js'
import { formatProjectTimestamp } from './projects.js'

// The "Customer" card on a project: the project's customer and the inquiry
// it came from. Internal only: it is shown to administrators and staff who
// manage inquiries, and only those who may also edit projects can change
// it. Never part of the project's public website copy.
function ProjectCustomerCard({ projectId, request }) {
  const [card, setCard] = useState(null)
  const [allowed, setAllowed] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [editing, setEditing] = useState(null) // { customer, inquiryId, choices, search, results }
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [notice, setNotice] = useState('')
  const requestNumber = useRef(0)

  const load = useCallback(async () => {
    const mine = requestNumber.current + 1
    requestNumber.current = mine
    setLoadError('')
    try {
      const access = await loadCustomersAccess(request)
      if (requestNumber.current !== mine) return
      if (!access.enabled || !access.canManage || !access.projects) {
        setHidden(true)
        return
      }
      setAllowed(true)
      const data = await loadProjectCustomer(request, projectId)
      if (requestNumber.current === mine) setCard(data)
    } catch (error) {
      if (requestNumber.current !== mine) return
      if ([403, 404].includes(error?.status) || ['CUSTOMERS_DISABLED', 'PROJECTS_DISABLED'].includes(error?.code)) {
        setHidden(true)
        return
      }
      setLoadError(describeCustomerError(error, 'Unable to load the customer of this project.'))
    }
  }, [request, projectId])

  useEffect(() => {
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [load])

  // The inquiries of the chosen customer, offered as the originating
  // inquiry (the current one stays offered even if it belongs elsewhere).
  const inquiriesOf = async (customer) => {
    if (!customer) return []
    try {
      const data = await loadCustomer(request, customer.id)
      return Array.isArray(data.inquiries) ? data.inquiries : []
    } catch {
      return []
    }
  }

  if (hidden || (!allowed && !loadError)) return null
  if (loadError) {
    return (
      <div className="adm-card adm-cu-card">
        <h2>Customer</h2>
        <p className="err" role="alert">{loadError}</p>
        <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={load} type="button">Try again</button>
      </div>
    )
  }
  if (!card) {
    return (
      <div className="adm-card adm-cu-card">
        <h2>Customer</h2>
        <p className="adm-p-none" role="status">Loading…</p>
      </div>
    )
  }

  const startEditing = async () => {
    setNotice('')
    setFailure('')
    const choices = await inquiriesOf(card.customer)
    setEditing({ customer: card.customer, inquiryId: card.source_inquiry?.id ?? '', choices, search: '', results: null })
  }

  const chooseCustomer = async (customer) => {
    const choices = await inquiriesOf(customer)
    setEditing((current) => ({ ...current, customer, choices, results: null, search: '' }))
  }

  const save = async () => {
    if (busy) return
    setBusy(true)
    setFailure('')
    try {
      await saveProjectCustomer(request, projectId, {
        customerId: editing.customer?.id ?? null,
        sourceInquiryId: editing.inquiryId || null,
        expectedUpdatedAt: card.updated_at,
      })
      setEditing(null)
      await load()
      setNotice('Saved.')
    } catch (error) {
      setFailure(describeCustomerError(error))
      if (error?.code === 'LINK_CHANGED') {
        setEditing(null)
        await load()
      }
    } finally {
      setBusy(false)
    }
  }

  const source = card.source_inquiry
  const choices = editing ? [
    ...(source && !editing.choices.some((row) => row.id === source.id) ? [source] : []),
    ...editing.choices,
  ] : []

  return (
    <div className="adm-card adm-cu-card">
      <h2>Customer <small><Icon name="lock" /> Internal</small></h2>
      {notice && <p className="adm-cu-ok" role="status">{notice}</p>}
      {failure && <p className="err" role="alert">{failure}</p>}

      {!editing ? (
        <>
          <dl className="adm-kv">
            <div>
              <dt>Customer</dt>
              <dd>
                {card.customer ? (
                  <>
                    <Link to={`/admin/customers/${encodeURIComponent(card.customer.id)}`}>{card.customer.name}</Link>
                    {card.customer.company && <small>{card.customer.company}</small>}
                    {card.customer.archived && <small>Archived</small>}
                  </>
                ) : <span className="adm-p-unset">None</span>}
              </dd>
            </div>
            <div>
              <dt>From inquiry</dt>
              <dd>
                {source ? (
                  <>
                    <Link to={`/admin/inquiries/${encodeURIComponent(source.id)}`}>{source.subject}</Link>
                    <small>{source.name} · {formatProjectTimestamp(source.created_at)}</small>
                  </>
                ) : <span className="adm-p-unset">None</span>}
              </dd>
            </div>
          </dl>
          {card.can_edit && (
            <button className="adm-btn adm-btn-soft adm-btn-sm adm-cu-wide" onClick={startEditing} type="button">
              {card.customer || source ? 'Change' : 'Link a customer'}
            </button>
          )}
        </>
      ) : (
        <div className="adm-cu-confirm">
          <p className="adm-label">Customer</p>
          {editing.customer ? (
            <div className="adm-cu-chosen">
              <b>{editing.customer.name}</b>
              <button className="adm-link" disabled={busy} onClick={() => setEditing({ ...editing, customer: null, choices: [] })} type="button">Remove</button>
            </div>
          ) : <p className="adm-p-none">No customer.</p>}
          <form className="adm-cu-search" onSubmit={async (event) => {
            event.preventDefault()
            const text = editing.search.trim()
            if (!text) return
            try {
              const results = await pickCustomers(request, text)
              setEditing((current) => ({ ...current, results }))
            } catch (error) {
              setFailure(describeCustomerError(error, 'Unable to search customers.'))
            }
          }}>
            <div className="row">
              <input aria-label="Find a customer" className="adm-input" maxLength={customerLimits.search} onChange={(e) => setEditing({ ...editing, search: e.target.value })} placeholder="Find a customer" value={editing.search} />
              <button aria-label="Search customers" className="adm-btn adm-btn-soft adm-btn-sm" type="submit"><Icon name="search" /></button>
            </div>
          </form>
          {editing.results && (
            editing.results.length === 0 ? <p className="adm-p-none">No active customer matches.</p> : (
              <ul className="adm-cu-picks">
                {editing.results.map((row) => (
                  <li className="adm-cu-pick" key={row.id}>
                    <span className="v"><b>{row.name}</b><small>{[row.company, ...primaryContacts(row)].filter(Boolean).join(' · ')}</small></span>
                    <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={busy} onClick={() => chooseCustomer(row)} type="button">Choose</button>
                  </li>
                ))}
              </ul>
            )
          )}
          <label className="adm-label" htmlFor={`project-source-${projectId}`}>From inquiry</label>
          <select className="adm-select" id={`project-source-${projectId}`} onChange={(e) => setEditing({ ...editing, inquiryId: e.target.value })} value={editing.inquiryId}>
            <option value="">None</option>
            {choices.map((row) => <option key={row.id} value={row.id}>{row.subject} · {row.name}</option>)}
          </select>
          <p className="adm-help">Only the customer&apos;s own inquiries are offered here. To start a project from another inquiry, open that inquiry.</p>
          <div className="adm-cu-acts">
            <button className="adm-btn adm-btn-dark adm-btn-sm" disabled={busy} onClick={save} type="button">{busy ? 'Saving…' : 'Save'}</button>
            <button className="adm-btn adm-btn-text adm-btn-sm" disabled={busy} onClick={() => { setEditing(null); setFailure('') }} type="button">Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}

export default ProjectCustomerCard
