import type { World } from './world.ts'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** A long grain reaches beyond its radius. */
const OVERHANG = 1.6

/**
 * What is written in the same place as the grain. The grain does pass in front of it, because that lasts a
 * moment and the mouse pushes it aside. None comes to rest on top, since not everybody has a mouse.
 */
export class Texts {
  readonly boxes: readonly Box[]

  constructor(boxes: readonly Box[]) {
    this.boxes = boxes
  }

  /** Whether a grain of radius `r` placed there covers anything. */
  covers(x: number, y: number, r: number): boolean {
    const a = r * OVERHANG
    return this.boxes.some((c) => x + a > c.x && x - a < c.x + c.width && y + a > c.y && y - a < c.y + c.height)
  }

  /** Any that has stopped on top leaves through the floor. */
  clear(world: World): void {
    if (this.boxes.length === 0) return
    for (let i = 0; i < world.limit; i++) {
      if (world.alive[i] && world.asleep[i] && !world.layer[i] && this.covers(world.x[i]!, world.y[i]!, world.r[i]!)) world.sink(i)
    }
  }
}
