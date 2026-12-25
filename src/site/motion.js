// Movement on the public website: whether the page may move at all, the
// one shared watcher that tells a part when it first comes into view, and
// the few things that follow the scrolling. Everything here stands still
// for a visitor whose device asks for less motion.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

const reducedQuery = '(prefers-reduced-motion: reduce)'

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.(reducedQuery).matches)
}

const canWatch = () => typeof IntersectionObserver === 'function'

function subscribeToReduced(onChange) {
  const query = window.matchMedia?.(reducedQuery)
  query?.addEventListener?.('change', onChange)
  return () => query?.removeEventListener?.('change', onChange)
}

// True while the page may move (the layout then carries the class "mo24",
// which every animation in site.css asks for).
export function useMotion() {
  const reduced = useSyncExternalStore(subscribeToReduced, prefersReducedMotion, () => true)
  return !reduced && canWatch()
}

// One watcher for every part that comes in when it is first seen.
let watcher = null
const waiting = new WeakMap()

function watchOnce(element, onSeen) {
  watcher ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      const seen = waiting.get(entry.target)
      watcher.unobserve(entry.target)
      waiting.delete(entry.target)
      seen?.()
    }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 })
  waiting.set(element, onSeen)
  watcher.observe(element)
  return () => {
    watcher.unobserve(element)
    waiting.delete(element)
  }
}

// [setNode, seen]: give `setNode` to the element as its ref. `seen` turns
// true the first time the element is on screen, and is true from the start
// where nothing can or should wait for that. The element is kept in state,
// so a part whose element is replaced (another tag once its photo has
// arrived) is watched again.
export function useSeen() {
  const [node, setNode] = useState(null)
  const [seen, setSeen] = useState(() => !canWatch() || prefersReducedMotion())
  useEffect(() => {
    if (seen || !node) return undefined
    return watchOnce(node, () => setSeen(true))
  }, [seen, node])
  return [setNode, seen]
}

// The line at the very top of the window (how far down the page), and, on
// a computer with motion allowed: the words of the first screen lift away,
// the two large pictures drift a little, the line of service names moves
// with the page. `root` is the layout element.
export function useScrollMotion(root, motion) {
  useEffect(() => {
    const element = root.current
    if (!element) return undefined
    const wide = window.matchMedia('(min-width: 901px)')
    let asked = false

    const update = () => {
      asked = false
      const max = document.documentElement.scrollHeight - window.innerHeight
      const line = element.querySelector('.pg22')
      line?.style.setProperty('--p', max > 0 ? Math.min(1, window.scrollY / max).toFixed(4) : '0')

      const moving = motion && wide.matches
      const hero = element.querySelector('.hero')
      if (hero) {
        if (!moving) {
          for (const name of ['--hy', '--ho', '--hs']) hero.style.removeProperty(name)
        } else {
          const height = hero.offsetHeight
          const y = Math.min(window.scrollY, height)
          hero.style.setProperty('--hy', `${(y * 0.16).toFixed(1)}px`)
          hero.style.setProperty('--ho', Math.max(0, 1 - y / (height * 0.62)).toFixed(3))
          hero.style.setProperty('--hs', (1 + (y / height) * 0.05).toFixed(4))
        }
      }
      for (const picture of element.querySelectorAll('.scene .bg img, .scene .bg video')) {
        if (!moving) {
          if (picture.style.transform) picture.style.transform = ''
          continue
        }
        const box = picture.closest('.scene').getBoundingClientRect()
        if (box.bottom < -50 || box.top > window.innerHeight + 50) continue
        const offset = (box.top + box.height / 2 - window.innerHeight / 2) / (window.innerHeight / 2 + box.height / 2)
        picture.style.transform = `translate3d(0,${(-offset * box.height * 0.035).toFixed(1)}px,0) scale(1.08)`
      }
      const strip = element.querySelector('.tr22')
      if (strip) {
        const oneSet = strip.scrollWidth / 4
        strip.style.translate = motion && oneSet > 0 ? `${(-((window.scrollY * 0.14) % oneSet)).toFixed(1)}px 0` : ''
      }
    }
    const ask = () => {
      if (asked) return
      asked = true
      requestAnimationFrame(update)
    }

    window.addEventListener('scroll', ask, { passive: true })
    window.addEventListener('resize', ask)
    window.addEventListener('load', ask)
    // The page grows as content and pictures arrive.
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(ask) : null
    sizes?.observe(element)
    update()
    return () => {
      window.removeEventListener('scroll', ask)
      window.removeEventListener('resize', ask)
      window.removeEventListener('load', ask)
      sizes?.disconnect()
    }
  }, [root, motion])
}

// Which line each word of a heading stands on, so the words can rise line
// by line. Asked again when the window or the letters change.
export function useWordLines(ref, key) {
  useEffect(() => {
    const element = ref.current
    if (!element) return undefined
    const measure = () => {
      if (!element.offsetParent) return
      let line = -1
      let last = -99
      let place = 0
      for (const word of element.querySelectorAll('.w24')) {
        const top = word.getBoundingClientRect().top
        if (top - last > 6) {
          line += 1
          place = 0
        }
        last = Math.max(last, top)
        word.firstChild.style.setProperty('--l', line)
        word.firstChild.style.setProperty('--i', place)
        place += 1
      }
    }
    measure()
    let timer = 0
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(measure, 160)
    }
    window.addEventListener('resize', later)
    document.fonts?.ready?.then(measure)
    return () => {
      window.removeEventListener('resize', later)
      clearTimeout(timer)
    }
  }, [ref, key])
}

// "Ask about this": tells the inquiry form which category to choose (and,
// if its Subject is still empty, what to write there). The link itself
// leads to the form. On another page (a service, a material group) the form
// is not there yet: the choice waits until the home page's form appears,
// for at most a minute.
const pickEvent = 'braunwork:inquiry-pick'
const pickWait = 60_000
let waitingPick = null

export function sendInquiryPick(pick) {
  waitingPick = { pick, at: Date.now() }
  window.dispatchEvent(new CustomEvent(pickEvent, { detail: pick }))
}

export function useInquiryPick(onPick) {
  const handler = useRef(onPick)
  useEffect(() => { handler.current = onPick })
  useEffect(() => {
    const listen = (event) => {
      waitingPick = null
      handler.current(event.detail ?? {})
    }
    window.addEventListener(pickEvent, listen)
    const waiting = waitingPick
    waitingPick = null
    if (waiting && Date.now() - waiting.at < pickWait) handler.current(waiting.pick ?? {})
    return () => window.removeEventListener(pickEvent, listen)
  }, [])
}
