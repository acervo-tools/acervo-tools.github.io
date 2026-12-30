import { seededRandom } from '../base/random.ts'
import { clamp } from '../base/numbers.ts'
import { SPECIES, RED_BEAN } from '../grain/species.ts'
import { World, type Obstacle } from '../grain/world.ts'
import type { Sample } from '../lettering/field.ts'
import type { Bowl, Game, Place } from '../game/logic.ts'
import { SHADOW } from '../painting/porcelain.ts'
import type { Painter } from '../painting/painter.ts'
import { Scene } from './scene.ts'

interface Box {
  x: number
  y: number
  width: number
  height: number
  /** Radius of the corner, or half the width if it is a bowl. */
  corner: number
}

/** The grain is inside the containers, never outside. */
class Containers implements Obstacle {
  readonly boxes: Box[]

  constructor(boxes: Box[]) {
    this.boxes = boxes
  }

  read(x: number, y: number, out: Sample): void {
    out.d = -1e9
    for (const c of this.boxes) {
      const hx = c.width / 2
      const hy = c.height / 2
      const px = x - c.x - hx
      const py = y - c.y - hy
      const qx = Math.abs(px) - hx + c.corner
      const qy = Math.abs(py) - hy + c.corner
      let d: number
      let nx = 0
      let ny = 0
      if (qx > 0 && qy > 0) {
        const l = Math.hypot(qx, qy)
        d = c.corner - l
        nx = (-Math.sign(px) * qx) / l
        ny = (-Math.sign(py) * qy) / l
      } else if (qx > qy) {
        d = c.corner - qx
        nx = -Math.sign(px)
      } else {
        d = c.corner - qy
        ny = -Math.sign(py)
      }
      if (d > out.d) {
        out.d = d
        out.nx = nx
        out.ny = ny
      }
    }
  }
}

interface Flight {
  x0: number
  y0: number
  x1: number
  y1: number
  t: number
  duration: number
  to: Place
  /** It falls from above, instead of going from one place to another. */
  falling?: boolean
}

const FLIGHT_TIME = 0.52
/** How long a bowl takes to settle after the last grain falls into it, in seconds. */
const SETTLE_TIME = 0.7

/**
 * The layers of the world that the table uses. One for the grains at rest, another for the ones in the air
 * and another for the ones waiting out of sight.
 */
const RESTING = 0
const AIRBORNE = 3
const HIDDEN = 4

/**
 * The table of the game, seen from above, with a porcelain tray, two bowls and the grain. Here things are
 * only drawn and moved. What can be done and what it means is up to `Game`.
 */
export class Table extends Scene {
  readonly game: Game
  private world = new World({ capacity: 1 })
  private containers = new Containers([])
  private radius = 12
  /** Index in the world of each grain of the game, and the other way round. */
  private body: number[] = []
  private grain: number[] = []
  private readonly flights = new Map<number, Flight>()
  private readonly raised = new Map<number, number>()
  private readonly targets = new Map<number, { x: number; y: number; t: number }>()
  /** Where in the tray each grain that left it was. */
  private readonly origin = new Map<number, { x: number; y: number }>()
  /** How long each bowl has left to settle. */
  private readonly unsettled: Record<Bowl, number> = { left: 0, right: 0 }
  private inHand: number | null = null
  private handX = 0
  private handY = 0
  private marked: number | null = null
  private r = seededRandom(5)
  private readonly vessels: Record<Place, HTMLElement>
  /** What is in the tray has already fallen, or is falling. */
  private poured = false
  /** It has finished falling and the game can be played. */
  settled = false
  onSettled: () => void = () => {}
  /** Places well spread over the tray, one per grain. */
  private slots: Array<readonly [number, number]> = []
  /** The canvas of the tray and the bowls, below the grain. */
  private readonly backdrop: HTMLCanvasElement
  private porcelainDrawn = false
  /** How much light reaches each grain. Next to the wall of a bowl, less. */
  private readonly shade = { light: new Float32Array(0), buried: new Float32Array(0) }

