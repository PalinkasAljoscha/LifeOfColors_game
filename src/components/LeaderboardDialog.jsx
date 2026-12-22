import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { palette } from '../theme.js'
import { KEEP, NAME_MAX, boardRows, nameOk, tidyName } from '../engine/leaderboard.js'
import { fetchRank, fetchTop, submit } from '../leaderboard/api.js'
import { leaderboardRow, setLeaderboardRow } from '../engine/progress.js'

// The leaderboard pop-up (🏆 on the home screen; also opened by itself as an offer, see
// HomeScreen). No text but the title "Leaderboard (public)" (user decision 2026-12-23): the list
// alone -- the top 10, gold, silver and bronze for the first three -- with the player's own place
// framed: their row, or, when they may claim a place, a name field there with the cursor in it
// (inside the top 10 at its rank, else after "⋮"; engine/leaderboard.js boardRows). A name that
// is not allowed turns red; Enter or the ✓ enters it; a failed entry turns the frame red. Rules:
// engine/leaderboard.js; server: leaderboard/schema.sql. `points`: the player's points now.
// Closes on ✕, a tap outside, or Escape.

const MEDALS = ['🥇', '🥈', '🥉']

export default function LeaderboardDialog({ points, onClose }) {
  const { t, i18n } = useTranslation()
  const [top, setTop] = useState(undefined)       // undefined = loading, null = unreachable
  const [rank, setRank] = useState(undefined)     // the player's rank (own row left out), null beyond 100
  const [row, setRow] = useState(() => leaderboardRow())
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const fmt = (n) => n.toLocaleString(i18n.language)

  const load = async (key) => {
    const [tp, rk] = await Promise.all([fetchTop(key), fetchRank(Math.max(points, 1), key)])
    setTop(tp)
    setRank(rk)
  }

  useEffect(() => {
    let live = true
    ;(async () => {
      // a player with a row: bring it up to date first (the server keeps the higher points)
      let key = row?.key ?? null
      if (row && points > 0) {
        const k = await submit(row.name, points, row.key)
        if (k && k !== row.key) { setLeaderboardRow({ key: k, name: row.name }); if (live) setRow({ key: k, name: row.name }) }
        key = k ?? key
      }
      if (live) await load(key)
    })()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => { live = false; window.removeEventListener('keydown', onKey) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const enter = async () => {
    const n = tidyName(name)
    if (!nameOk(n) || busy) return
    setBusy(true)
    setFailed(false)
    const key = await submit(n, points, null)
    setBusy(false)
    if (!key) { setFailed(true); return }
    setLeaderboardRow({ key, name: n })
    setRow({ key, name: n })
    await load(key)
  }

  const typed = tidyName(name)
  const nameBad = typed.length > 0 && !nameOk(typed)
  const rows = boardRows({ top, rank, name: row?.name ?? null, points, canClaim: !row && points > 0 })

  const place = (r) => (
    <span className="w-7 shrink-0 text-center font-black" aria-label={r ? `#${r}` : `#${KEEP}+`}>
      {r && r <= 3 ? <span className="text-xl leading-none">{MEDALS[r - 1]}</span> : (r ?? `${KEEP}+`)}
    </span>
  )
  const own = { background: palette.panel, outline: `2px solid ${failed ? palette.limitRed : palette.scoreYellow}` }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-5" role="dialog" aria-modal="true"
         aria-labelledby="lb-title" onClick={onClose}>
      <div className="pop-in w-full max-w-sm max-h-[90dvh] flex flex-col rounded-3xl bg-game-header border-2 border-white/15 p-5 shadow-2xl"
           onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center gap-2">
          <h2 id="lb-title" className="min-w-0 flex-1 text-2xl font-black text-game-score leading-tight">
            <span aria-hidden="true">🏆 </span>{t('leaderboard.title')}
            <span className="ml-1.5 text-base text-game-silver">{t('leaderboard.publicTag')}</span>
          </h2>
          <button onClick={onClose} aria-label={t('leaderboard.close')}
                  className="w-9 h-9 shrink-0 rounded-full bg-game-panel text-game-silver font-black active:scale-95 transition-transform">
            ✕
          </button>
        </div>

        <ol className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-1 p-0.5">
          {rows.map((r, k) => {
            if (r.kind === 'gap') return <li key="gap" aria-hidden="true" className="text-center leading-none text-game-hint">⋮</li>
            if (r.kind === 'claim') {
              return (
                <li key="claim" className="flex items-center gap-3 rounded-xl px-3 py-1" style={own}>
                  {place(r.rank)}
                  <form className="min-w-0 flex-1 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); enter() }}>
                    <input value={name} onChange={(e) => { setName(e.target.value.slice(0, NAME_MAX + 4)); setFailed(false) }}
                           maxLength={NAME_MAX + 4} autoFocus enterKeyHint="done" aria-label={t('leaderboard.namePlaceholder')}
                           className="min-w-0 flex-1 h-8 bg-transparent border-b-2 px-1 font-black outline-none"
                           style={{ borderColor: nameBad ? palette.limitRed : palette.hintGray, color: nameBad ? palette.limitRed : palette.white }} />
                    <span className="shrink-0 font-black text-game-score tabular-nums">{fmt(r.points)}</span>
                    <button type="submit" disabled={!nameOk(typed) || busy} aria-label={t('leaderboard.enter')}
                            className="w-7 h-7 shrink-0 rounded-full font-black text-sm disabled:opacity-30 active:scale-95 transition-transform"
                            style={{ background: palette.correctGreen, color: palette.white }}>
                      ✓
                    </button>
                  </form>
                </li>
              )
            }
            return (
              <li key={`r${k}`} className="flex items-center gap-3 rounded-xl px-3 py-1.5" style={r.mine ? own : undefined}>
                {place(r.rank)}
                <span className="min-w-0 flex-1 truncate font-black">{r.name}</span>
                <span className="shrink-0 font-black text-game-score tabular-nums">{fmt(r.points)}</span>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}
