import { useState } from 'react'
import { Link } from 'react-router-dom'
import SampleTag from '../components/SampleTag.jsx'
import SiteContentProvider from '../components/SiteContentProvider.jsx'
import MainLayout from '../layouts/MainLayout.jsx'
import Fx from './Fx.jsx'
import { cardColumns, photoRows, rowRule } from './detailPages.js'
import { twoDigits } from './siteLogic.js'
import { usePhotoRatios, useWidth } from './useDetailContent.js'

// The pieces the pages of their own share (a service, a material group,
// the team). The photo rules are in detailPages.js.

// The frame of such a page: the published content, the top bar (with the
// section the page belongs to marked) and the footer.
export function DetailFrame({ currentPage, children }) {
  return (
    <SiteContentProvider>
      <MainLayout currentPage={currentPage} page="detail">
        <div className="dp">{children}</div>
      </MainLayout>
    </SiteContentProvider>
  )
}

// "Loading…", "not found" and the like, in the page's own type.
export function DetailMessage({ crumb, title, children }) {
  return (
    <section className="dp-msg">
      <div className="w">
        {crumb}
        <h1>{title}</h1>
        <div className="msg27">{children}</div>
      </div>
    </section>
  )
}

// The way back, above a page's title: "Services / 03".
export function Crumb({ to, label, number = null, children = null }) {
  return (
    <p className="crumb">
      <Link to={to}>{label}</Link>
      {number ? ` / ${twoDigits(number)}` : ''}
      {children}
    </p>
  )
}

// One photo of a page of its own; a click opens it full screen. Under it
// its number on the page and its description from Website Management. In
// a row (`ratio` given) it takes its share of the row's width and keeps
// its whole shape; an opening photo sits in the frame the style sheet
// gives it, framed on the part to keep in view (`picture.position`).
export function DetailPhoto({ picture, number, onOpen, onFail, ratio = null, className = '', eager = false }) {
  const { photo } = picture
  const [measured, setMeasured] = useState(null)
  const caption = photo.alt
  const shape = ratio ?? measured
  const measure = (event) => {
    const { naturalWidth: width, naturalHeight: height } = event.currentTarget
    if (width > 0 && height > 0) setMeasured(Number((width / height).toFixed(4)))
  }
  const style = {}
  if (shape) style['--ar'] = shape
  // Shares of the row's width in proportion to the shapes (scaled, so a
  // row whose shapes add up to less than 1 still fills its width).
  if (ratio) style.flex = `${Math.round(ratio * 1000)} 1 0`
  return (
    <Fx
      as="figure"
      className={`dp-ph ${className}`.trim()}
      style={style}
    >
      <button aria-label={`Full screen: ${caption || `photo ${number}`}`} className="dp-fr" onClick={onOpen} type="button">
        <img
          alt={caption}
          loading={eager ? undefined : 'lazy'}
          onError={onFail ? () => onFail(photo.src) : undefined}
          onLoad={ratio ? undefined : measure}
          src={photo.src}
          style={picture.position ? { objectPosition: picture.position } : undefined}
        />
        <SampleTag compact photo={photo} />
      </button>
      <figcaption>
        <span className="dp-n">{twoDigits(number)}</span>
        {caption ? <span className="dp-c">{caption}</span> : null}
      </figcaption>
    </Fx>
  )
}

// A sheet of photos in level rows that fill the column (see photoRows):
// in their order, each whole, the photos of a row at one height. It is laid
// out once every photo's shape is known, so nothing moves afterwards.
// `first` is the number of its first photo on the page; `onOpen(index)`
// gets the photo's place in the page's full-screen list (number - 1).
// `ruleOf` is the row rule (rowRule, or denseRowRule for a large set).
export function PhotoSheet({ pictures, first, onOpen, onFail, ruleOf = rowRule }) {
  const [ref, width] = useWidth()
  const { ratios, settled } = usePhotoRatios(pictures.map((picture) => picture.photo.src))
  if (!pictures.length) return null
  const shapes = pictures.map((picture) => ratios[picture.photo.src] ?? 1)
  const rule = ruleOf(width)
  const rows = settled && width > 0 ? photoRows(shapes, width, rule) : []
  return (
    <div className="dp-sh" data-ready={rows.length ? 'yes' : undefined} ref={ref} style={{ '--gap': `${rule.gap}px` }}>
      {rows.map((row) => (
        <div
          className="dp-row"
          key={`${first + row.items[0]}:${row.items.length}`}
          style={{ '--n': row.items.length, '--sum': row.items.reduce((total, index) => total + Number(shapes[index].toFixed(4)), 0) }}
        >
          {row.items.map((index) => (
            <DetailPhoto
              key={`${first + index}:${pictures[index].photo.src}`}
              number={first + index}
              onFail={onFail}
              onOpen={() => onOpen(first - 1 + index)}
              picture={pictures[index]}
              ratio={Number(shapes[index].toFixed(4))}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

// The other services, or the other material groups, as picture cards: a
// photo in one upright frame (framed on its part to keep in view), the
// name and the count under it, and on pointing a short text over the
// photo where there is one. Each card leads to its page. All cards in one
// row up to six, else two even rows (cardColumns).
//   cards  [{ key, to, title, picture, count, text, number }]
export function PictureCards({ label, cards }) {
  if (!cards.length) return null
  return (
    <nav aria-label={label} className="dp-cards" style={{ '--cols': cardColumns(cards.length) }}>
      {cards.map((card) => (
        <Link aria-label={`${card.title} (${card.count})`} className="cd" key={card.key} to={card.to}>
          {card.picture?.photo ? (
            <span className="im">
              <img alt="" loading="lazy" src={card.picture.photo.src} style={card.picture.position ? { objectPosition: card.picture.position } : undefined} />
              <SampleTag compact photo={card.picture.photo} />
              {card.text ? <span aria-hidden="true" className="vl"><span>{card.text}</span></span> : null}
            </span>
          ) : (
            // No photo yet: its number and its words in the same frame.
            <span aria-hidden="true" className="im em">
              <b>{twoDigits(card.number)}</b>
              {card.text ? <span className="pl">{card.text}</span> : null}
            </span>
          )}
          <span className="nm">{card.title}</span>
          <span aria-hidden="true" className="ft">
            <span className="no">{twoDigits(card.number)}</span>
            <span className="cn">{card.count}</span>
            <span className="ar">→</span>
          </span>
        </Link>
      ))}
    </nav>
  )
}

// A section of picture cards under a heading (the label above it, the
// title, and on the right a short text where there is one).
export function CardsSection({ className = '', kick, title, text = '', label, cards }) {
  if (!cards.length) return null
  return (
    <section className={`sec dp-cs ${className}`.trim()}>
      <div className="w">
        <div className="dp-hd">
          <Fx className="dh hb24">
            <span className="kick">{kick}</span>
            <h2>{title}</h2>
          </Fx>
          {text ? <Fx as="p" className="ds" d=".06s">{text}</Fx> : null}
        </div>
        <Fx d=".1s">
          <PictureCards cards={cards} label={label} />
        </Fx>
      </div>
    </section>
  )
}
