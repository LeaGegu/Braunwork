import Icon from './Icon.jsx'

// Visible label for temporary stock photos (see src/data/sitePhotos.js).
function SampleTag({ photo, compact = false, className = '' }) {
  if (!photo?.sample) {
    return null
  }

  return (
    <span className={`bw-sample ${compact ? 'is-compact' : ''} ${className}`.trim()}>
      {!compact && <Icon name="camera" />}
      {compact ? 'Sample' : 'Sample photo'}
    </span>
  )
}

export default SampleTag
