// Pure helpers for the Session 4 checker tests W-C-c, W-C-d, W-C-e (CK-2
// and CK-3 merged into them), CK-6 and CK-4. Written 2026-12-11 under the
// full execution authorization of 2026-12-11. No database access here: used
// by checkerFixtures.w1db.js (Session 4, --w1-fixtures) and, database-free,
// by tools/offline-db-session/checkerFixtures.test.mjs against the pinned
// migration file.
//
// Every fixture except the two CK-4 helpers is a copy of one real change
// function with exactly one kind of cut (each cut must match exactly once,
// as whole lines), created in the scratch schema with the real function's
// header, grants and owner; equivalence is checked on the catalog before any
// call (the D-3 technique of faultFixtures.w1db.js).
import { SAVE_DRAFT, SIX_CHANGE_FUNCTIONS } from './fixtureSource.js';

// Scratch schema (not public, not braunwork_private, not the D-3 schema);
// dropped with CASCADE afterwards.
export const CHECKER_SCHEMA = 'w1_checker_fixture';

export const EDITOR = 'braunwork_website_editor';
export const PUBLISHER = 'braunwork_website_publisher';
export const ACCESS_ADMIN = 'braunwork_website_access_admin';
export const OWNER_ROLES = Object.freeze([EDITOR, PUBLISHER, ACCESS_ADMIN]);

const [SAVE, RESTORE, DISCARD, PREVIEW, PUBLISH, ACCESS] = SIX_CHANGE_FUNCTIONS;

// Owner of each change function (migration section 11). The registry guard
// (G0) accepts a registration only from the owner role that matches the
// function name, so each fixture must have its real function's owner.
export const OWNER_OF = Object.freeze({
  [SAVE]: EDITOR,
  [RESTORE]: EDITOR,
  [DISCARD]: EDITOR,
  [PREVIEW]: PUBLISHER,
  [PUBLISH]: PUBLISHER,
  [ACCESS]: ACCESS_ADMIN,
});

// Functions each owner role owns after the migration (post-check list);
// the cleanup must leave exactly these counts, or the W1 rollback cannot
// drop the roles.
export const OWNED_FUNCTION_COUNTS = Object.freeze({ [EDITOR]: 8, [PUBLISHER]: 2, [ACCESS_ADMIN]: 1 });

// The checker's per-function completeness failure (migration line 1735).
// The other BWAUD message, 'Website operation incomplete.', comes from U0-U2
// (no registration, foreign events, actor not allowed): for these tests that
// means a wrong setup, never a pass.
export const CHECKER_MESSAGE = 'Website operation incomplete or inconsistent.';

// The cuts. Line cuts remove whole lines and must match exactly once.
export const CUTS = Object.freeze({
  P1: '  SET CONSTRAINTS braunwork_private.website_operation_complete DEFERRED;\n',
  P5: '  SET CONSTRAINTS braunwork_private.website_operation_complete IMMEDIATE;\n',
  SAVE_DOCUMENT_UPDATE: '  UPDATE braunwork_private.website_documents\n'
    + '     SET draft_version_id = v_new_id, draft_revision = d.draft_revision + 1,\n'
    + '         draft_updated_by = p_actor_id, draft_request_id = p_request_id\n'
    + '   WHERE doc_key = p_doc_key;\n',
});
// P3_P4: everything from the "-- P3" line up to (not including) the "-- P5"
// line: what remains is P0 (input checks), P1, P2 (the registration), P5.
export const P3_P4 = 'P3_P4';

const fixture = (name, base, cuts) => Object.freeze({ name, base, cuts: Object.freeze(cuts) });

export const CHECKER_FIXTURES = Object.freeze({
  // Fixture A: P1, P2, P3 (reads and locks only), the version insert only, P5.
  'W-C-c': fixture('wcc_save_no_document_update', SAVE_DRAFT, ['SAVE_DOCUMENT_UPDATE']),
  // Fixture B: like A, without P5 (the caller commits).
  'W-C-d': fixture('wcd_save_no_document_update_no_p5', SAVE_DRAFT, ['SAVE_DOCUMENT_UPDATE', 'P5']),
  // Fixture C: P2 without P1.
  'W-C-e': fixture('wce_save_no_p1', SAVE_DRAFT, ['P1']),
  // CK-6: a registration only, once for each of the six functions.
  'CK-6 website_save_draft': fixture('ck6_save_draft', SAVE, [P3_P4]),
  'CK-6 website_restore_version': fixture('ck6_restore_version', RESTORE, [P3_P4]),
  'CK-6 website_discard_draft': fixture('ck6_discard_draft', DISCARD, [P3_P4]),
  'CK-6 website_open_preview': fixture('ck6_open_preview', PREVIEW, [P3_P4]),
  'CK-6 website_publish': fixture('ck6_publish', PUBLISH, [P3_P4]),
  'CK-6 admin_set_staff_website_access': fixture('ck6_set_staff_access', ACCESS, [P3_P4]),
});

