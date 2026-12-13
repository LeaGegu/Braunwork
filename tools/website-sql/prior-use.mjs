// Gives the throwaway W1 database the history of a database that has been
// in real use before W2 arrives:
//
//   bash tools/website-sql/setup-rehearsal.sh
//   node tools/website-sql/prior-use.mjs
//
// The shared database is in that state since 2026-12-13 (its Footer was
// edited and published through the real backend), so W2 must be rehearsed
// on a database with saved, previewed, published, restored and discarded
// Contact and Footer versions, an open preview, a staff access change and a
// refused call, not only on a freshly seeded one. Every call goes the way
// the backend's calls go (authenticator, then service_role). Fake data,
// throwaway container only; never the local Supabase stack, never the
// shared database.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { builtInSiteContent } from '../../src/data/siteContent.js'

const CONTAINER = 'bw-rehearsal-db'
const ADMIN = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'

function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', windowsHide: true })
  return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const lit = (text) => `'${String(text).replaceAll("'", "''")}'`
const json = (content) => `${lit(JSON.stringify(content))}::jsonb`
const uuid = () => crypto.randomUUID()
function call(expression) {
  const r = docker(['exec', '-i', CONTAINER, 'psql', '-U', 'authenticator', '-h', '127.0.0.1', '-d', 'postgres', '-X', '-q', '-A', '-t',
    '-v', 'ON_ERROR_STOP=1'], `\\set VERBOSITY verbose\nSET ROLE service_role;\nSELECT ${expression};`)
  if (r.status === 0) return { ok: true, data: r.out === '' ? null : JSON.parse(r.out) }
  return { ok: false, code: /ERROR:\s+([0-9A-Z]{5}):/.exec(r.err)?.[1] ?? 'unknown', message: r.err.split('\n')[0] }
}
function must(label, result, wantCode = null) {
  const ok = wantCode ? result.code === wantCode : result.ok
  if (!ok) throw new Error(`${label}: ${result.message ?? `expected ${wantCode}, the call was accepted`}`)
  console.log(`  ${label}`)
  return result.data
}
const asPostgres = (sql) => {
  const r = docker(['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], sql)
  if (r.status !== 0) throw new Error(r.err)
  return r.out
}

const inspect = docker(['inspect', '-f', '{{.Name}}|{{.State.Running}}|{{.Config.Image}}|{{json .HostConfig.PortBindings}}|{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', CONTAINER])
const [name, running, image, bindings, networks] = inspect.out.split('|')
if (inspect.status !== 0 || name !== `/${CONTAINER}` || running !== 'true' || image !== 'ghcr.io/supabase/postgres:17.11.0.006'
    || !['{}', 'null'].includes(bindings) || networks.trim() !== 'bw-rehearsal-net') {
  throw new Error(`refusing: ${CONTAINER} must be the running throwaway container (pinned image, network bw-rehearsal-net, no published port)`)
}
const start = asPostgres(`SELECT (to_regclass('braunwork_private.website_documents') IS NOT NULL)::text || '/' ||
  (to_regprocedure('braunwork_private.website_validate_fields(jsonb, jsonb)') IS NOT NULL)::text || '/' ||
  (SELECT count(*) FROM braunwork_private.website_document_versions)`)
if (start !== 'true/false/2') throw new Error(`the container must have a freshly seeded W1 and no W2 (found ${start}); create a fresh one`)

const save = (actor, key, revision, content) => call(`public.website_save_draft(${lit(actor)}, ${lit(key)}, ${revision}, ${json(content)}, '{}'::text[], ${lit(uuid())})`)
const preview = (key, revision) => call(`public.website_open_preview(${lit(ADMIN)}, ${lit(key)}, ${revision}, ${lit(uuid())})`)

console.log('Footer: edited, previewed, published; edited again and discarded')
const footer = { ...structuredClone(builtInSiteContent.footer), company_name: 'Rehearsal Builders Corporation' }
must('draft saved', save(ADMIN, 'footer', 0, footer))
const footerPreview = must('preview opened', preview('footer', 1))
must('published', call(`public.website_publish(${lit(ADMIN)}, 'footer', ${lit(footerPreview.preview_token)}, ${lit(uuid())})`))
must('second draft saved', save(ADMIN, 'footer', 1, { ...footer, service_labels: [...footer.service_labels.slice(0, 5), 'Rehearsal label'] }))
must('second draft discarded', call(`public.website_discard_draft(${lit(ADMIN)}, 'footer', 2, ${lit(uuid())})`))

console.log('Contact: edited, preview left open, first version restored, staff draft on top')
const contact = { ...structuredClone(builtInSiteContent.contact), location: 'Rehearsal City, Cavite, Philippines' }
must('draft saved', save(ADMIN, 'contact', 0, contact))
must('preview opened and left unused', preview('contact', 1))
const first = must('history read', call(`public.website_list_versions(${lit(ADMIN)}, 'contact', 20, NULL)`)).at(-1)
must('first version restored as the draft', call(`public.website_restore_version(${lit(ADMIN)}, 'contact', ${lit(first.version_id)}, 1, ${lit(uuid())})`))
must('staff without website access is refused', save(STAFF, 'contact', 2, contact), '42501')
must('staff given website access', call(`public.admin_set_staff_website_access(${lit(ADMIN)}, ${lit(STAFF)}, true, ${lit(uuid())})`))
must('staff saves a draft', save(STAFF, 'contact', 2, { ...contact, location: 'Staff Rehearsal City, Cavite, Philippines' }))
must('staff cannot publish it', call(`public.website_open_preview(${lit(STAFF)}, 'contact', 3, ${lit(uuid())})`), '42501')
must('staff website access removed again', call(`public.admin_set_staff_website_access(${lit(ADMIN)}, ${lit(STAFF)}, false, ${lit(uuid())})`))

const published = must('public read', call('public.website_get_published()'))
if (published.footer.company_name !== footer.company_name || published.contact.location !== builtInSiteContent.contact.location) {
  throw new Error('the published content is not what this script published')
}
console.log(`\nprior use recorded: ${asPostgres(`SELECT format('%s requests, %s versions, %s previews, %s security events; footer published %s time(s), contact draft at revision %s',
  (SELECT count(*) FROM braunwork_private.website_requests), (SELECT count(*) FROM braunwork_private.website_document_versions),
  (SELECT count(*) FROM braunwork_private.website_preview_grants), (SELECT count(*) FROM braunwork_private.website_security_events),
  (SELECT published_generation FROM braunwork_private.website_documents WHERE doc_key = 'footer'),
  (SELECT draft_revision FROM braunwork_private.website_documents WHERE doc_key = 'contact'))`)}`)
