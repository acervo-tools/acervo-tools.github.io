import { expect, test } from '@playwright/test'
import { openPage, read } from './page.ts'

/**
 * With a mouse, the scrollbar takes up space, and sizes in «vw» do not allow for it. The browser used for the
 * tests hides it, but not here. And as macOS only makes room for it when a mouse is connected, here it is drawn
 * with CSS, which gives it these pixels on any computer.
 */
const SCROLLBAR = 15

test.use({
  contextOptions: { reducedMotion: 'reduce' },
  launchOptions: async ({ launchOptions, browserName }, use) => {
    await use(browserName === 'chromium' ? { ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] } : launchOptions)
  },
})

const countLines = (selector: string): number => {
  const r = document.createRange()
  r.selectNodeContents(document.querySelector(selector)!)
  return new Set([...r.getClientRects()].filter((c) => c.width > 2).map((c) => Math.round(c.top))).size
}

for (const [width, height, lines] of [[2995, 1575, 1], [1920, 1000, 1], [1440, 860, 1], [1024, 768, 1], [961, 700, 1], [960, 800, 2], [768, 1024, 2], [390, 844, 3]] as const) {
  test(`at ${width}x${height}, with the scrollbar in view, the headline does not break more than it should and nothing sticks out`, async ({ page, browserName }) => {
    // Safari leaves the scrollbar out of the width it uses to choose the layout.
    const whole = browserName === 'webkit' ? width + SCROLLBAR : width
    await page.setViewportSize({ width: whole, height })
    await page.addInitScript((pixels) => {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(`:root::-webkit-scrollbar { width: ${pixels}px }`)
      document.adoptedStyleSheets = [sheet]
    }, SCROLLBAR)
    await openPage(page)
    const usable = await page.evaluate(() => document.documentElement.clientWidth)
    expect(usable, 'the scrollbar takes up space').toBe(whole - SCROLLBAR)
    expect(await page.evaluate(countLines, '#tagline')).toBe(lines)
    if (lines === 2) {
      // The comma ends the first line.
      expect(await page.locator('#tagline').evaluate((e) => {
        const r = document.createRange()
        const text = e.firstChild!
        const comma = text.textContent!.indexOf(',')
        r.setStart(text, comma)
        r.setEnd(text, comma + 1)
        const [a] = r.getClientRects()
        const no = text.textContent!.indexOf('no para')
        r.setStart(text, no)
        r.setEnd(text, no + 2)
        return r.getClientRects()[0]!.top > a!.top + 4
      })).toBe(true)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'no sideways scrollbar').toBe(0)
    const [row] = await read(page, '#scene-cover')
    expect(row!.letters.at(-1)!.x1, 'the word does not go under it').toBeLessThan(usable)
  })
}
