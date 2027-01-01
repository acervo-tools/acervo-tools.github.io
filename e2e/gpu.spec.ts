import { expect, test, type Page } from '@playwright/test'
import { openPage, throwHandful, atRest, fingerprint, read, canvasOf, coveredTexts } from './page.ts'

/**
 * Without a graphics card, if it is lost halfway through the visit and when it comes back, the page can
 * always be seen whole.
 */

/** Like a browser without WebGL. */
const withoutWebGL = (page: Page) =>
  page.addInitScript(() => {
    const create = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith('webgl') ? null : create.call(this, type, ...rest)
    } as unknown as typeof HTMLCanvasElement.prototype.getContext
  })

const SCENES = ['#scene-cover', '#scene-piles', '#table', '#scene-hebra', '#scene-install'] as const

declare global {
  interface Window {
    card: WEBGL_lose_context
  }
}

/** How many pixels are painted in a scene. */
function ink(page: Page, scene: string): Promise<number> {
  return canvasOf(page, scene).evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    let n = 0
    for (let k = 3; k < data.length; k += 4) if (data[k]! > 200) n++
    return n
  })
}

const goTo = (page: Page, scene: string) =>
  page.locator(scene).evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))

for (const [width, height] of [[1280, 800], [390, 844], [2560, 801]] as const) {
  for (const [name, javaScriptEnabled] of [['without JavaScript', false], ['without WebGL', true]] as const) {
    test(`at ${width}x${height} and ${name}, “hebra” is a thread and covers no text`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, javaScriptEnabled })
      const page = await context.newPage()
      await withoutWebGL(page)
      await page.goto('./')
      const thread = page.locator('.hebra__path path')
      await expect(thread).toHaveCSS('fill', 'none')
      await expect(thread).toHaveCSS('stroke', 'rgb(239, 243, 246)')
      // All the measurements at once, because with the computer busy the page may still be settling.
      const [box, text, names, scene] = await page.locator('main').evaluate((e) => {
        const rect = (s: string): DOMRect => e.querySelector(s)!.getBoundingClientRect()
        return [rect('.hebra__path path'), rect('.hebra__text'), rect('.hebra__names'), rect('#scene-hebra')] as const
      })
      expect(box.y).toBeGreaterThan(text.y + text.height)
      expect(box.y + box.height).toBeLessThan(names.y)
      // It fills its place, in width or in height. In a short window, so that everything fits, it is smaller.
      expect(Math.max(box.width / scene.width / 0.6, box.height / scene.height / 0.6)).toBeGreaterThan(1)
      expect(box.width).toBeGreaterThan(Math.min(width * 0.7, 440))
      await context.close()
    })
  }
}

test('the drawn letters wait a moment and only come out if the JavaScript is late', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  await page.route('**/*.js', async (r) => {
    await held
    await r.continue()
  })
  await page.goto('./', { waitUntil: 'commit' })
  const letters = page.locator('.cover__word')
  await expect(letters).toHaveCSS('visibility', 'hidden')
  await expect(letters).toHaveCSS('visibility', 'visible')
  await expect(letters.locator('svg')).toHaveCSS('color', 'rgb(35, 55, 168)')
  release()
  await expect(page.locator('#scene-cover')).toHaveClass(/painted/)
  await expect(letters).toHaveCSS('visibility', 'hidden')
})

/** Keeps the graphics card of the page at hand, so that it can be lost and brought back. */
const grabGpu = (page: Page) =>
  page.addInitScript(() => {
    const create = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      const ctx = create.call(this, type, ...rest)
      if (type === 'webgl2') window.card = (ctx as WebGL2RenderingContext).getExtension('WEBGL_lose_context')!
      return ctx
    } as unknown as typeof HTMLCanvasElement.prototype.getContext
  })

