import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import PortfolioProjectView from '../components/PortfolioProjectView.jsx'
import SiteContentProvider from '../components/SiteContentProvider.jsx'
import { usePortfolioProject } from '../components/usePortfolio.js'
import { portfolioPhotoUrl } from '../data/portfolio.js'
import MainLayout from '../layouts/MainLayout.jsx'

// The public page of one published project (/portfolio/<address part>).
// Only a project an administrator published has a page; everything else
// answers "not found", whatever the address.

const siteTitle = 'Braunwork Builders Corporation'

function BackLink() {
  return (
    <Link className="bw-link bw-pf-back" to="/#projects">
      <Icon name="arrowLeft" />
      All projects
    </Link>
  )
}

function Message({ title, children }) {
  return (
    <section className="bw-pf bw-pf-message">
      <div className="bw-wrap">
        <BackLink />
        <p className="bw-label">Projects / Portfolio</p>
        <h1 className="bw-pf-title">{title}</h1>
        {children}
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
      <MainLayout currentPage="projects">
        <div className="bw-pf-page">
          {status === 'loading' && (
            <Message title="Loading project…">
              <p className="bw-intro" role="status">One moment, please.</p>
            </Message>
          )}
          {status === 'missing' && (
            <Message title="Project not found">
              <p className="bw-intro">This project is not on our website, or the address has changed.</p>
              <Link className="bw-btn bw-btn-dark bw-btn-sm" to="/#projects">See our projects</Link>
            </Message>
          )}
          {status === 'error' && (
            <Message title="This project could not be loaded">
              <p className="bw-intro" role="alert">Please check your connection and try again.</p>
              <button className="bw-btn bw-btn-dark bw-btn-sm" onClick={retry} type="button">Try again</button>
            </Message>
          )}
          {status === 'found' && (
            <>
              <PortfolioProjectView photoUrl={portfolioPhotoUrl} project={project}>
                <BackLink />
              </PortfolioProjectView>
              <section className="bw-pf-cta">
                <div className="bw-wrap">
                  <div className="box">
                    <p>
                      <b>Planning something similar?</b> Tell us about your space and we will talk through what is possible.
                    </p>
                    <Link className="bw-btn bw-btn-bronze bw-btn-sm" to="/#contact">Discuss a Project</Link>
                  </div>
                </div>
              </section>
            </>
          )}
        </div>
      </MainLayout>
    </SiteContentProvider>
  )
}

export default PortfolioProject
