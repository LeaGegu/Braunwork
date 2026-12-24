import { useRef, useState } from 'react'
import SampleTag from '../components/SampleTag.jsx'

// The pictures of one service in the card's one frame. The arrows (and a
// swipe on a touch screen) step through them in place; a click on the
// picture opens them full screen. Only the picture on show is loaded at
// first; its neighbours follow once the visitor comes near (pointer, focus,
// touch) or steps, so a page with many pictures stays light.
//
// pictures: [{ photo: { src, alt, sample }, position }], at least two.
// onOpen(index): the visitor wants picture `index` full screen.
// onFail(src):   a picture could not be loaded.
function PictureStack({ className = '', onFail, onOpen, pictures, title }) {
  const count = pictures.length
  const [at, setAt] = useState(0)
  const [near, setNear] = useState(() => new Set())
  const touch = useRef(null)
  const index = at < count ? at : 0

  const srcAt = (position) => pictures[(position + count) % count].photo.src
  const reach = (...positions) => setNear((current) => {
    const wanted = positions.map(srcAt).filter((src) => !current.has(src))
    return wanted.length > 0 ? new Set([...current, ...wanted]) : current
  })
  const warm = () => reach(index + 1, index - 1)
  const step = (direction) => {
    const next = (index + direction + count) % count
    reach(index, next, next + direction)
    setAt(next)
  }

  const onTouchStart = (event) => {
    touch.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }
    warm()
  }
  const onTouchEnd = (event) => {
    if (!touch.current) return
    const x = event.changedTouches[0].clientX - touch.current.x
    const y = event.changedTouches[0].clientY - touch.current.y
    touch.current = null
    if (Math.abs(x) > 40 && Math.abs(x) > Math.abs(y) * 1.4) step(x < 0 ? 1 : -1)
  }

  return (
    <figure
      className={`im16 set28 ${className}`.trim()}
      onFocus={warm}
      onPointerEnter={warm}
      onTouchEnd={onTouchEnd}
      onTouchStart={onTouchStart}
    >
      <button className="op28" onClick={() => onOpen(index)} type="button">
        {pictures.map((picture, position) => {
          const { src } = picture.photo
          if (position !== index && !near.has(src)) return null
          return (
            <span className={`ly28${position === index ? ' on' : ''}`} key={`${position}:${src}`}>
              <img
                alt={position === index ? picture.photo.alt : ''}
                loading={position === 0 ? 'lazy' : 'eager'}
                onError={() => onFail(src)}
                src={src}
                style={{ objectPosition: picture.position }}
              />
            </span>
          )
        })}
        <span className="sr">{`${title}: picture ${index + 1} of ${count}. Open the pictures full screen.`}</span>
        <span aria-hidden="true" className="ct28">{count} photos</span>
      </button>
      <SampleTag compact photo={pictures[index].photo} />
      <button aria-label={`${title}: previous picture`} className="ar28 pv28" onClick={() => step(-1)} type="button">←</button>
      <button aria-label={`${title}: next picture`} className="ar28 nx28" onClick={() => step(1)} type="button">→</button>
      <span aria-hidden="true" className="sg28">
        {pictures.map((picture, position) => (
          <i className={position === index ? 'on' : undefined} key={position} />
        ))}
      </span>
    </figure>
  )
}

export default PictureStack
