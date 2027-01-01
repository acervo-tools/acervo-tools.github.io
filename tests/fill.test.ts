import { beforeAll, describe, expect, test } from 'vitest'
import { seededRandom } from '../src/base/random.ts'
import { SPECIES, pickSpecies } from '../src/grain/species.ts'
import { Mould, tube } from '../src/grain/mould.ts'
import { World } from '../src/grain/world.ts'
import { Fill } from '../src/grain/fill.ts'
import { compose, outlinesOf, type Word } from '../src/lettering/word.ts'
import { toPolygons, translate } from '../src/lettering/path.ts'

const STEP = 1 / 60
const FLOOR = 420
const X = 30

interface Setup {
  word: Word
  world: World
  mould: Mould
  r: number
  fill: Fill
}

interface Scene {
  /** Which one each grain is. When left out, they are all maize. */
  species?: () => number
  left?: number
  width?: number
  bottom?: number
  still?: () => boolean
}

/** A word 600 px wide with the grain it would get, as on the cover but smaller. */
function setUp(text: string, { species: pick = () => 0, left = X, width = 660, bottom, still }: Scene = {}): Setup {
  const word = compose(text, 600, 170, { weight: 0.37 })
  const r = word.T * 0.092 < 4 ? 4 : word.T * 0.092
  const mould = new Mould(toPolygons(translate(outlinesOf(word), left, FLOOR - word.height), 0.15))
  const world = new World({ capacity: 4000, floor: FLOOR, obstacles: [mould], depth: r * 1.5, bounds: { x0: -60, x1: width + 60, y1: FLOOR + 400 } })
  const rnd = seededRandom(5)
  const fill = new Fill({
    world,
    mould,
    radius: r,
    floor: FLOOR,
    width,
    random: rnd,
    from: () => -20 - rnd() * 60,
    ...(bottom === undefined ? {} : { bottom }),
    ...(still ? { still } : {}),
    drop: (x, y) => {
      const species = pick()
      const i = world.put(x, y, r * SPECIES[species]!.radius * (0.92 + rnd() * 0.16), { species, angle: rnd() * 6.283 })
      if (i >= 0) world.elongation[i] = SPECIES[species]!.elongation
      return i
    },
  })
  return { word, world, mould, r, fill }
}

/** Runs until there is nothing left to move, or for the time given. Returns the seconds it took. */
function untilRest({ fill, world }: Setup, limit = 14): number {
  let t = 0
  for (; fill.active && t < limit; t += STEP) {
    fill.advance(STEP)
    world.step(STEP)
  }
  return t
}

const alive = (world: World): number[] => {
  const v: number[] = []
  for (let i = 0; i < world.limit; i++) if (world.alive[i]) v.push(i)
  return v
}

/** How much of the shape has grain on it, given that each one looks somewhat larger than what collides. */
function covered({ world, mould, r }: Setup): number {
  let filled = 0
  let total = 0
  const v = alive(world)
  for (let y = mould.ceiling; y < mould.floor; y += 3) {
    for (let x = 0; x < 1600; x += 3) {
      if (mould.inside(x, y) < r * 0.8) continue
      total++
      if (v.some((i) => Math.hypot(world.x[i]! - x, world.y[i]! - y) < world.r[i]! * 1.45)) filled++
    }
  }
  return filled / total
}
/** The ones in the word that are almost in the same place as another. */
function overlapping({ world }: Setup): number {
  const v = alive(world).filter((i) => !world.layer[i] && !world.free[i])
  return v.filter((i) => v.some((j) => j !== i && Math.hypot(world.x[i]! - world.x[j]!, world.y[i]! - world.y[j]!) < 0.35 * (world.r[i]! + world.r[j]!))).length
}
/** The loose ones at rest with neither the floor nor another grain under them. */
function floating({ world }: Setup): number[] {
  const v = alive(world).filter((i) => !world.layer[i])
  return v.filter((i) => {
    if (!world.free[i] || !world.asleep[i] || world.y[i]! + world.r[i]! > FLOOR - 2) return false
    return !v.some((j) => world.y[j]! > world.y[i]! && Math.hypot(world.x[i]! - world.x[j]!, world.y[i]! - world.y[j]!) < world.r[i]! + world.r[j]! + 2.5)
  })
}
const outside = ({ world, mould, r }: Setup) => alive(world).filter((i) => mould.inside(world.x[i]!, world.y[i]!) < -r * 0.6)

