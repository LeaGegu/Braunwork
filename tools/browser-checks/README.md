# Browser checks (fake API)

Real-browser checks of the W1 pages, run against a **fake** local API. They
complement the unit tests (`node --test src shared`) by clicking through the
built site in headless Microsoft Edge.

**These checks prove the pages behave correctly against the fake API only.
They do not test the real backend, Supabase or the W1 database functions.**

## Run

```
npm run check:browser
```

This builds the site (`npm run build`), then `tools/browser-checks/run.mjs`:

1. **Public Contact and Footer** (`check-public.mjs`): the site with no API,
   with W1 switched off, and with published content; desktop and phone width.
2. **Admin Website page** (`drive-website.mjs`): 245 checks covering admin,
   staff with access, staff without access, W1 off, and widths 1440, 768
   and 390. The page works visual first: the Overview cards (a picture of
   each public section, status, photo counts), a section's parts as cards
   with the live picture beside them, one item (text, entry with its
   photo, photo spot, the video) with the live picture zoomed to it,
   saving text and photos apart (including a save where only one part
   fails, and an unknown result that must be reloaded), Preview &
   publish (the Photos row publishes the photos of every section
   together), history, restore and discard, the Projects tab, the QR
   code, the core values, the further pictures of a service tile and a
   material close-up and the photo of a further service (the "More
   pictures" part, preview and publish, the public set and its
   full-screen view, phone width), and a database that does not have
   the later fields yet (a fourth fake API in mode `w2`). The test clip and its
   still picture are in `fixtures/` (a 3-second test pattern, no real
   footage). Test hooks of the fake API: `/__test/bump?key=` (someone
   else saves), `/__test/fail-next-save?key=&mode=unknown|error`,
   `/__test/draft-count?key=`.
3. **Staff Management website access** (`drive-staff.mjs`): 21 checks.
4. **Admin Projects page** (`drive-projects.mjs`): 66 checks covering an
   admin, staff with project access, view-only staff, Projects switched
   off, the project switch in Staff Management, and phone width.
5. **Project Website tab and public Portfolio** (`drive-portfolio.mjs`):
   123 checks covering the Website tab of a project (draft, preview, photo
   choice, publish, publish changes, unpublish, a conflict, the layout of
   its buttons), an editor and a view-only staff member, what a visitor
   gets before and after each step (home section, project page, photos,
   direct addresses), navigation from the project page, the website side
   switched off, a backend older than the feature, and phone width.

Each driver gets fresh fake servers. The run fails if any check fails, a
page throws an error, or a driver stops early.

## Settings

| Variable | Default | Purpose |
|---|---|---|
| `EDGE_PATH` | `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` | Chromium-based browser to run headless |
| `BROWSER_CHECK_PORT_ON` | `5098` | Fake API with W1 switched on |
| `BROWSER_CHECK_PORT_OFF` | `5097` | Fake API with W1 switched off |

Browser DevTools ports are 9341–9345.

## Safety

- Everything binds to `127.0.0.1`: the fake API servers, and the browsers'
  DevTools endpoints (`--remote-debugging-address=127.0.0.1`). The drivers
  refuse any base URL that isn't `http://127.0.0.1:<port>`.
- `mock-api.mjs` serves the built `dist/` and imitates `/api/auth`,
  `/api/admin/website`, `/api/admin/staff`, `/api/admin/projects`,
  `/api/website/content` and the public Portfolio routes under
  `/api/website` with in-memory fake data (fake names, `@example.com` logins, fake passwords).
  It never reads `.env` and never contacts the real backend, Supabase or Gmail.
- Screenshots go to `tools/browser-checks/.out/` and browser profiles to
  `tools/browser-checks/.edge-profile-*`; both are git-ignored.

## Files

| File | Purpose |
|---|---|
| `config.mjs` | Shared settings: browser path, ports, local-only checks, output folders |
| `mock-api.mjs` | Fake API and static server for `dist/` |
| `check-public.mjs` | Public Contact and Footer check (starts its own fake servers) |
| `drive-website.mjs` | Admin Website page driver |
| `drive-staff.mjs` | Staff Management website-access driver |
| `drive-projects.mjs` | Admin Projects page driver |
| `drive-portfolio.mjs` | Project Website tab and public Portfolio driver |
| `run.mjs` | Runs all five and reports a summary |
