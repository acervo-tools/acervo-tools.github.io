import { expect, type Locator, type Page } from '@playwright/test'
import { english as caletreInEnglish } from '../src/languages/caletre.en.ts'
import { spanish as caletreInSpanish } from '../src/languages/caletre.es.ts'
import { english } from '../src/languages/page.en.ts'
import { spanish } from '../src/languages/page.es.ts'

/** For the tests that also run on the page in Spanish. */
export const BOTH = { tag: '@both' }
/** What is written on the page under test, and what Caletre says in it. */
export const textsOf = (project: string) => (project === 'spanish' ? { page: spanish, caletre: caletreInSpanish } : { page: english, caletre: caletreInEnglish })

export const SCENES = [
  '#scene-cover',
  '#scene-piles',
  '#table',
  '#scene-hebra',
  '#scene-install',
] as const

/** Opens the page and waits until there is grain. With `wait` set to false, it returns before any starts to fall. */
export async function openPage(page: Page, wait = true, anchor = ''): Promise<void> {
  await page.addInitScript(() => {
    // Each time a scene is painted, the result is copied to its canvas, and those copies are counted.
    window.painted = 0
    const copy = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      window.painted++
      return (copy as (...a: unknown[]) => void).apply(this, a)
    } as typeof copy
    window.frameRequests = 0
    window.awaited = 0
    const request = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (f) => {
      window.frameRequests++
      window.awaited++
      return request((t) => {
        window.awaited--
        f(t)
      })
    }
  })
  await page.goto(`./${anchor}`)
  if (wait) await expect(page.locator('#scene-cover')).toHaveClass(/painted/)
}

/**
 * The loop of the page has stopped asking for frames and is not waiting for any, because with the computer
 * busy one may take its time.
 */
async function loopStopped(page: Page): Promise<void> {
  const requested = (): Promise<number> => page.evaluate(() => window.frameRequests)
  await expect
    .poll(
      async () => {
        const before = await requested()
        await page.waitForTimeout(150)
        return (await requested()) - before + (await page.evaluate(() => window.awaited))
      },
      { timeout: 30_000, intervals: [50] },
    )
    .toBe(0)
}

/** Waits for whatever has to start, and then for it to stop. */
export async function atRest(page: Page): Promise<void> {
  await page.waitForTimeout(400)
  await loopStopped(page)
}

/**
 * Someone asks for less motion in the settings of their computer with the page already open. What was in the
 * air ends up in place without showing the way there. It takes a few tenths of a second, and meanwhile the
 * last image is still on show, so it is no good looking straight away.
 */
export async function askForStillness(page: Page, ...scenes: string[]): Promise<void> {
  const before = await page.evaluate(() => window.painted)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await loopStopped(page)
  // The ones there is time to paint before it finds out, and the last one. A whole fall takes hundreds.
  expect((await page.evaluate(() => window.painted)) - before, 'the way there is not shown').toBeLessThan(30)
  for (const scene of scenes) {
    await expect(page.locator(scene)).toHaveClass(/painted/)
    expect(await coveredTexts(page, 30, scene)).toEqual([])
  }
}

/**
 * Clicks on the cover where nothing is written, just above the word, so that a handful falls there. From 0 to
 * 1, from one edge to the other.
 */
export async function throwHandful(page: Page, where = 0.5): Promise<void> {
  // The click goes to the scene, because the drawn word is hidden as soon as the grain arrives.
  const position = await page.locator('.cover__word').evaluate((e, where) => {
    const [box, scene] = [e, e.parentElement!].map((n) => n.getBoundingClientRect())
    return { x: box!.left - scene!.left + 4 + (box!.width - 8) * where, y: box!.top - scene!.top + 3 }
  }, where)
  await page.locator('#scene-cover').click({ position })
}

/** Scrolls down or up as someone using the wheel would, in a row of small jumps and not all at once. */
export async function wheel(page: Page, distance: number): Promise<void> {
  const steps = Math.ceil(Math.abs(distance) / 100)
  for (let k = 0; k < steps; k++) {
    await page.mouse.wheel(0, distance / steps)
    await page.waitForTimeout(35)
  }
}

/** The canvas of the grain. The table has another one below it, with the tray and the bowls. */
export const canvasOf = (page: Page, scene: string): Locator => page.locator(`${scene} canvas:not(.porcelain)`)