  constructor(node: HTMLElement, game: Game) {
    super(node)
    this.game = game
    this.vessels = {
      tray: node.querySelector('.tray')!,
      left: node.querySelector('.bowl--left')!,
      right: node.querySelector('.bowl--right')!,
    }
    this.backdrop = node.querySelector<HTMLCanvasElement>('.porcelain')!
  }

  /** Everything there is to do in here starts again. */
  onReset: () => void = () => {}

  /** Each grain of the tray, in a random slot. */
  private deal(): void {
    const world = this.world
    const slots = [...this.slots]
    for (let k = slots.length - 1; k > 0; k--) {
      const j = Math.floor(this.r() * (k + 1))
      ;[slots[k], slots[j]] = [slots[j]!, slots[k]!]
    }
    this.inHand = null
    for (const map of [this.flights, this.raised, this.targets, this.origin]) map.clear()
    for (const g of this.game.grains) {
      const i = this.body[g.id]!
      ;[world.x[i], world.y[i]] = slots[g.id]!
      world.vx[i] = world.vy[i] = world.spin[i] = 0
      world.layer[i] = RESTING
    }
    world.sleepAll()
  }

  /** What is in the tray falls from above. */
  private pour(): void {
    const world = this.world
    this.poured = true
    this.settled = this.instant
    if (this.instant) {
      this.invalidate()
      this.onSettled()
      return
    }
    for (const g of this.game.grains) {
      if (g.place !== 'tray') continue
      const i = this.body[g.id]!
      const flight = this.flights.get(i)
      const [x1, y1] = flight ? [flight.x1, flight.y1] : [world.x[i]!, world.y[i]!]
      this.targets.delete(i)
      this.origin.delete(g.id)
      this.raise(i)
      const x0 = x1 + (this.r() - 0.5) * this.radius * 4
      const y0 = -this.radius * 4
      world.x[i] = x0
      world.y[i] = y0
      this.flights.set(i, { x0, y0, x1, y1, t: -this.r() * 0.75, duration: 0.36 + this.r() * 0.12, to: 'tray', falling: true })
      this.raised.set(i, 1)
    }
    this.invalidate()
  }

  /** Another pile falls, with everything in the tray. */
  nextPile(): void {
    this.deal()
    this.pour()
  }

  /** Out of sight, waiting for someone to arrive. */
  private hide(): void {
    for (const g of this.game.grains) if (g.place === 'tray') this.world.layer[this.body[g.id]!] = HIDDEN
  }

  /** It falls when it is about to be seen, once enough of the table has come into view. */
  private readonly look = (): void => {
    if (this.poured || this.onHold || !this.composed) return
    const { top, bottom } = this.node.getBoundingClientRect()
    if (top < innerHeight * 0.62 && bottom > 0) this.pour()
  }

  override onAppear(): void {
    addEventListener('scroll', this.look, { passive: true })
    if (this.settled) this.onSettled()
    this.look()
  }

  override onRelease(): void {
    this.look()
  }

  override onMotionChange(): void {
    this.poured = this.settled = true
    for (let i = 0; i < this.world.limit; i++) if (this.world.layer[i] === HIDDEN) this.world.layer[i] = RESTING
  }

  override reset(): void {
    this.onReset()
    if (!this.composed) return
    this.deal()
    if (this.instant) return this.invalidate()
    this.poured = this.settled = false
    this.hide()
    this.clearCanvas()
  }

  /** If it is not set up yet, it will fall when it comes into view. */
  override play(): void {
    if (this.composed) this.pour()
  }

  /** The bean that is pointed at to start with, which is the most central one. */
  first(): number | null {
    const c = this.box('tray')
    const [cx, cy] = [c.x + c.width / 2, c.y + c.height * 0.55]
    let [best, nearest]: [number | null, number] = [null, Infinity]
    for (const g of this.game.grains) {
      if (g.species !== RED_BEAN || g.place !== 'tray') continue
      const p = this.positionOf(g.id)
      const d = Math.hypot(p.x - cx, p.y - cy)
      if (d < nearest) [best, nearest] = [g.id, d]
    }
    return best
  }

