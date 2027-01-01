import { widthOf, letter, spacing, type Character, type Letter } from './letter.ts'
import { toPolygons, translate, type Outline } from './path.ts'

/** Thickness of the stroke, relative to the module. */
export const WEIGHT = 0.33

export interface PlacedLetter {
  letter: Letter
  /** Position of the left edge of the letter within the word. */
  x: number
}

export interface Word {
  text: string
  letters: PlacedLetter[]
  width: number
  height: number
  /** Thickness of the stroke. */
  T: number
  /** The module is the width of the o. */
  W: number
}

/**
 * Composes a word so that it takes up exactly `width`. The thickness, and the extra air between letters, are
 * proportions of the module.
 */
export function compose(text: string, width: number, height: number, { weight = WEIGHT, air = 0 } = {}): Word {
  const chars = [...text] as Character[]
  const spaceBefore = (i: number): number => (i ? spacing(chars[i - 1]!, chars[i]!) + air : 0)
  // Everything is proportional to the module, so what it takes up with module 1 says which one is needed.
  const W = width / chars.reduce((s, c, i) => s + spaceBefore(i) + widthOf(c, 1, weight), 0)
  const T = W * weight
  let x = 0
  const letters = chars.map((c, i): PlacedLetter => {
    x += spaceBefore(i) * W
    const l = letter(c, W, height, T)
    const placed = { letter: l, x }
    x += l.width
    return placed
  })
  return { text, letters, width, height, T, W }
}

/** How far it really rises from where it rests, because the “l” and the “t” go above the height of the “a”. */
export function ascentOf(word: Word): number {
  let ceiling = Infinity
  for (const q of toPolygons(outlinesOf(word), 0.5)) for (let k = 1; k < q.length; k += 2) ceiling = Math.min(ceiling, q[k]!)
  return word.height - ceiling
}

export function outlinesOf(word: Word): Outline[] {
  return word.letters.flatMap(({ letter: l, x }) => translate(l.outlines, x, 0))
}
