import { useContext, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import PlanLines from '../components/PlanLines.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { SiteVideoUrlContext } from '../components/siteVideoUrlContext.js'
import { useHeroVideo } from '../components/useHeroVideo.js'
import { useSiteContent } from '../components/useSiteContent.js'
import { useSitePhotos } from '../components/useSitePhotos.js'

const formatIndex = (value) => String(value).padStart(2, '0')

// The background video is the one published in Website Management (Home →
// Photos & video). `builtInVideo` (src/data/siteHeroVideo.js) is what the
// public page shows while none is published there; the preview in Website
// Management gives none, so it shows exactly what was uploaded.
function Home({ heroVideo: builtInVideo = null }) {
  const { home, photos } = useSiteContent()
  const videoUrls = useContext(SiteVideoUrlContext)
  const uploaded = photos?.home_video?.[0]
  const uploadedUrls = uploaded?.video ? videoUrls(uploaded.video) : null
  const heroVideo = uploaded?.video
    ? (uploadedUrls?.src
      ? { src: uploadedUrls.src, poster: uploadedUrls.poster, caption: uploaded.caption, label: uploaded.alt }
      : null)
    : builtInVideo
  // The photo spots are fixed by the layout (src/data/sitePhotoSpots.js); the
  // text comes from the Home content (Website Management), in the same order.
  const slidePhotos = useSitePhotos('home_slides')
  const cardPhotos = useSitePhotos('home_cards')
  const slides = slidePhotos.map((spot, index) => ({ ...spot, caption: home.slides[index]?.caption ?? '' }))
  const categories = cardPhotos.map((spot, index) => ({ ...spot, ...home.cards[index] }))
  const [activeSlide, setActiveSlide] = useState(0)
  const slide = slides[activeSlide]
  // While the video shows, the current photo is loaded but stays invisible:
  // it is what visitors see if the video cannot be loaded.
  const videoRef = useRef(null)
  const hero = useHeroVideo(videoRef, heroVideo)

  const showSlide = (step) => {
    setActiveSlide((current) => (current + step + slides.length) % slides.length)
  }

  return (
    <section id="home" className="bw-hero-wrap">
      <div className="bw-hero">
        {slides.map((item, index) => (hero.active && index !== activeSlide ? null : (
          <img
            key={index}
            alt={index === activeSlide ? item.photo.alt : ''}
            aria-hidden={index === activeSlide && !hero.active ? undefined : true}
            className={`bw-hero-img ${index === activeSlide && !hero.active ? 'is-active' : ''}`}
            loading={index === 0 ? 'eager' : 'lazy'}
            src={item.photo.src}
            style={{ objectPosition: item.position }}
          />
        )))}
        {hero.active && (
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
        )}
        <div className="bw-hero-shade" />
        <PlanLines className="bw-hero-plan" />
        {!hero.active && <SampleTag className="bw-hero-sample" photo={slide.photo} />}

        <div className="bw-hero-content">
          {home.hero_script && <p className="bw-script">{home.hero_script}</p>}
          <p className="bw-kicker">{home.hero_kicker}</p>
          <h1 className="bw-hero-title">
            {home.hero_title}{home.hero_title_accent && <> <span>{home.hero_title_accent}</span></>}
          </h1>
          <p className="bw-hero-lead">{home.hero_lead}</p>
          <div className="bw-hero-ctas">
            <a href="#contact" className="bw-btn bw-btn-bronze">
              {home.cta_primary}
              <Icon name="arrow" />
            </a>
            <a href="#projects" className="bw-btn bw-btn-ghost">
              {home.cta_secondary}
            </a>
          </div>
          <ul className="bw-hero-facts">
            {home.hero_facts.map((fact) => <li key={fact}>{fact}</li>)}
          </ul>
        </div>

        {home.hero_side && <p aria-hidden="true" className="bw-hero-side">{home.hero_side}</p>}

        {hero.active ? (
          <div className={`bw-hero-slider bw-hero-film ${heroVideo.caption ? '' : 'is-bare'}`} role="group" aria-label="Background video">
            {heroVideo.caption && <p className="cap">{heroVideo.caption}</p>}
            <button
              aria-label={hero.held ? 'Play the video' : 'Pause the video'}
              className="bw-circ"
              onClick={hero.toggle}
              type="button"
            >
              <Icon name={hero.held ? 'play' : 'pause'} />
            </button>
          </div>
        ) : (
          <div className="bw-hero-slider" role="group" aria-label="Featured photos">
            <p aria-live="polite" className="cap">{slide.caption}</p>
            <div className="row">
              <span className="num">
                {formatIndex(activeSlide + 1)} <small>/ {formatIndex(slides.length)}</small>
              </span>
              <span aria-hidden="true" className="bar">
                <i style={{ width: `${((activeSlide + 1) / slides.length) * 100}%` }} />
              </span>
              <button
                aria-label="Previous photo"
                className="bw-circ"
                onClick={() => showSlide(-1)}
                type="button"
              >
                <Icon name="arrowLeft" />
              </button>
              <button
                aria-label="Next photo"
                className="bw-circ"
                onClick={() => showSlide(1)}
                type="button"
              >
                <Icon name="arrow" />
              </button>
            </div>
          </div>
        )}

        <div className="bw-trio">
          {categories.map((category, index) => (
            <a key={index} className="bw-trio-card" href="#services">
              <span className="bw-photo">
                <img
                  alt={category.photo.alt}
                  loading="lazy"
                  src={category.photo.src}
                  style={{ objectPosition: category.position }}
                />
                <SampleTag compact photo={category.photo} />
              </span>
              <span>
                <span className="n">{category.label}</span>
                <h3>{category.title}</h3>
                <p>{category.description}</p>
                <span className="bw-link">
                  Explore
                  <Icon name="arrow" />
                </span>
              </span>
            </a>
          ))}
        </div>
      </div>
    </section>
  )
}

export default Home
