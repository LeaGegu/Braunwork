// Checks the backend's Resend email code against the inquiry email script
// (M2) through a REAL PostgREST, the program Supabase puts in front of the
// database:
//
//   node tools/email-sql/stack-check-m2.mjs
//
// Real backend code (the store, the sending worker, the reply service, the
// received-email service and check, the inquiry, received-email and
// webhook routes) -> supabase-js -> PostgREST -> PostgreSQL with M2. What
// mocks cannot show: that every function name, parameter, column and
// right the code uses matches the SQL.
//
// Resend is a stand-in in this process's memory: it keeps every send by
// Idempotency-Key like the real service (same key + same body = the first
// result; same key + other body = 409) and can be told to time out AFTER
// "sending". Storage is a stand-in too. Every outgoing request that is not
// for the throwaway PostgREST is refused, so nothing can reach Resend,
// Supabase or anything else.
//
// Needs the bw-rehearsal-db container with M2 applied
// (tools/email-sql/rehearse-m2.mjs leaves it so). Starts one more throwaway
// container, bw-rehearsal-rest (the cached PostgREST image, no download),
// published on 127.0.0.1 only, and removes it at the end. Fake data only;
// random secrets kept in memory and never printed. Never the local
// Supabase stack, never the shared database.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'))
const { createClient } = requireBackend('@supabase/supabase-js')
const express = requireBackend('express')
const load = (file) => import(pathToFileURL(path.join(REPO, 'backend', file)).href)

