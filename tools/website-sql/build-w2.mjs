// Builds the W2 migration and its rollback (page documents for the Website
// CMS) from reviewed sources, so that nothing is retyped by hand:
//
//   1. backend/sql/w1_website_cms.sql (pinned): the text of the functions W2
//      replaces is taken from it and changed only by the substitutions
//      listed below. The rollback puts the W1 text back unchanged.
//   2. tools/website-sql/w2-inputs.json (frozen since W2 was applied): the
//      rules of each page document and the seeded text as they were then
//      (taken from shared/websiteContentSpec.js and
//      src/data/sitePageContent.js on 2026-12-13).
//
// Usage:  node tools/website-sql/build-w2.mjs          (writes both files)
//         node tools/website-sql/build-w2.mjs --check  (exit 1 if a file differs)
// The unit test (node --test tools/website-sql/) runs the same check.
// This program never connects to a database.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { MIGRATION as W1 } from '../offline-db-session/mg2.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const REPO = path.resolve(HERE, '..', '..')
// W2 was applied on the shared database on 2026-12-13, so its two files are
// final. They are built from the rules and the seeded text exactly as they
// were then (w2-inputs.json, frozen), never from the live modules, which
// have moved on (see build-w3.mjs).
export const W2_INPUTS = JSON.parse(fs.readFileSync(path.join(HERE, 'w2-inputs.json'), 'utf8'))
const websitePageKeys = W2_INPUTS.pageKeys
const websitePageSpecs = W2_INPUTS.specs
const builtInPageContent = W2_INPUTS.seed
const websitePageFields = (key) => (Object.hasOwn(websitePageSpecs, key) ? Object.keys(websitePageSpecs[key].fields).sort() : null)
// The reviewed W1 migration (file and SHA-256 pin of the session tools).
export const W1_FILE = W1.file
export const W1_SHA256 = W1.sha256
export const W2_FILE = 'backend/sql/w2_website_pages.sql'
export const W2_ROLLBACK_FILE = 'backend/sql/w2_website_pages_rollback.sql'

const md5 = (text) => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

