import { useEffect, useRef, useState } from 'react'
import { projectGalleryPhotoIds } from '../../shared/projectWebsiteSpec.js'
import BuildJourney from '../site/BuildJourney.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import Photo from '../site/ProjectPhoto.jsx'
import { journeyOfProject } from '../site/journey.js'
import { splitDescription } from '../site/siteLogic.js'

// One project as visitors see it: the title, a short text with the facts
// beside the photos, a full-screen viewer for the photos and, where the
// project has one, its Build Journey (plan, work on site, turnover, a
// before/after pair). Used by the
// public project page and, with the draft and the staff member's own photo
// addresses, by the admin preview, so the preview is the real layout.
//
// project: { title, description, category_label, location, year,
//            cover_photo_id, photo_ids, journey? }
// photoUrl(id): the photo's address; undefined while it loads, null when it
//               cannot be shown.
// children: what stands above the title (the way back to the projects).
// actions: further buttons under "View all photos" (the public page's
//          link to the inquiry form).

function PortfolioProjectView({ project, photoUrl, children = null, actions = null }) {
  const [openIndex, setOpenIndex] = useState(null)
  const [flows, setFlows] = useState(false)
  const viewer = useRef(null)
  const side = useRef(null)
  const strip = useRef(null)
  const touch = useRef(null)
  const title = project.title || 'Untitled project'
  // The gallery: the cover first. Photos that stand for the plan, the work
  // on site and "before" in a Build Journey are shown there instead.
  const photoIds = [
    project.cover_photo_id,
    ...projectGalleryPhotoIds(project).filter((id) => id !== project.cover_photo_id),
  ].filter(Boolean)
  const journey = journeyOfProject(project, photoUrl)
  const { lead, rest } = splitDescription(project.description)
  const facts = [
    project.category_label && { label: 'Category', value: project.category_label },
    project.location && { label: 'Location', value: project.location },
    project.year && { label: 'Completed', value: String(project.year) },
    photoIds.length > 0 && { label: 'Photos', value: String(photoIds.length) },
  ].filter(Boolean)
  const open = openIndex !== null && openIndex < photoIds.length ? openIndex : null
  const isOpen = open !== null

  useEffect(() => {
    const dialog = viewer.current
    if (!dialog) return
    if (isOpen && !dialog.open) dialog.showModal()
    if (!isOpen && dialog.open) dialog.close()
  }, [isOpen])

  // The page behind the viewer stays where it is.
  useEffect(() => {
    if (!isOpen) return undefined
    const pageStyle = document.documentElement.style
    const before = pageStyle.getPropertyValue('overflow')
    pageStyle.setProperty('overflow', 'hidden')
    return () => pageStyle.setProperty('overflow', before)
  }, [isOpen])

  // The small photo of the one on show stays in view.
  useEffect(() => {
    const row = strip.current
    const thumb = row?.children[open]
    if (thumb && row.scrollWidth > row.clientWidth) {
      row.scrollLeft = thumb.offsetLeft - (row.clientWidth - thumb.offsetWidth) / 2
    }
  }, [open])

  // The text stays in view beside the photos only while all of it fits
  // under the top bar; otherwise it scrolls with the page.
  useEffect(() => {
    const element = side.current
    if (!element) return undefined
    const measure = () => {
      const style = getComputedStyle(element)
      const top = parseFloat(style.top) || 0
      setFlows(element.scrollHeight > window.innerHeight - top - 8)
    }
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    sizes?.observe(element)
    window.addEventListener('resize', measure)
    return () => {
      sizes?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])

  const step = (direction) => {
    setOpenIndex((current) => (current === null
      ? current
      : (current + direction + photoIds.length) % photoIds.length))
  }

  const onViewerKey = (event) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      step(1)
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      step(-1)
    }
  }

  // A click on the dark room around the photo closes the viewer.
  const onViewerClick = (event) => {
    const { target } = event
    if (target === event.currentTarget || target.classList.contains('st19') || target.classList.contains('fr19') || target.tagName === 'FIGURE') {
      setOpenIndex(null)
    }
  }

  // A swipe sideways on a touch screen steps through the photos.
  const onTouchStart = (event) => {
    touch.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }
  }
  const onTouchEnd = (event) => {
    if (!touch.current) return
    const x = event.changedTouches[0].clientX - touch.current.x
    const y = event.changedTouches[0].clientY - touch.current.y
    touch.current = null
    if (Math.abs(x) > 44 && Math.abs(x) > Math.abs(y) * 1.4) step(x < 0 ? 1 : -1)
  }

  return (
    <article className="bw-pf">
      <section className="pt19">
        <div className="w">
          {children}
          <Fx className="hb24">
            <Heading as="h1" className="bw-pf-title" main={title} />
          </Fx>
        </div>
      </section>

      <section className="pg19">
        <div className="w g19">
          <aside className="sd19">
            <Fx className={`in19${flows ? ' flow19' : ''}`} innerRef={side}>
              {(lead || rest.length > 0) && (
                <div className="ds19 bw-pf-text">
                  {lead && <h2>{lead}</h2>}
                  {rest.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
                </div>
              )}
              {facts.length > 0 && (
                <dl className="fc19 bw-pf-facts">
                  {facts.map((fact) => (
                    <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>
                  ))}
                </dl>
              )}
              {(photoIds.length > 0 || actions) && (
                <div className="bs19">
                  {photoIds.length > 0 && (
                    <button className="btn f" onClick={() => setOpenIndex(0)} type="button">
                      {photoIds.length === 1 ? 'View the photo' : `View all ${photoIds.length} photos`}
                    </button>
                  )}
                  {actions}
                </div>
              )}
            </Fx>
          </aside>

          {photoIds.length > 0 ? (
            <div className="gl19 bw-pf-gallery">
              {photoIds.map((id, index) => (
                <Fx
                  aria-label={index === 0 ? 'Open the cover photo full screen' : `Open photo ${index + 1} of ${photoIds.length} full screen`}
                  as="button"
                  className={`ph19${index === 0 ? ' lead19 bw-pf-cover' : ''}`}
                  d={index === 0 ? undefined : `${((index - 1) % 2) * 0.07}s`}
                  key={id}
                  onClick={() => setOpenIndex(index)}
                  type="button"
                >
                  <Photo
                    alt={index === 0 ? `${title} — cover photo` : `${title} — photo ${index + 1}`}
                    eager={index === 0}
                    url={photoUrl(id)}
                  />
                </Fx>
              ))}
              <p className="hint19">Select any photo to see it full screen.</p>
            </div>
          ) : (
            <div className="gl19 bw-pf-gallery">
              <div className="ph19 lead19 bw-pf-cover is-empty">
                <span className="bw-pf-wait">No cover photo chosen yet</span>
              </div>
            </div>
          )}
        </div>
      </section>

      {journey && (
        <section className="sec jn27" id="project-journey">
          <div className="w">
            <Fx className="sh16 hb24">
              <div>
                <span className="kick">Build Journey</span>
                {journey.stages.length > 0
                  ? <Heading accent="to turnover." main="From groundbreaking" />
                  : <Heading accent="and after." main="Before" />}
              </div>
              <p>
                {journey.stages.length > 0
                  ? 'How this project came about. Choose a stage to see it large.'
                  : 'Drag the line across the picture to compare the same spot before and after.'}
              </p>
            </Fx>
            <BuildJourney pair={journey.pair} stages={journey.stages} />
          </div>
        </section>
      )}

      <dialog
        aria-label={`Photos: ${title}`}
        className={`vw19 bw-pf-viewer${photoIds.length < 2 ? ' one' : ''}`}
        onClick={onViewerClick}
        onClose={() => setOpenIndex(null)}
        onKeyDown={onViewerKey}
        ref={viewer}
      >
        {isOpen && (
          <>
            <div className="tb19 bar">
              <span aria-live="polite" className="ct19">{open + 1} | {photoIds.length}</span>
              <span className="nm19">{title}</span>
              <button autoFocus className="cl19" onClick={() => setOpenIndex(null)} style={{ marginLeft: 'auto' }} type="button">
                Close <span aria-hidden="true">✕</span>
              </button>
            </div>
            <div className="st19" onTouchEnd={onTouchEnd} onTouchStart={onTouchStart}>
              <button aria-label="Previous photo" className="pv19" onClick={() => step(-1)} type="button">←</button>
              <figure>
                <div className="fr19 pic">
                  <Photo alt={`${title} — photo ${open + 1}, large view`} eager key={photoIds[open]} url={photoUrl(photoIds[open])} />
                </div>
              </figure>
              <button aria-label="Next photo" className="nx19" onClick={() => step(1)} type="button">→</button>
            </div>
            <div aria-label="Choose a photo" className="th19" ref={strip} role="group">
              {photoIds.map((id, index) => {
                const url = photoUrl(id)
                return (
                  <button aria-label={`Photo ${index + 1}`} aria-pressed={index === open} key={id} onClick={() => setOpenIndex(index)} type="button">
                    {url ? <img alt="" loading="lazy" src={url} /> : null}
                  </button>
                )
              })}
            </div>
          </>
        )}
      </dialog>
    </article>
  )
}

export default PortfolioProjectView
