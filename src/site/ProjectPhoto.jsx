import { useState } from 'react'

// One photo by its address: `url` is undefined while the address is still
// being fetched (the admin preview) and null when the photo cannot be shown.
function ProjectPhoto({ alt, eager = false, url }) {
  const [failedUrl, setFailedUrl] = useState(null)

  if (url === undefined) {
    return <span className="bw-pf-wait" role="status">Loading photo…</span>
  }
  if (url === null || failedUrl === url) {
    return <span className="bw-pf-wait">Photo unavailable</span>
  }
  return (
    <img
      alt={alt}
      decoding="async"
      loading={eager ? 'eager' : 'lazy'}
      onError={() => setFailedUrl(url)}
      src={url}
    />
  )
}

export default ProjectPhoto
