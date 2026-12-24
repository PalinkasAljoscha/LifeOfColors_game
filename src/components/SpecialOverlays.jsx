import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { palette } from '../theme.js'
import { cellOnScreen } from '../game/GameScene.js'
import { Emoji } from './Emoji.jsx'

// Overlays of the special cells on the board box (components/GameScreen.jsx; rules in
// src/engine/engine.js tap):
//   IntroTicker     the opening explanation of a bomb puzzle (the only type with one since
//                   2026-12-25): one line of grey text between two 💣 marks (INTRO_MARKS) that passes
//                   from right to left, visible only between the outer edges of the board's outer
//                   cells, with a small gap above the board (rising over the board box
//                   into the free space above it; over the board's top edge only when there is no room), TICKER_PASSES times, then it is gone. Never takes taps.
//   BombWarning     a tap on the bomb that does not set it off: a glowing red warning triangle over
//                   it, bigger on each tap, 2 s (user, 2026-12-25; no speech bubbles on the board any
//                   more). Never takes taps (pointer-events: none).
//   BoomOverlay     phase 'exploding': a cartoon starburst with BAM drawn into it (letter shapes, no
//                   font) over most of the board, flash (the screen trembles slightly meanwhile:
//                   GameScreen's boom-shake class), deliberately jerky (steps() in index.css),
//                   EXPLOSION_MS; phase 'rubble': the real board with its cells knocked out of line
//                   (GameScene _wreck) under a grey dust cloud that drifts slowly off the board in one
//                   direction, a transparent grey Retry button in the middle (same as the top Retry).
// Colours from src/theme.js, texts from the locales (special.*), keyframes in src/index.css.

export const EXPLOSION_MS = 1000
// BAM as drawn cartoon block letters (part of the picture, no font; the same in every language).
// Each letter in a 16 x 22 box; evenodd fill cuts the holes of B and A.
const BAM_LETTERS = [
  'M0 0H9C14 0 15.5 3 15.5 5.5C15.5 8 14.2 9.8 12.6 10.5C15 11.2 16.5 13.5 16.5 16C16.5 19.5 14 22 9.5 22H0Z' +
    'M4.5 4H8.5C10.4 4 11 5 11 6.2C11 7.5 10.4 8.6 8.5 8.6H4.5Z' +
    'M4.5 12.6H9C11.2 12.6 11.8 14 11.8 15.3C11.8 16.8 11 18 9 18H4.5Z',
  'M0 22L5.5 0H10.5L16 22H11.2L10.2 17.6H5.8L4.8 22Z M6.7 13.6H9.3L8 7.6Z',
  'M0 22V0H5L8 8L11 0H16V22H11.6V10.5L8 17.5L4.4 10.5V22Z',
]
const DUST_DRIFT_S = 40   // seconds for the dust to cross the board once (slowest puffs a bit more)

export const TICKER_PASSES = 2
const TICKER_PASS_MS = 7800      // one pass over the cells' width
const TICKER_LIFT_EM = 0.3       // the line sits this much higher (about twice a full stop's height)
const TICKER_GAP = 8             // px between the line and the board's top cells
export const INTRO_MARKS = { bomb: '💣' }   // at both ends of the line; only the bomb has a ticker (2026-12-25)
const TICKER_STILL_MS = 4500     // "reduce motion": the line just stands there this long

/** A special puzzle's explanation passing just above the board in `boardRef`, visible only between
 *  the outer edges of the outer cells, `mark` at both ends; onDone after the last pass. */
