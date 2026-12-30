import { clamp, ease } from '../base/numbers.ts'
import type { Mould } from './mould.ts'
import type { World } from './world.ts'

export interface Plan {
  world: World
  mould: Mould
  radius: number
  /** The floor of the scene, or Infinity if there is none below. */
  floor: number
  /** How wide the scene is, even if the shape does not fill it. */
  width: number
  /** If given, it rains across the full width, and what has no shape below goes past down to this height. */
  bottom?: number
  random: () => number
  /** Puts a grain there and returns its slot, or -1 if no more fit. */
  drop: (x: number, y: number) => number
  /** The height at which what falls along the vertical `x` appears, in order to end up at height `y`. */
  from: (x: number, y: number) => number
  /** How fast it starts to fall, in pixels per second. */
  speed?: number
  /** Without showing the way there, each grain appears in its place. It is asked every time, because it can change. */
  still?: () => boolean
  /** Seconds it takes for everything to set off. */
  duration?: number
  /** In what order they arrive, from lowest to highest. If not given, from the bottom up. */
  order?: (x: number, y: number) => number
}

/** Seconds it takes for everything to set off, and what it takes to remake a piece. */
const FALL = 2.1
const TOP_UP = 0.55
const SPEED = 720
/** Grains per spot. With exactly one, the background would show between the big ones. */
const OVERFILL = 1.25
/**
 * Rounds it takes for none to overlap another. One is done per step, and that is the wait before the first
 * one falls.
 */
const ROUNDS = 12
/**
 * They arrive from the bottom up, but not in a queue. This is how much they jump it, in radii. Any more and
 * they would hang in the air.
 */
const DISORDER = 2
/** How many go past, at most, for each grain in the shape. In a huge window it comes out thinner. */
const PASSING_BY = 1.6
/** The most one bounces on arrival, in radii, and how much it spins in the air, in radians per second. */
const BOUNCE = 0.8
const SPIN = 4
/** Seconds it stays alive after the last one, which is what the light takes to spread. */
const AFTERGLOW = 0.6
/** How long to wait, after it is touched, before remaking the shape. */
const AFTER_TOUCH = 0.5
const AFTER_HANDFUL = 1.6
/** Slower than this, the hand shakes the grain but does not knock it out of place. */
const DISLODGES = 260
/** Loose grains that stay around. If there are more, the ones that have been there longest leave. */
const MAX_LOOSE = 60

const FALLING = 1
const LEAVING = 2
const WAITING = 4

/**
 * The grain is arranged until a shape can be read. First it is decided, out of sight, what it looks like when
 * finished. Then each grain falls to the place that is already its own, and stays there. That way what is in
 * place does not move however much falls on top, and there is nothing to correct afterwards.
 *
 * If the hand knocks grain out, the gaps are covered in the same way. The spot is chosen and a grain falls
 * into it.
 */
export class Fill {
  /** The whole shape has been in place at least once since it was last poured. */
  done = false
  private readonly plan: Plan
  private t = 0
  /** The ones still being arranged, out of sight, and the rounds they have left. */
  private placing: number[] = []
  private rounds = 0
  /** How many have not arrived yet. */
  private remaining = 0
  /** Seconds left before looking for gaps to cover. */
  private wait = 0
  /** Until when it stays alive, even if nothing moves any more. */
  private aliveUntil = 0
  /** The ones wandering loose, in order of arrival. */
  private loose: number[] = []
  /** Where each grain starts from, where it goes and with what spin. */
  private readonly x0: Float32Array
  private readonly y0: Float32Array
  private readonly x1: Float32Array
  private readonly y1: Float32Array
  private readonly a1: Float32Array
  private readonly spin: Float32Array
  /** When it sets off, and how many seconds it spends falling and bouncing. */
  private readonly startsAt: Float32Array
  private readonly fallTime: Float32Array
  private readonly bounceTime: Float32Array

