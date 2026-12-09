import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { palette } from '../theme.js'
import { NAME_MAX, nameOk, tidyName } from '../engine/leaderboard.js'
import { fetchRank, fetchTop, submit } from '../leaderboard/api.js'
import { leaderboardRow, setLeaderboardRow, storageConsent, CONSENT_GRANTED } from '../engine/progress.js'

// The leaderboard pop-up (🏆 on the home screen; also opened by itself as an offer, see
// HomeScreen): the top 10 -- gold, silver and bronze for the first three, the player's own row
// highlighted -- and below it the player: their points and rank (up to 100), or, without a row
// yet, the rank they would take and a name field to enter it. Rules: engine/leaderboard.js;
// server: leaderboard/schema.sql. `points`: the player's points now; `offer`: opened by itself
// (a "you made the top 10" headline). Closes on the button, a tap outside, or Escape.

const MEDALS = ['🥇', '🥈', '🥉']

export default function LeaderboardDialog({ points, offer = false, onClose }) {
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
    setTop(undefined)
    await load(key)
  }

  const typed = tidyName(name)
  const canEnter = !row && points > 0 && Number.isInteger(rank)
  const nameBad = typed.length > 0 && !nameOk(typed)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-5" role="dialog" aria-modal="true"
         aria-labelledby="lb-title" onClick={onClose}>
      <div className="pop-in w-full max-w-sm max-h-[90dvh] flex flex-col rounded-3xl bg-game-header border-2 border-white/15 p-5 shadow-2xl"
           onClick={(e) => e.stopPropagation()}>
        <h2 id="lb-title" className={`${offer ? 'text-xl' : 'text-2xl'} font-black text-game-score leading-tight`}>
          <span aria-hidden="true">🏆 </span>{offer ? t('leaderboard.offerTitle') : t('leaderboard.title')}
        </h2>
        <p className="mt-1 mb-3 text-xs font-sans font-semibold text-game-silver">{t('leaderboard.how')}</p>

        <div className="flex-1 min-h-0 overflow-y-auto">
          {top === undefined && <p className="py-6 text-center font-sans text-game-silver">{t('leaderboard.loading')}</p>}
          {top === null && <p className="py-6 text-center font-sans text-game-silver">{t('leaderboard.offline')}</p>}
          {top && top.length === 0 && <p className="py-6 text-center font-sans text-game-silver">{t('leaderboard.empty')}</p>}
          {top && top.length > 0 && (
            <ol className="flex flex-col gap-1">
              {top.map((r) => (
                <li key={r.rank} className="flex items-center gap-3 rounded-xl px-3 py-1.5"
                    style={{ background: r.mine ? palette.panel : 'transparent', outline: r.mine ? `2px solid ${palette.scoreYellow}` : 'none' }}>
                  <span className="w-7 shrink-0 text-center font-black" aria-label={`#${r.rank}`}>
                    {r.rank <= 3 ? <span className="text-xl leading-none">{MEDALS[r.rank - 1]}</span> : r.rank}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-black">{r.name}</span>
                  <span className="shrink-0 font-black text-game-score tabular-nums">{fmt(r.points)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>

        {/* the player: below the list, always in view (the list scrolls) */}
        {top !== null && (
            <div className="mt-3 shrink-0 rounded-2xl border-2 px-3 py-2" style={{ borderColor: palette.divider }}>
              {points === 0 && <p className="text-sm font-sans font-semibold text-game-silver">{t('leaderboard.noPoints')}</p>}
              {points > 0 && rank !== undefined && (
                <p className="text-sm font-black">
                  {row
                    ? (rank === null ? t('leaderboard.youBeyond', { name: row.name }) : t('leaderboard.youRank', { name: row.name, rank }))
                    : (rank === null ? t('leaderboard.wouldBeyond') : t('leaderboard.wouldBe', { rank }))}
                  <span className="ml-1 text-game-score">· {t('leaderboard.points', { count: points, n: fmt(points) })}</span>
                </p>
              )}
              {canEnter && (
                <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); enter() }}>
                  <input value={name} onChange={(e) => setName(e.target.value.slice(0, NAME_MAX + 4))} maxLength={NAME_MAX + 4}
                         autoFocus={offer} placeholder={t('leaderboard.namePlaceholder')} aria-label={t('leaderboard.namePlaceholder')}
                         className="min-w-0 flex-1 h-11 rounded-xl bg-game-panel border-2 px-3 font-black text-white outline-none"
                         style={{ borderColor: nameBad ? palette.limitRed : palette.divider }} />
                  <button type="submit" disabled={!nameOk(typed) || busy}
                          className="h-11 px-4 rounded-xl bg-game-btn hover:bg-game-btn-hover font-black disabled:opacity-40 active:scale-95 transition-transform">
                    {t('leaderboard.enter')}
                  </button>
                </form>
              )}
              {canEnter && nameBad && <p className="mt-1 text-xs font-sans font-semibold text-game-orange">{t('leaderboard.badName', { max: NAME_MAX })}</p>}
              {failed && <p className="mt-1 text-xs font-sans font-semibold text-game-orange">{t('leaderboard.failed')}</p>}
              {(canEnter || row) && (
                <p className="mt-2 text-[11px] leading-snug font-sans font-semibold text-game-hint">
                  {t('leaderboard.public')}{storageConsent() !== CONSENT_GRANTED ? ` ${t('leaderboard.keepHint')}` : ''}
                </p>
              )}
            </div>
        )}

        <button onClick={onClose} autoFocus={!offer}
                className="mt-4 w-full h-12 shrink-0 rounded-2xl bg-game-btn hover:bg-game-btn-hover active:scale-95 transition-transform text-lg font-black">
          {offer && !row ? t('leaderboard.notNow') : t('leaderboard.close')}
        </button>
      </div>
    </div>
  )
}
