import { sendInquiryPick } from './motion.js'

// "Ask about this": goes to the inquiry form and chooses the category
// there (see sendInquiryPick).
function AskLink({ pick, label, children = 'Ask about this', className = 'lk2' }) {
  return (
    <a aria-label={label} className={className} href="#contact" onClick={() => sendInquiryPick(pick)}>
      {children} <span aria-hidden="true">→</span>
    </a>
  )
}

export default AskLink
