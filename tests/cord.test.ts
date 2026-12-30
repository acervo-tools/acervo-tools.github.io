import { describe, expect, test } from 'vitest'
import { Cord } from '../src/thread/cord.ts'
import { layRoute, type Measures } from '../src/thread/route.ts'
import { MEASURES } from './measures.ts'

const LAPTOP: Measures = MEASURES['on a laptop']
const NARROWER: Measures = { ...LAPTOP, width: 1200, centres: [200, 1000] }

const newCord = (measures = LAPTOP): Cord => new Cord(layRoute(measures))
const run = (c: Cord, seconds: number): void => {
  for (let t = 0; t < seconds; t += 1 / 60) c.step(1 / 60)
}
const whole = (measures = LAPTOP, tied = false): Cord => {
  const c = newCord(measures)
  c.target = 1
  c.tie(tied)
  run(c, 6)
  return c
}
/** How far the tip is from the other pile. */
const missing = (c: Cord, measures = LAPTOP): number => {
  const [x, y] = layRoute(measures).poses.taut[2]
  return Math.hypot(c.x[c.n - 1]! - x, c.y[c.n - 1]! - y)
}
/** The radius of the tightest bend in what is painted, counted in thread thicknesses. */
const tightest = (c: Cord, thickness: number): number => {
  const [x, y] = c.smoothed
  let least = Infinity
  for (let i = 2; i < c.n - 2; i++) {
    if (c.cutAt >= i - 2 && c.cutAt < i + 2) continue
    const [ax, ay, bx, by, dx, dy] = [x[i - 2]!, y[i - 2]!, x[i]!, y[i]!, x[i + 2]!, y[i + 2]!]
    const twiceArea = Math.abs((bx - ax) * (dy - ay) - (dx - ax) * (by - ay))
    if (twiceArea < 1e-6) continue
    least = Math.min(least, (Math.hypot(bx - ax, by - ay) * Math.hypot(dx - bx, dy - by) * Math.hypot(dx - ax, dy - ay)) / (2 * twiceArea))
  }
  return least / thickness
}
/** Which points are still where the drawing put them. */
const inPlace = (c: Cord): boolean[] => c.drawing.map(([x, y], i) => Math.hypot(c.x[i]! - x, c.y[i]! - y) < 1)

describe('the cord', () => {
  test('comes out as far as it is asked to, and goes back if it is asked for less', () => {
    const c = newCord()
    expect(c.out).toBe(0)
    for (const to of [0.4, 0.9, 0.2, 1, 0]) {
      c.target = to
      run(c, 2)
      expect(c.out).toBe(to)
    }
  })

  test('however fast it is taken along, the tip does not jump', () => {
    const c = newCord()
    c.target = 1
    for (let k = 0; k < 90; k++) {
      const before = c.out
      c.step(1 / 60)
      expect(c.out - before).toBeLessThan(0.022)
    }
    expect(c.out).toBeGreaterThan(0.99)
  })

  test('with nobody on the other side, the tip hangs and does not get there. Tied it does, and only then can anything go across', () => {
    const c = whole()
    expect(inPlace(c)).not.toContain(false)
    expect(missing(c)).toBeGreaterThan(40)
    expect(c.ready).toBe(false)
    c.tie(true)
    run(c, 3)
    expect(missing(c)).toBeLessThan(2)
    expect(c.ready).toBe(true)
    c.target = 0.5
    run(c, 1)
    expect(c.ready, 'not while half out').toBe(false)
  })

  test.each(Object.entries(MEASURES))('it never bends tighter than its own thickness, %s', (_, measures) => {
    const thickness = layRoute(measures).thickness
    expect(tightest(whole(measures), thickness), 'loose').toBeGreaterThan(1)
    expect(tightest(whole(measures, true), thickness), 'tied').toBeGreaterThan(1)
  })

  test('when cut it comes undone from the cut, the last letter first and your end last', () => {
    const c = whole(LAPTOP, true)
    c.cut()
    expect(c.ready).toBe(false)
    run(c, 0.45)
    const placed = inPlace(c)
    const stitched = placed.indexOf(false)
    expect(stitched, 'your side has not moved').toBeGreaterThan(c.word * 0.5)
    expect(stitched, 'the cut end has').toBeLessThan(c.word * 0.95)
    expect(placed.slice(stitched + 20), 'and everything behind it').not.toContain(true)
  })

  test.each(Object.entries(MEASURES))('once cut, all of it falls until it is out of sight, without stretching or folding, %s', (_, measures) => {
    const { thickness, step, floor } = layRoute(measures)
    const c = whole(measures, true)
    c.cut()
    for (let k = 0; k < 60; k++) {
      c.step(1 / 60)
      expect(tightest(c, thickness), `after ${k + 1} steps`).toBeGreaterThan(0.45)
      for (let i = 1; i < c.word; i++) expect(Math.hypot(c.x[i]! - c.x[i - 1]!, c.y[i]! - c.y[i - 1]!)).toBeLessThan(step * 2)
    }
    expect(c.gone).toBe(false)
    run(c, 2)
    expect(c.gone).toBe(true)
    expect(Math.min(...c.y)).toBeGreaterThan(floor)
  })

  test('after a cut another one comes out from the beginning', () => {
    const c = whole(LAPTOP, true)
    c.cut()
    run(c, 4)
    c.remake()
    expect(c.cutAt).toBe(-1)
    expect(c.out).toBe(0)
    run(c, 3)
    expect(inPlace(c)).not.toContain(false)
    expect(c.ready).toBe(true)
  })

  test('remade at another size, it goes on as it was, be it half out, tied or cut', () => {
    const remade = (before: Cord): Cord => {
      const c = newCord(NARROWER)
      c.resume(before)
      return c
    }
    const before = newCord()
    before.target = 0.6
    run(before, 2)
    expect(remade(before).out).toBe(0.6)
    before.target = 1
    before.tie(true)
    run(before, 3)
    const tied = remade(before)
    expect(missing(tied, NARROWER), 'without replaying the way there').toBeLessThan(2)
    expect(tied.ready).toBe(true)
    before.cut()
    expect(remade(before).gone, 'it does not fall again').toBe(true)
  })

  test('it ends up still, in every state', () => {
    const c = newCord()
    for (const change of [() => (c.target = 0.5), () => (c.target = 1), () => c.tie(true), () => c.cut(), () => c.remake()]) {
      change()
      expect(c.still).toBe(false)
      run(c, 8)
      expect(c.still).toBe(true)
    }
  })

  test('for those who would rather not see motion, it is done at once', () => {
    const c = newCord()
    c.target = 1
    c.tie(true)
    c.finish()
    expect(c.ready).toBe(true)
    expect(inPlace(c)).not.toContain(false)
  })
})
