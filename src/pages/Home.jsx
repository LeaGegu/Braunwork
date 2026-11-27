import { useState } from 'react'
import Icon from '../components/Icon.jsx'
import PlanLines from '../components/PlanLines.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { sitePhotos } from '../data/sitePhotos.js'

const slides = [
  { caption: 'Residential construction', photo: sitePhotos.heroDuskHouse, position: '62% 60%' },
  { caption: 'Modular kitchen', photo: sitePhotos.kitchenDark, position: '60% 28%' },
  { caption: 'Closet', photo: sitePhotos.closetIsland, position: '62% 50%' },
  { caption: 'Vanity', photo: sitePhotos.vanityWood, position: '40% 60%' },
]

const categories = [
  {
    label: '01 — Kitchen',
    title: 'Modular Kitchen',
    description: 'Custom-designed kitchen cabinets and storage solutions made to fit your space.',
    photo: sitePhotos.kitchenDark,
    position: '50% 30%',
  },
  {
    label: '02 — Closet',
    title: 'Closet',
    description: 'Functional and customized closet systems designed for organized living.',
    photo: sitePhotos.closetIsland,
    position: '72% 50%',
  },
  {
    label: '03 — Vanity',
    title: 'Vanity',
    description: 'Custom vanity cabinets that combine practical storage and clean design.',
    photo: sitePhotos.vanityWood,
    position: '30% 70%',
  },
]

const formatIndex = (value) => String(value).padStart(2, '0')

function Home() {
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
            key={item.caption}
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
          <p className="bw-script">Since 2019</p>
          <p className="bw-kicker">Braunwork Builders Corporation</p>
          <h1 className="bw-hero-title">
            Built on experience. <span>Driven by craft.</span>
          </h1>
          <p className="bw-hero-lead">
            Braunwork Builders Corporation creates residential construction,
            modular cabinetry, and interior fit-out solutions rooted in
            craftsmanship, practical thinking, and dependable execution.
          </p>
          <div className="bw-hero-ctas">
            <a href="#contact" className="bw-btn bw-btn-bronze">
              Request a Consultation
              <Icon name="arrow" />
            </a>
            <a href="#projects" className="bw-btn bw-btn-ghost">
              View Projects
            </a>
          </div>
          <ul className="bw-hero-facts">
            <li>Dasmariñas City, Cavite</li>
            <li>Est. 2019</li>
            <li>Construction · Cabinetry · Fit-out</li>
          </ul>
        </div>

        <p aria-hidden="true" className="bw-hero-side">Kitchen · Closet · Vanity</p>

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
          {categories.map((category) => (
            <a key={category.title} className="bw-trio-card" href="#services">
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
