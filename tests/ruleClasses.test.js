// The notebook's full rule set (src/engine/ruleClasses.js): classes are trusted only when they
// match the puzzle's rule table.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ruleClasses, mergeClasses, countLabel, notebookRules, usedRule } from '../src/engine/ruleClasses.js'
import { TABLE_ORDER, isPlayable } from '../src/engine/engine.js'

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

test('notebookRules: none for a puzzle without a notebook', () => {
  assert.equal(notebookRules(inst(CLASSES)).length, 9)
  assert.equal(notebookRules({ ...inst(CLASSES), no_notebook: true }), null)
  assert.equal(notebookRules(inst([])), null)
})

test('usedRule: the shown rule a move used, also a merged one', () => {
  const rules = ruleClasses(inst(CLASSES))
  assert.deepEqual(usedRule(rules, { O: 0, B: 3, G: 0 }), rules.find((c) => c.B[0] === 1 && c.G[1] === 0))
  assert.equal(usedRule(rules, { O: 1, B: 1, G: 0 }), null)      // changes nothing: not in the notebook
  assert.equal(usedRule(null, { O: 1, B: 0, G: 0 }), null)
})

test('count labels: none left out, exact numbers, open and closed ranges', () => {
  assert.equal(countLabel([0, 0]), null)
  assert.deepEqual(countLabel([2, 2]), { exact: 2 })
  assert.deepEqual(countLabel([1, null]), { label: '1+' })
  assert.deepEqual(countLabel([1, 3]), { label: '1–3' })
  assert.deepEqual(countLabel([0, null]), { label: '0+' })
})

const only = (G, to, more = {}) => ({ O: [0, 0], B: [0, 0], G, to, ...more })

test('classes that say the same are merged to an at-least count', () => {
  assert.deepEqual(mergeClasses([only([1, 1], 'O'), only([2, null], 'O')]), [only([1, null], 'O')])
  assert.deepEqual(mergeClasses([only([2, null], 'O'), only([1, 1], 'O')]), [only([1, null], 'O')])
  // three in a row, in any order
  assert.deepEqual(mergeClasses([only([1, 1], 'O'), only([2, 2], 'O'), only([3, null], 'O')]), [only([1, null], 'O')])
  // with another color that is the same in both
  const B = [1, null]
  assert.deepEqual(mergeClasses([only([1, 1], 'O', { B }), only([2, null], 'O', { B })]), [only([1, null], 'O', { B })])
})

test('not merged: another result, other neighbors, none of it, a closed range', () => {
  const kept = (...classes) => assert.deepEqual(mergeClasses(classes), classes)
  kept(only([1, 1], 'O'), only([2, null], 'B'))
  kept(only([1, 1], 'O'), only([2, null], 'O', { B: [1, null] }))
  kept(only([0, 0], 'O'), only([1, null], 'O'))
  kept(only([1, 1], 'O'), only([2, 2], 'O'), only([3, null], 'B'))
  kept(only([1, 1], 'O'), only([3, null], 'O'))
})

test('catalog: every shown rule set is exactly the rule table, with no closed range', () => {
  const dir = new URL('../public/catalog/', import.meta.url)
  const index = JSON.parse(readFileSync(new URL('index.json', dir)))
  const all = JSON.parse(readFileSync(new URL(index.file, dir))).instances.filter(isPlayable)
  for (const p of all) {
    const shown = ruleClasses(p)
    if (!shown) { assert.ok(p.retired, `${p.name}: a live puzzle needs its rules`); continue }
    assert.equal(new Set(shown.map((c) => c.key)).size, shown.length, p.name)
    TABLE_ORDER.forEach(([o, b, g], i) => {
      const hits = shown.filter((c) => inside(o, c.O) && inside(b, c.B) && inside(g, c.G))
      // unchanged fields are left out; every other one is in exactly one shown class
      assert.deepEqual(hits.map((c) => c.to), p.rule.table[i] === 'X' ? [] : [p.rule.table[i]], `${p.name} ${o},${b},${g}`)
    })
    for (const c of shown) for (const k of ['O', 'B', 'G']) assert.ok(c[k][1] === null || c[k][1] === c[k][0], p.name)
  }
})
