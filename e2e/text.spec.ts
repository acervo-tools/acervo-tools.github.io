import { expect, test, type Page } from '@playwright/test'
import { BOTH, openPage, enlargeText, atRest, read, coveredTexts } from './page.ts'

/**
 * The text changes size without the window changing when the page is translated, when only the type is
 * enlarged or if the font arrives late. The grain that was already at rest cannot be left on top of it.
 */

/** Like the browser's translator, because German takes up quite a lot more room. */
const translate = (page: Page) =>
  page.evaluate(() => {
    const sentences = [
      'Wir messen Acervo an zwei Haufen.',
      'Der eine Haufen wächst, wenn dir Arbeit abgenommen wird.',
      'Der andere Haufen wächst, wenn du selbst etwas dazulernst.',
      'Ein Werkzeug, das nur den ersten Haufen füllt, lässt dich genauso zurück, wie du vorher warst.',
      'Erledigte Aufgaben',
      'Was du nicht lernen möchtest, delegierst du, und damit ist die Sache erledigt. Das entscheidest du selbst.',
      'Dinge, die du inzwischen selbst kannst',
      'Was du lernst, bleibt bei dir, auch wenn du den Computer ausschaltest.',
    ]
    document.querySelectorAll('#t-purpose, .purpose__text span, .pile > *').forEach((e, k) => (e.textContent = sentences[k] ?? ''))
  })

const goTo = (page: Page, where: string) => page.locator(where).evaluate((e) => e.scrollIntoView({ block: 'end', behavior: 'instant' }))

test.describe('if the text grows and the window does not', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  for (const [width, height, times] of [[1440, 900, 1.33], [1440, 900, 2], [390, 844, 1.33], [390, 844, 2], [844, 390, 1.5], [768, 1024, 2]] as const) {
    test(`at ${width}x${height}, with the type of the cover at ×${times}, the word moves aside and can still be read`, BOTH, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await openPage(page)
      await expect.poll(async () => (await read(page, '#scene-cover')).map((row) => row.letters.length)).toEqual([6])
      await enlargeText(page, '.cover__text', times)
      await page.waitForTimeout(700)
      await goTo(page, '#scene-cover')
      await expect.poll(async () => (await read(page, '#scene-cover')).map((row) => row.letters.length)).toEqual([6])
      for (const where of ['.cover__text', '#scene-cover']) {
        await goTo(page, where)
        expect(await coveredTexts(page, 100, '.cover')).toEqual([])
      }
      // And if room is needed the cover gets longer, and the word still fits above the text.
      const [text, next] = await Promise.all(['.cover__text', '#purpose'].map(async (s) => (await page.locator(s).boundingBox())!))
      const [row] = await read(page, '#scene-cover')
      expect(row!.y1).toBeLessThan(text!.y)
      expect(next!.y).toBeGreaterThan(text!.y + text!.height + 12)
    })
  }

  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [900, 800], [1280, 720], [1440, 900]] as const) {
    test(`at ${width}x${height}, with all the type at double size, no text covers another or sticks out`, BOTH, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await openPage(page)
      await enlargeText(page, ':root', 2)
      const failures = (): Promise<string[]> => page.evaluate(() => {
        const lines: Array<{ what: string; block: Element; c: DOMRect }> = []
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const e = n.parentElement!
          if (!n.textContent!.trim() || e.closest('.visually-hidden, .skip-link, script, style, noscript, svg') || getComputedStyle(e).visibility === 'hidden') continue
          const r = document.createRange()
          r.selectNodeContents(n)
          // Of the conversation, which scrolls inside, only what shows.
          const opening = e.closest('.panel__chat')?.getBoundingClientRect()
          for (const c of r.getClientRects()) if (c.width > 1 && (!opening || (c.top >= opening.top && c.bottom <= opening.bottom))) lines.push({ what: n.textContent!.trim().replace(/\s+/g, ' ').slice(0, 26), block: e.closest('h1, h2, h3, p, li, dt, dd, a, button') ?? e, c })
        }
        const failures = new Set<string>()
        const { scrollWidth, clientWidth } = document.documentElement
        if (scrollWidth > clientWidth) failures.add(`the page scrolls ${scrollWidth - clientWidth} px sideways`)
        for (const [k, a] of lines.entries()) {
          if (a.c.left < -0.5 || a.c.right > document.documentElement.clientWidth + 0.5) failures.add(`sticks out “${a.what}”`)
          for (const b of lines.slice(k + 1)) {
            if (a.block === b.block || a.block.contains(b.block) || b.block.contains(a.block)) continue
            if (Math.min(a.c.right, b.c.right) - Math.max(a.c.left, b.c.left) > 1 && Math.min(a.c.bottom, b.c.bottom) - Math.max(a.c.top, b.c.top) > 3) failures.add(`“${a.what}” covers “${b.what}”`)
          }
        }
        return [...failures]
      })
      // The cover is measured again and gets longer, and that takes a moment.
      await expect.poll(failures).toEqual([])
    })
  }

  for (const [width, height] of [[1101, 760], [1200, 750], [1440, 900], [390, 844]] as const) {
    test(`at ${width}x${height}, with the page translated, the piles do not cover the text`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await openPage(page)
      await goTo(page, '#purpose')
      await page.waitForTimeout(900)
      await translate(page)
      await page.waitForTimeout(900)
      await goTo(page, '#purpose')
      expect(await coveredTexts(page, 100, '#purpose')).toEqual([])
      // And they are still two piles, each on its own side.
      const [floor] = [(await page.locator('#purpose .ground').boundingBox())!]
      const pileHeight = (x: number) => heightAt(page, x * width, floor!.y)
      expect(await pileHeight(0.97)).toBeGreaterThan(await pileHeight(0.5))
      expect(Math.max(await pileHeight(0.12), await pileHeight(0.15), await pileHeight(0.18))).toBeGreaterThan(8)
    })
  }
})

/** How far what is painted rises above the floor at that x. */
function heightAt(page: Page, x: number, floor: number): Promise<number> {
  return page.locator('#scene-piles canvas').evaluate(
    (canvas: HTMLCanvasElement, [x, floor]) => {
      const o = canvas.getBoundingClientRect()
      const e = canvas.width / o.width
      const width = Math.round(24 * e)
      const { data, height } = canvas.getContext('2d')!.getImageData(Math.round((x! - o.left - 12) * e), 0, width, canvas.height)
      for (let y = 0; y < height; y++) for (let k = 0; k < width; k++) if (data[(y * width + k) * 4 + 3]! > 200) return Math.max(0, floor! - o.top - y / e)
      return 0
    },
    [x, floor],
  )
}

test('if the type of the cover grows while the grain is falling, it starts again and ends well', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await page.waitForTimeout(900)
  await enlargeText(page, '.cover__text', 1.33)
  await page.waitForTimeout(400)
  await atRest(page)
  expect(await coveredTexts(page, 200)).toEqual([])
  expect((await read(page, '#scene-cover')).map((row) => row.letters.length)).toEqual([6])
})
