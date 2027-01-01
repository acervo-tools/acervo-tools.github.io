import { describe, expect, test } from 'vitest'
import { fitWord } from '../src/lettering/fit.ts'
import { toPolygons } from '../src/lettering/path.ts'

/** The box the outlines take up. */
function extent(polygons: Float32Array[]): { x0: number; x1: number; y0: number; y1: number } {
  const xs = polygons.flatMap((p) => [...p].filter((_, k) => k % 2 === 0))
  const ys = polygons.flatMap((p) => [...p].filter((_, k) => k % 2 === 1))
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}

describe('fitting the word into its room', () => {
  const place = { x: 40, width: 1360, floor: 780, room: 300 }

  test('takes up the full width, on one line, and rests on the floor', () => {
    const e = extent(toPolygons(fitWord('acervo', place).outlines, 0.2))
    expect(e.x0).toBeCloseTo(40, 0)
    expect(e.x1).toBeCloseTo(1400, 0)
    // The round ones go slightly past the line, as in any well-drawn letter.
    expect(e.y1).toBeGreaterThanOrEqual(780)
    expect(e.y1).toBeLessThan(785)
  })

  test('never goes past its room, not even the “l” and the “t”, which rise higher', () => {
    for (const text of ['acervo', 'caletre']) {
      for (const [width, room] of [[1360, 160], [1360, 240], [1360, 420], [350, 90], [350, 120]] as const) {
        const e = extent(toPolygons(fitWord(text, { ...place, width, room }).outlines, 0.2))
        expect(780 - e.y0, `${text} in ${room}`).toBeLessThanOrEqual(room + 0.5)
      }
    }
  })

  test('with room to spare the letters are not stretched without limit', () => {
    const { word } = fitWord('acervo', { ...place, room: 5000 })
    expect(word.height / word.W).toBeCloseTo(2.1, 1)
  })

  test('and where a window has to be filled, it lets itself be stretched further, but only so far', () => {
    const { word } = fitWord('acervo', { ...place, room: 5000, slenderness: 3.6 })
    expect(word.height / word.W).toBeCloseTo(3.6, 1)
  })

  test('if the letter comes out short, the stroke gets thinner and the counters of the “e” do not close', () => {
    for (const text of ['acervo', 'caletre']) {
      for (const [width, room] of [[2448, 345], [2448, 220], [3700, 300], [1360, 120], [350, 40]] as const) {
        const { word } = fitWord(text, { ...place, width, room })
        expect(word.height / word.T, `${text} of ${width} in ${room}`).toBeGreaterThan(3.35)
        expect(word.width, 'and it still takes up the full width').toBeCloseTo(width, 5)
      }
    }
  })

  test('and otherwise the stroke always keeps the same weight relative to the letter', () => {
    for (const [width, room] of [[1360, 349], [1428, 292], [350, 200]] as const) {
      const { word } = fitWord('acervo', { ...place, width, room })
      expect(word.T / word.W, `${width} in ${room}`).toBeCloseTo(0.37, 5)
    }
  })

  test('without room, the word comes out very short, but it comes out, because with a height of zero placing the grain would never end', () => {
    for (const room of [12, 0, -300]) expect(fitWord('acervo', { ...place, room }).word.height, `in ${room}`).toBeGreaterThanOrEqual(30)
  })
})
