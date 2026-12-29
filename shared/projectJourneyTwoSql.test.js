// The third Build Journey script (backend/sql/p7_project_journey_two.sql:
// the switch needs a before/after pair or two of the three stages) against
// the shared rules of projectWebsiteSpec.js and against the film script it
// builds on. No database: the scripts are read as text.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  emptyProjectJourney,
  projectJourneyCanShow,
  projectJourneyComplete,
  projectJourneyMinStages,
  projectJourneyShown,
  projectJourneyStages,
  projectWebsiteLimits,
  validateProjectWebsite,
} from './projectWebsiteSpec.js'

const read = (name) => readFileSync(new URL(`../backend/sql/${name}`, import.meta.url), 'utf8')
const p5 = read('p5_project_films.sql')
const p7 = read('p7_project_journey_two.sql')
const back = read('p7_project_journey_two_rollback.sql')
// The text of the function inside a script (between its two $$ marks).
const functionText = (script) => /\nAS \$\$(\n[\s\S]*?\nEND\n)\$\$;\n/.exec(script)?.[1] ?? ''
// What the database reports as md5(prosrc) for that function.
const md5 = (text) => createHash('md5').update(text.replaceAll('\r', '')).digest('hex')
const p5Hash = '7909b7ea81212b06fdc8e287d1a001b1'
const p7Hash = '43762c13c77cd540732afa04865b1c60'
// The same fields with the same values, whatever their order.
const sorted = (value) => (Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value)
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))

test('the scripts hold the function texts their checks expect', () => {
  assert.equal(md5(functionText(p5)), p5Hash)
  assert.equal(md5(functionText(p7)), p7Hash)
  // The rollback puts the P5 text back, character for character.
  assert.equal(functionText(back), functionText(p5))
  // The script refuses anything but the P5 text and checks the P7 text
  // afterwards; the rollback the other way round.
  assert.equal(p7.split(p5Hash).length - 1, 1)
  assert.equal(p7.split(p7Hash).length - 1, 2)
  assert.equal(back.split(p7Hash).length - 1, 1)
  assert.equal(back.split(p5Hash).length - 1, 2)
  // Plain text, ending with the commit (a dry run changes that one line).
  for (const script of [p7, back]) {
    assert.ok([...script].every((ch) => ch === '\t' || ch === '\n' || (ch >= ' ' && ch <= '~')), 'ASCII only, no carriage returns')
    assert.ok(script.endsWith('COMMIT;   -- ROLLBACK; for a dry run\n'))
    assert.equal(script.match(/^COMMIT;/gm)?.length, 1)
    assert.equal(script.match(/^BEGIN;/gm)?.length, 1)
  }
})

test('inside the function only the condition for the switch differs from the film script', () => {
  const before = functionText(p5).split('\n')
  const after = functionText(p7).split('\n')
  const afterLines = new Set(after)
  const beforeLines = new Set(before)
  assert.deepEqual(before.filter((line) => !afterLines.has(line)), [
    '  --   shown   the switch (true or false); on only while all three stages',
    '  --     have a photo',
    `             OR (${projectJourneyStages.map((stage) => `(j ->> '${stage}') IS NOT NULL`).join(' AND ')}));`,
  ])
  assert.deepEqual(after.filter((line) => !beforeLines.has(line)), [
    '  --   shown   the switch (true or false); on only with a before/after',
    '  --     pair, or with a photo for at least two of the three stages',
    "             OR ((j ->> 'before') IS NOT NULL AND (j ->> 'after') IS NOT NULL)",
    `             OR (SELECT pg_catalog.count(s.id) >= ${projectJourneyMinStages}`,
    `                   FROM (VALUES ${projectJourneyStages.map((stage) => `(j ->> '${stage}')`).join(', ')}) AS s(id)));`,
  ])
  assert.equal(after.length, before.length + 2)
  // The line before the new condition is the one both share.
  assert.ok(functionText(p7).includes("        AND ((j -> 'shown') = 'false'::jsonb\n             OR ((j ->> 'before') IS NOT NULL AND (j ->> 'after') IS NOT NULL)\n"))
})

