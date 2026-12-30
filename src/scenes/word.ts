import { clamp } from '../base/numbers.ts'
import { Mould } from '../grain/mould.ts'
import { Fill } from '../grain/fill.ts'
import { fitWord } from '../lettering/fit.ts'
import { toPolygons } from '../lettering/path.ts'
import type { Painter } from '../painting/painter.ts'
import { GrainScene } from './grain.ts'

/** Radius of the grain relative to the thickness of the letter. Five or six fit side by side. */
const FINENESS = 0.092
/** On a phone there would be thousands of tiny grains, slower to move and hard to tell apart. */
const MIN_RADIUS = 3.9
/** But never so big that fewer than about four fit side by side, because the letter could no longer be read. */
const COARSEST = 0.135

/** Where the word fits. From which side, how much there is across and how much there is above the floor. */
export interface Space {
  x: number
  width: number
  height: number
}

export interface Writing {
  seed: number
  /** How much a letter can be stretched, if there is room. */
  slenderness?: number
  /** It rains across the full width, and what falls at the sides of the word gets down to here. */
  bottom?: number
}

/**
 * A word written with grain. There are no letters underneath, it is the grain itself that arranges itself
 * until it can be read. If it is stirred, it breaks there and is remade in a moment.
 */
export abstract class GrainWord extends GrainScene {
  private mould: Mould | null = null
  protected fill: Fill | null = null

  /** Prepares the word in its space, resting on the floor, without anything falling yet. */
  protected write(text: string, { x, width, height }: Space, { seed, bottom, slenderness }: Writing): void {
    const fit = fitWord(text, { x, width, floor: this.floor, room: height, ...(slenderness ? { slenderness } : {}) })
    const { T } = fit.word
    this.radius = clamp(T * FINENESS, Math.min(MIN_RADIUS, T * COARSEST), 14)
    const mould = (this.mould = new Mould(toPolygons(fit.outlines, 0.15)))
    // Room for two words, since while one leaves the other is already falling, and for what goes past.
    const capacity = Math.round(mould.spots(this.radius, () => 0.5).length * (bottom === undefined ? 3 : 4) + 200)
    this.createWorld({ capacity, seed, obstacles: [mould], depth: this.radius * 1.5 })
    this.fill = new Fill({
      world: this.world,
      mould,
      radius: this.radius,
      floor: this.floor,
      width: this.width,
      random: () => this.r(),
      from: () => -20 - this.r() * 60,
      drop: (x, y) => this.drop(x, y),
      still: () => this.instant,
      ...(bottom === undefined ? {} : { bottom }),
    })
  }

  override reset(): void {
    const isSeen = this.inView
    this.fill?.empty(!isSeen)
    if (!isSeen) this.clearCanvas()
    this.invalidate()
  }

  override play(): void {
    this.fill?.pour()
    this.invalidate()
  }

  get active(): boolean {
    return this.fill?.active ?? false
  }

  override get smooth(): boolean {
    return this.fill?.raining ?? false
  }

  protected override paint(painter: Painter): void {
    this.fill?.lookAhead(this.remainder)
    super.paint(painter)
  }

  advance(dt: number): void {
    this.fill!.advance(dt)
    this.move(dt)
  }

  protected override onTouch(i: number): void {
    this.fill?.touch(i)
  }

  /** The dark background of what is buried is wider than the grain, and next to the edge it would show. */
  protected override touchUp(): void {
    const { world, mould } = this
    const { buried } = this.lighting
    for (let i = 0; i < world.limit; i++) {
      if (world.alive[i] && buried[i]! > 0 && mould!.inside(world.x[i]!, world.y[i]!) < world.r[i]! * 2.7) buried[i] = 0
    }
  }
}
