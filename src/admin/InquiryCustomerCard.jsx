import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import Icon from '../components/Icon.jsx'
import { customerLimits } from '../../shared/customerSpec.js'
import { projectLimits, projectStatusLabel, projectTypes } from '../../shared/projectSpec.js'
import CustomerForm from './CustomerForm.jsx'
import {
  addCustomerContact,
  createCustomerFromInquiry,
  createProjectFromInquiry,
  linkInquiryCustomer,
  loadCustomersAccess,
  loadInquiryCustomer,
  pickCustomers,
} from './customersApi.js'
import { contactsFromInquiry, describeCustomerError, describeMatch, isUnknownOutcome, primaryContacts, sameContact, unknownOutcomeMessage } from './customers.js'

// What of the inquiry's email and phone a customer does not have yet.
function newContactsFor(customer, inquiry) {
  const contacts = Array.isArray(customer?.contacts) ? customer.contacts : []
  return contactsFromInquiry(inquiry).filter((wanted) => !contacts.some((c) => sameContact(c, wanted)))
}

function CustomerLine({ customer, children }) {
  const shown = primaryContacts(customer)
  return (
    <li className="adm-cu-pick">
      <span className="v">
        <b>{customer.name}</b>
        <small>{[customer.company, ...shown].filter(Boolean).join(' · ') || 'No contacts'}</small>
        {customer.matched_by && <span className="adm-cat">{describeMatch(customer.matched_by)}</span>}
      </span>
      {children}
    </li>
  )
}

