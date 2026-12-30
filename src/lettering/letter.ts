import { Pen, roundCorners, type Outline } from './path.ts'

/**
 * The letters of Acervo. The drawing is a mould, so there is nothing here but outlines, and the grain is what
 * fills them. When they are made taller only the straight stretches grow, so the stroke does not get thicker
 * and the curves are not distorted.
 */
export type Character = 'a' | 'c' | 'e' | 'r' | 'v' | 'o' | 'l' | 't'

export interface Letter {
  character: Character
  width: number
  /** First the profile and then the counters. Filled with the even-odd rule. */
  outlines: Outline[]
}

/** Optical corrections, all of them relative to the module W and the thickness T. */
const OPTICAL = {
  /** Horizontals look thicker than verticals, so they are thinned. */
  horizontal: 0.83,
  crossbar: 0.6,
  bowl: 0.7,
  /** Curves look too short to the eye, so they overshoot the line a little. */
  overshoot: 0.016,
  /** Tension of the curves. At 0.55 they are round, and above that they turn squarer. */
  tension: 0.79,
  counterTension: 0.7,
  /** Vertical radius of the shoulders, in modules. */
  shoulder: 0.475,
  /** How much the sharp edges are softened. */
  edge: 0.15,
}

export function widthOf(char: Character, W: number, T: number): number {
  switch (char) {
    case 'a':
      return W * 0.98
    case 'c':
      return W * 0.95
    case 'e':
      return W * 0.98
    case 'r':
      return W * 0.83
    case 'v':
      return W * 1.16
    case 'o':
      return W
    case 'l':
      return T
    case 't':
      return W * 0.4 + T * 1.02
  }
}

/** Space on each side of a letter, relative to the module. */
const SIDES: Record<Character, readonly [number, number]> = {
  a: [0.036, 0.046],
  c: [0.034, 0.026],
  e: [0.034, 0.03],
  r: [0.046, 0.03],
  v: [0.016, 0.018],
  o: [0.034, 0.034],
  l: [0.046, 0.046],
  t: [0.02, 0.02],
}

const PAIRS: Partial<Record<string, number>> = {
  vo: -0.008,
  tr: 0.012,
  et: 0.004,
}

export function spacing(a: Character, b: Character): number {
  return SIDES[a][1] + SIDES[b][0] + (PAIRS[a + b] ?? 0)
}

