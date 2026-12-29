import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { palette } from '../theme.js'
import { KEEP, NAME_MAX, boardRows, formatPoints, nameOk, tidyName } from '../engine/leaderboard.js'
import { fetchRank, fetchTop, submit } from '../leaderboard/api.js'
import { leaderboardRow, setLeaderboardRow } from '../engine/progress.js'
import { HANDWRITING, Spiral } from './TrainingNotes.jsx'

// The leaderboard pop-up (🏆 on the home screen; also opened by itself as an offer, see
// HomeScreen): a page of a spiral notebook, like the training castle's, as a guest book (user
// decision 2026-12-29). No text but the title "Leaderboard (public)" ("(public)" in English in
// every language): the list alone -- always all 10 places, free ones as empty lines; gold, silver and bronze for the first three -- with the player's own place
// framed: their row, or, when they may claim a place, a name field there with the cursor in it
// (inside the top 10 at its rank, else after "⋮"; engine/leaderboard.js boardRows). A name that
// is not allowed turns red; Enter or the ✓ enters it; a failed entry turns the frame red. Rules:
// engine/leaderboard.js; server: leaderboard/schema.sql. `points`: the player's points now.
// Closes on ✕, a tap outside, or Escape.

const MEDALS = ['🥇', '🥈', '🥉']

export default function LeaderboardDialog({ points, onClose }) {
  const { t } = useTranslation()
  const [top, setTop] = useState(undefined)       // undefined = loading, null = unreachable
  const [rank, setRank] = useState(undefined)     // the player's rank (own row left out), null beyond 100
  const [row, setRow] = useState(() => leaderboardRow())
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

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

  const place = (r, free = false) => (
    <span className="w-8 shrink-0 text-center font-black" style={free ? { opacity: 0.4 } : undefined}
          aria-label={r ? `#${r}` : `#${KEEP}+`}>
      {r && r <= 3 ? <span className="text-xl leading-none">{MEDALS[r - 1]}</span> : (r ?? `${KEEP}+`)}
    </span>
  )
  const line = { borderBottom: `1.5px solid ${palette.bookRule}` }
  const own = { ...line, background: palette.bookMine, borderRadius: 8, outline: `2px solid ${failed ? palette.limitRed : palette.goalGoldDark}` }
  const nameFont = { fontFamily: HANDWRITING }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-5" role="dialog" aria-modal="true"
         aria-labelledby="lb-title" onClick={onClose}>
      <div className="pop-in w-full max-w-sm relative max-h-[90dvh] flex flex-col rounded-xl border-[9px] px-4 pt-6 pb-4 shadow-2xl"
           style={{ background: palette.notePaper, borderColor: palette.bookCover, color: palette.noteInk }}
           onClick={(e) => e.stopPropagation()}>
        {/* the rings stand out over the cover's top edge */}
        <div className="absolute inset-x-0 -top-2 pointer-events-none"><Spiral /></div>
        <div className="mb-2 flex items-center gap-2">
          <h2 id="lb-title" className="min-w-0 flex-1 text-[clamp(1.35rem,7.2vw,2rem)] leading-tight" style={nameFont}>
            <span className="whitespace-nowrap"><span aria-hidden="true">🏆 </span>{t('leaderboard.title')}</span>{' '}
            <span className=" text-[0.62em] opacity-65 whitespace-nowrap">{t('leaderboard.publicTag')}</span>
          </h2>
          <button onClick={onClose} aria-label={t('leaderboard.close')}
                  className="w-9 h-9 shrink-0 rounded-full font-black active:scale-95 transition-transform"
                  style={{ background: palette.noteLine }}>
            ✕
          </button>
        </div>

        <ol className="flex-1 min-h-0 overflow-y-auto flex flex-col p-0.5">
          {rows.map((r, k) => {
            if (r.kind === 'gap') return <li key="gap" aria-hidden="true" className="text-center py-1 leading-none opacity-60">⋮</li>
            if (r.kind === 'empty') {
              return <li key={`e${r.rank}`} className="h-[2.6rem] shrink-0 flex items-center px-2" style={line}>{place(r.rank, true)}</li>
            }
            if (r.kind === 'claim') {
              return (
                <li key="claim" className="h-[2.6rem] shrink-0 flex items-center gap-2 px-2" style={own}>
                  {place(r.rank)}
                  <form className="min-w-0 flex-1 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); enter() }}>
                    <input value={name} onChange={(e) => { setName(e.target.value.slice(0, NAME_MAX + 4)); setFailed(false) }}
                           maxLength={NAME_MAX + 4} autoFocus enterKeyHint="done" aria-label={t('leaderboard.namePlaceholder')}
                           className="min-w-0 flex-1 h-8 bg-transparent border-b-2 px-1 text-2xl outline-none"
                           style={{ ...nameFont, borderColor: nameBad ? palette.limitRed : palette.noteFrame, color: nameBad ? palette.limitRed : palette.noteInk }} />
                    <span className="shrink-0 font-black tabular-nums">{formatPoints(r.points)}</span>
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
              <li key={`r${k}`} className="h-[2.6rem] shrink-0 flex items-center gap-2 px-2" style={r.mine ? own : line}>
                {place(r.rank)}
                <span className="min-w-0 flex-1 truncate text-2xl leading-tight" style={nameFont}>{r.name}</span>
                <span className="shrink-0 font-black tabular-nums">{formatPoints(r.points)}</span>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}
