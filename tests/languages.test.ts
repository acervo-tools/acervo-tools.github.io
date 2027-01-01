import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { write } from '../plugins/languages.ts'
import { english as caletreInEnglish } from '../src/languages/caletre.en.ts'
import { spanish as caletreInSpanish } from '../src/languages/caletre.es.ts'
import { SPECIES } from '../src/grain/species.ts'
import { english } from '../src/languages/page.en.ts'
import { spanish } from '../src/languages/page.es.ts'

/** Every text, with its path. Where something has to be fitted in, a side will do for any of them. */
function textsIn(value: unknown, path = ''): Array<readonly [string, string]> {
  if (typeof value === 'string') return [[path, value]]
  if (typeof value === 'function') return [[path, value('left', 'left', 'left')]]
  return Object.entries(value as object).flatMap(([key, v]) => textsIn(v, path ? `${path}.${key}` : key))
}

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')

test('nothing is left in English in the Spanish texts, apart from a “No”', () => {
  const inEnglish = new Map([...textsIn(english), ...textsIn(caletreInEnglish)])
  const inSpanish = [...textsIn(spanish), ...textsIn(caletreInSpanish)]
  expect(inSpanish.length).toBeGreaterThan(110)
  const same = inSpanish.filter(([path, text]) => inEnglish.get(path) === text).map(([path]) => path)
  expect(same).toEqual(['plan.no'])
  expect(inSpanish.filter(([, text]) => /undefined|[“”]/.test(text))).toEqual([])
  expect([...inEnglish].filter(([, text]) => /undefined|[áéíóúñ¿¡«»]/i.test(text))).toEqual([])
})

test('each grain has its name in the two languages', () => {
  for (const { grains } of [caletreInEnglish, caletreInSpanish]) expect(grains).toHaveLength(SPECIES.length)
})

test('every text of the page has its place, and every place its text', () => {
  for (const language of ['en', 'es'] as const) {
    const written = write(html, language)
    expect(written).not.toMatch(/\{\{|\}\}/)
    for (const [key, text] of Object.entries(language === 'en' ? english : spanish)) expect(written, key).toContain(text)
  }
  // Nothing readable is left in the template, except the names.
  const left = html
    .replace(/<!--[\s\S]*?-->|<(script|svg)[\s\S]*?<\/\1>|\{\{[\w.]+\}\}/g, '')
    .replace(/<[^>]+>/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  expect(new Set(left)).toEqual(new Set(['Caletre', 'Hebra']))
  expect(() => write('{{nowhere}}', 'es')).toThrow('There is no text called nowhere in es')
})
