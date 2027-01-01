import { expect, test, type Page } from '@playwright/test'
import { BOTH, openPage, answer, atRest, read, way } from './page.ts'

/**
 * Scrolling down is like a slide show. Each section fills the window, and on arriving at one, what comes next
 * does not show. Nothing pulls at the wheel, and the page stays where it is left.
 */
test.use({ contextOptions: { reducedMotion: 'reduce' } })

const SECTIONS = ['acervo', 'purpose', 'caletre', 'hebra', 'install']

const goTo = (page: Page, section: string): Promise<void> => page.locator(`#${section}`).evaluate((e) => scrollTo({ top: e.getBoundingClientRect().top + scrollY, behavior: 'instant' }))

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [844, 390], [1024, 700], [1280, 720], [1440, 900], [1440, 1300], [1440, 2400], [1728, 990], [2560, 1300]] as const) {
  test(`at ${width}x${height}, on arriving at each section its title can be seen whole, below the menu, and the title of the next one does not show`, BOTH, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const failures: string[] = []
    for (const [k, section] of SECTIONS.entries()) {
      await goTo(page, section)
      const { menu, title, next } = await page.evaluate(([own, other]) => {
        const rect = (s: string): DOMRect | undefined => document.querySelector(s)?.getBoundingClientRect()
        return { menu: rect('.header')!, title: rect(`#${own} :is(h1, h2)`)!, next: other ? rect(`#${other} :is(h1, h2)`) : undefined }
      }, [section, SECTIONS[k + 1]])
      if (title.top < menu.bottom + 8) failures.push(`${section}: the menu covers its title`)
      if (next && next.top < height) failures.push(`${section}: the next title shows`)
    }
    expect(failures).toEqual([])
  })
}

for (const [width, height] of [[1280, 900], [1440, 900], [1440, 1300], [1728, 990], [1920, 1080], [2560, 1300]] as const) {
  test(`at ${width}x${height} each section is exactly one window, and the end fits with the footer`, BOTH, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const heights = await page.locator('main > section, .footer').evaluateAll((all) => all.map((e) => [e.id || 'footer', e.getBoundingClientRect().height] as const))
    const end = heights.filter(([n]) => ['install', 'footer'].includes(n)).reduce((s, [, h]) => s + h, 0)
    expect(heights.filter(([n, h]) => !['install', 'footer'].includes(n) && Math.abs(h - height) > 1)).toEqual([])
    expect(Math.abs(end - height), 'the end, with the footer').toBeLessThan(1.5)
  })
}

test('the wheel is in charge and the page stays where it is left, between two sections too', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await page.mouse.move(720, 450)
  for (let k = 0; k < 4; k++) await page.mouse.wheel(0, 100)
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(400)
  await page.waitForTimeout(900)
  expect(await page.evaluate(() => scrollY)).toBe(400)
})

/**
 * Of a strip of the window, what share is painted in a colour that is neither the background nor the ink nor
 * a mix of the two.
 */
const colors = async (page: Page, clip: { x: number; y: number; width: number; height: number }): Promise<number> => {
  const shot = (await page.screenshot({ clip })).toString('base64')
  return page.evaluate(async (encoded) => {
    const image = new Image()
    image.src = `data:image/png;base64,${encoded}`
    await image.decode()
    const ctx = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const { data } = ctx.getImageData(0, 0, image.width, image.height)
    let n = 0
    // The grain is warm or green, and the background and the ink lean towards blue.
    for (let k = 0; k < data.length; k += 4) if (data[k]! > data[k + 2]! + 24 || data[k + 1]! > data[k + 2]! + 24) n++
    return n / (data.length / 4)
  }, shot)
}

for (const [width, height] of [[390, 844], [1440, 900]] as const) {
  test(`at ${width}x${height} the menu stays at the top on scrolling down, and what goes underneath does not show through it`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await atRest(page)
    const menu = page.locator('.header')
    const { height: menuHeight } = (await menu.boundingBox())!
    // With the word made of grain right behind it, and in a section with an indigo background.
    const [row] = await read(page, '#scene-cover')
    for (const where of [row!.y0 + 60, await page.locator('#hebra').evaluate((e) => e.getBoundingClientRect().top + 30)]) {
      await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), where)
      await page.waitForTimeout(250)
      expect((await menu.boundingBox())!.y).toBe(0)
      expect(await colors(page, { x: 0, y: 0, width, height: Math.floor(menuHeight) - 1 })).toBe(0)
      await expect(menu).toHaveCSS('background-color', 'rgb(239, 243, 246)')
    }
    // And from it you go back to the start.
    await page.locator('.brand').click()
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  })
}

test('in a very short window the menu does not stay, because it would take up too much room', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await openPage(page)
  await goTo(page, 'hebra')
  expect((await page.locator('.header').boundingBox())!.y).toBeLessThan(-100)
})

