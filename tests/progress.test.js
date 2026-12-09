// Player progress and the storage opt-in (src/engine/progress.js), with a fake localStorage.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  initProgress, resetProgressForTests, storageConsent, setStorageConsent, recordTried, recordSolved,
  puzzleState, bestStars, progressTotals, recentlyPlayed, hasActivity, recordWildcard, HISTORY_MAX, castleStars, seedCastleStars, STORAGE_CONSENT_KEY, PROGRESS_KEY, CONSENT_GRANTED, CONSENT_DENIED,
} from '../src/engine/progress.js'

function fakeStorage(initial = {}) {
  const m = new Map(Object.entries(initial))
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  }
}

let store
beforeEach(() => {
  resetProgressForTests()
  store = fakeStorage()
  initProgress(store)
})

test('nothing is written to the browser before the player opts in', () => {
  assert.equal(storageConsent(), null)
  recordTried('a')
  recordSolved('a', 4)
  assert.equal(store.map.size, 0)
  assert.equal(puzzleState('a'), 'solved')          // still tracked for this visit
})

test('opting in saves this visit and everything after it', () => {
  recordSolved('a', 3)
  setStorageConsent(CONSENT_GRANTED)
  assert.equal(store.getItem(STORAGE_CONSENT_KEY), CONSENT_GRANTED)
  assert.deepEqual(JSON.parse(store.getItem(PROGRESS_KEY)), { v: 2, p: { a: 3 }, c: {} })
  recordTried('b')
  assert.deepEqual(JSON.parse(store.getItem(PROGRESS_KEY)).p, { a: 3, b: 't' })
})

test('declining stores only the answer; withdrawing deletes saved progress', () => {
  setStorageConsent(CONSENT_DENIED)
  recordSolved('a', 5)
  assert.deepEqual([...store.map.keys()], [STORAGE_CONSENT_KEY])
  setStorageConsent(CONSENT_GRANTED)
  assert.ok(store.getItem(PROGRESS_KEY))
  setStorageConsent(CONSENT_DENIED)
  assert.equal(store.getItem(PROGRESS_KEY), null)
  assert.equal(store.getItem(STORAGE_CONSENT_KEY), CONSENT_DENIED)
})

test('saved progress comes back in the next visit, only with consent', () => {
  const saved = fakeStorage({ [STORAGE_CONSENT_KEY]: CONSENT_GRANTED, [PROGRESS_KEY]: JSON.stringify({ v: 1, p: { a: 2, b: 't' } }) })
  resetProgressForTests()
  initProgress(saved)
  assert.equal(storageConsent(), CONSENT_GRANTED)
  assert.equal(bestStars('a'), 2)
  assert.equal(puzzleState('b'), 'played')

  // progress left over without consent (e.g. consent value cleared) is ignored and removed
  const stray = fakeStorage({ [PROGRESS_KEY]: JSON.stringify({ v: 1, p: { a: 2 } }) })
  resetProgressForTests()
  initProgress(stray)
  assert.equal(puzzleState('a'), null)
  assert.equal(stray.getItem(PROGRESS_KEY), null)
})

test('a puzzle keeps its BEST rating; totals count at most 5 stars per puzzle', () => {
  assert.deepEqual(recordSolved('a', 2), { previousBest: null, best: 2, newBest: false, gained: 2 })
  assert.deepEqual(recordSolved('a', 4), { previousBest: 2, best: 4, newBest: true, gained: 2 })
  assert.deepEqual(recordSolved('a', 1), { previousBest: 4, best: 4, newBest: false, gained: 0 })
  recordSolved('a', 5)
  recordSolved('a', 5)
  recordSolved('b', 3)
  recordSolved('c', null)              // no rating for this puzzle: solved, 0 stars
  recordTried('d')
  recordTried('a')                     // re-opening a solved puzzle keeps it solved
  assert.deepEqual(progressTotals(), { solved: 3, stars: 8, tried: 4 })
  assert.deepEqual(progressTotals(['a', 'd', 'x']), { solved: 1, stars: 5, tried: 2 })
  assert.equal(puzzleState('c'), 'solved')
  assert.equal(bestStars('c'), 0)
  assert.equal(bestStars('d'), null)
})

