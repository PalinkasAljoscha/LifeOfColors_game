// The leaderboard (one board for everybody): pure rules, tested in tests/leaderboard.test.js.
// The server side is leaderboard/schema.sql, the calls src/leaderboard/api.js, the screens
// components/LeaderboardDialog.jsx; the flow (when the offer comes) is HomeScreen's.
//
//   points   every star counts its place's level number: a star from level 30 = 30 points (the
//            training castle, level 0, counts nothing). From the per-place star counters
//            (engine/progress.js), which only ever grow.
//   board    the server keeps the best KEEP rows and shows TOP of them; a player outside the top
//            TOP sees their own rank up to KEEP ("You: #37").
//   row      a player's row is updated, not copied: entering a name returns a key that the game
//            keeps (for the visit, or saved with the progress) and sends with later points.
//   offer    the board offers itself (when going back to the map) only to players without a row,
//            whose points would make the top TOP, after OFFER_EVERY solved puzzles since the last
//            offer (counted from the visit's start), only when their rank improved since then,
//            and at most MAX_OFFERS times a visit. The 🏆 button is always there.

export const TOP = 10
export const KEEP = 100
export const OFFER_EVERY = 5
export const MAX_OFFERS = 3
export const NAME_MAX = 12

/** Points for per-place star counters: Map or object { castle: stars }. */
export function pointsFor(counts) {
  const pairs = counts instanceof Map ? [...counts] : Object.entries(counts ?? {})
  let sum = 0
  for (const [c, stars] of pairs) {
    const level = Number(c)
    if (Number.isInteger(level) && level > 0 && Number.isInteger(stars) && stars > 0) sum += level * stars
  }
  return sum
}

// A few words a public name must not contain (lower case, letters only; also inside a name).
const BLOCKED = ['fuck', 'shit', 'cunt', 'nazi', 'hitler', 'nigg', 'fick', 'hure', 'fotze', 'wichs', 'merde', 'putain', 'salope', 'connard']

/** The name as it is sent: spaces squeezed and trimmed. */
export const tidyName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim()

/** Is this (tidied) name allowed? 1..NAME_MAX letters, digits and spaces, no blocked word. */
export function nameOk(name) {
  const n = tidyName(name)
  if (n.length < 1 || n.length > NAME_MAX) return false
  if (!/^[\p{L}\p{N} ]+$/u.test(n)) return false
  const plain = n.toLowerCase().replace(/[^\p{L}]/gu, '')
  return !BLOCKED.some((w) => plain.includes(w))
}

/** The visit's offer bookkeeping (in memory only). */
export const freshOffers = () => ({ offers: 0, solvesAtOffer: 0, rankAtOffer: null })

/** Should the board offer itself now? solves = puzzles solved this visit; rank = the rank the
 *  player's points would take (null = beyond KEEP, or unknown); hasRow = the player has a row. */
export function shouldOffer({ state, solves, rank, hasRow }) {
  if (hasRow || rank === null || rank === undefined || rank > TOP) return false
  if (state.offers >= MAX_OFFERS) return false
  if (solves - state.solvesAtOffer < OFFER_EVERY) return false
  return state.rankAtOffer === null || rank < state.rankAtOffer
}

/** Worth asking the server for the rank at all? (The cheap part of shouldOffer.) */
export function mayOffer({ state, solves, points, hasRow }) {
  return !hasRow && points > 0 && state.offers < MAX_OFFERS && solves - state.solvesAtOffer >= OFFER_EVERY
}

/** The offer was shown: the bookkeeping after it. */
export const afterOffer = (state, solves, rank) => ({ offers: state.offers + 1, solvesAtOffer: solves, rankAtOffer: rank })

/** Points as the board writes them: ' between the thousands, in every language (1240 -> 1'240). */
export const formatPoints = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, "'")

/** The rows the pop-up lists (no other text): the top TOP rows, and the player's own place --
 *  `entry` = the player's own row or the name field to claim the place their points take.
 *  top = fetchTop's rows; rank = fetchRank's (own row left out; null = beyond KEEP);
 *  name = the player's row name (null = no row); canClaim = may enter a name now.
 *  Inside the top TOP the entry goes in at its rank and the rows below move down one (the last
 *  one drops out); further down it follows a gap. A row already in the top (mine) is the entry.
 *  All TOP places are always listed: the free ones as empty rows (also while loading).
 *  Items: { kind: 'row', rank, name, points, mine } | { kind: 'gap' } |
 *  { kind: 'empty', rank } | { kind: 'claim', rank, points } (rank null = beyond KEEP: shown as KEEP+). */
export function boardRows({ top, rank, name = null, points = 0, canClaim = false }) {
  const rows = (top ?? []).map((r) => ({ kind: 'row', rank: r.rank, name: r.name, points: r.points, mine: Boolean(r.mine) }))
  if (rows.some((r) => r.mine)) return withEmpty(rows)
  let entry = null
  if (canClaim && Number.isInteger(rank)) entry = { kind: 'claim', rank, points }
  else if (name !== null && points > 0 && rank !== undefined) entry = { kind: 'row', rank, name, points, mine: true }
  if (!entry) return withEmpty(rows)
  if (Number.isInteger(entry.rank) && entry.rank <= TOP) {
    const above = rows.filter((r) => r.rank < entry.rank)
    const below = rows.filter((r) => r.rank >= entry.rank).map((r) => ({ ...r, rank: r.rank + 1 }))
    return withEmpty([...above, entry, ...below].slice(0, TOP))
  }
  return [...withEmpty(rows), { kind: 'gap' }, entry]
}

/** The rows, filled up to TOP with the free places. */
function withEmpty(rows) {
  const free = Math.max(0, TOP - rows.length)
  return [...rows, ...Array.from({ length: free }, (_, i) => ({ kind: 'empty', rank: rows.length + i + 1 }))]
}
