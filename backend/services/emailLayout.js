// The Braunwork look for customer emails sent through Resend (the
// confirmation and staff replies): the same design as the staff
// invitation template (docs/email-templates/invite-user.html), built
// with tables and inline styles so mail apps show it as intended.
//
// Rules:
// - Every value that comes from a person (a name, a staff reply) is
//   escaped here; nothing is ever inserted as HTML.
// - The output depends only on its arguments: no dates, no random IDs.
//   A repeated send after an unknown result must be byte-identical to
//   the first one (resendMessages.js).
// - The plain-text part of each email stays as it was; this is the
//   second, designed part next to it.

// Email can only show a picture with a public web address. Until the
// website is hosted, this is the logo in the public repository, pinned to
// one commit so it never changes by itself (as in the invitation
// template). If the picture does not load, the word "Braunwork" shows.
export const EMAIL_LOGO_URL =
  'https://raw.githubusercontent.com/LeaGegu/Braunwork/959019e9bc30f103f39deffb6f620c86f0f0158e/src/assets/brand/braunwork-logo.png';

const SANS = "'Manrope', 'Segoe UI', Arial, Helvetica, sans-serif";
const SERIF = "'Marcellus', Georgia, 'Times New Roman', serif";
const COLORS = Object.freeze({
  page: '#f6f1e9',
  card: '#fffdf9',
  line: '#e3d8ca',
  bronze: '#ad8754',
  bronzeText: '#8a6a40',
  rule: '#d6b88f',
  ink: '#1d1a17',
  text: '#26221e',
  muted: '#6f645a',
  faint: '#a3978b',
  footerText: '#f2ebe1',
});

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Plain text → paragraphs: blank lines separate paragraphs, single line
// breaks stay line breaks. Escaped; no links are made.
export function textToParagraphs(text, { color = COLORS.text, size = 15, lineHeight = 25 } = {}) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return '';
  }
  return normalized
    .split(/\n[ \t]*\n+/)
    .map((paragraph) => paragraph.split('\n').map(escapeHtml).join('<br>'))
    .map((html) => `<p style="margin:0 0 16px 0; font-family:${SANS}; font-size:${size}px; line-height:${lineHeight}px; color:${color};">${html}</p>`)
    .join('\n');
}

// Label / value pairs as a small table (the company notice). Both sides
// are plain text and escaped here.
export function detailRows(pairs) {
  const rows = pairs.map(([label, value], index) => {
    const border = index === 0 ? '' : ` border-top:1px solid ${COLORS.line};`;
    return `<tr><td valign="top" style="padding:10px 16px 10px 0; width:96px;${border} font-family:${SANS}; font-size:11px; line-height:20px; font-weight:700; letter-spacing:2px; text-transform:uppercase; color:${COLORS.bronzeText};">${escapeHtml(label)}</td>`
      + `<td valign="top" style="padding:10px 0;${border} font-family:${SANS}; font-size:15px; line-height:22px; color:${COLORS.text};">${escapeHtml(value)}</td></tr>`;
  });
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;">${rows.join('')}</table>`;
}

function row(content, style = '') {
  return `<tr><td class="bw-pad" style="padding:0 48px; ${style}">${content}</td></tr>`;
}

// One email page. All arguments except bodyHtml are plain text (escaped
// here); bodyHtml must already be safe (built with textToParagraphs).
export function renderEmail({
  title,
  preheader = '',
  eyebrow = '',
  heading = '',
  bodyHtml,
  closingHtml = '',
  belowCard = '',
  logoWidth = 250,
}) {
  const logoHeight = Math.round((logoWidth * 257) / 741);
  const logo = `<img src="${EMAIL_LOGO_URL}" width="${logoWidth}" height="${logoHeight}" alt="Braunwork" style="display:block; width:${logoWidth}px; height:auto; border:0; outline:none; text-decoration:none; font-family:${SERIF}; font-size:26px; color:${COLORS.ink};">`;
  const parts = [];
  // The logo on pure white above a bronze line: the logo's light arches
  // and thin letters fade on the ivory card (chosen by the owner,
  // 2026-12-17, over a dark band).
  parts.push(`<tr><td align="center" class="bw-pad" style="padding:36px 48px 30px 48px; background:#ffffff; border-bottom:3px solid ${COLORS.bronze};">${logo}</td></tr>`);
  parts.push(`<tr><td style="height:${heading ? 4 : 32}px; line-height:4px; font-size:4px;">&nbsp;</td></tr>`);
  if (eyebrow) {
    parts.push(`<tr><td align="center" class="bw-pad" style="padding:24px 48px 0 48px; font-family:${SANS}; font-size:11px; line-height:16px; font-weight:700; letter-spacing:3px; text-transform:uppercase; color:${COLORS.bronzeText};">${escapeHtml(eyebrow)}</td></tr>`);
  }
  if (heading) {
    parts.push(`<tr><td align="center" class="bw-pad bw-title" style="padding:12px 48px 0 48px; font-family:${SERIF}; font-size:30px; line-height:38px; font-weight:400; color:${COLORS.ink};">${escapeHtml(heading)}</td></tr>`);
    parts.push(`<tr><td align="center" style="padding:20px 0 0 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="width:48px; height:1px; line-height:1px; font-size:1px; background:${COLORS.rule};">&nbsp;</td></tr></table></td></tr>`);
    parts.push(row(bodyHtml, 'padding-top:28px;'));
  } else {
    parts.push(row(bodyHtml));
  }
  if (closingHtml) {
    parts.push(row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid ${COLORS.line}; padding-top:20px;">${closingHtml}</td></tr></table>`, 'padding-top:8px;'));
  }
  parts.push(`<tr><td style="height:24px; line-height:24px; font-size:24px;">&nbsp;</td></tr>`);
  parts.push(`<tr><td align="center" class="bw-pad" style="padding:22px 48px; background:${COLORS.ink}; font-family:${SERIF}; font-size:14px; line-height:20px; letter-spacing:1px; color:${COLORS.footerText};">Braunwork Builders Corporation</td></tr>`);

  const below = belowCard
    ? `<table role="presentation" class="bw-card" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:560px;"><tr><td align="center" style="padding:20px 24px 0 24px; font-family:${SANS}; font-size:11px; line-height:17px; color:${COLORS.faint};">${escapeHtml(belowCard)}</td></tr></table>`
    : '';
  const hidden = preheader
    ? `<div style="display:none; max-height:0; overflow:hidden; mso-hide:all; font-size:1px; line-height:1px; color:${COLORS.page};">${escapeHtml(preheader)}</div>`
    : '';

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="x-apple-disable-message-reformatting">',
    '<meta name="color-scheme" content="light">',
    '<meta name="supported-color-schemes" content="light">',
    `<title>${escapeHtml(title)}</title>`,
    `<style>body{margin:0;padding:0;background:${COLORS.page};}a{color:${COLORS.bronzeText};}@media (max-width:600px){.bw-card{width:100% !important;}.bw-pad{padding-left:24px !important;padding-right:24px !important;}.bw-title{font-size:26px !important;line-height:34px !important;}}</style>`,
    '</head>',
    `<body style="margin:0; padding:0; background:${COLORS.page};">`,
    hidden,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.page};"><tr><td align="center" style="padding:40px 16px;">`,
    `<table role="presentation" class="bw-card" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:560px; background:${COLORS.card}; border:1px solid ${COLORS.line};">`,
    ...parts,
    '</table>',
    below,
    '</td></tr></table>',
    '</body>',
    '</html>',
  ].filter(Boolean).join('\n');
}

export const emailColors = COLORS;
