import { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import { usePortfolio } from '../components/usePortfolio.js'
import { completePageContent, loadSiteContent } from '../data/siteContent.js'
import { portfolioPhotoUrl } from '../data/portfolio.js'
import { featuredJourneyProject, journeyStageText } from '../site/journey.js'
import { useAuth } from '../auth/useAuth.js'
import AdminLayout from './AdminLayout.jsx'
import { PageHeader } from './AdminUi.jsx'
import { formatInquiryDateTime } from './inquiryList.js'
import {
  changedPhotoSections,
  changedWebsiteFields,
  contentToForm,
  contentSizeProblem,
  contentToSave,
  laterFieldsRefusal,
  describeWebsiteError,
  fieldLabel,
  formToContent,
  isVideoField,
  itemToForm,
  listItemName,
  morePhotosFieldOf,
  placeField,
  summarizeWebsiteValue,
  validateWebsiteForm,
  versionCreatorText,
  versionSourceLabel,
  websiteDocuments,
  websiteSectionPhotoFields,
  websiteSectionTabs,
  withFormValue,
} from './websiteManagement.js'
import {
  blockOfField,
  blockOfSpot,
  blockSpots,
  clipHighlight,
  clipsBlock,
  entryHighlight,
  entryMoreField,
  entrySnippet,
  entryTitle,
  fieldNotes,
  galleryBlock,
  overviewFocus,
  pairedPhotoField,
  sameContent,
  sectionBlocks,
  sectionPhotoCounts,
  spotHighlight,
  spotLimitsOf,
  textRole,
  websiteOverviewOrder,
  websiteProjectFedTabs,
  yearsBlock,
} from './websiteSections.js'
import { AdminPhotosContext, hasSamplePhoto, layoutSpot, useAdminPhotos } from './websiteMedia.js'
import { ClipPicture, FieldEditor, GalleryPicture, LiveView, MorePhotosEditor, PhotoEditor, PublicPreview, ReviewVideosEditor, SpotPicture, SpotTag, VideoEditor, YearRecapsEditor } from './WebsiteVisual.jsx'
import {
  discardWebsiteDraft,
  loadWebsiteAccess,
  loadWebsiteDocument,
  loadWebsiteDocuments,
  loadWebsiteVersion,
  loadWebsiteVersions,
  openWebsitePreview,
  publishWebsiteDocument,
  restoreWebsiteVersion,
  saveWebsiteDraft,
} from './websiteManagementApi.js'

const historyPageSize = 20

// One highlight of the first screen (W5): a published project or a service
// tile, chosen from what the website has. A choice that is no longer on
// the website stays visible as such; the website skips it.
const highlightValue = (entry) => (entry?.ref ? `${entry.kind}:${entry.ref}` : '')
function highlightName(entry, projects, tiles) {
  if (!entry?.ref) return ''
  if (entry.kind === 'project') return projects?.find((project) => project.slug === entry.ref)?.title ?? ''
  return tiles?.[Number(entry.ref) - 1]?.title ?? ''
}

function HighlightPicker({ id, entry, error, others, projects, tiles, onChange }) {
  const value = highlightValue(entry)
  const name = highlightName(entry, projects, tiles)
  const taken = new Set(others.map(highlightValue))
  const choose = (next) => {
    const at = next.indexOf(':')
    onChange(at > 0 ? { kind: next.slice(0, at), ref: next.slice(at + 1) } : { kind: 'project', ref: '' })
  }
  const projectList = Array.isArray(projects) ? projects : []
  return (
    <div className={`adm-wv-field ${error ? 'has-error' : ''}`}>
      <div className="adm-wv-label"><label htmlFor={id}>Show</label></div>
      <select aria-describedby={`${id}-note`} aria-invalid={Boolean(error)} className="adm-select" id={id} onChange={(event) => choose(event.target.value)} value={value}>
        <option value="">Choose a project or a service…</option>
        {value && !name && <option value={value}>{entry.kind === 'project' ? 'A project' : 'A service tile'} that is no longer on the website</option>}
        <optgroup label={projects === undefined ? 'Published projects (loading…)' : 'Published projects'}>
          {projectList.map((project) => (
            <option disabled={taken.has(`project:${project.slug}`)} key={project.slug} value={`project:${project.slug}`}>{project.title}</option>
          ))}
        </optgroup>
        <optgroup label="Service tiles">
          {(tiles ?? []).map((tile, index) => tile?.title && (
            <option disabled={taken.has(`service:${index + 1}`)} key={index} value={`service:${index + 1}`}>{tile.title}</option>
          ))}
        </optgroup>
      </select>
      <p className={error ? 'adm-w-err' : 'adm-wv-note'} id={`${id}-note`}>
        {error || (value && !name
          ? 'Not on the website now: the website skips it and fills the place itself. Choose another or remove it.'
          : 'Only what the website has: published projects and the service tiles. A project appears here once it is published.')}
      </p>
    </div>
  )
}

// The QR code button brings its own library, loaded only with this page so
// visitors of the public website never download it.
const WebsiteQrButton = lazy(() => import('./WebsiteQrCode.jsx'))

const photoFieldOf = (key) => websiteDocuments.photos.fields.find((field) => field.key === key)
const fieldOf = (docKey, key) => websiteDocuments[docKey]?.fields.find((field) => field.key === key)
const hasVideo = (photos) => Boolean(photos?.home_video?.[0]?.video)
const sectionTitleOf = (key) => websiteDocuments[key]?.title ?? ''
const sectionNames = (keys) => keys.map(sectionTitleOf).join(', ')

// What a visitor cannot see at once in a preview: they page through the
// reviews and the large Home photos one at a time.
function PreviewList({ docKey, content }) {
  let title
  let entries
  if (docKey === 'reviews') {
    const shown = content.reviews.reviews.filter((item) => !item.hidden)
    title = `Visitors page through ${shown.length === 1 ? 'this 1 review' : `these ${shown.length} reviews`}`
    entries = shown.map((item) => ({ lead: item.author, text: item.quote }))
  } else if (docKey === 'home') {
    title = hasVideo(content.photos) ? 'Large photo captions (shown only if the video cannot play)' : 'Large photo captions'
    entries = content.home.slides.map((item, index) => ({ lead: `${index + 1}`, text: item.caption }))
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

// A loaded document, with its stored draft kept as the database holds it
// and the draft completed with fields that were added later.
const prepare = (key, detail) => ({
  ...detail,
  stored_draft: detail.draft_content,
  draft_content: completePageContent(key, detail.draft_content),
})

function StatusChip({ changed }) {
  return changed
    ? <span className="adm-wv-chip is-draft">Draft changes</span>
    : <span className="adm-wv-chip is-live">Published</span>
}

// The Overview: one card per section, drawn from what is on the website.
function OverviewCard({ section, content, summary, photos, savedPhotos, onOpen }) {
  const photoChanged = savedPhotos && photos ? changedPhotoSections(savedPhotos, photos).includes(section) : false
  const changed = summary.draft_differs === true || photoChanged
  const counts = sectionPhotoCounts(section, photos, hasSamplePhoto, spotLimitsOf(content))
  const title = sectionTitleOf(section)
  const needs = counts.sample + counts.empty
  return (
    <li className="adm-wv-card">
      <span className="adm-wv-card-pic">
        {content && <LiveView content={content} cover={176} section={section} zoom={overviewFocus[section]} />}
      </span>
        <span className="adm-wv-card-b">
          <span className="adm-wv-card-t">{title}</span>
          <StatusChip changed={changed} />
        </span>
        <span className="adm-wv-card-m">
          {counts.video && <span><Icon name="play" />Video</span>}
          {counts.photos > 0 && <span>{counts.photos === 1 ? '1 photo' : `${counts.photos} photos`}</span>}
          {needs > 0 && (
            <span className="is-attn">
              {[counts.sample && `${counts.sample} sample`, counts.empty && `${counts.empty} empty`].filter(Boolean).join(' · ')}
            </span>
          )}
      </span>
      <button aria-label={`Open ${title}`} className="adm-wv-card-btn" onClick={() => onOpen(section)} type="button" />
    </li>
  )
}

function ProjectsCard({ onOpen }) {
  const projects = usePortfolio()
  const shown = Array.isArray(projects) ? projects : []
  const cover = shown[0] ? portfolioPhotoUrl(shown[0].cover_photo_id) : ''
  return (
    <li className="adm-wv-card">
        <span className="adm-wv-card-pic adm-wv-proj">
          {cover ? <img alt="" src={cover} /> : <span className="adm-wv-none"><Icon name="project" /></span>}
          {shown[0] && <span className="adm-wv-proj-name">{shown[0].title}</span>}
        </span>
        <span className="adm-wv-card-b">
          <span className="adm-wv-card-t">Projects</span>
          <span className="adm-wv-chip is-plain">
            {projects === undefined ? '…' : projects === null ? 'Off' : `${shown.length} on the website`}
          </span>
        </span>
        <span className="adm-wv-card-m"><span>Edited in Project Management</span></span>
      <button aria-label="Open Projects" className="adm-wv-card-btn" onClick={onOpen} type="button" />
    </li>
  )
}

// The Build Journey on the Overview: what the home page shows now.
function JourneyCard({ onOpen }) {
  const projects = usePortfolio()
  const featured = featuredJourneyProject(projects)
  const picture = featured ? portfolioPhotoUrl(featured.journey.turnover) : ''
  return (
    <li className="adm-wv-card">
        <span className="adm-wv-card-pic adm-wv-proj">
          {picture ? <img alt="" src={picture} /> : <span className="adm-wv-none"><Icon name="project" /></span>}
          {featured && <span className="adm-wv-proj-name">{featured.title}</span>}
        </span>
        <span className="adm-wv-card-b">
          <span className="adm-wv-card-t">Build Journey</span>
          <span className="adm-wv-chip is-plain">
            {projects === undefined ? '…' : featured ? 'From a project' : 'Sample images'}
          </span>
        </span>
        <span className="adm-wv-card-m"><span>Set per project in Project Management</span></span>
      <button aria-label="Open Build Journey" className="adm-wv-card-btn" onClick={onOpen} type="button" />
    </li>
  )
}

// The Build Journey of the website is fed by Project Management too: each
// project has its own, on its "Website · public" tab. This tab says what
// the home page shows now and leads there.
function WebsiteJourneyInfo() {
  const projects = usePortfolio()
  const shown = Array.isArray(projects) ? projects : []
  const featured = featuredJourneyProject(projects)
  return (
    <section aria-labelledby="website-journey-heading" className="adm-card adm-w-projects adm-w-journey">
      <div className="adm-card-h">
        <h2 id="website-journey-heading">Build Journey on the website</h2>
      </div>
      <div className="adm-w-pad">
        <div className="adm-wj-now" data-journey-source={featured ? 'project' : 'samples'}>
          <b>On the home page now</b>
          {projects === undefined ? (
            <p className="adm-help" role="status">Loading…</p>
          ) : featured ? (
            <>
              <p className="adm-help">
                The Build Journey of “{featured.title}”, the newest published project that has it switched on
                with all three stages.
              </p>
              <ul className="adm-wj-stages">
                {Object.keys(journeyStageText).map((key) => (
                  <li key={key}>
                    <img alt="" src={portfolioPhotoUrl(featured.journey[key])} />
                    <span>{journeyStageText[key].title}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="adm-help">
              Sample images, labelled as samples. They stay until a published project has its Build Journey
              switched on with all three stages.
            </p>
          )}
        </div>
        {shown.length > 0 && (
          <ul className="adm-wv-projlist adm-wj-list">
            {shown.map((project) => (
              <li key={project.slug}>
                <img alt="" src={portfolioPhotoUrl(project.cover_photo_id)} />
                <b>{project.title}</b>
                <span className={`adm-tag ${project.journey ? 'is-admin' : 'is-plan'}`}>
                  {project.journey ? 'Build Journey on' : 'No Build Journey shown'}
                </span>
              </li>
            ))}
          </ul>
        )}
        <ol className="adm-wj-steps">
          <li>Open Project Management and the project.</li>
          <li>Go to its “Website · public” tab and find the “Build Journey” card.</li>
          <li>Upload a photo for Bare shell, Build-out and Turnover (Before / After is optional) and add a description to each if you like.</li>
          <li>Switch “Show the Build Journey on this project’s page” on, save the draft, and publish.</li>
        </ol>
        <Link className="adm-btn adm-btn-dark" to="/admin/projects">
          <Icon name="arrow" />
          Open Project Management
        </Link>
      </div>
    </section>
  )
}

// The Projects section of the website is fed by Project Management.
function WebsiteProjectsInfo() {
  const projects = usePortfolio()
  const shown = Array.isArray(projects) ? projects : []
  return (
    <section aria-labelledby="website-projects-heading" className="adm-card adm-w-projects">
      <div className="adm-card-h">
        <h2 id="website-projects-heading">Projects on the website</h2>
      </div>
      <div className="adm-w-pad">
        {shown.length > 0 && (
          <ul className="adm-wv-projlist">
            {shown.map((project) => (
              <li key={project.slug}>
                <img alt="" src={portfolioPhotoUrl(project.cover_photo_id)} />
                <b>{project.title}</b>
              </li>
            ))}
          </ul>
        )}
        <dl className="adm-kv adm-w-sides">
          <div>
            <dt>Project · internal</dt>
            <dd>For staff only. Never shown on the website.</dd>
          </div>
          <div>
            <dt>Website · public</dt>
            <dd>What visitors see, after an administrator publishes it.</dd>
          </div>
        </dl>
        <Link className="adm-btn adm-btn-dark" to="/admin/projects">
          <Icon name="arrow" />
          Open Project Management
        </Link>
      </div>
    </section>
  )
}

function WebsiteManagement() {
  const { request } = useAuth()
  const [access, setAccess] = useState(null)
  const [accessError, setAccessError] = useState('')
  const [summaries, setSummaries] = useState([])
  // What is on the website now, and the saved photo draft.
  const [published, setPublished] = useState(null)
  const [savedPhotos, setSavedPhotos] = useState(null)
  // 'overview', 'projects', 'journey' or a section of the website.
  const [section, setSection] = useState('overview')
  // The item open in a section: null (the whole section), { kind: 'text',
  // block }, { kind: 'entry', field, index }, { kind: 'spot', field, index }
  // { kind: 'clips', field } (the video reviews of a part), { kind:
  // 'gallery', field } (the pictures of the team event) or { kind: 'years',
  // field } (the years of the Year in review).
  const [item, setItem] = useState(null)
  // 'publish' or 'history' over the section, or null.
  const [panel, setPanel] = useState(null)
  // The documents of the open section: its own text and, for a section with
  // photos, the Photos document (all photo spots are stored together).
  const [docs, setDocs] = useState({})
  const [forms, setForms] = useState({})
  const [isLoading, setIsLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  // The result of the last save, per document.
  const [saveResults, setSaveResults] = useState({})
  // Documents whose last change has an unknown result or a conflict: they
  // are reloaded before they can be saved again.
  const [mustReload, setMustReload] = useState([])
  const [hover, setHover] = useState(null)
  const [mobilePane, setMobilePane] = useState('edit')
  // The published projects, for the highlights of the first screen.
  const publishedProjects = usePortfolio()
  const [history, setHistory] = useState({ key: null, versions: [], hasMore: false, error: '', viewed: null })
  const [preview, setPreview] = useState(null)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState(null)
  const [busy, setBusy] = useState('')
  const [dialog, setDialog] = useState(null)
  const loadSequence = useRef(0)
  const sectionRef = useRef(section)
  const adminPhotos = useAdminPhotos(request)

  const isAdmin = access?.isAdmin === true
  const isSection = websiteSectionTabs.includes(section)
  const title = sectionTitleOf(section)
  useEffect(() => { sectionRef.current = section }, [section])

  const loadAccess = useCallback(async () => {
    setAccessError('')
    try {
      setAccess(await loadWebsiteAccess(request))
    } catch (error) {
      setAccessError(error.message || 'Unable to check website access.')
    }
  }, [request])

  useEffect(() => {
    const timer = setTimeout(loadAccess, 0)
    return () => clearTimeout(timer)
  }, [loadAccess])

  // The Overview: which sections exist, what is on the website now, and
  // the saved photo draft. A database that only has Contact and Footer
  // shows only those two.
  const loadOverview = useCallback(async () => {
    const sequence = ++loadSequence.current
    setLoadError('')
    try {
      const list = await loadWebsiteDocuments(request)
      if (!websiteSectionTabs.some((key) => list.some((entry) => entry.doc_key === key))) {
        if (sequence === loadSequence.current) setLoadError('No website sections are available.')
        return
      }
      const [photosDetail, onWebsite] = await Promise.all([
        list.some((entry) => entry.doc_key === 'photos') ? loadWebsiteDocument(request, 'photos').catch(() => null) : null,
        loadSiteContent(),
      ])
      if (sequence !== loadSequence.current) return
      setSummaries(list)
      setPublished(onWebsite)
      setSavedPhotos(photosDetail ? completePageContent('photos', photosDetail.draft_content) : null)
    } catch (error) {
      if (sequence === loadSequence.current) setLoadError(error.message || 'Unable to load the website content.')
    }
  }, [request])

  // A section: its text, its photos (if any) and what is on the website.
  const loadSection = useCallback(async (key) => {
    const sequence = ++loadSequence.current
    setIsLoading(true)
    setLoadError('')
    try {
      const list = await loadWebsiteDocuments(request)
      const keys = [key, ...(websiteSectionPhotoFields[key] && list.some((entry) => entry.doc_key === 'photos') ? ['photos'] : [])]
      const [details, onWebsite] = await Promise.all([
        Promise.all(keys.map((docKey) => loadWebsiteDocument(request, docKey))),
        loadSiteContent(),
      ])
      if (sequence !== loadSequence.current) return
      const loaded = Object.fromEntries(keys.map((docKey, index) => [docKey, prepare(docKey, details[index])]))
      setSummaries(list)
      setPublished(onWebsite)
      setDocs(loaded)
      setForms(Object.fromEntries(keys.map((docKey) => [docKey, contentToForm(docKey, loaded[docKey].draft_content)])))
      if (loaded.photos) setSavedPhotos(loaded.photos.draft_content)
      setMustReload([])
    } catch (error) {
      if (sequence !== loadSequence.current) return
      setDocs({})
      setForms({})
      setLoadError(error.message || 'Unable to load the website content.')
    } finally {
      if (sequence === loadSequence.current) setIsLoading(false)
    }
  }, [request])

  // One document of the open section again (after a save, or to check the
  // result of a change); the other document's edits stay.
  const reloadDoc = useCallback(async (key) => {
    const forSection = sectionRef.current
    const [list, detail, onWebsite] = await Promise.all([
      loadWebsiteDocuments(request),
      loadWebsiteDocument(request, key),
      loadSiteContent(),
    ])
    if (sectionRef.current !== forSection) return
    const prepared = prepare(key, detail)
    setSummaries(list)
    setPublished(onWebsite)
    setDocs((current) => ({ ...current, [key]: prepared }))
    setForms((current) => ({ ...current, [key]: contentToForm(key, prepared.draft_content) }))
    if (key === 'photos') setSavedPhotos(prepared.draft_content)
    setMustReload((current) => current.filter((entry) => entry !== key))
  }, [request])

  useEffect(() => {
    if (!access?.enabled || !access.canEdit) return undefined
    const timer = setTimeout(() => (websiteSectionTabs.includes(section) ? loadSection(section) : loadOverview()), 0)
    return () => clearTimeout(timer)
  }, [access, section, loadSection, loadOverview])

  // The documents on screen belong to the open section once it has loaded.
  const ready = isSection && docs[section]?.doc_key === section && Boolean(forms[section])
  const docKeys = useMemo(() => (ready ? Object.keys(docs) : []), [docs, ready])
  const photoKeys = useMemo(() => websiteSectionPhotoFields[section] ?? [], [section])

  const changed = useMemo(() => Object.fromEntries(docKeys.map((key) => [
    key,
    changedWebsiteFields(key, forms[key], docs[key].draft_content)
      .filter((field) => key !== 'photos' || photoKeys.includes(field)),
  ])), [docKeys, docs, forms, photoKeys])
  const errors = useMemo(() => Object.fromEntries(docKeys.map((key) => [
    key,
    Object.fromEntries(Object.entries(validateWebsiteForm(key, forms[key]))
      .filter(([path]) => key !== 'photos' || photoKeys.includes(path.split('.')[0]))
      // The simple core values are checked only while they are shown.
      .filter(([path]) => !(path.split('.')[0] === 'values' && forms[key].core_values?.length > 0))),
  ])), [docKeys, forms, photoKeys])
  const dirtyKeys = docKeys.filter((key) => changed[key].length > 0)
  const isDirty = dirtyKeys.length > 0
  const errorCount = dirtyKeys.reduce((sum, key) => sum + Object.keys(errors[key]).length, 0)
  const blocked = dirtyKeys.filter((key) => mustReload.includes(key))
  const canSave = isDirty && !busy && !preview && errorCount === 0 && blocked.length === 0

  // Content of the form, for the cards and the live picture.
  const formContent = useMemo(() => Object.fromEntries(docKeys.map((key) => [key, formToContent(key, forms[key])])), [docKeys, forms])
  const sectionPhotosForm = formContent.photos ?? savedPhotos

  // The live picture: what is on the website now, with this section's text
  // and photos as they are in the form.
  const liveSource = useMemo(() => {
    if (!ready || !published) return null
    return {
      ...published,
      ...(formContent.photos ? { photos: completePageContent('photos', formContent.photos) } : savedPhotos ? { photos: savedPhotos } : {}),
      [section]: completePageContent(section, formContent[section]),
    }
  }, [formContent, published, ready, savedPhotos, section])
  const liveContent = useDeferredValue(liveSource)

  // The section's state compared with the website.
  const textDiffers = docs[section]?.draft_differs === true
  const photosDiffer = Boolean(docs.photos && published?.photos) &&
    changedPhotoSections(docs.photos.draft_content, published.photos).includes(section)
  const publishable = ready ? docKeys.filter((key) => docs[key].draft_differs === true) : []

  const resetMessages = () => {
    setNotice('')
    setActionError(null)
  }

  const go = ({ section: nextSection, item: nextItem = null }) => {
    resetMessages()
    setPreview(null)
    setPanel(null)
    setSaveResults({})
    setHover(null)
    setMobilePane('edit')
    setItem(nextItem)
    if (nextSection !== section) {
      setDocs({})
      setForms({})
      setSection(nextSection)
    }
  }

  // Opens another section (or the Overview): unsaved edits are asked about.
  const openSection = (nextSection, nextItem = null) => {
    if (busy) return
    if (nextSection === section) {
      go({ section, item: nextItem })
      return
    }
    if (isDirty || preview) {
      setDialog({ type: 'switch', section: nextSection, item: nextItem })
      return
    }
    go({ section: nextSection, item: nextItem })
  }

  const openItem = (next) => {
    setHover(null)
    setMobilePane('edit')
    setItem(next)
    setPanel(null)
    window.scrollTo?.({ top: 0 })
  }

  // What belongs to a list entry by its place (a further service's photos
  // and description, a material group's pictures) moves with the entry.
  const setValue = (key, field, value) => setForms((current) => withFormValue(current, key, field, value))

  const handleSave = async () => {
    if (!canSave) return
    resetMessages()
    setBusy('save')
    const results = {}
    // Text first, then photos; each reports on its own. A part that fails
    // keeps its edits, so the next save sends only that part. Nothing is
    // ever sent again automatically.
    for (const key of dirtyKeys) {
      const content = contentToSave(key, forms[key], docs[key].stored_draft)
      const tooLarge = contentSizeProblem(key, content)
      if (tooLarge) {
        // Nothing is sent: the server would refuse it without saying why.
        results[key] = { ok: false, kind: 'invalid', message: tooLarge }
        continue
      }
      try {
        await saveWebsiteDraft(request, key, { expectedRevision: docs[key].draft_revision, content })
        results[key] = { ok: true }
        try {
          await reloadDoc(key)
        } catch {
          setLoadError('Saved, but the page could not load the result. Reload the page to see it.')
        }
      } catch (error) {
        const described = describeWebsiteError(error, { change: true })
        const later = error?.status === 400 ? laterFieldsRefusal(key, content, docs[key].stored_draft) : null
        const message = later ?? described.message
        results[key] = { ok: false, kind: described.kind, message }
        if (['unknown', 'conflict'].includes(described.kind)) setMustReload((current) => [...new Set([...current, key])])
      }
    }
    setSaveResults(results)
    setBusy('')
  }

  const undoEdits = () => {
    setForms((current) => Object.fromEntries(Object.entries(current).map(([key, form]) => [
      key,
      changed[key]?.length ? contentToForm(key, docs[key].draft_content) : form,
    ])))
    setSaveResults({})
  }

  const askReload = (key) => {
    if (changed[key]?.length) {
      setDialog({ type: 'reload', key })
      return
    }
    resetMessages()
    setSaveResults((current) => Object.fromEntries(Object.entries(current).filter(([entry]) => entry !== key)))
    reloadDoc(key).catch((error) => setLoadError(error.message || 'Unable to load the website content.'))
  }

  const handleFailure = (error) => {
    const described = describeWebsiteError(error, { change: true })
    setActionError(described)
    if (described.kind === 'expired') setPreview(null)
    return described
  }

  const openPreview = async (key) => {
    resetMessages()
    setBusy(`preview-${key}`)
    try {
      const opened = await openWebsitePreview(request, key, { expectedRevision: docs[key].draft_revision })
      // Exactly the version the preview is bound to, with the published
      // content of everything else around it.
      const [version, onWebsite] = await Promise.all([loadWebsiteVersion(request, opened.version_id), loadSiteContent()])
      const content = { ...onWebsite, [key]: completePageContent(key, version.content) }
      setPreview({
        docKey: key,
        token: opened.preview_token,
        expiresAt: opened.expires_at,
        content,
        sections: key === 'photos' ? changedPhotoSections(content.photos, onWebsite.photos) : [section],
      })
    } catch (error) {
      handleFailure(error)
    } finally {
      setBusy('')
    }
  }

  const loadHistory = useCallback(async (key, before = null) => {
    setHistory((current) => ({ ...current, key, error: '', ...(before ? {} : { versions: [], viewed: null }) }))
    try {
      const page = await loadWebsiteVersions(request, key, { before, limit: historyPageSize })
      setHistory((current) => (current.key !== key ? current : {
        ...current,
        versions: before ? [...current.versions, ...page] : page,
        hasMore: page.length === historyPageSize,
      }))
    } catch (error) {
      setHistory((current) => ({ ...current, error: error.message || 'Unable to load the version history.' }))
    }
  }, [request])

  const viewVersion = async (version) => {
    try {
      const loaded = await loadWebsiteVersion(request, version.version_id)
      setHistory((current) => ({ ...current, viewed: loaded }))
    } catch (error) {
      setHistory((current) => ({ ...current, error: error.message || 'Unable to load that version.' }))
    }
  }

  const openPanel = (name) => {
    resetMessages()
    setPreview(null)
    setPanel(name)
    if (name === 'history') loadHistory(section)
  }

  const runDialogAction = async () => {
    if (!dialog) return
    if (dialog.type === 'switch') {
      go(dialog)
      setDialog(null)
      return
    }
    if (dialog.type === 'reload') {
      const key = dialog.key
      setDialog(null)
      resetMessages()
      setSaveResults((current) => Object.fromEntries(Object.entries(current).filter(([entry]) => entry !== key)))
      reloadDoc(key).catch((error) => setLoadError(error.message || 'Unable to load the website content.'))
      return
    }
    const key = dialog.key
    setBusy(dialog.type)
    try {
      if (dialog.type === 'discard') {
        await discardWebsiteDraft(request, key, { expectedRevision: docs[key].draft_revision })
        setNotice('Draft discarded. The draft is back to what is on the website.')
      } else if (dialog.type === 'restore') {
        await restoreWebsiteVersion(request, key, { expectedRevision: docs[key].draft_revision, versionId: dialog.version.version_id })
        setNotice('Version restored as the draft. Preview and publish it to put it on the website.')
      } else if (dialog.type === 'publish') {
        await publishWebsiteDocument(request, key, { previewToken: preview.token })
        setNotice(key === 'photos'
          ? `Photos published: ${sectionNames(preview.sections) || 'all sections'}. The website shows them within about a minute.`
          : `${title} text published. The website shows it within about a minute.`)
      }
      setDialog(null)
      setPreview(null)
      await reloadDoc(key)
      if (panel === 'history') loadHistory(history.key ?? section)
    } catch (error) {
      const described = handleFailure(error)
      setDialog(null)
      if (['conflict', 'unknown'].includes(described.kind)) setMustReload((current) => [...new Set([...current, key])])
      if (described.kind === 'conflict' || described.kind === 'expired') setPreview(null)
    } finally {
      setBusy('')
    }
  }

  const header = (
    <PageHeader
      actions={<Suspense fallback={null}><WebsiteQrButton /></Suspense>}
      crumb="Administration"
      title="Website"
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
              : <><b>No website access.</b> Ask an administrator to give you website access (Settings → Team).</>}
          </span>
        </p>
        <p className="adm-foot">Braunwork Builders Corporation · Admin workspace</p>
      </AdminLayout>
    )
  }

  const available = websiteOverviewOrder.filter((key) => key in websiteProjectFedTabs || summaries.some((entry) => entry.doc_key === key))
  const sectionChanged = (key) => {
    const summary = summaries.find((entry) => entry.doc_key === key)
    const photoChanged = savedPhotos && published?.photos ? changedPhotoSections(savedPhotos, published.photos).includes(key) : false
    return summary?.draft_differs === true || photoChanged
  }

  // ---- Overview ---------------------------------------------------------
  const overview = () => {
    const sections = available.filter((key) => !(key in websiteProjectFedTabs))
    const withDrafts = sections.filter(sectionChanged)
    const needs = sections.reduce((sum, key) => {
      const counts = sectionPhotoCounts(key, published?.photos, hasSamplePhoto, spotLimitsOf(published))
      return sum + counts.sample + counts.empty
    }, 0)
    return (
      <section aria-label="Website sections" className="adm-wv-overview">
        <div className="adm-wv-status">
          {withDrafts.length > 0
            ? <span className="adm-wv-chip is-draft">{withDrafts.length === 1 ? '1 section with draft changes' : `${withDrafts.length} sections with draft changes`}</span>
            : <span className="adm-wv-chip is-live">Everything is published</span>}
          {needs > 0 && <span className="adm-wv-chip is-plain">{needs === 1 ? '1 photo to replace' : `${needs} photos to replace`}</span>}
        </div>
        <ul className="adm-wv-cards">
          {available.map((key) => (key === 'projects'
            ? <ProjectsCard key={key} onOpen={() => openSection('projects')} />
            : key === 'journey'
              ? <JourneyCard key={key} onOpen={() => openSection('journey')} />
              : (
              <OverviewCard
                content={published}
                key={key}
                onOpen={(next) => openSection(next)}
                photos={published?.photos}
                savedPhotos={savedPhotos}
                section={key}
                summary={summaries.find((entry) => entry.doc_key === key)}
              />
            )))}
        </ul>
        <p className="adm-wv-fixed">Fixed in the code: the menu, the Projects heading, the Contact heading and form, the Footer tagline and links.</p>
      </section>
    )
  }

  // ---- One field, wired to its document ----------------------------------
  const notesOf = fieldNotes[section] ?? {}
  const renderField = (docKey) => (field, path, value, onChange) => (
    <FieldEditor
      error={errors[docKey]?.[path]}
      field={field}
      id={`website-${docKey}-${path.replaceAll('.', '-')}`}
      key={path}
      note={notesOf[path] ?? (path.endsWith('.title') ? notesOf[path.split('.')[0]] : undefined)}
      onChange={onChange}
      value={value}
    />
  )
  const sectionField = (field) => renderField(section)(field, field.key, forms[section][field.key], (value) => setValue(section, field.key, value))

  const entryChanged = (docKey, field, index) => !sameContent(formContent[docKey]?.[field]?.[index], docs[docKey]?.draft_content?.[field]?.[index])
  const entryHasError = (docKey, field, index) => Object.keys(errors[docKey] ?? {}).some((path) => path.startsWith(`${field}.${index}.`))
  const spotOf = (field, index) => forms.photos?.[field]?.[index]
  // The further services: each photo spot goes by its service's name and
  // ships with the sample photo that fits the name.
  const otherNames = formContent.services?.other_services ?? []
  const spotName = (field, index) => (field === 'services_other' && otherNames[index]) || listItemName(photoFieldOf(field), index)
  const spotLayout = (field, index) => (field === 'services_other' ? layoutSpot(field, index, otherNames) : undefined)
  // The further pictures of the tile an entry stands for.
  const moreOf = (photoField, index) => {
    const key = photoField ? morePhotosFieldOf(photoField, index) : null
    return key && forms.photos?.[key] ? key : null
  }
  const entryMoreOf = (listKey, index) => {
    const key = entryMoreField(section, listKey, index)
    return key && forms.photos?.[key] ? key : null
  }
  const moreHasError = (key) => Object.keys(errors.photos ?? {}).some((path) => path === key || path.startsWith(`${key}.`))
  // The description of a further service, kept by its place (W6).
  const placeOf = (field, index) => {
    const places = field === 'services_other' ? websiteDocuments.services.fields.find((entry) => entry.key === 'other_descriptions') : null
    return places && Array.isArray(forms.services?.other_descriptions) ? { field: places, index } : null
  }

  const shownList = (field) => !field.onlyWhileEmpty || (forms[section][field.onlyWhileEmpty]?.length ?? 0) === 0

  // ---- Section map --------------------------------------------------------
  const textCard = (block, textFields) => {
    const values = textFields.map((field) => ({ field, role: textRole(field.key), value: formContent[section][field.key] }))
    const hasChange = textFields.some((field) => changed[section].includes(field.key))
    const hasError = textFields.some((field) => Object.keys(errors[section]).some((path) => path.split('.')[0] === field.key))
    const heading = values.filter((entry) => entry.role === 'heading' || entry.role === 'accent')
    return (
      <button
        aria-label={`Edit ${block.title}`}
        className={`adm-wv-text ${hasError ? 'has-error' : ''}`}
        onClick={() => openItem({ kind: 'text', block: block.key })}
        onMouseEnter={() => setHover(block.highlight)}
        onMouseLeave={() => setHover(null)}
        type="button"
      >
        {values.filter((entry) => entry.role === 'kicker' && entry.value).slice(0, 1).map((entry) => (
          <span className="k" key={entry.field.key}>{entry.value}</span>
        ))}
        {heading.length > 0 && (
          <span className="h">
            {heading.map((entry) => (
              <span className={entry.role === 'accent' ? 'a' : ''} key={entry.field.key}>{entry.value} </span>
            ))}
          </span>
        )}
        {values.filter((entry) => entry.role === 'text' && entry.value && (!Array.isArray(entry.value) || entry.value.length > 0)).slice(0, 4).map((entry) => (
          Array.isArray(entry.value)
            ? (
              <span className="pills" key={entry.field.key}>
                {entry.value.slice(0, 6).map((line, index) => <span key={index}>{typeof line === 'string' ? line : ''}</span>)}
              </span>
            )
            : <span className="p" key={entry.field.key}>{String(entry.value).slice(0, 180)}{String(entry.value).length > 180 ? '…' : ''}</span>
        ))}
        {values.some((entry) => entry.role === 'button' && entry.value) && (
          <span className="pills">
            {values.filter((entry) => entry.role === 'button' && entry.value).map((entry) => <span className="is-btn" key={entry.field.key}>{entry.value}</span>)}
          </span>
        )}
        <span className="adm-wv-edit">
          {hasChange && <span className="adm-wv-dot">Changed</span>}
          {hasError && <span className="adm-wv-dot is-err">Fix</span>}
          Edit
        </span>
      </button>
    )
  }

  const entryCards = (field) => {
    const items = forms[section][field.key]
    const photoField = pairedPhotoField(section, field.key)
    const isText = !photoField
    const values = formContent[section][field.key]
    return (
      <ul className={`adm-wv-grid ${isText ? 'is-text' : ''} is-${field.key}`} key={field.key}>
        {items.map((entry, index) => {
          const isHighlight = section === 'home' && field.key === 'highlights'
          const highlightTitle = isHighlight ? highlightName(values[index], publishedProjects, published?.services?.products) : ''
          const name = isHighlight
            ? highlightTitle || (values[index]?.ref ? 'No longer on the website' : 'Not chosen yet')
            : entryTitle(section, field.key, values[index]) || listItemName(field, index)
          const snippet = isHighlight
            ? (values[index]?.kind === 'service' ? 'Service tile' : 'Published project')
            : entrySnippet(section, field.key, values[index])
          const moreField = entryMoreOf(field.key, index)
          const moreCount = moreField ? forms.photos[moreField].length : 0
          const changedHere = entryChanged(section, field.key, index) || (photoField && entryChanged('photos', photoField, index))
            || (moreField && changed.photos?.includes(moreField))
          const errorHere = entryHasError(section, field.key, index) || (photoField && entryHasError('photos', photoField, index))
            || (moreField && moreHasError(moreField))
          const highlight = entryHighlight(section, field.key, index, values)
          return (
            <li key={index}>
              <button
                aria-label={`Edit ${field.item.toLowerCase()} ${index + 1}: ${name}`}
                className={`adm-wv-entry ${entry.hidden === true ? 'is-hidden' : ''} ${errorHere ? 'has-error' : ''}`}
                onClick={() => openItem({ kind: 'entry', field: field.key, index })}
                onMouseEnter={() => setHover(highlight)}
                onMouseLeave={() => setHover(null)}
                type="button"
              >
                {photoField && (
                  <span className="adm-wv-entry-pic">
                    <SpotPicture field={photoField} index={index} item={spotOf(photoField, index)} />
                    <SpotTag field={photoField} index={index} item={spotOf(photoField, index)} />
                    {moreCount > 0 && <span className="adm-wv-more-n" title={`${moreCount} more ${moreCount === 1 ? 'picture' : 'pictures'}`}>+{moreCount}</span>}
                  </span>
                )}
                <span className="adm-wv-entry-b">
                  {isText && <span className="n">{String(index + 1).padStart(2, '0')}</span>}
                  <span className="t">{name}</span>
                  {isText && snippet && <span className="s">{snippet}</span>}
                  {isText && moreCount > 0 && <span className="s">{moreCount} {moreCount === 1 ? 'picture' : 'pictures'}</span>}
                </span>
                {(changedHere || errorHere || entry.hidden === true) && (
                  <span className="adm-wv-flags">
                    {entry.hidden === true && <span className="adm-wv-dot is-off">Hidden</span>}
                    {changedHere && <span className="adm-wv-dot">Changed</span>}
                    {errorHere && <span className="adm-wv-dot is-err">Fix</span>}
                  </span>
                )}
              </button>
            </li>
          )
        })}
        {!field.fixed && (
          <li>
            <button
              className="adm-wv-entry is-add"
              disabled={items.length >= field.maxItems || Boolean(busy)}
              onClick={() => {
                setValue(section, field.key, [...items, itemToForm(field)])
                openItem({ kind: 'entry', field: field.key, index: items.length })
              }}
              type="button"
            >
              <Icon name="plus" />
              Add {field.item.toLowerCase()}
            </button>
          </li>
        )}
      </ul>
    )
  }

  const spotCards = (block) => {
    const spots = blockSpots(section, block, spotLimitsOf(formContent)).filter((spot) => forms.photos?.[spot.field])
    if (spots.length === 0) return null
    return (
      <ul className="adm-wv-grid is-media">
        {spots.map(({ field, index }) => {
          const name = spotName(field, index)
          const moreField = moreOf(field, index)
          const moreCount = moreField ? forms.photos[moreField].length : 0
          const place = placeOf(field, index)
          const changedHere = entryChanged('photos', field, index) || (moreField && changed.photos?.includes(moreField))
            || (place && entryChanged('services', 'other_descriptions', index))
          const errorHere = entryHasError('photos', field, index) || (moreField && moreHasError(moreField))
            || (place && Boolean(errors.services?.[`other_descriptions.${index}`]))
          return (
            <li key={`${field}-${index}`}>
              <button
                aria-label={`Edit ${name}`}
                className={`adm-wv-entry ${isVideoField(field) ? 'is-video' : ''} ${errorHere ? 'has-error' : ''}`}
                onClick={() => openItem({ kind: 'spot', field, index })}
                onMouseEnter={() => setHover(spotHighlight(field, index))}
                onMouseLeave={() => setHover(null)}
                type="button"
              >
                <span className="adm-wv-entry-pic">
                  <SpotPicture field={field} index={index} item={spotOf(field, index)} spot={spotLayout(field, index)} />
                  <SpotTag field={field} index={index} item={spotOf(field, index)} />
                  {moreCount > 0 && <span className="adm-wv-more-n" title={`${moreCount} more ${moreCount === 1 ? 'picture' : 'pictures'}`}>+{moreCount}</span>}
                </span>
                <span className="adm-wv-entry-b"><span className="t">{name}</span></span>
                {(changedHere || errorHere) && (
                  <span className="adm-wv-flags">
                    {changedHere && <span className="adm-wv-dot">Changed</span>}
                    {errorHere && <span className="adm-wv-dot is-err">Fix</span>}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    )
  }

  // The video reviews of a part (W7): one card each, and one to add
  // another. They all open the same editor, where the videos are added,
  // named, ordered and removed.
  const clipCards = (block) => {
    const clips = forms.photos[block.clips]
    const field = photoFieldOf(block.clips)
    const open = () => openItem({ kind: 'clips', field: block.clips })
    return (
      <ul className="adm-wv-grid is-media">
        {clips.map((clip, index) => {
          const changedHere = entryChanged('photos', block.clips, index)
          const errorHere = entryHasError('photos', block.clips, index)
          const name = clip.name.trim() || listItemName(field, index)
          return (
            <li key={`${index}:${clip.video}`}>
              <button
                aria-label={`Edit video review ${index + 1}: ${name}`}
                className={`adm-wv-entry is-video ${errorHere ? 'has-error' : ''}`}
                onClick={open}
                onMouseEnter={() => setHover(clipHighlight(index))}
                onMouseLeave={() => setHover(null)}
                type="button"
              >
                <span className="adm-wv-entry-pic">
                  <ClipPicture video={clip.video} />
                  <span className="adm-wv-tag is-own">Video</span>
                </span>
                <span className="adm-wv-entry-b"><span className="t">{name}</span></span>
                {(changedHere || errorHere) && (
                  <span className="adm-wv-flags">
                    {changedHere && <span className="adm-wv-dot">Changed</span>}
                    {errorHere && <span className="adm-wv-dot is-err">Fix</span>}
                  </span>
                )}
              </button>
            </li>
          )
        })}
        <li>
          <button className="adm-wv-entry is-add" disabled={clips.length >= field.maxItems || Boolean(busy)} onClick={open} type="button">
            <Icon name="plus" />
            Add video review
          </button>
        </li>
      </ul>
    )
  }

  // The pictures of a part that keeps one set of them (the team event,
  // W8): one card that opens the set, where pictures are added, described,
  // ordered and removed.
  const galleryCard = (block) => {
    const pictures = forms.photos?.[block.gallery]
    if (!Array.isArray(pictures)) return null
    const changedHere = Boolean(changed.photos?.includes(block.gallery))
    const errorHere = moreHasError(block.gallery)
    const first = pictures[0]
    return (
      <ul className="adm-wv-grid is-media">
        <li>
          <button
            aria-label={`Edit the pictures of ${block.title}`}
            className={`adm-wv-entry ${first ? '' : 'is-add'} ${errorHere ? 'has-error' : ''}`}
            disabled={!first && Boolean(busy)}
            onClick={() => openItem({ kind: 'gallery', field: block.gallery })}
            onMouseEnter={() => setHover(block.highlight)}
            onMouseLeave={() => setHover(null)}
            type="button"
          >
            {first
              ? (
                <>
                  <span className="adm-wv-entry-pic">
                    <GalleryPicture focus={first.focus} image={first.image} />
                    {pictures.length > 1 && <span className="adm-wv-more-n" title={`${pictures.length} pictures`}>+{pictures.length - 1}</span>}
                  </span>
                  <span className="adm-wv-entry-b"><span className="t">{pictures.length === 1 ? '1 picture' : `${pictures.length} pictures`}</span></span>
                </>
              )
              : (
                <>
                  <Icon name="plus" />
                  Add pictures
                </>
              )}
            {(changedHere || errorHere) && (
              <span className="adm-wv-flags">
                {changedHere && <span className="adm-wv-dot">Changed</span>}
                {errorHere && <span className="adm-wv-dot is-err">Fix</span>}
              </span>
            )}
          </button>
        </li>
      </ul>
    )
  }

  // The years of the Year in review (W8): one card each, and one to add
  // another. They all open the same editor.
  const yearCards = (block) => {
    const years = forms.photos[block.years]
    const field = photoFieldOf(block.years)
    const open = () => openItem({ kind: 'years', field: block.years })
    return (
      <ul className="adm-wv-grid is-media">
        {years.map((entry, index) => {
          const changedHere = entryChanged('photos', block.years, index)
          const errorHere = entryHasError('photos', block.years, index)
          const name = entry.year.trim() || listItemName(field, index)
          return (
            <li key={`${index}:${entry.video}`}>
              <button
                aria-label={`Edit the Year in review: ${name}`}
                className={`adm-wv-entry is-video ${errorHere ? 'has-error' : ''}`}
                onClick={open}
                onMouseEnter={() => setHover(block.highlight)}
                onMouseLeave={() => setHover(null)}
                type="button"
              >
                <span className="adm-wv-entry-pic">
                  <ClipPicture video={entry.video} />
                  <span className={`adm-wv-tag ${entry.video ? 'is-own' : 'is-sample'}`}>{entry.video ? 'Video' : 'No video'}</span>
                </span>
                <span className="adm-wv-entry-b"><span className="t">{name}</span></span>
                {(changedHere || errorHere) && (
                  <span className="adm-wv-flags">
                    {changedHere && <span className="adm-wv-dot">Changed</span>}
                    {errorHere && <span className="adm-wv-dot is-err">Fix</span>}
                  </span>
                )}
              </button>
            </li>
          )
        })}
        <li>
          <button className="adm-wv-entry is-add" disabled={years.length >= field.maxItems || Boolean(busy)} onClick={open} type="button">
            <Icon name="plus" />
            Add year
          </button>
        </li>
      </ul>
    )
  }

  const sectionMap = () => (
    <div className="adm-wv-map">
      {sectionBlocks(section).map((block) => {
        // A part for video reviews shows only where the photos are loaded,
        // and so does the part for the years of the Year in review.
        if (block.clips && !Array.isArray(forms.photos?.[block.clips])) return null
        if (block.years && !Array.isArray(forms.photos?.[block.years])) return null
        const fields = block.fields.map((key) => fieldOf(section, key)).filter(Boolean)
        const textFields = fields.filter((field) => field.input !== 'list' && field.input !== 'places')
        const lists = fields.filter((field) => field.input === 'list' && shownList(field))
        const countList = lists.find((field) => field.fixed) ?? lists[0]
        return (
          <section aria-label={block.title} className="adm-wv-part" id={`website-part-${block.key}`} key={block.key} title={block.where}>
            <h3 className="adm-wv-part-h">
              {block.title}
              {countList && <span className="adm-wv-count">{forms[section][countList.key].length}</span>}
              {block.clips && <span className="adm-wv-count">{forms.photos[block.clips].length}</span>}
              {block.years && <span className="adm-wv-count">{forms.photos[block.years].length}</span>}
              {block.gallery && Array.isArray(forms.photos?.[block.gallery]) && <span className="adm-wv-count">{forms.photos[block.gallery].length}</span>}
            </h3>
            {section === 'home' && block.key === 'slides' && hasVideo(sectionPhotosForm) && (
              <p className="adm-wv-banner"><Icon name="play" />Hidden while the video plays.</p>
            )}
            {block.key === 'hero' && spotCards(block)}
            {textFields.length > 0 && textCard(block, textFields)}
            {lists.map(entryCards)}
            {block.key !== 'hero' && spotCards(block)}
            {block.clips && clipCards(block)}
            {block.gallery && galleryCard(block)}
            {block.years && yearCards(block)}
          </section>
        )
      })}
    </div>
  )

  // ---- One item -----------------------------------------------------------
  const itemView = () => {
    const blocks = sectionBlocks(section)
    let heading
    let body
    let step = null
    let highlight
    let blockKey
    if (item.kind === 'text') {
      const block = blocks.find((entry) => entry.key === item.block)
      blockKey = block.key
      heading = block.title
      highlight = block.highlight
      body = block.fields.map((key) => fieldOf(section, key)).filter((field) => field && field.input !== 'list' && field.input !== 'places').map(sectionField)
    } else if (item.kind === 'entry') {
      const field = fieldOf(section, item.field)
      const items = forms[section][item.field]
      if (!field || item.index >= items.length) return null
      const index = item.index
      const entry = items[index]
      const photoField = pairedPhotoField(section, field.key)
      const moreField = entryMoreOf(field.key, index)
      blockKey = blockOfField(section, field.key)
      heading = entryTitle(section, field.key, formContent[section][field.key][index]) || listItemName(field, index)
      highlight = entryHighlight(section, field.key, index, formContent[section][field.key])
      step = { index, count: items.length, go: (next) => openItem({ ...item, index: next }) }
      const setEntry = (key, value) => setValue(section, field.key, items.map((current, position) => (position === index ? { ...current, [key]: value } : current)))
      const move = (by) => {
        const next = [...items]
        const [moved] = next.splice(index, 1)
        next.splice(index + by, 0, moved)
        setValue(section, field.key, next)
        openItem({ ...item, index: index + by })
      }
      body = (
        <>
          {photoField && forms.photos?.[photoField] && (
            <PhotoEditor
              errors={errors.photos ?? {}}
              field={photoFieldOf(photoField)}
              idPrefix={`website-${photoField}-${index}`}
              index={index}
              item={forms.photos[photoField][index]}
              onChange={(next) => setValue('photos', photoField, forms.photos[photoField].map((current, position) => (position === index ? next : current)))}
              path={photoField}
              renderField={renderField('photos')}
            />
          )}
          {moreField && (
            <MorePhotosEditor
              errors={errors.photos ?? {}}
              field={photoFieldOf(moreField)}
              idPrefix={`website-${moreField}`}
              items={forms.photos[moreField]}
              onAdd={(added) => setForms((current) => ({
                ...current,
                photos: { ...current.photos, [moreField]: [...current.photos[moreField], added] },
              }))}
              onChange={(next) => setValue('photos', moreField, next)}
              path={moreField}
              renderField={renderField('photos')}
            />
          )}
          {section === 'home' && field.key === 'highlights'
            ? (
              <HighlightPicker
                entry={entry}
                error={errors[section]?.[`${field.key}.${index}.ref`] || errors[section]?.[`${field.key}.${index}.kind`]}
                id={`website-home-highlights-${index}`}
                onChange={(next) => setValue(section, field.key, items.map((current, position) => (position === index ? next : current)))}
                others={items.filter((_, position) => position !== index)}
                projects={publishedProjects}
                tiles={published?.services?.products}
              />
            )
            : field.fields.map((sub) => renderField(section)(sub, `${field.key}.${index}.${sub.key}`, entry[sub.key], (value) => setEntry(sub.key, value)))}
          {!field.fixed && (
            <div className="adm-wv-row">
              <button aria-label={`Move ${field.item.toLowerCase()} ${index + 1} up`} className="adm-btn adm-btn-soft adm-btn-sm" disabled={index === 0} onClick={() => move(-1)} type="button">
                <Icon name="arrowUp" />Earlier
              </button>
              <button aria-label={`Move ${field.item.toLowerCase()} ${index + 1} down`} className="adm-btn adm-btn-soft adm-btn-sm" disabled={index === items.length - 1} onClick={() => move(1)} type="button">
                Later
              </button>
              <button
                aria-label={`Remove ${field.item.toLowerCase()} ${index + 1}`}
                className="adm-btn adm-btn-soft adm-btn-sm"
                disabled={items.length <= field.minItems}
                onClick={() => {
                  setValue(section, field.key, items.filter((_, position) => position !== index))
                  setItem(null)
                }}
                type="button"
              >
                Remove
              </button>
            </div>
          )}
        </>
      )
    } else if (item.kind === 'clips') {
      const field = photoFieldOf(item.field)
      const clips = forms.photos?.[item.field]
      const block = clipsBlock(section, item.field)
      if (!field || !clips || !block) return null
      blockKey = block.key
      heading = block.title
      highlight = block.highlight
      body = (
        <ReviewVideosEditor
          errors={errors.photos ?? {}}
          field={field}
          idPrefix={`website-${item.field}`}
          items={clips}
          onAdd={(added) => setForms((current) => ({
            ...current,
            photos: { ...current.photos, [item.field]: [...current.photos[item.field], added] },
          }))}
          onChange={(next) => setValue('photos', item.field, next)}
          path={item.field}
          renderField={renderField('photos')}
        />
      )
    } else if (item.kind === 'gallery') {
      const field = photoFieldOf(item.field)
      const pictures = forms.photos?.[item.field]
      const block = galleryBlock(section, item.field)
      if (!field || !pictures || !block) return null
      blockKey = block.key
      heading = `${block.title}: pictures`
      highlight = block.highlight
      body = (
        <MorePhotosEditor
          errors={errors.photos ?? {}}
          field={field}
          idPrefix={`website-${item.field}`}
          items={pictures}
          onAdd={(added) => setForms((current) => ({
            ...current,
            photos: { ...current.photos, [item.field]: [...current.photos[item.field], added] },
          }))}
          onChange={(next) => setValue('photos', item.field, next)}
          path={item.field}
          renderField={renderField('photos')}
        />
      )
    } else if (item.kind === 'years') {
      const field = photoFieldOf(item.field)
      const years = forms.photos?.[item.field]
      const block = yearsBlock(section, item.field)
      if (!field || !years || !block) return null
      blockKey = block.key
      heading = block.title
      highlight = block.highlight
      body = (
        <YearRecapsEditor
          errors={errors.photos ?? {}}
          field={field}
          idPrefix={`website-${item.field}`}
          items={years}
          onAdd={(added) => setForms((current) => ({
            ...current,
            photos: { ...current.photos, [item.field]: [...current.photos[item.field], added] },
          }))}
          onChange={(next) => setValue('photos', item.field, next)}
          path={item.field}
          renderField={renderField('photos')}
        />
      )
    } else {
      const field = photoFieldOf(item.field)
      const spots = forms.photos?.[item.field]
      if (!field || !spots) return null
      const index = item.index
      blockKey = blockOfSpot(section, item.field, index)
      heading = spotName(item.field, index)
      highlight = spotHighlight(item.field, index)
      const onChange = (next) => setValue('photos', item.field, spots.map((current, position) => (position === index ? next : current)))
      const moreField = moreOf(item.field, index)
      const place = placeOf(item.field, index)
      body = isVideoField(item.field)
        ? <VideoEditor errors={errors.photos ?? {}} field={field} idPrefix={`website-${item.field}-0`} item={spots[0]} onChange={onChange} path={item.field} renderField={renderField('photos')} />
        : (
          <>
            <PhotoEditor errors={errors.photos ?? {}} field={field} idPrefix={`website-${item.field}-${index}`} index={index} item={spots[index]} name={spotName(item.field, index)} onChange={onChange} path={item.field} renderField={renderField('photos')} spot={spotLayout(item.field, index)} />
            {place && renderField('services')(
              placeField(place.field),
              `other_descriptions.${index}`,
              forms.services.other_descriptions[index],
              (value) => setValue('services', 'other_descriptions', forms.services.other_descriptions.map((current, position) => (position === index ? value : current))),
            )}
            {moreField && (
              <MorePhotosEditor
                errors={errors.photos ?? {}}
                field={photoFieldOf(moreField)}
                idPrefix={`website-${moreField}`}
                items={forms.photos[moreField]}
                onAdd={(added) => setForms((current) => ({
                  ...current,
                  photos: { ...current.photos, [moreField]: [...current.photos[moreField], added] },
                }))}
                onChange={(next) => setValue('photos', moreField, next)}
                path={moreField}
                renderField={renderField('photos')}
              />
            )}
          </>
        )
    }
    const block = blocks.find((entry) => entry.key === blockKey)
    return { heading, body, step, highlight, block }
  }

  // ---- Save bar -----------------------------------------------------------
  const partName = (key) => (key === 'photos' ? 'Photos' : `${title} text`)
  const saveBar = () => {
    const results = Object.entries(saveResults)
    if (!isDirty && results.length === 0) return null
    return (
      <div aria-label="Save" className="adm-wv-savebar" role="region">
        <div className="adm-wv-save-state">
          {isDirty && (
            <span>Not saved: <b>{dirtyKeys.map(partName).join(' · ')}</b></span>
          )}
          {results.map(([key, result]) => (
            <span className={`adm-wv-result ${result.ok ? 'is-ok' : 'is-err'}`} key={key} role={result.ok ? 'status' : 'alert'}>
              <Icon name={result.ok ? 'check' : 'close'} />
              {result.ok ? `${partName(key)} saved` : `${partName(key)} not saved. ${result.message}`}
              {!result.ok && mustReload.includes(key) && (
                <button className="adm-link" onClick={() => askReload(key)} type="button">Reload {key === 'photos' ? 'photos' : 'text'}</button>
              )}
            </span>
          ))}
          {isDirty && errorCount > 0 && (
            <span className="adm-wv-result is-err">{errorCount === 1 ? '1 value needs fixing' : `${errorCount} values need fixing`}</span>
          )}
        </div>
        {isDirty && (
          <div className="adm-wv-save-actions">
            <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={Boolean(busy)} onClick={undoEdits} type="button">Undo</button>
            <button className="adm-btn adm-btn-bronze adm-btn-sm" disabled={!canSave} onClick={handleSave} type="button">
              {busy === 'save' ? 'Saving…' : blocked.length > 0 ? 'Reload first' : 'Save draft'}
            </button>
          </div>
        )}
      </div>
    )
  }

  // ---- Publish panel (administrators) -------------------------------------
  const publishPanel = () => {
    const photoSections = docs.photos && published?.photos ? changedPhotoSections(docs.photos.draft_content, published.photos) : []
    return (
      <section aria-labelledby="website-publish-heading" className="adm-card adm-wv-panel">
        <div className="adm-card-h">
          <h2 id="website-publish-heading">Preview &amp; publish</h2>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => { setPanel(null); setPreview(null) }} type="button">Back to editing</button>
        </div>
        {publishable.length === 0 && <p className="adm-wv-empty">Nothing to publish: the saved drafts match the website.</p>}
        <ul className="adm-wv-pubrows">
          {publishable.map((key) => {
            const isPhotos = key === 'photos'
            const unsaved = changed[key]?.length > 0
            const open = preview?.docKey === key
            return (
              <li className={open ? 'is-open' : ''} key={key}>
                <div className="adm-wv-pubrow">
                  <div>
                    <b>{isPhotos ? 'Photos' : `${title} text`}</b>
                    {isPhotos && <span className="adm-wv-chip is-plain">All sections</span>}
                    <small>
                      {isPhotos
                        ? `The photos of every section go live together${photoSections.length > 0 ? `: ${sectionNames(photoSections)}` : ''}.`
                        : 'The saved text of this section.'}
                    </small>
                  </div>
                  <div className="adm-wv-row">
                    {unsaved && <span className="adm-wv-dot">Save first</span>}
                    {!open ? (
                      <button className="adm-btn adm-btn-dark adm-btn-sm" disabled={unsaved || Boolean(busy) || mustReload.includes(key)} onClick={() => openPreview(key)} type="button">
                        <Icon name="globe" />
                        {busy === `preview-${key}` ? 'Opening…' : 'Preview'}
                      </button>
                    ) : (
                      <>
                        <button className="adm-btn adm-btn-bronze adm-btn-sm" disabled={Boolean(busy)} onClick={() => setDialog({ type: 'publish', key })} type="button">
                          {isPhotos ? 'Publish all photos' : 'Publish'}
                        </button>
                        <button className="adm-btn adm-btn-soft adm-btn-sm" disabled={Boolean(busy)} onClick={() => setPreview(null)} type="button">Close preview</button>
                      </>
                    )}
                  </div>
                </div>
                {open && (
                  <div className="adm-wv-pubpreview" aria-label="Preview of the public website" role="region">
                    <p className="adm-wv-note">Preview · not published · open until {formatInquiryDateTime(preview.expiresAt)}</p>
                    {(isPhotos ? (preview.sections.length > 0 ? preview.sections : [section]) : [section]).map((shown) => (
                      <PublicPreview content={preview.content} key={shown} section={shown} />
                    ))}
                    <PreviewList content={preview.content} docKey={isPhotos ? (preview.sections.includes('home') ? 'home' : null) : key} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </section>
    )
  }

  // ---- History panel --------------------------------------------------------
  const historyPanel = () => {
    const key = history.key ?? section
    const doc = docs[key]
    return (
      <section aria-labelledby="website-history-heading" className="adm-card adm-wv-panel">
        <div className="adm-card-h">
          <h2 id="website-history-heading">History</h2>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => setPanel(null)} type="button">Back to editing</button>
        </div>
        <div className="adm-wv-row adm-w-pad">
          {docKeys.length > 1 && (
            <div aria-label="Which history" className="adm-wv-seg" role="group">
              {docKeys.map((entry) => (
                <button aria-pressed={entry === key} className={entry === key ? 'is-on' : ''} key={entry} onClick={() => loadHistory(entry)} type="button">
                  {entry === 'photos' ? 'Photos · all sections' : `${title} text`}
                </button>
              ))}
            </div>
          )}
          <button
            className="adm-btn adm-btn-soft adm-btn-sm"
            disabled={!doc?.draft_differs || changed[key]?.length > 0 || Boolean(busy)}
            onClick={() => setDialog({ type: 'discard', key })}
            type="button"
          >
            Discard draft
          </button>
        </div>
        {history.error && <p className="adm-alert is-error adm-w-pad" role="alert">{history.error}</p>}
        <ul className="adm-w-history">
          {history.versions.map((version) => (
            <li key={version.version_id}>
              <div className="r1">
                <b>{versionSourceLabel(version.source)}</b>
                {version.is_published && <span className="adm-badge is-active">On website</span>}
                {version.is_draft && <span className="adm-badge is-admin">Current draft</span>}
              </div>
              <small>{formatInquiryDateTime(version.created_at)} · {versionCreatorText(version)}</small>
              {Array.isArray(version.changed_fields) && version.changed_fields.length > 0 && (
                <small>Changed: {version.changed_fields.map((name) => fieldLabel(key, name)).join(', ')}</small>
              )}
              <div className="adm-w-actions">
                <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => viewVersion(version)} type="button">View</button>
                {isAdmin && !version.is_draft && (
                  <button
                    className="adm-btn adm-btn-soft adm-btn-sm"
                    disabled={Boolean(busy) || changed[key]?.length > 0}
                    onClick={() => setDialog({ type: 'restore', key, version })}
                    type="button"
                  >
                    Restore as draft
                  </button>
                )}
              </div>
              {history.viewed?.version_id === version.version_id && (
                <dl className="adm-kv adm-w-view">
                  {websiteDocuments[key].fields.map((field) => (
                    <div key={field.key}>
                      <dt>{field.label}</dt>
                      <dd>{summarizeWebsiteValue(field, history.viewed.content?.[field.key])}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          ))}
        </ul>
        {history.hasMore && (
          <div className="adm-w-pad">
            <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => loadHistory(key, history.versions[history.versions.length - 1]?.version_id)} type="button">
              Show older versions
            </button>
          </div>
        )}
      </section>
    )
  }

  // ---- The section workspace ------------------------------------------------
  const workspace = () => {
    const opened = item ? itemView() : null
    if (item && !opened) return null
    const live = liveContent?.[section] ? liveContent : null
    const highlight = opened ? opened.highlight : hover
    return (
      <div className={`adm-wv-work ${mobilePane === 'live' ? 'show-live' : ''}`}>
        <div className="adm-wv-left">
          {opened ? (
            <div className="adm-wv-item">
              <div className="adm-wv-item-h">
                <button className="adm-wv-back" onClick={() => setItem(null)} type="button">
                  <Icon name="arrowLeft" />
                  {title}{opened.block ? ` · ${opened.block.title}` : ''}
                </button>
                <h3>{opened.heading}</h3>
                {opened.step && (
                  <span className="adm-wv-step">
                    <button aria-label="Previous" disabled={opened.step.index === 0} onClick={() => opened.step.go(opened.step.index - 1)} type="button">
                      <Icon name="arrowLeft" />
                    </button>
                    {opened.step.index + 1} / {opened.step.count}
                    <button aria-label="Next" disabled={opened.step.index >= opened.step.count - 1} onClick={() => opened.step.go(opened.step.index + 1)} type="button">
                      <Icon name="arrow" />
                    </button>
                  </span>
                )}
                <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => setItem(null)} type="button">Done</button>
              </div>
              <fieldset className="adm-wv-fields" disabled={Boolean(busy) || Boolean(preview)}>
                {opened.body}
              </fieldset>
            </div>
          ) : sectionMap()}
          {saveBar()}
        </div>
        {live && (
          <section aria-labelledby="website-live-heading" className="adm-wv-live">
            <div className="adm-wv-live-h">
              <h2 id="website-live-heading">{opened ? 'On the website' : 'Live picture'}</h2>
              <span className="adm-wv-chip is-plain">Not saved · not public</span>
            </div>
            <LiveView content={live} highlight={highlight} section={section} zoom={opened ? opened.highlight : null} />
          </section>
        )}
      </div>
    )
  }

  const sectionHead = () => (
    <div className="adm-wv-head">
      <div>
        <button className="adm-wv-back" onClick={() => openSection('overview')} type="button">
          <Icon name="arrowLeft" />
          Website
        </button>
        <h2 className="adm-wv-title">
          {title}
          {ready && <StatusChip changed={textDiffers || photosDiffer} />}
        </h2>
      </div>
      {ready && (
        <div className="adm-wv-row">
          <button className={`adm-btn adm-btn-soft adm-btn-sm ${panel === 'history' ? 'is-on' : ''}`} onClick={() => (panel === 'history' ? setPanel(null) : openPanel('history'))} type="button">
            History
          </button>
          {isAdmin
            ? (
              <button className="adm-btn adm-btn-bronze adm-btn-sm" disabled={Boolean(busy)} onClick={() => {
                  if (panel !== 'publish') {
                    openPanel('publish')
                    return
                  }
                  setPanel(null)
                  setPreview(null)
                }} type="button">
                <Icon name="globe" />
                Preview &amp; publish
              </button>
            )
            : <span className="adm-wv-note">An administrator publishes.</span>}
        </div>
      )}
    </div>
  )

  return (
    <AdminPhotosContext.Provider value={adminPhotos}>
    <AdminLayout>
      {header}

      {/* While the page is working (a save, or the reload after a discard,
          a restore or a publish) a click on a tab is ignored: say so. */}
      <div aria-busy={Boolean(busy)} aria-label="Website sections" className="adm-w-tabs" role="tablist">
        <button aria-selected={section === 'overview'} className={`adm-w-tab ${section === 'overview' ? 'is-active' : ''}`} onClick={() => openSection('overview')} role="tab" type="button">
          Overview
        </button>
        {available.map((key) => (
          <button
            aria-selected={key === section}
            className={`adm-w-tab ${key === section ? 'is-active' : ''}`}
            key={key}
            onClick={() => openSection(key)}
            role="tab"
            type="button"
          >
            {websiteProjectFedTabs[key] ?? sectionTitleOf(key)}
            {!(key in websiteProjectFedTabs) && sectionChanged(key) && <span aria-label="draft changes" className="adm-wv-tabdot" />}
          </button>
        ))}
      </div>

      {notice && <p className="adm-alert is-success" role="status">{notice}</p>}
      {actionError && (
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{actionError.message}</span>
        </div>
      )}
      {loadError && (
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{loadError}</span>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => (isSection ? loadSection(section) : loadOverview())} type="button">
            Try again
          </button>
        </div>
      )}

      {section === 'overview' && summaries.length === 0 && !loadError && <p className="adm-empty" role="status">Loading the website sections…</p>}
      {section === 'overview' && summaries.length > 0 && overview()}
      {section === 'projects' && <WebsiteProjectsInfo />}
      {section === 'journey' && <WebsiteJourneyInfo />}

      {isSection && (
        <>
          {sectionHead()}
          {!ready && isLoading && <p className="adm-empty" role="status">Loading {title}…</p>}
          {ready && item && (
            <div aria-label="Edit or see the result" className="adm-wv-seg adm-wv-mobile" role="group">
              <button aria-pressed={mobilePane === 'edit'} className={mobilePane === 'edit' ? 'is-on' : ''} onClick={() => setMobilePane('edit')} type="button">Edit</button>
              <button aria-pressed={mobilePane === 'live'} className={mobilePane === 'live' ? 'is-on' : ''} onClick={() => setMobilePane('live')} type="button">Preview</button>
            </div>
          )}
          {ready && panel === 'publish' && isAdmin && publishPanel()}
          {ready && panel === 'history' && historyPanel()}
          {ready && !panel && workspace()}
        </>
      )}

      <ConfirmationDialog
        confirmLabel={{
          discard: 'Discard draft',
          restore: 'Restore as draft',
          publish: dialog?.key === 'photos' ? 'Publish all photos' : 'Publish now',
          switch: 'Leave without saving',
          reload: 'Reload and lose edits',
        }[dialog?.type] ?? 'Confirm'}
        description={{
          discard: dialog?.key === 'photos'
            ? 'The photo draft of every section goes back to the photos that are on the website now.'
            : `The ${title} draft goes back to the text that is on the website now.`,
          restore: dialog?.key === 'photos'
            ? 'The photos of every section, as they were in this version, become the draft. The website does not change until an administrator publishes.'
            : 'This version becomes the draft. The website does not change until an administrator publishes.',
          publish: dialog?.key === 'photos'
            ? 'All photos are published together: every section’s saved photos replace what is on the website.'
            : `The previewed ${title} text replaces what is on the website.`,
          switch: 'You have unsaved edits or an open preview.',
          reload: 'You have unsaved edits here. Reloading shows what is stored now.',
        }[dialog?.type] ?? ''}
        isProcessing={['discard', 'restore', 'publish'].includes(busy)}
        onCancel={() => setDialog(null)}
        onConfirm={runDialogAction}
        open={Boolean(dialog)}
        processingLabel="Working…"
        title={{
          discard: 'Discard the draft?',
          restore: 'Restore this version?',
          publish: dialog?.key === 'photos' ? 'Publish all photos?' : 'Publish to the website?',
          switch: 'Leave without saving?',
          reload: 'Reload the latest version?',
        }[dialog?.type] ?? ''}
        warning={dialog?.type === 'publish'
          ? dialog.key === 'photos' && preview?.sections.length > 0
            ? `Goes live: ${sectionNames(preview.sections)}. Visitors see it as soon as you publish.`
            : 'Visitors see it as soon as you publish.'
          : dialog?.type === 'restore'
            ? `Version from ${formatInquiryDateTime(dialog.version.created_at)} (${versionCreatorText(dialog.version)}).`
            : dialog?.type === 'discard'
              ? 'The discarded draft stays in the history, so an administrator can restore it later.'
              : 'Your unsaved edits will be lost.'}
      />
      <p className="adm-foot">Braunwork Builders Corporation · Admin workspace</p>
    </AdminLayout>
    </AdminPhotosContext.Provider>
  )
}

export default WebsiteManagement