const W1_KEYS = ['contact', 'footer']
const W1_FIELDS = {
  contact: ['email', 'instagram_handle', 'location', 'phone_e164'],
  footer: ['company_name', 'service_labels'],
}
export const ALL_KEYS = [...W1_KEYS, ...websitePageKeys]
// How many documents W2 adds and how many there are afterwards, in words
// (for the comments and messages of the generated files).
const numberWord = (n) => ({ 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten' })[n] ?? String(n)
const PAGE_WORD = numberWord(websitePageKeys.length)
const ALL_WORD = numberWord(ALL_KEYS.length)
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`
const keyList = (keys) => keys.map(quote).join(', ')
const fieldsOf = (key) => W1_FIELDS[key] ?? websitePageFields(key)
const textArray = (items) => `ARRAY[${items.map(quote).join(', ')}]`

// JSON with every non-ASCII character written as \uXXXX, so the SQL file is
// plain ASCII and does not depend on the client's character set.
function asciiJson(value) {
  return JSON.stringify(value).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

// ---- The functions taken from the W1 file ----

const editorFunctions = [
  'public.website_save_draft', 'public.website_restore_version', 'public.website_discard_draft',
  'public.website_get_published', 'public.website_admin_get_document', 'public.website_list_versions',
]
const publisherFunctions = ['public.website_open_preview', 'public.website_publish']
const VALIDATOR = 'braunwork_private.website_validate_content'
const HELPER = 'braunwork_private.website_validate_fields'
export const signatures = {
  'public.website_save_draft': 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)',
  'public.website_restore_version': 'public.website_restore_version(uuid, text, uuid, integer, uuid)',
  'public.website_discard_draft': 'public.website_discard_draft(uuid, text, integer, uuid)',
  'public.website_get_published': 'public.website_get_published()',
  'public.website_admin_get_document': 'public.website_admin_get_document(uuid, text)',
  'public.website_list_versions': 'public.website_list_versions(uuid, text, integer, uuid)',
  'public.website_open_preview': 'public.website_open_preview(uuid, text, integer, uuid)',
  'public.website_publish': 'public.website_publish(uuid, text, text, uuid)',
  [VALIDATOR]: 'braunwork_private.website_validate_content(text, jsonb)',
  [HELPER]: 'braunwork_private.website_validate_fields(jsonb, jsonb)',
}
// Owner, SECURITY DEFINER and volatility of each, as W1 created them.
const attributes = {
  'public.website_save_draft': ['braunwork_website_editor', true, 'v'],
  'public.website_restore_version': ['braunwork_website_editor', true, 'v'],
  'public.website_discard_draft': ['braunwork_website_editor', true, 'v'],
  'public.website_get_published': ['braunwork_website_editor', true, 's'],
  'public.website_admin_get_document': ['braunwork_website_editor', true, 's'],
  'public.website_list_versions': ['braunwork_website_editor', true, 's'],
  'public.website_open_preview': ['braunwork_website_publisher', true, 'v'],
  'public.website_publish': ['braunwork_website_publisher', true, 'v'],
  [VALIDATOR]: ['postgres', false, 's'],
  [HELPER]: ['postgres', false, 's'],
}

// One CREATE FUNCTION statement of the W1 file: from its first line to the
// closing "$$;" line. `body` is what PostgreSQL stores as the source.
function extractFunction(lines, name) {
  const start = lines.findIndex((line) => line.startsWith(`CREATE FUNCTION ${name}(`))
  if (start < 0 || lines.findIndex((line, i) => i > start && line.startsWith(`CREATE FUNCTION ${name}(`)) >= 0) {
    throw new Error(`W1 file: expected exactly one CREATE FUNCTION ${name}`)
  }
  const open = lines.findIndex((line, i) => i >= start && line === 'AS $$')
  const end = lines.findIndex((line, i) => i > open && line === '$$;')
  if (open < 0 || end < 0 || end - start > 120) throw new Error(`W1 file: cannot find the body of ${name}`)
  if (lines.slice(start + 1, open).some((line) => line.startsWith('CREATE '))) throw new Error(`W1 file: ${name} has no AS $$ line of its own`)
  return { head: lines.slice(start, open + 1), bodyLines: lines.slice(open + 1, end) }
}
const bodyText = (bodyLines) => `\n${bodyLines.join('\n')}\n`
const statement = (fn) => [...fn.head, ...fn.bodyLines, '$$;'].join('\n')

function replaceOnce(text, from, to, what) {
  if (text.split(from).length !== 2) throw new Error(`${what}: expected exactly one occurrence of: ${from.slice(0, 70)}`)
  return text.replace(from, () => to)
}

// "CREATE FUNCTION" becomes "CREATE OR REPLACE FUNCTION": the function keeps
// its owner and its grants.
function orReplace(fn) {
  return { head: [fn.head[0].replace(/^CREATE FUNCTION /, 'CREATE OR REPLACE FUNCTION '), ...fn.head.slice(1)], bodyLines: fn.bodyLines }
}
function mapBody(fn, change) {
  return { head: fn.head, bodyLines: change(fn.bodyLines.join('\n')).split('\n') }
}

const fieldsCase = (indent) => [
  'CASE p_doc_key',
  ...ALL_KEYS.map((key) => `${indent}  WHEN ${quote(key)} THEN ${textArray(fieldsOf(key))}`),
  `${indent}  ELSE ARRAY[]::text[] END;`,
].join('\n')

// The page rules as the database reads them: per document its size limit
// and its fields, each field in the form of shared/websiteContentSpec.js.
export function pagesSpecJson() {
  return Object.fromEntries(websitePageKeys.map((key) => [key, {
    max_bytes: websitePageSpecs[key].maxBytes,
    fields: websitePageSpecs[key].fields,
  }]))
}

function buildFunctions(w1Text) {
  const lines = w1Text.split('\n')
  const w1 = Object.fromEntries([...editorFunctions, ...publisherFunctions, VALIDATOR]
    .map((name) => [name, extractFunction(lines, name)]))
  const w2 = {}
  const oldKeys = `p_doc_key NOT IN (${keyList(W1_KEYS)})`
  const newKeys = `p_doc_key NOT IN (${keyList(ALL_KEYS)})`
  for (const name of [...editorFunctions, ...publisherFunctions]) {
    if (name === 'public.website_get_published') continue
    w2[name] = mapBody(orReplace(w1[name]), (body) => replaceOnce(body, oldKeys, newKeys, name))
  }
  w2['public.website_save_draft'] = mapBody(w2['public.website_save_draft'], (body) => replaceOnce(body,
    `  v_fields := CASE p_doc_key
                WHEN 'contact' THEN ARRAY['email', 'instagram_handle', 'location', 'phone_e164']
                ELSE ARRAY['company_name', 'service_labels'] END;`,
    `  v_fields := ${fieldsCase('             ')}`, 'website_save_draft field list'))
  // Every published document, by its key (W1: exactly contact and footer).
  w2['public.website_get_published'] = {
    head: orReplace(w1['public.website_get_published']).head,
    bodyLines: [
      "  SELECT COALESCE(jsonb_object_agg(d.doc_key, v.content), '{}'::jsonb)",
      '    FROM braunwork_private.website_documents AS d',
      '    JOIN braunwork_private.website_document_versions AS v',
      '      ON v.doc_key = d.doc_key AND v.id = d.published_version_id',
    ],
  }
  const pages = asciiJson(pagesSpecJson())
  if (pages.includes("'") || pages.includes('$')) throw new Error('page rules must not contain quotes or dollar signs')
  w2[VALIDATOR] = mapBody(orReplace(w1[VALIDATOR]), (body) => {
    let next = replaceOnce(body, '  v_count integer;\n', `  v_count integer;\n  c_pages CONSTANT jsonb := '${pages}'::jsonb;\n`, 'validator constant')
    next = replaceOnce(next,
      `     OR octet_length(p_content::text) > 8192 THEN
    RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
  END IF;`,
      `     OR octet_length(p_content::text) > COALESCE((c_pages -> p_doc_key ->> 'max_bytes')::integer, 8192) THEN
    RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
  END IF;
  -- Page documents (W2): checked against their rules, field by field.
  IF c_pages ? p_doc_key THEN
    PERFORM braunwork_private.website_validate_fields(p_content, c_pages -> p_doc_key -> 'fields');
    RETURN;
  END IF;`, 'validator size check')
    return next
  })
  const w1Replace = Object.fromEntries(Object.entries(w1).map(([name, fn]) => [name, orReplace(fn)]))
  return { w1, w1Replace, w2 }
}

// The new helper: one object against its rules. Rules per field:
// ["s",min,max] one line of text, ["t",min,max] text with line breaks,
// ["b"] true/false, ["l",minItems,maxItems,min,max] list of one-line texts,
// ["o",minItems,maxItems,{fields}] list of objects, ["i"] a photo ('' or the
// ID of an uploaded photo), ["c",[words]] one of a fixed list of words.
const helperBody = `
DECLARE
  -- Control characters and the angle brackets; "t" texts may hold line feeds.
  c_bad_line  CONSTANT text := '[\\u0001-\\u001F\\u007F-\\u009F<>]';
  c_bad_multi CONSTANT text := '[\\u0001-\\u0009\\u000B-\\u001F\\u007F-\\u009F<>]';
  v_keys  text[];
  v_want  text[];
  v_key   text;
  v_rule  jsonb;
  v_value jsonb;
  v_type  text;
  v_item  jsonb;
  v_text  text;
  v_count integer;
BEGIN
  IF p_object IS NULL OR p_fields IS NULL
     OR jsonb_typeof(p_object) <> 'object' OR jsonb_typeof(p_fields) <> 'object' THEN
    RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(k ORDER BY k) INTO v_keys FROM jsonb_object_keys(p_object) AS k;
  SELECT array_agg(k ORDER BY k) INTO v_want FROM jsonb_object_keys(p_fields) AS k;
  IF v_keys IS DISTINCT FROM v_want THEN
    RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
  END IF;

  FOR v_key, v_rule IN SELECT e.key, e.value FROM jsonb_each(p_fields) AS e LOOP
    v_value := p_object -> v_key;
    v_type := v_rule ->> 0;
    IF v_type IN ('s', 't') THEN
      IF jsonb_typeof(v_value) <> 'string' THEN
        RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
      END IF;
      v_text := v_value #>> '{}';
      IF v_text <> btrim(v_text, CASE v_type WHEN 't' THEN E' \\n' ELSE ' ' END)
         OR v_text ~ (CASE v_type WHEN 't' THEN c_bad_multi ELSE c_bad_line END)
         OR char_length(v_text) NOT BETWEEN (v_rule ->> 1)::integer AND (v_rule ->> 2)::integer THEN
        RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
      END IF;
    ELSIF v_type = 'b' THEN
      IF jsonb_typeof(v_value) <> 'boolean' THEN
        RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
      END IF;
    ELSIF v_type = 'i' THEN
      -- A photo: '' (the built-in photo) or the ID of an uploaded photo.
      IF jsonb_typeof(v_value) <> 'string'
         OR (v_value #>> '{}') !~ '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$' THEN
        RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
      END IF;
    ELSIF v_type = 'c' THEN
      -- One of the listed words.
      IF jsonb_typeof(v_value) <> 'string' OR jsonb_typeof(v_rule -> 1) <> 'array'
         OR NOT (v_rule -> 1) ? (v_value #>> '{}') THEN
        RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
      END IF;
    ELSIF v_type IN ('l', 'o') THEN
      IF jsonb_typeof(v_value) <> 'array' THEN
        RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
      END IF;
      v_count := jsonb_array_length(v_value);
      IF v_count NOT BETWEEN (v_rule ->> 1)::integer AND (v_rule ->> 2)::integer THEN
        RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
      END IF;
      FOR v_item IN SELECT e FROM jsonb_array_elements(v_value) AS e LOOP
        IF v_type = 'o' THEN
          PERFORM braunwork_private.website_validate_fields(v_item, v_rule -> 3);
        ELSE
          IF jsonb_typeof(v_item) <> 'string' THEN
            RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
          END IF;
          v_text := v_item #>> '{}';
          IF v_text <> btrim(v_text, ' ') OR v_text ~ c_bad_line
             OR char_length(v_text) NOT BETWEEN (v_rule ->> 3)::integer AND (v_rule ->> 4)::integer THEN
            RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
          END IF;
        END IF;
      END LOOP;
    ELSE
      RAISE EXCEPTION 'Invalid content.' USING ERRCODE = '22023';
    END IF;
  END LOOP;
END
`
const helperStatement = `CREATE FUNCTION ${HELPER}(p_object jsonb, p_fields jsonb)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$${helperBody}$$;`

// ---- Shared SQL pieces ----

const tables = ['website_requests', 'website_document_versions', 'website_preview_grants', 'website_documents', 'website_security_events']
const triggersOf = {
  website_requests: ['g0_website_requests_guard', 'gt_website_truncate_guard', 'website_operation_complete'],
  website_documents: ['g1_website_documents_guard', 'gt_website_truncate_guard', 'r1_website_documents_record', 'website_operation_complete'],
  website_document_versions: ['g2_website_versions_guard', 'gt_website_truncate_guard', 'r2_website_versions_record', 'website_operation_complete'],
  website_preview_grants: ['g3_website_grants_guard', 'gt_website_truncate_guard', 'r3_website_grants_record', 'website_operation_complete'],
  website_security_events: ['g4_website_events_guard', 'gt_website_truncate_guard'],
}
const docKeyConstraint = {
  website_requests: ['website_requests_doc_key_check', true],
  website_document_versions: ['website_versions_doc_key_check', false],
  website_preview_grants: ['website_grants_doc_key_check', false],
  website_documents: ['website_documents_doc_key_check', false],
  website_security_events: ['website_events_doc_key_check', true],
}

function constraintSql(keys) {
  const fieldCase = `(CASE doc_key\n${keys.map((key) => `           WHEN ${quote(key)} THEN ${textArray(fieldsOf(key))}`).join('\n')}\n           ELSE ARRAY[]::text[] END)`
  const w1Case = `(CASE doc_key WHEN 'contact'
                                 THEN ARRAY['email', 'instagram_handle', 'location', 'phone_e164']
                                 ELSE ARRAY['company_name', 'service_labels'] END)`
  const use = keys.length === 2 ? w1Case : fieldCase
  const out = []
  for (const table of tables) {
    const [name, nullable] = docKeyConstraint[table]
    out.push(`ALTER TABLE braunwork_private.${table}
  DROP CONSTRAINT ${name},
  ADD CONSTRAINT ${name} CHECK (${nullable ? 'doc_key IS NULL OR ' : ''}doc_key IN (${keyList(keys)}));`)
  }
  out.push(`ALTER TABLE braunwork_private.website_document_versions
  DROP CONSTRAINT website_versions_fields_check,
  ADD CONSTRAINT website_versions_fields_check CHECK (
        unconfirmed_fields <@ ${use}
    AND confirmed_fields   <@ ${use}
    AND changed_fields     <@ ${use});`)
  return out.join('\n\n')
}

const disableTriggers = (list) => list.map((table) => `ALTER TABLE braunwork_private.${table} DISABLE TRIGGER USER;`).join('\n')
const enableTriggers = (list) => list.flatMap((table) => triggersOf[table]
  .map((trigger) => `ALTER TABLE braunwork_private.${table.padEnd(25)} ENABLE ALWAYS TRIGGER ${trigger};`)).join('\n')

// A fingerprint of everything W2 must not change: every stored row of the
// Contact and Footer documents (and rows without a document, such as staff
// access records), and owner plus grants of the functions it replaces.
const fingerprintSql = (setting) => `DO $fingerprint$
DECLARE
  v_rows text;
  v_acl  text;
BEGIN
  SELECT pg_catalog.md5(pg_catalog.concat_ws('|',
    (SELECT pg_catalog.md5(COALESCE(pg_catalog.string_agg(t::text, E'\\n' ORDER BY t.request_id), ''))
       FROM braunwork_private.website_requests AS t WHERE t.doc_key IS NULL OR t.doc_key IN (${keyList(W1_KEYS)})),
    (SELECT pg_catalog.md5(COALESCE(pg_catalog.string_agg(t::text, E'\\n' ORDER BY t.id), ''))
       FROM braunwork_private.website_document_versions AS t WHERE t.doc_key IN (${keyList(W1_KEYS)})),
    (SELECT pg_catalog.md5(COALESCE(pg_catalog.string_agg(t::text, E'\\n' ORDER BY t.id), ''))
       FROM braunwork_private.website_preview_grants AS t WHERE t.doc_key IN (${keyList(W1_KEYS)})),
    (SELECT pg_catalog.md5(COALESCE(pg_catalog.string_agg(t::text, E'\\n' ORDER BY t.doc_key), ''))
       FROM braunwork_private.website_documents AS t WHERE t.doc_key IN (${keyList(W1_KEYS)})),
    (SELECT pg_catalog.md5(COALESCE(pg_catalog.string_agg(t::text, E'\\n' ORDER BY t.id), ''))
       FROM braunwork_private.website_security_events AS t WHERE t.doc_key IS NULL OR t.doc_key IN (${keyList(W1_KEYS)}))))
  INTO v_rows;
  SELECT pg_catalog.md5(pg_catalog.string_agg(
           pg_catalog.format('%s|%s|%s', p.oid::pg_catalog.regprocedure, p.proowner::pg_catalog.regrole, p.proacl), E'\\n'
           ORDER BY p.oid::pg_catalog.regprocedure::text))
  INTO v_acl
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE (n.nspname = 'public' AND (p.proname LIKE 'website\\_%' OR p.proname = 'admin_set_staff_website_access'))
     OR (n.nspname = 'braunwork_private' AND (p.proname LIKE 'website\\_%' OR p.proname LIKE 'staff\\_website\\_%')
         AND p.proname <> 'website_validate_fields');
  IF pg_catalog.current_setting('${setting}_rows', true) IS NULL OR pg_catalog.current_setting('${setting}_rows', true) = '' THEN
    PERFORM pg_catalog.set_config('${setting}_rows', v_rows, true);
    PERFORM pg_catalog.set_config('${setting}_acl', v_acl, true);
  ELSE
    IF v_rows IS DISTINCT FROM pg_catalog.current_setting('${setting}_rows') THEN
      RAISE EXCEPTION 'Stored Contact, Footer or staff-access rows changed; aborting.';
    END IF;
    IF v_acl IS DISTINCT FROM pg_catalog.current_setting('${setting}_acl') THEN
      RAISE EXCEPTION 'Owner or grants of a website function changed; aborting.';
    END IF;
  END IF;
END
$fingerprint$;`

const tempAccessStart = (prefix) => `DO $temp_access$
DECLARE
  v_me     oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_role   text;
  v_oid    oid;
  v_before text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['braunwork_website_editor', 'braunwork_website_publisher'] LOOP
    v_oid := v_role::pg_catalog.regrole;
    SELECT COALESCE(pg_catalog.string_agg(
             pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
             ',' ORDER BY m.grantor), '')
    INTO v_before
    FROM pg_catalog.pg_auth_members AS m
    WHERE m.roleid = v_oid AND m.member = v_me;
    PERFORM pg_catalog.set_config('${prefix}_before_' || v_role, v_before, true);

    IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
               WHERE m.roleid = v_oid AND m.member = v_me AND m.grantor = v_me) THEN
      RAISE EXCEPTION 'A membership in % granted by % already exists; not modifying it.', v_role, current_user;
    END IF;

    IF pg_catalog.pg_has_role(current_user, v_role, 'SET') THEN
      PERFORM pg_catalog.set_config('${prefix}_revoke_member_' || v_role, 'off', true);
    ELSE
      EXECUTE pg_catalog.format('GRANT %I TO %I WITH INHERIT FALSE, SET TRUE', v_role, current_user);
      PERFORM pg_catalog.set_config('${prefix}_revoke_member_' || v_role, 'on', true);
    END IF;

    -- Replacing a function needs CREATE on its schema, like creating one.
    IF pg_catalog.has_schema_privilege(v_role, 'public', 'CREATE') THEN
      PERFORM pg_catalog.set_config('${prefix}_revoke_create_' || v_role, 'off', true);
    ELSE
      EXECUTE pg_catalog.format('GRANT CREATE ON SCHEMA public TO %I', v_role);
      PERFORM pg_catalog.set_config('${prefix}_revoke_create_' || v_role, 'on', true);
    END IF;
  END LOOP;
END
$temp_access$;`

const tempAccessEnd = (prefix) => `DO $temp_access_end$
DECLARE
  v_me    oid := (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user);
  v_role  text;
  v_after text;
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Role was not reset to postgres.';
  END IF;
  FOREACH v_role IN ARRAY ARRAY['braunwork_website_editor', 'braunwork_website_publisher'] LOOP
    IF pg_catalog.current_setting('${prefix}_revoke_create_' || v_role) = 'on' THEN
      EXECUTE pg_catalog.format('REVOKE CREATE ON SCHEMA public FROM %I', v_role);
    END IF;
    IF pg_catalog.current_setting('${prefix}_revoke_member_' || v_role) = 'on' THEN
      EXECUTE pg_catalog.format('REVOKE %I FROM %I GRANTED BY %I', v_role, current_user, current_user);
    END IF;

    SELECT COALESCE(pg_catalog.string_agg(
             pg_catalog.format('%s:%s:%s:%s', m.grantor, m.admin_option, m.inherit_option, m.set_option),
             ',' ORDER BY m.grantor), '')
    INTO v_after
    FROM pg_catalog.pg_auth_members AS m
    WHERE m.roleid = v_role::pg_catalog.regrole AND m.member = v_me;

    IF v_after IS DISTINCT FROM pg_catalog.current_setting('${prefix}_before_' || v_role) THEN
      RAISE EXCEPTION 'Membership of % in % changed (before [%], after [%]); aborting.',
        current_user, v_role, pg_catalog.current_setting('${prefix}_before_' || v_role), v_after;
    END IF;
    IF pg_catalog.has_schema_privilege(v_role, 'public', 'CREATE') THEN
      RAISE EXCEPTION '% can still create objects in schema public; aborting.', v_role;
    END IF;
  END LOOP;
END
$temp_access_end$;`

// "sig|owner|definer|volatility|md5 of the stored source" rows for a check.
const functionRows = (names, bodies) => names.map((name) => {
  const [owner, definer, vol] = attributes[name]
  return `      (${quote(signatures[name])}, ${quote(owner)}, ${definer}, ${quote(vol)}, ${quote(md5(bodies[name]))})`
}).join(',\n')

const functionCheck = (label, names, bodies) => `  FOR v_item IN
    SELECT e.sig, e.owner, e.definer, e.vol, e.src, pg_catalog.to_regprocedure(e.sig) AS proc
    FROM (VALUES
${functionRows(names, bodies)}
    ) AS e(sig, owner, definer, vol, src)
  LOOP
    IF v_item.proc IS NULL THEN
      v_problems := v_problems || ('function missing: ' || v_item.sig);
    ELSIF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc AS p
      WHERE p.oid = v_item.proc
        AND p.proowner = v_item.owner::pg_catalog.regrole
        AND p.prosecdef = v_item.definer
        AND p.provolatile = v_item.vol::"char"
        AND p.proconfig = ARRAY['search_path=""']::text[]) THEN
      v_problems := v_problems || ('function attributes differ: ' || v_item.sig);
    ELSIF (SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\\r', '')) FROM pg_catalog.pg_proc AS p WHERE p.oid = v_item.proc)
          <> v_item.src THEN
      v_problems := v_problems || ('function text is not the ${label} text: ' || v_item.sig);
    END IF;
  END LOOP;`

const triggerCheck = `  -- Triggers: the 22 website triggers, all ENABLE ALWAYS, and nothing else.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_trigger AS t
  WHERE NOT t.tgisinternal AND t.tgenabled = 'A'
    AND t.tgrelid IN ('braunwork_private.website_requests'::pg_catalog.regclass,
                      'braunwork_private.website_documents'::pg_catalog.regclass,
                      'braunwork_private.website_document_versions'::pg_catalog.regclass,
                      'braunwork_private.website_preview_grants'::pg_catalog.regclass,
                      'braunwork_private.website_security_events'::pg_catalog.regclass,
                      'public.staff_profiles'::pg_catalog.regclass)
    AND t.tgname IN ('g0_website_requests_guard', 'gt_website_truncate_guard', 'website_operation_complete',
                     'g1_website_documents_guard', 'r1_website_documents_record',
                     'g2_website_versions_guard', 'r2_website_versions_record',
                     'g3_website_grants_guard', 'r3_website_grants_record',
                     'g4_website_events_guard',
                     'g5a_staff_website_guard', 'g5b_staff_website_identity_guard',
                     'g5d_staff_website_delete_guard', 'r4_staff_website_record',
                     'r5_staff_website_delete_record');
  IF v_n <> 22 THEN
    v_problems := v_problems || ('expected 22 ENABLE ALWAYS website triggers, found ' || v_n);
  END IF;
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_trigger AS t
  WHERE NOT t.tgisinternal
    AND t.tgrelid IN ('braunwork_private.website_requests'::pg_catalog.regclass,
                      'braunwork_private.website_documents'::pg_catalog.regclass,
                      'braunwork_private.website_document_versions'::pg_catalog.regclass,
                      'braunwork_private.website_preview_grants'::pg_catalog.regclass,
                      'braunwork_private.website_security_events'::pg_catalog.regclass);
  IF v_n <> 17 THEN
    v_problems := v_problems || ('unexpected trigger count on the website tables: ' || v_n);
  END IF;`

const tableCheck = `  -- Tables: owner postgres, RLS enabled and forced, no grant to an API role.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'braunwork_private'
    AND c.relname IN (${keyList(tables)})
    AND c.relkind = 'r' AND c.relowner = (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'postgres')
    AND c.relrowsecurity AND c.relforcerowsecurity;
  IF v_n <> 5 THEN
    v_problems := v_problems || 'website tables: owner/RLS not as designed'::text;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) AS acl
    WHERE n.nspname = 'braunwork_private' AND c.relname LIKE 'website\\_%' AND c.relkind = 'r'
      AND (acl.grantee = 0 OR acl.grantee IN (SELECT r.oid FROM pg_catalog.pg_roles AS r
                                              WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'authenticator')))) THEN
    v_problems := v_problems || 'a website table is granted to PUBLIC or an API role'::text;
  END IF;`

const roleCheck = `  -- Nobody can act as an owner role, and the owner roles are members of nothing.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.roleid IN (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname LIKE 'braunwork\\_website\\_%')
               AND (m.inherit_option OR m.set_option)) THEN
    v_problems := v_problems || 'some role can inherit or SET ROLE to an owner role'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m
             WHERE m.member IN (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname LIKE 'braunwork\\_website\\_%')) THEN
    v_problems := v_problems || 'an owner role is a member of another role'::text;
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_roles AS r WHERE r.rolname LIKE 'braunwork\\_website\\_%'
        AND NOT r.rolsuper AND NOT r.rolcanlogin AND NOT r.rolinherit AND NOT r.rolbypassrls
        AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolreplication) <> 3 THEN
    v_problems := v_problems || 'owner roles missing or with wrong attributes'::text;
  END IF;
  IF (SELECT r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'postgres') IS NOT TRUE THEN
    v_problems := v_problems || 'role postgres lacks BYPASSRLS'::text;
  END IF;`

// ---- The migration ----

function buildMigration(fns) {
  const w1Bodies = Object.fromEntries(Object.entries(fns.w1).map(([name, fn]) => [name, bodyText(fn.bodyLines)]))
  const w2Bodies = { ...Object.fromEntries(Object.entries(fns.w2).map(([name, fn]) => [name, bodyText(fn.bodyLines)])), [HELPER]: helperBody }
  const replaced = [...editorFunctions, ...publisherFunctions, VALIDATOR]
  const seedDeclare = websitePageKeys.map((key) => `  v_${key} uuid := gen_random_uuid();
  c_${key} jsonb := '${asciiJson(builtInPageContent[key]).replaceAll("'", "''")}'::jsonb;
  u_${key} text[] := ${textArray(fieldsOf(key))};`).join('\n')
  const seedValidate = websitePageKeys.map((key) => `  PERFORM braunwork_private.website_validate_content(${quote(key)}, c_${key});`).join('\n')
  const seedVersions = websitePageKeys.map((key) => `    (v_${key}, ${quote(key)}, c_${key}, u_${key}, '{}', '{}',
     braunwork_private.website_content_sha256(c_${key}, u_${key}), 'seed', NULL, NULL, NULL, clock_timestamp(), NULL)`).join(',\n')
  const seedDocuments = websitePageKeys.map((key) => `    (${quote(key)}, v_${key}, 0, v_${key}, 0)`).join(',\n')
  const seedEvents = [
    ...websitePageKeys.map((key) => `    (clock_timestamp(), pg_current_xact_id(), 'seed', 'version', v_${key}::text, ${quote(key)}, v_${key}, '{}'::jsonb,
     current_user, session_user, current_setting('role'))`),
    ...websitePageKeys.map((key) => `    (clock_timestamp(), pg_current_xact_id(), 'seed', 'document', ${quote(key)}, ${quote(key)}, v_${key}, '{}'::jsonb,
     current_user, session_user, current_setting('role'))`),
  ].join(',\n')
  const seedTables = ['website_document_versions', 'website_documents', 'website_security_events']

  return `-- =====================================================================
