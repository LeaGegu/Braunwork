import { useEffect, useMemo, useRef, useState } from 'react'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import Icon from '../components/Icon.jsx'
import PortfolioProjectView from '../components/PortfolioProjectView.jsx'
import { projectTypeKeys, projectTypeLabel } from '../../shared/projectSpec.js'
import {
  projectJourneyKeys,
  projectJourneyShown,
  projectWebsiteLimits,
  projectWebsitePublishProblems,
  projectWebsiteState,
  projectWebsiteStateLabels,
  sameProjectWebsite,
  startingProjectWebsite,
  validateProjectWebsite,
} from '../../shared/projectWebsiteSpec.js'
import { portfolioProjectPath } from '../data/portfolio.js'
import {
  publishProjectWebsite,
  saveProjectWebsite,
  unpublishProjectWebsite,
} from './projectsApi.js'
import { describeProjectError, formatProjectTimestamp } from './projects.js'
import { contentFromWebsiteForm, journeyPlaces, websiteFormFrom } from './projectWebsite.js'
import { useProjectPhotoUrls } from './useProjectPhotoUrls.js'
import { pictureClass } from '../site/pageClasses.js'

// The Website tab of a project: what visitors may see of it.
//
//   Save draft   keeps what is being prepared. Never public.
//   Preview      the project page as it would look, from what is on screen.
//   Publish      (administrators) puts the SAVED draft on the public website.
//   Unpublish    (administrators) takes it off again; nothing is deleted.
//
// Build Journey (optional): one of the ticked photos for each stage of the
// project (plan, on site, turnover) and a before/after pair. It is part of
// the same draft and becomes public with it.
//
// Only what is entered here and the photos ticked here can become public.
// The internal description, notes, dates and the other photos never do.

