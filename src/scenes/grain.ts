import { seededRandom } from '../base/random.ts'
import { SPECIES, pickSpecies } from '../grain/species.ts'
import { Lighting } from '../grain/lighting.ts'
import { World, type Rules } from '../grain/world.ts'
import { Texts } from '../grain/texts.ts'
import type { Painter } from '../painting/painter.ts'
import { Scene } from './scene.ts'

/** maize, pea, red bean, chickpea, lentil, black bean */
const MIX = [22, 14, 15, 27, 14, 8] as const

/** How much a text can move without it mattering. When the real font arrives it shifts by three pixels. */
const SLACK = 6

export interface DropOptions {
  vy?: number
  species?: number
  /** Range of the sideways speed it starts with, in pixels per second. */
  drift?: number
}

/** What the scenes with grain have in common, which is dropping it, stirring it and painting it. */
export abstract class GrainScene extends Scene {
  protected world = new World({ capacity: 1 })
  protected lighting = new Lighting(1)
  /** What is written in the same place. The grain passes in front, but does not stay. */
  protected texts = new Texts([])
  private written: Element[] = []
  protected r = seededRandom(1)
  protected radius = 8
  protected floor = 0
  /** Seconds gone by since it was last painted. */
  private sincePaint = 0
  protected weights: readonly number[] = MIX

  protected createWorld(rules: Rules & { seed: number }): void {
    this.world = new World({
      floor: this.floor,
      ledge: this.radius * 0.9,
      depth: this.radius * 1.3,
      bounds: { x0: -this.radius * 3, x1: this.width + this.radius * 3, y1: this.height + 80 },
      ...rules,
    })
    this.lighting = new Lighting(rules.capacity)
    this.r = seededRandom(rules.seed)
  }

  protected keepClearOf(written: Iterable<Element>): void {
    this.written = [...written]
    this.texts = new Texts(this.written.map((e) => this.boxOf(e)))
  }

  /** The text grows on its own when it is translated, when only the type is enlarged or if the font arrives late. */
  protected override layoutShifted(): boolean {
    return this.written.some((e, k) => {
      const before = this.texts.boxes[k]!
      const now = this.boxOf(e)
      return (['x', 'y', 'width', 'height'] as const).some((q) => Math.abs(now[q] - before[q]) > SLACK)
    })
  }

  /** Where this part of the page starts, which is where what falls comes in. */
  protected edge(): number {
    return Math.max(0, this.boxOf(this.node.parentElement!).y)
  }

  /** The floor opens and everything goes. If nobody sees it, it disappears. */
  protected openFloor(): void {
    const world = this.world
    if (!this.inView) {
      world.empty()
      this.clearCanvas()
      return
    }
    for (let i = 0; i < world.limit; i++) {
      if (!world.alive[i]) continue
      world.layer[i] = 2
      world.wake(i)
      world.vy[i] = this.r() * 60
    }
    this.invalidate()
  }

  protected move(dt: number): void {
    this.sincePaint += dt
    this.world.step(dt)
    this.texts.clear(this.world)
  }

  protected drop(x: number, y: number, { vy = 0, species, drift = 60 }: DropOptions = {}): number {
    const e = species ?? pickSpecies(this.weights, this.r())
    const data = SPECIES[e]!
    const world = this.world
    const i = world.put(x, y, this.radius * data.radius * (0.92 + this.r() * 0.16), {
      species: e,
      variant: Math.floor(this.r() * 8),
      angle: this.r() * 6.283,
    })
    if (i < 0) return i
    world.elongation[i] = data.elongation
    world.vy[i] = vy
    world.vx[i] = (this.r() - 0.5) * drift
    world.spin[i] = (this.r() - 0.5) * 8
    return i
  }

  override get crossesText(): boolean {
    return this.texts.boxes.length > 0
  }

  stir(x: number, y: number, vx: number, vy: number): void {
    const world = this.world
    let touched = 0
    world.stir(x, y, Math.max(this.radius * 4.2, 20), vx, vy, (i) => {
      this.onTouch(i)
      touched++
    })
    if (touched) this.invalidate()
  }

  /** The hand has just pushed this grain. */
  protected onTouch(_i: number): void {}

  protected paint(painter: Painter): void {
    // Light gets used to what moves little by little or, if there is no motion to see, all at once.
    this.lighting.measure(this.world, this.instant || !this.active ? Infinity : this.sincePaint)
    this.sincePaint = 0
    this.touchUp()
    painter.grains.load(this.world, this.lighting)
    const view = { x: 0, y: 0, width: this.width, height: this.height, dpr: this.dpr }
    for (const layer of [1, 0]) {
      // What goes behind never shows below the floor line.
      painter.clip((layer ? this.floor : this.height) * this.dpr)
      painter.grains.paint({ ...view, layer })
    }
    painter.clip()
  }

  /** Last chance to correct the light before painting. */
  protected touchUp(): void {}
}