-- PROPOSED / NOT APPROVED for the shared database.
-- Do not run this file against the shared database until the project
-- owner has approved it. Generated by tools/website-sql/build-w2.mjs; do
-- not edit by hand (change the generator or its sources and rebuild).
--
-- W2: page documents for the Website CMS. Adds ${PAGE_WORD} documents (${websitePageKeys.join(', ')})
-- to the W1 engine (backend/sql/w1_website_cms.sql, which must
-- be applied first). Drafts, previews, publishing, history, permissions,
-- guards and audit records work for them exactly as for Contact and Footer.
--
-- What changes:
--   1. The CHECK constraints that list the allowed documents (5 tables) and
--      the allowed field names (versions) now include the ${PAGE_WORD} documents.
--   2. braunwork_private.website_validate_content: Contact and Footer rules
--      unchanged; the ${PAGE_WORD} documents are checked against embedded rules by
--      the new helper braunwork_private.website_validate_fields.
--   3. Seven API functions: only the list of allowed documents (and, in
--      website_save_draft, the list of field names) is longer. Their text
--      is the W1 text with exactly that substitution. Owners and grants are
--      kept (CREATE OR REPLACE, acting as the owner role through a
--      temporary membership that is removed again in this transaction).
--   4. public.website_get_published returns every published document by
--      its key (W1: exactly contact and footer).
--   5. Seed: the ${PAGE_WORD} documents with the text the website ships with, as
--      published version and draft (revision 0, generation 0), with seed
--      audit records, exactly like the W1 seed. The guard triggers of the
--      three seeded tables are switched off for the seed only and switched
--      back to ENABLE ALWAYS before the post-checks (W1 seeded before its
--      triggers existed). The table locks taken by these statements keep
--      every other session out until COMMIT.
--
-- What does not change: stored Contact and Footer rows, staff access,
-- roles, memberships, table grants, policies, triggers, the other
-- functions. The post-checks compare fingerprints taken before the change.
--
-- Run as postgres, in ONE psql session, with -v ON_ERROR_STOP=1, never
-- through \`supabase db push\`. Dry run: replace the final COMMIT with
-- ROLLBACK. Rollback: backend/sql/w2_website_pages_rollback.sql (deletes
-- the ${PAGE_WORD} documents with their history).
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- =====================================================================
-- 0. PREFLIGHT (read-only). Any problem aborts first.
-- =====================================================================
DO $preflight$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_n        integer;
  v_item     record;
BEGIN
  IF pg_catalog.current_setting('server_version_num')::integer < 160000 THEN
    RAISE EXCEPTION 'PostgreSQL 16 or newer is required.';
  END IF;
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'must run as postgres'::text;
  END IF;
  IF pg_catalog.to_regclass('braunwork_private.website_documents') IS NULL
     OR pg_catalog.to_regclass('braunwork_private.website_document_versions') IS NULL
     OR pg_catalog.to_regclass('braunwork_private.website_requests') IS NULL
     OR pg_catalog.to_regclass('braunwork_private.website_preview_grants') IS NULL
     OR pg_catalog.to_regclass('braunwork_private.website_security_events') IS NULL THEN
    RAISE EXCEPTION 'W2 preflight failed: W1 is not applied (website tables missing).';
  END IF;
  IF pg_catalog.to_regprocedure(${quote(signatures[HELPER])}) IS NOT NULL THEN
    v_problems := v_problems || 'W2 is already applied (website_validate_fields exists)'::text;
  END IF;
  IF (SELECT pg_catalog.array_agg(d.doc_key ORDER BY d.doc_key) FROM braunwork_private.website_documents AS d)
     IS DISTINCT FROM ARRAY[${keyList(W1_KEYS)}]::text[] THEN
    v_problems := v_problems || 'website_documents does not hold exactly contact and footer'::text;
  END IF;
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint AS c
  WHERE c.contype = 'c' AND c.connamespace = 'braunwork_private'::pg_catalog.regnamespace
    AND c.conname IN (${keyList([...tables.map((table) => docKeyConstraint[table][0]), 'website_versions_fields_check'])});
  IF v_n <> 6 THEN
    v_problems := v_problems || ('expected the 6 document-list constraints, found ' || v_n);
  END IF;

  -- The functions W2 replaces must be exactly the reviewed W1 functions.
${functionCheck('reviewed W1', replaced, w1Bodies)}

  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W2 preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$preflight$;

-- Fingerprints of what must not change (compared again in the post-checks).
${fingerprintSql('braunwork.w2')}

-- =====================================================================
-- 1. Allowed documents and field names (CHECK constraints)
-- =====================================================================
${constraintSql(ALL_KEYS)}

-- =====================================================================
-- 2. Content rules: new helper, then the validator (owned by postgres)
-- =====================================================================
${helperStatement}

REVOKE ALL ON FUNCTION ${signatures[HELPER]} FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ${signatures[HELPER]} TO braunwork_website_editor;

${statement(fns.w2[VALIDATOR])}

-- =====================================================================
-- 3. Seed the ${PAGE_WORD} documents. The guard triggers of these three tables are
--    off for the seed only (the locks keep other sessions out) and are
--    switched back to ENABLE ALWAYS right after it.
-- =====================================================================
${disableTriggers(seedTables)}

DO $seed$
DECLARE
${seedDeclare}
BEGIN
${seedValidate}

  INSERT INTO braunwork_private.website_document_versions
    (id, doc_key, content, unconfirmed_fields, confirmed_fields, changed_fields,
     content_sha256, source, restored_from, created_by, request_id, created_at, created_txid)
  VALUES
${seedVersions};

  INSERT INTO braunwork_private.website_documents
    (doc_key, draft_version_id, draft_revision, published_version_id, published_generation)
  VALUES
${seedDocuments};

  INSERT INTO braunwork_private.website_security_events
    (occurred_at, txid, action, subject_table, subject_id, doc_key, version_id, details,
     db_current_user, db_session_user, db_role_setting)
  VALUES
${seedEvents};
END
$seed$;

${enableTriggers(seedTables)}

-- =====================================================================
-- 4. API functions: the W1 text with the longer document list. Replaced
--    while acting as their owner role (temporary SET-only membership and
--    temporary CREATE on schema public, both removed again below).
-- =====================================================================
${tempAccessStart('braunwork.w2')}

SET LOCAL ROLE braunwork_website_editor;

${editorFunctions.map((name) => statement(fns.w2[name])).join('\n\n')}

RESET ROLE;

SET LOCAL ROLE braunwork_website_publisher;

${publisherFunctions.map((name) => statement(fns.w2[name])).join('\n\n')}

RESET ROLE;

${tempAccessEnd('braunwork.w2')}

-- =====================================================================
-- 5. POST-CHECKS (before COMMIT). Any mismatch aborts the transaction.
-- =====================================================================
${fingerprintSql('braunwork.w2')}

DO $postcheck$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_n        integer;
  v_item     record;
  v_doc      record;
  v_failed   boolean;
BEGIN
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'not running as postgres at the end'::text;
  END IF;
${roleCheck}
${tableCheck}
${triggerCheck}

  -- Functions: owner, SECURITY DEFINER flag, volatility, search_path, text.
${functionCheck('generated W2', [...replaced, HELPER], w2Bodies)}
  IF pg_catalog.has_function_privilege('public', ${quote(signatures[HELPER])}, 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', ${quote(signatures[HELPER])}, 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', ${quote(signatures[HELPER])}, 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', ${quote(signatures[HELPER])}, 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('braunwork_website_editor', ${quote(signatures[HELPER])}, 'EXECUTE') THEN
    v_problems := v_problems || 'website_validate_fields EXECUTE grants not as designed'::text;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND (p.proname LIKE 'website\\_%' OR p.proname = 'admin_set_staff_website_access')
      AND (pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
           OR pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
           OR pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
           OR NOT pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE'))) THEN
    v_problems := v_problems || 'website API function EXECUTE grants not as designed'::text;
  END IF;

  -- Documents: the two W1 documents plus the ${PAGE_WORD} new ones, each new one at
  -- revision 0 / generation 0 with draft = published = its seed version.
  IF (SELECT pg_catalog.array_agg(d.doc_key ORDER BY d.doc_key) FROM braunwork_private.website_documents AS d)
     IS DISTINCT FROM (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.unnest(ARRAY[${keyList(ALL_KEYS)}]::text[]) AS k) THEN
    v_problems := v_problems || 'website_documents does not hold exactly the ${ALL_WORD} documents'::text;
  END IF;
  SELECT count(*) INTO v_n
  FROM braunwork_private.website_documents AS d
  JOIN braunwork_private.website_document_versions AS v ON v.doc_key = d.doc_key AND v.id = d.draft_version_id
  WHERE d.doc_key IN (${keyList(websitePageKeys)})
    AND d.draft_revision = 0 AND d.published_generation = 0 AND d.draft_version_id = d.published_version_id
    AND v.source = 'seed'
    AND v.content_sha256 = braunwork_private.website_content_sha256(v.content, v.unconfirmed_fields);
  IF v_n <> ${websitePageKeys.length} THEN
    v_problems := v_problems || 'seeded page documents not as designed'::text;
  END IF;
  IF (SELECT count(*) FROM braunwork_private.website_document_versions AS v WHERE v.doc_key IN (${keyList(websitePageKeys)})) <> ${websitePageKeys.length}
     OR (SELECT count(*) FROM braunwork_private.website_security_events AS e
         WHERE e.doc_key IN (${keyList(websitePageKeys)}) AND e.action = 'seed') <> ${websitePageKeys.length * 2}
     OR (SELECT count(*) FROM braunwork_private.website_security_events AS e WHERE e.doc_key IN (${keyList(websitePageKeys)})) <> ${websitePageKeys.length * 2} THEN
    v_problems := v_problems || 'seed versions or seed audit records not as designed'::text;
  END IF;

  -- Every stored document passes the rules; the public read returns all ${ALL_WORD}.
  FOR v_doc IN
    SELECT d.doc_key, v.content
    FROM braunwork_private.website_documents AS d
    JOIN braunwork_private.website_document_versions AS v ON v.doc_key = d.doc_key AND v.id = d.published_version_id
  LOOP
    BEGIN
      PERFORM braunwork_private.website_validate_content(v_doc.doc_key, v_doc.content);
    EXCEPTION WHEN OTHERS THEN
      v_problems := v_problems || ('published content fails the rules: ' || v_doc.doc_key);
    END;
  END LOOP;
  IF (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.jsonb_object_keys(public.website_get_published()) AS k)
     IS DISTINCT FROM (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.unnest(ARRAY[${keyList(ALL_KEYS)}]::text[]) AS k) THEN
    v_problems := v_problems || 'website_get_published does not return the ${ALL_WORD} documents'::text;
  END IF;

  -- The rules refuse what they must refuse.
  FOR v_doc IN
    SELECT * FROM (VALUES
      ('unknown document', 'blog', '{}'::jsonb),
      ('empty page', 'home', '{}'::jsonb),
      ('markup in a page text', 'process',
        pg_catalog.jsonb_set((SELECT v.content FROM braunwork_private.website_documents AS d
                              JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
                              WHERE d.doc_key = 'process'), '{heading}', '"<b>x</b>"'::jsonb)),
      ('extra field in a page', 'process',
        (SELECT v.content FROM braunwork_private.website_documents AS d
         JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
         WHERE d.doc_key = 'process') || '{"extra": "x"}'::jsonb),
      ('page content under the Contact key', 'contact',
        (SELECT v.content FROM braunwork_private.website_documents AS d
         JOIN braunwork_private.website_document_versions AS v ON v.id = d.published_version_id
         WHERE d.doc_key = 'process'))
    ) AS t(label, doc_key, content)
  LOOP
    v_failed := false;
    BEGIN
      PERFORM braunwork_private.website_validate_content(v_doc.doc_key, v_doc.content);
    EXCEPTION WHEN invalid_parameter_value THEN
      v_failed := true;
    END;
    IF NOT v_failed THEN
      v_problems := v_problems || ('the rules accepted: ' || v_doc.label);
    END IF;
  END LOOP;

  -- Constraints: all six name the new documents.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint AS c
  WHERE c.contype = 'c' AND c.connamespace = 'braunwork_private'::pg_catalog.regnamespace
    AND c.conname IN (${keyList([...tables.map((table) => docKeyConstraint[table][0]), 'website_versions_fields_check'])})
    AND c.convalidated
    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%reviews%' AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%footer%';
  IF v_n <> 6 THEN
    v_problems := v_problems || ('expected 6 widened constraints, found ' || v_n);
  END IF;

  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W2 post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
`
}

