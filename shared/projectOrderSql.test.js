// The order script (backend/sql/p6_project_order.sql: the order of the
// projects on the public website) against the shared rules of
// projectOrderSpec.js. No database: the scripts are read as text.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { projectOrderLimits, validateProjectOrder } from './projectOrderSpec.js'
import { isProjectSlug, projectWebsiteLimits } from './projectWebsiteSpec.js'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const p6 = read('backend/sql/p6_project_order.sql')
const back = read('backend/sql/p6_project_order_rollback.sql')
// The text of the function inside the script (between its two $$ marks).
const functionText = (script) => /\nAS \$\$(\n[\s\S]*?\nEND\n)\$\$;\n/.exec(script)?.[1] ?? ''
// What the database reports as md5(prosrc) for that function.
const md5 = (text) => createHash('md5').update(text.replaceAll('\r', '')).digest('hex')
const p6Hash = '746e059766c48f78d6c9e10be4f982f5'

test('the two scripts hold the function text their checks expect', () => {
  assert.equal(md5(functionText(p6)), p6Hash)
  // The script checks its own function afterwards; the rollback refuses any other text.
  assert.equal(p6.split(p6Hash).length - 1, 1)
  assert.equal(back.split(p6Hash).length - 1, 1)
  // The rollback defines no function: it only removes.
  assert.equal(functionText(back), '')
  // Plain text, ending with the commit (a dry run changes that one line).
  for (const script of [p6, back]) {
    assert.ok([...script].every((ch) => ch === '\t' || ch === '\n' || (ch >= ' ' && ch <= '~')), 'ASCII only, no carriage returns')
    assert.ok(script.endsWith('COMMIT;   -- ROLLBACK; for a dry run\n'))
    assert.equal(script.match(/^COMMIT;/gm)?.length, 1)
    assert.equal(script.match(/^BEGIN;/gm)?.length, 1)
  }
})

test('the rules of the script are the shared rules: at most 200 addresses, each shaped like a public address, none twice', () => {
  assert.equal(projectOrderLimits.slugs, 200)
  assert.equal(projectOrderLimits.slug, projectWebsiteLimits.slug)
  assert.equal(projectOrderLimits.slug, 80)
  const text = functionText(p6)
  const has = (part) => assert.ok(text.includes(part), `the function of the script should contain: ${part}`)
  has('NEW.slugs IS NULL')
  has(`pg_catalog.cardinality(NEW.slugs) > ${projectOrderLimits.slugs}`)
  has(`pg_catalog.char_length(s.slug) > ${projectOrderLimits.slug}`)
  // The same pattern as the one a public address is checked with.
  const pattern = /const slugPattern = \/(.+)\/\n/.exec(read('shared/projectWebsiteSpec.js'))?.[1]
  assert.equal(pattern, '^[a-z0-9]+(-[a-z0-9]+)*$')
  has(`s.slug !~ '${pattern}'`)
  has('pg_catalog.count(DISTINCT s.slug)')
  // Who saved it and when come from the database, never from the request.
  has('NEW.id := true;')
  has('NEW.updated_by := auth.uid();')
  has('NEW.updated_at := pg_catalog.clock_timestamp();')
  // Two different refusals: a wrong shape, and a project that is not on the website.
  has("USING ERRCODE = '23514';")
  has("USING ERRCODE = 'BWORD';")
  has('FROM public.project_published AS pp WHERE pp.slug = s.slug')
  // It runs with the rights of the person saving, on an empty search path.
  assert.ok(p6.includes("RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''\nAS $$"))
  assert.ok(!/SECURITY DEFINER/.test(p6.replace(/--.*$/gm, '')))
  // The backend maps exactly these two signals.
  const routes = read('backend/routes/projects.js')
  assert.ok(routes.includes("'BWORD'") && routes.includes("'FEATURED_CHANGED'") && routes.includes("'ORDER_NOT_READY'"))
})

// The lists with a wrong shape the script tries on its own function before
// it commits (the block between "FOREACH v_list SLICE 1 IN ARRAY ARRAY["
// and its closing bracket), as JavaScript lists.
function wrongShapes() {
  const block = /Lists with a wrong shape[\s\S]*?FOREACH v_list SLICE 1 IN ARRAY ARRAY\[\n([\s\S]*?)\n {2}\] LOOP/.exec(p6)?.[1] ?? ''
  return block.split('\n').map((line) => {
    const inner = /^ {4}ARRAY\[(.*?)\](?:::text\[\])?,?$/.exec(line)?.[1]
    assert.ok(inner !== undefined, `a line of the self-test that is not a list: ${line}`)
    const entries = inner.match(/pg_catalog\.repeat\('.', \d+\)|E'[^']*'|'[^']*'|NULL/g) ?? []
    assert.equal(entries.join(', '), inner, `a list of the self-test this test cannot read: ${line}`)
    return entries.map((entry) => {
      if (entry === 'NULL') return null
      const repeat = /^pg_catalog\.repeat\('(.)', (\d+)\)$/.exec(entry)
      if (repeat) return repeat[1].repeat(Number(repeat[2]))
      const escaped = /^E'(.*)'$/.exec(entry)
      if (escaped) return escaped[1].replaceAll('\\n', '\n')
      const plain = /^'(.*)'$/.exec(entry)
      assert.ok(plain, `an entry of the self-test this test cannot read: ${entry}`)
      return plain[1]
    })
  })
}

