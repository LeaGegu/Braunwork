import { normalizeContact } from '../../shared/customerSpec.js';

// Customers: every database call of Customer Management and of the customer
// cards on the inquiry and project pages. Each call uses the signed-in
// person's OWN Supabase client (their token), so the database itself
// decides what they may read or change (row-level security in
// backend/sql/c1_customers.sql). The service role is never used here, and
// the public website never reaches this file.
//
// Every function answers { data, error } and never throws; error carries a
// short code only.

export const CUSTOMERS_PAGE_SIZE = 20;
// At most this many customers are collected for one search.
const SEARCH_IDS = 200;

const customerColumns = 'id, name, company, location, archived, archived_at, created_at, updated_at';
const detailColumns = `${customerColumns}, notes`;
const contactColumns = 'id, kind, value, label, created_at, updated_at';
const inquiryColumns = 'id, name, email, phone, subject, category, status, created_at';
const projectColumns = 'id, name, status, project_type, updated_at';
const activityColumns = 'id, action, inquiry_id, project_id, actor_name, created_at';

export function isCustomersEnabled(value) {
  return value === 'true';
}

function failure(error) {
  const code = typeof error?.code === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(error.code)
    ? error.code
    : 'unknown';
  return { data: null, error: { code } };
}

async function attempt(run) {
  try {
    return await run();
  } catch (error) {
    return failure(error);
  }
}

// % and _ would otherwise act as wildcards in a search.
function likeText(value) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function sortContacts(list) {
  return [...(Array.isArray(list) ? list : [])].sort((a, b) =>
    String(a.kind).localeCompare(String(b.kind)) || String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)));
}

function withContacts(row) {
  const { customer_contacts: contacts, ...customer } = row;
  return { ...customer, contacts: sortContacts(contacts) };
}

