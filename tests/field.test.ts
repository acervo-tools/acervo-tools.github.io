import { describe, expect, test } from 'vitest'
import { fieldOf, readField } from '../src/lettering/field.ts'

const square = [new Float32Array([20, 20, 80, 20, 80, 80, 20, 80])]
const withHole = [
  new Float32Array([10, 10, 90, 10, 90, 90, 10, 90]),
  new Float32Array([35, 35, 65, 35, 65, 65, 35, 65]),
]

describe('distance field', () => {
  test('measures the distance to the wall, negative inside the solid and positive outside', () => {
    const field = fieldOf(square, { x: 0, y: 0, width: 100, height: 100, cell: 2, band: 24 })
    expect(readField(field, 50, 14).d).toBeCloseTo(6, 1)
    expect(readField(field, 50, 26).d).toBeCloseTo(-6, 1)
    expect(readField(field, 13, 50).d).toBeCloseTo(7, 1)
  })

  test('the normal pushes outwards from the solid', () => {
    const field = fieldOf(square, { x: 0, y: 0, width: 100, height: 100, cell: 2, band: 24 })
    const above = readField(field, 50, 17)
    expect(above.nx).toBeCloseTo(0, 1)
    expect(above.ny).toBeCloseTo(-1, 1)
    const right = readField(field, 77, 50)
    expect(right.nx).toBeCloseTo(1, 1)
    expect(right.ny).toBeCloseTo(0, 1)
  })

  test('an inner hole counts as empty', () => {
    const field = fieldOf(withHole, { x: 0, y: 0, width: 100, height: 100, cell: 2, band: 24 })
    expect(readField(field, 50, 50).d).toBeCloseTo(15, 1)
    expect(readField(field, 22, 50).d).toBeCloseTo(-12, 1)
  })

  test('far from everything it says it is far, without making up a normal', () => {
    const field = fieldOf(square, { x: -200, y: -200, width: 600, height: 600, cell: 4, band: 24 })
    const far = readField(field, -150, -150)
    expect(far.d).toBeGreaterThanOrEqual(24)
    expect(Math.hypot(far.nx, far.ny)).toBeLessThan(0.01)
  })
})
