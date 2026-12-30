import { expect, test, type Page } from '@playwright/test'
import { openPage, gaps, compareShape, difference, throwHandful, atRest, grainAt, saveShape, fingerprint, read, askForStillness, isMoving, coveredTexts, columnsWithGrain } from './page.ts'

const scrollToEnd = (page: Page, scene: string) => page.locator(scene).evaluate((e) => e.scrollIntoView({ block: 'end', behavior: 'instant' }))

/** How far down, in windows, the grain of a scene has got the first time any of it is seen. */
const firstTime = (page: Page, scene: string): Promise<number> =>
  page.locator(`${scene} canvas`).evaluate(
    (canvas: HTMLCanvasElement) =>
      new Promise<number>((done) => {
        const look = (): void => {
          const { width, height } = canvas
          const { data } = canvas.getContext('2d')!.getImageData(0, 0, Math.max(1, width), Math.max(1, height))
          const k = data.findLastIndex((v, k) => k % 4 === 3 && v > 200)
          if (k < 0) return void requestAnimationFrame(look)
          const { top, height: shownHeight } = canvas.getBoundingClientRect()
          done((top + (Math.floor((k >> 2) / width) / height) * shownHeight) / innerHeight)
        }
        look()
      }),
  )

/**
 * On the cover the grain comes out from under the menu and falls in front of the text. It goes past and
 * carries on, and none is left on top of a letter.
 */
