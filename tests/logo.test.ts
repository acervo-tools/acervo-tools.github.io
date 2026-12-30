import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { ACERVO } from '../src/lettering/logo.ts'

test('the tab icon is the Acervo logo, with the same path as in the header', () => {
  const icon = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8')
  expect(icon).toContain(`<path d="${ACERVO.d}"/>`)
  expect(icon).toContain('prefers-color-scheme:dark')
})

test('the logo does not go outside its box', () => {
  const { width, height, d } = ACERVO
  const n = d.match(/[\d.]+/g)!.map(Number)
  expect(Math.max(...n.filter((_, k) => k % 2 === 0))).toBeLessThanOrEqual(width + 0.01)
  expect(Math.max(...n.filter((_, k) => k % 2 === 1))).toBeLessThanOrEqual(height + 0.01)
})
