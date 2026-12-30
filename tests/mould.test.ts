import { describe, expect, test } from 'vitest'
import { seededRandom } from '../src/base/random.ts'
import { Mould, tube } from '../src/grain/mould.ts'
import { World } from '../src/grain/world.ts'
import { compose, outlinesOf } from '../src/lettering/word.ts'
import { toPolygons, translate } from '../src/lettering/path.ts'

const frame = new Mould([Float32Array.from([100, 100, 300, 100, 300, 260, 100, 260])])
const letter = () => new Mould(toPolygons(translate(outlinesOf(compose('l', 60, 200)), 40, 300), 0.2))

describe('a mould', () => {
  test('says how far it is to the edge, positive inside and negative outside', () => {
    expect(frame.inside(200, 180)).toBeGreaterThan(30)
    expect(frame.inside(110, 180)).toBeCloseTo(10, 0)
    expect(frame.inside(92, 180)).toBeCloseTo(-8, 0)
    expect(frame.inside(-5000, 180)).toBeLessThan(-30)
  })

  test('grains stay inside, because the edge pushes inwards', () => {
    const s = { d: 0, nx: 0, ny: 0 }
    frame.read(104, 180, s)
    expect(s.d).toBeCloseTo(4, 0)
    expect(s.nx).toBeCloseTo(1, 1)
    frame.read(200, 256, s)
    expect(s.d).toBeCloseTo(4, 0)
    expect(s.ny).toBeCloseTo(-1, 1)
  })

  test('measures the true shape, with an «l» that rises higher than the «a» and fits whole', () => {
    const mould = letter()
    // An «a» would be 200 tall, with its top at y = 300, and the «l» rises above that.
    expect(mould.ceiling).toBeLessThan(290)
    expect(mould.floor).toBeCloseTo(500, 0)
    expect(mould.inside(70, mould.ceiling + 12)).toBeGreaterThan(5)
  })
})

test('a hollow has shape above and below it, like the counter of the «o», unlike what is outside or on top', () => {
  const word = compose('o', 200, 200)
  const o = new Mould(toPolygons(translate(outlinesOf(word), 40, 100), 0.2))
  const [cx, cy] = [(o.x0 + o.x1) / 2, (o.ceiling + o.floor) / 2]
  expect(o.inside(cx, cy)).toBeLessThan(0)
  expect(o.isHollow(cx, cy)).toBe(true)
  expect(o.isHollow(cx, o.ceiling - 10)).toBe(false)
  expect(o.isHollow(cx, o.floor + 10)).toBe(false)
  expect(o.isHollow(o.x0 - 10, cy)).toBe(false)
})

describe('the spots of a mould', () => {
  const r = 7
  const spots = frame.spots(r, seededRandom(3))

  test('they are all inside and fill the room without piling up', () => {
    for (const s of spots) expect(frame.inside(s.x, s.y)).toBeGreaterThan(0)
    const fitting = (200 * 160) / (Math.PI * r * r)
    expect(spots.length).toBeGreaterThan(fitting * 0.62)
    expect(spots.length).toBeLessThan(fitting)
  })

  test('they go from the bottom up and none comes before what holds it up', () => {
    const bottom = spots.slice(0, 30).reduce((a, s) => a + s.y, 0) / 30
    const top = spots.slice(-30).reduce((a, s) => a + s.y, 0) / 30
    expect(bottom).toBeGreaterThan(top + 80)
  })

  test('none is below the floor, where nothing can get to', () => {
    for (const s of frame.spots(r, seededRandom(3), 250)) expect(s.y).toBeLessThanOrEqual(250 - r)
  })
})

describe('the gaps of a mould', () => {
  const r = 7
  /** Tightly packed, in staggered rows. */
  const full = (missing: (x: number, y: number) => boolean) => {
    const world = new World({ capacity: 900 })
    for (let row = 0; row < 14; row++) {
      for (let k = 0; k < 15; k++) {
        const [x, y] = [100 + r * (row % 2 ? 1.9 : 0.9) + k * r * 1.94, 260 - r - row * r * 1.7]
        if (x < 298 && y > 100 && !missing(x, y)) world.put(x, y, r)
      }
    }
    return world
  }

  test('when full it has none', () => {
    expect(frame.gaps(full(() => false), r)).toEqual([])
  })

  test('it points out the gap and nothing else, and filling those spots covers it', () => {
    const hole = (x: number, y: number) => Math.hypot(x - 200, y - 180) < r * 4
    const world = full(hole)
    const gaps = frame.gaps(world, r)
    expect(gaps.length).toBeGreaterThan(4)
    for (const c of gaps) expect(Math.hypot(c.x - 200, c.y - 180)).toBeLessThan(r * 4.5)
    for (const c of gaps) world.put(c.x, c.y, r)
    expect(frame.gaps(world, r)).toEqual([])
  })

  test('a bean covers only what its drawing takes up, and along its sides the background still shows', () => {
    const withOne = (elongation: number) => {
      const world = full((x, y) => Math.hypot(x - 200, y - 180) < r * 1.7)
      world.elongation[world.put(200, 180, r * 1.7)] = elongation
      return frame.gaps(world, r)
    }
    expect(withOne(0)).toEqual([])
    const gaps = withOne(1)
    expect(gaps.length).toBeGreaterThan(0)
    for (const c of gaps) expect(Math.abs(c.y - 180)).toBeGreaterThan(Math.abs(c.x - 200))
  })

  test('what is passing behind or on its way out covers nothing', () => {
    const world = full(() => false)
    world.layer.fill(2)
    expect(frame.gaps(world, r).length).toBeGreaterThan(80)
  })
})

test('a tube measures what it says and has round ends', () => {
  const bar = new Mould(tube(100, 50, 400, 60))
  expect(bar.ceiling).toBeCloseTo(50, 0)
  expect(bar.floor).toBeCloseTo(110, 0)
  expect(bar.inside(300, 80), 'halfway up').toBeCloseTo(30, 0)
  for (const x of [102, 498]) {
    expect(bar.inside(x, 80), 'it reaches the tips').toBeGreaterThan(0)
    for (const y of [54, 106]) expect(bar.inside(x, y), 'and without corners').toBeLessThan(0)
  }
})
