/**
 * A path is a list of closed outlines. From it, without going through the browser, come the `d` of an SVG and
 * the polygons used to work out the distance field that says where the grain fits.
 */
export type Command =
  | readonly ['M', number, number]
  | readonly ['L', number, number]
  | readonly ['C', number, number, number, number, number, number]

export type Outline = Command[]

/** A pen that writes an outline with straight lines and superellipse quarters. */
export class Pen {
  readonly commands: Command[] = []
  private x = 0
  private y = 0

  moveTo(x: number, y: number): this {
    this.commands.push(['M', x, y])
    this.x = x
    this.y = y
    return this
  }

  lineTo(x: number, y: number): this {
    if (Math.abs(x - this.x) < 1e-6 && Math.abs(y - this.y) < 1e-6) return this
    this.commands.push(['L', x, y])
    this.x = x
    this.y = y
    return this
  }

  curveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
    this.commands.push(['C', x1, y1, x2, y2, x, y])
    this.x = x
    this.y = y
    return this
  }

  /** A quarter that leaves vertically and arrives horizontally. */
  verticalToHorizontal(x: number, y: number, k: number): this {
    return this.curveTo(this.x, this.y + (y - this.y) * k, x - (x - this.x) * k, y, x, y)
  }

  /** A quarter that leaves horizontally and arrives vertically. */
  horizontalToVertical(x: number, y: number, k: number): this {
    return this.curveTo(this.x + (x - this.x) * k, this.y, x, y - (y - this.y) * k, x, y)
  }
}

const endOf = (o: Command): [number, number] =>
  o[0] === 'C' ? [o[5], o[6]] : [o[1], o[2]]

/** Softens the corners between two straight lines. Curves are left alone. */
export function roundCorners(outline: Outline, radius: number): Outline {
  const points = outline.map(endOf)
  const n = outline.length
  const isStraight = (i: number) => {
    const j = (i + n) % n
    // Command 0 is the starting point, and the closing of the outline is a straight line.
    return j === 0 || outline[j]![0] === 'L'
  }
  const out: Outline = []
  const cuts: Array<{ before: [number, number]; after: [number, number]; v: [number, number] } | null> = []
  for (let i = 0; i < n; i++) {
    const v = points[i]!
    const a = points[(i - 1 + n) % n]!
    const b = points[(i + 1) % n]!
    if (!isStraight(i) || !isStraight(i + 1)) {
      cuts.push(null)
      continue
    }
    const la = Math.hypot(a[0] - v[0], a[1] - v[1])
    const lb = Math.hypot(b[0] - v[0], b[1] - v[1])
    if (la < 1e-6 || lb < 1e-6) {
      cuts.push(null)
      continue
    }
    const ua = [(a[0] - v[0]) / la, (a[1] - v[1]) / la] as const
    const ub = [(b[0] - v[0]) / lb, (b[1] - v[1]) / lb] as const
    if (ua[0] * ub[0] + ua[1] * ub[1] < -0.999) {
      cuts.push(null)
      continue
    }
    const r = Math.min(radius, la / 2, lb / 2)
    cuts.push({
      v,
      before: [v[0] + ua[0] * r, v[1] + ua[1] * r],
      after: [v[0] + ub[0] * r, v[1] + ub[1] * r],
    })
  }
  const K = 0.5523
  const corner = (c: NonNullable<(typeof cuts)[number]>): Command => [
    'C',
    c.before[0] + (c.v[0] - c.before[0]) * K,
    c.before[1] + (c.v[1] - c.before[1]) * K,
    c.after[0] + (c.v[0] - c.after[0]) * K,
    c.after[1] + (c.v[1] - c.after[1]) * K,
    c.after[0],
    c.after[1],
  ]
  const c0 = cuts[0]
  out.push(['M', ...(c0 ? c0.after : points[0]!)])
  for (let i = 1; i < n; i++) {
    const o = outline[i]!
    const c = cuts[i]
    if (o[0] === 'C') out.push(o)
    else if (c) out.push(['L', ...c.before])
    else out.push(o)
    if (c) out.push(corner(c))
  }
  if (c0) {
    out.push(['L', ...c0.before])
    out.push(corner(c0))
  }
  return out
}

export function translate(outlines: Outline[], dx: number, dy: number): Outline[] {
  return outlines.map((c) =>
    c.map((o): Command =>
      o[0] === 'C'
        ? ['C', o[1] + dx, o[2] + dy, o[3] + dx, o[4] + dy, o[5] + dx, o[6] + dy]
        : [o[0], o[1] + dx, o[2] + dy],
    ),
  )
}

export function toSvg(outlines: Outline[], decimals = 1): string {
  const f = 10 ** decimals
  const n = (v: number) => String(Math.round(v * f) / f)
  return outlines
    .map((c) => c.map((o) => o[0] + o.slice(1).map((v) => n(v as number)).join(' ')).join('') + 'Z')
    .join('')
}

/** Flattens the curves. Each polygon is [x0, y0, x1, y1, …], without repeating the closing point. */
export function toPolygons(outlines: Outline[], tolerance: number): Float32Array[] {
  return outlines.map((outline) => {
    const p: number[] = []
    let x = 0
    let y = 0
    for (const o of outline) {
      if (o[0] === 'C') {
        const [, x1, y1, x2, y2, x3, y3] = o
        const deviation = Math.max(
          Math.hypot(x - 2 * x1 + x2, y - 2 * y1 + y2),
          Math.hypot(x1 - 2 * x2 + x3, y1 - 2 * y2 + y3),
        )
        const steps = Math.max(2, Math.ceil(Math.sqrt((0.75 * deviation) / tolerance)))
        for (let i = 1; i <= steps; i++) {
          const t = i / steps
          const s = 1 - t
          const a = s * s * s
          const b = 3 * s * s * t
          const c = 3 * s * t * t
          const d = t * t * t
          p.push(a * x + b * x1 + c * x2 + d * x3, a * y + b * y1 + c * y2 + d * y3)
        }
        x = x3
        y = y3
      } else {
        p.push(o[1], o[2])
        x = o[1]
        y = o[2]
      }
    }
    const m = p.length
    if (m >= 4 && Math.hypot(p[0]! - p[m - 2]!, p[1]! - p[m - 1]!) < 1e-6) p.length = m - 2
    return Float32Array.from(p)
  })
}