/** A digest of what is painted in a scene right now, to know whether it changes. */
export function fingerprint(page: Page, scene: string): Promise<number> {
  return canvasOf(page, scene).evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    let h = 0
    for (let k = 0; k < data.length; k += 4) h = (h * 31 + data[k]! * 7 + data[k + 3]!) | 0
    return h
  })
}

export interface Letter {
  x0: number
  x1: number
}
export interface Row {
  y0: number
  y1: number
  letters: Letter[]
}

/** Reads what is written in grain like someone looking from afar, by rows and in each one its separate letters. */
export function read(page: Page, scene: string): Promise<Row[]> {
  return canvasOf(page, scene).evaluate((canvas: HTMLCanvasElement) => {
    const { width, height } = canvas
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height)
    const o = canvas.getBoundingClientRect()
    const e = width / o.width
    const inked = (x: number, y: number): boolean => data[(y * width + x) * 4 + 3]! > 200
    /** Unbroken stretches in which something holds. */
    const stretches = (n: number, matches: (k: number) => boolean): Array<[number, number]> => {
      const out: Array<[number, number]> = []
      let from = -1
      for (let k = 0; k <= n; k++) {
        const yes = k < n && matches(k)
        if (yes && from < 0) from = k
        if (!yes && from >= 0) {
          out.push([from, k])
          from = -1
        }
      }
      return out
    }
    const rows = stretches(height, (y) => {
      let n = 0
      for (let x = 0; x < width; x++) if (inked(x, y)) n++
      return n > width * 0.015
    }).filter(([a, b]) => b - a > 20 * e)
    return rows.map(([a, b]) => ({
      y0: a / e + o.top,
      y1: b / e + o.top,
      letters: stretches(width, (x) => {
        let n = 0
        for (let y = a; y < b; y++) if (inked(x, y)) n++
        return n > (b - a) * 0.05
      })
        // A grain sticking out of the tip of a letter is not another letter.
        .filter(([c, d]) => d - c > Math.max(6 * e, (b - a) * 0.08))
        .map(([c, d]) => ({ x0: c / e + o.left, x1: d / e + o.left })),
    }))
  })
}

/** From top to bottom through the middle of a letter, how many gaps can be seen between one stroke and another. */
export function gaps(page: Page, scene: string, row: Row, { x0, x1 }: Letter): Promise<number> {
  return canvasOf(page, scene).evaluate(
    (canvas: HTMLCanvasElement, { x0, x1, y0, y1 }) => {
      const o = canvas.getBoundingClientRect()
      const e = canvas.width / o.width
      const [w, h] = [Math.round((x1 - x0) * 0.2 * e), Math.round((y1 - y0) * e)]
      const { data } = canvas.getContext('2d')!.getImageData(Math.round((x0 + (x1 - x0) * 0.4 - o.left) * e), Math.round((y0 - o.top) * e), w, h)
      const counts = Array.from({ length: w }, (_, x) => {
        let [n, empty, inside] = [0, 0, false]
        for (let y = 0; y < h; y++) {
          if (data[(y * w + x) * 4 + 3]! <= 200) empty++
          else {
            // A slit between two grains is not a gap.
            if (inside && empty > h * 0.07) n++
            empty = 0
            inside = true
          }
        }
        return n
      })
      return counts.sort((a, b) => a - b)[Math.floor(w / 2)]!
    },
    { x0, x1, y0: row.y0, y1: row.y1 },
  )
}

/** Like the “zoom text only” of Safari and Firefox. */
export const enlargeText = (page: Page, where: string, times: number): Promise<void> =>
  page.evaluate(
    ([where, times]) => {
      const all = [...document.querySelectorAll<HTMLElement>(`:is(${where}), :is(${where}) *`)]
      const before = all.map((e) => parseFloat(getComputedStyle(e).fontSize))
      all.forEach((e, k) => (e.style.fontSize = `${before[k]! * times}px`))
    },
    [where, times] as const,
  )

/** Passes the hand over the word of a scene, from one side to the other. */
export async function sweepHand(page: Page, scene = '#scene-cover'): Promise<void> {
  const [row] = await read(page, scene)
  const { y0, y1 } = row!
  const { width } = page.viewportSize()!
  for (let k = 0; k <= 30; k++) await page.mouse.move(width * (0.98 - (k / 30) * 0.9), y0 + (y1 - y0) * (0.5 + 0.35 * Math.sin(k)))
}

