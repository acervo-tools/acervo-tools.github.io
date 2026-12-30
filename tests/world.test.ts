import { describe, expect, test } from 'vitest'
import { fieldOf, readField, type Sample } from '../src/lettering/field.ts'
import { World, type Obstacle } from '../src/grain/world.ts'
import { seededRandom } from '../src/base/random.ts'

const STEP = 1 / 60

function run(world: World, seconds: number) {
  for (let i = 0; i < seconds * 60; i++) world.step(STEP)
}

/** Solid made of polygons, read through its distance field. */
function solid(...polygons: number[][]): Obstacle {
  const field = fieldOf(
    polygons.map((p) => Float32Array.from(p)),
    { x: -400, y: -400, width: 1200, height: 1200, cell: 2, band: 24 },
  )
  return { read: (x: number, y: number, m: Sample) => void readField(field, x, y, m) }
}

/** Pours n grains, four per frame, in a stream 60 px wide centred on x. */
function pour(world: World, n: number, x: number, y: number, seed = 7) {
  const r = seededRandom(seed)
  for (let i = 0; i < n; i++) {
    world.put(x + (r() - 0.5) * 60, y - r() * 20, 5.5 + r() * 2.5, { z: r() })
    if (i % 4 === 3) world.step(STEP)
  }
}

const alive = (world: World) => {
  const v: number[] = []
  for (let i = 0; i < world.limit; i++) if (world.alive[i]) v.push(i)
  return v
}

describe('a grain', () => {
  test('falls, settles on the floor without sinking and goes to sleep', () => {
    const world = new World({ capacity: 4, floor: 300 })
    const i = world.put(50, 0, 7)
    run(world, 3)
    expect(world.y[i]).toBeGreaterThan(292)
    expect(world.y[i]).toBeLessThan(293.6)
    expect(world.awake).toBe(0)
  })

  test('however fast it goes, it does not get through a wall', () => {
    const wall = solid([100, -300, 130, -300, 130, 300, 100, 300])
    const world = new World({ capacity: 4, floor: 300, obstacles: [wall] })
    const i = world.put(0, 100, 7)
    world.vx[i] = 90_000
    run(world, 1)
    expect(world.x[i]).toBeLessThan(100)
  })
})