// ---- The rollback ----

function buildRollback(fns) {
  const w1Bodies = Object.fromEntries(Object.entries(fns.w1).map(([name, fn]) => [name, bodyText(fn.bodyLines)]))
  const w2Bodies = { ...Object.fromEntries(Object.entries(fns.w2).map(([name, fn]) => [name, bodyText(fn.bodyLines)])), [HELPER]: helperBody }
  const replaced = [...editorFunctions, ...publisherFunctions, VALIDATOR]
  const pages = keyList(websitePageKeys)
  return `-- =====================================================================
-- PROPOSED / NOT APPROVED for the shared database.
-- Rollback of backend/sql/w2_website_pages.sql. Generated by
-- tools/website-sql/build-w2.mjs; do not edit by hand.
--
-- Puts the database back to the W1 state: DELETES the ${PAGE_WORD} page documents
-- (${websitePageKeys.join(', ')}) with their versions, previews, requests and
-- audit records, restores the W1 constraints and the W1 text of the
-- functions W2 replaced, and drops the helper website_validate_fields.
-- Contact and Footer rows, staff access, roles, grants, policies and
-- triggers are not changed (fingerprints are compared).
--
-- Switch the backend's page sections off first: after this rollback the
-- website shows its built-in page text again (it does that by itself).
-- Roll W2 back before rolling W1 back.
--
-- Run as postgres, in ONE psql session, with -v ON_ERROR_STOP=1. Dry run:
-- replace the final COMMIT with ROLLBACK.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- =====================================================================
-- 0. PREFLIGHT (read-only)
-- =====================================================================
DO $preflight$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_n        integer;
  v_item     record;
BEGIN
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'must run as postgres'::text;
  END IF;
  IF pg_catalog.to_regclass('braunwork_private.website_documents') IS NULL
     OR pg_catalog.to_regprocedure(${quote(signatures[HELPER])}) IS NULL THEN
    RAISE EXCEPTION 'W2 rollback preflight failed: W2 is not applied.';
  END IF;
  -- Only the generated W2 functions are replaced.
${functionCheck('generated W2', [...replaced, HELPER], w2Bodies)}
  v_n := 0;
${roleCheck}
${tableCheck}
${triggerCheck}
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W2 rollback preflight failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
  RAISE NOTICE 'W2 rollback deletes % page versions, % requests, % previews, % audit records.',
    (SELECT count(*) FROM braunwork_private.website_document_versions AS t WHERE t.doc_key IN (${pages})),
    (SELECT count(*) FROM braunwork_private.website_requests AS t WHERE t.doc_key IN (${pages})),
    (SELECT count(*) FROM braunwork_private.website_preview_grants AS t WHERE t.doc_key IN (${pages})),
    (SELECT count(*) FROM braunwork_private.website_security_events AS t WHERE t.doc_key IN (${pages}));
END
$preflight$;

${fingerprintSql('braunwork.w2rb')}

-- =====================================================================
-- 1. Delete the ${PAGE_WORD} documents and everything stored for them. The guard
--    triggers are off for these statements only (the locks keep other
--    sessions out) and are switched back to ENABLE ALWAYS right after.
-- =====================================================================
${disableTriggers(tables)}

DELETE FROM braunwork_private.website_documents         WHERE doc_key IN (${pages});
DELETE FROM braunwork_private.website_preview_grants    WHERE doc_key IN (${pages});
DELETE FROM braunwork_private.website_document_versions WHERE doc_key IN (${pages});
DELETE FROM braunwork_private.website_security_events   WHERE doc_key IN (${pages});
DELETE FROM braunwork_private.website_requests          WHERE doc_key IN (${pages});

${enableTriggers(tables)}

-- =====================================================================
-- 2. The W1 constraints
-- =====================================================================
${constraintSql(W1_KEYS)}

-- =====================================================================
-- 3. The W1 validator, then drop the helper
-- =====================================================================
${statement(fns.w1Replace[VALIDATOR])}

DROP FUNCTION ${signatures[HELPER]};

-- =====================================================================
-- 4. The W1 text of the API functions, acting as their owner role
-- =====================================================================
${tempAccessStart('braunwork.w2rb')}

SET LOCAL ROLE braunwork_website_editor;

${editorFunctions.map((name) => statement(fns.w1Replace[name])).join('\n\n')}

RESET ROLE;

SET LOCAL ROLE braunwork_website_publisher;

${publisherFunctions.map((name) => statement(fns.w1Replace[name])).join('\n\n')}

RESET ROLE;

${tempAccessEnd('braunwork.w2rb')}

-- =====================================================================
-- 5. POST-CHECKS (before COMMIT)
-- =====================================================================
${fingerprintSql('braunwork.w2rb')}

DO $postcheck$
DECLARE
  v_problems text[] := ARRAY[]::text[];
  v_n        integer;
  v_item     record;
BEGIN
  IF current_user <> 'postgres' THEN
    v_problems := v_problems || 'not running as postgres at the end'::text;
  END IF;
${roleCheck}
${tableCheck}
${triggerCheck}
${functionCheck('reviewed W1', replaced, w1Bodies)}
  IF pg_catalog.to_regprocedure(${quote(signatures[HELPER])}) IS NOT NULL THEN
    v_problems := v_problems || 'website_validate_fields still exists'::text;
  END IF;
  IF (SELECT pg_catalog.array_agg(d.doc_key ORDER BY d.doc_key) FROM braunwork_private.website_documents AS d)
     IS DISTINCT FROM ARRAY[${keyList(W1_KEYS)}]::text[] THEN
    v_problems := v_problems || 'website_documents does not hold exactly contact and footer'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM braunwork_private.website_document_versions AS t WHERE t.doc_key NOT IN (${keyList(W1_KEYS)}))
     OR EXISTS (SELECT 1 FROM braunwork_private.website_preview_grants AS t WHERE t.doc_key NOT IN (${keyList(W1_KEYS)}))
     OR EXISTS (SELECT 1 FROM braunwork_private.website_requests AS t WHERE t.doc_key NOT IN (${keyList(W1_KEYS)}))
     OR EXISTS (SELECT 1 FROM braunwork_private.website_security_events AS t WHERE t.doc_key NOT IN (${keyList(W1_KEYS)})) THEN
    v_problems := v_problems || 'page rows are left'::text;
  END IF;
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint AS c
  WHERE c.contype = 'c' AND c.connamespace = 'braunwork_private'::pg_catalog.regnamespace
    AND c.conname IN (${keyList([...tables.map((table) => docKeyConstraint[table][0]), 'website_versions_fields_check'])})
    AND c.convalidated
    AND pg_catalog.pg_get_constraintdef(c.oid) NOT LIKE '%reviews%' AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%contact%';
  IF v_n <> 6 THEN
    v_problems := v_problems || ('expected the 6 W1 constraints, found ' || v_n);
  END IF;
  IF (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.jsonb_object_keys(public.website_get_published()) AS k)
     IS DISTINCT FROM ARRAY[${keyList(W1_KEYS)}]::text[] THEN
    v_problems := v_problems || 'website_get_published does not return exactly contact and footer'::text;
  END IF;
  IF pg_catalog.cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'W2 rollback post-check failed: %', pg_catalog.array_to_string(v_problems, '; ');
  END IF;
END
$postcheck$;

COMMIT;   -- ROLLBACK; for a dry run
`
}

