import Phaser from 'phaser'
import { phaser as C, palette } from '../theme.js'
import { CELL_STATES, defaultLook } from '../themes.js'
import { tap, turn, specials } from '../engine/engine.js'
import { startState } from './startBoard.js'
import { neighbourCells } from '../engine/training.js'
import { emojiTexture, emojiDisplaySize } from './emojiTexture.js'

// Board-only scene. All rules live in src/engine/engine.js (shared with the tests and
// equivalent to the factory's engine); this scene draws the board, turns taps into
// engine calls and reports what happened through game events:
//   'boardClick'  { r, c, changed, board, clicks, rule, color }   every tap on a cell (also no-op
//                 taps); rule = rule-table index looked up, color = new colour (null if unchanged)
//   'won'         { clicks }                          the goal cell reached its goal colour (emitted at once;
//                                                     the React side delays the dialog briefly)
//   'specialTap'  { kind, r, c, taps }                a tap on a blocked / clock cell (ignored) or on the
//                                                     bomb below its taps_to_explode (kind 'bomb', taps =
//                                                     taps so far); 'boardClick' (changed false) comes too
//   'boom'        { r, c, byTap }                     the bomb went off -- emitted 300 ms after the tap when
//                                                     a colour set it off (the triggering colour is shown
//                                                     meanwhile), at once for the last tap on the bomb. The
//                                                     scene takes no more taps; React shows the explosion
//                                                     and the rubble, and its Retry remounts the board.
//   'wheelTurn'   { moved, won }                      the swap wheel was turned: moved = the two fields swapped
//                                                     (a move; false when they held the same colour). Not a
//                                                     'boardClick': the telemetry does not record turns.
//
// Special cells (src/engine/engine.js tap, schema board.special_cells): blocked cells are dark,
// hatched holes; the bomb cell shows a bomb (NOT which object sets it off -- that is for the player
// to find out); both mirror cells get a frame, a translucent mirror sheen over the whole cell (the
// state stays visible) and a dashed straight line between them; the clock cell bulges out (rounded square + a circle big enough to hide the
// square's corners, drawn above its neighbours, may reach over them or off the board) and shows its
// colour cycle as states placed on a circle (no ring line drawn) -- the current state big at the top, the others small and faded -- that turns counter-
// clockwise by one step (CLOCK_TURN_MS) after every move. When the bomb goes off the cells are
// knocked out of line (_wreck: shifted, tilted, squeezed, overlapping) and the bomb is gone: its
// cell shows black burn traces (_scorch). Swap wheel: a copper plate under its two fields and a copper
// wheel (rim, three spokes with knobs, hub) on the middle of their common edge, above the board. A tap
// on the wheel turns it half round (WHEEL_TURN_MS); when the fields hold different colours, the two
// whole fields (background and object) travel round each other (clockwise, like the wheel, on a flat
// half oval, a little smaller half way so they stay on the board) and swap places.
// Taps on the rest of the two fields act as usual; a tap during the swap finishes it at once and then
// counts. With "reduce motion" the swap happens at once.
//
// What a cell shows (colour, or an emoji on a background) comes from the game's look: the
// active theme with its per-game choices drawn (src/themes.js drawLook, registry 'look'); the
// theme never changes what a tap does.
//
// Training castle (registry 'training' true, src/engine/training.js): hovering a cell brightens its
// neighbours. Goal intro (registry 'goalIntro' = its length in ms, 0 / false = none; GameScreen
// decides: the training castle and the first levels after it): the goal object blinks in the goal
// cell with a pointing hand at the start.
//
// The canvas size follows the board's shape (see boardCanvasSize), so any board up to
// 9 rows x 6 cols fills the available screen area with Phaser.Scale.FIT.

export const CELL = 96
export const GAP = 6
export const PAD = 14
const RADIUS = 10
const FRAME = 8            // width (and outer corner radius) of the golden frame on the goal cell
const EMOJI_SIZE = 54      // size of a theme's cell emoji in px (cells are CELL - GAP = 90 px)
const HOVER_ALPHA = 0.18   // training: white wash over the hovered cell's neighbours
const BLINK_MS = 250       // goal intro: one fade of the blinking goal object
const CLOCK_BULGE = 1.28   // the clock cell's circle: this x the cell's half side as radius
const CLOCK_SQUARE_RADIUS = 16  // corner radius of the clock's square: round enough to stay inside the circle
const CLOCK_ARROW_AT = -Math.PI * 3 / 4   // the turning arrow's place on the outer circle: half past 10
const CLOCK_OUTLINE_LIGHTEN = 18 // the clock's outline: the normal cell outline, this much lighter (Phaser lighten %)
const CLOCK_BIG = 50       // size of the current state
const CLOCK_SMALL = 23     // size of the other states (on the ring)
const CLOCK_TOP = 12       // the current state's centre: this far above the clock's centre
const CLOCK_EDGE = 2.5     // gap from the outer circle to the other states (squeezed out to the border)
// The clock's layout, from the cell's size: the outer circle's inner radius, the current state's
// centre (`top`, above the clock's centre) and the radius the other states sit on.
const clockGeom = () => {
  const inner = ((CELL - GAP) / 2) * CLOCK_BULGE - 3
  return {
    top: CLOCK_TOP,
    ring: inner - CLOCK_EDGE - CLOCK_SMALL / 2,
  }
}
const CLOCK_TURN_MS = 450  // one step of the ring
export const BOOM_SHOW_MS = 300   // the triggering colour is shown this long before the explosion
const WHEEL_SIZE = 0.52 * CELL     // the swap wheel's diameter
const WHEEL_HIT = WHEEL_SIZE / 2 + 4   // a tap this close to the wheel's centre turns it
const WHEEL_TURN_MS = 380          // one half turn of the wheel = the swap of its two fields
const WHEEL_PLATE_OUT = 4          // the copper plate reaches this far beyond the two fields
const WHEEL_ARC = 0.45             // the swap path: a half oval, this x as wide across as along (a half circle
                                   //   would carry a field on the board's edge off the canvas)