describe('a pile', () => {
  test('has a slope, because friction holds up the side', () => {
    const world = new World({ capacity: 400, floor: 400 })
    pour(world, 320, 0, 60)
    run(world, 9)
    const v = alive(world)
    const peak = 400 - Math.min(...v.map((i) => world.y[i]!))
    // The base is where the central 90 % of the grain touching the floor is.
    const base = v.filter((i) => world.y[i]! > 384).map((i) => world.x[i]!).sort((a, b) => a - b)
    const width = base[Math.floor(base.length * 0.95)]! - base[Math.floor(base.length * 0.05)]!
    expect(peak / (width / 2)).toBeGreaterThan(0.36)
  })

  test('without friction it spreads out, so the slope is no accident', () => {
    const heightWith = (friction: number) => {
      const world = new World({ capacity: 400, floor: 400, friction, slidingFriction: friction * 0.8 })
      pour(world, 320, 0, 60)
      run(world, 9)
      return 400 - Math.min(...alive(world).map((i) => world.y[i]!))
    }
    expect(heightWith(0.46)).toBeGreaterThan(heightWith(0) * 1.5)
  })

  test('makes no towers, because a grain on a single support rolls and falls off', () => {
    const world = new World({ capacity: 8, floor: 300 })
    const stack = [0, 1, 2, 3].map((k) => world.put(k * 0.6, 292 - k * 16, 8, { z: 0.5 }))
    run(world, 4)
    const height = Math.min(...stack.map((i) => world.y[i]!))
    expect(height).toBeGreaterThan(262)
  })

  test('ends up all asleep, and then it costs nothing', () => {
    const world = new World({ capacity: 400, floor: 400 })
    pour(world, 320, 0, 60)
    run(world, 12)
    expect(world.awake).toBe(0)
  })

  test('what gets wedged in a slit falls asleep too, even if it trembles', () => {
    // A slit that narrows downwards, with both walls pushing at once.
    const world = new World({
      capacity: 40,
      floor: 320,
      obstacles: [
        solid([-60, 100, 0, 100, 5, 320, -60, 320], [16, 100, 80, 100, 80, 320, 10, 320]),
      ],
    })
    pour(world, 40, 8, 60)
    run(world, 7)
    expect(world.awake).toBe(0)
  })

  test('a grain hopping on the spot gets tired and falls asleep', () => {
    // A wall that shakes, and every now and then pushes too hard and throws it upwards.
    let reading = 0
    const shaky: Obstacle = {
      read: (_x, y, m) => {
        const shakes = reading++ % 16 < 2
        m.d = 300 - y - (shakes ? 9 : 0)
        m.nx = 0
        m.ny = -1
      },
    }
    const world = new World({ capacity: 1, obstacles: [shaky] })
    world.put(50, 280, 6)
    run(world, 1)
    expect(world.awake).toBe(1)
    // Before the calm stops everything.
    run(world, 4)
    expect(world.awake).toBe(0)
  })

  test('at rest the grains touch but do not eat into each other', () => {
    const world = new World({ capacity: 400, floor: 400, depth: 0 })
    pour(world, 320, 0, 60)
    run(world, 9)
    const v = alive(world)
    let worst = 0
    for (const i of v) {
      for (const j of v) {
        if (j <= i) continue
        const d = Math.hypot(world.x[i]! - world.x[j]!, world.y[i]! - world.y[j]!)
        const overlap = (world.r[i]! + world.r[j]! - d) / Math.min(world.r[i]!, world.r[j]!)
        if (overlap > worst) worst = overlap
      }
    }
    expect(worst).toBeLessThan(0.3)
  })

  test('if what is below is taken away, what is above wakes up and falls', () => {
    const world = new World({ capacity: 10, floor: 300 })
    const bottom = world.put(0, 292, 8, { z: 0.5 })
    const top = world.put(0.01, 276, 8, { z: 0.5 })
    world.sleepAll()
    world.remove(bottom)
    run(world, 2)
    expect(world.y[top]).toBeGreaterThan(290)
  })

  test('if one in the air is removed, what sleeps beside it does not even notice', () => {
    for (const layer of [1, 2, 4]) {
      const world = new World({ capacity: 10, floor: 300 })
      const still = world.put(0, 292, 8)
      world.sleepAll()
      const passing = world.put(4, 280, 8)
      world.layer[passing] = layer
      world.remove(passing)
      expect(world.asleep[still], `layer ${layer}`).toBe(1)
      expect(world.awake).toBe(0)
    }
  })

  test('the floor stops what falls onto it, not what is already below', () => {
    const world = new World({ capacity: 10, floor: 300 })
    const [above, below] = [world.put(0, 200, 8), world.put(60, 310, 8)]
    let rise = 0
    for (let t = 0; t < 1; t += STEP) {
      const before = world.y[below]!
      world.step(STEP)
      rise = Math.max(rise, before - world.y[below]!)
    }
    expect(world.y[above]).toBeCloseTo(292, 0)
    expect(rise).toBe(0)
    expect(world.y[below]).toBeGreaterThan(900)
  })

  test('relaxing round by round is the same as all at once, even if they sleep and wait their turn', () => {
    const [atOnce, inRounds] = [0, 1].map((k) => {
      const world = new World({ capacity: 80, floor: 300, seed: 3 })
      const grains = Array.from({ length: 60 }, (_, i) => world.put(100 + (i % 10) * 9, 200 + Math.floor(i / 10) * 9, 8))
      if (k === 0) world.relax(grains, 12)
      else {
        for (const i of grains) {
          world.pin(i)
          world.layer[i] = 4
        }
        for (let v = 0; v < 12; v++) world.relax(grains, 1)
        expect(grains.every((i) => world.layer[i] === 4 && world.asleep[i] === 1)).toBe(true)
        expect(world.awake).toBe(0)
      }
      return grains.map((i) => [world.x[i], world.y[i]])
    })
    expect(inRounds).toEqual(atOnce)
  })

  test('is repeatable, and the same seed gives the same pile', () => {
    const one = () => {
      const world = new World({ capacity: 200, floor: 300 })
      pour(world, 150, 0, 60)
      run(world, 4)
      return [...world.x.slice(0, 150)]
    }
    expect(one()).toEqual(one())
  })
})

