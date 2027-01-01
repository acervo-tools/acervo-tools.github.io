import { expect, test, type Page } from '@playwright/test'
import { BOTH, textsOf, openPage, atRest, read } from './page.ts'

/** The text is the label of a museum piece, and the piece is the grain. A single typeface, small and precise. */
test.use({ contextOptions: { reducedMotion: 'reduce' } })

/**
 * Everything that can be clicked and belongs to the page. The Caletre panel does not count, because it shows
 * the application with its own buttons.
 */
const CONTROLS = '.brand, .menu a, .source, .languages a'

test('the whole page uses the same typeface and asks for no other, and the panel uses the system one, like the application', async ({ page }) => {
  const requested = new Set<string>()
  page.on('request', (r) => r.resourceType() === 'font' && requested.add(new URL(r.url()).pathname.split('/').at(-1)!))
  await openPage(page)
  await page.evaluate(() => document.fonts.ready)
  const { families, inPanel, missing } = await page.evaluate(() => {
    const withText = [...document.querySelectorAll<HTMLElement>('body *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && !e.closest('script, style, noscript'))
    const familiesOf = (all: HTMLElement[]): string[] => [...new Set(all.map((e) => getComputedStyle(e).fontFamily.split(',')[0]!.replaceAll(/["']/g, '')))]
    return {
      families: familiesOf(withText.filter((e) => !e.closest('.panel'))),
      inPanel: familiesOf(withText.filter((e) => e.closest('.panel'))),
      missing: ['400 17px Archivo', '600 17px Archivo'].filter((f) => !document.fonts.check(f)),
    }
  })
  expect(families).toEqual(['Archivo'])
  expect(inPanel).toEqual(['-apple-system'])
  expect(missing).toEqual([])
  expect([...requested].map((p) => p.replace(/-[\w-]{8}\.woff2$/, '')).sort()).toEqual(['archivo-latin-wght-normal'])
})

test('a control does not shout louder than the text, neither in larger type, nor in bolder type, nor with drawings inside', async ({ page }) => {
  await openPage(page)
  const controls = await page.locator(CONTROLS).evaluateAll((all) => {
    const body = parseFloat(getComputedStyle(document.body).fontSize)
    return all
      .filter((e) => e.getClientRects().length > 0)
      .map((e) => {
        const { fontSize, fontWeight, borderRadius } = getComputedStyle(e)
        return { what: e.textContent!.trim(), times: parseFloat(fontSize) / body, weight: Number(fontWeight), rounded: parseFloat(borderRadius), drawings: e.matches('.brand, .source') ? 0 : [...e.querySelectorAll('canvas, img, svg')].filter((d) => d.getClientRects().length > 0).length }
      })
  })
  expect(controls.map((m) => m.what)).toEqual(['', 'The idea', 'Caletre', 'Hebra', 'Install', '', 'EN', 'ES'])
  for (const m of controls) {
    expect(m.times, m.what).toBeLessThanOrEqual(1.15)
    expect(m.weight, m.what).toBeLessThanOrEqual(500)
    expect({ rounded: m.rounded, drawings: m.drawings }, m.what).toEqual({ rounded: 0, drawings: 0 })
  }
})

test('the GitHub icon is flat and in the same ink as the logo, and on hover it changes colour without moving', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  const source = page.locator('.source')
  const color = (): Promise<string> => source.locator('path').evaluate((e) => getComputedStyle(e).fill)
  const [before, box] = [await color(), await source.locator('svg').boundingBox()]
  expect(before).toBe(await page.locator('.brand path').evaluate((e) => getComputedStyle(e).fill))
  await source.hover()
  await expect.poll(color).not.toBe(before)
  expect(await source.locator('svg').boundingBox()).toEqual(box)
})

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900], [2560, 1300]] as const) {
  test(`at ${width}x${height}, in Hebra and in the install section the text is centred, and each name and each step is on its axis`, BOTH, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const v = await page.evaluate(() => {
      const axes = (e: Element): number[] => {
        const r = document.createRange()
        r.selectNodeContents(e)
        return [...r.getClientRects()].filter((c) => c.width > 2).map((c) => (c.left + c.right) / 2)
      }
      const axesOf = (s: string): number[] => [...document.querySelectorAll(s)].flatMap(axes)
      return {
        centre: axesOf(':is(.hebra__text, .install__text) :is(h2, span, :not(:has(span)))'),
        steps: [...document.querySelectorAll('#install li')].map((e) => ({ axis: (e.getBoundingClientRect().left + e.getBoundingClientRect().right) / 2, lines: [...e.querySelectorAll('p, code')].flatMap(axes) })),
        names: ['#hebra-yours', '#hebra-theirs'].map((s) => axes(document.querySelector(s)!)[0]!),
      }
    })
    expect(v.centre.length).toBeGreaterThanOrEqual(8)
    for (const x of v.centre) expect(Math.abs(x - width / 2)).toBeLessThan(2)
    expect(v.steps.length).toBe(3)
    for (const { axis, lines } of v.steps) for (const x of lines) expect(Math.abs(x - axis)).toBeLessThan(2)
    // The two names, at the same distance from the centre.
    expect(Math.abs((v.names[0]! + v.names[1]!) / 2 - width / 2)).toBeLessThan(2)
  })
}

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]] as const) {
  test(`at ${width}x${height} a finger can hit every control`, BOTH, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const small = await page.locator(CONTROLS).evaluateAll((all) =>
      all.flatMap((e) => {
        const { width, height } = e.getBoundingClientRect()
        return width > 0 && (width < 44 || height < 43.5) ? [`${e.textContent!.trim() || e.className}: ${width.toFixed(0)}x${height.toFixed(0)}`] : []
      }),
    )
    expect(small).toEqual([])
  })
}