/** Saves the painted shape, to know later how much of it is left. */
export async function saveShape(page: Page, scene: string): Promise<void> {
  await canvasOf(page, scene).evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    window.shape = Uint8Array.from({ length: data.length / 4 }, (_, k) => (data[k * 4 + 3]! > 200 ? 1 : 0))
  })
}

/** How much of the saved shape is still painted and how much grain there is now outside it, in proportion. */
export function compareShape(page: Page, scene: string): Promise<{ kept: number; outside: number }> {
  return canvasOf(page, scene).evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    let [before, kept, outside] = [0, 0, 0]
    window.shape.forEach((v, k) => {
      const inked = data[k * 4 + 3]! > 200
      before += v
      if (v && inked) kept++
      if (!v && inked) outside++
    })
    return { kept: kept / before, outside: outside / before }
  })
}

/** How much of a box in the window has grain painted on it. */
export function grainAt(page: Page, scene: string, box: { x: number; y: number; width: number; height: number }): Promise<number> {
  return canvasOf(page, scene).evaluate((canvas: HTMLCanvasElement, c) => {
    const o = canvas.getBoundingClientRect()
    const e = canvas.width / o.width
    const [w, h] = [Math.max(1, Math.round(c.width * e)), Math.max(1, Math.round(c.height * e))]
    const { data } = canvas.getContext('2d')!.getImageData(Math.round((c.x - o.left) * e), Math.round((c.y - o.top) * e), w, h)
    let n = 0
    for (let k = 3; k < data.length; k += 4) if (data[k]! > 200) n++
    return n / (w * h)
  }, box)
}

/** The x, in the window, of every pixel with grain on it between two heights, right now. */
export function columnsWithGrain(page: Page, scene: string, [y0, y1]: readonly [number, number]): Promise<number[]> {
  return canvasOf(page, scene).evaluate(
    (canvas: HTMLCanvasElement, [y0, y1]) => {
      const o = canvas.getBoundingClientRect()
      const e = canvas.width / o.width
      const h = Math.round((y1! - y0!) * e)
      const { data, width } = canvas.getContext('2d')!.getImageData(0, Math.round((y0! - o.top) * e), canvas.width, h)
      const xs: number[] = []
      for (let k = 3; k < data.length; k += 4) if (data[k]! > 200) xs.push(((k >> 2) % width) / e + o.left)
      return xs
    },
    [y0, y1],
  )
}

/** What share of the pixels changes from one image to another. */
export async function difference(page: Page, before: Buffer, after: Buffer): Promise<number> {
  if (before.equals(after)) return 0
  return page.evaluate(
    async (images) => {
      const [a, b] = await Promise.all(
        images.map(async (data) => {
          const image = new Image()
          image.src = `data:image/png;base64,${data}`
          await image.decode()
          const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
          const ctx = canvas.getContext('2d')!
          ctx.drawImage(image, 0, 0)
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data
        }),
      )
      let n = 0
      for (let k = 0; k < a!.length; k += 4) if ([0, 1, 2].some((c) => Math.abs(a![k + c]! - b![k + c]!) > 8)) n++
      return n / (a!.length / 4)
    },
    [before.toString('base64'), after.toString('base64')],
  )
}

/** Compares two moments. A few pixels of difference are noise from compositing, not motion. */
export async function isMoving(page: Page, where: Locator, wait = 350): Promise<boolean> {
  await expect(where).toBeInViewport()
  // Only what can be seen. To photograph whole what does not fit, the browser enlarges the window for a
  // moment, and the page notices.
  const box = (await where.boundingBox())!
  const viewport = page.viewportSize()!
  const [x, y] = [Math.max(0, box.x), Math.max(0, box.y)]
  const clip = { x, y, width: Math.min(viewport.width, box.x + box.width) - x, height: Math.min(viewport.height, box.y + box.height) - y }
  const before = await page.screenshot({ clip })
  await page.waitForTimeout(wait)
  return (await difference(page, before, await page.screenshot({ clip }))) * clip.width * clip.height > 10
}

