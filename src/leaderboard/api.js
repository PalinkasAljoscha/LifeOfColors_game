// Calls to the leaderboard's three database functions (leaderboard/schema.sql) with the same
// Supabase project and public key as telemetry. Sends only what the board needs: a name, points,
// and the row's key. Every call resolves (null on any failure): the leaderboard must never break
// the game.

const ENVV = import.meta.env ?? {}
const URL_ = ENVV.VITE_SUPABASE_URL
const KEY = ENVV.VITE_SUPABASE_KEY

/** Is a leaderboard server configured? (Without one the 🏆 button is not shown.) */
export const leaderboardOn = Boolean(URL_ && KEY)

async function rpc(fn, args) {
  if (!leaderboardOn) return null
  const headers = { apikey: KEY, 'Content-Type': 'application/json' }
  if (!KEY.startsWith('sb_')) headers.Authorization = `Bearer ${KEY}`
  try {
    const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

// Does the server answer (the leaderboard's SQL has been run)? Asked once a visit; until then, and
// when it does not, the 🏆 button stays hidden.
let probe = null
export function leaderboardReachable() {
  if (!leaderboardOn) return Promise.resolve(false)
  probe ??= rpc('lb_top', { p_key: null }).then((r) => Array.isArray(r))
  return probe
}

/** The top 10: [{ rank, name, points, mine }], or null. */
export async function fetchTop(key = null) {
  const rows = await rpc('lb_top', { p_key: key })
  return Array.isArray(rows) ? rows : null
}

/** The rank `points` takes (the player's own row left out), null beyond 100; undefined on failure. */
export async function fetchRank(points, key = null) {
  if (!leaderboardOn) return undefined
  const r = await rpc('lb_rank', { p_points: points, p_key: key })
  return Number.isInteger(r) ? r : r === null ? null : undefined
}

/** Enter or update the row; returns its key, or null (not stored / failure). */
export async function submit(name, points, key = null) {
  const k = await rpc('lb_submit', { p_name: name, p_points: points, p_key: key })
  return typeof k === 'string' ? k : null
}
