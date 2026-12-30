import { describe, expect, test } from 'vitest'
import { letter, type Character } from '../src/lettering/letter.ts'
import { toPolygons } from '../src/lettering/path.ts'

const T = 68
const W = 220

/** By the even-odd rule, an outline inside another is a hole. */
function inside(polygons: Float32Array[], x: number, y: number): boolean {
  let odd = false
  for (const p of polygons) {
    const n = p.length
    let xj = p[n - 2]!
    let yj = p[n - 1]!
    for (let i = 0; i < n; i += 2) {
      const xi = p[i]!
      const yi = p[i + 1]!
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd
      xj = xi
      yj = yi
    }
  }
  return odd
}

/** Lengths of the stretches of ink cut by a horizontal line at height y. */
function ink(char: Character, height: number, y: number): number[] {
  const l = letter(char, W, height, T)
  const polygons = toPolygons(l.outlines, 0.1)
  const stretches: number[] = []
  let from: number | null = null
  for (let x = -20; x <= l.width + 20; x += 0.5) {
    const inked = inside(polygons, x, y)
    if (inked && from === null) from = x
    if (!inked && from !== null) {
      stretches.push(x - from)
      from = null
    }
  }
  return stretches
}

describe('a taller letter', () => {
  test('does not thicken the walls of the o', () => {
    for (const height of [300, 480, 760]) {
      const [left, right] = ink('o', height, height / 2)
      expect(left).toBeCloseTo(T, 0)
      expect(right).toBeCloseTo(T, 0)
    }
  })

  test('does not thicken the roof of the o, because all the extra height goes into the counter', () => {
    const roofThickness = (height: number) => {
      const polygons = toPolygons(letter('o', W, height, T).outlines, 0.1)
      let y = 0
      while (inside(polygons, W / 2, y + 0.25)) y += 0.25
      return y
    }
    expect(roofThickness(760)).toBeCloseTo(roofThickness(300), 1)
  })
})

describe('the drawing of each letter', () => {
  test('the a, the e and the o have a closed hole, and the c, the r and the v do not', () => {
    const holes = (char: Character) => letter(char, W, 400, T).outlines.length - 1
    expect([holes('a'), holes('e'), holes('o')]).toEqual([1, 1, 1])
    expect([holes('c'), holes('r'), holes('v')]).toEqual([0, 0, 0])
  })

  test('the v is open at the top and closed at the bottom', () => {
    const l = letter('v', W, 400, T)
    const p = toPolygons(l.outlines, 0.1)
    expect(inside(p, l.width / 2, 10)).toBe(false)
    expect(inside(p, l.width / 2, 395)).toBe(true)
  })

  test('the c is open on the right, and its lower lip rises', () => {
    const l = letter('c', W, 400, T)
    const p = toPolygons(l.outlines, 0.1)
    expect(inside(p, l.width - T / 2, 400 - T * 1.4)).toBe(true)
    expect(inside(p, l.width - T / 2, 200)).toBe(false)
    expect(inside(p, l.width / 2, 400 - T * 1.4)).toBe(false)
  })
})
