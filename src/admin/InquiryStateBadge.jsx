import { inquiryStateOf } from './inquiryList.js'

// The inquiry's state as staff see it (New, In progress, Closed). The stored
// value stays on the element for checks and for anyone reading the page code.
function InquiryStateBadge({ status }) {
  const state = inquiryStateOf(status)
  return (
    <span
      className="adm-ist"
      data-inquiry-state={state?.key ?? 'unknown'}
      data-status={status}
    >
      {state?.label ?? 'Unknown'}
    </span>
  )
}

export default InquiryStateBadge
