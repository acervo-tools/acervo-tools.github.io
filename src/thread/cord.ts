import { clamp } from '../base/numbers.ts'
import { onCurve } from './route.ts'

export type Point = [x: number, y: number]
/** The other three points of the curve the tail makes as it leaves the word. */
export type Pose = readonly [Point, Point, Point]

export interface Route {
  /** Evenly spaced points of the word, in scene pixels. */
  drawing: Point[]
  /** How many points the tail has. */
  tail: number
  /** Distance between points of the drawing. */
  step: number
  thickness: number
  /** Below this it is out of sight. */
  floor: number
  poses: Readonly<Record<'loose' | 'taut', Pose>>
}

const GRAVITY = 2300
const ITERATIONS = 14
/** How far the tip lags behind whoever leads it, and the least the whole thread takes to come out, in seconds. */
const LAG = 0.09
const FULL_TIME = 0.8
/** How much it vibrates when it tightens, in pixels. */
const RIPPLE = 13
/** Seconds the word takes to come unstitched, and the loose end on the other side to let go. */
const UNSTITCH = 1.1
const LOOSE_END = 0.28

/**
 * The thread. The word is a drawing that the cord is held to. The tail follows it in a single curve, which
 * moves on springs and hangs or reaches the other side. It comes out as far as it is told to. When it is cut
 * it comes unstitched, letting go of the drawing from the cut onwards, and falls until it is out of sight.
 */
export class Cord {
  readonly n: number
  readonly word: number
  readonly x: Float32Array
  readonly y: Float32Array
  readonly drawing: Point[]
  /** How much has come out, from 0 to 1, and how far it has to get. */
  out = 0
  target = 0
  /** Where it has been cut, or -1. */
  cutAt = -1
  private readonly px: Float32Array
  private readonly py: Float32Array
  private readonly restLength: number
  /** The points in the shortest loop there can be. */
  private readonly stride: number
  private readonly bottom: number
  private readonly poses: Route['poses']
  /** The curve of the tail, with the point it leaves from, the other three and how fast each one moves. */
  private readonly curve: [Point, Point, Point, Point]
  private readonly tailSpeed: [Point, Point, Point] = [[0, 0], [0, 0], [0, 0]]
  private state: 'loose' | 'taut' = 'loose'
  private length = 0
  private calm = 0
  /** Seconds since it was last tied, let go or cut. */
  private elapsed = 0

  constructor({ drawing, tail, step, thickness, floor, poses }: Route) {
    this.drawing = drawing
    this.word = drawing.length
    this.n = drawing.length + tail
    this.restLength = step
    this.stride = Math.max(3, Math.round((thickness * 3.7) / step))
    this.bottom = floor + thickness
    this.poses = poses
    this.x = new Float32Array(this.n)
    this.y = new Float32Array(this.n)
    const [a, b, d] = poses.loose
    this.curve = [[...drawing[drawing.length - 1]!], [...a], [...b], [...d]]
    this.place()
    this.px = this.x.slice()
    this.py = this.y.slice()
  }

  /** Whole, and taut all the way to the other side. */
  get ready(): boolean {
    const [ax, ay] = this.poses.taut[2]
    const [x, y] = this.curve[3]
    return this.out >= 1 && this.cutAt < 0 && this.state === 'taut' && Math.hypot(x - ax, y - ay) < 6
  }

  get still(): boolean {
    return this.calm > 24 && (this.cutAt >= 0 || this.out === this.target)
  }

  /** Cut, and none of it is in sight any more. */
  get gone(): boolean {
    return this.cutAt >= 0 && this.still
  }

  /** Someone holds it on the other side, or stops doing so. */
  tie(v: boolean): void {
    const state = v ? 'taut' : 'loose'
    if (state === this.state) return
    this.state = state
    this.elapsed = 0
    this.calm = 0
  }

  /** If it was cut, another one comes out from the beginning. */
  remake(): void {
    if (this.cutAt < 0) return
    this.cutAt = -1
    this.out = 0
    this.calm = 0
    this.placeTail()
  }

  cut(): void {
    if (this.cutAt >= 0) return
    this.cutAt = this.word + Math.floor((this.n - this.word) * 0.35)
    this.elapsed = 0
    this.calm = 0
    this.px.set(this.x)
    this.py.set(this.y)
  }

  /** Takes whatever is left of the animation as done, for anyone who prefers not to see motion. */
  finish(): void {
    this.out = this.target
    this.placeTail()
  }

  /** It has been remade at another size and ends up like the previous one was, without replaying the way there. */
  resume(previous: Cord): void {
    this.target = previous.target
    this.out = previous.out
    this.tie(previous.state === 'taut')
    this.placeTail()
    if (previous.cutAt < 0) return
    this.cut()
    this.calm = Infinity
  }

  /** The tail, already where it has to be. */
  private placeTail(): void {
    this.poses[this.state].forEach(([x, y], k) => {
      this.curve[k + 1] = [x, y]
      this.tailSpeed[k] = [0, 0]
    })
    this.place()
  }

  step(dt: number): void {
    if (this.cutAt >= 0) {
      this.fall(dt)
      return
    }
    // The tip follows whoever leads it, and not in jumps, which is how a mouse wheel scrolls.
    const remaining = this.target - this.out
    const maxStep = dt / FULL_TIME
    this.out = Math.abs(remaining) < 2e-4 ? this.target : this.out + clamp(remaining * (1 - Math.exp(-dt / LAG)), -maxStep, maxStep)
    this.elapsed += dt
    const moved = this.springs(dt)
    this.place()
    this.calm = moved < 0.12 && this.out === this.target ? this.calm + 1 : 0
  }