// One project photo that can be ticked for the website. The picture is
// fetched when the tile comes into view.
function ChoiceTile({ photo, number, url, ensure, retry, chosen, isCover, disabled, canAdd, onToggle, onCover }) {
  const tile = useRef(null)

  useEffect(() => {
    const element = tile.current
    if (!element || typeof IntersectionObserver !== 'function') {
      ensure(photo.id)
      return undefined
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        ensure(photo.id)
        observer.disconnect()
      }
    }, { rootMargin: '300px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [photo.id, ensure])

  return (
    <li className={`adm-ps-photo ${chosen ? 'is-chosen' : ''}`} ref={tile}>
      <div className="pic">
        {url ? (
          <img alt={`Project photo ${number}`} src={url} />
        ) : url === null ? (
          <span>
            Could not load
            <button className="adm-link" onClick={() => retry(photo.id)} type="button">Try again</button>
          </span>
        ) : (
          <span role="status">Loading…</span>
        )}
        {isCover && <b className="adm-tag is-admin cover">Cover</b>}
      </div>
      <label className="adm-ps-check">
        <input
          checked={chosen}
          disabled={disabled || (!chosen && !canAdd)}
          onChange={() => onToggle(photo.id)}
          type="checkbox"
        />
        Show photo {number} on the website
      </label>
      {chosen && !isCover && !disabled && (
        <button className="adm-link" onClick={() => onCover(photo.id)} type="button">
          Use as cover
        </button>
      )}
    </li>
  )
}

function ProjectWebsite({ project, access, request, site, onSiteChange, onReload, onDirtyChange }) {
  const projectPhotoIds = useMemo(() => project.photos.map((photo) => photo.id), [project.photos])
  const saved = site.draft?.content ?? null
  const base = useMemo(
    () => websiteFormFrom(saved ?? startingProjectWebsite(project), projectPhotoIds),
    // The starting values come from the project as it was when the tab opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [saved, projectPhotoIds],
  )
  const [form, setForm] = useState(base)
  const [formBase, setFormBase] = useState(base)
  const [fieldErrors, setFieldErrors] = useState({})
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(null) // { message, conflict }
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState('') // 'publish' | 'unpublish'
  const [confirmError, setConfirmError] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const preview = useRef(null)
  const { urls, ensure, retry } = useProjectPhotoUrls(request, project.id)

  // A newer saved draft (after a save or a reload) replaces what is on screen.
  if (formBase !== base) {
    setFormBase(base)
    setForm(base)
  }

  const content = contentFromWebsiteForm(form)
  const baseContent = contentFromWebsiteForm(base)
  const dirty = !sameProjectWebsite(content, baseContent)
  // Chosen photos that were removed from the project since the last save.
  const savedPhotosGone = Boolean(saved) && saved.photo_ids.some((id) => !projectPhotoIds.includes(id))
  const needsSave = dirty || !site.draft || savedPhotosGone
  const state = projectWebsiteState(saved, site.published?.content ?? null)
  const canEdit = access.canEdit
  const locked = !canEdit || Boolean(busy)
  const publishProblems = Object.values(projectWebsitePublishProblems(content, projectPhotoIds))
  const canPublish = access.isAdmin && !needsSave && publishProblems.length === 0 && state !== 'published'

  useEffect(() => {
    onDirtyChange(dirty)
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])

  // The small pictures of the Build Journey's photos.
  const journeyPhotos = projectJourneyKeys.map((key) => form.journey[key]).filter(Boolean).join('|')
  useEffect(() => {
    if (journeyPhotos) journeyPhotos.split('|').forEach(ensure)
  }, [journeyPhotos, ensure])

  useEffect(() => {
    const dialog = preview.current
    if (!dialog) return
    if (previewOpen && !dialog.open) dialog.showModal()
    if (!previewOpen && dialog.open) dialog.close()
  }, [previewOpen])

  const change = (field, value) => {
    setNotice('')
    setForm((current) => ({ ...current, [field]: value }))
    setFieldErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  const togglePhoto = (photoId) => {
    setNotice('')
    setFieldErrors((current) => ({ ...current, photo_ids: undefined, cover_photo_id: undefined, journey: undefined }))
    setForm((current) => {
      const chosen = new Set(current.photo_ids)
      if (chosen.has(photoId)) chosen.delete(photoId)
      else chosen.add(photoId)
      // Kept in the order of the project's photos.
      const photoIds = projectPhotoIds.filter((id) => chosen.has(id))
      const cover = photoIds.includes(current.cover_photo_id) ? current.cover_photo_id : (photoIds[0] ?? null)
      // A photo that is no longer shown leaves the Build Journey too.
      const journey = { ...current.journey }
      for (const key of projectJourneyKeys) {
        if (!photoIds.includes(journey[key])) journey[key] = null
      }
      return { ...current, photo_ids: photoIds, cover_photo_id: cover, journey }
    })
  }

  const chooseJourneyPhoto = (place, photoId) => {
    change('journey', { ...form.journey, [place]: photoId || null })
  }

  const openPreview = () => {
    content.photo_ids.forEach(ensure)
    setPreviewOpen(true)
  }

  const fail = (problem, fallback) => {
    const conflict = problem?.code === 'WEBSITE_CHANGED'
    const details = problem?.code === 'WEBSITE_NOT_READY' && problem.errors
      ? ` ${Object.values(problem.errors).join(' ')}`
      : ''
    return { message: `${describeProjectError(problem, fallback)}${details}`, conflict }
  }

  const save = async (event) => {
    event.preventDefault()
    if (locked) return
    setNotice('')
    setError(null)
    const { value, errors } = validateProjectWebsite(content)
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      setError({ message: errors.form ?? 'Check the marked fields.', conflict: false })
      return
    }
    setBusy('save')
    try {
      const result = await saveProjectWebsite(request, project.id, site.draft?.updated_at ?? null, value)
      onSiteChange(result)
      setFieldErrors({})
      setNotice(result.published
        ? 'Draft saved. The public website still shows the published version until an administrator publishes this draft.'
        : 'Draft saved. Nothing is public yet.')
    } catch (problem) {
      if (problem.errors) setFieldErrors(problem.errors)
      setError(fail(problem, 'The draft could not be saved. Please try again.'))
    } finally {
      setBusy('')
    }
  }

  const confirmAction = async () => {
    if (busy || !confirm) return
    const action = confirm
    setBusy(action)
    setConfirmError('')
    setNotice('')
    setError(null)
    try {
      if (action === 'publish') {
        const result = await publishProjectWebsite(request, project.id, site.draft.updated_at)
        onSiteChange(result)
        setNotice('Published. The project is on the public website now.')
      } else {
        await unpublishProjectWebsite(request, project.id)
        onSiteChange({ draft: site.draft, published: null })
        setNotice('Unpublished. The project is no longer on the public website. The project, this draft and the photos are unchanged.')
      }
      setConfirm('')
    } catch (problem) {
      const failed = fail(problem, action === 'publish'
        ? 'The project could not be published. Nothing on the website changed. Please try again.'
        : 'The project could not be unpublished. Please try again.')
      if (failed.conflict) {
        setConfirm('')
        setError(failed)
      } else {
        setConfirmError(failed.message)
      }
    } finally {
      setBusy('')
    }
  }

  const previewProject = {
    ...content,
    year: Number.isInteger(content.year) ? content.year : null,
    category_label: content.category ? projectTypeLabel(content.category) : '',
  }
  const chosenCount = form.photo_ids.length
  const photoNumber = (photoId) => projectPhotoIds.indexOf(photoId) + 1
  const journeyUsed = projectJourneyKeys.some((key) => form.journey[key])
  const journeyShown = Boolean(projectJourneyShown(content))
  let journeyNote = 'Optional · not used'
  if (journeyUsed) journeyNote = journeyShown ? 'Shown on the project page' : 'Not shown yet'
  const publicPath = site.published ? portfolioProjectPath(site.published.slug) : ''

  return (
    <div className="adm-dg adm-ps">
      <form noValidate onSubmit={save}>
        <section aria-labelledby="project-website-details" className="adm-card adm-p-sect">
          <div className="adm-card-h">
            <h2 id="project-website-details">Public details</h2>
            <small><Icon name="globe" /> What visitors read</small>
          </div>
          <div className="adm-p-sect-b">
            <p className="adm-help adm-ps-lead">
              Only what you enter here can appear on the website. The internal description, notes and dates of the
              project are never shown to visitors.
            </p>
            <div className="adm-ps-grid">
              <div className="full">
                <label className="adm-label" htmlFor="project-website-title">Public title</label>
                <input
                  aria-describedby={fieldErrors.title ? 'project-website-title-error' : undefined}
                  aria-invalid={Boolean(fieldErrors.title)}
                  className="adm-input"
                  disabled={locked}
                  id="project-website-title"
                  maxLength={projectWebsiteLimits.title}
                  onChange={(event) => change('title', event.target.value)}
                  type="text"
                  value={form.title}
                />
                {fieldErrors.title && <p className="adm-field-error" id="project-website-title-error">{fieldErrors.title}</p>}
              </div>
              <div>
                <label className="adm-label" htmlFor="project-website-category">Category</label>
                <select
                  aria-invalid={Boolean(fieldErrors.category)}
                  className="adm-select"
                  disabled={locked}
                  id="project-website-category"
                  onChange={(event) => change('category', event.target.value)}
                  value={form.category}
                >
                  <option value="">Not shown</option>
                  {projectTypeKeys.map((key) => (
                    <option key={key} value={key}>{projectTypeLabel(key)}</option>
                  ))}
                </select>
                {fieldErrors.category && <p className="adm-field-error">{fieldErrors.category}</p>}
              </div>
              <div>
                <label className="adm-label" htmlFor="project-website-location">General location</label>
                <input
                  aria-describedby="project-website-location-help"
                  aria-invalid={Boolean(fieldErrors.location)}
                  className="adm-input"
                  disabled={locked}
                  id="project-website-location"
                  maxLength={projectWebsiteLimits.location}
                  onChange={(event) => change('location', event.target.value)}
                  type="text"
                  value={form.location}
                />
                <p className="adm-help" id="project-website-location-help">
                  City or area only, for example “Quezon City”. Never a street address.
                </p>
                {fieldErrors.location && <p className="adm-field-error">{fieldErrors.location}</p>}
              </div>
              <div>
                <label className="adm-label" htmlFor="project-website-year">Year completed</label>
                <input
                  aria-invalid={Boolean(fieldErrors.year)}
                  className="adm-input"
                  disabled={locked}
                  id="project-website-year"
                  inputMode="numeric"
                  maxLength={4}
                  onChange={(event) => change('year', event.target.value)}
                  placeholder="Not shown"
                  type="text"
                  value={form.year}
                />
                {fieldErrors.year && <p className="adm-field-error">{fieldErrors.year}</p>}
              </div>
              <div className="full">
                <label className="adm-label" htmlFor="project-website-description">Public description</label>
                <textarea
                  aria-invalid={Boolean(fieldErrors.description)}
                  className="adm-textarea"
                  disabled={locked}
                  id="project-website-description"
                  maxLength={projectWebsiteLimits.description}
                  onChange={(event) => change('description', event.target.value)}
                  rows={7}
                  value={form.description}
                />
                <p className="adm-help">Leave an empty line between paragraphs. Write only what the client agreed to show.</p>
                {fieldErrors.description && <p className="adm-field-error">{fieldErrors.description}</p>}
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="project-website-photos" className="adm-card adm-p-sect">
          <div className="adm-card-h">
            <h2 id="project-website-photos">Website photos</h2>
            <small>{chosenCount} of {project.photos.length} chosen · at most {projectWebsiteLimits.photos}</small>
          </div>
          <div className="adm-p-sect-b">
            <p className="adm-help adm-ps-lead">
              Tick the photos visitors may see. Every photo that is not ticked stays internal. Use only photos
              Braunwork may show.
            </p>
            {savedPhotosGone && (
              <p className="adm-alert is-info">
                A photo that was chosen for the website has been removed from the project. Check the photos and save the draft again.
              </p>
            )}
            {fieldErrors.photo_ids && <p className="adm-field-error">{fieldErrors.photo_ids}</p>}
            {fieldErrors.cover_photo_id && <p className="adm-field-error">{fieldErrors.cover_photo_id}</p>}
            {project.photos.length === 0 ? (
              <p className="adm-p-none">This project has no photos yet. Add photos on the Project tab first.</p>
            ) : (
              <ul className="adm-ps-photos">
                {project.photos.map((photo, index) => (
                  <ChoiceTile
                    canAdd={chosenCount < projectWebsiteLimits.photos}
                    chosen={form.photo_ids.includes(photo.id)}
                    disabled={locked}
                    ensure={ensure}
                    isCover={form.cover_photo_id === photo.id}
                    key={photo.id}
                    number={index + 1}
                    onCover={(photoId) => change('cover_photo_id', photoId)}
                    onToggle={togglePhoto}
                    photo={photo}
                    retry={retry}
                    url={urls[photo.id]}
                  />
                ))}
              </ul>
            )}
          </div>
        </section>

        <section aria-labelledby="project-website-journey" className="adm-card adm-p-sect">
          <div className="adm-card-h">
            <h2 id="project-website-journey">Build Journey</h2>
            <small>{journeyNote}</small>
          </div>
          <div className="adm-p-sect-b">
            <p className="adm-help adm-ps-lead">
              Show how the project came about. Pick one of the ticked photos for each stage, and a Before and
              After photo of the same spot if you have them. Visitors see the Build Journey on the project page
              once two stages have a photo, or a Before and After pair. Photos picked for Plan, On site and
              Before are then shown there instead of in the gallery.
            </p>
            {fieldErrors.journey && <p className="adm-field-error">{fieldErrors.journey}</p>}
            {chosenCount === 0 ? (
              <p className="adm-p-none">Tick the photos for the website first.</p>
            ) : (
              <div className="adm-ps-journey">
                {journeyPlaces.map((place) => {
                  const photoId = form.journey[place.key]
                  const url = photoId ? urls[photoId] : null
                  return (
                    <div className="adm-ps-stage" key={place.key}>
                      <div className="pic">
                        {url ? <img alt={`${place.label}: photo ${photoNumber(photoId)}`} src={url} /> : <span>{photoId ? 'Loading…' : 'No photo'}</span>}
                      </div>
                      <div>
                        <label className="adm-label" htmlFor={`project-website-journey-${place.key}`}>{place.label}</label>
                        <select
                          aria-describedby={`project-website-journey-${place.key}-help`}
                          aria-invalid={Boolean(fieldErrors.journey)}
                          className="adm-select"
                          disabled={locked}
                          id={`project-website-journey-${place.key}`}
                          onChange={(event) => chooseJourneyPhoto(place.key, event.target.value)}
                          value={photoId ?? ''}
                        >
                          <option value="">Not shown</option>
                          {form.photo_ids.map((id) => (
                            <option key={id} value={id}>Photo {photoNumber(id)}</option>
                          ))}
                        </select>
                        <p className="adm-help" id={`project-website-journey-${place.key}-help`}>{place.hint}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            {journeyUsed && !journeyShown && (
              <p className="adm-help" role="status">
                Not shown yet: the Build Journey needs two stages, or both Before and After.
              </p>
            )}
          </div>
        </section>

        {notice && <p className="adm-alert is-success" role="status">{notice}</p>}
        {error && (
          <div className="adm-alert is-error adm-alert-row" role="alert">
            <span>{error.message}</span>
            {error.conflict && (
              <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => { setError(null); onReload() }} type="button">
                Reload
              </button>
            )}
          </div>
        )}

        <div className="adm-ps-acts">
          {canEdit && (
            <button className="adm-btn adm-btn-dark" disabled={locked || !needsSave} type="submit">
              {busy === 'save' ? 'Saving…' : 'Save draft'}
            </button>
          )}
          <button className="adm-btn adm-btn-soft" onClick={openPreview} type="button">
            <Icon name="search" />
            Preview
          </button>
          {canEdit && dirty && (
            <button
              className="adm-btn adm-btn-text"
              disabled={Boolean(busy)}
              onClick={() => { setForm(base); setFieldErrors({}); setError(null); setNotice('') }}
              type="button"
            >
              Discard changes
            </button>
          )}
        </div>
        {canEdit && (
          <p className="adm-help">
            {dirty
              ? 'You have changes that are not saved yet.'
              : 'Saving a draft never changes the public website.'}
          </p>
        )}
      </form>

      <aside className="adm-aside">
        <div className="adm-card">
          <h2>On the website</h2>
          <p className="adm-ps-state" data-website-state={state}>
            <Icon name={site.published ? 'globe' : 'lock'} />
            {projectWebsiteStateLabels[state]}
          </p>
          <p className="adm-help">
            {state === 'not_published' && 'This project is private. Visitors cannot see anything of it.'}
            {state === 'draft' && 'A draft is saved. Visitors cannot see anything of this project until an administrator publishes it.'}
            {state === 'published' && 'Visitors see exactly the saved draft.'}
            {state === 'changed' && 'Visitors still see the version that was published. The newer draft is not public.'}
          </p>
          {site.published && (
            <dl className="adm-kv">
              <div>
                <dt>Public page</dt>
                <dd><a className="adm-link" href={publicPath} rel="noreferrer" target="_blank">{publicPath}</a></dd>
              </div>
              {site.published.published_at && (
                <div>
                  <dt>Last published</dt>
                  <dd><time dateTime={site.published.published_at}>{formatProjectTimestamp(site.published.published_at)}</time></dd>
                </div>
              )}
            </dl>
          )}
          {site.draft && (
            <dl className="adm-kv">
              <div>
                <dt>Draft saved</dt>
                <dd><time dateTime={site.draft.updated_at}>{formatProjectTimestamp(site.draft.updated_at)}</time></dd>
              </div>
            </dl>
          )}

          {access.isAdmin ? (
            <>
              {state !== 'published' && publishProblems.length > 0 && (
                <div className="adm-ps-todo">
                  <b>Before this can be published:</b>
                  <ul>{publishProblems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
                </div>
              )}
              {state !== 'published' && publishProblems.length === 0 && needsSave && (
                <p className="adm-help">Save the draft first. Publishing uses the saved draft.</p>
              )}
              <div className="adm-ps-publish">
                <button
                  className="adm-btn adm-btn-bronze"
                  disabled={!canPublish || Boolean(busy)}
                  onClick={() => { setConfirmError(''); setConfirm('publish') }}
                  type="button"
                >
                  {site.published ? 'Publish changes' : 'Publish'}
                </button>
                {site.published && (
                  <button
                    className="adm-btn adm-btn-soft"
                    disabled={Boolean(busy)}
                    onClick={() => { setConfirmError(''); setConfirm('unpublish') }}
                    type="button"
                  >
                    Unpublish
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className="adm-notice adm-ps-note">
              <Icon name="lock" />
              <span>
                <b>Administrators publish.</b>{' '}
                {canEdit
                  ? 'You can prepare and save the draft. An administrator puts it on the website.'
                  : 'You can look at the draft and the preview. Ask an administrator for project access to change it.'}
              </span>
            </p>
          )}
        </div>
      </aside>

      <dialog
        aria-label="Preview of the public project page"
        className="adm-ps-preview"
        onClose={() => setPreviewOpen(false)}
        ref={preview}
      >
        <div className="bar">
          <span>
            <b>Preview.</b> This is how the project page would look with what is on screen now. It is not public.
          </span>
          <button className="adm-btn adm-btn-dark adm-btn-sm" onClick={() => setPreviewOpen(false)} type="button">
            <Icon name="close" />
            Close preview
          </button>
        </div>
        {previewOpen && (
          <div className={`bw-pf-page ${pictureClass('project')}`}>
            <PortfolioProjectView photoUrl={(id) => urls[id]} project={previewProject} />
          </div>
        )}
      </dialog>

      <ConfirmationDialog
        confirmLabel={confirm === 'unpublish' ? 'Unpublish' : site.published ? 'Publish changes' : 'Publish'}
        description={confirm === 'unpublish'
          ? 'The project disappears from the public Projects section and its page stops working.'
          : site.published
            ? 'The public page is replaced with the saved draft.'
            : `The project appears in the public Projects section with the saved title, details and ${saved?.photo_ids.length ?? 0} chosen ${saved?.photo_ids.length === 1 ? 'photo' : 'photos'}.`}
        error={confirmError}
        isProcessing={busy === 'publish' || busy === 'unpublish'}
        onCancel={() => setConfirm('')}
        onConfirm={confirmAction}
        open={Boolean(confirm)}
        processingLabel={confirm === 'unpublish' ? 'Unpublishing…' : 'Publishing…'}
        title={confirm === 'unpublish' ? 'Take this project off the website?' : 'Publish this project on the website?'}
        warning={confirm === 'unpublish'
          ? 'Nothing is deleted: the project, this draft and all photos stay as they are.'
          : 'Only the chosen photos and the public details become visible. Notes, dates and the other photos stay internal.'}
      />
    </div>
  )
}

export default ProjectWebsite
