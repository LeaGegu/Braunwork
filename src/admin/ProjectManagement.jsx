import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import { useAuth } from '../auth/useAuth.js'
import {
  projectLimits,
  projectTypeLabel,
  projectTypes,
} from '../../shared/projectSpec.js'
import AdminLayout from './AdminLayout.jsx'
import { PageHeader } from './AdminUi.jsx'
import ProjectDetails from './ProjectDetails.jsx'
import ProjectForm from './ProjectForm.jsx'
import ProjectStatusBadge from './ProjectStatusBadge.jsx'
import ProjectWebsiteOrder from './ProjectWebsiteOrder.jsx'
import { loadProjects, loadProjectsAccess, loadProjectSummary } from './projectsApi.js'
import {
  describeProjectDates,
  describeProjectError,
  describeProjectListEmpty,
  initialProjectFilters,
  pageCount,
  projectSortOptions,
  projectSummaryTiles,
} from './projects.js'

// Internal project management: overview (counts, search, filters, list),
// one project's details with its photos, the create/edit form, and for
// administrators the order of the projects on the website. What a
// person may do comes from the server (`access`); the server and the
// database check every request again.
function ProjectManagement() {
  const { request } = useAuth()
  const navigate = useNavigate()
  const { projectId } = useParams()
  const [access, setAccess] = useState(null)
  const [accessError, setAccessError] = useState('')
  const [filters, setFilters] = useState(initialProjectFilters)
  const [searchInput, setSearchInput] = useState('')
  const [page, setPage] = useState(1)
  const [list, setList] = useState({ items: [], total: 0, page_size: 20 })
  const [isLoading, setIsLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [summary, setSummary] = useState(null)
  const [createdNotice, setCreatedNotice] = useState(null) // { id, text }
  const listRequest = useRef(0)

  const checkAccess = useCallback(async () => {
    setAccessError('')
    try {
      setAccess(await loadProjectsAccess(request))
    } catch (error) {
      setAccessError(describeProjectError(error, 'Unable to check project access. Please try again.'))
    }
  }, [request])

  useEffect(() => {
    const timer = setTimeout(checkAccess, 0)
    return () => clearTimeout(timer)
  }, [checkAccess])

  const loadList = useCallback(async () => {
    const mine = listRequest.current + 1
    listRequest.current = mine
    setIsLoading(true)
    setListError('')
    try {
      const data = await loadProjects(request, { ...filters, page })
      if (listRequest.current !== mine) return
      setList(data)
    } catch (error) {
      if (listRequest.current !== mine) return
      setListError(describeProjectError(error, 'Unable to load projects. Please try again.'))
    } finally {
      if (listRequest.current === mine) setIsLoading(false)
    }
  }, [request, filters, page])

  const loadSummary = useCallback(async () => {
    try {
      setSummary(await loadProjectSummary(request))
    } catch {
      setSummary(null) // the tiles then show a dash; the list reports failures
    }
  }, [request])

  const ready = access?.enabled === true
  const showingList = ready && !projectId

  // The list is loaded when it is shown, when a filter or the page changes,
  // and again after coming back from a project.
  useEffect(() => {
    if (!showingList) return undefined
    const timer = setTimeout(loadList, 0)
    return () => clearTimeout(timer)
  }, [showingList, loadList])

  useEffect(() => {
    if (!showingList) return undefined
    const timer = setTimeout(loadSummary, 0)
    return () => clearTimeout(timer)
  }, [showingList, loadSummary])

  // The list is marked as loading at once, so the old rows are never shown
  // next to a new filter or page number.
  const applyFilters = (next) => {
    setIsLoading(true)
    setPage(1)
    setFilters(next)
  }

  const changePage = (next) => {
    setIsLoading(true)
    setPage(next)
  }

  const handleSearch = (event) => {
    event.preventDefault()
    applyFilters({ ...filters, search: searchInput.trim() })
  }

  const clearFilters = () => {
    setSearchInput('')
    applyFilters(initialProjectFilters)
  }

  const backToList = () => {
    setCreatedNotice(null)
    navigate('/admin/projects')
  }

  if (accessError) {
    return (
      <AdminLayout>
        <PageHeader crumb="Project Management" title="Projects" />
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{accessError}</span>
          <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={checkAccess} type="button">Try again</button>
        </div>
      </AdminLayout>
    )
  }

  if (!access) {
    return (
      <AdminLayout>
        <PageHeader crumb="Project Management" title="Projects" />
        <p className="adm-empty" role="status" style={{ borderTop: 0 }}>Loading…</p>
      </AdminLayout>
    )
  }

  if (!access.enabled) {
    return (
      <AdminLayout>
        <PageHeader crumb="Project Management" title="Projects" />
        <p className="adm-notice">
          <Icon name="info" />
          <span><b>Project management is not switched on yet.</b> It becomes available once the administrator has set it up.</span>
        </p>
      </AdminLayout>
    )
  }

  if (projectId === 'new') {
    return (
      <AdminLayout>
        {access.canEdit ? (
          <ProjectForm
            onCancel={backToList}
            onSaved={(saved) => {
              setCreatedNotice({ id: saved.id, text: 'Project created. You can add photos below.' })
              navigate(`/admin/projects/${encodeURIComponent(saved.id)}`, { replace: true })
            }}
            request={request}
          />
        ) : (
          <>
            <PageHeader crumb="Project Management" title="New project" />
            <p className="adm-notice">
              <Icon name="lock" />
              <span><b>No project access.</b> Ask an administrator for project access (Settings → Team) to create projects.</span>
            </p>
            <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={backToList} style={{ marginTop: '16px' }} type="button">
              Back to projects
            </button>
          </>
        )}
      </AdminLayout>
    )
  }

  if (projectId === 'website-order') {
    return (
      <AdminLayout>
        <ProjectWebsiteOrder access={access} onBack={backToList} request={request} />
      </AdminLayout>
    )
  }

  if (projectId) {
    return (
      <AdminLayout>
        <ProjectDetails
          access={access}
          initialNotice={createdNotice?.id === projectId ? createdNotice.text : ''}
          key={projectId}
          onBack={backToList}
          projectId={projectId}
          request={request}
        />
      </AdminLayout>
    )
  }

  const totalPages = pageCount(list.total, list.page_size)
  const empty = describeProjectListEmpty(filters)
  const countText = `${list.total} ${list.total === 1 ? 'project' : 'projects'}`
  const filtersActive = Boolean(searchInput || filters.search || filters.status || filters.type || filters.sort !== initialProjectFilters.sort)

  return (
    <AdminLayout>
      <PageHeader
        actions={(access.canEdit || (access.isAdmin && access.website)) && (
          <div className="adm-po-actions">
            {access.isAdmin && access.website && (
              <button className="adm-btn adm-btn-soft" id="projects-website-order" onClick={() => navigate('/admin/projects/website-order')} type="button">
                Website order
              </button>
            )}
            {access.canEdit && (
              <button className="adm-btn adm-btn-bronze" onClick={() => navigate('/admin/projects/new')} type="button">
                <Icon name="plus" />
                New project
              </button>
            )}
          </div>
        )}
        crumb="Project Management"
        title="Projects"
      />

      {!access.canEdit && (
        <p className="adm-notice" style={{ marginBottom: '16px' }}>
          <Icon name="lock" />
          <span><b>View only.</b> You can look at every project. Ask an administrator for project access to create or edit them.</span>
        </p>
      )}

      <section aria-label="Projects by status" className="adm-stats">
        {projectSummaryTiles(summary).map((tile) => (
          <button
            aria-pressed={filters.status === tile.key}
            className={`adm-card adm-stat adm-p-stat ${tile.total ? 'is-total' : ''}`}
            key={tile.key || 'all'}
            onClick={() => applyFilters({ ...filters, status: tile.key })}
            title={tile.total ? 'Show all projects' : `Show ${tile.label} projects`}
            type="button"
          >
            <span className="k">{tile.label}</span>
            <b>{tile.count ?? '–'}</b>
          </button>
        ))}
      </section>

      <section aria-label="Project list and filters">
        <form className="adm-p-filters" onSubmit={handleSearch}>
          <label className="adm-search">
            <span className="sr-only">Search by name</span>
            <Icon name="search" />
            <input
              className="adm-input"
              maxLength={projectLimits.search}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search projects by name"
              type="search"
              value={searchInput}
            />
          </label>
          <label>
            <span className="sr-only">Type</span>
            <select
              className="adm-select"
              onChange={(event) => applyFilters({ ...filters, type: event.target.value })}
              value={filters.type}
            >
              <option value="">All types</option>
              {projectTypes.map((type) => (
                <option key={type.key} value={type.key}>{type.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Sort</span>
            <select
              className="adm-select"
              onChange={(event) => applyFilters({ ...filters, sort: event.target.value })}
              value={filters.sort}
            >
              {projectSortOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <button className="sr-only" type="submit">Search</button>
          {filtersActive && (
            <button className="adm-btn adm-btn-text adm-btn-sm" onClick={clearFilters} type="button">
              Clear
            </button>
          )}
        </form>

        <div aria-busy={isLoading} className="adm-card adm-list">
          <div aria-hidden="true" className="adm-p-row-head">
            <span>Project</span>
            <span>Type</span>
            <span>Status</span>
            <span>Dates</span>
            <span>Photos</span>
            <span />
          </div>
          {listError ? (
            <div className="adm-empty" role="alert">
              <p style={{ margin: 0, color: 'var(--brown)' }}>{listError}</p>
              <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={loadList} style={{ marginTop: '14px' }} type="button">
                Try again
              </button>
            </div>
          ) : isLoading ? (
            <p className="adm-empty" role="status">Loading projects…</p>
          ) : list.items.length === 0 ? (
            <div className="adm-empty">
              <b>{empty.title}</b>
              <p style={{ margin: '6px 0 0' }}>{empty.text}</p>
              {access.canEdit && !filters.search && !filters.status && !filters.type && (
                <button className="adm-btn adm-btn-dark adm-btn-sm" onClick={() => navigate('/admin/projects/new')} style={{ marginTop: '14px' }} type="button">
                  <Icon name="plus" />
                  Create the first project
                </button>
              )}
            </div>
          ) : (
            <ul>
              {list.items.map((project) => (
                <li key={project.id}>
                  <button
                    className="adm-p-row"
                    onClick={() => navigate(`/admin/projects/${encodeURIComponent(project.id)}`)}
                    type="button"
                  >
                    <span className="nm">
                      <b>{project.name}</b>
                      <small>{project.location || 'No location set'}</small>
                    </span>
                    <span className="ty"><span className="adm-cat">{projectTypeLabel(project.project_type)}</span></span>
                    <span className="st"><ProjectStatusBadge status={project.status} /></span>
                    <span className="dt">{describeProjectDates(project)}</span>
                    <span className="ph" title={`${project.photo_count} ${project.photo_count === 1 ? 'photo' : 'photos'}`}>
                      <Icon name="image" />
                      {project.photo_count}
                    </span>
                    <Icon className="chev" name="chevron" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="adm-pager">
            <span aria-live="polite">
              {isLoading ? 'Loading…' : countText}
              {!isLoading && totalPages > 0 && <> · Page {page} of {totalPages}</>}
            </span>
            <div className="b">
              <button
                className="adm-btn adm-btn-soft adm-btn-sm"
                disabled={isLoading || page <= 1}
                onClick={() => changePage(Math.max(1, page - 1))}
                type="button"
              >
                Previous
              </button>
              <button
                className="adm-btn adm-btn-soft adm-btn-sm"
                disabled={isLoading || page >= totalPages}
                onClick={() => changePage(page + 1)}
                type="button"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      </section>
    </AdminLayout>
  )
}

export default ProjectManagement