test('the rule in words: a pair, or two stages; the home page needs all three', () => {
  const ids = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${n}`)
  const journey = (parts) => ({ journey: { ...emptyProjectJourney(), ...parts } })
  assert.equal(projectJourneyMinStages, 2)
  assert.equal(projectJourneyCanShow(journey({})), false)
  assert.equal(projectJourneyCanShow(journey({ turnover: ids[0] })), false)
  assert.equal(projectJourneyCanShow(journey({ plan: ids[0], turnover: ids[1] })), true)
  assert.equal(projectJourneyCanShow(journey({ before: ids[0], after: ids[1] })), true)
  assert.equal(projectJourneyCanShow(journey({ before: ids[0] })), false)
  // Shown: only the places that have a photo, in their order.
  assert.equal(projectJourneyShown(journey({ plan: ids[0], turnover: ids[1] })), null)
  assert.deepEqual(projectJourneyShown(journey({ plan: ids[0], turnover: ids[1], shown: true })).stages.map((stage) => stage.key), ['plan', 'turnover'])
  assert.deepEqual(projectJourneyShown(journey({ before: ids[0], after: ids[1], shown: true })), {
    stages: [],
    pair: { before: ids[0], after: ids[1], note: '' },
  })
  assert.equal(projectJourneyShown(journey({ turnover: ids[1], shown: true })), null)
  assert.equal(projectJourneyComplete(journey({ plan: ids[0], turnover: ids[1], shown: true })), false)
  assert.equal(projectJourneyComplete(journey({ plan: ids[0], site: ids[2], turnover: ids[1] })), false)
  assert.equal(projectJourneyComplete(journey({ plan: ids[0], site: ids[2], turnover: ids[1], shown: true })), true)
})

// The cases the script tries on its own function before it commits, read
// from the script: [label, 'accepted' | 'refused', journey as JSON text with
// the script's place holders, or null for "no journey"].
function selfTestCases() {
  const cases = []
  for (const line of p7.split('\n')) {
    const found = /^ {6}\('((?:[^']|'')*)',\s+'(accepted|refused)',\s+(?:NULL|'((?:[^']|'')*)')\),?$/.exec(line)
    if (found) cases.push([found[1].replaceAll("''", "'"), found[2], found[3] === undefined ? null : found[3].replaceAll("''", "'")])
  }
  return cases
}

test("the script's own self-test agrees with the shared rules, case by case", () => {
  const chosen = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${n}`)
  const base = { title: 'Self-test', description: '', category: '', location: '', year: null, cover_photo_id: chosen[0], photo_ids: chosen }
  // The script replaces the same place holders the same way.
  assert.ok(p7.includes(`ARRAY['${chosen[0]}', '${chosen[1]}',`) && p7.includes(`'${chosen[2]}', '${chosen[3]}'];`))
  assert.ok(p7.includes(`v_none constant text := '${JSON.stringify(emptyProjectJourney().notes).replaceAll('":', '": ').replaceAll(',"', ', "')}';`))
  assert.ok(p7.includes("'@N', v_none), '@201', pg_catalog.repeat('x', 201));"))
  const fill = (text) => text
    .replaceAll('#1', chosen[0]).replaceAll('#2', chosen[1]).replaceAll('#3', chosen[2]).replaceAll('#4', chosen[3])
    .replaceAll('#9', '00000000-0000-4000-8000-000000000009')
    .replaceAll('@N', JSON.stringify(emptyProjectJourney().notes))
    .replaceAll('@201', 'x'.repeat(projectWebsiteLimits.journeyNote + 1))

  const cases = selfTestCases()
  assert.equal(cases.length, 34)
  const accepted = cases.filter(([, expected]) => expected === 'accepted').length
  assert.equal(accepted, 14)
  // The script counts the rows its accepted cases left behind.
  assert.ok(p7.includes(`v_rows <> ${accepted} OR`))
  assert.equal(new Set(cases.map(([label]) => label)).size, cases.length)
  // The shared rules "accept" a public side as it was sent when they find
  // no error and would store exactly what was sent (the backend stores the
  // cleaned value, and the database checks that one).
  const rules = (journeyText) => {
    const sent = journeyText === null ? { ...base } : { ...base, journey: JSON.parse(fill(journeyText)) }
    const { value, errors } = validateProjectWebsite(sent)
    return Object.keys(errors).length === 0 && same(value, sent) ? 'accepted' : 'refused'
  }
  for (const [label, expected, journeyText] of cases) {
    assert.equal(rules(journeyText), expected, label)
  }
  // The cases cover what is new, in both directions.
  const labels = cases.map(([label]) => label).join(' | ')
  for (const word of ['two stages, switched on (no build-out)', 'two stages, switched on (no bare shell)', 'two stages, switched on (no turnover)',
    'the before/after pair only, switched on', 'one stage and the pair, switched on', 'switched on with one stage only',
    'switched on with a description only', 'switched on with one stage and before without after', 'the three stages, switched on']) {
    assert.ok(labels.includes(word), word)
  }
})

test('the rollback refuses while a journey is on with fewer than three stages, and never touches a row', () => {
  for (const script of [p7, back]) {
    assert.ok(script.includes('LOCK TABLE public.project_website, public.project_published IN SHARE ROW EXCLUSIVE MODE;'))
    assert.ok(script.includes("w.content ? 'journey' AND (w.content #> '{journey,shown}') = 'true'::jsonb"))
    assert.ok(script.includes("pp.content ? 'journey' AND (pp.content #> '{journey,shown}') = 'true'::jsonb"))
    for (const stage of projectJourneyStages) {
      assert.ok(script.includes(`(w.content #>> '{journey,${stage}}') IS NOT NULL`) && script.includes(`(pp.content #>> '{journey,${stage}}') IS NOT NULL`))
    }
    // No stored row is written: no DELETE or TRUNCATE at all, and UPDATE and
    // INSERT only on the script's own temporary table.
    const code = script.replace(/--.*$/gm, '')
    assert.ok(!/\bDELETE\b|\bTRUNCATE\b|\bALTER\b|\bGRANT\b|\bREVOKE\b|\bCREATE (?:TABLE|POLICY|ROLE|INDEX)\b/i.test(code))
    for (const found of code.matchAll(/\b(?:UPDATE|INSERT INTO)\s+(\S+)/g)) {
      if (found[0] === 'UPDATE ON') continue
      assert.equal(found[1], 'pg_temp.p7_selftest', found[0])
    }
  }
  assert.ok(back.includes('P7 rollback refused: % website draft(s) and % published project(s) have a Build Journey switched on with fewer than three stages.'))
  assert.ok(!back.includes('p7_selftest'))
})
