import { Link, useLocation } from 'react-router-dom'

// A link to a section of the home page: an ordinary in-page link on the
// home page, and a link back to the home page from anywhere else.
function SectionLink({ id, children, ...rest }) {
  const { pathname } = useLocation()
  if (pathname === '/') return <a href={`#${id}`} {...rest}>{children}</a>
  return <Link to={`/#${id}`} {...rest}>{children}</Link>
}

export default SectionLink
