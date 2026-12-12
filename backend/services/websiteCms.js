import {
  validateWebsitePageContent,
  websitePageFields,
  websitePageKeys,
} from '../../shared/websiteContentSpec.js';

// Shared Website CMS rules for the backend: Contact and Footer (W1) and the
// page sections Home, About, Services, Materials, Process, Reviews (W2).
//
// The database (backend/sql/w1_website_cms.sql, w2_website_pages.sql) is the authority for
// permissions and validation. The checks here mirror
// braunwork_private.website_validate_content and the API functions' input
// checks so obviously bad requests get a clear 400 before any database call;
// they may be stricter than the database, never looser.

// The page documents exist only on a database with the W2 migration. On a
// W1-only database it simply does not list or return them, and refuses them
// with "Invalid request."; nothing here needs a second switch.
export const WEBSITE_PAGE_DOC_KEYS = websitePageKeys;

export const WEBSITE_DOC_KEYS = Object.freeze(['contact', 'footer', ...websitePageKeys]);

export const WEBSITE_DOC_FIELDS = Object.freeze({
  contact: Object.freeze(['email', 'instagram_handle', 'location', 'phone_e164']),
  footer: Object.freeze(['company_name', 'service_labels']),
  ...Object.fromEntries(websitePageKeys.map((key) => [key, Object.freeze(websitePageFields(key))])),
});

const MAX_CONTENT_BYTES = 8192;
const MAX_INT4 = 2_147_483_647;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const previewTokenPattern = /^[A-Za-z0-9_-]{43}$/;
// [[:cntrl:]<>] in the database.
const forbiddenCharacters = /[\p{Cc}<>]/u;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/u;
const phonePattern = /^\+[1-9][0-9]{7,14}$/;
const instagramPattern = /^[A-Za-z0-9._]{1,30}$/;

// Safety switch: W1 code paths run only when WEBSITE_CMS_ENABLED is exactly
// "true". Anything else (unset, "false", typos) keeps W1 off, so the backend
// never touches W1 columns or functions on a database without W1.
export function isWebsiteCmsEnabled(value) {
  return value === 'true';
}

export function isWebsiteDocKey(value) {
  return typeof value === 'string' && WEBSITE_DOC_KEYS.includes(value);
}

export function isUuid(value) {
  return typeof value === 'string' && uuidPattern.test(value);
}

export function isPreviewToken(value) {
  return typeof value === 'string' && previewTokenPattern.test(value);
}

