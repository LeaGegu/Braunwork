// The second Build Journey script (backend/sql/p4_project_journey_notes.sql:
// the switch and the descriptions) against the shared rules of
// projectWebsiteSpec.js. No database: the script is read as text.
// Since 2026-12-29 the shared rules let the switch be on with a before/
// after pair or two stages (backend/sql/p7_project_journey_two.sql, with
// its own test projectJourneyTwoSql.test.js); P4 itself still asks for all
// three stages, and that one difference is named below.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  emptyProjectJourney,
  projectJourneyFields,
  projectJourneyKeys,
  projectJourneyNoteKeys,
  projectJourneyStages,
  projectWebsiteFields,
  projectWebsiteLimits,
  validateProjectWebsite,
} from './projectWebsiteSpec.js'

const read = (name) => readFileSync(new URL(`../backend/sql/${name}`, import.meta.url), 'utf8')
const p4 = read('p4_project_journey_notes.sql')
// The text of the function inside a script (between its two $$ marks).
const functionText = (script) => /\nAS \$\$(\n[\s\S]*?\nEND\n)\$\$;\n/.exec(script)?.[1] ?? ''
const list = (names) => names.map((name) => `'${name}'`).join(', ')
// The same fields with the same values, whatever their order.
const sorted = (value) => (Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value)
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))

test('the names the script relies on: five places, the switch, the descriptions; four descriptions', () => {
  assert.deepEqual([...projectJourneyKeys], [...projectJourneyStages, 'before', 'after'])
  assert.deepEqual([...projectJourneyFields], [...projectJourneyKeys, 'shown', 'notes'])
  assert.deepEqual([...projectJourneyNoteKeys], [...projectJourneyStages, 'compare'])
  assert.deepEqual(Object.keys(emptyProjectJourney()), [...projectJourneyFields])
  assert.deepEqual(Object.keys(emptyProjectJourney().notes), [...projectJourneyNoteKeys])
  assert.equal(projectWebsiteLimits.journeyNote, 200)
})

test('the script (P4) checks the same seven keys, the same four descriptions and the same limit, and keeps every earlier rule', () => {
  const text = functionText(p4)
  assert.notEqual(text, '')
  const has = (part) => assert.ok(text.includes(part), `the function of the script should contain: ${part}`)
  // The seven earlier fields are still required; the journey is the one optional eighth.
  has(`c ?& ARRAY[${list(projectWebsiteFields)}]`)
  has(`= CASE WHEN c ? 'journey' THEN ${projectWebsiteFields.length + 1} ELSE ${projectWebsiteFields.length} END`)
  // The journey: exactly its keys, in the order of the rules.
  has(`jsonb_object_keys(j)) = ${projectJourneyFields.length}`)
  has(`j ?& ARRAY[${list(projectJourneyFields)}]`)
  has("jsonb_typeof(j -> 'shown') = 'boolean'")
  has("jsonb_typeof(j -> 'notes') = 'object'")
  // The descriptions: exactly four, each a text without spaces around it, short, on one line.
  has("n := j -> 'notes';")
  has(`jsonb_object_keys(n)) = ${projectJourneyNoteKeys.length}`)
  has(`n ?& ARRAY[${list(projectJourneyNoteKeys)}]`)
  has("jsonb_typeof(e.item) <> 'string'")
  has("(e.item #>> '{}') <> pg_catalog.btrim(e.item #>> '{}')")
  has(`char_length(e.item #>> '{}') > ${projectWebsiteLimits.journeyNote}`)
  has("(e.item #>> '{}') ~ '[[:cntrl:]]'")
  // The five places: each empty or one of the chosen photos.
  has(`(VALUES ${projectJourneyKeys.map((key) => `(j -> '${key}')`).join(', ')}) AS e(item)`)
  has("NOT (c -> 'photo_ids') @> pg_catalog.jsonb_build_array(e.item)")
  // Something must be in it: a place, or a description.
  has(`(VALUES ${projectJourneyKeys.map((key) => `(j ->> '${key}')`).join(', ')}) AS e(id)`)
  has("WHERE (e.item #>> '{}') <> ''")
  // The three stages must be three different photos; a pair is both or neither, and two photos.
  has(`(VALUES ${projectJourneyStages.map((stage) => `(j ->> '${stage}')`).join(', ')}) AS s(id)`)
  has("((j ->> 'before') IS NULL) = ((j ->> 'after') IS NULL)")
  has("((j ->> 'before') IS NULL OR (j ->> 'before') <> (j ->> 'after'))")
  // The switch is on only while every stage has its photo.
  has("((j -> 'shown') = 'false'::jsonb")
  has(`OR (${projectJourneyStages.map((stage) => `(j ->> '${stage}') IS NOT NULL`).join(' AND ')})`)
  // The earlier limits.
  has(`char_length(c ->> 'title') <= ${projectWebsiteLimits.title}`)
  has(`char_length(c ->> 'description') <= ${projectWebsiteLimits.description}`)
  has(`char_length(c ->> 'location') <= ${projectWebsiteLimits.location}`)
  has(`BETWEEN ${projectWebsiteLimits.yearMin} AND ${projectWebsiteLimits.yearMax}`)
  has(`jsonb_array_length(c -> 'photo_ids') <= ${projectWebsiteLimits.photos}`)
  // The rule of P3 (exactly five keys) is gone from the function: the earlier form is refused.
  assert.ok(!text.includes(`jsonb_object_keys(j)) = ${projectJourneyKeys.length}`))
  assert.ok(functionText(read('p3_project_journey.sql')).includes(`jsonb_object_keys(j)) = ${projectJourneyKeys.length}`))
})