describe('the grain settles until the word can be read', () => {
  let a: Setup
  let takes = 0
  beforeAll(() => {
    a = setUp('acervo')
    a.fill.pour()
    takes = untilRest(a)
  })

  test('in a few seconds it is whole and everything has gone to sleep', () => {
    expect(takes).toBeLessThan(4)
    expect(a.world.awake).toBe(0)
    expect(a.fill.done).toBe(true)
    expect(covered(a)).toBeGreaterThan(0.995)
  })

  test('no grain is left outside the letters', () => {
    expect(outside(a)).toEqual([])
  })

  test('what is below stays still while what is above falls, and they never all move at once', () => {
    const b = setUp('ve')
    b.fill.pour()
    let moving = 0
    for (let t = 0; !b.fill.done && t < 6; t += STEP) {
      b.fill.advance(STEP)
      b.world.step(STEP)
      moving = Math.max(moving, alive(b.world).filter((i) => !b.world.layer[i] && !b.world.asleep[i]).length)
    }
    expect(b.fill.done).toBe(true)
    expect(moving / alive(b.world).length).toBeLessThan(0.45)
  })

  test('there is no second batch, and when the last one arrives it is already whole', () => {
    const b = setUp('acervo')
    b.fill.pour()
    let t = 0
    for (; !b.fill.done && t < 8; t += STEP) {
      b.fill.advance(STEP)
      b.world.step(STEP)
    }
    expect(t).toBeLessThan(3.2)
    expect(covered(b)).toBeGreaterThan(0.995)
    const count = b.world.count
    untilRest(b)
    expect(b.world.count).toBe(count)
  })

  test('one that is already in place does not move again, however much falls on top', () => {
    const b = setUp('acervo')
    b.fill.pour()
    const placed = new Map<number, [number, number, number]>()
    let moved = 0
    for (let t = 0; b.fill.active && t < 8; t += STEP) {
      b.fill.advance(STEP)
      b.world.step(STEP)
      for (const i of alive(b.world)) {
        if (b.world.layer[i] !== 0) continue
        const now: [number, number, number] = [b.world.x[i]!, b.world.y[i]!, b.world.angle[i]!]
        const before = placed.get(i)
        if (before && before.some((v, k) => v !== now[k])) moved++
        placed.set(i, now)
      }
    }
    expect(placed.size).toBeGreaterThan(300)
    expect(moved).toBe(0)
  })

  test('each one comes down to its place without jerks, and on arrival it jumps no more than a touch', () => {
    const b = setUp('acervo')
    b.fill.pour()
    const before = new Map<number, { y: number; layer: number }>()
    let rise = 0
    let jerk = 0
    for (let t = 0; b.fill.active && t < 8; t += STEP) {
      b.fill.advance(STEP)
      b.world.step(STEP)
      for (const i of alive(b.world)) {
        const [y, layer] = [b.world.y[i]!, b.world.layer[i]!]
        const a = before.get(i)
        before.set(i, { y, layer })
        if (!a || a.layer !== 1) continue
        rise = Math.max(rise, a.y - y)
        // Falling from the top of the scene, it never gets to go faster than this.
        jerk = Math.max(jerk, y - a.y)
      }
    }
    expect(rise).toBeLessThan(b.r)
    expect(jerk).toBeLessThan(30)
  })

  test('none goes from behind to the front, because the falling one is already on the plane it belongs to', () => {
    const b = setUp('acervo')
    b.fill.pour()
    let behind = 0
    for (let t = 0; b.fill.active && t < 8; t += STEP) {
      b.fill.advance(STEP)
      b.world.step(STEP)
      behind += alive(b.world).filter((i) => b.world.behind(i)).length
    }
    expect(behind).toBe(0)
  })

  test('none arrives before what holds it up, and none is left hanging in the air', () => {
    const b = setUp('acervo')
    b.fill.pour()
    const arrives = new Map<number, number>()
    for (let t = 0; b.fill.active && t < 8; t += STEP) {
      b.fill.advance(STEP)
      b.world.step(STEP)
      for (const i of alive(b.world)) if (b.world.layer[i] === 0 && !arrives.has(i)) arrives.set(i, t)
    }
    const { world } = b
    const v = alive(world)
    let hanging = 0
    for (const i of v) {
      const below = v.filter((j) => world.y[j]! - world.y[i]! > world.r[i]! * 0.7 && Math.hypot(world.x[i]! - world.x[j]!, world.y[i]! - world.y[j]!) < world.r[i]! + world.r[j]! + 2)
      if (below.length && below.every((j) => arrives.get(j)! > arrives.get(i)! + 0.05)) hanging++
    }
    expect(hanging / v.length).toBeLessThan(0.02)
  })

  test('while it falls, each one comes from above and nothing appears already in place', () => {
    const b = setUp('ve')
    b.fill.pour()
    let between = 0
    for (let t = 0; t < 0.6; t += STEP) {
      b.fill.advance(STEP)
      b.world.step(STEP)
      between = Math.max(between, alive(b.world).filter((i) => b.world.y[i]! < b.mould.ceiling - 20).length)
    }
    expect(between).toBeGreaterThan(10)
  })
})