const WHEEL_SHRINK = 0.14          // ... and the fields this much smaller half way
const WHEEL_GEAR_TURN = 0.21 * Math.PI  // the big top gear turns this far per swap (the others follow by their size); 30 % of the first 0.7 pi (user, 2026-12-23)
// The clockwork on the wheel plate (user choice 2026-12-23, proposal A): plate units, x across and y along
// the pair (y < 0 = the first wheel field), centre = the wheel. Gears with a `parent` mesh with it at
// `angle` (degrees); a chain runs over the two sprockets `chain` (equal size: they turn alike).
const CLOCKWORK = [
  { id: 'a', r: 24, color: 'wheelCopper', spokes: 5, at: [8, -66], rot: 0.2 },
  { id: 'b', r: 14, color: 'wheelBrass', spokes: 4, parent: 'a', angle: 180 },
  { id: 'c', r: 9, color: 'wheelBrass', spokes: 0, parent: 'a', angle: 70 },
  { id: 'd', r: 14, color: 'wheelBrass', spokes: 4, at: [-24, 62], rot: 0.4, chainedTo: 'b' },
  { id: 'e', r: 20, color: 'wheelCopper', spokes: 5, parent: 'd', angle: 10 },
  { id: 'f', r: 8, color: 'wheelBrass', spokes: 0, parent: 'e', angle: -80 },
]
const CLOCKWORK_CHAIN = { from: 'b', to: 'd', r: 10, link: 5.2 }

/** Screen geometry of cell (r, c) of the board canvas inside `boardEl` (its Board container):
 *  { x, y } = centre and size = side in CSS pixels, relative to boardEl; null if not mounted. */
export function cellOnScreen(boardEl, inst, r, c) {
  const canvas = boardEl?.querySelector('canvas')
  if (!canvas) return null
  const rect = canvas.getBoundingClientRect()
  const box = boardEl.getBoundingClientRect()
  const k = rect.width / boardCanvasSize(inst).width
  return {
    x: rect.left - box.left + (PAD + c * CELL + CELL / 2) * k,
    y: rect.top - box.top + (PAD + r * CELL + CELL / 2) * k,
    size: (CELL - GAP) * k,
    board: { left: rect.left - box.left, top: rect.top - box.top, width: rect.width, height: rect.height },
  }
}

export function boardCanvasSize(inst) {
  const { rows, cols } = inst.board
  return { width: cols * CELL + 2 * PAD, height: rows * CELL + 2 * PAD }
}

export default class GameScene extends Phaser.Scene {
  constructor() {
    super({ key: 'LifeOfColorsScene' })
  }

  create() {
    this.inst = this.registry.get('instance')
    const { rows, cols } = this.inst.board
    this.rows = rows
    this.cols = cols
    this.state = startState(this.inst)   // { board, bombTaps, hideStart } (src/engine/engine.js)
    this.special = specials(this.inst)
    this.locked = false                   // the bomb went off: no more taps
    const looks = this.registry.get('look') ?? defaultLook()
    this.cellLook = Object.fromEntries(CELL_STATES.map((v) => {
      const look = looks[v]
      const style = { color: look.emojiColor, glow: look.emojiGlow ? palette[look.emojiGlow] : null }
      return [v, {
        fill: C[look.fill], border: C[look.border], alpha: look.emojiAlpha ?? 1,
        emoji: look.emoji ? emojiTexture(this, look.emoji, EMOJI_SIZE, style) : null,
      }]
    }))
    this.clicks = 0
    this.won = false

    const { width, height } = boardCanvasSize(this.inst)
    this.add.rectangle(width / 2, height / 2, width, height, C.gameBg)
    this.swap = null                      // the running wheel swap (tween); a new tap finishes it first
    this.still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (this.special.wheel) this._addWheelPlate()   // under the cells

    this.cells = []
    for (let r = 0; r < rows; r++) {
      const row = []
      for (let c = 0; c < cols; c++) {
        const { x, y } = this._center(r, c)
        // One container per cell (tap animations move it): background + optional emoji.
        const g = this.add.graphics()
        const label = this.add.image(0, 0, '__DEFAULT').setVisible(false)
        const cell = this.add.container(x, y, [g, label])
        cell.g = g
        cell.label = label
        row.push(cell)
        this._drawCell(cell, r, c)
      }
      this.cells.push(row)
    }
    this._addGoalShine()
    this._addSpecials()

    this.training = Boolean(this.registry.get('training'))
    if (this.training) this._addHover()
    const introMs = Number(this.registry.get('goalIntro')) || 0
    if (introMs > 0) this._showGoalIntro(introMs)

    this.input.on('pointerdown', this._onPointerDown, this)
    this.game.events.emit('sceneReady', this)
  }

  get board() {
    return this.state.board
  }

  _center(r, c) {
    return { x: PAD + c * CELL + CELL / 2, y: PAD + r * CELL + CELL / 2 }
  }

  _isGoal(r, c) {
    const [gr, gc] = this.inst.goal.at
    return r === gr && c === gc
  }

  // 'blocked' | 'bomb' | 'clock' | null: the special cell drawn at (r, c) (mirror cells look normal).
  _specialAt(r, c) {
    const sp = this.special
    if (sp.blocked.some(([x, y]) => x === r && y === c)) return 'blocked'
    if (sp.bomb && sp.bomb.at[0] === r && sp.bomb.at[1] === c) return 'bomb'
    if (sp.clock && sp.clock.at[0] === r && sp.clock.at[1] === c) return 'clock'
    return null
  }

