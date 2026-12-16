// Settings → Activity: one history entry in plain words. Pure functions
// (tested in activityText.test.js).
//
// Customers and projects are named by their CURRENT name (the database
// looks it up when the history is read; the history itself stores only
// their ID). A change of their name is shown only as "name changed".
// Staff are named as they were called at that moment.
import { projectStatusLabel, projectTypeLabel } from '../../shared/projectSpec.js'

const websitePages = {
  home: 'Home', about: 'About', services: 'Services', materials: 'Materials', process: 'Process',
  reviews: 'Reviews', photos: 'Photos & video', contact: 'Contact', footer: 'Footer',
}
const roleLabel = (role) => (role === 'admin' ? 'Administrator' : role === 'staff' ? 'Staff' : 'Unknown')
const inquiryStatus = (status) => (typeof status === 'string' && status
  ? status.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
  : 'Unknown')
const text = (value) => (typeof value === 'string' ? value : '')
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const oldNew = (change, format = (v) => (v === null || v === undefined || v === '' ? 'empty' : String(v))) =>
  (isRecord(change) ? `${format(change.old)} → ${format(change.new)}` : '')
const formatDate = (value) => (value === null || value === undefined || value === '' ? 'no date' : String(value))

export const activityKinds = Object.freeze({
  staff: 'Staff',
  project: 'Project',
  customer: 'Customer',
  website_page: 'Website',
  inquiry: 'Inquiry',
})

function projectChanges(changes) {
  const lines = []
  if (changes.name === 'changed') lines.push('Name changed')
  if (changes.project_type) lines.push(`Type: ${oldNew(changes.project_type, projectTypeLabel)}`)
  if (changes.location === 'changed') lines.push('Location changed')
  if (changes.start_date) lines.push(`Start date: ${oldNew(changes.start_date, formatDate)}`)
  if (changes.expected_completion_date) lines.push(`Expected completion: ${oldNew(changes.expected_completion_date, formatDate)}`)
  if (changes.actual_completion_date) lines.push(`Actual completion: ${oldNew(changes.actual_completion_date, formatDate)}`)
  if (changes.description === 'changed') lines.push('Description changed')
  if (changes.internal_notes === 'changed') lines.push('Internal notes changed')
  return lines
}

function customerChanges(changes) {
  const lines = []
  if (changes.name === 'changed') lines.push('Name changed')
  if (changes.company === 'changed') lines.push('Company changed')
  if (changes.location === 'changed') lines.push('Location changed')
  if (changes.notes === 'changed') lines.push('Notes changed')
  if (isRecord(changes.contact)) {
    const kind = changes.contact.kind === 'phone' ? 'A phone number' : changes.contact.kind === 'email' ? 'An email address' : 'A contact'
    const how = { added: 'added', changed: 'changed', removed: 'removed' }[changes.contact.change] ?? 'changed'
    lines.push(`${kind} was ${how}`)
  }
  return lines
}

// { kind, title, details: string[] }
export function describeActivity(entry) {
  const label = text(entry?.target_label) || 'record'
  const changes = isRecord(entry?.changes) ? entry.changes : {}
  const kind = activityKinds[entry?.target_type] ?? 'Other'
  const said = (title, details = []) => ({ kind, title, details: details.filter(Boolean) })
  switch (entry?.action) {
    case 'staff_invited':
      return said(`Invited ${label}`, [`Role: ${roleLabel(changes.role)}`,
        changes.can_manage_inquiries === true ? 'Can manage inquiries' : 'Cannot manage inquiries'])
    case 'staff_name_changed':
      return said(`Changed a staff member's name to ${label}`, [isRecord(changes.full_name) ? `Name: ${oldNew(changes.full_name)}` : ''])
    case 'staff_role_changed':
      return said(`Changed the role of ${label}`, [`Role: ${oldNew(changes.role, roleLabel)}`])
    case 'staff_activated': return said(`Activated ${label}`)
    case 'staff_deactivated': return said(`Deactivated ${label}`)
    case 'staff_inquiry_access_granted': return said(`Gave ${label} inquiry access`)
    case 'staff_inquiry_access_removed': return said(`Removed inquiry access from ${label}`)
    case 'staff_project_access_granted': return said(`Gave ${label} project access`)
    case 'staff_project_access_removed': return said(`Removed project access from ${label}`)
    case 'staff_website_access_granted': return said(`Gave ${label} website access`)
    case 'staff_website_access_removed': return said(`Removed website access from ${label}`)
    case 'staff_website_access_auto_removed':
      return said(`Website access of ${label} was removed automatically`, ['Their account was deactivated or their role changed'])
    case 'project_created':
      return said(`Created project ${label}`, [changes.project_type ? `Type: ${projectTypeLabel(changes.project_type)}` : '',
        changes.status ? `Status: ${projectStatusLabel(changes.status)}` : ''])
    case 'project_updated': return said(`Edited project ${label}`, projectChanges(changes))
    case 'project_status_changed':
      return said(`Changed the status of project ${label}`, [`Status: ${oldNew(changes.status, projectStatusLabel)}`])
    case 'project_published':
      return said(`Published project ${label} on the website`, [changes.public_title ? `Public title: ${changes.public_title}` : '',
        changes.address ? `Address: /portfolio/${changes.address}` : ''])
    case 'project_website_updated':
      return said(`Published changes to the website page of project ${label}`, [
        isRecord(changes.public_title) ? `Public title: ${oldNew(changes.public_title)}` : '',
        isRecord(changes.address) ? `Address: ${oldNew(changes.address)}` : ''])
    case 'project_unpublished':
      return said(`Took project ${label} off the website`, [changes.public_title ? `Public title was: ${changes.public_title}` : ''])
    case 'customer_created': return said(`Created customer ${label}`)
    case 'customer_updated': return said(`Edited customer ${label}`, customerChanges(changes))
    case 'customer_archived': return said(`Archived customer ${label}`)
    case 'customer_restored': return said(`Restored customer ${label}`)
    case 'website_published':
      return said(`Published the website section ${websitePages[entry?.target_id] ?? websitePages[label] ?? label}`)
    case 'inquiry_status_changed':
      return said(`Changed the status of inquiry “${label}”`, [`Status: ${oldNew(changes.status, inquiryStatus)}`])
    default:
      return said('Other activity')
  }
}

// "16 Dec 2026, 6:03 PM" in the viewer's own time zone.
export function formatActivityTime(value, locale = 'en-PH') {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date)
}

// "Load more" pages by position. If something is recorded while the list is
// open, every older entry moves down one place, so the next page can repeat
// entries already shown: keep each entry once (by its key).
export function appendActivityPage(current, next) {
  const seen = new Set(current.map((entry) => entry.entry_key))
  return [...current, ...next.filter((entry) => !seen.has(entry.entry_key))]
}

// Where the entry's record can be opened, if anywhere.
export function activityLink(entry) {
  const id = text(entry?.target_id)
  if (!/^[0-9a-f-]{36}$/i.test(id)) return entry?.target_type === 'website_page' ? '/admin/website' : null
  switch (entry?.target_type) {
    case 'project': return `/admin/projects/${id}`
    case 'customer': return `/admin/customers/${id}`
    case 'inquiry': return `/admin/inquiries/${id}`
    case 'staff': return '/admin/settings/team'
    default: return null
  }
}