function withoutLines(body, text) {
  const needle = `\n${text}`;
  const at = body.indexOf(needle);
  if (at < 0 || body.indexOf(needle, at + 1) >= 0) throw new Error('a line cut does not match exactly once');
  return body.slice(0, at + 1) + body.slice(at + needle.length);
}

function withoutP3P4(body) {
  const marks = ['\n  -- P3\n', '\n  -- P4\n', '\n  -- P5\n'].map((m) => {
    const at = body.indexOf(m);
    if (at < 0 || body.indexOf(m, at + 1) >= 0) throw new Error(`the body does not contain exactly one "${m.trim()}" line`);
    return at;
  });
  if (!(marks[0] < marks[1] && marks[1] < marks[2])) throw new Error('the P3, P4 and P5 lines are out of order');
  return body.slice(0, marks[0] + 1) + body.slice(marks[2] + 1);
}

// The fixture body: the real body (pg_proc.prosrc) with the fixture's cuts.
export function checkerFixtureBody(realBody, fx) {
  let body = realBody;
  for (const cut of fx.cuts) {
    if (cut === P3_P4) body = withoutP3P4(body);
    else if (Object.hasOwn(CUTS, cut)) body = withoutLines(body, CUTS[cut]);
    else throw new Error(`unknown cut ${cut}`);
  }
  if (body.includes('$fixture$')) throw new Error('the body contains the fixture dollar tag');
  return body;
}

const RETURNS_CLAUSE = "RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''";
const HEADER_TAIL = `)\n${RETURNS_CLAUSE}\nAS $$`;

// The argument list of one change function exactly as written in the
// migration file (the text between "CREATE FUNCTION name(" and its header
// tail). The function must be created exactly once in the file.
export function functionArgs(sqlText, signature) {
  const name = signature.slice(0, signature.indexOf('('));
  const head = `CREATE FUNCTION ${name}(`;
  const first = sqlText.indexOf(head);
  if (first < 0 || sqlText.indexOf(head, first + 1) >= 0) throw new Error(`${name}: not created exactly once in the file`);
  const start = first + head.length;
  const end = sqlText.indexOf(HEADER_TAIL, start);
  const args = end < 0 ? '' : sqlText.slice(start, end);
  if (!args || /[();$]/.test(args) || args.length > 300) throw new Error(`${name}: unexpected header`);
  return args;
}

// The regprocedure signature of a fixture (same argument types as its base).
export const fixtureSignature = (fx) => `${CHECKER_SCHEMA}.${fx.name}${fx.base.slice(fx.base.indexOf('('))}`;

// SELECT statement calling a fixture, every parameter cast to its type.
export function fixtureCallSql(fx) {
  const types = fx.base.slice(fx.base.indexOf('(') + 1, -1).split(', ');
  return `SELECT ${CHECKER_SCHEMA}.${fx.name}(${types.map((t, i) => `$${i + 1}::${t}`).join(', ')}) AS result`;
}

// The CREATE FUNCTION statement of one fixture: the real header (arguments
// as in the migration, result, language, volatility, SECURITY DEFINER,
// search_path = '') in the scratch schema.
export function checkerFixtureCreateSql(fx, realBody, args) {
  return `CREATE FUNCTION ${CHECKER_SCHEMA}.${fx.name}(${args})\n${RETURNS_CLAUSE}\nAS $fixture$${checkerFixtureBody(realBody, fx)}$fixture$`;
}

