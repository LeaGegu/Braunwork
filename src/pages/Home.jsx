import { useState } from 'react'
import Icon from '../components/Icon.jsx'
import PlanLines from '../components/PlanLines.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { useSiteContent } from '../components/useSiteContent.js'
import { sitePhotos } from '../data/sitePhotos.js'

// The photo spots are fixed by the layout; the text comes from the Home
// content (Website Management), in the same order.
const slidePhotos = [
  { photo: sitePhotos.heroDuskHouse, position: '62% 60%' },
  { photo: sitePhotos.kitchenDark, position: '60% 28%' },
  { photo: sitePhotos.closetIsland, position: '62% 50%' },
  { photo: sitePhotos.vanityWood, position: '40% 60%' },
]

const cardPhotos = [
  { photo: sitePhotos.kitchenDark, position: '50% 30%' },
  { photo: sitePhotos.closetIsland, position: '72% 50%' },
  { photo: sitePhotos.vanityWood, position: '30% 70%' },
]

const formatIndex = (value) => String(value).padStart(2, '0')

function Home() {
  const { home } = useSiteContent()
  const slides = slidePhotos.map((spot, index) => ({ ...spot, caption: home.slides[index]?.caption ?? '' }))
  const categories = cardPhotos.map((spot, index) => ({ ...spot, ...home.cards[index] }))
  const [activeSlide, setActiveSlide] = useState(0)
  const slide = slides[activeSlide]

  const showSlide = (step) => {
    setActiveSlide((current) => (current + step + slides.length) % slides.length)
  }

  return (
    <section id="home" className="bw-hero-wrap">
      <div className="bw-hero">
        {slides.map((item, index) => (
          <img
            key={item.photo.src}
            alt={index === activeSlide ? item.photo.alt : ''}
            aria-hidden={index === activeSlide ? undefined : true}
            className={`bw-hero-img ${index === activeSlide ? 'is-active' : ''}`}
            loading={index === 0 ? 'eager' : 'lazy'}
            src={item.photo.src}
            style={{ objectPosition: item.position }}
          />
        ))}
        <div className="bw-hero-shade" />
        <PlanLines className="bw-hero-plan" />
        <SampleTag className="bw-hero-sample" photo={slide.photo} />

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
