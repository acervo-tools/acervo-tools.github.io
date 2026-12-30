import { expect, test, type Page } from '@playwright/test'
import { openPage, said, atRest, grainAt, askForStillness, coveredTexts, columnsWithGrain } from './page.ts'

/**
 * The two piles are filled by whoever scrolls. The pane stays pinned, first the one for tasks falls and
 * then the one for what you already know grows. What is said about them goes in large type, one sentence at a
 * time.
 */

/** Goes to that point of the run, with 0 on arriving and 1 just before the pane is released. */
const goToPoint = (page: Page, point: number): Promise<void> =>
  page.locator('#proposito').evaluate((e, point) => {
    const travel = e.getBoundingClientRect().height - e.firstElementChild!.getBoundingClientRect().height
    scrollTo({ top: e.getBoundingClientRect().top + scrollY + travel * point, behavior: 'instant' })
  }, point)

const travel = (page: Page): Promise<number> =>
  page.locator('#proposito').evaluate((e) => Math.round(((e.getBoundingClientRect().height - e.firstElementChild!.getBoundingClientRect().height) / innerHeight) * 100) / 100)

/** How much grain there is by the floor, on the left and close against the right edge. */
async function grains(page: Page): Promise<{ tasks: number; known: number }> {
  const floor = (await page.locator('#proposito .ground').boundingBox())!
  const { width } = page.viewportSize()!
  const [tasks, known] = await Promise.all([
    grainAt(page, '#scene-piles', { x: 0, y: floor.y - 24, width: width * 0.4, height: 24 }),
    grainAt(page, '#scene-piles', { x: width * 0.92, y: floor.y - 60, width: width * 0.08, height: 60 }),
  ])
  return { tasks, known }
}

for (const [width, height] of [[390, 700], [390, 844], [768, 1024], [1024, 700], [1280, 720], [1440, 900], [1728, 990], [2560, 1300]] as const) {
  test(`at ${width}x${height} the pane stays pinned while scrolling down, with everything in view, and is then released`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    for (const point of [0, 0.5, 1]) {
      await goToPoint(page, point)
      const v = await page.evaluate(() => {
        const rect = (s: string): DOMRect => document.querySelector(s)!.getBoundingClientRect()
        const bottoms = [...document.querySelectorAll('.pile p')].map((e) => e.getBoundingClientRect().bottom)
        return { pane: rect('.purpose__pane'), menu: rect('.header').bottom, title: rect('#t-purpose').top, sentence: rect('.purpose__text p').bottom, floor: rect('#proposito .ground').top, bottom: Math.max(...bottoms), next: rect('#t-caletre').top }
      })
      expect(Math.abs(v.pane.top), 'at the top').toBeLessThan(1)
      expect(Math.abs(v.pane.height - height), 'exactly one window').toBeLessThan(1)
      expect(v.title, 'the menu does not cover the headline').toBeGreaterThan(v.menu + 8)
      expect(v.floor - v.sentence, 'room for the piles').toBeGreaterThan(120)
      expect(v.bottom, 'what is at the bottom does not touch the edge').toBeLessThan(height - 12)
      expect(v.next, 'what comes next does not show').toBeGreaterThan(height)
    }
    expect(await travel(page)).toBeCloseTo(1.8, 1)
    await page.evaluate(() => scrollBy({ top: 120, behavior: 'instant' }))
    expect((await page.locator('.purpose__pane').boundingBox())!.y).toBeCloseTo(-120, 0)
  })
}