for (const [width, height] of [[390, 844], [768, 1024], [844, 390], [1024, 768], [1440, 900]] as const) {
  test.describe(`on the cover, at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } })

    test('the grain can be seen falling in front of the headline, which stays readable and is then left clean', async ({ page }) => {
      await openPage(page)
      const headline = (await page.locator('#tagline').boundingBox())!
      const crop = { x: headline.x, y: headline.y, width: headline.width, height: headline.height }
      const shots: Buffer[] = []
      const covered: number[] = []
      for (let k = 0; k < 8; k++) {
        shots.push(await page.screenshot({ clip: crop }))
        covered.push(await grainAt(page, '#scene-cover', { x: headline.x, y: headline.y, width: headline.width, height: headline.height }))
        await page.waitForTimeout(150)
      }
      await atRest(page)
      const clean = await page.screenshot({ clip: crop })
      const changed = await Promise.all(shots.map((f) => difference(page, f, clean)))
      expect(Math.max(...changed), 'grain passes in front').toBeGreaterThan(0.004)
      // The grain counts and not its shadow, which hides nothing.
      expect(Math.max(...covered), 'but never covers it, and three quarters are always in view').toBeLessThan(0.25)
      expect(await coveredTexts(page, 200), 'none stays').toEqual([])
    })

    test('the grain comes out from under the menu and none goes over it', async ({ page }) => {
      await openPage(page)
      const menu = (await page.locator('.header').boundingBox())!
      const crop = { x: 0, y: 0, width, height: Math.floor(menu.height) }
      const shots: Buffer[] = []
      let falling = 0
      for (let k = 0; k < 10; k++) {
        shots.push(await page.screenshot({ clip: crop }))
        falling = Math.max(falling, await grainAt(page, '#scene-cover', { x: 0, y: menu.height, width, height: 60 }))
        await page.waitForTimeout(120)
      }
      await atRest(page)
      const clean = await page.screenshot({ clip: crop })
      expect(falling, 'just below, it can be seen falling').toBeGreaterThan(0)
      expect(await Promise.all(shots.map((f) => difference(page, f, clean)))).toEqual(shots.map(() => 0))
    })

    test('the hand reaches what is falling in front of the headline', async ({ browser, baseURL }) => {
      // With the clock in our hands the same always falls, unless the mouse comes in. Each time in a browser
      // context of its own, because its pages share the clock.
      const fall = async (mouse: boolean): Promise<number[]> => {
        const page = await browser.newPage({ baseURL: baseURL!, viewport: { width, height } })
        await page.clock.install({ time: new Date('2026-01-01T08:00:00') })
        await page.clock.pauseAt(new Date('2026-01-01T09:00:00'))
        await openPage(page, false)
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(600)
        const box = (await page.locator('#tagline').boundingBox())!
        const images: number[] = []
        for (let k = 0; k < 130; k++) {
          if (mouse) await page.mouse.move(box.x + box.width * (0.5 + 0.45 * Math.sin(k / 3)), box.y + box.height / 2)
          await page.clock.runFor(16)
          if (k % 10 === 9) images.push(await fingerprint(page, '#scene-cover'))
        }
        await page.clock.resume()
        await atRest(page)
        expect(await coveredTexts(page, 200)).toEqual([])
        await page.close()
        return images
      }
      const alone = await fall(false)
      expect(await fall(false), 'without a mouse, always the same').toEqual(alone)
      expect(await fall(true), 'the mouse pushes it aside').not.toEqual(alone)
    })

    test('however many handfuls are thrown, no grain is left on top of the text', async ({ page }) => {
      await openPage(page)
      // It can be clicked even with grain falling in front.
      for (let k = 0; k < 10; k++) {
        await throwHandful(page, (k % 5) / 4)
        await page.waitForTimeout(120)
      }
      await atRest(page)
      expect(await coveredTexts(page, 200)).toEqual([])
    })

    test('what is flung at the headline falls back down', async ({ page }) => {
      await openPage(page)
      await atRest(page)
      await page.locator('#scene-cover').evaluate((e) => e.scrollIntoView({ block: 'end', behavior: 'instant' }))
      const [row] = await read(page, '#scene-cover')
      // An upward swipe at each of the first letters.
      for (const { x0, x1 } of row!.letters.slice(0, 3)) {
        await page.mouse.move((x0 + x1) / 2, row!.y1 - 10)
        for (let k = 1; k <= 8; k++) await page.mouse.move((x0 + x1) / 2, row!.y1 - 10 - k * (row!.y1 - row!.y0) * 0.14)
      }
      await atRest(page)
      expect(await coveredTexts(page, 200)).toEqual([])
    })

    test('if someone asks for less motion halfway through the fall, the grain finishes settling and none is left in the air covering type', async ({ page }) => {
      await openPage(page)
      await page.waitForTimeout(700)
      await askForStillness(page, '#scene-cover')
      expect((await read(page, '#scene-cover')).map((row) => row.letters.length)).toEqual([6])
      expect(await coveredTexts(page, 200)).toEqual([])
      expect(await isMoving(page, page.locator('#scene-cover'))).toBe(false)
    })
  })
}

test.describe('handfuls thrown right above the text, and then right below', () => {
  // With motion off it is worked out at once, and so there is time for many more batches than waiting for
  // each one to fall.
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  // Above is the floor of the word, where it stays. Below there is no floor, and it goes away. Wide, short
  // windows are the worst, because the grain is big and very close to the text.
  for (const [width, height] of [[390, 844], [1440, 900], [1920, 801], [2560, 1000]] as const) {
    test(`at ${width}x${height} they never cover it`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await openPage(page)
      await expect.poll(async () => (await read(page, '#scene-cover')).length).toBe(1)
      const text = (await page.locator('.cover__text').boundingBox())!
      const written = await page.locator('.cover__face :is(h1, p)').all()
      expect(written.length).toBe(2)
      const boxes = await Promise.all(written.map((e) => e.boundingBox()))
      for (let batch = 0; batch < 14; batch++) {
        const x = text.x + (text.width * (batch % 7)) / 6
        const y = batch < 7 ? text.y - 2 : text.y + text.height + 2
        for (let k = 0; k < 6; k++) await page.locator('#scene-cover').dispatchEvent('click', { clientX: x, clientY: y })
        await page.waitForTimeout(350)
        for (const c of boxes) expect(await grainAt(page, '#scene-cover', { x: c!.x, y: c!.y, width: c!.width, height: c!.height })).toBe(0)
      }
    })
  }
})

for (const [width, height] of [[390, 844], [768, 1024], [1024, 768], [1440, 900]] as const) {
  test.describe(`at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } })

    for (const section of ['#proposito', '#hebra']) {
      test(`in ${section} the grain falls in full view, in front of the text, and none is left on top`, async ({ page }) => {
        await openPage(page)
        await scrollToEnd(page, section)
        const passes = await coveredTexts(page, 1800, section)
        expect(passes.length, 'it can be seen passing').toBeGreaterThan(0)
        await atRest(page)
        expect(await coveredTexts(page, 200)).toEqual([])
      })
    }

    test('in the two piles the mouse pushes aside what goes past in front of the text', async ({ page }) => {
      // One movement of the hand per frame, with the clock of the page stopped, and so it does not matter how
      // busy the computer is.
      test.slow()
      await page.clock.install({ time: new Date('2026-01-01T08:00:00') })
      await openPage(page)
      await atRest(page)
      await page.clock.pauseAt(new Date('2026-01-01T09:00:00'))
      await scrollToEnd(page, '#proposito')
      const headline = (await page.locator('#t-purpose').boundingBox())!
      // The small pile falls in a trickle, below the headline and always down the same columns.
      const below = headline.y + headline.height
      const falling = async (): Promise<number[]> => {
        await page.clock.runFor(16)
        return (await columnsWithGrain(page, '#scene-piles', [below + 10, below + 70])).filter((x) => x < width * 0.45)
      }
      const alone: number[] = []
      for (let k = 0; k < 300 && alone.length === 0; k++) alone.push(...(await falling()))
      expect(alone.length, 'it is falling').toBeGreaterThan(0)
      for (let k = 0; k < 5; k++) alone.push(...(await falling()))
      const trickle = alone.reduce((a, x) => a + x, 0) / alone.length
      // With the hand right above, level with the headline, it goes off to the sides.
      const withHand: number[] = []
      for (let k = 0; k < 80; k++) {
        await page.mouse.move(trickle + (k % 2 ? 15 : -15), headline.y + headline.height / 2)
        withHand.push(...(await falling()))
      }
      expect(withHand.filter((x) => Math.abs(x - trickle) > 45).length / withHand.length, 'it moves to the sides').toBeGreaterThan(0.15)
      await page.clock.resume()
      await atRest(page)
      expect(await coveredTexts(page, 200)).toEqual([])
    })

    test('in Hebra it comes in at the edge of the menu and nothing appears halfway down', async ({ page }) => {
      await openPage(page)
      // With the margin it has for the menu, `scrollIntoView` would put it partway through its run.
      await page.locator('#hebra').evaluate((e) => scrollTo({ top: e.getBoundingClientRect().top + scrollY, behavior: 'instant' }))
      expect(await firstTime(page, '#scene-hebra')).toBeLessThan(0.3)
    })

    // Here the grain does not share its place with anything to be read.
    test('in the install section it crosses no text', async ({ page }) => {
      await openPage(page)
      await scrollToEnd(page, '#scene-install')
      expect(await coveredTexts(page, 3200, '#scene-install')).toEqual([])
    })
  })
}

