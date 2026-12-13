import { useContext, useEffect, useMemo, useState } from 'react'
import { resolvePhotoSpot } from '../data/sitePhotoRules.js'
import { sitePhotoSpots } from '../data/sitePhotoSpots.js'
import { SitePhotoUrlContext } from './sitePhotoUrlContext.js'
import { useSiteContent } from './useSiteContent.js'

// The photos of one section's spots, in layout order. A spot shows its
// published uploaded photo; when there is none, or it cannot be loaded, the
// spot keeps the photo the layout ships with.
export function useSitePhotos(section) {
  const { photos } = useSiteContent()
  const urlOf = useContext(SitePhotoUrlContext)
  const [failed, setFailed] = useState(() => new Set())
  const entries = photos?.[section]
  const spots = sitePhotoSpots[section]

  const uploadedSources = useMemo(
    () => spots.map((spot, index) => (entries?.[index]?.image ? urlOf(entries[index].image) : null)),
    [spots, entries, urlOf],
  )
  const sourcesKey = uploadedSources.join('|')

  // Load every uploaded photo once up front, so a missing one is noticed
  // whether the spot is an <img> or a background.
  useEffect(() => {
    let active = true
    const loaders = uploadedSources.filter(Boolean).map((src) => {
      const loader = new Image()
      loader.onerror = () => {
        if (active) {
          setFailed((current) => (current.has(src) ? current : new Set(current).add(src)))
        }
      }
      loader.src = src
      return loader
    })
    return () => {
      active = false
      loaders.forEach((loader) => { loader.onerror = null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourcesKey])

  return spots.map((spot, index) => resolvePhotoSpot(
    spot,
    entries?.[index],
    urlOf,
    uploadedSources[index] !== null && failed.has(uploadedSources[index]),
  ))
}
