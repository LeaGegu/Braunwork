import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import PortfolioProjectView from '../components/PortfolioProjectView.jsx'
import SiteContentProvider from '../components/SiteContentProvider.jsx'
import { usePortfolio, usePortfolioProject } from '../components/usePortfolio.js'
import { portfolioFacts, portfolioFilmUrls, portfolioPhotoUrl, portfolioProjectPath } from '../data/portfolio.js'
import MainLayout from '../layouts/MainLayout.jsx'
import Fx from '../site/Fx.jsx'

// The public page of one published project (/portfolio/<address part>).
// Only a project an administrator published has a page; everything else
// answers "not found", whatever the address.

const siteTitle = 'Braunwork Builders Corporation'

// The way back to the projects, above the title.
function Crumb({ project = null }) {
  return (
    <p className="crumb">
      <Link className="bw-pf-back" to="/#projects">Projects</Link>
      {project?.category_label ? ` / ${project.category_label}` : ''}
    </p>
  )
}

function Message({ title, children }) {
  return (
    <section className="pt19 bw-pf bw-pf-message">
      <div className="w">
        <Crumb />
        <h1 className="bw-pf-title">{title}</h1>
        <div className="msg27">{children}</div>
      </div>
    </section>
  )
}

// What closes the page: the next published project (when there is another
// one) and the way to the inquiry form.
function Closing({ slug }) {
  const projects = usePortfolio()
  const list = Array.isArray(projects) ? projects : []
  const place = list.findIndex((project) => project.slug === slug)
  const next = list.length > 1 && place >= 0 ? list[(place + 1) % list.length] : null

  return (
    <section className="sec alt nb19 bw-pf-cta">
      <div className="w">
        <Fx className={`g${next ? '' : ' solo27'}`}>
          {next && (
            <Link className="np19" to={portfolioProjectPath(next.slug)}>
              <figure>
                <img alt={`${next.title} — cover photo`} loading="lazy" src={portfolioPhotoUrl(next.cover_photo_id)} />
              </figure>
              <div>
                <span className="kick">Next project</span>
                <h2>{next.title} <span aria-hidden="true">→</span></h2>
                <span className="mu">{portfolioFacts(next).slice(0, 2).join(' · ')}</span>
              </div>
            </Link>
          )}
          <div className="cta19">
            <h2>Planning something <span className="tp">similar?</span></h2>
            <p>Tell us about your space and we will talk through what is possible.</p>
            <Link className="btn f" to="/#contact">Discuss a Project</Link>
          </div>
        </Fx>
      </div>
    </section>
  )
}

function PortfolioProject() {
  const { slug } = useParams()
  const { status, project, retry } = usePortfolioProject(slug)

  useEffect(() => {
    // A new page starts at its top, without the site's scrolling animation.
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [slug])

  useEffect(() => {
    const before = document.title
    if (status === 'found') document.title = `${project.title} — ${siteTitle}`
    else if (status === 'missing') document.title = `Project not found — ${siteTitle}`
    return () => { document.title = before }
  }, [status, project])

  return (
    <SiteContentProvider>
      <MainLayout currentPage="projects" page="project">
        <div className="bw-pf-page">
          {status === 'loading' && (
            <Message title="Loading project…">
              <p role="status">One moment, please.</p>
            </Message>
          )}
          {status === 'missing' && (
            <Message title="Project not found">
              <p>This project is not on our website, or the address has changed.</p>
              <Link className="btn" to="/#projects">See our projects</Link>
            </Message>
          )}
          {status === 'error' && (
            <Message title="This project could not be loaded">
              <p role="alert">Please check your connection and try again.</p>
              <button className="btn" onClick={retry} type="button">Try again</button>
            </Message>
          )}
          {status === 'found' && (
            <>
              <PortfolioProjectView
                actions={<Link className="btn" to="/#contact">Start a project</Link>}
                filmUrls={portfolioFilmUrls(project.video)}
                key={project.slug}
                photoUrl={portfolioPhotoUrl}
                project={project}
              >
                <Crumb project={project} />
              </PortfolioProjectView>
              <Closing slug={project.slug} />
            </>
          )}
        </div>
      </MainLayout>
    </SiteContentProvider>
  )
}

export default PortfolioProject