/** With the keyboard, looks in the tray for a grain of that species and returns where it is. */
export async function findGrain(page: Page, name: string): Promise<{ x: number; y: number }> {
  // Until the tray is set up, the arrows have nowhere to go.
  await expect(page.locator('#table')).toHaveClass(/painted/)
  const focus = page.locator('#table-focus')
  await focus.focus()
  const notice = page.locator('#table-notice')
  await page.keyboard.press('ArrowRight')
  const seen = new Set<string | null>()
  // In a zigzag, with one row towards one side and the next one towards the other.
  let direction = 'ArrowLeft'
  let where = ''
  for (let k = 0; k < 160; k++) {
    const says = await notice.textContent()
    const c = (await page.locator('#ring').boundingBox())!
    seen.add(says)
    if (says?.startsWith(`${name}, in the tray`)) return { x: c.x + c.width / 2, y: c.y + c.height / 2 }
    const blocked = where === `${c.x} ${c.y}`
    where = `${c.x} ${c.y}`
    if (blocked) direction = direction === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft'
    await page.keyboard.press(blocked ? 'ArrowDown' : direction)
  }
  throw new Error(`Cannot find ${name}. Seen: ${[...seen].join(' | ')}`)
}

export async function centre(where: Locator): Promise<{ x: number; y: number }> {
  const c = (await where.boundingBox())!
  return { x: c.x + c.width / 2, y: c.y + c.height / 2 }
}

/** The three ways, at the foot of the panel. */
export const way = (page: Page, name: string): Locator => page.locator('.panel__modes').getByRole('button', { name, exact: true })
/** The last button with that name in the conversation. */
export const action = (page: Page, name: string | RegExp): Locator => page.locator('#chat').getByRole('button', { name, exact: true }).last()
/**
 * Answers Caletre once the button is no longer moving. Otherwise Playwright retries the click and one time in
 * four scrolls the button all the way up, so the page goes down and the tour goes on by itself.
 */
export async function answer(page: Page, name: string): Promise<void> {
  const button = action(page, name)
  await expect
    .poll(() =>
      button.evaluate(async (e) => {
        const before = e.getBoundingClientRect().top
        await new Promise((done) => setTimeout(done, 150))
        return Math.abs(e.getBoundingClientRect().top - before)
      }),
    )
    .toBe(0)
  await button.click()
}

/** Takes Caletre's pane to a point of its run, from 0 to 1. Up to 0.07 nothing starts by itself. */
export async function goToCaletre(page: Page, point = 0): Promise<void> {
  await page.locator('#caletre').evaluate((e, point) => {
    const { top, height } = e.getBoundingClientRect()
    scrollTo({ top: Math.round(scrollY + top + point * (height - e.querySelector<HTMLElement>('.caletre__pane')!.offsetHeight)), behavior: 'instant' })
  }, point)
}

/** And waits until the grain is in the tray, ready to play. */
export async function grainOnTable(page: Page): Promise<void> {
  await goToCaletre(page)
  await expect(page.locator('#table')).toHaveClass(/painted/)
  await atRest(page)
}

/** How much of a bowl the red beans cover. */
export async function redIn(page: Page, side: 'left' | 'right'): Promise<number> {
  const c = (await page.locator(`.bowl--${side}`).boundingBox())!
  return canvasOf(page, '#table').evaluate((canvas: HTMLCanvasElement, c) => {
    const o = canvas.getBoundingClientRect()
    const e = canvas.width / o.width
    const { data } = canvas.getContext('2d')!.getImageData(Math.round((c.x - o.left) * e), Math.round((c.y - o.top) * e), Math.round(c.width * e), Math.round(c.height * e))
    let n = 0
    for (let k = 0; k < data.length; k += 4) if (data[k + 3]! > 200 && data[k]! > data[k + 1]! * 2 && data[k]! > data[k + 2]! * 1.6) n++
    return n / (data.length / 4)
  }, c)
}

/**
 * Of the two piles, which sentences can be seen, counting from the first, and whether each label is already
 * at full ink.
 */
export const said = (page: Page): Promise<{ sentences: number[]; labels: boolean[] }> =>
  page.evaluate(() => {
    const ink = getComputedStyle(document.querySelector('#t-purpose')!).color
    const visible = [...document.querySelectorAll('.purpose__text span')].map((e) => Number(getComputedStyle(e).opacity))
    return {
      sentences: visible.flatMap((v, k) => (v > 0.99 ? [k + 1] : v < 0.01 ? [] : [NaN])),
      labels: [...document.querySelectorAll('.pile')].map((e) => getComputedStyle(e).color === ink),
    }
  })

