import { Link } from 'react-router-dom'
import logo from '../assets/brand/braunwork-logo.png'

function NotFound() {
  return (
    <main className="bw-notfound">
      <div>
        <img alt="Braunwork — kitchen . closet . vanity" src={logo} />
        <h1>Page not found</h1>
        <p>The page you are looking for does not exist or has moved.</p>
        <Link className="btn-primary" to="/">
          Return to home
        </Link>
      </div>
    </main>
  )
}

export default NotFound
