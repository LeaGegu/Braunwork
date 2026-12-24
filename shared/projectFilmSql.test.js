// The film script (backend/sql/p5_project_films.sql: a project's film on
// its public side) against the shared rules of projectWebsiteSpec.js. No
// database: the scripts are read as text.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  emptyProjectJourney,
  projectFilmFields,
  projectWebsiteFields,
  projectWebsiteLimits,
  projectWebsiteOptionalFields,
  validateProjectWebsite,
} from './projectWebsiteSpec.js'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const p4 = read('backend/sql/p4_project_journey_notes.sql')
const p5 = read('backend/sql/p5_project_films.sql')
const back = read('backend/sql/p5_project_films_rollback.sql')
// The text of the function inside a script (between its two $$ marks).
const functionText = (script) => /\nAS \$\$(\n[\s\S]*?\nEND\n)\$\$;\n/.exec(script)?.[1] ?? ''
// What the database reports as md5(prosrc) for that function.
const md5 = (text) => createHash('md5').update(text.replaceAll('\r', '')).digest('hex')
const p4Hash = '33a56a9055996debe4a6d7df319e324a'
const p5Hash = '7909b7ea81212b06fdc8e287d1a001b1'
// The same fields with the same values, whatever their order.
const sorted = (value) => (Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value)
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))

test('the three scripts hold the function texts their checks expect', () => {
  assert.equal(md5(functionText(p4)), p4Hash)
  assert.equal(md5(functionText(p5)), p5Hash)
  // The rollback puts the P4 text back, character for character.
  assert.equal(functionText(back), functionText(p4))
  // The script knows both: it refuses anything but the P4 text, and checks the P5 text afterwards.
  assert.equal(p5.split(p4Hash).length - 1, 1)
  assert.equal(p5.split(p5Hash).length - 1, 2)
  assert.ok(back.includes(p4Hash) && back.includes(p5Hash))
  // Plain text, ending with the commit (a dry run changes that one line).
  for (const script of [p5, back]) {
    assert.ok([...script].every((ch) => ch === '\t' || ch === '\n' || (ch >= ' ' && ch <= '~')), 'ASCII only, no carriage returns')
    assert.ok(script.endsWith('COMMIT;   -- ROLLBACK; for a dry run\n') || script.trimEnd().endsWith('COMMIT;'))
    assert.equal(script.match(/^COMMIT;/gm)?.length, 1)
  }
})

test('the film rules of the script are the shared rules: two keys, a lowercase uuid, whole seconds 1 to 600', () => {
  assert.deepEqual([...projectFilmFields], ['id', 'seconds'])
  assert.deepEqual([...projectWebsiteOptionalFields], ['journey', 'video'])
  assert.equal(projectWebsiteLimits.filmSecondsMin, 1)
  assert.equal(projectWebsiteLimits.filmSecondsMax, 600)
  const text = functionText(p5)
  const has = (part) => assert.ok(text.includes(part), `the function of the script should contain: ${part}`)
  has(`= ${projectWebsiteFields.length} + CASE WHEN c ? 'journey' THEN 1 ELSE 0 END + CASE WHEN c ? 'video' THEN 1 ELSE 0 END`)
  has(`jsonb_object_keys(f)) = ${projectFilmFields.length}`)
  has(`f ?& ARRAY[${projectFilmFields.map((key) => `'${key}'`).join(', ')}]`)
  has("(f ->> 'id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'")
  has("(f ->> 'seconds') ~ '^[1-9][0-9]{0,2}$'")
  has(`(f ->> 'seconds')::integer <= ${projectWebsiteLimits.filmSecondsMax}`)
  has('v.project_id = NEW.project_id')
  has("v.seconds = (f ->> 'seconds')::integer")
  // The table allows the same lengths, and at most the size the backend keeps.
  const stored = Number(/PROJECT_FILM_MAX_STORED_BYTES = (\d+) \* 1024 \* 1024;/.exec(read('backend/services/projectFilms.js'))?.[1]) * 1024 * 1024
  assert.equal(stored, 41943040)
  assert.ok(p5.includes(`seconds BETWEEN ${projectWebsiteLimits.filmSecondsMin} AND ${projectWebsiteLimits.filmSecondsMax} AND bytes BETWEEN 1 AND ${stored})`))
  // Everything of P4 is still there: only one comment and the count of the
  // fields are replaced; the rest is added (the declaration, the film part).
  const p5Lines = new Set(text.split('\n'))
  assert.deepEqual(functionText(p4).split('\n').filter((line) => !p5Lines.has(line)), [
    '  -- Build Journey as an eighth.',
    "    AND (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(c)) = CASE WHEN c ? 'journey' THEN 8 ELSE 7 END",
  ])
  const p4Lines = new Set(functionText(p4).split('\n'))
  // (Lines such as "END IF;" occur in both, so 25 of the 30 added lines are new text.)
  assert.equal(text.split('\n').filter((line) => !p4Lines.has(line)).length, 25)
})

