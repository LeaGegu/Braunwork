import { useCallback, useEffect, useRef, useState } from 'react'
import { loadProjectPhoto } from './projectsApi.js'

// Project photos are internal: each one is fetched with the login and shown
// from memory. `urls` holds the address per photo ID (null: not loadable;
// missing: not asked for yet or still loading).
export function useProjectPhotoUrls(request, projectId) {
  const [urls, setUrls] = useState({})
  const requested = useRef(new Set())
  const created = useRef([])

  useEffect(() => () => created.current.forEach((url) => URL.revokeObjectURL(url)), [])

  const ensure = useCallback((photoId) => {
    if (!photoId || requested.current.has(photoId)) return
    requested.current.add(photoId)
    loadProjectPhoto(request, projectId, photoId)
      .then((blob) => {
        const url = URL.createObjectURL(blob)
        created.current.push(url)
        setUrls((current) => ({ ...current, [photoId]: url }))
      })
      .catch(() => setUrls((current) => ({ ...current, [photoId]: null })))
  }, [request, projectId])

  const retry = useCallback((photoId) => {
    requested.current.delete(photoId)
    setUrls((current) => {
      const next = { ...current }
      delete next[photoId]
      return next
    })
    ensure(photoId)
  }, [ensure])

  return { urls, ensure, retry }
}