test('if the piles are left below, out of the window, what was falling in front of the text finishes falling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openPage(page)
  await atRest(page)
  await scrollToEnd(page, '#proposito')
  await page.waitForTimeout(500)
  // Someone goes back up to read, and the field of the piles is left just below the window.
  await page.locator('#scene-piles').evaluate((e) => scrollBy({ top: e.getBoundingClientRect().top - innerHeight - 4, behavior: 'instant' }))
  await atRest(page)
  expect(await coveredTexts(page, 200)).toEqual([])
})

test('if someone asks for less motion with the piles halfway through their fall, they finish falling and no grain is left in front of the text', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await openPage(page)
  await atRest(page)
  await scrollToEnd(page, '#proposito')
  await page.waitForTimeout(500)
  await askForStillness(page, '#scene-piles')
  expect(await coveredTexts(page, 200)).toEqual([])
  expect(await isMoving(page, page.locator('#scene-piles'))).toBe(false)
})

test.describe('the grain settles until the word can be read', () => {
  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [540, 900], [844, 390], [768, 1024], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]] as const) {
    test(`at ${width}x${height} the letters of the cover are whole and apart, on the floor and above the text`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await openPage(page)
      await atRest(page)
      const rows = await read(page, '#scene-cover')
      expect(rows.map((row) => row.letters.length), 'on one line').toEqual([6])
      const [text, word, next] = await Promise.all(['.cover__text', '.cover__word', '#proposito'].map(async (s) => (await page.locator(s).boundingBox())!))
      const floor = word!.y + word!.height
      expect(text!.y - rows[0]!.y1, 'air between the word and the text').toBeGreaterThanOrEqual(12)
      // The cover fills the window, and if it does not fit it gets longer. What comes next never shows.
      expect(next!.y).toBeGreaterThanOrEqual(height - 1)
      expect(Math.abs(rows.at(-1)!.y1 - floor), 'it rests on the floor').toBeLessThan(6)
      const letters = rows.flatMap((row) => row.letters)
      expect(Math.abs(Math.min(...letters.map((l) => l.x0)) - word!.x), 'it starts at one edge of the box').toBeLessThan(8)
      expect(Math.abs(Math.max(...letters.map((l) => l.x1)) - (word!.x + word!.width)), 'and ends at the other').toBeLessThan(8)
    })
  }

  // The smaller the letter, the bulkier a grain is in it, and a single one sticking out is enough to join two.
  test.describe('on a phone', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } })
    for (const widths of [[320, 344, 360, 375, 390], [402, 414, 430, 460, 500]]) {
      test(`at ${widths[0]} to ${widths.at(-1)} px wide the letters never touch`, async ({ page }) => {
        await page.setViewportSize({ width: widths[0]!, height: 844 })
        await openPage(page)
        for (const width of widths) {
          await page.setViewportSize({ width, height: 844 })
          await expect.poll(async () => (await read(page, '#scene-cover')).map((row) => row.letters.length), { message: `at ${width}` }).toEqual([6])
          // So that it is not the one from before the width changed.
          await page.waitForTimeout(500)
          const [row] = await read(page, '#scene-cover')
          const spacings = row!.letters.slice(1).map((l, k) => l.x0 - row!.letters[k]!.x1)
          expect(spacings.length, `at ${width}`).toBe(5)
          expect(Math.min(...spacings), `at ${width}`).toBeGreaterThanOrEqual(2)
        }
      })
    }
  })

  test.describe('on a very wide screen', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } })
    for (const [width, height] of [[1920, 945], [2560, 945], [2560, 801], [3440, 1300]] as const) {
      test(`at ${width}x${height} the letters do not come out squashed, and both gaps can be seen in the «a» and in the «e»`, async ({ page }) => {
        await page.setViewportSize({ width, height })
        await openPage(page)
        await expect.poll(async () => (await read(page, '#scene-cover')).map((row) => row.letters.length)).toEqual([6])
        const [row] = await read(page, '#scene-cover')
        for (const k of [0, 2]) expect(await gaps(page, '#scene-cover', row!, row!.letters[k]!), `letter ${k + 1}`).toBe(2)
      })
    }
  })

  test('if it is stirred it breaks there, and mends itself', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openPage(page)
    await atRest(page)
    await saveShape(page, '#scene-cover')
    const [row] = await read(page, '#scene-cover')
    const middle = (row!.y0 + row!.y1) / 2
    const swing = (row!.y1 - row!.y0) * 0.27
    for (let k = 0; k <= 40; k++) await page.mouse.move(100 + k * 30, middle + Math.sin(k / 2) * swing)
    // The grains take a few tenths of a second to fly off, and the break lasts about a second.
    await expect.poll(async () => (await compareShape(page, '#scene-cover')).kept, { intervals: [100], timeout: 2000 }).toBeLessThan(0.95)
    await page.mouse.move(10, 300)
    await atRest(page)
    const remade = await compareShape(page, '#scene-cover')
    // The edges change grains, but the inside is full again.
    expect(remade.kept).toBeGreaterThan(0.98)
    // What has been taken out is left lying around.
    expect(remade.outside).toBeGreaterThan(0.01)
  })

  test('however many handfuls are thrown it can still be read, and they do not build up', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openPage(page)
    await atRest(page)
    await saveShape(page, '#scene-cover')
    for (let k = 0; k < 12; k++) {
      await throwHandful(page, (k % 5) / 4)
      await page.waitForTimeout(180)
    }
    await atRest(page)
    const { kept, outside } = await compareShape(page, '#scene-cover')
    expect(kept).toBeGreaterThan(0.985)
    // You can tell that grain has been thrown, but it does not bury the word.
    expect(outside).toBeGreaterThan(0.01)
    expect(outside).toBeLessThan(0.12)
  })
})

