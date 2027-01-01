import { expect, test } from '@playwright/test'
import { BOTH, SCENES } from './page.ts'

/**
 * What gets built is files and nothing else. It looks the same opened with a double click, at the root of a
 * domain or in the folder a repository is given on GitHub Pages.
 */
test.use({ contextOptions: { reducedMotion: 'reduce' } })

for (const file of ['index.html', 'es/index.html']) test(`${file} opens with a double click, without a server, with its font, its styles and the grain`, async ({ page, browserName }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(new URL(`../dist/${file}`, import.meta.url).href)
  expect(page.url()).toMatch(/^file:/)
  for (const scene of SCENES) {
    await page.locator(scene).scrollIntoViewIfNeeded()
    await expect(page.locator(scene)).toHaveClass(/painted/)
  }
  const { fonts, background } = await page.evaluate(async () => {
    await document.fonts.ready
    return {
      fonts: [...document.fonts].filter((f) => f.family.replaceAll(/["']/g, '') === 'Archivo' && f.status === 'loaded').length,
      background: getComputedStyle(document.documentElement).backgroundColor,
    }
  })
  // Safari does not load fonts from a local file, and uses the fallback. On a website it does.
  expect({ fonts, background }).toEqual({ fonts: browserName === 'webkit' ? 0 : 1, background: 'rgb(239, 243, 246)' })
  expect(errors).toEqual([])
})

test('no address in the HTML or in the styles takes for granted that the page is at the root', BOTH, async ({ page, request }) => {
  const html = await (await request.get('./')).text()
  const css = await (await request.get((await (await page.goto('./'), page.locator('link[rel=stylesheet]')).getAttribute('href'))!)).text()
  expect(html.match(/(?:src|href)="\/[^"]*/g) ?? []).toEqual([])
  expect(css.match(/url\(["']?\/[^)]*/g) ?? []).toEqual([])
})