/** The lines a text breaks into, with their edges. */
const linesOf = (page: Page, selector: string): Promise<Array<{ x: number; to: number; top: number; bottom: number }>> =>
  page.locator(selector).evaluate((e) => {
    const r = document.createRange()
    r.selectNodeContents(e)
    const rows = new Map<number, { x: number; to: number; top: number; bottom: number }>()
    for (const c of [...r.getClientRects()].filter((c) => c.width > 2)) {
      const f = rows.get(Math.round(c.top))
      rows.set(Math.round(c.top), { x: Math.min(f?.x ?? c.left, c.left), to: Math.max(f?.to ?? c.right, c.right), top: c.top, bottom: c.bottom })
    }
    return [...rows.values()]
  })

for (const [width, height] of [[961, 700], [1024, 768], [1280, 720], [1440, 900], [1440, 2400], [1728, 990], [2560, 1300], [3008, 1560]] as const) {
  test(`at ${width}x${height} below the word comes the headline, on one line almost as long, then what explains it, and all of it centred`, BOTH, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const box = (await page.locator('.cover__word').boundingBox())!
    const logo = (await page.locator('.brand svg').boundingBox())!
    expect(box.width, 'nothing sticks out of the box').toBeLessThan(1160.5)
    expect(Math.abs(logo.x - box.x), 'the logo, on the edge of the word').toBeLessThan(4)
    const [lines, paragraph] = await Promise.all(['#tagline', '.cover__text p'].map((s) => linesOf(page, s)))
    expect(lines![0]!.top, 'below the word').toBeGreaterThan(box.y + box.height)
    expect(lines!.length, 'the headline, on one line').toBe(1)
    const length = (lines![0]!.to - lines![0]!.x) / box.width
    expect(length, 'almost from side to side').toBeGreaterThan(0.95)
    expect(length, 'with room for the scrollbar').toBeLessThan(0.982)
    for (const l of [...lines!, ...paragraph!]) expect(Math.abs((l.x + l.to) / 2 - (box.x + box.width / 2)), 'in the centre').toBeLessThan(3)
    expect(paragraph!.length, 'the explanation, on two').toBe(2)
    expect(paragraph![0]!.top, 'below the headline').toBeGreaterThan(lines![0]!.bottom - 4)
    const github = (await page.locator('.source svg').boundingBox())!
    const [last] = await linesOf(page, '.header .languages a:last-child')
    expect(Math.abs(last!.to - (box.x + box.width)), 'the languages, on the other edge').toBeLessThan(2)
    expect(Math.abs(logo.y + logo.height / 2 - (github.y + github.height / 2)), 'the logo and the GitHub icon, at the same height').toBeLessThan(2)
  })
}

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 720], [1440, 900], [1440, 2400], [3008, 1560]] as const) {
  test(`at ${width}x${height} the cover sits in the middle of what the header leaves free, with the word and the headline together`, BOTH, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await atRest(page)
    const header = (await page.locator('.header').boundingBox())!
    const [word] = await read(page, '#scene-cover')
    const [first] = await linesOf(page, '#tagline')
    const last = (await linesOf(page, '.cover__text p')).at(-1)!
    const gap = first!.top - word!.y1
    expect(gap, 'between the word and the headline').toBeGreaterThan(12)
    expect(gap, 'between the word and the headline').toBeLessThan(80)
    const [top, bottom] = [word!.y0 - (header.y + header.height), height - last.bottom]
    expect(top, 'below the menu').toBeGreaterThan(12)
    expect(Math.abs(top - bottom), `${Math.round(top)} px above and ${Math.round(bottom)} below`).toBeLessThan(26)
  })
}

