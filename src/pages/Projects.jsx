import { useState } from 'react'
import { Link } from 'react-router-dom'
import { usePortfolio, usePortfolioPhotos } from '../components/usePortfolio.js'
import {
  portfolioCategories,
  portfolioPhotoUrl,
  portfolioProjectPath,
} from '../data/portfolio.js'
import AskLink from '../site/AskLink.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import { navLabel } from '../site/navItems.js'
import { reelEntries, twoDigits } from '../site/siteLogic.js'
import { useRow } from '../site/useRow.js'

const emptyState = {
  title: 'Portfolio coming soon.',
  description:
    'We are preparing a collection of Braunwork projects to showcase our work in construction, modular cabinetry, and interior solutions. Check back soon for updates.',
}

// The published projects (from the admin Projects page, Website tab) as one
// row of large pictures. Real Braunwork work: no sample label, and every
// card opens the project's own page. While fewer than three projects are
// published, the row also shows more photos of each.
function PublishedProjects({ projects, category }) {
  const visible = category ? projects.filter((project) => project.category === category) : projects
  const few = visible.length < 3
  const photos = usePortfolioPhotos(few ? visible : null)
  const entries = reelEntries(visible, photos)
  const { row, bar, start, end, step } = useRow(entries.map((entry) => entry.photoId).join('|'))
  const moves = !(start && end)

  let count = projects.length === 1 ? 'One published project' : `Showing all ${projects.length} projects`
  if (category) count = `Showing ${visible.length} of ${projects.length} projects`

  return (
    <Fx className="rl26">
      <div
        aria-label="Projects. Scroll sideways or use the arrows."
        className="pg16"
        ref={row}
        role="group"
        tabIndex={0}
      >
        {entries.map((entry, index) => {
          const { project } = entry
          const place = [project.category_label, project.location].filter(Boolean).join(' · ')
          return (
            <article className="pj16" key={entry.photoId} style={{ '--gi': Math.min(index, 7) }}>
              <figure className="im16">
                <img
                  alt={entry.cover ? `${project.title} — cover photo` : `${project.title} — photo ${entry.place} of ${entry.of}`}
                  decoding="async"
                  draggable={false}
                  loading="lazy"
                  src={portfolioPhotoUrl(entry.photoId)}
                />
                {entry.cover && index === 0 && <span className="tg16 f">Featured project</span>}
              </figure>
              <div className="cp16 bw-feat-info">
                <span aria-hidden="true" className="no26">{twoDigits(index + 1)}</span>
                <div>
                  <h3>{project.title}</h3>
                  <p>{entry.cover ? place : `Photo ${entry.place} of ${entry.of}`}</p>
                </div>
                <Link
                  aria-label={entry.cover ? `View project: ${project.title}` : `View project: ${project.title}, photo ${entry.place}`}
                  className="lk2"
                  to={portfolioProjectPath(project.slug)}
                >
                  View project <span aria-hidden="true">→</span>
                </Link>
              </div>
            </article>
          )
        })}
      </div>
      <div className="rn26">
        <p aria-live="polite" className="pcnt16">{count}</p>
        {moves && (
          <>
            <span aria-hidden="true" className="pb26"><i ref={bar} /></span>
            <button aria-label="Previous projects" disabled={start} onClick={() => step(-1)} type="button">←</button>
            <button aria-label="Next projects" disabled={end} onClick={() => step(1)} type="button">→</button>
          </>
        )}
        {projects.length > 2 && (
          <Link className="lk2 all26" to="/portfolio">See all projects <span aria-hidden="true">→</span></Link>
        )}
      </div>
    </Fx>
  )
}

function Projects() {
  const projects = usePortfolio()
  const hasPublished = Array.isArray(projects) && projects.length > 0
  const categories = hasPublished ? portfolioCategories(projects) : []
  const [chosen, setChosen] = useState('')
  const category = categories.some((item) => item.key === chosen) ? chosen : ''

  return (
    <section className="sec pj26" id="projects">
      <div className="w">
        <Fx className="sh16 hb24">
          <div>
            <span className="kick">{navLabel('projects')}</span>
            <Heading accent="project highlights." main="Selected work and" />
          </div>
          {categories.length > 0 && (
            <div aria-label="Show projects" className="flt16 bw-pills" role="group">
              <button aria-pressed={category === ''} onClick={() => setChosen('')} type="button">All</button>
              {categories.map((item) => (
                <button aria-pressed={category === item.key} key={item.key} onClick={() => setChosen(item.key)} type="button">
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </Fx>

        {projects === undefined ? (
          <p className="pcnt16 bw-projects-wait" role="status">Loading projects…</p>
        ) : hasPublished ? (
          <PublishedProjects category={category} key={category} projects={projects} />
        ) : (
          // Nothing is published, or the Portfolio cannot be reached.
          <Fx className="soon27 bw-soon">
            <div>
              <h3>{emptyState.title}</h3>
              <p>{emptyState.description}</p>
            </div>
            <AskLink className="btn" label="Discuss a project" pick={{ category: 'General Inquiry', subject: '' }}>
              Discuss a Project
            </AskLink>
          </Fx>
        )}
      </div>
    </section>
  )
}

export default Projects
