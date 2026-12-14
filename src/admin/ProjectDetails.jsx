import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import Icon from '../components/Icon.jsx'
import {
  projectLimits,
  projectStatuses,
  projectStatusLabel,
  projectTypeLabel,
} from '../../shared/projectSpec.js'
import ProjectForm from './ProjectForm.jsx'
import ProjectStatusBadge from './ProjectStatusBadge.jsx'
import {
  loadProject,
  loadProjectPhoto,
  removeProjectPhoto,
  updateProject,
  uploadProjectPhoto,
} from './projectsApi.js'
import {
  describeProjectError,
  formatProjectDate,
  formatProjectTimestamp,
  photoFileProblem,
  planStatusChange,
  projectPhotoTypes,
} from './projects.js'

// Project photos are internal: each one is fetched with the login and shown
// from memory. `urls` holds the address per photo ID (null: not loadable).
function useProjectPhotoUrls(request, projectId) {
  const [urls, setUrls] = useState({})
  const requested = useRef(new Set())
  const created = useRef([])

  useEffect(() => () => created.current.forEach((url) => URL.revokeObjectURL(url)), [])

  const ensure = useCallback((photoId) => {
    if (!photoId || requested.current.has(photoId)) return
    requested.current.add(photoId)
    loadProjectPhoto(request, projectId, photoId)
      .then((blob) => {
        const url = URL.createObjectURL(blob)
        created.current.push(url)
        setUrls((current) => ({ ...current, [photoId]: url }))
      })
      .catch(() => setUrls((current) => ({ ...current, [photoId]: null })))
  }, [request, projectId])

  const retry = useCallback((photoId) => {
    requested.current.delete(photoId)
    setUrls((current) => {
      const next = { ...current }
      delete next[photoId]
      return next
    })
    ensure(photoId)
  }, [ensure])

  return { urls, ensure, retry }
}

// One photo tile. The picture is fetched when the tile comes into view.
function PhotoTile({ photo, number, url, ensure, retry, onOpen, onRemove, canEdit }) {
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
    <li className="adm-p-photo" ref={tile}>
      {url ? (
        <button aria-label={`Open photo ${number}`} className="pic" onClick={() => onOpen(photo)} type="button">
          <img alt={`Project photo ${number}`} src={url} />
        </button>
      ) : url === null ? (
        <div className="pic is-empty">
          <span>Could not load</span>
          <button className="adm-link" onClick={() => retry(photo.id)} type="button">Try again</button>
        </div>
      ) : (
        <div className="pic is-empty" role="status"><span>Loading…</span></div>
      )}
      {canEdit && (
        <button className="adm-link rm" onClick={() => onRemove(photo, number)} type="button">
          Remove
        </button>
      )}
    </li>
  )
}

