import logo from '../assets/brand/braunwork-logo.png'
import Icon from './Icon.jsx'

function Footer() {
  const year = new Date().getFullYear()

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
              <li><a href="#services">Modular Kitchen</a></li>
              <li><a href="#services">Closet</a></li>
              <li><a href="#services">Vanity</a></li>
              <li><a href="#services">Entertainment Cabinet</a></li>
              <li><a href="#services">Countertops</a></li>
              <li><a href="#services">Official / Store Installations</a></li>
            </ul>
          </div>

          <div>
            <h3>Contact &amp; Location</h3>
            <ul>
              <li>
                <a href="mailto:braunwork.hcorp@gmail.com">braunwork.hcorp@gmail.com</a>
              </li>
              <li>
                <a href="tel:+639054528100">+63905 452 8100</a>
              </li>
              <li>
                <a href="https://www.instagram.com/braunwork.h/" target="_blank" rel="noreferrer">
                  Instagram · @braunwork.h
                </a>
              </li>
              <li>Dasmariñas City, Cavite, Philippines</li>
            </ul>
          </div>
        </div>

        <div className="bw-f-base">
          <p>© {year} Braunwork Builders Corporation</p>
          <p>Dasmariñas City · Cavite · Philippines</p>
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
