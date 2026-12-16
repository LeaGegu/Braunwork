import assert from 'node:assert/strict'
import test from 'node:test'
import { customerEmailRows, featureRows, invitationRow, videoRow } from './systemText.js'

const allText = (row) => `${row.status} ${row.text ?? ''}`

test('no invitation since the start: said honestly, never "working"', () => {
  const row = invitationRow(null, '2026-12-16T10:00:00Z')
  assert.equal(row.state, 'unknown')
  assert.match(row.text, /No staff invitation has been sent since the backend last started/)
  assert.doesNotMatch(allText(row), /working|connected/i)
})

test('a sent invitation is "accepted", with its time, and not proof of delivery', () => {
  const row = invitationRow({ outcome: 'sent', at: '2026-12-16T10:05:00Z' }, '2026-12-16T10:00:00Z')
  assert.equal(row.state, 'ok')
  assert.equal(row.status, 'Last attempt accepted')
  assert.match(row.text, /does not prove that the email arrived/)
  assert.match(row.text, /2026/)
  assert.doesNotMatch(allText(row), /working|connected/i)
})

test('a failed invitation and an existing account', () => {
  assert.equal(invitationRow({ outcome: 'failed', at: '2026-12-16T10:05:00Z' }).state, 'problem')
  assert.equal(invitationRow({ outcome: 'already_exists', at: '2026-12-16T10:05:00Z' }).status, 'Last attempt refused')
})

test('switches: on only when the backend says true', () => {
  const rows = featureRows({ website: true, projects: true, portfolio: false, customers: true })
  assert.deepEqual(rows.map((r) => [r.key, r.state]), [['website', 'on'], ['projects', 'on'], ['portfolio', 'off'], ['customers', 'on'], ['activity', 'off']])
})

test('video tools: found, missing, unknown', () => {
  assert.equal(videoRow({ available: true, checked_at: '2026-12-16T10:00:00Z' }).state, 'ok')
  assert.equal(videoRow({ available: false }).state, 'problem')
  assert.equal(videoRow(null).state, 'unknown')
})

test('customer email is separate, and a linked mailbox is not shown as working email', () => {
  const linked = customerEmailRows({ connected: true, mailboxEmail: 'mailbox@example.test' }, true)
  assert.equal(linked.mailbox.status, 'Mailbox linked')
  assert.match(linked.mailbox.text, /does not show that customer emails are delivered/)
  assert.doesNotMatch(allText(linked.mailbox), /working|connected/i)
  assert.equal(customerEmailRows({ connected: false }, true).mailbox.state, 'off')
  assert.equal(customerEmailRows({ error: true }, false).mailbox.state, 'unknown')
  assert.equal(customerEmailRows({ connected: false }, false).worker.state, 'off')
})
