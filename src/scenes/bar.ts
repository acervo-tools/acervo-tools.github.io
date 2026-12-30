import { clamp } from '../base/numbers.ts'
import { Mould, tube } from '../grain/mould.ts'
import { Fill } from '../grain/fill.ts'
import { GrainScene } from './grain.ts'

/** Seconds it takes to fill, from one end to the other. */
const DURATION = 3

/** An installation bar that fills with grain. Each step lights up when the grain reaches it. */
export class Bar extends GrainScene {
  private readonly bar: HTMLElement
  private readonly steps: HTMLElement[]
  private fill: Fill | null = null
  private started = false
  private t = 0

  constructor(node: HTMLElement) {
    super(node)
    this.bar = node.querySelector('.bar')!
    this.steps = [...node.querySelectorAll('li')]
    this.lightSteps()
  }

  compose(): void {
    const c = this.boxOf(this.bar)
    this.radius = clamp(c.height / 6.4, 4, 11)
    const r = this.radius
    const mould = new Mould(tube(c.x + r * 0.8, c.y + r * 0.8, c.width - r * 1.6, c.height - r * 1.6))
    this.floor = this.height
    this.createWorld({ capacity: Math.round(mould.spots(r, () => 0.5).length * 1.9 + 60), seed: 91, floor: null, obstacles: [mould], depth: r * 1.5 })
    this.fill = new Fill({
      world: this.world,
      mould,
      radius: r,
      floor: Infinity,
      width: this.width,
      random: () => this.r(),
      speed: 200,
      from: () => c.y + r * 1.4,
      drop: (x, y) => this.drop(x, y),
      still: () => this.instant,
      duration: DURATION,
      order: (x, y) => (x - c.x) - (y - c.y) * 0.7,
    })
    if (this.started) this.fill.pour()
    this.lightSteps()
  }

  override onAppear(): void {
    this.play()
  }
  /** With less motion there is no waiting for the grain, and the three steps are lit from the start. */
  override onMotionChange(): void {
    this.lightSteps()
  }
  override reset(): void {
    this.started = false
    this.t = 0
    this.fill?.empty(true)
    this.lightSteps()
    this.clearCanvas()
  }
  override play(): void {
    if (this.started) return
    this.started = true
    this.t = 0
    this.fill?.pour()
    this.invalidate()
  }

  private lightSteps(): void {
    // With no motion to see, all three are lit, and from then on they no longer go out.
    if (this.instant && this.started) this.t = DURATION * 2
    const reached = this.instant ? 1 : (this.t - 0.25) / DURATION
    this.steps.forEach((e, k) => e.classList.toggle('unlit', reached < k / this.steps.length + 0.01))
  }

  get active(): boolean {
    return this.started && (this.fill?.active ?? false)
  }

  advance(dt: number): void {
    this.t += dt
    this.lightSteps()
    this.fill!.advance(dt)
    this.move(dt)
  }
}