describe('when the scene is wider than the word', () => {
  /** The same word in the middle of a scene 1600 px wide, with 500 to spare on each side. */
  const [WIDTH, BOTTOM] = [1600, 700]
  const wide = (rest: Scene = {}): Setup => setUp('acervo', { left: 500, width: WIDTH, bottom: BOTTOM, ...rest })
  const play = (a: Setup, each: (t: number) => void): void => {
    for (let t = 0; a.fill.active && t < 8; t += STEP) {
      a.fill.advance(STEP)
      a.world.step(STEP)
      each(t)
    }
  }

  test('it rains evenly over the whole width, and what has no letter below goes past', () => {
    const a = wide()
    a.fill.pour()
    const perQuarter = [0, 0, 0, 0]
    let bottom = 0
    play(a, () => {
      for (const i of alive(a.world)) {
        if (a.world.layer[i] !== 1) continue
        perQuarter[Math.min(3, Math.floor((a.world.x[i]! / WIDTH) * 4))]!++
        bottom = Math.max(bottom, a.world.y[i]!)
      }
    })
    // The emptiest quarter gets at least half as much as the fullest. Over the letters more falls down the
    // stems than through the counters.
    expect(Math.min(...perQuarter) / Math.max(...perQuarter)).toBeGreaterThan(0.5)
    expect(bottom).toBeGreaterThan(BOTTOM - 40)
  })

  test('it also rains between the letters until there is something to stop the grain', () => {
    const a = wide()
    a.fill.pour()
    // Between the leg of the “r” and the tip of the “v” there is nothing until almost the top.
    const [r, v] = [a.word.letters[3]!, a.word.letters[4]!]
    const [x0, x1] = [500 + r.x + a.word.T * 1.2, 500 + v.x + a.word.T * 0.3]
    let passing = 0
    let crossing = 0
    play(a, (t) => {
      const falling = alive(a.world).filter((i) => a.world.layer[i] === 1 && a.world.y[i]! > FLOOR)
      if (t < 1.4) passing += falling.filter((i) => a.world.x[i]! > x0 && a.world.x[i]! < x1).length
      // And none crosses where the letter is already in place.
      for (const i of falling) {
        if (a.world.x[i]! < 500 || a.world.x[i]! > 1100 || a.world.y[i]! > FLOOR + 30) continue
        if (alive(a.world).some((j) => a.world.layer[j] === 0 && Math.abs(a.world.x[j]! - a.world.x[i]!) < a.world.r[j]! * 0.5)) crossing++
      }
    })
    expect(passing).toBeGreaterThan(10)
    expect(crossing).toBe(0)
  })

  test('nothing is left of what goes past', () => {
    const a = wide()
    a.fill.pour()
    untilRest(a)
    expect(outside(a)).toEqual([])
    expect(covered(a)).toBeGreaterThan(0.995)
  })

  test('it can be swatted on its way, and once past the floor it still moves aside but does not come back', () => {
    const a = wide()
    a.fill.pour()
    let rise = 0
    let before = new Map<number, number>()
    const touched = [new Map<number, number>(), new Map<number, number>()] as const
    const pushed = [0, 0]
    play(a, () => {
      // On one side of the word above the floor, and on the other below it.
      ;([[120, 200], [1400, FLOOR + 120]] as const).forEach(([x, y], k) =>
        a.world.stir(x, y, 60, 300, 0, (i) => {
          a.fill.touch(i)
          if (!touched[k]!.has(i)) touched[k]!.set(i, a.world.x[i]!)
        }),
      )
      touched.forEach((t, k) => t.forEach((x, i) => (pushed[k] = Math.max(pushed[k]!, a.world.alive[i] ? a.world.x[i]! - x : 0))))
      for (const [i, y] of before) if (y > FLOOR && a.world.alive[i]) rise = Math.max(rise, y - a.world.y[i]!)
      before = new Map(alive(a.world).map((i) => [i, a.world.y[i]!]))
    })
    for (const k of [0, 1]) {
      expect(touched[k]!.size, `it reaches several, ${k}`).toBeGreaterThan(3)
      expect(pushed[k], `and pushes them, ${k}`).toBeGreaterThan(40)
    }
    // Two that overlap move apart, and that is as far up as one can go.
    expect(rise, 'none goes back up').toBeLessThan(a.r * 2)
    expect(loose(a).length).toBeGreaterThan(0)
    expect(alive(a.world).filter((i) => a.world.y[i]! > FLOOR)).toEqual([])
  })

  test('without motion it does not rain, because there is nothing to see go by', () => {
    const a = wide({ still: () => true })
    a.fill.pour()
    untilRest(a)
    expect(a.world.count).toBeGreaterThan(300)
    expect(outside(a)).toEqual([])
  })
})

