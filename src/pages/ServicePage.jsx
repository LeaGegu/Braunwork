import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import SampleTag from '../components/SampleTag.jsx'
import { usePortfolio } from '../components/usePortfolio.js'
import { portfolioFacts, portfolioProjectPath } from '../data/portfolio.js'
import AskLink from '../site/AskLink.jsx'
import ClosingBand from '../site/ClosingBand.jsx'
import {
  Crumb,
  DetailFrame,
  DetailMessage,
  DetailPhoto,
  MaterialIndex,
  PhotoSheet,
  ServiceIndex,
} from '../site/DetailParts.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import PhotoViewer from '../site/PhotoViewer.jsx'
import { countText, longestWord, relatedProjects, servicePath } from '../site/detailPages.js'
import { navLabel } from '../site/navItems.js'
import { inquiryPickFor, twoDigits } from '../site/siteLogic.js'
import {
  useContentReady,
  useDetailHead,
  useMaterialGroups,
  useServicePages,
  viewerPhotos,
} from '../site/useDetailContent.js'

// The page of one service (/services/<name>): its title and text beside
// its first picture (the same frame for every service), then all its
// further pictures in level rows, each whole with its description; the
// materials it is made from, the published projects that show it, the next
// service as a picture, all services, and the way to the inquiry form. The address comes from the service's
// title in Website Management; an address that names no service says so.
// A further service (one of the names after the six) has the same page
// once it has a description or further pictures (W6): its name, its
// description, its photo and further pictures.

function ServiceBody({ slug }) {
  const ready = useContentReady()
  // Every service with a page, the further ones after the six.
  const { services, pages: list, fail } = useServicePages()
  const { materials, groups } = useMaterialGroups()
  const projects = usePortfolio()
  const service = list.find((entry) => entry.slug === slug) ?? null
  const status = !ready ? 'loading' : service ? 'found' : 'missing'
  useDetailHead(status === 'found' ? service.title : status === 'missing' ? 'Service not found' : null, slug)

  const pictures = service?.pictures ?? []
  const [lead, ...rest] = pictures
  const [viewing, setViewing] = useState(null)

  const crumb = <Crumb label={navLabel('services')} number={service?.number} to="/#services" />
  if (status === 'loading') {
    return (
      <DetailMessage crumb={crumb} title="Loading…">
        <p role="status">One moment, please.</p>
      </DetailMessage>
    )
  }
  if (status === 'missing') {
    return (
      <DetailMessage crumb={crumb} title="Service not found">
        <p>This service is not on our website, or its name has changed.</p>
        <Link className="btn" to="/#services">See our services</Link>
      </DetailMessage>
    )
  }

  const place = list.indexOf(service)
  const next = list.length > 1 ? list[(place + 1) % list.length] : null
  const related = relatedProjects(service.title, Array.isArray(projects) ? projects : [])

  return (
    <>
      <section className="dp-op">
        <div className="w g">
          <Fx className="tx" style={{ '--lw': longestWord(service.title) }}>
            {crumb}
            <span aria-hidden="true" className="dp-num">{twoDigits(service.number)}</span>
            <Heading as="h1" main={service.title} />
            {service.description && <p className="ds">{service.description}</p>}
            <div className="dp-act">
              <AskLink className="btn f" label={`${services.link_label}: ${service.title}`} pick={inquiryPickFor(service.title)}>
                {services.link_label}
              </AskLink>
              {pictures.length > 1 && <span className="dp-ct">{countText(pictures.length, 'photograph')}</span>}
            </div>
          </Fx>
          {lead && (
            <DetailPhoto
              className="ld"
              eager
              number={1}
              onOpen={() => setViewing(0)}
              picture={lead}
            />
          )}
        </div>
      </section>

      {rest.length > 0 && (
        <section aria-label={`Pictures: ${service.title}`} className="dp-ps">
          <div className="w">
            <PhotoSheet first={2} onFail={fail} onOpen={setViewing} pictures={rest} />
          </div>
        </section>
      )}

      <section className="sec alt dp-mx">
        <div className="w g">
          <Fx className="dh hb24">
            <span className="kick">{navLabel('materials')}</span>
            <Heading accent={materials.heading_accent} main={materials.heading} />
            {materials.intro && <p>{materials.intro}</p>}
          </Fx>
          <Fx d=".08s">
            <MaterialIndex groups={groups} />
          </Fx>
        </div>
      </section>

      {related.length > 0 && (
        <section className="sec dp-pj">
          <div className="w g">
            <Fx className="dh hb24">
              <span className="kick">{navLabel('projects')}</span>
              <h2>{service.title} <span className="tp">in our projects</span></h2>
              <Link className="lk2" to="/#projects">All projects <span aria-hidden="true">→</span></Link>
            </Fx>
            <Fx as="ul" className="pl" d=".08s">
              {related.map((project) => (
                <li key={project.slug}>
                  <Link to={portfolioProjectPath(project.slug)}>
                    <strong>{project.title}</strong>
                    <span>{portfolioFacts(project).slice(0, 2).join(' · ')}</span>
                    <i aria-hidden="true">→</i>
                  </Link>
                </li>
              ))}
            </Fx>
          </div>
        </section>
      )}

      {next && (
        <section className="sec dp-nx">
          <div className="w">
            <Fx>
              <Link aria-label={`Next service: ${next.title}`} className="nx" to={servicePath(next.slug)}>
                <span className="im">
                  {next.photo && <img alt="" loading="lazy" src={next.photo.src} style={{ objectPosition: next.position }} />}
                  <SampleTag compact photo={next.photo} />
                </span>
                <span className="tt">
                  <span className="kick">Next service · {twoDigits(next.number)}</span>
                  <strong>{next.title} <span aria-hidden="true">→</span></strong>
                  {next.pictures.length > 1 && <span className="dp-ct">{countText(next.pictures.length, 'photograph')}</span>}
                </span>
              </Link>
            </Fx>
            <div className="g dp-all">
              <Fx className="dh hb24">
                <span className="kick">{navLabel('services')}</span>
                <h2>All services</h2>
              </Fx>
              <Fx d=".08s">
                <ServiceIndex current={service.slug} list={list} />
              </Fx>
            </div>
          </div>
        </section>
      )}

      <ClosingBand />

      <PhotoViewer
        className="bw-svc-viewer"
        label={`Pictures: ${service.title}`}
        onChange={setViewing}
        open={viewing}
        photos={viewerPhotos(pictures)}
        title={service.title}
      />
    </>
  )
}

function ServicePage() {
  const { slug } = useParams()
  return (
    <DetailFrame currentPage="services">
      <ServiceBody key={slug} slug={slug} />
    </DetailFrame>
  )
}

export default ServicePage
