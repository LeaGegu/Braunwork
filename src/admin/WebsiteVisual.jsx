// The visual pieces of the admin Website page: the public sections drawn
// small (live picture, Overview cards), photo and video spots, and one
// field with its counter. Nothing here saves anything.
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import Footer from '../components/Footer.jsx'
import { SiteContentContext } from '../components/siteContentContext.js'
import { SitePhotoUrlContext } from '../components/sitePhotoUrlContext.js'
import { SiteVideoUrlContext } from '../components/siteVideoUrlContext.js'
import About from '../pages/About.jsx'
import Contact from '../pages/Contact.jsx'
import Home from '../pages/Home.jsx'
import Process from '../pages/Process.jsx'
import { MaterialsSection, ServicesSection } from '../pages/Services.jsx'
import Testimonials from '../pages/Testimonials.jsx'
import { photoFocusPosition } from '../data/sitePhotoRules.js'
import { sitePhotoSpots } from '../data/sitePhotoSpots.js'
import { pictureClass } from '../site/pageClasses.js'
import { SitePreviewContext } from '../site/sitePreviewContext.js'
import { AdminPhotosContext, hasSamplePhoto } from './websiteMedia.js'
import { isDecorativeSpot, isVideoField, itemToForm, listItemName } from './websiteManagement.js'
import { spotStatus } from './websiteSections.js'
import { photoFileProblem, videoFileProblem, websitePhotoTypes, websiteVideoTypes } from './websiteManagementApi.js'

// Shows content through the real public components, inside the public
// site's own wrapper classes (site.css hangs on them) and as a picture:
// nothing waits to come in, plays or moves by itself. `inert` makes it
// non-interactive, so the inquiry form inside Contact can't be used.
const previewSections = {
  home: [Home],
  about: [About],
  services: [ServicesSection],
  materials: [MaterialsSection],
  process: [Process],
  reviews: [Testimonials],
  contact: [Contact],
}

export function PublicPreview({ section, content, className = 'adm-w-preview' }) {
  const photos = useContext(AdminPhotosContext)
  const { ensure, ensureVideo } = photos
  // Uploaded photos (and the video) anywhere in the content are loaded
  // with the login.
  useEffect(() => {
    for (const spots of Object.values(content.photos ?? {})) {
      for (const spot of spots) {
        ensure(spot.image)
        ensureVideo(spot.video)
      }
    }
  }, [content, ensure, ensureVideo])
  return (
    <div className={`${className} ${pictureClass(section === 'about' ? 'about' : 'home')}`} inert>
      <SitePreviewContext.Provider value>
      <SiteContentContext.Provider value={content}>
        <SitePhotoUrlContext.Provider value={photos.urlOf}>
          <SiteVideoUrlContext.Provider value={photos.videoUrlsOf}>
            {(previewSections[section] ?? []).map((Section, index) => <Section key={index} />)}
            {(section === 'contact' || section === 'footer') && <Footer />}
          </SiteVideoUrlContext.Provider>
        </SitePhotoUrlContext.Provider>
      </SiteContentContext.Provider>
      </SitePreviewContext.Provider>
    </div>
  )
}

// Where an element sits inside `container`, in its own (unscaled) pixels.
function boxIn(container, element) {
  let top = 0
  let left = 0
  let node = element
  while (node && node !== container) {
    top += node.offsetTop
    left += node.offsetLeft
    node = node.offsetParent
  }
  if (node !== container || element.offsetWidth === 0) return null
  return { top, left, width: element.offsetWidth, height: element.offsetHeight }
}

// A public section drawn at desktop width and scaled to the frame.
//   highlight  an element to outline (selector)
//   zoom       an element to fill the frame with (selector); otherwise the
//              whole section, scrollable
//   cover      with zoom: a fixed-height frame that the element covers
//              (the Overview cards)
const designWidth = 1280

