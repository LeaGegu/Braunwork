import { useState } from 'react'
import Icon from '../components/Icon.jsx'
import { customerLimits, validateContacts, validateCustomer } from '../../shared/customerSpec.js'
import { describeCustomerError, isUnknownOutcome, unknownOutcomeMessage } from './customers.js'

const emptyContact = () => ({ kind: 'email', value: '', label: '' })

// Contact errors come numbered by the list that was sent (empty rows left
// out); put each back on the row the person sees.
function errorsOnRows(errors, sentRows) {
  if (!errors || typeof errors !== 'object') return {}
  return Object.fromEntries(Object.entries(errors).map(([key, value]) => (
    /^\d+$/.test(key) && sentRows[Number(key)] !== undefined ? [sentRows[Number(key)], value] : [key, value]
  )))
}

// The details of a customer (name, company, location, private notes) and,
// for a NEW customer, its first contacts. Used on the Customers page and
// on an inquiry ("Create customer from this inquiry"). `onSubmit(customer,
// contacts)` does the saving and may throw; its message is shown here.
function CustomerForm({ initial = null, initialContacts = [], withContacts = true, title, submitLabel, onSubmit, onCancel, note = null }) {
  const [values, setValues] = useState({
    name: initial?.name ?? '', company: initial?.company ?? '', location: initial?.location ?? '', notes: initial?.notes ?? '',
  })
  const [contacts, setContacts] = useState(initialContacts.map((c) => ({ ...c })))
  const [errors, setErrors] = useState({})
  const [contactErrors, setContactErrors] = useState({})
  const [failure, setFailure] = useState('')
  const [saving, setSaving] = useState(false)
  // After an unknown result the same save is not offered again: the record
  // may exist already. Cancel shows the current state.
  const [unknown, setUnknown] = useState(false)

  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }))
  const setContact = (index, key, value) => setContacts((list) => list.map((c, i) => (i === index ? { ...c, [key]: value } : c)))

  const submit = async (event) => {
    event.preventDefault()
    if (saving || unknown) return
    setFailure('')
    const checked = validateCustomer(values)
    const sentRows = contacts.flatMap((c, index) => (c.value.trim() !== '' ? [index] : []))
    const listed = withContacts ? validateContacts(sentRows.map((index) => contacts[index])) : { value: [], errors: {} }
    setErrors(checked.errors)
    setContactErrors(errorsOnRows(listed.errors, sentRows))
    if (Object.keys(checked.errors).length || Object.keys(listed.errors).length) return
    setSaving(true)
    try {
      await onSubmit(checked.value, listed.value)
    } catch (error) {
      if (isUnknownOutcome(error)) {
        setUnknown(true)
        setFailure(unknownOutcomeMessage(initial?.id ? 'the change' : 'the customer'))
        setSaving(false)
        return
      }
      if (error?.errors) {
        const { contacts: refused, ...fields } = error.errors
        setErrors(fields)
        setContactErrors(errorsOnRows(refused, sentRows))
      }
      setFailure(describeCustomerError(error, 'The customer could not be saved. Please try again.'))
      setSaving(false)
    }
  }

  const field = (key, label, { max, placeholder, required = false } = {}) => (
    <div>
      <label className="adm-label" htmlFor={`customer-${key}`}>{label}{required ? ' *' : ''}</label>
      <input aria-invalid={Boolean(errors[key])} className="adm-input" id={`customer-${key}`} maxLength={max} onChange={set(key)} placeholder={placeholder} value={values[key]} />
      {errors[key] && <p className="adm-field-error">{errors[key]}</p>}
    </div>
  )

  return (
    <form className="adm-card adm-p-form adm-cu-form" noValidate onSubmit={submit}>
      {title && <h2 className="adm-cu-h">{title}</h2>}
      {note}
      <div className="adm-cu-grid">
        {field('name', 'Name', { max: customerLimits.name, placeholder: 'Full name of the customer', required: true })}
        {field('company', 'Company', { max: customerLimits.company, placeholder: 'Optional' })}
        <div className="full">
          <label className="adm-label" htmlFor="customer-location">Location</label>
          <input aria-invalid={Boolean(errors.location)} className="adm-input" id="customer-location" maxLength={customerLimits.location} onChange={set('location')} placeholder="City or area (optional)" value={values.location} />
          {errors.location && <p className="adm-field-error">{errors.location}</p>}
        </div>
        <div className="full adm-p-private">
          <label className="adm-label" htmlFor="customer-notes"><Icon name="lock" /> Private notes · staff only</label>
          <textarea aria-invalid={Boolean(errors.notes)} className="adm-textarea" id="customer-notes" maxLength={customerLimits.notes} onChange={set('notes')} value={values.notes} />
          {errors.notes && <p className="adm-field-error">{errors.notes}</p>}
        </div>
      </div>

      {withContacts && (
        <fieldset className="adm-cu-contacts">
          <legend className="adm-label">Contacts</legend>
          {contacts.length === 0 && <p className="adm-p-none">No contacts yet. Add an email address or phone number.</p>}
          {contacts.map((contact, index) => (
            <div className="adm-cu-crow" key={index}>
              <select aria-label={`Contact ${index + 1} kind`} className="adm-select" onChange={(e) => setContact(index, 'kind', e.target.value)} value={contact.kind}>
                <option value="email">Email</option>
                <option value="phone">Phone</option>
              </select>
              <input aria-invalid={Boolean(contactErrors[index]?.value)} aria-label={`Contact ${index + 1}`} className="adm-input" maxLength={contact.kind === 'email' ? customerLimits.emailLength : customerLimits.phoneLength}
                onChange={(e) => setContact(index, 'value', e.target.value)} placeholder={contact.kind === 'email' ? 'name@example.com' : '0917 123 4567'} value={contact.value} />
              <input aria-label={`Contact ${index + 1} label`} className="adm-input" maxLength={customerLimits.label} onChange={(e) => setContact(index, 'label', e.target.value)} placeholder="Label (optional)" value={contact.label} />
              <button aria-label={`Remove contact ${index + 1}`} className="adm-btn adm-btn-text adm-btn-sm" onClick={() => {
                setContacts((list) => list.filter((_, i) => i !== index))
                setContactErrors({})
              }} type="button">
                <Icon name="close" />
              </button>
              {(contactErrors[index]?.value || contactErrors[index]?.label) && (
                <p className="adm-field-error full">{contactErrors[index].value ?? contactErrors[index].label}</p>
              )}
            </div>
          ))}
          {contacts.length < customerLimits.contactsPerCustomer && (
            <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => setContacts((list) => [...list, emptyContact()])} type="button">
              <Icon name="plus" /> Add contact
            </button>
          )}
          {contactErrors.form && <p className="adm-field-error">{contactErrors.form}</p>}
          <p className="adm-help">The same email or phone may belong to several customers (for example a family). Nothing is linked automatically.</p>
        </fieldset>
      )}

      {failure && <p className="adm-alert is-error" role="alert">{failure}</p>}
      <div className="adm-p-form-acts">
        <button className="adm-btn adm-btn-bronze" disabled={saving || unknown} type="submit">{saving ? 'Saving…' : submitLabel}</button>
        <button className="adm-btn adm-btn-soft" disabled={saving} onClick={onCancel} type="button">Cancel</button>
      </div>
    </form>
  )
}

export default CustomerForm
