import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeProjectStatuses,
  describeFollowUpTime,
  isFollowUpData,
  loadFollowUps,
  loadRecentInquiries,
  localDayWindow,
  moreLabel,
  needsAttention,
  openInquiryCount,
  pluralize,
  projectOverview,
} from './dashboard.js'

const item = (overrides = {}) => ({
  id: '30000000-0000-4000-8000-000000000001',
  name: 'Ana Sample',
  subject: 'Sample kitchen inquiry',
  status: 'waiting',
  follow_up_at: '2026-12-16T03:00:00.000Z',
  follow_up_note: 'Call back',
  ...overrides,
})
const followUps = (overrides = {}) => ({
  overdue: { count: 2, items: [item(), item({ follow_up_note: null })] },
  today: { count: 0, items: [] },
  upcoming: { count: 9, items: [item()] },
  upcoming_days: 7,
  ...overrides,
})
const jsonResponse = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

test('the day window runs from local midnight to the next local midnight', () => {
  const now = new Date(2026, 11, 16, 18, 45, 12)
  const { dayStart, dayEnd } = localDayWindow(now)
  const start = new Date(dayStart)
  const end = new Date(dayEnd)
  assert.deepEqual([start.getFullYear(), start.getMonth(), start.getDate(), start.getHours(), start.getMinutes()], [2026, 11, 16, 0, 0])
  assert.deepEqual([end.getFullYear(), end.getMonth(), end.getDate(), end.getHours()], [2026, 11, 17, 0])
  const hours = (end - start) / 3_600_000
  assert.ok(hours >= 23 && hours <= 25)
  assert.match(dayStart, /Z$/)
})

test('follow-ups are asked for with the local day and checked before use', async () => {
  const calls = []
  const request = async (address) => { calls.push(address); return jsonResponse(200, { success: true, data: followUps() }) }
  const now = new Date(2026, 11, 16, 9, 0)
  const data = await loadFollowUps(request, now)
  assert.equal(data.upcoming.count, 9)
  const url = new URL(calls[0], 'http://x')
  assert.equal(url.pathname, '/api/admin/inquiries/follow-ups')
  assert.deepEqual([...url.searchParams.keys()], ['day_start', 'day_end'])
  assert.equal(url.searchParams.get('day_start'), localDayWindow(now).dayStart)
})

test('a refused or malformed follow-up answer becomes a plain error', async () => {
  await assert.rejects(loadFollowUps(async () => jsonResponse(503, { success: false })), /Unable to load follow-ups/)
  await assert.rejects(loadFollowUps(async () => ({ ok: true, status: 200, json: async () => { throw new Error('x') } })), /could not be read/)
  await assert.rejects(loadFollowUps(async () => jsonResponse(200, { success: true, data: followUps({ today: { count: 0 } }) })), /could not be read/)
})

test('follow-up data must have counts, at most that many items and readable items', () => {
  assert.equal(isFollowUpData(followUps()), true)
  assert.equal(isFollowUpData(null), false)
  assert.equal(isFollowUpData(followUps({ overdue: { count: 1, items: [item(), item()] } })), false)
  assert.equal(isFollowUpData(followUps({ overdue: { count: -1, items: [] } })), false)
  assert.equal(isFollowUpData(followUps({ overdue: { count: 1, items: [item({ follow_up_at: 'soon' })] } })), false)
  assert.equal(isFollowUpData(followUps({ overdue: { count: 1, items: [item({ name: null })] } })), false)
})

test('recent inquiries: the newest five, through the normal inquiry list', async () => {
  const calls = []
  const rows = Array.from({ length: 7 }, (_, index) => ({ id: String(index) }))
  const request = async (address) => {
    calls.push(address)
    return jsonResponse(200, { success: true, data: rows, pagination: { page: 1, limit: 5, total: 7, totalPages: 2 } })
  }
  const recent = await loadRecentInquiries(request)
  assert.equal(recent.length, 5)
  const url = new URL(calls[0], 'http://x')
  assert.equal(url.pathname, '/api/admin/inquiries')
  assert.equal(url.searchParams.get('limit'), '5')
  assert.equal(url.searchParams.get('sort'), 'newest')
})

