import { describe, expect, test } from 'vitest'
import { Lighting } from '../src/grain/lighting.ts'
import { World } from '../src/grain/world.ts'

/** Block of tightly packed grains, in columns 14 px apart from top to bottom. */
function block(columns: number, rows: number) {
  const world = new World({ capacity: columns * rows })
  const id: number[][] = []
  for (let f = 0; f < rows; f++) {
    id.push([])
    for (let c = 0; c < columns; c++) id[f]!.push(world.put(c * 14, f * 14, 7))
  }
  return { world, id }
}

describe('the lighting', () => {
  test('what is on top gets light and what is buried does not', () => {
    const { world, id } = block(20, 20)
    const lighting = new Lighting(world.capacity)
    lighting.measure(world)
    const top = lighting.light[id[0]![10]!]!
    const middle = lighting.light[id[8]![10]!]!
    const bottom = lighting.light[id[18]![10]!]!
    expect(top).toBeGreaterThan(0.95)
    expect(middle).toBeLessThan(top - 0.1)
    expect(bottom).toBeLessThanOrEqual(middle)
  })

  test('it tells the inside of the pile from its edge and from a loose grain', () => {
    const { world, id } = block(20, 20)
    const loose = new World({ capacity: 1 })
    const s = loose.put(0, 0, 7)
    const lighting = new Lighting(world.capacity)
    lighting.measure(world)
    expect(lighting.buried[id[10]![10]!]!).toBeGreaterThan(0.8)
    expect(lighting.buried[id[0]![0]!]!).toBeLessThan(0.3)
    lighting.measure(loose)
    expect(lighting.buried[s]!).toBe(0)
  })

  test('what is falling casts no shadow yet, and the light of what is in place does not change as it goes over', () => {
    const { world, id } = block(20, 20)
    const lighting = new Lighting(world.capacity + 1)
    lighting.measure(world)
    const before = [...lighting.light, ...lighting.buried]
    const larger = new World({ capacity: world.capacity + 1 })
    for (const f of id) for (const i of f) larger.put(world.x[i]!, world.y[i]!, 7)
    const falling = larger.put(133, -180, 7)
    larger.layer[falling] = 1
    for (const y of [-180, -91, -37, -12]) {
      larger.y[falling] = y
      const other = new Lighting(larger.capacity)
      other.measure(larger)
      const sum = (v: ArrayLike<number>) => Array.from(v).reduce((a, b) => a + b, 0)
      expect(sum(other.light) - other.light[falling]!).toBeCloseTo(sum(before.slice(0, world.capacity + 1)) - 1, 2)
    }
  })

  test('a loose grain appearing above or to the side does not change the reckoning of the others', () => {
    const { world, id } = block(20, 20)
    // Away from the grid lines, where rounding decides.
    for (const i of id.flat()) world.x[i] = world.x[i]! + 3.3
    for (const i of id.flat()) world.y[i] = world.y[i]! + 5.1
    const alone = new Lighting(world.capacity)
    alone.measure(world)
    const more = new World({ capacity: world.capacity + 1 })
    const same = id.flat().map((i) => more.put(world.x[i]!, world.y[i]!, 7))
    more.put(-223, -307, 7)
    const crowded = new Lighting(more.capacity)
    crowded.measure(more)
    const changes = id.flat().map((i, k) => Math.max(Math.abs(alone.light[i]! - crowded.light[same[k]!]!), Math.abs(alone.buried[i]! - crowded.buried[same[k]!]!)))
    // Only its own shadow, which opens out on the way down.
    expect(Math.max(...changes)).toBeLessThan(0.03)
  })

  test('it can change little by little, so that it does not flicker, and it ends up the same', () => {
    const { world, id } = block(20, 20)
    const direct = new Lighting(world.capacity)
    direct.measure(world)
    const lighting = new Lighting(world.capacity)
    const i = id[10]![10]!
    let before = lighting.light[i]!
    let jump = 0
    for (let k = 0; k < 60; k++) {
      lighting.measure(world, 1 / 60)
      jump = Math.max(jump, Math.abs(lighting.light[i]! - before))
      before = lighting.light[i]!
    }
    expect(jump).toBeLessThan(Math.abs(1 - direct.light[i]!) * 0.2)
    expect(lighting.light[i]!).toBeCloseTo(direct.light[i]!, 2)
    expect(lighting.buried[i]!).toBeCloseTo(direct.buried[i]!, 1)
  })

  test('without grains it does not fail', () => {
    const lighting = new Lighting(4)
    expect(() => lighting.measure(new World({ capacity: 4 }))).not.toThrow()
  })
})
