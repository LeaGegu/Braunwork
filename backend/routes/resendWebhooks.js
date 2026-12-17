import express from 'express';
import rateLimit from 'express-rate-limit';
import { createHmac, timingSafeEqual } from 'node:crypto';

// Resend's signed webhook, mounted at /api/webhooks/resend (no login; the
// signature is the check). Only active with EMAIL_PROVIDER=resend and
// RESEND_WEBHOOK_SECRET set; otherwise it answers 404.
//
// The signature (Svix scheme, used by Resend) is checked on the RAW body
// before anything is parsed: HMAC-SHA256 over "<id>.<timestamp>.<body>"
// with the secret, the timestamp at most 5 minutes off. Raw bodies are
// never stored or logged.
//
//   email.received                → fetch it from Resend and record it
//   email.sent / delivered / delivery_delayed / bounced / complained /
//   failed                        → a delivery event on the outgoing email
// Anything else is acknowledged and ignored.

export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;
const MAX_BODY = '256kb';
const EVENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;
const PROVIDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;
const DELIVERY_TYPES = new Map([
  ['email.sent', 'sent'],
  ['email.delivered', 'delivered'],
  ['email.delivery_delayed', 'delivery_delayed'],
  ['email.bounced', 'bounced'],
  ['email.complained', 'complained'],
  ['email.failed', 'failed'],
]);

function header(req, ...names) {
  for (const name of names) {
    const value = req.get(name);
    if (typeof value === 'string' && value !== '') {
      return value;
    }
  }
  return null;
}

// Returns true only for a valid, fresh signature.
export function verifyWebhookSignature({
  secret,
  id,
  timestamp,
  signatureHeader,
  rawBody,
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  if (
    typeof secret !== 'string' ||
    !secret.startsWith('whsec_') ||
    typeof id !== 'string' ||
    !EVENT_ID_PATTERN.test(id) ||
    typeof timestamp !== 'string' ||
    !/^\d{1,12}$/.test(timestamp) ||
    typeof signatureHeader !== 'string' ||
    signatureHeader.length > 2048 ||
    !Buffer.isBuffer(rawBody)
  ) {
    return false;
  }
  if (Math.abs(nowSeconds - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) {
    return false;
  }
  let key;
  try {
    key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  } catch {
    return false;
  }
  if (key.length < 16) {
    return false;
  }
  const expected = createHmac('sha256', key)
    .update(`${id}.${timestamp}.`)
    .update(rawBody)
    .digest();
  for (const part of signatureHeader.split(' ')) {
    const [version, value] = part.split(',', 2);
    if (version !== 'v1' || typeof value !== 'string') {
      continue;
    }
    const given = Buffer.from(value, 'base64');
    if (given.length === expected.length && timingSafeEqual(given, expected)) {
      return true;
    }
  }
  return false;
}

export function createResendWebhookRouter({
  webhookSecret = null,
  inbound = null,
  store = null,
  logger = console,
  rateLimitMax = 120,
  now = () => Date.now(),
} = {}) {
  const router = express.Router();
  const enabled = typeof webhookSecret === 'string' && webhookSecret.startsWith('whsec_') &&
    inbound && typeof inbound.processReceivedEmail === 'function' &&
    store && typeof store.recordDeliveryEvent === 'function';

  router.post(
    '/',
    rateLimit({
      windowMs: 60_000,
      limit: rateLimitMax,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { success: false, message: 'Too many requests.' },
    }),
    express.raw({ type: () => true, limit: MAX_BODY }),
    async (req, res) => {
      if (!enabled) {
        return res.status(404).json({ success: false });
      }
      const id = header(req, 'svix-id', 'webhook-id');
      const ok = verifyWebhookSignature({
        secret: webhookSecret,
        id,
        timestamp: header(req, 'svix-timestamp', 'webhook-timestamp'),
        signatureHeader: header(req, 'svix-signature', 'webhook-signature'),
        rawBody: Buffer.isBuffer(req.body) ? req.body : null,
        nowSeconds: Math.floor(now() / 1000),
      });
      if (!ok) {
        return res.status(401).json({ success: false });
      }
      let event;
      try {
        event = JSON.parse(req.body.toString('utf8'));
      } catch {
        return res.status(400).json({ success: false });
      }
      const type = typeof event?.type === 'string' ? event.type : '';
      const emailId = event?.data?.email_id;

      if (type === 'email.received') {
        if (!PROVIDER_ID_PATTERN.test(String(emailId))) {
          return res.status(400).json({ success: false });
        }
        try {
          await inbound.processReceivedEmail(emailId);
          return res.status(200).json({ success: true });
        } catch (error) {
          logger.error('Received email webhook could not be processed.', {
            code: typeof error?.code === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(error.code)
              ? error.code
              : 'PROCESS_FAILED',
          });
          // Resend will try again; the regular check also picks it up.
          return res.status(503).json({ success: false });
        }
      }

      const eventType = DELIVERY_TYPES.get(type);
      if (eventType) {
        const occurred = new Date(event?.created_at ?? event?.data?.created_at);
        if (!PROVIDER_ID_PATTERN.test(String(emailId)) || Number.isNaN(occurred.getTime())) {
          return res.status(400).json({ success: false });
        }
        try {
          await store.recordDeliveryEvent({
            eventId: id,
            providerMessageId: emailId,
            eventType,
            occurredAt: occurred.toISOString(),
          });
          return res.status(200).json({ success: true });
        } catch {
          logger.error('Email delivery event could not be recorded.');
          return res.status(503).json({ success: false });
        }
      }

      return res.status(200).json({ success: true, ignored: true });
    },
  );

  return router;
}

export default createResendWebhookRouter;
