import { expect, test, type Page } from '@playwright/test'
import { openPage, findGrain, answer, throwHandful, grainOnTable, atRest, way, sweepHand } from './page.ts'

declare global {
  interface Window {
    clock: { queue: FrameRequestCallback[]; held: boolean; t: number; painted: number[] }
  }
}

/** How many times something is painted in 400 ms. */
const painted = (page: Page): Promise<number> =>
  page.evaluate(async () => {
    const before = window.painted
    await new Promise((r) => setTimeout(r, 400))
    return window.painted - before
  })

/**
 * When nobody touches anything, everything stops and no battery is used. Here, after what stirs the grain
 * most, which is putting a hand in and throwing handfuls.
 */
for (const [width, height] of [[1440, 900], [768, 1024], [390, 844]] as const) {
  test.describe(`at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } })

    test('the cover, stirred and with three handfuls, ends up at rest', async ({ page }) => {
      await openPage(page)
      await atRest(page)
      await sweepHand(page)
      for (let k = 0; k < 3; k++) {
        await throwHandful(page)
        await page.waitForTimeout(250)
      }
      await expect.poll(() => painted(page), 'while it moves, it is painted').toBeGreaterThan(0)
      await atRest(page)
      expect(await painted(page), 'and once it stops, no longer').toBe(0)
    })

    test('the Caletre table, after working and with the pane pinned halfway down, ends up at rest', async ({ page }) => {
      await openPage(page)
      await grainOnTable(page)
      await way(page, 'Hazlo tú').click()
      await answer(page, 'A la derecha')
      await answer(page, 'Autorizar 24 pasos')
      await expect.poll(() => painted(page), 'while it moves, it is painted').toBeGreaterThan(0)
      await expect(page.locator('#chat')).toContainText('He hecho los 24 pasos y los he comprobado.')
      const done = Date.now()
      await expect.poll(() => painted(page), { message: 'and once it stops, no longer', intervals: [50] }).toBe(0)
      // The twenty-four do not fit side by side, but heaped up in the bowl they soon come to rest.
      expect(Date.now() - done).toBeLessThan(2600)
    })

    test('a grain picked up and forgotten keeps nothing running', async ({ page }) => {
      await openPage(page)
      await grainOnTable(page)
      const one = await findGrain(page, 'judía roja')
      await page.mouse.click(one.x, one.y)
      await expect(page.locator('#table')).toHaveClass(/with-grain/)
      await expect.poll(() => painted(page)).toBe(0)
      await page.mouse.move(one.x + 30, one.y + 10)
      await expect.poll(() => painted(page), 'but it follows the mouse').toBeGreaterThan(0)
    })
  })
}

/**
 * With the fall in view, the test takes over the clock. It gives one refresh after another, each after the
 * milliseconds that `gaps` says, and notes down in which ones something is painted.
 */
async function paintedAt(page: Page, gaps: readonly number[]): Promise<number[]> {
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window)
    const clock: Window['clock'] = (window.clock = { queue: [], held: false, t: 0, painted: [] })
    const copy = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      clock.painted.push(clock.t)
      return (copy as (...a: unknown[]) => void).apply(this, a)
    } as typeof copy
    window.requestAnimationFrame = (f) =>
      request((t) => {
        if (!clock.held) clock.t = t
        clock.held ||= clock.painted.length > 1
        if (clock.held) clock.queue.push(f)
        else f(t)
      })
  })
  await page.goto('/')
  await page.waitForFunction(() => window.clock.queue.length > 0, null, { polling: 30 })
  return page.evaluate((gaps) => {
    const { clock } = window
    window.requestAnimationFrame = (f) => clock.queue.push(f)
    const [from, before] = [clock.t, clock.painted.length]
    for (const gap of gaps) {
      clock.t += gap
      for (const f of clock.queue.splice(0)) f(clock.t)
    }
    return clock.painted.slice(before).map((t) => t - from)
  }, gaps)
}

const REFRESH = 1000 / 120

test('what falls is painted on every refresh of the screen as long as the computer keeps up', async ({ page }) => {
  const times = await paintedAt(page, Array.from({ length: 150 }, () => REFRESH))
  // At first the grain is shared out and nothing falls yet. The cut goes between two refreshes, 36 and 37.
  const falling = times.filter((t) => t > 36.5 * REFRESH)
  expect(falling.length).toBe(114)
})

test('if the computer cannot keep up, every other refresh is painted, at a steady beat', async ({ page }) => {
  // Half a second missing two out of every five, and then one second without missing any.
  const times = await paintedAt(page, Array.from({ length: 170 }, (_, k) => (k < 50 && k % 5 < 2 ? 2 : 1) * REFRESH))
  const after = times.filter((t) => t > 72.5 * REFRESH)
  expect(after.length).toBeGreaterThan(50)
  for (const [k, t] of after.slice(1).entries()) expect(t - after[k]!).toBeCloseTo(2 * REFRESH, 1)
})
