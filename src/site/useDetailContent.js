import { useContext, useEffect, useMemo, useState } from 'react'
import { SiteContentReadyContext } from '../components/siteContentReadyContext.js'
import { useSiteContent } from '../components/useSiteContent.js'
import { useMorePhotos, useSitePhotos } from '../components/useSitePhotos.js'
import { photoShape, slugsOf } from './detailPages.js'
import { matchSwatches } from './siteLogic.js'

// The content the pages of their own share with the home page, so the two
// always agree (same order, same numbers, same address parts).

// The six services with their pictures (the tile's photo spot first, then
// its further pictures) and their address parts. `number` is the number the
// home page shows.
export function useServiceList() {
  const { services } = useSiteContent()
  const spots = useSitePhotos('services')
  const { sets, fail } = useMorePhotos('services')
  const named = spots
    .map((spot, index) => ({
      ...spot,
      ...services.products[index],
      pictures: [spot, ...sets[index]].filter((picture) => picture?.photo),
    }))
    .filter((product) => product.title)
  const slugs = slugsOf(named.map((product) => product.title))
  const list = named.map((product, index) => ({ ...product, slug: slugs[index], number: index + 1 }))
  return { services, list, fail }
}

// The material groups with their address parts; each item knows its
// close-up (where the board has one for it) and that close-up's pictures.
export function useMaterialGroups() {
  const { materials } = useSiteContent()
  const spots = useSitePhotos('materials')
  const { sets, fail } = useMorePhotos('materials')
  const categories = materials.categories
  const matches = useMemo(() => matchSwatches(categories, materials.swatches), [categories, materials.swatches])
  const slugs = slugsOf(categories.map((category) => category.title))
  const groups = categories.map((category, group) => ({
    title: category.title,
    slug: slugs[group],
    number: group + 1,
    items: category.items.map((name, item) => {
      const swatch = matches.findIndex((match) => match?.group === group && match.item === item)
      return {
        name,
        swatch: swatch >= 0
          ? {
              ...materials.swatches[swatch],
              pictures: [spots[swatch], ...sets[swatch]].filter((picture) => picture?.photo),
            }
          : null,
      }
    }),
  }))
  return { materials, groups, fail }
}

// The shape of each photo ('wide', 'tall', 'square'), learnt by loading it
// once: { [src]: shape }. A photo not loaded yet has none.
export function usePhotoShapes(sources) {
  const key = sources.filter(Boolean).join('\n')
  const [shapes, setShapes] = useState({})
  useEffect(() => {
    if (!key) return undefined
    let active = true
    const loaders = key.split('\n').map((src) => {
      const loader = new Image()
      loader.onload = () => {
        if (!active) return
        const shape = photoShape(loader.naturalWidth, loader.naturalHeight)
        setShapes((current) => (current[src] === shape ? current : { ...current, [src]: shape }))
      }
      loader.src = src
      return loader
    })
    return () => {
      active = false
      loaders.forEach((loader) => { loader.onload = null })
    }
  }, [key])
  return shapes
}

const siteTitle = 'Braunwork Builders Corporation'

// True once the published content has arrived (or could not be loaded).
export const useContentReady = () => useContext(SiteContentReadyContext)

// A new page starts at its top, without the site's scrolling animation;
// the window's title names it once it is known.
export function useDetailHead(title, place) {
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [place])
  useEffect(() => {
    if (!title) return undefined
    const before = document.title
    document.title = `${title} — ${siteTitle}`
    return () => { document.title = before }
  }, [title])
}

// The photos of a page for the full-screen view, in page order.
export function viewerPhotos(pictures, captionOf = (picture) => picture.photo.alt) {
  return pictures.map((picture, index) => ({
    key: `${index}:${picture.photo.src}`,
    url: picture.photo.src,
    alt: picture.photo.alt,
    caption: captionOf(picture),
    sample: picture.photo.sample,
  }))
}
