// Shows only the NEW part of a received email. Mail programs append the whole
// earlier conversation (for a reply to the confirmation email: the whole
// branded confirmation) under every answer. Display only: the stored email
// is never changed, and the page can always show it in full.
//
// Rule: when in doubt, show everything. A quote is only cut off when it is
// recognised for certain AND nothing the sender wrote comes after it (an
// answer written between quoted lines, or a forward, is shown in full).

const ATTRIBUTION = /^\s*On\b.{4,300}\bwrote:\s*$/i
const OUTLOOK_SEPARATOR = /^\s*(-{2,}\s*Original Message\s*-{2,}|_{10,})\s*$/i
const HEADER_LINE = /^\s*(From|Sent|Date|To|Cc|Subject)\s*:/i
const FORWARD = /(-{2,}\s*Forwarded message\s*-{2,}|Begin forwarded message:)/i

function isQuoteLine(line) {
  return /^\s*>/.test(line)
}

function isBlank(line) {
  return line.trim() === ''
}

// "On Thu, Dec 17, 2026 at 10:58 PM Name <address> wrote:" — mail programs
// may wrap it onto a second (or third) line. Returns how many lines it takes.
function attributionLength(lines, index) {
  for (let length = 1; length <= 3 && index + length <= lines.length; length += 1) {
    const joined = lines.slice(index, index + length).map((line) => line.trim()).join(' ')
    if (!/^On\b/i.test(joined)) {
      return 0
    }
    if (ATTRIBUTION.test(joined)) {
      return length
    }
  }
  return 0
}

// An Outlook-style header block: "From: …" plus at least two of
// Sent/Date/To/Subject within the next few lines.
function isHeaderBlock(lines, index) {
  if (!/^\s*From\s*:/i.test(lines[index] ?? '')) {
    return false
  }
  const next = lines.slice(index + 1, index + 6).filter((line) => HEADER_LINE.test(line))
  return next.length >= 2
}

function withoutTrailingBlanks(lines) {
  const copy = [...lines]
  while (copy.length > 0 && isBlank(copy[copy.length - 1])) {
    copy.pop()
  }
  return copy
}

// Plain-text email. Returns { text, trimmed }.
export function trimQuotedText(value) {
  const full = typeof value === 'string' ? value : ''
  const keep = { text: full, trimmed: false }
  if (!full.trim() || FORWARD.test(full)) {
    return keep
  }
  const lines = full.replace(/\r\n?/g, '\n').split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    let cut = -1
    const attribution = attributionLength(lines, index)
    if (attribution > 0) {
      // Only ">" lines (and blank lines) may follow the "… wrote:" line.
      const rest = lines.slice(index + attribution)
      if (rest.some((line) => isQuoteLine(line)) && rest.every((line) => isBlank(line) || isQuoteLine(line))) {
        cut = index
      }
    } else if (isQuoteLine(lines[index])) {
      const rest = lines.slice(index)
      if (rest.every((line) => isBlank(line) || isQuoteLine(line))) {
        cut = index
      }
    } else if (OUTLOOK_SEPARATOR.test(lines[index]) && isHeaderBlock(lines, index + 1)) {
      cut = index
    } else if (isHeaderBlock(lines, index) && index > 0 && isBlank(lines[index - 1])) {
      cut = index
    }
    if (cut >= 0) {
      // Quoted lines ABOVE the cut mean the sender answered between quotes:
      // not certain, so the whole email is shown.
      if (lines.slice(0, cut).some((line) => isQuoteLine(line))) {
        return keep
      }
      const visible = withoutTrailingBlanks(lines.slice(0, cut)).join('\n')
      return visible.trim() ? { text: visible, trimmed: true } : keep
    }
  }
  return keep
}

// ---------- HTML (browser only: needs a DOM) ----------

// Quote containers written by common mail programs. Gmail, Apple Mail and
// Thunderbird quotes must be the LAST thing in the email; Outlook's reply
// header starts a quote that runs to the end by design.
const END_QUOTES = [
  '.gmail_quote_container',
  '.gmail_quote',
  'blockquote[type="cite"]',
  '.yahoo_quoted',
  '.protonmail_quote',
  '.moz-cite-prefix',
]
const OUTLOOK_QUOTES = ['#divRplyFwdMsg', '#appendonsend', '[id^="mail-editor-reference-message"]']

const BLOCKS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'FIGURE',
  'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'OL', 'P',
  'PRE', 'SECTION', 'TABLE', 'TR', 'UL',
])

function textAfter(node, root) {
  let text = ''
  let current = node
  while (current && current !== root) {
    let sibling = current.nextSibling
    while (sibling) {
      text += sibling.textContent ?? ''
      sibling = sibling.nextSibling
    }
    current = current.parentNode
  }
  return text
}

function hasImagesAfter(node, root) {
  let current = node
  while (current && current !== root) {
    let sibling = current.nextSibling
    while (sibling) {
      if (sibling.nodeType === 1 && (sibling.nodeName === 'IMG' || sibling.querySelector?.('img'))) {
        return true
      }
      sibling = sibling.nextSibling
    }
    current = current.parentNode
  }
  return false
}

// Removes node and everything after it (in reading order) inside root.
function cutFrom(node, root) {
  let current = node
  while (current && current !== root) {
    while (current.nextSibling) {
      current.nextSibling.remove()
    }
    const parent = current.parentNode
    if (current === node) {
      current.remove()
    }
    current = parent
  }
}

