import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import logo from '../assets/brand/braunwork-logo-on-dark.png'
import SectionLink from '../site/SectionLink.jsx'
import { navItems } from '../site/navItems.js'

// The top bar. On the home page it floats over the first screen and turns
// solid once the page is scrolled; `currentPage` is the section on screen.
// On the other pages it is solid from the start and `currentPage` names the
// page ("about", "projects").
function Navbar({ currentPage }) {
  const { pathname } = useLocation()
  const onHome = pathname === '/'
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    if (!onHome) return undefined
    const check = () => setScrolled(window.scrollY > 40)
    check()
    window.addEventListener('scroll', check, { passive: true })
    return () => window.removeEventListener('scroll', check)
  }, [onHome])

  const close = () => setOpen(false)
  const state = `${onHome ? ' over' : ''}${onHome && scrolled ? ' solid' : ''}${open ? ' open' : ''}`

  return (
    <header className={`hd bw-nav${state}`}>
      <div className="w">
        {onHome ? (
          <a className="logo" href="#home" onClick={close}>
            <img alt="Braunwork Builders Corporation" height="257" src={logo} width="741" />
          </a>
        ) : (
          <Link className="logo" onClick={close} to="/">
            <img alt="Braunwork Builders Corporation" height="257" src={logo} width="741" />
          </Link>
        )}
        <nav aria-label="Main" className="bw-nav-links" id="bw-navigation">
          {navItems.map((item) => {
            // From another page, "About" opens the About page itself.
            if (item.id === 'about' && !onHome) {
              return (
                <Link aria-current={currentPage === 'about' ? 'page' : undefined} key={item.id} onClick={close} to="/about">
                  {item.label}
                </Link>
              )
            }
            const current = currentPage === item.id ? (onHome ? 'location' : 'page') : undefined
            return (
              <SectionLink aria-current={current} id={item.id} key={item.id} onClick={close}>
                {item.label}
              </SectionLink>
            )
          })}
        </nav>
        <SectionLink className="btn f" id="contact" onClick={close}>Start a project</SectionLink>
        <button
          aria-controls="bw-navigation"
          aria-expanded={open}
          className="mn bw-nav-toggle"
          onClick={() => setOpen((value) => !value)}
          type="button"
        >
          {open ? 'Close' : 'Menu'}
        </button>
      </div>
    </header>
  )
}

export default Navbar
