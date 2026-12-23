import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import SiteContentProvider from '../components/SiteContentProvider.jsx'
import { useSiteContent } from '../components/useSiteContent.js'
import MainLayout from '../layouts/MainLayout.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import { aboutParts } from '../site/navItems.js'
import About from './About.jsx'

// The About page (/about): everything the About content says, a small dot
// menu of its parts at the right edge of a wide window, and a closing band
// that leads to the inquiry form.

const siteTitle = 'Braunwork Builders Corporation'

function Dots() {
  const [current, setCurrent] = useState(aboutParts[0].id)

  useEffect(() => {
    const parts = aboutParts.map((part) => document.getElementById(part.id)).filter(Boolean)
    if (!parts.length || typeof IntersectionObserver !== 'function') return undefined
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) setCurrent(entry.target.id)
      }
    }, { rootMargin: '-45% 0px -50% 0px' })
    parts.forEach((part) => observer.observe(part))
    return () => observer.disconnect()
  }, [])

  return (
    <nav aria-label="Parts of this page" className="dots">
      {aboutParts.map((part) => (
        <a className={part.id === current ? 'cur' : undefined} href={`#${part.id}`} key={part.id}>
          <span>{part.label}</span>
        </a>
      ))}
    </nav>
  )
}

// The closing band: the Services call to action from Website Management.
function Closing() {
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

function AboutPage() {
  useEffect(() => {
    // A new page starts at its top, without the site's scrolling animation.
    window.scrollTo({ top: 0, behavior: 'instant' })
    const before = document.title
    document.title = `About — ${siteTitle}`
    return () => { document.title = before }
  }, [])

  return (
    <SiteContentProvider>
      <MainLayout currentPage="about" page="about">
        <Dots />
        <About />
        <Closing />
      </MainLayout>
    </SiteContentProvider>
  )
}

export default AboutPage
