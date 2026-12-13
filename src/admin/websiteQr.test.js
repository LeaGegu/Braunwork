import assert from 'node:assert/strict'
import test from 'node:test'
import jsQR from 'jsqr'
import {
  defaultWebsiteAddress,
  isTestAddress,
  normalizeWebsiteAddress,
  websiteQrFileName,
  websiteQrMargin,
  websiteQrMatrix,
  websiteQrPath,
  websiteQrSvg,
} from './websiteQr.js'

// Draws the code the way a phone camera would see it and reads it back.
function scan(matrix, scale = 6, margin = websiteQrMargin) {
  const size = (matrix.length + margin * 2) * scale
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255)
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (!dark) return
    for (let dy = 0; dy < scale; dy += 1) {
      for (let dx = 0; dx < scale; dx += 1) {
        const at = (((y + margin) * scale + dy) * size + (x + margin) * scale + dx) * 4
        pixels[at] = 0
        pixels[at + 1] = 0
        pixels[at + 2] = 0
      }
    }
  }))
  return jsQR(pixels, size, size)?.data ?? null
}

test('default address: the address the admin was opened from, with one slash', () => {
  assert.equal(defaultWebsiteAddress('https://www.example.com'), 'https://www.example.com/')
  assert.equal(defaultWebsiteAddress('http://localhost:5173/'), 'http://localhost:5173/')
  assert.equal(defaultWebsiteAddress('file://'), '')
  assert.equal(defaultWebsiteAddress(undefined), '')
})

test('typed addresses: plain names get https, full addresses are kept', () => {
  assert.deepEqual(normalizeWebsiteAddress('example.com'), { url: 'https://example.com/', error: '' })
  assert.deepEqual(normalizeWebsiteAddress('  www.Example.com/  '), { url: 'https://www.example.com/', error: '' })
  assert.deepEqual(normalizeWebsiteAddress('http://localhost:5173'), { url: 'http://localhost:5173/', error: '' })
  assert.deepEqual(normalizeWebsiteAddress('https://example.com/#contact'), { url: 'https://example.com/#contact', error: '' })
})

test('typed addresses: anything that is not a web address is refused with a plain message', () => {
  for (const bad of ['', '   ', 'braunwork', 'not an address', 'javascript:alert(1)', 'mailto:someone@example.com',
    'ftp://example.com', 'https://user:secret@example.com', 'data:text/html,hello', `example.com/${'a'.repeat(300)}`]) {
    const result = normalizeWebsiteAddress(bad)
    assert.equal(result.url, '', bad)
    assert.ok(result.error.length > 10, bad)
  }
})

test('test addresses: this computer and private networks, not real websites', () => {
  for (const address of ['http://localhost:5173/', 'http://127.0.0.1:5000/', 'http://192.168.1.20/', 'http://10.0.0.5/',
    'http://172.16.4.1/', 'http://office-pc.local/', 'http://[::1]/']) {
    assert.equal(isTestAddress(address), true, address)
  }
  for (const address of ['https://www.example.com/', 'https://172.15.0.1/', 'https://localhost.example.com/', 'nonsense']) {
    assert.equal(isTestAddress(address), false, address)
  }
})

test('the code really leads to the address: a QR reader reads back exactly what was put in', () => {
  for (const address of ['https://www.example.com/', 'http://localhost:5173/', 'https://example.com/#contact',
    `https://example.com/${'long-path/'.repeat(20)}`]) {
    const matrix = websiteQrMatrix(address)
    assert.ok(matrix.length >= 21 && matrix.every((row) => row.length === matrix.length))
    assert.equal(scan(matrix), address)
  }
})

test('SVG: black on white, quiet margin, and the same modules as the matrix', () => {
  const matrix = websiteQrMatrix('https://www.example.com/')
  const svg = websiteQrSvg(matrix)
  const size = matrix.length + websiteQrMargin * 2
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'))
  assert.ok(svg.includes(`viewBox="0 0 ${size} ${size}"`))
  assert.ok(svg.includes('fill="#ffffff"') && svg.includes('fill="#000000"'))
  // Rebuild the modules from the path and read them with the QR reader.
  const rebuilt = matrix.map((row) => row.map(() => false))
  for (const [, x, y, width] of websiteQrPath(matrix).matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let i = 0; i < Number(width); i += 1) rebuilt[Number(y) - websiteQrMargin][Number(x) - websiteQrMargin + i] = true
  }
  assert.deepEqual(rebuilt, matrix)
  assert.equal(scan(rebuilt), 'https://www.example.com/')
})

test('file name: names the website, nothing unsafe', () => {
  assert.equal(websiteQrFileName('https://www.example.com/', 'png'), 'qr-code-example.com.png')
  assert.equal(websiteQrFileName('http://localhost:5173/', 'svg'), 'qr-code-localhost.svg')
  assert.equal(websiteQrFileName('nonsense', 'png'), 'qr-code-website.png')
})
