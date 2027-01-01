import { expect, test, type Page } from '@playwright/test'
import { openPage, atRest, grainAt, fingerprint, askForStillness, coveredTexts } from './page.ts'

/**
 * Hebra is played by scrolling. The pane stays pinned and what each sentence says takes place. There is
 * nothing to click, and on scrolling up it goes back to how it was. For whoever arrives through the menu it
 * plays by itself, from start to finish.
 */

/**
 * A point of the run within each sentence, from 0 to 1. The second one has two, with the thread half laid and
 * with it laid.
 */
const AT = { keeps: 0.06, lays: 0.28, hangs: 0.425, accepts: 0.51, passes: 0.7, cuts: 0.92 } as const

const goToPoint = (page: Page, point: number): Promise<void> =>
  page.locator('#hebra').evaluate((e, point) => {
    const travel = e.getBoundingClientRect().height - e.firstElementChild!.getBoundingClientRect().height
    scrollTo({ top: e.getBoundingClientRect().top + scrollY + travel * point, behavior: 'instant' })
  }, point)

const travel = (page: Page): Promise<number> =>
  page.locator('#hebra').evaluate((e) => Math.round(((e.getBoundingClientRect().height - e.firstElementChild!.getBoundingClientRect().height) / innerHeight) * 100) / 100)

/** Which sentences can be read, counting from the first. Halfway through appearing, `NaN`. */
const sentences = (page: Page): Promise<number[]> =>
  page.locator('.hebra__text span').evaluateAll((all) => all.map((e) => Number(getComputedStyle(e).opacity)).flatMap((v, k) => (v > 0.99 ? [k + 1] : v < 0.01 ? [] : [NaN])))

interface View {
  /** How much thread can be seen. */
  thread: number
  /** How far it is from the other person's grain. */
  apart: number
  /** How much yellow grain, which is yours, there is on the other person's side. */
  yours: number
}

/** How far from the grain a thread that does not arrive is, at least, and one that does, at most. */
const FAR = 30
const NEAR = 15

const look = (page: Page): Promise<View> =>
  page.locator('#scene-hebra canvas').evaluate((canvas: HTMLCanvasElement) => {
    const { width: w, height: h } = canvas
    const o = canvas.getBoundingClientRect()
    const e = w / o.width
    const { data: d } = canvas.getContext('2d')!.getImageData(0, 0, w, h)
    // The grain has colour and the thread does not. But a grain shines and maize has a light tip, so in each
    // column only what is above the first grain is thread, and only if it goes on for a few pixels. In a
    // small window it is thin, and lying flat it does not reach that many. To see how far it stretches, three
    // are enough.
    const side = Math.round(3 * e)
    const [cord, grain] = [new Map<string, [number, number]>(), new Map<string, [number, number]>()]
    let [thread, yours] = [0, 0]
    for (let x = 0; x < w; x++) {
      let [grainAbove, inARow] = [false, 0]
      for (let y = 0; y < h; y++) {
        const k = (y * w + x) * 4
        const [r, g, b] = [d[k]!, d[k + 1]!, d[k + 2]!]
        const light = d[k + 3]! >= 200 && r > 150 && b > 150 && Math.max(r, g) <= b + 60
        inARow = light ? inARow + 1 : 0
        if (d[k + 3]! < 200) continue
        if (x > w / 2 && r > b + 90 && r > g + 25) yours++
        if (Math.max(r, g) > b + 60) {
          if (!grainAbove && x > w / 2) grain.set(`${Math.round(x / side)} ${Math.round(y / side)}`, [x, y])
          grainAbove = true
        } else if (!grainAbove && inARow > 3 * e) {
          if (inARow > 5 * e) thread++
          if (x > w / 2) cord.set(`${Math.round(x / side)} ${Math.round(y / side)}`, [x, y])
        }
      }
    }
    let apart = Infinity
    for (const [x, y] of cord.values()) {
      for (const [gx, gy] of grain.values()) apart = Math.min(apart, Math.hypot(x - gx, y - gy))
    }
    return { thread: thread / e / e, apart: apart / e, yours: yours / e / e }
  })