for (const [width, height] of [[1440, 900], [2560, 801], [390, 844]] as const) {
  test(`at ${width}x${height}, if the graphics card is lost with grain in the air, none stays in front of the text, and when it comes back the grain finishes falling`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await grabGpu(page)
    await openPage(page)
    await page.waitForTimeout(900)
    await page.evaluate(() => window.card.loseContext())
    await page.waitForTimeout(200)
    // Instead of the grain, the drawn word, without covering anything.
    await expect(page.locator('#scene-cover canvas')).toHaveCSS('visibility', 'hidden')
    const drawing = (await page.locator('.cover__word path').boundingBox())!
    const [text, next] = await Promise.all(['.cover__text', '#purpose'].map(async (s) => (await page.locator(s).boundingBox())!))
    await expect(page.locator('.cover__word')).toHaveCSS('visibility', 'visible')
    expect(drawing.height).toBeGreaterThan(40)
    expect(drawing.y + drawing.height).toBeLessThan(text!.y)
    expect(text!.y + text!.height).toBeLessThan(next!.y)
    expect(Math.abs(drawing.x - (await page.locator('#tagline').boundingBox())!.x), 'aligned with the headline').toBeLessThan(12)
    await page.evaluate(() => window.card.restoreContext())
    await atRest(page)
    await expect(page.locator('#scene-cover canvas')).toHaveCSS('visibility', 'visible')
    expect((await read(page, '#scene-cover')).map((row) => row.letters.length)).toEqual([6])
    expect(await coveredTexts(page, 100, '.cover')).toEqual([])
  })
}

test('in Hebra, if the graphics card is lost while the piles are falling, the drawn thread is left, and when it comes back they finish falling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await grabGpu(page)
  await openPage(page)
  await atRest(page)
  await goTo(page, '#scene-hebra')
  await expect(page.locator('#scene-hebra')).toHaveClass(/painted/)
  await page.waitForTimeout(500)
  await page.evaluate(() => window.card.loseContext())
  await expect(page.locator('#scene-hebra canvas')).toHaveCSS('visibility', 'hidden')
  await expect(page.locator('.hebra__path')).toHaveCSS('visibility', 'visible')
  await page.evaluate(() => window.card.restoreContext())
  await atRest(page)
  await expect(page.locator('#scene-hebra canvas')).toHaveCSS('visibility', 'visible')
  await expect(page.locator('.hebra__path')).toHaveCSS('visibility', 'hidden')
  expect(await coveredTexts(page, 100, '#hebra')).toEqual([])
})

test('if the graphics card is lost and the window changes size, the drawn word is left, and when it comes back, the one made of grain', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await grabGpu(page)
  await openPage(page)
  await atRest(page)
  await page.evaluate(() => window.card.loseContext())
  await page.waitForTimeout(200)
  await page.setViewportSize({ width: 1200, height: 800 })
  await expect(page.locator('.cover__word')).toHaveCSS('visibility', 'visible')
  await page.evaluate(() => window.card.restoreContext())
  await atRest(page)
  await expect(page.locator('.cover__word')).toHaveCSS('visibility', 'hidden')
  expect((await read(page, '#scene-cover')).map((row) => row.letters.length)).toEqual([6])
})

test('if the browser loses the graphics card what was there stays, and if it gets it back everything goes on where it was', async ({ page }) => {
  const warnings: string[] = []
  page.on('console', (m) => m.text().includes('WebGL') && warnings.push(m.text()))
  page.on('pageerror', (e) => warnings.push(String(e)))
  await grabGpu(page)
  await openPage(page)
  const before = new Map<string, number>()
  for (const scene of SCENES) {
    await goTo(page, scene)
    await expect(page.locator(scene)).toHaveClass(/painted/)
    await atRest(page)
    before.set(scene, await ink(page, scene))
    expect(before.get(scene), scene).toBeGreaterThan(3500)
  }

  await page.evaluate(() => window.card.loseContext())
  await page.waitForTimeout(300)
  for (const scene of SCENES) {
    expect(await ink(page, scene), `${scene}, lost`).toBeGreaterThan(before.get(scene)! * 0.9)
    // And without the still drawing on top, which does not match the word made of grain.
    await expect(page.locator(scene)).toHaveClass(/painted/)
  }

  // What is painted is wiped, and whatever appears from here on is new.
  await page.evaluate(() => {
    for (const canvas of document.querySelectorAll('canvas')) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
    window.card.restoreContext()
  })
  for (const scene of SCENES) {
    await goTo(page, scene)
    await expect.poll(() => ink(page, scene), { message: `${scene}, restored` }).toBeGreaterThan(before.get(scene)! * 0.9)
  }

  await goTo(page, '#scene-cover')
  const still = await fingerprint(page, '#scene-cover')
  await throwHandful(page)
  await expect.poll(() => fingerprint(page, '#scene-cover')).not.toBe(still)
  expect(warnings).toEqual([])
})