function answersInsideQuoteBox(box) {
  const copy = box.cloneNode(true)
  for (const quoted of copy.querySelectorAll('blockquote, .gmail_attr')) {
    quoted.remove()
  }
  if (copy.querySelector('img')) {
    return true
  }
  const left = (copy.textContent ?? '').replace(/\s+/g, ' ').trim()
  return Boolean(left) && !ATTRIBUTION.test(left)
}

function firstMatch(root, selectors) {
  const found = selectors
    .map((selector) => root.querySelector(selector))
    .filter(Boolean)
  // The earliest in reading order.
  found.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1))
  return found[0] ?? null
}

// Trims a sanitized email body element IN PLACE (pass a copy).
// Returns true when a quote was removed.
export function trimQuotedHtml(root) {
  if (!root || FORWARD.test(root.textContent ?? '')) {
    return false
  }
  const endQuote = firstMatch(root, END_QUOTES)
  const outlookQuote = firstMatch(root, OUTLOOK_QUOTES)
  let quote = null
  let outlook = false
  if (endQuote && (!outlookQuote || endQuote.compareDocumentPosition(outlookQuote) & 4)) {
    // Something written after a Gmail-style quote: an answer between quoted
    // parts. Keep everything.
    if (textAfter(endQuote, root).trim() || hasImagesAfter(endQuote, root)) {
      return false
    }
    // A quote BOX (Gmail's container, Yahoo, Proton) can hold answers the
    // sender wrote between the quoted parts. Anything in it besides the
    // quotes and the "On … wrote:" line: keep everything.
    if (endQuote.nodeName !== 'BLOCKQUOTE' && answersInsideQuoteBox(endQuote)) {
      return false
    }
    quote = endQuote
  } else if (outlookQuote) {
    quote = outlookQuote
    outlook = true
  }
  if (!quote) {
    return false
  }
  // Work on a copy; root changes only when the result is certain.
  const copy = root.cloneNode(true)
  const path = []
  for (let node = quote; node && node !== root; node = node.parentNode) {
    path.unshift([...node.parentNode.childNodes].indexOf(node))
  }
  let target = copy
  for (const index of path) {
    target = target.childNodes[index]
  }
  // Outlook puts a line above its reply header.
  if (outlook && target.previousElementSibling?.nodeName === 'HR') {
    target = target.previousElementSibling
  }
  cutFrom(target, copy)
  // Apple Mail and Thunderbird keep the "On … wrote:" line outside the quote.
  const lastBlock = [...copy.querySelectorAll('div, p, span')]
    .reverse()
    .find((element) => (element.textContent ?? '').trim())
  if (
    lastBlock &&
    ATTRIBUTION.test((lastBlock.textContent ?? '').replace(/\s+/g, ' ').trim()) &&
    !textAfter(lastBlock, copy).trim()
  ) {
    lastBlock.remove()
  }
  if (!(copy.textContent ?? '').trim() && !copy.querySelector('img')) {
    // Nothing of the sender's own would be left: show it all.
    return false
  }
  root.replaceChildren(...copy.childNodes)
  return true
}

const SKIPPED = new Set(['HEAD', 'NOSCRIPT', 'SCRIPT', 'STYLE', 'TEMPLATE', 'TITLE'])

// Where a link goes, when its words do not already say it.
function linkTarget(node) {
  const href = (node.getAttribute('href') ?? '').trim()
  if (!/^(https?:|mailto:|tel:)/i.test(href)) {
    return ''
  }
  const target = href.replace(/^(mailto|tel):/i, '')
  const plain = (value) => value.toLowerCase().replace(/\/+$/, '').replace(/^https?:\/\//, '')
  const words = (node.textContent ?? '').replace(/\s+/g, ' ').trim()
  return words && plain(words) === plain(target) ? '' : target
}

// Plain text with the line breaks a reader expects. For simple emails the
// page shows this instead of a framed copy of the email.
export function htmlToText(root) {
  let out = ''
  const walk = (node) => {
    if (node.nodeType === 3) {
      out += node.nodeValue.replace(/\s+/g, ' ')
      return
    }
    if (node.nodeType !== 1) {
      return
    }
    const name = node.nodeName
    if (SKIPPED.has(name)) {
      return
    }
    if (name === 'A') {
      node.childNodes.forEach(walk)
      const target = linkTarget(node)
      if (target) {
        out += ` (${target})`
      }
      return
    }
    if (name === 'BR') {
      out += '\n'
      return
    }
    if (name === 'PRE') {
      out += `\n${node.textContent}\n`
      return
    }
    const block = BLOCKS.has(name)
    if (block) {
      out += '\n'
    }
    node.childNodes.forEach(walk)
    if (block) {
      out += '\n'
    }
  }
  root.childNodes.forEach(walk)
  return out
    .split('\n')
    .map((line) => line.replace(/^ +| +$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// An email that is just text (no pictures or layout tables) can be shown as
// text instead of in a frame.
export function isPlainHtml(root) {
  return Boolean(root) && !root.querySelector('img, table, hr, video, picture')
}

// The subject repeats the inquiry's (or an earlier email's) in almost every
// reply: "Re: How much". Only a really different subject is worth showing.
export function subjectWorthShowing(subject, knownSubjects) {
  const clean = (value) => String(value ?? '')
    .replace(/^\s*((re|fw|fwd|aw|sv)\s*(\[\d+\])?\s*:\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
  const value = clean(subject)
  if (!value) {
    return false
  }
  return !knownSubjects.some((known) => clean(known) === value)
}
