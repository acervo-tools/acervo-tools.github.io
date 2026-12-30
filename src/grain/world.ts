import { seededRandom } from '../base/random.ts'
import type { Sample } from '../lettering/field.ts'

/**
 * Grain with weight. It is position-based dynamics. Each substep moves the grains, looks for the ones that
 * touch and separates them, and the speed comes from how far they have moved.
 *
 * Three decisions make it look like a pile and not like water or billiard balls.
 * - Friction is static. If a grain slides less than it presses, it does not slide, and that is what holds the
 *   slope up.
 * - Depth is frozen. Each grain has a fixed depth `z`, and two grains at different depths overlap on screen
 *   as they do in a real pile, at the cost of two dimensions.
 * - What is still falls asleep, and is no longer calculated until something wakes it.
 */
export interface Obstacle {
  read(x: number, y: number, out: Sample): void
}

export interface Rules {
  capacity: number
  /** Height of the floor, or null if there is none. */
  floor?: number | null
  /** How much of the ledge is visible, because the grains at the back rest a little higher up. */
  ledge?: number
  obstacles?: Obstacle[]
  gravity?: number
  /** The fastest a grain ever goes, in pixels per second, which is what the air would slow it down to. */
  topSpeed?: number
  friction?: number
  slidingFriction?: number
  /** Distance in pixels between the deepest grain and the closest one. */
  depth?: number
  /** Drag on a table seen from above (0 in side view). */
  tableDrag?: number
  bounds?: { x0: number; x1: number; y1: number }
  seed?: number
}

export interface Traits {
  z?: number
  species?: number
  variant?: number
  angle?: number
  /** It is born still and stays that way until something touches it. */
  asleep?: boolean
}

const SUBSTEPS = 3
const ITERATIONS = 3
/** Movement per frame below which a grain counts as still. */
const STILL_BELOW = 0.11
const SLEEPS_AFTER = 20
/** One that does not leave its surroundings (in radii) in this many steps falls asleep all the same. */
const LOITER_LIMIT = 130
const LOITER_RANGE = 2.4
/** From here on it is clear that it is going nowhere, and it is slowed down. */
const LOITER_SLOWS = 40
const BOUNCE = 0.24
/**
 * A long grain is longer than the circle it uses to collide with the others. Against a wall its two tips count
 * too, at this distance from the centre and with this thickness, in radii. Lentils lie down as well, but they
 * are round.
 */
const IS_LONG = 0.8
const TIP_DISTANCE = 0.85
const TIP_RADIUS = 0.85
/**
 * In a gap with more grain than fits there is no possible rest, and they push each other endlessly. So,
 * `QUIET_AFTER` seconds after the last outside cause, one that moves no longer wakes any other, and
 * `HALTS_AFTER` seconds after it whatever is still moving is stopped.
 */
const QUIET_AFTER = 4
const HALTS_AFTER = 7
/** How squarely, from 0 to 1, a falling grain has to be hit to knock it off its path. */
const SQUARE_HIT = 0.3

export class World {
  readonly capacity: number
  readonly x: Float32Array
  readonly y: Float32Array
  readonly vx: Float32Array
  readonly vy: Float32Array
  readonly r: Float32Array
  readonly z: Float32Array
  readonly angle: Float32Array
  readonly spin: Float32Array
  readonly species: Uint8Array
  readonly variant: Uint8Array
  readonly alive: Uint8Array
  /**
   * With 0 it is settled or moves among the others. With 1 it is in the air on its way to a place that is
   * already its own. With 2 it is leaving, behind everything, and not even the floor stops it. With 3
   * something or someone is carrying it. With 4 it is waiting for its turn to fall, and can be neither seen
   * nor touched.
   */
  readonly layer: Uint8Array
  /** 1 if it goes its own way and does not notice the obstacles. */
  readonly free: Uint8Array
  readonly asleep: Uint8Array
  /** How much the long shape shows when it lies down. Filled in by whoever knows the species. */
  readonly elongation: Float32Array

  floor: number | null
  ledge: number
  obstacles: Obstacle[]
  /** Grains off layer 0, in the air or leaving, go through each other. */
  passThrough = false
  gravity: number
  topSpeed: number
  friction: number
  slidingFriction: number
  depth: number
  tableDrag: number
  bounds: { x0: number; x1: number; y1: number } | null
  count = 0
  awake = 0
  /** One more than the highest slot ever used. */
  limit = 0