for (const [width, height] of [[390, 844], [1440, 900]] as const) {
  test(`at ${width}x${height} what each sentence says takes place, with two piles, the thread you lay, the yes, your grain going across and the cut, and on scrolling up it goes back`, async ({ page }) => {
    test.slow()
    await page.setViewportSize({ width, height })
    await openPage(page)
    const go = async (point: number, sentence: number): Promise<View> => {
      await goToPoint(page, point)
      await expect.poll(() => sentences(page)).toEqual([sentence])
      await atRest(page)
      expect(await coveredTexts(page, 60, '#hebra'), `with sentence ${sentence}`).toEqual([])
      return look(page)
    }
    const keeps = await go(AT.keeps, 1)
    expect(keeps.thread, 'each person with their own grain, and no thread').toBeLessThan(5)
    const lays = await go(AT.lays, 2)
    const hangs = await go(AT.hangs, 2)
    expect(lays.thread, 'it comes out as you scroll').toBeGreaterThan(hangs.thread * 0.3)
    expect(lays.thread).toBeLessThan(hangs.thread * 0.75)
    expect(hangs.apart, 'but it does not arrive').toBeGreaterThan(FAR)
    const accepts = await go(AT.accepts, 3)
    expect(accepts.apart, 'tied').toBeLessThan(NEAR)
    expect(Math.abs(accepts.yours - keeps.yours), 'nothing has crossed yet').toBeLessThan(20)
    const passes = await go(AT.passes, 4)
    expect(passes.yours - accepts.yours, 'your grains cross').toBeGreaterThan(80)
    expect(passes.thread, 'along the thread, which is still there').toBeGreaterThan(accepts.thread * 0.9)
    const cuts = await go(AT.cuts, 5)
    expect(cuts.thread, 'nothing is left of the thread').toBeLessThan(5)
    expect(cuts.yours, 'what has crossed stays').toBeGreaterThan(accepts.yours + 60)
    const again = await go(AT.accepts, 3)
    expect(again.thread, 'whole again').toBeGreaterThan(accepts.thread * 0.9)
    expect(again.apart).toBeLessThan(NEAR)
    expect((await go(AT.lays, 2)).thread / lays.thread, 'where it was').toBeCloseTo(1, 1)
    expect((await go(AT.keeps, 1)).thread).toBeLessThan(5)
  })
}

for (const [width, height] of [[390, 700], [390, 844], [768, 1024], [1024, 700], [1280, 720], [1440, 900], [1728, 990], [2560, 1300]] as const) {
  test(`at ${width}x${height} the pane stays pinned while scrolling down, with everything in view, and is then released`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    for (const point of [0, 0.5, 1]) {
      await goToPoint(page, point)
      const v = await page.evaluate(() => {
        const rect = (s: string): DOMRect => document.querySelector(s)!.getBoundingClientRect()
        const lines = (e: Element): number => {
          const r = document.createRange()
          r.selectNodeContents(e)
          return new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size
        }
        return {
          pane: rect('.hebra__pane'),
          menu: rect('.header').bottom,
          title: rect('#t-hebra').top,
          text: rect('.hebra__text').bottom,
          scene: rect('#scene-hebra'),
          bottom: Math.max(rect('#hebra-yours').bottom, rect('#hebra-theirs').bottom),
          next: rect('#t-install').top,
          names: [...document.querySelectorAll('.hebra__names p')].map(lines),
        }
      })
      expect(Math.abs(v.pane.top), 'at the top').toBeLessThan(1)
      expect(Math.abs(v.pane.height - height), 'exactly one window').toBeLessThan(1)
      expect(v.title, 'the menu does not cover the headline').toBeGreaterThan(v.menu + 8)
      expect(v.scene.top, 'the thread, below the text').toBeGreaterThanOrEqual(v.text - 1)
      expect(v.scene.height, 'and with room').toBeGreaterThan(250)
      expect(v.bottom, 'the names do not touch the edge').toBeLessThan(height - 12)
      expect(v.names, 'each name, on one line').toEqual([1, 1])
      expect(v.next, 'what comes next does not show').toBeGreaterThan(height)
    }
    expect(await travel(page)).toBeCloseTo(3.8, 1)
    await page.evaluate(() => scrollBy({ top: 120, behavior: 'instant' }))
    // Safari rounds how far it scrolls.
    expect(Math.abs((await page.locator('.hebra__pane').boundingBox())!.y + 120)).toBeLessThan(1.1)
  })
}

for (const [width, height] of [[390, 844], [768, 1024], [1280, 720], [1440, 900], [2560, 1300]] as const) {
  test(`at ${width}x${height} the word can be seen whole in its place, and the hanging tip does not brush the other pile`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await goToPoint(page, AT.hangs)
    await atRest(page)
    expect((await look(page)).apart).toBeGreaterThan(FAR)
    const cutOff = await page.locator('#scene-hebra canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { width: w, height: h } = canvas
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, w, h)
      const inked = (x: number, y: number): boolean => data[(y * w + x) * 4 + 3]! > 200
      const xs = Array.from({ length: w }, (_, x) => x)
      const ys = Array.from({ length: h >> 1 }, (_, y) => y)
      return { top: xs.some((x) => inked(x, 1)), sides: ys.some((y) => inked(1, y) || inked(w - 2, y)) }
    })
    expect(cutOff).toEqual({ top: false, sides: false })
  })
}

