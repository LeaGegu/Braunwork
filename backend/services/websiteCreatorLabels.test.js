import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectCreatorIds,
  CREATOR_LABELS,
  createCreatorResolver,
  isAdminViewer,
  serializeVersionListItem,
} from './websiteCreatorLabels.js';

// D8-1 lookup cases, R8.4 section 4.2 (BE-D8-10, BE-D8-11, BE-D8-12).

const viewer = '00000000-0000-4000-8000-000000000001';
const id = (n) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;

function resolveAll({ adminView, rows, error, ids }) {
  const resolver = createCreatorResolver({
    viewerId: viewer,
    adminView,
    requestedIds: ids,
    lookup: error ? { data: null, error } : { data: rows, error: null },
  });
  return {
    results: Object.fromEntries(ids.map((creator) => [creator, resolver.resolve(creator)])),
    logCodes: resolver.logCodes,
    seed: resolver.resolve(null),
  };
}

test('only the exact string admin gets the admin view', () => {
  assert.equal(isAdminViewer('admin'), true);
  for (const role of ['ADMIN', 'Admin', 'super_admin', 'staff', '', null, undefined, 1]) {
    assert.equal(isAdminViewer(role), false, String(role));
  }
});

test('BE-D8-5: any viewer role other than exactly admin gets the staff creator view', () => {
  const item = { version_id: id(1), created_by: id(7) };
  const lookup = { data: [{ id: id(7), full_name: 'Ana Admin', role: 'admin' }], error: null };
  for (const role of ['ADMIN', 'super_admin', 'staff', '', null, undefined, 1]) {
    const adminView = isAdminViewer(role);
    const resolver = createCreatorResolver({ viewerId: viewer, adminView, requestedIds: [id(7)], lookup });
    assert.deepEqual(
      serializeVersionListItem(item, resolver, adminView),
      { version_id: id(1), created_by_label: 'Admin' },
      String(role),
    );
  }
  const adminView = isAdminViewer('admin');
  const resolver = createCreatorResolver({ viewerId: viewer, adminView, requestedIds: [id(7)], lookup });
  assert.deepEqual(serializeVersionListItem(item, resolver, adminView), {
    version_id: id(1), created_by: id(7), created_by_name: 'Ana Admin', created_by_label: 'Admin',
  });
});

test('BE-D8-11: cases 1 to 8 in both views, with exact outputs and log codes', () => {
  const rows = [
    { id: viewer, full_name: 'Viewer', role: 'admin' },
    { id: id(5), full_name: 'Has No Role', role: null },
    { id: id(6), full_name: 'Odd Role', role: 'super_admin' },
    { id: id(7), full_name: 'Ana Admin', role: 'admin' },
    { id: id(8), full_name: 'Sam Staff', role: 'staff' },
  ];
  const ids = [viewer, id(4), id(5), id(6), id(7), id(8)];

  const admin = resolveAll({ adminView: true, rows, ids });
  assert.deepEqual(admin.seed, { label: 'Initial content', name: null });                 // 1
  assert.deepEqual(admin.results[viewer], { label: 'You', name: 'Viewer' });               // 2
  assert.deepEqual(admin.results[id(4)], { label: 'Former team member', name: null });     // 4
  assert.deepEqual(admin.results[id(5)], { label: 'Team member', name: 'Has No Role' });   // 5
  assert.deepEqual(admin.results[id(6)], { label: 'Team member', name: 'Odd Role' });      // 6
  assert.deepEqual(admin.results[id(7)], { label: 'Admin', name: 'Ana Admin' });           // 7
  assert.deepEqual(admin.results[id(8)], { label: 'Staff', name: 'Sam Staff' });           // 8
  assert.deepEqual(admin.logCodes, ['W1_CREATOR_ROLE_MISSING', 'W1_CREATOR_ROLE_UNSUPPORTED']);

  const staffRows = rows.map(({ id: rowId, role }) => ({ id: rowId, role }));
  const staff = resolveAll({ adminView: false, rows: staffRows, ids });
  assert.deepEqual(staff.seed, { label: 'Initial content', name: null });
  assert.deepEqual(
    Object.fromEntries(Object.entries(staff.results).map(([key, value]) => [key, value.label])),
    {
      [viewer]: 'You',
      [id(4)]: 'Former team member',
      [id(5)]: 'Team member',
      [id(6)]: 'Team member',
      [id(7)]: 'Admin',
      [id(8)]: 'Staff',
    },
  );
  assert.ok(Object.values(staff.results).every((value) => value.name === null));
  assert.deepEqual(staff.logCodes, ['W1_CREATOR_ROLE_MISSING', 'W1_CREATOR_ROLE_UNSUPPORTED']);
});

test('BE-D8-11: case 3 (FAIL) for an error, a timeout, a duplicate row, an unrequested ID or a bad shape', () => {
  const ids = [viewer, id(7)];
  const failures = [
    { error: { code: 'PGRST000' } },
    { error: { code: 'timeout' } },
    { rows: [{ id: id(7), role: 'admin' }, { id: id(7), role: 'admin' }] },
    { rows: [{ id: id(9), role: 'admin' }] },
    { rows: 'not-an-array' },
    { rows: [null] },
    { rows: [{ id: 7, role: 'admin' }] },
  ];
  for (const failure of failures) {
    for (const adminView of [true, false]) {
      const result = resolveAll({ adminView, ids, ...failure });
      assert.deepEqual(result.results[viewer], { label: 'You', name: null }, JSON.stringify(failure));
      assert.deepEqual(result.results[id(7)], { label: 'Team member', name: null });
      assert.deepEqual(result.seed, { label: 'Initial content', name: null });
      assert.deepEqual(result.logCodes, ['W1_CREATOR_LOOKUP_FAILED'], 'logged once per request');
    }
  }
});