  constructor(plan: Plan) {
    this.plan = plan
    plan.world.passThrough = true
    const f = () => new Float32Array(plan.world.capacity)
    this.x0 = f()
    this.y0 = f()
    this.x1 = f()
    this.y1 = f()
    this.a1 = f()
    this.spin = f()
    this.startsAt = f()
    this.fallTime = f()
    this.bounceTime = f()
  }

  get active(): boolean {
    return this.moving || (!this.still && this.t < this.aliveUntil)
  }

  private get still(): boolean {
    return this.plan.still?.() ?? false
  }

  private get moving(): boolean {
    return this.placing.length > 0 || this.remaining > 0 || this.wait > 0 || this.plan.world.awake > 0
  }

  /** Deals the grain out over the shape. As soon as each one has its place, it starts to fall. */
  pour(): void {
    const { world, mould, radius, random, floor, drop } = this.plan
    this.placing = []
    this.rounds = ROUNDS
    this.done = false
    this.wait = 0
    for (const s of mould.spots(radius, random, floor)) {
      for (let k = Math.floor(OVERFILL + random()); k > 0; k--) {
        const i = drop(s.x + (random() - 0.5) * radius, s.y + (random() - 0.5) * radius)
        if (i < 0) continue
        world.pin(i)
        world.layer[i] = WAITING
        this.placing.push(i)
      }
    }
  }

  /** One more round. Doing them all at once would make the page stutter, and after the last one the grains fall. */
  private place(): void {
    const world = this.plan.world
    if (this.rounds-- > 0) return world.relax(this.placing, 1)
    const grains = this.placing
    this.placing = []
    for (const i of grains) {
      if (this.isStray(i)) world.remove(i)
      else world.layer[i] = 0
    }
    this.launch([...grains.filter((i) => world.alive[i]), ...this.cover()], this.plan.duration ?? FALL)
    this.rain()
  }

  /** It all leaves through the floor. Without motion, or if nobody sees it, it disappears. */
  empty(atOnce = false): void {
    const world = this.plan.world
    this.placing = []
    this.remaining = 0
    this.wait = 0
    this.done = false
    this.loose = []
    if (atOnce || this.still) return world.empty()
    for (let i = 0; i < world.limit; i++) {
      if (!world.alive[i] || world.layer[i] === LEAVING) continue
      if (world.layer[i] === WAITING) {
        world.remove(i)
        continue
      }
      if (world.layer[i] !== FALLING) world.vy[i] = this.plan.random() * 60
      world.free[i] = 0
      world.layer[i] = LEAVING
      world.wake(i)
    }
  }

  /** This grain comes from outside, bounces on the shape and stays on top or on the floor. */
  toss(i: number): void {
    this.release(i)
    this.wait = Math.max(this.wait, AFTER_HANDFUL)
  }

  /**
   * The hand has touched this grain. In the air it pushes it aside, and it knocks it out of the shape if it
   * moves hard enough. A while later it is remade.
   */
  touch(i: number): void {
    const { world, floor } = this.plan
    const falling = world.layer[i] === FALLING
    world.layer[i] = 0
    // Below the floor it no longer stays anywhere, so it goes wherever it is pushed and is lost all the same.
    if (falling && world.y[i]! > floor) {
      world.free[i] = 1
      return
    }
    if (falling || (!world.free[i] && Math.hypot(world.vx[i]!, world.vy[i]!) > DISLODGES)) this.release(i)
    this.wait = Math.max(this.wait, AFTER_TOUCH)
  }

  private release(i: number): void {
    const world = this.plan.world
    world.free[i] = 1
    this.loose.push(i)
    this.loose = this.loose.filter((k) => world.alive[k] && world.free[k])
    while (this.loose.length > MAX_LOOSE) this.dismiss(this.loose.shift()!)
  }

  advance(dt: number): void {
    this.t += dt
    if (this.placing.length > 0) this.place()
    if (this.remaining > 0) this.carry()
    this.expel()
    if (this.moving) this.aliveUntil = this.t + AFTERGLOW
    // With grain in the air, its place still looks like a gap and would be covered twice.
    if (this.remaining > 0 || this.wait <= 0) return
    this.wait -= dt
    if (this.wait <= 0) this.review()
  }

