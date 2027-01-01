import { clamp, ease } from '../base/numbers.ts'
import { PinnedPane } from '../base/pinned.ts'
import { PEA, MAIZE } from '../grain/species.ts'
import type { Obstacle } from '../grain/world.ts'
import { Cord, type Route } from '../thread/cord.ts'
import { layRoute } from '../thread/route.ts'
import type { Painter } from '../painting/painter.ts'
import { GrainScene } from './grain.ts'

/** The grains of each pile, and the ones that fit in a narrow window. */
const GRAINS = 96
const FEW = 60
/** The fastest they fall, in pixels per second, the same as in “The idea”. */
const TOP_SPEED = 1000
/** At which point of the run, from 0 to 1, each sentence starts. */
const SENTENCE_AT = [-Infinity, 0.13, 0.44, 0.58, 0.82] as const
/** Between which two points the scroll lays the thread. */
const LAYING = { starts: 0.14, ends: 0.41 }
/** Where the pane cannot be pinned it looks as it does at this point, with the thread tied. */
const TIED = 0.5
/**
 * When it plays by itself, the second at which each thing happens. The clock waits for the piles to be done and
 * for the grains to have crossed.
 */
const SOLO = { lays: 2.7, laid: 4.7, tied: 5.1, passing: 6.8, end: 7.6 }
/** The grains that cross, and the seconds between one and the next. */
const PASSING = 3
const BETWEEN = 0.42

interface Traveller {
  i: number
  /** Which point of the thread it is at. */
  s: number
  /** The thread has been cut and it is on its way back to your pile. */
  returning: boolean
  x0: number
  y0: number
  t: number
}

/**
 * Two piles, yours and someone else's, and the word hebra written with a single thread that goes from one to
 * the other. With the pane pinned, what each sentence says happens as you scroll down. And for whoever
 * arrives through the menu, and so does not scroll, it plays by itself.
 */
export class Hebra extends GrainScene {
  private readonly pane: HTMLElement
  private readonly pin: PinnedPane
  private readonly sentences: readonly HTMLElement[]
  private readonly names: readonly HTMLElement[]
  private cord: Cord | null = null
  private route: Route | null = null
  private centres: readonly [number, number] = [0, 0]
  /** The height at which the grain appears. */
  private from = 0
  private perPile = GRAINS
  private toFall = 0
  /** The seconds the last one still needs to get down, and whether both piles are already done. */
  private airTime = 0
  private pilesDone = false
  /** How far from the centre the last one set off. */
  private offset = 0
  private started = false
  /** Seconds it has been playing by itself, or null if the scroll is in charge. */
  private solo: number | null = null
  private current = 0
  private toPass = 0
  /** Grains of yours that are already on the other side. */
  private passed = 0
  private travellers: Traveller[] = []
  private readonly raised = new Map<number, number>()

  constructor(node: HTMLElement) {
    super(node)
    this.pane = node.parentElement!
    this.pin = new PinnedPane(this.pane)
    this.sentences = [...this.pane.querySelectorAll<HTMLElement>('.hebra__text span')]
    this.names = [...this.pane.querySelectorAll<HTMLElement>('.hebra__names p')]
    this.pane.querySelector('.hebra__text p')!.classList.add('one-at-a-time')
    addEventListener('scroll', () => this.look(), { passive: true })
    this.showSentence()
  }

  override get anchor(): Element {
    return this.pane
  }

  private showSentence(): void {
    this.sentences.forEach((e, k) => e.classList.toggle('quiet', k !== this.current))
  }

  override onAppear(): void {
    this.look()
  }
  override onRelease(): void {
    this.look()
  }
  override onMotionChange(): void {
    this.solo = null
    PinnedPane.realign()
    this.look()
  }

  override reset(): void {
    this.started = this.pilesDone = false
    this.solo = null
    this.toFall = this.toPass = this.passed = this.current = 0
    this.travellers = []
    this.raised.clear()
    if (this.route) this.cord = new Cord(this.route)
    this.showSentence()
    this.openFloor()
  }

  override play(): void {
    this.solo = 0
    this.start()
    this.look()
  }

