// The workshop scenes (src/workshops.js): every castle gets a scene, every scene is complete, and
// the current catalog's castles fit into their scenes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { WORKSHOPS, WORKSHOP_WIDTH, WORKSHOP_HEIGHT, STOPPERS, STOPPER_SHADES, workshopFor, placePuzzles, fitToScenes, potionLook, isLying, spreadSlots, emptySlots, bottomSlots } from '../src/workshops.js'
import { assignCastles, CASTLE_COUNT, TUTORIAL_CASTLE } from '../src/engine/castles.js'
import { parseLevelGraph } from '../src/engine/levelGraph.js'
import { palette } from '../src/theme.js'
import { WILDCARDS } from '../src/wildcards.js'

test('every scene has its picture, its rail colour and places inside the picture', () => {
  assert.equal(new Set(WORKSHOPS.map((s) => s.key)).size, WORKSHOPS.length)
  for (const scene of WORKSHOPS) {
    assert.ok(existsSync(new URL(`../src/assets/workshops/${scene.key}.svg`, import.meta.url)), `${scene.key}: picture missing`)
    assert.match(palette[scene.rail] ?? '', /^#[0-9a-f]{6}$/, `${scene.key}: rail colour ${scene.rail}`)
    assert.ok(scene.slots.length >= 30, `${scene.key}: slots`)
    for (const [x, y] of scene.slots) {
      assert.ok(x > 20 && x < WORKSHOP_WIDTH - 20 && y > 200 && y < WORKSHOP_HEIGHT, `${scene.key}: slot ${x},${y}`)
    }
    if (scene.banner) assert.ok(scene.banner.maxW > 100 && scene.banner.size > 10)
  }
  assert.equal(WORKSHOPS.filter((s) => s.banner).length, 1, 'only one scene carries the "Vita Colorum" motto')
  assert.equal(WORKSHOPS.filter((s) => s.window).length, 1, 'one scene has a window for the bat')
  for (let k = 1; k <= STOPPER_SHADES; k++) assert.ok(palette[`wsWax${k}`] && palette[`wsCloth${k}`], `shade ${k}`)
})

test('castles walk through the scenes; neighbours differ', () => {
  for (let c = 1; c < CASTLE_COUNT; c++) {
    assert.ok(WORKSHOPS.includes(workshopFor(c)))
    if (c > 1) assert.notEqual(workshopFor(c), workshopFor(c - 1))
  }
  assert.equal(workshopFor(1), WORKSHOPS[0])
  assert.equal(workshopFor(WORKSHOPS.length + 1), WORKSHOPS[0])
})

test('every castle of the current catalog fits its scene, each puzzle exactly once', () => {
  const { instances } = JSON.parse(readFileSync(new URL('../public/catalog/puzzles.json', import.meta.url)))
  // as many castles as the app shows: the shipped level graph's sites, else CASTLE_COUNT
  const graph = new URL('../public/catalog/level_graph.json', import.meta.url)
  const count = existsSync(graph) ? parseLevelGraph(JSON.parse(readFileSync(graph))).count : CASTLE_COUNT
  for (const { castle, pool } of assignCastles(instances.filter((i) => !i.retired), count)) {
    if (castle === TUTORIAL_CASTLE) continue
    const scene = workshopFor(castle)
    const placed = placePuzzles(scene, pool)
    assert.ok(placed, `castle ${castle}: ${pool.length} puzzles, ${scene.slots.length} places in ${scene.key}`)
    assert.deepEqual(new Set(placed.map((p) => p.inst)), new Set(pool))
    assert.equal(new Set(placed.map((p) => p.slot)).size, pool.length)
  }
})

test('fewer puzzles than places: spread over the scene, the rest are empty test tubes', () => {
  const scene = WORKSHOPS[0]
  const pool = Array.from({ length: 18 }, (_, k) => ({ id: `p${k}`, board: {} }))
  const placed = placePuzzles(scene, pool, 7)
  assert.deepEqual(placed.map((p) => p.inst), pool)
  const order = placed.map((p) => scene.slots.indexOf(p.slot))
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'puzzles keep the slot order')
  assert.equal(new Set(order).size, 18)
  const above = scene.slots.length - scene.bottom
  assert.ok(order[0] <= above / 18 + 1 && order[17] >= above - above / 18 - 1, 'spread to both ends of the rows above')
  assert.ok(order[17] < above, 'the bottom row is only for puzzles without a notebook')
  const empty = emptySlots(scene, placed)
  assert.equal(empty.length, scene.slots.length - 18)
  assert.ok(empty.every((s) => !placed.some((p) => p.slot === s)))
  assert.deepEqual(placePuzzles(scene, pool, 7), placed, 'the same castle looks the same every visit')
  assert.deepEqual(spreadSlots(scene, scene.slots.length, 3), scene.slots)
})

