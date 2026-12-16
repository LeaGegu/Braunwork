import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import ConfirmationDialog from '../components/ConfirmationDialog.jsx'
import { useAuth } from '../auth/useAuth.js'
import AdminLayout from './AdminLayout.jsx'
import { Avatar, PageHeader } from './AdminUi.jsx'
import {
  inviteStaffMember,
  loadStaffProfiles,
  setStaffProjectsAccess,
  setStaffWebsiteAccess,
  updateStaffMember,
} from './staffManagementApi.js'
import { hasProjectsAccessInfo, projectsAccessControl } from './staffProjectsAccess.js'
import {
  describeWebsiteAccessError,
  hasWebsiteAccessInfo,
  websiteAccessControl,
} from './staffWebsiteAccess.js'

// embedded: shown as the Team tab of Settings (no page frame of its own).
function StaffManagement({ embedded = false }) {
  const { user, staffProfile, request } = useAuth()
  const [staff, setStaff] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [inviteForm, setInviteForm] = useState({
    email: '',
    full_name: '',
    role: 'staff',
    can_manage_inquiries: false,
  })
  const [editingId, setEditingId] = useState(null)
  const [editForm, setEditForm] = useState(null)
  const [accessBusyId, setAccessBusyId] = useState(null)
  const [removeAccessFor, setRemoveAccessFor] = useState(null)
  const showWebsiteAccess = hasWebsiteAccessInfo(staff)
  const [removeProjectsFor, setRemoveProjectsFor] = useState(null)
  const showProjectsAccess = hasProjectsAccessInfo(staff)

  const activeAdmins = useMemo(
    () => staff.filter(
      (member) => member.role === 'admin' && member.is_active,
    ).length,
    [staff],
  )

  const loadStaff = useCallback(async () => {
    setIsLoading(true)
    setLoadError('')
    try {
      setStaff(await loadStaffProfiles(request))
    } catch (error) {
      setLoadError(error.message)
    } finally {
      setIsLoading(false)
    }
  }, [request])

  useEffect(() => {
    const timer = setTimeout(loadStaff, 0)
    return () => clearTimeout(timer)
  }, [loadStaff])

  if (staffProfile.role !== 'admin') {
    return <Navigate replace to="/admin" />
  }

  const handleInvite = async (event) => {
    event.preventDefault()
    setNotice('')
    setLoadError('')
    setIsSaving(true)
    try {
      await inviteStaffMember(request, inviteForm)
      setInviteForm({
        email: '',
        full_name: '',
        role: 'staff',
        can_manage_inquiries: false,
      })
      setNotice('Invitation sent successfully.')
      await loadStaff()
    } catch (error) {
      setLoadError(error.message)
    } finally {
      setIsSaving(false)
    }
  }

  const startEditing = (member) => {
    setNotice('')
    setEditingId(member.id)
    setEditForm({
      full_name: member.full_name,
      role: member.role,
      is_active: member.is_active,
      can_manage_inquiries: member.can_manage_inquiries,
    })
  }

  const handleUpdate = async (event) => {
    event.preventDefault()
    if (!editingId || !editForm) {
      return
    }
    setNotice('')
    setLoadError('')
    setIsSaving(true)
    try {
      const updatedProfile = await updateStaffMember(
        request,
        editingId,
        editingId === user.id
          ? { full_name: editForm.full_name }
          : editForm,
      )
      setStaff((current) => current.map((member) =>
        member.id === updatedProfile.id ? updatedProfile : member,
      ))
      setEditingId(null)
      setEditForm(null)
      setNotice('Staff account updated successfully.')
      // W1: a role or status change can reset website access in the
      // database, so reload the list to show the current permissions.
      if (showWebsiteAccess || showProjectsAccess) {
        await loadStaff()
      }
    } catch (error) {
      setLoadError(error.message)
    } finally {
      setIsSaving(false)
    }
  }

  // W1: one change per click, never retried. Afterwards the list is reloaded
  // from the server so the shown permissions are the stored ones.
  const changeWebsiteAccess = async (member, enabled) => {
    if (accessBusyId) {
      return
    }
    setNotice('')
    setLoadError('')
    setAccessBusyId(member.id)
    const name = member.full_name || 'this staff member'
    try {
      await setStaffWebsiteAccess(request, member.id, enabled)
      setRemoveAccessFor(null)
      setNotice(enabled
        ? `Website access given to ${name}.`
        : `Website access removed from ${name}.`)
      await loadStaff()
    } catch (error) {
      setRemoveAccessFor(null)
      setLoadError(describeWebsiteAccessError(error).message)
    } finally {
      setAccessBusyId(null)
    }
  }

  // Projects: one change per click. Afterwards the list is reloaded from
  // the server so the shown permissions are the stored ones.
  const changeProjectsAccess = async (member, enabled) => {
    if (accessBusyId) {
      return
    }
    setNotice('')
    setLoadError('')
    setAccessBusyId(member.id)
    const name = member.full_name || 'this staff member'
    try {
      await setStaffProjectsAccess(request, member.id, enabled)
      setRemoveProjectsFor(null)
      setNotice(enabled
        ? `${name} can now create and edit projects.`
        : `${name} can now only view projects.`)
      await loadStaff()
    } catch (error) {
      setRemoveProjectsFor(null)
      setLoadError(error.message)
    } finally {
      setAccessBusyId(null)
    }
  }

  const Frame = embedded ? Fragment : AdminLayout

  return (
    <Frame>
      {!embedded && <PageHeader
        actions={(
          <span className="adm-badge is-admin">
            <Icon name="shield" />
            {staff.length} {staff.length === 1 ? 'staff account' : 'staff accounts'}
          </span>
        )}
        crumb="Administration"
        description="Invite staff, maintain account access, and manage inquiry permissions."
        title="Staff Management"
      />}

      {notice && (
        <p className="adm-alert is-success" role="status">
          {notice}
        </p>
      )}
      {loadError && (
        <div className="adm-alert is-error adm-alert-row" role="alert">
          <span>{loadError}</span>
          <button
            className="adm-btn adm-btn-soft adm-btn-sm"
            onClick={loadStaff}
            type="button"
          >
            Try again
          </button>
        </div>
      )}

      <section aria-labelledby="invite-heading" className="adm-card adm-invite" style={{ marginTop: '18px' }}>
        <div className="adm-card-h" style={{ padding: 0 }}>
          <h2 id="invite-heading">Invite a staff member</h2>
          <small>New account</small>
        </div>
        <form className="adm-inv-grid" onSubmit={handleInvite}>
          <label>
            <span className="adm-label">Full name</span>
            <input
              autoComplete="name"
              className="adm-input"
              maxLength={120}
              onChange={(event) => setInviteForm((current) => ({
                ...current,
                full_name: event.target.value,
              }))}
              required
              value={inviteForm.full_name}
            />
          </label>
          <label>
            <span className="adm-label">Email address</span>
            <input
              autoComplete="email"
              className="adm-input"
              maxLength={254}
              onChange={(event) => setInviteForm((current) => ({
                ...current,
                email: event.target.value,
              }))}
              required
              type="email"
              value={inviteForm.email}
            />
          </label>
          <label>
            <span className="adm-label">Role</span>
            <select
              className="adm-select"
              onChange={(event) => setInviteForm((current) => ({
                ...current,
                role: event.target.value,
              }))}
              value={inviteForm.role}
            >
              <option value="staff">Staff</option>
              <option value="admin">Administrator</option>
            </select>
          </label>
          <label className="adm-check">
            <input
              checked={inviteForm.can_manage_inquiries}
              onChange={(event) => setInviteForm((current) => ({
                ...current,
                can_manage_inquiries: event.target.checked,
              }))}
              type="checkbox"
            />
            Can manage inquiries
          </label>
          <button
            className="adm-btn adm-btn-bronze"
            disabled={isSaving}
            type="submit"
          >
            {isSaving ? 'Sending invitation…' : 'Send invitation'}
          </button>
        </form>
      </section>

      <section aria-labelledby="staff-list-heading" className="adm-card" style={{ marginTop: '18px' }}>
        <div className="adm-card-h">
          <h2 id="staff-list-heading">Staff directory</h2>
          <small>
            {activeAdmins} active {activeAdmins === 1 ? 'administrator' : 'administrators'}
          </small>
        </div>
        <div style={{ height: '8px' }} />
        {isLoading ? (
          <p className="adm-empty" role="status">
            Loading staff accounts…
          </p>
        ) : staff.length === 0 ? (
          <p className="adm-empty">
            No staff accounts are available.
          </p>
        ) : (
          <ul className="adm-staff-list">
            {staff.map((member) => {
              const isSelf = member.id === user.id
              const editing = editingId === member.id
              const isLastActiveAdmin = member.role === 'admin' &&
                member.is_active &&
                activeAdmins <= 1

              return (
                <li className="adm-srow" key={member.id}>
                  {editing && editForm ? (
                    <form className="adm-edit-grid" onSubmit={handleUpdate}>
                      <label>
                        <span className="adm-label">Full name</span>
                        <input
                          className="adm-input"
                          maxLength={120}
                          onChange={(event) => setEditForm((current) => ({
                            ...current,
                            full_name: event.target.value,
                          }))}
                          required
                          value={editForm.full_name}
                        />
                      </label>
                      <label>
                        <span className="adm-label">Role</span>
                        <select
                          className="adm-select"
                          disabled={isSelf || isLastActiveAdmin}
                          onChange={(event) => setEditForm((current) => ({
                            ...current,
                            role: event.target.value,
                          }))}
                          value={editForm.role}
                        >
                          <option value="staff">Staff</option>
                          <option value="admin">Administrator</option>
                        </select>
                      </label>
                      <label>
                        <span className="adm-label">Status</span>
                        <select
                          className="adm-select"
                          disabled={isSelf || isLastActiveAdmin}
                          onChange={(event) => setEditForm((current) => ({
                            ...current,
                            is_active: event.target.value === 'active',
                          }))}
                          value={editForm.is_active ? 'active' : 'inactive'}
                        >
                          <option value="active">Active</option>
                          <option value="inactive">Inactive</option>
                        </select>
                      </label>
                      <label className="adm-check">
                        <input
                          checked={editForm.can_manage_inquiries}
                          disabled={isSelf}
                          onChange={(event) => setEditForm((current) => ({
                            ...current,
                            can_manage_inquiries: event.target.checked,
                          }))}
                          type="checkbox"
                        />
                        Manage inquiries
                      </label>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
                        <button
                          className="adm-btn adm-btn-dark adm-btn-sm"
                          disabled={isSaving}
                          type="submit"
                        >
                          Save
                        </button>
                        <button
                          className="adm-btn adm-btn-soft adm-btn-sm"
                          onClick={() => {
                            setEditingId(null)
                            setEditForm(null)
                          }}
                          type="button"
                        >
                          Cancel
                        </button>
                      </div>
                      {isSelf && (
                        <p className="full">
                          Your role, inquiry permission, and account status cannot be changed here.
                        </p>
                      )}
                    </form>
                  ) : (
                    <div
                      className={`view ${
                        (showWebsiteAccess && websiteAccessControl(member, user.id).action) ||
                        (showProjectsAccess && projectsAccessControl(member, user.id).action)
                          ? 'has-website-action'
                          : ''
                      }`}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="who">
                          <Avatar
                            name={member.full_name || 'Unnamed staff member'}
                            tone={member.role === 'admin' ? 'gold' : 'dark'}
                          />
                          <b>
                            {member.full_name || 'Unnamed staff member'}
                            {isSelf && <span className="adm-you">You</span>}
                          </b>
                        </div>
                        <div className="badges">
                          <span className={`adm-badge ${member.role === 'admin' ? 'is-admin' : ''}`}>
                            {member.role === 'admin' ? 'Administrator' : 'Staff'}
                          </span>
                          <span className={`adm-badge ${member.is_active ? 'is-active' : 'is-inactive'}`}>
                            {member.is_active ? 'Active' : 'Inactive'}
                          </span>
                          <span className="adm-badge">
                            {member.can_manage_inquiries
                              ? 'Can manage inquiries'
                              : 'No inquiry management'}
                          </span>
                          {showWebsiteAccess && (
                            <span className={`adm-badge ${websiteAccessControl(member, user.id).badgeTone}`}>
                              {websiteAccessControl(member, user.id).badge}
                            </span>
                          )}
                          {showProjectsAccess && (
                            <span className={`adm-badge ${projectsAccessControl(member, user.id).badgeTone}`}>
                              {projectsAccessControl(member, user.id).badge}
                            </span>
                          )}
                        </div>
                        {showWebsiteAccess && member.role !== 'admin' && !member.is_active &&
                          websiteAccessControl(member, user.id).action === null && (
                          <p className="adm-help">{websiteAccessControl(member, user.id).reason}</p>
                        )}
                      </div>
                      <div className="adm-srow-acts">
                        {showWebsiteAccess && websiteAccessControl(member, user.id).action === 'grant' && (
                          <button
                            className="adm-btn adm-btn-soft adm-btn-sm"
                            disabled={Boolean(accessBusyId)}
                            onClick={() => changeWebsiteAccess(member, true)}
                            type="button"
                          >
                            {accessBusyId === member.id ? 'Saving…' : 'Give website access'}
                          </button>
                        )}
                        {showWebsiteAccess && websiteAccessControl(member, user.id).action === 'remove' && (
                          <button
                            className="adm-btn adm-btn-soft adm-btn-sm"
                            disabled={Boolean(accessBusyId)}
                            onClick={() => setRemoveAccessFor(member)}
                            type="button"
                          >
                            Remove website access
                          </button>
                        )}
                        {showProjectsAccess && projectsAccessControl(member, user.id).action === 'grant' && (
                          <button
                            className="adm-btn adm-btn-soft adm-btn-sm"
                            disabled={Boolean(accessBusyId)}
                            onClick={() => changeProjectsAccess(member, true)}
                            type="button"
                          >
                            {accessBusyId === member.id ? 'Saving…' : 'Give project access'}
                          </button>
                        )}
                        {showProjectsAccess && projectsAccessControl(member, user.id).action === 'remove' && (
                          <button
                            className="adm-btn adm-btn-soft adm-btn-sm"
                            disabled={Boolean(accessBusyId)}
                            onClick={() => setRemoveProjectsFor(member)}
                            type="button"
                          >
                            Remove project access
                          </button>
                        )}
                        <button
                          className="adm-btn adm-btn-soft adm-btn-sm"
                          onClick={() => startEditing(member)}
                          type="button"
                        >
                          Manage
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        <div className="adm-protect">
          <Icon name="shield" />
          Your own role, inquiry permission, and account status cannot be changed here. The last active administrator is protected.
          {showWebsiteAccess && ' Website access is for staff only (administrators always have it) and is removed automatically when a role or status changes.'}
          {showProjectsAccess && ' Every active staff member can view projects; project access lets a staff member create and edit them (administrators always can).'}
        </div>
      </section>
      <ConfirmationDialog
        confirmLabel="Remove website access"
        description={`${removeAccessFor?.full_name || 'This staff member'} will no longer be able to edit website drafts.`}
        isProcessing={Boolean(accessBusyId)}
        onCancel={() => setRemoveAccessFor(null)}
        onConfirm={() => changeWebsiteAccess(removeAccessFor, false)}
        open={Boolean(removeAccessFor)}
        processingLabel="Removing…"
        title="Remove website access?"
        warning="Their saved drafts stay in the version history. You can give access again later."
      />
      <ConfirmationDialog
        confirmLabel="Remove project access"
        description={`${removeProjectsFor?.full_name || 'This staff member'} will no longer be able to create or edit projects or their photos.`}
        isProcessing={Boolean(accessBusyId)}
        onCancel={() => setRemoveProjectsFor(null)}
        onConfirm={() => changeProjectsAccess(removeProjectsFor, false)}
        open={Boolean(removeProjectsFor)}
        processingLabel="Removing…"
        title="Remove project access?"
        warning="They can still view every project. You can give access again later."
      />
      {!embedded && <p className="adm-foot">Braunwork Builders Corporation · Admin workspace</p>}
    </Frame>
  )
}

export default StaffManagement