export function LiveView({ section, content, highlight = null, zoom = null, cover = 0, label }) {
  const frame = useRef(null)
  const inner = useRef(null)
  const [layout, setLayout] = useState({ scale: 0, x: 0, y: 0, height: 0, box: null })

  const measure = useCallback(() => {
    if (!frame.current || !inner.current) return
    const width = frame.current.clientWidth
    const target = zoom ? inner.current.querySelector(zoom) : null
    const area = target ? boxIn(inner.current, target) : null
    const marked = highlight ? inner.current.querySelector(highlight) : null
    const box = marked ? boxIn(inner.current, marked) : null
    let next
    if (area && cover) {
      // Anchored at the top left, where a section's heading starts.
      const scale = Math.max(width / area.width, cover / area.height)
      next = { scale, x: -area.left, y: -area.top, height: cover }
    } else if (area) {
      const pad = 32
      const scale = Math.min(1, width / (area.width + pad * 2))
      next = {
        scale,
        x: -area.left + (width / scale - area.width) / 2,
        y: -area.top + pad,
        height: (area.height + pad * 2) * scale,
      }
    } else {
      const scale = width / designWidth
      next = { scale, x: 0, y: 0, height: inner.current.offsetHeight * scale }
    }
    setLayout((current) => {
      const same = current.scale === next.scale && current.x === next.x && current.y === next.y &&
        current.height === next.height && JSON.stringify(current.box) === JSON.stringify(box)
      return same ? current : { ...next, box }
    })
  }, [cover, highlight, zoom])

  useLayoutEffect(() => { measure() }, [measure, content])
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => measure())
    observer.observe(frame.current)
    observer.observe(inner.current)
    return () => observer.disconnect()
  }, [measure])
  // In the whole-section view, bring the outlined part into view.
  useEffect(() => {
    if (zoom || !layout.box || !frame.current) return
    const top = layout.box.top * layout.scale
    const bottom = top + layout.box.height * layout.scale
    const view = frame.current
    if (top < view.scrollTop || bottom > view.scrollTop + view.clientHeight) {
      view.scrollTo({ top: Math.max(0, top - 24), behavior: 'smooth' })
    }
  }, [layout, zoom])

  return (
    <div
      aria-label={label}
      className={`adm-wv-frame ${zoom ? 'is-zoom' : ''} ${cover ? 'is-cover' : ''}`}
      ref={frame}
      role={label ? 'img' : undefined}
    >
      <div className="adm-wv-canvas" style={{ height: layout.height }}>
        <div
          className="adm-wv-inner"
          ref={inner}
          style={{ width: designWidth, transform: `scale(${layout.scale}) translate(${layout.x}px, ${layout.y}px)` }}
        >
          <PublicPreview className="adm-w-live-view" content={content} section={section} />
          {layout.box && !cover && (
            <div
              aria-hidden="true"
              className="adm-wv-spot"
              style={{ top: layout.box.top, left: layout.box.left, width: layout.box.width, height: layout.box.height }}
            />
          )}
        </div>
      </div>
    </div>
  )
}

// What a photo spot (or the video) shows now: an address, or ''. `spot` is
// the spot as the layout ships it, given only where that depends on the
// content (the further services).
function useSpotPicture(field, index, item, spot = sitePhotoSpots[field]?.[index]) {
  const media = useContext(AdminPhotosContext)
  const { ensure, ensureVideo } = media
  const isVideo = isVideoField(field)
  useEffect(() => {
    if (isVideo) ensureVideo(item?.video)
    else ensure(item?.image)
  }, [ensure, ensureVideo, isVideo, item?.image, item?.video])
  if (isVideo) return item?.video ? media.videoUrlsOf(item.video)?.poster ?? '' : ''
  return item?.image ? media.urlOf(item.image) : spot?.photo?.src ?? ''
}

const statusText = { uploaded: 'Your photo', sample: 'Sample', empty: 'Empty' }

export function SpotTag({ field, index, item }) {
  const status = spotStatus(field, item, hasSamplePhoto(field, index))
  if (isVideoField(field)) {
    return <span className={`adm-wv-tag ${status === 'uploaded' ? 'is-own' : 'is-sample'}`}>{status === 'uploaded' ? 'Video' : 'No video'}</span>
  }
  return <span className={`adm-wv-tag ${status === 'uploaded' ? 'is-own' : 'is-sample'}`}>{statusText[status]}</span>
}

// A picture of a spot, cropped like on the website.
export function SpotPicture({ field, index, item, className = '', spot: given }) {
  const spot = given ?? sitePhotoSpots[field]?.[index]
  const src = useSpotPicture(field, index, item, spot)
  // Close-up crops (the material swatches) are drawn like on the website.
  const crop = !item?.image && spot?.size
  return (
    <span className={`adm-wv-pic ${className}`}>
      {src && crop && (
        <span className="adm-wv-crop" style={{ backgroundImage: `url(${src})`, backgroundSize: spot.size, backgroundPosition: spot.position }} />
      )}
      {src && !crop
        ? <img alt="" src={src} style={{ objectPosition: item?.image ? photoFocusPosition[item.focus] : spot?.position }} />
        : !src && <span className="adm-wv-none">{isVideoField(field) ? <Icon name="play" /> : <Icon name="image" />}</span>}
      {isVideoField(field) && src && <span className="adm-wv-play" aria-hidden="true" />}
    </span>
  )
}

