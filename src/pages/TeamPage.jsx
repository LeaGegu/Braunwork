import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSiteContent } from '../components/useSiteContent.js'
import { useMorePhotoList, useSitePhotos } from '../components/useSitePhotos.js'
import ClosingBand from '../site/ClosingBand.jsx'
import { Crumb, DetailFrame, DetailMessage, DetailPhoto, PhotoSheet } from '../site/DetailParts.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import PhotoViewer from '../site/PhotoViewer.jsx'
import { countText, denseRowRule, longestWord } from '../site/detailPages.js'
import { teamEventFirst, teamEventOf } from '../site/siteLogic.js'
import { useContentReady, useDetailHead, viewerPhotos } from '../site/useDetailContent.js'

// Meet the Team (/about/team): the team's own page. The group photo and
// the team's text from Website Management open it, the photo across the
// column; the further team pictures follow in level rows, each whole, with
// its description;
// the core values as the company states them for its own team close it.
// It shows no names, positions or sentences about a person: the words are
// the About content's, the captions the pictures' descriptions.
//
// A team event (W8) is a chapter of its own after the team's pictures: its
// title, a few lines and its pictures from Website Management (About →
// Team event). The first twelve are shown at once and the rest when the
// visitor asks for them, so the page never arrives as one long wall of
// pictures; they stand smaller than the team's own pictures, about three
// to a row, with their numbers (the descriptions show full screen), and
// have their own full-screen view. No picture, no chapter.

function TeamEvent({ about }) {
  const { pictures, fail } = useMorePhotoList('about_team_event')
  const [all, setAll] = useState(false)
  const [viewing, setViewing] = useState(null)
  const event = teamEventOf(about)
  if (pictures.length === 0) return null
  const title = event.title || 'Together'
  const first = pictures.slice(0, teamEventFirst)
  const rest = pictures.slice(teamEventFirst)
  return (
    <section aria-label={title} className="tm-ev" id="event">
      <div className="w">
        <Fx className="dh hb24">
          <div>
            <span className="kick">Team event</span>
            <Heading main={title} />
          </div>
          <div className="tx">
            {event.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
            <span className="dp-ct">{countText(pictures.length, 'photograph')}</span>
          </div>
        </Fx>
        <PhotoSheet first={1} onFail={fail} onOpen={setViewing} pictures={first} ruleOf={denseRowRule} />
        {rest.length > 0 && !all && (
          <div className="pf-more tm-more">
            <button className="btn" onClick={() => setAll(true)} type="button">Show all {pictures.length} photographs</button>
            <span>{first.length} of {pictures.length} shown</span>
          </div>
        )}
        {rest.length > 0 && all && (
          <div className="all">
            <PhotoSheet first={first.length + 1} onFail={fail} onOpen={setViewing} pictures={rest} ruleOf={denseRowRule} />
            <p className="tm-ld" role="status">Loading the photographs…</p>
          </div>
        )}
      </div>
      <PhotoViewer
        className="bw-team-viewer"
        label={`Pictures: ${title}`}
        onChange={setViewing}
        open={viewing}
        photos={viewerPhotos(pictures)}
        title={title}
      />
    </section>
  )
}

function TeamBody() {
  const ready = useContentReady()
  const { about } = useSiteContent()
  const [, , , teamPhoto] = useSitePhotos('about')
  const { pictures: more, fail } = useMorePhotoList('about_team_more')
  const pictures = [teamPhoto, ...more].filter((picture) => picture?.photo)
  const [lead, ...rest] = pictures
  useDetailHead(ready ? about.team_title || 'Meet the Team' : null, 'team')
  const [viewing, setViewing] = useState(null)

  const crumb = <Crumb label="About" to="/about"> / Team</Crumb>
  if (!ready) {
    return (
      <DetailMessage crumb={crumb} title="Loading…">
        <p role="status">One moment, please.</p>
      </DetailMessage>
    )
  }

  const detailed = Array.isArray(about.core_values) && about.core_values.length > 0
  const values = detailed
    ? about.core_values.map((value) => ({ title: value.title, text: value.internal || value.external }))
    : (about.values ?? []).map((value) => ({ title: value.title, text: value.description }))

  return (
    <>
      <section className="tm-op">
        <div className="w">
          <Fx className="top hb24">
            <div className="tt" style={{ '--lw': longestWord(about.team_title || 'Meet the Team') }}>
              {crumb}
              {about.team_label && <span className="kick">{about.team_label}</span>}
              <Heading as="h1" main={about.team_title || 'Meet the Team'} />
            </div>
            {about.team_text && <p>{about.team_text}</p>}
          </Fx>
          {lead ? (
            <DetailPhoto className="ld" eager number={1} onOpen={() => setViewing(0)} picture={lead} />
          ) : (
            <Fx className="nop27">
              <span>Team photo to be supplied by Braunwork</span>
            </Fx>
          )}
        </div>
      </section>

      {rest.length > 0 && (
        <section aria-label="Pictures of the team" className="dp-ps">
          <div className="w">
            <PhotoSheet first={2} onFail={fail} onOpen={setViewing} pictures={rest} />
          </div>
        </section>
      )}

      <TeamEvent about={about} />

      {values.length > 0 && (
        <section className="sec alt tm-vl">
          <div className="w">
            <Fx className="dh hb24">
              <span className="kick">{about.core_values_label || 'Core values'}</span>
              {about.motto && <p className="mt">{about.motto}</p>}
            </Fx>
            <Fx as="ol" className="vl" kind="g24">
              {values.map((value, index) => {
                const title = String(value.title ?? '')
                const [letter = '', ...restOfTitle] = [...title]
                return (
                  <li key={index} style={{ '--gi': index }}>
                    <span aria-hidden="true" className="L">{letter.toUpperCase()}</span>
                    <h2><b>{letter}</b>{restOfTitle.join('')}</h2>
                    {value.text && <p>{value.text}</p>}
                  </li>
                )
              })}
            </Fx>
            <Fx className="bk">
              <Link className="lk2" to="/about">About Braunwork <span aria-hidden="true">→</span></Link>
            </Fx>
          </div>
        </section>
      )}

      <ClosingBand />

      <PhotoViewer
        className="bw-team-viewer"
        label="Pictures: the team"
        onChange={setViewing}
        open={viewing}
        photos={viewerPhotos(pictures)}
        title={about.team_title || 'The team'}
      />
    </>
  )
}

function TeamPage() {
  return (
    <DetailFrame currentPage="about">
      <TeamBody />
    </DetailFrame>
  )
}

export default TeamPage
