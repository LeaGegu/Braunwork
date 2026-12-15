import { Suspense, createContext, lazy, useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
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
import { completePageContent, loadSiteContent } from '../data/siteContent.js'
import { siteHeroVideo } from '../data/siteHeroVideo.js'
import { photoFocusPosition } from '../data/sitePhotoRules.js'
import { sitePhotoSpots } from '../data/sitePhotoSpots.js'
import { useAuth } from '../auth/useAuth.js'
import AdminLayout from './AdminLayout.jsx'
import { PageHeader } from './AdminUi.jsx'
import { formatInquiryDateTime } from './inquiryList.js'
import { websiteOptionalFields } from '../../shared/websiteContentSpec.js'
import {
  changedPhotoSections,
  changedWebsiteFields,
  contentToForm,
  contentToSave,
  describeWebsiteError,
  fieldLabel,
  formToContent,
  isPhotoList,
  isVideoList,
  itemToForm,
  listItemName,
  photosPartLabel,
  shownWebsiteFields,
  summarizeWebsiteValue,
  validateWebsiteForm,
  versionCreatorText,
  versionSourceLabel,
  websiteDocuments,
  websiteSectionPhotoFields,
  websiteSectionTabs,
} from './websiteManagement.js'
import {
  blockOfField,
  blockOfSpot,
  blockPhotoStrip,
  pairedPhotoField,
  projectsSectionWhere,
  sectionBlocks,
  websiteFixedText,
  websiteOverviewOrder,
  websiteSectionGuide,
} from './websiteSections.js'
import {
  discardWebsiteDraft,
  loadWebsiteAccess,
  loadWebsiteDocument,
  loadWebsiteDocuments,
  loadWebsitePhoto,
  loadWebsiteVideo,
  loadWebsiteVersion,
  loadWebsiteVersions,
  openWebsitePreview,
  photoFileProblem,
  publishWebsiteDocument,
  restoreWebsiteVersion,
  saveWebsiteDraft,
  uploadWebsitePhoto,
  uploadWebsiteVideo,
  videoFileProblem,
  websitePhotoTypes,
  websiteVideoTypes,
} from './websiteManagementApi.js'

const historyPageSize = 20

// The QR code button brings its own library, loaded only with this page so
// visitors of the public website never download it.
const WebsiteQrButton = lazy(() => import('./WebsiteQrCode.jsx'))

// Uploaded photos as this page can show them. A photo of a draft is not
// public, so it is fetched with the login and shown from memory; `urls`
// holds the address per photo ID (null when it could not be loaded). The
// Home video works the same way: `videos` holds { src, poster } per ID.
const AdminPhotosContext = createContext({
  urls: {},
  urlOf: () => '',
  ensure: () => {},
  upload: null,
  videos: {},
  videoUrlsOf: () => null,
  ensureVideo: () => {},
  uploadVideo: null,
})

function useAdminPhotos(request) {
  const [urls, setUrls] = useState({})
  const [videos, setVideos] = useState({})
  const requested = useRef(new Set())
  const created = useRef([])

  useEffect(() => () => created.current.forEach((url) => URL.revokeObjectURL(url)), [])

  const ensure = useCallback((photoId) => {
    if (!photoId || requested.current.has(photoId)) return
    requested.current.add(photoId)
    loadWebsitePhoto(request, photoId)
      .then((blob) => {
        const url = URL.createObjectURL(blob)
        created.current.push(url)
        setUrls((current) => ({ ...current, [photoId]: url }))
      })
      .catch(() => setUrls((current) => ({ ...current, [photoId]: null })))
  }, [request])
  const urlOf = useCallback((photoId) => urls[photoId] || '', [urls])
  const upload = useCallback((file) => uploadWebsitePhoto(request, file), [request])

  const ensureVideo = useCallback((videoId) => {
    if (!videoId || requested.current.has(videoId)) return
    requested.current.add(videoId)
    Promise.all([loadWebsiteVideo(request, videoId), loadWebsiteVideo(request, videoId, { poster: true })])
      .then(([video, poster]) => {
        const entry = { src: URL.createObjectURL(video), poster: URL.createObjectURL(poster) }
        created.current.push(entry.src, entry.poster)
        setVideos((current) => ({ ...current, [videoId]: entry }))
      })
      .catch(() => setVideos((current) => ({ ...current, [videoId]: null })))
  }, [request])
  const videoUrlsOf = useCallback((videoId) => videos[videoId] || null, [videos])
  const uploadVideo = useCallback((file) => uploadWebsiteVideo(request, file), [request])

  return useMemo(
    () => ({ urls, urlOf, ensure, upload, videos, videoUrlsOf, ensureVideo, uploadVideo }),
    [urls, urlOf, ensure, upload, videos, videoUrlsOf, ensureVideo, uploadVideo],
  )
}

// Shows draft content through the real public components. `inert` makes the
// preview non-interactive, so the inquiry form inside Contact can't be used.
const previewSections = {
  home: [Home],
  about: [About],
  services: [ServicesSection],
  materials: [MaterialsSection],
  process: [Process],
  reviews: [Testimonials],
  contact: [Contact],
}

// `section` is the tab: its text and its photos are previewed in the same
// public section. The live picture beside the form uses its own class, so
// it is never mistaken for the preview that publishing needs.
function PublicPreview({ section, content, className = 'adm-w-preview' }) {
  const photos = useContext(AdminPhotosContext)
  const { ensure, ensureVideo } = photos
  // Uploaded photos (and the video) anywhere in the previewed content are
  // loaded with the login.
  useEffect(() => {
    for (const spots of Object.values(content.photos ?? {})) {
      for (const spot of spots) {
        ensure(spot.image)
        ensureVideo(spot.video)
      }
    }
  }, [content, ensure, ensureVideo])
  return (
    <div className={className} inert>
      <SiteContentContext.Provider value={content}>
        <SitePhotoUrlContext.Provider value={photos.urlOf}>
          <SiteVideoUrlContext.Provider value={photos.videoUrlsOf}>
            {(previewSections[section] ?? []).map((Section, index) => <Section key={index} />)}
            {(section === 'contact' || section === 'footer') && <Footer />}
          </SiteVideoUrlContext.Provider>
        </SitePhotoUrlContext.Provider>
      </SiteContentContext.Provider>
    </div>
  )
}

// What the section above cannot show at once: visitors page through the
// reviews and the large Home photos one at a time.
function PreviewList({ docKey, content }) {
  let title
  let entries
  if (docKey === 'reviews') {
    const shown = content.reviews.reviews.filter((item) => !item.hidden)
    title = `Visitors page through ${shown.length === 1 ? 'this 1 review' : `these ${shown.length} reviews`}, one at a time`
    entries = shown.map((item) => ({ lead: item.author, text: item.quote }))
  } else if (docKey === 'home') {
    title = hasVideo(content.photos)
      ? 'Captions of the four large photos. A background video is set, so visitors see these only if the video cannot play.'
      : 'Captions of the four large photos (visitors page through them)'
    entries = content.home.slides.map((item, index) => ({ lead: `Photo ${index + 1}`, text: item.caption }))
  } else {
    return null
  }
  return (
    <div className="adm-w-preview-list">
      <h3>{title}</h3>
      {entries.length === 0 ? <p>No reviews are shown.</p> : (
        <ol>
          {entries.map((entry, index) => (
            <li key={index}><b>{entry.lead}</b><span>{entry.text}</span></li>
          ))}
        </ol>
      )}
    </div>
  )
}

// Whether a Photos document holds a background video for the Home section.
function hasVideo(photos) {
  return Boolean(photos?.home_video?.[0]?.video)
}

const photoFieldOf = (key) => websiteDocuments.photos.fields.find((field) => field.key === key)

// What a photo spot shows now, in words.
function spotState(fieldKey, index, item) {
  if (fieldKey === 'home_video') return item?.video ? 'Your video' : siteHeroVideo ? 'Built-in clip' : 'No video'
  if (item?.image) return 'Your photo'
  return sitePhotoSpots[fieldKey]?.[index]?.photo ? 'Sample photo' : 'Empty'
}

// A small picture of what a photo spot (or the video spot) shows now.
function SpotThumb({ fieldKey, index, item }) {
  const media = useContext(AdminPhotosContext)
  const { ensure, ensureVideo } = media
  const isVideo = fieldKey === 'home_video'
  useEffect(() => {
    if (isVideo) ensureVideo(item?.video)
    else ensure(item?.image)
  }, [ensure, ensureVideo, isVideo, item?.image, item?.video])
  const src = isVideo
    ? item?.video ? media.videoUrlsOf(item.video)?.poster ?? '' : siteHeroVideo?.poster ?? ''
    : item?.image ? media.urlOf(item.image) : sitePhotoSpots[fieldKey]?.[index]?.photo?.src ?? ''
  return (
    <span className="adm-w-thumb">
      {src
        ? <img alt="" src={src} style={item?.focus ? { objectPosition: photoFocusPosition[item.focus] } : undefined} />
        : <span>{item?.image || item?.video ? '…' : isVideo ? 'No video' : 'No photo'}</span>}
    </span>
  )
}

// The photos of one part, shown small in its text, each with a way to
// change it (in the tab's photos part).
function PhotoStrip({ section, block, photos, onChangePhoto }) {
  if (!photos) return null
  const entries = blockPhotoStrip(section, block).flatMap((photo) => {
    const field = photoFieldOf(photo.field)
    if (!field) return []
    return (photo.spots ?? field.names.map((_, index) => index)).map((index) => ({ field, index }))
  })
  if (entries.length === 0) return null
  return (
    <ul aria-label={`Photos of “${block.title}”`} className="adm-w-strip">
      {entries.map(({ field, index }) => (
        <li key={`${field.key}-${index}`}>
          <SpotThumb fieldKey={field.key} index={index} item={photos[field.key]?.[index]} />
          <div>
            <b>{listItemName(field, index)}</b>
            <small>{spotState(field.key, index, photos[field.key]?.[index])}</small>
            <button className="adm-link" onClick={() => onChangePhoto(field.key, index)} type="button">
              {field.key === 'home_video' ? 'Change video' : 'Change photo'}
            </button>
          </div>
        </li>
      ))}
    </ul>
  )
}

// The photo of one entry of a list (tile 3 and its photo).
function ItemPhoto({ fieldKey, index, photos, onChangePhoto }) {
  const field = photoFieldOf(fieldKey)
  const item = photos?.[fieldKey]?.[index]
  if (!field) return null
  return (
    <div className="adm-w-item-photo">
      <SpotThumb fieldKey={fieldKey} index={index} item={item} />
      <div>
        <small>{listItemName(field, index)} · {spotState(fieldKey, index, item)}</small>
        <button className="adm-link" onClick={() => onChangePhoto(fieldKey, index)} type="button">Change photo</button>
      </div>
    </div>
  )
}

// A picture of the public section as it looks with the edits in the form:
// the real section, drawn at desktop width and scaled down to fit. The
// open part of the form is outlined. Nothing is saved or sent anywhere.
const liveDesignWidth = 1280

function LiveView({ section, content, highlight, focusKey }) {
  const frame = useRef(null)
  const inner = useRef(null)
  const scrolledFor = useRef(null)
  const [layout, setLayout] = useState({ scale: 0, height: 0, box: null })

  const measure = useCallback(() => {
    if (!frame.current || !inner.current) return
    const scale = frame.current.clientWidth / liveDesignWidth
    const target = highlight ? inner.current.querySelector(highlight) : null
    let box = null
    if (target && scale > 0) {
      const a = target.getBoundingClientRect()
      const b = inner.current.getBoundingClientRect()
      box = { top: (a.top - b.top) / scale, left: (a.left - b.left) / scale, width: a.width / scale, height: a.height / scale }
    }
    setLayout({ scale, height: inner.current.offsetHeight, box })
  }, [highlight])

  useLayoutEffect(() => { measure() }, [measure, content])
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => measure())
    observer.observe(frame.current)
    observer.observe(inner.current)
    return () => observer.disconnect()
  }, [measure])
  // When another part is opened, bring it into view in the picture.
  useEffect(() => {
    if (!layout.box || !frame.current || scrolledFor.current === focusKey) return
    scrolledFor.current = focusKey
    frame.current.scrollTop = Math.max(0, layout.box.top * layout.scale - 24)
  }, [focusKey, layout])

  return (
    <div className="adm-w-live-frame" ref={frame}>
      <div className="adm-w-live-canvas" style={{ height: layout.height * layout.scale }}>
        <div className="adm-w-live-inner" ref={inner} style={{ width: liveDesignWidth, transform: `scale(${layout.scale})` }}>
          <PublicPreview className="adm-w-live-view" content={content} section={section} />
          {layout.box && (
            <div
              aria-hidden="true"
              className="adm-w-live-spot"
              style={{ top: layout.box.top, left: layout.box.left, width: layout.box.width, height: layout.box.height }}
            />
          )}
        </div>
      </div>
    </div>
  )
}