test('corrupt or foreign stored data is ignored, storage errors never break the game', () => {
  const bad = fakeStorage({ [STORAGE_CONSENT_KEY]: CONSENT_GRANTED,
    [PROGRESS_KEY]: JSON.stringify({ v: 1, p: { a: 9, b: 'x', c: 3 } }) })
  resetProgressForTests()
  initProgress(bad)
  assert.deepEqual(progressTotals(), { solved: 1, stars: 3, tried: 1 })

  const broken = { getItem() { throw new Error('blocked') }, setItem() { throw new Error('full') }, removeItem() { throw new Error('x') } }
  resetProgressForTests()
  initProgress(broken)
  setStorageConsent(CONSENT_GRANTED)
  recordSolved('a', 5)
  assert.equal(bestStars('a'), 5)
})

test('castle stars: only the gain in a best rating is added, to the castle the puzzle is in now', () => {
  recordSolved('a', 2, 3)
  recordSolved('a', 2, 3)              // no new best: nothing added
  recordSolved('a', 5, 3)              // +3
  assert.equal(castleStars(3), 5)
  // the puzzle moved to castle 4 (new catalog): its stars stay with it, castle 3 keeps its counter
  recordSolved('a', 5, 4)
  assert.equal(castleStars(3), 5)
  assert.equal(castleStars(4), 0)
  // new puzzles in castle 3 keep adding: the counter can exceed 5 x its current puzzles
  recordSolved('b', 4, 3)
  recordSolved('c', null, 3)           // solved without a rating: nothing to add
  assert.equal(castleStars(3), 9)
  recordSolved('d', 4)                 // no castle given: no counter changes
  assert.equal(castleStars(3) + castleStars(4), 9)
})

test('castle stars are saved with consent and come back next visit', () => {
  setStorageConsent(CONSENT_GRANTED)
  recordSolved('a', 4, 2)
  assert.deepEqual(JSON.parse(store.getItem(PROGRESS_KEY)), { v: 2, p: { a: 4 }, c: { 2: 4 } })
  const saved = fakeStorage(Object.fromEntries(store.map))
  resetProgressForTests()
  initProgress(saved)
  assert.equal(castleStars(2), 4)
  seedCastleStars([{ castle: 2, pool: [{ id: 'a' }, { id: 'b' }] }])   // current progress: no-op
  assert.equal(castleStars(2), 4)
})

test('v1 progress (no castle counters) is converted once from the current castles', () => {
  const v1 = fakeStorage({ [STORAGE_CONSENT_KEY]: CONSENT_GRANTED, [PROGRESS_KEY]: JSON.stringify({ v: 1, p: { a: 3, b: 5, c: 't' } }) })
  resetProgressForTests()
  initProgress(v1)
  assert.equal(castleStars(1), 0)
  const castles = [{ castle: 0, pool: [] }, { castle: 1, pool: [{ id: 'a' }, { id: 'c' }] }, { castle: 2, pool: [{ id: 'b' }] }]
  seedCastleStars(castles)
  assert.equal(castleStars(1), 3)
  assert.equal(castleStars(2), 5)
  assert.deepEqual(JSON.parse(v1.getItem(PROGRESS_KEY)).c, { 1: 3, 2: 5 })
  recordSolved('b', 5, 2)
  seedCastleStars(castles)                                           // only once
  assert.equal(castleStars(2), 5)
})

test('recently played: newest first, no duplicates, at most HISTORY_MAX', () => {
  recordTried('a'); recordTried('b'); recordTried('a')
  assert.deepEqual(recentlyPlayed(), ['a', 'b'])
  for (let i = 0; i < HISTORY_MAX + 5; i++) recordTried(`x${i}`)
  const h = recentlyPlayed()
  assert.equal(h.length, HISTORY_MAX)
  assert.equal(h[0], `x${HISTORY_MAX + 4}`)
  assert.equal(puzzleState('a'), 'played')        // dropping out of the history keeps the progress
})