export function letter(char: Character, W: number, height: number, T: number): Letter {
  const width = widthOf(char, W, T)
  const H = height
  const th = T * OPTICAL.horizontal
  const o = W * OPTICAL.overshoot
  const k = OPTICAL.tension
  const ki = OPTICAL.counterTension
  const rc = T * OPTICAL.edge
  // Vertical reach of the arcs. If the letter is very short, they are squeezed.
  const squeeze = Math.min(1, H / (W * 1.36))
  const R = W * OPTICAL.shoulder * squeeze
  const Ri = Math.max(R - th, W * 0.1)
  const w = width
  const m = w / 2
  const draw = (p: Pen) => roundCorners(p.commands, rc)

  switch (char) {
    case 'o': {
      const profile = draw(
        new Pen()
          .moveTo(0, R)
          .verticalToHorizontal(m, -o, k)
          .horizontalToVertical(w, R, k)
          .lineTo(w, H - R)
          .verticalToHorizontal(m, H + o, k)
          .horizontalToVertical(0, H - R, k),
      )
      const counter = draw(
        new Pen()
          .moveTo(T, th + Ri)
          .verticalToHorizontal(m, th, ki)
          .horizontalToVertical(w - T, th + Ri, ki)
          .lineTo(w - T, H - th - Ri)
          .verticalToHorizontal(m, H - th, ki)
          .horizontalToVertical(T, H - th - Ri, ki),
      )
      return { character: char, width, outlines: [profile, counter] }
    }

    case 'c': {
      const S = H - 2 * R
      const upper = R + S * 0.14
      const lower = R + S * 0.6
      const profile = draw(
        new Pen()
          .moveTo(0, R)
          .verticalToHorizontal(m, -o, k)
          .horizontalToVertical(w, R, k)
          .lineTo(w, upper)
          .lineTo(w - T, upper)
          .lineTo(w - T, th + Ri)
          .verticalToHorizontal(m, th, ki)
          .horizontalToVertical(T, th + Ri, ki)
          .lineTo(T, H - th - Ri)
          .verticalToHorizontal(m, H - th, ki)
          .horizontalToVertical(w - T, H - th - Ri, ki)
          .lineTo(w - T, lower)
          .lineTo(w, lower)
          .lineTo(w, H - R)
          .verticalToHorizontal(m, H + o, k)
          .horizontalToVertical(0, H - R, k),
      )
      return { character: char, width, outlines: [profile] }
    }

    case 'e': {
      const tb = T * OPTICAL.crossbar
      const rb = T * 0.14
      // Lower lip, further down than the one on the c so that the letter opens up.
      const Rl = W * 0.4 * squeeze
      const S = Math.max(0, H - 2 * R - rb - tb)
      const eye = R + S * 0.44 + rb
      const bar = eye + tb
      const lip = H - Rl - rc
      const profile = draw(
        new Pen()
          .moveTo(0, R)
          .verticalToHorizontal(m, -o, k)
          .horizontalToVertical(w, R, k)
          .lineTo(w, bar)
          .lineTo(T, bar)
          .lineTo(T, H - th - Ri)
          .verticalToHorizontal(m, H - th, ki)
          .horizontalToVertical(w - T, lip + 2 * rc, ki)
          .lineTo(w - T, lip)
          .lineTo(w, lip)
          .lineTo(w, H - Rl)
          .verticalToHorizontal(m, H + o, k)
          .horizontalToVertical(0, H - R, k),
      )
      const counter = draw(
        new Pen()
          .moveTo(T, th + Ri)
          .verticalToHorizontal(m, th, ki)
          .horizontalToVertical(w - T, th + Ri, ki)
          .lineTo(w - T, eye - rb)
          .verticalToHorizontal(w - T - rb, eye, k)
          .lineTo(T + rb, eye)
          .horizontalToVertical(T, eye - rb, k),
      )
      return { character: char, width, outlines: [profile, counter] }
    }

    case 'a': {
      const tb = T * OPTICAL.bowl
      // Upper hook, kept short so that the mouth stays open.
      const Rg = W * 0.37 * squeeze
      const hook = Rg + rc
      const Rp = W * 0.3 * squeeze
      const Rpi = Math.max(Rp - tb, T * 0.2)
      const S = Math.max(0, H - 2 * R - Rp)
      const bowl = R + S * 0.4
      const profile = draw(
        new Pen()
          .moveTo(0, hook)
          .lineTo(0, Rg)
          .verticalToHorizontal(m, -o, k)
          .horizontalToVertical(w, R, k)
          // With the flat stem next to it, the bowl does not overshoot at the bottom, because it would look crooked.
          .lineTo(w, H)
          .lineTo(m, H)
          .horizontalToVertical(0, H - R, k)
          .lineTo(0, bowl + Rp)
          .verticalToHorizontal(m, bowl, k)
          .lineTo(w - T, bowl)
          .lineTo(w - T, th + Ri)
          .verticalToHorizontal(m, th, ki)
          .horizontalToVertical(T * 0.96, hook - 2 * rc, ki)
          .lineTo(T * 0.96, hook),
      )
      const counter = draw(
        new Pen()
          .moveTo(T, bowl + tb + Rpi)
          .verticalToHorizontal(m, bowl + tb, ki)
          .lineTo(w - T, bowl + tb)
          .lineTo(w - T, H - th)
          .lineTo(m, H - th)
          .horizontalToVertical(T, H - th - Ri, ki),
      )
      return { character: char, width, outlines: [profile, counter] }
    }

    case 'r': {
      const S = Math.max(0, H - R)
      const arm = R + S * 0.1
      const Ra = Math.min(R, w - T * 0.9)
      const profile = draw(
        new Pen()
          .moveTo(0, 0)
          .lineTo(w - Ra * 0.92, 0)
          .horizontalToVertical(w, R, k)
          .lineTo(w, arm)
          .lineTo(w - T * 0.95, arm)
          .lineTo(w - T * 0.95, th + Ri * 0.86)
          .verticalToHorizontal(T + (w - 1.95 * T) * 0.54, th, ki)
          .horizontalToVertical(T, th + Ri * 1.1, ki)
          .lineTo(T, H)
          .lineTo(0, H),
      )
      return { character: char, width, outlines: [profile] }
    }

    case 'v': {
      // The stems get thinner towards the apex and the bottom is flat.
      const Td = T * 1.07
      const apex = T * 1.16
      const innerApex = H * 0.79
      const tip = T * 0.08
      const profile = draw(
        new Pen()
          .moveTo(0, 0)
          .lineTo(Td, 0)
          .lineTo(m - tip, innerApex)
          .lineTo(m + tip, innerApex)
          .lineTo(w - Td, 0)
          .lineTo(w, 0)
          .lineTo(m + apex / 2, H)
          .lineTo(m - apex / 2, H),
      )
      return { character: char, width, outlines: [profile] }
    }

    case 'l': {
      const stem = W * 0.42
      const profile = draw(new Pen().moveTo(0, -stem).lineTo(w, -stem).lineTo(w, H).lineTo(0, H))
      return { character: char, width, outlines: [profile] }
    }

    case 't': {
      const stem = W * 0.27
      const x0 = W * 0.13
      const x1 = x0 + T
      const Rt = Math.min(R, w - x0) * 0.86
      const profile = draw(
        new Pen()
          .moveTo(x0, -stem)
          .lineTo(x1, -stem)
          .lineTo(x1, 0)
          .lineTo(w, 0)
          .lineTo(w, th * 0.92)
          .lineTo(x1, th * 0.92)
          .lineTo(x1, H - th - Ri * 0.5)
          .verticalToHorizontal(w, H - th, ki)
          .lineTo(w, H + o * 0.4)
          .lineTo(x0 + Rt * 0.95, H + o * 0.4)
          .horizontalToVertical(x0, H - Rt, k)
          .lineTo(x0, th * 0.92)
          .lineTo(0, th * 0.92)
          .lineTo(0, 0)
          .lineTo(x0, 0),
      )
      return { character: char, width, outlines: [profile] }
    }
  }
}
