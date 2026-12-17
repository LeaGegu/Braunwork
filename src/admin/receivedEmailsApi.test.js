import assert from 'node:assert/strict'
import test from 'node:test'
import { decideHeldEmail, holdReasonText, loadHeldEmails } from './receivedEmailsApi.js'
import { describeConfirmation, describeDelivery } from './inquiryList.js'

const ID = '00000000-0000-4000-8000-000000000601'
const INQUIRY = '00000000-0000-4000-8000-000000000101'
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

test('held emails: Gmail mode (EMAIL_RESEND_OFF) and non-admins hide the panel', async () => {
  assert.deepEqual(await loadHeldEmails(async () => json(503, { code: 'EMAIL_RESEND_OFF' })), { enabled: false, emails: [] })
  assert.deepEqual(await loadHeldEmails(async () => json(403, {})), { enabled: false, emails: [] })
  assert.deepEqual(await loadHeldEmails(async () => json(404, {})), { enabled: false, emails: [] })
  await assert.rejects(() => loadHeldEmails(async () => json(503, {})), /Unable to load/)
  await assert.rejects(() => loadHeldEmails(async () => json(401, {})), /session has expired/)
})

test('held emails: rows are normalised and unknown fields dropped', async () => {
  const result = await loadHeldEmails(async (url) => {
    assert.equal(url, '/api/admin/received-emails')
    return json(200, {
      success: true,
      emails: [
        { id: ID, sender_email: 'a@b.test', subject: 'Hi', text_body: 'Body', hold_reason: 'unknown_code', inquiry_id: null, spf: 'pass', dkim: null, dmarc: 'fail', attachments: [{ filename: 'a.pdf', size: 5, id: 'x' }], html_body: '<script>' },
        { id: 'not-a-uuid' },
      ],
    })
  })
  assert.equal(result.enabled, true)
  assert.equal(result.emails.length, 1)
  const [email] = result.emails
  assert.equal(email.holdReason, 'unknown_code')
  assert.equal(email.inquiryId, null)
  assert.deepEqual(email.auth, { spf: 'pass', dkim: null, dmarc: 'fail' })
  assert.deepEqual(email.attachments, [{ filename: 'a.pdf', size: 5 }])
  assert.equal('html_body' in email, false)
  assert.ok(holdReasonText[email.holdReason])
})

test('held emails: decisions send only the allowed fields', async () => {
  const bodies = []
  const request = async (url, init) => {
    assert.equal(url, `/api/admin/received-emails/${ID}/decision`)
    bodies.push(JSON.parse(init.body))
    return json(200, { success: true, attachments: { stored: 1, skipped: 0, pending: 0 } })
  }
  assert.deepEqual(await decideHeldEmail(request, ID, { decision: 'attach', inquiryId: INQUIRY }), {
    decision: 'attach', attachments: { stored: 1, skipped: 0, pending: 0 },
  })
  await decideHeldEmail(request, ID, { decision: 'reject' })
  assert.deepEqual(bodies, [{ decision: 'attach', inquiry_id: INQUIRY }, { decision: 'reject' }])
  await assert.rejects(() => decideHeldEmail(request, ID, { decision: 'reject', inquiryId: INQUIRY }), /invalid/)
  await assert.rejects(() => decideHeldEmail(request, 'x', { decision: 'reject' }), /invalid/)
  await assert.rejects(() => decideHeldEmail(async () => json(409, {}), ID, { decision: 'reject' }), /already decided/)
  await assert.rejects(() => decideHeldEmail(async () => { throw new Error('net') }, ID, { decision: 'reject' }), /may not have been saved/)
})

test('delivery status: only messages that carry one get a label', () => {
  assert.equal(describeDelivery({ id: 'x' }), null)
  assert.equal(describeDelivery({ delivery: null }).label, 'Sent')
  assert.equal(describeDelivery({ delivery: { status: 'delivered' } }).label, 'Delivered')
  assert.equal(describeDelivery({ delivery: { status: 'bounced' } }).status, 'bounced')
  assert.equal(describeDelivery({ delivery: { status: 'weird' } }).status, 'unknown')
})

test('confirmation text: Resend wording never mentions the Gmail Sent folder', () => {
  for (const status of ['failed', 'uncertain', 'unconfirmed', 'rejected']) {
    const view = describeConfirmation({ status, errorCode: null, reference: null }, 'resend')
    assert.doesNotMatch(`${view.label} ${view.detail}`, /Gmail/)
  }
  assert.match(describeConfirmation({ status: 'uncertain', reference: null }).label, /Gmail/)
  assert.equal(describeConfirmation({ status: 'sent', errorCode: null }, 'resend').label, 'Sent')
})
