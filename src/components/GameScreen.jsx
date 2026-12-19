import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Board from './Board.jsx'
import { boardCanvasSize } from '../game/GameScene.js'
import WinCelebration from './WinCelebration.jsx'
import RulesDialog from './RulesDialog.jsx'
import NotebookOpen, { NotebookPeek } from './TrainingNotes.jsx'
import NoteFlight from './NoteFlight.jsx'
import TrainingIntro, { INTRO_STEPS } from './TrainingIntro.jsx'
import { markSolved } from '../engine/catalog.js'
import { castleStars, progressTotals, recordWildcard, notebookMode } from '../engine/progress.js'
import { ruleClasses } from '../engine/ruleClasses.js'
import { palette } from '../theme.js'
import { useProgress } from '../hooks/useProgress.js'
import SettingsDialog from './SettingsDialog.jsx'
import { WILDCARD_STARS } from '../wildcards.js'
import { UNLOCK_STARS } from '../config.js'
import { siteFor } from '../sites.js'
import { minMovesOf, starsForWin } from '../engine/stars.js'
import { puzzleLook, themedKey } from '../themes.js'
import { specials } from '../engine/engine.js'
import { SpecialCallout, IntroTicker, INTRO_MARKS, BoomOverlay, EXPLOSION_MS } from './SpecialOverlays.jsx'
import { GOAL_INTRO_LEVELS, GOAL_INTRO_MS } from '../config.js'
import { INTRO_MS, addObservation, observation } from '../engine/training.js'
import * as telemetry from '../telemetry/telemetry.js'

// The goal colour as the board draws it in this game's look: its emoji, or a small colour square.

// One instance. Retry remounts the board (fresh start of the same instance); Back goes to the
// level's grid. `pick` (how the puzzle was chosen) is passed on to telemetry.
// `place`: the name of the castle it belongs to (only in the Back button's label; the screen shows
// just the puzzle's name with its colour tile).
// `training`: null, or in the training castle { day (the puzzle's place in the plan, 1-based),
// ids (every training puzzle), next (name of the castle it opens) } -- board helps, the notebook of
// observed transformations (src/engine/training.js; the notes survive Retry, the rules stay the
// same; a new one is taken down by the note animation, components/NoteFlight.jsx, and lands in
// the notebook at the bottom of the screen, which opens only when tapped) and the training texts of
// the win animation ("Passed training day X"; "Training complete" for the win that completes the plan,
// which also brings down the copper plate on its chains, as a place's 20th star does).
// A win plays the win animation (components/WinCelebration.jsx) over the board; afterwards the board
// stays as it is and only Retry / Back go on. onHome is no longer used here (no win dialog).
// Goal intro (GameScene _showGoalIntro): when a puzzle is opened (not after Retry), the goal
// object blinks on the goal field with a pointing hand, briefly (1 s) -- in the training castle
// (INTRO_MS; not on its first puzzle, TrainingIntro explains the goal there) and in the first
// GOAL_INTRO_LEVELS level(s) after it (GOAL_INTRO_MS, src/config.js).
// Special cells (src/engine/engine.js, components/SpecialOverlays.jsx): a bomb, mirror or clock
// puzzle opens with its explanation passing just above the board, twice (IntroTicker; each
// time the puzzle is opened, not on Retry; taps do not stop it); the first tap on a blocked / clock cell (per screen) explains
// it; a tap on the bomb shows "Oh, careful!" with a scared face (BOMB_WARN_MS). When the bomb goes
// off: the explosion (the whole screen shakes, EXPLOSION_MS), then the rubble with a Retry button --
// the same as the Retry button on top (moves reset; telemetry: the triggering tap was a click that
// changed nothing, the Retry a restart).
// Notebook in the other places (not the training castle), by the setting (engine/progress.js
// notebookMode, components/SettingsDialog.jsx; also opened from the gear on the open notebook,
// and a change there applies at once):
//   'observations'  the same notebook at the bottom of the screen; every observed transformation
//                   is noted silently (no note animation)
//   'rules'         the notebook shows the puzzle's full rule set (engine/ruleClasses.js); a
//                   puzzle without matching rule classes falls back to 'observations'
//   'off'           no notebook; the board takes the space
// The training castle always keeps its notebook with the note animation.

