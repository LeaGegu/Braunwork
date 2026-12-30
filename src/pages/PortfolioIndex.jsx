import { useState } from 'react'
import { Link } from 'react-router-dom'
import { usePortfolio } from '../components/usePortfolio.js'
import { useSiteContent } from '../components/useSiteContent.js'
import { portfolioCategories, portfolioPhotoUrl, portfolioProjectPath } from '../data/portfolio.js'
import AskLink from '../site/AskLink.jsx'
import ClosingBand from '../site/ClosingBand.jsx'
import { Crumb, DetailFrame, DetailMessage } from '../site/DetailParts.jsx'
import { yearsPath } from '../site/detailPages.js'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import { projectsShown, projectsStep, twoDigits, yearRecapsOf } from '../site/siteLogic.js'
import { useDetailHead } from '../site/useDetailContent.js'

// All projects (/portfolio): every published project as a card, in the
// order the public list has, with the same category choices as the home
// page's Projects section. The first cards are shown at once and the rest
// a group at a time, so the page never arrives as one long wall of
// pictures. Real Braunwork work only: no sample is ever shown here.

function Cards({ projects }) {
  return (
    <ol className="dp-cards pf-grid">
      {projects.map((project, index) => {
        const place = [project.category_label, project.location].filter(Boolean).join(' · ')
        const count = project.photo_count === 1 ? '1 photo' : `${project.photo_count} photos`
        return (
          <li key={project.slug}>
            <Link aria-label={`${project.title} (${count})`} className="cd" to={portfolioProjectPath(project.slug)}>
              <span className="im">
                <img
                  alt=""
                  decoding="async"
                  loading={index < 6 ? 'eager' : 'lazy'}
                  src={portfolioPhotoUrl(project.cover_photo_id)}
                />
              </span>
              <span className="nm">{project.title}</span>
              {place && <span className="pl">{place}</span>}
              <span aria-hidden="true" className="ft">
                <span className="no">{twoDigits(index + 1)}</span>
                <span className="cn">{count}</span>
                <span className="ar">→</span>
              </span>
            </Link>
          </li>
        )
      })}
    </ol>
  )
}

function PortfolioIndexBody() {
  const projects = usePortfolio()
  const hasPublished = Array.isArray(projects) && projects.length > 0
  const categories = hasPublished ? portfolioCategories(projects) : []
  const [chosen, setChosen] = useState('')
  const [more, setMore] = useState(0)
  const category = categories.some((item) => item.key === chosen) ? chosen : ''
  // A small way to the Year in review, only while a year is published.
  const { photos } = useSiteContent()
  const hasYears = yearRecapsOf(photos).length > 0
  useDetailHead('All projects', 'portfolio')

  const crumb = <Crumb label="Projects" to="/#projects"> / All</Crumb>
  if (projects === undefined) {
    return (
      <DetailMessage crumb={crumb} title="Loading…">
        <p role="status">One moment, please.</p>
      </DetailMessage>
    )
  }
  if (!hasPublished) {
    // Nothing is published, or the Portfolio cannot be reached.
    return (
      <DetailMessage crumb={crumb} title="Portfolio coming soon.">
        <p>We are preparing a collection of Braunwork projects. Check back soon for updates.</p>
        <AskLink className="btn" label="Discuss a project" pick={{ category: 'General Inquiry', subject: '' }}>
          Discuss a Project
        </AskLink>
      </DetailMessage>
    )
  }

  const matching = category ? projects.filter((project) => project.category === category) : projects
  const visible = matching.slice(0, projectsShown(matching.length, more))
  const left = matching.length - visible.length
  const choose = (key) => { setChosen(key); setMore(0) }
  const count = matching.length === 1 ? '1 project' : `${matching.length} projects`

  return (
    <>
      <section className="pf-op">
        <div className="w">
          <Fx className="top hb24">
            <div className="tt">
              {crumb}
              <span className="kick">Projects</span>
              <Heading accent="projects." as="h1" main="All" />
            </div>
            {categories.length > 0 && (
              <div aria-label="Show projects" className="flt16 bw-pills" role="group">
                <button aria-pressed={category === ''} onClick={() => choose('')} type="button">All</button>
                {categories.map((item) => (
                  <button aria-pressed={category === item.key} key={item.key} onClick={() => choose(item.key)} type="button">
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </Fx>
          <div className="pf-bar">
            <p aria-live="polite" className="pcnt16 pf-count">
              {category ? `${count} of ${projects.length}` : count}
            </p>
            {hasYears && <Link className="lk2 pf-yr" to={yearsPath}>Year in review <span aria-hidden="true">→</span></Link>}
          </div>
          <Cards projects={visible} />
          {left > 0 && (
            <div className="pf-more">
              <button className="btn" onClick={() => setMore((value) => value + 1)} type="button">
                Show {Math.min(left, projectsStep)} more
              </button>
              <span>{visible.length} of {matching.length} shown</span>
            </div>
          )}
        </div>
      </section>
      <ClosingBand />
    </>
  )
}

function PortfolioIndex() {
  return (
    <DetailFrame currentPage="projects">
      <PortfolioIndexBody />
    </DetailFrame>
  )
}

export default PortfolioIndex
