// The leaderboard's rules (src/engine/leaderboard.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  TOP, MAX_OFFERS, OFFER_EVERY, pointsFor, nameOk, tidyName, freshOffers, shouldOffer, mayOffer, afterOffer,
} from '../src/engine/leaderboard.js'

test('pointsFor: stars times level, training counts nothing', () => {
  assert.equal(pointsFor(new Map([[0, 40], [1, 10], [30, 3]])), 10 + 90)
  assert.equal(pointsFor({ 2: 5, 20: 1 }), 30)
  assert.equal(pointsFor(new Map()), 0)
  assert.equal(pointsFor({ x: 3, 4: -2, 5: 1.5 }), 0)
})

test('names: tidied, 1..12 letters/digits/spaces, no blocked words', () => {
  assert.equal(tidyName('  Ada   Love  '), 'Ada Love')
  assert.ok(nameOk('Ada Love'))
  assert.ok(nameOk('Zoë 42'))
  assert.ok(nameOk('Ünal'))
  assert.ok(!nameOk(''))
  assert.ok(!nameOk('   '))
  assert.ok(!nameOk('abcdefghijklm'))   // 13
  assert.ok(!nameOk('a<b>'))
  assert.ok(!nameOk('x_fuck_x'.replace(/_/g, '')))
})

test('offer: only without a row, in the top 10, every 5 solves, better rank, 3 a visit', () => {
  let s = freshOffers()
  const ask = (solves, rank, hasRow = false) => shouldOffer({ state: s, solves, rank, hasRow })
  assert.equal(ask(OFFER_EVERY - 1, 3), false)        // too few solves
  assert.equal(ask(OFFER_EVERY, TOP + 1), false)      // not in the top 10
  assert.equal(ask(OFFER_EVERY, null), false)         // unknown / beyond 100
  assert.equal(ask(OFFER_EVERY, 3, true), false)      // already has a row
  assert.equal(ask(OFFER_EVERY, 8), true)
  s = afterOffer(s, OFFER_EVERY, 8)
  assert.equal(ask(2 * OFFER_EVERY - 1, 5), false)    // too soon
  assert.equal(ask(2 * OFFER_EVERY, 8), false)        // rank not better
  assert.equal(ask(2 * OFFER_EVERY, 7), true)
  s = afterOffer(afterOffer(s, 10, 7), 15, 6)
  assert.equal(s.offers, MAX_OFFERS)
  assert.equal(ask(100, 1), false)                     // enough for this visit
})

test('mayOffer: the cheap check before asking the server', () => {
  const s = freshOffers()
  assert.equal(mayOffer({ state: s, solves: OFFER_EVERY, points: 10, hasRow: false }), true)
  assert.equal(mayOffer({ state: s, solves: OFFER_EVERY, points: 0, hasRow: false }), false)
  assert.equal(mayOffer({ state: s, solves: OFFER_EVERY, points: 10, hasRow: true }), false)
  assert.equal(mayOffer({ state: s, solves: 1, points: 10, hasRow: false }), false)
})

test('boardRows: the own place goes in at its rank, or after a gap', async () => {
  const { boardRows, TOP } = await import('../src/engine/leaderboard.js')
  const top = Array.from({ length: TOP }, (_, i) => ({ rank: i + 1, name: `p${i + 1}`, points: 1000 - i * 10 }))
  const kinds = (rows) => rows.map((r) => (r.kind === 'row' ? `${r.rank}${r.mine ? '*' : ''}` : `${r.kind}${r.rank ?? ''}`)).join(' ')
  // nothing of the player's own: the top only
  assert.equal(kinds(boardRows({ top, rank: 4, points: 0 })), '1 2 3 4 5 6 7 8 9 10')
  // claim place 4: the field in at 4, the others down one, the 10th drops out
  const r4 = boardRows({ top, rank: 4, points: 975, canClaim: true })
  assert.equal(kinds(r4), '1 2 3 claim4 5 6 7 8 9 10')
  assert.equal(r4[4].name, 'p4')
  // claim place 23: after a gap
  assert.equal(kinds(boardRows({ top, rank: 23, points: 400, canClaim: true })), '1 2 3 4 5 6 7 8 9 10 gap claim23')
  // beyond KEEP: no claim; a row beyond the top: after a gap (rank null = beyond KEEP)
  assert.equal(kinds(boardRows({ top, rank: null, points: 5, canClaim: true })), '1 2 3 4 5 6 7 8 9 10')
  assert.equal(kinds(boardRows({ top, rank: 23, name: 'Ada', points: 400 })), '1 2 3 4 5 6 7 8 9 10 gap 23*')
  assert.equal(kinds(boardRows({ top, rank: null, name: 'Ada', points: 4 })), '1 2 3 4 5 6 7 8 9 10 gap null*')
  // own row already in the top: just the top, framed there
  const mine = top.map((r) => ({ ...r, mine: r.rank === 2 }))
  assert.equal(kinds(boardRows({ top: mine, rank: 2, name: 'p2', points: 990 })), '1 2* 3 4 5 6 7 8 9 10')
  // free places are empty rows: empty board (the claim is place 1), one row, loading (top undefined)
  assert.equal(kinds(boardRows({ top: [], rank: 1, points: 3, canClaim: true })), 'claim1 empty2 empty3 empty4 empty5 empty6 empty7 empty8 empty9 empty10')
  const one = top.slice(0, 1)
  assert.equal(kinds(boardRows({ top: one, rank: 2, points: 3, canClaim: true })), '1 claim2 empty3 empty4 empty5 empty6 empty7 empty8 empty9 empty10')
  assert.equal(kinds(boardRows({ top: one, rank: 1, points: 0 })), '1 empty2 empty3 empty4 empty5 empty6 empty7 empty8 empty9 empty10')
  assert.equal(kinds(boardRows({ top: one.map((r) => ({ ...r, mine: true })), rank: 1, name: 'p1', points: 9 })), '1* empty2 empty3 empty4 empty5 empty6 empty7 empty8 empty9 empty10')
  assert.equal(kinds(boardRows({ top: undefined, rank: undefined, points: 3, canClaim: true })), 'empty1 empty2 empty3 empty4 empty5 empty6 empty7 empty8 empty9 empty10')
})

test("formatPoints: ' between the thousands", async () => {
  const { formatPoints } = await import('../src/engine/leaderboard.js')
  assert.deepEqual([0, 318, 1000, 12405, 1234567].map(formatPoints), ['0', '318', "1'000", "12'405", "1'234'567"])
})