for (const [width, height] of [[390, 844], [1440, 900]] as const) {
  test(`at ${width}x${height} first one pile falls and then the other, each with its sentence, and on scrolling up the piles do not come undone`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await goToPoint(page, 0)
    await atRest(page)
    const onArrival = await grains(page)
    expect(onArrival.tasks, 'the one for tasks').toBeGreaterThan(0.1)
    expect(onArrival.known, 'the other one, not yet').toBe(0)
    await expect.poll(() => said(page)).toEqual({ sentences: [1], labels: [true, false] })
    await goToPoint(page, 0.5)
    await atRest(page)
    const halfway = await grains(page)
    expect(halfway.known).toBeGreaterThan(0.2)
    await expect.poll(() => said(page)).toEqual({ sentences: [2], labels: [true, true] })
    await goToPoint(page, 1)
    await atRest(page)
    const atEnd = await grains(page)
    expect(atEnd.known).toBeGreaterThan(0.7)
    await expect.poll(() => said(page)).toEqual({ sentences: [3], labels: [true, true] })
    await goToPoint(page, 0)
    await atRest(page)
    expect(await grains(page)).toEqual(atEnd)
    await expect.poll(() => said(page), 'the sentence matches the scroll position').toEqual({ sentences: [1], labels: [true, true] })
    expect(await coveredTexts(page, 100, '#proposito')).toEqual([])
  })
}

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900], [2560, 1300]] as const) {
  test(`at ${width}x${height} the text is centred and large, and each pile falls on the axis of its label`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await goToPoint(page, 0)
    await atRest(page)
    const v = await page.evaluate(() => {
      const lines = (e: Element): DOMRect[] => {
        const r = document.createRange()
        r.selectNodeContents(e)
        return [...r.getClientRects()].filter((c) => c.width > 2)
      }
      const axis = (e: Element): number[] => lines(e).map((c) => (c.left + c.right) / 2)
      const sizeOf = (s: string): number => parseFloat(getComputedStyle(document.querySelector(s)!).fontSize)
      return {
        title: axis(document.querySelector('#t-purpose')!),
        sentences: [...document.querySelectorAll('.purpose__text span')].map(axis),
        labels: [...document.querySelectorAll('.pile')].map((e) => [...e.children].map(axis)),
        sizes: { title: sizeOf('#t-purpose'), sentence: sizeOf('.purpose__text span'), label: sizeOf('.pile h3'), text: sizeOf('.pile p') },
      }
    })
    for (const x of [...v.title, ...v.sentences.flat()]) expect(Math.abs(x - width / 2), 'in the centre of the window').toBeLessThan(2)
    expect(v.title.length, 'the title, on one line').toBe(1)
    for (const label of v.labels) for (const x of label.flat()) expect(Math.abs(x - label[0]![0]!), 'each label, on its axis').toBeLessThan(2)
    expect(v.sizes.sentence, 'the sentence leads').toBeGreaterThan(v.sizes.title * 1.6)
    expect(v.sizes.label).toBeGreaterThan(v.sizes.text)
    expect(v.sizes.text).toBeGreaterThanOrEqual(16)
    // The small one, above the first row of grain, which is the one that spreads out.
    const floor = (await page.locator('#proposito .ground').boundingBox())!.y
    const radius = Math.min(12, Math.max(5, width * 0.0068))
    const xs = (await columnsWithGrain(page, '#scene-piles', [floor - radius * 14, floor - radius * 2.5])).sort((a, b) => a - b)
    expect(Math.abs(xs[Math.floor(xs.length / 2)]! - v.labels[0]![0]![0]!), 'the pile, above its label').toBeLessThan(Math.max(14, width * 0.02))
  })
}

