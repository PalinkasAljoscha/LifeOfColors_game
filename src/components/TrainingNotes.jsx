import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Emoji } from './Emoji.jsx'
import { palette } from '../theme.js'
import { NOTE_MAX_REPEAT as MAX_REPEAT } from '../engine/training.js'
import { countLabel } from '../engine/ruleClasses.js'

// The notebook with all rules of the puzzle (engine/ruleClasses.js): the neighbours a rule needs ->
// the field's new state, e.g. 👻 👻 + 🕷️ -> 🍬.
//   NotebookPeek  the top of a closed spiral notebook right below the board (down to the screen
//                 bottom), "Rules" on its label; a tap opens the notebook. `bump` (a counter) makes it
//                 nod when a note lands on it (training: components/NoteFlight.jsx).
//   NotebookOpen  the open notebook: a page that slides up from the bottom of the screen with all
//                 rules; a tap anywhere slides it down again.
//   RuleCard      one rule, as in the notebook.
//   NoteCard      what one move did, exactly as it was on the board (the note animation's card).
//   RuleGlow      training: after a note landed, the notebook's rule for it glows over the cover.

// Handwriting (the notebook's titles, the leaderboard, the end of the training path): Patrick Hand,
// bundled with the app (@fontsource/patrick-hand, imported in main.jsx) -- never loaded from another
// server. Letters it does not have, or until it is loaded: a handwriting font of the device.
export const HANDWRITING = '"Patrick Hand", "Segoe Print", "Bradley Hand", "Chalkboard SE", "Comic Sans MS", cursive'
const SLIDE_MS = 300   // the open page sliding up / down
const RINGS = 11       // spiral rings along the top edge
const SMALL_RINGS = 8  // ... of the closed notebook
const LABEL_FONT = '1.35rem'  // the closed notebook's title label (scaled down only if too wide)
const LABEL_SHARE = 0.92      // ... to at most this share of the cover's width

/** One cell state as this game's look draws it: its emoji, or a small colour square. */
export function CellToken({ state, look: looks, className = '' }) {
  const look = looks[state]
  if (!look) return null
  if (look.emoji) return <Emoji e={look.emoji} look={looks} className={className} />
  return (
    <span
      className={`inline-block w-[1em] h-[1em] rounded ring-1 ring-inset ring-white/25 align-[-0.15em] ${className}`}
      style={{ background: palette[look.fill] }}
      aria-hidden="true"
    />
  )
}

// Every object of a note sits in a slot (data-slot, see training.js flightSources), so the note
// animation can fly the board's objects to their places on the card.
// --slot-visibility (set on a card) hides them while the board's objects fly in.
const Slot = ({ name, children }) => (
  <span data-slot={name} className="inline-flex" style={{ visibility: 'var(--slot-visibility, visible)' }}>{children}</span>
)

function Group({ state, count, look }) {
  if (count > MAX_REPEAT) {
    return (
      <span className="whitespace-nowrap inline-flex items-center">
        {count}&thinsp;×&thinsp;<Slot name={`${state}0`}><CellToken state={state} look={look} /></Slot>
      </span>
    )
  }
  // gap: the object images overhang their slot a little (Emoji: 1.3em with -0.15em margins)
  return (
    <span className="whitespace-nowrap inline-flex items-center gap-[0.2em]">
      {Array.from({ length: count }, (_, i) => <Slot key={i} name={`${state}${i}`}><CellToken state={state} look={look} /></Slot>)}
    </span>
  )
}

export function Transformation({ obs, look }) {
  const { t } = useTranslation()
  const groups = ['O', 'B', 'G'].filter((s) => obs.counts[s] > 0)
  return (
    <>
      {groups.length === 0
        // no coloured neighbour at all: the "empty set" sign (its meaning as tooltip / for screen readers)
        ? <span className="px-0.5 opacity-80" title={t('training.nothing')} aria-label={t('training.nothing')} role="img">∅</span>
        : groups.map((s, i) => (
          <span key={s} className="flex items-center gap-1">
            {i > 0 && <span className="opacity-70">+</span>}
            <Group state={s} count={obs.counts[s]} look={look} />
          </span>
        ))}
      <span className="opacity-70 px-0.5">→</span>
      <Slot name="R"><CellToken state={obs.result} look={look} /></Slot>
    </>
  )
}

