import { useState } from 'react'
import { Link } from 'react-router-dom'
import SampleTag from '../components/SampleTag.jsx'
import SiteContentProvider from '../components/SiteContentProvider.jsx'
import MainLayout from '../layouts/MainLayout.jsx'
import Fx from './Fx.jsx'
import { countText, materialPath, photoRows, rowRule, servicePath } from './detailPages.js'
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
export function PhotoSheet({ pictures, first, onOpen, onFail }) {
  const [ref, width] = useWidth()
  const { ratios, settled } = usePhotoRatios(pictures.map((picture) => picture.photo.src))
  if (!pictures.length) return null
  const shapes = pictures.map((picture) => ratios[picture.photo.src] ?? 1)
  const rule = rowRule(width)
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

// A small picture in a list of links: the photo, framed on its part to
// keep in view; without one, or for a sample photo (too small here for its
// "Sample" label), the entry's number in outline.
function IndexThumb({ picture, number }) {
  return (
    <span aria-hidden="true" className="th">
      {picture?.photo && !picture.photo.sample
        ? <img alt="" loading="lazy" src={picture.photo.src} style={picture.position ? { objectPosition: picture.position } : undefined} />
        : <b>{twoDigits(number)}</b>}
    </span>
  )
}

// A material group's first picture: its own, else its first close-up.
const groupPicture = (group) => group.pictures?.[0]
  ?? group.items.find((item) => item.swatch?.pictures.length)?.swatch.pictures[0]
  ?? null

// The material groups as a list of links (a service page and the other
// groups under a material group's page).
export function MaterialIndex({ groups, current = null }) {
  return (
    <nav aria-label="Material groups" className="dp-ix">
      {groups.map((group) => (
        <Link aria-current={group.slug === current ? 'page' : undefined} key={group.slug} to={materialPath(group.slug)}>
          <IndexThumb number={group.number} picture={groupPicture(group)} />
          <span className="n">{twoDigits(group.number)}</span>
          <span className="t">{group.title}</span>
          <span className="c">{countText(group.items.length, 'option')}</span>
          <span aria-hidden="true" className="a">→</span>
        </Link>
      ))}
    </nav>
  )
}

// The services as a list of links (under a service's page).
export function ServiceIndex({ list, current = null }) {
  return (
    <nav aria-label="All services" className="dp-ix">
      {list.map((service) => (
        <Link aria-current={service.slug === current ? 'page' : undefined} key={service.slug} to={servicePath(service.slug)}>
          <IndexThumb number={service.number} picture={service.pictures?.[0] ?? null} />
          <span className="n">{twoDigits(service.number)}</span>
          <span className="t">{service.title}</span>
          <span className="c">{countText(service.pictures.length, 'photo')}</span>
          <span aria-hidden="true" className="a">→</span>
        </Link>
      ))}
    </nav>
  )
}
