import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  websiteGroupPhotos,
  websiteGroupPhotosField,
  websiteOtherServiceMoreField,
  websiteOtherServiceSpots,
} from '../../shared/websiteContentSpec.js'
import { SiteContentReadyContext } from '../components/siteContentReadyContext.js'
import { useSiteContent } from '../components/useSiteContent.js'
import { useMorePhotos, usePhotoLists, useSitePhotos } from '../components/useSitePhotos.js'
import { sitePhotos } from '../data/sitePhotos.js'
import { furtherHasPage, furtherSlugs, slugsOf } from './detailPages.js'
import { furtherServicePhotoKey, matchSwatches } from './siteLogic.js'

const groupFields = Array.from({ length: websiteGroupPhotos.groups }, (_, index) => websiteGroupPhotosField(index))
const furtherFields = Array.from({ length: websiteOtherServiceSpots }, (_, index) => websiteOtherServiceMoreField(index))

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

// The further services (the names after the six services), in the shape of
// the six above so the same page can show them: `title` (the name), `slug`,
// `number` (the number the home page shows), `description` (W6; empty
// until one is written), `photo` and `position` (its photo spot: the
// published photo, or a labelled sample that fits the name), `more` (its
// further pictures, W6), `pictures` (the photo, then the further ones) and
// `hasPage` (a description or further pictures give it a page of its own).
export function useFurtherServices(productTitles) {
  const { services } = useSiteContent()
  const names = services.other_services
  const spots = useMemo(
    () => (names ?? []).map((name, index) => ({ photo: sitePhotos[furtherServicePhotoKey(name, index)] })),
    [names],
  )
  const photos = useSitePhotos('services_other', spots)
  const { lists, fail } = usePhotoLists(furtherFields)
  const slugs = furtherSlugs(productTitles, names)
  const list = (names ?? []).map((name, index) => {
    const description = services.other_descriptions?.[index] ?? ''
    const more = lists[index] ?? []
    return {
      ...photos[index],
      title: name,
      slug: slugs[index],
      number: productTitles.length + index + 1,
      description,
      more,
      pictures: [photos[index], ...more].filter((picture) => picture?.photo),
      hasPage: furtherHasPage(description, more.length),
    }
  })
  return { list, fail }
}

// Every service that has a page: the six services, then the further
// services that have one, in the order of the home page.
export function useServicePages() {
  const { services, list, fail } = useServiceList()
  const { list: further, fail: furtherFail } = useFurtherServices(list.map((product) => product.title))
  const failAny = useCallback((src) => { fail(src); furtherFail(src) }, [fail, furtherFail])
  return { services, list, further, pages: [...list, ...further.filter((entry) => entry.hasPage)], fail: failAny }
}

// The material groups with their address parts and their own pictures
// (W6; a group's list goes by its place, materials_group_1 for the first);
// each item knows its close-up (where the board has one for it) and that
// close-up's pictures.
export function useMaterialGroups() {
  const { materials } = useSiteContent()
  const spots = useSitePhotos('materials')
  const { sets, fail: setFail } = useMorePhotos('materials')
  const { lists, fail: groupFail } = usePhotoLists(groupFields)
  const fail = useCallback((src) => { setFail(src); groupFail(src) }, [setFail, groupFail])
  const categories = materials.categories
  const matches = useMemo(() => matchSwatches(categories, materials.swatches), [categories, materials.swatches])
  const slugs = slugsOf(categories.map((category) => category.title))
  const groups = categories.map((category, group) => ({
    title: category.title,
    slug: slugs[group],
    number: group + 1,
    pictures: lists[group] ?? [],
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

// The width / height of each photo, by its address, and whether every one
// has loaded or failed (`settled`). The rows of a page are laid out only
// once all are known, so they do not move while photos arrive.
export function usePhotoRatios(sources) {
  const key = sources.filter(Boolean).join('\n')
  const [state, setState] = useState({ key: '', ratios: {}, done: 0 })
  useEffect(() => {
    if (!key) return undefined
    let active = true
    const list = key.split('\n')
    const loaders = list.map((src) => {
      const loader = new Image()
      const finish = (ratio) => {
        if (!active) return
        setState((current) => {
          const base = current.key === key ? current : { key, ratios: {}, done: 0 }
          if (src in base.ratios) return base
          return { key, ratios: { ...base.ratios, [src]: ratio }, done: base.done + 1 }
        })
      }
      loader.onload = () => finish(loader.naturalWidth > 0 && loader.naturalHeight > 0 ? loader.naturalWidth / loader.naturalHeight : null)
      loader.onerror = () => finish(null)
      loader.src = src
      return loader
    })
    return () => {
      active = false
      loaders.forEach((loader) => { loader.onload = null; loader.onerror = null })
    }
  }, [key])
  const ratios = state.key === key ? state.ratios : {}
  const settled = !key || (state.key === key && state.done >= key.split('\n').length)
  return { ratios, settled }
}

// The inner width of an element, followed as the window changes.
export function useWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const element = ref.current
    if (!element) return undefined
    const measure = () => setWidth(Math.floor(element.getBoundingClientRect().width))
    measure()
    if (typeof ResizeObserver !== 'function') return undefined
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  return [ref, width]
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