// The first view of the page: every section in the order visitors see it,
// with its parts, so any text is two clicks away.
function WebsiteOverview({ summaries, photoChanges, onOpen }) {
  return (
    <section aria-labelledby="website-overview-heading" className="adm-card adm-w-overview">
      <div className="adm-card-h">
        <h2 id="website-overview-heading">The website, section by section</h2>
      </div>
      <p className="adm-help adm-w-pad">
        The sections are listed in the order visitors see them. Choose a part to edit it: the form opens at that part,
        and a picture beside it shows how it looks while you type.
      </p>
      <ol className="adm-w-ov">
        {websiteOverviewOrder.map((key) => {
          if (key === 'projects') {
            return (
              <li key={key}>
                <div className="adm-w-ov-h"><h3>Projects</h3></div>
                <p className="adm-help">{projectsSectionWhere} Edited in Project Management.</p>
                <div className="adm-w-ov-parts">
                  <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => onOpen('projects')} type="button">
                    How projects get onto the website
                  </button>
                  <Link className="adm-btn adm-btn-soft adm-btn-sm" to="/admin/projects">Open Project Management</Link>
                </div>
              </li>
            )
          }
          const summary = summaries.find((item) => item.doc_key === key)
          if (!summary) return null
          return (
            <li key={key}>
              <div className="adm-w-ov-h">
                <h3>{websiteDocuments[key].title}</h3>
                {summary.draft_differs && <span className="adm-tag is-plan">Unpublished draft</span>}
                {photoChanges.includes(key) && <span className="adm-tag is-plan">Unpublished photo changes</span>}
              </div>
              <p className="adm-help">{websiteSectionGuide[key].where}</p>
              <div className="adm-w-ov-parts">
                {sectionBlocks(key).map((block) => (
                  <button className="adm-btn adm-btn-soft adm-btn-sm" key={block.key} onClick={() => onOpen(key, block.key)} type="button">
                    {block.title}
                  </button>
                ))}
              </div>
            </li>
          )
        })}
      </ol>
      <p className="adm-help adm-w-pad adm-w-fixed">
        <b>Not editable here</b> (fixed in the website’s code): {websiteFixedText}
      </p>
    </section>
  )
}

// The Projects section of the website is fed by Project Management: this
// tab says so and leads there.
function WebsiteProjectsInfo() {
  return (
    <section aria-labelledby="website-projects-heading" className="adm-card adm-w-projects">
      <div className="adm-card-h">
        <h2 id="website-projects-heading">Projects on the website</h2>
      </div>
      <div className="adm-w-pad">
        <p className="adm-help">
          {projectsSectionWhere} Its projects are not edited on this page: each project has one record in Project
          Management, with two sides.
        </p>
        <dl className="adm-kv adm-w-sides">
          <div>
            <dt>Project · internal</dt>
            <dd>The name, type, status, location, dates, description, notes and photos. For staff only: never shown on the website.</dd>
          </div>
          <div>
            <dt>Website · public</dt>
            <dd>
              A public title, category, general location, year, description and the photos chosen for the website.
              Only these appear on the website, and only after an administrator publishes them.
            </dd>
          </div>
        </dl>
        <ol className="adm-w-howto">
          <li>Open Project Management.</li>
          <li>Open the project.</li>
          <li>Open its <b>Website · public</b> tab: save a draft and preview it; an administrator publishes it.</li>
        </ol>
        <Link className="adm-btn adm-btn-dark" to="/admin/projects">
          <Icon name="arrow" />
          Open Project Management
        </Link>
        <p className="adm-help adm-w-fixed">
          The heading and texts of the Projects section itself (“Selected work and project highlights.”, “Portfolio
          coming soon.”) are fixed in the website’s code.
        </p>
      </div>
    </section>
  )
}