export function createCustomerStore({ pageSize = CUSTOMERS_PAGE_SIZE } = {}) {
  async function idsMatching(client, search) {
    const pattern = `%${likeText(search)}%`;
    const digits = search.replace(/[^0-9]/g, '');
    const lookups = [
      client.from('customers').select('id').ilike('name', pattern).limit(SEARCH_IDS),
      client.from('customers').select('id').ilike('company', pattern).limit(SEARCH_IDS),
      client.from('customers').select('id').ilike('location', pattern).limit(SEARCH_IDS),
      client.from('customer_contacts').select('customer_id').ilike('value', pattern).limit(SEARCH_IDS),
    ];
    // A phone number written another way (0917…, +63 917…) still matches.
    if (digits.length >= 4 && /^[0-9 +().-]+$/.test(search)) {
      lookups.push(client.from('customer_contacts').select('customer_id').eq('kind', 'phone')
        .ilike('normalized', `%${likeText(normalizeContact('phone', search).slice(-Math.min(digits.length, 10)))}%`).limit(SEARCH_IDS));
    }
    const answers = await Promise.all(lookups);
    const ids = new Set();
    for (const answer of answers) {
      if (answer.error || !Array.isArray(answer.data)) {
        return failure(answer.error ?? { code: 'invalid_result' });
      }
      for (const row of answer.data) ids.add(row.id ?? row.customer_id);
    }
    return { data: [...ids].slice(0, SEARCH_IDS), error: null };
  }

  const store = {
    // The caller's own project-editor row (projects are edited by
    // administrators and project editors only).
    ownProjectAccess(client, userId) {
      return attempt(async () => {
        const { data, error } = await client.from('project_editors').select('staff_id').eq('staff_id', userId).maybeSingle();
        if (error) return failure(error);
        return { data: Boolean(data), error: null };
      });
    },

    list(client, { search = '', filter = 'active', page = 1 } = {}) {
      return attempt(async () => {
        let ids = null;
        if (search) {
          const found = await idsMatching(client, search);
          if (found.error) return found;
          ids = found.data;
          if (ids.length === 0) {
            return { data: { items: [], total: 0, page, page_size: pageSize }, error: null };
          }
        }
        let query = client.from('customers').select(`${customerColumns}, customer_contacts(${contactColumns})`, { count: 'exact' });
        if (ids) query = query.in('id', ids);
        if (filter === 'active') query = query.eq('archived', false);
        if (filter === 'archived') query = query.eq('archived', true);
        const from = (page - 1) * pageSize;
        const { data, error, count } = await query
          .order('updated_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) {
          if (error.code === 'PGRST103') {
            return { data: { items: [], total: 0, page, page_size: pageSize }, error: null };
          }
          return failure(error);
        }
        if (!Array.isArray(data)) return failure({ code: 'invalid_result' });
        return {
          data: { items: data.map(withContacts), total: Number.isInteger(count) ? count : data.length, page, page_size: pageSize },
          error: null,
        };
      });
    },

    // How many active and archived customers there are.
    summary(client) {
      return attempt(async () => {
        const [active, archived] = await Promise.all([false, true].map((flag) =>
          client.from('customers').select('id', { count: 'exact', head: true }).eq('archived', flag)));
        if (active.error || archived.error || !Number.isInteger(active.count) || !Number.isInteger(archived.count)) {
          return failure(active.error ?? archived.error ?? { code: 'invalid_result' });
        }
        return { data: { active: active.count, archived: archived.count, total: active.count + archived.count }, error: null };
      });
    },

    // One customer with its contacts, or data: null when there is none.
    get(client, id) {
      return attempt(async () => {
        const { data, error } = await client.from('customers')
          .select(`${detailColumns}, customer_contacts(${contactColumns})`).eq('id', id).maybeSingle();
        if (error) return failure(error);
        return { data: data ? withContacts(data) : null, error: null };
      });
    },

    // The customer's inquiries, projects and history (most recent first).
    related(client, id, { projects = true } = {}) {
      return attempt(async () => {
        const [inquiries, links, activity] = await Promise.all([
          client.from('inquiries').select(inquiryColumns).eq('customer_id', id).order('created_at', { ascending: false }).limit(100),
          projects
            ? client.from('project_customer_links').select(`project_id, source_inquiry_id, created_at, projects(${projectColumns})`)
              .eq('customer_id', id).order('created_at', { ascending: false }).limit(100)
            : Promise.resolve({ data: [], error: null }),
          client.from('customer_activity').select(activityColumns).eq('customer_id', id).order('created_at', { ascending: false }).limit(100),
        ]);
        for (const answer of [inquiries, links, activity]) {
          if (answer.error || !Array.isArray(answer.data)) return failure(answer.error ?? { code: 'invalid_result' });
        }
        const projectList = links.data.filter((row) => row.projects).map((row) => ({
          ...row.projects, source_inquiry_id: row.source_inquiry_id, linked_at: row.created_at,
        }));
        // Names for history rows whose inquiry or project is no longer linked.
        const inquiryNames = new Map(inquiries.data.map((row) => [row.id, row.subject]));
        const projectNames = new Map(projectList.map((row) => [row.id, row.name]));
        const missingInquiries = [...new Set(activity.data.map((row) => row.inquiry_id).filter((x) => x && !inquiryNames.has(x)))];
        const missingProjects = [...new Set(activity.data.map((row) => row.project_id).filter((x) => x && !projectNames.has(x)))];
        const [moreInquiries, moreProjects] = await Promise.all([
          missingInquiries.length ? client.from('inquiries').select('id, subject').in('id', missingInquiries.slice(0, 100)) : Promise.resolve({ data: [] }),
          missingProjects.length && projects ? client.from('projects').select('id, name').in('id', missingProjects.slice(0, 100)) : Promise.resolve({ data: [] }),
        ]);
        for (const row of moreInquiries.data ?? []) inquiryNames.set(row.id, row.subject);
        for (const row of moreProjects.data ?? []) projectNames.set(row.id, row.name);
        return {
          data: {
            inquiries: inquiries.data,
            projects: projectList,
            activity: activity.data.map((row) => ({
              ...row,
              target: row.inquiry_id ? inquiryNames.get(row.inquiry_id) ?? null : projectNames.get(row.project_id) ?? null,
            })),
          },
          error: null,
        };
      });
    },

    // A customer with contacts, optionally linked to an inquiry that has no
    // customer yet, in one database transaction (customers_create).
    create(client, customer, contacts, inquiryId = null) {
      return attempt(async () => {
        const { data, error } = await client.rpc('customers_create', {
          p_name: customer.name,
          p_company: customer.company,
          p_location: customer.location,
          p_notes: customer.notes,
          p_contacts: contacts,
          p_inquiry_id: inquiryId,
        });
        if (error || typeof data !== 'string') return failure(error ?? { code: 'invalid_result' });
        return { data, error: null };
      });
    },

    // Changes a customer only if nobody changed it since expectedUpdatedAt.
    update(client, id, expectedUpdatedAt, changes) {
      return attempt(async () => {
        const { data, error } = await client.from('customers').update(changes).eq('id', id).eq('updated_at', expectedUpdatedAt)
          .select(`${detailColumns}, customer_contacts(${contactColumns})`);
        if (error) return failure(error);
        if (!Array.isArray(data)) return failure({ code: 'invalid_result' });
        return { data: data.length === 1 ? withContacts(data[0]) : null, error: null };
      });
    },

    addContact(client, customerId, contact) {
      return attempt(async () => {
        const { data, error } = await client.from('customer_contacts')
          .insert({ customer_id: customerId, kind: contact.kind, value: contact.value, label: contact.label })
          .select(contactColumns).single();
        if (error || !data) return failure(error ?? { code: 'invalid_result' });
        return { data, error: null };
      });
    },

    getContact(client, customerId, contactId) {
      return attempt(async () => {
        const { data, error } = await client.from('customer_contacts').select(contactColumns)
          .eq('id', contactId).eq('customer_id', customerId).maybeSingle();
        if (error) return failure(error);
        return { data: data ?? null, error: null };
      });
    },

    updateContact(client, customerId, contactId, changes) {
      return attempt(async () => {
        const { data, error } = await client.from('customer_contacts').update(changes)
          .eq('id', contactId).eq('customer_id', customerId).select(contactColumns);
        if (error) return failure(error);
        if (!Array.isArray(data)) return failure({ code: 'invalid_result' });
        return { data: data[0] ?? null, error: null };
      });
    },

    removeContact(client, customerId, contactId) {
      return attempt(async () => {
        const { data, error } = await client.from('customer_contacts').delete()
          .eq('id', contactId).eq('customer_id', customerId).select('id');
        if (error) return failure(error);
        if (!Array.isArray(data)) return failure({ code: 'invalid_result' });
        return { data: data.length === 1, error: null };
      });
    },

    // The inquiry's own contact details and its customer (or data: null).
    inquiry(client, inquiryId) {
      return attempt(async () => {
        const { data, error } = await client.from('inquiries').select('id, name, email, phone, subject, customer_id')
          .eq('id', inquiryId).maybeSingle();
        if (error) return failure(error);
        return { data: data ?? null, error: null };
      });
    },

    // Customers that have the inquiry's email or phone among their contacts.
    // Suggestions only; nothing is linked here.
    matches(client, { email = '', phone = '' } = {}) {
      return attempt(async () => {
        const wanted = [];
        if (email) wanted.push(['email', normalizeContact('email', email)]);
        const phoneKey = phone ? normalizeContact('phone', phone) : '';
        if (phoneKey.length >= 7) wanted.push(['phone', phoneKey]);
        if (wanted.length === 0) return { data: [], error: null };
        const answers = await Promise.all(wanted.map(([kind, key]) => client.from('customer_contacts')
          .select('customer_id, kind').eq('kind', kind).eq('normalized', key).limit(50)));
        const matched = new Map();
        for (const answer of answers) {
          if (answer.error || !Array.isArray(answer.data)) return failure(answer.error ?? { code: 'invalid_result' });
          for (const row of answer.data) {
            matched.set(row.customer_id, [...new Set([...(matched.get(row.customer_id) ?? []), row.kind])]);
          }
        }
        if (matched.size === 0) return { data: [], error: null };
        const { data, error } = await client.from('customers').select(`${customerColumns}, customer_contacts(${contactColumns})`)
          .in('id', [...matched.keys()]).order('updated_at', { ascending: false });
        if (error || !Array.isArray(data)) return failure(error ?? { code: 'invalid_result' });
        return { data: data.map((row) => ({ ...withContacts(row), matched_by: matched.get(row.id).sort() })), error: null };
      });
    },

    // Sets or clears the inquiry's customer, only if it is still `expected`.
    // data: false when someone changed it in the meantime.
    linkInquiry(client, inquiryId, customerId, expected) {
      return attempt(async () => {
        let query = client.from('inquiries').update({ customer_id: customerId }).eq('id', inquiryId);
        query = expected ? query.eq('customer_id', expected) : query.is('customer_id', null);
        const { data, error } = await query.select('id');
        if (error) return failure(error);
        if (!Array.isArray(data)) return failure({ code: 'invalid_result' });
        return { data: data.length === 1, error: null };
      });
    },

    // Projects that came from this inquiry.
    projectsFromInquiry(client, inquiryId) {
      return attempt(async () => {
        const { data, error } = await client.from('project_customer_links').select(`project_id, customer_id, projects(${projectColumns})`)
          .eq('source_inquiry_id', inquiryId).limit(50);
        if (error || !Array.isArray(data)) return failure(error ?? { code: 'invalid_result' });
        return { data: data.filter((row) => row.projects).map((row) => ({ ...row.projects, customer_id: row.customer_id })), error: null };
      });
    },

    // A project, its originating inquiry and (optionally) the inquiry's
    // customer, in one transaction (customers_create_project_from_inquiry).
    createProjectFromInquiry(client, inquiryId, project, linkCustomer) {
      return attempt(async () => {
        const { data, error } = await client.rpc('customers_create_project_from_inquiry', {
          p_inquiry_id: inquiryId,
          p_name: project.name,
          p_project_type: project.project_type,
          p_location: project.location,
          p_description: project.description,
          p_link_customer: linkCustomer,
        });
        if (error || typeof data !== 'string') return failure(error ?? { code: 'invalid_result' });
        return { data, error: null };
      });
    },

    // The project's link row with its customer and inquiry, or data: null.
    projectLink(client, projectId) {
      return attempt(async () => {
        const { data, error } = await client.from('project_customer_links')
          .select('project_id, customer_id, source_inquiry_id, updated_at, customers(id, name, company, archived), inquiries(id, name, subject, created_at)')
          .eq('project_id', projectId).maybeSingle();
        if (error) return failure(error);
        return { data: data ?? null, error: null };
      });
    },

    projectExists(client, projectId) {
      return attempt(async () => {
        const { data, error } = await client.from('projects').select('id, name').eq('id', projectId).maybeSingle();
        if (error) return failure(error);
        return { data: data ?? null, error: null };
      });
    },

    // Writes the project's links: both empty removes the row. `current` is
    // the row as read before (null: none); data: false when it changed.
    setProjectLink(client, projectId, current, next) {
      return attempt(async () => {
        if (!next.customer_id && !next.source_inquiry_id) {
          if (!current) return { data: true, error: null };
          const { data, error } = await client.from('project_customer_links').delete().eq('project_id', projectId)
            .eq('updated_at', current.updated_at).select('project_id');
          if (error) return failure(error);
          return { data: Array.isArray(data) && data.length === 1, error: null };
        }
        if (!current) {
          const { error } = await client.from('project_customer_links')
            .insert({ project_id: projectId, customer_id: next.customer_id, source_inquiry_id: next.source_inquiry_id });
          if (error?.code === '23505') return { data: false, error: null };
          if (error) return failure(error);
          return { data: true, error: null };
        }
        const { data, error } = await client.from('project_customer_links')
          .update({ customer_id: next.customer_id, source_inquiry_id: next.source_inquiry_id })
          .eq('project_id', projectId).eq('updated_at', current.updated_at).select('project_id');
        if (error) return failure(error);
        return { data: Array.isArray(data) && data.length === 1, error: null };
      });
    },

    // A short list of customers to pick from (manual search on the inquiry
    // and project cards): active customers only.
    pick(client, search) {
      return attempt(async () => {
        const found = await store.list(client, { search, filter: 'active', page: 1 });
        if (found.error) return found;
        return { data: found.data.items.slice(0, 10), error: null };
      });
    },
  };
  return store;
}
