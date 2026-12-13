import { useEffect, useId, useMemo, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import {
  defaultWebsiteAddress,
  isTestAddress,
  normalizeWebsiteAddress,
  websiteQrFileName,
  websiteQrMargin,
  websiteQrMatrix,
  websiteQrPath,
  websiteQrStorageKey,
  websiteQrSvg,
} from './websiteQr.js'

// The address this browser used last time, if any. Storage can be blocked
// (private window); the page then simply starts from its own address.
function rememberedAddress() {
  try {
    return window.localStorage.getItem(websiteQrStorageKey) ?? ''
  } catch {
    return ''
  }
}

function rememberAddress(address) {
  try {
    window.localStorage.setItem(websiteQrStorageKey, address)
  } catch {
    // not remembered; nothing else depends on it
  }
}

function saveFile(blob, name) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// A PNG with whole-number module sizes, so every square stays sharp in print.
function pngBlob(matrix, pixels = 1200) {
  const size = matrix.length + websiteQrMargin * 2
  const scale = Math.max(1, Math.floor(pixels / size))
  const canvas = document.createElement('canvas')
  canvas.width = size * scale
  canvas.height = size * scale
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#000000'
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) context.fillRect((x + websiteQrMargin) * scale, (y + websiteQrMargin) * scale, scale, scale)
  }))
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

// Button plus dialog: the QR code people scan to open the public website.
// Made in the browser from the address shown; nothing is sent anywhere.
function WebsiteQrButton() {
  const dialogRef = useRef(null)
  const id = useId()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return undefined
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
    return () => { if (dialog.open) dialog.close() }
  }, [open])

  const show = () => {
    setTyped(rememberedAddress() || defaultWebsiteAddress(window.location.origin))
    setNotice('')
    setOpen(true)
  }
  const { url, error } = useMemo(() => normalizeWebsiteAddress(typed), [typed])
  const matrix = useMemo(() => (url ? websiteQrMatrix(url) : null), [url])
  const size = matrix ? matrix.length + websiteQrMargin * 2 : 0

  const download = async (kind) => {
    if (!matrix) return
    const blob = kind === 'svg'
      ? new Blob([websiteQrSvg(matrix)], { type: 'image/svg+xml' })
      : await pngBlob(matrix)
    if (!blob) {
      setNotice('The picture could not be made. Please try again.')
      return
    }
    saveFile(blob, websiteQrFileName(url, kind))
    rememberAddress(url)
    setNotice(kind === 'svg' ? 'SVG file saved to your downloads.' : 'PNG picture saved to your downloads.')
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setNotice('Address copied.')
    } catch {
      setNotice('The address could not be copied. Select it and copy it by hand.')
    }
  }

  return (
    <>
      <button className="adm-btn adm-btn-soft" onClick={show} type="button">
        <Icon name="qr" />
        Website QR code
      </button>
      <dialog
        aria-labelledby={`${id}-title`}
        className="adm-qr"
        onCancel={(event) => { event.preventDefault(); setOpen(false) }}
        onClick={(event) => { if (event.target === event.currentTarget) setOpen(false) }}
        ref={dialogRef}
      >
        {open && (
          <div className="adm-qr-body">
            <div className="adm-qr-head">
              <div>
                <p className="adm-crumb">Public website</p>
                <h2 id={`${id}-title`}>Website QR code</h2>
              </div>
              <button aria-label="Close" className="adm-qr-close" onClick={() => setOpen(false)} type="button">
                <Icon name="close" />
              </button>
            </div>
            <p className="adm-help">
              People who point a phone camera at this code open the website. Use it on business cards, brochures,
              signs and quotations.
            </p>

            <label className="adm-label" htmlFor={`${id}-address`}>Website address the code opens</label>
            <input
              aria-describedby={`${id}-address-help`}
              aria-invalid={error ? true : undefined}
              autoComplete="off"
              className="adm-input"
              id={`${id}-address`}
              inputMode="url"
              onChange={(event) => { setTyped(event.target.value); setNotice('') }}
              spellCheck={false}
              type="text"
              value={typed}
            />
            <p className="adm-help" id={`${id}-address-help`}>
              Check that this is the address visitors use. The code changes as you type.
            </p>
            {error && <p className="adm-w-err" role="alert">{error}</p>}
            {url && isTestAddress(url) && (
              <p className="adm-alert is-info" role="status">
                This is a test address that only works on this computer or network. Before you print the code, type
                the real address of the website.
              </p>
            )}

            {matrix && (
              <>
                <figure className="adm-qr-figure">
                  <svg
                    aria-label={`QR code that opens ${url}`}
                    role="img"
                    shapeRendering="crispEdges"
                    viewBox={`0 0 ${size} ${size}`}
                  >
                    <rect fill="#ffffff" height={size} width={size} />
                    <path d={websiteQrPath(matrix)} fill="#000000" />
                  </svg>
                  <figcaption>{url}</figcaption>
                </figure>
                <div className="adm-w-actions adm-qr-actions">
                  <button className="adm-btn adm-btn-bronze adm-btn-sm" onClick={() => download('png')} type="button">
                    <Icon name="download" />
                    Download PNG
                  </button>
                  <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={() => download('svg')} type="button">
                    <Icon name="download" />
                    Download SVG
                  </button>
                  <button className="adm-btn adm-btn-soft adm-btn-sm" onClick={copy} type="button">
                    Copy address
                  </button>
                </div>
                <p className="adm-help">
                  PNG suits documents and most printing. SVG stays sharp at any size (large signs, professional
                  print). Keep the white border around the code, print it at least 2 cm wide, and scan it once with a
                  phone before printing many copies.
                </p>
              </>
            )}
            {notice && <p className="adm-alert is-success" role="status">{notice}</p>}
          </div>
        )}
      </dialog>
    </>
  )
}

export default WebsiteQrButton
