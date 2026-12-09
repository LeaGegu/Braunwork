// W1 local database tests: version-history paging (R-4). NOT YET RUN.
// Covers W-R-c and W-R-j: walking every page with p_before = the last item's
// version_id gives exactly the reference order (created_at DESC, id DESC),
// with no repeats or gaps, for page sizes 1, 2, 3, 5, 7, 20 and 50.
// Saves Footer drafts until at least 45 Footer versions exist (COMMITs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  admin, api, changedContent, consistencyScan, createStaff, documentState, removeStaff, requireW1, w1,
} from './helpers.js';

let db; let c; let adminId;
const createdStaff = [];

before(async () => {
  db = await admin();
  await requireW1(db);
  adminId = await createStaff(db, { role: 'admin' });
  createdStaff.push(adminId);
  c = await api();
  for (;;) {
    const { rows } = await db.query(
      "SELECT count(*)::int AS n FROM braunwork_private.website_document_versions WHERE doc_key = 'footer'");
    if (rows[0].n >= 45) break;
    const doc = await documentState(db, 'footer');
    await w1.saveDraft(c, adminId, 'footer', doc.draft_revision, await changedContent(db, 'footer', `p${rows[0].n}`));
  }
});

after(async () => {
  await c?.end();
  if (db) {
    const problems = await consistencyScan(db);
    await removeStaff(db, createdStaff);
    await db.end();
    assert.deepEqual(problems, [], 'CS-1 after the paging tests');
  }
});

test('W-R-c / W-R-j: every page size joins to the reference list exactly', async () => {
  const { rows } = await db.query(`
    SELECT id FROM braunwork_private.website_document_versions
     WHERE doc_key = 'footer' ORDER BY created_at DESC, id DESC`);
  const reference = rows.map((r) => r.id);
  for (const size of [1, 2, 3, 5, 7, 20, 50]) {
    const seen = [];
    let before = null;
    for (;;) {
      const page = await w1.listVersions(c, adminId, 'footer', size, before);
      assert.ok(page.length <= size);
      seen.push(...page.map((v) => v.version_id));
      if (page.length < size) break;
      before = page[page.length - 1].version_id;
    }
    assert.deepEqual(seen, reference, `page size ${size}`);
  }
});

test('W-R-c: limit 20 over the first 45 versions gives 20, 20, then the rest', async () => {
  const first = await w1.listVersions(c, adminId, 'footer', 20);
  const second = await w1.listVersions(c, adminId, 'footer', 20, first[19].version_id);
  assert.equal(first.length, 20);
  assert.equal(second.length, 20);
  assert.equal(new Set([...first, ...second].map((v) => v.version_id)).size, 40);
});