test('recently played is saved only with consent and comes back next visit', () => {
  recordTried('a'); recordTried('b')
  assert.equal(store.map.size, 0)
  setStorageConsent(CONSENT_GRANTED)
  assert.deepEqual(JSON.parse(store.getItem(PROGRESS_KEY)).h, ['b', 'a'])
  resetProgressForTests()
  initProgress(store)
  recordTried('c')                                 // this visit's play goes in front
  assert.deepEqual(recentlyPlayed(), ['c', 'b', 'a'])
  setStorageConsent(CONSENT_DENIED)
  assert.equal(store.getItem(PROGRESS_KEY), null)
})

test('hasActivity: false on a first visit, true once anything was played or saved', () => {
  assert.equal(hasActivity(), false)
  recordTried('a')
  assert.equal(hasActivity(), true)
  resetProgressForTests()
  initProgress(fakeStorage())
  recordWildcard([3])
  assert.equal(hasActivity(), true)
  // saved progress from an earlier visit counts too
  resetProgressForTests()
  initProgress(fakeStorage({ [STORAGE_CONSENT_KEY]: CONSENT_GRANTED, [PROGRESS_KEY]: JSON.stringify({ v: 2, p: { x: 3 }, c: { 1: 3 } }) }))
  assert.equal(hasActivity(), true)
})

test('notebook setting: default, kept for the visit, saved only with consent', async () => {
  const { notebookMode, setNotebookMode, NOTEBOOK_DEFAULT } = await import('../src/engine/progress.js')
  assert.equal(notebookMode(), NOTEBOOK_DEFAULT)
  setNotebookMode('rules')
  assert.equal(notebookMode(), 'rules')
  assert.equal(store.map.size, 0)                              // nothing stored before opting in
  setStorageConsent(CONSENT_GRANTED)
  assert.deepEqual(JSON.parse(store.getItem(PROGRESS_KEY)).s, { nb: 'rules' })
  setNotebookMode(NOTEBOOK_DEFAULT)
  assert.equal(JSON.parse(store.getItem(PROGRESS_KEY)).s, undefined)   // default: not written
  assert.throws(() => setNotebookMode('loud'))
})

test('notebook setting comes back in the next visit; unknown values are ignored', async () => {
  const { notebookMode, NOTEBOOK_DEFAULT } = await import('../src/engine/progress.js')
  const saved = fakeStorage({ [STORAGE_CONSENT_KEY]: CONSENT_GRANTED,
    [PROGRESS_KEY]: JSON.stringify({ v: 2, p: {}, c: {}, s: { nb: 'off' } }) })
  resetProgressForTests()
  initProgress(saved)
  assert.equal(notebookMode(), 'off')
  const odd = fakeStorage({ [STORAGE_CONSENT_KEY]: CONSENT_GRANTED,
    [PROGRESS_KEY]: JSON.stringify({ v: 2, p: {}, c: {}, s: { nb: 'loud' } }) })
  resetProgressForTests()
  initProgress(odd)
  assert.equal(notebookMode(), NOTEBOOK_DEFAULT)
})

test('leaderboard row: kept for the visit, saved only with consent; solves counted, never stored', async () => {
  const { leaderboardRow, setLeaderboardRow, solvesThisVisit, allCastleStars } = await import('../src/engine/progress.js')
  resetProgressForTests()
  const store = fakeStorage()
  initProgress(store)
  const key = '0123456789abcdef0123456789abcdef'
  setLeaderboardRow({ key, name: 'Ada' })
  assert.deepEqual(leaderboardRow(), { key, name: 'Ada' })
  assert.equal((store.getItem(PROGRESS_KEY) ?? '').includes(key), false)      // no consent: not stored
  recordSolved('a', 4, 3)
  assert.equal(solvesThisVisit(), 1)
  assert.equal(allCastleStars().get(3), 4)
  setStorageConsent(CONSENT_GRANTED)
  assert.deepEqual(JSON.parse(store.getItem(PROGRESS_KEY)).l, { k: key, n: 'Ada' })
  // a new visit reads it back
  resetProgressForTests()
  initProgress(store)
  assert.deepEqual(leaderboardRow(), { key, name: 'Ada' })
  assert.equal(solvesThisVisit(), 0)
  setLeaderboardRow(null)
  assert.equal(leaderboardRow(), null)
  assert.equal(JSON.parse(store.getItem(PROGRESS_KEY)).l, undefined)
})
