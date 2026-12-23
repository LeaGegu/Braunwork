import { useEffect, useState } from 'react'
import { projectGalleryPhotoIds } from '../../shared/projectWebsiteSpec.js'
import { loadPortfolioProject, sharedPortfolio, sharedPortfolioProject } from '../data/portfolio.js'

// The published projects for the Projects section.
//   undefined  still loading
//   null       nothing from the backend (the section keeps its built-in content)
//   []         the Portfolio is on and nothing is published
//   [...]      the published projects
export function usePortfolio() {
  const [projects, setProjects] = useState(undefined)

  useEffect(() => {
    let active = true
    sharedPortfolio().then((loaded) => {
      if (active) setProjects(loaded)
    })
    return () => { active = false }
  }, [])

  return projects
}

// One published project by its address part:
// { status: 'loading' | 'found' | 'missing' | 'error', project?, retry }.
export function usePortfolioProject(slug) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState({ key: '', status: 'loading', project: null })
  const key = `${slug}|${attempt}`

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    loadPortfolioProject(slug, { signal: controller.signal }).then((result) => {
      if (active) setState({ key, status: result.status, project: result.project ?? null })
    })
    return () => {
      active = false
      controller.abort()
    }
  }, [slug, key])

  const current = state.key === key ? state : { status: 'loading', project: null }
  return {
    status: current.status,
    project: current.project,
    retry: () => setAttempt((value) => value + 1),
  }
}

// The gallery photos of the given projects (not the plan and site photos
// of a Build Journey), as far as their answers have arrived:
// { [slug]: [photoId, ...] }. Used where a part of the page shows more of a
// project than its cover.
export function usePortfolioPhotos(projects) {
  const [photos, setPhotos] = useState({})
  const slugs = (Array.isArray(projects) ? projects : []).map((project) => project.slug).join('|')

  useEffect(() => {
    if (!slugs) return undefined
    let active = true
    for (const slug of slugs.split('|')) {
      sharedPortfolioProject(slug).then((result) => {
        if (!active || result.status !== 'found') return
        setPhotos((current) => (current[slug] ? current : { ...current, [slug]: projectGalleryPhotoIds(result.project) }))
      })
    }
    return () => { active = false }
  }, [slugs])

  return photos
}
