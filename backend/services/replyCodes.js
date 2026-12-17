// Reply codes: every customer-facing email carries
//   Reply-To: reply+<code>@<reply domain>
// The code says which inquiry a reply belongs to. It is made from the
// inquiry ID with a secret (HMAC-SHA256, first 128 bits, 32 hex characters),
// so the backend can make it again at any time and nobody can guess the
// code of another inquiry. The database stores only its SHA-256
// (register_inquiry_reply_code); the code itself is never stored or logged.
import { createHash, createHmac } from 'node:crypto';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_PATTERN = /^[0-9a-f]{32}$/;

export function replyCodeFor(secret, inquiryId) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new TypeError('A reply code secret is required.');
  }
  if (typeof inquiryId !== 'string' || !UUID_PATTERN.test(inquiryId)) {
    throw new TypeError('A valid inquiry ID is required.');
  }
  return createHmac('sha256', secret)
    .update('braunwork-inquiry-reply-code\0')
    .update(inquiryId.toLowerCase())
    .digest('hex')
    .slice(0, 32);
}

export function replyCodeHash(code) {
  if (typeof code !== 'string' || !CODE_PATTERN.test(code)) {
    throw new TypeError('A valid reply code is required.');
  }
  return createHash('sha256').update(code).digest('hex');
}

export function replyAddress(code, replyDomain) {
  if (typeof code !== 'string' || !CODE_PATTERN.test(code)) {
    throw new TypeError('A valid reply code is required.');
  }
  return `reply+${code}@${replyDomain}`;
}

// "Name <a@b>", "a@b" or a list of them → lowercase addresses.
export function addressList(value) {
  const list = Array.isArray(value) ? value : value == null ? [] : [value];
  const addresses = [];
  for (const entry of list) {
    const raw = typeof entry === 'string'
      ? entry
      : typeof entry?.email === 'string'
        ? entry.email
        : typeof entry?.address === 'string'
          ? entry.address
          : '';
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (!trimmed || trimmed.length > 1000) {
        continue;
      }
      const bracketed = trimmed.match(/<([^<>\s]+)>/);
      const address = (bracketed ? bracketed[1] : trimmed).toLowerCase();
      if (/^[^\s<>@]+@[^\s<>@]+$/.test(address) && address.length <= 320) {
        addresses.push(address);
      }
    }
  }
  return addresses;
}

// Looks at the recipient addresses of a received email.
//   { ours: false }                 no address on the reply domain
//   { ours: true, code: null }      on the reply domain, but no single valid code
//   { ours: true, code: '<32 hex>' }
// Two different codes in one email are treated as no code (held for review).
export function findReplyCode(recipients, replyDomain) {
  const domain = typeof replyDomain === 'string' ? replyDomain.toLowerCase() : '';
  if (!domain) {
    return { ours: false, code: null };
  }
  let ours = false;
  const codes = new Set();
  for (const address of recipients) {
    const at = address.lastIndexOf('@');
    if (at < 1 || address.slice(at + 1) !== domain) {
      continue;
    }
    ours = true;
    const match = address.slice(0, at).match(/^reply\+([0-9a-f]{32})$/);
    if (match) {
      codes.add(match[1]);
    }
  }
  return { ours, code: codes.size === 1 ? [...codes][0] : null };
}