  /**
   * Each point where it belongs. The ones in the word, on their drawing, and the others, along the curve of
   * the tail.
   */
  private place(): void {
    this.drawing.forEach(([x, y], i) => {
      this.x[i] = x
      this.y[i] = y
    })
    this.hang()
  }

  /** What is still held does not move. The rest falls, pulling on what it has next to it. */
  private fall(dt: number): void {
    const { x, y, px, py, n, word, cutAt, stride } = this
    this.elapsed += dt
    const stitched = cutAt * (1 - (this.elapsed / UNSTITCH) ** 1.5)
    const isLoose = (i: number): number => (i <= stitched || (i === n - 1 && this.elapsed < LOOSE_END) ? 0 : 1)
    const g = GRAVITY * dt * dt
    for (let i = 0; i < n; i++) {
      if (!isLoose(i)) continue
      const [vx, vy] = [x[i]! - px[i]!, y[i]! - py[i]!]
      px[i] = x[i]!
      py[i] = y[i]!
      x[i] = x[i]! + vx * 0.985
      y[i] = y[i]! + vy * 0.985 + g
    }
    const tailSegment = this.length / (n - word)
    for (let v = 0; v < ITERATIONS; v++) {
      for (let i = 1; i < n; i++) {
        const [a, b] = [isLoose(i - 1), isLoose(i)]
        if (i - 1 === cutAt || a + b === 0) continue
        const [ex, ey] = [x[i]! - x[i - 1]!, y[i]! - y[i - 1]!]
        const d = Math.hypot(ex, ey) || 1e-6
        const f = (d - (i < word ? this.restLength : tailSegment)) / d / (a + b)
        x[i - 1] = x[i - 1]! + ex * f * a
        y[i - 1] = y[i - 1]! + ey * f * a
        x[i] = x[i]! - ex * f * b
        y[i] = y[i]! - ey * f * b
      }
      // A thick thread does not fold sharply, so nearby points keep their distance.
      for (let i = 0, j = stride; j < n; i++, j++) {
        const [a, b] = [isLoose(i), isLoose(j)]
        if ((i <= cutAt && j > cutAt) || a + b === 0) continue
        const [ex, ey] = [x[j]! - x[i]!, y[j]! - y[i]!]
        const d = Math.hypot(ex, ey) || 1e-6
        const f = ((d - this.restLength * stride * 0.82) / d / (a + b)) * 0.5
        if (f >= 0) continue
        x[i] = x[i]! + ex * f * a
        y[i] = y[i]! + ey * f * a
        x[j] = x[j]! - ex * f * b
        y[j] = y[j]! - ey * f * b
      }
    }
    this.calm = y.every((v) => v > this.bottom) ? Infinity : 0
  }

  /** To paint it without the peaks the simulation leaves where the thread folds. */
  get smoothed(): readonly [Float32Array, Float32Array] {
    if (this.cutAt < 0) return [this.x, this.y]
    return [this.smoothOut(this.x), this.smoothOut(this.y)]
  }

  private smoothOut(values: Float32Array): Float32Array {
    const s = values.slice()
    for (let v = 0; v < 8; v++) {
      let previous = s[0]!
      for (let i = 1; i < this.n - 1; i++) {
        const current = s[i]!
        if (i !== this.cutAt && i !== this.cutAt + 1) s[i] = (previous + 2 * current + s[i + 1]!) / 4
        previous = current
      }
    }
    return s
  }

  /** Each point of the curve pulls towards its place, harder if it is taut. It says how far they have moved. */
  private springs(dt: number): number {
    const w = this.state === 'taut' ? 15 : 8.5
    let moved = this.state === 'taut' ? RIPPLE * Math.exp(-3.2 * this.elapsed) * 0.3 : 0
    this.poses[this.state].forEach((pose, k) => {
      for (const axis of [0, 1] as const) {
        const v = this.tailSpeed[k]!
        const p = this.curve[k + 1]!
        v[axis] += (w * w * (pose[axis] - p[axis]) - 2 * 0.42 * w * v[axis]) * dt
        p[axis] += v[axis] * dt
        moved = Math.max(moved, Math.abs(v[axis] * dt) * 4, Math.abs(pose[axis] - p[axis]))
      }
    })
    return moved
  }

  /** Spreads the points of the tail along its curve, all at the same distance from each other. */
  private hang(): void {
    const { x, y, n, word, curve } = this
    const fine: Point[] = Array.from({ length: 97 }, (_, k) => onCurve(curve, k / 96))
    const travelled = [0]
    for (let k = 1; k < fine.length; k++) travelled.push(travelled[k - 1]! + Math.hypot(fine[k]![0] - fine[k - 1]![0], fine[k]![1] - fine[k - 1]![1]))
    this.length = travelled[travelled.length - 1]!
    // When it tightens it vibrates for a moment, like a plucked string.
    const wave = this.state === 'taut' ? RIPPLE * Math.exp(-3.2 * this.elapsed) * Math.sin(this.elapsed * 46) : 0
    let k = 1
    for (let i = word; i < n; i++) {
      const u = (i - word + 1) / (n - word)
      while (k < travelled.length - 1 && travelled[k]! < u * this.length) k++
      const f = (u * this.length - travelled[k - 1]!) / (travelled[k]! - travelled[k - 1]! || 1)
      const [a, b] = [fine[k - 1]!, fine[k]!]
      x[i] = a[0] + (b[0] - a[0]) * f
      // The start stays still, because otherwise it would make a peak on the letter.
      y[i] = a[1] + (b[1] - a[1]) * f + Math.sin(Math.PI * u) ** 2 * wave
    }
  }
}
