// FAKE inquiries and customers for the browser checks (used by
// mock-api.mjs). Follows backend/routes/customers.js and the rules of
// backend/sql/c1_customers.sql in simplified form: customer access =
// active and (admin or "manage inquiries"); nothing is linked or merged
// automatically; an inquiry's own name, email and phone are never changed;
// an archived customer cannot be linked; the history records every link
// and unlink. Fake people and fake addresses only.
import { randomUUID } from 'node:crypto'
import { customerLimits, normalizeContact, validateContact, validateContacts, validateCustomer } from '../../shared/customerSpec.js'
import { projectLimits, projectTypeKeys } from '../../shared/projectSpec.js'

export function createCustomersMock({ enabled, profiles, projects, addProject, projectTime, send, fail, readBody }) {
  let clock = Date.parse('2026-12-02T01:00:00Z')
  const now = () => new Date((clock += 60_000)).toISOString()

  const inquiries = [
    { id: '30000000-0000-4000-8000-000000000001', name: 'Ana Sample', email: 'ana.sample@example.com', phone: '0917 555 0101', category: 'Modular Kitchen', subject: 'Sample kitchen inquiry', message: 'Sample message about a kitchen.\nSecond line.' },
    { id: '30000000-0000-4000-8000-000000000002', name: 'Ben Sample', email: 'family@example.com', phone: '+63 917 555 0202', category: 'Closet', subject: 'Sample closet inquiry', message: 'Sample message about a closet.' },
    { id: '30000000-0000-4000-8000-000000000003', name: 'Dina Sample', email: 'dina.sample@example.com', phone: '', category: 'Renovation', subject: 'Sample renovation inquiry', message: 'Sample message about a renovation.' },
  ].map((row) => ({ ...row, status: 'new', created_at: now(), updated_at: now(), assigned_to: null, assigned_to_name: null, follow_up_at: null, follow_up_note: null, customer_id: null }))

  // A short email conversation on Dina Sample's inquiry, as the backend
  // returns it: a staff reply, then three answers from the customer. Mail
  // programs quote the earlier email under an answer; the page shows only
  // the new part when the quote is recognised for certain.
  const conversation = new Map([[inquiries[2].id, [
    { id: '31000000-0000-4000-8000-000000000001', message_type: 'outbound', sender_id: 'a0000000-0000-4000-8000-000000000005', body: 'Hello Dina,\nThank you for your message. Could we visit on Saturday morning?', html_body: null, sender_email: null, recipient_email: 'dina.sample@example.com', subject: 'Re: Sample renovation inquiry', received_at: null, created_at: '2026-12-02T02:00:00.000Z', delivery: { status: 'delivered' } },
    { id: '31000000-0000-4000-8000-000000000002', message_type: 'inbound', sender_id: null, body: 'Saturday works for us. See you at nine.\n\nOn Wed, 2 Dec 2026 at 10:00, Braunwork Builders Corporation <inquiries@example.com> wrote:\n> Hello Dina,\n> Thank you for your message. Could we visit on Saturday morning?\n> Old quoted line', html_body: null, sender_email: 'dina.sample@example.com', recipient_email: 'reply@example.com', subject: 'Re: Sample renovation inquiry', received_at: '2026-12-02T03:00:00.000Z', created_at: '2026-12-02T03:00:05.000Z' },
    { id: '31000000-0000-4000-8000-000000000003', message_type: 'inbound', sender_id: null, body: 'One more thing: the kitchen wall is load-bearing.', html_body: '<div dir="ltr">One more thing: the kitchen wall is load-bearing.</div><br><div class="gmail_quote"><div class="gmail_attr">On Wed, 2 Dec 2026 at 10:00 Braunwork wrote:</div><blockquote class="gmail_quote">Hello Dina, Old quoted HTML line</blockquote></div>', sender_email: 'dina.sample@example.com', recipient_email: 'reply@example.com', subject: 'Re: Sample renovation inquiry', received_at: '2026-12-02T04:00:00.000Z', created_at: '2026-12-02T04:00:05.000Z' },
    { id: '31000000-0000-4000-8000-000000000004', message_type: 'inbound', sender_id: null, body: 'Answers below.\n\n> Could we visit on Saturday morning?\nYes, after nine.\n> Old quoted question', html_body: null, sender_email: 'dina.sample@example.com', recipient_email: 'reply@example.com', subject: 'Re: Sample renovation inquiry', received_at: '2026-12-02T05:00:00.000Z', created_at: '2026-12-02T05:00:05.000Z' },
    { id: '31000000-0000-4000-8000-000000000005', message_type: 'inbound', sender_id: null, body: 'Answers below.', html_body: '<div dir="ltr">Answers below.</div><br><div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">On Wed, 2 Dec 2026 at 10:00 Braunwork wrote:<br></div><blockquote class="gmail_quote">Gmail quoted question one</blockquote><div>Yes, the side gate is open after nine.</div><blockquote class="gmail_quote">Gmail quoted question two</blockquote></div>', sender_email: 'dina.sample@example.com', recipient_email: 'reply@example.com', subject: 'Re: Sample renovation inquiry', received_at: '2026-12-02T06:00:00.000Z', created_at: '2026-12-02T06:00:05.000Z' },
  ]]])
  const inquiryStatusList = ['new', 'in_progress', 'waiting', 'resolved', 'archived']
  const inquiryGroups = { open: ['new', 'in_progress', 'waiting'], closed: ['resolved', 'archived'] }

  const customers = []
  const contacts = []
  const links = new Map() // project id -> { customer_id, source_inquiry_id, updated_at }
  const activity = []
  // For the checks: the next create is saved, but its answer is "lost"
  // (503), as when a connection drops after the database committed.
  let loseNext = false
  const answerLost = (res) => { loseNext = false; return fail(res, 503, 'The change could not be saved right now.', 'SAVE_UNAVAILABLE') }

  function addCustomer({ name, company = '', location = '', notes = '' }, list = []) {
    const at = now()
    const row = { id: randomUUID(), name, company, location, notes, archived: false, archived_at: null, created_at: at, updated_at: at }
    customers.push(row)
    for (const contact of list) addContactRow(row.id, contact)
    return row
  }
  function addContactRow(customerId, { kind, value, label = '' }) {
    const at = now()
    const row = { id: randomUUID(), customer_id: customerId, kind, value, label, created_at: at, updated_at: at }
    contacts.push(row)
    return row
  }
  // Ana Sample's email is stored in another case: the inquiry still matches.
  addCustomer({ name: 'Ana Sample', company: 'Sample Household', location: 'Sample City', notes: 'Sample private note.\nStaff only.' },
    [{ kind: 'email', value: 'Ana.Sample@example.com', label: 'Personal' }])
  // A family sharing one email address (allowed).
  addCustomer({ name: 'Ben Sample', location: 'Sample Town' }, [{ kind: 'email', value: 'family@example.com', label: 'Family' }])
  addCustomer({ name: 'Carla Sample', company: 'Sample Studio' }, [{ kind: 'email', value: 'family@example.com', label: 'Family' }, { kind: 'phone', value: '0917 555 0303', label: 'Mobile' }])
  const archived = addCustomer({ name: 'Old Sample Customer' }, [{ kind: 'email', value: 'dina.sample@example.com', label: '' }])
  archived.archived = true
  archived.archived_at = now()

  const accessOf = (me) => ({
    canManage: me.is_active === true && (me.role === 'admin' || me.can_manage_inquiries === true),
    canEditProjects: me.is_active === true && (me.role === 'admin' || me.can_manage_projects === true),
  })
  const customerById = (id) => customers.find((row) => row.id === id)
  const contactsOf = (id) => contacts.filter((row) => row.customer_id === id)
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.created_at.localeCompare(b.created_at))
  const withContacts = (row) => ({ ...row, contacts: contactsOf(row.id) })
  const inquiryView = ({ id, name, email, phone, subject, category, status, created_at }) => ({ id, name, email, phone, subject, category, status, created_at })
  const log = (me, customerId, action, target) => activity.push({
    id: randomUUID(), customer_id: customerId, action, inquiry_id: action.startsWith('inquiry') ? target : null,
    project_id: action.startsWith('project') ? target : null, actor_name: me.full_name, created_at: now(),
  })
  const usable = (id) => {
    const row = customerById(id)
    if (!row) return { status: 404, message: 'The customer was not found.' }
    if (row.archived) return { status: 409, code: 'CUSTOMER_ARCHIVED', message: 'This customer is archived. Unarchive it before linking.' }
    return null
  }
  function matchesFor(email, phone) {
    const wanted = []
    if (email) wanted.push(['email', normalizeContact('email', email)])
    const phoneKey = phone ? normalizeContact('phone', phone) : ''
    if (phoneKey.length >= 7) wanted.push(['phone', phoneKey])
    const found = new Map()
    for (const [kind, key] of wanted) {
      for (const row of contacts) {
        if (row.kind === kind && normalizeContact(kind, row.value) === key) found.set(row.customer_id, [...new Set([...(found.get(row.customer_id) ?? []), kind])])
      }
    }
    return [...found].map(([id, by]) => ({ ...withContacts(customerById(id)), matched_by: by.sort() }))
  }
  function search(text, filter) {
    const q = text.trim().toLowerCase()
    const digits = q.replace(/[^0-9]/g, '')
    return customers
      .filter((row) => filter === 'all' || row.archived === (filter === 'archived'))
      .filter((row) => !q || [row.name, row.company, row.location].some((v) => v.toLowerCase().includes(q))
        || contactsOf(row.id).some((c) => c.value.toLowerCase().includes(q)
          || (c.kind === 'phone' && digits.length >= 4 && normalizeContact('phone', c.value).includes(normalizeContact('phone', q).slice(-Math.min(digits.length, 10))))))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }
  const projectRow = (id) => projects.find((row) => row.id === id)
  const projectFields = ({ id, name, status, project_type, updated_at }) => ({ id, name, status, project_type, updated_at })
  function related(id) {
    const own = inquiries.filter((row) => row.customer_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at))
    const projectList = [...links].filter(([, link]) => link.customer_id === id && projectRow(link.project_id ?? ''))
      .map(([projectId, link]) => ({ ...projectFields(projectRow(projectId)), source_inquiry_id: link.source_inquiry_id, linked_at: link.created_at }))
    const history = activity.filter((row) => row.customer_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(({ customer_id, ...row }) => {
        void customer_id
        return { ...row, target: row.inquiry_id ? inquiries.find((i) => i.id === row.inquiry_id)?.subject ?? null : projectRow(row.project_id)?.name ?? null }
      })
    return { inquiries: own.map(inquiryView), projects: projectList, activity: history }
  }

  // ---- Inquiries (enough for the inquiry page) ----
  async function inquiriesApi(req, res, url, me) {
    const p = url.pathname
    if (!accessOf(me).canManage) return fail(res, 403, 'Inquiry access is required.')
    if (failNextInquiry && p === failNextInquiry) { failNextInquiry = ''; return fail(res, 503, 'Database unavailable.') }
    if (p === '/api/admin/inquiries/summary') {
      const count = (status) => inquiries.filter((row) => row.status === status).length
      return send(res, 200, { success: true, data: { total: inquiries.length, new: count('new'), in_progress: count('in_progress'), waiting: count('waiting'), resolved: count('resolved'), archived: count('archived') } })
    }
    // Follow-ups for the dashboard, following backend/routes/inquiries.js:
    // a local day window, open inquiries only, three groups of at most 5.
    if (p === '/api/admin/inquiries/follow-ups') {
      const keys = [...url.searchParams.keys()].sort()
      const start = Date.parse(url.searchParams.get('day_start') ?? '')
      const end = Date.parse(url.searchParams.get('day_end') ?? '')
      const hours = (end - start) / 3600000
      if (keys.join() !== 'day_end,day_start' || !Number.isFinite(hours) || hours < 22 || hours > 26) return fail(res, 400, 'Follow-up query parameters are invalid.')
      const open = inquiries.filter((row) => ['new', 'in_progress', 'waiting'].includes(row.status) && row.follow_up_at)
        .sort((a, b) => a.follow_up_at.localeCompare(b.follow_up_at) || a.id.localeCompare(b.id))
      const group = (test) => {
        const rows = open.filter((row) => test(Date.parse(row.follow_up_at)))
        return { count: rows.length, items: rows.slice(0, 5).map(({ id, name, subject, status, follow_up_at, follow_up_note }) => ({ id, name, subject, status, follow_up_at, follow_up_note })) }
      }
      const upcomingEnd = end + 7 * 86400000
      return send(res, 200, { success: true, data: { overdue: group((t) => t < start), today: group((t) => t >= start && t < end), upcoming: group((t) => t >= end && t < upcomingEnd), upcoming_days: 7 } })
    }
    if (p === '/api/admin/inquiries/assignees') {
      return send(res, 200, { success: true, data: Object.values(profiles).filter((pr) => pr.is_active && (pr.role === 'admin' || pr.can_manage_inquiries)).map((pr) => ({ id: pr.id, full_name: pr.full_name })) })
    }
    // The list, following backend/routes/inquiries.js: status is a stored
    // status or a group ("open", "closed"); search, category and assignee
    // narrow it further; newest first.
    if (p === '/api/admin/inquiries') {
      const status = url.searchParams.get('status') ?? ''
      if (status && !inquiryStatusList.includes(status) && !inquiryGroups[status]) return fail(res, 400, 'Invalid inquiry query parameters.')
      const statuses = inquiryGroups[status] ?? (status ? [status] : null)
      const q = (url.searchParams.get('search') ?? '').trim().toLowerCase()
      const category = url.searchParams.get('category') ?? ''
      const assigned = url.searchParams.get('assigned_to') ?? ''
      const data = inquiries
        .filter((row) => !statuses || statuses.includes(row.status))
        .filter((row) => !q || [row.name, row.email, row.subject].some((v) => String(v ?? '').toLowerCase().includes(q)))
        .filter((row) => !category || row.category === category)
        .filter((row) => !assigned || (assigned === 'unassigned' ? !row.assigned_to : row.assigned_to === assigned))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(({ customer_id, message, ...row }) => { void customer_id; void message; return row })
      return send(res, 200, { success: true, data, pagination: { page: 1, limit: 20, total: data.length, totalPages: 1 } })
    }
    const statusPath = /^\/api\/admin\/inquiries\/([0-9a-f-]{36})\/status$/.exec(p)
    if (statusPath && req.method === 'PATCH') {
      const target = inquiries.find((item) => item.id === statusPath[1])
      if (!target) return fail(res, 404, 'Inquiry not found.')
      const body = await readBody(req)
      if (!inquiryStatusList.includes(body.status)) return fail(res, 400, 'Invalid status.')
      Object.assign(target, { status: body.status, updated_at: now() })
      const { customer_id, ...inquiry } = target
      void customer_id
      return send(res, 200, { success: true, inquiry })
    }
    const one = /^\/api\/admin\/inquiries\/([0-9a-f-]{36})$/.exec(p)
    const row = one && inquiries.find((item) => item.id === one[1])
    if (!row) return fail(res, 404, 'Inquiry not found.')
    const { customer_id, ...inquiry } = row
    void customer_id
    return send(res, 200, { success: true, inquiry, messages: conversation.get(row.id) ?? [], activities: [], confirmation: null })
  }

  // ---- Customers ----
  async function customersApi(req, res, url, me) {
    const p = url.pathname.replace(/^\/api\/admin\/customers/, '') || '/'
    const m = req.method
    if (!enabled) return fail(res, 503, 'Customer management is not enabled.', 'CUSTOMERS_DISABLED')
    const access = accessOf(me)
    if (p === '/access') return send(res, 200, { success: true, data: { can_manage: access.canManage, can_edit_projects: access.canManage && access.canEditProjects, projects: true } })
    if (!access.canManage) return fail(res, 403, 'You do not have permission to see customers.')
    const bad = (message = 'The request is invalid.') => fail(res, 400, message)
    const changed = () => send(res, 409, { success: false, code: 'LINK_CHANGED', message: 'Someone else changed this link in the meantime. The current state is shown again.' })

    if (p === '/summary') {
      const active = customers.filter((row) => !row.archived).length
      return send(res, 200, { success: true, data: { active, archived: customers.length - active, total: customers.length } })
    }
    if (p === '/' && m === 'GET') {
      const q = url.searchParams.get('q') ?? ''
      const filter = url.searchParams.get('filter') ?? 'active'
      const page = Number(url.searchParams.get('page') ?? '1')
      if (q.length > customerLimits.search || !['active', 'archived', 'all'].includes(filter) || !(page >= 1)) return bad('The search or filter is invalid.')
      const found = search(q, filter)
      const pageSize = 20
      return send(res, 200, { success: true, data: { items: found.slice((page - 1) * pageSize, page * pageSize).map(withContacts), total: found.length, page, page_size: pageSize } })
    }
    const createFrom = async (inquiry) => {
      const body = await readBody(req)
      const customer = validateCustomer(body.customer)
      const list = validateContacts(body.contacts ?? [])
      if (Object.keys(customer.errors).length || Object.keys(list.errors).length) {
        return send(res, 400, { success: false, message: 'Check the customer details.', errors: { ...customer.errors, contacts: list.errors } })
      }
      if (inquiry && inquiry.customer_id) return changed()
      const row = addCustomer(customer.value, list.value)
      if (inquiry) { inquiry.customer_id = row.id; log(me, row.id, 'inquiry_linked', inquiry.id) }
      if (loseNext) return answerLost(res)
      return send(res, 201, { success: true, data: withContacts(row) })
    }
    if (p === '/' && m === 'POST') return createFrom(null)
    if (p === '/pick') return send(res, 200, { success: true, data: search(url.searchParams.get('q') ?? '', 'active').slice(0, 10).map(withContacts) })

    const im = /^\/inquiry\/([0-9a-f-]{36})(\/customer|\/project)?$/.exec(p)
    if (im) {
      const inquiry = inquiries.find((row) => row.id === im[1])
      if (!inquiry) return fail(res, 404, 'Inquiry not found.')
      if (!im[2] && m === 'GET') {
        const linked = inquiry.customer_id ? withContacts(customerById(inquiry.customer_id)) : null
        const has = (kind, raw) => Boolean(raw) && linked.contacts.some((c) => c.kind === kind && normalizeContact(kind, c.value) === normalizeContact(kind, raw))
        return send(res, 200, { success: true, data: {
          inquiry: inquiryView(inquiry),
          customer: linked,
          missing: linked ? { email: Boolean(inquiry.email) && !has('email', inquiry.email), phone: Boolean(inquiry.phone) && !has('phone', inquiry.phone) } : null,
          suggestions: matchesFor(inquiry.email, inquiry.phone).filter((row) => row.id !== inquiry.customer_id),
          projects: [...links].filter(([, link]) => link.source_inquiry_id === inquiry.id && projectRow(link.project_id))
            .map(([, link]) => ({ ...projectFields(projectRow(link.project_id)), customer_id: link.customer_id })),
          can_edit_projects: access.canEditProjects,
        } })
      }
      if (im[2] === '/customer' && m === 'PUT') {
        const body = await readBody(req)
        if (body.customer_id === body.expected_customer_id || (!body.customer_id && (body.add_email || body.add_phone))) return bad('The link is invalid.')
        if ((inquiry.customer_id ?? null) !== (body.expected_customer_id ?? null)) return changed()
        if (body.customer_id) { const problem = usable(body.customer_id); if (problem) return fail(res, problem.status, problem.message, problem.code) }
        const before = inquiry.customer_id
        inquiry.customer_id = body.customer_id ?? null
        if (before) log(me, before, 'inquiry_unlinked', inquiry.id)
        if (inquiry.customer_id) log(me, inquiry.customer_id, 'inquiry_linked', inquiry.id)
        const added = []
        const problems = []
        for (const [flag, kind, raw] of [[body.add_email, 'email', inquiry.email], [body.add_phone, 'phone', inquiry.phone]]) {
          if (!flag || !raw) continue
          const contact = validateContact({ kind, value: raw, label: 'From inquiry' })
          if (Object.keys(contact.errors).length) { problems.push(`The inquiry's ${kind} could not be added.`); continue }
          if (contactsOf(body.customer_id).some((c) => c.kind === kind && normalizeContact(kind, c.value) === normalizeContact(kind, raw))) continue
          addContactRow(body.customer_id, contact.value)
          added.push(kind)
        }
        return send(res, 200, { success: true, data: { customer_id: inquiry.customer_id, contacts_added: added, problems } })
      }
      if (im[2] === '/customer' && m === 'POST') return createFrom(inquiry)
      if (im[2] === '/project' && m === 'POST') {
        if (!access.canEditProjects) return fail(res, 403, 'You do not have permission to change projects.')
        const body = await readBody(req)
        const project = body.project ?? {}
        const name = typeof project.name === 'string' ? project.name.trim() : ''
        if (typeof body.link_customer !== 'boolean' || !name || name.length > projectLimits.name || !projectTypeKeys.includes(project.project_type)) return bad('Check the project details.')
        if (body.link_customer && !inquiry.customer_id) return changed()
        const row = addProject({ name, project_type: project.project_type, location: project.location ?? '', status: 'planning', start_date: null, expected_completion_date: null, actual_completion_date: null, description: project.description ?? '', internal_notes: '' })
        const link = { project_id: row.id, customer_id: body.link_customer ? inquiry.customer_id : null, source_inquiry_id: inquiry.id, created_at: projectTime(), updated_at: projectTime() }
        links.set(row.id, link)
        if (link.customer_id) log(me, link.customer_id, 'project_linked', row.id)
        if (loseNext) return answerLost(res)
        return send(res, 201, { success: true, data: { project_id: row.id } })
      }
      return fail(res, 404, 'Not found.')
    }

    const pm = /^\/project\/([0-9a-f-]{36})$/.exec(p)
    if (pm) {
      const project = projectRow(pm[1])
      if (!project) return fail(res, 404, 'Project not found.')
      const link = links.get(project.id)
      if (m === 'GET') {
        const customer = link?.customer_id ? customerById(link.customer_id) : null
        const source = link?.source_inquiry_id ? inquiries.find((row) => row.id === link.source_inquiry_id) : null
        return send(res, 200, { success: true, data: {
          customer: customer ? { id: customer.id, name: customer.name, company: customer.company, archived: customer.archived } : null,
          source_inquiry: source ? { id: source.id, name: source.name, subject: source.subject, created_at: source.created_at } : null,
          updated_at: link?.updated_at ?? null,
          can_edit: access.canEditProjects,
        } })
      }
      if (m === 'PUT') {
        if (!access.canEditProjects) return fail(res, 403, 'You do not have permission to change projects.')
        const body = await readBody(req)
        if (link ? body.expected_updated_at !== link.updated_at : body.expected_updated_at !== null) return changed()
        if (body.customer_id && body.customer_id !== link?.customer_id) { const problem = usable(body.customer_id); if (problem) return fail(res, problem.status, problem.message, problem.code) }
        if (body.source_inquiry_id && !inquiries.some((row) => row.id === body.source_inquiry_id)) return fail(res, 404, 'The inquiry was not found.')
        const before = link?.customer_id ?? null
        if (!body.customer_id && !body.source_inquiry_id) links.delete(project.id)
        else links.set(project.id, { project_id: project.id, customer_id: body.customer_id ?? null, source_inquiry_id: body.source_inquiry_id ?? null, created_at: link?.created_at ?? projectTime(), updated_at: projectTime() })
        const after = body.customer_id ?? null
        if (before !== after) {
          if (before) log(me, before, 'project_unlinked', project.id)
          if (after) log(me, after, 'project_linked', project.id)
        }
        return send(res, 200, { success: true, data: { customer_id: after, source_inquiry_id: body.source_inquiry_id ?? null } })
      }
      return fail(res, 404, 'Not found.')
    }

    const cm = /^\/([0-9a-f-]{36})(?:\/contacts(?:\/([0-9a-f-]{36}))?)?$/.exec(p)
    const row = cm && customerById(cm[1])
    if (!row) return fail(res, 404, 'Customer not found.')
    const contactsPath = p.includes('/contacts')
    if (!contactsPath && m === 'GET') return send(res, 200, { success: true, data: { ...withContacts(row), ...related(row.id) } })
    if (!contactsPath && m === 'PATCH') {
      const body = await readBody(req)
      if (body.expected_updated_at !== row.updated_at) return send(res, 409, { success: false, code: 'CUSTOMER_CHANGED', message: 'Someone else changed this customer in the meantime. Reload it and try again.' })
      const { archived: archive, ...rest } = body.changes ?? {}
      const checked = validateCustomer(rest, { partial: true })
      if (Object.keys(checked.errors).length) return send(res, 400, { success: false, message: 'Check the customer details.', errors: checked.errors })
      Object.assign(row, checked.value, { updated_at: now() })
      if (typeof archive === 'boolean' && archive !== row.archived) { row.archived = archive; row.archived_at = archive ? now() : null }
      return send(res, 200, { success: true, data: withContacts(row) })
    }
    if (contactsPath && !cm[2] && m === 'POST') {
      const checked = validateContact(await readBody(req))
      if (Object.keys(checked.errors).length) return send(res, 400, { success: false, message: 'Check the contact.', errors: checked.errors })
      if (contactsOf(row.id).length >= customerLimits.contactsPerCustomer) return bad(`A customer can have at most ${customerLimits.contactsPerCustomer} contacts.`)
      if (contactsOf(row.id).some((c) => c.kind === checked.value.kind && normalizeContact(c.kind, c.value) === normalizeContact(c.kind, checked.value.value))) {
        return send(res, 409, { success: false, code: 'CONTACT_EXISTS', message: 'This customer already has that contact.' })
      }
      return send(res, 201, { success: true, data: addContactRow(row.id, checked.value) })
    }
    const contact = cm[2] && contacts.find((c) => c.id === cm[2] && c.customer_id === row.id)
    if (!contact) return fail(res, 404, 'Contact not found.')
    if (m === 'PATCH') {
      const body = await readBody(req)
      const checked = validateContact({ kind: contact.kind, value: body.value ?? contact.value, label: body.label ?? contact.label })
      if (Object.keys(checked.errors).length) return send(res, 400, { success: false, message: 'Check the contact.', errors: checked.errors })
      Object.assign(contact, { value: checked.value.value, label: checked.value.label, updated_at: now() })
      return send(res, 200, { success: true, data: contact })
    }
    if (m === 'DELETE') {
      contacts.splice(contacts.indexOf(contact), 1)
      return send(res, 200, { success: true, data: null })
    }
    return fail(res, 404, 'Not found.')
  }

  // What the fake data holds (for the checks only).
  function state(url) {
    const inquiry = inquiries.find((row) => row.id === url.searchParams.get('inquiry'))
    const customer = customers.find((row) => row.name === url.searchParams.get('customer'))
    return {
      inquiry: inquiry ?? null,
      customer: customer ? { ...withContacts(customer), ...related(customer.id) } : null,
      customers: customers.length,
      links: [...links.values()],
    }
  }

  // For the checks: someone else changes a customer (a new updated_at).
  function touch(url) {
    const row = customers.find((item) => item.name === url.searchParams.get('name'))
    if (row) Object.assign(row, { location: url.searchParams.get('location') ?? row.location, updated_at: now() })
    return { ok: Boolean(row) }
  }

  // For the dashboard checks: give an inquiry (found by subject, or a new
  // sample one) a follow-up time and a status.
  let failNextInquiry = ''
  function followUp(url) {
    const subject = url.searchParams.get('subject') ?? ''
    let row = inquiries.find((item) => item.subject === subject)
    if (!row && url.searchParams.get('add') === '1') {
      const n = inquiries.length + 1
      row = { id: `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name: `Sample Person ${n}`, email: `person${n}@example.com`, phone: '', category: 'Others', subject, message: 'Sample message.', status: 'new', created_at: now(), updated_at: now(), assigned_to: null, assigned_to_name: null, follow_up_at: null, follow_up_note: null, customer_id: null }
      inquiries.push(row)
    }
    if (!row) return { ok: false }
    if (url.searchParams.has('at')) row.follow_up_at = url.searchParams.get('at') || null
    if (url.searchParams.has('note')) row.follow_up_note = url.searchParams.get('note') || null
    if (url.searchParams.has('status')) row.status = url.searchParams.get('status')
    return { ok: true, id: row.id }
  }

  return { inquiriesApi, customersApi, state, touch, followUp, failNextInquiry: (path) => { failNextInquiry = path }, loseNextAnswer: () => { loseNext = true }, inquiries }
}