function ProjectPhotos({ project, request, canEdit, onPhotosChanged }) {
  const { urls, ensure, retry } = useProjectPhotoUrls(request, project.id)
  const fileInput = useRef(null)
  const viewer = useRef(null)
  const [uploading, setUploading] = useState(null) // { done, total }
  const [problems, setProblems] = useState([])
  const [notice, setNotice] = useState('')
  const [removing, setRemoving] = useState(null) // { photo, number }
  const [removeBusy, setRemoveBusy] = useState(false)
  const [removeError, setRemoveError] = useState('')
  const [open, setOpen] = useState(null)
  const photos = project.photos
  const room = projectLimits.photosPerProject - photos.length

  useEffect(() => {
    const dialog = viewer.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const handleFiles = async (event) => {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (files.length === 0 || uploading) return
    setNotice('')
    const found = []
    const accepted = []
    for (const file of files) {
      const problem = photoFileProblem(file)
      if (problem) found.push(`${file.name}: ${problem}`)
      else if (accepted.length >= room) found.push(`${file.name}: not uploaded, a project can have at most ${projectLimits.photosPerProject} photos.`)
      else accepted.push(file)
    }
    let added = 0
    setUploading({ done: 0, total: accepted.length })
    // One at a time: each file is cleaned and stored by the server.
    for (const [index, file] of accepted.entries()) {
      try {
        const photo = await uploadProjectPhoto(request, project.id, file)
        added += 1
        onPhotosChanged((current) => [...current, photo])
      } catch (error) {
        found.push(`${file.name}: ${describeProjectError(error, 'The upload failed. Please try again.')}`)
        if (error.status === 401 || error.status === 403 || error.status === 404 || error.status === 429) {
          for (const skipped of accepted.slice(index + 1)) found.push(`${skipped.name}: not uploaded.`)
          break
        }
      }
      setUploading({ done: index + 1, total: accepted.length })
    }
    setUploading(null)
    setProblems(found)
    if (added > 0) setNotice(`${added} ${added === 1 ? 'photo' : 'photos'} added.`)
  }

  const confirmRemove = async () => {
    if (!removing || removeBusy) return
    setRemoveBusy(true)
    setRemoveError('')
    try {
      await removeProjectPhoto(request, project.id, removing.photo.id)
      onPhotosChanged((current) => current.filter((photo) => photo.id !== removing.photo.id))
      setNotice('Photo removed.')
      setRemoving(null)
    } catch (error) {
      if (error.status === 404) {
        // Someone else removed it already.
        onPhotosChanged((current) => current.filter((photo) => photo.id !== removing.photo.id))
        setRemoving(null)
      } else {
        setRemoveError(describeProjectError(error, 'The photo could not be removed. Please try again.'))
      }
    } finally {
      setRemoveBusy(false)
    }
  }

  return (
    <section aria-labelledby="project-photos-heading" className="adm-card adm-p-sect">
      <div className="adm-card-h">
        <h2 id="project-photos-heading">Photos</h2>
        <small>
          {photos.length} of {projectLimits.photosPerProject} · internal, not on the website
        </small>
      </div>
      <div className="adm-p-sect-b">
        {canEdit && (
          <div className="adm-p-upload">
            <input
              accept={projectPhotoTypes.join(',')}
              className="adm-w-photo-file"
              id="project-photo-files"
              multiple
              onChange={handleFiles}
              ref={fileInput}
              tabIndex={-1}
              type="file"
            />
            <button
              className="adm-btn adm-btn-dark adm-btn-sm"
              disabled={Boolean(uploading) || room <= 0}
              onClick={() => fileInput.current?.click()}
              type="button"
            >
              <Icon name="camera" />
              {uploading ? `Uploading ${Math.min(uploading.done + 1, uploading.total)} of ${uploading.total}…` : 'Add photos'}
            </button>
            <span className="adm-help">
              {room <= 0
                ? 'This project has the most photos it can hold. Remove one to add another.'
                : 'JPEG, PNG or WebP, up to 15 MB each. You can choose several at once.'}
            </span>
          </div>
        )}
        {notice && <p className="adm-alert is-success" role="status">{notice}</p>}
        {problems.length > 0 && (
          <div className="adm-alert is-error" role="alert">
            <b>{problems.length === 1 ? 'One file was not added:' : 'Some files were not added:'}</b>
            <ul className="adm-p-problems">
              {problems.map((problem, index) => <li key={`${index}-${problem}`}>{problem}</li>)}
            </ul>
          </div>
        )}
        {photos.length === 0 ? (
          <p className="adm-p-none">
            {canEdit ? 'No photos yet. Add site, progress or finished-work photos here.' : 'No photos yet.'}
          </p>
        ) : (
          <ul className="adm-p-photos">
            {photos.map((photo, index) => (
              <PhotoTile
                canEdit={canEdit}
                ensure={ensure}
                key={photo.id}
                number={index + 1}
                onOpen={setOpen}
                onRemove={(target, number) => {
                  setRemoveError('')
                  setRemoving({ photo: target, number })
                }}
                photo={photo}
                retry={retry}
                url={urls[photo.id]}
              />
            ))}
          </ul>
        )}
      </div>

      <dialog
        aria-label="Project photo"
        className="adm-p-viewer"
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(null)
        }}
        onClose={() => setOpen(null)}
        ref={viewer}
      >
        {open && urls[open.id] && <img alt="Project photo, large view" src={urls[open.id]} />}
        <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => setOpen(null)} type="button">
          <Icon name="close" />
          Close
        </button>
      </dialog>

      <ConfirmationDialog
        confirmLabel="Remove photo"
        description={`Photo ${removing?.number ?? ''} will be taken off this project.`}
        error={removeError}
        isProcessing={removeBusy}
        onCancel={() => setRemoving(null)}
        onConfirm={confirmRemove}
        open={Boolean(removing)}
        processingLabel="Removing…"
        title="Remove this photo?"
        warning="The photo file is deleted. This cannot be undone."
      />
    </section>
  )
}

