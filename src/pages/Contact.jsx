
import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { inquiryCategories } from '../data/inquiryCategories.js'
import { useSitePhotos } from '../components/useSitePhotos.js'
import {
  emailHref,
  formatPhone,
  instagramUrl,
  phoneHref,
} from '../data/siteContent.js'
import { useSiteContent } from '../components/useSiteContent.js'

const initialForm = {
  name: '',
  email: '',
  phone: '',
  category: '',
  subject: '',
  message: '',
}

// Responses after which the same submission must not be retried as-is.
const answeredStatuses = new Set([400, 409, 410])

function createSubmissionId() {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi?.randomUUID === 'function') {
    return cryptoApi.randomUUID()
  }
  if (typeof cryptoApi?.getRandomValues !== 'function') {
    throw new Error('Secure submission identifiers are unavailable.')
  }

  const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'))
  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join(''),
  ].join('-')
}

function Contact() {
  const { contact } = useSiteContent()
  const [backgroundPhoto] = useSitePhotos('contact')
  const [formData, setFormData] = useState(initialForm)
  const [errors, setErrors] = useState({})
  const [isSubmitted, setIsSubmitted] = useState(false)
  // Shown in the "Inquiry sent" window: the first name and the address
  // the team will answer (only what the visitor typed, kept in the page).
  const [sentTo, setSentTo] = useState(null)
  const sentDialog = useRef(null)
  const sentStatus = useRef(null)

  useEffect(() => {
    const dialog = sentDialog.current
    if (!sentTo || !dialog) return
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal()
    } else {
      dialog.setAttribute('open', '')
    }
  }, [sentTo])

  const closeSentDialog = () => {
    const dialog = sentDialog.current
    if (dialog?.open) {
      if (typeof dialog.close === 'function') dialog.close()
      else dialog.removeAttribute('open')
    }
  }
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const submissionInProgress = useRef(false)
  const submissionId = useRef(null)

  const handleChange = (event) => {
    const { name, value } = event.target

    setFormData((prev) => ({ ...prev, [name]: value }))
    setErrors((prev) => ({ ...prev, [name]: '' }))
    setIsSubmitted(false)
    setSubmitError('')
    submissionId.current = null
  }

  const validateForm = () => {
    const nextErrors = {}

    if (!formData.name.trim()) {
      nextErrors.name = 'Please enter your full name.'
    }

    if (!formData.email.trim()) {
      nextErrors.email = 'Please enter your email address.'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      nextErrors.email = 'Please enter a valid email address.'
    }

    if (formData.phone && !/^[+()\d\s-]{7,20}$/.test(formData.phone)) {
      nextErrors.phone = 'Please enter a valid phone number.'
    }

    if (!formData.category) {
      nextErrors.category = 'Please select an inquiry category.'
    }

    if (!formData.subject.trim()) {
      nextErrors.subject = 'Please enter a subject.'
    }

    if (!formData.message.trim()) {
      nextErrors.message = 'Please enter your message.'
    }

    return nextErrors
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (submissionInProgress.current) {
      return
    }

    const nextErrors = validateForm()

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      setIsSubmitted(false)
      return
    }

    setErrors({})
    setSubmitError('')
    submissionInProgress.current = true
    setIsSubmitting(true)

    const submittedForm = { ...formData }
    const inquiry = {
      name: submittedForm.name.trim(),
      email: submittedForm.email.trim(),
      phone: submittedForm.phone.trim(),
      category: submittedForm.category.trim(),
      subject: submittedForm.subject.trim(),
      message: submittedForm.message.trim(),
    }

    try {
      submissionId.current ??= createSubmissionId()
      const response = await fetch('/api/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...inquiry,
          submission_id: submissionId.current,
        }),
      })
      const result = await response.json().catch(() => null)

      if (!response.ok || result?.success !== true) {
        if (answeredStatuses.has(response.status)) {
          // The server answered definitively (invalid details, ID reused with
          // different content, or an earlier inquiry that is no longer open).
          // The next attempt must use a new submission ID. The form keeps its
          // contents.
          submissionId.current = null
          setSubmitError(
            typeof result?.message === 'string' && result.message.trim()
              ? result.message
              : 'Please check your details and try again.',
          )
          return
        }
        // Anything else may be temporary: keep the submission ID so a retry
        // can never create a duplicate inquiry.
        setSubmitError(
          'We could not send your inquiry right now. Please try again later.',
        )
        return
      }

      setIsSubmitted(true)
      setSentTo({
        firstName: inquiry.name.split(/\s+/)[0] ?? '',
        email: inquiry.email,
      })
      submissionId.current = null
      setFormData((currentForm) => {
        const unchanged = Object.keys(submittedForm).every(
          (field) => currentForm[field] === submittedForm[field],
        )
        return unchanged ? initialForm : currentForm
      })
    } catch {
      setSubmitError(
        'We could not send your inquiry right now. Please check your connection and try again.',
      )
    } finally {
      submissionInProgress.current = false
      setIsSubmitting(false)
    }
  }

  const contactDetails = [
    {
      label: 'Email',
      value: contact.email,
      href: emailHref(contact.email),
      icon: 'mail',
    },
    {
      label: 'Phone',
      value: formatPhone(contact.phone_e164),
      href: phoneHref(contact.phone_e164),
      icon: 'phone',
    },
    {
      label: 'Instagram',
      value: `@${contact.instagram_handle}`,
      href: instagramUrl(contact.instagram_handle),
      icon: 'instagram',
    },
    {
      label: 'Location',
      value: contact.location,
      href: null,
      icon: 'pin',
    },
  ]

  const errorId = (field) => (errors[field] ? `contact-${field}-error` : undefined)

  return (
    <section id="contact" className="bw-contact bw-dark">
      <img alt={backgroundPhoto.uploaded ? backgroundPhoto.photo.alt : ''} className="bw-contact-bg" loading="lazy" src={backgroundPhoto.photo.src} style={{ objectPosition: backgroundPhoto.position }} />
      <SampleTag photo={backgroundPhoto.photo} />
      <div className="bw-wrap bw-c-grid">
        <div>
          <p className="bw-label">07 — Contact / Let&apos;s build</p>
          <h2 className="bw-h2">
            Let&apos;s talk about <em>your next project.</em>
          </h2>
          <p className="bw-intro">
            Reach out to Braunwork Builders Corporation for residential
            construction, modular cabinetry, renovation, and interior
            fit-out solutions.
          </p>
          <ul className="bw-c-list">
            {contactDetails.map((detail) => (
              <li key={detail.label}>
                <span className="ico"><Icon name={detail.icon} /></span>
                <div>
                  <small>{detail.label}</small>
                  {detail.href ? (
                    <a
                      href={detail.href}
                      target={detail.href.startsWith('http') ? '_blank' : undefined}
                      rel={detail.href.startsWith('http') ? 'noreferrer' : undefined}
                    >
                      {detail.value}
                    </a>
                  ) : (
                    <span>{detail.value}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="bw-form">
          <p className="bw-label">Inquire</p>
          <h3>Tell us about your project needs.</h3>
          <p className="sub">Send us your project details and our team can assist you.</p>

          <form
            onSubmit={handleSubmit}
            noValidate
            aria-label="Braunwork inquiry form"
          >
            <div className="bw-fgrid">
              <div className="bw-field">
                <label htmlFor="name">Full Name</label>
                <input
                  id="name"
                  name="name"
                  type="text"
                  value={formData.name}
                  onChange={handleChange}
                  className="bw-input"
                  aria-describedby={errorId('name')}
                  aria-invalid={Boolean(errors.name)}
                />
                {errors.name && <p className="bw-field-error" id="contact-name-error">{errors.name}</p>}
              </div>

              <div className="bw-field">
                <label htmlFor="email">Email Address</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  value={formData.email}
                  onChange={handleChange}
                  className="bw-input"
                  aria-describedby={errorId('email')}
                  aria-invalid={Boolean(errors.email)}
                />
                {errors.email && <p className="bw-field-error" id="contact-email-error">{errors.email}</p>}
              </div>

              <div className="bw-field">
                <label htmlFor="phone">Phone Number</label>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  value={formData.phone}
                  onChange={handleChange}
                  className="bw-input"
                  aria-describedby={errorId('phone')}
                  aria-invalid={Boolean(errors.phone)}
                />
                {errors.phone && <p className="bw-field-error" id="contact-phone-error">{errors.phone}</p>}
              </div>

              <div className="bw-field">
                <label htmlFor="category">Inquiry Category</label>
                <select
                  id="category"
                  name="category"
                  value={formData.category}
                  onChange={handleChange}
                  className="bw-input"
                  aria-describedby={errorId('category')}
                  aria-invalid={Boolean(errors.category)}
                >
                  <option value="">Select a category</option>
                  {inquiryCategories.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
                {errors.category && <p className="bw-field-error" id="contact-category-error">{errors.category}</p>}
              </div>

              <div className="bw-field full">
                <label htmlFor="subject">Subject</label>
                <input
                  id="subject"
                  name="subject"
                  type="text"
                  value={formData.subject}
                  onChange={handleChange}
                  className="bw-input"
                  aria-describedby={errorId('subject')}
                  aria-invalid={Boolean(errors.subject)}
                />
                {errors.subject && <p className="bw-field-error" id="contact-subject-error">{errors.subject}</p>}
              </div>

              <div className="bw-field full">
                <label htmlFor="message">Message</label>
                <textarea
                  id="message"
                  name="message"
                  rows="5"
                  value={formData.message}
                  onChange={handleChange}
                  className="bw-input"
                  aria-describedby={errorId('message')}
                  aria-invalid={Boolean(errors.message)}
                />
                {errors.message && <p className="bw-field-error" id="contact-message-error">{errors.message}</p>}
              </div>
            </div>

            <div className="bw-form-foot">
              <button
                type="submit"
                className="bw-btn bw-btn-bronze"
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Submitting…' : 'Submit Inquiry'}
                {!isSubmitting && <Icon name="arrow" />}
              </button>
              <p>We’ll be in touch about your inquiry.</p>
            </div>

            {submitError && (
              <div className="bw-alert bw-alert-error" role="alert">
                {submitError}
              </div>
            )}

            {isSubmitted && (
              <div className="bw-alert bw-alert-success" ref={sentStatus} role="status" tabIndex={-1}>
                Thank you. Your inquiry has been sent. Our team will review it and follow up.
              </div>
            )}
          </form>

          <dialog
            aria-describedby="bw-sent-text"
            aria-labelledby="bw-sent-title"
            className="bw-sent"
            onClose={() => {
              setSentTo(null)
              sentStatus.current?.focus()
            }}
            ref={sentDialog}
          >
            {sentTo && (
              <>
                <span aria-hidden="true" className="bw-sent-mark"><Icon name="check" /></span>
                <p className="bw-sent-eyebrow">Inquiry sent</p>
                <h3 id="bw-sent-title">
                  Thank you{sentTo.firstName ? `, ${sentTo.firstName}` : ''}.
                </h3>
                <p id="bw-sent-text">
                  We have received your inquiry. Our team will review your
                  message and follow up
                  {sentTo.email ? <> at <strong>{sentTo.email}</strong></> : null}.
                </p>
                <button autoFocus className="bw-btn bw-btn-bronze" onClick={closeSentDialog} type="button">
                  Done
                </button>
              </>
            )}
          </dialog>
        </div>
      </div>
    </section>
  )
}

export default Contact