test('between one step and the next it also knows where the falling grain is', () => {
  const [a, b] = [setUp('ve'), setUp('ve')]
  for (const c of [a, b]) {
    c.fill.pour()
    for (let t = 0; t < 0.9; t += STEP) c.fill.advance(STEP)
  }
  const middle = (i: number) => (b.world.y[i]! + before.get(i)!) / 2
  const before = new Map(alive(b.world).map((i) => [i, b.world.y[i]!]))
  b.fill.advance(STEP)
  a.fill.lookAhead(STEP / 2)
  const falling = alive(a.world).filter((i) => a.world.layer[i] === 1 && b.world.layer[i] === 1 && b.world.vy[i]! > 700)
  expect(falling.length).toBeGreaterThan(20)
  for (const i of falling) expect(Math.abs(a.world.y[i]! - middle(i))).toBeLessThan(0.5)
  // Looking ahead does not move the clock, and afterwards everything goes on as it was.
  a.fill.advance(STEP)
  for (const i of falling) expect(a.world.y[i]).toBe(b.world.y[i])
})

/** Passes the hand over the word, from one side to the other. */
function sweep(a: Setup, vx: number, vy = -300): void {
  for (let k = 0; k < 40; k++) {
    a.world.stir(X + 60 + k * 9, FLOOR - 90, 34, vx, vy, (i) => a.fill.touch(i))
    a.fill.advance(STEP)
    a.world.step(STEP)
  }
}
const loose = ({ world }: Setup) => alive(world).filter((i) => world.free[i])
const handful = (a: Setup) => {
  for (let k = 0; k < 30; k++) a.fill.toss(a.world.put(120 + k * 9, 60 - (k % 5) * 12, a.r))
}