  /** The tray and the bowls do not move. They are painted once, on their own canvas, below the grain. */
  private drawPorcelain(painter: Painter): void {
    const { backdrop, dpr } = this
    const [width, height] = [backdrop.clientWidth, backdrop.clientHeight]
    if (!width || !height || painter.lost) return
    backdrop.width = Math.round(width * dpr)
    backdrop.height = Math.round(height * dpr)
    const o = backdrop.getBoundingClientRect()
    const box = (e: HTMLElement) => {
      const c = e.getBoundingClientRect()
      return { x: c.left - o.left, y: c.top - o.top, width: c.width, height: c.height }
    }
    const { tray, left, right } = this.vessels
    const style = getComputedStyle(tray)
    painter.begin(backdrop.width, backdrop.height)
    painter.porcelain.paint({
      width,
      height,
      dpr,
      tray: { ...box(tray), corner: parseFloat(style.borderTopLeftRadius), rim: parseFloat(style.borderTopWidth) / 1.25 },
      bowls: [box(left), box(right)],
    })
    if (painter.lost) return
    painter.deliver(backdrop.getContext('2d')!)
    this.porcelainDrawn = true
  }

  /** If the graphics card was missing when composing, they were left unpainted. */
  override draw(painter: Painter): void {
    if (!this.porcelainDrawn) this.drawPorcelain(painter)
    super.draw(painter)
  }

  compose(painter: Painter): void {
    this.porcelainDrawn = false
    this.drawPorcelain(painter)
    const b = this.boxOf(this.vessels.tray)
    this.radius = clamp(Math.sqrt(b.width * b.height) * 0.0295, 7.6, 24)
    const box = (place: Place): Box => {
      const e = this.vessels[place]
      const c = this.boxOf(e)
      // The beans are longer than their collision circle, and need a little air next to the rim.
      const edge = parseFloat(getComputedStyle(e).borderTopWidth) + this.radius * 0.4
      const width = c.width - edge * 2
      const height = c.height - edge * 2
      return {
        x: c.x + edge,
        y: c.y + edge,
        width,
        height,
        corner: place === 'tray' ? Math.max(4, parseFloat(getComputedStyle(e).borderTopLeftRadius) - edge) : Math.min(width, height) / 2,
      }
    }
    this.containers = new Containers([box('tray'), box('left'), box('right')])
    this.flights.clear()
    this.raised.clear()
    this.targets.clear()
    this.origin.clear()
    this.inHand = null
    const n = this.game.grains.length
    this.shade.light = new Float32Array(n)
    this.shade.buried = new Float32Array(n)
    this.world = new World({
      capacity: n,
      gravity: 0,
      tableDrag: 1500,
      depth: 0,
      obstacles: [this.containers],
      friction: 0.2,
      slidingFriction: 0.12,
      seed: 9,
    })
    this.r = seededRandom(5)
    this.body = []
    this.grain = []
    for (const g of this.game.grains) {
      const [x, y] = this.freeSpot(g.place)
      const s = SPECIES[g.species]!
      const i = this.world.put(x, y, this.radius * s.radius * (0.94 + this.r() * 0.12), {
        species: g.species,
        variant: Math.floor(this.r() * 8),
        angle: this.r() * 6.283,
        z: 0.75 + this.r() * 0.25,
      })
      this.body[g.id] = i
      this.grain[i] = g.id
    }
    // They separate on their own before being shown, a little swollen so that some air is left between them.
    const world = this.world
    for (let i = 0; i < world.limit; i++) world.r[i] = world.r[i]! * 1.3
    for (let k = 0; k < 70; k++) world.step(1 / 60)
    for (let i = 0; i < world.limit; i++) world.r[i] = world.r[i]! / 1.3
    world.sleepAll()
    this.slots = this.game.grains.filter((g) => g.place === 'tray').map((g) => [world.x[this.body[g.id]!]!, world.y[this.body[g.id]!]!])
    // With grains already in the bowls there are slots missing, and those are drawn at random.
    while (this.slots.length < n) this.slots.push(this.freeSpot('tray'))
    this.settled = this.poured = this.poured || this.instant
    if (!this.poured) this.hide()
    // With another size, whatever was pointed at is now somewhere else.
    else if (this.composed) this.onSettled()
  }

