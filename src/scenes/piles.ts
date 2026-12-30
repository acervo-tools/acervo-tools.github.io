import { clamp } from '../base/numbers.ts'
import { PinnedPane } from '../base/pinned.ts'
import type { Obstacle } from '../grain/world.ts'
import { GrainScene } from './grain.ts'

interface Pile {
  /** Where each grain falls. More of them fall where the pile is higher. */
  where: () => number
  weights: readonly number[]
  /** The grains it will end up with and the ones that have already fallen. */
  quota: number
  placed: number
  /** How many fall per step, which is less than one if it goes slowly. */
  rate: number
  turn: number
}

/** With this friction the slope comes out straight. With more, it forms steps. */
const FRICTION = 0.36
/**
 * How fast they fall, in pixels per second, from when they are seen until they arrive. Any slower and they
 * would come bunched up, collide in the air and spread out. Any faster and they scatter the pile.
 */
const TOP_SPEED = 1000
/** How much the slope rises for each pixel of base. */
const SLOPE = 0.72
/** In which stretch of the run the second pile grows. */
const SECOND = { starts: 0.24, ends: 0.76 }
/** When it plays by itself, the second at which the second pile starts to fall, and the one at which it concludes. */
const SOLO = { nextPile: 2.9, end: 5.8 }

/**
 * Two piles with nothing to hold them, filled by whoever scrolls down. First the one of solved tasks, which
 * does not amount to much, and then the one of what you already know how to do, until it no longer fits on
 * the page. Where the pane cannot be pinned, both fall on arrival. And for whoever arrives through the
 * menu, and so does not scroll, it plays by itself.
 */
export class Piles extends GrainScene {
  private readonly pane: HTMLElement
  private readonly pin: PinnedPane
  private readonly ground: HTMLElement
  private readonly text: HTMLElement
  /** What is said about each pile and what is concluded from the two, one at a time. */
  private readonly sentences: readonly HTMLElement[]
  private readonly labels: readonly HTMLElement[]
  private piles: Pile[] = []
  /** How much of each one has fallen, from 0 to 1. It never goes back. */
  private readonly progress = [0, 0]
  /** Seconds it has been playing by itself, or null if the scroll is in charge. */
  private solo: number | null = null
  /** The height at which the grain appears. */
  private from = 0

  constructor(node: HTMLElement) {
    super(node)
    this.pane = node.parentElement!
    this.pin = new PinnedPane(this.pane)
    this.ground = node.querySelector('.ground')!
    this.text = this.pane.querySelector('.purpose__text')!
    this.sentences = [...this.text.querySelectorAll('span')]
    this.labels = [...node.querySelectorAll<HTMLElement>('.pile')]
    this.text.querySelector('p')!.classList.add('one-at-a-time')
    addEventListener('scroll', () => this.look(), { passive: true })
    this.lightLabels()
    this.showSentence(0)
  }

  override get anchor(): Element {
    return this.pane
  }

  override reset(): void {
    this.solo = null
    this.progress.fill(0)
    for (const pile of this.piles) pile.placed = pile.turn = 0
    this.openFloor()
    this.lightLabels()
    this.showSentence(0)
  }

  override play(): void {
    this.solo = 0
    this.invalidate()
  }

  override onRelease(): void {
    this.look()
  }

  /** Also if the labels grow, because the floor is on top of them. */
  protected override layoutShifted(): boolean {
    return super.layoutShifted() || Math.abs(this.boxOf(this.ground).y - this.floor) > 1
  }

