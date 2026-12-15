import { useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { usePortfolio } from '../components/usePortfolio.js'
import {
  portfolioCategories,
  portfolioPhotoUrl,
  portfolioProjectPath,
} from '../data/portfolio.js'
import { sitePhotos } from '../data/sitePhotos.js'

const emptyState = {
  title: 'Portfolio coming soon.',
  description:
    'We are preparing a collection of Braunwork projects to showcase our work in construction, modular cabinetry, and interior solutions. Check back soon for updates.',
}

// Layout preview only: sample photos and placeholder details until approved
// Braunwork projects are available.
const previewItems = [
  { key: 'construction', filter: 'Construction', label: 'Residential Construction', photo: sitePhotos.nightHouse, position: '50% 60%' },
  { key: 'kitchen', filter: 'Kitchen', label: 'Modular Kitchen', photo: sitePhotos.kitchenDark, position: '50% 30%' },
  { key: 'closet', filter: 'Closet', label: 'Closet', photo: sitePhotos.closetIsland, position: '65% 50%' },
  { key: 'vanity', filter: 'Vanity', label: 'Vanity', photo: sitePhotos.vanityWood, position: '35% 60%' },
  { key: 'fit-out', filter: 'Fit-out', label: 'Interior Fit-out', photo: sitePhotos.wardrobeGlass, position: '50% 50%' },
  { key: 'renovation', filter: 'Renovation', label: 'Renovation', photo: sitePhotos.livingStone, position: '50% 50%' },
]

const filters = ['All', ...previewItems.map((item) => item.filter)]

// The published projects (from the admin Projects page, Website tab). Real
// Braunwork work: no sample label, and each one opens its own page.
function PublishedProjects({ projects }) {
  const [category, setCategory] = useState('')
  const [selectedSlug, setSelectedSlug] = useState(projects[0].slug)
  const categories = portfolioCategories(projects)
  const visible = category ? projects.filter((project) => project.category === category) : projects
  const selectedIndex = Math.max(0, visible.findIndex((project) => project.slug === selectedSlug))
  const selected = visible[selectedIndex]

  const chooseCategory = (key) => {
    const next = key ? projects.filter((project) => project.category === key) : projects
    setCategory(key)
    setSelectedSlug(next[0].slug)
  }

  const step = (direction) => {
    setSelectedSlug(visible[(selectedIndex + direction + visible.length) % visible.length].slug)
  }

  return (
    <>
      {categories.length > 0 && (
        <div className="bw-pills" role="group" aria-label="Filter projects by category">
          <button aria-pressed={category === ''} onClick={() => chooseCategory('')} type="button">All</button>
          {categories.map((item) => (
            <button
              key={item.key}
              aria-pressed={category === item.key}
              onClick={() => chooseCategory(item.key)}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      <div className="bw-feat">
        <Link
          aria-label={`View the project ${selected.title}`}
          className="bw-photo"
          to={portfolioProjectPath(selected.slug)}
        >
          <img
            alt={`${selected.title} — cover photo`}
            decoding="async"
            key={selected.cover_photo_id}
            loading="lazy"
            src={portfolioPhotoUrl(selected.cover_photo_id)}
          />
        </Link>
        <div className="bw-feat-info">
          <span className="kick">{selected.category_label || 'Braunwork project'}</span>
          <h3>{selected.title}</h3>
          {(selected.category_label || selected.location || selected.year) && (
            <ul className="bw-keyfacts">
              {selected.category_label && <li><Icon name="grid" />Category<em>{selected.category_label}</em></li>}
              {selected.location && <li><Icon name="pin" />Location<em>{selected.location}</em></li>}
              {selected.year && <li><Icon name="calendar" />Completed<em>{selected.year}</em></li>}
            </ul>
          )}
          {selected.summary && <p className="desc">{selected.summary}</p>}
          <div className="foot">
            <Link className="bw-link" to={portfolioProjectPath(selected.slug)}>
              View project
              <Icon name="arrow" />
            </Link>
            {visible.length > 1 && (
              <div className="arrows">
                <button aria-label="Previous project" className="bw-circ" onClick={() => step(-1)} type="button">
                  <Icon name="arrowLeft" />
                </button>
                <button aria-label="Next project" className="bw-circ" onClick={() => step(1)} type="button">
                  <Icon name="arrow" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {visible.length > 1 && (
        <div className="bw-thumbs">
          {visible.map((project) => (
            <button
              key={project.slug}
              aria-pressed={project.slug === selected.slug}
              className="bw-thumb"
              onClick={() => setSelectedSlug(project.slug)}
              type="button"
            >
              <span className="bw-photo">
                <img
                  alt=""
                  decoding="async"
                  loading="lazy"
                  src={portfolioPhotoUrl(project.cover_photo_id)}
                />
              </span>
              <b>{project.title}</b>
              <small>{[project.category_label, project.location].filter(Boolean).join(' · ')}</small>
            </button>
          ))}
        </div>
      )}

      <div className="bw-soon is-cta">
        <span className="ico"><Icon name="project" /></span>
        <p>
          <b>Planning something similar?</b> Tell us about your space and we will talk through what is possible.
        </p>
        <a className="bw-btn bw-btn-ghost bw-btn-sm" href="#contact">Discuss a Project</a>
      </div>
    </>
  )
}

function Projects() {
  const projects = usePortfolio()
  const hasPublished = Array.isArray(projects) && projects.length > 0

  return (
    <section id="projects" className="bw-projects bw-dark bw-grain">
      <div className="bw-wrap">
        <p className="bw-label">05 — Projects / Portfolio</p>
        <h2 className="bw-h2">
          Selected work and <em>project highlights.</em>
        </h2>
        {projects === undefined ? (
          <p className="bw-projects-wait" role="status">Loading projects…</p>
        ) : hasPublished ? (
          <PublishedProjects projects={projects} />
        ) : (
          <ProjectsPreview />
        )}
      </div>
    </section>
  )
}

// Shown while no project is published: the layout with sample photos and
// the "coming soon" note.
function ProjectsPreview() {
  const [activeFilter, setActiveFilter] = useState('All')
  const [selectedKey, setSelectedKey] = useState(previewItems[0].key)

  const visibleItems = activeFilter === 'All'
    ? previewItems
    : previewItems.filter((item) => item.filter === activeFilter)
  const selectedIndex = Math.max(
    0,
    visibleItems.findIndex((item) => item.key === selectedKey),
  )
  const selected = visibleItems[selectedIndex]

  const chooseFilter = (filter) => {
    const nextItems = filter === 'All'
      ? previewItems
      : previewItems.filter((item) => item.filter === filter)
    setActiveFilter(filter)
    setSelectedKey(nextItems[0].key)
  }

  const step = (direction) => {
    const nextIndex = (selectedIndex + direction + visibleItems.length) % visibleItems.length
    setSelectedKey(visibleItems[nextIndex].key)
  }

  return (
    <>
        <p className="bw-preview-note">
          <Icon name="info" />
          Preview of the portfolio layout with sample photos — not Braunwork projects.
        </p>

        <div className="bw-pills" role="group" aria-label="Filter preview by category">
          {filters.map((filter) => (
            <button
              key={filter}
              aria-pressed={activeFilter === filter}
              onClick={() => chooseFilter(filter)}
              type="button"
            >
              {filter}
            </button>
          ))}
        </div>

        <div className="bw-feat">
          <figure className="bw-photo">
            <img
              alt={selected.photo.alt}
              loading="lazy"
              src={selected.photo.src}
              style={{ objectPosition: selected.position }}
            />
            <SampleTag photo={selected.photo} />
          </figure>
          <div className="bw-feat-info">
            <span className="kick">Preview layout · {selected.label}</span>
            <h3>Approved project title</h3>
            <ul className="bw-keyfacts">
              <li><Icon name="grid" />Category<em>{selected.label}</em></li>
              <li><Icon name="pin" />Location<em className="tbc">To be confirmed</em></li>
              <li><Icon name="ruler" />Scope<em className="tbc">To be confirmed</em></li>
              <li><Icon name="calendar" />Completed<em className="tbc">To be confirmed</em></li>
            </ul>
            <p className="desc">
              An approved description of the project will appear here, together
              with verified Braunwork photographs.
            </p>
            <div className="foot">
              <span className="kick">Placeholder project</span>
              {visibleItems.length > 1 && (
                <div className="arrows">
                  <button aria-label="Previous project" className="bw-circ" onClick={() => step(-1)} type="button">
                    <Icon name="arrowLeft" />
                  </button>
                  <button aria-label="Next project" className="bw-circ" onClick={() => step(1)} type="button">
                    <Icon name="arrow" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="bw-thumbs">
          {visibleItems.map((item) => (
            <button
              key={item.key}
              aria-pressed={item.key === selected.key}
              className="bw-thumb"
              onClick={() => setSelectedKey(item.key)}
              type="button"
            >
              <span className="bw-photo">
                <img alt={item.photo.alt} loading="lazy" src={item.photo.src} style={{ objectPosition: item.position }} />
                <SampleTag compact photo={item.photo} />
              </span>
              <b>{item.label}</b>
              <small>Project title to be supplied</small>
            </button>
          ))}
        </div>

        <div className="bw-soon">
          <span className="ico"><Icon name="image" /></span>
          <p>
            <b>{emptyState.title}</b> {emptyState.description}
          </p>
          <a className="bw-btn bw-btn-ghost bw-btn-sm" href="#contact">Discuss a Project</a>
        </div>
    </>
  )
}

export default Projects
