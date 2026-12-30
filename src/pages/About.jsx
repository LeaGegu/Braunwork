import { useContext, useState } from 'react'
import { Link } from 'react-router-dom'
import SampleTag from '../components/SampleTag.jsx'
import { usePortfolio, usePortfolioPhotos } from '../components/usePortfolio.js'
import { useSiteContent } from '../components/useSiteContent.js'
import { useMorePhotoList, useSitePhotos } from '../components/useSitePhotos.js'
import { portfolioPhotoUrl } from '../data/portfolio.js'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import { countText, teamPath, yearAnchor, yearsPath } from '../site/detailPages.js'
import { valuePanelPhotos, yearRecapsOf } from '../site/siteLogic.js'
import { SitePreviewContext } from '../site/sitePreviewContext.js'

// The story as a line of points: one chapter is shown at a time.
function Story({ story }) {
  const [chosen, setChosen] = useState(0)
  const current = chosen < story.length ? chosen : 0
  const go = (direction) => setChosen((current + direction + story.length) % story.length)

  return (
    <section className="sec alt sy19" id="story">
      <div className="w">
        <Fx className="sth19">
          <span className="kick">Our history</span>
          {story.length > 1 && (
            <div className="qn19">
              <button aria-label="Previous chapter" onClick={() => go(-1)} type="button">←</button>
              <span>{current + 1} | {story.length}</span>
              <button aria-label="Next chapter" onClick={() => go(1)} type="button">→</button>
            </div>
          )}
        </Fx>
        <Fx
          aria-label="Chapters of the story"
          className="rl19 st24 bw-story"
          role="group"
          style={{ gridTemplateColumns: `repeat(${story.length}, minmax(0, 1fr))` }}
        >
          {story.map((point, index) => (
            <button aria-pressed={current === index} data-t={index} key={index} onClick={() => setChosen(index)} style={{ '--gi': index }} type="button">
              <i aria-hidden="true" />
              <span className="m19">{point.marker}</span>
              <strong>{point.title}</strong>
            </button>
          ))}
        </Fx>
        <Fx aria-live="polite" className="stg19">
          {story.map((point, index) => (
            <article className="ch19" data-p={index} data-hidden={current !== index ? '' : undefined} key={index}>
              <span aria-hidden="true" className="bm19">{point.marker}</span>
              <div>
                <h3>{point.title}</h3>
                <p>{point.description}</p>
              </div>
            </article>
          ))}
        </Fx>
      </div>
    </section>
  )
}

// Vision and mission: two titles, one statement at a time.
function VisionMission({ about }) {
  const [chosen, setChosen] = useState(0)
  const sides = [
    { label: about.vision_label, title: about.vision_title, text: about.vision_text },
    { label: about.mission_label, title: about.mission_title, text: about.mission_text },
  ]

  return (
    <section className="sec vm19 bw-vm" id="vision">
      <div className="w g">
        <Fx aria-label="Vision or mission" className="pk19" role="group">
          {sides.map((side, index) => (
            <button aria-pressed={chosen === index} data-t={index} key={index} onClick={() => setChosen(index)} type="button">
              <span className="sm19">{side.label}</span>
              <strong>{side.title}</strong>
            </button>
          ))}
        </Fx>
        <Fx aria-live="polite" className="say19" d=".1s">
          {sides.map((side, index) => (
            <p data-p={index} data-hidden={chosen !== index ? '' : undefined} key={index}>{side.text}</p>
          ))}
        </Fx>
      </div>
    </section>
  )
}