const LIMIT_FLASH_MS = 900    // wildcard try: the red flash over the board when the allowed moves are used up (index.css limitFlash)

const TAP_CALLOUT_MS = 3500
const BOMB_WARN_MS = 2000

// The pictures of the places (sites.js): the Back button shows the place the puzzle belongs to.
const SITE_PICTURES = import.meta.glob(['../assets/sites/*.svg', '!../assets/sites/*-land.svg', '!../assets/sites/*-locked.svg'],
  { eager: true, import: 'default' })

// Wildcard try (`wildcard` = { level, opens }, src/wildcards.js): "Wildcard try" over the puzzle's
// name (orange, tilted) and "Need n to pass" over the moves counter (n = moves_to_win_min); a WILDCARD_STARS win opens `opens` (engine/progress.js recordWildcard) and
// the copper plate says so; a smaller win says that only a 5-star win counts. Tries are unlimited.
export default function GameScreen({ instance, place, training = null, pick, onPickNew, onHome, canUnlock = false, wildcard = null }) {
  const { t } = useTranslation()
  const special = specials(instance)
  // special cells: the callout on the board ({ key, at, text, emoji, ms }), the bomb's
  // explosion (null | 'exploding' | 'rubble'), and which tap explanations were shown on this screen
  const [callout, setCallout] = useState(null)
  // the opening explanation of a bomb / mirror / clock puzzle is still passing
  const [ticker, setTicker] = useState(special.type in INTRO_MARKS)
  const tickerText = { bomb: themedKey('special.bombIntro'), mirror: 'special.mirrorIntro', clock: 'special.clockIntro', wheel: 'special.wheelIntro' }[special.type]
  const calloutKey = useRef(0)
  const [boom, setBoom] = useState(null)
  const explained = useRef(new Set())
  const boomTimer = useRef(null)
  const [round, setRound] = useState(0)        // bumped by Retry -> remounts <Board>
  const [moves, setMoves] = useState(0)        // clicks that changed a cell
  const [won, setWon] = useState(false)        // the win animation is playing (components/WinCelebration.jsx)
  const [result, setResult] = useState(null)   // { stars, newBest, previousBest } of the win
  const movesRef = useRef(0)                   // moves at the time of the win (state may lag)
  const [showRules, setShowRules] = useState(false)
  const winTimer = useRef(null)
  const minMoves = minMovesOf(instance)          // null if the catalog has no value for it
  // a wildcard try passes only at the minimum: once that many moves are made without the 5-star
  // win, the moves counter turns red (an exact win at the minimum sets the result in the same tap)
  const limitReached = wildcard !== null && minMoves !== null && moves >= minMoves && result?.stars !== WILDCARD_STARS
  // ... and at that moment a short, faint red flash over the board (LIMIT_FLASH_MS; again after a
  // Retry): the try cannot pass any more
  const [limitFlash, setLimitFlash] = useState(0)     // > 0: the flash is showing (a new key each time)
  useEffect(() => {
    if (!limitReached) return undefined
    setLimitFlash((k) => k + 1)
    const id = setTimeout(() => setLimitFlash(0), LIMIT_FLASH_MS)
    return () => { clearTimeout(id); setLimitFlash(0) }
  }, [limitReached])
  // The theme's per-game choices (objects, candy colour): random, but fixed per puzzle -- the same
  // puzzle always looks the same (themes.js puzzleLook).
  const [look] = useState(() => puzzleLook(instance.id))
  const [notes, setNotes] = useState([])         // observed transformations, in order
  useProgress()                                // re-render when the setting changes
  const [allRules] = useState(() => (training ? null : ruleClasses(instance)))
  const setting = training ? 'training' : notebookMode()
  const mode = setting === 'rules' && !allRules ? 'observations' : setting
  const notebook = mode !== 'off'
  const rules = mode === 'rules' ? allRules : null
  const [showSettings, setShowSettings] = useState(false)
  // the notebook switched off from the settings while open: it closes (and stays closed if switched back)
  useEffect(() => { if (!notebook) { setNotesOpen(false); setNotesShown(false) } }, [notebook])
  const notebookTitle = rules ? t('training.rules') : null
  const [notesOpen, setNotesOpen] = useState(false)   // training: the notebook is open (tapped)
  const [notesShown, setNotesShown] = useState(false) // ... and its page is on screen (incl. sliding down)
  const [flights, setFlights] = useState([])          // training: note animations to play, in order
  const [rollBump, setRollBump] = useState(0)         // training: bumped when a note lands in the notebook
  const pendingRef = useRef([])                       // observations noted or on their way (no repeats)
  const flightId = useRef(0)
  const boardBoxRef = useRef(null)
  const boardSize = boardCanvasSize(instance)
  const rollRef = useRef(null)
  // training puzzle 1: three explanations before the first move (components/TrainingIntro.jsx),
  // each time the puzzle is opened (not again on Retry); null when done / not shown
  const [introStep, setIntroStep] = useState(() => (training?.day === 1 ? 0 : null))
  const level = instance.level
  const goalIntro = round > 0 ? 0                  // only when the puzzle is opened, never after Retry
    : training ? (training.day === 1 ? 0 : INTRO_MS)
    : (level >= 1 && level <= GOAL_INTRO_LEVELS ? GOAL_INTRO_MS : 0)
  const nextIntro = () => setIntroStep((s) => (s === null || s + 1 >= INTRO_STEPS ? null : s + 1))

  function openNotes() {
    flushFlights()   // notes still on their way are written at once, so the notebook shows them
    setNotesOpen(true)
  }
  function closeNotes() {
    setNotesOpen(false)
  }
  // A note animation finished: its observation goes into the notebook.
  function landed(job) {
    setFlights((q) => q.filter((j) => j.id !== job.id))
    setNotes((prev) => addObservation(prev, job.obs).notes)
    setRollBump((n) => n + 1)
  }
  // Stop all note animations (win, Retry, notebook opened): their observations are noted at once.
  function flushFlights() {
    setFlights((q) => {
      if (q.length) setNotes((prev) => q.reduce((n, j) => addObservation(n, j.obs).notes, prev))
      return []
    })
  }

  // Telemetry: one play per puzzle opened (Retry stays in the same play).
  useEffect(() => {
    telemetry.startPlay(instance, pick)
  }, [instance, pick])

  // Fresh board on mount and on every Retry.
  useEffect(() => {
    setMoves(0)
    movesRef.current = 0
    setWon(false)
    setResult(null)
    setBoom(null)
    clearTimeout(boomTimer.current)
  }, [round])

  // Special cells: the callout disappears after its time.
  useEffect(() => {
    if (!callout) return undefined
    const id = setTimeout(() => setCallout((c) => (c?.key === callout.key ? null : c)), callout.ms)
    return () => clearTimeout(id)
  }, [callout])
  useEffect(() => () => clearTimeout(boomTimer.current), [])

  function showCallout(c) {
    calloutKey.current += 1
    setCallout({ ...c, key: calloutKey.current })
  }

  function onSpecialTap({ kind, r, c }) {
    if (kind === 'bomb') {
      showCallout({ at: [r, c], text: t('special.bombCareful'), emoji: '😱', ms: BOMB_WARN_MS })
    } else if ((kind === 'blocked' || kind === 'clock') && !explained.current.has(kind)) {
      explained.current.add(kind)
      showCallout({ at: [r, c], text: t(kind === 'blocked' ? 'special.blockedTap' : 'special.clockTap'), ms: TAP_CALLOUT_MS })
    }
  }

  function onBoom() {
    setCallout(null)
    setTicker(false)
    setBoom('exploding')
    clearTimeout(boomTimer.current)
    boomTimer.current = setTimeout(() => setBoom('rubble'), EXPLOSION_MS)
  }

  // Page hidden -> snapshot and pause the play clock; visible again -> clock runs again.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') telemetry.onHidden()
      else telemetry.onVisible()
    }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('pagehide', telemetry.onHidden)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('pagehide', telemetry.onHidden)
    }
  }, [])

  function retry() {
    clearTimeout(winTimer.current)
    closeNotes()
    flushFlights()
    telemetry.restartPlay()
    setRound((n) => n + 1)
  }

  // reason: 'back' (the <- button; 'pick_new' / 'home' came from the former win dialog). onPickNew
  // goes back to the level's puzzle grid.
  function leave(to, reason) {
    clearTimeout(winTimer.current)
    telemetry.endPlay(reason)
    to()
  }

  function onClick({ r, c, changed, board, rule, color }) {
    telemetry.recordClick(r, c, changed, rule, color)
    if (changed) {
      movesRef.current += 1
      setMoves(movesRef.current)
      const obs = observation(rule, color)
      if (!training) {
        // other places: noted silently, no animation
        setNotes((prev) => addObservation(prev, obs).notes)
      } else {
        // Only a NEW transformation is taken down (note animation, then into the notebook); a known
        // one shows nothing.
        const added = addObservation(pendingRef.current, obs)
        if (added.isNew) {
          pendingRef.current = added.notes
          flightId.current += 1
          setFlights((q) => [...q, { id: flightId.current, obs, r, c, board }])
        }
      }
    }
  }

  // A turn of the swap wheel: a move when the two fields swapped (stars count it like any move). No
  // telemetry (turns are not recorded) and no observation for the notebook.
  function onWheelTurn({ moved }) {
    if (!moved) return
    movesRef.current += 1
    setMoves(movesRef.current)
  }

  function onWon() {
    telemetry.recordWin()
    closeNotes()     // the win animation follows: no notebook or note animation over the board
    flushFlights()
    const stars = starsForWin(movesRef.current, minMoves)
    const allWon = () => training !== null && progressTotals(training.ids).solved === training.ids.length
    const wasComplete = allWon()
    const before = castleStars(instance.level)
    const saved = markSolved(instance, stars)              // best rating per puzzle (engine/progress.js)
    // this win brought the castle's stars to UNLOCK_STARS: new places open (the copper plate)
    const unlocked = canUnlock && before < UNLOCK_STARS && castleStars(instance.level) >= UNLOCK_STARS
    // a wildcard try: a perfect win opens its places (only the first such win shows the plate)
    const wildcardWon = wildcard !== null && stars === WILDCARD_STARS && recordWildcard(wildcard.opens) > 0
    const wildcardMissed = wildcard !== null && stars !== WILDCARD_STARS
    setResult({ stars, ...saved, trainingComplete: !wasComplete && allWon(), unlocked, wildcardWon, wildcardMissed })
    // Short pause so the player sees the goal cell change before the animation starts. After it the
    // board stays as it is (the scene takes no more taps); Retry or Back go on.
    winTimer.current = setTimeout(() => setWon(true), 400)
  }
  useEffect(() => () => clearTimeout(winTimer.current), [])

  return (
    <div className={`h-[100dvh] w-full flex flex-col bg-game-bg safe-pad${boom === 'exploding' ? ' boom-shake' : ''}`}>
      <div className="mx-auto w-full max-w-md flex gap-2">
        {/* 🗺️: back to the home screen's map */}
        <button
          onClick={() => leave(onHome, 'home')}
          className="w-14 h-16 rounded-2xl bg-game-panel border-2 border-white/15 active:scale-95 transition-transform
                     flex items-center justify-center text-3xl shrink-0"
          aria-label={t('levelScreen.back')}
          title={t('levelScreen.back')}
        >
          <span aria-hidden="true">🗺️</span>
        </button>
        <button
          onClick={retry}
          className="flex-1 h-16 rounded-2xl bg-game-btn hover:bg-game-btn-hover active:scale-95 transition-transform
                     text-2xl font-black shadow-lg flex items-center justify-center gap-2"
        >
          <span aria-hidden="true">↻</span> {t('game.retry')}
        </button>
        {/* back to the puzzle's place (its workshop): the place's picture */}
        <button
          onClick={() => leave(onPickNew, 'back')}
          className="w-20 h-16 rounded-2xl bg-game-panel border-2 border-white/15 active:scale-95 transition-transform
                     flex items-end justify-center overflow-hidden shrink-0 pb-[5px]"
          aria-label={place ? t('game.backTo', { name: place }) : t('game.back')}
          title={place ? t('game.backTo', { name: place }) : t('game.back')}
        >
          <img src={SITE_PICTURES[`../assets/sites/${siteFor(instance.level ?? 0)}.svg`]} alt="" draggable="false"
               className="h-[3.45rem] w-auto max-w-none" />
        </button>
        {/* Info: the rules pop-up ("How it works") */}
        <button
          onClick={() => setShowRules(true)}
          className="w-14 h-16 rounded-2xl bg-game-panel border-2 border-white/15 active:scale-95 transition-transform
                     flex items-center justify-center text-game-score shrink-0"
          aria-haspopup="dialog"
          aria-label={t('rules.title')}
          title={t('rules.title')}
        >
          <span className="w-8 h-8 rounded-full border-[3px] border-current flex items-center justify-center
                           text-lg font-black font-serif leading-none" aria-hidden="true">i</span>
        </button>
      </div>

      {/* a wildcard try: said in orange, tilted, over the puzzle's name */}
      {wildcard && (
        <p className="mx-auto w-full max-w-md mt-2 -mb-1 px-1 flex justify-between items-end gap-3">
          <span className="inline-block -rotate-3 text-lg font-black text-game-orange">{t('wildcard.try')}</span>
          {/* what passes: the puzzle's minimum number of moves (= a 5-star win), over the moves counter */}
          {minMoves !== null && (
            <span className="text-sm font-sans font-bold text-game-orange">{t('wildcard.needMoves', { count: minMoves })}</span>
          )}
        </p>
      )}
      <div className="mx-auto w-full max-w-md flex justify-between items-baseline gap-3 mt-3 px-1 text-sm font-sans font-bold">
        <span className="min-w-0 flex items-center gap-1.5">
          {/* Puzzle name (the factory finds the puzzle by it), with its tile colour from the level grid. */}
          {instance.name_color && (
            <span
              className="w-3.5 h-3.5 rounded-sm ring-1 ring-inset ring-white/25 shrink-0"
              style={{ background: instance.name_color }}
              aria-hidden="true"
            />
          )}
          <span className="truncate select-all text-white/90">{instance.name ?? instance.id}</span>
        </span>
        {/* Moves counter (the best-known move count is shown in the win dialog only). A wildcard
            try whose allowed moves are used up without the win: red, bigger, glowing edges, very
            slightly pulsing (still with reduced motion). */}
        {limitReached
          ? (
            <span className="shrink-0 text-lg leading-none limit-pulse" role="status"
                  style={{ color: palette.limitRed, textShadow: `0 0 3px ${palette.limitRed}, 0 0 9px ${palette.limitRed}` }}>
              {t('game.moves', { count: moves })}
            </span>
          )
          : <span className="shrink-0 text-game-score">{t('game.moves', { count: moves })}</span>}
      </div>

      {/* training: the free space goes above the board and into the notebook below it (up to its
          maximum height), so the notebook starts right at the board's lower edge and reaches the
          screen bottom (the board box has the board's aspect ratio) */}
      {notebook && <div className="flex-1 min-h-0" aria-hidden="true" />}
      <div ref={boardBoxRef} className={notebook ? 'min-h-0 mt-2 relative w-full shrink' : 'flex-1 min-h-0 mt-2 relative'}
           style={notebook ? { aspectRatio: `${boardSize.width} / ${boardSize.height}`, maxWidth: '100%' } : undefined}>
        <Board key={round} instance={instance} look={look} training={training !== null}
               goalIntro={goalIntro} onClick={onClick} onWon={onWon}
               onSpecialTap={onSpecialTap} onBoom={onBoom} onWheelTurn={onWheelTurn} />
        {/* wildcard try: the allowed moves used up -- a short red flash over the board itself (the
            box can be larger than the board: the board's size from container units) */}
        {limitFlash > 0 && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none" style={{ containerType: 'size' }}
               aria-hidden="true">
            <div key={limitFlash} className="limit-flash rounded-lg"
                 style={{ background: palette.limitRed,
                          width: `min(100cqw, 100cqh * ${boardSize.width / boardSize.height})`,
                          height: `min(100cqh, 100cqw * ${boardSize.height / boardSize.width})` }} />
          </div>
        )}
        {/* special cells: callouts at a cell, and the bomb's explosion / rubble (with its Retry) */}
        {callout && !boom && (
          <SpecialCallout key={`callout-${callout.key}`} boardRef={boardBoxRef} instance={instance} at={callout.at}
                          text={callout.text} emoji={callout.emoji ?? null} look={look} />
        )}
        {ticker && !boom && (
          <IntroTicker boardRef={boardBoxRef} instance={instance} text={t(tickerText)} mark={INTRO_MARKS[special.type]}
                       onDone={() => setTicker(false)} />
        )}
        {boom && <BoomOverlay phase={boom} onRetry={retry} boardRef={boardBoxRef} instance={instance} />}
        {/* training puzzle 1: the explanations come first; a tap on the board goes to the next one */}
        {introStep !== null && (
          <>
            <div className="absolute inset-0 z-10" onClick={nextIntro} aria-hidden="true" />
            <TrainingIntro instance={instance} look={look} boardRef={boardBoxRef} notesRef={rollRef} step={introStep} onNext={nextIntro} />
          </>
        )}
        {/* training: while a note animation runs the board takes no taps -- this layer over it
            catches them, so the next move waits until the note has landed in the notebook */}
        {training && flights.length > 0 && <div className="absolute inset-0 z-10" aria-hidden="true" />}
        {training && flights.length > 0 && (
          <NoteFlight key={flights[0].id} job={flights[0]} instance={instance} look={look}
                      boardRef={boardBoxRef} rollRef={rollRef} onLanded={landed} />
        )}
      </div>

      {/* the notebook peeking in right below the board (no goal / rules line any more), and opened */}
      {notebook && <NotebookPeek ref={rollRef} bump={rollBump} hidden={notesShown} onOpen={openNotes} title={notebookTitle} />}
      {notebook && <NotebookOpen open={notesOpen} notes={notes} look={look} onClose={closeNotes} onShown={setNotesShown}
                                 rules={rules} title={notebookTitle} onSettings={training ? null : () => setShowSettings(true)} />}
      {/* no notebook: just a small note at the bottom that opens the notebook settings */}
      {!notebook && (
        <button onClick={() => setShowSettings(true)}
                className="mx-auto mt-2 mb-1 text-xs font-sans font-semibold text-game-silver underline underline-offset-2">
          {t('game.notebookOptions')}
        </button>
      )}
      {showSettings && <SettingsDialog onClose={() => setShowSettings(false)} />}

      {showRules && <RulesDialog onClose={() => setShowRules(false)} />}
      {won && (
        <WinCelebration key={round} boardRef={boardBoxRef}
                        training={training && { day: training.day, next: training.next, complete: result?.trainingComplete === true }}
                        moves={moves} best={minMoves} stars={result?.stars ?? null} newBest={result?.newBest ?? false}
                        unlocked={result?.unlocked === true || result?.wildcardWon === true || result?.trainingComplete === true}
                        unlockText={result?.wildcardWon ? t('wildcard.won') : result?.trainingComplete ? t('win.trainingPlate') : null}
                        note={result?.wildcardMissed ? t('wildcard.needMoves', { count: minMoves ?? 0 }) : null}
                        onDone={() => setWon(false)} />
      )}
    </div>
  )
}