// "Several": an object stacked three times, a little shifted (back ones fainter), with its count
// ("1+", "2+") on a small tag -- an at-least count in the full rule set.
const TAG_INK = 0.7   // the tag's number: as strong as the card's + and → (opacity-70)
const STACK = [[0.42, -0.02, 0.45], [0.21, 0.09, 0.75], [0, 0.2, 1]]   // [x em, y em, opacity], back to front
function Several({ state, label, look }) {
  const { t } = useTranslation()
  return (
    <span className="relative inline-block w-[1.75em] h-[1.45em] shrink-0" role="img"
          aria-label={t('training.atLeast', { count: label })} title={t('training.atLeast', { count: label })}>
      {STACK.map(([x, y, op], i) => (
        <span key={i} className="absolute left-0 top-0 inline-flex" aria-hidden="true"
              style={{ transform: `translate(${x}em, ${y}em)`, opacity: op }}>
          <CellToken state={state} look={look} />
        </span>
      ))}
      <span className="absolute -right-[0.2em] -bottom-[0.15em] rounded-md border px-[0.22em] text-[0.5em] leading-tight font-black"
            style={{ background: palette.notePaper, borderColor: palette.noteFrame, color: palette.noteInk }} aria-hidden="true">
        <span style={{ opacity: TAG_INK }}>{label}</span>
      </span>
    </span>
  )
}

/** One rule class of the full rule set (engine/ruleClasses.js), written like a note: the
 *  neighbors it needs (an exact number as that many objects, an at-least count as a stack of
 *  the object with "2+" on it) -> the new state. */
export function RuleCard({ cls, look, className = '', style = null }) {
  const { t } = useTranslation()
  const groups = ['O', 'B', 'G'].map((s) => [s, countLabel(cls[s])]).filter(([, c]) => c !== null)
  return (
    <span className={`flex items-center gap-1 rounded-md border-2 px-1.5 py-1 text-[1.6rem] leading-none font-sans font-bold ${className}`}
          style={{ borderColor: palette.noteFrame, color: palette.noteInk, ...style }}>
      {groups.length === 0
        ? <span className="px-0.5 opacity-80" title={t('training.nothing')} aria-label={t('training.nothing')} role="img">∅</span>
        : groups.map(([s, c], i) => (
          <span key={s} className="flex items-center gap-1">
            {i > 0 && <span className="opacity-70">+</span>}
            {'exact' in c
              ? (
                <span className="whitespace-nowrap inline-flex items-center gap-[0.2em]">
                  {Array.from({ length: c.exact }, (_, k) => <CellToken key={k} state={s} look={look} />)}
                </span>
              )
              : <Several state={s} label={c.label} look={look} />}
          </span>
        ))}
      <span className="opacity-70 px-0.5">→</span>
      <CellToken state={cls.to} look={look} />
    </span>
  )
}

/** What a move did (the note animation's card, NoteFlight): the transformation in a 2px frame. */
export const NoteCard = forwardRef(function NoteCard({ obs, look, className = '', style = null }, ref) {
  return (
    <span ref={ref} className={`flex items-center gap-1 rounded-md border-2 px-1.5 py-1 text-[1.6rem] leading-none
                                font-sans font-bold ${className}`}
          style={{ borderColor: palette.noteFrame, color: palette.noteInk, ...style }}>
      <Transformation obs={obs} look={look} />
    </span>
  )
})

