import express from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import {
  customerFilters,
  customerLimits,
  normalizeContact,
  validateContact,
  validateContacts,
  validateCustomer,
} from '../../shared/customerSpec.js';
import { projectLimits, projectTypeKeys } from '../../shared/projectSpec.js';
import { createCustomerStore } from '../services/customerStore.js';

// Customer Management admin API, mounted at /api/admin/customers. Internal
// only: nothing here is public, and no public route reads a customer.
//
// Who may do what (checked here AND by the database's row-level security,
// because every database call uses the caller's own token):
//   admin, or staff with "manage inquiries"   customers, contacts, inquiry
//                                             links, history
//   … who may also edit projects (admin or    project links, a project
//   project editor)                           from an inquiry
// Nothing is linked or merged automatically: matches are suggestions, and
// every link is a person's decision. An inquiry's own name, email and phone
// are never changed.

const disabledResponse = {
  success: false,
  code: 'CUSTOMERS_DISABLED',
  message: 'Customer management is not enabled.',
};
const UNAVAILABLE = 'Unable to load customers right now. Please try again.';
const SAVE_UNAVAILABLE = 'The change could not be saved right now. Please try again.';
const FORBIDDEN = 'Customer access is required (administrators and staff who manage inquiries).';
const PROJECT_FORBIDDEN = 'Project access is required to change a project.';
const NOT_FOUND = 'Customer not found.';
const CONFLICT = 'Someone else changed this customer in the meantime. Reload it and try again.';
const LINK_CONFLICT = 'Someone else changed this link in the meantime. Reload and try again.';
const ARCHIVED = 'This customer is archived. Unarchive it first to link it.';
const DUPLICATE_CONTACT = 'This customer already has this contact.';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isId = (value) => typeof value === 'string' && uuidPattern.test(value);
const isOptionalId = (value) => value === null || isId(value);
const onlyKeys = (body, keys) => isRecord(body) && Object.keys(body).every((key) => keys.includes(key));

function sameInstant(a, b) {
  const [x, y] = [Date.parse(a), Date.parse(b)];
  if (Number.isNaN(x) || Number.isNaN(y) || x !== y) return false;
  const fraction = (text) => (/\.(\d{1,6})/.exec(text)?.[1] ?? '').padEnd(6, '0');
  return fraction(a) === fraction(b);
}

function readListQuery(query) {
  const allowed = ['q', 'filter', 'page'];
  if (Object.keys(query).some((key) => !allowed.includes(key) || typeof query[key] !== 'string')) return null;
  const search = (query.q ?? '').trim();
  const filter = query.filter || 'active';
  const pageText = query.page || '1';
  if ([...search].length > customerLimits.search || /\p{Cc}/u.test(search) || !customerFilters.includes(filter) || !/^[1-9]\d{0,3}$/.test(pageText)) {
    return null;
  }
  return { search, filter, page: Number(pageText) };
}

// A project's first details when it is created from an inquiry.
function readNewProject(input) {
  if (!onlyKeys(input, ['name', 'project_type', 'location', 'description'])) return null;
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const location = typeof input.location === 'string' ? input.location.trim() : '';
  const description = typeof input.description === 'string' ? input.description.replace(/\r\n?/g, '\n').trim() : '';
  if (!name || [...name].length > projectLimits.name || /\p{Cc}/u.test(name)
      || !projectTypeKeys.includes(input.project_type)
      || [...location].length > projectLimits.location || /\p{Cc}/u.test(location)
      || [...description].length > projectLimits.description || /[^\P{Cc}\n\t]/u.test(description)) {
    return null;
  }
  return { name, project_type: input.project_type, location, description };
}

