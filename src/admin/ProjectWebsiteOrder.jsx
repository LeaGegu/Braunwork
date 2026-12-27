import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { portfolioPhotoUrl } from '../data/portfolio.js'
import { PageHeader } from './AdminUi.jsx'
import { loadWebsiteOrder, saveWebsiteOrder } from './projectsApi.js'
import { describeProjectError } from './projects.js'
import {
  moveInOrder,
  orderFacts,
  orderHasRoom,
  orderLists,
  orderSummary,
  placeInOrder,
  sameOrder,
  takeFromOrder,
} from './projectOrder.js'

// Which published projects visitors see first (administrators only). The
// projects placed here lead the Projects section and the "All projects"
// page in this order; every other published project follows newest first.
// Nothing here changes a project, its text or its photos, and nothing
// reaches the website before "Save order". The server and the database
// check every save again.
function Cover({ project }) {
  const [failed, setFailed] = useState(false)
  return (
    <span aria-hidden="true" className="th">
      {project.coverPhotoId && !failed && (
        <img alt="" loading="lazy" onError={() => setFailed(true)} src={portfolioPhotoUrl(project.coverPhotoId)} />
      )}
    </span>
  )
}

function ProjectWebsiteOrder({ access, onBack, request }) {
  const [order, setOrder] = useState(null) // what the server has
  const [slugs, setSlugs] = useState([]) // what the page shows
  const [loadError, setLoadError] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [notice, setNotice] = useState(null) // { kind, text, reload }
  const [search, setSearch] = useState('')
  const loadCount = useRef(0)
  const allowed = access.isAdmin && access.website

  const load = useCallback(async () => {
    const mine = loadCount.current + 1
    loadCount.current = mine
    setIsLoading(true)
    setLoadError('')
    try {
      const data = await loadWebsiteOrder(request)
      if (loadCount.current !== mine) return
      setOrder(data)
      setSlugs(data.slugs)
    } catch (error) {
      if (loadCount.current !== mine) return
      setLoadError(describeProjectError(error, 'Unable to load the order of the projects. Please try again.'))
    } finally {
      if (loadCount.current === mine) setIsLoading(false)
    }
  }, [request])

  useEffect(() => {
    if (!allowed) return undefined
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [allowed, load])

  const back = (
    <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={onBack} type="button">
      <Icon name="arrowLeft" />
      Back to projects
    </button>
  )

  if (!allowed) {
    return (
      <>
        <PageHeader actions={back} crumb="Project Management" title="Website order" />
        <p className="adm-notice">
          <Icon name="lock" />
          <span>
            {access.website
              ? <><b>Administrators only.</b> Only an administrator can change the order of the projects on the website.</>
              : <><b>Not switched on.</b> The website side of projects is not switched on yet.</>}
          </span>
        </p>
      </>
    )
  }

  if (loadError && !order) {
    return (
      <>
        <PageHeader actions={back} crumb="Project Management" title="Website order" />
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{loadError}</span>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={load} type="button">Try again</button>
        </div>
      </>
    )
  }

  if (!order) {
    return (
      <>
        <PageHeader actions={back} crumb="Project Management" title="Website order" />
        <p className="adm-empty" role="status" style={{ borderTop: 0 }}>Loading…</p>
      </>
    )
  }

  const { first, rest, restTotal } = orderLists(order.projects, slugs, search)
  const changed = !sameOrder(slugs, order.slugs)
  const locked = isSaving || isLoading || !order.ready
  const hasRoom = orderHasRoom(slugs)
  const change = (next) => {
    setNotice(null)
    setSlugs(next)
  }

  const save = async () => {
    setIsSaving(true)
    setNotice(null)
    try {
      const saved = await saveWebsiteOrder(request, order.updatedAt, first.map((project) => project.slug))
      setOrder({ ...order, slugs: saved.slugs, updatedAt: saved.updatedAt })
      setSlugs(saved.slugs)
      setNotice({ kind: 'success', text: 'Order saved. The website shows it now.' })
    } catch (error) {
      setNotice({
        kind: 'error',
        text: describeProjectError(error, 'The order could not be saved. Nothing on the website changed. Please try again.'),
        reload: error?.code === 'ORDER_CHANGED',
      })
    } finally {
      setIsSaving(false)
    }
  }

  const reload = async () => {
    setNotice(null)
    await load()
  }

  return (
    <>
      <PageHeader
        actions={back}
        crumb="Project Management"
        description="Choose the projects visitors see first. Every other project follows, newest first."
        title="Website order"
      />

      {!order.ready && (
        <p className="adm-notice adm-po-wait" id="project-order-not-ready">
          <Icon name="info" />
          <span><b>Not ready yet.</b> The database needs a small addition before an order can be saved. Until then the website shows the newest project first.</span>
        </p>
      )}

      <section aria-labelledby="project-order-first" className="adm-po-sect">
        <div className="adm-po-h">
          <h2 id="project-order-first">Shown first</h2>
          <small aria-live="polite" id="project-order-summary">{orderSummary(first.length, order.projects.length)}</small>
        </div>
        {first.length === 0 ? (
          <p className="adm-po-none" id="project-order-empty">
            Nothing is placed by hand. Add a project from the list below to put it first.
          </p>
        ) : (
          <ol className="adm-po-list" id="project-order-placed">
            {first.map((project, index) => (
              <li data-slug={project.slug} key={project.slug}>
                <span aria-hidden="true" className="n">{String(index + 1).padStart(2, '0')}</span>
                <Cover project={project} />
                <span className="nm">
                  <b>{project.title}</b>
                  <small>{index === 0 ? ['Featured project', orderFacts(project)].filter(Boolean).join(' · ') : orderFacts(project)}</small>
                </span>
                <span className="act">
                  <button
                    aria-label={`Move ${project.title} earlier`}
                    className="adm-po-btn"
                    disabled={locked || index === 0}
                    onClick={() => change(moveInOrder(slugs, project.slug, -1))}
                    title="Earlier"
                    type="button"
                  >
                    <Icon name="arrowUp" />
                  </button>
                  <button
                    aria-label={`Move ${project.title} later`}
                    className="adm-po-btn is-down"
                    disabled={locked || index === first.length - 1}
                    onClick={() => change(moveInOrder(slugs, project.slug, 1))}
                    title="Later"
                    type="button"
                  >
                    <Icon name="arrowUp" />
                  </button>
                  <button
                    aria-label={`Remove ${project.title} from the projects shown first`}
                    className="adm-btn adm-btn-text adm-btn-sm"
                    disabled={locked}
                    onClick={() => change(takeFromOrder(slugs, project.slug))}
                    type="button"
                  >
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <div className="adm-po-save" id="project-order-save">
        <button className="adm-btn adm-btn-bronze" disabled={locked || !changed} onClick={save} type="button">
          {isSaving ? 'Saving…' : 'Save order'}
        </button>
        {changed && !isSaving && (
          <button className="adm-btn adm-btn-text adm-btn-sm" disabled={locked} onClick={() => change(order.slugs)} type="button">
            Undo changes
          </button>
        )}
        <span aria-live="polite" className="st">
          {changed && !notice ? 'Not saved yet. The website still shows the earlier order.' : ''}
        </span>
      </div>
      {notice && (
        <div className={`adm-alert adm-alert-row ${notice.kind === 'success' ? 'is-success' : 'is-error'}`} id="project-order-notice" role={notice.kind === 'success' ? 'status' : 'alert'}>
          <span>{notice.text}</span>
          {notice.reload && (
            <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={reload} type="button">Reload</button>
          )}
        </div>
      )}

      <section aria-labelledby="project-order-rest" className="adm-po-sect">
        <div className="adm-po-h">
          <h2 id="project-order-rest">Everything else</h2>
          <small>Newest first</small>
        </div>
        {restTotal > 8 && (
          <label className="adm-search adm-po-search">
            <span className="sr-only">Search the other projects</span>
            <Icon name="search" />
            <input
              className="adm-input"
              maxLength={80}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by name, type or place"
              type="search"
              value={search}
            />
          </label>
        )}
        {rest.length === 0 ? (
          <p className="adm-po-none">
            {restTotal === 0
              ? (order.projects.length === 0 ? 'No project is published yet.' : 'Every published project is placed above.')
              : 'No project matches the search.'}
          </p>
        ) : (
          <ul className="adm-po-list is-rest" id="project-order-others">
            {rest.map((project) => (
              <li data-slug={project.slug} key={project.slug}>
                <Cover project={project} />
                <span className="nm">
                  <b>{project.title}</b>
                  <small>{orderFacts(project)}</small>
                </span>
                <span className="act">
                  <button
                    aria-label={`Show ${project.title} first of all`}
                    className="adm-btn adm-btn-text adm-btn-sm"
                    disabled={locked || !hasRoom}
                    onClick={() => change(placeInOrder(slugs, project.slug, { atFront: true }))}
                    type="button"
                  >
                    To the top
                  </button>
                  <button
                    aria-label={`Add ${project.title} to the projects shown first`}
                    className="adm-btn adm-btn-soft adm-btn-sm"
                    disabled={locked || !hasRoom}
                    onClick={() => change(placeInOrder(slugs, project.slug))}
                    type="button"
                  >
                    <Icon name="plus" />
                    Add
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

export default ProjectWebsiteOrder