// Spiral binding: a row of metal rings over the top edge (of the cover or the open page).
// small: the closed notebook (30 % smaller than the open page): fewer rings, closer to the edges
export function Spiral({ small = false }) {
  return (
    <span className={`absolute ${small ? 'inset-x-3' : 'inset-x-4'} -top-2 flex justify-between pointer-events-none`} aria-hidden="true">
      {Array.from({ length: small ? SMALL_RINGS : RINGS }, (_, i) => (
        <span key={i} className="relative w-2.5 h-5">
          {/* the punched hole, then the ring over it */}
          <span className="absolute left-0.5 bottom-0.5 w-1.5 h-1.5 rounded-full" style={{ background: palette.bookHole }} />
          <span className="absolute inset-x-0 top-0 h-4 rounded-full border-[3px]"
                style={{ borderColor: small ? palette.bookRingDim : palette.bookRing, borderBottomColor: 'transparent' }} />
        </span>
      ))}
    </span>
  )
}

/** The top of the closed notebook, right below the board. It fills the free space
 *  down to the screen bottom (between a minimum and a maximum height); the rest of the notebook
 *  is "below the screen". The ref is the button (the note animation drops new notes onto it). */
export const NotebookPeek = forwardRef(function NotebookPeek({ onOpen, bump = 0, hidden = false }, ref) {
  const { t } = useTranslation()
  const title = t('training.rules')
  const labelRef = useRef(null)
  const [fit, setFit] = useState(1)   // label font scale (<= 1), so a long title still fits the cover
  const fitRef = useRef(1)
  // The label is drawn at LABEL_FONT; a title wider than LABEL_SHARE of the cover (long
  // translations, narrow phones) is scaled down to fit. Measured again on every resize.
  useLayoutEffect(() => {
    const label = labelRef.current
    if (!label) return undefined
    const measure = () => {
      const cover = label.parentElement.getBoundingClientRect().width
      const next = Math.min(1, (fitRef.current * cover * LABEL_SHARE) / label.getBoundingClientRect().width)
      if (Math.abs(next - fitRef.current) > 0.005) { fitRef.current = next; setFit(next) }
    }
    measure()   // runs again after each change of fit, until the width settles
    document.fonts?.ready.then(measure)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [title, fit])
  return (
    // grows 4x faster than the space above the board (GameScreen), so it takes most of the free
    // space; -mb-3: the cover runs into the screen's bottom padding (safe-pad), so it touches the edge
    // hidden: the notebook is open (NotebookOpen) -- the closed one is not shown meanwhile, so it
    // looks like this notebook opened (its place in the layout stays)
    <div style={{ visibility: hidden ? 'hidden' : 'visible' }}
         className="mx-auto w-full max-w-md -mb-3 grow-[4] basis-0 min-h-[4rem] max-h-[9rem] overflow-hidden flex justify-center pt-3">
      <button ref={ref} onClick={onOpen} aria-label={title} title={title}
              className="w-56 max-w-[60%] h-[10rem] active:translate-y-0.5 transition-transform">
        <span key={bump} className={`relative block w-full h-full rounded-t-xl shadow-2xl ${bump ? 'book-bump' : ''}`}
              style={{ background: palette.bookCover }}>
          <Spiral small />
          {/* the label with the title, nearly as wide as the cover */}
          <span ref={labelRef}
                className="absolute left-1/2 top-4 -translate-x-1/2 whitespace-nowrap rounded-md px-[0.6em] py-[0.15em] leading-tight"
                style={{ background: palette.bookLabel, color: palette.bookLabelInk, fontFamily: HANDWRITING,
                         fontSize: `calc(${LABEL_FONT} * ${fit})` }}>
            {title}
          </span>
        </span>
      </button>
    </div>
  )
})

const reducedMotion = () => typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

const GLOW_MS = 1900   // as long as index.css ruleGlow
/** Training: the rule a move just used, as the notebook writes it ("1+" for the two trolls on the
 *  board), rises out of the closed notebook, glows and sinks back. Covers only the notebook; takes
 *  no taps. bookRef = the closed notebook's button. */
export function RuleGlow({ cls, look, bookRef, onDone }) {
  const [at, setAt] = useState(null)
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useLayoutEffect(() => {
    const r = bookRef.current?.getBoundingClientRect()
    if (r) setAt({ x: r.left + r.width / 2, y: r.top - 6 })
    const id = setTimeout(() => doneRef.current(), GLOW_MS)
    return () => clearTimeout(id)
  }, [bookRef])
  if (!at) return null
  return createPortal(
    <div className="fixed z-30 pointer-events-none" style={{ left: at.x, top: at.y, transform: 'translateX(-50%)' }} aria-hidden="true">
      <RuleCard cls={cls} look={look} className="rule-glow whitespace-nowrap"
                style={{ background: palette.notePaper, borderColor: palette.noteHighlight, fontSize: '2rem', '--glow': palette.noteHighlight }} />
    </div>,
    document.body,
  )
}

/** The open notebook: a page sliding up from the bottom of the screen with every rule.
 *  open: wanted open; a tap anywhere calls onClose (it then slides down). onShown(true | false):
 *  the page is on screen (from opening until it has slid down again).
 *  mark: key of a rule that lights up briefly when the notebook opens (training: the last new one). */
export default function NotebookOpen({ open, look, onClose, onShown = () => {}, rules, mark = null }) {
  const { t } = useTranslation()
  const title = t('training.rules')
  const [shown, setShown] = useState(open)
  const pageRef = useRef(null)
  const backRef = useRef(null)

  useEffect(() => {
    if (open) setShown(true)
  }, [open])
  // tell the game screen while the open notebook is on screen (it hides the closed one meanwhile)
  const onShownRef = useRef(onShown)
  onShownRef.current = onShown
  useEffect(() => { onShownRef.current(shown) }, [shown])

  // Slide up when shown, slide down (then unmount) when closed.
  useLayoutEffect(() => {
    if (!shown || !pageRef.current) return undefined
    const duration = reducedMotion() ? 1 : SLIDE_MS
    const frames = [{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }]
    const fade = [{ opacity: 0 }, { opacity: 1 }]
    const opts = { duration, fill: 'forwards', easing: open ? 'ease-out' : 'ease-in' }
    const page = pageRef.current.animate(open ? frames : [...frames].reverse(), opts)
    const back = backRef.current?.animate(open ? fade : [...fade].reverse(), opts)
    if (!open) page.onfinish = () => setShown(false)
    return () => { page.cancel(); back?.cancel() }
  }, [shown, open])

  if (!shown) return null
  return createPortal(
    <div className="fixed inset-0 z-40 flex items-end justify-center" onClick={onClose} role="dialog"
         aria-label={title}>
      <div ref={backRef} className="absolute inset-0 bg-black/50" />
      <div ref={pageRef} className="relative w-full max-w-md mx-3 rounded-t-xl shadow-2xl"
           style={{ background: palette.notePaper, color: palette.noteInk, borderTop: `10px solid ${palette.bookCover}` }}>
        <Spiral />
        {/* the page scrolls inside, so the spiral rings above it stay visible */}
        {/* bottom padding: about half a note's height stays free below the last row, above the
            phone's home-indicator area (safe-area inset; the app uses viewport-fit=cover) */}
        <div className="pt-5 px-4 min-h-[25dvh] max-h-[75dvh] overflow-y-auto"
             style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }}>
          <h2 className="text-3xl mb-3" style={{ fontFamily: HANDWRITING }}>{title}</h2>
          <ul className="flex flex-wrap items-start gap-1.5">
            {rules.map((cls) => (
              <li key={cls.key}>
                <RuleCard cls={cls} look={look} className={cls.key === mark ? 'rule-mark' : ''}
                          style={cls.key === mark ? { '--mark': palette.noteHighlight } : null} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>,
    document.body,
  )
}