  /** These grains are already where they will end up. It lifts them and lets them fall, from the bottom up. */
  private launch(grains: number[], duration: number): void {
    const { world, mould, radius, random } = this.plan
    if (this.still) {
      this.done = true
      return
    }
    // The front rises in waves. Some letters run ahead of others and a little pile forms in each leg.
    const height = mould.floor - mould.ceiling
    const [f, g] = [random() * 6.283, random() * 6.283]
    const wave = (x: number) => height * (0.06 * Math.sin(x / (height * 0.55) + f) + 0.02 * Math.sin(x / (height * 0.13) + g))
    const turn = new Map(grains.map((i) => [i, world.y[i]! + wave(world.x[i]!) - random() * DISORDER * radius]))
    const { order } = this.plan
    if (order) for (const i of grains) turn.set(i, -order(world.x[i]!, world.y[i]!) + random() * radius)
    grains.sort((a, b) => turn.get(b)! - turn.get(a)!)
    grains.forEach((i, k) => this.lift(i, this.t + (k / grains.length) * duration))
  }

  /** Where there is no shape below, the same grain falls, just as thick, and goes past. */
  private rain(): void {
    const { world, mould, radius, width, bottom, random, drop } = this.plan
    if (bottom === undefined || this.still) return
    // When the first one that stays arrives, column by column. Until then there is nothing to stop the others.
    const side = radius * 2
    const first = new Float32Array(Math.ceil(width / side) + 3).fill(Infinity)
    for (let i = 0; i < world.limit; i++) {
      if (!world.alive[i] || world.layer[i] !== WAITING) continue
      const c = Math.floor(this.x1[i]! / side) + 1
      for (const k of [c - 1, c, c + 1]) first[k] = Math.min(first[k] ?? Infinity, this.startsAt[i]! + this.fallTime[i]!)
    }
    const count = this.remaining * Math.min(PASSING_BY + 1, width / (mould.x1 - mould.x0))
    for (let k = 0; k < count; k++) {
      const x = random() * width
      const startsAt = this.t + random() * FALL
      if (startsAt + this.fall(mould.floor + 80) > first[Math.floor(x / side) + 1]!) continue
      const i = drop(x, bottom)
      if (i < 0) return
      world.pin(i)
      this.lift(i, startsAt)
    }
  }

  /** Seconds it takes to fall from that height. */
  private fall(height: number): number {
    const { world, speed: v = SPEED } = this.plan
    return (Math.sqrt(v * v + 2 * world.gravity * height) - v) / world.gravity
  }

  private lift(i: number, startsAt: number): void {
    const { world, random, floor, from } = this.plan
    this.x1[i] = world.x[i]!
    this.y1[i] = world.y[i]!
    this.a1[i] = world.angle[i]!
    this.x0[i] = world.x[i]!
    this.y0[i] = world.y[i] = Math.min(from(world.x[i]!, world.y[i]!), world.y[i]!)
    this.spin[i] = (random() - 0.5) * 2 * SPIN
    this.startsAt[i] = startsAt
    this.fallTime[i] = this.fall(this.y1[i]! - this.y0[i]!)
    this.bounceTime[i] = this.y1[i]! > floor ? 0 : Math.sqrt((8 * random() * BOUNCE * world.r[i]!) / world.gravity)
    world.layer[i] = WAITING
    this.remaining++
  }

  /** Takes each one along its path. */
  private carry(): void {
    const { world, floor } = this.plan
    this.remaining = 0
    for (let i = 0; i < world.limit; i++) {
      if (!world.alive[i] || (world.layer[i] !== FALLING && world.layer[i] !== WAITING)) continue
      const s = this.t - this.startsAt[i]!
      if (!this.still && s < this.fallTime[i]! + this.bounceTime[i]!) {
        this.remaining++
        if (s >= 0) this.locate(i, s)
      } else if (this.y1[i]! > floor) {
        world.remove(i)
      } else {
        world.x[i] = this.x1[i]!
        world.y[i] = this.y1[i]!
        world.angle[i] = this.a1[i]!
        world.layer[i] = 0
      }
    }
    if (this.remaining === 0) this.done = true
  }

