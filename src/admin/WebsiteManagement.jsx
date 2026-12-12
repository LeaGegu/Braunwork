import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import Footer from '../components/Footer.jsx'
import { SiteContentContext } from '../components/siteContentContext.js'
import About from '../pages/About.jsx'
import Contact from '../pages/Contact.jsx'
import Home from '../pages/Home.jsx'
import Process from '../pages/Process.jsx'
import { MaterialsSection, ServicesSection } from '../pages/Services.jsx'
import Testimonials from '../pages/Testimonials.jsx'
import { loadSiteContent } from '../data/siteContent.js'
import { useAuth } from '../auth/useAuth.js'
import AdminLayout from './AdminLayout.jsx'
import { PageHeader } from './AdminUi.jsx'
import { formatInquiryDateTime } from './inquiryList.js'
import {
  changedWebsiteFields,
  contentToForm,
  describeWebsiteError,
  fieldLabel,
  formToContent,
  itemToForm,
  summarizeWebsiteValue,
  validateWebsiteForm,
  versionCreatorText,
  versionSourceLabel,
  websiteDocuments,
  websiteTabOrder,
} from './websiteManagement.js'
import {
  discardWebsiteDraft,
  loadWebsiteAccess,
  loadWebsiteDocument,
  loadWebsiteDocuments,
  loadWebsiteVersion,
  loadWebsiteVersions,
  openWebsitePreview,
  publishWebsiteDocument,
  restoreWebsiteVersion,
  saveWebsiteDraft,
} from './websiteManagementApi.js'

const historyPageSize = 20

// Shows draft content through the real public components. `inert` makes the
// preview non-interactive, so the inquiry form inside Contact can't be used.
const previewSections = {
  home: Home,
  about: About,
  services: ServicesSection,
  materials: MaterialsSection,
  process: Process,
  reviews: Testimonials,
  contact: Contact,
}

function PublicPreview({ docKey, content }) {
  const Section = previewSections[docKey]
  return (
    <div className="adm-w-preview" inert>
      <SiteContentContext.Provider value={content}>
        {Section && <Section />}
        {(docKey === 'contact' || docKey === 'footer') && <Footer />}
      </SiteContentContext.Provider>
    </div>
  )
}

// What the section above cannot show at once: visitors page through the
// reviews and the large Home photos one at a time.
function PreviewList({ docKey, content }) {
  let title
  let entries
  if (docKey === 'reviews') {
    const shown = content.reviews.reviews.filter((item) => !item.hidden)
    title = `Visitors page through ${shown.length === 1 ? 'this 1 review' : `these ${shown.length} reviews`}, one at a time`
    entries = shown.map((item) => ({ lead: item.author, text: item.quote }))
  } else if (docKey === 'home') {
    title = 'Captions of the four large photos (visitors page through them)'
    entries = content.home.slides.map((item, index) => ({ lead: `Photo ${index + 1}`, text: item.caption }))
  } else {
    return null
  }
  return (
    <div className="adm-w-preview-list">
      <h3>{title}</h3>
      {entries.length === 0 ? <p>No reviews are shown.</p> : (
        <ol>
          {entries.map((entry, index) => (
            <li key={index}><b>{entry.lead}</b><span>{entry.text}</span></li>
          ))}
        </ol>
      )}
    </div>
  )
}

// One value of the form: a text box, a larger text box or a tick box.
function ValueInput({ field, id, value, error, onChange }) {
  if (field.input === 'checkbox') {
    return (
      <label className="adm-check" htmlFor={id}>
        <input checked={value === true} id={id} onChange={(event) => onChange(event.target.checked)} type="checkbox" />
        <span>{field.label}</span>
      </label>
    )
  }
  const shared = {
    'aria-describedby': `${id}-help`,
    'aria-invalid': Boolean(error),
    id,
    onChange: (event) => onChange(event.target.value),
    value,
  }
  if (field.input === 'lines' || field.input === 'multiline' || field.input === 'paragraph') {
    const rows = field.input === 'paragraph' ? 3 : field.input === 'multiline' ? 5 : 8
    return <textarea className={`adm-textarea ${field.input === 'paragraph' ? 'is-short' : ''}`} rows={rows} {...shared} />
  }
  return <input className="adm-input" type={field.input} {...shared} />
}