  private box(place: Place): Box {
    return this.containers.boxes[place === 'tray' ? 0 : place === 'left' ? 1 : 2]!
  }

  private freeSpot(place: Place): [number, number] {
    const c = this.box(place)
    if (place === 'tray') {
      const m = this.radius * 1.6
      return [c.x + m + this.r() * (c.width - 2 * m), c.y + m + this.r() * (c.height - 2 * m)]
    }
    const a = this.r() * 6.283
    const q = Math.sqrt(this.r()) * c.width * 0.24
    return [c.x + c.width / 2 + Math.cos(a) * q, c.y + c.height / 2 + Math.sin(a) * q]
  }

  /** Which container a point falls in, with a little leeway. */
  vesselAt(x: number, y: number): Place | null {
    const m: Sample = { d: 0, nx: 0, ny: 0 }
    for (const place of ['left', 'right', 'tray'] as const) {
      new Containers([this.box(place)]).read(x, y, m)
      if (m.d > -this.radius * 1.5) return place
    }
    return null
  }

  grainAt(x: number, y: number, reach = 14): number | null {
    const world = this.world
    let best: number | null = null
    let nearest = Infinity
    for (let i = 0; i < world.limit; i++) {
      if (!world.alive[i] || this.flights.has(i)) continue
      const d = Math.hypot(world.x[i]! - x, world.y[i]! - y) - world.r[i]!
      if (d < nearest && d < reach) {
        nearest = d
        best = this.grain[i]!
      }
    }
    return best
  }

  positionOf(id: number): { x: number; y: number; r: number } {
    const i = this.body[id]!
    return { x: this.world.x[i]!, y: this.world.y[i]!, r: this.world.r[i]! }
  }

  /** The closest grain in one direction, to go around the table with the arrow keys. */
  neighbour(id: number, dx: number, dy: number): number {
    const p = this.positionOf(id)
    let best = id
    let score = Infinity
    for (const g of this.game.grains) {
      if (g.id === id) continue
      const q = this.positionOf(g.id)
      const along = (q.x - p.x) * dx + (q.y - p.y) * dy
      if (along < 2) continue
      const side = Math.abs((q.x - p.x) * dy - (q.y - p.y) * dx)
      const v = along + side * 2.4
      if (v < score) {
        score = v
        best = g.id
      }
    }
    return best
  }

  mark(id: number | null): void {
    if (this.marked === id) return
    this.marked = id
    this.dirty = true
    this.requestFrame()
  }

  pickUp(id: number, x?: number, y?: number): void {
    const i = this.body[id]!
    const world = this.world
    this.rememberSpot(id)
    this.targets.delete(i)
    this.flights.delete(i)
    this.inHand = id
    this.handX = x ?? world.x[i]!
    this.handY = y ?? world.y[i]!
    this.raise(i)
    if (this.instant) this.followHand()
    this.invalidate()
  }

  private raise(i: number): void {
    const world = this.world
    // In the air it does not collide with anything, nor does the physics move it.
    world.layer[i] = AIRBORNE
    world.vx[i] = world.vy[i] = world.spin[i] = 0
    if (!this.raised.has(i)) this.raised.set(i, 0)
    world.wakeNear(world.x[i]!, world.y[i]!, world.r[i]! * 3)
  }

  carry(x: number, y: number): void {
    this.handX = x
    this.handY = y
    if (this.instant && this.inHand !== null) this.followHand()
    this.requestFrame()
  }

  /** The grain goes to the hand, with inertia if there is animation and stuck to it if not. */
  private followHand(): void {
    const world = this.world
    const i = this.body[this.inHand!]!
    const q = this.instant ? 1 : 0.38
    world.x[i] = world.x[i]! + (this.handX - world.x[i]!) * q
    world.y[i] = world.y[i]! + (this.handY - world.y[i]!) * q
    const a = this.raised.get(i) ?? 0
    this.raised.set(i, a + (1 - a) * (this.instant ? 1 : 0.28))
    this.dirty = true
  }

