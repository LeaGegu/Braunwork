// Dashboard: what the overview page reads and how it words it. Every read
// goes through the signed-in person's own session; the backend and the
// database decide what they may see. The Dashboard never changes anything.

import { loadInquiryPage } from './inquiryList.js'

export const dashboardListSize = 5

// "Active" projects: everything that is not finished or stopped.
export const activeProjectStatuses = Object.freeze(['planning', 'ongoing', 'on_hold'])

export const followUpGroups = Object.freeze([
  { key: 'overdue', label: 'Overdue', empty: 'Nothing overdue.' },
  { key: 'today', label: 'Due today', empty: 'Nothing due today.' },
  { key: 'upcoming', label: 'Next 7 days', empty: 'Nothing in the next 7 days.' },
])

// The viewer's own calendar day as two instants: local midnight to the
// next local midnight (23 or 25 hours on a clock-change day).
export function localDayWindow(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return { dayStart: start.toISOString(), dayEnd: end.toISOString() }
}

const isCount = (value) => Number.isSafeInteger(value) && value >= 0
const isText = (value) => typeof value === 'string'

function isFollowUpItem(item) {
  return item !== null &&
    typeof item === 'object' &&
    isText(item.id) &&
    isText(item.name) &&
    isText(item.subject) &&
    isText(item.status) &&
    isText(item.follow_up_at) &&
    Number.isFinite(Date.parse(item.follow_up_at)) &&
    (item.follow_up_note === null || isText(item.follow_up_note))
}

export function isFollowUpData(data) {
  return data !== null &&
    typeof data === 'object' &&
    followUpGroups.every(({ key }) =>
      isCount(data[key]?.count) &&
      Array.isArray(data[key]?.items) &&
      data[key].items.length <= data[key].count &&
      data[key].items.every(isFollowUpItem)
    )
}

export async function loadFollowUps(request, now = new Date()) {
  const { dayStart, dayEnd } = localDayWindow(now)
  const query = new URLSearchParams({ day_start: dayStart, day_end: dayEnd })
  const response = await request(`/api/admin/inquiries/follow-ups?${query}`)
  if (!response.ok) {
    throw new Error('Unable to load follow-ups right now.')
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The follow-ups could not be read.')
  }
  if (payload?.success !== true || !isFollowUpData(payload.data)) {
    throw new Error('The follow-ups could not be read.')
  }
  return payload.data
}

export async function loadRecentInquiries(request) {
  const { inquiries } = await loadInquiryPage(request, 1, dashboardListSize, { sort: 'newest' })
  return inquiries.slice(0, dashboardListSize)
}

// Project counts for the Dashboard from the Projects summary.
export function projectOverview(summary) {
  const count = (key) => (isCount(summary?.[key]) ? summary[key] : 0)
  return {
    total: count('total'),
    active: activeProjectStatuses.reduce((sum, status) => sum + count(status), 0),
    planning: count('planning'),
    ongoing: count('ongoing'),
    onHold: count('on_hold'),
    completed: count('completed'),
    cancelled: count('cancelled'),
  }
}

const dayNumber = (date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000

// How a follow-up's time reads in its group, in the viewer's time zone.
export function describeFollowUpTime(value, group, now = new Date(), locale = undefined) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return 'Date unavailable'
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(date)
  if (group === 'today') return `Today · ${time}`
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(date)
  if (group === 'overdue') {
    const late = Math.max(1, dayNumber(now) - dayNumber(date))
    return `${late} ${late === 1 ? 'day' : 'days'} overdue · was ${day}`
  }
  return `${day} · ${time}`
}

// "and 3 more" under a group that shows only its first few.
export function moreLabel(count, shown) {
  const more = count - shown
  return more > 0 ? `and ${more} more` : ''
}

export function pluralize(count, one, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`
}

// Open inquiries: new, in progress and waiting (the page's New and In
// progress); the same set as the Open view of Inquiry Management.
export function openInquiryCount(summary) {
  const count = (key) => (isCount(summary?.[key]) ? summary[key] : 0)
  return count('new') + count('in_progress') + count('waiting')
}

// What someone has to act on now: new inquiries nobody has started,
// reminders that are overdue or due today, and (administrators) received
// emails waiting for a decision. Upcoming reminders are listed apart.
export function needsAttention({ summary = null, followUps = null, heldCount = 0 } = {}) {
  const newCount = isCount(summary?.new) ? summary.new : 0
  const overdue = followUps?.overdue ?? { count: 0, items: [] }
  const today = followUps?.today ?? { count: 0, items: [] }
  const due = [
    ...overdue.items.map((item) => ({ ...item, group: 'overdue' })),
    ...today.items.map((item) => ({ ...item, group: 'today' })),
  ]
  const dueCount = overdue.count + today.count
  const held = isCount(heldCount) ? heldCount : 0
  return {
    newCount,
    due: due.slice(0, dashboardListSize),
    dueCount,
    dueMore: moreLabel(dueCount, Math.min(due.length, dashboardListSize)),
    heldCount: held,
    any: newCount > 0 || dueCount > 0 || held > 0,
  }
}