test('the Acervo logo, “&”, is the same in the header and in the tab, even when the browser is in dark mode', async ({ page }) => {
  await openPage(page)
  // Only the logo. The name is said by whatever reads the page aloud.
  await expect(page.locator('.brand')).toHaveText('')
  await expect(page.locator('.brand')).toHaveAccessibleName('Acervo, back to the top')
  const zone = (await page.locator('.brand').boundingBox())!
  expect(Math.min(zone.width, zone.height), 'a finger can hit it').toBeGreaterThanOrEqual(44)
  const logo = page.locator('.brand svg')
  await expect(logo).toHaveAttribute('aria-hidden', 'true')
  const path = await logo.locator('path').getAttribute('d')
  const icon = await page.locator('link[rel=icon]').getAttribute('href')
  for (const [colorScheme, light] of [['light', false], ['dark', true]] as const) {
    await page.emulateMedia({ colorScheme })
    await page.goto(icon!)
    const { d, ink, full } = await page.evaluate(() => {
      const p = document.querySelector('path')!
      return { d: p.getAttribute('d'), ink: Math.max(...getComputedStyle(p).fill.match(/\d+/g)!.map(Number)), full: p.getBoundingClientRect().height / document.documentElement.getBoundingClientRect().height }
    })
    expect(d).toBe(path)
    expect(ink > 180, colorScheme).toBe(light)
    expect(full, 'at 16 px there is no room to spare').toBeGreaterThan(0.88)
  }
})

