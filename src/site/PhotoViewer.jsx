import { useEffect, useRef } from 'react'
import SampleTag from '../components/SampleTag.jsx'
import Photo from './ProjectPhoto.jsx'

// Photos full screen: one large photo, arrows, the small photos to choose
// from, the arrow keys and a swipe. Used by a project page and by the
// pictures of a service.
//
// photos: [{ key, url, alt, caption?, sample? }]; url is undefined while the
//         address is being fetched and null when the photo cannot be shown;
//         caption stands under the large photo; sample marks a stock photo,
//         which keeps its visible label here too.
// open:   the photo on show, or null while the viewer is closed.
// onChange(next): the visitor chose another photo (a number) or closed the
//         viewer (null).
function PhotoViewer({ className = '', label, onChange, open: wanted, photos, title }) {
  const viewer = useRef(null)
  const strip = useRef(null)
  const touch = useRef(null)
  const count = photos.length
  const open = wanted !== null && wanted !== undefined && wanted < count ? wanted : null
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

  const step = (direction) => {
    if (open !== null) onChange((open + direction + count) % count)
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

  // A click on the dark room around the photo (or on the frame's ground
  // beside it) closes the viewer.
  const onViewerClick = (event) => {
    const { target } = event
    if (target === event.currentTarget || target.classList.contains('st19') || target.classList.contains('fr19') || target.classList.contains('mt19') || target.tagName === 'FIGURE') {
      onChange(null)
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

  const shown = isOpen ? photos[open] : null
  const hasCaptions = photos.some((photo) => photo.caption)

  return (
    <dialog
      aria-label={label}
      className={['vw19', className, count < 2 ? 'one' : ''].filter(Boolean).join(' ')}
      onClick={onViewerClick}
      onClose={() => onChange(null)}
      onKeyDown={onViewerKey}
      ref={viewer}
    >
      {isOpen && (
        <>
          <div className="tb19 bar">
            <span aria-live="polite" className="ct19">{open + 1} | {count}</span>
            <span className="nm19">{title}</span>
            <button autoFocus className="cl19" onClick={() => onChange(null)} style={{ marginLeft: 'auto' }} type="button">
              Close <span aria-hidden="true">✕</span>
            </button>
          </div>
          <div className="st19" onTouchEnd={onTouchEnd} onTouchStart={onTouchStart}>
            <button aria-label="Previous photo" className="pv19" onClick={() => step(-1)} type="button">←</button>
            <figure>
              <div className="fr19 pic">
                {/* One frame of the same size for every photo, each photo
                    whole inside it (site.css, "One fixed frame"). */}
                <div className="mt19">
                  <Photo alt={shown.alt} eager key={shown.key} url={shown.url} />
                  <SampleTag photo={shown} />
                </div>
              </div>
              {hasCaptions && <figcaption>{shown.caption}</figcaption>}
            </figure>
            <button aria-label="Next photo" className="nx19" onClick={() => step(1)} type="button">→</button>
          </div>
          <div aria-label="Choose a photo" className="th19" ref={strip} role="group">
            {photos.map((photo, index) => (
              <button aria-label={`Photo ${index + 1}`} aria-pressed={index === open} key={photo.key} onClick={() => onChange(index)} type="button">
                {photo.url ? <img alt="" loading="lazy" src={photo.url} /> : null}
              </button>
            ))}
          </div>
        </>
      )}
    </dialog>
  )
}

export default PhotoViewer
