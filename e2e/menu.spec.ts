import { expect, test, type Page } from '@playwright/test'
import { openPage, said, atRest, goToCaletre, way } from './page.ts'

/**
 * Whoever comes in through the menu does not scroll, and so cannot let the grain fall bit by bit. What
 * belongs to each section falls whole on arrival, and what is passed on the way is not spent without anyone
 * seeing it.
 */

const press = (page: Page, section: string): Promise<void> => page.locator(`.header a[href="${section}"]`).click()

declare global {
  interface Window {
    /** Where the page has been on its way. */
    positions: number[]
  }
}

async function recordPositions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.positions = []
    addEventListener('scroll', () => window.positions.push(Math.round(scrollY)), { passive: true })
  })
}

/** How far the section is from its place, in pixels. */
const toGo = (page: Page, section: string): Promise<number> =>
  page.locator(section).evaluate((e) => {
    const pane = [...e.children].find((c) => getComputedStyle(c).position === 'sticky') ?? e
    return Math.abs(pane.getBoundingClientRect().top)
  })

/** How much grain of that section can be seen in the window right now. */
const grainIn = (page: Page, section: string): Promise<number> =>
  page.locator(section).evaluate((e) => {
    let n = 0
    for (const c of e.querySelectorAll<HTMLCanvasElement>('canvas:not(.porcelain)')) {
      const r = c.getBoundingClientRect()
      const { data, width } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
      for (let k = 3; k < data.length; k += 28) {
        if (data[k]! <= 200) continue
        const y = Math.floor(k / 4 / width) / (c.height / r.height) + r.top
        if (y > 0 && y < innerHeight) n++
      }
    }
    return n
  })

/** Waits for the page to stop moving, and says how much grain there already was by then. */
const onceStopped = (page: Page, section: string): Promise<number> =>
  page
    .evaluate(
      () =>
        new Promise<void>((done) => {
          let [before, same, moved] = [scrollY, 0, 0]
          const look = (): void => {
            same = scrollY === before ? same + 1 : 0
            if (same === 0) moved = 1
            before = scrollY
            if (same > (moved ? 2 : 30)) done()
            else requestAnimationFrame(look)
          }
          look()
        }),
    )
    .then(() => grainIn(page, section))

/**
 * How much grain there already is when the section has just reached its place. A pinned one arrives before
 * the page stops, because what is left is its own run and it is already in view.
 */
const onArrivalAt = (page: Page, section: string): Promise<number> =>
  page
    .locator(section)
    .evaluate((e) => {
      const pane = [...e.children].find((c) => getComputedStyle(c).position === 'sticky') ?? e
      return new Promise<void>((done) => {
        let [before, same, moved] = [NaN, 0, false]
        const look = (): void => {
          const { top } = pane.getBoundingClientRect()
          same = Math.abs(top - before) < 1 ? same + 1 : 0
          if (before && !same) moved = true
          before = top
          if (same > (moved ? 2 : 30)) done()
          else requestAnimationFrame(look)
        }
        look()
      })
    })
    .then(() => grainIn(page, section))

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  for (const path of [
    ['#proposito', '#caletre', '#hebra', '#instalar'],
    ['#instalar', '#hebra', '#caletre', '#proposito'],
    ['#caletre', '#proposito', '#acervo'],
  ]) {
    test(`at ${width}x${height}, jumping with the menu through ${path.join(' ')}, the grain can be seen falling in each section`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await openPage(page)
      await atRest(page)
      for (const section of path) {
        await press(page, section)
        const onArrival = await onArrivalAt(page, section)
        await page.waitForTimeout(section === '#proposito' ? 6500 : 1500)
        await atRest(page)
        const atEnd = await grainIn(page, section)
        expect(atEnd, `${section} fills up`).toBeGreaterThan(300)
        expect(onArrival / atEnd, `in ${section} hardly anything has fallen before arriving`).toBeLessThan(0.35)
      }
    })
  }
}

for (const section of ['#proposito', '#caletre', '#hebra', '#instalar']) {
  test(`whoever opens the page with the link to ${section} is already in place, without a trip, and sees the grain fall`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await recordPositions(page)
    await openPage(page, false, section)
    await expect.poll(() => grainIn(page, section)).toBeGreaterThan(20)
    await page.waitForTimeout(600)
    expect(await toGo(page, section)).toBeLessThan(2)
    expect(new Set(await page.evaluate(() => window.positions)).size, 'it does not play the earlier ones').toBeLessThan(2)
  })
}