  compose(): void {
    const { width } = this
    this.floor = this.boxOf(this.ground).y
    this.radius = clamp(width * 0.0068, 5, 12)
    const r = this.radius
    const sentence = this.boxOf(this.text.lastElementChild!)
    this.keepClearOf(this.text.children)
    this.from = this.edge() - r * 2

    // The big one leans on a wall that is already outside the page, and that is why a slope is seen.
    const wall = width + r * 5
    const edge: Obstacle = {
      read: (x, _y, s) => {
        s.d = wall - x
        s.nx = -1
        s.ny = 0
      },
    }
    // Friction sets the slope, and the base and the grains come from the height.
    const grains = (height: number): number => Math.round((height * height) / (5.4 * r * r))
    const toSentence = this.floor - sentence.y - sentence.height - r * 4
    const room = Math.max((this.floor - this.boxOf(this.node).y) * 0.74, toSentence)
    // The small one, much smaller than the big one even where the big one cannot be very big.
    const mound = Math.min(width * 0.07 + 34, width * 0.11, room * 0.33, toSentence)
    // On the axis of its label. If the labels are stacked, where it would be if they were side by side.
    const label = this.boxOf(this.labels[0]!)
    const centre = label.x + Math.min(label.width, width * 0.45) / 2
    // The slope starts past the small one and a few grains beyond, so that the floor can be seen between the
    // two even on a phone, however the loose ones fall.
    const peak = Math.min(room, (wall - centre - mound * 2.2 - r * 4.4) * SLOPE)
    const base = (peak / SLOPE) * 0.86
    const count = [grains(mound) * 2, grains(peak)] as const
    this.piles = [
      { where: () => centre + (this.r() + this.r() - 1) * mound * 0.7, weights: [0, 0, 0, 4, 8, 2], quota: count[0], placed: 0, rate: count[0] / (60 * 2.2), turn: 0 },
      { where: () => wall - r * 2 - base * (1 - Math.sqrt(this.r())), weights: [2, 9, 0, 0, 0, 0], quota: count[1], placed: 0, rate: count[1] / (60 * 2.1), turn: 0 },
    ]
    this.createWorld({
      // Twice as many fit, because while some leave the others are already falling.
      capacity: this.piles.reduce((s, pile) => s + pile.quota, 0) * 2 + 20,
      seed: 23,
      obstacles: [edge],
      bounds: { x0: -r * 3, x1: wall + r, y1: this.height + 80 },
      friction: FRICTION,
      slidingFriction: FRICTION * 0.75,
      topSpeed: TOP_SPEED,
    })
    this.look()
  }

  override onMotionChange(): void {
    this.solo = null
    PinnedPane.realign()
    this.look()
  }

  private look(): void {
    if (this.piles.length === 0 || this.onHold) return
    if (this.solo !== null && !this.movedAway) return
    this.solo = null
    const target = this.instant ? [1, 1] : this.pin.pinned ? this.byScrolling() : this.byAppearing()
    let changed = false
    target.forEach((v, k) => {
      if (v <= this.progress[k]!) return
      this.progress[k] = v
      changed = true
    })
    if (!changed) return
    this.lightLabels()
    this.pending = true
    this.requestFrame()
  }

  /** Each label lights up when its pile starts to fall. */
  private lightLabels(): void {
    this.labels.forEach((e, k) => e.classList.toggle('unlit', this.progress[k]! <= 0))
  }

  /** Someone has scrolled up while it was playing by itself. */
  private get movedAway(): boolean {
    return this.pin.pinned && this.pin.point < 0.9
  }

  /**
   * The sentence is always the one for where you are, even when scrolling up. While each pile falls it is the
   * one about that pile, and then the concluding one.
   */
  private showSentence(current: 0 | 1 | 2): void {
    this.sentences.forEach((e, k) => e.classList.toggle('quiet', k !== current))
  }

  /**
   * With the pane pinned, the first starts as it comes into view and ends soon, and the second takes up the
   * middle of the run.
   */
  private byScrolling(): number[] {
    const p = this.pin.point
    this.showSentence(p < SECOND.starts ? 0 : p < SECOND.ends ? 1 : 2)
    return [clamp((p + 0.3) / 0.45, 0, 1), clamp((p - SECOND.starts) / (SECOND.ends - SECOND.starts), 0, 1)]
  }

  /**
   * If it goes past like the others, both fall at the same time as it comes into view, and once it is seen
   * whole they are already there.
   */
  private byAppearing(): number[] {
    const { top, height } = this.node.getBoundingClientRect()
    const whole = Math.max(0, innerHeight - height)
    const starts = Math.min(innerHeight * 0.9, whole + innerHeight * 0.62)
    const v = clamp((starts - Math.floor(top)) / (starts - whole), 0, 1)
    return [v, v]
  }

  private toFall(k: number): number {
    const pile = this.piles[k]!
    return Math.floor(pile.quota * this.progress[k]!) - pile.placed
  }

  get active(): boolean {
    return this.solo !== null || this.world.awake > 0 || this.piles.some((_, k) => this.toFall(k) > 0)
  }

  /** The same as what is seen when scrolling down, but with the clock. */
  private playAlone(dt: number): void {
    const t = (this.solo! += dt)
    this.progress[0] = 1
    if (t >= SOLO.nextPile) this.progress[1] = 1
    this.lightLabels()
    this.showSentence(t < SOLO.nextPile ? 0 : t < SOLO.end ? 1 : 2)
    if (t >= SOLO.end) this.solo = null
  }

  advance(dt: number): void {
    if (this.solo !== null) this.playAlone(dt)
    for (const [k, pile] of this.piles.entries()) {
      this.weights = pile.weights
      for (pile.turn += pile.rate; pile.turn >= 1; pile.turn--) {
        if (this.toFall(k) <= 0) continue
        this.drop(pile.where(), this.from - this.r() * 30, { vy: TOP_SPEED, drift: 10 })
        pile.placed++
      }
    }
    this.move(dt)
  }
}
