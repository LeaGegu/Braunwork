import { Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import SampleTag from '../components/SampleTag.jsx'
import { SiteVideoUrlContext } from '../components/siteVideoUrlContext.js'
import { useHeroVideo } from '../components/useHeroVideo.js'
import { usePortfolio } from '../components/usePortfolio.js'
import { useSiteContent } from '../components/useSiteContent.js'
import { useSitePhotos } from '../components/useSitePhotos.js'
import { portfolioFacts, portfolioPhotoUrl, portfolioProjectPath } from '../data/portfolio.js'
import { useMotion } from '../site/motion.js'
import { heroHighlights, placeNames, stripNames, twoDigits } from '../site/siteLogic.js'
import { SitePreviewContext } from '../site/sitePreviewContext.js'

// How long one card of the first screen stays before the next one.
const cardTime = 7000

// The first screen: the background video (the one published in Website
// Management; while there is none, the four large photos), the headline,
// and up to three more cards that play one after another: the highlights
// chosen in Website Management, then the newest published projects, then
// the service tiles (see heroHighlights). `builtInVideo`
// (src/data/siteHeroVideo.js) is what the public page shows while no video
// is published; the picture in Website Management gives none.
function Home({ heroVideo: builtInVideo = null }) {
  const { home, photos, services } = useSiteContent()
  const preview = useContext(SitePreviewContext)
  const motion = useMotion()
  const videoUrls = useContext(SiteVideoUrlContext)
  const uploaded = photos?.home_video?.[0]
  const uploadedUrls = uploaded?.video ? videoUrls(uploaded.video) : null
  const heroVideo = uploaded?.video
    ? (uploadedUrls?.src
      ? { src: uploadedUrls.src, poster: uploadedUrls.poster, caption: uploaded.caption, label: uploaded.alt }
      : null)
    : builtInVideo
  const slidePhotos = useSitePhotos('home_slides')
  const servicePhotos = useSitePhotos('services')
  const projects = usePortfolio()
  const highlights = heroHighlights(projects, services.products, home.highlights)
  const count = 1 + highlights.length

  const section = useRef(null)
  const videoRef = useRef(null)
  const hero = useHeroVideo(videoRef, heroVideo)
  const [chosen, setChosen] = useState(0)
  const [byHand, setByHand] = useState(false)
  const [onScreen, setOnScreen] = useState(true)
  const current = chosen < count ? chosen : 0
  const slide = slidePhotos.length > 0 ? slidePhotos[current % slidePhotos.length] : null
  const slideCaption = home.slides[current % Math.max(1, slidePhotos.length)]?.caption ?? ''

  // The cards play by themselves until a visitor chooses one; they wait
  // while the video is paused or the first screen is out of view.
  const playing = motion && !preview && !byHand && onScreen && count > 1 && !(hero.active && hero.held)

  useEffect(() => {
    const element = section.current
    if (!element || typeof IntersectionObserver !== 'function') return undefined
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { threshold: 0.35 })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!playing) return undefined
    const timer = setTimeout(() => setChosen((current + 1) % count), cardTime)
    return () => clearTimeout(timer)
  }, [playing, current, count])

  const choose = (index) => {
    setChosen(index)
    setByHand(true)
  }

  const names = stripNames(services)
  const scrollToService = (name) => {
    const tile = [...document.querySelectorAll('#services [data-service]')].find((item) => item.dataset.service === name)
    const target = tile ?? document.getElementById('services')
    target?.scrollIntoView({ block: tile ? 'center' : 'start', behavior: motion ? 'smooth' : 'auto' })
  }
  const goToService = (event) => {
    const name = event.target.closest('span')?.textContent.trim()
    if (name) scrollToService(name)
  }

  const kicker = [home.hero_script, home.hero_facts?.[0]].filter(Boolean).join(' · ')

  return (
    <>
      <section
        className={`hero sq bw-hero${playing ? ' auto' : ''}`}
        id="home"
        ref={section}
        style={{ '--dur': `${cardTime}ms` }}
      >
        <div className="vid">
          {hero.active ? (
            <video
              ref={videoRef}
              aria-label={heroVideo.label || 'Background video'}
              className="bw-hero-video"
              disablePictureInPicture
              loop
              muted
              onError={hero.onError}
              playsInline
              poster={heroVideo.poster || undefined}
              preload="metadata"
              src={heroVideo.src}
            />
          ) : slide && (
            <img
              alt={slide.photo.alt}
              className="bw-hero-img"
              key={current % slidePhotos.length}
              src={slide.photo.src}
              style={{ objectPosition: slide.position }}
            />
          )}
          {hero.active ? (
            <div aria-label="Background video" className="vc bw-hero-film" role="group">
              {heroVideo.caption && <span className="cap">{heroVideo.caption}</span>}
              <button aria-pressed={hero.held} onClick={hero.toggle} type="button">
                {hero.held ? 'Play video' : 'Pause video'}
              </button>
            </div>
          ) : slide && (
            <div className="vc">
              {/* The caption names the large photo; beside a highlight card it
                  would read as the card's name, so only the sample label stays. */}
              {slideCaption && current === 0 && <span aria-live="polite" className="cap">{slideCaption}</span>}
              <SampleTag className="bw-hero-sample" photo={slide.photo} />
            </div>
          )}
        </div>

        <div className="w hin">
          <div aria-live="off" className="cards">
            <div className="cd bw-hero-content" data-p="0" data-hidden={current !== 0 ? '' : undefined}>
              {kicker && <span className="kick">{kicker}</span>}
              <h1 className="bw-hero-title">
                <span>{home.hero_title}</span>
                {home.hero_title_accent && <span className="tp">{home.hero_title_accent}</span>}
              </h1>
              <p className="ln">{home.hero_lead}</p>
              <div className="bs">
                <a className="btn f" href="#contact">{home.cta_primary}</a>
                <a className="btn" href="#projects">{home.cta_secondary}</a>
              </div>
            </div>

            {highlights.map((entry, index) => {
              const place = index + 1
              if (entry.kind === 'project') {
                const { project } = entry
                return (
                  <div className="cd pj" data-p={place} data-hidden={current !== place ? '' : undefined} key={`project-${project.slug}`}>
                    <div className="tx">
                      <span className="pk">Featured project</span>
                      <p className="big">{project.title}</p>
                      <p className="pm">{portfolioFacts(project).slice(0, 2).join(' · ')}</p>
                      <div className="bs">
                        <Link className="btn f" tabIndex={current === place ? undefined : -1} to={portfolioProjectPath(project.slug)}>
                          View the project →
                        </Link>
                      </div>
                    </div>
                    <figure className="pic">
                      <img alt={`${project.title} — cover photo`} decoding="async" src={portfolioPhotoUrl(project.cover_photo_id)} />
                    </figure>
                  </div>
                )
              }
              // A service tile: its own first picture, its name and text, and
              // a way to its tile in the Services section.
              const spot = servicePhotos[entry.index]
              return (
                <div className="cd pj bw-trio-card" data-service-card={entry.index + 1} data-p={place} data-hidden={current !== place ? '' : undefined} key={`service-${entry.index}`}>
                  <div className="tx">
                    <span className="pk">Service</span>
                    <p className="big">{entry.tile.title}</p>
                    <p className="pm">{entry.tile.description}</p>
                    <div className="bs">
                      <a
                        className="btn f"
                        href="#services"
                        onClick={(event) => {
                          event.preventDefault()
                          scrollToService(entry.tile.title)
                        }}
                        tabIndex={current === place ? undefined : -1}
                      >
                        See the service →
                      </a>
                    </div>
                  </div>
                  {spot && (
                    <figure className="pic">
                      <img alt={spot.photo.alt} decoding="async" loading="lazy" src={spot.photo.src} style={{ objectPosition: spot.position }} />
                      <SampleTag compact photo={spot.photo} />
                    </figure>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {count > 1 && (
          <div className="chp bw-trio">
            <div className="w" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
              <button aria-pressed={current === 0} data-t="0" onClick={() => choose(0)} type="button">
                <i />
                <span className="n">01</span>
                <strong>{home.hero_title.replace(/[.!]+$/, '')}</strong>
              </button>
              {highlights.map((entry, index) => {
                const place = index + 1
                const name = entry.kind === 'project' ? entry.project.title : entry.tile.title
                const note = entry.kind === 'project' ? entry.project.location : 'Service'
                return (
                  <button aria-pressed={current === place} data-t={place} key={place} onClick={() => choose(place)} type="button">
                    <i />
                    <StripNumber note={note && note !== name ? note : ''} number={twoDigits(place + 1)} />
                    <strong>{name}</strong>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </section>

      {names.length > 0 && (
        // The same names are links in Services, so this moving line is
        // decoration for a screen reader; a click on a name goes to its tile.
        <div aria-hidden="true" className="mq22" onClick={goToService}>
          <div className="tr22">
            {[0, 1, 2, 3].map((set) => (
              <Fragment key={set}>
                {names.map((name, index) => (
                  <Fragment key={`${set}-${index}`}>
                    <span className={index % 2 ? 'o' : undefined}>{name}</span>
                    <i />
                  </Fragment>
                ))}
              </Fragment>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

// A card's number in the strip with the project's place, on one line: when
// the whole place does not fit, it is named by its last parts ("BGC, Taguig
// City", see placeNames), and a line still too long ends in "…" (site.css).
// The whole place is on the card itself and in the tooltip. Hidden copies of
// each version tell which one fits.
function StripNumber({ note, number }) {
  const line = useRef(null)
  const names = useMemo(() => placeNames(note), [note])
  const [level, setLevel] = useState(0)

  useLayoutEffect(() => {
    const element = line.current
    if (!element || names.length < 2) return undefined
    let live = true
    const fit = () => {
      if (!live) return
      const widths = [...element.querySelectorAll('[data-measure]')].map((copy) => copy.offsetWidth)
      const found = widths.findIndex((width) => width <= element.clientWidth)
      setLevel(found === -1 ? widths.length - 1 : found)
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null
    observer?.observe(element)
    document.fonts?.ready?.then(fit)
    return () => {
      live = false
      observer?.disconnect()
    }
  }, [names])

  const shown = names[Math.min(level, names.length - 1)]
  return (
    <span className="n" ref={line} title={names.length > 1 ? note : undefined}>
      {number}
      {shown ? <em> · {shown}</em> : null}
      {names.length > 1 && names.map((name) => (
        <span aria-hidden="true" className="bw-measure" data-measure="" key={name}>{number} · {name}</span>
      ))}
    </span>
  )
}

export default Home