describe('when touched', () => {
  test('the hand takes grain out of the letters, and after a while they are made again and what came out stays on the floor', () => {
    const a = setUp('ve')
    a.fill.pour()
    untilRest(a)
    expect(loose(a)).toEqual([])
    sweep(a, 900)
    expect(covered(a)).toBeLessThan(0.97)
    untilRest(a)
    expect(covered(a)).toBeGreaterThan(0.995)
    expect(loose(a).length).toBeGreaterThan(5)
    expect(outside(a).filter((i) => !a.world.free[i])).toEqual([])
    expect(a.world.awake).toBe(0)
  })

  test('what is pushed aside in the air falls loose wherever it falls, and the word comes out whole all the same', () => {
    const a = setUp('ve')
    a.fill.pour()
    const pushedAside = new Map<number, number>()
    let far = 0
    for (let k = 0; k < 150; k++) {
      // Well above the letters, where the only grain is the one falling.
      a.world.stir(X + 40 + ((k * 14) % 380), 110, 34, 400, 0, (i) => {
        a.fill.touch(i)
        if (!pushedAside.has(i)) pushedAside.set(i, a.world.x[i]!)
      })
      a.fill.advance(STEP)
      a.world.step(STEP)
      for (const [i, x] of pushedAside) far = Math.max(far, a.world.x[i]! - x)
    }
    expect(pushedAside.size, 'the hand reaches them').toBeGreaterThan(8)
    expect(far, 'they go where the hand pushes').toBeGreaterThan(80)
    // The ones that end up inside a letter become part of it, and the others stay on the floor.
    untilRest(a)
    expect(covered(a)).toBeGreaterThan(0.995)
    expect(outside(a).filter((i) => !a.world.free[i])).toEqual([])
    expect(floating(a)).toEqual([])
    expect(a.world.awake).toBe(0)
  })

  test('brushing it while the grain that remakes it is falling does not fill it twice', () => {
    const [a, b] = [setUp('vo'), setUp('vo')]
    for (const c of [a, b]) {
      c.fill.pour()
      untilRest(c)
      sweep(c, 900)
    }
    // One is left in peace. The other is brushed just as its last batch is falling.
    untilRest(a, 0.6)
    a.world.stir(X + 200, FLOOR - 90, 34, 60, 0, (i) => a.fill.touch(i))
    untilRest(a)
    untilRest(b)
    expect(covered(a)).toBeGreaterThan(0.995)
    expect(overlapping(a)).toBeLessThan(overlapping(b) + 12)
  })

  test('brushing it slowly makes it shiver, but does not break it', () => {
    const a = setUp('ve')
    a.fill.pour()
    untilRest(a)
    sweep(a, 120, 0)
    untilRest(a)
    expect(loose(a)).toEqual([])
    expect(covered(a)).toBeGreaterThan(0.995)
  })

  test('the handful bounces off it, does not get inside, and stays in sight', () => {
    const a = setUp('vo')
    a.fill.pour()
    untilRest(a)
    handful(a)
    expect(untilRest(a)).toBeLessThan(9)
    expect(covered(a)).toBeGreaterThan(0.995)
    expect(loose(a).length).toBeGreaterThan(20)
  })

  test('the handful does not shake the word, and not a single grain moves from its place', () => {
    const a = setUp('vo')
    a.fill.pour()
    untilRest(a)
    const before = alive(a.world).map((i) => [i, a.world.x[i]!, a.world.y[i]!] as const)
    handful(a)
    expect(untilRest(a)).toBeLessThan(5)
    expect(before.filter(([i, x, y]) => a.world.x[i] !== x || a.world.y[i] !== y)).toEqual([])
  })

  test('however much is thrown it does not pile up, because the oldest makes room for the newest', () => {
    const a = setUp('vo')
    a.fill.pour()
    untilRest(a)
    const inWord = alive(a.world).length
    for (let n = 0; n < 6; n++) {
      handful(a)
      untilRest(a)
    }
    expect(loose(a).length).toBeGreaterThan(20)
    expect(loose(a).length).toBeLessThanOrEqual(60)
    expect(alive(a.world).length).toBeLessThan(inWord + 80)
    expect(covered(a)).toBeGreaterThan(0.995)
  })

  test('when the oldest ones go, none is left in the air', () => {
    for (const word of ['vo', 've', 'ca', 'era']) {
      const a = setUp(word)
      a.fill.pour()
      untilRest(a)
      for (let n = 0; n < 8; n++) {
        handful(a)
        untilRest(a)
        expect(floating(a), `${word}, handful ${n + 1}`).toEqual([])
      }
    }
  })

  test('what falls into the hollow of a letter does not block it, because after a while it is taken away, even if it rolled in', () => {
    const a = setUp('eco')
    a.fill.pour()
    untilRest(a)
    const inHollow = () => loose(a).filter((i) => a.mould.isHollow(a.world.x[i]!, a.world.y[i]!))
    let most = 0
    for (const l of a.word.letters) {
      const x = X + l.x + l.letter.width * 0.5
      // From the centre of the counter out to the sides, and one more from above.
      const y = a.mould.floor - (l.letter.character === 'e' ? 0.62 : 0.5) * (a.mould.floor - a.mould.ceiling)
      for (let k = 0; k < 8; k++) a.fill.toss(a.world.put(x + (k - 4) * 3, y, a.r))
      a.fill.toss(a.world.put(x, 60, a.r))
      most = Math.max(most, inHollow().length)
    }
    expect(most).toBeGreaterThan(5)
    expect(untilRest(a)).toBeLessThan(9)
    expect(inHollow()).toEqual([])
    expect(covered(a)).toBeGreaterThan(0.995)
    expect(a.world.awake).toBe(0)
  })

  test('a handful before the word is done does not spoil it', () => {
    const a = setUp('vo')
    a.fill.pour()
    for (let t = 0; t < 0.8; t += STEP) {
      a.fill.advance(STEP)
      a.world.step(STEP)
    }
    handful(a)
    untilRest(a)
    expect(covered(a)).toBeGreaterThan(0.995)
    expect(loose(a).filter((i) => a.mould.inside(a.world.x[i]!, a.world.y[i]!) > 0)).toEqual([])
  })
})

