// How today's website rules may differ from the frozen rules of an applied
// migration (W4, W5 and later): fields may be added (optional ones), a list
// may make room for more entries, a size limit may grow. Nothing else: an
// applied migration's rules stay valid for everything they accepted.
// Used by the database-free tests of the generators; never by the
// generators themselves (they read their frozen inputs only).
import { websitePageSpecs } from '../../shared/websiteContentSpec.js'

// Today's rules as plain data, in the shape of a frozen inputs file.
export function liveSpecs() {
  return JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(websitePageSpecs).map(([key, spec]) => [key, {
    maxBytes: spec.maxBytes, fields: spec.fields, optional: spec.optional ?? [],
  }]))))
}

// Whether a live rule is the frozen one, or the same list with room for
// more entries (same kind, same fewest entries, same rules for an entry).
export function isSameOrWider(frozenRule, liveRule) {
  if (JSON.stringify(frozenRule) === JSON.stringify(liveRule)) return true
  return Array.isArray(liveRule) && (frozenRule[0] === 'o' || frozenRule[0] === 'l') && liveRule[0] === frozenRule[0]
    && liveRule.length === frozenRule.length && liveRule[1] === frozenRule[1] && liveRule[2] > frozenRule[2]
    && JSON.stringify(liveRule.slice(3)) === JSON.stringify(frozenRule.slice(3))
}

// Today's rules with the room of a frozen set: every list the frozen rules
// know keeps its frozen most entries, every document its frozen size limit.
// What these refuse, today's rules refuse too unless only the later room
// lets it in.
export function withRoomOf(frozenSpecs) {
  const live = liveSpecs()
  return Object.fromEntries(Object.entries(live).map(([key, spec]) => {
    const frozen = frozenSpecs[key]
    if (!frozen) return [key, spec]
    const fields = Object.fromEntries(Object.entries(spec.fields).map(([name, rule]) => [name,
      Object.hasOwn(frozen.fields, name) && isSameOrWider(frozen.fields[name], rule) ? frozen.fields[name] : rule]))
    return [key, { ...spec, maxBytes: frozen.maxBytes, fields }]
  }))
}