export function IntroTicker({ boardRef, instance, text, mark, onDone }) {
  const ref = useRef(null)
  const [pos, setPos] = useState(null)       // { top, left, width } in the board box: from the left edge of the
                                             // first column's cells to the right edge of the last column's
  const still = useMemo(() => typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true, [])
  useLayoutEffect(() => {
    // the canvas may not be laid out yet: try again on the next frames (as SpecialCallout)
    let frame = 0, raf = 0
    const place = () => {
      const cell = cellOnScreen(boardRef.current, instance, 0, 0)
      const last = cellOnScreen(boardRef.current, instance, 0, instance.board.cols - 1)
      const el = ref.current
      if (!cell || !el || cell.board.width === 0) {
        if (frame++ < 120) raf = requestAnimationFrame(place)
        return
      }
      const h = el.offsetHeight
      const lift = TICKER_LIFT_EM * parseFloat(getComputedStyle(el.firstElementChild ?? el).fontSize)
      const left = cell.x - cell.size / 2, right = last.x + last.size / 2
      // a clear margin above the cells; it may rise above the board box into the free space over it
      // (up to whatever comes before the box -- the puzzle's name and moves -- skipping empty spacers)
      const box = boardRef.current
      let prev = box?.previousElementSibling
      while (prev && prev.getAttribute('aria-hidden') === 'true' && prev.childElementCount === 0) prev = prev.previousElementSibling
      const boxTop = box ? box.getBoundingClientRect().top : 0
      const free = box ? boxTop - (prev ? prev.getBoundingClientRect().bottom : box.parentElement.getBoundingClientRect().top) : 0
      setPos({ top: Math.max(-free, cell.board.top - h - TICKER_GAP - lift), left, width: right - left })
    }
    place()
    return () => cancelAnimationFrame(raf)
  }, [boardRef, instance])
  useEffect(() => {
    if (!still) return undefined
    const id = setTimeout(onDone, TICKER_STILL_MS)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still])
  return (
    <div ref={ref} className="absolute z-20 overflow-hidden pointer-events-none" role="status"
         style={{ top: pos?.top ?? 0, left: pos?.left ?? 0, width: pos?.width ?? '100%', visibility: pos ? 'visible' : 'hidden' }}>
      <p className={`ticker-pass whitespace-nowrap text-lg font-black leading-snug ${still ? 'text-center whitespace-normal px-3' : 'w-max'}`}
         style={{ color: palette.bombTicker, '--pass-time': `${TICKER_PASS_MS}ms`, '--passes': TICKER_PASSES, '--from': `${pos?.width ?? 0}px`,
                  animationPlayState: pos ? 'running' : 'paused' }}
         onAnimationEnd={onDone}>
        {mark ? `${mark} ${text} ${mark}` : text}
      </p>
    </div>
  )
}

/** The warning on a tap on the bomb (before the tap that sets it off): a glowing red triangle with a
 *  red exclamation mark over the bomb field, popping up, rocking a little, gone after BOMB_WARN_MS.
 *  `taps` = the taps on the bomb so far (1, 2, ...): each one bigger (BOMB_WARN_SIZES, in field
 *  sizes). Kept inside the board's width. Never takes taps. Reduce motion: still, then gone. */
export const BOMB_WARN_MS = 2000
const BOMB_WARN_SIZES = [0.75, 1.15]
export function BombWarning({ boardRef, instance, at, taps }) {
  const [pos, setPos] = useState(null)
  useLayoutEffect(() => {
    let frame = 0
    let raf = 0
    const place = () => {
      const cell = cellOnScreen(boardRef.current, instance, at[0], at[1])
      if (!cell || cell.board.width === 0) {
        if (frame++ < 120) raf = requestAnimationFrame(place)
        return
      }
      const k = Math.min(Math.max(taps, 1), BOMB_WARN_SIZES.length) - 1
      const size = cell.size * (BOMB_WARN_SIZES[k] + 0.4 * Math.max(0, taps - BOMB_WARN_SIZES.length))
      const half = Math.min(size, cell.board.width) / 2
      const x = Math.min(Math.max(cell.x, cell.board.left + half), cell.board.left + cell.board.width - half)
      setPos({ x, y: cell.y - cell.size * 0.3, size })
    }
    place()
    return () => cancelAnimationFrame(raf)
  }, [boardRef, instance, at, taps])
  if (!pos) return null
  return (
    <div className="bomb-warn absolute z-20 pointer-events-none" role="img" aria-hidden="true"
         style={{ left: pos.x - pos.size / 2, top: pos.y - pos.size / 2, width: pos.size, height: pos.size,
                  '--warn-glow': palette.bombWarnRed, animationDuration: `${BOMB_WARN_MS}ms` }}>
      <svg viewBox="0 0 100 100" width="100%" height="100%">
        <path d="M50 8 L94 88 Q96 92 91 92 L9 92 Q4 92 6 88 Z" fill={palette.bombWarnFill}
              stroke={palette.bombWarnRed} strokeWidth="8" strokeLinejoin="round" />
        <rect x="44" y="34" width="12" height="34" rx="6" fill={palette.bombWarnRed} />
        <circle cx="50" cy="80" r="6.5" fill={palette.bombWarnRed} />
      </svg>
    </div>
  )
}

// A jagged starburst polygon (cartoon explosion), points around (50, 50) in a 100 x 100 box.
function burst(spikes, outer, inner, seed) {
  let x = seed
  const rnd = () => { x = (x * 9301 + 49297) % 233280; return x / 233280 }
  const pts = []
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2
    const rad = (i % 2 ? inner : outer) * (0.85 + 0.3 * rnd())
    pts.push(`${(50 + rad * Math.cos(a)).toFixed(1)},${(50 + rad * Math.sin(a)).toFixed(1)}`)
  }
  return pts.join(' ')
}