test('fitToScenes: a castle keeps at most as many puzzles as its scene has places', () => {
  const make = (n, tag) => Array.from({ length: n }, (_, k) => ({ id: `${tag}${k}` }))
  const room = (c) => workshopFor(c).slots.length
  const castles = [
    { castle: 0, pool: make(60, 't') },                 // the training castle has no scene: never cut
    { castle: 1, pool: make(room(1) + 3, 'a') },
    { castle: 2, pool: make(room(2), 'b') },
    { castle: 3, pool: make(5, 'c') },
  ]
  const { castles: fitted, skipped } = fitToScenes(castles)
  assert.deepEqual(fitted.map((c) => c.pool.length), [60, room(1), room(2), 5])
  assert.deepEqual(fitted[1].pool, castles[1].pool.slice(0, room(1)), 'the first (easiest) stay, in order')
  assert.deepEqual(skipped, [{ castle: 1, ids: castles[1].pool.slice(room(1)).map((p) => p.id) }])
  assert.equal(castles[1].pool.length, room(1) + 3, 'the given list is not changed')
  for (const { castle, pool } of fitted.slice(1)) assert.ok(placePuzzles(workshopFor(castle), pool, castle))
})

test('bottomSlots: the lowest row of every scene, the whole table in the tower', () => {
  for (const scene of WORKSHOPS) {
    const bottom = bottomSlots(scene)
    assert.ok(bottom.length >= 4, scene.key)
    const above = scene.slots.filter((s) => !bottom.includes(s))
    if (scene.slots.some(isLying)) {
      assert.ok(bottom.every(isLying) && !above.some(isLying), scene.key)
    } else {
      assert.ok(Math.min(...bottom.map((s) => s[1])) > Math.max(...above.map((s) => s[1])), scene.key)
    }
  }
})

test('placePuzzles: the puzzles without a notebook stand in the bottom row, and only they', () => {
  for (const scene of WORKSHOPS) {
    const total = scene.slots.length, bottom = new Set(bottomSlots(scene))
    // without a notebook: every second puzzle, until the bottom row is full
    let left = scene.bottom
    const pool = Array.from({ length: total }, (_, k) => ({ id: `p${k}`, ...(k % 2 === 1 && left-- > 0 ? { no_notebook: true } : {}) }))
    for (const some of [pool, pool.slice(0, total - 1), pool.slice(0, 20)]) {
      const placed = placePuzzles(scene, some, 3)
      assert.equal(new Set(placed.map((p) => p.slot)).size, some.length)
      for (const { inst, slot } of placed) assert.equal(bottom.has(slot), Boolean(inst.no_notebook), `${scene.key} ${inst.id}`)
    }
  }
  // too many puzzles
  assert.equal(placePuzzles(WORKSHOPS[3], Array.from({ length: WORKSHOPS[3].slots.length + 1 }, (_, k) => ({ id: `p${k}` }))), null)
  // a catalog that does not match the scene (none marked, or too many): nothing is lost
  for (const marked of [0, 12]) {
    const pool = Array.from({ length: 34 }, (_, k) => ({ id: `p${k}`, no_notebook: k < marked }))
    assert.equal(new Set(placePuzzles(WORKSHOPS[0], pool).map((p) => p.slot)).size, 34)
  }
})

test('the catalog marks exactly the bottom row of every place as puzzles without a notebook', (t) => {
  const { instances } = JSON.parse(readFileSync(new URL('../public/catalog/puzzles.json', import.meta.url)))
  const live = instances.filter((i) => !i.retired)
  // a catalog from before 2026-12-30 has none; the app then shows the notebook everywhere
  if (!live.some((i) => i.no_notebook)) return t.skip('this catalog marks no puzzles (exported before no_notebook)')
  const count = new Map()
  for (const i of live) {
    if (!i.site) { assert.ok(!i.no_notebook, `${i.id}: no_notebook without a place`); continue }
    assert.ok(i.training_position === undefined || !i.no_notebook, `${i.id}: training`)
    count.set(i.site, (count.get(i.site) ?? 0) + (i.no_notebook ? 1 : 0))
  }
  for (const [site, n] of count) assert.equal(n, workshopFor(site).bottom, `place ${site}`)
  for (const { level, puzzle } of WILDCARDS) {
    assert.ok(!live.find((i) => i.id === puzzle)?.no_notebook, `wildcard of place ${level}`)
  }
  return undefined
})

test('potionLook depends only on the puzzle id', () => {
  const scene = WORKSHOPS[0]
  assert.deepEqual(potionLook('abc', scene, false, false), potionLook('abc', scene, false, false))
  const looks = Array.from({ length: 300 }, (_, k) => potionLook(`id-${k}`, scene, false, k % 4 === 0))
  for (const l of looks) {
    assert.ok(STOPPERS.includes(l.stopper))
    assert.ok(l.shade >= 1 && l.shade <= STOPPER_SHADES)
    assert.ok(Math.abs(l.tilt) <= scene.tilt + 7 && Math.abs(l.dx) <= scene.jitter)
    assert.ok(l.level < -19 && l.level > -53)
  }
  assert.ok(new Set(looks.map((l) => l.stopper)).size === new Set(STOPPERS).size, 'every stopper kind turns up')
  const lively = looks.filter((l) => l.life).length
  assert.ok(lively > 60 && lively < 180, `most potions are still (${lively} of 300 move)`)
  assert.ok(looks.filter((l) => l.life?.kind === 'bolt').length < 60, 'electric flashes are rare')
})
