import { useEffect, useState } from 'react'
import SampleTag from '../components/SampleTag.jsx'
import { loadSiteContent } from '../data/siteContent.js'
import { publishedPhotoUrl, resolvePhotoSpot } from '../data/sitePhotoRules.js'
import { sitePhotoSpots } from '../data/sitePhotoSpots.js'

// A picture of the admin pages that shows what the website shows in one of
// its photo places: the photo published through Website Management, or,
// while none is published (or it cannot be loaded), the labelled sample the
// place ships with. It appears once the website's content has answered, so
// the sample does not flash up before the published photo.
function PublishedPicture({ decorative = false, index = 0, sampleClassName, section }) {
  const [entry, setEntry] = useState(undefined)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    loadSiteContent({ signal: controller.signal }).then((content) => {
      if (!controller.signal.aborted) setEntry(content?.photos?.[section]?.[index] ?? null)
    })
    return () => controller.abort()
  }, [section, index])

  if (entry === undefined) return null
  const spot = resolvePhotoSpot(sitePhotoSpots[section]?.[index], entry, publishedPhotoUrl, failed)
  if (!spot) return null
  return (
    <>
      <img
        alt={decorative ? '' : spot.photo.alt}
        onError={spot.uploaded ? () => setFailed(true) : undefined}
        src={spot.photo.src}
        style={spot.position ? { objectPosition: spot.position } : undefined}
      />
      <SampleTag className={sampleClassName} photo={spot.photo} />
    </>
  )
}

export default PublishedPicture
