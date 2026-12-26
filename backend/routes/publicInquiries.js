import express from 'express';
import { rateLimit } from 'express-rate-limit';

const allowedFields = new Set([
  'submission_id',
  'name',
  'email',
  'phone',
  'category',
  'subject',
  'message',
]);
const submissionIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fieldLimits = {
  name: 120,
  email: 254,
  phone: 40,
  category: 80,
  subject: 200,
  message: 5000,
};

const emailPattern = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$/i;

function normalizePublicInquiry(body) {
  if (
    body === null ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((field) => !allowedFields.has(field))
  ) {
    return { error: 'Request body contains invalid fields.' };
  }
  if (
    typeof body.submission_id !== 'string' ||
    !submissionIdPattern.test(body.submission_id)
  ) {
    return { error: 'A valid submission identifier is required.' };
  }

  const normalized = {};
  for (const field of ['name', 'email', 'category', 'subject', 'message']) {
    const value = body[field];
    if (typeof value !== 'string' || value.trim().length === 0) {
      return { error: `${field} is required.` };
    }

    const trimmed = value.trim();
    if (trimmed.length > fieldLimits[field]) {
      return { error: `${field} exceeds the maximum length.` };
    }
    normalized[field] = trimmed;
  }

  normalized.email = normalized.email.toLowerCase();
  if (!emailPattern.test(normalized.email)) {
    return { error: 'A valid email address is required.' };
  }

  if (body.phone === undefined || body.phone === null) {
    normalized.phone = null;
  } else if (typeof body.phone !== 'string') {
    return { error: 'phone must be a string when provided.' };
  } else {
    normalized.phone = body.phone.trim() || null;
    if (normalized.phone && normalized.phone.length > fieldLimits.phone) {
      return { error: 'phone exceeds the maximum length.' };
    }
  }

  return {
    inquiry: normalized,
    submissionId: body.submission_id.toLowerCase(),
  };
}

const UNAVAILABLE_MESSAGE =
  'Unable to submit your inquiry right now. Please try again later.';

// Database error codes from submit_public_inquiry_idempotent that the browser
// should handle differently from "try again later". Everything else is a 503,
// and the browser keeps its submission ID so a retry cannot create a duplicate.
const DATABASE_ERROR_RESPONSES = Object.freeze({
  BW409: {
    status: 409,
    message: 'Please review your details and submit again.',
  },
  22023: {
    status: 400,
    message: 'Please check your details and try again.',
  },
});

const INQUIRY_DELETED_RESPONSE = Object.freeze({
  status: 410,
  message:
    'This inquiry was received earlier but is no longer open. Please submit a new inquiry if you still need help.',
});

function safeErrorCode(error) {
  return typeof error?.code === 'string' && /^[A-Z0-9]{1,10}$/i.test(error.code)
    ? error.code
    : 'unknown';
}

// The function returns exactly one row. Accepts the array PostgREST returns
// for a set-returning function, or a single object.
function readSubmissionResult(data) {
  const rows = Array.isArray(data) ? data : [data];
  if (rows.length !== 1 || !rows[0] || typeof rows[0] !== 'object') {
    return null;
  }
  const result = rows[0].submission_result;
  return ['created', 'duplicate', 'inquiry_deleted'].includes(result)
    ? result
    : null;
}

export function createPublicInquiriesRouter({
  submitPublicInquiry,
  rateLimitWindowMs = 15 * 60 * 1000,
  rateLimitMax = 5,
  logger = console,
  // Optional: called after an inquiry was saved (the email worker's wake), so
  // the confirmation goes out at once instead of at the next regular run.
  onInquirySaved = null,
}) {
  if (typeof submitPublicInquiry !== 'function') {
    throw new TypeError('submitPublicInquiry must be a function.');
  }
  if (onInquirySaved !== null && typeof onInquirySaved !== 'function') {
    throw new TypeError('onInquirySaved must be a function.');
  }

  // After the answer was sent; never delays it, never fails the request.
  function afterSaved() {
    if (!onInquirySaved) {
      return;
    }
    setImmediate(() => {
      Promise.resolve()
        .then(() => onInquirySaved())
        .catch(() => logger.error('Inquiry email wake-up failed.', { code: 'WAKE_FAILED' }));
    });
  }

  const router = express.Router();
  router.use(
    rateLimit({
      windowMs: rateLimitWindowMs,
      limit: rateLimitMax,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (req, res) =>
        res.status(429).json({
          success: false,
          message: 'Too many inquiry submissions. Please try again later.',
        }),
    }),
  );

  router.post('/', express.json(), async (req, res) => {
    const validation = normalizePublicInquiry(req.body);
    if (validation.error) {
      return res.status(400).json({
        success: false,
        message: validation.error,
      });
    }

    const {
      name,
      email,
      phone,
      category,
      subject,
      message,
    } = validation.inquiry;

    let result;
    try {
      const { data, error } = await submitPublicInquiry({
        p_submission_id: validation.submissionId,
        p_name: name,
        p_email: email,
        p_phone: phone,
        p_category: category,
        p_subject: subject,
        p_message: message,
      });

      if (error) {
        const code = safeErrorCode(error);
        logger.error('Public inquiry submission RPC failed.', { code });
        const mapped = Object.hasOwn(DATABASE_ERROR_RESPONSES, code)
          ? DATABASE_ERROR_RESPONSES[code]
          : null;
        return res.status(mapped?.status ?? 503).json({
          success: false,
          message: mapped?.message ?? UNAVAILABLE_MESSAGE,
        });
      }
      result = readSubmissionResult(data);
    } catch {
      logger.error('Public inquiry submission RPC threw an exception.');
      return res.status(503).json({
        success: false,
        message: UNAVAILABLE_MESSAGE,
      });
    }

    if (result === 'inquiry_deleted') {
      return res.status(INQUIRY_DELETED_RESPONSE.status).json({
        success: false,
        message: INQUIRY_DELETED_RESPONSE.message,
      });
    }
    if (result !== 'created' && result !== 'duplicate') {
      logger.error('Public inquiry submission RPC returned an unexpected result.', {
        code: 'UNEXPECTED_RESULT',
      });
      return res.status(503).json({
        success: false,
        message: UNAVAILABLE_MESSAGE,
      });
    }

    // The confirmation email is queued by the database in the same transaction
    // and sent by the background worker, woken right after this response; it
    // never delays this response.
    res.status(201).json({
      success: true,
      message: 'Your inquiry has been submitted.',
    });
    afterSaved();
    return undefined;
  });

  return router;
}

export default createPublicInquiriesRouter;
