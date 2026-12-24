import { useEffect, useRef, useState } from 'react'
import { projectFilmLength, projectGalleryPhotoIds } from '../../shared/projectWebsiteSpec.js'
import BuildJourney from '../site/BuildJourney.jsx'
import FilmViewer from '../site/FilmViewer.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import PhotoViewer from '../site/PhotoViewer.jsx'
import Photo from '../site/ProjectPhoto.jsx'
import { journeyOfProject } from '../site/journey.js'
import { splitDescription } from '../site/siteLogic.js'

// One project as visitors see it: the title, a short text with the facts
// beside the photos, a full-screen viewer for the photos and, where the
// project has one, its Build Journey (plan, work on site, turnover, a
// before/after pair). Used by the
// public project page and, with the draft and the staff member's own photo
// addresses, by the admin preview, so the preview is the real layout.
//
// project: { title, description, category_label, location, year,
//            cover_photo_id, photo_ids, journey?, video? }
// photoUrl(id): the photo's address; undefined while it loads, null when it
//               cannot be shown.
// filmUrls: { src, poster } of the project's film (project.video), each
//           undefined while it loads; null or missing: no film tile. The
//           film is one tile beside the cover ("Watch the film"); it plays
//           full screen, without sound, only once someone opens it.
// children: what stands above the title (the way back to the projects).
// actions: further buttons under "View all photos" (the public page's
//          link to the inquiry form).

function PortfolioProjectView({ project, photoUrl, filmUrls = null, children = null, actions = null }) {
  const [openIndex, setOpenIndex] = useState(null)
  const [filmOpen, setFilmOpen] = useState(false)
  const film = project.video && filmUrls ? { ...filmUrls, seconds: project.video.seconds } : null
  const [flows, setFlows] = useState(false)
  const side = useRef(null)
  const title = project.title || 'Untitled project'
  // The gallery: the cover first. Photos that stand for the plan, the work
  // on site and "before" in a Build Journey are shown there instead.
  const photoIds = [
    project.cover_photo_id,
    ...projectGalleryPhotoIds(project).filter((id) => id !== project.cover_photo_id),
  ].filter(Boolean)
  const journey = journeyOfProject(project, photoUrl)
  const { lead, rest } = splitDescription(project.description)
  const facts = [
    project.category_label && { label: 'Category', value: project.category_label },
    project.location && { label: 'Location', value: project.location },
    project.year && { label: 'Completed', value: String(project.year) },
    photoIds.length > 0 && { label: 'Photos', value: String(photoIds.length) },
  ].filter(Boolean)
  const viewerPhotos = photoIds.map((id, index) => ({
    key: id,
    url: photoUrl(id),
    alt: `${title} — photo ${index + 1}, large view`,
  }))

  // The text stays in view beside the photos only while all of it fits
  // under the top bar; otherwise it scrolls with the page.
  useEffect(() => {
    const element = side.current
    if (!element) return undefined
    const measure = () => {
      const style = getComputedStyle(element)
      const top = parseFloat(style.top) || 0
      setFlows(element.scrollHeight > window.innerHeight - top - 8)
    }
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    sizes?.observe(element)
    window.addEventListener('resize', measure)
    return () => {
      sizes?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])

  return (
    <article className="bw-pf">
      <section className="pt19">
        <div className="w">
          {children}
          <Fx className="hb24">
            <Heading as="h1" className="bw-pf-title" main={title} />
          </Fx>
        </div>
      </section>

      <section className="pg19">
        <div className="w g19">
          <aside className="sd19">
            <Fx className={`in19${flows ? ' flow19' : ''}`} innerRef={side}>
              {(lead || rest.length > 0) && (
                <div className="ds19 bw-pf-text">
                  {lead && <h2>{lead}</h2>}
                  {rest.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
                </div>
              )}
              {facts.length > 0 && (
                <dl className="fc19 bw-pf-facts">
                  {facts.map((fact) => (
                    <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>
                  ))}
                </dl>
              )}
              {(photoIds.length > 0 || actions) && (
                <div className="bs19">
                  {photoIds.length > 0 && (
                    <button className="btn f" onClick={() => setOpenIndex(0)} type="button">
                      {photoIds.length === 1 ? 'View the photo' : `View all ${photoIds.length} photos`}
                    </button>
                  )}
                  {actions}
                </div>
              )}
            </Fx>
          </aside>

          {photoIds.length > 0 ? (
            <div className="gl19 bw-pf-gallery">
              {photoIds.map((id, index) => [
                <Fx
                  aria-label={index === 0 ? 'Open the cover photo full screen' : `Open photo ${index + 1} of ${photoIds.length} full screen`}
                  as="button"
                  className={`ph19${index === 0 ? ' lead19 bw-pf-cover' : ''}`}
                  d={index === 0 ? undefined : `${((index - 1 + (film ? 1 : 0)) % 2) * 0.07}s`}
                  key={id}
                  onClick={() => setOpenIndex(index)}
                  type="button"
                >
                  <Photo
                    alt={index === 0 ? `${title} — cover photo` : `${title} — photo ${index + 1}`}
                    eager={index === 0}
                    url={photoUrl(id)}
                  />
                </Fx>,
                // The film: the first tile after the cover.
                index === 0 && film ? (
                  <Fx
                    aria-label={`Watch the film of ${title}, ${projectFilmLength(film.seconds)}, without sound`}
                    as="button"
                    className="ph19 fm19 bw-pf-film"
                    key="film"
                    onClick={() => setFilmOpen(true)}
                    type="button"
                  >
                    {film.poster === undefined ? (
                      <span className="bw-pf-wait" role="status">Loading the film…</span>
                    ) : film.poster ? <img alt="" decoding="async" loading="lazy" src={film.poster} /> : null}
                    <span aria-hidden="true" className="pl19" />
                    <span className="lb19">
                      <span>Watch the film</span>
                      <span className="tm19">{projectFilmLength(film.seconds)}</span>
                    </span>
                  </Fx>
                ) : null,
              ])}
              <p className="hint19">Select any photo to see it full screen.</p>
            </div>
          ) : (
            <div className="gl19 bw-pf-gallery">
              <div className="ph19 lead19 bw-pf-cover is-empty">
                <span className="bw-pf-wait">No cover photo chosen yet</span>
              </div>
            </div>
          )}
        </div>
      </section>

      {journey && (
        <section className="sec jn27" id="project-journey">
          <div className="w">
            <Fx className="sh16 hb24">
              <div>
                <span className="kick">Build Journey</span>
                <Heading accent="to turnover." main="From groundbreaking" />
              </div>
              <p>How this project came about. Choose a stage to see it large.</p>
            </Fx>
            <BuildJourney pair={journey.pair} stages={journey.stages} />
          </div>
        </section>
      )}

      {film && (
        <FilmViewer
          className="bw-pf-film-viewer"
          film={film}
          label={`Film: ${title}`}
          onClose={() => setFilmOpen(false)}
          open={filmOpen}
          title={title}
        />
      )}

      <PhotoViewer
        className="bw-pf-viewer"
        label={`Photos: ${title}`}
        onChange={setOpenIndex}
        open={openIndex}
        photos={viewerPhotos}
        title={title}
      />
    </article>
  )
}

export default PortfolioProjectView