describe('a container', () => {
  const hopper = [
    [-140, 0, -100, 0, -4, 240, -4, 280, -140, 280],
    [140, 0, 100, 0, 4, 240, 4, 280, 140, 280],
  ]

  test('the hopper holds what falls inside', () => {
    const world = new World({ capacity: 300, floor: 600, obstacles: [solid(...hopper)] })
    pour(world, 90, 0, -40)
    run(world, 7)
    const all = alive(world)
    const leaked = all.filter((i) => world.y[i]! > 290 && Math.abs(world.x[i]!) < 60)
    const inside = all.filter((i) => world.y[i]! < 280 && Math.abs(world.x[i]!) < 100)
    expect(leaked.length).toBe(0)
    expect(inside.length).toBeGreaterThan(80)
  })

  test('no grain ends up inside the wall', () => {
    const wall = solid(...hopper)
    const world = new World({ capacity: 300, floor: 600, obstacles: [wall] })
    pour(world, 90, 0, -40)
    run(world, 7)
    const sample: Sample = { d: 0, nx: 0, ny: 0 }
    for (const i of alive(world)) {
      wall.read(world.x[i]!, world.y[i]!, sample)
      expect(sample.d).toBeGreaterThan(world.r[i]! * 0.6)
    }
  })

  test('what passes behind collides neither with the wall nor with what is in front', () => {
    const lid = solid([-100, 100, 100, 100, 100, 130, -100, 130])
    const world = new World({ capacity: 10, floor: 300, obstacles: [lid] })
    const inFront = world.put(0, 60, 7, { z: 0.5 })
    const behind = world.put(0, 40, 7, { z: 0.5 })
    world.layer[behind] = 1
    run(world, 3)
    expect(world.y[inFront]).toBeLessThan(100)
    expect(world.y[behind]).toBeGreaterThan(285)
  })
})

describe('an elongated grain', () => {
  test('does not stick its tip through the wall, even if its circle fits', () => {
    const corridor = solid([-200, -200, 0, -200, 0, 220, -200, 220], [120, -200, 320, -200, 320, 220, 120, 220])
    const world = new World({ capacity: 60, floor: 200, obstacles: [corridor] })
    const r = seededRandom(4)
    for (let k = 0; k < 50; k++) world.elongation[world.put(20 + r() * 80, 160 - k * 5, 8, { z: r(), angle: r() * 6.283 })] = 1
    run(world, 7)
    const overhang = alive(world).map((i) => {
      const tip = Math.abs(Math.cos(world.angle[i]!)) * world.r[i]! * 1.8
      return Math.max(tip - world.x[i]!, world.x[i]! + tip - 120)
    })
    expect(overhang.length).toBe(50)
    expect(Math.max(...overhang)).toBeLessThan(4)
  })
})

describe('stirring', () => {
  test('moves only the nearby grains, wakes them up and says which ones they were', () => {
    const world = new World({ capacity: 10, floor: 300 })
    const near = world.put(0, 292, 8)
    const far = world.put(200, 292, 8)
    world.sleepAll()
    const touched: number[] = []
    world.stir(0, 290, 30, 400, 0, (i) => touched.push(i))
    world.step(STEP)
    expect(touched).toEqual([near])
    expect(world.x[near]).toBeGreaterThan(1)
    expect(world.x[far]).toBeCloseTo(200, 3)
  })

  test('also deflects what is falling, if it hits it squarely, but not what is already leaving', () => {
    const world = new World({ capacity: 10, floor: 300 })
    const squareOn = world.put(0, 100, 8)
    const glancing = world.put(28, 100, 8)
    world.layer[squareOn] = world.layer[glancing] = 1
    const leaving = world.put(4, 104, 8)
    world.sink(leaving)
    const touched: number[] = []
    world.stir(0, 100, 30, 500, 0, (i) => touched.push(i))
    expect(touched).toEqual([squareOn])
    expect(world.vx[squareOn]).toBeGreaterThan(400)
    expect(world.vx[glancing]).toBe(0)
    expect(world.vx[leaving]).toBe(0)
  })
})

test('with a top speed, falling from higher up does not mean arriving faster', () => {
  const arrives = (height: number, topSpeed?: number): number => {
    const world = new World({ capacity: 1, floor: null, ...(topSpeed ? { topSpeed } : {}) })
    const i = world.put(0, -height, 8)
    while (world.y[i]! < 0) world.step(STEP)
    return world.vy[i]!
  }
  expect(arrives(700)).toBeGreaterThan(arrives(250) * 1.2)
  expect(arrives(250, 900)).toBeCloseTo(900, -1)
  expect(arrives(700, 900)).toBeCloseTo(900, -1)
})

describe('capacity', () => {
  test('when no more grains fit it says so, and a free slot is reused', () => {
    const world = new World({ capacity: 2, floor: 300 })
    const a = world.put(0, 0, 5)
    world.put(50, 0, 5)
    expect(world.put(100, 0, 5)).toBe(-1)
    world.remove(a)
    expect(world.put(100, 0, 5)).toBe(a)
  })

  test('what falls below the bounds stops existing', () => {
    const world = new World({ capacity: 4, floor: null, bounds: { x0: -100, x1: 100, y1: 400 } })
    world.put(0, 0, 6)
    run(world, 3)
    expect(world.count).toBe(0)
  })
})

