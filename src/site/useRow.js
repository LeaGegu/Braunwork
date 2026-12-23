import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from './motion.js'

// A row of cards that moves sideways (the projects, the reviews): by a
// swipe, the mouse wheel, a drag with the mouse, the arrow keys while the
// row has the focus, or the two arrow buttons.
//
//   row     ref for the scrolling element (its children are the cards)
//   bar     ref for the small line that shows where in the row you are
//   start   true at the left end, `end` at the right end
//   first   place of the first card in view (from 0), `shown` how many are
//           in view, `total` how many there are
//   step    move one card to the left (-1) or to the right (1)
//
// `key` is anything that changes when the cards change.
export function useRow(key) {
  const row = useRef(null)
  const bar = useRef(null)
  const [state, setState] = useState({ start: true, end: true, first: 0, shown: 0, total: 0 })

  useEffect(() => {
    const element = row.current
    if (!element) return undefined
    let asked = 0

    const stepSize = () => {
      const cards = element.children
      return cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : element.clientWidth
    }

    const update = () => {
      asked = 0
      const { scrollLeft, scrollWidth, clientWidth } = element
      const max = scrollWidth - clientWidth
      if (bar.current && scrollWidth > 0) {
        bar.current.style.width = `${Math.min(100, (clientWidth / scrollWidth) * 100).toFixed(2)}%`
        bar.current.style.left = `${((scrollLeft / scrollWidth) * 100).toFixed(2)}%`
      }
      const total = element.children.length
      const size = stepSize()
      const shown = size > 0 ? Math.max(1, Math.min(total, Math.round(clientWidth / size))) : total
      const first = size > 0 ? Math.max(0, Math.min(total - shown, Math.round(scrollLeft / size))) : 0
      const next = { start: scrollLeft <= 2, end: scrollLeft >= max - 2, first, shown, total }
      setState((current) => (
        Object.keys(next).every((name) => current[name] === next[name]) ? current : next
      ))
    }
    const ask = () => {
      if (!asked) asked = requestAnimationFrame(update)
    }

    // A drag with the mouse moves the row; the click that ends a drag does
    // not open a card.
    let drag = null
    const down = (event) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return
      drag = { x: event.clientX, left: element.scrollLeft, moved: false }
    }
    const move = (event) => {
      if (!drag) return
      const distance = event.clientX - drag.x
      if (!drag.moved && Math.abs(distance) < 6) return
      if (!drag.moved) {
        drag.moved = true
        // "drag" switches the row's snapping and smooth scrolling off.
        element.classList.add('drag')
      }
      element.scrollLeft = drag.left - distance
    }
    const up = () => {
      if (!drag) return
      const { moved } = drag
      drag = null
      if (!moved) return
      element.classList.remove('drag')
      const swallow = (event) => {
        event.preventDefault()
        event.stopPropagation()
      }
      element.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => element.removeEventListener('click', swallow, { capture: true }), 0)
    }
    const keys = (event) => {
      if (event.target !== element) return
      const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
      if (!direction) return
      event.preventDefault()
      element.scrollBy({ left: direction * stepSize(), behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    }

    element.addEventListener('scroll', ask, { passive: true })
    element.addEventListener('pointerdown', down)
    element.addEventListener('keydown', keys)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('resize', ask)
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(ask) : null
    sizes?.observe(element)
    ask()
    return () => {
      if (asked) cancelAnimationFrame(asked)
      element.removeEventListener('scroll', ask)
      element.removeEventListener('pointerdown', down)
      element.removeEventListener('keydown', keys)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('resize', ask)
      sizes?.disconnect()
    }
  }, [key])

  const step = (direction) => {
    const element = row.current
    if (!element) return
    const cards = element.children
    const size = cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : element.clientWidth
    element.scrollBy({ left: direction * size, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }

  return { row, bar, ...state, step }
}