function lineCount(value) {
  return String(value ?? '').split(/\r?\n/).filter((line) => line.trim()).length
}

// The counter beside a label: characters, lines or nothing.
function counterOf(field, value) {
  if (!field.rule) return null
  const [type] = field.rule
  if (type === 's' || type === 't') return `${[...String(value ?? '')].length} / ${field.rule[2]}`
  if (type === 'l') return `${lineCount(value)} / ${field.rule[2]} lines`
  return null
}

// One value: label, counter, input, a short note and any error.
export function FieldEditor({ field, id, value, error, note, onChange }) {
  if (field.input === 'checkbox') {
    return (
      <div className="adm-wv-field">
        <label className="adm-wv-toggle" htmlFor={id}>
          <input checked={value === true} id={id} onChange={(event) => onChange(event.target.checked)} type="checkbox" />
          <span>{field.label}</span>
        </label>
      </div>
    )
  }
  const counter = counterOf(field, value)
  const tooLong = counter && field.rule?.[0] !== 'l' && [...String(value ?? '')].length > field.rule[2]
  const shared = {
    'aria-describedby': note || error ? `${id}-note` : undefined,
    'aria-invalid': Boolean(error),
    id,
    onChange: (event) => onChange(event.target.value),
    value: value ?? '',
  }
  let input
  if (field.input === 'lines' || field.input === 'multiline' || field.input === 'paragraph') {
    const rows = field.input === 'paragraph' ? 3 : field.input === 'multiline' ? 5 : Math.max(3, lineCount(value) + 1)
    input = <textarea className="adm-textarea" rows={rows} {...shared} />
  } else if (field.input === 'choice' || field.options) {
    // Choices come as a list ({ value, label }) or, for the photo focus, as
    // an object of value → label.
    const choices = field.choices ?? Object.entries(field.options).map(([choice, label]) => ({ value: choice, label }))
    input = (
      <select className="adm-select" {...shared}>
        {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
      </select>
    )
  } else {
    input = <input className="adm-input" type={field.input ?? 'text'} {...shared} />
  }
  return (
    <div className={`adm-wv-field ${error ? 'has-error' : ''}`}>
      <div className="adm-wv-label">
        <label htmlFor={id}>{field.label}</label>
        {field.optional && <span className="adm-wv-opt">Optional</span>}
        {counter && <span className={`adm-wv-count ${tooLong ? 'is-over' : ''}`}>{counter}</span>}
      </div>
      {input}
      {(note || error) && (
        <p className={error ? 'adm-w-err' : 'adm-wv-note'} id={`${id}-note`}>{error || note}</p>
      )}
    </div>
  )
}

// kind: 'photo', 'video' (a background video, stored without sound),
// 'review' (a video review, stored with its sound) or 'recap' (the recap
// video of a year, stored without sound).
function useUpload(kind) {
  const media = useContext(AdminPhotosContext)
  const [state, setState] = useState({ busy: false, error: '' })
  const isVideo = kind === 'video' || kind === 'review' || kind === 'recap'
  const run = async (file, onDone) => {
    const problem = isVideo ? videoFileProblem(file) : photoFileProblem(file)
    if (problem) {
      setState({ busy: false, error: problem })
      return false
    }
    setState({ busy: true, error: '' })
    try {
      const stored = isVideo ? await media.uploadVideo(file, kind === 'video' ? undefined : kind) : await media.upload(file)
      onDone(stored.id)
      setState({ busy: false, error: '' })
      return true
    } catch (error) {
      setState({
        busy: false,
        error: error.message || (isVideo ? 'The video could not be uploaded. Please try again.' : 'The photo could not be uploaded. Please try again.'),
      })
      return false
    }
  }
  return [state, run]
}

// One photo spot, large: what it shows now, upload or replace, back to the
// sample, and for an uploaded photo its description and the part to keep
// in view. `fields` are the Photos document's fields of one spot. `name`
// and `spot` are given only where they depend on the content (a further
// service: its own name, and the sample photo that fits it).
export function PhotoEditor({ field, index, item, errors, path, idPrefix, onChange, renderField, name: givenName, spot: givenSpot }) {
  const media = useContext(AdminPhotosContext)
  const spot = givenSpot ?? sitePhotoSpots[field.key][index]
  const name = givenName ?? listItemName(field, index)
  const input = useRef(null)
  const [size, setSize] = useState(null)
  const [upload, runUpload] = useUpload('photo')
  const src = useSpotPicture(field.key, index, item, spot)
  const unreadable = Boolean(item.image) && media.urls[item.image] === null
  const choose = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) runUpload(file, (id) => onChange({ ...item, image: id }))
  }
  const imageError = errors[`${path}.${index}.image`]
  return (
    <div className="adm-wv-media" id={`${idPrefix}-media`}>
      <div className="adm-wv-stage">
        {src
          ? (
            <img
              alt={item.image ? item.alt || `Uploaded photo for ${name}` : spot.photo?.alt ?? ''}
              onLoad={(event) => setSize([event.currentTarget.naturalWidth, event.currentTarget.naturalHeight])}
              src={src}
              style={{ objectPosition: item.image ? photoFocusPosition[item.focus] : spot.position }}
            />
          )
          : <span className="adm-wv-none">{item.image ? (unreadable ? 'This photo could not be loaded.' : 'Loading…') : 'No photo'}</span>}
        <SpotTag field={field.key} index={index} item={item} />
      </div>
      <div className="adm-wv-media-bar">
        <input
          accept={websitePhotoTypes.join(',')}
          aria-label={`Photo file for ${name}`}
          className="adm-w-photo-file"
          onChange={choose}
          ref={input}
          type="file"
        />
        <button className="adm-btn adm-btn-dark adm-btn-sm" disabled={upload.busy} onClick={() => input.current?.click()} type="button">
          <Icon name="image" />
          {upload.busy ? 'Uploading…' : item.image ? 'Replace photo' : 'Upload photo'}
        </button>
        {item.image && (
          <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={upload.busy} onClick={() => onChange({ ...item, image: '' })} type="button">
            {spot.photo ? 'Use sample again' : 'Remove photo'}
          </button>
        )}
        {size && src && <span className="adm-wv-size">{size[0]} × {size[1]} px</span>}
      </div>
      <p className="adm-wv-note">Only photos Braunwork may use · JPEG, PNG or WebP · up to 15 MB</p>
      {upload.error && <p className="adm-w-err" role="alert">{upload.error}</p>}
      {imageError && <p className="adm-w-err">{imageError}</p>}
      {item.image && field.fields.filter((sub) => sub.input !== 'photo').map((sub) => renderField(
        sub.key === 'alt' ? { ...sub, optional: isDecorativeSpot(field, index) } : sub,
        `${path}.${index}.${sub.key}`,
        item[sub.key],
        (value) => onChange({ ...item, [sub.key]: value }),
      ))}
    </div>
  )
}

