import { useEffect, useMemo, useRef, useState } from 'react'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import Icon from '../components/Icon.jsx'
import PortfolioProjectView from '../components/PortfolioProjectView.jsx'
import { projectLimits, projectTypeKeys, projectTypeLabel } from '../../shared/projectSpec.js'
import {
  projectFilmLength,
  projectGalleryPhotoIds,
  projectJourneyHasContent,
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
  uploadProjectFilm,
  uploadProjectPhoto,
} from './projectsApi.js'
import {
  describeProjectError,
  filmFileProblem,
  formatProjectTimestamp,
  photoFileProblem,
  projectFilmTypes,
  projectPhotoTypes,
} from './projects.js'
import {
  clearJourney,
  contentFromWebsiteForm,
  journeyRows,
  journeyStatus,
  journeyUseOf,
  listInWords,
  placeJourneyPhoto,
  setJourneyNote,
  setJourneyShown,
  toggleWebsitePhoto,
  websiteFormFrom,
  websiteFormPruned,
} from './projectWebsite.js'
import { useProjectFilmUrls } from './useProjectFilmUrls.js'
import { useProjectPhotoUrls } from './useProjectPhotoUrls.js'
import { journeyText } from '../site/journey.js'
import { pictureClass } from '../site/pageClasses.js'

// The Website tab of a project: what visitors may see of it.
//
//   Save draft   keeps what is being prepared. Never public.
//   Preview      the project page as it would look, from what is on screen.
//   Publish      (administrators) puts the SAVED draft on the public website.
//   Unpublish    (administrators) takes it off again; nothing is deleted.
//
// Build Journey (optional): a photo for each stage of the project (plan, on
// site, turnover) and a before/after pair, each with a short description,
// and a switch that shows it on the project's page. A photo is uploaded
// right in the card or chosen from the project's photos. It is part of the
// same draft and becomes public with it, and only while the switch is on.
//
// Film (optional): one short film of the project, uploaded right in its card
// (the server cleans it: no sound, no location or camera details). Visitors
// see it inside the project's cover photo: a small "Film" mark, and it plays
// only when they move the mouse over the cover (a tap on a phone opens it
// full screen). It is part of the same draft and becomes public with it.
//
// Only what is entered here and the photos ticked here can become public.
// The internal description, notes, dates and the other photos never do.

// One project photo that can be ticked for the website. The picture is
// fetched when the tile comes into view.
function ChoiceTile({ photo, number, url, ensure, retry, chosen, isCover, disabled, canAdd, journeyUse, onToggle, onCover }) {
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
      {journeyUse.label && (
        <p className="adm-ps-jmark">
          Build Journey · {journeyUse.label}{journeyUse.only ? ' · not in the gallery' : ''}
        </p>
      )}
      {chosen && !isCover && !disabled && (
        <button className="adm-link" onClick={() => onCover(photo.id)} type="button">
          Use as cover
        </button>
      )}
    </li>
  )
}

// One photo place of the Build Journey: the picture (or an empty frame)
// and what can be done with it.
function JourneyPlace({ place, labelled, photoId, number, url, retry, locked, canUpload, uploading, picking, onUploadStart, onFile, onPick, onClear }) {
  const fileInput = useRef(null)
  return (
    <div className={`adm-ps-jplace${photoId ? ' has-photo' : ''}`} data-journey-place={place.key}>
      <div className="pic">
        {!photoId ? (
          <span>No photo yet<small>{place.hint}</small></span>
        ) : url ? (
          <img alt={`${place.label}: photo ${number}`} src={url} />
        ) : url === null ? (
          <span>
            Could not load
            <button className="adm-link" onClick={() => retry(photoId)} type="button">Try again</button>
          </span>
        ) : (
          <span role="status">Loading…</span>
        )}
        {labelled && <b className="adm-tag is-admin">{place.label}</b>}
      </div>
      <div className="acts">
        <button
          className="adm-btn adm-btn-soft adm-btn-sm"
          disabled={locked || !canUpload}
          id={`project-website-journey-upload-${place.key}`}
          onClick={() => { if (onUploadStart()) fileInput.current?.click() }}
          type="button"
        >
          {uploading ? 'Uploading…' : photoId ? 'Upload another' : 'Upload photo'}
        </button>
        <input
          accept={projectPhotoTypes.join(',')}
          aria-label={`Photo file for ${place.label}`}
          disabled={locked || !canUpload}
          hidden
          id={`project-website-journey-file-${place.key}`}
          onChange={onFile}
          ref={fileInput}
          type="file"
        />
        <button
          aria-expanded={picking}
          className="adm-link"
          disabled={locked}
          id={`project-website-journey-pick-${place.key}`}
          onClick={onPick}
          type="button"
        >
          Choose from this project’s photos
        </button>
        {photoId && (
          <button
            className="adm-link"
            disabled={locked}
            id={`project-website-journey-clear-${place.key}`}
            onClick={onClear}
            type="button"
          >
            Remove
          </button>
        )}
      </div>
    </div>
  )
}