// The "Customer" card on an inquiry: the linked customer, possible matches
// (same email or phone, never linked automatically), a manual search, a new
// customer from the inquiry, and projects made from it. The inquiry's own
// name, email and phone are never changed here. Hidden for people without
// customer access and while Customers is switched off.
function InquiryCustomerCard({ inquiryId, request }) {
  const navigate = useNavigate()
  const [access, setAccess] = useState(null)
  const [card, setCard] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState('') // '' | 'search' | 'create' | 'project'
  const [pending, setPending] = useState(null) // { customer, addEmail, addPhone }
  const [unlinking, setUnlinking] = useState(false)
  const [search, setSearch] = useState('')
  const [results, setResults] = useState(null)
  const [project, setProject] = useState(null)
  // A project create whose result is unknown is not offered again; Cancel
  // reloads the card, which lists the project if it was made.
  const [projectUnknown, setProjectUnknown] = useState(false)
  const requestNumber = useRef(0)

  const load = useCallback(async () => {
    const mine = requestNumber.current + 1
    requestNumber.current = mine
    setLoadError('')
    try {
      const allowed = await loadCustomersAccess(request)
      if (requestNumber.current !== mine) return
      setAccess(allowed)
      if (!allowed.enabled || !allowed.canManage) return
      const data = await loadInquiryCustomer(request, inquiryId)
      if (requestNumber.current === mine) setCard(data)
    } catch (error) {
      if (requestNumber.current !== mine) return
      if ([403, 404].includes(error?.status) || error?.code === 'CUSTOMERS_DISABLED') {
        setAccess({ enabled: false })
        return
      }
      setLoadError(describeCustomerError(error, 'Unable to load the customer of this inquiry.'))
    }
  }, [request, inquiryId])

  useEffect(() => {
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [load])

  if (!access && !loadError) return null
  if (access && (!access.enabled || !access.canManage)) return null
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

  const { inquiry, customer } = card

  const run = async (work, done) => {
    if (busy) return false
    setBusy(true)
    setFailure('')
    setNotice('')
    try {
      const message = await work()
      await load()
      // `work` may return a sentence to show; anything else (an API answer)
      // is never rendered.
      setNotice(typeof message === 'string' && message ? message : done)
      return true
    } catch (error) {
      setFailure(describeCustomerError(error))
      if (error?.code === 'LINK_CHANGED') await load()
      return false
    } finally {
      setBusy(false)
    }
  }

  const chooseCustomer = (chosen) => {
    setPending({ customer: chosen, addEmail: false, addPhone: false })
    setFailure('')
  }

  const confirmLink = async () => {
    const ok = await run(async () => {
      const result = await linkInquiryCustomer(request, inquiry.id, {
        customerId: pending.customer.id, expected: customer?.id ?? null, addEmail: pending.addEmail, addPhone: pending.addPhone,
      })
      const added = result.contacts_added?.length ? ` Added as contact: ${result.contacts_added.join(' and ')}.` : ''
      const problems = result.problems?.length ? ` ${result.problems.join(' ')}` : ''
      return `Linked to ${pending.customer.name}.${added}${problems}`
    })
    if (ok) {
      setPending(null)
      setMode('')
      setResults(null)
      setSearch('')
    }
  }

  const runSearch = async (event) => {
    event.preventDefault()
    const text = search.trim()
    if (!text) return
    setFailure('')
    try {
      setResults(await pickCustomers(request, text))
    } catch (error) {
      setFailure(describeCustomerError(error, 'Unable to search customers.'))
    }
  }

  const offered = pending ? newContactsFor(pending.customer, inquiry) : []
  const missing = customer ? newContactsFor(customer, inquiry) : []
  const suggestions = card.suggestions ?? []

  return (
    <div className="adm-card adm-cu-card">
      <h2>Customer <small>Staff confirm every link</small></h2>
      {notice && <p className="adm-cu-ok" role="status">{notice}</p>}
      {failure && <p className="err" role="alert">{failure}</p>}

      {customer ? (
        <div className="adm-cu-linked">
          <Link className="nm" to={`/admin/customers/${encodeURIComponent(customer.id)}`}>
            <Icon name="users" /><b>{customer.name}</b>
          </Link>
          {customer.company && <small>{customer.company}</small>}
          {customer.archived && <span className="adm-tag is-warn">Archived</span>}
          {missing.length > 0 && (
            <div className="adm-cu-missing">
              <p>This inquiry has contact details the customer does not have yet:</p>
              <ul>
                {missing.map((contact) => (
                  <li key={contact.kind}>
                    <span>{contact.value}</span>
                    <button className="adm-link" disabled={busy || customer.archived} onClick={() => run(
                      () => addCustomerContact(request, customer.id, contact),
                      `${contact.kind === 'email' ? 'Email' : 'Phone'} added to ${customer.name}.`,
                    )} type="button">Add as contact</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="adm-cu-acts">
            <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={busy} onClick={() => setMode(mode === 'search' ? '' : 'search')} type="button">Change customer</button>
            <button className="adm-btn adm-btn-text adm-btn-sm" disabled={busy} onClick={() => setUnlinking(true)} type="button">Unlink</button>
          </div>
        </div>
      ) : (
        <p className="adm-p-none">No customer is linked to this inquiry.</p>
      )}

      {!customer && suggestions.length > 0 && (
        <>
          <p className="adm-cu-sub">Possible matches</p>
          <ul className="adm-cu-picks">
            {suggestions.map((row) => (
              <CustomerLine customer={row} key={row.id}>
                <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={busy || row.archived} onClick={() => chooseCustomer(row)} type="button">
                  {row.archived ? 'Archived' : 'Link'}
                </button>
              </CustomerLine>
            ))}
          </ul>
        </>
      )}
      {customer && suggestions.length > 0 && mode === 'search' && (
        <>
          <p className="adm-cu-sub">Other customers with the same email or phone</p>
          <ul className="adm-cu-picks">
            {suggestions.map((row) => (
              <CustomerLine customer={row} key={row.id}>
                <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={busy || row.archived} onClick={() => chooseCustomer(row)} type="button">Link instead</button>
              </CustomerLine>
            ))}
          </ul>
        </>
      )}

      {pending && (
        <div className="adm-cu-confirm" role="group" aria-label="Confirm link">
          <p><b>Link this inquiry to {pending.customer.name}?</b></p>
          {offered.map((contact) => {
            const key = contact.kind === 'email' ? 'addEmail' : 'addPhone'
            return (
              <label className="adm-cu-check" key={contact.kind}>
                <input checked={pending[key]} onChange={(e) => setPending({ ...pending, [key]: e.target.checked })} type="checkbox" />
                <span>Also add the inquiry&apos;s {contact.kind} {contact.value} to this customer</span>
              </label>
            )
          })}
          <p className="adm-help">The inquiry keeps its own name, email and phone.</p>
          <div className="adm-cu-acts">
            <button className="adm-btn adm-btn-dark adm-btn-sm" disabled={busy} onClick={confirmLink} type="button">{busy ? 'Linking…' : 'Confirm link'}</button>
            <button className="adm-btn adm-btn-text adm-btn-sm" disabled={busy} onClick={() => setPending(null)} type="button">Cancel</button>
          </div>
        </div>
      )}

      {!pending && mode !== 'create' && mode !== 'project' && (
        <>
          {(mode === 'search' || !customer) && (
            <form className="adm-cu-search" onSubmit={runSearch}>
              <label className="adm-label" htmlFor={`customer-search-${inquiry.id}`}>Find a customer</label>
              <div className="row">
                <input className="adm-input" id={`customer-search-${inquiry.id}`} maxLength={customerLimits.search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email or phone" value={search} />
                <button aria-label="Search customers" className="adm-btn adm-btn-soft adm-btn-sm" type="submit"><Icon name="search" /></button>
              </div>
            </form>
          )}
          {results && (
            results.length === 0 ? <p className="adm-p-none">No active customer matches.</p> : (
              <ul className="adm-cu-picks">
                {results.filter((row) => row.id !== customer?.id).map((row) => (
                  <CustomerLine customer={row} key={row.id}>
                    <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={busy} onClick={() => chooseCustomer(row)} type="button">Link</button>
                  </CustomerLine>
                ))}
              </ul>
            )
          )}
          {!customer && (
            <button className="adm-btn adm-btn-dark adm-btn-sm adm-cu-wide" disabled={busy} onClick={() => setMode('create')} type="button">
              <Icon name="plus" />Create customer from this inquiry
            </button>
          )}
        </>
      )}

      {mode === 'create' && (
        <CustomerForm
          initial={{ name: inquiry.name }}
          initialContacts={contactsFromInquiry(inquiry)}
          note={<p className="adm-help">Filled in from the inquiry. Change anything you like; the inquiry itself stays as it is.</p>}
          onCancel={() => {
            setMode('')
            load()
          }}
          onSubmit={async (values, contacts) => {
            const saved = await createCustomerFromInquiry(request, inquiry.id, values, contacts)
            setMode('')
            await load()
            setNotice(`Customer ${saved.name ?? values.name} created and linked.`)
          }}
          submitLabel="Create and link"
          title="New customer"
        />
      )}

      {card.projects !== undefined && (access?.projects || card.projects.length > 0) && (
        <div className="adm-cu-projects">
          <p className="adm-cu-sub">Projects from this inquiry</p>
          {card.projects.length === 0 ? <p className="adm-p-none">None yet.</p> : (
            <ul className="adm-cu-picks">
              {card.projects.map((row) => (
                <li className="adm-cu-pick" key={row.id}>
                  <Link className="v" to={`/admin/projects/${encodeURIComponent(row.id)}`}>
                    <b>{row.name}</b>
                    <small>{projectStatusLabel(row.status)}</small>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {card.can_edit_projects && access?.projects && mode !== 'project' && !pending && (
            <button className="adm-btn adm-btn-soft adm-btn-sm adm-cu-wide" disabled={busy} onClick={() => {
              setProject({ name: inquiry.subject.slice(0, projectLimits.name), project_type: '', location: '', description: '', linkCustomer: Boolean(customer) })
              setMode('project')
            }} type="button"><Icon name="project" />Create project from inquiry</button>
          )}
        </div>
      )}

      {mode === 'project' && project && (
        <form className="adm-cu-confirm" onSubmit={async (event) => {
          event.preventDefault()
          if (busy || projectUnknown) return
          if (!project.name.trim() || !project.project_type) {
            setFailure('Give the project a name and a type.')
            return
          }
          setBusy(true)
          setFailure('')
          try {
            const created = await createProjectFromInquiry(request, inquiry.id, {
              name: project.name.trim(), project_type: project.project_type, location: project.location.trim(), description: project.description.trim(),
            }, Boolean(customer) && project.linkCustomer)
            navigate(`/admin/projects/${encodeURIComponent(created.project_id)}`)
          } catch (error) {
            if (isUnknownOutcome(error)) {
              setProjectUnknown(true)
              setFailure(unknownOutcomeMessage('the project'))
            } else {
              setFailure(describeCustomerError(error, 'The project could not be created.'))
            }
            setBusy(false)
          }
        }}>
          <p><b>New project from this inquiry</b></p>
          <label className="adm-label" htmlFor="inq-project-name">Project name *</label>
          <input className="adm-input" id="inq-project-name" maxLength={projectLimits.name} onChange={(e) => setProject({ ...project, name: e.target.value })} value={project.name} />
          <label className="adm-label" htmlFor="inq-project-type">Type *</label>
          <select className="adm-select" id="inq-project-type" onChange={(e) => setProject({ ...project, project_type: e.target.value })} value={project.project_type}>
            <option value="">Choose a type</option>
            {projectTypes.map((type) => <option key={type.key} value={type.key}>{type.label}</option>)}
          </select>
          <label className="adm-label" htmlFor="inq-project-location">Location</label>
          <input className="adm-input" id="inq-project-location" maxLength={projectLimits.location} onChange={(e) => setProject({ ...project, location: e.target.value })} value={project.location} />
          <label className="adm-label" htmlFor="inq-project-description">Description</label>
          <textarea className="adm-textarea" id="inq-project-description" maxLength={projectLimits.description} onChange={(e) => setProject({ ...project, description: e.target.value })} value={project.description} />
          {customer && (
            <label className="adm-cu-check">
              <input checked={project.linkCustomer} onChange={(e) => setProject({ ...project, linkCustomer: e.target.checked })} type="checkbox" />
              <span>Link the project to {customer.name}</span>
            </label>
          )}
          <p className="adm-help">The project starts as Planning and stays internal. Nothing appears on the website.</p>
          <div className="adm-cu-acts">
            <button className="adm-btn adm-btn-dark adm-btn-sm" disabled={busy || projectUnknown} type="submit">{busy ? 'Creating…' : 'Create project'}</button>
            <button className="adm-btn adm-btn-text adm-btn-sm" disabled={busy} onClick={() => {
              setMode('')
              setFailure('')
              if (projectUnknown) {
                setProjectUnknown(false)
                load()
              }
            }} type="button">Cancel</button>
          </div>
        </form>
      )}

      <ConfirmationDialog
        confirmLabel="Unlink"
        description={customer ? `The inquiry will no longer be linked to ${customer.name}. The customer, its contacts and the inquiry all stay.` : ''}
        isProcessing={busy}
        onCancel={() => setUnlinking(false)}
        onConfirm={async () => {
          await run(() => linkInquiryCustomer(request, inquiry.id, { customerId: null, expected: customer.id }), 'Customer unlinked.')
          setUnlinking(false)
        }}
        open={unlinking}
        title="Unlink this customer?"
        warning="Nothing is deleted. The unlink is recorded in the customer's history."
      />
    </div>
  )
}

export default InquiryCustomerCard
