import express from 'express';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { requireAuth } from '../middleware/requireAuth.js';

// Held received emails, mounted at /api/admin/received-emails.
// Administrators only (the database checks again: the table's read policy
// and decide_held_inbound_email both require an active administrator). Every
// database call uses the administrator's OWN token.
//
//   GET  /                      held emails, newest first (at most 50)
//   POST /:inboundId/decision   { decision: "attach" | "reject",
//                                 inquiry_id?: uuid (attach only) }
//
// Only with EMAIL_PROVIDER=resend; otherwise 503 EMAIL_RESEND_OFF (and no
// Migration 2 table is touched). The email text is shown as plain text by
// the page; the HTML part is not sent to the browser here.

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HELD_LIST_LIMIT = 50;
const HELD_FIELDS =
  'id, received_at, sender_email, subject, text_body, hold_reason, code_known, inquiry_id, spf, dkim, dmarc, attachments, created_at';
const offResponse = {
  success: false,
  code: 'EMAIL_RESEND_OFF',
  message: 'Received emails are handled only when email is sent through Resend.',
};
const UNAVAILABLE = 'Unable to load received emails right now. Please try again.';

function logCode(logger, operation, error) {
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,40}$/i.test(error.code)
    ? error.code
    : 'unknown';
  logger.error(`Received email ${operation} failed.`, { code });
}

function attachmentSummary(value) {
  return (Array.isArray(value) ? value : []).slice(0, 20).map((a) => ({
    filename: typeof a?.filename === 'string' ? a.filename.slice(0, 255) : '',
    content_type: typeof a?.content_type === 'string' ? a.content_type.slice(0, 100) : null,
    size: Number.isSafeInteger(a?.size) ? a.size : null,
  }));
}

export function createReceivedEmailsRouter({
  enabled = false,
  inbound = null,
  logger = console,
} = {}) {
  const router = express.Router();
  router.use(requireAuth, requireAdmin);
  router.use((req, res, next) => (enabled ? next() : res.status(503).json(offResponse)));

  router.get('/', async (req, res) => {
    try {
      const supabase = req.app.locals.createAuthenticatedSupabaseClient(req.accessToken);
      const { data, error } = await supabase
        .from('inbound_emails')
        .select(HELD_FIELDS)
        .eq('status', 'held')
        .order('created_at', { ascending: false })
        .limit(HELD_LIST_LIMIT);
      if (error || !Array.isArray(data)) {
        logCode(logger, 'list', error);
        return res.status(503).json({ success: false, message: UNAVAILABLE });
      }
      return res.status(200).json({
        success: true,
        emails: data.map((row) => ({
          id: row.id,
          received_at: row.received_at,
          sender_email: row.sender_email,
          subject: row.subject,
          text_body: row.text_body,
          hold_reason: row.hold_reason,
          code_known: row.code_known,
          inquiry_id: row.inquiry_id,
          spf: row.spf,
          dkim: row.dkim,
          dmarc: row.dmarc,
          attachments: attachmentSummary(row.attachments),
        })),
      });
    } catch (error) {
      logCode(logger, 'list', error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
  });

  router.post('/:inboundId/decision', express.json({ limit: '4kb' }), async (req, res) => {
    const body = req.body;
    const keys = body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : null;
    if (
      !UUID_PATTERN.test(req.params.inboundId) ||
      !keys ||
      keys.some((key) => key !== 'decision' && key !== 'inquiry_id') ||
      (body.decision !== 'attach' && body.decision !== 'reject') ||
      (body.inquiry_id !== undefined && body.inquiry_id !== null &&
        (body.decision !== 'attach' || !UUID_PATTERN.test(String(body.inquiry_id))))
    ) {
      return res.status(400).json({ success: false, message: 'The decision is invalid.' });
    }
    try {
      const supabase = req.app.locals.createAuthenticatedSupabaseClient(req.accessToken);
      // Read it first (own token) to know its attachments for an attach.
      const { data: row, error: readError } = await supabase
        .from('inbound_emails')
        .select('id, provider_email_id, attachments, status')
        .eq('id', req.params.inboundId)
        .maybeSingle();
      if (readError) {
        logCode(logger, 'decision lookup', readError);
        return res.status(503).json({ success: false, message: UNAVAILABLE });
      }
      if (!row) {
        return res.status(404).json({ success: false, message: 'Received email not found.' });
      }
      const { data: messageId, error } = await supabase.rpc('decide_held_inbound_email', {
        p_inbound_id: req.params.inboundId,
        p_decision: body.decision,
        p_inquiry_id: body.inquiry_id ?? null,
      });
      if (error) {
        if (error.code === '42501') {
          return res.status(403).json({ success: false, message: 'Administrator access is required.' });
        }
        if (error.code === 'P0002') {
          return res.status(404).json({ success: false, message: 'Received email not found.' });
        }
        if (error.code === '23505') {
          return res.status(409).json({ success: false, message: 'This email was already decided.' });
        }
        if (error.code === '22023') {
          return res.status(400).json({
            success: false,
            message: body.decision === 'attach'
              ? 'Choose the inquiry to attach it to.'
              : 'The decision is invalid.',
          });
        }
        logCode(logger, 'decision', error);
        return res.status(503).json({ success: false, message: 'The decision could not be saved right now.' });
      }
      if (body.decision === 'reject') {
        return res.status(200).json({ success: true, decision: 'reject' });
      }
      if (!UUID_PATTERN.test(String(messageId))) {
        logCode(logger, 'decision', { code: 'INVALID_RESULT' });
        return res.status(503).json({ success: false, message: 'The decision could not be confirmed. Reload the page.' });
      }
      // The attached message's inquiry (own token, after the decision).
      let attachments = { stored: 0, skipped: 0, pending: 0 };
      const list = Array.isArray(row.attachments) ? row.attachments : [];
      if (list.length > 0 && inbound) {
        const { data: message, error: messageError } = await supabase
          .from('inquiry_messages')
          .select('id, inquiry_id')
          .eq('id', messageId)
          .maybeSingle();
        if (messageError || !message) {
          attachments = { stored: 0, skipped: 0, pending: list.length };
        } else {
          try {
            attachments = await inbound.storeAttachmentsForDecision({
              providerEmailId: row.provider_email_id,
              inquiryId: message.inquiry_id,
              messageId,
              attachments: list,
            });
          } catch (attachError) {
            logCode(logger, 'attachments', attachError);
            attachments = { stored: 0, skipped: 0, pending: list.length };
          }
        }
      }
      return res.status(200).json({ success: true, decision: 'attach', messageId, attachments });
    } catch (error) {
      logCode(logger, 'decision', error);
      return res.status(503).json({ success: false, message: 'The decision could not be saved right now.' });
    }
  });

  return router;
}

export default createReceivedEmailsRouter;
