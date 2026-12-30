import { describe, expect, test } from 'vitest'
import { seededRandom } from '../src/base/random.ts'
import { World } from '../src/grain/world.ts'
import { Texts } from '../src/grain/texts.ts'

const STEP = 1 / 60
const FLOOR = 400
const alive = (world: World): number[] => Array.from({ length: world.limit }, (_, i) => i).filter((i) => world.alive[i])

describe('a text that shares its place with the grain', () => {
  test('counts as covered if the grain touches it, and a long grain sticks out further than its radius', () => {
    const t = new Texts([{ x: 100, y: 50, width: 200, height: 40 }])
    expect(t.covers(200, 70, 8)).toBe(true)
    expect(t.covers(88, 70, 8)).toBe(true)
    expect(t.covers(85, 70, 8)).toBe(false)
    expect(t.covers(200, 104, 8)).toBe(false)
  })

  test('the grain passes in front, but none stays at rest on top of it, and the ones below do not go away', () => {
    // A text 60 px above the floor, with a pile falling on it that would rise much higher.
    const texts = new Texts([{ x: 40, y: 250, width: 320, height: 90 }])
    const world = new World({ capacity: 400, floor: FLOOR, bounds: { x0: -200, x1: 600, y1: FLOOR + 60 } })
    const r = seededRandom(3)
    let passing = 0
    for (let t = 0; t < 1200; t++) {
      if (t < 260) world.vy[world.put(200 + (r() + r() - 1) * 40, -10, 7)] = 300
      world.step(STEP)
      texts.clear(world)
      passing = Math.max(passing, alive(world).filter((i) => texts.covers(world.x[i]!, world.y[i]!, world.r[i]!)).length)
    }
    expect(world.awake).toBe(0)
    expect(passing, 'they can be seen passing').toBeGreaterThan(5)
    expect(alive(world).filter((i) => texts.covers(world.x[i]!, world.y[i]!, world.r[i]!))).toEqual([])
    expect(alive(world).length).toBeGreaterThan(40)
  })
})
