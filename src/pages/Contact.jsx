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
import CategoryList from '../site/CategoryList.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import { useInquiryPick } from '../site/motion.js'
import { navLabel } from '../site/navItems.js'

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

  const setField = (name, value) => {
    setFormData((prev) => ({ ...prev, [name]: value }))
    setErrors((prev) => ({ ...prev, [name]: '' }))
    setIsSubmitted(false)
    setSubmitError('')
    submissionId.current = null
  }

  const handleChange = (event) => setField(event.target.name, event.target.value)

  // An "Ask about this" link elsewhere on the page chooses the category
  // here. It also writes the subject, unless the visitor has typed one.
  const pickedSubject = useRef('')
  useInquiryPick(({ category, subject }) => {
    setFormData((prev) => {
      const ownSubject = prev.subject.trim() !== '' && prev.subject !== pickedSubject.current
      const nextSubject = ownSubject ? prev.subject : (subject ?? '')
      pickedSubject.current = ownSubject ? pickedSubject.current : nextSubject
      return {
        ...prev,
        category: inquiryCategories.includes(category) ? category : prev.category,
        subject: nextSubject,
      }
    })
    setErrors((prev) => ({ ...prev, category: '', subject: '' }))
    setIsSubmitted(false)
    setSubmitError('')
    submissionId.current = null
  })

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
    },
    {
      label: 'Phone',
      value: formatPhone(contact.phone_e164),
      href: phoneHref(contact.phone_e164),
    },
    {
      label: 'Instagram',
      value: `@${contact.instagram_handle}`,
      href: instagramUrl(contact.instagram_handle),
    },
    {
      label: 'Location',
      value: contact.location,
      href: null,
    },
  ]

  const errorId = (field) => (errors[field] ? `contact-${field}-error` : undefined)

  const field = (name, label, { type = 'text', full = false, area = false } = {}) => (
    <div className={`fw27${full ? ' full' : ''}`}>
      <label htmlFor={name}><span>{label}</span></label>
      {area ? (
        <textarea
          aria-describedby={errorId(name)}
          aria-invalid={Boolean(errors[name])}
          id={name}
          name={name}
          onChange={handleChange}
          rows="5"
          value={formData[name]}
        />
      ) : (
        <input
          aria-describedby={errorId(name)}
          aria-invalid={Boolean(errors[name])}
          id={name}
          name={name}
          onChange={handleChange}
          type={type}
          value={formData[name]}
        />
      )}
      {errors[name] && <p className="bw-field-error" id={`contact-${name}-error`}>{errors[name]}</p>}
    </div>
  )

  return (
    <section className="scene ctsc bw-contact" id="contact">
      <div className="bg">
        <img alt={backgroundPhoto.uploaded ? backgroundPhoto.photo.alt : ''} loading="lazy" src={backgroundPhoto.photo.src} style={{ objectPosition: backgroundPhoto.position }} />
      </div>
      <div className="w sin">
        <div className="ct bw-c-grid">
          <Fx className="lt shd hb24">
            <span className="kick">{navLabel('contact')}</span>
            <Heading accent="your next project." main="Let’s talk about" />
            <p>
              Reach out to Braunwork Builders Corporation for residential
              construction, modular cabinetry, renovation, and interior
              fit-out solutions.
            </p>
            <dl className="bw-c-list">
              {contactDetails.map((detail) => (
                <div key={detail.label}>
                  <dt>{detail.label}</dt>
                  <dd>
                    {detail.href ? (
                      <a
                        href={detail.href}
                        rel={detail.href.startsWith('http') ? 'noreferrer' : undefined}
                        target={detail.href.startsWith('http') ? '_blank' : undefined}
                      >
                        {detail.value}
                      </a>
                    ) : (
                      <span>{detail.value}</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Fx>

          <Fx
            aria-label="Braunwork inquiry form"
            as="form"
            className="bw-form"
            d=".12s"
            noValidate
            onSubmit={handleSubmit}
          >
            <div className="fields">
              <div className="fl">
                {field('name', 'Full Name')}
                {field('email', 'Email Address', { type: 'email' })}
                {field('phone', 'Phone Number', { type: 'tel' })}
                <CategoryList
                  error={errors.category}
                  errorId="contact-category-error"
                  id="category"
                  label="Inquiry Category"
                  name="category"
                  onChoose={(value) => setField('category', value)}
                  options={inquiryCategories}
                  placeholder="Select a category"
                  value={formData.category}
                />
                {field('subject', 'Subject', { full: true })}
                {field('message', 'Message', { full: true, area: true })}
              </div>

              <div className="send">
                <span>We’ll be in touch about your inquiry.</span>
                <button className="btn f" disabled={isSubmitting} type="submit">
                  {isSubmitting ? 'Submitting…' : 'Submit Inquiry'}
                </button>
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
            </div>
          </Fx>
        </div>
      </div>
      <SampleTag className="src" compact photo={backgroundPhoto.photo} />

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
            <button autoFocus className="btn f" onClick={closeSentDialog} type="button">
              Done
            </button>
          </>
        )}
      </dialog>
    </section>
  )
}

export default Contact
