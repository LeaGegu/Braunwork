import { useEffect, useRef, useState } from 'react'
import SampleTag from '../components/SampleTag.jsx'
import { useSiteContent } from '../components/useSiteContent.js'
import { useSitePhotos } from '../components/useSitePhotos.js'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import { navLabel } from '../site/navItems.js'
import { useRow } from '../site/useRow.js'

// The reviews as one row of equal cards; only the cards move. A quote too
// long for its card is cut and "Read more" opens it in full. The notable
// mentions follow in the same row, marked as such.
function Testimonials() {
  const { reviews: content } = useSiteContent()
  // The section's photo lies behind the cards, faded at its top and bottom.
  const [backdrop] = useSitePhotos('reviews')
  // Hidden reviews and mentions never reach the page.
  const cards = [
    ...content.reviews.filter((item) => !item.hidden).map((item) => ({ ...item, mention: false })),
    ...content.mentions.filter((item) => !item.hidden).map((item) => ({ ...item, mention: true })),
  ]
  const key = cards.map((card) => card.quote).join('|')
  const { row, start, end, first, shown, total, step } = useRow(key)
  const [long, setLong] = useState([])
  const [reading, setReading] = useState(null)
  const dialog = useRef(null)

  // Which quotes do not fit their card (asked again when the row changes
  // its size).
  useEffect(() => {
    const element = row.current
    if (!element) return undefined
    const measure = () => {
      const next = [...element.querySelectorAll('.qt17')].map((quote) => quote.scrollHeight > quote.clientHeight + 2)
      setLong((current) => (current.length === next.length && current.every((value, index) => value === next[index]) ? current : next))
    }
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    sizes?.observe(element)
    document.fonts?.ready?.then(measure)
    return () => sizes?.disconnect()
  }, [row, key])

  useEffect(() => {
    if (reading && dialog.current && !dialog.current.open) dialog.current.showModal?.()
  }, [reading])

  const moves = !(start && end)

  return (
    <section className="sec alt rv17" id="reviews">
      {backdrop && (
        <div aria-hidden="true" className="bw-backdrop">
          <img alt="" loading="lazy" src={backdrop.photo.src} style={{ objectPosition: backdrop.position }} />
        </div>
      )}
      <div className="w">
        <Fx className="sh16 rh17 hb24 bw-rev-head">
          <div>
            <span className="kick">{navLabel('reviews')}</span>
            <Heading accent={content.heading_accent} main={content.heading} />
          </div>
          {moves && (
            <div className="tl17">
              <div className="nv17">
                <button aria-label="Previous reviews" disabled={start} onClick={() => step(-1)} type="button">←</button>
                <span>{first + 1}–{Math.min(total, first + shown)} of {total}</span>
                <button aria-label="Next reviews" disabled={end} onClick={() => step(1)} type="button">→</button>
              </div>
            </div>
          )}
        </Fx>

        <Fx
          aria-label="Client reviews. Scroll sideways or use the arrows."
          className="track st24 bw-rev-row"
          innerRef={row}
          role="group"
          tabIndex={0}
        >
          {cards.map((card, index) => (
            <blockquote className={`rc w${card.mention ? ' mn27' : ''}`} key={index} style={{ '--gi': Math.min(index, 7) }}>
              <span aria-hidden="true" className="qm17">“</span>
              {card.mention && <span className="mt27">{content.mentions_label}</span>}
              <p className="qt17">{card.quote}</p>
              <button className="more17" data-hidden={!long[index] ? '' : undefined} onClick={() => setReading(card)} type="button">Read more</button>
              <cite>{card.mention ? card.author : `${card.author} · Client review`}</cite>
            </blockquote>
          ))}
        </Fx>
      </div>
      {backdrop && <SampleTag className="src" compact photo={backdrop.photo} />}

      {reading && (
        <dialog aria-label={`Review by ${reading.author}`} className="rd17" onClose={() => setReading(null)} ref={dialog}>
          <span aria-hidden="true" className="qm17">“</span>
          <p>{reading.quote}</p>
          <cite>{reading.mention ? reading.author : `${reading.author} · Client review`}</cite>
          <button className="btn" onClick={() => dialog.current?.close()} type="button">Close</button>
        </dialog>
      )}
    </section>
  )
}

export default Testimonials