  private start(): void {
    this.started = true
    this.toFall = this.perPile
    this.invalidate()
  }

  /** It starts when the place where it falls is about to be seen. */
  private get comingIntoView(): boolean {
    const { bottom } = this.node.getBoundingClientRect()
    return bottom > 0 && bottom < innerHeight * 1.15
  }

  /** Someone has scrolled up while it was playing by itself. */
  private get movedAway(): boolean {
    return this.pin.pinned && this.pin.point < 0.9
  }

  /**
   * Which point of the run is on show. It is the one the page is at or, if it plays by itself, the one the
   * clock says.
   */
  private get point(): number {
    if (!this.pin.pinned) return TIED
    const t = this.solo
    if (t === null) return this.pin.point
    if (t < SOLO.lays) return 0
    if (t < SOLO.tied) return LAYING.starts + (LAYING.ends - LAYING.starts) * clamp((t - SOLO.lays) / (SOLO.laid - SOLO.lays), 0, 1)
    return t < SOLO.passing ? SENTENCE_AT[2] : SENTENCE_AT[3]
  }

  /**
   * The same as what is seen when scrolling down, but with the clock. The menu takes you to the end of the
   * run, so when it finishes you are already there.
   */
  private playAlone(dt: number): void {
    const t = this.solo!
    if (this.toPass > 0 || this.travellers.length > 0 || (!this.pilesDone && t + dt >= SOLO.lays)) return
    this.solo = t + dt < SOLO.end ? t + dt : null
    this.look()
  }

  /** What is seen depends only on the point. When scrolling up, the thread goes back to how it was. */
  private look(): void {
    const c = this.cord
    if (!c || this.onHold) return
    if (this.solo !== null && this.movedAway) this.solo = null
    if (!this.started) {
      // Without motion there is no fall to wait for, and it is shown already done.
      if (!this.instant && !this.comingIntoView) return
      this.start()
    }
    const { point, current: before } = this
    // It comes out of your pile, and waits until the pile is done.
    const target = this.pilesDone ? clamp((point - LAYING.starts) / (LAYING.ends - LAYING.starts), 0, 1) : 0
    const current = SENTENCE_AT.findLastIndex((at) => point >= at)
    if (target === c.target && current === before) return
    c.target = target
    this.current = current
    if (current !== before) {
      this.showSentence()
      if (current === 4) c.cut()
      else c.remake()
      const tied = current >= 2
      c.tie(tied)
      this.toPass = current === 3 ? PASSING : 0
      if (current === 4 || !tied) this.recall()
    }
    this.invalidate()
  }

  /** Where each pile falls, which is above its name, and the height it settles at. */
  private measure(): { floor: number; ceiling: number; centres: [number, number] } {
    const { y, height } = this.boxOf(this.node)
    const [yours, theirs] = this.names.map((e) => this.boxOf(e)).map((c) => c.x + c.width / 2)
    return { ceiling: y, floor: y + height, centres: [yours!, theirs!] }
  }

  /** Also if the floor or the names move. */
  protected override layoutShifted(): boolean {
    const { floor, centres } = this.measure()
    return super.layoutShifted() || Math.abs(floor - this.floor) > 1 || centres.some((x, k) => Math.abs(x - this.centres[k]!) > 1)
  }

  compose(): void {
    const { width } = this
    const { floor, ceiling, centres } = this.measure()
    this.floor = floor
    this.centres = centres
    this.radius = clamp(width * 0.0066, 5, 11)
    this.keepClearOf(this.pane.querySelector('.hebra__text')!.children)
    this.from = this.edge() - this.radius * 2
    this.perPile = width < 760 ? FEW : GRAINS
    this.route = layRoute({ width, ceiling, floor, radius: this.radius, centres })
    const before = this.cord
    this.cord = new Cord(this.route)
    if (before) this.cord.resume(before)
    // Each person keeps their own. What rolls does not go past the middle, and the floor can be seen between the two.
    const middle: Obstacle = {
      read: (x, _y, s) => {
        const d = x - (centres[0] + centres[1]) / 2
        s.d = Math.abs(d) - this.radius * 2
        s.nx = d < 0 ? -1 : 1
        s.ny = 0
      },
    }
    // Between two names that are very close, the pile has to hold together more.
    const friction = this.perPile === FEW ? 0.7 : 0.5
    // Twice as many fit, because while some leave the others are already falling.
    this.createWorld({ capacity: this.perPile * 4 + 40, seed: 83, obstacles: [middle], friction, slidingFriction: friction * 0.75, topSpeed: TOP_SPEED })
    this.toFall = this.started ? this.perPile : 0
    // If something takes the piles away with grains on the thread, those count as arrived.
    this.passed += this.travellers.filter((v) => !v.returning).length
    this.travellers = []
    this.raised.clear()
    this.look()
  }