/** The explosion (phase 'exploding') and the dust cloud after it (phase 'rubble') over the board itself
 *  (the canvas inside the board box `boardRef`, measured once). The board underneath stays visible:
 *  the scene has knocked its cells out of line (GameScene _wreck); the dust and a transparent grey
 *  Retry button lie on top. */
export function BoomOverlay({ phase, onRetry, boardRef, instance }) {
  const { t } = useTranslation()
  const [rect, setRect] = useState(null)
  useLayoutEffect(() => {
    const cell = cellOnScreen(boardRef?.current, instance, 0, 0)
    if (cell) setRect(cell.board)
  }, [boardRef, instance])
  const place = rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : { inset: 0 }
  const shapes = useMemo(() => {
    const r = (i, k) => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1
    return {
      outer: burst(14, 49, 30, 7), mid: burst(12, 40, 24, 19), core: burst(10, 30, 17, 31),
      // dust puffs: position % of the board, size % of its width
      puffs: Array.from({ length: 16 }, (_, i) => ({ x: 6 + r(i, 1) * 88, y: 6 + r(i, 2) * 88, s: 28 + r(i, 3) * 34, o: 0.3 + r(i, 4) * 0.3, v: r(i, 5) * 0.35 })),
    }
  }, [])
  if (phase === 'exploding') {
    return (
      <div className="absolute z-30 flex items-center justify-center overflow-visible" style={place} aria-hidden="true">
        <div className="boom-flash absolute inset-0 rounded-xl" style={{ background: palette.boomFlash }} />
        <svg viewBox="0 0 100 100" className="boom-pop relative w-[95%] max-h-[95%]" style={{ overflow: 'visible', aspectRatio: '1' }}>
          <polygon points={shapes.outer} fill={palette.boomRed} stroke={palette.boomInk} strokeWidth="1.6" strokeLinejoin="round" />
          <polygon className="boom-flicker" points={shapes.mid} fill={palette.boomOrange} stroke={palette.boomInk} strokeWidth="1.2" strokeLinejoin="round" />
          <polygon points={shapes.core} fill={palette.boomYellow} stroke={palette.boomInk} strokeWidth="1" strokeLinejoin="round" />
          <g transform="rotate(-9 50 50)">
            {BAM_LETTERS.map((d, i) => {
              // each letter with its own tilt, size and lift; a dark offset copy below gives it depth
              const x = 50 + (i - 1) * 21
              const y = 52 + [1, -2, 2][i]
              const tilt = [-10, 7, -5][i]
              const scale = [1.12, 1.24, 1.16][i]
              const at = `translate(${x} ${y}) rotate(${tilt}) scale(${scale}) translate(-8 -11)`
              return (
                <g key={i} transform={at}>
                  <path d={d} transform="translate(1.1 1.3)" fill={palette.boomInk} fillRule="evenodd" />
                  <path d={d} fill={palette.boomYellow} fillRule="evenodd" stroke={palette.boomInk}
                        strokeWidth="1.3" strokeLinejoin="round" />
                </g>
              )
            })}
          </g>
        </svg>
      </div>
    )
  }
  return (
    <div className="rubble-in absolute z-30 overflow-visible flex items-center justify-center" style={place}>
      {/* the grey dust cloud: soft translucent puffs over the wrecked board, drifting slowly to the
          right (and a little up) until they have left the board; clipped at the board's edge */}
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden rounded-xl pointer-events-none">
        {shapes.puffs.map((k, i) => (
          <span key={i} className="dust-drift absolute rounded-full"
                style={{ left: `${k.x}%`, top: `${k.y}%`, width: `${k.s}%`, aspectRatio: '1', transform: 'translate(-50%, -50%)',
                         background: palette.dustCloud, opacity: k.o, filter: 'blur(14px)',
                         '--drift': `${(rect?.width ?? 400) * 1.5}px`, '--drift-time': `${(DUST_DRIFT_S * (1 + k.v)).toFixed(1)}s` }} />
        ))}
      </div>
      <button onClick={onRetry}
              className="pop-in relative h-16 px-7 rounded-2xl active:scale-95 transition-transform text-2xl font-black
                         flex items-center justify-center gap-2 backdrop-blur-[2px]"
              style={{ background: `${palette.dustRetryBack}73`, color: palette.dustRetryInk, border: `2px solid ${palette.dustRetryInk}99` }}>
        <span aria-hidden="true">↻</span> {t('game.retry')}
      </button>
    </div>
  )
}