// One value of the form: a text box, a larger text box or a tick box.
function ValueInput({ field, id, value, error, onChange }) {
  if (field.input === 'checkbox') {
    return (
      <label className="adm-check" htmlFor={id}>
        <input checked={value === true} id={id} onChange={(event) => onChange(event.target.checked)} type="checkbox" />
        <span>{field.label}</span>
      </label>
    )
  }
  const shared = {
    'aria-describedby': `${id}-help`,
    'aria-invalid': Boolean(error),
    id,
    onChange: (event) => onChange(event.target.value),
    value,
  }
  if (field.input === 'lines' || field.input === 'multiline' || field.input === 'paragraph') {
    const rows = field.input === 'paragraph' ? 3 : field.input === 'multiline' ? 5 : 8
    return <textarea className={`adm-textarea ${field.input === 'paragraph' ? 'is-short' : ''}`} rows={rows} {...shared} />
  }
  if (field.input === 'choice') {
    return (
      <select className="adm-select" {...shared}>
        {field.choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
      </select>
    )
  }
  return <input className="adm-input" type={field.input} {...shared} />
}

// One photo spot: what it shows now, a button to upload a photo for it and,
// with an uploaded photo, its description and which part stays in view.
function PhotoSpotEditor({ field, path, index, docKey, item, errors, onChange }) {
  const photos = useContext(AdminPhotosContext)
  const { ensure } = photos
  const spot = sitePhotoSpots[field.key][index]
  const name = listItemName(field, index)
  const input = useRef(null)
  const [upload, setUpload] = useState({ busy: false, error: '' })

  useEffect(() => { ensure(item.image) }, [ensure, item.image])

  const uploadedUrl = item.image ? photos.urlOf(item.image) : ''
  const unreadable = Boolean(item.image) && photos.urls[item.image] === null
  const choose = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const problem = photoFileProblem(file)
    if (problem) {
      setUpload({ busy: false, error: problem })
      return
    }
    setUpload({ busy: true, error: '' })
    try {
      const photo = await photos.upload(file)
      onChange({ ...item, image: photo.id })
      setUpload({ busy: false, error: '' })
    } catch (error) {
      setUpload({ busy: false, error: error.message || 'The photo could not be uploaded. Please try again.' })
    }
  }
  const imageError = errors[`${path}.${index}.image`]

  return (
    <fieldset className="adm-w-item adm-w-photo" id={`website-spot-${field.key}-${index}`}>
      <legend>
        {name}
        {item.image
          ? <span className="adm-tag is-admin">Your photo</span>
          : <span className="adm-tag is-sample">{spot.photo ? 'Sample photo' : 'Empty'}</span>}
      </legend>
      <div className="adm-w-photo-row">
        <div className="adm-w-photo-thumb">
          {item.image && uploadedUrl && (
            <img alt={item.alt || `Uploaded photo for ${name}`} src={uploadedUrl} style={{ objectPosition: photoFocusPosition[item.focus] }} />
          )}
          {item.image && !uploadedUrl && <span>{unreadable ? 'This photo could not be loaded.' : 'Loading…'}</span>}
          {!item.image && spot.photo && <img alt={spot.photo.alt} src={spot.photo.src} />}
          {!item.image && !spot.photo && <span>No photo</span>}
        </div>
        <div className="adm-w-photo-side">
          <p className="adm-help">
            {item.image
              ? 'Your uploaded photo. It replaces the sample on the website once this draft is published.'
              : spot.photo
                ? 'The website shows a sample photo here, labelled “Sample photo”.'
                : 'The website shows no photo here yet.'}
          </p>
          <div className="adm-w-actions">
            <input
              accept={websitePhotoTypes.join(',')}
              aria-label={`Photo file for ${name}`}
              className="adm-w-photo-file"
              onChange={choose}
              ref={input}
              type="file"
            />
            <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={upload.busy} onClick={() => input.current?.click()} type="button">
              <Icon name="image" />
              {upload.busy ? 'Uploading…' : item.image ? 'Replace photo' : 'Upload photo'}
            </button>
            {item.image && (
              <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={upload.busy} onClick={() => onChange({ ...item, image: '' })} type="button">
                {spot.photo ? 'Use the sample photo again' : 'Remove photo'}
              </button>
            )}
          </div>
          {upload.error && <p className="adm-w-err" role="alert">{upload.error}</p>}
          {imageError && <p className="adm-w-err">{imageError}</p>}
        </div>
      </div>
      {item.image && field.fields.filter((sub) => sub.input !== 'photo').map((sub) => (
        <FormField
          docKey={docKey}
          errors={errors}
          field={sub.key === 'alt' && field.decorative?.includes(index)
            ? { ...sub, help: `${sub.help} This spot is a background: the description may stay empty.` }
            : sub.key === 'alt' ? { ...sub, optional: false } : sub}
          isChanged={false}
          key={sub.key}
          onChange={(value) => onChange({ ...item, [sub.key]: value })}
          path={`${path}.${index}.${sub.key}`}
          value={item[sub.key]}
        />
      ))}
    </fieldset>
  )
}

// The one video spot (behind the Home headline): what shows now, a button
// to upload a video and, with an uploaded one, its description and caption.
function VideoSpotEditor({ field, path, docKey, item, errors, onChange }) {
  const media = useContext(AdminPhotosContext)
  const { ensureVideo } = media
  const input = useRef(null)
  const [upload, setUpload] = useState({ busy: false, error: '' })

  useEffect(() => { ensureVideo(item.video) }, [ensureVideo, item.video])

  const urls = item.video ? media.videoUrlsOf(item.video) : null
  const unreadable = Boolean(item.video) && media.videos[item.video] === null
  const choose = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const problem = videoFileProblem(file)
    if (problem) {
      setUpload({ busy: false, error: problem })
      return
    }
    setUpload({ busy: true, error: '' })
    try {
      const video = await media.uploadVideo(file)
      onChange({ ...item, video: video.id })
      setUpload({ busy: false, error: '' })
    } catch (error) {
      setUpload({ busy: false, error: error.message || 'The video could not be uploaded. Please try again.' })
    }
  }
  const videoError = errors[`${path}.0.video`]

  return (
    <fieldset className="adm-w-item adm-w-photo adm-w-video" id={`website-spot-${field.key}-0`}>
      <legend>
        {listItemName(field, 0)}
        {item.video
          ? <span className="adm-tag is-admin">Your video</span>
          : <span className="adm-tag is-sample">{siteHeroVideo ? 'Built-in clip' : 'None'}</span>}
      </legend>
      <div className="adm-w-photo-row">
        <div className="adm-w-photo-thumb">
          {urls && (
            <video
              aria-label={item.alt || 'Uploaded background video'}
              controls
              loop
              muted
              playsInline
              poster={urls.poster}
              preload="metadata"
              src={urls.src}
            />
          )}
          {item.video && !urls && <span>{unreadable ? 'This video could not be loaded.' : 'Loading…'}</span>}
          {!item.video && siteHeroVideo && <img alt="" src={siteHeroVideo.poster} />}
          {!item.video && !siteHeroVideo && <span>No video</span>}
        </div>
        <div className="adm-w-photo-side">
          <p className="adm-help">
            {item.video
              ? 'Your uploaded video. It plays behind the headline, without sound, once this draft is published.'
              : siteHeroVideo
                ? 'The website shows the clip that is built into the site. Upload a video here and publish to replace it.'
                : 'The website shows the four large photos. Upload a video to play behind the headline instead.'}
          </p>
          <div className="adm-w-actions">
            <input
              accept={websiteVideoTypes.join(',')}
              aria-label="Video file for the background video"
              className="adm-w-photo-file"
              onChange={choose}
              ref={input}
              type="file"
            />
            <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={upload.busy} onClick={() => input.current?.click()} type="button">
              <Icon name="play" />
              {upload.busy ? 'Uploading and preparing…' : item.video ? 'Replace video' : 'Upload video'}
            </button>
            {item.video && (
              <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={upload.busy} onClick={() => onChange({ ...item, video: '' })} type="button">
                Remove video
              </button>
            )}
          </div>
          {upload.busy && <p className="adm-help" role="status">This can take a minute. Please keep this page open.</p>}
          {upload.error && <p className="adm-w-err" role="alert">{upload.error}</p>}
          {videoError && <p className="adm-w-err">{videoError}</p>}
        </div>
      </div>
      {item.video && field.fields.filter((sub) => sub.input !== 'video').map((sub) => (
        <FormField
          docKey={docKey}
          errors={errors}
          field={sub.key === 'alt' ? { ...sub, optional: false } : sub}
          isChanged={false}
          key={sub.key}
          onChange={(value) => onChange({ ...item, [sub.key]: value })}
          path={`${path}.0.${sub.key}`}
          value={item[sub.key]}
        />
      ))}
    </fieldset>
  )
}

