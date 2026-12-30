import { useContext, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { SiteVideoUrlContext } from '../components/siteVideoUrlContext.js'
import { useSiteContent } from '../components/useSiteContent.js'
import ClosingBand from '../site/ClosingBand.jsx'
import { Crumb, DetailFrame, DetailMessage } from '../site/DetailParts.jsx'
import FilmViewer from '../site/FilmViewer.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import { yearAnchor } from '../site/detailPages.js'
import { useMotion } from '../site/motion.js'
import { filmClock, twoDigits, yearRecapsOf, yearSpan } from '../site/siteLogic.js'
import { useContentReady, useDetailHead } from '../site/useDetailContent.js'

// Year in review (/about/year-in-review): one chapter per year, the newest
// first. The opening shows the years on one line, each with the still
// picture of its recap. A chapter is the year in large type, the company's
// message for that year and, where there is one, the recap video in a
// frame of the video's own shape.
//
// Since the owner's "make it more professional, add motion graphic"
// (2026-12-30): while a chapter is on screen its recap plays inside the
// frame, without sound (it is stored without), and stops when the chapter
// leaves; a click opens it full screen, whole. The year's digits rise one
// after another, a fine line draws under them, the year stands once more
// as a large outline behind the chapter and drifts with the scrolling, and
// a slim bar under the top bar says which year is in view. Nothing plays
// by itself for a visitor who asked for less motion or to save data: the
// frame is then the still picture with a play mark.
//
// Everything comes from Website Management (About → Year in review); the
// page shows nothing that is not published there.

const savesData = () => typeof navigator !== 'undefined' && navigator.connection?.saveData === true
const canWatch = () => typeof IntersectionObserver === 'function'

// The frame of a recap video. `held` is true while a recap is open full
// screen (nothing plays behind it).
function RecapFrame({ year, urls, held, onOpen, onShape }) {
  const motion = useMotion()
  const plays = motion && !savesData()
  const [shape, setShape] = useState(null)
  const [near, setNear] = useState(false)
  const [inView, setInView] = useState(false)
  const [stopped, setStopped] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState({ at: 0, of: 0 })
  const stage = useRef(null)
  const player = useRef(null)

  const measure = (event) => {
    const { naturalWidth: width, naturalHeight: height } = event.currentTarget
    if (width > 0 && height > 0) {
      setShape(Number((width / height).toFixed(4)))
      onShape()
    }
  }

  // The player is added shortly before the frame comes on screen and plays
  // only while most of the frame is in view.
  useEffect(() => {
    const node = stage.current
    if (!plays || !node || !canWatch()) return undefined
    const close = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setNear(true)
    }, { rootMargin: '60% 0px 60% 0px' })
    const view = new IntersectionObserver((entries) => {
      for (const entry of entries) setInView(entry.isIntersecting && entry.intersectionRatio >= 0.5)
    }, { threshold: [0, 0.5, 1] })
    close.observe(node)
    view.observe(node)
    return () => { close.disconnect(); view.disconnect() }
  }, [plays])

  const hasPlayer = plays && near && Boolean(urls?.src)
  useEffect(() => {
    const video = player.current
    if (!hasPlayer || !video) return
    if (inView && !stopped && !held) {
      const started = video.play()
      // A browser that refuses to start it: the still picture stays, and
      // "Play" under the frame asks again. (Leaving the screen while it
      // starts is not a refusal.)
      if (started && typeof started.catch === 'function') {
        started.catch((error) => { if (error?.name === 'NotAllowedError') setStopped(true) })
      }
    } else {
      video.pause()
    }
  }, [hasPlayer, inView, stopped, held])

  const share = time.of > 0 ? Math.min(1, time.at / time.of) : 0
  return (
    <Fx as="figure" className={`yr-film${playing ? ' on' : ''}`} d=".12s" style={shape ? { '--far': shape } : undefined}>
      <div className="yr-fi">
        <div className="yr-st" ref={stage}>
          <button
            aria-label={`Play the ${year} recap`}
            className="yr-fr"
            onClick={onOpen}
            style={shape ? { '--ar': shape } : undefined}
            type="button"
          >
            {urls?.poster && <img alt="" loading="lazy" onLoad={measure} src={urls.poster} />}
            {hasPlayer && (
              <video
                aria-hidden="true"
                disablePictureInPicture
                loop
                muted
                onLoadedMetadata={(event) => setTime({ at: 0, of: event.currentTarget.duration || 0 })}
                onPause={() => setPlaying(false)}
                onPlaying={() => setPlaying(true)}
                onTimeUpdate={(event) => setTime({ at: event.currentTarget.currentTime, of: event.currentTarget.duration || 0 })}
                playsInline
                preload="metadata"
                ref={player}
                src={urls.src}
                tabIndex={-1}
              />
            )}
            <span aria-hidden="true" className="play">
              <svg fill="currentColor" height="18" viewBox="0 0 16 18" width="16"><path d="M0 0l16 9L0 18z" /></svg>
            </span>
            <span aria-hidden="true" className="fs">Full screen</span>
          </button>
        </div>
        <figcaption>
          <span className="dp-n">{year}</span>
          {hasPlayer ? (
            <>
              <button
                aria-label={stopped ? `Play the ${year} recap here` : `Pause the ${year} recap`}
                className="yr-pp"
                onClick={() => setStopped((value) => !value)}
                type="button"
              >
                {stopped ? 'Play' : 'Pause'}
              </button>
              <span aria-hidden="true" className="yr-pr"><i style={{ transform: `scaleX(${share.toFixed(4)})` }} /></span>
              <span className="dp-c">{time.of > 0 ? `${filmClock(time.at)} / ${filmClock(time.of)} · ` : ''}Without sound</span>
            </>
          ) : (
            <span className="dp-c">The year in a short film. Plays without sound.</span>
          )}
        </figcaption>
      </div>
    </Fx>
  )
}