// The project's photos to choose one from, for one place of the journey.
function JourneyPicker({ place, photos, urls, ensure, form, locked, full, onChoose, onClose }) {
  useEffect(() => {
    photos.forEach((photo) => ensure(photo.id))
  }, [photos, ensure])

  return (
    <div className="adm-ps-jpick" id="project-website-journey-picker">
      <div className="head">
        <b>Choose the photo for “{place.label}”</b>
        <button className="adm-link" onClick={onClose} type="button">Close</button>
      </div>
      {photos.length === 0 ? (
        <p className="adm-p-none">This project has no photos yet. Use “Upload photo”.</p>
      ) : (
        <ul>
          {photos.map((photo, index) => {
            const current = form.journey[place.key] === photo.id
            const use = journeyUseOf(form, photo.id)
            const ticked = form.photo_ids.includes(photo.id)
            return (
              <li key={photo.id}>
                <button
                  aria-label={`Photo ${index + 1}${use.label ? `, used for ${use.label}` : ''}`}
                  aria-pressed={current}
                  data-photo-id={photo.id}
                  disabled={locked || (full && !ticked)}
                  onClick={() => onChoose(photo.id)}
                  type="button"
                >
                  {urls[photo.id] ? <img alt="" src={urls[photo.id]} /> : <span>Photo {index + 1}</span>}
                  {use.label && <small>{use.label}</small>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {full && (
        <p className="adm-help">
          {projectWebsiteLimits.photos} photos are on the website already, so only those can be chosen here.
        </p>
      )}
    </div>
  )
}

function ProjectWebsite({ project, access, request, site, onSiteChange, onReload, onDirtyChange, onPhotosChanged }) {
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
  const [formSaved, setFormSaved] = useState(saved)
  const [fieldErrors, setFieldErrors] = useState({})
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(null) // { message, conflict }
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState('') // 'publish' | 'unpublish'
  const [confirmError, setConfirmError] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  // Build Journey: the place whose photo chooser is open, the place a photo
  // is being uploaded for, and what went wrong with an upload.
  const [picker, setPicker] = useState('')
  const [uploading, setUploading] = useState('')
  const [journeyProblem, setJourneyProblem] = useState('')
  // Film: what went wrong with an upload.
  const [filmProblem, setFilmProblem] = useState('')
  const preview = useRef(null)
  const filmInput = useRef(null)
  const { urls, ensure, retry } = useProjectPhotoUrls(request, project.id)
  const { urls: filmUrls, ensure: ensureFilm, retry: retryFilm } = useProjectFilmUrls(request, project.id)

  // A newer saved draft (after a save or a reload) replaces what is on
  // screen. When only the project's photos changed (one was uploaded right
  // here, or removed), what was typed stays and the photos follow.
  if (formBase !== base) {
    setFormBase(base)
    if (formSaved !== saved) {
      setFormSaved(saved)
      setForm(base)
    } else {
      setForm((current) => websiteFormPruned(current, projectPhotoIds))
    }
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

  // The still picture of the film in the card.
  const filmId = form.video?.id ?? ''
  useEffect(() => {
    if (filmId) ensureFilm(filmId, { poster: true })
  }, [filmId, ensureFilm])

  useEffect(() => {
    const dialog = preview.current
    if (!dialog) return
    if (previewOpen && !dialog.open) dialog.showModal()
    if (!previewOpen && dialog.open) dialog.close()
  }, [previewOpen])

  // "Check the marked fields." goes once something is changed (a notice
  // that someone else changed the draft stays until it is reloaded).
  const clearCheckNote = () => setError((current) => (current && !current.conflict ? null : current))

  const change = (field, value) => {
    setNotice('')
    clearCheckNote()
    setForm((current) => ({ ...current, [field]: value }))
    setFieldErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  // A change of the photos or of the Build Journey: the marks on those
  // fields go, the form changes.
  const changePhotos = (update) => {
    setNotice('')
    clearCheckNote()
    setJourneyProblem('')
    setFieldErrors((current) => ({ ...current, photo_ids: undefined, cover_photo_id: undefined, journey: undefined }))
    setForm(update)
  }

  const togglePhoto = (photoId) => {
    changePhotos((current) => toggleWebsitePhoto(current, photoId, projectPhotoIds))
  }

  const chooseJourneyPhoto = (place, photoId) => {
    changePhotos((current) => placeJourneyPhoto(current, place, photoId, projectPhotoIds))
    setPicker('')
  }

  // "Upload photo" on a place of the Build Journey: the file goes to the
  // project's photos (like an upload on the Project tab) and straight into
  // that place. Is there room for one more? (Says why when there is not.)
  const startJourneyUpload = (place) => {
    if (locked) return false
    setJourneyProblem('')
    if (project.photos.length >= projectLimits.photosPerProject) {
      setJourneyProblem(`A project can have at most ${projectLimits.photosPerProject} photos. Remove one on the Project tab, or choose from this project’s photos.`)
      return false
    }
    if (form.photo_ids.length >= projectWebsiteLimits.photos && !form.journey[place]) {
      setJourneyProblem(`At most ${projectWebsiteLimits.photos} photos can be on the website. Untick one under “Website photos” first.`)
      return false
    }
    return true
  }

  const uploadJourneyPhoto = async (place, event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !startJourneyUpload(place)) return
    setNotice('')
    setJourneyProblem('')
    const problem = photoFileProblem(file)
    if (problem) {
      setJourneyProblem(`${file.name}: ${problem}`)
      return
    }
    setBusy('upload')
    setUploading(place)
    try {
      const photo = await uploadProjectPhoto(request, project.id, file)
      onPhotosChanged((current) => [...current, photo])
      changePhotos((current) => placeJourneyPhoto(current, place, photo.id, projectPhotoIds))
      setPicker('')
    } catch (failure) {
      setJourneyProblem(describeProjectError(failure, 'The photo could not be uploaded. Please try again.'))
    } finally {
      setBusy('')
      setUploading('')
    }
  }

  // "Upload film": the file goes to the project's films and becomes the
  // film of this draft. A film replaced or removed here stays with the
  // project (internal); only the one in the published draft is public.
  const uploadFilm = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || locked) return
    setNotice('')
    setFilmProblem('')
    const problem = filmFileProblem(file)
    if (problem) {
      setFilmProblem(`${file.name}: ${problem}`)
      return
    }
    setBusy('film')
    try {
      const film = await uploadProjectFilm(request, project.id, file)
      change('video', { id: film.id, seconds: film.seconds })
    } catch (failure) {
      setFilmProblem(describeProjectError(failure, 'The film could not be uploaded. Please try again.'))
    } finally {
      setBusy('')
    }
  }

  const removeFilm = () => {
    setFilmProblem('')
    change('video', null)
  }

  const openPreview = () => {
    content.photo_ids.forEach(ensure)
    if (filmId) ensureFilm(filmId)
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
  const journey = journeyStatus(form)
  const journeyHead = {
    empty: 'Optional · not used',
    incomplete: 'Not complete yet · off',
    ready: 'Ready · switched off',
    on: 'Switched on',
  }[journey.state]
  const journeyLine = {
    empty: 'Off. It can be switched on once Bare shell, Build-out and Turnover each have a photo.',
    incomplete: `Off. Still needed to switch it on: a photo for ${listInWords(journey.missing)}.`,
    ready: 'Off. Everything it needs is here: switch it on to show it.',
    on: 'On. Visitors see it on the project’s page once this draft is published. The home page shows the Build Journey of the newest published project that has it on.',
  }[journey.state]
  const websiteFull = form.photo_ids.length >= projectWebsiteLimits.photos
  const pickerPlace = journeyRows.flatMap((row) => row.places).find((place) => place.key === picker) ?? null
  // What a visitor would get of the saved draft: the gallery, and the journey while it is on.
  const savedGalleryCount = saved ? projectGalleryPhotoIds(saved).length : 0
  const savedJourneyOn = Boolean(saved && projectJourneyShown(saved))
  const savedExtras = [savedJourneyOn && 'its Build Journey', saved?.video && 'its film'].filter(Boolean)
  const filmPoster = filmId ? filmUrls[`${filmId}:poster`] : undefined
  // The film in the preview: its picture, and the film once it is loaded.
  const previewFilm = filmId ? { src: filmUrls[filmId], poster: filmPoster } : null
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
                    journeyUse={journeyUseOf(form, photo.id)}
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

        <section aria-labelledby="project-website-film" className="adm-card adm-p-sect" data-film-state={form.video ? 'chosen' : 'empty'}>
          <div className="adm-card-h">
            <h2 id="project-website-film">Film</h2>
            <small>{form.video ? `${projectFilmLength(form.video.seconds)} · on the project’s page` : 'Optional · not used'}</small>
          </div>
          <div className="adm-p-sect-b">
            <p className="adm-help adm-ps-lead">
              One short film of the project. Visitors see it in the cover photo: it plays without sound while
              the mouse is over the cover, or full screen after a tap on a phone. MP4 or MOV, up to 2 minutes and
              100 MB. Use only footage Braunwork may show.
            </p>
            {fieldErrors.video && <p className="adm-field-error">{fieldErrors.video}</p>}
            <div className={`adm-ps-jplace adm-ps-film${form.video ? ' has-photo' : ''}`}>
              <div className="pic">
                {!form.video ? (
                  <span>No film yet</span>
                ) : filmPoster ? (
                  <img alt="The film’s first picture" src={filmPoster} />
                ) : filmPoster === null ? (
                  <span>
                    Could not load
                    <button className="adm-link" onClick={() => retryFilm(filmId, { poster: true })} type="button">Try again</button>
                  </span>
                ) : (
                  <span role="status">Loading…</span>
                )}
                {form.video && <b className="adm-tag is-admin">{projectFilmLength(form.video.seconds)}</b>}
              </div>
              <div className="acts">
                <button
                  className="adm-btn adm-btn-soft adm-btn-sm"
                  disabled={locked}
                  id="project-website-film-upload"
                  onClick={() => filmInput.current?.click()}
                  type="button"
                >
                  {busy === 'film' ? 'Cleaning the film…' : form.video ? 'Upload another film' : 'Upload film'}
                </button>
                <input
                  accept={projectFilmTypes.join(',')}
                  aria-label="Film file"
                  disabled={locked}
                  hidden
                  id="project-website-film-file"
                  onChange={uploadFilm}
                  ref={filmInput}
                  type="file"
                />
                {form.video && (
                  <button
                    className="adm-link"
                    disabled={locked}
                    id="project-website-film-remove"
                    onClick={removeFilm}
                    type="button"
                  >
                    Remove from the website
                  </button>
                )}
              </div>
            </div>
            {busy === 'film' && (
              <p className="adm-help" role="status">
                Uploading and cleaning the film. This can take a minute or two; keep this page open.
              </p>
            )}
            {filmProblem && <p className="adm-field-error" role="alert">{filmProblem}</p>}
          </div>
        </section>

        <section aria-labelledby="project-website-journey" className="adm-card adm-p-sect" data-journey-state={journey.state}>
          <div className="adm-card-h">
            <h2 id="project-website-journey">Build Journey</h2>
            <small>{journeyHead}</small>
          </div>
          <div className="adm-p-sect-b">
            <label className={`adm-ps-switch${journey.state === 'on' ? ' is-on' : ''}`}>
              <input
                aria-describedby="project-website-journey-status"
                checked={form.journey.shown}
                disabled={locked || journey.missing.length > 0}
                id="project-website-journey-shown"
                onChange={(event) => changePhotos((current) => setJourneyShown(current, event.target.checked))}
                role="switch"
                type="checkbox"
              />
              <span aria-hidden="true" className="track" />
              <span className="txt">
                <b>Show the Build Journey on this project’s page</b>
                <small id="project-website-journey-status" role="status">{journeyLine}</small>
              </span>
            </label>
            <p className="adm-help adm-ps-lead">
              How the project came about, from bare shell to turnover. Upload a photo for each stage or choose one of
              this project’s photos, and add a short description if you like. Photos for Bare shell, Build-out
              and Before appear in the Build Journey only, never in the gallery. While the switch is off, nothing
              of it is public.
            </p>
            {fieldErrors.journey && <p className="adm-field-error" role="alert">{fieldErrors.journey}</p>}
            {journeyProblem && <p className="adm-field-error" id="project-website-journey-problem" role="alert">{journeyProblem}</p>}
            <ol className="adm-ps-jrows">
              {journeyRows.map((row) => {
                const note = form.journey.notes[row.key]
                return (
                  <li className="adm-ps-jrow" data-journey-row={row.key} key={row.key}>
                    <span aria-hidden="true" className="no">{row.mark}</span>
                    <div className="body">
                      <p className="name">
                        <b>{row.label}</b>
                        {row.optional && <span className="adm-tag is-plan">Optional</span>}
                      </p>
                      <div className={`places${row.places.length > 1 ? ' two' : ''}`}>
                        {row.places.map((place) => {
                          const photoId = form.journey[place.key]
                          return (
                            <JourneyPlace
                              canUpload={canEdit}
                              key={place.key}
                              labelled={row.places.length > 1}
                              locked={locked}
                              number={photoId ? photoNumber(photoId) : 0}
                              onClear={() => chooseJourneyPhoto(place.key, null)}
                              onFile={(event) => uploadJourneyPhoto(place.key, event)}
                              onPick={() => setPicker(picker === place.key ? '' : place.key)}
                              onUploadStart={() => startJourneyUpload(place.key)}
                              photoId={photoId}
                              picking={picker === place.key}
                              place={place}
                              retry={retry}
                              uploading={uploading === place.key}
                              url={photoId ? urls[photoId] : undefined}
                            />
                          )
                        })}
                      </div>
                      {pickerPlace && row.places.includes(pickerPlace) && (
                        <JourneyPicker
                          ensure={ensure}
                          form={form}
                          full={websiteFull}
                          locked={locked}
                          onChoose={(photoId) => chooseJourneyPhoto(pickerPlace.key, photoId)}
                          onClose={() => setPicker('')}
                          photos={project.photos}
                          place={pickerPlace}
                          urls={urls}
                        />
                      )}
                      <div className="note">
                        <label className="adm-label" htmlFor={`project-website-journey-note-${row.key}`}>
                          Description <span>optional · {[...note].length} of {projectWebsiteLimits.journeyNote}</span>
                        </label>
                        <input
                          className="adm-input"
                          disabled={locked}
                          id={`project-website-journey-note-${row.key}`}
                          maxLength={projectWebsiteLimits.journeyNote}
                          onChange={(event) => changePhotos((current) => setJourneyNote(current, row.key, event.target.value))}
                          placeholder={journeyText(row.key)}
                          type="text"
                          value={note}
                        />
                      </div>
                    </div>
                  </li>
                )
              })}
            </ol>
            <p className="adm-help">
              An empty description shows the standard sentence (the grey text in the box).
              {canEdit && projectJourneyHasContent(form) && (
                <>
                  {' '}
                  <button
                    className="adm-link"
                    disabled={locked}
                    id="project-website-journey-clear"
                    onClick={() => { changePhotos(clearJourney); setPicker('') }}
                    type="button"
                  >
                    Clear the Build Journey
                  </button>
                </>
              )}
            </p>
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
              onClick={() => { setForm(base); setFieldErrors({}); setError(null); setNotice(''); setJourneyProblem(''); setPicker('') }}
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
            <PortfolioProjectView filmUrls={previewFilm} photoUrl={(id) => urls[id]} project={previewProject} />
          </div>
        )}
      </dialog>

      <ConfirmationDialog
        confirmLabel={confirm === 'unpublish' ? 'Unpublish' : site.published ? 'Publish changes' : 'Publish'}
        description={confirm === 'unpublish'
          ? 'The project disappears from the public Projects section and its page stops working.'
          : site.published
            ? 'The public page is replaced with the saved draft.'
            : `The project appears in the public Projects section with the saved title, details and ${savedGalleryCount} gallery ${savedGalleryCount === 1 ? 'photo' : 'photos'}${savedExtras.length ? `, and ${savedExtras.join(' and ')}` : ''}.`}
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
