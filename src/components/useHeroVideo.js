import { useEffect, useState } from 'react'

const prefersReducedMotion = () => (
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
)

// A visitor who asked the device to save data gets the photos, not the video.
const savesData = () => typeof navigator !== 'undefined' && navigator.connection?.saveData === true

// The silent background video of the Home hero (`videoRef` is its <video>).
//  - It starts by itself, except for visitors who asked for less motion:
//    they see the still picture and can start it with the button.
//  - `held` is the visitor's choice (the pause/play button). While it is
//    false the video plays whenever the hero is on screen and stops while
//    it is not.
//  - If it cannot be loaded, `active` turns false and the photos show.
export function useHeroVideo(videoRef, video) {
  // Which video could not be loaded (another one gets its own try).
  const [failedSrc, setFailedSrc] = useState(null)
  const failed = Boolean(video) && failedSrc === video.src
  const [held, setHeld] = useState(prefersReducedMotion)
  const [skip] = useState(savesData)
  const active = Boolean(video) && !failed && !skip
  // A different video (the uploaded one arriving after the first paint, or
  // a new one in the preview) loads into the same element and has to be
  // started again.
  const src = video?.src ?? null

  useEffect(() => {
    const element = videoRef.current
    if (!active || !element) return undefined
    // React does not reliably set the muted attribute; browsers only start
    // a video by themselves when it is muted.
    element.muted = true
    if (held) {
      element.pause()
      return undefined
    }
    const start = () => {
      element.play().catch((error) => {
        // The browser refused to start it (a power-saving mode, for
        // example): the still picture stays and the button offers Play.
        if (error?.name === 'NotAllowedError') setHeld(true)
      })
    }
    if (typeof IntersectionObserver !== 'function') {
      start()
      return undefined
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) start()
      else element.pause()
    }, { threshold: 0.05 })
    observer.observe(element)
    return () => observer.disconnect()
  }, [active, held, src, videoRef])

  return {
    active,
    held,
    onError: () => setFailedSrc(video?.src ?? null),
    toggle: () => setHeld((current) => !current),
  }
}