// The cases the script tries on its own function before it commits:
// [label, 'accepted' | 'refused', with a journey, the film as JSON text with
// the script's place holders, or null for "no film"].
function selfTestCases() {
  const cases = []
  for (const line of p5.split('\n')) {
    const found = /^ {8}\('((?:[^']|'')*)',\s+'(accepted|refused)',\s+(true|false),\s+(?:NULL|'((?:[^']|'')*)')\),?$/.exec(line)
    if (found) cases.push([found[1].replaceAll("''", "'"), found[2], found[3] === 'true', found[4] === undefined ? null : found[4].replaceAll("''", "'")])
  }
  return cases
}

test("the script's own self-test agrees with the shared rules, case by case", () => {
  const chosen = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${n}`)
  const film = '00000000-0000-4000-8000-0000000000f1'
  const base = { title: 'Self-test', description: '', category: '', location: '', year: null, cover_photo_id: chosen[0], photo_ids: chosen }
  const journey = { ...emptyProjectJourney(), plan: chosen[1], site: chosen[2], turnover: chosen[3], shown: true }
  assert.ok(p5.includes(`v_film    constant text := '${film}';`))
  assert.ok(p5.includes(`'notes', '${JSON.stringify(emptyProjectJourney().notes).replaceAll('":', '": ').replaceAll(',"', ', "')}'::jsonb);`))
  const fill = (text) => text
    .replaceAll('@F', film).replaceAll('@G', '00000000-0000-4000-8000-0000000000f2')
    .replaceAll('@X', '00000000-0000-4000-8000-0000000000f9').replaceAll('@U', film.toUpperCase())

  const cases = selfTestCases()
  assert.equal(cases.length, 25)
  assert.equal(cases.filter(([, expected]) => expected === 'accepted').length, 4)
  assert.equal(new Set(cases.map(([label]) => label)).size, cases.length)
  // Only the database knows a project's films, so these three are refused
  // there while their shape is right; and a length written "64.0" never
  // reaches it (the backend stores the cleaned value, written 64).
  const databaseOnly = new Set(['the film of another project', 'a film id that is no film', 'this film with another length'])
  const shapeOnly = new Set(['a length written as 64.0'])
  const rules = (withJourney, filmText) => {
    const sent = { ...base, ...(withJourney ? { journey } : {}), ...(filmText === null ? {} : { video: JSON.parse(fill(filmText)) }) }
    const { value, errors } = validateProjectWebsite(sent)
    return Object.keys(errors).length === 0 && same(value, sent) ? 'accepted' : 'refused'
  }
  for (const [label, expected, withJourney, filmText] of cases) {
    const shared = rules(withJourney, filmText)
    if (databaseOnly.has(label) || shapeOnly.has(label)) {
      assert.equal(expected, 'refused', label)
      assert.equal(shared, 'accepted', `${label}: the shared rules see a well-formed film`)
    } else {
      assert.equal(shared, expected, label)
    }
  }
  const labels = cases.map(([label]) => label).join(' | ')
  for (const word of ['a length of 0', 'a length of 601', 'a length with a fraction', 'the id in capitals', 'a third key', 'the film empty (null)']) {
    assert.ok(labels.includes(word), word)
  }
})

test('the rollback refuses while a film is stored, and removes the table it added', () => {
  assert.ok(back.includes('DROP TABLE public.project_videos;'))
  assert.ok(back.includes("content ? 'video'"))
  assert.ok(/IF EXISTS \(SELECT 1 FROM public\.project_videos\)/.test(back))
  // It never deletes a row.
  assert.ok(!/\bDELETE\b|\bTRUNCATE\b/i.test(back.replace(/--.*$/gm, '')))
})