for (const [width, height] of [[320, 568], [344, 700], [360, 640], [390, 844], [599, 900], [600, 900], [761, 900], [1440, 900]] as const) {
  test(`at ${width}x${height} the header fits on one line, with the GitHub icon and, off the phone, the languages`, BOTH, async ({ page }, { project }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const { page: written } = textsOf(project.name)
    const margin = await page.locator('.cover__face').evaluate((e) => parseFloat(getComputedStyle(e).paddingLeft))
    const pieces = await page.locator('.brand, .menu a, .source, .header .languages a').evaluateAll((all) =>
      all.filter((e) => (e as HTMLElement).offsetWidth).map((e) => {
        const { left, right, height } = e.getBoundingClientRect()
        // What is seen is the type or the drawing.
        const r = document.createRange()
        r.selectNodeContents(e.querySelector('svg') ? e.querySelector('svg')!.parentElement! : e)
        const c = e.querySelector('svg')?.getBoundingClientRect() ?? r.getBoundingClientRect()
        return { what: e.textContent!.trim() || e.getAttribute('aria-label')!, left: c.left, right: c.right, lines: Math.round(c.height / (parseFloat(getComputedStyle(e).fontSize) * 1.3)), middle: Math.round((c.top + c.bottom) / 2), target: e.matches('a') ? [right - left, height] : [44, 44] }
      }),
    )
    expect(pieces.map((p) => p.what)).toEqual([written.toTop, written.idea, 'Caletre', 'Hebra', written.install, written.github, ...(width < 600 ? [] : ['EN', 'ES'])])
    expect(pieces.filter((p) => p.lines > 1)).toEqual([])
    expect(Math.max(...pieces.map((p) => p.middle)) - Math.min(...pieces.map((p) => p.middle)), 'everything at the same height').toBeLessThanOrEqual(4)
    expect(pieces.filter((p) => Math.min(...p.target) < 43.5).map((p) => p.what), 'a finger can hit them').toEqual([])
    pieces.slice(1).forEach((p, k) => expect(p.left - pieces[k]!.right, `${pieces[k]!.what} and ${p.what} do not touch`).toBeGreaterThanOrEqual(10))
    expect(pieces[0]!.left).toBeGreaterThanOrEqual(margin - 0.5)
    // The sections, next to the logo. What leads out, on the other edge.
    expect(pieces[1]!.left - pieces[0]!.right, 'the menu starts next to the logo').toBeLessThan(44)
    expect(Math.abs(pieces.at(-1)!.right - (width - margin)), 'the last one, on its edge').toBeLessThan(4)
    if (width > 600) expect(pieces[5]!.left - pieces[4]!.right, 'and air in between').toBeGreaterThan(width > 1000 ? 250 : 60)
  })
}

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1440, 900], [1920, 945], [2560, 1300]] as const) {
  test(`at ${width}x${height} the font can arrive late and the headlines and the cover do not move`, BOTH, async ({ page }) => {
    await page.setViewportSize({ width, height })
    let release = (): void => {}
    const held = new Promise<void>((r) => (release = r))
    await page.route('**/*.woff2', async (route) => {
      await held
      await route.continue()
    })
    await page.goto('./', { waitUntil: 'domcontentloaded' })
    await expect(page.locator('#scene-cover')).toHaveClass(/painted/)
    const heights = (): Promise<Record<string, number>> =>
      page.locator('h1, h2, .cover__face p').evaluateAll((all) => Object.fromEntries(all.map((e) => [e.textContent!.trim().replace(/\s+/g, ' ').slice(0, 24), Math.round(e.getBoundingClientRect().height)])))
    const before = await heights()
    // `check` will not do, because in Safari it accepts a font that is still on its way.
    const arrivals = (): Promise<number> => page.evaluate(() => [...document.fonts].filter((f) => f.family.replaceAll(/["']/g, '') === 'Archivo' && f.status === 'loaded').length)
    expect(await arrivals()).toBe(0)
    release()
    await page.evaluate(() => document.fonts.ready)
    await expect.poll(arrivals).toBe(1)
    expect(await heights()).toEqual(before)
  })
}

for (const [width, height] of [[390, 844], [1024, 768], [1440, 900], [2560, 1300]] as const) {
  test(`at ${width}x${height} the install bar goes from one edge of the box to the other, like the word on the cover`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const [word, bar] = await Promise.all(['.cover__word', '.bar'].map(async (s) => (await page.locator(s).boundingBox())!))
    expect(Math.abs(bar!.x - word!.x)).toBeLessThan(1)
    expect(Math.abs(bar!.width - word!.width)).toBeLessThan(1)
  })
}

for (const [width, height] of [[961, 700], [1101, 760], [1440, 900], [1728, 990], [1920, 1080], [2560, 1300], [3440, 1300]] as const) {
  test(`at ${width}x${height} the centred box squeezes no text, the thread of “hebra” goes in the centre and each pile falls above its name`, BOTH, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const broken = await page.locator('h2').evaluateAll((all) =>
      all.flatMap((e) => {
        const r = document.createRange()
        r.selectNodeContents(e)
        const lines = new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size
        return lines > 2 ? [`${e.textContent}: ${lines} lines`] : []
      }),
    )
    expect(broken).toEqual([])
    const scene = page.locator('#scene-hebra')
    // Halfway through its run, with the thread laid.
    await page.locator('#hebra').evaluate((e: HTMLElement) => scrollTo({ top: e.getBoundingClientRect().top + scrollY + (e.offsetHeight - innerHeight) * 0.51, behavior: 'instant' }))
    await expect(scene).toHaveClass(/painted/)
    // Halfway up, with everything already fallen, there are only letters, because the piles do not reach that high.
    await atRest(page)
    const [from, to] = await page.locator('#scene-hebra canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { width } = canvas
      const [o, place] = [canvas, canvas.parentElement!].map((e) => e.getBoundingClientRect())
      const y0 = Math.round((place!.top - o!.top + place!.height * 0.46) * (width / o!.width))
      const h = Math.round(place!.height * 0.12 * (width / o!.width))
      const { data } = canvas.getContext('2d')!.getImageData(0, y0, width, h)
      const xs: number[] = []
      for (let k = 3; k < data.length; k += 4) if (data[k]! > 200) xs.push((k >> 2) % width)
      return [Math.min(...new Set(xs)) / width, Math.max(...new Set(xs)) / width]
    })
    expect(to! - from!, 'the word is visible').toBeGreaterThan(0.2)
    expect(Math.abs((from! + to!) / 2 - 0.5)).toBeLessThan(0.05)
    // The peak of each pile, which is what has colour, because the thread is white.
    const [yours, theirs] = await page.locator('#scene-hebra canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { width, height } = canvas
      const o = canvas.getBoundingClientRect()
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height)
      const heights = Array.from({ length: width }, (_, x) => {
        for (let y = 0; y < height; y++) {
          const k = (y * width + x) * 4
          if (data[k + 3]! > 200 && Math.max(data[k]!, data[k + 1]!, data[k + 2]!) - Math.min(data[k]!, data[k + 1]!, data[k + 2]!) > 60) return height - y
        }
        return 0
      })
      return [0, width >> 1].map((x0) => {
        const side = heights.slice(x0, x0 + (width >> 1))
        const tallest = Math.max(...side)
        const peak = side.flatMap((a, x) => (a > tallest * 0.75 ? [x0 + x] : []))
        return o.left + (peak[peak.length >> 1]! * o.width) / width
      })
    })
    // The name is below, from edge to edge, with a couple of grains to spare.
    for (const [selector, x] of [['#hebra-yours', yours!], ['#hebra-theirs', theirs!]] as const) {
      const [from, to] = await page.locator(selector).evaluate((e) => {
        const r = document.createRange()
        r.selectNodeContents(e)
        return [r.getBoundingClientRect().left, r.getBoundingClientRect().right]
      })
      expect(x, selector).toBeGreaterThan(from! - 40)
      expect(x, selector).toBeLessThan(to! + 40)
    }
  })
}

for (const [width, height, proportion] of [[1280, 720, 0.3], [1440, 900, 0.42], [1440, 1000, 0.5], [1728, 990, 0.5], [2560, 1300, 0.52]] as const) {
  test(`at ${width}x${height} “acervo” grows to fill what the text leaves free, without stretching too much, and the text rests at the bottom`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const [row] = await read(page, '#scene-cover')
    const wordWidth = row!.letters.at(-1)!.x1 - row!.letters[0]!.x0
    expect((row!.y1 - row!.y0) / wordWidth).toBeGreaterThan(proportion)
    expect((row!.y1 - row!.y0) / wordWidth).toBeLessThan(0.58)
    const text = (await page.locator('.cover__text').boundingBox())!
    const spare = height - (text.y + text.height)
    expect(spare, 'all of it readable, and clear of the edge').toBeGreaterThan(24)
    // Once the word can grow no more, what is left over is shared out.
    if (height <= 1000) expect(spare, 'but close').toBeLessThan(70)
  })
}
