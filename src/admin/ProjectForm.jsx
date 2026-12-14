import { useEffect, useId, useMemo, useState } from 'react'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import Icon from '../components/Icon.jsx'
import {
  projectLimits,
  projectStatuses,
  projectStatusLabel,
  projectTypes,
} from '../../shared/projectSpec.js'
import { PageHeader } from './AdminUi.jsx'
import { createProject, updateProject } from './projectsApi.js'
import {
  describeProjectError,
  emptyProjectForm,
  isProjectFormDirty,
  projectChangesFromForm,
  projectFromForm,
  projectToForm,
} from './projects.js'

// The form for a new project (project: null) or for editing one.
function ProjectForm({ project = null, request, onSaved, onCancel, onReload }) {
  const formId = useId()
  const [form, setForm] = useState(() => (project ? projectToForm(project) : emptyProjectForm()))
  const [errors, setErrors] = useState({})
  const [failure, setFailure] = useState('')
  const [conflict, setConflict] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const isNew = !project
  const dirty = useMemo(() => isProjectFormDirty(form, project), [form, project])

  // Closing or reloading the tab with unsaved edits asks first.
  useEffect(() => {
    if (!dirty) return undefined
    const warn = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const setField = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }))
    setFailure('')
    setConflict(false)
    setErrors((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (isSaving) return
    setFailure('')
    setConflict(false)
    const checked = isNew ? projectFromForm(form) : projectChangesFromForm(form, project)
    if (Object.keys(checked.errors).length > 0) {
      setErrors(checked.errors)
      setFailure('Please check the marked fields.')
      return
    }
    if (!isNew && Object.keys(checked.changes).length === 0) {
      onCancel()
      return
    }
    setIsSaving(true)
    try {
      const saved = isNew
        ? await createProject(request, checked.project)
        : await updateProject(request, project.id, project.updated_at, checked.changes)
      onSaved(saved, isNew)
    } catch (error) {
      if (error.errors) setErrors(error.errors)
      if (error.status === 409) setConflict(true)
      setFailure(describeProjectError(error, 'The project could not be saved. Please try again.'))
    } finally {
      setIsSaving(false)
    }
  }

  const handleCancel = () => {
    if (dirty) setConfirmDiscard(true)
    else onCancel()
  }

  const field = (key) => ({
    'aria-describedby': errors[key] ? `${formId}-${key}-error` : undefined,
    'aria-invalid': errors[key] ? 'true' : undefined,
    id: `${formId}-${key}`,
  })
  const fieldError = (key) => errors[key] && (
    <p className="adm-field-error" id={`${formId}-${key}-error`} role="alert">{errors[key]}</p>
  )

  return (
    <>
      <button className="adm-back" onClick={handleCancel} type="button">
        <Icon name="arrowLeft" />
        {isNew ? 'All projects' : 'Back to the project'}
      </button>
      <PageHeader
        crumb="Project Management"
        description={isNew
          ? 'Only the name and the type are needed to start. Everything can be changed later.'
          : 'Change what you need, then save.'}
        title={isNew ? 'New project' : 'Edit project'}
      />

      <form className="adm-card adm-p-form" noValidate onSubmit={handleSubmit}>
        <div className="adm-p-grid">
          <div className="full">
            <label className="adm-label" htmlFor={`${formId}-name`}>Project name *</label>
            <input
              {...field('name')}
              autoComplete="off"
              className="adm-input"
              maxLength={projectLimits.name}
              onChange={(event) => setField('name', event.target.value)}
              value={form.name}
            />
            {fieldError('name')}
          </div>

          <div>
            <label className="adm-label" htmlFor={`${formId}-project_type`}>Project type *</label>
            <select
              {...field('project_type')}
              className="adm-select"
              onChange={(event) => setField('project_type', event.target.value)}
              value={form.project_type}
            >
              <option value="">Choose a type</option>
              {projectTypes.map((type) => (
                <option key={type.key} value={type.key}>{type.label}</option>
              ))}
            </select>
            {fieldError('project_type')}
          </div>

          <div>
            <label className="adm-label" htmlFor={`${formId}-status`}>Status</label>
            <select
              {...field('status')}
              className="adm-select"
              onChange={(event) => setField('status', event.target.value)}
              value={form.status}
            >
              {projectStatuses.map((status) => (
                <option key={status} value={status}>{projectStatusLabel(status)}</option>
              ))}
            </select>
            {fieldError('status')}
          </div>

          <div className="full">
            <label className="adm-label" htmlFor={`${formId}-location`}>Location</label>
            <input
              {...field('location')}
              autoComplete="off"
              className="adm-input"
              maxLength={projectLimits.location}
              onChange={(event) => setField('location', event.target.value)}
              placeholder="City or area"
              value={form.location}
            />
            {fieldError('location')}
          </div>

          <div>
            <label className="adm-label" htmlFor={`${formId}-start_date`}>Start date</label>
            <input
              {...field('start_date')}
              className="adm-input"
              max="2100-12-31"
              min="2000-01-01"
              onChange={(event) => setField('start_date', event.target.value)}
              type="date"
              value={form.start_date}
            />
            {fieldError('start_date')}
          </div>

          <div>
            <label className="adm-label" htmlFor={`${formId}-expected_completion_date`}>Expected completion</label>
            <input
              {...field('expected_completion_date')}
              className="adm-input"
              max="2100-12-31"
              min="2000-01-01"
              onChange={(event) => setField('expected_completion_date', event.target.value)}
              type="date"
              value={form.expected_completion_date}
            />
            {fieldError('expected_completion_date')}
          </div>

          <div>
            <label className="adm-label" htmlFor={`${formId}-actual_completion_date`}>Actual completion</label>
            <input
              {...field('actual_completion_date')}
              className="adm-input"
              max="2100-12-31"
              min="2000-01-01"
              onChange={(event) => setField('actual_completion_date', event.target.value)}
              type="date"
              value={form.actual_completion_date}
            />
            {fieldError('actual_completion_date')}
            <p className="adm-help">Leave empty until the project is finished.</p>
          </div>

          <div className="full">
            <label className="adm-label" htmlFor={`${formId}-description`}>Description</label>
            <textarea
              {...field('description')}
              className="adm-textarea"
              maxLength={projectLimits.description}
              onChange={(event) => setField('description', event.target.value)}
              rows={5}
              value={form.description}
            />
            {fieldError('description')}
          </div>

          <div className="full adm-p-private">
            <label className="adm-label" htmlFor={`${formId}-internal_notes`}>
              <Icon name="lock" />
              Internal notes (staff only)
            </label>
            <textarea
              {...field('internal_notes')}
              className="adm-textarea"
              maxLength={projectLimits.internalNotes}
              onChange={(event) => setField('internal_notes', event.target.value)}
              rows={5}
              value={form.internal_notes}
            />
            {fieldError('internal_notes')}
            <p className="adm-help">Never shown outside this admin workspace.</p>
          </div>
        </div>

        {isNew && (
          <p className="adm-help adm-p-form-note">Photos can be added after the project is saved.</p>
        )}

        {failure && (
          <div className="adm-alert is-error adm-alert-row" role="alert">
            <span>{failure}</span>
            {conflict && onReload && (
              <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={onReload} type="button">
                Reload the project
              </button>
            )}
          </div>
        )}

        <div className="adm-p-form-acts">
          <button className="adm-btn adm-btn-bronze" disabled={isSaving} type="submit">
            {isSaving ? 'Saving…' : isNew ? 'Create project' : 'Save changes'}
          </button>
          <button className="adm-btn adm-btn-soft" disabled={isSaving} onClick={handleCancel} type="button">
            Cancel
          </button>
        </div>
      </form>

      <ConfirmationDialog
        cancelLabel="Keep editing"
        confirmLabel="Discard changes"
        description={isNew ? 'This project has not been saved.' : 'Your edits to this project have not been saved.'}
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false)
          onCancel()
        }}
        open={confirmDiscard}
        title="Leave without saving?"
        warning="What you typed here will be lost."
      />
    </>
  )
}

export default ProjectForm