/** Leaves a function in the page that says which lines of text are on screen right now. */
async function prepareLines(page: Page): Promise<void> {
  await page.evaluate(() => {
    const ignored = '.visually-hidden, .skip-link, .lettering, script, style, noscript, canvas'
    // They are looked up each time, because the controls of some pieces are made anew when they are used.
    const textNodes = (): Text[] => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      const out: Text[] = []
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.textContent!.trim() && !n.parentElement!.closest(ignored)) out.push(n as Text)
      }
      return out
    }
    window.textLines = () =>
      textNodes().flatMap((n) => {
        const e = n.parentElement!
        // When the menu covers what goes underneath, it has the grain behind it.
        const menu = e.closest('.header')
        if (menu && getComputedStyle(menu).backgroundColor !== 'rgba(0, 0, 0, 0)') return []
        const box = e.getBoundingClientRect()
        if (box.bottom < 0 || box.top > innerHeight || box.width === 0) return []
        if (getComputedStyle(e).visibility === 'hidden') return []
        const what = n.textContent!.trim().replace(/\s+/g, ' ').slice(0, 32)
        // For a button the whole box counts, and for the rest, each line of type.
        const r = document.createRange()
        r.selectNodeContents(n)
        const boxes = e.matches('button') ? [box] : [...r.getClientRects()].filter((c) => c.width > 2)
        // Of the conversation, only what shows through its opening.
        const opening = e.closest('.panel__chat')?.getBoundingClientRect()
        return boxes.filter((c) => !opening || (c.top >= opening.top && c.bottom <= opening.bottom)).map((box) => ({ what, box }))
      })
  })
}

declare global {
  interface Window {
    /**
     * How many times the page has asked for a frame, how many have not arrived yet, and how many times it has
     * painted a scene.
     */
    frameRequests: number
    awaited: number
    painted: number
    textLines: () => Array<{ what: string; box: DOMRect }>
    shape: Uint8Array
  }
}

/** For a while, looks every few frames whether there is grain over any text. */
export async function coveredTexts(page: Page, ms: number, scene = 'main'): Promise<string[]> {
  await prepareLines(page)
  return page.evaluate(async ([ms, scene]) => {
    const canvases = [...document.querySelectorAll<HTMLCanvasElement>(`${scene} canvas:not(.porcelain)`)]
    const covered = new Map<string, number>()
    const end = performance.now() + ms
    while (performance.now() < end) {
      const lines = window.textLines()
      for (const canvas of canvases) {
        const o = canvas.getBoundingClientRect()
        // What sticks out of its section is clipped and cannot be seen.
        const s = canvas.closest('section')!.getBoundingClientRect()
        const y0 = Math.max(0, o.top, s.top)
        const y1 = Math.min(innerHeight, o.bottom, s.bottom)
        const x0 = Math.max(0, o.left)
        const x1 = Math.min(innerWidth, o.right)
        if (y1 - y0 < 1 || x1 - x0 < 1 || !canvas.width) continue
        const e = canvas.width / canvas.clientWidth
        const w = Math.floor((x1 - x0) * e)
        const h = Math.floor((y1 - y0) * e)
        const { data } = canvas.getContext('2d')!.getImageData(Math.round((x0 - o.left) * e), Math.round((y0 - o.top) * e), w, h)
        for (const { what, box } of lines) {
          let n = 0
          const fy1 = Math.min(h, Math.floor((box.bottom - y0) * e))
          const fx1 = Math.min(w, Math.floor((box.right - x0) * e))
          for (let y = Math.max(0, Math.ceil((box.top - y0) * e)); y < fy1; y++) {
            for (let x = Math.max(0, Math.ceil((box.left - x0) * e)); x < fx1; x++) if (data[(y * w + x) * 4 + 3]! > 200) n++
          }
          // A grain takes up dozens of pixels. Fewer than eight is the edge of something brushing the box.
          if (n > 8) covered.set(what, Math.max(n, covered.get(what) ?? 0))
        }
      }
      for (let k = 0; k < 5; k++) await new Promise(requestAnimationFrame)
    }
    return [...covered].map(([what, n]) => `${what} (${n} px)`)
  }, [ms, scene] as const)
}