test('if the JavaScript never arrives, the three sentences can be read one below the other', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/*.js', (r) => r.abort())
  await page.goto('/')
  expect((await said(page)).sentences).toEqual([1, 2, 3])
  const boxes = await page.locator('.purpose__text span').evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map(({ top, bottom }) => [top, bottom] as const))
  boxes.slice(1).forEach(([top], k) => expect(top).toBeGreaterThanOrEqual(boxes[k]![1] - 1))
})

test('the label whose turn has not come yet is dimmed, but can be read', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await goToPoint(page, 0)
  await expect.poll(async () => (await said(page)).labels).toEqual([true, false])
  const contrast = (): Promise<number> => page.locator('.pile').nth(1).evaluate((e) => {
    // The browser gives the colour of a mix on another scale, so it is painted and looked at.
    const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!
    const luminance = (color: string): number => {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    return (luminance(getComputedStyle(document.querySelector('.purpose')!).backgroundColor) + 0.05) / (luminance(getComputedStyle(e).color) + 0.05)
  })
  // It dims little by little.
  await expect.poll(contrast, 'it is visibly dimmed').toBeLessThan(5.5)
  await page.waitForTimeout(600)
  expect(await contrast(), 'and it is readable').toBeGreaterThan(4.5)
})

for (const [name, width, height, bigText, reducedMotion] of [
  ['on a phone held sideways', 844, 390, false, 'no-preference'],
  ['on a very short phone', 320, 568, false, 'no-preference'],
  ['with double-size text on a phone', 390, 844, true, 'no-preference'],
  ['with double-size text in a medium window', 1024, 700, true, 'no-preference'],
  ['when less motion is asked for', 1440, 900, false, 'reduce'],
] as const) {
  test(`${name} nothing is pinned, the three sentences can be seen, and no text is cut off or covered`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion })
    await openPage(page)
    if (bigText) await page.addStyleTag({ content: 'html { font-size: 200% !important } :root { --body: 32px !important; --sentence: 40px !important; --voice: 66px !important }' })
    await expect.poll(() => travel(page)).toBe(0)
    await page.locator('#proposito').evaluate((e) => e.scrollIntoView({ block: 'end', behavior: 'instant' }))
    await atRest(page)
    expect(await said(page)).toEqual({ sentences: [1, 2, 3], labels: [true, true] })
    const v = await page.evaluate(() => {
      const rect = (s: string): DOMRect => document.querySelector(s)!.getBoundingClientRect()
      return { room: rect('.purpose__pane').bottom - Math.max(...[...document.querySelectorAll('.pile p')].map((e) => e.getBoundingClientRect().bottom)), air: rect('#proposito .ground').top - rect('.purpose__text p').bottom }
    })
    expect(v.room, 'nothing sticks out at the bottom').toBeGreaterThan(12)
    expect(v.air, 'the labels do not reach up to the text').toBeGreaterThan(20)
    expect((await grains(page)).known, 'and the piles are there').toBeGreaterThan(0.5)
    expect(await coveredTexts(page, 100, '#proposito')).toEqual([])
  })
}

test('if someone asks for less motion halfway, the two piles are seen finished and everything can be read', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await goToPoint(page, 0.35)
  await page.waitForTimeout(500)
  await askForStillness(page, '#scene-piles')
  expect(await travel(page)).toBe(0)
  await page.locator('#proposito').evaluate((e) => e.scrollIntoView({ block: 'end', behavior: 'instant' }))
  await atRest(page)
  expect((await grains(page)).known).toBeGreaterThan(0.7)
  expect(await said(page)).toEqual({ sentences: [1, 2, 3], labels: [true, true] })
})

test('when the window changes size, what had already fallen is still there even after going back up', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await goToPoint(page, 1)
  await atRest(page)
  await goToPoint(page, 0)
  await page.setViewportSize({ width: 1300, height: 860 })
  await goToPoint(page, 0)
  await atRest(page)
  expect((await grains(page)).known).toBeGreaterThan(0.7)
  expect((await said(page)).labels).toEqual([true, true])
})

test('the grain of the piles does not come out of a hard edge, it fades in below the menu, and the cover is left alone', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  const veil = await page.locator('.purpose__pane').evaluate((e) => ({ fades: getComputedStyle(e, '::before').backgroundImage.includes('gradient'), position: getComputedStyle(e).position, outside: getComputedStyle(e.parentElement!, '::before').content }))
  expect(veil).toEqual({ fades: true, position: 'sticky', outside: 'none' })
})

for (const [where, dy, reason] of [['#caletre', -200, 'stillness'], ['#caletre', 0, 'stillness'], ['#instalar', -200, 'stillness'], ['#instalar', 0, 'stillness'], ['#hebra', 0, 'text size']] as const) {
  test(`if the section changes length, what is being read does not jump (${where} ${dy}, ${reason})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openPage(page)
    await page.locator(where).evaluate((e, dy) => scrollTo({ top: e.getBoundingClientRect().top + scrollY + dy, behavior: 'instant' }), dy)
    await atRest(page)
    const position = (): Promise<number> => page.locator(where).evaluate((e) => e.getBoundingClientRect().top)
    const before = await position()
    if (reason === 'stillness') await page.emulateMedia({ reducedMotion: 'reduce' })
    else await page.addStyleTag({ content: '.purpose { --body: 32px; --sentence: 40px; --voice: 66px }' })
    await expect.poll(() => travel(page)).toBe(0)
    await atRest(page)
    expect(Math.abs((await position()) - before)).toBeLessThan(2)
    if (reason === 'text size') return
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect.poll(() => travel(page)).toBeGreaterThan(1)
    await atRest(page)
    expect(Math.abs((await position()) - before), 'nor on the way back').toBeLessThan(2)
  })
}

for (const [section, pane] of [['#proposito', '.purpose__pane'], ['#caletre', '.caletre__pane'], ['#hebra', '.hebra__pane']] as const) {
  for (const point of [0, 0.5, 1]) {
    test(`if the pane is pinned and is released, it can still be seen whole, and on going back it is at the same point (${section}, ${point})`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 })
      await openPage(page)
      const where = (): Promise<{ top: number; point: number }> =>
        page.locator(section).evaluate((e, pane) => {
          const { top, height } = e.getBoundingClientRect()
          const v = e.querySelector<HTMLElement>(pane)!
          return { top: Math.abs(v.getBoundingClientRect().top), point: -top / Math.max(1, height - v.offsetHeight) }
        }, pane)
      await page.locator(section).evaluate((e, [pane, point]) => {
        const { top, height } = e.getBoundingClientRect()
        scrollTo({ top: Math.round(scrollY + top + point * (height - e.querySelector<HTMLElement>(pane)!.offsetHeight)), behavior: 'instant' })
      }, [pane, point] as const)
      await atRest(page)
      expect((await where()).point).toBeCloseTo(point, 2)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await atRest(page)
      expect((await where()).top).toBeLessThan(1)
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await atRest(page)
      expect((await where()).top).toBeLessThan(1)
      expect((await where()).point).toBeCloseTo(point, 2)
    })
  }
}
