// W1 website-access switch in Staff Management: what to show for each staff
// member. The server only sends can_manage_website while W1 is switched on,
// so nothing W1-related is shown otherwise. The backend and the database
// enforce every rule again; this only decides what the page offers.

// True when the server sent the website-access flag (W1 is on).
export function hasWebsiteAccessInfo(staff) {
  return Array.isArray(staff) && staff.some((member) => typeof member?.can_manage_website === 'boolean')
}

// Returns { badge, badgeTone, action, reason } for one staff member.
// action: 'grant' | 'remove' | null. reason explains a missing action.
export function websiteAccessControl(member, currentUserId) {
  if (member.role === 'admin') {
    return {
      badge: 'Website: administrator',
      badgeTone: 'is-admin',
      action: null,
      reason: 'Administrators always have website access; it cannot be switched.',
    }
  }
  const enabled = member.can_manage_website === true
  if (member.id === currentUserId) {
    return { badge: enabled ? 'Website access' : 'No website access', badgeTone: '', action: null, reason: 'You cannot change your own website access.' }
  }
  if (enabled) {
    return { badge: 'Website access', badgeTone: 'is-active', action: 'remove', reason: null }
  }
  if (!member.is_active) {
    return {
      badge: 'No website access',
      badgeTone: 'is-inactive',
      action: null,
      reason: 'Activate this account before giving website access.',
    }
  }
  return { badge: 'No website access', badgeTone: '', action: 'grant', reason: null }
}

// What the page says after a failed change. A refusal (4xx) is shown as is.
// Anything else may have been applied: the user reloads to check, and the
// change is never retried automatically.
export function describeWebsiteAccessError(error) {
  const status = typeof error?.status === 'number' ? error.status : 0
  if (status >= 400 && status < 500) {
    return { unknown: false, message: error.message }
  }
  if (status === 503 && /unknown/i.test(error?.message ?? '')) {
    return { unknown: true, message: error.message }
  }
  if (status === 503 && /not enabled/i.test(error?.message ?? '')) {
    return { unknown: false, message: error.message }
  }
  return {
    unknown: true,
    message: 'The result of this change is unknown. Reload the staff list to check before trying again.',
  }
}