  /** What is in the hand has not reached it yet. */
  private get following(): boolean {
    if (this.inHand === null || this.instant) return false
    const i = this.body[this.inHand]!
    return Math.hypot(this.handX - this.world.x[i]!, this.handY - this.world.y[i]!) > 0.3 || (this.raised.get(i) ?? 0) < 0.99
  }

  get held(): number | null {
    return this.inHand
  }

  /** Lets go of what is in the hand. If that is no place for it, it goes back to where it was. */
  letGo(place: Place | null, x?: number, y?: number): void {
    const id = this.inHand
    if (id === null) return
    this.inHand = null
    if (place === null) this.send(id, this.game.grains[id]!.place)
    else this.send(id, place, x, y)
  }

  /** Sends a grain to a container through the air. */
  send(id: number, place: Place, x?: number, y?: number, delay = 0): void {
    const i = this.body[id]!
    const world = this.world
    let [x1, y1] = this.freeSpot(place)
    const before = this.origin.get(id)
    if (x !== undefined && y !== undefined) {
      const c = this.box(place)
      const b = world.r[i]! * 1.2
      x1 = clamp(x, c.x + b, c.x + c.width - b)
      y1 = clamp(y, c.y + b, c.y + c.height - b)
    } else if (place === 'tray' && before) {
      x1 = before.x
      y1 = before.y
    }
    this.targets.delete(i)
    const far = Math.hypot(x1 - world.x[i]!, y1 - world.y[i]!)
    this.raise(i)
    this.flights.set(i, {
      x0: world.x[i]!,
      y0: world.y[i]!,
      x1,
      y1,
      t: -delay,
      duration: this.instant ? 0.001 : FLIGHT_TIME * clamp(far / 380, 0.3, 1),
      to: place,
    })
    this.invalidate()
  }

  /**
   * Notes down where it is before someone moves it, so that it can be undone. If it is in the air, where it
   * was going.
   */
  rememberSpot(id: number): void {
    const i = this.body[id]!
    const flight = this.flights.get(i)
    if (this.game.grains[id]!.place === 'tray') this.origin.set(id, flight ? { x: flight.x1, y: flight.y1 } : { x: this.world.x[i]!, y: this.world.y[i]! })
  }

  /** Brings grains closer to the edge of the tray that faces a bowl, without taking them out of it. */
  bringCloser(ids: readonly number[], bowl: Exclude<Place, 'tray'>): void {
    const c = this.box('tray')
    const d = this.box(bowl)
    const cx = c.x + c.width / 2
    const cy = c.y + c.height / 2
    let ux = d.x + d.width / 2 - cx
    let uy = d.y + d.height / 2 - cy
    const l = Math.hypot(ux, uy)
    ux /= l
    uy /= l
    const edge = Math.min(c.width / 2 / Math.max(0.01, Math.abs(ux)), c.height / 2 / Math.max(0.01, Math.abs(uy))) - this.radius * 2.6
    const bx = cx + ux * edge
    const by = cy + uy * edge
    ids.forEach((id, k) => {
      const i = this.body[id]!
      const side = (k - (ids.length - 1) / 2) * this.radius * 3.1
      const x = clamp(bx - uy * side, c.x + this.radius * 2, c.x + c.width - this.radius * 2)
      const y = clamp(by + ux * side, c.y + this.radius * 2, c.y + c.height - this.radius * 2)
      this.targets.set(i, { x, y, t: 0 })
      this.world.wake(i)
    })
    this.invalidate()
  }

  /** Puts everything where the game says, through the air. */
  putInPlace(ids: readonly number[]): void {
    ids.forEach((id, k) => this.send(id, this.game.grains[id]!.place, undefined, undefined, this.instant ? 0 : k * 0.022))
  }

  get active(): boolean {
    return this.flights.size > 0 || this.following || this.targets.size > 0 || this.world.awake > this.airborne()
  }

