// W1 local database tests: the six operations and the read functions,
// through the authenticator -> service_role path (the PostgREST path at the
// database level). NOT YET RUN.
// Covers OK-1..OK-6, SV-6..SV-9, RS-2, RS-4, DC-1, W-L-e, W-R-a, W-R-b,
// W-R-g, W-R-k, GL-1 and W-RA-a, plus the one-use preview token.
// These COMMIT real W1 changes (append-only); rebuild the local database after.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  admin, api, changedContent, consistencyScan, createStaff, documentState, eventsForRequest,
  expectCode, newRequestId, removeStaff, requireW1, staffRow, w1,
} from './helpers.js';

let db; let c;
const ids = {};
const createdStaff = [];

before(async () => {
  db = await admin();
  await requireW1(db);
  ids.admin = await createStaff(db, { role: 'admin', name: 'W1 Admin One' });
  ids.admin2 = await createStaff(db, { role: 'admin', name: 'W1 Admin Two' });
  ids.editor = await createStaff(db, { name: 'W1 Editor' });
  ids.plain = await createStaff(db, { name: 'W1 Plain Staff' });
  ids.inactive = await createStaff(db, { active: false, name: 'W1 Inactive' });
  createdStaff.push(...Object.values(ids));
  c = await api();
  await w1.setAccess(c, ids.admin, ids.editor, true);
});

after(async () => {
  await c?.end();
  if (db) {
    const problems = await consistencyScan(db);
    await removeStaff(db, createdStaff);
    await db.end();
    assert.deepEqual(problems, [], 'CS-1 after the operation tests');
  }
});

const actions = (events) => events.map((e) => e.action).sort();

test('OK-1: save as admin and as flagged staff writes the exact version, draft and events', async () => {
  for (const actor of [ids.admin, ids.editor]) {
    const doc = await documentState(db, 'contact');
    const content = await changedContent(db, 'contact', randomUUID().slice(0, 8));
    const requestId = newRequestId();
    const result = await w1.saveDraft(c, actor, 'contact', doc.draft_revision, content, [], requestId);
    assert.equal(result.draft_revision, doc.draft_revision + 1);
    const after = await documentState(db, 'contact');
    assert.equal(after.draft_version_id, result.version_id);
    assert.equal(after.draft_updated_by, actor);
    assert.equal(after.draft_request_id, requestId);
    const { rows } = await db.query(
      'SELECT content, source, created_by, request_id, changed_fields FROM braunwork_private.website_document_versions WHERE id = $1',
      [result.version_id]);
    assert.deepEqual(rows[0].content, content);
    assert.deepEqual([rows[0].source, rows[0].created_by, rows[0].request_id], ['draft', actor, requestId]);
    assert.deepEqual(rows[0].changed_fields, ['location']);
    const events = await eventsForRequest(db, requestId);
    assert.deepEqual(actions(events), ['draft_saved', 'version_created']);
    assert.ok(events.every((e) => e.actor_id === actor));
  }
});

test('SV-6..SV-9: staff confirm, no-op save, stale revision, unflagged and inactive actors', async () => {
  const doc = await documentState(db, 'contact');
  const content = await changedContent(db, 'contact', 'sv');
  await expectCode(w1.saveDraft(c, ids.editor, 'contact', doc.draft_revision, content, ['location']), '42501', 'SV-6');
  const { rows } = await db.query(`SELECT v.content FROM braunwork_private.website_document_versions v
    WHERE v.id = $1`, [doc.draft_version_id]);
  await expectCode(w1.saveDraft(c, ids.admin, 'contact', doc.draft_revision, rows[0].content), '22023', 'SV-7');
  await expectCode(w1.saveDraft(c, ids.admin, 'contact', doc.draft_revision - 1, content), 'BW409', 'SV-8');
  await expectCode(w1.saveDraft(c, ids.plain, 'contact', doc.draft_revision, content), '42501', 'SV-9 unflagged');
  await expectCode(w1.saveDraft(c, ids.inactive, 'contact', doc.draft_revision, content), '42501', 'SV-9 inactive');
  await expectCode(w1.saveDraft(c, randomUUID(), 'contact', doc.draft_revision, content), '42501', 'SV-9 unknown');
});

test('OK-3 / RS-2 / RS-4: restore copies the source exactly; staff and no-op restores are refused', async () => {
  const doc = await documentState(db, 'contact');
  await expectCode(w1.restore(c, ids.editor, 'contact', doc.published_version_id, doc.draft_revision), '42501', 'RS-2');
  await expectCode(w1.restore(c, ids.admin, 'contact', doc.draft_version_id, doc.draft_revision), '22023', 'RS-4');
  const requestId = newRequestId();
  const result = await w1.restore(c, ids.admin, 'contact', doc.published_version_id, doc.draft_revision, requestId);
  const { rows } = await db.query(`
    SELECT n.source, n.restored_from, n.content = s.content AS same_content,
           n.unconfirmed_fields = s.unconfirmed_fields AS same_unconfirmed
      FROM braunwork_private.website_document_versions n
      JOIN braunwork_private.website_document_versions s ON s.id = n.restored_from
     WHERE n.id = $1`, [result.version_id]);
  assert.deepEqual(rows[0], { source: 'restore', restored_from: doc.published_version_id, same_content: true, same_unconfirmed: true });
  assert.deepEqual(actions(await eventsForRequest(db, requestId)), ['version_created', 'version_restored']);
});