  private readonly px: Float32Array
  private readonly py: Float32Array
  private readonly sx: Float32Array
  private readonly sy: Float32Array
  private readonly still: Uint8Array
  /** 1 if it stays where it is whatever happens around it, until the hand touches it. */
  private readonly pinned: Uint8Array
  /** Where it was when the count started, and how many steps it has gone without leaving there. */
  private readonly ax: Float32Array
  private readonly ay: Float32Array
  private readonly loiter: Uint8Array
  private readonly freeSlots: number[]
  private readonly active: Int32Array
  private n = 0
  /** Seconds since the last time something from outside touched the grain. */
  private calm = 0
  // Wall closest to each grain, read once per substep.
  private readonly od: Float32Array
  private readonly onx: Float32Array
  private readonly ony: Float32Array
  private readonly ox: Float32Array
  private readonly oy: Float32Array
  private readonly impact: Float32Array
  private readonly hitNx: Float32Array
  private readonly hitNy: Float32Array
  // Pairs in contact.
  private pi: Int32Array
  private pj: Int32Array
  private pR: Float32Array
  /** How much each pair has pressed in this substep, which is where its friction comes from. */
  private pL: Float32Array
  private np = 0
  // Grid.
  private cells = new Int32Array(1)
  private readonly order: Int32Array
  private readonly cellOf: Int32Array
  private readonly c2: Float32Array
  private readonly s2: Float32Array
  /** How many neighbours touch it. */
  private readonly contacts: Float32Array
  /** It is 1 if everything it touches is on the same line and nothing keeps it from rolling. */
  private readonly rolls: Uint8Array
  private rMax = 1
  private readonly sample: Sample = { d: 0, nx: 0, ny: 0 }

