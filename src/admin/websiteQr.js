// QR code of the public website (admin Website page). Everything here runs
// in the browser: no server call, nothing stored in the database.
import qrcode from 'qrcode-generator'

// Where this browser remembers the address typed for the QR code.
export const websiteQrStorageKey = 'braunwork.websiteQrAddress'
// Empty modules around the code. Scanners need at least four.
export const websiteQrMargin = 4
const maxAddressLength = 300

// The address the admin was opened from: the public website lives at the
// same address, at "/".
export function defaultWebsiteAddress(origin) {
  return typeof origin === 'string' && /^https?:\/\//.test(origin) ? `${origin.replace(/\/+$/, '')}/` : ''
}

// Turns what a person typed ("braunwork.com", "www.…", a full address) into
// a web address, or says in plain words what is wrong with it.
export function normalizeWebsiteAddress(text) {
  const typed = String(text ?? '').trim()
  if (!typed) {
    return { url: '', error: 'Type the address of the website.' }
  }
  if (typed.length > maxAddressLength) {
    return { url: '', error: `Use an address of up to ${maxAddressLength} characters.` }
  }
  const invalid = { url: '', error: 'This does not look like a website address. Example: https://www.example.com' }
  if (/\s/.test(typed)) {
    return invalid
  }
  let url
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`)
  } catch {
    return invalid
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { url: '', error: 'The address must start with https:// or http://' }
  }
  if (url.username || url.password) {
    return invalid
  }
  const host = url.hostname
  if (!host.includes('.') && host !== 'localhost' && !host.startsWith('[')) {
    return invalid
  }
  return { url: url.href, error: '' }
}

// An address that only works on this computer or inside this network. A QR
// code for it is fine for trying things out, but useless on printed material.
export function isTestAddress(address) {
  let host
  try {
    host = new URL(address).hostname
  } catch {
    return false
  }
  return host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.startsWith('[') ||
    /^(127|10)\.\d+\.\d+\.\d+$/.test(host) || /^192\.168\.\d+\.\d+$/.test(host) || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host) ||
    /^169\.254\.\d+\.\d+$/.test(host)
}

// The QR code as rows of true (dark) and false (light). Error correction
// level M: still readable when part of a printed code is worn or covered.
export function websiteQrMatrix(address) {
  const code = qrcode(0, 'M')
  code.addData(address, 'Byte')
  code.make()
  const size = code.getModuleCount()
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, column) => code.isDark(row, column)))
}

// The dark modules as one SVG path, one unit per module, margin included.
export function websiteQrPath(matrix, margin = websiteQrMargin) {
  const parts = []
  matrix.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      if (!row[x]) {
        x += 1
        continue
      }
      let end = x
      while (end < row.length && row[end]) end += 1
      parts.push(`M${x + margin} ${y + margin}h${end - x}v1h-${end - x}z`)
      x = end
    }
  })
  return parts.join('')
}

// A complete SVG file: black on white, sharp at any print size.
export function websiteQrSvg(matrix, { pixels = 1024, margin = websiteQrMargin } = {}) {
  const size = matrix.length + margin * 2
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">`,
    `<rect width="${size}" height="${size}" fill="#ffffff"/>`,
    `<path d="${websiteQrPath(matrix, margin)}" fill="#000000"/>`,
    '</svg>',
  ].join('')
}

// A file name that says which website the code leads to.
export function websiteQrFileName(address, extension) {
  let host = 'website'
  try {
    host = new URL(address).hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '') || 'website'
  } catch {
    // keep the general name
  }
  return `qr-code-${host}.${extension}`
}