test('if the JavaScript never arrives, the menu still covers what goes underneath', async ({ page }) => {
  await page.route('**/*.js', (r) => r.abort())
  await page.goto('./')
  await expect(page.locator('.header')).toHaveCSS('background-color', 'rgb(239, 243, 246)')
})

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1200, 800], [1440, 900], [2560, 1300]] as const) {
  test(`at ${width}x${height} the last section ends where the footer starts, with no strip in between, and with the footer it fills the window`, BOTH, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const [last, footer] = await Promise.all(['#install', '.footer'].map(async (s) => (await page.locator(s).boundingBox())!))
    expect(Math.abs(last!.y + last!.height - footer!.y)).toBeLessThan(1)
    expect(last!.height + footer!.height).toBeGreaterThan(height - 1)
    // On a computer the footer fits on one line, and so the install section and the footer are exactly one window.
    if (width >= 1200) expect(last!.height + footer!.height, 'and does not overshoot').toBeLessThan(height + 1)
  })
}

test('the menu covers what goes underneath on the cover just as it does in the other sections', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  const menu = (): Promise<string[]> =>
    page.evaluate(() => {
      const e = document.querySelector('.header')!
      const { backgroundColor, boxShadow, zIndex } = getComputedStyle(e)
      return [backgroundColor, boxShadow, zIndex, String(document.elementFromPoint(innerWidth / 2, 26)!.closest('.header') === e)]
    })
  const cover = await menu()
  expect(cover[0]).toBe('rgb(239, 243, 246)')
  expect(cover[3]).toBe('true')
  for (const section of SECTIONS) {
    await goTo(page, section)
    expect(await menu(), section).toEqual(cover)
  }
})

for (const [width, height] of [[320, 568], [390, 844], [1440, 900]] as const) {
  test(`at ${width}x${height}, with the type at double size the menu grows, and still covers no title`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await page.addStyleTag({ content: 'html { font-size: 200% !important } :root { --body: 32px !important }' })
    await expect.poll(() => page.locator('.menu a').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThan(24)
    await page.waitForTimeout(500)
    const covered: string[] = []
    for (const section of SECTIONS) {
      await goTo(page, section)
      const air = await page.evaluate((s) => document.querySelector(`#${s} :is(h1, h2)`)!.getBoundingClientRect().top - document.querySelector('.header')!.getBoundingClientRect().bottom, section)
      if (air < 8) covered.push(`${section}: ${Math.round(air)} px`)
    }
    expect(covered).toEqual([])
  })
}

for (const [width, height, reducedMotion] of [[390, 844, 'reduce'], [1440, 900, 'reduce'], [1440, 900, 'no-preference']] as const) {
  test(`at ${width}x${height}, the menu takes you to each section as scrolling would, whole and with its title in view (${reducedMotion})`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion })
    await openPage(page)
    const menu = page.getByRole('navigation', { name: 'Sections of the page' })
    for (const [name, section] of [['Install', 'install'], ['The idea', 'purpose'], ['Caletre', 'caletre'], ['Hebra', 'hebra']] as const) {
      await menu.getByRole('link', { name, exact: true }).click()
      // In “The idea” and in Hebra you arrive at the end of the run, and what is left whole in view is their pane.
      const place = page.locator(section === 'purpose' || section === 'hebra' ? `#${section} > :first-child` : `#${section}`)
      const toPlace = (): Promise<number> => place.evaluate((e) => Math.abs(e.getBoundingClientRect().top))
      await expect.poll(toPlace, { message: name }).toBeLessThan(1)
      // And it stops there, because the pinned pane is already in place before the trip is over.
      await page.waitForTimeout(700)
      expect(await toPlace(), name).toBeLessThan(1)
      await expect(page.locator(`#${section} h2`)).toBeInViewport({ ratio: 1 })
    }
  })
}

for (const [width, height] of [[1440, 1300], [2560, 1300], [2995, 1575], [1440, 2400]] as const) {
  test(`at ${width}x${height}, what is in each section sits in the middle, with as much air above as below`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const offCentre: string[] = []
    // The piles rest on the floor of the window, so they already go from top to bottom.
    for (const section of ['caletre', 'hebra', 'install']) {
      await goTo(page, section)
      const { menu, ...box } = await page.locator(`#${section}`).evaluate((e) => {
        const children = [...(e.querySelector('.caletre__pane, .hebra__pane') ?? e).children].filter((h) => !h.matches('.visually-hidden')).map((h) => h.getBoundingClientRect()).filter((c) => c.height)
        return { menu: document.querySelector('.header')!.getBoundingClientRect().bottom, top: Math.min(...children.map((c) => c.top)), bottom: Math.max(...children.map((c) => c.bottom)), end: Math.min(innerHeight, document.querySelector('.footer')!.getBoundingClientRect().top) }
      })
      const [above, below] = [box.top - menu, box.end - box.bottom]
      if (Math.abs(above - below) > 44) offCentre.push(`${section}: ${Math.round(above)} px above and ${Math.round(below)} below`)
    }
    expect(offCentre).toEqual([])
  })
}

/** Which background each section is painted with. */
const backgrounds = (page: Page): Promise<Record<string, string>> =>
  page.locator('main > section').evaluateAll((all) =>
    Object.fromEntries(all.map((e) => {
      let n: Element | null = e
      while (n && getComputedStyle(n).backgroundColor === 'rgba(0, 0, 0, 0)') n = n.parentElement
      return [e.id, getComputedStyle(n!).backgroundColor]
    })),
  )

