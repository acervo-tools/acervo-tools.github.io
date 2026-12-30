/**
 * Signed distance field. It says how far the nearest wall is and which way is out. Inside the solid it is
 * negative. It is only exact in a band around the edge, which is where collisions happen, and beyond it the
 * value is `band`.
 */
export interface Field {
  x: number
  y: number
  cell: number
  nx: number
  ny: number
  band: number
  d: Float32Array
}

export interface Sample {
  d: number
  nx: number
  ny: number
}

export function fieldOf(
  polygons: Float32Array[],
  box: { x: number; y: number; width: number; height: number; cell: number; band: number },
): Field {
  const { x: x0, y: y0, cell, band } = box
  const nx = Math.ceil(box.width / cell) + 1
  const ny = Math.ceil(box.height / cell) + 1
  const d = new Float32Array(nx * ny).fill(band * band)

  // Squared distance to each segment, only in the cells of its band.
  for (const p of polygons) {
    const n = p.length
    let ax = p[n - 2]!
    let ay = p[n - 1]!
    for (let i = 0; i < n; i += 2) {
      const bx = p[i]!
      const by = p[i + 1]!
      const ex = bx - ax
      const ey = by - ay
      const l2 = ex * ex + ey * ey || 1e-12
      const f0 = Math.max(0, Math.floor((Math.min(ay, by) - band - y0) / cell))
      const f1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by) + band - y0) / cell))
      const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - band - x0) / cell))
      const c1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + band - x0) / cell))
      for (let f = f0; f <= f1; f++) {
        const py = y0 + f * cell - ay
        const row = f * nx
        for (let c = c0; c <= c1; c++) {
          const px = x0 + c * cell - ax
          let t = (px * ex + py * ey) / l2
          t = t < 0 ? 0 : t > 1 ? 1 : t
          const qx = px - t * ex
          const qy = py - t * ey
          const q = qx * qx + qy * qy
          if (q < d[row + c]!) d[row + c] = q
        }
      }
      ax = bx
      ay = by
    }
  }

  // Sign, row by row, with the even-odd rule.
  const crossings: number[] = []
  for (let f = 0; f < ny; f++) {
    // A tiny offset keeps it from landing exactly on a vertex.
    const y = y0 + f * cell + 1e-4
    crossings.length = 0
    for (const p of polygons) {
      const n = p.length
      let ax = p[n - 2]!
      let ay = p[n - 1]!
      for (let i = 0; i < n; i += 2) {
        const bx = p[i]!
        const by = p[i + 1]!
        if (ay > y !== by > y) crossings.push(((bx - ax) * (y - ay)) / (by - ay) + ax)
        ax = bx
        ay = by
      }
    }
    crossings.sort((a, b) => a - b)
    const row = f * nx
    let j = 0
    for (let c = 0; c < nx; c++) {
      const x = x0 + c * cell
      while (j < crossings.length && crossings[j]! <= x) j++
      const r = Math.sqrt(d[row + c]!)
      d[row + c] = j % 2 === 1 ? -r : r
    }
  }
  return { x: x0, y: y0, cell, nx, ny, band, d }
}

const shared: Sample = { d: 0, nx: 0, ny: 0 }

/** Reads the field with bilinear interpolation. It reuses `out` so as not to create garbage. */
export function readField(field: Field, x: number, y: number, out: Sample = shared): Sample {
  const { nx, ny, cell, d } = field
  const gx = (x - field.x) / cell
  const gy = (y - field.y) / cell
  if (!(gx >= 0 && gy >= 0 && gx < nx - 1 && gy < ny - 1)) {
    out.d = field.band
    out.nx = 0
    out.ny = 0
    return out
  }
  const cx = gx | 0
  const cy = gy | 0
  const fx = gx - cx
  const fy = gy - cy
  const i = cy * nx + cx
  const a = d[i]!
  const b = d[i + 1]!
  const c = d[i + nx]!
  const e = d[i + nx + 1]!
  out.d = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy
  out.nx = ((b - a) * (1 - fy) + (e - c) * fy) / cell
  out.ny = ((c - a) * (1 - fx) + (e - b) * fx) / cell
  return out
}
