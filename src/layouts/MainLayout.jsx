import { useEffect, useRef } from 'react'
import Footer from '../components/Footer.jsx'
import Navbar from '../components/Navbar.jsx'
import { phoneHref } from '../data/siteContent.js'
import { useSiteContent } from '../components/useSiteContent.js'
import SectionLink from '../site/SectionLink.jsx'
import { useMotion, useScrollMotion } from '../site/motion.js'
import { pageClasses } from '../site/pageClasses.js'

function MainLayout({ children, currentPage, page = 'home' }) {
  const root = useRef(null)
  const motion = useMotion()
  const { contact } = useSiteContent()
  useScrollMotion(root, motion)

  // The public pages are dark to the very edge of the window.
  useEffect(() => {
    document.documentElement.classList.add('bw-dark-page')
    return () => document.documentElement.classList.remove('bw-dark-page')
  }, [])

  return (
    <div className={`bw-site js ${pageClasses[page] ?? pageClasses.home}${motion ? ' mo24' : ''}`} ref={root}>
      <a className="skip" href="#main">Skip to content</a>
      <Navbar currentPage={currentPage} />
      <main id="main">{children}</main>
      <Footer />
      <div className="mb">
        <SectionLink className="p" id="contact">Start a project</SectionLink>
        <a className="s" href={phoneHref(contact.phone_e164)}>Call</a>
      </div>
      <div aria-hidden="true" className="pg22" />
    </div>
  )
}

export default MainLayout