function YearInReviewBody() {
  const ready = useContentReady()
  const { photos } = useSiteContent()
  const videoUrls = useContext(SiteVideoUrlContext)
  const years = yearRecapsOf(photos)
  const [watching, setWatching] = useState(null)
  const [inViewYear, setInViewYear] = useState(null)
  const chapters = useRef(null)
  const motion = useMotion()
  const { hash } = useLocation()
  useDetailHead('Year in review', 'years')
  const count = years.length

  // A link to one year (from the About page) arrives at that chapter. A
  // recap's frame takes its shape once its still picture has loaded, which
  // moves the chapters below it: for the first seconds after arriving the
  // page goes to the chapter again, so the visitor lands where they asked.
  const [shaped, setShaped] = useState(0)
  const [arrival] = useState(() => Date.now())
  useEffect(() => {
    if (!ready || !hash) return
    if (shaped > 0 && Date.now() - arrival > 4000) return
    document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'instant', block: 'start' })
  }, [ready, hash, shaped, arrival])

  // Which year is in view (the bar under the top bar), and how far each
  // chapter has passed through the window (--p, 0 to 1: the outline of the
  // year and the frame drift with it). The top bar's height is measured, so
  // the bar under it sits flush.
  useEffect(() => {
    const root = chapters.current
    if (!ready || !root || count === 0) return undefined
    let frame = 0
    let barHeight = -1
    const run = () => {
      frame = 0
      const top = document.querySelector('.bw-site .hd')?.offsetHeight ?? 0
      if (top !== barHeight) { barHeight = top; root.style.setProperty('--hdh', `${top}px`) }
      const height = window.innerHeight
      const middle = height * 0.5
      let current = null
      for (const chapter of root.querySelectorAll('.yr-ch')) {
        const box = chapter.getBoundingClientRect()
        if (box.top <= middle && box.bottom > middle) current = chapter.dataset.year
        if (!motion || box.bottom < -160 || box.top > height + 160) continue
        const passed = (height - box.top) / (height + box.height)
        chapter.style.setProperty('--p', Math.min(1, Math.max(0, passed)).toFixed(4))
      }
      setInViewYear(current)
    }
    const ask = () => { if (!frame) frame = requestAnimationFrame(run) }
    run()
    window.addEventListener('scroll', ask, { passive: true })
    window.addEventListener('resize', ask)
    return () => {
      window.removeEventListener('scroll', ask)
      window.removeEventListener('resize', ask)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [ready, motion, count, shaped])

  const crumb = <Crumb label="About" to="/about"> / Year in review</Crumb>
  if (!ready) {
    return (
      <DetailMessage crumb={crumb} title="Loading…">
        <p role="status">One moment, please.</p>
      </DetailMessage>
    )
  }
  if (count === 0) {
    return (
      <DetailMessage crumb={crumb} title="Year in review.">
        <p>Nothing has been published here yet.</p>
        <Link className="btn" to="/about">About Braunwork</Link>
      </DetailMessage>
    )
  }

  const watched = years.find((entry) => entry.video && entry.year === watching) ?? null
  const watchedUrls = watched ? videoUrls(watched.video) : null
  const place = years.findIndex((entry) => entry.year === inViewYear)

  return (
    <>
      <section className="yr-op">
        <div className="w">
          <Fx className="top hb24">
            <div className="tt">
              {crumb}
              <span className="kick">{yearSpan(years)}</span>
              <Heading accent="review." as="h1" main="Year in" />
            </div>
            <div className="sd">
              <p>A look back at each year: the work, the team and our thanks.</p>
            </div>
          </Fx>
          {count > 1 && (
            <Fx aria-label="Years" as="nav" className="yr-nav">
              <div className="tr" style={{ '--n': count }}>
                <span aria-hidden="true" className="ln" />
                {years.map((entry, index) => {
                  const poster = entry.video ? videoUrls(entry.video)?.poster : null
                  return (
                    <a className="yi" href={`#${yearAnchor(entry.year)}`} key={entry.year} style={{ '--i': index }}>
                      {poster
                        ? <span aria-hidden="true" className="th"><img alt="" src={poster} /></span>
                        : <span aria-hidden="true" className="th em" data-y={`’${entry.year.slice(2)}`} />}
                      <span aria-hidden="true" className="dot" />
                      <span className="yy">{entry.year}</span>
                      <span aria-hidden="true" className="kd">{entry.video ? 'Recap film' : 'Message'}</span>
                    </a>
                  )
                })}
              </div>
            </Fx>
          )}
        </div>
      </section>

      <div className="yr-chs" ref={chapters}>
        {count > 1 && (
          <nav aria-label="Year in view" className="yr-bar" data-on={place >= 0 ? 'yes' : undefined}>
            <div className="in2">
              <div className="w">
                <span aria-hidden="true" className="lb">Year in review</span>
                <span className="ys">
                  {years.map((entry) => (
                    <a aria-current={entry.year === inViewYear ? 'true' : undefined} href={`#${yearAnchor(entry.year)}`} key={entry.year}>{entry.year}</a>
                  ))}
                </span>
                <span aria-hidden="true" className="ix">{place >= 0 ? `${twoDigits(place + 1)} / ${twoDigits(count)}` : ''}</span>
              </div>
            </div>
          </nav>
        )}

        {years.map((entry, index) => {
          const urls = entry.video ? videoUrls(entry.video) : null
          const next = years[index + 1]
          return (
            <section
              aria-label={`The year ${entry.year}`}
              className={`yr-ch${entry.video ? '' : ' nov'}`}
              data-year={entry.year}
              id={yearAnchor(entry.year)}
              key={entry.year}
            >
              <span aria-hidden="true" className="yr-gh">{entry.year}</span>
              <div className="w g">
                <Fx className="tx yr-tx">
                  <div className="hd2">
                    {count > 1 && (
                      <p aria-hidden="true" className="yr-ix"><span>{twoDigits(index + 1)}</span><i /><span>{twoDigits(count)}</span></p>
                    )}
                    <h2 aria-label={entry.year} className="yr-n">
                      {[...entry.year].map((digit, at) => (
                        <span aria-hidden="true" className="dg" key={at} style={{ '--i': at }}><span>{digit}</span></span>
                      ))}
                    </h2>
                  </div>
                  <div className="bd">
                    {entry.paragraphs.length > 0 && (
                      <div className="yr-msg">
                        {entry.paragraphs.map((paragraph, at) => <p key={at} style={{ '--i': at }}>{paragraph}</p>)}
                      </div>
                    )}
                    {count > 1 && (
                      <p className="yr-go">
                        {next
                          ? <a className="lk2" href={`#${yearAnchor(next.year)}`}>Before that: {next.year} <span aria-hidden="true">↓</span></a>
                          : <a className="lk2" href={`#${yearAnchor(years[0].year)}`}>Back to {years[0].year} <span aria-hidden="true">↑</span></a>}
                      </p>
                    )}
                  </div>
                </Fx>
                {entry.video && (
                  <RecapFrame
                    held={Boolean(watched)}
                    onOpen={() => setWatching(entry.year)}
                    onShape={() => setShaped((value) => value + 1)}
                    urls={urls}
                    year={entry.year}
                  />
                )}
              </div>
            </section>
          )
        })}
      </div>

      <ClosingBand />

      <FilmViewer
        className="bw-year-viewer"
        film={watched ? { src: watchedUrls ? watchedUrls.src : undefined, poster: watchedUrls?.poster } : null}
        kind="Recap"
        label={watched ? `Recap of ${watched.year}` : 'Recap'}
        onClose={() => setWatching(null)}
        open={Boolean(watched)}
        title={watched ? watched.year : ''}
        what="the recap"
      />
    </>
  )
}

function YearInReview() {
  return (
    <DetailFrame currentPage="about">
      <YearInReviewBody />
    </DetailFrame>
  )
}

export default YearInReview