test('OK-2 / DC-1: discard returns the draft to the published version; a second discard is refused', async () => {
  let doc = await documentState(db, 'contact');
  if (doc.draft_version_id === doc.published_version_id) {
    await w1.saveDraft(c, ids.admin, 'contact', doc.draft_revision, await changedContent(db, 'contact', 'dc'));
    doc = await documentState(db, 'contact');
  }
  const requestId = newRequestId();
  await w1.discard(c, ids.editor, 'contact', doc.draft_revision, requestId);
  const after = await documentState(db, 'contact');
  assert.equal(after.draft_version_id, after.published_version_id);
  assert.deepEqual(actions(await eventsForRequest(db, requestId)), ['draft_discarded']);
  await expectCode(w1.discard(c, ids.editor, 'contact', after.draft_revision), '22023', 'DC-1');
});

test('OK-4 / OK-5 / GL-1 / W-RA-a: preview revokes only the same admin’s open grant; publish uses one grant once', async () => {
  let doc = await documentState(db, 'footer');
  await w1.saveDraft(c, ids.admin, 'footer', doc.draft_revision, await changedContent(db, 'footer', 'pv'));
  doc = await documentState(db, 'footer');

  const other = await w1.openPreview(c, ids.admin2, 'footer', doc.draft_revision);
  const first = await w1.openPreview(c, ids.admin, 'footer', doc.draft_revision);
  const secondRequest = newRequestId();
  const second = await w1.openPreview(c, ids.admin, 'footer', doc.draft_revision, secondRequest);
  assert.match(second.preview_token, /^[A-Za-z0-9_-]{43}$/);

  // OK-4: the admin's earlier grant is revoked by the new one; admin2's is untouched.
  const { rows: grants } = await db.query(`
    SELECT g.id, g.created_by, g.revoked_reason, g.used_by, g.token_sha256 = sha256(convert_to($1, 'UTF8')) AS is_second,
           g.expires_at - g.created_at = interval '30 minutes' AS thirty_minutes,
           g.version_id = $2 AS bound_to_draft
      FROM braunwork_private.website_preview_grants g
     WHERE g.created_request_id IN (SELECT request_id FROM braunwork_private.website_requests WHERE function_name = 'website_open_preview')
       AND g.doc_key = 'footer' AND g.draft_revision = $3`, [second.preview_token, doc.draft_version_id, doc.draft_revision]);
  const mine = grants.filter((g) => g.created_by === ids.admin);
  assert.equal(mine.filter((g) => g.revoked_reason === 'superseded_by_preview').length, 1);
  assert.equal(mine.filter((g) => g.is_second && g.revoked_reason === null).length, 1);
  assert.equal(grants.filter((g) => g.created_by === ids.admin2 && g.revoked_reason === null).length, 1);
  assert.ok(grants.every((g) => g.thirty_minutes && g.bound_to_draft), 'GL-1 / W-RA-a');
  assert.deepEqual(actions(await eventsForRequest(db, secondRequest)), ['preview_opened', 'preview_revoked']);
  assert.notEqual(first.preview_token, second.preview_token);

  // The revoked first token and another admin's token cannot publish.
  await expectCode(w1.publish(c, ids.admin, 'footer', first.preview_token), 'BW410', 'revoked token');
  await expectCode(w1.publish(c, ids.admin, 'footer', other.preview_token), 'BW410', 'other admin token');

  // OK-5: publish with the valid token; the other open grant is revoked.
  const publishRequest = newRequestId();
  const published = await w1.publish(c, ids.admin, 'footer', second.preview_token, publishRequest);
  const after = await documentState(db, 'footer');
  assert.equal(after.published_version_id, doc.draft_version_id);
  assert.equal(after.published_generation, published.published_generation);
  assert.deepEqual(actions(await eventsForRequest(db, publishRequest)), ['preview_revoked', 'preview_used', 'published']);

  // One use only.
  await expectCode(w1.publish(c, ids.admin, 'footer', second.preview_token), 'BW410', 'token reuse');
});

test('W-R-b / W-R-g: the public read returns exactly contact and footer, equal to the published content', async () => {
  const result = await w1.published(c);
  assert.deepEqual(Object.keys(result).sort(), ['contact', 'footer']);
  assert.doesNotMatch(JSON.stringify(result), /unconfirmed_fields/);
  for (const docKey of ['contact', 'footer']) {
    const { rows } = await db.query(`
      SELECT v.content FROM braunwork_private.website_documents d
        JOIN braunwork_private.website_document_versions v ON v.id = d.published_version_id WHERE d.doc_key = $1`, [docKey]);
    assert.deepEqual(result[docKey], rows[0].content, docKey);
  }
});

