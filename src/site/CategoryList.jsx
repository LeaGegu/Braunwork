import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { prefersReducedMotion } from './motion.js'

const sheetQuery = '(max-width: 900px)'
// How long the sheet takes to slide away on a phone (see r27sheetout in
// site.css).
const leaveTime = 320
const closed = { open: false, sheet: false, host: null, leaving: false }

// The inquiry category as a list in the website's own look: it slides down
// from its field, and on a phone it comes up from the bottom of the screen.
// The real <select> stays in the form underneath, so the form sends what it
// always sent; without scripts (and in the picture in Website Management)
// that select is what shows.
function CategoryList({ id, name, label, placeholder, options, value, onChoose, error, errorId }) {
  const ids = useId()
  const labelId = `${ids}label`
  const valueId = `${ids}value`
  const root = useRef(null)
  const button = useRef(null)
  const list = useRef(null)
  const typed = useRef({ text: '', at: 0 })
  const [view, setView] = useState(closed)
  const [active, setActive] = useState(-1)
  const isOpen = view.open && !view.leaving

  const open = () => {
    const sheet = window.matchMedia(sheetQuery).matches
    setActive(Math.max(0, options.indexOf(value)))
    setView({ open: true, sheet, host: sheet ? root.current.closest('.bw-site') : null, leaving: false })
  }

  const close = (takeFocus = true) => {
    if (takeFocus) button.current?.focus()
    setView((current) => {
      if (!current.open || current.leaving) return current
      return current.sheet && !prefersReducedMotion() ? { ...current, leaving: true } : closed
    })
  }

  const choose = (option) => {
    onChoose(option)
    close()
  }

  // The sheet slides away before it is taken off the page.
  useEffect(() => {
    if (!view.leaving) return undefined
    const timer = setTimeout(() => setView(closed), leaveTime)
    return () => clearTimeout(timer)
  }, [view.leaving])

  useEffect(() => {
    if (!isOpen) return undefined
    list.current?.focus({ preventScroll: true })
    const outside = (event) => {
      if (!root.current?.contains(event.target) && !list.current?.parentElement.contains(event.target)) close(false)
    }
    document.addEventListener('pointerdown', outside)
    // The page behind the sheet stays where it is.
    const pageStyle = document.documentElement.style
    const before = pageStyle.getPropertyValue('overflow')
    if (view.sheet) pageStyle.setProperty('overflow', 'hidden')
    return () => {
      document.removeEventListener('pointerdown', outside)
      if (view.sheet) pageStyle.setProperty('overflow', before)
    }
  }, [isOpen, view.sheet])

  useEffect(() => {
    if (isOpen && active >= 0) list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [isOpen, active])

  const listKeys = (event) => {
    const last = options.length - 1
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((current) => Math.min(last, current + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((current) => Math.max(0, current - 1))
    } else if (event.key === 'Home') {
      event.preventDefault()
      setActive(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setActive(last)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (active >= 0) choose(options[active])
    } else if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Tab') {
      close()
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Typing letters goes to the first category that starts with them.
      const now = event.timeStamp
      const text = (now - typed.current.at > 700 ? '' : typed.current.text) + event.key.toLowerCase()
      typed.current = { text, at: now }
      const found = options.findIndex((option) => option.toLowerCase().startsWith(text))
      if (found >= 0) setActive(found)
    }
  }

  const buttonKeys = (event) => {
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !view.open) {
      event.preventDefault()
      open()
    }
  }

  const panel = (
    <div className={`ddp${view.sheet ? ' sheet' : ''}${view.leaving ? ' out27' : ''}`} data-hidden={!view.open ? '' : undefined}>
      <div className="ddt">
        <span>{label}</span>
        <button aria-label="Close" onClick={() => close()} type="button">Close</button>
      </div>
      <ul
        aria-activedescendant={isOpen && active >= 0 ? `${ids}option${active}` : undefined}
        aria-labelledby={labelId}
        className="ddm"
        onKeyDown={listKeys}
        ref={list}
        role="listbox"
        tabIndex={-1}
      >
        {options.map((option, index) => (
          <li
            aria-selected={option === value}
            className={index === active ? 'act' : undefined}
            id={`${ids}option${index}`}
            key={option}
            onClick={() => choose(option)}
            role="option"
            style={{ '--k': index }}
          >
            {option}
          </li>
        ))}
      </ul>
    </div>
  )

  return (
    <div className={`dd${error ? ' err' : ''}`} ref={root}>
      <span className="lb" id={labelId}>{label}</span>
      <button
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-labelledby={`${labelId} ${valueId}`}
        className="ddb"
        onClick={() => (view.open ? close() : open())}
        onKeyDown={buttonKeys}
        ref={button}
        type="button"
      >
        <span className={`v${value ? '' : ' ph'}`} id={valueId}>{value || placeholder}</span>
        <svg aria-hidden="true" height="9" viewBox="0 0 16 10" width="14">
          <path d="M1 1.5l7 7 7-7" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {view.sheet && view.host
        ? createPortal(
          <>
            <div className={`ddk${view.leaving ? ' out27' : ''}`} onClick={() => close()} />
            {panel}
          </>,
          view.host,
        )
        : panel}
      <select
        aria-describedby={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        aria-labelledby={labelId}
        className="native"
        id={id}
        name={name}
        onChange={(event) => onChoose(event.target.value)}
        tabIndex={-1}
        value={value}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
      {error && <span className="em" id={errorId} role="alert">{error}</span>}
    </div>
  )
}

export default CategoryList
