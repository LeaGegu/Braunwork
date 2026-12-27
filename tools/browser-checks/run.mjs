// Runs every browser check against the FAKE API: public Contact/Footer,
// the admin Website page, the Staff Management website-access switch, the
// admin Projects page, a project's Website tab with the public
// Portfolio, the public page of all projects with the featured projects (the star
// beside a project), Customer Management with the customer cards on an inquiry
// and a project, Inquiry Management, the admin Dashboard and Settings (Team, Activity, System).
// Usage: npm run check:browser   (builds dist first, then runs this file)
// Local only: servers bind to 127.0.0.1; no real backend, database or .env.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { HERE, LOCAL_HOST, PORTS, REPO_ROOT } from './config.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

if (!fs.existsSync(path.join(REPO_ROOT, 'dist', 'index.html'))) {
  console.error('dist/ is missing. Run `npm run build` first (npm run check:browser does this).')
  process.exit(1)
}

function startMock(port, mode) {
  const args = [path.join(HERE, 'mock-api.mjs'), REPO_ROOT, String(port)]
  if (mode !== 'on') args.push(mode)
  return spawn(process.execPath, args, { stdio: 'ignore' })
}

async function waitForServer(port) {
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(`http://${LOCAL_HOST}:${port}/api/website/content`)
      if (response.ok) return
    } catch { /* not listening yet */ }
    await sleep(100)
  }
  throw new Error(`Fake API on port ${port} did not start.`)
}

function runScript(file, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(HERE, file), ...args], { stdio: 'inherit' })
    child.on('exit', (code) => resolve(code ?? 1))
  })
}

// Fresh fake servers for each driver, because the drivers change the fake data.
async function withMocks(run) {
  const on = startMock(PORTS.apiOn, 'on')
  const off = startMock(PORTS.apiOff, 'off')
  // A database that only has Contact and Footer (no page sections).
  const w1Only = startMock(PORTS.apiW1Only, 'w1')
  // A database that has the page sections but not the fields added later
  // (the Home video, the core values with two texts).
  const w2Only = startMock(PORTS.apiW2Only, 'w2')
  try {
    await waitForServer(PORTS.apiOn)
    await waitForServer(PORTS.apiOff)
    await waitForServer(PORTS.apiW1Only)
    await waitForServer(PORTS.apiW2Only)
    return await run(`http://${LOCAL_HOST}:${PORTS.apiOn}`, `http://${LOCAL_HOST}:${PORTS.apiOff}`, `http://${LOCAL_HOST}:${PORTS.apiW1Only}`, `http://${LOCAL_HOST}:${PORTS.apiW2Only}`)
  } finally {
    on.kill()
    off.kill()
    w1Only.kill()
    w2Only.kill()
    await sleep(300)
  }
}

const outcomes = []
console.log('\n=== Public Contact and Footer ===')
outcomes.push(['public', await runScript('check-public.mjs', [])])
console.log('\n=== Admin Website page ===')
outcomes.push(['website', await withMocks((on, offUrl, w1Only, w2Only) => runScript('drive-website.mjs', [on, offUrl, path.join(HERE, '.out', 'website'), w1Only, w2Only]))])
console.log('\n=== Staff list (Settings → Team) website access ===')
outcomes.push(['staff', await withMocks((on, offUrl) => runScript('drive-staff.mjs', [on, offUrl]))])
console.log('\n=== Admin Projects page ===')
outcomes.push(['projects', await withMocks((on, offUrl) => runScript('drive-projects.mjs', [on, offUrl]))])
console.log('\n=== Project Website tab and public Portfolio ===')
outcomes.push(['portfolio', await withMocks((on, offUrl, w1Only) => runScript('drive-portfolio.mjs', [on, offUrl, w1Only]))])

console.log('\n=== All projects page and the featured projects (the star) ===')
outcomes.push(['featured', await withMocks((on, offUrl, w1Only) => runScript('drive-featured.mjs', [on, w1Only]))])

console.log('\n=== Customer Management and the customer cards ===')
outcomes.push(['customers', await withMocks((on, offUrl) => runScript('drive-customers.mjs', [on, offUrl]))])

console.log('\n=== Inquiry Management: views, three states, replies without quotes ===')
outcomes.push(['inquiries', await withMocks((on, offUrl) => runScript('drive-inquiries.mjs', [on, offUrl]))])

console.log('\n=== Admin Dashboard ===')
outcomes.push(['dashboard', await withMocks((on, offUrl) => runScript('drive-dashboard.mjs', [on, offUrl]))])

console.log('\n=== Settings: Team, Activity, System ===')
outcomes.push(['settings', await withMocks((on, offUrl) => runScript('drive-settings.mjs', [on, offUrl]))])

console.log('\n=== Summary ===')
for (const [name, code] of outcomes) console.log(`${code === 0 ? 'PASS' : 'FAIL'} ${name}`)
process.exitCode = outcomes.every(([, code]) => code === 0) ? 0 : 1
