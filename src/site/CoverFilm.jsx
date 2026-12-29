import { useEffect, useRef, useState } from 'react'
import { projectFilmLength } from '../../shared/projectWebsiteSpec.js'
import Fx from './Fx.jsx'
import { prefersReducedMotion } from './motion.js'
import { filmFillsCover } from './siteLogic.js'

// The cover of a project that has a film (since 2026-12-29, the owner's
// idea): at rest it is the cover photo with a small "Film" mark. With the
// mouse over it the film plays inside the cover, without sound; a click
// pauses it and plays it again; when the mouse leaves, the photo is back.
// "Full screen" opens the film in the dark room (FilmViewer), whole.
//
// Where there is no mouse (a phone), and for a visitor who asked for less
// motion, nothing plays by itself: a tap opens the film full screen, and a
// click starts it here.
//
// No film is loaded before the visitor asks for it: the player is added to
// the page the first time the film is to play.
//
// film:     { src, seconds } (src undefined while the admin preview loads
//           it, null when it could not be loaded: the cover then only opens
//           the dark room, which says so)
// onOpen:   open the film full screen
// children: the cover photo
const hoverQuery = '(hover: hover) and (pointer: fine)'
const quietAfterViewMs = 600
const hasMouse = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.(hoverQuery).matches)

function playFilm(video, onRefused) {
  if (!video) return
  const started = video.play()
  if (started && typeof started.catch === 'function') started.catch(onRefused)
}

function CoverFilm({ children, film, onOpen, title, viewing = false }) {
  // rest: the photo · wait: asked for, not playing yet · play · pause
  const [state, setState] = useState('rest')
  const [loaded, setLoaded] = useState(false)
  const [fills, setFills] = useState(false)
  const player = useRef(null)
  const now = useRef('rest')
  // When the full-screen view closes, the mouse often still rests on the cover
  // and the browser reports it as newly arrived: for a moment after the view
  // closes that is ignored, so the cover does not start the film again by
  // itself. (Moving away and back, or a click, plays it as usual.)
  const quietUntil = useRef(0)
  const wasViewing = useRef(false)
  useEffect(() => {
    if (wasViewing.current && !viewing) quietUntil.current = performance.now() + quietAfterViewMs
    wasViewing.current = viewing
  }, [viewing])
  const length = projectFilmLength(film.seconds)

  const go = (next) => { now.current = next; setState(next) }

  // The player exists from the first time the film is asked for; it starts
  // from the beginning each time the photo gives way to it.
  useEffect(() => {
    if (state !== 'wait') return
    const video = player.current
    if (!video) return
    try { video.currentTime = 0 } catch { /* not loaded yet: it starts at the beginning anyway */ }
    playFilm(video, () => { if (now.current === 'wait') { now.current = 'rest'; setState('rest') } })
  }, [state, loaded])

  const start = () => {
    if (!film.src || now.current !== 'rest') return
    setLoaded(true)
    go('wait')
  }

  const stop = () => {
    player.current?.pause()
    if (now.current !== 'rest') go('rest')
  }

  const onClick = () => {
    if (!film.src || !hasMouse()) { stop(); onOpen(); return }
    if (now.current === 'rest') start()
    else if (now.current === 'play') { player.current?.pause(); go('pause') }
    else if (now.current === 'pause') playFilm(player.current, () => {})
  }

  const shown = state === 'play' || state === 'pause'
  const word = state === 'wait' ? 'Loading' : state === 'play' ? 'Playing' : state === 'pause' ? 'Paused' : null
  const label = state === 'play'
    ? `Pause the film of ${title}`
    : state === 'pause'
      ? `Play the film of ${title} again`
      : `Watch the film of ${title}, ${length}, without sound`

  return (
    <Fx
      className={`ph19 lead19 bw-pf-cover fm19${shown ? ' on19' : ''}${fills ? ' fill19' : ''}`}
      data-film={state}
      onMouseEnter={() => { if (hasMouse() && !viewing && performance.now() >= quietUntil.current && !prefersReducedMotion()) start() }}
      onMouseLeave={stop}
    >
      {children}
      <span aria-hidden="true" className="vl19" />
      {loaded && film.src && (
        <video
          aria-hidden="true"
          disablePictureInPicture
          loop
          muted
          onLoadedMetadata={(event) => setFills(filmFillsCover(event.currentTarget.videoWidth, event.currentTarget.videoHeight))}
          onPlaying={() => { if (now.current === 'rest') player.current?.pause(); else go('play') }}
          playsInline
          preload="auto"
          ref={player}
          src={film.src}
          tabIndex={-1}
        />
      )}
      <button aria-label={label} className="go19 bw-pf-film" onClick={onClick} type="button" />
      <span aria-hidden="true" className="lb19">
        <span className="pl19" />
        {word
          ? <span>{word}</span>
          : <><span className="hv19">Film</span><span className="tc19">Watch the film</span></>}
        <span className="tm19">{length}</span>
      </span>
      <button className="fs19" onClick={() => { stop(); onOpen() }} tabIndex={shown ? 0 : -1} type="button">
        Full screen
      </button>
    </Fx>
  )
}

export default CoverFilm