test("the script's own self-test agrees with the shared rules, case by case", () => {
  const shapes = wrongShapes()
  assert.equal(shapes.length, 11)
  // Each is refused by the shared rules too, and for one reason only: the
  // other three entries of every list are fine.
  for (const list of shapes) {
    assert.equal(validateProjectOrder(list).ok, false, JSON.stringify(list))
    assert.equal(list.length, 4)
  }
  const firsts = shapes.map((list) => list[0])
  for (const entry of [null, 'Bad Slug', 'a--b', '-a', 'a-', '', 'a_b', 'a b', 'a\n', 'a'.repeat(81)]) {
    assert.ok(firsts.includes(entry), JSON.stringify(entry))
    assert.equal(isProjectSlug(entry), false, JSON.stringify(entry))
  }
  // The eleventh: every entry is well-formed, one of them twice.
  const twice = shapes.find((list) => list.every(isProjectSlug))
  assert.deepEqual(twice, ['same', 'x', 'same', 'z'])
  // The limits, on both sides of each: 201 entries and no list at all are
  // refused; 200 entries and an address of 80 characters are well-formed
  // (the script then refuses them as "not on the website", the signal of
  // its own, which only the database can know).
  const made = (count) => Array.from({ length: count }, (_, i) => `p6-selftest-${i + 1}`)
  assert.ok(p6.includes("pg_catalog.format('%s-%s', 'p6-selftest', g) FROM pg_catalog.generate_series(1, 201) AS g"))
  assert.ok(p6.includes('UPDATE pg_temp.p6_selftest SET slugs = v_many[1:200];'))
  assert.ok(p6.includes("ARRAY[v_missing, pg_catalog.repeat('a', 80)]"))
  assert.equal(validateProjectOrder(made(201)).ok, false)
  assert.equal(validateProjectOrder(made(200)).ok, true)
  assert.equal(validateProjectOrder(null).ok, false)
  assert.equal(validateProjectOrder([['a', 'b'], ['c', 'd']]).ok, false)
  assert.equal(validateProjectOrder(['p6-selftest-0123456789abcdef0123456789abcdef', 'a'.repeat(80)]).ok, true)
  assert.equal(validateProjectOrder([]).ok, true)
  for (const kind of ["'null'", "'two dimensions'", "'lower bound'", "'201 entries'"]) assert.ok(p6.includes(`(${kind})`), kind)
})

test('the table is one row that nobody can add to or remove, and the rights are the narrow ones', () => {
  const sql = p6.replace(/--.*$/gm, '')
  assert.ok(sql.includes('CONSTRAINT project_website_order_one_row CHECK (id)'))
  assert.ok(sql.includes('ALTER TABLE public.project_website_order ENABLE ROW LEVEL SECURITY;'))
  assert.ok(sql.includes('ALTER TABLE public.project_website_order FORCE ROW LEVEL SECURITY;'))
  // Every right the script gives, in full.
  const grants = sql.match(/^GRANT [^;]+;/gm).map((line) => line.replace(/\s+/g, ' '))
  assert.deepEqual(grants, [
    'GRANT SELECT ON TABLE public.project_website_order TO authenticated;',
    'GRANT UPDATE (slugs) ON TABLE public.project_website_order TO authenticated;',
    'GRANT SELECT (slugs) ON TABLE public.project_website_order TO service_role;',
  ])
  assert.equal(sql.match(/^CREATE POLICY /gm)?.length, 3)
  assert.ok(!/\bTO anon\b|braunwork_function_owner;/.test(grants.join('\n')))
  // It changes no stored row of anything that exists: its only INSERT is
  // the one row of its own table (and the row of its temporary test table).
  const writes = sql.match(/^\s*(INSERT INTO|DELETE FROM|TRUNCATE|UPDATE)\s+\S+/gm).map((line) => line.trim().replace(/\s+/g, ' '))
  assert.deepEqual([...new Set(writes)].sort(), ['INSERT INTO pg_temp.p6_selftest', 'INSERT INTO public.project_website_order', 'UPDATE pg_temp.p6_selftest'])
  assert.ok(!/\bALTER TABLE (?!public\.project_website_order\b)/.test(sql))
  assert.ok(!/\bDROP (?!TABLE pg_temp\.p6_selftest;)/.test(sql))
})

test('the rollback refuses while an order is stored, and removes only what the script added', () => {
  const sql = back.replace(/--.*$/gm, '')
  assert.ok(sql.includes('DROP TABLE public.project_website_order;'))
  assert.ok(sql.includes('DROP FUNCTION braunwork_private.project_order_stamp();'))
  assert.equal(sql.match(/\bDROP /g).length, 2)
  assert.ok(back.includes('P6 rollback refused: an order of the projects is stored (save an empty order first).'))
  // It never deletes or changes a row, and never drops with CASCADE.
  assert.ok(!/\bDELETE\b|\bTRUNCATE\b|\bUPDATE\b|\bCASCADE\b/i.test(sql))
})
