import { fieldOf, readField, type Field, type Sample } from '../lettering/field.ts'
import type { World, Obstacle } from './world.ts'

export interface Spot {
  x: number
  y: number
}

/** Beyond this it is no longer measured, it is outside and that is that. */
const BAND = 40
const CELL = 2
/** Air around the shape where it is still known how far there is to go back. */
const MARGIN = 60
/** A point is covered if it has a grain closer than this, in radii. */
const COVERS = 1.35

/**
 * A shape that is filled with grain, such as the word or a bar. It is not visible, it is the place where the
 * grain stays. The grain is inside it and the edge does not let it out.
 */
export class Mould implements Obstacle {
  /** How far the real shape reaches, at the top, at the bottom and at the sides. */
  readonly ceiling: number
  readonly floor: number
  readonly x0: number
  readonly x1: number
  private readonly field: Field
  private readonly sample: Sample = { d: 0, nx: 0, ny: 0 }

  constructor(polygons: Float32Array[]) {
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
    for (const p of polygons) {
      for (let k = 0; k < p.length; k += 2) {
        x0 = Math.min(x0, p[k]!)
        x1 = Math.max(x1, p[k]!)
        y0 = Math.min(y0, p[k + 1]!)
        y1 = Math.max(y1, p[k + 1]!)
      }
    }
    this.x0 = x0
    this.x1 = x1
    this.ceiling = y0
    this.floor = y1
    this.field = fieldOf(polygons, {
      x: x0 - MARGIN,
      y: y0 - MARGIN,
      width: x1 - x0 + MARGIN * 2,
      height: y1 - y0 + MARGIN * 2,
      cell: CELL,
      band: BAND,
    })
  }

  /** How far it is to the edge, positive inside and negative outside. */
  inside(x: number, y: number): number {
    return -readField(this.field, x, y, this.sample).d
  }

  read(x: number, y: number, out: Sample): void {
    readField(this.field, x, y, out)
    out.d = -out.d
    out.nx = -out.nx
    out.ny = -out.ny
  }

  /** For a point outside that has the shape above and below it, such as the eye of an “e” or the mouth of a “c”. */
  isHollow(x: number, y: number): boolean {
    let above = false
    for (let k = this.ceiling; k < this.floor; k += CELL) {
      if (this.inside(x, k) <= 0) continue
      if (k > y) return above
      above = true
    }
    return false
  }

  /**
   * One spot per grain, from the bottom up. `sceneFloor` is the floor of the scene, and since nothing can get
   * below it, no spot is left there.
   */
  spots(r: number, random: () => number, sceneFloor = Infinity): Spot[] {
    const height = this.floor - this.ceiling
    const out: Array<Spot & { turn: number }> = []
    for (let x = this.x0 + r; x < this.x1; x += r * 2) {
      for (let y = this.floor; y > this.ceiling; y -= r * 1.96) {
        if (this.inside(x, y) <= r * 0.6) continue
        out.push({
          x: x + (random() - 0.5) * r,
          y: Math.min(y, sceneFloor - r * 1.5),
          turn: (this.floor - y) / height + random() * 0.1,
        })
      }
    }
    return out.sort((a, b) => a.turn - b.turn)
  }

  /** Where a grain is missing, from the bottom up, so that the background cannot be seen through the shape. */
  gaps(world: World, r: number): Spot[] {
    const { x0, ceiling } = this
    const side = r * 0.7
    const cols = Math.ceil((this.x1 - x0) / side)
    const rows = Math.ceil((this.floor - ceiling) / side)
    const covered = new Uint8Array(cols * rows)
    // A round grain covers a circle. A long one covers an oval, more lengthwise and less at the sides.
    const cover = (x: number, y: number, ownRadius: number, tip = 0, angle = 0): void => {
      const reach = ownRadius * COVERS + tip * 0.7
      const a = 1 / reach ** 2
      const b = 1 / (ownRadius * COVERS - tip * 0.4) ** 2
      const ux = Math.cos(angle)
      const uy = Math.sin(angle)
      // The oval is p·dx² + 2·q·dx·dy + s·dy² < 1, and in each row it gives one unbroken stretch.
      const p = a * ux * ux + b * uy * uy
      const q = (a - b) * ux * uy
      const s = a * uy * uy + b * ux * ux
      const f1 = Math.min(rows - 1, Math.floor((y + reach - ceiling) / side - 0.5))
      for (let f = Math.max(0, Math.ceil((y - reach - ceiling) / side - 0.5)); f <= f1; f++) {
        const dy = ceiling + (f + 0.5) * side - y
        const discriminant = q * q * dy * dy - p * (s * dy * dy - 1)
        if (discriminant <= 0) continue
        const midpoint = x - (q * dy) / p
        const halfWidth = Math.sqrt(discriminant) / p
        const c0 = Math.max(0, Math.ceil((midpoint - halfWidth - x0) / side - 0.5))
        const c1 = Math.min(cols - 1, Math.floor((midpoint + halfWidth - x0) / side - 0.5))
        if (c0 <= c1) covered.fill(1, f * cols + c0, f * cols + c1 + 1)
      }
    }
    for (let i = 0; i < world.limit; i++) if (world.alive[i] && !world.layer[i] && !world.free[i]) cover(world.x[i]!, world.y[i]!, world.r[i]!, world.tip(i), world.angle[i]!)
    const out: Spot[] = []
    for (let f = rows - 1; f >= 0; f--) {
      for (let c = 0; c < cols; c++) {
        if (covered[f * cols + c]) continue
        const x = x0 + (c + 0.5) * side
        const y = ceiling + (f + 0.5) * side
        if (this.inside(x, y) < r * 0.8) continue
        out.push({ x, y })
        cover(x, y, r)
      }
    }
    return out
  }
}

/** A tube lying down, with round ends. */
export function tube(x: number, y: number, width: number, height: number): Float32Array[] {
  const r = height / 2
  const points: number[] = []
  for (const [cx, from] of [[x + width - r, -Math.PI / 2], [x + r, Math.PI / 2]] as const) {
    for (let k = 0; k <= 24; k++) {
      const a = from + (k / 24) * Math.PI
      points.push(cx + Math.cos(a) * r, y + r + Math.sin(a) * r)
    }
  }
  return [Float32Array.from(points)]
}