  _drawCell(cell, r, c) {
    const s = CELL - GAP
    const h = s / 2
    const kind = this._specialAt(r, c)
    if (kind) {
      this._drawSpecialCell(cell, kind)
      return
    }
    const v = this.board[r][c]
    const look = this.cellLook[v]
    const g = cell.g
    g.clear()
    let o = 0  // inset of the coloured cell (FRAME on the goal cell, inside its golden frame)
    let rad = RADIUS
    if (this._isGoal(r, c)) {
      g.fillStyle(C.goalGoldDark)
      g.fillRoundedRect(-h, -h, s, s, FRAME)
      g.fillStyle(C.goalGold)
      g.fillRoundedRect(-h + 2, -h + 2, s - 4, s - 4, FRAME - 2)
      o = FRAME
      rad = RADIUS - 4
    }
    g.fillStyle(look.border)
    g.fillRoundedRect(-h + o, -h + o, s - 2 * o, s - 2 * o, rad)
    g.fillStyle(look.fill)
    g.fillRoundedRect(-h + o + 3, -h + o + 3, s - 2 * o - 6, s - 2 * o - 6, rad - 2)
    cell.label.setVisible(Boolean(look.emoji))
    if (look.emoji) {
      // the goal cell's emoji is a little smaller so it stays inside the golden frame
      const size = emojiDisplaySize(EMOJI_SIZE) * (o ? (s - 2 * o) / s : 1)
      cell.label.setTexture(look.emoji).setDisplaySize(size, size).setAlpha(look.alpha)
    }
  }

  // Blocked / bomb / clock cell background (their content: _addSpecials).
  _drawSpecialCell(cell, kind) {
    const s = CELL - GAP
    const h = s / 2
    const g = cell.g
    g.clear()
    const [fill, border] = kind === 'blocked' ? [C.blockedFill, C.blockedBorder]
      : kind === 'bomb' ? [C.bombFill, C.bombBorder]
      // clock: a normal (uncoloured) cell's fill, its outline a little lighter to set it apart
      : [this.cellLook.U.fill, Phaser.Display.Color.ValueToColor(this.cellLook.U.border).lighten(CLOCK_OUTLINE_LIGHTEN).color]
    const rad = kind === 'clock' ? CLOCK_SQUARE_RADIUS : RADIUS
    g.fillStyle(border)
    g.fillRoundedRect(-h, -h, s, s, rad)
    if (kind === 'clock') g.fillCircle(0, 0, h * CLOCK_BULGE)       // the bulge: square + circle
    g.fillStyle(fill)
    g.fillRoundedRect(-h + 3, -h + 3, s - 6, s - 6, rad - 2)
    if (kind === 'clock') {
      const R = h * CLOCK_BULGE
      g.fillCircle(0, 0, R - 3)
      // an arrowhead on the outer circle at half past 10, pointing along it counter-clockwise (the
      // ring's turning direction)
      const a = CLOCK_ARROW_AT, rr = R - 1.5
      const px = rr * Math.cos(a), py = rr * Math.sin(a)
      const tx = Math.sin(a), ty = -Math.cos(a)      // counter-clockwise tangent (screen y points down)
      const nx = Math.cos(a), ny = Math.sin(a)       // outward normal
      g.fillStyle(border)
      g.fillTriangle(px - tx * 4 - nx * 7, py - ty * 4 - ny * 7, px - tx * 4 + nx * 7, py - ty * 4 + ny * 7,
        px + tx * 8, py + ty * 8)
    }
    if (kind === 'blocked') {
      // diagonal hatching inside the cell: lines x - y = d, clipped to the inner square
      const lo = -h + 7, hi = h - 7
      g.lineStyle(3, C.blockedHatch, 1)
      for (let d = -(hi - lo) + 8; d < hi - lo; d += 14) {
        const x1 = Math.max(lo, lo + d), x2 = Math.min(hi, hi + d)
        g.lineBetween(x1, x1 - d, x2, x2 - d)
      }
    }
    if (kind !== 'bomb') cell.label.setVisible(false)
  }