// A label, its input, the hint and any error. `path` is where the value
// sits in the form ("field" or "field.index.subfield").
function FormField({ field, path, docKey, value, errors, isChanged, onChange }) {
  const id = `website-${docKey}-${path.replaceAll('.', '-')}`
  const error = errors[path]
  if (field.input === 'list') {
    return (
      <div className="adm-w-field">
        <div className="adm-w-field-h">
          <span className="adm-label" id={`${id}-label`}>{field.label}</span>
          {isChanged && <span className="adm-tag is-admin">Changed</span>}
        </div>
        <p className="adm-help adm-w-list-help">{field.help}</p>
        {error && <p className="adm-w-err">{error}</p>}
        <ListEditor docKey={docKey} errors={errors} field={field} items={value} onChange={onChange} path={path} />
      </div>
    )
  }
  if (field.input === 'checkbox') {
    return (
      <div className="adm-w-field">
        <ValueInput field={field} id={id} onChange={onChange} value={value} />
      </div>
    )
  }
  return (
    <div className="adm-w-field">
      <div className="adm-w-field-h">
        <label className="adm-label" htmlFor={id}>{field.label}</label>
        {field.optional && <span className="adm-w-optional">Optional</span>}
        {isChanged && <span className="adm-tag is-admin">Changed</span>}
      </div>
      <ValueInput error={error} field={field} id={id} onChange={onChange} value={value} />
      <p className="adm-help" id={`${id}-help`}>{field.help}</p>
      {error && <p className="adm-w-err">{error}</p>}
    </div>
  )
}

// A list of entries (reviews, steps, tiles). Lists with a fixed number of
// entries follow the photos on the website, so they cannot be reordered.
function ListEditor({ field, path, docKey, items, errors, onChange }) {
  const name = field.item.toLowerCase()
  const setValue = (index, key, value) => {
    onChange(items.map((item, position) => (position === index ? { ...item, [key]: value } : item)))
  }
  const move = (index, step) => {
    const next = [...items]
    const [moved] = next.splice(index, 1)
    next.splice(index + step, 0, moved)
    onChange(next)
  }
  return (
    <div className="adm-w-list">
      {items.length === 0 && <p className="adm-w-none">No {name} yet.</p>}
      {items.map((item, index) => (
        // Entries have no identity of their own; their place is their key.
        <fieldset className={`adm-w-item ${item.hidden === true ? 'is-hidden' : ''}`} key={index}>
          <legend>
            {field.item} {index + 1}
            {item.hidden === true && <span className="adm-tag is-plan">Hidden</span>}
          </legend>
          {field.fields.map((sub) => (
            <FormField
              docKey={docKey}
              errors={errors}
              field={sub}
              isChanged={false}
              key={sub.key}
              onChange={(value) => setValue(index, sub.key, value)}
              path={`${path}.${index}.${sub.key}`}
              value={item[sub.key]}
            />
          ))}
          {!field.fixed && (
            <div className="adm-w-actions adm-w-item-actions">
              <button
                aria-label={`Move ${name} ${index + 1} up`}
                className="adm-btn adm-btn-soft adm-btn-sm"
                disabled={index === 0}
                onClick={() => move(index, -1)}
                type="button"
              >
                Move up
              </button>
              <button
                aria-label={`Move ${name} ${index + 1} down`}
                className="adm-btn adm-btn-soft adm-btn-sm"
                disabled={index === items.length - 1}
                onClick={() => move(index, 1)}
                type="button"
              >
                Move down
              </button>
              <button
                aria-label={`Remove ${name} ${index + 1}`}
                className="adm-btn adm-btn-soft adm-btn-sm"
                disabled={items.length <= field.minItems}
                onClick={() => onChange(items.filter((_, position) => position !== index))}
                type="button"
              >
                Remove
              </button>
            </div>
          )}
        </fieldset>
      ))}
      {!field.fixed && (
        <button
          className="adm-btn adm-btn-soft adm-btn-sm adm-w-add"
          disabled={items.length >= field.maxItems}
          onClick={() => onChange([...items, itemToForm(field)])}
          type="button"
        >
          <Icon name="plus" />
          Add {name}
        </button>
      )}
    </div>
  )
}