  /** Without a thread there is no crossing, and the ones on their way go back to your pile. */
  private recall(): void {
    const world = this.world
    for (const v of this.travellers) if (!v.returning) Object.assign(v, { returning: true, x0: world.x[v.i]!, y0: world.y[v.i]!, t: 0 })
  }

  /** Takes the highest grain of your pile and puts it on the thread. */
  private sendNext(): void {
    this.toPass--
    const world = this.world
    let i = -1
    for (let k = 0; k < world.limit; k++) {
      if (!world.alive[k] || world.layer[k] || world.species[k] !== MAIZE || world.x[k]! > this.width / 2) continue
      if (i < 0 || world.y[k]! < world.y[i]!) i = k
    }
    if (i < 0) return
    world.layer[i] = 3
    world.wakeNear(world.x[i]!, world.y[i]!, this.radius * 4)
    this.travellers.push({ i, s: 0, returning: false, x0: world.x[i]!, y0: world.y[i]!, t: 0 })
    this.raised.set(i, 0)
  }

  get active(): boolean {
    if (!this.started || !this.cord) return false
    return this.solo !== null || !this.pilesDone || this.toFall > 0 || !this.cord.still || this.travellers.length > 0 || this.toPass > 0 || this.world.awake > 0
  }

  /** Only while falling does the grain pass in front of the text. */
  override get crossesText(): boolean {
    return !this.pilesDone
  }

  advance(dt: number): void {
    const c = this.cord!
    if (this.solo !== null) this.playAlone(dt)
    if (this.instant) c.finish()
    if (this.toFall > 0) this.fall()
    else if (!this.pilesDone && (this.airTime -= dt) <= 0) {
      this.pilesDone = true
      this.look()
    }
    if (!c.still) c.step(dt)
    const last = this.travellers.at(-1)
    if (this.toPass > 0 && c.ready && this.toFall <= 0 && (!last || last.t > BETWEEN)) this.sendNext()
    for (const v of this.travellers) this.travel(v, dt)
    this.travellers = this.travellers.filter((v) => this.raised.has(v.i))
    this.brake(dt)
    this.move(dt)
  }

  /**
   * What gets away from a pile stops soon. If it rolled on it would end up far away, and they would no longer
   * be two piles.
   */
  private brake(dt: number): void {
    const world = this.world
    const far = this.radius * (this.perPile === FEW ? 11 : 16)
    const kept = Math.exp(-12 * dt)
    for (let i = 0; i < world.limit; i++) {
      if (!world.alive[i] || world.layer[i] || world.asleep[i]) continue
      if (this.centres.every((x) => Math.abs(world.x[i]! - x) > far)) world.vx[i] = world.vx[i]! * kept
    }
  }

  /**
   * One in each pile, and never on top of the previous one, because they would collide in the air and the
   * pile would come out scattered.
   */
  private fall(): void {
    this.toFall--
    this.airTime = (this.floor - this.from) / TOP_SPEED
    const r = this.radius
    let x: number
    do x = (this.r() + this.r() - 1) * r * (this.perPile === FEW ? 8.4 : 16)
    while (Math.abs(x - this.offset) < r * 1.75)
    this.offset = x
    // The last ones to fall are the ones you had already passed on, which end up on top of the other pile.
    const pile = this.toFall < this.passed ? 1 : 0
    this.drop(this.centres[pile] + x, this.from, { vy: TOP_SPEED, species: MAIZE, drift: 10 })
    // On the opposite side, so that if both fall in the same pile they do not collide either.
    this.drop(this.centres[1] - x, this.from - r * 2, { vy: TOP_SPEED, species: PEA, drift: 10 })
  }

