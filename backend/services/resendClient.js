// A small client for the Resend API (https://api.resend.com), used only by
// the backend. The API key goes to that host only; it is never logged, never
// put into an error and never sent with a download.
//
// Errors are ResendRequestError with an HTTP status (0 = no answer: network
// failure or timeout) and Resend's error name when it gave one. Nothing
// from Resend's message text is kept, so customer data cannot leak into
// logs through it.

export const RESEND_API_ORIGIN = 'https://api.resend.com';
export const SEND_TIMEOUT_MS = 30_000;
const READ_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;
const PROVIDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;
const ERROR_NAME_PATTERN = /^[a-z_]{1,60}$/;
const MAX_JSON_BYTES = 8 * 1024 * 1024;

export class ResendRequestError extends Error {
  constructor({ status = 0, errorName = null, timedOut = false, code = null } = {}) {
    super('The Resend request did not succeed.');
    this.name = 'ResendRequestError';
    this.status = status;
    this.errorName = errorName;
    this.timedOut = timedOut;
    this.code = code ?? (status > 0 ? `RESEND_${status}` : timedOut ? 'RESEND_TIMEOUT' : 'RESEND_NETWORK');
  }
}

export function isProviderId(value) {
  return typeof value === 'string' && PROVIDER_ID_PATTERN.test(value);
}

// Which queue outcome a failed send means. Only answers that prove nothing
// was sent may become retry_later or failed; everything else is uncertain,
// and an uncertain job is only ever repeated with the same Idempotency-Key
// (Resend then returns the first result instead of sending again).
//   409 (a request with this key is running, or the key was used with a
//        different body)            → uncertain
//   401, 403, 429 (key, permission, domain or quota; nothing sent)
//                                     → retry_later
//   other 4xx except 408            → failed (Resend refused it)
//   408, 5xx, no answer, timeout     → uncertain
export function classifyResendFailure(error) {
  const status = Number(error?.status);
  if (!(error instanceof ResendRequestError) || !Number.isInteger(status)) {
    return { outcome: 'uncertain', errorCode: 'RESEND_SEND_UNKNOWN' };
  }
  if (error.code === 'RESEND_INVALID_RESPONSE') {
    return { outcome: 'uncertain', errorCode: 'RESEND_UNCONFIRMED' };
  }
  if (status === 0) {
    return { outcome: 'uncertain', errorCode: error.timedOut ? 'RESEND_TIMEOUT' : 'RESEND_NETWORK' };
  }
  if (status === 409) {
    return { outcome: 'uncertain', errorCode: 'RESEND_409' };
  }
  if (status === 401 || status === 403 || status === 429) {
    return { outcome: 'retry_later', errorCode: `RESEND_${status}` };
  }
  if (status >= 400 && status < 500 && status !== 408) {
    return { outcome: 'failed', errorCode: `RESEND_${status}` };
  }
  return {
    outcome: 'uncertain',
    errorCode: status >= 100 && status <= 599 ? `RESEND_${status}` : 'RESEND_SEND_UNKNOWN',
  };
}

async function readJson(response) {
  const length = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(length) && length > MAX_JSON_BYTES) {
    return null;
  }
  try {
    const textValue = await response.text();
    if (textValue.length > MAX_JSON_BYTES) {
      return null;
    }
    return JSON.parse(textValue);
  } catch {
    return null;
  }
}