for (const [width, height] of [[390, 844], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]] as const) {
  test(`at ${width}x${height} one of the two piles comes to little and the other does not fit on the page`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    // At the end of the run, which is when they are full.
    await scrollToEnd(page, '#proposito')
    await atRest(page)
    const heights = await page.locator('#scene-piles canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { width, height } = canvas
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height)
      const floor = (document.querySelector('#scene-piles .ground')!.getBoundingClientRect().top - canvas.getBoundingClientRect().top) * (height / canvas.clientHeight)
      const k = height / canvas.clientHeight
      const heights = Array.from({ length: width }, (_, x) => {
        for (let y = 0; y < floor; y++) if (data[(y * width + x) * 4 + 3]! > 200) return (floor - y) / k
        return 0
      })
      const highest = (a: number, b: number): number => Math.max(...heights.slice(Math.max(0, Math.round(a)), Math.round(b)))
      // The lowest place between the two, wherever it is. A slit between two grains does not count, so it
      // looks ten pixels to each side.
      const valley = Math.min(...Array.from({ length: Math.round(width * 0.3) }, (_, i) => highest(width * 0.3 + i - 10 * k, width * 0.3 + i + 10 * k)))
      return { low: highest(0, width * 0.36), valley, high: highest(width * 0.6, width), edge: highest(width * 0.94, width) }
    })
    expect(heights.low).toBeGreaterThan(width < 700 ? 24 : 56)
    expect(heights.valley, 'there are two, with a dip between them').toBeLessThan(heights.low * 0.5)
    expect(heights.high).toBeGreaterThan(heights.low * 2)
    expect(heights.edge, 'the slope rises until it leaves the window').toBeGreaterThan(heights.high * 0.9)
  })
}

