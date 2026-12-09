// D8-1: who created each website version, as shown in the version history.
//
// Accepted design (R8.2 section 4.2, amended by R8.3 section 4 and R8.4
// section 4): only a viewer whose verified role is exactly 'admin' sees
// creator names and creator IDs. Everyone else sees one of six fixed labels.
// Database objects are never passed through: allowed fields are copied one by
// one. Logs carry fixed codes only, never IDs, names or raw values.

export const CREATOR_LABELS = Object.freeze({
  initial: 'Initial content',
  you: 'You',
  teamMember: 'Team member',
  former: 'Former team member',
  admin: 'Admin',
  staff: 'Staff',
});

export const CREATOR_LOG_CODES = Object.freeze({
  lookupFailed: 'W1_CREATOR_LOOKUP_FAILED',
  roleMissing: 'W1_CREATOR_ROLE_MISSING',
  roleUnsupported: 'W1_CREATOR_ROLE_UNSUPPORTED',
  nameMissing: 'W1_CREATOR_NAME_MISSING',
});

// Only the exact string 'admin' gets the admin view; anything else (missing,
// 'ADMIN', 'super_admin', a number) gets the staff view.
export function isAdminViewer(role) {
  return role === 'admin';
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function usableName(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

// Distinct non-null creator IDs in a stable order (the lookup input).
export function collectCreatorIds(items) {
  const ids = new Set();
  for (const item of items) {
    if (typeof item?.created_by === 'string') {
      ids.add(item.created_by);
    }
  }
  return [...ids].sort();
}

// Checks the lookup result as a whole. Returns a Map of id -> row, or null for
// FAIL (an error, a timeout, or rows that don't fit: not an array, a
// non-object row, an unrequested ID or two rows for one ID).
function indexLookupRows(lookup, requestedIds) {
  if (!lookup || lookup.error || !Array.isArray(lookup.data)) {
    return null;
  }
  const requested = new Set(requestedIds);
  const rows = new Map();
  for (const row of lookup.data) {
    if (!isRecord(row) || typeof row.id !== 'string' || !requested.has(row.id) || rows.has(row.id)) {
      return null;
    }
    rows.set(row.id, row);
  }
  return rows;
}

// Builds a resolver from created_by to { label, name } following the R8.4
// section 4.2 table (first applicable row wins), and the list of log codes.
// The output depends only on the inputs, never on the order of lookup rows.
export function createCreatorResolver({ viewerId, adminView, requestedIds, lookup }) {
  const logCodes = [];
  const rows = requestedIds.length > 0 ? indexLookupRows(lookup, requestedIds) : new Map();
  if (rows === null) {
    logCodes.push(CREATOR_LOG_CODES.lookupFailed);
  }

  const resolved = new Map();
  function resolveId(id) {
    // Case 2: the viewer.
    if (id === viewerId) {
      let name = null;
      if (adminView && rows) {
        const row = rows.get(id);
        if (row && (row.role === 'admin' || row.role === 'staff')) {
          name = usableName(row.full_name);
        }
      }
      return { label: CREATOR_LABELS.you, name };
    }
    // Case 3: the lookup failed for the whole page.
    if (rows === null) {
      return { label: CREATOR_LABELS.teamMember, name: null };
    }
    const row = rows.get(id);
    // Case 4: no staff row.
    if (!row) {
      return { label: CREATOR_LABELS.former, name: null };
    }
    const name = adminView ? usableName(row.full_name) : null;
    // Case 5: role absent or NULL.
    if (row.role === undefined || row.role === null) {
      logCodes.push(CREATOR_LOG_CODES.roleMissing);
      return { label: CREATOR_LABELS.teamMember, name };
    }
    // Case 6: anything other than exactly 'admin' or 'staff'.
    if (row.role !== 'admin' && row.role !== 'staff') {
      logCodes.push(CREATOR_LOG_CODES.roleUnsupported);
      return { label: CREATOR_LABELS.teamMember, name };
    }
    // Cases 7 and 8.
    if (adminView && name === null) {
      logCodes.push(CREATOR_LOG_CODES.nameMissing);
    }
    return { label: row.role === 'admin' ? CREATOR_LABELS.admin : CREATOR_LABELS.staff, name };
  }

  // Resolve every requested ID once, in sorted order, so log codes are
  // per affected ID and independent of row order.
  for (const id of [...requestedIds].sort()) {
    resolved.set(id, resolveId(id));
  }

  return {
    logCodes,
    resolve(createdBy) {
      // Case 1: seed content.
      if (createdBy === null || createdBy === undefined) {
        return { label: CREATOR_LABELS.initial, name: null };
      }
      return resolved.get(createdBy) ?? { label: CREATOR_LABELS.teamMember, name: null };
    },
  };
}

const versionFields = [
  'version_id', 'source', 'restored_from', 'created_at',
  'changed_fields', 'confirmed_fields', 'unconfirmed_fields',
  'is_draft', 'is_published',
];
const versionDetailFields = ['doc_key', ...versionFields, 'content'];

function copyFields(source, fields) {
  const result = {};
  for (const field of fields) {
    if (Object.hasOwn(source, field)) {
      result[field] = source[field];
    }
  }
  return result;
}

function withCreator(result, item, resolver, adminView) {
  const { label, name } = resolver.resolve(item.created_by);
  if (adminView) {
    result.created_by = typeof item.created_by === 'string' ? item.created_by : null;
    result.created_by_name = name;
  }
  result.created_by_label = label;
  return result;
}

// R-4 list item and R-5 detail. Staff view: no created_by, no created_by_name.
export function serializeVersionListItem(item, resolver, adminView) {
  return withCreator(copyFields(item, versionFields), item, resolver, adminView);
}

export function serializeVersionDetail(item, resolver, adminView) {
  return withCreator(copyFields(item, versionDetailFields), item, resolver, adminView);
}

// BE-D8-6: exact key sets for the document responses (no actor fields).
const documentSummaryFields = [
  'doc_key', 'draft_revision', 'draft_differs', 'draft_unconfirmed_count',
  'published_unconfirmed_count', 'published_generation', 'draft_updated_at', 'published_at',
];
const documentDetailFields = [
  'doc_key', 'draft_revision', 'draft_version_id', 'draft_content', 'unconfirmed_fields',
  'published_version_id', 'published_content', 'published_generation', 'draft_differs',
];

export function serializeDocumentSummary(item) {
  return copyFields(item, documentSummaryFields);
}

export function serializeDocumentDetail(item) {
  return copyFields(item, documentDetailFields);
}
