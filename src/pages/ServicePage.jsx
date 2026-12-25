import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import SampleTag from '../components/SampleTag.jsx'
import AskLink from '../site/AskLink.jsx'
import ClosingBand from '../site/ClosingBand.jsx'
import {
  CardsSection,
  Crumb,
  DetailFrame,
  DetailMessage,
  DetailPhoto,
  PhotoSheet,
} from '../site/DetailParts.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import PhotoViewer from '../site/PhotoViewer.jsx'
import { countText, longestWord, lookPick, servicePath } from '../site/detailPages.js'
import { navLabel } from '../site/navItems.js'
import { inquiryPickFor, twoDigits } from '../site/siteLogic.js'
import {
  useContentReady,
  useDetailHead,
  usePhotoRatios,
  useServicePages,
  useWidth,
  viewerPhotos,
} from '../site/useDetailContent.js'

// The page of one service (/services/<name>): its title and text beside
// its first picture (the same frame for every service), then all its
// further pictures in level rows, each whole with its description; then
// the next service (its words beside its first photos), the other services
// as picture cards and the way to the inquiry form. Nothing else: the
// owner found materials and projects here overwhelming (2026-12-25). The
// address comes from the service's title in Website Management; an
// address that names no service says so.
// A further service (one of the names after the six) has the same page
// once it has a description or further pictures (W6): its name, its
// description, its photo and further pictures.

// The next service: its number, name, words and the way there, beside a
// level row of two or three of its first photos in their order, each whole
// and large (lookPick), "+N photos" on the last one when it has more. The
// row leads there too (for the pointer; the button is the one link for the
// keyboard and screen readers).
function NextService({ next }) {
  const [ref, width] = useWidth()
  const first = next.pictures.slice(0, 6)
  const { ratios, settled } = usePhotoRatios(first.map((picture) => picture.photo.src))
  const known = settled
    ? first
      .map((picture) => ({ picture, ratio: Number((ratios[picture.photo.src] ?? 0).toFixed(4)) }))
      .filter((entry) => entry.ratio > 0)
    : []
  const shown = width > 0 ? lookPick(known.map((entry) => entry.ratio), width).map((index) => known[index]) : []
  const more = next.pictures.length - shown.length
  const sum = shown.reduce((total, entry) => total + entry.ratio, 0)
  const to = servicePath(next.slug)
  return (
    <section aria-label={`Next service: ${next.title}`} className="sec alt dp-nx">
      <div className="w g">
        <Fx className="tx" style={{ '--lw': longestWord(next.title) }}>
          <span className="kick">Next service</span>
          <span aria-hidden="true" className="nb">{twoDigits(next.number)}</span>
          <h2>{next.title}</h2>
          {next.description && <p className="ds">{next.description}</p>}
          <Link aria-label={`See the service: ${next.title}`} className="btn" to={to}>
            See the service <span aria-hidden="true">→</span>
          </Link>
        </Fx>
        <div className="pw" data-ready={shown.length ? 'yes' : undefined} ref={ref}>
          {shown.length > 0 && (
            <Fx d=".1s">
              <Link aria-hidden="true" className="ph" style={{ '--n': shown.length, '--sum': sum }} tabIndex={-1} to={to}>
                {shown.map(({ picture, ratio }, index) => (
                  <span className="fr" key={picture.photo.src} style={{ flex: `${Math.round(ratio * 1000)} 1 0`, '--ar': ratio }}>
                    <img alt="" loading="lazy" src={picture.photo.src} />
                    <SampleTag compact photo={picture.photo} />
                    {index === shown.length - 1 && more > 0 && <span className="mo">+{countText(more, 'photo')}</span>}
                  </span>
                ))}
              </Link>
            </Fx>
          )}
        </div>
      </div>
    </section>
  )
}

function ServiceBody({ slug }) {
  const ready = useContentReady()
  // Every service with a page, the further ones after the six.
  const { services, pages: list, fail } = useServicePages()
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
  const cards = list.filter((entry) => entry !== service).map((entry) => ({
    key: entry.slug,
    to: servicePath(entry.slug),
    title: entry.title,
    picture: entry.pictures[0] ?? null,
    count: countText(entry.pictures.length, 'photo'),
    text: entry.description ?? '',
    number: entry.number,
  }))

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

      {next && <NextService next={next} />}

      <CardsSection
        cards={cards}
        kick={navLabel('services')}
        label="More services"
        text={services.intro}
        title="More services"
      />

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
