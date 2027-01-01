import { describe, expect, test } from 'vitest'
import { layRoute } from '../src/thread/route.ts'
import { MEASURES } from './measures.ts'

const heading = ([ax, ay]: readonly number[], [bx, by]: readonly number[]): number => Math.atan2(by! - ay!, bx! - ax!)
/** How much it turns between two headings, in degrees. */
const spin = (a: number, b: number): number => Math.abs((((b - a) * 180) / Math.PI + 540) % 360 - 180)

describe.each(Object.entries(MEASURES))('the thread, %s', (_, measures) => {
  const { drawing, poses, step, thickness } = layRoute(measures)
  const { width, floor, radius } = measures
  const centres: readonly number[] = measures.centres
  const peak = radius * (width < 760 ? 11 : 14)

  test("comes out of your pile and reaches the other person's", () => {
    const [x, y] = drawing[0]!
    expect(x).toBeCloseTo(centres[0]!, 0)
    expect(floor - y, 'from inside the grain').toBeLessThan(peak)
    const [endX, endY] = poses.taut[2]
    expect(endX).toBeCloseTo(centres[1]!, 0)
    expect(floor - endY).toBeLessThan(peak)
  })

  test('is all one piece, with no jump between one point and the next', () => {
    const jumps = drawing.slice(1).map(([x, y], i) => Math.hypot(x - drawing[i]![0], y - drawing[i]![1]))
    expect(Math.max(...jumps)).toBeLessThan(step * 2)
    expect(Math.min(...jumps)).toBeGreaterThan(step * 0.3)
  })

  test('does not have a single corner, not even where it enters the “h” or where it leaves the “a”', () => {
    for (const pose of Object.values(poses)) {
      const points = [...drawing, pose[0]]
      // Two headings as far apart as the thread is thick. A real thread cannot turn round in that space.
      const stride = Math.max(1, Math.round(thickness / step))
      const headings = points.slice(stride).map((p, i) => heading(points[i]!, p))
      const turns = headings.slice(stride).map((r, i) => spin(headings[i]!, r))
      expect(Math.max(...turns)).toBeLessThan(75)
    }
  })

  test('fits whole in its place, and the loose tip does not brush the other pile', () => {
    for (const [x, y] of drawing) {
      expect(x).toBeGreaterThan(0)
      expect(x).toBeLessThan(width)
      expect(y - thickness / 2, 'at the top').toBeGreaterThan(0)
      expect(y).toBeLessThan(floor)
    }
    const [px, py] = poses.loose[2]
    const toPile = Math.hypot(px - centres[1]!, (py - (floor - peak)) * (py < floor - peak ? 1 : 0))
    expect(toPile).toBeGreaterThan(thickness * 2)
  })
})