for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [1440, 900]] as const) {
  test(`at ${width}x${height} each pile is on its own side and the floor can be seen between the two`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await goToPoint(page, AT.hangs)
    await atRest(page)
    const scene = (await page.locator('#scene-hebra').boundingBox())!
    const [yours, theirs] = await page.locator('#hebra-yours, #hebra-theirs').evaluateAll((e) => e.map((n) => (n.getBoundingClientRect().left + n.getBoundingClientRect().right) / 2))
    const onFloor = (x: number, width: number) => grainAt(page, '#scene-hebra', { x: x - width / 2, y: scene.y + scene.height - 14, width, height: 12 })
    expect(await onFloor((yours! + theirs!) / 2, 16)).toBeLessThan(0.02)
    for (const x of [yours!, theirs!]) expect(await onFloor(x, 40), 'and both are there').toBeGreaterThan(0.4)
  })
}

test('if the window changes, the thread is still accepted, as it was', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await goToPoint(page, AT.accepts)
  await atRest(page)
  await page.setViewportSize({ width: 1240, height: 860 })
  await goToPoint(page, AT.accepts)
  await atRest(page)
  expect(await sentences(page)).toEqual([3])
  expect((await look(page)).apart).toBeLessThan(NEAR)
})

test('if the window changes while a grain is going along the thread, the grain arrives', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await goToPoint(page, AT.accepts)
  await atRest(page)
  const before = await look(page)
  await goToPoint(page, AT.passes)
  await page.waitForTimeout(900)
  await page.setViewportSize({ width: 1240, height: 860 })
  await goToPoint(page, AT.passes)
  await atRest(page)
  expect((await look(page)).yours - before.yours).toBeGreaterThan(80)
})

test('scrolling fast to the end leaves nothing half done, the thread ends up cut and on scrolling up it is whole', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await goToPoint(page, 0)
  await goToPoint(page, 1)
  await expect.poll(() => sentences(page)).toEqual([5])
  await atRest(page)
  expect((await look(page)).thread).toBeLessThan(5)
  await goToPoint(page, AT.accepts)
  await atRest(page)
  expect((await look(page)).apart).toBeLessThan(NEAR)
})

test('on arriving straight at the middle, the thread waits until your pile is done, because that is where it comes from', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await goToPoint(page, AT.accepts)
  await expect.poll(async () => (await look(page)).thread, { intervals: [20] }).toBeGreaterThan(5)
  const scene = (await page.locator('#scene-hebra').boundingBox())!
  const name = (await page.locator('#hebra-yours').boundingBox())!
  expect(await grainAt(page, '#scene-hebra', { x: name.x + name.width / 2 - 20, y: scene.y + scene.height - 80, width: 40, height: 76 })).toBeGreaterThan(0.6)
  await atRest(page)
  expect((await look(page)).apart, 'and then it arrives').toBeLessThan(NEAR)
})

for (const [width, height] of [[390, 844], [1440, 900]] as const) {
  test(`at ${width}x${height}, through the menu it plays from start to finish, without moving the page, and what comes next is right below`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await atRest(page)
    await page.locator('.menu a[href="#hebra"]').click()
    await expect(page.locator('.hebra__pane')).toBeInViewport({ ratio: 0.99 })
    await expect.poll(() => sentences(page)).toEqual([1])
    await expect.poll(() => sentences(page), { timeout: 9000 }).toEqual([2])
    const y = await page.evaluate(() => scrollY)
    await expect.poll(() => sentences(page), { timeout: 9000 }).toEqual([3])
    await expect.poll(async () => (await look(page)).apart, 'tied').toBeLessThan(NEAR)
    const before = await look(page)
    await expect.poll(() => sentences(page), { timeout: 9000 }).toEqual([4])
    await expect.poll(() => sentences(page), { timeout: 12_000 }).toEqual([5])
    const passed = (await look(page)).yours - before.yours
    expect(passed, 'by the time it is cut, yours have crossed').toBeGreaterThan(80)
    await atRest(page)
    const atEnd = await look(page)
    expect(atEnd.thread, 'nothing is left of the thread').toBeLessThan(5)
    expect(atEnd.yours - before.yours, 'and they stay').toBeGreaterThan(80)
    expect(await sentences(page)).toEqual([5])
    expect(await page.evaluate(() => scrollY), 'the page does not move on its own').toBe(y)
    const bottom = await page.locator('#hebra').evaluate((e) => e.getBoundingClientRect().bottom - innerHeight)
    expect(Math.abs(bottom), 'no stretch of scroll without anything new').toBeLessThan(2)
  })
}