  /** While falling it passes in front of the text. */
  override get crossesText(): boolean {
    return this.poured && !this.settled
  }

  private airborne(): number {
    let n = 0
    for (const i of this.raised.keys()) if (!this.world.asleep[i]) n++
    return n
  }

  advance(dt: number): void {
    const world = this.world
    for (const [i, v] of this.flights) {
      v.t += dt
      if (v.t < 0) continue
      const u = clamp(v.t / v.duration, 0, 1)
      const s = v.falling ? u * u : u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2
      const arc = v.falling ? 1 - u * u : Math.sin(Math.PI * u)
      world.x[i] = v.x0 + (v.x1 - v.x0) * s
      world.y[i] = v.y0 + (v.y1 - v.y0) * s - (v.falling ? 0 : arc * Math.min(70, Math.abs(v.x1 - v.x0) * 0.16))
      world.angle[i] = world.angle[i]! + dt * 5 * (i % 2 ? 1 : -1) * arc
      this.raised.set(i, Math.max(arc, u < 0.5 ? (this.raised.get(i) ?? 0) * (1 - u) : 0))
      if (u >= 1) {
        this.flights.delete(i)
        this.raised.delete(i)
        world.layer[i] = RESTING
        world.wake(i)
        if (v.to !== 'tray') this.unsettled[v.to] = SETTLE_TIME
      }
    }
    if (this.inHand !== null) this.followHand()
    for (const [i, target] of this.targets) {
      target.t += dt
      const dx = target.x - world.x[i]!
      const dy = target.y - world.y[i]!
      const l = Math.hypot(dx, dy)
      if (l < 3 || target.t > 1.6) {
        this.targets.delete(i)
        continue
      }
      const v = Math.min(620, l * 7 + 60)
      world.vx[i] = (dx / l) * v
      world.vy[i] = (dy / l) * v
      world.wake(i)
    }
    for (const side of ['left', 'right'] as const) this.unsettled[side] = Math.max(0, this.unsettled[side] - dt)
    // The bowls are deep, so what falls inside slides towards the centre. Many do not fit flat and after a
    // while they stay as they are, heaped up. Otherwise they would never stop looking for a place.
    for (const g of this.game.grains) {
      if (g.place === 'tray') continue
      const i = this.body[g.id]!
      if (world.layer[i] || world.asleep[i]) continue
      const strength = clamp(this.unsettled[g.place] / (SETTLE_TIME / 2), 0, 1)
      if (strength === 0) {
        world.halt(i)
        continue
      }
      const c = this.box(g.place)
      const dx = c.x + c.width / 2 - world.x[i]!
      const dy = c.y + c.height / 2 - world.y[i]!
      const l = Math.hypot(dx, dy)
      if (l > c.width * 0.1) {
        world.vx[i] = world.vx[i]! + (dx / l) * 1900 * strength * dt
        world.vy[i] = world.vy[i]! + (dy / l) * 1900 * strength * dt
      }
    }
    world.step(dt)
    if (this.poured && !this.settled && !this.active) {
      this.settled = true
      this.onSettled()
    }
  }

  protected paint(painter: Painter): void {
    const view = { x: 0, y: 0, width: this.width, height: this.height, dpr: this.dpr }
    const { light } = this.shade
    for (const g of this.game.grains) {
      const i = this.body[g.id]!
      light[i] = 0.75
      if (g.place === 'tray') continue
      const c = this.box(g.place)
      const towards = ((c.x + c.width / 2 - this.world.x[i]!) * 0.55 + (c.y + c.height / 2 - this.world.y[i]!) * 0.83) / (c.width / 2)
      light[i] = 0.75 - 0.62 * clamp((towards - 0.1) / 0.7, 0, 1)
    }
    painter.grains.load(this.world, this.shade, this.raised)
    painter.grains.paint({ ...view, layer: 0, strength: 0.62, tint: SHADOW })
    this.onPaint(this.marked === null ? null : this.positionOf(this.marked))
  }

  /** Tells where to put the selection ring, which lives in the page. */
  onPaint: (marker: { x: number; y: number; r: number } | null) => void = () => {}
}
