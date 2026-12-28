// Uploaded photos and the Home video as the admin Website page can show
// them. A photo of a draft is not public, so it is fetched with the login
// and shown from memory; `urls` holds the address per photo ID (null when it
// could not be loaded). The video works the same way: `videos` holds
// { src, poster } per ID.
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sitePhotoSpots } from '../data/sitePhotoSpots.js'
import { sitePhotos } from '../data/sitePhotos.js'
import { furtherServicePhotoKey } from '../site/siteLogic.js'
import { loadWebsitePhoto, loadWebsiteVideo, uploadWebsitePhoto, uploadWebsiteVideo } from './websiteManagementApi.js'

// Whether a photo spot ships with a photo (a sample, or none at all). A
// further service always has one: the sample that fits its name.
export function hasSamplePhoto(field, index) {
  return field === 'services_other' || Boolean(sitePhotoSpots[field]?.[index]?.photo)
}

// The spot as the layout ships it ({ photo, position?, size? }). The spots
// of the further services follow their names (`names`: the list of names
// in the Services text), like on the public page.
export function layoutSpot(field, index, names = []) {
  if (field === 'services_other') return { photo: sitePhotos[furtherServicePhotoKey(names[index] ?? '', index)] }
  return sitePhotoSpots[field]?.[index] ?? null
}

export const AdminPhotosContext = createContext({
  urls: {},
  urlOf: () => '',
  ensure: () => {},
  upload: null,
  videos: {},
  videoUrlsOf: () => null,
  ensureVideo: () => {},
  uploadVideo: null,
})

export function useAdminPhotos(request) {
  const [urls, setUrls] = useState({})
  const [videos, setVideos] = useState({})
  const requested = useRef(new Set())
  const created = useRef([])

  useEffect(() => () => created.current.forEach((url) => URL.revokeObjectURL(url)), [])

  const ensure = useCallback((photoId) => {
    if (!photoId || requested.current.has(photoId)) return
    requested.current.add(photoId)
    loadWebsitePhoto(request, photoId)
      .then((blob) => {
        const url = URL.createObjectURL(blob)
        created.current.push(url)
        setUrls((current) => ({ ...current, [photoId]: url }))
      })
      .catch(() => setUrls((current) => ({ ...current, [photoId]: null })))
  }, [request])
  const urlOf = useCallback((photoId) => urls[photoId] || '', [urls])
  const upload = useCallback((file) => uploadWebsitePhoto(request, file), [request])

  const ensureVideo = useCallback((videoId) => {
    if (!videoId || requested.current.has(videoId)) return
    requested.current.add(videoId)
    Promise.all([loadWebsiteVideo(request, videoId), loadWebsiteVideo(request, videoId, { poster: true })])
      .then(([video, poster]) => {
        const entry = { src: URL.createObjectURL(video), poster: URL.createObjectURL(poster) }
        created.current.push(entry.src, entry.poster)
        setVideos((current) => ({ ...current, [videoId]: entry }))
      })
      .catch(() => setVideos((current) => ({ ...current, [videoId]: null })))
  }, [request])
  const videoUrlsOf = useCallback((videoId) => videos[videoId] || null, [videos])
  const uploadVideo = useCallback((file, kind) => uploadWebsiteVideo(request, file, kind), [request])

  return useMemo(
    () => ({ urls, urlOf, ensure, upload, videos, videoUrlsOf, ensureVideo, uploadVideo }),
    [urls, urlOf, ensure, upload, videos, videoUrlsOf, ensureVideo, uploadVideo],
  )
}
