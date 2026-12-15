import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'

// One project as visitors see it: title, facts, cover photo, description and
// the other photos. Used by the public project page and, with the draft and
// the staff member's own photo addresses, by the admin preview, so the
// preview is the real layout.
//
// project: { title, description, category_label, location, year,
//            cover_photo_id, photo_ids }
// photoUrl(id): the photo's address; undefined while it loads, null when it
//               cannot be shown.

function Photo({ alt, eager = false, url }) {
  const [failedUrl, setFailedUrl] = useState(null)

  if (url === undefined) {
    return <span className="bw-pf-wait" role="status">Loading photo…</span>
  }
  if (url === null || failedUrl === url) {
    return <span className="bw-pf-wait">Photo unavailable</span>
  }
  return (
    <img
      alt={alt}
      decoding="async"
      loading={eager ? 'eager' : 'lazy'}
      onError={() => setFailedUrl(url)}
      src={url}
    />
  )
}

function splitParagraphs(description) {
  return description.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)
}

function PortfolioProjectView({ project, photoUrl, children = null }) {
  const [openIndex, setOpenIndex] = useState(null)
  const viewer = useRef(null)
  const photoIds = [
    project.cover_photo_id,
    ...project.photo_ids.filter((id) => id !== project.cover_photo_id),
  ].filter(Boolean)
  const others = photoIds.slice(1)
  const paragraphs = splitParagraphs(project.description ?? '')
  const facts = [
    project.category_label && { icon: 'grid', label: 'Category', value: project.category_label },
    project.location && { icon: 'pin', label: 'Location', value: project.location },
    project.year && { icon: 'calendar', label: 'Completed', value: String(project.year) },
  ].filter(Boolean)
  const open = openIndex !== null && openIndex < photoIds.length ? openIndex : null

  useEffect(() => {
    const dialog = viewer.current
    if (!dialog) return
    if (open !== null && !dialog.open) dialog.showModal()
    if (open === null && dialog.open) dialog.close()
  }, [open])

  const step = (direction) => {
    setOpenIndex((current) => (current === null
      ? current
      : (current + direction + photoIds.length) % photoIds.length))
  }

  const onViewerKey = (event) => {
    if (event.key === 'ArrowRight') step(1)
    if (event.key === 'ArrowLeft') step(-1)
  }

  return (
    <article className="bw-pf">
      <div className="bw-wrap">
        {children}
        <p className="bw-label">Projects / Portfolio</p>
        <h1 className="bw-pf-title">{project.title || 'Untitled project'}</h1>
        {facts.length > 0 && (
          <ul className="bw-pf-facts">
            {facts.map((fact) => (
              <li key={fact.label}>
                <Icon name={fact.icon} />
                <span>{fact.label}</span>
                <b>{fact.value}</b>
              </li>
            ))}
          </ul>
        )}

        {photoIds.length > 0 ? (
          <button
            aria-label="Open the cover photo"
            className="bw-photo bw-pf-cover"
            onClick={() => setOpenIndex(0)}
            type="button"
          >
            <Photo alt={`${project.title} — cover photo`} eager url={photoUrl(photoIds[0])} />
          </button>
        ) : (
          <div className="bw-photo bw-pf-cover is-empty">
            <span className="bw-pf-wait">No cover photo chosen yet</span>
          </div>
        )}

        {paragraphs.length > 0 && (
          <div className="bw-pf-text">
            {paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
          </div>
        )}

        {others.length > 0 && (
          <>
            <h2 className="bw-pf-sub">More from this project</h2>
            <ul className="bw-pf-gallery">
              {others.map((id, index) => (
                <li key={id}>
                  <button
                    aria-label={`Open photo ${index + 2} of ${photoIds.length}`}
                    className="bw-photo"
                    onClick={() => setOpenIndex(index + 1)}
                    type="button"
                  >
                    <Photo alt={`${project.title} — photo ${index + 2}`} url={photoUrl(id)} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <dialog
        aria-label="Project photo"
        className="bw-pf-viewer"
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpenIndex(null)
        }}
        onClose={() => setOpenIndex(null)}
        onKeyDown={onViewerKey}
        ref={viewer}
      >
        {open !== null && (
          <>
            <div className="pic">
              <Photo alt={`${project.title} — photo ${open + 1}, large view`} eager url={photoUrl(photoIds[open])} />
            </div>
            <div className="bar">
              {photoIds.length > 1 && (
                <button aria-label="Previous photo" className="bw-circ" onClick={() => step(-1)} type="button">
                  <Icon name="arrowLeft" />
                </button>
              )}
              <span aria-live="polite">{open + 1} / {photoIds.length}</span>
              {photoIds.length > 1 && (
                <button aria-label="Next photo" className="bw-circ" onClick={() => step(1)} type="button">
                  <Icon name="arrow" />
                </button>
              )}
              <button className="bw-btn bw-btn-ghost bw-btn-sm" onClick={() => setOpenIndex(null)} type="button">
                Close
              </button>
            </div>
          </>
        )}
      </dialog>
    </article>
  )
}

export default PortfolioProjectView
