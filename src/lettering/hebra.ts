/**
 * The word hebra, written with a single thread without lifting the hand, as in a handwriting notebook. It is
 * defined by knots, each with its point, its heading and its tension on either side. Between one knot and the
 * next the thread finds its own way.
 *
 * The units are such that the x-height measures 100. The baseline is y = 0 and y grows upwards while writing.
 * It is flipped on the way out.
 */
type Knot = readonly [x: number, y: number, heading: number, tensionIn: number, tensionOut: number]

const KNOTS: readonly Knot[] = [
  // h
  [-60, 0, 0, 0, 40],
  [6, 14, 34, 24, 40],
  [64, 150, 74, 60, 44],
  [44, 236, 176, 26, 20],
  [21, 186, 268, 26, 60],
  [16, 12, 270, 70, 6],
  [26, 1, 0, 6, 6],
  [36, 12, 88, 6, 36],
  [67, 99, 0, 24, 22],
  [93, 58, 270, 26, 22],
  [93, 26, 270, 14, 16],
  [115, 1, 8, 14, 22],
  // e
  [170, 52, 40, 34, 20],
  [186, 82, 100, 14, 12],
  [164, 100, 184, 13, 18],
  [138, 50, 270, 30, 30],
  [174, 0, 2, 22, 34],
  // b
  [250, 150, 76, 80, 46],
  [230, 236, 176, 26, 20],
  [208, 186, 268, 26, 60],
  [208, 38, 270, 60, 24],
  [238, 0, 0, 18, 22],
  [271, 48, 92, 26, 26],
  [248, 97, 180, 13, 8],
  [234, 84, 270, 7, 12],
  [264, 76, 12, 16, 22],
  // r
  [319, 109, 90, 22, 6],
  [308, 120, 180, 6, 6],
  [297, 109, 270, 6, 11],
  [335, 92, 0, 20, 12],
  [354, 66, 268, 18, 20],
  [354, 26, 270, 16, 16],
  [376, 1, 8, 14, 26],
  // a
  [444, 78, 58, 44, 16],
  [418, 100, 180, 22, 22],
  [384, 48, 270, 30, 28],
  [414, 0, 0, 20, 24],
  [448, 60, 88, 34, 12],
  [448, 90, 90, 10, 6],
  [459, 101, 0, 6, 6],
  [470, 90, 270, 6, 22],
  [470, 26, 270, 26, 16],
  [492, 1, 8, 14, 26],
  [556, 0, 0, 30, 0],
]

export const HEBRA = { box: [-70, -250, 628, 270] as const, xHeight: 100 }

export function hebraPath(): string {
  const p = KNOTS.map(([x, y, heading, tensionIn, tensionOut]) => {
    const a = (heading * Math.PI) / 180
    return { x, y: -y, cx: Math.cos(a), cy: -Math.sin(a), tensionIn, tensionOut }
  })
  const n = (v: number) => +v.toFixed(1)
  let d = `M${n(p[0]!.x)} ${n(p[0]!.y)}`
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!
    const b = p[i]!
    d += `C${n(a.x + a.cx * a.tensionOut)} ${n(a.y + a.cy * a.tensionOut)} ${n(b.x - b.cx * b.tensionIn)} ${n(b.y - b.cy * b.tensionIn)} ${n(b.x)} ${n(b.y)}`
  }
  return d
}

/** The same thread as evenly spaced points, which is the cord it is written with. */
export function hebraPoints(spacing: number): Array<[number, number]> {
  const fine: Array<[number, number]> = []
  const p = KNOTS.map(([x, y, heading, tensionIn, tensionOut]) => {
    const a = (heading * Math.PI) / 180
    return { x, y: -y, cx: Math.cos(a), cy: -Math.sin(a), tensionIn, tensionOut }
  })
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!
    const b = p[i]!
    const [x1, y1] = [a.x + a.cx * a.tensionOut, a.y + a.cy * a.tensionOut]
    const [x2, y2] = [b.x - b.cx * b.tensionIn, b.y - b.cy * b.tensionIn]
    for (let k = i === 1 ? 0 : 1; k <= 40; k++) {
      const t = k / 40
      const u = 1 - t
      fine.push([
        u * u * u * a.x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * b.x,
        u * u * u * a.y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * b.y,
      ])
    }
  }
  const out: Array<[number, number]> = [fine[0]!]
  let remainder = spacing
  for (let i = 1; i < fine.length; i++) {
    let [x0, y0] = fine[i - 1]!
    const [x1, y1] = fine[i]!
    let segment = Math.hypot(x1 - x0, y1 - y0)
    while (segment >= remainder) {
      const f = remainder / segment
      x0 += (x1 - x0) * f
      y0 += (y1 - y0) * f
      out.push([x0, y0])
      segment -= remainder
      remainder = spacing
    }
    remainder -= segment
  }
  return out
}
