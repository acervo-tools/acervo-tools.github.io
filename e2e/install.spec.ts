import { expect, test, type Page } from '@playwright/test'
import { openPage, atRest, grainAt } from './page.ts'

/** The three steps to install it, with a bar that fills with grain and lights up each one on reaching it. */

const goTo = (page: Page): Promise<void> => page.locator('#install').evaluate((e) => scrollTo({ top: e.getBoundingClientRect().top + scrollY, behavior: 'instant' }))

/** Which steps are already lit, and how far along the bar the grain reaches, from 0 to 1. */
const look = (page: Page): Promise<{ lit: number[]; reach: number }> =>
  page.locator('#scene-install').evaluate((e) => {
    const canvas = e.querySelector('canvas')!
    const [o, b] = [canvas, e.querySelector('.bar')!].map((n) => n.getBoundingClientRect())
    const scale = canvas.width / o!.width
    const height = Math.round(b!.height * scale)
    const { data } = canvas.getContext('2d')!.getImageData(0, Math.round((b!.top - o!.top) * scale), canvas.width, height)
    // The rightmost column with half of the bar full.
    let last = -1
    for (let x = 0; x < canvas.width; x++) {
      let n = 0
      for (let y = 0; y < height; y++) if (data[(y * canvas.width + x) * 4 + 3]! > 200) n++
      if (n > height / 2) last = x
    }
    return {
      lit: [...e.querySelectorAll('li')].flatMap((li, k) => (li.matches('.unlit') ? [] : [k + 1])),
      reach: last < 0 ? 0 : (last / scale + o!.left - b!.left) / b!.width,
    }
  })

for (const [width, height] of [[390, 844], [1440, 900]] as const) {
  test(`at ${width}x${height} the bar fills from one side to the other, and each step lights up when the grain reaches it`, async ({ page }) => {
    // With the clock of the page in our hands, it does not matter how busy the computer is.
    await page.setViewportSize({ width, height })
    await page.clock.install({ time: new Date('2026-01-01T08:00:00') })
    await openPage(page)
    await atRest(page)
    await page.clock.pauseAt(new Date('2026-01-01T09:00:00'))
    await goTo(page)
    await page.waitForTimeout(250)
    const moments: Array<Awaited<ReturnType<typeof look>>> = []
    for (let k = 0; k < 45; k++) {
      await page.clock.runFor(100)
      moments.push(await look(page))
    }
    expect(moments[0]!.reach, 'on arrival it is empty').toBeLessThan(0.1)
    const reaches = moments.map((m) => m.reach)
    reaches.slice(1).forEach((v, k) => expect(v, 'it never empties').toBeGreaterThanOrEqual(reaches[k]! - 0.02))
    // The end is round, and there the bar gets less and less tall.
    expect(reaches.at(-1)!, 'it ends up full').toBeGreaterThan(0.92)
    for (const step of [1, 2, 3]) {
      const { reach } = moments.find((m) => m.lit.includes(step))!
      expect(Math.abs(reach - (step - 1) / 3), `step ${step}`).toBeLessThan(0.14)
    }
    expect(moments.at(-1)!.lit).toEqual([1, 2, 3])
    // And it stays at rest.
    const before = await page.evaluate(() => window.painted)
    await page.clock.runFor(1500)
    expect(await page.evaluate(() => window.painted)).toBe(before)
  })
}

test('it says what is needed and what is not there yet, and offers no download', async ({ page }) => {
  await openPage(page)
  const install = page.locator('#install')
  await expect(install.locator('h2')).toHaveText('Caletre will install in three steps.')
  await expect(install.locator('.install__text p')).toHaveText('Coming soon to your Mac.')
  await expect(install.locator('h3')).toHaveText(['Get your Mac ready', 'Download the code', 'Open it'])
  await expect(install.locator('li').nth(0)).toContainText('Caletre thinks with Claude, in the cloud.')
  await expect(install.locator('li').nth(1)).toContainText('hasn’t been published yet')
  await expect(install.locator('a, button, form, input')).toHaveCount(0)
  // The steps are told, but without commands or paths to copy, because they lead nowhere yet.
  await expect(install.locator('code, pre, kbd')).toHaveCount(0)
  await expect(install).not.toContainText(/\/|\.sh\b|script/i)
})

