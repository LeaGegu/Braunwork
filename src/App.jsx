import { useEffect, useState } from 'react'
import MainLayout from './layouts/MainLayout.jsx'
import SiteContentProvider from './components/SiteContentProvider.jsx'
import Home from './pages/Home.jsx'
import Journey from './pages/Journey.jsx'
import { AboutBand } from './pages/About.jsx'
import { MaterialsSection, ServicesSection } from './pages/Services.jsx'
import Process from './pages/Process.jsx'
import Projects from './pages/Projects.jsx'
import Testimonials from './pages/Testimonials.jsx'
import Contact from './pages/Contact.jsx'
import { siteHeroVideo } from './data/siteHeroVideo.js'
import { navItems } from './site/navItems.js'

// The parts of the home page, in page order: the first screen, then the
// parts the top bar names.
const sectionOrder = ['home', ...navItems.map((item) => item.id)]

// Jumps to a section (no scrolling animation: the visitor just arrived).
function scrollToSection(sectionId) {
  const target = document.getElementById(sectionId)
  if (!target) return
  window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY, behavior: 'instant' })
}

function App() {
  const [activeSection, setActiveSection] = useState('home')

  // Arriving from another page with a section in the address (/#projects):
  // go there, and once more shortly after, when the sections above have
  // settled.
  useEffect(() => {
    const sectionId = window.location.hash.slice(1)
    if (!sectionOrder.includes(sectionId) || sectionId === 'home') return undefined
    scrollToSection(sectionId)
    const timer = setTimeout(() => scrollToSection(sectionId), 400)
    return () => clearTimeout(timer)
  }, [])

  // The top bar underlines the part that is in the middle of the window.
  useEffect(() => {
    const sections = sectionOrder
      .map((sectionId) => document.getElementById(sectionId))
      .filter(Boolean)

    if (!sections.length || typeof IntersectionObserver !== 'function') {
      return undefined
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveSection(entry.target.id)
        }
      },
      { rootMargin: '-45% 0px -50% 0px' },
    )

    sections.forEach((section) => observer.observe(section))

    return () => observer.disconnect()
  }, [])

  return (
    <SiteContentProvider>
      <MainLayout currentPage={activeSection} page="home">
        <Home heroVideo={siteHeroVideo} />
        <ServicesSection />
        <MaterialsSection />
        <Projects />
        <Journey />
        <Process />
        <Testimonials />
        <AboutBand />
        <Contact />
      </MainLayout>
    </SiteContentProvider>
  )
}

export default App
