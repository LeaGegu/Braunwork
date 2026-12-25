import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { websiteMorePhotos, websiteMorePhotosField } from '../../shared/websiteContentSpec.js'
import { resolveMorePhotos, resolvePhotoSpot } from '../data/sitePhotoRules.js'
import { sitePhotoSpots } from '../data/sitePhotoSpots.js'
import { SitePhotoUrlContext } from './sitePhotoUrlContext.js'
import { useSiteContent } from './useSiteContent.js'

// The photos of one section's spots, in layout order. A spot shows its
// published uploaded photo; when there is none, or it cannot be loaded, the
// spot keeps the photo the layout ships with. `spots` is only given for
// a section whose spots depend on the content (the further services: one
// spot per name, each with the sample photo that fits the name).
export function useSitePhotos(section, spots = sitePhotoSpots[section]) {
  const { photos } = useSiteContent()
  const urlOf = useContext(SitePhotoUrlContext)
  const [failed, setFailed] = useState(() => new Set())
  const entries = photos?.[section]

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

// The further pictures of a section's tiles ('services', 'materials'): one
// list per tile, uploaded photos only, in the order of the Photos document.
// They are not loaded up front (there can be dozens): the page reports a
// picture that failed to load with `fail(src)` and it leaves the list.
export function useMorePhotos(section) {
  const { photos } = useSiteContent()
  const urlOf = useContext(SitePhotoUrlContext)
  const [failed, setFailed] = useState(() => new Set())
  const { tiles } = websiteMorePhotos[section]

  const fail = useCallback((src) => {
    setFailed((current) => (current.has(src) ? current : new Set(current).add(src)))
  }, [])
  const sets = useMemo(
    () => Array.from({ length: tiles }, (_, index) => resolveMorePhotos(
      photos?.[websiteMorePhotosField(section, index)],
      urlOf,
      failed,
    )),
    [photos, section, tiles, urlOf, failed],
  )
  return { sets, fail }
}

// Several lists of pictures of the Photos document, by field name (the
// pictures of the material groups, the further pictures of the further
// services, W6), each like one tile's list above.
export function usePhotoLists(fields) {
  const { photos } = useSiteContent()
  const urlOf = useContext(SitePhotoUrlContext)
  const [failed, setFailed] = useState(() => new Set())
  const fail = useCallback((src) => {
    setFailed((current) => (current.has(src) ? current : new Set(current).add(src)))
  }, [])
  const key = fields.join('|')
  const lists = useMemo(
    () => (key ? key.split('|') : []).map((field) => resolveMorePhotos(photos?.[field], urlOf, failed)),
    [photos, key, urlOf, failed],
  )
  return { lists, fail }
}

// One list of further pictures of the Photos document (the team frame's
// about_team_more), like one tile's list above.
export function useMorePhotoList(field) {
  const { photos } = useSiteContent()
  const urlOf = useContext(SitePhotoUrlContext)
  const [failed, setFailed] = useState(() => new Set())
  const fail = useCallback((src) => {
    setFailed((current) => (current.has(src) ? current : new Set(current).add(src)))
  }, [])
  const pictures = useMemo(() => resolveMorePhotos(photos?.[field], urlOf, failed), [photos, field, urlOf, failed])
  return { pictures, fail }
}