  // Special-cell decorations, once: bomb + trigger badge, mirror frames + link, the clock's ring.
  _addSpecials() {
    const sp = this.special
    const s = CELL - GAP
    const h = s / 2
    const item = (v, size) => {
      // one state as the board draws it: its emoji (or drawn object), else a small colour square
      const look = this.cellLook[v]
      if (look.emoji) {
        const img = this.add.image(0, 0, look.emoji).setAlpha(look.alpha)
        img.sizeTo = (px) => img.setDisplaySize(emojiDisplaySize(px), emojiDisplaySize(px))
        img.sizeTo(size)
        return img
      }
      const g = this.add.graphics()
      g.fillStyle(look.border)
      g.fillRoundedRect(-10, -10, 20, 20, 5)
      g.fillStyle(look.fill)
      g.fillRoundedRect(-8, -8, 16, 16, 4)
      g.sizeTo = (px) => g.setScale(px / 20)
      g.sizeTo(size)
      return g
    }
    if (sp.bomb) {
      const [r, c] = sp.bomb.at
      const cell = this.cells[r][c]
      const size = emojiDisplaySize(EMOJI_SIZE * 0.85)
      cell.label.setTexture(emojiTexture(this, '💣', EMOJI_SIZE)).setDisplaySize(size, size).setAlpha(1).setVisible(true)
      this.bombCell = cell
    }
    if (sp.mirror) {
      const link = this.add.graphics().setDepth(5)
      // the link: a dashed straight line between the two cells, from frame edge to frame edge
      const [a, b] = sp.mirror.map(([r, c]) => this._center(r, c))
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy)
      const ux = dx / len, uy = dy / len
      const t0 = Math.min(h / Math.max(Math.abs(ux), 1e-6), h / Math.max(Math.abs(uy), 1e-6)) + 4
      link.lineStyle(3, C.mirrorLink, 0.55)
      for (let t = t0; t < len - t0; t += 16) {
        const t1 = Math.min(t + 8, len - t0)
        link.lineBetween(a.x + ux * t, a.y + uy * t, a.x + ux * t1, a.y + uy * t1)
      }
      link.lineStyle(4, C.mirrorLink, 0.95)
      for (const [r, c] of sp.mirror) {
        const p = this._center(r, c)
        // mirror sheen over the whole cell: a light tint and two diagonal glints, clipped to the cell
        const mask = this.make.graphics({ x: p.x, y: p.y }, false)
        mask.fillStyle(C.white)
        mask.fillRoundedRect(-h, -h, s, s, RADIUS)
        const sheen = this.add.graphics({ x: p.x, y: p.y }).setDepth(4)
        sheen.fillStyle(C.mirrorLink, 0.13)
        sheen.fillRect(-h, -h, s, s)
        sheen.fillStyle(C.mirrorGlint, 0.24)
        sheen.fillPoints([{ x: -h - 10, y: h - 22 }, { x: h - 22, y: -h - 10 }, { x: h + 4, y: -h - 10 }, { x: -h - 10, y: h + 4 }], true)
        sheen.fillStyle(C.mirrorGlint, 0.14)
        sheen.fillPoints([{ x: -h + 14, y: h + 10 }, { x: h + 10, y: -h + 14 }, { x: h + 10, y: -h + 24 }, { x: -h + 24, y: h + 10 }], true)
        sheen.setMask(mask.createGeometryMask())
        link.strokeRoundedRect(p.x - h - 2, p.y - h - 2, s + 4, s + 4, RADIUS + 2)
      }
    }
    if (sp.wheel) this._addWheel()
    if (sp.clock) {
      const [r, c] = sp.clock.at
      const cell = this.cells[r][c]
      cell.setDepth(3)            // the bulge reaches over the neighbouring cells
      this.clockCell = cell
      this.clockItems = sp.clock.cycle.map((v) => {
        const it = item(v, CLOCK_SMALL)
        cell.add(it)
        return it
      })
      this.clockIndex = sp.clock.cycle.indexOf(this.board[r][c])
      this._layoutClock(0)
    }
  }

  // Swap wheel: the copper plate under its two fields (seen as an edge round them and in the gap).
  _addWheelPlate() {
    const [a, b] = this.special.wheel.map(([r, c]) => this._center(r, c))
    const h = (CELL - GAP) / 2 + WHEEL_PLATE_OUT
    const x0 = Math.min(a.x, b.x) - h, y0 = Math.min(a.y, b.y) - h
    const w = Math.abs(a.x - b.x) + 2 * h, ht = Math.abs(a.y - b.y) + 2 * h
    const g = this.add.graphics()
    g.fillStyle(C.wheelCopper)
    g.fillRoundedRect(x0, y0, w, ht, RADIUS + 6)
    g.fillStyle(C.wheelCopperDark)
    g.fillRoundedRect(x0 + 3, y0 + 3, w - 6, ht - 6, RADIUS + 3)
    this._addClockwork(x0 + 3, y0 + 3, w - 6, ht - 6)
  }

  // The clockwork on the plate, under the two fields: it shows (and turns, _turnClockwork) while they
  // swap. Built in plate units along the pair and turned across for a side-by-side pair; clipped to
  // the plate's inner face.
  _addClockwork(x, y, w, h) {
    const [a, b] = this.special.wheel.map(([r, c]) => this._center(r, c))
    const across = Math.abs(a.x - b.x) > Math.abs(a.y - b.y)          // the two fields side by side
    const gears = {}
    for (const s of CLOCKWORK) {
      const n = Math.max(6, Math.round(s.r * 0.62)), step = 2 * Math.PI / n
      let gx, gy, rot, sign = 1, ratio = 1
      if (s.parent) {
        const p = gears[s.parent], th = s.angle * Math.PI / 180, d = (p.r + s.r) * 0.9 - 1.5
        gx = p.x + d * Math.cos(th); gy = p.y + d * Math.sin(th)
        const e = (((th - p.rot - 0.25 * p.step) / p.step) % 1 + 1) % 1   // the parent's tooth phase at the contact
        rot = th + Math.PI - 0.75 * step + e * step                         // so the teeth interleave
        sign = -p.sign; ratio = p.ratio * p.r / s.r
      } else {
        [gx, gy] = s.at; rot = s.rot
        if (s.chainedTo) ({ sign, ratio } = gears[s.chainedTo])
      }
      const g = this._drawGear(s.r, n, C[s.color], s.spokes, rot).setPosition(gx, gy)
      gears[s.id] = { x: gx, y: gy, r: s.r, rot, step, sign, ratio, g }
    }
    const chain = this.add.graphics()
    const box = this.add.container((a.x + b.x) / 2, (a.y + b.y) / 2, [chain, ...Object.values(gears).map((q) => q.g)])
      .setRotation(across ? -Math.PI / 2 : 0)
    const mask = this.make.graphics({ add: false })
    mask.fillStyle(0xffffff)
    mask.fillRoundedRect(x, y, w, h, RADIUS + 3)
    box.setMask(mask.createGeometryMask())
    const { from, to, r, link } = CLOCKWORK_CHAIN
    this.clockwork = { gears: Object.values(gears), chain, turned: 0,
      chainPath: { p: gears[from], q: gears[to], r, link, spin: gears[from].sign * gears[from].ratio } }
    this._turnClockwork(0)
  }

  // One gear, drawn round (0, 0): teeth, optional spokes in a dark hub ring, a light axle.
  _drawGear(r, n, color, spokes, rot) {
    const g = this.add.graphics()
    const ri = r - 0.18 * r - 2, step = 2 * Math.PI / n
    const pts = []
    for (let k = 0; k < n; k++) {
      const a = rot + step * k
      for (const [f, rr] of [[0, ri], [0.12, r], [0.38, r], [0.5, ri]]) {
        pts.push(new Phaser.Math.Vector2(rr * Math.cos(a + f * step), rr * Math.sin(a + f * step)))
      }
    }
    g.fillStyle(color)
    g.fillPoints(pts, true)
    g.lineStyle(1.6, C.wheelShade)
    g.strokePoints(pts, true)
    if (spokes) {
      const rin = ri * 0.62
      g.fillStyle(C.wheelCopperDark)
      g.fillCircle(0, 0, rin)
      g.lineStyle(1.2, C.wheelShade)
      g.strokeCircle(0, 0, rin)
      g.lineStyle(Math.max(2.5, r * 0.16), color)
      for (let k = 0; k < spokes; k++) {
        const a = rot + 2 * Math.PI * k / spokes
        g.lineBetween(0, 0, rin * Math.cos(a), rin * Math.sin(a))
      }
    }
    g.fillStyle(C.wheelCopperLight)
    g.fillCircle(0, 0, Math.max(2.2, r * 0.2))
    g.lineStyle(1.2, C.wheelShade)
    g.strokeCircle(0, 0, Math.max(2.2, r * 0.2))
    return g
  }

  // The clockwork turned by `turned` (radians of the first gear since the start): every gear by its
  // ratio and direction, the chain's links moved along their loop by the same distance.
  _turnClockwork(turned) {
    const cw = this.clockwork
    cw.turned = turned
    for (const q of cw.gears) q.g.setRotation(q.sign * q.ratio * turned)
    const { p, q, r, link, spin } = cw.chainPath
    const L = Math.hypot(q.x - p.x, q.y - p.y), ux = (q.x - p.x) / L, uy = (q.y - p.y) / L, nx = -uy, ny = ux
    const total = 2 * L + 2 * Math.PI * r, n = Math.floor(total / link), along = total / n
    const shift = ((-spin * turned * r) % total + total) % total   // links move with the sprocket's rim
    const g = cw.chain
    g.clear()
    for (let k = 0; k < n; k++) {
      const s = (k * along + shift) % total
      let x, y, a
      if (s < L) { x = p.x + nx * r + ux * s; y = p.y + ny * r + uy * s; a = Math.atan2(uy, ux) }
      else if (s < L + Math.PI * r) {
        const b = Math.atan2(ny, nx) - (s - L) / r
        x = q.x + r * Math.cos(b); y = q.y + r * Math.sin(b); a = b - Math.PI / 2
      } else if (s < 2 * L + Math.PI * r) {
        const u = s - L - Math.PI * r
        x = q.x - nx * r - ux * u; y = q.y - ny * r - uy * u; a = Math.atan2(-uy, -ux)
      } else {
        const b = Math.atan2(-ny, -nx) - (s - 2 * L - Math.PI * r) / r
        x = p.x + r * Math.cos(b); y = p.y + r * Math.sin(b); a = b - Math.PI / 2
      }
      const hw = link * 0.475, ca = Math.cos(a), sa = Math.sin(a)
      g.lineStyle(4.6, C.wheelShade)
      g.lineBetween(x - hw * ca, y - hw * sa, x + hw * ca, y + hw * sa)
      g.lineStyle(2.8, C.wheelChain)
      g.lineBetween(x - hw * 0.8 * ca, y - hw * 0.8 * sa, x + hw * 0.8 * ca, y + hw * 0.8 * sa)
    }
  }

  // Swap wheel: drawn on a 100-unit square round its centre, scaled to WHEEL_SIZE, on the middle of
  // the two fields' common edge, above everything on the board.
  _addWheel() {
    const [a, b] = this.special.wheel.map(([r, c]) => this._center(r, c))
    this.wheelAt = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const shadow = this.add.graphics()
    shadow.fillStyle(C.overlayBlack, 0.35)
    shadow.fillCircle(0, 4, 49)
    const rim = this.add.graphics()
    rim.fillStyle(C.gameBg, 0.8)
    rim.fillCircle(0, 0, 32)
    rim.lineStyle(13, C.wheelShade)
    rim.strokeCircle(0, 0, 32)
    rim.lineStyle(9, C.wheelCopper)
    rim.strokeCircle(0, 0, 32)
    const spokes = [0, 60, 120].map((deg) => {
      const g = this.add.graphics().setAngle(deg)
      g.fillStyle(C.wheelCopper)
      g.fillRoundedRect(-4, -46, 8, 92, 4)
      g.lineStyle(2, C.wheelShade)
      g.strokeRoundedRect(-4, -46, 8, 92, 4)
      for (const y of [-43, 43]) {
        g.fillStyle(C.wheelCopperLight)
        g.fillCircle(0, y, 6.5)
        g.strokeCircle(0, y, 6.5)
      }
      return g
    })
    const hub = this.add.graphics()
    hub.fillStyle(C.wheelCopperLight)
    hub.fillCircle(0, 0, 11)
    hub.lineStyle(2.5, C.wheelShade)
    hub.strokeCircle(0, 0, 11)
    this.wheelShadow = shadow.setPosition(this.wheelAt.x, this.wheelAt.y).setScale(WHEEL_SIZE / 100).setDepth(6)
    this.wheel = this.add.container(this.wheelAt.x, this.wheelAt.y, [rim, ...spokes, hub])
      .setScale(WHEEL_SIZE / 100).setDepth(6)
  }

  _onWheel(pointer) {
    return Boolean(this.wheel) && Math.hypot(pointer.x - this.wheelAt.x, pointer.y - this.wheelAt.y) <= WHEEL_HIT
  }

  // A tap on the wheel: it turns half round and the two fields travel round each other on a half
  // circle (whole fields: background and object, empty fields too) and swap places, then the board
  // shows the new state with every field back in its place; meanwhile the clockwork on the plate
  // turns (_turnClockwork). Equal fields (e.g. both empty) travel
  // the same way, but the engine counts no move (noop) and the board does not change.
  _turnWheel() {
    const res = turn(this.inst, this.state)
    const angle = this.wheel.angle + 180
    if (this.still) this.wheel.setAngle(angle)
    else this.tweens.add({ targets: this.wheel, angle, duration: WHEEL_TURN_MS, ease: 'Sine.easeInOut' })
    const moved = res.event === 'move'
    this.game.events.emit('wheelTurn', { moved, won: res.won })
    if (res.event === 'ignored') return
    const [[ar, ac], [br, bc]] = this.special.wheel
    const cells = [this.cells[ar][ac], this.cells[br][bc]]
    const home = [this._center(ar, ac), this._center(br, bc)]
    const finish = () => {
      this.state = res.state
      cells.forEach((cell, k) => cell.setPosition(home[k].x, home[k].y).setScale(1).setDepth(0))
      this._drawCell(cells[0], ar, ac)
      this._drawCell(cells[1], br, bc)
      this.swap = null
      if (res.won) {
        this.won = true
        this.hover?.clear()
        this.game.events.emit('won', { clicks: this.clicks })
      }
    }
    if (this.still) return finish()
    const m = this.wheelAt
    cells.forEach((cell) => cell.setDepth(5))
    const t = { v: 0 }
    const gear0 = this.clockwork.turned
    this.swap = this.tweens.add({
      targets: t, v: 1, duration: WHEEL_TURN_MS, ease: 'Sine.easeInOut',
      onUpdate: () => {
        const ca = Math.cos(Math.PI * t.v), sa = Math.sin(Math.PI * t.v) * WHEEL_ARC   // clockwise, like the wheel
        cells.forEach((cell, k) => {
          const dx = home[k].x - m.x, dy = home[k].y - m.y
          cell.setPosition(m.x + dx * ca - dy * sa, m.y + dy * ca + dx * sa)
          cell.setScale(1 - WHEEL_SHRINK * Math.sin(Math.PI * t.v))
        })
        this._turnClockwork(gear0 + WHEEL_GEAR_TURN * t.v)
      },
      onComplete: finish,
    })
  }

  // The clock's ring with the turn `t` (0..1) of the step to the next state done: the current
  // state high up near the centre, big and opaque; the others along the ring (out near the
  // border) clockwise in cycle order, small and faded. Turning moves every state counter-clockwise
  // by one place, sliding in and out between that spot and the ring.
  _layoutClock(t) {
    const n = this.clockItems.length
    const geo = clockGeom()
    let top = null
    this.clockItems.forEach((it, k) => {
      const slot = (((k - this.clockIndex - t) % n) + n) % n
      const far = Math.min(1, Math.min(slot, n - slot))   // 0 at the top, 1 one place away or more
      const a = -Math.PI / 2 + (slot * 2 * Math.PI) / n
      const rr = geo.top + (geo.ring - geo.top) * far
      it.setPosition(rr * Math.cos(a), rr * Math.sin(a))
      it.sizeTo(CLOCK_BIG - (CLOCK_BIG - CLOCK_SMALL) * far)
      it.setAlpha(1 - 0.45 * far)
      if (far < 0.5) top = it
    })
    if (top) this.clockCell.bringToTop(top)
  }

  _turnClock() {
    const [r, c] = this.special.clock.at
    const target = this.special.clock.cycle.indexOf(this.board[r][c])
    this.clockTurn?.stop()
    this._layoutClock(0)
    const turn = { t: 0 }
    this.clockTurn = this.tweens.add({
      targets: turn, t: 1, duration: CLOCK_TURN_MS, ease: 'Sine.easeInOut',
      onUpdate: () => this._layoutClock(turn.t),
      onComplete: () => { this.clockIndex = target; this.clockTurn = null; this._layoutClock(0) },
      onStop: () => { this.clockIndex = target; this._layoutClock(0) },
    })
  }

  // The bomb went off: every cell is knocked out of line -- shifted, tilted and squeezed, the more the
  // nearer the blast at (br, bc), overlapping in a random order. Jerky on purpose
  // (a few steps, no smooth tween); happens under the BOOM, so the player sees the result after it.
  _wreck(br, bc) {
    this._scorch()
    const rnd = (a, b) => a + Math.random() * (b - a)
    const order = []
    this.cells.forEach((row, r) => row.forEach((cell, c) => order.push({ cell, r, c })))
    for (const { cell, r, c } of order) {
      const near = Math.max(0, 1 - 0.28 * Math.max(Math.abs(r - br), Math.abs(c - bc)))
      const push = 10 + 26 * near
      const awayX = Math.sign(c - bc) || (Math.random() < 0.5 ? -1 : 1)
      const awayY = Math.sign(r - br) || (Math.random() < 0.5 ? -1 : 1)
      const to = {
        x: cell.x + awayX * rnd(0.3, 1) * push + rnd(-6, 6),
        y: cell.y + awayY * rnd(0.3, 1) * push + rnd(-6, 6),
        angle: rnd(-1, 1) * (8 + 28 * near),
        scaleX: rnd(0.78, 1.08), scaleY: rnd(0.72, 1.05),
      }
      this.tweens.add({ targets: cell, ...to, duration: 240, ease: 'Stepped', easeParams: [3] })
      cell.setDepth(Math.random() * 2)
    }
  }

  // The bomb is gone after the explosion: its cell shows black burn traces -- a ragged charred blotch,
  // soot streaks running out from it and a few soot specks -- instead of the bomb.
  _scorch() {
    const cell = this.bombCell
    if (!cell) return
    cell.label.setVisible(false)
    this.time.delayedCall(260, () => cell.setDepth(2.5))   // after _wreck's shuffle: over its neighbours
    const rnd = (a, b) => a + Math.random() * (b - a)
    const g = cell.g
    const h = (CELL - GAP) / 2
    g.clear()
    // burnt ground: ash grey, so the black traces show (the bomb cell itself was nearly black)
    g.fillStyle(C.bombAshEdge)
    g.fillRoundedRect(-h, -h, 2 * h, 2 * h, RADIUS)
    g.fillStyle(C.bombAsh)
    g.fillRoundedRect(-h + 3, -h + 3, 2 * h - 6, 2 * h - 6, RADIUS - 2)
    // streaks first (under the blotch), out to and a little beyond the cell's edge
    for (let k = 0; k < 13; k++) {
      const a = (k / 13) * Math.PI * 2 + rnd(-0.2, 0.2)
      const r0 = rnd(14, 20), r1 = rnd(h * 0.85, h * 1.25)
      g.fillStyle(C.bombScorch, rnd(0.6, 0.9))
      const w = rnd(0.12, 0.22)
      g.fillTriangle(Math.cos(a - w) * r0, Math.sin(a - w) * r0, Math.cos(a + w) * r0, Math.sin(a + w) * r0,
                     Math.cos(a) * r1, Math.sin(a) * r1)
    }
    // the charred blotch: a ragged ring of points, then a darker heart
    const blotch = (rMin, rMax, colour, alpha) => {
      const pts = Array.from({ length: 18 }, (_, k) => {
        const a = (k / 18) * Math.PI * 2, r = rnd(rMin, rMax)
        return { x: Math.cos(a) * r, y: Math.sin(a) * r }
      })
      g.fillStyle(colour, alpha)
      g.fillPoints(pts, true)
    }
    blotch(26, 38, C.bombSoot, 0.9)
    blotch(14, 26, C.bombScorch, 1)
    // soot specks
    for (let k = 0; k < 9; k++) {
      const a = rnd(0, Math.PI * 2), r = rnd(h * 0.55, h * 0.95)
      g.fillStyle(C.bombScorch, rnd(0.6, 0.95))
      g.fillCircle(Math.cos(a) * r, Math.sin(a) * r, rnd(1.5, 3.5))
    }
  }

  // Light reflection sweeping over the goal cell's golden frame, in a random direction,
  // repeated after a random pause of 3-11 s.
  _addGoalShine() {
    const [gr, gc] = this.inst.goal.at
    const { x, y } = this._center(gr, gc)
    const s = CELL - GAP
    const h = s / 2

    // Mask = the frame only (a ring built from four bands; the outer corners stay rounded).
    const mask = this.make.graphics({ x, y }, false)
    mask.fillStyle(C.goalShine)
    mask.fillRoundedRect(-h, -h, s, FRAME, { tl: FRAME, tr: FRAME, bl: 0, br: 0 })
    mask.fillRoundedRect(-h, h - FRAME, s, FRAME, { tl: 0, tr: 0, bl: FRAME, br: FRAME })
    mask.fillRect(-h, -h + FRAME, FRAME, s - 2 * FRAME)
    mask.fillRect(h - FRAME, -h + FRAME, FRAME, s - 2 * FRAME)

    // A band of light, long enough to cover the cell's diagonal; it travels along its local x axis.
    const len = h * 1.5
    const shine = this.add.graphics({ x, y })
    shine.fillStyle(C.goalShine, 0.75)
    shine.fillRect(-8, -len, 16, 2 * len)
    shine.setMask(mask.createGeometryMask())
    shine.setVisible(false)

    const sweep = () => {
      const a = Math.random() * Math.PI * 2
      const dx = Math.cos(a) * len
      const dy = Math.sin(a) * len
      shine.setRotation(a + Phaser.Math.FloatBetween(-0.35, 0.35))  // slight random slant
      shine.setVisible(true)
      this.tweens.add({
        targets: shine,
        x: { from: x - dx, to: x + dx },
        y: { from: y - dy, to: y + dy },
        duration: 650,
        ease: 'Sine.easeInOut',
        onComplete: () => {
          shine.setVisible(false)
          schedule()
        },
      })
    }
    const schedule = () => this.time.delayedCall(Phaser.Math.Between(3000, 11000), sweep)
    schedule()
  }

  // Cell [r, c] under a pointer, or null off the board.
  _cellAt(pointer) {
    const c = Math.floor((pointer.x - PAD) / CELL)
    const r = Math.floor((pointer.y - PAD) / CELL)
    return r < 0 || r >= this.rows || c < 0 || c >= this.cols ? null : [r, c]
  }

  // Training: the neighbours of the hovered cell get a light wash (drawn above the cells).
  _addHover() {
    this.hover = this.add.graphics().setDepth(10)
    this.hoverAt = null
    const s = CELL - GAP
    const h = s / 2
    const draw = (at) => {
      const key = at ? at.join(',') : null
      if (key === this.hoverAt) return
      this.hoverAt = key
      this.hover.clear()
      if (!at || this.won) return
      this.hover.fillStyle(C.white, HOVER_ALPHA)
      for (const [nr, nc] of neighbourCells(at[0], at[1], this.rows, this.cols)) {
        const { x, y } = this._center(nr, nc)
        this.hover.fillRoundedRect(x - h, y - h, s, s, RADIUS)
      }
    }
    this.input.on('pointermove', (pointer) => draw(this._cellAt(pointer)))
    this.input.on('gameout', () => draw(null))
  }

  // The goal object blinks in the goal cell for `ms`, a hand points at it.
  _showGoalIntro(ms) {
    const [gr, gc] = this.inst.goal.at
    const { x, y } = this._center(gr, gc)
    const look = this.cellLook[this.inst.goal.color]
    const inner = CELL - GAP - 2 * FRAME
    const parts = []
    if (look.emoji) {
      const size = emojiDisplaySize(EMOJI_SIZE) * inner / (CELL - GAP)
      parts.push(this.add.image(0, 0, look.emoji).setDisplaySize(size, size))
    } else {
      const g = this.add.graphics()
      g.fillStyle(look.border)
      g.fillRoundedRect(-inner / 2, -inner / 2, inner, inner, RADIUS - 4)
      g.fillStyle(look.fill)
      g.fillRoundedRect(-inner / 2 + 3, -inner / 2 + 3, inner - 6, inner - 6, RADIUS - 6)
      parts.push(g)
    }
    const goal = this.add.container(x, y, parts).setDepth(11).setAlpha(0)
    this.tweens.add({
      targets: goal, alpha: { from: 0, to: 1 }, duration: BLINK_MS, yoyo: true,
      repeat: Math.max(0, Math.round(ms / (2 * BLINK_MS)) - 1),
      onComplete: () => goal.destroy(),
    })
    // The hand sits in the neighbouring column, pointing at the goal (left of it if possible).
    const fromLeft = gc > 0 || this.cols === 1
    const hx = fromLeft ? x - CELL * 0.78 : x + CELL * 0.78
    const hand = this.add.image(hx, y, emojiTexture(this, fromLeft ? '👉' : '👈', EMOJI_SIZE))
      .setDisplaySize(emojiDisplaySize(EMOJI_SIZE), emojiDisplaySize(EMOJI_SIZE)).setDepth(12)
    const bob = this.tweens.add({ targets: hand, x: hx + (fromLeft ? 10 : -10), duration: 300, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' })
    this.time.delayedCall(ms, () => {
      bob.stop()
      this.tweens.add({ targets: hand, alpha: 0, duration: 200, onComplete: () => hand.destroy() })
    })
  }

  _onPointerDown(pointer) {
    this.swap?.complete()              // a tap during a wheel swap: the swap ends at once, the tap counts
    if (this.won || this.locked) return
    if (this._onWheel(pointer)) {
      this._turnWheel()
      return
    }
    const at = this._cellAt(pointer)
    if (!at) return
    const [r, c] = at

    const res = tap(this.inst, this.state, r, c)   // the full rule, incl. special cells
    const cell = this.cells[r][c]
    this.clicks += 1
    const click = (changed) => this.game.events.emit('boardClick', {
      r, c, changed, board: this.board, clicks: this.clicks, rule: res.rule, color: changed ? res.changed[0][2] : null,
    })
    const pop = (x, y) => this.tweens.add({ targets: this.cells[x][y], scale: { from: 0.82, to: 1 }, duration: 160, ease: 'Back.easeOut' })
    const wiggle = (target, deg = 5) => this.tweens.add({ targets: target, angle: { from: -deg, to: 0 }, duration: 160, ease: 'Sine.easeOut' })

    if (res.event === 'move') {
      this.state = res.state
      for (const [x, y] of res.changed) {
        if (this.special.clock && this.special.clock.at[0] === x && this.special.clock.at[1] === y) {
          this._turnClock()
        } else {
          this._drawCell(this.cells[x][y], x, y)
          pop(x, y)
        }
      }
      click(true)
      if (res.won) {
        this.won = true
        this.hover?.clear()
        this.game.events.emit('won', { clicks: this.clicks })
      }
    } else if (res.event === 'noop') {
      wiggle(cell)   // tiny wiggle so the player sees the tap registered
      click(false)
    } else if (res.event === 'ignored') {
      click(false)   // blocked / clock cell: nothing happens (React explains it on the first tap)
      this.game.events.emit('specialTap', { kind: this.special.type, r, c, taps: 0 })
    } else if (res.event === 'bomb_warn') {
      this.state = res.state
      this.tweens.add({ targets: cell, angle: { from: -12, to: 0 }, duration: 260, ease: 'Elastic.easeOut' })
      click(false)
      this.game.events.emit('specialTap', { kind: 'bomb', r, c, taps: res.state.bombTaps })
    } else if (res.event === 'boom') {
      this.locked = true
      this.hover?.clear()
      click(false)   // the triggering tap is no move
      const byTap = res.shown === this.board
      if (!byTap) {
        // show the triggering colour for a moment (the state itself is already back at the start)
        const shownState = { ...this.state, board: res.shown }
        const keep = this.state
        this.state = shownState
        for (const [x, y] of res.changed) {
          this._drawCell(this.cells[x][y], x, y)
          pop(x, y)
        }
        this.state = keep
      }
      this.time.delayedCall(byTap ? 0 : BOOM_SHOW_MS, () => {
        this.game.events.emit('boom', { r, c, byTap })
        this._wreck(r, c)
      })
    }
  }
}
