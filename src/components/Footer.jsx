import { Link, useLocation } from 'react-router-dom'
import { websiteOtherServiceMoreField } from '../../shared/websiteContentSpec.js'
import logo from '../assets/brand/braunwork-logo-on-dark.png'
// The company's wordmark (the owner's file of 2026-12-24, corporate-wordmark.jpg,
// black on white): the same shapes with the lettering turned light for this ground.
import wordmark from '../assets/brand/corporate-wordmark-on-dark.png'
import Fx from '../site/Fx.jsx'
import SectionLink from '../site/SectionLink.jsx'
import { furtherHasPage, furtherSlugs, servicePath, slugOf, slugsOf } from '../site/detailPages.js'
import {
  emailHref,
  footerLocationLine,
  formatPhone,
  instagramUrl,
  phoneHref,
} from '../data/siteContent.js'
import { navItems } from '../site/navItems.js'
import { useSiteContent } from './useSiteContent.js'

function Footer() {
  const year = new Date().getFullYear()
  // Contact details come from the Contact content; the tagline stays static.
  const { contact, footer, photos, services } = useSiteContent()
  // A service name that matches one of the six services, or a further
  // service with a page of its own (a description or further pictures,
  // W6), leads to that page; any other name to the Services section.
  const productTitles = services.products.map((product) => product.title)
  const furtherPages = furtherSlugs(productTitles, services.other_services).filter((_, index) => furtherHasPage(
    services.other_descriptions?.[index],
    (photos?.[websiteOtherServiceMoreField(index)] ?? []).filter((entry) => entry?.image).length,
  ))
  const serviceSlugs = new Set([...slugsOf(productTitles), ...furtherPages])
  const onHome = useLocation().pathname === '/'
  const logoImage = <img alt="Braunwork — kitchen . closet . vanity" height="257" loading="lazy" src={logo} width="741" />

  return (
    <footer className="bw-footer">
      <div className="w">
        <Fx className="fg bw-f-grid" kind="g24">
          <div style={{ '--gi': 0 }}>
            {onHome
              ? <a className="logo" href="#home">{logoImage}</a>
              : <Link className="logo" to="/">{logoImage}</Link>}
            <p className="bw-about-line">Built on Experience. Driven by Systems. Focused on Quality.</p>
          </div>

          <div style={{ '--gi': 1 }}>
            <h4>Services</h4>
            <ul>
              {footer.service_labels.map((label, index) => (
                <li key={`${index}-${label}`}>
                  {serviceSlugs.has(slugOf(label))
                    ? <Link to={servicePath(slugOf(label))}>{label}</Link>
                    : <SectionLink id="services">{label}</SectionLink>}
                </li>
              ))}
            </ul>
          </div>

          <div style={{ '--gi': 2 }}>
            <h4>Pages</h4>
            <ul>
              {navItems.map((item) => (
                <li key={item.id}>
                  {item.id === 'about'
                    ? <Link to="/about">{item.label}</Link>
                    : <SectionLink id={item.id}>{item.label}</SectionLink>}
                </li>
              ))}
            </ul>
          </div>

          <div style={{ '--gi': 3 }}>
            <h4>Contact</h4>
            <ul>
              <li><a href={emailHref(contact.email)}>{contact.email}</a></li>
              <li><a href={phoneHref(contact.phone_e164)}>{formatPhone(contact.phone_e164)}</a></li>
              <li>
                <a href={instagramUrl(contact.instagram_handle)} rel="noreferrer" target="_blank">
                  Instagram · @{contact.instagram_handle}
                </a>
              </li>
              <li>{contact.location}</li>
            </ul>
          </div>
        </Fx>

        {/* The sign-off of every page. The alt text says what the file says, letter for letter. */}
        <Fx className="sign bw-f-sign">
          <img
            alt="Brownwork Builders Corporation. Construct, Design, Modular Cabinets."
            height="345"
            loading="lazy"
            src={wordmark}
            width="2676"
          />
        </Fx>

        <div className="base bw-f-base">
          <span>© {year} {footer.company_name}</span>
          <span>{footerLocationLine(contact.location)}</span>
        </div>
      </div>
    </footer>
  )
}

export default Footer