test('the rollback of the script holds the function of P3, character for character', () => {
  const back = functionText(read('p4_project_journey_notes_rollback.sql'))
  assert.notEqual(back, '')
  assert.equal(back, functionText(read('p3_project_journey.sql')))
  assert.notEqual(back, functionText(p4))
})

// The cases the script tries on its own function before it commits, read
// from the script: [label, 'accepted' | 'refused', journey as JSON text with
// the script's place holders, or null for "no journey"].
function selfTestCases() {
  const cases = []
  for (const line of p4.split('\n')) {
    const found = /^ {6}\('((?:[^']|'')*)',\s+'(accepted|refused)',\s+(?:NULL|'((?:[^']|'')*)')\),?$/.exec(line)
    if (found) cases.push([found[1].replaceAll("''", "'"), found[2], found[3] === undefined ? null : found[3].replaceAll("''", "'")])
  }
  return cases
}

test("the script's own self-test agrees with the shared rules, case by case", () => {
  const chosen = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${n}`)
  const base = { title: 'Self-test', description: '', category: '', location: '', year: null, cover_photo_id: chosen[0], photo_ids: chosen }
  // The script replaces the same place holders the same way.
  assert.ok(p4.includes(`ARRAY['${chosen[0]}', '${chosen[1]}',`) && p4.includes(`'${chosen[2]}', '${chosen[3]}'];`))
  assert.ok(p4.includes(`v_none constant text := '${JSON.stringify(emptyProjectJourney().notes).replaceAll('":', '": ').replaceAll(',"', ', "')}';`))
  assert.ok(p4.includes("'@200', pg_catalog.repeat('x', 200)), '@201', pg_catalog.repeat('x', 201)),"))
  const fill = (text) => text
    .replaceAll('#1', chosen[0]).replaceAll('#2', chosen[1]).replaceAll('#3', chosen[2]).replaceAll('#4', chosen[3])
    .replaceAll('#9', '00000000-0000-4000-8000-000000000009')
    .replaceAll('@N', JSON.stringify(emptyProjectJourney().notes))
    .replaceAll('@200', 'x'.repeat(projectWebsiteLimits.journeyNote)).replaceAll('@201', 'x'.repeat(projectWebsiteLimits.journeyNote + 1))
    .replaceAll('@BR', 'one\\ntwo').replaceAll('@TAB', 'tab\\there')

  const cases = selfTestCases()
  assert.equal(cases.length, 44)
  assert.equal(cases.filter(([, expected]) => expected === 'accepted').length, 8)
  assert.equal(new Set(cases.map(([label]) => label)).size, cases.length)
  // The shared rules "accept" a public side as it was sent when they find
  // no error and would store exactly what was sent (the backend stores the
  // cleaned value, and the database checks that one).
  const rules = (journeyText) => {
    const sent = journeyText === null ? { ...base } : { ...base, journey: JSON.parse(fill(journeyText)) }
    const { value, errors } = validateProjectWebsite(sent)
    return Object.keys(errors).length === 0 && same(value, sent) ? 'accepted' : 'refused'
  }
  // What P4 refuses and the later rule (P7) allows: the switch on with two
  // stages, or with the before/after pair alone.
  const allowedLater = new Set(['switched on with a stage missing', 'switched on with the before/after pair only'])
  for (const [label, expected, journeyText] of cases) {
    if (allowedLater.has(label)) {
      assert.equal(expected, 'refused', label)
      assert.equal(rules(journeyText), 'accepted', `${label}: allowed since P7`)
    } else {
      assert.equal(rules(journeyText), expected, label)
    }
  }
  // The cases cover what is new: the earlier form, the switch, each rule of the descriptions.
  const labels = cases.map(([label]) => label).join(' | ')
  for (const word of ['the earlier shape', 'the switch missing', 'the descriptions missing', 'switched on with a stage missing',
    'a description of exactly 200 characters', 'a description of 201 characters', 'a description with a line break', 'a description with a tab',
    'a description with a space in front', 'a description missing', 'a fifth description', 'nothing in it']) {
    assert.ok(labels.includes(word), word)
  }
})