  constructor(rules: Rules) {
    const n = rules.capacity
    this.capacity = n
    const f = () => new Float32Array(n)
    this.x = f()
    this.y = f()
    this.vx = f()
    this.vy = f()
    this.px = f()
    this.py = f()
    this.sx = f()
    this.sy = f()
    this.ax = f()
    this.ay = f()
    this.r = f()
    this.z = f()
    this.angle = f()
    this.spin = f()
    this.elongation = f()
    this.od = f()
    this.onx = f()
    this.ony = f()
    this.ox = f()
    this.oy = f()
    this.impact = f()
    this.hitNx = f()
    this.hitNy = f()
    this.c2 = f()
    this.s2 = f()
    this.contacts = f()
    this.species = new Uint8Array(n)
    this.variant = new Uint8Array(n)
    this.alive = new Uint8Array(n)
    this.layer = new Uint8Array(n)
    this.free = new Uint8Array(n)
    this.asleep = new Uint8Array(n)
    this.still = new Uint8Array(n)
    this.pinned = new Uint8Array(n)
    this.loiter = new Uint8Array(n)
    this.rolls = new Uint8Array(n)
    this.active = new Int32Array(n)
    this.order = new Int32Array(n)
    this.cellOf = new Int32Array(n)
    this.pi = new Int32Array(n * 6 + 16)
    this.pj = new Int32Array(n * 6 + 16)
    this.pR = new Float32Array(n * 6 + 16)
    this.pL = new Float32Array(n * 6 + 16)

    this.floor = rules.floor ?? null
    this.ledge = rules.ledge ?? 0
    this.obstacles = rules.obstacles ?? []
    this.gravity = rules.gravity ?? 2300
    this.topSpeed = rules.topSpeed ?? Infinity
    this.friction = rules.friction ?? 0.46
    this.slidingFriction = rules.slidingFriction ?? 0.34
    this.depth = rules.depth ?? 9
    this.tableDrag = rules.tableDrag ?? 0
    this.bounds = rules.bounds ?? null

    // The slots are dealt shuffled and the depth `z` is the order of the slot. That way, going through them
    // in order already paints from back to front, without sorting anything.
    const nextRandom = seededRandom(rules.seed ?? 1)
    this.freeSlots = Array.from({ length: n }, (_, i) => i)
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(nextRandom() * (i + 1))
      const t = this.freeSlots[i]!
      this.freeSlots[i] = this.freeSlots[j]!
      this.freeSlots[j] = t
    }
  }

  /** Adds a grain and returns its slot, or -1 if no more fit. */
  put(x: number, y: number, r: number, traits: Traits = {}): number {
    const i = this.freeSlots.pop()
    if (i === undefined) return -1
    this.x[i] = this.px[i] = this.sx[i] = this.ax[i] = x
    this.y[i] = this.py[i] = this.sy[i] = this.ay[i] = y
    this.vx[i] = this.vy[i] = this.spin[i] = 0
    this.r[i] = r
    this.z[i] = traits.z ?? (i + 0.5) / this.capacity
    this.angle[i] = traits.angle ?? 0
    this.species[i] = traits.species ?? 0
    this.variant[i] = traits.variant ?? 0
    this.layer[i] = 0
    this.free[i] = 0
    this.elongation[i] = 0
    this.alive[i] = 1
    this.asleep[i] = 0
    this.still[i] = 0
    this.pinned[i] = 0
    this.loiter[i] = 0
    this.contacts[i] = 0
    this.rolls[i] = 1
    if (r > this.rMax) this.rMax = r
    if (i + 1 > this.limit) this.limit = i + 1
    this.count++
    if (traits.asleep) this.sleep(i)
    else {
      this.awake++
      this.calm = 0
    }
    return i
  }

  remove(i: number): void {
    if (!this.alive[i]) return
    this.alive[i] = 0
    this.freeSlots.push(i)
    this.count--
    if (!this.asleep[i]) this.awake--
    // Nobody rests on one that is in the air, or leaving.
    if (!this.layer[i]) this.rouseNear(this.x[i]!, this.y[i]!, this.r[i]! + this.rMax + 3)
  }

  /** Lets it fall away without the floor stopping it, and wakes whatever was resting on it. */
  sink(i: number): void {
    this.free[i] = 0
    this.layer[i] = 2
    this.wake(i)
    this.rouseNear(this.x[i]!, this.y[i]!, this.r[i]! + this.rMax + 3)
  }

  /** Removes them all at once. */
  empty(): void {
    for (let i = 0; i < this.limit; i++) {
      if (!this.alive[i]) continue
      this.alive[i] = 0
      this.freeSlots.push(i)
    }
    this.count = 0
    this.awake = 0
  }

  wake(i: number): void {
    this.calm = 0
    this.pinned[i] = 0
    this.rouse(i)
  }

  /** Another grain wakes it, not someone from outside. */
  private rouse(i: number): void {
    if (this.pinned[i]) return
    if (this.alive[i] && this.asleep[i]) {
      this.asleep[i] = 0
      this.awake++
    }
    this.still[i] = 0
    this.loiter[i] = 0
  }

  wakeNear(x: number, y: number, radius: number): void {
    this.rouseNear(x, y, radius, true)
  }

  private rouseNear(x: number, y: number, radius: number, fromOutside = false): void {
    const r2 = radius * radius
    for (let i = 0; i < this.limit; i++) {
      if (!this.alive[i]) continue
      const dx = this.x[i]! - x
      const dy = this.y[i]! - y
      if (dx * dx + dy * dy >= r2) continue
      if (fromOutside) this.wake(i)
      else this.rouse(i)
    }
  }

  sleepAll(): void {
    for (let i = 0; i < this.limit; i++) if (this.alive[i]) this.sleep(i)
    this.awake = 0
  }

  /**
   * Separates the ones that overlap, without gravity and without moving any others. It is how they would end
   * up after pressing against each other for a good while, but without the wait. The rounds can be done all
   * at once or one at a time.
   */
  relax(grains: readonly number[], rounds: number): void {
    const { gravity, friction, slidingFriction, layer, asleep } = this
    this.gravity = this.friction = this.slidingFriction = 0
    // In the meantime they are like the others, even if they are asleep or waiting for their turn to fall.
    const layers = Uint8Array.from(grains, (i) => layer[i]!)
    const wereAsleep = Uint8Array.from(grains, (i) => asleep[i]!)
    for (const i of grains) layer[i] = asleep[i] = 0
    for (let v = 0; v < rounds; v++) {
      this.n = 0
      for (const i of grains) {
        this.active[this.n++] = i
        this.px[i] = this.x[i]!
        this.py[i] = this.y[i]!
      }
      this.findPairs()
      this.readWalls()
      for (let k = 0; k < ITERATIONS; k++) {
        this.separate()
        this.contain(false)
      }
    }
    this.n = 0
    grains.forEach((i, k) => {
      layer[i] = layers[k]!
      asleep[i] = wereAsleep[k]!
    })
    Object.assign(this, { gravity, friction, slidingFriction })
  }

  /** It goes behind everything else, so it is painted first and does not show below the floor. */
  behind(i: number): boolean {
    return this.layer[i] === 2 || this.layer[i] === 3
  }

  /** The radius of the largest there has been. */
  get maxRadius(): number {
    return this.rMax
  }

  /** Leaves it where it is, even if it has nothing to rest on. Another grain does not move it, but the hand does. */
  pin(i: number): void {
    if (!this.alive[i]) return
    this.pinned[i] = 1
    this.halt(i)
  }

  /** It stays as it is. If something touches it, it moves again. */
  halt(i: number): void {
    if (this.asleep[i]) return
    this.sleep(i)
    this.awake--
  }

  private sleep(i: number): void {
    this.asleep[i] = 1
    this.vx[i] = this.vy[i] = this.spin[i] = 0
    this.px[i] = this.x[i]!
    this.py[i] = this.y[i]!
  }

  /**
   * Puts the hand in and drags the grains closer than `radius` towards the given speed, including the ones in
   * the air. Reports each one it touches.
   */
  stir(x: number, y: number, radius: number, vx: number, vy: number, touched?: (i: number) => void): void {
    const r2 = radius * radius
    for (let i = 0; i < this.limit; i++) {
      if (!this.alive[i] || this.layer[i]! > 1) continue
      const dx = this.x[i]! - x
      const dy = this.y[i]! - y
      const f = 1 - (dx * dx + dy * dy) / r2
      if (f <= (this.layer[i] ? SQUARE_HIT : 0)) continue
      this.wake(i)
      this.vx[i] = this.vx[i]! + (vx - this.vx[i]!) * f
      this.vy[i] = this.vy[i]! + (vy - this.vy[i]!) * f
      touched?.(i)
    }
  }

  step(dt: number): void {
    const { x, y, vx, vy, px, py, sx, sy, r, alive, asleep, active } = this
    if (this.awake === 0) return
    this.calm += dt
    if (this.calm > HALTS_AFTER) {
      this.sleepAll()
      return
    }
    let n = 0
    for (let i = 0; i < this.limit; i++) {
      if (alive[i] && !asleep[i]) {
        active[n++] = i
        sx[i] = x[i]!
        sy[i] = y[i]!
      }
    }
    this.n = n
    if (n === 0) return

    const h = dt / SUBSTEPS
    const g = this.gravity * h
    const drag = this.tableDrag
    for (let s = 0; s < SUBSTEPS; s++) {
      for (let k = 0; k < this.n; k++) {
        const i = active[k]!
        let ux = vx[i]!
        let uy = vy[i]! + g
        if (drag > 0) {
          // Friction with the table, which takes away a constant speed and not a proportional one.
          const v = Math.hypot(ux, uy)
          const q = v > 0 ? Math.max(0, 1 - (drag * h) / v) : 0
          ux *= q
          uy *= q
        }
        // Never more than one radius per substep, so there is no wall to jump over.
        const maxSpeed = Math.min(this.topSpeed, (r[i]! * 0.92) / h)
        const v2 = ux * ux + uy * uy
        if (v2 > maxSpeed * maxSpeed) {
          const q = maxSpeed / Math.sqrt(v2)
          ux *= q
          uy *= q
        }
        vx[i] = ux
        vy[i] = uy
        px[i] = x[i]!
        py[i] = y[i]!
        x[i] = x[i]! + ux * h
        y[i] = y[i]! + uy * h
      }
      this.findPairs()
      this.readWalls()
      for (let v = 0; v < ITERATIONS; v++) {
        this.separate()
        this.contain(v === 0)
      }
      this.updateVelocities(h)
    }
    this.rotate(dt)
    this.putIdleToSleep()
    this.prune()
  }

  /** Uniform grid over the box of what there is. Whatever is outside piles up on the edge. */
  private findPairs(): void {
    const { x, y, r, z, alive, asleep, layer, active, order, cellOf, vx, vy } = this
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (let i = 0; i < this.limit; i++) {
      if (!alive[i]) continue
      const a = x[i]!
      const b = y[i]!
      if (a < x0) x0 = a
      if (a > x1) x1 = a
      if (b < y0) y0 = b
      if (b > y1) y1 = b
    }
    const side = this.rMax * 2 + 0.5
    const nx = Math.min(256, Math.floor((x1 - x0) / side) + 1)
    const ny = Math.min(256, Math.floor((y1 - y0) / side) + 1)
    const total = nx * ny
    if (this.cells.length < total + 1) this.cells = new Int32Array(total + 64)
    const cells = this.cells
    cells.fill(0, 0, total + 1)
    for (let i = 0; i < this.limit; i++) {
      if (!alive[i]) continue
      const cx = Math.min(nx - 1, ((x[i]! - x0) / side) | 0)
      const cy = Math.min(ny - 1, ((y[i]! - y0) / side) | 0)
      const c = cy * nx + cx
      cellOf[i] = c
      cells[c] = cells[c]! + 1
    }
    let sum = 0
    for (let c = 0; c <= total; c++) {
      sum += cells[c]!
      cells[c] = sum
    }
    for (let i = this.limit - 1; i >= 0; i--) {
      if (!alive[i]) continue
      const c = cellOf[i]!
      const k = cells[c]! - 1
      cells[c] = k
      order[k] = i
    }

    const depth = this.depth
    let np = 0
    let pairLimit = this.pi.length
    const activeCount = this.n
    for (let k = 0; k < activeCount; k++) {
      const i = active[k]!
      const xi = x[i]!
      const yi = y[i]!
      const ri = r[i]!
      const zi = z[i]!
      const li = layer[i]!
      if (li && this.passThrough) continue
      const fast = vx[i]! * vx[i]! + vy[i]! * vy[i]! > 900
      const c = cellOf[i]!
      const cx = c % nx
      const cy = (c / nx) | 0
      const fx0 = cx > 0 ? cx - 1 : 0
      const fx1 = cx < nx - 1 ? cx + 1 : cx
      const fy0 = cy > 0 ? cy - 1 : 0
      const fy1 = cy < ny - 1 ? cy + 1 : cy
      for (let fy = fy0; fy <= fy1; fy++) {
        const from = cells[fy * nx + fx0]!
        const to = cells[fy * nx + fx1 + 1]!
        for (let q = from; q < to; q++) {
          const j = order[q]!
          if (j === i || layer[j] !== li) continue
          const sleeping = asleep[j]!
          if (!sleeping && j < i) continue
          const dx = x[j]! - xi
          const dy = y[j]! - yi
          const sum2 = ri + r[j]!
          const dz = (z[j]! - zi) * depth
          const R2 = sum2 * sum2 - dz * dz
          if (R2 <= 1) continue
          const d2 = dx * dx + dy * dy
          if (d2 > R2 + sum2 * 1.6) continue
          if (sleeping && fast && this.calm < QUIET_AFTER && !this.pinned[j]) {
            // What moves wakes what it touches. It comes into play right away, but without its rest starting
            // over, because otherwise two wedged grains would keep waking each other forever.
            const tired = this.loiter[j]!
            this.rouse(j)
            this.loiter[j] = tired
            this.px[j] = x[j]!
            this.py[j] = y[j]!
            this.sx[j] = x[j]!
            this.sy[j] = y[j]!
            active[this.n++] = j
          }
          if (np === pairLimit) {
            this.growPairs()
            pairLimit = this.pi.length
          }
          this.pi[np] = i
          this.pj[np] = j
          this.pR[np] = Math.sqrt(R2)
          this.pL[np] = 0
          np++
        }
      }
    }
    this.np = np
  }

  private growPairs(): void {
    const m = this.pi.length * 2
    const pi = new Int32Array(m)
    pi.set(this.pi)
    const pj = new Int32Array(m)
    pj.set(this.pj)
    const pR = new Float32Array(m)
    pR.set(this.pR)
    const pL = new Float32Array(m)
    pL.set(this.pL)
    this.pi = pi
    this.pj = pj
    this.pR = pR
    this.pL = pL
  }

  private separate(): void {
    const { x, y, px, py, pi, pj, pR, pL, asleep, rolls, friction, slidingFriction } = this
    const downwards = this.gravity > 0
    for (let k = 0; k < this.np; k++) {
      const i = pi[k]!
      const j = pj[k]!
      const R = pR[k]!
      const dx = x[j]! - x[i]!
      const dy = y[j]! - y[i]!
      const d2 = dx * dx + dy * dy
      if (d2 >= R * R) continue
      let nx: number
      let ny: number
      let d = Math.sqrt(d2)
      if (d > 1e-4) {
        nx = dx / d
        ny = dy / d
      } else {
        d = 0
        nx = 0
        ny = 1
      }
      const pen = R - d
      let wi = asleep[i] ? 0 : 1
      let wj = asleep[j] ? 0 : 1
      if (downwards) {
        // The lower one gives way less, and so the stack settles in a few rounds.
        if (ny > 0) wj *= 1 - 0.6 * ny
        else wi *= 1 + 0.6 * ny
      }
      const w = wi + wj
      if (w === 0) continue
      wi /= w
      wj /= w
      const p = pen > 6 ? 6 : pen
      x[i] = x[i]! - nx * p * wi
      y[i] = y[i]! - ny * p * wi
      x[j] = x[j]! + nx * p * wj
      y[j] = y[j]! + ny * p * wj
      // Coulomb friction on the tangential movement.
      const rx = x[i]! - px[i]! - (x[j]! - px[j]!)
      const ry = y[i]! - py[i]! - (y[j]! - py[j]!)
      const rn = rx * nx + ry * ny
      const tx = rx - rn * nx
      const ty = ry - rn * ny
      const t2 = tx * tx + ty * ty
      const pressure = pL[k]! + p
      pL[k] = pressure
      if (t2 > 1e-12) {
        const t = Math.sqrt(t2)
        // With nothing to wedge it, a grain rolls and the contact does not slow it down.
        const f = rolls[i]! + rolls[j]! > 0 ? 0 : t < friction * pressure ? 1 : Math.min(1, (slidingFriction * pressure) / t)
        x[i] = x[i]! - tx * f * wi
        y[i] = y[i]! - ty * f * wi
        x[j] = x[j]! + tx * f * wj
        y[j] = y[j]! + ty * f * wj
      }
    }
  }

  private readWalls(): void {
    const { x, y, r, angle, layer, free, active, od, onx, ony, ox, oy } = this
    for (let k = 0; k < this.n; k++) {
      const i = active[k]!
      let overlap = -1e9
      if (!layer[i] && !free[i]) {
        overlap = this.pressWalls(i, x[i]!, y[i]!, r[i]!, overlap)
        const tip = this.tip(i)
        if (tip > 0) {
          const [a, b] = [Math.cos(angle[i]!) * tip, Math.sin(angle[i]!) * tip]
          overlap = this.pressWalls(i, x[i]! + a, y[i]! + b, r[i]! * TIP_RADIUS, overlap)
          overlap = this.pressWalls(i, x[i]! - a, y[i]! - b, r[i]! * TIP_RADIUS, overlap)
        }
      }
      // Does it fit if I move it away from this wall? If it hits the one opposite, it is wedged.
      if (overlap > 0 && (onx[i] !== 0 || ony[i] !== 0)) {
        const room = this.clearance(x[i]! + onx[i]! * overlap, y[i]! + ony[i]! * overlap)
        if (room < r[i]! * 0.85) onx[i] = ony[i] = 0
      }
      od[i] = -overlap
      ox[i] = x[i]!
      oy[i] = y[i]!
    }
  }

  /**
   * How far a circle placed there goes into the wall. If it is more than `overlap`, that wall is the one that
   * counts.
   */
  private pressWalls(i: number, x: number, y: number, radius: number, overlap: number): number {
    const { obstacles, sample } = this
    for (let q = 0; q < obstacles.length; q++) {
      obstacles[q]!.read(x, y, sample)
      if (radius - sample.d <= overlap) continue
      overlap = radius - sample.d
      // Between two facing walls there is no way out. The normal is zero and it stays stuck.
      const l = Math.hypot(sample.nx, sample.ny)
      const inverse = l > 0.12 ? 1 / l : 0
      this.onx[i] = sample.nx * inverse
      this.ony[i] = sample.ny * inverse
    }
    return overlap
  }

  /** How far from the centre its tips are, or 0 if it is round. */
  tip(i: number): number {
    return this.elongation[i]! > IS_LONG ? this.elongation[i]! * this.r[i]! * TIP_DISTANCE : 0
  }

  private clearance(x: number, y: number): number {
    let d = 1e9
    for (const o of this.obstacles) {
      o.read(x, y, this.sample)
      if (this.sample.d < d) d = this.sample.d
    }
    return d
  }

  private contain(first: boolean): void {
    const { x, y, px, py, vx, vy, r, z, active, od, onx, ony, ox, oy, impact, hitNx, hitNy } = this
    const { friction, slidingFriction, floor, ledge } = this
    for (let k = 0; k < this.n; k++) {
      const i = active[k]!
      if (first) impact[i] = 0
      if (od[i]! < 8) {
        const nx = onx[i]!
        const ny = ony[i]!
        if (nx === 0 && ny === 0) {
          if (od[i]! < 0) {
            x[i] = px[i]!
            y[i] = py[i]!
          }
          continue
        }
        const pen = -(od[i]! + (x[i]! - ox[i]!) * nx + (y[i]! - oy[i]!) * ny)
        if (pen > 0) {
          const p = pen > 8 ? 8 : pen
          x[i] = x[i]! + nx * p
          y[i] = y[i]! + ny * p
          this.rub(i, nx, ny, pen)
          if (first) {
            impact[i] = vx[i]! * nx + vy[i]! * ny
            hitNx[i] = nx
            hitNy[i] = ny
          }
        }
      }
      // One that was already below at the start has gone past, and sending it back up would be a jump.
      if (floor !== null && this.layer[i]! < 2 && py[i]! <= floor) {
        const pen = y[i]! + r[i]! - (floor - (1 - z[i]!) * ledge)
        if (pen > 0) {
          y[i] = y[i]! - pen
          const tx = x[i]! - px[i]!
          const t = Math.abs(tx)
          if (t > 1e-9) x[i] = x[i]! - tx * (t < friction * pen ? 1 : Math.min(1, (slidingFriction * pen) / t))
          if (first && impact[i] === 0) {
            impact[i] = -vy[i]!
            hitNx[i] = 0
            hitNy[i] = -1
          }
        }
      }
    }
  }

  private rub(i: number, nx: number, ny: number, pen: number): void {
    const rx = this.x[i]! - this.px[i]!
    const ry = this.y[i]! - this.py[i]!
    const rn = rx * nx + ry * ny
    const tx = rx - rn * nx
    const ty = ry - rn * ny
    const t = Math.hypot(tx, ty)
    if (t < 1e-9) return
    const f = t < this.friction * pen ? 1 : Math.min(1, (this.slidingFriction * pen) / t)
    this.x[i] = this.x[i]! - tx * f
    this.y[i] = this.y[i]! - ty * f
  }

  private updateVelocities(h: number): void {
    const { x, y, px, py, vx, vy, active, impact, hitNx, hitNy, still, loiter } = this
    for (let k = 0; k < this.n; k++) {
      const i = active[k]!
      const speedBefore = Math.hypot(vx[i]!, vy[i]!)
      let ux = (x[i]! - px[i]!) / h
      let uy = (y[i]! - py[i]!) / h
      // Undoing an overlap must not shoot the grain off.
      const speedNow = Math.hypot(ux, uy)
      const maxSpeed = speedBefore + 25
      if (speedNow > maxSpeed) {
        ux *= maxSpeed / speedNow
        uy *= maxSpeed / speedNow
      }
      const hit = impact[i]!
      if (hit < -160) {
        const vn = ux * hitNx[i]! + uy * hitNy[i]!
        const wanted = -BOUNCE * hit
        if (vn < wanted) {
          ux += hitNx[i]! * (wanted - vn)
          uy += hitNy[i]! * (wanted - vn)
        }
      }
      // What is coming to a stop is brought to a stop.
      const damping = still[i]! > 4 ? 0.86 : loiter[i]! > LOITER_SLOWS ? 0.93 : 0.998
      vx[i] = ux * damping
      vy[i] = uy * damping
    }
  }

  /** It rolls if it is round and, if it is long, it lies down on whatever holds it. */
  private rotate(dt: number): void {
    const { x, y, vx, vy, r, angle, spin, elongation, active, asleep, c2, s2, contacts, pi, pj, pR, od, onx, ony, floor } = this
    for (let k = 0; k < this.n; k++) {
      const i = active[k]!
      c2[i] = 0
      s2[i] = 0
      contacts[i] = 0
    }
    for (let k = 0; k < this.np; k++) {
      const i = pi[k]!
      const j = pj[k]!
      const dx = x[j]! - x[i]!
      const dy = y[j]! - y[i]!
      const d2 = dx * dx + dy * dy
      const R = pR[k]! * 1.05
      if (d2 > R * R || d2 < 1e-6) continue
      const c = (dx * dx - dy * dy) / d2
      const s = (2 * dx * dy) / d2
      c2[i] = c2[i]! + c
      s2[i] = s2[i]! + s
      contacts[i] = contacts[i]! + 1
      if (asleep[j]) continue
      c2[j] = c2[j]! + c
      s2[j] = s2[j]! + s
      contacts[j] = contacts[j]! + 1
    }
    for (let k = 0; k < this.n; k++) {
      const i = active[k]!
      let nx = 0
      let ny = -1
      if (od[i]! < 1) {
        nx = onx[i]!
        ny = ony[i]!
        c2[i] = c2[i]! + 2 * (nx * nx - ny * ny)
        s2[i] = s2[i]! + 4 * nx * ny
        contacts[i] = contacts[i]! + 1
      }
      if (floor !== null && y[i]! + r[i]! > floor - this.ledge - 1) {
        c2[i] = c2[i]! - 2
        contacts[i] = contacts[i]! + 1
      }
      const n = contacts[i]!
      this.rolls[i] = n < 2 || Math.hypot(c2[i]!, s2[i]!) > 0.93 * n ? 1 : 0
      if (n > 0) {
        const vt = vx[i]! * -ny + vy[i]! * nx
        const length = elongation[i]!
        const wanted = (vt / r[i]!) * (1 - length * 0.55)
        spin[i] = spin[i]! + (wanted - spin[i]!) * 0.35
        if (length > 0 && c2[i]! * c2[i]! + s2[i]! * s2[i]! > 0.01) {
          // None lies down completely flat, because several in a row would look like a single one.
          const tilt = (((i * 0.618) % 1) - 0.5) * 0.9
          let delta = 0.5 * Math.atan2(s2[i]!, c2[i]!) + Math.PI / 2 + tilt - angle[i]!
          delta -= Math.PI * Math.round(delta / Math.PI)
          angle[i] = angle[i]! + delta * Math.min(1, dt * 9 * length)
        }
      } else {
        spin[i] = spin[i]! * 0.995
      }
      angle[i] = angle[i]! + spin[i]! * dt
    }
  }

  private putIdleToSleep(): void {
    const { x, y, sx, sy, ax, ay, r, still, loiter, active } = this
    for (let k = 0; k < this.n; k++) {
      const i = active[k]!
      // Wedged between two walls it trembles without going anywhere, so what counts is how far it gets.
      const ex = x[i]! - ax[i]!
      const ey = y[i]! - ay[i]!
      const near = r[i]! * LOITER_RANGE
      if (ex * ex + ey * ey > near * near) {
        ax[i] = x[i]!
        ay[i] = y[i]!
        loiter[i] = 0
      } else if (loiter[i]! < LOITER_LIMIT) {
        loiter[i] = loiter[i]! + 1
      } else {
        this.sleep(i)
        this.awake--
        continue
      }
      const dx = x[i]! - sx[i]!
      const dy = y[i]! - sy[i]!
      if (dx * dx + dy * dy < STILL_BELOW * STILL_BELOW) {
        if (still[i]! < 255) still[i] = still[i]! + 1
        if (still[i]! > SLEEPS_AFTER) {
          this.sleep(i)
          this.awake--
        }
      } else {
        still[i] = still[i]! > 3 ? still[i]! - 3 : 0
      }
    }
  }

  private prune(): void {
    const l = this.bounds
    if (!l) return
    for (let k = 0; k < this.n; k++) {
      const i = this.active[k]!
      if (this.x[i]! < l.x0 || this.x[i]! > l.x1 || this.y[i]! > l.y1) this.remove(i)
    }
  }
}
