import logo from '../assets/brand/braunwork-logo.png'
import Icon from './Icon.jsx'
import {
  emailHref,
  footerLocationLine,
  formatPhone,
  instagramUrl,
  phoneHref,
} from '../data/siteContent.js'
import { useSiteContent } from './useSiteContent.js'

function Footer() {
  const year = new Date().getFullYear()
  // Contact details come from the Contact content; the tagline stays static.
  const { contact, footer } = useSiteContent()

  return (
    <footer className="bw-footer">
      <div className="bw-wrap">
        <div className="bw-f-grid">
          <div>
            <span className="bw-plate">
              <img src={logo} alt="Braunwork — kitchen . closet . vanity" />
            </span>
            <p className="bw-about-line">
              Built on Experience. Driven by Systems. Focused on Quality.
            </p>
          </div>

          <div>
            <h3>Explore</h3>
            <ul>
              <li><a href="#home">Home</a></li>
              <li><a href="#about">About</a></li>
              <li><a href="#services">Services</a></li>
              <li><a href="#process">Process</a></li>
              <li><a href="#projects">Projects</a></li>
              <li><a href="#reviews">Reviews</a></li>
              <li><a href="#contact">Contact</a></li>
            </ul>
          </div>

          <div>
            <h3>Services</h3>
            <ul>
              {footer.service_labels.map((label, index) => (
                <li key={`${index}-${label}`}><a href="#services">{label}</a></li>
              ))}
            </ul>
          </div>

          <div>
            <h3>Contact &amp; Location</h3>
            <ul>
              <li>
                <a href={emailHref(contact.email)}>{contact.email}</a>
              </li>
              <li>
                <a href={phoneHref(contact.phone_e164)}>{formatPhone(contact.phone_e164)}</a>
              </li>
              <li>
                <a href={instagramUrl(contact.instagram_handle)} target="_blank" rel="noreferrer">
                  Instagram · @{contact.instagram_handle}
                </a>
              </li>
              <li>{contact.location}</li>
            </ul>
          </div>
        </div>

        <div className="bw-f-base">
          <p>© {year} {footer.company_name}</p>
          <p>{footerLocationLine(contact.location)}</p>
          <a href="#home">
            Back to top
            <Icon name="arrowUp" />
          </a>
        </div>
      </div>
    </footer>
  )
}

export default Footer