// The core values as tall photo panels; the chosen one opens wide. With
// two texts per value a switch chooses which one is read. `photos` gives
// each panel its picture (see valuePanelPhotos).
function CoreValues({ about, photos }) {
  const detailed = Array.isArray(about.core_values) && about.core_values.length > 0
  const values = detailed
    ? about.core_values
    : about.values.map((value) => ({ title: value.title, external: value.description, internal: '' }))
  const twoTexts = detailed && values.some((value) => value.internal) && values.some((value) => value.external)
  const [chosen, setChosen] = useState(0)
  const [audience, setAudience] = useState('ext')
  const current = chosen < values.length ? chosen : 0

  return (
    <section className="sec alt cv17 bw-values-block" id="values">
      <div className="w" data-mode={twoTexts ? audience : 'ext'}>
        <Fx className="cvh17 hb24">
          <h2>{about.core_values_label || 'Core values'}</h2>
          {twoTexts && (
            <div aria-label="Whose side of each value to read" className="seg bw-value-tabs" role="group">
              <button aria-pressed={audience === 'ext'} onClick={() => setAudience('ext')} type="button">For clients</button>
              <button aria-pressed={audience === 'int'} onClick={() => setAudience('int')} type="button">For our team</button>
            </div>
          )}
        </Fx>
        <Fx className="pns17 st24 bw-values">
          {values.map((value, index) => {
            const title = String(value.title ?? '')
            const [letter = '', ...rest] = [...title]
            const picture = photos[index % Math.max(1, photos.length)]
            return (
              <article className="pn17" key={index} style={{ '--gi': index }}>
                {picture && <img alt="" loading="lazy" src={picture.src} style={{ objectPosition: picture.position }} />}
                <button aria-label={title} aria-pressed={current === index} data-t={index} onClick={() => setChosen(index)} type="button">
                  <span aria-hidden="true" className="pl17">+</span>
                </button>
                <span aria-hidden="true" className="L17 rn">{letter.toUpperCase()}</span>
                <span aria-hidden="true" className="vn17">{title}</span>
                <div className="bt17">
                  <h3><b>{letter}</b>{rest.join('')}</h3>
                  <div className="say17" data-p={index}>
                    {value.external && <p data-part="ext">{value.external}</p>}
                    {twoTexts && value.internal && <p data-part="int">{value.internal}</p>}
                    {picture?.project && <small>Photo: {picture.project.title}</small>}
                  </div>
                </div>
                {picture?.sample && <SampleTag className="ptg27" compact photo={picture} />}
              </article>
            )
          })}
        </Fx>
      </div>
    </section>
  )
}

