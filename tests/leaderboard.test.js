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
