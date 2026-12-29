import { useEffect, useRef, useState } from 'react'
import { projectGalleryPhotoIds } from '../../shared/projectWebsiteSpec.js'
import BuildJourney from '../site/BuildJourney.jsx'
import CoverFilm from '../site/CoverFilm.jsx'
import FilmViewer from '../site/FilmViewer.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import PhotoViewer from '../site/PhotoViewer.jsx'
import Photo from '../site/ProjectPhoto.jsx'
import { journeyIntro, journeyOfProject } from '../site/journey.js'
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
//           undefined while it loads; null or missing: no film. The film
//           lives in the cover (src/site/CoverFilm.jsx): the cover photo
//           with a small "Film" mark; with the mouse over it the film plays
//           there, without sound, and "Full screen" (or a tap on a phone)
//           opens it in the dark room. A project without a film keeps the
//           plain cover, which opens the photos.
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
              {photoIds.map((id, index) => (index === 0 && film ? (
                // The cover of a project with a film: the film plays in it.
                <CoverFilm film={film} key={id} onOpen={() => setFilmOpen(true)} title={title} viewing={filmOpen}>
                  <Photo alt={`${title} — cover photo`} eager url={photoUrl(id)} />
                </CoverFilm>
              ) : (
                <Fx
                  aria-label={index === 0 ? 'Open the cover photo full screen' : `Open photo ${index + 1} of ${photoIds.length} full screen`}
                  as="button"
                  className={`ph19${index === 0 ? ' lead19 bw-pf-cover' : ''}`}
                  d={index === 0 ? undefined : `${((index - 1) % 2) * 0.07}s`}
                  key={id}
                  onClick={() => setOpenIndex(index)}
                  type="button"
                >
                  <Photo
                    alt={index === 0 ? `${title} — cover photo` : `${title} — photo ${index + 1}`}
                    eager={index === 0}
                    url={photoUrl(id)}
                  />
                </Fx>
              )))}
              <p className="hint19">{film ? 'Select a photo to see it full screen.' : 'Select any photo to see it full screen.'}</p>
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
                <Heading accent={journeyIntro(journey).accent} main={journeyIntro(journey).main} />
              </div>
              <p>{journeyIntro(journey).text}</p>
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