// A label, its input, the hint and any error. `path` is where the value
// sits in the form ("field" or "field.index.subfield").
// `photoFor(index)` (lists paired with photos) shows each entry's photo.
function FormField({ field, path, docKey, value, errors, isChanged, onChange, photoFor = null }) {
  const id = `website-${docKey}-${path.replaceAll('.', '-')}`
  const error = errors[path]
  if (field.input === 'list') {
    return (
      <div className="adm-w-field">
        <div className="adm-w-field-h">
          <span className="adm-label" id={`${id}-label`}>{field.label}</span>
          {isChanged && <span className="adm-tag is-admin">Changed</span>}
        </div>
        <p className="adm-help adm-w-list-help">{field.help}</p>
        {error && <p className="adm-w-err">{error}</p>}
        <ListEditor docKey={docKey} errors={errors} field={field} items={value} onChange={onChange} path={path} photoFor={photoFor} />
      </div>
    )
  }
  if (field.input === 'checkbox') {
    return (
      <div className="adm-w-field">
        <ValueInput field={field} id={id} onChange={onChange} value={value} />
      </div>
    )
  }
  return (
    <div className="adm-w-field">
      <div className="adm-w-field-h">
        <label className="adm-label" htmlFor={id}>{field.label}</label>
        {field.optional && <span className="adm-w-optional">Optional</span>}
        {isChanged && <span className="adm-tag is-admin">Changed</span>}
      </div>
      <ValueInput error={error} field={field} id={id} onChange={onChange} value={value} />
      <p className="adm-help" id={`${id}-help`}>{field.help}</p>
      {error && <p className="adm-w-err">{error}</p>}
    </div>
  )
}

// The text an entry is known by (its title or name), for its heading.
function entryTitle(field, item) {
  const first = field.fields.find((sub) => ['text', 'paragraph', 'multiline'].includes(sub.input))
  const value = first ? String(item?.[first.key] ?? '').replace(/\s+/g, ' ').trim() : ''
  return value.length > 48 ? `${value.slice(0, 47)}…` : value
}

// A list of entries (reviews, steps, tiles). Lists with a fixed number of
// entries follow the photos on the website, so they cannot be reordered.
// `indexes` limits a photo list to some of its spots (the About photos are
// spread over several parts of the section).
function ListEditor({ field, path, docKey, items, errors, onChange, photoFor = null, indexes = null }) {
  const name = field.item.toLowerCase()
  const setValue = (index, key, value) => {
    onChange(items.map((item, position) => (position === index ? { ...item, [key]: value } : item)))
  }
  const move = (index, step) => {
    const next = [...items]
    const [moved] = next.splice(index, 1)
    next.splice(index + step, 0, moved)
    onChange(next)
  }
  if (isVideoList(field)) {
    return (
      <div className="adm-w-list adm-w-photos">
        {items.slice(0, 1).map((item, index) => (
          <VideoSpotEditor
            docKey={docKey}
            errors={errors}
            field={field}
            item={item}
            key={index}
            onChange={(next) => onChange([next])}
            path={path}
          />
        ))}
      </div>
    )
  }
  if (isPhotoList(field)) {
    return (
      <div className="adm-w-list adm-w-photos">
        {items.map((item, index) => (indexes && !indexes.includes(index) ? null : (
          <PhotoSpotEditor
            docKey={docKey}
            errors={errors}
            field={field}
            index={index}
            item={item}
            key={index}
            onChange={(next) => onChange(items.map((current, position) => (position === index ? next : current)))}
            path={path}
          />
        )))}
      </div>
    )
  }
  return (
    <div className="adm-w-list">
      {items.length === 0 && <p className="adm-w-none">No {name} yet.</p>}
      {items.map((item, index) => (
        // Entries have no identity of their own; their place is their key.
        <fieldset className={`adm-w-item ${item.hidden === true ? 'is-hidden' : ''}`} key={index}>
          <legend>
            {field.item} {index + 1}
            {entryTitle(field, item) && <span className="adm-w-item-name">· {entryTitle(field, item)}</span>}
            {item.hidden === true && <span className="adm-tag is-plan">Hidden</span>}
          </legend>
          {photoFor?.(index)}
          {field.fields.map((sub) => (
            <FormField
              docKey={docKey}
              errors={errors}
              field={sub}
              isChanged={false}
              key={sub.key}
              onChange={(value) => setValue(index, sub.key, value)}
              path={`${path}.${index}.${sub.key}`}
              value={item[sub.key]}
            />
          ))}
          {!field.fixed && (
            <div className="adm-w-actions adm-w-item-actions">
              <button
                aria-label={`Move ${name} ${index + 1} up`}
                className="adm-btn adm-btn-soft adm-btn-sm"
                disabled={index === 0}
                onClick={() => move(index, -1)}
                type="button"
              >
                Move up
              </button>
              <button
                aria-label={`Move ${name} ${index + 1} down`}
                className="adm-btn adm-btn-soft adm-btn-sm"
                disabled={index === items.length - 1}
                onClick={() => move(index, 1)}
                type="button"
              >
                Move down
              </button>
              <button
                aria-label={`Remove ${name} ${index + 1}`}
                className="adm-btn adm-btn-soft adm-btn-sm"
                disabled={items.length <= field.minItems}
                onClick={() => onChange(items.filter((_, position) => position !== index))}
                type="button"
              >
                Remove
              </button>
            </div>
          )}
        </fieldset>
      ))}
      {!field.fixed && (
        <button
          className="adm-btn adm-btn-soft adm-btn-sm adm-w-add"
          disabled={items.length >= field.maxItems}
          onClick={() => onChange([...items, itemToForm(field)])}
          type="button"
        >
          <Icon name="plus" />
          Add {name}
        </button>
      )}
    </div>
  )
}