// CK-4 helpers: one extra version for the request that has just completed a
// valid website_save_draft, in the same transaction.
//   GUARDED (owner: the editor role, like save_draft; only the columns the
//   editor may insert): with every guard active, G2 refuses it (42501,
//   'Version does not match the registration.'); recorded as evidence that
//   the guards stop the extra write before the checker can see it.
//   UNGUARDED (owner: postgres, the owner of the W1 tables): disables G2 for
//   the rest of the caller's transaction (DDL is transactional; the caller's
//   transaction always ends in ROLLBACK, which re-enables it) and inserts the
//   row with the values G2 would set. The checker must then raise BWAUD at
//   the end of that INSERT.
export const CK4_ARGS = '(uuid, text, jsonb, uuid)';
export const CK4_GUARDED = Object.freeze({
  name: 'ck4_extra_version_guarded',
  owner: EDITOR,
  sql: `CREATE FUNCTION ${CHECKER_SCHEMA}.ck4_extra_version_guarded(
  p_actor_id uuid, p_doc_key text, p_content jsonb, p_request_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fixture$
BEGIN
  INSERT INTO braunwork_private.website_document_versions
    (id, doc_key, content, unconfirmed_fields, confirmed_fields, changed_fields, source, restored_from, created_by, request_id)
  VALUES (gen_random_uuid(), p_doc_key, p_content, '{}', '{}', '{}', 'draft', NULL, p_actor_id, p_request_id);
END
$fixture$`,
});
export const CK4_UNGUARDED = Object.freeze({
  name: 'ck4_extra_version_unguarded',
  owner: 'postgres',
  sql: `CREATE FUNCTION ${CHECKER_SCHEMA}.ck4_extra_version_unguarded(
  p_actor_id uuid, p_doc_key text, p_content jsonb, p_request_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fixture$
BEGIN
  ALTER TABLE braunwork_private.website_document_versions DISABLE TRIGGER g2_website_versions_guard;
  INSERT INTO braunwork_private.website_document_versions
    (id, doc_key, content, unconfirmed_fields, confirmed_fields, changed_fields, content_sha256,
     source, restored_from, created_by, request_id, created_at, created_txid)
  VALUES (gen_random_uuid(), p_doc_key, p_content, '{}', '{}', '{}',
          braunwork_private.website_content_sha256(p_content, '{}'::text[]),
          'draft', NULL, p_actor_id, p_request_id, clock_timestamp(), pg_current_xact_id());
END
$fixture$`,
});
export const CK4_GUARD_MESSAGE = 'Version does not match the registration.';

// Every W1 trigger with ENABLE ALWAYS (migration section 8, 22 lines): all
// must be 'A' after CK-4 and after the cleanup.
export const W1_TRIGGERS = Object.freeze([
  ['braunwork_private.website_requests', 'g0_website_requests_guard'],
  ['braunwork_private.website_requests', 'gt_website_truncate_guard'],
  ['braunwork_private.website_requests', 'website_operation_complete'],
  ['braunwork_private.website_documents', 'g1_website_documents_guard'],
  ['braunwork_private.website_documents', 'gt_website_truncate_guard'],
  ['braunwork_private.website_documents', 'r1_website_documents_record'],
  ['braunwork_private.website_documents', 'website_operation_complete'],
  ['braunwork_private.website_document_versions', 'g2_website_versions_guard'],
  ['braunwork_private.website_document_versions', 'gt_website_truncate_guard'],
  ['braunwork_private.website_document_versions', 'r2_website_versions_record'],
  ['braunwork_private.website_document_versions', 'website_operation_complete'],
  ['braunwork_private.website_preview_grants', 'g3_website_grants_guard'],
  ['braunwork_private.website_preview_grants', 'gt_website_truncate_guard'],
  ['braunwork_private.website_preview_grants', 'r3_website_grants_record'],
  ['braunwork_private.website_preview_grants', 'website_operation_complete'],
  ['braunwork_private.website_security_events', 'g4_website_events_guard'],
  ['braunwork_private.website_security_events', 'gt_website_truncate_guard'],
  ['public.staff_profiles', 'g5a_staff_website_guard'],
  ['public.staff_profiles', 'g5b_staff_website_identity_guard'],
  ['public.staff_profiles', 'g5d_staff_website_delete_guard'],
  ['public.staff_profiles', 'r4_staff_website_record'],
  ['public.staff_profiles', 'r5_staff_website_delete_record'],
].map((t) => Object.freeze(t)));
