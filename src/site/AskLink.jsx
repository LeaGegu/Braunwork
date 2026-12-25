import { Link, useLocation } from 'react-router-dom'
import { sendInquiryPick } from './motion.js'

// "Ask about this": goes to the inquiry form and chooses the category
// there (see sendInquiryPick). On the home page it is a link within the
// page; elsewhere it leads to the home page's form.
function AskLink({ pick, label, children = 'Ask about this', className = 'lk2' }) {
  const { pathname } = useLocation()
  const send = () => sendInquiryPick(pick)
  const content = <>{children} <span aria-hidden="true">→</span></>
  if (pathname === '/') {
    return <a aria-label={label} className={className} href="#contact" onClick={send}>{content}</a>
  }
  return <Link aria-label={label} className={className} onClick={send} to="/#contact">{content}</Link>
}

export default AskLink