function WebsiteManagement() {
  const { request } = useAuth()
  const [access, setAccess] = useState(null)
  const [accessError, setAccessError] = useState('')
  const [summaries, setSummaries] = useState([])
  // Chosen once the server has said which sections exist.
  const [docKey, setDocKey] = useState(null)
  const [doc, setDoc] = useState(null)
  const [isLoadingDoc, setIsLoadingDoc] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState(null)
  const [versions, setVersions] = useState([])
  const [hasMoreVersions, setHasMoreVersions] = useState(false)
  const [versionsError, setVersionsError] = useState('')
  const [viewedVersion, setViewedVersion] = useState(null)
  const [preview, setPreview] = useState(null)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState(null)
  const [busy, setBusy] = useState('')
  const [dialog, setDialog] = useState(null)
  const loadSequence = useRef(0)

  const isAdmin = access?.isAdmin === true
  const definition = docKey ? websiteDocuments[docKey] : null

  const loadAccess = useCallback(async () => {
    setAccessError('')
    try {
      setAccess(await loadWebsiteAccess(request))
    } catch (error) {
      setAccessError(error.message || 'Unable to check website access.')
    }
  }, [request])

  const loadVersionsPage = useCallback(async (key, before = null) => {
    setVersionsError('')
    try {
      const page = await loadWebsiteVersions(request, key, { before, limit: historyPageSize })
      setVersions((current) => (before ? [...current, ...page] : page))
      setHasMoreVersions(page.length === historyPageSize)
    } catch (error) {
      setVersionsError(error.message || 'Unable to load the version history.')
    }
  }, [request])

  // Loads the summaries, the document and its history. Unsaved form edits are
  // replaced, so callers ask first when the form has changes.
  const loadDocument = useCallback(async (key) => {
    const sequence = ++loadSequence.current
    setIsLoadingDoc(true)
    setLoadError('')
    setViewedVersion(null)
    try {
      const [list, detail] = await Promise.all([
        loadWebsiteDocuments(request),
        loadWebsiteDocument(request, key),
      ])
      if (sequence !== loadSequence.current) return
      setSummaries(list)
      setDoc(detail)
      setForm(contentToForm(key, detail.draft_content))
    } catch (error) {
      if (sequence !== loadSequence.current) return
      setDoc(null)
      setForm(null)
      setLoadError(error.message || 'Unable to load the website content.')
    } finally {
      if (sequence === loadSequence.current) setIsLoadingDoc(false)
    }
    await loadVersionsPage(key)
  }, [request, loadVersionsPage])

  useEffect(() => {
    const timer = setTimeout(loadAccess, 0)
    return () => clearTimeout(timer)
  }, [loadAccess])

  // The sections come from the server: a database that only has Contact and
  // Footer shows only those two.
  const loadSections = useCallback(async () => {
    setLoadError('')
    try {
      const list = await loadWebsiteDocuments(request)
      const first = websiteTabOrder.find((key) => list.some((item) => item.doc_key === key))
      if (!first) {
        setLoadError('No website sections are available.')
        return
      }
      setSummaries(list)
      setDocKey(first)
    } catch (error) {
      setLoadError(error.message || 'Unable to load the website content.')
    }
  }, [request])

  useEffect(() => {
    if (!access?.enabled || !access.canEdit) return undefined
    const timer = setTimeout(() => (docKey ? loadDocument(docKey) : loadSections()), 0)
    return () => clearTimeout(timer)
  }, [access, docKey, loadDocument, loadSections])

  // The document on screen can be one step behind the chosen tab while the
  // next one loads; the form always belongs to the loaded document.
  const shownKey = doc?.doc_key === docKey ? docKey : null
  const changed = useMemo(
    () => (shownKey && form ? changedWebsiteFields(shownKey, form, doc.draft_content) : []),
    [doc, form, shownKey],
  )
  const formErrors = useMemo(() => (shownKey && form ? validateWebsiteForm(shownKey, form) : {}), [form, shownKey])
  const isDirty = changed.length > 0
  const canSave = Boolean(shownKey) && !preview && !busy && Object.keys(formErrors).length === 0 && isDirty

  const resetMessages = () => {
    setNotice('')
    setActionError(null)
  }

  const handleFailure = (error, { change = false } = {}) => {
    const described = describeWebsiteError(error, { change })
    setActionError(described)
    if (described.kind === 'expired') setPreview(null)
    return described
  }

  const switchDocument = (key) => {
    if (key === docKey || busy) return
    if (isDirty || preview) {
      setDialog({ type: 'switch', key })
      return
    }
    resetMessages()
    setPreview(null)
    setDocKey(key)
  }

  const handleSave = async (event) => {
    event.preventDefault()
    if (!canSave) return
    resetMessages()
    setBusy('save')
    try {
      await saveWebsiteDraft(request, docKey, {
        expectedRevision: doc.draft_revision,
        content: formToContent(docKey, form),
      })
      setNotice('Draft saved. It is not on the public website until an admin previews and publishes it.')
      await loadDocument(docKey)
    } catch (error) {
      handleFailure(error, { change: true })
    } finally {
      setBusy('')
    }
  }

  const handleOpenPreview = async () => {
    resetMessages()
    setBusy('preview')
    try {
      const opened = await openWebsitePreview(request, docKey, { expectedRevision: doc.draft_revision })
      // Show exactly the version the preview is bound to, with the other
      // document's published content around it.
      const [version, published] = await Promise.all([
        loadWebsiteVersion(request, opened.version_id),
        loadSiteContent(),
      ])
      setPreview({
        docKey,
        token: opened.preview_token,
        expiresAt: opened.expires_at,
        content: { ...published, [docKey]: version.content },
      })
    } catch (error) {
      handleFailure(error, { change: true })
    } finally {
      setBusy('')
    }
  }

  const runDialogAction = async () => {
    if (!dialog) return
    if (dialog.type === 'switch') {
      resetMessages()
      setPreview(null)
      setDocKey(dialog.key)
      setDialog(null)
      return
    }
    if (dialog.type === 'reload') {
      resetMessages()
      setPreview(null)
      setDialog(null)
      await loadDocument(docKey)
      return
    }
    setBusy(dialog.type)
    try {
      if (dialog.type === 'discard') {
        await discardWebsiteDraft(request, docKey, { expectedRevision: doc.draft_revision })
        setNotice('Draft discarded. The form now shows the published content.')
      } else if (dialog.type === 'restore') {
        await restoreWebsiteVersion(request, docKey, {
          expectedRevision: doc.draft_revision,
          versionId: dialog.version.version_id,
        })
        setNotice('Version restored as the new draft. Preview and publish it to put it on the website.')
      } else if (dialog.type === 'publish') {
        await publishWebsiteDocument(request, docKey, { previewToken: preview.token })
        setNotice(`${definition.title} published. The public website shows it within about a minute.`)
      }
      setDialog(null)
      setPreview(null)
      await loadDocument(docKey)
    } catch (error) {
      const described = handleFailure(error, { change: true })
      setDialog(null)
      if (described.kind === 'conflict' || described.kind === 'expired') setPreview(null)
    } finally {
      setBusy('')
    }
  }

  const askReload = () => {
    if (isDirty) {
      setDialog({ type: 'reload' })
    } else {
      resetMessages()
      setPreview(null)
      loadDocument(docKey)
    }
  }

  const viewVersion = async (version) => {
    setVersionsError('')
    try {
      setViewedVersion(await loadWebsiteVersion(request, version.version_id))
    } catch (error) {
      setVersionsError(error.message || 'Unable to load that version.')
    }
  }

  const header = (
    <PageHeader
      crumb="Administration"
      description="Edit the text shown on the public website, section by section. Changes go live only after an admin previews and publishes them."
      title="Website content"
    />
  )

  if (accessError) {
    return (
      <AdminLayout>
        {header}
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{accessError}</span>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={loadAccess} type="button">Try again</button>
        </div>
      </AdminLayout>
    )
  }

  if (!access) {
    return (
      <AdminLayout>
        {header}
        <p className="adm-empty" role="status">Checking website access…</p>
      </AdminLayout>
    )
  }

  if (!access.enabled || !access.canEdit) {
    return (
      <AdminLayout>
        {header}
        <p className="adm-notice">
          <Icon name="info" />
          <span>
            {!access.enabled
              ? <><b>Website management is not switched on yet.</b> The public website shows its built-in content.</>
              : <><b>No website access.</b> Ask an administrator to give you website access in Staff Management.</>}
          </span>
        </p>
        <p className="adm-foot">Braunwork Builders Corporation · Admin workspace</p>
      </AdminLayout>
    )
  }

  const summary = summaries.find((item) => item.doc_key === docKey)
  const draftDiffers = doc?.draft_differs === true

  return (
    <AdminLayout>
      {header}

      <div aria-label="Website sections" className="adm-w-tabs" role="tablist">
        {websiteTabOrder.map((key) => {
          const item = summaries.find((entry) => entry.doc_key === key)
          if (!item) return null
          return (
            <button
              aria-selected={key === docKey}
              className={`adm-w-tab ${key === docKey ? 'is-active' : ''}`}
              key={key}
              onClick={() => switchDocument(key)}
              role="tab"
              type="button"
            >
              {websiteDocuments[key].title}
              {item.draft_differs && <span className="adm-tag is-plan">Unpublished draft</span>}
            </button>
          )
        })}
      </div>

      {notice && <p className="adm-alert is-success" role="status">{notice}</p>}
      {actionError && (
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{actionError.message}</span>
          {['conflict', 'unknown'].includes(actionError.kind) && (
            <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={askReload} type="button">
              Reload latest
            </button>
          )}
        </div>
      )}
      {loadError && (
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{loadError}</span>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => (docKey ? loadDocument(docKey) : loadSections())} type="button">
            Try again
          </button>
        </div>
      )}
      {((isLoadingDoc && !shownKey) || (!docKey && !loadError)) && (
        <p className="adm-empty" role="status">Loading {definition?.title ?? 'the website sections'}…</p>
      )}

      {shownKey && form && (
        <div className="adm-w-grid">
          <section aria-labelledby="website-form-heading" className="adm-card adm-w-card">
            <div className="adm-card-h">
              <h2 id="website-form-heading">{definition.title}</h2>
              <span className={`adm-badge ${draftDiffers ? 'is-admin' : 'is-active'}`}>
                {draftDiffers ? 'Draft differs from the website' : 'Matches the website'}
              </span>
            </div>
            <p className="adm-help adm-w-pad">{definition.description}</p>

            <form className="adm-w-form" noValidate onSubmit={handleSave}>
              <fieldset disabled={Boolean(preview) || Boolean(busy)}>
                {definition.fields.map((field) => (
                  <FormField
                    docKey={docKey}
                    errors={formErrors}
                    field={field}
                    isChanged={changed.includes(field.key)}
                    key={field.key}
                    onChange={(value) => setForm((current) => ({ ...current, [field.key]: value }))}
                    path={field.key}
                    value={form[field.key]}
                  />
                ))}
                {Object.keys(formErrors).length > 0 && isDirty && (
                  <p className="adm-w-err" role="status">
                    {Object.keys(formErrors).length === 1 ? 'One value needs' : `${Object.keys(formErrors).length} values need`} correcting before you can save.
                  </p>
                )}
                <div className="adm-w-actions">
                  <button className="adm-btn adm-btn-bronze" disabled={!canSave} type="submit">
                    {busy === 'save' ? 'Saving…' : 'Save draft'}
                  </button>
                  <button
                    className="adm-btn adm-btn-soft"
                    disabled={!isDirty}
                    onClick={() => setForm(contentToForm(docKey, doc.draft_content))}
                    type="button"
                  >
                    Undo edits
                  </button>
                  <button
                    className="adm-btn adm-btn-soft"
                    disabled={!draftDiffers || isDirty}
                    onClick={() => setDialog({ type: 'discard' })}
                    type="button"
                  >
                    Discard draft
                  </button>
                </div>
              </fieldset>
            </form>

            {isAdmin && (
              <div className="adm-w-publish adm-w-pad">
                <h3>Preview and publish</h3>
                {!preview ? (
                  <>
                    <p className="adm-help">
                      {draftDiffers
                        ? 'Open a preview of the saved draft. Publishing is possible only from a preview.'
                        : 'The saved draft matches the website. Save a change first.'}
                      {isDirty && ' Save or undo your edits first.'}
                    </p>
                    <button
                      className="adm-btn adm-btn-dark"
                      disabled={!draftDiffers || isDirty || Boolean(busy)}
                      onClick={handleOpenPreview}
                      type="button"
                    >
                      <Icon name="globe" />
                      {busy === 'preview' ? 'Opening preview…' : 'Preview draft'}
                    </button>
                  </>
                ) : (
                  <>
                    <p className="adm-help">
                      Preview open until {formatInquiryDateTime(preview.expiresAt)}. The form is locked while the preview is open.
                    </p>
                    <div className="adm-w-actions">
                      <button
                        className="adm-btn adm-btn-bronze"
                        disabled={Boolean(busy)}
                        onClick={() => setDialog({ type: 'publish' })}
                        type="button"
                      >
                        Publish to website
                      </button>
                      <button className="adm-btn adm-btn-soft" disabled={Boolean(busy)} onClick={() => setPreview(null)} type="button">
                        Close preview
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            {!isAdmin && (
              <p className="adm-help adm-w-pad">An administrator previews and publishes drafts.</p>
            )}
          </section>

          <section aria-labelledby="website-history-heading" className="adm-card adm-w-card">
            <div className="adm-card-h">
              <h2 id="website-history-heading">Version history</h2>
              {summary && <small>Published {summary.published_generation} {summary.published_generation === 1 ? 'time' : 'times'}</small>}
            </div>
            {versionsError && <p className="adm-alert is-error adm-w-pad" role="alert">{versionsError}</p>}
            <ul className="adm-w-history">
              {versions.map((version) => (
                <li key={version.version_id}>
                  <div className="r1">
                    <b>{versionSourceLabel(version.source)}</b>
                    {version.is_published && <span className="adm-badge is-active">On website</span>}
                    {version.is_draft && <span className="adm-badge is-admin">Current draft</span>}
                  </div>
                  <small>
                    {formatInquiryDateTime(version.created_at)} · {versionCreatorText(version)}
                  </small>
                  {Array.isArray(version.changed_fields) && version.changed_fields.length > 0 && (
                    <small>Changed: {version.changed_fields.map((key) => fieldLabel(docKey, key)).join(', ')}</small>
                  )}
                  <div className="adm-w-actions">
                    <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => viewVersion(version)} type="button">
                      View
                    </button>
                    {isAdmin && !version.is_draft && (
                      <button
                        className="adm-btn adm-btn-soft adm-btn-sm"
                        disabled={Boolean(busy) || Boolean(preview) || isDirty}
                        onClick={() => setDialog({ type: 'restore', version })}
                        type="button"
                      >
                        Restore as draft
                      </button>
                    )}
                  </div>
                  {viewedVersion?.version_id === version.version_id && (
                    <dl className="adm-kv adm-w-view">
                      {websiteDocuments[docKey].fields.map((field) => (
                        <div key={field.key}>
                          <dt>{field.label}</dt>
                          <dd>{summarizeWebsiteValue(field, viewedVersion.content?.[field.key])}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              ))}
            </ul>
            {hasMoreVersions && (
              <div className="adm-w-pad">
                <button
                  className="adm-btn adm-btn-soft adm-btn-sm"
                  onClick={() => loadVersionsPage(docKey, versions[versions.length - 1]?.version_id)}
                  type="button"
                >
                  Show older versions
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {preview && (
        <section aria-label="Preview of the public website" className="adm-card adm-w-preview-card">
          <div className="adm-card-h">
            <h2>Preview · {websiteDocuments[preview.docKey].title}</h2>
            <span className="adm-tag is-sample">Preview · not published</span>
          </div>
          <PublicPreview content={preview.content} docKey={preview.docKey} />
          <PreviewList content={preview.content} docKey={preview.docKey} />
        </section>
      )}

      <ConfirmationDialog
        confirmLabel={{
          discard: 'Discard draft',
          restore: 'Restore as draft',
          publish: 'Publish now',
          switch: 'Leave without saving',
          reload: 'Reload and lose edits',
        }[dialog?.type] ?? 'Confirm'}
        description={{
          discard: `The ${definition?.title} draft goes back to the content that is on the website now.`,
          restore: 'This version becomes the new draft. The website does not change until an admin publishes.',
          publish: `The previewed ${definition?.title} content will replace what is on the public website.`,
          switch: 'You have unsaved edits or an open preview.',
          reload: 'You have unsaved edits in the form.',
        }[dialog?.type] ?? ''}
        isProcessing={['discard', 'restore', 'publish'].includes(busy)}
        onCancel={() => setDialog(null)}
        onConfirm={runDialogAction}
        open={Boolean(dialog)}
        processingLabel="Working…"
        title={{
          discard: 'Discard the draft?',
          restore: 'Restore this version?',
          publish: 'Publish to the website?',
          switch: 'Leave this section?',
          reload: 'Reload the latest version?',
        }[dialog?.type] ?? ''}
        warning={dialog?.type === 'publish'
          ? 'Visitors see the new content as soon as you publish.'
          : dialog?.type === 'restore'
            ? `Version from ${formatInquiryDateTime(dialog.version.created_at)} (${versionCreatorText(dialog.version)}).`
            : dialog?.type === 'discard'
              ? 'The discarded draft stays in the version history, so an administrator can restore it later.'
              : 'Your unsaved edits will be lost.'}
      />
      <p className="adm-foot">Braunwork Builders Corporation · Admin workspace</p>
    </AdminLayout>
  )
}

export default WebsiteManagement