// The further pictures of one tile (a service, a material close-up, a
// further service): add some (several files at once), describe each, put
// them in order, remove. The tile's first picture is its own photo spot,
// edited above this; so the pictures here are numbered from 2, the way
// visitors count them. A material group has no photo spot of its own: its
// pictures count from 1 (field.startAt).
// onAdd(entry) appends one picture; onChange(items) replaces the list.
export function MorePhotosEditor({ field, items, errors, path, idPrefix, onAdd, onChange, renderField }) {
  const media = useContext(AdminPhotosContext)
  const { ensure } = media
  const input = useRef(null)
  const [upload, runUpload] = useUpload('photo')
  const [progress, setProgress] = useState('')
  const images = items.map((item) => item.image).join('|')
  useEffect(() => {
    for (const image of images.split('|')) ensure(image)
  }, [ensure, images])
  const room = field.maxItems - items.length
  const choose = async (event) => {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    const taken = files.slice(0, room)
    for (const [position, file] of taken.entries()) {
      setProgress(taken.length > 1 ? `Uploading ${position + 1} of ${taken.length}…` : 'Uploading…')
      const done = await runUpload(file, (id) => onAdd({ ...itemToForm(field), image: id }))
      if (!done) break
    }
    setProgress(files.length > taken.length ? `Only ${taken.length} added: up to ${field.maxItems} more pictures fit here.` : '')
  }
  const setItem = (index, next) => onChange(items.map((current, position) => (position === index ? next : current)))
  const move = (index, by) => {
    const next = [...items]
    const [moved] = next.splice(index, 1)
    next.splice(index + by, 0, moved)
    onChange(next)
  }
  const listError = errors[path]
  const first = field.startAt ?? 2
  return (
    <div className="adm-wv-more" id={`${idPrefix}-more`}>
      <div className="adm-wv-more-h">
        <h4>{first === 1 ? 'Pictures' : 'More pictures'}</h4>
        <span className="adm-wv-count">{items.length} / {field.maxItems}</span>
      </div>
      {field.help && <p className="adm-wv-note">{field.help}</p>}
      {items.length > 0 && (
        <ol className="adm-wv-more-list">
          {items.map((item, index) => {
            const src = media.urlOf(item.image)
            const unreadable = media.urls[item.image] === null
            const label = `picture ${index + first}`
            return (
              <li className="adm-wv-more-item" key={`${index}:${item.image}`}>
                <span className="adm-wv-more-pic">
                  {src
                    ? <img alt={item.alt || `Uploaded ${label}`} src={src} style={{ objectPosition: photoFocusPosition[item.focus] }} />
                    : <span className="adm-wv-none">{unreadable ? 'This photo could not be loaded.' : 'Loading…'}</span>}
                  <span aria-hidden="true" className="n">{index + first}</span>
                </span>
                <div className="adm-wv-more-b">
                  {field.fields.filter((sub) => sub.input !== 'photo').map((sub) => renderField(
                    sub.key === 'alt' ? { ...sub, optional: isDecorativeSpot(field, index) } : sub,
                    `${path}.${index}.${sub.key}`,
                    item[sub.key],
                    (value) => setItem(index, { ...item, [sub.key]: value }),
                  ))}
                  <div className="adm-wv-row">
                    <button aria-label={`Move ${label} earlier`} className="adm-btn adm-btn-soft adm-btn-sm" disabled={index === 0} onClick={() => move(index, -1)} type="button">
                      <Icon name="arrowUp" />Earlier
                    </button>
                    <button aria-label={`Move ${label} later`} className="adm-btn adm-btn-soft adm-btn-sm" disabled={index === items.length - 1} onClick={() => move(index, 1)} type="button">
                      Later
                    </button>
                    <button aria-label={`Remove ${label}`} className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => onChange(items.filter((_, position) => position !== index))} type="button">
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      <div className="adm-wv-media-bar">
        <input
          accept={websitePhotoTypes.join(',')}
          aria-label="Photo files for more pictures"
          className="adm-w-photo-file"
          multiple
          onChange={choose}
          ref={input}
          type="file"
        />
        <button className="adm-btn adm-btn-dark adm-btn-sm" disabled={upload.busy || room <= 0} onClick={() => input.current?.click()} type="button">
          <Icon name="plus" />
          {upload.busy ? progress || 'Uploading…' : 'Add pictures'}
        </button>
        {room <= 0 && <span className="adm-wv-size">That is the most that fit here.</span>}
      </div>
      <p className="adm-wv-note">Only photos Braunwork may use · JPEG, PNG or WebP · up to 15 MB each · several files can be chosen at once</p>
      {!upload.busy && progress && <p className="adm-wv-note" role="status">{progress}</p>}
      {upload.error && <p className="adm-w-err" role="alert">{upload.error}</p>}
      {listError && <p className="adm-w-err">{listError}</p>}
    </div>
  )
}

// The still picture of one video review on its card in the section map.
export function ClipPicture({ video }) {
  const media = useContext(AdminPhotosContext)
  const { ensureVideo } = media
  useEffect(() => { ensureVideo(video) }, [ensureVideo, video])
  const poster = video ? media.videoUrlsOf(video)?.poster ?? '' : ''
  return (
    <span className="adm-wv-pic">
      {poster ? <img alt="" src={poster} /> : <span className="adm-wv-none"><Icon name="play" /></span>}
      {poster && <span aria-hidden="true" className="adm-wv-play" />}
    </span>
  )
}

// The video reviews of the Reviews section (W7): add one (a video file,
// stored with its sound), say who speaks, add a line under the name and a
// line said in the video, put them in order, remove. Each can be played
// here, with its sound. onAdd(entry) appends one; onChange(items)
// replaces the list.
export function ReviewVideosEditor({ field, items, errors, path, idPrefix, onAdd, onChange, renderField }) {
  const media = useContext(AdminPhotosContext)
  const { ensureVideo } = media
  const input = useRef(null)
  const [upload, runUpload] = useUpload('review')
  const ids = items.map((item) => item.video).join('|')
  useEffect(() => {
    for (const id of ids.split('|')) ensureVideo(id)
  }, [ensureVideo, ids])
  const room = field.maxItems - items.length
  const choose = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file && room > 0) runUpload(file, (id) => onAdd({ ...itemToForm(field), video: id }))
  }
  const setItem = (index, next) => onChange(items.map((current, position) => (position === index ? next : current)))
  const move = (index, by) => {
    const next = [...items]
    const [moved] = next.splice(index, 1)
    next.splice(index + by, 0, moved)
    onChange(next)
  }
  const listError = errors[path]
  return (
    <div className="adm-wv-more adm-wv-clips" id={`${idPrefix}-clips`}>
      <div className="adm-wv-more-h">
        <h4>Video reviews</h4>
        <span className="adm-wv-count">{items.length} / {field.maxItems}</span>
      </div>
      {field.help && <p className="adm-wv-note">{field.help}</p>}
      {items.length > 0 && (
        <ol className="adm-wv-more-list">
          {items.map((item, index) => {
            const urls = media.videoUrlsOf(item.video)
            const unreadable = media.videos[item.video] === null
            const label = `video review ${index + 1}`
            return (
              <li className="adm-wv-more-item is-clip" key={`${index}:${item.video}`}>
                <span className="adm-wv-more-pic is-clip">
                  {urls
                    ? <video aria-label={item.name ? `Video review by ${item.name}` : `Uploaded ${label}`} controls playsInline poster={urls.poster} preload="metadata" src={urls.src} />
                    : <span className="adm-wv-none">{unreadable ? 'This video could not be loaded.' : 'Loading…'}</span>}
                  <span aria-hidden="true" className="n">{index + 1}</span>
                </span>
                <div className="adm-wv-more-b">
                  {field.fields.filter((sub) => sub.input !== 'video').map((sub) => renderField(
                    sub,
                    `${path}.${index}.${sub.key}`,
                    item[sub.key],
                    (value) => setItem(index, { ...item, [sub.key]: value }),
                  ))}
                  <div className="adm-wv-row">
                    <button aria-label={`Move ${label} earlier`} className="adm-btn adm-btn-soft adm-btn-sm" disabled={index === 0} onClick={() => move(index, -1)} type="button">
                      <Icon name="arrowUp" />Earlier
                    </button>
                    <button aria-label={`Move ${label} later`} className="adm-btn adm-btn-soft adm-btn-sm" disabled={index === items.length - 1} onClick={() => move(index, 1)} type="button">
                      Later
                    </button>
                    <button aria-label={`Remove ${label}`} className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => onChange(items.filter((_, position) => position !== index))} type="button">
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      <div className="adm-wv-media-bar">
        <input
          accept={websiteVideoTypes.join(',')}
          aria-label="Video file for a video review"
          className="adm-w-photo-file"
          onChange={choose}
          ref={input}
          type="file"
        />
        <button className="adm-btn adm-btn-dark adm-btn-sm" disabled={upload.busy || room <= 0} onClick={() => input.current?.click()} type="button">
          <Icon name="plus" />
          {upload.busy ? 'Uploading and preparing…' : 'Add video review'}
        </button>
        {room <= 0 && <span className="adm-wv-size">That is the most that fit here.</span>}
      </div>
      <p className="adm-wv-note">MP4 or MOV · up to 90 s · up to 60 MB · kept with its sound · only with the agreement of the person in it</p>
      {upload.busy && <p className="adm-wv-note" role="status">This can take a minute. Please keep this page open.</p>}
      {upload.error && <p className="adm-w-err" role="alert">{upload.error}</p>}
      {listError && <p className="adm-w-err">{listError}</p>}
    </div>
  )
}

// One uploaded picture of a set on its card in the section map (the first
// picture of the team event, W8).
export function GalleryPicture({ image, focus }) {
  const media = useContext(AdminPhotosContext)
  const { ensure } = media
  useEffect(() => { ensure(image) }, [ensure, image])
  const src = image ? media.urlOf(image) : ''
  return (
    <span className="adm-wv-pic">
      {src ? <img alt="" src={src} style={{ objectPosition: photoFocusPosition[focus] }} /> : <span className="adm-wv-none"><Icon name="image" /></span>}
    </span>
  )
}

// The years of the Year in review page (W8): add a year, type the year and
// the company's message, upload its recap video (stored without sound) or
// take it away again, put the years in order, remove one. The page itself
// shows the newest year first whatever the order here. onAdd(entry)
// appends one; onChange(items) replaces the list.
function YearRecap({ field, item, index, count, errors, path, onChange, onMove, onRemove, renderField }) {
  const media = useContext(AdminPhotosContext)
  const input = useRef(null)
  const [upload, runUpload] = useUpload('recap')
  const urls = item.video ? media.videoUrlsOf(item.video) : null
  const unreadable = Boolean(item.video) && media.videos[item.video] === null
  const label = item.year.trim() ? `the year ${item.year.trim()}` : `year ${index + 1}`
  const choose = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) runUpload(file, (id) => onChange({ ...item, video: id }))
  }
  const videoError = errors[`${path}.${index}.video`]
  return (
    <li className="adm-wv-more-item is-clip">
      <span className="adm-wv-more-pic is-clip">
        {urls
          ? <video aria-label={`Recap video of ${label}`} controls muted playsInline poster={urls.poster} preload="metadata" src={urls.src} />
          : <span className="adm-wv-none">{item.video ? (unreadable ? 'This video could not be loaded.' : 'Loading…') : 'No recap video'}</span>}
        <span aria-hidden="true" className="n">{index + 1}</span>
      </span>
      <div className="adm-wv-more-b">
        {field.fields.filter((sub) => sub.input !== 'video').map((sub) => renderField(
          sub,
          `${path}.${index}.${sub.key}`,
          item[sub.key],
          (value) => onChange({ ...item, [sub.key]: value }),
        ))}
        <div className="adm-wv-row">
          <input
            accept={websiteVideoTypes.join(',')}
            aria-label={`Recap video file for ${label}`}
            className="adm-w-photo-file"
            onChange={choose}
            ref={input}
            type="file"
          />
          <button className="adm-btn adm-btn-dark adm-btn-sm" disabled={upload.busy} onClick={() => input.current?.click()} type="button">
            <Icon name="play" />
            {upload.busy ? 'Uploading and preparing…' : item.video ? 'Replace recap video' : 'Upload recap video'}
          </button>
          {item.video && (
            <button aria-label={`Take the recap video off ${label}`} className="adm-btn adm-btn-soft adm-btn-sm" disabled={upload.busy} onClick={() => onChange({ ...item, video: '' })} type="button">
              Remove video
            </button>
          )}
        </div>
        {upload.busy && <p className="adm-wv-note" role="status">This can take a minute or two. Please keep this page open.</p>}
        {upload.error && <p className="adm-w-err" role="alert">{upload.error}</p>}
        {videoError && <p className="adm-w-err">{videoError}</p>}
        <div className="adm-wv-row">
          <button aria-label={`Move ${label} earlier`} className="adm-btn adm-btn-soft adm-btn-sm" disabled={index === 0} onClick={() => onMove(-1)} type="button">
            <Icon name="arrowUp" />Earlier
          </button>
          <button aria-label={`Move ${label} later`} className="adm-btn adm-btn-soft adm-btn-sm" disabled={index === count - 1} onClick={() => onMove(1)} type="button">
            Later
          </button>
          <button aria-label={`Remove ${label}`} className="adm-btn adm-btn-soft adm-btn-sm" onClick={onRemove} type="button">
            Remove
          </button>
        </div>
      </div>
    </li>
  )
}

export function YearRecapsEditor({ field, items, errors, path, idPrefix, onAdd, onChange, renderField }) {
  const media = useContext(AdminPhotosContext)
  const { ensureVideo } = media
  const ids = items.map((item) => item.video).join('|')
  useEffect(() => {
    for (const id of ids.split('|')) ensureVideo(id)
  }, [ensureVideo, ids])
  const room = field.maxItems - items.length
  const move = (index, by) => {
    const next = [...items]
    const [moved] = next.splice(index, 1)
    next.splice(index + by, 0, moved)
    onChange(next)
  }
  const listError = errors[path]
  return (
    <div className="adm-wv-more adm-wv-clips" id={`${idPrefix}-years`}>
      <div className="adm-wv-more-h">
        <h4>Year in review</h4>
        <span className="adm-wv-count">{items.length} / {field.maxItems}</span>
      </div>
      {field.help && <p className="adm-wv-note">{field.help}</p>}
      {items.length > 0 && (
        <ol className="adm-wv-more-list">
          {items.map((item, index) => (
            <YearRecap
              count={items.length}
              errors={errors}
              field={field}
              index={index}
              item={item}
              // The position is the key: an entry keeps its place while it
              // is typed in, and a move or removal redraws the list.
              key={index}
              onChange={(next) => onChange(items.map((current, position) => (position === index ? next : current)))}
              onMove={(by) => move(index, by)}
              onRemove={() => onChange(items.filter((_, position) => position !== index))}
              path={path}
              renderField={renderField}
            />
          ))}
        </ol>
      )}
      <div className="adm-wv-media-bar">
        <button className="adm-btn adm-btn-dark adm-btn-sm" disabled={room <= 0} onClick={() => onAdd(itemToForm(field))} type="button">
          <Icon name="plus" />
          Add year
        </button>
        {room <= 0 && <span className="adm-wv-size">That is the most that fit here.</span>}
      </div>
      <p className="adm-wv-note">Recap video: MP4 or MOV · up to 2 minutes · up to 60 MB · stored without sound · only with the agreement of the people in it</p>
      {listError && <p className="adm-w-err">{listError}</p>}
    </div>
  )
}

// The background video: its picture and player, upload or replace, remove,
// and for an uploaded video its description and caption.
export function VideoEditor({ field, item, errors, path, idPrefix, onChange, renderField }) {
  const media = useContext(AdminPhotosContext)
  const input = useRef(null)
  const [info, setInfo] = useState(null)
  const [upload, runUpload] = useUpload('video')
  useEffect(() => { media.ensureVideo(item.video) }, [media, item.video])
  const urls = item.video ? media.videoUrlsOf(item.video) : null
  const unreadable = Boolean(item.video) && media.videos[item.video] === null
  const choose = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) runUpload(file, (id) => onChange({ ...item, video: id }))
  }
  const videoError = errors[`${path}.0.video`]
  return (
    <div className="adm-wv-media" id={`${idPrefix}-media`}>
      <div className="adm-wv-stage is-video">
        {urls && (
          <video
            aria-label={item.alt || 'Uploaded background video'}
            controls
            loop
            muted
            onLoadedMetadata={(event) => setInfo({
              width: event.currentTarget.videoWidth,
              height: event.currentTarget.videoHeight,
              seconds: event.currentTarget.duration,
            })}
            playsInline
            poster={urls.poster}
            preload="metadata"
            src={urls.src}
          />
        )}
        {!urls && <span className="adm-wv-none">{item.video ? (unreadable ? 'This video could not be loaded.' : 'Loading…') : `No video · ${path === 'home_video' ? 'the large photos show' : 'the section photo shows'}`}</span>}
        <SpotTag field={path} index={0} item={item} />
      </div>
      <div className="adm-wv-media-bar">
        <input
          accept={websiteVideoTypes.join(',')}
          aria-label="Video file for the background video"
          className="adm-w-photo-file"
          onChange={choose}
          ref={input}
          type="file"
        />
        <button className="adm-btn adm-btn-dark adm-btn-sm" disabled={upload.busy} onClick={() => input.current?.click()} type="button">
          <Icon name="play" />
          {upload.busy ? 'Uploading and preparing…' : item.video ? 'Replace video' : 'Upload video'}
        </button>
        {item.video && (
          <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={upload.busy} onClick={() => onChange({ ...item, video: '' })} type="button">
            Remove video
          </button>
        )}
        {info && Number.isFinite(info.seconds) && (
          <span className="adm-wv-size">{info.width} × {info.height} · {Math.round(info.seconds)} s</span>
        )}
      </div>
      <p className="adm-wv-note">MP4 or MOV · 2–45 s · up to 60 MB · only with the agreement of the people in it</p>
      {upload.busy && <p className="adm-wv-note" role="status">This can take a minute. Please keep this page open.</p>}
      {upload.error && <p className="adm-w-err" role="alert">{upload.error}</p>}
      {videoError && <p className="adm-w-err">{videoError}</p>}
      {item.video && field.fields.filter((sub) => sub.input !== 'video').map((sub) => renderField(
        sub,
        `${path}.0.${sub.key}`,
        item[sub.key],
        (value) => onChange({ ...item, [sub.key]: value }),
      ))}
    </div>
  )
}