test('W-R-a / W-R-k: read functions for admin and flagged staff only; bad input is 22023', async () => {
  const doc = await documentState(db, 'contact');
  const footer = await documentState(db, 'footer');
  for (const actor of [ids.admin, ids.editor]) {
    assert.equal((await w1.listDocuments(c, actor)).length, 2);
    assert.equal((await w1.getDocument(c, actor, 'contact')).doc_key, 'contact');
    assert.ok(Array.isArray(await w1.listVersions(c, actor, 'contact', 5)));
    assert.equal((await w1.getVersion(c, actor, doc.draft_version_id)).version_id, doc.draft_version_id);
  }
  for (const actor of [ids.plain, ids.inactive, randomUUID()]) {
    await expectCode(w1.listDocuments(c, actor), '42501', 'list');
    await expectCode(w1.getDocument(c, actor, 'contact'), '42501', 'get');
    await expectCode(w1.listVersions(c, actor, 'contact'), '42501', 'versions');
    await expectCode(w1.getVersion(c, actor, doc.draft_version_id), '42501', 'version');
  }
  await expectCode(w1.listDocuments(c, null), '22023', 'null actor');
  await expectCode(w1.getDocument(c, ids.admin, 'home'), '22023', 'bad doc_key');
  await expectCode(w1.listVersions(c, ids.admin, 'contact', 0), '22023', 'limit 0');
  await expectCode(w1.listVersions(c, ids.admin, 'contact', 51), '22023', 'limit 51');
  await expectCode(w1.listVersions(c, ids.admin, 'contact', 5, footer.draft_version_id), '22023', 'W-R-k footer before');
  await expectCode(w1.listVersions(c, ids.admin, 'contact', 5, randomUUID()), '22023', 'W-R-k unknown before');
  await expectCode(w1.getVersion(c, ids.admin, randomUUID()), '22023', 'unknown version');
});

test('OK-6: grant then revoke writes numbered staff events 1 and 2 with exact metadata', async () => {
  const target = await createStaff(db, { name: 'W1 Numbered' });
  createdStaff.push(target);
  const grantRequest = newRequestId();
  await w1.setAccess(c, ids.admin, target, true, grantRequest);
  let row = await staffRow(db, target);
  assert.deepEqual([row.can_manage_website, row.website_access_changed_by, row.website_access_request_id],
    [true, ids.admin, grantRequest]);
  const revokeRequest = newRequestId();
  await w1.setAccess(c, ids.admin, target, false, revokeRequest);
  row = await staffRow(db, target);
  assert.deepEqual([row.can_manage_website, row.website_access_changed_by, row.website_access_request_id],
    [false, ids.admin, revokeRequest]);
  const { rows } = await db.query(`
    SELECT action, subject_seq FROM braunwork_private.website_security_events
     WHERE subject_table = 'staff' AND subject_id = $1 ORDER BY subject_seq`, [target]);
  assert.deepEqual(rows, [{ action: 'access_granted', subject_seq: 1 }, { action: 'access_revoked', subject_seq: 2 }]);
});

test('W-L-e: access changes refused for an admin, missing, inactive or unchanged target', async () => {
  await expectCode(w1.setAccess(c, ids.admin, ids.admin2, true), '22023', 'admin target');
  await expectCode(w1.setAccess(c, ids.admin, randomUUID(), true), '22023', 'missing target');
  await expectCode(w1.setAccess(c, ids.admin, ids.inactive, true), '22023', 'inactive target');
  await expectCode(w1.setAccess(c, ids.admin, ids.editor, true), '22023', 'already enabled');
  await expectCode(w1.setAccess(c, ids.editor, ids.plain, true), '42501', 'staff actor');
  await expectCode(w1.setAccess(c, ids.admin, ids.admin, true), '22023', 'self');
});

test('the preview token is stored only as its SHA-256 hash', async () => {
  const doc = await documentState(db, 'contact');
  if (doc.draft_version_id === doc.published_version_id) {
    await w1.saveDraft(c, ids.admin, 'contact', doc.draft_revision, await changedContent(db, 'contact', 'tk'));
  }
  const fresh = await documentState(db, 'contact');
  const preview = await w1.openPreview(c, ids.admin, 'contact', fresh.draft_revision);
  const expected = createHash('sha256').update(preview.preview_token, 'utf8').digest('hex');
  const { rows } = await db.query(`
    SELECT encode(token_sha256, 'hex') AS hash FROM braunwork_private.website_preview_grants
     WHERE token_sha256 = decode($1, 'hex')`, [expected]);
  assert.equal(rows.length, 1);
  const leak = await db.query(`
    SELECT count(*)::int AS n FROM braunwork_private.website_security_events WHERE details::text LIKE '%' || $1 || '%'`,
  [preview.preview_token]);
  assert.equal(leak.rows[0].n, 0, 'token never in events');
});