test('a grain put down asleep stays where it is until something touches it', () => {
  const world = new World({ capacity: 4, floor: 300 })
  const i = world.put(100, 100, 8, { asleep: true })
  for (let t = 0; t < 30; t++) world.step(1 / 60)
  expect(world.y[i]).toBe(100)
  expect(world.awake).toBe(0)
  world.put(102, 40, 8)
  for (let t = 0; t < 90; t++) world.step(1 / 60)
  expect(world.y[i]).toBeGreaterThan(200)
})

describe('calm', () => {
  /** A closed jar with more grain than it can hold, where they push each other endlessly. */
  const jar = (seed: number) => {
    const [w, h, wall] = [80, 120, 40]
    const r = seededRandom(seed)
    const world = new World({
      capacity: 86,
      floor: 400,
      seed,
      obstacles: [
        solid(
          [-wall, -wall, w + wall, -wall, w + wall, 0, -wall, 0],
          [-wall, 0, 0, 0, 0, h, -wall, h],
          [w, 0, w + wall, 0, w + wall, h, w, h],
          [-wall, h, w + wall, h, w + wall, h + wall, -wall, h + wall],
        ),
      ],
    })
    for (let k = 0; k < 86; k++) world.put(8 + r() * (w - 16), 8 + r() * (h - 16), 7.4 + r() * 1.3)
    return world
  }

  test('an overfull jar does not boil forever', () => {
    for (const seed of [1, 2, 3]) {
      const world = jar(seed)
      run(world, 9)
      expect(world.awake).toBe(0)
      expect(world.count).toBe(86)
    }
  })

  test('after the calm, a hand put in moves what it touches again', () => {
    const world = new World({ capacity: 10, floor: 300 })
    const a = world.put(0, 291, 8)
    const b = world.put(18, 291, 8)
    run(world, 9)
    expect(world.awake).toBe(0)
    world.stir(-4, 291, 10, 700, 0)
    for (let t = 0; t < 20; t++) world.step(STEP)
    expect(world.x[a]).toBeGreaterThan(3)
    expect(world.x[b]).toBeGreaterThan(20)
  })
})

describe('the ones that go their own way', () => {
  test('a free one does not feel the obstacles, but does feel the other grains and the floor', () => {
    const lid = solid([-100, 100, 100, 100, 100, 130, -100, 130])
    const world = new World({ capacity: 10, floor: 300, obstacles: [lid] })
    const i = world.put(0, 60, 7)
    world.free[i] = 1
    run(world, 3)
    expect(world.y[i]).toBeGreaterThan(290)
  })

  test('a reused slot does not inherit the freedom of the grain that left it', () => {
    const world = new World({ capacity: 1, floor: 300 })
    const i = world.put(0, 60, 7)
    world.free[i] = 1
    world.remove(i)
    expect(world.free[world.put(0, 60, 7)]).toBe(0)
  })

  test('set to pass through, the ones falling behind cross without colliding', () => {
    const crossing = (loose: boolean) => {
      const world = new World({ capacity: 2, floor: 900, gravity: 0, depth: 0 })
      world.passThrough = loose
      const a = world.put(0, 100, 8)
      const b = world.put(60, 100, 8)
      world.layer[a] = world.layer[b] = 1
      world.vx[a] = 300
      world.vx[b] = -300
      run(world, 0.4)
      return world.x[a]! - world.x[b]!
    }
    expect(crossing(true)).toBeGreaterThan(100)
    expect(crossing(false)).toBeLessThan(0)
  })

  test('pinning one leaves it where it is, even with nothing to rest on', () => {
    const world = new World({ capacity: 2, floor: 300 })
    const i = world.put(0, 60, 7)
    world.step(STEP)
    world.pin(i)
    const y = world.y[i]
    expect(world.awake).toBe(0)
    run(world, 1)
    expect(world.y[i]).toBe(y)
  })

  test('a pinned grain is not woken by another one, only by the hand', () => {
    const world = new World({ capacity: 2, floor: 300, depth: 0 })
    const i = world.put(0, 200, 7)
    world.pin(i)
    world.put(1, 60, 7)
    run(world, 2)
    expect(world.y[i]).toBe(200)
    world.stir(0, 200, 20, 300, 0)
    run(world, 2)
    expect(world.y[i]).toBeGreaterThan(280)
  })
})
