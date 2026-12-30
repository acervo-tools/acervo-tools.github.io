import type { World } from './world.ts'

/** Seconds the light takes to get used to what changes. All at once, the pile would flicker. */
const EASE_TIME = 0.16

/**
 * How much light reaches each grain and how buried it is. It is worked out on a coarse density grid. Light
 * comes down from the sky cell by cell, spreads to the sides and is used up where there is grain. Only what
 * is in place counts, because what is in the air gets all the light and takes none away from the rest.
 */
export class Lighting {
  readonly light: Float32Array
  readonly buried: Float32Array
  private density = new Float32Array(0)
  private sky = new Float32Array(0)

  constructor(capacity: number) {
    this.light = new Float32Array(capacity).fill(1)
    this.buried = new Float32Array(capacity)
  }

  /** `dt` is the seconds since the last time. Without it, everything changes at once. */
  measure(world: World, dt = Infinity): void {
    const { x, y, r, alive, layer, limit } = world
    const k = 1 - Math.exp(-dt / EASE_TIME)
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (let i = 0; i < limit; i++) {
      if (!alive[i] || layer[i] === 1 || layer[i] === 4) {
        this.light[i] = 1
        this.buried[i] = 0
        continue
      }
      if (layer[i]) continue
      if (x[i]! < x0) x0 = x[i]!
      if (x[i]! > x1) x1 = x[i]!
      if (y[i]! < y0) y0 = y[i]!
      if (y[i]! > y1) y1 = y[i]!
    }
    if (x0 === Infinity) return
    const side = world.maxRadius * 2.4
    // The cells do not shift even if the pile grows, and there are two spare empty ones on each side so as
    // not to look outside the grid.
    x0 = (Math.floor(x0 / side) - 2) * side
    y0 = (Math.floor(y0 / side) - 2) * side
    const nx = Math.min(400, Math.ceil((x1 - x0) / side) + 3)
    const ny = Math.min(400, Math.ceil((y1 - y0) / side) + 3)
    const n = nx * ny
    if (this.density.length < n) {
      this.density = new Float32Array(n)
      this.sky = new Float32Array(n)
    }
    const { density, sky } = this
    density.fill(0, 0, n)
    const inv = 1 / side
    const area = Math.PI * inv * inv
    // Each grain shares its surface among the four cells around it.
    for (let i = 0; i < limit; i++) {
      if (!alive[i] || layer[i]) continue
      const gx = (x[i]! - x0) * inv - 0.5
      const gy = (y[i]! - y0) * inv - 0.5
      const cx = Math.min(nx - 2, gx | 0)
      const cy = Math.min(ny - 2, gy | 0)
      const fx = Math.min(1, gx - cx)
      const fy = Math.min(1, gy - cy)
      const a = area * r[i]! * r[i]!
      const c = cy * nx + cx
      density[c] = density[c]! + a * (1 - fx) * (1 - fy)
      density[c + 1] = density[c + 1]! + a * fx * (1 - fy)
      density[c + nx] = density[c + nx]! + a * (1 - fx) * fy
      density[c + nx + 1] = density[c + nx + 1]! + a * fx * fy
    }
    sky.fill(1, 0, nx)
    for (let f = 1; f < ny; f++) {
      for (let c = 0; c < nx; c++) {
        const p = (f - 1) * nx + c
        const left = c > 0 ? sky[p - 1]! : 1
        const right = c < nx - 1 ? sky[p + 1]! : 1
        const d = density[p]!
        sky[p + nx] = ((left + 2 * sky[p]! + right) / 4) * (1 - 0.2 * (d > 1 ? 1 : d))
      }
    }
    for (let i = 0; i < limit; i++) {
      if (!alive[i] || layer[i]) continue
      const gx = (x[i]! - x0) * inv - 0.5
      const gy = (y[i]! - y0) * inv - 0.5
      const cx = Math.min(nx - 2, gx | 0)
      const cy = Math.min(ny - 2, gy | 0)
      const fx = Math.min(1, gx - cx)
      const fy = Math.min(1, gy - cy)
      const c = cy * nx + cx
      const read = (v: Float32Array) =>
        (v[c]! * (1 - fx) + v[c + 1]! * fx) * (1 - fy) + (v[c + nx]! * (1 - fx) + v[c + nx + 1]! * fx) * fy
      this.light[i] = this.light[i]! + (read(sky) - this.light[i]!) * k
      // Surrounded on all sides, with grain on the four of them.
      const q = Math.round(gy) * nx + Math.round(gx)
      const sides = Math.min(density[q - 1]!, density[q + 1]!, density[q - nx]!, density[q + nx]!)
      const diagonals = Math.min(density[q - nx - 1]!, density[q - nx + 1]!, density[q + nx - 1]!, density[q + nx + 1]!)
      const deep = Math.max(0, Math.min(1, (Math.min(sides, diagonals * 1.6) - 0.3) / 0.25))
      this.buried[i] = this.buried[i]! + (deep - this.buried[i]!) * k
    }
  }
}
