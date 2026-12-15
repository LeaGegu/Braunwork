import { useEffect, useState } from 'react'
import MainLayout from './layouts/MainLayout.jsx'
import SiteContentProvider from './components/SiteContentProvider.jsx'
import Home from './pages/Home.jsx'
import About from './pages/About.jsx'
import Services from './pages/Services.jsx'
import Process from './pages/Process.jsx'
import Projects from './pages/Projects.jsx'
import Testimonials from './pages/Testimonials.jsx'
import Contact from './pages/Contact.jsx'
import { siteHeroVideo } from './data/siteHeroVideo.js'

const sectionOrder = [
  'home',
  'about',
  'services',
  'process',
  'projects',
  'reviews',
  'contact',
]

// Jumps to a section (no scrolling animation: the visitor just arrived),
// leaving room for the floating navigation bar.
function scrollToSection(sectionId) {
  const target = document.getElementById(sectionId)
  if (!target) return
  window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - 110, behavior: 'instant' })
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

  useEffect(() => {
    const sections = sectionOrder
      .map((sectionId) => document.getElementById(sectionId))
      .filter(Boolean)

    if (!sections.length) {
      return undefined
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visibleEntries = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)

        if (visibleEntries.length > 0) {
          setActiveSection(visibleEntries[0].target.id)
        }
      },
      {
        root: null,
        rootMargin: '-15% 0px -55% 0px',
        threshold: [0, 0.25, 0.5, 0.75, 1],
      },
    )

    sections.forEach((section) => observer.observe(section))

    return () => observer.disconnect()
  }, [])

  return (
    <SiteContentProvider>
      <MainLayout currentPage={activeSection}>
        <Home heroVideo={siteHeroVideo} />
        <About />
        <Services />
        <Process />
        <Projects />
        <Testimonials />
        <Contact />
      </MainLayout>
    </SiteContentProvider>
  )
}

export default App