for (const [width, height] of [[390, 844], [1440, 900]] as const) {
  test(`at ${width}x${height} you can see where a section ends, because each one has a single background and the next one has another`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const [whitewash, white, indigo] = ['rgb(239, 243, 246)', 'rgb(255, 255, 255)', 'rgb(35, 55, 168)']
    expect(await backgrounds(page)).toEqual({
      acervo: whitewash,
      purpose: white,
      caletre: whitewash,
      hebra: indigo,
      install: white,
    })
    // It does not change inside, with no strip of another colour from side to side.
    const stripes = await page.locator('main > section *').evaluateAll((all) =>
      all.filter((e) => e.getBoundingClientRect().width >= innerWidth - 1 && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)').map((e) => e.className),
    )
    expect(stripes).toEqual([])
  })
}

test('in every section the type and the focus stand out from their background', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  // With a way chosen, and the plan waiting for permission.
  await way(page, 'Do it for me').click()
  await answer(page, 'The right one')
  await page.keyboard.press('Tab')
  const weak = await page.evaluate(() => {
    const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!
    const luminance = (...layers: string[]): number => {
      for (const c of layers) {
        ctx.fillStyle = c
        ctx.fillRect(0, 0, 1, 1)
      }
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    /**
     * The backgrounds seen beneath an element, from the first opaque one to its own, because in the panel
     * some of them are translucent.
     */
    const backgrounds = (e: Element): string[] => {
      const layers: string[] = []
      for (let n: Element | null = e; n; n = n.parentElement) {
        const { backgroundColor } = getComputedStyle(n)
        layers.unshift(backgroundColor)
        if (!backgroundColor.startsWith('rgba')) break
      }
      return layers
    }
    const what = (e: Element): string => `${e.closest('section')!.id}: ${e.textContent!.trim().replace(/\s+/g, ' ').slice(0, 30) || e.id}`
    const out: string[] = []
    for (const e of document.querySelectorAll<HTMLElement>('main :is(h1, h2, h3, p, li, dt, dd, a, button)')) {
      if (!e.offsetWidth || !e.textContent!.trim() || e.matches('[aria-disabled=true]')) continue
      const c = ratio(luminance(...backgrounds(e), getComputedStyle(e).color), luminance(...backgrounds(e)))
      if (c < 4.5) out.push(`${what(e)}, ${c.toFixed(1)}`)
    }
    for (const e of document.querySelectorAll<HTMLElement>('main :is(a, button)')) {
      if (!e.offsetWidth) continue
      e.focus()
      const { outlineColor, outlineStyle } = getComputedStyle(e)
      const c = ratio(luminance(...backgrounds(e.parentElement!), outlineColor), luminance(...backgrounds(e.parentElement!)))
      if (outlineStyle === 'none' || c < 3) out.push(`focus on ${what(e)}, ${outlineStyle} ${c.toFixed(1)}`)
    }
    return out
  })
  expect(weak).toEqual([])
})

/** Which link of the menu is marked, and whether the mark can be seen. */
const marked = (page: Page): Promise<string[]> =>
  page.locator('.menu a[aria-current=true]').evaluateAll((all) => all.map((e) => `${e.textContent}${getComputedStyle(e).backgroundImage === 'none' ? ', out of sight' : ''}`))

const MARKED = { acervo: [], purpose: ['The idea'], caletre: ['Caletre'], hebra: ['Hebra'], install: ['Install'] }

for (const withGrain of [true, false]) {
  test(`the menu marks the section you are in, ${withGrain ? 'scrolling down and up' : 'without WebGL too'}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    if (withGrain) await openPage(page)
    else {
      await page.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext
        OffscreenCanvas.prototype.getContext = (() => null) as unknown as typeof OffscreenCanvas.prototype.getContext
      })
      await page.goto('./')
    }
    for (const section of [...SECTIONS, ...SECTIONS.toReversed()] as Array<keyof typeof MARKED>) {
      await goTo(page, section)
      await expect.poll(() => marked(page), section).toEqual(MARKED[section])
    }
  })
}

test('the mark of the menu is on the bottom edge, and nothing moves when the section changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openPage(page)
  const spots = (): Promise<number[]> => page.locator('.menu a').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().left * 10)))
  const before = await spots()
  await goTo(page, 'hebra')
  await expect.poll(() => marked(page)).toEqual(['Hebra'])
  expect(await spots()).toEqual(before)
  const [menu, link] = await Promise.all(['.header', '.menu a[aria-current=true]'].map(async (s) => (await page.locator(s).boundingBox())!))
  expect(Math.abs(link!.y + link!.height - (menu!.y + menu!.height)), 'resting on the line').toBeLessThan(1)
  // Edge leaves a grey hairline next to an inner shadow, at almost half of the widths. This browser does not show it.
  await expect(page.locator('.menu a[aria-current=true]')).toHaveCSS('box-shadow', 'none')
})