export function createCustomersRouter({
  enabled = false,
  projectsEnabled = false,
  store = createCustomerStore(),
  logger = console,
} = {}) {
  const router = express.Router();

  if (!enabled) {
    router.use((req, res) => res.status(503).json(disabledResponse));
    return router;
  }

  const jsonBody = express.json({ limit: '64kb' });
  const clientOf = (req) => req.app.locals.createAuthenticatedSupabaseClient(req.accessToken);

  function logFailure(operation, error) {
    logger.error(`Customers ${operation} failed.`, { code: error?.code ?? 'unknown' });
  }

  // What a refused database change means for the person.
  function writeFailure(res, operation, error) {
    switch (error.code) {
      case '42501': return res.status(403).json({ success: false, message: FORBIDDEN });
      case '23514': case '22023': case '23502':
        return res.status(400).json({ success: false, message: 'The details are invalid. Check the text and the contacts.' });
      case '23505': return res.status(409).json({ success: false, code: 'CONTACT_EXISTS', message: DUPLICATE_CONTACT });
      case 'BWC20': return res.status(400).json({ success: false, message: `A customer can have at most ${customerLimits.contactsPerCustomer} contacts.` });
      case 'BWC01': return res.status(409).json({ success: false, code: 'CUSTOMER_ARCHIVED', message: ARCHIVED });
      case 'BWC02': return res.status(409).json({ success: false, code: 'LINK_CHANGED', message: LINK_CONFLICT });
      case 'BWC04': case 'BWC05': case '23503':
        return res.status(404).json({ success: false, message: 'The customer, inquiry or project was not found.' });
      default:
        logFailure(operation, error);
        return res.status(503).json({ success: false, message: SAVE_UNAVAILABLE });
    }
  }

  async function loadAccess(req, res, next) {
    const { role, can_manage_inquiries: inquiries } = req.staffProfile ?? {};
    const isAdmin = role === 'admin';
    let projectEditor = false;
    if (projectsEnabled && !isAdmin && role === 'staff') {
      const { data, error } = await store.ownProjectAccess(clientOf(req), req.user.id);
      if (error) {
        logFailure('access lookup', error);
        return res.status(503).json({ success: false, message: 'Unable to verify customer access.' });
      }
      projectEditor = data;
    }
    req.customerAccess = {
      isAdmin,
      canManage: isAdmin || (role === 'staff' && inquiries === true),
      canEditProjects: projectsEnabled && (isAdmin || (role === 'staff' && projectEditor)),
    };
    return next();
  }

  const requireCustomerAccess = (req, res, next) => (req.customerAccess.canManage
    ? next()
    : res.status(403).json({ success: false, message: FORBIDDEN }));
  const requireProjectEditor = (req, res, next) => (req.customerAccess.canEditProjects
    ? next()
    : res.status(403).json({ success: false, message: PROJECT_FORBIDDEN }));
  const requireProjects = (req, res, next) => (projectsEnabled
    ? next()
    : res.status(503).json({ success: false, code: 'PROJECTS_DISABLED', message: 'Project management is not enabled.' }));
  const requireParam = (name, message) => (req, res, next) => (uuidPattern.test(req.params[name])
    ? next()
    : res.status(404).json({ success: false, message }));

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(requireAuth, loadAccess);

  // What the signed-in person may do (answers for everyone signed in, so the
  // pages can hide what they may not use).
  router.get('/access', (req, res) => res.status(200).json({
    success: true,
    data: {
      can_manage: req.customerAccess.canManage,
      can_edit_projects: req.customerAccess.canManage && req.customerAccess.canEditProjects,
      projects: projectsEnabled,
    },
  }));

  router.use(requireCustomerAccess);

  router.get('/summary', async (req, res) => {
    const { data, error } = await store.summary(clientOf(req));
    if (error) {
      logFailure('summary', error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    return res.status(200).json({ success: true, data });
  });

  router.get('/', async (req, res) => {
    const filters = readListQuery(req.query);
    if (!filters) return res.status(400).json({ success: false, message: 'The search or filter is invalid.' });
    const { data, error } = await store.list(clientOf(req), filters);
    if (error) {
      logFailure('list', error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    return res.status(200).json({ success: true, data });
  });

  // Body: { customer: {name, company, location, notes}, contacts: [...] }.
  router.post('/', jsonBody, async (req, res) => {
    if (!onlyKeys(req.body, ['customer', 'contacts'])) return res.status(400).json({ success: false, message: 'The customer is invalid.' });
    const customer = validateCustomer(req.body.customer);
    const contacts = validateContacts(req.body.contacts ?? []);
    if (Object.keys(customer.errors).length || Object.keys(contacts.errors).length) {
      return res.status(400).json({ success: false, message: 'Check the customer details.', errors: { ...customer.errors, contacts: contacts.errors } });
    }
    const client = clientOf(req);
    const created = await store.create(client, customer.value, contacts.value, null);
    if (created.error) return writeFailure(res, 'create', created.error);
    const { data } = await store.get(client, created.data);
    return res.status(201).json({ success: true, data: data ?? { id: created.data } });
  });

  // ---- The customer card on an inquiry ----
  // (Before /:customerId so that "inquiry" is never read as an id.)
  const requireInquiryId = requireParam('inquiryId', 'Inquiry not found.');

  router.get('/inquiry/:inquiryId', requireInquiryId, async (req, res) => {
    const client = clientOf(req);
    const inquiry = await store.inquiry(client, req.params.inquiryId);
    if (inquiry.error) {
      logFailure('inquiry read', inquiry.error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    if (!inquiry.data) return res.status(404).json({ success: false, message: 'Inquiry not found.' });
    const { customer_id: customerId, ...details } = inquiry.data;
    const [linked, matches, projects] = await Promise.all([
      customerId ? store.get(client, customerId) : Promise.resolve({ data: null, error: null }),
      store.matches(client, { email: details.email, phone: details.phone ?? '' }),
      projectsEnabled ? store.projectsFromInquiry(client, details.id) : Promise.resolve({ data: [], error: null }),
    ]);
    const failed = linked.error ?? matches.error ?? projects.error;
    if (failed) {
      logFailure('inquiry card', failed);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    const has = (customer, kind, raw) => Boolean(raw) && customer.contacts.some((c) => c.kind === kind && normalizeContact(kind, c.value) === normalizeContact(kind, raw));
    return res.status(200).json({
      success: true,
      data: {
        inquiry: details,
        customer: linked.data,
        // What of the inquiry's details the linked customer does not have yet.
        missing: linked.data ? {
          email: Boolean(details.email) && !has(linked.data, 'email', details.email),
          phone: Boolean(details.phone) && !has(linked.data, 'phone', details.phone),
        } : null,
        suggestions: matches.data.filter((row) => row.id !== customerId),
        projects: projects.data,
        can_edit_projects: req.customerAccess.canEditProjects,
      },
    });
  });

  // Links, moves or unlinks. Body: { customer_id | null, expected_customer_id
  // | null, add_email?, add_phone? }. The inquiry's email or phone is added
  // to the customer as a NEW contact only when asked.
  router.put('/inquiry/:inquiryId/customer', requireInquiryId, jsonBody, async (req, res) => {
    const body = req.body;
    if (!onlyKeys(body, ['customer_id', 'expected_customer_id', 'add_email', 'add_phone'])
        || !isOptionalId(body.customer_id) || !isOptionalId(body.expected_customer_id)
        || !['undefined', 'boolean'].includes(typeof body.add_email) || !['undefined', 'boolean'].includes(typeof body.add_phone)
        || body.customer_id === body.expected_customer_id
        || (!body.customer_id && (body.add_email || body.add_phone))) {
      return res.status(400).json({ success: false, message: 'The link is invalid.' });
    }
    const client = clientOf(req);
    const inquiry = await store.inquiry(client, req.params.inquiryId);
    if (inquiry.error) return writeFailure(res, 'link read', inquiry.error);
    if (!inquiry.data) return res.status(404).json({ success: false, message: 'Inquiry not found.' });
    const linked = await store.linkInquiry(client, req.params.inquiryId, body.customer_id, body.expected_customer_id);
    if (linked.error) return writeFailure(res, 'link', linked.error);
    if (!linked.data) return res.status(409).json({ success: false, code: 'LINK_CHANGED', message: LINK_CONFLICT });
    // Optional new contacts; the link stays even if one of them fails.
    const added = [];
    const problems = [];
    for (const [flag, kind, raw] of [[body.add_email, 'email', inquiry.data.email], [body.add_phone, 'phone', inquiry.data.phone]]) {
      if (!flag || !raw) continue;
      const contact = validateContact({ kind, value: raw, label: 'From inquiry' });
      if (Object.keys(contact.errors).length) {
        problems.push(`The inquiry's ${kind} could not be added: it does not look like a valid ${kind === 'email' ? 'email address' : 'phone number'}.`);
        continue;
      }
      const result = await store.addContact(client, body.customer_id, contact.value);
      if (result.error?.code === '23505') continue; // already there
      if (result.error) {
        if (!['BWC20', '23514'].includes(result.error.code)) logFailure('contact from inquiry', result.error);
        problems.push(`The inquiry's ${kind} could not be added to the customer.`);
        continue;
      }
      added.push(kind);
    }
    return res.status(200).json({ success: true, data: { customer_id: body.customer_id, contacts_added: added, problems } });
  });

  // A new customer from the inquiry (with the contacts chosen), linked to it.
  router.post('/inquiry/:inquiryId/customer', requireInquiryId, jsonBody, async (req, res) => {
    if (!onlyKeys(req.body, ['customer', 'contacts'])) return res.status(400).json({ success: false, message: 'The customer is invalid.' });
    const customer = validateCustomer(req.body.customer);
    const contacts = validateContacts(req.body.contacts ?? []);
    if (Object.keys(customer.errors).length || Object.keys(contacts.errors).length) {
      return res.status(400).json({ success: false, message: 'Check the customer details.', errors: { ...customer.errors, contacts: contacts.errors } });
    }
    const client = clientOf(req);
    const created = await store.create(client, customer.value, contacts.value, req.params.inquiryId);
    if (created.error) return writeFailure(res, 'create from inquiry', created.error);
    const { data } = await store.get(client, created.data);
    return res.status(201).json({ success: true, data: data ?? { id: created.data } });
  });

  // A project from the inquiry. Body: { project: {...}, link_customer }.
  router.post('/inquiry/:inquiryId/project', requireInquiryId, requireProjects, requireProjectEditor, jsonBody, async (req, res) => {
    const body = req.body;
    const project = onlyKeys(body, ['project', 'link_customer']) && typeof body.link_customer === 'boolean' ? readNewProject(body.project) : null;
    if (!project) return res.status(400).json({ success: false, message: 'Check the project details.' });
    const { data, error } = await store.createProjectFromInquiry(clientOf(req), req.params.inquiryId, project, body.link_customer);
    if (error) return writeFailure(res, 'project from inquiry', error);
    return res.status(201).json({ success: true, data: { project_id: data } });
  });

  // Active customers to choose from (manual search on the inquiry and
  // project cards).
  router.get('/pick', async (req, res) => {
    const filters = readListQuery({ q: typeof req.query.q === 'string' ? req.query.q : '' });
    if (!filters || Object.keys(req.query).some((key) => key !== 'q')) return res.status(400).json({ success: false, message: 'The search is invalid.' });
    const { data, error } = await store.pick(clientOf(req), filters.search);
    if (error) {
      logFailure('pick', error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    return res.status(200).json({ success: true, data });
  });

  // ---- The customer card on a project ----
  const requireProjectId = requireParam('projectId', 'Project not found.');

  router.get('/project/:projectId', requireProjectId, requireProjects, async (req, res) => {
    const client = clientOf(req);
    const [project, link] = await Promise.all([store.projectExists(client, req.params.projectId), store.projectLink(client, req.params.projectId)]);
    if (project.error || link.error) {
      logFailure('project card', project.error ?? link.error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    if (!project.data) return res.status(404).json({ success: false, message: 'Project not found.' });
    return res.status(200).json({
      success: true,
      data: {
        customer: link.data?.customers ?? null,
        source_inquiry: link.data?.inquiries ?? null,
        updated_at: link.data?.updated_at ?? null,
        can_edit: req.customerAccess.canEditProjects,
      },
    });
  });

  // Body: { customer_id | null, source_inquiry_id | null, expected_updated_at
  // | null } (null: there was no link yet).
  router.put('/project/:projectId', requireProjectId, requireProjects, requireProjectEditor, jsonBody, async (req, res) => {
    const body = req.body;
    if (!onlyKeys(body, ['customer_id', 'source_inquiry_id', 'expected_updated_at'])
        || !isOptionalId(body.customer_id) || !isOptionalId(body.source_inquiry_id)
        || !(body.expected_updated_at === null || (typeof body.expected_updated_at === 'string' && timestampPattern.test(body.expected_updated_at)))) {
      return res.status(400).json({ success: false, message: 'The link is invalid.' });
    }
    const client = clientOf(req);
    const [project, link] = await Promise.all([store.projectExists(client, req.params.projectId), store.projectLink(client, req.params.projectId)]);
    if (project.error || link.error) return writeFailure(res, 'project link read', project.error ?? link.error);
    if (!project.data) return res.status(404).json({ success: false, message: 'Project not found.' });
    const current = link.data;
    const changed = current
      ? body.expected_updated_at === null || !sameInstant(current.updated_at, body.expected_updated_at)
      : body.expected_updated_at !== null;
    if (changed) {
      return res.status(409).json({ success: false, code: 'LINK_CHANGED', message: LINK_CONFLICT });
    }
    const saved = await store.setProjectLink(client, req.params.projectId, current, { customer_id: body.customer_id, source_inquiry_id: body.source_inquiry_id });
    if (saved.error) return writeFailure(res, 'project link', saved.error);
    if (!saved.data) return res.status(409).json({ success: false, code: 'LINK_CHANGED', message: LINK_CONFLICT });
    return res.status(200).json({ success: true, data: { customer_id: body.customer_id, source_inquiry_id: body.source_inquiry_id } });
  });

  // ---- One customer ----
  const requireCustomerId = requireParam('customerId', NOT_FOUND);
  const requireContactId = requireParam('contactId', 'Contact not found.');

  router.get('/:customerId', requireCustomerId, async (req, res) => {
    const client = clientOf(req);
    const [customer, related] = await Promise.all([
      store.get(client, req.params.customerId),
      store.related(client, req.params.customerId, { projects: projectsEnabled }),
    ]);
    if (customer.error || related.error) {
      logFailure('read', customer.error ?? related.error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    if (!customer.data) return res.status(404).json({ success: false, message: NOT_FOUND });
    return res.status(200).json({ success: true, data: { ...customer.data, ...related.data } });
  });

  // Body: { expected_updated_at, changes: { name, company, location, notes, archived } }.
  router.patch('/:customerId', requireCustomerId, jsonBody, async (req, res) => {
    const body = req.body;
    if (!onlyKeys(body, ['expected_updated_at', 'changes']) || typeof body.expected_updated_at !== 'string'
        || !timestampPattern.test(body.expected_updated_at) || !isRecord(body.changes) || Object.keys(body.changes).length === 0
        || (Object.hasOwn(body.changes, 'archived') && typeof body.changes.archived !== 'boolean')) {
      return res.status(400).json({ success: false, message: 'The customer changes are invalid.' });
    }
    const { archived, ...fields } = body.changes;
    const checked = Object.keys(fields).length ? validateCustomer(fields, { partial: true }) : { value: {}, errors: {} };
    if (Object.keys(checked.errors).length) {
      return res.status(400).json({ success: false, message: 'Check the customer details.', errors: checked.errors });
    }
    const changes = { ...checked.value, ...(typeof archived === 'boolean' ? { archived } : {}) };
    const client = clientOf(req);
    const current = await store.get(client, req.params.customerId);
    if (current.error) return writeFailure(res, 'read', current.error);
    if (!current.data) return res.status(404).json({ success: false, message: NOT_FOUND });
    if (!sameInstant(current.data.updated_at, body.expected_updated_at)) {
      return res.status(409).json({ success: false, code: 'CUSTOMER_CHANGED', message: CONFLICT });
    }
    const { data, error } = await store.update(client, req.params.customerId, current.data.updated_at, changes);
    if (error) return writeFailure(res, 'update', error);
    if (!data) return res.status(409).json({ success: false, code: 'CUSTOMER_CHANGED', message: CONFLICT });
    return res.status(200).json({ success: true, data });
  });

  router.post('/:customerId/contacts', requireCustomerId, jsonBody, async (req, res) => {
    const contact = validateContact(req.body);
    if (Object.keys(contact.errors).length) {
      return res.status(400).json({ success: false, message: 'Check the contact.', errors: contact.errors });
    }
    const client = clientOf(req);
    const customer = await store.get(client, req.params.customerId);
    if (customer.error) return writeFailure(res, 'read', customer.error);
    if (!customer.data) return res.status(404).json({ success: false, message: NOT_FOUND });
    const { data, error } = await store.addContact(client, req.params.customerId, contact.value);
    if (error) return writeFailure(res, 'add contact', error);
    return res.status(201).json({ success: true, data });
  });

  // Body: { value, label } (the kind of a contact never changes).
  router.patch('/:customerId/contacts/:contactId', requireCustomerId, requireContactId, jsonBody, async (req, res) => {
    if (!onlyKeys(req.body, ['value', 'label'])) return res.status(400).json({ success: false, message: 'Check the contact.' });
    const client = clientOf(req);
    const current = await store.getContact(client, req.params.customerId, req.params.contactId);
    if (current.error) return writeFailure(res, 'read contact', current.error);
    if (!current.data) return res.status(404).json({ success: false, message: 'Contact not found.' });
    const contact = validateContact({ kind: current.data.kind, value: req.body.value ?? current.data.value, label: req.body.label ?? current.data.label });
    if (Object.keys(contact.errors).length) {
      return res.status(400).json({ success: false, message: 'Check the contact.', errors: contact.errors });
    }
    const { data, error } = await store.updateContact(client, req.params.customerId, req.params.contactId,
      { value: contact.value.value, label: contact.value.label });
    if (error) return writeFailure(res, 'update contact', error);
    if (!data) return res.status(404).json({ success: false, message: 'Contact not found.' });
    return res.status(200).json({ success: true, data });
  });

  router.delete('/:customerId/contacts/:contactId', requireCustomerId, requireContactId, async (req, res) => {
    const { data, error } = await store.removeContact(clientOf(req), req.params.customerId, req.params.contactId);
    if (error) return writeFailure(res, 'remove contact', error);
    if (!data) return res.status(404).json({ success: false, message: 'Contact not found.' });
    return res.status(200).json({ success: true });
  });

  return router;
}