export function build(repo = REPO) {
  const w1Bytes = fs.readFileSync(path.join(repo, W1_FILE))
  if (sha256(w1Bytes) !== W1_SHA256) throw new Error(`${W1_FILE} is not the reviewed file`)
  const fns = buildFunctions(w1Bytes.toString('utf8').replaceAll('\r\n', '\n'))
  const files = { [W2_FILE]: buildMigration(fns), [W2_ROLLBACK_FILE]: buildRollback(fns) }
  for (const [name, text] of Object.entries(files)) {
    // Plain ASCII, LF only, and exactly one COMMIT: the last line.
    // eslint-disable-next-line no-control-regex
    if (/[^\x09\x0a\x20-\x7e]/.test(text)) throw new Error(`${name}: not plain ASCII`)
    const commits = text.split('\n').filter((line) => /^COMMIT\b/.test(line))
    if (commits.length !== 1 || !text.endsWith('COMMIT;   -- ROLLBACK; for a dry run\n')) throw new Error(`${name}: COMMIT line not as expected`)
  }
  return { files, functions: fns }
}

// Pieces the later migrations of the Website CMS reuse (build-w3.mjs).
// Exporting them changes nothing in the two W2 files.
export {
  HELPER, VALIDATOR, W1_FIELDS, W1_KEYS, asciiJson, bodyText, functionCheck, helperBody, keyList, mapBody, quote,
  replaceOnce, roleCheck, statement, tableCheck, textArray, triggerCheck,
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { files } = build()
  let differs = false
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(REPO, name)
    const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n') : null
    if (process.argv.includes('--check')) {
      if (current !== text) { differs = true; console.log(`DIFFERS: ${name}`) } else console.log(`up to date: ${name}`)
    } else {
      fs.writeFileSync(target, text)
      console.log(`${current === text ? 'unchanged' : 'written'}: ${name} (${text.split('\n').length - 1} lines, sha256 ${sha256(Buffer.from(text, 'utf8'))})`)
    }
  }
  process.exitCode = differs ? 1 : 0
}