const DB = 'bw-rehearsal-db'
const REST = 'bw-rehearsal-rest'
const REST_IMAGE = 'public.ecr.aws/supabase/postgrest:v16.6'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const INQ = '22222222-2222-4222-8222-222222222222'
const VIEWER = '44444444-4444-4444-8444-444444444444'
const REPLY_DOMAIN = 'reply.example.test'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 700) }) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const docker = (args, { input, env } = {}) => {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', windowsHide: true, env: { ...process.env, ...env } })
  return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const sql = (text, user = 'postgres') => docker(['exec', '-i', DB, 'psql', '-U', user, '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], { input: text })
const value = (text) => { const r = sql(text); if (r.status !== 0) throw new Error(r.err); return r.out }
const lit = (text) => (text === null || text === undefined ? 'NULL' : `'${String(text).replaceAll("'", "''")}'`)
const rowOf = (text) => { const out = value(`SELECT row_to_json(x) FROM (${text}) AS x;`); return out ? JSON.parse(out) : null }
const b64 = (v) => Buffer.from(v).toString('base64url')
const hmac = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('base64url')
function mint(secret, claims) {
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = b64(JSON.stringify({ iss: 'rehearsal', exp: Math.floor(Date.now() / 1000) + 3600, ...claims }))
  return `${head}.${body}.${hmac(secret, `${head}.${body}`)}`
}

function newInquiry(email, label) {
  const submission = crypto.randomUUID()
  value(`SET ROLE service_role; SELECT public.submit_public_inquiry_idempotent(${lit(submission)}, ${lit(`Stack ${label}`)}, ${lit(email)}, NULL,
    'Residential', ${lit(`Stack subject ${label}`)}, 'Stack check message');`)
  const inquiry = value(`SELECT inquiry_id FROM braunwork_private.public_inquiry_submissions WHERE submission_id = ${lit(submission)};`)
  return { submission, inquiry }
}
const job = (submission) => rowOf(`SELECT status, provider, provider_message_id, send_attempts, claim_action
  FROM braunwork_private.inquiry_confirmation_emails WHERE submission_id = ${lit(submission)}`)
const makeDue = () => value(`UPDATE braunwork_private.inquiry_confirmation_emails SET next_attempt_at = now() - interval '1 second'
  WHERE status IN ('pending', 'failed', 'uncertain'); UPDATE braunwork_private.inquiry_notices SET next_attempt_at = now() - interval '1 second'
  WHERE status IN ('pending', 'failed', 'uncertain');`)

// --- Resend stand-in --------------------------------------------------------
function fakeResend() {
  const byKey = new Map()
  const inbox = new Map()
  const files = new Map()
  const plan = [] // what the next sends do: 'ok' | 'timeout-after-send' | 'error-409' | 'error-422'
  let counter = 0
  return {
    byKey,
    inbox,
    files,
    plan,
    emailsSent: () => [...byKey.values()].length,
    async sendEmail(payload, { idempotencyKey }) {
      const { ResendRequestError } = await load('services/resendClient.js')
      const step = plan.shift() ?? 'ok'
      if (step === 'error-409') throw new ResendRequestError({ status: 409, errorName: 'concurrent_idempotent_requests' })
      if (step === 'error-422') throw new ResendRequestError({ status: 422, errorName: 'validation_error' })
      const body = JSON.stringify(payload)
      const earlier = byKey.get(idempotencyKey)
      if (earlier && earlier.body !== body) throw new ResendRequestError({ status: 409, errorName: 'invalid_idempotent_request' })
      if (!earlier) byKey.set(idempotencyKey, { id: `em_${++counter}`, body, payload, calls: 0 })
      const entry = byKey.get(idempotencyKey)
      entry.calls += 1
      if (step === 'timeout-after-send') throw new ResendRequestError({ status: 0, timedOut: true })
      return entry.id
    },
    async listReceivedEmails() {
      return { items: [...inbox.values()].map((e) => ({ id: e.id, to: e.to, created_at: e.created_at })), hasMore: false }
    },
    async getReceivedEmail(id) {
      const e = inbox.get(id)
      if (!e) { const { ResendRequestError } = await load('services/resendClient.js'); throw new ResendRequestError({ status: 404 }) }
      return e
    },
    async getReceivedAttachment(emailId, attId) { return { download_url: `https://files.example.test/${emailId}/${attId}` } },
    async downloadAttachment(url) {
      const bytes = files.get(url.split('/').slice(-2).join('/'))
      if (!bytes) { const { ResendRequestError } = await load('services/resendClient.js'); throw new ResendRequestError({ status: 404, code: 'DOWNLOAD_FAILED' }) }
      return bytes
    },
  }
}

function fakeStorage() {
  const objects = new Map()
  return {
    objects,
    from: (bucket) => ({
      upload: async (p, bytes) => {
        const key = `${bucket}/${p}`
        if (objects.has(key)) return { error: { statusCode: '409' } }
        objects.set(key, Buffer.from(bytes))
        return { error: null }
      },
      download: async (p) => ({ data: objects.has(`${bucket}/${p}`) ? new Blob([objects.get(`${bucket}/${p}`)]) : null, error: null }),
    }),
  }
}

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
  Buffer.from('IHDR'), Buffer.alloc(25), Buffer.from('IEND'), Buffer.alloc(4),
])

async function main() {
  const state = value(`SELECT concat_ws('/', to_regclass('public.inbound_emails') IS NOT NULL, to_regclass('braunwork_private.inquiry_notices') IS NOT NULL);`)
  if (state !== 't/t') throw new Error(`${DB} must be running with M2 applied, as rehearse-m2.mjs leaves it (found: ${state})`)
  if (docker(['image', 'inspect', REST_IMAGE]).status !== 0) throw new Error(`${REST_IMAGE} is not cached locally (no download is allowed)`)

  const password = crypto.randomBytes(24).toString('hex')
  const secret = crypto.randomBytes(48).toString('hex')
  if (sql(`ALTER ROLE authenticator PASSWORD '${password}';`, 'supabase_admin').status !== 0) throw new Error('could not prepare the API login role')
  docker(['rm', '-f', REST])
  const run = docker(['run', '-d', '--name', REST, '--pull', 'never', '-p', '127.0.0.1::3000',
    '-e', 'PGRST_DB_URI', '-e', 'PGRST_JWT_SECRET', '-e', 'PGRST_DB_SCHEMAS=public', '-e', 'PGRST_DB_ANON_ROLE=anon', REST_IMAGE], {
    env: { PGRST_DB_URI: `postgres://authenticator:${password}@${DB}:5432/postgres`, PGRST_JWT_SECRET: secret },
  })
  if (run.status !== 0) throw new Error(`PostgREST container did not start: ${run.err}`)
  const realFetch = globalThis.fetch
  try {
    const connect = docker(['network', 'connect', 'bw-rehearsal-net', REST])
    if (connect.status !== 0) throw new Error(`could not attach PostgREST to the rehearsal network: ${connect.err}`)
    const binding = docker(['port', REST, '3000/tcp']).out.split('\n').filter(Boolean)
    check('PostgREST is published on 127.0.0.1 only', binding.length === 1 && binding[0].startsWith('127.0.0.1:'), binding.join(','))
    const restUrl = `http://127.0.0.1:${Number(binding[0]?.split(':')[1])}`
    let appBase = null
    const refusedUrls = []
    globalThis.fetch = (input, init) => {
      const url = String(input instanceof Request ? input.url : input)
      if (url.startsWith(`${restUrl}/`)) return realFetch(url.replace(`${restUrl}/rest/v1/`, `${restUrl}/`), init)
      if (appBase && url.startsWith(appBase)) return realFetch(url, init)
      refusedUrls.push(url.slice(0, 40))
      return Promise.reject(new Error('stack check: request to another address refused'))
    }
    const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    const serviceKey = mint(secret, { role: 'service_role' })
    const anonKey = mint(secret, { role: 'anon' })
    const service = createClient(restUrl, serviceKey, { auth })
    const person = (sub) => createClient(restUrl, anonKey, { global: { headers: { Authorization: `Bearer ${mint(secret, { role: 'authenticated', sub })}` } }, auth })

    let ready = false
    for (let i = 0; i < 60 && !ready; i++) {
      const probe = await service.rpc('purge_rejected_inbound_emails', { p_retention_days: 30 })
      ready = !probe.error
      if (!ready) await sleep(500)
    }
    check('PostgREST answers', ready)
    if (!ready) return

    const { readEmailSettings } = await load('services/emailSettings.js')
    const { replyCodeFor, replyCodeHash } = await load('services/replyCodes.js')
    const { createResendEmailStore } = await load('services/resendEmailStore.js')
    const { createResendOutboundWorker } = await load('services/resendOutboundWorker.js')
    const { createResendReplyService } = await load('services/resendReplyService.js')
    const { createResendInboundService } = await load('services/resendInboundService.js')
    const { createResendInboundPoller } = await load('services/resendInboundPoller.js')
    const { createInquiryConfirmationQueueStore } = await load('services/inquiryConfirmationQueueStore.js')
    const { createInquiriesRouter } = await load('routes/inquiries.js')
    const { createReceivedEmailsRouter } = await load('routes/receivedEmails.js')
    const { createResendWebhookRouter } = await load('routes/resendWebhooks.js')

    const webhookSecret = `whsec_${crypto.randomBytes(24).toString('base64')}`
    const settings = readEmailSettings({
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: `re_stack_${crypto.randomBytes(8).toString('hex')}`,
      EMAIL_FROM_ADDRESS: 'inquiries@mail.example.test',
      EMAIL_REPLY_DOMAIN: REPLY_DOMAIN,
      EMAIL_REPLY_CODE_SECRET: crypto.randomBytes(32).toString('hex'),
      EMAIL_NOTICE_ADDRESS: 'office@example.test',
      RESEND_WEBHOOK_SECRET: webhookSecret,
      CONFIRMATION_MESSAGE_ID_DOMAIN: 'braunwork.invalid',
    })
    check('the stand-in settings are complete', settings.ready, settings.problems.join(','))
    const resend = fakeResend()
    const storage = fakeStorage()
    const quiet = { error() {} }
    const store = createResendEmailStore(service)
    const queueStore = createInquiryConfirmationQueueStore(service)
    const worker = createResendOutboundWorker({ settings, store, resend, purgeSubmissions: (d) => queueStore.purge(d), logger: quiet })
    const replyService = createResendReplyService({ settings, store, resend, logger: quiet })
    const inbound = createResendInboundService({ settings, store, resend, storageClient: storage, logger: quiet })
    const poller = createResendInboundPoller({ settings, resend, inbound, store, logger: quiet })

    // ---- Confirmations ----------------------------------------------------
    const one = newInquiry('stack-one@example.test', 'one')
    makeDue()
    let ran = await worker.runOnce()
    let j = job(one.submission)
    const sentOne = resend.byKey.get(`confirmation/${one.submission}`)
    check('confirmation: claimed through the Resend claim and recorded as sent with the Resend ID', j?.status === 'sent' && j.provider === 'resend'
      && j.provider_message_id === sentOne?.id, JSON.stringify([j, ran]))
    const code = replyCodeFor(settings.replyCodeSecret, one.inquiry)
    check('confirmation: Reply-To carries the inquiry\'s reply code', sentOne?.payload.reply_to === `reply+${code}@${REPLY_DOMAIN}`, sentOne?.payload.reply_to)
    check('confirmation: the code is registered in the database (hash only) before sending',
      value(`SELECT inquiry_id FROM braunwork_private.inquiry_reply_codes WHERE code_hash = ${lit(replyCodeHash(code))};`) === one.inquiry)
    check('notice: the new-inquiry notice was sent to the company address and recorded',
      rowOf(`SELECT status FROM braunwork_private.inquiry_notices WHERE inquiry_id = ${lit(one.inquiry)}`)?.status === 'sent'
      && resend.byKey.get(`notice/${one.inquiry}`)?.payload.to[0] === 'office@example.test')

    const two = newInquiry('stack-two@example.test', 'two')
    resend.plan.push('timeout-after-send')
    await worker.runOnce()
    j = job(two.submission)
    check('confirmation: a timeout after Resend sent it is recorded as uncertain', j?.status === 'uncertain', JSON.stringify(j))
    makeDue()
    await worker.runOnce()
    j = job(two.submission)
    const sentTwo = resend.byKey.get(`confirmation/${two.submission}`)
    check('confirmation: the repeat uses the same key and identical body; Resend returns the first email, nothing is sent twice',
      j?.status === 'sent' && j.provider_message_id === sentTwo?.id && sentTwo?.calls === 2, JSON.stringify([j, sentTwo?.calls]))

    const three = newInquiry('stack-three@example.test', 'three')
    resend.plan.push('error-422')
    await worker.runOnce()
    check('confirmation: a refusal (422) is recorded as failed, to be tried again', job(three.submission)?.status === 'failed', JSON.stringify(job(three.submission)))
    makeDue()
    await worker.runOnce()
    check('confirmation: and is sent on the next run', job(three.submission)?.status === 'sent', JSON.stringify(job(three.submission)))

    // ---- The backend's routes ---------------------------------------------
    const tokens = { 'admin-token': ADMIN, 'inq-token': INQ, 'viewer-token': VIEWER }
    const app = express()
    app.locals.supabase = { auth: { getUser: async (t) => (tokens[t] ? { data: { user: { id: tokens[t] } }, error: null } : { data: { user: null }, error: { code: 'bad_jwt' } }) } }
    app.locals.createAuthenticatedSupabaseClient = (t) => person(tokens[t])
    app.use('/api/webhooks/resend', createResendWebhookRouter({ webhookSecret, inbound, store, logger: quiet }))
    app.use('/api/admin/inquiries', createInquiriesRouter({
      storageClient: storage, replyService, confirmationStatusStore: queueStore, emailProvider: 'resend', logger: quiet,
    }))
    app.use('/api/admin/received-emails', createReceivedEmailsRouter({ enabled: true, inbound, logger: quiet }))
    const server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    appBase = `http://127.0.0.1:${server.address().port}`
    const call = (method, p, { token = 'inq-token', body, headers = {} } = {}) => fetch(`${appBase}${p}`, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) })
    const signed = (body, id = `msg_${crypto.randomBytes(6).toString('hex')}`) => {
      const ts = String(Math.floor(Date.now() / 1000))
      const key = Buffer.from(webhookSecret.slice(6), 'base64')
      const sig = crypto.createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64')
      return { 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': `v1,${sig}` }
    }
    try {
      // Staff reply, new conversation.
      const req1 = crypto.randomUUID()
      let r = await call('POST', `/api/admin/inquiries/${one.inquiry}/replies`, { body: { body: 'Thank you, we will call you.', request_id: req1 } })
      let body = await r.json()
      const reply1 = resend.byKey.get(`reply/${req1}`)
      check('reply: sent through the real route, reserved with the staff member\'s own token, recorded', r.status === 200 && body.replayed === false
        && rowOf(`SELECT provider, provider_message_id, sender_id FROM public.inquiry_messages WHERE id = ${lit(body.messageId)}`)?.provider_message_id === reply1?.id,
      JSON.stringify([r.status, body]))
      check('reply: goes to the inquiry email with the reply code, from the company address', reply1?.payload.to[0] === 'stack-one@example.test'
        && reply1.payload.reply_to === `reply+${code}@${REPLY_DOMAIN}` && reply1.payload.from.endsWith('<inquiries@mail.example.test>'))
      r = await call('POST', `/api/admin/inquiries/${one.inquiry}/replies`, { body: { body: 'Thank you, we will call you.', request_id: req1 } })
      body = await r.json()
      check('reply: the same request again is a replay, nothing new is sent', r.status === 200 && body.replayed === true && reply1.calls === 1, JSON.stringify(body))

      // Unsure send, then "Check delivery status" with the same request ID.
      const req2 = crypto.randomUUID()
      resend.plan.push('timeout-after-send')
      r = await call('POST', `/api/admin/inquiries/${one.inquiry}/replies`, { body: { body: 'Second message.', request_id: req2 } })
      body = await r.json()
      check('reply: a timeout answers 503 "outcome unknown"', r.status === 503 && body.outcomeUnknown === true, JSON.stringify([r.status, body]))
      check('reply: the attempt is stored as uncertain', rowOf(`SELECT status FROM public.email_reply_attempts WHERE request_id = ${lit(req2)}`)?.status === 'uncertain')
      r = await call('POST', `/api/admin/inquiries/${one.inquiry}/replies`, { body: { body: 'Second message.', request_id: req2 } })
      body = await r.json()
      const reply2 = resend.byKey.get(`reply/${req2}`)
      check('reply: "Check delivery status" repeats with the same key and records the one email', r.status === 200
        && reply2?.calls === 2 && value(`SELECT count(*) FROM public.inquiry_messages WHERE provider_message_id = ${lit(reply2?.id)};`) === '1', JSON.stringify([r.status, body]))
      r = await call('POST', `/api/admin/inquiries/${one.inquiry}/replies`, { token: 'viewer-token', body: { body: 'x', request_id: crypto.randomUUID() } })
      check('reply: staff without inquiry rights are refused (403)', r.status === 403)

      // ---- A customer replies -----------------------------------------------
      resend.inbox.set('in_1', {
        id: 'in_1', from: 'Stack One <Stack-One@Example.test>', to: [`reply+${code}@${REPLY_DOMAIN}`], subject: 'Re: Stack subject one',
        text: 'Here is the floor plan.', html: '<p>Here is the floor plan.</p>', created_at: new Date().toISOString(),
        headers: { 'message-id': '<customer-1@mail.example.test>', references: '<x@resend.dev>' },
        authentication: { spf: { result: 'pass' }, dkim: { result: 'pass' }, dmarc: { result: 'pass' } },
        attachments: [{ id: 'att_1', filename: 'plan.png', content_type: 'image/png', size: PNG.length }],
      })
      resend.files.set('in_1/att_1', PNG)
      // Someone else writes to the same reply address; and someone to an unknown code.
      resend.inbox.set('in_2', { id: 'in_2', from: 'stranger@example.test', to: [`reply+${code}@${REPLY_DOMAIN}`], subject: 'Hello', text: 'Who is this?',
        created_at: new Date().toISOString(), headers: {}, authentication: { spf: 'pass', dkim: 'pass' }, attachments: [] })
      resend.inbox.set('in_3', { id: 'in_3', from: 'spam@example.test', to: [`reply+${'0'.repeat(32)}@${REPLY_DOMAIN}`], subject: 'Offer', text: 'Buy now',
        created_at: new Date().toISOString(), headers: {}, authentication: {}, attachments: [] })
      resend.inbox.set('in_4', { id: 'in_4', from: 'x@example.test', to: ['someone@another.test'], subject: 'Not ours', text: '-', created_at: new Date().toISOString() })
      const polled = await poller.runOnce()
      check('received: the regular check processed the three reply-domain emails and skipped the other', polled.processed === 3, JSON.stringify(polled))
      const in1 = rowOf(`SELECT status, inquiry_id, message_id, text_body FROM public.inbound_emails WHERE provider_email_id = 'in_1'`)
      check('received: the customer\'s reply is attached to its inquiry (text kept on the message only)', in1?.status === 'attached'
        && in1.inquiry_id === one.inquiry && in1.text_body === null, JSON.stringify(in1))
      const m1 = rowOf(`SELECT inquiry_id, provider, rfc_message_id, sender_email, body FROM public.inquiry_messages WHERE id = ${lit(in1?.message_id)}`)
      check('received: stored as an inbound message with its own Message-ID', m1?.provider === 'resend' && m1.rfc_message_id === '<customer-1@mail.example.test>'
        && m1.sender_email === 'stack-one@example.test' && m1.body === 'Here is the floor plan.', JSON.stringify(m1))
      const att = rowOf(`SELECT mime_type, size_bytes, storage_path, provider_attachment_id FROM public.inquiry_attachments WHERE message_id = ${lit(in1?.message_id)}`)
      check('received: its attachment is checked, stored privately and recorded', att?.mime_type === 'image/png' && att.size_bytes === PNG.length
        && storage.objects.has(`inquiry-attachments/${att.storage_path}`), JSON.stringify(att))
      const held2 = rowOf(`SELECT status, hold_reason FROM public.inbound_emails WHERE provider_email_id = 'in_2'`)
      const held3 = rowOf(`SELECT status, hold_reason, inquiry_id FROM public.inbound_emails WHERE provider_email_id = 'in_3'`)
      check('received: an unknown sender and an unknown code are held', held2?.hold_reason === 'unknown_sender' && held3?.hold_reason === 'unknown_code'
        && held3.inquiry_id === null, JSON.stringify([held2, held3]))
      await poller.runOnce()
      check('received: a second check stores nothing twice', value(`SELECT count(*) FROM public.inbound_emails WHERE provider_email_id IN ('in_1','in_2','in_3','in_4');`) === '3'
        && value(`SELECT count(*) FROM public.inquiry_attachments WHERE message_id = ${lit(in1?.message_id)};`) === '1')

      // Staff answer the customer's email: threaded on its Message-ID.
      const detail = await (await call('GET', `/api/admin/inquiries/${one.inquiry}`)).json()
      const inboundMsg = detail.messages?.find((m) => m.id === in1?.message_id)
      check('detail: says Resend, lists the received email with its attachment', detail.email_provider === 'resend'
        && inboundMsg?.provider === 'resend' && inboundMsg.attachments?.length === 1, JSON.stringify(detail.messages?.map((m) => [m.message_type, m.provider])))
      const req3 = crypto.randomUUID()
      r = await call('POST', `/api/admin/inquiries/${one.inquiry}/replies`, { body: { body: 'Thanks for the plan.', request_id: req3, reply_to_message_id: in1?.message_id } })
      const reply3 = resend.byKey.get(`reply/${req3}`)
      check('reply to the customer email: accepted by the database with In-Reply-To = its Message-ID', r.status === 200
        && reply3?.payload.headers?.['In-Reply-To'] === '<customer-1@mail.example.test>'
        && reply3.payload.headers.References === '<x@resend.dev> <customer-1@mail.example.test>' && reply3.payload.subject === 'Re: Stack subject one',
      JSON.stringify([r.status, reply3?.payload.headers]))

      // ---- Webhook ----------------------------------------------------------------
      const delivered = JSON.stringify({ type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: reply1.id } })
      r = await call('POST', '/api/webhooks/resend', { token: 'none', body: delivered, headers: signed(delivered, 'msg_delivered1') })
      check('webhook: a signed delivery event is recorded', r.status === 200
        && rowOf(`SELECT event_type FROM public.email_delivery_events WHERE event_id = 'msg_delivered1'`)?.event_type === 'delivered')
      r = await call('POST', '/api/webhooks/resend', { token: 'none', body: delivered, headers: { ...signed(delivered, 'msg_delivered2'), 'svix-signature': 'v1,AAAA' } })
      check('webhook: a wrong signature is refused and records nothing', r.status === 401
        && value(`SELECT count(*) FROM public.email_delivery_events WHERE event_id = 'msg_delivered2';`) === '0')
      const after = await (await call('GET', `/api/admin/inquiries/${one.inquiry}`)).json()
      const out1 = after.messages?.find((m) => m.provider_message_id === reply1.id)
      check('detail: the reply shows "delivered"', out1?.delivery?.status === 'delivered', JSON.stringify(out1?.delivery))
      resend.inbox.set('in_5', { id: 'in_5', from: 'stack-one@example.test', to: [`reply+${code}@${REPLY_DOMAIN}`], subject: 'One more', text: 'Also this.',
        created_at: new Date().toISOString(), headers: { 'message-id': '<customer-2@mail.example.test>' }, authentication: { dkim: { result: 'pass' } }, attachments: [] })
      const received = JSON.stringify({ type: 'email.received', created_at: new Date().toISOString(), data: { email_id: 'in_5' } })
      r = await call('POST', '/api/webhooks/resend', { token: 'none', body: received, headers: signed(received) })
      check('webhook: email.received fetches and attaches the email', r.status === 200
        && rowOf(`SELECT status FROM public.inbound_emails WHERE provider_email_id = 'in_5'`)?.status === 'attached')

      // ---- Held emails: administrators decide -------------------------------------
      r = await call('GET', '/api/admin/received-emails', { token: 'inq-token' })
      check('held: staff (not administrators) are refused (403)', r.status === 403)
      r = await call('GET', '/api/admin/received-emails', { token: 'admin-token' })
      body = await r.json()
      const ids = Object.fromEntries((body.emails ?? []).map((e) => [e.sender_email, e.id]))
      check('held: an administrator sees both held emails through their own token', r.status === 200
        && ids['stranger@example.test'] && ids['spam@example.test'], JSON.stringify([r.status, Object.keys(ids)]))
      r = await call('POST', `/api/admin/received-emails/${ids['stranger@example.test']}/decision`, { token: 'admin-token', body: { decision: 'attach' } })
      const attached = await r.json()
      check('held: attached to its inquiry by an administrator', r.status === 200
        && rowOf(`SELECT inquiry_id FROM public.inquiry_messages WHERE id = ${lit(attached.messageId)}`)?.inquiry_id === one.inquiry, JSON.stringify(attached))
      r = await call('POST', `/api/admin/received-emails/${ids['spam@example.test']}/decision`, { token: 'admin-token', body: { decision: 'attach' } })
      check('held: an unknown code cannot be attached without choosing an inquiry (400)', r.status === 400)
      r = await call('POST', `/api/admin/received-emails/${ids['spam@example.test']}/decision`, { token: 'admin-token', body: { decision: 'reject' } })
      check('held: rejected', r.status === 200 && rowOf(`SELECT status FROM public.inbound_emails WHERE provider_email_id = 'in_3'`)?.status === 'rejected')
      r = await call('POST', `/api/admin/received-emails/${ids['spam@example.test']}/decision`, { token: 'admin-token', body: { decision: 'reject' } })
      check('held: deciding twice is refused (409)', r.status === 409)
      check('no request left for any address other than the throwaway PostgREST and this test', refusedUrls.length === 0, refusedUrls.join(','))
    } finally {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    }
  } finally {
    globalThis.fetch = realFetch
    const removed = docker(['rm', '-f', REST])
    check('PostgREST container removed', removed.status === 0 && docker(['ps', '-a', '--filter', `name=${REST}`, '--format', '{{.Names}}']).out === '', removed.err)
  }
}

try {
  await main()
} catch (error) {
  check('stack check ran to the end', false, error.stack ?? error.message)
}
const failed = results.filter((x) => !x.ok)
console.log(results.map((x) => `${x.ok ? 'PASS' : 'FAIL'} ${x.name}${x.ok ? '' : ` :: ${x.detail}`}`).join('\n'))
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exitCode = failed.length ? 1 : 0
