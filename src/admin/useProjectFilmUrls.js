import { useCallback, useEffect, useRef, useState } from 'react'
import { loadProjectFilm } from './projectsApi.js'

// A project's film is internal until it is published, so it is fetched with
// the login and shown from memory, like the project's photos. `urls` holds
// the address per key: `<id>:poster` for the film's still picture, `<id>`
// for the film itself (null: not loadable; missing: not asked for yet or
// still loading). The film is only asked for when someone wants to watch
// it (the preview); the picture is small.
export function useProjectFilmUrls(request, projectId) {
  const [urls, setUrls] = useState({})
  const requested = useRef(new Set())
  const created = useRef([])

  useEffect(() => () => created.current.forEach((url) => URL.revokeObjectURL(url)), [])

  const ensure = useCallback((filmId, { poster = false } = {}) => {
    const key = poster ? `${filmId}:poster` : filmId
    if (!filmId || requested.current.has(key)) return
    requested.current.add(key)
    loadProjectFilm(request, projectId, filmId, { poster })
      .then((blob) => {
        const url = URL.createObjectURL(blob)
        created.current.push(url)
        setUrls((current) => ({ ...current, [key]: url }))
      })
      .catch(() => setUrls((current) => ({ ...current, [key]: null })))
  }, [request, projectId])

  const retry = useCallback((filmId, { poster = false } = {}) => {
    const key = poster ? `${filmId}:poster` : filmId
    requested.current.delete(key)
    setUrls((current) => {
      const next = { ...current }
      delete next[key]
      return next
    })
    ensure(filmId, { poster })
  }, [ensure])

  return { urls, ensure, retry }
}
