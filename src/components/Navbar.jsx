import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import logo from '../assets/brand/braunwork-logo.png'
import Icon from './Icon.jsx'

const navItems = [
  { label: 'Home', value: 'home' },
  { label: 'About', value: 'about' },
  { label: 'Services', value: 'services' },
  { label: 'Process', value: 'process' },
  { label: 'Projects', value: 'projects' },
  { label: 'Reviews', value: 'reviews' },
  { label: 'Contact', value: 'contact' },
]

function Navbar({ currentPage }) {
  const [isOpen, setIsOpen] = useState(false)
  const [isScrolled, setIsScrolled] = useState(() => window.scrollY > 40)
  const navigate = useNavigate()

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 40)
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  const scrollToSection = (sectionId) => {
    const target = document.getElementById(sectionId)

    // On a page without the sections (a project page), open the home page
    // at that section.
    if (!target) {
      setIsOpen(false)
      navigate(sectionId === 'home' ? '/' : `/#${sectionId}`)
      return
    }

    const offset = sectionId === 'home' ? 0 : 110
    const top = target.getBoundingClientRect().top + window.scrollY - offset

    window.scrollTo({ top, behavior: 'smooth' })
    setIsOpen(false)
  }

  return (
    <header className={`bw-nav ${isScrolled ? 'is-scrolled' : ''}`}>
      <div className="bw-nav-pill">
        <button
          type="button"
          onClick={() => scrollToSection('home')}
          className="bw-nav-logo"
          aria-label="Braunwork home"
        >
          <img src={logo} alt="Braunwork — kitchen . closet . vanity" />
        </button>

        <nav aria-label="Main navigation" className="bw-nav-links">
          {navItems.map((item) => {
            const isActive = currentPage === item.value

            return (
              <button
                key={item.label}
                type="button"
                aria-current={isActive ? 'true' : undefined}
                onClick={() => scrollToSection(item.value)}
                className={`bw-nav-link ${isActive ? 'is-active' : ''}`}
              >
                {item.label}
              </button>
            )
          })}
        </nav>

        <button
          type="button"
          onClick={() => scrollToSection('contact')}
          className="bw-btn bw-btn-bronze bw-btn-sm bw-nav-cta"
        >
          Request a Consultation
        </button>

        <button
          type="button"
          className="bw-nav-toggle"
          aria-controls="bw-mobile-navigation"
          aria-expanded={isOpen}
          aria-label="Toggle navigation menu"
          onClick={() => setIsOpen((prev) => !prev)}
        >
          <Icon name={isOpen ? 'close' : 'menu'} />
          {isOpen ? 'Close' : 'Menu'}
        </button>
      </div>

      {isOpen && (
        <nav
          aria-label="Mobile navigation"
          className="bw-nav-panel"
          id="bw-mobile-navigation"
        >
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              aria-current={currentPage === item.value ? 'true' : undefined}
              className={`bw-nav-link ${currentPage === item.value ? 'is-active' : ''}`}
              onClick={() => scrollToSection(item.value)}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            className="bw-btn bw-btn-bronze"
            onClick={() => scrollToSection('contact')}
          >
            Request a Consultation
          </button>
        </nav>
      )}
    </header>
  )
}

export default Navbar