export function isRevision(value) {
  return Number.isInteger(value) && value >= 0 && value <= MAX_INT4;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function characterLength(value) {
  return [...value].length;
}

// btrim(text) trims spaces only.
function hasEdgeSpaces(value) {
  return value.startsWith(' ') || value.endsWith(' ');
}

function isCleanText(value) {
  return typeof value === 'string' &&
    !hasEdgeSpaces(value) &&
    !forbiddenCharacters.test(value);
}

function hasExactKeys(record, keys) {
  const actual = Object.keys(record).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length &&
    actual.every((key, index) => key === expected[index]);
}

// Returns a copy with keys in a fixed order, or null when the content would be
// rejected by website_validate_content.
export function validateWebsiteContent(docKey, content) {
  if (!isWebsiteDocKey(docKey) || !isRecord(content)) {
    return null;
  }
  if (WEBSITE_PAGE_DOC_KEYS.includes(docKey)) {
    return validateWebsitePageContent(docKey, content);
  }

  let serialized;
  try {
    serialized = JSON.stringify(content);
  } catch {
    return null;
  }
  if (Buffer.byteLength(serialized, 'utf8') > MAX_CONTENT_BYTES) {
    return null;
  }

  if (!hasExactKeys(content, WEBSITE_DOC_FIELDS[docKey])) {
    return null;
  }

  if (docKey === 'contact') {
    const { email, instagram_handle: instagram, location, phone_e164: phone } = content;
    if (![email, instagram, location, phone].every(isCleanText)) {
      return null;
    }
    if (
      characterLength(email) > 254 ||
      !emailPattern.test(email) ||
      !phonePattern.test(phone) ||
      !instagramPattern.test(instagram) ||
      characterLength(location) < 1 ||
      characterLength(location) > 120
    ) {
      return null;
    }
    return { email, instagram_handle: instagram, location, phone_e164: phone };
  }

  const { company_name: companyName, service_labels: labels } = content;
  if (
    !isCleanText(companyName) ||
    characterLength(companyName) < 1 ||
    characterLength(companyName) > 120 ||
    !Array.isArray(labels) ||
    labels.length < 1 ||
    labels.length > 8 ||
    !labels.every((label) =>
      isCleanText(label) &&
      characterLength(label) >= 1 &&
      characterLength(label) <= 60)
  ) {
    return null;
  }
  return { company_name: companyName, service_labels: [...labels] };
}

// Mirrors website_save_draft's confirm-list check (P0): unique field names of
// this document. Returns a sorted copy or null.
export function validateConfirmFields(docKey, value) {
  if (value === undefined) {
    return [];
  }
  if (
    !isWebsiteDocKey(docKey) ||
    !Array.isArray(value) ||
    !value.every((field) => typeof field === 'string')
  ) {
    return null;
  }
  const unique = [...new Set(value)].sort();
  if (
    unique.length !== value.length ||
    !unique.every((field) => WEBSITE_DOC_FIELDS[docKey].includes(field))
  ) {
    return null;
  }
  return unique;
}

// Database messages that are safe and useful to show to staff as-is.
const passThroughMessages = new Set([
  'Invalid request.',
  'Invalid content.',
  'Invalid confirm list.',
  'Confirmed field is neither unconfirmed nor changed.',
  'Nothing to save.',
  'Nothing to restore.',
  'Nothing to discard.',
  'Nothing to preview.',
  'Nothing to change.',
  'Target must be an existing staff member.',
  'Target must be active.',
  'Only an admin can confirm fields.',
]);
const notFoundMessages = new Set(['Version not found.', 'Document not found.']);

export const WEBSITE_GENERIC_FAILURE = 'Unable to complete the website action right now.';
export const WEBSITE_UNCERTAIN_FAILURE =
  'The result of this change is unknown. Reload to check the current content before trying again.';

export function safeErrorCode(error) {
  return typeof error?.code === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(error.code)
    ? error.code
    : 'unknown';
}

// Maps a W1 RPC error to an HTTP response. Any SQLSTATE means the database
// rejected the call and rolled the transaction back. No code at all means
// the request may or may not have reached the database; for a change this is
// reported as unknown and never retried automatically (each attempt gets a
// fresh server-generated request ID).
export function mapWebsiteRpcError(error, { mutation = false } = {}) {
  const code = typeof error?.code === 'string' ? error.code : '';
  const message = typeof error?.message === 'string' ? error.message : '';

  if (code === '') {
    return {
      status: 503,
      message: mutation ? WEBSITE_UNCERTAIN_FAILURE : WEBSITE_GENERIC_FAILURE,
      log: true,
    };
  }
  if (code === '22023') {
    if (notFoundMessages.has(message)) {
      return { status: 404, message, log: false };
    }
    return {
      status: 400,
      message: passThroughMessages.has(message) ? message : 'Invalid request.',
      log: false,
    };
  }
  if (code === '42501') {
    const known = passThroughMessages.has(message);
    return {
      status: 403,
      message: known ? message : 'You do not have permission for this website action.',
      // Anything other than the functions' own refusals (for example a
      // missing grant) points at a setup problem worth logging.
      log: !known && message !== 'Not allowed.',
    };
  }
  if (code === 'BW409') {
    return {
      status: 409,
      message: 'This content was changed meanwhile. Reload and try again.',
      log: false,
    };
  }
  if (code === 'BW410') {
    return {
      status: 410,
      message: 'This preview is no longer valid. Open a new preview.',
      log: false,
    };
  }
  return { status: 503, message: WEBSITE_GENERIC_FAILURE, log: true };
}
