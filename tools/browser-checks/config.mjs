// Shared settings for the browser checks. Local machine only.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const HERE = path.dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = path.resolve(HERE, '..', '..')
export const LOCAL_HOST = '127.0.0.1'

// Generated files (screenshots, browser profiles) stay in git-ignored folders.
export const OUT_DIR = path.join(HERE, '.out')
export const profileDir = (name) => path.join(HERE, `.edge-profile-${name}`)

const DEFAULT_EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'

// Microsoft Edge (or another Chromium browser) in headless mode. Set EDGE_PATH
// to use a different install location.
export function browserPath() {
  const edge = process.env.EDGE_PATH ?? DEFAULT_EDGE
  if (!fs.existsSync(edge)) {
    throw new Error(`Browser not found at ${edge}. Set EDGE_PATH to a Chromium-based browser.`)
  }
  return edge
}

// Headless browser flags; the DevTools port binds to 127.0.0.1 only.
export function browserArgs(debugPort, profile) {
  return ['--headless=new', `--remote-debugging-port=${debugPort}`, `--remote-debugging-address=${LOCAL_HOST}`,
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--hide-scrollbars', 'about:blank']
}

// Refuses any page URL that isn't on this machine's 127.0.0.1.
export function requireLocalUrl(value, label) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${label} is not a valid URL.`)
  }
  if (url.protocol !== 'http:' || url.hostname !== LOCAL_HOST) {
    throw new Error(`${label} must be http://127.0.0.1:<port> (the fake API), got ${value}`)
  }
  return url.origin
}

// Ports used by the fake API servers and the browsers' DevTools endpoints.
export const PORTS = Object.freeze({
  apiOn: Number(process.env.BROWSER_CHECK_PORT_ON ?? 5098),
  apiOff: Number(process.env.BROWSER_CHECK_PORT_OFF ?? 5097),
  apiW1Only: Number(process.env.BROWSER_CHECK_PORT_W1 ?? 5096),
  apiW2Only: Number(process.env.BROWSER_CHECK_PORT_W2 ?? 5095),
  debugPublic: 9341,
  debugWebsite: 9342,
  debugStaff: 9343,
  debugProjects: 9344,
  debugPortfolio: 9345,
  debugCustomers: 9346,
  debugDashboard: 9347,
  debugSettings: 9348,
  debugInquiries: 9349,
  debugOrder: 9350,
})