test('active projects are Planning, Ongoing and On hold; Completed and Cancelled are not', () => {
  assert.deepEqual([...activeProjectStatuses], ['planning', 'ongoing', 'on_hold'])
  assert.deepEqual(projectOverview({ total: 9, planning: 2, ongoing: 3, on_hold: 1, completed: 2, cancelled: 1 }), {
    total: 9, active: 6, planning: 2, ongoing: 3, onHold: 1, completed: 2, cancelled: 1,
  })
  assert.equal(projectOverview(null).active, 0)
  assert.equal(projectOverview({ planning: 'x', ongoing: 1 }).active, 1)
})

test('follow-up times read differently per group', () => {
  const now = new Date(2026, 11, 16, 18, 0)
  assert.match(describeFollowUpTime(new Date(2026, 11, 16, 15, 0).toISOString(), 'today', now, 'en-US'), /^Today · 3:00\sPM$/)
  assert.match(describeFollowUpTime(new Date(2026, 11, 12, 9, 0).toISOString(), 'overdue', now, 'en-US'), /^4 days overdue · was Sat, Dec 12$/)
  assert.match(describeFollowUpTime(new Date(2026, 11, 15, 23, 0).toISOString(), 'overdue', now, 'en-US'), /^1 day overdue/)
  assert.match(describeFollowUpTime(new Date(2026, 11, 18, 10, 30).toISOString(), 'upcoming', now, 'en-US'), /^Fri, Dec 18 · 10:30\sAM$/)
  assert.equal(describeFollowUpTime('soon', 'today', now), 'Date unavailable')
})

test('small wording helpers', () => {
  assert.equal(moreLabel(9, 5), 'and 4 more')
  assert.equal(moreLabel(2, 2), '')
  assert.equal(pluralize(1, 'customer'), '1 customer')
  assert.equal(pluralize(0, 'customer'), '0 customers')
})

test('counts open inquiries as new, in progress and waiting', () => {
  assert.equal(openInquiryCount({ total: 9, new: 2, in_progress: 3, waiting: 1, resolved: 2, archived: 1 }), 6)
  assert.equal(openInquiryCount(null), 0)
  assert.equal(openInquiryCount({ new: -1, in_progress: 'x', waiting: 4 }), 4)
})

test('needs attention: new inquiries, overdue and today reminders, held emails', () => {
  const data = {
    overdue: { count: 6, items: [item({ id: 'a' }), item({ id: 'b' }), item({ id: 'c' }), item({ id: 'd' }), item({ id: 'e' })] },
    today: { count: 1, items: [item({ id: 'f' })] },
    upcoming: { count: 2, items: [item({ id: 'g' }), item({ id: 'h' })] },
  }
  const result = needsAttention({ summary: { new: 3 }, followUps: data, heldCount: 2 })
  assert.equal(result.newCount, 3)
  assert.equal(result.dueCount, 7)
  assert.deepEqual(result.due.map((entry) => entry.id), ['a', 'b', 'c', 'd', 'e'])
  assert.ok(result.due.every((entry) => entry.group === 'overdue'))
  assert.equal(result.dueMore, 'and 2 more')
  assert.equal(result.heldCount, 2)
  assert.equal(result.any, true)
  // Upcoming reminders are not "needs attention".
  assert.ok(!result.due.some((entry) => entry.id === 'g'))
})

test('needs attention is empty when nothing is due', () => {
  const none = { overdue: { count: 0, items: [] }, today: { count: 0, items: [] }, upcoming: { count: 3, items: [] } }
  const result = needsAttention({ summary: { new: 0 }, followUps: none, heldCount: 0 })
  assert.equal(result.any, false)
  assert.equal(result.dueMore, '')
  assert.equal(needsAttention().any, false)
})