  /** Something is still in the air, and it is worth painting it between one step and the next too. */
  get raining(): boolean {
    return this.remaining > 0
  }

  /** Puts what is falling where it will be in `remainder` seconds. The clock does not move. */
  lookAhead(remainder: number): void {
    const { world } = this.plan
    for (let i = 0; i < world.limit; i++) {
      if (world.alive[i] && world.layer[i] === FALLING) this.locate(i, Math.min(this.t + remainder - this.startsAt[i]!, this.fallTime[i]! + this.bounceTime[i]!))
    }
  }

  /** Where it is `s` seconds after setting off. It falls and, on arrival, takes a little bounce. */
  private locate(i: number, s: number): void {
    const { world, speed: v = SPEED } = this.plan
    const g = world.gravity
    const [x0, x1, y0, y1] = [this.x0[i]!, this.x1[i]!, this.y0[i]!, this.y1[i]!]
    const [fallTime, bounceTime] = [this.fallTime[i]!, this.bounceTime[i]!]
    world.layer[i] = FALLING
    world.angle[i] = this.a1[i]! - this.spin[i]! * (fallTime + bounceTime - s)
    if (s < fallTime) {
      const fallen = v * s + (g * s * s) / 2
      world.y[i] = y0 + fallen
      world.vy[i] = v + g * s
      world.x[i] = x0 + (x1 - x0) * ease(clamp(fallen / Math.max(1, y1 - y0), 0, 1))
    } else {
      const b = s - fallTime
      world.x[i] = x1
      world.y[i] = y1 - (g * b * (bounceTime - b)) / 2
      world.vy[i] = g * (b - bounceTime / 2)
    }
  }

  /** One that has left the shape does not stay there, it leaves. */
  private expel(): void {
    const { world } = this.plan
    if (world.awake === 0) return
    for (let i = 0; i < world.limit; i++) {
      if (world.alive[i] && !world.asleep[i] && !world.layer[i] && !world.free[i] && this.isStray(i)) this.dismiss(i)
    }
  }

  private isStray(i: number): boolean {
    const { world, mould, radius } = this.plan
    return mould.inside(world.x[i]!, world.y[i]!) < -radius * 0.55
  }

  /** It leaves through the floor. Where there is none it disappears, because it would cross whatever is below. */
  private dismiss(i: number): void {
    const { world, floor } = this.plan
    if (floor === Infinity) world.remove(i)
    else world.sink(i)
  }

  /**
   * What is in place stays completely still, and the gaps are covered. The loose ones stay on the floor or on
   * top, but not in a hollow of the shape, which they would block.
   */
  private review(): void {
    const { world, mould } = this.plan
    this.wait = 0
    for (let i = 0; i < world.limit; i++) {
      if (!world.alive[i] || world.layer[i]) continue
      const inside = !world.free[i] || mould.inside(world.x[i]!, world.y[i]!) > 0
      if (world.free[i] && !inside && mould.isHollow(world.x[i]!, world.y[i]!)) this.dismiss(i)
      else if (inside) {
        // A loose one that has ended up inside now belongs to the shape.
        world.free[i] = 0
        world.pin(i)
      } else if (!world.asleep[i]) this.wait = AFTER_TOUCH // Still rolling, so it is looked at again once it stops.
    }
    this.launch(this.cover(), TOP_UP)
  }

  /** A still grain in each gap, so that the background cannot be seen through the shape. */
  private cover(): number[] {
    const { world, mould, radius, drop } = this.plan
    const grains: number[] = []
    for (const c of mould.gaps(world, radius)) {
      const i = drop(c.x, c.y)
      if (i < 0) break
      world.pin(i)
      grains.push(i)
    }
    return grains
  }
}
