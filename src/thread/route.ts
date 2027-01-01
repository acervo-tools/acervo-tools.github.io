import { clamp } from '../base/numbers.ts'
import { HEBRA, hebraPoints } from '../lettering/hebra.ts'
import type { Point, Route } from './cord.ts'

/** Where the drawn part starts and ends. The rest goes from the letter to the pile. */
const FROM = { wide: -24, narrow: 2 }
const TO = { wide: 498, narrow: 486 }
/** The widest the word gets. Any larger and it would climb onto the piles. */
const MAX_WIDTH = 1160

export interface Measures {
  width: number
  /** Between what heights it fits, because what is further up is text. */
  ceiling?: number
  floor: number
  radius: number
  /** The x of the centre of each pile. */
  centres: readonly [number, number]
}

/** The point of a Bézier curve, from 0 to 1. */
export function onCurve([a, b, c, d]: readonly Point[], u: number): Point {
  const v = 1 - u
  const [p, q, r, s] = [v * v * v, 3 * u * v * v, 3 * u * u * v, u * u * u]
  return [p * a![0] + q * b![0] + r * c![0] + s * d![0], p * a![1] + q * b![1] + r * c![1] + s * d![1]]
}

const heading = ([ax, ay]: Point, [bx, by]: Point): Point => {
  const l = Math.hypot(bx - ax, by - ay) || 1
  return [(bx - ax) / l, (by - ay) / l]
}

/** A single thread from one pile to the other, which leaves yours, writes the word and carries on without a corner. */
export function layRoute({ width, ceiling = 0, floor, radius, centres }: Measures): Route {
  const room = floor - ceiling
  const [cx0, , cw] = HEBRA.box
  // On narrow screens the word goes above the piles, and on wide ones between the two.
  const narrow = width < 760
  const layout = narrow ? 'narrow' : 'wide'
  // How high a pile rises.
  const peak = radius * (narrow ? 11 : 14)
  // How high above the floor it is written. From there up it has to fit.
  const baseline = Math.max(peak * 1.4, room * (narrow ? 0.32 : 0.34))
  const scale = Math.min((room - baseline) / 262, (width * (narrow ? 0.86 : 0.6)) / cw, MAX_WIDTH / cw, (room * (narrow ? 0.56 : 0.66)) / 250)
  const left = (width - cw * scale) / 2
  const thickness = clamp(8.4 * scale, 4.6, 17)
  const step = clamp(thickness * 0.46, 2.4, 6)
  const word = hebraPoints(step / scale)
    .filter(([x]) => x >= FROM[layout] && x <= TO[layout])
    .map(([x, y]): Point => [left + (x - cx0) * scale, floor - baseline + y * scale])

  // It rises from your pile and enters the “h” with the heading the letter already has.
  const deep = floor - peak * 0.8
  const origin: Point = [centres[0], deep]
  const p = word[0]!
  const t = heading(p, word[2]!)
  const span = Math.hypot(p[0] - origin[0], p[1] - origin[1])
  const reach = span * (narrow ? 0.5 : 0.42)
  const climb: Point[] = [origin, [origin[0], origin[1] + (p[1] - origin[1]) * (narrow ? 0.45 : 0.6)], [p[0] - t[0] * reach, p[1] - t[1] * reach], p]
  const entry: Point[] = [origin]
  for (let k = 1; k < 800; k++) {
    const q = onCurve(climb, k / 800)
    const [x, y] = entry[entry.length - 1]!
    if (Math.hypot(q[0] - x, q[1] - y) >= step && Math.hypot(q[0] - p[0], q[1] - p[1]) > step * 0.6) entry.push(q)
  }

  // And it leaves the “a” the same way, without a sudden turn, whether it hangs or is taut.
  const f = word[word.length - 1]!
  const [tx, ty] = heading(word[word.length - 3]!, f)
  const a: Point = [centres[1], deep]
  const [dx, dy] = [a[0] - f[0], a[1] - f[1]]
  const length = Math.hypot(dx, dy)
  const height = floor - f[1]
  const ahead = (distance: number): Point => [f[0] + tx * distance, f[1] + ty * distance]
  const loop = Math.max(thickness * 2.6, height * (narrow ? 0.17 : 0.15))
  return {
    drawing: [...entry, ...word],
    tail: Math.max(24, Math.round((length * 1.1) / step)),
    step,
    thickness,
    floor,
    poses: {
      loose: [ahead(loop * 1.15), [f[0] + loop * 1.6, f[1] + height * 0.12], [f[0] + loop * 1.28, f[1] + height * 0.36]],
      taut: [ahead(length * (narrow ? 0.42 : 0.2)), [a[0] - dx * 0.42, a[1] - dy * 0.42], a],
    },
  }
}
