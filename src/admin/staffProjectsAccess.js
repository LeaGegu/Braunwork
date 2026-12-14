// Project-access switch in Staff Management: what to show for each staff
// member. The server only sends can_manage_projects while Projects is
// switched on, so nothing about it is shown otherwise. Every active staff
// member can VIEW projects; this switch is about creating and editing. The
// backend and the database enforce every rule again.

// True when the server sent the project-access flag (Projects is on).
export function hasProjectsAccessInfo(staff) {
  return Array.isArray(staff) && staff.some((member) => typeof member?.can_manage_projects === 'boolean')
}

// Returns { badge, badgeTone, action, reason } for one staff member.
// action: 'grant' | 'remove' | null. reason explains a missing action.
export function projectsAccessControl(member, currentUserId) {
  if (member.role === 'admin') {
    return {
      badge: 'Projects: administrator',
      badgeTone: 'is-admin',
      action: null,
      reason: 'Administrators can always create and edit projects.',
    }
  }
  const enabled = member.can_manage_projects === true
  const badge = enabled ? 'Can edit projects' : 'Projects: view only'
  if (member.id === currentUserId) {
    return { badge, badgeTone: '', action: null, reason: 'You cannot change your own project access.' }
  }
  if (enabled) {
    return { badge, badgeTone: 'is-active', action: 'remove', reason: null }
  }
  if (!member.is_active) {
    return { badge, badgeTone: 'is-inactive', action: null, reason: 'Activate this account before giving project access.' }
  }
  return { badge, badgeTone: '', action: 'grant', reason: null }
}