for (const [missing, prepare] of [
  ['if the JavaScript never arrives', (page: Page) => page.route('**/*.js', (r) => r.abort())],
  [
    'without WebGL',
    (page: Page) =>
      page.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext
        OffscreenCanvas.prototype.getContext = (() => null) as unknown as typeof OffscreenCanvas.prototype.getContext
      }),
  ],
] as const) {
  test(`${missing}, the three steps can be read at full ink`, async ({ page }) => {
    await prepare(page)
    await page.goto('./')
    const ink = await page.locator('#t-install').evaluate((e) => getComputedStyle(e).color)
    for (const li of await page.locator('#install li').all()) await expect(li).toHaveCSS('color', ink)
    await expect(page.locator('.bar')).toBeVisible()
  })
}

test('with less motion the bar is full from the start, and the three steps lit', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openPage(page)
  await goTo(page)
  await expect.poll(async () => (await look(page)).reach).toBeGreaterThan(0.97)
  expect((await look(page)).lit).toEqual([1, 2, 3])
})

test('whoever asks for less motion with the bar half full sees it full, and if they stop asking for it the steps do not go out', async ({ page }) => {
  await openPage(page)
  await goTo(page)
  await expect.poll(async () => (await look(page)).lit.length).toBeGreaterThan(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(async () => (await look(page)).reach, { timeout: 1500 }).toBeGreaterThan(0.97)
  expect((await look(page)).lit).toEqual([1, 2, 3])
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForTimeout(300)
  expect((await look(page)).lit).toEqual([1, 2, 3])
})

test('the step whose turn has not come yet is dimmed, but can be read', async ({ page }) => {
  await openPage(page)
  await goTo(page)
  const { ink, dimmed, background } = await page.evaluate(() => {
    const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!
    const li = Object.assign(document.createElement('li'), { className: 'unlit' })
    li.style.transition = 'none'
    document.querySelector('#install ol')!.append(li)
    const luminance = (color: string): number => {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const out = { ink: luminance(getComputedStyle(document.querySelector('#t-install')!).color), dimmed: luminance(getComputedStyle(li).color), background: luminance(getComputedStyle(document.querySelector('.install')!).backgroundColor) }
    li.remove()
    return out
  })
  expect((background + 0.05) / (dimmed + 0.05), 'it is readable').toBeGreaterThan(4.5)
  expect((dimmed + 0.05) / (ink + 0.05), 'and it is visibly dimmed').toBeGreaterThan(1.8)
})

for (const [width, height] of [[768, 1024], [1024, 768], [1440, 900], [2560, 1300]] as const) {
  test(`at ${width}x${height} the bar is as wide as the steps, and goes above them`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width, height })
    await openPage(page)
    await goTo(page)
    const [bar, list] = await Promise.all(['.bar', '#install ol'].map(async (s) => (await page.locator(s).boundingBox())!))
    expect(Math.abs(bar!.x - list!.x)).toBeLessThan(1)
    expect(Math.abs(bar!.width - list!.width)).toBeLessThan(1)
    expect(bar!.y + bar!.height).toBeLessThanOrEqual(list!.y + 1)
    const rows = await page.locator('#install li').evaluateAll((all) => new Set(all.map((e) => Math.round(e.getBoundingClientRect().top))).size)
    expect(rows, 'all three, in a row').toBe(width < 860 ? rows : 1)
    expect(await grainAt(page, '#scene-install', { x: bar!.x, y: bar!.y + bar!.height + 2, width: bar!.width, height: 300 }), 'the grain does not spill out').toBe(0)
  })
}