describe('with all the species mixed', () => {
  let a: Setup
  beforeAll(() => {
    const rnd = seededRandom(9)
    a = setUp('acervo', { species: () => pickSpecies([22, 14, 15, 27, 14, 8], rnd()) })
    a.fill.pour()
    untilRest(a)
  })

  test('the long ones at the edge do not stick their tips out of the letter', () => {
    const { world, mould } = a
    const long = alive(world).filter((i) => world.elongation[i]! > 0.8)
    const overhanging = long.filter((i) => {
      const [c, s] = [Math.cos(world.angle[i]!) * world.r[i]! * 1.6, Math.sin(world.angle[i]!) * world.r[i]! * 1.6]
      const [x, y] = [world.x[i]!, world.y[i]!]
      return Math.min(mould.inside(x + c, y + s), mould.inside(x - c, y - s)) < -world.r[i]! * 0.5
    })
    expect(long.length).toBeGreaterThan(100)
    expect(overhanging.length / long.length).toBeLessThan(0.03)
  })

  test('emptying makes everything fall away through the floor, and it can start again', () => {
    a.fill.empty()
    untilRest(a)
    expect(alive(a.world)).toEqual([])
    a.fill.pour()
    untilRest(a)
    expect(covered(a)).toBeGreaterThan(0.995)
  })

  test('it can fall again without waiting for the previous grain to go', () => {
    a.fill.empty()
    a.fill.pour()
    untilRest(a)
    expect(covered(a)).toBeGreaterThan(0.995)
    expect(outside(a)).toEqual([])
  })
})

test('deciding where each one ends up is a lot of work, so it is shared out and no step carries it all', () => {
  const a = setUp('acervo')
  let readings = 0
  const read = a.mould.read.bind(a.mould)
  a.mould.read = (...args) => {
    readings++
    read(...args)
  }
  const perStep: number[] = []
  const count = (run: () => void): void => {
    readings = 0
    run()
    perStep.push(readings)
  }
  count(() => a.fill.pour())
  for (let t = 0; a.fill.active && t < 8; t += STEP) {
    count(() => a.fill.advance(STEP))
    a.world.step(STEP)
  }
  const total = perStep.reduce((x, y) => x + y, 0)
  expect(total).toBeGreaterThan(5000)
  expect(Math.max(...perStep) / total).toBeLessThan(0.15)
  expect(covered(a)).toBeGreaterThan(0.995)
})