test('with the menu the page glides there, the first time too', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await recordPositions(page)
  await openPage(page)
  await press(page, '#hebra')
  await onceStopped(page, '#hebra')
  expect(new Set(await page.evaluate(() => window.positions)).size).toBeGreaterThan(5)
  expect(await toGo(page, '#hebra')).toBeLessThan(2)
})

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`at ${width}x${height} «La idea» plays by itself, without moving the page, and what comes next is right below`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await atRest(page)
    await press(page, '#proposito')
    await onceStopped(page, '#proposito')
    await expect.poll(() => said(page)).toEqual({ sentences: [1], labels: [true, false] })
    const y = await page.evaluate(() => scrollY)
    await expect.poll(() => said(page), { timeout: 8000 }).toEqual({ sentences: [2], labels: [true, true] })
    await expect.poll(() => said(page), { timeout: 8000 }).toEqual({ sentences: [3], labels: [true, true] })
    await atRest(page)
    expect(await said(page)).toEqual({ sentences: [3], labels: [true, true] })
    expect(await page.evaluate(() => scrollY), 'the page does not move on its own').toBe(y)
    const { top, bottom } = await page.evaluate(() => ({ top: document.querySelector('.purpose__pane')!.getBoundingClientRect().top, bottom: document.querySelector('#proposito')!.getBoundingClientRect().bottom - innerHeight }))
    expect(Math.abs(top)).toBeLessThan(2)
    expect(Math.abs(bottom), 'no stretch of scroll without anything new').toBeLessThan(2)
  })
}

test('while «La idea» plays by itself, scrolling the page takes over', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await atRest(page)
  await press(page, '#proposito')
  await onceStopped(page, '#proposito')
  await page.waitForTimeout(500)
  await page.evaluate(() => scrollBy({ top: -innerHeight * 0.9, behavior: 'instant' }))
  await expect.poll(async () => (await said(page)).sentences).toEqual([2])
  await page.waitForTimeout(7000)
  expect((await said(page)).sentences, 'and it stays on that sentence').toEqual([2])
})

for (const before of ['never seen before', 'already used, and tidied up on going back to the top'])
test(`what the menu passes by, ${before}, is still to be played, and on coming back by scrolling it falls in full view`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await atRest(page)
  if (before !== 'never seen before') {
    await goToCaletre(page, 0.1)
    await expect(way(page, 'Enséñame')).toHaveAttribute('aria-pressed', 'true')
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
    await expect(way(page, 'Enséñame')).toHaveAttribute('aria-pressed', 'false')
  }
  await press(page, '#hebra')
  await onceStopped(page, '#hebra')
  await atRest(page)
  await goToCaletre(page)
  // A couple of frames and then count, because the whole pile takes little more than a second to fall.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const onArrival = await grainIn(page, '#caletre')
  await page.waitForTimeout(1500)
  await atRest(page)
  expect(onArrival / (await grainIn(page, '#caletre'))).toBeLessThan(0.35)
})

test('if the trip is cut short, no section is left empty', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await atRest(page)
  for (const section of ['#hebra', '#caletre', '#instalar', '#proposito', '#acervo']) {
    await press(page, section)
    await page.waitForTimeout(120)
    // What someone who brakes with the wheel halfway does.
    await page.evaluate(() => scrollTo({ top: scrollY, behavior: 'instant' }))
    await page.waitForTimeout(500)
  }
  for (const section of ['#acervo', '#proposito', '#caletre', '#hebra', '#instalar']) {
    await page.locator(section).evaluate((e) => e.scrollIntoView({ block: 'end', behavior: 'instant' }))
    await page.waitForTimeout(1500)
    await atRest(page)
    expect(await grainIn(page, section), section).toBeGreaterThan(300)
  }
})

test('clicking the section you are already in plays it again', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await atRest(page)
  for (const section of ['#caletre', '#proposito']) {
    await press(page, section)
    await page.waitForTimeout(section === '#proposito' ? 7500 : 2500)
    await atRest(page)
    const full = await grainIn(page, section)
    await press(page, section)
    let least = full
    for (let k = 0; k < 25; k++) {
      least = Math.min(least, await grainIn(page, section))
      await page.waitForTimeout(60)
    }
    expect(least / full, `${section} empties`).toBeLessThan(0.35)
    await page.waitForTimeout(section === '#proposito' ? 6500 : 1500)
    await atRest(page)
    expect(await grainIn(page, section), `${section} fills up again`).toBeGreaterThan(full * 0.9)
  }
})

test('whoever opens the page already at «La idea» sees it play by itself', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#proposito')
  await expect(page.locator('.purpose__pane')).toBeInViewport({ ratio: 0.99 })
  await expect.poll(async () => (await said(page)).sentences).toEqual([1])
  await expect.poll(async () => (await said(page)).sentences, { timeout: 9000 }).toEqual([3])
})

test('with less motion there is nothing to wait for, because on clicking everything is done', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  for (const section of ['#proposito', '#caletre', '#hebra', '#instalar']) {
    await press(page, section)
    await page.waitForTimeout(700)
    const already = await grainIn(page, section)
    expect(already, section).toBeGreaterThan(300)
    await page.waitForTimeout(700)
    expect(await grainIn(page, section), `${section} does not change`).toBe(already)
  }
})
