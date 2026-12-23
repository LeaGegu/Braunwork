import { Link } from 'react-router-dom'
import { usePortfolio } from '../components/usePortfolio.js'
import { portfolioPhotoUrl, portfolioProjectPath } from '../data/portfolio.js'
import { sitePhotos } from '../data/sitePhotos.js'
import BuildJourney from '../site/BuildJourney.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import { featuredJourneyProject, journeyOfProject, journeyOfSamples } from '../site/journey.js'
import { navLabel } from '../site/navItems.js'

// The stand-in pictures until a published project shows a journey of its
// own: labelled sample photos, like the other sections' samples. The
// comparison uses two of them, so the fourth choice can be tried out.
const samplePhotos = {
  plan: sitePhotos.blueprint,
  site: sitePhotos.constructionSite,
  turnover: sitePhotos.kitchenBright,
  before: sitePhotos.constructionSite,
  after: sitePhotos.kitchenBright,
}

// Build Journey on the home page: one project from plan to turnover. It
// shows the newest published project whose journey is switched on (on the
// project's Website tab) and leads to that project's page. While no
// published project shows one, it shows the stages and the comparison with
// sample photos.
function Journey() {
  const projects = usePortfolio()
  const featured = featuredJourneyProject(projects)
  const waiting = projects === undefined
  const journey = featured
    ? journeyOfProject(featured, portfolioPhotoUrl)
    : journeyOfSamples(waiting ? {} : samplePhotos)

  let lede = 'Three stages of one project, here with sample images. Choose a stage to see it large.'
  if (waiting) lede = 'Choose a stage to see it large.'
  if (featured) lede = `${featured.title}. Choose a stage to see it large.`

  return (
    <section className="sec alt jn27" id="journey">
      <div className="w">
        <Fx className="sh16 hb24">
          <div>
            <span className="kick">{navLabel('journey')}</span>
            <Heading accent="to turnover." main="From groundbreaking" />
          </div>
          <p>
            {lede}
            {featured && (
              <Link className="lk2 jl27" to={portfolioProjectPath(featured.slug)}>
                View project <span aria-hidden="true">→</span>
              </Link>
            )}
          </p>
        </Fx>
        <BuildJourney key={featured ? featured.slug : 'samples'} pair={journey.pair} stages={journey.stages} />
      </div>
    </section>
  )
}

export default Journey