// Everything the About page says: the opening statement, who Braunwork is,
// the story, vision and mission, the core values and the team. The page
// /about shows it (src/pages/AboutPage.jsx), and so does the About picture
// in Website Management.
function About() {
  const { about } = useSiteContent()
  const preview = useContext(SitePreviewContext)
  const [mainPhoto, smallPhoto, visionPhoto, teamPhoto] = useSitePhotos('about')
  // The value panels show the photos uploaded for About; a panel without
  // one shows a photo of a published project. (The picture in Website
  // Management leaves the projects out, so every photo spot has its place.)
  const published = usePortfolio()
  const projects = preview || !Array.isArray(published) ? [] : published.slice(0, 2)
  const projectPhotos = usePortfolioPhotos(projects)
  const panelPhotos = valuePanelPhotos([smallPhoto, visionPhoto, mainPhoto], projects, projectPhotos)
    .map((entry) => (entry.photoId ? { ...entry, src: portfolioPhotoUrl(entry.photoId) } : entry))
  const facts = [
    about.badge_value && { label: about.badge_label, value: about.badge_value },
    about.badge_text && { label: 'Location', value: about.badge_text },
  ].filter(Boolean)
  const [firstIntro, ...moreIntro] = about.intro

  return (
    <>
      <section className="ah19 ah25 bw-about-grid" id="about-top">
        <div className="w">
          <div className="g25">
            <Fx className="tx hb24 bw-about-head">
              <span className="kick">About Braunwork</span>
              <Heading accent={about.heading_accent} as="h1" main={about.heading} />
              {about.motto && <p className="motto">{about.motto}</p>}
            </Fx>
            <Fx as="figure" className="pic25 bw-stack-main" d=".15s">
              <span className="im25">
                <img alt={mainPhoto.photo.alt} src={mainPhoto.photo.src} style={{ objectPosition: mainPhoto.position }} />
                <SampleTag compact photo={mainPhoto.photo} />
              </span>
            </Fx>
          </div>
        </div>
      </section>

      <section className="who25" id="who">
        <div className="w">
          <Fx className="tx bw-about-intro">
            <span className="kick">Who we are</span>
            {firstIntro && <p className="big19">{firstIntro}</p>}
            {moreIntro.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
          </Fx>
          {facts.length > 0 && (
            <Fx as="dl" className="fc19 bw-stack-badge" d=".12s">
              {facts.map((fact) => (
                <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>
              ))}
            </Fx>
          )}
        </div>
      </section>

      {about.story.length > 0 && <Story story={about.story} />}
      <VisionMission about={about} />
      <CoreValues about={about} photos={panelPhotos} />

      <YearsBand />
      <Team about={about} teamPhoto={teamPhoto} />
    </>
  )
}

// The way to the Year in review (/about/year-in-review,
// src/pages/YearInReview.jsx): one quiet line between the core values and
// the team, with the years that have a chapter. It is there only while a
// year is published (Website Management, About → Year in review).
function YearsBand() {
  const { photos } = useSiteContent()
  const years = yearRecapsOf(photos)
  if (years.length === 0) return null
  return (
    <section aria-label="Year in review" className="yr-band bw-years-link">
      <Fx className="w yb">
        <span className="kick">Year in review</span>
        <ul className="ys">
          {years.map((entry) => (
            <li key={entry.year}>
              <Link aria-label={`The year ${entry.year} in review`} to={`${yearsPath}#${yearAnchor(entry.year)}`}>{entry.year}</Link>
            </li>
          ))}
        </ul>
        <Link className="lk2" to={yearsPath}>Look back <span aria-hidden="true">→</span></Link>
      </Fx>
    </section>
  )
}

// The team on the About page: its text and the team photo, leading to the
// team's own page (/about/team, src/pages/TeamPage.jsx), where all the team
// pictures are shown with their descriptions. No names or positions.
function Team({ about, teamPhoto }) {
  const { pictures: more } = useMorePhotoList('about_team_more')
  const pictures = [teamPhoto, ...more].filter((picture) => picture?.photo)
  const [first] = pictures

  return (
    <section className="sec abt bw-team" id="team">
      <div className="w">
        <Fx className="top hb24">
          <div>
            <span className="kick">{about.team_label}</span>
            <Heading main={about.team_title} />
          </div>
          <div>
            <p>{about.team_text}</p>
            <div className="tm29">
              <Link className="btn" to={teamPath}>Meet the team <span aria-hidden="true">→</span></Link>
              {pictures.length > 1 && <span className="dp-ct">{countText(pictures.length, 'photograph')}</span>}
            </div>
          </div>
        </Fx>
        {first ? (
          <Fx as="figure" className="bw-team-photo">
            <Link aria-label="Meet the team: all pictures" className="tl29" to={teamPath}>
              <img alt={first.photo.alt} loading="lazy" src={first.photo.src} style={{ objectPosition: first.position }} />
              <SampleTag compact photo={first.photo} />
            </Link>
          </Fx>
        ) : (
          <Fx className="nop27 bw-team-photo">
            <span>Team photo to be supplied by Braunwork</span>
          </Fx>
        )}
      </div>
    </section>
  )
}

// The short About part of the home page: the heading, the first sentence
// and one photo; the rest is on the About page.
export function AboutBand() {
  const { about } = useSiteContent()
  const [mainPhoto, , , teamPhoto] = useSitePhotos('about')
  const { pictures: teamMore } = useMorePhotoList('about_team_more')
  const picture = teamPhoto ?? teamMore[0] ?? mainPhoto

  return (
    <section className="sec ab17" id="about">
      <div className="w g17">
        <Fx className="tx hb24">
          <span className="kick">About</span>
          <Heading accent={about.heading_accent} main={about.heading} />
          {about.intro[0] && <p>{about.intro[0]}</p>}
          <div className="bs">
            <Link className="btn f" to="/about">About Braunwork →</Link>
          </div>
        </Fx>
        <Fx as="figure" className="ph17">
          <img alt={picture.photo.alt} loading="lazy" src={picture.photo.src} style={{ objectPosition: picture.position }} />
          <SampleTag compact photo={picture.photo} />
        </Fx>
      </div>
    </section>
  )
}

export default About