test('clicking on the cover where nothing is written throws a handful, and on the text it does not', async ({ page }) => {
  await openPage(page)
  await atRest(page)
  await saveShape(page, '#scene-cover')
  // Not on the text, because there you are selecting.
  for (const where of ['#tagline', '.cover__text p']) await page.locator(where).click()
  await atRest(page)
  expect((await compareShape(page, '#scene-cover')).outside).toBe(0)
  await throwHandful(page)
  await atRest(page)
  expect((await compareShape(page, '#scene-cover')).outside).toBeGreaterThan(0.004)
})

test('selecting throws no grain, and clicking fast where nothing is written selects nothing', async ({ page }) => {
  await openPage(page)
  await atRest(page)
  const before = await fingerprint(page, '#scene-cover')
  const selection = (): Promise<string> => page.evaluate(() => getSelection()!.toString().trim())
  // The headline, by dragging, and letting go just below its last line.
  const { x, y, width, height } = (await page.locator('#tagline').boundingBox())!
  await page.mouse.move(x + 3, y + 10)
  await page.mouse.down()
  await page.mouse.move(x + width * 0.6, y + height + 14, { steps: 8 })
  await page.mouse.up()
  expect(await selection()).toContain('ampliar tus capacidades')
  // A paragraph, with three clicks.
  await page.locator('.cover__text p').click({ clickCount: 3 })
  expect(await selection()).toContain('Acervo es un conjunto de herramientas')
  await atRest(page)
  expect(await fingerprint(page, '#scene-cover'), 'nothing falls').toBe(before)
  await page.evaluate(() => getSelection()!.removeAllRanges())
  const word = (await page.locator('.cover__word').boundingBox())!
  await page.mouse.click(word.x + word.width / 2, word.y + 3, { clickCount: 3 })
  expect(await selection()).toBe('')
  await expect.poll(() => fingerprint(page, '#scene-cover')).not.toBe(before)
})

for (const [width, height] of [[390, 844], [1440, 900]] as const) {
  test(`at ${width}x${height}, a handful inside the «e» does not fill it in, and after a while its eye can be seen again`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await atRest(page)
    const [row] = await read(page, '#scene-cover')
    const e = row!.letters[2]!
    const rowHeight = row!.y1 - row!.y0
    expect(await gaps(page, '#scene-cover', row!, e)).toBe(2)
    // The eye of the «e», in its upper half.
    const eye = { x: e.x0 + (e.x1 - e.x0) * 0.42, y: row!.y0 + rowHeight * 0.33, width: (e.x1 - e.x0) * 0.16, height: rowHeight * 0.1 }
    expect(await grainAt(page, '#scene-cover', eye)).toBeLessThan(0.05)
    for (let k = 0; k < 3; k++) {
      await page.mouse.click(eye.x + eye.width / 2, eye.y + eye.height / 2)
      await page.waitForTimeout(100)
    }
    expect(await grainAt(page, '#scene-cover', eye), 'grain gets into it').toBeGreaterThan(0.1)
    await page.mouse.move(2, 2)
    await atRest(page)
    expect(await grainAt(page, '#scene-cover', eye)).toBeLessThan(0.05)
  })
}

test('a grain is solid and the background cannot be seen through it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openPage(page)
  await atRest(page)
  const solid = await page.locator('#scene-cover canvas').evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    let [painted, whole] = [0, 0]
    for (let k = 3; k < data.length; k += 4) {
      // Below that, shadows and edges.
      if (data[k]! < 200) continue
      painted++
      if (data[k]! >= 253) whole++
    }
    return whole / painted
  })
  expect(solid).toBeGreaterThan(0.8)
})
