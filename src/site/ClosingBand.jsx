import { Link } from 'react-router-dom'
import { useSiteContent } from '../components/useSiteContent.js'
import Fx from './Fx.jsx'
import Heading from './Heading.jsx'

// The closing band of a page of its own (About, a service, a material
// group, the team): the Services call to action from Website Management and
// the way to the projects.
function ClosingBand() {
  const { services, home } = useSiteContent()
  return (
    <section className="sec alt abc bw-cta-band">
      <Fx className="w hb24">
        {services.cta_label && <span className="kick">{services.cta_label}</span>}
        <Heading main={services.cta_title} />
        <div className="bs">
          <Link className="btn f" to="/#contact">{services.cta_button}</Link>
          <Link className="btn" to="/#projects">{home.cta_secondary}</Link>
        </div>
      </Fx>
    </section>
  )
}

export default ClosingBand
