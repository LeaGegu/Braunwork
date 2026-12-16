import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import Icon from '../components/Icon.jsx'
import { customerLimits, validateContact } from '../../shared/customerSpec.js'
import { projectStatusLabel, projectTypeLabel } from '../../shared/projectSpec.js'
import CustomerForm from './CustomerForm.jsx'
import { addCustomerContact, loadCustomer, removeCustomerContact, updateCustomer, updateCustomerContact } from './customersApi.js'
import { contactKindLabel, describeActivity, describeCustomerError } from './customers.js'
import { formatProjectTimestamp } from './projects.js'

const statusLabels = { new: 'New', in_progress: 'In progress', waiting: 'Waiting', resolved: 'Resolved', archived: 'Archived' }

function ContactRow({ contact, busy, onSave, onRemove }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(contact.value)
  const [label, setLabel] = useState(contact.label)
  const [problem, setProblem] = useState('')

  const save = async (event) => {
    event.preventDefault()
    const checked = validateContact({ kind: contact.kind, value, label })
    if (Object.keys(checked.errors).length) {
      setProblem(checked.errors.value ?? checked.errors.label)
      return
    }
    setProblem('')
    const ok = await onSave(contact, { value: checked.value.value, label: checked.value.label })
    if (ok) setEditing(false)
  }

  if (editing) {
    return (
      <li className="adm-cu-contact is-editing">
        <form className="adm-cu-crow" onSubmit={save}>
          <span className="adm-cat">{contactKindLabel(contact.kind)}</span>
          <input aria-label="Contact" className="adm-input" onChange={(e) => setValue(e.target.value)} value={value} />
          <input aria-label="Label" className="adm-input" maxLength={customerLimits.label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (optional)" value={label} />
          <span className="acts">
            <button className="adm-btn adm-btn-dark adm-btn-sm" disabled={busy} type="submit">Save</button>
            <button className="adm-btn adm-btn-text adm-btn-sm" disabled={busy} onClick={() => { setEditing(false); setValue(contact.value); setLabel(contact.label); setProblem('') }} type="button">Cancel</button>
          </span>
          {problem && <p className="adm-field-error full">{problem}</p>}
        </form>
      </li>
    )
  }
  return (
    <li className="adm-cu-contact">
      <Icon name={contact.kind === 'email' ? 'mail' : 'phone'} />
      <span className="v">
        {contact.kind === 'email' ? <a href={`mailto:${contact.value}`}>{contact.value}</a> : <a href={`tel:${contact.value.replace(/[^0-9+]/g, '')}`}>{contact.value}</a>}
        {contact.label && <small>{contact.label}</small>}
      </span>
      <span className="acts">
        <button className="adm-link" disabled={busy} onClick={() => setEditing(true)} type="button">Edit</button>
        <button className="adm-link" disabled={busy} onClick={() => onRemove(contact)} type="button">Remove</button>
      </span>
    </li>
  )
}

function CustomerDetails({ customerId, access, request, onBack, initialNotice = '' }) {
  const [customer, setCustomer] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [notice, setNotice] = useState(initialNotice)
  const [failure, setFailure] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [removing, setRemoving] = useState(null)
  const [newContact, setNewContact] = useState({ kind: 'email', value: '', label: '' })
  const [contactProblem, setContactProblem] = useState('')
  const requestNumber = useRef(0)

  const load = useCallback(async () => {
    const mine = requestNumber.current + 1
    requestNumber.current = mine
    setLoadError(null)
    try {
      const data = await loadCustomer(request, customerId)
      if (requestNumber.current === mine) setCustomer(data)
    } catch (error) {
      if (requestNumber.current !== mine) return
      setLoadError({ notFound: error.status === 404, message: error.status === 404 ? 'This customer could not be found.' : describeCustomerError(error, 'Unable to load the customer. Please try again.') })
    }
  }, [request, customerId])

  useEffect(() => {
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [load])

  // Runs one change; on success reloads the customer (contacts, history).
  const change = async (run, done) => {
    if (busy) return false
    setBusy(true)
    setFailure('')
    setNotice('')
    try {
      await run()
      await load()
      if (done) setNotice(done)
      return true
    } catch (error) {
      setFailure(describeCustomerError(error))
      if (error?.code === 'CUSTOMER_CHANGED') await load()
      return false
    } finally {
      setBusy(false)
    }
  }

  if (loadError) {
    return (
      <div className="adm-card" role="alert" style={{ padding: '28px' }}>
        <p className="adm-alert is-error" style={{ marginTop: 0 }}>{loadError.message}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '16px' }}>
          {!loadError.notFound && <button className="adm-btn adm-btn-dark adm-btn-sm" onClick={load} type="button">Try again</button>}
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={onBack} type="button">Back to customers</button>
        </div>
      </div>
    )
  }
  if (!customer) return <p className="adm-empty" role="status" style={{ borderTop: 0 }}>Loading customer…</p>

  if (editing) {
    return (
      <CustomerForm
        initial={customer}
        onCancel={() => {
          // Reload, so a later edit starts from what is stored now.
          setEditing(false)
          load()
        }}
        onSubmit={async (values) => {
          const changes = Object.fromEntries(Object.entries(values).filter(([key, value]) => customer[key] !== value))
          try {
            if (Object.keys(changes).length) await updateCustomer(request, customer.id, customer.updated_at, changes)
          } catch (error) {
            if (error?.code !== 'CUSTOMER_CHANGED') throw error
            // Someone else saved first: never send this form's older
            // values over theirs. Show what is stored now instead.
            setEditing(false)
            await load()
            setNotice('')
            setFailure(describeCustomerError(error))
            return
          }
          setEditing(false)
          await load()
          setFailure('')
          setNotice(Object.keys(changes).length ? 'Changes saved.' : 'Nothing changed.')
        }}
        submitLabel="Save changes"
        title="Edit customer"
        withContacts={false}
      />
    )
  }

  const addContact = async (event) => {
    event.preventDefault()
    const checked = validateContact(newContact)
    if (Object.keys(checked.errors).length) {
      setContactProblem(checked.errors.value ?? checked.errors.label ?? 'Check the contact.')
      return
    }
    setContactProblem('')
    const ok = await change(() => addCustomerContact(request, customer.id, checked.value), 'Contact added.')
    if (ok) setNewContact({ kind: newContact.kind, value: '', label: '' })
  }

  return (
    <section>
      <button className="adm-back" onClick={onBack} type="button"><Icon name="arrowLeft" />All customers</button>

      <div className="adm-card adm-p-head">
        <div style={{ minWidth: 0 }}>
          <p className="nm">{customer.company || 'Customer'}</p>
          <h1>{customer.name}</h1>
          <div className="adm-meta">
            {customer.archived && <span className="adm-tag is-warn">Archived</span>}
            {customer.location && <span className="m"><Icon name="pin" />{customer.location}</span>}
            <span className="m"><Icon name="inbox" />{customer.inquiries.length} {customer.inquiries.length === 1 ? 'inquiry' : 'inquiries'}</span>
            {access.projects && <span className="m"><Icon name="project" />{customer.projects.length} {customer.projects.length === 1 ? 'project' : 'projects'}</span>}
          </div>
        </div>
        <div className="adm-cu-head-acts">
          <button className="adm-btn adm-btn-dark" disabled={busy} onClick={() => { setNotice(''); setEditing(true) }} type="button">Edit details</button>
          <button className="adm-btn adm-btn-soft" disabled={busy} onClick={() => setArchiving(true)} type="button">{customer.archived ? 'Unarchive' : 'Archive'}</button>
        </div>
      </div>

      {notice && <p className="adm-alert is-success" role="status">{notice}</p>}
      {failure && <p className="adm-alert is-error" role="alert">{failure}</p>}
      {customer.archived && (
        <p className="adm-notice" style={{ marginTop: '16px' }}>
          <Icon name="info" />
          <span><b>Archived.</b> Everything stays readable, but this customer cannot be linked to another inquiry or project until it is unarchived.</span>
        </p>
      )}

      <div className="adm-dg">
        <div>
          <section aria-labelledby="customer-contacts-heading" className="adm-card adm-p-sect">
            <div className="adm-card-h"><h2 id="customer-contacts-heading">Contacts</h2><small>{customer.contacts.length} of {customerLimits.contactsPerCustomer}</small></div>
            <div className="adm-p-sect-b">
              {customer.contacts.length === 0 ? <p className="adm-p-none">No contacts yet.</p> : (
                <ul className="adm-cu-contact-list">
                  {customer.contacts.map((contact) => (
                    <ContactRow busy={busy} contact={contact} key={`${contact.id}-${contact.updated_at}`}
                      onRemove={(target) => setRemoving(target)}
                      onSave={(target, changes) => change(() => updateCustomerContact(request, customer.id, target.id, changes), 'Contact saved.')} />
                  ))}
                </ul>
              )}
              {customer.contacts.length < customerLimits.contactsPerCustomer && (
                <form className="adm-cu-crow adm-cu-add" onSubmit={addContact}>
                  <select aria-label="New contact kind" className="adm-select" onChange={(e) => setNewContact({ ...newContact, kind: e.target.value })} value={newContact.kind}>
                    <option value="email">Email</option>
                    <option value="phone">Phone</option>
                  </select>
                  <input aria-label="New contact" className="adm-input" onChange={(e) => setNewContact({ ...newContact, value: e.target.value })}
                    placeholder={newContact.kind === 'email' ? 'name@example.com' : '0917 123 4567'} value={newContact.value} />
                  <input aria-label="New contact label" className="adm-input" maxLength={customerLimits.label} onChange={(e) => setNewContact({ ...newContact, label: e.target.value })} placeholder="Label (optional)" value={newContact.label} />
                  <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={busy} type="submit"><Icon name="plus" />Add</button>
                  {contactProblem && <p className="adm-field-error full">{contactProblem}</p>}
                </form>
              )}
            </div>
          </section>

          <section aria-labelledby="customer-notes-heading" className="adm-card adm-p-sect adm-sect is-em">
            <div className="adm-card-h"><h2 id="customer-notes-heading">Private notes</h2><small><Icon name="lock" /> Staff only</small></div>
            <div className="adm-p-sect-b">
              {customer.notes ? <p className="adm-body">{customer.notes}</p> : <p className="adm-p-none">No notes yet.</p>}
            </div>
          </section>

          <section aria-labelledby="customer-inquiries-heading" className="adm-card adm-p-sect">
            <div className="adm-card-h"><h2 id="customer-inquiries-heading">Inquiries</h2><small>Linked by staff from the inquiry page</small></div>
            <div className="adm-p-sect-b">
              {customer.inquiries.length === 0 ? <p className="adm-p-none">No inquiry is linked to this customer.</p> : (
                <ul className="adm-cu-links">
                  {customer.inquiries.map((inquiry) => (
                    <li key={inquiry.id}>
                      <Link to={`/admin/inquiries/${encodeURIComponent(inquiry.id)}`}>
                        <b>{inquiry.subject}</b>
                        <small>{inquiry.name} · {inquiry.email} · {formatProjectTimestamp(inquiry.created_at)}</small>
                      </Link>
                      <span className="adm-cat">{statusLabels[inquiry.status] ?? inquiry.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {access.projects && (
            <section aria-labelledby="customer-projects-heading" className="adm-card adm-p-sect">
              <div className="adm-card-h"><h2 id="customer-projects-heading">Projects</h2><small>Linked on the project or created from an inquiry</small></div>
              <div className="adm-p-sect-b">
                {customer.projects.length === 0 ? <p className="adm-p-none">No project is linked to this customer.</p> : (
                  <ul className="adm-cu-links">
                    {customer.projects.map((project) => (
                      <li key={project.id}>
                        <Link to={`/admin/projects/${encodeURIComponent(project.id)}`}>
                          <b>{project.name}</b>
                          <small>{projectTypeLabel(project.project_type)}{project.source_inquiry_id ? ' · from an inquiry' : ''}</small>
                        </Link>
                        <span className="adm-cat">{projectStatusLabel(project.status)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}
        </div>

        <aside className="adm-aside">
          <div className="adm-card">
            <h2>Details</h2>
            <dl className="adm-kv">
              <div><dt>Company</dt><dd>{customer.company || <span className="adm-p-unset">Not set</span>}</dd></div>
              <div><dt>Location</dt><dd>{customer.location || <span className="adm-p-unset">Not set</span>}</dd></div>
              <div><dt>Created</dt><dd><time dateTime={customer.created_at}>{formatProjectTimestamp(customer.created_at)}</time></dd></div>
              <div><dt>Last updated</dt><dd><time dateTime={customer.updated_at}>{formatProjectTimestamp(customer.updated_at)}</time></dd></div>
              {customer.archived_at && <div><dt>Archived</dt><dd>{formatProjectTimestamp(customer.archived_at)}</dd></div>}
            </dl>
          </div>
          <div className="adm-card">
            <h2>History <small>Links only</small></h2>
            {customer.activity.length === 0 ? <p className="adm-p-none">Nothing linked or unlinked yet.</p> : (
              <ol className="adm-cu-history">
                {customer.activity.map((row) => (
                  <li key={row.id}>
                    <b>{describeActivity(row)}</b>
                    <small>{row.actor_name} · {formatProjectTimestamp(row.created_at)}</small>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </aside>
      </div>

      <ConfirmationDialog
        confirmLabel={customer.archived ? 'Unarchive' : 'Archive'}
        description={customer.archived
          ? 'The customer becomes active again and can be linked to inquiries and projects.'
          : 'The customer leaves the active list. Contacts, notes, inquiries, projects and history all stay.'}
        isProcessing={busy}
        onCancel={() => setArchiving(false)}
        onConfirm={async () => {
          const next = !customer.archived
          await change(() => updateCustomer(request, customer.id, customer.updated_at, { archived: next }), next ? 'Customer archived.' : 'Customer unarchived.')
          setArchiving(false)
        }}
        open={archiving}
        title={customer.archived ? 'Unarchive this customer?' : 'Archive this customer?'}
        warning="Nothing is deleted."
      />
      <ConfirmationDialog
        confirmLabel="Remove contact"
        description={removing ? `${contactKindLabel(removing.kind)} ${removing.value} will be removed from this customer.` : ''}
        isProcessing={busy}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          await change(() => removeCustomerContact(request, customer.id, removing.id), 'Contact removed.')
          setRemoving(null)
        }}
        open={Boolean(removing)}
        title="Remove this contact?"
        warning="Inquiries keep their own email and phone; nothing else changes."
      />
      <p className="adm-foot">Braunwork Builders Corporation · Customer Management</p>
    </section>
  )
}

export default CustomerDetails
