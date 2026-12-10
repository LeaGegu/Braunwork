// Pure helpers for the D-3 checks (approved 2026-12-10): the W-T1-i fault
// fixtures (W-T1-i-1, W-T1-i-2) and the W-T1-j source check. No database
// access here: used by faultFixtures.w1db.js (Session 4, --w1-fixtures, NOT
// YET RUN) and, database-free, by tools/offline-db-session/d3.test.mjs
// against the pinned migration file. Written 2026-12-10.

// The six data-changing W1 functions (D-3: "source inspection of the six
// change functions"; R8.4 L3: "the six functions have no EXCEPTION
// handlers"), with the signatures used in the W1 migration.
export const SIX_CHANGE_FUNCTIONS = Object.freeze([
  'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)',
  'public.website_restore_version(uuid, text, uuid, integer, uuid)',
  'public.website_discard_draft(uuid, text, integer, uuid)',
  'public.website_open_preview(uuid, text, integer, uuid)',
  'public.website_publish(uuid, text, text, uuid)',
  'public.admin_set_staff_website_access(uuid, uuid, boolean, uuid)',
]);

// The scratch schema for the fixtures (not public, not braunwork_private,
// no braunwork_website_ prefix); dropped with CASCADE afterwards.
export const FIXTURE_SCHEMA = 'w1_fault_fixture';
export const SAVE_DRAFT = 'public.website_save_draft(uuid, text, integer, jsonb, text[], uuid)';
export const SAVE_DRAFT_ARGS = 'p_actor_id uuid, p_doc_key text, p_expected_revision integer,\n  p_content jsonb, p_confirm_fields text[], p_request_id uuid';

// The one extra step at the very start of P0 (R8.3 §1.3), as the line
// inserted right after the body's only "  -- P0" line. W-T1-i-0 is the
// known-good control (no extra step; an added control outside the register,
// like WC-1's "known-good save variant"): it must succeed, otherwise the
// fault results are invalid.
export const FIXTURES = Object.freeze({
  'W-T1-i-0': { name: 'website_save_draft_wt1i0', step: null },
  'W-T1-i-1': { name: 'website_save_draft_wt1i1', step: '  PERFORM pg_catalog.pg_current_xact_id();' },
  'W-T1-i-2': { name: 'website_save_draft_wt1i2', step: `  INSERT INTO ${'w1_fault_fixture'}.throwaway (note) VALUES ('W-T1-i-2');` },
});

// The body (pg_proc.prosrc) of one CREATE FUNCTION in a SQL file: the text
// between the opening and closing dollar quote after "AS". The function must
// be created exactly once in the file.
export function extractFunctionBody(sqlText, signature) {
  const name = signature.slice(0, signature.indexOf('('));
  const head = `CREATE FUNCTION ${name}(`;
  const first = sqlText.indexOf(head);
  if (first < 0 || sqlText.indexOf(head, first + 1) >= 0) throw new Error(`${name}: not created exactly once in the file`);
  const as = /\bAS\s+(\$[A-Za-z_]*\$)/g;
  as.lastIndex = first;
  const m = as.exec(sqlText);
  if (!m) throw new Error(`${name}: no dollar-quoted body`);
  const start = m.index + m[0].length;
  const end = sqlText.indexOf(m[1], start);
  if (end < 0) throw new Error(`${name}: body not closed`);
  return sqlText.slice(start, end);
}

// Removes comments, string literals (standard, E'' with backslash escapes)
// and dollar-quoted strings, so that only code remains. Conservative: an
// unterminated literal or comment throws.
export function stripSqlNoise(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '-' && n === '-') { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; out += ' '; continue; }
    if (c === '/' && n === '*') {
      let depth = 0; let j = i;
      do {
        if (src.startsWith('/*', j)) { depth += 1; j += 2; } else if (src.startsWith('*/', j)) { depth -= 1; j += 2; } else j += 1;
        if (j > src.length) throw new Error('unterminated block comment');
      } while (depth > 0);
      i = j; out += ' '; continue;
    }
    if (c === '$') {
      const m = /^\$[A-Za-z_]*\$/.exec(src.slice(i));
      if (m) {
        const e = src.indexOf(m[0], i + m[0].length);
        if (e < 0) throw new Error('unterminated dollar quote');
        i = e + m[0].length; out += ' '; continue;
      }
    }
    if (c === "'") {
      const escaped = /[Ee]/.test(src[i - 1] ?? '') && !/[A-Za-z0-9_]/.test(src[i - 2] ?? '');
      let j = i + 1;
      for (;;) {
        if (j >= src.length) throw new Error('unterminated string literal');
        if (escaped && src[j] === '\\') { j += 2; continue; }
        if (src[j] === "'") { if (src[j + 1] === "'") { j += 2; continue; } break; }
        j += 1;
      }
      i = j + 1; out += ' '; continue;
    }
    out += c; i += 1;
  }
  return out;
}

// W-T1-j: every EXCEPTION keyword in the code must be part of RAISE
// EXCEPTION. Anything else (an EXCEPTION WHEN handler, or anything unusual)
// is reported. Returns the offending positions (empty = no handler).
export function exceptionHandlerProblems(body) {
  const code = stripSqlNoise(body);
  const words = [...code.matchAll(/[A-Za-z_][A-Za-z0-9_$]*/g)];
  const problems = [];
  for (let k = 0; k < words.length; k += 1) {
    if (words[k][0].toLowerCase() !== 'exception') continue;
    if (words[k - 1]?.[0].toLowerCase() !== 'raise') problems.push(`EXCEPTION not part of RAISE EXCEPTION at offset ${words[k].index}`);
  }
  return problems;
}

// The fixture body: the real body with exactly one line inserted right after
// the only "  -- P0" line (W-T1-i-0: unchanged).
export function fixtureBody(realBody, step) {
  const marker = '\n  -- P0\n';
  const at = realBody.indexOf(marker);
  if (at < 0 || realBody.indexOf(marker, at + 1) >= 0) throw new Error('the body does not contain exactly one "-- P0" line');
  if (step === null) return realBody;
  if (typeof step !== 'string' || step.includes('\n') || step.includes('$fixture$')) throw new Error('invalid fixture step');
  const cut = at + marker.length;
  return `${realBody.slice(0, cut)}${step}\n${realBody.slice(cut)}`;
}

// The CREATE FUNCTION statement of one fixture: the same header as the real
// function (arguments, result, language, volatility, SECURITY DEFINER,
// search_path = '') in the scratch schema. Equivalence is then checked on
// the catalog, not assumed (faultFixtures.w1db.js).
export function fixtureCreateSql(realBody, { name, step }) {
  const body = fixtureBody(realBody, step);
  if (body.includes('$fixture$')) throw new Error('the body contains the fixture dollar tag');
  return `CREATE FUNCTION ${FIXTURE_SCHEMA}.${name}(\n  ${SAVE_DRAFT_ARGS})\n`
    + `RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''\nAS $fixture$${body}$fixture$`;
}