function ProjectDetails({ projectId, access, request, onBack, initialNotice = '' }) {
  const [project, setProject] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState(null) // { notFound, message }
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState(initialNotice)
  const [nextStatus, setNextStatus] = useState('')
  const [statusPlan, setStatusPlan] = useState(null)
  const [statusBusy, setStatusBusy] = useState(false)
  const [statusError, setStatusError] = useState('')
  const requestNumber = useRef(0)

  const load = useCallback(async () => {
    const mine = requestNumber.current + 1
    requestNumber.current = mine
    setIsLoading(true)
    setLoadError(null)
    try {
      const loaded = await loadProject(request, projectId)
      if (requestNumber.current !== mine) return
      setProject(loaded)
    } catch (error) {
      if (requestNumber.current !== mine) return
      setLoadError({
        notFound: error.status === 404,
        message: error.status === 404
          ? 'This project could not be found.'
          : describeProjectError(error, 'Unable to load the project. Please try again.'),
      })
    } finally {
      if (requestNumber.current === mine) setIsLoading(false)
    }
  }, [request, projectId])

  useEffect(() => {
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [load])

  const otherStatuses = useMemo(
    () => projectStatuses.filter((status) => status !== project?.status),
    [project?.status],
  )

  const setPhotos = useCallback((change) => {
    setProject((current) => (current ? { ...current, photos: change(current.photos) } : current))
  }, [])

  if (loadError) {
    return (
      <div className="adm-card" role="alert" style={{ padding: '28px' }}>
        <p className="adm-alert is-error" style={{ marginTop: 0 }}>{loadError.message}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '16px' }}>
          {!loadError.notFound && (
            <button className="adm-btn adm-btn-dark adm-btn-sm" onClick={load} type="button">Try again</button>
          )}
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={onBack} type="button">Back to projects</button>
        </div>
      </div>
    )
  }
  if (!project) {
    return <p className="adm-empty" role="status" style={{ borderTop: 0 }}>Loading project…</p>
  }

  if (editing) {
    return (
      <ProjectForm
        onCancel={() => setEditing(false)}
        onReload={() => {
          setEditing(false)
          load()
        }}
        onSaved={(saved) => {
          setProject(saved)
          setEditing(false)
          setNotice('Changes saved.')
        }}
        project={project}
        request={request}
      />
    )
  }

  const askStatus = (event) => {
    event.preventDefault()
    if (!nextStatus) return
    setStatusError('')
    setStatusPlan(planStatusChange(project, nextStatus))
  }

  const confirmStatus = async () => {
    if (!statusPlan || statusBusy) return
    setStatusBusy(true)
    setStatusError('')
    try {
      const saved = await updateProject(request, project.id, project.updated_at, statusPlan.changes)
      setProject(saved)
      setNotice(`Status changed to ${projectStatusLabel(saved.status)}.`)
      setStatusPlan(null)
      setNextStatus('')
    } catch (error) {
      setStatusError(describeProjectError(error, 'The status could not be changed. Please try again.'))
    } finally {
      setStatusBusy(false)
    }
  }

  const date = (value) => formatProjectDate(value) || <span className="adm-p-unset">Not set</span>

  return (
    <section aria-busy={isLoading}>
      <button className="adm-back" onClick={onBack} type="button">
        <Icon name="arrowLeft" />
        All projects
      </button>

      <div className="adm-card adm-p-head">
        <div style={{ minWidth: 0 }}>
          <p className="nm">{projectTypeLabel(project.project_type)}</p>
          <h1>{project.name}</h1>
          <div className="adm-meta">
            <ProjectStatusBadge status={project.status} />
            {project.location && (
              <span className="m"><Icon name="pin" />{project.location}</span>
            )}
            <span className="m"><Icon name="image" />{project.photos.length} {project.photos.length === 1 ? 'photo' : 'photos'}</span>
          </div>
        </div>
        {access.canEdit && (
          <button className="adm-btn adm-btn-dark" onClick={() => { setNotice(''); setEditing(true) }} type="button">
            Edit project
          </button>
        )}
      </div>

      {notice && <p className="adm-alert is-success" role="status">{notice}</p>}
      {!access.canEdit && (
        <p className="adm-notice" style={{ marginTop: '16px' }}>
          <Icon name="lock" />
          <span><b>View only.</b> Ask an administrator for project access to edit this project or its photos.</span>
        </p>
      )}

      <div className="adm-dg">
        <div>
          <section aria-labelledby="project-description-heading" className="adm-card adm-p-sect">
            <div className="adm-card-h"><h2 id="project-description-heading">Description</h2></div>
            <div className="adm-p-sect-b">
              {project.description
                ? <p className="adm-body">{project.description}</p>
                : <p className="adm-p-none">No description yet.</p>}
            </div>
          </section>

          <section aria-labelledby="project-notes-heading" className="adm-card adm-p-sect adm-sect is-em">
            <div className="adm-card-h">
              <h2 id="project-notes-heading">Internal notes</h2>
              <small><Icon name="lock" /> Staff only</small>
            </div>
            <div className="adm-p-sect-b">
              {project.internal_notes
                ? <p className="adm-body">{project.internal_notes}</p>
                : <p className="adm-p-none">No internal notes yet.</p>}
            </div>
          </section>

          <ProjectPhotos
            canEdit={access.canEdit}
            onPhotosChanged={setPhotos}
            project={project}
            request={request}
          />
        </div>

        <aside className="adm-aside">
          <div className="adm-card">
            <h2>Details</h2>
            <dl className="adm-kv">
              <div><dt>Status</dt><dd>{projectStatusLabel(project.status)}</dd></div>
              <div><dt>Type</dt><dd>{projectTypeLabel(project.project_type)}</dd></div>
              <div><dt>Location</dt><dd>{project.location || <span className="adm-p-unset">Not set</span>}</dd></div>
              <div><dt>Start date</dt><dd>{date(project.start_date)}</dd></div>
              <div><dt>Expected completion</dt><dd>{date(project.expected_completion_date)}</dd></div>
              <div><dt>Actual completion</dt><dd>{date(project.actual_completion_date)}</dd></div>
              <div><dt>Created</dt><dd><time dateTime={project.created_at}>{formatProjectTimestamp(project.created_at)}</time></dd></div>
              <div><dt>Last updated</dt><dd><time dateTime={project.updated_at}>{formatProjectTimestamp(project.updated_at)}</time></dd></div>
            </dl>
          </div>

          {access.canEdit && (
            <div className="adm-card">
              <h2>Change status</h2>
              <form onSubmit={askStatus}>
                <label className="adm-label" htmlFor="project-next-status">New status</label>
                <select
                  className="adm-select"
                  id="project-next-status"
                  onChange={(event) => setNextStatus(event.target.value)}
                  value={nextStatus}
                >
                  <option value="">Choose a status</option>
                  {otherStatuses.map((status) => (
                    <option key={status} value={status}>{projectStatusLabel(status)}</option>
                  ))}
                </select>
                <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={!nextStatus} type="submit">
                  Change status
                </button>
              </form>
            </div>
          )}
        </aside>
      </div>

      <ConfirmationDialog
        confirmLabel={statusPlan?.confirmLabel ?? 'Change status'}
        description={statusPlan?.description ?? ''}
        error={statusError}
        isProcessing={statusBusy}
        onCancel={() => setStatusPlan(null)}
        onConfirm={confirmStatus}
        open={Boolean(statusPlan)}
        processingLabel="Saving…"
        title={statusPlan?.title ?? 'Change the status?'}
        warning={statusPlan?.note || 'Nothing else about the project changes.'}
      />
      <p className="adm-foot">Braunwork Builders Corporation · Project Management</p>
    </section>
  )
}

export default ProjectDetails