  private travel(v: Traveller, dt: number): void {
    const world = this.world
    const c = this.cord!
    v.t += dt
    if (v.returning) {
      const u = this.instant ? 1 : clamp(v.t / 0.7, 0, 1)
      const s = ease(u)
      world.x[v.i] = v.x0 + (this.centres[0] - v.x0) * s
      world.y[v.i] = v.y0 + (this.floor - this.radius * 12 - v.y0) * s - Math.sin(Math.PI * u) * 60
      this.raised.set(v.i, Math.sin(Math.PI * u))
      if (u >= 1) this.land(v.i)
      return
    }
    // It climbs onto the thread, goes along the whole word in little more than two seconds and comes down on
    // the other side.
    const total = c.n - 1
    const speed = (this.instant ? 1e6 : c.word / 2.2) * (0.35 + 0.65 * clamp(v.t * 1.5, 0, 1))
    v.s = Math.min(total, v.s + speed * dt)
    const k = Math.min(total - 1, Math.floor(v.s))
    const f = v.s - k
    const x = c.x[k]! + (c.x[k + 1]! - c.x[k]!) * f
    const y = c.y[k]! + (c.y[k + 1]! - c.y[k]!) * f
    const rise = clamp(v.t / 0.25, 0, 1)
    world.x[v.i] = v.x0 + (x - v.x0) * rise
    world.y[v.i] = v.y0 + (y - v.y0) * rise
    world.angle[v.i] = world.angle[v.i]! + dt * 9
    this.raised.set(v.i, 0.45 * rise)
    if (v.s < c.word || (v.s < total && !this.hasArrived(v.i))) return
    this.land(v.i)
    // With a little hop, to the top of the pile.
    world.vx[v.i] = (this.centres[1] - world.x[v.i]!) * 3
    world.vy[v.i] = -300
    this.passed++
  }

  /** Whether the one on the thread has reached the ones already in the pile. */
  private hasArrived(i: number): boolean {
    const world = this.world
    for (let k = 0; k < world.limit; k++) {
      if (world.alive[k] && !world.layer[k] && Math.hypot(world.x[k]! - world.x[i]!, world.y[k]! - world.y[i]!) < world.r[k]! + world.r[i]!) return true
    }
    return false
  }

  private land(i: number): void {
    const world = this.world
    world.layer[i] = 0
    world.vx[i] = world.vy[i] = 0
    world.wake(i)
    this.raised.delete(i)
  }

  protected override paint(painter: Painter): void {
    const c = this.cord
    if (!c) return
    const view = { x: 0, y: 0, width: this.width, height: this.height, dpr: this.dpr }
    if (c.out > 0 && !c.gone) this.paintThread(painter, view)
    this.lighting.measure(this.world)
    painter.grains.load(this.world, this.lighting, this.raised)
    for (const layer of [1, 0]) {
      // What leaves does so behind, and does not show below the floor line.
      painter.clip((layer ? this.floor : this.height) * this.dpr)
      painter.grains.paint({ ...view, layer, tint: [0.02, 0.03, 0.13], strength: 0.72 })
    }
    painter.clip()
  }

  /** Up to the tip, even if it falls between two points. What goes below the floor is not seen. */
  private paintThread(painter: Painter, view: { width: number; height: number }): void {
    const c = this.cord!
    const tip = Math.max(1, (c.n - 1) * c.out)
    const pieces: Array<[number, number]> = c.cutAt < 0 ? [[0, c.n]] : [[0, c.cutAt + 1], [c.cutAt + 1, c.n]]
    const { smoothed } = c
    painter.clip(this.floor * this.dpr)
    for (const what of ['shadow', 'thread'] as const) {
      for (const [from, end] of pieces) {
        if (from >= tip) continue
        const to = Math.min(end, Math.ceil(tip) + 1)
        painter.thread.paint(...smoothed, [from, to], this.route!.thickness, view, what, (tip - from) / (to - 1 - from))
      }
    }
    painter.clip()
  }
}
