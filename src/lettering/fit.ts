import { compose, outlinesOf, ascentOf, type Word } from './word.ts'
import { translate, type Outline } from './path.ts'

export interface Fit {
  word: Word
  outlines: Outline[]
}

/** Thicker than the ones in the brand, because several grains have to fit side by side. */
const WEIGHT = 0.37
/** The least a letter measures in height, in stroke thicknesses. With less, the eyes of the “e” close up. */
const HEIGHT_IN_STROKES = 3.4
/** And a little looser, so that a grain sticking out over the edge cannot join two of them. */
const EXTRA_AIR = 0.03
/**
 * Height of a letter relative to its width, at most, unless something else is asked for. Any more stretched
 * and they are hard to read.
 */
const SLENDERNESS = 2.1
/**
 * Height of a letter, in pixels, at least. Without height no grain fits, and looking for a place for it would
 * never end.
 */
const MIN_HEIGHT = 30

/** Composes a word on one line, across the full width and without going past the room there is, if any. */
export function fitWord(text: string, { x, width, floor, room, slenderness = SLENDERNESS }: { x: number; width: number; floor: number; room: number; slenderness?: number }): Fit {
  const withHeight = (height: number): Word => {
    let word = compose(text, width, height, { weight: WEIGHT, air: EXTRA_AIR })
    // With the thinner stroke, the “l” and the “t” take up less and the others get a little wider. Another
    // pass evens it out.
    for (let k = 0; k < 3 && word.T * HEIGHT_IN_STROKES > height + 0.5; k++) {
      word = compose(text, width, height, { weight: height / HEIGHT_IN_STROKES / word.W, air: EXTRA_AIR })
    }
    return word
  }
  let height = withHeight(100).W * slenderness
  // What sticks out of the “l” does not shrink in the same measure, and a couple of passes leave it just right.
  for (let k = 0; k < 6; k++) {
    const spare = ascentOf(withHeight(height)) - room
    if (spare <= 0.05) break
    height = Math.max(height - spare, MIN_HEIGHT)
  }
  const word = withHeight(height)
  return {
    word,
    outlines: translate(outlinesOf(word), x, floor - height),
  }
}