test('while it plays by itself, scrolling the page takes over', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await atRest(page)
  await page.locator('.menu a[href="#hebra"]').click()
  await expect(page.locator('.hebra__pane')).toBeInViewport({ ratio: 0.99 })
  await page.waitForTimeout(800)
  await goToPoint(page, AT.keeps)
  await page.waitForTimeout(6000)
  expect(await sentences(page), 'and it stays on that sentence').toEqual([1])
  expect((await look(page)).thread).toBeLessThan(5)
})

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900], [2560, 1300]] as const) {
  test(`at ${width}x${height} each pile heaps up where it falls and hardly anything rolls away`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await goToPoint(page, AT.keeps)
    await atRest(page)
    const near = await page.locator('#scene-hebra canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { width: w, height: h } = canvas
      const o = canvas.getBoundingClientRect()
      const e = w / o.width
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, w, h)
      // The size of a grain in this window.
      const r = Math.min(11, Math.max(5, o.width * 0.0066))
      return ['#hebra-yours', '#hebra-theirs'].map((s) => {
        const n = document.querySelector(s)!.getBoundingClientRect()
        const axis = ((n.left + n.right) / 2 - o.left) * e
        let [all, inside] = [0, 0]
        for (let k = 3; k < data.length; k += 4) {
          const x = (k >> 2) % w
          if (data[k]! < 200 || x < w / 2 !== axis < w / 2) continue
          all++
          if (Math.abs(x - axis) < 21 * r * e) inside++
        }
        return inside / all
      })
    })
    for (const share of near) expect(share).toBeGreaterThan(0.97)
  })
}

for (const [name, width, height, bigText, reducedMotion] of [
  ['on a phone held sideways', 844, 390, false, 'no-preference'],
  ['on a very short phone', 320, 568, false, 'no-preference'],
  ['with double-size text on a phone', 390, 844, true, 'no-preference'],
  ['when less motion is asked for', 1440, 900, false, 'reduce'],
] as const) {
  test(`${name} nothing is pinned, the five sentences can be read and the thread is already laid`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion })
    await openPage(page)
    if (bigText) await page.addStyleTag({ content: 'html { font-size: 200% !important } :root { --body: 32px !important; --sentence: 40px !important; --voice: 66px !important }' })
    await expect.poll(() => travel(page)).toBe(0)
    await page.locator('#scene-hebra').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await atRest(page)
    expect(await sentences(page)).toEqual([1, 2, 3, 4, 5])
    expect((await look(page)).apart).toBeLessThan(NEAR)
    const boxes = await page.locator('.hebra__text :is(h2, span)').evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map(({ top, bottom }) => [top, bottom] as const))
    boxes.slice(1).forEach(([top], k) => expect(top, 'none covers another').toBeGreaterThanOrEqual(boxes[k]![1] - 1))
    expect(await coveredTexts(page, 60, '#hebra')).toEqual([])
  })
}

test('if someone asks for less motion halfway, everything can be read and the thread stops, already laid', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await goToPoint(page, AT.lays)
  await page.waitForTimeout(300)
  await askForStillness(page, '#scene-hebra')
  expect(await travel(page)).toBe(0)
  expect(await sentences(page)).toEqual([1, 2, 3, 4, 5])
  const still = await fingerprint(page, '#scene-hebra')
  await page.waitForTimeout(400)
  expect(await fingerprint(page, '#scene-hebra')).toBe(still)
  await expect(page.locator('#hebra')).toBeInViewport()
})

test('if the JavaScript never arrives, the five sentences can be read one below the other', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/*.js', (r) => r.abort())
  await page.goto('./')
  expect(await sentences(page)).toEqual([1, 2, 3, 4, 5])
  const boxes = await page.locator('.hebra__text span').evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map(({ top, bottom }) => [top, bottom] as const))
  boxes.slice(1).forEach(([top], k) => expect(top).toBeGreaterThanOrEqual(boxes[k]![1] - 1))
})

test('in Hebra there is nothing to click', async ({ page }) => {
  await openPage(page)
  await expect(page.locator('#hebra').getByRole('button')).toHaveCount(0)
  await expect(page.locator('#hebra').getByRole('link')).toHaveCount(0)
})
