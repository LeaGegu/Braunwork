import { formatInquiryStatus } from './inquiryList.js'
import { getInitials } from './adminFormat.js'

export function StatusBadge({ status }) {
  return (
    <span className="adm-st" data-status={status}>
      {formatInquiryStatus(status)}
    </span>
  )
}

export function Avatar({ name, size, tone }) {
  const classes = ['adm-av']
  if (size) classes.push(`is-${size}`)
  if (tone) classes.push(`is-${tone}`)
  return (
    <span aria-hidden="true" className={classes.join(' ')}>
      {getInitials(name)}
    </span>
  )
}

export function PageHeader({ crumb, title, description, actions }) {
  return (
    <div className="adm-ph-head">
      <div>
        {crumb && <p className="adm-crumb">{crumb}</p>}
        <h1>{title}</h1>
        {description && <p className="desc">{description}</p>}
      </div>
      {actions}
    </div>
  )
}