test('while it decides, nothing can be seen or touched, and it can be left half done', () => {
  const a = setUp('ve')
  a.fill.pour()
  a.fill.advance(STEP)
  a.world.step(STEP)
  expect(a.fill.active).toBe(true)
  expect(alive(a.world).length).toBeGreaterThan(100)
  expect(alive(a.world).filter((i) => a.world.layer[i] !== 4)).toEqual([])
  a.fill.empty()
  expect(alive(a.world)).toEqual([])
  a.fill.pour()
  untilRest(a)
  expect(covered(a)).toBeGreaterThan(0.995)
})

test('once motion is allowed again, it falls the next time', () => {
  let still = true
  const a = setUp('ve', { still: () => still })
  a.fill.pour()
  untilRest(a)
  expect(covered(a)).toBeGreaterThan(0.995)
  still = false
  a.fill.empty()
  a.fill.pour()
  expect(untilRest(a)).toBeGreaterThan(2)
  expect(covered(a)).toBeGreaterThan(0.995)
})

test('without motion, emptying leaves nothing, because nobody sees them go and their slots would be needed', () => {
  const a = setUp('ve', { still: () => true })
  a.fill.pour()
  untilRest(a)
  a.fill.empty()
  expect(alive(a.world)).toEqual([])
})

test('without motion, the word is made within a second and a half of world time', () => {
  const a = setUp('acervo', { still: () => true })
  a.fill.pour()
  expect(untilRest(a)).toBeLessThan(1.4)
  expect(covered(a)).toBeGreaterThan(0.995)
  expect(outside(a)).toEqual([])
})

describe('a bar, which has no floor below', () => {
  const [X0, WIDTH, HEIGHT, DURATION] = [40, 700, 52, 3]
  const R = 6
  /** Fills it, and notes down when each tenth gets its first grain. */
  const fillBar = (seed: number): { done: boolean; takes: number; arrivals: number[]; far: number } => {
    const mould = new Mould(tube(X0, 60, WIDTH, HEIGHT))
    const world = new World({ capacity: 1500, floor: null, obstacles: [mould], depth: R * 1.5, bounds: { x0: -60, x1: 900, y1: 900 } })
    const rnd = seededRandom(seed)
    const fill = new Fill({
      world,
      mould,
      radius: R,
      floor: Infinity,
      width: 780,
      random: rnd,
      speed: 200,
      from: () => 60 + R,
      duration: DURATION,
      order: (x) => x,
      drop: (x, y) => {
        const species = pickSpecies([22, 14, 15, 27, 14, 8], rnd())
        const i = world.put(x, y, R * SPECIES[species]!.radius * (0.92 + rnd() * 0.16), { species, angle: rnd() * 6.283 })
        world.elongation[i] = SPECIES[species]!.elongation
        return i
      },
    })
    fill.pour()
    const arrivals = Array.from({ length: 10 }, () => Infinity)
    let [takes, far] = [0, 0]
    for (; fill.active && takes < 12; takes += STEP) {
      fill.advance(STEP)
      world.step(STEP)
      for (const i of alive(world)) {
        // The ones waiting their turn cannot be seen.
        if (world.layer[i] === 4) continue
        far = Math.max(far, -mould.inside(world.x[i]!, world.y[i]!))
        const tenth = Math.min(9, Math.max(0, Math.floor(((world.x[i]! - X0) / WIDTH) * 10)))
        arrivals[tenth] = Math.min(arrivals[tenth]!, takes)
      }
    }
    return { done: fill.done, takes, arrivals, far }
  }

  test('it fills from one end to the other, in the time given', () => {
    const { done, takes, arrivals } = fillBar(15)
    expect(done).toBe(true)
    expect(arrivals).toEqual([...arrivals].sort((a, b) => a - b))
    expect(arrivals[0]!).toBeLessThan(DURATION * 0.15)
    expect(arrivals[5]!).toBeGreaterThan(DURATION * 0.3)
    expect(arrivals[5]!).toBeLessThan(DURATION * 0.8)
    expect(takes).toBeGreaterThan(DURATION)
    expect(takes).toBeLessThan(DURATION + 2)
  })

  test('the grain that does not fit disappears, instead of falling on whatever there is', () => {
    for (const seed of [13, 15, 16, 25]) expect(fillBar(seed).far, `seed ${seed}`).toBeLessThan(R * 2)
  })
})
