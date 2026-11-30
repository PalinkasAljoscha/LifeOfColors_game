// The notebook's full rule set (src/engine/ruleClasses.js): classes are trusted only when they
// match the puzzle's rule table.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ruleClasses, countLabel } from '../src/engine/ruleClasses.js'
import { TABLE_ORDER } from '../src/engine/engine.js'

// A rule written out by 10 classes (as the factory exports them), and its 165-letter table.
const CLASSES = [
  { O: [0, 0], B: [0, 0], G: [0, 0], to: 'U' },
  { O: [1, 1], B: [0, 0], G: [0, 0], to: 'U' },
  { O: [0, 0], B: [1, null], G: [0, 0], to: 'O' },
  { O: [0, 0], B: [0, 0], G: [1, null], to: 'G' },
  { O: [1, null], B: [1, null], G: [0, 0], to: 'X' },
  { O: [1, null], B: [0, 0], G: [1, null], to: 'G' },
  { O: [0, 0], B: [1, 1], G: [1, null], to: 'G' },
  { O: [1, null], B: [1, null], G: [1, null], to: 'B' },
  { O: [0, 0], B: [2, null], G: [1, null], to: 'O' },
  { O: [2, null], B: [0, 0], G: [0, 0], to: 'O' },
]
const inside = (v, [lo, hi]) => v >= lo && (hi === null || v <= hi)
const tableOf = (classes) => TABLE_ORDER
  .map(([o, b, g]) => classes.find((c) => inside(o, c.O) && inside(b, c.B) && inside(g, c.G)).to).join('')
const inst = (classes, table = tableOf(CLASSES)) => ({ rule: { table }, rule_classes: classes })

test('matching classes: the ones that change a field, sorted by how many colors they need', () => {
  const out = ruleClasses(inst(CLASSES))
  assert.equal(out.length, 9)                       // the 'X' class is left out
  assert.ok(out.every((c) => c.to !== 'X'))
  assert.deepEqual(out[0], { key: 'c0', O: [0, 0], B: [0, 0], G: [0, 0], to: 'U' })
  assert.deepEqual(out.map((c) => [c.O[0], c.B[0], c.G[0]]),
    [[0, 0, 0], [1, 0, 0], [2, 0, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [0, 2, 1], [1, 1, 1]])
})

test('no classes, or classes that do not match the table: null', () => {
  assert.equal(ruleClasses({ rule: { table: tableOf(CLASSES) } }), null)
  assert.equal(ruleClasses(inst([])), null)
  const wrongResult = CLASSES.map((c, i) => (i === 3 ? { ...c, to: 'B' } : c))
  assert.equal(ruleClasses(inst(wrongResult)), null)
  const gap = CLASSES.filter((_, i) => i !== 1)                       // (1, 0, 0) in no class
  assert.equal(ruleClasses(inst(gap)), null)
  const overlap = [...CLASSES, { O: [1, 1], B: [0, 0], G: [0, 0], to: 'U' }]   // in two classes
  assert.equal(ruleClasses(inst(overlap)), null)
  const badBound = CLASSES.map((c, i) => (i === 0 ? { ...c, O: [1, 0] } : c))
  assert.equal(ruleClasses(inst(badBound)), null)
  assert.equal(ruleClasses(inst(CLASSES, tableOf(CLASSES).slice(1))), null)
})

test('count labels: none left out, exact numbers, open and closed ranges', () => {
  assert.equal(countLabel([0, 0]), null)
  assert.deepEqual(countLabel([2, 2]), { exact: 2 })
  assert.deepEqual(countLabel([1, null]), { label: '1+' })
  assert.deepEqual(countLabel([1, 3]), { label: '1–3' })
  assert.deepEqual(countLabel([0, null]), { label: '0+' })
})
