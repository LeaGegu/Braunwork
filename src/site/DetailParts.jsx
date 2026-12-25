import { useState } from 'react'
import { Link } from 'react-router-dom'
import SampleTag from '../components/SampleTag.jsx'
import SiteContentProvider from '../components/SiteContentProvider.jsx'
import MainLayout from '../layouts/MainLayout.jsx'
import Fx from './Fx.jsx'
import { countText, materialPath, servicePath, sheetLayout } from './detailPages.js'
import { twoDigits } from './siteLogic.js'
import { usePhotoShapes } from './useDetailContent.js'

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

// One photo of a page of its own: its own shape, never cropped, at most
// about the height of the window; a click opens it full screen. Under it
// its number on the page and its description from Website Management.
export function DetailPhoto({ picture, number, onOpen, onFail, kind, side, className = '', eager = false }) {
  const { photo } = picture
  const [ratio, setRatio] = useState(null)
  const caption = photo.alt
  const measure = (event) => {
    const { naturalWidth: width, naturalHeight: height } = event.currentTarget
    if (width > 0 && height > 0) setRatio((width / height).toFixed(4))
  }
  return (
    <Fx
      as="figure"
      className={`dp-ph ${className}`.trim()}
      data-kind={kind}
      data-side={side}
      style={ratio ? { '--ar': ratio } : undefined}
    >
      <button aria-label={`Full screen: ${caption || `photo ${number}`}`} className="dp-fr" onClick={onOpen} type="button">
        <img
          alt={caption}
          loading={eager ? undefined : 'lazy'}
          onError={onFail ? () => onFail(photo.src) : undefined}
          onLoad={measure}
          src={photo.src}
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

// A sheet of photos: each keeps its shape; a wide one has a row of its
// own, upright and square ones stand in pairs (see sheetLayout). `first`
// is the number of its first photo on the page; `onOpen(index)` gets the
// photo's place in the page's full-screen list (number - 1).
export function PhotoSheet({ pictures, first, onOpen, onFail }) {
  const shapes = usePhotoShapes(pictures.map((picture) => picture.photo.src))
  if (!pictures.length) return null
  const places = sheetLayout(pictures.map((picture) => shapes[picture.photo.src]))
  return (
    <div className="dp-sh">
      {pictures.map((picture, index) => (
        <DetailPhoto
          key={`${first + index}:${picture.photo.src}`}
          kind={places[index].kind}
          number={first + index}
          onFail={onFail}
          onOpen={() => onOpen(first - 1 + index)}
          picture={picture}
          side={places[index].side}
        />
      ))}
    </div>
  )
}

// The material groups as a list of links (a service page and the other
// groups under a material group's page).
export function MaterialIndex({ groups, current = null }) {
  return (
    <nav aria-label="Material groups" className="dp-ix">
      {groups.map((group) => (
        <Link aria-current={group.slug === current ? 'page' : undefined} key={group.slug} to={materialPath(group.slug)}>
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
          <span className="n">{twoDigits(service.number)}</span>
          <span className="t">{service.title}</span>
          <span className="c">{countText(service.pictures.length, 'photo')}</span>
          <span aria-hidden="true" className="a">→</span>
        </Link>
      ))}
    </nav>
  )
}