export function createResendClient({
  apiKey,
  fetchImpl = globalThis.fetch,
  origin = RESEND_API_ORIGIN,
} = {}) {
  if (typeof apiKey !== 'string' || !/^re_[A-Za-z0-9_-]{8,200}$/.test(apiKey)) {
    throw new TypeError('A Resend API key is required.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('A fetch function is required.');
  }
  const apiOrigin = new URL(origin).origin;

  async function call(method, path, { body, idempotencyKey, timeoutMs }) {
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'User-Agent': 'braunwork-backend/1',
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (idempotencyKey) {
      headers['Idempotency-Key'] = idempotencyKey;
    }
    let response;
    try {
      response = await fetchImpl(`${apiOrigin}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new ResendRequestError({
        status: 0,
        timedOut: error?.name === 'TimeoutError' || error?.name === 'AbortError',
      });
    }
    const json = await readJson(response);
    if (!response.ok) {
      const errorName = typeof json?.name === 'string' && ERROR_NAME_PATTERN.test(json.name)
        ? json.name
        : null;
      throw new ResendRequestError({ status: response.status, errorName });
    }
    if (json === null || typeof json !== 'object') {
      throw new ResendRequestError({ status: response.status, code: 'RESEND_INVALID_RESPONSE' });
    }
    return json;
  }

  // payload: { from, to: [..], subject, text, reply_to?, headers? }
  // Returns the Resend email ID. The same idempotencyKey with the same
  // payload within 24 hours returns the first email's ID without sending.
  async function sendEmail(payload, { idempotencyKey, timeoutMs = SEND_TIMEOUT_MS } = {}) {
    if (
      typeof idempotencyKey !== 'string' ||
      idempotencyKey.length < 1 ||
      idempotencyKey.length > 256 ||
      !/^[A-Za-z0-9/_-]+$/.test(idempotencyKey)
    ) {
      throw new TypeError('An Idempotency-Key is required for every send.');
    }
    const json = await call('POST', '/emails', { body: payload, idempotencyKey, timeoutMs });
    if (!isProviderId(json.id)) {
      throw new ResendRequestError({ status: 200, code: 'RESEND_INVALID_RESPONSE' });
    }
    return json.id;
  }

  async function listReceivedEmails({ limit = 100, after = null } = {}) {
    const query = new URLSearchParams({ limit: String(limit) });
    if (after) {
      if (!isProviderId(after)) {
        throw new TypeError('Invalid list cursor.');
      }
      query.set('after', after);
    }
    const json = await call('GET', `/emails/receiving?${query}`, { timeoutMs: READ_TIMEOUT_MS });
    if (!Array.isArray(json.data)) {
      throw new ResendRequestError({ status: 200, code: 'RESEND_INVALID_RESPONSE' });
    }
    return { items: json.data, hasMore: json.has_more === true };
  }

  async function getReceivedEmail(emailId) {
    if (!isProviderId(emailId)) {
      throw new TypeError('Invalid email ID.');
    }
    return call('GET', `/emails/receiving/${encodeURIComponent(emailId)}`, {
      timeoutMs: READ_TIMEOUT_MS,
    });
  }

  async function getReceivedAttachment(emailId, attachmentId) {
    if (!isProviderId(emailId) || !isProviderId(attachmentId)) {
      throw new TypeError('Invalid attachment ID.');
    }
    return call(
      'GET',
      `/emails/receiving/${encodeURIComponent(emailId)}/attachments/${encodeURIComponent(attachmentId)}`,
      { timeoutMs: READ_TIMEOUT_MS },
    );
  }

  // A download link from Resend: https only, never the API host, never
  // with the key, at most maxBytes (stops reading beyond that).
  async function downloadAttachment(url, { maxBytes, timeoutMs = DOWNLOAD_TIMEOUT_MS } = {}) {
    let target;
    try {
      target = new URL(url);
    } catch {
      throw new ResendRequestError({ status: 0, code: 'DOWNLOAD_URL_INVALID' });
    }
    if (
      target.protocol !== 'https:' ||
      target.origin === apiOrigin ||
      target.username ||
      target.password
    ) {
      throw new ResendRequestError({ status: 0, code: 'DOWNLOAD_URL_REFUSED' });
    }
    let response;
    try {
      response = await fetchImpl(target.toString(), {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new ResendRequestError({
        status: 0,
        timedOut: error?.name === 'TimeoutError' || error?.name === 'AbortError',
        code: 'DOWNLOAD_FAILED',
      });
    }
    if (!response.ok) {
      throw new ResendRequestError({ status: response.status, code: 'DOWNLOAD_FAILED' });
    }
    const declared = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new ResendRequestError({ status: response.status, code: 'DOWNLOAD_TOO_LARGE' });
    }
    if (!response.body || typeof response.body.getReader !== 'function') {
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > maxBytes) {
        throw new ResendRequestError({ status: response.status, code: 'DOWNLOAD_TOO_LARGE' });
      }
      return bytes;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ResendRequestError({ status: response.status, code: 'DOWNLOAD_TOO_LARGE' });
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  }

  return Object.freeze({
    sendEmail,
    listReceivedEmails,
    getReceivedEmail,
    getReceivedAttachment,
    downloadAttachment,
  });
}
