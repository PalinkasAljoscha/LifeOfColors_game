// A puzzle's full rule set, as the notebook shows it. The factory exports `instance.rule_classes` (not hashed; schema/instance.schema.json):
// the rule written out by its neighborhood classes, each
//   { O: [min, max], B: [min, max], G: [min, max], to }
// = the allowed numbers of orange / blue / green neighbors (max null = no upper bound) and the
// field's new state ('U' | 'O' | 'B' | 'G', 'X' = unchanged). The engine never reads it: it plays
// rule.table. So the classes are trusted only when they match that table exactly (every count
// triple in exactly one class, with the table's letter); otherwise ruleClasses returns null and
// the puzzle is shown without a notebook (notebookRules).
//
// For reading, classes that say the same are then merged (mergeClasses): "1 crown -> troll" and
// "2+ crowns -> troll" are shown as "1+ crowns -> troll". Display only; the catalog keeps the classes.

import { TABLE_ORDER } from './engine.js'

const STATES = ['U', 'O', 'B', 'G', 'X']
const COLORS = ['O', 'B', 'G']

const isBound = (b) => Array.isArray(b) && b.length === 2 && Number.isInteger(b[0]) && b[0] >= 0 &&
  (b[1] === null || (Number.isInteger(b[1]) && b[1] >= b[0]))
const inside = (v, [lo, hi]) => v >= lo && (hi === null || v <= hi)

const sameBound = (a, b) => a[0] === b[0] && a[1] === b[1]

/** Two classes as one, or null: the same new state, the same counts of two colors, and counts of
 *  the third that join up to an at-least count ('1' and '2+' -> '1+'). Never merged: "none of it"
 *  with some (a color left out of a card means none of it), and counts that would give a closed
 *  range ('1' and '2' -> '1–2', a label no card uses). */
function joined(a, b) {
  if (a.to !== b.to) return null
  const differ = COLORS.filter((k) => !sameBound(a[k], b[k]))
  if (differ.length !== 1) return null
  const k = differ[0]
  const [low, high] = a[k][0] < b[k][0] ? [a[k], b[k]] : [b[k], a[k]]
  if (low[0] === 0 || high[1] !== null || low[1] === null || low[1] + 1 !== high[0]) return null
  return { ...a, [k]: [low[0], null] }
}

/** The same rule in fewer classes: joins pairs (see joined) until none is left. */
export function mergeClasses(classes) {
  const out = [...classes]
  for (let i = 0; i < out.length; i += 1) {
    for (let j = i + 1; j < out.length; j += 1) {
      const both = joined(out[i], out[j])
      if (!both) continue
      out[i] = both
      out.splice(j, 1)
      i = -1            // the joined class may join another one: start over
      break
    }
  }
  return out
}

/** The puzzle's rule classes that change a field, merged where they say the same, checked against its table and sorted for
 *  reading (fewest neighbor colors first; then orange, blue, green; then the smaller counts), or
 *  null when the puzzle has none or they do not match the table. Each: { key, O, B, G, to }. */
export function ruleClasses(inst) {
  const classes = inst?.rule_classes
  const table = inst?.rule?.table
  if (!Array.isArray(classes) || classes.length === 0 || typeof table !== 'string' || table.length !== TABLE_ORDER.length) return null
  if (!classes.every((c) => c && COLORS.every((k) => isBound(c[k])) && STATES.includes(c.to))) return null
  for (let i = 0; i < TABLE_ORDER.length; i += 1) {
    const [o, b, g] = TABLE_ORDER[i]
    const hits = classes.filter((c) => inside(o, c.O) && inside(b, c.B) && inside(g, c.G))
    if (hits.length !== 1 || hits[0].to !== table[i]) return null
  }
  const present = (c) => COLORS.map((k) => (c[k][1] === 0 ? 0 : 1))
  const order = (c) => [present(c).reduce((a, v) => a + v, 0), ...present(c).map((v) => 1 - v), ...COLORS.map((k) => c[k][0])]
  return mergeClasses(classes.filter((c) => c.to !== 'X'))
    .map((c, i) => ({ key: `c${i}`, O: c.O, B: c.B, G: c.G, to: c.to }))
    .sort((a, b) => {
      const x = order(a), y = order(b)
      for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) return x[i] - y[i]
      return 0
    })
}

/** What the game screen's notebook shows: the puzzle's rules (ruleClasses), or null = no notebook at
 *  all: the puzzles the factory marked with no_notebook, and old retired ones without usable classes. */
export function notebookRules(inst) {
  return inst?.no_notebook ? null : ruleClasses(inst)
}

/** The rule (of ruleClasses) that a move used, from the changed field's neighbors
 *  counts = { O, B, G } (engine/training.js observation); null if none fits. */
export function usedRule(rules, counts) {
  return rules?.find((c) => COLORS.every((k) => inside(counts[k], c[k]))) ?? null
}

/** How a class's count of one color is written: null (none of it -- left out, as in an
 *  observation), { exact: n } or { label: '2+' | '1–3' | '0+' }. */
export function countLabel([lo, hi]) {
  if (hi === 0) return null
  if (hi === lo) return { exact: lo }
  return { label: hi === null ? `${lo}+` : `${lo}–${hi}` }
}