test('BE-D8-11: unsupported roles include wrong case, other names and non-strings', () => {
  for (const role of ['ADMIN', 'Staff', 'super_admin', 1, true, {}, ['admin']]) {
    const result = resolveAll({ adminView: true, ids: [id(6)], rows: [{ id: id(6), full_name: 'X', role }] });
    assert.deepEqual(result.results[id(6)], { label: 'Team member', name: 'X' }, String(role));
    assert.deepEqual(result.logCodes, ['W1_CREATOR_ROLE_UNSUPPORTED']);
  }
  const missing = resolveAll({ adminView: true, ids: [id(5)], rows: [{ id: id(5), full_name: 'Y' }] });
  assert.deepEqual(missing.results[id(5)], { label: 'Team member', name: 'Y' });
  assert.deepEqual(missing.logCodes, ['W1_CREATOR_ROLE_MISSING']);
});

test('BE-D8-11: NAME-MISSING with each role (admin view only)', () => {
  for (const name of [undefined, null, '', '   ', 42]) {
    for (const role of ['admin', 'staff']) {
      const row = { id: id(7), role, ...(name === undefined ? {} : { full_name: name }) };
      const admin = resolveAll({ adminView: true, ids: [id(7)], rows: [row] });
      assert.deepEqual(admin.results[id(7)], {
        label: role === 'admin' ? 'Admin' : 'Staff', name: null,
      }, `${role} ${JSON.stringify(name)}`);
      assert.deepEqual(admin.logCodes, ['W1_CREATOR_NAME_MISSING']);

      const staff = resolveAll({ adminView: false, ids: [id(7)], rows: [{ id: id(7), role }] });
      assert.deepEqual(staff.logCodes, [], 'staff view never fetches or checks names');
    }
    for (const role of [null, 'super_admin']) {
      const result = resolveAll({ adminView: true, ids: [id(5)], rows: [{ id: id(5), role, full_name: name }] });
      assert.equal(result.results[id(5)].name, null);
      assert.equal(result.logCodes.includes('W1_CREATOR_NAME_MISSING'), false);
    }
  }
  const viewerNoName = resolveAll({ adminView: true, ids: [viewer], rows: [{ id: viewer, role: 'admin', full_name: ' ' }] });
  assert.deepEqual(viewerNoName.results[viewer], { label: 'You', name: null });
  assert.deepEqual(viewerNoName.logCodes, []);
});

test('BE-D8-10: every label is one of the six fixed strings', () => {
  const allowed = new Set(Object.values(CREATOR_LABELS));
  assert.equal(allowed.size, 6);
  const ids = [viewer, id(1), id(2), id(3), id(4)];
  const rowsList = [
    [{ id: id(1), role: 'admin' }, { id: id(2), role: 'staff' }, { id: id(3), role: 'x' }],
    [{ id: id(1), role: null }],
  ];
  for (const rows of rowsList) {
    for (const adminView of [true, false]) {
      const { results, seed } = resolveAll({ adminView, ids, rows });
      for (const value of [...Object.values(results), seed]) {
        assert.ok(allowed.has(value.label), value.label);
      }
    }
  }
});

test('BE-D8-12: output and logs do not depend on the order of lookup rows', () => {
  const rows = [
    { id: id(1), full_name: 'A', role: 'admin' },
    { id: id(2), full_name: 'B', role: null },
    { id: id(3), full_name: '', role: 'staff' },
    { id: id(4), full_name: 'D', role: 'boss' },
  ];
  const ids = [id(1), id(2), id(3), id(4), id(5)];
  const items = ids.map((creator) => ({ version_id: creator, created_by: creator }));
  const render = (orderedRows, requested) => {
    const resolver = createCreatorResolver({
      viewerId: viewer, adminView: true, requestedIds: requested, lookup: { data: orderedRows, error: null },
    });
    return JSON.stringify({
      items: items.map((item) => serializeVersionListItem(item, resolver, true)),
      logs: resolver.logCodes,
    });
  };
  const baseline = render(rows, ids);
  assert.equal(render([...rows].reverse(), ids), baseline);
  assert.equal(render([rows[2], rows[0], rows[3], rows[1]], [...ids].reverse()), baseline);
});

test('collects distinct non-null creator IDs in sorted order', () => {
  assert.deepEqual(
    collectCreatorIds([{ created_by: id(2) }, { created_by: null }, { created_by: id(1) }, { created_by: id(2) }, {}]),
    [id(1), id(2)],
  );
});

test('no creators on the page means no lookup failure', () => {
  const resolver = createCreatorResolver({ viewerId: viewer, adminView: true, requestedIds: [], lookup: null });
  assert.deepEqual(resolver.logCodes, []);
  assert.deepEqual(resolver.resolve(null), { label: 'Initial content', name: null });
});