function WebsiteManagement() {
  const { request } = useAuth()
  const [access, setAccess] = useState(null)
  const [accessError, setAccessError] = useState('')
  const [summaries, setSummaries] = useState([])
  // `section` is the tab: 'overview', 'projects' or a section of the
  // website; `docKey` is the document on screen: the section's own text, or
  // 'photos' (all photo spots are stored together) for its photos part, or
  // null for the Overview and Projects tabs.
  const [section, setSection] = useState('overview')
  const [docKey, setDocKey] = useState(null)
  // The open part of the section's text (undefined: the first; '': none).
  const [openBlock, setOpenBlock] = useState(undefined)
  // A photo spot to bring into view once the photos part has loaded.
  const focusSpot = useRef(null)
  const [doc, setDoc] = useState(null)
  const [isLoadingDoc, setIsLoadingDoc] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState(null)
  const [versions, setVersions] = useState([])
  const [hasMoreVersions, setHasMoreVersions] = useState(false)
  const [versionsError, setVersionsError] = useState('')
  const [viewedVersion, setViewedVersion] = useState(null)
  const [preview, setPreview] = useState(null)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState(null)
  const [busy, setBusy] = useState('')
  const [dialog, setDialog] = useState(null)
  // What is on the website now (the base of the live picture), and the
  // saved photo draft (the small pictures beside the text).
  const [published, setPublished] = useState(null)
  const [photosDraft, setPhotosDraft] = useState(null)
  const loadSequence = useRef(0)
  const adminPhotos = useAdminPhotos(request)

  const isAdmin = access?.isAdmin === true
  const definition = docKey ? websiteDocuments[docKey] : null
  const isPhotosPart = docKey === 'photos'
  const sectionTitle = websiteDocuments[section]?.title ?? ''
  const partTitle = isPhotosPart ? `${sectionTitle} · ${photosPartLabel(section)}` : sectionTitle

  const loadAccess = useCallback(async () => {
    setAccessError('')
    try {
      setAccess(await loadWebsiteAccess(request))
    } catch (error) {
      setAccessError(error.message || 'Unable to check website access.')
    }
  }, [request])

  const loadVersionsPage = useCallback(async (key, before = null) => {
    setVersionsError('')
    try {
      const page = await loadWebsiteVersions(request, key, { before, limit: historyPageSize })
      setVersions((current) => (before ? [...current, ...page] : page))
      setHasMoreVersions(page.length === historyPageSize)
    } catch (error) {
      setVersionsError(error.message || 'Unable to load the version history.')
    }
  }, [request])

  // Loads the summaries, the document and its history. Unsaved form edits are
  // replaced, so callers ask first when the form has changes.
  const loadDocument = useCallback(async (key) => {
    const sequence = ++loadSequence.current
    setIsLoadingDoc(true)
    setLoadError('')
    setViewedVersion(null)
    try {
      const [list, detail, onWebsite] = await Promise.all([
        loadWebsiteDocuments(request),
        loadWebsiteDocument(request, key),
        // What is on the website now: the live picture shows the edits on
        // top of it, and the photos part tells which sections have
        // unpublished photo changes. Never fails (built-in content).
        loadSiteContent(),
      ])
      // The saved photo draft, for the small pictures beside the text.
      const photosDetail = key !== 'photos' && websiteSectionPhotoFields[key] && list.some((item) => item.doc_key === 'photos')
        ? await loadWebsiteDocument(request, 'photos').catch(() => null)
        : null
      if (sequence !== loadSequence.current) return
      // A stored draft may lack the fields that were added later; the form
      // always works with complete content. `stored_draft` is what the
      // database holds.
      const draft = completePageContent(key, detail.draft_content)
      setSummaries(list)
      setDoc({ ...detail, stored_draft: detail.draft_content, draft_content: draft })
      setForm(contentToForm(key, draft))
      setPublished(onWebsite)
      setPhotosDraft(key === 'photos' ? draft : photosDetail ? completePageContent('photos', photosDetail.draft_content) : null)
    } catch (error) {
      if (sequence !== loadSequence.current) return
      setDoc(null)
      setForm(null)
      setLoadError(error.message || 'Unable to load the website content.')
    } finally {
      if (sequence === loadSequence.current) setIsLoadingDoc(false)
    }
    await loadVersionsPage(key)
  }, [request, loadVersionsPage])

  useEffect(() => {
    const timer = setTimeout(loadAccess, 0)
    return () => clearTimeout(timer)
  }, [loadAccess])

  // The Overview (and the Projects tab): which sections exist and which
  // have unpublished changes. The sections come from the server: a
  // database that only has Contact and Footer shows only those two.
  const loadOverview = useCallback(async () => {
    const sequence = ++loadSequence.current
    setLoadError('')
    try {
      const list = await loadWebsiteDocuments(request)
      if (!websiteSectionTabs.some((key) => list.some((item) => item.doc_key === key))) {
        if (sequence === loadSequence.current) setLoadError('No website sections are available.')
        return
      }
      const [photosDetail, onWebsite] = await Promise.all([
        list.some((item) => item.doc_key === 'photos') ? loadWebsiteDocument(request, 'photos').catch(() => null) : null,
        loadSiteContent(),
      ])
      if (sequence !== loadSequence.current) return
      setSummaries(list)
      setPublished(onWebsite)
      setPhotosDraft(photosDetail ? completePageContent('photos', photosDetail.draft_content) : null)
    } catch (error) {
      if (sequence === loadSequence.current) setLoadError(error.message || 'Unable to load the website content.')
    }
  }, [request])

  useEffect(() => {
    if (!access?.enabled || !access.canEdit) return undefined
    const timer = setTimeout(() => (docKey ? loadDocument(docKey) : loadOverview()), 0)
    return () => clearTimeout(timer)
  }, [access, docKey, loadDocument, loadOverview])

  // The document on screen can be one step behind the chosen tab while the
  // next one loads; the form always belongs to the loaded document.
  const shownKey = doc?.doc_key === docKey ? docKey : null
  const changed = useMemo(
    () => (shownKey && form ? changedWebsiteFields(shownKey, form, doc.draft_content) : []),
    [doc, form, shownKey],
  )
  // The fields on screen: for the photos part only this section's spots.
  const shownFields = useMemo(() => (shownKey && form
    ? shownWebsiteFields(shownKey, section)
      .filter((field) => !field.onlyWhileEmpty || form[field.onlyWhileEmpty].length === 0)
    : []), [form, section, shownKey])
  const formErrors = useMemo(() => {
    if (!shownKey || !form) return {}
    const keys = new Set(shownFields.map((field) => field.key))
    return Object.fromEntries(Object.entries(validateWebsiteForm(shownKey, form))
      .filter(([path]) => keys.has(path.split('.')[0])))
  }, [form, shownFields, shownKey])
  const isDirty = changed.length > 0
  const canSave = Boolean(shownKey) && !preview && !busy && Object.keys(formErrors).length === 0 && isDirty

  // The parts of the section; in the text part one is open at a time.
  const blocks = sectionBlocks(section)
  const activeBlock = openBlock === ''
    ? null
    : blocks.some((block) => block.key === openBlock) ? openBlock : blocks[0]?.key ?? null
  const activeBlockInfo = blocks.find((block) => block.key === activeBlock) ?? null

  // The live picture: the section as it looks with the edits in the form,
  // on top of what is on the website now (photos as in their saved draft).
  const liveSource = useMemo(() => {
    if (!shownKey || !form || !published) return null
    const own = completePageContent(shownKey, formToContent(shownKey, form))
    return {
      ...published,
      ...(shownKey !== 'photos' && photosDraft ? { photos: photosDraft } : {}),
      [shownKey]: own,
    }
  }, [form, photosDraft, published, shownKey])
  const liveContent = useDeferredValue(liveSource)

  // Opening another part keeps its heading on screen.
  useEffect(() => {
    if (!activeBlock || isPhotosPart) return
    const element = document.getElementById(`website-block-${activeBlock}`)
    if (element && element.getBoundingClientRect().top < 0) element.scrollIntoView({ block: 'start' })
  }, [activeBlock, isPhotosPart])

  // "Change photo" opens the photos part at that photo.
  useEffect(() => {
    const spot = focusSpot.current
    if (!spot || shownKey !== 'photos') return undefined
    const element = document.getElementById(`website-spot-${spot.field}-${spot.index}`)
    if (!element) return undefined
    focusSpot.current = null
    element.scrollIntoView({ block: 'center' })
    element.classList.add('is-focus')
    const timer = setTimeout(() => element.classList.remove('is-focus'), 2400)
    return () => {
      clearTimeout(timer)
      element.classList.remove('is-focus')
    }
  }, [shownKey, form])

  const resetMessages = () => {
    setNotice('')
    setActionError(null)
  }

  const handleFailure = (error, { change = false } = {}) => {
    const described = describeWebsiteError(error, { change })
    setActionError(described)
    if (described.kind === 'expired') setPreview(null)
    return described
  }

  const switchTo = ({ section: nextSection, key: nextKey, block, spot }) => {
    resetMessages()
    setPreview(null)
    // A new tab opens at its first part, unless a part was chosen; the two
    // parts (text, photos) of one tab share the open part.
    if (nextSection !== section || block) setOpenBlock(block)
    focusSpot.current = spot ?? null
    setSection(nextSection)
    setDocKey(nextKey)
  }

  // Opens a tab (its text), the other part of the current tab, or a part
  // of a section (`block`), or the photos part at one photo (`spot`).
  const goTo = (nextSection, nextKey, { block, spot } = {}) => {
    if (busy) return
    if (nextSection === section && nextKey === docKey) {
      if (block) setOpenBlock(block)
      return
    }
    if (isDirty || preview) {
      setDialog({ type: 'switch', section: nextSection, key: nextKey, block, spot })
      return
    }
    switchTo({ section: nextSection, key: nextKey, block, spot })
  }

  const changePhoto = (field, index) => goTo(section, 'photos', { block: blockOfSpot(section, field, index), spot: { field, index } })

  const handleSave = async (event) => {
    event.preventDefault()
    if (!canSave) return
    resetMessages()
    setBusy('save')
    const content = contentToSave(docKey, form, doc.stored_draft)
    try {
      await saveWebsiteDraft(request, docKey, { expectedRevision: doc.draft_revision, content })
      setNotice('Draft saved. It is not on the public website until an admin previews and publishes it.')
      await loadDocument(docKey)
    } catch (error) {
      handleFailure(error, { change: true })
      // The parts that were added to the website later need a database
      // that knows them.
      if (error?.status === 400 && websiteOptionalFields(docKey).some((key) => Object.hasOwn(content, key))) {
        setActionError({
          kind: 'error',
          message: 'This could not be saved. If you changed the background video or the core values: the database may not have the update for them yet.',
        })
      }
    } finally {
      setBusy('')
    }
  }

  const handleOpenPreview = async () => {
    resetMessages()
    setBusy('preview')
    try {
      const opened = await openWebsitePreview(request, docKey, { expectedRevision: doc.draft_revision })
      // Show exactly the version the preview is bound to, with the other
      // document's published content around it.
      const [version, published] = await Promise.all([
        loadWebsiteVersion(request, opened.version_id),
        loadSiteContent(),
      ])
      const content = { ...published, [docKey]: completePageContent(docKey, version.content) }
      setPreview({
        docKey,
        section,
        token: opened.preview_token,
        expiresAt: opened.expires_at,
        content,
        // Photos are published together: the other sections whose photos
        // this would publish as well.
        alsoSections: docKey === 'photos'
          ? changedPhotoSections(content.photos, published.photos).filter((key) => key !== section)
          : [],
      })
    } catch (error) {
      handleFailure(error, { change: true })
    } finally {
      setBusy('')
    }
  }

  const runDialogAction = async () => {
    if (!dialog) return
    if (dialog.type === 'switch') {
      switchTo(dialog)
      setDialog(null)
      return
    }
    if (dialog.type === 'reload') {
      resetMessages()
      setPreview(null)
      setDialog(null)
      await loadDocument(docKey)
      return
    }
    setBusy(dialog.type)
    try {
      if (dialog.type === 'discard') {
        await discardWebsiteDraft(request, docKey, { expectedRevision: doc.draft_revision })
        setNotice('Draft discarded. The form now shows the published content.')
      } else if (dialog.type === 'restore') {
        await restoreWebsiteVersion(request, docKey, {
          expectedRevision: doc.draft_revision,
          versionId: dialog.version.version_id,
        })
        setNotice('Version restored as the new draft. Preview and publish it to put it on the website.')
      } else if (dialog.type === 'publish') {
        await publishWebsiteDocument(request, docKey, { previewToken: preview.token })
        setNotice(`${partTitle} published. The public website shows it within about a minute.`)
      }
      setDialog(null)
      setPreview(null)
      await loadDocument(docKey)
    } catch (error) {
      const described = handleFailure(error, { change: true })
      setDialog(null)
      if (described.kind === 'conflict' || described.kind === 'expired') setPreview(null)
    } finally {
      setBusy('')
    }
  }

  const askReload = () => {
    if (isDirty) {
      setDialog({ type: 'reload' })
    } else {
      resetMessages()
      setPreview(null)
      loadDocument(docKey)
    }
  }

  const viewVersion = async (version) => {
    setVersionsError('')
    try {
      setViewedVersion(await loadWebsiteVersion(request, version.version_id))
    } catch (error) {
      setVersionsError(error.message || 'Unable to load that version.')
    }
  }

  const header = (
    <PageHeader
      actions={<Suspense fallback={null}><WebsiteQrButton /></Suspense>}
      crumb="Administration"
      description="Choose a section of the website and the part you want to change; a picture beside the form shows how it looks while you type. Changes go live only after an administrator previews and publishes them."
      title="Website content"
    />
  )

  if (accessError) {
    return (
      <AdminLayout>
        {header}
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{accessError}</span>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={loadAccess} type="button">Try again</button>
        </div>
      </AdminLayout>
    )
  }

  if (!access) {
    return (
      <AdminLayout>
        {header}
        <p className="adm-empty" role="status">Checking website access…</p>
      </AdminLayout>
    )
  }

  if (!access.enabled || !access.canEdit) {
    return (
      <AdminLayout>
        {header}
        <p className="adm-notice">
          <Icon name="info" />
          <span>
            {!access.enabled
              ? <><b>Website management is not switched on yet.</b> The public website shows its built-in content.</>
              : <><b>No website access.</b> Ask an administrator to give you website access in Staff Management.</>}
          </span>
        </p>
        <p className="adm-foot">Braunwork Builders Corporation · Admin workspace</p>
      </AdminLayout>
    )
  }

  const summary = summaries.find((item) => item.doc_key === docKey)
  const photosSummary = summaries.find((item) => item.doc_key === 'photos')
  const sectionHasPhotos = Boolean(websiteSectionPhotoFields[section] && photosSummary)
  const draftDiffers = doc?.draft_differs === true
  // For the photos part: which sections have unpublished photo changes.
  const photoSectionsChanged = shownKey === 'photos' && published?.photos
    ? changedPhotoSections(doc.draft_content, published.photos)
    : []
  // For the Overview: the same, from the saved photo draft.
  const overviewPhotoChanges = photosDraft && published?.photos ? changedPhotoSections(photosDraft, published.photos) : []
  const sectionNames = (keys) => keys.map((key) => websiteDocuments[key].title).join(', ')
  const isTextPart = Boolean(shownKey) && !isPhotosPart
  const errorBlocks = isTextPart
    ? [...new Set(Object.keys(formErrors).map((path) => blockOfField(section, path)).filter(Boolean))]
      .map((key) => blocks.find((block) => block.key === key)?.title)
    : []
  const tab = (key, title, tag = null) => (
    <button
      aria-selected={key === section}
      className={`adm-w-tab ${key === section ? 'is-active' : ''}`}
      key={key}
      onClick={() => goTo(key, ['overview', 'projects'].includes(key) ? null : key)}
      role="tab"
      type="button"
    >
      {title}
      {tag}
    </button>
  )

  // One field of the text part, with the photos of a list beside its entries.
  const textField = (field) => {
    const pairedWith = pairedPhotoField(section, field.key)
    return (
      <FormField
        docKey={docKey}
        errors={formErrors}
        field={field}
        isChanged={changed.includes(field.key)}
        key={field.key}
        onChange={(value) => setForm((current) => ({ ...current, [field.key]: value }))}
        path={field.key}
        photoFor={pairedWith && photosDraft
          ? (index) => <ItemPhoto fieldKey={pairedWith} index={index} onChangePhoto={changePhoto} photos={photosDraft} />
          : null}
        value={form[field.key]}
      />
    )
  }

  // A note on what visitors do and do not see of a part, where it matters.
  const blockNote = (block) => {
    if (section === 'home' && block.key === 'slides' && photosDraft) {
      return hasVideo(photosDraft)
        ? 'A background video is set (in “Hero — top of the page”), so visitors do not see these photos or their captions. They appear only if the video cannot play.'
        : 'Visitors page through these four photos at the top of the website, one at a time.'
    }
    if (section === 'about' && block.key === 'values' && form?.core_values?.length > 0) {
      return 'The website shows the core values with two texts each. The simple form, used only while that list is empty, is hidden.'
    }
    return null
  }

  // The text part: the section's parts, one open at a time (a section with
  // one part shows it directly).
  const textBlocks = () => blocks.map((block) => {
    const single = blocks.length === 1
    const open = single || block.key === activeBlock
    const inBlock = (path) => block.fields.includes(path.split('.')[0])
    const changedIn = changed.some(inBlock)
    const errorsIn = Object.keys(formErrors).some(inBlock)
    const note = blockNote(block)
    const head = (
      <>
        <span className="t">{block.title}</span>
        <span className="w">{block.where}</span>
        {(changedIn || errorsIn) && (
          <span className="s">
            {changedIn && <span className="adm-tag is-admin">Changed</span>}
            {errorsIn && <span className="adm-tag is-warn">Needs correcting</span>}
          </span>
        )}
      </>
    )
    return (
      <section className={`adm-w-block ${open ? 'is-open' : ''}`} id={`website-block-${block.key}`} key={block.key}>
        {single ? (
          <div className="adm-w-block-h is-static">{head}</div>
        ) : (
          <h3 className="adm-w-block-title">
            <button
              aria-controls={`website-block-${block.key}-body`}
              aria-expanded={open}
              className="adm-w-block-h"
              onClick={() => setOpenBlock(open ? '' : block.key)}
              type="button"
            >
              {head}
              <Icon name="chevronDown" />
            </button>
          </h3>
        )}
        {open && (
          <div className="adm-w-block-b" id={`website-block-${block.key}-body`}>
            {note && <p className="adm-notice"><Icon name="info" /><span>{note}</span></p>}
            <PhotoStrip block={block} onChangePhoto={changePhoto} photos={photosDraft} section={section} />
            {shownFields.filter((field) => block.fields.includes(field.key)).map(textField)}
          </div>
        )}
      </section>
    )
  })

  // The photos part: the section's photos, grouped by the part they belong to.
  const photoGroups = () => blocks.filter((block) => block.photos?.length).map((block) => (
    <section className="adm-w-group" id={`website-group-${block.key}`} key={block.key}>
      <h3 className="adm-w-group-h">{block.title}<small>{block.where}</small></h3>
      {block.photos.map((photo) => {
        const field = shownFields.find((item) => item.key === photo.field)
        if (!field) return null
        const onChange = (value) => setForm((current) => ({ ...current, [field.key]: value }))
        return photo.spots ? (
          <ListEditor
            docKey={docKey}
            errors={formErrors}
            field={field}
            indexes={photo.spots}
            items={form[field.key]}
            key={`${field.key}-${photo.spots.join('-')}`}
            onChange={onChange}
            path={field.key}
          />
        ) : (
          <FormField
            docKey={docKey}
            errors={formErrors}
            field={field}
            isChanged={changed.includes(field.key)}
            key={field.key}
            onChange={onChange}
            path={field.key}
            value={form[field.key]}
          />
        )
      })}
    </section>
  ))

  return (
    <AdminPhotosContext.Provider value={adminPhotos}>
    <AdminLayout>
      {header}

      <div aria-label="Website sections" className="adm-w-tabs" role="tablist">
        {tab('overview', 'Overview')}
        {websiteOverviewOrder.map((key) => {
          if (key === 'projects') return tab('projects', 'Projects')
          const item = summaries.find((entry) => entry.doc_key === key)
          if (!item) return null
          return tab(key, websiteDocuments[key].title, item.draft_differs ? <span className="adm-tag is-plan">Unpublished draft</span> : null)
        })}
      </div>

      {sectionHasPhotos && (
        <div aria-label={`Parts of ${sectionTitle}`} className="adm-w-parts" role="group">
          <button
            aria-pressed={!isPhotosPart}
            className={`adm-w-part ${isPhotosPart ? '' : 'is-active'}`}
            onClick={() => goTo(section, section)}
            type="button"
          >
            Text
          </button>
          <button
            aria-pressed={isPhotosPart}
            className={`adm-w-part ${isPhotosPart ? 'is-active' : ''}`}
            onClick={() => goTo(section, 'photos')}
            type="button"
          >
            {photosPartLabel(section)}
            {photosSummary.draft_differs && <span className="adm-tag is-plan">Unpublished changes</span>}
          </button>
        </div>
      )}

      {notice && <p className="adm-alert is-success" role="status">{notice}</p>}
      {actionError && (
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{actionError.message}</span>
          {['conflict', 'unknown'].includes(actionError.kind) && (
            <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={askReload} type="button">
              Reload latest
            </button>
          )}
        </div>
      )}
      {loadError && (
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{loadError}</span>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => (docKey ? loadDocument(docKey) : loadOverview())} type="button">
            Try again
          </button>
        </div>
      )}
      {((docKey && isLoadingDoc && !shownKey) || (section === 'overview' && summaries.length === 0 && !loadError)) && (
        <p className="adm-empty" role="status">Loading {partTitle || 'the website sections'}…</p>
      )}

      {section === 'overview' && summaries.length > 0 && (
        <WebsiteOverview
          onOpen={(key, block) => goTo(key, key === 'projects' ? null : key, { block })}
          photoChanges={overviewPhotoChanges}
          summaries={summaries}
        />
      )}
      {section === 'projects' && <WebsiteProjectsInfo />}

      {shownKey && form && (
        <div className={`adm-w-grid ${preview ? 'is-single' : ''}`}>
          <section aria-labelledby="website-form-heading" className="adm-card adm-w-card">
            <div className="adm-card-h">
              <h2 id="website-form-heading">{partTitle}</h2>
              <span className={`adm-badge ${draftDiffers ? 'is-admin' : 'is-active'}`}>
                {draftDiffers ? 'Draft differs from the website' : 'Matches the website'}
              </span>
            </div>
            <p className="adm-help adm-w-pad">
              {isPhotosPart ? definition.description : websiteSectionGuide[section]?.where ?? definition.description}
              {' '}
              <button className="adm-link" onClick={() => goTo('overview', null)} type="button">Back to the overview</button>
            </p>
            {isPhotosPart && (
              <p className="adm-help adm-w-pad">
                Upload only photos Braunwork is allowed to use. JPEG, PNG or WebP, up to 15 MB, at least 300 pixels on
                the shorter side. Location and camera details are removed from every photo before it is stored.
              </p>
            )}
            {isPhotosPart && section === 'home' && (
              <p className="adm-help adm-w-pad">
                Video: MP4 or MOV, a short clip of up to 45 seconds and 60 MB, at least 640 pixels wide. It is stored
                without sound and without location or camera details. Upload only a video Braunwork is allowed to
                show, with the agreement of the people in it.
              </p>
            )}
            {isPhotosPart && (
              <p className="adm-help adm-w-pad">
                The photos of all sections are saved, previewed and published together.
                {photoSectionsChanged.length > 0 && ` Unpublished photo changes: ${sectionNames(photoSectionsChanged)}.`}
              </p>
            )}

            <form className="adm-w-form" noValidate onSubmit={handleSave}>
              <fieldset disabled={Boolean(preview) || Boolean(busy)}>
                {isPhotosPart ? photoGroups() : textBlocks()}
                {Object.keys(formErrors).length > 0 && isDirty && (
                  <p className="adm-w-err" role="status">
                    {Object.keys(formErrors).length === 1 ? 'One value needs' : `${Object.keys(formErrors).length} values need`} correcting before you can save.
                    {errorBlocks.length > 0 && ` See: ${errorBlocks.join(', ')}.`}
                  </p>
                )}
                <div className="adm-w-actions">
                  <button className="adm-btn adm-btn-bronze" disabled={!canSave} type="submit">
                    {busy === 'save' ? 'Saving…' : 'Save draft'}
                  </button>
                  <button
                    className="adm-btn adm-btn-soft"
                    disabled={!isDirty}
                    onClick={() => setForm(contentToForm(docKey, doc.draft_content))}
                    type="button"
                  >
                    Undo edits
                  </button>
                  <button
                    className="adm-btn adm-btn-soft"
                    disabled={!draftDiffers || isDirty}
                    onClick={() => setDialog({ type: 'discard' })}
                    type="button"
                  >
                    Discard draft
                  </button>
                </div>
              </fieldset>
            </form>

            {isAdmin && (
              <div className="adm-w-publish adm-w-pad">
                <h3>Preview and publish</h3>
                {!preview ? (
                  <>
                    <p className="adm-help">
                      {draftDiffers
                        ? 'Open a preview of the saved draft. Publishing is possible only from a preview.'
                        : 'The saved draft matches the website. Save a change first.'}
                      {isDirty && ' Save or undo your edits first.'}
                    </p>
                    <button
                      className="adm-btn adm-btn-dark"
                      disabled={!draftDiffers || isDirty || Boolean(busy)}
                      onClick={handleOpenPreview}
                      type="button"
                    >
                      <Icon name="globe" />
                      {busy === 'preview' ? 'Opening preview…' : 'Preview draft'}
                    </button>
                  </>
                ) : (
                  <>
                    <p className="adm-help">
                      Preview open until {formatInquiryDateTime(preview.expiresAt)}. The form is locked while the preview is open.
                    </p>
                    <div className="adm-w-actions">
                      <button
                        className="adm-btn adm-btn-bronze"
                        disabled={Boolean(busy)}
                        onClick={() => setDialog({ type: 'publish' })}
                        type="button"
                      >
                        Publish to website
                      </button>
                      <button className="adm-btn adm-btn-soft" disabled={Boolean(busy)} onClick={() => setPreview(null)} type="button">
                        Close preview
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            {!isAdmin && (
              <p className="adm-help adm-w-pad">An administrator previews and publishes drafts.</p>
            )}
          </section>

          {!preview && liveContent && liveContent[shownKey] && (
            <section aria-labelledby="website-live-heading" className="adm-card adm-w-live">
              <div className="adm-card-h">
                <h2 id="website-live-heading">How it looks</h2>
                <span className="adm-tag is-sample">Not saved · not public</span>
              </div>
              <p className="adm-help adm-w-pad">
                {isTextPart && activeBlockInfo && blocks.length > 1
                  ? `The ${sectionTitle} section with your edits. The outlined area is “${activeBlockInfo.title}”.`
                  : `The ${sectionTitle} section with your edits.`}
                {' '}Only this page shows it: save the draft to keep it.
              </p>
              <LiveView
                content={liveContent}
                focusKey={`${section}-${isPhotosPart ? 'photos' : activeBlock}`}
                highlight={isTextPart ? activeBlockInfo?.highlight ?? null : null}
                section={section}
              />
            </section>
          )}
        </div>
      )}

      {preview && (
        <section aria-label="Preview of the public website" className="adm-card adm-w-preview-card">
          <div className="adm-card-h">
            <h2>Preview · {partTitle}</h2>
            <span className="adm-tag is-sample">Preview · not published</span>
          </div>
          {preview.alsoSections.length > 0 && (
            <p className="adm-help adm-w-pad">
              Publishing also puts the unpublished photo changes of {sectionNames(preview.alsoSections)} on the website
              (photos are published together). Open those tabs to look at them first.
            </p>
          )}
          <PublicPreview content={preview.content} section={preview.section} />
          <PreviewList content={preview.content} docKey={preview.docKey} />
        </section>
      )}

      {shownKey && form && (
        <section aria-labelledby="website-history-heading" className="adm-card adm-w-card adm-w-history-card">
          <div className="adm-card-h">
            <h2 id="website-history-heading">{isPhotosPart ? 'Version history · photos of all sections' : 'Version history'}</h2>
            {summary && <small>Published {summary.published_generation} {summary.published_generation === 1 ? 'time' : 'times'}</small>}
          </div>
          {versionsError && <p className="adm-alert is-error adm-w-pad" role="alert">{versionsError}</p>}
          <ul className="adm-w-history">
            {versions.map((version) => (
              <li key={version.version_id}>
                <div className="r1">
                  <b>{versionSourceLabel(version.source)}</b>
                  {version.is_published && <span className="adm-badge is-active">On website</span>}
                  {version.is_draft && <span className="adm-badge is-admin">Current draft</span>}
                </div>
                <small>
                  {formatInquiryDateTime(version.created_at)} · {versionCreatorText(version)}
                </small>
                {Array.isArray(version.changed_fields) && version.changed_fields.length > 0 && (
                  <small>Changed: {version.changed_fields.map((key) => fieldLabel(docKey, key)).join(', ')}</small>
                )}
                <div className="adm-w-actions">
                  <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => viewVersion(version)} type="button">
                    View
                  </button>
                  {isAdmin && !version.is_draft && (
                    <button
                      className="adm-btn adm-btn-soft adm-btn-sm"
                      disabled={Boolean(busy) || Boolean(preview) || isDirty}
                      onClick={() => setDialog({ type: 'restore', version })}
                      type="button"
                    >
                      Restore as draft
                    </button>
                  )}
                </div>
                {viewedVersion?.version_id === version.version_id && (
                  <dl className="adm-kv adm-w-view">
                    {websiteDocuments[docKey].fields.map((field) => (
                      <div key={field.key}>
                        <dt>{field.label}</dt>
                        <dd>{summarizeWebsiteValue(field, viewedVersion.content?.[field.key])}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            ))}
          </ul>
          {hasMoreVersions && (
            <div className="adm-w-pad">
              <button
                className="adm-btn adm-btn-soft adm-btn-sm"
                onClick={() => loadVersionsPage(docKey, versions[versions.length - 1]?.version_id)}
                type="button"
              >
                Show older versions
              </button>
            </div>
          )}
        </section>
      )}

      <ConfirmationDialog
        confirmLabel={{
          discard: 'Discard draft',
          restore: 'Restore as draft',
          publish: 'Publish now',
          switch: 'Leave without saving',
          reload: 'Reload and lose edits',
        }[dialog?.type] ?? 'Confirm'}
        description={{
          discard: isPhotosPart
            ? 'The photo draft of every section goes back to the photos that are on the website now.'
            : `The ${partTitle} draft goes back to the content that is on the website now.`,
          restore: isPhotosPart
            ? 'The photos of every section, as they were in this version, become the new draft. The website does not change until an admin publishes.'
            : 'This version becomes the new draft. The website does not change until an admin publishes.',
          publish: `The previewed ${partTitle} content will replace what is on the public website.`,
          switch: 'You have unsaved edits or an open preview.',
          reload: 'You have unsaved edits in the form.',
        }[dialog?.type] ?? ''}
        isProcessing={['discard', 'restore', 'publish'].includes(busy)}
        onCancel={() => setDialog(null)}
        onConfirm={runDialogAction}
        open={Boolean(dialog)}
        processingLabel="Working…"
        title={{
          discard: 'Discard the draft?',
          restore: 'Restore this version?',
          publish: 'Publish to the website?',
          switch: 'Leave this section?',
          reload: 'Reload the latest version?',
        }[dialog?.type] ?? ''}
        warning={dialog?.type === 'publish'
          ? `Visitors see the new content as soon as you publish.${preview?.alsoSections.length > 0
            ? ` This also publishes the unpublished photo changes of ${sectionNames(preview.alsoSections)}.`
            : ''}`
          : dialog?.type === 'restore'
            ? `Version from ${formatInquiryDateTime(dialog.version.created_at)} (${versionCreatorText(dialog.version)}).`
            : dialog?.type === 'discard'
              ? 'The discarded draft stays in the version history, so an administrator can restore it later.'
              : 'Your unsaved edits will be lost.'}
      />
      <p className="adm-foot">Braunwork Builders Corporation · Admin workspace</p>
    </AdminLayout>
    </AdminPhotosContext.Provider>
  )
}

export default WebsiteManagement
