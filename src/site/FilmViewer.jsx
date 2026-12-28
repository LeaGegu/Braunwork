import { useEffect, useRef } from 'react'

// A project's film full screen: the film plays once the visitor opened it
// (never on its own), always without sound (the stored film has none), and
// is shown whole, upright or wide. Closing stops it. The same dark room as
// the photo viewer.
//
// A video review (W7) uses the same room with `sound`: it is someone
// speaking, so it plays with its sound, which the visitor asked for by
// opening it. `kind` is the small word in the top bar, `what` how the
// player is named for screen readers.
//
// film:    { src, poster } (src undefined while the admin preview loads it,
//          null when it could not be loaded)
// open:    true while the viewer is open
// onClose: the visitor closed it
function FilmViewer({ className = '', film, kind = 'Film', label, onClose, open, sound = false, title, what = 'the film' }) {
  const viewer = useRef(null)
  const player = useRef(null)
  const isOpen = Boolean(open && film)
  const src = film?.src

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

  // It starts because the visitor asked for it; it stops when they leave.
  useEffect(() => {
    const video = player.current
    if (!isOpen || !video || !src) return undefined
    video.muted = !sound
    const started = video.play()
    if (started && typeof started.catch === 'function') started.catch(() => {})
    return () => video.pause()
  }, [isOpen, sound, src])

  // A click on the dark room around the film closes the viewer.
  const onViewerClick = (event) => {
    const { target } = event
    if (target === event.currentTarget || target.classList.contains('st19') || target.classList.contains('fr19') || target.tagName === 'FIGURE') {
      onClose()
    }
  }

  return (
    <dialog
      aria-label={label}
      className={['vw19', 'one', 'fv19', className].filter(Boolean).join(' ')}
      onClick={onViewerClick}
      // React hands a dialog's "close" on to the dialogs around it (the
      // admin preview is one): this one's closing stays its own.
      onClose={(event) => { event.stopPropagation(); onClose() }}
      ref={viewer}
    >
      {isOpen && (
        <>
          <div className="tb19 bar">
            <span className="ct19">{kind}</span>
            <span className="nm19">{title}</span>
            <button autoFocus className="cl19" onClick={onClose} style={{ marginLeft: 'auto' }} type="button">
              Close <span aria-hidden="true">✕</span>
            </button>
          </div>
          <div className="st19">
            <figure>
              <div className="fr19 pic">
                {src ? (
                  <video
                    aria-label={`${title}: ${what}`}
                    controls
                    controlsList="nodownload noremoteplayback"
                    disablePictureInPicture
                    muted={!sound}
                    playsInline
                    poster={film.poster || undefined}
                    preload="auto"
                    ref={player}
                    src={src}
                  />
                ) : src === null ? (
                  <span className="bw-pf-wait" role="alert">{sound ? 'The video could not be loaded.' : 'The film could not be loaded.'}</span>
                ) : (
                  <span className="bw-pf-wait" role="status">{sound ? 'Loading the video…' : 'Loading the film…'}</span>
                )}
              </div>
            </figure>
          </div>
        </>
      )}
    </dialog>
  )
}

export default FilmViewer
